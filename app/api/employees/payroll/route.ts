// Month-end salary. GET previews every active employee for a month (earned from days present,
// advance carried, net payable); POST posts it: one "salary earned" line and, when something is
// payable, one "salary paid" line per person. Posting is once per person per month. Owner-only.
// The advance comes off in full unless `advanceCutInr` says how much to take off this month.
import { postingLock } from "@/lib/posting";
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser } from "@/lib/registerServer";
import { businessDate } from "@/lib/register";
import { balanceOf, dailyMonth, earnedForDays, isMonth, MONTH_DAYS, monthLabel, monthlySalarySummary, payrollSettle, payTypeOf, round2 } from "@/lib/employeeLedger";
import { currentMonth, ownerGate, rupeesText } from "@/lib/employeeServer";

export const dynamic = "force-dynamic";

async function load(month: string) {
  const emps = await prisma.employee.findMany({
    where: { active: true },
    orderBy: { name: "asc" },
    include: { entries: { where: { voidedAt: null }, select: { creditInr: true, debitInr: true, month: true, type: true } } },
  });
  return emps.map((e) => {
    const opening = balanceOf(e.entries.filter((l) => l.month < month));
    const monthEntries = e.entries.filter((l) => l.month === month);
    const salary = monthlySalarySummary(opening, monthEntries, e.monthlySalaryInr);
    const carried = balanceOf(e.entries.filter((l) => l.month <= month && !(l.month === month && l.type === "EARN")));
    // this month's fines are inside `carried`; keep them apart so they are not shown as an advance
    const cuts = round2(monthEntries.filter((l) => l.type === "CUT").reduce((a, l) => a + l.debitInr, 0));
    const advanceInr = Math.max(0, round2(-(carried + cuts)));
    const payType = payTypeOf(e.payType);
    const dm = dailyMonth(e.entries, month);
    // a daily-wage person earns day by day: month-end only pays what is still owed
    return { id: e.id, name: e.name, role: e.role, monthlySalaryInr: e.monthlySalaryInr, payType, dailyWageInr: e.dailyWageInr ?? null, wageDays: dm.days, wageEarnedInr: dm.earnedInr, balanceInr: balanceOf(e.entries), posted: salary.posted, salary, carriedInr: carried, cutsInr: cuts, advanceInr };
  });
}

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  const blocked = ownerGate(user);
  if (blocked) return blocked;
  const m = req.nextUrl.searchParams.get("month");
  const month = isMonth(m) ? m : currentMonth();
  const r = await safeDbCall(() => load(month));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 503 });
  return NextResponse.json({ month, label: monthLabel(month), monthDays: MONTH_DAYS, data: r.data });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  const blocked = ownerGate(user);
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  if (!isMonth(body.month)) return NextResponse.json({ error: "Choose the month." }, { status: 400 });
  const month: string = body.month;
  const rows: { employeeId: string; days: number; mode?: string; advanceCutInr?: unknown }[] = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) return NextResponse.json({ error: "Choose at least one person." }, { status: 400 });
  const by = user!.name || "owner";
  const today = businessDate(Date.now());
  const date = today.startsWith(month) ? today : `${month}-28`;

  const r = await safeDbCall(async () => {
    const info = new Map((await load(month)).map((x) => [x.id, x]));
    const done: { employeeId: string; name: string; earnedInr: number; paidInr: number; advanceRecoveredInr: number; advanceLeftInr: number; deductedInr: number; carryForwardInr: number }[] = [];
    const skipped: { employeeId: string; reason: string }[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.employeeId)) { skipped.push({ employeeId: row.employeeId, reason: "listed twice" }); continue; }
      seen.add(row.employeeId);
      const e = info.get(row.employeeId);
      if (!e) { skipped.push({ employeeId: row.employeeId, reason: "not found or not active" }); continue; }
      if (e.payType === "DAILY") { skipped.push({ employeeId: e.id, reason: "paid by the day: use Pay what is owed" }); continue; }
      if (e.posted) { skipped.push({ employeeId: e.id, reason: `${monthLabel(month)} salary is already posted` }); continue; }
      const days = Number(row.days);
      if (!Number.isFinite(days) || days < 0 || days > 31) { skipped.push({ employeeId: e.id, reason: "days present must be 0 to 31" }); continue; }
      // blank = take the whole advance off (as before); a number = take off only that much
      const cutRaw = row.advanceCutInr;
      const takeOff = cutRaw == null || cutRaw === "" ? null : Number(cutRaw);
      if (takeOff != null && (!Number.isFinite(takeOff) || takeOff < 0)) { skipped.push({ employeeId: e.id, reason: "the advance to take off must be 0 or more" }); continue; }
      const earned = earnedForDays(e.monthlySalaryInr, days);
      const p = payrollSettle(earned, e.carriedInr, e.cutsInr, takeOff);
      const mode = row.mode === "UPI" || row.mode === "BANK" ? row.mode : "CASH";
      const parts = [
        p.advanceRecovered ? `after taking off ${rupeesText(p.advanceRecovered)} advance` : "",
        p.deducted ? `${rupeesText(p.deducted)} deductions` : "",
        p.advanceLeft ? `${rupeesText(p.advanceLeft)} advance still with him` : "",
      ].filter(Boolean);
      const again = await prisma.$transaction(async (tx) => {
        // checked again inside the transaction: two phones pressing "Post" together must not post twice
        await postingLock(tx, "payroll:" + e.id + ":" + month);
        const dup = await tx.employeeEntry.findFirst({ where: { employeeId: e.id, month, type: "EARN", voidedAt: null }, select: { id: true } });
        if (dup) return true;
        await tx.employeeEntry.create({ data: { employeeId: e.id, date, month, type: "EARN", creditInr: earned, debitInr: 0, note: `${monthLabel(month)} salary, ${days} of ${MONTH_DAYS} days`, enteredBy: by } });
        if (p.net > 0) await tx.employeeEntry.create({ data: { employeeId: e.id, date, month, type: "PAY", creditInr: 0, debitInr: p.net, mode, note: `${monthLabel(month)} salary paid${parts.length ? ` (${parts.join(", ")})` : ""}`, enteredBy: by } });
        await tx.employeeEvent.create({ data: { employeeId: e.id, action: "PAYROLL", by, detail: { month, days, earned, carried: e.carriedInr, cuts: e.cutsInr, takeOff, ...p } as never } });
        return false;
      });
      if (again) { skipped.push({ employeeId: e.id, reason: `${monthLabel(month)} salary is already posted` }); continue; }
      done.push({ employeeId: e.id, name: e.name, earnedInr: earned, paidInr: p.net, advanceRecoveredInr: p.advanceRecovered, advanceLeftInr: p.advanceLeft, deductedInr: p.deducted, carryForwardInr: p.carryForward });
    }
    return { done, skipped };
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 503 });
  return NextResponse.json(r.data);
}
