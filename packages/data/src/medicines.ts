import { arrayRemove, arrayUnion, collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import { paths, type MedicineInput } from "@wt/shared";

/**
 * The business's product library. Records in the health book keep the product
 * name as text, so editing or deleting a product never changes past entries.
 */

/** Create (id = null) or update one of the business's own products. Returns its id. */
export async function saveMedicine(db: Firestore, bizId: string, uid: string, id: string | null, input: MedicineInput): Promise<string> {
  if (id) {
    await updateDoc(doc(db, paths.medicine(bizId, id)), { ...input, updatedBy: uid, updatedAt: serverTimestamp() });
    return id;
  }
  const ref = doc(collection(db, paths.medicines(bizId)));
  await setDoc(ref, { ...input, createdBy: uid, createdAt: serverTimestamp(), updatedBy: uid, updatedAt: serverTimestamp() });
  return ref.id;
}

export async function deleteMedicine(db: Firestore, bizId: string, id: string): Promise<void> {
  await deleteDoc(doc(db, paths.medicine(bizId, id)));
}

/** Hide a built-in product from the pickers ("we don't stock it"), or show it again. */
export async function setBuiltinHidden(db: Firestore, bizId: string, builtinId: string, hidden: boolean): Promise<void> {
  await setDoc(
    doc(db, paths.medicineConfig(bizId)),
    { hiddenBuiltins: hidden ? arrayUnion(builtinId) : arrayRemove(builtinId), updatedAt: serverTimestamp() },
    { merge: true },
  );
}
