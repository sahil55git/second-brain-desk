import { it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/command/mobile/route";
const state = vi.hoisted(() => ({
  role: "",
  on: true,
  config: vi.fn(async () => ({})),
}));
vi.mock("@/lib/registerServer", () => ({
  getUser: async () =>
    state.role ? { isOwner: state.role === "owner" } : null,
  loadConfig: state.config,
  computeOpening: async () => ({ source: "override", value: 100 }),
  movementsFor: async () => ({ entries: [], jwEvents: [] }),
  dayRange: () => ({ start: new Date(), end: new Date() }),
}));
vi.mock("@/lib/featuresServer", () => ({ featureOn: async () => state.on }));
vi.mock("@/lib/db", () => ({
  prisma: {
    dailyClosing: { findMany: async () => [] },
    jobWorkIntake: {
      aggregate: async () => ({ _count: 0, _sum: { seedKg: null } }),
    },
    jobWorkDayOutput: { findUnique: async () => null },
  },
}));
const read = (day = "today") =>
  GET(new NextRequest("http://localhost/api/command/mobile?day=" + day));
it("requires owner access and enabled feature before reading business data", async () => {
  state.role = "";
  expect((await read()).status).toBe(401);
  state.role = "staff";
  expect((await read()).status).toBe(403);
  state.role = "owner";
  state.on = false;
  expect((await read()).status).toBe(403);
  state.on = true;
  expect((await read("invalid")).status).toBe(400);
  expect(state.config).not.toHaveBeenCalled();
  const res = await read("yesterday");
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect((await res.json()).expected).toBe(100);
  state.config.mockRejectedValueOnce(new Error("Private"));
  const bad = await read();
  expect(bad.status).toBe(503);
  expect(await bad.text()).not.toContain("Private");
});
