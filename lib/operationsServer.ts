import { paymentWatch } from "./paymentWatch";
import { prisma } from "./db";
import { shiftDay } from "./ownerProfit";
import { businessDate, postedEntries } from "./register";
import { dayRange } from "./registerServer";
import { featureOn } from "./featuresServer";
import { preferences, historyKey } from "./dailyManagerServer";
import { managerTime } from "./dailyManager";
import {
  comparePrices,
  creditQueue,
  millEfficiency,
  type Movement,
  type Quote,
} from "./operationsDay";
import { creditChange } from "./dayClosing";
import { paise } from "./inr";
import { oilCoverage, marketSnapshot, delivered, oils } from "./ownerBrief";
import { loadMandi } from "./mandiServer";
import { mandiSignals, COMMODITIES } from "./mandi";

export async function procurement(today: string) {
  const marketOn = await featureOn("mandi");
  const [prices, counts, config, feed, stored] = await Promise.all([
    prisma.$queryRaw<Quote[]>`
 WITH dates AS (
 SELECT i.id AS item,i.name,lower(trim(l.unit)) AS unit,p.id AS party,p.name AS supplier,b.date AS day,
 SUM(l."lineTotalInr")/SUM(l.qty) AS rate
 FROM "PurchaseLineItem" l JOIN "PurchaseBill" b ON l."billId"=b.id
 JOIN "Item" i ON i.id=l."itemId" JOIN "Party" p ON p.id=b."partyId"
 WHERE b.date<=${today} AND l.qty>0 AND l."lineTotalInr">0 AND i.active
 GROUP BY i.id,i.name,lower(trim(l.unit)),p.id,p.name,b.date)
 SELECT item,name,unit,party,supplier,day,rate FROM
 (SELECT *,row_number() OVER (PARTITION BY item,unit,party ORDER BY day DESC) AS pos FROM dates) x
 WHERE pos<=2 ORDER BY name,unit,supplier`,
    prisma.dailyClosing.findMany({
      where: { date: { gte: shiftDay(today, -14), lte: today } },
      select: { date: true, stock: true, createdAt: true },
    }),
    preferences(),
    marketOn ? loadMandi().catch(() => null) : null,
    marketOn
      ? prisma.appSetting.findMany({
          where: {
            key: {
              in: ["ownerOilSnapshot", ...oils.map((o) => "ownerBidar:" + o)],
            },
          },
          select: { key: true, data: true },
        })
      : [],
  ]);
  const market = mandiSignals(
    (feed?.rows ?? []).filter(
      (r) =>
        COMMODITIES.includes(r.commodity) &&
        r.variety !== "manual" &&
        r.date <= today &&
        r.modalQtl > 0,
    ),
  ).map(({ commodity, latestDate, latest, change7Pct, avg30 }) => ({
    commodity,
    latestDate,
    latest,
    change7Pct,
    avg30,
  }));
  const snapshot = marketSnapshot(
    stored.find((s) => s.key === "ownerOilSnapshot")?.data,
    today,
  );
  const local = stored.flatMap((s) => {
    const d = s.data as { rate?: unknown; date?: unknown } | null;
    const q = delivered(s.key.slice(11), d?.rate, d?.date, today);
    return q ? [q] : [];
  });
  return {
    today,
    snapshot,
    local,
    view: "buy" as const,
    prices: comparePrices(prices),
    market,
    cover: config.cover,
    stock: oilCoverage(
      counts.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
      today,
    ),
  };
}
export async function customers(today: string) {
  const [register, bills, refunds] = await prisma.$transaction(
    [
      prisma.registerEntry.findMany({
        where: {
          date: { lte: today },
          OR: [
            { kind: "UDHAAR_IN" },
            {
              paymentMode: "CREDIT",
              kind: { in: ["SALE", "SALE_RETURN", "FRESH_CRUSH"] },
            },
            { details: { path: ["track", "payPending"], equals: true } },
          ],
        },
        select: {
          date: true,
          kind: true,
          paymentMode: true,
          amountInr: true,
          details: true,
          partyId: true,
          partyName: true,
          createdAt: true,
        },
      }),
      prisma.salesInvoice.findMany({
        where: { date: { lte: today }, paymentMode: "CREDIT" },
        select: {
          date: true,
          partyId: true,
          party: { select: { name: true } },
          totalInr: true,
        },
      }),
      prisma.salesReturn.findMany({
        where: {
          createdAt: { lt: dayRange(today).end },
          invoice: { paymentMode: "CREDIT", date: { lte: today } },
        },
        select: {
          createdAt: true,
          refundInr: true,
          invoice: {
            select: { partyId: true, party: { select: { name: true } } },
          },
        },
      }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const movements: Movement[] = postedEntries(register).map((r) => ({
    party: r.partyId,
    name: r.partyName,
    day: r.date,
    amount: Math.abs(creditChange(r.kind, r.paymentMode, r.amountInr)),
    kind:
      r.kind === "UDHAAR_IN"
        ? "receipt"
        : r.kind === "SALE_RETURN"
          ? "refund"
          : "sale",
  }));
  for (const b of bills)
    movements.push({
      party: b.partyId,
      name: b.party.name,
      day: b.date,
      kind: "sale",
      amount: paise(b.totalInr),
    });
  for (const r of refunds)
    movements.push({
      party: r.invoice.partyId,
      name: r.invoice.party.name,
      day: businessDate(r.createdAt),
      kind: "refund",
      amount: paise(r.refundInr),
    });
  return { today, view: "credit" as const, ...creditQueue(movements, today) };
}
export async function efficiency(today: string) {
  const [batches, logs] = await Promise.all([
    prisma.mfgBatch.findMany({
      where: { date: { gte: shiftDay(today, -59), lte: today } },
      select: {
        date: true,
        productItem: true,
        barrel: true,
        mill: true,
        suppliers: true,
        step1Kg: true,
        step2Kg: true,
        step3Kg: true,
        step4Kg: true,
        refOilPct: true,
        moisturePct: true,
        systemOilKgOverride: true,
      },
      orderBy: { date: "desc" },
    }),
    prisma.machineLog.findMany({
      where: { date: { gte: shiftDay(today, -29), lte: today } },
      select: {
        machine: true,
        kind: true,
        hours: true,
        powerUnits: true,
        downtimeMin: true,
      },
    }),
  ]);
  return {
    today,
    view: "mill" as const,
    ...millEfficiency(batches, logs, today),
  };
}
export async function reminders(today: string, now: number) {
  const [config, enabled, history, night, approval, pending, sales, counts] =
    await Promise.all([
      preferences(),
      featureOn("commandCentre"),
      prisma.appSetting.findFirst({
        where: { key: { startsWith: historyKey } },
        orderBy: { updatedAt: "desc" },
        select: { key: true },
      }),
      prisma.dailyClosing.findFirst({
        where: {
          date: today,
          session: "NIGHT",
          OR: [{ source: null }, { source: { not: "register-stock" } }],
        },
        select: { id: true },
      }),
      prisma.auditLog.findFirst({
        where: {
          entity: "OwnerReview",
          action: "APPROVE",
          entityId: "night-close:" + today,
          isOwner: true,
        },
        select: { at: true },
      }),
      prisma.registerEntry.count({
        where: {
          date: { lte: today },
          kind: "SALE",
          details: { path: ["track", "payPending"], equals: true },
        },
      }),
      prisma.registerEntry.findMany({
        where: { date: today, kind: "SALE" },
        select: {
          id: true,
          date: true,
          kind: true,
          amountInr: true,
          paymentMode: true,
          details: true,
          createdAt: true,
        },
      }),
      prisma.dailyClosing.findMany({
        where: { date: { gte: shiftDay(today, -14), lte: today } },
        select: { date: true, stock: true, createdAt: true },
      }),
    ]);
  const stock = oilCoverage(
    counts.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
    today,
  );
  return {
    today,
    view: "today" as const,
    scheduled: enabled && config.scheduled,
    last: history?.key.slice(historyKey.length) ?? null,
    slot: managerTime(now).slot,
    night: !!night,
    approved: !!approval,
    pending,
    bills: paymentWatch(
      sales.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        item: null,
        itemLabel: null,
        qty: null,
        unit: null,
        rateInr: null,
        partyName: null,
        notes: null,
        createdByName: null,
      })),
    ),
    low: stock
      .filter(
        (s) =>
          s.date === today &&
          s.kg !== null &&
          (s.kg <= 0 ||
            (s.days !== null &&
              config.cover !== null &&
              s.days <= config.cover)),
      )
      .map((s) => s.name),
    missing: stock.filter((s) => s.date !== today).map((s) => s.name),
  };
}
export type OpsView = Awaited<
  ReturnType<
    typeof procurement | typeof customers | typeof efficiency | typeof reminders
  >
>;
