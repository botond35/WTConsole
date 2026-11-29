const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Unguessable token (default 24 chars ≈ 142 bits) for invitations and share links. */
export function randomToken(length = 24): string {
  const out: string[] = [];
  // Rejection sampling avoids modulo bias: 248 = 4 * 62.
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b < 248 && out.length < length) out.push(ALPHABET[b % 62]!);
    }
  }
  return out.join("");
}
