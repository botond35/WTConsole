import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { LOCALES, type AppLocale } from "@wt/shared";
import en from "./en.ts";
import hu from "./hu.ts";

const STORAGE_KEY = "wt.lang";

/** "system" follows the computer's language settings; hu / en is the user's own pick. */
export type LanguagePref = AppLocale | "system";

/**
 * The first language in the computer's / browser's preferred list that we
 * speak (navigator.languages is that list, in order). Anything else gets
 * English, the language most people can read.
 */
export function systemLanguage(): AppLocale {
  const wanted = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of wanted) {
    const base = tag?.toLowerCase().split("-")[0] ?? "";
    if ((LOCALES as readonly string[]).includes(base)) return base as AppLocale;
  }
  return "en";
}

export function languagePref(): LanguagePref {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === "hu" || saved === "en" ? saved : "system";
}

const resolve = (pref: LanguagePref): AppLocale => (pref === "system" ? systemLanguage() : pref);

function apply(lang: AppLocale) {
  document.documentElement.lang = lang;
  if (i18n.language !== lang) void i18n.changeLanguage(lang);
}

void i18n.use(initReactI18next).init({
  resources: { hu: { translation: hu }, en: { translation: en } },
  lng: resolve(languagePref()),
  fallbackLng: "hu",
  interpolation: { escapeValue: false }, // React escapes already
  returnNull: false,
});

document.documentElement.lang = i18n.language;

// Changing the language in the computer's settings takes effect right away, unless the user picked one here.
window.addEventListener("languagechange", () => {
  if (languagePref() === "system") apply(systemLanguage());
});

export function setLanguage(pref: LanguagePref) {
  if (pref === "system") localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, pref);
  apply(resolve(pref));
}

export function currentLanguage(): AppLocale {
  return i18n.language === "en" ? "en" : "hu";
}

/** BCP-47 locale for Intl formatting. */
export function intlLocale(lang: AppLocale = currentLanguage()): string {
  return lang === "en" ? "en-GB" : "hu-HU";
}

export default i18n;
