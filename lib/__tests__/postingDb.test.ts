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

vi.mock("next-auth/jwt", () => ({ getToken: async () => ({ role: "OWNER", name: "Test" }) }));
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
},30000);
