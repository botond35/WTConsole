import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { languagePref, setLanguage, type LanguagePref } from "../i18n/index.ts";
import { useTheme, type ThemePref } from "../lib/theme.ts";
import { cx } from "../ui/index.tsx";

/** Theme + language switch, used in settings and on public pages. */
export function Prefs({ compact }: { compact?: boolean }) {
  const { t } = useTranslation();
  const [theme, setTheme] = useTheme();
  const themes: { v: ThemePref; icon: typeof Sun; label: string }[] = [
    { v: "system", icon: Monitor, label: t("theme.system") },
    { v: "light", icon: Sun, label: t("theme.light") },
    { v: "dark", icon: Moon, label: t("theme.dark") },
  ];
  return (
    <div className={cx("flex flex-wrap items-center gap-2", compact && "gap-1")}>
      <div role="radiogroup" aria-label={t("theme.label")} className="inline-flex rounded-xl bg-subtle p-1">
        {themes.map(({ v, icon: Icon, label }) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={theme === v}
            title={label}
            onClick={() => setTheme(v)}
            className={cx(
              "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm",
              theme === v ? "bg-surface shadow-sm" : "text-muted",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {!compact && <span>{label}</span>}
          </button>
        ))}
      </div>
      <select
        aria-label={t("language.label")}
        // Read on each render: the language change re-renders this component.
        value={languagePref()}
        onChange={(e) => setLanguage(e.target.value as LanguagePref)}
        className="min-h-9 rounded-xl border border-line bg-surface px-2 text-sm"
      >
        <option value="system">{t("language.system")}</option>
        <option value="hu">Magyar</option>
        <option value="en">English</option>
      </select>
    </div>
  );
}
