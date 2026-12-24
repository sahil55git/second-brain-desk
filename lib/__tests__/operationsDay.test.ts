import { expect, it, vi } from "vitest";
import {
  creditQueue,
  orderQty,
  comparePrices,
  millEfficiency,
} from "../operationsDay";
import { oilCoverage } from "../ownerBrief";
import { GET } from "@/app/api/reports/operations/route";
import { NextRequest } from "next/server";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/registerServer", async (original) => ({
  ...(await original<typeof import("@/lib/registerServer")>()),
  getUser: auth,
}));
const day = "2026-12-24";
it("leaves unknown quantities blank and subtracts incoming once", () => {
  expect(orderQty(null, 5, 7)).toBeNull();
  expect(orderQty(2, 0, 7)).toBeNull();
  expect(orderQty(2, 4, 7, -1)).toBeNull();
  expect(orderQty(2, 5, 7, 10)).toBe(23);
  expect(orderQty(25, 5, 7, 15)).toBe(0);
});
it("distinguishes no observation from a zero and takes the newest tally each day", () => {
  const c = (date: string, t: string, q: number) => ({
    date,
    createdAt: t,
    stock: { sf: { today: 25, reportSale: q } },
  });
  const rows = [
    c("2026-12-22", "1", 0),
    c("2026-12-23", "2", 4),
    c("2026-12-23", "3", 10),
  ];
  expect(oilCoverage(rows, day)[0].days).toBeNull();
  expect(oilCoverage([...rows, c(day, "4", 7)], day)[0]).toMatchObject({
    days: 5,
    observations: 2,
    perDay: 5,
  });
});
it("compares suppliers without mixing packs and kilograms", () => {
  const a = {
    day,
    item: "1",
    name: "Oil",
    unit: "kg",
    supplier: "A",
    party: "a",
    rate: 90,
  };
  const result = comparePrices([
    a,
    { ...a, day: "2026-12-22", rate: 96 },
    { ...a, party: "b", supplier: "B", rate: 80 },
    { ...a, unit: "pack", rate: 300 },
  ]);
  expect(result).toHaveLength(2);
  expect(result[0].vendors.map((x) => [x.party, x.change])).toEqual([
    ["b", null],
    ["a", -6],
  ]);
});
it("ages by oldest remaining charge, without mixing names, prepayments or future bills", () => {
  const a = {
    party: "a",
    name: "Same",
    day: "2026-12-01",
    kind: "sale" as const,
    amount: 2000,
  };
  const d = creditQueue(
    [
      a,
      { ...a, day: "2026-12-21" },
      { ...a, kind: "refund", amount: 500 },
      { ...a, kind: "receipt", amount: 1800 },
      { ...a, party: "b", kind: "receipt" },
      { ...a, day: "2027-01-01" },
      { ...a, party: null },
    ],
    day,
  );
  expect(d.outstanding).toBe(3700);
  expect(d.unlinked).toBe(1);
  expect(d.accounts.map((x) => x.age)).toEqual([23, 3, null]);
});
it("weights yield by seed mass and excludes incomplete batches", () => {
  const b = {
    date: day,
    mill: "A",
    productItem: "Oil",
    barrel: "B",
    suppliers: [{ name: "N", seedKg: 100 }],
    step1Kg: 20,
    step2Kg: 10,
    step3Kg: 10,
    step4Kg: 79,
  };
  const d = millEfficiency(
    [
      b,
      { ...b, suppliers: [{ name: "N", seedKg: 300 }], step3Kg: 80 },
      { ...b, step3Kg: null },
      { ...b, date: "2026-11-10" },
    ],
    [
      {
        machine: "A",
        hours: 2,
        powerUnits: 12,
        downtimeMin: null,
        kind: "run",
      },
    ],
    day,
  );
  expect(d.mills[0]).toMatchObject({
    completed: 2,
    pending: 1,
    priorPct: 20,
    yieldPct: 27.5,
  });
  expect(d.machines[0]).toMatchObject({ perHour: 200, perQuintal: 3 });
});
it("rejects anonymous reads, staff access and unknown views", async () => {
  for (const [user, status] of [
    [null, 401],
    [{ isOwner: false }, 403],
    [{ isOwner: true }, 400],
  ] as const) {
    auth.mockResolvedValueOnce(user);
    const r = await GET(
      new NextRequest("http://localhost/api/reports/operations?view=bad"),
    );
    expect(r.status).toBe(status);
    expect(r.headers.get("Cache-Control")).toContain("no-store");
  }
});

it("checks split cash and UPI once and does not treat approved credit as pending cash", async () => {
  const { paymentWatch } = await import("../paymentWatch");
  const a = {
    id: "a",
    date: day,
    kind: "SALE",
    amountInr: 100,
    paymentMode: "CASH",
    createdAt: day,
    item: null,
    itemLabel: null,
    qty: null,
    unit: null,
    rateInr: null,
    partyName: null,
    notes: null,
    createdByName: null,
  };
  const rows = [
    {
      ...a,
      details: {
        billNo: 1,
        track: { handover: "HELD" },
        split: { id: "s", i: 1, n: 2 },
      },
    },
    {
      ...a,
      id: "b",
      paymentMode: "UPI",
      details: { split: { id: "s", i: 2, n: 2 } },
    },
    {
      ...a,
      id: "c",
      paymentMode: "CREDIT",
      details: { billNo: 2, track: { handover: "GIVEN" } },
    },
  ];
  expect(paymentWatch(rows)).toMatchObject([{ no: "1", due: 10000 }]);
});
