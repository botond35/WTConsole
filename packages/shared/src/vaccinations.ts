/**
 * Digital pet health book ("Kisállat Egészségügyi Könyv", 164/2008. (XII. 20.)
 * FVM rendelet), modelled on the paper booklet and on PetVetData:
 *
 *   dog.book                                  – the document itself (serial, issuer, status)
 *   businesses/{biz}/vaccinations/{id}        – one shot per doc (1:N with the dog)
 *   businesses/{biz}/treatments/{id}          – deworming, parasites, surgery, screening, allergy (1:N)
 *   businesses/{biz}/ownerChanges/{id}        – append-only owner (tartó) history
 *   chipRegistry/{microchip}                  – public lookup: name, species, breed, "registered"
 *   vaccinationShares/{token}                 – owner's read-only copy (link / QR)
 *
 * firestore.rules validates the same keys; change both together.
 */

import { z } from "zod";
import { addDays, daysBetween, isIsoDate } from "./format.ts";
import type { TimestampLike } from "./schemas.ts";

/* ── Identifiers ─────────────────────────────────────────────────────── */

/** Hungary's ISO 3166 numeric code: the first three digits of a domestic chip. */
export const HU_CHIP_PREFIX = "348";

export type ChipCheck =
  | { ok: true; origin: "hu" | "country" | "manufacturer" }
  | { ok: false; reason: "microchip_15_digits" | "microchip_prefix" };

/**
 * ISO 11784 transponder number: exactly 15 digits. The first three are an
 * ISO 3166 country code (001–899, 348 = Hungary) or a manufacturer code
 * (900–998). 000 does not exist and 999 marks test transponders.
 */
export function checkMicrochip(chip: string): ChipCheck {
  if (!/^\d{15}$/.test(chip)) return { ok: false, reason: "microchip_15_digits" };
  const prefix = Number(chip.slice(0, 3));
  if (prefix === 0 || prefix === 999) return { ok: false, reason: "microchip_prefix" };
  if (chip.startsWith(HU_CHIP_PREFIX)) return { ok: true, origin: "hu" };
  return { ok: true, origin: prefix >= 900 ? "manufacturer" : "country" };
}

/** Uppercase, no spaces: how serials are stored and compared. */
export const normalizeSerial = (s: string) => s.toUpperCase().replace(/\s+/g, "");

/**
 * Booklet serial printed on the cover by the Hungarian Veterinary Chamber
 * (MÁOK): an optional letter prefix and 6–10 digits, e.g. "A1234567".
 */
export const BOOK_SERIAL_RE = /^[A-Z]{0,3}-?\d{6,10}$/;
/** Chamber registration number of a vet (kamarai szám). */
export const VET_LICENSE_RE = /^[A-Z0-9/-]{2,12}$/i;
/** Serial of the rabies hologram sticker. */
export const HOLOGRAM_RE = /^[A-Z0-9-]{5,20}$/;
/** EU pet passport number: country code + serial, e.g. "HU0123456". */
export const PASSPORT_RE = /^[A-Z]{2}-?[A-Z0-9]{4,12}$/;

const trimmed = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1, "required").max(max);
const isoDate = z.string().refine(isIsoDate, "invalid_date");
const optDate = z.union([z.literal(""), isoDate]);
const serial = (re: RegExp, msg: string) => z.string().transform(normalizeSerial).pipe(z.string().regex(re, msg));
const optSerial = (re: RegExp, msg: string) => z.string().transform(normalizeSerial).pipe(z.union([z.literal(""), z.string().regex(re, msg)]));
const vetLicense = z.string().trim().regex(VET_LICENSE_RE, "invalid_vet_license");

/* ── 1. The document (okirat) ────────────────────────────────────────── */

/**
 * Status of the digital copy. It never replaces the stamped paper booklet
 * and its hologram stickers; it only says how far the copy can be trusted.
 */
export const CERT_STATUS = ["draft", "transcribed", "vet_verified"] as const;
export type CertStatus = (typeof CERT_STATUS)[number];

export const bookInputSchema = z.object({
  serial: serial(BOOK_SERIAL_RE, "invalid_book_serial"),
  issuedAt: isoDate,
  issuerName: required(100),
  issuerLicense: vetLicense,
  clinicName: trimmed(120),
  status: z.enum(CERT_STATUS),
});
export type BookInput = z.infer<typeof bookInputSchema>;
export type BookInfo = BookInput;

/* ── 3. Dog extras (the dog schema itself lives in schemas.ts) ───────── */

/** Törzskönyvezett fajtatiszta / fajtajellegű / keverék. */
export const BREED_TYPES = ["pedigree", "breed_type", "mixed"] as const;
export type BreedType = (typeof BREED_TYPES)[number];

/** Usual implant site; free text is allowed too. */
export const CHIP_LOCATIONS = ["neck_left", "neck_right", "between_shoulders", "other"] as const;

/* ── 4. Vaccinations ─────────────────────────────────────────────────── */

/** Rabies is the only one required by law (164/2008 FVM); the rest are recommended. */
export const VACCINES = ["rabies", "combined", "dhppi", "parvo", "lepto", "kennel_cough", "lyme", "other"] as const;
export type Vaccine = (typeof VACCINES)[number];
export const isMandatoryVaccine = (v: Vaccine) => v === "rabies";

/** Usual validity in months, used to fill in "valid until". The vet's sticker wins. */
export const VACCINE_VALIDITY_MONTHS: Record<Vaccine, number> = {
  rabies: 12,
  combined: 12,
  dhppi: 12,
  parvo: 12,
  lepto: 12,
  kennel_cough: 12,
  lyme: 12,
  other: 12,
};
/** After a dog's first rabies shot the second is due within 6 months, then yearly. */
export const RABIES_FIRST_BOOSTER_MONTHS = 6;
/** Earliest age for the rabies shot (3 months). */
export const RABIES_MIN_AGE_DAYS = 90;

export const vaccinationInputSchema = z
  .object({
    dogId: z.string().min(1),
    vaccine: z.enum(VACCINES),
    /** Vaccine name as on the sticker, e.g. "Nobivac Rabies". */
    product: required(100),
    manufacturer: trimmed(100),
    /** Gyártási szám (batch / lot). */
    batchNumber: required(60),
    /** Use-by date of the vial; must not be before the day it was given. */
    productExpiry: optDate,
    date: isoDate,
    /** Protection valid until: drives the reminders. */
    validUntil: isoDate,
    /** Security hologram sticker serial; required for rabies. */
    hologramNo: optSerial(HOLOGRAM_RE, "invalid_hologram"),
    vetName: required(100),
    vetLicense,
    notes: trimmed(500),
  })
  .superRefine((v, ctx) => {
    if (v.validUntil <= v.date) ctx.addIssue({ code: "custom", message: "valid_before_date", path: ["validUntil"] });
    if (v.productExpiry && v.productExpiry < v.date) ctx.addIssue({ code: "custom", message: "product_expired", path: ["productExpiry"] });
    if (v.vaccine === "rabies" && !v.hologramNo) ctx.addIssue({ code: "custom", message: "hologram_required", path: ["hologramNo"] });
  });
export type VaccinationInput = z.output<typeof vaccinationInputSchema>;

/* ── 5. Treatments ───────────────────────────────────────────────────── */

export const TREATMENT_TYPES = ["deworming", "ectoparasite", "surgery", "screening", "allergy"] as const;
export type TreatmentType = (typeof TREATMENT_TYPES)[number];

/** Usual interval in months; 0 = no repeat suggested. */
export const TREATMENT_INTERVAL_MONTHS: Record<TreatmentType, number> = {
  deworming: 3,
  ectoparasite: 1,
  surgery: 0,
  screening: 12,
  allergy: 0,
};

export const treatmentInputSchema = z
  .object({
    dogId: z.string().min(1),
    type: z.enum(TREATMENT_TYPES),
    date: isoDate,
    /** Product used; for an allergy, the substance the dog reacts to. */
    product: trimmed(100),
    dosage: trimmed(80),
    /** Next due date (reminder); "" = none. */
    nextDue: optDate,
    vetName: trimmed(100),
    notes: trimmed(500),
  })
  .superRefine((v, ctx) => {
    if ((v.type === "deworming" || v.type === "ectoparasite" || v.type === "allergy") && !v.product)
      ctx.addIssue({ code: "custom", message: "required", path: ["product"] });
    if ((v.type === "surgery" || v.type === "screening") && !v.notes)
      ctx.addIssue({ code: "custom", message: "required", path: ["notes"] });
    if (v.type === "allergy" && v.nextDue) ctx.addIssue({ code: "custom", message: "no_due_for_allergy", path: ["nextDue"] });
    if (v.nextDue && v.nextDue <= v.date) ctx.addIssue({ code: "custom", message: "valid_before_date", path: ["nextDue"] });
  });
export type TreatmentInput = z.output<typeof treatmentInputSchema>;

/* ── Stored shapes ───────────────────────────────────────────────────── */

interface Audited {
  /** Id of the auditLog entry written in the same batch (rules check it exists). */
  auditId: string;
  createdBy: string;
  createdAt: TimestampLike;
  updatedBy: string;
  updatedAt: TimestampLike;
}
export interface VaccinationDoc extends VaccinationInput, Audited {}
export interface TreatmentDoc extends TreatmentInput, Audited {}

/** businesses/{biz}/ownerChanges/{id}: never edited or deleted. */
export interface OwnerChangeDoc {
  dogId: string;
  fromClientId: string | null;
  toClientId: string;
  /** Day the dog changed hands. */
  date: string;
  note: string;
  createdBy: string;
  createdAt: TimestampLike;
}

export const ownerChangeInputSchema = z.object({
  toClientId: z.string().min(1, "required"),
  date: isoDate,
  note: trimmed(300),
});
export type OwnerChangeInput = z.infer<typeof ownerChangeInputSchema>;

/** chipRegistry/{microchip}: public. Only what a finder may learn. */
export interface ChipRegistryDoc {
  bizId: string;
  dogId: string;
  name: string;
  species: "dog";
  breed: string;
  registeredAt: TimestampLike;
}

/* ── 6. Owner's copy (share link) ────────────────────────────────────── */

export interface ShareDog {
  name: string;
  breed: string;
  breedType: BreedType | "";
  sex: string;
  birthDate: string;
  color: string;
  markings: string;
  microchip: string;
  chipDate: string;
  chipLocation: string;
  passportNo: string;
  neutered: boolean;
  neuteredDate: string;
}

export interface ShareOwner {
  name: string;
  address: string;
  phone: string;
  email: string;
}

export type ShareVaccination = Omit<VaccinationInput, "dogId" | "notes">;
export type ShareTreatment = Omit<TreatmentInput, "dogId">;

/** vaccinationShares/{token}: the owner's read-only book, opened by link or QR. */
export interface VaccinationShareDoc {
  bizId: string;
  dogId: string;
  businessName: string;
  dog: ShareDog;
  book: BookInfo | null;
  /** Only when the business chose to show the owner's details (gazdi nézet). */
  owner: ShareOwner | null;
  vaccinations: ShareVaccination[];
  treatments: ShareTreatment[];
  revoked: boolean;
  /** Optional end of the link; null = valid until revoked. Enforced by the rules. */
  expiresAt?: TimestampLike | null;
  createdBy: string;
  updatedAt: TimestampLike;
}

/** Share link lifetimes offered in the console (days; 0 = no expiry). */
export const SHARE_EXPIRY_DAYS = [0, 7, 30, 365] as const;

export function toShareVaccination(v: VaccinationInput): ShareVaccination {
  const { dogId: _d, notes: _n, ...rest } = v;
  return rest;
}
export function toShareTreatment(v: TreatmentInput): ShareTreatment {
  const { dogId: _d, ...rest } = v;
  return rest;
}

/* ── Dates ───────────────────────────────────────────────────────────── */

/** Add whole months to an ISO date, clamping to the month's last day (Jan 31 + 1 → Feb 28). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * "Valid until" for a vaccination. The first rabies shot of a dog is only
 * good for 6 months (the booster is due by then), every later one for 12.
 */
export function suggestValidUntil(vaccine: Vaccine, date: string, earlierRabiesShots = 1): string {
  if (!isIsoDate(date)) return "";
  const months = vaccine === "rabies" && earlierRabiesShots === 0 ? RABIES_FIRST_BOOSTER_MONTHS : VACCINE_VALIDITY_MONTHS[vaccine];
  return addMonths(date, months);
}

/** `intervalMonths` = the product's own label interval (e.g. Bravecto: 3), when known. */
export function suggestNextDue(type: TreatmentType, date: string, intervalMonths = 0): string {
  const months = intervalMonths || TREATMENT_INTERVAL_MONTHS[type];
  return months && isIsoDate(date) ? addMonths(date, months) : "";
}

/* ── Checks that need the dog (not expressible in the plain schema) ──── */

export interface DogFacts {
  birthDate: string;
  microchip: string;
  chipDate: string;
}

export interface Check {
  field: string;
  code: string;
}

/**
 * Errors block saving; warnings are shown but the vet may know better
 * (e.g. an entry transcribed from an older booklet).
 */
export function checkVaccination(v: VaccinationInput, dog: DogFacts, today: string): { errors: Check[]; warnings: Check[] } {
  const errors: Check[] = [];
  const warnings: Check[] = [];
  if (v.date > today) errors.push({ field: "date", code: "date_in_future" });
  if (dog.birthDate && v.date < dog.birthDate) errors.push({ field: "date", code: "before_birth" });
  if (v.vaccine === "rabies") {
    if (dog.birthDate && daysBetween(dog.birthDate, v.date) < RABIES_MIN_AGE_DAYS) warnings.push({ field: "date", code: "rabies_too_young" });
    if (!dog.microchip) warnings.push({ field: "vaccine", code: "rabies_without_chip" });
    else if (dog.chipDate && dog.chipDate > v.date) warnings.push({ field: "vaccine", code: "rabies_before_chip" });
  }
  return { errors, warnings };
}

export function checkTreatment(v: TreatmentInput, dog: DogFacts, today: string): { errors: Check[]; warnings: Check[] } {
  const errors: Check[] = [];
  if (v.date > today) errors.push({ field: "date", code: "date_in_future" });
  if (dog.birthDate && v.date < dog.birthDate) errors.push({ field: "date", code: "before_birth" });
  return { errors, warnings: [] };
}

/* ── Status & reminders ──────────────────────────────────────────────── */

/** Days before the due date when an item counts as "due soon". */
export const DUE_SOON_DAYS = 30;

export type VaxStatus = "ok" | "due_soon" | "overdue" | "none";

export function entryStatus(due: string, today: string): VaxStatus {
  if (!due) return "ok";
  if (due < today) return "overdue";
  if (due <= addDays(today, DUE_SOON_DAYS)) return "due_soon";
  return "ok";
}

type VaxLike = Pick<VaccinationInput, "vaccine" | "product" | "date" | "validUntil">;
type TreatLike = Pick<TreatmentInput, "type" | "product" | "date" | "nextDue">;

/** One protection that is renewed over time (rabies, combined, deworming…). */
export interface DueItem<S = unknown> {
  series: string;
  source: "vaccination" | "treatment";
  /** Vaccine or treatment type. */
  what: Vaccine | TreatmentType;
  product: string;
  lastDate: string;
  due: string;
  status: VaxStatus;
  entry: S;
}

const vaxSeries = (v: VaxLike) => (v.vaccine === "other" ? `vax:other:${v.product.toLowerCase()}` : `vax:${v.vaccine}`);
const treatSeries = (t: TreatLike) => `treat:${t.type}`;

function latestBy<T extends { date: string }>(items: T[], key: (t: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const e of items) {
    const prev = out.get(key(e));
    if (!prev || e.date > prev.date) out.set(key(e), e);
  }
  return out;
}

/**
 * What is currently in force: the latest entry of every series that has a
 * due date, soonest first. Allergies, surgeries without a follow-up etc. are left out.
 */
export function dueItems<V extends VaxLike, T extends TreatLike>(vaccinations: V[], treatments: T[], today: string): DueItem<V | T>[] {
  const items: DueItem<V | T>[] = [];
  for (const [series, v] of latestBy(vaccinations, vaxSeries))
    items.push({ series, source: "vaccination", what: v.vaccine, product: v.product, lastDate: v.date, due: v.validUntil, status: entryStatus(v.validUntil, today), entry: v });
  for (const [series, t] of latestBy(treatments, treatSeries))
    if (t.nextDue) items.push({ series, source: "treatment", what: t.type, product: t.product, lastDate: t.date, due: t.nextDue, status: entryStatus(t.nextDue, today), entry: t });
  return items.sort((a, b) => a.due.localeCompare(b.due));
}

/** Latest vaccination of every series (for dimming replaced rows). */
export function currentVaccinations<V extends VaxLike>(vaccinations: V[]): Set<V> {
  return new Set(latestBy(vaccinations, vaxSeries).values());
}
export function currentTreatments<T extends TreatLike>(treatments: T[]): Set<T> {
  return new Set(latestBy(treatments, treatSeries).values());
}

const RANK: Record<VaxStatus, number> = { none: 0, ok: 1, due_soon: 2, overdue: 3 };

/** One status for a dog: the worst of what is in force; plus the legal minimum (rabies). */
export function dogVaxSummary(vaccinations: VaxLike[], treatments: TreatLike[], today: string): { status: VaxStatus; nextDue: string; rabies: VaxStatus } {
  const items = dueItems(vaccinations, treatments, today);
  let status: VaxStatus = "none";
  for (const i of items) if (RANK[i.status] > RANK[status]) status = i.status;
  const rabies = items.find((i) => i.series === "vax:rabies")?.status ?? "none";
  return { status, nextDue: items[0]?.due ?? "", rabies };
}

/* ── Calendar export (owner reminders) ───────────────────────────────── */

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/**
 * An .ics file with an all-day event per due date and an alarm a week
 * before, so the owner's own calendar does the reminding.
 */
export function buildIcs(events: { uid: string; date: string; title: string; description?: string }[], now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WalkTogether//Pet health book//HU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const e of events) {
    const day = e.date.replace(/-/g, "");
    const next = addDays(e.date, 1).replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `DTEND;VALUE=DATE:${next}`,
      `SUMMARY:${icsEscape(e.title)}`,
      ...(e.description ? [`DESCRIPTION:${icsEscape(e.description)}`] : []),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-P7D",
      `DESCRIPTION:${icsEscape(e.title)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
