/** The same membership/permission checks as firestore.rules, done with admin reads. */
import { effectivePlan, isBuiltInRole, paths, planAllows, resolvePermissions, type BillingDoc, type MemberDoc, type PlanFeature, type PlanId, type RoleDoc, type Section } from "@wt/shared";
import { HttpError } from "./env.ts";
import type { Firestore } from "./firestore.ts";
import type { Caller } from "./idtoken.ts";

export async function memberOf(fs: Firestore, bizId: string, caller: Caller) {
  if (caller.anonymous) throw new HttpError(403, "forbidden");
  const m = await fs.get<MemberDoc>(paths.member(bizId, caller.uid));
  if (!m.exists || m.data.status !== "active") throw new HttpError(403, "forbidden");
  let custom: Record<string, RoleDoc> = {};
  if (!isBuiltInRole(m.data.roleId)) {
    const r = await fs.get<RoleDoc>(`${paths.roles(bizId)}/${m.data.roleId}`);
    if (r.exists) custom = { [m.data.roleId]: r.data };
  }
  return { member: m.data, perms: resolvePermissions(m.data.roleId, custom) };
}

export async function requireOwner(fs: Firestore, bizId: string, caller: Caller) {
  const m = await memberOf(fs, bizId, caller);
  if (m.member.roleId !== "owner") throw new HttpError(403, "owner_only");
  return m;
}

/** "edit" (not "own"): billing actions act on the whole business. */
export async function requireEdit(fs: Firestore, bizId: string, caller: Caller, section: Section) {
  const m = await memberOf(fs, bizId, caller);
  if (m.perms[section] !== "edit") throw new HttpError(403, "forbidden");
  return m;
}

export async function billingOf(fs: Firestore, bizId: string): Promise<Partial<BillingDoc>> {
  const b = await fs.get<BillingDoc>(paths.billing(bizId));
  return b.exists ? b.data : {};
}

export function requireFeature(billing: Partial<BillingDoc>, feature: PlanFeature): PlanId {
  const plan = effectivePlan(billing.plan && billing.status ? { plan: billing.plan, status: billing.status } : null);
  if (!planAllows(plan, feature)) throw new HttpError(402, "plan_required");
  return plan;
}
