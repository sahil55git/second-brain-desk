import { it, expect, vi } from "vitest";
import { ownerPulse } from "../ownerPulse";
import type { BizData } from "../bizReports";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/reports/brief/route";
const mock = vi.hoisted(() => ({
  owner: true,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  ai: vi.fn(async (_s: string, _q: string) => ({ ok: true, text: "ok" })),
}));
vi.mock("@/lib/registerServer", () => ({
  getUser: async () => ({ isOwner: mock.owner }),
}));
vi.mock("@/lib/featuresServer", () => ({ featureOn: async () => true }));
vi.mock("@/lib/aiProvider", () => ({ runAi: mock.ai }));
const date = "2026-01-01";
const sale = { date, kind: "SALE", paymentMode: "CREDIT", amountInr: 100.15 };
const data = {
  register: [
    sale,
    { ...sale, date: "2025-12-31", amountInr: 30 },
    { ...sale, kind: "SALE_RETURN", amountInr: 10.05 },
    { ...sale, details: { track: { payPending: true } } },
  ],
} as unknown as BizData;
it("excludes pending and compares after returns across years", () => {
  const p = ownerPulse(data, date);
  expect(p.current).toMatchObject({ net: 90.1, credit: 100.15 });
  expect(p.change).toBe(60.1);
  expect(ownerPulse(data, "2025-12-31").change).toBeNull();
});
it("allows owners only and forwards only aggregate numbers", async () => {
  const request = () =>
    new NextRequest("http://localhost/api/reports/brief", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...ownerPulse(data, date), details: "PRIVATE" }),
    });
  mock.owner = false;
  expect((await POST(request())).status).toBe(403);
  expect(mock.ai).not.toHaveBeenCalled();
  mock.owner = true;
  expect((await POST(request())).status).toBe(200);
  expect(mock.ai.mock.calls[0][1]).not.toContain("PRIVATE");
});
