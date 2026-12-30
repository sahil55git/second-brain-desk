import { defaultRollout, rollout } from "@/lib/rollout";
import { NextRequest, NextResponse } from "next/server";
import { businessDate } from "@/lib/register";
import { dayRange, getUser, isValidDate } from "@/lib/registerServer";
import { snapshot, systemReport } from "@/lib/systemServer";
import { minutes } from "@/lib/systemReview";
import { postingLock } from "@/lib/posting";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/auditServer";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: string, s = 400) => reply({ error }, s);
function valid(d: unknown): d is string {
  return (
    typeof d === "string" &&
    isValidDate(d) &&
    businessDate(dayRange(d).start) === d &&
    d <= businessDate(Date.now())
  );
}
export async function GET(req: NextRequest) {
  const u = await getUser(req);
  if (!u?.isOwner) return fail("Owner only.", u ? 403 : 401);
  const date = req.nextUrl.searchParams.get("date") ?? businessDate(Date.now());
  const page = Number(req.nextUrl.searchParams.get("page") || 0);
  if (!valid(date) || !Number.isSafeInteger(page) || page < 0 || page > 100000)
    return fail("Check date and page.");
  try {
    return reply(await systemReport(date, page));
  } catch {
    return fail(
      "System checks unavailable. Check the database upgrade and retry.",
      503,
    );
  }
}
export async function POST(req: NextRequest) {
  const u = await getUser(req);
  if (!u?.isOwner) return fail("Owner only.", u ? 403 : 401);
  if (!req.headers.get("content-type")?.includes("application/json"))
    return fail("JSON required.", 415);
  const b = await req.json().catch(() => null);
  const reason = typeof b?.reason === "string" ? b.reason.trim() : "";
  if (!reason || reason.length > 250)
    return fail("Enter a reason of up to 250 characters.");
  try {
    return await prisma.$transaction(
      async (tx) => {
        const action = b.action;
        let before: unknown, after: unknown, key: string;
        if (action === "seal" || action === "open") {
          if (!valid(b.date)) return fail("Check the business date.");
          key = "sealed:" + b.date;
          await postingLock(tx, key);
          const d = await snapshot(tx, b.date);
          if (d.version !== b.version)
            return fail("Records changed. Refresh first.", 409);
          before = d.seal;
          if (action === "seal") {
            if (!d.approved || d.seal || d.checks.pending || d.checks.badCredit || d.checks.badSales || d.checks.badBuy || d.checks.badStock)
              return fail(
                "Resolve pending approvals and ledger discrepancies, then approve closing.",
                409,
              );
            after = await tx.deskSeal.create({
              data: { date: b.date, by: u.username, approval: d.approval },
            });
          } else {
            if (!d.seal) return fail("This day is already open.", 409);
            await tx.deskSeal.delete({ where: { date: b.date } });
          }
        } else if (action === "revoke" || action === "allow") {
          if (typeof b.id !== "string" || !b.id)
            return fail("Select a session.");
          key = "staff:" + b.id;
          await postingLock(tx, key);
          const login = await tx.deskLogin.findUnique({ where: { id: b.id } });
          if (!login || login.revoked || (action === "allow" && login.approved))
            return fail("Session changed. Refresh first.", 409);
          before = login;
          after = await tx.deskLogin.update({
            where: { id: b.id },
            data:
              action === "allow" ? { approved: true } : { revoked: new Date() },
          });
        } else if(action==="rollout"){
          const flags=rollout(b.flags);
          if(!flags)return fail("Check feature switches and Android build.");
          key="desk-rollout";
          await postingLock(tx,key);
          before=rollout((await tx.appSetting.findUnique({where:{key}}))?.data)??defaultRollout;
          if(JSON.stringify(before)!==JSON.stringify(rollout(b.previous)))return fail("Settings changed. Refresh first.",409);
          await tx.appSetting.upsert({where:{key},create:{key,data:flags,updatedBy:u.username},update:{data:flags,updatedBy:u.username}});
          after=flags;
        } else if (action === "policy") {
          const idle = minutes(b.idle);
          if (idle === null || typeof b.approval !== "boolean")
            return fail("Enter 0–1440 minutes.");
          key = "staff-policy";
          await postingLock(tx, key);
          const config = { "staff-idle": idle, "staff-enrol": b.approval };
          before = await tx.appSetting.findMany({
            where: { key: { in: Object.keys(config) } },
          });
          for (const [k, data] of Object.entries(config))
            await tx.appSetting.upsert({
              where: { key: k },
              create: { key: k, data, updatedBy: u.username },
              update: { data, updatedBy: u.username },
            });
          after = config;
        } else return fail("Unknown action.");
        await writeAudit(
          tx,
          u,
          "EDIT",
          "SystemControl",
          key,
          action + " · " + key + " · " + reason,
          before,
          after,
        );
        return reply({ ok: true });
      },
      { timeout: 20000 },
    );
  } catch {
    return fail("Could not save. Refresh before retrying.", 503);
  }
}
