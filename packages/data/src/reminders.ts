import { doc, serverTimestamp, setDoc, updateDoc, type Firestore } from "firebase/firestore";
import { paths, type ReminderSettings } from "@wt/shared";

/** Owner reminder settings (the email worker reads them every morning). */
export async function saveReminderSettings(db: Firestore, bizId: string, uid: string, s: ReminderSettings): Promise<void> {
  await setDoc(doc(db, paths.reminderSettings(bizId)), { ...s, updatedBy: uid, updatedAt: serverTimestamp() });
}

/** Turn reminder emails off (the owner asked) or back on for one client. */
export async function setClientReminders(db: Firestore, bizId: string, clientId: string, off: boolean): Promise<void> {
  await updateDoc(doc(db, paths.client(bizId, clientId)), { remindersOff: off, updatedAt: serverTimestamp() });
}
