import { NextRequest, NextResponse } from "next/server";
import {
  getUser,
  loadConfig,
  computeOpening,
  movementsFor,
  dayRange,
} from "@/lib/registerServer";
import { featureOn } from "@/lib/featuresServer";
import { prisma } from "@/lib/db";
import { mobileOwner, ownerDay } from "@/lib/mobileOwner";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET(req: NextRequest) {
  try {
    const user = await getUser(req);
    if (!user) return reply({ error: "Sign in again." }, 401);
    if (!user.isOwner || !(await featureOn("commandCentre")))
      return reply({ error: "Owner access and Command Centre required." }, 403);
    const day = req.nextUrl.searchParams.get("day") ?? "today";
    if (day !== "today" && day !== "yesterday")
      return reply({ error: "Choose today or yesterday." }, 400);
    const now = Date.now(),
      date = ownerDay(now, day === "yesterday");
    const { start, end } = dayRange(date);
    const [opening, moves, counts, intake, output] = await Promise.all([
      loadConfig().then((cfg) => computeOpening(date, cfg)),
      movementsFor(date),
      prisma.dailyClosing.findMany({
        where: { date },
        select: {
          createdAt: true,
          session: true,
          source: true,
          counterCashInr: true,
          systemCashInr: true,
          stock: true,
        },
      }),
      prisma.jobWorkIntake.aggregate({
        where: { createdAt: { gte: start, lt: end } },
        _count: true,
        _sum: { seedKg: true },
      }),
      prisma.jobWorkDayOutput.findUnique({
        where: { date },
        select: { oilKg: true, cakeKg: true },
      }),
    ]);
    return reply(
      mobileOwner({
        date,
        now,
        opening,
        counts,
        events: moves.jwEvents,
        entries: moves.entries.map((e) => ({
          ...e,
          createdAt: e.createdAt.toISOString(),
        })),
        jobs: intake._count,
        seed: intake._sum.seedKg ?? 0,
        output,
      }),
    );
  } catch {
    return reply({ error: "Could not refresh shop data." }, 503);
  }
}
