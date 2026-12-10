/**
 * Minimal Firestore REST client with service-account (admin) access, so it
 * bypasses security rules. Same as workers/billing/src/firestore.ts plus
 * list(); keep the two in step.
 */
import { signJwtRs256 } from "./crypto.ts";
import type { Env } from "./env.ts";

type Value =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: Value[] } }
  | { mapValue: { fields?: Record<string, Value> } };

export type Data = Record<string, unknown>;

export interface Snapshot<T = Data> {
  exists: boolean;
  data: T;
  updateTime: string | null;
}

export function encode(v: unknown): Value {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (typeof v === "object") {
    return { mapValue: { fields: Object.fromEntries(Object.entries(v as Data).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encode(x)])) } };
  }
  throw new Error(`cannot encode ${typeof v}`);
}

export function decode(v: Value): unknown {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return new Date(v.timestampValue);
  if ("stringValue" in v) return v.stringValue;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(decode);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, decode(x)]));
  return null;
}

let cachedToken: { token: string; expires: number } | null = null;

async function accessToken(env: Env): Promise<string> {
  if (env.FIRESTORE_EMULATOR_HOST) return "owner"; // emulator: admin bypass
  if (cachedToken && Date.now() < cachedToken.expires) return cachedToken.token;
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as { client_email: string; private_key: string };
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signJwtRs256(
    { iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 },
    sa.private_key,
  );
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`google token: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: body.access_token, expires: Date.now() + (body.expires_in - 120) * 1000 };
  return body.access_token;
}

export class Firestore {
  constructor(private env: Env) {}

  private base(): string {
    const host = this.env.FIRESTORE_EMULATOR_HOST ? `http://${this.env.FIRESTORE_EMULATOR_HOST}` : "https://firestore.googleapis.com";
    return `${host}/v1/projects/${this.env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  }

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    return fetch(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${await accessToken(this.env)}`, "content-type": "application/json" } });
  }

  async get<T = Data>(path: string): Promise<Snapshot<T>> {
    const res = await this.call(`${this.base()}/${path}`);
    if (res.status === 404) return { exists: false, data: {} as T, updateTime: null };
    if (!res.ok) throw new Error(`firestore get ${path}: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { fields?: Record<string, Value>; updateTime: string };
    return { exists: true, data: decode({ mapValue: { fields: body.fields ?? {} } }) as T, updateTime: body.updateTime };
  }

  /**
   * Set the given top-level fields (others stay). Preconditions:
   *  exists: true → document must exist; false → must not exist (create)
   *  updateTime   → compare-and-set against the time read earlier
   * Returns false when the precondition failed.
   */
  async patch(path: string, fields: Data, pre: { exists?: boolean; updateTime?: string } = {}): Promise<boolean> {
    const qs = new URLSearchParams();
    for (const k of Object.keys(fields)) qs.append("updateMask.fieldPaths", k.includes(".") ? k.split(".").map(quoteField).join(".") : quoteField(k));
    if (pre.exists !== undefined) qs.set("currentDocument.exists", String(pre.exists));
    if (pre.updateTime) qs.set("currentDocument.updateTime", pre.updateTime);

    // Dotted keys ("invoice.status") are field paths: nest them in the body.
    const nested: Data = {};
    for (const [k, v] of Object.entries(fields)) {
      const segs = k.split(".");
      let o = nested;
      for (const s of segs.slice(0, -1)) o = (o[s] ??= {}) as Data;
      o[segs.at(-1)!] = v;
    }
    const res = await this.call(`${this.base()}/${path}?${qs}`, {
      method: "PATCH",
      body: JSON.stringify({ fields: (encode(nested) as { mapValue: { fields: Record<string, Value> } }).mapValue.fields }),
    });
    if (res.status === 400 || res.status === 404 || res.status === 409 || res.status === 412) {
      const text = await res.text();
      if (/FAILED_PRECONDITION|NOT_FOUND|ALREADY_EXISTS|ABORTED/.test(text)) return false;
      throw new Error(`firestore patch ${path}: ${res.status} ${text}`);
    }
    if (!res.ok) throw new Error(`firestore patch ${path}: ${res.status} ${await res.text()}`);
    return true;
  }

  /** Every document of a collection (paged), with its id. */
  async list<T = Data>(collectionPath: string): Promise<(Snapshot<T> & { id: string })[]> {
    const out: (Snapshot<T> & { id: string })[] = [];
    let pageToken = "";
    do {
      const qs = new URLSearchParams({ pageSize: "300" });
      if (pageToken) qs.set("pageToken", pageToken);
      const res = await this.call(`${this.base()}/${collectionPath}?${qs}`);
      if (!res.ok) throw new Error(`firestore list ${collectionPath}: ${res.status} ${await res.text()}`);
      const body = (await res.json()) as { documents?: { name: string; fields?: Record<string, Value>; updateTime: string }[]; nextPageToken?: string };
      for (const d of body.documents ?? [])
        out.push({ id: d.name.split("/").at(-1)!, exists: true, data: decode({ mapValue: { fields: d.fields ?? {} } }) as T, updateTime: d.updateTime });
      pageToken = body.nextPageToken ?? "";
    } while (pageToken);
    return out;
  }
}

function quoteField(k: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : "`" + k.replace(/[`\\]/g, "\\$&") + "`";
}
