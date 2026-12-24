import type {Review} from "./ownerReviewServer";
import {estimate,numeric} from "./ownerProfit";
import {rupees} from "./ownerBrief";
import {businessDate} from "./register";

export const windows=["Morning","Midday","Evening"] as const;
export type Slot=typeof windows[number];
export function managerTime(ms:number){
 const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(ms));
 const slot:Slot|null=parts<"07:35"?null:parts<"13:05"?"Morning":parts<"21:05"?"Midday":"Evening";
 return {day:businessDate(ms),slot};
}
export interface Settings {cover:number|null;receivable:number|null;scheduled:boolean;ai:boolean}
export const defaults:Settings={cover:null,receivable:null,scheduled:true,ai:false};
export function settings(value:unknown):Settings|null{
 const x=value as Settings;
 if(!x||typeof x.scheduled!=="boolean"||typeof x.ai!=="boolean"||
   !(x.cover===null||(numeric(x.cover)&&Number.isInteger(x.cover)))||
   !(x.receivable===null||numeric(x.receivable)))return null;
 return {cover:x.cover,receivable:x.receivable,scheduled:x.scheduled,ai:x.ai};
}
type Area="Profit"|"Exceptions"|"Accounts"|"Purchasing"|"Manufacturing"|"Staff"|"Customers";
export type Level="Urgent"|"Check today"|"Follow up";
export type Priority={level:Level;area:Area;code:string;title:string;detail:string;source:string};
const order:Level[]=["Urgent","Check today","Follow up"];
export function priorities(v:Review,config:Settings,slot:Slot|null){
 const f=v.view.facts;
 const list:Priority[]=[];
 const add=(level:Level,area:Area,code:string,title:string,detail:string,source="")=>{
  list.push({level,area,code,title,detail,source});
 };
 for(const c of v.report.counts.filter(x=>x.mismatch)){
  add("Urgent","Accounts","cash","Reconcile the flagged cash count",
   c.session+" · expected "+rupees(c.system)+", counted "+rupees(c.counter)+" · "+rupees(Math.abs(c.diff))+(c.diff>0?" short":" extra"),c.id);
 }
 if(f.verifyBills>0)add("Check today","Accounts","verifyBills","Check cash and UPI confirmations",f.verifyBills+" counter bills need review in Owner operations. Match receipts before collecting again.");
 if(f.heldLines)add("Urgent","Exceptions","held","Verify payment before releasing oil",
   f.heldLines+" unconfirmed sale lines · "+rupees(f.heldValue)+" excluded from posted sales.");
 for(const m of v.report.movements.filter(x=>!x.candidates.length)){
  add("Urgent","Exceptions","movement","Check for unrecorded stock movement",
   m.source+" · "+m.drop+" kg decrease with no sale recorded during the movement. Check transfers and slips.",m.id);
 }
 const old:string[]=[];
 for(const s of f.stock){
  if(s.date!==v.today||s.kg===null){old.push(s.name);continue}
  if(s.kg<=0)add("Urgent","Purchasing","empty","Verify "+s.name+" stock",s.kg+" kg counted today. Check the count and incoming supply.",s.name);
  else if(s.days!==null&&config.cover!==null&&s.days<=config.cover)
   add("Check today","Purchasing","cover","Check "+s.name+" replenishment",
   s.kg+" kg · about "+s.days+" full days at "+s.perDay+" kg/day across "+s.observations+" recorded days. Limit "+config.cover+" days.",s.name);
 }
 if(old.length)add("Follow up","Purchasing","missing","Update missing oil counts",old.join(", ")+". No current cover assumed.");
 if(slot==="Evening"&&f.latestCount===null)add("Check today","Accounts","closing","Record the cash count","No drawer count is recorded today.");
 if(slot==="Evening"&&v.nightApproved===false&&f.latestCount!==null)
  add("Check today","Accounts","nightReview","Review the night closing","A drawer count exists. Check the night tally and owner approval in Day closing.");
 for(const a of v.view.alerts){
  if(a.area==="Cash")continue;
  const stock=a.area==="Stock tally",job=a.id.startsWith("jwm-");
  const area:Area=a.area==="Stock"?"Purchasing":a.area==="Manufacturing"?"Manufacturing":"Exceptions";
  add(a.severity==="critical"||stock||job?"Urgent":"Check today",area,
   stock?"stockGap":job?"missingOutput":"report",
   stock?"Investigate a possible unrecorded stock movement":job?"Check missing output and possible unbilled job work":"Review "+a.area,a.message,a.id);
 }
 for(const x of v.report.overlaps)add("Check today","Accounts","overlap","Compare invoice and counter entry",
  x.invoice+" · "+rupees(x.amount)+" · same name, amount and day. Confirm before correcting.",x.id);
 for(const p of v.kg.products){
  const plan=v.plans.find(z=>z.key===p.key)?.plan;
  const result=plan?estimate(p,plan):null;
  if(result&&result.profit<0)add("Check today","Profit","loss","Review the estimate for "+p.name,
   rupees(result.profit)+" on "+p.kg+" net kg using today’s saved assumptions. Check costs and returns.",p.key);
 }
 if(f.outstanding>0){
  const over=config.receivable!==null&&f.outstanding>=config.receivable;
  add(over?"Check today":"Follow up","Customers","collections","Check open customer balances",
   rupees(f.outstanding)+" across all dates"+(over?" · reached your "+rupees(config.receivable!)+" alert level.":". Verify before contacting customers."));
 }
 for(const o of v.open.filter(x=>x.status==="late"))add("Check today","Purchasing","late","Confirm overdue supply",o.no+" · due "+o.due+". Check receipts before reordering.",o.no);
 if(v.tasks&&v.work.length)add("Follow up","Staff","tasks","Review assigned work",v.work.length+" open tasks due today or earlier.",v.work.map(t=>t.id).sort().join(","));
 return list.sort((a,b)=>order.indexOf(a.level)-order.indexOf(b.level));
}
export function managerSummary(v:Review){
 const f=v.view.facts;
 return {date:v.today,at:v.at,counter:f.counterGross,invoices:f.invoiceGross,returns:f.returns,
  reportedNet:f.netSales,cashIn:f.cashIn,cashOut:f.cashOut,upiIn:f.upiIn,upiOut:v.report.upiOut,
  openCredit:f.outstanding,jobIntakes:f.jobIntakes,seedKg:f.seedKg,heldValue:f.heldValue};
}
// Never pass a customer, employee, supplier, free-text alert, identifier or note to the model.
export function managerPrompt(summary:ReturnType<typeof managerSummary>,items:Priority[]){
 return JSON.stringify({summary,alerts:items.reduce<Record<string,number>>((t,i)=>{
   t[i.code]=(t[i.code]||0)+1;return t;
 },{})});
}
