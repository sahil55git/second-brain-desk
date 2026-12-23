import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { businessDate } from "@/lib/register";
import { getUser, dayRange, isValidDate } from "@/lib/registerServer";
import { teamDay } from "@/lib/teamDay";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: NextRequest) {
  try {
    const user = await getUser(req);
    if (!user?.isOwner)
      return reply({ error: "Owner sign-in required." }, user ? 403 : 401);
    const date =
      req.nextUrl.searchParams.get("date") ?? businessDate(Date.now());
    if (
      !isValidDate(date) ||
      businessDate(dayRange(date).start.getTime()) !== date
    )
      return reply({ error: "Choose a valid business date." }, 400);
    const { start, end } = dayRange(date);
    const [rows, events, closings] = await prisma.$transaction(
      [
        prisma.registerEntry.findMany({
          where: { date },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            kind: true,
            amountInr: true,
            qty: true,
            rateInr: true,
            details: true,
            createdByName: true,
          },
        }),
        prisma.auditLog.findMany({
          where: {
            at: { gte: start, lt: end },
            OR: [
              { entity: "RegisterEntry", action: { in: ["EDIT", "DELETE"] } },
              { entity: "StaffAccess", action: "DENY" },
            ],
          },
          orderBy: { at: "desc" },
          select: {
            by: true,
            at: true,
            entity: true,
            action: true,
            summary: true,
            before: true,
          },
        }),
        prisma.dailyClosing.findMany({
          where: { date },
          orderBy: { createdAt: "desc" },
          select: {
            session: true,
            source: true,
            stock: true,
            systemCashInr: true,
            counterCashInr: true,
            cashMismatch: true,
          },
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return reply({ date, ...teamDay(rows, events, closings) });
  } catch {
    return reply(
      { error: "Unable to load the team report. Retry when connected." },
      503,
    );
  }
}
