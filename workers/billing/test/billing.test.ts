import { describe, expect, it } from "vitest";
import { DEFAULT_TAX_PROFILE } from "@wt/shared";
import { decryptSecret, encryptSecret, hmacSha256Hex } from "../src/crypto.ts";
import { decode, encode } from "../src/firestore.ts";
import { formEncode, fromStripeAmount, toStripeAmount, verifyStripeSignature } from "../src/stripe.ts";
import { buildInvoiceXml, buildPdfXml, buildStornoXml, issueInvoice, SzamlazzError, xmlEscape, type InvoiceInput } from "../src/szamlazz.ts";

const KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i)));

const invoice = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  agentKey: "agent-key-123456789012345",
  profile: { ...DEFAULT_TAX_PROFILE, legalName: "Bodri Kft.", taxNumber: "12345676-1-42", vatMode: "vat", vatRate: 27, bankName: "OTP", bankAccount: "11773016-11111018" },
  buyer: { name: "Kiss & Társa <Bt>", zip: "1011", city: "Budapest", street: "Fő utca 1.", country: "HU", email: "anna@example.com", taxNumber: "" },
  lines: [{ name: "Séta 30 perc", qty: 2, unitAmount: 6350 }],
  currency: "HUF",
  issueDate: "2026-12-08",
  fulfilmentDate: "2026-12-07",
  dueDate: "2026-12-08",
  paid: true,
  paymentMethod: "cash",
  orderNumber: "WT-2026-000012",
  note: "",
  externalId: "biz1-12",
  ...over,
});

/** Element names in document order (ignores the XML declaration). */
const tagsIn = (xml: string, parent: string) => [...(new RegExp(`<${parent}>(.*?)</${parent}>`).exec(xml)?.[1] ?? "").matchAll(/<(\w+)>/g)].map((m) => m[1]);

describe("Számlázz.hu XML", () => {
  it("follows the XSD element order", () => {
    const xml = buildInvoiceXml(invoice());
    expect(tagsIn(xml, "beallitasok")).toEqual(["szamlaagentkulcs", "eszamla", "szamlaLetoltes", "valaszVerzio", "szamlaKulsoAzon"]);
    expect(tagsIn(xml, "fejlec")).toEqual(["keltDatum", "teljesitesDatum", "fizetesiHataridoDatum", "fizmod", "penznem", "szamlaNyelve", "rendelesSzam", "fizetve"]);
    expect(tagsIn(xml, "vevo")).toEqual(["nev", "irsz", "telepules", "cim", "email", "sendEmail", "adoalany"]);
    expect(tagsIn(xml, "tetel")).toEqual(["megnevezes", "mennyiseg", "mennyisegiEgyseg", "nettoEgysegar", "afakulcs", "nettoErtek", "afaErtek", "bruttoErtek"]);
    expect(xml.indexOf("<elado>")).toBeGreaterThan(xml.indexOf("</fejlec>"));
    expect(xml.indexOf("<tetelek>")).toBeGreaterThan(xml.indexOf("</vevo>"));
  });

  it("computes 27 % VAT from gross amounts and escapes text", () => {
    const xml = buildInvoiceXml(invoice());
    expect(xml).toContain("<afakulcs>27</afakulcs><nettoErtek>10000</nettoErtek><afaErtek>2700</afaErtek><bruttoErtek>12700</bruttoErtek>");
    expect(xml).toContain("<nettoEgysegar>5000</nettoEgysegar>");
    expect(xml).toContain("<nev>Kiss &amp; Társa &lt;Bt&gt;</nev>");
    expect(xml).toContain("<adoalany>-1</adoalany>");
    expect(xml).toContain("<penznem>Ft</penznem>");
  });

  it("AAM business, company buyer with tax number", () => {
    const xml = buildInvoiceXml(invoice({ profile: { ...invoice().profile, vatMode: "aam" }, buyer: { ...invoice().buyer, taxNumber: "12345676-1-42" } }));
    expect(xml).toContain("<afakulcs>AAM</afakulcs><nettoErtek>12700</nettoErtek><afaErtek>0</afaErtek>");
    expect(xml).toContain("<adoalany>7</adoalany><adoszam>12345676-1-42</adoszam>");
  });

  it("storno and pdf requests", () => {
    const st = buildStornoXml("k", "E-WT-2026-1", "2026-12-08", "x");
    expect(st).toContain('xmlns="http://www.szamlazz.hu/xmlszamlast"');
    expect(tagsIn(st, "fejlec")).toEqual(["szamlaszam", "keltDatum", "tipus"]);
    const pdf = buildPdfXml("k", "E-WT-2026-1");
    expect(pdf).toMatch(/<szamlaagentkulcs>k<\/szamlaagentkulcs><szamlaszam>E-WT-2026-1<\/szamlaszam><valaszVerzio>1<\/valaszVerzio>/);
  });

  it("reads the invoice number from the response headers and reports errors", async () => {
    const ok = (async () => new Response("", { headers: { szlahu_szamlaszam: "E-WT-2026-7", szlahu_bruttovegosszeg: "12700" } })) as unknown as typeof fetch;
    await expect(issueInvoice(invoice(), ok)).resolves.toMatchObject({ number: "E-WT-2026-7", gross: 12700 });
    const bad = (async () => new Response("err", { headers: { szlahu_error_code: "3", szlahu_error: "Sikertelen+bejelentkez%C3%A9s" } })) as unknown as typeof fetch;
    const err = await issueInvoice(invoice(), bad).catch((e) => e);
    expect(err).toBeInstanceOf(SzamlazzError);
    expect(err.message).toBe("Sikertelen bejelentkezés");
  });

  it("xmlEscape", () => expect(xmlEscape(`a<b>&"'`)).toBe("a&lt;b&gt;&amp;&quot;&apos;"));
});

describe("Stripe helpers", () => {
  it("form-encodes nested params", () => {
    expect(decodeURIComponent(formEncode({ a: 1, line_items: [{ price_data: { currency: "huf" } }], skip: undefined }).toString())).toBe(
      "a=1&line_items[0][price_data][currency]=huf",
    );
  });

  it("HUF goes to Stripe in fillér", () => {
    expect(toStripeAmount(4990, "HUF")).toBe(499000);
    expect(fromStripeAmount(499000, "huf")).toBe(4990);
  });

  it("verifies webhook signatures and rejects tampering/old timestamps", async () => {
    const secret = "whsec_test";
    const payload = '{"id":"evt_1"}';
    const t = 1_800_000_000;
    const sig = await hmacSha256Hex(secret, `${t}.${payload}`);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret, t + 10)).toBe(true);
    expect(await verifyStripeSignature(payload + " ", `t=${t},v1=${sig}`, secret, t + 10)).toBe(false);
    expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, secret, t + 1000)).toBe(false);
    expect(await verifyStripeSignature(payload, null, secret)).toBe(false);
  });
});

describe("Firestore value codec", () => {
  it("round-trips nested data", () => {
    const d = new Date("2026-12-08T10:00:00Z");
    const v = { a: 1, b: 1.5, c: "x", d: null, e: [true, { f: d }] };
    expect(decode(encode(v))).toEqual(v);
    expect(encode(3)).toEqual({ integerValue: "3" });
  });
});

describe("secrets at rest", () => {
  it("encrypts per business and refuses another business's box", async () => {
    const box = await encryptSecret("agent-key", KEY, "bizA");
    expect(box).not.toContain("agent-key");
    expect(await decryptSecret(box, KEY, "bizA")).toBe("agent-key");
    await expect(decryptSecret(box, KEY, "bizB")).rejects.toThrow();
  });
});
