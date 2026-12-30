import { POST as track } from "@/app/api/register/bill-track/route";
import { POST as recover } from "@/app/api/register/bill-track/recovery/route";
import * as audit from "@/lib/auditServer";
import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { POST as save } from "@/app/api/register/route";
import { PATCH as edit } from "@/app/api/register/[id]/route";
import { POST as payroll } from "@/app/api/employees/payroll/route";
import { POST as purchase } from "@/app/api/purchases/route";
import { POST as invoice } from "@/app/api/sales/route";
import { backupZip } from "@/lib/backupServer";

vi.mock("next-auth/jwt", () => ({ getToken: async () => ({ role: "OWNER", name: "Test", username: "operator" }) }));
const db = process.env.DESK_TEST_DB === "local_ci" && process.env.DATABASE_URL?.endsWith("@localhost:5432/desk_checks");
const req = (body: object) => new NextRequest("http://localhost/api/register", { method: "POST", body: JSON.stringify(body) });
const date = "2026-11-10";
const sale = { date, kind: "SALE", counterBill: true, amountInr: 1000, item: "sunflower", qty: 10, unit: "kg", paymentMode: "CASH" };
it.runIf(db)("serializes concurrent retries, refunds, replacements and monthly payroll", async () => {
  const submit = () => save(req({ ...sale, clientId: "cdevice0001" }));
  const bills = await Promise.all([submit(),submit()]);
  expect(bills.map(b => b.status).sort()).toEqual([200,201]);
  const original = (await bills[0].json()).data;
  expect(await prisma.registerEntry.count()).toBe(1);
  const ret = { ...sale, kind: "SALE_RETURN", counterBill: false, returnOf: original.details.billNo, amountInr: 600, qty: 6 };
  const refunds = await Promise.all([save(req(ret)),save(req(ret))]);
  expect(refunds.map(r => r.status).sort()).toEqual([201,409]);
  const id = (await refunds.find(r => r.ok)!.json()).data.id;
  expect((await edit(req({amountInr:1001}),{params:{id}})).status).toBe(409);
  expect((await save(req({...sale,replaces:original.id}))).status).toBe(409);
  expect(await prisma.registerEntry.count()).toBe(2);
  const old = (await (await save(req(sale))).json()).data;
  const replace = () => save(req({...sale,replaces:old.id,amountInr:900}));
  // Fail between deletion and replacement. The entire transaction must roll back.
  const stop = vi.spyOn(audit, "writeAudit").mockRejectedValueOnce(new Error("forced audit failure"));
  try {
    expect((await replace()).status).toBe(503);
    expect(await prisma.registerEntry.findUnique({where:{id:old.id}})).toMatchObject({amountInr:1000});
    expect((await prisma.counterSeq.findUnique({where:{id:"bill"}}))?.n).toBe(2);
  } finally {
    stop.mockRestore();
  }
  const changed = await Promise.all([replace(),replace()]);
  expect(changed.map(r => r.status).sort()).toEqual([201,409]);
  expect(await prisma.registerEntry.count()).toBe(3);
  expect(await prisma.auditLog.count({where:{entityId:old.id}})).toBe(1);
  const employee = await prisma.employee.create({data:{name:"Sample", joinDate:date, monthlySalaryInr:12000}});
  const post = () => payroll(req({month:"2026-11", rows:[{employeeId:employee.id,days:30}]}));
  expect((await Promise.all([post(),post()])).every(r => r.ok)).toBe(true);
  expect(await prisma.employeeEntry.count({where:{employeeId:employee.id}})).toBe(2);
  const party = await prisma.party.create({data:{name:"Supplier"}});
  const body = {partyId:party.id, date, billNo:"AB123", lineItems:[{name:"Oil",qty:2,rateInr:100}]};
  const purchases = await Promise.all([purchase(req(body)),purchase(req({...body,billNo:" ab123 "}))]);
  expect(purchases.map(r => r.status).sort()).toEqual([201,409]);
  const invoices = await Promise.all([invoice(req(body)),invoice(req(body))]);
  expect(invoices.map(r => r.status)).toEqual([201,201]);
  expect(await prisma.salesInvoice.count()).toBe(2);
  const zip = await backupZip();
  expect(zip.counts.registerEntry).toBe(3);
  expect(zip.counts.auditLog).toBeGreaterThan(0);
  const hold = await prisma.counterHold.create({ data: { label: "A", openedBy: "tablet", data: {} } });
  const ticket = { ...sale, clientId: "cdevice0007", counterUser: "operator", counterDevice: "tablet", counterHoldId: hold.id };
  expect((await save(req({ ...ticket, counterUser: "other" }))).status).toBe(401);
  expect((await save(req({ ...ticket, counterDevice: "wrong" }))).status).toBe(409);
  expect(await prisma.counterHold.findUnique({ where: { id: hold.id } })).toBeTruthy();
  const posted = await save(req(ticket));
  expect(posted.status).toBe(201);
  const replay = await save(req(ticket));
  expect(replay.status).toBe(200);
  expect((await replay.json()).data.id).toBe((await posted.json()).data.id);
  expect(await prisma.counterHold.findUnique({ where: { id: hold.id } })).toBeNull();
  expect(await prisma.registerEntry.count()).toBe(4);
  const account = await save(req({ ...sale, paymentMode: "CREDIT", partyName: "Recovery sample", clientId: "ccredit007" }));
  const saved = (await account.json()).data;
  const attempt = "p" + "a".repeat(32);
  const collection = { operator: "operator", ids: [saved.id], action: "paidLater", mode: "CASH", attempt };
  const second = { ...collection, attempt: "p" + "b".repeat(32) };
  const receipts = await Promise.all([track(req(collection)), track(req(second))]);
  expect(receipts.filter(r => r.ok)).toHaveLength(1);
  expect(await prisma.registerEntry.count({ where: { kind: "UDHAAR_IN", partyName: "Recovery sample" } })).toBe(1);
  const won = receipts[0].ok ? collection : second;
  const check = { ...won, billId: saved.id };
  expect((await (await recover(req(check))).json()).posted).toBe(true);
  expect((await recover(req({ ...check, billId: "other" }))).status).toBe(409);
  const pending = (await (await save(req({ ...sale, cashWait: true, handover: "HELD", clientId: "ccash0008" }))).json()).data;
  const delayed = { operator: "operator", attempt: "p" + "d".repeat(32), ids: [pending.id], action: "cashOk" };
  expect((await (await recover(req({ ...delayed, billId: pending.id }))).json()).posted).toBe(false);
  expect((await track(req(delayed))).status).toBe(409);
  expect((await prisma.registerEntry.findUnique({ where: { id: pending.id } }))?.details).toEqual(pending.details);
  expect(await prisma.auditLog.count({ where: { entityId: pending.id, summary: { startsWith: "Payment check" } } })).toBe(1);
},30000);

it.runIf(db)("posts one correction for competing approvals and keeps the count final", async () => {
  const { POST } = await import("@/app/api/stock-count/approve/route");
  const { PATCH, DELETE } = await import("@/app/api/ops-records/route");
  await prisma.opsRecord.create({ data: { date, kind: "godown_in", ref: "Z1", data: { stack: "Z1", seed: "Karadi", bags: 10, kg: 400 } } });
  const { id } = await prisma.opsRecord.create({ data: { date, kind: "stock_count", status: "submitted",
    data: { place: "Godown", placeId: "g", lines: [{ key: "lot", name: "Z1", stack: "Z1", kind: "stack", item: "Karadi", unit: "bags", kgEach: 40, system: 10, counted: 8 }] },
  } });
  const {version} = await (await POST(req({id,preview:true}))).json();
  expect(version).toBeTruthy();
  const approve = () => POST(req({ id, version, adjust: ["lot"] }));
  const results = await Promise.all([approve(), approve()]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect(await prisma.opsRecord.count({ where: { data: { path: ["countId"], equals: id } } })).toBe(1);
  expect(await prisma.auditLog.count({ where: { entityId: id, action: "APPROVE" } })).toBe(1);
  expect((await PATCH(req({ id, status: "open" }))).status).toBe(403);
  expect((await DELETE(new NextRequest("http://localhost/api/ops-records?id=" + id, { method: "DELETE" }))).status).toBe(409);
  expect((await prisma.opsRecord.findUnique({ where: { id } }))?.status).toBe("approved");
});

it.runIf(db)("prices a register sale from the latest applicable purchase day only",async()=>{
 const {GET}=await import("@/app/api/reports/profit/route");
 const party=await prisma.party.create({data:{name:"Profit test"}});
 const item=await prisma.item.create({data:{name:"Test oil",sku:"profit-test"}});
 for(const [i,day] of Array.from(["2026-01-01","2026-01-02","2026-01-02","2026-01-04"].entries())){
   await prisma.purchaseBill.create({data:{partyId:party.id,billNo:"COST"+i,date:day,lineItems:{create:{name:item.name,itemId:item.id,unit:"kg",qty:i+1,lineTotalInr:(i+1)*(100+10*i)}}}});
 }
 await prisma.registerEntry.create({data:{kind:"SALE",date:"2026-01-03",item:item.sku,unit:"kg",qty:1,amountInr:150}});
 const r=await GET(new NextRequest("http://localhost/api/reports/profit?date=2026-01-03"));
 expect(r.status).toBe(200);
 expect((await r.json()).products[0].buy).toMatchObject({rate:116,date:"2026-01-02"});
});

it.runIf(db)("loads the four owner panels and keeps dated supplier prices separate by unit",async()=>{
 const {GET}=await import("@/app/api/reports/operations/route");
 for(const view of ["today","buy","credit","mill"]){
 const res=await GET(new NextRequest("http://localhost/api/reports/operations?view="+view));
 expect(res.status).toBe(200);
 expect(res.headers.get("cache-control")).toContain("no-store");
 const d=await res.json();
 expect(d.view).toBe(view);
 if(view==="buy")expect(d.prices.find((p:{name:string})=>p.name==="Test oil").vendors[0]).toMatchObject({rate:130,change:14});
 }
});

it.runIf(db)("matches the owner dashboard to the approved closing until a count changes",async()=>{
  const {GET,POST}=await import("@/app/api/reports/closing/route");
  const {reminders}=await import("@/lib/operationsServer");
  const day="2025-01-02", now=Date.parse(day+"T14:00:00Z");
  const url="http://localhost/api/reports/closing?date="+day;
  const prior={date:"2025-01-01",kind:"SALE" as const,amountInr:50};
  await prisma.registerEntry.createMany({data:[
    {...prior,details:{split:{id:"AB",i:1},track:{payPending:true}}},
    {...prior,paymentMode:"CREDIT",details:{split:{id:"AB",i:2}}},
    {...prior,paymentMode:"CREDIT",amountInr:100.25},
  ]});
  const count=await prisma.dailyClosing.create({data:{date:day,session:"NIGHT",counterCashInr:100,systemCashInr:100}});
  const {version,previous,report}=await (await GET(new NextRequest(url))).json();
  expect(report.balance).toBe(100.25);
  const approve=()=>POST(new NextRequest(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({version,previous,verified:"0",note:"Partial stock test"})}));
  expect((await approve()).ok).toBe(true);
  expect(await reminders(day,now)).toMatchObject({approved:true,revised:false,earlierPending:1});
  await prisma.dailyClosing.update({where:{id:count.id},data:{counterCashInr:70}});
  expect(await reminders(day,now)).toMatchObject({approved:false,revised:true,cash:{gap:-30}});
  expect((await approve()).status).toBe(409);
});

it.runIf(db)("commits intake, idempotency claim and creation audit together",async()=>{
 const {POST}=await import("@/app/api/job-work/route");
 const post=()=>POST(req({customer:"Test only",seedKg:40,cakeOwnership:"SHOP",clientId:"creplaytest34"}));
 const fail=vi.spyOn(audit,"writeAudit").mockRejectedValueOnce(Error("rollback"));
 try{expect((await post()).status).toBe(503)}finally{fail.mockRestore()}
 expect(await prisma.clientOp.count({where:{id:"creplaytest34"}})).toBe(0);
 const results=await Promise.all([post(),post()]);
 expect(results.map(r=>r.status).sort()).toEqual([200,201]);
 const row=(await results.find(r=>r.status===201)!.json()).data;
 expect(await prisma.auditLog.count({where:{entityId:row.id,action:"CREATE"}})).toBe(1);
});

it.runIf(db)("does not replay an older manufacturing edit after a later correction",async()=>{
 const {PATCH}=await import("@/app/api/manufacturing/[id]/route");
 const batch=await prisma.mfgBatch.create({data:{barrel:"CI-test",date:"2025-01-03",suppliers:[]}});
 const patch=(clientId:string,step2Kg:number)=>PATCH(req({clientId,step2Kg}),{params:{id:batch.id}});
 expect((await patch("cfirstedit",15)).ok).toBe(true);
 expect((await patch("clateredit",18)).ok).toBe(true);
 expect(await (await patch("cfirstedit",15)).json()).toMatchObject({duplicate:true});
 expect((await prisma.mfgBatch.findUniqueOrThrow({where:{id:batch.id}})).step2Kg).toBe(18);
 expect(await prisma.auditLog.count({where:{entityId:batch.id,action:"EDIT"}})).toBe(2);
});

it.runIf(db)("retries each document exactly once, rejects changed payloads and audits creation",async()=>{
 const {POST:expense}=await import("@/app/api/expenses/route");
 const party=await prisma.party.create({data:{name:"Replay supplier"}});
 const day="2025-03-02";
 for(const [index,post] of Array.from([expense,invoice,purchase].entries())){
 const body={clientId:"cfinance34"+index,partyId:party.id,category:"Test",amountInr:20,date:day,billNo:"Replay01",lineItems:[{qty:1,name:"Oil",rateInr:25}]};
 const res=await Promise.all([post(req(body)),post(req(body))]);
 const data=await Promise.all(res.map(r=>r.json()));
 expect(data[0].data?.id).toBeTruthy();
 expect(data[0].data.id).toBe(data[1].data.id);
 expect(await prisma.auditLog.count({where:{entityId:data[0].data.id,action:"CREATE"}})).toBe(1);
 expect((await post(req({...body,notes:"new"}))).status).toBe(409);
 }
});
it.runIf(db)("locks both sides of an approved day, updates rollups and requires an audited reopen",async()=>{
 const {GET,POST}=await import("@/app/api/reports/system/route");
 const closing=await import("@/app/api/reports/closing/route");
 const day="2025-03-04";
 const read=()=>GET(new NextRequest("http://localhost/api/reports/system?date="+day)).then(r=>r.json());
 const request=(body:object)=>new NextRequest("http://localhost/api/reports/closing?date="+day,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 await prisma.dailyClosing.create({data:{date:day,session:"NIGHT"}});
 const entry=await prisma.registerEntry.create({data:{date:day,amountInr:1.15,kind:"SALE",paymentMode:"CREDIT"}});
 expect((await prisma.deskRollup.findUniqueOrThrow({where:{date:day}})).credit).toBe(BigInt(115));
 const initial=await read();
 expect(initial.checks.badCredit).toBe(0);
 const act=(action:string,version:string,reason="Test review")=>POST(request({date:day,action,version,reason}));
 expect((await act("seal",initial.version)).status).toBe(409);
 const review=await (await closing.GET(request({}))).json();
 expect((await closing.POST(request({...review,verified:"0",note:"Test"}))).ok).toBe(true);
 expect((await act("seal",initial.version)).status).toBe(409);
 expect((await act("seal",(await read()).version)).ok).toBe(true);
 await expect(prisma.registerEntry.update({where:{id:entry.id},data:{date:"2025-03-05"}})).rejects.toThrow("DAY_SEALED");
 await expect(prisma.expense.create({data:{date:day,amountInr:50,category:"sealed"}})).rejects.toThrow("DAY_SEALED");
 const locked=await read();
 expect((await act("open",locked.version,"")).status).toBe(400);
 expect((await act("open",locked.version)).status).toBe(200);
 expect(await prisma.auditLog.count({where:{entity:"SystemControl",entityId:"sealed:"+day}})).toBe(2);
 await prisma.registerEntry.delete({where:{id:entry.id}});
 expect((await prisma.deskRollup.findUniqueOrThrow({where:{date:day}})).credit).toBe(BigInt(0));
});

it.runIf(db)("requires a reason for sign-in controls and keeps revoked sessions closed", async () => {
  const { POST } = await import("@/app/api/reports/system/route");
  const { id } = await prisma.deskLogin.create({ data: { username: "testcash", device: "Sample", approved: false } });
  const act = (action: string, reason = "Sample review") => POST(new NextRequest("http://localhost/api/reports/system", {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ action, id, reason })
  }));
  expect((await act("allow", "")).status).toBe(400);
  expect((await act("allow")).status).toBe(200);
  expect((await act("revoke")).status).toBe(200);
  expect((await act("allow")).status).toBe(409);
  expect(await prisma.auditLog.count({where:{entity:"SystemControl",entityId:"staff:"+id}})).toBe(2);
});

it.runIf(db)("counts bills with several returns once per business day", async () => {
  const { GET } = await import("@/app/api/reports/system/route");
  const date = "2025-03-06";
  await prisma.registerEntry.createMany({ data: [701,701,701,702].map(returnOf => ({
    date, amountInr: 5, kind: "SALE_RETURN" as const, details: {returnOf}
  })) });
  const report = await GET(new NextRequest("http://localhost/api/reports/system?date="+date));
  expect((await report.json()).checks).toMatchObject({ returns:4, repeatReturns:1 });
});

it.runIf(db)("preserves audit history and publishes only committed counter changes",async()=>{
 const rev=async()=> (await prisma.counterRevision.findUnique({where:{id:"counter"}}))?.revision??BigInt(0);
 const prior=await rev();
 await prisma.registerEntry.create({data:{date,kind:"SALE",amountInr:15}});
 expect(await rev()).toBe(prior+BigInt(1));
 await expect(prisma.auditLog.deleteMany({where:{id:"never"}})).rejects.toThrow("append only");
 await expect(prisma.auditLog.updateMany({where:{id:"never"},data:{summary:"bad"}})).rejects.toThrow("append only");
});

it.runIf(db)("builds the owner command view, deduplicates follow-ups and records completion",async()=>{
 const {GET,POST}=await import("@/app/api/reports/command/route");
 const url="http://localhost/api/reports/command?date=2025-03-06";
 const report=()=>GET(new NextRequest(url)).then(r=>r.json());
 const act=(body:object)=>POST(new NextRequest(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
 const task={text:"Check return",due:"2025-03-07"};
 const result=await Promise.all([act(task),act(task)]);
 expect(result.map(r=>r.status)).toEqual([200,200]);
 const view=await report();
 expect(view.repeat).toEqual([{bill:701,count:3}]);
 expect(view.tasks).toHaveLength(1);
 const id=view.tasks[0].id;
 expect((await act({id})).status).toBe(200);
 expect((await report()).tasks).toHaveLength(0);
 expect(await prisma.auditLog.count({where:{entity:"OwnerReview",entityId:id}})).toBe(2);
});
