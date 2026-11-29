import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  formatDate,
  formatMoney,
  isIsoDate,
  minutesToHHMM,
  parseMoney,
  startOfWeek,
  todayIn,
  weekdayOf,
  zonedTimeToUtc,
} from "../src/format.ts";

// Intl uses NBSP/narrow NBSP as group separator in hu-HU; normalise for readable assertions.
const plain = (s: string) => s.replace(/[  ]/g, " ");

describe("money", () => {
  it("formats HUF in Hungarian without decimals", () => {
    expect(plain(formatMoney(12000))).toBe("12 000 Ft");
    expect(plain(formatMoney(0))).toBe("0 Ft");
  });
  it("formats EUR with cents", () => {
    // ICU versions differ on the symbol ("€" vs "EUR"); the number part is what we own.
    expect(plain(formatMoney(1250, "EUR", "hu-HU"))).toMatch(/^12,50 (€|EUR)$/);
  });
  it("parses typed amounts", () => {
    expect(parseMoney("12 000 Ft")).toBe(12000);
    expect(parseMoney("12,50", "EUR")).toBe(1250);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
  });
});

describe("dates in Europe/Budapest", () => {
  it("todayIn uses the local date, not UTC (old toISOString bug)", () => {
    // 2026-11-27 23:30 UTC = 2026-11-28 00:30 in Budapest (CET, +1)
    const instant = new Date(Date.UTC(2026, 10, 27, 23, 30));
    expect(instant.toISOString().slice(0, 10)).toBe("2026-11-27");
    expect(todayIn("Europe/Budapest", instant)).toBe("2026-11-28");
  });

  it("converts local wall time to UTC across DST", () => {
    // Winter (CET +1)
    expect(zonedTimeToUtc("2026-01-15", 9 * 60).toISOString()).toBe("2026-01-15T08:00:00.000Z");
    // Summer (CEST +2)
    expect(zonedTimeToUtc("2026-07-15", 9 * 60).toISOString()).toBe("2026-07-15T07:00:00.000Z");
    // Day after spring-forward (29 March 2026)
    expect(zonedTimeToUtc("2026-03-30", 8 * 60).toISOString()).toBe("2026-03-30T06:00:00.000Z");
  });

  it("calendar arithmetic", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayOf("2026-11-27")).toBe("fri");
    expect(startOfWeek("2026-11-29")).toBe("2026-11-23");
    expect(daysBetween("2026-11-27", "2026-12-04")).toBe(7);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(minutesToHHMM(570)).toBe("09:30");
  });

  it("formats dates the Hungarian way", () => {
    expect(formatDate("2026-11-27", "hu-HU", "short")).toBe("2026. 11. 27.");
    expect(formatDate("2026-11-27", "hu-HU", "long")).toBe("2026. november 27.");
  });
});

import { leaveNotice } from "../src/leave.ts";
describe("leaveNotice", () => {
  const policy = { minNoticeDays: 7, enforcement: "block" as const };
  it("counts whole days from today, whatever the time of day", () => {
    const evening = new Date("2026-11-29T22:30:00Z");
    expect(leaveNotice(policy, "2026-12-06", evening).ok).toBe(true);
    expect(leaveNotice(policy, "2026-12-05", evening).ok).toBe(false);
    expect(leaveNotice(policy, "2026-12-05", evening).blocked).toBe(true);
  });
});
