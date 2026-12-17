import type { BizData, DateSpan } from "./bizReports";
import { STOCK_PRODUCTS } from "./calculations";
const qty = (x: number) => Number(x.toFixed(3));
export function inventoryDesk(d: BizData, s: DateSpan) {
  const items = new Map(
    d.items
      .filter((i) => i.active)
      .map((i) => [
        i.id,
        {
          id: i.id,
          name: i.name,
          unit: i.unit,
          sku: i.sku,
          barcode: i.barcode,
          level: i.reorderLevelQty,
          opening: i.openingStockQty,
          received: 0,
          sold: 0,
          returned: 0,
          adjusted: 0,
          history: [] as { date: string; label: string; delta: number }[],
          incomplete: false,
        },
      ]),
  );
  let skipped = 0;
  function add(
    id: string | null,
    date: string,
    label: string,
    field: "received" | "sold" | "returned" | "adjusted",
    delta: number,
    unit?: string,
  ) {
    if (date > s.to) return;
    const item = id ? items.get(id) : undefined;
    if (
      !item ||
      (unit !== undefined &&
        unit.trim().toLowerCase() !== item.unit.trim().toLowerCase())
    ) {
      skipped++;
      if (item) item.incomplete = true;
      return;
    }
    if (date < s.from) {
      item.opening += delta;
      return;
    }
    item[field] += delta;
    item.history.push({ date, label, delta });
  }
  for (const b of d.purchases)
    for (const l of b.lineItems || [])
      add(l.itemId, b.date, "Purchase " + b.billNo, "received", l.qty, l.unit);
  for (const b of d.sales)
    for (const l of b.lineItems || []) {
      add(l.itemId, b.date, "Invoice " + b.invoiceNo, "sold", -l.qty, l.unit);
      if (l.returnedQty)
        add(
          l.itemId,
          b.date,
          "Returned against " + b.invoiceNo,
          "returned",
          l.returnedQty,
          l.unit,
        );
    }
  for (const a of d.adjustments || [])
    add(a.itemId, a.date, a.reason.replace(/_/g, " "), "adjusted", a.qtyDelta);
  const rows = Array.from(items.values(), (i) => {
    const book = qty(i.opening + i.received + i.sold + i.returned + i.adjusted);
    const status = i.incomplete
      ? "Check unit"
      : book < 0
        ? "Negative"
        : book === 0
          ? "Out"
          : i.level != null && book <= i.level
            ? "Low"
            : "Available";
    return {
      ...i,
      book,
      status,
      opening: qty(i.opening),
      received: qty(i.received),
      sold: qty(-i.sold),
      returned: qty(i.returned),
      adjusted: qty(i.adjusted),
      history: i.history.sort((a, b) => b.date.localeCompare(a.date)),
    };
  }).sort(
    (a, b) =>
      Number(a.status === "Available") - Number(b.status === "Available") ||
      a.book - b.book,
  );
  const counts = d.closings
    .filter((c) => c.date <= s.to && c.stock)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
  const physical = STOCK_PRODUCTS.map((p) => {
    const count = counts.find(
      (c) => typeof c.stock?.[p.key]?.today === "number",
    );
    const cell = count?.stock?.[p.key];
    return {
      name: p.label,
      date: count?.date,
      session: count?.session,
      counted: cell?.today,
      gap: p.hasReportSale ? cell?.gap : null,
    };
  });
  return { rows, skipped, physical };
}
