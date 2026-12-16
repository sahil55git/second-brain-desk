// One GST document for the A4 print (with the shop's GST settings).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { loadGstSettings } from "@/lib/gstServer";
import { gstFail, ownerOnly } from "@/lib/gstRoute";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  try {
    const [doc, settings] = await Promise.all([prisma.gstDoc.findUnique({ where: { id: params.id } }), loadGstSettings()]);
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ data: { doc, settings } });
  } catch (e) {
    return gstFail(e);
  }
}
