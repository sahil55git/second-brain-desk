// Employee PDFs: one person's ledger statement, and the balances of everyone, in full detail.
import { monthLabel, TYPE_LABEL, type EntryType, type MonthRow, type TypeTotals } from "./employeeLedger";
import { BRAND, finalY, footers, GREEN, INK, inrText, letterhead, M, pageH, pageW, put, RED, SOFT, start, summary, tableLook, type Kit, type PdfFonts } from "./pdfKit";
import type { ShopInfo } from "./receipt";

export interface StatementRow { date: string; type: string; mode: string | null; note: string | null; creditInr: number; debitInr: number; balanceInr: number }
export interface StatementData {
  name: string; role: string; pay: string; joinDate: string; phone: string | null; period: string;
  openingInr: number; creditInr: number; debitInr: number; closingInr: number; rows: StatementRow[]; totals: TypeTotals; months: MonthRow[];
}
export interface BalanceRow { name: string; role: string; pay: string; openingInr: number; creditInr: number; debitInr: number; closingInr: number; totals: TypeTotals }

export const balanceWord = (n: number) => (n > 0 ? "Payable to employee" : n < 0 ? "Advance with employee" : "Settled");
const dmy = (d: string) => d.split("-").reverse().join("-");

const heading = (kit: Kit, text: string, y: number) => put(kit, text, M, y, { size: 10, bold: true, color: BRAND });

/** What the totals are made of, and the month-by-month summary. Returns where the next thing goes. */
function breakdown(kit: Kit, y0: number, d: StatementData): number {
  const { doc, autoTable } = kit;
  const t = d.totals;
  const look = tableLook(kit.face);
  const tight = { ...look, styles: { ...look.styles, cellPadding: { top: 3.5, bottom: 3.5, left: 6, right: 6 } } };
  let y = y0;
  const room = (h: number) => { if (y + h > pageH(doc) - 50) { doc.addPage(); y = 50; } };
  const left: [string, number][] = [["Salary earned", t.salaryInr], [`Daily wages${t.wageDays ? ` (${t.wageDays} days)` : ""}`, t.wagesInr], ["Bonus / overtime", t.bonusInr], ["Opening balance entry", t.openingInr]];
  const right: [string, number][] = [["Advances given", t.advancesInr], ["Salary paid", t.paidInr], ["Deductions", t.deductedInr], ["Paid by cash", t.cashInr], ["Paid by UPI", t.upiInr], ["Paid by bank", t.bankInr]];
  const L = left.filter(([, v], i) => v || i === 0);
  const R = right.filter(([, v], i) => v || i < 3);
  const n = Math.max(L.length, R.length);
  room(40 + n * 17);
  heading(kit, "Breakdown", y);
  autoTable(doc, {
    ...tight,
    startY: y + 8,
    head: [["Earned", "", "Paid out / deducted", ""]],
    body: Array.from({ length: n }, (_, i) => [L[i]?.[0] ?? "", L[i] ? inrText(L[i][1]) : "", R[i]?.[0] ?? "", R[i] ? inrText(R[i][1]) : ""]),
    columnStyles: { 1: { halign: "right", cellWidth: 90 }, 3: { halign: "right", cellWidth: 90 } },
  });
  y = finalY(doc) + 24;
  if (d.months.length > 1) {
    room(70);
    heading(kit, "Month by month", y);
    autoTable(doc, {
      ...tight,
      startY: y + 8,
      head: [["Month", "Opening", "Earned", "Advance", "Paid", "Deducted", "Closing"]],
      body: d.months.map((m) => [monthLabel(m.month), inrText(m.startInr), inrText(m.creditInr), inrText(m.advancesInr), inrText(m.paidInr), inrText(m.deductedInr), inrText(m.closingInr)]),
      columnStyles: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [i, { halign: "right" as const, ...(i === 6 ? { fontStyle: "bold" as const } : {}) }])),
      didParseCell: (c) => { if (c.section === "head" && c.column.index > 0) c.cell.styles.halign = "right"; },
    });
    y = finalY(doc) + 20;
  }
  return y;
}

/** One employee's ledger statement. `made` is the "generated on" text. */
export async function ledgerPdf(d: StatementData, shop: ShopInfo, made: string, fonts: PdfFonts | null): Promise<Blob> {
  const kit = await start(fonts);
  const { doc, autoTable } = kit;
  const right = pageW(doc) - M;
  let y = letterhead(kit, shop, "EMPLOYEE LEDGER STATEMENT", d.period);
  put(kit, d.name, M, y, { size: 14, bold: true, max: 300 });
  put(kit, [d.role, d.pay].filter(Boolean).join("  ·  "), M, y + 14, { size: 9, color: SOFT, max: 320 });
  put(kit, `Joined ${dmy(d.joinDate)}`, right, y, { size: 9, color: SOFT, align: "right" });
  if (d.phone) put(kit, `Phone ${d.phone}`, right, y + 14, { size: 9, color: SOFT, align: "right" });
  y = summary(kit, y + 28, [
    { label: "Opening balance", value: inrText(d.openingInr) },
    { label: "Earned (credit)", value: inrText(d.creditInr), color: GREEN },
    { label: "Paid / deducted (debit)", value: inrText(d.debitInr), color: RED },
    { label: "Closing balance", value: inrText(d.closingInr), color: d.closingInr < 0 ? RED : d.closingInr > 0 ? GREEN : INK, note: balanceWord(d.closingInr) },
  ]);
  const notes = d.rows.map((r) => [r.mode ? (r.mode === "UPI" ? "UPI" : r.mode.toLowerCase().replace(/^./, (c) => c.toUpperCase())) : "", r.note ?? ""].filter(Boolean).join("  ·  "));
  autoTable(doc, {
    ...tableLook(kit.face),
    startY: y,
    head: [["Date", "Particulars", "Credit", "Debit", "Balance"]],
    body: [
      ["", "Opening balance", "", "", inrText(d.openingInr)],
      ...d.rows.map((r) => [dmy(r.date), TYPE_LABEL[r.type as EntryType] ?? r.type, r.creditInr ? inrText(r.creditInr) : "", r.debitInr ? inrText(r.debitInr) : "", inrText(r.balanceInr)]),
    ],
    foot: [["", "Total", inrText(d.creditInr), inrText(d.debitInr), inrText(d.closingInr)]],
    columnStyles: { 0: { cellWidth: 64 }, 2: { halign: "right", cellWidth: 76 }, 3: { halign: "right", cellWidth: 76 }, 4: { halign: "right", cellWidth: 86, fontStyle: "bold" } },
    didParseCell: (c) => {
      if (c.section !== "body" && c.column.index >= 2) c.cell.styles.halign = "right";
      if (c.section !== "body") return;
      if (c.column.index === 2) c.cell.styles.textColor = GREEN;
      if (c.column.index === 3) c.cell.styles.textColor = RED;
      if (c.column.index === 1 && notes[c.row.index - 1]) c.cell.styles.cellPadding = { top: 5.5, bottom: 16, left: 6, right: 6 };
    },
    didDrawCell: (c) => {
      // the small second line (paid by · note), drawn here so Kannada notes come out right
      const n = c.section === "body" && c.column.index === 1 ? notes[c.row.index - 1] : "";
      if (n) put(kit, n, c.cell.x + 6, c.cell.y + c.cell.height - 7, { size: 7.5, color: SOFT, max: c.cell.width - 12 });
    },
  });
  y = breakdown(kit, finalY(doc) + 24, d);
  if (y + 62 > pageH(doc) - 44) { doc.addPage(); y = 50; }
  put(kit, "Balance = earned − paid − deducted. A minus balance is an advance the employee holds.", M, y, { size: 7.5, color: SOFT });
  y += 44;
  doc.setDrawColor(...SOFT).setLineWidth(0.6).line(M, y, M + 170, y).line(right - 170, y, right, y);
  put(kit, "Employee signature", M, y + 12, { size: 8, color: SOFT });
  put(kit, `For ${shop.name}`, right, y + 12, { size: 8, color: SOFT, align: "right", max: 170 });
  footers(kit, `${shop.name}  ·  Made on ${made}`);
  return doc.output("blob");
}

/** Everyone's balance for a period. */
export async function balancesPdf(rows: BalanceRow[], period: string, shop: ShopInfo, made: string, fonts: PdfFonts | null): Promise<Blob> {
  const kit = await start(fonts, true);
  const { doc, autoTable } = kit;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const sum = (f: (r: BalanceRow) => number) => r2(rows.reduce((a, r) => a + f(r), 0));
  let y = letterhead(kit, shop, "EMPLOYEE BALANCES", period);
  y = summary(kit, y - 6, [
    { label: "Employees", value: String(rows.length) },
    { label: "Earned", value: inrText(sum((r) => r.creditInr)), color: GREEN },
    { label: "Payable to employees", value: inrText(sum((r) => Math.max(0, r.closingInr))) },
    { label: "Advances with employees", value: inrText(sum((r) => Math.max(0, -r.closingInr))), color: RED },
  ]);
  const cols: [string, (r: BalanceRow) => number][] = [
    ["Opening", (r) => r.openingInr], ["Salary", (r) => r.totals.salaryInr], ["Wages", (r) => r.totals.wagesInr], ["Bonus", (r) => r.totals.bonusInr],
    ["Advance", (r) => r.totals.advancesInr], ["Paid", (r) => r.totals.paidInr], ["Deducted", (r) => r.totals.deductedInr], ["Closing", (r) => r.closingInr],
  ];
  autoTable(doc, {
    ...tableLook(kit.face),
    startY: y,
    head: [["Employee", ...cols.map((c) => c[0]), "Status"]],
    body: rows.map((r) => ["", ...cols.map((c) => inrText(c[1](r))), balanceWord(r.closingInr)]),
    foot: [["Total", ...cols.map((c) => inrText(sum(c[1]))), ""]],
    columnStyles: { 0: { cellWidth: 150 }, ...Object.fromEntries(cols.map((_, i) => [i + 1, { halign: "right" as const, ...(i === cols.length - 1 ? { fontStyle: "bold" as const } : {}) }])), 9: { cellWidth: 92, fontSize: 7.5 } },
    didParseCell: (c) => {
      if (c.section !== "body" && c.column.index >= 1 && c.column.index <= cols.length) c.cell.styles.halign = "right";
      if (c.section === "body") c.cell.styles.minCellHeight = 32;
      if (c.section === "body" && c.column.index === cols.length) c.cell.styles.textColor = rows[c.row.index].closingInr < 0 ? RED : rows[c.row.index].closingInr > 0 ? GREEN : INK;
    },
    didDrawCell: (c) => {
      if (c.section !== "body" || c.column.index !== 0) return;
      const r = rows[c.row.index];
      put(kit, r.name, c.cell.x + 6, c.cell.y + 14, { size: 9, bold: true, max: c.cell.width - 12 });
      put(kit, [r.role, r.pay].filter(Boolean).join("  ·  "), c.cell.x + 6, c.cell.y + 25, { size: 7.5, color: SOFT, max: c.cell.width - 12 });
    },
  });
  y = finalY(doc) + 18;
  if (y > pageH(doc) - 56) { doc.addPage(); y = 50; }
  put(kit, "Closing = opening + earned − paid − deducted. A minus balance is an advance the employee holds.", M, y, { size: 7.5, color: SOFT });
  footers(kit, `${shop.name}  ·  Made on ${made}`);
  return doc.output("blob");
}
