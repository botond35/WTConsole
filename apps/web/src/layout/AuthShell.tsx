/** Sign-in style page (public/html/login.html): cream background, brand, one white card. */
import { PawPrint } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Prefs } from "./Prefs.tsx";

export function Brand() {
  const { t } = useTranslation();
  return (
    <Link to="/" className="inline-flex items-center gap-[11px] text-[1.05rem] font-extrabold tracking-[-0.04em] text-ink" aria-label={t("brand.name")}>
      <span className="grid size-9 place-items-center rounded-xl bg-leaf text-white dark:text-cream">
        <PawPrint className="size-5" aria-hidden />
      </span>
      {t("brand.console")}
    </Link>
  );
}

export function AuthShell({
  eyebrow,
  title,
  intro,
  children,
  footer,
  wide,
}: {
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="public min-h-dvh">
      <main className={wide ? "mx-auto w-[min(100%-40px,720px)] pb-14 pt-8" : "mx-auto w-[min(100%-40px,480px)] pb-14 pt-8"}>
        <div className="mb-9">
          <Brand />
        </div>
        <section className="rounded-3xl border border-mist bg-paper p-6 shadow-[0_18px_50px_rgb(25_55_46/0.07)] sm:p-10" aria-labelledby="auth-title">
          {eyebrow && <p className="eyebrow mb-2.5">{eyebrow}</p>}
          <h1 id="auth-title" className="mb-2 text-[2.25rem] font-bold leading-tight tracking-[-0.06em]">
            {title}
          </h1>
          {intro && <p className="mb-7 text-hush">{intro}</p>}
          {children}
        </section>
        {footer && <p className="mt-6 text-center text-sm text-hush">{footer}</p>}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-hush">
          <Link to="/" className="hover:text-leaf">
            ← {t("auth.back")}
          </Link>
          <Prefs compact />
        </div>
      </main>
    </div>
  );
}
