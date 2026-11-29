import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export function NotFound({ title, hint }: { title?: string; hint?: string }) {
  const { t } = useTranslation();
  return (
    <div className="public grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <p className="eyebrow">404</p>
        <h1 className="mt-3 text-[2rem] font-bold tracking-[-0.05em]">{title ?? t("notFound.title")}</h1>
        {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}
        <Link to="/" className="mt-7 inline-flex min-h-[46px] items-center rounded-full bg-leaf px-6 text-sm font-bold text-white dark:text-cream">
          {t("notFound.home")}
        </Link>
      </div>
    </div>
  );
}
