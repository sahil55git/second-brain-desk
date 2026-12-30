import {postDocument} from "@/lib/deskPosting";
import { gate, restricted, unavailable } from "@/lib/staffGate";
import { getUser } from "@/lib/registerServer";
import { staffLimit } from "@/lib/approval";
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const denied = await gate(user, ["expense", "correct"]);
  if (denied) return denied;
  const result = await safeDbCall(() =>
    prisma.expense.findMany({
      orderBy: { createdAt: "desc" },
      include: { party: { select: { id: true, name: true } } },
    })
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 503 });
  }
  return NextResponse.json({ data: result.data });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const denied = await gate(user, ["expense"]);
  if (denied) return denied;
  const body = await req.json();
  const { date, category, amountInr, partyId, paymentMode, notes } = body;

  if (!date || typeof date !== "string") {
    return NextResponse.json({ error: "date is required" }, { status: 400 });
  }
  if (!category || typeof category !== "string" || !category.trim()) {
    return NextResponse.json({ error: "category is required" }, { status: 400 });
  }
  if (typeof amountInr !== "number" && typeof amountInr !== "string") {
    return NextResponse.json({ error: "amountInr is required" }, { status: 400 });
  }
  const amount = Number(amountInr);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "amountInr must be a positive number" }, { status: 400 });
  }

  if (!user.isOwner) {
    const lim = await safeDbCall(() => prisma.appSetting.findUnique({ where: { key: "approvals" } }));
    if (!lim.ok) return unavailable();
    if (amount > staffLimit(lim.data?.data)) {
      await restricted(user, "Expense over limit on direct desk");
      return NextResponse.json({ error: "Enter this expense in Quick Register for owner approval." }, { status: 403 });
    }
  }
  const result = await safeDbCall(() => prisma.$transaction(async tx => postDocument(tx,user,"Expense",body,id=>tx.expense.findUnique({where:{id},include:{party:{select:{id:true,name:true}}}}),async()=> {
    const saved = await tx.expense.create({
      data: {
        date,
        category: category.trim(),
        amountInr: amount,
        partyId: partyId || null,
        paymentMode: normalizeMode(paymentMode, "CASH"),
        notes: notes || null,
      },
      include: { party: { select: { id: true, name: true } } },
    });

    return saved;
  })));

  if (!result.ok) {
    if (/Save reference conflict|Invalid save reference/.test(result.error))return NextResponse.json({error:"Check the previous save before retrying."},{status:409});
    return NextResponse.json({ error: result.error }, { status: 503 });
  }
  return NextResponse.json({ data: result.data }, { status: 201 });
}

const VALID_MODES = ["CASH", "UPI", "BANK", "CREDIT", "OTHER"];
function normalizeMode(v: unknown, fallback: string): "CASH" | "UPI" | "BANK" | "CREDIT" | "OTHER" {
  const s = typeof v === "string" ? v.toUpperCase() : "";
  return (VALID_MODES.includes(s) ? s : fallback) as
    | "CASH"
    | "UPI"
    | "BANK"
    | "CREDIT"
    | "OTHER";
}
