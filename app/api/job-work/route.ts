import {productionGate} from "@/lib/staffGate";
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser } from "@/lib/registerServer";
import { writeAudit } from "@/lib/auditServer";
import { createOnce } from "@/lib/clientOp";

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({error:"Sign in again."},{status:401});
  const denied=await productionGate(user,"/api/job-work");
  if(denied)return denied;
  const result = await safeDbCall(() =>
    prisma.jobWorkIntake.findMany({ orderBy: { createdAt: "desc" } })
  );
  if (!result.ok) {
    return NextResponse.json({ error: "Could not complete the operation. Retry with the original entry." }, { status: 503 });
  }
  return NextResponse.json({ data: result.data });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({error:"Sign in again."},{status:401});
  const denied=await productionGate(user,"/api/job-work");
  if(denied)return denied;
  const body = await req.json();
  if (body.clientId != null && (typeof body.clientId !== "string" || !/^c[a-z0-9]{6,30}$/.test(body.clientId))) return NextResponse.json({error:"Invalid replay ID."},{status:400});

  const {
    customer,
    vehicleNo,
    seedKg,
    cakeOwnership,
    advanceCustomerInr,
    advanceAutoInr,
    cans,
    notes,
  } = body;

  if (!customer || typeof customer !== "string") {
    return NextResponse.json({ error: "customer is required" }, { status: 400 });
  }
  if (typeof seedKg !== "number" || seedKg <= 0) {
    return NextResponse.json({ error: "seedKg must be a positive number" }, { status: 400 });
  }

  const advances = [advanceCustomerInr, advanceAutoInr].map(v => Number(v ?? 0));
  if (advances.some(v => !Number.isFinite(v) || v < 0)) {
    return NextResponse.json({ error: "Enter a valid non-negative advance." }, { status: 400 });
  }
  // an intake kept offline and sent again must not become a second intake (phantom seed on the books)
  const result = await safeDbCall(() => createOnce(body.clientId, "jobwork.intake", async tx => {
    const saved = await tx.jobWorkIntake.create({
      data: {
        customer,
        vehicleNo: vehicleNo || null,
        seedKg,
        cakeOwnership: cakeOwnership === "CUSTOMER" ? "CUSTOMER" : "SHOP",
        advanceGiven: cakeOwnership !== "CUSTOMER" || body.advanceGiven === true,
        advanceCustomerInr: advances[0],
        advanceAutoInr: advances[1],
        cans: cans || {},
        notes: notes || null,
        createdByName: user?.name ?? null,
      },
    });
    await writeAudit(tx,user,"CREATE","JobWorkIntake",saved.id,"Created jobwork.intake",undefined,saved);
    return saved;
  }));

  if (!result.ok) {
    return NextResponse.json({ error: "Could not complete the operation. Retry with the original entry." }, { status: 503 });
  }
  if (!result.data) return NextResponse.json({data:null,duplicate:true,message:"Already saved."});
  return NextResponse.json({ data: result.data }, { status: 201 });
}
