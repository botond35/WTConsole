/** Minimal Stripe REST client (form-encoded) + webhook signature check. No SDK, so it runs on Workers as-is. */
import { hmacSha256Hex, safeEqual } from "./crypto.ts";

type Params = Record<string, unknown>;

/** { a: { b: [ {c: 1} ] } } → a[b][0][c]=1, the encoding Stripe expects. */
export function formEncode(params: Params, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === "object" ? formEncode(item as Params, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(item))));
    else if (typeof v === "object") formEncode(v as Params, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export class StripeError extends Error {
  constructor(
    public status: number,
    public body: unknown,
  ) {
    super(`stripe ${status}: ${JSON.stringify(body)}`);
  }
}

export class Stripe {
  constructor(private secretKey: string) {}

  async call<T = Record<string, unknown>>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    params: Params = {},
    opts: { account?: string; idempotencyKey?: string } = {},
  ): Promise<T> {
    const body = formEncode(params).toString();
    const headers: Record<string, string> = { authorization: `Bearer ${this.secretKey}` };
    if (opts.account) headers["stripe-account"] = opts.account;
    if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
    let url = `https://api.stripe.com/v1${path}`;
    let init: RequestInit = { method, headers };
    if (method === "GET") url += body ? `?${body}` : "";
    else init = { ...init, headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, body };
    const res = await fetch(url, init);
    const json = (await res.json()) as T;
    if (!res.ok) throw new StripeError(res.status, json);
    return json;
  }
}

/** Stripe uses minor units; HUF is two-decimal at Stripe (amounts must be whole forints ×100). */
export function toStripeAmount(amount: number, currency: string): number {
  const zeroDecimal = ["JPY", "KRW", "VND", "CLP", "ISK", "XOF", "XAF", "UGX", "PYG", "RWF"];
  return zeroDecimal.includes(currency.toUpperCase()) ? Math.round(amount) : Math.round(amount * 100);
}

export function fromStripeAmount(amount: number, currency: string): number {
  return toStripeAmount(1, currency) === 1 ? amount : Math.round(amount / 100);
}

/**
 * Verify the Stripe-Signature header (v1 scheme, 5-minute tolerance).
 * https://docs.stripe.com/webhooks#verify-manually
 */
export async function verifyStripeSignature(payload: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(nowSec - Number(t)) > 300) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${payload}`);
  return sigs.some((s) => safeEqual(s, expected));
}
