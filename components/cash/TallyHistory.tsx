"use client";

import PrintButton from "@/components/print/PrintButton";
import { useEffect, useState } from "react";
import { STOCK_PRODUCTS, type StockProductComputed } from "@/lib/calculations";
import { quickCashCount } from "@/lib/cashReport";
import { businessDate } from "@/lib/register";

type Session = "AFTERNOON" | "NIGHT";
const SESSION_LABEL: Record<Session, string> = { AFTERNOON: "Tally 1 · midday", NIGHT: "Tally 2 · closing" };

interface CashSnapshot {
  counted: number;
  system: number;
  diff: number;
  quickCashText?: string;
}
interface StockSnapshot {
  stock: Record<string, StockProductComputed>;
}
type ReportResult<T> = { data: T | null; error: string | null };
interface Reports {
  date: string;
  session: Session;
  cash: ReportResult<CashSnapshot>;
  stock: ReportResult<StockSnapshot>;
}

async function readTally<T>(url: string, session: Session, signal: AbortSignal): Promise<ReportResult<T>> {
  try {
    const response = await fetch(url, { signal });
    const result = await response.json();
    if (!response.ok) return { data: null, error: result.error || "Could not load this report." };
    return { data: result.data.sessions[session] ?? null, error: null };
  } catch {
    return { data: null, error: "Could not load this report." };
  }
}

const weight = (value?: number | null) => value == null ? "—" : value.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const money = (value: number) => "₹" + value.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export default function TallyHistory({ initialDate, initialSession }: { initialDate: string; initialSession: Session }) {
  const [date, setDate] = useState(initialDate);
  const [session, setSession] = useState(initialSession);
  const [reports, setReports] = useState<Reports | null>(null);
  const ready = reports?.date === date && reports.session === session ? reports : null;
  const query = `date=${date}&session=${session}`;
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      readTally<CashSnapshot>(`/api/register/cash?date=${date}&session=${session}`, session, controller.signal),
      readTally<StockSnapshot>(`/api/register/stock?date=${date}`, session, controller.signal),
    ]).then(([cash, stock]) => {
      if (!controller.signal.aborted) setReports({ date, session, cash, stock });
    });
    return () => controller.abort();
  }, [date, session]);

  const cash = ready?.cash.data;
  const cashNotes = cash?.quickCashText ? quickCashCount(cash.quickCashText).entries : [];
  const stock = ready?.stock.data?.stock;
  const products = STOCK_PRODUCTS.filter((product) => stock?.[product.key]?.today != null);
  return (
    <section className="hub-card" style={{ marginTop: 12 }} aria-labelledby="csh-history-title">
      <div className="hub-card-head">
        <h3 id="csh-history-title">🗓️ Previous tally reports</h3>
        <PrintButton area="#csh-history-print" label="🖨️ Print reports" className="hub-btn sm" disabled={!cash && !products.length} share={false} />
      </div>
      <div className="stk-row">
        <label className="stk-row">Report date <input type="date" value={date} max={businessDate(Date.now())} onChange={(event) => { if (event.target.value) setDate(event.target.value); }} /></label>
        <label className="stk-row">Session <select value={session} onChange={(event) => setSession(event.target.value === "AFTERNOON" ? "AFTERNOON" : "NIGHT")}>
          <option value="AFTERNOON">{SESSION_LABEL.AFTERNOON}</option>
          <option value="NIGHT">{SESSION_LABEL.NIGHT}</option>
        </select></label>
      </div>

      {!ready ? <p className="hub-m" role="status">Loading saved reports…</p> : (
        <div id="csh-history-print">
          <h4>{date} · {SESSION_LABEL[session]}</h4>
          <div className="csh-history-grid">
            <div>
              <h4>💵 Cash tally</h4>
              {ready.cash.error ? <p className="hub-m" role="alert">{ready.cash.error}</p> : cash ? (
                <>
                  <dl className="csh-history-metrics">
                    <div><dt>Expected at save</dt><dd>{money(cash.system)}</dd></div>
                    <div><dt>Cash counted</dt><dd>{money(cash.counted)}</dd></div>
                    <div><dt>Cash difference</dt><dd>{cash.diff === 0 ? "Matched" : `${money(Math.abs(cash.diff))} ${cash.diff > 0 ? "short" : "extra"}`}</dd></div>
                  </dl>
                  {cashNotes.length > 0 && <ul>{cashNotes.map((entry, i) => <li key={i}>{money(entry.amount)}{entry.label ? ` · ${entry.label}` : ""}</li>)}</ul>}
                  <a className="hub-btn sm pa-hide" href={`/cash?${query}#csh-report`}>📄 Full cash report</a>
                </>
              ) : <p className="hub-m">No cash tally saved for this date and session.</p>}
            </div>
            <div>
              <h4>📦 Stock tally</h4>
              {ready.stock.error ? <p className="hub-m" role="alert">{ready.stock.error}</p> : products.length ? (
                <>
                  <div className="hub-tablewrap">
                    <table className="hub-table stk-table" aria-label="Saved stock tally in kilograms">
                      <thead><tr><th scope="col">Product</th><th scope="col" className="num">Opening kg</th><th scope="col" className="num">Count kg</th><th scope="col" className="num">Stock sales kg</th><th scope="col" className="num">Report sales kg</th><th scope="col" className="num">Gap kg</th></tr></thead>
                      <tbody>{products.map((product) => {
                        const row = stock?.[product.key];
                        return <tr key={product.key}><th scope="row">{product.label}</th><td className="num">{weight(row?.yesterday)}</td><td className="num">{weight(row?.today)}</td><td className="num">{weight(row?.sale)}</td><td className="num">{weight(row?.reportSale)}</td><td className="num">{weight(row?.gap)}</td></tr>;
                      })}</tbody>
                    </table>
                  </div>
                  <a className="hub-btn sm pa-hide" href={`/stock?${query}#stock-report`}>📄 Full stock report</a>
                </>
              ) : <p className="hub-m">No stock tally saved for this date and session.</p>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
