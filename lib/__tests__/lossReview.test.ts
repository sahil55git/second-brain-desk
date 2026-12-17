import { it, expect } from "vitest";
import type { BizData } from "../bizReports";
import { lossReview } from "../lossReview";
const date = "2026-12-01",
  s = { from: date, to: date };
const row = {
  id: "abc",
  date,
  createdAt: date + "T06:00:00Z",
  kind: "SALE",
  paymentMode: "UPI",
  amountInr: 100,
  details: {
    track: {
      handover: "GIVEN",
      upiOk: { at: date, amount: 100, ref: "abc 123" },
    },
  },
};
const d = { register: [row], closings: [], items: [] } as unknown as BizData;
it("detects reused payment proof and amount differences without exposing the reference", () => {
  const copy = structuredClone(d);
  copy.register.push({ ...copy.register[0], id: "def", amountInr: 120 });
  const signals = lossReview(copy, s);
  expect(signals).toHaveLength(2);
  expect(JSON.stringify(signals)).not.toContain("abc 123");
});
it("ignores split rows and catches handover before payment", () => {
  const copy = structuredClone(d);
  copy.register = [1, 2].map((i) => ({
    ...copy.register[0],
    id: String(i),
    amountInr: 50,
    details: { ...row.details, split: { id: "split", i } },
  }));
  expect(lossReview(copy, s)).toEqual([]);
  copy.register[0].details = { track: { handover: "GIVEN" } };
  expect(lossReview(copy, s)[0].area).toBe("Handover");
});
it("respects reversal dates and excludes count-only movement", () => {
  const sample = {
    ...d,
    adjustments: [
      { id: "a", itemId: "oil", date, qtyDelta: -5, reason: "BREAKAGE" },
      { date: "2026-12-02", reason: "REVERSAL", reversesId: "a", qtyDelta: 5 },
    ],
    closings: [{ date, stock: { k2: { diff: 30 }, sf: { gap: 1 } } }],
  } as unknown as BizData;
  expect(lossReview(sample, s)).toHaveLength(2);
  expect(lossReview(sample, { ...s, to: "2026-12-02" })).toHaveLength(1);
});
