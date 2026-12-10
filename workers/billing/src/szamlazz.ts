/**
 * Számlázz.hu Agent API: issue a tax invoice, issue a storno (reverse)
 * invoice, download an invoice PDF. Számlázz.hu reports every invoice to the
 * NAV Online Számla system itself.
 *
 * Element order follows the official XSDs (checked 2026-12-08):
 *   https://www.szamlazz.hu/szamla/docs/xsds/agent/xmlszamla.xsd
 *   https://www.szamlazz.hu/szamla/docs/xsds/agentst/xmlszamlast.xsd
 *   https://www.szamlazz.hu/szamla/docs/xsds/agentpdf/xmlszamlapdf.xsd
 *
 * We use valaszVerzio=1: the result comes back in szlahu_* HTTP headers
 * (and the PDF as the body when one is requested), so no response XML
 * has to be parsed.
 */
import { taxLine, type InvoiceBuyer, type PaymentMethod, type TaxProfile } from "@wt/shared";

export const SZAMLAZZ_URL = "https://www.szamlazz.hu/szamla/";

export function xmlEscape(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
}

const el = (name: string, value: string | number | boolean | null | undefined): string =>
  value === null || value === undefined || value === "" ? "" : `<${name}>${xmlEscape(String(value))}</${name}>`;

const FIZMOD: Record<PaymentMethod, string> = {
  cash: "Készpénz",
  card: "Bankkártya",
  transfer: "Átutalás",
  online: "Bankkártya (online)",
  other: "Egyéb",
};

export interface InvoiceInput {
  agentKey: string;
  profile: TaxProfile;
  buyer: InvoiceBuyer;
  lines: { name: string; qty: number; unitAmount: number }[];
  currency: string;
  /** Date of issue (today, Budapest). */
  issueDate: string;
  /** Teljesítés: when the service was provided. */
  fulfilmentDate: string;
  dueDate: string;
  paid: boolean;
  paymentMethod: PaymentMethod | null;
  /** Our receipt number, printed as the order number. */
  orderNumber: string;
  note: string;
  externalId: string;
}

export function buildInvoiceXml(i: InvoiceInput): string {
  const p = i.profile;
  const items = i.lines
    .map((l) => {
      const t = taxLine(l.qty, l.unitAmount, p);
      return (
        "<tetel>" +
        el("megnevezes", l.name) +
        el("mennyiseg", l.qty) +
        el("mennyisegiEgyseg", "db") +
        el("nettoEgysegar", t.netUnit) +
        el("afakulcs", t.vatKey) +
        el("nettoErtek", t.net) +
        el("afaErtek", t.vat) +
        el("bruttoErtek", t.gross) +
        "</tetel>"
      );
    })
    .join("");

  const hasTaxNo = !!i.buyer.taxNumber;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<xmlszamla xmlns="http://www.szamlazz.hu/xmlszamla" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xsi:schemaLocation="http://www.szamlazz.hu/xmlszamla https://www.szamlazz.hu/szamla/docs/xsds/agent/xmlszamla.xsd">' +
    "<beallitasok>" +
    el("szamlaagentkulcs", i.agentKey) +
    el("eszamla", true) +
    el("szamlaLetoltes", false) +
    el("valaszVerzio", 1) +
    el("szamlaKulsoAzon", i.externalId) +
    "</beallitasok>" +
    "<fejlec>" +
    el("keltDatum", i.issueDate) +
    el("teljesitesDatum", i.fulfilmentDate) +
    el("fizetesiHataridoDatum", i.dueDate) +
    el("fizmod", FIZMOD[i.paymentMethod ?? "transfer"]) +
    el("penznem", i.currency === "HUF" ? "Ft" : i.currency) +
    el("szamlaNyelve", p.invoiceLanguage) +
    el("megjegyzes", i.note) +
    el("rendelesSzam", i.orderNumber) +
    el("fizetve", i.paid) +
    "</fejlec>" +
    "<elado>" +
    el("bank", p.bankName) +
    el("bankszamlaszam", p.bankAccount) +
    "</elado>" +
    "<vevo>" +
    el("nev", i.buyer.name) +
    el("orszag", i.buyer.country === "HU" ? "" : i.buyer.country) +
    el("irsz", i.buyer.zip) +
    el("telepules", i.buyer.city) +
    el("cim", i.buyer.street) +
    el("email", i.buyer.email) +
    el("sendEmail", !!i.buyer.email && p.emailInvoices) +
    // adoalany: 7 = Hungarian taxpayer with a tax number, -1 = private person
    el("adoalany", hasTaxNo ? 7 : -1) +
    el("adoszam", i.buyer.taxNumber) +
    "</vevo>" +
    `<tetelek>${items}</tetelek>` +
    "</xmlszamla>"
  );
}

export function buildStornoXml(agentKey: string, invoiceNumber: string, issueDate: string, externalId: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<xmlszamlast xmlns="http://www.szamlazz.hu/xmlszamlast" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xsi:schemaLocation="http://www.szamlazz.hu/xmlszamlast https://www.szamlazz.hu/szamla/docs/xsds/agentst/xmlszamlast.xsd">' +
    "<beallitasok>" +
    el("szamlaagentkulcs", agentKey) +
    el("eszamla", true) +
    el("szamlaLetoltes", false) +
    el("valaszVerzio", 1) +
    el("szamlaKulsoAzon", externalId) +
    "</beallitasok>" +
    "<fejlec>" +
    el("szamlaszam", invoiceNumber) +
    el("keltDatum", issueDate) +
    el("tipus", "SS") +
    "</fejlec>" +
    "</xmlszamlast>"
  );
}

export function buildPdfXml(agentKey: string, invoiceNumber: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<xmlszamlapdf xmlns="http://www.szamlazz.hu/xmlszamlapdf" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xsi:schemaLocation="http://www.szamlazz.hu/xmlszamlapdf https://www.szamlazz.hu/szamla/docs/xsds/agentpdf/xmlszamlapdf.xsd">' +
    el("szamlaagentkulcs", agentKey) +
    el("szamlaszam", invoiceNumber) +
    el("valaszVerzio", 1) +
    "</xmlszamlapdf>"
  );
}

export class SzamlazzError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

type Action = "action-xmlagentxmlfile" | "action-szamla_agent_st" | "action-szamla_agent_pdf";

function header(res: Response, name: string): string | null {
  const v = res.headers.get(name);
  if (v == null) return null;
  try {
    return decodeURIComponent(v.replace(/\+/g, " "));
  } catch {
    return v;
  }
}

/** POST the XML as a multipart file, as the Agent API requires. */
export async function callSzamlazz(action: Action, xml: string, fetcher: typeof fetch = fetch): Promise<Response> {
  const form = new FormData();
  form.append(action, new Blob([xml], { type: "text/xml" }), "request.xml");
  const res = await fetcher(SZAMLAZZ_URL, { method: "POST", body: form });
  const code = header(res, "szlahu_error_code");
  if (code || !res.ok) {
    throw new SzamlazzError(code ?? String(res.status), header(res, "szlahu_error") ?? (await res.text()).slice(0, 300));
  }
  return res;
}

export async function issueInvoice(i: InvoiceInput, fetcher?: typeof fetch): Promise<{ number: string; net: number | null; gross: number | null }> {
  const res = await callSzamlazz("action-xmlagentxmlfile", buildInvoiceXml(i), fetcher);
  const number = header(res, "szlahu_szamlaszam");
  if (!number) throw new SzamlazzError("no_number", "Számlázz.hu did not return an invoice number");
  const n = (h: string) => (header(res, h) == null ? null : Number(header(res, h)));
  return { number, net: n("szlahu_nettovegosszeg"), gross: n("szlahu_bruttovegosszeg") };
}

export async function stornoInvoice(agentKey: string, invoiceNumber: string, issueDate: string, externalId: string, fetcher?: typeof fetch): Promise<string> {
  const res = await callSzamlazz("action-szamla_agent_st", buildStornoXml(agentKey, invoiceNumber, issueDate, externalId), fetcher);
  const number = header(res, "szlahu_szamlaszam");
  if (!number) throw new SzamlazzError("no_number", "Számlázz.hu did not return a storno number");
  return number;
}

export async function invoicePdf(agentKey: string, invoiceNumber: string, fetcher?: typeof fetch): Promise<ArrayBuffer> {
  const res = await callSzamlazz("action-szamla_agent_pdf", buildPdfXml(agentKey, invoiceNumber), fetcher);
  return res.arrayBuffer();
}
