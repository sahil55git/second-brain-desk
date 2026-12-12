import { expect, it } from "vitest";
import { refundError, supplierYear } from "../posting";

const row = { item: "oil", itemLabel: null, qty: 10, amountInr: 1000, unit: "kg" };
it("accounts for older split bills, prior refunds, quantities and exact paise", () => {
  const sales = [{...row,amountInr:400}, {...row,qty:null,unit:null,amountInr:600}];
  const prior = [{...row,amountInr:800,qty:8}];
  const refund = {...row,amountInr:200,qty:2};
  expect(refundError(sales,prior,[refund])).toBeNull();
  expect(refundError(sales,prior,[{...refund,qty:2.001}])).toContain("quantity");
  expect(refundError(sales,prior,[{...refund,amountInr:200.01}])).toContain("amount");
  expect(refundError(sales,prior,[{...refund,unit:"ltr"}])).toContain("unit");
  expect(refundError(sales,prior,[{...refund,item:"cake"}])).toContain("item");
});
it("starts a new supplier year on 1 April", () => {
  expect(supplierYear("2026-03-31").gte).toBe("2025-04-01");
  expect(supplierYear("2026-04-01").gte).toBe("2026-04-01");
});
