import { closingReview } from "./dayClosing";
import { STOCK_PRODUCTS, type StockProductComputed } from "./calculations";
import { paise } from "./inr";
import { shiftDay } from "./ownerProfit";
type Snapshot = Parameters<typeof closingReview>[0]["counts"][number] & {
  date: string;
};

// Use the same night snapshot rules as closing. Never net opposite variances.
export function nightChecks(rows: Snapshot[], today: string) {
  const dates = Array.from({ length: 14 }, (_, i) => shiftDay(today, i - 13));
  const cash: { date: string; gap: number }[] = [];
  const stock = STOCK_PRODUCTS.map((p) => ({
    name: p.label,
    compare: p.hasReportSale,
    checked: 0,
    short: 0,
    extra: 0,
    exceptions: [] as {
      date: string;
      delta: number | null;
      opening: boolean;
      flag: boolean;
    }[],
  }));
  const previous = new Map<string, number>();
  let counted = 0;
  for (const date of dates) {
    const counts = rows
      .filter((x) => x.date === date && x.session === "NIGHT")
      .sort((a, b) => +b.createdAt - +a.createdAt);
    const report = closingReview({
      date,
      counts,
      rows: [],
      openingCredit: 0,
      expenses: [],
      seed: 0,
      output: null,
    });
    if (report.cash) {
      counted++;
      if (report.cash.gap) cash.push({ date, gap: report.cash.gap });
    }
    report.stock.forEach((r, i) => {
      const product = stock[i],
        key = STOCK_PRODUCTS[i].key;
      const cell = counts
        .map(
          (x) =>
            (x.stock as Record<string, StockProductComputed> | null)?.[key],
        )
        .find((c) => Number.isFinite(c?.today));
      const last = previous.get(key);
      if (!cell || r.counted === null) {
        previous.delete(key);
        return;
      }
      previous.set(key, r.counted);
      const opening =
        last !== undefined &&
        typeof cell.yesterday === "number" &&
        Math.round(last * 1000) !== Math.round(cell.yesterday * 1000);
      const delta =
        r.expected === null
          ? null
          : Math.round(r.counted * 1000) - Math.round(r.expected * 1000);
      if (delta !== null) {
        product.checked++;
        if (delta < 0) product.short -= delta;
        else product.extra += delta;
      }
      if (opening || delta || r.flag)
        product.exceptions.push({
          date,
          delta: delta === null ? null : delta / 1000,
          opening,
          flag: r.flag,
        });
    });
  }
  return {
    from: dates[0],
    counted,
    cash: cash.reverse(),
    short: cash.reduce((a, c) => a + Math.max(0, -paise(c.gap)), 0) / 100,
    extra: cash.reduce((a, c) => a + Math.max(0, paise(c.gap)), 0) / 100,
    stock: stock.map((p) => ({
      ...p,
      short: p.short / 1000,
      extra: p.extra / 1000,
      exceptions: p.exceptions.reverse(),
    })),
  };
}
