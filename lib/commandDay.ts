import { STOCK_PRODUCTS } from "./calculations";
import { shiftDay } from "./ownerProfit";
import { productKey } from "./scaleReport";
import { splitInfo } from "./register";
import { paise } from "./inr";
type Row = {
  id: string;
  kind: string;
  qty: number | null;
  unit: string | null;
  item: string | null;
  itemLabel: string | null;
  amountInr: number;
  details: unknown;
  createdAt: string | Date;
};
type Count = { date: string; stock: unknown; createdAt?: Date };
type Cell = {
  today?: number;
  yesterday?: number;
  stockAdded?: number;
  stockOtherOut?: number;
  reportSale?: number;
};
const kg = (v: number) => Math.round(v * 1000) / 1000;
export function reconcile(rows: Row[], counts: Count[], date: string) {
  const map = new Map<string, { sold: number; bought: number }>();
  let skipped = 0;
  for (const r of rows) {
    if (!["SALE", "SALE_RETURN", "PURCHASE"].includes(r.kind)) continue;
    if (r.qty === null && splitInfo(r.details)) continue;
    const raw = r.itemLabel || r.item || "";
    const key =
      STOCK_PRODUCTS.find((p) => p.key === raw)?.key ?? productKey(raw);
    if (
      !key ||
      !r.qty ||
      r.qty < 0 ||
      r.unit?.toLowerCase() !== "kg" ||
      /seed|cake|khall|kernel/i.test(raw)
    ) {
      skipped++;
      continue;
    }
    const v = map.get(key) ?? { sold: 0, bought: 0 };
    if (r.kind === "PURCHASE") v.bought += r.qty;
    else v.sold += r.kind === "SALE" ? r.qty : -r.qty;
    map.set(key, v);
  }
  const stock = STOCK_PRODUCTS.flatMap((p) => {
    const cells = counts.flatMap((c) => {
      const cell = (c.stock as Record<string, Cell> | null)?.[p.key];
      return cell && typeof cell.today === "number"
        ? [
            {
              ...cell,
              date: c.date,
              counted: c.createdAt?.toISOString(),
              actual: cell.today,
            },
          ]
        : [];
    });
    const current = cells.find((c) => c.date === date);
    const prior = cells.find((c) => c.date === shiftDay(date, -1));
    const v = map.get(p.key);
    if (!v && !current) return [];
    const opening = current?.yesterday ?? prior?.actual ?? null;
    const actual = current?.actual ?? null;
    // An entered addition already includes the recorded purchases. Do not count them twice.
    const bought = kg(v?.bought ?? 0),
      added = current?.stockAdded ?? bought,
      other = current?.stockOtherOut ?? 0,
      sold = kg(v?.sold ?? 0);
    const expected =
      opening === null ? null : kg(opening + added - other - sold);
    const gap =
      expected === null || actual === null ? null : kg(actual - expected);
    return [
      {
        name: p.label,
        counted: current?.counted,
        opening,
        actual,
        added,
        bought,
        other,
        sold,
        expected,
        gap,
        report: current?.reportSale ?? null,
        prior: current?.yesterday != null ? null : (prior?.date ?? null),
      },
    ];
  });
  return { stock, skipped };
}
export function checkHours(value: string, open: string, close: string) {
  if (!open || !close || open === close) return false;
  return open < close
    ? value < open || value >= close
    : value >= close && value < open;
}
export function scaleReview(
  readings: { id: string; source: string; settledAt: Date; weightKg: number }[],
  rows: Row[],
) {
  // Candidate matching only. Apply each kilogram line to at most one same-day reading.
  const pool = new Map<number, Row[]>();
  for (const row of rows)
    if (row.kind === "SALE" && row.unit === "kg" && row.qty) {
      const key = kg(row.qty),
        list = pool.get(key) ?? [];
      list.push(row);
      pool.set(key, list);
    }
  return readings.flatMap((r) => {
    const list = pool.get(kg(r.weightKg));
    if (list?.length) {
      list.pop();
      return [];
    }
    return [
      {
        id: r.id,
        source: r.source,
        kg: r.weightKg,
        at: r.settledAt.toISOString(),
      },
    ];
  });
}
export function conversion(
  seed: number,
  oil: number,
  cake: number,
  units: number | null,
  rate: string,
  wages: string,
) {
  const cost =
    units !== null &&
    [rate, wages].every((s) => s.trim() && Number.isFinite(+s) && +s >= 0)
      ? paise(units * Number(rate)) + paise(Number(wages))
      : null;
  return {
    oilPct: seed > 0 ? (100 * oil) / seed : null,
    cakePct: seed > 0 ? (100 * cake) / seed : null,
    residual: kg(seed - oil - cake),
    cost,
    perKg: cost !== null && seed > 0 ? Math.round(cost / seed) : null,
  };
}
export function quoteTotal(qty: number, rate: number, freight: string) {
  if (
    !freight.trim() ||
    !Number.isFinite(+freight) ||
    +freight < 0 ||
    !Number.isFinite(qty * rate) ||
    qty <= 0 ||
    rate <= 0
  )
    return null;
  return paise(qty * rate) + paise(+freight);
}
