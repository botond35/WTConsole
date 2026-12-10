import { addDoc, collection, doc, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import {
  paths,
  searchTokens,
  type AdoptionApplicationDoc,
  type AdoptionApplicationInput,
  type AdoptionListingDoc,
  type ApplicationStatus,
  type DogInput,
  type ShelterInfo,
} from "@wt/shared";
import { saveDog } from "./dogs.ts";

/**
 * Shelter writes: intake, care details, the public listing, applications and
 * completing an adoption. Listing and dog status change together, so a dog is
 * "adoptable" exactly while its public listing exists.
 */

interface Who {
  bizId: string;
  uid: string;
}

/** A new dog arrives: no owner, status in_care, with its intake details. */
export function intakeDog(db: Firestore, who: Who, input: DogInput, info: ShelterInfo) {
  return saveDog(db, who, null, { ...input, clientId: null, status: "in_care" }, null, { shelter: info });
}

/** Save care details; refresh the public listing too if the dog is listed. */
export async function saveShelterInfo(
  db: Firestore,
  who: Who,
  dogId: string,
  info: ShelterInfo,
  listing: Omit<AdoptionListingDoc, "updatedBy" | "updatedAt"> | null,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.dog(who.bizId, dogId)), { shelter: info, updatedAt: serverTimestamp() });
  if (listing) batch.set(doc(db, paths.adoption(who.bizId, dogId)), { ...listing, updatedBy: who.uid, updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Show the dog on the public page (or update its listing). */
export async function publishListing(db: Firestore, who: Who, listing: Omit<AdoptionListingDoc, "updatedBy" | "updatedAt">): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, paths.adoption(who.bizId, listing.dogId)), { ...listing, updatedBy: who.uid, updatedAt: serverTimestamp() });
  batch.update(doc(db, paths.dog(who.bizId, listing.dogId)), { status: "adoptable", updatedAt: serverTimestamp() });
  await batch.commit();
}

/** Take the dog off the public page; it stays in care. */
export async function unpublishListing(db: Firestore, who: Who, dogId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, paths.adoption(who.bizId, dogId)));
  batch.update(doc(db, paths.dog(who.bizId, dogId)), { status: "in_care", updatedAt: serverTimestamp() });
  await batch.commit();
}

/** A visitor applies on the public page (anonymous session is enough). */
export async function submitApplication(db: Firestore, bizId: string, visitorUid: string, input: AdoptionApplicationInput, dogName: string, locale: "hu" | "en"): Promise<string> {
  const ref = await addDoc(collection(db, paths.adoptionApplications(bizId)), {
    ...input,
    dogName,
    locale,
    status: "new",
    internalNotes: "",
    clientId: null,
    createdBy: visitorUid,
    createdAt: serverTimestamp(),
    decidedBy: null,
    decidedAt: null,
    updatedAt: serverTimestamp(),
  } satisfies Record<keyof AdoptionApplicationDoc, unknown>);
  return ref.id;
}

const DECIDED: ApplicationStatus[] = ["approved", "rejected", "withdrawn"];

/** Move an application along (contacted, meeting, rejected…) and keep notes. */
export async function updateApplication(db: Firestore, who: Who, id: string, patch: { status: ApplicationStatus; internalNotes: string }): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.adoptionApplication(who.bizId, id)), {
    status: patch.status,
    internalNotes: patch.internalNotes,
    decidedBy: DECIDED.includes(patch.status) ? who.uid : null,
    decidedAt: DECIDED.includes(patch.status) ? serverTimestamp() : null,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * The dog goes home. Creates the adopter as a client (unless an existing one
 * is given), then in one batch: owner change log, dog → adopted with its new
 * owner, application → approved, public listing removed.
 */
export async function completeAdoption(
  db: Firestore,
  who: Who,
  input: {
    application: { id: string } & Pick<AdoptionApplicationDoc, "name" | "email" | "phone" | "city" | "dogName">;
    dog: { id: string; clientId: string | null; vaxShareToken?: string | null };
    clientId: string | null;
    date: string;
    note: string;
  },
): Promise<{ clientId: string }> {
  const a = input.application;
  let clientId = input.clientId;
  if (!clientId) {
    // Separate write: the owner-change rule checks that the client already exists.
    const ref = await addDoc(collection(db, paths.clients(who.bizId)), {
      name: a.name,
      email: a.email,
      phone: a.phone,
      address: a.city,
      notes: "",
      source: "adoption",
      search: searchTokens(a.name, a.email, a.phone),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    clientId = ref.id;
  }
  const batch = writeBatch(db);
  const logRef = doc(collection(db, paths.ownerChanges(who.bizId)));
  batch.set(logRef, {
    dogId: input.dog.id,
    fromClientId: input.dog.clientId,
    toClientId: clientId,
    date: input.date,
    note: input.note,
    createdBy: who.uid,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, paths.dog(who.bizId, input.dog.id)), {
    clientId,
    ownerChangeId: logRef.id,
    status: "adopted",
    ...(input.dog.vaxShareToken ? { vaxShareToken: null } : {}),
    updatedAt: serverTimestamp(),
  });
  if (input.dog.vaxShareToken) batch.update(doc(db, paths.vaccinationShare(input.dog.vaxShareToken)), { revoked: true, updatedAt: serverTimestamp() });
  batch.update(doc(db, paths.adoptionApplication(who.bizId, a.id)), {
    status: "approved",
    clientId,
    decidedBy: who.uid,
    decidedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.delete(doc(db, paths.adoption(who.bizId, input.dog.id)));
  await batch.commit();
  return { clientId };
}
