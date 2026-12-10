/**
 * Owner reminders: an email before a vaccination or treatment runs out.
 *
 *   businesses/{biz}/config/reminders        – settings (who may: vaccinations editors)
 *   businesses/{biz}/reminderLog/{key}       – one doc per email stage sent; written only by the email worker
 *   businesses/{biz}/clients/{id}.remindersOff – the owner unsubscribed (link in every email)
 *
 * The worker (workers/email) runs daily and calls planReminders() per
 * business; the console uses the same function for its preview, so what the
 * vet sees is what goes out. firestore.rules validates the settings keys.
 */

import { z } from "zod";
import { addDays, daysBetween } from "./format.ts";
import { dueItems, type TreatmentInput, type TreatmentType, type VaccinationInput, type Vaccine, type VaxStatus } from "./vaccinations.ts";

/** Days before the due date an email may go out; the business picks up to three. */
export const REMINDER_OFFSETS = [30, 14, 7, 3, 1] as const;
export type ReminderOffset = (typeof REMINDER_OFFSETS)[number];
/** The single "overdue" email goes out this many days after the due date… */
export const OVERDUE_AFTER_DAYS = 3;
/** …and never later than this (a dog that left is not chased for months). */
export const OVERDUE_WINDOW_DAYS = 30;

export const reminderSettingsSchema = z.object({
  enabled: z.boolean(),
  offsets: z
    .array(z.union(REMINDER_OFFSETS.map((o) => z.literal(o)) as [z.ZodLiteral<ReminderOffset>, z.ZodLiteral<ReminderOffset>, ...z.ZodLiteral<ReminderOffset>[]]))
    .min(1, "required")
    .max(3)
    .transform((xs) => [...new Set(xs)].sort((a, b) => b - a)),
  /** Also remind about deworming / flea & tick (not only vaccinations). */
  treatments: z.boolean(),
  /** One more email when it has run out. */
  overdue: z.boolean(),
  /** Replies go here (the clinic's address); "" = the business contact email. */
  replyTo: z.union([z.literal(""), z.email().max(200)]),
  /** A sentence of the business's own at the end of the email. */
  note: z.string().trim().max(300),
});
export type ReminderSettings = z.output<typeof reminderSettingsSchema>;

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = { enabled: false, offsets: [14, 3], treatments: true, overdue: true, replyTo: "", note: "" };

/** The stage of a series an email is for: days before, or "overdue". */
export type ReminderStage = ReminderOffset | "overdue";

/** businesses/{biz}/reminderLog/{key}: written by the worker before sending (create-only = no double send). */
export interface ReminderLogDoc {
  clientId: string;
  dogId: string;
  dogName: string;
  series: string;
  what: Vaccine | TreatmentType;
  product: string;
  due: string;
  stage: ReminderStage;
  to: string;
  status: "sending" | "sent" | "failed";
  error: string;
  /** Send attempts so far; a failed one is retried up to 3 times on later runs. */
  attempts?: number;
  createdAt: unknown;
  sentAt: unknown | null;
}

/* ── Planning ────────────────────────────────────────────────────────── */

export interface PlanDog {
  id: string;
  name: string;
  clientId: string | null;
  status?: string;
}
export interface PlanClient {
  id: string;
  name: string;
  email: string;
  remindersOff?: boolean;
}
type PlanVax = Pick<VaccinationInput, "dogId" | "vaccine" | "product" | "date" | "validUntil">;
type PlanTreat = Pick<TreatmentInput, "dogId" | "type" | "product" | "date" | "nextDue">;

export interface ReminderItem {
  /** reminderLog doc id */
  key: string;
  dogId: string;
  dogName: string;
  series: string;
  source: "vaccination" | "treatment";
  what: Vaccine | TreatmentType;
  product: string;
  due: string;
  /** Days from today to the due date (negative = overdue). */
  daysLeft: number;
  status: VaxStatus;
  stage: ReminderStage;
}

/** One email: everything due for one owner, all their dogs together. */
export interface ReminderEmail {
  clientId: string;
  clientName: string;
  to: string;
  items: ReminderItem[];
}

/** Why a due item will not be emailed (shown in the console preview). */
export type SkipReason = "no_owner" | "no_email" | "unsubscribed";
export interface SkippedItem extends ReminderItem {
  reason: SkipReason;
  clientId: string | null;
}

/** Dogs that live with an owner get reminders; shelter dogs and deceased ones do not. */
export const REMINDABLE_DOG_STATUS = ["active", "adopted"] as const;

/** Firestore doc ids cannot contain "/"; keep the rest readable for support. */
export function reminderKey(dogId: string, series: string, due: string, stage: ReminderStage): string {
  return `${dogId}_${series}_${due}_${stage}`.replace(/[/\\]/g, "-").replace(/\s+/g, "-").slice(0, 400);
}

/**
 * Which stage today falls in for a due date, or null if no email is due.
 * The stage is the nearest chosen offset that has been reached, so a missed
 * day (worker outage) still sends the next morning; the log key makes each
 * stage go out once.
 */
export function reminderStage(today: string, due: string, s: Pick<ReminderSettings, "offsets" | "overdue">): ReminderStage | null {
  const left = daysBetween(today, due);
  if (left >= 0) {
    const reached = s.offsets.filter((o) => left <= o);
    return reached.length ? (Math.min(...reached) as ReminderOffset) : null;
  }
  if (!s.overdue) return null;
  return -left >= OVERDUE_AFTER_DAYS && -left <= OVERDUE_WINDOW_DAYS ? "overdue" : null;
}

/**
 * What to send today for one business. `alreadySent` holds reminderLog keys
 * that exist; pass null to get the preview without that check.
 */
export function planReminders(input: {
  today: string;
  settings: ReminderSettings;
  dogs: PlanDog[];
  clients: PlanClient[];
  vaccinations: PlanVax[];
  treatments: PlanTreat[];
  alreadySent?: ReadonlySet<string> | null;
}): { emails: ReminderEmail[]; skipped: SkippedItem[] } {
  const { today, settings } = input;
  const clients = new Map(input.clients.map((c) => [c.id, c]));
  const byDog = <T extends { dogId: string }>(xs: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of xs) m.set(x.dogId, [...(m.get(x.dogId) ?? []), x]);
    return m;
  };
  const vax = byDog(input.vaccinations);
  const treat = byDog(settings.treatments ? input.treatments : []);
  const emails = new Map<string, ReminderEmail>();
  const skipped: SkippedItem[] = [];

  for (const dog of input.dogs) {
    if (!(REMINDABLE_DOG_STATUS as readonly string[]).includes(dog.status ?? "active")) continue;
    for (const d of dueItems(vax.get(dog.id) ?? [], treat.get(dog.id) ?? [], today)) {
      const stage = reminderStage(today, d.due, settings);
      if (!stage) continue;
      const item: ReminderItem = {
        key: reminderKey(dog.id, d.series, d.due, stage),
        dogId: dog.id,
        dogName: dog.name,
        series: d.series,
        source: d.source,
        what: d.what,
        product: d.product,
        due: d.due,
        daysLeft: daysBetween(today, d.due),
        status: d.status,
        stage,
      };
      if (input.alreadySent?.has(item.key)) continue;
      const client = dog.clientId ? clients.get(dog.clientId) : undefined;
      const reason: SkipReason | null = !client ? "no_owner" : client.remindersOff ? "unsubscribed" : !client.email ? "no_email" : null;
      if (reason || !client) {
        skipped.push({ ...item, reason: reason ?? "no_owner", clientId: dog.clientId });
        continue;
      }
      const email = emails.get(client.id) ?? { clientId: client.id, clientName: client.name, to: client.email, items: [] };
      email.items.push(item);
      emails.set(client.id, email);
    }
  }
  for (const e of emails.values()) e.items.sort((a, b) => a.due.localeCompare(b.due) || a.dogName.localeCompare(b.dogName));
  return { emails: [...emails.values()], skipped };
}

/**
 * Everything coming up in the next `days` days with the email it will get,
 * for the console ("who will be reminded, and who cannot be").
 */
export function upcomingReminders(input: Omit<Parameters<typeof planReminders>[0], "alreadySent">, days = 30) {
  const out: { date: string; emails: ReminderEmail[]; skipped: SkippedItem[] }[] = [];
  const seen = new Set<string>();
  for (let i = 0; i <= days; i++) {
    const date = addDays(input.today, i);
    const r = planReminders({ ...input, today: date, alreadySent: seen });
    for (const e of r.emails) for (const it of e.items) seen.add(it.key);
    for (const s of r.skipped) seen.add(s.key);
    if (r.emails.length || r.skipped.length) out.push({ date, ...r });
  }
  return out;
}
