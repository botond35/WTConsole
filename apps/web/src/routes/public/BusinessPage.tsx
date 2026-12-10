import { signInAnonymously } from "firebase/auth";
import { collection, doc, orderBy, query, where } from "firebase/firestore";
import { CalendarCheck, Check, Clock, Mail, MapPin, Phone, PawPrint } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { createBooking, SlotTakenError } from "@wt/data";
import { paths, publicBookingInputSchema, type BookingSettingsDoc, type PageBlock, type PageDoc, type ServiceDoc } from "@wt/shared";
import { firstOpenDate, SlotPicker, type SlotValue } from "../../components/SlotPicker.tsx";
import { auth, db } from "../../firebase.ts";
import { currentLanguage } from "../../i18n/index.ts";
import { Prefs } from "../../layout/Prefs.tsx";
import { useCollection, useDocument, type WithId } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { Button, cx, ErrorNote, Spinner, TextAreaField, TextField } from "../../ui/index.tsx";
import { NotFound } from "../NotFound.tsx";
import { AdoptionBlock } from "./Adoption.tsx";

type Service = WithId<ServiceDoc>;

export function BusinessPage() {
  const { slug = "" } = useParams();
  const { t } = useTranslation();
  const page = useDocument<PageDoc>(doc(db, paths.page(slug)), `public-page:${slug}`);
  const bizId = page.data?.bizId ?? null;
  const settings = useDocument<BookingSettingsDoc>(bizId ? doc(db, paths.bookingSettings(bizId)) : null, `public-settings:${bizId}`);
  const services = useCollection<ServiceDoc>(
    bizId ? query(collection(db, paths.services(bizId)), where("active", "==", true), where("publicVisible", "==", true), orderBy("sort")) : null,
    `public-services:${bizId}`,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const bookingRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!page.data) return;
    document.title = page.data.seo.title || page.data.businessName;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "description";
      document.head.appendChild(meta);
    }
    if (page.data.seo.description) meta.content = page.data.seo.description;
    return () => {
      document.title = "WalkTogether";
    };
  }, [page.data]);

  if (page.loading) return <Spinner />;
  // permission-denied = unpublished page of someone else → same as missing
  if (!page.data) return <NotFound title={t("public.notFound")} hint={t("public.notFoundHint")} />;

  const p = page.data;
  const hero = p.blocks.find((b): b is Extract<PageBlock, { type: "hero" }> => b.type === "hero");
  const ctaLabel = hero?.ctaLabel || t("public.book");
  const hasBooking = p.blocks.some((b) => b.type === "booking");

  const book = (serviceId?: string) => {
    if (serviceId) setChosen(serviceId);
    bookingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    // Same design for every business type (main.html palette); no per-page colours or fonts.
    <div className="public min-h-dvh">
      {!p.published && (
        <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t("public.draftBanner")}</div>
      )}
      <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <span className="flex min-w-0 items-center gap-2 font-semibold">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-leaf text-white dark:text-cream">
              <PawPrint className="size-5" aria-hidden />
            </span>
            <span className="truncate text-[1.05rem] font-extrabold tracking-[-0.04em]">{p.businessName}</span>
          </span>
          {hasBooking && (
            <Button size="sm" onClick={() => book()}>
              {ctaLabel}
            </Button>
          )}
        </div>
      </header>

      <main>
        {p.blocks.map((b) => (
          <Block
            key={b.type}
            block={b}
            page={p}
            services={services.data}
            settings={settings.data}
            bizId={bizId!}
            chosen={chosen}
            setChosen={setChosen}
            onBook={book}
            bookingRef={bookingRef}
          />
        ))}
      </main>

      <footer className="border-t border-line px-4 py-8 text-center text-xs text-muted">
        <div className="mb-4 flex justify-center">
          <Prefs compact />
        </div>
        <a href="/" className="hover:underline">
          {t("public.poweredBy")}
        </a>
      </footer>
    </div>
  );
}

function Section({ title, children, id, sectionRef }: { title?: string; children: React.ReactNode; id?: string; sectionRef?: React.Ref<HTMLElement> }) {
  return (
    <section id={id} ref={sectionRef} className="mx-auto max-w-5xl scroll-mt-20 px-4 py-10 sm:py-14">
      {title && <h2 className="mb-7 text-[clamp(1.8rem,3.5vw,2.6rem)] font-bold leading-[1.08] tracking-[-0.05em]">{title}</h2>}
      {children}
    </section>
  );
}

function Block(props: {
  block: PageBlock;
  page: PageDoc;
  services: Service[];
  settings: WithId<BookingSettingsDoc> | null;
  bizId: string;
  chosen: string | null;
  setChosen: (id: string | null) => void;
  onBook: (serviceId?: string) => void;
  bookingRef: React.RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const fmt = useFmt(props.settings?.currency ?? "HUF");
  const { block: b, page } = props;

  switch (b.type) {
    case "hero":
      return (
        <section className="relative overflow-hidden">
          {b.imageUrl && <img src={b.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />}
          <div className={cx("relative", b.imageUrl ? "bg-black/45 text-white" : "bg-sage")}>
            <div className="mx-auto max-w-5xl px-4 py-20 sm:py-28">
              <p className={cx("eyebrow mb-4", b.imageUrl && "text-lime")}>{t(`types.${page.businessType}`)}</p>
              <h1 className="max-w-2xl text-[clamp(2.4rem,6vw,4.4rem)] font-bold leading-[1.02] tracking-[-0.06em]">{b.title}</h1>
              {b.subtitle && <p className={cx("mt-5 max-w-xl text-lg", b.imageUrl ? "text-white/90" : "text-muted")}>{b.subtitle}</p>}
              {page.blocks.some((x) => x.type === "booking") && (
                <Button className="mt-8 min-h-12 px-6 text-base" onClick={() => props.onBook()} icon={<CalendarCheck className="size-5" aria-hidden />}>
                  {b.ctaLabel || t("public.book")}
                </Button>
              )}
            </div>
          </div>
        </section>
      );

    case "about":
      return b.body ? (
        <Section title={b.title}>
          <p className="max-w-3xl whitespace-pre-line text-base leading-relaxed text-fg">{b.body}</p>
        </Section>
      ) : null;

    case "services":
      return props.services.length ? (
        <Section title={b.title}>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {props.services.map((s) => (
              <li key={s.id} className="card flex flex-col p-5">
                <h3 className="font-semibold">{s.name}</h3>
                {s.description && <p className="mt-1 text-sm text-muted">{s.description}</p>}
                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <span>
                    <span className="block font-semibold">{s.priceAmount ? fmt.money(s.priceAmount) : t("public.priceOnRequest")}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <Clock className="size-3.5" aria-hidden />
                      {t("common.minutes", { count: s.durationMin })}
                    </span>
                  </span>
                  {page.blocks.some((x) => x.type === "booking") && (
                    <Button size="sm" variant="secondary" onClick={() => props.onBook(s.id)}>
                      {t("public.book")}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null;

    case "booking":
      return (
        <Section title={b.title} id="booking" sectionRef={props.bookingRef}>
          {props.settings ? (
            <BookingWidget
              bizId={props.bizId}
              settings={props.settings}
              services={props.services}
              chosen={props.chosen}
              setChosen={props.setChosen}
              businessName={page.businessName}
            />
          ) : (
            <Spinner />
          )}
        </Section>
      );

    case "gallery":
      return b.images.length ? (
        <Section title={b.title}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {b.images.map((src) => (
              <img key={src} src={src} alt="" loading="lazy" className="aspect-square w-full rounded-2xl object-cover" />
            ))}
          </div>
        </Section>
      ) : null;

    case "team":
      return b.people.length ? (
        <Section title={b.title}>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {b.people.map((m) => (
              <li key={m.name} className="text-center">
                {m.photoUrl ? (
                  <img src={m.photoUrl} alt="" className="mx-auto size-24 rounded-full object-cover" />
                ) : (
                  <div className="mx-auto size-24 rounded-full bg-line" />
                )}
                <p className="mt-2 font-medium">{m.name}</p>
                <p className="text-sm text-muted">{m.role}</p>
              </li>
            ))}
          </ul>
        </Section>
      ) : null;

    case "contact": {
      const c = page.contact;
      if (!c.phone && !c.email && !c.address) return null;
      return (
        <Section title={b.title}>
          <div className="card grid gap-3 p-5 text-sm sm:grid-cols-3">
            {c.phone && (
              <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="flex items-center gap-2 hover:underline">
                <Phone className="size-4 text-(--accent)" aria-hidden />
                {c.phone}
              </a>
            )}
            {c.email && (
              <a href={`mailto:${c.email}`} className="flex items-center gap-2 hover:underline">
                <Mail className="size-4 text-(--accent)" aria-hidden />
                {c.email}
              </a>
            )}
            {c.address && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 hover:underline"
              >
                <MapPin className="size-4 text-(--accent)" aria-hidden />
                {c.address}
              </a>
            )}
          </div>
        </Section>
      );
    }

    case "adoption":
      return <AdoptionBlock bizId={props.bizId} title={b.title} businessName={page.businessName} />;
  }
}

function BookingWidget({
  bizId,
  settings,
  services,
  chosen,
  setChosen,
  businessName,
}: {
  bizId: string;
  settings: WithId<BookingSettingsDoc>;
  services: Service[];
  chosen: string | null;
  setChosen: (id: string | null) => void;
  businessName: string;
}) {
  const { t } = useTranslation();
  const fmt = useFmt(settings.currency, settings.timeZone);
  const [slot, setSlot] = useState<SlotValue>(() => ({ date: firstOpenDate(settings.openingHours, settings.timeZone), startMin: null }));
  const [form, setForm] = useState({ name: "", phone: "", email: "", dogName: "", breed: "", notes: "", consent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [done, setDone] = useState<{ service: string; date: string; time: string } | null>(null);
  const service = services.find((s) => s.id === chosen) ?? null;

  if (!settings.acceptingBookings) return <p className="card p-5 text-sm text-muted">{t("public.closed")}</p>;

  if (done) {
    return (
      <div className="card p-6 text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-(--accent) text-(--accent-fg)">
          <Check className="size-6" aria-hidden />
        </div>
        <h3 className="mt-4 text-lg font-semibold">{t("public.successTitle")}</h3>
        <p className="mt-2 text-sm text-muted">
          {t("public.successBody", { business: businessName, service: done.service, date: done.date, time: done.time })}
        </p>
        <Button
          variant="secondary"
          className="mt-6"
          onClick={() => {
            setDone(null);
            setSlot({ ...slot, startMin: null });
            setRefresh((r) => r + 1);
          }}
        >
          {t("public.another")}
        </Button>
      </div>
    );
  }

  async function submit() {
    if (!service || slot.startMin == null) return;
    const input = {
      serviceId: service.id,
      date: slot.date,
      startMin: slot.startMin,
      contact: { name: form.name, phone: form.phone, email: form.email.trim() },
      dog: { name: form.dogName, breed: form.breed },
      notes: form.notes,
      consent: form.consent,
    };
    const r = publicBookingInputSchema.safeParse(input);
    if (!r.success) {
      const e: Record<string, string> = {};
      for (const i of r.error.issues) {
        const k = i.path.join(".");
        e[k] = i.message === "invalid_phone" ? t("errors.invalid_phone") : k === "contact.email" ? t("errors.invalid_email") : t("errors.required");
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setError(null);
    setBusy(true);
    try {
      // Visitors book without an account: an anonymous session satisfies the rules.
      const visitorUid = auth.currentUser?.uid ?? (await signInAnonymously(auth)).user.uid;
      await createBooking(db, {
        bizId,
        service,
        settings,
        staffUid: settings.defaultStaffUid,
        date: r.data.date,
        startMin: r.data.startMin,
        contact: r.data.contact,
        dog: r.data.dog,
        notes: r.data.notes,
        locale: currentLanguage(),
        createdBy: visitorUid,
        source: "public",
      });
      setDone({ service: service.name, date: fmt.date(r.data.date, "long"), time: fmt.time(r.data.startMin) });
    } catch (e) {
      if (e instanceof SlotTakenError) {
        setError(t("bookings.slotTaken"));
        setSlot({ ...slot, startMin: null });
        setRefresh((x) => x + 1);
      } else {
        console.error(e);
        setError(t("common.error"));
      }
    } finally {
      setBusy(false);
    }
  }

  const f = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
      <div className="card min-w-0 p-5">
        <p className="mb-3 text-sm font-medium">{t("public.chooseService")}</p>
        <ul className="space-y-2" role="radiogroup" aria-label={t("public.chooseService")}>
          {services.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                role="radio"
                aria-checked={chosen === s.id}
                onClick={() => {
                  setChosen(s.id);
                  setSlot({ ...slot, startMin: null });
                }}
                className={cx(
                  "flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm transition",
                  chosen === s.id ? "border-(--accent) ring-1 ring-(--accent)" : "border-line hover:border-fg/40",
                )}
              >
                <span>
                  <span className="block font-medium">{s.name}</span>
                  <span className="text-xs text-muted">{t("common.minutes", { count: s.durationMin })}</span>
                </span>
                <span className="font-semibold">{s.priceAmount ? fmt.money(s.priceAmount) : t("public.priceOnRequest")}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="card min-w-0 space-y-5 p-5">
        {!service ? (
          <p className="py-10 text-center text-sm text-muted">{t("public.chooseService")}</p>
        ) : (
          <>
            <SlotPicker
              bizId={bizId}
              settings={settings}
              durationMin={service.durationMin}
              bufferMin={service.bufferMin}
              staffUid={settings.defaultStaffUid}
              value={slot}
              onChange={setSlot}
              refreshKey={refresh}
            />
            {slot.startMin != null && (
              <div className="space-y-3 border-t border-line pt-5">
                <p className="text-sm font-medium">{t("public.yourDetails")}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label={t("public.yourName")} autoComplete="name" value={form.name} onChange={f("name")} error={errors["contact.name"]} />
                  <TextField label={t("public.phone")} type="tel" autoComplete="tel" value={form.phone} onChange={f("phone")} error={errors["contact.phone"]} />
                  <TextField
                    label={t("public.email")}
                    type="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={f("email")}
                    error={errors["contact.email"]}
                    optional
                    className="sm:col-span-2"
                  />
                  <TextField label={t("public.dogName")} value={form.dogName} onChange={f("dogName")} error={errors["dog.name"]} />
                  <TextField label={t("public.breed")} value={form.breed} onChange={f("breed")} optional />
                </div>
                <TextAreaField label={t("public.notes")} rows={2} value={form.notes} onChange={f("notes")} optional />
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 accent-(--accent)"
                    checked={form.consent}
                    onChange={(e) => setForm({ ...form, consent: e.target.checked })}
                  />
                  <span className={errors.consent ? "text-red-600" : ""}>{t("public.consent")}</span>
                </label>
                {error && <ErrorNote>{error}</ErrorNote>}
                <Button className="min-h-12 w-full text-base" onClick={submit} loading={busy}>
                  {busy ? t("public.submitting") : t("public.submit")}
                </Button>
                <p className="text-center text-xs text-muted">
                  {service.name} · {fmt.date(slot.date, "long")} {fmt.time(slot.startMin)}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
