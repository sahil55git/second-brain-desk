import { describe, expect, it } from "vitest";
import { buildTally, sessionStamp, stockComparisonTotals, stockKg } from "../stockTally";

describe("manual stock tally", () => {
  it("keeps zero overrides and uses the entered stock movements", () => {
    const at = sessionStamp("2026-12-13", "NIGHT");
    const prior = [{ createdAt: sessionStamp("2026-12-12", "NIGHT"), stock: { sf: { today: 50 } } }];
    const { rows } = buildTally(prior, { sf: { today: 10, reportSale: 4, yesterdayOverride: 0, stockAdded: 15, stockOtherOut: 1 } }, at);
    expect(rows.find((row) => row.key === "sf")?.computed).toMatchObject({ yesterday: 0, yesterdaySource: "override", sale: 4, gap: 0 });
  });

  it("measures to the gram and flags negative sales as a stock movement issue", () => {
    const { rows } = buildTally([], {
      sf: { today: 1.001, reportSale: 0.001, yesterdayOverride: 1.002 },
      karadi1: { today: 12, yesterdayOverride: 10 },
    }, sessionStamp("2026-12-13", "NIGHT"));
    expect(rows.find((row) => row.key === "sf")?.computed.gap).toBe(0);
    expect(rows.find((row) => row.key === "karadi1")).toMatchObject({ flagged: true, computed: { sale: -2 } });
  });

  it("skips incomplete comparisons and does not net opposite gaps", () => {
    const { rows } = buildTally([], {
      sf: { today: 80, reportSale: 18, yesterdayOverride: 100 },
      karadi1: { today: 80, reportSale: 22, yesterdayOverride: 100 },
      groundnut: { today: 80, yesterdayOverride: 100 },
    }, sessionStamp("2026-12-13", "NIGHT"));
    expect(stockComparisonTotals(rows.map(({ computed }) => computed))).toEqual({ compared: 2, sale: 40, report: 40, gap: 4 });
    expect(stockKg(false)).toBeNull();
    expect(stockKg("")).toBeNull();
    expect(stockKg("0")).toBe(0);
  });
});
