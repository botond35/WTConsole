import { describe, expect, it } from "vitest";
import {
  effectivePlan,
  formatHuTaxNumber,
  invoiceBuyerSchema,
  isHuTaxNumber,
  monthlyTaxSummary,
  planAllows,
  taxLine,
  taxProfileSchema,
  taxTotals,
  DEFAULT_TAX_PROFILE,
} from "../src/billing.ts";
import { pageBlockSchema, safeUrl } from "../src/schemas.ts";

describe("Hungarian tax number", () => {
  it("accepts a number with a correct check digit", () => {
    expect(isHuTaxNumber("12345676-1-42")).toBe(true);
  });
  it("rejects a wrong check digit, VAT code or format", () => {
    expect(isHuTaxNumber("12345678-1-42")).toBe(false);
    expect(isHuTaxNumber("12345676-9-42")).toBe(false);
    expect(isHuTaxNumber("1234567614")).toBe(false);
  });
  it("formats bare digits", () => {
    expect(formatHuTaxNumber("12345676142")).toBe("12345676-1-42");
  });
});

describe("VAT maths", () => {
  const vat27 = { vatMode: "vat" as const, vatRate: 27 as const };
  const aam = { vatMode: "aam" as const, vatRate: 27 as const };

  it("splits a gross amount so net + vat === gross", () => {
    const t = taxLine(1, 12700, vat27);
    expect(t).toMatchObject({ net: 10000, vat: 2700, gross: 12700, vatKey: "27" });
    for (const g of [1, 99, 3333, 4990, 100001]) {
      const x = taxLine(3, g, vat27);
      expect(x.net + x.vat).toBe(3 * g);
    }
  });

  it("AAM (alanyi adómentes) has no VAT", () => {
    expect(taxLine(2, 3000, aam)).toMatchObject({ net: 6000, vat: 0, gross: 6000, vatKey: "AAM" });
  });

  it("totals add up per line", () => {
    expect(taxTotals([{ qty: 1, unitAmount: 12700 }, { qty: 2, unitAmount: 1270 }], vat27)).toEqual({ net: 12000, vat: 3240, gross: 15240 });
  });

  it("monthly summary skips void receipts and prefers issued invoice amounts", () => {
    const rows = monthlyTaxSummary(
      [
        { issueDate: "2026-11-03", status: "paid", lines: [{ qty: 1, unitAmount: 12700 }] },
        { issueDate: "2026-11-04", status: "void", lines: [{ qty: 1, unitAmount: 99999 }] },
        { issueDate: "2026-11-05", status: "issued", lines: [{ qty: 1, unitAmount: 1 }], invoice: { status: "issued", net: 100, vat: 27, gross: 127 } },
        { issueDate: "2026-12-01", status: "paid", lines: [{ qty: 1, unitAmount: 1270 }] },
      ],
      vat27,
    );
    expect(rows).toEqual([
      { month: "2026-12", count: 1, invoiced: 0, net: 1000, vat: 270, gross: 1270, paidGross: 1270 },
      { month: "2026-11", count: 2, invoiced: 1, net: 10100, vat: 2727, gross: 12827, paidGross: 12700 },
    ]);
  });
});

describe("plans", () => {
  it("a lapsed subscription falls back to free", () => {
    expect(effectivePlan({ plan: "pro", status: "active" })).toBe("pro");
    expect(effectivePlan({ plan: "pro", status: "trialing" })).toBe("pro");
    expect(effectivePlan({ plan: "pro", status: "canceled" })).toBe("free");
    expect(effectivePlan(null)).toBe("free");
  });
  it("features follow the plan", () => {
    expect(planAllows("free", "taxInvoices")).toBe(false);
    expect(planAllows("pro", "taxInvoices")).toBe(true);
    expect(planAllows("pro", "team")).toBe(false);
    expect(planAllows("team", "team")).toBe(true);
  });
});

describe("schemas", () => {
  it("tax profile validates tax number, EU VAT and bank account", () => {
    const ok = { ...DEFAULT_TAX_PROFILE, legalName: "Bodri Kft.", taxNumber: "12345676-1-42", euVatNumber: "HU12345676", bankAccount: "11773016-11111018" };
    expect(taxProfileSchema.safeParse(ok).success).toBe(true);
    expect(taxProfileSchema.safeParse({ ...ok, taxNumber: "12345678-1-42" }).success).toBe(false);
    expect(taxProfileSchema.safeParse({ ...ok, bankAccount: "123" }).success).toBe(false);
  });
  it("a private buyer needs no tax number but needs an address", () => {
    const b = { name: "Kiss Anna", zip: "1011", city: "Budapest", street: "Fő utca 1.", country: "HU", email: "", taxNumber: "" };
    expect(invoiceBuyerSchema.safeParse(b).success).toBe(true);
    expect(invoiceBuyerSchema.safeParse({ ...b, street: "" }).success).toBe(false);
  });
  it("new page blocks parse", () => {
    expect(pageBlockSchema.safeParse({ type: "faq", id: "a1", style: "tinted", title: "GYIK", items: [{ q: "?", a: "!" }] }).success).toBe(true);
    expect(pageBlockSchema.safeParse({ type: "cta", title: "", body: "", buttonLabel: "Go", target: "booking" }).success).toBe(true);
  });
  it("safeUrl blocks script URLs", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("https://example.com/x")).toBe("https://example.com/x");
    expect(safeUrl("tel:+3630123")).toBe("tel:+3630123");
    expect(safeUrl("#booking")).toBe("#booking");
  });
});
