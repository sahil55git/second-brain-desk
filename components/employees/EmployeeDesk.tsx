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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, L, rs } from "@/components/barrels/shared";
import { Dropdown, MenuBtn, MenuHead } from "@/components/barrels/Menus";
import StaffQuick from "@/components/employees/StaffQuick";
import { printArea } from "@/components/print/PrintButton";
import { downloadText } from "@/components/barrels/fleet/types";
import { businessDate } from "@/lib/register";
import { filterStaff } from "@/lib/staffRules";
import { ENTRY_GROUPS, ENTRY_ICON, ENTRY_TYPES, daysText, earnedForDays, ledgerCsv, monthLabel, monthlySalarySummary, monthsBetween, payrollSettle, periodLabel, periodQuery, TYPE_LABEL, wageAmount, type EntryType, type PayType, type Period } from "@/lib/employeeLedger";

interface Emp {
  id: string; name: string; role: string; phone: string | null; monthlySalaryInr: number; joinDate: string; active: boolean;
  payType: PayType; dailyWageInr: number | null; wageDaysThisMonth: number;
  balanceInr: number; creditInr: number; debitInr: number; earnedThisMonthInr: number; earnPostedThisMonth: boolean;
  last: { date: string; type: string; amountInr: number } | null;
}
interface Row { id: string; date: string; month: string; type: EntryType; creditInr: number; debitInr: number; mode: string | null; note: string | null; editNote: string | null; enteredBy: string | null; balanceInr: number }
interface Ev { id: string; action: string; by: string; at: string; entryId: string | null; detail: Record<string, unknown> | null }
interface LedgerData { period: Period; employee: Emp; openingInr: number; creditInr: number; debitInr: number; closingInr: number; rows: Row[]; months: string[]; events: Ev[] }
type ReportRow = Emp & { period: { openingInr: number; creditInr: number; debitInr: number; closingInr: number } };
interface PayRow { id: string; name: string; role: string; monthlySalaryInr: number; payType: PayType; dailyWageInr: number | null; wageDays: number; wageEarnedInr: number; balanceInr: number; posted: boolean; salary: ReturnType<typeof monthlySalarySummary>; carriedInr: number; cutsInr: number; advanceInr: number }

type Tab = "staff" | "ledger" | "wages" | "pay" | "report";
const abs = (n: number) => rs(Math.abs(n));
const balText = (n: number) => (n === 0 ? "₹0" : abs(n));
const balLabel = (n: number) => (n > 0 ? "We owe" : n < 0 ? "Advance with him" : "Settled");
const balCls = (n: number) => (n > 0 ? "o" : n < 0 ? "g" : "");
const todayIst = () => businessDate(Date.now());
const dmy = (d: string) => d.split("-").reverse().join("-");
/** About one month of pay (a daily-wage person: 26 working days), for the "advance too big" flag. */
const monthPay = (e: { payType: PayType; monthlySalaryInr: number; dailyWageInr: number | null }) => (e.payType === "DAILY" ? (e.dailyWageInr ?? 0) * 26 : e.monthlySalaryInr);
/** "₹15,000 a month" or "₹600 a day" */
const payText = (e: { payType: PayType; monthlySalaryInr: number; dailyWageInr: number | null }) => (e.payType === "DAILY" ? `${rs(e.dailyWageInr ?? 0)} a day` : `${rs(e.monthlySalaryInr)} a month`);
const signed = (n: number) => `${n < 0 ? "−" : ""}${balText(n)}`;
/** One line of a statement: what it is on the left, the amount on the right. */
/** True on a phone-sized screen: the ledger table then keeps four columns so it fits without sideways scrolling. */
function useNarrow() {
  const [n, setN] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 640px)");
    const f = () => setN(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return n;
}
const dm = (d: string) => d.split("-").slice(1).reverse().join("-");

/** "＋ New entry": every kind of entry, by category. */
function EntryMenu({ onPick, label = "＋ Entry ▾", className = "bd-btn primary", off }: { onPick: (type: string) => void; label?: string; className?: string; off?: boolean }) {
  if (off) return <button className={className} disabled>{label}</button>;
  return (
    <Dropdown label={label} className={className} width={300}>
      {(close) => ENTRY_GROUPS.map((g) => (
        <div key={g.title}>
          <MenuHead>{g.title}</MenuHead>
          {g.types.map((t) => <MenuBtn key={t} onClick={() => { close(); onPick(t); }}>{ENTRY_ICON[t]} {ENTRY_TYPES[t].label}</MenuBtn>)}
        </div>
      ))}
    </Dropdown>
  );
}

/** All history (the default), one month, or custom from / to dates. */
function PeriodPicker({ period, setPeriod, months }: { period: Period; setPeriod: (p: Period) => void; months: string[] }) {
  return (
    <Dropdown label={`🗓️ ${period.from || period.to ? "Custom" : periodLabel(period)} ▾`} width={220}>
      {(close) => (
        <>
          <MenuBtn onClick={() => { setPeriod({}); close(); }}>📚 All history</MenuBtn>
          <MenuBtn onClick={() => { const t = todayIst(); setPeriod({ from: `${t.slice(0, 7)}-01`, to: t }); close(); }}>📅 Custom dates…</MenuBtn>
          <MenuHead>ONE MONTH</MenuHead>
          {months.map((m) => <MenuBtn key={m} onClick={() => { setPeriod({ month: m }); close(); }}>{monthLabel(m)}</MenuBtn>)}
        </>
      )}
    </Dropdown>
  );
}
/** The two date boxes, shown only while custom dates are chosen. */
function PeriodDates({ period, setPeriod }: { period: Period; setPeriod: (p: Period) => void }) {
  if (!period.from && !period.to) return null;
  const { from, to } = period;
  // moving one end past the other brings the other along, so the range is never back to front
  return (
    <div className="emp-dates bd-noprint">
      <label>From<input type="date" value={from ?? ""} onChange={(e) => { const v = e.target.value; setPeriod({ from: v || undefined, to: v && to && v > to ? v : to }); }} /></label>
      <label>To<input type="date" value={to ?? ""} onChange={(e) => { const v = e.target.value; setPeriod({ from: v && from && v < from ? v : from, to: v || undefined }); }} /></label>
    </div>
  );
}

function Line({ k, v, cls, strong }: { k: React.ReactNode; v: React.ReactNode; cls?: string; strong?: boolean }) {
  return <div className={`emp-line${strong ? " strong" : ""}${cls ? ` ${cls}` : ""}`}><span>{k}</span><b>{v}</b></div>;
}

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
  const [period, setPeriod] = useState<Period>({}); // ledger: all history until a month or dates are chosen
  const [ledgerVersion, setLedgerVersion] = useState(0);
  const [adding, setAdding] = useState<{ emp: string; type?: string } | null>(null);
  const [newEmp, setNewEmp] = useState(false);
  const [editEmp, setEditEmp] = useState<Emp | null>(null);
  const [find, setFind] = useState("");
  const [show, setShow] = useState<"all" | "adv" | "owe">("all");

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
  const shown = useMemo(() => filterStaff(emps ?? [], find).filter((x) => (show === "adv" ? x.balanceInr < 0 : show === "owe" ? x.balanceInr > 0 : true)), [emps, find, show]);

  const tabs: [Tab, string, string, string][] = [["staff", "👥", "Staff", "ಸಿಬ್ಬಂದಿ"], ["ledger", "📒", "Ledger", "ಖಾತೆ"], ["wages", "🧑‍🏭", "Daily", "ದಿನಗೂಲಿ"], ["pay", "🗓️", "Month-end", "ಸಂಬಳ"], ["report", "📊", "Report", "ವರದಿ"]];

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
          <div className="emp-tabs bd-noprint" role="tablist">
            {tabs.map(([id, icon, en, kn]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
                <span className="ic">{icon}</span><span className="en">{en}</span><span className="kn">{kn}</span>
              </button>
            ))}
          </div>
          {err && <div className="bd-err">{err}</div>}
          {ok && <div className="bd-ok">{ok}</div>}

          {tab === "staff" && (
            <div className="bd-card emp-sum bd-noprint">
              <div><div className="l">Staff</div><div className="v">{active.length}</div></div>
              <div><div className="l">Earned this month</div><div className="v">{rs(cost)}</div></div>
              <div className="o"><div className="l">We owe staff</div><div className="v">{rs(owe)}</div></div>
              <div className="g"><div className="l">Advances with staff</div><div className="v">{rs(adv)}</div></div>
            </div>
          )}

          {emps === null && <div className="bd-m">Loading…</div>}

          {tab === "staff" && emps && (
            <>
              <StaffQuick people={emps} onSaved={(t) => { loadList(); flash(t); }} />
              <div className="bd-row bd-gap">
                <h3 style={{ margin: 0 }}>People</h3>
                <button className="bd-btn primary" style={{ marginLeft: "auto" }} onClick={() => setNewEmp(true)}>＋ New employee</button>
              </div>
              {emps.length === 0 && <div className="bd-card bd-m">No employees yet. Add the first one.</div>}
              {emps.length > 3 && <input className="emp-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="🔍 Find: name, work or phone" aria-label="Find an employee" />}
              <div className="bd-row emp-filter">
                {([["all", `All (${emps.length})`], ["adv", `Advance with him (${emps.filter((x) => x.balanceInr < 0).length})`], ["owe", `We owe (${emps.filter((x) => x.balanceInr > 0).length})`]] as ["all" | "adv" | "owe", string][]).map(([k, t]) => (
                  <button key={k} type="button" className={`bd-chip${show === k ? " on" : ""}`} onClick={() => setShow(k)}>{t}</button>
                ))}
              </div>
              {shown.length === 0 && emps.length > 0 && <div className="bd-card bd-m">No one matches.</div>}
              <div className="bd-lots">
                {shown.map((e) => (
                  <div key={e.id} className="bd-card" style={{ opacity: e.active ? 1 : 0.55 }}>
                    <div className="emp-card-top">
                      <div>
                        <button type="button" className="emp-name" onClick={() => { setWho(e.id); setTab("ledger"); }}>{e.name}</button>
                        <div className="bd-m small">{e.role} · {payText(e)}{e.payType === "DAILY" ? ` · ${daysText(e.wageDaysThisMonth || 0)} this month` : ""}{!e.active ? " · left" : ""}</div>
                      </div>
                      <div className={`emp-bal ${balCls(e.balanceInr)}`}><div className="v">{balText(e.balanceInr)}</div><div className="l">{balLabel(e.balanceInr)}</div></div>
                    </div>
                    <div className="bd-m small" style={{ marginTop: 6 }}>{e.last ? `Last: ${dmy(e.last.date)} · ${TYPE_LABEL[e.last.type as EntryType] ?? e.last.type} ${rs(e.last.amountInr)}` : "No entries yet"}</div>
                    <div className="emp-actions">
                      <button className="bd-btn" onClick={() => { setWho(e.id); setTab("ledger"); }}>📒 Ledger</button>
                      <button className="bd-btn" disabled={!e.active} onClick={() => { setWho(e.id); setAdding({ emp: e.id, type: "ADV" }); }}>💸 Advance</button>
                      <button className="bd-btn" disabled={!e.active} onClick={() => { setWho(e.id); setAdding({ emp: e.id, type: "PAY" }); }}>💵 Paid</button>
                      <EntryMenu label="＋ ▾" off={!e.active} onPick={(type) => { setWho(e.id); setAdding({ emp: e.id, type }); }} className="bd-btn sq" />
                      <button className="bd-btn sq" onClick={() => setEditEmp(e)} aria-label={`Edit ${e.name}`}>✎</button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "ledger" && emps && (
            <LedgerView key={ledgerVersion} emps={emps} who={who ?? emps[0]?.id ?? null} setWho={setWho} period={period} setPeriod={setPeriod} onAdd={(emp, type) => setAdding({ emp, type })} onEdit={setEditEmp} onChanged={() => loadList()} flash={flash} />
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
function LedgerView({ emps, who, setWho, period, setPeriod, onAdd, onEdit, onChanged, flash }: {
  emps: Emp[]; who: string | null; setWho: (id: string) => void; period: Period; setPeriod: (p: Period) => void;
  onAdd: (emp: string, type?: string) => void; onEdit: (e: Emp) => void; onChanged: () => void; flash: (t: string) => void;
}) {
  const narrow = useNarrow();
  const [d, setD] = useState<LedgerData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fix, setFix] = useState<{ row: Row; mode: "edit" | "delete" } | null>(null);
  const [showHist, setShowHist] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!who) return;
    const mine = ++seq.current; // a slow earlier answer must not replace a newer one
    try {
      const j = await api<LedgerData>(`/api/employees/${who}${periodQuery(period)}`);
      if (mine !== seq.current) return;
      setD(j);
      setErr(null);
    } catch (e) {
      if (mine === seq.current) setErr(e instanceof Error ? e.message : "Could not load.");
    }
  }, [who, period]);
  useEffect(() => { load(); }, [load]);
  if (!who) return <div className="bd-card bd-m">Add an employee first.</div>;
  const e = d?.employee;
  const salary = e?.payType === "MONTHLY" && d?.period.month && d.period.month >= e.joinDate.slice(0, 7)
    ? monthlySalarySummary(d.openingInr, d.rows, e.monthlySalaryInr)
    : null;
  const refresh = () => { load(); onChanged(); };
  return (
    <div className="bd-card emp-ledger" id="emp-print">
      <div className="emp-people bd-noprint" role="tablist" aria-label="Choose employee">
        {emps.filter((x) => x.active).map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === who} className={`emp-pchip${x.id === who ? " on" : ""}`} onClick={() => setWho(x.id)}>
            <b>{x.name}</b>
            <span className={x.balanceInr < 0 ? "g" : x.balanceInr > 0 ? "o" : ""}>{x.balanceInr === 0 ? "settled" : `${x.balanceInr < 0 ? "adv " : "owe "}${balText(x.balanceInr)}`}</span>
          </button>
        ))}
        {emps.some((x) => !x.active) && (
          <Dropdown label="Left ▾" className="emp-pchip" width={240}>
            {(close) => emps.filter((x) => !x.active).map((x) => <MenuBtn key={x.id} onClick={() => { setWho(x.id); close(); }}>{x.name} <span className="bd-m small">· {signed(x.balanceInr)}</span></MenuBtn>)}
          </Dropdown>
        )}
      </div>
      <div className="emp-pick bd-noprint">
        <PeriodPicker period={period} setPeriod={setPeriod} months={d?.months ?? []} />
        <ShareButton area="#emp-print" className="bd-btn" title={`Ledger ${e?.name ?? ""} ${d ? periodLabel(d.period) : ""}`.trim()} url={false} />
        <Dropdown label="⋯ More ▾" className="bd-btn" width={250}>
          {(close) => (
            <>
              <MenuHead>PRINT</MenuHead>
              <MenuBtn onClick={() => { close(); printArea("#emp-print"); }}>📄 Ledger statement (A4)</MenuBtn>
              <MenuHead>EXPORT</MenuHead>
              <MenuBtn off={!d} onClick={() => { close(); if (d && e) downloadText(`ledger-${e.name}-${periodLabel(d.period).replace(/ /g, "-")}.csv`, "﻿" + ledgerCsv(e.name, periodLabel(d.period), d.openingInr, d.rows)); }}>📊 Excel file (CSV)</MenuBtn>
              <MenuHead>THIS PERSON</MenuHead>
              <MenuBtn off={!e} onClick={() => { close(); const x = emps.find((y) => y.id === who); if (x) onEdit(x); }}>✎ Edit details</MenuBtn>
              <MenuBtn onClick={() => { close(); setShowHist(true); }}>🕘 Show history</MenuBtn>
            </>
          )}
        </Dropdown>
      </div>
      <PeriodDates period={period} setPeriod={setPeriod} />
      <div className="emp-quick bd-noprint">
        <button className="bd-btn primary" onClick={() => onAdd(who, "ADV")}>💸 Advance</button>
        <button className="bd-btn primary" onClick={() => onAdd(who, "PAY")}>💵 Paid</button>
        <button className="bd-btn primary" onClick={() => onAdd(who, "CUT")}>➖ Deduct</button>
        <EntryMenu label="＋ Other ▾" className="bd-btn" onPick={(type) => onAdd(who, type)} />
      </div>
      {err && <div className="bd-err">{err}</div>}
      {e && d && (
        <>
          <h2 style={{ margin: "4px 0 0" }}>{e.name}</h2>
          <div className="bd-m small">{e.role} · {payText(e)} · joined {dmy(e.joinDate)} · statement: {periodLabel(d.period)}</div>

          <h3 className="emp-h">1 · Balance{d.period.month ? " for the month" : d.period.from || d.period.to ? " for these dates" : ""}</h3>
          <div className="emp-box">
            <Line k="Opening balance" v={signed(d.openingInr)} />
            <Line k="＋ Earned" v={rs(d.creditInr)} cls="g" />
            <Line k="− Paid / deducted" v={rs(d.debitInr)} cls="r" />
            <Line k={<>＝ Closing · {balLabel(d.closingInr)}</>} v={balText(d.closingInr)} cls={balCls(d.closingInr)} strong />
          </div>
          <div className="bd-m small">Balance = earned − paid − deducted. “We owe”: the shop owes the person. “Advance with him”: the person holds money not yet earned.</div>

          {salary && (
            <>
              <h3 className="emp-h">2 · This month&apos;s salary</h3>
              <div className="emp-box">
                <Line k={salary.posted ? "Salary posted" : "Expected salary (not posted yet)"} v={rs(salary.salaryInr)} />
                <Line k="Advances given this month" v={rs(salary.advancesInr)} />
                <Line k="Payments this month" v={rs(salary.paidInr)} />
                <Line k="Deductions this month" v={rs(salary.deductionsInr)} />
                {!salary.posted && <Line k={<>After the salary is posted · {balLabel(salary.closingInr)}</>} v={balText(salary.closingInr)} cls={balCls(salary.closingInr)} strong />}
              </div>
              {!salary.posted && <div className="bd-m small">Month-end salary posts the earned salary and takes the advance off. The last line shows where the balance will land then.</div>}
            </>
          )}

          <h3 className="emp-h">{salary ? "3" : "2"} · Entries <span className="bd-m small">({d.rows.length})</span></h3>
          <div className="bd-tablewrap">
            <table className="bd-table emp-tbl">
              <thead>
                <tr>
                  <th>Date</th><th>Entry{narrow ? " / note" : ""}</th>{!narrow && <th>Note</th>}
                  {narrow ? <th className="num">Amount</th> : <><th className="num">Credit · earned</th><th className="num">Debit · paid</th></>}
                  <th className="num">Balance</th><th className="bd-noprint" />
                </tr>
              </thead>
              <tbody>
                {d.rows.length === 0 && <tr><td colSpan={narrow ? 5 : 7} className="bd-m">{d.period.month ? "No entries in this month." : d.period.from || d.period.to ? "No entries between these dates." : "No entries yet."}</td></tr>}
                {d.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="nw">{!narrow ? dmy(r.date) : d.period.month ? dm(r.date) : `${dm(r.date)}-${r.date.slice(2, 4)}`}</td>
                    <td>
                      <span className={`bd-chip ${r.creditInr ? "g" : "r"}`}>{TYPE_LABEL[r.type] ?? r.type}</span>
                      {narrow && r.note && <div className="bd-m tiny">{r.note}{r.editNote ? ` ✎ ${r.editNote}` : ""}</div>}
                      <div className="bd-m tiny">{[r.mode ? `by ${r.mode.toLowerCase()}` : "", r.enteredBy ?? ""].filter(Boolean).join(" · ")}</div>
                    </td>
                    {!narrow && <td>{r.note}{r.editNote && <div className="bd-m tiny">✎ {r.editNote}</div>}</td>}
                    {narrow
                      ? <td className={`num ${r.creditInr ? "pos" : "neg"}`}>{r.creditInr ? "＋" : "−"}{rs(r.creditInr || r.debitInr)}</td>
                      : <><td className="num pos">{r.creditInr ? rs(r.creditInr) : ""}</td><td className="num neg">{r.debitInr ? rs(r.debitInr) : ""}</td></>}
                    <td className="num"><b>{signed(r.balanceInr)}</b></td>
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
  const monthly = (rows ?? []).filter((r) => r.payType !== "DAILY");
  const daily = (rows ?? []).filter((r) => r.payType === "DAILY");
  const modeSel = (r: PayRow) => (
    <select value={mode[r.id] ?? "CASH"} onChange={(e) => setMode({ ...mode, [r.id]: e.target.value })} aria-label={`Paid by, ${r.name}`}>
      <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK">Bank</option>
    </select>
  );
  return (
    <div className="bd-card">
      <div className="emp-month">
        <button className="bd-btn" onClick={() => shift(-1)} aria-label="Earlier month">◀</button>
        <h2>🗓️ {mlabel}</h2>
        <button className="bd-btn" onClick={() => shift(1)} aria-label="Later month">▶</button>
      </div>
      <div className="bd-m small">For each person: type the days present, check the amount, then Post and pay. Salary earned = monthly salary × days ÷ 30. The advance comes off in full unless you type a smaller amount to take off; the rest stays as an advance for next month. Fines already entered this month come off first.</div>
      {err && <div className="bd-err">{err}</div>}
      {rows === null && <div className="bd-m">Loading…</div>}
      <div className="emp-pgrid">
        {monthly.map((r) => {
          const c = r.posted ? { earned: r.salary.salaryInr, ...payrollSettle(0, r.salary.closingInr) } : calc(r);
          const left = -c.carryForward;
          return (
            <div key={r.id} className="emp-pcard">
              <div className="emp-card-top">
                <div><b className="nm">{r.name}</b><div className="bd-m small">{r.role} · {rs(r.monthlySalaryInr)} a month</div></div>
                {r.posted && <span className="bd-chip g">Posted ✓</span>}
              </div>
              {!r.posted && (
                <div className="emp-pin">
                  <label>Days present<input inputMode="decimal" value={days[r.id] ?? "30"} onChange={(e) => setDays({ ...days, [r.id]: e.target.value })} aria-label={`Days present for ${r.name}`} /></label>
                  {r.advanceInr > 0 && (
                    <label>Take off advance (blank = all)<input inputMode="decimal" value={takeOff[r.id] ?? ""} placeholder={String(payrollSettle(c.earned, r.carriedInr, r.cutsInr).advanceRecovered)} onChange={(e) => setTakeOff({ ...takeOff, [r.id]: e.target.value })} aria-label={`Advance to take off for ${r.name}`} /></label>
                  )}
                </div>
              )}
              <div className="emp-box">
                <Line k={r.posted ? "Salary posted" : "Salary earned"} v={rs(c.earned)} />
                {!r.posted && r.advanceInr > 0 && <Line k="Advance with him" v={rs(r.advanceInr)} />}
                {!r.posted && r.cutsInr > 0 && <Line k="Deductions this month" v={`−${rs(r.cutsInr)}`} cls="r" />}
                {r.salary.paidInr > 0 && <Line k="Already paid this month" v={rs(r.salary.paidInr)} />}
                <Line k={r.posted ? "Balance left to pay" : "To pay now"} v={rs(c.net)} strong cls="o" />
                {left > 0 && <Line k="Advance left after this" v={rs(left)} cls="g" />}
              </div>
              {!r.posted && (
                <div className="emp-pay">
                  {modeSel(r)}
                  <button className="bd-btn primary" disabled={busy === r.id || blank(r) || badCut(r)} onClick={() => post(r)}>{busy === r.id ? "…" : "Post and pay ▸"}</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {daily.length > 0 && (
        <>
          <h3 className="emp-h">🧑‍🏭 Paid by the day</h3>
          <div className="bd-m small">Their wages go in day by day (Daily tab). Here you pay whatever is still owed.</div>
          <div className="emp-pgrid">
            {daily.map((r) => (
              <div key={r.id} className="emp-pcard">
                <div className="emp-card-top">
                  <div><b className="nm">{r.name}</b><div className="bd-m small">{r.role} · {rs(r.dailyWageInr ?? 0)} a day</div></div>
                </div>
                <div className="emp-box">
                  <Line k="Days this month" v={r.wageDays} />
                  <Line k="Earned this month" v={rs(r.wageEarnedInr)} />
                  {r.balanceInr > 0 ? <Line k="Still owed" v={rs(r.balanceInr)} strong cls="o" /> : r.balanceInr < 0 ? <Line k="Advance with him" v={abs(r.balanceInr)} strong cls="g" /> : <Line k="Still owed" v="Nothing" />}
                </div>
                {r.balanceInr > 0 && (
                  <div className="emp-pay">
                    {modeSel(r)}
                    <button className="bd-btn primary" disabled={busy === r.id} onClick={() => payOwed(r)}>{busy === r.id ? "…" : `Pay ${rs(r.balanceInr)} ▸`}</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="bd-m small" style={{ marginTop: 8 }}>“Post and pay” writes “salary earned” and, if something is payable, “salary paid” into that person&apos;s ledger, once per person per month. This ledger is separate from the Cash tally: type cash salary in the Cash tally&apos;s Salary line too, as before.</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function ReportView({ emps }: { emps: Emp[] }) {
  const narrow = useNarrow(); // phone: pay and the remark go under the name so the closing balance fits
  const [period, setPeriod] = useState<Period>({});
  const [got, setGot] = useState<{ period: Period; rows: ReportRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<{ data: ReportRow[] }>(`/api/employees${periodQuery(period)}`)
      .then((j) => { if (live) { setGot({ period, rows: j.data }); setErr(null); } })
      .catch((e) => { if (live) setErr(e instanceof Error ? e.message : "Could not load."); });
    return () => { live = false; };
  }, [period, emps]);
  const thisMonth = todayIst().slice(0, 7);
  const months = monthsBetween(emps.map((e) => e.joinDate.slice(0, 7)).sort()[0] ?? thisMonth, thisMonth);
  // heading, table and file all describe the figures loaded, never a period still loading
  const rows = got?.rows ?? [];
  const label = periodLabel(got?.period ?? period);
  const ranged = !!got && !!(got.period.month || got.period.from || got.period.to);
  const sum = (k: "openingInr" | "creditInr" | "debitInr" | "closingInr") => Math.round(rows.reduce((a, e) => a + e.period[k], 0) * 100) / 100;
  const csv = () => {
    const q = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    downloadText(`employee-balances-${label.replace(/ /g, "-")}.csv`, "﻿" + [["Employee", "Role", "Pay", "Period", "Opening", "Earned", "Paid / deducted", "Closing balance"], ...rows.map((e) => [e.name, e.role, payText(e), label, e.period.openingInr, e.period.creditInr, e.period.debitInr, e.period.closingInr])].map((r) => r.map(q).join(",")).join("\r\n"));
  };
  return (
    <div className="bd-card" id="emp-report">
      <h2 style={{ margin: "0 0 2px" }}>📊 Balance of every employee</h2>
      <div className="bd-m small" style={{ marginBottom: 8 }}>{label}</div>
      <div className="emp-pick bd-noprint">
        <PeriodPicker period={period} setPeriod={setPeriod} months={months} />
        <ShareButton area="#emp-report" className="bd-btn" title={`Employee balances ${label}`} url={false} />
        <Dropdown label="🖨️ Print ▾" width={240}>
          {(close) => (
            <>
              <MenuBtn off={!got} onClick={() => { close(); printArea("#emp-report"); }}>📄 All balances (A4)</MenuBtn>
              <MenuBtn off={!got} onClick={() => { close(); csv(); }}>📊 Excel file (CSV)</MenuBtn>
            </>
          )}
        </Dropdown>
      </div>
      <PeriodDates period={period} setPeriod={setPeriod} />
      {err && <div className="bd-err">{err}</div>}
      {!got && !err && <div className="bd-m">Loading…</div>}
      {got && (
        <div className="bd-tablewrap">
          <table className={`bd-table${narrow ? " emp-tbl" : ""}`}>
            <thead><tr><th>Person</th>{!narrow && <th className="num">Pay</th>}{ranged && <th className="num">Opening</th>}<th className="num">Earned</th><th className="num">Paid</th><th className="num">{ranged ? "Closing" : "Balance"}</th>{!narrow && <th />}</tr></thead>
            <tbody>
              {rows.map((e) => {
                const bal = e.period.closingInr;
                const big = bal < 0 && -bal > monthPay(e);
                const remark = bal > 0 ? "we owe" : bal < 0 ? (big ? "🚩 advance above one month's pay" : "advance") : "settled";
                return (
                  <tr key={e.id} className={big ? "alert" : ""}>
                    <td><b>{e.name}</b>{!e.active && <span className="bd-m tiny"> · left</span>}<div className="bd-m tiny">{e.role}{narrow ? ` · ${payText(e)} · ${remark}` : ""}</div></td>
                    {!narrow && <td className="num">{payText(e)}</td>}
                    {ranged && <td className="num">{signed(e.period.openingInr)}</td>}
                    <td className="num">{rs(e.period.creditInr)}</td>
                    <td className="num">{rs(e.period.debitInr)}</td>
                    <td className="num"><b>{signed(bal)}</b></td>
                    {!narrow && <td>{remark}</td>}
                  </tr>
                );
              })}
              {rows.length > 1 && (
                <tr>
                  <td><b>Total</b></td>{!narrow && <td />}
                  {ranged && <td className="num"><b>{signed(sum("openingInr"))}</b></td>}
                  <td className="num"><b>{rs(sum("creditInr"))}</b></td><td className="num"><b>{rs(sum("debitInr"))}</b></td><td className="num"><b>{signed(sum("closingInr"))}</b></td>{!narrow && <td />}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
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
      {ENTRY_GROUPS.map((g) => (
        <div key={g.title}>
          <div className="bd-m tiny" style={{ fontWeight: 800, marginBottom: 4 }}>{g.title}</div>
          <div className="bd-row" style={{ marginTop: 0 }}>
            {g.types.map((k) => <button key={k} type="button" className={`bd-chip${type === k ? " on" : ""}`} style={{ cursor: "pointer" }} onClick={() => setType(k)}>{ENTRY_ICON[k]} {ENTRY_TYPES[k].label}</button>)}
          </div>
        </div>
      ))}
      <div className="bd-m small">{def?.help}</div>
      {type === "PAY" && Number(amt) > Math.max(0, emps.find((x) => x.id === emp)?.balanceInr ?? 0) && (
        <div className="bd-m small" style={{ color: "#b45309" }}>He is owed {rs(Math.max(0, emps.find((x) => x.id === emp)?.balanceInr ?? 0))}. The extra {rs(Number(amt) - Math.max(0, emps.find((x) => x.id === emp)?.balanceInr ?? 0))} will show as an advance. Use “Advance given” if that is what it is.</div>
      )}
      <label>Amount (₹)<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} autoFocus style={{ fontSize: 22, textAlign: "right" }} /></label>
      {(type === "ADV" || type === "PAY" || type === "CUT" || type === "BONUS") && (
        <div className="bd-row" style={{ marginTop: 0 }}>
          {[100, 500, 1000, 2000, 5000].map((n) => <button key={n} type="button" className="bd-chip" style={{ cursor: "pointer" }} onClick={() => setAmt(String(n))}>{rs(n)}</button>)}
          {type === "PAY" && (emps.find((x) => x.id === emp)?.balanceInr ?? 0) > 0 && <button type="button" className="bd-chip on" style={{ cursor: "pointer" }} onClick={() => setAmt(String(emps.find((x) => x.id === emp)?.balanceInr ?? ""))}>All owed {rs(emps.find((x) => x.id === emp)?.balanceInr ?? 0)}</button>}
        </div>
      )}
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
    phone: edit?.phone ?? "",
    join: "",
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
      if (edit) await api(`/api/employees/${edit.id}`, { method: "PATCH", json: { name: f.name, role: f.role, phone: f.phone, active: f.active, ...pay } });
      else await api("/api/employees", { method: "POST", json: { name: f.name, role: f.role, phone: f.phone, joinDate: f.join || undefined, ...pay, openingBalanceInr: Number(f.open) || 0 } });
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
      <label>Phone (optional, helps you find them)<input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      {!edit && <label>Joined on (blank = today)<input type="date" value={f.join} onChange={(e) => setF({ ...f, join: e.target.value })} /></label>}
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
