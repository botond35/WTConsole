/**
 * Responsibilities as the owner sees them: a short list of console areas,
 * each with plain choices (hidden / can look / only their own / full).
 * They map onto the permission sections enforced by firestore.rules.
 */
import { collection, orderBy, query } from "firebase/firestore";
import { useTranslation } from "react-i18next";
import { BUILT_IN_ROLES, isBuiltInRole, paths, type Level, type Permissions, type RoleDoc, type Section } from "@wt/shared";
import { useActiveBusiness, useBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { useCollection } from "./firestore.ts";

/** Areas shown in the role editor, and the choices each one offers. */
export const AREAS: { section: Section; levels: Level[] }[] = [
  { section: "dashboard", levels: ["none", "view"] },
  { section: "bookings", levels: ["none", "own", "view", "edit"] },
  { section: "clients", levels: ["none", "view", "edit"] },
  { section: "services", levels: ["none", "view", "edit"] },
  { section: "invoices", levels: ["none", "view", "edit"] },
  { section: "team", levels: ["none", "view", "edit"] },
  { section: "page", levels: ["none", "edit"] },
  { section: "settings", levels: ["none", "view", "edit"] },
];

/** Fill in the sections that are not shown separately, so the role is complete. */
export function completePermissions(p: Pick<Permissions, (typeof AREAS)[number]["section"]>): Permissions {
  const clientsLevel = p.clients;
  return {
    ...p,
    dogs: clientsLevel,
    vaccinations: clientsLevel,
    shelter: clientsLevel,
    analytics: p.invoices,
    schedule: p.bookings === "none" ? "none" : p.team === "edit" ? "edit" : "view",
    leave: p.team === "edit" ? "edit" : "own",
  } as Permissions;
}

export const BLANK_ROLE: RoleDoc = { name: "", permissions: { ...BUILT_IN_ROLES.staff } };

export function useCustomRoles() {
  const { bizId } = useActiveBusiness();
  return useCollection<RoleDoc>(query(collection(db, paths.roles(bizId)), orderBy("name")), `roles:${bizId}`);
}

/** Display name for a role id (built-in names are translated). */
export function useRoleName() {
  const { t } = useTranslation();
  const { bizId } = useBusiness();
  const roles = useCollection<RoleDoc>(bizId ? query(collection(db, paths.roles(bizId))) : null, `role-names:${bizId}`);
  return (roleId: string) => {
    if (isBuiltInRole(roleId)) return t(`team.roles.${roleId}`);
    return roles.data.find((r) => r.id === roleId)?.name ?? t("team.roles.custom");
  };
}
