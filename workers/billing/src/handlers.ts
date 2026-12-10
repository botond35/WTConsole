import {
  billingRequests,
  DEFAULT_TAX_PROFILE,
  paths,
  taxProfileSchema,
  taxTotals,
  todayIn,
  TRIAL_DAYS,
  type BillingDoc,
  type BillingInterval,
  type BookingDoc,
  type BookingSettingsDoc,
  type BusinessDoc,
  type PlanId,
  type ReceiptDoc,
  type ReceiptInvoice,
  type SubscriptionStatus,
} from "@wt/shared";
import type { z } from "zod";
import { billingOf, memberOf, requireEdit, requireFeature, requireOwner } from "./access.ts";
import { decryptSecret, encryptSecret, randomToken } from "./crypto.ts";
import { HttpError, type Env } from "./env.ts";
import { Firestore } from "./firestore.ts";
import { verifyIdToken } from "./idtoken.ts";
import { fromStripeAmount, Stripe, toStripeAmount, verifyStripeSignature } from "./stripe.ts";
import { invoicePdf, issueInvoice, stornoInvoice, SzamlazzError } from "./szamlazz.ts";

export interface Ctx {
  req: Request;
  env: Env;
  fs: Firestore;
  stripe: Stripe;
}

async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "bad_json");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, "bad_request");
  return r.data;
}

const now = () => new Date();

/* ── billing/{bizId} defaults ─────────────────────────────────────────── */

function emptyBilling(): Omit<BillingDoc, "updatedAt" | "currentPeriodEnd"> & { updatedAt: Date; currentPeriodEnd: Date | null } {
  return {
    plan: "free",
    status: "none",
    interval: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    trialUsed: false,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    connect: null,
    invoicing: null,
    updatedAt: now(),
  };
}

/** Write fields to billing/{bizId}, creating the document with defaults the first time. */
async function saveBilling(fs: Firestore, bizId: string, fields: Record<string, unknown>): Promise<void> {
  const path = paths.billing(bizId);
  const updated = await fs.patch(path, { ...fields, updatedAt: now() }, { exists: true });
  if (updated) return;
  const created = await fs.patch(path, { ...emptyBilling(), ...fields }, { exists: false });
  if (!created) await fs.patch(path, { ...fields, updatedAt: now() }, { exists: true }); // lost a race with another create
}

/* ── WT subscription ──────────────────────────────────────────────────── */

function priceFor(env: Env, plan: "pro" | "team", interval: BillingInterval): string {
  const id = { pro: { month: env.PRICE_PRO_MONTH, year: env.PRICE_PRO_YEAR }, team: { month: env.PRICE_TEAM_MONTH, year: env.PRICE_TEAM_YEAR } }[plan][interval];
  if (!id) throw new HttpError(503, "price_not_configured");
  return id;
}

function planOfPrice(env: Env, priceId: string): PlanId {
  if (priceId === env.PRICE_PRO_MONTH || priceId === env.PRICE_PRO_YEAR) return "pro";
  if (priceId === env.PRICE_TEAM_MONTH || priceId === env.PRICE_TEAM_YEAR) return "team";
  return "free";
}

export async function subscriptionCheckout(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, plan, interval } = await body(c.req, billingRequests.subscriptionCheckout);
  const { member } = await requireOwner(c.fs, bizId, caller);
  const price = priceFor(c.env, plan, interval);
  const billing = await billingOf(c.fs, bizId);
  if (billing.stripeSubscriptionId && ["active", "trialing", "past_due"].includes(billing.status ?? "")) throw new HttpError(409, "already_subscribed");

  let customer = billing.stripeCustomerId ?? null;
  if (!customer) {
    const biz = await c.fs.require<BusinessDoc>(paths.business(bizId));
    const cus = await c.stripe.call<{ id: string }>(
      "POST",
      "/customers",
      { name: biz.data.name, email: member.email || undefined, metadata: { bizId }, preferred_locales: ["hu"] },
      { idempotencyKey: `customer-${bizId}` },
    );
    customer = cus.id;
    await saveBilling(c.fs, bizId, { stripeCustomerId: customer });
  }

  const session = await c.stripe.call<{ url: string }>("POST", "/checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: bizId,
    line_items: [{ price, quantity: 1 }],
    subscription_data: { metadata: { bizId }, trial_period_days: billing.trialUsed ? undefined : TRIAL_DAYS },
    metadata: { bizId, kind: "subscription" },
    allow_promotion_codes: true,
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    success_url: `${c.env.APP_URL}/console/billing?checkout=success`,
    cancel_url: `${c.env.APP_URL}/console/billing?checkout=cancel`,
    locale: "auto",
  });
  return json({ url: session.url });
}

export async function subscriptionPortal(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId } = await body(c.req, billingRequests.bizOnly);
  await requireOwner(c.fs, bizId, caller);
  const billing = await billingOf(c.fs, bizId);
  if (!billing.stripeCustomerId) throw new HttpError(409, "no_customer");
  const s = await c.stripe.call<{ url: string }>("POST", "/billing_portal/sessions", { customer: billing.stripeCustomerId, return_url: `${c.env.APP_URL}/console/billing` });
  return json({ url: s.url });
}

interface StripeSubscription {
  id: string;
  status: SubscriptionStatus;
  cancel_at_period_end: boolean;
  current_period_end?: number;
  trial_end: number | null;
  metadata: { bizId?: string };
  customer: string;
  items: { data: { current_period_end?: number; price: { id: string; recurring: { interval: BillingInterval } | null } }[] };
}

/** Always re-read the subscription from Stripe, so out-of-order webhooks cannot leave a stale state. */
async function syncSubscription(c: Ctx, subscriptionId: string): Promise<void> {
  const sub = await c.stripe.call<StripeSubscription>("GET", `/subscriptions/${subscriptionId}`);
  const bizId = sub.metadata.bizId;
  if (!bizId) return;
  const billing = await billingOf(c.fs, bizId);
  if (billing.stripeCustomerId && billing.stripeCustomerId !== sub.customer) return; // not this business's customer
  const item = sub.items.data[0];
  const ended = ["canceled", "incomplete_expired"].includes(sub.status);
  const periodEnd = sub.current_period_end ?? item?.current_period_end;
  await saveBilling(c.fs, bizId, {
    plan: ended ? "free" : planOfPrice(c.env, item?.price.id ?? ""),
    status: sub.status,
    interval: item?.price.recurring?.interval ?? null,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    trialUsed: billing.trialUsed || !!sub.trial_end,
    stripeCustomerId: sub.customer,
    stripeSubscriptionId: ended ? null : sub.id,
  });
}

/* ── Stripe Connect: the business receives client payments ────────────── */

export async function connectOnboard(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId } = await body(c.req, billingRequests.bizOnly);
  const { member } = await requireOwner(c.fs, bizId, caller);
  const billing = await billingOf(c.fs, bizId);
  requireFeature(billing, "onlinePayments");

  let accountId = billing.connect?.accountId;
  if (!accountId) {
    const biz = await c.fs.require<BusinessDoc>(paths.business(bizId));
    const acct = await c.stripe.call<{ id: string }>(
      "POST",
      "/accounts",
      {
        type: "express",
        country: biz.data.contact.address.country || "HU",
        email: member.email || undefined,
        business_profile: { name: biz.data.name, url: biz.data.slug ? `${c.env.APP_URL}/${biz.data.slug}` : undefined, mcc: "7299" },
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        metadata: { bizId },
      },
      { idempotencyKey: `connect-${bizId}` },
    );
    accountId = acct.id;
    await saveBilling(c.fs, bizId, { connect: { accountId, chargesEnabled: false, detailsSubmitted: false } });
  }
  const link = await c.stripe.call<{ url: string }>("POST", "/account_links", {
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${c.env.APP_URL}/console/billing?connect=refresh`,
    return_url: `${c.env.APP_URL}/console/billing?connect=return`,
  });
  return json({ url: link.url });
}

/** Re-read the connected account (the page calls this when Stripe sends the owner back). */
export async function connectStatus(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId } = await body(c.req, billingRequests.bizOnly);
  await memberOf(c.fs, bizId, caller);
  const billing = await billingOf(c.fs, bizId);
  if (!billing.connect?.accountId) return json({ connect: null });
  const connect = await syncAccount(c, bizId, billing.connect.accountId);
  return json({ connect });
}

async function syncAccount(c: Ctx, bizId: string, accountId: string) {
  const a = await c.stripe.call<{ id: string; charges_enabled: boolean; details_submitted: boolean }>("GET", `/accounts/${accountId}`);
  const connect = { accountId: a.id, chargesEnabled: a.charges_enabled, detailsSubmitted: a.details_submitted };
  await saveBilling(c.fs, bizId, { connect });
  return connect;
}

export async function connectDashboard(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId } = await body(c.req, billingRequests.bizOnly);
  await requireOwner(c.fs, bizId, caller);
  const billing = await billingOf(c.fs, bizId);
  if (!billing.connect?.accountId) throw new HttpError(409, "payments_not_connected");
  const l = await c.stripe.call<{ url: string }>("POST", `/accounts/${billing.connect.accountId}/login_links`);
  return json({ url: l.url });
}

/* ── Client payments ──────────────────────────────────────────────────── */

function connectedAccount(billing: Partial<BillingDoc>): string {
  requireFeature(billing, "onlinePayments");
  if (!billing.connect?.accountId || !billing.connect.chargesEnabled) throw new HttpError(409, "payments_not_connected");
  return billing.connect.accountId;
}

async function checkout(
  c: Ctx,
  account: string,
  o: { name: string; amount: number; currency: string; metadata: Record<string, string>; email?: string; back: string },
): Promise<string> {
  const bps = Number(c.env.PLATFORM_FEE_BPS || 0);
  const unit = toStripeAmount(o.amount, o.currency);
  const fee = bps > 0 ? Math.round((unit * bps) / 10_000) : undefined;
  const back = encodeURIComponent(o.back);
  const s = await c.stripe.call<{ url: string }>(
    "POST",
    "/checkout/sessions",
    {
      mode: "payment",
      line_items: [{ quantity: 1, price_data: { currency: o.currency.toLowerCase(), unit_amount: unit, product_data: { name: o.name } } }],
      payment_intent_data: { application_fee_amount: fee, metadata: o.metadata },
      metadata: o.metadata,
      customer_email: o.email || undefined,
      success_url: `${c.env.APP_URL}/paid?status=success&back=${back}`,
      cancel_url: `${c.env.APP_URL}/paid?status=cancel&back=${back}`,
      locale: "auto",
    },
    { account },
  );
  return s.url;
}

/** Staff create a shareable pay link for an unpaid receipt. */
export async function receiptPayLink(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, receiptId } = await body(c.req, billingRequests.receipt);
  await requireEdit(c.fs, bizId, caller, "invoices");
  connectedAccount(await billingOf(c.fs, bizId));
  const r = await c.fs.require<ReceiptDoc>(paths.receipt(bizId, receiptId));
  if (r.data.status !== "issued") throw new HttpError(409, "not_payable");
  if (r.data.online?.url) return json({ url: r.data.online.url });

  const token = randomToken(18);
  const url = `${c.env.WORKER_URL}/p/${token}`;
  await c.fs.patch(paths.payLink(token), { bizId, receiptId, createdBy: caller.uid, createdAt: now() }, { exists: false });
  const ok = await c.fs.patch(paths.receipt(bizId, receiptId), { online: { token, url, status: "open", paidAt: null, sessionId: null } }, { updateTime: r.updateTime! });
  if (!ok) throw new HttpError(409, "conflict");
  return json({ url });
}

/** Public: a client opens the pay link → fresh Stripe Checkout for the current amount. */
export async function openPayLink(c: Ctx, token: string): Promise<Response> {
  const done = (status: string) => Response.redirect(`${c.env.APP_URL}/paid?status=${status}`, 303);
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return done("invalid");
  const link = await c.fs.get<{ bizId: string; receiptId: string }>(paths.payLink(token));
  if (!link.exists) return done("invalid");
  const { bizId, receiptId } = link.data;
  const r = await c.fs.get<ReceiptDoc>(paths.receipt(bizId, receiptId));
  if (!r.exists || r.data.online?.token !== token) return done("invalid");
  if (r.data.status === "paid") return done("already");
  if (r.data.status === "void") return done("invalid");

  let account: string;
  try {
    account = connectedAccount(await billingOf(c.fs, bizId));
  } catch {
    return done("unavailable");
  }
  const biz = await c.fs.require<BusinessDoc>(paths.business(bizId));
  const url = await checkout(c, account, {
    name: `${biz.data.name} – ${r.data.number}`,
    amount: r.data.total,
    currency: r.data.currency,
    metadata: { kind: "receipt", bizId, receiptId, token },
    back: biz.data.slug ? `/${biz.data.slug}` : "/",
  });
  return Response.redirect(url, 303);
}

/** Public booking page: the visitor who made the booking pays for it. */
export async function bookingCheckout(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, bookingId } = await body(c.req, billingRequests.booking);
  const b = await c.fs.require<BookingDoc>(paths.booking(bizId, bookingId));
  if (b.data.createdBy !== caller.uid) throw new HttpError(403, "forbidden");
  if (b.data.payment) throw new HttpError(409, "already_paid");
  if (["cancelled", "no_show"].includes(b.data.status)) throw new HttpError(409, "not_payable");
  if (!(b.data.service.priceAmount > 0)) throw new HttpError(409, "not_payable");
  const settings = await c.fs.require<BookingSettingsDoc>(paths.bookingSettings(bizId));
  if (!settings.data.onlinePayments) throw new HttpError(409, "payments_off");
  const account = connectedAccount(await billingOf(c.fs, bizId));
  const biz = await c.fs.require<BusinessDoc>(paths.business(bizId));
  const url = await checkout(c, account, {
    name: `${biz.data.name} – ${b.data.service.name} (${b.data.date})`,
    amount: b.data.service.priceAmount,
    currency: b.data.service.currency,
    metadata: { kind: "booking", bizId, bookingId },
    email: b.data.contact.email,
    back: biz.data.slug ? `/${biz.data.slug}` : "/",
  });
  return json({ url });
}

/* ── Webhooks ─────────────────────────────────────────────────────────── */

interface StripeEvent {
  id: string;
  type: string;
  account?: string;
  data: { object: Record<string, unknown> };
}

interface CheckoutSession {
  id: string;
  mode: string;
  payment_status: string;
  amount_total: number;
  currency: string;
  subscription: string | null;
  metadata: Record<string, string>;
}

export async function stripeWebhook(c: Ctx): Promise<Response> {
  const payload = await c.req.text();
  const sig = c.req.headers.get("stripe-signature");
  const ok =
    (await verifyStripeSignature(payload, sig, c.env.STRIPE_WEBHOOK_SECRET)) ||
    (!!c.env.STRIPE_CONNECT_WEBHOOK_SECRET && (await verifyStripeSignature(payload, sig, c.env.STRIPE_CONNECT_WEBHOOK_SECRET)));
  if (!ok) return new Response("bad signature", { status: 400 });

  const event = JSON.parse(payload) as StripeEvent;
  const o = event.data.object;
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      if (!event.account) await syncSubscription(c, o.id as string);
      break;

    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = o as unknown as CheckoutSession;
      if (!event.account && s.mode === "subscription" && s.subscription) await syncSubscription(c, s.subscription);
      else if (event.account && s.mode === "payment" && s.payment_status === "paid") await clientPaid(c, event.account, s);
      break;
    }

    case "account.updated": {
      const acct = o as { id: string; metadata?: { bizId?: string } };
      const bizId = acct.metadata?.bizId;
      if (bizId && (await billingOf(c.fs, bizId)).connect?.accountId === acct.id) await syncAccount(c, bizId, acct.id);
      break;
    }
  }
  return json({ received: true });
}

async function clientPaid(c: Ctx, account: string, s: CheckoutSession): Promise<void> {
  const { kind, bizId } = s.metadata;
  if (!bizId || (await billingOf(c.fs, bizId)).connect?.accountId !== account) return; // not from this business's account
  const amount = fromStripeAmount(s.amount_total, s.currency);

  if (kind === "receipt" && s.metadata.receiptId) {
    const path = paths.receipt(bizId, s.metadata.receiptId);
    const r = await c.fs.get<ReceiptDoc>(path);
    if (!r.exists || r.data.online?.token !== s.metadata.token) return;
    const fields: Record<string, unknown> = { "online.status": "paid", "online.paidAt": now(), "online.sessionId": s.id };
    if (r.data.status === "issued" && amount >= r.data.total) Object.assign(fields, { status: "paid", paidAt: now(), paymentMethod: "online" });
    await c.fs.patch(path, fields, { exists: true });
  } else if (kind === "booking" && s.metadata.bookingId) {
    const path = paths.booking(bizId, s.metadata.bookingId);
    const b = await c.fs.get<BookingDoc>(path);
    if (!b.exists || b.data.payment) return;
    await c.fs.patch(path, { payment: { status: "paid", amount, currency: s.currency.toUpperCase(), paidAt: now(), sessionId: s.id } }, { exists: true });
  }
}

/* ── Számlázz.hu tax invoices ─────────────────────────────────────────── */

async function agentKey(c: Ctx, bizId: string): Promise<string> {
  const s = await c.fs.get<{ szamlazzKey?: string | null }>(paths.billingSecret(bizId));
  if (!s.data.szamlazzKey) throw new HttpError(409, "invoicing_not_connected");
  return decryptSecret(s.data.szamlazzKey, c.env.SECRETS_KEY, bizId);
}

export async function saveInvoicingKey(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, agentKey: key } = await body(c.req, billingRequests.invoicingKey);
  await requireOwner(c.fs, bizId, caller);
  if (!key) {
    await c.fs.patch(paths.billingSecret(bizId), { szamlazzKey: null });
    await saveBilling(c.fs, bizId, { invoicing: { provider: "szamlazz", connected: false, connectedAt: null } });
    return json({ connected: false });
  }
  if (key.length < 20) throw new HttpError(400, "bad_agent_key");
  await c.fs.patch(paths.billingSecret(bizId), { szamlazzKey: await encryptSecret(key, c.env.SECRETS_KEY, bizId) });
  await saveBilling(c.fs, bizId, { invoicing: { provider: "szamlazz", connected: true, connectedAt: now() } });
  return json({ connected: true });
}

export async function issueTaxInvoice(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, receiptId, buyer } = await body(c.req, billingRequests.issueInvoice);
  await requireEdit(c.fs, bizId, caller, "invoices");
  requireFeature(await billingOf(c.fs, bizId), "taxInvoices");
  const prof = await c.fs.get(paths.taxProfile(bizId));
  const parsed = taxProfileSchema.safeParse({ ...DEFAULT_TAX_PROFILE, ...prof.data });
  if (!prof.exists || !parsed.success) throw new HttpError(409, "tax_profile_missing");
  const profile = parsed.data;
  const key = await agentKey(c, bizId);

  const path = paths.receipt(bizId, receiptId);
  const r = await c.fs.require<ReceiptDoc>(path);
  if (r.data.status === "void") throw new HttpError(409, "receipt_void");
  if (r.data.invoice && ["issued", "pending"].includes(r.data.invoice.status)) throw new HttpError(409, "already_invoiced");

  const totals = taxTotals(r.data.lines, profile);
  const pending: ReceiptInvoice = {
    provider: "szamlazz",
    status: "pending",
    number: null,
    stornoNumber: null,
    buyer,
    ...totals,
    vatKey: profile.vatMode === "vat" ? String(profile.vatRate) : profile.vatMode.toUpperCase(),
    error: null,
    issuedAt: null,
    cancelledAt: null,
  };
  // Compare-and-set on the receipt: two clicks cannot issue two invoices.
  if (!(await c.fs.patch(path, { invoice: pending }, { updateTime: r.updateTime! }))) throw new HttpError(409, "conflict");

  const today = todayIn("Europe/Budapest");
  try {
    const res = await issueInvoice({
      agentKey: key,
      profile,
      buyer,
      lines: r.data.lines,
      currency: r.data.currency,
      issueDate: today,
      fulfilmentDate: r.data.issueDate <= today ? r.data.issueDate : today,
      dueDate: r.data.status === "paid" || r.data.dueDate < today ? today : r.data.dueDate,
      paid: r.data.status === "paid",
      paymentMethod: r.data.paymentMethod,
      orderNumber: r.data.number,
      note: r.data.note,
      externalId: `${bizId}-${receiptId}`,
    });
    await c.fs.patch(path, { "invoice.status": "issued", "invoice.number": res.number, "invoice.issuedAt": now() });
    return json({ number: res.number });
  } catch (e) {
    const msg = e instanceof SzamlazzError ? `${e.code}: ${e.message}` : "network_error";
    await c.fs.patch(path, { "invoice.status": "failed", "invoice.error": msg.slice(0, 300) });
    throw new HttpError(502, msg);
  }
}

export async function cancelTaxInvoice(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, receiptId } = await body(c.req, billingRequests.receipt);
  await requireEdit(c.fs, bizId, caller, "invoices");
  const path = paths.receipt(bizId, receiptId);
  const r = await c.fs.require<ReceiptDoc>(path);
  const inv = r.data.invoice;
  if (!inv || inv.status !== "issued" || !inv.number) throw new HttpError(409, "not_invoiced");
  const key = await agentKey(c, bizId);
  try {
    const storno = await stornoInvoice(key, inv.number, todayIn("Europe/Budapest"), `${bizId}-${receiptId}-st`);
    await c.fs.patch(path, { "invoice.status": "cancelled", "invoice.stornoNumber": storno, "invoice.cancelledAt": now() });
    return json({ stornoNumber: storno });
  } catch (e) {
    throw new HttpError(502, e instanceof SzamlazzError ? `${e.code}: ${e.message}` : "network_error");
  }
}

export async function taxInvoicePdf(c: Ctx): Promise<Response> {
  const caller = await verifyIdToken(c.req, c.env);
  const { bizId, receiptId } = await body(c.req, billingRequests.receipt);
  const { perms } = await memberOf(c.fs, bizId, caller);
  if (perms.invoices === "none") throw new HttpError(403, "forbidden");
  const r = await c.fs.require<ReceiptDoc>(paths.receipt(bizId, receiptId));
  const which = new URL(c.req.url).searchParams.get("which");
  const number = which === "storno" ? r.data.invoice?.stornoNumber : r.data.invoice?.number;
  if (!number) throw new HttpError(404, "not_invoiced");
  const pdf = await invoicePdf(await agentKey(c, bizId), number).catch((e) => {
    throw new HttpError(502, e instanceof SzamlazzError ? `${e.code}: ${e.message}` : "network_error");
  });
  return new Response(pdf, { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${number.replace(/[^\w.-]/g, "_")}.pdf"` } });
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}
