import { addDoc, collection, deleteDoc, doc, orderBy, query, serverTimestamp, updateDoc, where } from "firebase/firestore";
import { ChevronRight, Dog, Mail, Pencil, Phone, Plus, Search, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  canEdit,
  clientInputSchema,
  DOG_SEX,
  dogInputSchema,
  paths,
  searchTokens,
  type BookingDoc,
  type ClientDoc,
  type ClientInput,
  type DogDoc,
  type DogInput,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { StatusBadge } from "../../components/bookings.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { ageInYears, initials, useFmt } from "../../lib/format.ts";
import { Button, EmptyState, ErrorNote, Modal, PageHeader, SelectField, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";

type Client = WithId<ClientDoc>;
type DogRow = WithId<DogDoc>;

function zodErrors(issues: { path: PropertyKey[]; message: string }[], t: (k: string) => string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "");
    out[k] = ["invalid_phone", "microchip_15_digits", "invalid_date"].includes(i.message)
      ? t(`errors.${i.message}`)
      : k === "email"
        ? t("errors.invalid_email")
        : t("errors.required");
  }
  return out;
}

export function Clients() {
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
        title={t("clients.title")}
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
        <ClientDetail client={open} dogs={dogsByClient.get(open.id) ?? []} onClose={() => setOpenId(null)} onEdit={() => setEditing(open)} editable={editable} />
      )}
      {editing && <ClientModal client={editing === "new" ? null : editing} onClose={() => setEditing(null)} onCreated={(id) => setOpenId(id)} />}
    </>
  );
}

function ClientDetail({ client, dogs, onClose, onEdit, editable }: { client: Client; dogs: DogRow[]; onClose: () => void; onEdit: () => void; editable: boolean }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, perms } = useActiveBusiness();
  const [dogEditing, setDogEditing] = useState<DogRow | "new" | null>(null);
  const history = useCollection<BookingDoc>(
    perms.bookings === "view" || perms.bookings === "edit" ? query(collection(db, paths.bookings(bizId)), where("clientId", "==", client.id)) : null,
    `client-bookings:${client.id}`,
  );
  const sorted = [...history.data].sort((a, b) => b.startAt.toMillis() - a.startAt.toMillis());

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
              <li key={d.id}>
                <button
                  type="button"
                  disabled={!canEdit(perms, "dogs")}
                  onClick={() => setDogEditing(d)}
                  className="flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left"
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
    {dogEditing && <DogModal clientId={client.id} dog={dogEditing === "new" ? null : dogEditing} onClose={() => setDogEditing(null)} />}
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
      setErrors(zodErrors(r.error.issues, t));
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

const blankDog = (clientId: string): DogInput => ({
  clientId,
  name: "",
  breed: "",
  sex: "unknown",
  birthDate: "",
  weightKg: null,
  microchip: "",
  neutered: false,
  notes: "",
  status: "active",
});

function DogModal({ clientId, dog, onClose }: { clientId: string; dog: DogRow | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, perms } = useActiveBusiness();
  const [v, setV] = useState<DogInput>(() => (dog ? { ...blankDog(clientId), ...dog } : blankDog(clientId)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<DogInput>) => setV({ ...v, ...p });

  async function save() {
    const r = dogInputSchema.safeParse(v);
    if (!r.success) {
      setErrors(zodErrors(r.error.issues, t));
      return;
    }
    setBusy(true);
    try {
      if (dog) await updateDoc(doc(db, paths.dog(bizId, dog.id)), { ...r.data, updatedAt: serverTimestamp() });
      else await addDoc(collection(db, paths.dogs(bizId)), { ...r.data, photoUrl: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!dog || !confirm(t("common.confirmDelete"))) return;
    await deleteDoc(doc(db, paths.dog(bizId, dog.id)));
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={dog ? t("dogs.edit") : t("dogs.new")}
      footer={
        <>
          {dog && perms.dogs === "edit" && (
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
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("dogs.name")} value={v.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} autoFocus />
        <TextField label={t("dogs.breed")} value={v.breed} onChange={(e) => set({ breed: e.target.value })} optional />
        <SelectField
          label={t("dogs.sex")}
          value={v.sex}
          onChange={(e) => set({ sex: e.target.value as DogInput["sex"] })}
          options={DOG_SEX.map((s) => ({ value: s, label: t(`dogs.sexes.${s}`) }))}
        />
        <TextField label={t("dogs.birthDate")} type="date" value={v.birthDate} onChange={(e) => set({ birthDate: e.target.value })} error={errors.birthDate} optional />
        <TextField
          label={t("dogs.weight")}
          type="number"
          inputMode="decimal"
          min={0}
          step={0.1}
          value={v.weightKg ?? ""}
          onChange={(e) => set({ weightKg: e.target.value === "" ? null : Number(e.target.value) })}
          optional
        />
        <TextField
          label={t("dogs.microchip")}
          inputMode="numeric"
          maxLength={15}
          value={v.microchip}
          onChange={(e) => set({ microchip: e.target.value.replace(/\D/g, "") })}
          error={errors.microchip}
          optional
        />
      </div>
      <Toggle checked={v.neutered} onChange={(neutered) => set({ neutered })} label={t("dogs.neutered")} />
      <TextAreaField label={t("dogs.notes")} value={v.notes} onChange={(e) => set({ notes: e.target.value })} optional />
    </Modal>
  );
}
