import { collection, orderBy, query, Timestamp, where, type QueryConstraint } from "firebase/firestore";
import { addDays, paths, todayIn, zonedTimeToUtc, type BookingDoc, type ReceiptDoc, type ServiceDoc } from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { useCollection } from "./firestore.ts";

/** Bookings from N days ago onwards. Staff with "own" access only query their own (rules require it). */
export function useBookings(daysBack: number) {
  const { bizId, uid, perms, settings } = useActiveBusiness();
  const from = addDays(todayIn(settings.timeZone), -daysBack);
  const constraints: QueryConstraint[] = [where("startAt", ">=", Timestamp.fromDate(zonedTimeToUtc(from, 0, settings.timeZone)))];
  if (perms.bookings === "own") constraints.unshift(where("staffUid", "==", uid));
  constraints.push(orderBy("startAt", "asc"));
  return useCollection<BookingDoc>(
    perms.bookings === "none" ? null : query(collection(db, paths.bookings(bizId)), ...constraints),
    `bookings:${bizId}:${from}:${perms.bookings}`,
  );
}

export function useServices() {
  const { bizId } = useActiveBusiness();
  return useCollection<ServiceDoc>(query(collection(db, paths.services(bizId)), orderBy("sort", "asc")), `services:${bizId}`);
}

export function useReceiptsSince(isoDate: string) {
  const { bizId, perms } = useActiveBusiness();
  return useCollection<ReceiptDoc>(
    perms.invoices === "none" ? null : query(collection(db, paths.receipts(bizId)), where("issueDate", ">=", isoDate), orderBy("issueDate", "desc")),
    `receipts:${bizId}:${isoDate}`,
  );
}
