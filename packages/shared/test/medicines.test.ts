import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildLibrary,
  BUILTIN_MEDICINES,
  findMedicine,
  foldText,
  MEDICINE_FORMS,
  medicineInputSchema,
  searchMedicines,
  type MedicineInput,
} from "../src/medicines.ts";
import { suggestNextDue, VACCINES } from "../src/vaccinations.ts";

const rules = readFileSync(fileURLToPath(new URL("../../../firestore.rules", import.meta.url)), "utf8");
const lib = buildLibrary([]);

describe("built-in catalog", () => {
  it("has unique ids and names", () => {
    const ids = BUILTIN_MEDICINES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(BUILTIN_MEDICINES.map((m) => foldText(m.name))).size).toBe(ids.length);
  });

  it("every entry would pass the custom-product schema (same shape as stored products)", () => {
    for (const { id: _id, ...m } of BUILTIN_MEDICINES) {
      const r = medicineInputSchema.safeParse(m);
      expect(r.success, m.name).toBe(true);
    }
  });

  it("covers every vaccine row except 'other'-only gaps, and both treatment kinds", () => {
    for (const v of VACCINES) expect(BUILTIN_MEDICINES.some((m) => m.vaccine === v), v).toBe(true);
    expect(BUILTIN_MEDICINES.some((m) => m.treatments.includes("deworming"))).toBe(true);
    expect(BUILTIN_MEDICINES.some((m) => m.treatments.includes("ectoparasite"))).toBe(true);
  });
});

describe("search", () => {
  it("finds by the first letters, ignoring case", () => {
    expect(searchMedicines(lib, "nobi", { kind: "vaccine" })[0]?.name).toMatch(/^Nobivac/);
    expect(searchMedicines(lib, "BRAV", { kind: "treatment", treatment: "ectoparasite" }).map((m) => m.name)).toContain("Bravecto");
  });

  it("matches ingredients and manufacturers, accents ignored", () => {
    const r = searchMedicines(lib, "fluralaner", null, 20).map((m) => m.name);
    expect(r).toEqual(expect.arrayContaining(["Bravecto", "Bravecto Spot-on"]));
    expect(searchMedicines(lib, "szopornyica", { kind: "vaccine" }).length).toBeGreaterThan(0);
    expect(searchMedicines(lib, "deltametrin")[0]?.name).toBe("Scalibor nyakörv");
    expect(searchMedicines(lib, "nyakorv").map((m) => m.name)).toContain("Seresto nyakörv");
  });

  it("respects the filter: a dewormer is not offered as a vaccine", () => {
    expect(searchMedicines(lib, "drontal", { kind: "vaccine" })).toEqual([]);
    expect(searchMedicines(lib, "nexgard spectra", { kind: "treatment", treatment: "deworming" })[0]?.name).toBe("NexGard Spectra");
    expect(searchMedicines(lib, "nexgard spectra", { kind: "treatment", treatment: "ectoparasite" })[0]?.name).toBe("NexGard Spectra");
    expect(searchMedicines(lib, "bravecto", { kind: "treatment", treatment: "deworming" })).toEqual([]);
  });

  it("ranks exact and prefix name matches first", () => {
    expect(searchMedicines(lib, "nexgard", null)[0]?.name).toBe("NexGard");
    expect(searchMedicines(lib, "rabies", { kind: "vaccine" })[0]?.name).toMatch(/Rabies/);
  });

  it("puts the business's own products first and hides hidden built-ins", () => {
    const own: MedicineInput & { id: string } = {
      id: "x1",
      name: "Nobivac Rabies (rendelői)",
      manufacturer: "MSD Animal Health",
      kind: "vaccine",
      vaccine: "rabies",
      treatments: [],
      form: "injection",
      ingredients: "",
      intervalMonths: 0,
      notes: "",
    };
    const l = buildLibrary([own], ["rabisin"]);
    expect(searchMedicines(l, "nobivac rab", { kind: "vaccine" })[0]?.source).toBe("custom");
    expect(searchMedicines(l, "rabisin")).toEqual([]);
  });

  it("lists everything that fits the filter when nothing is typed", () => {
    expect(searchMedicines(lib, "", { kind: "vaccine" }, 1000).every((m) => m.kind === "vaccine")).toBe(true);
  });

  it("findMedicine matches whole names only", () => {
    expect(findMedicine(lib, "  bravecto ")?.id).toBe("bravecto");
    expect(findMedicine(lib, "brav")).toBeUndefined();
    expect(findMedicine(lib, "")).toBeUndefined();
  });
});

describe("custom product schema", () => {
  const base: MedicineInput = { name: "Saját féreghajtó", manufacturer: "", kind: "treatment", vaccine: "", treatments: ["deworming"], form: "tablet", ingredients: "", intervalMonths: 0, notes: "" };

  it("drops fields the kind does not use", () => {
    const r = medicineInputSchema.parse({ ...base, kind: "vaccine", vaccine: "lepto", treatments: ["deworming"], intervalMonths: 3 });
    expect(r.treatments).toEqual([]);
    expect(r.intervalMonths).toBe(0);
    expect(medicineInputSchema.parse({ ...base, vaccine: "rabies" }).vaccine).toBe("");
  });

  it("requires a vaccine row or at least one treatment", () => {
    expect(medicineInputSchema.safeParse({ ...base, treatments: [] }).success).toBe(false);
    expect(medicineInputSchema.safeParse({ ...base, kind: "vaccine", vaccine: "" }).success).toBe(false);
    expect(medicineInputSchema.safeParse({ ...base, name: "  " }).success).toBe(false);
  });

  it("de-duplicates treatments", () => {
    expect(medicineInputSchema.parse({ ...base, treatments: ["deworming", "deworming"] }).treatments).toEqual(["deworming"]);
  });
});

describe("next due from the product's interval", () => {
  it("uses the product interval when given, else the type default", () => {
    expect(suggestNextDue("ectoparasite", "2026-01-31", 3)).toBe("2026-04-30");
    expect(suggestNextDue("ectoparasite", "2026-01-31")).toBe("2026-02-28");
    expect(suggestNextDue("deworming", "2026-01-15", 0)).toBe("2026-04-15");
  });
});

describe("rules ↔ medicines.ts", () => {
  const block = rules.slice(rules.indexOf("match /medicines/{medicineId}"), rules.indexOf("match /config/medicines"));
  it("allows the same forms", () => {
    const m = block.match(/m\.form in \[([^\]]*)\]/);
    expect([...m![1]!.matchAll(/'(\w+)'/g)].map((x) => x[1])).toEqual([...MEDICINE_FORMS]);
  });
  it("allows the same vaccine rows", () => {
    const m = block.match(/m\.vaccine in \[([^\]]*)\]/);
    expect([...m![1]!.matchAll(/'(\w+)'/g)].map((x) => x[1])).toEqual([...VACCINES]);
  });
});
