/**
 * Leave report for the owner / whoever handles leave: requests to decide
 * (with the bookings they clash with and who is left working), who is away
 * in the coming weeks, the yearly summary, and the leave rules.
 */
import { collection, orderBy, query, Timestamp, where } from "firebase/firestore";
import { AlertTriangle, CalendarX2, Check, Palmtree, UserRoundX, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { decideLeave, saveLeavePolicy } from "@wt/data";
import {
  addDays,
  datesInRange,
  paths,
  todayIn,
  weekdayOf,
  zonedTimeToUtc,
  type BookingDoc,
  type LeavePolicyDoc,
  type MemberDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { LeaveDialog } from "../../components/LeaveDialog.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { initials, useFmt } from "../../lib/format.ts";
import { awayOn, coverage, useLeavePolicy, useLeaveRequests, usedThisYear, type LeaveRequest } from "../../lib/leave.ts";
import { Badge, Button, Card, EmptyState, PageHeader, Segmented, SelectField, Spinner, TextField, cx } from "../../ui/index.tsx";

type Member = WithId<MemberDoc>;

export function Leave() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, perms, settings } = useActiveBusiness();
  const canDecide = perms.leave === "edit";
  const today = todayIn(settings.timeZone);
  const year = today.slice(0, 4);
  const policy = useLeavePolicy();
  const requests = useLeaveRequests();
  const members = useCollection<MemberDoc>(query(collection(db, paths.members(bizId))), `members:${bizId}`);
  const [recordFor, setRecordFor] = useState<Member | null>(null);
  const [picking, setPicking] = useState(false);

  // Bookings in the period covered by open/upcoming requests (to show clashes).
  const horizon = addDays(today, 120);
  const seeBookings = perms.bookings === "view" || perms.bookings === "edit";
  const bookings = useCollection<BookingDoc>(
    seeBookings
      ? query(
          collection(db, paths.bookings(bizId)),
          where("startAt", ">=", Timestamp.fromDate(zonedTimeToUtc(today, 0, settings.timeZone))),
          where("startAt", "<", Timestamp.fromDate(zonedTimeToUtc(horizon, 0, settings.timeZone))),
          orderBy("startAt"),
        )
      : null,
    `leave-bookings:${bizId}:${today}`,
  );

  const active = members.data.filter((m) => m.status === "active");
  const pending = requests.data.filter((r) => r.status === "pending" && r.endDate >= today);
  const awayToday = awayOn(requests.data, today);
  const upcoming = requests.data.filter((r) => r.status === "approved" && r.endDate >= today && r.startDate <= addDays(today, 30));
  const flagged = pending.filter((r) => r.violatesNotice);

  if (requests.loading || members.loading) return <Spinner />;

  const kpis = [
    { icon: Palmtree, label: t("leave.kpiPending"), value: pending.length },
    { icon: UserRoundX, label: t("leave.kpiAwayToday"), value: awayToday.length, sub: awayToday.map((r) => r.staffName).join(", ") },
    { icon: CalendarX2, label: t("leave.kpiNext30"), value: upcoming.length },
    { icon: AlertTriangle, label: t("leave.kpiShort"), value: flagged.length },
  ];

  return (
    <>
      <PageHeader
        title={t("leave.reportTitle")}
        subtitle={t("leave.reportSubtitle")}
        actions={
          canDecide && (
            <Button icon={<Palmtree className="size-4" aria-hidden />} onClick={() => setPicking(true)}>
              {t("leave.record")}
            </Button>
          )
        }
      />

      <div className="grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="card p-5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-muted">{k.label}</p>
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-subtle">
                <k.icon className="size-[18px]" aria-hidden />
              </span>
            </div>
            <p className="mt-2 text-[1.75rem] font-semibold tabular-nums tracking-tight">{k.value}</p>
            {k.sub && <p className="truncate text-xs text-muted">{k.sub}</p>}
          </div>
        ))}
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-[1.05rem] font-semibold tracking-tight">{t("leave.toDecide")}</h2>
        {pending.length === 0 ? (
          <EmptyState>{t("leave.nothingToDecide")}</EmptyState>
        ) : (
          <div className="grid gap-[18px] xl:grid-cols-2">
            {pending.map((r) => (
              <RequestCard key={r.id} r={r} members={active} all={requests.data} bookings={seeBookings ? bookings.data : null} canDecide={canDecide} policy={policy} />
            ))}
          </div>
        )}
      </section>

      <section className="mt-8">
        <Card title={t("leave.timeline")}>
          <Timeline members={active} requests={requests.data} today={today} />
        </Card>
      </section>

      <div className="mt-[18px] grid gap-[18px] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card title={t("leave.summary", { year })}>
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="px-1 pb-2 font-medium">{t("leave.colPerson")}</th>
                  {policy.annualAllowanceDays > 0 && <th className="px-1 pb-2 text-right font-medium">{t("leave.colAllowance")}</th>}
                  <th className="px-1 pb-2 text-right font-medium">{t("leave.colTaken")}</th>
                  {policy.annualAllowanceDays > 0 && <th className="px-1 pb-2 text-right font-medium">{t("leave.colLeft")}</th>}
                  <th className="px-1 pb-2 text-right font-medium">{t("leave.colSick")}</th>
                  <th className="px-1 pb-2 text-right font-medium">{t("leave.colPending")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {active.map((m) => {
                  const used = usedThisYear(requests.data, m.id, year);
                  const left = policy.annualAllowanceDays - used;
                  const pend = requests.data.filter((r) => r.staffUid === m.id && r.status === "pending").reduce((n, r) => n + r.days, 0);
                  return (
                    <tr key={m.id}>
                      <td className="px-1 py-2.5">
                        <Link to={`/console/team/${m.id}`} className="flex items-center gap-2.5 font-medium hover:underline">
                          <span className="grid size-7 place-items-center rounded-lg text-[0.7rem] font-bold text-white" style={{ background: m.color }}>
                            {initials(m.displayName)}
                          </span>
                          {m.displayName}
                        </Link>
                      </td>
                      {policy.annualAllowanceDays > 0 && <td className="px-1 text-right tabular-nums">{policy.annualAllowanceDays}</td>}
                      <td className="px-1 text-right tabular-nums">{used}</td>
                      {policy.annualAllowanceDays > 0 && (
                        <td className={cx("px-1 text-right font-semibold tabular-nums", left < 0 && "text-red-600")}>{left}</td>
                      )}
                      <td className="px-1 text-right tabular-nums">{usedThisYear(requests.data, m.id, year, "sick")}</td>
                      <td className="px-1 text-right tabular-nums text-muted">{pend || "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        {canDecide && <PolicyCard policy={policy} />}
      </div>

      {picking && (
        <PickPerson
          members={active}
          onPick={(m) => {
            setPicking(false);
            setRecordFor(m);
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {recordFor && <LeaveDialog member={recordFor} onClose={() => setRecordFor(null)} />}
    </>
  );
}

/** Choose whose leave to record. */
function PickPerson({ members, onPick, onClose }: { members: Member[]; onPick: (m: Member) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [id, setId] = useState(members[0]?.id ?? "");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4" onClick={onClose}>
      <div className="card w-full max-w-sm space-y-4 p-6" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t("leave.record")}>
        <h2 className="text-[1.2rem] font-semibold">{t("leave.record")}</h2>
        <SelectField label={t("leave.colPerson")} value={id} onChange={(e) => setId(e.target.value)} options={members.map((m) => ({ value: m.id, label: m.displayName }))} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => onPick(members.find((m) => m.id === id)!)}>{t("common.next")}</Button>
        </div>
      </div>
    </div>
  );
}

/* ── One request, with what it means for the business ──────────────── */

function RequestCard({
  r,
  members,
  all,
  bookings,
  canDecide,
  policy,
}: {
  r: LeaveRequest;
  members: Member[];
  all: LeaveRequest[];
  bookings: WithId<BookingDoc>[] | null;
  canDecide: boolean;
  policy: LeavePolicyDoc;
}) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, uid } = useActiveBusiness();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const person = members.find((m) => m.id === r.staffUid);
  const cover = useMemo(() => coverage(r, members, all).filter((c) => c.scheduled || datesInRange(r.startDate, r.endDate).length <= 7), [r, members, all]);
  const clashes = (bookings ?? []).filter((b) => b.staffUid === r.staffUid && b.status !== "cancelled" && b.date >= r.startDate && b.date <= r.endDate);
  const thin = cover.filter((c) => c.scheduled && c.others.length === 0);

  async function decide(d: "approved" | "rejected") {
    setBusy(d);
    try {
      await decideLeave(db, bizId, r.id, d, uid, note);
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className="card p-5">
      <header className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl text-sm font-bold text-white" style={{ background: person?.color ?? "#64748b" }}>
          {initials(r.staffName)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{r.staffName}</h3>
          <p className="text-sm text-muted">
            {t(`leave.types.${r.type}`)} · {fmt.date(r.startDate, "long")}
            {r.endDate !== r.startDate && ` – ${fmt.date(r.endDate, "long")}`}
          </p>
        </div>
        <Badge>{t("leave.daysCount", { count: r.days })}</Badge>
      </header>

      {r.reason && <p className="mt-3 rounded-xl bg-subtle px-3 py-2 text-sm">“{r.reason}”</p>}

      <ul className="mt-4 space-y-2 text-sm">
        <li className={cx("flex items-start gap-2", r.violatesNotice && "text-amber-700 dark:text-amber-400")}>
          <AlertTriangle className={cx("mt-0.5 size-4 shrink-0", !r.violatesNotice && "text-muted")} aria-hidden />
          {r.violatesNotice ? t("leave.noticeShort", { given: r.noticeDays, need: policy.minNoticeDays }) : t("leave.noticeOk", { given: r.noticeDays })}
        </li>
        {bookings && (
          <li className={cx("flex items-start gap-2", clashes.length > 0 && "text-red-700 dark:text-red-400")}>
            <CalendarX2 className={cx("mt-0.5 size-4 shrink-0", !clashes.length && "text-muted")} aria-hidden />
            <span>
              {clashes.length ? t("leave.clashes", { count: clashes.length }) : t("leave.noClashes")}
              {clashes.length > 0 && (
                <span className="mt-1 block text-xs text-muted">
                  {clashes
                    .slice(0, 4)
                    .map((b) => `${fmt.date(b.date, "short")} ${fmt.time(b.startMin)} ${b.dog.name}`)
                    .join(" · ")}
                  {clashes.length > 4 && " …"}
                </span>
              )}
            </span>
          </li>
        )}
        <li className={cx("flex items-start gap-2", thin.length > 0 && "text-red-700 dark:text-red-400")}>
          <Users className={cx("mt-0.5 size-4 shrink-0", !thin.length && "text-muted")} aria-hidden />
          {thin.length ? t("leave.nobodyLeft", { count: thin.length }) : t("leave.othersWork")}
        </li>
      </ul>

      {cover.length > 0 && (
        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
          {cover.map((c) => (
            <div
              key={c.date}
              title={c.others.map((m) => m.displayName).join(", ") || t("leave.nobody")}
              className={cx(
                "flex w-12 shrink-0 flex-col items-center rounded-xl border px-1 py-1.5 text-[0.7rem]",
                !c.scheduled ? "border-line text-muted" : c.others.length === 0 ? "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300" : "border-line",
              )}
            >
              <span>{t(`weekdaysShort.${weekdayOf(c.date)}`)}</span>
              <b className="text-sm">{Number(c.date.slice(8))}</b>
              <span className="tabular-nums">{c.scheduled ? t("leave.left", { count: c.others.length }) : "–"}</span>
            </div>
          ))}
        </div>
      )}

      {canDecide && (
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          <TextField label={t("leave.note")} value={note} onChange={(e) => setNote(e.target.value)} optional maxLength={500} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" icon={<X className="size-4" aria-hidden />} loading={busy === "rejected"} onClick={() => decide("rejected")}>
              {t("leave.reject")}
            </Button>
            <Button icon={<Check className="size-4" aria-hidden />} loading={busy === "approved"} onClick={() => decide("approved")}>
              {t("leave.approve")}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

/* ── Who is away in the next 4 weeks ─────────────────────────────────── */

function Timeline({ members, requests, today }: { members: Member[]; requests: LeaveRequest[]; today: string }) {
  const { t } = useTranslation();
  const days = Array.from({ length: 28 }, (_, i) => addDays(today, i));
  const live = requests.filter((r) => r.status === "approved" || r.status === "pending");
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="border-separate border-spacing-0.5 text-[0.7rem]">
        <thead>
          <tr>
            <th className="sticky left-0 z-[1] min-w-32 bg-surface" />
            {days.map((d) => (
              <th key={d} className={cx("w-7 text-center font-medium", weekdayOf(d) === "sat" || weekdayOf(d) === "sun" ? "text-muted/60" : "text-muted")}>
                {t(`weekdaysShort.${weekdayOf(d)}`)}
                <span className="block text-[0.8rem] font-semibold text-fg">{Number(d.slice(8))}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <th className="sticky left-0 z-[1] max-w-40 truncate bg-surface pr-3 text-left text-sm font-medium">{m.displayName}</th>
              {days.map((d) => {
                const r = live.find((x) => x.staffUid === m.id && x.startDate <= d && x.endDate >= d);
                const works = (m.schedule?.[weekdayOf(d)]?.length ?? 0) > 0;
                return (
                  <td
                    key={d}
                    title={r ? `${t(`leave.types.${r.type}`)} · ${t(`leave.status.${r.status}`)}` : undefined}
                    className={cx("h-7 w-7 rounded-md", r ? "" : works ? "bg-subtle" : "")}
                    style={
                      r
                        ? r.status === "approved"
                          ? { background: r.type === "sick" ? "#ef4444" : m.color }
                          : { background: `repeating-linear-gradient(135deg, ${m.color} 0 4px, transparent 4px 8px)` }
                        : undefined
                    }
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <i className="block size-3 rounded bg-fg" /> {t("leave.legendApproved")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="block size-3 rounded" style={{ background: "repeating-linear-gradient(135deg, var(--fg) 0 2px, transparent 2px 4px)" }} />
          {t("leave.legendPending")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="block size-3 rounded bg-red-500" /> {t("leave.types.sick")}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="block size-3 rounded bg-subtle ring-1 ring-line" /> {t("leave.legendWorks")}
        </span>
      </p>
    </div>
  );
}

/* ── Rules ───────────────────────────────────────────────────────────── */

function PolicyCard({ policy }: { policy: LeavePolicyDoc }) {
  const { t } = useTranslation();
  const { bizId } = useActiveBusiness();
  const [p, setP] = useState(policy);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(p) !== JSON.stringify(policy);
  return (
    <Card title={t("leave.rules")}>
      <div className="space-y-4">
        <TextField
          label={t("leave.minNotice")}
          type="number"
          min={0}
          max={365}
          value={p.minNoticeDays}
          onChange={(e) => setP({ ...p, minNoticeDays: Math.max(0, Math.min(365, Math.trunc(Number(e.target.value) || 0))) })}
          hint={t("leave.minNoticeHint")}
        />
        <div>
          <p className="mb-2 text-sm font-medium">{t("leave.whenShort")}</p>
          <Segmented
            label={t("leave.whenShort")}
            value={p.enforcement}
            onChange={(v) => setP({ ...p, enforcement: v })}
            options={[
              { value: "flag", label: t("leave.enforceFlag") },
              { value: "block", label: t("leave.enforceBlock") },
            ]}
          />
        </div>
        <TextField
          label={t("leave.allowanceField")}
          type="number"
          min={0}
          max={365}
          value={p.annualAllowanceDays}
          onChange={(e) => setP({ ...p, annualAllowanceDays: Math.max(0, Math.min(365, Math.trunc(Number(e.target.value) || 0))) })}
          hint={t("leave.allowanceHint")}
        />
        <div className="flex items-center justify-end gap-3">
          {saved && !dirty && <span className="text-sm text-muted">{t("common.saved")}</span>}
          <Button
            disabled={!dirty}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              await saveLeavePolicy(db, bizId, p);
              setBusy(false);
              setSaved(true);
            }}
          >
            {t("common.save")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
