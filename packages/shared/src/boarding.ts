/**
 * Boarding (kennels): stays with check-in and check-out, and a capacity per
 * night.
 *
 *   businesses/{biz}/stays/{id}        – one stay of one dog (bookings section)
 *   businesses/{biz}/config/boarding   – capacity and default nightly rate
 *
 * A stay occupies the nights from checkIn up to (not including) checkOut:
 * in on the 3rd, out on the 5th = nights of the 3rd and 4th.
 * firestore.rules validates the same keys; change both together.
 */

import { z } from "zod";
import { addDays, daysBetween, isIsoDate } from "./format.ts";
import type { TimestampLike } from "./schemas.ts";

const trimmed = (max: number) => z.string().trim().max(max);
const isoDate = z.string().refine(isIsoDate, "invalid_date");

export const STAY_STATUS = ["reserved", "checked_in", "checked_out", "cancelled"] as const;
export type StayStatus = (typeof STAY_STATUS)[number];

export const MAX_STAY_NIGHTS = 120;

export const stayInputSchema = z
  .object({
    clientId: z.string().min(1).max(64).nullable(),
    dogId: z.string().min(1).max(64).nullable(),
    dogName: z.string().trim().min(1, "required").max(60),
    ownerName: trimmed(80),
    ownerPhone: trimmed(40),
    checkIn: isoDate,
    checkOut: isoDate,
    run: trimmed(40), // kennel / run / room
    nightlyRate: z.number().int().min(0).max(10_000_000),
    feeding: trimmed(500),
    medication: trimmed(500),
    belongings: trimmed(300),
    notes: trimmed(1000),
  })
  .refine((s) => daysBetween(s.checkIn, s.checkOut) >= 1, { path: ["checkOut"], message: "checkout_before_checkin" })
  .refine((s) => daysBetween(s.checkIn, s.checkOut) <= MAX_STAY_NIGHTS, { path: ["checkOut"], message: "stay_too_long" });
export type StayInput = z.infer<typeof stayInputSchema>;

export interface StayDoc extends StayInput {
  status: StayStatus;
  currency: string;
  checkedInAt: TimestampLike | null;
  checkedOutAt: TimestampLike | null;
  createdBy: string;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

export const boardingSettingsSchema = z.object({
  capacity: z.number().int().min(1).max(500),
  defaultRate: z.number().int().min(0).max(10_000_000),
});
export type BoardingSettings = z.infer<typeof boardingSettingsSchema>;
export const DEFAULT_BOARDING_SETTINGS: BoardingSettings = { capacity: 10, defaultRate: 0 };

export function blankStay(today: string, defaultRate: number): StayInput {
  return {
    clientId: null,
    dogId: null,
    dogName: "",
    ownerName: "",
    ownerPhone: "",
    checkIn: today,
    checkOut: addDays(today, 1),
    run: "",
    nightlyRate: defaultRate,
    feeding: "",
    medication: "",
    belongings: "",
    notes: "",
  };
}

export const stayNights = (s: Pick<StayInput, "checkIn" | "checkOut">) => Math.max(0, daysBetween(s.checkIn, s.checkOut));
export const stayTotal = (s: Pick<StayInput, "checkIn" | "checkOut" | "nightlyRate">) => stayNights(s) * s.nightlyRate;

type StayLike = Pick<StayDoc, "checkIn" | "checkOut" | "status">;

/** A stay holds a place unless cancelled. */
const holdsPlace = (s: StayLike) => s.status !== "cancelled";
const onNight = (s: StayLike, night: string) => s.checkIn <= night && night < s.checkOut;

/** Dogs staying each night from `from`, for `days` nights. */
export function occupancy(stays: StayLike[], from: string, days: number): { date: string; count: number }[] {
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    return { date, count: stays.filter((s) => holdsPlace(s) && onNight(s, date)).length };
  });
}

/** Nights of a (planned) stay on which the kennel would be over capacity. */
export function overbookedNights<T extends StayLike & { id?: string }>(
  stays: T[],
  stay: Pick<StayInput, "checkIn" | "checkOut">,
  capacity: number,
  ignoreId?: string,
): string[] {
  const others = stays.filter((s) => s.id !== ignoreId);
  return occupancy(others, stay.checkIn, stayNights(stay))
    .filter((n) => n.count + 1 > capacity)
    .map((n) => n.date);
}

/** What the front desk needs today. */
export function stayDay<T extends StayLike>(stays: T[], today: string) {
  return {
    arrivals: stays.filter((s) => s.status === "reserved" && s.checkIn <= today), // incl. late arrivals
    departures: stays.filter((s) => s.status === "checked_in" && s.checkOut <= today), // incl. overstays
    inHouse: stays.filter((s) => s.status === "checked_in"),
    upcoming: stays.filter((s) => s.status === "reserved" && s.checkIn > today),
  };
}
