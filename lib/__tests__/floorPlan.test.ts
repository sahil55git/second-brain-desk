import { describe, expect, it } from "vitest";
import {
  addRowAfter, applyLive, cleanStudio, copyRow, deleteLine, deleteRow, describeGodownRec, fillLines, insertLine,
  lineH, lotCap, moveRow, rowCap, setLineHeight, setRow, starter, starterStudio, withRows, type LotObj, type Row,
} from "../floorPlan";

const row = (l: number, h: number, d = 1, hs: Record<string, number> = {}): Row => ({ l, h, d, hs });

describe("floor plan stacks", () => {
  it("counts a stack row by row, with a line of its own height", () => {
    // first row 10 lines × 8 high, second row 8 lines × 6 high
    expect(lotCap({ rows: [row(10, 8), row(8, 6)] })).toBe(128);
    const r = row(10, 8, 1, { "3": 7 });
    expect(lineH(r, 3)).toBe(7);
    expect(lineH(r, 4)).toBe(8);
    expect(rowCap(r)).toBe(79);
    expect(rowCap(row(5, 4, 2))).toBe(40);
  });

  it("fills lines in order", () => {
    expect(fillLines({ rows: [row(3, 4), row(2, 4)], now: 10 })).toEqual([[4, 4, 2], [0, 0]]);
    expect(fillLines({ rows: [row(2, 3, 2)], now: 7 })).toEqual([[6, 1]]);
    expect(fillLines({ rows: [row(2, 3)], now: -5 })).toEqual([[0, 0]]);
  });

  it("edits rows and lines without breaking line heights", () => {
    let rows = [row(4, 6, 1, { "1": 5, "3": 2 })];
    rows = insertLine(rows, 0, 1); // new line after line 2 (index 1)
    expect(rows[0].l).toBe(5);
    expect(rows[0].hs).toEqual({ "1": 5, "4": 2 });
    rows = deleteLine(rows, 0, 1);
    expect(rows[0].l).toBe(4);
    expect(rows[0].hs).toEqual({ "3": 2 });
    rows = setRow(rows, 0, "l", 3); // the line past the end loses its own height
    expect(rows[0].hs).toEqual({});
    expect(setRow(rows, 0, "h", 99)[0].h).toBe(25);
    expect(setRow(rows, 0, "d", 0)[0].d).toBe(1);
    rows = setLineHeight(rows, 0, 2, 9);
    expect(lineH(rows[0], 2)).toBe(9);
    rows = setLineHeight(rows, 0, 2, null);
    expect(lineH(rows[0], 2)).toBe(6);
    expect(deleteLine([row(1, 4)], 0, 0)[0].l).toBe(1);
  });

  it("moves, copies, adds and removes rows", () => {
    const rows = [row(10, 8), row(8, 6)];
    expect(moveRow(rows, 1, 0).map((r) => r.l)).toEqual([8, 10]);
    expect(moveRow(rows, 0, 5)).toEqual(rows);
    expect(copyRow(rows, 0).map((r) => r.l)).toEqual([10, 10, 8]);
    expect(addRowAfter(rows, 1).map((r) => [r.l, r.h])).toEqual([[10, 8], [8, 6], [8, 6]]);
    expect(deleteRow(rows, 0).map((r) => r.l)).toEqual([8]);
    expect(deleteRow([row(3, 3)], 0)).toHaveLength(1);
    expect(rows[0].l).toBe(10); // never changed in place
  });

  it("keeps typed bags within the stack, but not a linked stack's app figure", () => {
    const base = starter("godown", "G", "g", 940, 830, 0).floors[0].objs.find((o) => o.kind === "lot") as LotObj;
    const small = [row(2, 2)];
    expect(withRows({ ...base, now: 50 }, small).now).toBe(4);
    expect(withRows({ ...base, now: 50, stack: "A1" }, small).now).toBe(50);
  });
});

describe("floor plan live figures", () => {
  it("puts godown bags and tank kg on linked things only", () => {
    const s = starterStudio();
    const g = s.places[0].floors[0];
    const l1 = g.objs.find((o) => o.name === "Karadi lot 1") as LotObj;
    l1.stack = "A1";
    const before = (g.objs.find((o) => o.name === "Karadi lot 2") as LotObj).now;
    const { places, changes } = applyLive(s.places, [{ stack: "a1 ", seed: "Karadi", bagsLeft: 150, kgLeft: 7000 }], [{ key: "sf", label: "Sunflower", stockKg: 1890.4 }, { key: "soyabean", label: "Soyabean", stockKg: null }]);
    const g2 = places[0].floors[0];
    expect((g2.objs.find((o) => o.name === "Karadi lot 1") as LotObj).now).toBe(150);
    expect((g2.objs.find((o) => o.name === "Karadi lot 2") as LotObj).now).toBe(before);
    const shop = places[2].floors[0].objs;
    expect(shop.find((o) => o.name === "Sunflower" && o.kind === "fix")).toMatchObject({ level: 1890 });
    expect(shop.find((o) => o.name === "Soyabean" && o.kind === "fix")).toMatchObject({ level: 0 });
    expect(changes.map((c) => [c.name, c.from, c.to, c.what])).toEqual([["Karadi lot 1", 180, 150, "bags"], ["Sunflower", 0, 1890, "kg"]]);
    // a linked stack that is used up shows 0; nothing changes when the figures are the same
    expect(applyLive(places, [], null).changes).toEqual([{ place: "Godown (Mill 2)", floor: "Ground floor", id: l1.id, name: "Karadi lot 1", from: 150, to: 0, what: "bags" }]);
    expect(applyLive(places, null, null).changes).toEqual([]);
  });

  it("describes godown records", () => {
    expect(describeGodownRec({ kind: "godown_in", ref: "A1", data: { bags: 40, kg: 1912, supplier: "Patil" } })).toBe("IN stack A1 · 40 bags · 1,912 kg from Patil");
    expect(describeGodownRec({ kind: "godown_out", ref: null, data: { stack: "B2", bags: 10, to: "Mill 1" } })).toBe("OUT stack B2 · 10 bags → Mill 1");
    expect(describeGodownRec({ kind: "godown_check", ref: "B2", data: { moisturePct: 8 } })).toBe("Check stack B2 · moisture 8%");
  });
});

describe("floor plan saved data", () => {
  it("reads back what it saves and repairs bad values", () => {
    const s = starterStudio();
    const once = cleanStudio(JSON.parse(JSON.stringify(s)))!;
    expect(cleanStudio(JSON.parse(JSON.stringify(once)))).toEqual(once);
    const names = (x: typeof s) => x.places.map((p) => p.floors.map((f) => f.objs.map((o) => `${o.kind}:${o.name}:${o.x},${o.y}`)));
    expect(names(once)).toEqual(names(s));
    expect((once.places[0].floors[0].objs.find((o) => o.name === "Karadi lot 3") as LotObj).rows).toEqual([row(10, 8), row(8, 6)]);
    expect(cleanStudio(null)).toBeNull();
    expect(cleanStudio({ places: [] })).toBeNull();
    const bad = cleanStudio({ places: [{ name: "X", w: 99999, floors: [{ objs: [{ kind: "lot", rows: [{ l: 500, h: -3, hs: { "2": 4, "900": 1, x: 2 } }], item: 99 }, { kind: "fix", sub: "spaceship" }, { kind: "zone", w: 5 }] }] }] })!;
    const objs = bad.places[0].floors[0].objs;
    expect(bad.places[0].w).toBe(1400);
    expect(objs).toHaveLength(2);
    const l = objs[0] as LotObj;
    expect(l.rows[0]).toEqual({ l: 40, h: 1, d: 1, hs: { "2": 4 } });
    expect(l.item).toBe(bad.items.length - 1);
    expect(objs[1]).toMatchObject({ kind: "zone", w: 10 });
  });

  it("starts with Godown, Mill 1 and a Shop with two floors and a road", () => {
    const s = starterStudio();
    expect(s.places.map((p) => p.name)).toEqual(["Godown (Mill 2)", "Mill 1", "Shop"]);
    expect(s.places[2].floors.map((f) => f.name)).toEqual(["Ground floor", "First floor"]);
    expect(s.places[2].floors[0].objs.some((o) => o.kind === "fix" && o.sub === "road")).toBe(true);
    const ids = s.places.flatMap((p) => p.floors.flatMap((f) => f.objs.map((o) => o.id)));
    expect(new Set(ids).size).toBe(ids.length);
    expect(starter("blank", "New", "p1", 600, 480, 60).floors[0].objs).toEqual([]);
  });
});
