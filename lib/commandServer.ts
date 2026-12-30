import { prisma } from "./db";
import { postedEntries, splitInfo } from "./register";
import { shiftDay } from "./ownerProfit";
import { dayRange } from "./registerServer";
import { paise } from "./inr";
import { teamDay } from "./teamDay";
import { yieldSnapshotFrom } from "./mfgCalculations";
import { scaleReview, reconcile } from "./commandDay";
import { rollout, defaultRollout } from "./rollout";

export async function commandEnabled() {
  return (
    rollout(
      (await prisma.appSetting.findUnique({ where: { key: "desk-rollout" } }))
        ?.data,
    ) ?? defaultRollout
  ).command;
}
export async function commandDay(date: string, username: string) {
  const { start, end } = dayRange(date),
    at = { gte: start, lt: end };
  const [
    rows,
    events,
    counts,
    moves,
    ticks,
    intakes,
    output,
    batches,
    logs,
    handover,
    attendance,
    staff,
    tasks,
    seal,
  ] = await prisma.$transaction(
    [
      prisma.registerEntry.findMany({
        where: { date },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          kind: true,
          item: true,
          itemLabel: true,
          qty: true,
          unit: true,
          rateInr: true,
          amountInr: true,
          details: true,
          paymentMode: true,
          createdByName: true,
          createdAt: true,
        },
      }),
      prisma.auditLog.findMany({
        where: {
          at,
          OR: [
            { entity: "RegisterEntry", action: { in: ["EDIT", "DELETE"] } },
            { entity: "StaffAccess", action: "DENY" },
          ],
        },
        select: {
          at: true,
          by: true,
          entity: true,
          summary: true,
          action: true,
          before: true,
        },
      }),
      prisma.dailyClosing.findMany({
        where: { date: { gte: shiftDay(date, -14), lte: date } },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: {
          date: true,
          session: true,
          stock: true,
          createdAt: true,
          counterCashInr: true,
          systemCashInr: true,
          cashMismatch: true,
          source: true,
        },
      }),
      prisma.tankMovement.findMany({
        where: { finishedAt: at, direction: "OUT" },
        orderBy: { finishedAt: "desc" },
      }),
      prisma.scaleTick.findMany({
        where: { settledAt: at, usedAt: null },
        select: { id: true, settledAt: true, source: true, weightKg: true },
        orderBy: { settledAt: "desc" },
      }),
      prisma.jobWorkIntake.findMany({
        where: { createdAt: at },
        select: {
          id: true,
          customer: true,
          seedKg: true,
          settled: true,
          oilCollectedAt: true,
        },
      }),
      prisma.jobWorkDayOutput.findUnique({ where: { date } }),
      prisma.mfgBatch.findMany({ where: { date } }),
      prisma.machineLog.findMany({ where: { date } }),
      prisma.cashHandover.findMany({ where: { date } }),
      prisma.attendance.findMany({
        where: { date },
        select: { employeeId: true, status: true, inAt: true, outAt: true },
      }),
      prisma.employee.findMany({ select: { id: true, name: true } }),
      prisma.task.findMany({
        where: { username, createdVia: "command", doneAt: null },
        orderBy: { due: "asc" },
        take: 100,
        select: { text: true, id: true, due: true },
      }),
      prisma.deskSeal.findUnique({ where: { date }, select: { by: true } }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const posted = postedEntries(rows);
  const sales = posted.filter((r) => r.kind === "SALE");
  const returns = posted.filter((r) => r.kind === "SALE_RETURN");
  const today = counts.filter((c) => c.date === date);
  const team = teamDay([...sales, ...returns], events, today);
  const shifts = ["AFTERNOON", "NIGHT"].map((session) => {
    const count = today.find(
      (c) => c.session === session && c.source !== "register-stock",
    );
    const h = handover.find((r) => r.session === session);
    return {
      session,
      by: h?.countedBy,
      to: h?.handedTo,
      gap: count
        ? paise(count.counterCashInr) - paise(count.systemCashInr)
        : null,
    };
  });
  const movements = moves.map((m) => {
    const within = sales.filter(
      (s) =>
        new Date(s.createdAt) >= m.startedAt &&
        new Date(s.createdAt) <= m.finishedAt &&
        s.unit === "kg" &&
        s.qty,
    );
    return {
      id: m.id,
      source: m.source,
      kg: m.quantityKg,
      at: m.finishedAt.toISOString(),
      by: m.recordedBy,
      candidates: within.map((r) => r.id.slice(-6)),
      qty: within.reduce((n, s) => n + (s.qty ?? 0), 0),
    };
  });
  const bills = sales
    .filter((r) => (splitInfo(r.details)?.i ?? 1) === 1)
    .map((r) => ({
      id: r.id,
      by: r.createdByName,
      time: new Date(r.createdAt).toLocaleTimeString("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    }));
  const lots = batches.map((b) => {
    const y = yieldSnapshotFrom(b);
    return {
      id: b.id,
      barrel: b.barrel,
      name: b.mill,
      product: b.productItem,
      seed: y.totalSeedKg,
      oil: y.actualOilKg,
      cake: y.actualCakeKg,
      loss: y.unaccountedLossKg,
      expected: y.systemOilKg,
      moisture: y.moistureLossKg,
      flag: y.massBalanceFlagged || y.shortExtraFlagged,
      complete: y.complete,
    };
  });
  const done = lots.filter((l) => l.complete);
  const repeated = new Map<number, Set<string>>();
  for (const row of returns) {
    const n = Number((row.details as { returnOf?: number } | null)?.returnOf);
    if (!n) continue;
    const ids = repeated.get(n) ?? new Set<string>();
    ids.add(splitInfo(row.details)?.id ?? row.id);
    repeated.set(n, ids);
  }
  const available = logs.filter((l) => l.kind === "run");
  const duration = available.reduce((n, l) => n + (l.hours ?? 0), 0);
  const priorGaps = new Map<string, Set<string>>();
  for (const c of counts)
    for (const [key, v] of Object.entries(c.stock ?? {})) {
      const gap = (v as { gap?: unknown } | null)?.gap;
      if (typeof gap === "number" && gap !== 0) {
        const days = priorGaps.get(key) ?? new Set<string>();
        days.add(c.date);
        priorGaps.set(key, days);
      }
    }
  return {
    date,
    at: new Date().toISOString(),
    seal,
    tasks,
    shifts,
    team,
    movements,
    bills,
    repeat: Array.from(repeated, ([bill, ids]) => ({
      bill,
      count: ids.size,
    })).filter((b) => b.count > 1),
    recurring: Array.from(priorGaps, ([key, days]) => ({
      key,
      days: Array.from(days),
    })).filter((g) => g.days.length > 1 && g.days.includes(date)),
    sales:
      sales.reduce((n, r) => n + paise(r.amountInr), 0) -
      returns.reduce((n, r) => n + paise(r.amountInr), 0),
    ...reconcile(rows, counts, date),
    weights: scaleReview(ticks, rows),
    readings: ticks.length,
    lastReading:ticks[0]?.settledAt.toISOString(),
    attendance: attendance.map((a) => ({
      name: staff.find((s) => s.id === a.employeeId)?.name ?? "Unknown",
      status: a.status,
      start: a.inAt?.toISOString(),
      end: a.outAt?.toISOString(),
    })),
    jobs: {
      seed: intakes.reduce((n, r) => n + r.seedKg, 0),
      count: intakes.length,
      open: intakes
        .filter((r) => !r.settled)
        .map((r) => ({
          id: r.id,
          name: r.customer,
          seed: r.seedKg,
          collected: !!r.oilCollectedAt,
        })),
      oil: output?.oilKg,
      cake: output?.cakeKg,
    },
    lots,
    seed: done.reduce((n, l) => n + l.seed, 0),
    oil: done.reduce((n, l) => n + (l.oil ?? 0), 0),
    cake: done.reduce((n, l) => n + (l.cake ?? 0), 0),
    hours: duration,
    power:
      available.length && available.every((l) => l.powerUnits !== null)
        ? available.reduce((n, l) => n + (l.powerUnits ?? 0), 0)
        : null,
  };
}
export type CommandDay = Awaited<ReturnType<typeof commandDay>>;
