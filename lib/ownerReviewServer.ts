import {loadClosing} from "./closingServer";
import { prisma } from "./db";
import { loadYear } from "./aiServer";
import { dayRange } from "./registerServer";
import { featureOn } from "./featuresServer";
import { delivered, oils, ownerBrief } from "./ownerBrief";
import { controls, production } from "./ownerControls";
import { kgRows, shiftDay, validPlan, type Plan } from "./ownerProfit";
import { anomalies, machineReport, poProgress, type PurchaseOrderLite } from "./ops";
import { postedEntries } from "./register";
import { loadMandi } from "./mandiServer";
import { cashReport } from "./bizReports";
import { snapshot } from "./ownerTools";

export async function ownerReview(days:number,username:string,now=Date.now()){
 const {d:raw,today}=await loadYear(now);
 const from=shiftDay(today,1-days);
 const d:typeof raw=JSON.parse(JSON.stringify(raw));
 const [market,orders,tasks,ask]=await Promise.all(["mandi","purchaseOrders","tasks","askBusiness"].map(featureOn));
 const start=dayRange(from).start;
 const [moves,changes,settings,po,work,outputs,feed,machines,closed]=await Promise.all([
  prisma.tankMovement.findMany({where:{finishedAt:{gte:start,lte:new Date(now)}},orderBy:{finishedAt:"desc"}}),
  prisma.auditLog.findMany({where:{at:{gte:start,lte:new Date(now)},action:{in:["EDIT","DELETE","DENY","REJECT","RESETTLE"]},entity:{not:"OwnerReview"}},select:{by:true,action:true,at:true,id:true,entityId:true,entity:true},orderBy:{at:"desc"}}),
  prisma.appSetting.findMany({where:{OR:[{key:{startsWith:"review:"+today+":"}},...(market?[{key:{in:oils.map(o=>"ownerBidar:"+o)}}]:[])]}}),
  orders?prisma.purchaseOrder.findMany({where:{date:{lte:today}}}):[],
  tasks?prisma.task.findMany({where:{doneAt:null,due:{lte:today}},select:{id:true,username:true,due:true,text:true},orderBy:{due:"asc"}}):[],
  prisma.jobWorkDayOutput.findMany({where:{date:{lte:today}}}),
  market?loadMandi().catch(()=>null):null,
  prisma.machineLog.findMany({where:{date:{lte:today}}}),
  prisma.auditLog.findFirst({where:{entity:"OwnerReview",entityId:"night-close:"+today,action:"APPROVE",isOwner:true},select:{id:true}})
 ]);
 d.jobWorkOutputs=JSON.parse(JSON.stringify(outputs));
 const view=ownerBrief(d,today,feed?.rows??[],now);
 const report=controls(d,from,today,JSON.parse(JSON.stringify(moves)),JSON.parse(JSON.stringify(changes)));
 const plans:{key:string;plan:Plan}[]=[];
 const notes:{key:string;note:string;by:string;at:string}[]=[];
 const local= settings.flatMap(s=>{
   const x=s.data as {date?:string;rate?:number;note?:string}|null;
   const p="review:"+today+":cost:"+days+":";
   if(s.key.startsWith(p)&&validPlan(s.data))plans.push({key:s.key.slice(p.length),plan:s.data});
   if(s.key.startsWith("review:"+today+":note:")&&typeof x?.note==="string")notes.push({key:s.key.slice(("review:"+today+":note:").length),note:x.note,by:s.updatedBy||"",at:s.updatedAt.toISOString()});
   if(!s.key.startsWith("ownerBidar:"))return [];
   const q=delivered(s.key.slice(11),x?.rate,x?.date,today);return q?[q]:[];
 });
 const branches=settings.flatMap(s=>{
   if(!s.key.startsWith("review:"+today+":branch:"))return [];
   const b=snapshot(s.data,today);return b&&b.date===today?[b]:[];
 });
 const posted={...d,mfg:d.mfg.filter(x=>x.date<=today),register:postedEntries(d.register)};
 const c=cashReport(posted,{from:today,to:today});
 const own={branch:"Bidar",date:today,cashIn:c.cashIn,cashOut:c.cashOut,upiIn:c.upiIn,upiOut:c.upiOut};
 const open=poProgress(po.filter(o=>Array.isArray(o.lines)) as unknown as PurchaseOrderLite[],posted,today)
 .filter(p=>p.status!=="cancelled"&&p.status!=="done").map(p=>({no:p.no,supplier:p.supplier,due:p.dueDate,status:p.status,lines:p.lines.map(l=>({item:l.item,left:l.left,unit:l.unit}))}));
 const watch=anomalies({...posted,register:posted.register.filter(r=>r.kind!=="SALE"||r.unit==="kg")},today,{days}).filter(x=>x.area!=="Cash short");
 const machine=machineReport(posted,machines,from);
 return {nightApproved:closed ? (await prisma.$transaction(tx=>loadClosing(tx,today),{isolationLevel:"RepeatableRead",timeout:15000})).approved : false,today,from,days,username,watch,machine,at:new Date(now).toISOString(),market,ask,orders,tasks,work,plans,notes,local,open,
  own,branches,report,view,kg:kgRows(d.register,from,today),lots:production(d,from,today)};
}
export type Review=Awaited<ReturnType<typeof ownerReview>>;
