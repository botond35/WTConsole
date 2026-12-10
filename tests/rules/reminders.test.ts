import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { addDoc, collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { acceptInvitation, createInvitation, readInvitation, saveReminderSettings, setClientReminders } from "@wt/data";
import { DEFAULT_REMINDER_SETTINGS, paths, type ReminderSettings } from "@wt/shared";
import { dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

const S: ReminderSettings = { ...DEFAULT_REMINDER_SETTINGS, enabled: true };

async function joinAs(bizId: string, db: ReturnType<typeof dbAs>, bizName: string, roleId: string, uid: string) {
  const token = await createInvitation(db, { bizId, bizName, roleId, email: "", createdBy: "alice" });
  const mdb = dbAs(env, uid);
  const r = await readInvitation(mdb, token);
  await acceptInvitation(mdb, token, r.invite!, { uid, displayName: uid, email: `${uid}@example.com` });
  return mdb;
}

describe("reminder settings", () => {
  it("vaccination editors save them; malformed settings are refused", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    await assertSucceeds(saveReminderSettings(db, bizId, "alice", S));
    await assertSucceeds(saveReminderSettings(db, bizId, "alice", { ...S, offsets: [30, 7, 1], replyTo: "rendelo@example.com", note: "Várjuk!" }));
    const raw = (p: Record<string, unknown>) => setDoc(doc(db, paths.reminderSettings(bizId)), { ...S, updatedBy: "alice", updatedAt: serverTimestamp(), ...p });
    await assertFails(raw({ offsets: [] }));
    await assertFails(raw({ offsets: [30, 14, 7, 3] }));
    await assertFails(raw({ offsets: [10] }));
    await assertFails(raw({ replyTo: "not-an-email" }));
    await assertFails(raw({ note: "x".repeat(301) }));
    await assertFails(raw({ enabled: "yes" }));
    await assertFails(raw({ updatedBy: "mallory" }));
    await assertFails(raw({ sendTo: "everyone@example.com" }));
  });

  it("staff without vaccination rights, other businesses and visitors can't read or change them", async () => {
    const { bizId, db, input } = await makeBusiness(env, "alice");
    await saveReminderSettings(db, bizId, "alice", S);
    const bob = await joinAs(bizId, db, input.name, "staff", "bob");
    await assertFails(getDoc(doc(bob, paths.reminderSettings(bizId))));
    await assertFails(saveReminderSettings(bob, bizId, "bob", S));
    const eve = await makeBusiness(env, "eve");
    await assertFails(getDoc(doc(eve.db, paths.reminderSettings(bizId))));
    await assertFails(getDoc(doc(dbNoAuth(env), paths.reminderSettings(bizId))));
  });
});

describe("reminder log", () => {
  it("is readable by vaccination viewers and written by nobody in the browser", async () => {
    const { bizId, db, input } = await makeBusiness(env, "alice");
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), paths.reminderLogEntry(bizId, "k1")), { status: "sent", to: "anna@example.com" });
    });
    await assertSucceeds(getDocs(collection(db, paths.reminderLog(bizId))));
    await assertFails(setDoc(doc(db, paths.reminderLogEntry(bizId, "k2")), { status: "sent" }));
    await assertFails(setDoc(doc(db, paths.reminderLogEntry(bizId, "k1")), { status: "failed" }));
    const bob = await joinAs(bizId, db, input.name, "staff", "bob");
    await assertFails(getDocs(collection(bob, paths.reminderLog(bizId))));
  });
});

describe("client unsubscribe flag", () => {
  it("client editors switch it; it must be a boolean", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const c = await addDoc(collection(db, paths.clients(bizId)), { name: "Kiss Anna", email: "anna@example.com" });
    await assertSucceeds(setClientReminders(db, bizId, c.id, true));
    await assertSucceeds(setClientReminders(db, bizId, c.id, false));
    await assertFails(setDoc(doc(db, paths.client(bizId, c.id)), { name: "Kiss Anna", remindersOff: "yes" }));
  });
});
