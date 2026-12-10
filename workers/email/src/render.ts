/**
 * The reminder email, hu and en. Fixed template: every value from the
 * database is escaped, and nothing a client typed becomes markup.
 */
import type { ReminderItem, TreatmentType, Vaccine } from "@wt/shared";

export type Lang = "hu" | "en";
export const langOf = (locale: string | undefined): Lang => (locale?.toLowerCase().startsWith("hu") ? "hu" : "en");

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const LABELS: Record<Lang, Record<Vaccine | TreatmentType, string>> = {
  hu: {
    rabies: "Veszettség elleni oltás",
    combined: "Kombinált oltás",
    dhppi: "DHPPi oltás",
    parvo: "Parvovírus elleni oltás",
    lepto: "Leptospirózis elleni oltás",
    kennel_cough: "Kennelköhögés elleni oltás",
    lyme: "Lyme-kór elleni oltás",
    other: "Oltás",
    deworming: "Féreghajtás",
    ectoparasite: "Bolha- és kullancsirtás",
    surgery: "Műtét",
    screening: "Szűrővizsgálat",
    allergy: "Allergia",
  },
  en: {
    rabies: "Rabies vaccination",
    combined: "Combined vaccination",
    dhppi: "DHPPi vaccination",
    parvo: "Parvovirus vaccination",
    lepto: "Leptospirosis vaccination",
    kennel_cough: "Kennel cough vaccination",
    lyme: "Lyme disease vaccination",
    other: "Vaccination",
    deworming: "Deworming",
    ectoparasite: "Flea & tick treatment",
    surgery: "Surgery",
    screening: "Screening",
    allergy: "Allergy",
  },
};

const T = {
  hu: {
    hello: (n: string) => (n ? `Kedves ${n}!` : "Kedves Gazdi!"),
    intro: (overdue: boolean) =>
      overdue
        ? "Szeretnénk jelezni, hogy kutyája alábbi oltása vagy kezelése lejárt vagy hamarosan esedékes:"
        : "Szeretnénk emlékeztetni, hogy kutyája alábbi oltása vagy kezelése hamarosan esedékes:",
    dog: "Kutya",
    what: "Teendő",
    due: "Esedékes",
    left: (d: number) => (d === 0 ? "ma" : d === 1 ? "holnap" : d > 0 ? `${d} nap múlva` : `${-d} napja lejárt`),
    rabiesNote: "A veszettség elleni oltás évente kötelező (164/2008. FVM rendelet).",
    book: "Időpontot itt foglalhat:",
    contact: "Kérdés esetén keressen minket:",
    footer: (biz: string) => `Ezt az emlékeztetőt a(z) ${biz} küldte, mert kutyája oltási adatait náluk vezetik.`,
    unsubscribe: "Nem kérek több emlékeztetőt",
    subjectOne: (dog: string, what: string, overdue: boolean) => (overdue ? `${dog}: lejárt – ${what}` : `${dog}: hamarosan esedékes – ${what}`),
    subjectMany: (n: number, overdue: boolean) => (overdue ? `${n} lejárt vagy esedékes oltás, kezelés` : `${n} hamarosan esedékes oltás, kezelés`),
  },
  en: {
    hello: (n: string) => (n ? `Dear ${n},` : "Dear dog owner,"),
    intro: (overdue: boolean) =>
      overdue
        ? "This is to let you know that the following vaccination or treatment of your dog has run out or is due soon:"
        : "This is a reminder that the following vaccination or treatment of your dog is due soon:",
    dog: "Dog",
    what: "What",
    due: "Due",
    left: (d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : d > 0 ? `in ${d} days` : `${-d} days overdue`),
    rabiesNote: "In Hungary the rabies vaccination is required every year.",
    book: "Book an appointment:",
    contact: "Questions? Contact us:",
    footer: (biz: string) => `This reminder was sent by ${biz}, who keep your dog's vaccination record.`,
    unsubscribe: "Stop these reminders",
    subjectOne: (dog: string, what: string, overdue: boolean) => (overdue ? `${dog}: overdue – ${what}` : `${dog}: due soon – ${what}`),
    subjectMany: (n: number, overdue: boolean) => (overdue ? `${n} vaccinations or treatments overdue or due` : `${n} vaccinations or treatments due soon`),
  },
};

export interface RenderInput {
  lang: Lang;
  businessName: string;
  clientName: string;
  items: ReminderItem[];
  note: string;
  bookingUrl: string;
  contactEmail: string;
  contactPhone: string;
  unsubscribeUrl: string;
}

function longDate(iso: string, lang: Lang): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(lang === "hu" ? "hu-HU" : "en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function renderReminder(r: RenderInput): { subject: string; html: string; text: string } {
  const t = T[r.lang];
  const overdue = r.items.some((i) => i.daysLeft < 0);
  const label = (i: ReminderItem) => LABELS[r.lang][i.what] + (i.product ? ` (${i.product})` : "");
  const first = r.items[0]!;
  const subject = `${r.businessName}: ${r.items.length === 1 ? t.subjectOne(first.dogName, LABELS[r.lang][first.what], overdue) : t.subjectMany(r.items.length, overdue)}`;
  const rabies = r.items.some((i) => i.what === "rabies");
  const contact = [r.contactPhone, r.contactEmail].filter(Boolean).join(" · ");

  const rows = r.items
    .map(
      (i) => `<tr>
<td style="padding:8px 12px;border-top:1px solid #e5e5e5;font-weight:600">${esc(i.dogName)}</td>
<td style="padding:8px 12px;border-top:1px solid #e5e5e5">${esc(label(i))}</td>
<td style="padding:8px 12px;border-top:1px solid #e5e5e5;white-space:nowrap">${esc(longDate(i.due, r.lang))}<br><span style="color:${i.daysLeft < 0 ? "#b91c1c" : "#666"};font-size:13px">${esc(t.left(i.daysLeft))}</span></td>
</tr>`,
    )
    .join("\n");

  const p = (s: string) => `<p style="margin:0 0 14px">${s}</p>`;
  const html = `<!DOCTYPE html>
<html lang="${r.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f6f6f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border-radius:16px;padding:28px 24px">
<p style="margin:0 0 18px;font-size:13px;color:#666;font-weight:600">${esc(r.businessName)}</p>
${p(esc(t.hello(r.clientName)))}
${p(esc(t.intro(overdue)))}
<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 16px;font-size:14px">
<tr><th align="left" style="padding:0 12px 6px;color:#666;font-weight:500">${t.dog}</th><th align="left" style="padding:0 12px 6px;color:#666;font-weight:500">${t.what}</th><th align="left" style="padding:0 12px 6px;color:#666;font-weight:500">${t.due}</th></tr>
${rows}
</table>
${rabies ? p(`<span style="font-size:13px;color:#666">${esc(t.rabiesNote)}</span>`) : ""}
${r.note ? p(esc(r.note).replace(/\n/g, "<br>")) : ""}
${r.bookingUrl ? p(`${esc(t.book)} <a href="${esc(r.bookingUrl)}" style="color:#1a1a1a;font-weight:600">${esc(r.bookingUrl.replace(/^https?:\/\//, ""))}</a>`) : ""}
${contact ? p(`${esc(t.contact)} ${esc(contact)}`) : ""}
</div>
<p style="margin:16px 8px 0;font-size:12px;color:#888">${esc(t.footer(r.businessName))} <a href="${esc(r.unsubscribeUrl)}" style="color:#888">${esc(t.unsubscribe)}</a></p>
</div></body></html>`;

  const text = [
    t.hello(r.clientName),
    "",
    t.intro(overdue),
    "",
    ...r.items.map((i) => `- ${i.dogName}: ${label(i)} — ${longDate(i.due, r.lang)} (${t.left(i.daysLeft)})`),
    "",
    ...(rabies ? [t.rabiesNote, ""] : []),
    ...(r.note ? [r.note, ""] : []),
    ...(r.bookingUrl ? [`${t.book} ${r.bookingUrl}`] : []),
    ...(contact ? [`${t.contact} ${contact}`] : []),
    "",
    "--",
    t.footer(r.businessName),
    `${t.unsubscribe}: ${r.unsubscribeUrl}`,
  ].join("\n");

  return { subject, html, text };
}
