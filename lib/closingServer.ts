import { trackOf } from "./counterTrack";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { dayRange } from "./registerServer";
import { closingReview, postedCredit } from "./dayClosing";
import { paymentWatch } from "./paymentWatch";

export async function loadClosing(tx: Prisma.TransactionClient, date: string) {
  const { start, end } = dayRange(date);
  const entries = await tx.registerEntry.findMany({
    where: { date },
    orderBy: { id: "asc" },
  });
  // Until the versioned trigger is installed, preserve the source-ledger calculation.
  const installed=await tx.deskUpgrade.findUnique({where:{version:"001_integrity"}});
  const totals=installed?await tx.deskRollup.aggregate({where:{date:{lt:date}},_sum:{credit:true,pending:true}}):null;
  const prior = totals?[]:await tx.registerEntry.findMany({
    select: {
      kind: true,
      paymentMode: true,
      createdAt: true,
      details: true,
      amountInr: true,
    },
    where: {
      date: { lt: date },
      OR: [
        { kind: "UDHAAR_IN" },
        // A split ticket carries its pending marker on the first row, even when the credit is on another.
        {
          kind: "SALE",
          details: { path: ["track", "payPending"], equals: true },
        },
        {
          paymentMode: "CREDIT",
          kind: { in: ["SALE", "SALE_RETURN", "FRESH_CRUSH"] },
        },
      ],
    },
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
    openingCredit: totals?Number(totals._sum.credit??0):postedCredit(prior),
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
    earlierPending: totals?(totals._sum.pending??0):prior.filter(
      (r) => r.kind === "SALE" && trackOf(r.details).payPending,
    ).length,
    bills: paymentWatch(
      entries.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    ),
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
