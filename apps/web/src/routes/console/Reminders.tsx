import { collection, doc, limit, orderBy, query } from "firebase/firestore";
import { ArrowLeft, Bell, MailCheck, MailWarning } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { saveReminderSettings } from "@wt/data";
import {
  canEdit,
  canView,
  DEFAULT_REMINDER_SETTINGS,
  paths,
  REMINDER_OFFSETS,
  reminderSettingsSchema,
  todayIn,
  upcomingReminders,
  type ClientDoc,
  type DogDoc,
  type ReminderItem,
  type ReminderLogDoc,
  type ReminderOffset,
  type ReminderSettings,
  type ReminderStage,
  type TreatmentDoc,
  type VaccinationDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { db } from "../../firebase.ts";
import { useCollection, useDocument } from "../../lib/firestore.ts";
import { fieldErrors } from "../../lib/formErrors.ts";
import { useFmt } from "../../lib/format.ts";
import { Badge, Button, Card, cx, EmptyState, ErrorNote, PageHeader, Spinner, TextAreaField, TextField, Toggle } from "../../ui/index.tsx";

/**
 * Owner reminder emails: the settings, a preview of the next 30 days
 * (computed with the same planReminders() the email worker uses), and the
 * log of what was sent.
 */
export function Reminders() {
  const { t } = useTranslation();
  const { bizId, uid, perms, settings: biz } = useActiveBusiness();
  const editable = canEdit(perms, "vaccinations");
  const today = todayIn(biz.timeZone);

  const stored = useDocument<ReminderSettings>(doc(db, paths.reminderSettings(bizId)), `reminder-settings:${bizId}`);
  const dogs = useCollection<DogDoc>(query(collection(db, paths.dogs(bizId))), `rem-dogs:${bizId}`);
  const clients = useCollection<ClientDoc>(canView(perms, "clients") ? query(collection(db, paths.clients(bizId))) : null, `rem-clients:${bizId}`);
  const vax = useCollection<VaccinationDoc>(query(collection(db, paths.vaccinations(bizId))), `vax-all:${bizId}`);
  const treat = useCollection<TreatmentDoc>(query(collection(db, paths.treatments(bizId))), `treat-all:${bizId}`);
  const log = useCollection<ReminderLogDoc>(query(collection(db, paths.reminderLog(bizId)), orderBy("createdAt", "desc"), limit(50)), `rem-log:${bizId}`);

  const [v, setV] = useState<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (stored.loading || loaded) return;
    if (stored.data) {
      const { enabled, offsets, treatments, overdue, replyTo, note } = { ...DEFAULT_REMINDER_SETTINGS, ...stored.data };
      setV({ enabled, offsets, treatments, overdue, replyTo, note });
    }
    setLoaded(true);
  }, [stored.loading, stored.data, loaded]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ReminderSettings>) => {
    setMsg(null);
    setV((prev) => ({ ...prev, ...p }));
  };

  async function save() {
    const r = reminderSettingsSchema.safeParse(v);
    setErrors(r.success ? {} : fieldErrors(r.error.issues));
    if (!r.success) return;
    setBusy(true);
    try {
      await saveReminderSettings(db, bizId, uid, r.data);
      setMsg({ ok: true, text: t("common.saved") });
    } catch (e) {
      console.error(e);
      setMsg({ ok: false, text: t("common.error") });
    } finally {
      setBusy(false);
    }
  }

  function toggleOffset(o: ReminderOffset) {
    const has = v.offsets.includes(o);
    if (!has && v.offsets.length >= 3) return;
    set({ offsets: (has ? v.offsets.filter((x) => x !== o) : [...v.offsets, o]).sort((a, b) => b - a) });
  }

  // Preview with the settings as they are on screen (also before saving).
  const preview = useMemo(
    () =>
      upcomingReminders(
        {
          today,
          settings: { ...v, offsets: v.offsets.length ? v.offsets : [...DEFAULT_REMINDER_SETTINGS.offsets] },
          dogs: dogs.data.map((d) => ({ id: d.id, name: d.name, clientId: d.clientId ?? null, status: d.status })),
          clients: clients.data.map((c) => ({ id: c.id, name: c.name, email: c.email ?? "", remindersOff: c.remindersOff === true })),
          vaccinations: vax.data,
          treatments: treat.data,
        },
        30,
      ),
    [today, v, dogs.data, clients.data, vax.data, treat.data],
  );
  const loading = stored.loading || dogs.loading || vax.loading || treat.loading;

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/console/vaccinations" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> {t("vax.title")}
      </Link>
      <PageHeader title={t("reminders.title")} subtitle={t("reminders.subtitle")} />

      <Card title={t("reminders.settings")}>
        <div className="max-w-xl space-y-4">
          <Toggle checked={v.enabled} disabled={!editable} onChange={(enabled) => set({ enabled })} label={t("reminders.enabled")} hint={t("reminders.enabledHint")} />
          <fieldset disabled={!editable} className="space-y-2">
            <legend className="text-sm font-medium">{t("reminders.offsets")}</legend>
            <div className="flex flex-wrap gap-2">
              {REMINDER_OFFSETS.map((o) => {
                const on = v.offsets.includes(o);
                return (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleOffset(o)}
                    disabled={!on && v.offsets.length >= 3}
                    className={cx(
                      "min-h-10 rounded-full px-4 text-sm font-medium transition disabled:opacity-40",
                      on ? "bg-(--accent) text-(--accent-fg)" : "bg-surface ring-1 ring-line hover:bg-subtle",
                    )}
                  >
                    {t("reminders.daysBefore", { count: o })}
                  </button>
                );
              })}
            </div>
            <p className={cx("text-xs", errors.offsets ? "text-red-600 dark:text-red-400" : "text-muted")}>{errors.offsets ?? t("reminders.offsetsHint")}</p>
          </fieldset>
          <Toggle checked={v.treatments} disabled={!editable} onChange={(treatments) => set({ treatments })} label={t("reminders.treatments")} />
          <Toggle checked={v.overdue} disabled={!editable} onChange={(overdue) => set({ overdue })} label={t("reminders.overdue")} hint={t("reminders.overdueHint")} />
          <TextField
            label={t("reminders.replyTo")}
            type="email"
            disabled={!editable}
            value={v.replyTo}
            onChange={(e) => set({ replyTo: e.target.value })}
            hint={t("reminders.replyToHint")}
            error={errors.replyTo}
            optional
          />
          <TextAreaField label={t("reminders.note")} rows={2} maxLength={300} disabled={!editable} value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder={t("reminders.notePlaceholder")} optional />
          {editable && (
            <div className="flex items-center justify-end gap-3">
              {msg && (
                <span role="status" className={cx("text-sm", msg.ok ? "text-muted" : "text-red-600 dark:text-red-400")}>
                  {msg.text}
                </span>
              )}
              <Button onClick={save} loading={busy}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </div>
      </Card>

      <Card title={t("reminders.upcoming")}>
        {!canView(perms, "clients") && <p className="mb-3 text-sm text-muted">{t("reminders.noClientAccess")}</p>}
        {loading ? (
          <Spinner />
        ) : preview.length === 0 ? (
          <EmptyState icon={<Bell className="size-8" aria-hidden />}>{t("reminders.nothingUpcoming")}</EmptyState>
        ) : (
          <ol className="space-y-5">
            {preview.map((day) => (
              <li key={day.date}>
                <h3 className="mb-2 text-sm font-semibold">
                  <DateLabel date={day.date} today={today} />
                </h3>
                <ul className="space-y-2">
                  {day.emails.map((e) => (
                    <li key={e.clientId} className="flex items-start gap-3 text-sm">
                      <MailCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                      <div className="min-w-0">
                        <p>
                          <span className="font-medium">{e.clientName}</span> <span className="text-muted">· {e.to}</span>
                        </p>
                        <ItemList items={e.items} />
                      </div>
                    </li>
                  ))}
                  {day.skipped.map((s) => (
                    <li key={s.key} className="flex items-start gap-3 text-sm">
                      <MailWarning className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                      <div className="min-w-0">
                        <p>
                          <Badge tone="amber">{t(`reminders.skip.${s.reason}`)}</Badge>{" "}
                          {s.clientId && canView(perms, "clients") && (
                            <Link to="/console/clients" className="text-muted underline">
                              {clients.data.find((c) => c.id === s.clientId)?.name}
                            </Link>
                          )}
                        </p>
                        <ItemList items={[s]} />
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card title={t("reminders.log")}>
        {log.loading ? (
          <Spinner />
        ) : log.data.length === 0 ? (
          <p className="text-sm text-muted">{t("reminders.logEmpty")}</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {log.data.map((l) => (
              <LogRow key={l.id} l={l} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function DateLabel({ date, today }: { date: string; today: string }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  return <>{date === today ? t("reminders.today") : fmt.date(date)}</>;
}

function stageText(t: TFunction, stage: ReminderStage) {
  return stage === "overdue" ? t("reminders.stageOverdue") : t("reminders.daysBefore", { count: stage });
}

function ItemList({ items }: { items: Pick<ReminderItem, "key" | "dogName" | "what" | "product" | "due" | "stage" | "source">[] }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  return (
    <ul className="text-muted">
      {items.map((i) => (
        <li key={i.key}>
          {i.dogName} – {i.source === "vaccination" ? t(`vax.vaccines.${i.what}`) : t(`vax.treatmentTypes.${i.what}`)}
          {i.product ? ` (${i.product})` : ""} · {t("reminders.dueOn", { date: fmt.date(i.due) })} · {stageText(t, i.stage)}
        </li>
      ))}
    </ul>
  );
}

function LogRow({ l }: { l: ReminderLogDoc & { id: string } }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const when = (l.sentAt ?? l.createdAt) as { toDate?: () => Date } | null;
  const vaccine = l.series.startsWith("vax:");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
      <Badge tone={l.status === "sent" ? "green" : l.status === "failed" ? "red" : "gray"}>{t(`reminders.status.${l.status}`)}</Badge>
      <span className="font-medium">{l.dogName}</span>
      <span className="text-muted">{vaccine ? t(`vax.vaccines.${l.what}`) : t(`vax.treatmentTypes.${l.what}`)}</span>
      <span className="text-muted">{stageText(t, l.stage)}</span>
      <span className="text-muted">→ {l.to}</span>
      <span className="ml-auto text-xs text-muted">{when?.toDate ? fmt.dateTime(when.toDate()) : ""}</span>
      {l.status === "failed" && l.error && <p className="w-full text-xs text-red-600 dark:text-red-400">{l.error}</p>}
    </li>
  );
}
