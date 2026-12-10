import { describe, expect, it } from "vitest";
import { paths, type ReminderItem } from "@wt/shared";
import type { Data, Snapshot } from "../src/firestore.ts";
import type { Mail, Mailer } from "../src/mail.ts";
import { esc, langOf, renderReminder } from "../src/render.ts";
import { MAX_ATTEMPTS, runBusiness, runReminders, unsubscribeUrl, verifyUnsubscribe, type Db, type RunConfig } from "../src/run.ts";

/* ── In-memory Firestore with the same preconditions as the REST API ─── */

class FakeDb implements Db {
  docs = new Map<string, { data: Data; updateTime: string }>();
  private clock = 0;
  set(path: string, data: Data) {
    this.docs.set(path, { data, updateTime: `t${++this.clock}` });
  }
  async get<T = Data>(path: string): Promise<Snapshot<T>> {
    const d = this.docs.get(path);
    return d ? { exists: true, data: d.data as T, updateTime: d.updateTime } : { exists: false, data: {} as T, updateTime: null };
  }
  async list<T = Data>(coll: string): Promise<(Snapshot<T> & { id: string })[]> {
    const depth = coll.split("/").length + 1;
    return [...this.docs.entries()]
      .filter(([p]) => p.startsWith(coll + "/") && p.split("/").length === depth)
      .map(([p, d]) => ({ id: p.split("/").at(-1)!, exists: true, data: d.data as T, updateTime: d.updateTime }));
  }
  async patch(path: string, fields: Data, pre: { exists?: boolean; updateTime?: string } = {}): Promise<boolean> {
    const cur = this.docs.get(path);
    if (pre.exists === false && cur) return false;
    if (pre.exists === true && !cur) return false;
    if (pre.updateTime && cur?.updateTime !== pre.updateTime) return false;
    this.set(path, { ...(cur?.data ?? {}), ...fields });
    return true;
  }
}

class FakeMailer implements Mailer {
  sent: Mail[] = [];
  failNext = 0;
  async send(m: Mail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("resend 503: unavailable");
    }
    this.sent.push(m);
  }
}

const cfg: RunConfig = { appUrl: "https://walktogether.com", workerUrl: "https://wt-email.example.workers.dev", unsubscribeSecret: "s3cret-s3cret-s3cret-s3cret-s3cret" };
const NOW = new Date("2026-12-10T06:00:00Z"); // 07:00 in Budapest
const BIZ = "biz1";

function seed(db: FakeDb, opts: { enabled?: boolean; published?: boolean; email?: string; remindersOff?: boolean } = {}) {
  const biz = {
    name: "Bodri <Rendelő>",
    slug: "bodri",
    contact: { email: "rendelo@example.com", phone: "+36 30 123 4567", address: {} },
    settings: { locale: "hu-HU", timeZone: "Europe/Budapest", currency: "HUF" },
  };
  db.set(paths.business(BIZ), biz);
  db.set(paths.page("bodri"), { published: opts.published ?? true });
  db.set(paths.reminderSettings(BIZ), { enabled: opts.enabled ?? true, offsets: [14, 3], treatments: true, overdue: true, replyTo: "", note: "Várjuk szeretettel!" });
  db.set(paths.client(BIZ, "c1"), { name: "Kiss Anna", email: opts.email ?? "anna@example.com", ...(opts.remindersOff ? { remindersOff: true } : {}) });
  db.set(paths.dog(BIZ, "d1"), { name: "Bodri", clientId: "c1", status: "active" });
  db.set(paths.dog(BIZ, "d2"), { name: "Füles", clientId: "c1", status: "active" });
  // Bodri: rabies due in 10 days (stage 14); Füles: deworming due in 2 days (stage 3)
  db.set(paths.vaccination(BIZ, "v1"), { dogId: "d1", vaccine: "rabies", product: "Nobivac Rabies", date: "2025-12-20", validUntil: "2026-12-20" });
  db.set(paths.treatment(BIZ, "t1"), { dogId: "d2", type: "deworming", product: "Milbemax", date: "2026-09-12", nextDue: "2026-12-12" });
  return biz;
}

const run = (db: FakeDb, mailer: FakeMailer, now = NOW) => runReminders(db, mailer, cfg, now);

describe("reminder run", () => {
  it("sends one email per owner with every due item, and logs each item as sent", async () => {
    const db = new FakeDb();
    seed(db);
    const mailer = new FakeMailer();
    const r = await run(db, mailer);
    expect(r).toEqual({ businesses: 1, emails: 1, failed: 0, items: 2 });
    const m = mailer.sent[0]!;
    expect(m.to).toBe("anna@example.com");
    expect(m.replyTo).toBe("rendelo@example.com");
    expect(m.text).toContain("Füles: Féreghajtás (Milbemax)");
    expect(m.text).toContain("Bodri: Veszettség elleni oltás (Nobivac Rabies)");
    expect(m.text).toContain("https://walktogether.com/bodri");
    expect(m.unsubscribeUrl).toMatch(/^https:\/\/wt-email\.example\.workers\.dev\/u\/biz1\/c1\//);
    const logs = await db.list(paths.reminderLog(BIZ));
    expect(logs.map((l) => l.data.status)).toEqual(["sent", "sent"]);
  });

  it("never sends the same stage twice, but sends the next stage when it comes", async () => {
    const db = new FakeDb();
    seed(db);
    const mailer = new FakeMailer();
    await run(db, mailer);
    expect((await run(db, mailer)).emails).toBe(0); // same day again
    expect((await run(db, mailer, new Date("2026-12-11T06:00:00Z"))).emails).toBe(0); // still the same stages
    // Dec 17: Bodri reaches the 3-day stage, Füles's deworming is 5 days overdue – one email, two items
    const later = await run(db, mailer, new Date("2026-12-17T06:00:00Z"));
    expect(later).toMatchObject({ emails: 1, items: 2 });
    expect(mailer.sent.at(-1)!.text).toContain("3 nap múlva");
    expect(mailer.sent.at(-1)!.text).toContain("5 napja lejárt");
    expect(mailer.sent.at(-1)!.subject).toContain("lejárt");
  });

  it("two overlapping runs send once (create-only claim)", async () => {
    const db = new FakeDb();
    seed(db);
    const mailer = new FakeMailer();
    await Promise.all([run(db, mailer), run(db, mailer)]);
    expect(mailer.sent).toHaveLength(1);
  });

  it("retries a failed send on the next run, at most MAX_ATTEMPTS times", async () => {
    const db = new FakeDb();
    seed(db);
    const mailer = new FakeMailer();
    mailer.failNext = 1;
    expect((await run(db, mailer)).failed).toBe(1);
    expect((await db.list(paths.reminderLog(BIZ)))[0]!.data).toMatchObject({ status: "failed", error: "resend 503: unavailable" });
    expect((await run(db, mailer)).emails).toBe(1);

    const db2 = new FakeDb();
    seed(db2);
    const always = new FakeMailer();
    always.failNext = 99;
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) await run(db2, always);
    const log = (await db2.list(paths.reminderLog(BIZ)))[0]!.data;
    expect(log.attempts).toBe(MAX_ATTEMPTS);
  });

  it("sends nothing when reminders are off, the owner unsubscribed or has no email", async () => {
    for (const opts of [{ enabled: false }, { remindersOff: true }, { email: "" }]) {
      const db = new FakeDb();
      seed(db, opts);
      const mailer = new FakeMailer();
      expect((await run(db, mailer)).emails).toBe(0);
      expect(await db.list(paths.reminderLog(BIZ))).toEqual([]);
    }
  });

  it("leaves the booking link out while the business page is not published", async () => {
    const db = new FakeDb();
    seed(db, { published: false });
    const mailer = new FakeMailer();
    await run(db, mailer);
    expect(mailer.sent[0]!.text).not.toContain("walktogether.com/bodri");
  });

  it("one broken business does not stop the others", async () => {
    const db = new FakeDb();
    seed(db);
    db.set(paths.business("broken"), { name: "X", settings: { timeZone: "Europe/Budapest" } });
    db.set(paths.reminderSettings("broken"), { enabled: true, offsets: [14] });
    const realList = db.list.bind(db);
    db.list = (async (coll: string) => {
      if (coll.startsWith("businesses/broken/")) throw new Error("boom");
      return realList(coll);
    }) as FakeDb["list"];
    const mailer = new FakeMailer();
    expect((await run(db, mailer)).emails).toBe(1);
  });

  it("uses the business's own time zone for today", async () => {
    const db = new FakeDb();
    const biz = seed(db);
    // 23:30 UTC on Dec 5 is already Dec 6 in Budapest: the 14-day stage of a Dec 20 due date
    db.docs.delete(paths.treatment(BIZ, "t1"));
    const r = await runBusiness(db, new FakeMailer(), cfg, BIZ, biz as never, new Date("2026-12-05T23:30:00Z"));
    expect(r.items).toBe(1);
  });
});

describe("unsubscribe links", () => {
  it("verify only for the business and client they were made for", async () => {
    const url = await unsubscribeUrl(cfg, "biz1", "c1");
    const sig = url.split("/").at(-1)!;
    expect(await verifyUnsubscribe(cfg.unsubscribeSecret, "biz1", "c1", sig)).toBe(true);
    expect(await verifyUnsubscribe(cfg.unsubscribeSecret, "biz1", "c2", sig)).toBe(false);
    expect(await verifyUnsubscribe("other-secret", "biz1", "c1", sig)).toBe(false);
  });
});

describe("email template", () => {
  const item = (p: Partial<ReminderItem> = {}): ReminderItem => ({
    key: "k",
    dogId: "d1",
    dogName: "Bodri",
    series: "vax:rabies",
    source: "vaccination",
    what: "rabies",
    product: "Nobivac Rabies",
    due: "2026-12-20",
    daysLeft: 10,
    status: "due_soon",
    stage: 14,
    ...p,
  });
  const input = { lang: "hu" as const, businessName: "Bodri", clientName: "Anna", items: [item()], note: "", bookingUrl: "", contactEmail: "", contactPhone: "", unsubscribeUrl: "https://x/u/a/b/c" };

  it("escapes everything that comes from the database", () => {
    const r = renderReminder({ ...input, businessName: "<script>x</script>", clientName: 'Anna" onmouseover="x', items: [item({ dogName: "<img src=x onerror=alert(1)>" })], note: "<b>hi</b>" });
    expect(r.html).not.toMatch(/<script>|<img |<b>hi/);
    expect(r.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(esc(`"'&`)).toBe("&quot;&#39;&amp;");
  });

  it("writes subjects and due phrases in the business's language", () => {
    expect(renderReminder(input).subject).toBe("Bodri: Bodri: hamarosan esedékes – Veszettség elleni oltás");
    expect(renderReminder({ ...input, lang: "en" }).text).toContain("in 10 days");
    expect(renderReminder({ ...input, items: [item({ daysLeft: -4, stage: "overdue" })] }).text).toContain("4 napja lejárt");
    expect(renderReminder({ ...input, items: [item(), item({ dogName: "Füles" })] }).subject).toContain("2 hamarosan esedékes");
    expect(renderReminder(input).text).toContain("164/2008");
    expect(langOf("hu-HU")).toBe("hu");
    expect(langOf("en-GB")).toBe("en");
    expect(langOf(undefined)).toBe("en");
  });
});
