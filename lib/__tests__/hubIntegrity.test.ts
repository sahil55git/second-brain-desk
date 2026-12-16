import { expect, it, vi } from "vitest";
import { loadHubData } from "../hubData";

const adjustments = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => {
  const empty = { findMany: async () => [] };
  return { prisma: {
    salesInvoice: empty, purchaseBill: empty, expense: empty, registerEntry: empty,
    jobWorkIntake: empty, mfgBatch: empty, dailyClosing: empty, item: empty,
    salesReturn: empty, stockAdjustment: { findMany: adjustments },
  } };
});

it("distinguishes an unavailable adjustment ledger from an empty one", async () => {
  const day = "2026-10-04";
  adjustments.mockRejectedValueOnce(new Error("ledger unavailable")).mockResolvedValueOnce([]);
  await expect(loadHubData(day, day)).rejects.toThrow("ledger unavailable");
  await expect(loadHubData(day, day)).resolves.toMatchObject({ adjustments: [] });
});
