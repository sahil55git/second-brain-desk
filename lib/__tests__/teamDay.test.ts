import { expect, it, vi } from "vitest";
import { teamDay } from "../teamDay";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/reports/team/route";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/registerServer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/registerServer")>()),
  getUser: auth,
}));
const sale = {
  id: "one",
  kind: "SALE",
  amountInr: 60,
  qty: 2,
  rateInr: 50,
  createdByName: "A",
  details: { billNo: 14, split: { id: "abc", i: 1, n: 2 } },
};
it("counts a mixed bill once and keeps a return separate", () => {
  const second = {
    ...sale,
    id: "two",
    qty: null,
    rateInr: null,
    amountInr: 35,
    details: { split: { id: "abc", i: 2, n: 2 } },
  };
  const report = teamDay(
    [
      second,
      sale,
      {
        ...sale,
        kind: "SALE_RETURN",
        id: "three",
        details: null,
        amountInr: 25,
      },
    ],
    [],
    [],
  );
  expect(report.people[0]).toMatchObject({
    sales: 9500,
    returns: 2500,
    transactions: [{ ref: "#14", reduction: 500 }, { reduction: 0 }],
  });
});
it("ignores rounding and incomplete groups and preserves unassigned activity", () => {
  const person = teamDay(
    [
      { ...sale, createdByName: null },
      {
        ...sale,
        id: "two",
        createdByName: null,
        qty: 1,
        rateInr: 100.4,
        amountInr: 100,
        details: { billNo: 99 },
      },
    ],
    [],
    [],
  ).people[0];
  expect(person.name).toBe("Unassigned");
  expect(person.transactions.map((t) => t.reduction)).toEqual([0, 0]);
});
it("attributes cancellation to its actor, with no raw private fields", () => {
  const event = {
    entity: "RegisterEntry",
    action: "DELETE",
    by: "B",
    at: new Date(),
    summary: "private",
    before: [
      { ...sale, details: null },
      { ...sale, amountInr: 30 },
    ],
  };
  const result = teamDay(
    [],
    [
      event,
      { ...event, before: { kind: "EXPENSE" } },
      {
        ...event,
        entity: "StaffAccess",
        action: "DENY",
        summary: "Counter rate or discount outside permitted range",
      },
    ],
    [],
  );
  expect(result.alerts).toMatchObject([
    { by: "B", amount: 9000, bill: "14" },
    { login: true, amount: null },
  ]);
  expect(JSON.stringify(result)).not.toContain("private");
});
it("separates missing counts from shortages and excludes stock-only cash", () => {
  const closing = {
    session: "PM",
    source: "register-stock",
    counterCashInr: 0,
    systemCashInr: 1000,
    cashMismatch: true,
    stock: { sf: { gap: 2 } },
  };
  expect(teamDay([], [], [closing])).toMatchObject({
    cashChecked: false,
    stockChecked: true,
    gaps: [{ value: 2, unit: "kg" }],
  });
  expect(
    teamDay([], [], [{ ...closing, source: "register", stock: null }]),
  ).toMatchObject({
    cashChecked: true,
    stockChecked: false,
    gaps: [{ value: -100000, unit: "INR" }],
  });
});
it("rejects anonymous and staff reads and impossible owner dates", async () => {
  const req = new NextRequest(
    "http://localhost/api/reports/team?date=2026-02-30",
  );
  for (const [user, status] of [
    [null, 401],
    [{ isOwner: false }, 403],
    [{ isOwner: true }, 400],
  ] as const) {
    auth.mockResolvedValueOnce(user);
    const r = await GET(req);
    expect(r.status).toBe(status);
    expect(r.headers.get("Cache-Control")).toContain("no-store");
  }
});
