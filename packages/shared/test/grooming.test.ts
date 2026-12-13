import { describe, expect, it } from "vitest";
import { BUILT_IN_ROLES } from "../src/permissions.ts";
import { canEditGroomingCard, canWriteGrooming, dueForGrooming, groomingDue, groomingInputSchema, nextGroomingCard } from "../src/grooming.ts";

const dog = { id: "d1", name: "Pamacs", clientId: "c1" };

describe("grooming", () => {
  it("carries tools and products over from the last card", () => {
    const c = nextGroomingCard(dog, "2026-12-10", { tools: "#7F, olló", products: "Iv San Bernard", work: "teljes", nextWeeks: 8 });
    expect(c).toMatchObject({ tools: "#7F, olló", products: "Iv San Bernard", work: "teljes", nextWeeks: 8, coat: "good", before: [], date: "2026-12-10" });
    expect(groomingInputSchema.safeParse(c).success).toBe(true);
    expect(nextGroomingCard(dog, "2026-12-10").nextWeeks).toBe(6);
  });

  it("refuses too many photos and odd values", () => {
    const c = nextGroomingCard(dog, "2026-12-10");
    expect(groomingInputSchema.safeParse({ ...c, before: Array(5).fill("https://x.hu/a.jpg") }).success).toBe(false);
    expect(groomingInputSchema.safeParse({ ...c, coat: "fluffy" }).success).toBe(false);
    expect(groomingInputSchema.safeParse({ ...c, nextWeeks: 60 }).success).toBe(false);
  });

  it("finds dogs due, by each dog's latest card", () => {
    expect(groomingDue({ date: "2026-11-01", nextWeeks: 6 })).toBe("2026-12-13");
    expect(groomingDue({ date: "2026-11-01", nextWeeks: 0 })).toBeNull();
    const recs = [
      { dogId: "a", date: "2026-09-01", nextWeeks: 6 }, // superseded by the next one
      { dogId: "a", date: "2026-11-20", nextWeeks: 6 }, // due 2027-01-01
      { dogId: "b", date: "2026-10-20", nextWeeks: 6 }, // due 2026-12-01, overdue
      { dogId: "c", date: "2026-11-05", nextWeeks: 5 }, // due 2026-12-10, today
      { dogId: "d", date: "2026-11-05", nextWeeks: 0 },
    ];
    expect(dueForGrooming(recs, "2026-12-10").map((r) => [r.dogId, r.due])).toEqual([
      ["b", "2026-12-01"],
      ["c", "2026-12-10"],
    ]);
  });

  it("lets staff write cards but edit only their own", () => {
    const staff = BUILT_IN_ROLES.staff;
    expect(canWriteGrooming(staff)).toBe(true);
    expect(canEditGroomingCard(staff, "sam", { groomerUid: "sam" })).toBe(true);
    expect(canEditGroomingCard(staff, "sam", { groomerUid: "alice" })).toBe(false);
    expect(canEditGroomingCard(BUILT_IN_ROLES.admin, "ada", { groomerUid: "alice" })).toBe(true);
    expect(canWriteGrooming({ ...staff, dogs: "none" })).toBe(false);
    expect(canWriteGrooming({ ...staff, bookings: "view" })).toBe(false);
  });
});
