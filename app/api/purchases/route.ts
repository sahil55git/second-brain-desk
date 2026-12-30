import {postDocument} from "@/lib/deskPosting";
import { gate } from "@/lib/staffGate";
// Purchase bills (erp-architecture-plan.md, Phase 2). Like Sales but the
// bill number comes from the SUPPLIER (we don't allocate it), so there's no
// counter to increment. GST is still computed server-side for our records.
import { postingLock, supplierYear } from "@/lib/posting";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma, safeDbCall } from "@/lib/db";
import { computeLine, computeTotals, gstTreatment, type GstLineInput } from "@/lib/gst";
import { getUser } from "@/lib/registerServer";
import { accessFor } from "@/lib/accessServer";
import { stripBillCost } from "@/lib/access";

const SETTINGS_ID = "singleton";

interface IncomingLine {
  itemId?: string | null;
  name?: string;
  hsnCode?: string | null;
  qty?: number | string;
  unit?: string;
  rateInr?: number | string;
  gstRatePct?: number | string;
}

export async function GET(req: NextRequest) {
  // A profile with "rates and costs" hidden gets the bills with every rupee figure removed.
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  let hideCost = false;
  if (!user.isOwner) {
    const acc = await accessFor(user.username);
    if (!acc?.active) return NextResponse.json({ error: "Cannot verify profile." }, { status: 403 });
    const perms = acc.perms;
    hideCost = perms.hide.rates;
  }
  const result = await safeDbCall(() =>
    prisma.purchaseBill.findMany({
      orderBy: { createdAt: "desc" },
      include: { lineItems: true, party: { select: { id: true, name: true } } },
    })
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 503 });
  }
  return NextResponse.json({ data: hideCost ? stripBillCost(JSON.parse(JSON.stringify(result.data)) as object[]) : result.data });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const denied = await gate(user, ["purchase"]);
  if (denied) return denied;
  const body = await req.json();
  const { partyId, billNo, date, paymentMode, notes } = body;
  const rawLines: IncomingLine[] = Array.isArray(body.lineItems) ? body.lineItems : [];

  if (!partyId || typeof partyId !== "string") {
    return NextResponse.json({ error: "partyId is required" }, { status: 400 });
  }
  if (!billNo || typeof billNo !== "string" || !billNo.trim()) {
    return NextResponse.json({ error: "billNo is required" }, { status: 400 });
  }
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) {
    return NextResponse.json({ error: "date is required" }, { status: 400 });
  }
  const cleanLines = rawLines.filter(
    (l) => (Number(l.qty) || 0) > 0 && (l.name || "").toString().trim()
  );
  if (cleanLines.length === 0) {
    return NextResponse.json(
      { error: "at least one line item with a name and quantity is required" },
      { status: 400 }
    );
  }

  const result = await safeDbCall(() =>
    prisma.$transaction(async (tx: Prisma.TransactionClient) => postDocument(tx,user,"PurchaseBill",body,id=>tx.purchaseBill.findUnique({where:{id},include:{party:{select:{id:true,name:true}},lineItems:true}}),async()=> {
      const party = await tx.party.findUnique({ where: { id: partyId } });
      if (!party) throw new Error("Party not found");

      const period = supplierYear(date);
      await postingLock(tx, "purchase:" + partyId + ":" + period.gte);
      const candidate = await tx.purchaseBill.findFirst({ where: {
        partyId, date: period, billNo: { equals: billNo.trim(), mode: "insensitive" },
      }, select: { id: true } });
      if (candidate) throw new Error("Duplicate supplier bill");

      const settings = await tx.businessSettings.findUnique({ where: { id: SETTINGS_ID } }) ??
        await tx.businessSettings.upsert({
          where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID }, update: { invoiceCounter: { increment: 0 } },
        });

      const treatment = gstTreatment(settings.state, party.state);
      const gstInputs: GstLineInput[] = cleanLines.map((l) => ({
        qty: Number(l.qty) || 0,
        rateInr: Number(l.rateInr) || 0,
        gstRatePct:
          l.gstRatePct === undefined || l.gstRatePct === null || l.gstRatePct === ""
            ? settings!.defaultGstRatePct
            : Number(l.gstRatePct) || 0,
      }));
      const totals = computeTotals(gstInputs, treatment);

      return tx.purchaseBill.create({
        data: {
          billNo: billNo.trim(),
          date,
          partyId,
          partyStateSnapshot: party.state,
          businessStateSnapshot: settings.state,
          interState: treatment === "inter",
          subtotalInr: totals.subtotalInr,
          cgstInr: totals.cgstInr,
          sgstInr: totals.sgstInr,
          igstInr: totals.igstInr,
          totalInr: totals.totalInr,
          paymentMode: normalizeMode(paymentMode, "CREDIT"),
          notes: notes || null,
          lineItems: {
            create: cleanLines.map((l, i) => {
              const line = computeLine(gstInputs[i]);
              return {
                itemId: l.itemId || null,
                name: (l.name || "").toString().trim(),
                hsnCode: l.hsnCode || null,
                qty: gstInputs[i].qty,
                unit: l.unit || "kg",
                rateInr: gstInputs[i].rateInr,
                gstRatePct: gstInputs[i].gstRatePct,
                lineSubtotalInr: line.lineSubtotalInr,
                lineTaxInr: line.lineTaxInr,
                lineTotalInr: line.lineTotalInr,
              };
            }),
          },
        },
        include: { lineItems: true, party: { select: { id: true, name: true } } },
      });
    }))
  );

  if (!result.ok) {
    if (/Save reference conflict|Invalid save reference/.test(result.error))return NextResponse.json({error:"Check the previous save before retrying."},{status:409});
    if (result.error.includes("Duplicate supplier bill")) return NextResponse.json({ error: "This supplier bill number already exists for the financial year." }, { status: 409 });
    const status = result.error.includes("Party not found") ? 400 : 503;
    return NextResponse.json({ error: result.error }, { status });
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
