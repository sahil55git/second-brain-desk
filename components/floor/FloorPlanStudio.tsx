"use client";

// 🗺️ Floor plan (Layout Studio): Godown, Mill 1, Shop or any new layout, with floors, an outside area,
// bag stacks edited line by line on the floor, tanks, machines, shop furniture and custom items.
// Saved for the owner as OpsRecord "floor_layout"; staff can look but not change it. Live: stacks
// linked to a Seed godown stack and tanks linked to a stock-ledger row follow the app every 20 s.
// Pure logic and tests: lib/floorPlan.ts.
import { Component, createRef, type CSSProperties, type PointerEvent as RPE } from "react";
import { useSession } from "next-auth/react";
import { businessDate } from "@/lib/register";
import { godownStacks, type OpsRec } from "@/lib/stockOps";
import { COUNT_KIND, cleanCount, countCsv, countLines, countSummary, lineDiff, setCounted, varianceHistory, type CountData, type CountRec, type PlanThing } from "@/lib/stockCount";
import {
  FLOOR_KIND, FLOOR_REF, ITEM_COLOURS, OILS, SUBS, UNITS, addRowAfter, applyLive, cleanStudio, copyRow, deleteLine, deleteRow,
  describeGodownRec, fillLines, fix, insertLine, lineH, lot, lotCap, moveRow, rowCap, setLineHeight, setRow, starter, starterStudio, withRows, zone,
  type FixObj, type LotObj, type Obj, type Place, type Row, type StackFig, type StarterKind, type Studio, type TankFig, type ZoneObj,
} from "@/lib/floorPlan";

const ZC: [string, string][] = [["rgba(122,90,58,.10)", "#7A5A3A"], ["rgba(226,183,64,.14)", "#8A6410"], ["rgba(46,107,62,.10)", "#2E6B3E"], ["rgba(110,106,94,.10)", "#545850"], ["rgba(60,110,170,.10)", "#2D5A8C"]];
const LOOK: [string, string, string][] = [["Wood", "#C9A27A", "#1E241F"], ["Steel", "#B9C0C4", "#1E241F"], ["Dark", "#3B4038", "#FFFFFF"], ["Green", "#2E6B3E", "#FFFFFF"], ["White", "#FFFFFF", "#1E241F"]];
const DARK = ["#4F4A45", "#7A5A3A", "#6A8CB8", "#3C8D93", "#B23A48", "#7B5EA7", "#8A8FA0", "#C27A4A", "#D06C9A"];
const T = 18;
const LIVE_MS = 20000;
const now12 = () => new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

interface Ed { lot: string; row: number; line: number }
interface Log { t: string; x: string; app?: boolean }
interface NI { n: string; c: string; unit: string; kg: string; edit: number | null }
interface S {
  studio: Studio; cur: string; sel: string | null; ed: Ed | null; snap: boolean; nums: boolean; view: "item" | "full"; lockAll: boolean; q: string;
  newOpen: boolean; nl: { name: string; tpl: StarterKind; size: number }; ni: NI | null; mv: { to: string | null; n: number };
  fly: { x: number; y: number; n: number; c: string } | null; last: string | null; n: number; live: boolean; flash: Record<string, boolean> | null;
  synced: string; log: Log[]; save: "idle" | "unsaved" | "saving" | "saved" | "error"; loaded: boolean; stacks: StackFig[]; tanks: TankFig[]; boxW: number;
  count: CountRec | null; cSel: string | null; counts: CountRec[]; report: boolean; repSel: string | null; approving: boolean; adjKeys: string[]; planKeys: string[]; approveNote: string; cMsg: string | null;
}

export default function FloorPlanStudio() {
  const { data: session, status } = useSession();
  const isOwner = (session?.user as { role?: string } | undefined)?.role === "OWNER";
  if (status === "loading") return <div className="fp-wait">Loading floor plan…</div>;
  return <StudioScreen isOwner={isOwner} me={session?.user?.name || "staff"} />;
}

class StudioScreen extends Component<{ isOwner: boolean; me: string }, S> {
  cSaveT: ReturnType<typeof setTimeout> | null = null;
  hist: string[] = [];
  roomRef = createRef<HTMLDivElement>();
  boxRef = createRef<HTMLDivElement>();
  recId: string | null = null;
  seen = new Set<string>();
  timers: ReturnType<typeof setTimeout>[] = [];
  saveT: ReturnType<typeof setTimeout> | null = null;
  liveT: ReturnType<typeof setInterval> | null = null;
  flT: ReturnType<typeof setTimeout> | null = null;
  ro: ResizeObserver | null = null;
  firstLive = true;

  constructor(p: { isOwner: boolean; me: string }) {
    super(p);
    this.state = {
      studio: starterStudio(), cur: "g", sel: null, ed: null, snap: true, nums: true, view: "item", lockAll: !p.isOwner, q: "",
      newOpen: false, nl: { name: "New layout", tpl: "blank", size: 1 }, ni: null, mv: { to: null, n: 5 }, fly: null, last: null, n: 100,
      live: true, flash: null, synced: "", log: [], save: "idle", loaded: false, stacks: [], tanks: [], boxW: 960,
      count: null, cSel: null, counts: [], report: false, repSel: null, approving: false, adjKeys: [], planKeys: [], approveNote: "", cMsg: null,
    };
  }

  // ------------------------------------------------------------------ data
  componentDidMount() {
    void this.load();
    void this.loadCounts();
    this.liveT = setInterval(() => { if (this.state.live && document.visibilityState === "visible") void this.pullLive(); }, LIVE_MS);
    if (typeof ResizeObserver !== "undefined" && this.boxRef.current) {
      this.ro = new ResizeObserver((e) => { const w = Math.round(e[0].contentRect.width); if (w && Math.abs(w - this.state.boxW) > 4) this.setState({ boxW: w }); });
      this.ro.observe(this.boxRef.current);
    }
  }
  componentWillUnmount() {
    if (this.liveT) clearInterval(this.liveT);
    if (this.saveT) clearTimeout(this.saveT);
    if (this.cSaveT) clearTimeout(this.cSaveT);
    if (this.flT) clearTimeout(this.flT);
    this.timers.forEach(clearTimeout);
    this.ro?.disconnect();
  }

  // ------------------------------------------------------------------ physical count
  async loadCounts() {
    try {
      const r = await fetch(`/api/ops-records?kinds=${COUNT_KIND}`);
      const j = await r.json();
      const counts: CountRec[] = ((j.data || []) as OpsRec[]).map((x) => ({ id: x.id, date: x.date, status: x.status, data: cleanCount(x.data) })).filter((x): x is CountRec => !!x.data).reverse();
      this.setState({ counts });
      return counts;
    } catch { return this.state.counts; }
  }
  planThings(pl: Place): PlanThing[] {
    const IT = this.state.studio.items;
    const out: PlanThing[] = [];
    for (const f of pl.floors) for (const o of f.objs) {
      if (o.kind === "lot") out.push({ id: o.id, name: o.name, kind: "lot", floor: f.name, item: IT[o.item]?.n || "", unit: IT[o.item]?.unit || "bags", kgEach: parseFloat(o.kgPer) || 0, stack: o.stack || null, now: o.now });
      else if (o.kind === "fix" && SUBS[o.sub]?.tank) out.push({ id: o.id, name: o.name || SUBS[o.sub].n, kind: "fix", floor: f.name, isTank: true, item: OILS[o.oil || 0]?.[0] || "Oil", tankKey: o.tank || null, level: o.level });
    }
    return out;
  }
  async startCount() {
    const pl = this.state.studio.places.find((x) => x.id === this.state.cur)!;
    const open = this.state.counts.find((c) => c.status !== "approved" && c.data.placeId === pl.id);
    if (open) { this.setState({ count: open, cSel: null, sel: null, ed: null, report: false }); return; }
    await this.pullLive();
    const lines = countLines(this.planThings(pl), this.state.stacks.length || this.state.studio.places.some((p) => p.floors.some((f) => f.objs.some((o) => o.kind === "lot" && o.stack))) ? this.state.stacks.map((x) => ({ stack: x.stack, bagsLeft: x.bagsLeft })) : null);
    if (!lines.length) { this.setState({ cMsg: "Nothing to count here: add stacks or tanks first." }); return; }
    const data: CountData = { place: pl.name, placeId: pl.id, startedBy: this.props.me, startedAt: new Date().toISOString(), lines };
    try {
      const r = await fetch("/api/ops-records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: COUNT_KIND, ref: pl.id, date: businessDate(Date.now()), status: "counting", data }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Could not start the count.");
      const rec: CountRec = { id: j.data.id, date: j.data.date, status: "counting", data };
      this.setState((s) => ({ count: rec, counts: [rec, ...s.counts], cSel: null, sel: null, ed: null, report: false, cMsg: null }));
      this.note(`Count started: ${pl.name}`);
    } catch (e) { this.setState({ cMsg: e instanceof Error ? e.message : "Could not start the count." }); }
  }
  setCountLine(key: string, counted: number | null, note?: string) {
    const c = this.state.count;
    if (!c || c.status === "approved") return;
    const data = { ...c.data, lines: setCounted(c.data.lines, key, counted, this.props.me, new Date().toISOString(), note) };
    const rec = { ...c, data };
    this.setState((s) => ({ count: rec, counts: s.counts.map((x) => (x.id === rec.id ? rec : x)) }));
    this.queueCountSave();
  }
  queueCountSave(status?: string) {
    if (this.cSaveT) clearTimeout(this.cSaveT);
    this.cSaveT = setTimeout(() => void this.saveCount(status), status ? 0 : 800);
  }
  async saveCount(status?: string) {
    const c = this.state.count;
    if (!c) return;
    const r = await fetch("/api/ops-records", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id, data: c.data, ...(status ? { status } : {}) }) }).catch(() => null);
    this.setState({ cMsg: r && r.ok ? null : "Count not saved — check the connection; it saves again on the next change." });
  }
  submitCount() {
    const c = this.state.count;
    if (!c) return;
    const rec = { ...c, status: "submitted", data: { ...c.data, submittedBy: this.props.me, submittedAt: new Date().toISOString() } };
    this.setState((s) => ({ count: rec, counts: s.counts.map((x) => (x.id === rec.id ? rec : x)) }), () => this.queueCountSave("submitted"));
    this.note(`Count sent to the owner: ${c.data.place}`);
  }
  openApprove() {
    const c = this.state.count;
    if (!c) return;
    const adjKeys = c.data.lines.filter((l) => l.kind === "stack" && (lineDiff(l).diff || 0) !== 0).map((l) => l.key);
    const planKeys = c.data.lines.filter((l) => l.kind === "typed" && (lineDiff(l).diff || 0) !== 0).map((l) => l.key);
    this.setState({ approving: true, adjKeys, planKeys, approveNote: "" });
  }
  async approve() {
    const c = this.state.count;
    if (!c) return;
    if (this.cSaveT) { clearTimeout(this.cSaveT); await this.saveCount(); }
    this.setState({ cMsg: "Approving…" });
    const r = await fetch("/api/stock-count/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id, adjust: this.state.adjKeys, note: this.state.approveNote }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { this.setState({ cMsg: j.error || "Could not approve — check the connection." }); return; }
    // typed (unlinked) stacks: the plan takes the counted figure when the owner chose it
    const plan = new Map(c.data.lines.filter((l) => this.state.planKeys.includes(l.key) && l.counted != null).map((l) => [l.key, Math.round(l.counted!)]));
    if (plan.size) {
      this.snapHist();
      this.setState((s) => ({ studio: { ...s.studio, places: s.studio.places.map((p) => (p.id !== c.data.placeId ? p : { ...p, floors: p.floors.map((f) => ({ ...f, objs: f.objs.map((o) => (o.kind === "lot" && plan.has(o.id) ? { ...o, now: plan.get(o.id)! } : o)) })) })) } }));
      this.queueSave();
    }
    const n = (j.adjustments || []).length;
    this.note(`Count approved: ${c.data.place} · ${n} godown correction(s)${plan.size ? ` · ${plan.size} plan stack(s) updated` : ""}`);
    await this.loadCounts();
    this.setState({ count: null, approving: false, cSel: null, cMsg: null, report: true, repSel: c.id });
    void this.pullLive();
  }
  async deleteCount(id: string) {
    if (!window.confirm("Delete this count? It has not been approved, so stock is not affected.")) return;
    const r = await fetch(`/api/ops-records?id=${id}`, { method: "DELETE" }).catch(() => null);
    if (!r || !r.ok) { this.setState({ cMsg: "Only the owner can delete a count." }); return; }
    this.setState((s) => ({ count: s.count?.id === id ? null : s.count, counts: s.counts.filter((x) => x.id !== id) }));
  }
  downloadCsv(c: CountRec) {
    const blob = new Blob([countCsv(c.data, c.status)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stock-count-${c.data.place.replace(/[^\w]+/g, "-")}-${c.date}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  printCount(c: CountRec) {
    const sum = countSummary(c.data.lines);
    const esc = (v: unknown) => String(v ?? "").replace(/[&<>]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[x]!);
    const adj = new Map((c.data.adjustments || []).map((a) => [a.key, a]));
    const rows = c.data.lines.map((l) => { const d = lineDiff(l), a = adj.get(l.key); return `<tr class="${d.flag ? "f" : ""}"><td>${esc(l.floor)}</td><td>${esc(l.name)}</td><td>${esc(l.item)}</td><td class="n">${l.system ?? "–"}</td><td class="n">${l.counted ?? "not counted"}</td><td class="n">${d.diff ?? ""}</td><td class="n">${d.kg ?? ""}</td><td>${d.flag ? "CHECK" : ""}</td><td>${a ? `${a.kind === "godown_in" ? "+" : "−"}${a.bags}` : ""}</td><td>${esc(l.by)}</td><td>${esc(l.note)}</td></tr>`; }).join("");
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Stock count ${esc(c.data.place)} ${esc(c.date)}</title><style>body{font:12px system-ui,sans-serif;margin:16px}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:10px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}.n{text-align:right}tr.f td{background:#fdecea}</style></head><body><h1>Stock count · ${esc(c.data.place)} · ${esc(c.date)}</h1><div>Status: ${esc(c.status)} · started by ${esc(c.data.startedBy)}${c.data.approvedBy ? ` · approved by ${esc(c.data.approvedBy)}` : ""} · counted ${sum.counted}/${sum.lines} · short ${sum.short} · over ${sum.over} · net ${sum.netKg} kg · flagged ${sum.flagged}</div><table><thead><tr><th>Floor</th><th>Stack / tank</th><th>Item</th><th>System</th><th>Counted</th><th>Diff</th><th>Diff kg</th><th></th><th>Corrected</th><th>By</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table><p>Signature: ____________________</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  async load() {
    try {
      const r = await fetch(`/api/ops-records?kinds=${FLOOR_KIND}`);
      const j = await r.json();
      const rec = (j.data || []).filter((x: OpsRec) => x.ref === FLOOR_REF).pop() as OpsRec | undefined;
      const st = rec ? cleanStudio((rec.data as { studio?: unknown }).studio) : null;
      if (rec) this.recId = rec.id;
      this.setState({ studio: st || starterStudio(), cur: (st || starterStudio()).places[0].id, loaded: true, log: [{ t: now12(), x: st ? "Floor plan loaded" : "Starter layouts: Godown, Mill 1, Shop — drag things to where they really are" }] });
    } catch {
      this.setState({ loaded: true, log: [{ t: now12(), x: "Could not load the saved plan — showing the starter layouts" }] });
    }
    void this.pullLive();
  }
  queueSave() {
    if (!this.props.isOwner) return;
    this.setState({ save: "unsaved" });
    if (this.saveT) clearTimeout(this.saveT);
    this.saveT = setTimeout(() => void this.saveNow(), 1500);
  }
  async saveNow() {
    if (!this.props.isOwner) return;
    this.setState({ save: "saving" });
    const studio = this.state.studio;
    try {
      const r = this.recId
        ? await fetch("/api/ops-records", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: this.recId, data: { studio } }) })
        : await fetch("/api/ops-records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: FLOOR_KIND, ref: FLOOR_REF, date: businessDate(Date.now()), data: { studio } }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "save failed");
      if (!this.recId && j.data?.id) this.recId = j.data.id;
      this.setState({ save: "saved", synced: this.state.synced });
    } catch {
      this.setState({ save: "error" });
    }
  }
  async pullLive() {
    const t = now12();
    let stacks: StackFig[] | null = null, tanks: TankFig[] | null = null;
    const newLines: Log[] = [];
    try {
      const r = await fetch("/api/ops-records?kinds=godown_in,godown_out,godown_check");
      if (r.ok) {
        const recs = ((await r.json()).data || []) as OpsRec[];
        stacks = godownStacks(recs, businessDate(Date.now())).map((s) => ({ stack: s.stack, seed: s.seed, bagsLeft: s.bagsLeft, kgLeft: s.kgLeft }));
        const fresh = recs.filter((x) => !this.seen.has(x.id));
        fresh.forEach((x) => this.seen.add(x.id));
        if (!this.firstLive) for (const x of fresh.slice(-5)) newLines.push({ t, x: describeGodownRec(x), app: true });
      }
    } catch { /* offline: keep the last figures */ }
    try {
      const r = await fetch(`/api/stock-ledger?asOf=${businessDate(Date.now())}`);
      if (r.ok) {
        const rows = ((await r.json()).data?.rows || []) as { key: string; label: string; stockKg: number | null }[];
        tanks = rows.map((x) => ({ key: x.key, label: x.label, stockKg: x.stockKg }));
      }
    } catch { /* not allowed or offline */ }
    this.firstLive = false;
    const { places, changes } = applyLive(this.state.studio.places, stacks, tanks);
    const flash: Record<string, boolean> = {};
    for (const c of changes) { flash[c.id] = true; newLines.push({ t, x: `${c.name} (${c.place}) ${c.from} → ${c.to} ${c.what}`, app: true }); }
    this.setState((s) => ({
      studio: changes.length ? { ...s.studio, places } : s.studio,
      stacks: stacks || s.stacks, tanks: tanks || s.tanks, synced: stacks || tanks ? t : s.synced,
      flash: changes.length ? flash : s.flash, log: newLines.reverse().concat(s.log).slice(0, 10),
    }));
    if (changes.length) {
      this.queueSave();
      if (this.flT) clearTimeout(this.flT);
      this.flT = setTimeout(() => this.setState({ flash: null }), 1700);
    }
  }

  // ------------------------------------------------------------------ helpers
  P() {
    const s = this.state;
    const pl = s.studio.places.find((p) => p.id === s.cur) || s.studio.places[0];
    const f = pl.floors.find((x) => x.id === pl.fl) || pl.floors[0];
    return { ...pl, objs: f.objs, fName: f.name, fId: f.id };
  }
  snapHist() { this.hist.push(JSON.stringify(this.state.studio)); if (this.hist.length > 40) this.hist.shift(); }
  setP(fn: (p: ReturnType<StudioScreen["P"]>) => Partial<Place> & { objs?: Obj[] }, keep = false) {
    if (!keep) this.snapHist();
    this.setState((s) => ({
      studio: {
        ...s.studio,
        places: s.studio.places.map((p) => {
          if (p.id !== s.cur) return p;
          const f = p.floors.find((x) => x.id === p.fl) || p.floors[0];
          const patch = fn({ ...p, objs: f.objs, fName: f.name, fId: f.id });
          const { objs, ...rest } = patch;
          const out: Place = { ...p, ...rest };
          if (objs) out.floors = out.floors.map((x) => (x.id === f.id ? { ...x, objs } : x));
          return out;
        }),
      },
    }));
    this.queueSave();
  }
  upd(id: string, fn: Partial<Obj> | ((o: Obj) => Partial<Obj>), keep = false) {
    this.setP((p) => ({ objs: p.objs.map((o) => (o.id === id ? ({ ...o, ...(typeof fn === "function" ? fn(o) : fn) } as Obj) : o)) }), keep);
  }
  add(o: Omit<Obj, "id">) {
    const id = `n${Date.now().toString(36)}${this.state.n}`;
    this.setP((p) => ({ objs: p.objs.concat([{ ...o, id } as Obj]) }));
    this.setState((s) => ({ n: s.n + 1, sel: id, last: id, ed: null }));
  }
  note(x: string) { this.setState((s) => ({ log: [{ t: now12(), x }].concat(s.log).slice(0, 10) })); }
  scaleK() { const p = this.P(); const r = this.roomRef.current?.getBoundingClientRect(); return r && r.width ? r.width / p.w : 1; }
  canEdit(o?: Obj) { return this.props.isOwner && !this.state.lockAll && !(o && o.locked); }

  drag(o: Obj, e: RPE, mode: "move" | "size") {
    if (this.state.count) { if (o.kind === "lot" || (o.kind === "fix" && SUBS[o.sub]?.tank)) this.setState({ cSel: o.id }); return; }
    this.setState((s) => ({ sel: o.id, newOpen: false, ed: s.ed && s.ed.lot === o.id ? s.ed : null }));
    if (!this.canEdit(o)) return;
    e.stopPropagation();
    const p = this.P(), k = this.scaleK(), sx = e.clientX, sy = e.clientY, ox = o.x, oy = o.y, m = p.m;
    const ow = "w" in o ? o.w : 0, oh = "h" in o ? o.h : 0;
    let first = true;
    const g = (v: number) => (this.state.snap ? Math.round(v / 10) * 10 : Math.round(v));
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / k, dy = (ev.clientY - sy) / k;
      if (Math.abs(dx) + Math.abs(dy) < 2) return;
      if (first) { this.snapHist(); first = false; }
      if (mode === "size") this.upd(o.id, { w: Math.max(10, Math.min(p.w + 2 * m, g(ow + dx))), h: Math.max(10, Math.min(p.h + 2 * m, g(oh + dy))) } as Partial<Obj>, true);
      else this.upd(o.id, { x: Math.max(-m - 20, Math.min(p.w + m - 20, g(ox + dx))), y: Math.max(-m - 20, Math.min(p.h + m - 20, g(oy + dy))) }, true);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  rowDrag(o: LotObj, i: number, e: RPE) {
    if (this.state.count) { this.setState({ cSel: o.id }); return; }
    this.setState({ sel: o.id, ed: { lot: o.id, row: i, line: 0 } });
    if (!this.canEdit(o)) return;
    e.stopPropagation();
    const k = this.scaleK(), vert = o.orient === "h", step = 22;
    let start = vert ? e.clientY : e.clientX, idx = i, moved = false;
    const move = (ev: PointerEvent) => {
      const d = ((vert ? ev.clientY : ev.clientX) - start) / k;
      const cur = this.P().objs.find((x) => x.id === o.id) as LotObj | undefined;
      if (!cur) return;
      const to = d > step && idx < cur.rows.length - 1 ? idx + 1 : d < -step && idx > 0 ? idx - 1 : idx;
      if (to === idx) return;
      if (!moved) { this.snapHist(); moved = true; }
      this.upd(o.id, { rows: moveRow(cur.rows, idx, to) } as Partial<Obj>, true);
      start += (to > idx ? step : -step) * k; idx = to;
      this.setState({ ed: { lot: o.id, row: idx, line: 0 } });
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  box(o: Obj) {
    if (o.kind !== "lot") return { cx: o.x + o.w / 2, cy: o.y + o.h / 2, w: o.w, h: o.h };
    const ml = Math.max(...o.rows.map((r) => r.l + 1)), n = o.rows.reduce((a, r) => a + r.d, 0);
    const w = o.orient === "h" ? 12 + ml * 20 : 12 + n * 20 + o.rows.length * 3, h = o.orient === "h" ? 26 + n * 20 + o.rows.length * 3 : 26 + ml * 20;
    return { cx: o.x + w / 2, cy: o.y + h / 2, w: Math.max(w, 110), h };
  }
  moveBags(src: LotObj) {
    const s = this.state, p = this.P(), tgt = p.objs.find((o) => o.id === s.mv.to);
    if (!tgt || s.fly || src.stack) return;
    const n = Math.min(s.mv.n, src.now);
    if (!n) return;
    const a = this.box(src), b = this.box(tgt), c = s.studio.items[src.item]?.c || "#888";
    this.setState({ fly: { x: a.cx - 17, y: a.cy - 13, n, c } });
    this.timers.push(setTimeout(() => this.setState((st) => ({ fly: st.fly && { ...st.fly, x: b.cx - 17, y: b.cy - 13 } })), 50));
    this.timers.push(setTimeout(() => {
      this.setP((pl) => ({ objs: pl.objs.map((o) => {
        if (o.id === src.id && o.kind === "lot") return { ...o, now: o.now - n };
        if (o.id === tgt.id && o.kind === "lot" && !o.stack) return { ...o, now: Math.min(lotCap(o), o.now + n) };
        return o;
      }) }));
      this.setState({ fly: null });
      this.note(`Moved ${n} ${s.studio.items[src.item]?.unit || ""} ${src.name} → ${tgt.name} (on the plan only)`);
    }, 1250));
  }
  setRows(so: LotObj, fn: (rows: Row[]) => Row[], ed?: Ed) {
    this.upd(so.id, (o) => withRows(o as LotObj, fn((o as LotObj).rows)));
    if (ed) this.setState({ ed });
  }

  // ------------------------------------------------------------------ render
  render() {
    const s = this.state, p = this.P(), IT = s.studio.items, owner = this.props.isOwner, m = p.m;
    const q = s.q.trim().toLowerCase(), low = p.low / 100, ed = s.ed;
    const siteW = p.w + 2 * m, siteH = p.h + 2 * m;
    const boxW = Math.max(300, s.boxW), boxH = Math.min(860, Math.max(420, Math.round(boxW * 0.9)));
    const zoom = Math.min(1, (boxW - 20) / siteW, (boxH - 20) / siteH);
    const so = p.objs.find((o) => o.id === s.sel) || null;
    const edScale = Math.min(1.35, 1 / zoom);
    const cur = (o: Obj) => (this.canEdit(o) ? "grab" : "default");

    const cLine = new Map((s.count?.data.lines || []).map((l) => [l.key, l]));
    const badge = (o: Obj) => {
      const l = cLine.get(o.id);
      if (!l) return null;
      const d = lineDiff(l);
      const [bg, txt] = d.state === "todo" ? ["#8B8574", "?"] : d.state === "match" ? ["#2E8A47", "✓"] : d.state === "nosystem" ? ["#2D5A8C", `${l.counted}`] : [d.state === "short" ? "#B42318" : "#B4610F", `${d.diff! > 0 ? "+" : ""}${d.diff}`];
      return <button className={`fp-cbadge ${s.cSel === o.id ? "on" : ""}`} aria-label={`Count ${o.name}`} onClick={() => this.setState({ cSel: o.id })} style={{ background: bg }}>{txt}</button>;
    };
    const renderObj = (o: Obj) => {
      const sel = s.sel === o.id;
      const match = !q || `${o.name} ${o.kind === "lot" ? IT[o.item]?.n || "" : ""}`.toLowerCase().includes(q);
      const cls = o.id === s.last ? "fp-drop" : s.flash?.[o.id] ? "fp-flash" : "";
      const countable = !s.count || cLine.has(o.id);
      const wrap: CSSProperties = { position: "absolute", left: o.x, top: o.y, opacity: !match ? 0.25 : countable ? 1 : 0.45 };
      const handle = sel && o.kind !== "lot" && this.canEdit(o) && <button className="fp-handle" aria-label="Resize" style={{ left: o.w - 10, top: o.h - 10 }} onPointerDown={(e) => this.drag(o, e, "size")} />;
      if (o.kind === "zone") {
        const z = ZC[o.zc] || ZC[0];
        return <div key={o.id} className={cls} style={wrap}><button className="fp-zone" aria-label={o.name} onPointerDown={(e) => this.drag(o, e, "move")} style={{ width: o.w, height: o.h, background: z[0], color: z[1], border: sel ? "3px solid #2E6B3E" : `2px dashed ${z[1]}`, cursor: cur(o) }}>{o.name}</button>{handle}</div>;
      }
      if (o.kind === "fix") {
        const S = SUBS[o.sub], lk = LOOK[o.look || 0], tall = o.h > o.w;
        let bg = lk[1], fg = lk[2], rad = "10px", sub2 = "", name = o.name, bd = "1px solid rgba(0,0,0,.2)";
        if (S.tank) { bg = "#F2EEE5"; fg = "#1E241F"; rad = S.round ? "50%" : "12px"; sub2 = `${Math.round(o.level || 0)}/${o.cap}`; bd = "2px solid #8B8574"; }
        if (S.door) { bg = `repeating-linear-gradient(${tall ? "0deg" : "90deg"},#B4610F 0 12px,#F5F1E8 12px 20px)`; fg = "#1E241F"; rad = "3px"; name = ""; }
        if (S.wall) { bg = "#6F6A5E"; rad = "2px"; name = ""; }
        if (S.stairs) { bg = `repeating-linear-gradient(${tall ? "0deg" : "90deg"},#B9B09C 0 2px,#EFEAE0 2px 14px)`; fg = "#1E241F"; rad = "4px"; }
        if (S.road) { bg = `${tall ? "repeating-linear-gradient(0deg,#F2D16B 0 22px,transparent 22px 44px) center/4px 100% no-repeat" : "repeating-linear-gradient(90deg,#F2D16B 0 22px,transparent 22px 44px) center/100% 4px no-repeat"}, #4A4D4F`; fg = "#FFFFFF"; rad = "2px"; bd = "none"; }
        if (S.pave) { bg = "linear-gradient(#B3AB97 2px, transparent 2px) 0 0/24px 24px, linear-gradient(90deg, #B3AB97 2px, transparent 2px) 0 0/24px 24px, #D4CDBD"; fg = "#3B4038"; rad = "2px"; bd = "none"; }
        if (S.tree) { bg = "radial-gradient(circle at 35% 35%, #6FA85F, #3F7A3A 60%, #2D5A2A)"; rad = "50%"; bd = "none"; name = ""; }
        if (S.park) { bg = "repeating-linear-gradient(90deg, #9AA0A4 0 2px, #C2C6C8 2px 40px)"; fg = "#1E241F"; rad = "4px"; }
        if (S.car) { bg = "linear-gradient(90deg, #2D5A8C 0 70%, #1F3F63 70% 100%)"; fg = "#FFFFFF"; rad = "8px"; }
        if (S.mach && o.run) sub2 = "running";
        const chip = S.tank ? "rgba(255,255,255,.8)" : S.road ? "#4A4D4F" : "transparent";
        const oil = OILS[o.oil || 0]?.[1] || "#E0B13A";
        return (
          <div key={o.id} className={cls} style={wrap}>
            <button className={`fp-fix ${S.car && o.run ? "fp-drive" : ""}`} aria-label={o.name || S.n} onPointerDown={(e) => this.drag(o, e, "move")}
              style={{ width: o.w, height: o.h, borderRadius: rad, background: bg, color: fg, border: sel ? "3px solid #2E6B3E" : bd, cursor: cur(o), boxShadow: sel ? "0 6px 16px rgba(0,0,0,.2)" : "none" }}>
              {S.tank && <span className="fp-lvl" style={{ height: `${Math.round(100 * Math.min(1, (o.level || 0) / (o.cap || 1)))}%`, background: oil }}><span className="fp-wave" style={{ backgroundImage: `radial-gradient(circle at 15px -6px, transparent 12px, ${oil} 13px)` }} /></span>}
              {S.mach && <svg className={o.run ? "fp-spin" : ""} aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></svg>}
              {name && <span className="fp-chip" style={{ background: chip }}>{name}</span>}
              {sub2 && <span className="fp-chip fp-sub" style={{ background: chip }}>{sub2}</span>}
              {o.tank && <span className="fp-chip fp-sub" style={{ background: chip }}>● app</span>}
              {S.mach && o.run && <span className="fp-drip" />}
            </button>
            {handle}
            {badge(o)}
          </div>
        );
      }
      const it = IT[o.item] || IT[0], cap = lotCap(o), fr = cap ? o.now / cap : 0, darkC = DARK.includes(it.c), isLow = fr < low;
      const fill = fillLines(o);
      return (
        <div key={o.id} className={cls} style={wrap}>
          <div className={`fp-lot ${isLow ? "fp-low" : ""}`} style={{ border: sel ? "3px solid #2E6B3E" : isLow ? "2px solid #B42318" : "1px solid #B9B09C", background: sel ? "#FFFFFF" : "rgba(255,255,255,.75)", boxShadow: sel ? "0 6px 16px rgba(0,0,0,.18)" : "none" }}>
            <button className="fp-lothead" aria-label={`${o.name}, ${o.now} ${it.unit}`} onPointerDown={(e) => this.drag(o, e, "move")} style={{ cursor: cur(o) }}>
              <span aria-hidden="true" className="fp-grip">⋮⋮</span><b>{o.name}</b><span className="fp-badge" style={{ background: isLow ? "#B42318" : "#1E241F" }}>{o.now}</span>{o.stack && <span className="fp-app">app</span>}
            </button>
            <span style={{ display: "flex", flexDirection: o.orient === "h" ? "column" : "row", gap: 3 }}>
              {o.rows.map((r, ri) => {
                const rsel = ed && ed.lot === o.id && ed.row === ri;
                return (
                  <span key={ri} style={{ display: "flex", flexDirection: o.orient === "h" ? "row" : "column", gap: 2, alignItems: "center", borderRadius: 5, outline: rsel ? "2px dashed #B4610F" : "none", outlineOffset: 1 }}>
                    <button className="fp-rowtab" aria-label={`Row ${ri + 1}, drag to move`} onPointerDown={(e) => this.rowDrag(o, ri, e)} style={{ width: o.orient === "h" ? 12 : T * r.d, height: o.orient === "h" ? T * r.d : 12 }}>{ri + 1}</button>
                    {fill[ri].map((has, i) => {
                      const H = lineH(r, i), hh = Math.ceil(has / r.d), a = hh ? 0.35 + 0.65 * (hh / Math.max(1, H)) : 0;
                      const col = s.view === "full" ? (isLow ? "#B42318" : fr < 0.5 ? "#D9822B" : "#2E8A47") : it.c;
                      const al = Math.round(a * 255).toString(16).padStart(2, "0");
                      const custom = r.hs[String(i)] != null, on = ed && ed.lot === o.id && ed.row === ri && ed.line === i;
                      return (
                        <button key={i} className="fp-tile" aria-label={`${o.name} row ${ri + 1} line ${i + 1}, ${hh} of ${H} high`} onClick={() => (s.count ? this.setState({ cSel: o.id }) : this.setState({ sel: o.id, ed: { lot: o.id, row: ri, line: i }, newOpen: false }))}
                          style={{ width: o.orient === "h" ? T : T * r.d, height: o.orient === "h" ? T * r.d : T, background: hh ? col + al : "transparent", border: hh ? (custom ? "1.5px solid #1E241F" : "none") : "1.5px dashed #A89F8A", color: (s.view === "full" || darkC) && a > 0.7 ? "#FFFFFF" : "#1E241F", outline: on ? "2px solid #B4610F" : "none", outlineOffset: 1 }}>
                          {s.nums ? (hh ? hh : custom ? `·${H}` : "") : ""}
                        </button>
                      );
                    })}
                  </span>
                );
              })}
            </span>
          </div>
          {badge(o)}
        </div>
      );
    };

    // floating stack editor
    let editor: JSX.Element | null = null;
    if (so && so.kind === "lot" && ed && ed.lot === so.id && so.rows[ed.row] && owner) {
      const ri = ed.row, r = so.rows[ri], li = Math.min(ed.line, r.l - 1), H = lineH(r, li), bx = this.box(so), it = IT[so.item] || IT[0];
      const ew = 280 * edScale;
      const ex = so.x + bx.w + 12 + ew > p.w + m ? Math.max(-m, so.x - ew - 12) : so.x + bx.w + 12;
      const ey = Math.max(-m, Math.min(p.h + m - 400 * edScale, so.y));
      const dis = !this.canEdit(so);
      const st = (k: "l" | "h" | "d", d: number) => () => this.setRows(so, (rows) => setRow(rows, ri, k, rows[ri][k] + d));
      const vert = so.orient === "h";
      editor = (
        <div className="fp-ed" style={{ left: ex, top: ey, transform: `scale(${edScale})` }}>
          <div className="fp-row"><b style={{ flex: 1, fontSize: 13 }}>{so.name}</b><button className="fp-sm" onClick={() => this.setState({ ed: null })} aria-label="Close stack editor">×</button></div>
          <div className="fp-cap">ROW {ri + 1} · {rowCap(r)} {it.unit}{dis ? " · locked" : ""}</div>
          <fieldset disabled={dis} className="fp-fs">
            <div className="fp-g3">
              {(["l", "h", "d"] as const).map((k) => (
                <div key={k}>{k === "l" ? "Lines" : k === "h" ? "High" : "Deep"}<div className="fp-step"><button className="fp-sm" onClick={st(k, -1)} aria-label={`Less ${k}`}>−</button><b>{r[k]}</b><button className="fp-sm" onClick={st(k, 1)} aria-label={`More ${k}`}>+</button></div></div>
              ))}
            </div>
            <div className="fp-g4">
              <button className="fp-b xs" onClick={() => ri > 0 && this.setRows(so, (rows) => moveRow(rows, ri, ri - 1), { lot: so.id, row: ri - 1, line: li })}>{vert ? "↑ Up" : "← Left"}</button>
              <button className="fp-b xs" onClick={() => ri < so.rows.length - 1 && this.setRows(so, (rows) => moveRow(rows, ri, ri + 1), { lot: so.id, row: ri + 1, line: li })}>{vert ? "↓ Down" : "→ Right"}</button>
              <button className="fp-b xs" onClick={() => this.setRows(so, (rows) => copyRow(rows, ri), { lot: so.id, row: ri + 1, line: 0 })}>Copy</button>
              <button className="fp-b xs red" onClick={() => so.rows.length > 1 && this.setRows(so, (rows) => deleteRow(rows, ri), { lot: so.id, row: Math.max(0, ri - 1), line: 0 })}>Delete</button>
            </div>
            <button className="fp-dash" onClick={() => this.setRows(so, (rows) => addRowAfter(rows, ri), { lot: so.id, row: ri + 1, line: 0 })}>+ New row after this one</button>
            <div className="fp-cap" style={{ borderTop: "1px solid #EEE8DA", paddingTop: 8 }}>LINE {li + 1} · {r.hs[String(li)] != null ? "own height" : "same as row"} · {H * r.d} {it.unit}</div>
            <div className="fp-row" style={{ fontSize: 12 }}>This line high <button className="fp-sm" onClick={() => this.setRows(so, (rows) => setLineHeight(rows, ri, li, H - 1))} aria-label="Lower this line">−</button><b style={{ width: 20, textAlign: "center" }}>{H}</b><button className="fp-sm" onClick={() => this.setRows(so, (rows) => setLineHeight(rows, ri, li, H + 1))} aria-label="Higher this line">+</button><button className="fp-b xs" style={{ marginLeft: "auto" }} onClick={() => this.setRows(so, (rows) => setLineHeight(rows, ri, li, null))}>Same as row</button></div>
            <div className="fp-g2">
              <button className="fp-b xs" onClick={() => this.setRows(so, (rows) => insertLine(rows, ri, li), { lot: so.id, row: ri, line: li + 1 })}>+ Line after</button>
              <button className="fp-b xs red" onClick={() => r.l > 1 && this.setRows(so, (rows) => deleteLine(rows, ri, li), { lot: so.id, row: ri, line: Math.max(0, li - 1) })}>Delete line</button>
            </div>
          </fieldset>
        </div>
      );
    }

    // library
    const groups: Record<string, { n: string; c: string; add: () => void }[]> = {
      "STACKS & AREAS": [
        { n: "Stack of bags / cans", c: "#D9A441", add: () => this.add(lot("New stack", 0, 40, 40, [[8, 6]], 48, {}, IT)) },
        { n: "Zone / area", c: "rgba(60,110,170,.35)", add: () => this.add(zone("NEW AREA", 60, 60, 200, 140, 4)) },
      ],
    };
    for (const k of Object.keys(SUBS)) {
      const S2 = SUBS[k], g = S2.g.toUpperCase();
      (groups[g] ||= []).push({ n: S2.n, c: S2.c, add: () => { const out = S2.g === "Outside"; if (out && !m) this.setP(() => ({ m: 150 })); this.add(fix(k, out ? 0 : 60, out ? p.h + 20 : 60)); } });
    }

    // totals
    const tot: Record<number, { n: string; c: string; u: string; a: number; kg: number }> = {};
    const oil: Record<string, { n: string; c: string; kg: number }> = {};
    for (const o of p.objs) {
      if (o.kind === "lot") { const it = IT[o.item] || IT[0]; const t = (tot[o.item] ||= { n: it.n, c: it.c, u: it.unit, a: 0, kg: 0 }); t.a += o.now; t.kg += o.now * (parseFloat(o.kgPer) || 0); }
      if (o.kind === "fix" && SUBS[o.sub].tank && o.oil !== 5) { const k = OILS[o.oil || 0][0]; const t = (oil[k] ||= { n: `${k} oil`, c: OILS[o.oil || 0][1], kg: 0 }); t.kg += o.level || 0; }
    }

    const saveTxt = !owner ? "View only — the owner edits the plan" : s.save === "saving" ? "Saving…" : s.save === "saved" ? "Saved ✓" : s.save === "unsaved" ? "Saving soon…" : s.save === "error" ? "Not saved — check the connection" : "";
    const sizes: [string, number, number][] = [["Small", 600, 480], ["Medium", 800, 640], ["Large", 940, 830]];
    const tpls: [StarterKind, string, string][] = [["blank", "Blank room", "empty floor"], ["godown", "Godown", "seed + khali"], ["mill", "Mill", "expeller, K2"], ["shop", "Shop", "tanks, counter, road"]];
    const on = (b: boolean) => (b ? "#E3EFE5" : "#FFFFFF");

    return (
      <div className="fp">
        <header className="fp-top">
          <h1>🗺️ Floor plan <span className="fp-kn">ನಕ್ಷೆ</span></h1>
          <nav className="fp-tabs">
            {s.studio.places.map((x) => (
              <button key={x.id} className="fp-tab" onClick={() => this.setState({ cur: x.id, sel: null, ed: null, mv: { to: null, n: 5 } })} style={{ background: x.id === s.cur ? "#2E6B3E" : "#FFFFFF", color: x.id === s.cur ? "#FFFFFF" : "#1E241F", border: x.id === s.cur ? "2px solid #2E6B3E" : "1px solid #C9C0AC" }}>{x.name}</button>
            ))}
            {owner && <button className="fp-tab dash" onClick={() => this.setState({ newOpen: true, sel: null, ed: null })}>+ New layout</button>}
          </nav>
          <a className="fp-b" href="/godown">🏚️ Seed godown</a>
        </header>

        <div className="fp-tools">
          {owner && <button className="fp-b" onClick={() => { const h = this.hist.pop(); if (h) { this.setState({ studio: JSON.parse(h), sel: null, ed: null }); this.queueSave(); } }} style={{ opacity: this.hist.length ? 1 : 0.5 }}>↶ Undo</button>}
          {owner && <button className="fp-b" onClick={() => this.setState({ snap: !s.snap })} style={{ background: on(s.snap) }}>Snap {s.snap ? "on" : "off"}</button>}
          <button className="fp-b" onClick={() => this.setState({ nums: !s.nums })} style={{ background: on(s.nums) }}>Numbers {s.nums ? "on" : "off"}</button>
          <button className="fp-b" onClick={() => this.setState({ view: s.view === "full" ? "item" : "full" })} style={{ background: s.view === "full" ? "#FFF6EA" : "#FFFFFF" }}>Colour: {s.view === "full" ? "how full" : "by item"}</button>
          {owner && <button className="fp-b" onClick={() => this.setState({ lockAll: !s.lockAll })} style={{ background: s.lockAll ? "#FBE3C2" : "#FFFFFF" }}>Layout {s.lockAll ? "locked" : "editable"}</button>}
          <input className="fp-in" value={s.q} onChange={(e) => this.setState({ q: e.target.value })} placeholder="Find item or stack…" aria-label="Find item or stack" style={{ width: 170, height: 38 }} />
          <button className="fp-b" onClick={() => { this.setState({ live: !s.live }); if (!s.live) void this.pullLive(); }} style={{ background: s.live ? "#E9F2EB" : "#FFFFFF", borderColor: s.live ? "#2E6B3E" : "#C9C0AC", display: "flex", alignItems: "center", gap: 6 }}>
            <span className={s.live ? "fp-live" : ""} style={{ width: 8, height: 8, borderRadius: "50%", background: s.live ? "#2E8A47" : "#A89F8A" }} />Live from app: {s.live ? "on" : "off"}
          </button>
          {!s.count && <button className="fp-b" style={{ background: "#FFF6EA", borderColor: "#B4610F", fontWeight: 700 }} onClick={() => void this.startCount()}>📋 {s.counts.some((c) => c.status !== "approved" && c.data.placeId === p.id) ? "Continue count" : "Count stock"}</button>}
          <button className="fp-b" onClick={() => { this.setState({ report: !s.report }); if (!s.report) void this.loadCounts(); }} style={{ background: s.report ? "#E9F2EB" : "#FFFFFF" }}>📊 Counts &amp; reports</button>
          <span className="fp-muted" style={{ marginLeft: "auto" }}>{saveTxt}</span>
        </div>

        <div className="fp-main">
          {owner && (
            <aside className="fp-lib">
              {Object.keys(groups).map((g) => (
                <div key={g} className="fp-libg">
                  <div className="fp-cap">{g}</div>
                  {groups[g].map((i) => <button key={i.n} className="fp-libi" onClick={i.add}><span style={{ background: i.c }} />{i.n}</button>)}
                </div>
              ))}
            </aside>
          )}

          <section className="fp-center">
            <div ref={this.boxRef} className="fp-box" style={{ height: boxH }}>
              <div className="fp-site" style={{ left: Math.round((boxW - siteW * zoom) / 2), top: Math.round((boxH - siteH * zoom) / 2), width: siteW, height: siteH, transform: `scale(${zoom})` }}>
                <div ref={this.roomRef} className="fp-room" style={{ left: m, top: m, width: p.w, height: p.h }}>
                  {p.objs.map(renderObj)}
                  {editor}
                  {s.fly && <div className="fp-fly" aria-hidden="true" style={{ left: s.fly.x, top: s.fly.y, background: s.fly.c }}>{s.fly.n}</div>}
                </div>
              </div>
              {!s.loaded && <div className="fp-wait" style={{ position: "absolute", inset: 0 }}>Loading…</div>}
            </div>
            <div className="fp-floors">
              <span className="fp-cap">FLOORS</span>
              {p.floors.map((f) => (
                <button key={f.id} className="fp-b" onClick={() => { this.setP(() => ({ fl: f.id }), true); this.setState({ sel: null, ed: null }); }} style={{ background: f.id === p.fId ? "#1E241F" : "#FFFFFF", color: f.id === p.fId ? "#FFFFFF" : "#1E241F", borderColor: f.id === p.fId ? "#1E241F" : "#C9C0AC" }}>{f.name} · {f.objs.length}</button>
              ))}
              {owner && <button className="fp-b dash" onClick={() => { const id = `f${Date.now().toString(36)}`; const nm = ["Ground floor", "First floor", "Second floor", "Third floor"][p.floors.length] || `Floor ${p.floors.length + 1}`; this.setP((x) => ({ floors: x.floors.concat([{ id, name: nm, objs: [] }]), fl: id })); this.setState({ sel: null, ed: null }); this.note(`Added ${nm} to ${p.name}`); }}>+ Floor</button>}
              {owner && <button className="fp-b" onClick={() => { const id = `f${Date.now().toString(36)}`; this.setP((x) => ({ floors: x.floors.concat([{ id, name: `${x.fName} copy`, objs: (JSON.parse(JSON.stringify(x.objs)) as Obj[]).map((o, i) => ({ ...o, id: `${id}o${i}` })) }]), fl: id })); this.setState({ sel: null, ed: null }); }}>Copy this floor</button>}
              <span className="fp-muted" style={{ marginLeft: "auto" }}>Tap a bag line to edit that row · drag a row&apos;s number tab to move it</span>
            </div>
          </section>

          <aside className="fp-side">
            {s.count && this.countPanel()}
            {!s.count && s.newOpen && owner && (
              <div className="fp-card" style={{ border: "2px solid #2E6B3E" }}>
                <b style={{ fontSize: 16 }}>New layout</b>
                <label className="fp-lbl">Name<input className="fp-in" value={s.nl.name} onChange={(e) => this.setState({ nl: { ...s.nl, name: e.target.value } })} /></label>
                <div className="fp-lbl">Start from<div className="fp-g2">{tpls.map((t) => <button key={t[0]} className="fp-pick" onClick={() => this.setState({ nl: { ...s.nl, tpl: t[0] } })} style={{ border: s.nl.tpl === t[0] ? "2px solid #2E6B3E" : "1px solid #C9C0AC", background: on(s.nl.tpl === t[0]) }}>{t[1]}<small>{t[2]}</small></button>)}</div></div>
                <div className="fp-lbl">Room size<div className="fp-row">{sizes.map((z, i) => <button key={z[0]} className="fp-pick" style={{ flex: 1, border: s.nl.size === i ? "2px solid #2E6B3E" : "1px solid #C9C0AC", background: on(s.nl.size === i) }} onClick={() => this.setState({ nl: { ...s.nl, size: i } })}>{z[0]}</button>)}</div></div>
                <div className="fp-row">
                  <button className="fp-b" style={{ flex: 1 }} onClick={() => this.setState({ newOpen: false })}>Cancel</button>
                  <button className="fp-go" style={{ flex: 2 }} onClick={() => {
                    const z = sizes[s.nl.size], id = `p${Date.now().toString(36)}`, pl = starter(s.nl.tpl, s.nl.name || "New layout", id, z[1], z[2], s.nl.tpl === "shop" ? 150 : 60);
                    this.snapHist();
                    this.setState((st) => ({ studio: { ...st.studio, places: st.studio.places.concat([pl]) }, cur: id, newOpen: false, sel: null, ed: null }));
                    this.queueSave(); this.note(`Created layout ${pl.name}`);
                  }}>Create layout</button>
                </div>
              </div>
            )}

            {!s.count && !so && !s.newOpen && (
              <div className="fp-card">
                <div className="fp-cap">LAYOUT</div>
                {owner ? (
                  <>
                    <label className="fp-lbl">Layout name<input className="fp-in" value={p.name} onChange={(e) => { const v = e.target.value; this.setP(() => ({ name: v })); }} style={{ fontWeight: 700 }} /></label>
                    <div className="fp-g3 sm">
                      <div>Room width {p.w}<div className="fp-step"><button className="fp-sm" onClick={() => this.setP((x) => ({ w: Math.max(300, x.w - 20) }))} aria-label="Narrower room">−</button><button className="fp-sm" onClick={() => this.setP((x) => ({ w: Math.min(1400, x.w + 20) }))} aria-label="Wider room">+</button></div></div>
                      <div>Room depth {p.h}<div className="fp-step"><button className="fp-sm" onClick={() => this.setP((x) => ({ h: Math.max(300, x.h - 20) }))} aria-label="Shorter room">−</button><button className="fp-sm" onClick={() => this.setP((x) => ({ h: Math.min(1200, x.h + 20) }))} aria-label="Deeper room">+</button></div></div>
                      <div>Outside space {m}<div className="fp-step"><button className="fp-sm" onClick={() => this.setP((x) => ({ m: Math.max(0, x.m - 30) }))} aria-label="Less outside space">−</button><button className="fp-sm" onClick={() => this.setP((x) => ({ m: Math.min(400, x.m + 30) }))} aria-label="More outside space">+</button></div></div>
                    </div>
                    <div className="fp-row" style={{ alignItems: "flex-end" }}><label className="fp-lbl" style={{ flex: 1 }}>This floor&apos;s name<input className="fp-in" value={p.fName} onChange={(e) => { const v = e.target.value; this.setP((x) => ({ floors: x.floors.map((f) => (f.id === x.fId ? { ...f, name: v } : f)) })); }} /></label><button className="fp-b red" onClick={() => { if (p.floors.length < 2) return; this.setP((x) => { const fl = x.floors.filter((f) => f.id !== x.fId); return { floors: fl, fl: fl[0].id }; }); this.setState({ sel: null, ed: null }); }}>Delete floor</button></div>
                    <div className="fp-row" style={{ fontSize: 13 }}>Low-stock alert below <button className="fp-sm" onClick={() => this.setP((x) => ({ low: Math.max(0, x.low - 5) }))} aria-label="Lower alert">−</button><b>{p.low}%</b><button className="fp-sm" onClick={() => this.setP((x) => ({ low: Math.min(90, x.low + 5) }))} aria-label="Higher alert">+</button></div>
                    <div className="fp-g3">
                      <button className="fp-b" onClick={() => { const raw = s.studio.places.find((x) => x.id === s.cur)!; const id = `p${Date.now().toString(36)}`; this.snapHist(); this.setState((st) => ({ cur: id, studio: { ...st.studio, places: st.studio.places.concat([{ ...JSON.parse(JSON.stringify(raw)), id, name: `${raw.name} copy` }]) } })); this.queueSave(); }}>Copy layout</button>
                      <button className="fp-b" onClick={() => this.setP(() => ({ objs: [] }))}>Clear floor</button>
                      <button className="fp-b red" onClick={() => { if (s.studio.places.length < 2 || !window.confirm(`Delete the layout "${p.name}"? Undo brings it back while this page is open.`)) return; this.snapHist(); this.setState((st) => { const pl = st.studio.places.filter((x) => x.id !== st.cur); return { studio: { ...st.studio, places: pl }, cur: pl[0].id, sel: null, ed: null }; }); this.queueSave(); }}>Delete</button>
                    </div>
                  </>
                ) : <div className="fp-muted">{p.name} · {p.fName}. Tap a stack or tank to see it.</div>}
              </div>
            )}

            {!s.count && so && so.kind === "lot" && this.lotPanel(so)}
            {!s.count && so && so.kind !== "lot" && this.objPanel(so)}

            {!s.count && so && owner && (
              <div className="fp-g3">
                <button className="fp-b" onClick={() => this.add({ ...(JSON.parse(JSON.stringify(so)) as Obj), name: `${so.name} copy`, x: so.x + 30, y: so.y + 30, locked: false })}>Copy</button>
                <button className="fp-b" onClick={() => this.upd(so.id, (o) => ({ locked: !o.locked }))}>{so.locked ? "Unlock" : "Lock"}</button>
                <button className="fp-b red" onClick={() => { this.setP((pl) => ({ objs: pl.objs.filter((o) => o.id !== so.id) })); this.setState({ sel: null, ed: null }); this.note(`Removed ${so.name}`); }}>Delete</button>
              </div>
            )}

            <div className="fp-card">
              <b>{p.name} · {p.fName} · stock</b>
              {Object.values(tot).map((t) => <div key={t.n} className="fp-tot"><span style={{ background: t.c }} /><span style={{ flex: 1 }}>{t.n}</span><b>{t.a} {t.u}</b><span className="fp-muted">{Math.round(t.kg).toLocaleString("en-IN")} kg</span></div>)}
              {Object.values(oil).map((t) => <div key={t.n} className="fp-tot"><span style={{ background: t.c, borderRadius: "50%" }} /><span style={{ flex: 1 }}>{t.n}</span><b>{Math.round(t.kg).toLocaleString("en-IN")} kg</b><span className="fp-muted">in tanks</span></div>)}
              {!Object.keys(tot).length && !Object.keys(oil).length && <div className="fp-muted">Nothing stored here yet.</div>}
              <div className="fp-muted">Stacks marked “app” show bags left in the Seed godown; tanks marked “● app” show the stock figure. Others are typed on the plan.</div>
            </div>
            <div className="fp-card">
              <div className="fp-row" style={{ justifyContent: "space-between" }}><b>Activity</b><span className="fp-muted">{s.live ? (s.synced ? `synced ${s.synced}` : "checking the app…") : "live off"}</span></div>
              {s.log.map((g, i) => <div key={`${i}${g.x}`} className="fp-log fp-drop" style={{ background: g.app ? "#E9F2EB" : "#F5F1E8" }}><span className="fp-muted">{g.t}</span> · {g.app && <b style={{ color: "#1F4A2A" }}>APP </b>}{g.x}</div>)}
            </div>
          </aside>
        </div>
        {s.report && this.reportView()}
        <style>{CSS}</style>
      </div>
    );
  }


  countPanel() {
    const s = this.state, c = s.count!, owner = this.props.isOwner, sum = countSummary(c.data.lines);
    const l = c.data.lines.find((x) => x.key === s.cSel) || null;
    const locked = c.status === "approved" || (c.status === "submitted" && !owner);
    const pl = s.studio.places.find((x) => x.id === c.data.placeId);
    const obj = l && pl ? pl.floors.flatMap((f) => f.objs).find((o) => o.id === l.key) : null;
    const full = obj && obj.kind === "lot" ? lotCap(obj) : null;
    const d = l ? lineDiff(l) : null;
    const col = (st: string) => (st === "match" ? "#1F4A2A" : st === "short" ? "#B42318" : st === "over" ? "#8A4A0B" : "#545850");
    const statusTxt = c.status === "counting" ? "Counting" : c.status === "submitted" ? "Sent to the owner" : "Approved";
    if (s.approving && owner) {
      const diffs = c.data.lines.filter((x) => (lineDiff(x).diff || 0) !== 0 || lineDiff(x).state === "nosystem");
      const tog = (k: "adjKeys" | "planKeys", key: string) => this.setState((st) => ({ [k]: st[k].includes(key) ? st[k].filter((x) => x !== key) : [...st[k], key] }) as Pick<S, "adjKeys" | "planKeys">);
      return (
        <div className="fp-card" style={{ border: "2px solid #B4610F" }}>
          <b style={{ fontSize: 16 }}>Approve count · {c.data.place}</b>
          <div className="fp-muted">{sum.counted} of {sum.lines} counted · {sum.short} short · {sum.over} over · net {sum.netKg} kg · {sum.flagged} to check{sum.counted < sum.lines ? ` · ${sum.lines - sum.counted} not counted (left as they are)` : ""}</div>
          {!diffs.length && <div>Everything counted matches the system. Approving records the count; nothing is corrected.</div>}
          {diffs.map((x) => {
            const dd = lineDiff(x);
            return (
              <div key={x.key} className="fp-inner" style={{ gap: 4 }}>
                <div className="fp-row" style={{ justifyContent: "space-between" }}><b>{x.name}</b><span style={{ color: col(dd.state), fontWeight: 700 }}>{dd.diff != null ? `${dd.diff > 0 ? "+" : ""}${dd.diff} ${x.unit} · ${dd.kg} kg${dd.flag ? " · CHECK" : ""}` : "no system figure"}</span></div>
                <div className="fp-muted">System {x.system ?? "–"} · counted {x.counted} · by {x.by || "–"}{x.note ? ` · ${x.note}` : ""}</div>
                {x.kind === "stack" && <label className="fp-row" style={{ fontSize: 13 }}><input type="checkbox" checked={s.adjKeys.includes(x.key)} onChange={() => tog("adjKeys", x.key)} /> Correct Seed godown stack {x.stack} to the count</label>}
                {x.kind === "typed" && <label className="fp-row" style={{ fontSize: 13 }}><input type="checkbox" checked={s.planKeys.includes(x.key)} onChange={() => tog("planKeys", x.key)} /> Update the plan to the count</label>}
                {x.kind === "tank" && <div className="fp-muted">Tank: recorded in this count only. Tank stock follows the daily closing count.</div>}
              </div>
            );
          })}
          <label className="fp-lbl">Reason / note (kept with the count)<input className="fp-in" value={s.approveNote} onChange={(e) => this.setState({ approveNote: e.target.value })} placeholder="e.g. torn bags, wrong stack entry" /></label>
          <div className="fp-muted">A correction is worked out from the bags left at the moment you approve, so a bag moved after counting started is not undone. Each one is saved as a Seed godown IN / OUT marked “physical count”.</div>
          <div className="fp-row"><button className="fp-b" style={{ flex: 1 }} onClick={() => this.setState({ approving: false })}>Back</button><button className="fp-go" style={{ flex: 2 }} onClick={() => void this.approve()}>Approve count</button></div>
          {s.cMsg && <div className="fp-muted" style={{ color: "#B42318" }}>{s.cMsg}</div>}
        </div>
      );
    }
    return (
      <div className="fp-card" style={{ border: "2px solid #B4610F" }}>
        <div className="fp-row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 16 }}>📋 Count · {c.data.place}</b><span className="fp-pillst">{statusTxt}</span></div>
        <div className="fp-prog"><span style={{ width: `${sum.lines ? Math.round((100 * sum.counted) / sum.lines) : 0}%` }} /></div>
        <div className="fp-muted">{sum.counted} of {sum.lines} counted · <b style={{ color: "#1F4A2A" }}>{sum.matched} match</b> · <b style={{ color: "#B42318" }}>{sum.short} short</b> · <b style={{ color: "#8A4A0B" }}>{sum.over} over</b> · net {sum.netKg} kg</div>
        {!l && <div className="fp-inner">Tap a stack or tank on the floor (grey <b>?</b> = not counted yet), or pick one below.</div>}
        {l && d && (
          <div className="fp-inner" style={{ background: "#FFF6EA" }}>
            <div className="fp-row" style={{ justifyContent: "space-between" }}><b>{l.name}</b><span className="fp-muted">{l.floor}</span></div>
            <div className="fp-muted">{l.item} · {l.kind === "stack" ? `Seed godown stack ${l.stack}` : l.kind === "tank" ? (l.tankKey ? "tank, stock figure from the app" : "tank, level typed on the plan") : "typed on the plan"}</div>
            <div className="fp-g2">
              <div className="fp-cbox"><span>System</span><b>{l.system ?? "–"}</b><small>{l.unit}</small></div>
              <div className="fp-cbox" style={{ borderColor: "#B4610F" }}><span>Counted</span><input aria-label={`Counted ${l.unit}`} className="fp-cin" inputMode="decimal" disabled={locked} value={l.counted ?? ""} onChange={(e) => this.setCountLine(l.key, e.target.value.trim() === "" ? null : Number(e.target.value) || 0)} placeholder="?" /><small>{l.unit}</small></div>
            </div>
            {!locked && (
              <div className="fp-wrap">
                <button className="fp-st" onClick={() => this.setCountLine(l.key, Math.max(0, (l.counted ?? l.system ?? 0) - (l.unit === "kg" ? 10 : 1)))}>−{l.unit === "kg" ? 10 : 1}</button>
                <button className="fp-st" onClick={() => this.setCountLine(l.key, (l.counted ?? l.system ?? 0) + (l.unit === "kg" ? 10 : 1))}>+{l.unit === "kg" ? 10 : 1}</button>
                {l.system != null && <button className="fp-b" style={{ height: 44 }} onClick={() => this.setCountLine(l.key, l.system)}>✓ Same as system</button>}
                {full != null && <button className="fp-b" style={{ height: 44 }} onClick={() => this.setCountLine(l.key, full)}>Full as drawn ({full})</button>}
                {l.counted != null && <button className="fp-b" style={{ height: 44 }} onClick={() => this.setCountLine(l.key, null)}>Clear</button>}
              </div>
            )}
            {d.state !== "todo" && <div style={{ fontWeight: 700, color: col(d.state) }}>{d.state === "match" ? "Matches the system ✓" : d.state === "nosystem" ? "No system figure — the count is recorded" : `${d.diff! > 0 ? "+" : ""}${d.diff} ${l.unit} · ${d.kg} kg${d.pct != null ? ` · ${d.pct}%` : ""}${d.flag ? " · CHECK" : ""}`}</div>}
            <label className="fp-lbl">Note<input className="fp-in" disabled={locked} value={l.note} onChange={(e) => this.setCountLine(l.key, l.counted, e.target.value)} placeholder="e.g. 2 torn bags, wet bags" /></label>
            {l.by && <div className="fp-muted">Counted by {l.by}{l.at ? ` · ${new Date(l.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : ""}</div>}
          </div>
        )}
        <div className="fp-clist">
          {c.data.lines.map((x) => {
            const dd = lineDiff(x);
            return (
              <button key={x.key} className="fp-cl" onClick={() => this.setState({ cSel: x.key })} style={{ background: s.cSel === x.key ? "#FFF6EA" : "#FFFFFF" }}>
                <span style={{ flex: 1, textAlign: "left" }}>{x.name}<small> · {x.floor}</small></span>
                <span className="fp-muted">{x.system ?? "–"} → {x.counted ?? "?"}</span>
                <b style={{ width: 64, textAlign: "right", color: col(dd.state) }}>{dd.state === "todo" ? "?" : dd.state === "match" ? "✓" : dd.diff != null ? `${dd.diff > 0 ? "+" : ""}${dd.diff}` : "•"}{dd.flag ? " !" : ""}</b>
              </button>
            );
          })}
        </div>
        {s.cMsg && <div className="fp-muted" style={{ color: "#B42318" }}>{s.cMsg}</div>}
        <div className="fp-g2">
          {c.status === "counting" && <button className="fp-go" onClick={() => this.submitCount()} disabled={!sum.counted}>Send to owner</button>}
          {owner && c.status !== "approved" && <button className="fp-go orange" style={{ height: 44 }} onClick={() => this.openApprove()} disabled={!sum.counted}>Approve…</button>}
          <button className="fp-b" onClick={() => this.setState({ count: null, cSel: null })}>Close (keeps the count)</button>
          {owner && c.status !== "approved" && <button className="fp-b red" onClick={() => void this.deleteCount(c.id)}>Delete count</button>}
        </div>
        <div className="fp-muted">Started by {c.data.startedBy} · {c.date}. Counts save as you go; anyone can continue on another phone.</div>
      </div>
    );
  }

  reportView() {
    const s = this.state, owner = this.props.isOwner;
    const sel = s.counts.find((c) => c.id === s.repSel) || null;
    const hist = varianceHistory(s.counts.filter((c) => c.status === "approved")).filter((h) => h.totalKg !== 0).slice(0, 12);
    const st = (x: string) => (x === "approved" ? "Approved" : x === "submitted" ? "Waiting for owner" : "Counting");
    return (
      <section className="fp-card fp-report">
        <div className="fp-row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 18 }}>📊 Stock counts &amp; reports</b><button className="fp-b xs" onClick={() => this.setState({ report: false })}>Close</button></div>
        {!s.counts.length && <div className="fp-muted">No counts yet. Press “📋 Count stock” to start one on the layout you are looking at.</div>}
        {!!s.counts.length && (
          <div className="fp-scroll"><table className="fp-t">
            <thead><tr><th scope="col">Date</th><th scope="col">Place</th><th scope="col">Status</th><th scope="col">Counted</th><th scope="col">Short</th><th scope="col">Over</th><th scope="col">Net kg</th><th scope="col">To check</th><th scope="col">Godown corrections</th><th scope="col">Counted by</th><th scope="col">Approved by</th></tr></thead>
            <tbody>{s.counts.map((c) => { const m = countSummary(c.data.lines); return (
              <tr key={c.id} onClick={() => this.setState({ repSel: c.id })} style={{ cursor: "pointer", background: s.repSel === c.id ? "#FFF6EA" : undefined }}>
                <td>{c.date}</td><th scope="row">{c.data.place}</th><td>{st(c.status)}</td><td>{m.counted}/{m.lines}</td><td style={{ color: "#B42318" }}>{m.short}</td><td style={{ color: "#8A4A0B" }}>{m.over}</td><td style={{ fontWeight: 700, color: m.netKg < 0 ? "#B42318" : m.netKg > 0 ? "#8A4A0B" : "#1F4A2A" }}>{m.netKg}</td><td>{m.flagged || ""}</td><td>{(c.data.adjustments || []).length || ""}</td><td>{Array.from(new Set(c.data.lines.map((l) => l.by).filter(Boolean))).join(", ") || c.data.startedBy}</td><td>{c.data.approvedBy || ""}</td>
              </tr>); })}</tbody>
          </table></div>
        )}
        {sel && (() => {
          const m = countSummary(sel.data.lines), adj = new Map((sel.data.adjustments || []).map((a) => [a.key, a]));
          return (
            <div className="fp-inner" style={{ background: "#FFFFFF", border: "1px solid #D9D1BF" }}>
              <div className="fp-row" style={{ flexWrap: "wrap", justifyContent: "space-between" }}>
                <b>{sel.data.place} · {sel.date} · {st(sel.status)}</b>
                <span className="fp-row">
                  <button className="fp-b xs" onClick={() => this.downloadCsv(sel)}>⬇ CSV</button>
                  <button className="fp-b xs" onClick={() => this.printCount(sel)}>🖨 Print / PDF</button>
                  {sel.status !== "approved" && <button className="fp-b xs" onClick={() => this.setState({ count: sel, cur: sel.data.placeId, report: false, cSel: null })}>Open count</button>}
                  {owner && sel.status !== "approved" && <button className="fp-b xs red" onClick={() => void this.deleteCount(sel.id)}>Delete</button>}
                </span>
              </div>
              {sel.data.approveNote && <div className="fp-muted">Note: {sel.data.approveNote}</div>}
              <div className="fp-scroll"><table className="fp-t">
                <thead><tr><th scope="col">Item</th><th scope="col">System</th><th scope="col">Counted</th><th scope="col">Difference</th><th scope="col">Difference kg</th></tr></thead>
                <tbody>{m.byItem.map((r) => <tr key={r.item + r.unit}><th scope="row">{r.item} ({r.unit})</th><td>{r.system}</td><td>{r.counted}</td><td style={{ color: r.diff < 0 ? "#B42318" : r.diff > 0 ? "#8A4A0B" : "#1F4A2A", fontWeight: 700 }}>{r.diff > 0 ? "+" : ""}{r.diff}</td><td>{r.kg}</td></tr>)}</tbody>
              </table></div>
              <div className="fp-scroll"><table className="fp-t">
                <thead><tr><th scope="col">Stack / tank</th><th scope="col">Floor</th><th scope="col">System</th><th scope="col">Counted</th><th scope="col">Diff</th><th scope="col">Diff kg</th><th scope="col">%</th><th scope="col">Check</th><th scope="col">Corrected</th><th scope="col">By</th><th scope="col">Note</th></tr></thead>
                <tbody>{sel.data.lines.map((l) => { const d = lineDiff(l), a = adj.get(l.key); return (
                  <tr key={l.key} style={{ background: d.flag ? "#FFF4F2" : undefined }}><th scope="row">{l.name}<br /><small className="fp-muted">{l.item}{l.stack ? ` · stack ${l.stack}` : ""}</small></th><td>{l.floor}</td><td>{l.system ?? "–"}</td><td>{l.counted ?? "not counted"}</td><td style={{ fontWeight: 700, color: (d.diff || 0) < 0 ? "#B42318" : (d.diff || 0) > 0 ? "#8A4A0B" : "#1F4A2A" }}>{d.diff == null ? "" : `${d.diff > 0 ? "+" : ""}${d.diff}`}</td><td>{d.kg ?? ""}</td><td>{d.pct ?? ""}</td><td>{d.flag ? "CHECK" : ""}</td><td>{a ? `${a.kind === "godown_in" ? "+" : "−"}${a.bags} (${a.systemAt} → ${a.counted})` : ""}</td><td>{l.by || ""}</td><td>{l.note}</td></tr>); })}</tbody>
              </table></div>
            </div>
          );
        })()}
        {!!hist.length && (
          <div className="fp-inner" style={{ background: "#FFFFFF", border: "1px solid #D9D1BF" }}>
            <b>Repeated differences (approved counts)</b>
            <div className="fp-muted">Stacks and tanks whose counts keep differing from the system — the first place to look for loss, wrong entries or unrecorded stock.</div>
            <div className="fp-scroll"><table className="fp-t">
              <thead><tr><th scope="col">Stack / tank</th><th scope="col">Place</th><th scope="col">Times short</th><th scope="col">Total diff kg</th><th scope="col">Last counts (newest first)</th></tr></thead>
              <tbody>{hist.map((h) => <tr key={h.place + h.name}><th scope="row">{h.name}</th><td>{h.place}</td><td>{h.shortCount}</td><td style={{ fontWeight: 700, color: h.totalKg < 0 ? "#B42318" : "#8A4A0B" }}>{h.totalKg}</td><td>{h.counts.map((x) => `${x.date.slice(5)}: ${x.diff == null ? "–" : (x.diff > 0 ? "+" : "") + x.diff}`).join(" · ")}</td></tr>)}</tbody>
            </table></div>
          </div>
        )}
      </section>
    );
  }

  lotPanel(so: LotObj) {
    const s = this.state, IT = s.studio.items, it = IT[so.item] || IT[0], cap = lotCap(so), owner = this.props.isOwner, p = this.P();
    const set = (patch: Partial<LotObj>) => this.upd(so.id, patch as Partial<Obj>);
    const ni = s.ni;
    const tg = p.objs.filter((o) => o.id !== so.id && (o.kind === "lot" || (o.kind === "fix" && ["door", "expeller", "scale", "truck", "gate"].includes(o.sub))));
    const tsel = tg.find((o) => o.id === s.mv.to);
    const kg = Math.round(so.now * (parseFloat(so.kgPer) || 0)).toLocaleString("en-IN");
    if (!owner) return (
      <div className="fp-card" style={{ border: "2px solid #2E6B3E" }}>
        <div className="fp-row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 16 }}>{so.name}</b><button className="fp-b xs" onClick={() => this.setState({ sel: null, ed: null })}>Done</button></div>
        <div>{it.n} · <b>{so.now}</b> / {cap} {it.unit} · ≈ {kg} kg</div>
        <div className="fp-muted">{so.rows.map((r, i) => `Row ${i + 1}: ${r.l}×${r.h}${r.d > 1 ? `×${r.d}` : ""}`).join(" · ")}</div>
        {so.stack && <div className="fp-muted">From the Seed godown, stack {so.stack}.</div>}
        {so.note && <div className="fp-muted">{so.note}</div>}
      </div>
    );
    return (
      <div className="fp-card" style={{ border: "2px solid #2E6B3E" }}>
        <div className="fp-row" style={{ justifyContent: "space-between" }}><span className="fp-cap">STACK</span><button className="fp-b xs" onClick={() => this.setState({ sel: null, ed: null })}>Done</button></div>
        <label className="fp-lbl">Stack name<input className="fp-in" value={so.name} onChange={(e) => set({ name: e.target.value })} style={{ fontWeight: 700 }} /></label>
        <div className="fp-wrap">
          {IT.map((x, i) => <button key={`${x.n}${i}`} className="fp-pill" onClick={() => set({ item: i, kgPer: String(x.kg) })} style={{ border: so.item === i ? "2px solid #2E6B3E" : "1px solid #C9C0AC", background: so.item === i ? "#E3EFE5" : "#FFFFFF" }}><span style={{ background: x.c }} />{x.n}</button>)}
          <button className="fp-pill dash" onClick={() => this.setState({ ni: { n: "", c: "#3C8D93", unit: "cans", kg: "1", edit: null } })}>+ New item</button>
          <button className="fp-pill" onClick={() => this.setState({ ni: { n: it.n, c: it.c, unit: it.unit, kg: String(it.kg), edit: so.item } })}>Edit item</button>
        </div>
        {ni && (
          <div className="fp-inner">
            <b>{ni.edit != null ? `Edit item: ${IT[ni.edit].n}` : "Create a new item"}</b>
            <label className="fp-lbl">Item name<input className="fp-in" value={ni.n} onChange={(e) => this.setState({ ni: { ...ni, n: e.target.value } })} placeholder="e.g. Empty 5 kg can" /></label>
            <div className="fp-wrap">{ITEM_COLOURS.map((c) => <button key={c} aria-label={`Colour ${c}`} className="fp-sw" onClick={() => this.setState({ ni: { ...ni, c } })} style={{ background: c, border: ni.c === c ? "3px solid #1E241F" : "1px solid #C9C0AC" }} />)}</div>
            <div className="fp-row">{UNITS.map((u) => <button key={u} className="fp-pick" style={{ flex: 1, border: ni.unit === u ? "2px solid #2E6B3E" : "1px solid #C9C0AC", background: ni.unit === u ? "#E3EFE5" : "#FFFFFF" }} onClick={() => this.setState({ ni: { ...ni, unit: u } })}>{u}</button>)}</div>
            <label className="fp-lbl">Kg per {ni.unit.replace(/s$/, "")}<input className="fp-in" inputMode="decimal" value={ni.kg} onChange={(e) => this.setState({ ni: { ...ni, kg: e.target.value } })} /></label>
            <div className="fp-row"><button className="fp-b" style={{ flex: 1 }} onClick={() => this.setState({ ni: null })}>Cancel</button><button className="fp-go" style={{ flex: 2 }} onClick={() => {
              const item = { n: (ni.n || "New item").trim().slice(0, 40), c: ni.c, kg: Math.max(0, parseFloat(ni.kg) || 0), unit: ni.unit };
              this.snapHist();
              if (ni.edit != null) this.setState((st) => ({ studio: { ...st.studio, items: st.studio.items.map((x, i) => (i === ni.edit ? item : x)) }, ni: null }));
              else { const idx = IT.length; this.setState((st) => ({ studio: { ...st.studio, items: st.studio.items.concat([item]) }, ni: null })); this.upd(so.id, { item: idx, kgPer: String(item.kg) } as Partial<Obj>); this.note(`New item: ${item.n}`); }
              this.queueSave();
            }}>{ni.edit != null ? "Save item" : "Create & use"}</button></div>
          </div>
        )}
        <div className="fp-row">
          <button className="fp-pick" style={{ flex: 1, border: so.orient === "h" ? "2px solid #2E6B3E" : "1px solid #C9C0AC", background: on(so.orient === "h") }} onClick={() => set({ orient: "h" })}>↔ Rows across</button>
          <button className="fp-pick" style={{ flex: 1, border: so.orient === "v" ? "2px solid #2E6B3E" : "1px solid #C9C0AC", background: on(so.orient === "v") }} onClick={() => set({ orient: "v" })}>↕ Rows down</button>
        </div>
        <div className="fp-muted">{so.rows.map((r, i) => `Row ${i + 1}: ${r.l}×${r.h}${r.d > 1 ? `×${r.d}` : ""}`).join(" · ")} — tap a bag line on the floor to edit that row.</div>
        <button className="fp-dash" onClick={() => this.setRows(so, (rows) => addRowAfter(rows, rows.length - 1), { lot: so.id, row: so.rows.length, line: 0 })}>+ Add row</button>
        <label className="fp-lbl">Linked Seed godown stack
          <select className="fp-in" value={so.stack || ""} onChange={(e) => { set({ stack: e.target.value || null }); if (e.target.value) void this.pullLive(); }}>
            <option value="">Not linked — bags typed here</option>
            {s.stacks.map((x) => <option key={x.stack} value={x.stack}>{x.stack} · {x.seed} · {x.bagsLeft} bags left</option>)}
            {so.stack && !s.stacks.some((x) => x.stack.toLowerCase() === so.stack!.toLowerCase()) && <option value={so.stack}>{so.stack} (no bags left)</option>}
          </select>
        </label>
        <div className="fp-inner" style={{ background: "#FFF6EA", flexDirection: "row", alignItems: "center" }}>
          <div style={{ flex: 1, fontSize: 12 }} className="fp-muted">{it.unit} now / full<br /><b style={{ fontSize: 20, color: "#1E241F" }}>{so.now}</b> / {cap} · ≈ {kg} kg{so.stack && so.now > cap ? <><br /><b style={{ color: "#B42318" }}>More bags than this stack plan holds — add rows</b></> : null}</div>
          {so.stack ? <span className="fp-muted" style={{ maxWidth: 140 }}>Comes from the app. Record IN / OUT in the Seed godown.</span> : (
            <>
              <button className="fp-st" onClick={() => set({ now: Math.max(0, so.now - 1) })} aria-label="Take one out">−1</button>
              <button className="fp-st" onClick={() => set({ now: Math.min(cap, so.now + 1) })} aria-label="Put one in">+1</button>
              <button className="fp-go" style={{ padding: "0 10px" }} onClick={() => set({ now: cap })}>Full</button>
            </>
          )}
        </div>
        {!so.stack && (
          <div className="fp-inner" style={{ background: "#E9F2EB" }}>
            <b style={{ fontSize: 13 }}>Move {it.unit} on the plan (animated)</b>
            <div className="fp-wrap">{tg.map((o) => <button key={o.id} className="fp-pill" onClick={() => this.setState({ mv: { ...s.mv, to: o.id } })} style={{ border: s.mv.to === o.id ? "2px solid #B4610F" : "1px solid #C9C0AC", background: s.mv.to === o.id ? "#FFF6EA" : "#FFFFFF" }}>{o.name || SUBS[(o as FixObj).sub]?.n}</button>)}</div>
            <div className="fp-row"><button className="fp-st" onClick={() => this.setState({ mv: { ...s.mv, n: Math.max(1, s.mv.n - 1) } })} aria-label="Fewer">−</button><b style={{ width: 30, textAlign: "center" }}>{s.mv.n}</b><button className="fp-st" onClick={() => this.setState({ mv: { ...s.mv, n: s.mv.n + 1 } })} aria-label="More">+</button><button className="fp-go orange" style={{ marginLeft: "auto" }} onClick={() => this.moveBags(so)}>Move {s.mv.n} → {tsel ? tsel.name || "there" : "pick where"}</button></div>
          </div>
        )}
        <div className="fp-g2">
          <label className="fp-lbl">Kg each<input className="fp-in" inputMode="decimal" value={so.kgPer} onChange={(e) => set({ kgPer: e.target.value })} /></label>
          <label className="fp-lbl">Came in<input className="fp-in" value={so.came} onChange={(e) => set({ came: e.target.value })} /></label>
        </div>
        <label className="fp-lbl">Note<input className="fp-in" value={so.note} onChange={(e) => set({ note: e.target.value })} /></label>
      </div>
    );
  }

  objPanel(so: ZoneObj | FixObj) {
    const s = this.state, owner = this.props.isOwner;
    const SB = so.kind === "fix" ? SUBS[so.sub] : null;
    const set = (patch: Partial<Obj> | ((o: Obj) => Partial<Obj>)) => this.upd(so.id, patch);
    const f = so.kind === "fix" ? so : null;
    const step = f && (f.cap || 0) >= 1000 ? 100 : f && (f.cap || 0) >= 150 ? 10 : 1;
    if (!owner) return (
      <div className="fp-card" style={{ border: "2px solid #3B4038" }}>
        <div className="fp-row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 16 }}>{so.name || SB?.n}</b><button className="fp-b xs" onClick={() => this.setState({ sel: null })}>Done</button></div>
        {f && SB?.tank && <div><b>{Math.round(f.level || 0)}</b> / {f.cap} kg {f.tank ? "· from the app" : "· typed on the plan"}</div>}
      </div>
    );
    return (
      <div className="fp-card" style={{ border: "2px solid #3B4038" }}>
        <div className="fp-row" style={{ justifyContent: "space-between" }}><span className="fp-cap">{so.kind === "zone" ? "ZONE" : SB!.n.toUpperCase()}</span><button className="fp-b xs" onClick={() => this.setState({ sel: null })}>Done</button></div>
        <label className="fp-lbl">Name<input className="fp-in" value={so.name} onChange={(e) => set({ name: e.target.value })} style={{ fontWeight: 700 }} /></label>
        <div className="fp-g2 sm">
          <div>Width {so.w}<div className="fp-step"><button className="fp-st" onClick={() => set((o) => ({ w: Math.max(10, (o as FixObj).w - 10) }))} aria-label="Narrower">−</button><button className="fp-st" onClick={() => set((o) => ({ w: (o as FixObj).w + 10 }))} aria-label="Wider">+</button></div></div>
          <div>Depth {so.h}<div className="fp-step"><button className="fp-st" onClick={() => set((o) => ({ h: Math.max(10, (o as FixObj).h - 10) }))} aria-label="Shorter">−</button><button className="fp-st" onClick={() => set((o) => ({ h: (o as FixObj).h + 10 }))} aria-label="Longer">+</button></div></div>
        </div>
        <div className="fp-muted">Or drag the green corner on the floor.</div>
        {f && SB?.tank && (
          <div className="fp-inner" style={{ background: "#FFF6EA" }}>
            <label className="fp-lbl">Linked stock figure
              <select className="fp-in" value={f.tank || ""} onChange={(e) => { set({ tank: e.target.value || null } as Partial<Obj>); if (e.target.value) void this.pullLive(); }}>
                <option value="">Not linked — level typed here</option>
                {s.tanks.map((t) => <option key={t.key} value={t.key}>{t.label}{t.stockKg != null ? ` · ${Math.round(t.stockKg)} kg` : " · not counted"}</option>)}
              </select>
            </label>
            <div className="fp-row"><div style={{ flex: 1 }} className="fp-muted">Oil in it<br /><b style={{ fontSize: 20, color: "#1E241F" }}>{Math.round(f.level || 0)}</b> / {f.cap} kg</div>
              {!f.tank && <><button className="fp-st" style={{ width: 52 }} onClick={() => set((o) => ({ level: Math.max(0, ((o as FixObj).level || 0) - step) }))}>−{step}</button><button className="fp-st" style={{ width: 52 }} onClick={() => set((o) => ({ level: Math.min((o as FixObj).cap || 0, ((o as FixObj).level || 0) + step) }))}>+{step}</button></>}
            </div>
            <label className="fp-lbl">Full capacity (kg)<input className="fp-in" inputMode="numeric" value={f.cap} onChange={(e) => set({ cap: Math.max(1, parseInt(e.target.value, 10) || 1) } as Partial<Obj>)} /></label>
            <div className="fp-wrap">{OILS.map((oi, i) => <button key={oi[0]} className="fp-pill" onClick={() => set({ oil: i } as Partial<Obj>)} style={{ border: f.oil === i ? "2px solid #2E6B3E" : "1px solid #C9C0AC" }}><span style={{ background: oi[1], borderRadius: "50%" }} />{oi[0]}</button>)}</div>
          </div>
        )}
        {f && SB?.mach && <button className="fp-go" style={{ background: f.run ? "#B42318" : "#2E6B3E" }} onClick={() => { set((o) => ({ run: !(o as FixObj).run })); this.note(`${f.run ? "Stopped" : "Started"} ${f.name} (on the plan)`); }}>{f.run ? "Stop machine" : "Start machine"}</button>}
        {f && SB?.car && <button className="fp-go" style={{ background: f.run ? "#B42318" : "#2D5A8C" }} onClick={() => set((o) => ({ run: !(o as FixObj).run }))}>{f.run ? "Park it" : "Drive (animate)"}</button>}
        {(so.kind === "zone" || SB?.look !== undefined) && (
          <div className="fp-lbl">Look<div className="fp-wrap">
            {so.kind === "zone"
              ? ZC.map((z, i) => <button key={i} aria-label={`Colour ${i + 1}`} className="fp-sw big" onClick={() => set({ zc: i } as Partial<Obj>)} style={{ background: z[1], border: so.zc === i ? "3px solid #1E241F" : "1px solid #C9C0AC" }} />)
              : LOOK.map((lk, i) => <button key={lk[0]} aria-label={lk[0]} className="fp-sw big" onClick={() => set({ look: i } as Partial<Obj>)} style={{ background: lk[1], border: (f?.look || 0) === i ? "3px solid #1E241F" : "1px solid #C9C0AC" }} />)}
          </div></div>
        )}
        <div className="fp-g3">
          <button className="fp-b" onClick={() => set((o) => ({ w: (o as FixObj).h, h: (o as FixObj).w }))}>Rotate 90°</button>
          <button className="fp-b" onClick={() => this.setP((pl) => ({ objs: pl.objs.filter((o) => o.id !== so.id).concat([so]) }))}>To front</button>
          <button className="fp-b" onClick={() => this.setP((pl) => ({ objs: [so as Obj].concat(pl.objs.filter((o) => o.id !== so.id)) }))}>To back</button>
        </div>
      </div>
    );
  }
}

const on = (b: boolean) => (b ? "#E3EFE5" : "#FFFFFF");

const CSS = `
.fp { background:#F5F1E8; color:#1E241F; min-height:100vh; padding:14px 14px 90px; font-family: Inter, system-ui, sans-serif; box-sizing:border-box; }
.fp *, .fp *::before, .fp *::after { box-sizing:border-box; }
.fp button { font-family:inherit; cursor:pointer; }
.fp-wait { display:flex; align-items:center; justify-content:center; padding:40px; color:#545850; }
.fp-top { display:flex; flex-wrap:wrap; align-items:center; gap:10px 16px; margin-bottom:10px; }
.fp-top h1 { margin:0; font-size:26px; }
.fp-kn { font-size:18px; color:#545850; }
.fp-tabs { display:flex; flex-wrap:wrap; gap:6px; flex:1; }
.fp-tab { height:38px; padding:0 14px; border-radius:999px; font-size:14px; font-weight:700; }
.fp-tab.dash, .fp-b.dash, .fp-pill.dash { border:2px dashed #2E6B3E !important; color:#1F4A2A; background:#FFFFFF; }
.fp-tools, .fp-floors { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:10px; }
.fp-floors { margin:8px 0 0; }
.fp-b { height:38px; padding:0 12px; border-radius:10px; border:1px solid #C9C0AC; background:#FFFFFF; font-size:13px; font-weight:600; color:#1E241F; display:inline-flex; align-items:center; text-decoration:none; }
.fp-b.xs { height:30px; padding:0 8px; font-size:12px; justify-content:center; }
.fp-b.red { color:#B42318; border-color:#F0B4AC; background:#FFF4F2; }
.fp-in { height:40px; border-radius:10px; border:1px solid #C9C0AC; padding:0 10px; font-size:15px; color:#1E241F; background:#FFFFFF; width:100%; font-family:inherit; }
.fp-muted { font-size:12px; color:#545850; }
.fp-cap { font-size:11px; font-weight:700; letter-spacing:1px; color:#545850; }
.fp-main { display:flex; flex-wrap:wrap; gap:14px; align-items:flex-start; }
.fp-lib { width:200px; display:flex; flex-direction:column; gap:8px; max-height:80vh; overflow-y:auto; }
.fp-libg { display:flex; flex-direction:column; gap:4px; }
.fp-libi { height:34px; display:flex; align-items:center; gap:8px; padding:0 10px; border-radius:10px; border:1px solid #D9D1BF; background:#FFFFFF; font-size:13px; font-weight:600; color:#1E241F; text-align:left; }
.fp-libi span { width:14px; height:14px; border-radius:4px; border:1px solid rgba(0,0,0,.15); flex:none; }
.fp-center { flex:999 1 560px; min-width:0; }
.fp-box { position:relative; width:100%; border-radius:12px; background:#C9D3B5; overflow:hidden; touch-action:none; }
.fp-site { position:absolute; transform-origin:0 0; background-color:#CBD4B8; background-image:radial-gradient(#B8C3A1 1.2px, transparent 1.2px); background-size:14px 14px; }
.fp-room { position:absolute; outline:10px solid #6F6A5E; background-color:#E6E0D2; background-image:linear-gradient(#DCD5C4 1px, transparent 1px), linear-gradient(90deg, #DCD5C4 1px, transparent 1px); background-size:20px 20px; }
.fp-zone { display:flex; align-items:flex-start; padding:6px 8px; border-radius:10px; font-size:12px; font-weight:700; letter-spacing:1px; touch-action:none; user-select:none; text-align:left; }
.fp-fix { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; padding:4px; overflow:hidden; font-size:12px; font-weight:700; line-height:14px; text-align:center; touch-action:none; user-select:none; }
.fp-chip { position:relative; border-radius:6px; padding:0 4px; }
.fp-sub { font-size:11px; font-weight:600; }
.fp-lvl { position:absolute; left:0; right:0; bottom:0; transition:height 1s ease-in-out; }
.fp-wave { position:absolute; left:0; right:0; top:-5px; height:8px; background-size:30px 8px; animation:fpwave 3s linear infinite; }
.fp-drip { position:absolute; right:10px; bottom:8px; width:6px; height:8px; border-radius:3px 3px 6px 6px; background:#E0B13A; animation:fpdrip 1.2s ease-in infinite; }
.fp-lot { padding:4px 5px 5px; border-radius:10px; display:flex; flex-direction:column; gap:3px; align-items:flex-start; }
.fp-lothead { border:none; background:transparent; padding:0; display:flex; align-items:center; gap:5px; font-size:11px; line-height:16px; white-space:nowrap; color:#1E241F; touch-action:none; user-select:none; }
.fp-grip { color:#8B8574; letter-spacing:-2px; }
.fp-badge { color:#FFFFFF; border-radius:999px; padding:0 7px; font-weight:700; }
.fp-app { font-size:9px; font-weight:700; color:#1F4A2A; background:#E3EFE5; border-radius:4px; padding:0 4px; }
.fp-rowtab { padding:0; border:none; border-radius:3px; background:#D9D1BF; color:#545850; font-size:9px; line-height:9px; touch-action:none; cursor:grab; }
.fp-tile { padding:0; border-radius:4px; font-size:10px; font-weight:700; display:flex; align-items:center; justify-content:center; }
.fp-handle { position:absolute; width:18px; height:18px; border-radius:5px; border:2px solid #FFFFFF; background:#2E6B3E; padding:0; touch-action:none; cursor:nwse-resize; }
.fp-ed { position:absolute; width:270px; transform-origin:0 0; background:#FFFFFF; border:2px solid #1E241F; border-radius:14px; padding:10px; display:flex; flex-direction:column; gap:8px; box-shadow:0 12px 28px rgba(0,0,0,.25); z-index:5; animation:fpdrop .3s ease-out; }
.fp-fs { border:none; margin:0; padding:0; display:flex; flex-direction:column; gap:8px; min-width:0; }
.fp-fly { position:absolute; width:34px; height:26px; border-radius:7px; color:#FFFFFF; font-size:12px; font-weight:700; display:flex; align-items:center; justify-content:center; box-shadow:0 6px 14px rgba(0,0,0,.3); transition:left 1.1s ease-in-out, top 1.1s ease-in-out; z-index:6; }
.fp-side { flex:1 1 340px; max-width:440px; display:flex; flex-direction:column; gap:12px; }
.fp-card { background:#FFFFFF; border:1px solid #D9D1BF; border-radius:16px; padding:14px; display:flex; flex-direction:column; gap:10px; }
.fp-inner { background:#F5F1E8; border-radius:12px; padding:10px; display:flex; flex-direction:column; gap:8px; }
.fp-lbl { display:flex; flex-direction:column; gap:4px; font-size:12px; font-weight:600; color:#545850; }
.fp-row { display:flex; gap:6px; align-items:center; }
.fp-wrap { display:flex; flex-wrap:wrap; gap:5px; }
.fp-g2, .fp-g3, .fp-g4 { display:grid; gap:6px; }
.fp-g2 { grid-template-columns:repeat(2, minmax(0,1fr)); }
.fp-g3 { grid-template-columns:repeat(3, minmax(0,1fr)); }
.fp-g4 { grid-template-columns:repeat(4, minmax(0,1fr)); }
.fp-g3, .fp-g2.sm, .fp-g3.sm { font-size:11px; color:#545850; text-align:center; }
.fp-step { display:flex; align-items:center; justify-content:center; gap:3px; }
.fp-step b { width:20px; font-size:13px; color:#1E241F; }
.fp-sm { width:28px; height:28px; border-radius:7px; border:1px solid #C9C0AC; background:#FFFFFF; font-size:15px; font-weight:700; color:#1E241F; padding:0; }
.fp-st { width:44px; height:44px; border-radius:10px; border:1px solid #C9C0AC; background:#FFFFFF; font-size:16px; font-weight:700; color:#1E241F; padding:0; }
.fp-go { height:44px; border-radius:12px; border:none; background:#2E6B3E; color:#FFFFFF; font-size:14px; font-weight:700; padding:0 14px; }
.fp-go.orange { background:#B4610F; height:40px; font-size:13px; }
.fp-dash { height:32px; border-radius:8px; border:1px dashed #2E6B3E; background:#FFFFFF; font-size:12px; font-weight:700; color:#1F4A2A; }
.fp-pill { height:30px; padding:0 9px; border-radius:999px; background:#FFFFFF; display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:600; color:#1E241F; border:1px solid #C9C0AC; }
.fp-pill span { width:11px; height:11px; border-radius:3px; }
.fp-pick { min-height:40px; border-radius:10px; font-size:13px; font-weight:700; color:#1E241F; display:flex; flex-direction:column; align-items:center; justify-content:center; }
.fp-pick small { font-size:11px; font-weight:500; color:#545850; }
.fp-sw { width:30px; height:30px; border-radius:8px; padding:0; }
.fp-sw.big { width:40px; height:40px; }
.fp-tot { display:flex; align-items:center; gap:8px; font-size:13px; }
.fp-tot > span:first-child { width:12px; height:12px; border-radius:3px; flex:none; }
.fp-tot .fp-muted { width:90px; text-align:right; }
.fp-log { font-size:12px; line-height:17px; padding:6px 8px; border-radius:8px; }
.fp-drop { animation:fpdrop .45s cubic-bezier(.2,1.4,.4,1); }
.fp-flash { animation:fpflash 1.6s ease-out; }
.fp-low { animation:fplow 1.4s ease-in-out infinite; }
.fp-spin { animation:fpspin 1.4s linear infinite; }
.fp-drive { animation:fpdrive 7s ease-in-out infinite alternate; }
.fp-live { animation:fplive 1.4s ease-in-out infinite; }
@keyframes fpdrop { from { transform:scale(.6); opacity:0; } }
@keyframes fpwave { to { background-position:60px 0; } }
@keyframes fpspin { to { transform:rotate(360deg); } }
@keyframes fpdrip { 0% { transform:translateY(0); opacity:1; } 100% { transform:translateY(14px); opacity:0; } }
@keyframes fplow { 0%,100% { box-shadow:0 0 0 0 rgba(180,35,24,.5); } 50% { box-shadow:0 0 0 8px rgba(180,35,24,0); } }
@keyframes fpdrive { to { transform:translateX(220px); } }
@keyframes fpflash { 25% { filter:drop-shadow(0 0 10px rgba(46,138,71,.95)); } }
@keyframes fplive { 50% { opacity:.3; } }
@media (prefers-reduced-motion: reduce) { .fp-drop,.fp-wave,.fp-spin,.fp-drip,.fp-low,.fp-drive,.fp-flash,.fp-live,.fp-ed { animation:none; } .fp-fly,.fp-lvl { transition:none; } }
.fp-cbadge { position:absolute; right:-10px; top:-12px; min-width:30px; height:26px; padding:0 7px; border-radius:999px; border:2px solid #FFFFFF; color:#FFFFFF; font-size:13px; font-weight:800; box-shadow:0 3px 8px rgba(0,0,0,.25); z-index:4; animation:fpdrop .35s ease-out; }
.fp-cbadge.on { outline:3px solid #B4610F; }
.fp-pillst { font-size:12px; font-weight:700; color:#8A4A0B; background:#FBE3C2; border-radius:999px; padding:3px 10px; }
.fp-prog { height:8px; background:#EEE8DA; border-radius:4px; overflow:hidden; }
.fp-prog span { display:block; height:100%; background:#2E8A47; transition:width .6s ease; }
.fp-cbox { background:#FFFFFF; border:2px solid #D9D1BF; border-radius:12px; padding:8px; display:flex; flex-direction:column; align-items:center; gap:2px; font-size:12px; color:#545850; }
.fp-cbox b { font-size:26px; color:#1E241F; }
.fp-cin { width:100%; text-align:center; font-size:26px; font-weight:700; border:none; background:transparent; color:#1E241F; font-family:inherit; }
.fp-clist { display:flex; flex-direction:column; gap:4px; max-height:300px; overflow-y:auto; }
.fp-cl { display:flex; align-items:center; gap:8px; min-height:40px; padding:6px 10px; border-radius:10px; border:1px solid #D9D1BF; font-size:13px; color:#1E241F; }
.fp-cl small { color:#545850; }
.fp-report { margin-top:14px; }
.fp-scroll { overflow-x:auto; }
.fp-t { width:100%; min-width:640px; border-collapse:separate; border-spacing:0; font-size:13px; }
.fp-t th, .fp-t td { padding:7px 9px; border-bottom:1px solid #EEE8DA; text-align:left; vertical-align:top; }
.fp-t thead th { background:#F0EADC; font-size:12px; }
.fp-go:disabled, .fp-b:disabled { opacity:.5; }
@media (prefers-reduced-motion: reduce) { .fp-cbadge { animation:none; } .fp-prog span { transition:none; } }
@media (max-width: 760px) { .fp-lib { width:100%; flex-direction:row; overflow-x:auto; max-height:none; } .fp-libg { min-width:170px; } .fp-side { max-width:none; } }
`;
