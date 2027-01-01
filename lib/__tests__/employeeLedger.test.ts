import { describe, expect, it } from "vitest";
import { ENTRY_GROUPS, ENTRY_TYPES, daysText, balanceOf, earnedForDays, ledgerCsv, ledgerForPeriod, monthsBetween, parsePeriod, periodLabel, periodQuery, payrollNet, payrollSettle, recentMonths, validateEntry, validateReason, withRunning } from "../employeeLedger";

describe("employee ledger rules", () => {
  it("balance = earned − paid; negative is an advance", () => {
    expect(balanceOf([{ creditInr: 15000, debitInr: 0 }, { creditInr: 0, debitInr: 5000 }])).toBe(10000);
    expect(balanceOf([{ creditInr: 0, debitInr: 3000 }])).toBe(-3000);
  });
  it("running balance starts from the opening", () => {
    const r = withRunning([{ creditInr: 1000, debitInr: 0 }, { creditInr: 0, debitInr: 400 }], 200);
    expect(r.map((x) => x.balanceInr)).toEqual([1200, 800]);
  });
  it("salary is monthly ÷ 30 per day present", () => {
    expect(earnedForDays(15000, 30)).toBe(15000);
    expect(earnedForDays(15000, 15)).toBe(7500);
    expect(earnedForDays(15000, -4)).toBe(0);
  });
  it("month-end takes the advance off", () => {
    expect(payrollNet(15000, -4000)).toEqual({ net: 11000, advanceRecovered: 4000, carryForward: 0 });
    expect(payrollNet(15000, 0).net).toBe(15000);
  });
  it("an advance bigger than the month's salary carries forward", () => {
    expect(payrollNet(5000, -8000)).toEqual({ net: 0, advanceRecovered: 5000, carryForward: -3000 });
  });
  it("entry validation: side, mode and limits", () => {
    const adv = validateEntry({ type: "ADV", amountInr: 2000, mode: "UPI" });
    expect(adv).toMatchObject({ ok: true, debitInr: 2000, creditInr: 0, mode: "UPI" });
    const bonus = validateEntry({ type: "BONUS", amountInr: 500 });
    expect(bonus).toMatchObject({ ok: true, creditInr: 500, debitInr: 0, mode: null });
    expect(validateEntry({ type: "ADV", amountInr: 0 }).ok).toBe(false);
    expect(validateEntry({ type: "ADV", amountInr: 99_999_999 }).ok).toBe(false);
    expect(validateEntry({ type: "NOPE", amountInr: 5 }).ok).toBe(false);
    expect(validateEntry({ type: "ADV", amountInr: 5, date: "31/10" }).ok).toBe(false);
  });
  it("a change needs a reason", () => {
    expect(validateReason("  ").ok).toBe(false);
    expect(validateReason("typo").ok).toBe(true);
  });
  it("recent months run back across a year end", () => {
    expect(recentMonths("2026-02", 3)).toEqual(["2026-02", "2026-01", "2025-12"]);
  });
  it("csv escapes commas and quotes", () => {
    const c = ledgerCsv("Ram", "2026-10", 0, [{ date: "2026-10-05", type: "ADV", mode: "CASH", note: 'Diwali, "advance"', creditInr: 0, debitInr: 2000, balanceInr: -2000 }]);
    expect(c).toContain('"Diwali, ""advance"""');
  });
  it("half days count: 15½ days is half a day more than 15", () => {
    expect(earnedForDays(15000, 15.5)).toBe(7750);
    expect(earnedForDays(15000, NaN)).toBe(0);
  });
  it("take off only part of the advance: the rest stays with him", () => {
    expect(payrollSettle(15000, -10000, 0, 2000)).toMatchObject({ net: 13000, advanceRecovered: 2000, advanceLeft: 8000, carryForward: -8000 });
    expect(payrollSettle(15000, -10000, 0, 0)).toMatchObject({ net: 15000, advanceRecovered: 0, advanceLeft: 10000, carryForward: -10000 });
  });
  it("take-off can never be more than the advance or the salary", () => {
    expect(payrollSettle(15000, -4000, 0, 9000)).toMatchObject({ net: 11000, advanceRecovered: 4000, advanceLeft: 0 });
    expect(payrollSettle(5000, -8000, 0, 7000)).toMatchObject({ net: 0, advanceRecovered: 5000, carryForward: -3000 });
    expect(payrollSettle(15000, -4000, 0, -50).advanceRecovered).toBe(0);
  });
  it("this month's fines come off first and are not called an advance", () => {
    expect(payrollSettle(15000, -200, 200)).toMatchObject({ net: 14800, advanceRecovered: 0, deducted: 200, advanceLeft: 0 });
    // advance 7000, fine 500, 12000 earned: pays 4500, all taken off
    expect(payrollSettle(12000, -7500, 500)).toMatchObject({ net: 4500, advanceRecovered: 7000, deducted: 500, carryForward: 0 });
    // a balance owed from before is paid with the salary
    expect(payrollSettle(15000, 2000)).toMatchObject({ net: 17000, advanceRecovered: 0 });
  });
  it("every entry type is in exactly one menu category", () => {
    const listed = ENTRY_GROUPS.flatMap((g) => g.types).sort();
    expect(listed).toEqual(Object.keys(ENTRY_TYPES).sort());
  });
  it("days text, including none", () => {
    expect(daysText(0)).toBe("0 days");
    expect(daysText(0.5)).toBe("½ day");
    expect(daysText(2.5)).toBe("2½ days");
  });
});

describe("ledger period", () => {
  const L = (date: string, creditInr: number, debitInr: number, month = date.slice(0, 7)) => ({ date, month, creditInr, debitInr });
  const lines = [L("2026-11-05", 0, 5000), L("2026-11-30", 22000, 0), L("2027-01-01", 0, 3000)];
  const get = (o: Record<string, string>) => (k: string) => o[k] ?? null;
  it("lists the months with no entries too", () => {
    expect(monthsBetween("2026-11", "2027-01")).toEqual(["2027-01", "2026-12", "2026-11"]);
    expect(monthsBetween("2027-01", "2027-01")).toEqual(["2027-01"]);
  });
  it("nothing chosen = all history from zero", () => {
    expect(ledgerForPeriod(lines, {})).toMatchObject({ openingInr: 0, creditInr: 22000, debitInr: 8000, closingInr: 14000 });
    expect(periodQuery({})).toBe("");
    expect(periodLabel({})).toBe("All history");
  });
  it("an empty month carries the balance through", () => {
    expect(ledgerForPeriod(lines, { month: "2026-12" })).toEqual({ openingInr: 17000, creditInr: 0, debitInr: 0, closingInr: 17000, rows: [] });
  });
  it("custom dates include both ends and bring the earlier balance in", () => {
    const r = ledgerForPeriod(lines, { from: "2026-11-30", to: "2027-01-01" });
    expect(r.openingInr).toBe(-5000);
    expect(r.rows.map((x) => x.balanceInr)).toEqual([17000, 14000]);
    expect(ledgerForPeriod(lines, { to: "2026-11-30" }).closingInr).toBe(17000);
  });
  it("checks the dates", () => {
    expect(parsePeriod(get({}))).toEqual({ ok: true, period: {} });
    expect(parsePeriod(get({ from: "2026-11-01", to: "2026-12-31" }))).toEqual({ ok: true, period: { from: "2026-11-01", to: "2026-12-31" } });
    expect(parsePeriod(get({ from: "2027-01-01", to: "2026-12-31" })).ok).toBe(false);
    expect(parsePeriod(get({ month: "2026-13" })).ok).toBe(false);
  });
});
