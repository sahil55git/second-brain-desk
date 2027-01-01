"use client";

// Add one ledger entry, and change or delete one (both need a reason and stay in the history).
import { useState } from "react";
import { api, rs } from "@/components/barrels/shared";
import { balText, Modal, todayIst, type Emp, type Row } from "@/components/employees/ui";
import { ENTRY_GROUPS, ENTRY_ICON, ENTRY_TYPES, TYPE_LABEL, type EntryType } from "@/lib/employeeLedger";

const SHORT: Record<string, string> = { EARN: "Salary earned", WAGE: "Daily wages", BONUS: "Bonus", ADV: "Advance", PAY: "Salary paid", CUT: "Deduction" };
const TONE = ["g", "r", "o"]; // earned, paid out, deducted
const words = (n: number) => (n === 0 ? "settled" : n > 0 ? `we owe ${balText(n)}` : `advance ${balText(n)}`);

export function EntryModal({ emps, init, onClose, onSaved }: { emps: Emp[]; init: { emp: string; type?: string }; onClose: () => void; onSaved: (emp: string) => void }) {
  const [emp, setEmp] = useState(init.emp);
  const [type, setType] = useState<string>(init.type ?? "ADV");
  const [amt, setAmt] = useState("");
  const [mode, setMode] = useState("CASH");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIst());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const def = ENTRY_TYPES[type as keyof typeof ENTRY_TYPES];
  const now = emps.find((x) => x.id === emp)?.balanceInr ?? 0;
  const n = Number(amt);
  const good = Number.isFinite(n) && n > 0;
  const after = Math.round((now + (def?.side === "credit" ? n : -n)) * 100) / 100;
  const owed = Math.max(0, now);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/employees/${emp}/entries`, { method: "POST", json: { type, amountInr: n, mode, note, date: date || undefined } });
      onSaved(emp);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="New entry" onClose={() => !busy && onClose()}>
      <label>Person<select value={emp} onChange={(e) => setEmp(e.target.value)}>{emps.filter((e) => e.active).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
      <div className="emp-types" role="radiogroup" aria-label="Kind of entry">
        {ENTRY_GROUPS.map((g, i) => g.types.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={type === t} className={`${TONE[i]}${type === t ? " on" : ""}`} onClick={() => setType(t)}>
            <span aria-hidden="true">{ENTRY_ICON[t]}</span>{SHORT[t]}
          </button>
        )))}
      </div>
      <div className="bd-m small">{def?.help}</div>
      <label>Amount
        <span className="emp-amt"><b aria-hidden="true">₹</b><input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} autoFocus placeholder="0" aria-label="Amount in rupees" /></span>
      </label>
      <div className="bd-row" style={{ marginTop: 0 }}>
        {[500, 1000, 2000, 5000].map((v) => <button key={v} type="button" className="bd-chip" onClick={() => setAmt(String(v))}>{rs(v)}</button>)}
        {type === "PAY" && owed > 0 && <button type="button" className="bd-chip on" onClick={() => setAmt(String(owed))}>All owed {rs(owed)}</button>}
      </div>
      <div className="emp-two">
        <label>Date<input type="date" value={date} max={todayIst()} onChange={(e) => setDate(e.target.value)} /></label>
        {def?.moves && <label>Paid by<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option></select></label>}
      </div>
      <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Diwali advance" /></label>
      {good && <div className="emp-after"><span>Now: {words(now)}</span><b>After: {words(after)}</b></div>}
      {good && type === "PAY" && n > owed && <div className="bd-m small" style={{ color: "var(--bd-o)" }}>He is owed {rs(owed)}. The extra {rs(n - owed)} will show as an advance. Use “Advance” if that is what it is.</div>}
      {err && <div className="bd-err">{err}</div>}
      <div className="bd-row"><button className="bd-btn" disabled={busy} onClick={onClose}>Cancel</button><button className="bd-btn primary" disabled={busy || !good} onClick={save}>{busy ? "…" : `Save${good ? ` ${rs(n)}` : " entry"}`}</button></div>
    </Modal>
  );
}

export function FixModal({ empId, fix, onClose, onDone }: { empId: string; fix: { row: Row; mode: "edit" | "delete" }; onClose: () => void; onDone: () => void }) {
  const r = fix.row;
  const [amt, setAmt] = useState(String(r.creditInr || r.debitInr));
  const [note, setNote] = useState(r.note ?? "");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (fix.mode === "edit") await api(`/api/employees/${empId}/entries/${r.id}`, { method: "PATCH", json: { amountInr: Number(amt), note, reason: why } });
      else await api(`/api/employees/${empId}/entries/${r.id}`, { method: "DELETE", json: { reason: why } });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`${fix.mode === "edit" ? "Edit" : "Delete"} entry — ${TYPE_LABEL[r.type as EntryType]}`} onClose={() => !busy && onClose()}>
      <p className="bd-m">{fix.mode === "edit" ? `Saved now: ${rs(r.creditInr || r.debitInr)}. Type the correct amount and say why.` : `Removes “${r.note ?? TYPE_LABEL[r.type as EntryType]}” (${rs(r.creditInr || r.debitInr)}) from the ledger. It stays in the history.`}</p>
      {fix.mode === "edit" && (
        <>
          <label>Amount (₹)<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} autoFocus style={{ fontSize: 22, textAlign: "right" }} /></label>
          <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </>
      )}
      <label>Reason (at least 3 letters)<input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. typed wrong" autoFocus={fix.mode === "delete"} /></label>
      {err && <div className="bd-err">{err}</div>}
      <div className="bd-row"><button className="bd-btn" disabled={busy} onClick={onClose}>Cancel</button><button className={`bd-btn ${fix.mode === "delete" ? "danger" : "primary"}`} disabled={busy || why.trim().length < 3} onClick={go}>{busy ? "…" : fix.mode === "edit" ? "Save change" : "Delete entry"}</button></div>
    </Modal>
  );
}

