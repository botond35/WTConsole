import { collection, doc, query, where } from "firebase/firestore";
import { BedDouble, LogIn, LogOut, Plus, Settings2, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteStay, saveBoardingSettings, saveStay, setStayStatus } from "@wt/data";
import {
  addDays,
  blankStay,
  boardingSettingsSchema,
  canEdit,
  canView,
  DEFAULT_BOARDING_SETTINGS,
  occupancy,
  overbookedNights,
  paths,
  stayDay,
  stayInputSchema,
  stayNights,
  stayTotal,
  todayIn,
  type BoardingSettings,
  type ClientDoc,
  type DogDoc,
  type StayDoc,
  type StayInput,
  type StayStatus,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { FormGroup } from "../../components/DogForm.tsx";
import { db } from "../../firebase.ts";
import { useCollection, useDocument, type WithId } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { fieldErrors } from "../../lib/formErrors.ts";
import { Badge, Button, cx, EmptyState, ErrorNote, Modal, PageHeader, Segmented, SelectField, Spinner, TextAreaField, TextField } from "../../ui/index.tsx";

/**
 * Boarding: who arrives and leaves today, who is in, the next two weeks'
 * occupancy against capacity, and every stay with check-in / check-out.
 */

type Stay = WithId<StayDoc>;
type Tab = "today" | "upcoming" | "past";
const DAYS_AHEAD = 14;
const PAST_DAYS = 60;

export function Stays() {
  const { t } = useTranslation();
  const { bizId, perms, settings, business } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const editable = canEdit(perms, "bookings");
  const fmt = useFmt(business.settings.currency);
  // Stays that ended up to two months ago, plus everything ahead.
  const stays = useCollection<StayDoc>(query(collection(db, paths.stays(bizId)), where("checkOut", ">=", addDays(today, -PAST_DAYS))), `stays:${bizId}:${today}`);
  const cfgDoc = useDocument<BoardingSettings>(doc(db, paths.boardingSettings(bizId)), `boarding-cfg:${bizId}`);
  const cfg = cfgDoc.data ?? DEFAULT_BOARDING_SETTINGS;
  const [tab, setTab] = useState<Tab>("today");
  const [editing, setEditing] = useState<Stay | "new" | null>(null);
  const [cfgOpen, setCfgOpen] = useState(false);

  const sorted = useMemo(() => [...stays.data].sort((a, b) => a.checkIn.localeCompare(b.checkIn) || a.dogName.localeCompare(b.dogName)), [stays.data]);
  const day = stayDay(sorted, today);
  const nights = occupancy(sorted, today, DAYS_AHEAD);
  const past = sorted.filter((s) => s.status === "checked_out" || s.status === "cancelled").reverse();

  return (
    <>
      <PageHeader
        title={t("stays.title")}
        subtitle={t("stays.subtitle", { inHouse: day.inHouse.length, capacity: cfg.capacity })}
        actions={
          <div className="flex gap-2">
            {canEdit(perms, "settings") && (
              <Button variant="ghost" icon={<Settings2 className="size-4" aria-hidden />} onClick={() => setCfgOpen(true)}>
                {t("stays.settings")}
              </Button>
            )}
            {editable && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing("new")}>
                {t("stays.new")}
              </Button>
            )}
          </div>
        }
      />

      <Occupancy nights={nights} capacity={cfg.capacity} today={today} />

      <div className="my-5">
        <Segmented<Tab>
          label={t("stays.title")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "today", label: t("stays.tabs.today"), count: day.arrivals.length + day.departures.length },
            { value: "upcoming", label: `${t("stays.tabs.upcoming")} (${day.upcoming.length})` },
            { value: "past", label: t("stays.tabs.past") },
          ]}
        />
      </div>

      {stays.loading ? (
        <Spinner />
      ) : tab === "today" ? (
        <div className="space-y-6">
          <StayList title={t("stays.arrivals")} stays={day.arrivals} today={today} fmt={fmt} onOpen={setEditing} empty={t("stays.noArrivals")} />
          <StayList title={t("stays.departures")} stays={day.departures} today={today} fmt={fmt} onOpen={setEditing} empty={t("stays.noDepartures")} />
          <StayList
            title={t("stays.inHouse")}
            stays={day.inHouse.filter((s) => !day.departures.includes(s))}
            today={today}
            fmt={fmt}
            onOpen={setEditing}
            empty={t("stays.noneInHouse")}
          />
        </div>
      ) : tab === "upcoming" ? (
        <StayList stays={day.upcoming} today={today} fmt={fmt} onOpen={setEditing} empty={t("stays.noUpcoming")} />
      ) : (
        <StayList stays={past} today={today} fmt={fmt} onOpen={setEditing} empty={t("stays.noPast")} />
      )}

      {editing && <StayModal stay={editing === "new" ? null : editing} all={sorted} cfg={cfg} onClose={() => setEditing(null)} />}
      {cfgOpen && <SettingsModal cfg={cfg} onClose={() => setCfgOpen(false)} />}
    </>
  );
}

function Occupancy({ nights, capacity, today }: { nights: { date: string; count: number }[]; capacity: number; today: string }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  return (
    <section aria-label={t("stays.occupancy")} className="card overflow-x-auto p-4">
      <h2 className="mb-3 text-sm font-semibold">{t("stays.occupancy")}</h2>
      <ol className="flex min-w-max gap-1.5">
        {nights.map((n) => {
          const full = n.count >= capacity;
          const over = n.count > capacity;
          const pct = Math.min(100, Math.round((n.count / capacity) * 100));
          const d = new Date(n.date + "T12:00:00");
          return (
            <li key={n.date} className="flex w-11 flex-col items-center gap-1 text-xs" title={t("stays.nightOf", { date: fmt.date(n.date), count: n.count, capacity })}>
              <span className={cx("font-semibold tabular-nums", over ? "text-red-600" : full ? "text-amber-600" : "")}>{n.count}</span>
              <span className="relative h-16 w-3 overflow-hidden rounded-full bg-subtle">
                <span className={cx("absolute inset-x-0 bottom-0 rounded-full", over ? "bg-red-500" : full ? "bg-amber-500" : "bg-(--accent)")} style={{ height: `${pct}%` }} />
              </span>
              <span className={cx("text-muted", n.date === today && "font-semibold text-(--fg)")}>{d.getDate()}</span>
            </li>
          );
        })}
      </ol>
      <span className="sr-only">{t("stays.capacityIs", { capacity })}</span>
    </section>
  );
}

const statusTone = (s: StayStatus) => (s === "checked_in" ? "green" : s === "reserved" ? "blue" : "gray");

function StayList({
  title,
  stays,
  today,
  fmt,
  onOpen,
  empty,
}: {
  title?: string;
  stays: Stay[];
  today: string;
  fmt: ReturnType<typeof useFmt>;
  onOpen: (s: Stay) => void;
  empty: string;
}) {
  const { t } = useTranslation();
  const { bizId, uid, perms } = useActiveBusiness();
  const editable = canEdit(perms, "bookings");
  const [busy, setBusy] = useState<string | null>(null);
  async function move(s: Stay, status: StayStatus) {
    setBusy(s.id);
    try {
      await setStayStatus(db, { bizId, uid }, s.id, status);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(null);
    }
  }
  return (
    <section>
      {title && <h2 className="mb-2 text-sm font-semibold">{title}</h2>}
      {stays.length === 0 ? (
        title ? (
          <p className="text-sm text-muted">{empty}</p>
        ) : (
          <EmptyState icon={<BedDouble className="size-8" aria-hidden />}>{empty}</EmptyState>
        )
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {stays.map((s) => {
            const late = (s.status === "reserved" && s.checkIn < today) || (s.status === "checked_in" && s.checkOut < today);
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm">
                <button type="button" onClick={() => onOpen(s)} className="min-w-0 flex-1 text-left hover:underline">
                  <span className="font-semibold">{s.dogName}</span>
                  {s.ownerName && <span className="text-muted"> · {s.ownerName}</span>}
                  <span className="block text-xs text-muted">
                    {fmt.date(s.checkIn, "short")} → {fmt.date(s.checkOut, "short")} · {t("stays.nights", { count: stayNights(s) })}
                    {s.run ? ` · ${s.run}` : ""}
                    {s.medication ? ` · 💊 ${t("stays.hasMedication")}` : ""}
                  </span>
                </button>
                {late && <Badge tone="red">{s.status === "reserved" ? t("stays.lateArrival") : t("stays.overstay")}</Badge>}
                <Badge tone={statusTone(s.status)}>{t(`stays.status.${s.status}`)}</Badge>
                {editable && s.status === "reserved" && s.checkIn <= today && (
                  <Button size="sm" loading={busy === s.id} icon={<LogIn className="size-4" aria-hidden />} onClick={() => move(s, "checked_in")}>
                    {t("stays.checkIn")}
                  </Button>
                )}
                {editable && s.status === "checked_in" && (
                  <Button size="sm" variant={s.checkOut <= today ? "primary" : "secondary"} loading={busy === s.id} icon={<LogOut className="size-4" aria-hidden />} onClick={() => move(s, "checked_out")}>
                    {t("stays.checkOut")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function StayModal({ stay, all, cfg, onClose }: { stay: Stay | null; all: Stay[]; cfg: BoardingSettings; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, perms, settings, business } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const fmt = useFmt(business.settings.currency);
  const editable = canEdit(perms, "bookings");
  const showClients = canView(perms, "clients");
  const clients = useCollection<ClientDoc>(showClients ? query(collection(db, paths.clients(bizId))) : null, `stay-clients:${bizId}`);
  const dogs = useCollection<DogDoc>(canView(perms, "dogs") ? query(collection(db, paths.dogs(bizId)), where("status", "==", "active")) : null, `stay-dogs:${bizId}`);
  const [v, setV] = useState<StayInput>(() => (stay ? stripStay(stay) : blankStay(today, cfg.defaultRate)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (p: Partial<StayInput>) => setV((prev) => ({ ...prev, ...p }));

  const clientDogs = dogs.data.filter((d) => v.clientId && d.clientId === v.clientId);
  const over = overbookedNights(all, v, cfg.capacity, stay?.id);
  const valid = stayInputSchema.safeParse(v).success;

  function pickClient(id: string) {
    const c = clients.data.find((x) => x.id === id);
    const own = dogs.data.filter((d) => d.clientId === id);
    const only = own.length === 1 ? own[0] : undefined;
    set({
      clientId: c ? c.id : null,
      ownerName: c?.name ?? v.ownerName,
      ownerPhone: c?.phone ?? v.ownerPhone,
      dogId: only?.id ?? null,
      dogName: only ? only.name : c ? "" : v.dogName,
    });
  }

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setFailed(false);
    try {
      await fn();
      onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
      setBusy(false);
    }
  }

  function save() {
    const r = stayInputSchema.safeParse(v);
    if (!r.success) {
      const e = fieldErrors(r.error.issues);
      if (e.checkOut === "checkout_before_checkin") e.checkOut = t("stays.checkoutBeforeCheckin");
      if (e.checkOut === "stay_too_long") e.checkOut = t("stays.tooLong");
      setErrors(e);
      return;
    }
    setErrors({});
    void run(() => saveStay(db, { bizId, uid }, stay?.id ?? null, r.data, business.settings.currency));
  }

  const status = stay?.status;
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={stay ? stay.dogName : t("stays.new")}
      footer={
        <>
          {stay && editable && (
            <div className="mr-auto flex flex-wrap gap-2">
              {status === "reserved" && (
                <Button variant="ghost" onClick={() => run(() => setStayStatus(db, { bizId, uid }, stay.id, "cancelled"))}>
                  {t("stays.cancel")}
                </Button>
              )}
              {(status === "checked_in" || status === "cancelled") && (
                <Button variant="ghost" icon={<Undo2 className="size-4" aria-hidden />} onClick={() => run(() => setStayStatus(db, { bizId, uid }, stay.id, "reserved"))}>
                  {status === "cancelled" ? t("stays.restore") : t("stays.undoCheckIn")}
                </Button>
              )}
              {status === "checked_out" && (
                <Button variant="ghost" icon={<Undo2 className="size-4" aria-hidden />} onClick={() => run(() => setStayStatus(db, { bizId, uid }, stay.id, "checked_in"))}>
                  {t("stays.undoCheckOut")}
                </Button>
              )}
              {perms.bookings === "edit" && status !== "checked_in" && (
                <Button variant="ghost" className="text-red-600" onClick={() => confirm(t("stays.deleteConfirm")) && run(() => deleteStay(db, { bizId, uid }, stay.id))}>
                  {t("common.delete")}
                </Button>
              )}
            </div>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {editable && (
            <Button loading={busy} onClick={save}>
              {t("common.save")}
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={!editable} className="space-y-7">
        <FormGroup title={t("stays.groups.guest")}>
          {showClients && (
            <SelectField
              label={t("stays.fields.client")}
              value={v.clientId ?? ""}
              onChange={(e) => pickClient(e.target.value)}
              options={[{ value: "", label: t("stays.fields.noClient") }, ...clients.data.map((c) => ({ value: c.id, label: c.name }))]}
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {clientDogs.length > 1 ? (
              <SelectField
                label={t("stays.fields.dog")}
                value={v.dogId ?? ""}
                onChange={(e) => {
                  const d = clientDogs.find((x) => x.id === e.target.value);
                  set({ dogId: d?.id ?? null, dogName: d?.name ?? "" });
                }}
                options={[{ value: "", label: "—" }, ...clientDogs.map((d) => ({ value: d.id, label: d.name }))]}
                error={errors.dogName}
              />
            ) : (
              <TextField label={t("stays.fields.dog")} value={v.dogName} onChange={(e) => set({ dogName: e.target.value, dogId: null })} error={errors.dogName} />
            )}
            <TextField label={t("stays.fields.ownerName")} value={v.ownerName} onChange={(e) => set({ ownerName: e.target.value })} optional />
            <TextField label={t("stays.fields.ownerPhone")} type="tel" value={v.ownerPhone} onChange={(e) => set({ ownerPhone: e.target.value })} optional />
            <TextField label={t("stays.fields.run")} value={v.run} onChange={(e) => set({ run: e.target.value })} optional />
          </div>
        </FormGroup>
        <FormGroup title={t("stays.groups.dates")}>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t("stays.fields.checkIn")} type="date" value={v.checkIn} onChange={(e) => set({ checkIn: e.target.value })} error={errors.checkIn} />
            <TextField label={t("stays.fields.checkOut")} type="date" min={addDays(v.checkIn, 1)} value={v.checkOut} onChange={(e) => set({ checkOut: e.target.value })} error={errors.checkOut} />
            <TextField
              label={t("stays.fields.nightlyRate")}
              type="number"
              inputMode="numeric"
              min={0}
              value={String(v.nightlyRate)}
              onChange={(e) => set({ nightlyRate: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            />
          </div>
          {valid && (
            <p className="text-sm">
              {t("stays.summary", { count: stayNights(v), total: fmt.money(stayTotal(v)) })}
            </p>
          )}
          {valid && over.length > 0 && status !== "cancelled" && (
            <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              {t("stays.overbooked", { count: over.length, dates: over.slice(0, 5).map((d) => fmt.date(d, "short")).join(", "), capacity: cfg.capacity })}
            </p>
          )}
        </FormGroup>
        <FormGroup title={t("stays.groups.care")}>
          <TextAreaField label={t("stays.fields.feeding")} rows={2} value={v.feeding} onChange={(e) => set({ feeding: e.target.value })} placeholder={t("stays.fields.feedingHint")} optional />
          <TextAreaField label={t("stays.fields.medication")} rows={2} value={v.medication} onChange={(e) => set({ medication: e.target.value })} placeholder={t("stays.fields.medicationHint")} optional />
          <TextField label={t("stays.fields.belongings")} value={v.belongings} onChange={(e) => set({ belongings: e.target.value })} placeholder={t("stays.fields.belongingsHint")} optional />
          <TextAreaField label={t("stays.fields.notes")} rows={2} value={v.notes} onChange={(e) => set({ notes: e.target.value })} optional />
        </FormGroup>
      </fieldset>
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}

function stripStay(s: Stay): StayInput {
  const { clientId, dogId, dogName, ownerName, ownerPhone, checkIn, checkOut, run, nightlyRate, feeding, medication, belongings, notes } = s;
  return { clientId, dogId, dogName, ownerName, ownerPhone, checkIn, checkOut, run, nightlyRate, feeding, medication, belongings, notes };
}

function SettingsModal({ cfg, onClose }: { cfg: BoardingSettings; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid } = useActiveBusiness();
  const [capacity, setCapacity] = useState(String(cfg.capacity));
  const [rate, setRate] = useState(String(cfg.defaultRate));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const parsed = boardingSettingsSchema.safeParse({ capacity: Number(capacity), defaultRate: Number(rate) });
  async function save() {
    if (!parsed.success) return;
    setBusy(true);
    setFailed(false);
    try {
      await saveBoardingSettings(db, { bizId, uid }, parsed.data);
      onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t("stays.settings")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={busy} disabled={!parsed.success} onClick={save}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <TextField label={t("stays.fields.capacity")} hint={t("stays.fields.capacityHint")} type="number" inputMode="numeric" min={1} max={500} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
      <TextField label={t("stays.fields.defaultRate")} type="number" inputMode="numeric" min={0} value={rate} onChange={(e) => setRate(e.target.value)} />
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}
