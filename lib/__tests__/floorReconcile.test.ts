import { expect, it } from "vitest";
import { floorReview } from "../floorReconcile";
import type { CountLine } from "../stockCount";
const l: CountLine = {
  key: "one",
  name: "A1",
  floor: "Mill",
  kind: "stack",
  item: "Seed",
  unit: "bags",
  kgEach: 40,
  stack: "A1",
  tankKey: null,
  system: 10,
  counted: 10,
  by: null,
  at: null,
  note: "",
};
const stocks = [{ stack: "a1", bagsLeft: 12 }];
it("shows movements even if the original count matched", () => {
  expect(floorReview([l], stocks).adjustments).toMatchObject([
    { diff: -2, kg: 80, systemAt: 12 },
  ]);
});
it("blocks all duplicate links even with case and spacing differences", () => {
  const result = floorReview([l, { ...l, key: "two", stack: " a1 " }], stocks);
  expect(result.adjustments).toEqual([]);
  expect(result.reviewed.every((x) => x.issue)).toBe(true);
});
it("does not invent missing stock or round fractional bags", () => {
  for (const line of [
    { ...l, stack: "Z" },
    { ...l, unit: "cans" },
    { ...l, kgEach: 0 },
    { ...l, counted: 1.5 },
  ]) {
    const d = floorReview([line], stocks);
    expect(d.reviewed[0].issue).toBeTruthy();
    expect(d.adjustments).toEqual([]);
  }
});
it("never posts a tank, a manual stack or an uncounted position to the godown", () => {
  expect(
    floorReview(
      [
        { ...l, counted: null },
        { ...l, key: "b", kind: "typed" },
        { ...l, key: "c", kind: "tank", tankKey: "sf" },
      ],
      stocks,
    ).adjustments,
  ).toEqual([]);
});
