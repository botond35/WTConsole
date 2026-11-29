import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createBooking, setBookingStatus, SlotTakenError, takenCells, type NewBooking, type ServiceRef } from "@wt/data";
import { addDays, paths, todayIn, zonedTimeToUtc } from "@wt/shared";
import { dbAnon, futureDate, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

async function servicesOf(db: Firestore, bizId: string): Promise<Record<string, ServiceRef>> {
  const snap = await getDocs(query(collection(db, paths.services(bizId)), where("active", "==", true), where("publicVisible", "==", true)));
  return Object.fromEntries(snap.docs.map((d) => [d.data().name, { id: d.id, ...(d.data() as Omit<ServiceRef, "id">) }]));
}

async function setup() {
  const biz = await makeBusiness(env, "alice");
  const anon = dbAnon(env);
  const services = await servicesOf(anon, biz.bizId);
  const booking = (over: Partial<NewBooking> = {}, db: Firestore = anon, uid = "visitor"): NewBooking => ({
    bizId: biz.bizId,
    service: services["Séta 30 perc"]!,
    settings: { slotStepMin: 30, timeZone: "Europe/Budapest" },
    staffUid: "alice",
    date: futureDate(),
    startMin: 10 * 60,
    contact: { name: "Kovács Péter", phone: "+36 20 555 1234", email: "peter@example.com" },
    dog: { name: "Bodri", breed: "Vizsla" },
    notes: "",
    locale: "hu",
    createdBy: uid,
    source: "public",
    ...over,
  });
  return { ...biz, anon, services, booking };
}

describe("public booking", () => {
  it("an anonymous visitor can book a free slot", async () => {
    const s = await setup();
    const visitor = dbAnon(env, "visitor-1");
    const id = await createBooking(visitor, s.booking({}, visitor, "visitor-1"));
    expect(id).toBeTruthy();
    const owner = await getDoc(doc(s.db, paths.booking(s.bizId, id)));
    expect(owner.data()?.status).toBe("pending");
    expect(await takenCells(dbAnon(env), s.bizId, "alice", futureDate())).toEqual([600]);
  });

  it("the same slot cannot be booked twice", async () => {
    const s = await setup();
    const v1 = dbAnon(env, "v1");
    const v2 = dbAnon(env, "v2");
    await createBooking(v1, s.booking({}, v1, "v1"));
    await expect(createBooking(v2, s.booking({}, v2, "v2"))).rejects.toBeInstanceOf(SlotTakenError);
  });

  it("a 90-minute booking blocks overlapping starts", async () => {
    const s = await setup();
    const v1 = dbAnon(env, "v1");
    const v2 = dbAnon(env, "v2");
    await createBooking(v1, s.booking({ service: s.services["Séta 90 perc"]!, startMin: 600 }, v1, "v1")); // 10:00–11:30
    await expect(createBooking(v2, s.booking({ startMin: 660 }, v2, "v2"))).rejects.toBeInstanceOf(SlotTakenError); // 11:00
    await assertSucceeds(createBooking(v2, s.booking({ startMin: 690 }, v2, "v2"))); // 11:30 is free
  });

  it("20 concurrent visitors for one slot → exactly one booking", async () => {
    const s = await setup();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => {
        const v = dbAnon(env, `c${i}`);
        return createBooking(v, s.booking({}, v, `c${i}`));
      }),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("a cancelled booking frees its slot", async () => {
    const s = await setup();
    const v1 = dbAnon(env, "v1");
    const id = await createBooking(v1, s.booking({}, v1, "v1"));
    await setBookingStatus(s.db, s.bizId, { id, staffUid: "alice", date: futureDate(), startMin: 600, step: 30, cells: 1 }, "cancelled", "alice");
    const v2 = dbAnon(env, "v2");
    await assertSucceeds(createBooking(v2, s.booking({}, v2, "v2")));
  });

  it("an 8-cell booking (4 h) stays within the rules' lookup limit", async () => {
    const s = await setup();
    // add a 4-hour service as owner
    const batch = writeBatch(s.db);
    batch.set(doc(collection(s.db, paths.services(s.bizId))), {
      name: "Félnapos", description: "", category: "daycare", priceAmount: 9000, currency: "HUF", durationMin: 240, bufferMin: 0,
      active: true, publicVisible: true, sort: 9, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    await batch.commit();
    const svc = (await servicesOf(s.anon, s.bizId))["Félnapos"]!;
    const v = dbAnon(env, "long");
    await assertSucceeds(createBooking(v, s.booking({ service: svc, startMin: 8 * 60 }, v, "long")));
  });
});

describe("tampering is rejected", () => {
  /** Hand-built batch so we can break individual fields. */
  async function rawBooking(db: Firestore, uid: string, bizId: string, svc: ServiceRef, over: Record<string, unknown> = {}, lockStarts = [600]) {
    const date = futureDate();
    const ref = doc(collection(db, paths.bookings(bizId)));
    const batch = writeBatch(db);
    batch.set(ref, {
      serviceId: svc.id,
      service: { name: svc.name, durationMin: svc.durationMin, bufferMin: svc.bufferMin, priceAmount: svc.priceAmount, currency: svc.currency },
      staffUid: "alice", date, startMin: 600, endMin: 600 + svc.durationMin, step: 30,
      cells: Math.ceil((svc.durationMin + svc.bufferMin) / 30),
      startAt: Timestamp.fromDate(zonedTimeToUtc(date, 600, "Europe/Budapest")),
      status: "pending", source: "public",
      contact: { name: "X Y", phone: "+36201234567", email: "" }, dog: { name: "Rex", breed: "" },
      clientId: null, dogId: null, notes: "", internalNotes: "", locale: "hu", consent: true,
      createdBy: uid, createdAt: serverTimestamp(), decidedBy: null, decidedAt: null, emailLog: {},
      ...over,
    });
    for (const m of lockStarts) {
      batch.set(doc(db, paths.slotLock(bizId, `alice_${date}_${m}`)), { kind: "booking", bookingId: ref.id, staffUid: "alice", date, startMin: m });
    }
    return batch.commit();
  }

  it("valid raw batch succeeds (control)", async () => {
    const s = await setup();
    const v = dbAnon(env, "t0");
    await assertSucceeds(rawBooking(v, "t0", s.bizId, s.services["Séta 30 perc"]!));
  });

  it("price lowered by the client", async () => {
    const s = await setup();
    const svc = s.services["Séta 30 perc"]!;
    const v = dbAnon(env, "t1");
    await assertFails(rawBooking(v, "t1", s.bizId, svc, { service: { name: svc.name, durationMin: 30, bufferMin: 0, priceAmount: 1, currency: "HUF" } }));
  });

  it("90-minute service with only the first lock (skipping the middle cells)", async () => {
    const s = await setup();
    const v = dbAnon(env, "t2");
    await assertFails(rawBooking(v, "t2", s.bizId, s.services["Séta 90 perc"]!, {}, [600]));
    await assertSucceeds(rawBooking(v, "t2", s.bizId, s.services["Séta 90 perc"]!, {}, [600, 630, 660]));
  });

  it("booking pre-confirmed by a visitor", async () => {
    const s = await setup();
    const v = dbAnon(env, "t3");
    await assertFails(rawBooking(v, "t3", s.bizId, s.services["Séta 30 perc"]!, { status: "confirmed" }));
  });

  it("booking in the past", async () => {
    const s = await setup();
    const v = dbAnon(env, "t4");
    const yesterday = addDays(todayIn("Europe/Budapest"), -1);
    await assertFails(
      rawBooking(v, "t4", s.bizId, s.services["Séta 30 perc"]!, { startAt: Timestamp.fromDate(zonedTimeToUtc(yesterday, 600, "Europe/Budapest")) }),
    );
  });

  it("createdBy spoofing", async () => {
    const s = await setup();
    const v = dbAnon(env, "t5");
    await assertFails(rawBooking(v, "t5", s.bizId, s.services["Séta 30 perc"]!, { createdBy: "alice" }));
  });

  it("unauthenticated callers cannot book", async () => {
    const s = await setup();
    const none = env.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(rawBooking(none, "nobody", s.bizId, s.services["Séta 30 perc"]!));
  });

  it("visitors cannot list bookings, but can read their own", async () => {
    const s = await setup();
    const v = dbAnon(env, "t6");
    const id = await createBooking(v, s.booking({}, v, "t6"));
    await assertFails(getDocs(collection(v, paths.bookings(s.bizId))));
    await assertSucceeds(getDoc(doc(v, paths.booking(s.bizId, id))));
    await assertFails(getDoc(doc(dbAnon(env, "other"), paths.booking(s.bizId, id))));
  });

  it("visitors cannot change a booking (except the email log)", async () => {
    const s = await setup();
    const v = dbAnon(env, "t7");
    const id = await createBooking(v, s.booking({}, v, "t7"));
    await assertFails(updateDoc(doc(v, paths.booking(s.bizId, id)), { status: "confirmed" }));
    await assertSucceeds(updateDoc(doc(v, paths.booking(s.bizId, id)), { "emailLog.created": serverTimestamp() }));
    // the same event cannot be logged twice
    await assertFails(updateDoc(doc(v, paths.booking(s.bizId, id)), { "emailLog.created": serverTimestamp() }));
  });

  it("locks cannot be planted for an old booking", async () => {
    const s = await setup();
    const v = dbAnon(env, "t8");
    const id = await createBooking(v, s.booking({}, v, "t8"));
    const batch = writeBatch(v);
    const date = futureDate();
    batch.set(doc(v, paths.slotLock(s.bizId, `alice_${date}_900`)), { kind: "booking", bookingId: id, staffUid: "alice", date, startMin: 900 });
    await assertFails(batch.commit());
  });
});

describe("console bookings", () => {
  it("the owner can book for a client and confirm/cancel", async () => {
    const s = await setup();
    const id = await createBooking(s.db, s.booking({ source: "console", status: "confirmed" }, s.db, "alice"));
    await assertSucceeds(
      setBookingStatus(s.db, s.bizId, { id, staffUid: "alice", date: futureDate(), startMin: 600, step: 30, cells: 1 }, "cancelled", "alice"),
    );
  });
});
