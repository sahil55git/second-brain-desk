import { it, expect } from "vitest";
import { postedEntries, dayTotals, jobWorkCashEvents, openingFor, systemCash, toClosingBuckets, type RegisterEntryLike } from "../register";
import { appSheet } from "../cashSheet";
import { appLines } from "../memoTotals";
import { computeSystemCash, defaultPaySplit } from "../calculations";
import { collectBackup } from "../backupData";

const printed = "2026-12-12T20:45:00+05:30";
const counted = "2026-12-12T21:00:00+05:30";
const paid = "2026-12-12T21:05:00+05:30";
const bill = (track: object): RegisterEntryLike[] => [400, 600].map((amountInr, i) => ({
  kind: "SALE", paymentMode: "CASH", amountInr, createdAt: printed,
  details: { split: { id: "b", i: i+1, n: 2 }, ...(i ? {} : { track }) },
}));

it("keeps gross sales but excludes the full queued bill across drawer, memo and closing", () => {
  const rows = bill({ payPending: true, cashWait: true }).reverse();
  expect(dayTotals(rows).byKind.SALE).toBe(1000);
  expect(dayTotals(rows).cashIn).toBe(0);
  expect(systemCash(100, rows, [])).toBe(100);
  expect(computeSystemCash(toClosingBuckets(100, rows, []))).toBe(100);
  expect(appSheet(0, rows, []).SALE.cash).toBe(0);
  expect(appLines(rows, []).SALE.cash).toBe(0);
});
it("does not suppress another channel when only cash is waiting", () => {
  const rows = bill({ cashWait: true });
  rows[1].paymentMode = "UPI";
  expect(dayTotals(rows)).toMatchObject({ cashIn: 0, upiIn: 600 });
});
it("counts cash received after the count once, including split siblings", () => {
  const rows = bill({ cashWait: true, cashOk: { at: paid } });
  expect(systemCash(0, rows, [], Date.parse(counted))).toBe(0);
  expect(systemCash(0, rows, [], Date.parse(paid))).toBe(1000);
  expect(postedEntries(rows)[1].createdAt).toBe(paid);
  expect(rows[1].createdAt).toBe(printed);
});
it("a night count includes intervening payments only once", () => {
  const rows = bill({});
  const open = openingFor("2026-12-13", {}, [{ date: "2026-12-12", session: "NIGHT", createdAt: counted, counterCashInr: 1500 }],
    (_, cutoff) => systemCash(0, rows, []) - systemCash(0, rows, [], cutoff));
  expect(open.value).toBe(1500);
});
it("preserves legacy directions and keeps new shop advances independent of notes", () => {
  const j = { cakeOwnership: "CUSTOMER" as const, seedKg: 100, advanceCustomerInr: 400, advanceAutoInr: 100,
    settled: false, settlementAmountInr: null, settledAt: null, createdAt: printed, cans: {} };
  expect(jobWorkCashEvents({ ...j, advanceGiven: true })[0].amount).toBe(-500);
  expect(defaultPaySplit({ ...j, advanceGiven: true }).customer).toBe(1500);
  expect(jobWorkCashEvents({ ...j, advanceGiven: null })[0].amount).toBe(500);
  expect(jobWorkCashEvents({ ...j, advanceGiven: false, notes: "[mill:test]" })[0].amount).toBe(500);
  expect(defaultPaySplit({ ...j, notes: "[mill:test]" }).customer).toBe(1500);
});
it("distinguishes a failed table from zero rows", async () => {
  const result = await collectBackup(async t => {
    if (t === "registerEntry") throw new Error("read failed");
    return [];
  }).catch((err: Error) => err.message);
  expect(String(result)).toContain("Could not read registerEntry");
});
it("includes recovery tables and removes attendance photos", async () => {
  const data = await collectBackup(async t => t === "attendance" ? [{ id: 1, photo: "private" }] : []);
  expect(data).toMatchObject({ jobWorkDayOutput: [], counterSeq: [], auditLog: [], attendance: [{ id: 1 }] });
});
