import {productionGate} from "@/lib/staffGate";
import { getUser } from "@/lib/registerServer";
import { NextRequest, NextResponse } from "next/server";
import { businessDate } from "@/lib/register";
import { Prisma } from "@prisma/client";
import { prisma, safeDbCall } from "@/lib/db";
import { writeAudit } from "@/lib/auditServer";
import { createOnce } from "@/lib/clientOp";
import { yieldSnapshotFrom, type BatchSupplier } from "@/lib/mfgCalculations";

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({error:"Sign in again."},{status:401});
  const denied=await productionGate(user,"/api/manufacturing");
  if(denied)return denied;
  const result = await safeDbCall(() =>
    prisma.mfgBatch.findMany({ orderBy: { createdAt: "desc" } })
  );
  if (!result.ok) {
    return NextResponse.json({ error: "Could not complete the operation. Retry with the original entry." }, { status: 503 });
  }
  return NextResponse.json({ data: result.data });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({error:"Sign in again."},{status:401});
  const denied=await productionGate(user,"/api/manufacturing");
  if(denied)return denied;
  const body = await req.json();
  if (body.clientId != null && (typeof body.clientId !== "string" || !/^c[a-z0-9]{6,30}$/.test(body.clientId))) return NextResponse.json({error:"Invalid replay ID."},{status:400});

  const barrel = typeof body.barrel === "string" ? body.barrel.trim() : "";
  if (!barrel) {
    return NextResponse.json({ error: "barrel is required" }, { status: 400 });
  }

  const suppliers: BatchSupplier[] = Array.isArray(body.suppliers)
    ? body.suppliers
        .map((s: { name?: unknown; seedKg?: unknown }) => ({
          name: String(s?.name ?? "").trim(),
          seedKg: Number(s?.seedKg) || 0,
        }))
        .filter((s: BatchSupplier) => s.name || s.seedKg > 0)
    : [];

  if (suppliers.length === 0) {
    return NextResponse.json(
      { error: "at least one supplier with seed weight is required" },
      { status: 400 }
    );
  }

  const fields = {
    mill: typeof body.mill === "string" && body.mill ? body.mill : null,
    barrel,
    productItem:
      typeof body.productItem === "string" && body.productItem
        ? body.productItem
        : "Karadi oil",
    date:
      typeof body.date === "string" && body.date
        ? body.date
        : businessDate(Date.now()),
    suppliers,
    step1Kg: numOrNull(body.step1Kg),
    step2Kg: numOrNull(body.step2Kg),
    step3Kg: numOrNull(body.step3Kg),
    step4Kg: numOrNull(body.step4Kg),
    step2Date: strOrNull(body.step2Date),
    step2Time: strOrNull(body.step2Time),
    step3Date: strOrNull(body.step3Date),
    step3Time: strOrNull(body.step3Time),
    step4Date: strOrNull(body.step4Date),
    step4Time: strOrNull(body.step4Time),
    refOilPct: numOrNull(body.refOilPct) ?? 22,
    moisturePct: numOrNull(body.moisturePct),
    systemOilKgOverride: numOrNull(body.systemOilKgOverride),
    seedQuality: strOrNull(body.seedQuality),
    notes: strOrNull(body.notes),
  };

  const snapshot = yieldSnapshotFrom(fields);

  // a batch started offline and sent again must not become a second batch
  const result = await safeDbCall(() => createOnce(body.clientId, "mfg.batch", async tx => {
    const saved = await tx.mfgBatch.create({
      data: {
        ...fields,
        suppliers: fields.suppliers as unknown as Prisma.InputJsonValue,
        yield: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    await writeAudit(tx,user,"CREATE","MfgBatch",saved.id,"Created mfg.batch",undefined,saved);
    return saved;
  }));

  if (!result.ok) {
    return NextResponse.json({ error: "Could not complete the operation. Retry with the original entry." }, { status: 503 });
  }
  if (!result.data) return NextResponse.json({data:null,duplicate:true,message:"Already saved."});
  return NextResponse.json({ data: result.data }, { status: 201 });
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}
function strOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}
