"use client";

// Employee ledger (/employees): one account per person.
//   Staff        — a card per person with the balance (who owes whom)
//   Ledger       — one person, one month: credit (earned), debit (paid), running balance
//   Daily wages  — people paid by the day: mark who worked today (full / half day), paid now or later
//   Month-end    — days present → earned, advance taken off, net payable, post and pay
//   Report       — every balance, print and Excel
// Credit = earned, debit = paid or deducted. Positive balance: the shop owes the person.
// Negative: the person holds an advance. Edits and deletes need a reason and stay in the history.
import "@/components/employees/employees.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, L, rs } from "@/components/barrels/shared";
import { Dropdown, MenuBtn, MenuHead } from "@/components/barrels/Menus";
import { LedgerView } from "@/components/employees/LedgerView";
import { ReportView } from "@/components/employees/ReportView";
import { EntryModal } from "@/components/employees/EntryForms";
import { abs, Avatar, balCls, balLabel, balText, dmy, Line, Modal, payText, type Emp } from "@/components/employees/ui";
import StaffQuick from "@/components/employees/StaffQuick";
import { filterStaff } from "@/lib/staffRules";
import { ENTRY_GROUPS, ENTRY_ICON, ENTRY_TYPES, daysText, earnedForDays, monthLabel, monthlySalarySummary, payrollSettle, TYPE_LABEL, wageAmount, type EntryType, type PayType, type Period } from "@/lib/employeeLedger";

interface PayRow { id: string; name: string; role: string; monthlySalaryInr: number; payType: PayType; dailyWageInr: number | null; wageDays: number; wageEarnedInr: number; balanceInr: number; posted: boolean; salary: ReturnType<typeof monthlySalarySummary>; carriedInr: number; cutsInr: number; advanceInr: number }

type Tab = "staff" | "ledger" | "wages" | "pay" | "report";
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
                  <div key={e.id} className="bd-card emp-person" style={{ opacity: e.active ? 1 : 0.55 }}>
                    <div className="emp-card-top">
                      <Avatar name={e.name} />
                      <div className="emp-who">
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
            <LedgerView key={ledgerVersion} emps={emps} who={who ?? emps[0]?.id ?? null} setWho={setWho} period={period} setPeriod={setPeriod} onAdd={(emp, type) => setAdding({ emp, type })} onEdit={setEditEmp} onChanged={() => loadList()} onMonthEnd={(m) => { setMonth(m); setTab("pay"); }} flash={flash} />
          )}
          {tab === "wages" && emps && <WagesView onDone={(t) => { loadList(); flash(t); }} onNew={() => setNewEmp(true)} />}
          {tab === "pay" && emps && <PayView month={month ?? ""} setMonth={setMonth} onDone={(t) => { loadList(); flash(t); }} />}
          {tab === "report" && emps && <ReportView emps={emps} onOpen={(id, p) => { setWho(id); setPeriod(p); setTab("ledger"); }} />}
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
// ---------------------------------------------------------------------------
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
