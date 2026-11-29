import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { addDoc, collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { paths } from "@wt/shared";
import { dbAnon, dbAs, dbNoAuth, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

describe("onboarding", () => {
  it("creates business, owner membership, settings, services and page in one batch", async () => {
    const { bizId, input, db } = await makeBusiness(env, "alice");
    expect((await getDoc(doc(db, paths.business(bizId)))).data()?.slug).toBe(input.slug);
    expect((await getDoc(doc(db, paths.member(bizId, "alice")))).data()?.roleId).toBe("owner");
  });

  it("rejects a business without an owner membership in the same batch", async () => {
    const db = dbAs(env, "mallory");
    await assertFails(
      setDoc(doc(db, "businesses/fake"), {
        name: "Fake", type: "walker", ownerUid: "mallory", mode: "solo", slug: null,
        contact: {}, settings: {}, modules: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      }),
    );
  });

  it("cannot make yourself owner of someone else's business", async () => {
    const { bizId } = await makeBusiness(env, "alice");
    const db = dbAs(env, "mallory");
    await assertFails(
      setDoc(doc(db, paths.member(bizId, "mallory")), {
        displayName: "M", email: "m@x.hu", roleId: "owner", status: "active", color: "#000000", joinedAt: serverTimestamp(), inviteToken: null,
      }),
    );
  });

  it("cannot create a business owned by somebody else", async () => {
    const db = dbAs(env, "mallory");
    const batch = writeBatch(db);
    batch.set(doc(db, "businesses/x"), {
      name: "X", type: "walker", ownerUid: "alice", mode: "solo", slug: null,
      contact: {}, settings: {}, modules: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, paths.member("x", "mallory")), {
      displayName: "M", email: "m@x.hu", roleId: "owner", status: "active", color: "#000000", joinedAt: serverTimestamp(), inviteToken: null,
    });
    await assertFails(batch.commit());
  });
});

describe("tenant isolation", () => {
  it("another business owner cannot read or write my data", async () => {
    const a = await makeBusiness(env, "alice");
    const b = await makeBusiness(env, "bob");
    await assertSucceeds(addDoc(collection(a.db, paths.clients(a.bizId)), { name: "Kiss Anna" }));

    await assertFails(getDoc(doc(b.db, paths.business(a.bizId))));
    await assertFails(getDocs(collection(b.db, paths.clients(a.bizId))));
    await assertFails(getDocs(collection(b.db, paths.bookings(a.bizId))));
    await assertFails(addDoc(collection(b.db, paths.clients(a.bizId)), { name: "Intruder" }));
    await assertFails(updateDoc(doc(b.db, paths.business(a.bizId)), { name: "Hacked" }));
  });

  it("anonymous visitors can read the public surface only", async () => {
    const a = await makeBusiness(env, "alice");
    const anon = dbAnon(env);
    const none = dbNoAuth(env);

    await assertSucceeds(getDoc(doc(none, paths.page(a.input.slug))));
    await assertSucceeds(getDoc(doc(none, paths.bookingSettings(a.bizId))));
    await assertSucceeds(
      getDocs(query(collection(none, paths.services(a.bizId)), where("active", "==", true), where("publicVisible", "==", true))),
    );

    await assertFails(getDoc(doc(anon, paths.business(a.bizId))));
    await assertFails(getDoc(doc(anon, paths.user("alice"))));
    await assertFails(getDocs(collection(anon, paths.clients(a.bizId))));
    await assertFails(getDocs(collection(anon, paths.members(a.bizId))));
    await assertFails(getDocs(collection(none, paths.services(a.bizId)))); // unfiltered list includes hidden services
  });

  it("unpublished pages are hidden from the public but visible to members", async () => {
    const a = await makeBusiness(env, "alice", { publish: false });
    await assertFails(getDoc(doc(dbNoAuth(env), paths.page(a.input.slug))));
    await assertSucceeds(getDoc(doc(a.db, paths.page(a.input.slug))));
  });

  it("users can only read their own profile", async () => {
    await makeBusiness(env, "alice");
    await assertSucceeds(getDoc(doc(dbAs(env, "alice"), paths.user("alice"))));
    await assertFails(getDoc(doc(dbAs(env, "bob"), paths.user("alice"))));
  });

  it("owner cannot change ownerUid", async () => {
    const a = await makeBusiness(env, "alice");
    await assertFails(updateDoc(doc(a.db, paths.business(a.bizId)), { ownerUid: "bob" }));
    await assertSucceeds(updateDoc(doc(a.db, paths.business(a.bizId)), { name: "Bodri & Co" }));
  });
});
