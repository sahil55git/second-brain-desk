// GST Desk — database side (issue / cancel documents, settings, counter hook-up). Rules live in lib/gstDesk.ts.
import type { Prisma, RegisterEntry } from "@prisma/client";
import { prisma } from "@/lib/db";
import { postingLock } from "@/lib/posting";
import { writeAudit, type AuditUser } from "@/lib/auditServer";
import { parseCounterConfig } from "@/lib/counterConfig";
import { DEFAULT_GST_PCT, DEFAULT_HSN } from "@/lib/counterGst";
import { CATALOG, splitInfo } from "@/lib/register";
import {
  B2CL_LIMIT, SERIES_KEYS, cleanGstin, formatDocNo, fyOf, gstinOk, inclusiveDoc, periodOf, stateCodeOf, validPrefix,
  type DocLine, type DocMoney, type GDoc, type InclusiveIn, type ItemTax, type SeriesKey,
} from "@/lib/gstDesk";

type Tx = Prisma.TransactionClient;

export interface GstSettings {
  gstin: string;
  businessName: string;
  address: string;
  homeCode: string;
  prefixes: Record<SeriesKey, string>;
  frequency: "MONTHLY" | "QRMP";
  b2clLimit: number;
  /** issue a GST tax invoice for every counter bill (off = only when the GST switch is on) */
  counterAlways: boolean;
  caName: string;
  caPhone: string;
  caEmail: string;
  bank: string;
}

const DEF_PREFIX: Record<SeriesKey, string> = { SC: "SC", MT: "MT", DC: "DC", CN: "CN", DN: "DN" };

export function parseGstSettings(raw: unknown, biz: { gstin?: string | null; businessName?: string | null; address?: string | null; state?: string | null } | null): GstSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const p = (o.prefixes && typeof o.prefixes === "object" ? o.prefixes : {}) as Record<string, unknown>;
  const prefixes = { ...DEF_PREFIX };
  for (const k of SERIES_KEYS) if (validPrefix(p[k])) prefixes[k] = p[k] as string;
  const gstin = (biz?.gstin || "").trim().toUpperCase();
  const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  return {
    gstin,
    businessName: biz?.businessName || "",
    address: biz?.address || "",
    homeCode: (gstin && stateCodeOf(gstin.slice(0, 2))) || stateCodeOf(biz?.state) || "29",
    prefixes,
    frequency: o.frequency === "QRMP" ? "QRMP" : "MONTHLY",
    b2clLimit: B2CL_LIMIT,
    counterAlways: o.counterAlways === true,
    caName: s(o.caName, 80),
    caPhone: s(o.caPhone, 20),
    caEmail: s(o.caEmail, 120),
    bank: s(o.bank, 300),
  };
}

export async function loadGstSettings(db: Tx | typeof prisma = prisma): Promise<GstSettings> {
  const [row, biz] = await Promise.all([db.appSetting.findUnique({ where: { key: "gst" } }), db.businessSettings.findUnique({ where: { id: "singleton" } })]);
  return parseGstSettings(row?.data, biz);
}

/** HSN and GST % of a counter / register item: the owner's counter set-up, else the shop default. */
export async function itemTaxLookup(db: Tx | typeof prisma = prisma): Promise<(item: string | null) => ItemTax> {
  const row = await db.appSetting.findUnique({ where: { key: "counter" } });
  const cfg = parseCounterConfig(row?.data, []);
  return (item) => {
    const it = cfg.items.find((i) => i.key === item);
    return { hsn: it?.hsn ?? DEFAULT_HSN[item || ""] ?? "", pct: it?.gst ?? DEFAULT_GST_PCT };
  };
}

export class GstLockedError extends Error {}

export async function assertOpen(db: Tx | typeof prisma, date: string) {
  const p = await db.gstPeriod.findUnique({ where: { period: periodOf(date) } });
  if (p?.lockedAt) throw new GstLockedError(`GST month ${periodOf(date)} is locked (filed). Unlock it in the GST Desk first, or ask the CA about an amendment.`);
}

export interface IssueIn {
  series: SeriesKey;
  date: string;
  source: "COUNTER" | "DESK" | "DAYEND" | "NOTE";
  money: DocMoney;
  gstin?: string | null;
  partyName?: string | null;
  partyId?: string | null;
  address?: string | null;
  posCode: string;
  interState: boolean;
  reverseCharge?: boolean;
  supplyKind?: string;
  billNo?: number | null;
  paymentMode?: string | null;
  origDocNo?: string | null;
  origDate?: string | null;
  origTotal?: number | null;
  noteReason?: string | null;
  meta?: Prisma.InputJsonValue;
}

/** Next number in the series and the document, inside the caller's transaction. */
export async function issueDoc(tx: Tx, set: GstSettings, user: AuditUser, a: IssueIn) {
  await assertOpen(tx, a.date);
  const fy = fyOf(a.date);
  await postingLock(tx, `gstseq:${a.series}|${fy}`);
  const seqRow = await tx.gstSeriesSeq.upsert({ where: { id: `${a.series}|${fy}` }, create: { id: `${a.series}|${fy}`, n: 1 }, update: { n: { increment: 1 } } });
  const docNo = formatDocNo(set.prefixes[a.series], fy, seqRow.n);
  const docType = a.series === "CN" ? "CN" : a.series === "DN" ? "DN" : "INV";
  const gstin = cleanGstin(a.gstin);
  const doc = await tx.gstDoc.create({
    data: {
      docType, series: a.series, fy, seq: seqRow.n, docNo, date: a.date, period: periodOf(a.date), source: a.source,
      billNo: a.billNo ?? null, partyName: a.partyName || null, partyId: a.partyId || null, gstin, address: a.address || null,
      posCode: a.posCode, interState: a.interState, reverseCharge: !!a.reverseCharge, supplyKind: a.supplyKind || "TAX",
      lines: a.money.lines as unknown as Prisma.InputJsonValue, taxable: a.money.taxable, igst: a.money.igst, cgst: a.money.cgst,
      sgst: a.money.sgst, cess: a.money.cess, total: a.money.total, paymentMode: a.paymentMode || null,
      origDocNo: a.origDocNo || null, origDate: a.origDate || null, origTotal: a.origTotal ?? null, noteReason: a.noteReason || null,
      ...(a.meta !== undefined ? { meta: a.meta } : {}), createdBy: user.name || null,
    },
  });
  await writeAudit(tx, user, "CREATE", "GstDoc", doc.id, `${docNo} ₹${doc.total}${doc.partyName ? " " + doc.partyName : ""}`, null, { docNo, total: doc.total });
  return doc;
}

export async function cancelDoc(tx: Tx, user: AuditUser, id: string, reason: string) {
  const d = await tx.gstDoc.findUnique({ where: { id } });
  if (!d || d.status === "CANCELLED") return null;
  await assertOpen(tx, d.date);
  const out = await tx.gstDoc.update({ where: { id }, data: { status: "CANCELLED", cancelReason: reason.slice(0, 200) || "Cancelled", cancelledAt: new Date(), cancelledBy: user.name || null } });
  await writeAudit(tx, user, "EDIT", "GstDoc", id, `Cancelled ${d.docNo}${reason ? " — " + reason : ""}`, d, out);
  return out;
}

/** Row in the shape the rules engine reads. */
export function asGDoc(d: { docType: string; series: string; seq: number; docNo: string; date: string; gstin: string | null; partyName: string | null; posCode: string; interState: boolean; reverseCharge: boolean; supplyKind: string; lines: unknown; taxable: number; igst: number; cgst: number; sgst: number; cess: number; total: number; status: string; origDocNo: string | null; origDate: string | null; origTotal: number | null; source: string }): GDoc {
  return {
    docType: d.docType as GDoc["docType"], series: d.series, seq: d.seq, docNo: d.docNo, date: d.date, gstin: d.gstin, partyName: d.partyName,
    posCode: d.posCode, interState: d.interState, reverseCharge: d.reverseCharge, supplyKind: d.supplyKind as GDoc["supplyKind"],
    lines: (Array.isArray(d.lines) ? d.lines : []) as DocLine[], taxable: d.taxable, igst: d.igst, cgst: d.cgst, sgst: d.sgst, cess: d.cess, total: d.total,
    status: d.status === "CANCELLED" ? "CANCELLED" : "ACTIVE", origDocNo: d.origDocNo, origDate: d.origDate, origTotal: d.origTotal, source: d.source,
  };
}

// ---------------------------------------------------------------------------- counter hook-up

type RegRow = Pick<RegisterEntry, "id" | "item" | "itemLabel" | "qty" | "unit" | "amountInr" | "details">;

/** Items of a counter bill (or a return) from its register rows: one line per item, amounts added up across payment rows. */
export function billItems(rows: RegRow[], taxOf: (item: string | null) => ItemTax): InclusiveIn[] {
  const m = new Map<string, InclusiveIn>();
  for (const r of rows) {
    const line = Number((r.details as { bill?: { line?: unknown } } | null)?.bill?.line) || 1;
    const key = `${line}|${r.item || ""}|${r.itemLabel || ""}`;
    const t = taxOf(r.item);
    const c = m.get(key) || { desc: r.itemLabel || labelOf(r.item), hsn: t.hsn, unit: r.unit, qty: 0, amount: 0, pct: t.pct, item: r.item || undefined };
    c.amount = Math.round((c.amount + r.amountInr) * 100) / 100;
    if (r.qty) c.qty = (c.qty || 0) + r.qty;
    if (!c.unit && r.unit) c.unit = r.unit;
    m.set(key, c);
  }
  return Array.from(m.values());
}

/** "sunflower" → the register catalogue's English name, else the key made readable. */
export function labelOf(item: string | null): string {
  if (!item) return "Item";
  for (const list of Object.values(CATALOG)) {
    const hit = (list || []).find((c) => c.key === item);
    if (hit) return hit.en;
  }
  return item.charAt(0).toUpperCase() + item.slice(1).replace(/[_-]/g, " ");
}

/** All register rows of a counter bill (SALE or SALE_RETURN), from its first row. */
export async function groupRows(tx: Tx, first: RegisterEntry): Promise<RegisterEntry[]> {
  const g = splitInfo(first.details);
  return g ? tx.registerEntry.findMany({ where: { kind: first.kind, details: { path: ["split", "id"], equals: g.id } } }) : [first];
}

export interface CounterGstIn { gstin?: string | null; igst?: boolean; partyName?: string | null; posCode?: string | null }

/** Issue the SC tax invoice for a saved counter bill. Returns the number to print. */
export async function issueCounterInvoice(user: AuditUser, firstId: string, opts: CounterGstIn): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    const first = await tx.registerEntry.findUnique({ where: { id: firstId } });
    const billNo = Number((first?.details as { billNo?: unknown } | null)?.billNo);
    if (!first || first.kind !== "SALE" || !Number.isInteger(billNo)) return null;
    await postingLock(tx, "bill:" + billNo);
    const had = await tx.gstDoc.findFirst({ where: { billNo, docType: "INV", status: "ACTIVE" } });
    if (had) {
      if ((first.details as { gstDocNo?: unknown } | null)?.gstDocNo !== had.docNo) await stampDocNo(tx, first.id, had.docNo);
      return had.docNo;
    }
    const set = await loadGstSettings(tx);
    const taxOf = await itemTaxLookup(tx);
    const rows = await groupRows(tx, first);
    const gstin = cleanGstin(opts.gstin);
    const pos = (gstin && gstinOk(gstin) ? gstin.slice(0, 2) : "") || opts.posCode || set.homeCode;
    const inter = opts.igst === true || pos !== set.homeCode;
    const money = inclusiveDoc(billItems(rows, taxOf), inter);
    const doc = await issueDoc(tx, set, user, {
      series: "SC", date: first.date, source: "COUNTER", money, gstin, partyName: opts.partyName || first.partyName, partyId: first.partyId,
      posCode: pos, interState: inter, billNo, paymentMode: first.paymentMode,
    });
    await stampDocNo(tx, first.id, doc.docNo);
    return doc.docNo;
  });
}

/** Put the GST number on the bill's first row as one atomic JSON merge, so a concurrent cash / hand-over mark is not overwritten. */
async function stampDocNo(tx: Tx, id: string, docNo: string) {
  await tx.$executeRaw`UPDATE "RegisterEntry" SET "details" = COALESCE("details", '{}'::jsonb) || jsonb_build_object('gstDocNo', ${docNo}::text), "updatedAt" = NOW() WHERE "id" = ${id}`;
}

/** Cancel the tax invoice of a counter bill that was cancelled or replaced. */
export async function cancelCounterInvoice(user: AuditUser, billNo: number, reason: string) {
  return prisma.$transaction(async (tx) => {
    const d = await tx.gstDoc.findFirst({ where: { billNo, docType: "INV", status: "ACTIVE" } });
    return d ? cancelDoc(tx, user, d.id, reason) : null;
  });
}

/** True when this counter bill's tax invoice sits in a locked (filed) month. */
export async function counterInvoiceLocked(billNo: number): Promise<string | null> {
  const d = await prisma.gstDoc.findFirst({ where: { billNo, docType: "INV", status: "ACTIVE" } });
  if (!d) return null;
  const p = await prisma.gstPeriod.findUnique({ where: { period: d.period } });
  return p?.lockedAt ? `Tax invoice ${d.docNo} is in a filed GST month (${d.period}). Make a return / credit note instead, or unlock the month in the GST Desk.` : null;
}

/** Credit note for a counter return against a bill that has a tax invoice. */
export async function issueReturnNote(user: AuditUser, returnFirstId: string, billNo: number): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    const inv = await tx.gstDoc.findFirst({ where: { billNo, docType: "INV", status: "ACTIVE" } });
    const first = await tx.registerEntry.findUnique({ where: { id: returnFirstId } });
    if (!inv || !first || first.kind !== "SALE_RETURN") return null;
    const group = splitInfo(first.details)?.id || first.id;
    const done = await tx.gstDoc.findFirst({ where: { docType: "CN", status: "ACTIVE", meta: { path: ["group"], equals: group } } });
    if (done) return done.docNo;
    const set = await loadGstSettings(tx);
    const invLines = (Array.isArray(inv.lines) ? inv.lines : []) as unknown as DocLine[];
    const taxOf = (item: string | null): ItemTax => {
      const l = invLines.find((x) => x.item && x.item === item);
      return l ? { hsn: l.hsn, pct: l.pct } : { hsn: invLines[0]?.hsn || "", pct: invLines[0]?.pct ?? DEFAULT_GST_PCT };
    };
    const money = inclusiveDoc(billItems(await groupRows(tx, first), taxOf), inv.interState);
    const doc = await issueDoc(tx, set, user, {
      series: "CN", date: first.date, source: "NOTE", money, gstin: inv.gstin, partyName: inv.partyName, partyId: inv.partyId,
      posCode: inv.posCode, interState: inv.interState, origDocNo: inv.docNo, origDate: inv.date, origTotal: inv.total,
      noteReason: "Goods returned at the counter", meta: { group, returnOf: billNo, entryId: first.id },
    });
    await stampDocNo(tx, first.id, doc.docNo);
    return doc.docNo;
  });
}

/** Cancel the credit note of a counter return that was deleted. */
export async function cancelReturnNote(user: AuditUser, group: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const d = await tx.gstDoc.findFirst({ where: { docType: "CN", status: "ACTIVE", meta: { path: ["group"], equals: group } } });
    return d ? cancelDoc(tx, user, d.id, reason) : null;
  });
}
