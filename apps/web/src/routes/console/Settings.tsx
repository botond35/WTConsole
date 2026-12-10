import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { Blocks, Building2, CalendarClock, LogOut, Palette, UserRound, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import {
  bookingSettingsSchema,
  BUSINESS_TYPES,
  businessInputSchema,
  canEdit,
  modulesAfterTypeChange,
  paths,
  SWITCHABLE_MODULES,
  type BookingSettingsInput,
  type BusinessType,
  type Modules,
} from "@wt/shared";
import { useAuth } from "../../auth/AuthProvider.tsx";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { OpeningHoursEditor, openingHoursValid } from "../../components/OpeningHoursEditor.tsx";
import { db } from "../../firebase.ts";
import { Prefs } from "../../layout/Prefs.tsx";
import { Button, cx, ErrorNote, PageHeader, SelectField, TextField, Toggle } from "../../ui/index.tsx";

type SectionId = "business" | "modules" | "booking" | "appearance" | "account";
const SECTIONS: { id: SectionId; icon: LucideIcon }[] = [
  { id: "business", icon: Building2 },
  { id: "modules", icon: Blocks },
  { id: "booking", icon: CalendarClock },
  { id: "appearance", icon: Palette },
  { id: "account", icon: UserRound },
];

/** Which section is in view, for the sticky section bar. */
function useActiveSection(ids: SectionId[]): SectionId {
  const [active, setActive] = useState<SectionId>(ids[0]!);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(`settings-${id}`)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id.replace("settings-", "") as SectionId);
      },
      { rootMargin: "-120px 0px -55% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [ids]);
  return active;
}

export function Settings() {
  const { t } = useTranslation();
  const { perms } = useActiveBusiness();
  const editable = canEdit(perms, "settings") && perms.settings === "edit";
  const active = useActiveSection(SECTIONS.map((s) => s.id));

  function jump(id: SectionId) {
    document.getElementById(`settings-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />

      {/* Section bar: stays under the phone top bar / at the top on desktop */}
      <nav
        aria-label={t("settings.onThisPage")}
        className="sticky top-[57px] z-10 -mx-4 mb-2 border-b border-line bg-bg/90 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:px-0"
      >
        <ul className="flex gap-1 overflow-x-auto">
          {SECTIONS.map(({ id, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => jump(id)}
                aria-current={active === id ? "true" : undefined}
                className={cx(
                  "inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition",
                  active === id ? "bg-fg text-bg" : "text-muted hover:bg-subtle hover:text-fg",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {id === "modules" ? t("modules.section") : t(`settings.${id}`)}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="divide-y divide-line">
        <Section id="business" title={t("settings.business")} hint={t("settings.businessHint")}>
          <BusinessForm editable={editable} />
        </Section>
        <Section id="modules" title={t("modules.section")} hint={t("modules.sectionHint")}>
          <ModulesForm editable={editable} />
        </Section>
        <Section id="booking" title={t("settings.booking")} hint={t("settings.bookingHint")}>
          <BookingForm editable={editable} />
        </Section>
        <Section id="appearance" title={t("settings.appearance")} hint={t("settings.appearanceHint")}>
          <Prefs />
        </Section>
        <Section id="account" title={t("settings.account")} hint={t("settings.accountHint")}>
          <AccountPanel />
        </Section>
      </div>
      {!editable && <p className="pb-6 text-center text-xs text-muted">{t("settings.readOnly")}</p>}
    </div>
  );
}

/** Title + description on the left, the form on the right (stacked on phones). */
function Section({ id, title, hint, children }: { id: SectionId; title: string; hint: string; children: ReactNode }) {
  return (
    <section id={`settings-${id}`} aria-labelledby={`settings-${id}-title`} className="grid scroll-mt-32 gap-5 py-10 md:grid-cols-[14rem_1fr] md:gap-10 lg:scroll-mt-20">
      <div>
        <h2 id={`settings-${id}-title`} className="text-[1.05rem] font-semibold tracking-tight">
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted">{hint}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Save button with its result next to it, at the end of a form. */
function SaveRow({ busy, msg, onSave, disabled }: { busy: boolean; msg: { text: string; ok: boolean } | null; onSave: () => void; disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-end gap-3 pt-2">
      {msg && (
        <span role="status" className={cx("text-sm", msg.ok ? "text-muted" : "text-red-600 dark:text-red-400")}>
          {msg.text}
        </span>
      )}
      <Button onClick={onSave} loading={busy} disabled={disabled}>
        {t("common.save")}
      </Button>
    </div>
  );
}

function BusinessForm({ editable }: { editable: boolean }) {
  const { t } = useTranslation();
  const { bizId, business } = useActiveBusiness();
  const [name, setName] = useState(business.name);
  const [phone, setPhone] = useState(business.contact.phone);
  const [email, setEmail] = useState(business.contact.email);
  const [address, setAddress] = useState(business.contact.address);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const r = businessInputSchema.safeParse({ name, type: business.type, contactEmail: email.trim(), contactPhone: phone.trim(), address });
    if (!r.success) {
      setMsg({ text: t("errors.required"), ok: false });
      return;
    }
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, paths.business(bizId)), {
        name: r.data.name,
        contact: { email: r.data.contactEmail, phone: r.data.contactPhone, address: r.data.address },
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, paths.bookingSettings(bizId)), { businessName: r.data.name });
      await batch.commit();
      setMsg({ text: t("common.saved"), ok: true });
    } catch (e) {
      console.error(e);
      setMsg({ text: t("common.error"), ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!editable} className="space-y-4">
      <TextField label={t("onboarding.businessName")} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t("onboarding.phone")} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <TextField label={t("onboarding.email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-[7rem_1fr]">
        <TextField label={t("onboarding.zip")} value={address.zip} onChange={(e) => setAddress({ ...address, zip: e.target.value })} />
        <TextField label={t("onboarding.city")} value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} />
      </div>
      <TextField label={t("onboarding.street")} value={address.street} onChange={(e) => setAddress({ ...address, street: e.target.value })} />
      {editable && <SaveRow busy={busy} msg={msg} onSave={save} />}
    </fieldset>
  );
}

/** Business type and which modules show in the console. Never deletes data. */
function ModulesForm({ editable }: { editable: boolean }) {
  const { t } = useTranslation();
  const { bizId, uid, business } = useActiveBusiness();
  const [type, setType] = useState<BusinessType>(business.type);
  const [mods, setMods] = useState<Modules>(business.modules);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  function changeType(next: BusinessType) {
    setType(next);
    setMods(modulesAfterTypeChange(business.modules, next));
    setMsg(next !== business.type ? { text: t("modules.typeChanged"), ok: true } : null);
  }

  async function save() {
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, paths.business(bizId)), { type, modules: mods, updatedAt: serverTimestamp() });
      // keep the public page and the directory entry in step with the type
      if (type !== business.type && business.slug) {
        batch.update(doc(db, paths.page(business.slug)), { businessType: type, updatedBy: uid, updatedAt: serverTimestamp() });
        if ((await getDoc(doc(db, paths.directory(bizId)))).exists()) batch.update(doc(db, paths.directory(bizId)), { type, updatedAt: serverTimestamp() });
      }
      await batch.commit();
      setMsg({ text: t("common.saved"), ok: true });
    } catch (e) {
      console.error(e);
      setMsg({ text: t("common.error"), ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!editable} className="space-y-5">
      <SelectField
        label={t("modules.type")}
        hint={t("modules.typeHint")}
        value={type}
        onChange={(e) => changeType(e.target.value as BusinessType)}
        options={BUSINESS_TYPES.map((x) => ({ value: x, label: t(`types.${x}`) }))}
      />
      <div>
        <p className="text-sm font-medium">{t("modules.modules")}</p>
        <p className="mb-2 text-xs text-muted">{t("modules.modulesHint")}</p>
        <div className="divide-y divide-line">
          {SWITCHABLE_MODULES.map((m) => (
            <Toggle key={m} checked={mods[m]} onChange={(on) => setMods({ ...mods, [m]: on })} label={t(`modules.names.${m}`)} hint={t(`modules.hints.${m}`)} />
          ))}
        </div>
      </div>
      {editable && <SaveRow busy={busy} msg={msg} onSave={save} />}
    </fieldset>
  );
}

function BookingForm({ editable }: { editable: boolean }) {
  const { t } = useTranslation();
  const { bizId, settings } = useActiveBusiness();
  const [v, setV] = useState<BookingSettingsInput>({
    acceptingBookings: settings.acceptingBookings,
    slotStepMin: settings.slotStepMin,
    leadMinutes: settings.leadMinutes,
    horizonDays: settings.horizonDays,
    openingHours: settings.openingHours,
    notifyEmail: settings.notifyEmail,
  });
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<BookingSettingsInput>) => setV({ ...v, ...p });
  const hoursOk = openingHoursValid(v.openingHours);

  async function save() {
    const r = bookingSettingsSchema.safeParse(v);
    if (!r.success || !hoursOk) {
      setMsg({ text: t("common.error"), ok: false });
      return;
    }
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, paths.bookingSettings(bizId)), { ...r.data });
      await batch.commit();
      setMsg({ text: t("common.saved"), ok: true });
    } catch (e) {
      console.error(e);
      setMsg({ text: t("common.error"), ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!editable} className="space-y-6">
      <Toggle checked={v.acceptingBookings} onChange={(acceptingBookings) => set({ acceptingBookings })} label={t("settings.acceptingBookings")} hint={t("settings.acceptingBookingsHint")} />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label={t("settings.slotStep")}
          value={String(v.slotStepMin)}
          onChange={(e) => set({ slotStepMin: Number(e.target.value) as 15 | 30 | 60 })}
          options={[15, 30, 60].map((n) => ({ value: String(n), label: t("common.minutes", { count: n }) }))}
        />
        <TextField
          label={t("settings.leadTime")}
          type="number"
          min={0}
          max={168}
          value={String(Math.round(v.leadMinutes / 60))}
          onChange={(e) => set({ leadMinutes: Math.max(0, Math.min(168, Math.round(Number(e.target.value) || 0))) * 60 })}
        />
        <TextField
          label={t("settings.horizon")}
          type="number"
          min={1}
          max={365}
          value={String(v.horizonDays)}
          onChange={(e) => set({ horizonDays: Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 1))) })}
        />
      </div>
      <TextField label={t("settings.notifyEmail")} type="email" value={v.notifyEmail} onChange={(e) => set({ notifyEmail: e.target.value.trim() })} />
      <div>
        <p className="mb-2 text-sm font-medium">{t("settings.openingHours")}</p>
        <div className="overflow-x-auto rounded-xl border border-line p-3 sm:p-4">
          <OpeningHoursEditor value={v.openingHours} onChange={(openingHours) => set({ openingHours })} />
        </div>
      </div>
      {!hoursOk && <ErrorNote>{t("settings.hoursInvalid")}</ErrorNote>}
      {editable && <SaveRow busy={busy} msg={msg} onSave={save} disabled={!hoursOk} />}
    </fieldset>
  );
}

function AccountPanel() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line p-4">
      <div className="min-w-0 text-sm">
        <p className="text-xs text-muted">{t("settings.signedInAs")}</p>
        <p className="truncate font-medium">{user?.email}</p>
      </div>
      <Button
        variant="secondary"
        icon={<LogOut className="size-4" aria-hidden />}
        onClick={async () => {
          await signOut();
          navigate("/");
        }}
      >
        {t("nav.signOut")}
      </Button>
    </div>
  );
}
