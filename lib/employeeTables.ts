// What goes into the employee Excel files: every detail, one sheet per question. Pure, tested.
import type { ExportCol, ExportTable } from "./exporters";
import { monthLabel, TYPE_LABEL, type EntryType, type MonthRow, type TypeTotals } from "./employeeLedger";

const T = (key: string, label: string): ExportCol => ({ key, label });
const M = (key: string, label: string, sum = false): ExportCol => ({ key, label, num: true, money: true, ...(sum ? { sum: true } : {}) });
const N = (key: string, label: string, sum = false): ExportCol => ({ key, label, num: true, ...(sum ? { sum: true } : {}) });
export const MODE_NAME: Record<string, string> = { CASH: "Cash", UPI: "UPI", BANK: "Bank" };
export const standing = (n: number) => (n > 0 ? "We owe" : n < 0 ? "Advance with him" : "Settled");

export interface EntryLine { date: string; month: string; type: string; days?: number | null; creditInr: number; debitInr: number; balanceInr: number; mode: string | null; note: string | null; editNote?: string | null; enteredBy?: string | null }
export interface PersonLedger { name: string; role: string; pay: string; joinDate: string; phone: string | null; openingInr: number; creditInr: number; debitInr: number; closingInr: number; totals: TypeTotals; rows: EntryLine[]; months: MonthRow[] }

const entryCols = (who: boolean): ExportCol[] => [...(who ? [T("name", "Employee")] : []), T("date", "Date"), T("month", "Salary month"), T("type", "Entry"), N("days", "Days"), T("mode", "Paid by"), T("note", "Note"), M("credit", "Credit (earned)", true), M("debit", "Debit (paid)", true), M("balance", "Balance after"), T("by", "Entered by"), T("edit", "Changed")];
const entryRows = (p: PersonLedger) => [
  { name: p.name, date: "", month: "", type: "Opening balance", days: "", mode: "", note: "", credit: "", debit: "", balance: p.openingInr, by: "", edit: "" },
  ...p.rows.map((r) => ({ name: p.name, date: r.date, month: monthLabel(r.month), type: TYPE_LABEL[r.type as EntryType] ?? r.type, days: r.days ?? "", mode: r.mode ? MODE_NAME[r.mode] ?? r.mode : "", note: r.note ?? "", credit: r.creditInr || "", debit: r.debitInr || "", balance: r.balanceInr, by: r.enteredBy ?? "", edit: r.editNote ?? "" })),
];
const monthCols = (who: boolean): ExportCol[] => [...(who ? [T("name", "Employee")] : []), T("month", "Month"), M("start", "Opening"), M("salary", "Salary earned", true), M("wages", "Daily wages", true), M("bonus", "Bonus / overtime", true), M("adv", "Advances given", true), M("paid", "Salary paid", true), M("cut", "Deductions", true), M("close", "Closing"), N("n", "Entries", true)];
const monthData = (p: PersonLedger) => p.months.map((m) => ({ name: p.name, month: monthLabel(m.month), start: m.startInr, salary: m.salaryInr, wages: m.wagesInr, bonus: m.bonusInr, adv: m.advancesInr, paid: m.paidInr, cut: m.deductedInr, close: m.closingInr, n: m.entries }));

export function ledgerTables(p: PersonLedger): ExportTable[] {
  const t = p.totals;
  const sum: [string, string | number][] = [
    ["Employee", p.name], ["Work", p.role], ["Pay", p.pay], ["Joined", p.joinDate.split("-").reverse().join("-")], ["Phone", p.phone ?? ""],
    ["Opening balance", p.openingInr], ["Salary earned", t.salaryInr], ["Daily wages", t.wagesInr], ["Bonus / overtime", t.bonusInr], ["Total earned (credit)", p.creditInr],
    ["Advances given", t.advancesInr], ["Salary paid", t.paidInr], ["Deductions", t.deductedInr], ["Total paid / deducted (debit)", p.debitInr],
    ["Closing balance", p.closingInr], ["Standing", standing(p.closingInr)], ["Paid out by cash", t.cashInr], ["Paid out by UPI", t.upiInr], ["Paid out by bank", t.bankInr], ["Number of entries", String(t.entries)],
  ];
  return [
    { title: "Summary", cols: [T("k", "Detail"), M("v", "Amount"), T("info", "Information")], rows: sum.map(([k, v]) => (typeof v === "string" ? { k, v: "", info: v } : { k, v, info: "" })) },
    { title: "Entries", cols: entryCols(false), rows: entryRows(p) },
    { title: "Month by month", cols: monthCols(false), rows: monthData(p) },
  ];
}

export interface BalanceLine { name: string; role: string; pay: string; phone: string | null; joinDate: string; active: boolean; openingInr: number; creditInr: number; debitInr: number; closingInr: number; totals: TypeTotals; lastDate: string; lastText: string }
export function balanceTables(rows: BalanceLine[], people: PersonLedger[]): ExportTable[] {
  return [
    {
      title: "Balances",
      cols: [T("name", "Employee"), T("role", "Work"), T("pay", "Pay"), T("join", "Joined"), T("phone", "Phone"), T("active", "Working"), M("open", "Opening", true), M("salary", "Salary earned", true), M("wages", "Daily wages", true), M("bonus", "Bonus / overtime", true), M("credit", "Total earned", true), M("adv", "Advances given", true), M("paid", "Salary paid", true), M("cut", "Deductions", true), M("debit", "Total paid / deducted", true), M("close", "Closing balance", true), T("st", "Standing"), T("last", "Last entry"), T("lastText", "Last entry was")],
      rows: rows.map((r) => ({ name: r.name, role: r.role, pay: r.pay, join: r.joinDate, phone: r.phone ?? "", active: r.active ? "Yes" : "Left", open: r.openingInr, salary: r.totals.salaryInr, wages: r.totals.wagesInr, bonus: r.totals.bonusInr, credit: r.creditInr, adv: r.totals.advancesInr, paid: r.totals.paidInr, cut: r.totals.deductedInr, debit: r.debitInr, close: r.closingInr, st: standing(r.closingInr), last: r.lastDate, lastText: r.lastText })),
    },
    { title: "Month by month", cols: monthCols(true), rows: people.flatMap(monthData) },
    { title: "All entries", cols: entryCols(true), rows: people.flatMap(entryRows) },
  ];
}
