import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changeSlug, checkSlug, issueReceipt, savePage } from "@wt/data";
import { paths, type PageDoc, type ReceiptInput } from "@wt/shared";
import { dbAnon, makeBusiness, setupEnv } from "./helpers.ts";

let env: RulesTestEnvironment;
beforeAll(async () => (env = await setupEnv()));
afterAll(async () => env.cleanup());
beforeEach(async () => env.clearFirestore());

describe("slugs", () => {
  it("a slug can only be taken once", async () => {
    const a = await makeBusiness(env, "alice", { slug: "mydog" });
    expect(await checkSlug(dbAnon(env), "mydog")).toEqual({ ok: false, reason: "taken" });
    await expect(makeBusiness(env, "bob", { slug: "mydog" })).rejects.toThrow();
    expect((await getDoc(doc(a.db, paths.page("mydog")))).data()?.bizId).toBe(a.bizId);
  });

  it("reserved and malformed slugs are refused by the rules", async () => {
    await expect(makeBusiness(env, "alice", { slug: "admin" })).rejects.toThrow();
    await expect(makeBusiness(env, "alice", { slug: "my--dog" })).rejects.toThrow();
    await expect(makeBusiness(env, "alice", { slug: "Big_Dog" })).rejects.toThrow();
  });

  it("an unpublished page's slug is still reported as taken", async () => {
    await makeBusiness(env, "alice", { slug: "hidden-dog", publish: false });
    expect(await checkSlug(dbAnon(env), "hidden-dog")).toEqual({ ok: false, reason: "taken" });
  });

  it("the owner can move to a new slug atomically; the old one becomes free", async () => {
    const a = await makeBusiness(env, "alice", { slug: "old-name" });
    const page = (await getDoc(doc(a.db, paths.page("old-name")))).data() as PageDoc;
    const { updatedAt, updatedBy, ...rest } = page;
    await assertSucceeds(changeSlug(a.db, a.bizId, "old-name", "new-name", rest, "alice"));
    expect(await checkSlug(dbAnon(env), "old-name")).toEqual({ ok: true });
    await makeBusiness(env, "bob", { slug: "old-name" });
  });

  it("nobody else can edit or delete my page", async () => {
    const a = await makeBusiness(env, "alice", { slug: "mine" });
    const b = await makeBusiness(env, "bob");
    await assertFails(updateDoc(doc(b.db, paths.page("mine")), { businessName: "Hacked", updatedAt: serverTimestamp(), updatedBy: "bob" }));
    await assertFails(deleteDoc(doc(b.db, paths.page("mine"))));
    await assertSucceeds(updateDoc(doc(a.db, paths.page("mine")), { businessName: "Új név", updatedAt: serverTimestamp(), updatedBy: "alice" }));
  });
});

describe("page editor", () => {
  it("saving a page that was read back with its id works (regression: every save was refused)", async () => {
    const a = await makeBusiness(env, "alice", { slug: "mydog" });
    const snap = await getDoc(doc(a.db, paths.page("mydog")));
    const asRead = { id: snap.id, ...(snap.data() as PageDoc) }; // what the app's useDocument returns
    await assertSucceeds(savePage(a.db, "mydog", { ...asRead, businessName: "Új név", published: false }, "alice"));
    const after = (await getDoc(doc(a.db, paths.page("mydog")))).data()!;
    expect(after.businessName).toBe("Új név");
    expect(after.published).toBe(false);
    expect("id" in after).toBe(false);
  });

  it("staff without website access cannot save the page", async () => {
    const a = await makeBusiness(env, "alice", { slug: "mydog" });
    const page = (await getDoc(doc(a.db, paths.page("mydog")))).data() as PageDoc;
    await assertFails(savePage(dbAnon(env), "mydog", { ...page, businessName: "hacked" }, "x"));
  });
});

describe("receipts", () => {
  const input = (clientName = "Kiss Anna"): ReceiptInput => ({
    clientId: null,
    clientName,
    bookingIds: [],
    lines: [{ name: "Séta", qty: 2, unitAmount: 3000, serviceId: null }],
    issueDate: "2026-11-27",
    dueDate: "2026-12-11",
    note: "",
  });

  it("numbers are sequential and gapless, even when issued concurrently", async () => {
    const a = await makeBusiness(env, "alice");
    const first = await issueReceipt(a.db, a.bizId, input(), { createdBy: "alice", currency: "HUF" });
    expect(first.number).toBe("WT-2026-000001");
    await Promise.all(Array.from({ length: 5 }, (_, i) => issueReceipt(a.db, a.bizId, input(`C${i}`), { createdBy: "alice", currency: "HUF" })));
    const all = await getDocs(collection(a.db, paths.receipts(a.bizId)));
    expect(all.docs.map((d) => d.data().seq).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("a receipt with a skipped number is refused", async () => {
    const a = await makeBusiness(env, "alice");
    await assertFails(
      setDoc(doc(a.db, paths.receipt(a.bizId, "5")), {
        ...input(), seq: 5, number: "WT-2026-000005", total: 6000, currency: "HUF", status: "issued",
        paidAt: null, paymentMethod: null, createdBy: "alice", createdAt: serverTimestamp(),
      }),
    );
  });

  it("receipts cannot be deleted or rewritten, only marked paid/void", async () => {
    const a = await makeBusiness(env, "alice");
    const r = await issueReceipt(a.db, a.bizId, input(), { createdBy: "alice", currency: "HUF" });
    await assertFails(deleteDoc(doc(a.db, paths.receipt(a.bizId, r.id))));
    await assertFails(updateDoc(doc(a.db, paths.receipt(a.bizId, r.id)), { total: 1 }));
    await assertSucceeds(updateDoc(doc(a.db, paths.receipt(a.bizId, r.id)), { status: "paid", paidAt: serverTimestamp(), paymentMethod: "cash" }));
  });
});
