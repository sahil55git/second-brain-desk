// 📋 Physical stock count on the Floor plan: walk the layout, count each stack and tank, compare with the
// system figure, then the owner approves and chooses which differences to correct.
// One count = one OpsRecord kind "stock_count" (status counting → submitted → approved). A correction of a
// Seed godown stack is a normal godown_in / godown_out record marked reason "physical count", worked out
// on the server at the moment of approval from the stack's bags left then (never from an old snapshot).
// Tanks and typed (unlinked) stacks are recorded in the count only. Pure — tests in
// lib/__tests__/stockCount.test.ts. Difference flag uses the Stock page rule (lib/stockLedger GAP_MIN_*).
import { GAP_MIN_KG, GAP_MIN_PCT } from "./stockLedger";

export const COUNT_KIND = "stock_count";
export type CountStatus = "counting" | "submitted" | "approved";
export type LineKind = "stack" | "typed" | "tank";

export interface CountLine {
  key: string; // object id on the plan
  name: string;
  kind: LineKind;
  floor: string;
  item: string;
  unit: string; // bags / cans / kg
  kgEach: number; // kg per unit (1 for tanks)
  stack: string | null; // Seed godown stack, for kind "stack"
  tankKey: string | null; // stock-ledger row, for a linked tank
  system: number | null; // system figure when the count started (null = no system figure)
  counted: number | null; // null = not counted yet
  by: string | null;
  at: string | null; // ISO time
  note: string;
}
export interface Adjustment { key: string; stack: string; systemAt: number; counted: number; diff: number; kind: "godown_in" | "godown_out"; bags: number; kg: number; recordId?: string }
export interface CountData {
  place: string;
  placeId: string;
  startedBy: string;
  startedAt: string;
  lines: CountLine[];
  submittedBy?: string | null;
  submittedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  approveNote?: string | null;
  adjustments?: Adjustment[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export interface PlanThing { id: string; name: string; kind: "lot" | "fix"; floor: string; item?: string; unit?: string; kgEach?: number; stack?: string | null; isTank?: boolean; tankKey?: string | null; now?: number; level?: number }
export interface StackNow { stack: string; bagsLeft: number }

/** The lines of a new count: every stack and tank of a layout, with the system figure now. */
export function countLines(things: PlanThing[], stacks: StackNow[] | null): CountLine[] {
  const sBy = new Map((stacks || []).map((s) => [s.stack.trim().toLowerCase(), s.bagsLeft]));
  const out: CountLine[] = [];
  for (const t of things) {
    if (t.kind === "lot") {
      const linked = !!t.stack;
      const sys = linked ? (stacks ? Math.round(sBy.get(t.stack!.trim().toLowerCase()) ?? 0) : null) : Math.round(t.now ?? 0);
      out.push({ key: t.id, name: t.name, kind: linked ? "stack" : "typed", floor: t.floor, item: t.item || "", unit: t.unit || "bags", kgEach: t.kgEach ?? 0, stack: t.stack || null, tankKey: null, system: sys, counted: null, by: null, at: null, note: "" });
    } else if (t.isTank) {
      out.push({ key: t.id, name: t.name, kind: "tank", floor: t.floor, item: t.item || "Oil", unit: "kg", kgEach: 1, stack: null, tankKey: t.tankKey || null, system: t.level == null ? null : Math.round(t.level), counted: null, by: null, at: null, note: "" });
    }
  }
  return out;
}

export interface LineDiff { diff: number | null; kg: number | null; pct: number | null; flag: boolean; state: "todo" | "match" | "short" | "over" | "nosystem" }
/** Counted − system, in units and kg, and whether it is a difference worth looking at. */
export function lineDiff(l: CountLine): LineDiff {
  if (l.counted == null) return { diff: null, kg: null, pct: null, flag: false, state: "todo" };
  if (l.system == null) return { diff: null, kg: null, pct: null, flag: false, state: "nosystem" };
  const diff = r1(l.counted - l.system);
  const kg = r1(diff * (l.kgEach || 0));
  const pct = l.system ? r1((diff / l.system) * 100) : null;
  // the Stock page rule: 1 kg or more AND more than 1 % of the book (any difference when the book is 0)
  const flag = diff !== 0 && Math.abs(kg) >= GAP_MIN_KG && (pct === null || Math.abs(pct) > GAP_MIN_PCT);
  return { diff, kg, pct, flag, state: diff === 0 ? "match" : diff < 0 ? "short" : "over" };
}

export interface CountSummary { lines: number; counted: number; matched: number; short: number; over: number; flagged: number; shortKg: number; overKg: number; netKg: number; byItem: { item: string; unit: string; system: number; counted: number; diff: number; kg: number }[] }
export function countSummary(lines: CountLine[]): CountSummary {
  const s: CountSummary = { lines: lines.length, counted: 0, matched: 0, short: 0, over: 0, flagged: 0, shortKg: 0, overKg: 0, netKg: 0, byItem: [] };
  const by = new Map<string, CountSummary["byItem"][number]>();
  for (const l of lines) {
    const d = lineDiff(l);
    if (l.counted == null) continue;
    s.counted++;
    if (d.state === "match") s.matched++;
    if (d.state === "short") { s.short++; s.shortKg = r1(s.shortKg + (d.kg || 0)); }
    if (d.state === "over") { s.over++; s.overKg = r1(s.overKg + (d.kg || 0)); }
    if (d.flag) s.flagged++;
    if (d.diff == null) continue;
    const k = `${l.item}|${l.unit}`;
    const row = by.get(k) || { item: l.item, unit: l.unit, system: 0, counted: 0, diff: 0, kg: 0 };
    row.system = r1(row.system + (l.system || 0)); row.counted = r1(row.counted + l.counted); row.diff = r1(row.diff + d.diff); row.kg = r1(row.kg + (d.kg || 0));
    by.set(k, row);
  }
  s.netKg = r1(s.shortKg + s.overKg);
  s.byItem = Array.from(by.values()).sort((a, b) => a.item.localeCompare(b.item));
  return s;
}

/**
 * The godown records that correct the chosen stacks so the system matches the count. `stacksNow` is
 * read at approval: a bag moved after counting started is not undone. Only linked stacks with a count
 * and a real difference get one.
 */
export function adjustmentsFor(lines: CountLine[], keys: string[], stacksNow: StackNow[]): Adjustment[] {
  const want = new Set(keys);
  const sBy = new Map(stacksNow.map((s) => [s.stack.trim().toLowerCase(), s.bagsLeft]));
  const out: Adjustment[] = [];
  for (const l of lines) {
    if (!want.has(l.key) || l.kind !== "stack" || !l.stack || l.counted == null) continue;
    const systemAt = Math.round(sBy.get(l.stack.trim().toLowerCase()) ?? 0);
    const diff = Math.round(l.counted) - systemAt;
    if (!diff) continue;
    out.push({ key: l.key, stack: l.stack, systemAt, counted: Math.round(l.counted), diff, kind: diff > 0 ? "godown_in" : "godown_out", bags: Math.abs(diff), kg: r1(Math.abs(diff) * (l.kgEach || 0)) });
  }
  return out;
}

/** Can this count still be changed? Counting and submitted counts can; an approved one is final. */
export function countEditable(status: string): boolean { return status !== "approved"; }

/** Updates one line (counted figure, note) — the person and time are kept with it. */
export function setCounted(lines: CountLine[], key: string, counted: number | null, by: string, at: string, note?: string): CountLine[] {
  return lines.map((l) => (l.key === key ? { ...l, counted: counted == null ? null : Math.max(0, r1(counted)), by: counted == null ? null : by, at: counted == null ? null : at, note: note ?? l.note } : l));
}

const csvCell = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The count sheet as CSV (opens in Excel / Google Sheets). */
export function countCsv(c: CountData, status: string): string {
  const head = ["Place", "Floor", "Name", "Item", "Kind", "Godown stack / tank", "Unit", "System", "Counted", "Difference", "Difference kg", "Difference %", "Flag", "Counted by", "Counted at", "Adjusted", "Note"];
  const adj = new Map((c.adjustments || []).map((a) => [a.key, a]));
  const rows = c.lines.map((l) => {
    const d = lineDiff(l), a = adj.get(l.key);
    return [c.place, l.floor, l.name, l.item, l.kind, l.stack || l.tankKey || "", l.unit, l.system, l.counted, d.diff, d.kg, d.pct, d.flag ? "CHECK" : "", l.by, l.at, a ? `${a.kind === "godown_in" ? "+" : "−"}${a.bags} (${a.systemAt} → ${a.counted})` : status === "approved" ? "no" : "", l.note];
  });
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

export interface CountRec { id: string; date: string; status: string; data: CountData }
export interface HistoryRow { name: string; place: string; counts: { date: string; system: number | null; counted: number; diff: number | null; kg: number | null }[]; totalKg: number; shortCount: number }
/** Per stack or tank, its differences over the counts (newest first) — shows a pile that keeps going short. */
export function varianceHistory(recs: CountRec[], limit = 10): HistoryRow[] {
  const by = new Map<string, HistoryRow>();
  for (const r of [...recs].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))) {
    for (const l of r.data.lines || []) {
      if (l.counted == null) continue;
      const d = lineDiff(l);
      const k = `${r.data.placeId}|${l.key}`;
      const row = by.get(k) || { name: l.name, place: r.data.place, counts: [], totalKg: 0, shortCount: 0 };
      if (row.counts.length < limit) row.counts.push({ date: r.date, system: l.system, counted: l.counted, diff: d.diff, kg: d.kg });
      row.totalKg = r1(row.totalKg + (d.kg || 0));
      if (d.state === "short") row.shortCount++;
      by.set(k, row);
    }
  }
  return Array.from(by.values()).sort((a, b) => a.totalKg - b.totalKg || a.name.localeCompare(b.name));
}

/** Reads a saved count back safely. */
export function cleanCount(raw: unknown): CountData | null {
  const x = (raw || {}) as Record<string, unknown>;
  if (!Array.isArray(x.lines)) return null;
  const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const s = (v: unknown, d = "") => (typeof v === "string" ? v.slice(0, 120) : d);
  return {
    place: s(x.place, "Layout"), placeId: s(x.placeId), startedBy: s(x.startedBy), startedAt: s(x.startedAt),
    lines: x.lines.slice(0, 600).map((v) => {
      const l = (v || {}) as Record<string, unknown>;
      const kind = l.kind === "stack" || l.kind === "tank" ? l.kind : "typed";
      return { key: s(l.key), name: s(l.name), kind, floor: s(l.floor), item: s(l.item), unit: s(l.unit, "bags"), kgEach: Math.max(0, Number(l.kgEach) || 0), stack: s(l.stack) || null, tankKey: s(l.tankKey) || null, system: num(l.system), counted: num(l.counted), by: s(l.by) || null, at: s(l.at) || null, note: s(l.note) } as CountLine;
    }),
    submittedBy: s(x.submittedBy) || null, submittedAt: s(x.submittedAt) || null, approvedBy: s(x.approvedBy) || null, approvedAt: s(x.approvedAt) || null, approveNote: s(x.approveNote) || null,
    adjustments: Array.isArray(x.adjustments) ? (x.adjustments as Adjustment[]) : [],
  };
}
