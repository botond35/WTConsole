import { CalendarDays, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { canEdit, todayIn } from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { BookingCard, NewBookingModal } from "../../components/bookings.tsx";
import { useBookings, useServices } from "../../lib/queries.ts";
import { Button, EmptyState, PageHeader, Segmented, Spinner } from "../../ui/index.tsx";
import { useTerms } from "../../lib/terms.ts";

type Tab = "pending" | "upcoming" | "today" | "past" | "cancelled";

export function Bookings() {
  const terms = useTerms();
  const { t } = useTranslation();
  const { perms, settings } = useActiveBusiness();
  const bookings = useBookings(90);
  const services = useServices();
  const [tab, setTab] = useState<Tab>("upcoming");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const today = todayIn(settings.timeZone);

  const groups = useMemo(() => {
    const all = bookings.data;
    return {
      pending: all.filter((b) => b.status === "pending" && b.date >= today),
      upcoming: all.filter((b) => b.date >= today && (b.status === "pending" || b.status === "confirmed")),
      today: all.filter((b) => b.date === today && b.status !== "cancelled"),
      past: all.filter((b) => b.date < today && b.status !== "cancelled").reverse(),
      cancelled: all.filter((b) => b.status === "cancelled").reverse(),
    } satisfies Record<Tab, typeof all>;
  }, [bookings.data, today]);

  const term = q.trim().toLowerCase();
  const list = term
    ? groups[tab].filter((b) => [b.contact.name, b.contact.phone, b.contact.email, b.dog.name, b.service.name].join(" ").toLowerCase().includes(term))
    : groups[tab];

  return (
    <>
      <PageHeader
        title={terms.bookings}
        actions={
          canEdit(perms, "bookings") && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)} disabled={!services.data.some((s) => s.active)}>
              {t("bookings.new")}
            </Button>
          )
        }
      />
      <div className="mb-4 space-y-3">
        <Segmented
          label={t("bookings.title")}
          value={tab}
          onChange={setTab}
          options={(["pending", "upcoming", "today", "past", "cancelled"] as const).map((k) => ({
            value: k,
            label: t(`bookings.tabs.${k}`),
            count: k === "pending" ? groups.pending.length : undefined,
          }))}
        />
        <label className="relative block">
          <span className="sr-only">{t("common.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-9" placeholder={t("clients.searchPlaceholder")} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {bookings.loading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState icon={<CalendarDays className="size-8" aria-hidden />}>{t("bookings.empty")}</EmptyState>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((b) => (
            <BookingCard key={b.id} b={b} />
          ))}
        </div>
      )}

      {creating && <NewBookingModal open onClose={() => setCreating(false)} services={services.data} />}
    </>
  );
}
