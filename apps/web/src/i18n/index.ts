import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { AppLocale } from "@wt/shared";
import en from "./en.ts";
import hu from "./hu.ts";

const STORAGE_KEY = "wt.lang";

function initialLanguage(): AppLocale {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "hu" || saved === "en") return saved;
  // Hungarian by default; English only if the browser clearly prefers it.
  return navigator.language?.toLowerCase().startsWith("en") ? "en" : "hu";
}

void i18n.use(initReactI18next).init({
  resources: { hu: { translation: hu }, en: { translation: en } },
  lng: initialLanguage(),
  fallbackLng: "hu",
  interpolation: { escapeValue: false }, // React escapes already
  returnNull: false,
});

document.documentElement.lang = i18n.language;

export function setLanguage(lang: AppLocale) {
  localStorage.setItem(STORAGE_KEY, lang);
  document.documentElement.lang = lang;
  void i18n.changeLanguage(lang);
}

export function currentLanguage(): AppLocale {
  return i18n.language === "en" ? "en" : "hu";
}

/** BCP-47 locale for Intl formatting. */
export function intlLocale(lang: AppLocale = currentLanguage()): string {
  return lang === "en" ? "en-GB" : "hu-HU";
}

export default i18n;
