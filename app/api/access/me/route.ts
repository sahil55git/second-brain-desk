// The signed-in user's access: profile name and permissions (fresh from the database).
import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { accessFor } from "@/lib/accessServer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!token) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const username = (token.username as string) || "";
  const a = username ? await accessFor(username) : null;
  if (!a) return NextResponse.json({ error: "Could not verify this profile." }, { status: 503 });
  if (!a.active) return NextResponse.json({ error: "This login is switched off." }, { status: 403 });
  return NextResponse.json({ data: { name: a.name, isOwner: a.isOwner, profileKey: a.profileKey, profileName: a.profileName, perms: a.perms } });
}
