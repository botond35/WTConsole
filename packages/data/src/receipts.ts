import { doc, runTransaction, serverTimestamp, type Firestore } from "firebase/firestore";
import { paths, receiptNumber, receiptTotal, type ReceiptInput } from "@wt/shared";

/**
 * Issue a receipt with the next gapless sequence number. The transaction
 * retries automatically if two people issue at the same moment; the rules
 * require counter.next to advance by exactly one together with the receipt.
 */
export async function issueReceipt(
  db: Firestore,
  bizId: string,
  input: ReceiptInput,
  opts: { createdBy: string; currency: string; paid?: { method: "cash" | "card" | "transfer" | "other" } },
): Promise<{ id: string; number: string }> {
  // When two people issue at the same instant, the loser's commit is checked
  // by the rules against the already-advanced counter → permission-denied
  // (not "aborted", so the SDK does not retry by itself). Retry a few times.
  for (let attempt = 1; ; attempt++) {
    try {
      return await issueOnce(db, bizId, input, opts);
    } catch (err) {
      if ((err as { code?: string }).code !== "permission-denied" || attempt >= 6) throw err;
      await new Promise((r) => setTimeout(r, 40 * attempt + Math.random() * 60));
    }
  }
}

async function issueOnce(
  db: Firestore,
  bizId: string,
  input: ReceiptInput,
  opts: { createdBy: string; currency: string; paid?: { method: "cash" | "card" | "transfer" | "other" } },
): Promise<{ id: string; number: string }> {
  const counterRef = doc(db, paths.receiptCounter(bizId));
  return runTransaction(db, async (tx) => {
    const counter = await tx.get(counterRef);
    const seq = counter.exists() ? (counter.data().next as number) : 1;
    const number = receiptNumber(Number(input.issueDate.slice(0, 4)), seq);
    const id = String(seq);

    tx.set(doc(db, paths.receipt(bizId, id)), {
      ...input,
      seq,
      number,
      total: receiptTotal(input.lines),
      currency: opts.currency,
      status: opts.paid ? "paid" : "issued",
      paidAt: opts.paid ? serverTimestamp() : null,
      paymentMethod: opts.paid?.method ?? null,
      createdBy: opts.createdBy,
      createdAt: serverTimestamp(),
    });
    tx.set(counterRef, { next: seq + 1 });
    return { id, number };
  });
}
