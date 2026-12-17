import { expect, it } from "vitest";
import { paise, percentInr, priceInr, roundInr } from "../inr";
import { computeLine, computeTotals } from "../gst";
import { cashGapFlag } from "../calculations";
import { amountInWords, hsnSummary, upiPay } from "../money";
import { billSum, registerBody, type CounterLine } from "../counterBill";
import { allocateBill, dayTotals, estimatePrice, normalizeSplit, systemCash, toClosingBuckets } from "../register";

const item: CounterLine = { item: "karadi", label: "Karadi", qty: 0.125, rate: 80.60, unit: "kg", source: "typed" };

it("rounds a half paisa symmetrically without rounding the weight first", () => {
  expect(paise(10.075)).toBe(1008);
  expect(roundInr(-10.075)).toBe(-10.08);
  expect(priceInr(1e-7, 50000)).toBe(0.01);
  expect(percentInr(201.5, 5)).toBe(10.08);
  expect(estimatePrice(item.qty, item.rate)).toBe(10.08);
  expect(billSum([item]).net).toBe(10.08);
  expect(computeLine({ qty: item.qty, rateInr: item.rate, gstRatePct: 0 }).lineTotalInr).toBe(10.08);
  expect(amountInWords(10.075)).toBe("Rupees Ten and Eight Paise Only");
  expect(new URL(upiPay("shop@bank", "Shop", 10.075, "")).searchParams.get("am")).toBe("10.08");
});

it("applies invoice discounts once and reconciles odd tax paise across HSN groups", () => {
  const inputs = [1, 2, 3].map(() => ({ qty: 1, rateInr: 2, discountPct: 50, gstRatePct: 5 }));
  const posted = inputs.map((v, i) => ({ ...v, ...computeLine(v), hsnCode: String(i) }));
  const rows = hsnSummary(posted, false);
  const totals = computeTotals(inputs, "intra");
  expect(totals).toMatchObject({ subtotalInr: 3, cgstInr: 0.08, sgstInr: 0.07, totalInr: 3.15 });
  for (const row of rows) {
    expect(row.taxable).toBe(1);
    expect(paise(row.cgst) + paise(row.sgst)).toBe(5);
  }
  expect(rows.reduce((s, r) => s + paise(r.cgst), 0)).toBe(8);
  expect(computeTotals(inputs, "inter").igstInr).toBe(0.15);
});

it("rejects a one-paisa shortfall or excess on the counter and server", () => {
  for (const upi of [5.07, 5.09]) {
    expect(registerBody([item], "SPLIT", { date: "2026-12-14", split: { CASH: 5, UPI: upi } })).toHaveProperty("err");
    expect(normalizeSplit(10.08, [{ channel: "CASH", amount: 5 }, { channel: "UPI", amount: upi }]).ok).toBe(false);
  }
});

it("preserves both payment and line totals for every split of a ₹10.08 bill", () => {
  for (let i = 1; i < 1008; i++) {
    const parts = [{ channel: "CASH", amount: i / 100 }, { channel: "UPI", amount: (1008 - i) / 100 }];
    const rows = allocateBill([{ amount: 3.33 }, { amount: 6.75 }], parts);
    expect(rows.filter(r => r.first)).toHaveLength(2);
    expect(rows.filter(r => r.channel === "CASH").reduce((s, r) => s + paise(r.amount), 0)).toBe(i);
    expect(rows.filter(r => r.line === 1).reduce((s, r) => s + paise(r.amount), 0)).toBe(675);
    expect(rows.reduce((s, r) => s + paise(r.amount), 0)).toBe(1008);
  }
});

it("matches daily totals, drawer and closing at the existing ₹300 threshold", () => {
  const entries = Array.from({ length: 3000 }, () => ({
    kind: "SALE" as const, paymentMode: "CASH" as const, amountInr: 0.1, createdAt: "2026-12-14T06:00:00Z",
  }));
  expect(dayTotals(entries).cashIn).toBe(300);
  expect(systemCash(0.01, entries, [])).toBe(300.01);
  const buckets = toClosingBuckets(0.01, entries, []);
  expect(cashGapFlag(buckets, 0.01)).toMatchObject({ diff: 300, flagged: true });
  expect(cashGapFlag(buckets, 0.02)).toMatchObject({ diff: 299.99, flagged: false });
});
