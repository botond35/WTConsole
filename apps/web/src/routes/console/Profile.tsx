/**
 * A coworker's profile: who they are, what they can access, when they work,
 * their upcoming jobs and their leave. /console/profile is my own;
 * /console/team/:uid is a colleague's (for people who manage the team).
 */
import { collection, doc, orderBy, query, Timestamp, where } from "firebase/firestore";
import { ArrowLeft, CalendarClock, Mail, Palmtree, Pencil, Phone, ShieldCheck, Undo2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { updateMember, withdrawLeave } from "@wt/data";
import {
  addDays,
  paths,
  resolvePermissions,
  todayIn,
  WEEKDAYS,
  zonedTimeToUtc,
  type BookingDoc,
  type MemberDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { StatusBadge } from "../../components/bookings.tsx";
import { LeaveDialog } from "../../components/LeaveDialog.tsx";
import { db } from "../../firebase.ts";
import { useCollection, useDocument, type WithId } from "../../lib/firestore.ts";
import { initials, useFmt } from "../../lib/format.ts";
import { useLeavePolicy, useLeaveRequests, usedThisYear, type LeaveRequest } from "../../lib/leave.ts";
import { AREAS, useCustomRoles, useRoleName } from "../../lib/roles.ts";
import { Badge, Button, Card, ErrorNote, Modal, Spinner, TextField, cx, type BadgeTone } from "../../ui/index.tsx";
import { MemberDialog } from "./Team.tsx";

const MEMBER_COLORS = ["#2F6FE4", "#2F9E52", "#D8493D", "#C98A12", "#7C5CFC", "#D6499E", "#10A398", "#E8590C"];

const statusTone: Record<LeaveRequest["status"], BadgeTone> = { pending: "amber", approved: "green", rejected: "red", cancelled: "gray" };

export function Profile() {
  const { uid: paramUid } = useParams();
  const { t } = useTranslation();
  const { bizId, uid } = useActiveBusiness();
  const targetUid = paramUid ?? uid;
  const m = useDocument<MemberDoc>(doc(db, paths.member(bizId, targetUid)), `member:${bizId}:${targetUid}`);
  if (m.loading) return <Spinner />;
  if (!m.data) return <ErrorNote>{t("profile.notFound")}</ErrorNote>;
  return <ProfileView m={m.data} isMe={targetUid === uid} fromTeam={!!paramUid} />;
}

function ProfileView({ m, isMe, fromTeam }: { m: WithId<MemberDoc>; isMe: boolean; fromTeam: boolean }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, perms, settings } = useActiveBusiness();
  const roleName = useRoleName();
  const roles = useCustomRoles();
  const policy = useLeavePolicy();
  const leave = useLeaveRequests(m.id);
  const [editing, setEditing] = useState(false);
  const [editingAccess, setEditingAccess] = useState(false);
  const [asking, setAsking] = useState(false);

  const theirPerms = resolvePermissions(m.roleId, Object.fromEntries(roles.data.map((r) => [r.id, r])));
  const canManage = perms.team === "edit" && (m.roleId !== "owner" || isMe);
  const canRecordLeave = isMe || perms.leave === "edit";
  const today = todayIn(settings.timeZone);
  const year = today.slice(0, 4);
  const used = usedThisYear(leave.data, m.id, year);
  const sick = usedThisYear(leave.data, m.id, year, "sick");
  const pendingDays = leave.data.filter((r) => r.status === "pending" && r.type === "vacation").reduce((n, r) => n + r.days, 0);

  // Upcoming jobs: mine (own access is enough) or anyone's for people who see all bookings.
  const seeBookings = perms.bookings === "view" || perms.bookings === "edit" || (isMe && perms.bookings === "own");
  const bookings = useCollection<BookingDoc>(
    seeBookings
      ? query(
          collection(db, paths.bookings(bizId)),
          where("staffUid", "==", m.id),
          where("startAt", ">=", Timestamp.fromDate(zonedTimeToUtc(today, 0, settings.timeZone))),
          where("startAt", "<", Timestamp.fromDate(zonedTimeToUtc(addDays(today, 14), 0, settings.timeZone))),
          orderBy("startAt"),
        )
      : null,
    `profile-bookings:${bizId}:${m.id}:${today}`,
  );
  const upcoming = bookings.data.filter((b) => b.status !== "cancelled");

  return (
    <>
      {fromTeam && (
        <Link to="/console/team" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-fg">
          <ArrowLeft className="size-4" aria-hidden />
          {t("team.title")}
        </Link>
      )}

      {/* header */}
      <section className="card mb-[18px] flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
        <span className="grid size-20 shrink-0 place-items-center rounded-3xl text-2xl font-bold text-white" style={{ background: m.color }}>
          {initials(m.displayName)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[1.75rem] font-semibold leading-tight tracking-[-0.03em]">{m.displayName}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Badge>{roleName(m.roleId)}</Badge>
            {settings.staffUids.includes(m.id) && <Badge tone="green">{t("team.bookable")}</Badge>}
            {m.status === "suspended" && <Badge tone="amber">{t("team.suspended")}</Badge>}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted">
            {m.email && (
              <li className="flex items-center gap-1.5">
                <Mail className="size-4" aria-hidden />
                <a href={`mailto:${m.email}`} className="hover:text-fg">
                  {m.email}
                </a>
              </li>
            )}
            {m.phone && (
              <li className="flex items-center gap-1.5">
                <Phone className="size-4" aria-hidden />
                <a href={`tel:${m.phone.replace(/\s/g, "")}`} className="hover:text-fg">
                  {m.phone}
                </a>
              </li>
            )}
            {m.joinedAt && "toDate" in m.joinedAt && <li>{t("profile.since", { date: fmt.date(isoOf(m.joinedAt.toDate()), "long") })}</li>}
          </ul>
        </div>
        <div className="flex flex-wrap gap-2">
          {isMe && (
            <Button variant="secondary" size="sm" icon={<Pencil className="size-4" aria-hidden />} onClick={() => setEditing(true)}>
              {t("profile.edit")}
            </Button>
          )}
          {canManage && (
            <Button variant="secondary" size="sm" icon={<ShieldCheck className="size-4" aria-hidden />} onClick={() => setEditingAccess(true)}>
              {m.roleId === "owner" ? t("team.editSchedule") : t("team.editAccess")}
            </Button>
          )}
        </div>
      </section>

      <div className="grid gap-[18px] lg:grid-cols-2">
        {/* schedule */}
        <Card title={t("team.schedule")}>
          <ul className="divide-y divide-line">
            {WEEKDAYS.map((d) => {
              const ranges = m.schedule?.[d] ?? [];
              return (
                <li key={d} className="flex items-center justify-between py-2 text-sm first:pt-0 last:pb-0">
                  <span className={cx("font-medium", !ranges.length && "text-muted")}>{t(`weekdays.${d}`)}</span>
                  <span className={cx("tabular-nums", !ranges.length && "text-muted")}>
                    {ranges.length ? ranges.map((r) => `${r.start}–${r.end}`).join(", ") : t("profile.off")}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>

        {/* leave */}
        <Card
          title={t("leave.title")}
          action={
            canRecordLeave && (
              <Button size="sm" icon={<Palmtree className="size-4" aria-hidden />} onClick={() => setAsking(true)}>
                {isMe ? t("leave.request") : t("leave.record")}
              </Button>
            )
          }
        >
          {policy.annualAllowanceDays > 0 && (
            <div className="mb-4">
              <div className="mb-1.5 flex items-baseline justify-between text-sm">
                <span className="text-muted">{t("leave.allowance", { year })}</span>
                <span className="font-semibold tabular-nums">{t("leave.remaining", { left: Math.max(0, policy.annualAllowanceDays - used), total: policy.annualAllowanceDays })}</span>
              </div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-subtle" aria-hidden>
                <span className="bg-fg" style={{ width: `${Math.min(100, (used / policy.annualAllowanceDays) * 100)}%` }} />
                <span className="bg-fg/30" style={{ width: `${Math.min(100, (pendingDays / policy.annualAllowanceDays) * 100)}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted">{t("leave.usedLine", { used, pending: pendingDays, sick })}</p>
            </div>
          )}
          {leave.data.length === 0 ? (
            <p className="text-sm text-muted">{t("leave.none")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {[...leave.data].reverse().slice(0, 8).map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {t(`leave.types.${r.type}`)} · {fmt.date(r.startDate)}
                      {r.endDate !== r.startDate && ` – ${fmt.date(r.endDate)}`}
                    </span>
                    <span className="text-xs text-muted">
                      {t("leave.daysCount", { count: r.days })}
                      {r.decisionNote && ` · ${r.decisionNote}`}
                    </span>
                  </span>
                  <Badge tone={statusTone[r.status]}>{t(`leave.status.${r.status}`)}</Badge>
                  {isMe && (r.status === "pending" || (r.status === "approved" && r.startDate > today)) && (
                    <button
                      type="button"
                      title={t("leave.withdraw")}
                      aria-label={t("leave.withdraw")}
                      className="grid size-8 place-items-center rounded-full text-muted hover:bg-subtle hover:text-fg"
                      onClick={async () => {
                        if (confirm(t("leave.withdrawConfirm"))) await withdrawLeave(db, bizId, r.id);
                      }}
                    >
                      <Undo2 className="size-4" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* access */}
        <Card title={isMe ? t("profile.myAccess") : t("profile.access")}>
          <ul className="grid gap-2 text-sm">
            {AREAS.map((a) => (
              <li key={a.section} className="flex items-center justify-between gap-2">
                <span className={theirPerms[a.section] === "none" ? "text-muted" : ""}>{t(`team.areas.${a.section}`)}</span>
                <Badge tone={theirPerms[a.section] === "edit" ? "green" : theirPerms[a.section] === "none" ? "gray" : "blue"}>
                  {t(`team.levels.${a.section === "bookings" && theirPerms[a.section] === "own" ? "ownBookings" : theirPerms[a.section]}`)}
                </Badge>
              </li>
            ))}
          </ul>
          {isMe && m.roleId !== "owner" && <p className="mt-4 text-xs text-muted">{t("profile.accessHint")}</p>}
        </Card>

        {/* upcoming jobs */}
        {seeBookings && (
          <Card title={t("profile.upcoming")}>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted">{t("profile.noUpcoming")}</p>
            ) : (
              <ol className="divide-y divide-line">
                {upcoming.slice(0, 8).map((b) => (
                  <li key={b.id} className="flex items-center gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                    <CalendarClock className="size-4 shrink-0 text-muted" aria-hidden />
                    <span className="w-28 shrink-0 tabular-nums text-muted">
                      {fmt.date(b.date, "short")} {fmt.time(b.startMin)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {b.dog.name} · {b.service.name}
                    </span>
                    <StatusBadge status={b.status} />
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
      </div>

      {editing && <EditProfile m={m} onClose={() => setEditing(false)} />}
      {editingAccess && <MemberDialog m={m} roles={roles.data} onClose={() => setEditingAccess(false)} />}
      {asking && <LeaveDialog member={m} onClose={() => setAsking(false)} />}
    </>
  );
}

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function EditProfile({ m, onClose }: { m: WithId<MemberDoc>; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId } = useActiveBusiness();
  const [name, setName] = useState(m.displayName);
  const [phone, setPhone] = useState(m.phone ?? "");
  const [color, setColor] = useState(m.color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) {
      setError(t("errors.required"));
      return;
    }
    setBusy(true);
    try {
      await updateMember(db, bizId, m.id, { displayName: name.trim(), phone: phone.trim(), color });
      onClose();
    } catch (e) {
      console.error(e);
      setError(t("common.error"));
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t("profile.edit")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <TextField label={t("auth.name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      <TextField label={t("clients.phone")} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} optional />
      <div>
        <p className="mb-2 text-sm font-medium">{t("profile.color")}</p>
        <div className="flex flex-wrap gap-2.5">
          {MEMBER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={color === c}
              onClick={() => setColor(c)}
              className={cx("size-8 rounded-full border-[3px] border-surface", color === c ? "ring-2 ring-fg" : "ring-1 ring-line")}
              style={{ background: c }}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">{t("profile.colorHint")}</p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}
