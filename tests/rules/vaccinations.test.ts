import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { addDoc, collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  acceptInvitation,
  changeOwner,
  createInvitation,
  deleteDog,
  deleteVaccination,
  readInvitation,
  revokeVaccinationShare,
  saveBook,
  saveDog,
  saveTreatment,
  saveVaccination,
  setShareOwner,
  setVaccinationShareExpiry,
  shareDog,
  shareVaccinationBook,
  type BookCtx,
} from "@wt/data";
import { paths, type DogInput, type TreatmentInput, type VaccinationInput } from "@wt/shared";
import { dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

const CHIP = "348098100123456";

const entry = (dogId: string, p: Partial<VaccinationInput> = {}): VaccinationInput => ({
  dogId,
  vaccine: "rabies",
  product: "Nobivac Rabies",
  manufacturer: "MSD",
  batchNumber: "A123",
  productExpiry: "2027-01-01",
  date: "2026-01-10",
  validUntil: "2027-01-10",
  hologramNo: "HU1234567",
  vetName: "Dr. Kovács",
  vetLicense: "1234",
  notes: "",
  ...p,
});

const treatment = (dogId: string, p: Partial<TreatmentInput> = {}): TreatmentInput => ({
  dogId,
  type: "deworming",
  date: "2026-01-01",
  product: "Milbemax",
  dosage: "1 tbl",
  nextDue: "2026-04-01",
  vetName: "",
  notes: "",
  ...p,
});

const dogInput = (clientId: string | null, p: Partial<DogInput> = {}): DogInput => ({
  clientId,
  name: "Bodri",
  breed: "Puli",
  breedType: "pedigree",
  sex: "male",
  birthDate: "2022-04-01",
  weightKg: 12,
  color: "fekete",
  markings: "",
  microchip: CHIP,
  chipDate: "2022-06-01",
  chipLocation: "bal nyakoldal",
  passportNo: "",
  neutered: true,
  neuteredDate: "2023-01-10",
  notes: "",
  status: "active",
  ...p,
});

async function setup() {
  const biz = await makeBusiness(env, "alice");
  const clientRef = await addDoc(collection(biz.db, paths.clients(biz.bizId)), { name: "Nagy Éva", email: "eva@example.com", phone: "+36301234567", address: "Budapest", notes: "" });
  const who = { bizId: biz.bizId, uid: "alice" };
  const { id } = await saveDog(biz.db, who, null, dogInput(clientRef.id), null);
  const dog = { id, ...shareDog(dogInput(clientRef.id)), book: null, vaxShareToken: null as string | null };
  const ctx = (uid = "alice", p: Partial<BookCtx> = {}): BookCtx => ({ bizId: biz.bizId, uid, businessName: biz.input.name, dog, vaccinations: [], treatments: [], ...p });
  return { ...biz, who, clientId: clientRef.id, dog, ctx };
}

async function joinAs(bizId: string, db: Parameters<typeof createInvitation>[0], bizName: string, roleId: string, uid: string) {
  const token = await createInvitation(db, { bizId, bizName, roleId, email: "", createdBy: "alice" });
  const mdb = dbAs(env, uid);
  const r = await readInvitation(mdb, token);
  await acceptInvitation(mdb, token, r.invite!, { uid, displayName: uid, email: `${uid}@example.com` });
  return mdb;
}

describe("dogs", () => {
  it("refuses a malformed chip, breed type or book", async () => {
    const s = await setup();
    const ref = doc(s.db, paths.dog(s.bizId, s.dog.id));
    await assertFails(updateDoc(ref, { microchip: "12345" }));
    await assertFails(updateDoc(ref, { breedType: "mutt" }));
    await assertFails(updateDoc(ref, { book: { serial: "x" } }));
  });

  it("dogs created from a booking (only the basics) still save", async () => {
    const s = await setup();
    await assertSucceeds(
      addDoc(collection(s.db, paths.dogs(s.bizId)), {
        clientId: null, name: "Morzsi", breed: "", sex: "unknown", birthDate: "", weightKg: null, microchip: "", neutered: false,
        notes: "", status: "active", photoUrl: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }),
    );
  });

  it("the owner (clientId) only changes with a logged owner change", async () => {
    const s = await setup();
    const other = await addDoc(collection(s.db, paths.clients(s.bizId)), { name: "Kiss Péter" });
    await assertFails(updateDoc(doc(s.db, paths.dog(s.bizId, s.dog.id)), { clientId: other.id }));
    await changeOwner(s.db, s.who, { id: s.dog.id, clientId: s.clientId }, { toClientId: other.id, date: "2026-02-01", note: "eladás" });
    const log = await getDocs(collection(s.db, paths.ownerChanges(s.bizId)));
    expect(log.docs.map((d) => d.data())).toMatchObject([{ fromClientId: s.clientId, toClientId: other.id, date: "2026-02-01" }]);
    // the log is append-only
    await assertFails(updateDoc(log.docs[0]!.ref, { note: "x" }));
  });
});

describe("public chip lookup", () => {
  it("a chipped dog is listed with name, species and breed only; anyone can look it up", async () => {
    const s = await setup();
    const reg = (await getDoc(doc(dbNoAuth(env), paths.chipRegistry(CHIP)))).data()!;
    expect(reg).toMatchObject({ name: "Bodri", species: "dog", breed: "Puli" });
    expect(Object.keys(reg).sort()).toEqual(["bizId", "breed", "dogId", "name", "registeredAt", "species"]);
    // nobody can list the registry
    await assertFails(getDocs(collection(dbNoAuth(env), "chipRegistry")));
    // a changed chip moves the entry
    const NEW = "348098100654321";
    await saveDog(s.db, s.who, s.dog.id, dogInput(s.clientId, { microchip: NEW }), { microchip: CHIP, clientId: s.clientId });
    expect((await getDoc(doc(dbNoAuth(env), paths.chipRegistry(CHIP)))).exists()).toBe(false);
    expect((await getDoc(doc(dbNoAuth(env), paths.chipRegistry(NEW)))).exists()).toBe(true);
    // deleting the dog removes it
    await deleteDog(s.db, s.who, s.dog.id, NEW);
    expect((await getDoc(doc(dbNoAuth(env), paths.chipRegistry(NEW)))).exists()).toBe(false);
  });

  it("another business cannot take over or fake an entry", async () => {
    const s = await setup();
    const eve = await makeBusiness(env, "eve");
    // eve's own dog with the same chip saves, but the registry entry stays alice's
    const r = await saveDog(eve.db, { bizId: eve.bizId, uid: "eve" }, null, dogInput(null), null);
    expect(r.chipTaken).toBe(true);
    expect((await getDoc(doc(dbNoAuth(env), paths.chipRegistry(CHIP)))).data()!.bizId).toBe(s.bizId);
    await assertFails(updateDoc(doc(eve.db, paths.chipRegistry(CHIP)), { name: "Fake" }));
    await assertFails(setDoc(doc(eve.db, paths.chipRegistry("348000000000001")), { bizId: eve.bizId, dogId: r.id, name: "Bodri", species: "dog", breed: "Puli", registeredAt: serverTimestamp() }));
  });
});

describe("health book entries", () => {
  it("the owner adds and edits vaccinations and treatments; every write is audited", async () => {
    const s = await setup();
    const id = await saveVaccination(s.db, s.ctx(), null, entry(s.dog.id));
    expect((await getDoc(doc(s.db, paths.vaccination(s.bizId, id)))).data()!.createdBy).toBe("alice");
    await saveVaccination(s.db, s.ctx("alice", { vaccinations: [{ ...entry(s.dog.id), id }] }), id, entry(s.dog.id, { batchNumber: "B999" }));
    await deleteVaccination(s.db, s.ctx("alice", { vaccinations: [{ ...entry(s.dog.id, { batchNumber: "B999" }), id }] }), id);
    await saveTreatment(s.db, s.ctx(), null, treatment(s.dog.id));
    const log = await getDocs(collection(s.db, paths.auditLog(s.bizId)));
    expect(log.docs.map((d) => d.data().action).sort()).toEqual(["treatment.create", "vaccination.create", "vaccination.delete", "vaccination.update"]);
  });

  it("a write without its audit entry is refused", async () => {
    const s = await setup();
    await assertFails(
      setDoc(doc(s.db, paths.vaccination(s.bizId, "x1")), {
        ...entry(s.dog.id), auditId: "nope", createdBy: "alice", createdAt: serverTimestamp(), updatedBy: "alice", updatedAt: serverTimestamp(),
      }),
    );
  });

  it("refuses bad shapes", async () => {
    const s = await setup();
    await assertFails(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id, { vaccine: "flu" as never })));
    await assertFails(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id, { validUntil: "2025-01-01" })));
    await assertFails(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id, { hologramNo: "" })));
    await assertFails(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id, { productExpiry: "2025-01-01" })));
    await assertFails(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id, { vetLicense: "" })));
    await assertFails(saveVaccination(s.db, s.ctx(), null, entry("no-such-dog")));
    await assertFails(saveTreatment(s.db, s.ctx(), null, treatment(s.dog.id, { type: "allergy", nextDue: "2026-05-01" })));
    // a non-rabies vaccine may go without hologram
    await assertSucceeds(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id, { vaccine: "combined", hologramNo: "" })));
  });

  it("the book document (okirat) is validated", async () => {
    const s = await setup();
    const book = { serial: "A1234567", issuedAt: "2022-06-01", issuerName: "Dr. Kovács", issuerLicense: "1234", clinicName: "Bodri Rendelő", status: "transcribed" as const };
    await assertSucceeds(saveBook(s.db, s.ctx(), book));
    await assertFails(saveBook(s.db, s.ctx(), { ...book, serial: "nope" }));
  });

  it("staff (vaccinations: none) can neither read nor write; admins can", async () => {
    const s = await setup();
    await saveVaccination(s.db, s.ctx(), null, entry(s.dog.id));
    const bob = await joinAs(s.bizId, s.db, s.input.name, "staff", "bob");
    await assertFails(getDocs(query(collection(bob, paths.vaccinations(s.bizId)), where("dogId", "==", s.dog.id))));
    await assertFails(getDocs(query(collection(bob, paths.treatments(s.bizId)), where("dogId", "==", s.dog.id))));
    await assertFails(saveVaccination(bob, s.ctx("bob"), null, entry(s.dog.id)));
    const carol = await joinAs(s.bizId, s.db, s.input.name, "admin", "carol");
    await assertSucceeds(saveVaccination(carol, s.ctx("carol"), null, entry(s.dog.id)));
  });

  it("other businesses and visitors cannot read records", async () => {
    const s = await setup();
    await saveVaccination(s.db, s.ctx(), null, entry(s.dog.id));
    await makeBusiness(env, "eve");
    await assertFails(getDocs(collection(dbAs(env, "eve"), paths.vaccinations(s.bizId))));
    await assertFails(getDocs(collection(dbNoAuth(env), paths.treatments(s.bizId))));
  });
});

describe("owner's share link", () => {
  it("anyone with the link reads the book; it follows edits; owner details only when chosen; revoking hides it", async () => {
    const s = await setup();
    const token = await shareVaccinationBook(s.db, s.ctx());
    s.dog.vaxShareToken = token;
    const vaxId = await saveVaccination(s.db, s.ctx(), null, entry(s.dog.id));
    await saveTreatment(s.db, s.ctx("alice", { vaccinations: [{ ...entry(s.dog.id), id: vaxId }] }), null, treatment(s.dog.id));

    const visitor = dbNoAuth(env);
    const shared = (await getDoc(doc(visitor, paths.vaccinationShare(token)))).data()!;
    expect(shared.dog.name).toBe("Bodri");
    expect(shared.vaccinations).toHaveLength(1);
    expect(shared.treatments).toHaveLength(1);
    expect(shared.owner).toBeNull();
    expect(JSON.stringify(shared)).not.toContain("eva@");

    await setShareOwner(s.db, token, { name: "Nagy Éva", address: "Budapest", phone: "+36301234567", email: "eva@example.com" });
    expect((await getDoc(doc(visitor, paths.vaccinationShare(token)))).data()!.owner.name).toBe("Nagy Éva");

    await revokeVaccinationShare(s.db, s.bizId, s.dog.id, token);
    await assertFails(getDoc(doc(visitor, paths.vaccinationShare(token))));
    await assertFails(updateDoc(doc(s.db, paths.vaccinationShare(token)), { revoked: false, updatedAt: serverTimestamp() }));
  });

  it("an owner change switches the old owner's link off", async () => {
    const s = await setup();
    const token = await shareVaccinationBook(s.db, s.ctx());
    const other = await addDoc(collection(s.db, paths.clients(s.bizId)), { name: "Kiss Péter" });
    await changeOwner(s.db, s.who, { id: s.dog.id, clientId: s.clientId, vaxShareToken: token }, { toClientId: other.id, date: "2026-02-01", note: "" });
    await assertFails(getDoc(doc(dbNoAuth(env), paths.vaccinationShare(token))));
  });

  it("only editors of the business create links, and only for their own dog", async () => {
    const s = await setup();
    const bob = await joinAs(s.bizId, s.db, s.input.name, "staff", "bob");
    await assertFails(shareVaccinationBook(bob, s.ctx("bob")));
    await makeBusiness(env, "eve");
    const eve = dbAs(env, "eve");
    await assertFails(shareVaccinationBook(eve, s.ctx("eve")));
  });

  it("an expiring link works until its date, then only for the business", async () => {
    const s = await setup();
    const inAWeek = new Date(Date.now() + 7 * 864e5);
    const token = await shareVaccinationBook(s.db, s.ctx(), inAWeek);
    s.dog.vaxShareToken = token;
    const visitor = dbNoAuth(env);
    await assertSucceeds(getDoc(doc(visitor, paths.vaccinationShare(token))));
    await assertFails(setVaccinationShareExpiry(s.db, token, new Date(Date.now() - 864e5)));
    await env.withSecurityRulesDisabled(async (c) => {
      await updateDoc(doc(c.firestore(), paths.vaccinationShare(token)), { expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    });
    await assertFails(getDoc(doc(visitor, paths.vaccinationShare(token))));
    await assertSucceeds(getDoc(doc(s.db, paths.vaccinationShare(token))));
    await assertSucceeds(saveVaccination(s.db, s.ctx(), null, entry(s.dog.id)));
    await setVaccinationShareExpiry(s.db, token, null);
    expect((await getDoc(doc(visitor, paths.vaccinationShare(token)))).data()!.expiresAt).toBeNull();
  });
});
