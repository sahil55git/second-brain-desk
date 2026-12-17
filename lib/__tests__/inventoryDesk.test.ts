import { expect, it } from "vitest";
import { inventoryDesk } from "../inventoryDesk";
import type { BizData } from "../bizReports";
const span = { from: "2026-12-12", to: "2026-12-14" };
const data = {
  items: [
    {
      active: true,
      id: "a",
      name: "Oil",
      unit: "kg",
      openingStockQty: 5,
      reorderLevelQty: 10,
    },
  ],
  purchases: [
    { date: "2026-12-11", lineItems: [{ itemId: "a", qty: 10, unit: "kg" }] },
  ],
  sales: [
    {
      date: span.from,
      lineItems: [{ itemId: "a", qty: 7, returnedQty: 1, unit: "kg" }],
    },
  ],
  adjustments: [
    { date: span.to, itemId: "a", qtyDelta: 1, reason: "COUNT_DIFFERENCE" },
  ],
  closings: [
    { date: span.to, stock: { sf: { today: 0 } } },
    { date: span.from, stock: { sf: { today: 3 }, k2: { today: 4, diff: 3 } } },
  ],
} as unknown as BizData;
it("reconciles opening, returns, corrections and the reorder boundary", () => {
  const r = inventoryDesk(data, span);
  expect(r.rows[0]).toMatchObject({
    opening: 15,
    sold: 7,
    returned: 1,
    book: 10,
    status: "Low",
  });
  expect(r.rows[0].history).toHaveLength(3);
  expect(inventoryDesk(data, { ...span, to: span.from }).rows[0].book).toBe(9);
});
it("finds each physical count independently and preserves zero", () => {
  const p = inventoryDesk(data, span).physical;
  expect(p[0].counted).toBe(0);
  expect(p[2]).toMatchObject({ counted: 4, gap: null, date: span.from });
});
it("blocks mixed unit totals", () => {
  const copy = structuredClone(data);
  copy.items[0].unit = "ltr";
  expect(inventoryDesk(copy, span).rows[0].status).toBe("Check unit");
});
