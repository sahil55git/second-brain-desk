// The employee ledger's history in plain words: what was added, changed or deleted, when and why.
// Pure functions (tested); the screen only lays them out.
import { daysText, isDate, monthLabel, TYPE_LABEL, type EntryType } from "./employeeLedger";

export type HistoryKind = "add" | "edit" | "delete" | "other";
export interface HistoryLine { kind: HistoryKind; title: string; lines: string[]; /** the entry's own date(s), "YYYY-MM-DD" */ dates: string[] }
type D = Record<string, unknown>;

const obj = (v: unknown): D => (v && typeof v === "object" && !Array.isArray(v) ? (v as D) : {});
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const rs = (v: unknown) => `₹${num(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const dmy = (d: unknown) => (isDate(d) ? d.split("-").reverse().join("-") : "");
const label = (t: unknown) => TYPE_LABEL[t as EntryType] ?? (t ? String(t) : "Entry");
const amount = (d: D) => num(d.amountInr) || num(d.creditInr) || num(d.debitInr);
const mode = (m: unknown) => (m === "CASH" ? "cash" : m === "UPI" ? "UPI" : m === "BANK" ? "bank" : "");

const FIELD: Record<string, string> = { name: "Name", role: "Work", phone: "Phone", payType: "Paid", monthlySalaryInr: "Monthly salary", dailyWageInr: "Daily wage", active: "Working here" };
const fieldText = (k: string, v: unknown) =>
  v == null || v === "" ? "blank" : k === "payType" ? (v === "DAILY" ? "by the day" : "by the month") : k.endsWith("Inr") ? rs(v) : typeof v === "boolean" ? (v ? "yes" : "no, has left") : String(v);

export function historyLine(action: string, detail: unknown): HistoryLine {
  const d = obj(detail);
  const why = typeof d.reason === "string" && d.reason ? `Reason: ${d.reason}` : "";
  const on = (x: unknown) => (dmy(x) ? ` · dated ${dmy(x)}` : "");
  switch (action) {
    case "ADD":
      return { kind: "add", title: `Added: ${label(d.type)} ${rs(amount(d))}`, lines: [[dmy(d.date) && `Dated ${dmy(d.date)}`, mode(d.mode) && `by ${mode(d.mode)}`, d.reason === "late" ? "late arrival" : ""].filter(Boolean).join(" · ")].filter(Boolean), dates: isDate(d.date) ? [d.date] : [] };
    case "VOID":
      return { kind: "delete", title: `Deleted: ${label(d.type)} ${rs(amount(d))}`, lines: [[dmy(d.date) && `Was dated ${dmy(d.date)}`, d.note ? `“${d.note}”` : ""].filter(Boolean).join(" · "), why].filter(Boolean), dates: isDate(d.date) ? [d.date] : [] };
    case "EDIT": {
      const a = obj(d.from);
      const b = obj(d.to);
      const ch: string[] = [];
      if (a.type !== b.type) ch.push(`${label(a.type)} → ${label(b.type)}`);
      if (amount(a) !== amount(b)) ch.push(`${rs(amount(a))} → ${rs(amount(b))}`);
      if (a.date !== b.date) ch.push(`Date ${dmy(a.date)} → ${dmy(b.date)}`);
      if ((a.mode ?? null) !== (b.mode ?? null)) ch.push(`Paid by ${mode(a.mode) || "—"} → ${mode(b.mode) || "—"}`);
      if ((a.note ?? null) !== (b.note ?? null)) ch.push(`Note “${a.note ?? ""}” → “${b.note ?? ""}”`);
      return { kind: "edit", title: `Changed: ${label(b.type ?? a.type)} ${rs(amount(b))}${on(b.date)}`, lines: [...ch, why].filter(Boolean), dates: [a.date, b.date].filter(isDate) };
    }
    case "PAYROLL":
      return { kind: "add", title: `Month-end salary${typeof d.month === "string" ? `, ${monthLabel(d.month)}` : ""}`, lines: [`Earned ${rs(d.earned)} for ${daysText(num(d.days))}`, [num(d.net) > 0 ? `Paid ${rs(d.net)}` : "Nothing paid out", num(d.advanceRecovered) > 0 ? `advance taken off ${rs(d.advanceRecovered)}` : ""].filter(Boolean).join(" · ")], dates: typeof d.month === "string" ? [`${d.month}-01`] : [] };
    case "WAGES":
      return { kind: "add", title: `Daily wages ${rs(d.amountInr)}`, lines: [`${dmy(d.date) ? `Dated ${dmy(d.date)} · ` : ""}${daysText(num(d.days))} × ${rs(d.rateInr)}${d.paidNow ? ` · paid by ${mode(d.mode) || "cash"}` : " · not paid yet"}`], dates: isDate(d.date) ? [d.date] : [] };
    case "CREATE":
      return { kind: "other", title: "Employee added", lines: num(d.opening) ? [`Opening balance ${num(d.opening) < 0 ? `${rs(-num(d.opening))} advance` : `${rs(d.opening)} owed`}`] : [], dates: [] };
    case "EDIT_EMPLOYEE": {
      const a = obj(d.from);
      const b = obj(d.to);
      return { kind: "other", title: "Employee details changed", lines: Object.keys(b).filter((k) => (a[k] ?? null) !== (b[k] ?? null)).map((k) => `${FIELD[k] ?? k}: ${fieldText(k, a[k])} → ${fieldText(k, b[k])}`), dates: [] };
    }
    default:
      return { kind: "other", title: action.replace(/_/g, " ").toLowerCase(), lines: [why].filter(Boolean), dates: [] };
  }
}
