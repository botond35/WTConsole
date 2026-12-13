import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc, type Firestore } from "firebase/firestore";
import { paths, type GroomingInput } from "@wt/shared";

/** Grooming cards (see packages/shared/src/grooming.ts). */

interface Who {
  bizId: string;
  uid: string;
}

export async function saveGrooming(db: Firestore, who: Who, id: string | null, input: GroomingInput): Promise<string> {
  if (id) {
    await updateDoc(doc(db, paths.groomingRecord(who.bizId, id)), { ...input, updatedAt: serverTimestamp() });
    return id;
  }
  const ref = await addDoc(collection(db, paths.groomingRecords(who.bizId)), {
    ...input,
    groomerUid: who.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteGrooming(db: Firestore, who: Who, id: string): Promise<void> {
  await deleteDoc(doc(db, paths.groomingRecord(who.bizId, id)));
}
