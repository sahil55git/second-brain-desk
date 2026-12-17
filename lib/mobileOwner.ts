import { cashierSummary } from "./cashierSummary";
import type { SaleRow } from "./counterRecords";
import {
  STOCK_PRODUCTS,
  STOCK_GAP_CHIP_THRESHOLD_KG,
  CASH_GAP_THRESHOLD_INR,
} from "./calculations";
import { dayBalance } from "./jobWorkBalance";
import { paise } from "./inr";
import {
  businessDate,
  postedEntries,
  systemCash,
  type Mode,
  type RegisterKind,
  type CashEvent,
} from "./register";

type Row = SaleRow & { kind: RegisterKind; paymentMode: Mode };
type Count = {
  source: string | null;
  session: string;
  createdAt: Date;
  systemCashInr: number;
  counterCashInr: number;
  stock: unknown;
};
type Input = {
  now: number;
  date: string;
  entries: Row[];
  opening: { source: string; value: number };
  events: CashEvent[];
  counts: Count[];
  seed: number;
  jobs: number;
  output: { oilKg: number; cakeKg: number } | null;
};
export function ownerDay(now: number, previous: boolean) {
  const today = businessDate(now);
  return previous
    ? businessDate(Date.parse(today + "T00:00:00+05:30") - 86400000)
    : today;
}
export function mobileOwner({
  now,
  date,
  entries,
  opening,
  events,
  counts,
  seed,
  jobs,
  output,
}: Input) {
  const rows = entries.filter((e) => e.date === date);
  const posted = postedEntries(rows);
  const sum = (kinds: RegisterKind[], mode?: Mode) =>
    posted.reduce(
      (n, r) =>
        n +
        (kinds.includes(r.kind) && (!mode || mode === r.paymentMode)
          ? paise(r.amountInr)
          : 0),
      0,
    );
  const sales: RegisterKind[] = ["SALE", "FRESH_CRUSH"];
  const returns = sum(["SALE_RETURN"]);
  const recent = [...counts].sort((a, b) => +b.createdAt - +a.createdAt);
  const count = recent.find((c) => c.source !== "register-stock");
  const gap = count
    ? (paise(count.counterCashInr) - paise(count.systemCashInr)) / 100
    : null;
  const stock = STOCK_PRODUCTS.map((p) => {
    for (const c of recent) {
      const item = (
        c.stock as Record<string, { today?: number; gap?: number }> | null
      )?.[p.key];
      if (typeof item?.today !== "number") continue;
      const delta =
        p.hasReportSale && typeof item.gap === "number" ? item.gap : null;
      return {
        name: p.label,
        kg: item.today,
        session: c.session,
        gap: delta,
        flag: delta !== null && Math.abs(delta) >= STOCK_GAP_CHIP_THRESHOLD_KG,
      };
    }
    return { name: p.label, kg: null, session: null, gap: null, flag: false };
  });
  return {
    date,
    at: new Date(now).toISOString(),
    net: (sum(sales) - returns) / 100,
    returns: returns / 100,
    upi: sum(sales, "UPI") / 100,
    credit: sum(sales, "CREDIT") / 100,
    collected: sum(["UDHAAR_IN"]) / 100,
    expenses: sum(["EXPENSE"]) / 100,
    draws: sum(["OWNER_DRAW"]) / 100,
    expected:
      opening.source === "none"
        ? null
        : systemCash(opening.value, rows, events),
    count:
      count && gap !== null
        ? {
            actual: count.counterCashInr,
            expected: count.systemCashInr,
            at: count.createdAt.toISOString(),
            gap,
            flag: Math.abs(gap) >= CASH_GAP_THRESHOLD_INR,
          }
        : null,
    queue: cashierSummary(rows, now),
    stock,
    jobs,
    seed: Number(seed.toFixed(3)),
    mill: output
      ? {
          oil: output.oilKg,
          cake: output.cakeKg,
          ...dayBalance(seed, output.oilKg, output.cakeKg),
        }
      : null,
  };
}
export type MobileSnapshot = ReturnType<typeof mobileOwner>;
