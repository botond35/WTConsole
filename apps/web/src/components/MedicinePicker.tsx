import { Plus } from "lucide-react";
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { findMedicine, matchesFilter, searchMedicines, type LibraryMedicine, type MedicineFilter } from "@wt/shared";
import { cx, Field } from "../ui/index.tsx";

/**
 * A text field that suggests products from the library as you type
 * (ARIA combobox). Free text still works: a product that is not in the
 * library can be typed in full, and optionally saved to the library.
 */
export function MedicinePicker({
  label,
  value,
  onChange,
  onPick,
  items,
  filter,
  error,
  hint,
  optional,
  placeholder,
  onAddToLibrary,
}: {
  label: ReactNode;
  value: string;
  onChange: (text: string) => void;
  /** A suggestion was chosen: fill the other fields from it. */
  onPick: (m: LibraryMedicine) => void;
  items: readonly LibraryMedicine[];
  filter: MedicineFilter;
  error?: string | null;
  hint?: ReactNode;
  optional?: boolean;
  placeholder?: string;
  /** Offered when the typed name is not in the library; omit if the user may not edit it. */
  onAddToLibrary?: (name: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);

  const results = useMemo(() => searchMedicines(items, value, filter), [items, value, filter]);
  const known = useMemo(() => findMedicine(items.filter((m) => matchesFilter(m, filter)), value), [items, value, filter]);
  const canAdd = !!onAddToLibrary && value.trim().length > 1 && !known;
  // suggestions, then the "add" row
  const count = results.length + (canAdd ? 1 : 0);
  const show = open && count > 0;

  function choose(i: number) {
    const m = results[i];
    if (m) {
      onPick(m);
      setOpen(false);
    } else if (canAdd && onAddToLibrary) {
      setAdding(true);
      onAddToLibrary(value.trim())
        .then(() => setOpen(false))
        .catch((e) => console.error(e))
        .finally(() => setAdding(false));
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (count ? (a + 1) % count : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (count ? (a - 1 + count) % count : 0));
    } else if (e.key === "Enter" && show) {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape" && show) {
      // close the list, not the dialog around it
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }

  const optionId = (i: number) => `${listId}-o${i}`;
  return (
    <Field label={label} hint={hint ?? (known ? [known.manufacturer, known.ingredients].filter(Boolean).join(" · ") : undefined)} error={error} optional={optional}>
      {(id, describedBy) => (
        <div className="relative">
          <input
            id={id}
            role="combobox"
            aria-expanded={show}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={show ? optionId(active) : undefined}
            aria-describedby={describedBy}
            aria-invalid={!!error}
            autoComplete="off"
            className="input"
            placeholder={placeholder}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
          />
          {show && (
            <ul
              id={listId}
              role="listbox"
              className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-xl"
              // keep focus in the input while clicking an option
              onMouseDown={(e) => e.preventDefault()}
            >
              {results.map((m, i) => (
                <li
                  key={`${m.source}:${m.id}`}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                  className={cx("cursor-pointer rounded-lg px-3 py-2", i === active && "bg-subtle")}
                >
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{m.name}</span>
                    {m.source === "custom" && <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 text-[0.7rem] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{t("medicines.own")}</span>}
                  </div>
                  <div className="truncate text-xs text-muted">{[m.manufacturer, m.ingredients].filter(Boolean).join(" · ")}</div>
                </li>
              ))}
              {canAdd && (
                <li
                  id={optionId(results.length)}
                  role="option"
                  aria-selected={active === results.length}
                  onMouseEnter={() => setActive(results.length)}
                  onClick={() => choose(results.length)}
                  className={cx("flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm", active === results.length && "bg-subtle", results.length > 0 && "border-t border-line")}
                >
                  <Plus className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{adding ? t("common.saving") : t("medicines.addTyped", { name: value.trim() })}</span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </Field>
  );
}
