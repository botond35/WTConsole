import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { acceptInvitation, createInvitation, deleteGrooming, readInvitation, saveGrooming } from "@wt/data";
import { nextGroomingCard, paths } from "@wt/shared";
import { dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

async function withDog() {
  const b = await makeBusiness(env, "alice");
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), paths.dog(b.bizId, "d1")), { name: "Pamacs", clientId: null, status: "active" });
  });
  return b;
}
const card = (p = {}) => ({ ...nextGroomingCard({ id: "d1", name: "Pamacs", clientId: null }, "2026-12-10"), ...p });

async function joinAs(bizId: string, db: ReturnType<typeof dbAs>, roleId: string, uid: string) {
  const token = await createInvitation(db, { bizId, bizName: "Szalon", roleId, email: "", createdBy: "alice" });
  const mdb = dbAs(env, uid);
  const r = await readInvitation(mdb, token);
  await acceptInvitation(mdb, token, r.invite!, { uid, displayName: uid, email: `${uid}@example.com` });
  return mdb;
}

describe("grooming cards", () => {
  it("the owner writes, edits and deletes cards", async () => {
    const { bizId, db } = await withDog();
    const who = { bizId, uid: "alice" };
    const id = await assertSucceeds(saveGrooming(db, who, null, card({ tools: "#7F", after: ["https://firebasestorage.googleapis.com/x.jpg"] })));
    await assertSucceeds(saveGrooming(db, who, id, card({ coat: "matted", notes: "csomós a hasa" })));
    expect((await getDoc(doc(db, paths.groomingRecord(bizId, id)))).data()?.groomerUid).toBe("alice");
    await assertSucceeds(deleteGrooming(db, who, id));
  });

  it("refuses cards for unknown dogs, bad values or forged authors", async () => {
    const { bizId, db } = await withDog();
    const who = { bizId, uid: "alice" };
    await assertFails(saveGrooming(db, who, null, card({ dogId: "nope" })));
    await assertFails(saveGrooming(db, who, null, card({ coat: "fluffy" as never })));
    await assertFails(saveGrooming(db, who, null, card({ before: Array(5).fill("https://x.hu/a.jpg") })));
    await assertFails(
      setDoc(doc(db, paths.groomingRecord(bizId, "x")), { ...card(), groomerUid: "bob", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }),
    );
    const id = await saveGrooming(db, who, null, card());
    await assertFails(saveGrooming(db, who, id, card({ dogId: "d2" })));
  });

  it("members with dog rights read; outsiders can't", async () => {
    const { bizId, db } = await withDog();
    const id = await saveGrooming(db, { bizId, uid: "alice" }, null, card());
    const admin = await joinAs(bizId, db, "admin", "ada");
    await assertSucceeds(getDoc(doc(admin, paths.groomingRecord(bizId, id))));
    await assertSucceeds(saveGrooming(admin, { bizId, uid: "ada" }, null, card()));
    await assertFails(getDoc(doc(dbAs(env, "mallory"), paths.groomingRecord(bizId, id))));
    await assertFails(getDoc(doc(dbNoAuth(env), paths.groomingRecord(bizId, id))));
  });

  it("staff write their own cards, but can't touch others' or delete them", async () => {
    const { bizId, db } = await withDog();
    const ownersCard = await saveGrooming(db, { bizId, uid: "alice" }, null, card());
    const staff = await joinAs(bizId, db, "staff", "sam");
    const sams = await assertSucceeds(saveGrooming(staff, { bizId, uid: "sam" }, null, card({ notes: "nyugodt volt" })));
    await assertSucceeds(saveGrooming(staff, { bizId, uid: "sam" }, sams, card({ notes: "javítva" })));
    await assertSucceeds(deleteGrooming(staff, { bizId, uid: "sam" }, sams));
    await assertFails(saveGrooming(staff, { bizId, uid: "sam" }, ownersCard, card({ notes: "átírva" })));
    await assertFails(deleteGrooming(staff, { bizId, uid: "sam" }, ownersCard));
  });
});
