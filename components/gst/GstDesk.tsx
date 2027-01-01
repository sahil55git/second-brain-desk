"use client";

// GST Desk (/gst) — owner only. One tax month at a time: checks, documents (counter / desk / day-end
// invoices, credit and debit notes, cancel), GSTR-1 tables, GSTR-3B working, purchase ITC, GSTR-2B match,
// the hand-over workbook for the CA, filing details and the month lock. Rules: lib/gstDesk.ts.
// Informational, not professional tax advice — the CA reviews before filing.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { loadMonth } from "@/lib/gstMonthServer";
import type { GstSettings } from "@/lib/gstServer";
import { download, excelBlob } from "@/lib/exporters";
import { reportHead } from "@/lib/reportFile";
import { gstWorkbook } from "@/lib/gstExport";
import { daySummary, gstr1Json, SERIES_INFO, SERIES_KEYS, STATE_CODES, stateLabel, type DocLine, type Heads, type RateRow } from "@/lib/gstDesk";
import { businessDate } from "@/lib/register";
import "./gst.css";

type Month = Omit<Awaited<ReturnType<typeof loadMonth>>, "openRows">;
type Doc = Month["docs"][number];
type Tab = "home" | "day" | "docs" | "g1" | "g3" | "buy" | "2b" | "hand" | "set" | "help";

const TABS: [Tab, string][] = [
  ["home", "📋 Month"], ["day", "📅 Day summary"], ["docs", "🧾 Documents"], ["g1", "📤 GSTR-1"], ["g3", "🧮 GSTR-3B"], ["buy", "🛒 Purchases / ITC"], ["2b", "🔁 GSTR-2B"], ["hand", "📦 Hand over & file"], ["set", "⚙️ Settings"], ["help", "❓ Method"],
];

const inr = (n: number | null | undefined) => (n == null || n === ("" as unknown) ? "" : "₹" + (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const RATES = [0, 5, 12, 18, 28];

async function call<T>(url: string, init?: RequestInit): Promise<{ data?: T; error?: string; warnings?: string[] }> {
  try {
    const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { error: j.error || `Error ${res.status}` };
    return j;
  } catch {
    return { error: "No connection." };
  }
}

function RateTable({ rows, inter }: { rows: RateRow[]; inter?: boolean }) {
  return (
    <span>
      {rows.map((r) => (
        <span key={r.pct} style={{ display: "block" }}>
          {r.pct}% · {inr(r.taxable)} · {inter ? `IGST ${inr(r.igst)}` : `C ${inr(r.cgst)} S ${inr(r.sgst)}`}
        </span>
      ))}
    </span>
  );
}

const HeadsRow = ({ label, h }: { label: string; h: Heads }) => (
  <tr>
    <td>{label}</td>
    <td className="n">{inr(h.taxable)}</td>
    <td className="n">{inr(h.igst)}</td>
    <td className="n">{inr(h.cgst)}</td>
    <td className="n">{inr(h.sgst)}</td>
    <td className="n">{inr(h.cess)}</td>
  </tr>
);

interface LineDraft { desc: string; item?: string; hsn: string; unit: string; qty: string; rate: string; discPct: string; pct: number }
const blankLine = (): LineDraft => ({ desc: "", hsn: "", unit: "kg", qty: "", rate: "", discPct: "", pct: 5 });
const OIL_PICKS: { desc: string; item: string; hsn: string; unit: string }[] = [
  { desc: "Sunflower oil", item: "sunflower", hsn: "1512", unit: "kg" },
  { desc: "Safflower (karadi) oil", item: "karadi", hsn: "1512", unit: "kg" },
  { desc: "Groundnut oil", item: "groundnut", hsn: "1508", unit: "kg" },
  { desc: "Mustard oil", item: "mustard", hsn: "1514", unit: "kg" },
  { desc: "Ekatva blended oil", item: "ekatva", hsn: "1517", unit: "kg" },
  { desc: "Oil cake (khali)", item: "cake", hsn: "2306", unit: "kg" },
  { desc: "Job-work crushing charges", item: "", hsn: "9988", unit: "kg" },
];

export default function GstDesk() {
  const [period, setPeriod] = useState(() => businessDate(Date.now()).slice(0, 7));
  const [tab, setTab] = useState<Tab>("home");
  const [m, setM] = useState<Month | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dlg, setDlg] = useState<null | { kind: "invoice" } | { kind: "note"; type: "CN" | "DN"; orig?: Doc } | { kind: "dayend"; date: string } | { kind: "cancel"; doc: Doc }>(null);

  const load = useCallback(async () => {
    setBusy(true);
    const r = await call<Month>(`/api/gst/month?period=${period}`);
    setBusy(false);
    if (r.error) setMsg({ ok: false, text: r.error });
    setM(r.data || null);
  }, [period]);
  useEffect(() => {
    void load();
  }, [load]);

  const done = (text: string) => {
    setMsg({ ok: true, text });
    setDlg(null);
    void load();
  };
  const locked = !!m?.periodRow?.lockedAt;

  return (
    <div className="gd">
      <h1>🧾 GST Desk</h1>
      <div className="sub">Invoices, credit notes, GSTR-1 / GSTR-3B working, ITC and the hand-over file for your CA. Informational — your CA checks before filing.</div>
      <div className="gd-top">
        <input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} aria-label="Tax month" />
        <button className="gd-btn" onClick={() => void load()} disabled={busy}>{busy ? "Loading…" : "↻ Refresh"}</button>
        {m && (locked ? <span className="gd-pill lock">🔒 Locked {m.periodRow?.lockedBy ? `by ${m.periodRow.lockedBy}` : ""}</span> : <span className="gd-pill">🔓 Open</span>)}
        {m?.periodRow?.gstr1Arn && <span className="gd-pill ok">GSTR-1 filed · {m.periodRow.gstr1Arn}</span>}
        {m?.periodRow?.gstr3bArn && <span className="gd-pill ok">GSTR-3B filed · {m.periodRow.gstr3bArn}</span>}
        {m && <span className="gd-pill">GSTIN {m.settings.gstin || "not set"}</span>}
      </div>
      <div className="gd-tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {msg && <div className={`gd-msg ${msg.ok ? "ok" : "err"}`} onClick={() => setMsg(null)}>{msg.text}</div>}
      {!m ? <p>{busy ? "Loading…" : "No data."}</p> : (
        <>
          {tab === "home" && <HomeTab m={m} goto={setTab} onDayEnd={(date) => setDlg({ kind: "dayend", date })} onIssue={async (firstId) => {
            const r = await call<{ docNo: string }>("/api/gst/docs", { method: "POST", body: JSON.stringify({ action: "counter", firstId }) });
            if (r.error) setMsg({ ok: false, text: r.error }); else done(`Issued ${r.data?.docNo}`);
          }} />}
          {tab === "day" && <DayTab m={m} onPeriod={setPeriod} onDayEnd={(date) => setDlg({ kind: "dayend", date })} />}
          {tab === "docs" && <DocsTab m={m} locked={locked} onNew={(k) => setDlg(k === "invoice" ? { kind: "invoice" } : { kind: "note", type: k })} onNote={(d, type) => setDlg({ kind: "note", type, orig: d })} onCancel={(d) => setDlg({ kind: "cancel", doc: d })} onDayEnd={(date) => setDlg({ kind: "dayend", date })} />}
          {tab === "g1" && <G1Tab m={m} />}
          {tab === "g3" && <G3Tab m={m} />}
          {tab === "buy" && <BuyTab m={m} onSaved={done} onErr={(t) => setMsg({ ok: false, text: t })} />}
          {tab === "2b" && <TwoBTab m={m} onSaved={done} onErr={(t) => setMsg({ ok: false, text: t })} />}
          {tab === "hand" && <HandTab m={m} onSaved={done} onErr={(t) => setMsg({ ok: false, text: t })} />}
          {tab === "set" && <SetTab s={m.settings} onSaved={done} onErr={(t) => setMsg({ ok: false, text: t })} />}
          {tab === "help" && <HelpTab />}
        </>
      )}
      {dlg?.kind === "invoice" && m && <DocForm mode="invoice" m={m} period={period} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.kind === "note" && m && <DocForm mode="note" noteType={dlg.type} orig={dlg.orig} m={m} period={period} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.kind === "dayend" && <DayEnd date={dlg.date} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.kind === "cancel" && <CancelDlg doc={dlg.doc} onClose={() => setDlg(null)} onDone={done} />}
    </div>
  );
}

// ------------------------------------------------------------------ Month

function HomeTab({ m, goto, onDayEnd, onIssue }: { m: Month; goto: (t: Tab) => void; onDayEnd: (d: string) => void; onIssue: (firstId: string) => void }) {
  const g = m.gstr1;
  const tax = g.totals.igst + g.totals.cgst + g.totals.sgst;
  const errors = m.checks.filter((c) => c.level === "error").length;
  return (
    <>
      <div className="gd-cards">
        <div className="gd-card"><b>{inr(g.totals.taxable)}</b><span>Taxable sales (net)</span></div>
        <div className="gd-card"><b>{inr(tax)}</b><span>Output GST</span></div>
        <div className="gd-card"><b>{inr(m.gstr3b.t4a5.igst + m.gstr3b.t4a5.cgst + m.gstr3b.t4a5.sgst + m.gstr3b.t4a3.igst + m.gstr3b.t4a3.cgst + m.gstr3b.t4a3.sgst)}</b><span>ITC (eligible{m.twoBLoaded ? ", in 2B" : ""})</span></div>
        <div className="gd-card"><b>{g.totals.invoices}</b><span>Invoices · {g.totals.cancelled} cancelled</span></div>
        <div className="gd-card"><b style={{ color: errors ? "#b42318" : "#14532d" }}>{errors ? `${errors} to fix` : "Clear"}</b><span>Blocking checks</span></div>
      </div>
      <div className="gd-sec">
        <h3>Checks before hand-over</h3>
        {m.checks.map((c, i) => (
          <div key={i} className={`gd-chk ${c.level}`}><i>{c.level === "error" ? "⛔" : c.level === "warn" ? "⚠️" : "ℹ️"}</i><span>{c.text}{c.amount ? ` (₹${c.amount.toLocaleString("en-IN")})` : ""}</span></div>
        ))}
      </div>
      {m.uninvoiced.length > 0 && (
        <div className="gd-sec">
          <h3>Sales with no GST document</h3>
          <p className="gd-note">These register / counter sales are not in any tax invoice yet. Best: issue a GST invoice for each counter bill. A day-end consolidated invoice is allowed in the rules for unregistered buyers who don&apos;t want an invoice — but the Act ties it to sales under ₹200 each. Ask your CA before using it for bigger sales.</p>
          <table><thead><tr><th>Day</th><th className="n">Bills</th><th className="n">Amount (incl. GST)</th><th /></tr></thead>
            <tbody>{m.uninvoiced.map((d) => (<tr key={d.date}><td>{d.date}</td><td className="n">{d.count}</td><td className="n">{inr(d.amount)}</td><td><button className="gd-btn" onClick={() => onDayEnd(d.date)}>Day-end invoice…</button></td></tr>))}</tbody>
          </table>
        </div>
      )}
      {m.needGst.length > 0 && (
        <div className="gd-sec">
          <h3>Counter bills marked GST but without a number</h3>
          <table><thead><tr><th>Bill</th><th>Day</th><th>Customer</th><th className="n">Amount</th><th /></tr></thead>
            <tbody>{m.needGst.map((b) => (<tr key={String(b.billNo)}><td>#{b.billNo}</td><td>{b.date}</td><td>{b.party || "Cash bill"}</td><td className="n">{inr(b.amount)}</td><td>{b.firstId && <button className="gd-btn p" onClick={() => onIssue(b.firstId as string)}>Issue tax invoice</button>}</td></tr>))}</tbody>
          </table>
        </div>
      )}
      <div className="gd-sec">
        <h3>This month&apos;s routine</h3>
        <ol>
          <li>Every day: counter GST bills get numbers automatically. Fix anything in <b>Sales with no GST document</b>.</li>
          <li>Enter supplier bills in Purchases (with the supplier&apos;s GSTIN) and mark ITC in <a href="#" onClick={(e) => { e.preventDefault(); goto("buy"); }}>Purchases / ITC</a>.</li>
          <li>After the 14th of next month: download GSTR-2B JSON from the portal and load it in <a href="#" onClick={(e) => { e.preventDefault(); goto("2b"); }}>GSTR-2B</a>.</li>
          <li>Clear the checks, then <a href="#" onClick={(e) => { e.preventDefault(); goto("hand"); }}>download the hand-over workbook</a> and send it to the CA.</li>
          <li>After the CA files: enter the ARNs and lock the month. Due: GSTR-1 {m.due.gstr1}, GSTR-3B {m.due.gstr3b}.</li>
        </ol>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Day summary

function DayTab({ m, onPeriod, onDayEnd }: { m: Month; onPeriod: (p: string) => void; onDayEnd: (d: string) => void }) {
  const today = businessDate(Date.now());
  const [date, setDate] = useState(today.startsWith(m.period) ? today : `${m.period}-01`);
  const s = useMemo(() => daySummary(m.docs, date, m.uninvoiced.find((u) => u.date === date)?.amount || 0), [m.docs, m.uninvoiced, date]);
  async function excel() {
    download(`GST day summary ${date}.xlsx`, await excelBlob([
      { title: "Series", cols: [{ key: "series", label: "Series" }, { key: "from", label: "From" }, { key: "to", label: "To" }, { key: "count", label: "Issued", num: true, sum: true }, { key: "cancelled", label: "Cancelled", num: true, sum: true }, { key: "net", label: "Net", num: true, sum: true }, { key: "total", label: "Amount", num: true, money: true, sum: true }], rows: s.series },
      { title: "By rate", cols: [{ key: "kind", label: "B2B / B2C" }, { key: "pct", label: "GST %", num: true }, { key: "taxable", label: "Taxable", num: true, money: true, sum: true }, { key: "igst", label: "IGST", num: true, money: true, sum: true }, { key: "cgst", label: "CGST", num: true, money: true, sum: true }, { key: "sgst", label: "SGST", num: true, money: true, sum: true }, { key: "total", label: "Total", num: true, money: true, sum: true }], rows: s.byRate },
      { title: "By HSN", cols: [{ key: "hsn", label: "HSN" }, { key: "desc", label: "Item" }, { key: "uqc", label: "UQC" }, { key: "qty", label: "Qty", num: true, sum: true }, { key: "pct", label: "GST %", num: true }, { key: "taxable", label: "Taxable", num: true, money: true, sum: true }, { key: "tax", label: "Tax", num: true, money: true, sum: true }], rows: s.byHsn },
    ], await reportHead("GST day summary", date.split("-").reverse().join("-"))));
  }
  return (
    <div className="gd-sec gd-dayprint">
      <style>{`@media print { body * { visibility: hidden } .gd-dayprint, .gd-dayprint * { visibility: visible } .gd-dayprint { position: absolute; left: 0; top: 0; width: 100%; border: 0 } .gd-noprint { display: none !important } }`}</style>
      <div className="gd-row gd-noprint">
        <label className="f">Day<input type="date" value={date} onChange={(e) => { const d = e.target.value; if (!d) return; setDate(d); if (!d.startsWith(m.period)) onPeriod(d.slice(0, 7)); }} /></label>
        <button className="gd-btn p" onClick={() => window.print()}>🖨️ Print</button>
        <button className="gd-btn" onClick={() => void excel()}>⬇️ Excel</button>
      </div>
      <h3>GST day summary — {date} · {m.settings.businessName || "Mahadev Traders"} · GSTIN {m.settings.gstin}</h3>
      <p className="gd-note">A report for checking and your file. It is not an invoice and has no GST number.</p>
      <div className="gd-cards">
        <div className="gd-card"><b>{s.totals.invoices}</b><span>Tax invoices</span></div>
        <div className="gd-card"><b>{s.totals.notes}</b><span>Credit / debit notes</span></div>
        <div className="gd-card"><b>{s.totals.cancelled}</b><span>Cancelled</span></div>
        <div className="gd-card"><b>{inr(s.totals.taxable)}</b><span>Taxable (net)</span></div>
        <div className="gd-card"><b>{inr(s.totals.tax)}</b><span>GST (net)</span></div>
        <div className="gd-card"><b>{inr(s.totals.total)}</b><span>Total incl. GST</span></div>
      </div>
      {s.uninvoiced !== 0 && (
        <div className="gd-msg err">⛔ Sales of {inr(s.uninvoiced)} on this day have no GST document. <button className="gd-btn gd-noprint" onClick={() => onDayEnd(date)}>Day-end invoice…</button></div>
      )}
      <h3>Numbers issued</h3>
      <table><thead><tr><th>Series</th><th>From</th><th>To</th><th className="n">Issued</th><th className="n">Cancelled</th><th className="n">Net</th><th className="n">Amount</th></tr></thead>
        <tbody>{s.series.map((r) => <tr key={r.series}><td>{r.series}{r.docType !== "INV" ? (r.docType === "CN" ? " (credit notes)" : " (debit notes)") : ""}</td><td>{r.from}</td><td>{r.to}</td><td className="n">{r.count}</td><td className="n">{r.cancelled}</td><td className="n">{r.net}</td><td className="n">{inr(r.total)}</td></tr>)}</tbody></table>
      <h3>By rate</h3>
      <table><thead><tr><th>Buyer</th><th className="n">GST %</th><th className="n">Taxable</th><th className="n">IGST</th><th className="n">CGST</th><th className="n">SGST</th><th className="n">Total</th></tr></thead>
        <tbody>{s.byRate.map((r) => <tr key={`${r.kind}${r.pct}`}><td>{r.kind === "B2B" ? "Registered (B2B)" : "Unregistered (B2C)"}</td><td className="n">{r.pct}%</td><td className="n">{inr(r.taxable)}</td><td className="n">{inr(r.igst)}</td><td className="n">{inr(r.cgst)}</td><td className="n">{inr(r.sgst)}</td><td className="n">{inr(r.total)}</td></tr>)}</tbody></table>
      <h3>By HSN</h3>
      <table><thead><tr><th>HSN</th><th>Item</th><th className="n">Qty</th><th className="n">GST %</th><th className="n">Taxable</th><th className="n">Tax</th></tr></thead>
        <tbody>{s.byHsn.map((h) => <tr key={`${h.hsn}${h.pct}${h.uqc}`}><td>{h.hsn || "⚠️"}</td><td>{h.desc}</td><td className="n">{h.qty} {h.uqc}</td><td className="n">{h.pct}%</td><td className="n">{inr(h.taxable)}</td><td className="n">{inr(h.tax)}</td></tr>)}</tbody></table>
      <p className="gd-note">Credit notes are taken off; cancelled numbers count in &quot;Cancelled&quot; but not in money. Compare the total with the day&apos;s cash book.</p>
    </div>
  );
}

// ------------------------------------------------------------------ Documents

function DocsTab({ m, locked, onNew, onNote, onCancel, onDayEnd }: { m: Month; locked: boolean; onNew: (k: "invoice" | "CN" | "DN") => void; onNote: (d: Doc, t: "CN" | "DN") => void; onCancel: (d: Doc) => void; onDayEnd: (d: string) => void }) {
  const [q, setQ] = useState("");
  const [series, setSeries] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return m.docs
      .filter((d) => !series || d.series === series)
      .filter((d) => !s || [d.docNo, d.partyName, d.gstin, String(d.total), String(d.billNo || "")].join(" ").toLowerCase().includes(s))
      .sort((a, b) => b.date.localeCompare(a.date) || a.series.localeCompare(b.series) || b.seq - a.seq);
  }, [m.docs, q, series]);
  const live = list.filter((d) => d.status === "ACTIVE");
  const sign = (d: Doc) => (d.docType === "CN" ? -1 : 1);
  return (
    <>
      <div className="gd-row">
        <button className="gd-btn p" disabled={locked} onClick={() => onNew("invoice")}>+ Tax invoice (B2B / wholesale)</button>
        <button className="gd-btn" disabled={locked} onClick={() => onNew("CN")}>+ Credit note</button>
        <button className="gd-btn" disabled={locked} onClick={() => onNew("DN")}>+ Debit note</button>
        <button className="gd-btn" disabled={locked} onClick={() => onDayEnd(businessDate(Date.now()))}>Day-end invoice…</button>
        <input className="gd-in" placeholder="Search number, party, GSTIN, amount" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="gd-in" value={series} onChange={(e) => setSeries(e.target.value)}>
          <option value="">All series</option>
          {SERIES_KEYS.map((k) => <option key={k} value={k}>{k} — {SERIES_INFO[k].label}</option>)}
          <option value="SD">SD — older Sales desk invoices</option>
        </select>
      </div>
      {locked && <p className="gd-msg err">This month is locked (filed). Unlock it in Hand over &amp; file to change anything.</p>}
      <div className="gd-scroll">
        <table>
          <thead><tr><th>Number</th><th>Date</th><th>Party</th><th>GSTIN</th><th>Place</th><th className="n">Taxable</th><th className="n">Tax</th><th className="n">Total</th><th>Notes</th><th /></tr></thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.id} className={d.status === "CANCELLED" ? "x" : ""}>
                <td><b>{d.docNo}</b><div className="gd-note">{d.docType === "INV" ? (d.source === "COUNTER" ? `Counter bill #${d.billNo}` : d.source === "DAYEND" ? "Day-end" : d.source === "SALESDESK" ? "Sales desk" : "Desk") : d.docType === "CN" ? "Credit note" : "Debit note"}</div></td>
                <td>{d.date}</td>
                <td>{d.partyName || "Cash bill"}</td>
                <td>{d.gstin || "—"}</td>
                <td>{d.posCode}{d.interState ? " IGST" : ""}</td>
                <td className="n">{inr(sign(d) * d.taxable)}</td>
                <td className="n">{inr(sign(d) * (d.igst + d.cgst + d.sgst + d.cess))}</td>
                <td className="n">{inr(sign(d) * d.total)}</td>
                <td className="gd-note">{d.status === "CANCELLED" ? `Cancelled: ${d.cancelReason || ""}` : d.origDocNo ? `Against ${d.origDocNo}` : ""}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {!d.id.startsWith("sd:") && <a className="gd-btn" href={`/gst/print/${d.id}`} target="_blank" rel="noreferrer">🖨️ A4</a>}{" "}
                  {d.status === "ACTIVE" && d.docType === "INV" && !d.id.startsWith("sd:") && !locked && <button className="gd-btn" onClick={() => onNote(d, "CN")}>Credit note</button>}{" "}
                  {d.status === "ACTIVE" && !d.id.startsWith("sd:") && !locked && <button className="gd-btn d" onClick={() => onCancel(d)}>Cancel</button>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={5}>{live.length} active of {list.length}</td><td className="n">{inr(live.reduce((a, d) => a + sign(d) * d.taxable, 0))}</td><td className="n">{inr(live.reduce((a, d) => a + sign(d) * (d.igst + d.cgst + d.sgst + d.cess), 0))}</td><td className="n">{inr(live.reduce((a, d) => a + sign(d) * d.total, 0))}</td><td colSpan={2} /></tr></tfoot>
        </table>
      </div>
      <p className="gd-note">A number is never deleted or reused. A wrong invoice is cancelled (it stays in the list and in Table 13 as cancelled) and a new one is issued. A sale already reported in a filed month is corrected with a credit or debit note.</p>
    </>
  );
}

function DocForm({ mode, noteType, orig, m, period, onClose, onDone }: { mode: "invoice" | "note"; noteType?: "CN" | "DN"; orig?: Doc; m: Month; period: string; onClose: () => void; onDone: (t: string) => void }) {
  const today = businessDate(Date.now());
  const [date, setDate] = useState(today.startsWith(period) ? today : `${period}-01`);
  const [partyName, setPartyName] = useState(orig?.partyName || "");
  const [gstin, setGstin] = useState(orig?.gstin || "");
  const [address, setAddress] = useState("");
  const [pos, setPos] = useState(orig?.posCode || m.settings.homeCode);
  const [priceMode, setPriceMode] = useState<"EXCL" | "INCL">(mode === "note" && orig ? "INCL" : "EXCL");
  const [paymentMode, setPaymentMode] = useState("CREDIT");
  const [record, setRecord] = useState(true);
  const [reason, setReason] = useState("");
  const [origNo, setOrigNo] = useState("");
  const [origDate, setOrigDate] = useState("");
  const [supplyKind, setSupplyKind] = useState("TAX");
  const [lines, setLines] = useState<LineDraft[]>(() =>
    orig ? (orig.lines as DocLine[]).map((l) => ({ desc: l.desc, item: l.item, hsn: l.hsn, unit: l.uqc === "LTR" ? "ltr" : l.uqc === "NOS" ? "pcs" : "kg", qty: String(l.qty || 1), rate: l.qty ? String(Math.round(((l.taxable + l.igst + l.cgst + l.sgst) / l.qty) * 100) / 100) : "", discPct: "", pct: l.pct })) : [blankLine()]
  );
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (i: number, p: Partial<LineDraft>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const gross = lines.reduce((a, l) => a + (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0) * (1 - (parseFloat(l.discPct) || 0) / 100), 0);
  const tax = lines.reduce((a, l) => {
    const v = (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0) * (1 - (parseFloat(l.discPct) || 0) / 100);
    return a + (priceMode === "EXCL" ? (v * l.pct) / 100 : (v * l.pct) / (100 + l.pct));
  }, 0);
  async function save() {
    setErr("");
    setSaving(true);
    const body = {
      action: mode, type: noteType, date, partyName, gstin, address, posCode: pos, priceMode, paymentMode, record, reason, supplyKind,
      origDocId: orig?.id && !orig.id.startsWith("sd:") ? orig.id : undefined, origDocNo: origNo, origDate,
      lines: lines.map((l) => ({ desc: l.desc, item: l.item, hsn: l.hsn, unit: l.unit, qty: parseFloat(l.qty), rate: parseFloat(l.rate), discPct: parseFloat(l.discPct) || 0, pct: l.pct })),
    };
    const r = await call<{ docNo: string; id: string }>("/api/gst/docs", { method: "POST", body: JSON.stringify(body) });
    setSaving(false);
    if (r.error) return setErr(r.error);
    if (r.data?.id) window.open(`/gst/print/${r.data.id}`, "_blank");
    onDone(`Issued ${r.data?.docNo}`);
  }
  const title = mode === "invoice" ? "New tax invoice (desk series MT)" : noteType === "CN" ? "New credit note" : "New debit note";
  return (
    <div className="gd-dlg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <h2>{title}</h2>
        {orig && <p className="gd-note">Against {orig.docNo} of {orig.date} ({inr(orig.total)}). Buyer, GSTIN and place of supply come from the invoice. Change the lines to what is being returned / reduced.</p>}
        <div className="gd-row">
          <label className="f">Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          {!orig && <label className="f">Buyer name<input value={partyName} onChange={(e) => setPartyName(e.target.value)} /></label>}
          {!orig && <label className="f">Buyer GSTIN (blank = unregistered)<input value={gstin} maxLength={15} onChange={(e) => { const g = e.target.value.toUpperCase(); setGstin(g); if (/^\d{2}/.test(g) && STATE_CODES[g.slice(0, 2)]) setPos(g.slice(0, 2)); }} /></label>}
          {!orig && <label className="f">Place of supply<select value={pos} onChange={(e) => setPos(e.target.value)}>{Object.keys(STATE_CODES).map((c) => <option key={c} value={c}>{stateLabel(c)}</option>)}</select></label>}
          {!orig && <label className="f" style={{ flex: 1 }}>Address<input value={address} onChange={(e) => setAddress(e.target.value)} /></label>}
        </div>
        {mode === "note" && !orig && (
          <div className="gd-row">
            <label className="f">Original invoice no.<input value={origNo} maxLength={16} onChange={(e) => setOrigNo(e.target.value)} /></label>
            <label className="f">Original date<input type="date" value={origDate} onChange={(e) => setOrigDate(e.target.value)} /></label>
          </div>
        )}
        <div className="gd-row">
          <label className="f">Rates are<select value={priceMode} onChange={(e) => setPriceMode(e.target.value as "EXCL" | "INCL")}><option value="EXCL">Before GST (GST added)</option><option value="INCL">Including GST (GST taken out)</option></select></label>
          <label className="f">Supply<select value={supplyKind} onChange={(e) => setSupplyKind(e.target.value)}><option value="TAX">Taxable</option><option value="NIL">Nil rated</option><option value="EXEMPT">Exempt</option><option value="NONGST">Non-GST</option></select></label>
          {mode === "invoice" && <label className="f">Payment<select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}><option value="CREDIT">Udhaar (credit)</option><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option></select></label>}
          {mode === "invoice" && <label style={{ fontSize: 13 }}><input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} /> Also record the sale in the register (cash / udhaar / stock)</label>}
          {mode === "note" && <label className="f" style={{ flex: 1 }}>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Goods returned / rate reduced / extra freight" /></label>}
        </div>
        <div className="gd-row">
          <span className="gd-note">Quick add:</span>
          {OIL_PICKS.map((o) => <button key={o.desc} className="gd-btn" onClick={() => setLines([...lines.filter((l) => l.desc || l.qty), { ...blankLine(), ...o, pct: 5 }])}>{o.desc}</button>)}
        </div>
        <div className="gd-scroll">
          <table className="gd-lines">
            <thead><tr><th>Description</th><th>HSN/SAC</th><th>Unit</th><th>Qty</th><th>Rate</th><th>Disc %</th><th>GST %</th><th className="n">Amount</th><th /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td><input value={l.desc} onChange={(e) => set(i, { desc: e.target.value })} /></td>
                  <td style={{ width: 80 }}><input value={l.hsn} inputMode="numeric" onChange={(e) => set(i, { hsn: e.target.value.replace(/\D/g, "").slice(0, 8) })} /></td>
                  <td style={{ width: 70 }}><select value={l.unit} onChange={(e) => set(i, { unit: e.target.value })}><option value="kg">kg</option><option value="ltr">ltr</option><option value="pcs">pcs</option><option value="bags">bags</option><option value="box">box</option></select></td>
                  <td style={{ width: 80 }}><input value={l.qty} inputMode="decimal" onChange={(e) => set(i, { qty: e.target.value })} /></td>
                  <td style={{ width: 90 }}><input value={l.rate} inputMode="decimal" onChange={(e) => set(i, { rate: e.target.value })} /></td>
                  <td style={{ width: 60 }}><input value={l.discPct} inputMode="decimal" onChange={(e) => set(i, { discPct: e.target.value })} /></td>
                  <td style={{ width: 70 }}><select value={l.pct} onChange={(e) => set(i, { pct: Number(e.target.value) })}>{RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></td>
                  <td className="n">{inr((parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0) * (1 - (parseFloat(l.discPct) || 0) / 100))}</td>
                  <td><button className="gd-btn d" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : [blankLine()])}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="gd-row">
          <button className="gd-btn" onClick={() => setLines([...lines, blankLine()])}>+ Line</button>
          <span style={{ marginLeft: "auto" }}>GST ≈ <b>{inr(tax)}</b> · Total ≈ <b>{inr(priceMode === "EXCL" ? gross + tax : gross)}</b> <span className="gd-note">(final figures are worked out on save)</span></span>
        </div>
        {err && <div className="gd-msg err">{err}</div>}
        <div className="gd-row">
          <button className="gd-btn p" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Issue and print"}</button>
          <button className="gd-btn" onClick={onClose}>Close</button>
          <span className="gd-note">Issuing takes the next number in the series. It cannot be undone — only cancelled with a reason.</span>
        </div>
      </div>
    </div>
  );
}

function DayEnd({ date: d0, onClose, onDone }: { date: string; onClose: () => void; onDone: (t: string) => void }) {
  const [date, setDate] = useState(d0);
  const [p, setP] = useState<{ rows: number; bills: number; items: { key: string; desc: string; hsn: string; pct: number; amount: number; qty?: number | null; unit?: string | null }[]; negative: string[] } | null>(null);
  const [over, setOver] = useState<Record<string, { hsn: string; pct: number }>>({});
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  useEffect(() => {
    setP(null);
    setErr("");
    void call<NonNullable<typeof p>>(`/api/gst/docs?dayend=${date}`).then((r) => (r.error ? setErr(r.error) : setP(r.data || null)));
  }, [date]);
  async function issue() {
    const r = await call<{ docNo: string; id: string }>("/api/gst/docs", { method: "POST", body: JSON.stringify({ action: "dayend", date, overrides: Object.entries(over).map(([key, v]) => ({ key, ...v })) }) });
    if (r.error) return setErr(r.error);
    if (r.data?.id) window.open(`/gst/print/${r.data.id}`, "_blank");
    onDone(`Issued day-end invoice ${r.data?.docNo}`);
  }
  return (
    <div className="gd-dlg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <h2>Day-end consolidated invoice</h2>
        <div className="gd-msg err">⚠️ Rule 46 allows one consolidated invoice at the close of the day for unregistered buyers who don&apos;t want an invoice. Sources quoting Section 31(3)(b) say each such sale must be under ₹200. Oil sales are usually above that. Confirm with your CA before using this; the better way is a GST invoice from the counter for each bill.</div>
        <div className="gd-row"><label className="f">Day<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label></div>
        {!p && !err && <p>Loading…</p>}
        {p && (
          <>
            <p>{p.bills} bill(s) / {p.rows} register rows of {date} have no GST document. Prices include GST; GST is taken out.</p>
            <table>
              <thead><tr><th>Item</th><th>HSN</th><th>GST %</th><th className="n">Qty</th><th className="n">Amount (incl.)</th></tr></thead>
              <tbody>{p.items.map((it) => {
                const o = over[it.key] || { hsn: it.hsn, pct: it.pct };
                return (
                  <tr key={it.key}>
                    <td>{it.desc}</td>
                    <td><input className="gd-in" style={{ width: 90 }} value={o.hsn} onChange={(e) => setOver({ ...over, [it.key]: { ...o, hsn: e.target.value.replace(/\D/g, "").slice(0, 8) } })} /></td>
                    <td><select className="gd-in" value={o.pct} onChange={(e) => setOver({ ...over, [it.key]: { ...o, pct: Number(e.target.value) } })}>{RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></td>
                    <td className="n">{it.qty || ""} {it.unit || ""}</td>
                    <td className="n">{inr(it.amount)}</td>
                  </tr>
                );
              })}</tbody>
            </table>
            {p.negative.map((n) => <div key={n} className="gd-msg err">{n}</div>)}
          </>
        )}
        {err && <div className="gd-msg err">{err}</div>}
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> My CA has confirmed day-end consolidation for these sales</label>
        <div className="gd-row">
          <button className="gd-btn p" disabled={!p || !p.items.length || !ok} onClick={() => void issue()}>Issue day-end invoice</button>
          <button className="gd-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function CancelDlg({ doc, onClose, onDone }: { doc: Doc; onClose: () => void; onDone: (t: string) => void }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  return (
    <div className="gd-dlg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>
        <h2>Cancel {doc.docNo}?</h2>
        <p>The number stays in the series, shown as cancelled, and is reported as cancelled in GSTR-1 Table 13. {doc.source === "COUNTER" ? "The counter bill itself is not changed — re-issue a correct invoice from the Month tab, or cancel the bill at the counter." : doc.source === "DESK" ? "If the sale was also recorded in the register, fix or delete that entry too." : ""}</p>
        <label className="f">Reason<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Wrong GSTIN / wrong rate / sale cancelled" /></label>
        {err && <div className="gd-msg err">{err}</div>}
        <div className="gd-row">
          <button className="gd-btn d" disabled={reason.trim().length < 3} onClick={async () => {
            const r = await call("/api/gst/docs", { method: "POST", body: JSON.stringify({ action: "cancel", id: doc.id, reason }) });
            if (r.error) setErr(r.error); else onDone(`Cancelled ${doc.docNo}`);
          }}>Cancel the document</button>
          <button className="gd-btn" onClick={onClose}>Keep it</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ GSTR-1

function G1Tab({ m }: { m: Month }) {
  const g = m.gstr1;
  const home = m.settings.homeCode;
  return (
    <>
      {g.warnings.length > 0 && <div className="gd-sec"><h3>Warnings</h3>{g.warnings.map((w) => <div key={w} className="gd-chk warn"><i>⚠️</i><span>{w}</span></div>)}</div>}
      <div className="gd-sec gd-scroll"><h3>4A — B2B invoices ({g.b2b.length})</h3>
        <table><thead><tr><th>GSTIN</th><th>Party</th><th>Invoice</th><th>Date</th><th>POS</th><th className="n">Value</th><th>Rate-wise</th></tr></thead>
          <tbody>{g.b2b.map((r) => <tr key={r.docNo}><td>{r.gstin}</td><td>{r.partyName}</td><td>{r.docNo}</td><td>{r.date}</td><td>{r.pos}</td><td className="n">{inr(r.value)}</td><td><RateTable rows={r.rates} inter={r.pos !== home} /></td></tr>)}</tbody></table>
      </div>
      <div className="gd-sec gd-scroll"><h3>5 — B2C large (inter-state, unregistered, over ₹{m.settings.b2clLimit.toLocaleString("en-IN")}) ({g.b2cl.length})</h3>
        <table><thead><tr><th>Invoice</th><th>Date</th><th>POS</th><th className="n">Value</th><th>Rate-wise</th></tr></thead>
          <tbody>{g.b2cl.map((r) => <tr key={r.docNo}><td>{r.docNo}</td><td>{r.date}</td><td>{r.pos}</td><td className="n">{inr(r.value)}</td><td><RateTable rows={r.rates} inter /></td></tr>)}</tbody></table>
      </div>
      <div className="gd-sec gd-scroll"><h3>7 — B2C others (consolidated)</h3>
        <table><thead><tr><th>Type</th><th>Place of supply</th><th className="n">Rate</th><th className="n">Taxable</th><th className="n">IGST</th><th className="n">CGST</th><th className="n">SGST</th></tr></thead>
          <tbody>{g.b2cs.map((r) => <tr key={`${r.type}${r.pos}${r.pct}`}><td>{r.type}</td><td>{stateLabel(r.pos)}</td><td className="n">{r.pct}%</td><td className="n">{inr(r.taxable)}</td><td className="n">{inr(r.igst)}</td><td className="n">{inr(r.cgst)}</td><td className="n">{inr(r.sgst)}</td></tr>)}</tbody></table>
      </div>
      <div className="gd-sec gd-scroll"><h3>9B — Credit / debit notes: registered ({g.cdnr.length}) · unregistered B2CL ({g.cdnur.length})</h3>
        <table><thead><tr><th>Note</th><th>Type</th><th>Date</th><th>GSTIN</th><th>Against</th><th className="n">Value</th><th>Rate-wise</th></tr></thead>
          <tbody>{[...g.cdnr, ...g.cdnur].map((r) => <tr key={r.noteNo}><td>{r.noteNo}</td><td>{r.noteType === "C" ? "Credit" : "Debit"}</td><td>{r.date}</td><td>{r.gstin || "B2CL"}</td><td>{r.origDocNo} {r.origDate}</td><td className="n">{inr(r.value)}</td><td><RateTable rows={r.rates} inter={r.pos !== home} /></td></tr>)}</tbody></table>
        <p className="gd-note">Credit notes to small unregistered buyers are netted into Table 7 above (that is how the portal takes them).</p>
      </div>
      {g.nil.length > 0 && <div className="gd-sec"><h3>8 — Nil / exempt / non-GST</h3>
        <table><thead><tr><th>Type</th><th className="n">Nil</th><th className="n">Exempt</th><th className="n">Non-GST</th></tr></thead><tbody>{g.nil.map((r) => <tr key={r.type}><td>{r.type}</td><td className="n">{inr(r.nil)}</td><td className="n">{inr(r.exempt)}</td><td className="n">{inr(r.nonGst)}</td></tr>)}</tbody></table></div>}
      {([["12 — HSN summary: B2B", g.hsnB2b], ["12 — HSN summary: B2C", g.hsnB2c]] as const).map(([t, rows]) => (
        <div key={t} className="gd-sec gd-scroll"><h3>{t}</h3>
          <table><thead><tr><th>HSN</th><th>Description</th><th>UQC</th><th className="n">Qty</th><th className="n">Rate</th><th className="n">Taxable</th><th className="n">IGST</th><th className="n">CGST</th><th className="n">SGST</th><th className="n">Total</th></tr></thead>
            <tbody>{rows.map((h) => <tr key={`${h.hsn}${h.pct}${h.uqc}`}><td>{h.hsn || "⚠️ missing"}</td><td>{h.desc}</td><td>{h.uqc}</td><td className="n">{h.qty}</td><td className="n">{h.pct}%</td><td className="n">{inr(h.taxable)}</td><td className="n">{inr(h.igst)}</td><td className="n">{inr(h.cgst)}</td><td className="n">{inr(h.sgst)}</td><td className="n">{inr(h.total)}</td></tr>)}</tbody></table>
        </div>
      ))}
      <div className="gd-sec"><h3>13 — Documents issued</h3>
        <table><thead><tr><th>Nature</th><th>Series</th><th>From</th><th>To</th><th className="n">Total</th><th className="n">Cancelled</th><th className="n">Net issued</th></tr></thead>
          <tbody>{g.docs.map((d) => <tr key={`${d.nature}${d.series}`}><td>{d.nature} — {d.natureLabel}</td><td>{d.series}</td><td>{d.from}</td><td>{d.to}</td><td className="n">{d.total}</td><td className="n">{d.cancelled}</td><td className="n">{d.net}</td></tr>)}</tbody></table>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ GSTR-3B

function G3Tab({ m }: { m: Month }) {
  const g = m.gstr3b;
  return (
    <div className="gd-sec gd-scroll">
      <h3>GSTR-3B working — {m.period}</h3>
      <table>
        <thead><tr><th>Table</th><th className="n">Taxable</th><th className="n">IGST</th><th className="n">CGST</th><th className="n">SGST</th><th className="n">Cess</th></tr></thead>
        <tbody>
          <HeadsRow label="3.1(a) Outward taxable supplies" h={g.t31a} />
          <HeadsRow label="3.1(c) Nil rated and exempted" h={g.t31c} />
          <HeadsRow label="3.1(d) Inward supplies liable to reverse charge" h={g.t31d} />
          <HeadsRow label="3.1(e) Non-GST outward supplies" h={g.t31e} />
          {g.t32.map((x) => <tr key={x.pos}><td>3.2 Inter-state to unregistered — {stateLabel(x.pos)}</td><td className="n">{inr(x.taxable)}</td><td className="n">{inr(x.igst)}</td><td /><td /><td /></tr>)}
          <HeadsRow label="4A(3) ITC — inward reverse charge" h={g.t4a3} />
          <HeadsRow label="4A(5) ITC — all other (eligible, in 2B)" h={g.t4a5} />
          <HeadsRow label="4B(1) Blocked u/s 17(5) (CA places in 4A/4B)" h={g.t4b1} />
          <HeadsRow label="Eligible but NOT in 2B — hold" h={g.heldNot2b} />
          <HeadsRow label="No ITC decision yet" h={g.unreviewed} />
          <tr><td>5 Exempt / nil inward — inter / intra</td><td className="n">{inr(g.t5.inter)} / {inr(g.t5.intra)}</td><td /><td /><td /><td /></tr>
        </tbody>
        <tfoot><HeadsRow label="Payable (liability − ITC per head)" h={g.payable} /></tfoot>
      </table>
      <ul>{g.notes.map((n) => <li key={n} className="gd-note">{n}</li>)}</ul>
    </div>
  );
}

// ------------------------------------------------------------------ Purchases

function BuyTab({ m, onSaved, onErr }: { m: Month; onSaved: (t: string) => void; onErr: (t: string) => void }) {
  async function save(items: Record<string, unknown>[], text: string) {
    const r = await call("/api/gst/purchases", { method: "POST", body: JSON.stringify({ items }) });
    if (r.error) onErr(r.error); else onSaved(text);
  }
  const unrev = m.purchases.filter((p) => p.itc === "UNREVIEWED" && p.supplierGstin);
  return (
    <div className="gd-sec gd-scroll">
      <h3>Purchase bills — ITC ({m.purchases.length})</h3>
      <p className="gd-note">Enter supplier bills in the Purchases desk (with the supplier&apos;s GSTIN on the party). Here you decide ITC: <b>Eligible</b> (goods for the business, e.g. seed, oil, packing), <b>Blocked</b> (Section 17(5), e.g. food, personal use, some vehicles), <b>Ineligible</b> (not for taxable sales). ITC counts only when the bill is in your GSTR-2B.</p>
      {unrev.length > 0 && <button className="gd-btn p" onClick={() => void save(unrev.map((p) => ({ billId: p.id, itc: "ELIGIBLE" })), `${unrev.length} bill(s) marked eligible`)}>Mark {unrev.length} unreviewed bill(s) eligible</button>}
      <table>
        <thead><tr><th>Date</th><th>Supplier</th><th>GSTIN</th><th>Bill</th><th className="n">Taxable</th><th className="n">Tax</th><th>ITC</th><th>RCM</th><th>ITC month</th><th>2B</th></tr></thead>
        <tbody>
          {m.purchases.map((p) => {
            const mt = m.match?.find((x) => x.purchaseId === p.id);
            return (
              <tr key={p.id}>
                <td>{p.date}</td>
                <td>{p.supplier}</td>
                <td>{p.supplierGstin || <span style={{ color: "#b42318" }}>missing</span>}</td>
                <td>{p.billNo}</td>
                <td className="n">{inr(p.taxable)}</td>
                <td className="n">{inr(p.igst + p.cgst + p.sgst)}</td>
                <td><select className="gd-in" value={p.itc} onChange={(e) => void save([{ billId: p.id, itc: e.target.value }], "Saved")}><option value="UNREVIEWED">— decide —</option><option value="ELIGIBLE">Eligible</option><option value="BLOCKED">Blocked 17(5)</option><option value="INELIGIBLE">Ineligible</option></select></td>
                <td><input type="checkbox" checked={p.reverseCharge} onChange={(e) => void save([{ billId: p.id, reverseCharge: e.target.checked }], "Saved")} /></td>
                <td><input className="gd-in" type="month" value={p.itcPeriod || p.date.slice(0, 7)} onChange={(e) => void save([{ billId: p.id, itcPeriod: e.target.value }], "Saved")} /></td>
                <td>{!m.twoBLoaded ? "—" : mt ? ({ MATCHED: "✅", AMOUNT_DIFF: "⚠️ amount", ONLY_BOOKS: "❌ not in 2B", ONLY_2B: "" }[mt.status]) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ 2B

function TwoBTab({ m, onSaved, onErr }: { m: Month; onSaved: (t: string) => void; onErr: (t: string) => void }) {
  async function file(f: File | undefined) {
    if (!f) return;
    const text = await f.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return onErr("That file is not JSON. Download GSTR-2B as JSON from the portal (Returns → GSTR-2B → Download → JSON). Unzip it first if it came as .zip.");
    }
    const r = await call("/api/gst/period", { method: "POST", body: JSON.stringify({ action: "load2b", period: m.period, json }) });
    if (r.error) onErr(r.error); else onSaved("GSTR-2B loaded");
  }
  const label = { MATCHED: "Matched", AMOUNT_DIFF: "Amount differs", ONLY_BOOKS: "In your books, not in 2B — hold ITC, ask supplier to file", ONLY_2B: "In 2B, not in your books — enter the bill or check" };
  return (
    <div className="gd-sec gd-scroll">
      <h3>GSTR-2B match</h3>
      <p className="gd-note">GSTR-2B is ready on the portal on the 14th of the next month. Download the JSON and load it here. Bills are matched by supplier GSTIN and invoice number; tax must agree to the rupee.</p>
      <div className="gd-row">
        <input type="file" accept=".json,application/json" onChange={(e) => void file(e.target.files?.[0])} />
        {m.twoBLoaded && <span className="gd-pill ok">{m.twoBCount} documents loaded</span>}
        {m.twoBLoaded && <button className="gd-btn d" onClick={async () => { const r = await call("/api/gst/period", { method: "POST", body: JSON.stringify({ action: "clear2b", period: m.period }) }); if (r.error) onErr(r.error); else onSaved("2B removed"); }}>Remove 2B</button>}
      </div>
      {m.match && (
        <table>
          <thead><tr><th>Status</th><th>Supplier</th><th>GSTIN</th><th>Invoice</th><th>Date</th><th className="n">Tax (books)</th><th className="n">Tax (2B)</th><th className="n">Difference</th></tr></thead>
          <tbody>{m.match.map((r, i) => <tr key={i}><td>{label[r.status]}</td><td>{r.supplier}</td><td>{r.gstin}</td><td>{r.invNo}</td><td>{r.date}</td><td className="n">{inr(r.booksTax)}</td><td className="n">{inr(r.twoBTax)}</td><td className="n">{inr(r.diff)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Hand over & file

function HandTab({ m, onSaved, onErr }: { m: Month; onSaved: (t: string) => void; onErr: (t: string) => void }) {
  const p = m.periodRow;
  const [arn, setArn] = useState({ gstr1Arn: p?.gstr1Arn || "", gstr1At: p?.gstr1At || "", gstr3bArn: p?.gstr3bArn || "", gstr3bAt: p?.gstr3bAt || "", notes: p?.notes || "" });
  const [why, setWhy] = useState("");
  const errors = m.checks.filter((c) => c.level === "error");
  async function excel() {
    const tables = gstWorkbook({ gstin: m.settings.gstin, businessName: m.settings.businessName, period: m.period, docs: m.docs, g1: m.gstr1, g3: m.gstr3b, purchases: m.purchases, match: m.match, checks: m.checks });
    download(`GST ${m.settings.gstin || "GSTIN"} ${m.period} handover.xlsx`, await excelBlob(tables));
  }
  function json() {
    const j = gstr1Json(m.gstr1, m.settings.gstin, m.settings.homeCode);
    download(`GSTR1 ${m.settings.gstin} ${m.period} DRAFT.json`, new Blob([JSON.stringify(j, null, 1)], { type: "application/json" }));
  }
  async function post(body: Record<string, unknown>, text: string) {
    const r = await call("/api/gst/period", { method: "POST", body: JSON.stringify({ period: m.period, ...body }) });
    if (r.error) onErr(r.error); else onSaved(text);
  }
  return (
    <>
      <div className="gd-sec">
        <h3>1. Hand-over file for the CA</h3>
        {errors.length > 0 && <div className="gd-msg err">{errors.length} blocking check(s) are open (Month tab). Fix them first, or tell the CA what is missing.</div>}
        <div className="gd-row">
          <button className="gd-btn p" onClick={() => void excel()}>⬇️ Excel workbook (GSTR-1 tables, 3B, ITC, 2B, invoice register, checks)</button>
          <button className="gd-btn" onClick={json}>⬇️ GSTR-1 JSON (draft)</button>
        </div>
        <p className="gd-note">The Excel sheets use the GST offline tool&apos;s column names (b2b, b2cl, b2cs, cdnr, cdnur, exemp, hsn(b2b), hsn(b2c), docs). The JSON is a draft in the offline tool&apos;s shape — import it into the offline tool and check before uploading. {m.settings.caName ? `CA: ${m.settings.caName}${m.settings.caPhone ? " · " + m.settings.caPhone : ""}${m.settings.caEmail ? " · " + m.settings.caEmail : ""}` : "Add your CA's contact in Settings."}</p>
      </div>
      <div className="gd-sec">
        <h3>2. After filing: ARNs</h3>
        <div className="gd-row">
          <label className="f">GSTR-1 ARN<input value={arn.gstr1Arn} onChange={(e) => setArn({ ...arn, gstr1Arn: e.target.value })} /></label>
          <label className="f">Filed on<input type="date" value={arn.gstr1At} onChange={(e) => setArn({ ...arn, gstr1At: e.target.value })} /></label>
          <label className="f">GSTR-3B ARN<input value={arn.gstr3bArn} onChange={(e) => setArn({ ...arn, gstr3bArn: e.target.value })} /></label>
          <label className="f">Filed on<input type="date" value={arn.gstr3bAt} onChange={(e) => setArn({ ...arn, gstr3bAt: e.target.value })} /></label>
        </div>
        <label className="f">Notes<textarea rows={2} value={arn.notes} onChange={(e) => setArn({ ...arn, notes: e.target.value })} /></label>
        <div className="gd-row"><button className="gd-btn" onClick={() => void post({ action: "arn", ...arn }, "Filing details saved")}>Save filing details</button></div>
      </div>
      <div className="gd-sec">
        <h3>3. Lock the month</h3>
        <p className="gd-note">After GSTR-1 is filed, lock the month. No GST document dated in it can then be issued, cancelled or changed; corrections go into the next month as credit / debit notes or amendments (ask the CA).</p>
        {!p?.lockedAt ? (
          <button className="gd-btn p" onClick={() => void post({ action: "lock" }, `Locked ${m.period}`)}>🔒 Lock {m.period}</button>
        ) : (
          <div className="gd-row">
            <input className="gd-in" placeholder="Reason for unlocking" value={why} onChange={(e) => setWhy(e.target.value)} />
            <button className="gd-btn d" disabled={why.trim().length < 3} onClick={() => void post({ action: "unlock", reason: why }, `Unlocked ${m.period}`)}>🔓 Unlock</button>
          </div>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Settings

function SetTab({ s, onSaved, onErr }: { s: GstSettings; onSaved: (t: string) => void; onErr: (t: string) => void }) {
  const [f, setF] = useState({ ...s, gstin: s.gstin, businessName: s.businessName, address: s.address });
  async function save() {
    const r = await call("/api/gst/settings", { method: "PUT", body: JSON.stringify(f) });
    if (r.error) onErr(r.error); else onSaved("Settings saved");
  }
  return (
    <div className="gd-sec">
      <h3>Your GST details</h3>
      <div className="gd-row">
        <label className="f">GSTIN<input value={f.gstin} maxLength={15} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
        <label className="f">Business name<input value={f.businessName} onChange={(e) => setF({ ...f, businessName: e.target.value })} /></label>
        <label className="f" style={{ flex: 1 }}>Address (on invoices)<input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
      </div>
      <div className="gd-row">
        <label className="f">Filing<select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value as "MONTHLY" | "QRMP" })}><option value="MONTHLY">Monthly GSTR-1 and 3B</option><option value="QRMP">Quarterly (QRMP)</option></select></label>
        <label style={{ fontSize: 13 }}><input type="checkbox" checked={f.counterAlways} onChange={(e) => setF({ ...f, counterAlways: e.target.checked })} /> Give a GST tax invoice for <b>every</b> Weigh &amp; Bill counter bill (not only when the GST switch is on)</label>
      </div>
      <h3>Invoice series (prefix, 1–4 letters)</h3>
      <p className="gd-note">Numbers look like SC/26-27/0001 (never over 16 characters) and restart each financial year. Changing a prefix mid-year starts a new series — tell your CA.</p>
      <div className="gd-row">
        {SERIES_KEYS.map((k) => (
          <label key={k} className="f">{SERIES_INFO[k].label}<input value={f.prefixes[k]} maxLength={4} onChange={(e) => setF({ ...f, prefixes: { ...f.prefixes, [k]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") } })} /></label>
        ))}
      </div>
      <h3>CA and bank (printed on A4 invoices)</h3>
      <div className="gd-row">
        <label className="f">CA name<input value={f.caName} onChange={(e) => setF({ ...f, caName: e.target.value })} /></label>
        <label className="f">CA phone<input value={f.caPhone} onChange={(e) => setF({ ...f, caPhone: e.target.value })} /></label>
        <label className="f">CA email<input value={f.caEmail} onChange={(e) => setF({ ...f, caEmail: e.target.value })} /></label>
        <label className="f" style={{ flex: 1 }}>Bank details (A/c, IFSC, UPI)<input value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })} /></label>
      </div>
      <button className="gd-btn p" onClick={() => void save()}>Save settings</button>
      <p className="gd-note">HSN codes and GST % for counter items are set in Weigh &amp; Bill → item list (defaults 5%, HSN 1512 / 1508 / 1514 / 1517 / 2306 — confirm with your CA).</p>
    </div>
  );
}

// ------------------------------------------------------------------ Method

function HelpTab() {
  return (
    <div className="gd-sec">
      <h3>How the GST Desk works</h3>
      <ol>
        <li><b>One numbering source.</b> The app gives every GST document its number: SC (counter), MT (desk / B2B), DC (day-end), CN (credit notes), DN (debit notes). Rule 46(b): consecutive, at most 16 characters, unique for the financial year; more than one series is allowed.</li>
        <li><b>Never delete, never reuse.</b> A mistake is cancelled with a reason and stays in the list. GSTR-1 Table 13 reports each series&apos; first and last number, total and cancelled.</li>
        <li><b>Counter bills.</b> Switch on &quot;GST tax invoice&quot; (or set &quot;every bill&quot; in Settings): the bill gets the next SC number. Editing a bill cancels its invoice and issues a new one. A return makes a credit note. Prices include GST; tax is taken out.</li>
        <li><b>B2B and wholesale.</b> Use &quot;+ Tax invoice&quot; with the buyer&apos;s GSTIN. It prints on A4 and can also enter the sale in the register.</li>
        <li><b>Sales without an invoice</b> show up as a blocking check. Issue the counter invoice, or (only if your CA agrees) a day-end consolidated invoice.</li>
        <li><b>Purchases.</b> Enter supplier bills with GSTIN in Purchases. Mark ITC here. Load GSTR-2B: ITC only for bills that appear in it.</li>
        <li><b>Month end.</b> Clear the checks → download the hand-over workbook → CA files → enter ARNs → lock the month.</li>
      </ol>
      <h3>Questions for your CA (not settled in the app)</h3>
      <ul>
        <li>Rs 200 limit on the day-end consolidated invoice, and how earlier months under the Vyapar day-end bill should be treated.</li>
        <li>GST rate and HSN for each oil, oil cake and job-work charge.</li>
        <li>Job-work: how to invoice crushing charges (SAC 9988?). ITC-04 is usually the principal&apos;s return, not the job worker&apos;s — confirm.</li>
        <li>E-invoice and e-way bill: do they apply at your turnover and consignment values?</li>
        <li>Monthly or QRMP filing, and whether they want the Excel or the JSON.</li>
      </ul>
      <p className="gd-note">This screen prepares data; it does not file returns. Figures are informational, not professional tax advice.</p>
    </div>
  );
}
