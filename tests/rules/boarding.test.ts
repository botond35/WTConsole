import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { acceptInvitation, createInvitation, deleteStay, readInvitation, saveBoardingSettings, saveStay, setStayStatus } from "@wt/data";
import { blankStay, paths, type StayInput } from "@wt/shared";
import { dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

const stay = (p: Partial<StayInput> = {}): StayInput => ({ ...blankStay("2026-12-20", 8000), dogName: "Bodri", ownerName: "Kiss Anna", checkOut: "2026-12-27", ...p });

async function joinAs(bizId: string, db: ReturnType<typeof dbAs>, roleId: string, uid: string) {
  const token = await createInvitation(db, { bizId, bizName: "Panzió", roleId, email: "", createdBy: "alice" });
  const mdb = dbAs(env, uid);
  const r = await readInvitation(mdb, token);
  await acceptInvitation(mdb, token, r.invite!, { uid, displayName: uid, email: `${uid}@example.com` });
  return mdb;
}

describe("kennel stays", () => {
  it("the owner books, checks in and out, and deletes a stay", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const who = { bizId, uid: "alice" };
    const id = await assertSucceeds(saveStay(db, who, null, stay(), "HUF"));
    await assertSucceeds(saveStay(db, who, id, stay({ run: "A3", feeding: "2× napi 150 g" }), "HUF"));
    await assertSucceeds(setStayStatus(db, who, id, "checked_in"));
    await assertSucceeds(setStayStatus(db, who, id, "checked_out"));
    const s = (await getDoc(doc(db, paths.stay(bizId, id)))).data()!;
    expect(s.status).toBe("checked_out");
    expect(s.checkedInAt).not.toBeNull();
    expect(s.createdBy).toBe("alice");
    await assertSucceeds(deleteStay(db, who, id));
  });

  it("refuses malformed stays and forged fields", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const who = { bizId, uid: "alice" };
    await assertFails(saveStay(db, who, null, stay({ checkOut: "2026-12-20" }), "HUF")); // zero nights
    await assertFails(saveStay(db, who, null, stay({ dogName: "" }), "HUF"));
    await assertFails(saveStay(db, who, null, stay({ nightlyRate: -1 }), "HUF"));
    const raw = (p: Record<string, unknown>) =>
      setDoc(doc(db, paths.stay(bizId, "x")), {
        ...stay(), status: "reserved", currency: "HUF", checkedInAt: null, checkedOutAt: null,
        createdBy: "alice", createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...p,
      });
    await assertFails(raw({ status: "checked_in" })); // new stays start reserved
    await assertFails(raw({ createdBy: "bob" }));
    await assertFails(raw({ paid: true }));
    await assertSucceeds(raw({}));
    await assertFails(updateDoc(doc(db, paths.stay(bizId, "x")), { createdBy: "bob", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, paths.stay(bizId, "x")), { status: "lost", updatedAt: serverTimestamp() }));
  });

  it("staff check dogs in but can't delete stays or change capacity; outsiders see nothing", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const id = await saveStay(db, { bizId, uid: "alice" }, null, stay(), "HUF");
    const staff = await joinAs(bizId, db, "staff", "sam");
    await assertSucceeds(getDoc(doc(staff, paths.stay(bizId, id))));
    await assertSucceeds(setStayStatus(staff, { bizId, uid: "sam" }, id, "checked_in"));
    await assertFails(deleteStay(staff, { bizId, uid: "sam" }, id));
    await assertFails(saveBoardingSettings(staff, { bizId, uid: "sam" }, { capacity: 50, defaultRate: 0 }));
    await assertSucceeds(saveBoardingSettings(db, { bizId, uid: "alice" }, { capacity: 12, defaultRate: 9000 }));
    await assertSucceeds(getDoc(doc(staff, paths.boardingSettings(bizId))));
    await assertFails(getDoc(doc(dbAs(env, "mallory"), paths.stay(bizId, id))));
    await assertFails(getDoc(doc(dbNoAuth(env), paths.stay(bizId, id))));
  });
});
