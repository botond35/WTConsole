import { collection, doc, getDoc, serverTimestamp, writeBatch, type Firestore, type WriteBatch } from "firebase/firestore";
import { paths, type ChipRegistryDoc, type DogInput, type OwnerChangeInput } from "@wt/shared";

/**
 * Dog writes. A dog with a microchip is also listed in the public
 * chipRegistry (name, species, breed only), the way PetVetData answers
 * "is this chip registered?". A chip already listed by another business is
 * left alone: saving still works, the caller is told.
 */

interface Who {
  bizId: string;
  uid: string;
}

type RegistryState = "mine" | "free" | "taken";

async function registryState(db: Firestore, bizId: string, chip: string): Promise<RegistryState> {
  const snap = await getDoc(doc(db, paths.chipRegistry(chip)));
  if (!snap.exists()) return "free";
  return (snap.data() as ChipRegistryDoc).bizId === bizId ? "mine" : "taken";
}

function putRegistry(batch: WriteBatch, db: Firestore, bizId: string, dogId: string, d: Pick<DogInput, "name" | "breed" | "microchip">, state: RegistryState) {
  const ref = doc(db, paths.chipRegistry(d.microchip));
  const data = { bizId, dogId, name: d.name, species: "dog", breed: d.breed };
  if (state === "free") batch.set(ref, { ...data, registeredAt: serverTimestamp() });
  else if (state === "mine") batch.update(ref, data);
}

/**
 * Create (id = null) or update a dog. `before` is the dog as it was, so a
 * changed chip number can be taken out of the registry. Owner changes go
 * through changeOwner (they are logged), so clientId is kept as it was.
 */
export async function saveDog(
  db: Firestore,
  who: Who,
  id: string | null,
  input: DogInput,
  before: Pick<DogInput, "microchip" | "clientId"> | null,
  /** More fields of the dog doc to write with it (e.g. `shelter` at intake). */
  extra: Record<string, unknown> = {},
): Promise<{ id: string; chipTaken: boolean }> {
  const batch = writeBatch(db);
  const ref = id ? doc(db, paths.dog(who.bizId, id)) : doc(collection(db, paths.dogs(who.bizId)));
  const data = { ...input, ...extra, clientId: before ? before.clientId : input.clientId };
  if (id) batch.update(ref, { ...data, updatedAt: serverTimestamp() });
  else batch.set(ref, { ...data, photoUrl: "", book: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

  let chipTaken = false;
  if (before?.microchip && before.microchip !== input.microchip && (await registryState(db, who.bizId, before.microchip)) === "mine") {
    batch.delete(doc(db, paths.chipRegistry(before.microchip)));
  }
  if (input.microchip) {
    const state = await registryState(db, who.bizId, input.microchip);
    chipTaken = state === "taken";
    putRegistry(batch, db, who.bizId, ref.id, input, state);
  }
  await batch.commit();
  return { id: ref.id, chipTaken };
}

export async function deleteDog(db: Firestore, who: Who, id: string, microchip: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, paths.dog(who.bizId, id)));
  if (microchip && (await registryState(db, who.bizId, microchip)) === "mine") batch.delete(doc(db, paths.chipRegistry(microchip)));
  await batch.commit();
}

/**
 * Hand the dog to another owner (tartó). Logged in ownerChanges (append-only);
 * the old owner's share link is switched off, since it may show their details.
 */
export async function changeOwner(
  db: Firestore,
  who: Who,
  dog: { id: string; clientId: string | null; vaxShareToken?: string | null },
  input: OwnerChangeInput,
): Promise<void> {
  const batch = writeBatch(db);
  const logRef = doc(collection(db, paths.ownerChanges(who.bizId)));
  batch.set(logRef, {
    dogId: dog.id,
    fromClientId: dog.clientId,
    toClientId: input.toClientId,
    date: input.date,
    note: input.note,
    createdBy: who.uid,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, paths.dog(who.bizId, dog.id)), {
    clientId: input.toClientId,
    ownerChangeId: logRef.id,
    ...(dog.vaxShareToken ? { vaxShareToken: null } : {}),
    updatedAt: serverTimestamp(),
  });
  if (dog.vaxShareToken) batch.update(doc(db, paths.vaccinationShare(dog.vaxShareToken)), { revoked: true, updatedAt: serverTimestamp() });
  await batch.commit();
}
