import i18n from "i18next";

/**
 * Zod issues → { field: message }. A schema message is a code ("invalid_phone",
 * "hologram_required"…) looked up in errors.* then vax.checks.*; anything
 * else reads as "required".
 */
export function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "");
    if (out[k]) continue;
    out[k] = codeText(i.message, k);
  }
  return out;
}

export function codeText(code: string, field = ""): string {
  for (const key of [`errors.${code}`, `vax.checks.${code}`]) if (i18n.exists(key)) return i18n.t(key);
  if (field === "email") return i18n.t("errors.invalid_email");
  return i18n.t("errors.required");
}
