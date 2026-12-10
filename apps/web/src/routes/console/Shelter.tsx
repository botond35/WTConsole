import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { HeartHandshake, Home, Mail, Pencil, Phone, Plus, Syringe } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { completeAdoption, intakeDog, publishListing, saveShelterInfo, unpublishListing, updateApplication } from "@wt/data";
import {
  APPLICATION_STATUS,
  blankShelterInfo,
  canEdit,
  canView,
  daysInCare,
  DOG_SIZES,
  dogVaxSummary,
  GOOD_WITH,
  INTAKE_TYPES,
  MAX_ADOPTION_PHOTOS,
  OPEN_APPLICATION_STATUS,
  paths,
  shelterInfoSchema,
  todayIn,
  toListing,
  TRISTATE,
  withDogDefaults,
  type AdoptionApplicationDoc,
  type AdoptionListingDoc,
  type ApplicationStatus,
  type ClientDoc,
  type DogDoc,
  type ListingStatus,
  type ShelterInfo,
  type VaccinationDoc,
  type VaxStatus,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { DogModal, FormGroup } from "../../components/DogForm.tsx";
import { ImageList } from "../../components/ImageList.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { ageInYears, useFmt } from "../../lib/format.ts";
import { fieldErrors } from "../../lib/formErrors.ts";
import { Badge, Button, cx, EmptyState, ErrorNote, Modal, PageHeader, Segmented, SelectField, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";

/**
 * Shelter: dogs in care, their public adoption listings, applications from
 * the public page, and the dogs that went home.
 */

type Dog = WithId<DogDoc>;
type Application = WithId<AdoptionApplicationDoc>;
type Listing = WithId<AdoptionListingDoc>;
type Tab = "care" | "applications" | "adopted";

function useShelterData() {
  const { bizId, perms } = useActiveBusiness();
  const dogs = useCollection<DogDoc>(query(collection(db, paths.dogs(bizId)), where("status", "in", ["in_care", "adoptable", "adopted"])), `shelter-dogs:${bizId}`);
  const apps = useCollection<AdoptionApplicationDoc>(query(collection(db, paths.adoptionApplications(bizId)), orderBy("createdAt", "desc")), `shelter-apps:${bizId}`);
  const listings = useCollection<AdoptionListingDoc>(query(collection(db, paths.adoptions(bizId))), `shelter-listings:${bizId}`);
  const clients = useCollection<ClientDoc>(canView(perms, "clients") ? query(collection(db, paths.clients(bizId))) : null, `shelter-clients:${bizId}`);
  return { dogs, apps, listings, clients };
}

export function Shelter() {
  const { t } = useTranslation();
  const { perms, settings } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const editable = canEdit(perms, "shelter");
  const { dogs, apps, listings, clients } = useShelterData();
  const [tab, setTab] = useState<Tab>("care");
  const [intake, setIntake] = useState(false);
  const [care, setCare] = useState<Dog | null>(null);
  const [basics, setBasics] = useState<Dog | null>(null);
  const [app, setApp] = useState<Application | null>(null);

  const inCare = dogs.data.filter((d) => d.status === "in_care" || d.status === "adoptable").filter((d) => !d.clientId);
  const adopted = dogs.data.filter((d) => d.status === "adopted");
  const listingOf = useMemo(() => new Map(listings.data.map((l) => [l.id, l])), [listings.data]);
  const newApps = apps.data.filter((a) => a.status === "new").length;

  return (
    <>
      <PageHeader
        title={t("shelter.title")}
        subtitle={t("shelter.subtitle")}
        actions={
          editable && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setIntake(true)}>
              {t("shelter.intake")}
            </Button>
          )
        }
      />
      <div className="mb-5">
        <Segmented<Tab>
          label={t("shelter.title")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "care", label: `${t("shelter.tabs.care")} (${inCare.length})` },
            { value: "applications", label: t("shelter.tabs.applications"), count: newApps },
            { value: "adopted", label: `${t("shelter.tabs.adopted")} (${adopted.length})` },
          ]}
        />
      </div>

      {dogs.loading ? (
        <Spinner />
      ) : tab === "care" ? (
        inCare.length === 0 ? (
          <EmptyState icon={<HeartHandshake className="size-8" aria-hidden />}>{t("shelter.emptyCare")}</EmptyState>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {inCare.map((d) => (
              <DogCard
                key={d.id}
                dog={d}
                today={today}
                listing={listingOf.get(d.id) ?? null}
                openApps={apps.data.filter((a) => a.dogId === d.id && (OPEN_APPLICATION_STATUS as readonly string[]).includes(a.status)).length}
                onCare={() => setCare(d)}
                onBasics={canEdit(perms, "dogs") ? () => setBasics(d) : undefined}
              />
            ))}
          </ul>
        )
      ) : tab === "applications" ? (
        <Applications apps={apps.data} loading={apps.loading} onOpen={setApp} />
      ) : adopted.length === 0 ? (
        <EmptyState icon={<Home className="size-8" aria-hidden />}>{t("shelter.emptyAdopted")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {adopted.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3 text-sm">
              <Photo dog={d} className="size-12" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{d.name}</p>
                <p className="text-muted">{d.breed}</p>
              </div>
              <span className="text-muted">{clients.data.find((c) => c.id === d.clientId)?.name ?? ""}</span>
            </li>
          ))}
        </ul>
      )}

      {intake && <IntakeModal allDogs={dogs.data} onClose={() => setIntake(false)} />}
      {care && <CareModal dog={care} listing={listingOf.get(care.id) ?? null} onClose={() => setCare(null)} />}
      {basics && <DogModal clientId={null} dog={basics} allDogs={dogs.data} onClose={() => setBasics(null)} />}
      {app && (
        <ApplicationModal
          app={app}
          dog={dogs.data.find((d) => d.id === app.dogId) ?? null}
          clients={clients.data}
          onClose={() => setApp(null)}
        />
      )}
    </>
  );
}

/* ── Dogs in care ──────────────────────────────────────────────────────── */

function Photo({ dog, className }: { dog: Dog; className?: string }) {
  const src = dog.shelter?.photos[0] || dog.photoUrl;
  return src ? (
    <img src={src} alt="" className={cx("shrink-0 rounded-xl object-cover", className)} />
  ) : (
    <div className={cx("grid shrink-0 place-items-center rounded-xl bg-subtle text-muted", className)}>
      <HeartHandshake className="size-1/3" aria-hidden />
    </div>
  );
}

function useAge() {
  const { t } = useTranslation();
  return (birthDate: string) => {
    const y = ageInYears(birthDate);
    return y == null ? "" : y === 0 ? t("shelter.puppy") : t("shelter.years", { count: y });
  };
}

function DogCard({
  dog,
  today,
  listing,
  openApps,
  onCare,
  onBasics,
}: {
  dog: Dog;
  today: string;
  listing: Listing | null;
  openApps: number;
  onCare: () => void;
  onBasics?: () => void;
}) {
  const { t } = useTranslation();
  const { perms } = useActiveBusiness();
  const age = useAge();
  const s = dog.shelter;
  return (
    <li className="card flex flex-col p-4">
      <div className="flex gap-3">
        <Photo dog={dog} className="size-20" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{dog.name}</h2>
          <p className="truncate text-sm text-muted">{[t(`dogs.sexes.${dog.sex}`), age(dog.birthDate), dog.breed].filter(Boolean).join(" · ")}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {listing ? (
              listing.status === "reserved" ? (
                <Badge tone="amber">{t("shelter.listing.reserved")}</Badge>
              ) : (
                <Badge tone="green">{t("shelter.listing.listed")}</Badge>
              )
            ) : (
              <Badge tone="gray">{t("shelter.listing.notListed")}</Badge>
            )}
            {openApps > 0 && <Badge tone="blue">{t("shelter.openApps", { count: openApps })}</Badge>}
          </div>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">
        {s ? t("shelter.inCareFor", { count: daysInCare(s.intakeDate, today) }) : ""}
        {s?.kennel ? ` · ${t("shelter.kennel")}: ${s.kennel}` : ""}
      </p>
      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        <Button size="sm" variant="secondary" icon={<Pencil className="size-4" aria-hidden />} onClick={onCare}>
          {t("shelter.careDetails")}
        </Button>
        {onBasics && (
          <Button size="sm" variant="ghost" onClick={onBasics}>
            {t("shelter.basics")}
          </Button>
        )}
        {canView(perms, "vaccinations") && (
          <Link to={`/console/vaccinations/${dog.id}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium hover:bg-subtle">
            <Syringe className="size-4" aria-hidden /> {t("shelter.vaxBook")}
          </Link>
        )}
      </div>
    </li>
  );
}

function IntakeFields({ v, set }: { v: ShelterInfo; set: (p: Partial<ShelterInfo>) => void }) {
  const { t } = useTranslation();
  const { settings } = useActiveBusiness();
  return (
    <FormGroup title={t("shelter.groups.intake")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("shelter.fields.intakeDate")} type="date" max={todayIn(settings.timeZone)} value={v.intakeDate} onChange={(e) => set({ intakeDate: e.target.value })} />
        <SelectField
          label={t("shelter.fields.intakeType")}
          value={v.intakeType}
          onChange={(e) => set({ intakeType: e.target.value as ShelterInfo["intakeType"] })}
          options={INTAKE_TYPES.map((x) => ({ value: x, label: t(`shelter.intakeTypes.${x}`) }))}
        />
        <TextField label={t("shelter.fields.foundAt")} value={v.foundAt} onChange={(e) => set({ foundAt: e.target.value })} optional />
        <TextField label={t("shelter.fields.kennel")} value={v.kennel} onChange={(e) => set({ kennel: e.target.value })} optional />
      </div>
    </FormGroup>
  );
}

function IntakeModal({ allDogs, onClose }: { allDogs: Dog[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, settings } = useActiveBusiness();
  const [info, setInfo] = useState<ShelterInfo>(() => blankShelterInfo(todayIn(settings.timeZone)));
  return (
    <DogModal
      clientId={null}
      dog={null}
      allDogs={allDogs}
      onClose={onClose}
      title={t("shelter.intake")}
      before={<IntakeFields v={info} set={(p) => setInfo((prev) => ({ ...prev, ...p }))} />}
      onSave={(input) => intakeDog(db, { bizId, uid }, input, shelterInfoSchema.parse(info))}
    />
  );
}

/** Rabies status for the listing; "none" if this user can't read the book. */
async function rabiesOf(bizId: string, dogId: string, today: string): Promise<VaxStatus> {
  try {
    const snap = await getDocs(query(collection(db, paths.vaccinations(bizId)), where("dogId", "==", dogId)));
    return dogVaxSummary(snap.docs.map((d) => d.data() as VaccinationDoc), [], today).rabies;
  } catch {
    return "none";
  }
}

function CareModal({ dog, listing, onClose }: { dog: Dog; listing: Listing | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, perms, settings, business } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const editable = canEdit(perms, "shelter");
  const [v, setV] = useState<ShelterInfo>(() => ({ ...blankShelterInfo(today), ...(dog.shelter ?? {}) }));
  const [listed, setListed] = useState(!!listing);
  const [status, setStatus] = useState<ListingStatus>(listing?.status ?? "available");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (p: Partial<ShelterInfo>) => setV((prev) => ({ ...prev, ...p }));

  async function save() {
    const r = shelterInfoSchema.safeParse(v);
    const errs = r.success ? {} : fieldErrors(r.error.issues);
    if (listed && !v.description.trim()) errs.description = t("shelter.descriptionRequired");
    setErrors(errs);
    if (!r.success || Object.keys(errs).length) return;
    setBusy(true);
    setFailed(false);
    try {
      const who = { bizId, uid };
      const d = withDogDefaults(dog);
      const build = async () => toListing({ ...d, id: dog.id }, r.data, { rabies: await rabiesOf(bizId, dog.id, today), currency: business.settings.currency, status });
      if (listed && listing) await saveShelterInfo(db, who, dog.id, r.data, await build());
      else {
        await saveShelterInfo(db, who, dog.id, r.data, null);
        if (listed) await publishListing(db, who, await build());
        else if (listing) await unpublishListing(db, who, dog.id);
      }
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
      title={dog.name}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {editable && (
            <Button onClick={save} loading={busy}>
              {t("common.save")}
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={!editable} className="space-y-7">
        <FormGroup title={t("shelter.groups.listing")}>
          <Toggle checked={listed} onChange={setListed} label={t("shelter.fields.listed")} hint={t("shelter.fields.listedHint")} />
          {listed && <Toggle checked={status === "reserved"} onChange={(r) => setStatus(r ? "reserved" : "available")} label={t("shelter.fields.reserved")} hint={t("shelter.fields.reservedHint")} />}
          <TextAreaField
            label={t("shelter.fields.description")}
            rows={4}
            value={v.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder={t("shelter.fields.descriptionHint")}
            error={errors.description}
            optional={!listed}
          />
          <div>
            <p className="mb-1.5 text-sm font-medium">{t("shelter.fields.photos", { max: MAX_ADOPTION_PHOTOS })}</p>
            <ImageList bizId={bizId} folder="adoption" images={v.photos} max={MAX_ADOPTION_PHOTOS} onChange={(photos) => set({ photos })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t("shelter.fields.size")}
              value={v.size}
              onChange={(e) => set({ size: e.target.value as ShelterInfo["size"] })}
              options={[{ value: "", label: "—" }, ...DOG_SIZES.map((x) => ({ value: x, label: t(`shelter.sizes.${x}`) }))]}
            />
            <TextField
              label={t("shelter.fields.adoptionFee")}
              type="number"
              inputMode="numeric"
              min={0}
              step={500}
              value={String(v.adoptionFee)}
              onChange={(e) => set({ adoptionFee: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              hint={t("shelter.fields.adoptionFeeHint")}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {GOOD_WITH.map((k) => (
              <SelectField
                key={k}
                label={t(`shelter.goodWith.${k}`)}
                value={v.goodWith[k]}
                onChange={(e) => set({ goodWith: { ...v.goodWith, [k]: e.target.value as ShelterInfo["goodWith"]["kids"] } })}
                options={TRISTATE.map((x) => ({ value: x, label: t(`shelter.tristate.${x}`) }))}
              />
            ))}
          </div>
        </FormGroup>
        <IntakeFields v={v} set={set} />
        <FormGroup title={t("shelter.groups.internal")}>
          <TextAreaField label={t("shelter.fields.internalNotes")} rows={3} value={v.internalNotes} onChange={(e) => set({ internalNotes: e.target.value })} optional />
        </FormGroup>
      </fieldset>
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}

/* ── Applications ──────────────────────────────────────────────────────── */

type AppFilter = "open" | "all";
const appTone = (s: ApplicationStatus) => (s === "new" ? "blue" : s === "approved" ? "green" : s === "rejected" || s === "withdrawn" ? "gray" : "amber");

function Applications({ apps, loading, onOpen }: { apps: Application[]; loading: boolean; onOpen: (a: Application) => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const [filter, setFilter] = useState<AppFilter>("open");
  const list = apps.filter((a) => filter === "all" || (OPEN_APPLICATION_STATUS as readonly string[]).includes(a.status));
  if (loading) return <Spinner />;
  return (
    <>
      <div className="mb-3">
        <Segmented<AppFilter>
          label={t("shelter.tabs.applications")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "open", label: t("shelter.apps.open") },
            { value: "all", label: t("shelter.apps.all") },
          ]}
        />
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Mail className="size-8" aria-hidden />}>{t("shelter.apps.empty")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((a) => {
            const when = a.createdAt as { toDate?: () => Date } | null;
            return (
              <li key={a.id}>
                <button type="button" onClick={() => onOpen(a)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-3 text-left text-sm hover:bg-subtle">
                  <Badge tone={appTone(a.status)}>{t(`shelter.appStatus.${a.status}`)}</Badge>
                  <span className="font-semibold">{a.name}</span>
                  <span className="text-muted">→ {a.dogName}</span>
                  <span className="text-muted">{a.city}</span>
                  <span className="ml-auto text-xs text-muted">{when?.toDate ? fmt.dateTime(when.toDate()) : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function ApplicationModal({ app, dog, clients, onClose }: { app: Application; dog: Dog | null; clients: WithId<ClientDoc>[]; onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, uid, perms } = useActiveBusiness();
  const editable = canEdit(perms, "shelter");
  const submitted = (app.createdAt as { toDate?: () => Date } | null)?.toDate?.() ?? null;
  const [status, setStatus] = useState<ApplicationStatus>(app.status);
  const [notes, setNotes] = useState(app.internalNotes);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [completing, setCompleting] = useState(false);
  const stillInCare = !!dog && !dog.clientId && (dog.status === "in_care" || dog.status === "adoptable");
  const canComplete = editable && stillInCare && canEdit(perms, "dogs") && canEdit(perms, "clients") && app.status !== "approved";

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

  const row = (label: string, value: string) =>
    value ? (
      <div className="grid grid-cols-[9rem_1fr] gap-2 text-sm">
        <dt className="text-muted">{label}</dt>
        <dd className="whitespace-pre-line">{value}</dd>
      </div>
    ) : null;

  if (completing && dog) return <CompleteModal app={app} dog={dog} clients={clients} onClose={onClose} />;

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={t("shelter.apps.title", { name: app.name, dog: app.dogName })}
      footer={
        <>
          {canComplete && (
            <Button variant="secondary" className="mr-auto" icon={<HeartHandshake className="size-4" aria-hidden />} onClick={() => setCompleting(true)}>
              {t("shelter.apps.complete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {editable && (
            <Button loading={busy} onClick={() => run(() => updateApplication(db, { bizId, uid }, app.id, { status, internalNotes: notes }))}>
              {t("common.save")}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-wrap gap-3 text-sm">
        <a href={`mailto:${app.email}`} className="inline-flex items-center gap-1.5 hover:underline">
          <Mail className="size-4" aria-hidden /> {app.email}
        </a>
        <a href={`tel:${app.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:underline">
          <Phone className="size-4" aria-hidden /> {app.phone}
        </a>
      </div>
      <dl className="space-y-2">
        {row(t("shelter.apps.city"), app.city)}
        {row(t("shelter.apps.home"), t(`shelter.homeTypes.${app.home}`))}
        {row(t("shelter.apps.household"), app.household)}
        {row(t("shelter.apps.otherPets"), app.otherPets)}
        {row(t("shelter.apps.experience"), app.experience)}
        {row(t("shelter.apps.message"), app.message)}
      </dl>
      {!stillInCare && app.status !== "approved" && <p className="rounded-xl bg-subtle px-3 py-2 text-sm text-muted">{t("shelter.apps.dogGone")}</p>}
      {editable && (
        <>
          <SelectField
            label={t("shelter.apps.status")}
            value={status}
            onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
            options={APPLICATION_STATUS.filter((s) => s !== "approved" || app.status === "approved").map((s) => ({ value: s, label: t(`shelter.appStatus.${s}`) }))}
            hint={t("shelter.apps.statusHint")}
          />
          <TextAreaField label={t("shelter.apps.internalNotes")} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} optional />
        </>
      )}
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
      {submitted && <p className="text-xs text-muted">{t("shelter.apps.submitted", { date: fmt.dateTime(submitted) })}</p>}
    </Modal>
  );
}

function CompleteModal({ app, dog, clients, onClose }: { app: Application; dog: Dog; clients: WithId<ClientDoc>[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, settings } = useActiveBusiness();
  const match = clients.find((c) => c.email && c.email.toLowerCase() === app.email.toLowerCase());
  const [useExisting, setUseExisting] = useState(!!match);
  const [date, setDate] = useState(todayIn(settings.timeZone));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function go() {
    setBusy(true);
    setFailed(false);
    try {
      await completeAdoption(db, { bizId, uid }, {
        application: { id: app.id, name: app.name, email: app.email, phone: app.phone, city: app.city, dogName: app.dogName },
        dog: { id: dog.id, clientId: dog.clientId ?? null, vaxShareToken: dog.vaxShareToken ?? null },
        clientId: useExisting && match ? match.id : null,
        date,
        note: note.trim() || t("shelter.apps.defaultNote"),
      });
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
      title={t("shelter.apps.completeTitle", { dog: dog.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={busy} onClick={go} icon={<HeartHandshake className="size-4" aria-hidden />}>
            {t("shelter.apps.completeConfirm")}
          </Button>
        </>
      }
    >
      <p className="text-sm">{t("shelter.apps.completeBody", { dog: dog.name, name: app.name })}</p>
      {match && <Toggle checked={useExisting} onChange={setUseExisting} label={t("shelter.apps.useExisting", { name: match.name })} hint={match.email} />}
      {!useExisting && <p className="text-sm text-muted">{t("shelter.apps.newClient", { name: app.name })}</p>}
      <TextField label={t("shelter.apps.adoptionDate")} type="date" max={todayIn(settings.timeZone)} value={date} onChange={(e) => setDate(e.target.value)} />
      <TextField label={t("shelter.apps.note")} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("shelter.apps.defaultNote")} optional />
      {failed && <ErrorNote>{t("shelter.apps.completeFailed")}</ErrorNote>}
    </Modal>
  );
}
