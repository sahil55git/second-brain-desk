import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/registerServer";
import { featureOn } from "@/lib/featuresServer";
import { runAi } from "@/lib/aiProvider";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(req: NextRequest) {
  const fail = (error: string, status: number) =>
    NextResponse.json({ error }, { status });
  try {
    const user = await getUser(req);
    if (!user) return fail("Sign in again.", 401);
    if (!user.isOwner || !(await featureOn("askBusiness")))
      return fail("Owner access and Ask Business are required.", 403);
    if (!req.headers.get("content-type")?.includes("application/json"))
      return fail("Expected JSON", 415);
    const body = await req.json().catch(() => null);
    // Whitelist aggregate numbers only. Never forward arbitrary text or register rows.
    const totals = (row: Record<string, unknown> | undefined) => {
      const result: Record<string, number> = {};
      for (const key of [
        "postedRows",
        "gross",
        "returns",
        "net",
        "expenses",
        "collections",
        "credit",
      ]) {
        const value = row?.[key];
        if (typeof value !== "number" || !Number.isFinite(value)) return null;
        result[key] = value;
      }
      return result;
    };
    const today = totals(body?.current),
      yesterday = totals(body?.prior);
    if (!today || !yesterday || !today.postedRows)
      return fail("Refresh the register totals.", 400);
    const answer = await runAi(
      "Summarise only these Quick Register INR totals for an oil shop owner in three short plain-English bullets: sales, credit and collections, one concrete check. Today may be incomplete. A day with no rows has unknown activity. Net is after returns, not profit or cash. Do not infer fraud, causes or future results.",
      JSON.stringify({ today, yesterday }),
    );
    if (!answer.ok || !answer.text)
      return fail("AI unavailable. The recorded totals remain available.", 503);
    return NextResponse.json(
      { text: answer.text, provider: answer.provider },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return fail("Could not prepare a briefing.", 503);
  }
}
