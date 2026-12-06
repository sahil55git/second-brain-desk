"use client";

// Employee ledger (/employees): one account per person.
//   Staff        — a card per person with the balance (who owes whom)
//   Ledger       — one person, one month: credit (earned), debit (paid), running balance
//   Daily wages  — people paid by the day: mark who worked today (full / half day), paid now or later
//   Month-end    — days present → earned, advance taken off, net payable, post and pay
//   Report       — every balance, print and Excel
// Credit = earned, debit = paid or deducted. Positive balance: the shop owes the person.
// Negative: the person holds an advance. Edits and deletes need a reason and stay in the history.
import ShareButton from "@/components/share/ShareButton";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, L, rs } from "@/components/barrels/shared";
import { Dropdown, MenuBtn, MenuHead } from "@/components/barrels/Menus";
import StaffQuick from "@/components/employees/StaffQuick";
import { printArea } from "@/components/print/PrintButton";
import { downloadText } from "@/components/barrels/fleet/types";
import { ENTRY_TYPES, daysText, earnedForDays, ledgerCsv, monthLabel, monthlySalarySummary, payrollSettle, TYPE_LABEL, wageAmount, type EntryType, type PayType } from "@/lib/employeeLedger";

interface Emp {
  id: string; name: string; role: string; phone: string | null; monthlySalaryInr: number; joinDate: string; active: boolean;
  payType: PayType; dailyWageInr: number | null; wageDaysThisMonth: number;
  balanceInr: number; creditInr: number; debitInr: number; earnedThisMonthInr: number; earnPostedThisMonth: boolean;
  last: { date: string; type: string; amountInr: number } | null;
}
interface Row { id: string; date: string; month: string; type: EntryType; creditInr: number; debitInr: number; mode: string | null; note: string | null; editNote: string | null; enteredBy: string | null; balanceInr: number }
interface Ev { id: string; action: string; by: string; at: string; entryId: string | null; detail: Record<string, unknown> | null }
interface LedgerData { month: string; employee: Emp; openingInr: number; creditInr: number; debitInr: number; closingInr: number; rows: Row[]; months: string[]; events: Ev[] }
interface PayRow { id: string; name: string; role: string; monthlySalaryInr: number; payType: PayType; dailyWageInr: number | null; wageDays: number; wageEarnedInr: number; balanceInr: number; posted: boolean; salary: ReturnType<typeof monthlySalarySummary>; carriedInr: number; cutsInr: number; advanceInr: number }

type Tab = "staff" | "ledger" | "wages" | "pay" | "report";
const abs = (n: number) => rs(Math.abs(n));
const balText = (n: number) => (n === 0 ? "₹0" : abs(n));
const balLabel = (n: number) => (n > 0 ? "We owe" : n < 0 ? "Advance with him" : "Settled");
const balCls = (n: number) => (n > 0 ? "o" : n < 0 ? "g" : "");
const dmy = (d: string) => d.split("-").reverse().join("-");
/** About one month of pay (a daily-wage person: 26 working days), for the "advance too big" flag. */
const monthPay = (e: { payType: PayType; monthlySalaryInr: number; dailyWageInr: number | null }) => (e.payType === "DAILY" ? (e.dailyWageInr ?? 0) * 26 : e.monthlySalaryInr);
/** "₹15,000 a month" or "₹600 a day" */
const payText = (e: { payType: PayType; monthlySalaryInr: number; dailyWageInr: number | null }) => (e.payType === "DAILY" ? `${rs(e.dailyWageInr ?? 0)} a day` : `${rs(e.monthlySalaryInr)} a month`);

export default function EmployeeDesk() {
  const [tab, setTab] = useState<Tab>("staff");
  useEffect(() => {
    if (window.location.hash === "#wages") setTab("wages");
  }, []);
  const [emps, setEmps] = useState<Emp[] | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const [adding, setAdding] = useState<{ emp: string; type?: string } | null>(null);
  const [newEmp, setNewEmp] = useState(false);
  const [editEmp, setEditEmp] = useState<Emp | null>(null);

  const loadList = useCallback(async () => {
    try {
      const j = await api<{ month: string; data: Emp[] }>("/api/employees");
      setEmps(j.data);
      setMonth((m) => m ?? j.month);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
      setEmps([]);
    }
  }, []);
  useEffect(() => { loadList(); }, [loadList]);

  const flash = (t: string) => { setOk(t); setTimeout(() => setOk(null), 4000); };
  const active = useMemo(() => (emps ?? []).filter((e) => e.active), [emps]);
  const owe = active.filter((e) => e.balanceInr > 0).reduce((a, e) => a + e.balanceInr, 0);
  const adv = -active.filter((e) => e.balanceInr < 0).reduce((a, e) => a + e.balanceInr, 0);
  const cost = active.reduce((a, e) => a + e.earnedThisMonthInr, 0);
  const forbidden = err?.includes("owner only");

  const tabs: [Tab, string, string, string][] = [["staff", "👥", "Staff", "ಸಿಬ್ಬಂದಿ"], ["ledger", "📒", "Ledger", "ಖಾತೆ"], ["wages", "🧑‍🏭", "Daily wages", "ದಿನಗೂಲಿ"], ["pay", "🗓️", "Month-end salary", "ಸಂಬಳ"], ["report", "📊", "Report", "ವರದಿ"]];

  return (
    <div className="bd-wrap" style={{ maxWidth: 1100 }}>
      <header className="bd-noprint">
        <a className="bd-m small" href="/go">← Quick links</a>
        <h1>👷 <L en="Employee ledger" kn="ನೌಕರರ ಖಾತೆ" /></h1>
      </header>

      {forbidden ? (
        <div className="bd-card"><b>The employee ledger is for the owner only.</b><div className="bd-m small">Salaries are private. Sign in as the owner to see it.</div></div>
      ) : (
        <>
          <div className="bd-steps bd-tabs bd-noprint" role="tablist">
            {tabs.map(([id, icon, en, kn]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{icon} <L en={en} kn={kn} /></button>
            ))}
          </div>
          {err && <div className="bd-err">{err}</div>}
          {ok && <div className="bd-ok">{ok}</div>}

          <div className="bd-kpis bd-noprint">
            <div className="bd-kpi"><div className="l">Staff</div><div className="v">{active.length}</div></div>
            <div className="bd-kpi"><div className="l">Earned this month</div><div className="v">{rs(cost)}</div></div>
            <div className="bd-kpi o"><div className="l">We owe staff</div><div className="v">{rs(owe)}</div></div>
            <div className="bd-kpi g"><div className="l">Staff owe us (advances)</div><div className="v">{rs(adv)}</div></div>
          </div>

          {emps === null && <div className="bd-m">Loading…</div>}

          {emps && (tab === "staff" || tab === "ledger") && <StaffQuick people={emps} onSaved={(t) => { loadList(); flash(t); }} />}

          {tab === "staff" && emps && (
            <>
              <div className="bd-row bd-gap">
                <div className="bd-m">Tap a card to open that person&apos;s ledger.</div>
                <button className="bd-btn primary" style={{ marginLeft: "auto" }} onClick={() => setNewEmp(true)}>＋ New employee</button>
              </div>
              {emps.length === 0 && <div className="bd-card bd-m">No employees yet. Add the first one.</div>}
              <div className="bd-lots">
                {emps.map((e) => (
                  <div key={e.id} className="bd-card" style={{ opacity: e.active ? 1 : 0.55 }}>
                    <div className="bd-row bd-gap">
                      <b style={{ fontSize: 17 }}>{e.name}</b>
                      <span className="bd-m small">{e.role}</span>
                      {e.payType === "DAILY" && <span className="bd-chip">Daily wage</span>}
                      {!e.active && <span className="bd-chip">Left</span>}
                      <span className={`bd-chip ${balCls(e.balanceInr)}`} style={{ marginLeft: "auto" }}>{balLabel(e.balanceInr)}</span>
                    </div>
                    <div className="bd-kpis">
                      {e.payType === "DAILY" ? (
                        <div className="bd-kpi"><div className="l">Daily wage · {daysText(e.wageDaysThisMonth || 0).replace(/^0 days?$/, "0 days")} this month</div><div className="v">{rs(e.dailyWageInr ?? 0)}</div></div>
                      ) : (
                        <div className="bd-kpi"><div className="l">Monthly salary</div><div className="v">{rs(e.monthlySalaryInr)}</div></div>
                      )}
                      <div className={`bd-kpi ${balCls(e.balanceInr)}`}><div className="l">{balLabel(e.balanceInr)}</div><div className="v">{balText(e.balanceInr)}</div></div>
                    </div>
                    <div className="bd-m small">{e.last ? `Last: ${dmy(e.last.date)} · ${TYPE_LABEL[e.last.type as EntryType] ?? e.last.type} ${rs(e.last.amountInr)}` : "No entries yet"}</div>
                    <div className="bd-row">
                      <button className="bd-btn" onClick={() => { setWho(e.id); setTab("ledger"); }}>📒 Open ledger</button>
                      <button className="bd-btn primary" disabled={!e.active} onClick={() => { setWho(e.id); setAdding({ emp: e.id }); }}>＋ Entry</button>
                      <button className="bd-btn" onClick={() => setEditEmp(e)} aria-label={`Edit ${e.name}`}>✎</button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "ledger" && emps && (
            <LedgerView key={ledgerVersion} emps={emps} who={who ?? emps[0]?.id ?? null} setWho={setWho} month={month} setMonth={setMonth} onAdd={(emp, type) => setAdding({ emp, type })} onChanged={() => loadList()} flash={flash} />
          )}
          {tab === "wages" && emps && <WagesView onDone={(t) => { loadList(); flash(t); }} onNew={() => setNewEmp(true)} />}
          {tab === "pay" && emps && <PayView month={month ?? ""} setMonth={setMonth} onDone={(t) => { loadList(); flash(t); }} />}
          {tab === "report" && emps && <ReportView emps={emps} />}
        </>
      )}

      {adding && emps && (
        <EntryModal emps={emps} init={adding} onClose={() => setAdding(null)} onSaved={(emp) => { setAdding(null); setWho(emp); setTab("ledger"); setLedgerVersion((version) => version + 1); loadList(); flash("Saved ✓"); }} />
      )}
      {newEmp && <NewEmpModal onClose={() => setNewEmp(false)} onSaved={() => { setNewEmp(false); loadList(); flash("Employee added ✓"); }} />}
      {editEmp && <NewEmpModal edit={editEmp} onClose={() => setEditEmp(null)} onSaved={() => { setEditEmp(null); loadList(); flash("Saved ✓"); }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function LedgerView({ emps, who, setWho, month, setMonth, onAdd, onChanged, flash }: {
  emps: Emp[]; who: string | null; setWho: (id: string) => void; month: string | null; setMonth: (m: string) => void;
  onAdd: (emp: string, type?: string) => void; onChanged: () => void; flash: (t: string) => void;
}) {
  const [d, setD] = useState<LedgerData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fix, setFix] = useState<{ row: Row; mode: "edit" | "delete" } | null>(null);
  const [showHist, setShowHist] = useState(false);
  const load = useCallback(async () => {
    if (!who) return;
    try {
      setD(await api<LedgerData>(`/api/employees/${who}?month=${month ?? ""}`));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, [who, month]);
  useEffect(() => { load(); }, [load]);
  if (!who) return <div className="bd-card bd-m">Add an employee first.</div>;
  const e = d?.employee;
  const salary = e?.payType === "MONTHLY" && d && d.month >= e.joinDate.slice(0, 7)
    ? monthlySalarySummary(d.openingInr, d.rows, e.monthlySalaryInr)
    : null;
  const refresh = () => { load(); onChanged(); };
  return (
    <div className="bd-card" id="emp-print">
      <div className="bd-row bd-gap bd-noprint">
        <Dropdown label={`👷 ${emps.find((x) => x.id === who)?.name ?? "Choose"} ▾`} width={260}>
          {(close) => emps.map((x) => <MenuBtn key={x.id} onClick={() => { setWho(x.id); close(); }}>{x.name} <span className="bd-m small">· {balText(x.balanceInr)}</span></MenuBtn>)}
        </Dropdown>
        <Dropdown label={`🗓️ ${d ? monthLabel(d.month) : "Month"} ▾`} width={190}>
          {(close) => (d?.months ?? []).map((m) => <MenuBtn key={m} onClick={() => { setMonth(m); close(); }}>{monthLabel(m)}</MenuBtn>)}
        </Dropdown>
        <button className="bd-btn primary" style={{ marginLeft: "auto" }} onClick={() => onAdd(who)}>＋ New entry</button>
        <ShareButton area="#emp-print" className="bd-btn" title={`Ledger ${e?.name ?? ""} ${d ? monthLabel(d.month) : ""}`.trim()} url={false} />
        <Dropdown label="🖨️ Print ▾" className="bd-btn" width={250}>
          {(close) => (
            <>
              <MenuHead>THIS PERSON</MenuHead>
              <MenuBtn onClick={() => { close(); printArea("#emp-print"); }}>📄 Ledger statement (A4)</MenuBtn>
              <MenuHead>EXPORT</MenuHead>
              <MenuBtn off={!d} onClick={() => { close(); if (d && e) downloadText(`ledger-${e.name}-${d.month}.csv`, "﻿" + ledgerCsv(e.name, d.month, d.openingInr, d.rows)); }}>📊 Excel file (CSV)</MenuBtn>
            </>
          )}
        </Dropdown>
      </div>
      {err && <div className="bd-err">{err}</div>}
      {e && d && (
        <>
          <h2 style={{ margin: "4px 0" }}>{e.name} <span className="bd-m small">· {e.role} · {payText(e)} · joined {dmy(e.joinDate)}</span></h2>
          <div className="bd-m small">Statement for {monthLabel(d.month)}</div>
          <div className="bd-kpis">
            <div className="bd-kpi"><div className="l">Opening balance</div><div className="v">{d.openingInr < 0 ? "−" : ""}{balText(d.openingInr)}</div></div>
            <div className="bd-kpi g"><div className="l">Earned (credit)</div><div className="v">{rs(d.creditInr)}</div></div>
            <div className="bd-kpi r"><div className="l">Paid / deducted (debit)</div><div className="v">{rs(d.debitInr)}</div></div>
            <div className={`bd-kpi ${balCls(d.closingInr)}`}><div className="l">Closing · {balLabel(d.closingInr)}</div><div className="v">{balText(d.closingInr)}</div></div>
          </div>
          {salary && (
            <>
              <h3>Monthly salary balance</h3>
              <div className="bd-kpis">
                <div className="bd-kpi"><div className="l">{salary.posted ? "Salary posted" : "Expected salary"}</div><div className="v">{rs(salary.salaryInr)}</div></div>
                <div className="bd-kpi"><div className="l">Advances taken this month</div><div className="v">{rs(salary.advancesInr)}</div></div>
                <div className="bd-kpi"><div className="l">Payments this month</div><div className="v">{rs(salary.paidInr)}</div></div>
                <div className="bd-kpi"><div className="l">Deductions this month</div><div className="v">{rs(salary.deductionsInr)}</div></div>
                <div className={`bd-kpi ${balCls(salary.closingInr)}`}>
                  <div className="l">{salary.closingInr < 0 ? "Advance to carry forward" : "Balance left to pay"}</div>
                  <div className="v">{balText(salary.closingInr)}</div>
                </div>
              </div>
              <p className="bd-m small">Includes the opening balance and any bonus or extra wages. {salary.posted ? "" : "Estimate uses the current monthly rate until earned salary is posted."}</p>
            </>
          )}
          <div className="bd-tablewrap">
            <table className="bd-table">
              <thead><tr><th>Date</th><th>Entry</th><th>Note</th><th className="num">Credit · earned</th><th className="num">Debit · paid</th><th className="num">Balance</th><th className="bd-noprint" /></tr></thead>
              <tbody>
                {d.rows.length === 0 && <tr><td colSpan={7} className="bd-m">No entries in this month.</td></tr>}
                {d.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{dmy(r.date)}<div className="bd-m tiny">{r.enteredBy}</div></td>
                    <td><span className="bd-chip">{TYPE_LABEL[r.type] ?? r.type}</span>{r.mode && <div className="bd-m tiny">by {r.mode.toLowerCase()}</div>}</td>
                    <td>{r.note}{r.editNote && <div className="bd-m tiny">✎ {r.editNote}</div>}</td>
                    <td className="num">{r.creditInr ? rs(r.creditInr) : ""}</td>
                    <td className="num">{r.debitInr ? rs(r.debitInr) : ""}</td>
                    <td className="num"><b>{r.balanceInr < 0 ? "−" : ""}{balText(r.balanceInr)}</b></td>
                    <td className="bd-noprint">
                      <Dropdown label="⋯" className="bd-dots" width={200}>
                        {(close) => (
                          <>
                            <MenuBtn off={r.type === "OPEN"} why="Delete and enter again" onClick={() => { close(); setFix({ row: r, mode: "edit" }); }}>✎ Edit entry</MenuBtn>
                            <MenuBtn danger onClick={() => { close(); setFix({ row: r, mode: "delete" }); }}>🗑 Delete entry</MenuBtn>
                          </>
                        )}
                      </Dropdown>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bd-m small">Balance = earned − paid − deducted. Positive: the shop owes the person. Negative: the person holds an advance. Changes need a reason and stay in the history.</div>
          <div className="bd-row bd-noprint">
            <button className="bd-btn" onClick={() => setShowHist((v) => !v)}>🕘 {showHist ? "Hide" : "Show"} history</button>
          </div>
          {showHist && (
            <ul className="bd-events bd-noprint">
              {d.events.map((x) => (
                <li key={x.id}><b>{x.action}</b> · {x.by} · {new Date(x.at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}{x.detail ? <code>{JSON.stringify(x.detail)}</code> : null}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {fix && who && <FixModal empId={who} fix={fix} onClose={() => setFix(null)} onDone={() => { setFix(null); refresh(); flash(fix.mode === "edit" ? "Changed and logged in the history ✓" : "Deleted and logged in the history ✓"); }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function PayView({ month, setMonth, onDone }: { month: string; setMonth: (m: string) => void; onDone: (t: string) => void }) {
  const [payroll, setPayroll] = useState<{ month: string; data: PayRow[] } | null>(null);
  const rows = payroll?.month === month ? payroll.data : null;
  const [days, setDays] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<Record<string, string>>({});
  const [takeOff, setTakeOff] = useState<Record<string, string>>({}); // advance to take off: blank = all of it
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const mlabel = month ? monthLabel(month) : "";
  const load = useCallback(async () => {
    try {
      const j = await api<{ month: string; data: PayRow[] }>(`/api/employees/payroll?month=${month}`);
      setPayroll(j);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, [month]);
  useEffect(() => { if (month) load(); }, [load, month]);
  const calc = (r: PayRow) => {
    const d = Number(days[r.id] ?? 30);
    const earned = earnedForDays(r.monthlySalaryInr, Number.isFinite(d) ? d : 0);
    return { earned, ...payrollSettle(earned, r.carriedInr, r.cutsInr, cutOf(r)) };
  };
  const cutOf = (r: PayRow) => { const t = (takeOff[r.id] ?? "").trim(); return t === "" ? null : Number(t); };
  const blank = (r: PayRow) => (days[r.id] ?? "30").trim() === "" || !Number.isFinite(Number(days[r.id] ?? 30));
  const badCut = (r: PayRow) => { const c = cutOf(r); return c != null && (!Number.isFinite(c) || c < 0); };
  const post = async (r: PayRow) => {
    setBusy(r.id);
    try {
      const result = await api<{ done: unknown[]; skipped: { reason: string }[] }>("/api/employees/payroll", { method: "POST", json: { month, rows: [{ employeeId: r.id, days: Number(days[r.id] ?? 30), mode: mode[r.id] || "CASH", advanceCutInr: cutOf(r) ?? undefined }] } });
      if (!result.done.length) throw new Error(result.skipped[0]?.reason ?? "Salary was not posted.");
      onDone(`${r.name}: ${mlabel} salary posted ✓`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not post.");
    } finally {
      setBusy(null);
    }
  };
  const payOwed = async (r: PayRow) => {
    setBusy(r.id);
    try {
      await api(`/api/employees/${r.id}/entries`, { method: "POST", json: { type: "PAY", amountInr: r.balanceInr, mode: mode[r.id] || "CASH", note: `Wages paid, ${mlabel}` } });
      onDone(`${r.name}: ${rs(r.balanceInr)} wages paid ✓`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(null);
    }
  };
  const [y, m] = month ? month.split("-").map(Number) : [0, 0];
  const shift = (n: number) => { const dt = new Date(Date.UTC(y, m - 1 + n, 1)); setDays({}); setMonth(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`); };
  return (
    <div className="bd-card">
      <div className="bd-row bd-gap">
        <button className="bd-btn" onClick={() => shift(-1)}>◀</button>
        <h2 style={{ margin: 0 }}>🗓️ Month-end salary — {mlabel}</h2>
        <button className="bd-btn" onClick={() => shift(1)}>▶</button>
      </div>
      <div className="bd-m small">Type days present. Earned = monthly salary × days ÷ 30. Balance includes earlier balances, recorded advances, payments, deductions and extras through the selected month. The advance comes off in full unless you type a smaller amount in “Take off advance”; what is not taken off stays as an advance for next month. Fines and absent-day deductions already entered this month come off first.</div>
      {err && <div className="bd-err">{err}</div>}
      <div className="bd-tablewrap">
        <table className="bd-table">
          <thead><tr><th>Person</th><th className="num">Salary</th><th>Days</th><th className="num">Earned</th><th className="num">Advance with him</th><th className="num">Take off advance</th><th className="num">Advances this month</th><th className="num">Payments this month</th><th className="num">Balance left to pay</th><th>Paid by</th><th /></tr></thead>
          <tbody>
            {(rows ?? []).filter((r) => r.payType !== "DAILY").map((r) => {
              const c = r.posted ? { earned: r.salary.salaryInr, ...payrollSettle(0, r.salary.closingInr) } : calc(r);
              return (
                <tr key={r.id}>
                  <td><b>{r.name}</b><div className="bd-m tiny">{r.role}</div></td>
                  <td className="num">{rs(r.monthlySalaryInr)}</td>
                  <td><input className="bd-n" style={{ width: 64 }} inputMode="decimal" disabled={r.posted} value={days[r.id] ?? "30"} onChange={(e) => setDays({ ...days, [r.id]: e.target.value })} aria-label={`Days present for ${r.name}`} /></td>
                  <td className="num">{rs(c.earned)}</td>
                  <td className="num">{r.posted ? "—" : r.advanceInr > 0 ? rs(r.advanceInr) : "—"}{!r.posted && r.cutsInr > 0 && <div className="bd-m tiny">deductions {rs(r.cutsInr)}</div>}</td>
                  <td className="num">
                    {r.posted || r.advanceInr <= 0 ? "—" : (
                      <>
                        <input className="bd-n" style={{ width: 84 }} inputMode="decimal" value={takeOff[r.id] ?? ""} placeholder={String(payrollSettle(c.earned, r.carriedInr, r.cutsInr).advanceRecovered)} onChange={(e) => setTakeOff({ ...takeOff, [r.id]: e.target.value })} aria-label={`Advance to take off for ${r.name}`} />
                        <div className="bd-m tiny">blank = all</div>
                      </>
                    )}
                  </td>
                  <td className="num">{rs(r.salary.advancesInr)}</td>
                  <td className="num">{rs(r.salary.paidInr)}</td>
                  <td className="num"><b>{rs(c.net)}</b>{c.carryForward < 0 && <div className="bd-m tiny">advance left {abs(c.carryForward)}</div>}{!r.posted && c.carryForward === 0 && c.advanceLeft > 0 && <div className="bd-m tiny">advance left {rs(c.advanceLeft)}</div>}</td>
                  <td>
                    <select value={mode[r.id] ?? "CASH"} disabled={r.posted} onChange={(e) => setMode({ ...mode, [r.id]: e.target.value })} aria-label="Paid by">
                      <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option>
                    </select>
                  </td>
                  <td>{r.posted ? <span className="bd-chip g">Posted ✓</span> : <button className="bd-btn primary" disabled={busy === r.id || blank(r) || badCut(r)} onClick={() => post(r)}>{busy === r.id ? "…" : "Post and pay ▸"}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(rows ?? []).some((r) => r.payType === "DAILY") && (
        <>
          <h3 style={{ margin: "10px 0 4px" }}>🧑‍🏭 Paid by the day</h3>
          <div className="bd-m small">Their wages go in day by day (Daily wages tab). Here you pay whatever is still owed.</div>
          <div className="bd-tablewrap">
            <table className="bd-table">
              <thead><tr><th>Person</th><th className="num">Daily wage</th><th className="num">Days this month</th><th className="num">Earned this month</th><th className="num">Still owed</th><th>Paid by</th><th /></tr></thead>
              <tbody>
                {(rows ?? []).filter((r) => r.payType === "DAILY").map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.name}</b><div className="bd-m tiny">{r.role}</div></td>
                    <td className="num">{rs(r.dailyWageInr ?? 0)}</td>
                    <td className="num">{r.wageDays}</td>
                    <td className="num">{rs(r.wageEarnedInr)}</td>
                    <td className="num"><b>{r.balanceInr > 0 ? rs(r.balanceInr) : "—"}</b>{r.balanceInr < 0 && <div className="bd-m tiny">advance {abs(r.balanceInr)}</div>}</td>
                    <td>
                      <select value={mode[r.id] ?? "CASH"} disabled={r.balanceInr <= 0} onChange={(e) => setMode({ ...mode, [r.id]: e.target.value })} aria-label="Paid by">
                        <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option>
                      </select>
                    </td>
                    <td>{r.balanceInr > 0 ? <button className="bd-btn primary" disabled={busy === r.id} onClick={() => payOwed(r)}>{busy === r.id ? "…" : `Pay ${rs(r.balanceInr)} ▸`}</button> : <span className="bd-chip g">Nothing owed</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="bd-m small">“Post and pay” writes “salary earned” and, if something is payable, “salary paid” into that person&apos;s ledger. Once per person per month. This ledger is separate from the Cash tally: type cash salary in the Cash tally&apos;s Salary line too, as before.</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function ReportView({ emps }: { emps: Emp[] }) {
  const csv = () => downloadText("employee-balances.csv", "﻿" + ["Employee,Role,Pay,Earned (total),Paid (total),Balance", ...emps.map((e) => [e.name, e.role, payText(e).replace(/,/g, ""), e.creditInr, e.debitInr, e.balanceInr].join(","))].join("\r\n"));
  return (
    <div className="bd-card" id="emp-report">
      <div className="bd-row bd-gap">
        <h2 style={{ margin: 0 }}>📊 Balance of every employee</h2>
        <span className="bd-noprint" style={{ marginLeft: "auto", display: "inline-flex", gap: 8 }}>
          <ShareButton area="#emp-report" className="bd-btn" title="Employee balances" url={false} />
          <Dropdown label="🖨️ Print and export ▾" width={240}>
            {(close) => (
              <>
                <MenuBtn onClick={() => { close(); printArea("#emp-report"); }}>📄 All balances (A4)</MenuBtn>
                <MenuBtn onClick={() => { close(); csv(); }}>📊 Excel file (CSV)</MenuBtn>
              </>
            )}
          </Dropdown>
        </span>
      </div>
      <div className="bd-tablewrap">
        <table className="bd-table">
          <thead><tr><th>Person</th><th className="num">Pay</th><th className="num">Earned</th><th className="num">Paid</th><th className="num">Balance</th><th /></tr></thead>
          <tbody>
            {emps.map((e) => (
              <tr key={e.id} className={e.balanceInr < 0 && -e.balanceInr > monthPay(e) ? "alert" : ""}>
                <td><b>{e.name}</b>{!e.active && <span className="bd-m tiny"> · left</span>}<div className="bd-m tiny">{e.role}</div></td>
                <td className="num">{payText(e)}</td>
                <td className="num">{rs(e.creditInr)}</td>
                <td className="num">{rs(e.debitInr)}</td>
                <td className="num"><b>{e.balanceInr < 0 ? "−" : ""}{balText(e.balanceInr)}</b></td>
                <td>{e.balanceInr > 0 ? "we owe" : e.balanceInr < 0 ? (-e.balanceInr > monthPay(e) ? "🚩 advance above one month's pay" : "advance") : "settled"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="bd-modalback" onClick={onClose}>
      <div className="bd-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

function EntryModal({ emps, init, onClose, onSaved }: { emps: Emp[]; init: { emp: string; type?: string }; onClose: () => void; onSaved: (emp: string) => void }) {
  const [emp, setEmp] = useState(init.emp);
  const [type, setType] = useState<string>(init.type ?? "ADV");
  const [amt, setAmt] = useState("");
  const [mode, setMode] = useState("CASH");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const def = ENTRY_TYPES[type as keyof typeof ENTRY_TYPES];
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/employees/${emp}/entries`, { method: "POST", json: { type, amountInr: Number(amt), mode, note, date: date || undefined } });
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
      <div className="bd-row">
        {Object.entries(ENTRY_TYPES).map(([k, v]) => <button key={k} type="button" className={`bd-chip${type === k ? " on" : ""}`} style={{ cursor: "pointer" }} onClick={() => setType(k)}>{v.label}</button>)}
      </div>
      <div className="bd-m small">{def?.help}</div>
      {type === "PAY" && Number(amt) > Math.max(0, emps.find((x) => x.id === emp)?.balanceInr ?? 0) && (
        <div className="bd-m small" style={{ color: "#b45309" }}>He is owed {rs(Math.max(0, emps.find((x) => x.id === emp)?.balanceInr ?? 0))}. The extra {rs(Number(amt) - Math.max(0, emps.find((x) => x.id === emp)?.balanceInr ?? 0))} will show as an advance. Use “Advance given” if that is what it is.</div>
      )}
      <label>Amount (₹)<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} autoFocus style={{ fontSize: 22, textAlign: "right" }} /></label>
      {def?.moves && <label>Paid by<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option></select></label>}
      <label>Date (blank = today)<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Diwali advance, 2 days absent" /></label>
      {err && <div className="bd-err">{err}</div>}
      <div className="bd-row"><button className="bd-btn" disabled={busy} onClick={onClose}>Cancel</button><button className="bd-btn primary" disabled={busy || !(Number(amt) > 0)} onClick={save}>{busy ? "…" : "Save entry"}</button></div>
    </Modal>
  );
}

function FixModal({ empId, fix, onClose, onDone }: { empId: string; fix: { row: Row; mode: "edit" | "delete" }; onClose: () => void; onDone: () => void }) {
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
    <Modal title={`${fix.mode === "edit" ? "Edit" : "Delete"} entry — ${TYPE_LABEL[r.type]}`} onClose={() => !busy && onClose()}>
      <p className="bd-m">{fix.mode === "edit" ? `Saved now: ${rs(r.creditInr || r.debitInr)}. Type the correct amount and say why.` : `Removes “${r.note ?? TYPE_LABEL[r.type]}” (${rs(r.creditInr || r.debitInr)}) from the ledger. It stays in the history.`}</p>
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

function NewEmpModal({ edit, onClose, onSaved }: { edit?: Emp; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: edit?.name ?? "",
    role: edit?.role ?? "",
    pay: (edit?.payType ?? "MONTHLY") as PayType,
    sal: edit && edit.monthlySalaryInr ? String(edit.monthlySalaryInr) : "",
    day: edit?.dailyWageInr ? String(edit.dailyWageInr) : "",
    open: "",
    active: edit?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const daily = f.pay === "DAILY";
  const okPay = daily ? Number(f.day) > 0 : Number(f.sal) > 0;
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const pay = daily ? { payType: "DAILY", dailyWageInr: Number(f.day), ...(edit ? { monthlySalaryInr: 0 } : {}) } : { payType: "MONTHLY", monthlySalaryInr: Number(f.sal) };
      if (edit) await api(`/api/employees/${edit.id}`, { method: "PATCH", json: { name: f.name, role: f.role, active: f.active, ...pay } });
      else await api("/api/employees", { method: "POST", json: { name: f.name, role: f.role, ...pay, openingBalanceInr: Number(f.open) || 0 } });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={edit ? `Edit ${edit.name}` : "New employee"} onClose={() => !busy && onClose()}>
      <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></label>
      <label>Work (counter, crushing, hamali, driver…)<input value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></label>
      <div className="bd-row" role="radiogroup" aria-label="How this person is paid">
        <button type="button" role="radio" aria-checked={!daily} className={`bd-chip${!daily ? " on" : ""}`} style={{ cursor: "pointer" }} onClick={() => setF({ ...f, pay: "MONTHLY" })}>📅 Monthly salary</button>
        <button type="button" role="radio" aria-checked={daily} className={`bd-chip${daily ? " on" : ""}`} style={{ cursor: "pointer" }} onClick={() => setF({ ...f, pay: "DAILY" })}>🧑‍🏭 Daily wage (ದಿನಗೂಲಿ)</button>
      </div>
      {daily ? (
        <label>Wage for one full day (₹)<input inputMode="numeric" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} placeholder="e.g. 600" /></label>
      ) : (
        <label>Monthly salary (₹)<input inputMode="numeric" value={f.sal} onChange={(e) => setF({ ...f, sal: e.target.value })} /></label>
      )}
      {!edit && <label>Opening balance (₹, optional) — an advance already given is a minus number<input inputMode="numeric" value={f.open} onChange={(e) => setF({ ...f, open: e.target.value })} placeholder="0" /></label>}
      {edit && <label className="bd-row" style={{ gap: 8 }}><input type="checkbox" checked={!f.active} onChange={(e) => setF({ ...f, active: !e.target.checked })} style={{ width: "auto" }} /> Has left (keeps the ledger, hides from new entries)</label>}
      {err && <div className="bd-err">{err}</div>}
      <div className="bd-row"><button className="bd-btn" disabled={busy} onClick={onClose}>Cancel</button><button className="bd-btn primary" disabled={busy || !f.name.trim() || !okPay} onClick={save}>{busy ? "…" : edit ? "Save" : "Add employee"}</button></div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
interface WageRow { id: string; name: string; role: string; payType: PayType; dailyWageInr: number | null; balanceInr: number; entered: { days: number; amountInr: number } | null }
const DAY_CHOICES: [number, string][] = [[1, "Full day"], [0.5, "Half day"], [0, "Absent"]];

function WagesView({ onDone, onNew }: { onDone: (t: string) => void; onNew: () => void }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<WageRow[] | null>(null);
  const [days, setDays] = useState<Record<string, string>>({});
  const [rate, setRate] = useState<Record<string, string>>({});
  const [paid, setPaid] = useState(true);
  const [mode, setMode] = useState("CASH");
  const [also, setAlso] = useState<string[]>([]); // monthly staff who did a paid extra day
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const j = await api<{ date: string; data: WageRow[] }>(`/api/employees/wages?date=${date}`);
      setRows(j.data);
      // days worked from Attendance (present = 1, half day = ½, absent = 0), when it was marked
      const at = await fetch(`/api/attendance?date=${date}`).then((r) => r.json()).catch(() => null);
      const marked = ((at?.data || []) as { id: string; att: { status: string } | null }[]).filter((x) => x.att);
      if (marked.length) setDays((d) => ({ ...Object.fromEntries(marked.map((x) => [x.id, x.att!.status === "P" ? "1" : x.att!.status === "H" ? "0.5" : "0"])), ...d }));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, [date]);
  useEffect(() => { setDays({}); setRate({}); load(); }, [load]);
  const daily = (rows ?? []).filter((r) => r.payType === "DAILY" || also.includes(r.id));
  const others = (rows ?? []).filter((r) => r.payType !== "DAILY" && !also.includes(r.id));
  const dOf = (r: WageRow) => (r.entered ? 0 : Number(days[r.id] ?? (r.payType === "DAILY" ? 1 : 0)));
  const rOf = (r: WageRow) => Number(rate[r.id] ?? r.dailyWageInr ?? 0);
  const todo = daily.filter((r) => !r.entered && dOf(r) > 0);
  const total = todo.reduce((a, r) => a + wageAmount(dOf(r), rOf(r)), 0);
  const missingRate = todo.some((r) => !(rOf(r) > 0));
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const j = await api<{ done: { name: string }[]; skipped: { name?: string; reason: string }[] }>("/api/employees/wages", { method: "POST", json: { date, rows: todo.map((r) => ({ employeeId: r.id, days: dOf(r), rateInr: rOf(r), paidNow: paid, mode })) } });
      onDone(`Wages for ${dmy(date)} saved for ${j.done.length} ${j.done.length === 1 ? "person" : "people"}${paid ? " and marked paid" : ""} ✓${j.skipped.length ? ` · skipped: ${j.skipped.map((x) => `${x.name ?? "?"} (${x.reason})`).join(", ")}` : ""}`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bd-card">
      <div className="bd-row bd-gap">
        <h2 style={{ margin: 0 }}>🧑‍🏭 <L en="Daily wages" kn="ದಿನಗೂಲಿ" /></h2>
        <label className="bd-row" style={{ gap: 6, marginLeft: "auto" }}>Day <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      </div>
      <div className="bd-m small">Tap who worked: full day, half day or absent. Wage = days × daily wage. Saving twice never doubles a day.</div>
      {err && <div className="bd-err">{err}</div>}
      {rows === null && <div className="bd-m">Loading…</div>}
      {rows && daily.length === 0 && (
        <div className="bd-m">No one is paid by the day yet. <button className="bd-linkbtn" onClick={onNew}>＋ Add a daily-wage worker</button> or edit a person (✎ on the Staff tab) and choose Daily wage.</div>
      )}
      <div className="emp-wages">
        {daily.map((r) => {
          const d = dOf(r);
          return (
            <div key={r.id} className={`emp-wrow${r.entered ? " done" : d > 0 ? " on" : ""}`}>
              <div className="emp-wwho"><b>{r.name}</b><small>{r.role}{r.payType !== "DAILY" ? " · extra day" : ""}</small></div>
              {r.entered ? (
                <div className="emp-wdone">✓ Entered: {daysText(r.entered.days)} · {rs(r.entered.amountInr)}</div>
              ) : (
                <>
                  <div className="emp-wdays" role="radiogroup" aria-label={`Days worked by ${r.name}`}>
                    {DAY_CHOICES.map(([n, t]) => (
                      <button key={n} type="button" role="radio" aria-checked={d === n} className={`bd-chip${d === n ? " on" : ""}`} onClick={() => setDays({ ...days, [r.id]: String(n) })}>{t}</button>
                    ))}
                    <input className="bd-n" inputMode="decimal" aria-label={`Days for ${r.name}`} value={days[r.id] ?? String(d)} onChange={(e) => setDays({ ...days, [r.id]: e.target.value })} style={{ width: 56 }} />
                  </div>
                  <label className="emp-wrate">₹/day<input inputMode="numeric" value={rate[r.id] ?? String(r.dailyWageInr ?? "")} onChange={(e) => setRate({ ...rate, [r.id]: e.target.value })} style={{ width: 80 }} /></label>
                  <div className="emp-wamt">{d > 0 ? rs(wageAmount(d, rOf(r))) : "—"}</div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {others.length > 0 && (
        <details className="bd-m small" style={{ marginTop: 6 }}>
          <summary>＋ A monthly-salary person also worked a paid extra day</summary>
          <div className="bd-row" style={{ marginTop: 6 }}>
            {others.map((r) => <button key={r.id} className="bd-btn" onClick={() => { setAlso([...also, r.id]); setDays({ ...days, [r.id]: "1" }); }}>{r.name}</button>)}
          </div>
        </details>
      )}
      {daily.length > 0 && (
        <div className="emp-wfoot">
          <label className="bd-row" style={{ gap: 6 }}><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} style={{ width: "auto" }} /> Paid today</label>
          {paid && <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Paid by"><option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option></select>}
          <span className="emp-wtot">{todo.length} {todo.length === 1 ? "person" : "people"} · <b>{rs(total)}</b></span>
          <button className="bd-btn primary" disabled={busy || !todo.length || missingRate} onClick={save}>{busy ? "…" : `Save wages for ${dmy(date)}`}</button>
        </div>
      )}
      {missingRate && <div className="bd-err">Type the daily wage for everyone marked as worked.</div>}
      <div className="bd-m small">{paid ? "Paid today: each wage is entered as earned and paid, so the balance does not change." : "Not paid yet: the wages add to what you owe; pay it later from Month-end salary or ＋ Entry."} Type cash wages in the Cash tally&apos;s Salary line too, as before.</div>
    </div>
  );
}
