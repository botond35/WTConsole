/**
 * Verifies Firebase Auth ID tokens (anonymous users included) with Google's
 * public keys, as https://firebase.google.com/docs/auth/admin/verify-id-tokens describes.
 */
import { b64urlJson, unb64 } from "./crypto.ts";
import { HttpError, type Env } from "./env.ts";

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let jwks: { keys: Map<string, CryptoKey>; expires: number } | null = null;

async function publicKey(kid: string): Promise<CryptoKey | undefined> {
  if (!jwks || Date.now() > jwks.expires || !jwks.keys.has(kid)) {
    const res = await fetch(JWKS_URL);
    if (!res.ok) throw new HttpError(503, "jwks_unavailable");
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 3600);
    const body = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] };
    const keys = new Map<string, CryptoKey>();
    for (const k of body.keys) {
      keys.set(k.kid, await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
    }
    jwks = { keys, expires: Date.now() + maxAge * 1000 };
  }
  return jwks.keys.get(kid);
}

export interface Caller {
  uid: string;
  anonymous: boolean;
}

export async function verifyIdToken(req: Request, env: Env): Promise<Caller> {
  const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) throw new HttpError(401, "missing_token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new HttpError(401, "bad_token");
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let claims: { iss?: string; aud?: string; sub?: string; exp?: number; iat?: number; firebase?: { sign_in_provider?: string } };
  try {
    header = b64urlJson(h) as typeof header;
    claims = b64urlJson(p) as typeof claims;
  } catch {
    throw new HttpError(401, "bad_token");
  }

  // The Auth emulator issues unsigned tokens; accept them only when explicitly enabled for local dev.
  const emulator = env.INSECURE_EMULATOR_AUTH === "true" && header.alg === "none";
  if (!emulator) {
    if (header.alg !== "RS256" || !header.kid) throw new HttpError(401, "bad_token");
    const key = await publicKey(header.kid);
    if (!key) throw new HttpError(401, "bad_token");
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64(s), new TextEncoder().encode(`${h}.${p}`));
    if (!ok) throw new HttpError(401, "bad_token");
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    claims.aud !== env.FIREBASE_PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}` ||
    !claims.sub ||
    typeof claims.exp !== "number" ||
    claims.exp < now ||
    (claims.iat ?? 0) > now + 300
  ) {
    throw new HttpError(401, "bad_token");
  }
  return { uid: claims.sub, anonymous: claims.firebase?.sign_in_provider === "anonymous" };
}
