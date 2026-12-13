import { expect, it } from "vitest";
import { stockReport, type BizData } from "../bizReports";

it("reads each ledger once and preserves stock across returns, corrections and cutoffs", () => {
  const date = "2026-12-12";
  const tomorrow = "2026-12-13";
  let reads = 0;
  const d = {
    items: Array.from({ length: 100 }, (_, i) => ({
      id: String(i), name: "Item " + i, active: i !== 99, openingStockQty: 10, unit: "kg",
    })),
    sales: [
      { date, get lineItems() {
        reads++;
        return [{ itemId: "1", qty: 5, returnedQty: 2 }, { itemId: "2", qty: 1 }, { itemId: null, qty: 99 }];
      } },
      { date: tomorrow, lineItems: [{ itemId: "1", qty: 7 }] },
    ],
    purchases: [{ date, lineItems: [{ itemId: "1", qty: 3 }, { itemId: "1", qty: 2 }] }],
    adjustments: [{ date, itemId: "1", qtyDelta: -0.5 }, { date: tomorrow, itemId: "1", qtyDelta: 0.5 }],
    register: [], mfg: [], closings: [], jobWork: [], expenses: [],
  } as unknown as BizData;
  const { items } = stockReport(d, date);
  expect(reads).toBe(1);
  expect(items).toHaveLength(99);
  expect(items.find(i => i.id === "1")).toMatchObject({ inQty: 5, outQty: 3, adjustQty: -0.5, book: 11.5 });
  expect(items.find(i => i.id === "2")?.book).toBe(9);
  expect(stockReport(d, tomorrow).items.find(i => i.id === "1")?.book).toBe(5);
});
