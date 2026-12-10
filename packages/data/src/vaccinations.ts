import { collection, doc, serverTimestamp, Timestamp, writeBatch, type Firestore, type WriteBatch } from "firebase/firestore";
import {
  paths,
  toShareTreatment,
  toShareVaccination,
  type BookInfo,
  type BookInput,
  type DogDoc,
  type ShareDog,
  type ShareOwner,
  type TreatmentInput,
  type VaccinationInput,
  type VaccinationShareDoc,
} from "@wt/shared";
import { randomToken } from "./random.ts";

/**
 * Health book writes. Every vaccination / treatment / book change goes in one
 * batch with an auditLog entry (the rules refuse the record without it) and,
 * if the dog has an owner's share link, with a refreshed copy of the book.
 */

export type BookDog = ShareDog & { id: string; book: BookInfo | null; vaxShareToken?: string | null };
type Vax = VaccinationInput & { id: string };
type Treat = TreatmentInput & { id: string };

export interface BookCtx {
  bizId: string;
  uid: string;
  businessName: string;
  dog: BookDog;
  /** The dog's current records (before this change). */
  vaccinations: Vax[];
  treatments: Treat[];
}

export function shareDog(d: Partial<Omit<DogDoc, "sex">> & { name: string; sex?: string }): ShareDog {
  return {
    name: d.name,
    breed: d.breed ?? "",
    breedType: d.breedType ?? "",
    sex: d.sex ?? "unknown",
    birthDate: d.birthDate ?? "",
    color: d.color ?? "",
    markings: d.markings ?? "",
    microchip: d.microchip ?? "",
    chipDate: d.chipDate ?? "",
    chipLocation: d.chipLocation ?? "",
    passportNo: d.passportNo ?? "",
    neutered: d.neutered ?? false,
    neuteredDate: d.neuteredDate ?? "",
  };
}

const byDateDesc = <T extends { date: string }>(xs: T[]) => [...xs].sort((a, b) => b.date.localeCompare(a.date));
const withoutId = <T extends { id: string }>(e: T | undefined | null) => {
  if (!e) return null;
  const { id: _id, ...rest } = e;
  return rest;
};

/** Everything on the share copy except owner / revoked / expiry, which have their own calls. */
function shareSnapshot(ctx: BookCtx, vaccinations: VaccinationInput[], treatments: TreatmentInput[]) {
  const { id: _id, book, vaxShareToken: _t, ...dog } = ctx.dog;
  return {
    bizId: ctx.bizId,
    dogId: ctx.dog.id,
    businessName: ctx.businessName,
    dog: shareDog(dog),
    book,
    vaccinations: byDateDesc(vaccinations).map(toShareVaccination),
    treatments: byDateDesc(treatments).map(toShareTreatment),
    updatedAt: serverTimestamp(),
  };
}

function refreshShare(batch: WriteBatch, db: Firestore, ctx: BookCtx, vaccinations: VaccinationInput[] = ctx.vaccinations, treatments: TreatmentInput[] = ctx.treatments) {
  if (!ctx.dog.vaxShareToken) return;
  batch.update(doc(db, paths.vaccinationShare(ctx.dog.vaxShareToken)), shareSnapshot(ctx, vaccinations, treatments));
}

function audit(batch: WriteBatch, db: Firestore, ctx: BookCtx, action: string, refPath: string, before: unknown, after: unknown): string {
  const ref = doc(collection(db, paths.auditLog(ctx.bizId)));
  batch.set(ref, { actorUid: ctx.uid, action, refPath, before: before ?? null, after: after ?? null, at: serverTimestamp() });
  return ref.id;
}

/* ── Records (vaccinations / treatments share the same audited write) ── */

type Kind = "vaccination" | "treatment";
const coll = (k: Kind, bizId: string) => (k === "vaccination" ? paths.vaccinations(bizId) : paths.treatments(bizId));
const one = (k: Kind, bizId: string, id: string) => (k === "vaccination" ? paths.vaccination(bizId, id) : paths.treatment(bizId, id));

async function saveRecord(db: Firestore, ctx: BookCtx, kind: Kind, id: string | null, input: VaccinationInput | TreatmentInput): Promise<string> {
  const batch = writeBatch(db);
  const ref = id ? doc(db, one(kind, ctx.bizId, id)) : doc(collection(db, coll(kind, ctx.bizId)));
  const list: { id: string }[] = kind === "vaccination" ? ctx.vaccinations : ctx.treatments;
  const before = id ? list.find((e) => e.id === id) : null;
  const auditId = audit(batch, db, ctx, `${kind}.${id ? "update" : "create"}`, ref.path, withoutId(before), input);
  if (id) batch.update(ref, { ...input, auditId, updatedBy: ctx.uid, updatedAt: serverTimestamp() });
  else batch.set(ref, { ...input, auditId, createdBy: ctx.uid, createdAt: serverTimestamp(), updatedBy: ctx.uid, updatedAt: serverTimestamp() });
  if (kind === "vaccination") refreshShare(batch, db, ctx, [...ctx.vaccinations.filter((e) => e.id !== id), input as VaccinationInput]);
  else refreshShare(batch, db, ctx, ctx.vaccinations, [...ctx.treatments.filter((e) => e.id !== id), input as TreatmentInput]);
  await batch.commit();
  return ref.id;
}

async function deleteRecord(db: Firestore, ctx: BookCtx, kind: Kind, id: string): Promise<void> {
  const batch = writeBatch(db);
  const ref = doc(db, one(kind, ctx.bizId, id));
  const list: { id: string }[] = kind === "vaccination" ? ctx.vaccinations : ctx.treatments;
  audit(batch, db, ctx, `${kind}.delete`, ref.path, withoutId(list.find((e) => e.id === id)), null);
  batch.delete(ref);
  if (kind === "vaccination") refreshShare(batch, db, ctx, ctx.vaccinations.filter((e) => e.id !== id));
  else refreshShare(batch, db, ctx, ctx.vaccinations, ctx.treatments.filter((e) => e.id !== id));
  await batch.commit();
}

/** Create (id = null) or update a vaccination. Returns its id. */
export const saveVaccination = (db: Firestore, ctx: BookCtx, id: string | null, input: VaccinationInput) => saveRecord(db, ctx, "vaccination", id, input);
export const deleteVaccination = (db: Firestore, ctx: BookCtx, id: string) => deleteRecord(db, ctx, "vaccination", id);
export const saveTreatment = (db: Firestore, ctx: BookCtx, id: string | null, input: TreatmentInput) => saveRecord(db, ctx, "treatment", id, input);
export const deleteTreatment = (db: Firestore, ctx: BookCtx, id: string) => deleteRecord(db, ctx, "treatment", id);

/* ── The document (okirat) ───────────────────────────────────────────── */

/** Record or correct the booklet's serial, issuer and status. Audited like the entries. */
export async function saveBook(db: Firestore, ctx: BookCtx, input: BookInput): Promise<void> {
  const batch = writeBatch(db);
  const ref = doc(db, paths.dog(ctx.bizId, ctx.dog.id));
  audit(batch, db, ctx, ctx.dog.book ? "book.update" : "book.create", ref.path, ctx.dog.book, input);
  batch.update(ref, { book: input, updatedAt: serverTimestamp() });
  refreshShare(batch, db, { ...ctx, dog: { ...ctx.dog, book: input } });
  await batch.commit();
}

/* ── Owner's share link ──────────────────────────────────────────────── */

/**
 * Turn on the owner's read-only link. `owner` = the owner's details to show
 * on it (gazdi nézet), or null to keep them off. Returns the token.
 */
export async function shareVaccinationBook(db: Firestore, ctx: BookCtx, expiresAt: Date | null = null, owner: ShareOwner | null = null): Promise<string> {
  if (ctx.dog.vaxShareToken) return ctx.dog.vaxShareToken;
  const token = randomToken();
  const batch = writeBatch(db);
  batch.set(doc(db, paths.vaccinationShare(token)), {
    ...shareSnapshot(ctx, ctx.vaccinations, ctx.treatments),
    owner,
    revoked: false,
    expiresAt: expiresAt ? Timestamp.fromDate(expiresAt) : null,
    createdBy: ctx.uid,
  } satisfies Omit<VaccinationShareDoc, "updatedAt" | "expiresAt"> & Record<string, unknown>);
  batch.update(doc(db, paths.dog(ctx.bizId, ctx.dog.id)), { vaxShareToken: token });
  await batch.commit();
  return token;
}

/** Show (or hide, with null) the owner's details on an existing link. */
export async function setShareOwner(db: Firestore, token: string, owner: ShareOwner | null): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.vaccinationShare(token)), { owner, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Switch the link off for good (a new share makes a new link). */
export async function revokeVaccinationShare(db: Firestore, bizId: string, dogId: string, token: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.vaccinationShare(token)), { revoked: true, updatedAt: serverTimestamp() });
  batch.update(doc(db, paths.dog(bizId, dogId)), { vaxShareToken: null });
  await batch.commit();
}

/** Change (or clear, with null) when an active link stops working. */
export async function setVaccinationShareExpiry(db: Firestore, token: string, expiresAt: Date | null): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.vaccinationShare(token)), { expiresAt: expiresAt ? Timestamp.fromDate(expiresAt) : null, updatedAt: serverTimestamp() });
  await batch.commit();
}
