import { describe, expect, it } from "vitest";
import { adjustmentsFor, cleanCount, countCsv, countEditable, countLines, countSummary, lineDiff, setCounted, varianceHistory, type CountData, type CountLine, type PlanThing } from "../stockCount";

const things: PlanThing[] = [
  { id: "a", name: "Karadi lot 1", kind: "lot", floor: "Ground floor", item: "Karadi", unit: "bags", kgEach: 46.7, stack: "A1", now: 180 },
  { id: "b", name: "Khali C", kind: "lot", floor: "Ground floor", item: "Khali", unit: "bags", kgEach: 43.5, stack: null, now: 20 },
  { id: "t", name: "Sunflower", kind: "fix", floor: "Ground floor", isTank: true, item: "Sunflower", tankKey: "sf", level: 1750.4 },
  { id: "x", name: "Counter", kind: "fix", floor: "Ground floor" },
];
const line = (o: Partial<CountLine>): CountLine => ({ key: "k", name: "N", kind: "stack", floor: "G", item: "Karadi", unit: "bags", kgEach: 46.7, stack: "A1", tankKey: null, system: 100, counted: null, by: null, at: null, note: "", ...o });

describe("stock count", () => {
  it("lists every stack and tank with the system figure now", () => {
    const ls = countLines(things, [{ stack: "a1", bagsLeft: 168 }]);
    expect(ls.map((l) => [l.key, l.kind, l.system])).toEqual([["a", "stack", 168], ["b", "typed", 20], ["t", "tank", 1750]]);
    // a linked stack that is used up counts as 0; with no godown figures at all it has none
    expect(countLines(things, [])[0].system).toBe(0);
    expect(countLines(things, null)[0].system).toBeNull();
  });

  it("works out the difference and flags it the Stock page way", () => {
    expect(lineDiff(line({ counted: null })).state).toBe("todo");
    expect(lineDiff(line({ counted: 100 }))).toEqual({ diff: 0, kg: 0, pct: 0, flag: false, state: "match" });
    expect(lineDiff(line({ counted: 97 }))).toEqual({ diff: -3, kg: -140.1, pct: -3, flag: true, state: "short" });
    // 1 bag of 1000 is 0.1 %: a difference, not flagged
    expect(lineDiff(line({ system: 1000, counted: 1001 }))).toMatchObject({ diff: 1, state: "over", flag: false });
    // an empty-tin stack: 2 extra tins weigh 1.6 kg, more than 1 % → flagged
    expect(lineDiff(line({ kgEach: 0.8, system: 20, counted: 22 }))).toMatchObject({ kg: 1.6, flag: true });
    expect(lineDiff(line({ system: null, counted: 5 })).state).toBe("nosystem");
    expect(lineDiff(line({ system: 0, counted: 2 }))).toMatchObject({ pct: null, flag: true });
  });

  it("sums a count", () => {
    const ls = [line({ key: "1", counted: 97 }), line({ key: "2", counted: 100 }), line({ key: "3", item: "Khali", kgEach: 43.5, system: 20, counted: 22 }), line({ key: "4" })];
    const s = countSummary(ls);
    expect([s.lines, s.counted, s.matched, s.short, s.over, s.flagged]).toEqual([4, 3, 1, 1, 1, 2]);
    expect([s.shortKg, s.overKg, s.netKg]).toEqual([-140.1, 87, -53.1]);
    expect(s.byItem).toEqual([{ item: "Karadi", unit: "bags", system: 200, counted: 197, diff: -3, kg: -140.1 }, { item: "Khali", unit: "bags", system: 20, counted: 22, diff: 2, kg: 87 }]);
  });

  it("corrects only chosen linked stacks, from the bags left at approval", () => {
    const ls = [line({ key: "1", stack: "A1", counted: 160 }), line({ key: "2", stack: "B2", counted: 30 }), line({ key: "3", kind: "typed", stack: null, counted: 5 }), line({ key: "4", stack: "C3", counted: 50 })];
    // 2 bags left A1 after counting started (168 → 166 now): the correction is from 166, not 168
    const adj = adjustmentsFor(ls, ["1", "2", "3", "4"], [{ stack: "A1", bagsLeft: 166 }, { stack: "b2", bagsLeft: 25 }, { stack: "C3", bagsLeft: 50 }]);
    expect(adj).toEqual([
      { key: "1", stack: "A1", systemAt: 166, counted: 160, diff: -6, kind: "godown_out", bags: 6, kg: 280.2 },
      { key: "2", stack: "B2", systemAt: 25, counted: 30, diff: 5, kind: "godown_in", bags: 5, kg: 233.5 },
    ]);
    expect(adjustmentsFor(ls, ["2"], [{ stack: "B2", bagsLeft: 25 }]).map((a) => a.key)).toEqual(["2"]);
    expect(adjustmentsFor(ls, [], [])).toEqual([]);
  });

  it("keeps who counted and when, and locks an approved count", () => {
    const ls = setCounted([line({ key: "1" }), line({ key: "2" })], "1", 99.44, "Nilkant", "2026-12-18T10:00:00Z", "two torn bags");
    expect(ls[0]).toMatchObject({ counted: 99.4, by: "Nilkant", at: "2026-12-18T10:00:00Z", note: "two torn bags" });
    expect(ls[1].counted).toBeNull();
    expect(setCounted(ls, "1", null, "x", "y")[0]).toMatchObject({ counted: null, by: null, at: null });
    expect(setCounted(ls, "1", -4, "x", "y")[0].counted).toBe(0);
    expect(countEditable("counting")).toBe(true);
    expect(countEditable("approved")).toBe(false);
  });

  it("makes a CSV sheet and a history per stack", () => {
    const c: CountData = { place: "Godown", placeId: "g", startedBy: "S", startedAt: "", lines: [line({ key: "1", name: "Karadi, lot 1", counted: 97 }), line({ key: "2", name: "T", counted: null })], adjustments: [{ key: "1", stack: "A1", systemAt: 100, counted: 97, diff: -3, kind: "godown_out", bags: 3, kg: 140.1 }] };
    const csv = countCsv(c, "approved").split("\n");
    expect(csv).toHaveLength(3);
    expect(csv[1]).toContain('"Karadi, lot 1"');
    expect(csv[1]).toContain("CHECK");
    expect(csv[1]).toContain("−3 (100 → 97)");
    expect(csv[2].split(",")[15]).toBe("no");
    const h = varianceHistory([
      { id: "1", date: "2026-12-01", status: "approved", data: { ...c, lines: [line({ key: "1", name: "Lot", counted: 98 })] } },
      { id: "2", date: "2026-12-15", status: "approved", data: { ...c, lines: [line({ key: "1", name: "Lot", counted: 97 }), line({ key: "9", name: "Ok", counted: 100 })] } },
    ]);
    expect(h[0]).toMatchObject({ name: "Lot", totalKg: -233.5, shortCount: 2 });
    expect(h[0].counts.map((x) => x.date)).toEqual(["2026-12-15", "2026-12-01"]);
    expect(h[1]).toMatchObject({ name: "Ok", totalKg: 0, shortCount: 0 });
  });

  it("reads a saved count back safely", () => {
    expect(cleanCount(null)).toBeNull();
    const c = cleanCount({ place: "G", lines: [{ key: "a", kind: "bogus", system: "12", counted: "" }] })!;
    expect(c.lines[0]).toMatchObject({ key: "a", kind: "typed", system: 12, counted: null, unit: "bags" });
  });
});
