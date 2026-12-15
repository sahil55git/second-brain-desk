import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/registerServer";
import { gate } from "@/lib/staffGate";
import { prisma, safeDbCall } from "@/lib/db";
import { postingLock } from "@/lib/posting";
import { writeAudit } from "@/lib/auditServer";

// A check also closes an unseen token. A delayed POST cannot commit after a negative answer.
export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user?.username) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const denied = await gate(user, ["sale", "cashier"]);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  const id = body?.attempt, billId = body?.billId, action = body?.action;
  if (user.username !== body?.operator || typeof id !== "string" || !/^p[a-f0-9]{32}$/.test(id) ||
      typeof billId !== "string" || !billId || billId.length > 100 ||
      !["cashOk", "upiOk", "paidLater", "settle"].includes(action)) {
    return NextResponse.json({ error: "Invalid payment check." }, { status: 400 });
  }
  const result = await safeDbCall(() => prisma.$transaction(async tx => {
    await postingLock(tx, "payment:" + id);
    const existing = await tx.paymentAttempt.findUnique({ where: { id } });
    if (existing && (existing.operator !== user.username || existing.billId !== billId || existing.action !== action)) return null;
    const outcome = existing ?? await tx.paymentAttempt.create({ data: {
      id, operator: user.username, billId, action, posted: false,
    } });
    await writeAudit(tx, user, "EDIT", "RegisterEntry", billId,
      "Payment check " + id.slice(-8) + " · " + action + (outcome.posted ? " posted" : " not posted, request closed"));
    return { attempt: id, posted: outcome.posted, at: outcome.at };
  }));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  if (!result.data) return NextResponse.json({ error: "Check the original account and bill." }, { status: 409 });
  return NextResponse.json(result.data);
}
