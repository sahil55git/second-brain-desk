import { describe, expect, it } from "vitest";
import {
  approvalError,
  closingReview,
  postedCredit,
  creditChange,
} from "../dayClosing";

const date = "2026-12-16";
const at = new Date("2026-12-16T15:00:00Z");
const cash = {
  session: "NIGHT",
  source: "register",
  systemCashInr: 500,
  counterCashInr: 500,
  stock: null,
  createdAt: at,
};
const empty = {
  date,
  rows: [],
  counts: [cash],
  openingCredit: 0,
  expenses: [],
  seed: 0,
  output: null,
};
const row = {
  id: "A",
  kind: "SALE" as const,
  date,
  amountInr: 100.15,
  paymentMode: "UPI" as const,
  createdAt: at.toISOString(),
  updatedAt: at,
  partyName: null,
  item: null,
  itemLabel: null,
  unit: null,
  qty: null,
  rateInr: null,
  notes: null,
  createdByName: null,
};
describe("Night closing", () => {
  it("keeps a stock-only save distinct from zero cash", () => {
    const report = closingReview({
      ...empty,
      counts: [
        {
          ...cash,
          source: "register-stock",
          stock: { sf: { today: 100, gap: 2 }, k2: { today: 0, diff: 42 } },
        },
      ],
    });
    expect(report.cash).toBeNull();
    expect(report.stock[0]).toMatchObject({
      expected: 102,
      counted: 100,
      flag: true,
    });
    expect(report.stock[2]).toMatchObject({
      expected: null,
      counted: 0,
      flag: false,
    });
    expect(approvalError(report, "0", "Checked")).toContain("night cash");
  });
  it("uses latest night count and flags a 300 shortage", () => {
    const report = closingReview({
      ...empty,
      counts: [
        cash,
        { ...cash, session: "AFTERNOON" },
        { ...cash, createdAt: new Date(+at + 1), counterCashInr: 200 },
      ],
    });
    expect(report.cash?.gap).toBe(-300);
    expect(report.issues).toContain("Cash mismatch flagged");
  });
  it("excludes undecided bills and retains held oil", () => {
    const report = closingReview({
      ...empty,
      rows: [
        { ...row, details: { track: { payPending: true, handover: "HELD" } } },
      ],
    });
    expect(report.upi).toBe(0);
    expect(report.pending).toHaveLength(1);
    expect(report.held).toEqual(report.pending);
  });
  it("counts split bills once, separates refunds and old debt", () => {
    const report = closingReview({
      ...empty,
      openingCredit: 20000,
      rows: [
        {
          ...row,
          details: {
            split: { id: "AB", i: 1 },
            track: {
              handover: "HELD",
              upiOk: { by: "X", at: at.toISOString() },
            },
          },
        },
        {
          ...row,
          id: "B",
          paymentMode: "CREDIT",
          amountInr: 50,
          details: { split: { id: "AB", i: 2 } },
        },
        { ...row, id: "C", kind: "UDHAAR_IN", amountInr: 20.15 },
        { ...row, id: "D", kind: "SALE_RETURN", amountInr: 15 },
        {
          ...row,
          id: "E",
          kind: "SALE_RETURN",
          paymentMode: "CREDIT",
          amountInr: 10,
        },
      ],
    });
    expect(report).toMatchObject({
      upi: 120.3,
      checked: 100.15,
      refunds: 15,
      credit: 50,
      collected: 20.15,
      balance: 219.85,
    });
    expect(report.held).toHaveLength(1);
    expect(report.pending).toEqual([]);
    expect(creditChange("PURCHASE", "CREDIT", 80)).toBe(0);
  });
  it("separates spending sources and flags changed entries", () => {
    const report = closingReview({
      ...empty,
      expenses: [{ category: "power", amountInr: 40 }],
      rows: [{ ...row, kind: "EXPENSE", updatedAt: new Date(+at + 1) }],
    });
    expect(report).toMatchObject({ expense: 100.15, desk: 40, upi: 0 });
    expect(report.issues.join()).toContain("Register changed");
  });
  it("distinguishes missing output from measured loss", () => {
    expect(closingReview({ ...empty, seed: 100 }).issues).toContain(
      "Job-work output missing",
    );
    expect(
      closingReview({ ...empty, seed: 100, output: { oilKg: 30, cakeKg: 68 } })
        .mill?.flag,
    ).toBe(false);
    expect(
      closingReview({ ...empty, seed: 100, output: { oilKg: 30, cakeKg: 67 } })
        .mill?.flag,
    ).toBe(true);
  });
  it("requires valid bank input and a reason for exceptions", () => {
    const report = closingReview(empty);
    for (const bad of ["", "-1", "1.345", "1e2", null])
      expect(approvalError(report, bad, "note")).toBeTruthy();
    expect(approvalError(report, "0", "")).toBeTruthy();
    expect(approvalError({ ...report, issues: [] }, "0.01", "")).toBeTruthy();
    expect(approvalError(report, "0", "Stock pending")).toBe("");
  });
});

it("excludes pending split credit and nets posted receipts and refunds in paise", () => {
  expect(
    postedCredit([
      {
        ...row,
        paymentMode: "CASH",
        details: { split: { id: "AB", i: 1 }, track: { payPending: true } },
      },
      { ...row, paymentMode: "CREDIT", details: { split: { id: "AB", i: 2 } } },
      { ...row, paymentMode: "CREDIT" },
      { ...row, kind: "UDHAAR_IN", amountInr: 20.05 },
      { ...row, kind: "SALE_RETURN", paymentMode: "CREDIT", amountInr: 10.01 },
    ]),
  ).toBe(7009);
});
it("checks reported sales and movements even when the stored gap is zero", () => {
  const sf = {
    today: 70,
    yesterday: 100,
    reportSale: 40,
    stockAdded: 20,
    stockOtherOut: 5,
    gap: 0,
  };
  const r = closingReview({
    ...empty,
    counts: [
      { ...cash, stock: { sf } },
      { ...cash, createdAt: new Date(+at + 1), stock: { sf: { today: null } } },
    ],
  });
  expect(r.stock[0]).toMatchObject({ expected: 75, counted: 70, flag: true });
  expect(r.issues.join(" ")).toContain("disagrees");
  const zero = closingReview({
    ...empty,
    counts: [{ ...cash, stock: { sf: { ...sf, today: 0, reportSale: 115 } } }],
  });
  expect(zero.stock[0]).toMatchObject({ expected: 0, counted: 0, flag: false });
});
