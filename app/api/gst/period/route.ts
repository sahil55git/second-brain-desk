// GST Desk: a tax month — load the GSTR-2B JSON, record ARNs after filing, lock / unlock the month.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { parse2b, validPeriod } from "@/lib/gstDesk";
import { gstFail, ownerOnly } from "@/lib/gstRoute";
import { writeAudit } from "@/lib/auditServer";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const period = b.period;
  if (!validPeriod(period)) return NextResponse.json({ error: "period=YYYY-MM is required" }, { status: 400 });
  const s = (v: unknown, max = 40) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  try {
    const before = await prisma.gstPeriod.findUnique({ where: { period } });
    let data: Prisma.GstPeriodUncheckedUpdateInput = {};
    let summary = "";
    if (b.action === "load2b") {
      const p = parse2b(b.json);
      if (p.error) return NextResponse.json({ error: p.error }, { status: 400 });
      if (p.period && p.period !== period) return NextResponse.json({ error: `This 2B file is for ${p.period}, not ${period}.` }, { status: 400 });
      data = { gstr2b: p.rows as unknown as Prisma.InputJsonValue };
      summary = `Loaded GSTR-2B ${period}: ${p.rows.length} documents`;
    } else if (b.action === "clear2b") {
      data = { gstr2b: Prisma.DbNull };
      summary = `Removed GSTR-2B ${period}`;
    } else if (b.action === "arn") {
      data = { gstr1Arn: s(b.gstr1Arn) || null, gstr1At: s(b.gstr1At, 10) || null, gstr3bArn: s(b.gstr3bArn) || null, gstr3bAt: s(b.gstr3bAt, 10) || null, notes: s(b.notes, 500) || null };
      summary = `Filing details ${period}`;
    } else if (b.action === "lock") {
      data = { lockedAt: new Date(), lockedBy: a.user.name };
      summary = `Locked GST month ${period}`;
    } else if (b.action === "unlock") {
      if (s(b.reason, 200).length < 3) return NextResponse.json({ error: "Give the reason for unlocking a filed month." }, { status: 400 });
      data = { lockedAt: null, lockedBy: null, notes: [before?.notes, `Unlocked ${new Date().toISOString().slice(0, 10)} by ${a.user.name}: ${s(b.reason, 200)}`].filter(Boolean).join("\n").slice(0, 1000) };
      summary = `Unlocked GST month ${period} — ${s(b.reason, 200)}`;
    } else return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    const out = await prisma.$transaction(async (tx) => {
      const row = await tx.gstPeriod.upsert({
        where: { period },
        create: b.action === "clear2b" ? { period } : { ...(data as Prisma.GstPeriodUncheckedCreateInput), period },
        update: data,
      });
      await writeAudit(tx, a.user, "EDIT", "GstPeriod", period, summary, before ? { ...before, gstr2b: undefined } : null, { ...row, gstr2b: undefined });
      return row;
    });
    return NextResponse.json({ data: { ...out, gstr2b: undefined } });
  } catch (e) {
    return gstFail(e);
  }
}
