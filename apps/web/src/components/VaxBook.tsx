/**
 * Building blocks of the pet health book, laid out like the paper booklet:
 * notice, the dog, the document (okirat), what is coming up, vaccinations,
 * treatments. The console page and the owner's view compose these; both
 * print to a clean black-on-white PDF.
 */
import { CalendarPlus, Info, ShieldCheck } from "lucide-react";
import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  buildIcs,
  currentTreatments,
  currentVaccinations,
  daysBetween,
  entryStatus,
  isMandatoryVaccine,
  type BookInfo,
  type DueItem,
  type ShareDog,
  type ShareTreatment,
  type ShareVaccination,
  type TreatmentType,
  type Vaccine,
  type VaxStatus,
} from "@wt/shared";
import { ageInYears, useFmt } from "../lib/format.ts";
import { Badge, Button, cx, type BadgeTone } from "../ui/index.tsx";

export const STATUS_TONE: Record<VaxStatus, BadgeTone> = { ok: "green", due_soon: "amber", overdue: "red", none: "gray" };

export function VaxStatusBadge({ status }: { status: VaxStatus }) {
  const { t } = useTranslation();
  return <Badge tone={STATUS_TONE[status]}>{t(`vax.status.${status}`)}</Badge>;
}

type T = TFunction;

export function vaccineTitle(v: Pick<ShareVaccination, "vaccine" | "product">, t: T): string {
  return v.vaccine === "other" ? v.product || t("vax.vaccines.other") : t(`vax.vaccines.${v.vaccine}`);
}

export function dueTitle(i: Pick<DueItem, "source" | "what" | "product">, t: T): string {
  if (i.source === "vaccination") return vaccineTitle({ vaccine: i.what as Vaccine, product: i.product }, t);
  return t(`vax.treatmentTypes.${i.what as TreatmentType}`);
}

/* ── Layout ───────────────────────────────────────────────────────────── */

export function BookSection({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("break-inside-avoid", className)}>
      <header className="mb-3 flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-[1.05rem] font-semibold tracking-tight">{title}</h2>
        {action && <div className="flex shrink-0 gap-2 print:hidden">{action}</div>}
      </header>
      {children}
    </section>
  );
}

/** The paper book is the legal document; say so wherever the copy is shown. */
export function Disclaimer() {
  const { t } = useTranslation();
  return (
    <p className="flex gap-2.5 rounded-xl border border-line bg-subtle px-4 py-3 text-[0.8rem] leading-relaxed text-muted print:border-black print:text-black">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t("vax.disclaimer")}
    </p>
  );
}

export function Facts({ items, cols = 2 }: { items: [string, ReactNode][]; cols?: 2 | 3 }) {
  return (
    <dl className={cx("grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2", cols === 3 && "lg:grid-cols-3")}>
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className={cx("mt-0.5 break-words font-medium", (v === "" || v == null) && "text-muted")}>{v === "" || v == null ? "–" : v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ── The dog ──────────────────────────────────────────────────────────── */

export function DogFacts({ dog }: { dog: ShareDog }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const age = ageInYears(dog.birthDate);
  const chipBits = [dog.chipDate && `${t("vax.dog.chipDate")}: ${fmt.date(dog.chipDate)}`, dog.chipLocation && `${t("vax.dog.chipLocation")}: ${dog.chipLocation}`].filter(Boolean);
  return (
    <Facts
      cols={3}
      items={[
        [t("vax.dog.species"), t("vax.dog.speciesDog")],
        [t("vax.dog.breed"), [dog.breed, dog.breedType && t(`vax.breedTypes.${dog.breedType}`)].filter(Boolean).join(" · ")],
        [t("vax.dog.sex"), dog.sex && dog.sex !== "unknown" ? t(`dogs.sexes.${dog.sex}`) : ""],
        [t("vax.dog.birthDate"), dog.birthDate ? `${fmt.date(dog.birthDate)}${age != null ? ` (${t("dogs.age", { years: age })})` : ""}` : ""],
        [t("vax.dog.neutered"), dog.neutered ? (dog.neuteredDate ? t("vax.dog.yesOn", { date: fmt.date(dog.neuteredDate) }) : t("common.yes")) : t("vax.dog.no")],
        [t("vax.dog.color"), dog.color],
        [
          t("vax.dog.microchip"),
          dog.microchip ? (
            <>
              <span className="font-mono tracking-wide">{dog.microchip}</span>
              {chipBits.length > 0 && <span className="block text-xs font-normal text-muted">{chipBits.join(" · ")}</span>}
            </>
          ) : (
            ""
          ),
        ],
        [t("vax.dog.passportNo"), dog.passportNo ? <span className="font-mono">{dog.passportNo}</span> : ""],
        [t("vax.dog.markings"), dog.markings],
      ]}
    />
  );
}

/* ── The document (okirat) ────────────────────────────────────────────── */

export function CertBadge({ status }: { status: BookInfo["status"] }) {
  const { t } = useTranslation();
  const tone: BadgeTone = status === "vet_verified" ? "green" : status === "transcribed" ? "blue" : "gray";
  return (
    <Badge tone={tone}>
      {status === "vet_verified" && <ShieldCheck className="mr-1 size-3.5" aria-hidden />}
      {t(`vax.certStatus.${status}`)}
    </Badge>
  );
}

export function BookFacts({ book }: { book: BookInfo }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  return (
    <Facts
      items={[
        [t("vax.doc.serial"), <span className="font-mono">{book.serial}</span>],
        [t("vax.doc.issuedAt"), fmt.date(book.issuedAt)],
        [t("vax.doc.issuer"), `${book.issuerName} (${book.issuerLicense})`],
        [t("vax.doc.clinicName"), book.clinicName],
        [t("vax.doc.status"), <CertBadge status={book.status} />],
      ]}
    />
  );
}

/* ── Coming up (reminders) ────────────────────────────────────────────── */

export function downloadIcs(filename: string, items: DueItem[], dogName: string, t: T) {
  const ics = buildIcs(
    items.map((i) => ({
      uid: `${i.series}-${i.due}-${dogName}@walktogether`.replace(/[^\w@.-]/g, "_"),
      date: i.due,
      title: t("vax.due.reminderTitle", { dog: dogName, what: dueTitle(i, t) }),
      description: i.product,
    })),
  );
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function relative(due: string, today: string, t: T): string {
  const d = daysBetween(today, due);
  if (d === 0) return t("vax.due.today");
  return d > 0 ? t("vax.due.inDays", { count: d }) : t("vax.due.overdueDays", { count: -d });
}

export function DueList({ items, today, dogName }: { items: DueItem[]; today: string; dogName: string }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  if (items.length === 0) return <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{t("vax.due.empty")}</p>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line">
      {items.map((i) => (
        <li key={i.series} className="flex items-center gap-3 px-4 py-3">
          <span
            className={cx(
              "size-2.5 shrink-0 rounded-full print:hidden",
              i.status === "overdue" ? "bg-red-500" : i.status === "due_soon" ? "bg-amber-500" : "bg-emerald-500",
            )}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {dueTitle(i, t)}
              {i.source === "vaccination" && isMandatoryVaccine(i.what as Vaccine) && <span className="ml-2 text-xs font-normal text-muted">({t("vax.mandatory")})</span>}
            </span>
            <span className="block truncate text-xs text-muted">{t("vax.due.last", { date: fmt.date(i.lastDate) })}</span>
          </span>
          <span className="text-right">
            <span className="block text-sm font-medium tabular-nums">{fmt.date(i.due)}</span>
            <span className={cx("block text-xs", i.status === "overdue" ? "text-red-600 dark:text-red-400" : i.status === "due_soon" ? "text-amber-700 dark:text-amber-400" : "text-muted")}>
              {relative(i.due, today, t)}
            </span>
          </span>
          <button
            type="button"
            onClick={() => downloadIcs(`${dogName}-${i.series}.ics`, [i], dogName, t)}
            className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-subtle hover:text-fg print:hidden"
            aria-label={t("vax.due.addToCalendar")}
            title={t("vax.due.addToCalendar")}
          >
            <CalendarPlus className="size-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CalendarAllButton({ items, dogName }: { items: DueItem[]; dogName: string }) {
  const { t } = useTranslation();
  if (!items.length) return null;
  return (
    <Button size="sm" variant="secondary" icon={<CalendarPlus className="size-4" aria-hidden />} onClick={() => downloadIcs(`${dogName}-emlekezteto.ics`, items, dogName, t)}>
      {t("vax.due.addAllToCalendar")}
    </Button>
  );
}

/* ── Tables (cards on phones, a table on wider screens and on paper) ──── */

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

const th = "px-3 py-2 font-medium";
const td = "px-3 py-2.5 align-top";

export function VaccinationTable<E extends ShareVaccination & { id?: string }>({ rows, today, onClick }: { rows: E[]; today: string; onClick?: (e: E) => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  if (!rows.length) return <Empty>{t("vax.noVaccinations")}</Empty>;
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const current = currentVaccinations(rows);
  const status = (e: E) => (current.has(e) ? entryStatus(e.validUntil, today) : null);

  return (
    <>
      <ul className="space-y-2 sm:hidden print:hidden">
        {sorted.map((e, i) => (
          <li key={e.id ?? i}>
            <button
              type="button"
              disabled={!onClick}
              onClick={() => onClick?.(e)}
              className={cx("w-full rounded-xl border border-line p-3 text-left text-sm", onClick && "hover:bg-subtle", !current.has(e) && "opacity-60")}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="font-medium">{vaccineTitle(e, t)}</span>
                {status(e) && <VaxStatusBadge status={status(e)!} />}
              </span>
              <span className="mt-1 block text-xs text-muted">
                {fmt.date(e.date)} → {fmt.date(e.validUntil)} · {e.product} · {e.batchNumber}
              </span>
              <span className="block text-xs text-muted">
                {e.vetName} ({e.vetLicense}){e.hologramNo && ` · ${t("vax.columns.hologram")}: ${e.hologramNo}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-xl border border-line sm:block print:block print:overflow-visible">
        <table className="w-full text-left text-sm">
          <thead className="bg-subtle text-xs text-muted">
            <tr>
              <th className={th}>{t("vax.columns.date")}</th>
              <th className={th}>{t("vax.columns.vaccine")}</th>
              <th className={th}>{t("vax.columns.batch")}</th>
              <th className={th}>{t("vax.columns.hologram")}</th>
              <th className={th}>{t("vax.columns.validUntil")}</th>
              <th className={th}>{t("vax.columns.vet")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sorted.map((e, i) => (
              <tr key={e.id ?? i} onClick={onClick ? () => onClick(e) : undefined} className={cx(onClick && "cursor-pointer hover:bg-subtle", !current.has(e) && "text-muted")}>
                <td className={cx(td, "whitespace-nowrap")}>{fmt.date(e.date)}</td>
                <td className={td}>
                  <span className="block font-medium text-fg">
                    {vaccineTitle(e, t)}
                    {isMandatoryVaccine(e.vaccine) && <span className="ml-1.5 text-xs font-normal text-muted">({t("vax.mandatory")})</span>}
                  </span>
                  <span className="block text-xs text-muted">{[e.vaccine === "other" ? "" : e.product, e.manufacturer].filter(Boolean).join(" · ")}</span>
                </td>
                <td className={td}>
                  <span className="block font-mono text-xs">{e.batchNumber}</span>
                  {e.productExpiry && <span className="block text-xs text-muted">{fmt.date(e.productExpiry)}</span>}
                </td>
                <td className={cx(td, "font-mono text-xs")}>{e.hologramNo || "–"}</td>
                <td className={cx(td, "whitespace-nowrap")}>
                  {fmt.date(e.validUntil)}
                  {status(e) && (
                    <span className="mt-1 block print:hidden">
                      <VaxStatusBadge status={status(e)!} />
                    </span>
                  )}
                </td>
                <td className={td}>
                  <span className="block">{e.vetName}</span>
                  <span className="block text-xs text-muted">{e.vetLicense}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function TreatmentTable<E extends ShareTreatment & { id?: string }>({ rows, today, onClick }: { rows: E[]; today: string; onClick?: (e: E) => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  if (!rows.length) return <Empty>{t("vax.noTreatments")}</Empty>;
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const current = currentTreatments(rows);
  const status = (e: E) => (current.has(e) && e.nextDue ? entryStatus(e.nextDue, today) : null);
  const detail = (e: E) => [e.product, e.dosage].filter(Boolean).join(" · ");

  return (
    <>
      <ul className="space-y-2 sm:hidden print:hidden">
        {sorted.map((e, i) => (
          <li key={e.id ?? i}>
            <button
              type="button"
              disabled={!onClick}
              onClick={() => onClick?.(e)}
              className={cx("w-full rounded-xl border border-line p-3 text-left text-sm", onClick && "hover:bg-subtle")}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="font-medium">{t(`vax.treatmentTypes.${e.type}`)}</span>
                {status(e) && <VaxStatusBadge status={status(e)!} />}
              </span>
              <span className="mt-1 block text-xs text-muted">
                {fmt.date(e.date)}
                {e.nextDue && ` → ${fmt.date(e.nextDue)}`}
                {detail(e) && ` · ${detail(e)}`}
              </span>
              {e.notes && <span className="block text-xs text-muted">{e.notes}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto rounded-xl border border-line sm:block print:block print:overflow-visible">
        <table className="w-full text-left text-sm">
          <thead className="bg-subtle text-xs text-muted">
            <tr>
              <th className={th}>{t("vax.columns.date")}</th>
              <th className={th}>{t("vax.columns.type")}</th>
              <th className={th}>{t("vax.columns.dosage")}</th>
              <th className={th}>{t("vax.columns.nextDue")}</th>
              <th className={th}>{t("vax.columns.vet")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sorted.map((e, i) => (
              <tr key={e.id ?? i} onClick={onClick ? () => onClick(e) : undefined} className={cx(onClick && "cursor-pointer hover:bg-subtle")}>
                <td className={cx(td, "whitespace-nowrap")}>{fmt.date(e.date)}</td>
                <td className={td}>
                  <span className="block font-medium">{t(`vax.treatmentTypes.${e.type}`)}</span>
                  {(e.product || e.notes) && <span className="block text-xs text-muted">{[e.product, e.notes].filter(Boolean).join(" · ")}</span>}
                </td>
                <td className={td}>{e.dosage || "–"}</td>
                <td className={cx(td, "whitespace-nowrap")}>
                  {e.nextDue ? fmt.date(e.nextDue) : "–"}
                  {status(e) && (
                    <span className="mt-1 block print:hidden">
                      <VaxStatusBadge status={status(e)!} />
                    </span>
                  )}
                </td>
                <td className={td}>{e.vetName || "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
