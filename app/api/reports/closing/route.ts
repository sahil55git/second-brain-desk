import { loadClosing } from "@/lib/closingServer";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getUser, isValidDate, dayRange } from "@/lib/registerServer";
import { businessDate } from "@/lib/register";
import { approvalError } from "@/lib/dayClosing";
import { writeAudit } from "@/lib/auditServer";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: string, status: number) => reply({ error }, status);

async function handle(req: NextRequest, save: boolean) {
  try {
    const user = await getUser(req);
    if (!user) return fail("Sign in again.", 401);
    if (!user.isOwner) return fail("Owner only.", 403);
    const date = req.nextUrl.searchParams.get("date");
    if (
      !isValidDate(date) ||
      businessDate(dayRange(date).start) !== date ||
      date > businessDate(Date.now())
    )
      return fail("Choose a valid business date through today.", 400);
    if (save && !req.headers.get("content-type")?.includes("application/json"))
      return fail("Expected JSON.", 415);
    const body = save ? await req.json().catch(() => null) : null;
    return await prisma.$transaction(
      async (tx) => {
        const current = await loadClosing(tx, date);
        if (!save) return reply(current);
        if (
          body?.version !== current.version ||
          body?.previous !== current.previous ||
          current.approved
        )
          return fail(
            "This report changed or was approved. Refresh before continuing.",
            409,
          );
        const error = approvalError(current.report, body.verified, body.note);
        if (error) return fail(error, 400);
        const snapshot = {
          version: current.version,
          report: current.report,
          verified: body.verified,
          note: body.note.trim(),
        };
        await writeAudit(
          tx,
          user,
          "APPROVE",
          "OwnerReview",
          current.key,
          "Approved night closing " + date,
          undefined,
          snapshot,
        );
        return reply({ ok: true });
      },
      { isolationLevel: "Serializable", timeout: 15000 },
    );
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "P2034") {
      return fail("Another update was saved. Refresh to review the latest closing.", 409);
    }
    return fail("Unable to verify closing. Refresh before retrying.", 503);
  }
}
export function GET(req: NextRequest) {
  return handle(req, false);
}
export function POST(req: NextRequest) {
  return handle(req, true);
}
