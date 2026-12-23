import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { businessDate } from "@/lib/register";
import { dayRange, getUser, isValidDate } from "@/lib/registerServer";
import { profitInputs } from "@/lib/profitDay";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const line = {
  id: true,
  itemId: true,
  name: true,
  qty: true,
  unit: true,
  lineTotalInr: true,
} as const;
export async function GET(req: NextRequest) {
  try {
    const user = await getUser(req);
    if (!user?.isOwner)
      return reply({ error: "Owner sign-in required." }, user ? 403 : 401);
    const date =
      req.nextUrl.searchParams.get("date") ?? businessDate(Date.now());
    if (!isValidDate(date) || businessDate(dayRange(date).start) !== date)
      return reply({ error: "Choose a valid date." }, 400);
    const { start, end } = dayRange(date);
    const [rows, buys, jobs, expenses, invoice, refunds] =
      await prisma.$transaction(
        [
          prisma.registerEntry.findMany({
            where: {
              date,
              kind: { in: ["SALE", "SALE_RETURN", "FRESH_CRUSH", "EXPENSE"] },
            },
            select: {
              id: true,
              kind: true,
              item: true,
              itemLabel: true,
              unit: true,
              qty: true,
              details: true,
              paymentMode: true,
              createdAt: true,
              amountInr: true,
            },
          }),
          prisma.$queryRaw<
            {
              itemId: string;
              sku: string | null;
              unit: string;
              date: string;
              rate: number;
            }[]
          >`
 SELECT DISTINCT ON (l."itemId",lower(trim(l.unit))) l."itemId", i.sku, lower(trim(l.unit)) AS unit, b.date,
 SUM(l."lineTotalInr")/SUM(l.qty) AS rate
 FROM "PurchaseLineItem" l JOIN "PurchaseBill" b ON b.id=l."billId" JOIN "Item" i ON i.id=l."itemId"
 WHERE b.date <= ${date} AND l.qty>0
 GROUP BY l."itemId",i.sku,lower(trim(l.unit)),b.date
 ORDER BY l."itemId",lower(trim(l.unit)),b.date DESC`,
          prisma.jobWorkIntake.findMany({
            where: { settled: true, settledAt: { gte: start, lt: end } },
            select: {
              seedKg: true,
              cakeOwnership: true,
              settlementRatePerKg: true,
            },
          }),
          prisma.expense.aggregate({
            where: { date },
            _sum: { amountInr: true },
          }),
          prisma.salesLineItem.findMany({
            where: { invoice: { date } },
            select: line,
          }),
          prisma.salesReturn.findMany({
            where: { createdAt: { gte: start, lt: end } },
            select: {
              lines: true,
              refundInr: true,
              invoice: { select: { lineItems: { select: line } } },
            },
          }),
        ],
        { isolationLevel: "RepeatableRead" },
      );
    return reply({
      date,
      ...profitInputs(
        rows,
        buys,
        jobs,
        expenses._sum.amountInr ?? 0,
        invoice,
        refunds,
      ),
    });
  } catch {
    return reply(
      { error: "Profit report unavailable. Check the connection and retry." },
      503,
    );
  }
}
