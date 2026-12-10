import { describe, expect, it } from "vitest";
import { adoptionApplicationInputSchema, blankShelterInfo, daysInCare, shelterInfoSchema, toListing } from "../src/shelter.ts";

const dog = { id: "d1", name: "Morzsi", sex: "female", birthDate: "2024-03-01", breed: "keverék", color: "fekete", neutered: true, microchip: "348098100123456" };

describe("shelter", () => {
  it("counts days in care, never negative", () => {
    expect(daysInCare("2026-11-01", "2026-12-10")).toBe(39);
    expect(daysInCare("2026-12-11", "2026-12-10")).toBe(0);
    expect(daysInCare("", "2026-12-10")).toBe(0);
  });

  it("builds a listing with only public fields", () => {
    const info = { ...blankShelterInfo("2026-11-01"), internalNotes: "harap, ha fáj a füle", foundAt: "Fő utca 3.", kennel: "B4" };
    const l = toListing(dog, info, { rabies: "ok", currency: "HUF", status: "available" });
    expect(l).toMatchObject({ dogId: "d1", chipped: true, neutered: true, sex: "female", rabies: "ok" });
    const json = JSON.stringify(l);
    expect(json).not.toContain("harap");
    expect(json).not.toContain("Fő utca");
    expect(json).not.toContain("348098100123456"); // the chip number itself stays private
    expect(json).not.toContain("B4");
  });

  it("validates care details and applications", () => {
    expect(shelterInfoSchema.safeParse(blankShelterInfo("2026-12-10")).success).toBe(true);
    expect(shelterInfoSchema.safeParse({ ...blankShelterInfo("2026-12-10"), adoptionFee: -5 }).success).toBe(false);
    expect(shelterInfoSchema.safeParse({ ...blankShelterInfo("2026-12-10"), photos: Array(9).fill("https://x.hu/a.jpg") }).success).toBe(false);
    const app = { dogId: "d1", name: "Tóth Eszter", email: "eszter@example.com", phone: "+36 30 555 1234", city: "Szeged", home: "flat", otherPets: "", household: "", experience: "", message: "", consent: true };
    expect(adoptionApplicationInputSchema.safeParse(app).success).toBe(true);
    expect(adoptionApplicationInputSchema.safeParse({ ...app, consent: false }).success).toBe(false);
    expect(adoptionApplicationInputSchema.safeParse({ ...app, email: "nope" }).success).toBe(false);
    expect(adoptionApplicationInputSchema.safeParse({ ...app, phone: "abc" }).success).toBe(false);
  });
});
