import { expect, it } from "vitest";
import { nightChecks } from "../nightChecks";
const save = (
  d: number,
  today: number,
  yesterday: number,
  cash = 100,
  session = "NIGHT",
) => ({
  date: "2026-12-" + d,
  session,
  source: null,
  systemCashInr: 100,
  counterCashInr: cash,
  createdAt: new Date(2026, 11, d),
  stock: { sf: { yesterday, today, reportSale: 10 } },
});
it("keeps shortages separate from extras, counts zeros and detects opening jumps", () => {
  const r = nightChecks(
    [
      save(20, 85, 100, 99.99),
      save(21, 83, 90, 105),
      save(22, 0, 83),
      save(21, 10, 90, 1000, "AFTERNOON"),
    ],
    "2026-12-22",
  );
  expect(r).toMatchObject({ short: 0.01, extra: 5, counted: 3 });
  expect(r.stock[0]).toMatchObject({ short: 78, extra: 3, checked: 3 });
  expect(r.stock[0].exceptions[1]).toMatchObject({ opening: true, delta: 3 });
});
it("uses the latest night count only, without bridging missing dates", () => {
  const r = nightChecks(
    [
      save(20, 80, 100),
      { ...save(20, 90, 100), createdAt: new Date(2026, 11, 20, 3) },
      save(22, 40, 50),
    ],
    "2026-12-22",
  );
  expect(r.stock[0]).toMatchObject({
    short: 0,
    extra: 0,
    checked: 2,
    exceptions: [],
  });
});
