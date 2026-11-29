import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { Clock, Pencil, Plus, Tags } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { canEdit, maxDurationFor, paths, SERVICE_CATEGORIES, serviceInputSchema, type ServiceDoc, type ServiceInput } from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { db } from "../../firebase.ts";
import type { WithId } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { useServices } from "../../lib/queries.ts";
import { Badge, Button, EmptyState, ErrorNote, Modal, PageHeader, SelectField, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";

const blank: ServiceInput = {
  name: "",
  description: "",
  category: "other",
  priceAmount: 0,
  durationMin: 30,
  bufferMin: 0,
  active: true,
  publicVisible: true,
};

export function Services() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { perms } = useActiveBusiness();
  const services = useServices();
  const [editing, setEditing] = useState<WithId<ServiceDoc> | "new" | null>(null);
  const editable = canEdit(perms, "services");

  return (
    <>
      <PageHeader
        title={t("services.title")}
        actions={
          editable && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing("new")}>
              {t("services.new")}
            </Button>
          )
        }
      />
      {services.loading ? (
        <Spinner />
      ) : services.data.length === 0 ? (
        <EmptyState icon={<Tags className="size-8" aria-hidden />}>{t("services.empty")}</EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {services.data.map((s) => (
            <li key={s.id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted">{t(`categories.${s.category}`)}</p>
                  <h2 className="mt-0.5 font-semibold">{s.name}</h2>
                </div>
                {editable && (
                  <Button variant="ghost" size="sm" aria-label={t("common.edit")} onClick={() => setEditing(s)}>
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                )}
              </div>
              {s.description && <p className="mt-2 line-clamp-3 text-sm text-muted">{s.description}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-4 text-sm">
                <span className="font-semibold">{s.priceAmount ? fmt.money(s.priceAmount) : t("services.free")}</span>
                <span className="inline-flex items-center gap-1 text-muted">
                  <Clock className="size-3.5" aria-hidden />
                  {t("common.minutes", { count: s.durationMin })}
                </span>
                {!s.active && <Badge tone="gray">{t("services.inactive")}</Badge>}
                {s.active && !s.publicVisible && <Badge tone="amber">{t("services.hidden")}</Badge>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <ServiceModal service={editing === "new" ? null : editing} nextSort={services.data.length} onClose={() => setEditing(null)} />}
    </>
  );
}

function ServiceModal({ service, nextSort, onClose }: { service: WithId<ServiceDoc> | null; nextSort: number; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, settings, business } = useActiveBusiness();
  const [v, setV] = useState<ServiceInput>(() => (service ? { ...blank, ...service } : blank));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const max = maxDurationFor(settings.slotStepMin);
  const tooLong = v.durationMin + v.bufferMin > max;
  const set = (patch: Partial<ServiceInput>) => setV({ ...v, ...patch });
  const num = (s: string) => Math.max(0, Math.round(Number(s) || 0));

  async function save() {
    const r = serviceInputSchema.safeParse(v);
    if (!r.success) {
      setError(t("errors.required"));
      return;
    }
    setBusy(true);
    try {
      const now = serverTimestamp();
      if (service) {
        await updateDoc(doc(db, paths.service(bizId, service.id)), { ...r.data, updatedAt: now });
      } else {
        await addDoc(collection(db, paths.services(bizId)), {
          ...r.data,
          currency: business.settings.currency,
          sort: nextSort,
          createdAt: now,
          updatedAt: now,
        });
      }
      onClose();
    } catch (e) {
      console.error(e);
      setError(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!service || !confirm(t("common.confirmDelete"))) return;
    await deleteDoc(doc(db, paths.service(bizId, service.id)));
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={service ? t("services.edit") : t("services.new")}
      footer={
        <>
          {service && (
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
      <TextField label={t("services.name")} value={v.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
      <SelectField
        label={t("services.category")}
        value={v.category}
        onChange={(e) => set({ category: e.target.value as ServiceInput["category"] })}
        options={SERVICE_CATEGORIES.map((c) => ({ value: c, label: t(`categories.${c}`) }))}
      />
      <div className="grid grid-cols-3 gap-3">
        <TextField label={t("services.price")} type="number" inputMode="numeric" min={0} step={100} value={String(v.priceAmount)} onChange={(e) => set({ priceAmount: num(e.target.value) })} />
        <TextField label={t("services.duration")} type="number" inputMode="numeric" min={5} step={5} value={String(v.durationMin)} onChange={(e) => set({ durationMin: num(e.target.value) })} />
        <TextField label={t("services.buffer")} type="number" inputMode="numeric" min={0} step={5} value={String(v.bufferMin)} onChange={(e) => set({ bufferMin: num(e.target.value) })} />
      </div>
      <p className={tooLong ? "text-sm text-amber-700 dark:text-amber-400" : "text-xs text-muted"}>
        {tooLong ? t("services.tooLong", { max }) : t("services.bufferHint")}
      </p>
      <TextAreaField label={t("services.description")} value={v.description} onChange={(e) => set({ description: e.target.value })} optional />
      <Toggle checked={v.active} onChange={(active) => set({ active })} label={t("services.active")} />
      <Toggle checked={v.publicVisible} onChange={(publicVisible) => set({ publicVisible })} label={t("services.publicVisible")} />
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}
