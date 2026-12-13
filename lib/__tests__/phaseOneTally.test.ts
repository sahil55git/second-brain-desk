import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/register/tally/route";
import { computeOpening, loadConfig } from "@/lib/registerServer";

const state = vi.hoisted(() => ({
  date: "2026-12-12",
  lock: vi.fn(async () => [{ locked: 1 }]),
  saved: null as Record<string, unknown> | null,
}));
vi.mock("next-auth/jwt", () => ({ getToken: async () => ({ role: "OWNER", name: "Test" }) }));
vi.mock("@/lib/memoServer", () => ({ loadMemoView: async () => ({ sheet: { anyTyped: false } }) }));
vi.mock("@/lib/db", () => ({
  safeDbCall: async (read: () => Promise<unknown>) => ({ ok: true, data: await read() }),
  prisma: {
    async $transaction<T>(work: (tx: unknown) => Promise<T>) { return work(this); },
    $queryRaw: state.lock,
    registerConfig: { findUnique: async () => ({ data: { openings: { [state.date]: 1000 } } }) },
    registerEntry: { findMany: async () => [{ date: state.date, kind: "SALE", amountInr: 500, paymentMode: "CASH", createdAt: new Date("2026-12-12T20:45:00+05:30") }] },
    jobWorkIntake: { findMany: async () => [] },
    cashTallyLog: { create: async () => ({}) },
    dailyClosing: {
      findMany: async () => state.saved ? [state.saved] : [],
      findFirst: async () => ({ id: "stock" }),
      update: async ({data}: {data: Record<string, unknown>}) => {
        state.saved = { date: state.date, session: "NIGHT", createdAt: new Date("2026-12-12T20:30:00+05:30"), ...data };
        return state.saved;
      },
    },
  },
}));
afterEach(() => { vi.useRealTimers(); state.saved = null; });

it("uses the cash time on a stock-first tally and does not carry the intervening sale twice", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T21:00:00+05:30"));
  const res = await POST(new NextRequest("http://localhost/api/register/tally", {
    method: "POST", body: JSON.stringify({ date: state.date, session: "NIGHT", directInr: 1500 }),
  }));
  expect(res.status).toBe(201);
  expect(state.lock).toHaveBeenCalledWith(expect.anything(), "stock-tally:2026-12-12:NIGHT");
  expect(state.saved).toMatchObject({ systemCashInr: 1500, createdAt: new Date() });
  expect((await computeOpening("2026-12-13", await loadConfig())).value).toBe(1500);
});
