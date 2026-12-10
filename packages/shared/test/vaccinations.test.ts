import { describe, expect, it } from "vitest";
import {
  addMonths,
  bookInputSchema,
  buildIcs,
  checkMicrochip,
  checkVaccination,
  dogInputSchema,
  dogVaxSummary,
  dueItems,
  entryStatus,
  suggestNextDue,
  suggestValidUntil,
  treatmentInputSchema,
  vaccinationInputSchema,
  type DogInput,
  type TreatmentInput,
  type VaccinationInput,
} from "../src/index.ts";

const vax: VaccinationInput = {
  dogId: "d1",
  vaccine: "rabies",
  product: "Nobivac Rabies",
  manufacturer: "MSD",
  batchNumber: "A123",
  productExpiry: "2027-06-01",
  date: "2026-01-10",
  validUntil: "2027-01-10",
  hologramNo: "HU12345678",
  vetName: "Dr. Kovács Anna",
  vetLicense: "1234",
  notes: "",
};

const worm: TreatmentInput = {
  dogId: "d1",
  type: "deworming",
  date: "2026-01-01",
  product: "Milbemax",
  dosage: "1 tabletta",
  nextDue: "2026-04-01",
  vetName: "",
  notes: "",
};

const dog: DogInput = {
  clientId: null,
  name: "Bodri",
  breed: "Puli",
  breedType: "pedigree",
  sex: "male",
  birthDate: "2022-04-01",
  weightKg: 12,
  color: "fekete",
  markings: "",
  microchip: "348098100123456",
  chipDate: "2022-06-01",
  chipLocation: "bal nyakoldal",
  passportNo: "",
  neutered: true,
  neuteredDate: "2023-01-10",
  notes: "",
  status: "active",
};

describe("microchip", () => {
  it("needs exactly 15 digits and a real ISO 11784 prefix", () => {
    expect(checkMicrochip("348098100123456")).toEqual({ ok: true, origin: "hu" });
    expect(checkMicrochip("276098100123456")).toEqual({ ok: true, origin: "country" });
    expect(checkMicrochip("981098100123456")).toEqual({ ok: true, origin: "manufacturer" });
    expect(checkMicrochip("34809810012345")).toEqual({ ok: false, reason: "microchip_15_digits" });
    expect(checkMicrochip("34809810012345a")).toEqual({ ok: false, reason: "microchip_15_digits" });
    expect(checkMicrochip("999000000000001")).toEqual({ ok: false, reason: "microchip_prefix" });
    expect(checkMicrochip("000123456789012")).toEqual({ ok: false, reason: "microchip_prefix" });
  });
});

describe("dogInputSchema", () => {
  it("accepts a full record and strips spaces from the chip", () => {
    const r = dogInputSchema.safeParse({ ...dog, microchip: "348 0981 0012 3456", passportNo: "hu 0123456" });
    expect(r.success && r.data.microchip).toBe("348098100123456");
    expect(r.success && r.data.passportNo).toBe("HU0123456");
  });
  it("refuses inconsistent dates and flags", () => {
    expect(dogInputSchema.safeParse({ ...dog, neutered: false }).success).toBe(false);
    expect(dogInputSchema.safeParse({ ...dog, microchip: "", chipLocation: "" }).success).toBe(false);
    expect(dogInputSchema.safeParse({ ...dog, chipDate: "2021-01-01" }).success).toBe(false);
    expect(dogInputSchema.safeParse({ ...dog, microchip: "999000000000001" }).success).toBe(false);
  });
});

describe("bookInputSchema", () => {
  it("normalises the serial and checks the vet's chamber number", () => {
    const base = { serial: "a 1234567", issuedAt: "2022-06-01", issuerName: "Dr. Kovács", issuerLicense: "1234", clinicName: "", status: "transcribed" };
    const r = bookInputSchema.safeParse(base);
    expect(r.success && r.data.serial).toBe("A1234567");
    expect(bookInputSchema.safeParse({ ...base, serial: "12" }).success).toBe(false);
    expect(bookInputSchema.safeParse({ ...base, issuerLicense: "" }).success).toBe(false);
  });
});

describe("addMonths", () => {
  it("clamps to the end of shorter months and rolls over years", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
  });
});

describe("expiry suggestions", () => {
  it("first rabies shot: 6 months, later ones: a year", () => {
    expect(suggestValidUntil("rabies", "2026-03-01", 0)).toBe("2026-09-01");
    expect(suggestValidUntil("rabies", "2026-03-01", 1)).toBe("2027-03-01");
    expect(suggestValidUntil("combined", "2026-03-01", 0)).toBe("2027-03-01");
    expect(suggestValidUntil("rabies", "", 1)).toBe("");
  });
  it("treatments: deworming 3 months, ectoparasites 1, allergy none", () => {
    expect(suggestNextDue("deworming", "2026-03-01")).toBe("2026-06-01");
    expect(suggestNextDue("ectoparasite", "2026-03-01")).toBe("2026-04-01");
    expect(suggestNextDue("allergy", "2026-03-01")).toBe("");
  });
});

describe("vaccinationInputSchema", () => {
  it("accepts a normal rabies entry", () => {
    expect(vaccinationInputSchema.safeParse(vax).success).toBe(true);
  });
  it("rabies needs the hologram sticker; other vaccines do not", () => {
    expect(vaccinationInputSchema.safeParse({ ...vax, hologramNo: "" }).success).toBe(false);
    expect(vaccinationInputSchema.safeParse({ ...vax, vaccine: "combined", hologramNo: "" }).success).toBe(true);
  });
  it("refuses: valid-until not after the date, an expired vial, no batch, no vet number", () => {
    expect(vaccinationInputSchema.safeParse({ ...vax, validUntil: vax.date }).success).toBe(false);
    expect(vaccinationInputSchema.safeParse({ ...vax, productExpiry: "2025-12-31" }).success).toBe(false);
    expect(vaccinationInputSchema.safeParse({ ...vax, batchNumber: "" }).success).toBe(false);
    expect(vaccinationInputSchema.safeParse({ ...vax, vetLicense: "" }).success).toBe(false);
  });
});

describe("checkVaccination (needs the dog)", () => {
  const facts = { birthDate: "2025-11-01", microchip: "348098100123456", chipDate: "2025-12-01" };
  it("blocks future dates and dates before birth", () => {
    expect(checkVaccination({ ...vax, date: "2026-02-01" }, facts, "2026-01-15").errors).toEqual([{ field: "date", code: "date_in_future" }]);
    expect(checkVaccination({ ...vax, date: "2025-10-01" }, facts, "2026-01-15").errors[0]?.code).toBe("before_birth");
  });
  it("warns about rabies before 3 months of age or without a chip", () => {
    expect(checkVaccination({ ...vax, date: "2026-01-10" }, facts, "2026-01-15").warnings.map((w) => w.code)).toEqual(["rabies_too_young"]);
    expect(checkVaccination(vax, { ...facts, birthDate: "", microchip: "" }, "2026-01-15").warnings.map((w) => w.code)).toEqual(["rabies_without_chip"]);
  });
});

describe("treatmentInputSchema", () => {
  it("accepts deworming; refuses an allergy with a due date", () => {
    expect(treatmentInputSchema.safeParse(worm).success).toBe(true);
    expect(treatmentInputSchema.safeParse({ ...worm, type: "allergy", nextDue: "2026-05-01" }).success).toBe(false);
    expect(treatmentInputSchema.safeParse({ ...worm, product: "" }).success).toBe(false);
  });
});

describe("status & reminders", () => {
  it("entryStatus: overdue / due soon (30 days) / ok", () => {
    expect(entryStatus("2026-06-01", "2026-06-02")).toBe("overdue");
    expect(entryStatus("2026-06-30", "2026-06-01")).toBe("due_soon");
    expect(entryStatus("2026-08-01", "2026-06-01")).toBe("ok");
  });

  it("a newer shot replaces the expired one; the worst current item decides", () => {
    const old = { ...vax, date: "2024-01-10", validUntil: "2025-01-10" };
    expect(dogVaxSummary([old, vax], [], "2026-06-01")).toEqual({ status: "ok", nextDue: "2027-01-10", rabies: "ok" });
    expect(dogVaxSummary([vax], [worm], "2026-06-01")).toEqual({ status: "overdue", nextDue: "2026-04-01", rabies: "ok" });
    expect(dogVaxSummary([], [], "2026-06-01")).toEqual({ status: "none", nextDue: "", rabies: "none" });
  });

  it("dueItems lists what is in force, soonest first; no reminder without a due date", () => {
    const allergy: TreatmentInput = { ...worm, type: "allergy", product: "penicillin", nextDue: "" };
    const items = dueItems([vax], [worm, allergy], "2026-01-15");
    expect(items.map((i) => i.series)).toEqual(["treat:deworming", "vax:rabies"]);
  });

  it("buildIcs makes an all-day event with a reminder a week before", () => {
    const ics = buildIcs([{ uid: "x@wt", date: "2027-01-10", title: "Bodri: veszettség, oltás" }], new Date("2026-01-01T00:00:00Z"));
    expect(ics).toContain("DTSTART;VALUE=DATE:20270110");
    expect(ics).toContain("DTEND;VALUE=DATE:20270111");
    expect(ics).toContain("TRIGGER:-P7D");
    expect(ics).toContain("SUMMARY:Bodri: veszettség\\, oltás");
  });
});
