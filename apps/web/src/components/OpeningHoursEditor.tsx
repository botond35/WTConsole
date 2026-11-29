import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { WEEKDAYS, type OpeningHours, type Weekday } from "@wt/shared";
import { cx } from "../ui/index.tsx";

export function OpeningHoursEditor({ value, onChange }: { value: OpeningHours; onChange: (v: OpeningHours) => void }) {
  const { t } = useTranslation();

  const setDay = (d: Weekday, ranges: OpeningHours[Weekday]) => onChange({ ...value, [d]: ranges });

  return (
    <div className="divide-y divide-line">
      {WEEKDAYS.map((d) => {
        const ranges = value[d] ?? [];
        const open = ranges.length > 0;
        return (
          <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
            <label className="flex w-32 items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="size-5 accent-(--accent)"
                checked={open}
                onChange={(e) => setDay(d, e.target.checked ? [{ start: "08:00", end: "17:00" }] : [])}
              />
              {t(`weekdays.${d}`)}
            </label>
            {!open && <span className="text-sm text-muted">{t("onboarding.closed")}</span>}
            <div className="flex flex-1 flex-wrap gap-2">
              {ranges.map((r, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <input
                    type="time"
                    step={900}
                    aria-label={`${t(`weekdays.${d}`)} ${t("onboarding.from")}`}
                    className="input min-h-10 w-[7.5rem] py-1"
                    value={r.start}
                    onChange={(e) => setDay(d, ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))}
                  />
                  <span className="text-muted">–</span>
                  <input
                    type="time"
                    step={900}
                    aria-label={`${t(`weekdays.${d}`)} ${t("onboarding.to")}`}
                    aria-invalid={r.end <= r.start}
                    className="input min-h-10 w-[7.5rem] py-1"
                    value={r.end}
                    onChange={(e) => setDay(d, ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))}
                  />
                  {ranges.length > 1 && (
                    <button
                      type="button"
                      aria-label={t("common.delete")}
                      onClick={() => setDay(d, ranges.filter((_, j) => j !== i))}
                      className="rounded-lg p-1.5 text-muted hover:bg-subtle"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
              ))}
              {open && ranges.length < 3 && (
                <button
                  type="button"
                  onClick={() => setDay(d, [...ranges, { start: "13:00", end: "17:00" }])}
                  className={cx("inline-flex items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted hover:bg-subtle")}
                >
                  <Plus className="size-3.5" aria-hidden />
                  {t("settings.addRange")}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function openingHoursValid(h: OpeningHours): boolean {
  return WEEKDAYS.every((d) => (h[d] ?? []).every((r) => r.start < r.end));
}
