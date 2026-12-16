import { describe, expect, it, vi } from "vitest";
import { billSteps, dueOf, finishBills, oilReadyOf, planBills, selectedBills, type BulkBill } from "../bulkBills";
import { cashierSummary } from "../cashierSummary";
import { groupBills, type SaleRow } from "../counterRecords";

const bill: BulkBill = {
  key: "one", no: "7", ids: ["one"], total: 1000,
  modes: { CASH: 300, UPI: 500, CREDIT: 200 }, track: { handover: "HELD", cashWait: true },
};

describe("shared counter and cashier actions", () => {
  it("excludes udhaar from immediate payment and confirms both parts before handover", () => {
    expect(dueOf(bill)).toBe(800);
    expect(billSteps(bill, "both", "CASH")).toEqual([
      { action: "cashOk" }, { action: "upiOk" }, { action: "handover", value: "GIVEN" },
    ]);
    expect(billSteps(bill, "oil", "CASH")).toEqual([]);
    expect(billSteps(bill, "money", "CASH").map(s => s.action)).toEqual(["cashOk", "upiOk"]);
  });

  it("ignores untracked bills and does not hand over oil twice", () => {
    expect(billSteps({ ...bill, track: {} }, "both", "UPI")).toEqual([]);
    expect(billSteps({ ...bill, track: { handover: "GIVEN" } }, "both", "UPI")).toEqual([{ action: "upiOk" }]);
  });

  it("allows oil-only handover when cash and UPI are confirmed", () => {
    const paid = { by: "Test", at: "2026-12-10T06:00:00Z" };
    const ready = { ...bill, track: { ...bill.track, cashOk: paid, upiOk: paid } };
    expect(oilReadyOf(ready)).toBe(true);
    expect(billSteps(ready, "oil", "CASH")).toEqual([{ action: "handover", value: "GIVEN" }]);
    expect(billSteps(ready, "money", "CASH")).toEqual([]);
  });

  it.each(["UPI", "CASH"] as const)("settles a queue bill once using %s", mode => {
    const queued = { ...bill, track: { ...bill.track, payPending: true } };
    expect(billSteps(queued, "both", mode)).toEqual([{
      action: "settle", parts: [{ mode, amount: 1000 }], upiConfirmed: mode === "UPI", release: true,
    }]);
    expect(billSteps(queued, "money", mode)[0]).toMatchObject({ release: false });
    expect(billSteps(queued, "oil", mode)).toEqual([]);
  });

  it("stops after a failed payment, keeps its draft and continues by unique key", async () => {
    const second = { ...bill, key: "two", ids: ["two"] };
    const { picked, pickedDue } = selectedBills([bill, second], ["two", "one", "two", "missing"]);
    expect(pickedDue).toBe(1600);
    const calls: string[] = [];
    const clear = vi.fn();
    const result = await finishBills(planBills(picked, "both", "UPI"), async (b, step) => {
      calls.push(b.key + "/" + step.action);
      if (b === bill && step.action === "upiOk") throw new Error("offline");
    }, clear);
    expect(calls).toEqual(["one/cashOk", "one/upiOk", "two/cashOk", "two/upiOk", "two/handover"]);
    expect(result).toEqual({ done: 1, skipped: [], failed: [{ key: "one", no: "7", step: "upiOk" }] });
    expect(clear.mock.calls).toEqual([["two"]]);
  });

  it("distinguishes a failed handover from a failed collection", async () => {
    const clear = vi.fn();
    const result = await finishBills(planBills([bill], "both", "CASH"), async (_, step) => {
      if (step.action === "handover") throw new Error("offline");
    }, clear);
    expect(result.failed[0].step).toBe("handover");
    expect(clear).toHaveBeenCalledWith("one");
  });

  it("agrees with the Android widget for a split bill and an undecided bill", () => {
    const row: SaleRow = { id: "c", date: "2026-12-10", createdAt: "2026-12-10T06:00:00Z",
      kind: "SALE", paymentMode: "CASH", amountInr: 300, item: "karadi", itemLabel: null,
      notes: null, partyName: null, createdByName: null, qty: 1, unit: "kg", rateInr: 300 };
    const rows = [
      { ...row, details: { track: bill.track, split: { id: "s", i: 1, n: 2 } } },
      { ...row, id: "u", paymentMode: "UPI", amountInr: 500, details: { split: { id: "s", i: 2, n: 2 } } },
      { ...row, id: "q", details: { track: { handover: "HELD", payPending: true } } },
    ];
    const bills = groupBills(rows, () => "Oil");
    expect(selectedBills(bills, bills.map(b => b.key)).pickedDue).toBe(1100);
    expect(cashierSummary(rows)).toMatchObject({ toReceive: 1100, billsToPay: 2 });
  });
});
