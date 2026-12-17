import { it, expect } from "vitest";
import { ownerDay, mobileOwner } from "../mobileOwner";
const now = Date.parse("2026-12-16T18:30:00Z");
const date = "2026-12-17";
const input: Parameters<typeof mobileOwner>[0] = {
  now,
  date,
  entries: [],
  opening: { source: "override", value: 300 },
  events: [],
  counts: [],
  jobs: 0,
  seed: 0,
  output: null,
};
const sale = {
  id: "one",
  date,
  kind: "SALE" as const,
  paymentMode: "CASH" as const,
  amountInr: 100.25,
  createdAt: new Date(now).toISOString(),
  createdByName: "Private",
  partyName: "Secret",
  notes: null,
  item: null,
  itemLabel: null,
  qty: null,
  unit: null,
  rateInr: null,
};
const count = {
  source: "register",
  createdAt: new Date(now),
  session: "NIGHT",
  stock: null,
  systemCashInr: 500,
  counterCashInr: 200,
};
it("changes business day at IST midnight", () => {
  expect(ownerDay(now, false)).toBe(date);
  expect(ownerDay(now - 1, false)).toBe("2026-12-16");
  expect(ownerDay(now, true)).toBe("2026-12-16");
});
it("keeps returns, collected dues, draws and cash distinct", () => {
  const s = mobileOwner({
    ...input,
    entries: [
      sale,
      { ...sale, id: "2", kind: "SALE_RETURN", amountInr: 10.1 },
      { ...sale, id: "3", kind: "UDHAAR_IN", amountInr: 20 },
      { ...sale, id: "4", kind: "OWNER_DRAW", amountInr: 30 },
      { ...sale, id: "5", paymentMode: "CREDIT" },
      { ...sale, id: "6", paymentMode: "UPI" },
      { ...sale, id: "7", date: "2026-12-16" },
    ],
  });
  expect(s).toMatchObject({
    net: 290.65,
    expected: 380.15,
    returns: 10.1,
    draws: 30,
    collected: 20,
    credit: 100.25,
    upi: 100.25,
  });
  expect(JSON.stringify(s)).not.toMatch(/Private|Secret/);
});
it("holds undecided counter payments outside posted sales", () => {
  const s = mobileOwner({
    ...input,
    entries: [
      { ...sale, details: { track: { payPending: true, handover: "HELD" } } },
    ],
  });
  expect(s).toMatchObject({
    expected: 300,
    net: 0,
    queue: { toReceive: 100.25, billsToPay: 1, oilHeld: 1 },
  });
});
it("distinguishes missing opening, physical zero and stock-only counts", () => {
  const s = mobileOwner({
    ...input,
    opening: { source: "none", value: 0 },
    counts: [
      {
        ...count,
        source: "register-stock",
        stock: { sf: { today: 0, gap: 1 }, k2: { today: 6, diff: 1 } },
      },
    ],
  });
  expect(s.count).toBeNull();
  expect(s.expected).toBeNull();
  expect(s.stock[0]).toMatchObject({ kg: 0, flag: true });
  expect(s.stock[1].kg).toBeNull();
  expect(s.stock[2].flag).toBe(false);
});
it("uses the saved expected cash and existing mill tolerances", () => {
  const s = mobileOwner({
    ...input,
    counts: [count],
    jobs: 1,
    seed: 100,
    output: { oilKg: 30, cakeKg: 67 },
  });
  expect(s.count).toMatchObject({ flag: true, gap: -300 });
  expect(s.mill).toMatchObject({ flag: true, lossKg: 3 });
});
