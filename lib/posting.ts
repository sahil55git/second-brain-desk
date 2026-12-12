import type { Prisma, RegisterEntry } from "@prisma/client";
import { splitInfo } from "./register";
import { lineKey } from "./counterReturn";

// Serialize the read/check/write sequence across instances, released by commit or rollback.
export async function postingLock(tx: Prisma.TransactionClient, key: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`;
}

export function supplierYear(date: string) {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return { gte: year + "-04-01", lt: (year + 1) + "-04-01" };
}

export type RefundRow = Pick<RegisterEntry, "item" | "itemLabel" | "qty" | "unit" | "amountInr">;
export function refundError(sales: RefundRow[], previous: RefundRow[], requested: RefundRow[]) {
  const balance = new Map<string, { qty: number; paise: number }>();
  const key = (r: RefundRow) => JSON.stringify([lineKey(r.item, r.itemLabel), r.unit || ""]);
  for (const row of sales) {
    // Older split payments store the unit only on the row with quantity.
    const unit = row.unit ?? sales.find(r => r.qty && lineKey(r.item, r.itemLabel) === lineKey(row.item, row.itemLabel))?.unit ?? null;
    const k = key({ ...row, unit });
    const b = balance.get(k) || { qty: 0, paise: 0 };
    b.qty += Math.round((row.qty || 0) * 1000);
    b.paise += Math.round(row.amountInr * 100);
    balance.set(k, b);
  }
  for (const row of [...previous, ...requested]) {
    const b = balance.get(key(row));
    if (!b) return "The item or unit does not match the original bill.";
    b.paise -= Math.round(row.amountInr * 100);
    if (b.paise < 0) return "Refund exceeds the remaining amount for this item.";
    if (row.qty != null) {
      b.qty -= Math.round(row.qty * 1000);
      if (b.qty < 0) return "Return exceeds the remaining quantity for this item.";
    }
  }
  return null;
}

export async function billRows(tx: Prisma.TransactionClient, first: RegisterEntry) {
  const group = splitInfo(first.details);
  return group ? tx.registerEntry.findMany({ where: { kind: "SALE", details: { path: ["split","id"], equals: group.id } } }) : [first];
}

export async function checkRefund(tx: Prisma.TransactionClient, no: number, request: RefundRow[], party: string | null, exclude?: string) {
  await postingLock(tx, "bill:" + no);
  const first = await tx.registerEntry.findFirst({ where: { kind: "SALE", details: { path: ["billNo"], equals: no } } });
  if (!first) return "Original bill not found.";
  if (first.partyName && first.partyName.trim().toLowerCase() !== party?.trim().toLowerCase()) return "Refund customer must match the original bill.";
  const track = (first.details as {track?: {payPending?: boolean; cashWait?: boolean; cashOk?: unknown}} | null)?.track;
  if (track?.payPending || (track?.cashWait && !track.cashOk)) return "Payment is pending. Check the bill before refunding.";
  const prior = await tx.registerEntry.findMany({ where: { kind: "SALE_RETURN", details: { path: ["returnOf"], equals: no }, ...(exclude ? { id: { not: exclude } } : {}) } });
  return refundError(await billRows(tx, first), prior, request);
}
