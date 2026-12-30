import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/reports/closing/route";
import { businessDate } from "@/lib/register";

const state = vi.hoisted(() => ({
  role: "owner",
  cash: 100,
  logs: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/registerServer", () => ({
  getUser: async () =>
    state.role ? { isOwner: state.role === "owner", name: "Test" } : null,
  isValidDate: (s: string) => !!s,
  dayRange: (s: string) => ({ start: new Date(s + "T00:00:00+05:30") }),
}));
vi.mock("@/lib/db", () => {
  const none = async () => [];
  const tx = {
    deskUpgrade:{findUnique:async()=>null},
    registerEntry: { findMany: none, groupBy: none },
    expense: { findMany: none },
    jobWorkIntake: { findMany: none },
    jobWorkDayOutput: { findUnique: async () => null },
    dailyClosing: {
      findMany: async () => [
        {
          session: "NIGHT",
          source: "register",
          systemCashInr: 100,
          counterCashInr: state.cash,
          createdAt: new Date(0),
        },
      ],
    },
    auditLog: {
      findFirst: async () => state.logs[0],
      create: async ({ data }: { data: Record<string, unknown> }) =>
        state.logs.unshift({ ...data, id: "approval" }),
    },
  };
  return {
    prisma: { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) },
  };
});
function request(body?: unknown) {
  return new NextRequest(
    "http://localhost/api/reports/closing?date=" + businessDate(Date.now()),
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
}
beforeEach(() => {
  state.role = "owner";
  state.cash = 100;
  state.logs = [];
});
it("protects both endpoints", async () => {
  for (const role of ["", "staff"]) {
    state.role = role;
    expect((await GET(request())).status).toBe(role ? 403 : 401);
    expect((await POST(request({}))).status).toBe(role ? 403 : 401);
  }
  expect(state.logs).toHaveLength(0);
});
it("rejects stale data, duplicate approval and flags post-approval edits", async () => {
  const { version, previous } = await (await GET(request())).json();
  const body = { version, previous, verified: "0", note: "No stock count" };
  state.cash = 99;
  expect((await POST(request(body))).status).toBe(409);
  state.cash = 100;
  expect((await POST(request(body))).status).toBe(200);
  expect((await POST(request(body))).status).toBe(409);
  expect((await (await GET(request())).json()).approved).toBe(true);
  state.cash = 95;
  expect((await (await GET(request())).json()).approved).toBe(false);
  expect(state.logs).toHaveLength(1);
});
