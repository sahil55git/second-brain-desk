import { expect, it } from "vitest";
import {
  checkHours,
  conversion,
  quoteTotal,
  reconcile,
  scaleReview,
} from "../commandDay";
const date = "2026-12-30",
  row = {
    id: "x",
    kind: "SALE",
    qty: 180,
    unit: "kg",
    item: "sunflower",
    itemLabel: null,
    amountInr: 200,
    details: null,
    createdAt: new Date(),
  };
it("reports shortage once and never counts a purchase twice", () => {
  const report = reconcile(
    [row, { ...row, kind: "PURCHASE", qty: 200 }, { ...row, unit: "ltr" }],
    [{ date, stock: { sf: { today: 514, yesterday: 500, stockAdded: 200 } } }],
    date,
  );
  expect(report.skipped).toBe(1);
  expect(report.stock[0]).toMatchObject({ expected: 520, gap: -6 });
  expect(reconcile([row], [], date).stock[0].gap).toBeNull();
});
it("uses each weight only once and checks overnight hours", () => {
  const tick = {
    id: "t",
    source: "example",
    settledAt: new Date(),
    weightKg: 180,
  };
  expect(scaleReview([tick, tick], [row])).toHaveLength(1);
  expect(checkHours("00:15", "21:00", "06:00")).toBe(false);
  expect(checkHours("07:00", "21:00", "06:00")).toBe(true);
  expect(checkHours("07:00", "", "")).toBe(false);
});
it("keeps unknown costs separate from zero", () => {
  expect(conversion(100, 30, 68, 2, "10", "20")).toMatchObject({
    residual: 2,
    oilPct: 30,
    cakePct: 68,
    cost: 4000,
    perKg: 40,
  });
  expect(conversion(100, 30, 68, null, "10", "20").cost).toBeNull();
  expect(quoteTotal(10, 120, "5")).toBe(120500);
  expect(quoteTotal(10, 120, "")).toBeNull();
});
