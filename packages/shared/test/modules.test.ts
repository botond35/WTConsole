import { describe, expect, it } from "vitest";
import { effectiveModules, modulesAfterTypeChange, modulesFor } from "../src/businessTypes.ts";

describe("business type modules", () => {
  it("turns on the type's own module", () => {
    expect(modulesFor("kennel").boarding).toBe(true);
    expect(modulesFor("groomer").grooming).toBe(true);
    expect(modulesFor("trainer").training).toBe(true);
    expect(modulesFor("sitter").sitting).toBe(true);
    expect(modulesFor("vet").boarding).toBe(false);
  });

  it("fills in modules a business stored before they existed", () => {
    const old = { ...modulesFor("groomer") } as Record<string, boolean>;
    delete old.grooming;
    delete old.boarding;
    const m = effectiveModules("groomer", old);
    expect(m.grooming).toBe(true);
    expect(m.boarding).toBe(false);
  });

  it("keeps a module the owner switched off", () => {
    expect(effectiveModules("kennel", { ...modulesFor("kennel"), boarding: false }).boarding).toBe(false);
  });

  it("never switches anything off when the type changes", () => {
    const m = modulesAfterTypeChange({ ...modulesFor("vet"), shelter: true }, "groomer");
    expect(m.grooming).toBe(true);
    expect(m.vaccinations).toBe(modulesFor("vet").vaccinations);
    expect(m.shelter).toBe(true);
  });
});
