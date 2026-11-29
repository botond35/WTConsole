import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { takenCells } from "@wt/data";
import { addDays, availableStarts, todayIn, weekdayOf, type BookingSettingsDoc } from "@wt/shared";
import { db } from "../firebase.ts";
import { useFmt } from "../lib/format.ts";
import { cx, Spinner } from "../ui/index.tsx";

export interface SlotValue {
  date: string;
  startMin: number | null;
}

/**
 * Day chips + free start times for one staff member. Availability comes from
 * public slotLocks (no personal data); the booking batch is the real guard.
 */
export function SlotPicker({
  bizId,
  settings,
  durationMin,
  bufferMin,
  staffUid,
  value,
  onChange,
  refreshKey = 0,
  ignoreLead = false,
}: {
  bizId: string;
  settings: Pick<BookingSettingsDoc, "openingHours" | "slotStepMin" | "timeZone" | "leadMinutes" | "horizonDays">;
  durationMin: number;
  bufferMin: number;
  staffUid: string;
  value: SlotValue;
  onChange: (v: SlotValue) => void;
  /** bump to re-fetch taken cells (e.g. after a slot-taken error) */
  refreshKey?: number;
  /** console bookings may be placed right now */
  ignoreLead?: boolean;
}) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const today = todayIn(settings.timeZone);
  const days = useMemo(
    () => Array.from({ length: Math.min(settings.horizonDays, 21) }, (_, i) => addDays(today, i)),
    [today, settings.horizonDays],
  );
  const [taken, setTaken] = useState<number[] | null>(null);

  useEffect(() => {
    let alive = true;
    setTaken(null);
    takenCells(db, bizId, staffUid, value.date)
      .then((c) => alive && setTaken(c))
      .catch(() => alive && setTaken([]));
    return () => {
      alive = false;
    };
  }, [bizId, staffUid, value.date, refreshKey]);

  const starts = useMemo(
    () =>
      taken === null
        ? []
        : availableStarts({
            date: value.date,
            openingHours: settings.openingHours,
            step: settings.slotStepMin,
            durationMin,
            bufferMin,
            takenCells: taken,
            timeZone: settings.timeZone,
            leadMinutes: ignoreLead ? 0 : settings.leadMinutes,
          }),
    [taken, value.date, settings, durationMin, bufferMin, ignoreLead],
  );

  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0">
        <p className="mb-2 text-sm font-medium">{t("public.chooseDate")}</p>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="listbox" aria-label={t("public.chooseDate")}>
          {days.map((d) => {
            const closed = (settings.openingHours[weekdayOf(d)] ?? []).length === 0;
            const selected = d === value.date;
            const [, , dd] = d.split("-");
            return (
              <button
                key={d}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={closed}
                onClick={() => onChange({ date: d, startMin: null })}
                className={cx(
                  "flex w-16 shrink-0 flex-col items-center rounded-2xl border px-2 py-2.5 text-sm transition disabled:opacity-35",
                  selected
                    ? "border-(--accent) bg-(--accent) text-(--accent-fg)"
                    : "border-line bg-surface hover:border-fg/40",
                )}
              >
                <span className="text-xs opacity-80">{t(`weekdaysShort.${weekdayOf(d)}`)}</span>
                <span className="text-lg font-semibold">{Number(dd)}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted">{fmt.date(value.date, "weekday")}</p>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">{t("public.chooseTime")}</p>
        {taken === null ? (
          <Spinner />
        ) : starts.length === 0 ? (
          <p className="rounded-xl bg-subtle px-4 py-6 text-center text-sm text-muted">{t("bookings.noSlots")}</p>
        ) : (
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="listbox" aria-label={t("public.chooseTime")}>
            {starts.map((m) => (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={value.startMin === m}
                onClick={() => onChange({ ...value, startMin: m })}
                className={cx(
                  "min-h-11 rounded-xl border text-sm font-medium transition",
                  value.startMin === m
                    ? "border-(--accent) bg-(--accent) text-(--accent-fg)"
                    : "border-line bg-surface hover:border-fg/40",
                )}
              >
                {fmt.time(m)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** First bookable date from today (skips closed days). */
export function firstOpenDate(openingHours: BookingSettingsDoc["openingHours"], timeZone: string): string {
  const today = todayIn(timeZone);
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    if ((openingHours[weekdayOf(d)] ?? []).length) return d;
  }
  return today;
}
