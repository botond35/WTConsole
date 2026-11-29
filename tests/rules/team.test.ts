import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { acceptInvitation, createInvitation, deleteRole, joinBusiness, readInvitation, removeMember, revokeInvitation, saveRole, setBookable, updateMember } from "@wt/data";
import { BUILT_IN_ROLES, DEFAULT_OPENING_HOURS, paths, type BookingSettingsDoc, type InvitationDoc } from "@wt/shared";
import { dbAs, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

async function invite(roleId = "staff", email = "") {
  const biz = await makeBusiness(env, "alice");
  const token = await createInvitation(biz.db, { bizId: biz.bizId, bizName: biz.input.name, roleId, email, createdBy: "alice" });
  return { ...biz, token };
}

async function join(token: string, uid: string, email = `${uid}@example.com`) {
  const db = dbAs(env, uid, email);
  const r = await readInvitation(db, token);
  if (r.state !== "valid") throw new Error(r.state);
  await acceptInvitation(db, token, r.invite!, { uid, displayName: uid, email });
  return db;
}

describe("invitations", () => {
  it("a teammate joins with a valid link and gets the invited role", async () => {
    const s = await invite("staff");
    const bob = await join(s.token, "bob");
    expect((await getDoc(doc(bob, paths.member(s.bizId, "bob")))).data()?.roleId).toBe("staff");
  });

  it("links are single-use", async () => {
    const s = await invite();
    await join(s.token, "bob");
    const carol = dbAs(env, "carol");
    const r = await readInvitation(carol, s.token);
    expect(r.state).toBe("used");
    // even bypassing the client-side check, the rules refuse
    await assertFails(acceptInvitation(carol, s.token, r.invite!, { uid: "carol", displayName: "c", email: "carol@example.com" }));
  });

  it("revoked and expired links are refused", async () => {
    const s = await invite();
    await revokeInvitation(s.db, s.token);
    const bob = dbAs(env, "bob");
    const r = await readInvitation(bob, s.token);
    expect(r.state).toBe("revoked");
    await assertFails(acceptInvitation(bob, s.token, r.invite!, { uid: "bob", displayName: "b", email: "bob@example.com" }));

    // expired: write directly with rules disabled (cannot be created expired through the rules)
    const token2 = "EXPIREDtoken0123456789xyz";
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as never, paths.invitation(token2)), {
        bizId: s.bizId, bizName: "x", roleId: "staff", email: "", createdBy: "alice",
        createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() - 1000), usedBy: null, usedAt: null, revoked: false,
      } satisfies Record<keyof InvitationDoc, unknown>);
    });
    const r2 = await readInvitation(bob, token2);
    expect(r2.state).toBe("expired");
    await assertFails(acceptInvitation(bob, token2, r2.invite!, { uid: "bob", displayName: "b", email: "bob@example.com" }));
  });

  it("an email-locked invite only works for that email", async () => {
    const s = await invite("staff", "bob@example.com");
    const mallory = dbAs(env, "mallory", "mallory@example.com");
    const r = await readInvitation(mallory, s.token);
    await assertFails(acceptInvitation(mallory, s.token, r.invite!, { uid: "mallory", displayName: "m", email: "mallory@example.com" }));
    await join(s.token, "bob", "bob@example.com");
  });

  it("a joiner cannot pick a higher role than the invite", async () => {
    const s = await invite("staff");
    const bob = dbAs(env, "bob");
    const r = await readInvitation(bob, s.token);
    await assertFails(acceptInvitation(bob, s.token, { ...r.invite!, roleId: "admin" }, { uid: "bob", displayName: "b", email: "bob@example.com" }));
  });

  it("owner-role invitations cannot be created; staff cannot invite", async () => {
    const s = await invite("staff");
    await assertFails(createInvitation(s.db, { bizId: s.bizId, bizName: "x", roleId: "owner", createdBy: "alice" }));
    const bob = await join(s.token, "bob");
    await assertFails(createInvitation(bob, { bizId: s.bizId, bizName: "x", roleId: "staff", createdBy: "bob" }));
  });

  it("invitations cannot be listed by outsiders", async () => {
    await invite();
    await assertFails(getDocs(collection(dbAs(env, "mallory"), "invitations")));
  });
});

describe("roles", () => {
  it("staff cannot see receipts, team admin or settings", async () => {
    const s = await invite("staff");
    const bob = await join(s.token, "bob");
    await assertFails(getDocs(collection(bob, paths.receipts(s.bizId))));
    await assertFails(updateDoc(doc(bob, paths.business(s.bizId)), { name: "x" }));
    await assertSucceeds(getDocs(collection(bob, paths.clients(s.bizId))));
  });

  it("staff cannot promote themselves or edit the owner", async () => {
    const s = await invite("staff");
    const bob = await join(s.token, "bob");
    await assertFails(updateDoc(doc(bob, paths.member(s.bizId, "bob")), { roleId: "admin" }));
    await assertFails(updateDoc(doc(bob, paths.member(s.bizId, "alice")), { status: "suspended" }));
    await assertSucceeds(updateDoc(doc(bob, paths.member(s.bizId, "bob")), { color: "#123456" }));
  });

  it("admins manage staff but cannot touch the owner", async () => {
    const s = await invite("admin");
    const carolDb = await join(s.token, "carol");
    const t2 = await createInvitation(s.db, { bizId: s.bizId, bizName: "x", roleId: "staff", createdBy: "alice" });
    await join(t2, "bob");
    await assertSucceeds(updateDoc(doc(carolDb, paths.member(s.bizId, "bob")), { status: "suspended" }));
    await assertFails(updateDoc(doc(carolDb, paths.member(s.bizId, "alice")), { status: "suspended" }));
  });

  it("suspended members lose access", async () => {
    const s = await invite("staff");
    const bob = await join(s.token, "bob");
    await updateDoc(doc(s.db, paths.member(s.bizId, "bob")), { status: "suspended" });
    await assertFails(getDocs(collection(bob, paths.clients(s.bizId))));
  });

  it("custom roles are read from the roles collection", async () => {
    const s = await invite("reception");
    await setDoc(doc(s.db, `${paths.roles(s.bizId)}/reception`), {
      name: "Recepció",
      permissions: { bookings: "edit", clients: "edit", invoices: "view" },
    });
    const bob = await join(s.token, "bob");
    await assertSucceeds(getDocs(collection(bob, paths.receipts(s.bizId))));
    await assertFails(getDocs(collection(bob, `businesses/${s.bizId}/auditLog`)));
  });
});

describe("managing the team", () => {
  it("joinBusiness adds the member and switches the joiner's current business in one batch", async () => {
    const s = await invite("staff");
    const bob = dbAs(env, "bob");
    const r = await readInvitation(bob, s.token);
    await joinBusiness(bob, s.token, r.invite!, { uid: "bob", displayName: "", email: "bob@example.com" });
    expect((await getDoc(doc(bob, paths.user("bob")))).data()?.lastBusinessId).toBe(s.bizId);
    expect((await getDoc(doc(bob, paths.member(s.bizId, "bob")))).data()?.displayName).toBe("bob");
  });

  it("the team manager sets work schedules; staff cannot change their own", async () => {
    const s = await invite("staff");
    const bob = await join(s.token, "bob");
    await assertSucceeds(updateMember(s.db, s.bizId, "bob", { schedule: DEFAULT_OPENING_HOURS }));
    await assertFails(updateMember(bob, s.bizId, "bob", { schedule: { ...DEFAULT_OPENING_HOURS, sun: [{ start: "06:00", end: "22:00" }] } }));
    await assertFails(updateMember(s.db, s.bizId, "bob", { schedule: "always" as never }));
    await assertSucceeds(updateMember(s.db, s.bizId, "alice", { schedule: DEFAULT_OPENING_HOURS }));
  });

  it("only the owner defines custom roles, and never a built-in id", async () => {
    const s = await invite("admin");
    const carol = await join(s.token, "carol");
    const role = { name: "Recepció", permissions: { ...BUILT_IN_ROLES.staff, bookings: "edit" as const } };
    const id = await saveRole(s.db, s.bizId, null, role);
    await assertFails(saveRole(carol, s.bizId, null, role));
    await assertFails(saveRole(s.db, s.bizId, "admin", role));
    await assertSucceeds(updateMember(s.db, s.bizId, "carol", { roleId: id }));
    await assertSucceeds(deleteRole(s.db, s.bizId, id));
  });

  it("owner makes a teammate bookable and can remove them again", async () => {
    const s = await invite("staff");
    await join(s.token, "bob");
    await assertSucceeds(setBookable(s.db, s.bizId, "bob", true));
    const settings = (await getDoc(doc(s.db, paths.bookingSettings(s.bizId)))).data() as BookingSettingsDoc;
    expect(settings.staffUids).toContain("bob");
    await assertSucceeds(removeMember(s.db, s.bizId, "bob", settings));
    const after = (await getDoc(doc(s.db, paths.bookingSettings(s.bizId)))).data() as BookingSettingsDoc;
    expect(after.staffUids).not.toContain("bob");
  });
});
