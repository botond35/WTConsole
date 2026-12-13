import { useMemo } from "react";
import { collection, doc, query, where } from "firebase/firestore";
import { DEFAULT_LEAVE_POLICY, datesInRange, paths, weekdayOf, type LeavePolicyDoc, type LeaveRequestDoc, type MemberDoc } from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { useCollection, useDocument, type WithId } from "./firestore.ts";

export type LeaveRequest = WithId<LeaveRequestDoc>;

export function useLeavePolicy(): LeavePolicyDoc {
  const { bizId } = useActiveBusiness();
  const p = useDocument<LeavePolicyDoc>(doc(db, paths.leavePolicy(bizId)), `leave-policy:${bizId}`);
  return p.data ?? DEFAULT_LEAVE_POLICY;
}

/** Everyone's requests for managers; otherwise only my own (the rules require the filter). */
export function useLeaveRequests(onlyUid?: string) {
  const { bizId, uid, perms } = useActiveBusiness();
  const seeAll = perms.leave === "view" || perms.leave === "edit";
  const who = onlyUid ?? (seeAll ? null : uid);
  const allowed = seeAll || who === uid;
  const q = !allowed
    ? null
    : who
      ? query(collection(db, paths.leaveRequests(bizId)), where("staffUid", "==", who))
      : query(collection(db, paths.leaveRequests(bizId)));
  const r = useCollection<LeaveRequestDoc>(q, `leave:${bizId}:${who ?? "all"}`);
  // Stable between renders, so callers can memoize on it.
  const data = useMemo(() => [...r.data].sort((a, b) => a.startDate.localeCompare(b.startDate)), [r.data]);
  return { ...r, data };
}

/** Approved leave covering a given date. */
export const awayOn = (requests: LeaveRequest[], date: string) =>
  requests.filter((r) => r.status === "approved" && r.startDate <= date && r.endDate >= date);

/** Is this person scheduled to work that day (and not on approved leave)? */
export function worksOn(m: WithId<MemberDoc>, date: string, requests: LeaveRequest[]): boolean {
  if (m.status !== "active" || !(m.schedule?.[weekdayOf(date)]?.length ?? 0)) return false;
  return !awayOn(requests, date).some((r) => r.staffUid === m.id);
}

/** For each day of a request: who else is still working. */
export function coverage(req: LeaveRequestDoc, members: WithId<MemberDoc>[], requests: LeaveRequest[]) {
  return datesInRange(req.startDate, req.endDate).map((date) => ({
    date,
    others: members.filter((m) => m.id !== req.staffUid && worksOn(m, date, requests)),
    scheduled: !!members.find((m) => m.id === req.staffUid)?.schedule?.[weekdayOf(date)]?.length,
  }));
}

/** Vacation days used this year (approved), per person. */
export function usedThisYear(requests: LeaveRequest[], uid: string, year: string, type: LeaveRequestDoc["type"] = "vacation") {
  return requests
    .filter((r) => r.staffUid === uid && r.type === type && r.status === "approved" && r.startDate.startsWith(year))
    .reduce((n, r) => n + r.days, 0);
}
