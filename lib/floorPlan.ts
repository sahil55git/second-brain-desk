// 🗺️ Floor plan (Layout Studio): top-view layouts of the godown, Mill 1, the shop or any new place,
// with floors, an outside area (road, pavement), bag stacks drawn line by line, tanks and fixtures.
// Pure — the screen is components/floor/FloorPlanStudio.tsx, tests in lib/__tests__/floorPlan.test.ts.
// Saved as one OpsRecord kind "floor_layout" (ref "studio"). Live figures come from the app:
// a stack linked to a Seed godown stack shows its bags left (lib/stockOps godownStacks), a tank
// linked to a stock-ledger row shows that row's kg (lib/stockLedger). Nothing here invents stock.

export type Orient = "h" | "v";
export interface Row { l: number; h: number; d: number; hs: Record<string, number> }
export interface Item { n: string; c: string; kg: number; unit: string }
export interface LotObj { id: string; kind: "lot"; name: string; item: number; x: number; y: number; orient: Orient; rows: Row[]; now: number; kgPer: string; came: string; note: string; locked?: boolean; stack?: string | null }
export interface ZoneObj { id: string; kind: "zone"; name: string; x: number; y: number; w: number; h: number; zc: number; locked?: boolean }
export interface FixObj { id: string; kind: "fix"; sub: string; name: string; x: number; y: number; w: number; h: number; cap?: number; level?: number; oil?: number; look?: number; run?: boolean; locked?: boolean; tank?: string | null }
export type Obj = LotObj | ZoneObj | FixObj;
export interface Floor { id: string; name: string; objs: Obj[] }
export interface Place { id: string; name: string; w: number; h: number; m: number; low: number; fl: string; floors: Floor[] }
export interface Studio { v: 1; items: Item[]; places: Place[] }

export const FLOOR_KIND = "floor_layout";
export const FLOOR_REF = "studio";

export const ITEMS0: Item[] = [
  { n: "Karadi", c: "#D9A441", kg: 46.7, unit: "bags" }, { n: "Groundnut", c: "#C27A4A", kg: 47.9, unit: "bags" },
  { n: "Mustard", c: "#9C9A2E", kg: 46.8, unit: "bags" }, { n: "Sunflower", c: "#4F4A45", kg: 40, unit: "bags" },
  { n: "Soyabean", c: "#E3C98A", kg: 45, unit: "bags" }, { n: "Khali", c: "#7A5A3A", kg: 43.5, unit: "bags" },
  { n: "Job-work seed", c: "#6A8CB8", kg: 46, unit: "bags" }, { n: "Empty 15 kg tin", c: "#3C8D93", kg: 0.8, unit: "cans" },
  { n: "Empty bags", c: "#B9A88A", kg: 0.2, unit: "bundles" }, { n: "Other", c: "#8A8FA0", kg: 45, unit: "pcs" },
];
export const ITEM_COLOURS = ["#D9A441", "#C27A4A", "#9C9A2E", "#4F4A45", "#E3C98A", "#7A5A3A", "#6A8CB8", "#3C8D93", "#B23A48", "#7B5EA7", "#D06C9A", "#8A8FA0"];
export const UNITS = ["bags", "cans", "boxes", "pcs"];

export interface SubDef { n: string; w: number; h: number; g: "Storage" | "Machines" | "Shop" | "Building" | "Outside"; c: string; tank?: boolean; round?: boolean; cap?: number; level?: number; oil?: number; mach?: boolean; look?: number; door?: boolean; wall?: boolean; stairs?: boolean; road?: boolean; pave?: boolean; tree?: boolean; park?: boolean; car?: boolean }
export const SUBS: Record<string, SubDef> = {
  tank: { n: "Oil tank", w: 110, h: 110, tank: true, cap: 580, level: 380, oil: 0, g: "Storage", c: "#E0B13A" },
  barrel: { n: "Barrel", w: 56, h: 56, tank: true, round: true, cap: 190, level: 180, oil: 1, g: "Storage", c: "#F2CF5B" },
  can: { n: "Oil can", w: 44, h: 44, tank: true, round: true, cap: 15, level: 9, oil: 4, g: "Storage", c: "#A9772A" },
  rack: { n: "Shelf / rack", w: 200, h: 44, look: 1, g: "Storage", c: "#B9C0C4" },
  expeller: { n: "Expeller", w: 160, h: 90, mach: true, look: 2, g: "Machines", c: "#3B4038" },
  filter: { n: "Filter press", w: 120, h: 70, mach: true, look: 1, g: "Machines", c: "#B9C0C4" },
  scale: { n: "Scale", w: 100, h: 70, look: 2, g: "Machines", c: "#3B4038" },
  printer: { n: "Printer", w: 50, h: 40, look: 4, g: "Machines", c: "#FFFFFF" },
  counter: { n: "Counter", w: 260, h: 60, look: 0, g: "Shop", c: "#C9A27A" },
  table: { n: "Table", w: 120, h: 80, look: 0, g: "Shop", c: "#C9A27A" },
  desk: { n: "Desk", w: 140, h: 70, look: 0, g: "Shop", c: "#C9A27A" },
  cash: { n: "Cash desk", w: 120, h: 70, look: 3, g: "Shop", c: "#2E6B3E" },
  tablet: { n: "Billing tablet", w: 60, h: 44, look: 2, g: "Shop", c: "#3B4038" },
  door: { n: "Door / shutter", w: 220, h: 16, door: true, g: "Building", c: "#B4610F" },
  wall: { n: "Wall", w: 200, h: 12, wall: true, g: "Building", c: "#6F6A5E" },
  pillar: { n: "Pillar", w: 36, h: 36, look: 2, g: "Building", c: "#3B4038" },
  stairs: { n: "Stairs", w: 70, h: 140, stairs: true, g: "Building", c: "#B9B09C" },
  road: { n: "Road / street", w: 600, h: 80, road: true, g: "Outside", c: "#4A4D4F" },
  pave: { n: "Pavement", w: 600, h: 40, pave: true, g: "Outside", c: "#CFC8B8" },
  gate: { n: "Gate", w: 160, h: 14, door: true, g: "Outside", c: "#B4610F" },
  tree: { n: "Tree", w: 60, h: 60, tree: true, g: "Outside", c: "#3F7A3A" },
  parking: { n: "Parking", w: 160, h: 100, park: true, g: "Outside", c: "#9AA0A4" },
  truck: { n: "Tempo / truck", w: 120, h: 54, car: true, g: "Outside", c: "#2D5A8C" },
};
export const OILS: [string, string][] = [["Karadi", "#E0B13A"], ["Sunflower", "#F2CF5B"], ["Soyabean", "#E8C77A"], ["Groundnut", "#D7A23C"], ["Crude", "#A9772A"], ["Empty", "#D9D1BF"]];

const int = (v: unknown, d: number, lo: number, hi: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };

// ---------------------------------------------------------------------------
// Stack plan: rows of lines; a line is a column of bags h high (its own height in hs) and d deep
// ---------------------------------------------------------------------------
export function lineH(r: Row, i: number): number { const v = r.hs?.[String(i)]; return v != null ? v : r.h; }
export function rowCap(r: Row): number { let c = 0; for (let i = 0; i < r.l; i++) c += lineH(r, i) * r.d; return c; }
export function lotCap(o: { rows: Row[] }): number { return o.rows.reduce((a, r) => a + rowCap(r), 0); }

/** Bags in each line, filling row by row, line by line (how the stack is drawn). */
export function fillLines(o: { rows: Row[]; now: number }): number[][] {
  let left = Math.max(0, o.now);
  return o.rows.map((r) => {
    const out: number[] = [];
    for (let i = 0; i < r.l; i++) { const has = Math.min(lineH(r, i) * r.d, left); left -= has; out.push(has); }
    return out;
  });
}

const cloneRows = (rows: Row[]): Row[] => rows.map((r) => ({ ...r, hs: { ...(r.hs || {}) } }));
export const LIMITS = { l: [1, 40], h: [1, 25], d: [1, 4] } as const;

/** Change one number of a row (lines, high or deep), keeping it in range; line heights past the end go. */
export function setRow(rows: Row[], ri: number, key: "l" | "h" | "d", value: number): Row[] {
  const out = cloneRows(rows);
  if (!out[ri]) return out;
  const [lo, hi] = LIMITS[key];
  out[ri][key] = Math.max(lo, Math.min(hi, Math.round(value)));
  if (key === "l") for (const k of Object.keys(out[ri].hs)) if (+k >= out[ri].l) delete out[ri].hs[k];
  return out;
}
export function setLineHeight(rows: Row[], ri: number, li: number, h: number | null): Row[] {
  const out = cloneRows(rows);
  if (!out[ri] || li < 0 || li >= out[ri].l) return out;
  if (h == null) delete out[ri].hs[String(li)];
  else out[ri].hs[String(li)] = Math.max(0, Math.min(LIMITS.h[1], Math.round(h)));
  return out;
}
export function insertLine(rows: Row[], ri: number, after: number): Row[] {
  const out = cloneRows(rows);
  const r = out[ri];
  if (!r || r.l >= LIMITS.l[1]) return out;
  const hs: Record<string, number> = {};
  for (const k of Object.keys(r.hs)) { const i = +k; hs[String(i > after ? i + 1 : i)] = r.hs[k]; }
  r.hs = hs; r.l += 1;
  return out;
}
export function deleteLine(rows: Row[], ri: number, li: number): Row[] {
  const out = cloneRows(rows);
  const r = out[ri];
  if (!r || r.l < 2) return out;
  const hs: Record<string, number> = {};
  for (const k of Object.keys(r.hs)) { const i = +k; if (i === li) continue; hs[String(i > li ? i - 1 : i)] = r.hs[k]; }
  r.hs = hs; r.l -= 1;
  return out;
}
export function moveRow(rows: Row[], from: number, to: number): Row[] {
  const out = cloneRows(rows);
  if (from < 0 || to < 0 || from >= out.length || to >= out.length || from === to) return out;
  const [r] = out.splice(from, 1);
  out.splice(to, 0, r);
  return out;
}
export function copyRow(rows: Row[], ri: number): Row[] {
  const out = cloneRows(rows);
  if (!out[ri]) return out;
  out.splice(ri + 1, 0, { ...out[ri], hs: { ...out[ri].hs } });
  return out;
}
export function addRowAfter(rows: Row[], ri: number): Row[] {
  const out = cloneRows(rows);
  const base = out[Math.min(ri, out.length - 1)] || { l: 8, h: 6, d: 1, hs: {} };
  out.splice(ri + 1, 0, { l: base.l, h: base.h, d: base.d, hs: {} });
  return out;
}
export function deleteRow(rows: Row[], ri: number): Row[] {
  if (rows.length < 2) return cloneRows(rows);
  const out = cloneRows(rows);
  out.splice(ri, 1);
  return out;
}
/** A lot after its rows change: bags never more than the stack can hold (unless linked to the app). */
export function withRows(o: LotObj, rows: Row[]): LotObj {
  const cap = lotCap({ rows });
  return { ...o, rows, now: o.stack ? o.now : Math.min(o.now, cap) };
}

// ---------------------------------------------------------------------------
// Live figures from the app
// ---------------------------------------------------------------------------
export interface StackFig { stack: string; seed: string; bagsLeft: number; kgLeft: number }
export interface TankFig { key: string; label: string; stockKg: number | null }
export interface LiveChange { place: string; floor: string; id: string; name: string; from: number; to: number; what: "bags" | "kg" }

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

/** Puts the app's figures on every linked stack and tank, in every place and floor. */
export function applyLive(places: Place[], stacks: StackFig[] | null, tanks: TankFig[] | null): { places: Place[]; changes: LiveChange[] } {
  const changes: LiveChange[] = [];
  const sBy = new Map((stacks || []).map((s) => [norm(s.stack), s]));
  const tBy = new Map((tanks || []).map((t) => [t.key, t]));
  const out = places.map((p) => ({
    ...p,
    floors: p.floors.map((f) => ({
      ...f,
      objs: f.objs.map((o) => {
        if (o.kind === "lot" && o.stack && stacks) {
          const s = sBy.get(norm(o.stack));
          const to = s ? Math.max(0, Math.round(s.bagsLeft)) : 0; // a stack used up is no longer listed
          if (to !== o.now) { changes.push({ place: p.name, floor: f.name, id: o.id, name: o.name, from: o.now, to, what: "bags" }); return { ...o, now: to }; }
        }
        if (o.kind === "fix" && o.tank && tanks) {
          const t = tBy.get(o.tank);
          if (t && t.stockKg != null) {
            const to = Math.round(t.stockKg);
            if (to !== Math.round(o.level || 0)) { changes.push({ place: p.name, floor: f.name, id: o.id, name: o.name, from: Math.round(o.level || 0), to, what: "kg" }); return { ...o, level: to }; }
          }
        }
        return o;
      }),
    })),
  }));
  return { places: out, changes };
}

/** A godown record as a short line for the activity list. */
export function describeGodownRec(r: { kind: string; ref: string | null; data: Record<string, unknown> }): string {
  const st = String(r.data.stack || r.ref || "?");
  const bags = Number(r.data.bags) || 0;
  const kg = Number(r.data.kg) || 0;
  const amt = `${bags} bags${kg ? ` · ${Math.round(kg).toLocaleString("en-IN")} kg` : ""}`;
  if (r.kind === "godown_in") return `IN stack ${st} · ${amt}${r.data.supplier ? ` from ${r.data.supplier}` : ""}`;
  if (r.kind === "godown_out") return `OUT stack ${st} · ${amt}${r.data.to ? ` → ${r.data.to}` : ""}`;
  if (r.kind === "godown_check") return `Check stack ${st}${r.data.moisturePct != null ? ` · moisture ${r.data.moisturePct}%` : ""}`;
  return r.kind;
}

// ---------------------------------------------------------------------------
// Saved data: checked and repaired when read, so a bad record never breaks the screen
// ---------------------------------------------------------------------------
const str = (v: unknown, d = "", max = 80) => (typeof v === "string" ? v.slice(0, max) : d);
function cleanRow(r: unknown): Row {
  const x = (r || {}) as Record<string, unknown>;
  const row: Row = { l: int(x.l, 8, 1, 40), h: int(x.h, 6, 1, 25), d: int(x.d, 1, 1, 4), hs: {} };
  const hs = (x.hs && typeof x.hs === "object" ? x.hs : {}) as Record<string, unknown>;
  for (const k of Object.keys(hs)) { const i = Number(k); if (Number.isInteger(i) && i >= 0 && i < row.l) row.hs[String(i)] = int(hs[k], row.h, 0, 25); }
  return row;
}
function cleanObj(o: unknown, nItems: number): Obj | null {
  const x = (o || {}) as Record<string, unknown>;
  const base = { id: str(x.id, "", 40) || Math.random().toString(36).slice(2, 10), name: str(x.name), x: int(x.x, 0, -2000, 4000), y: int(x.y, 0, -2000, 4000), locked: !!x.locked };
  if (x.kind === "lot") {
    const rows = Array.isArray(x.rows) && x.rows.length ? x.rows.slice(0, 30).map(cleanRow) : [cleanRow({})];
    return { ...base, kind: "lot", item: int(x.item, 0, 0, Math.max(0, nItems - 1)), orient: x.orient === "v" ? "v" : "h", rows, now: int(x.now, 0, 0, 100000), kgPer: str(x.kgPer, "0", 12), came: str(x.came), note: str(x.note, "", 200), stack: str(x.stack, "", 80) || null };
  }
  if (x.kind === "zone") return { ...base, kind: "zone", w: int(x.w, 200, 10, 4000), h: int(x.h, 140, 10, 4000), zc: int(x.zc, 0, 0, 4) };
  if (x.kind === "fix" && typeof x.sub === "string" && SUBS[x.sub]) {
    const S = SUBS[x.sub];
    return { ...base, kind: "fix", sub: x.sub, w: int(x.w, S.w, 10, 4000), h: int(x.h, S.h, 10, 4000), cap: int(x.cap, S.cap ?? 0, 0, 100000), level: int(x.level, S.level ?? 0, 0, 100000), oil: int(x.oil, S.oil ?? 0, 0, OILS.length - 1), look: int(x.look, S.look ?? 0, 0, 4), run: !!x.run, tank: str(x.tank, "", 40) || null };
  }
  return null;
}
export function cleanStudio(raw: unknown): Studio | null {
  const x = (raw || {}) as Record<string, unknown>;
  if (!Array.isArray(x.places) || !x.places.length) return null;
  const items: Item[] = Array.isArray(x.items) && x.items.length
    ? x.items.slice(0, 60).map((i) => { const y = (i || {}) as Record<string, unknown>; return { n: str(y.n, "Item", 40), c: /^#[0-9a-f]{6}$/i.test(String(y.c)) ? String(y.c) : "#8A8FA0", kg: Math.max(0, Number(y.kg) || 0), unit: str(y.unit, "bags", 12) || "bags" }; })
    : ITEMS0.map((i) => ({ ...i }));
  const places: Place[] = x.places.slice(0, 20).map((p, pi) => {
    const y = (p || {}) as Record<string, unknown>;
    const floors: Floor[] = (Array.isArray(y.floors) && y.floors.length ? y.floors : [{ id: "f0", name: "Ground floor", objs: [] }]).slice(0, 10).map((f, fi) => {
      const z = (f || {}) as Record<string, unknown>;
      return { id: str(z.id, "", 40) || `f${fi}`, name: str(z.name, "Floor", 40) || "Floor", objs: (Array.isArray(z.objs) ? z.objs : []).slice(0, 400).map((o) => cleanObj(o, items.length)).filter((o): o is Obj => !!o) };
    });
    const fl = str(y.fl, "", 40);
    return { id: str(y.id, "", 40) || `p${pi}`, name: str(y.name, "Layout", 40) || "Layout", w: int(y.w, 900, 300, 1400), h: int(y.h, 700, 300, 1200), m: int(y.m, 0, 0, 400), low: int(y.low, 15, 0, 90), fl: floors.some((f) => f.id === fl) ? fl : floors[0].id, floors };
  });
  return { v: 1, items, places };
}

// ---------------------------------------------------------------------------
// Starter layouts. Positions and sizes are a starting point to drag into place; bag counts are
// typed here until a stack is linked to a Seed godown stack. Tank sizes are the shop's real ones.
// ---------------------------------------------------------------------------
type Part = Omit<LotObj, "id"> | Omit<ZoneObj, "id"> | Omit<FixObj, "id">;
export function fix(sub: string, x: number, y: number, extra: Partial<FixObj> = {}): Omit<FixObj, "id"> {
  const S = SUBS[sub];
  return { kind: "fix", sub, name: S.n, x, y, w: S.w, h: S.h, cap: S.cap, level: S.level, oil: S.oil, look: S.look, run: false, tank: null, ...extra };
}
export function lot(name: string, item: number, x: number, y: number, rows: number[][], now: number, extra: Partial<LotObj> = {}, items: Item[] = ITEMS0): Omit<LotObj, "id"> {
  return { kind: "lot", name, item, x, y, orient: "h", rows: rows.map((r) => ({ l: r[0], h: r[1], d: r[2] || 1, hs: {} })), now, kgPer: String(items[item]?.kg ?? 0), came: "", note: "", stack: null, ...extra };
}
export function zone(name: string, x: number, y: number, w: number, h: number, zc: number): Omit<ZoneObj, "id"> { return { kind: "zone", name, x, y, w, h, zc }; }

export type StarterKind = "blank" | "godown" | "mill" | "shop";
export function starter(type: StarterKind, name: string, id: string, w: number, h: number, m: number): Place {
  let parts: Part[] = [];
  let upstairs: Part[] | null = null;
  if (type === "godown") parts = [
    zone("KHALI SIDE", 10, 10, 310, 780, 0), zone("AISLE", 340, 10, 220, 800, 1), zone("SEED SIDE", 580, 10, 350, 660, 2), zone("EMPTY BAGS & CANS", 30, 690, 270, 100, 3),
    fix("scale", 600, 700, { name: "Scale 300 kg", w: 130, h: 90 }), fix("door", 340, 812, { name: "Shutter → Mill 1", w: 260 }), fix("pillar", 450, 400),
    lot("Karadi lot 1", 0, 600, 40, [[10, 6], [10, 6], [10, 6]], 180, { came: "", note: "Oldest — use first" }),
    lot("Karadi lot 2", 0, 600, 170, [[10, 8], [10, 8]], 160), lot("Karadi lot 3", 0, 600, 280, [[10, 8], [8, 6]], 72),
    lot("Groundnut", 1, 600, 390, [[5, 4], [5, 4]], 38), lot("Mustard", 2, 770, 390, [[4, 6]], 22),
    lot("Khali A", 5, 30, 40, [[5, 4], [5, 4]], 40, { orient: "v" }), lot("Khali B", 5, 140, 40, [[6, 6]], 36, { orient: "v" }), lot("Khali C", 5, 250, 40, [[5, 4]], 20, { orient: "v", note: "Filling now" }),
    lot("Empty 15 kg tins", 7, 40, 720, [[6, 4]], 20), lot("Empty bags", 8, 190, 720, [[3, 5]], 12),
  ];
  if (type === "mill") parts = [
    zone("JOB-WORK SEED · WAITING", 20, 20, 300, 290, 4), zone("OWN SEED", 20, 330, 300, 200, 2), zone("KHALI STACK", 620, 20, 260, 260, 0), zone("SETTLING", 340, 420, 540, 200, 1),
    fix("expeller", 360, 110, { name: "Expeller", w: 170, h: 100, run: true }), fix("can", 545, 150, { name: "Oil can", level: 9 }), fix("scale", 370, 250, { name: "Scale S-18 300 kg", w: 150, h: 70 }),
    fix("tank", 370, 460, { name: "K2", cap: 300, level: 210, oil: 4, w: 120, h: 120 }), fix("tank", 520, 480, { name: "Small tank", cap: 100, level: 35, oil: 4, w: 80, h: 80 }), fix("barrel", 640, 490, { name: "Floor barrel", level: 120, oil: 4, w: 64, h: 64 }),
    fix("printer", 540, 260, { name: "Label printer" }), fix("door", 300, 702, { name: "Door" }),
    lot("Customer no. 1", 6, 40, 50, [[4, 3]], 12), lot("Customer no. 2", 6, 180, 50, [[3, 3]], 9), lot("Customer no. 3", 6, 40, 170, [[5, 4]], 18),
    lot("Our Karadi (from godown)", 0, 40, 360, [[6, 5]], 30), lot("Khali bags", 5, 640, 50, [[5, 4], [5, 4]], 26), lot("Empty 15 kg tins", 7, 40, 560, [[5, 3]], 11),
  ];
  if (type === "shop") {
    parts = [
      zone("TANKS", 20, 20, 560, 200, 1), zone("OIL BARRELS", 600, 20, 280, 200, 1), zone("CUSTOMERS", 160, 420, 400, 190, 4),
      fix("tank", 40, 40, { name: "Sunflower", cap: 2700, level: 0, oil: 1, w: 140, h: 160, tank: "sf" }),
      fix("tank", 195, 40, { name: "Soyabean", cap: 2700, level: 0, oil: 2, w: 140, h: 160, tank: "soyabean" }),
      fix("tank", 350, 60, { name: "Karadi tank 1", cap: 580, level: 0, oil: 0, w: 100, h: 120 }),
      fix("tank", 465, 60, { name: "Groundnut", cap: 580, level: 0, oil: 3, w: 100, h: 120, tank: "groundnut" }),
      fix("barrel", 620, 60, { name: "Barrel 1", level: 180, oil: 0, w: 70, h: 70 }), fix("barrel", 705, 60, { name: "Barrel 2", level: 90, oil: 3, w: 70, h: 70 }), fix("barrel", 790, 60, { name: "Barrel 3", level: 0, oil: 5, w: 70, h: 70 }),
      fix("counter", 170, 320, { name: "Weigh & Bill counter", w: 380, h: 64 }), fix("scale", 190, 260, { name: "Scale BT-0203", w: 110, h: 50 }), fix("tablet", 320, 262, { name: "Tablet" }), fix("printer", 400, 266, { name: "Receipt" }),
      fix("cash", 620, 310, { name: "Cashier desk", w: 160, h: 80 }), fix("rack", 30, 250, { name: "Packed oil shelf", w: 60, h: 280 }),
      fix("stairs", 820, 420, { name: "Stairs ↑", w: 60, h: 130 }), fix("table", 620, 430, { name: "Table", w: 140, h: 70 }), fix("desk", 620, 530, { name: "Owner desk", w: 170, h: 70 }), fix("door", 300, 624, { name: "Shop door", w: 240 }),
      lot("Fresh-crush seed", 0, 40, 560, [[4, 4]], 2),
      fix("pave", -150, 650, { name: "Pavement", w: 1200, h: 50 }), fix("road", -150, 710, { name: "Main road", w: 1200, h: 80 }),
      fix("truck", 20, 718, { name: "Tempo", w: 120, h: 54 }), fix("tree", -110, 560, { name: "Tree" }), fix("tree", 950, 560, { name: "Tree" }), fix("parking", 920, 380, { name: "Parking", w: 120, h: 150 }),
    ];
    upstairs = [fix("stairs", 820, 420, { name: "Stairs ↓", w: 60, h: 130 }), zone("STORE ROOM", 140, 40, 400, 300, 3), lot("Empty 15 kg tins", 7, 160, 80, [[8, 5], [8, 5]], 54)];
  }
  const withIds = (ps: Part[], pre: string) => ps.map((o, i) => ({ ...o, id: `${pre}${i}` }) as Obj);
  const floors: Floor[] = [{ id: `${id}f0`, name: "Ground floor", objs: withIds(parts, id) }];
  if (upstairs) floors.push({ id: `${id}f1`, name: "First floor", objs: withIds(upstairs, `${id}u`) });
  return { id, name, w, h, m, low: 15, fl: floors[0].id, floors };
}
export function starterStudio(): Studio {
  return {
    v: 1,
    items: ITEMS0.map((i) => ({ ...i })),
    places: [starter("godown", "Godown (Mill 2)", "g", 940, 830, 0), starter("mill", "Mill 1", "m", 900, 720, 0), starter("shop", "Shop", "s", 900, 640, 150)],
  };
}
