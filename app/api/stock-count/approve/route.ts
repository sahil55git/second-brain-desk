// Approve a physical stock count (Floor plan → Count stock). Owner only. POST { id, adjust: [line keys], note? }.
// Each chosen Seed godown stack whose count differs from its bags left NOW gets a godown_in / godown_out
// record (reason "physical count", countId) so the system matches the count; tanks and typed stacks are
// recorded only. The count becomes "approved" (final) and the whole change is written to the AuditLog
// in the same transaction. Logic: lib/stockCount.ts adjustmentsFor.
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser } from "@/lib/registerServer";
import { businessDate } from "@/lib/register";
import { writeAudit } from "@/lib/auditServer";
import { godownStacks, type OpsRec } from "@/lib/stockOps";
import { createHash } from "node:crypto";
import { floorReview } from "@/lib/floorReconcile";
import { COUNT_KIND, cleanCount, countSummary } from "@/lib/stockCount";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!user.isOwner) return NextResponse.json({ error: "Only the owner approves a count." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const id = typeof b.id === "string" ? b.id : "";
  const keys: string[] = Array.isArray(b.adjust) ? b.adjust.filter((k: unknown): k is string => typeof k === "string").slice(0, 600) : [];
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) : "";

  const conflict = () => NextResponse.json({ error: "Stock changed. Refresh the count before approving." }, { status: 409 });
  const r = await safeDbCall(() => prisma.$transaction(async (tx) => {
    const cur = await tx.opsRecord.findUnique({ where: { id } });
    if (!cur || cur.kind !== COUNT_KIND) return NextResponse.json({ error: "Count not found." }, { status: 404 });
    if (cur.status === "approved") return NextResponse.json({ error: "This count is already approved." }, { status: 409 });
    const count = cleanCount(cur.data);
    if (!count) return NextResponse.json({ error: "This count cannot be read." }, { status: 400 });
    if (!count.lines.some((l) => l.counted != null)) return NextResponse.json({ error: "Nothing has been counted yet." }, { status: 400 });

    const today = businessDate(Date.now());
    // bags left NOW, from the same records the Seed godown page uses
    const gRes = await tx.opsRecord.findMany({ where: { kind: { in: ["godown_in", "godown_out", "godown_check"] } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
    const recs: OpsRec[] = gRes.map((r: { id: string; kind: string; date: string; ref: string | null; data: unknown; status: string }) => ({ id: r.id, kind: r.kind, date: r.date, ref: r.ref, data: (r.data && typeof r.data === "object" ? r.data : {}) as Record<string, unknown>, status: r.status }));
    const stacks = godownStacks(recs, today);
    // Preview and posting use the same complete godown history, inside the transaction.
    const review = floorReview(count.lines, stacks);
    const version = createHash("sha256").update(JSON.stringify([id,cur.updatedAt,cur.status,count,review])).digest("hex");
    if (b.preview === true) return NextResponse.json({ ...review, version, place:count.place }, {headers:{"Cache-Control":"private, no-store"}});
    if (b.version !== version) return conflict();
    const adj = review.adjustments.filter(a=>keys.includes(a.key));
    if (adj.length !== keys.length) return NextResponse.json({error:"Invalid correction. Review the stack links and quantities."},{status:409});
    // Claim the count before posting corrections. A rollback releases the claim.
    const previous = cur.status;
    const claim = await tx.opsRecord.updateMany({
      where: { id, kind: COUNT_KIND, status: previous, updatedAt: cur.updatedAt },
      data: { status: "approved" },
    });
    if (!claim.count) return conflict();
    const seedOf = new Map(stacks.map((s) => [s.stack.trim().toLowerCase(), s.seed]));
    const sum = countSummary(count.lines);
    const at = new Date().toISOString();

    const made = [];
    for (const a of adj) {
      const line = count.lines.find((l) => l.key === a.key)!;
      const data = a.kind === "godown_out"
        ? { stack: a.stack, bags: a.bags, kg: a.kg, to: "Count adjustment", reason: "physical count", countId: id, systemAt: a.systemAt, counted: a.counted }
        : { stack: a.stack, seed: seedOf.get(a.stack.trim().toLowerCase()) || line.item, bags: a.bags, kg: a.kg, supplier: "Count adjustment", reason: "physical count", countId: id, systemAt: a.systemAt, counted: a.counted };
      const rec = await tx.opsRecord.create({ data: { kind: a.kind, date: today, ref: a.stack.slice(0, 80), data, status: "open", by: user.username } });
      made.push({ ...a, recordId: rec.id });
    }
    const after = { ...count, approvedBy: user.name, approvedAt: at, approveNote: note || null, adjustments: made };
    await tx.opsRecord.update({ where: { id }, data: { status: "approved", data: JSON.parse(JSON.stringify(after)) } });
    await writeAudit(tx, user, "APPROVE", "StockCount", id,
      `Stock count ${count.place}: ${sum.counted} counted, ${sum.short} short, ${sum.over} over, net ${sum.netKg} kg; ${made.length} godown correction(s)${note ? ` · ${note}` : ""}`,
      { status: previous }, { status: "approved", adjustments: made });
    return NextResponse.json({ ok: true, adjustments: made });
  }, { isolationLevel: "Serializable" }).catch((err) => {
    if (err?.code === "P2034") return conflict();
    throw err;
  }));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 503 });
  return r.data;
}
