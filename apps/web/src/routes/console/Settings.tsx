import { doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { bookingSettingsSchema, businessInputSchema, canEdit, paths, type BookingSettingsInput } from "@wt/shared";
import { useAuth } from "../../auth/AuthProvider.tsx";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { OpeningHoursEditor, openingHoursValid } from "../../components/OpeningHoursEditor.tsx";
import { db } from "../../firebase.ts";
import { Prefs } from "../../layout/Prefs.tsx";
import { Button, Card, ErrorNote, PageHeader, SelectField, TextField, Toggle } from "../../ui/index.tsx";

export function Settings() {
  const { t } = useTranslation();
  const { perms } = useActiveBusiness();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const editable = canEdit(perms, "settings") && perms.settings === "edit";

  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <BusinessCard editable={editable} />
          <Card title={t("settings.appearance")}>
            <Prefs />
          </Card>
          <Card title={t("settings.account")}>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-muted">{user?.email}</span>
              <Button
                variant="secondary"
                onClick={async () => {
                  await signOut();
                  navigate("/");
                }}
              >
                {t("nav.signOut")}
              </Button>
            </div>
          </Card>
        </div>
        <BookingCard editable={editable} />
      </div>
    </>
  );
}

function BusinessCard({ editable }: { editable: boolean }) {
  const { t } = useTranslation();
  const { bizId, business } = useActiveBusiness();
  const [name, setName] = useState(business.name);
  const [phone, setPhone] = useState(business.contact.phone);
  const [email, setEmail] = useState(business.contact.email);
  const [address, setAddress] = useState(business.contact.address);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const r = businessInputSchema.safeParse({ name, type: business.type, contactEmail: email.trim(), contactPhone: phone.trim(), address });
    if (!r.success) {
      setMsg(t("errors.required"));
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
      setMsg(t("common.saved"));
    } catch (e) {
      console.error(e);
      setMsg(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("settings.business")}>
      <fieldset disabled={!editable} className="space-y-3">
        <TextField label={t("onboarding.businessName")} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t("onboarding.phone")} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <TextField label={t("onboarding.email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-[7rem_1fr]">
          <TextField label={t("onboarding.zip")} value={address.zip} onChange={(e) => setAddress({ ...address, zip: e.target.value })} />
          <TextField label={t("onboarding.city")} value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} />
        </div>
        <TextField label={t("onboarding.street")} value={address.street} onChange={(e) => setAddress({ ...address, street: e.target.value })} />
        <div className="flex items-center justify-end gap-3">
          {msg && <span className="text-sm text-muted">{msg}</span>}
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </div>
      </fieldset>
    </Card>
  );
}

function BookingCard({ editable }: { editable: boolean }) {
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
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<BookingSettingsInput>) => setV({ ...v, ...p });

  async function save() {
    const r = bookingSettingsSchema.safeParse(v);
    if (!r.success || !openingHoursValid(v.openingHours)) {
      setMsg(t("common.error"));
      return;
    }
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, paths.bookingSettings(bizId)), { ...r.data });
      await batch.commit();
      setMsg(t("common.saved"));
    } catch (e) {
      console.error(e);
      setMsg(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("settings.booking")}>
      <fieldset disabled={!editable} className="space-y-4">
        <Toggle checked={v.acceptingBookings} onChange={(acceptingBookings) => set({ acceptingBookings })} label={t("settings.acceptingBookings")} />
        <div className="grid gap-3 sm:grid-cols-3">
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
          <p className="mb-1 text-sm font-medium">{t("settings.openingHours")}</p>
          <OpeningHoursEditor value={v.openingHours} onChange={(openingHours) => set({ openingHours })} />
        </div>
        {!openingHoursValid(v.openingHours) && <ErrorNote>{t("errors.invalid_date")}</ErrorNote>}
        <div className="flex items-center justify-end gap-3">
          {msg && <span className="text-sm text-muted">{msg}</span>}
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </div>
      </fieldset>
    </Card>
  );
}
