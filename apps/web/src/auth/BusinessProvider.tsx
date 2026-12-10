/**
 * Loads the signed-in user's current business, their membership and the
 * public booking settings, and exposes their permissions.
 */
import { doc } from "firebase/firestore";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { effectiveModules, isBuiltInRole, paths, resolvePermissions, type BookingSettingsDoc, type BusinessDoc, type MemberDoc, type Permissions, type RoleDoc } from "@wt/shared";
import { db } from "../firebase.ts";
import { useDocument, type WithId } from "../lib/firestore.ts";
import { useAuth } from "./AuthProvider.tsx";

interface UserDoc {
  displayName?: string;
  lastBusinessId?: string;
  businessIds?: string[];
}

export interface BusinessState {
  loading: boolean;
  uid: string;
  bizId: string | null;
  business: WithId<BusinessDoc> | null;
  member: WithId<MemberDoc> | null;
  settings: WithId<BookingSettingsDoc> | null;
  perms: Permissions;
}

const Ctx = createContext<BusinessState | null>(null);

export function BusinessProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const userDoc = useDocument<UserDoc>(uid ? doc(db, paths.user(uid)) : null, `user:${uid}`, { serverConfirmed: true });
  const bizId = userDoc.data?.lastBusinessId ?? null;

  const business = useDocument<BusinessDoc>(bizId ? doc(db, paths.business(bizId)) : null, `biz:${bizId}`);
  const member = useDocument<MemberDoc>(bizId && uid ? doc(db, paths.member(bizId, uid)) : null, `member:${bizId}:${uid}`);
  const settings = useDocument<BookingSettingsDoc>(bizId ? doc(db, paths.bookingSettings(bizId)) : null, `settings:${bizId}`);

  // A custom role (set up by the owner on the Team page) lives in businesses/{id}/roles/{roleId}.
  const roleId = member.data?.status === "active" ? member.data.roleId : "none";
  const customRoleId = bizId && member.data && !isBuiltInRole(roleId) && roleId !== "none" ? roleId : null;
  const role = useDocument<RoleDoc>(customRoleId ? doc(db, paths.roles(bizId!), customRoleId) : null, `role:${bizId}:${customRoleId}`);

  // Fill in modules added after the business was created (type defaults).
  const biz = useMemo(() => (business.data ? { ...business.data, modules: effectiveModules(business.data.type, business.data.modules) } : null), [business.data]);

  const loading = userDoc.loading || (!!bizId && (business.loading || member.loading || settings.loading || role.loading));
  const perms = resolvePermissions(roleId, role.data ? { [roleId]: role.data } : {});

  return (
    <Ctx.Provider
      value={{ loading, uid, bizId: business.data ? bizId : null, business: biz, member: member.data, settings: settings.data, perms }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useBusiness(): BusinessState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useBusiness outside BusinessProvider");
  return v;
}

/** For console screens, where a business is guaranteed by the route guard. */
export function useActiveBusiness() {
  const b = useBusiness();
  if (!b.bizId || !b.business || !b.settings) throw new Error("no active business");
  return { ...b, bizId: b.bizId, business: b.business, settings: b.settings };
}
