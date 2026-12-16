// GST Desk: ITC decision per purchase bill (eligible / blocked / ineligible), reverse charge, month ITC is taken in.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { gstinOk, validPeriod } from "@/lib/gstDesk";
import { gstFail, ownerOnly } from "@/lib/gstRoute";
import { writeAudit } from "@/lib/auditServer";

export const dynamic = "force-dynamic";
const ITC = ["ELIGIBLE", "INELIGIBLE", "BLOCKED", "UNREVIEWED"];

export async function POST(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  const b = (await req.json().catch(() => ({}))) as { items?: unknown };
  const items = (Array.isArray(b.items) ? b.items : []) as Record<string, unknown>[];
  if (!items.length || items.length > 500) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  for (const it of items) {
    if (typeof it.billId !== "string" || !it.billId) return NextResponse.json({ error: "Missing bill." }, { status: 400 });
    if (it.itc !== undefined && !ITC.includes(it.itc as string)) return NextResponse.json({ error: "Unknown ITC status." }, { status: 400 });
    if (it.itcPeriod && !validPeriod(it.itcPeriod)) return NextResponse.json({ error: "ITC month must be YYYY-MM." }, { status: 400 });
    if (typeof it.supplierGstin === "string" && it.supplierGstin && !gstinOk(it.supplierGstin)) return NextResponse.json({ error: `Supplier GSTIN ${it.supplierGstin} is not valid.` }, { status: 400 });
  }
  try {
    await prisma.$transaction(async (tx) => {
      const locked = await tx.gstPeriod.findMany({ where: { lockedAt: { not: null } }, select: { period: true } });
      const lockedSet = new Set(locked.map((p) => p.period));
      const bills = await tx.purchaseBill.findMany({ where: { id: { in: items.map((i) => i.billId as string) } }, select: { id: true, date: true } });
      const dateOf = new Map(bills.map((x) => [x.id, x.date]));
      for (const it of items) {
        const id = it.billId as string;
        if (!dateOf.has(id)) throw new Error("A purchase bill was not found.");
        const prev = await tx.gstPurchaseInfo.findUnique({ where: { billId: id } });
        const month = (it.itcPeriod as string) || prev?.itcPeriod || (dateOf.get(id) as string).slice(0, 7);
        if (lockedSet.has(month) || (prev?.itcPeriod && lockedSet.has(prev.itcPeriod))) throw new Error(`ITC month ${month} is locked (filed). Unlock it first.`);
        const data = {
          ...(it.itc !== undefined ? { itc: it.itc as string } : {}),
          ...(it.reverseCharge !== undefined ? { reverseCharge: it.reverseCharge === true } : {}),
          ...(it.itcPeriod !== undefined ? { itcPeriod: (it.itcPeriod as string) || null } : {}),
          ...(typeof it.supplierGstin === "string" ? { supplierGstin: it.supplierGstin.toUpperCase() || null } : {}),
          ...(typeof it.note === "string" ? { note: it.note.slice(0, 200) } : {}),
          updatedBy: a.user.name,
        };
        const out = await tx.gstPurchaseInfo.upsert({ where: { billId: id }, create: { billId: id, ...data }, update: data });
        await writeAudit(tx, a.user, "EDIT", "GstPurchaseInfo", id, `ITC ${out.itc}${out.reverseCharge ? " · RCM" : ""} for purchase bill`, prev, out);
      }
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/locked|not found/.test(msg)) return NextResponse.json({ error: msg }, { status: 409 });
    return gstFail(e);
  }
}
