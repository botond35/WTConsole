import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import { paths, type BoardingSettings, type StayInput, type StayStatus } from "@wt/shared";

/** Kennel stays and boarding settings (see packages/shared/src/boarding.ts). */

interface Who {
  bizId: string;
  uid: string;
}

/** Create (id null) or edit a stay. Status is changed with setStayStatus. */
export async function saveStay(db: Firestore, who: Who, id: string | null, input: StayInput, currency: string): Promise<string> {
  if (id) {
    await updateDoc(doc(db, paths.stay(who.bizId, id)), { ...input, updatedAt: serverTimestamp() });
    return id;
  }
  const ref = await addDoc(collection(db, paths.stays(who.bizId)), {
    ...input,
    status: "reserved",
    currency,
    checkedInAt: null,
    checkedOutAt: null,
    createdBy: who.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

/** Check in, check out, cancel, or undo back to reserved. */
export async function setStayStatus(db: Firestore, who: Who, id: string, status: StayStatus): Promise<void> {
  await updateDoc(doc(db, paths.stay(who.bizId, id)), {
    status,
    ...(status === "checked_in" ? { checkedInAt: serverTimestamp(), checkedOutAt: null } : {}),
    ...(status === "checked_out" ? { checkedOutAt: serverTimestamp() } : {}),
    ...(status === "reserved" ? { checkedInAt: null, checkedOutAt: null } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteStay(db: Firestore, who: Who, id: string): Promise<void> {
  await deleteDoc(doc(db, paths.stay(who.bizId, id)));
}

export async function saveBoardingSettings(db: Firestore, who: Who, s: BoardingSettings): Promise<void> {
  await setDoc(doc(db, paths.boardingSettings(who.bizId)), { ...s, updatedBy: who.uid, updatedAt: serverTimestamp() });
}
