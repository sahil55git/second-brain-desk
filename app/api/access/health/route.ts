import { defaultRollout, rollout } from "@/lib/rollout";
import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/registerServer";
import { prisma } from "@/lib/db";
import { metric, minutes } from "@/lib/systemReview";
export const dynamic = "force-dynamic";
async function config(){return rollout((await prisma.appSetting.findUnique({where:{key:"desk-rollout"}}))?.data)??defaultRollout}
export async function GET(req: NextRequest) {
  const u = await getUser(req);
  if (!u) return new NextResponse(null, { status: 401 });
  const row = await prisma.appSetting.findUnique({
    where: { key: "staff-idle" },
  });
  return NextResponse.json(
    { android:(await config()).android, timeout: u.isOwner ? 0 : (minutes(row?.data) ?? 0) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
export async function POST(req: NextRequest) {
  const u = await getUser(req);
  if (!u) return new NextResponse(null, { status: 401 });
  const m = metric(await req.json().catch(() => null));
  if (!m) return new NextResponse(null, { status: 400 });
  if(! (await config()).errors)return new NextResponse(null,{status:204});
  const login = u.username;
  // Coalesce bursts on the server without recording raw messages or transaction data.
  const recent = await prisma.deskEvent.findFirst({
    where: { login, code: m.code, at: { gt: new Date(Date.now() - 60000) } },
    select: { id: true },
  });
  if (!recent) await prisma.deskEvent.create({ data: { login, ...m } });
  return new NextResponse(null, { status: 204 });
}
