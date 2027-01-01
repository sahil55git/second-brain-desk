// Employee ledger rules — pure functions, no database. The same numbers are used by the API
// (to write rows) and by the screen (to show them), so the two can never disagree.

export type EntryType = "EARN" | "WAGE" | "BONUS" | "ADV" | "PAY" | "CUT" | "OPEN";
export type PayType = "MONTHLY" | "DAILY";
export type Mode = "CASH" | "UPI" | "BANK";

export const ENTRY_TYPES: Record<Exclude<EntryType, "OPEN">, { label: string; side: "credit" | "debit"; moves: boolean; help: string }> = {
  EARN: { label: "Salary earned", side: "credit", moves: false, help: "Adds to what the shop owes the person. Month-end salary does this for you." },
  WAGE: { label: "Daily wages", side: "credit", moves: false, help: "Days worked × the daily wage. The Daily wages tab enters many people for a day in one go." },
  BONUS: { label: "Bonus / overtime", side: "credit", moves: false, help: "Extra earned money: bonus, overtime, festival gift." },
  ADV: { label: "Advance given", side: "debit", moves: true, help: "Money given before it is earned. It comes off the next salary by itself. At month-end you can take off only part of it." },
  PAY: { label: "Salary paid", side: "debit", moves: true, help: "Money paid out against what is owed." },
  CUT: { label: "Deduction", side: "debit", moves: false, help: "Fine, damage, late. Reduces what is owed. No cash moves. Absent days are taken care of by the days present at month-end, so do not enter them again here." },
};
/** The entry types by category, for menus: what adds to the balance, what pays out, what only reduces it. */
export const ENTRY_GROUPS: { title: string; types: Exclude<EntryType, "OPEN">[] }[] = [
  { title: "EARNED — adds to what the shop owes", types: ["EARN", "WAGE", "BONUS"] },
  { title: "PAID OUT — money given to the person", types: ["ADV", "PAY"] },
  { title: "DEDUCTED — no cash moves", types: ["CUT"] },
];
export const ENTRY_ICON: Record<Exclude<EntryType, "OPEN">, string> = { EARN: "💰", WAGE: "🧑‍🏭", BONUS: "🎁", ADV: "💸", PAY: "💵", CUT: "➖" };
export const TYPE_LABEL: Record<EntryType, string> = { ...Object.fromEntries(Object.entries(ENTRY_TYPES).map(([k, v]) => [k, v.label])), OPEN: "Opening balance" } as Record<EntryType, string>;

export const MAX_AMOUNT_INR = 10_000_000;
export const MONTH_DAYS = 30; // salary is monthly ÷ 30, whatever the calendar month

export const isMonth = (m: unknown): m is string => typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export interface LedgerLine {
  creditInr: number;
  debitInr: number;
}

/** What the shop owes the person (positive) or the person owes the shop (negative). */
export function balanceOf(lines: LedgerLine[]): number {
  return round2(lines.reduce((a, l) => a + (l.creditInr || 0) - (l.debitInr || 0), 0));
}

/** Add a running balance to each line, starting from the opening balance. */
export function withRunning<T extends LedgerLine>(lines: T[], opening = 0): (T & { balanceInr: number })[] {
  let run = opening;
  return lines.map((l) => {
    run = round2(run + (l.creditInr || 0) - (l.debitInr || 0));
    return { ...l, balanceInr: run };
  });
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Salary earned for the days present: monthly × days ÷ 30, to the rupee. Half days count (15.5 days is 15½). */
export function earnedForDays(monthlySalaryInr: number, daysPresent: number): number {
  const d = Number.isFinite(daysPresent) ? Math.max(0, Math.min(31, Math.round(daysPresent * 2) / 2)) : 0;
  return Math.round((monthlySalaryInr * d) / MONTH_DAYS);
}

export interface PayrollSettle {
  /** Cash payable now. */
  net: number;
  /** How much of the advance comes off this salary. */
  advanceRecovered: number;
  /** Advance still with the person after this salary (0 when it is all taken off). */
  advanceLeft: number;
  /** This month's fines / absent-day deductions that came off. They are not an advance. */
  deducted: number;
  /** Negative: what the person still holds (advance + any deduction the salary could not cover). */
  carryForward: number;
}

/**
 * Month-end settlement for one person.
 *  - earned   what the days present earned
 *  - carried  the balance brought to this salary (an advance is negative); it already contains this month's deductions
 *  - cuts     this month's deductions (fines, absent days). Counted inside `carried`, kept apart so they are not called an advance
 *  - takeOff  how much of the advance to take off this time. Left out = all of it (it comes off by itself).
 *             It can never be more than the advance, nor more than the salary left after the deductions.
 */
export function payrollSettle(earned: number, carried: number, cuts = 0, takeOff?: number | null): PayrollSettle {
  const fines = Math.max(0, round2(cuts));
  const before = round2(carried + fines); // the balance before this month's deductions
  const advance = before < 0 ? -before : 0;
  const owed = before > 0 ? before : 0;
  const most = Math.min(advance, Math.max(0, round2(earned - fines)));
  const asked = takeOff == null || !Number.isFinite(takeOff) ? most : Math.max(0, Math.min(round2(takeOff), most));
  const net = Math.max(0, round2(earned + owed - fines - asked));
  return { net, advanceRecovered: asked, advanceLeft: round2(advance - asked), deducted: fines, carryForward: round2(earned + before - fines - net) };
}

/** Month-end: earned for the month plus whatever was carried (an advance is a negative carry). */
export function payrollNet(earned: number, carried: number): { net: number; advanceRecovered: number; carryForward: number } {
  const { net, advanceRecovered, carryForward } = payrollSettle(earned, carried);
  return { net, advanceRecovered, carryForward };
}

/** Salary and movements for one selected month. Earlier entries belong in openingInr. */
export function monthlySalarySummary(
  openingInr: number,
  lines: (LedgerLine & { type: string })[],
  estimatedSalaryInr: number,
) {
  const salaryRows = lines.filter((line) => line.type === "EARN");
  const posted = salaryRows.length > 0;
  const salaryInr = posted ? balanceOf(salaryRows) : estimatedSalaryInr;
  const debitFor = (type: EntryType) => round2(lines.reduce((sum, line) => sum + (line.type === type ? line.debitInr : 0), 0));
  const advancesInr = debitFor("ADV");
  const paidInr = debitFor("PAY");
  const deductionsInr = debitFor("CUT");
  const closingInr = round2(openingInr + balanceOf(lines) + (posted ? 0 : salaryInr));
  return { posted, salaryInr, advancesInr, paidInr, deductionsInr, closingInr };
}

export type EntryInput = { type?: unknown; amountInr?: unknown; mode?: unknown; note?: unknown; date?: unknown };
export type EntryOk = { ok: true; type: Exclude<EntryType, "OPEN">; amountInr: number; mode: Mode | null; note: string | null; date: string | null; creditInr: number; debitInr: number };

export function validateEntry(i: EntryInput): EntryOk | { ok: false; error: string } {
  const type = typeof i.type === "string" && i.type in ENTRY_TYPES ? (i.type as keyof typeof ENTRY_TYPES) : null;
  if (!type) return { ok: false, error: "Choose what kind of entry this is." };
  const amount = Number(i.amountInr);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Type the amount in rupees." };
  if (amount > MAX_AMOUNT_INR) return { ok: false, error: "That amount is too large. Check the zeros." };
  const def = ENTRY_TYPES[type];
  const mode: Mode | null = def.moves ? (i.mode === "UPI" || i.mode === "BANK" ? i.mode : "CASH") : null;
  const note = typeof i.note === "string" && i.note.trim() ? i.note.trim().slice(0, 200) : null;
  if (i.date != null && i.date !== "" && !isDate(i.date)) return { ok: false, error: "That date is not valid." };
  const a = round2(amount);
  return { ok: true, type, amountInr: a, mode, note, date: isDate(i.date) ? i.date : null, creditInr: def.side === "credit" ? a : 0, debitInr: def.side === "debit" ? a : 0 };
}

/** Editing or deleting an entry always needs a reason. */
export function validateReason(r: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const s = typeof r === "string" ? r.trim() : "";
  return s.length >= 3 ? { ok: true, reason: s.slice(0, 200) } : { ok: false, error: "Write a reason (at least 3 letters)." };
}

export function monthLabel(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
}
/** Last `n` months ending at `current` ("YYYY-MM"), newest first. */
export function recentMonths(current: string, n = 12): string[] {
  const [y, mo] = current.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, mo - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

/** Every month from `first` to `last` ("YYYY-MM"), newest first, including months with no entries. */
export function monthsBetween(first: string, last: string): string[] {
  const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  const count = Math.min(600, Math.max(1, n(last) - n(first) + 1));
  return recentMonths(last, count);
}

/** Finished months with no "salary earned" line, oldest first, from joining or the first entry (the later one).
 *  Until they are posted, every payment in them shows as an advance. Months before the ledger began are left out. */
export function unpostedSalaryMonths(joinMonth: string, lines: { month: string; type: string }[], current: string): string[] {
  const first = lines.map((l) => l.month).sort()[0];
  if (!first) return [];
  const start = first > joinMonth ? first : joinMonth;
  const posted = new Set(lines.filter((l) => l.type === "EARN").map((l) => l.month));
  return start >= current ? [] : monthsBetween(start, current).filter((m) => m < current && !posted.has(m)).reverse();
}

export interface TypeTotals { salaryInr: number; wagesInr: number; wageDays: number; bonusInr: number; openingInr: number; advancesInr: number; paidInr: number; deductedInr: number; cashInr: number; upiInr: number; bankInr: number; entries: number }
type DetailLine = LedgerLine & { type: string; mode?: string | null; days?: number | null };
/** What the credits and debits are made of: salary, wages, bonus / advances, payments, deductions, and how the money went out. */
export function typeTotals(lines: DetailLine[]): TypeTotals {
  const c = (t: EntryType) => round2(lines.reduce((a, l) => a + (l.type === t ? l.creditInr : 0), 0));
  const d = (t: EntryType) => round2(lines.reduce((a, l) => a + (l.type === t ? l.debitInr : 0), 0));
  const m = (x: Mode) => round2(lines.reduce((a, l) => a + (l.mode === x ? l.debitInr : 0), 0));
  return {
    salaryInr: c("EARN"), wagesInr: c("WAGE"), wageDays: lines.reduce((a, l) => a + (l.type === "WAGE" ? l.days ?? 0 : 0), 0), bonusInr: c("BONUS"),
    openingInr: balanceOf(lines.filter((l) => l.type === "OPEN")), advancesInr: d("ADV"), paidInr: d("PAY"), deductedInr: d("CUT"),
    cashInr: m("CASH"), upiInr: m("UPI"), bankInr: m("BANK"), entries: lines.length,
  };
}

export interface MonthRow extends TypeTotals { month: string; startInr: number; creditInr: number; debitInr: number; closingInr: number }
/** One line per month, oldest first, months with no entries included, each starting from the balance before it. */
export function monthRows(lines: (DetailLine & { month: string })[], openingInr = 0, span?: { first: string; last: string }): MonthRow[] {
  const ms = lines.map((l) => l.month).sort();
  const first = span?.first ?? ms[0];
  const last = span?.last ?? ms[ms.length - 1];
  if (!first || !last) return [];
  let run = openingInr;
  return monthsBetween(first, last).reverse().map((month) => {
    const mine = lines.filter((l) => l.month === month);
    const startInr = run;
    run = round2(run + balanceOf(mine));
    return { month, startInr, creditInr: round2(mine.reduce((a, l) => a + l.creditInr, 0)), debitInr: round2(mine.reduce((a, l) => a + l.debitInr, 0)), closingInr: run, ...typeTotals(mine) };
  });
}

/** What a ledger or report covers: one month, a date range (either end may be open), or nothing set = all history. */
export interface Period { month?: string; from?: string; to?: string }

export function parsePeriod(get: (key: string) => string | null): { ok: true; period: Period } | { ok: false; error: string } {
  const month = get("month");
  const from = get("from");
  const to = get("to");
  if (month) return isMonth(month) ? { ok: true, period: { month } } : { ok: false, error: "That month is not valid." };
  if ((from && !isDate(from)) || (to && !isDate(to))) return { ok: false, error: "That date is not valid." };
  if (from && to && from > to) return { ok: false, error: "The from date is after the to date." };
  return { ok: true, period: { ...(from ? { from } : {}), ...(to ? { to } : {}) } };
}

/** "?month=…", "?from=…&to=…" or "" for all history. */
export function periodQuery(p: Period): string {
  const q = new URLSearchParams();
  if (p.month) q.set("month", p.month);
  else {
    if (p.from) q.set("from", p.from);
    if (p.to) q.set("to", p.to);
  }
  const t = q.toString();
  return t ? `?${t}` : "";
}

export function periodLabel(p: Period): string {
  const dmy = (d: string) => d.split("-").reverse().join("-");
  if (p.month) return monthLabel(p.month);
  if (p.from && p.to) return p.from === p.to ? dmy(p.from) : `${dmy(p.from)} to ${dmy(p.to)}`;
  if (p.from) return `From ${dmy(p.from)}`;
  if (p.to) return `Up to ${dmy(p.to)}`;
  return "All history";
}

/** The lines inside the period with a running balance; everything earlier goes into the opening balance.
 *  A month uses the month the entry belongs to; a date range uses the entry's own date. Lines must come in date order. */
export function ledgerForPeriod<T extends LedgerLine & { date: string; month: string }>(lines: T[], p: Period) {
  const before = (l: T) => (p.month ? l.month < p.month : !!p.from && l.date < p.from);
  const inside = (l: T) => (p.month ? l.month === p.month : (!p.from || l.date >= p.from) && (!p.to || l.date <= p.to));
  const openingInr = balanceOf(lines.filter(before));
  const rows = withRunning(lines.filter(inside), openingInr);
  const creditInr = round2(rows.reduce((a, l) => a + l.creditInr, 0));
  const debitInr = round2(rows.reduce((a, l) => a + l.debitInr, 0));
  return { openingInr, creditInr, debitInr, closingInr: round2(openingInr + creditInr - debitInr), rows };
}

// ---------------------------------------------------------------------------
// Daily wages: people paid per day worked (hamali, loading, seasonal crushing help)
// ---------------------------------------------------------------------------
export const MAX_DAILY_WAGE_INR = 50_000;
export const payTypeOf = (v: unknown): PayType => (v === "DAILY" ? "DAILY" : "MONTHLY");

/** Days worked on one line: 0.5 steps (half day), 0.5 to 31. Null when not a sensible number. */
export function cleanDays(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 31) return null;
  return Math.round(n * 2) / 2 || null;
}

/** "1 day × ₹600", "½ day × ₹600", "2½ days × ₹600" */
export function daysText(days: number): string {
  if (!(days > 0)) return "0 days";
  const whole = Math.floor(days);
  const half = days - whole >= 0.5;
  const n = whole === 0 ? "½" : `${whole}${half ? "½" : ""}`;
  return `${n} day${days > 1 ? "s" : ""}`;
}

export const wageAmount = (days: number, rateInr: number) => round2(days * rateInr);

export interface WageRowIn { employeeId?: unknown; days?: unknown; rateInr?: unknown; paidNow?: unknown; mode?: unknown; note?: unknown }
export interface WageRowOk { employeeId: string; days: number; rateInr: number; amountInr: number; paidNow: boolean; mode: Mode; note: string }

/** One day's wages for several people, checked. Rows with no days (absent) are left out. */
export function validateWages(body: { date?: unknown; rows?: unknown }): { ok: true; date: string; rows: WageRowOk[] } | { ok: false; error: string } {
  if (!isDate(body.date)) return { ok: false, error: "Choose the date." };
  const raw = Array.isArray(body.rows) ? (body.rows as WageRowIn[]) : [];
  const rows: WageRowOk[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const id = typeof r.employeeId === "string" ? r.employeeId : "";
    if (!id || seen.has(id)) continue;
    const days = r.days === 0 || r.days === "0" || r.days == null || r.days === "" ? null : cleanDays(r.days);
    if (days == null) {
      if (r.days === 0 || r.days === "0" || r.days == null || r.days === "") continue; // absent
      return { ok: false, error: "Days worked must be ½ to 31." };
    }
    const rate = Number(r.rateInr);
    if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_DAILY_WAGE_INR) return { ok: false, error: "Type the daily wage in rupees for everyone who worked." };
    seen.add(id);
    const note = typeof r.note === "string" ? r.note.trim().slice(0, 120) : "";
    rows.push({ employeeId: id, days, rateInr: round2(rate), amountInr: wageAmount(days, rate), paidNow: r.paidNow === true, mode: r.mode === "UPI" || r.mode === "BANK" ? r.mode : "CASH", note });
  }
  if (!rows.length) return { ok: false, error: "Mark at least one person as worked." };
  return { ok: true, date: body.date, rows };
}

/** Month-end for a daily-wage person: what the wage days earned this month and what is still owed. */
export function dailyMonth(lines: { type: string; month: string; days?: number | null; creditInr: number }[], month: string): { days: number; earnedInr: number } {
  const w = lines.filter((l) => l.month === month && l.type === "WAGE");
  return { days: Math.round(w.reduce((a, l) => a + (l.days || 0), 0) * 2) / 2, earnedInr: round2(w.reduce((a, l) => a + l.creditInr, 0)) };
}
