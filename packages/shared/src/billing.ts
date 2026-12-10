/**
 * Billing: WT subscription plans, online payments (Stripe), Hungarian tax
 * profile + VAT maths, and tax invoices through Számlázz.hu.
 *
 * Who writes what:
 *   billing/{bizId}                     billing worker only (plan, Stripe ids, connect + invoicing status)
 *   billingSecrets/{bizId}              billing worker only, never readable (encrypted Számlázz.hu key)
 *   payLinks/{token}                    billing worker only (public pay link → receipt)
 *   businesses/{id}/config/tax          the business (settings: edit)
 *   receipts/{id}.invoice / .online     billing worker only
 *   bookings/{id}.payment               billing worker only
 */

import { z } from "zod";
import type { TimestampLike } from "./schemas.ts";

/* ── WT subscription plans ───────────────────────────────────────────── */

export const PLAN_IDS = ["free", "pro", "team"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export type PlanFeature = "onlinePayments" | "taxInvoices" | "team" | "customPageTheme";

export interface PlanInfo {
  id: PlanId;
  /** Display price in HUF (the real price is the Stripe Price the worker is configured with). */
  price: Record<BillingInterval, number>;
  /** Max active members, including the owner. */
  maxMembers: number;
  features: PlanFeature[];
}

export const PLANS: Record<PlanId, PlanInfo> = {
  free: { id: "free", price: { month: 0, year: 0 }, maxMembers: 1, features: [] },
  pro: { id: "pro", price: { month: 4990, year: 49900 }, maxMembers: 1, features: ["onlinePayments", "taxInvoices", "customPageTheme"] },
  team: { id: "team", price: { month: 12990, year: 129900 }, maxMembers: 15, features: ["onlinePayments", "taxInvoices", "customPageTheme", "team"] },
};

export const TRIAL_DAYS = 14;

/** Stripe subscription statuses that still give access to the paid plan. */
const ACTIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

export type SubscriptionStatus = "none" | "trialing" | "active" | "past_due" | "canceled" | "unpaid" | "incomplete" | "incomplete_expired" | "paused";

export interface BillingDoc {
  plan: PlanId;
  status: SubscriptionStatus;
  interval: BillingInterval | null;
  currentPeriodEnd: TimestampLike | null;
  cancelAtPeriodEnd: boolean;
  trialUsed: boolean;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  /** Stripe Connect (Express) account that receives the business's client payments. */
  connect: { accountId: string; chargesEnabled: boolean; detailsSubmitted: boolean } | null;
  invoicing: { provider: "szamlazz"; connected: boolean; connectedAt: TimestampLike | null } | null;
  updatedAt: TimestampLike;
}

/** The plan in force: a lapsed subscription falls back to free. */
export function effectivePlan(b: Pick<BillingDoc, "plan" | "status"> | null | undefined): PlanId {
  if (!b || b.plan === "free") return "free";
  return ACTIVE_STATUSES.has(b.status) ? b.plan : "free";
}

export function planAllows(plan: PlanId, feature: PlanFeature): boolean {
  return PLANS[plan].features.includes(feature);
}

/* ── Hungarian tax profile: businesses/{id}/config/tax ───────────────── */

/**
 * aam – alanyi adómentes (small business VAT exemption, very common for walkers/sitters)
 * vat – VAT registered, default rate below
 * tam – tárgyi adómentes (exempt service)
 */
export const VAT_MODES = ["aam", "vat", "tam"] as const;
export type VatMode = (typeof VAT_MODES)[number];
export const VAT_RATES = [27, 18, 5] as const;
export type VatRate = (typeof VAT_RATES)[number];

/**
 * Hungarian tax number (adószám): 8-digit törzsszám with a check digit,
 * VAT code 1–5, county code 2 digits. Format "12345676-1-42".
 */
export function isHuTaxNumber(v: string): boolean {
  const m = /^(\d{8})-([1-5])-(\d{2})$/.exec(v.trim());
  if (!m) return false;
  const d = m[1]!.split("").map(Number);
  const w = [9, 7, 3, 1, 9, 7, 3];
  const sum = w.reduce((s, wi, i) => s + wi * d[i]!, 0);
  return (10 - (sum % 10)) % 10 === d[7];
}

/** Lenient input → "12345676-1-42" (accepts digits without dashes). */
export function formatHuTaxNumber(v: string): string {
  const digits = v.replace(/\D/g, "");
  if (digits.length !== 11) return v.trim();
  return `${digits.slice(0, 8)}-${digits.slice(8, 9)}-${digits.slice(9)}`;
}

const huTaxNumber = z.string().trim().refine(isHuTaxNumber, "invalid_tax_number");

export const taxProfileSchema = z.object({
  legalName: z.string().trim().min(1).max(120),
  taxNumber: huTaxNumber,
  euVatNumber: z.union([z.literal(""), z.string().trim().regex(/^HU\d{8}$/, "invalid_eu_vat")]),
  vatMode: z.enum(VAT_MODES),
  vatRate: z.union([z.literal(27), z.literal(18), z.literal(5)]),
  bankName: z.string().trim().max(80),
  /** Hungarian GIRO: 2×8 or 3×8 digits. */
  bankAccount: z.union([z.literal(""), z.string().trim().regex(/^\d{8}-\d{8}(-\d{8})?$/, "invalid_bank_account")]),
  invoiceLanguage: z.enum(["hu", "en"]),
  /** Számlázz.hu emails the invoice PDF to the buyer when an address is given. */
  emailInvoices: z.boolean(),
});
export type TaxProfile = z.infer<typeof taxProfileSchema>;

export const DEFAULT_TAX_PROFILE: TaxProfile = {
  legalName: "",
  taxNumber: "",
  euVatNumber: "",
  vatMode: "aam",
  vatRate: 27,
  bankName: "",
  bankAccount: "",
  invoiceLanguage: "hu",
  emailInvoices: true,
};

/* ── VAT maths (receipt amounts are gross, whole forints) ────────────── */

export interface TaxLine {
  net: number;
  vat: number;
  gross: number;
  /** Net unit price, 2 decimals (Számlázz.hu accepts decimals). */
  netUnit: number;
  /** Számlázz.hu "afakulcs": "27" | "18" | "5" | "AAM" | "TAM". */
  vatKey: string;
}

export function vatRateOf(p: Pick<TaxProfile, "vatMode" | "vatRate">): number {
  return p.vatMode === "vat" ? p.vatRate : 0;
}

export function vatKeyOf(p: Pick<TaxProfile, "vatMode" | "vatRate">): string {
  return p.vatMode === "vat" ? String(p.vatRate) : p.vatMode.toUpperCase();
}

/** Split a gross line into net + VAT so that net + vat === gross exactly. */
export function taxLine(qty: number, grossUnit: number, p: Pick<TaxProfile, "vatMode" | "vatRate">): TaxLine {
  const gross = qty * grossUnit;
  const rate = vatRateOf(p);
  const net = rate ? Math.round(gross / (1 + rate / 100)) : gross;
  return { net, vat: gross - net, gross, netUnit: Math.round((net / qty) * 100) / 100, vatKey: vatKeyOf(p) };
}

export function taxTotals(lines: { qty: number; unitAmount: number }[], p: Pick<TaxProfile, "vatMode" | "vatRate">) {
  return lines.reduce(
    (s, l) => {
      const t = taxLine(l.qty, l.unitAmount, p);
      return { net: s.net + t.net, vat: s.vat + t.vat, gross: s.gross + t.gross };
    },
    { net: 0, vat: 0, gross: 0 },
  );
}

/* ── Invoice buyer (vevő) ────────────────────────────────────────────── */

export const invoiceBuyerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  zip: z.string().trim().min(3).max(10),
  city: z.string().trim().min(1).max(80),
  street: z.string().trim().min(1).max(160),
  country: z.string().length(2),
  email: z.union([z.literal(""), z.email().max(200)]),
  /** Empty for private persons. */
  taxNumber: z.union([z.literal(""), huTaxNumber]),
});
export type InvoiceBuyer = z.infer<typeof invoiceBuyerSchema>;

/** receipts/{id}.invoice — written by the billing worker after Számlázz.hu answered. */
export interface ReceiptInvoice {
  provider: "szamlazz";
  status: "pending" | "issued" | "cancelled" | "failed";
  number: string | null; // Számlázz.hu invoice number, e.g. "E-WT-2026-12"
  stornoNumber: string | null;
  buyer: InvoiceBuyer;
  net: number;
  vat: number;
  gross: number;
  vatKey: string;
  error: string | null;
  issuedAt: TimestampLike | null;
  cancelledAt: TimestampLike | null;
}

/** receipts/{id}.online — a Stripe pay link for this receipt. */
export interface ReceiptOnline {
  token: string;
  url: string;
  status: "open" | "paid";
  paidAt: TimestampLike | null;
  sessionId: string | null;
}

/** bookings/{id}.payment — the client paid online after booking. */
export interface BookingPayment {
  status: "paid";
  amount: number;
  currency: string;
  paidAt: TimestampLike;
  sessionId: string;
}

/* ── Worker API (request bodies shared by the web app and the worker) ── */

export const billingRequests = {
  subscriptionCheckout: z.object({ bizId: z.string().min(1), plan: z.enum(["pro", "team"]), interval: z.enum(BILLING_INTERVALS) }),
  bizOnly: z.object({ bizId: z.string().min(1) }),
  receipt: z.object({ bizId: z.string().min(1), receiptId: z.string().regex(/^\d{1,9}$/) }),
  booking: z.object({ bizId: z.string().min(1), bookingId: z.string().min(1).max(64) }),
  issueInvoice: z.object({ bizId: z.string().min(1), receiptId: z.string().regex(/^\d{1,9}$/), buyer: invoiceBuyerSchema }),
  invoicingKey: z.object({ bizId: z.string().min(1), agentKey: z.string().trim().max(200) }),
};

/** Monthly tax summary rows for the accountant (receipts that are not void). */
export function monthlyTaxSummary(
  receipts: { issueDate: string; status: string; lines: { qty: number; unitAmount: number }[]; invoice?: Pick<ReceiptInvoice, "status" | "net" | "vat" | "gross"> | null }[],
  p: Pick<TaxProfile, "vatMode" | "vatRate">,
): { month: string; count: number; invoiced: number; net: number; vat: number; gross: number; paidGross: number }[] {
  const rows = new Map<string, { month: string; count: number; invoiced: number; net: number; vat: number; gross: number; paidGross: number }>();
  for (const r of receipts) {
    if (r.status === "void") continue;
    const month = r.issueDate.slice(0, 7);
    const row = rows.get(month) ?? { month, count: 0, invoiced: 0, net: 0, vat: 0, gross: 0, paidGross: 0 };
    const inv = r.invoice?.status === "issued" ? r.invoice : null;
    const t = inv ?? taxTotals(r.lines, p);
    row.count++;
    if (inv) row.invoiced++;
    row.net += t.net;
    row.vat += t.vat;
    row.gross += t.gross;
    if (r.status === "paid") row.paidGross += t.gross;
    rows.set(month, row);
  }
  return [...rows.values()].sort((a, b) => b.month.localeCompare(a.month));
}
