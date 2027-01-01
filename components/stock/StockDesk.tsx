"use client";

// Stock tally desk (/stock) — the daily physical stock count in its own
// window. Maths is NOT re-implemented: it calls computeProductTally() from
// lib/calculations.ts (the same function the Daily Closing desk and the Quick
// Register use) and flags gaps with the same 0.5 kg rule. Saves through
// /api/register/stock, which stores on the day's DailyClosing row, so the
// Daily Closing desk and Reports see exactly the same record.
import PrintButton from "@/components/print/PrintButton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { STOCK_PRODUCTS, computeProductTally, type StockProductComputed } from "@/lib/calculations";
import { businessDate } from "@/lib/register";
import { STOCK_KN, csvToTable, isFlagged, parseTallyRows, stockComparisonTotals, stockKg, tallyGap } from "@/lib/stockTally";
import { reportHead } from "@/lib/reportFile";
import { download, excelBlob, type ExportTable } from "@/lib/exporters";
import AiTerminal from "@/components/AiTerminal";
import TankView from "./TankView";

type Session = "AFTERNOON" | "NIGHT";
interface SavedSession {
  id: string;
  createdAt: string;
  stock: Record<string, StockProductComputed & { today?: number | null }>;
}
interface StockApi {
  date: string;
  opening: Record<string, number | null>;
  sessions: Record<Session, SavedSession | null>;
}
type StockValues = { today: string; reportSale: string; stockAdded: string; stockOtherOut: string };
type Vals = Record<string, StockValues>;
const emptyValues: StockValues = { today: "", reportSale: "", stockAdded: "", stockOtherOut: "" };
const entryText = (weight: number | null | undefined) => weight == null ? "" : String(weight);

const SESSION_LABEL: Record<Session, string> = { AFTERNOON: "Tally 1 · midday", NIGHT: "Tally 2 · closing" };
const dayMinus = (n: number) => businessDate(Date.now() - n * 86400000);
const num = stockKg;
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "—" : String(Math.round(v * 1000) / 1000));
const hm = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default function StockDesk({ initialDate, initialSession, entryOnly = false, onSaved }: { initialDate?: string; initialSession?: Session; entryOnly?: boolean; onSaved?: () => void }) {
  const [date, setDate] = useState(() => (initialDate && initialDate <= businessDate(Date.now()) ? initialDate : businessDate(Date.now())));
  const hour = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const [session, setSession] = useState<Session>(initialSession || (hour >= 16 ? "NIGHT" : "AFTERNOON"));
  const today = businessDate(Date.now());
  const backDated = date < today;
  const [view, setView] = useState<"sheet" | "cards" | "guided">("sheet");
  const [movements, setMovements] = useState(false);
  const [loaded, setApi] = useState<StockApi | null>(null);
  const api = loaded?.date === date ? loaded : null;
  const loadSeq = useRef(0);
  const [vals, setVals] = useState<Vals>({});
  const [yOver, setYOver] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const request = ++loadSeq.current;
    try {
      const r = await fetch(`/api/register/stock?date=${date}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      if (request !== loadSeq.current) return;
      setApi(j.data);
      setErr(null);
    } catch (e) {
      if (request === loadSeq.current) setErr(e instanceof Error ? e.message : "Could not load stock");
    }
  }, [date]);
  useEffect(() => {
    load();
  }, [load]);

  // Pre-fill the form with what is already saved for the chosen session.
  useEffect(() => {
    const saved = api?.sessions[session]?.stock;
    setVals(
      saved
        ? Object.fromEntries(
            Object.entries(saved).map(([k, v]) => [k, { today: entryText(v.today), reportSale: entryText(v.reportSale), stockAdded: entryText(v.stockAdded), stockOtherOut: entryText(v.stockOtherOut) }])
          )
        : {}
    );
    setYOver(Object.fromEntries(Object.entries(saved ?? {}).filter(([, v]) => v.yesterdaySource === "override").map(([key, v]) => [key, entryText(v.yesterday)])));
    setStep(0);
  }, [api, session]);

  const rows = useMemo(() => {
    const y = api?.opening || {};
    return STOCK_PRODUCTS.map((p) => {
      const v = vals[p.key] || emptyValues;
      const ov = num(yOver[p.key]);
      const yesterday = ov !== null ? ov : y[p.key] ?? null;
      const c = computeProductTally(p, num(v.today), num(v.reportSale), yesterday, ov !== null ? "override" : yesterday === null ? "none" : "auto", {
        stockAdded: num(v.stockAdded), stockOtherOut: num(v.stockOtherOut),
      });
      return { p, v, c, flagged: isFlagged(c), kn: STOCK_KN[p.key] || "" };
    });
  }, [api, vals, yOver]);

  const counted = rows.filter((r) => r.c.today !== null).length;
  const flagged = rows.filter((r) => r.flagged).length;
  const totalNow = r2(rows.reduce((a, r) => a + (r.c.today ?? 0), 0));
  const totals = stockComparisonTotals(rows.map(({ c }) => c));

  const setVal = (key: string, field: keyof StockValues, value: string) =>
    setVals((cur) => ({ ...cur, [key]: { ...(cur[key] || emptyValues), [field]: value } }));
  const setOpening = (key: string, value: string) => setYOver((cur) => ({ ...cur, [key]: value }));

  async function save() {
    if (!api || busy) return;
    if ([...Object.values(yOver), ...Object.values(vals).flatMap((row) => Object.values(row))].some((value) => value.trim() && num(value) === null)) return setErr("Enter valid non-negative weights.");
    if (!counted) return setErr("Enter at least one product's count.");
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const stock = Object.fromEntries(
        rows
          .filter((r) => r.c.today !== null)
          .map((r) => [r.p.key, { today: num(r.v.today), reportSale: num(r.v.reportSale), yesterdayOverride: num(yOver[r.p.key]), stockAdded: num(r.v.stockAdded), stockOtherOut: num(r.v.stockOtherOut) }])
      );
      const res = await fetch("/api/register/stock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, session, stock, basis: "previous-close" }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      setMsg(`Saved ✓ ${SESSION_LABEL[session]}${j.data.flagged ? ` — ⚠️ ${j.data.flagged} gap${j.data.flagged === 1 ? "" : "s"} to check` : " — no gaps"}`);
      onSaved?.();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    }
    setBusy(false);
  }

  async function importFile(f: File) {
    try {
      let table: unknown[][];
      if (/\.(csv|txt)$/i.test(f.name)) table = csvToTable(await f.text());
      else {
        const { readSheet } = await import("read-excel-file/universal");
        table = (await readSheet(f)) as unknown[][];
      }
      const r = parseTallyRows(table);
      if (!r.matched) throw new Error("No matching products found in that file.");
      setVals((cur) => {
        const next = { ...cur };
        for (const [k, v] of Object.entries(r.input)) next[k] = { ...(cur[k] || emptyValues), today: entryText(v.today), reportSale: entryText(v.reportSale) };
        return next;
      });
      setMsg(`Imported ${r.matched} product${r.matched === 1 ? "" : "s"}${r.skipped.length ? ` · skipped: ${r.skipped.join(", ")}` : ""} — check, then Save.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not read the file");
    }
    if (fileRef.current) fileRef.current.value = "";
  }
  function template() {
    const csv = ["Product,Today (counted),Report sale", ...STOCK_PRODUCTS.map((p) => `${p.label},,`)].join("\n");
    download("stock-tally-sheet.csv", new Blob(["﻿" + csv], { type: "text/csv" }));
  }

  // ---- today's present stock (what is SAVED for the day) -----------------
  const t1 = api?.sessions.AFTERNOON?.stock;
  const t2 = api?.sessions.NIGHT?.stock;
  const openingTotal = r2(STOCK_PRODUCTS.reduce((a, p) => a + (t2?.[p.key]?.today ?? 0), 0));
  const present = STOCK_PRODUCTS.map((p) => {
    const a = t1?.[p.key];
    const b = t2?.[p.key];
    const latest = b?.today != null ? b : a?.today != null ? a : null;
    return { p, kn: STOCK_KN[p.key] || "", yesterday: (latest?.yesterday ?? api?.opening[p.key]) ?? null, t1: a?.today ?? null, t2: b?.today ?? null, now: latest?.today ?? null, sale: latest?.sale ?? null, report: latest?.reportSale ?? null, gap: latest ? tallyGap(latest) : null, flag: latest ? isFlagged(latest) : false, diff: latest?.diff ?? null };
  });
  const presentTotal = r2(present.reduce((a, r) => a + (r.now ?? 0), 0));
  const presentCounted = present.filter((r) => r.now !== null).length;

  async function exportPresent() {
    const t: ExportTable = {
      title: `Stock ${date}`,
      cols: [
        { key: "p", label: "Product" },
        { key: "y", label: "Yesterday closing (kg)", num: true, sum: true },
        { key: "t1", label: "Tally 1 midday (kg)", num: true },
        { key: "t2", label: "Tally 2 closing (kg)", num: true },
        { key: "now", label: "Present stock (kg)", num: true, sum: true },
        { key: "sale", label: "System sale (kg)", num: true, sum: true },
        { key: "report", label: "Scale report sale (kg)", num: true, sum: true },
        { key: "gap", label: "Gap (kg)", num: true },
      ],
      rows: present.map((r) => ({ p: r.p.label, y: r.yesterday, t1: r.t1, t2: r.t2, now: r.now, sale: r.sale, report: r.report, gap: r.gap ?? r.diff })),
    };
    download(`stock-tally_${date}.xlsx`, await excelBlob([t], await reportHead("Stock tally", date.split("-").reverse().join("-"))));
  }

  const savedA = api?.sessions.AFTERNOON;
  const savedN = api?.sessions.NIGHT;

  // ---- one product's entry card -----------------------------------------
  const card = (r: (typeof rows)[number], big = false) => {
    const { p, v, c, flagged: f, kn } = r;
    const state = c.today === null ? "todo" : f ? "bad" : "ok";
    const gap = c.gap ?? c.diff ?? null;
    return (
      <div key={p.key} className={`stk-card ${state}`}>
        <div className="stk-head">
          <div className="stk-name">
            {p.label}
            {kn && <small>{kn}</small>}
          </div>
          <span className={`stk-chip ${state === "todo" ? "" : state}`}>{c.today === null ? "not counted" : c.sale != null && c.sale < 0 ? "⚠ Check movements" : f ? `⚠ gap ${fmt(gap)} kg` : p.hasReportSale && c.gap == null ? "Pending comparison" : "✓ ok"}</span>
        </div>
        <div>
          <label className="stk-lab" htmlFor={`c-${p.key}`}>
            Counted now — present stock (kg)
          </label>
          <input
            id={`c-${p.key}`}
            className="stk-big"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.1"
            value={v.today}
            autoFocus={big}
            onChange={(e) => setVal(p.key, "today", e.target.value)}
            onKeyDown={(e) => big && e.key === "Enter" && setStep((s) => Math.min(rows.length - 1, s + 1))}
          />
        </div>
        <div className="stk-two">
          <div>
            <label className="stk-lab">Yesterday closing (kg)</label>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.1"
              placeholder={fmt(api?.opening[p.key])}
              disabled={busy || !api}
              value={yOver[p.key] ?? ""}
              onChange={(e) => setOpening(p.key, e.target.value)}
              title="Leave empty to use yesterday’s saved closing count."
            />
          </div>
          {p.hasReportSale ? (
            <div>
              <label className="stk-lab">Scale report sale (kg)</label>
              <input type="number" inputMode="decimal" min={0} step="0.1" value={v.reportSale} onChange={(e) => setVal(p.key, "reportSale", e.target.value)} />
            </div>
          ) : (
            <div>
              <label className="stk-lab">Scale report</label>
              <div className="hub-m" style={{ padding: "8px 0" }}>not used for this product</div>
            </div>
          )}
        </div>
        <div className="stk-facts">
          <div>
            Yesterday<b>{fmt(c.yesterday)}</b>
          </div>
          <div>
            {p.hasReportSale ? "System sale" : "Change"}
            <b>{fmt(p.hasReportSale ? c.sale : c.diff)}</b>
          </div>
          <div>
            {p.hasReportSale ? "Gap" : "—"}
            <b className={f ? "r" : c.today !== null && p.hasReportSale ? "g" : ""}>{p.hasReportSale ? fmt(c.gap) : "—"}</b>
          </div>
        </div>
        <div className="stk-row">
          {c.yesterday !== null && (
            <button className="hub-btn sm" type="button" onClick={() => setVal(p.key, "today", String(c.yesterday))}>
              = same as yesterday
            </button>
          )}
          {v.today !== "" && (
            <button className="hub-btn sm" type="button" onClick={() => setVals((cur) => ({ ...cur, [p.key]: { ...v, today: "", reportSale: "" } }))}>
              ✕ clear
            </button>
          )}
        </div>
      </div>
    );
  };

  const cur = rows[step];
  const entryPanel = (
      <section className="hub-card" style={{ marginTop: 12 }}>
        <div className="hub-card-head">
          <h3>✍️ {entryOnly ? `Manual stock entry · ${date}` : backDated ? `Manual entry for ${date}` : "Manual entry"} · {session === "NIGHT" ? "full closing stock" : "midday check"}</h3>
          <div className="hr stk-row">
            {!entryOnly && <div className="stk-seg">
              <button className={view === "sheet" ? "on" : ""} onClick={() => setView("sheet")}>☷ Sheet</button>
              <button className={view === "cards" ? "on" : ""} onClick={() => setView("cards")}>▦ Cards</button>
              <button className={view === "guided" ? "on" : ""} onClick={() => setView("guided")}>➡ Guided</button>
            </div>}
            {view === "sheet" && <button type="button" className="hub-btn sm" aria-pressed={movements} onClick={() => setMovements((open) => !open)}>{movements ? "− Hide stock movements" : "＋ Stock movements"}</button>}
            <label className="hub-btn sm" style={{ cursor: "pointer" }}>
              📤 Import Excel/CSV
              <input ref={fileRef} type="file" accept=".csv,.txt,.xlsx" style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
            </label>
            <button className="hub-btn sm" onClick={template}>
              📄 Template
            </button>
          </div>
        </div>

        {entryOnly && err && <div className="hub-banner" role="alert">{err}</div>}
        {entryOnly && msg && <div className="hub-banner" role="status">{msg}</div>}
        {entryOnly && !api && !err && <p className="hub-m" role="status">Loading saved stock…</p>}

        {view === "sheet" ? (
          <>
            <p className="hub-m stk-sheet-help">Enter kg for the same period. Opening uses yesterday’s saved closing count when available. Type an opening weight to override it.</p>
            <table className="stk-sheet" aria-label="Manual stock tally">
              <thead><tr>
                <th scope="col">Product</th>
                <th scope="col">Yesterday closing</th>
                <th scope="col">Today’s stock</th>
                {movements && <><th scope="col">Stock added</th><th scope="col">Other stock out</th></>}
                <th scope="col">Sales report</th>
                <th scope="col">Sales from stock</th>
                <th scope="col">Difference</th>
              </tr></thead>
              <tbody>{rows.map(({ p, v, c, flagged: flag, kn }) => {
                const inputs: { key: string; label: string; value?: string; placeholder?: string; change?: (value: string) => void }[] = [
                  { key: "opening", label: "Yesterday closing", value: yOver[p.key] ?? "", placeholder: api?.opening[p.key] == null ? "Enter stock" : "Override if needed", change: (value: string) => setOpening(p.key, value) },
                  { key: "today", label: "Today’s stock", value: v.today, change: (value: string) => setVal(p.key, "today", value) },
                  ...(movements && p.hasReportSale ? [
                    { key: "added", label: "Stock added", value: v.stockAdded, change: (value: string) => setVal(p.key, "stockAdded", value) },
                    { key: "other-out", label: "Other stock out", value: v.stockOtherOut, change: (value: string) => setVal(p.key, "stockOtherOut", value) },
                  ] : movements ? [{ key: "added", label: "Stock added" }, { key: "other-out", label: "Other stock out" }] : []),
                  { key: "report", label: "Sales report", value: p.hasReportSale ? v.reportSale : undefined, change: (value: string) => setVal(p.key, "reportSale", value) },
                ];
                const gap = tallyGap(c);
                const comparison = c.sale != null && c.sale < 0 ? "⚠ Check stock movements"
                  : gap === null ? "—"
                  : !p.hasReportSale ? `${fmt(gap)} kg change`
                  : gap === 0 ? "✓ Matched"
                  : `${gap > 0 ? "+" : ""}${fmt(gap)} kg`;
                return <tr key={p.key}>
                  <th scope="row" className="stk-name">{p.label}{kn && <small>{kn}</small>}</th>
                  {inputs.map(({ key, label, value, placeholder, change }) => <td key={key} className={key === "added" || key === "other-out" ? "stk-sheet-move" : ""}>
                    <span className="stk-sheet-label" aria-hidden="true">{label}</span>
                    {key === "opening" && <small id={`stock-saved-opening-${p.key}`} className="stk-saved-opening">{!api ? "—" : api.opening[p.key] == null ? "No saved closing" : `Saved closing ${fmt(api.opening[p.key])} kg`}</small>}
                    {value === undefined ? "—" : <input aria-describedby={key === "opening" ? `stock-saved-opening-${p.key}` : undefined} id={key === "today" ? `c-${p.key}` : undefined} aria-label={`${p.label} · ${label} (kg)`} type="number" inputMode="decimal" min={0} step="0.001" value={value} placeholder={placeholder || "—"} disabled={busy || !api} onChange={(e) => change?.(e.target.value)} />}
                  </td>)}
                  <td className="stk-sheet-result"><span className="stk-sheet-label" aria-hidden="true">Sales from stock</span>{c.sale == null ? "—" : `${fmt(c.sale)} kg`}</td>
                  <td className="stk-sheet-result"><span className="stk-sheet-label" aria-hidden="true">Difference</span><span className={`stk-chip${flag ? " bad" : gap === 0 && p.hasReportSale ? " ok" : ""}`}>{comparison}</span></td>
                </tr>;
              })}</tbody>
            </table>
            <p className="hub-m stk-sheet-help">Sales from stock = opening + stock added − other stock out − today’s stock. Difference = sales from stock − sales report.</p>
          </>
        ) : view === "cards" ? (
          <div className="stk-grid">{rows.map((r) => card(r))}</div>
        ) : (
          <div className="stk-guided">
            <div className="hub-m" style={{ textAlign: "center" }}>
              Product {step + 1} of {rows.length} — press Enter for the next one
            </div>
            <div className="stk-dots">
              {rows.map((r, i) => (
                <button key={r.p.key} aria-label={r.p.label} className={`${i === step ? "cur" : ""} ${r.flagged ? "gap" : r.c.today !== null ? "done" : ""}`} onClick={() => setStep(i)} />
              ))}
            </div>
            {cur && card(cur, true)}
            <div className="stk-row" style={{ justifyContent: "space-between", marginTop: 8 }}>
              <button className="hub-btn" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
                ← Back
              </button>
              <button className="hub-btn primary" disabled={step >= rows.length - 1} onClick={() => setStep((s) => Math.min(rows.length - 1, s + 1))}>
                Next →
              </button>
            </div>
          </div>
        )}

        <div className="stk-sticky">
          <button className="hub-btn primary" onClick={save} disabled={busy || !api}>
            {busy ? "Saving…" : `✓ Save stock · ${SESSION_LABEL[session]}`}
          </button>
          <span className="hub-m">
            {counted}/{STOCK_PRODUCTS.length} counted{flagged ? ` · ⚠️ ${flagged} gap${flagged === 1 ? "" : "s"}` : counted ? " · no flagged gaps" : ""} · saving again for the same session replaces it.
          </span>
        </div>
      </section>
  );

  if (entryOnly) return entryPanel;

  return (
    <div className="hub">
      <header className="hub-top">
        <div>
          <h1>📦 Stock tally</h1>
          <div className="hub-m">Daily physical count of oil stock — compared with the system and the scale report.</div>
        </div>
        <nav className="hub-links">
          <PrintButton area=".hub" />
          <a className="hub-btn" href={`/cash?date=${date}&session=${session}`}>💵 Cash tally</a>
          <a className="hub-btn" href="/register">📒 Quick Register</a>
          <a className="hub-btn" href="/reports?tab=stock">📊 Stock reports</a>
          <a className="hub-btn" href="/tallies">🧮 All tallies</a>
          <a className="hub-btn" href="/">🗂️ Full desk</a>
        </nav>
      </header>

      <div className="stk-bar">
        <div className="stk-seg" role="tablist" aria-label="Day">
          <button className={date === today ? "on" : ""} disabled={busy} onClick={() => setDate(today)}>Today</button>
          <button className={date === dayMinus(1) ? "on" : ""} disabled={busy} onClick={() => setDate(dayMinus(1))}>Yesterday</button>
        </div>
        <input type="date" value={date} max={today} disabled={busy} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
        <div className="stk-seg" role="tablist">
          {(Object.keys(SESSION_LABEL) as Session[]).map((s) => (
            <button key={s} className={session === s ? "on" : ""} disabled={busy} onClick={() => setSession(s)}>
              {s === "AFTERNOON" ? "🌤️" : "🌙"} {SESSION_LABEL[s]}
            </button>
          ))}
        </div>
        <span className={`stk-saved ${savedA ? "ok" : ""}`}>T1 {savedA ? `saved ${hm(savedA.createdAt)}` : "not done"}</span>
        <span className={`stk-saved ${savedN ? "ok" : ""}`}>T2 {savedN ? `saved ${hm(savedN.createdAt)}` : "not done"}</span>
      </div>

      {backDated && (
        <div className="hub-banner" style={{ borderColor: "var(--h-acc)" }}>
          🕘 Late entry — you are tallying <b>{date}</b>, not today. It is saved against that day and carries into the next day&apos;s opening stock.
        </div>
      )}
      {err && <div className="hub-banner">{err}</div>}
      {msg && <div className="hub-banner" style={{ borderColor: "var(--h-g)", color: "var(--h-g)" }}>{msg}</div>}

      <AiTerminal
        desk="stock"
        title="AI Terminal — speak the count (ಕನ್ನಡ / हिन्दी / English), photograph the stock sheet, or ask"
        onFill={(f) => {
          for (const p of STOCK_PRODUCTS) {
            const v = f[`stock_${p.key}`];
            if (typeof v === "number" && v >= 0) setVal(p.key, "today", String(v));
          }
        }}
        ask={{
          desk: "stock",
          form: () =>
            `Date ${date}, ${SESSION_LABEL[session]}\n` +
            rows.map((r) => `${r.p.label}: counted ${fmt(r.c.today)} kg, yesterday ${fmt(r.c.yesterday)} kg, gap ${fmt(r.c.gap ?? r.c.diff ?? null)}${r.flagged ? " [FLAGGED]" : ""}`).join("\n"),
        }}
      />

      <div className="hub-kpis">
        <div className="hub-kpi b">
          <div className="l">Counted ({SESSION_LABEL[session]})</div>
          <div className="v">
            {counted}/{STOCK_PRODUCTS.length}
          </div>
        </div>
        <div className={`hub-kpi ${flagged ? "r" : "g"}`}>
          <div className="l">Gaps to check</div>
          <div className="v">{flagged}</div>
          <div className="s">0.5 kg or more</div>
        </div>
        <div className="hub-kpi">
          <div className="l">Total stock counted</div>
          <div className="v">{totalNow} kg</div>
        </div>
        <div className="hub-kpi">
          <div className="l">Sales from stock · sales report</div>
          <div className="v">{totals.compared ? `${fmt(totals.sale)} · ${fmt(totals.report)} kg` : "—"}</div>
          <div className="s">{totals.compared ? `${totals.compared} compared · ${fmt(totals.gap)} kg total difference` : "Enter a count, opening and sales report to compare"}</div>
        </div>
      </div>

      <TankView
        date={date}
        stock={Object.fromEntries(present.map((r) => [r.p.key, { now: r.now, yesterday: r.yesterday, t1: r.t1, t2: r.t2 }]))}
        onCount={(key) => {
          setView("sheet");
          setTimeout(() => {
            const el = document.getElementById(`c-${key}`);
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
            (el as HTMLInputElement | null)?.focus();
          }, 60);
        }}
      />

      {entryPanel}

      <section className="hub-card" style={{ marginTop: 12 }}>
        <div className="hub-card-head">
          <h3>🌅 Opening stock for {date === today ? "tomorrow" : "the next day"}</h3>
          <div className="hr stk-row">
            <span className="hub-m">
              {t2 ? <>from the closing count of {date} · <b>{openingTotal} kg</b></> : <>Not available — tally <b>closing</b> for {date} first.</>}
            </span>
            {!t2 && (
              <button className="hub-btn sm" onClick={() => { setSession("NIGHT"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                🌙 Do closing tally
              </button>
            )}
          </div>
        </div>
      </section>

      <section id="stock-report" className="hub-card" style={{ marginTop: 12 }}>
        <div className="hub-card-head">
          <h3>🧾 Present stock — {date}</h3>
          <div className="hr stk-row">
            <span className="hub-m">
              {presentCounted}/{STOCK_PRODUCTS.length} counted · <b>{presentTotal} kg</b> in shop
            </span>
            <button className="hub-btn sm" onClick={exportPresent} disabled={!presentCounted}>
              ⬇ Excel
            </button>
          </div>
        </div>
        {presentCounted ? (
          <div className="hub-tablewrap">
            <table className="hub-table stk-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Yesterday</th>
                  <th className="num">Tally 1</th>
                  <th className="num">Tally 2</th>
                  <th className="num">Present stock</th>
                  <th className="num">System sale</th>
                  <th className="num">Scale report</th>
                  <th className="num">Gap</th>
                </tr>
              </thead>
              <tbody>
                {present.map((r) => (
                  <tr key={r.p.key} className={r.flag ? "flag" : ""}>
                    <td>
                      <b>{r.p.label}</b>
                      {r.kn && <div className="hub-m small">{r.kn}</div>}
                    </td>
                    <td className="num">{fmt(r.yesterday)}</td>
                    <td className="num">{fmt(r.t1)}</td>
                    <td className="num">{fmt(r.t2)}</td>
                    <td className="num">
                      <b>{fmt(r.now)}</b>
                    </td>
                    <td className="num">{fmt(r.p.hasReportSale ? r.sale : r.diff)}</td>
                    <td className="num">{r.p.hasReportSale ? fmt(r.report) : "—"}</td>
                    <td className="num">{r.now === null ? "—" : r.p.hasReportSale ? <b className={r.flag ? "r" : "g"}>{fmt(r.gap)}</b> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="hub-empty">Nothing saved for {date} yet — enter the count above and press Save.</div>
        )}
      </section>
    </div>
  );
}
