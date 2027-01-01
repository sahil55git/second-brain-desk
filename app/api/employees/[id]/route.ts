// One employee: ledger for a month, a date range or all history (the default) with opening balance and history (GET), edit details (PATCH). Owner-only.
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser } from "@/lib/registerServer";
import { ledgerForPeriod, MAX_DAILY_WAGE_INR, monthsBetween, parsePeriod, payTypeOf, round2, unpostedSalaryMonths } from "@/lib/employeeLedger";
import { ENTRY_SELECT, currentMonth, ownerGate, shapeEmployee } from "@/lib/employeeServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getUser(req);
  const blocked = ownerGate(user);
  if (blocked) return blocked;
  const parsed = parsePeriod((k) => req.nextUrl.searchParams.get(k));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { period } = parsed;
  const month = period.month ?? currentMonth();
  const r = await safeDbCall(async () => {
    const e = await prisma.employee.findUnique({ where: { id: params.id } });
    if (!e) return null;
    const live = await prisma.employeeEntry.findMany({ where: { employeeId: e.id, voidedAt: null }, orderBy: [{ date: "asc" }, { createdAt: "asc" }], select: { ...ENTRY_SELECT } });
    const events = await prisma.employeeEvent.findMany({ where: { employeeId: e.id }, orderBy: { at: "desc" }, take: 500 });
    return { e, live, events };
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 503 });
  if (!r.data) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  const { e, live, events } = r.data;
  const { openingInr, creditInr, debitInr, closingInr, rows } = ledgerForPeriod(live, period);
  // every month from joining (or an earlier entry) to now, so a month with no entries is still listed
  const known = [currentMonth(), e.joinDate.slice(0, 7), ...live.map((l) => l.month)].sort();
  return NextResponse.json({
    period,
    employee: shapeEmployee(e, live, month),
    openingInr,
    creditInr,
    debitInr,
    closingInr,
    rows,
    unpostedMonths: payTypeOf(e.payType) === "MONTHLY" ? unpostedSalaryMonths(e.joinDate.slice(0, 7), live, currentMonth()) : [],
    months: monthsBetween(known[0], known[known.length - 1]),
    events: events.map((x) => ({ id: x.id, action: x.action, by: x.by, at: x.at, entryId: x.entryId, detail: x.detail })),
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getUser(req);
  const blocked = ownerGate(user);
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const data: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 80);
  if (typeof body.role === "string" && body.role.trim()) data.role = body.role.trim().slice(0, 60);
  if ("phone" in body) data.phone = typeof body.phone === "string" && body.phone.trim() ? body.phone.trim().slice(0, 20) : null;
  if ("payType" in body) data.payType = payTypeOf(body.payType);
  if ("monthlySalaryInr" in body) {
    const s = Number(body.monthlySalaryInr);
    const zeroOk = data.payType === "DAILY" && s === 0;
    if (!zeroOk && (!Number.isFinite(s) || s <= 0 || s > 1_000_000)) return NextResponse.json({ error: "Type the monthly salary in rupees." }, { status: 400 });
    data.monthlySalaryInr = round2(s);
  }
  if ("dailyWageInr" in body) {
    const d = body.dailyWageInr == null || body.dailyWageInr === "" ? null : Number(body.dailyWageInr);
    if (d != null && (!Number.isFinite(d) || d <= 0 || d > MAX_DAILY_WAGE_INR)) return NextResponse.json({ error: "Type the daily wage in rupees." }, { status: 400 });
    data.dailyWageInr = d == null ? null : round2(d);
  }
  if (typeof body.active === "boolean") data.active = body.active;
  if (!Object.keys(data).length) return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  const by = user!.name || "owner";
  const r = await safeDbCall(() =>
    prisma.$transaction(async (tx) => {
      const old = await tx.employee.findUnique({ where: { id: params.id } });
      if (!old) return null;
      await tx.employee.update({ where: { id: params.id }, data });
      await tx.employeeEvent.create({ data: { employeeId: params.id, action: "EDIT_EMPLOYEE", by, detail: { from: { name: old.name, role: old.role, payType: old.payType, monthlySalaryInr: old.monthlySalaryInr, dailyWageInr: old.dailyWageInr, active: old.active }, to: data } as never } });
      return true;
    })
  );
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 503 });
  if (!r.data) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
