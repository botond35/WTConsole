/**
 * Sections of the console and what each role may do in them.
 *
 * IMPORTANT: the built-in `admin` and `staff` maps are duplicated in
 * firestore.rules (between the `@builtin-roles` markers). The test
 * `permissions.test.ts` fails if the two copies drift apart.
 */

export const SECTIONS = [
  "dashboard",
  "bookings",
  "clients",
  "dogs",
  "vaccinations",
  "services",
  "invoices",
  "analytics",
  "schedule",
  "leave",
  "team",
  "page",
  "settings",
  "shelter",
] as const;
export type Section = (typeof SECTIONS)[number];

/**
 * none – section hidden and unreadable
 * view – read everything in the section
 * own  – read/write only records assigned to me (bookings.staffUid, leaveRequests.staffUid)
 * edit – read and write everything in the section
 */
export const LEVELS = ["none", "view", "own", "edit"] as const;
export type Level = (typeof LEVELS)[number];

export type Permissions = Record<Section, Level>;

export const BUILT_IN_ROLE_IDS = ["owner", "admin", "staff"] as const;
export type BuiltInRoleId = (typeof BUILT_IN_ROLE_IDS)[number];

const all = (level: Level): Permissions =>
  Object.fromEntries(SECTIONS.map((s) => [s, level])) as Permissions;

export const BUILT_IN_ROLES: Record<BuiltInRoleId, Permissions> = {
  owner: all("edit"),
  admin: { ...all("edit"), settings: "view" },
  staff: {
    dashboard: "view",
    bookings: "own",
    clients: "view",
    dogs: "view",
    vaccinations: "none",
    services: "view",
    invoices: "none",
    analytics: "none",
    schedule: "view",
    leave: "own",
    team: "none",
    page: "none",
    settings: "none",
    shelter: "view",
  },
};

export function isBuiltInRole(roleId: string): roleId is BuiltInRoleId {
  return (BUILT_IN_ROLE_IDS as readonly string[]).includes(roleId);
}

/** Resolve the permission map for a member. Custom roles come from `businesses/{id}/roles/{roleId}`. */
export function resolvePermissions(
  roleId: string,
  customRoles: Record<string, { permissions: Partial<Permissions> }> = {},
): Permissions {
  if (isBuiltInRole(roleId)) return BUILT_IN_ROLES[roleId];
  const custom = customRoles[roleId];
  // Unknown role → no access at all (fail closed).
  return { ...all("none"), ...(custom?.permissions ?? {}) };
}

export function canView(p: Permissions, s: Section): boolean {
  return p[s] !== "none";
}

export function canEdit(p: Permissions, s: Section): boolean {
  return p[s] === "edit" || p[s] === "own";
}

/** `own` level: only records whose owner field matches me. */
export function canSeeRecord(p: Permissions, s: Section, recordOwnerUid: string | null | undefined, myUid: string): boolean {
  if (p[s] === "view" || p[s] === "edit") return true;
  if (p[s] === "own") return recordOwnerUid === myUid;
  return false;
}
