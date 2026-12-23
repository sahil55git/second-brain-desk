import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/stock-count/approve/route";

type Rec = { id: string; kind: string; date: string; ref: string | null; data: Record<string, unknown>; status: string; createdAt: Date; by?: string };
const m = vi.hoisted(() => ({ owner: true, recs: [] as Rec[], audit: [] as Record<string, unknown>[] }));
vi.mock("@/lib/registerServer", () => ({ getUser: async () => ({ username: "sahil", name: "Sahil", isOwner: m.owner }) }));
vi.mock("@/lib/db", () => {
  const opsRecord = {
    findUnique: async ({ where }: { where: { id: string } }) => m.recs.find((r) => r.id === where.id) || null,
    findMany: async ({ where }: { where: { kind: { in: string[] } } }) => m.recs.filter((r) => where.kind.in.includes(r.kind)),
    create: async ({ data }: { data: Omit<Rec, "id" | "createdAt"> }) => { const r = { ...data, id: `n${m.recs.length}`, createdAt: new Date() }; m.recs.push(r as Rec); return r; },
    updateMany: async ({ where, data }: { where: Pick<Rec, "id" | "status">; data: Partial<Rec> }) => {
      const row = m.recs.find(x => x.id === where.id && x.status === where.status);
      if (row) Object.assign(row, data);
      return { count: row ? 1 : 0 };
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<Rec> }) => { const r = m.recs.find((x) => x.id === where.id)!; Object.assign(r, data); return r; },
  };
  const tx = { opsRecord, auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { m.audit.push(data); return data; } } };
  return {
    prisma: { opsRecord, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) },
    safeDbCall: async (fn: () => unknown) => { try { return { ok: true, data: await fn() }; } catch (e) { return { ok: false, error: String(e) }; } },
  };
});

const line = (key: string, stack: string | null, system: number, counted: number | null, kind = "stack") => ({ key, name: key, kind, floor: "Ground floor", item: "Karadi", unit: "bags", kgEach: 46.7, stack, tankKey: null, system, counted, by: "Nilkant", at: "2026-12-18T10:00:00Z", note: "" });
const req = (body: unknown) => new NextRequest("http://localhost/api/stock-count/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  m.owner = true; m.audit = [];
  m.recs = [
    { id: "g1", kind: "godown_in", date: "2026-12-10", ref: "A1", data: { stack: "A1", seed: "Karadi", bags: 180, kg: 8406 }, status: "open", createdAt: new Date() },
    { id: "g2", kind: "godown_out", date: "2026-12-18", ref: "A1", data: { stack: "A1", bags: 14, kg: 650 }, status: "open", createdAt: new Date() },
    { id: "g3", kind: "godown_in", date: "2026-12-12", ref: "B2", data: { stack: "B2", seed: "Groundnut", bags: 25, kg: 1200 }, status: "open", createdAt: new Date() },
    { id: "c1", kind: "stock_count", date: "2026-12-18", ref: "g", status: "submitted", createdAt: new Date(),
      data: { place: "Godown", placeId: "g", startedBy: "Nilkant", startedAt: "", lines: [line("lot1", "A1", 168, 160), line("lot2", "B2", 25, 30), line("khali", null, 20, 18, "typed"), line("lot3", "C3", 5, null)] } },
  ];
});

async function preview(){
 const r=await POST(req({id:"c1",preview:true}));
 expect(r.status).toBe(200);
 return r.json();
}

it("previews without writing and refuses a changed balance or count",async()=>{
 const {version,adjustments}=await preview();
 expect(adjustments.map((x:{diff:number})=>x.diff)).toEqual([-6,5]);
 expect(m.audit).toHaveLength(0);
 m.recs[1].data.bags=15;
 const approve=()=>POST(req({id:"c1",adjust:["lot1"],version}));
 expect((await approve()).status).toBe(409);
 m.recs[1].data.bags=14;
 m.recs[3].data.place="Another room";
 expect((await approve()).status).toBe(409);
 expect(m.recs[3].status).toBe("submitted");
 expect(m.recs).toHaveLength(4);
});

it("rejects a repeated, unknown or unreviewed correction",async()=>{
 const {version}=await preview();
 for(const adjust of [["lot1","lot1"],["khali"],["missing"]]){
   expect((await POST(req({id:"c1",adjust,version}))).status).toBe(409);
 }
 expect((await POST(req({id:"c1",adjust:["lot1"]}))).status).toBe(409);
 expect(m.audit).toHaveLength(0);
});

it("lets only the owner approve, and only a real count", async () => {
  m.owner = false;
  expect((await POST(req({ id: "c1", adjust: ["lot1"] }))).status).toBe(403);
  m.owner = true;
  expect((await POST(req({ id: "g1", adjust: [] }))).status).toBe(404);
  expect(m.recs).toHaveLength(4);
});

it("corrects chosen stacks from the bags left now, records the rest, and audits it", async () => {
  // A1 has 166 left now (2 more bags went out after counting started): 160 counted → OUT 6, not 8
  const res = await POST(req({ id: "c1", version:(await preview()).version, adjust: ["lot1", "lot2"], note: "torn bags" }));
  expect(res.status).toBe(200);
  const made = m.recs.filter((r) => r.data.reason === "physical count");
  expect(made.map((r) => [r.kind, r.ref, r.data.bags, r.data.kg])).toEqual([["godown_out", "A1", 6, 280.2], ["godown_in", "B2", 5, 233.5]]);
  expect(made[1].data).toMatchObject({ seed: "Groundnut", supplier: "Count adjustment", countId: "c1", systemAt: 25, counted: 30 });
  const count = m.recs.find((r) => r.id === "c1")!;
  expect(count.status).toBe("approved");
  expect(count.data).toMatchObject({ approvedBy: "Sahil", approveNote: "torn bags" });
  expect((count.data.adjustments as unknown[]).length).toBe(2);
  expect(m.audit).toHaveLength(1);
  expect(m.audit[0]).toMatchObject({ action: "APPROVE", entity: "StockCount", entityId: "c1", by: "Sahil" });
  // approved is final
  expect((await POST(req({ id: "c1", adjust: ["lot1"] }))).status).toBe(409);
  expect(m.recs.filter((r) => r.data.reason === "physical count")).toHaveLength(2);
});

it("records the count without corrections when none are chosen", async () => {
  expect((await POST(req({ id: "c1", version:(await preview()).version, adjust: [] }))).status).toBe(200);
  expect(m.recs.filter((r) => r.data.reason === "physical count")).toHaveLength(0);
  expect(m.recs.find((r) => r.id === "c1")!.status).toBe("approved");
});
