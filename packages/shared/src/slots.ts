/**
 * Slot maths for bookings. The SAME arithmetic is enforced in firestore.rules
 * (`validBooking` / `validLock`), so keep them in sync:
 *
 *   cells    = ceil((durationMin + bufferMin) / step), 1..MAX_CELLS
 *   lockId_i = `${staffUid}_${date}_${startMin + i * step}`
 *
 * A booking is written in ONE batch together with all its lock docs. Locks
 * are create-only, so if any cell is already taken the whole batch fails:
 * no double-booking even with concurrent clients.
 */

import { hhmmToMinutes, minutesNowIn, todayIn, weekdayOf, type Weekday } from "./format.ts";

/** Firestore rules may do at most 10 document lookups per write; booking uses 2 + cells. */
export const MAX_CELLS = 8;
export const SLOT_STEPS = [15, 30, 60] as const;
export type SlotStep = (typeof SLOT_STEPS)[number];

export interface TimeRange {
  start: string; // "08:00"
  end: string; // "17:00"
}
export type OpeningHours = Record<Weekday, TimeRange[]>;

export const DEFAULT_OPENING_HOURS: OpeningHours = {
  mon: [{ start: "08:00", end: "17:00" }],
  tue: [{ start: "08:00", end: "17:00" }],
  wed: [{ start: "08:00", end: "17:00" }],
  thu: [{ start: "08:00", end: "17:00" }],
  fri: [{ start: "08:00", end: "17:00" }],
  sat: [],
  sun: [],
};

export function cellsFor(durationMin: number, bufferMin: number, step: number): number {
  return Math.ceil((durationMin + bufferMin) / step);
}

/** Longest service (incl. buffer) bookable with a given step. */
export function maxDurationFor(step: number): number {
  return MAX_CELLS * step;
}

export function lockId(staffUid: string, date: string, startMin: number): string {
  return `${staffUid}_${date}_${startMin}`;
}

export function lockIdsFor(staffUid: string, date: string, startMin: number, cells: number, step: number): string[] {
  return Array.from({ length: cells }, (_, i) => lockId(staffUid, date, startMin + i * step));
}

export interface AvailabilityInput {
  date: string;
  openingHours: OpeningHours;
  step: number;
  durationMin: number;
  bufferMin: number;
  /** startMin of every taken cell for this staff member on this date. */
  takenCells: Iterable<number>;
  timeZone: string;
  /** Minimum minutes between now and a bookable start. */
  leadMinutes: number;
  now?: Date;
}

/**
 * Start times (minutes since midnight) where the whole service fits inside an
 * opening interval and none of its cells are taken.
 * The buffer may run past closing time (cleanup after the last appointment).
 */
export function availableStarts(input: AvailabilityInput): number[] {
  const { date, openingHours, step, durationMin, bufferMin, timeZone, leadMinutes } = input;
  const cells = cellsFor(durationMin, bufferMin, step);
  if (cells < 1 || cells > MAX_CELLS) return [];

  const taken = new Set(input.takenCells);
  const now = input.now ?? new Date();
  const today = todayIn(timeZone, now);
  if (date < today) return [];
  const earliest = date === today ? minutesNowIn(timeZone, now) + leadMinutes : -Infinity;

  const ranges = openingHours[weekdayOf(date)] ?? [];
  const result: number[] = [];
  for (const r of ranges) {
    const open = hhmmToMinutes(r.start);
    const close = hhmmToMinutes(r.end);
    // Align the first slot to the step grid so lock ids are predictable.
    const first = Math.ceil(open / step) * step;
    for (let start = first; start + durationMin <= close; start += step) {
      if (start < earliest) continue;
      let free = true;
      for (let i = 0; i < cells; i++) {
        if (taken.has(start + i * step)) {
          free = false;
          break;
        }
      }
      if (free) result.push(start);
    }
  }
  return result;
}

/* ── Night-based capacity (boarding / kennel stays) ─────────────────── */

/** Lock id for one of `capacity` places on a night. */
export function nightLockId(date: string, place: number): string {
  return `night_${date}_${place}`;
}
