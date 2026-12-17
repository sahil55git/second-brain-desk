import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getUser, isValidDate, dayRange } from "@/lib/registerServer";
import { businessDate } from "@/lib/register";
import { approvalError, closingReview, creditChange } from "@/lib/dayClosing";
import { writeAudit } from "@/lib/auditServer";

export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error: string, status: number) => reply({ error }, status);

async function load(tx: Prisma.TransactionClient, date: string) {
  const { start, end } = dayRange(date);
  const entries = await tx.registerEntry.findMany({
    where: { date },
    orderBy: { id: "asc" },
  });
  const prior = await tx.registerEntry.groupBy({
    by: ["kind", "paymentMode"],
    where: {
      date: { lt: date },
      OR: [
        { kind: "UDHAAR_IN" },
        {
          paymentMode: "CREDIT",
          kind: { in: ["SALE", "SALE_RETURN", "FRESH_CRUSH"] },
        },
      ],
    },
    _sum: { amountInr: true },
  });
  const counts = await tx.dailyClosing.findMany({
    where: { date, session: "NIGHT" },
    orderBy: { id: "asc" },
  });
  const expenses = await tx.expense.findMany({
    where: { date },
    orderBy: { id: "asc" },
  });
  const intake = await tx.jobWorkIntake.findMany({
    where: { createdAt: { gte: start, lt: end } },
    select: { id: true, seedKg: true, updatedAt: true },
    orderBy: { id: "asc" },
  });
  const output = await tx.jobWorkDayOutput.findUnique({ where: { date } });
  const report = closingReview({
    date,
    counts,
    expenses,
    output,
    seed: Number(intake.reduce((n, r) => n + r.seedKg, 0).toFixed(3)),
    openingCredit: prior.reduce(
      (n, r) => n + creditChange(r.kind, r.paymentMode, r._sum.amountInr ?? 0),
      0,
    ),
    rows: entries.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  });
  const version = createHash("sha256")
    .update(JSON.stringify([report, entries, counts, expenses, intake, output]))
    .digest("hex");
  const key = "night-close:" + date;
  const last = await tx.auditLog.findFirst({
    where: {
      entity: "OwnerReview",
      action: "APPROVE",
      entityId: key,
      isOwner: true,
    },
    orderBy: [{ at: "desc" }, { id: "desc" }],
  });
  const approval = last?.after as {
    version: string;
    verified: string;
    note: string;
  } | null;
  return {
    report,
    version,
    key,
    previous: last?.id ?? "",
    approved: approval?.version === version,
    last: last && {
      by: last.by,
      at: last.at,
      verified: approval?.verified,
      note: approval?.note,
    },
  };
}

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
        const current = await load(tx, date);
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
