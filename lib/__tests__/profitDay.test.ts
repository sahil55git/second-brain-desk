import { it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { profitDay, profitInputs } from "../profitDay";
import { GET } from "@/app/api/reports/profit/route";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/registerServer", async (original) => ({
  ...(await original<typeof import("@/lib/registerServer")>()),
  getUser: auth,
}));
const row = {
  id: "a",
  createdAt: "2026-12-20",
  kind: "SALE" as const,
  paymentMode: "CASH" as const,
  item: "sunflower",
  itemLabel: null,
  unit: "kg",
  qty: 2,
  amountInr: 220,
};
const buy = {
  itemId: "o",
  sku: "sunflower",
  unit: "kg",
  date: "2026-12-19",
  rate: 100,
};
it("uses a single quantity for a split bill and reverses returns", () => {
  const d = profitInputs(
    [
      { ...row, amountInr: 120, details: { split: { id: "x", i: 1, n: 2 } } },
      {
        ...row,
        id: "b",
        qty: null,
        amountInr: 100,
        details: { split: { id: "x", i: 2, n: 2 } },
      },
      { ...row, id: "c", kind: "SALE_RETURN", amountInr: 110, qty: 1 },
      { ...row, id: "d", kind: "EXPENSE", amountInr: 1.25 },
    ],
    [buy],
    [],
    0,
    [],
    [],
  );
  expect(profitDay(d, {})).toMatchObject({
    net: 875,
    retail: 1000,
    below: 0,
    products: [{ qty: 1, amount: 11000 }],
  });
});
it("flags individual loss lines even when a product is profitable overall", () => {
  const d = profitInputs(
    [row, { ...row, id: "b", amountInr: 190 }],
    [buy],
    [],
    0,
    [],
    [],
  );
  expect(profitDay(d, {})).toMatchObject({ net: 1000, below: 1 });
});
it("does not guess a different unit or silently use a zero cost", () => {
  const d = profitInputs([row], [{ ...buy, unit: "ltr" }], [], 0, [], []);
  const key = d.products[0].key;
  for (const v of ["", "0", "-10", "abc"])
    expect(profitDay(d, { [key]: v }).net).toBeNull();
  expect(profitDay(d, { [key]: "105.25" }).net).toBe(950);
});
it("excludes pending and partial bills, supplier payments and draws", () => {
  const d = profitInputs(
    [
      { ...row, details: { track: { payPending: true } } },
      { ...row, id: "b", details: { split: { id: "s", i: 1, n: 2 } } },
      { ...row, id: "c", kind: "PAYMENT" },
      { ...row, id: "d", kind: "OWNER_DRAW" },
    ],
    [buy],
    [],
    0,
    [],
    [],
  );
  expect(d.pending).toBe(2);
  expect(profitDay(d, {}).net).toBe(0);
});
it("uses seed input and separates job fees and payouts", () => {
  const d = profitInputs(
    [
      {
        ...row,
        kind: "FRESH_CRUSH",
        details: { seedKg: 5, oilKg: 1, cakeKg: 4 },
      },
    ],
    [{ ...buy, sku: "seed:sunflower", rate: 40 }],
    [
      { cakeOwnership: "CUSTOMER", seedKg: 10, settlementRatePerKg: 10 },
      { cakeOwnership: "SHOP", seedKg: 10, settlementRatePerKg: 6 },
    ],
    0,
    [],
    [],
  );
  expect(profitDay(d, {}).mill).toBe(6000);
  expect(profitDay({ ...d, missingJobs: 1 }, {}).net).toBeNull();
});
it("includes separate books only on request, reversing only refunds on the selected day", () => {
  const line = {
    id: "1",
    itemId: "o",
    unit: "kg",
    name: "Oil",
    qty: 2,
    lineTotalInr: 260,
  };
  const d = profitInputs(
    [],
    [buy],
    [],
    10,
    [line],
    [
      {
        lines: [{ lineId: "1", amountInr: 130, qty: 1 }],
        refundInr: 130,
        invoice: { lineItems: [line] },
      },
    ],
  );
  expect(profitDay(d, {}).net).toBe(0);
  expect(profitDay(d, {}, true, true).net).toBe(2000);
});
it("rejects anonymous and staff access, disables caching and rejects impossible dates", async () => {
  for (const [user, status] of [
    [null, 401],
    [{ isOwner: false }, 403],
    [{ isOwner: true }, 400],
  ] as const) {
    auth.mockResolvedValueOnce(user);
    const response = await GET(
      new NextRequest("http://localhost/api/reports/profit?date=2026-02-30"),
    );
    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  }
});
