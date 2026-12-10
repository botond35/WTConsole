import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, collection, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { acceptInvitation, createInvitation, deleteMedicine, readInvitation, saveMedicine, setBuiltinHidden } from "@wt/data";
import { paths, type MedicineInput } from "@wt/shared";
import { dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

const product = (p: Partial<MedicineInput> = {}): MedicineInput => ({
  name: "Bravecto 20-40 kg",
  manufacturer: "MSD Animal Health",
  kind: "treatment",
  vaccine: "",
  treatments: ["ectoparasite"],
  form: "chewable",
  ingredients: "fluralaner",
  intervalMonths: 3,
  notes: "",
  ...p,
});

async function joinAs(bizId: string, db: ReturnType<typeof dbAs>, bizName: string, roleId: string, uid: string) {
  const token = await createInvitation(db, { bizId, bizName, roleId, email: "", createdBy: "alice" });
  const mdb = dbAs(env, uid);
  const r = await readInvitation(mdb, token);
  await acceptInvitation(mdb, token, r.invite!, { uid, displayName: uid, email: `${uid}@example.com` });
  return mdb;
}

describe("product library", () => {
  it("the owner adds, edits and deletes own products", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const id = await assertSucceeds(saveMedicine(db, bizId, "alice", null, product()));
    await assertSucceeds(saveMedicine(db, bizId, "alice", id, product({ name: "Bravecto 40-56 kg" })));
    expect((await getDoc(doc(db, paths.medicine(bizId, id)))).data()?.name).toBe("Bravecto 40-56 kg");
    await assertSucceeds(saveMedicine(db, bizId, "alice", null, product({ kind: "vaccine", vaccine: "rabies", treatments: [], intervalMonths: 0, form: "injection" })));
    await assertSucceeds(deleteMedicine(db, bizId, id));
  });

  it("refuses inconsistent or malformed products", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const raw = (p: Record<string, unknown>) =>
      setDoc(doc(collection(db, paths.medicines(bizId))), {
        ...product(),
        createdBy: "alice",
        createdAt: serverTimestamp(),
        updatedBy: "alice",
        updatedAt: serverTimestamp(),
        ...p,
      });
    await assertSucceeds(raw({}));
    await assertFails(raw({ name: "" }));
    await assertFails(raw({ form: "pill" }));
    await assertFails(raw({ treatments: [] })); // a treatment needs a use
    await assertFails(raw({ treatments: ["surgery"] }));
    await assertFails(raw({ vaccine: "rabies" })); // treatment with a vaccine row
    await assertFails(raw({ kind: "vaccine", vaccine: "rabies" })); // vaccine with treatments
    await assertFails(raw({ kind: "vaccine", vaccine: "flu", treatments: [], intervalMonths: 0 }));
    await assertFails(raw({ intervalMonths: 37 }));
    await assertFails(raw({ intervalMonths: 1.5 }));
    await assertFails(raw({ createdBy: "mallory" }));
    await assertFails(raw({ price: 1000 }));
  });

  it("an update cannot rewrite who created the product", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    const id = await saveMedicine(db, bizId, "alice", null, product());
    await assertFails(updateDoc(doc(db, paths.medicine(bizId, id)), { createdBy: "bob", updatedBy: "alice", updatedAt: serverTimestamp() }));
  });

  it("staff (vaccinations: none) can neither read nor write; admins can", async () => {
    const { bizId, db, input } = await makeBusiness(env, "alice");
    const id = await saveMedicine(db, bizId, "alice", null, product());
    const bob = await joinAs(bizId, db, input.name, "staff", "bob");
    await assertFails(getDocs(collection(bob, paths.medicines(bizId))));
    await assertFails(saveMedicine(bob, bizId, "bob", null, product()));
    await assertFails(setBuiltinHidden(bob, bizId, "rabisin", true));
    const carol = await joinAs(bizId, db, input.name, "admin", "carol");
    await assertSucceeds(getDocs(collection(carol, paths.medicines(bizId))));
    await assertSucceeds(saveMedicine(carol, bizId, "carol", id, product({ notes: "raktáron" })));
  });

  it("other businesses and visitors see nothing", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    await saveMedicine(db, bizId, "alice", null, product());
    const other = await makeBusiness(env, "eve");
    await assertFails(getDocs(collection(other.db, paths.medicines(bizId))));
    await assertFails(saveMedicine(other.db, bizId, "eve", null, product()));
    await assertFails(getDocs(collection(dbNoAuth(env), paths.medicines(bizId))));
  });

  it("hides and shows built-in products", async () => {
    const { bizId, db } = await makeBusiness(env, "alice");
    await assertSucceeds(setBuiltinHidden(db, bizId, "rabisin", true));
    await assertSucceeds(setBuiltinHidden(db, bizId, "seresto-nyakorv", true));
    await assertSucceeds(setBuiltinHidden(db, bizId, "rabisin", false));
    expect((await getDoc(doc(db, paths.medicineConfig(bizId)))).data()?.hiddenBuiltins).toEqual(["seresto-nyakorv"]);
    await assertFails(setDoc(doc(db, paths.medicineConfig(bizId)), { hiddenBuiltins: "rabisin", updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, paths.medicineConfig(bizId)), { hiddenBuiltins: [], other: 1, updatedAt: serverTimestamp() }));
  });
});
