"use client";

// Everyone's balance for all history, a month or custom dates, with what the totals are made of.
import { useEffect, useState } from "react";
import { api, rs } from "@/components/barrels/shared";
import { balancesExcel, shareBalancesPdf } from "@/components/employees/files";
import ShareFiles from "@/components/employees/ShareFiles";
import { Avatar, balCls, balText, BalPill, monthPay, payText, PeriodDates, PeriodPicker, signed, todayIst, type Emp, type ReportRow } from "@/components/employees/ui";
import { monthsBetween, periodLabel, periodQuery, type Period } from "@/lib/employeeLedger";

export function ReportView({ emps, onOpen }: { emps: Emp[]; onOpen: (id: string, p: Period) => void }) {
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
  const rows = got?.rows ?? [];
  const sum = (f: (r: ReportRow) => number) => Math.round(rows.reduce((a, r) => a + f(r), 0) * 100) / 100;
  const ranged = !!(got?.period.month || got?.period.from || got?.period.to);
  return (
    <div>
      <section className="bd-card">
        <div className="emp-book-head">
          <div><h3 className="emp-sec">Employee balances</h3><div className="bd-m small">{periodLabel(got?.period ?? period)}</div></div>
          <PeriodPicker period={period} setPeriod={setPeriod} months={months} />
        </div>
        <PeriodDates period={period} setPeriod={setPeriod} />
        {got && (
          <div className="emp-quad">
            <div className="g"><span>Earned</span><b>{rs(sum((r) => r.period.creditInr))}</b></div>
            <div className="r"><span>Paid / cut</span><b>{rs(sum((r) => r.period.debitInr))}</b></div>
            <div className="o"><span>We owe</span><b>{rs(sum((r) => Math.max(0, r.period.closingInr)))}</b></div>
            <div><span>Advances out</span><b>{rs(sum((r) => Math.max(0, -r.period.closingInr)))}</b></div>
          </div>
        )}
      </section>
      {err && <div className="bd-err">{err}</div>}
      {got && <ShareFiles off={!rows.length || got.period !== period} pdf={(save) => shareBalancesPdf(got.rows, got.period, save)} excel={(save) => balancesExcel(got.rows, got.period, !save)} />}
      {!got && !err && <div className="bd-card bd-m">Loading…</div>}
      <div className="bd-lots">
        {rows.map((e) => {
          const t = e.period.totals;
          const bal = e.period.closingInr;
          const parts: [string, number][] = [["Opening", ranged ? e.period.openingInr : 0], ["Salary earned", t.salaryInr], ["Daily wages", t.wagesInr], ["Bonus", t.bonusInr], ["Opening entry", t.openingInr], ["Advances given", -t.advancesInr], ["Salary paid", -t.paidInr], ["Deductions", -t.deductedInr]];
          return (
            <section key={e.id} className="bd-card emp-person" style={{ opacity: e.active ? 1 : 0.6 }}>
              <div className="emp-card-top">
                <Avatar name={e.name} />
                <div className="emp-who"><button type="button" className="emp-name" onClick={() => onOpen(e.id, got!.period)}>{e.name}</button><div className="bd-m small">{e.role} · {payText(e)}{e.active ? "" : " · left"}</div></div>
                <div className={`emp-bal ${balCls(bal)}`}><div className="v">{balText(bal)}</div><BalPill n={bal} /></div>
              </div>
              <div className="emp-parts">
                {parts.filter(([, v]) => v).map(([k, v]) => <div key={k}><span>{k}</span><b>{signed(v)}</b></div>)}
                {!parts.some(([, v]) => v) && <div><span>No entries</span><b>₹0</b></div>}
              </div>
              {bal < 0 && -bal > monthPay(e) && <div className="bd-m small" style={{ marginTop: 6 }}>🚩 Advance above one month&apos;s pay</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
