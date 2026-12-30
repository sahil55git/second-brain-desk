import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/registerServer";
import { prisma } from "@/lib/db";
import { rollout, defaultRollout } from "@/lib/rollout";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const u = await getUser(req);
  if (!u) return new NextResponse(null, { status: 401 });
  const flags =
    rollout(
      (await prisma.appSetting.findUnique({ where: { key: "desk-rollout" } }))
        ?.data,
    ) ?? defaultRollout;
  const row = flags.sync
    ? await prisma.counterRevision.findUnique({ where: { id: "counter" } })
    : null;
  return NextResponse.json(
    { revision: String(row?.revision ?? 0), enabled: flags.sync },
    { headers: { "Cache-Control": "private,no-store" } },
  );
}
