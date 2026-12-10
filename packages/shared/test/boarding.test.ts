import { describe, expect, it } from "vitest";
import { blankStay, occupancy, overbookedNights, stayDay, stayInputSchema, stayNights, stayTotal, type StayStatus } from "../src/boarding.ts";

const s = (id: string, checkIn: string, checkOut: string, status: StayStatus = "reserved") => ({ id, checkIn, checkOut, status });

describe("boarding", () => {
  it("counts nights, not days", () => {
    expect(stayNights({ checkIn: "2026-12-03", checkOut: "2026-12-05" })).toBe(2);
    expect(stayTotal({ checkIn: "2026-12-30", checkOut: "2027-01-02", nightlyRate: 8000 })).toBe(24000);
  });

  it("validates stays", () => {
    const b = { ...blankStay("2026-12-10", 0), dogName: "Bodri" };
    expect(stayInputSchema.safeParse(b).success).toBe(true);
    expect(stayInputSchema.safeParse({ ...b, checkOut: "2026-12-10" }).success).toBe(false);
    expect(stayInputSchema.safeParse({ ...b, checkOut: "2027-06-10" }).success).toBe(false);
    expect(stayInputSchema.safeParse({ ...b, dogName: " " }).success).toBe(false);
  });

  it("counts occupancy per night; checkout day is free; cancelled stays hold nothing", () => {
    const stays = [s("a", "2026-12-03", "2026-12-05"), s("b", "2026-12-04", "2026-12-06", "checked_in"), s("c", "2026-12-04", "2026-12-08", "cancelled")];
    expect(occupancy(stays, "2026-12-03", 4).map((n) => n.count)).toEqual([1, 2, 1, 0]);
  });

  it("finds the nights a new stay would overbook", () => {
    const stays = [s("a", "2026-12-03", "2026-12-05"), s("b", "2026-12-04", "2026-12-06")];
    expect(overbookedNights(stays, { checkIn: "2026-12-01", checkOut: "2026-12-10" }, 2)).toEqual(["2026-12-04"]);
    expect(overbookedNights(stays, { checkIn: "2026-12-04", checkOut: "2026-12-05" }, 2, "a")).toEqual([]); // editing "a" itself
  });

  it("builds the front desk's day", () => {
    const stays = [
      s("late", "2026-12-09", "2026-12-12"),
      s("today", "2026-12-10", "2026-12-11"),
      s("later", "2026-12-15", "2026-12-16"),
      s("leaving", "2026-12-07", "2026-12-10", "checked_in"),
      s("staying", "2026-12-07", "2026-12-14", "checked_in"),
      s("gone", "2026-12-01", "2026-12-03", "checked_out"),
    ];
    const d = stayDay(stays, "2026-12-10");
    expect(d.arrivals.map((x) => x.id)).toEqual(["late", "today"]);
    expect(d.departures.map((x) => x.id)).toEqual(["leaving"]);
    expect(d.inHouse.map((x) => x.id)).toEqual(["leaving", "staying"]);
    expect(d.upcoming.map((x) => x.id)).toEqual(["later"]);
  });
});
