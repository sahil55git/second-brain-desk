import {prisma} from "@/lib/db";
// Used only by middleware.ts (which cannot reach the database itself): returns one
// user's access. Guarded by a secret header derived from NEXTAUTH_SECRET.
import { NextRequest, NextResponse } from "next/server";
import { accessFor } from "@/lib/accessServer";
import { internalKey } from "@/lib/accessKey";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const key = await internalKey();
  if (!key || req.headers.get("x-access-key") !== key) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const u = req.nextUrl.searchParams.get("u") || "";
  const a = u ? await accessFor(u) : null;
  if (!a) return NextResponse.json({ data: null }); // database down
  const id=req.headers.get("x-desk-login");
  const registered=id?await prisma.deskLogin.findFirst({where:{id,username:u,revoked:null,approved:true},select:{id:true}}):null;
  const allowed=id?!!registered:!(await prisma.appSetting.findUnique({where:{key:"staff-enrol"}}))?.data;
  return NextResponse.json({ data: { active: a.active&&allowed, isOwner: a.isOwner, perms: a.perms } });
}
