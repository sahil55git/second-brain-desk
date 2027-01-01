"use client";

// One person's ledger: who and how much at the top, share, then every entry as a passbook (newest first).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, rs } from "@/components/barrels/shared";
import { Dropdown, MenuBtn, MenuHead } from "@/components/barrels/Menus";
import { FixModal } from "@/components/employees/EntryForms";
import { saveLedgerExcel, saveStatement, shareLedgerExcel, shareStatement, statementText } from "@/components/employees/files";
import ShareFiles from "@/components/employees/ShareFiles";
import { Avatar, balCls, balLabel, balText, BalPill, dmy, Line, Modal, monthPay, payText, PeriodDates, PeriodPicker, signed, type Emp, type Ev, type LedgerData, type Row } from "@/components/employees/ui";
import { historyLine, type HistoryKind } from "@/lib/employeeHistory";
import { daysText, ENTRY_GROUPS, ENTRY_ICON, ENTRY_TYPES, monthLabel, monthlySalarySummary, periodLabel, periodQuery, TYPE_LABEL, type EntryType, type Period } from "@/lib/employeeLedger";

const MODE: Record<string, string> = { CASH: "Cash", UPI: "UPI", BANK: "Bank" };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (d: string) => WD[new Date(`${d}T00:00:00Z`).getUTCDay()];
type Show = "all" | "credit" | "paid" | "cut";
const inShow = (r: Row, s: Show) => s === "all" || (s === "credit" ? r.creditInr > 0 : s === "cut" ? r.type === "CUT" : r.debitInr > 0 && r.type !== "CUT");

export function LedgerView({ emps, who, setWho, period, setPeriod, onAdd, onEdit, onChanged, onMonthEnd, flash }: {
  emps: Emp[]; who: string | null; setWho: (id: string) => void; period: Period; setPeriod: (p: Period) => void;
  onAdd: (emp: string, type?: string) => void; onEdit: (e: Emp) => void; onChanged: () => void; onMonthEnd: (month: string) => void; flash: (t: string) => void;
}) {
  const [d, setD] = useState<LedgerData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fix, setFix] = useState<{ row: Row; mode: "edit" | "delete" } | null>(null);
  const [hist, setHist] = useState(false);
  const [show, setShow] = useState<Show>("all");
  const [oldFirst, setOldFirst] = useState(false);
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

  const groups = useMemo(() => {
    const rows = (d?.rows ?? []).filter((r) => inShow(r, show));
    if (!oldFirst) rows.reverse();
    const out: { month: string; rows: Row[] }[] = [];
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      if (out[out.length - 1]?.month === m) out[out.length - 1].rows.push(r);
      else out.push({ month: m, rows: [r] });
    }
    return out;
  }, [d, show, oldFirst]);

  if (!who) return <div className="bd-card bd-m">Add an employee first.</div>;
  const e = d?.employee;
  const fresh = e?.id === who; // the figures on screen belong to the person chosen
  const salary = e?.payType === "MONTHLY" && d?.period.month && d.period.month >= e.joinDate.slice(0, 7) ? monthlySalarySummary(d.openingInr, d.rows, e.monthlySalaryInr) : null;
  const count = (s: Show) => (d?.rows ?? []).filter((r) => inShow(r, s)).length;
  const deleted = (d?.events ?? []).filter((x) => x.action === "VOID").length;
  const ranged = !!(d?.period.month || d?.period.from || d?.period.to);
  return (
    <div className="emp-ledger" id="emp-print">
      <div className="emp-people bd-noprint" role="tablist" aria-label="Choose employee">
        {emps.filter((x) => x.active).map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === who} className={`emp-pchip${x.id === who ? " on" : ""}`} onClick={() => setWho(x.id)}>
            <Avatar name={x.name} />
            <span className="t"><b>{x.name}</b><span className={balCls(x.balanceInr)}>{x.balanceInr === 0 ? "settled" : `${x.balanceInr < 0 ? "advance " : "owe "}${balText(x.balanceInr)}`}</span></span>
          </button>
        ))}
        {emps.some((x) => !x.active) && (
          <Dropdown label="Left ▾" className="emp-pchip" width={240}>
            {(close) => emps.filter((x) => !x.active).map((x) => <MenuBtn key={x.id} onClick={() => { setWho(x.id); close(); }}>{x.name} <span className="bd-m small">· {signed(x.balanceInr)}</span></MenuBtn>)}
          </Dropdown>
        )}
      </div>
      {err && <div className="bd-err">{err}</div>}
      {!d && !err && <div className="bd-card bd-m">Loading…</div>}
      {e && d && (
        <div style={{ opacity: fresh ? 1 : 0.5 }}>
          <section className="bd-card emp-hero">
            <div className="emp-hero-top">
              <Avatar name={e.name} big />
              <div className="emp-who">
                <h2>{e.name}</h2>
                <div className="bd-m small">{e.role} · {payText(e)}</div>
                <div className="bd-m small">Joined {dmy(e.joinDate)}{e.phone ? ` · ${e.phone}` : ""}</div>
              </div>
            </div>
            <div className={`emp-hero-bal ${balCls(d.closingInr)}`}>
              <div><span className="l">{ranged ? `Balance, ${periodLabel(d.period)}` : "Balance today"}</span><span className="v">{balText(d.closingInr)}</span></div>
              <BalPill n={d.closingInr} />
            </div>
            <div className="emp-trio">
              <div><span>Opening</span><b>{signed(d.openingInr)}</b></div>
              <div className="g"><span>Earned</span><b>{rs(d.creditInr)}</b></div>
              <div className="r"><span>Paid / cut</span><b>{rs(d.debitInr)}</b></div>
            </div>
            {d.unpostedMonths.length > 0 && (
              <div className="emp-alert bd-noprint">
                <div><b>Salary not posted: {d.unpostedMonths.slice(-3).map(monthLabel).join(", ")}{d.unpostedMonths.length > 3 ? ` and ${d.unpostedMonths.length - 3} earlier` : ""}</b><span>Until it is posted, money paid in these months shows as an advance.</span></div>
                <button type="button" className="bd-btn" onClick={() => onMonthEnd(d.unpostedMonths[0])}>Post {monthLabel(d.unpostedMonths[0])}</button>
              </div>
            )}
            {d.unpostedMonths.length === 0 && -d.closingInr > monthPay(e) && monthPay(e) > 0 && <div className="emp-alert"><div><b>🚩 The advance is more than one month&apos;s pay.</b></div></div>}
          </section>

          <div className="emp-quick bd-noprint">
            {(["ADV", "PAY", "CUT"] as const).map((t) => <button key={t} type="button" onClick={() => onAdd(who, t)}><span aria-hidden="true">{ENTRY_ICON[t]}</span>{t === "ADV" ? "Advance" : t === "PAY" ? "Pay salary" : "Deduct"}</button>)}
            <Dropdown label={<><span aria-hidden="true">＋</span>Other</>} className="" width={280}>
              {(close) => ENTRY_GROUPS.map((g) => (
                <div key={g.title}>
                  <MenuHead>{g.title}</MenuHead>
                  {g.types.map((t) => <MenuBtn key={t} onClick={() => { close(); onAdd(who, t); }}>{ENTRY_ICON[t]} {ENTRY_TYPES[t].label}</MenuBtn>)}
                </div>
              ))}
            </Dropdown>
          </div>

          <ShareFiles off={!fresh} pdf={(save) => (save ? saveStatement(d) : shareStatement(d))} excel={(save) => (save ? saveLedgerExcel(d) : shareLedgerExcel(d))} message={() => statementText(d)}>
            {(close) => (
              <>
                <MenuHead>THIS PERSON</MenuHead>
                <MenuBtn onClick={() => { close(); setHist(true); }}>🕘 History, with deleted entries</MenuBtn>
                <MenuBtn onClick={() => { close(); const x = emps.find((y) => y.id === who); if (x) onEdit(x); }}>✎ Edit details</MenuBtn>
              </>
            )}
          </ShareFiles>

          {salary && (
            <section className="bd-card">
              <h3 className="emp-sec">Salary for {monthLabel(d.period.month!)}</h3>
              <Line k={salary.posted ? "Salary posted" : "Expected salary (not posted yet)"} v={rs(salary.salaryInr)} />
              <Line k="Advances given this month" v={rs(salary.advancesInr)} />
              <Line k="Payments this month" v={rs(salary.paidInr)} />
              <Line k="Deductions this month" v={rs(salary.deductionsInr)} />
              {!salary.posted && <Line k={<>After the salary is posted · {balLabel(salary.closingInr)}</>} v={balText(salary.closingInr)} cls={balCls(salary.closingInr)} strong />}
            </section>
          )}

          <section className="bd-card emp-book">
            <div className="emp-book-head">
              <h3 className="emp-sec">Entries</h3>
              <span className="bd-noprint"><PeriodPicker period={period} setPeriod={setPeriod} months={d.months} /></span>
            </div>
            <PeriodDates period={period} setPeriod={setPeriod} />
            <div className="emp-chips bd-noprint">
              {([["all", "All"], ["credit", "Earned"], ["paid", "Paid"], ["cut", "Deducted"]] as [Show, string][]).map(([k, t]) => <button key={k} type="button" className={`bd-chip${show === k ? " on" : ""}`} onClick={() => setShow(k)}>{t} {count(k)}</button>)}
              <button type="button" className="emp-sort" onClick={() => setOldFirst((v) => !v)} aria-label="Change the order">{oldFirst ? "Oldest ↑" : "Newest ↓"}</button>
            </div>
            {groups.length === 0 && <div className="emp-none">{d.rows.length ? "No entries of this kind." : d.period.month ? `No entries in ${monthLabel(d.period.month)}.` : ranged ? "No entries between these dates." : "No entries yet."}</div>}
            {groups.map((g) => (
              <div key={g.month}>
                <div className="emp-mon">{monthLabel(g.month)}</div>
                {g.rows.map((r) => (
                  <div key={r.id} className="emp-tx">
                    <div className="dt"><b>{r.date.slice(8)}</b><span>{weekday(r.date)}</span></div>
                    <div className="ic" aria-hidden="true">{ENTRY_ICON[r.type as keyof typeof ENTRY_ICON] ?? "📌"}</div>
                    <div className="tx">
                      <b>{TYPE_LABEL[r.type as EntryType] ?? r.type}</b>
                      {(r.note || !!r.days) && <span className="nt">{[r.days ? daysText(r.days) : "", r.note].filter(Boolean).join(" · ")}</span>}
                      <span className="mt">{[r.mode ? MODE[r.mode] ?? r.mode : "", r.enteredBy ? `by ${r.enteredBy}` : ""].filter(Boolean).join(" · ")}</span>
                      {r.editNote && <span className="mt">✎ {r.editNote}</span>}
                    </div>
                    <div className="am"><b className={r.creditInr ? "g" : "r"}>{r.creditInr ? "+" : "−"}{rs(r.creditInr || r.debitInr)}</b><span>Bal {signed(r.balanceInr)}</span></div>
                    <span className="bd-noprint">
                      <Dropdown label="⋮" title="Edit or delete" className="emp-dots" width={200}>
                        {(close) => (
                          <>
                            <MenuBtn off={r.type === "OPEN"} why="Delete and enter again" onClick={() => { close(); setFix({ row: r, mode: "edit" }); }}>✎ Edit entry</MenuBtn>
                            <MenuBtn danger onClick={() => { close(); setFix({ row: r, mode: "delete" }); }}>🗑 Delete entry</MenuBtn>
                          </>
                        )}
                      </Dropdown>
                    </span>
                  </div>
                ))}
              </div>
            ))}
            <button type="button" className="emp-histbtn bd-noprint" onClick={() => setHist(true)}>🕘 History of changes{deleted ? <span className="emp-pill r">{deleted} deleted</span> : <span className="bd-m small">nothing deleted</span>}</button>
          </section>
          <p className="bd-m small" style={{ margin: "0 4px" }}>Balance = earned − paid − deducted. “We owe”: the shop owes the person. “Advance with him”: money given but not yet earned.</p>
        </div>
      )}
      {hist && d && <HistoryModal name={d.employee.name} events={d.events} onClose={() => setHist(false)} />}
      {fix && who && <FixModal empId={who} fix={fix} onClose={() => setFix(null)} onDone={() => { setFix(null); load(); onChanged(); flash(fix.mode === "edit" ? "Changed and logged in the history ✓" : "Deleted and logged in the history ✓"); }} />}
    </div>
  );
}

const KIND_ICON: Record<HistoryKind, string> = { add: "＋", edit: "✎", delete: "🗑", other: "•" };
function HistoryModal({ name, events, onClose }: { name: string; events: Ev[]; onClose: () => void }) {
  const [kind, setKind] = useState<"all" | HistoryKind>("all");
  const [month, setMonth] = useState("");
  const all = useMemo(() => events.map((x) => ({ ...x, h: historyLine(x.action, x.detail) })), [events]);
  // the month of the entry itself (an entry typed in January for December counts as December)
  const months = useMemo(() => Array.from(new Set(all.flatMap((x) => x.h.dates.map((d) => d.slice(0, 7))))).sort().reverse(), [all]);
  const inMonth = all.filter((x) => !month || x.h.dates.some((d) => d.startsWith(month)));
  const list = inMonth.filter((x) => kind === "all" || x.h.kind === kind);
  const n = (k: HistoryKind) => inMonth.filter((x) => x.h.kind === k).length;
  return (
    <Modal title={`History — ${name}`} onClose={onClose}>
      <label>Month of the entry<select value={month} onChange={(e) => setMonth(e.target.value)}><option value="">All months</option>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
      <div className="emp-chips">
        {([["all", `All ${inMonth.length}`], ["add", `Added ${n("add")}`], ["edit", `Changed ${n("edit")}`], ["delete", `Deleted ${n("delete")}`]] as ["all" | HistoryKind, string][]).map(([k, t]) => <button key={k} type="button" className={`bd-chip${kind === k ? " on" : ""}`} onClick={() => setKind(k)}>{t}</button>)}
      </div>
      {list.length === 0 && <div className="emp-none">{kind === "delete" ? "Nothing was deleted." : kind === "edit" ? "Nothing was changed." : "Nothing here."}</div>}
      <ul className="emp-hist">
        {list.map((x) => (
          <li key={x.id} className={x.h.kind}>
            <span className="k" aria-hidden="true">{KIND_ICON[x.h.kind]}</span>
            <div>
              <b>{x.h.title}</b>
              {x.h.lines.map((l, i) => <span key={i}>{l}</span>)}
              <small>{new Date(x.at).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} · {x.by}</small>
            </div>
          </li>
        ))}
      </ul>
      <div className="bd-m small">A month that is missing from the list above had no entry added, changed or deleted.{events.length >= 500 ? " Only the latest 500 changes are shown." : ""}</div>
      <div className="bd-row"><button className="bd-btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
