import { accessFor } from "@/lib/accessServer";
import { visibleEntries } from "@/lib/access";
import { unavailable } from "@/lib/staffGate";
// Quick Register — entries for a date range (month report / accountant CSV).
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser, isValidDate } from "@/lib/registerServer";

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return NextResponse.json({ error: "from/to=YYYY-MM-DD are required" }, { status: 400 });
  }
  const result = await safeDbCall(() =>
    prisma.registerEntry.findMany({
      where: { date: { gte: from, lte: to } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    })
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  if (user.isOwner) return NextResponse.json({ data: result.data });
  const acc = await accessFor(user.username);
  if (!acc) return unavailable();
  if (!acc.active) return NextResponse.json({ error: "Login disabled" }, { status: 403 });
  // Shared cashier screens need colleagues' sale rows, never their other ledger entries.
  const p = acc.perms;
  const rows = result.data.filter(r => (p.fn.cashier && p.fn.sale && (r.kind === "SALE" || r.kind === "SALE_RETURN")) ||
    !p.hide.others || (r.createdByName && r.createdByName === user.name));
  return NextResponse.json({ data: visibleEntries(rows, { ...p, hide: { ...p.hide, others: false } }, user.name) });
}
