/**
 * Owner's view of a health book (gazdi nézet): /vax/<token>. Read-only copy
 * from vaccinationShares/{token}: the dog, the document, reminders (with
 * calendar export), vaccinations, treatments, PDF via print. Owner details
 * appear only if the business chose to include them. A revoked or unknown
 * link answers permission-denied, which reads as "not found".
 */
import { doc } from "firebase/firestore";
import { Mail, MapPin, Phone, Printer, Syringe } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { dogVaxSummary, dueItems, paths, todayIn, type VaccinationShareDoc } from "@wt/shared";
import {
  BookFacts,
  BookSection,
  CalendarAllButton,
  CertBadge,
  Disclaimer,
  DogFacts,
  DueList,
  TreatmentTable,
  VaccinationTable,
  VaxStatusBadge,
} from "../../components/VaxBook.tsx";
import { db } from "../../firebase.ts";
import { Prefs } from "../../layout/Prefs.tsx";
import { useDocument } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { Button, Spinner } from "../../ui/index.tsx";
import { NotFound } from "../NotFound.tsx";

/** Health data: keep these pages out of search engines. */
export function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

export function VaxShare() {
  const { token = "" } = useParams();
  const { t } = useTranslation();
  const fmt = useFmt();
  const share = useDocument<VaccinationShareDoc>(doc(db, paths.vaccinationShare(token)), `vax-share:${token}`);
  useNoIndex();

  useEffect(() => {
    if (share.data) document.title = `${t("vax.book")} – ${share.data.dog.name}`;
    return () => {
      document.title = "WalkTogether";
    };
  }, [share.data, t]);

  if (share.loading) return <Spinner />;
  const expired = !!share.data?.expiresAt && share.data.expiresAt.toMillis() <= Date.now();
  if (!share.data || share.data.revoked || expired) return <NotFound title={t("vax.publicNotFound")} hint={t("vax.publicRevoked")} />;

  const s = share.data;
  const today = todayIn();
  const vaccinations = s.vaccinations ?? [];
  const treatments = s.treatments ?? [];
  const items = dueItems(vaccinations, treatments, today);
  const summary = dogVaxSummary(vaccinations, treatments, today);

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/90 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Syringe className="size-4" aria-hidden /> {t("vax.book")}
            <span className="font-normal text-muted">· {t("vax.ownerView")}</span>
          </span>
          <div className="flex items-center gap-2">
            <Prefs compact />
            <Button size="sm" variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
              {t("vax.pdf")}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-10 px-4 py-8 sm:px-8">
        <div>
          <p className="text-sm text-muted">
            {t("vax.publicIssued", { name: s.businessName })}
            {s.updatedAt && <> · {t("vax.publicUpdated", { date: fmt.dateTime(s.updatedAt.toDate()) })}</>}
          </p>
          <h1 className="mt-1 text-[2rem] font-semibold leading-tight tracking-[-0.03em]">{s.dog.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            <VaxStatusBadge status={summary.status} />
            {s.book && <CertBadge status={s.book.status} />}
            {s.dog.microchip && <span className="font-mono">{s.dog.microchip}</span>}
          </div>
        </div>

        <Disclaimer />

        <BookSection title={t("vax.sections.due")} action={<CalendarAllButton items={items} dogName={s.dog.name} />}>
          <DueList items={items} today={today} dogName={s.dog.name} />
          {items.length > 0 && <p className="mt-2 text-xs text-muted print:hidden">{t("vax.due.calendarHint")}</p>}
        </BookSection>

        <div className="grid gap-10 lg:grid-cols-3">
          <BookSection className="lg:col-span-2" title={t("vax.sections.dog")}>
            <DogFacts dog={s.dog} />
          </BookSection>
          <div className="space-y-10">
            {s.book && (
              <BookSection title={t("vax.sections.document")}>
                <BookFacts book={s.book} />
              </BookSection>
            )}
            {s.owner && (
              <BookSection title={t("vax.sections.owner")}>
                <div className="space-y-1.5 text-sm">
                  <p className="font-semibold">{s.owner.name}</p>
                  {s.owner.phone && (
                    <p className="flex items-center gap-2 text-muted">
                      <Phone className="size-4" aria-hidden /> {s.owner.phone}
                    </p>
                  )}
                  {s.owner.email && (
                    <p className="flex items-center gap-2 break-all text-muted">
                      <Mail className="size-4 shrink-0" aria-hidden /> {s.owner.email}
                    </p>
                  )}
                  {s.owner.address && (
                    <p className="flex items-start gap-2 text-muted">
                      <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden /> {s.owner.address}
                    </p>
                  )}
                </div>
              </BookSection>
            )}
          </div>
        </div>

        <BookSection title={t("vax.sections.vaccinations")}>
          <VaccinationTable rows={vaccinations} today={today} />
        </BookSection>

        <BookSection title={t("vax.sections.treatments")}>
          <TreatmentTable rows={treatments} today={today} />
        </BookSection>

        <p className="hidden text-xs print:block">{t("vax.printedAt", { date: fmt.date(today) })}</p>
      </main>
    </div>
  );
}
