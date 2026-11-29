import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocs, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInvitation, decideLeave, joinBusiness, readInvitation, requestLeave, saveLeavePolicy, updateMember, withdrawLeave } from "@wt/data";
import { addDays, DEFAULT_LEAVE_POLICY, paths, todayIn, type LeavePolicyDoc } from "@wt/shared";
import { dbAs, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

/** Owner alice with staff bob, and a 7-day notice policy. */
async function team(enforcement: "block" | "flag" = "block") {
  const biz = await makeBusiness(env, "alice");
  const policy: LeavePolicyDoc = { ...DEFAULT_LEAVE_POLICY, minNoticeDays: 7, enforcement };
  await saveLeavePolicy(biz.db, biz.bizId, policy);
  const token = await createInvitation(biz.db, { bizId: biz.bizId, bizName: "x", roleId: "staff", createdBy: "alice" });
  const bob = dbAs(env, "bob");
  const r = await readInvitation(bob, token);
  await joinBusiness(bob, token, r.invite!, { uid: "bob", displayName: "Bob", email: "bob@example.com" });
  return { ...biz, bob, policy };
}

const day = (n: number) => addDays(todayIn("UTC"), n);
const ask = (t: Awaited<ReturnType<typeof team>>, from: number, to: number, type: "vacation" | "sick" = "vacation") =>
  requestLeave(t.bob, t.policy, { bizId: t.bizId, staffUid: "bob", staffName: "Bob", type, startDate: day(from), endDate: day(to), reason: "", createdBy: "bob" });

describe("leave requests", () => {
  it("without saved rules the app's default (7 days, flag) applies on both sides", async () => {
    const biz = await makeBusiness(env, "alice");
    const token = await createInvitation(biz.db, { bizId: biz.bizId, bizName: "x", roleId: "staff", createdBy: "alice" });
    const bob = dbAs(env, "bob");
    const r = await readInvitation(bob, token);
    await joinBusiness(bob, token, r.invite!, { uid: "bob", displayName: "Bob", email: "bob@example.com" });
    const at = (n: number) =>
      requestLeave(bob, DEFAULT_LEAVE_POLICY, { bizId: biz.bizId, staffUid: "bob", staffName: "Bob", type: "vacation", startDate: day(n), endDate: day(n), reason: "", createdBy: "bob" });
    await assertSucceeds(at(7)); // exactly the notice: ok, not flagged
    await assertSucceeds(at(3)); // short: allowed but flagged
  });

  it("a request with enough notice is accepted as pending", async () => {
    const t = await team();
    await assertSucceeds(ask(t, 14, 16));
  });

  it("short notice is refused under a 'block' policy, even if the client lies about it", async () => {
    const honest = { staffUid: "bob", staffName: "Bob", type: "vacation", days: 2, reason: "", noticeDays: 30, violatesNotice: false,
      status: "pending", createdBy: "bob", createdAt: serverTimestamp(), decidedBy: null, decidedAt: null, decisionNote: "" };
    const t = await team("block");
    await expect(ask(t, 2, 3)).rejects.toThrow();
    // the same hand-written document with enough notice is fine, so the refusal below is the notice rule
    await assertSucceeds(setDoc(doc(collection(t.bob, paths.leaveRequests(t.bizId))), { ...honest, startDate: day(20), endDate: day(21) }));
    // bypass the client check: claim no violation
    await assertFails(
      setDoc(doc(collection(t.bob, paths.leaveRequests(t.bizId))), {
        staffUid: "bob", staffName: "Bob", type: "vacation", startDate: day(2), endDate: day(3), days: 2, reason: "",
        noticeDays: 30, violatesNotice: false, status: "pending", createdBy: "bob", createdAt: serverTimestamp(),
        decidedBy: null, decidedAt: null, decisionNote: "",
      }),
    );
  });

  it("short notice is flagged (not refused) under a 'flag' policy; sick leave is never flagged", async () => {
    const t = await team("flag");
    await assertSucceeds(ask(t, 2, 3));
    await assertSucceeds(ask(t, 0, 1, "sick"));
  });

  it("staff cannot approve, see others' requests, or file for someone else", async () => {
    const t = await team();
    const id = await ask(t, 14, 15);
    await assertFails(decideLeave(t.bob, t.bizId, id, "approved", "bob"));
    await assertFails(
      requestLeave(t.bob, t.policy, { bizId: t.bizId, staffUid: "alice", staffName: "A", type: "vacation", startDate: day(20), endDate: day(21), reason: "", createdBy: "bob" }),
    );
    await assertFails(getDocs(collection(t.bob, paths.leaveRequests(t.bizId))));
    await assertSucceeds(getDocs(query(collection(t.bob, paths.leaveRequests(t.bizId)), where("staffUid", "==", "bob"))));
  });

  it("the owner approves, records sick days for staff, and staff can withdraw", async () => {
    const t = await team();
    const id = await ask(t, 14, 15);
    await assertSucceeds(decideLeave(t.db, t.bizId, id, "approved", "alice"));
    await assertSucceeds(withdrawLeave(t.bob, t.bizId, id));
    await assertSucceeds(
      requestLeave(t.db, t.policy, { bizId: t.bizId, staffUid: "bob", staffName: "Bob", type: "sick", startDate: day(0), endDate: day(0), reason: "", createdBy: "alice", approved: true }),
    );
  });

  it("members edit their own phone and name, not someone else's", async () => {
    const t = await team();
    await assertSucceeds(updateMember(t.bob, t.bizId, "bob", { phone: "+36 30 111 2222", displayName: "Bob B." }));
    await assertFails(updateMember(t.bob, t.bizId, "alice", { phone: "1" }));
  });
});
