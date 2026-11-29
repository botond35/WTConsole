import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router";
import { checkSlug, createBusiness, type OnboardingService, type SlugAvailability } from "@wt/data";
import {
  BUSINESS_TYPE_CONFIG,
  BUSINESS_TYPES,
  businessInputSchema,
  DEFAULT_OPENING_HOURS,
  maxDurationFor,
  normalizeSlug,
  suggestSlugs,
  type BusinessType,
  type OpeningHours,
} from "@wt/shared";
import { useAuth } from "../../auth/AuthProvider.tsx";
import { useBusiness } from "../../auth/BusinessProvider.tsx";
import { OpeningHoursEditor, openingHoursValid } from "../../components/OpeningHoursEditor.tsx";
import { db, PUBLIC_ORIGIN } from "../../firebase.ts";
import { currentLanguage } from "../../i18n/index.ts";
import { Button, cx, ErrorNote, Spinner, TextField, Toggle } from "../../ui/index.tsx";
import { TypeIcon } from "../../components/TypeIcon.tsx";
import { Brand } from "../../layout/AuthShell.tsx";

const TOTAL = 5;

/** Like normalizeSlug, but keeps a trailing hyphen so the user can type "my-dog". */
function typingSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, 30);
}

export function Onboarding() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const biz = useBusiness();
  const lang = currentLanguage();

  const [step, setStep] = useState(1);
  const [type, setType] = useState<BusinessType | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(user?.email ?? "");
  const [city, setCity] = useState("");
  const [zip, setZip] = useState("");
  const [street, setStreet] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugState, setSlugState] = useState<SlugAvailability | "checking" | null>(null);
  const [services, setServices] = useState<OnboardingService[]>([]);
  const [hours, setHours] = useState<OpeningHours>(DEFAULT_OPENING_HOURS);
  const [publish, setPublish] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const step30Max = maxDurationFor(30);

  // Starter services for the chosen type, in the user's language.
  function chooseType(next: BusinessType) {
    setType(next);
    setServices(
      BUSINESS_TYPE_CONFIG[next].starterServices.map((s) => ({
        name: s.name[lang],
        category: s.category,
        priceAmount: s.priceAmount,
        durationMin: Math.min(s.durationMin, step30Max),
      })),
    );
  }

  // Suggest a slug from the name until the user edits it.
  useEffect(() => {
    if (!slugTouched) setSlug(normalizeSlug(name));
  }, [name, slugTouched]);

  // Debounced availability check.
  useEffect(() => {
    if (!slug) {
      setSlugState(null);
      return;
    }
    setSlugState("checking");
    const id = setTimeout(async () => {
      try {
        setSlugState(await checkSlug(db, slug));
      } catch {
        setSlugState(null);
      }
    }, 350);
    return () => clearTimeout(id);
  }, [slug]);

  const suggestions = useMemo(() => suggestSlugs(name, city).filter((s) => s !== slug).slice(0, 4), [name, city, slug]);

  if (biz.loading) return <Spinner />;
  if (biz.bizId) return <Navigate to="/console" replace />;

  function validateDetails(): boolean {
    const r = businessInputSchema.safeParse({
      name,
      type,
      contactEmail: email.trim(),
      contactPhone: phone.trim(),
      address: { street, city, zip, country: "HU" },
    });
    if (r.success) {
      setErrors({});
      return true;
    }
    const e: Record<string, string> = {};
    for (const issue of r.error.issues) {
      const k = issue.path.join(".");
      e[k] = issue.message === "invalid_phone" ? t("errors.invalid_phone") : k === "contactEmail" ? t("errors.invalid_email") : t("errors.required");
    }
    setErrors(e);
    return false;
  }

  function canContinue(): boolean {
    if (step === 1) return !!type;
    if (step === 3) return typeof slugState === "object" && slugState?.ok === true;
    if (step === 4) return services.length > 0 && services.every((s) => s.name.trim() && s.durationMin >= 5 && s.priceAmount >= 0);
    if (step === 5) return openingHoursValid(hours);
    return true;
  }

  function next() {
    if (step === 2 && !validateDetails()) return;
    if (step < TOTAL) setStep(step + 1);
  }

  async function create() {
    if (!user || !type) return;
    setBusy(true);
    setSubmitError(null);
    try {
      await createBusiness(
        db,
        { uid: user.uid, displayName: user.displayName ?? name, email: user.email ?? "" },
        {
          name: name.trim(),
          type,
          contactEmail: email.trim(),
          contactPhone: phone.trim(),
          address: { street: street.trim(), city: city.trim(), zip: zip.trim(), country: "HU" },
          slug,
          publish,
          locale: lang,
          services: services.map((s) => ({ ...s, name: s.name.trim() })),
          openingHours: hours,
          slotStepMin: 30,
        },
      );
      navigate("/console", { replace: true });
    } catch (e) {
      console.error(e);
      // The only realistic failure is someone taking the slug a moment earlier.
      const again = await checkSlug(db, slug).catch(() => null);
      if (again && !again.ok) {
        setSlugState(again);
        setStep(3);
        setSubmitError(t("onboarding.slugTaken"));
      } else setSubmitError(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  const slugMessage =
    slugState === "checking"
      ? { tone: "text-muted", text: t("onboarding.slugChecking") }
      : slugState?.ok
        ? { tone: "text-emerald-600 dark:text-emerald-400", text: t("onboarding.slugFree") }
        : slugState && !slugState.ok
          ? {
              tone: "text-red-600 dark:text-red-400",
              text:
                slugState.reason === "taken"
                  ? t("onboarding.slugTaken")
                  : slugState.reason === "reserved"
                    ? t("onboarding.slugReserved")
                    : t("onboarding.slugInvalid"),
            }
          : null;

  const host = PUBLIC_ORIGIN.replace(/^https?:\/\//, "");

  return (
    <div className="public min-h-dvh">
      <div className="mx-auto max-w-2xl px-4 pb-32 pt-8 sm:px-6">
        <div className="mb-8">
          <Brand />
        </div>
        <p className="text-sm font-medium text-muted">{t("onboarding.step", { n: step, total: TOTAL })}</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full rounded-full bg-(--accent) transition-all" style={{ width: `${(step / TOTAL) * 100}%` }} />
        </div>

        {step === 1 && (
          <section className="mt-8">
            <h1 className="text-2xl font-semibold">{t("onboarding.typeTitle")}</h1>
            <p className="mt-1 text-sm text-muted">{t("onboarding.typeHint")}</p>
            <div role="radiogroup" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {BUSINESS_TYPES.map((bt) => {
                const selected = type === bt;
                return (
                  <button
                    key={bt}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => chooseType(bt)}
                    className={cx(
                      "card relative flex flex-col items-start gap-3 p-4 text-left transition",
                      selected ? "ring-2 ring-(--accent)" : "hover:border-line",
                    )}
                  >
                    <span className="grid size-10 place-items-center rounded-xl bg-moss text-leaf">
                      <TypeIcon type={bt} className="size-5" />
                    </span>
                    <span className="text-sm font-medium">{t(`types.${bt}`)}</span>
                    {selected && <Check className="absolute right-3 top-3 size-5 text-(--accent)" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="mt-8 space-y-4">
            <h1 className="text-2xl font-semibold">{t("onboarding.detailsTitle")}</h1>
            <TextField label={t("onboarding.businessName")} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} autoFocus />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t("onboarding.phone")}
                type="tel"
                autoComplete="tel"
                placeholder="+36 30 123 4567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                error={errors.contactPhone}
              />
              <TextField label={t("onboarding.email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.contactEmail} />
            </div>
            <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
              <TextField label={t("onboarding.zip")} inputMode="numeric" value={zip} onChange={(e) => setZip(e.target.value)} optional />
              <TextField label={t("onboarding.city")} value={city} onChange={(e) => setCity(e.target.value)} optional />
            </div>
            <TextField label={t("onboarding.street")} value={street} onChange={(e) => setStreet(e.target.value)} optional />
          </section>
        )}

        {step === 3 && (
          <section className="mt-8 space-y-4">
            <h1 className="text-2xl font-semibold">{t("onboarding.slugTitle")}</h1>
            <p className="text-sm text-muted">{t("onboarding.slugHint")}</p>
            <div className="flex items-stretch overflow-hidden rounded-xl border border-line bg-surface">
              <span className="flex items-center bg-subtle px-3 text-sm text-muted">{host}/</span>
              <input
                aria-label={t("onboarding.slugTitle")}
                className="min-h-12 flex-1 bg-transparent px-3 text-base outline-none"
                value={slug}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(typingSlug(e.target.value));
                }}
              />
              {slugState === "checking" && <Loader2 className="my-auto mr-3 size-4 animate-spin text-muted" aria-hidden />}
            </div>
            {slugMessage && (
              <p className={cx("text-sm", slugMessage.tone)} aria-live="polite">
                {slugMessage.text}
              </p>
            )}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">{t("onboarding.suggestions")}</span>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setSlugTouched(true);
                      setSlug(s);
                    }}
                    className="rounded-full bg-subtle px-3 py-1 hover:bg-line"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {submitError && <ErrorNote>{submitError}</ErrorNote>}
          </section>
        )}

        {step === 4 && (
          <section className="mt-8 space-y-4">
            <h1 className="text-2xl font-semibold">{t("onboarding.servicesTitle")}</h1>
            <p className="text-sm text-muted">{t("onboarding.servicesHint")}</p>
            <ul className="space-y-3">
              {services.map((s, i) => {
                const upd = (patch: Partial<OnboardingService>) => setServices(services.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <li key={i} className="card grid gap-3 p-4 sm:grid-cols-[1fr_8rem_7rem_auto] sm:items-end">
                    <TextField label={t("services.name")} value={s.name} onChange={(e) => upd({ name: e.target.value })} />
                    <TextField
                      label={t("services.price")}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={100}
                      value={String(s.priceAmount)}
                      onChange={(e) => upd({ priceAmount: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                    />
                    <TextField
                      label={t("services.duration")}
                      type="number"
                      inputMode="numeric"
                      min={5}
                      max={step30Max}
                      step={5}
                      value={String(s.durationMin)}
                      onChange={(e) => upd({ durationMin: Math.min(step30Max, Math.max(5, Math.round(Number(e.target.value) || 0))) })}
                    />
                    <Button variant="ghost" aria-label={t("common.delete")} onClick={() => setServices(services.filter((_, j) => j !== i))}>
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </li>
                );
              })}
            </ul>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden />}
              onClick={() =>
                setServices([...services, { name: "", category: type ? (BUSINESS_TYPE_CONFIG[type].starterServices[0]?.category ?? "other") : "other", priceAmount: 0, durationMin: 30 }])
              }
            >
              {t("onboarding.addService")}
            </Button>
            <p className="text-xs text-muted">{t("services.tooLong", { max: step30Max })}</p>
          </section>
        )}

        {step === 5 && (
          <section className="mt-8 space-y-6">
            <div>
              <h1 className="text-2xl font-semibold">{t("onboarding.hoursTitle")}</h1>
              <p className="mt-1 text-sm text-muted">{t("onboarding.hoursHint")}</p>
            </div>
            <div className="card px-4">
              <OpeningHoursEditor value={hours} onChange={setHours} />
            </div>
            <div className="card space-y-3 p-4">
              <h2 className="font-semibold">{t("onboarding.reviewTitle")}</h2>
              <p className="text-sm text-muted">{t("onboarding.reviewBody", { url: `${host}/${slug}` })}</p>
              <Toggle checked={publish} onChange={setPublish} label={t("onboarding.publishNow")} hint={t("onboarding.publishHint")} />
            </div>
            {submitError && <ErrorNote>{submitError}</ErrorNote>}
          </section>
        )}
      </div>

      <div className="safe-bottom fixed inset-x-0 bottom-0 border-t border-line bg-cream/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl justify-between gap-3 px-4 py-3 sm:px-6">
          <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={step === 1 || busy} className={step === 1 ? "invisible" : ""}>
            {t("common.back")}
          </Button>
          {step < TOTAL ? (
            <Button onClick={next} disabled={!canContinue()}>
              {t("common.next")}
            </Button>
          ) : (
            <Button onClick={create} loading={busy} disabled={!canContinue()}>
              {busy ? t("onboarding.creating") : t("onboarding.create")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
