import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  cellsFor,
  lockIdsFor,
  MAX_CELLS,
  paths,
  zonedTimeToUtc,
  type AppLocale,
  type BookingSettingsDoc,
  type BookingStatus,
  type ServiceDoc,
  type SlotLockDoc,
} from "@wt/shared";

export interface ServiceRef extends Pick<ServiceDoc, "name" | "durationMin" | "bufferMin" | "priceAmount" | "currency"> {
  id: string;
}

export interface NewBooking {
  bizId: string;
  service: ServiceRef;
  settings: Pick<BookingSettingsDoc, "slotStepMin" | "timeZone">;
  staffUid: string;
  date: string;
  startMin: number;
  contact: { name: string; phone: string; email: string };
  dog: { name: string; breed: string };
  notes: string;
  locale: AppLocale;
  createdBy: string;
  source: "public" | "console";
  /** console only */
  status?: Extract<BookingStatus, "pending" | "confirmed">;
  clientId?: string | null;
  dogId?: string | null;
  internalNotes?: string;
}

export class SlotTakenError extends Error {
  constructor() {
    super("slot_taken");
    this.name = "SlotTakenError";
  }
}

export class ServiceTooLongError extends Error {
  constructor() {
    super("service_too_long_for_slot_step");
    this.name = "ServiceTooLongError";
  }
}

/**
 * Booking + all its slot locks in ONE batch. If any cell is already locked
 * the rules reject the whole batch (the lock write becomes a forbidden
 * update), so two visitors can never get the same slot.
 */
export async function createBooking(db: Firestore, b: NewBooking): Promise<string> {
  const step = b.settings.slotStepMin;
  const cells = cellsFor(b.service.durationMin, b.service.bufferMin, step);
  if (cells > MAX_CELLS) throw new ServiceTooLongError();

  const bookingRef = doc(collection(db, paths.bookings(b.bizId)));
  const batch = writeBatch(db);
  const isPublic = b.source === "public";

  batch.set(bookingRef, {
    serviceId: b.service.id,
    service: {
      name: b.service.name,
      durationMin: b.service.durationMin,
      bufferMin: b.service.bufferMin,
      priceAmount: b.service.priceAmount,
      currency: b.service.currency,
    },
    staffUid: b.staffUid,
    date: b.date,
    startMin: b.startMin,
    endMin: b.startMin + b.service.durationMin,
    step,
    cells,
    startAt: Timestamp.fromDate(zonedTimeToUtc(b.date, b.startMin, b.settings.timeZone)),
    status: isPublic ? "pending" : (b.status ?? "confirmed"),
    source: b.source,
    contact: b.contact,
    dog: b.dog,
    clientId: isPublic ? null : (b.clientId ?? null),
    dogId: isPublic ? null : (b.dogId ?? null),
    notes: b.notes,
    internalNotes: isPublic ? "" : (b.internalNotes ?? ""),
    locale: b.locale,
    consent: isPublic,
    createdBy: b.createdBy,
    createdAt: serverTimestamp(),
    decidedBy: null,
    decidedAt: null,
    emailLog: {},
  });

  lockIdsFor(b.staffUid, b.date, b.startMin, cells, step).forEach((id, i) => {
    const lock: SlotLockDoc = { kind: "booking", bookingId: bookingRef.id, staffUid: b.staffUid, date: b.date, startMin: b.startMin + i * step };
    batch.set(doc(db, paths.slotLock(b.bizId, id)), lock);
  });

  try {
    await batch.commit();
  } catch (err) {
    // A taken cell surfaces as permission-denied (update of an existing lock).
    if ((err as { code?: string }).code === "permission-denied") throw new SlotTakenError();
    throw err;
  }
  return bookingRef.id;
}

/** Taken cell start-minutes for a staff member on a date (public, no PII). */
export async function takenCells(db: Firestore, bizId: string, staffUid: string, date: string): Promise<number[]> {
  const snap = await getDocs(
    query(collection(db, paths.slotLocks(bizId)), where("staffUid", "==", staffUid), where("date", "==", date)),
  );
  return snap.docs.map((d) => (d.data() as SlotLockDoc).startMin);
}

export interface BookingLockInfo {
  id: string;
  staffUid: string;
  date: string;
  startMin: number;
  step: number;
  cells: number;
}

/** Change status. Cancelling / no-show also frees the slot cells in the same batch. */
export async function setBookingStatus(
  db: Firestore,
  bizId: string,
  booking: BookingLockInfo,
  status: BookingStatus,
  actorUid: string,
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, paths.booking(bizId, booking.id)), { status, decidedBy: actorUid, decidedAt: serverTimestamp() });
  if (status === "cancelled" || status === "no_show") {
    for (const id of lockIdsFor(booking.staffUid, booking.date, booking.startMin, booking.cells, booking.step)) {
      batch.delete(doc(db, paths.slotLock(bizId, id)));
    }
  }
  await batch.commit();
}

/** Owner blocks time (break, holiday) so it cannot be booked. */
export async function blockTime(db: Firestore, bizId: string, staffUid: string, date: string, startMins: number[]): Promise<void> {
  const batch = writeBatch(db);
  for (const startMin of startMins) {
    const lock: SlotLockDoc = { kind: "block", bookingId: null, staffUid, date, startMin };
    batch.set(doc(db, paths.slotLock(bizId, `${staffUid}_${date}_${startMin}`)), lock);
  }
  await batch.commit();
}
