import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { paths, type BookingSettingsDoc, type InvitationDoc, type MemberDoc, type RoleDoc } from "@wt/shared";
import { memberColor } from "./business.ts";
import { randomToken } from "./random.ts";

export const INVITE_TTL_DAYS = 7;

export async function createInvitation(
  db: Firestore,
  opts: { bizId: string; bizName: string; roleId: string; email?: string; createdBy: string; ttlDays?: number },
): Promise<string> {
  const token = randomToken();
  const ttl = Math.min(opts.ttlDays ?? INVITE_TTL_DAYS, 30);
  const batch = writeBatch(db);
  batch.set(doc(db, paths.invitation(token)), {
    bizId: opts.bizId,
    bizName: opts.bizName,
    roleId: opts.roleId,
    email: (opts.email ?? "").trim().toLowerCase(),
    createdBy: opts.createdBy,
    createdAt: serverTimestamp(),
    expiresAt: Timestamp.fromMillis(Date.now() + ttl * 86_400_000),
    usedBy: null,
    usedAt: null,
    revoked: false,
  });
  await batch.commit();
  return token;
}

export type InvitationState = "valid" | "not_found" | "used" | "revoked" | "expired";

export async function readInvitation(db: Firestore, token: string): Promise<{ state: InvitationState; invite?: InvitationDoc }> {
  const snap = await getDoc(doc(db, paths.invitation(token)));
  if (!snap.exists()) return { state: "not_found" };
  const invite = snap.data() as InvitationDoc;
  if (invite.revoked) return { state: "revoked", invite };
  if (invite.usedBy) return { state: "used", invite };
  if (invite.expiresAt.toMillis() <= Date.now()) return { state: "expired", invite };
  return { state: "valid", invite };
}

/** Member doc + invitation "used" mark in one batch; rules verify both sides. */
export async function acceptInvitation(
  db: Firestore,
  token: string,
  invite: InvitationDoc,
  user: { uid: string; displayName: string; email: string },
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, paths.member(invite.bizId, user.uid)), {
    displayName: user.displayName,
    email: user.email,
    roleId: invite.roleId,
    status: "active",
    color: memberColor(Math.floor(Math.random() * 8)),
    joinedAt: serverTimestamp(),
    inviteToken: token,
  });
  batch.update(doc(db, paths.invitation(token)), { usedBy: user.uid, usedAt: serverTimestamp() });
  await batch.commit();
}

export async function revokeInvitation(db: Firestore, token: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.invitation(token)), { revoked: true });
  await batch.commit();
}

/* ── Managing the team (owner / anyone with full "team" access) ────────── */

/**
 * Accept an invitation and make that business the user's current one, in a
 * single batch. The rules check the member doc against the invitation.
 */
export async function joinBusiness(
  db: Firestore,
  token: string,
  invite: InvitationDoc,
  user: { uid: string; displayName: string; email: string },
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, paths.member(invite.bizId, user.uid)), {
    displayName: user.displayName.trim().slice(0, 100) || user.email.split("@")[0] || "—",
    email: user.email,
    roleId: invite.roleId,
    status: "active",
    color: memberColor(Math.floor(Math.random() * 8)),
    joinedAt: serverTimestamp(),
    inviteToken: token,
  });
  batch.update(doc(db, paths.invitation(token)), { usedBy: user.uid, usedAt: serverTimestamp() });
  batch.set(doc(db, paths.user(user.uid)), { lastBusinessId: invite.bizId, businessIds: arrayUnion(invite.bizId) }, { merge: true });
  await batch.commit();
}

export async function updateMember(
  db: Firestore,
  bizId: string,
  uid: string,
  patch: Partial<Pick<MemberDoc, "roleId" | "status" | "schedule" | "displayName" | "color" | "phone">>,
): Promise<void> {
  await updateDoc(doc(db, paths.member(bizId, uid)), patch);
}

/** Removing someone also stops them being bookable. */
export async function removeMember(db: Firestore, bizId: string, uid: string, settings: Pick<BookingSettingsDoc, "staffUids" | "defaultStaffUid">) {
  const batch = writeBatch(db);
  batch.delete(doc(db, paths.member(bizId, uid)));
  if (settings.staffUids.includes(uid) && settings.defaultStaffUid !== uid) {
    batch.update(doc(db, paths.bookingSettings(bizId)), { staffUids: arrayRemove(uid) });
  }
  await batch.commit();
}

/** Whether clients can book this person (public page uses the default person). */
export async function setBookable(db: Firestore, bizId: string, uid: string, on: boolean): Promise<void> {
  await updateDoc(doc(db, paths.bookingSettings(bizId)), { staffUids: on ? arrayUnion(uid) : arrayRemove(uid) });
}

/** Create (id = null) or update a custom role. Built-in role ids are refused by the rules. */
export async function saveRole(db: Firestore, bizId: string, id: string | null, role: RoleDoc): Promise<string> {
  const ref = id ? doc(db, paths.roles(bizId), id) : doc(collection(db, paths.roles(bizId)));
  await setDoc(ref, { name: role.name.trim().slice(0, 40), permissions: role.permissions });
  return ref.id;
}

export async function deleteRole(db: Firestore, bizId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, paths.roles(bizId), id));
}
