import { collection, query, where } from "firebase/firestore";
import { Camera, Plus, Scissors, Search } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { deleteGrooming, saveGrooming } from "@wt/data";
import {
  addDays,
  canEditGroomingCard,
  canView,
  canWriteGrooming,
  COAT_CONDITIONS,
  dueForGrooming,
  GROOM_BEHAVIOUR,
  groomingDue,
  groomingInputSchema,
  MAX_GROOM_PHOTOS,
  nextGroomingCard,
  paths,
  todayIn,
  type ClientDoc,
  type CoatCondition,
  type DogDoc,
  type GroomBehaviour,
  type GroomingDoc,
  type GroomingInput,
  type MemberDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { FormGroup } from "../../components/DogForm.tsx";
import { ImageList } from "../../components/ImageList.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { fieldErrors } from "../../lib/formErrors.ts";
import { Badge, Button, cx, EmptyState, ErrorNote, Modal, PageHeader, Segmented, SelectField, Spinner, TextAreaField, TextField, type BadgeTone } from "../../ui/index.tsx";

/**
 * Grooming: who is due for their next groom, and every grooming card (one per
 * visit) with before/after photos, coat, behaviour, tools and products. A new
 * card for a dog starts from its last one, so the groomer sees what worked.
 */

type Card = WithId<GroomingDoc>;
type Dog = WithId<DogDoc>;
/** Cards older than this don't matter for "due" (max rhythm is 52 weeks). */
const HISTORY_DAYS = 400;
const DUE_WITHIN = 14;
const SHOWN = 60;

const coatTone: Record<CoatCondition, BadgeTone> = { good: "green", shedding: "blue", tangled: "amber", matted: "red", pelted: "red" };
const behaviourTone: Record<GroomBehaviour, BadgeTone> = { calm: "green", nervous: "amber", difficult: "red", muzzle: "red" };

export function Grooming() {
  const { t } = useTranslation();
  const { bizId, perms, settings, business } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const fmt = useFmt(business.settings.currency);
  const writer = canWriteGrooming(perms);
  const since = addDays(today, -HISTORY_DAYS);
  const cards = useCollection<GroomingDoc>(query(collection(db, paths.groomingRecords(bizId)), where("date", ">=", since)), `grooming:${bizId}:${since}`);
  const dogs = useCollection<DogDoc>(query(collection(db, paths.dogs(bizId)), where("status", "==", "active")), `groom-dogs:${bizId}`);
  const members = useCollection<MemberDoc>(query(collection(db, paths.members(bizId))), `members:${bizId}`);
  const [open, setOpen] = useState<{ card: Card | null; dogId?: string } | null>(null);
  const [term, setTerm] = useState("");
  const q = useDeferredValue(term.trim().toLowerCase());

  const sorted = useMemo(() => [...cards.data].sort((a, b) => b.date.localeCompare(a.date) || b.dogName.localeCompare(a.dogName)), [cards.data]);
  const activeDogs = useMemo(() => new Set(dogs.data.map((d) => d.id)), [dogs.data]);
  // Only dogs still on the books are called back.
  const due = useMemo(() => dueForGrooming(sorted, today, DUE_WITHIN).filter((r) => dogs.loading || activeDogs.has(r.dogId)), [sorted, today, activeDogs, dogs.loading]);
  const shown = useMemo(
    () => (q ? sorted.filter((c) => [c.dogName, c.work, c.notes, c.tools, c.products].join(" ").toLowerCase().includes(q)) : sorted).slice(0, SHOWN),
    [sorted, q],
  );
  const nameOf = (uid: string) => members.data.find((m) => m.id === uid)?.displayName ?? "";

  return (
    <>
      <PageHeader
        title={t("grooming.title")}
        subtitle={due.length ? t("grooming.subtitle", { count: due.length }) : t("grooming.subtitleNone")}
        actions={
          writer && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen({ card: null })}>
              {t("grooming.new")}
            </Button>
          )
        }
      />

      {cards.loading ? (
        <Spinner />
      ) : cards.error ? (
        <ErrorNote>{t("common.error")}</ErrorNote>
      ) : (
        <div className="space-y-8">
          <section>
            <h2 className="mb-2 text-sm font-semibold">{t("grooming.due")}</h2>
            {due.length === 0 ? (
              <p className="text-sm text-muted">{t("grooming.noneDue")}</p>
            ) : (
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {due.map((r) => (
                  <li key={r.dogId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{r.dogName}</span>
                      <span className="block text-xs text-muted">
                        {t("grooming.lastVisit", { date: fmt.date(r.date, "short") })} · {t("grooming.dueOn", { date: fmt.date(r.due, "short") })}
                      </span>
                    </span>
                    {r.due < today ? <Badge tone="red">{t("grooming.overdue")}</Badge> : r.due === today ? <Badge tone="amber">{t("grooming.today")}</Badge> : null}
                    {writer && (
                      <Button size="sm" variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen({ card: null, dogId: r.dogId })}>
                        {t("grooming.newFor")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">{t("grooming.recent")}</h2>
              {sorted.length > 0 && (
                <label className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                  <span className="sr-only">{t("grooming.search")}</span>
                  <input
                    type="search"
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    placeholder={t("grooming.search")}
                    className="min-h-10 w-full rounded-full border border-line bg-surface pl-9 pr-3 text-sm"
                  />
                </label>
              )}
            </div>
            {sorted.length === 0 ? (
              <EmptyState icon={<Scissors className="size-8" aria-hidden />}>{t("grooming.noCards")}</EmptyState>
            ) : shown.length === 0 ? (
              <p className="text-sm text-muted">{t("grooming.noMatch")}</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {shown.map((c) => (
                  <li key={c.id}>
                    <CardTile card={c} groomer={nameOf(c.groomerUid)} onOpen={() => setOpen({ card: c })} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {open && <GroomingModal card={open.card} dogId={open.dogId} dogs={dogs.data} history={sorted} onClose={() => setOpen(null)} />}
    </>
  );
}

function CardTile({ card, groomer, onOpen }: { card: Card; groomer: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const photo = card.after[0] ?? card.before[0];
  const count = card.before.length + card.after.length;
  return (
    <button type="button" onClick={onOpen} className="card flex w-full gap-3 p-3 text-left transition hover:shadow-(--shadow-lift)">
      <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-subtle text-muted">
        {photo ? <img src={photo} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <Scissors className="size-6" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-semibold">{card.dogName}</span>
          <span className="shrink-0 text-xs text-muted">{fmt.date(card.date, "short")}</span>
        </span>
        {card.work && <span className="block truncate text-sm">{card.work}</span>}
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge tone={coatTone[card.coat]}>{t(`grooming.coat.${card.coat}`)}</Badge>
          {card.behaviour !== "calm" && <Badge tone={behaviourTone[card.behaviour]}>{t(`grooming.behaviour.${card.behaviour}`)}</Badge>}
          {count > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Camera className="size-3.5" aria-hidden />
              {count}
            </span>
          )}
          {groomer && <span className="truncate text-xs text-muted">· {groomer}</span>}
        </span>
      </span>
    </button>
  );
}

function GroomingModal({ card, dogId, dogs, history, onClose }: { card: Card | null; dogId?: string; dogs: Dog[]; history: Card[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, perms, settings } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const fmt = useFmt();
  const clients = useCollection<ClientDoc>(canView(perms, "clients") ? query(collection(db, paths.clients(bizId))) : null, `groom-clients:${bizId}`);
  const editable = card ? canEditGroomingCard(perms, uid, card) : canWriteGrooming(perms);

  const lastOf = (id: string) => history.find((c) => c.dogId === id && c.id !== card?.id);
  const startFor = (id: string): GroomingInput | null => {
    const d = dogs.find((x) => x.id === id);
    return d ? nextGroomingCard({ id: d.id, name: d.name, clientId: d.clientId }, today, lastOf(d.id)) : null;
  };
  const [v, setV] = useState<GroomingInput | null>(() => (card ? stripCard(card) : dogId ? startFor(dogId) : null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (p: Partial<GroomingInput>) => setV((prev) => (prev ? { ...prev, ...p } : prev));

  const ownerOf = (d: Dog) => clients.data.find((c) => c.id === d.clientId)?.name;
  const dogOptions = useMemo(
    () =>
      [...dogs]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => {
          const owner = ownerOf(d);
          return { value: d.id, label: owner ? `${d.name} (${owner})` : d.name };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dogs, clients.data],
  );
  const past = v ? history.filter((c) => c.dogId === v.dogId && c.id !== card?.id).slice(0, 3) : [];
  const carried = !card && v && past.length > 0 && (v.tools || v.products);
  const nextDue = v ? groomingDue(v) : null;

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
    const r = groomingInputSchema.safeParse(v);
    if (!r.success) {
      setErrors(fieldErrors(r.error.issues));
      return;
    }
    setErrors({});
    void run(() => saveGrooming(db, { bizId, uid }, card?.id ?? null, r.data));
  }

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={card ? `${card.dogName} · ${fmt.date(card.date, "short")}` : t("grooming.new")}
      footer={
        <>
          {card && editable && (
            <Button variant="ghost" className="mr-auto text-red-600" onClick={() => confirm(t("grooming.deleteConfirm")) && run(() => deleteGrooming(db, { bizId, uid }, card.id))}>
              {t("common.delete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {editable ? t("common.cancel") : t("common.close")}
          </Button>
          {editable && v && (
            <Button loading={busy} onClick={save}>
              {t("common.save")}
            </Button>
          )}
        </>
      }
    >
      {card && !editable && <p className="rounded-xl bg-subtle px-3 py-2 text-sm text-muted">{t("grooming.readOnly")}</p>}
      <fieldset disabled={!editable} className="space-y-7">
        {!card && (
          <FormGroup title={t("grooming.groups.dog")}>
            {dogs.length === 0 ? (
              <p className="text-sm text-muted">{t("grooming.noDogs")}</p>
            ) : (
              <SelectField
                label={t("grooming.fields.dog")}
                value={v?.dogId ?? ""}
                onChange={(e) => {
                  const next = startFor(e.target.value);
                  // Keep what was already typed for this visit when switching dogs.
                  setV(next && v ? { ...next, date: v.date, coat: v.coat, behaviour: v.behaviour, skin: v.skin, notes: v.notes, before: v.before, after: v.after } : next);
                }}
                options={[{ value: "", label: t("grooming.pickDog") }, ...dogOptions]}
                error={errors.dogId}
              />
            )}
          </FormGroup>
        )}

        {v && (
          <>
            {past.length > 0 ? (
              <details className="rounded-2xl border border-line px-4 py-3 text-sm" open={!card}>
                <summary className="cursor-pointer font-semibold">{t("grooming.history")}</summary>
                {carried && <p className="mt-2 text-xs text-muted">{t("grooming.carried")}</p>}
                <ul className="mt-2 space-y-2">
                  {past.map((c) => (
                    <li key={c.id} className="flex gap-3">
                      <span className="w-20 shrink-0 text-muted">{fmt.date(c.date, "short")}</span>
                      <span className="min-w-0">
                        {[c.work, t(`grooming.coat.${c.coat}`), c.behaviour !== "calm" ? t(`grooming.behaviour.${c.behaviour}`) : ""].filter(Boolean).join(" · ")}
                        {c.notes && <span className="block text-muted">{c.notes}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              !card && <p className="text-sm text-muted">{t("grooming.noHistory")}</p>
            )}

            <FormGroup title={t("grooming.groups.visit")}>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label={t("grooming.fields.date")} type="date" max={addDays(today, 1)} value={v.date} onChange={(e) => set({ date: e.target.value })} error={errors.date} />
                <TextField
                  label={t("grooming.fields.nextWeeks")}
                  hint={nextDue ? t("grooming.nextDue", { date: fmt.date(nextDue) }) : t("grooming.nextHint")}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={52}
                  value={String(v.nextWeeks)}
                  onChange={(e) => set({ nextWeeks: Math.min(52, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
                />
              </div>
              <TextField label={t("grooming.fields.work")} placeholder={t("grooming.fields.workHint")} value={v.work} onChange={(e) => set({ work: e.target.value })} error={errors.work} optional />
              <Choice label={t("grooming.fields.coat")} value={v.coat} options={COAT_CONDITIONS} labelOf={(o) => t(`grooming.coat.${o}`)} onChange={(coat) => set({ coat })} />
              <Choice label={t("grooming.fields.behaviour")} value={v.behaviour} options={GROOM_BEHAVIOUR} labelOf={(o) => t(`grooming.behaviour.${o}`)} onChange={(behaviour) => set({ behaviour })} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label={t("grooming.fields.tools")} placeholder={t("grooming.fields.toolsHint")} value={v.tools} onChange={(e) => set({ tools: e.target.value })} optional />
                <TextField label={t("grooming.fields.products")} placeholder={t("grooming.fields.productsHint")} value={v.products} onChange={(e) => set({ products: e.target.value })} optional />
              </div>
            </FormGroup>

            <FormGroup title={t("grooming.groups.photos")}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-sm font-medium">{t("grooming.fields.before")}</p>
                  {editable ? (
                    <ImageList bizId={bizId} folder="grooming" private images={v.before} max={MAX_GROOM_PHOTOS} onChange={(before) => set({ before })} />
                  ) : (
                    <Photos urls={v.before} />
                  )}
                </div>
                <div>
                  <p className="mb-1.5 text-sm font-medium">{t("grooming.fields.after")}</p>
                  {editable ? (
                    <ImageList bizId={bizId} folder="grooming" private images={v.after} max={MAX_GROOM_PHOTOS} onChange={(after) => set({ after })} />
                  ) : (
                    <Photos urls={v.after} />
                  )}
                </div>
              </div>
            </FormGroup>

            <FormGroup title={t("grooming.groups.health")}>
              <TextAreaField label={t("grooming.fields.skin")} rows={2} value={v.skin} onChange={(e) => set({ skin: e.target.value })} error={errors.skin} optional />
              <TextAreaField label={t("grooming.fields.notes")} rows={3} value={v.notes} onChange={(e) => set({ notes: e.target.value })} error={errors.notes} optional />
            </FormGroup>
          </>
        )}
      </fieldset>
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}

function Choice<T extends string>({ label, value, options, labelOf, onChange }: { label: string; value: T; options: readonly T[]; labelOf: (o: T) => string; onChange: (v: T) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <Segmented<T> label={label} value={value} onChange={onChange} options={options.map((o) => ({ value: o, label: labelOf(o) }))} />
    </div>
  );
}

function Photos({ urls }: { urls: string[] }) {
  if (!urls.length) return <p className="text-sm text-muted">—</p>;
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {urls.map((u) => (
        <a key={u} href={u} target="_blank" rel="noreferrer" className={cx("block aspect-square overflow-hidden rounded-xl bg-subtle")}>
          <img src={u} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        </a>
      ))}
    </div>
  );
}

function stripCard(c: Card): GroomingInput {
  const { dogId, clientId, dogName, date, work, coat, behaviour, tools, products, skin, notes, before, after, nextWeeks } = c;
  return { dogId, clientId, dogName, date, work, coat, behaviour, tools, products, skin, notes, before, after, nextWeeks };
}
