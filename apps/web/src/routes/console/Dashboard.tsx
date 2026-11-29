/** Home of the console: a calm overview in the style of upload.html. */
import { collection, doc, query } from "firebase/firestore";
import { ArrowRight, CalendarClock, CalendarDays, Copy, ExternalLink, Hourglass, Plus, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { addDays, canEdit, canView, paths, todayIn, weekdayOf, type MemberDoc, type PageDoc } from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { BookingCard, NewBookingModal, StatusBadge } from "../../components/bookings.tsx";
import { db, PUBLIC_ORIGIN } from "../../firebase.ts";
import { useCollection, useDocument } from "../../lib/firestore.ts";
import { initials, useFmt } from "../../lib/format.ts";
import { awayOn, useLeaveRequests, worksOn } from "../../lib/leave.ts";
import { useBookings, useReceiptsSince, useServices } from "../../lib/queries.ts";
import { Button, Card, EmptyState, PageHeader, Spinner } from "../../ui/index.tsx";

const monthKey = (d: string) => d.slice(0, 7);

export function Dashboard() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, business, member, settings, perms } = useActiveBusiness();
  const today = todayIn(settings.timeZone);
  const bookings = useBookings(30);
  const services = useServices();
  const sixMonthsAgo = `${addDays(today, -183).slice(0, 7)}-01`;
  const receipts = useReceiptsSince(sixMonthsAgo);
  const page = useDocument<PageDoc>(business.slug ? doc(db, paths.page(business.slug)) : null, `page:${business.slug}`);
  const members = useCollection<MemberDoc>(query(collection(db, paths.members(bizId))), `members:${bizId}`);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);

  const stats = useMemo(() => {
    const live = bookings.data.filter((b) => b.status !== "cancelled");
    const weekEnd = addDays(today, 7);
    const pending = bookings.data.filter((b) => b.status === "pending" && b.date >= today);
    const todays = live.filter((b) => b.date === today).sort((a, b) => a.startMin - b.startMin);
    const upcoming = live.filter((b) => b.date > today && b.date <= weekEnd);
    const paid = receipts.data.filter((r) => r.status === "paid");
    const thisMonth = paid.filter((r) => monthKey(r.issueDate) === monthKey(today)).reduce((s, r) => s + r.total, 0);
    const months = Array.from({ length: 6 }, (_, i) => {
      const [y, m] = today.split("-").map(Number) as [number, number];
      const dt = new Date(Date.UTC(y, m - 1 - (5 - i), 1));
      return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
    });
    const revenue = months.map((mk) => ({ mk, total: paid.filter((r) => monthKey(r.issueDate) === mk).reduce((s, r) => s + r.total, 0) }));
    return { pending, todays, upcoming, thisMonth, revenue };
  }, [bookings.data, receipts.data, today]);

  const url = business.slug ? `${PUBLIC_ORIGIN}/${business.slug}` : "";
  const firstName = (member?.displayName ?? "").split(" ").slice(-1)[0] || business.name;
  const showMoney = canView(perms, "invoices") && business.modules.invoices;
  const maxRevenue = Math.max(1, ...stats.revenue.map((r) => r.total));
  const wd = weekdayOf(today);
  const leave = useLeaveRequests();
  const working = members.data.filter((m) => worksOn(m, today, leave.data));
  const away = awayOn(leave.data, today);

  const kpis = [
    { icon: Hourglass, label: t("dashboard.pending"), value: stats.pending.length, to: "/console/bookings" },
    { icon: CalendarDays, label: t("dashboard.today"), value: stats.todays.length, to: "/console/calendar" },
    { icon: CalendarClock, label: t("dashboard.week"), value: stats.upcoming.length, to: "/console/calendar" },
    ...(showMoney ? [{ icon: Wallet, label: t("dashboard.revenueMonth"), value: fmt.money(stats.thisMonth), to: "/console/receipts" }] : []),
  ];

  return (
    <>
      <PageHeader
        title={t("dashboard.greeting", { name: firstName })}
        subtitle={<span className="capitalize">{fmt.date(today, "weekday")}</span>}
        actions={
          canEdit(perms, "bookings") && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              {t("bookings.new")}
            </Button>
          )
        }
      />

      <div className="grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        {kpis.map((k) => (
          <Link key={k.label} to={k.to} className="card group p-5 transition-shadow hover:shadow-(--shadow-lift)">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm text-muted">{k.label}</p>
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-subtle">
                <k.icon className="size-[18px]" aria-hidden />
              </span>
            </div>
            <p className="mt-2 truncate text-[1.75rem] font-semibold tabular-nums tracking-tight">{k.value}</p>
          </Link>
        ))}
      </div>

      {bookings.loading ? (
        <Spinner />
      ) : (
        <div className="mt-[18px] grid gap-[18px] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-[18px]">
            <Card
              title={t("dashboard.todayTitle")}
              action={
                canView(perms, "bookings") && (
                  <Link to="/console/calendar" className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-fg">
                    {t("nav.calendar")} <ArrowRight className="size-4" aria-hidden />
                  </Link>
                )
              }
            >
              {stats.todays.length ? (
                <ol className="divide-y divide-line">
                  {stats.todays.map((b) => (
                    <li key={b.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                      <span className="w-[52px] shrink-0 text-sm font-semibold tabular-nums">{fmt.time(b.startMin)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {b.dog.name} · {b.service.name}
                        </span>
                        <span className="block truncate text-sm text-muted">{b.contact.name}</span>
                      </span>
                      <StatusBadge status={b.status} />
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">{t("dashboard.noToday")}</p>
              )}
            </Card>

            <section>
              <h2 className="mb-3 text-[1.05rem] font-semibold tracking-tight">{t("dashboard.pendingTitle")}</h2>
              <div className="space-y-3">
                {stats.pending.length ? stats.pending.map((b) => <BookingCard key={b.id} b={b} />) : <EmptyState>{t("dashboard.noPending")}</EmptyState>}
              </div>
            </section>
          </div>

          <div className="min-w-0 space-y-[18px]">
            {business.slug && canView(perms, "page") && (
              <Card title={t("dashboard.shareTitle")}>
                {page.data && !page.data.published ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                    <span className="text-muted">{t("dashboard.unpublished")}</span>
                    <Link to="/console/page" className="font-semibold underline-offset-2 hover:underline">
                      {t("dashboard.publishLink")} →
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">{t("dashboard.shareBody")}</p>
                    <code className="block truncate rounded-xl bg-subtle px-3 py-2.5 text-sm">{url}</code>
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
                      <a
                        href={`/${business.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-[0.85rem] font-semibold hover:bg-subtle"
                      >
                        <ExternalLink className="size-4" aria-hidden />
                        {t("common.open")}
                      </a>
                    </div>
                  </div>
                )}
              </Card>
            )}

            {members.data.length > 1 && (
              <Card title={t("dashboard.workingToday")}>
                {working.length ? (
                  <ul className="space-y-3">
                    {working.map((m) => (
                      <li key={m.id} className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-fg text-xs font-bold text-bg">{initials(m.displayName)}</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.displayName}</span>
                        <span className="text-sm tabular-nums text-muted">{m.schedule![wd]!.map((r) => `${r.start}–${r.end}`).join(", ")}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted">{t("dashboard.nobodyScheduled")}</p>
                )}
                {away.length > 0 && (
                  <p className="mt-4 border-t border-line pt-3 text-sm text-muted">
                    {t("calendar.away")}: <span className="font-medium text-fg">{away.map((r) => `${r.staffName} (${t(`leave.types.${r.type}`)})`).join(", ")}</span>
                  </p>
                )}
              </Card>
            )}

            {showMoney && (
              <Card title={t("dashboard.revenueChart")}>
                <div className="flex h-36 items-end gap-2" role="img" aria-label={t("dashboard.revenueChart")}>
                  {stats.revenue.map((r) => (
                    <div key={r.mk} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                      <div
                        className="w-full rounded-lg bg-fg"
                        style={{ height: `${Math.max(3, (r.total / maxRevenue) * 100)}%`, opacity: r.mk === monthKey(today) ? 1 : 0.18 }}
                        title={fmt.money(r.total)}
                      />
                      <span className="text-[11px] text-muted">{r.mk.slice(5)}</span>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {creating && <NewBookingModal open onClose={() => setCreating(false)} services={services.data} />}
    </>
  );
}
