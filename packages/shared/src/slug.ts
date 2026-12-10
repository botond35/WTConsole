/**
 * Public page addresses: walktogether.com/<slug>
 *
 * The slug IS the Firestore document id of `pages/{slug}`, so uniqueness is
 * guaranteed by the database. firestore.rules repeats SLUG_PATTERN and the
 * RESERVED list (between `@reserved-slugs` markers); slug.test.ts keeps them equal.
 */

export const SLUG_MIN = 3;
export const SLUG_MAX = 30;
/**
 * 3–30 chars, a–z 0–9 and inner hyphens, no double hyphen.
 * Written without lookahead because firestore.rules uses RE2.
 */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const DOUBLE_HYPHEN = /--/;

export const RESERVED_SLUGS = [
  "about", "account", "admin", "api", "app", "assets", "auth", "billing", "blog", "book",
  "booking", "bookings", "chip", "console", "contact", "dashboard", "dev", "directory", "docs", "help",
  "home", "invite", "join", "legal", "login", "logout", "mail", "new", "pricing", "privacy",
  "public", "register", "settings", "signin", "signup", "staging", "static", "status", "support",
  "terms", "test", "vaccination", "vax", "walktogether", "wt", "www",
] as const;

export type SlugError = "too_short" | "too_long" | "invalid_chars" | "reserved";

/** "Kutyasétáltató Bt." → "kutyasetaltato-bt" */
export function normalizeSlug(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // á→a, ő→o, ű→u …
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, "");
}

export function validateSlug(slug: string): SlugError | null {
  if (slug.length < SLUG_MIN) return "too_short";
  if (slug.length > SLUG_MAX) return "too_long";
  if (!SLUG_PATTERN.test(slug) || DOUBLE_HYPHEN.test(slug)) return "invalid_chars";
  if ((RESERVED_SLUGS as readonly string[]).includes(slug)) return "reserved";
  return null;
}

/** Alternatives to offer when the preferred slug is taken. */
export function suggestSlugs(name: string, city?: string): string[] {
  const base = normalizeSlug(name);
  if (!base) return [];
  const c = city ? normalizeSlug(city) : "";
  const candidates = [base, c && `${base}-${c}`, `${base}-dog`, `the-${base}`, `${base}-hu`, `${base}-1`]
    .filter((s): s is string => !!s)
    .map((s) => s.slice(0, SLUG_MAX).replace(/-+$/, ""));
  return [...new Set(candidates)].filter((s) => validateSlug(s) === null);
}
