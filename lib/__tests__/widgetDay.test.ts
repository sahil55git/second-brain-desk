import { expect, it, vi } from "vitest";
import { widgetDay } from "../widgetDay";

const db = vi.hoisted(() => ({ register: vi.fn(), open: vi.fn() }));
vi.mock("../db", () => ({ prisma: {
  registerEntry: { findMany: db.register }, jobWorkIntake: { aggregate: db.open },
} }));

const today = "2026-12-13";
const first = { date: today, createdByName: "A", createdAt: new Date(10) };
const last = { date: today, createdByName: "B", createdAt: new Date(20) };

it("reuses the owner snapshot without reads or mutation", async () => {
  const data = {
    register: [last, first, { ...first, date: "2026-12-12" }],
    jobWork: [{ settled: false, seedKg: 14.5 }, { settled: true, seedKg: 30 }],
  } as NonNullable<Parameters<typeof widgetDay>[2]>;
  const result = await widgetDay(today, "A", data);
  expect(result).toEqual({ saleRows: [first, last], mine: [first], jwOpen: { count: 1, kg: 14.5 } });
  expect(data.register[0]).toBe(last);
  expect(db.register).not.toHaveBeenCalled();
  expect(db.open).not.toHaveBeenCalled();
});

it("restricts the staff query to today and aggregates only unsettled work", async () => {
  db.register.mockResolvedValueOnce([first, last]);
  db.open.mockResolvedValueOnce({ _count: 0, _sum: { seedKg: null } });
  expect(await widgetDay(today, "B", null)).toEqual({
    saleRows: [first, last], mine: [last], jwOpen: { count: 0, kg: 0 },
  });
  expect(db.register).toHaveBeenCalledWith({ where: { date: today }, orderBy: { createdAt: "asc" } });
  expect(db.open).toHaveBeenCalledWith({ where: { settled: false }, _count: true, _sum: { seedKg: true } });
});
