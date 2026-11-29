import { collection, doc, query, serverTimestamp, writeBatch } from "firebase/firestore";
import { Check, Mail, PawPrint, Phone, StickyNote, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { createBooking, setBookingStatus, SlotTakenError } from "@wt/data";
import {
  canEdit,
  minutesToHHMM,
  paths,
  searchTokens,
  todayIn,
  type BookingDoc,
  type BookingStatus,
  type MemberDoc,
  type ServiceDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { currentLanguage } from "../i18n/index.ts";
import { useCollection, type WithId } from "../lib/firestore.ts";
import { useFmt } from "../lib/format.ts";
import { Badge, Button, ErrorNote, Modal, SelectField, TextAreaField, TextField, type BadgeTone } from "../ui/index.tsx";
import { firstOpenDate, SlotPicker, type SlotValue } from "./SlotPicker.tsx";

export type Booking = WithId<BookingDoc>;

const tone: Record<BookingStatus, BadgeTone> = {
  pending: "amber",
  confirmed: "green",
  cancelled: "red",
  completed: "blue",
  no_show: "gray",
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  const { t } = useTranslation();
  return <Badge tone={tone[status]}>{t(`bookings.status.${status}`)}</Badge>;
}

export function useBookingActions() {
  const { bizId, uid } = useActiveBusiness();
  const [busy, setBusy] = useState<string | null>(null);

  async function setStatus(b: Booking, status: BookingStatus) {
    setBusy(b.id + status);
    try {
      await setBookingStatus(db, bizId, { id: b.id, staffUid: b.staffUid, date: b.date, startMin: b.startMin, step: b.step, cells: b.cells }, status, uid);
    } finally {
      setBusy(null);
    }
  }

  /** Create client + dog from what the visitor typed and link them to the booking. */
  async function saveAsClient(b: Booking) {
    setBusy(b.id + "client");
    try {
      const now = serverTimestamp();
      const batch = writeBatch(db);
      const clientRef = doc(collection(db, paths.clients(bizId)));
      const dogRef = doc(collection(db, paths.dogs(bizId)));
      batch.set(clientRef, {
        name: b.contact.name,
        email: b.contact.email,
        phone: b.contact.phone,
        address: "",
        notes: "",
        source: "booking",
        search: searchTokens(b.contact.name, b.contact.email, b.contact.phone),
        createdAt: now,
        updatedAt: now,
      });
      batch.set(dogRef, {
        clientId: clientRef.id,
        name: b.dog.name,
        breed: b.dog.breed,
        sex: "unknown",
        birthDate: "",
        weightKg: null,
        microchip: "",
        neutered: false,
        notes: b.notes,
        status: "active",
        photoUrl: "",
        createdAt: now,
        updatedAt: now,
      });
      batch.update(doc(db, paths.booking(bizId, b.id)), { clientId: clientRef.id, dogId: dogRef.id });
      await batch.commit();
    } finally {
      setBusy(null);
    }
  }

  return { setStatus, saveAsClient, busy };
}

export function BookingCard({ b, compact }: { b: Booking; compact?: boolean }) {
  const { t } = useTranslation();
  const fmt = useFmt(b.service.currency);
  const { perms } = useActiveBusiness();
  const { setStatus, saveAsClient, busy } = useBookingActions();
  const editable = canEdit(perms, "bookings");
  const future = b.status === "pending" || b.status === "confirmed";

  return (
    <article className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {fmt.date(b.date, "medium")} · {fmt.time(b.startMin)}–{fmt.time(b.endMin)}
          </p>
          <p className="mt-0.5 truncate text-sm text-muted">{b.service.name}</p>
        </div>
        <StatusBadge status={b.status} />
      </div>

      <div className="mt-3 grid gap-1.5 text-sm text-muted">
        <p className="flex items-center gap-2 font-medium text-fg">{b.contact.name}</p>
        <p className="flex items-center gap-2">
          <PawPrint className="size-4 shrink-0" aria-hidden />
          {b.dog.name}
          {b.dog.breed && ` · ${b.dog.breed}`}
        </p>
        {!compact && (
          <>
            <a href={`tel:${b.contact.phone.replace(/\s/g, "")}`} className="flex items-center gap-2 hover:underline">
              <Phone className="size-4 shrink-0" aria-hidden />
              {b.contact.phone}
            </a>
            {b.contact.email && (
              <a href={`mailto:${b.contact.email}`} className="flex items-center gap-2 truncate hover:underline">
                <Mail className="size-4 shrink-0" aria-hidden />
                {b.contact.email}
              </a>
            )}
            {b.notes && (
              <p className="flex items-start gap-2">
                <StickyNote className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="whitespace-pre-line">{b.notes}</span>
              </p>
            )}
          </>
        )}
        <p className="text-xs text-muted">
          {t(`bookings.source.${b.source}`)} · {fmt.money(b.service.priceAmount)}
        </p>
      </div>

      {editable && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
          {b.status === "pending" && (
            <Button size="sm" icon={<Check className="size-4" aria-hidden />} loading={busy === b.id + "confirmed"} onClick={() => setStatus(b, "confirmed")}>
              {t("bookings.confirm")}
            </Button>
          )}
          {b.status === "confirmed" && (
            <Button size="sm" variant="secondary" loading={busy === b.id + "completed"} onClick={() => setStatus(b, "completed")}>
              {t("bookings.complete")}
            </Button>
          )}
          {future && (
            <Button
              size="sm"
              variant="ghost"
              icon={<X className="size-4" aria-hidden />}
              loading={busy === b.id + "cancelled"}
              onClick={() => confirm(t("bookings.cancelConfirm")) && setStatus(b, "cancelled")}
            >
              {t("bookings.cancelBooking")}
            </Button>
          )}
          {b.status === "confirmed" && (
            <Button size="sm" variant="ghost" loading={busy === b.id + "no_show"} onClick={() => setStatus(b, "no_show")}>
              {t("bookings.noShow")}
            </Button>
          )}
          {!b.clientId ? (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              icon={<UserPlus className="size-4" aria-hidden />}
              loading={busy === b.id + "client"}
              onClick={() => saveAsClient(b)}
            >
              {t("bookings.addToClients")}
            </Button>
          ) : (
            <span className="ml-auto self-center text-xs text-muted">{t("bookings.clientLinked")}</span>
          )}
        </div>
      )}
    </article>
  );
}

/** Staff creates a booking (phone call, walk-in). Same batch + locks as online bookings. */
export function NewBookingModal({
  open,
  onClose,
  services,
  initialDate,
}: {
  open: boolean;
  onClose: () => void;
  services: WithId<ServiceDoc>[];
  initialDate?: string;
}) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, uid, settings, perms } = useActiveBusiness();
  const active = services.filter((s) => s.active);
  const [serviceId, setServiceId] = useState("");
  const [slot, setSlot] = useState<SlotValue>(() => ({
    date: initialDate && initialDate >= todayIn(settings.timeZone) ? initialDate : firstOpenDate(settings.openingHours, settings.timeZone),
    startMin: null,
  }));
  // Who does the job. People who only see their own bookings always book themselves.
  const ownOnly = perms.bookings === "own";
  const [staffUid, setStaffUid] = useState(ownOnly && settings.staffUids.includes(uid) ? uid : settings.defaultStaffUid);
  const members = useCollection<MemberDoc>(
    !ownOnly && settings.staffUids.length > 1 ? query(collection(db, paths.members(bizId))) : null,
    `members:${bizId}`,
  );
  const bookable = members.data.filter((m) => settings.staffUids.includes(m.id) && m.status === "active");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [dogName, setDogName] = useState("");
  const [breed, setBreed] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const service = active.find((s) => s.id === serviceId) ?? active[0];

  async function submit() {
    if (!service || slot.startMin == null) return;
    if (!name.trim() || phone.trim().length < 6 || !dogName.trim()) {
      setError(t("errors.required"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createBooking(db, {
        bizId,
        service,
        settings,
        staffUid,
        date: slot.date,
        startMin: slot.startMin,
        contact: { name: name.trim(), phone: phone.trim(), email: email.trim() },
        dog: { name: dogName.trim(), breed: breed.trim() },
        notes: notes.trim(),
        locale: currentLanguage(),
        createdBy: uid,
        source: "console",
        status: "confirmed",
      });
      onClose();
    } catch (e) {
      if (e instanceof SlotTakenError) {
        setError(t("bookings.slotTaken"));
        setSlot({ ...slot, startMin: null });
        setRefresh((r) => r + 1);
      } else {
        console.error(e);
        setError(t("common.error"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("bookings.new")}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={submit} loading={busy} disabled={!service || slot.startMin == null}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <SelectField
        label={t("bookings.service")}
        value={service?.id ?? ""}
        onChange={(e) => {
          setServiceId(e.target.value);
          setSlot({ ...slot, startMin: null });
        }}
        options={active.map((s) => ({ value: s.id, label: `${s.name} · ${t("common.minutes", { count: s.durationMin })} · ${fmt.money(s.priceAmount)}` }))}
      />
      {bookable.length > 1 && (
        <SelectField
          label={t("bookings.staff")}
          value={staffUid}
          onChange={(e) => {
            setStaffUid(e.target.value);
            setSlot({ ...slot, startMin: null });
          }}
          options={bookable.map((m) => ({ value: m.id, label: m.displayName }))}
        />
      )}
      {service && (
        <SlotPicker
          bizId={bizId}
          settings={settings}
          durationMin={service.durationMin}
          bufferMin={service.bufferMin}
          staffUid={staffUid}
          value={slot}
          onChange={setSlot}
          refreshKey={refresh}
          ignoreLead
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("public.yourName")} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label={t("public.phone")} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <TextField label={t("clients.email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} optional />
        <TextField label={t("public.dogName")} value={dogName} onChange={(e) => setDogName(e.target.value)} />
        <TextField label={t("public.breed")} value={breed} onChange={(e) => setBreed(e.target.value)} optional />
      </div>
      <TextAreaField label={t("public.notes")} value={notes} onChange={(e) => setNotes(e.target.value)} optional />
      {slot.startMin != null && (
        <p className="text-sm text-muted">
          {fmt.date(slot.date, "long")} {minutesToHHMM(slot.startMin)}
        </p>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}
