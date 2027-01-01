import { describe, expect, it } from "vitest";
import { groupRows, salesReport, type BizData } from "../bizReports";

// The files used to list only the top 15 items / 10 customers and total just those.
describe("report files cover everything, not only the top few", () => {
  const sales = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, date: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`, invoiceNo: `${i}`, paymentMode: i % 2 ? "UPI" : "CASH", totalInr: 100, cgstInr: 0, sgstInr: 0, igstInr: 0, subtotalInr: 100, party: { name: `Customer ${i}` }, lineItems: [{ name: `Item ${i}`, lineTotalInr: 100, qty: 1, unit: "kg" }] }));
  const d = { sales, purchases: [], expenses: [], register: [], jobWork: [], mfg: [], closings: [], items: [], refunds: [] } as unknown as BizData;
  const r = salesReport(d, { from: "2026-12-01", to: "2026-12-31" });
  const sum = (x: { amount: number }[]) => x.reduce((a, y) => a + y.amount, 0);
  it("every item and customer adds up to the total", () => {
    expect(r.total).toBe(3000);
    expect(r.byItem).toHaveLength(15);
    expect([sum(r.allItems), sum(r.allParties)]).toEqual([3000, 3000]);
  });
  it("by day and by payment add up to the total", () => {
    expect([sum(groupRows(r.rows, "date")), sum(groupRows(r.rows, "mode"))]).toEqual([3000, 3000]);
  });
});
