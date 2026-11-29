import { doc, getDoc, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import { paths, validateSlug, type PageDoc, type SlugError } from "@wt/shared";

export type SlugAvailability = { ok: true } | { ok: false; reason: SlugError | "taken" };

/**
 * Availability hint for the UI. The authoritative check is the create-only
 * rule on pages/{slug}: if two owners race, only one batch commits.
 * A taken slug may belong to an unpublished page we cannot read: both
 * "exists" and "permission-denied" mean taken.
 */
export async function checkSlug(db: Firestore, slug: string): Promise<SlugAvailability> {
  const err = validateSlug(slug);
  if (err) return { ok: false, reason: err };
  try {
    const snap = await getDoc(doc(db, paths.page(slug)));
    return snap.exists() ? { ok: false, reason: "taken" } : { ok: true };
  } catch (e) {
    if ((e as { code?: string }).code === "permission-denied") return { ok: false, reason: "taken" };
    throw e;
  }
}

type PageContent = Omit<PageDoc, "updatedAt" | "updatedBy">;

/** Exactly the fields firestore.rules allows on a page, whatever the caller passes in. */
function pageFields(p: PageContent) {
  return {
    bizId: p.bizId,
    published: p.published,
    businessName: p.businessName,
    businessType: p.businessType,
    theme: p.theme,
    blocks: p.blocks,
    contact: p.contact,
    seo: p.seo,
  };
}

/** Move a business to a new address: create new page, delete old, point business at it — atomically. */
export async function changeSlug(
  db: Firestore,
  bizId: string,
  oldSlug: string | null,
  newSlug: string,
  page: Omit<PageDoc, "updatedAt" | "updatedBy">,
  uid: string,
): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, paths.page(newSlug)), { ...pageFields(page), bizId, updatedAt: serverTimestamp(), updatedBy: uid });
  if (oldSlug) batch.delete(doc(db, paths.page(oldSlug)));
  batch.update(doc(db, paths.business(bizId)), { slug: newSlug, updatedAt: serverTimestamp() });
  await batch.commit();
}

export async function savePage(db: Firestore, slug: string, page: Omit<PageDoc, "updatedAt" | "updatedBy">, uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, paths.page(slug)), { ...pageFields(page), updatedAt: serverTimestamp(), updatedBy: uid });
  await batch.commit();
}
