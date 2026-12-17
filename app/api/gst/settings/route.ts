// GST Desk settings: series prefixes, filing frequency, CA contact; own GSTIN / name / address live in BusinessSettings.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { loadGstSettings } from "@/lib/gstServer";
import { SERIES_KEYS, gstinOk, stateCodeOf, STATE_CODES, validPrefix } from "@/lib/gstDesk";
import { gstFail, ownerOnly } from "@/lib/gstRoute";
import { writeAudit } from "@/lib/auditServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  try {
    return NextResponse.json({ data: await loadGstSettings() });
  } catch (e) {
    return gstFail(e);
  }
}

export async function PUT(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const gstin = typeof b.gstin === "string" ? b.gstin.replace(/\s+/g, "").toUpperCase() : "";
  if (gstin && !gstinOk(gstin)) return NextResponse.json({ error: "Your GSTIN is not valid (format or check digit)." }, { status: 400 });
  const prefixes = (b.prefixes && typeof b.prefixes === "object" ? b.prefixes : {}) as Record<string, unknown>;
  const clean: Record<string, string> = {};
  for (const k of SERIES_KEYS) {
    const v = typeof prefixes[k] === "string" ? (prefixes[k] as string).trim().toUpperCase() : k;
    if (!validPrefix(v)) return NextResponse.json({ error: `Prefix for ${k} must be 1–4 letters or digits (keeps the number within 16 characters).` }, { status: 400 });
    clean[k] = v;
  }
  if (new Set(Object.values(clean)).size !== SERIES_KEYS.length) return NextResponse.json({ error: "Each series needs its own prefix." }, { status: 400 });
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const data = { prefixes: clean, frequency: b.frequency === "QRMP" ? "QRMP" : "MONTHLY", counterAlways: b.counterAlways === true, caName: s(b.caName, 80), caPhone: s(b.caPhone, 20), caEmail: s(b.caEmail, 120), bank: s(b.bank, 300) };
  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.appSetting.findUnique({ where: { key: "gst" } });
      await tx.appSetting.upsert({ where: { key: "gst" }, create: { key: "gst", data, updatedBy: a.user.name }, update: { data, updatedBy: a.user.name } });
      const biz: Record<string, string> = {};
      if (gstin) {
        biz.gstin = gstin;
        biz.state = STATE_CODES[gstin.slice(0, 2)];
      }
      if (typeof b.businessName === "string" && b.businessName.trim()) biz.businessName = b.businessName.trim().slice(0, 120);
      if (typeof b.address === "string") biz.address = b.address.trim().slice(0, 300);
      if (!gstin && typeof b.state === "string" && stateCodeOf(b.state)) biz.state = STATE_CODES[stateCodeOf(b.state)];
      if (Object.keys(biz).length) await tx.businessSettings.upsert({ where: { id: "singleton" }, create: { id: "singleton", ...biz }, update: biz });
      await writeAudit(tx, a.user, "EDIT", "GstPeriod", "settings", "GST Desk settings changed", before?.data ?? null, { ...data, ...biz });
    });
    return NextResponse.json({ data: await loadGstSettings() });
  } catch (e) {
    return gstFail(e);
  }
}
