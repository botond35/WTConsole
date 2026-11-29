/**
 * Values that exist both in TypeScript and in firestore.rules must be equal.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUILT_IN_ROLES, SECTIONS } from "../src/permissions.ts";
import { normalizeSlug, RESERVED_SLUGS, suggestSlugs, validateSlug } from "../src/slug.ts";

const rules = readFileSync(fileURLToPath(new URL("../../../firestore.rules", import.meta.url)), "utf8");

function between(begin: string, end: string): string {
  const a = rules.indexOf(begin);
  const b = rules.indexOf(end);
  if (a < 0 || b < 0) throw new Error(`markers ${begin}/${end} missing in firestore.rules`);
  return rules.slice(a, b);
}

function rulesRoleMap(roleId: string): Record<string, string> {
  const block = between("@builtin-roles-begin", "@builtin-roles-end");
  const m = block.match(new RegExp(`'${roleId}':\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`role ${roleId} not found in rules`);
  return Object.fromEntries([...m[1]!.matchAll(/'(\w+)':\s*'(\w+)'/g)].map((x) => [x[1], x[2]]));
}

describe("rules ↔ permissions.ts", () => {
  for (const roleId of ["admin", "staff"] as const) {
    it(`built-in role "${roleId}" is identical`, () => {
      expect(rulesRoleMap(roleId)).toEqual(BUILT_IN_ROLES[roleId]);
      expect(Object.keys(rulesRoleMap(roleId)).sort()).toEqual([...SECTIONS].sort());
    });
  }
});

describe("rules ↔ slug.ts", () => {
  it("reserved slug lists are identical", () => {
    const block = between("@reserved-slugs-begin", "@reserved-slugs-end");
    const list = [...block.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(list).toEqual([...RESERVED_SLUGS]);
  });
  it("rules use the same slug regex", () => {
    expect(rules).toContain("'^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$'");
  });
});

describe("slug helpers", () => {
  it("normalises Hungarian names", () => {
    expect(normalizeSlug("Kutyasétáltató Bt.")).toBe("kutyasetaltato-bt");
    expect(normalizeSlug("  Öröm & Űr  ")).toBe("orom-ur");
  });
  it("validates", () => {
    expect(validateSlug("mydog")).toBeNull();
    expect(validateSlug("ab")).toBe("too_short");
    expect(validateSlug("my--dog")).toBe("invalid_chars");
    expect(validateSlug("-mydog")).toBe("invalid_chars");
    expect(validateSlug("admin")).toBe("reserved");
    expect(validateSlug("a".repeat(31))).toBe("too_long");
  });
  it("suggests only valid alternatives", () => {
    const s = suggestSlugs("Bodri Kutyakozmetika", "Szeged");
    expect(s[0]).toBe("bodri-kutyakozmetika");
    expect(s).toContain("bodri-kutyakozmetika-szeged");
    for (const x of s) expect(validateSlug(x)).toBeNull();
  });
});
