/**
 * The daily reminder run. For every business with reminders on: plan what is
 * due today (in its own time zone), claim each item in reminderLog with a
 * create-only write, send one email per owner, then mark the items sent.
 *
 * Claiming before sending means two overlapping runs can never email the same
 * stage twice. A failed send is retried on later runs, up to MAX_ATTEMPTS.
 */
import {
  DEFAULT_REMINDER_SETTINGS,
  paths,
  planReminders,
  reminderSettingsSchema,
  todayIn,
  type BusinessDoc,
  type ClientDoc,
  type DogDoc,
  type PageDoc,
  type ReminderItem,
  type ReminderLogDoc,
  type TreatmentDoc,
  type VaccinationDoc,
} from "@wt/shared";
import { hmacSha256, safeEqual } from "./crypto.ts";
import type { Firestore } from "./firestore.ts";
import type { Mailer } from "./mail.ts";
import { langOf, renderReminder } from "./render.ts";

export const MAX_ATTEMPTS = 3;

export type Db = Pick<Firestore, "get" | "list" | "patch">;

export interface RunConfig {
  appUrl: string;
  workerUrl: string;
  unsubscribeSecret: string;
  /** Pause between two emails (Resend allows a few per second). */
  sendIntervalMs?: number;
}

export interface RunReport {
  businesses: number;
  emails: number;
  failed: number;
  items: number;
}

/* ── Unsubscribe links ───────────────────────────────────────────────── */

const unsubMessage = (bizId: string, clientId: string) => `unsub:${bizId}:${clientId}`;

export async function unsubscribeUrl(cfg: Pick<RunConfig, "workerUrl" | "unsubscribeSecret">, bizId: string, clientId: string): Promise<string> {
  const sig = await hmacSha256(cfg.unsubscribeSecret, unsubMessage(bizId, clientId));
  return `${cfg.workerUrl.replace(/\/$/, "")}/u/${encodeURIComponent(bizId)}/${encodeURIComponent(clientId)}/${sig}`;
}

export async function verifyUnsubscribe(secret: string, bizId: string, clientId: string, sig: string): Promise<boolean> {
  return safeEqual(await hmacSha256(secret, unsubMessage(bizId, clientId)), sig);
}

/* ── The run ─────────────────────────────────────────────────────────── */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Claim an item: create its log doc, or take over a failed one that has
 * attempts left (compare-and-set on its updateTime). False = someone else has it.
 */
async function claim(db: Db, bizId: string, item: ReminderItem, base: Omit<ReminderLogDoc, "status" | "error" | "createdAt" | "sentAt">, now: Date): Promise<boolean> {
  const path = paths.reminderLogEntry(bizId, item.key);
  const fresh = { ...base, status: "sending", error: "", attempts: 1, createdAt: now, sentAt: null };
  if (await db.patch(path, fresh, { exists: false })) return true;
  const cur = await db.get<ReminderLogDoc & { attempts?: number }>(path);
  if (!cur.exists || cur.data.status !== "failed" || (cur.data.attempts ?? 1) >= MAX_ATTEMPTS || !cur.updateTime) return false;
  return db.patch(path, { status: "sending", error: "", attempts: (cur.data.attempts ?? 1) + 1 }, { updateTime: cur.updateTime });
}

export async function runBusiness(db: Db, mailer: Mailer, cfg: RunConfig, bizId: string, biz: BusinessDoc, now: Date): Promise<Omit<RunReport, "businesses">> {
  const report = { emails: 0, failed: 0, items: 0 };
  const cfgDoc = await db.get(paths.reminderSettings(bizId));
  if (!cfgDoc.exists) return report;
  const parsed = reminderSettingsSchema.safeParse({ ...DEFAULT_REMINDER_SETTINGS, ...cfgDoc.data });
  if (!parsed.success || !parsed.data.enabled) return report;
  const settings = parsed.data;

  const today = todayIn(biz.settings?.timeZone || "Europe/Budapest", now);
  const [dogs, clients, vaccinations, treatments] = await Promise.all([
    db.list<DogDoc>(paths.dogs(bizId)),
    db.list<ClientDoc>(paths.clients(bizId)),
    db.list<VaccinationDoc>(paths.vaccinations(bizId)),
    settings.treatments ? db.list<TreatmentDoc>(paths.treatments(bizId)) : Promise.resolve([]),
  ]);
  const plan = planReminders({
    today,
    settings,
    dogs: dogs.map((d) => ({ id: d.id, name: d.data.name, clientId: d.data.clientId ?? null, status: d.data.status })),
    clients: clients.map((c) => ({ id: c.id, name: c.data.name, email: c.data.email ?? "", remindersOff: c.data.remindersOff === true })),
    vaccinations: vaccinations.map((v) => v.data),
    treatments: treatments.map((t) => t.data),
  });
  if (!plan.emails.length) return report;

  // Booking link only when the business page is live.
  let bookingUrl = "";
  if (biz.slug) {
    const page = await db.get<PageDoc>(paths.page(biz.slug));
    if (page.exists && page.data.published) bookingUrl = `${cfg.appUrl.replace(/\/$/, "")}/${biz.slug}`;
  }
  const lang = langOf(biz.settings?.locale);

  for (const email of plan.emails) {
    const claimed: ReminderItem[] = [];
    for (const item of email.items) {
      const base = { clientId: email.clientId, dogId: item.dogId, dogName: item.dogName, series: item.series, what: item.what, product: item.product, due: item.due, stage: item.stage, to: email.to };
      if (await claim(db, bizId, item, base, now)) claimed.push(item);
    }
    if (!claimed.length) continue;

    const unsub = await unsubscribeUrl(cfg, bizId, email.clientId);
    const mail = renderReminder({
      lang,
      businessName: biz.name,
      clientName: email.clientName,
      items: claimed,
      note: settings.note,
      bookingUrl,
      contactEmail: biz.contact?.email ?? "",
      contactPhone: biz.contact?.phone ?? "",
      unsubscribeUrl: unsub,
    });
    let error = "";
    try {
      await mailer.send({ to: email.to, ...mail, replyTo: settings.replyTo || biz.contact?.email || undefined, unsubscribeUrl: unsub });
      report.emails++;
    } catch (e) {
      error = String(e instanceof Error ? e.message : e).slice(0, 300);
      report.failed++;
      console.error("reminder send failed", bizId, email.clientId, error);
    }
    for (const item of claimed)
      await db.patch(paths.reminderLogEntry(bizId, item.key), error ? { status: "failed", error } : { status: "sent", sentAt: new Date() }, { exists: true });
    report.items += claimed.length;
    if (cfg.sendIntervalMs) await sleep(cfg.sendIntervalMs);
  }
  return report;
}

export async function runReminders(db: Db, mailer: Mailer, cfg: RunConfig, now = new Date()): Promise<RunReport> {
  const total: RunReport = { businesses: 0, emails: 0, failed: 0, items: 0 };
  for (const b of await db.list<BusinessDoc>("businesses")) {
    try {
      const r = await runBusiness(db, mailer, cfg, b.id, b.data, now);
      if (r.items || r.failed) total.businesses++;
      total.emails += r.emails;
      total.failed += r.failed;
      total.items += r.items;
    } catch (e) {
      // one broken business must not stop everyone else's reminders
      console.error("reminder run failed for business", b.id, e);
    }
  }
  return total;
}
