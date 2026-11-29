/**
 * Locale-aware formatting + timezone helpers.
 *
 * Defaults are Hungarian (hu-HU, HUF, Europe/Budapest) but every function
 * takes locale/currency/timeZone so a business can switch.
 *
 * Money is always an integer amount of the currency's minor unit as used in
 * practice. HUF has no fillér in circulation, so 12000 means 12 000 Ft.
 */

export const DEFAULT_LOCALE = "hu-HU";
export const DEFAULT_CURRENCY = "HUF";
export const DEFAULT_TIMEZONE = "Europe/Budapest";

/** Number of decimals stored per currency (amounts are integers × 10^-decimals). */
const CURRENCY_DECIMALS: Record<string, number> = { HUF: 0, EUR: 2, USD: 2, GBP: 2, RON: 2, CZK: 2, PLN: 2 };

export function currencyDecimals(currency: string): number {
  return CURRENCY_DECIMALS[currency] ?? 2;
}

export function formatMoney(amount: number | null | undefined, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE): string {
  const decimals = currencyDecimals(currency);
  const value = (amount ?? 0) / 10 ** decimals;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Parse what a user typed ("12 000", "12000 Ft", "12,50") into an integer amount. */
export function parseMoney(input: string, currency = DEFAULT_CURRENCY): number | null {
  const cleaned = input.replace(/[^\d,.-]/g, "").replace(",", ".");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10 ** currencyDecimals(currency));
}

/* ── Calendar dates ("YYYY-MM-DD") in a given time zone ───────────────── */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's calendar date in the business time zone. Never use toISOString() for this (it is UTC). */
export function todayIn(timeZone = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  const p = zonedParts(now, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Minutes since local midnight for `now` in the time zone. */
export function minutesNowIn(timeZone = DEFAULT_TIMEZONE, now: Date = new Date()): number {
  const p = zonedParts(now, timeZone);
  return p.hour * 60 + p.minute;
}

/** Offset (ms) of the zone from UTC at a given instant. Budapest winter = +3 600 000. */
function offsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of a local wall-clock time (date + minutes since midnight) in a zone. */
export function zonedTimeToUtc(date: string, minutes: number, timeZone = DEFAULT_TIMEZONE): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const naive = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  // Two passes resolve DST transitions correctly.
  let guess = naive - offsetMs(new Date(naive), timeZone);
  guess = naive - offsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export function weekdayOf(date: string): Weekday {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(js + 6) % 7]!;
}

/** Monday of the week containing `date`. */
export function startOfWeek(date: string): string {
  return addDays(date, -WEEKDAYS.indexOf(weekdayOf(date)));
}

/** Whole calendar days from `from` to `to` (to − from). */
export function daysBetween(from: string, to: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/* ── Display ──────────────────────────────────────────────────────────── */

export function minutesToHHMM(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

export type DateStyle = "short" | "medium" | "long" | "weekday";

/** Format a calendar date ("YYYY-MM-DD"). hu-HU short → "2026. 11. 27." */
export function formatDate(date: string, locale = DEFAULT_LOCALE, style: DateStyle = "medium"): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const opts: Intl.DateTimeFormatOptions =
    style === "short"
      ? { year: "numeric", month: "2-digit", day: "2-digit" }
      : style === "medium"
        ? { year: "numeric", month: "short", day: "numeric" }
        : style === "long"
          ? { year: "numeric", month: "long", day: "numeric" }
          : { weekday: "long", month: "long", day: "numeric" };
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "UTC" }).format(dt);
}

/** Format an instant in the business zone, e.g. for createdAt timestamps. */
export function formatDateTime(instant: Date, locale = DEFAULT_LOCALE, timeZone = DEFAULT_TIMEZONE): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(instant);
}

export function formatTime(minutes: number, locale = DEFAULT_LOCALE): string {
  const dt = new Date(Date.UTC(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(dt);
}
