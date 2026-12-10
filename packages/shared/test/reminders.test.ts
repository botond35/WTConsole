import { describe, expect, it } from "vitest";
import {
  DEFAULT_REMINDER_SETTINGS,
  planReminders,
  reminderKey,
  reminderSettingsSchema,
  reminderStage,
  upcomingReminders,
  type ReminderSettings,
} from "../src/reminders.ts";

const S: ReminderSettings = { ...DEFAULT_REMINDER_SETTINGS, enabled: true, offsets: [14, 3], overdue: true, treatments: true };

const vax = (dogId: string, validUntil: string, p: Partial<{ vaccine: "rabies" | "combined" | "other"; product: string; date: string }> = {}) => ({
  dogId,
  vaccine: p.vaccine ?? ("rabies" as const),
  product: p.product ?? "Nobivac Rabies",
  date: p.date ?? "2025-12-20",
  validUntil,
});
const treat = (dogId: string, nextDue: string) => ({ dogId, type: "deworming" as const, product: "Milbemax", date: "2026-09-20", nextDue });

const base = {
  dogs: [
    { id: "d1", name: "Bodri", clientId: "c1" },
    { id: "d2", name: "Füles", clientId: "c1" },
    { id: "d3", name: "Morzsi", clientId: "c2" },
  ],
  clients: [
    { id: "c1", name: "Kiss Anna", email: "anna@example.com" },
    { id: "c2", name: "Nagy Béla", email: "" },
  ],
  vaccinations: [] as ReturnType<typeof vax>[],
  treatments: [] as ReturnType<typeof treat>[],
};

describe("reminderStage", () => {
  it("is the nearest offset reached", () => {
    expect(reminderStage("2026-12-01", "2026-12-20", S)).toBeNull(); // 19 days
    expect(reminderStage("2026-12-06", "2026-12-20", S)).toBe(14);
    expect(reminderStage("2026-12-10", "2026-12-20", S)).toBe(14); // a missed day still sends
    expect(reminderStage("2026-12-17", "2026-12-20", S)).toBe(3);
    expect(reminderStage("2026-12-20", "2026-12-20", S)).toBe(3); // due today
  });
  it("sends one overdue email between 3 and 30 days late, if enabled", () => {
    expect(reminderStage("2026-12-21", "2026-12-20", S)).toBeNull();
    expect(reminderStage("2026-12-23", "2026-12-20", S)).toBe("overdue");
    expect(reminderStage("2027-01-19", "2026-12-20", S)).toBe("overdue");
    expect(reminderStage("2027-01-20", "2026-12-20", S)).toBeNull();
    expect(reminderStage("2026-12-23", "2026-12-20", { ...S, overdue: false })).toBeNull();
  });
});

describe("planReminders", () => {
  it("groups one owner's dogs into one email and explains who cannot be reached", () => {
    const r = planReminders({
      ...base,
      today: "2026-12-10",
      settings: S,
      vaccinations: [vax("d1", "2026-12-20"), vax("d2", "2026-12-12"), vax("d3", "2026-12-15")],
    });
    expect(r.emails).toHaveLength(1);
    expect(r.emails[0]!.to).toBe("anna@example.com");
    expect(r.emails[0]!.items.map((i) => [i.dogName, i.stage])).toEqual([
      ["Füles", 3],
      ["Bodri", 14],
    ]);
    expect(r.skipped).toEqual([expect.objectContaining({ dogName: "Morzsi", reason: "no_email" })]);
  });

  it("skips what was already sent (the log key) and unsubscribed owners", () => {
    const input = { ...base, today: "2026-12-10", settings: S, vaccinations: [vax("d1", "2026-12-20")] };
    const first = planReminders(input);
    const key = first.emails[0]!.items[0]!.key;
    expect(key).toBe(reminderKey("d1", "vax:rabies", "2026-12-20", 14));
    expect(planReminders({ ...input, alreadySent: new Set([key]) }).emails).toEqual([]);
    const off = planReminders({ ...input, clients: [{ ...base.clients[0]!, remindersOff: true }] });
    expect(off.emails).toEqual([]);
    expect(off.skipped[0]?.reason).toBe("unsubscribed");
  });

  it("only reminds about the latest shot of a series", () => {
    const r = planReminders({
      ...base,
      today: "2026-12-10",
      settings: S,
      // renewed already: the old one expiring soon must not trigger an email
      vaccinations: [vax("d1", "2026-12-20", { date: "2025-12-20" }), vax("d1", "2027-12-01", { date: "2026-12-01" })],
    });
    expect(r.emails).toEqual([]);
  });

  it("includes treatments only when chosen; ignores shelter and deceased dogs", () => {
    const input = { ...base, today: "2026-12-10", settings: S, treatments: [treat("d1", "2026-12-12")] };
    expect(planReminders(input).emails[0]?.items[0]?.what).toBe("deworming");
    expect(planReminders({ ...input, settings: { ...S, treatments: false } }).emails).toEqual([]);
    const dogs = [{ id: "d1", name: "Bodri", clientId: "c1", status: "deceased" }];
    expect(planReminders({ ...input, dogs }).emails).toEqual([]);
    expect(planReminders({ ...input, dogs: [{ ...dogs[0]!, status: "in_care" }] }).emails).toEqual([]);
    expect(planReminders({ ...input, dogs: [{ ...dogs[0]!, status: "adopted" }] }).emails).toHaveLength(1);
  });

  it("a dog without an owner is reported, not emailed", () => {
    const r = planReminders({ ...base, dogs: [{ id: "d9", name: "Kóbor", clientId: null }], today: "2026-12-10", settings: S, vaccinations: [vax("d9", "2026-12-12")] });
    expect(r.skipped[0]?.reason).toBe("no_owner");
  });
});

describe("upcomingReminders", () => {
  it("lists each stage once, on the day it goes out", () => {
    const days = upcomingReminders({ ...base, today: "2026-12-01", settings: S, vaccinations: [vax("d1", "2026-12-20")] }, 30);
    expect(days.map((d) => [d.date, d.emails[0]?.items[0]?.stage])).toEqual([
      ["2026-12-06", 14],
      ["2026-12-17", 3],
      ["2026-12-23", "overdue"],
    ]);
  });
});

describe("settings schema", () => {
  it("sorts and de-duplicates offsets, max three", () => {
    expect(reminderSettingsSchema.parse({ ...S, offsets: [3, 14, 3] }).offsets).toEqual([14, 3]);
    expect(reminderSettingsSchema.safeParse({ ...S, offsets: [] }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...S, offsets: [30, 14, 7, 3] }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...S, offsets: [10] }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ ...S, replyTo: "nope" }).success).toBe(false);
  });
});
