import { describe, expect, it } from "vitest";
import { availableStarts, cellsFor, DEFAULT_OPENING_HOURS, lockIdsFor, MAX_CELLS } from "../src/slots.ts";

const base = {
  openingHours: DEFAULT_OPENING_HOURS, // Mon–Fri 08–17
  step: 30,
  bufferMin: 0,
  takenCells: [] as number[],
  timeZone: "Europe/Budapest",
  leadMinutes: 0,
  // A Thursday well before the tested dates
  now: new Date(Date.UTC(2026, 10, 26, 6, 0)),
};

describe("cells & lock ids", () => {
  it("rounds duration + buffer up to whole cells", () => {
    expect(cellsFor(30, 0, 30)).toBe(1);
    expect(cellsFor(45, 0, 30)).toBe(2);
    expect(cellsFor(60, 15, 30)).toBe(3);
    expect(cellsFor(240, 0, 30)).toBe(MAX_CELLS);
  });
  it("lock ids match the rules format", () => {
    expect(lockIdsFor("u1", "2026-11-27", 540, 3, 30)).toEqual(["u1_2026-11-27_540", "u1_2026-11-27_570", "u1_2026-11-27_600"]);
  });
});

describe("availableStarts", () => {
  it("lists every start where the service fits before closing", () => {
    const s = availableStarts({ ...base, date: "2026-11-27", durationMin: 60 });
    expect(s[0]).toBe(8 * 60);
    expect(s.at(-1)).toBe(16 * 60); // 16:00–17:00 is the last one
    expect(s).toHaveLength(17);
  });

  it("a 90-minute booking blocks every overlapping start", () => {
    // existing booking 10:00–11:30 → cells 600, 630, 660
    const s = availableStarts({ ...base, date: "2026-11-27", durationMin: 60, takenCells: [600, 630, 660] });
    expect(s).not.toContain(570); // 09:30–10:30 overlaps
    expect(s).not.toContain(600);
    expect(s).not.toContain(660);
    expect(s).toContain(540); // 09:00–10:00 ends exactly at 10:00
    expect(s).toContain(690); // 11:30 free again
  });

  it("closed days and past dates have no slots", () => {
    expect(availableStarts({ ...base, date: "2026-11-29", durationMin: 30 })).toEqual([]); // Sunday
    expect(availableStarts({ ...base, date: "2026-11-25", durationMin: 30 })).toEqual([]); // yesterday
  });

  it("respects lead time on the current day (Budapest time)", () => {
    // now = 2026-11-27 09:10 Budapest (08:10 UTC), lead 60 min → first start ≥ 10:10 → 10:30
    const s = availableStarts({ ...base, date: "2026-11-27", durationMin: 30, leadMinutes: 60, now: new Date(Date.UTC(2026, 10, 27, 8, 10)) });
    expect(s[0]).toBe(10 * 60 + 30);
  });

  it("refuses services longer than MAX_CELLS", () => {
    expect(availableStarts({ ...base, date: "2026-11-27", durationMin: 300 })).toEqual([]);
  });
});
