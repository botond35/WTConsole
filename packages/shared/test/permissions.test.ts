import { describe, expect, it } from "vitest";
import { checkNotice } from "../src/leave.ts";
import { canEdit, canSeeRecord, canView, resolvePermissions } from "../src/permissions.ts";

describe("permissions", () => {
  it("owner can edit everything", () => {
    const p = resolvePermissions("owner");
    expect(canEdit(p, "settings")).toBe(true);
    expect(canEdit(p, "invoices")).toBe(true);
  });
  it("staff only sees own bookings and no invoices", () => {
    const p = resolvePermissions("staff");
    expect(canView(p, "invoices")).toBe(false);
    expect(canSeeRecord(p, "bookings", "me", "me")).toBe(true);
    expect(canSeeRecord(p, "bookings", "other", "me")).toBe(false);
  });
  it("unknown custom role fails closed", () => {
    const p = resolvePermissions("ghost");
    expect(canView(p, "dashboard")).toBe(false);
  });
  it("custom roles override defaults", () => {
    const p = resolvePermissions("reception", { reception: { permissions: { bookings: "edit", clients: "edit" } } });
    expect(canEdit(p, "bookings")).toBe(true);
    expect(canView(p, "invoices")).toBe(false);
  });
});

describe("leave notice rule", () => {
  const now = new Date("2026-11-27T10:00:00Z");
  it("blocks short notice when enforcement = block", () => {
    const r = checkNotice({ minNoticeDays: 7, enforcement: "block" }, new Date("2026-11-30T00:00:00Z"), now);
    expect(r).toMatchObject({ ok: false, blocked: true, flagged: false, noticeDays: 2 });
  });
  it("flags short notice when enforcement = flag", () => {
    const r = checkNotice({ minNoticeDays: 2, enforcement: "flag" }, new Date("2026-11-28T00:00:00Z"), now);
    expect(r).toMatchObject({ ok: false, blocked: false, flagged: true });
  });
  it("accepts enough notice", () => {
    expect(checkNotice({ minNoticeDays: 7, enforcement: "block" }, new Date("2026-12-10T00:00:00Z"), now).ok).toBe(true);
  });
});
