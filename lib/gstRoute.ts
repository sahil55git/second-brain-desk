// GST Desk route helpers: owner only (middleware also blocks staff from /gst and /api/gst).
import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/registerServer";
import { GstLockedError } from "@/lib/gstServer";

export async function ownerOnly(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return { res: NextResponse.json({ error: "Not signed in." }, { status: 401 }) } as const;
  if (!user.isOwner) return { res: NextResponse.json({ error: "Owner access required." }, { status: 403 }) } as const;
  return { user } as const;
}

export function gstFail(e: unknown) {
  if (e instanceof GstLockedError) return NextResponse.json({ error: e.message }, { status: 409 });
  const msg = e instanceof Error ? e.message : "Database error";
  return NextResponse.json({ error: msg }, { status: /16-character|not valid|needs|must/.test(msg) ? 400 : 503 });
}
