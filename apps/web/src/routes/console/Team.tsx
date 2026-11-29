/**
 * Team, in the style of public/html/upload.html ("Your colleagues"):
 * colleague cards, invitations by single-use link, and responsibilities
 * (roles) the owner hands out area by area.
 */
import { collection, query, where } from "firebase/firestore";
import { CalendarClock, Copy, Link2, Mail, Pencil, Plus, Search, Share2, ShieldCheck, Trash2, UserPlus, UserRound } from "lucide-react";
import { Link } from "react-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  createInvitation,
  deleteRole,
  INVITE_TTL_DAYS,
  removeMember,
  revokeInvitation,
  saveRole,
  setBookable,
  updateMember,
} from "@wt/data";
import {
  BUILT_IN_ROLES,
  DEFAULT_OPENING_HOURS,
  paths,
  WEEKDAYS,
  type InvitationDoc,
  type Level,
  type MemberDoc,
  type OpeningHours,
  type Permissions,
  type RoleDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { OpeningHoursEditor, openingHoursValid } from "../../components/OpeningHoursEditor.tsx";
import { db, PUBLIC_ORIGIN } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { useFmt, initials } from "../../lib/format.ts";
import { AREAS, completePermissions, useCustomRoles, useRoleName } from "../../lib/roles.ts";
import { Badge, Button, ErrorNote, Modal, PageHeader, Segmented, SelectField, Spinner, TextField, Toggle, cx } from "../../ui/index.tsx";

type Member = WithId<MemberDoc>;
type Role = WithId<RoleDoc>;

export function Team() {
  const { t } = useTranslation();
  const { bizId, uid, perms, member: me, settings } = useActiveBusiness();
  const canManage = perms.team === "edit";
  const isOwner = me?.roleId === "owner";
  const members = useCollection<MemberDoc>(query(collection(db, paths.members(bizId))), `members:${bizId}`);
  const invites = useCollection<InvitationDoc>(canManage ? query(collection(db, "invitations"), where("bizId", "==", bizId)) : null, `invites:${bizId}`);
  const roles = useCustomRoles();
  const roleName = useRoleName();

  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);
  const [roleEdit, setRoleEdit] = useState<Role | "new" | null>(null);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    const order = (m: Member) => (m.roleId === "owner" ? 0 : m.status === "active" ? 1 : 2);
    return members.data
      .filter((m) => !q || [m.displayName, m.email, roleName(m.roleId)].some((x) => x.toLowerCase().includes(q)))
      .sort((a, b) => order(a) - order(b) || a.displayName.localeCompare(b.displayName));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members.data, search, roles.data]);

  const openInvites = invites.data.filter((i) => !i.usedBy && !i.revoked && i.expiresAt.toMillis() > Date.now());

  return (
    <>
      <PageHeader
        title={t("team.title")}
        subtitle={t("team.subtitle")}
        actions={
          canManage && (
            <Button icon={<UserPlus className="size-4" aria-hidden />} onClick={() => setInviting(true)}>
              {t("team.invite")}
            </Button>
          )
        }
      />

      <div className="mb-5 flex items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            className="input rounded-full pl-10"
            placeholder={t("team.searchPlaceholder")}
            aria-label={t("common.search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="ml-auto text-sm text-muted">{t("team.count", { count: list.length })}</span>
      </div>

      {members.loading ? (
        <Spinner />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-[18px]">
          {list.map((m) => (
            <MemberCard
              key={m.id}
              m={m}
              roleLabel={roleName(m.roleId)}
              bookable={settings.staffUids.includes(m.id)}
              isMe={m.id === uid}
              canEdit={canManage && (m.roleId !== "owner" || m.id === uid)}
              onEdit={() => setEditing(m)}
            />
          ))}
        </div>
      )}

      {canManage && openInvites.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-4 text-xl font-semibold tracking-tight">{t("team.pendingInvites")}</h2>
          <div className="divide-y divide-line border-y border-line">
            {openInvites.map((i) => (
              <InviteRow key={i.id} invite={i} roleLabel={roleName(i.roleId)} />
            ))}
          </div>
        </section>
      )}

      {canManage && (
        <section className="mt-12">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-tight">{t("team.rolesTitle")}</h2>
            {isOwner && (
              <Button variant="secondary" size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setRoleEdit("new")}>
                {t("team.newRole")}
              </Button>
            )}
          </div>
          <p className="mb-4 text-sm text-muted">{t("team.rolesHint")}</p>
          <RolesTable
            roles={[
              { id: "admin", name: roleName("admin"), perms: BUILT_IN_ROLES.admin, builtIn: true },
              { id: "staff", name: roleName("staff"), perms: BUILT_IN_ROLES.staff, builtIn: true },
              ...roles.data.map((r) => ({ id: r.id, name: r.name, perms: completePermissions(r.permissions), onEdit: isOwner ? () => setRoleEdit(r) : undefined })),
            ]}
          />
        </section>
      )}

      {editing && <MemberDialog m={editing} roles={roles.data} onClose={() => setEditing(null)} />}
      {inviting && <InviteDialog roles={roles.data} onClose={() => setInviting(false)} />}
      {roleEdit && <RoleDialog role={roleEdit === "new" ? null : roleEdit} onClose={() => setRoleEdit(null)} />}
    </>
  );
}

/* ── Colleague card ─────────────────────────────────────────────────── */

function scheduleSummary(s: OpeningHours | undefined, dayName: (d: string) => string): string[] {
  if (!s) return [];
  const out: string[] = [];
  let i = 0;
  while (i < WEEKDAYS.length) {
    const r = s[WEEKDAYS[i]!]?.[0];
    if (!r) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < WEEKDAYS.length) {
      const n = s[WEEKDAYS[j + 1]!]?.[0];
      if (!n || n.start !== r.start || n.end !== r.end || (s[WEEKDAYS[j + 1]!]?.length ?? 0) > 1) break;
      j++;
    }
    out.push(`${i === j ? dayName(WEEKDAYS[i]!) : `${dayName(WEEKDAYS[i]!)}–${dayName(WEEKDAYS[j]!)}`} ${r.start}–${r.end}`);
    i = j + 1;
  }
  return out;
}

function MemberCard({
  m,
  roleLabel,
  bookable,
  isMe,
  canEdit,
  onEdit,
}: {
  m: Member;
  roleLabel: string;
  bookable: boolean;
  isMe: boolean;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  const sched = scheduleSummary(m.schedule, (d) => t(`weekdaysShort.${d}`));
  return (
    <article className={cx("card flex flex-col p-5 transition-colors hover:border-fg/25", m.status === "suspended" && "opacity-60")}>
      <div className="mb-3.5 flex items-center gap-3.5">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl text-[1rem] font-bold text-white" style={{ background: m.color }}>{initials(m.displayName)}</span>
        <div className="min-w-0">
          <h3 className="truncate text-[1.1rem] font-semibold tracking-tight">
            <Link to={isMe ? "/console/profile" : `/console/team/${m.id}`} className="hover:underline">
              {m.displayName}
            </Link>
            {isMe && <span className="ml-1.5 text-sm font-normal text-muted">({t("team.you")})</span>}
          </h3>
          <p className="truncate text-[0.92rem] text-muted">{roleLabel}</p>
        </div>
      </div>
      <div className="mb-3.5 flex flex-wrap gap-1.5">
        {m.status === "suspended" ? <Badge tone="amber">{t("team.suspended")}</Badge> : <Badge>{roleLabel}</Badge>}
        {bookable && <Badge tone="green">{t("team.bookable")}</Badge>}
      </div>
      <ul className="mb-4 grid gap-2 border-t border-line pt-3.5 text-[0.9rem]">
        {m.email && (
          <li className="grid grid-cols-[22px_1fr] items-start gap-2.5">
            <Mail className="mt-0.5 size-[18px] text-muted" aria-hidden />
            <a href={`mailto:${m.email}`} className="break-all underline-offset-2 hover:underline">
              {m.email}
            </a>
          </li>
        )}
        <li className="grid grid-cols-[22px_1fr] items-start gap-2.5">
          <CalendarClock className="mt-0.5 size-[18px] text-muted" aria-hidden />
          <span>{sched.length ? sched.map((x) => <span key={x} className="block">{x}</span>) : <span className="text-muted">{t("team.noSchedule")}</span>}</span>
        </li>
      </ul>
      <div className="mt-auto flex flex-wrap gap-2">
          <Link
            to={isMe ? "/console/profile" : `/console/team/${m.id}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-[0.85rem] font-semibold hover:bg-subtle"
          >
            <UserRound className="size-4" aria-hidden />
            {t("profile.open")}
          </Link>
          {canEdit && (
            <Button size="sm" variant="secondary" icon={<ShieldCheck className="size-4" aria-hidden />} onClick={onEdit}>
              {m.roleId === "owner" ? t("team.editSchedule") : t("team.editAccess")}
            </Button>
          )}
      </div>
    </article>
  );
}

/* ── Edit a colleague: responsibility, bookable, schedule, suspend/remove ── */

export function MemberDialog({ m, roles, onClose }: { m: Member; roles: Role[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, settings } = useActiveBusiness();
  const roleName = useRoleName();
  const isOwnerCard = m.roleId === "owner";
  const [roleId, setRoleId] = useState(m.roleId);
  const [active, setActive] = useState(m.status === "active");
  const [bookable, setBook] = useState(settings.staffUids.includes(m.id));
  const [hasSchedule, setHasSchedule] = useState(!!m.schedule);
  const [schedule, setSchedule] = useState<OpeningHours>(m.schedule ?? DEFAULT_OPENING_HOURS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDefault = settings.defaultStaffUid === m.id;

  async function save() {
    if (hasSchedule && !openingHoursValid(schedule)) return;
    setBusy(true);
    setError(null);
    try {
      const patch: Partial<MemberDoc> = { schedule: hasSchedule ? schedule : { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } };
      if (!isOwnerCard) Object.assign(patch, { roleId, status: active ? "active" : "suspended" });
      await updateMember(db, bizId, m.id, patch);
      if (!isDefault && bookable !== settings.staffUids.includes(m.id)) await setBookable(db, bizId, m.id, bookable);
      onClose();
    } catch (e) {
      console.error(e);
      setError(t("common.noPermission"));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm(t("team.removeConfirm", { name: m.displayName }))) return;
    setBusy(true);
    try {
      await removeMember(db, bizId, m.id, settings);
      onClose();
    } catch (e) {
      console.error(e);
      setError(t("common.error"));
      setBusy(false);
    }
  }

  const roleOptions = [
    { value: "admin", label: roleName("admin") },
    { value: "staff", label: roleName("staff") },
    ...roles.map((r) => ({ value: r.id, label: r.name })),
  ];

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={m.displayName}
      footer={
        <>
          {!isOwnerCard && (
            <Button variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="size-4" aria-hidden />} onClick={remove} disabled={busy}>
              {t("team.remove")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      {!isOwnerCard && (
        <>
          <SelectField label={t("team.responsibility")} value={roleId} onChange={(e) => setRoleId(e.target.value)} options={roleOptions} hint={t("team.responsibilityHint")} />
          <Toggle checked={active} onChange={setActive} label={t("team.active")} hint={t("team.activeHint")} />
        </>
      )}
      <Toggle
        checked={bookable || isDefault}
        onChange={setBook}
        disabled={isDefault}
        label={t("team.bookableLabel")}
        hint={isDefault ? t("team.bookableDefault") : t("team.bookableHint")}
      />
      <div className="border-t border-line pt-4">
        <Toggle checked={hasSchedule} onChange={setHasSchedule} label={t("team.schedule")} hint={t("team.scheduleHint")} />
        {hasSchedule && (
          <div className="mt-2">
            <OpeningHoursEditor value={schedule} onChange={setSchedule} />
          </div>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}

/* ── Invite ─────────────────────────────────────────────────────────── */

function inviteUrl(token: string) {
  return `${PUBLIC_ORIGIN}/join/${token}`;
}

function CopyLink({ url }: { url: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === "function";
  return (
    <div className="space-y-2">
      <code className="block w-full break-all rounded-xl bg-subtle px-3 py-2.5 text-sm">{url}</code>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          icon={<Copy className="size-4" aria-hidden />}
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? t("common.copied") : t("common.copy")}
        </Button>
        {canShare && (
          <Button size="sm" variant="secondary" icon={<Share2 className="size-4" aria-hidden />} onClick={() => navigator.share({ url }).catch(() => {})}>
            {t("team.share")}
          </Button>
        )}
      </div>
    </div>
  );
}

function InviteDialog({ roles, onClose }: { roles: Role[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, business, uid } = useActiveBusiness();
  const roleName = useRoleName();
  const [roleId, setRoleId] = useState("staff");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t("errors.invalid_email"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setToken(await createInvitation(db, { bizId, bizName: business.name, roleId, email, createdBy: uid }));
    } catch (e) {
      console.error(e);
      setError(t("common.noPermission"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t("team.invite")}
      footer={
        token ? (
          <Button onClick={onClose}>{t("common.done")}</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button onClick={create} loading={busy} icon={<Link2 className="size-4" aria-hidden />}>
              {t("team.createLink")}
            </Button>
          </>
        )
      }
    >
      {token ? (
        <>
          <p className="text-sm">{t("team.linkReady", { days: INVITE_TTL_DAYS })}</p>
          <CopyLink url={inviteUrl(token)} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted">{t("team.inviteHint")}</p>
          <SelectField
            label={t("team.responsibility")}
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            options={[
              { value: "admin", label: roleName("admin") },
              { value: "staff", label: roleName("staff") },
              ...roles.map((r) => ({ value: r.id, label: r.name })),
            ]}
          />
          <TextField label={t("team.inviteEmail")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} optional hint={t("team.inviteEmailHint")} />
          {error && <ErrorNote>{error}</ErrorNote>}
        </>
      )}
    </Modal>
  );
}

function InviteRow({ invite, roleLabel }: { invite: WithId<InvitationDoc>; roleLabel: string }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const [show, setShow] = useState(false);
  const expires = invite.expiresAt.toDate();
  return (
    <div className="py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{invite.email || t("team.anyone")}</p>
          <p className="text-sm text-muted">
            {roleLabel} · {t("team.expires", { date: fmt.dateTime(expires) })}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button size="sm" variant="ghost" onClick={() => setShow((v) => !v)} aria-expanded={show} icon={<Link2 className="size-4" aria-hidden />}>
            {t("team.link")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-red-600"
            onClick={async () => {
              if (confirm(t("team.revokeConfirm"))) await revokeInvitation(db, invite.id);
            }}
          >
            {t("team.revoke")}
          </Button>
        </div>
      </div>
      {show && (
        <div className="mt-3">
          <CopyLink url={inviteUrl(invite.id)} />
        </div>
      )}
    </div>
  );
}

/* ── Responsibilities (roles) ───────────────────────────────────────── */

function levelTone(l: Level) {
  return l === "edit" ? "green" : l === "none" ? "gray" : "blue";
}

/** All responsibilities side by side: areas down, responsibilities across. */
function RolesTable({ roles }: { roles: { id: string; name: string; perms: Permissions; builtIn?: boolean; onEdit?: () => void }[] }) {
  const { t } = useTranslation();
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-line text-left">
            <th className="py-2.5 pr-4 font-medium text-muted">{t("team.area")}</th>
            {roles.map((r) => (
              <th key={r.id} className="px-3 py-2.5 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  {r.name}
                  {r.builtIn && <span className="text-xs font-normal text-muted">({t("team.builtIn")})</span>}
                  {r.onEdit && (
                    <button
                      type="button"
                      onClick={r.onEdit}
                      aria-label={`${t("common.edit")}: ${r.name}`}
                      title={t("common.edit")}
                      className="grid size-7 place-items-center rounded-full text-muted hover:bg-subtle hover:text-fg"
                    >
                      <Pencil className="size-3.5" aria-hidden />
                    </button>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {AREAS.map((a) => (
            <tr key={a.section}>
              <td className="py-2.5 pr-4 text-muted">{t(`team.areas.${a.section}`)}</td>
              {roles.map((r) => (
                <td key={r.id} className="px-3 py-2.5">
                  <Badge tone={levelTone(r.perms[a.section])}>{t(`team.levels.${a.section === "bookings" && r.perms[a.section] === "own" ? "ownBookings" : r.perms[a.section]}`)}</Badge>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoleDialog({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId } = useActiveBusiness();
  const [name, setName] = useState(role?.name ?? "");
  const [perms, setPerms] = useState<Permissions>(() => (role ? completePermissions(role.permissions) : { ...BUILT_IN_ROLES.staff }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) {
      setError(t("errors.required"));
      return;
    }
    setBusy(true);
    try {
      await saveRole(db, bizId, role?.id ?? null, { name, permissions: completePermissions(perms) });
      onClose();
    } catch (e) {
      console.error(e);
      setError(t("common.noPermission"));
      setBusy(false);
    }
  }

  async function remove() {
    if (!role || !confirm(t("team.deleteRoleConfirm"))) return;
    await deleteRole(db, bizId, role.id);
    onClose();
  }

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={role ? role.name : t("team.newRole")}
      footer={
        <>
          {role && (
            <Button variant="ghost" className="mr-auto text-red-600" onClick={remove}>
              {t("common.delete")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <TextField label={t("team.roleName")} placeholder={t("team.roleNamePlaceholder")} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
      <div className="divide-y divide-line">
        {AREAS.map((a) => (
          <div key={a.section} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium">{t(`team.areas.${a.section}`)}</p>
              <p className="text-xs text-muted">{t(`team.areaHints.${a.section}`)}</p>
            </div>
            <Segmented
              label={t(`team.areas.${a.section}`)}
              value={perms[a.section]}
              onChange={(v) => setPerms({ ...perms, [a.section]: v })}
              options={a.levels.map((l) => ({ value: l, label: t(`team.levels.${a.section === "bookings" && l === "own" ? "ownBookings" : l}`) }))}
            />
          </div>
        ))}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}
