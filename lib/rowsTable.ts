// Turns plain rows (a CSV, or a table read off the screen) into report tables with proper columns:
// numbers as numbers, money as money, one table per block. Pure, tested.
import type { ExportCol, ExportTable } from "./exporters";

type Cell = string | number | null | undefined;
const text = (c: Cell) => (c == null ? "" : String(c).replace(/^\ufeff/, "").trim());

/** "₹1,28,520" → 128520, "−₹500" → -500. Null when it is not purely a number. */
export function cellNumber(c: Cell): number | null {
  if (typeof c === "number") return Number.isFinite(c) ? c : null;
  const t = text(c).replace(/[−–]/g, "-").replace(/＋/g, "+").replace(/[₹\s]/g, "").replace(/^Rs\.?/i, "");
  if (!/^[+-]?(\d+|\d{1,3}(,\d{2,3})+)(\.\d+)?$/.test(t)) return null;
  return Number(t.replace(/[+,]/g, ""));
}

const CODE = /phone|mobile|gstin|hsn|code|\bbill\b|invoice|\bno\b|number|\bref\b|\bid\b|barrel|sku/i;
const MONEY = /amount|sales$|^total$|\bdue\b|\brate\b|price|₹|inr|balance|earned|paid$|discount|credit|debit|opening|closing|salary/i;

/** Simple CSV reader: quotes, commas and line breaks inside quotes. */
export function parseCsv(csv: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  const s = csv.replace(/^\ufeff/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cur); out.push(row); row = []; cur = "";
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out;
}

/**
 * Blocks are separated by an empty row; a one-cell first row is the block's title; the next row is the heading.
 * `totals` names the columns to add up (nothing is added up unless asked: a movement list or a list of
 * balances must not get a meaningless total).
 */
export function rowsToTables(rows: Cell[][], title: string, totals: string[] = []): ExportTable[] {
  const blocks: Cell[][][] = [[]];
  for (const r of rows) {
    if (!r.some((c) => text(c) !== "")) { if (blocks[blocks.length - 1].length) blocks.push([]); }
    else blocks[blocks.length - 1].push(r);
  }
  return blocks.filter((b) => b.length).map((b, n, all) => {
    let name = all.length > 1 ? `${title} ${n + 1}` : title;
    let rest = b;
    if (b.length > 2 && b[0].filter((c) => text(c) !== "").length === 1 && b[1].filter((c) => text(c) !== "").length > 1) { name = text(b[0].find((c) => text(c) !== "")); rest = b.slice(1); }
    const width = Math.max(...rest.map((r) => r.length));
    const heads = Array.from({ length: width }, (_, i) => text(rest[0][i]));
    const body = rest.slice(1);
    const keep = heads.map((_, i) => i).filter((i) => heads[i] || body.some((r) => text(r[i]) !== ""));
    const cols: ExportCol[] = keep.map((i) => {
      const vals = body.map((r) => r[i]).filter((c) => text(c) !== "");
      const num = vals.length > 0 && !CODE.test(heads[i]) && vals.every((v) => cellNumber(v) != null);
      const money = num && !/%|kg|qty|bills|entries|days/i.test(heads[i]) && (MONEY.test(heads[i]) || vals.some((v) => text(v).includes("₹")));
      return { key: `c${i}`, label: heads[i], ...(num ? { num } : {}), ...(money ? { money } : {}), ...(num && totals.includes(heads[i]) ? { sum: true } : {}) };
    });
    return { title: name, cols, rows: body.map((r) => Object.fromEntries(cols.map((c) => { const v = r[Number(c.key.slice(1))]; return [c.key, c.num && text(v) !== "" ? cellNumber(v) : text(v)]; }))) };
  });
}
