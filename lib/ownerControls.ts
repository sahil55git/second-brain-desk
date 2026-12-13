import { cashReport, udhaarReport, type BizData } from "./bizReports";
import { postedEntries, splitInfo } from "./register";
import { computeBarrelYield, MASS_BALANCE_TOLERANCE_PCT } from "./mfgCalculations";
import { numeric, round } from "./ownerProfit";

export interface Movement {id:string;source:string;beforeKg:number;afterKg:number;startedAt:string;finishedAt:string}
export interface Change {id:string;at:string;by:string;entity:string;entityId:string;action:string}
export function controls(data:BizData,from:string,today:string,moves:Movement[],changes:Change[]){
 const register=postedEntries(data.register);
 const d={...data,register};
 const cash=cashReport(d,{from,to:today});
 const debt=udhaarReport(d,today);
 const rows=register.filter(e=>e.date>=from&&e.date<=today);
 const sales=rows.filter(e=>e.kind==="SALE"||e.kind==="FRESH_CRUSH");
 const events=rows.map(e=>({id:e.id,at:e.createdAt,type:e.kind,amount:e.amountInr,mode:e.paymentMode,operator:(e as typeof e & {createdByName?:string}).createdByName||"Unassigned"}));
 // A candidate is a prompt for investigation, never an automatic adjustment.
 const groups=new Map<string,string[]>();
 const key=(date:string,party:string,value:number)=>JSON.stringify([date,party.trim().toLowerCase(),Math.round(value*100)]);
 for(const r of sales){
   if(!r.partyName?.trim()||splitInfo(r.details))continue;
   const k=key(r.date,r.partyName,r.amountInr);
   groups.set(k,[...(groups.get(k)||[]),r.id]);
 }
 const overlaps=d.sales.flatMap(x=>{
   if(x.date<from||x.date>today||!x.party?.name)return [];
   const matches=groups.get(key(x.date,x.party.name,x.totalInr));
   return matches?[{id:x.id,invoice:x.invoiceNo,date:x.date,amount:x.totalInr,party:x.party.name,matches}]:[];
 });
 const movements=moves.filter(m=>m.beforeKg>m.afterKg).map(m=>{
   const candidates=sales.filter(e=>Date.parse(e.createdAt)>=Date.parse(m.startedAt)&&Date.parse(e.createdAt)<=Date.parse(m.finishedAt));
   return {...m,drop:round(m.beforeKg-m.afterKg),candidates:candidates.map(e=>({id:e.id,item:e.itemLabel||e.item,qty:e.qty,unit:e.unit}))};
 });
 const actions=changes.filter(x=>["EDIT","DELETE","DENY","REJECT","RESETTLE"].includes(x.action));
 const staff=new Map<string,{name:string;lines:number;edits:number;blocked:number}>();
 function person(name:string){
   const p=staff.get(name)??{name,lines:0,edits:0,blocked:0};staff.set(name,p);return p;
 }
 events.forEach(e=>person(e.operator).lines++);
 actions.forEach(a=>{if(a.action==="DENY"||a.action==="REJECT")person(a.by).blocked++;else person(a.by).edits++});
 const buyers=new Map<string,{name:string;dates:Set<string>;gross:number;last:string}>();
 for(const e of sales){
   const name=e.partyName?.trim();if(!name)continue;
   const p=buyers.get(name)??{name,dates:new Set<string>(),gross:0,last:e.date};
   p.dates.add(e.date);p.gross+=e.amountInr;if(e.date>p.last)p.last=e.date;buyers.set(name,p);
 }
 const balances=new Map(debt.rows.map(x=>[x.name,x]));
 for(const r of debt.rows)if(r.balance>0&&!buyers.has(r.name))buyers.set(r.name,{name:r.name,dates:new Set<string>(),gross:0,last:""});
 const customers=Array.from(buyers.values(),p=>({name:p.name,days:p.dates.size,gross:round(p.gross),last:p.last,balance:balances.get(p.name)?.balance??0})).sort((a,b)=>b.balance-a.balance||b.gross-a.gross);
 return {events,actions,staff:Array.from(staff.values()),customers,overlaps,movements,counts:cash.counts,
   cashIn:cash.cashIn,cashOut:cash.cashOut,upiIn:cash.upiIn,upiOut:cash.upiOut,
   invoices:debt.creditInvoices.filter(x=>x.openInr>0),outstanding:debt.outstanding};
}
export function replenish(stock:number,perDay:number,lead:number,buffer:number,inbound:number,rate:number,budget:number){
 if(![stock,perDay,lead,buffer,inbound,rate,budget].every(numeric)||!perDay||!rate)return null;
 const need=Math.ceil(Math.max(0,perDay*(lead+buffer)-stock-inbound)*1000)/1000;
 const affordable=Math.min(need,Math.floor(budget/rate*1000)/1000);
 return {need,affordable,cost:round(need*rate),gap:round(Math.max(0,need*rate-budget)),beforeDelivery:round(Math.max(0,perDay*lead-stock))};
}
export function production(d:BizData,from:string,to:string){
 return d.mfg.filter(b=>b.date>=from&&b.date<=to).map(b=>{
   const y=computeBarrelYield({...b,suppliers:b.suppliers||[]});
   return {id:b.id,date:b.date,product:b.productItem,barrel:b.barrel,suppliers:(b.suppliers||[]).map(x=>x.name).join(", "),
     seed:y.totalSeedKg,oil:y.actualOilKg,cake:y.actualCakeKg,recovery:y.extractionEfficiencyPct,loss:y.unaccountedLossPct,
     review:y.cakeFlagged||y.shortExtraFlagged||(y.unaccountedLossPct!=null&&Math.abs(y.unaccountedLossPct)>MASS_BALANCE_TOLERANCE_PCT)};
 });
}
export function crush(lot:{seed:number;oil:number|null;cake:number|null},seedRate:number,processing:number,cakeRate:number,sell:number,ready:number){
 if(!lot.oil||lot.oil<0||lot.cake===null||![lot.seed,lot.cake,seedRate,processing,cakeRate,sell,ready].every(numeric)||!seedRate||!lot.seed||!ready||!sell)return null;
 const credit=lot.cake*cakeRate;
 const cost=lot.seed*seedRate+processing-credit;
 return {credit:round(credit),unit:round(cost/lot.oil),profit:round(sell*lot.oil-cost),advantage:round(ready*lot.oil-cost)};
}
