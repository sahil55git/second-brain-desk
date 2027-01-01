import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { historyLine } from "../employeeHistory";
import { monthRows, typeTotals, unpostedSalaryMonths } from "../employeeLedger";
import { balancesPdf, ledgerPdf } from "../employeePdf";
import { balanceTables, ledgerTables } from "../employeeTables";
import { totalsRow } from "../exporters";
import { inrText } from "../pdfKit";

describe("history in plain words", () => {
  it("deleted entry says what, when and why", () => {
    const h = historyLine("VOID", { reason: "typed twice", type: "ADV", creditInr: 0, debitInr: 5000, date: "2026-12-05", note: "Diwali" });
    expect(h).toEqual({ kind: "delete", title: "Deleted: Advance given ₹5,000", lines: ["Was dated 05-12-2026 · “Diwali”", "Reason: typed twice"], dates: ["2026-12-05"] });
  });
  it("a moved date shows both dates", () => {
    const h = historyLine("EDIT", { reason: "wrong day", from: { type: "PAY", debitInr: 900, date: "2026-12-31", mode: "CASH" }, to: { type: "PAY", debitInr: 900, date: "2026-11-30", mode: "CASH" } });
    expect(h.lines).toEqual(["Date 31-12-2026 → 30-11-2026", "Reason: wrong day"]);
    expect(h.dates).toEqual(["2026-12-31", "2026-11-30"]);
  });
  it("copes with other and broken records", () => {
    expect(historyLine("ADD", { type: "PAY", amountInr: 2000, mode: "UPI", date: "2027-01-01" }).title).toBe("Added: Salary paid ₹2,000");
    expect(historyLine("PAYROLL", { month: "2026-11", days: 30, earned: 22000, net: 0, advanceRecovered: 22000 }).lines[1]).toBe("Nothing paid out · advance taken off ₹22,000");
    expect(historyLine("EDIT_EMPLOYEE", { from: { monthlySalaryInr: 20000, name: "A" }, to: { monthlySalaryInr: 22000, name: "A" } }).lines).toEqual(["Monthly salary: ₹20,000 → ₹22,000"]);
    expect(historyLine("SOMETHING_NEW", null).title).toBe("something new");
  });
});

describe("months with no salary posted", () => {
  it("lists finished months only, from the start of the ledger", () => {
    const l = [{ month: "2026-11", type: "ADV" }, { month: "2027-01", type: "PAY" }];
    expect(unpostedSalaryMonths("2026-11", l, "2027-01")).toEqual(["2026-11", "2026-12"]);
    expect(unpostedSalaryMonths("2020-01", [...l, { month: "2026-11", type: "EARN" }], "2027-01")).toEqual(["2026-12"]);
    expect(unpostedSalaryMonths("2027-01", [{ month: "2027-01", type: "ADV" }], "2027-01")).toEqual([]);
    expect(unpostedSalaryMonths("2026-01", [], "2027-01")).toEqual([]);
  });
});

describe("detail behind the totals", () => {
  const l = [
    { month: "2026-11", type: "ADV", mode: "CASH", creditInr: 0, debitInr: 5000 },
    { month: "2027-01", type: "EARN", mode: null, creditInr: 22000, debitInr: 0 },
    { month: "2027-01", type: "PAY", mode: "UPI", creditInr: 0, debitInr: 17000 },
  ];
  it("splits by kind and by how it was paid", () => expect(typeTotals(l)).toMatchObject({ salaryInr: 22000, advancesInr: 5000, paidInr: 17000, cashInr: 5000, upiInr: 17000, entries: 3 }));
  it("month by month carries the balance through an empty month", () =>
    expect(monthRows(l).map((m) => [m.month, m.startInr, m.closingInr])).toEqual([["2026-11", 0, -5000], ["2026-12", -5000, -5000], ["2027-01", -5000, 0]]));
});

describe("employee PDFs", () => {
  const f = (w: number) => readFileSync(`public/fonts/inter-pdf-${w}.ttf`).toString("base64");
  const fonts = { regular: f(400), bold: f(700) };
  const shop = { name: "MAHADEV TRADERS", address: "Bidar" };
  const head = async (b: Blob) => Buffer.from(await b.arrayBuffer()).subarray(0, 5).toString();
  it("makes a statement (long and empty) and a balance list", async () => {
    const row = { date: "2026-12-05", type: "ADV", mode: "CASH", note: "test", creditInr: 0, debitInr: 100, balanceInr: -100 };
    const d = { name: "Ram", role: "Counter", pay: "₹22,000 a month", joinDate: "2026-11-01", phone: null, period: "All history", openingInr: 0, creditInr: 0, debitInr: 8000, closingInr: -8000, rows: Array.from({ length: 80 }, () => row), totals: typeTotals([row]), months: monthRows([{ ...row, month: "2026-12" }], 0, { first: "2026-11", last: "2027-01" }) };
    expect(await head(await ledgerPdf(d, shop, "today", fonts))).toBe("%PDF-");
    expect(await head(await ledgerPdf({ ...d, rows: [] }, shop, "today", fonts))).toBe("%PDF-");
    expect(await head(await balancesPdf([{ name: "Ram", role: "Counter", pay: "", openingInr: 0, creditInr: 1, debitInr: 2, closingInr: -1, totals: typeTotals([]) }], "Dec 2026", shop, "today", fonts))).toBe("%PDF-");
  });
  it("writes rupees the Indian way", () => expect(inrText(-128520)).toBe("−₹1,28,520"));
});

describe("employee Excel tables", () => {
  const row = { date: "2026-12-05", month: "2026-12", type: "ADV", mode: "CASH", note: "Diwali", editNote: null, enteredBy: "Sahil", creditInr: 0, debitInr: 100, balanceInr: -100 };
  const p = { name: "Ram", role: "Counter", pay: "x", joinDate: "2026-11-01", phone: "9999999999", openingInr: 0, creditInr: 0, debitInr: 100, closingInr: -100, totals: typeTotals([row]), rows: [row], months: monthRows([row]) };
  it("gives every entry with who, how and why, and totals that match the ledger", () => {
    const [sum, entries, months] = ledgerTables(p);
    expect(sum.rows.find((r) => r.k === "Phone")).toEqual({ k: "Phone", v: "", info: "9999999999" });
    expect(entries.rows[1]).toMatchObject({ date: "2026-12-05", type: "Advance given", mode: "Cash", note: "Diwali", debit: 100, balance: -100, by: "Sahil" });
    expect(totalsRow(entries)).toEqual({ credit: 0, debit: 100 });
    expect(totalsRow(months)).toMatchObject({ adv: 100, paid: 0 });
  });
  it("the balance book lists everyone", () => {
    const t = balanceTables([{ ...p, active: true, lastDate: "2026-12-05", lastText: "Advance" }], [p]);
    expect(t.map((x) => x.title)).toEqual(["Balances", "Month by month", "All entries"]);
    expect(t[2].rows[1]).toMatchObject({ name: "Ram", debit: 100 });
  });
});
