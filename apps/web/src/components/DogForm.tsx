/**
 * Add / edit a dog with everything the health book's first page asks for.
 * Used on the Clients page and on the dog's book page.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { deleteDog, saveDog } from "@wt/data";
import { BREED_TYPES, checkMicrochip, DOG_SEX, dogInputSchema, todayIn, withDogDefaults, type DogDoc, type DogInput } from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { fieldErrors } from "../lib/formErrors.ts";
import type { WithId } from "../lib/firestore.ts";
import { Button, ErrorNote, Modal, SelectField, TextAreaField, TextField, Toggle } from "../ui/index.tsx";

type Dog = WithId<DogDoc>;

export function FormGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">{title}</legend>
      {children}
    </fieldset>
  );
}

function blankDog(clientId: string | null): DogInput {
  const { book: _b, ...d } = withDogDefaults({ clientId });
  return d;
}

function pickInput(dog: Dog): DogInput {
  const d = withDogDefaults(dog);
  return {
    clientId: d.clientId,
    name: d.name,
    breed: d.breed,
    breedType: d.breedType,
    sex: d.sex,
    birthDate: d.birthDate,
    weightKg: d.weightKg,
    color: d.color,
    markings: d.markings,
    microchip: d.microchip,
    chipDate: d.chipDate,
    chipLocation: d.chipLocation,
    passportNo: d.passportNo,
    neutered: d.neutered,
    neuteredDate: d.neuteredDate,
    notes: d.notes,
    status: d.status,
  };
}

export function DogModal({
  clientId,
  dog,
  allDogs,
  onClose,
  title,
  before,
  onSave,
}: {
  clientId: string | null;
  dog: Dog | null;
  /** Every dog of the business, to catch a chip number entered twice. */
  allDogs: Dog[];
  onClose: () => void;
  /** Overrides "New dog" / "Edit dog". */
  title?: string;
  /** Extra fields above the dog's own (e.g. shelter intake). */
  before?: ReactNode;
  /** Custom save (e.g. shelter intake); default: saveDog. */
  onSave?: (input: DogInput) => Promise<{ chipTaken: boolean }>;
}) {
  const { t } = useTranslation();
  const { bizId, uid, perms, settings } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const [v, setV] = useState<DogInput>(() => (dog ? pickInput(dog) : blankDog(clientId)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chipTaken, setChipTaken] = useState(false);
  const set = (p: Partial<DogInput>) => setV((prev) => ({ ...prev, ...p }));

  const chip = v.microchip.replace(/\D/g, "");
  const chipCheck = chip.length === 15 ? checkMicrochip(chip) : null;
  const duplicate = chip.length === 15 ? allDogs.find((d) => d.id !== dog?.id && d.microchip === chip) : undefined;

  async function save() {
    const r = dogInputSchema.safeParse(v);
    const errs = r.success ? {} : fieldErrors(r.error.issues);
    if (duplicate) errs.microchip = t("vax.chip.duplicate", { name: duplicate.name });
    if (Object.keys(errs).length || !r.success) {
      setErrors(errs);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const res = onSave
        ? await onSave(r.data)
        : await saveDog(db, { bizId, uid }, dog?.id ?? null, r.data, dog ? { microchip: dog.microchip, clientId: dog.clientId } : null);
      if (res.chipTaken) setChipTaken(true);
      else onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!dog || !confirm(t("common.confirmDelete"))) return;
    setBusy(true);
    try {
      await deleteDog(db, { bizId, uid }, dog.id, dog.microchip);
      onClose();
    } catch (e) {
      console.error(e);
      setFailed(true);
      setBusy(false);
    }
  }

  const chipHint = chipCheck?.ok ? t(`vax.chip.origin.${chipCheck.origin}`) : t("dogs.microchipHint");

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={title ?? (dog ? t("dogs.edit") : t("dogs.new"))}
      footer={
        chipTaken ? (
          <Button onClick={onClose}>{t("common.close")}</Button>
        ) : (
          <>
            {dog && perms.dogs === "edit" && (
              <Button variant="ghost" className="mr-auto text-red-600" onClick={remove} disabled={busy}>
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
        )
      }
    >
      {chipTaken ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t("vax.chip.takenElsewhere")}</p>
      ) : (
        <div className="space-y-7">
          {before}
          <FormGroup title={t("dogs.groups.basics")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label={t("dogs.name")} value={v.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} autoFocus />
              <TextField label={t("vax.dog.species")} value={t("vax.dog.speciesDog")} readOnly disabled />
              <TextField label={t("dogs.breed")} value={v.breed} onChange={(e) => set({ breed: e.target.value })} optional />
              <SelectField
                label={t("dogs.breedType")}
                value={v.breedType}
                onChange={(e) => set({ breedType: e.target.value as DogInput["breedType"] })}
                options={[{ value: "", label: t("dogs.breedTypeUnknown") }, ...BREED_TYPES.map((b) => ({ value: b, label: t(`vax.breedTypes.${b}`) }))]}
              />
              <SelectField
                label={t("dogs.sex")}
                value={v.sex}
                onChange={(e) => set({ sex: e.target.value as DogInput["sex"] })}
                options={DOG_SEX.map((s) => ({ value: s, label: t(`dogs.sexes.${s}`) }))}
              />
              <TextField
                label={t("dogs.birthDate")}
                type="date"
                max={today}
                value={v.birthDate}
                onChange={(e) => set({ birthDate: e.target.value })}
                error={errors.birthDate}
                optional
              />
            </div>
          </FormGroup>

          <FormGroup title={t("dogs.groups.looks")}>
            <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
              <TextField label={t("dogs.color")} value={v.color} onChange={(e) => set({ color: e.target.value })} optional />
              <TextField
                label={t("dogs.markings")}
                placeholder={t("dogs.markingsHint")}
                value={v.markings}
                onChange={(e) => set({ markings: e.target.value })}
                optional
              />
            </div>
          </FormGroup>

          <FormGroup title={t("dogs.groups.id")}>
            <TextField
              label={t("dogs.microchip")}
              inputMode="numeric"
              autoComplete="off"
              maxLength={19}
              className="font-mono"
              value={v.microchip}
              onChange={(e) => set({ microchip: e.target.value.replace(/[^\d ]/g, "") })}
              hint={`${chipHint}${chip ? ` · ${chip.length}/15` : ""}`}
              error={errors.microchip ?? (chipCheck && !chipCheck.ok ? t(`errors.${chipCheck.reason}`) : null)}
              optional
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t("dogs.chipDate")}
                type="date"
                min={v.birthDate || undefined}
                max={today}
                value={v.chipDate}
                disabled={!chip}
                onChange={(e) => set({ chipDate: e.target.value })}
                error={errors.chipDate}
                optional
              />
              <TextField
                label={t("dogs.chipLocation")}
                placeholder={t("dogs.chipLocationPlaceholder")}
                value={v.chipLocation}
                disabled={!chip}
                onChange={(e) => set({ chipLocation: e.target.value })}
                optional
              />
            </div>
            <TextField
              label={t("dogs.passportNo")}
              autoComplete="off"
              value={v.passportNo}
              onChange={(e) => set({ passportNo: e.target.value.toUpperCase() })}
              error={errors.passportNo}
              optional
            />
          </FormGroup>

          <FormGroup title={t("dogs.groups.health")}>
            <div className="grid items-end gap-3 sm:grid-cols-2">
              <Toggle checked={v.neutered} onChange={(neutered) => set({ neutered, neuteredDate: neutered ? v.neuteredDate : "" })} label={t("dogs.neutered")} />
              {v.neutered && (
                <TextField
                  label={t("dogs.neuteredDate")}
                  type="date"
                  min={v.birthDate || undefined}
                  max={today}
                  value={v.neuteredDate}
                  onChange={(e) => set({ neuteredDate: e.target.value })}
                  error={errors.neuteredDate}
                  optional
                />
              )}
            </div>
            <TextField
              label={t("dogs.weight")}
              type="number"
              inputMode="decimal"
              min={0}
              step={0.1}
              className="sm:max-w-48"
              value={v.weightKg ?? ""}
              onChange={(e) => set({ weightKg: e.target.value === "" ? null : Number(e.target.value) })}
              optional
            />
            <TextAreaField label={t("dogs.notes")} value={v.notes} onChange={(e) => set({ notes: e.target.value })} optional />
          </FormGroup>
          {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
        </div>
      )}
    </Modal>
  );
}
