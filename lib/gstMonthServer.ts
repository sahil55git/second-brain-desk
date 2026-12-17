// GST Desk — everything for one tax month in one read: documents, GSTR-1, GSTR-3B, purchases with ITC,
// the GSTR-2B match, and the checks that must be clear before the month goes to the CA.
import { prisma } from "@/lib/db";
import { splitInfo } from "@/lib/register";
import { parseCounterConfig } from "@/lib/counterConfig";
import { DEFAULT_HSN } from "@/lib/counterGst";
import { asGDoc, labelOf, loadGstSettings } from "@/lib/gstServer";
import {
  buildGstr1, buildGstr3b, dueDates, exclusiveDoc, gstinOk, periodDays, reconcile2b, stateCodeOf, uncovered,
  type CheckItem, type GDoc, type ItcStatus, type MatchRow, type Purchase, type SaleRow, type TwoBRow,
} from "@/lib/gstDesk";

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface DaySales { date: string; count: number; amount: number; rows: SaleRow[] }

export async function loadMonth(period: string) {
  const { from, to } = periodDays(period);
  const set = await loadGstSettings();
  const [docRows, periodRow, regRows, deskInv, purch, infos, jobs, regPurch] = await Promise.all([
    prisma.gstDoc.findMany({ where: { period }, orderBy: [{ series: "asc" }, { seq: "asc" }] }),
    prisma.gstPeriod.findUnique({ where: { period } }),
    prisma.registerEntry.findMany({ where: { date: { gte: from, lte: to }, kind: { in: ["SALE", "FRESH_CRUSH", "SALE_RETURN"] } }, orderBy: { createdAt: "asc" } }),
    prisma.salesInvoice.findMany({ where: { date: { gte: from, lte: to } }, include: { lineItems: true, party: true, returns: true } }),
    prisma.purchaseBill.findMany({ where: { date: { gte: from, lte: to } }, include: { party: true } }),
    prisma.gstPurchaseInfo.findMany(),
    prisma.jobWorkIntake.count({ where: { createdAt: { gte: new Date(`${from}T00:00:00+05:30`), lt: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86400000) } } }).catch(() => 0),
    prisma.registerEntry.aggregate({ where: { date: { gte: from, lte: to }, kind: "PURCHASE" }, _sum: { amountInr: true }, _count: true }),
  ]);
  // purchases whose ITC is taken this month but billed earlier
  const lateInfo = infos.filter((i) => i.itcPeriod === period);
  const lateBills = lateInfo.length ? await prisma.purchaseBill.findMany({ where: { id: { in: lateInfo.map((i) => i.billId) }, date: { lt: from } }, include: { party: true } }) : [];

  // ---- documents: GST Desk rows + the older Sales desk invoices (their own series)
  const docs: (GDoc & { id: string; source: string; billNo: number | null; cancelReason: string | null; paymentMode: string | null })[] = docRows.map((d) => ({
    ...asGDoc(d), id: d.id, source: d.source, billNo: d.billNo, cancelReason: d.cancelReason, paymentMode: d.paymentMode,
  }));
  for (const inv of deskInv) {
    const posCode = stateCodeOf(inv.partyStateSnapshot) || set.homeCode;
    const money = exclusiveDoc(inv.lineItems.map((l) => ({ desc: l.name, hsn: l.hsnCode || "", unit: l.unit, qty: l.qty, rate: l.rateInr, discPct: l.discountPct, pct: l.gstRatePct })), inv.interState);
    const seq = Number(/(\d+)\s*$/.exec(inv.invoiceNo)?.[1]) || 0;
    docs.push({
      id: "sd:" + inv.id, docType: "INV", series: "SD", seq, docNo: inv.invoiceNo, date: inv.date, gstin: inv.party?.gstin ? inv.party.gstin.toUpperCase() : null,
      partyName: inv.party?.name || "", posCode, interState: inv.interState, status: "ACTIVE", ...money,
      // the Sales desk stored its own totals; use them so the return equals the printed invoice
      taxable: inv.subtotalInr, igst: inv.igstInr, cgst: inv.cgstInr, sgst: inv.sgstInr, cess: 0, total: inv.totalInr,
      source: "SALESDESK", billNo: null, cancelReason: null, paymentMode: inv.paymentMode,
    });
  }

  // ---- register sales and what covers them
  const activeNos = new Set(docs.filter((d) => d.status === "ACTIVE").map((d) => d.docNo));
  const groupNo = new Map<string, number>();
  const groupDoc = new Map<string, string>();
  for (const e of regRows) {
    const g = splitInfo(e.details)?.id || e.id;
    const det = (e.details || {}) as { billNo?: unknown; gstDocNo?: unknown };
    if (Number(det.billNo) > 0) groupNo.set(g, Number(det.billNo));
    if (typeof det.gstDocNo === "string") groupDoc.set(g, det.gstDocNo);
  }
  const sales: SaleRow[] = regRows.map((e) => {
    const g = splitInfo(e.details)?.id || e.id;
    const docNo = groupDoc.get(g) || null;
    return {
      id: e.id, date: e.date, kind: e.kind as SaleRow["kind"], item: e.item, label: e.itemLabel || (e.totalSale ? "Sales (total)" : labelOf(e.item)),
      qty: e.qty || 0, unit: e.unit, amount: e.amountInr, group: g, billNo: groupNo.get(g) || null,
      gstDocNo: docNo && activeNos.has(docNo) ? docNo : null, partyName: e.partyName, markedGst: /GST invoice/.test(e.notes || "") || !!docNo,
    };
  });
  const covered = new Set<string>();
  for (const d of docRows) if (d.status === "ACTIVE" && d.source === "DAYEND") for (const id of (((d.meta as { covered?: string[] } | null)?.covered) || [])) covered.add(id);
  const scBills = new Set(docs.filter((d) => d.status === "ACTIVE" && d.billNo).map((d) => d.billNo as number));
  const open = uncovered(sales, scBills, new Set(), covered);
  const byDay = new Map<string, DaySales>();
  for (const r of open) {
    const c = byDay.get(r.date) || { date: r.date, count: 0, amount: 0, rows: [] };
    c.rows.push(r);
    c.amount = r2(c.amount + (r.kind === "SALE_RETURN" ? -1 : 1) * r.amount);
    c.count = new Set(c.rows.map((x) => x.group)).size;
    byDay.set(r.date, c);
  }
  const uninvoiced = Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
  const needGst = Array.from(new Map(open.filter((r) => r.markedGst && r.kind === "SALE" && r.billNo).map((r) => [r.billNo, r])).values());

  // ---- purchases
  const infoBy = new Map(infos.map((i) => [i.billId, i]));
  const purchases: (Purchase & { note: string | null; partyId: string })[] = [...purch, ...lateBills].map((b) => {
    const i = infoBy.get(b.id);
    const gstin = (i?.supplierGstin || b.party?.gstin || "").toUpperCase() || null;
    return {
      id: b.id, billNo: b.billNo, date: b.date, supplier: b.party?.name || "", supplierGstin: gstin, interState: b.interState,
      taxable: b.subtotalInr, igst: b.igstInr, cgst: b.cgstInr, sgst: b.sgstInr, cess: 0, total: b.totalInr,
      itc: (i?.itc as ItcStatus) || "UNREVIEWED", reverseCharge: !!i?.reverseCharge, itcPeriod: i?.itcPeriod || null, note: i?.note || null, partyId: b.partyId,
    };
  });
  const twoB = (Array.isArray(periodRow?.gstr2b) ? periodRow?.gstr2b : null) as TwoBRow[] | null;
  const match: MatchRow[] | null = twoB ? reconcile2b(purchases.filter((p) => p.date.slice(0, 7) === period || p.itcPeriod === period), twoB) : null;
  const matched = match ? new Set(match.filter((m) => m.status === "MATCHED" && m.purchaseId).map((m) => m.purchaseId as string)) : null;

  const gstr1 = buildGstr1(docs, period, set.b2clLimit);
  const gstr3b = buildGstr3b(gstr1, purchases, period, matched);

  // ---- checks
  const checks: CheckItem[] = [];
  if (!gstinOk(set.gstin)) checks.push({ level: "error", text: "Your own GSTIN is missing or not valid. Set it in GST Desk → Settings." });
  if (uninvoiced.length) checks.push({ level: "error", text: `Sales recorded with no GST document on ${uninvoiced.length} day(s). Every taxable sale must be in a tax invoice. Issue the missing counter invoices, or a day-end invoice (ask the CA about the ₹200 rule first).`, count: uninvoiced.length, amount: r2(uninvoiced.reduce((a, d) => a + d.amount, 0)) });
  if (needGst.length) checks.push({ level: "error", text: `${needGst.length} counter bill(s) were marked "GST invoice" but have no tax-invoice number. Issue them in the Documents tab.`, count: needGst.length });
  const billTotals = new Map<number, number>();
  for (const s of sales) if (s.kind === "SALE" && s.billNo) billTotals.set(s.billNo, r2((billTotals.get(s.billNo) || 0) + s.amount));
  const drift = docs.filter((d) => d.status === "ACTIVE" && d.billNo && d.docType === "INV" && billTotals.has(d.billNo) && Math.abs((billTotals.get(d.billNo) || 0) - d.total) >= 0.01);
  if (drift.length) checks.push({ level: "warn", text: `${drift.length} counter bill(s) were changed after their tax invoice (${drift.map((d) => d.docNo).slice(0, 5).join(", ")}). Cancel and re-issue the invoice, or make a credit / debit note.` });
  for (const w of gstr1.warnings) checks.push({ level: "warn", text: w });
  const unrev = purchases.filter((p) => p.itc === "UNREVIEWED" && p.igst + p.cgst + p.sgst > 0);
  if (unrev.length) checks.push({ level: "warn", text: `${unrev.length} purchase bill(s) need an ITC decision (Purchases tab).`, count: unrev.length });
  const noGstin = purchases.filter((p) => !p.supplierGstin && p.igst + p.cgst + p.sgst > 0);
  if (noGstin.length) checks.push({ level: "warn", text: `${noGstin.length} purchase bill(s) with GST have no supplier GSTIN — no ITC without it.` });
  for (const p of purchases) if (p.supplierGstin && !gstinOk(p.supplierGstin)) checks.push({ level: "warn", text: `Purchase ${p.billNo} (${p.supplier}): supplier GSTIN ${p.supplierGstin} fails the GSTIN check.` });
  if (regPurch._count) checks.push({ level: "info", text: `${regPurch._count} purchase(s) worth ₹${r2(regPurch._sum.amountInr || 0)} are in the register only. To claim ITC, enter each supplier's GST bill in Purchases.` });
  const sdReturns = deskInv.flatMap((i) => i.returns.map((r) => ({ inv: i.invoiceNo, r })));
  if (sdReturns.length) checks.push({ level: "warn", text: `${sdReturns.length} Sales-desk return(s) (${sdReturns.slice(0, 4).map((x) => x.inv).join(", ")}) have no numbered credit note. Issue one in Documents → New credit note.` });
  if (!twoB) checks.push({ level: "info", text: "GSTR-2B for this month is not loaded. Download the 2B JSON from the portal (after the 14th of next month) and load it in the 2B tab." });
  else if (match?.some((m) => m.status !== "MATCHED")) checks.push({ level: "warn", text: `GSTR-2B differs from your purchase bills in ${match.filter((m) => m.status !== "MATCHED").length} place(s). See the 2B tab.` });
  if (jobs) checks.push({ level: "info", text: `${jobs} job-work intake(s) this month. Job-work charges are a taxable service; how to invoice them is waiting on the accountant, so they are not in this return.` });
  const counterRow = await prisma.appSetting.findUnique({ where: { key: "counter" } });
  const noHsn = parseCounterConfig(counterRow?.data, []).items.filter((i) => !i.hidden && !(i.hsn ?? DEFAULT_HSN[i.key]));
  if (noHsn.length) checks.push({ level: "warn", text: `Counter items without an HSN code: ${noHsn.map((i) => i.en).slice(0, 6).join(", ")}. Set HSN and GST % in Weigh & Bill → item list, or their tax invoices will be rejected.` });
  const due = dueDates(period, set.frequency);
  checks.push({ level: "info", text: `Due (${set.frequency === "QRMP" ? "QRMP" : "monthly filer"}): GSTR-1 by ${due.gstr1}, GSTR-3B by ${due.gstr3b}. Confirm on the portal.` });

  return {
    period, settings: set, periodRow, docs, gstr1, gstr3b, purchases, twoBLoaded: !!twoB, twoBCount: twoB?.length || 0, match,
    uninvoiced: uninvoiced.map((d) => ({ date: d.date, count: d.count, amount: d.amount })), needGst: needGst.map((r) => ({ billNo: r.billNo, date: r.date, firstId: regRows.find((e) => (splitInfo(e.details)?.id || e.id) === r.group && Number((e.details as { billNo?: unknown } | null)?.billNo) > 0)?.id, amount: r2(sales.filter((s) => s.group === r.group).reduce((a, s) => a + s.amount, 0)), party: r.partyName })),
    checks, due,
    /** server only: the uncovered register rows (day-end invoice) */
    openRows: open,
  };
}
