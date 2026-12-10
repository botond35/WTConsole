import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  acceptInvitation,
  completeAdoption,
  createInvitation,
  intakeDog,
  publishListing,
  readInvitation,
  saveShelterInfo,
  submitApplication,
  unpublishListing,
  updateApplication,
} from "@wt/data";
import { blankShelterInfo, paths, toListing, type AdoptionApplicationInput, type DogInput } from "@wt/shared";
import { dbAnon, dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

const dog: DogInput = {
  clientId: null,
  name: "Morzsi",
  breed: "keverék",
  breedType: "mixed",
  sex: "female",
  birthDate: "2024-03-01",
  weightKg: 12,
  color: "fekete-fehér",
  markings: "",
  microchip: "",
  chipDate: "",
  chipLocation: "",
  passportNo: "",
  neutered: true,
  neuteredDate: "",
  notes: "",
  status: "in_care",
};
const info = { ...blankShelterInfo("2026-11-01"), size: "medium" as const, description: "Barátságos, gyerekszerető kutyus." };

const application = (dogId: string, p: Partial<AdoptionApplicationInput> = {}): AdoptionApplicationInput => ({
  dogId,
  name: "Tóth Eszter",
  email: "eszter@example.com",
  phone: "+36 30 555 1234",
  city: "Szeged",
  home: "house_garden",
  otherPets: "",
  household: "2 felnőtt",
  experience: "Volt már kutyám.",
  message: "Nagyon megtetszett Morzsi!",
  consent: true,
  ...p,
});

async function joinAs(bizId: string, db: ReturnType<typeof dbAs>, bizName: string, roleId: string, uid: string) {
  const token = await createInvitation(db, { bizId, bizName, roleId, email: "", createdBy: "alice" });
  const mdb = dbAs(env, uid);
  const r = await readInvitation(mdb, token);
  await acceptInvitation(mdb, token, r.invite!, { uid, displayName: uid, email: `${uid}@example.com` });
  return mdb;
}

async function listed() {
  const biz = await makeBusiness(env, "alice", { type: "shelter" });
  const who = { bizId: biz.bizId, uid: "alice" };
  const { id } = await assertSucceeds(intakeDog(biz.db, who, dog, info));
  const listing = toListing({ id, ...dog }, info, { rabies: "ok", currency: "HUF", status: "available" });
  await assertSucceeds(publishListing(biz.db, who, listing));
  return { ...biz, who, dogId: id, listing };
}

describe("shelter dogs and listings", () => {
  it("intake → listed → back in care; the listing is public", async () => {
    const s = await listed();
    expect((await getDoc(doc(s.db, paths.dog(s.bizId, s.dogId)))).data()?.status).toBe("adoptable");
    await assertSucceeds(getDoc(doc(dbNoAuth(env), paths.adoption(s.bizId, s.dogId))));
    await assertSucceeds(getDocs(collection(dbNoAuth(env), paths.adoptions(s.bizId))));
    await assertSucceeds(saveShelterInfo(s.db, s.who, s.dogId, { ...info, kennel: "B4" }, { ...s.listing, status: "reserved" }));
    await assertSucceeds(unpublishListing(s.db, s.who, s.dogId));
    expect((await getDoc(doc(s.db, paths.dog(s.bizId, s.dogId)))).data()?.status).toBe("in_care");
  });

  it("refuses a listing for a dog that has an owner or is not marked adoptable", async () => {
    const s = await listed();
    await unpublishListing(s.db, s.who, s.dogId);
    // dog is in_care now: a bare listing write without the status change is refused
    await assertFails(setDoc(doc(s.db, paths.adoption(s.bizId, s.dogId)), { ...s.listing, updatedBy: "alice", updatedAt: serverTimestamp() }));
    await assertFails(publishListing(s.db, s.who, { ...s.listing, dogId: "someone-else" }));
  });

  it("refuses malformed care details and listings", async () => {
    const s = await listed();
    await assertFails(updateDoc(doc(s.db, paths.dog(s.bizId, s.dogId)), { shelter: { ...info, intakeType: "bought" }, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(s.db, paths.dog(s.bizId, s.dogId)), { shelter: { ...info, photos: Array(9).fill("https://x/y.jpg") }, updatedAt: serverTimestamp() }));
    await assertFails(publishListing(s.db, s.who, { ...s.listing, rabies: "great" as never }));
    await assertFails(publishListing(s.db, s.who, { ...s.listing, adoptionFee: -1 }));
  });

  it("staff (shelter: view) can look but not change; other businesses can't touch it", async () => {
    const s = await listed();
    const bob = await joinAs(s.bizId, s.db, s.input.name, "staff", "bob");
    await assertSucceeds(getDoc(doc(bob, paths.dog(s.bizId, s.dogId))));
    await assertFails(unpublishListing(bob, { bizId: s.bizId, uid: "bob" }, s.dogId));
    await assertFails(intakeDog(bob, { bizId: s.bizId, uid: "bob" }, dog, info));
    const eve = await makeBusiness(env, "eve");
    await assertFails(publishListing(eve.db, { bizId: s.bizId, uid: "eve" }, s.listing));
    await assertFails(getDoc(doc(eve.db, paths.dog(s.bizId, s.dogId))));
  });
});

describe("adoption applications", () => {
  it("a visitor applies for a listed dog; they can't read applications back", async () => {
    const s = await listed();
    const visitor = dbAnon(env, "visitor1");
    await assertSucceeds(submitApplication(visitor, s.bizId, "visitor1", application(s.dogId), "Morzsi", "hu"));
    await assertFails(getDocs(collection(visitor, paths.adoptionApplications(s.bizId))));
    await assertSucceeds(getDocs(collection(s.db, paths.adoptionApplications(s.bizId))));
  });

  it("refuses applications for unlisted dogs, without consent, or pretending to be decided", async () => {
    const s = await listed();
    const v = dbAnon(env, "v2");
    await assertFails(submitApplication(v, s.bizId, "v2", application("nope"), "Morzsi", "hu"));
    await assertFails(submitApplication(v, s.bizId, "v2", application(s.dogId), "Bodri", "hu")); // wrong dog name
    await assertFails(submitApplication(v, s.bizId, "v2", { ...application(s.dogId), consent: false as never }, "Morzsi", "hu"));
    await assertFails(submitApplication(v, s.bizId, "someone-else", application(s.dogId), "Morzsi", "hu"));
    await assertFails(submitApplication(dbNoAuth(env), s.bizId, "x", application(s.dogId), "Morzsi", "hu"));
    await assertFails(
      setDoc(doc(collection(v, paths.adoptionApplications(s.bizId))), {
        ...application(s.dogId),
        dogName: "Morzsi",
        locale: "hu",
        status: "approved",
        internalNotes: "",
        clientId: null,
        createdBy: "v2",
        createdAt: serverTimestamp(),
        decidedBy: null,
        decidedAt: null,
        updatedAt: serverTimestamp(),
      }),
    );
    await unpublishListing(s.db, s.who, s.dogId);
    await assertFails(submitApplication(v, s.bizId, "v2", application(s.dogId), "Morzsi", "hu"));
  });

  it("the shelter moves an application along and completes the adoption", async () => {
    const s = await listed();
    const id = await submitApplication(dbAnon(env, "v3"), s.bizId, "v3", application(s.dogId), "Morzsi", "hu");
    await assertSucceeds(updateApplication(s.db, s.who, id, { status: "meeting", internalNotes: "Szombat 10:00" }));
    const app = (await getDoc(doc(s.db, paths.adoptionApplication(s.bizId, id)))).data()!;
    const { clientId } = await assertSucceeds(
      completeAdoption(s.db, s.who, {
        application: { id, name: app.name, email: app.email, phone: app.phone, city: app.city, dogName: app.dogName },
        dog: { id: s.dogId, clientId: null },
        clientId: null,
        date: "2026-12-10",
        note: "Örökbefogadás",
      }),
    );
    const d = (await getDoc(doc(s.db, paths.dog(s.bizId, s.dogId)))).data()!;
    expect(d).toMatchObject({ status: "adopted", clientId });
    expect((await getDoc(doc(s.db, paths.adoption(s.bizId, s.dogId)))).exists()).toBe(false);
    expect((await getDoc(doc(s.db, paths.adoptionApplication(s.bizId, id)))).data()).toMatchObject({ status: "approved", clientId });
    // the adopter's client record exists and the change is logged
    expect((await getDoc(doc(s.db, paths.client(s.bizId, clientId)))).data()).toMatchObject({ name: "Tóth Eszter", source: "adoption" });
    expect(d.ownerChangeId).toBeTruthy();
  });

  it("only shelter editors update applications, and only the workflow fields", async () => {
    const s = await listed();
    const id = await submitApplication(dbAnon(env, "v4"), s.bizId, "v4", application(s.dogId), "Morzsi", "hu");
    await assertFails(updateDoc(doc(s.db, paths.adoptionApplication(s.bizId, id)), { email: "x@example.com", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(s.db, paths.adoptionApplication(s.bizId, id)), { status: "hired", updatedAt: serverTimestamp() }));
    const bob = await joinAs(s.bizId, s.db, s.input.name, "staff", "bob");
    await assertFails(updateApplication(bob, { bizId: s.bizId, uid: "bob" }, id, { status: "rejected", internalNotes: "" }));
  });
});
