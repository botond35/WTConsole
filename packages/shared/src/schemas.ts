/**
 * Document shapes + zod schemas for everything the web app writes.
 *
 * `*Input` schemas validate forms. The `*Doc` types describe what is stored
 * in Firestore (input + server fields). firestore.rules validates the same
 * keys, so a new field here needs a matching change there.
 */

import { z } from "zod";
import { BUSINESS_TYPES, SERVICE_CATEGORIES, type BusinessType, type Modules } from "./businessTypes.ts";
import { isIsoDate, WEEKDAYS } from "./format.ts";
import type { BookingPayment, ReceiptInvoice, ReceiptOnline } from "./billing.ts";
import type { LeaveStatus, LeaveType } from "./leave.ts";
import type { Permissions } from "./permissions.ts";
import type { ShelterInfo } from "./shelter.ts";
import { BREED_TYPES, checkMicrochip, normalizeSerial, PASSPORT_RE, type BookInfo } from "./vaccinations.ts";
import { MAX_CELLS, SLOT_STEPS, type OpeningHours } from "./slots.ts";

/** Firestore Timestamp, kept structural so this package has no Firebase dependency. */
export interface TimestampLike {
  toDate(): Date;
  toMillis(): number;
}

export const LOCALES = ["hu", "en"] as const;
export type AppLocale = (typeof LOCALES)[number];

const trimmed = (max: number) => z.string().trim().max(max);
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const isoDate = z.string().refine(isIsoDate, "invalid_date");
const phone = z
  .string()
  .trim()
  .min(6)
  .max(30)
  .regex(/^[+\d][\d\s()./-]{5,}$/, "invalid_phone");
const optionalEmail = z.union([z.literal(""), z.email().max(200)]);
/** Phone number as accepted everywhere in the app. */
export const phoneSchema = phone;

/* ── Opening hours ───────────────────────────────────────────────────── */

export const timeRangeSchema = z
  .object({ start: hhmm, end: hhmm })
  .refine((r) => r.start < r.end, "end_before_start");

export const openingHoursSchema = z.object(
  Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(timeRangeSchema).max(4)])) as Record<
    (typeof WEEKDAYS)[number],
    z.ZodArray<typeof timeRangeSchema>
  >,
) as unknown as z.ZodType<OpeningHours>;

/* ── Business ────────────────────────────────────────────────────────── */

export const addressSchema = z.object({
  street: trimmed(120),
  city: trimmed(80),
  zip: trimmed(12),
  country: z.string().length(2).default("HU"),
});

export const businessInputSchema = z.object({
  name: requiredText(80),
  type: z.enum(BUSINESS_TYPES),
  contactEmail: optionalEmail,
  contactPhone: z.union([z.literal(""), phone]),
  address: addressSchema,
});
export type BusinessInput = z.infer<typeof businessInputSchema>;

export interface BusinessSettings {
  locale: string; // "hu-HU"
  currency: string; // "HUF"
  timeZone: string; // "Europe/Budapest"
}

export interface BusinessDoc {
  name: string;
  type: BusinessType;
  ownerUid: string;
  mode: "solo" | "team";
  slug: string | null;
  contact: { email: string; phone: string; address: z.infer<typeof addressSchema> };
  settings: BusinessSettings;
  modules: Modules;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/* ── Members & roles ─────────────────────────────────────────────────── */

export interface MemberDoc {
  displayName: string;
  email: string;
  roleId: string; // "owner" | "admin" | "staff" | custom role id
  status: "active" | "suspended";
  color: string;
  joinedAt: TimestampLike;
  inviteToken: string | null;
  /** Weekly work schedule (repeats every week), edited by whoever manages the team. */
  schedule?: OpeningHours;
  /** Set by the member on their profile. */
  phone?: string;
}

/* ── Leave: businesses/{id}/leaveRequests/{id} ────────────────────────── */

export interface LeaveRequestDoc {
  staffUid: string;
  staffName: string;
  type: LeaveType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD, inclusive
  days: number; // working days it takes
  reason: string;
  noticeDays: number;
  violatesNotice: boolean;
  status: LeaveStatus;
  createdBy: string;
  createdAt: TimestampLike;
  decidedBy: string | null;
  decidedAt: TimestampLike | null;
  decisionNote: string;
}

export interface RoleDoc {
  name: string;
  permissions: Permissions;
}

export interface InvitationDoc {
  bizId: string;
  bizName: string;
  roleId: string;
  email: string; // "" = anyone with the link
  createdBy: string;
  createdAt: TimestampLike;
  expiresAt: TimestampLike;
  usedBy: string | null;
  usedAt: TimestampLike | null;
  revoked: boolean;
}

/* ── Public booking settings: businesses/{id}/public/booking ─────────── */

export const bookingSettingsSchema = z.object({
  acceptingBookings: z.boolean(),
  slotStepMin: z.union(SLOT_STEPS.map((s) => z.literal(s)) as unknown as [z.ZodLiteral<15>, z.ZodLiteral<30>, z.ZodLiteral<60>]),
  leadMinutes: z.int().min(0).max(7 * 24 * 60),
  horizonDays: z.int().min(1).max(365),
  openingHours: openingHoursSchema,
  notifyEmail: optionalEmail,
});
export type BookingSettingsInput = z.infer<typeof bookingSettingsSchema>;

export interface BookingSettingsDoc extends BookingSettingsInput {
  bizId: string;
  businessName: string;
  staffUids: string[];
  defaultStaffUid: string;
  timeZone: string;
  locale: string;
  currency: string;
  /** Visitors may pay online right after booking (needs Stripe connected + a paid plan; the worker re-checks). */
  onlinePayments?: boolean;
}

/* ── Services ────────────────────────────────────────────────────────── */

export const serviceInputSchema = z.object({
  name: requiredText(80),
  description: trimmed(600),
  category: z.enum(SERVICE_CATEGORIES),
  priceAmount: z.int().min(0).max(100_000_000),
  durationMin: z.int().min(5).max(24 * 60),
  bufferMin: z.int().min(0).max(240),
  active: z.boolean(),
  publicVisible: z.boolean(),
});
export type ServiceInput = z.infer<typeof serviceInputSchema>;

export interface ServiceDoc extends ServiceInput {
  currency: string;
  sort: number;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/* ── Clients & dogs ──────────────────────────────────────────────────── */

export const clientInputSchema = z.object({
  name: requiredText(100),
  email: optionalEmail,
  phone: z.union([z.literal(""), phone]),
  address: trimmed(200),
  notes: trimmed(2000),
});
export type ClientInput = z.infer<typeof clientInputSchema>;

export interface ClientDoc extends ClientInput {
  source: "manual" | "booking" | "adoption";
  /** The owner unsubscribed from reminder emails (link in the email, or set in the console). */
  remindersOff?: boolean;
  /** lower-cased words of name/email/phone for prefix search */
  search: string[];
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

export const DOG_SEX = ["male", "female", "unknown"] as const;
export const DOG_STATUS = ["active", "in_care", "adoptable", "adopted", "deceased"] as const;

const optDate = z.union([z.literal(""), isoDate]);

/**
 * A dog, with what the health book's first page asks for (164/2008 FVM):
 * breed and its kind, sex and neutering, colour and markings, transponder.
 * Species is always "eb" (dog) in this app.
 */
export const dogInputSchema = z
  .object({
    clientId: z.string().nullable(),
    name: requiredText(60),
    breed: trimmed(80),
    breedType: z.union([z.literal(""), z.enum(BREED_TYPES)]),
    sex: z.enum(DOG_SEX),
    birthDate: optDate,
    weightKg: z.number().min(0).max(150).nullable(),
    color: trimmed(60),
    /** Különös ismertetőjegyek. */
    markings: trimmed(300),
    microchip: z
      .string()
      .transform((s) => s.replace(/\D/g, ""))
      .superRefine((s, ctx) => {
        const c = s ? checkMicrochip(s) : null;
        if (c && !c.ok) ctx.addIssue({ code: "custom", message: c.reason });
      }),
    chipDate: optDate,
    /** Where on the body the transponder was implanted. */
    chipLocation: trimmed(60),
    passportNo: z
      .string()
      .transform(normalizeSerial)
      .pipe(z.union([z.literal(""), z.string().regex(PASSPORT_RE, "invalid_passport")])),
    neutered: z.boolean(),
    neuteredDate: optDate,
    notes: trimmed(2000),
    status: z.enum(DOG_STATUS),
  })
  .superRefine((d, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (d.neuteredDate && !d.neutered) issue("neuteredDate", "neutered_date_without_neutered");
    if (d.chipDate && !d.microchip) issue("chipDate", "chip_date_without_chip");
    if (d.birthDate) {
      if (d.chipDate && d.chipDate < d.birthDate) issue("chipDate", "before_birth");
      if (d.neuteredDate && d.neuteredDate < d.birthDate) issue("neuteredDate", "before_birth");
    }
  });
export type DogInput = z.output<typeof dogInputSchema>;

export interface DogDoc extends DogInput {
  photoUrl: string;
  /** Shelter dogs: intake and care details (shelter.ts). */
  shelter?: ShelterInfo | null;
  /** The health book document itself (okirat); null until recorded. */
  book?: BookInfo | null;
  /** Active owner's share link of the book (vaccinationShares/{token}). */
  vaxShareToken?: string | null;
  /** Latest ownerChanges entry; the rules require a new one whenever clientId changes. */
  ownerChangeId?: string | null;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/** Fill fields added after a dog was first saved (e.g. dogs created from a booking). */
export function withDogDefaults<T extends Partial<DogDoc>>(d: T): T & DogInput & { book: BookInfo | null } {
  return {
    clientId: null,
    name: "",
    breed: "",
    breedType: "",
    sex: "unknown",
    birthDate: "",
    weightKg: null,
    color: "",
    markings: "",
    microchip: "",
    chipDate: "",
    chipLocation: "",
    passportNo: "",
    neutered: false,
    neuteredDate: "",
    notes: "",
    status: "active",
    ...d,
    book: d.book ?? null,
  } as T & DogInput & { book: BookInfo | null };
}

/* ── Bookings ────────────────────────────────────────────────────────── */

export const BOOKING_STATUS = ["pending", "confirmed", "cancelled", "completed", "no_show"] as const;
export type BookingStatus = (typeof BOOKING_STATUS)[number];

/** What a visitor fills in on the public page. */
export const publicBookingInputSchema = z.object({
  serviceId: z.string().min(1),
  date: isoDate,
  startMin: z.int().min(0).max(24 * 60 - 1),
  contact: z.object({ name: requiredText(100), phone, email: optionalEmail }),
  dog: z.object({ name: requiredText(60), breed: trimmed(80) }),
  notes: trimmed(1000),
  consent: z.literal(true),
});
export type PublicBookingInput = z.infer<typeof publicBookingInputSchema>;

export interface BookingDoc {
  serviceId: string;
  service: { name: string; durationMin: number; bufferMin: number; priceAmount: number; currency: string };
  staffUid: string;
  date: string;
  startMin: number;
  endMin: number;
  step: number;
  cells: number; // 1..MAX_CELLS
  startAt: TimestampLike;
  status: BookingStatus;
  source: "public" | "console";
  contact: { name: string; phone: string; email: string };
  dog: { name: string; breed: string };
  clientId: string | null;
  dogId: string | null;
  notes: string;
  internalNotes: string;
  locale: AppLocale;
  consent: boolean;
  createdBy: string;
  createdAt: TimestampLike;
  decidedBy: string | null;
  decidedAt: TimestampLike | null;
  emailLog: Partial<Record<"created" | "confirmed" | "cancelled", TimestampLike>>;
  /** Set by the billing worker when the client paid online. */
  payment?: BookingPayment;
}

export interface SlotLockDoc {
  kind: "booking" | "block";
  bookingId: string | null;
  staffUid: string;
  date: string;
  startMin: number;
}

export const BOOKING_MAX_CELLS = MAX_CELLS;

/* ── Receipts; a receipt can become a tax invoice through Számlázz.hu (billing.ts) ── */

/** Methods a person can pick by hand. "online" is set only by the billing worker (Stripe). */
export const PAYMENT_METHODS = ["cash", "card", "transfer", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number] | "online";

export const receiptLineSchema = z.object({
  name: requiredText(120),
  qty: z.int().min(1).max(999),
  unitAmount: z.int().min(0).max(100_000_000),
  serviceId: z.string().nullable(),
});

export const receiptInputSchema = z.object({
  clientId: z.string().nullable(),
  clientName: requiredText(100),
  bookingIds: z.array(z.string()).max(20),
  lines: z.array(receiptLineSchema).min(1).max(50),
  issueDate: isoDate,
  dueDate: isoDate,
  note: trimmed(500),
});
export type ReceiptInput = z.infer<typeof receiptInputSchema>;

export interface ReceiptDoc extends ReceiptInput {
  seq: number;
  number: string; // "WT-2026-000123"
  total: number;
  currency: string;
  status: "issued" | "paid" | "void";
  paidAt: TimestampLike | null;
  paymentMethod: PaymentMethod | null;
  createdBy: string;
  createdAt: TimestampLike;
  /** Tax invoice issued from this receipt (billing worker). */
  invoice?: ReceiptInvoice;
  /** Online pay link (billing worker). */
  online?: ReceiptOnline;
}

export function receiptTotal(lines: { qty: number; unitAmount: number }[]): number {
  return lines.reduce((s, l) => s + l.qty * l.unitAmount, 0);
}

export function receiptNumber(year: number, seq: number, prefix = "WT"): string {
  return `${prefix}-${year}-${String(seq).padStart(6, "0")}`;
}

/* ── Public page: pages/{slug} ───────────────────────────────────────── */

export const BLOCK_STYLES = ["plain", "tinted", "accent", "dark"] as const;
export const BLOCK_ALIGNS = ["left", "center"] as const;

/** Fields every block may carry: a stable id (editor key) and a look. */
const blockBase = {
  id: z.string().max(40).optional(),
  style: z.enum(BLOCK_STYLES).optional(),
  align: z.enum(BLOCK_ALIGNS).optional(),
};
const url = trimmed(1000);

export const pageBlockSchema = z.discriminatedUnion("type", [
  z.object({ ...blockBase, type: z.literal("hero"), title: requiredText(120), subtitle: trimmed(300), imageUrl: url, ctaLabel: trimmed(40) }),
  z.object({ ...blockBase, type: z.literal("about"), title: trimmed(120), body: trimmed(4000) }),
  z.object({ ...blockBase, type: z.literal("services"), title: trimmed(120) }),
  z.object({ ...blockBase, type: z.literal("booking"), title: trimmed(120) }),
  z.object({ ...blockBase, type: z.literal("gallery"), title: trimmed(120), images: z.array(url).max(24) }),
  z.object({
    ...blockBase,
    type: z.literal("team"),
    title: trimmed(120),
    people: z.array(z.object({ name: requiredText(80), role: trimmed(80), photoUrl: url })).max(30),
  }),
  z.object({ ...blockBase, type: z.literal("adoption"), title: trimmed(120) }),
  z.object({ ...blockBase, type: z.literal("contact"), title: trimmed(120), showMap: z.boolean() }),
  // Free-form blocks (the editor lets owners add as many as they like)
  z.object({ ...blockBase, type: z.literal("text"), title: trimmed(120), body: trimmed(6000) }),
  z.object({ ...blockBase, type: z.literal("image"), imageUrl: url, caption: trimmed(200), wide: z.boolean() }),
  z.object({
    ...blockBase,
    type: z.literal("cta"),
    title: trimmed(120),
    body: trimmed(600),
    buttonLabel: trimmed(40),
    /** "booking" scrolls to the booking section; otherwise a URL (https:, mailto:, tel:). */
    target: trimmed(1000),
  }),
  z.object({ ...blockBase, type: z.literal("faq"), title: trimmed(120), items: z.array(z.object({ q: trimmed(200), a: trimmed(2000) })).max(30) }),
  z.object({
    ...blockBase,
    type: z.literal("testimonials"),
    title: trimmed(120),
    items: z.array(z.object({ quote: trimmed(600), author: trimmed(80) })).max(20),
  }),
  z.object({ ...blockBase, type: z.literal("hours"), title: trimmed(120) }),
  z.object({ ...blockBase, type: z.literal("links"), title: trimmed(120), items: z.array(z.object({ label: trimmed(60), url })).max(12) }),
]);
export type PageBlock = z.infer<typeof pageBlockSchema>;
export type PageBlockType = PageBlock["type"];
export const MAX_PAGE_BLOCKS = 40;

/** Only links that cannot run script: http(s), mailto, tel, or an in-page anchor. */
export function safeUrl(u: string): string | null {
  const v = u.trim();
  if (/^#[\w-]+$/.test(v)) return v;
  try {
    const parsed = new URL(v);
    return ["https:", "http:", "mailto:", "tel:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

export const pageThemeSchema = z.object({
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  font: z.enum(["sans", "serif", "rounded"]),
  /** Corner style of cards and buttons. */
  radius: z.enum(["soft", "round", "square"]).optional(),
});
export type PageTheme = z.infer<typeof pageThemeSchema>;

export interface PageDoc {
  bizId: string;
  published: boolean;
  businessName: string;
  businessType: BusinessType;
  theme: z.infer<typeof pageThemeSchema>;
  blocks: PageBlock[];
  contact: { email: string; phone: string; address: string };
  seo: { title: string; description: string };
  updatedAt: TimestampLike;
  updatedBy: string;
}

/* ── Directory: directory/{bizId} (public, opt-in) ───────────────────── */

export interface DirectoryDoc {
  name: string;
  type: BusinessType;
  slug: string;
  city: string;
  cityKey: string; // normalised for equality filters
  geohash: string | null;
  summary: string;
  logoUrl: string;
  updatedAt: TimestampLike;
}

/* ── Notifications ───────────────────────────────────────────────────── */

export interface NotificationDoc {
  type: "booking_new" | "booking_cancelled" | "leave_request" | "leave_decided" | "member_joined";
  title: string;
  refPath: string;
  readBy: string[];
  createdAt: TimestampLike;
}

/** Search tokens for clients: every word plus its prefixes ≥ 2 chars (max 40 tokens). */
export function searchTokens(...fields: string[]): string[] {
  const words = fields
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9@.+]+/)
    .filter((w) => w.length >= 2);
  const tokens = new Set<string>();
  for (const w of words) for (let i = 2; i <= Math.min(w.length, 12); i++) tokens.add(w.slice(0, i));
  return [...tokens].slice(0, 40);
}
