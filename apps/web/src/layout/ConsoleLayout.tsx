/**
 * Console frame in the style of public/html/upload.html: white vertical nav
 * that collapses to icons, black pill for the active item. Phones get a
 * bottom bar instead. Every item is filtered by the member's permissions, so
 * each person sees only the sections the owner gave them.
 */
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  Globe,
  House,
  LogOut,
  MoreHorizontal,
  Palmtree,
  ReceiptText,
  Settings as SettingsIcon,
  BedDouble,
  HeartHandshake,
  Pill,
  Scissors,
  Syringe,
  Tags,
  UserRound,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { collection, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { canView, paths, type Section } from "@wt/shared";
import { useAuth } from "../auth/AuthProvider.tsx";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import { useCollection } from "../lib/firestore.ts";
import { initials } from "../lib/format.ts";
import { useRoleName } from "../lib/roles.ts";
import { useTerms } from "../lib/terms.ts";
import { cx } from "../ui/index.tsx";
import { Prefs } from "./Prefs.tsx";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  section: Section;
  badge?: number;
}

const NAV_KEY = "wt-nav-closed";

/** Black label next to an icon when the menu is collapsed (as in upload.html). */
function Tip({ children }: { children: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 z-50 -translate-y-1/2 whitespace-nowrap rounded-[10px] bg-fg px-3 py-1.5 text-[0.82rem] font-semibold text-bg opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {children}
    </span>
  );
}

export function ConsoleLayout() {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { bizId, business, member, perms } = useActiveBusiness();
  const roleName = useRoleName();
  const terms = useTerms();
  const mods = business.modules;
  const [moreOpen, setMoreOpen] = useState(false);
  const [closed, setClosed] = useState(() => localStorage.getItem(NAV_KEY) === "1");
  useEffect(() => localStorage.setItem(NAV_KEY, closed ? "1" : "0"), [closed]);

  const ownOnly = perms.bookings === "own";
  const pending = useCollection(
    canView(perms, "bookings") && !ownOnly ? query(collection(db, paths.bookings(bizId)), where("status", "==", "pending")) : null,
    `nav-pending:${bizId}`,
  );

  // The leave report is a tab only for whoever handles leave; others ask for leave on their profile.
  const leaveManager = perms.leave === "view" || perms.leave === "edit";
  const pendingLeave = useCollection(
    perms.leave === "edit" ? query(collection(db, paths.leaveRequests(bizId)), where("status", "==", "pending")) : null,
    `nav-leave:${bizId}`,
  );

  // New adoption applications from the public page.
  const shelterOn = business.modules.shelter && canView(perms, "shelter");
  const newApps = useCollection(
    shelterOn ? query(collection(db, paths.adoptionApplications(bizId)), where("status", "==", "new")) : null,
    `nav-adoptions:${bizId}`,
  );

  const items: NavItem[] = (
    [
      { to: "/console", label: t("nav.dashboard"), icon: House, section: "dashboard" },
      { to: "/console/calendar", label: t("nav.calendar"), icon: CalendarRange, section: "bookings" },
      { to: "/console/bookings", label: terms.bookings, icon: CalendarDays, section: "bookings", badge: pending.data.length },
      ...(mods.boarding ? ([{ to: "/console/stays", label: t("nav.stays"), icon: BedDouble, section: "bookings" }] satisfies NavItem[]) : []),
      ...(mods.grooming ? ([{ to: "/console/grooming", label: t("nav.grooming"), icon: Scissors, section: "dogs" }] satisfies NavItem[]) : []),
      { to: "/console/clients", label: terms.clients, icon: Users, section: "clients" },
      { to: "/console/shelter", label: t("nav.shelter"), icon: HeartHandshake, section: "shelter", badge: newApps.data.length },
      ...(mods.vaccinations
        ? ([
            { to: "/console/vaccinations", label: t("nav.vaccinations"), icon: Syringe, section: "vaccinations" },
            { to: "/console/medicines", label: t("nav.medicines"), icon: Pill, section: "vaccinations" },
          ] satisfies NavItem[])
        : []),
      { to: "/console/services", label: t("nav.services"), icon: Tags, section: "services" },
      { to: "/console/receipts", label: t("nav.receipts"), icon: ReceiptText, section: "invoices" },
      { to: "/console/team", label: t("nav.team"), icon: UsersRound, section: "team" },
      { to: "/console/leave", label: t("nav.leave"), icon: Palmtree, section: "leave", badge: pendingLeave.data.length },
      { to: "/console/page", label: t("nav.page"), icon: Globe, section: "page" },
      { to: "/console/settings", label: t("nav.settings"), icon: SettingsIcon, section: "settings" },
    ] satisfies NavItem[]
  ).filter(
    (i) =>
      canView(perms, i.section) &&
      (i.section !== "invoices" || business.modules.invoices) &&
      (i.section !== "shelter" || business.modules.shelter) &&
      (i.section !== "leave" || leaveManager),
  );

  const primary = items.slice(0, 4);
  const overflow = items.slice(4);

  async function handleSignOut() {
    await signOut();
    navigate("/");
  }

  const badge = (n?: number) =>
    !!n && (
      <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">
        {n}
      </span>
    );

  return (
    <div className="min-h-dvh bg-bg">
      {/* ── Desktop: vertical nav ─────────────────────────────────────── */}
      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 hidden flex-col print:hidden gap-5 border-r border-line bg-bg px-3.5 py-[18px] transition-[width] duration-200 lg:flex",
          closed ? "w-[76px]" : "w-[248px]",
        )}
      >
        <div className={cx("flex min-h-12 items-center gap-2", closed ? "justify-center" : "justify-between")}>
          {!closed && (
            <div className="flex min-w-0 items-center gap-2.5 pl-1">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-fg text-sm font-bold text-bg">{initials(business.name)}</span>
              <span className="min-w-0">
                <span className="block truncate text-[0.95rem] font-bold tracking-tight">{business.name}</span>
                <span className="block truncate text-xs text-muted">{t(`types.${business.type}`)}</span>
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setClosed((v) => !v)}
            aria-label={closed ? t("nav.expand") : t("nav.collapse")}
            aria-expanded={!closed}
            className="group relative grid size-9 shrink-0 place-items-center rounded-full border border-line bg-surface hover:bg-subtle"
          >
            <ChevronLeft className={cx("size-5 transition-transform", closed && "rotate-180")} aria-hidden />
            {closed && <Tip>{t("nav.expand")}</Tip>}
          </button>
        </div>

        <nav className={cx("flex flex-1 flex-col gap-1.5", closed ? "overflow-visible" : "overflow-y-auto")} aria-label={t("nav.label")}>
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.to === "/console"}
              aria-label={closed ? i.label : undefined}
              className={({ isActive }) =>
                cx(
                  "group relative flex h-12 shrink-0 items-center rounded-[14px] px-3 font-medium transition-colors",
                  isActive ? "bg-fg text-bg" : "text-muted hover:bg-subtle hover:text-fg",
                  closed && "justify-center px-0",
                )
              }
            >
              <span className="relative">
                <i.icon className="size-[22px]" aria-hidden />
                {badge(i.badge)}
              </span>
              {closed ? <Tip>{i.label}</Tip> : <span className="ml-3.5 truncate text-[0.95rem]">{i.label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-3 pt-2">
          <NavLink
            to="/console/profile"
            aria-label={closed ? t("nav.profile") : undefined}
            className={({ isActive }) =>
              cx("group relative flex items-center gap-3 rounded-[14px] p-1.5", isActive ? "bg-subtle" : "hover:bg-subtle", closed && "justify-center")
            }
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl text-xs font-semibold text-white" style={{ background: member?.color ?? "#64748b" }}>
              {member ? initials(member.displayName) : <UserRound className="size-4" aria-hidden />}
            </span>
            {closed ? (
              <Tip>{t("nav.profile")}</Tip>
            ) : (
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{member?.displayName}</span>
                <span className="block truncate text-xs text-muted">{roleName(member?.roleId ?? "")}</span>
              </span>
            )}
          </NavLink>
          {!closed && <Prefs compact />}
          <button
            type="button"
            onClick={handleSignOut}
            aria-label={closed ? t("nav.signOut") : undefined}
            className={cx(
              "group relative flex h-11 w-full items-center gap-3 rounded-[14px] px-3 text-sm font-medium text-muted hover:bg-subtle hover:text-fg",
              closed && "justify-center px-0",
            )}
          >
            <LogOut className="size-5" aria-hidden />
            {closed ? <Tip>{t("nav.signOut")}</Tip> : t("nav.signOut")}
          </button>
        </div>
      </aside>

      {/* ── Phone: top bar ────────────────────────────────────────────── */}
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur lg:hidden print:hidden">
        <span className="grid size-8 place-items-center rounded-lg bg-fg text-xs font-bold text-bg">{initials(business.name)}</span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{business.name}</span>
        <Link to="/console/profile" className="grid size-8 place-items-center rounded-full text-[0.7rem] font-semibold text-white" style={{ background: member?.color ?? "#64748b" }} aria-label={t("nav.profile")}>
          {member ? initials(member.displayName) : "?"}
        </Link>
      </header>

      <main
        className={cx(
          "px-4 pb-28 pt-6 transition-[margin] duration-200 sm:px-6 lg:pb-16 lg:pt-8",
          closed ? "lg:ml-[76px] lg:px-10" : "lg:ml-[248px] lg:px-10",
          "print:m-0 print:p-0",
        )}
      >
        <div className="mx-auto max-w-[1200px]">
          <Outlet />
        </div>
      </main>

      {/* ── Phone: bottom bar ─────────────────────────────────────────── */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-bg lg:hidden print:hidden" aria-label={t("nav.label")}>
        {primary.map((i) => (
          <NavLink
            key={i.to}
            to={i.to}
            end={i.to === "/console"}
            onClick={() => setMoreOpen(false)}
            className={({ isActive }) =>
              cx("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium", isActive ? "text-fg" : "text-muted")
            }
          >
            {({ isActive }) => (
              <>
                <span className={cx("relative grid h-8 w-12 place-items-center rounded-full", isActive && "bg-fg text-bg")}>
                  <i.icon className="size-5" aria-hidden />
                  {badge(i.badge)}
                </span>
                <span className="max-w-full truncate px-1">{i.label}</span>
              </>
            )}
          </NavLink>
        ))}
        {/* always present: it also holds language, theme and sign-out */}
        {(
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted"
          >
            <span className="grid h-8 w-12 place-items-center rounded-full">
              <MoreHorizontal className="size-5" aria-hidden />
            </span>
            {t("nav.more")}
          </button>
        )}
      </nav>
      {moreOpen && (
        <div className="fixed inset-0 z-20 bg-black/30 lg:hidden" onClick={() => setMoreOpen(false)}>
          <div className="safe-bottom absolute inset-x-3 bottom-20 rounded-2xl border border-line bg-surface p-2 shadow-(--shadow-lift)" onClick={(e) => e.stopPropagation()}>
            {overflow.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                onClick={() => setMoreOpen(false)}
                className={({ isActive }) =>
                  cx("flex min-h-12 items-center gap-3 rounded-2xl px-3 text-sm font-medium", isActive ? "bg-fg text-bg" : "text-fg hover:bg-subtle")
                }
              >
                <i.icon className="size-5" aria-hidden />
                {i.label}
              </NavLink>
            ))}
            <div className="flex items-center justify-between gap-2 border-t border-line px-1 py-2">
              <Link to="/console/profile" onClick={() => setMoreOpen(false)} className="flex min-w-0 items-center gap-2.5 rounded-2xl p-2 hover:bg-subtle">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl text-xs font-semibold text-white" style={{ background: member?.color ?? "#64748b" }}>
                  {member ? initials(member.displayName) : "?"}
                </span>
                <span className="min-w-0 text-xs text-muted">
                  <span className="block truncate font-semibold text-fg">{member?.displayName}</span>
                  {t("nav.profile")}
                </span>
              </Link>
              <Prefs compact />
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-sm font-medium text-muted hover:bg-subtle"
            >
              <LogOut className="size-5" aria-hidden />
              {t("nav.signOut")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
