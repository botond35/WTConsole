import { ArrowLeft, Eye, EyeOff, Pencil, Pill, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { deleteMedicine, saveMedicine, setBuiltinHidden } from "@wt/data";
import {
  BUILTIN_MEDICINES,
  canEdit,
  foldText,
  MAX_INTERVAL_MONTHS,
  MEDICINE_FORMS,
  MEDICINE_TREATMENTS,
  medicineInputSchema,
  TREATMENT_INTERVAL_MONTHS,
  VACCINES,
  type Medicine,
  type MedicineDoc,
  type MedicineInput,
  type MedicineSource,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { db } from "../../firebase.ts";
import type { WithId } from "../../lib/firestore.ts";
import { fieldErrors } from "../../lib/formErrors.ts";
import { useMedicineLibrary } from "../../lib/medicines.ts";
import { Badge, Button, cx, EmptyState, ErrorNote, Modal, PageHeader, Segmented, SelectField, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";

/**
 * The product library: built-in vaccines and antiparasitics plus the
 * business's own, searchable from the health book forms. Built-ins the shop
 * does not stock can be hidden; own products can be added, edited, deleted.
 */

type Filter = "all" | "vaccine" | "deworming" | "ectoparasite" | "own";
type Row = Medicine & { source: MedicineSource; hidden: boolean };

const blank: MedicineInput = {
  name: "",
  manufacturer: "",
  kind: "vaccine",
  vaccine: "rabies",
  treatments: [],
  form: "injection",
  ingredients: "",
  intervalMonths: 0,
  notes: "",
};

export function Medicines() {
  const { t } = useTranslation();
  const { bizId, perms } = useActiveBusiness();
  const lib = useMedicineLibrary();
  const editable = canEdit(perms, "vaccinations");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<WithId<MedicineDoc> | "new" | null>(null);
  const [failed, setFailed] = useState(false);

  const rows: Row[] = useMemo(
    () => [
      ...lib.custom.map((m) => ({ ...m, source: "custom" as const, hidden: false })),
      ...BUILTIN_MEDICINES.map((m) => ({ ...m, source: "builtin" as const, hidden: lib.hidden.has(m.id) })),
    ],
    [lib.custom, lib.hidden],
  );

  const words = foldText(q).split(" ").filter(Boolean);
  const list = rows
    .filter((r) => showHidden || !r.hidden)
    .filter((r) =>
      filter === "all" ? true : filter === "own" ? r.source === "custom" : filter === "vaccine" ? r.kind === "vaccine" : (r.treatments as string[]).includes(filter),
    )
    .filter((r) => {
      const hay = foldText(`${r.name} ${r.manufacturer} ${r.ingredients}`);
      return words.every((w) => hay.includes(w));
    });

  const hiddenCount = lib.hidden.size;

  async function toggleHidden(r: Row) {
    setFailed(false);
    try {
      await setBuiltinHidden(db, bizId, r.id, !r.hidden);
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
  }

  return (
    <>
      <Link to="/console/vaccinations" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> {t("vax.title")}
      </Link>
      <PageHeader
        title={t("medicines.title")}
        subtitle={t("medicines.subtitle")}
        actions={
          editable && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing("new")}>
              {t("medicines.add")}
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented<Filter>
          label={t("medicines.title")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("medicines.filters.all") },
            { value: "vaccine", label: t("medicines.filters.vaccine") },
            { value: "deworming", label: t("medicines.filters.deworming") },
            { value: "ectoparasite", label: t("medicines.filters.ectoparasite") },
            { value: "own", label: t("medicines.filters.own") },
          ]}
        />
        <label className="relative block md:w-80">
          <span className="sr-only">{t("common.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-9" placeholder={t("medicines.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {hiddenCount > 0 && (
        <div className="mb-3 max-w-sm">
          <Toggle checked={showHidden} onChange={setShowHidden} label={t("medicines.showHidden", { count: hiddenCount })} />
        </div>
      )}
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}

      {lib.loading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState icon={<Pill className="size-8" aria-hidden />}>{filter === "own" && !q ? t("medicines.emptyOwn") : t("medicines.noMatch")}</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((r) => (
            <li key={`${r.source}:${r.id}`} className={cx("flex items-start gap-3 py-3", r.hidden && "opacity-50")}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{r.name}</span>
                  {r.source === "custom" && <Badge tone="green">{t("medicines.own")}</Badge>}
                  {r.hidden && <Badge tone="gray">{t("medicines.hidden")}</Badge>}
                </div>
                <p className="mt-0.5 text-sm text-muted">{[r.manufacturer, r.ingredients].filter(Boolean).join(" · ")}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                  <span>{r.kind === "vaccine" && r.vaccine ? t(`vax.vaccines.${r.vaccine}`) : r.treatments.map((x) => t(`vax.treatmentTypes.${x}`)).join(" + ")}</span>
                  <span>{t(`medicines.forms.${r.form}`)}</span>
                  {r.intervalMonths > 0 && <span>{t("medicines.everyMonths", { count: r.intervalMonths })}</span>}
                </p>
                {r.notes && <p className="mt-1 text-xs text-muted">{r.notes}</p>}
              </div>
              {editable &&
                (r.source === "custom" ? (
                  <Button variant="ghost" size="sm" aria-label={t("common.edit")} onClick={() => setEditing(lib.custom.find((c) => c.id === r.id) ?? null)}>
                    <Pencil className="size-4" aria-hidden />
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={r.hidden ? t("medicines.show") : t("medicines.hide")}
                    title={r.hidden ? t("medicines.show") : t("medicines.hide")}
                    onClick={() => toggleHidden(r)}
                  >
                    {r.hidden ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-xs text-muted">{t("medicines.disclaimer")}</p>
      {editing && <MedicineModal medicine={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function MedicineModal({ medicine, onClose }: { medicine: WithId<MedicineDoc> | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, perms } = useActiveBusiness();
  const [v, setV] = useState<MedicineInput>(() => {
    if (!medicine) return blank;
    const { name, manufacturer, kind, vaccine, treatments, form, ingredients, intervalMonths, notes } = medicine;
    return { name, manufacturer, kind, vaccine, treatments, form, ingredients, intervalMonths, notes };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const set = (p: Partial<MedicineInput>) => setV((prev) => ({ ...prev, ...p }));

  function setKind(kind: MedicineInput["kind"]) {
    set(kind === "vaccine" ? { kind, vaccine: v.vaccine || "rabies", form: "injection" } : { kind, treatments: v.treatments.length ? v.treatments : ["deworming"], form: "tablet" });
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
    const r = medicineInputSchema.safeParse(v);
    setErrors(r.success ? {} : fieldErrors(r.error.issues));
    if (r.success) void run(() => saveMedicine(db, bizId, uid, medicine?.id ?? null, r.data));
  }

  const defaultInterval = v.treatments.length ? Math.min(...v.treatments.map((x) => TREATMENT_INTERVAL_MONTHS[x])) : 0;
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={medicine ? t("medicines.edit") : t("medicines.add")}
      footer={
        <>
          {medicine && perms.vaccinations === "edit" && (
            <Button variant="ghost" className="mr-auto text-red-600" disabled={busy} onClick={() => confirm(t("medicines.confirmDelete")) && run(() => deleteMedicine(db, bizId, medicine.id))}>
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
      <Segmented<MedicineInput["kind"]>
        label={t("medicines.fields.kind")}
        value={v.kind}
        onChange={setKind}
        options={[
          { value: "vaccine", label: t("medicines.kinds.vaccine") },
          { value: "treatment", label: t("medicines.kinds.treatment") },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("medicines.fields.name")} value={v.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} autoFocus />
        <TextField label={t("medicines.fields.manufacturer")} value={v.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })} optional />
      </div>
      {v.kind === "vaccine" ? (
        <SelectField
          label={t("medicines.fields.vaccine")}
          hint={t("medicines.fields.vaccineHint")}
          value={v.vaccine}
          onChange={(e) => set({ vaccine: e.target.value as MedicineInput["vaccine"] })}
          options={VACCINES.map((x) => ({ value: x, label: t(`vax.vaccines.${x}`) }))}
          error={errors.vaccine}
        />
      ) : (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium text-fg">{t("medicines.fields.treatments")}</legend>
          <div className="flex flex-wrap gap-4">
            {MEDICINE_TREATMENTS.map((x) => (
              <label key={x} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={v.treatments.includes(x)}
                  onChange={(e) => set({ treatments: e.target.checked ? [...v.treatments, x] : v.treatments.filter((y) => y !== x) })}
                />
                {t(`vax.treatmentTypes.${x}`)}
              </label>
            ))}
          </div>
          {errors.treatments && <p className="text-sm text-red-600 dark:text-red-400">{errors.treatments}</p>}
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={t("medicines.fields.form")}
          value={v.form}
          onChange={(e) => set({ form: e.target.value as MedicineInput["form"] })}
          options={MEDICINE_FORMS.map((x) => ({ value: x, label: t(`medicines.forms.${x}`) }))}
        />
        {v.kind === "treatment" && (
          <TextField
            label={t("medicines.fields.intervalMonths")}
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_INTERVAL_MONTHS}
            value={v.intervalMonths ? String(v.intervalMonths) : ""}
            placeholder={defaultInterval ? String(defaultInterval) : ""}
            hint={t("medicines.fields.intervalHint", { months: defaultInterval })}
            onChange={(e) => set({ intervalMonths: Math.min(MAX_INTERVAL_MONTHS, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
            optional
          />
        )}
      </div>
      <TextField label={t("medicines.fields.ingredients")} placeholder={t("medicines.fields.ingredientsHint")} value={v.ingredients} onChange={(e) => set({ ingredients: e.target.value })} optional />
      <TextAreaField label={t("medicines.fields.notes")} rows={2} value={v.notes} onChange={(e) => set({ notes: e.target.value })} optional />
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}
