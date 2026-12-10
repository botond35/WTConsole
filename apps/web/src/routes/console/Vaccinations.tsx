import { collection, doc, orderBy, query, where } from "firebase/firestore";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Link2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Pill,
  Plus,
  Printer,
  ScanSearch,
  Search,
  Syringe,
  UserRoundCog,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import {
  changeOwner,
  deleteTreatment,
  deleteVaccination,
  revokeVaccinationShare,
  saveBook,
  saveMedicine,
  saveTreatment,
  saveVaccination,
  setShareOwner,
  setVaccinationShareExpiry,
  shareDog,
  shareVaccinationBook,
  type BookCtx,
} from "@wt/data";
import {
  bookInputSchema,
  canEdit,
  canView,
  CERT_STATUS,
  checkTreatment,
  checkVaccination,
  dogVaxSummary,
  dueItems,
  MEDICINE_TREATMENTS,
  ownerChangeInputSchema,
  paths,
  SHARE_EXPIRY_DAYS,
  suggestNextDue,
  suggestValidUntil,
  todayIn,
  TREATMENT_INTERVAL_MONTHS,
  TREATMENT_TYPES,
  treatmentInputSchema,
  VACCINE_VALIDITY_MONTHS,
  VACCINES,
  vaccinationInputSchema,
  withDogDefaults,
  type BookInput,
  type Check as CheckItem,
  type ClientDoc,
  type DogDoc,
  type MedicineInput,
  type MedicineTreatment,
  type OwnerChangeDoc,
  type OwnerChangeInput,
  type ShareOwner,
  type TreatmentDoc,
  type TreatmentInput,
  type VaccinationDoc,
  type VaccinationInput,
  type VaccinationShareDoc,
  type VaxStatus,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { DogModal, FormGroup } from "../../components/DogForm.tsx";
import { MedicinePicker } from "../../components/MedicinePicker.tsx";
import { downloadQr, QrCode } from "../../components/QrCode.tsx";
import {
  BookFacts,
  BookSection,
  CalendarAllButton,
  CertBadge,
  Disclaimer,
  DogFacts,
  DueList,
  TreatmentTable,
  VaccinationTable,
  VaxStatusBadge,
} from "../../components/VaxBook.tsx";
import { db } from "../../firebase.ts";
import { useCollection, useDocument, type WithId } from "../../lib/firestore.ts";
import { codeText, fieldErrors } from "../../lib/formErrors.ts";
import { useFmt } from "../../lib/format.ts";
import { useMedicineLibrary } from "../../lib/medicines.ts";
import { Button, EmptyState, ErrorNote, Modal, PageHeader, Segmented, SelectField, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";

type Dog = WithId<DogDoc>;
type Vax = WithId<VaccinationDoc>;
type Treat = WithId<TreatmentDoc>;
type Client = WithId<ClientDoc>;

function useToday() {
  const { settings } = useActiveBusiness();
  return todayIn(settings.timeZone);
}

/** Clients, only for people who may see them (owner data is personal data). */
function useClients() {
  const { bizId, perms } = useActiveBusiness();
  const clients = useCollection<ClientDoc>(canView(perms, "clients") ? query(collection(db, paths.clients(bizId)), orderBy("name")) : null, `vax-clients:${bizId}`);
  return { list: clients.data, byId: useMemo(() => new Map(clients.data.map((c) => [c.id, c])), [clients.data]) };
}

/* ── Overview: every dog and whether its book is in order ──────────────── */

type Filter = "all" | Exclude<VaxStatus, "ok">;

export function Vaccinations() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId } = useActiveBusiness();
  const today = useToday();
  const dogs = useCollection<DogDoc>(query(collection(db, paths.dogs(bizId)), orderBy("name")), `vax-dogs:${bizId}`);
  const vax = useCollection<VaccinationDoc>(query(collection(db, paths.vaccinations(bizId))), `vax-all:${bizId}`);
  const treat = useCollection<TreatmentDoc>(query(collection(db, paths.treatments(bizId))), `treat-all:${bizId}`);
  const clients = useClients();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const rows = useMemo(() => {
    const group = <E extends { dogId: string }>(xs: E[]) => {
      const m = new Map<string, E[]>();
      for (const x of xs) m.set(x.dogId, [...(m.get(x.dogId) ?? []), x]);
      return m;
    };
    const v = group(vax.data);
    const tr = group(treat.data);
    return dogs.data
      .filter((d) => d.status !== "deceased")
      .map((d) => ({
        dog: d,
        owner: d.clientId ? (clients.byId.get(d.clientId)?.name ?? "") : "",
        ...dogVaxSummary(v.get(d.id) ?? [], tr.get(d.id) ?? [], today),
      }));
  }, [dogs.data, vax.data, treat.data, clients.byId, today]);

  const counts = { overdue: 0, due_soon: 0, none: 0 };
  for (const r of rows) if (r.status !== "ok") counts[r.status]++;

  const term = q.trim().toLowerCase();
  const list = rows
    .filter((r) => filter === "all" || r.status === filter)
    .filter((r) => !term || [r.dog.name, r.dog.breed, r.dog.microchip, r.owner].join(" ").toLowerCase().includes(term));

  return (
    <>
      <PageHeader
        title={t("vax.title")}
        subtitle={t("vax.subtitle")}
        actions={
          <>
            <Link to="/console/reminders" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-5 text-sm font-semibold hover:bg-subtle">
              <Bell className="size-4" aria-hidden /> {t("reminders.title")}
            </Link>
            <Link to="/console/medicines" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-5 text-sm font-semibold hover:bg-subtle">
              <Pill className="size-4" aria-hidden /> {t("medicines.title")}
            </Link>
            <a href="/chip" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-5 text-sm font-semibold hover:bg-subtle">
              <ScanSearch className="size-4" aria-hidden /> {t("vax.chip.link")}
            </a>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented<Filter>
          label={t("vax.title")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("vax.filters.all") },
            { value: "overdue", label: t("vax.filters.overdue"), count: counts.overdue },
            { value: "due_soon", label: t("vax.filters.due_soon"), count: counts.due_soon },
            { value: "none", label: t("vax.filters.none") },
          ]}
        />
        <label className="relative block md:w-80">
          <span className="sr-only">{t("common.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-9" placeholder={t("vax.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {dogs.loading || vax.loading || treat.loading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Syringe className="size-8" aria-hidden />} action={<Link className="text-sm font-semibold underline" to="/console/clients">{t("nav.clients")}</Link>}>
          {t("vax.empty")}
        </EmptyState>
      ) : list.length === 0 ? (
        <EmptyState icon={<Search className="size-8" aria-hidden />}>{t("vax.noMatch")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {list.map((r) => (
            <li key={r.dog.id}>
              <Link to={`/console/vaccinations/${r.dog.id}`} className="flex items-center gap-3 px-4 py-3 first:rounded-t-2xl last:rounded-b-2xl hover:bg-subtle">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle">
                  <Syringe className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.dog.name}</span>
                  <span className="block truncate text-sm text-muted">
                    {[r.owner, r.dog.breed, r.dog.microchip || t("vax.noChip")].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="hidden text-right text-sm sm:block">
                  {r.nextDue && (
                    <>
                      <span className="block text-xs text-muted">{t("vax.nextDue")}</span>
                      <span className="tabular-nums">{fmt.date(r.nextDue)}</span>
                    </>
                  )}
                </span>
                <span className="flex w-36 flex-col items-end gap-1">
                  <VaxStatusBadge status={r.status} />
                  {r.status !== "none" && r.rabies === "none" && <span className="text-right text-xs text-red-600 dark:text-red-400">{t("vax.rabiesMissing")}</span>}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ── One dog's book ────────────────────────────────────────────────────── */

type Editing =
  | { kind: "vaccination"; entry: Vax | null }
  | { kind: "treatment"; entry: Treat | null }
  | { kind: "book" | "dog" | "owner" | "share" }
  | null;

function pickVax(v: Vax): VaccinationInput {
  const { dogId, vaccine, product, manufacturer, batchNumber, productExpiry, date, validUntil, hologramNo, vetName, vetLicense, notes } = v;
  return { dogId, vaccine, product, manufacturer, batchNumber, productExpiry: productExpiry ?? "", date, validUntil, hologramNo: hologramNo ?? "", vetName, vetLicense, notes };
}
function pickTreat(v: Treat): TreatmentInput {
  const { dogId, type, date, product, dosage, nextDue, vetName, notes } = v;
  return { dogId, type, date, product, dosage, nextDue, vetName, notes };
}

function bookCtx(dog: Dog, vaccinations: Vax[], treatments: Treat[], bizId: string, uid: string, businessName: string): BookCtx {
  const d = withDogDefaults(dog);
  return {
    bizId,
    uid,
    businessName,
    dog: { id: dog.id, ...shareDog(d), book: d.book, vaxShareToken: dog.vaxShareToken ?? null },
    vaccinations: vaccinations.map((e) => ({ ...pickVax(e), id: e.id })),
    treatments: treatments.map((e) => ({ ...pickTreat(e), id: e.id })),
  };
}

const shareOwnerOf = (c: Client): ShareOwner => ({ name: c.name, address: c.address, phone: c.phone, email: c.email });

export function VaccinationBook() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { dogId = "" } = useParams();
  const { bizId, uid, business, perms } = useActiveBusiness();
  const today = useToday();
  const dogs = useCollection<DogDoc>(query(collection(db, paths.dogs(bizId))), `vax-dogs-all:${bizId}`);
  const vax = useCollection<VaccinationDoc>(query(collection(db, paths.vaccinations(bizId)), where("dogId", "==", dogId)), `vax-dog:${bizId}:${dogId}`);
  const treat = useCollection<TreatmentDoc>(query(collection(db, paths.treatments(bizId)), where("dogId", "==", dogId)), `treat-dog:${bizId}:${dogId}`);
  const history = useCollection<OwnerChangeDoc>(
    canView(perms, "dogs") ? query(collection(db, paths.ownerChanges(bizId)), where("dogId", "==", dogId)) : null,
    `owners-dog:${bizId}:${dogId}`,
  );
  const clients = useClients();
  const [editing, setEditing] = useState<Editing>(null);
  const editable = canEdit(perms, "vaccinations");
  const seesClients = canView(perms, "clients");
  const dog = dogs.data.find((d) => d.id === dogId) ?? null;
  const shareToken = dog?.vaxShareToken ?? null;
  const share = useDocument<VaccinationShareDoc>(shareToken ? doc(db, paths.vaccinationShare(shareToken)) : null, `vax-share:${shareToken}`);
  const shareUrl = shareToken && share.data && shareLive(share.data) ? shareLink(shareToken) : "";

  if (dogs.loading || vax.loading || treat.loading) return <Spinner />;
  if (!dog) {
    return (
      <EmptyState icon={<Syringe className="size-8" aria-hidden />} action={<Link className="text-sm font-semibold underline" to="/console/vaccinations">{t("vax.back")}</Link>}>
        {t("vax.dogNotFound")}
      </EmptyState>
    );
  }

  const d = withDogDefaults(dog);
  const sd = shareDog(d);
  const ctx = bookCtx(dog, vax.data, treat.data, bizId, uid, business.name);
  const items = dueItems(vax.data, treat.data, today);
  const summary = dogVaxSummary(vax.data, treat.data, today);
  const owner = dog.clientId ? clients.byId.get(dog.clientId) : undefined;
  const close = () => setEditing(null);

  return (
    <>
      <Link to="/console/vaccinations" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> {t("vax.back")}
      </Link>

      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">{t("vax.book")}</p>
          <h1 className="text-[1.9rem] font-semibold leading-tight tracking-[-0.03em]">{dog.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            <VaxStatusBadge status={summary.status} />
            {d.book && <CertBadge status={d.book.status} />}
            <span className="font-mono">{d.microchip || t("vax.noChip")}</span>
          </div>
          <p className="mt-1 hidden text-xs print:block">
            {business.name} · {t("vax.printedAt", { date: fmt.date(today) })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
            {t("vax.pdf")}
          </Button>
          {editable && (
            <Button variant="secondary" icon={<Link2 className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "share" })}>
              {t("vax.share")}
            </Button>
          )}
          {editable && (
            <Button variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "treatment", entry: null })}>
              {t("vax.addTreatment")}
            </Button>
          )}
          {editable && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "vaccination", entry: null })}>
              {t("vax.addVaccination")}
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-10">
        <Disclaimer />

        {/* Dog + document */}
        <div className="grid gap-10 lg:grid-cols-3">
          <BookSection
            className="lg:col-span-2"
            title={t("vax.sections.dog")}
            action={
              canEdit(perms, "dogs") && (
                <Button size="sm" variant="ghost" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "dog" })}>
                  {t("vax.dog.edit")}
                </Button>
              )
            }
          >
            <DogFacts dog={sd} />
          </BookSection>
          <BookSection
            title={t("vax.sections.document")}
            action={
              editable &&
              d.book && (
                <Button size="sm" variant="ghost" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "book" })}>
                  {t("common.edit")}
                </Button>
              )
            }
          >
            {d.book ? (
              <BookFacts book={d.book} />
            ) : (
              <div className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">
                <p>{t("vax.doc.missing")}</p>
                {editable && (
                  <Button size="sm" variant="secondary" className="mt-3 print:hidden" icon={<FileText className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "book" })}>
                    {t("vax.doc.add")}
                  </Button>
                )}
              </div>
            )}
          </BookSection>
        </div>

        {/* Coming up + owner */}
        <div className="grid gap-10 lg:grid-cols-3">
          <BookSection className="lg:col-span-2" title={t("vax.sections.due")} action={<CalendarAllButton items={items} dogName={dog.name} />}>
            <DueList items={items} today={today} dogName={dog.name} />
          </BookSection>
          <BookSection
            title={t("vax.sections.owner")}
            action={
              canEdit(perms, "dogs") &&
              seesClients && (
                <Button size="sm" variant="ghost" icon={<UserRoundCog className="size-4" aria-hidden />} onClick={() => setEditing({ kind: "owner" })}>
                  {t("vax.ownerCard.change")}
                </Button>
              )
            }
          >
            <OwnerPanel owner={owner} hasOwner={!!dog.clientId} seesClients={seesClients} history={history.data} clients={clients.byId} />
          </BookSection>
        </div>

        <BookSection title={t("vax.sections.vaccinations")}>
          <VaccinationTable rows={vax.data} today={today} onClick={editable ? (entry) => setEditing({ kind: "vaccination", entry }) : undefined} />
        </BookSection>

        <BookSection title={t("vax.sections.treatments")}>
          <TreatmentTable rows={treat.data} today={today} onClick={editable ? (entry) => setEditing({ kind: "treatment", entry }) : undefined} />
        </BookSection>

        {/* printed copy: QR to the live online book */}
        {shareUrl && (
          <div className="hidden break-inside-avoid items-center gap-4 print:flex">
            <QrCode value={shareUrl} label={t("vax.shareQr")} className="size-28" />
            <p className="text-xs">
              {t("vax.shareQrHint")}
              <br />
              <span className="font-mono">{shareUrl}</span>
            </p>
          </div>
        )}
      </div>

      {editing?.kind === "vaccination" && <VaccinationModal dog={dog} ctx={ctx} entries={vax.data} entry={editing.entry} onClose={close} />}
      {editing?.kind === "treatment" && <TreatmentModal dog={dog} ctx={ctx} entry={editing.entry} onClose={close} />}
      {editing?.kind === "book" && <BookModal ctx={ctx} onClose={close} />}
      {editing?.kind === "dog" && <DogModal clientId={dog.clientId} dog={dog} allDogs={dogs.data} onClose={close} />}
      {editing?.kind === "owner" && <OwnerChangeModal dog={dog} clients={clients.list} onClose={close} />}
      {editing?.kind === "share" && <ShareModal ctx={ctx} owner={owner} share={share.data ?? null} onClose={close} />}
    </>
  );
}

/* ── Owner (tartó) ─────────────────────────────────────────────────────── */

function OwnerPanel({
  owner,
  hasOwner,
  seesClients,
  history,
  clients,
}: {
  owner: Client | undefined;
  hasOwner: boolean;
  seesClients: boolean;
  history: OwnerChangeDoc[];
  clients: Map<string, Client>;
}) {
  const { t } = useTranslation();
  const fmt = useFmt();
  if (!seesClients) return <p className="text-sm text-muted">{t("vax.ownerCard.hidden")}</p>;
  const name = (id: string | null) => (id ? (clients.get(id)?.name ?? t("vax.ownerCard.deletedClient")) : t("vax.ownerCard.nobody"));
  const sorted = [...history].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="space-y-5 text-sm">
      {owner ? (
        <div className="space-y-1.5">
          <p className="font-semibold">{owner.name}</p>
          {owner.phone && (
            <a href={`tel:${owner.phone.replace(/\s/g, "")}`} className="flex items-center gap-2 text-muted hover:text-fg">
              <Phone className="size-4" aria-hidden /> {owner.phone}
            </a>
          )}
          {owner.email && (
            <a href={`mailto:${owner.email}`} className="flex items-center gap-2 break-all text-muted hover:text-fg">
              <Mail className="size-4 shrink-0" aria-hidden /> {owner.email}
            </a>
          )}
          {owner.address && (
            <p className="flex items-start gap-2 text-muted">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {owner.address}
            </p>
          )}
        </div>
      ) : (
        <p className="text-muted">{hasOwner ? t("vax.ownerCard.deletedClient") : t("vax.ownerCard.none")}</p>
      )}
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{t("vax.ownerCard.history")}</h3>
        {sorted.length === 0 ? (
          <p className="text-muted">{t("vax.ownerCard.noHistory")}</p>
        ) : (
          <ol className="space-y-2 border-l border-line pl-4">
            {sorted.map((h, i) => (
              <li key={i}>
                <span className="block text-xs text-muted">{fmt.date(h.date)}</span>
                <span className="block">{t("vax.ownerCard.fromTo", { from: name(h.fromClientId), to: name(h.toClientId) })}</span>
                {h.note && <span className="block text-xs text-muted">{h.note}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className="text-xs text-muted print:hidden">{t("vax.ownerCard.gdpr")}</p>
    </div>
  );
}

function OwnerChangeModal({ dog, clients, onClose }: { dog: Dog; clients: Client[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid } = useActiveBusiness();
  const today = useToday();
  const options = clients.filter((c) => c.id !== dog.clientId);
  const [v, setV] = useState<OwnerChangeInput>({ toClientId: options[0]?.id ?? "", date: today, note: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    const r = ownerChangeInputSchema.safeParse(v);
    const errs = r.success ? {} : fieldErrors(r.error.issues);
    if (v.date > today) errs.date = codeText("date_in_future");
    if (!r.success || Object.keys(errs).length) return setErrors(errs);
    setBusy(true);
    setFailed(false);
    try {
      await changeOwner(db, { bizId, uid }, { id: dog.id, clientId: dog.clientId, vaxShareToken: dog.vaxShareToken }, r.data);
      onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t("vax.ownerCard.changeTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy} disabled={!options.length}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      {options.length === 0 ? (
        <p className="text-sm text-muted">
          {t("vax.ownerCard.addClientFirst")}{" "}
          <Link to="/console/clients" className="font-semibold underline">
            {t("nav.clients")}
          </Link>
        </p>
      ) : (
        <>
          <SelectField
            label={t("vax.ownerCard.newOwner")}
            value={v.toClientId}
            onChange={(e) => setV({ ...v, toClientId: e.target.value })}
            options={options.map((c) => ({ value: c.id, label: c.phone ? `${c.name} · ${c.phone}` : c.name }))}
            error={errors.toClientId}
          />
          <TextField label={t("vax.ownerCard.date")} type="date" max={today} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} error={errors.date} />
          <TextAreaField label={t("vax.ownerCard.note")} rows={2} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} optional />
          <p className="text-xs text-muted">{t("vax.ownerCard.changeHint")}</p>
        </>
      )}
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}

/* ── Shared form plumbing ──────────────────────────────────────────────── */

function Warnings({ items }: { items: CheckItem[] }) {
  const { t } = useTranslation();
  if (!items.length) return null;
  return (
    <div role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <p className="mb-1 flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-4" aria-hidden /> {t("vax.checks.warningsTitle")}
      </p>
      <ul className="list-disc space-y-0.5 pl-6">
        {items.map((w) => (
          <li key={w.code}>{t(`vax.checks.${w.code}`)}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The product library for the entry forms, plus "save what I typed to the
 * library" for people who may edit it.
 */
function useProductLibrary() {
  const { bizId, uid, perms } = useActiveBusiness();
  const lib = useMedicineLibrary();
  const add = canEdit(perms, "vaccinations")
    ? async (m: Pick<MedicineInput, "name" | "manufacturer" | "kind" | "vaccine" | "treatments">) => {
        await saveMedicine(db, bizId, uid, null, { form: m.kind === "vaccine" ? "injection" : "tablet", ingredients: "", intervalMonths: 0, notes: "", ...m });
      }
    : undefined;
  return { items: lib.items, add };
}

/**
 * Save flow for an entry form: schema errors and dog-dependent errors block;
 * warnings are shown once and the second click saves anyway.
 */
function useEntryForm() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [warnings, setWarnings] = useState<CheckItem[]>([]);
  const [acked, setAcked] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit<I>(
    parsed: { success: true; data: I } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } },
    check: (data: I) => { errors: CheckItem[]; warnings: CheckItem[] },
    write: (data: I) => Promise<unknown>,
    onDone: () => void,
  ) {
    const errs = parsed.success ? {} : fieldErrors(parsed.error.issues);
    const checked = parsed.success ? check(parsed.data) : { errors: [], warnings: [] };
    for (const e of checked.errors) errs[e.field] ??= codeText(e.code);
    setErrors(errs);
    if (!parsed.success || Object.keys(errs).length) return;
    const key = checked.warnings.map((w) => w.code).join(",");
    setWarnings(checked.warnings);
    if (key && key !== acked) {
      setAcked(key);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await write(parsed.data);
      onDone();
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove(fn: () => Promise<unknown>, onDone: () => void) {
    setBusy(true);
    try {
      await fn();
      onDone();
    } catch (e) {
      console.error(e);
      setFailed(true);
      setBusy(false);
    }
  }

  return { errors, warnings, needsAck: warnings.length > 0 && acked === warnings.map((w) => w.code).join(","), busy, failed, submit, remove };
}

function EntryFooter({ onClose, onSave, onDelete, busy, needsAck }: { onClose: () => void; onSave: () => void; onDelete?: () => void; busy: boolean; needsAck: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      {onDelete && (
        <Button variant="ghost" className="mr-auto text-red-600" onClick={onDelete} disabled={busy}>
          {t("common.delete")}
        </Button>
      )}
      <Button variant="ghost" onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button onClick={onSave} loading={busy}>
        {needsAck ? t("vax.checks.saveAnyway") : t("common.save")}
      </Button>
    </>
  );
}

/* ── Vaccination form ──────────────────────────────────────────────────── */

function VaccinationModal({ dog, ctx, entries, entry, onClose }: { dog: Dog; ctx: BookCtx; entries: Vax[]; entry: Vax | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { perms } = useActiveBusiness();
  const today = useToday();
  const d = withDogDefaults(dog);
  // Prefill the vet from the latest shot, or the book's issuer: usually the same practice.
  const last = [...entries].sort((a, b) => b.date.localeCompare(a.date))[0];
  const rabiesBefore = (date: string) => entries.filter((e) => e.vaccine === "rabies" && e.id !== entry?.id && e.date < date).length;
  const [v, setV] = useState<VaccinationInput>(() =>
    entry
      ? pickVax(entry)
      : {
          dogId: dog.id,
          vaccine: "rabies",
          product: "",
          manufacturer: "",
          batchNumber: "",
          productExpiry: "",
          date: today,
          validUntil: suggestValidUntil("rabies", today, rabiesBefore(today)),
          hologramNo: "",
          vetName: last?.vetName ?? d.book?.issuerName ?? "",
          vetLicense: last?.vetLicense ?? d.book?.issuerLicense ?? "",
          notes: "",
        },
  );
  // Keep calculating "valid until" until the user types their own.
  const [auto, setAuto] = useState(!entry);
  const form = useEntryForm();
  const library = useProductLibrary();
  const firstRabies = v.vaccine === "rabies" && rabiesBefore(v.date) === 0;

  function set(p: Partial<VaccinationInput>) {
    setV((prev) => {
      const next = { ...prev, ...p };
      if (auto && (p.vaccine || p.date)) next.validUntil = suggestValidUntil(next.vaccine, next.date, rabiesBefore(next.date));
      return next;
    });
  }

  const save = () =>
    form.submit(
      vaccinationInputSchema.safeParse(v),
      (data) => checkVaccination(data, d, today),
      (data) => saveVaccination(db, ctx, entry?.id ?? null, data),
      onClose,
    );

  const e = form.errors;
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={entry ? t("vax.editVaccination") : t("vax.addVaccination")}
      footer={
        <EntryFooter
          onClose={onClose}
          onSave={save}
          busy={form.busy}
          needsAck={form.needsAck}
          onDelete={entry && perms.vaccinations === "edit" ? () => confirm(t("common.confirmDelete")) && form.remove(() => deleteVaccination(db, ctx, entry.id), onClose) : undefined}
        />
      }
    >
      <div className="space-y-7">
        <FormGroup title={t("vax.sections.vaccinations")}>
          <SelectField
            label={t("vax.fields.vaccine")}
            value={v.vaccine}
            onChange={(ev) => set({ vaccine: ev.target.value as VaccinationInput["vaccine"] })}
            options={VACCINES.map((x) => ({ value: x, label: x === "rabies" ? `${t(`vax.vaccines.${x}`)} (${t("vax.mandatory")})` : t(`vax.vaccines.${x}`) }))}
            error={e.vaccine}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t("vax.fields.date")} type="date" max={today} min={d.birthDate || undefined} value={v.date} onChange={(ev) => set({ date: ev.target.value })} error={e.date} />
            <TextField
              label={t("vax.fields.validUntil")}
              type="date"
              min={v.date}
              value={v.validUntil}
              hint={firstRabies ? t("vax.fields.validUntilFirstRabies") : auto ? t("vax.fields.validUntilAuto", { months: VACCINE_VALIDITY_MONTHS[v.vaccine] }) : undefined}
              onChange={(ev) => {
                setAuto(false);
                setV({ ...v, validUntil: ev.target.value });
              }}
              error={e.validUntil}
            />
          </div>
        </FormGroup>

        <FormGroup title={t("vax.fields.groupProduct")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <MedicinePicker
              label={t("vax.fields.product")}
              placeholder={t("vax.fields.productSearch")}
              value={v.product}
              onChange={(product) => set({ product })}
              onPick={(m) => set({ product: m.name, manufacturer: m.manufacturer || v.manufacturer, ...(m.vaccine ? { vaccine: m.vaccine } : {}) })}
              items={library.items}
              filter={{ kind: "vaccine" }}
              error={e.product}
              onAddToLibrary={library.add && ((name) => library.add!({ name, manufacturer: v.manufacturer.trim(), kind: "vaccine", vaccine: v.vaccine, treatments: [] }))}
            />
            <TextField label={t("vax.fields.manufacturer")} value={v.manufacturer} onChange={(ev) => set({ manufacturer: ev.target.value })} optional />
            <TextField label={t("vax.fields.batchNumber")} autoComplete="off" value={v.batchNumber} onChange={(ev) => set({ batchNumber: ev.target.value })} error={e.batchNumber} />
            <TextField label={t("vax.fields.productExpiry")} type="date" value={v.productExpiry} onChange={(ev) => set({ productExpiry: ev.target.value })} error={e.productExpiry} optional />
          </div>
          <TextField
            label={t("vax.fields.hologramNo")}
            autoComplete="off"
            className="font-mono"
            value={v.hologramNo}
            onChange={(ev) => set({ hologramNo: ev.target.value.toUpperCase() })}
            hint={t("vax.fields.hologramHint")}
            error={e.hologramNo}
            optional={v.vaccine !== "rabies"}
          />
        </FormGroup>

        <FormGroup title={t("vax.fields.groupVet")}>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <TextField label={t("vax.fields.vetName")} value={v.vetName} onChange={(ev) => set({ vetName: ev.target.value })} error={e.vetName} />
            <TextField label={t("vax.fields.vetLicense")} value={v.vetLicense} onChange={(ev) => set({ vetLicense: ev.target.value })} error={e.vetLicense} />
          </div>
          <TextAreaField label={t("vax.fields.notes")} rows={2} value={v.notes} onChange={(ev) => set({ notes: ev.target.value })} optional />
        </FormGroup>

        <Warnings items={form.warnings} />
        {form.failed && <ErrorNote>{t("common.error")}</ErrorNote>}
      </div>
    </Modal>
  );
}

/* ── Treatment form ────────────────────────────────────────────────────── */

function TreatmentModal({ dog, ctx, entry, onClose }: { dog: Dog; ctx: BookCtx; entry: Treat | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { perms } = useActiveBusiness();
  const today = useToday();
  const d = withDogDefaults(dog);
  const [v, setV] = useState<TreatmentInput>(() =>
    entry ? pickTreat(entry) : { dogId: dog.id, type: "deworming", date: today, product: "", dosage: "", nextDue: suggestNextDue("deworming", today), vetName: "", notes: "" },
  );
  const [auto, setAuto] = useState(!entry);
  // The picked product's own repeat interval (Bravecto: 3 months…); 0 = the type's default.
  const [interval, setProductInterval] = useState(0);
  const form = useEntryForm();
  const library = useProductLibrary();

  function set(p: Partial<TreatmentInput>, productInterval = p.type || p.product !== undefined ? 0 : interval) {
    setProductInterval(productInterval);
    setV((prev) => {
      const next = { ...prev, ...p };
      if (next.type === "allergy") next.nextDue = "";
      else if (auto && (p.type || p.date || p.product !== undefined)) next.nextDue = suggestNextDue(next.type, next.date, productInterval);
      return next;
    });
  }

  const save = () =>
    form.submit(
      treatmentInputSchema.safeParse(v),
      (data) => checkTreatment(data, d, today),
      (data) => saveTreatment(db, ctx, entry?.id ?? null, data),
      onClose,
    );

  const e = form.errors;
  const medicine = (MEDICINE_TREATMENTS as readonly string[]).includes(v.type);
  const months = interval || TREATMENT_INTERVAL_MONTHS[v.type];
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={entry ? t("vax.editTreatment") : t("vax.addTreatment")}
      footer={
        <EntryFooter
          onClose={onClose}
          onSave={save}
          busy={form.busy}
          needsAck={form.needsAck}
          onDelete={entry && perms.vaccinations === "edit" ? () => confirm(t("common.confirmDelete")) && form.remove(() => deleteTreatment(db, ctx, entry.id), onClose) : undefined}
        />
      }
    >
      <div className="space-y-5">
        <SelectField
          label={t("vax.fields.type")}
          value={v.type}
          onChange={(ev) => set({ type: ev.target.value as TreatmentInput["type"] })}
          options={TREATMENT_TYPES.map((x) => ({ value: x, label: t(`vax.treatmentTypes.${x}`) }))}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t("vax.fields.treatmentDate")} type="date" max={today} min={d.birthDate || undefined} value={v.date} onChange={(ev) => set({ date: ev.target.value })} error={e.date} />
          {v.type !== "allergy" && (
            <TextField
              label={t("vax.fields.nextDue")}
              type="date"
              min={v.date}
              value={v.nextDue}
              hint={auto && months ? t("vax.fields.nextDueAuto", { months }) : undefined}
              onChange={(ev) => {
                setAuto(false);
                setV({ ...v, nextDue: ev.target.value });
              }}
              error={e.nextDue}
              optional
            />
          )}
          {medicine ? (
            <MedicinePicker
              label={t("vax.fields.treatmentProduct")}
              placeholder={t("vax.fields.productSearch")}
              value={v.product}
              onChange={(product) => set({ product })}
              onPick={(m) => set({ product: m.name }, m.intervalMonths)}
              items={library.items}
              filter={{ kind: "treatment", treatment: v.type }}
              error={e.product}
              onAddToLibrary={library.add && ((name) => library.add!({ name, manufacturer: "", kind: "treatment", vaccine: "", treatments: [v.type as MedicineTreatment] }))}
            />
          ) : (
            <TextField
              label={v.type === "allergy" ? t("vax.fields.allergen") : t("vax.fields.treatmentProduct")}
              value={v.product}
              onChange={(ev) => set({ product: ev.target.value })}
              error={e.product}
              optional={v.type !== "allergy"}
            />
          )}
          {medicine && (
            <TextField label={t("vax.fields.dosage")} placeholder={t("vax.fields.dosageHint")} value={v.dosage} onChange={(ev) => set({ dosage: ev.target.value })} optional />
          )}
          <TextField label={t("vax.fields.treatmentVet")} value={v.vetName} onChange={(ev) => set({ vetName: ev.target.value })} optional />
        </div>
        <TextAreaField
          label={v.type === "surgery" || v.type === "screening" ? t("vax.fields.description") : t("vax.fields.notes")}
          rows={2}
          value={v.notes}
          onChange={(ev) => set({ notes: ev.target.value })}
          error={e.notes}
          optional={!(v.type === "surgery" || v.type === "screening")}
        />
        <Warnings items={form.warnings} />
        {form.failed && <ErrorNote>{t("common.error")}</ErrorNote>}
      </div>
    </Modal>
  );
}

/* ── The document (okirat) ─────────────────────────────────────────────── */

function BookModal({ ctx, onClose }: { ctx: BookCtx; onClose: () => void }) {
  const { t } = useTranslation();
  const today = useToday();
  const [v, setV] = useState<BookInput>(
    () => ctx.dog.book ?? { serial: "", issuedAt: ctx.dog.chipDate || today, issuerName: "", issuerLicense: "", clinicName: ctx.businessName, status: "transcribed" },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (p: Partial<BookInput>) => setV({ ...v, ...p });

  async function save() {
    const r = bookInputSchema.safeParse(v);
    const errs = r.success ? {} : fieldErrors(r.error.issues);
    if (v.issuedAt > today) errs.issuedAt = codeText("date_in_future");
    if (ctx.dog.birthDate && v.issuedAt < ctx.dog.birthDate) errs.issuedAt = codeText("before_birth");
    setErrors(errs);
    if (!r.success || Object.keys(errs).length) return;
    setBusy(true);
    setFailed(false);
    try {
      await saveBook(db, ctx, r.data);
      onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={ctx.dog.book ? t("vax.doc.edit") : t("vax.doc.add")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-7">
        <FormGroup title={t("vax.sections.document")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={t("vax.doc.serial")}
              className="font-mono"
              autoComplete="off"
              placeholder="A1234567"
              hint={t("vax.doc.serialHint")}
              value={v.serial}
              onChange={(e) => set({ serial: e.target.value.toUpperCase() })}
              error={errors.serial}
            />
            <TextField label={t("vax.doc.issuedAt")} type="date" max={today} value={v.issuedAt} onChange={(e) => set({ issuedAt: e.target.value })} error={errors.issuedAt} />
          </div>
        </FormGroup>
        <FormGroup title={t("vax.doc.issuer")}>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <TextField label={t("vax.doc.issuerName")} value={v.issuerName} onChange={(e) => set({ issuerName: e.target.value })} error={errors.issuerName} />
            <TextField label={t("vax.doc.issuerLicense")} value={v.issuerLicense} onChange={(e) => set({ issuerLicense: e.target.value })} error={errors.issuerLicense} />
          </div>
          <TextField label={t("vax.doc.clinicName")} value={v.clinicName} onChange={(e) => set({ clinicName: e.target.value })} optional />
        </FormGroup>
        <FormGroup title={t("vax.doc.status")}>
          <Segmented<BookInput["status"]> label={t("vax.doc.status")} value={v.status} onChange={(status) => set({ status })} options={CERT_STATUS.map((s) => ({ value: s, label: t(`vax.certStatus.${s}`) }))} />
          <p className="text-xs text-muted">{t("vax.doc.statusHint")}</p>
        </FormGroup>
        <Disclaimer />
        {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
      </div>
    </Modal>
  );
}

/* ── Owner's share link ────────────────────────────────────────────────── */

const shareLink = (token: string) => `${window.location.origin}/vax/${token}`;

function shareLive(s: VaccinationShareDoc): boolean {
  return !s.revoked && (!s.expiresAt || s.expiresAt.toMillis() > Date.now());
}

function inDays(days: number): Date | null {
  return days > 0 ? new Date(Date.now() + days * 86_400_000) : null;
}

function ExpiryPicker({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const { t } = useTranslation();
  return (
    <SelectField
      label={t("vax.shareExpiry")}
      value={String(value)}
      onChange={(e) => onChange(Number(e.target.value))}
      options={SHARE_EXPIRY_DAYS.map((d) => ({ value: String(d), label: d === 0 ? t("vax.shareExpiryNone") : t("vax.shareExpiryDays", { count: d }) }))}
    />
  );
}

function ShareModal({ ctx, owner, share, onClose }: { ctx: BookCtx; owner: Client | undefined; share: VaccinationShareDoc | null; onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { perms } = useActiveBusiness();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [days, setDays] = useState<number>(0);
  const [withOwner, setWithOwner] = useState(false);
  const [changingExpiry, setChangingExpiry] = useState(false);
  const token = ctx.dog.vaxShareToken ?? null;
  const url = token ? shareLink(token) : "";
  const expiresAt = share?.expiresAt?.toDate() ?? null;
  const expired = !!expiresAt && expiresAt.getTime() <= Date.now();
  const canShowOwner = canView(perms, "clients") && !!owner;

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setFailed(false);
    try {
      await fn();
      return true;
    } catch (e) {
      console.error(e);
      setFailed(true);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const ownerToggle = (checked: boolean, onChange: (v: boolean) => void): ReactNode =>
    canShowOwner && <Toggle checked={checked} onChange={onChange} label={t("vax.shareOwner")} hint={t("vax.shareOwnerHint")} disabled={busy} />;

  return (
    <Modal open onClose={onClose} title={t("vax.shareTitle")}>
      <p className="text-sm text-muted">{t("vax.shareBody")}</p>
      {token ? (
        <>
          {expired ? (
            <ErrorNote>{t("vax.shareExpired", { date: fmt.dateTime(expiresAt) })}</ErrorNote>
          ) : (
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <QrCode value={url} label={t("vax.shareQr")} className="size-36 shrink-0 ring-1 ring-line" />
              <div className="w-full min-w-0 space-y-2">
                <input className="input font-mono text-xs" readOnly value={url} onFocus={(e) => e.target.select()} aria-label={t("vax.shareTitle")} />
                <p className="text-sm text-muted">
                  {expiresAt ? t("vax.shareExpiresOn", { date: fmt.dateTime(expiresAt) }) : t("vax.shareNoExpiry")}
                  {!changingExpiry && (
                    <>
                      {" · "}
                      <button type="button" className="font-medium underline" onClick={() => setChangingExpiry(true)}>
                        {t("vax.shareChangeExpiry")}
                      </button>
                    </>
                  )}
                </p>
              </div>
            </div>
          )}
          {(expired || changingExpiry) && (
            <div className="flex items-end gap-2">
              <ExpiryPicker value={days} onChange={setDays} />
              <Button variant="secondary" loading={busy} onClick={async () => (await run(() => setVaccinationShareExpiry(db, token, inDays(days)))) && setChangingExpiry(false)}>
                {t("common.save")}
              </Button>
            </div>
          )}
          {ownerToggle(!!share?.owner, (on) => void run(() => setShareOwner(db, token, on && owner ? shareOwnerOf(owner) : null)))}
          <div className="flex flex-wrap gap-2">
            {!expired && (
              <>
                <Button
                  icon={copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  onClick={async () => {
                    await navigator.clipboard.writeText(url);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? t("vax.shareCopied") : t("vax.shareCopy")}
                </Button>
                <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} onClick={() => downloadQr(url, `${ctx.dog.name || "vax"}-qr.svg`)}>
                  {t("vax.shareQrDownload")}
                </Button>
                <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 ring-line hover:bg-subtle">
                  <ExternalLink className="size-4" aria-hidden /> {t("vax.shareOpen")}
                </a>
              </>
            )}
            <Button
              variant="ghost"
              className="ml-auto text-red-600"
              loading={busy}
              onClick={() => confirm(t("vax.shareRevokeConfirm")) && run(() => revokeVaccinationShare(db, ctx.bizId, ctx.dog.id, token))}
            >
              {t("vax.shareRevoke")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <ExpiryPicker value={days} onChange={setDays} />
          {ownerToggle(withOwner, setWithOwner)}
          <Button
            icon={<Link2 className="size-4" aria-hidden />}
            loading={busy}
            onClick={() => run(() => shareVaccinationBook(db, ctx, inDays(days), withOwner && owner ? shareOwnerOf(owner) : null))}
          >
            {t("vax.shareCreate")}
          </Button>
        </>
      )}
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}
