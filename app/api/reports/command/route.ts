import { NextRequest, NextResponse } from "next/server";
import { getUser, dayRange, isValidDate } from "@/lib/registerServer";
import { businessDate } from "@/lib/register";
import { commandDay, commandEnabled } from "@/lib/commandServer";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/auditServer";
import { postingLock } from "@/lib/posting";
export const dynamic = "force-dynamic";
const send = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
function valid(v: unknown): v is string {
  return (
    typeof v === "string" &&
    isValidDate(v) &&
    businessDate(dayRange(v).start) === v
  );
}
async function route(req: NextRequest, post: boolean) {
  const u = await getUser(req);
  if (!u?.isOwner || !u.username)
    return send({ error: "Owner only" }, u ? 403 : 401);
  try {
    if (!(await commandEnabled()))
      return send(
        { error: "Owner command centre disabled in System checks." },
        403,
      );
    if (!post) {
      const date =
        req.nextUrl.searchParams.get("date") ?? businessDate(Date.now());
      if (!valid(date) || date > businessDate(Date.now()))
        return send({ error: "Check date." }, 400);
      return send(await commandDay(date, u.username));
    }
    if (!req.headers.get("content-type")?.includes("application/json"))
      return send({ error: "JSON required." }, 415);
    const b = await req.json().catch(() => null);
    const text = typeof b?.text === "string" ? b.text.trim() : "";
    if (
      !b ||
      (!b.id && (!valid(b.due) || !text || text.length > 240)) ||
      (b.id && typeof b.id !== "string")
    )
      return send({ error: "Check task and due date." }, 400);
    const where = { username: u.username, createdVia: "command", doneAt: null };
    return await prisma.$transaction(async (tx) => {
      await postingLock(tx, "command:" + u.username);
      if (b.id) {
        const prior = await tx.task.findFirst({
          where: { ...where, id: b.id },
        });
        if (!prior) return send({ error: "Refresh the task list." }, 409);
        const done = await tx.task.update({
          where: { id: b.id },
          data: { doneAt: new Date() },
        });
        await writeAudit(
          tx,
          u,
          "EDIT",
          "OwnerReview",
          done.id,
          "Completed follow-up",
          prior,
          done,
        );
      } else {
        const fields = { ...where, text, due: b.due };
        if (!(await tx.task.findFirst({ where: fields }))) {
          const saved = await tx.task.create({ data: fields });
          await writeAudit(
            tx,
            u,
            "CREATE",
            "OwnerReview",
            saved.id,
            "Created follow-up",
            undefined,
            saved,
          );
        }
      }
      return send({ ok: true });
    });
  } catch {
    return send(
      { error: "Could not load or save. Refresh and check before retrying." },
      503,
    );
  }
}
export function GET(req: NextRequest) {
  return route(req, false);
}
export function POST(req: NextRequest) {
  return route(req, true);
}
