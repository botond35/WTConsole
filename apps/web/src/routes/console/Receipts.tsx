import { collection, doc, orderBy, query, serverTimestamp, updateDoc } from "firebase/firestore";
import { Plus, Printer, ReceiptText, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { issueReceipt } from "@wt/data";
import {
  addDays,
  canEdit,
  PAYMENT_METHODS,
  paths,
  receiptInputSchema,
  receiptTotal,
  todayIn,
  type ClientDoc,
  type ReceiptDoc,
} from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { db } from "../../firebase.ts";
import { useCollection, type WithId } from "../../lib/firestore.ts";
import { useFmt } from "../../lib/format.ts";
import { useServices } from "../../lib/queries.ts";
import { Badge, Button, Card, EmptyState, ErrorNote, Modal, PageHeader, SelectField, Spinner, TextField, Toggle, type BadgeTone } from "../../ui/index.tsx";

type Receipt = WithId<ReceiptDoc>;
type Method = (typeof PAYMENT_METHODS)[number];
const tone: Record<ReceiptDoc["status"], BadgeTone> = { issued: "amber", paid: "green", void: "gray" };

export function Receipts() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, perms, settings } = useActiveBusiness();
  const receipts = useCollection<ReceiptDoc>(query(collection(db, paths.receipts(bizId)), orderBy("seq", "desc")), `receipts-all:${bizId}`);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<Receipt | null>(null);
  const month = todayIn(settings.timeZone).slice(0, 7);

  const totals = useMemo(
    () => ({
      unpaid: receipts.data.filter((r) => r.status === "issued").reduce((s, r) => s + r.total, 0),
      paidMonth: receipts.data.filter((r) => r.status === "paid" && r.issueDate.startsWith(month)).reduce((s, r) => s + r.total, 0),
    }),
    [receipts.data, month],
  );

  return (
    <>
      <PageHeader
        title={t("receipts.title")}
        subtitle={t("receipts.notInvoice")}
        actions={
          canEdit(perms, "invoices") && (
            <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
              {t("receipts.new")}
            </Button>
          )
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-2xl font-semibold tabular-nums">{fmt.money(totals.unpaid)}</p>
          <p className="text-xs text-muted">{t("receipts.unpaidTotal")}</p>
        </div>
        <div className="card p-4">
          <p className="text-2xl font-semibold tabular-nums">{fmt.money(totals.paidMonth)}</p>
          <p className="text-xs text-muted">{t("receipts.paidMonth")}</p>
        </div>
      </div>

      {receipts.loading ? (
        <Spinner />
      ) : receipts.data.length === 0 ? (
        <EmptyState icon={<ReceiptText className="size-8" aria-hidden />}>{t("receipts.empty")}</EmptyState>
      ) : (
        <ul className="card divide-y divide-line">
          {receipts.data.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setViewing(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-subtle">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{r.clientName}</span>
                  <span className="block text-xs text-muted">
                    {r.number} · {fmt.date(r.issueDate)}
                  </span>
                </span>
                <span className="text-right">
                  <span className={`block font-semibold tabular-nums ${r.status === "void" ? "line-through opacity-50" : ""}`}>{fmt.money(r.total)}</span>
                  <Badge tone={tone[r.status]}>{t(`receipts.status.${r.status}`)}</Badge>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {creating && <ReceiptModal onClose={() => setCreating(false)} />}
      {viewing && <ReceiptView receipt={receipts.data.find((r) => r.id === viewing.id) ?? viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

interface Line {
  name: string;
  qty: number;
  unitAmount: number;
  serviceId: string | null;
}

function ReceiptModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const { bizId, uid, business, settings } = useActiveBusiness();
  const services = useServices();
  const clients = useCollection<ClientDoc>(query(collection(db, paths.clients(bizId)), orderBy("name")), `clients:${bizId}`);
  const today = todayIn(settings.timeZone);
  const [clientId, setClientId] = useState("");
  const [clientName, setClientName] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [paid, setPaid] = useState(true);
  const [method, setMethod] = useState<Method>("cash");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const total = receiptTotal(lines);

  const setLine = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function save() {
    const name = clientId ? (clients.data.find((c) => c.id === clientId)?.name ?? "") : clientName.trim();
    const input = {
      clientId: clientId || null,
      clientName: name,
      bookingIds: [],
      lines: lines.filter((l) => l.name.trim()).map((l) => ({ ...l, name: l.name.trim() })),
      issueDate: today,
      dueDate: addDays(today, 8),
      note: "",
    };
    const r = receiptInputSchema.safeParse(input);
    if (!r.success) {
      setError(t("errors.required"));
      return;
    }
    setBusy(true);
    try {
      await issueReceipt(db, bizId, r.data, { createdBy: uid, currency: business.settings.currency, paid: paid ? { method } : undefined });
      onClose();
    } catch (e) {
      console.error(e);
      setError(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t("receipts.new")}
      wide
      footer={
        <>
          <span className="mr-auto self-center text-lg font-semibold tabular-nums">{fmt.money(total)}</span>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <SelectField
        label={t("receipts.client")}
        value={clientId}
        onChange={(e) => setClientId(e.target.value)}
        options={[{ value: "", label: "—" }, ...clients.data.map((c) => ({ value: c.id, label: c.name }))]}
      />
      {!clientId && <TextField label={t("clients.name")} value={clientName} onChange={(e) => setClientName(e.target.value)} />}

      <div className="space-y-2">
        <p className="text-sm font-medium">{t("receipts.lines")}</p>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_4.5rem_7rem_auto] items-end gap-2">
            <TextField label={t("receipts.item")} value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} />
            <TextField label={t("receipts.qty")} type="number" min={1} value={String(l.qty)} onChange={(e) => setLine(i, { qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
            <TextField
              label={t("receipts.unitPrice")}
              type="number"
              min={0}
              step={100}
              value={String(l.unitAmount)}
              onChange={(e) => setLine(i, { unitAmount: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
            />
            <Button variant="ghost" aria-label={t("common.delete")} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <select
            aria-label={t("receipts.fromService")}
            className="input w-auto"
            value=""
            onChange={(e) => {
              const s = services.data.find((x) => x.id === e.target.value);
              if (s) setLines([...lines, { name: s.name, qty: 1, unitAmount: s.priceAmount, serviceId: s.id }]);
            }}
          >
            <option value="">{t("receipts.fromService")}</option>
            {services.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {fmt.money(s.priceAmount)}
              </option>
            ))}
          </select>
          <Button variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setLines([...lines, { name: "", qty: 1, unitAmount: 0, serviceId: null }])}>
            {t("receipts.addLine")}
          </Button>
        </div>
      </div>

      <Toggle checked={paid} onChange={setPaid} label={t("receipts.paidNow")} />
      {paid && (
        <SelectField
          label={t("receipts.method")}
          value={method}
          onChange={(e) => setMethod(e.target.value as Method)}
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`receipts.methods.${m}`) }))}
        />
      )}
      <p className="text-xs text-muted">{t("receipts.notInvoice")}</p>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Modal>
  );
}

function ReceiptView({ receipt: r, onClose }: { receipt: Receipt; onClose: () => void }) {
  const { t } = useTranslation();
  const fmt = useFmt(r.currency);
  const { bizId, business, perms } = useActiveBusiness();
  const [method, setMethod] = useState<Method>("cash");
  const editable = canEdit(perms, "invoices");

  async function markPaid() {
    await updateDoc(doc(db, paths.receipt(bizId, r.id)), { status: "paid", paidAt: serverTimestamp(), paymentMethod: method });
  }
  async function voidIt() {
    if (!confirm(t("receipts.voidConfirm"))) return;
    await updateDoc(doc(db, paths.receipt(bizId, r.id)), { status: "void" });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={r.number}
      footer={
        <>
          {editable && r.status !== "void" && (
            <Button variant="ghost" className="mr-auto text-red-600" onClick={voidIt}>
              {t("receipts.voidIt")}
            </Button>
          )}
          <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
            {t("common.print")}
          </Button>
        </>
      }
    >
      <Card>
        <div id="receipt-print" className="space-y-3 text-sm">
          <div className="flex justify-between gap-3">
            <div>
              <p className="font-semibold">{business.name}</p>
              <p className="text-muted">{[business.contact.address.zip, business.contact.address.city, business.contact.address.street].filter(Boolean).join(" ")}</p>
              <p className="text-muted">{business.contact.phone}</p>
            </div>
            <div className="text-right">
              <p className="font-semibold">{r.number}</p>
              <p className="text-muted">{fmt.date(r.issueDate)}</p>
              <Badge tone={tone[r.status]}>{t(`receipts.status.${r.status}`)}</Badge>
            </div>
          </div>
          <p>
            <span className="text-muted">{t("receipts.client")}:</span> {r.clientName}
          </p>
          <table className="w-full">
            <tbody className="divide-y divide-line">
              {r.lines.map((l, i) => (
                <tr key={i}>
                  <td className="py-1.5">{l.name}</td>
                  <td className="py-1.5 text-right text-muted">
                    {l.qty} × {fmt.money(l.unitAmount)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{fmt.money(l.qty * l.unitAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="flex justify-between border-t border-line pt-2 text-base font-semibold">
            <span>{t("receipts.total")}</span>
            <span className="tabular-nums">{fmt.money(r.total)}</span>
          </p>
          {r.paymentMethod && (
            <p className="text-muted">
              {t("receipts.method")}: {t(`receipts.methods.${r.paymentMethod}`)}
            </p>
          )}
          <p className="text-xs text-muted">{t("receipts.notInvoice")}</p>
        </div>
      </Card>
      {editable && r.status === "issued" && (
        <div className="flex items-end gap-2">
          <SelectField
            className="flex-1"
            label={t("receipts.method")}
            value={method}
            onChange={(e) => setMethod(e.target.value as Method)}
            options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`receipts.methods.${m}`) }))}
          />
          <Button onClick={markPaid}>{t("receipts.markPaid")}</Button>
        </div>
      )}
    </Modal>
  );
}
