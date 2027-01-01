// Makes the employee PDFs and Excel files from what the server sends. Browser only.
import { api } from "@/components/barrels/shared";
import { dmy, payText, type Emp, type LedgerData, type ReportRow } from "@/components/employees/ui";
import { download, excelBlob } from "@/lib/exporters";
import { balancesPdf, ledgerPdf } from "@/lib/employeePdf";
import { balanceTables, ledgerTables, type PersonLedger } from "@/lib/employeeTables";
import { monthRows, periodLabel, periodQuery, TYPE_LABEL, typeTotals, type EntryType, type Period } from "@/lib/employeeLedger";
import { loadPdfFonts } from "@/lib/pdfKit";
import { fileName, loadShop, madeOn, reportHead, shareOrSave } from "@/lib/reportFile";

export const statementName = (d: LedgerData) => `${d.employee.name} ledger ${periodLabel(d.period)}`;

export function personLedger(d: LedgerData): PersonLedger {
  const e = d.employee;
  // a date range can cut through a salary month, so only whole months carry a month-by-month table
  const ranged = !!(d.period.from || d.period.to);
  const now = d.months[0];
  const first = d.rows.map((r) => r.month).sort()[0];
  const months = d.period.month ? monthRows(d.rows, d.openingInr, { first: d.period.month, last: d.period.month }) : ranged ? monthRows(d.rows.map((r) => ({ ...r, month: r.date.slice(0, 7) })), d.openingInr) : first ? monthRows(d.rows, 0, { first, last: now }) : [];
  return { name: e.name, role: e.role, pay: payText(e), joinDate: e.joinDate, phone: e.phone, openingInr: d.openingInr, creditInr: d.creditInr, debitInr: d.debitInr, closingInr: d.closingInr, totals: typeTotals(d.rows), rows: d.rows, months };
}

export async function statementPdf(d: LedgerData): Promise<Blob> {
  const [shop, fonts] = await Promise.all([loadShop(), loadPdfFonts()]);
  return ledgerPdf({ ...personLedger(d), period: periodLabel(d.period) }, shop, madeOn(), fonts);
}
export const shareStatement = async (d: LedgerData) => shareOrSave(await statementPdf(d), fileName(statementName(d), "pdf"), statementName(d));
export const saveStatement = async (d: LedgerData) => download(fileName(statementName(d), "pdf"), await statementPdf(d));
const ledgerBook = async (d: LedgerData) => excelBlob(ledgerTables(personLedger(d)), await reportHead(`Employee ledger: ${d.employee.name}`, periodLabel(d.period)));
export const shareLedgerExcel = async (d: LedgerData) => shareOrSave(await ledgerBook(d), fileName(statementName(d), "xlsx"), statementName(d));
export const saveLedgerExcel = async (d: LedgerData) => download(fileName(statementName(d), "xlsx"), await ledgerBook(d));

/** A short message for WhatsApp, when a file is not needed. */
export function statementText(d: LedgerData): string {
  const t = typeTotals(d.rows);
  const rs = (n: number) => `₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  return [
    `*${d.employee.name}* — ${periodLabel(d.period)}`,
    `Opening: ${d.openingInr < 0 ? "−" : ""}${rs(d.openingInr)}`,
    `Earned: ${rs(d.creditInr)}`,
    `Advances: ${rs(t.advancesInr)}`,
    `Salary paid: ${rs(t.paidInr)}`,
    ...(t.deductedInr ? [`Deductions: ${rs(t.deductedInr)}`] : []),
    `*${d.closingInr < 0 ? "Advance with employee" : d.closingInr > 0 ? "Payable to employee" : "Balance"}: ${rs(d.closingInr)}*`,
    ...(d.rows.length ? ["", "Last entries:", ...d.rows.slice(-8).reverse().map((r) => `${dmy(r.date)}  ${TYPE_LABEL[r.type]}  ${r.creditInr ? "+" : "−"}${rs(r.creditInr || r.debitInr)}`)] : []),
  ].join("\n");
}

const reportTitle = (p: Period) => `Employee balances ${periodLabel(p)}`;
export async function shareBalancesPdf(rows: ReportRow[], period: Period, save = false) {
  const [shop, fonts] = await Promise.all([loadShop(), loadPdfFonts()]);
  const b = await balancesPdf(rows.map((e) => ({ name: e.name, role: e.role, pay: payText(e), ...e.period })), periodLabel(period), shop, madeOn(), fonts);
  if (!save) return shareOrSave(b, fileName(reportTitle(period), "pdf"), reportTitle(period));
  download(fileName(reportTitle(period), "pdf"), b);
  return "saved" as const;
}
/** Balances, month by month and every entry of every person. */
export async function balancesExcel(rows: ReportRow[], period: Period, share: boolean) {
  const all = await Promise.all(rows.map((e) => api<LedgerData>(`/api/employees/${e.id}${periodQuery(period)}`)));
  const lines = rows.map((e: Emp & ReportRow) => ({ name: e.name, role: e.role, pay: payText(e), phone: e.phone, joinDate: e.joinDate, active: e.active, ...e.period, lastDate: e.last?.date ?? "", lastText: e.last ? `${TYPE_LABEL[e.last.type as EntryType] ?? e.last.type} ₹${e.last.amountInr.toLocaleString("en-IN")}` : "" }));
  const b = await excelBlob(balanceTables(lines, all.map(personLedger)), await reportHead("Employee balances", periodLabel(period)));
  if (share) return shareOrSave(b, fileName(reportTitle(period), "xlsx"), reportTitle(period));
  download(fileName(reportTitle(period), "xlsx"), b);
  return "saved" as const;
}
