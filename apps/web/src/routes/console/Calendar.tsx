/**
 * Week calendar in the style of public/html/upload.html: month picker,
 * service filter and colleagues' work schedules on the left, the week grid on
 * the right. Bookings come from Firestore; people with "only their own"
 * access see only bookings assigned to them.
 */
import { collection, orderBy, query, Timestamp, where, type QueryConstraint } from "firebase/firestore";
import { ChevronLeft, ChevronRight, Clock, Palmtree, Plus, Tags, Timer } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import {
  addDays,
  canEdit,
  canView,
  hhmmToMinutes,
  minutesNowIn,
  minutesToHHMM,
  paths,
  startOfWeek,
  todayIn,
  weekdayOf,
  WEEKDAYS,
  zonedTimeToUtc,
  type BookingDoc,
  type MemberDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { BookingCard, NewBookingModal } from "../../components/bookings.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { useServices } from "../../lib/queries.ts";
import { Button, cx, Modal, Segmented } from "../../ui/index.tsx";
import { awayOn, useLeaveRequests, type LeaveRequest } from "../../lib/leave.ts";

/** Calm colours for telling services apart (same in every business type). */
const PALETTE = ["#4fa874", "#4d6bf0", "#7a4fd6", "#f2547d", "#f08a3c", "#14a3a3", "#d9a400", "#64748b"];
const HOUR_PX = 56;

type Booking = WithId<BookingDoc>;

function isoWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  const n = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - n);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 864e5 + 1) / 7);
}

const hm = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;

export function Calendar() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, uid, perms, settings } = useActiveBusiness();
  const tz = settings.timeZone;
  const today = todayIn(tz);
  const [sel, setSel] = useState(today);
  const weekStart = startOfWeek(sel);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [hiddenServices, setHiddenServices] = useState<Set<string>>(new Set());
  const [shownShifts, setShownShifts] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Booking | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [view, setView] = useState<"bookings" | "staff">("bookings");
  const leave = useLeaveRequests();
  // Approved leave per day of the shown week, worked out once per week rather than per member and lane.
  const awayByDay = useMemo(() => new Map(days.map((d) => [d, awayOn(leave.data, d)])), [days, leave.data]);
  const isAway = (staffUid: string, d: string) => (awayByDay.get(d) ?? []).some((r) => r.staffUid === staffUid);

  useEffect(() => setMonth(sel.slice(0, 7)), [sel]);

  // Bookings for the visible month grid (≈ 6 weeks), so the mini calendar can show dots.
  const monthStart = startOfWeek(`${month}-01`);
  const rangeStart = monthStart < weekStart ? monthStart : weekStart;
  const rangeEnd = addDays(rangeStart, 49);
  const own = perms.bookings === "own";
  const constraints: QueryConstraint[] = [
    where("startAt", ">=", Timestamp.fromDate(zonedTimeToUtc(rangeStart, 0, tz))),
    where("startAt", "<", Timestamp.fromDate(zonedTimeToUtc(rangeEnd, 0, tz))),
    orderBy("startAt", "asc"),
  ];
  if (own) constraints.unshift(where("staffUid", "==", uid));
  const bookings = useCollection<BookingDoc>(query(collection(db, paths.bookings(bizId)), ...constraints), `cal:${bizId}:${rangeStart}:${own}`);
  const services = useServices();
  const members = useCollection<MemberDoc>(query(collection(db, paths.members(bizId))), `members:${bizId}`);

  const colorOf = useMemo(() => {
    const map = new Map(services.data.map((s, i) => [s.id, PALETTE[i % PALETTE.length]!]));
    return (serviceId: string) => map.get(serviceId) ?? "#8a94a8";
  }, [services.data]);

  const live = bookings.data.filter((b) => b.status !== "cancelled" && !hiddenServices.has(b.serviceId));
  const inWeek = live.filter((b) => b.date >= days[0]! && b.date <= days[6]!);

  // Visible hours: opening hours and shifts, at least 08–18.
  const [startH, endH] = useMemo(() => {
    let lo = 8 * 60;
    let hi = 18 * 60;
    for (const d of WEEKDAYS) {
      for (const r of settings.openingHours[d] ?? []) {
        lo = Math.min(lo, hhmmToMinutes(r.start));
        hi = Math.max(hi, hhmmToMinutes(r.end));
      }
    }
    for (const b of inWeek) {
      lo = Math.min(lo, b.startMin);
      hi = Math.max(hi, b.endMin);
    }
    return [Math.max(0, Math.floor(lo / 60) - 1), Math.min(24, Math.ceil(hi / 60) + 1)];
  }, [settings.openingHours, inWeek]);
  const bodyH = (endH - startH) * HOUR_PX;
  const y = (min: number) => ((min - startH * 60) / 60) * HOUR_PX;

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = Math.max(0, y(Math.max(startH * 60, minutesNowIn(tz) - 90)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startH]);

  const weekLabel = new Intl.DateTimeFormat(fmt.locale, { month: "long", year: "numeric" }).format(zonedTimeToUtc(days[3]!, 720, tz));
  const nowMin = minutesNowIn(tz);

  return (
    <>
      <h1 className="sr-only">{t("calendar.title")}</h1>
      <section className="grid items-start gap-8 lg:grid-cols-[264px_minmax(0,1fr)]">
        {/* ── left panels ─────────────────────────────────────────── */}
        <aside className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-1">
          <MiniMonth month={month} setMonth={setMonth} sel={sel} setSel={setSel} today={today} dots={live} colorOf={colorOf} />

          <div className="border-t border-line pt-5">
            <h3 className="flex items-center gap-2 text-[1.05rem] font-semibold">
              <Tags className="size-5 text-muted" aria-hidden />
              {t("calendar.services")}
            </h3>
            <ul className="mt-3.5">
              {services.data.length === 0 && <li className="py-1.5 text-sm text-muted">{t("services.empty")}</li>}
              {services.data.map((s) => {
                const total = inWeek.filter((b) => b.serviceId === s.id).reduce((n, b) => n + (b.endMin - b.startMin), 0);
                return (
                  <li key={s.id} className="flex items-center gap-2.5 py-2 text-[0.92rem]">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        className="size-[18px] shrink-0"
                        style={{ accentColor: colorOf(s.id) }}
                        checked={!hiddenServices.has(s.id)}
                        onChange={(e) => {
                          const next = new Set(hiddenServices);
                          if (e.target.checked) next.delete(s.id);
                          else next.add(s.id);
                          setHiddenServices(next);
                        }}
                      />
                      <span className="truncate">{s.name}</span>
                    </label>
                    <span className="flex shrink-0 items-center gap-1 text-[0.82rem] text-muted">
                      <Clock className="size-3.5" aria-hidden />
                      {hm(total)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="border-t border-line pt-5 sm:col-span-2 lg:col-span-1">
            <h3 className="flex items-center gap-2 text-[1.05rem] font-semibold">
              <Timer className="size-5 text-muted" aria-hidden />
              {t("calendar.schedules")}
            </h3>
            <ul className="mt-3.5">
              {members.data.map((m) => {
                const weekly = WEEKDAYS.reduce((n, d) => n + (m.schedule?.[d] ?? []).reduce((a, r) => a + hhmmToMinutes(r.end) - hhmmToMinutes(r.start), 0), 0);
                // This week's hours: days on approved leave are not worked.
                // Only days they'd normally work count as days off.
                const offDays = days.filter((d) => isAway(m.id, d) && (m.schedule?.[weekdayOf(d)]?.length ?? 0) > 0);
                const thisWeek = days
                  .filter((d) => !offDays.includes(d))
                  .reduce((n, d) => n + (m.schedule?.[weekdayOf(d)] ?? []).reduce((a, r) => a + hhmmToMinutes(r.end) - hhmmToMinutes(r.start), 0), 0);
                return (
                  <li key={m.id} className="flex items-center gap-2.5 py-2 text-[0.92rem]">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        className="size-[18px] shrink-0"
                        style={{ accentColor: m.color }}
                        checked={shownShifts.has(m.id)}
                        disabled={!weekly}
                        onChange={(e) => {
                          const next = new Set(shownShifts);
                          if (e.target.checked) next.add(m.id);
                          else next.delete(m.id);
                          setShownShifts(next);
                        }}
                      />
                      <span className="truncate">{m.displayName}</span>
                    </label>
                    <span className="shrink-0 text-right text-[0.82rem] text-muted">
                      {weekly ? (
                        offDays.length ? (
                          <>
                            <s className="opacity-60">{hm(weekly)}</s> {hm(thisWeek)}/{t("calendar.weekShort")}
                          </>
                        ) : (
                          `${hm(weekly)}/${t("calendar.weekShort")}`
                        )
                      ) : (
                        t("team.noSchedule")
                      )}
                      {offDays.length > 0 && (
                        <span className="flex items-center justify-end gap-1 text-xs text-amber-700 dark:text-amber-400">
                          <Palmtree className="size-3.5" aria-hidden />
                          {t("calendar.awayDays", { count: offDays.length })}
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        {/* ── week grid ───────────────────────────────────────────── */}
        <div className="min-w-0">
          <div className="mb-[18px] flex flex-wrap items-center gap-1.5">
            <IconBtn label={t("calendar.prevWeek")} onClick={() => setSel(addDays(sel, -7))}>
              <ChevronLeft className="size-6" aria-hidden />
            </IconBtn>
            <IconBtn label={t("calendar.nextWeek")} onClick={() => setSel(addDays(sel, 7))}>
              <ChevronRight className="size-6" aria-hidden />
            </IconBtn>
            <h2 className="mx-1 text-[clamp(1.3rem,2.6vw,1.9rem)] font-semibold capitalize tracking-tight">{weekLabel}</h2>
            <span className="rounded-full bg-subtle px-4 py-1.5 text-sm font-semibold">{t("calendar.week", { n: isoWeek(weekStart) })}</span>
            {canView(perms, "schedule") && (
              <div className="ml-1">
                <Segmented
                  label={t("calendar.view")}
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "bookings", label: t("calendar.viewBookings") },
                    { value: "staff", label: t("calendar.viewStaff") },
                  ]}
                />
              </div>
            )}
            {sel !== today && (
              <Button variant="secondary" size="sm" onClick={() => setSel(today)}>
                {t("calendar.today")}
              </Button>
            )}
            {canEdit(perms, "bookings") && (
              <Button className="ml-auto" icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(sel)}>
                {t("calendar.create")}
              </Button>
            )}
          </div>

          {view === "staff" ? (
            <Staffing days={days} today={today} members={members.data} leave={leave.data} />
          ) : (
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div ref={scroller} className="max-h-[640px] overflow-auto">
              <div className="min-w-[760px]">
                <div className="sticky top-0 z-10 grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-line bg-surface">
                  <div />
                  {days.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSel(d)}
                      className={cx("border-l border-line px-1 py-3.5 text-center text-[0.95rem]", d === sel ? "text-fg" : "text-muted")}
                    >
                      {t(`weekdaysShort.${weekdayOf(d)}`)}
                      <b
                        className={cx(
                          "mx-auto mt-0.5 grid size-10 place-items-center rounded-full text-[1.5rem] font-semibold leading-none",
                          d === today ? "bg-fg text-bg" : d === sel ? "text-fg" : "text-fg/70",
                        )}
                      >
                        {Number(d.slice(8))}
                      </b>
                      <AwayChips away={awayByDay.get(d) ?? []} members={members.data} />
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] pt-3.5">
                  <div className="relative" style={{ height: bodyH }}>
                    {Array.from({ length: endH - startH }, (_, i) => (
                      <span key={i} className="absolute right-2.5 -translate-y-1/2 text-[0.72rem] font-semibold text-muted" style={{ top: i * HOUR_PX }}>
                        {String(startH + i).padStart(2, "0")}:00
                      </span>
                    ))}
                  </div>
                  {days.map((d) => (
                    <DayColumn
                      key={d}
                      date={d}
                      height={bodyH}
                      y={y}
                      bookings={inWeek.filter((b) => b.date === d)}
                      shifts={members.data.filter((m) => shownShifts.has(m.id) && !isAway(m.id, d))}
                      colorOf={colorOf}
                      nowMin={d === today ? nowMin : null}
                      onOpen={setOpen}
                      onEmpty={canEdit(perms, "bookings") ? () => setCreating(d) : undefined}
                      fmt={fmt}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
          )}
        </div>
      </section>

      {open && (
        <Modal open onClose={() => setOpen(null)} title={open.service.name}>
          <BookingCard b={bookings.data.find((b) => b.id === open.id) ?? open} />
        </Modal>
      )}
      {creating && <NewBookingModal open onClose={() => setCreating(null)} services={services.data} initialDate={creating} />}
    </>
  );
}

/** Approved leave on one day, under the date in the week header. */
function AwayChips({ away, members }: { away: LeaveRequest[]; members: WithId<MemberDoc>[] }) {
  const { t } = useTranslation();
  if (!away.length) return null;
  return (
    <span className="mt-1.5 flex flex-col items-center gap-0.5">
      {away.map((r) => {
        const color = members.find((m) => m.id === r.staffUid)?.color ?? "#d97706";
        return (
          <span
            key={r.id}
            title={`${r.staffName} · ${t(`leave.types.${r.type}`)}`}
            className="flex max-w-full items-center gap-1 truncate rounded-full px-2 py-px text-[0.7rem] font-semibold"
            style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
          >
            <Palmtree className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{r.staffName.split(" ")[0]}</span>
          </span>
        );
      })}
    </span>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid size-[34px] place-items-center rounded-full hover:bg-subtle">
      {children}
    </button>
  );
}

function DayColumn({
  date,
  height,
  y,
  bookings,
  shifts,
  colorOf,
  nowMin,
  onOpen,
  onEmpty,
  fmt,
}: {
  date: string;
  height: number;
  y: (min: number) => number;
  bookings: Booking[];
  shifts: WithId<MemberDoc>[];
  colorOf: (serviceId: string) => string;
  nowMin: number | null;
  onOpen: (b: Booking) => void;
  onEmpty?: () => void;
  fmt: ReturnType<typeof useFmt>;
}) {
  const { t } = useTranslation();
  const wd = weekdayOf(date);

  // Side-by-side layout for overlapping bookings.
  const laid = useMemo(() => {
    const list = [...bookings].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
    const out: { b: Booking; col: number; cols: number }[] = [];
    let cluster: typeof out = [];
    let colsEnd: number[] = [];
    let clusterEnd = -1;
    const flush = () => {
      for (const x of cluster) x.cols = colsEnd.length;
      cluster = [];
      colsEnd = [];
    };
    for (const b of list) {
      if (cluster.length && b.startMin >= clusterEnd) flush();
      let c = colsEnd.findIndex((end) => end <= b.startMin);
      if (c === -1) c = colsEnd.length;
      colsEnd[c] = b.endMin;
      const item = { b, col: c, cols: 1 };
      cluster.push(item);
      out.push(item);
      clusterEnd = Math.max(clusterEnd, b.endMin);
    }
    flush();
    return out;
  }, [bookings]);

  return (
    <div
      className={cx("relative border-l border-line", onEmpty && "cursor-pointer")}
      style={{
        height,
        backgroundImage: `repeating-linear-gradient(to bottom, var(--line) 0, var(--line) 1px, transparent 1px, transparent ${HOUR_PX}px)`,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onEmpty?.();
      }}
    >
      {shifts.map((m) =>
        (m.schedule?.[wd] ?? []).map((r, i) => {
          const s = hhmmToMinutes(r.start);
          const e = hhmmToMinutes(r.end);
          return (
            <div
              key={`${m.id}-${i}`}
              className="pointer-events-none absolute inset-x-0.5 z-0 overflow-hidden rounded-r-lg border-l-[3px] px-1.5 py-0.5 text-[0.7rem] font-semibold leading-tight"
              style={
                {
                  top: y(s),
                  height: y(e) - y(s),
                  borderColor: m.color,
                  color: m.color,
                  background: `repeating-linear-gradient(135deg, color-mix(in srgb, ${m.color} 12%, transparent) 0 6px, transparent 6px 12px)`,
                } as CSSProperties
              }
            >
              {m.displayName}
              <small className="block font-medium opacity-80">
                {r.start}–{r.end}
              </small>
            </div>
          );
        }),
      )}

      {laid.map(({ b, col, cols }) => {
        const c = colorOf(b.serviceId);
        const h = Math.max(y(b.endMin) - y(b.startMin) - 2, 22);
        return (
          <button
            key={b.id}
            type="button"
            onClick={() => onOpen(b)}
            className={cx(
              "absolute z-[2] flex flex-col justify-between overflow-hidden rounded-r-xl border-l-4 px-2 py-1.5 text-left text-[0.78rem] text-fg hover:brightness-95",
              b.status === "pending" && "border-dashed",
            )}
            style={{
              top: y(b.startMin),
              height: h,
              left: `calc(${(col / cols) * 100}% + 3px)`,
              width: `calc(${100 / cols}% - 6px)`,
              borderColor: c,
              background: `color-mix(in srgb, ${c} 16%, var(--surface))`,
            }}
            title={`${b.service.name} · ${b.contact.name}`}
          >
            <b className="line-clamp-2 font-semibold leading-tight">
              {b.dog.name} · {b.service.name}
            </b>
            {h > 40 && (
              <small className="text-[0.72rem] font-semibold" style={{ color: c }}>
                {fmt.time(b.startMin)}–{fmt.time(b.endMin)}
                {b.status === "pending" && ` · ${t("bookings.status.pending")}`}
              </small>
            )}
          </button>
        );
      })}

      {nowMin !== null && y(nowMin) >= 0 && y(nowMin) <= height && (
        <div className="pointer-events-none absolute inset-x-0 z-[4] h-0.5 bg-fg" style={{ top: y(nowMin) }}>
          <span className="absolute -left-1 -top-[3px] size-2 rounded-full bg-fg" />
        </div>
      )}
    </div>
  );
}

function MiniMonth({
  month,
  setMonth,
  sel,
  setSel,
  today,
  dots,
  colorOf,
}: {
  month: string;
  setMonth: (m: string) => void;
  sel: string;
  setSel: (d: string) => void;
  today: string;
  dots: Booking[];
  colorOf: (id: string) => string;
}) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const first = `${month}-01`;
  const gridStart = startOfWeek(first);
  const [yy, mm] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const rows = Math.ceil((WEEKDAYS.indexOf(weekdayOf(first)) + daysInMonth) / 7);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(yy, mm - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const b of dots) {
      const list = m.get(b.date) ?? [];
      if (!list.includes(b.serviceId)) list.push(b.serviceId);
      m.set(b.date, list);
    }
    return m;
  }, [dots]);
  const title = new Intl.DateTimeFormat(fmt.locale, { month: "long", year: "numeric" }).format(new Date(Date.UTC(yy, mm - 1, 15)));

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[1.05rem] font-semibold capitalize">{title}</h3>
        <div className="flex">
          <IconBtn label={t("calendar.prevMonth")} onClick={() => shift(-1)}>
            <ChevronLeft className="size-5" aria-hidden />
          </IconBtn>
          <IconBtn label={t("calendar.nextMonth")} onClick={() => shift(1)}>
            <ChevronRight className="size-5" aria-hidden />
          </IconBtn>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-[0.85rem]">
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-1.5 text-[0.7rem] text-muted">
            {t(`weekdaysShort.${d}`)}
          </div>
        ))}
        {Array.from({ length: rows * 7 }, (_, i) => {
          const d = addDays(gridStart, i);
          const ids = byDay.get(d) ?? [];
          return (
            <button
              key={d}
              type="button"
              onClick={() => setSel(d)}
              aria-label={fmt.date(d, "long")}
              aria-current={d === today ? "date" : undefined}
              className={cx(
                "relative mx-auto h-9 w-[34px] rounded-full hover:bg-subtle",
                !d.startsWith(month) && "text-muted/60",
                d === today && "font-bold",
                d === sel && "bg-fg font-semibold text-bg hover:bg-fg",
              )}
            >
              {Number(d.slice(8))}
              {ids.length > 0 && (
                <span className="absolute bottom-0.5 left-1/2 flex -translate-x-1/2 gap-0.5">
                  {ids.slice(0, 3).map((id) => (
                    <i key={id} className="block size-1 rounded-full" style={{ background: colorOf(id) }} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Staffing: who works when, day by day ────────────────────────────── */

function Staffing({ days, today, members, leave }: { days: string[]; today: string; members: WithId<MemberDoc>[]; leave: LeaveRequest[] }) {
  const { t } = useTranslation();
  const active = members.filter((m) => m.status === "active");

  // Axis: earliest start to latest end of anyone this week (at least 08–18).
  let lo = 8 * 60;
  let hi = 18 * 60;
  for (const m of active)
    for (const d of WEEKDAYS)
      for (const r of m.schedule?.[d] ?? []) {
        lo = Math.min(lo, hhmmToMinutes(r.start));
        hi = Math.max(hi, hhmmToMinutes(r.end));
      }
  const from = Math.floor(lo / 60);
  const to = Math.ceil(hi / 60);
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  const pct = (min: number) => ((min - from * 60) / ((to - from) * 60)) * 100;

  if (!active.some((m) => WEEKDAYS.some((d) => (m.schedule?.[d] ?? []).length))) {
    return <div className="rounded-2xl border border-line p-8 text-center text-sm text-muted">{t("calendar.noSchedules")}</div>;
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-line px-4 py-3 sm:px-5">
      <div className="min-w-[680px]">
        {/* hour axis */}
        <div className="mb-2 grid grid-cols-[132px_1fr] gap-4">
          <div />
          <div className="relative h-4 text-[0.7rem] font-semibold text-muted">
            {hours.map((h) => (
              <span key={h} className="absolute -translate-x-1/2" style={{ left: `${pct(h * 60)}%` }}>
                {String(h).padStart(2, "0")}
              </span>
            ))}
          </div>
        </div>

        <ol className="divide-y divide-line">
          {days.map((d) => {
            const wd = weekdayOf(d);
            const away = awayOn(leave, d);
            const shifts = active
              .filter((m) => !away.some((r) => r.staffUid === m.id))
              .flatMap((m) => (m.schedule?.[wd] ?? []).map((r) => ({ m, s: hhmmToMinutes(r.start), e: hhmmToMinutes(r.end) })))
              .sort((a, b) => a.s - b.s);
            const people = new Set(shifts.map((x) => x.m.id)).size;
            const perHour = hours.map((h) => new Set(shifts.filter((x) => x.s < (h + 1) * 60 && x.e > h * 60).map((x) => x.m.id)).size);
            const peak = Math.max(0, ...perHour);
            return (
              <li key={d} className="grid grid-cols-[132px_1fr] gap-4 py-3.5">
                <div>
                  <p className="text-sm font-semibold">
                    {t(`weekdays.${wd}`)} <span className="font-normal text-muted">{Number(d.slice(8))}.</span>
                    {d === today && <span className="ml-1.5 rounded-full bg-fg px-1.5 py-px text-[0.65rem] font-semibold text-bg">{t("calendar.today")}</span>}
                  </p>
                  <p className={cx("mt-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold", people === 0 ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" : "bg-fg text-bg")}>
                    {t("calendar.peopleCount", { count: people })}
                  </p>
                  {peak > 1 && <p className="mt-1 text-xs text-muted">{t("calendar.peak", { count: peak })}</p>}
                  {away.length > 0 && (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      {t("calendar.away")}: {away.map((r) => r.staffName.split(" ")[0]).join(", ")}
                    </p>
                  )}
                </div>
                <div className="relative min-w-0">
                  {/* grid lines */}
                  <div className="pointer-events-none absolute inset-0">
                    {hours.map((h) => (
                      <span key={h} className="absolute inset-y-0 w-px bg-line" style={{ left: `${pct(h * 60)}%` }} />
                    ))}
                  </div>
                  <div className="relative space-y-1">
                    {shifts.length === 0 && <p className="py-2 text-sm text-muted">{t("calendar.nobody")}</p>}
                    {shifts.map((x, i) => (
                      <div key={i} className="relative h-7">
                        <span
                          className="absolute inset-y-0 flex items-center gap-1.5 overflow-hidden rounded-lg px-2 text-xs font-semibold text-white"
                          style={{ left: `${pct(x.s)}%`, width: `${pct(x.e) - pct(x.s)}%`, background: x.m.color }}
                          title={`${x.m.displayName} ${minutesToHHMM(x.s)}–${minutesToHHMM(x.e)}`}
                        >
                          <span className="truncate">{x.m.displayName}</span>
                          <span className="shrink-0 font-medium opacity-80">
                            {minutesToHHMM(x.s)}–{minutesToHHMM(x.e)}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* how many people per hour */}
                  {shifts.length > 0 && (
                    <div className="relative mt-1.5 flex h-5" aria-label={t("calendar.perHour")}>
                      {perHour.map((n, i) => (
                        <span
                          key={i}
                          className={cx("mx-px grid flex-1 place-items-center rounded text-[0.65rem] font-semibold", n === 0 ? "text-transparent" : n > 2 ? "text-bg" : "text-fg")}
                          style={{ background: n === 0 ? "transparent" : `color-mix(in srgb, var(--fg) ${Math.min(100, 14 + (n - 1) * 30)}%, transparent)` }}
                          title={t("calendar.peopleCount", { count: n })}
                        >
                          {n || ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-xs text-muted">{t("calendar.staffHint")}</p>
      </div>
    </div>
  );
}
