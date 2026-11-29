/**
 * Leave requests. The notice rule is computed here and verified by
 * firestore.rules (a client cannot claim enough notice when it is not).
 */
import { collection, doc, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import {
  countLeaveDays,
  leaveNotice,
  noticeApplies,
  paths,
  type LeavePolicyDoc,
  type LeaveRequestDoc,
  type LeaveType,
  type OpeningHours,
} from "@wt/shared";

export class LeaveNoticeError extends Error {
  constructor(public readonly minNoticeDays: number) {
    super("leave_notice");
  }
}

export interface LeaveInput {
  bizId: string;
  staffUid: string;
  staffName: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  schedule?: OpeningHours;
  createdBy: string;
  /** Manager recording leave for a teammate, already approved. */
  approved?: boolean;
}

export async function requestLeave(db: Firestore, policy: LeavePolicyDoc, input: LeaveInput): Promise<string> {
  const notice = leaveNotice(policy, input.startDate);
  const applies = noticeApplies(input.type);
  if (applies && notice.blocked && !input.approved && input.staffUid === input.createdBy) throw new LeaveNoticeError(policy.minNoticeDays);
  const ref = doc(collection(db, paths.leaveRequests(input.bizId)));
  const data: Record<keyof LeaveRequestDoc, unknown> = {
    staffUid: input.staffUid,
    staffName: input.staffName.slice(0, 100),
    type: input.type,
    startDate: input.startDate,
    endDate: input.endDate,
    days: countLeaveDays(input.startDate, input.endDate, input.schedule),
    reason: input.reason.trim().slice(0, 500),
    noticeDays: notice.noticeDays,
    violatesNotice: applies && !notice.ok,
    status: input.approved ? "approved" : "pending",
    createdBy: input.createdBy,
    createdAt: serverTimestamp(),
    decidedBy: input.approved ? input.createdBy : null,
    decidedAt: input.approved ? serverTimestamp() : null,
    decisionNote: "",
  };
  await setDoc(ref, data);
  return ref.id;
}

export async function decideLeave(
  db: Firestore,
  bizId: string,
  id: string,
  decision: "approved" | "rejected" | "cancelled",
  uid: string,
  note = "",
): Promise<void> {
  await updateDoc(doc(db, paths.leaveRequests(bizId), id), {
    status: decision,
    decidedBy: uid,
    decidedAt: serverTimestamp(),
    decisionNote: note.trim().slice(0, 500),
  });
}

/** The requester withdraws their own request. */
export async function withdrawLeave(db: Firestore, bizId: string, id: string): Promise<void> {
  await updateDoc(doc(db, paths.leaveRequests(bizId), id), { status: "cancelled" });
}

export async function saveLeavePolicy(db: Firestore, bizId: string, policy: LeavePolicyDoc): Promise<void> {
  await setDoc(doc(db, paths.leavePolicy(bizId)), {
    minNoticeDays: policy.minNoticeDays,
    enforcement: policy.enforcement,
    annualAllowanceDays: policy.annualAllowanceDays,
  });
}
