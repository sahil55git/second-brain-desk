import { gate } from "@/lib/staffGate";
// Quick stock tally — the Daily Closing desk's 10-product oil-stock count,
// entered from the Quick Register. Stored on the same DailyClosing row as
// that session's cash count (Tally 1 = AFTERNOON, Tally 2 = NIGHT), so the
// Daily Closing desk, Reports and the triage list all see one record.
// Computed server-side with the desk's own functions (lib/stockTally.ts ->
// lib/calculations.ts); staff and owner may both enter counts.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser, isValidDate } from "@/lib/registerServer";
import { STOCK_PRODUCTS } from "@/lib/calculations";
import { buildTally, sessionStamp, stockKg, type TallyInput } from "@/lib/stockTally";
import { postingLock } from "@/lib/posting";
import { writeAudit } from "@/lib/auditServer";
import { businessDate } from "@/lib/register";

export const dynamic = "force-dynamic";

const SOURCES = ["register", "register-stock"];
const previousDate = (date: string) => businessDate(sessionStamp(date, "NIGHT").getTime() - 86400000);

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const denied = await gate(user, ["stock"]);
  if (denied) return denied;
  const date = req.nextUrl.searchParams.get("date");
  if (!isValidDate(date)) return NextResponse.json({ error: "date=YYYY-MM-DD is required" }, { status: 400 });
  const result = await safeDbCall(async () => {
    const [prior, todays, yesterdayClosing] = await Promise.all([
      prisma.dailyClosing.findMany({
        where: { date: { lte: date } },
        orderBy: { createdAt: "desc" },
        take: 60,
        select: { id: true, date: true, session: true, source: true, createdAt: true, stock: true },
      }),
      prisma.dailyClosing.findMany({ where: { date }, orderBy: { createdAt: "asc" } }),
      prisma.dailyClosing.findMany({
        where: { date: previousDate(date), session: "NIGHT" },
        orderBy: { createdAt: "desc" },
        select: { date: true, session: true, stock: true },
      }),
    ]);
    // "Yesterday" for a session = the most recent count before it, never the
    // session's own earlier save (so re-opening a count to correct it works).
    const yesterdayFor = (session: "AFTERNOON" | "NIGHT") => {
      const rows = prior
        .filter((p) => !(p.date === date && p.session === session && SOURCES.includes(p.source || "")))
        .map((p) => ({ createdAt: sessionStamp(p.date, p.session), stock: (p.stock as Record<string, TallyInput>) || null }));
      const t = buildTally(rows, {}, sessionStamp(date, session));
      return Object.fromEntries(t.rows.map((r) => [r.key, r.computed.yesterday]));
    };
    const last = (session: "AFTERNOON" | "NIGHT") =>
      todays.filter((c) => c.session === session && c.stock && Object.keys(c.stock as object).length).slice(-1)[0] || null;
    const dayOpening = buildTally(
      yesterdayClosing.map((row) => ({ createdAt: sessionStamp(row.date, row.session), stock: row.stock as Record<string, TallyInput> | null })),
      {},
      sessionStamp(date, "AFTERNOON")
    );
    return {
      date,
      products: STOCK_PRODUCTS,
      opening: Object.fromEntries(dayOpening.rows.map((r) => [r.key, r.computed.yesterday])),
      yesterday: { AFTERNOON: yesterdayFor("AFTERNOON"), NIGHT: yesterdayFor("NIGHT") },
      sessions: { AFTERNOON: last("AFTERNOON"), NIGHT: last("NIGHT") },
    };
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  return NextResponse.json({ data: result.data });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const denied = await gate(user, ["stock"]);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const session = body.session === "NIGHT" ? "NIGHT" : body.session === "AFTERNOON" ? "AFTERNOON" : null;
  if (!session || !isValidDate(body.date)) {
    return NextResponse.json({ error: "date and session (AFTERNOON|NIGHT) are required" }, { status: 400 });
  }
  // A count may be entered late (e.g. yesterday's closing count typed the next
  // morning). Never for the future; staff may go back one day, the owner further.
  const todayIst = businessDate(Date.now());
  const yesterdayIst = businessDate(Date.now() - 86400000);
  if (body.date > todayIst) return NextResponse.json({ error: "A stock count cannot be dated in the future." }, { status: 400 });
  if (!user.isOwner && body.date < yesterdayIst) {
    return NextResponse.json({ error: "Staff can enter today's or yesterday's stock. Ask the owner for older days." }, { status: 403 });
  }
  const date: string = body.date;
  const fromPreviousClose = body.basis === "previous-close";
  const input: Record<string, TallyInput> = {};
  for (const p of STOCK_PRODUCTS) {
    const r = body.stock?.[p.key];
    if (!r) continue;
    const fields = ["today", "reportSale", "yesterdayOverride", "stockAdded", "stockOtherOut"] as const;
    const values: TallyInput = {};
    for (const field of fields) {
      const raw: unknown = r[field];
      if (raw === undefined) continue;
      const amount = stockKg(raw);
      if (raw !== null && raw !== "" && amount === null) {
        return NextResponse.json({ error: `${p.label}: enter a valid non-negative weight.` }, { status: 400 });
      }
      values[field] = amount;
    }
    input[p.key] = values;
  }
  if (!Object.values(input).some((v) => v.today != null)) {
    return NextResponse.json({ error: "Enter at least one product's count." }, { status: 400 });
  }

  const result = await safeDbCall(() => prisma.$transaction(async (tx) => {
    await postingLock(tx, `stock-tally:${date}:${session}`);
    const now = new Date();
    const existing = await tx.dailyClosing.findFirst({
      where: { date, session, source: { in: SOURCES } },
      orderBy: { createdAt: "desc" },
    });
    const at = sessionStamp(date, session);
    const prior = await tx.dailyClosing.findMany({
      where: fromPreviousClose
        ? { date: previousDate(date), session: "NIGHT" }
        : { date: { lte: date }, ...(existing ? { NOT: { id: existing.id } } : {}) },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      ...(fromPreviousClose ? {} : { take: 60 }),
      select: { date: true, session: true, stock: true },
    });
    const lastWithStock = existing?.stock ? existing : await tx.dailyClosing.findFirst({
      where: { date, session, stock: { not: Prisma.DbNull } },
      orderBy: { createdAt: "desc" },
    });
    const saved = (lastWithStock?.stock ?? {}) as Record<string, TallyInput>;
    for (const [key, values] of Object.entries(input)) {
      // Older callers omit movement fields. Retain the saved figures unless explicitly cleared.
      if (values.stockAdded === undefined) values.stockAdded = saved[key]?.stockAdded;
      if (values.stockOtherOut === undefined) values.stockOtherOut = saved[key]?.stockOtherOut;
    }
    const tally = buildTally(
      prior.map((p) => ({ createdAt: sessionStamp(p.date, p.session), stock: (p.stock as Record<string, TallyInput>) || null })),
      input,
      at
    );
    const stock: Record<string, unknown> = {};
    for (const r of tally.rows) if (r.computed.today !== null) stock[r.key] = r.computed;

    // Attach to this session's register row if there is one; else a stock-only row.
    const row = existing
      ? await tx.dailyClosing.update({ where: { id: existing.id }, data: { stock: stock as Prisma.InputJsonValue } })
      : await tx.dailyClosing.create({
          // back-dated counts take their own date's time slot so later lookups order them correctly
          data: { date, session, stock: stock as Prisma.InputJsonValue, source: "register-stock", createdAt: date === todayIst ? now : at },
        });
    await writeAudit(tx, user, lastWithStock ? "EDIT" : "CREATE", "DailyClosing", row.id, `Stock tally ${date} ${session}`, lastWithStock?.stock, stock);
    return { row, counted: tally.counted, flagged: tally.flagged };
  }));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  return NextResponse.json({ data: result.data }, { status: 201 });
}
