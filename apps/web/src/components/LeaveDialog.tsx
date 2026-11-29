/** Ask for leave (for myself), or record it for a teammate (manager). */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LeaveNoticeError, requestLeave } from "@wt/data";
import { addDays, countLeaveDays, leaveNotice, LEAVE_TYPES, noticeApplies, todayIn, type LeaveType, type MemberDoc } from "@wt/shared";
import { useActiveBusiness } from "../auth/BusinessProvider.tsx";
import { db } from "../firebase.ts";
import type { WithId } from "../lib/firestore.ts";
import { useLeavePolicy } from "../lib/leave.ts";
import { Button, ErrorNote, Modal, Segmented, TextAreaField, TextField, Toggle } from "../ui/index.tsx";

export function LeaveDialog({ member, onClose }: { member: WithId<MemberDoc>; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid, settings, perms } = useActiveBusiness();
  const policy = useLeavePolicy();
  const forMe = member.id === uid;
  const manager = perms.leave === "edit";
  const today = todayIn(settings.timeZone);
  const [type, setType] = useState<LeaveType>("vacation");
  // Start on the first day they work, at least the notice period away.
  const firstDay = (() => {
    let d = addDays(today, forMe ? policy.minNoticeDays : 0);
    for (let i = 0; i < 14 && countLeaveDays(d, d, member.schedule) === 0; i++) d = addDays(d, 1);
    return d;
  })();
  const [start, setStart] = useState(firstDay);
  const [end, setEnd] = useState(firstDay);
  const [reason, setReason] = useState("");
  const [approveNow, setApproveNow] = useState(!forMe);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = !!start && !!end && start <= end;
  const days = valid ? countLeaveDays(start, end, member.schedule) : 0;
  const notice = leaveNotice(policy, start);
  const short = forMe && noticeApplies(type) && !notice.ok;

  async function submit() {
    if (!valid) {
      setError(t("leave.badRange"));
      return;
    }
    if (days === 0 && type !== "sick") {
      setError(t("leave.noWorkdays"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestLeave(db, policy, {
        bizId,
        staffUid: member.id,
        staffName: member.displayName,
        type,
        startDate: start,
        endDate: end,
        reason,
        schedule: member.schedule,
        createdBy: uid,
        approved: !forMe && manager && approveNow,
      });
      onClose();
    } catch (e) {
      console.error(e);
      setError(e instanceof LeaveNoticeError ? t("leave.blocked", { days: e.minNoticeDays }) : t("common.error"));
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={forMe ? t("leave.request") : t("leave.recordFor", { name: member.displayName })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={submit} loading={busy} disabled={!valid || (short && policy.enforcement === "block")}>
            {forMe ? t("leave.send") : t("common.save")}
          </Button>
        </>
      }
    >
      <Segmented label={t("leave.type")} value={type} onChange={setType} options={LEAVE_TYPES.map((v) => ({ value: v, label: t(`leave.types.${v}`) }))} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t("leave.from")}
          type="date"
          value={start}
          onChange={(e) => {
            setStart(e.target.value);
            if (e.target.value > end) setEnd(e.target.value);
          }}
        />
        <TextField label={t("leave.to")} type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
      </div>
      {valid && (
        <p className={days === 0 ? "text-sm text-amber-700 dark:text-amber-400" : "text-sm text-muted"}>
          {days === 0 ? t("leave.noWorkdays") : t("leave.daysCount", { count: days })}
        </p>
      )}
      {short && (
        <p role="status" className={policy.enforcement === "block" ? "rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300" : "rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300"}>
          {policy.enforcement === "block" ? t("leave.blocked", { days: policy.minNoticeDays }) : t("leave.flagged", { days: policy.minNoticeDays })}
        </p>
      )}
      <TextAreaField label={t("leave.reason")} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} optional />
      {!forMe && manager && <Toggle checked={approveNow} onChange={setApproveNow} label={t("leave.approveNow")} />}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}
