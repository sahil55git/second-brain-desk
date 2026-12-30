import { defaultRollout, rollout } from "@/lib/rollout";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { loadClosing } from "./closingServer";
import { dayRange } from "./registerServer";
import { minutes, releaseLabel } from "./systemReview";
import { createHash } from "node:crypto";

export async function snapshot(tx: Prisma.TransactionClient, date: string) {
  const closing = await loadClosing(tx, date);
  const [seal, summary] = await Promise.all([
    tx.deskSeal.findUnique({ where: { date } }),
    tx.$queryRaw<
      Array<{
        sales: number;
        purchases: number;
        badSales: number;
        badBuy: number;
        returns: number;
        repeatReturns: number;
        adjustments: number;
        badStock: number;
        pending: number;
        badCredit: number;
        revision: string;
      }>
    >`
 WITH sales AS (
 SELECT i.id,i."updatedAt", round(i."totalInr"::text::numeric*100)<>coalesce(sum(round(l."lineTotalInr"::text::numeric*100)),0)
  OR count(l.id)=0 OR bool_or(l."returnedQty">l.qty OR l."returnedQty"<0) AS bad
 FROM "SalesInvoice" i LEFT JOIN "SalesLineItem" l ON i.id=l."invoiceId" WHERE i.date=${date} GROUP BY i.id
 ), purchases AS (
 SELECT b.id,b."updatedAt",round(b."totalInr"::text::numeric*100)<>coalesce(sum(round(l."lineTotalInr"::text::numeric*100)),0) OR count(l.id)=0 AS bad
 FROM "PurchaseBill" b LEFT JOIN "PurchaseLineItem" l ON b.id=l."billId" WHERE b.date=${date} GROUP BY b.id
 ), stock AS (SELECT id,round((("actualQty"-"bookQty")-"qtyDelta")::numeric,3)<>0 AS bad FROM "StockAdjustment" WHERE date=${date})
 SELECT (SELECT count(*)::int FROM sales) sales,(SELECT count(*)::int FROM purchases) purchases,
 (SELECT count(*)::int FROM sales WHERE bad) "badSales",(SELECT count(*)::int FROM purchases WHERE bad) "badBuy",
 (SELECT count(*)::int FROM stock) adjustments,(SELECT count(*)::int FROM stock WHERE bad) "badStock",
 (SELECT count(*)::int FROM "RegisterEntry" WHERE date=${date} AND kind='SALE_RETURN') AS returns,
 (SELECT count(*)::int FROM (
   SELECT details->>'returnOf' FROM "RegisterEntry" WHERE date=${date} AND kind='SALE_RETURN'
    AND details->>'returnOf' IS NOT NULL GROUP BY details->>'returnOf' HAVING count(*)>1
 ) repeated) AS "repeatReturns",
 (SELECT count(*)::int FROM "RegisterEntry" WHERE date=${date} AND details->>'approval'='pending') AS pending,
 (SELECT count(*)::int FROM desk_credit(${date}) c LEFT JOIN "DeskRollup" r ON r.date=${date}
 WHERE c.paise<>coalesce(r.credit,0) OR c.waiting<>coalesce(r.pending,0)) "badCredit",
 concat((SELECT string_agg(id||"updatedAt"::text,',' ORDER BY id) FROM sales),'/',
 (SELECT string_agg(id||"updatedAt"::text,',' ORDER BY id) FROM purchases),'/',
 (SELECT string_agg(id,',' ORDER BY id) FROM stock)) AS revision`,
  ]);
  const { revision, ...checks } = summary[0];
  const version = createHash("sha256")
    .update(
      JSON.stringify([
        closing.previous,
        closing.version,
        seal,
        checks,
        revision,
      ]),
    )
    .digest("hex");
  return {
    date,
    version,
    seal,
    checks,
    approved: closing.approved,
    approval: closing.previous,
    issues: closing.report.issues,
  };
}

export async function systemReport(date: string, page: number) {
  const { start, end } = dayRange(date);
  const at = { gte: start, lt: end };
  const [day, settings, sessions, events, latency, audit, releases, changes] =
    await Promise.all([
      prisma.$transaction((tx) => snapshot(tx, date), {
        isolationLevel: "RepeatableRead",
        timeout: 15000,
      }),
      prisma.appSetting.findMany({
        where: { key: { in: ["staff-enrol", "staff-idle","desk-rollout"] } },
      }),
      prisma.deskLogin.findMany({
        where: { revoked: null },
        orderBy: [{ approved: "asc" }, { started: "desc" }, { id: "desc" }],
        take: 51,
        skip: page * 50,
      }),
      prisma.deskEvent.findMany({
        where: { at },
        orderBy: [{ at: "desc" }, { id: "desc" }],
        skip: page * 50,
        take: 51,
      }),
      prisma.deskEvent.aggregate({
        where: { at, code: "Dashboard load" },
        _avg: { duration: true },
        _count: true,
      }),
      prisma.auditLog.findMany({
        where: {
          at,
          OR: [
            { action: { in: ["DELETE", "REJECT", "DENY"] } },
            { entity: "RegisterEntry", action: "EDIT" },
            { entity: "SystemControl" },
          ],
        },
        select: { id: true, by: true, at: true, summary: true, action: true },
        orderBy: [{ at: "desc" }, { id: "desc" }],
        take: 51,
        skip: page * 50,
      }),
      prisma.deskUpgrade.findMany({ orderBy: { at: "desc" }, take: 10 }),
      prisma.deskEvent.count({
        where: { at, code: { not: "Dashboard load" } },
      }),
    ]);
  return {
    ...day,
    flags:rollout(settings.find(r=>r.key==="desk-rollout")?.data)??defaultRollout,
    sessionApproval:
      settings.find((r) => r.key === "staff-enrol")?.data === true,
    idle: minutes(settings.find((r) => r.key === "staff-idle")?.data) ?? 0,
    sessions: sessions.slice(0, 50),
    events: events.slice(0, 50),
    audit: audit.slice(0, 50),
    moreActivity: audit.length > 50 || events.length > 50,
    moreSessions: sessions.length > 50,
    load: latency._avg.duration,
    samples: latency._count,
    changes,
    release: releaseLabel(process.env.VERCEL_GIT_COMMIT_SHA),
    releases,
  };
}
export type SystemReport = Awaited<ReturnType<typeof systemReport>>;
