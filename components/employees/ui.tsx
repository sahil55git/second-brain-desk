"use client";

// Small pieces shared by the employee ledger screens: words for a balance, period picker, avatar, dialog.
import { useEffect, useState } from "react";
import { Dropdown, MenuBtn, MenuHead } from "@/components/barrels/Menus";
import { rs } from "@/components/barrels/shared";
import { businessDate } from "@/lib/register";
import { monthLabel, periodLabel, type EntryType, type PayType, type Period, type TypeTotals } from "@/lib/employeeLedger";

export interface Emp {
  id: string; name: string; role: string; phone: string | null; monthlySalaryInr: number; joinDate: string; active: boolean;
  payType: PayType; dailyWageInr: number | null; wageDaysThisMonth: number;
  balanceInr: number; creditInr: number; debitInr: number; earnedThisMonthInr: number; earnPostedThisMonth: boolean;
  last: { date: string; type: string; amountInr: number } | null;
}
export interface Row { id: string; date: string; month: string; type: EntryType; days: number | null; creditInr: number; debitInr: number; mode: string | null; note: string | null; editNote: string | null; enteredBy: string | null; balanceInr: number }
export interface Ev { id: string; action: string; by: string; at: string; entryId: string | null; detail: Record<string, unknown> | null }
export interface LedgerData { period: Period; employee: Emp; openingInr: number; creditInr: number; debitInr: number; closingInr: number; rows: Row[]; months: string[]; unpostedMonths: string[]; events: Ev[] }
export type ReportRow = Emp & { period: { openingInr: number; creditInr: number; debitInr: number; closingInr: number; totals: TypeTotals } };

export const abs = (n: number) => rs(Math.abs(n));
export const balText = (n: number) => (n === 0 ? "₹0" : abs(n));
export const balLabel = (n: number) => (n > 0 ? "We owe" : n < 0 ? "Advance with him" : "Settled");
export const balCls = (n: number) => (n > 0 ? "o" : n < 0 ? "g" : "");
export const todayIst = () => businessDate(Date.now());
export const dmy = (d: string) => d.split("-").reverse().join("-");
/** About one month of pay (a daily-wage person: 26 working days), for the "advance too big" flag. */
export const monthPay = (e: { payType: PayType; monthlySalaryInr: number; dailyWageInr: number | null }) => (e.payType === "DAILY" ? (e.dailyWageInr ?? 0) * 26 : e.monthlySalaryInr);
/** "₹15,000 a month" or "₹600 a day" */
export const payText = (e: { payType: PayType; monthlySalaryInr: number; dailyWageInr: number | null }) => (e.payType === "DAILY" ? `${rs(e.dailyWageInr ?? 0)} a day` : `${rs(e.monthlySalaryInr)} a month`);
export const signed = (n: number) => `${n < 0 ? "−" : ""}${balText(n)}`;
/** True on a phone-sized screen: the ledger table then keeps four columns so it fits without sideways scrolling. */
export function useNarrow() {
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
export const dm = (d: string) => d.split("-").slice(1).reverse().join("-");

/** All history (the default), one month, or custom from / to dates. */
export function PeriodPicker({ period, setPeriod, months }: { period: Period; setPeriod: (p: Period) => void; months: string[] }) {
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
export function PeriodDates({ period, setPeriod }: { period: Period; setPeriod: (p: Period) => void }) {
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

export function Line({ k, v, cls, strong }: { k: React.ReactNode; v: React.ReactNode; cls?: string; strong?: boolean }) {
  return <div className={`emp-line${strong ? " strong" : ""}${cls ? ` ${cls}` : ""}`}><span>{k}</span><b>{v}</b></div>;
}

/** The person's initials on a steady colour, so each one is recognised at a glance. */
export function Avatar({ name, big }: { name: string; big?: boolean }) {
  const words = name.trim().split(/\s+/);
  const ini = (words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2)).toUpperCase();
  const hue = Array.from(name).reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return <span className={`emp-av${big ? " big" : ""}`} style={{ "--h": hue } as React.CSSProperties} aria-hidden="true">{ini}</span>;
}
export function BalPill({ n }: { n: number }) {
  return <span className={`emp-pill ${balCls(n)}`}>{balLabel(n)}</span>;
}

export function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="bd-modalback" onClick={onClose}>
      <div className="bd-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

