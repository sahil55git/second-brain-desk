import { NextRequest, NextResponse } from "next/server";
import { businessDate } from "@/lib/register";
import { getUser } from "@/lib/registerServer";
import {
  customers,
  efficiency,
  procurement,
  reminders,
} from "@/lib/operationsServer";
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
    const now = Date.now(),
      today = businessDate(now);
    switch (req.nextUrl.searchParams.get("view")) {
      case "buy":
        return reply(await procurement(today));
      case "credit":
        return reply(await customers(today));
      case "mill":
        return reply(await efficiency(today));
      case "today":
        return reply(await reminders(today, now));
      default:
        return reply({ error: "Select a report." }, 400);
    }
  } catch {
    return reply(
      { error: "Could not load this report. Retry when connected." },
      503,
    );
  }
}
