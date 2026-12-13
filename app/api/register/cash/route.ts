// Cash tally desk — what the system expects in the counter for a date +
// session, plus the counts already saved for that date. Read-only.
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { computeOpening, getUser, isValidDate, loadConfig, movementsFor } from "@/lib/registerServer";
import { cashCutoffMs, toClosingBuckets, type RegisterEntryLike } from "@/lib/register";
import { cashGapFlag } from "@/lib/calculations";
import { loadMemoView } from "@/lib/memoServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const date = req.nextUrl.searchParams.get("date");
  const session = req.nextUrl.searchParams.get("session") === "AFTERNOON" ? "AFTERNOON" : "NIGHT";
  if (!isValidDate(date)) return NextResponse.json({ error: "date=YYYY-MM-DD is required" }, { status: 400 });
  const result = await safeDbCall(async () => {
    const cfg = await loadConfig();
    const [opening, { entries, jwEvents }, saved] = await Promise.all([
      computeOpening(date, cfg),
      movementsFor(date),
      prisma.dailyClosing.findMany({
        where: { date, OR: [{ source: null }, { source: { not: "register-stock" } }] },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const cutoff = cashCutoffMs(date, session, Date.now());
    const buckets = toClosingBuckets(opening.value, entries as unknown as RegisterEntryLike[], jwEvents, cutoff);
    const { systemCash } = cashGapFlag(buckets, 0);
    // Memo-sheet totals live in their own tables; they only change the EXPECTED cash shown here.
    const view = await loadMemoView(date, entries as unknown as RegisterEntryLike[], jwEvents, cutoff, buckets.cashInOpening);
    const last = (s: string) => saved.filter((c) => c.session === s).slice(-1)[0] || null;
    const pick = (c: (typeof saved)[number] | null) => {
      if (!c) return null;
      const { quickCashText, ...denoms } = (c.denoms ?? {}) as Record<string, unknown>;
      return { id: c.id, createdAt: c.createdAt, updatedAt: c.updatedAt, counted: c.counterCashInr, system: c.systemCashInr, diff: c.cashDiffInr, mismatch: c.cashMismatch, denoms: c.denoms == null ? null : denoms, quickCashText: typeof quickCashText === "string" ? quickCashText : "" };
    };
    return { opening: opening.value, buckets, systemCash, ...view, sessions: { AFTERNOON: pick(last("AFTERNOON")), NIGHT: pick(last("NIGHT")) } };
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  return NextResponse.json({ data: result.data });
}
