import { signInAnonymously } from "firebase/auth";
import { collection, query } from "firebase/firestore";
import { Check, CircleCheck, CircleHelp, CircleX, HeartHandshake } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { submitApplication } from "@wt/data";
import { adoptionApplicationInputSchema, GOOD_WITH, HOME_TYPES, paths, type AdoptionListingDoc, type Tristate } from "@wt/shared";
import { auth, db } from "../../firebase.ts";
import { currentLanguage } from "../../i18n/index.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { ageInYears, useFmt } from "../../lib/format.ts";
import { Badge, Button, cx, ErrorNote, Modal, SelectField, Spinner, TextAreaField, TextField } from "../../ui/index.tsx";

/**
 * The public page's adoption block: dogs the shelter listed, a detail view
 * with photos, and the application form (an anonymous session is enough).
 */

type Listing = WithId<AdoptionListingDoc>;

export function AdoptionBlock({ bizId, title, businessName }: { bizId: string; title: string; businessName: string }) {
  const { t } = useTranslation();
  const listings = useCollection<AdoptionListingDoc>(query(collection(db, paths.adoptions(bizId))), `public-adoptions:${bizId}`);
  const [open, setOpen] = useState<Listing | null>(null);
  // Longest waiting first: they need a home the most.
  const dogs = [...listings.data].sort((a, b) => a.intakeDate.localeCompare(b.intakeDate));

  return (
    <section id="adoption" className="mx-auto max-w-5xl scroll-mt-20 px-4 py-10 sm:py-14">
      <h2 className="mb-7 text-[clamp(1.8rem,3.5vw,2.6rem)] font-bold leading-[1.08] tracking-[-0.05em]">{title}</h2>
      {listings.loading ? (
        <Spinner />
      ) : dogs.length === 0 ? (
        <p className="card p-5 text-sm text-muted">{t("adopt.none")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
          {dogs.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => setOpen(d)} className="card group block w-full overflow-hidden text-left">
                <div className="relative aspect-[4/3] bg-subtle">
                  {d.photos[0] ? (
                    <img src={d.photos[0]} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-[1.02]" />
                  ) : (
                    <div className="grid size-full place-items-center text-muted">
                      <HeartHandshake className="size-10" aria-hidden />
                    </div>
                  )}
                  {d.status === "reserved" && (
                    <span className="absolute left-2 top-2 rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-semibold text-white">{t("adopt.reserved")}</span>
                  )}
                </div>
                <div className="p-3">
                  <p className="font-semibold">{d.name}</p>
                  <p className="text-sm text-muted"><Summary d={d} /></p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <DogDetail d={open} bizId={bizId} businessName={businessName} onClose={() => setOpen(null)} />}
    </section>
  );
}

function Summary({ d }: { d: AdoptionListingDoc }) {
  const { t } = useTranslation();
  const y = ageInYears(d.birthDate);
  const age = y == null ? "" : y === 0 ? t("shelter.puppy") : t("shelter.years", { count: y });
  return <>{[t(`adopt.sex.${d.sex}`), age, d.size ? t(`shelter.sizes.${d.size}`) : ""].filter(Boolean).join(" · ")}</>;
}

function TriIcon({ v }: { v: Tristate }) {
  const C = v === "yes" ? CircleCheck : v === "no" ? CircleX : CircleHelp;
  return <C className={cx("size-4", v === "yes" ? "text-emerald-600" : v === "no" ? "text-red-600" : "text-muted")} aria-hidden />;
}

function DogDetail({ d, bizId, businessName, onClose }: { d: Listing; bizId: string; businessName: string; onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFmt(d.currency);
  const [photo, setPhoto] = useState(0);
  const [applying, setApplying] = useState(false);

  if (applying) return <ApplyModal d={d} bizId={bizId} businessName={businessName} onClose={onClose} />;

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={d.name}
      footer={
        d.status === "available" ? (
          <Button className="w-full sm:w-auto" icon={<HeartHandshake className="size-4" aria-hidden />} onClick={() => setApplying(true)}>
            {t("adopt.apply")}
          </Button>
        ) : (
          <p className="text-sm text-muted">{t("adopt.reservedHint")}</p>
        )
      }
    >
      {d.photos.length > 0 && (
        <div className="space-y-2">
          <img src={d.photos[photo]} alt={t("adopt.photoOf", { name: d.name })} className="aspect-[4/3] w-full rounded-2xl object-cover" />
          {d.photos.length > 1 && (
            <div className="flex gap-2 overflow-x-auto">
              {d.photos.map((p, i) => (
                <button key={p} type="button" onClick={() => setPhoto(i)} aria-label={t("adopt.photoN", { n: i + 1 })} aria-current={i === photo}>
                  <img src={p} alt="" className={cx("size-16 rounded-lg object-cover", i === photo ? "ring-2 ring-(--accent)" : "opacity-70")} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <p className="text-sm text-muted">
        <Summary d={d} />
        {d.breed ? ` · ${d.breed}` : ""}
        {d.color ? ` · ${d.color}` : ""}
      </p>
      {d.description && <p className="whitespace-pre-line">{d.description}</p>}
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        {GOOD_WITH.map((k) => (
          <li key={k} className="flex items-center gap-2">
            <TriIcon v={d.goodWith[k]} /> {t(`adopt.goodWith.${k}`)}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {d.rabies === "ok" || d.rabies === "due_soon" ? <Badge tone="green">{t("adopt.rabiesOk")}</Badge> : null}
        {d.chipped && <Badge tone="green">{t("adopt.chipped")}</Badge>}
        {d.neutered && <Badge tone="green">{t("adopt.neutered")}</Badge>}
      </div>
      {d.adoptionFee > 0 && <p className="text-sm">{t("adopt.fee", { fee: fmt.money(d.adoptionFee) })}</p>}
    </Modal>
  );
}

const blank = { name: "", email: "", phone: "", city: "", home: "house_garden" as (typeof HOME_TYPES)[number], otherPets: "", household: "", experience: "", message: "", consent: false };

function ApplyModal({ d, bizId, businessName, onClose }: { d: Listing; bizId: string; businessName: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  const set = (p: Partial<typeof blank>) => setF((prev) => ({ ...prev, ...p }));
  const text = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ [k]: e.target.value });

  async function submit() {
    const r = adoptionApplicationInputSchema.safeParse({ ...f, dogId: d.id, email: f.email.trim() });
    if (!r.success) {
      const e: Record<string, string> = {};
      for (const i of r.error.issues) {
        const k = String(i.path[0]);
        e[k] ??= i.message === "invalid_phone" ? t("errors.invalid_phone") : k === "email" ? t("errors.invalid_email") : t("errors.required");
      }
      setErrors(e);
      return;
    }
    setErrors({});
    setBusy(true);
    setFailed(false);
    try {
      const visitorUid = auth.currentUser?.uid ?? (await signInAnonymously(auth)).user.uid;
      await submitApplication(db, bizId, visitorUid, r.data, d.name, currentLanguage() === "hu" ? "hu" : "en");
      setDone(true);
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <Modal open onClose={onClose} title={t("adopt.thanksTitle")} footer={<Button onClick={onClose}>{t("common.close")}</Button>}>
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-(--accent) text-(--accent-fg)">
          <Check className="size-6" aria-hidden />
        </div>
        <p className="text-center text-sm">{t("adopt.thanksBody", { dog: d.name, business: businessName })}</p>
      </Modal>
    );

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={t("adopt.applyTitle", { name: d.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={busy} onClick={submit}>
            {t("adopt.send")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">{t("adopt.applyIntro", { business: businessName })}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("public.yourName")} autoComplete="name" value={f.name} onChange={text("name")} error={errors.name} />
        <TextField label={t("adopt.city")} autoComplete="address-level2" value={f.city} onChange={text("city")} error={errors.city} />
        <TextField label={t("public.email")} type="email" autoComplete="email" value={f.email} onChange={text("email")} error={errors.email} />
        <TextField label={t("public.phone")} type="tel" autoComplete="tel" value={f.phone} onChange={text("phone")} error={errors.phone} />
      </div>
      <SelectField
        label={t("adopt.home")}
        value={f.home}
        onChange={(e) => set({ home: e.target.value as typeof f.home })}
        options={HOME_TYPES.map((h) => ({ value: h, label: t(`shelter.homeTypes.${h}`) }))}
      />
      <TextField label={t("adopt.household")} placeholder={t("adopt.householdHint")} value={f.household} onChange={text("household")} optional />
      <TextField label={t("adopt.otherPets")} placeholder={t("adopt.otherPetsHint")} value={f.otherPets} onChange={text("otherPets")} optional />
      <TextAreaField label={t("adopt.experience")} rows={2} value={f.experience} onChange={text("experience")} optional />
      <TextAreaField label={t("adopt.message")} rows={3} value={f.message} onChange={text("message")} placeholder={t("adopt.messageHint", { name: d.name })} optional />
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 accent-(--accent)" checked={f.consent} onChange={(e) => set({ consent: e.target.checked })} />
        <span className={errors.consent ? "text-red-600" : ""}>{t("adopt.consent", { business: businessName })}</span>
      </label>
      {failed && <ErrorNote>{t("common.error")}</ErrorNote>}
    </Modal>
  );
}
