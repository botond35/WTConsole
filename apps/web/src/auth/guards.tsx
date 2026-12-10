import type { ReactNode } from "react";
import { canView, type Section } from "@wt/shared";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { Link, Navigate, useLocation } from "react-router";
import { Spinner } from "../ui/index.tsx";
import { isRealUser, useAuth } from "./AuthProvider.tsx";
import { useBusiness } from "./BusinessProvider.tsx";

export function RequireUser({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  if (user === undefined) return <Spinner />;
  if (!isRealUser(user)) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <>{children}</>;
}

/** Sends users without a business to onboarding. */
export function RequireBusiness({ children }: { children: ReactNode }) {
  const b = useBusiness();
  if (b.loading) return <Spinner />;
  if (!b.bizId || !b.business || !b.settings) return <Navigate to="/start" replace />;
  return <>{children}</>;
}

const HOME_ORDER: [Section, string][] = [
  ["dashboard", "/console"],
  ["bookings", "/console/calendar"],
  ["clients", "/console/clients"],
  ["shelter", "/console/shelter"],
  ["vaccinations", "/console/vaccinations"],
  ["services", "/console/services"],
  ["invoices", "/console/receipts"],
  ["team", "/console/team"],
  ["page", "/console/page"],
  ["settings", "/console/settings"],
];

/**
 * A console page only for people the owner gave that section to. Others get a
 * clear "no access" screen (the rules refuse the data anyway).
 */
export function RequireSection({ section, all, children }: { section: Section; all?: boolean; children: ReactNode }) {
  const b = useBusiness();
  // `all`: "only their own" is not enough (e.g. the leave report shows everyone).
  if (canView(b.perms, section) && !(all && b.perms[section] === "own")) return <>{children}</>;
  return <AccessDenied section={section} />;
}

function AccessDenied({ section }: { section: Section }) {
  const { t } = useTranslation();
  const b = useBusiness();
  const home = HOME_ORDER.find(([s]) => canView(b.perms, s));
  return (
    <div className="grid min-h-[60dvh] place-items-center px-4">
      <div className="card max-w-md p-8 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-subtle">
          <Lock className="size-6" aria-hidden />
        </span>
        <h1 className="mt-5 text-[1.4rem] font-semibold tracking-tight">{t("denied.title")}</h1>
        <p className="mt-2 text-sm text-muted">{t("denied.body", { area: t(`denied.areas.${section}`) })}</p>
        <p className="mt-1 text-sm text-muted">{t("denied.ask")}</p>
        {home && (
          <Link to={home[1]} className="mt-6 inline-flex min-h-11 items-center rounded-full bg-fg px-5 text-sm font-semibold text-bg hover:opacity-85">
            {t("denied.back")}
          </Link>
        )}
      </div>
    </div>
  );
}
