// GST Desk: one month — documents, GSTR-1, GSTR-3B, purchases with ITC, 2B match, checks.
import { NextRequest, NextResponse } from "next/server";
import { loadMonth } from "@/lib/gstMonthServer";
import { validPeriod } from "@/lib/gstDesk";
import { gstFail, ownerOnly } from "@/lib/gstRoute";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  const period = req.nextUrl.searchParams.get("period");
  if (!validPeriod(period)) return NextResponse.json({ error: "period=YYYY-MM is required" }, { status: 400 });
  try {
    const { openRows, ...data } = await loadMonth(period);
    void openRows;
    // the 2B file itself stays on the server; the match result is sent
    return NextResponse.json({ data: { ...data, periodRow: data.periodRow ? { ...data.periodRow, gstr2b: null } : null } });
  } catch (e) {
    return gstFail(e);
  }
}
