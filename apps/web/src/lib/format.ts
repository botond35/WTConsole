import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, formatDateTime, formatMoney, formatTime, type DateStyle } from "@wt/shared";
import { intlLocale } from "../i18n/index.ts";

/** Formatting bound to the current UI language (hu-HU by default). */
export function useFmt(currency = "HUF", timeZone = "Europe/Budapest") {
  const { i18n } = useTranslation();
  const locale = intlLocale(i18n.language === "en" ? "en" : "hu");
  return useMemo(
    () => ({
      locale,
      money: (amount: number | null | undefined) => formatMoney(amount, currency, locale),
      date: (d: string, style: DateStyle = "medium") => formatDate(d, locale, style),
      time: (min: number) => formatTime(min, locale),
      dateTime: (dt: Date) => formatDateTime(dt, locale, timeZone),
    }),
    [locale, currency, timeZone],
  );
}

export function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export function ageInYears(birthDate: string, today = new Date()): number | null {
  if (!birthDate) return null;
  const b = new Date(birthDate + "T12:00:00");
  let y = today.getFullYear() - b.getFullYear();
  if (today.getMonth() < b.getMonth() || (today.getMonth() === b.getMonth() && today.getDate() < b.getDate())) y--;
  return y >= 0 ? y : null;
}
