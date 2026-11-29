/**
 * Leave notice rule ("at least N days ahead"). firestore.rules enforces the
 * same check with `request.time`: startAt >= request.time + minNoticeDays.
 */


import { addDays, weekdayOf } from "./format.ts";
import type { OpeningHours } from "./slots.ts";

export type LeaveEnforcement = "block" | "flag";

export interface LeavePolicyLike {
  minNoticeDays: number;
  enforcement: LeaveEnforcement;
}

export interface NoticeCheck {
  ok: boolean;
  /** Request must be refused (enforcement = block and notice too short). */
  blocked: boolean;
  /** Request is allowed but marked for the manager. */
  flagged: boolean;
  /** Full days of notice given (floor). */
  noticeDays: number;
}

const DAY_MS = 86_400_000;

export function checkNotice(policy: LeavePolicyLike, startAt: Date, now: Date = new Date()): NoticeCheck {
  const ok = startAt.getTime() >= now.getTime() + policy.minNoticeDays * DAY_MS;
  const noticeDays = Math.max(0, Math.floor((startAt.getTime() - now.getTime()) / DAY_MS));
  return {
    ok,
    blocked: !ok && policy.enforcement === "block",
    flagged: !ok && policy.enforcement === "flag",
    noticeDays,
  };
}

/* ── Leave requests (businesses/{id}/leaveRequests) ────────────────────── */


export const LEAVE_TYPES = ["vacation", "sick", "other"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface LeavePolicyDoc extends LeavePolicyLike {
  /** Paid vacation days per year (0 = not tracked). */
  annualAllowanceDays: number;
}

export const DEFAULT_LEAVE_POLICY: LeavePolicyDoc = { minNoticeDays: 7, enforcement: "flag", annualAllowanceDays: 20 };

/** Sick leave cannot be planned, so the notice rule never applies to it. */
export const noticeApplies = (type: LeaveType) => type !== "sick";

/**
 * Notice for a leave request in whole days, exactly as firestore.rules counts
 * it: the first day (UTC midnight) against today's date (UTC midnight).
 */
export function leaveNotice(policy: LeavePolicyLike, startDate: string, now: Date = new Date()): NoticeCheck {
  const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return checkNotice(policy, new Date(`${startDate}T00:00:00Z`), today);
}

/** Every date from start to end (inclusive). */
export function datesInRange(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  for (let d = startDate; d <= endDate && out.length < 366; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * Working days the leave takes: days the person is scheduled to work, or
 * Monday–Friday when they have no schedule yet.
 */
export function countLeaveDays(startDate: string, endDate: string, schedule?: OpeningHours): number {
  const hasSchedule = !!schedule && Object.values(schedule).some((r) => r.length > 0);
  return datesInRange(startDate, endDate).filter((d) => {
    const wd = weekdayOf(d);
    return hasSchedule ? (schedule![wd]?.length ?? 0) > 0 : wd !== "sat" && wd !== "sun";
  }).length;
}

/** Overlap of a request with a date range, in dates. */
export function overlaps(a: { startDate: string; endDate: string }, from: string, to: string): boolean {
  return a.startDate <= to && a.endDate >= from;
}
