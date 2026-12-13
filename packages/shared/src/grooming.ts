/**
 * Grooming cards: one per visit, kept with the dog.
 *
 *   businesses/{biz}/groomingRecords/{id}   – dogs section (view / edit)
 *
 * Who writes: dog editors, and staff who handle bookings (they groom the
 * dogs) as long as they can see dogs. Staff edit only their own cards.
 *
 * Tools and products carry over from the dog's last card, so the next visit
 * starts from what worked. Photos live in private storage (members only).
 * firestore.rules validates the same keys; change both together.
 */

import { z } from "zod";
import { addDays, isIsoDate } from "./format.ts";
import type { Permissions } from "./permissions.ts";
import type { TimestampLike } from "./schemas.ts";

const trimmed = (max: number) => z.string().trim().max(max);
const isoDate = z.string().refine(isIsoDate, "invalid_date");

export const COAT_CONDITIONS = ["good", "tangled", "matted", "pelted", "shedding"] as const;
export type CoatCondition = (typeof COAT_CONDITIONS)[number];

export const GROOM_BEHAVIOUR = ["calm", "nervous", "difficult", "muzzle"] as const;
export type GroomBehaviour = (typeof GROOM_BEHAVIOUR)[number];

export const MAX_GROOM_PHOTOS = 4;

export const groomingInputSchema = z.object({
  dogId: z.string().min(1).max(64),
  clientId: z.string().min(1).max(64).nullable(),
  dogName: z.string().trim().min(1).max(60),
  date: isoDate,
  work: trimmed(300), // what was done: "full groom, nails, ears"
  coat: z.enum(COAT_CONDITIONS),
  behaviour: z.enum(GROOM_BEHAVIOUR),
  tools: trimmed(300), // blades, combs: "#7F body, #10 sanitary, scissor head"
  products: trimmed(300),
  skin: trimmed(500), // skin, ears, lumps, parasites seen
  notes: trimmed(1000),
  before: z.array(z.url()).max(MAX_GROOM_PHOTOS),
  after: z.array(z.url()).max(MAX_GROOM_PHOTOS),
  nextWeeks: z.number().int().min(0).max(52), // 0 = no suggestion
});
export type GroomingInput = z.infer<typeof groomingInputSchema>;

export interface GroomingDoc extends GroomingInput {
  groomerUid: string;
  createdAt: TimestampLike;
  updatedAt: TimestampLike;
}

/** A new card for this dog, carrying over tools, products and rhythm from the last one. */
export function nextGroomingCard(
  dog: { id: string; name: string; clientId: string | null },
  today: string,
  last?: Pick<GroomingInput, "tools" | "products" | "work" | "nextWeeks"> | null,
): GroomingInput {
  return {
    dogId: dog.id,
    clientId: dog.clientId,
    dogName: dog.name,
    date: today,
    work: last?.work ?? "",
    coat: "good",
    behaviour: "calm",
    tools: last?.tools ?? "",
    products: last?.products ?? "",
    skin: "",
    notes: "",
    before: [],
    after: [],
    nextWeeks: last?.nextWeeks ?? 6,
  };
}

/** When the dog should come back, or null if no rhythm was set. */
export const groomingDue = (r: Pick<GroomingInput, "date" | "nextWeeks">): string | null => (r.nextWeeks > 0 ? addDays(r.date, r.nextWeeks * 7) : null);

/**
 * Dogs due for their next groom within `withinDays` (or overdue), judged by
 * each dog's latest card. Sorted by due date.
 */
export function dueForGrooming<T extends Pick<GroomingInput, "dogId" | "date" | "nextWeeks">>(records: T[], today: string, withinDays = 7): (T & { due: string })[] {
  const latest = new Map<string, T>();
  for (const r of records) {
    const cur = latest.get(r.dogId);
    if (!cur || r.date > cur.date) latest.set(r.dogId, r);
  }
  const limit = addDays(today, withinDays);
  return [...latest.values()]
    .map((r) => ({ ...r, due: groomingDue(r) }))
    .filter((r): r is T & { due: string } => !!r.due && r.due <= limit)
    .sort((a, b) => a.due.localeCompare(b.due));
}

/** May this member write grooming cards at all? (Mirrors groomWriter() in firestore.rules.) */
export const canWriteGrooming = (p: Permissions): boolean =>
  p.dogs === "edit" || p.dogs === "own" || (p.dogs !== "none" && (p.bookings === "edit" || p.bookings === "own"));

/** May this member change (or delete) this card? Full dog editors: any card; others: their own. */
export const canEditGroomingCard = (p: Permissions, uid: string, card: { groomerUid: string }): boolean =>
  canWriteGrooming(p) && (p.dogs === "edit" || card.groomerUid === uid);
