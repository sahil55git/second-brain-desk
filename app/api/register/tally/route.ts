import { roundInr } from "@/lib/inr";
import { gate } from "@/lib/staffGate";
// Quick Register — save a cash count as a normal DailyClosing row.
// Tally 1 = AFTERNOON, Tally 2 = NIGHT. System cash is computed HERE on the
// server from the stored entries (never trusted from the browser), only
// counting what was logged up to this moment, then mapped into the Daily
// Closing desk's own cash buckets so cashGapFlag()'s ₹300 rule applies
// exactly as it does for counts entered on the Daily Closing desk.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma, safeDbCall } from "@/lib/db";
import { cashGapFlag } from "@/lib/calculations";
import { computeOpening, getUser, isValidDate, loadConfig, movementsFor } from "@/lib/registerServer";
import { DENOMINATIONS, businessDate, cashCutoffMs, denominationTotal, toClosingBuckets, type RegisterEntryLike } from "@/lib/register";
import { loadMemoView } from "@/lib/memoServer";
import { quickCashCount } from "@/lib/cashReport";
import { postingLock } from "@/lib/posting";

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const denied = await gate(user, ["count"]);
  if (denied) return denied;

  const body = await req.json().catch(() => ({}));
  const session = body.session === "NIGHT" ? "NIGHT" : body.session === "AFTERNOON" ? "AFTERNOON" : null;
  if (!session || !isValidDate(body.date)) {
    return NextResponse.json({ error: "date and session (AFTERNOON|NIGHT) are required" }, { status: 400 });
  }
  // Late entry: never the future; staff may go back one day, the owner further.
  const todayIst = businessDate(Date.now());
  if (body.date > todayIst) return NextResponse.json({ error: "A cash count cannot be dated in the future." }, { status: 400 });
  if (!user.isOwner && body.date < businessDate(Date.now() - 86400000)) {
    return NextResponse.json({ error: "Staff can enter today's or yesterday's cash count. Ask the owner for older days." }, { status: 403 });
  }
  const date: string = body.date;
  if (body.quickCashText !== undefined && typeof body.quickCashText !== "string") {
    return NextResponse.json({ error: "Quick cash count must be text." }, { status: 400 });
  }
  const quickCashText = typeof body.quickCashText === "string" ? body.quickCashText.trim() : "";
  const quick = quickCashText ? quickCashCount(quickCashText) : null;
  if (quick && (quick.error || quick.total <= 0)) {
    return NextResponse.json({ error: quick.error || "Enter a positive cash count." }, { status: 400 });
  }
  const denoms: Record<string, number> = {};
  for (const d of DENOMINATIONS) {
    const n = Math.max(0, Math.floor(Number(body.denoms?.[String(d)]) || 0));
    if (n) denoms[String(d)] = n;
  }
  const coins = Math.max(0, Number(body.coins) || 0);
  // A typed "total cash counted" replaces the note-by-note addition (notes are then not needed).
  const directIn = quick?.total ?? roundInr(Number(body.directInr) || 0);
  const direct = directIn > 0 && directIn <= 100_000_000 ? directIn : 0;
  const counted = roundInr(direct > 0 ? direct : denominationTotal(denoms, coins));

  const result = await safeDbCall(async () => {
    const now = new Date();
    const countedAt = new Date(cashCutoffMs(body.date, session, now.getTime()));
    const cfg = await loadConfig();
    const [opening, { entries, jwEvents }] = await Promise.all([
      computeOpening(body.date, cfg),
      movementsFor(body.date),
    ]);
    const buckets = toClosingBuckets(
      opening.value,
      entries as unknown as RegisterEntryLike[],
      jwEvents,
      cashCutoffMs(body.date, session, now.getTime())
    );
    const base = cashGapFlag(buckets, counted);
    // Cash tally page: when memo-sheet totals are saved for the day, the expected cash is the memo-adjusted figure
    // (worked out here from the stored memo rows, never taken from the browser).
    let systemCash = base.systemCash;
    if (body.useMemo === true) {
      const cutoff = cashCutoffMs(body.date, session, now.getTime());
      const view = await loadMemoView(body.date, entries as unknown as RegisterEntryLike[], jwEvents, cutoff, buckets.cashInOpening);
      if (view.sheet.anyTyped) systemCash = roundInr(view.adjustedCash);
    }
    const gap = cashGapFlag({ ...buckets, cashInOpening: buckets.cashInOpening + (systemCash - base.systemCash) }, counted);
    const { diff, flagged } = gap;
    // If a stock-only row already exists for this session (stock tally taken
    // first), fill in its cash instead of creating a second row.
    const storedDenoms = { ...denoms, coins, ...(direct > 0 ? { direct } : {}), ...(quickCashText ? { quickCashText } : {}) } as Prisma.InputJsonValue;
    const row = await prisma.$transaction(async (tx) => {
      await postingLock(tx, `stock-tally:${date}:${session}`);
      const stockOnly = await tx.dailyClosing.findFirst({
        where: { date, session, source: "register-stock" },
        orderBy: { createdAt: "desc" },
      });
      const data = {
        ...buckets,
        createdAt: countedAt,
        counterCashInr: counted,
        systemCashInr: systemCash,
        cashDiffInr: diff,
        cashMismatch: flagged,
        denoms: storedDenoms,
        source: "register",
      };
      return stockOnly
        ? tx.dailyClosing.update({ where: { id: stockOnly.id }, data })
        : tx.dailyClosing.create({ data: { date, session, ...data } });
    });
    const note = quick ? "quick cash count" : direct > 0 ? "typed total" : "counted by notes";
    await prisma.cashTallyLog.create({ data: { date, line: "COUNT", action: "SAVE", amountInr: counted, session, note, enteredByName: user.name } }).catch(() => undefined);
    return row;
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  return NextResponse.json({ data: result.data }, { status: 201 });
}
