/**
 * Landing page — the design and structure of public/html/main.html:
 * header, hero with photo, "why the Console" cards, providers panel with a
 * quote, photo stories, call to action, footer. Texts come from i18n.
 */
import { Handshake, Search, Store } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router";
import { isRealUser, useAuth } from "../auth/AuthProvider.tsx";
import { Brand } from "../layout/AuthShell.tsx";
import { Prefs } from "../layout/Prefs.tsx";

const shell = "mx-auto w-[min(1120px,calc(100%-48px))] max-[760px]:w-[min(100%-36px,560px)]";
const btn =
  "inline-flex min-h-[46px] items-center justify-center rounded-full border border-leaf bg-leaf px-[21px] text-[0.92rem] font-bold text-white transition hover:-translate-y-0.5 hover:bg-leaf-dark dark:text-cream";
const btnOutline =
  "inline-flex min-h-[46px] items-center justify-center rounded-full border border-leaf px-[21px] text-[0.92rem] font-bold text-leaf transition hover:-translate-y-0.5 hover:bg-sage";

export function Landing() {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (isRealUser(user)) return <Navigate to="/console" replace />;

  const benefits = [
    { icon: Store, title: t("landing.b1Title"), body: t("landing.b1Body") },
    { icon: Search, title: t("landing.b2Title"), body: t("landing.b2Body") },
    { icon: Handshake, title: t("landing.b3Title"), body: t("landing.b3Body") },
  ];
  const memories = [
    { src: "/img/moring.jpg", label: t("landing.m1"), bg: "from-[#bed4aa] to-[#6e956e]" },
    { src: "/img/rain.jpg", label: t("landing.m2"), bg: "from-[#e8cc9c] to-[#b27b54]" },
    { src: "/img/vet.jpg", label: t("landing.m3"), bg: "from-[#b8d5d5] to-[#618a82]" },
  ];

  return (
    <div className="public min-h-dvh scroll-smooth leading-[1.6]">
      <header className={`${shell} flex h-[82px] items-center justify-between gap-6 max-[760px]:h-[72px]`}>
        <Brand />
        <nav aria-label={t("landing.navLabel")} className="max-[760px]:hidden">
          <ul className="flex gap-8 text-[0.92rem] text-hush">
            <li>
              <a href="#home" className="hover:text-leaf">
                {t("landing.navHome")}
              </a>
            </li>
            <li>
              <a href="#app" className="hover:text-leaf">
                {t("landing.navWhy")}
              </a>
            </li>
            <li>
              <a href="#community" className="hover:text-leaf">
                {t("landing.navProviders")}
              </a>
            </li>
            <li>
              <a href="#stories" className="hover:text-leaf">
                {t("landing.navStories")}
              </a>
            </li>
          </ul>
        </nav>
        <Link to="/login" className={btnOutline}>
          {t("landing.signIn")}
        </Link>
      </header>

      <main>
        {/* hero */}
        <section
          id="home"
          aria-labelledby="hero-title"
          className={`${shell} grid grid-cols-[1.02fr_0.98fr] items-center gap-16 pb-[88px] pt-16 max-[760px]:grid-cols-1 max-[760px]:gap-[38px] max-[760px]:pb-16 max-[760px]:pt-[50px]`}
        >
          <div>
            <p className="eyebrow mb-[17px]">{t("landing.eyebrow")}</p>
            <h1 id="hero-title" className="mb-5 max-w-[600px] text-[clamp(3rem,6vw,5.3rem)] font-bold leading-[0.99] tracking-[-0.075em]">
              {t("landing.heroA")} <span className="text-leaf">{t("landing.heroB")}</span>
            </h1>
            <p className="mb-[29px] max-w-[475px] text-[1.1rem] text-hush">{t("landing.heroCopy")}</p>
            <div className="flex flex-wrap items-center gap-3.5">
              <Link to="/signup" className={btn}>
                {t("landing.cta")}&nbsp;→
              </Link>
              <a href="#app" className={btnOutline}>
                {t("landing.how")}
              </a>
            </div>
            <div className="mt-[30px] flex items-center gap-3 text-[0.83rem] text-hush">
              <div className="flex pl-[7px]" aria-hidden>
                {[
                  ["J", "#e8c1a0"],
                  ["M", "#b6d2b9"],
                  ["A", "#e7d28f"],
                  ["+", "#c5b7d8"],
                ].map(([l, c]) => (
                  <span key={l} className="-ml-[7px] grid size-[31px] place-items-center rounded-full border-2 border-cream text-[0.76rem] text-[#19372e]" style={{ background: c }}>
                    {l}
                  </span>
                ))}
              </div>
              <span>{t("landing.proof")}</span>
            </div>
          </div>
          <div className="relative min-h-[425px] overflow-hidden rounded-[34px] bg-[#c9dfbf] max-[760px]:min-h-[330px]">
            <img src="/img/dogwalking.jpg" alt={t("landing.heroAlt")} className="absolute inset-0 size-full object-cover" />
            <span aria-hidden className="pointer-events-none absolute -right-[70px] -top-[90px] size-[340px] rounded-full border border-[rgb(25_55_46/0.18)]" />
            <span aria-hidden className="pointer-events-none absolute -bottom-[155px] right-[34px] size-[380px] rounded-full border border-[rgb(25_55_46/0.2)]" />
            <span className="absolute left-[25px] top-[25px] z-[2] rounded-full border border-white/55 bg-white/70 px-3.5 py-[9px] text-[0.8rem] font-bold text-[#19372e] backdrop-blur-md">
              {t("landing.artLabel")}
            </span>
          </div>
        </section>

        {/* why the console */}
        <section id="app" aria-labelledby="app-title" className={`${shell} scroll-mt-4 py-[76px]`}>
          <div className="mb-9 max-w-[610px]">
            <p className="eyebrow mb-[17px]">{t("landing.providersEyebrow")}</p>
            <h2 id="app-title" className="mb-3 text-[clamp(2rem,4vw,3rem)] font-bold leading-[1.08] tracking-[-0.055em]">
              {t("landing.whyTitle")}
            </h2>
            <p className="text-hush">{t("landing.whyBody")}</p>
          </div>
          <div className="grid grid-cols-3 gap-[18px] max-[760px]:grid-cols-1">
            {benefits.map((b) => (
              <article key={b.title} className="min-h-[215px] rounded-[20px] border border-mist bg-paper p-[27px] max-[760px]:min-h-0">
                <span className="mb-[22px] grid size-[45px] place-items-center rounded-[14px] bg-moss">
                  <b.icon className="size-5" aria-hidden />
                </span>
                <h3 className="mb-2 text-[1.05rem] font-bold">{b.title}</h3>
                <p className="text-[0.92rem] text-hush">{b.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* providers */}
        <section id="community" aria-labelledby="community-title" className={`${shell} scroll-mt-4 py-[76px]`}>
          <div className="grid grid-cols-[0.9fr_1.1fr] items-center gap-16 rounded-[28px] bg-sage p-16 max-[760px]:grid-cols-1 max-[760px]:gap-7 max-[760px]:px-6 max-[760px]:py-[30px]">
            <div>
              <p className="eyebrow mb-[17px]">{t("landing.providersEyebrow")}</p>
              <h2 id="community-title" className="mb-[15px] text-[clamp(2rem,4vw,3rem)] font-bold leading-[1.08] tracking-[-0.055em]">
                {t("landing.providersTitle")}
              </h2>
              <p className="mb-[23px] text-hush">{t("landing.providersBody")}</p>
              <Link to="/signup" className="font-bold hover:text-leaf">
                {t("landing.register")}&nbsp; →
              </Link>
            </div>
            <figure className="rounded-[20px] bg-paper p-[30px] shadow-[0_14px_40px_rgb(25_55_46/0.06)]">
              <blockquote className="mb-[22px] text-[1.2rem] font-semibold leading-[1.55]">“{t("landing.quote")}”</blockquote>
              <figcaption className="flex items-center gap-3 text-[0.85rem] text-hush">
                <span aria-hidden className="grid size-[42px] place-items-center rounded-full bg-[#e7c7a6] text-[#19372e]">
                  S
                </span>
                <span>
                  <strong className="block text-ink">Sam R.</strong>
                  {t("landing.quoteRole")}
                </span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* stories */}
        <section id="stories" aria-labelledby="stories-title" className={`${shell} scroll-mt-4 pb-[90px] pt-[76px]`}>
          <div className="mb-9 max-w-[610px]">
            <p className="eyebrow mb-[17px]">{t("landing.storiesEyebrow")}</p>
            <h2 id="stories-title" className="mb-3 text-[clamp(2rem,4vw,3rem)] font-bold leading-[1.08] tracking-[-0.055em]">
              {t("landing.storiesTitle")}
            </h2>
            <p className="text-hush">{t("landing.storiesBody")}</p>
          </div>
          <div className="grid grid-cols-[1.15fr_0.85fr_0.85fr] gap-4 max-[760px]:grid-cols-2">
            {memories.map((m, i) => (
              <figure
                key={m.src}
                className={`relative flex min-h-[230px] items-end overflow-hidden rounded-[20px] bg-gradient-to-br p-[22px] max-[760px]:min-h-[180px] ${m.bg} ${i === 0 ? "max-[760px]:col-span-2" : ""}`}
              >
                <img src={m.src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent to-60%" />
                <figcaption className="relative text-base font-bold text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.2)]">{m.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        {/* call to action */}
        <section
          aria-labelledby="cta-title"
          className={`${shell} mb-[70px] flex items-center justify-between gap-6 rounded-3xl bg-[#19372e] px-[46px] py-10 text-white max-[760px]:flex-col max-[760px]:items-start max-[760px]:px-[25px] max-[760px]:py-[30px] dark:bg-[#1f3029]`}
        >
          <div>
            <h2 id="cta-title" className="mb-1.5 text-[clamp(1.6rem,3vw,2.3rem)] font-bold tracking-[-0.04em]">
              {t("landing.ctaTitle")}
            </h2>
            <p className="text-[#c5d2ca]">{t("landing.ctaBody")}</p>
          </div>
          <Link
            to="/signup"
            className="inline-flex min-h-[46px] shrink-0 items-center rounded-full border border-lime bg-lime px-[21px] text-[0.92rem] font-bold text-[#19372e] transition hover:-translate-y-0.5"
          >
            {t("landing.ctaButton")}&nbsp; →
          </Link>
        </section>
      </main>

      <footer className={`${shell} flex justify-between gap-5 border-t border-mist pb-8 pt-[25px] text-[0.85rem] text-hush max-[760px]:flex-col`}>
        <span>
          © {new Date().getFullYear()} {t("brand.name")}. {t("landing.footer")}
        </span>
        <div className="flex flex-wrap items-center gap-5">
          <a href="#app" className="hover:text-leaf">
            {t("landing.about")}
          </a>
          <Link to="/login" className="hover:text-leaf">
            {t("landing.signIn")}
          </Link>
          <Prefs compact />
        </div>
      </footer>
    </div>
  );
}
