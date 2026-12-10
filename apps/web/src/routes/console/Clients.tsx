import { addDoc, collection, deleteDoc, doc, orderBy, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { ChevronRight, Dog, Mail, Pencil, Phone, Plus, Search, Syringe, Users } from "lucide-react";
import { Link } from "react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  canEdit,
  canView,
  clientInputSchema,
  dogVaxSummary,
  todayIn,
  paths,
  searchTokens,
  type BookingDoc,
  type ClientDoc,
  type ClientInput,
  type DogDoc,
  type TreatmentDoc,
  type VaccinationDoc,
} from "@wt/shared";
import { setClientReminders } from "@wt/data";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { StatusBadge } from "../../components/bookings.tsx";
import { DogModal } from "../../components/DogForm.tsx";
import { VaxStatusBadge } from "../../components/VaxBook.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { ageInYears, initials, useFmt } from "../../lib/format.ts";
import { fieldErrors } from "../../lib/formErrors.ts";
import { Button, EmptyState, ErrorNote, Modal, PageHeader, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";
import { useTerms } from "../../lib/terms.ts";

type Client = WithId<ClientDoc>;
type DogRow = WithId<DogDoc>;

export function Clients() {
  const terms = useTerms();
  const { t } = useTranslation();
  const { bizId, perms } = useActiveBusiness();
  const clients = useCollection<ClientDoc>(query(collection(db, paths.clients(bizId)), orderBy("name")), `clients:${bizId}`);
  const dogs = useCollection<DogDoc>(query(collection(db, paths.dogs(bizId))), `dogs:${bizId}`);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Client | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const editable = canEdit(perms, "clients");

  const dogsByClient = useMemo(() => {
    const m = new Map<string, DogRow[]>();
    for (const d of dogs.data) if (d.clientId) m.set(d.clientId, [...(m.get(d.clientId) ?? []), d]);
    return m;
  }, [dogs.data]);

  const term = q.trim().toLowerCase();
  const list = term
    ? clients.data.filter((c) =>
        [c.name, c.email, c.phone, ...(dogsByClient.get(c.id) ?? []).map((d) => d.name)].join(" ").toLowerCase().includes(term),
      )
    : clients.data;
  const open = clients.data.find((c) => c.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title={terms.clients}
        subtitle={clients.data.length ? String(clients.data.length) : undefined}
        actions={
          editable && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing("new")}>
              {t("clients.new")}
            </Button>
          )
        }
      />
      <label className="relative mb-4 block">
        <span className="sr-only">{t("common.search")}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input className="input pl-9" placeholder={t("clients.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>

      {clients.loading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState icon={<Users className="size-8" aria-hidden />}>{t("clients.empty")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setOpenId(c.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-subtle">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle text-sm font-semibold">{initials(c.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="block truncate text-sm text-muted">
                    {[c.phone, (dogsByClient.get(c.id) ?? []).map((d) => d.name).join(", ")].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <ClientDetail client={open} dogs={dogsByClient.get(open.id) ?? []} allDogs={dogs.data} onClose={() => setOpenId(null)} onEdit={() => setEditing(open)} editable={editable} />
      )}
      {editing && <ClientModal client={editing === "new" ? null : editing} onClose={() => setEditing(null)} onCreated={(id) => setOpenId(id)} />}
    </>
  );
}

function ClientDetail({ client, dogs, allDogs, onClose, onEdit, editable }: { client: Client; dogs: DogRow[]; allDogs: DogRow[]; onClose: () => void; onEdit: () => void; editable: boolean }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, perms, settings } = useActiveBusiness();
  const [dogEditing, setDogEditing] = useState<DogRow | "new" | null>(null);
  const history = useCollection<BookingDoc>(
    perms.bookings === "view" || perms.bookings === "edit" ? query(collection(db, paths.bookings(bizId)), where("clientId", "==", client.id)) : null,
    `client-bookings:${client.id}`,
  );
  const sorted = [...history.data].sort((a, b) => b.startAt.toMillis() - a.startAt.toMillis());
  const showVax = canView(perms, "vaccinations");
  const dogIds = dogs.map((d) => d.id).slice(0, 30);
  const vax = useCollection<VaccinationDoc>(
    showVax && dogIds.length ? query(collection(db, paths.vaccinations(bizId)), where("dogId", "in", dogIds)) : null,
    `client-vax:${bizId}:${dogIds.join(",")}`,
  );
  const treatments = useCollection<TreatmentDoc>(
    showVax && dogIds.length ? query(collection(db, paths.treatments(bizId)), where("dogId", "in", dogIds)) : null,
    `client-treat:${bizId}:${dogIds.join(",")}`,
  );
  const today = todayIn(settings.timeZone);

  return (
    <>
    <Modal
      open
      onClose={onClose}
      title={client.name}
      wide
      footer={
        editable && (
          <Button variant="secondary" icon={<Pencil className="size-4" aria-hidden />} onClick={onEdit}>
            {t("common.edit")}
          </Button>
        )
      }
    >
      <div className="space-y-1.5 text-sm">
        {client.phone && (
          <a href={`tel:${client.phone.replace(/\s/g, "")}`} className="flex items-center gap-2 hover:underline">
            <Phone className="size-4" aria-hidden /> {client.phone}
          </a>
        )}
        {client.email && (
          <a href={`mailto:${client.email}`} className="flex items-center gap-2 hover:underline">
            <Mail className="size-4" aria-hidden /> {client.email}
          </a>
        )}
        {client.address && <p className="text-muted">{client.address}</p>}
        {client.notes && <p className="whitespace-pre-line rounded-xl bg-subtle p-3">{client.notes}</p>}
      </div>
      {showVax &&
        (client.email ? (
          <Toggle
            checked={!client.remindersOff}
            disabled={!editable}
            onChange={(on) => void setClientReminders(db, bizId, client.id, !on).catch((e) => console.error(e))}
            label={t("reminders.clientToggle")}
            hint={client.remindersOff ? t("reminders.clientOff") : t("reminders.clientOn")}
          />
        ) : (
          <p className="text-xs text-muted">{t("reminders.clientNoEmail")}</p>
        ))}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{t("clients.dogs")}</h3>
          {canEdit(perms, "dogs") && (
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" aria-hidden />} onClick={() => setDogEditing("new")}>
              {t("clients.addDog")}
            </Button>
          )}
        </div>
        <ul className="space-y-2">
          {dogs.map((d) => {
            const age = ageInYears(d.birthDate);
            return (
              <li key={d.id} className="flex items-stretch gap-2">
                <button
                  type="button"
                  disabled={!canEdit(perms, "dogs")}
                  onClick={() => setDogEditing(d)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-line p-3 text-left"
                >
                  <Dog className="size-5 text-(--accent)" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{d.name}</span>
                    <span className="block text-xs text-muted">
                      {[d.breed, age != null ? t("dogs.age", { years: age }) : "", d.weightKg ? `${d.weightKg} kg` : "", d.microchip]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {d.notes && <span className="mt-1 block text-xs text-muted">{d.notes}</span>}
                  </span>
                </button>
                {showVax && (
                  <Link
                    to={`/console/vaccinations/${d.id}`}
                    className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-line px-3 text-xs font-medium hover:bg-subtle"
                  >
                    <span className="flex items-center gap-1">
                      <Syringe className="size-3.5" aria-hidden /> {t("vax.book")}
                    </span>
                    <VaxStatusBadge status={dogVaxSummary(vax.data.filter((v) => v.dogId === d.id), treatments.data.filter((x) => x.dogId === d.id), today).status} />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {(perms.bookings === "view" || perms.bookings === "edit") && (
        <section>
          <h3 className="mb-2 text-sm font-semibold">{t("clients.history")}</h3>
          {sorted.length === 0 ? (
            <p className="text-sm text-muted">{t("clients.noHistory")}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {sorted.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    {fmt.date(b.date)} {fmt.time(b.startMin)} · {b.service.name}
                  </span>
                  <StatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

    </Modal>
    {dogEditing && <DogModal clientId={client.id} dog={dogEditing === "new" ? null : dogEditing} allDogs={allDogs} onClose={() => setDogEditing(null)} />}
    </>
  );
}

const blankClient: ClientInput = { name: "", email: "", phone: "", address: "", notes: "" };

function ClientModal({ client, onClose, onCreated }: { client: Client | null; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation();
  const { bizId, perms } = useActiveBusiness();
  const [v, setV] = useState<ClientInput>(() => (client ? { ...blankClient, ...client } : blankClient));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (p: Partial<ClientInput>) => setV({ ...v, ...p });

  async function save() {
    const r = clientInputSchema.safeParse(v);
    if (!r.success) {
      setErrors(fieldErrors(r.error.issues));
      return;
    }
    setBusy(true);
    try {
      const data = { ...r.data, search: searchTokens(r.data.name, r.data.email, r.data.phone), updatedAt: serverTimestamp() };
      if (client) await updateDoc(doc(db, paths.client(bizId, client.id)), data);
      else {
        const ref = await addDoc(collection(db, paths.clients(bizId)), { ...data, source: "manual", createdAt: serverTimestamp() });
        onCreated(ref.id);
      }
      onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!client || !confirm(t("common.confirmDelete"))) return;
    await deleteDoc(doc(db, paths.client(bizId, client.id)));
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={client ? t("clients.edit") : t("clients.new")}
      footer={
        <>
          {client && perms.clients === "edit" && (
            <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>
              {t("common.delete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <TextField label={t("clients.name")} value={v.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} autoFocus />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("clients.phone")} type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} error={errors.phone} optional />
        <TextField label={t("clients.email")} type="email" value={v.email} onChange={(e) => set({ email: e.target.value })} error={errors.email} optional />
      </div>
      <TextField label={t("clients.address")} value={v.address} onChange={(e) => set({ address: e.target.value })} optional />
      <TextAreaField label={t("clients.notes")} value={v.notes} onChange={(e) => set({ notes: e.target.value })} optional />
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}
