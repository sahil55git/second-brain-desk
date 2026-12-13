import {numeric,round,shiftDay} from "./ownerProfit";
import {oils} from "./ownerBrief";

// Strict settlement rows: a reference and a positive gross amount, never a guessed direction.
export function settlement(text:string){
 const seen=new Set<string>();let paise=0;
 const rows=text.split(/\r?\n/).filter(x=>x.trim());
 if(!rows.length)return null;
 for(const row of rows){
   const m=/^\s*([a-z0-9_./-]+)[,\t]\s*(\d+(?:\.\d{1,2})?)\s*$/i.exec(row);
   if(!m||seen.has(m[1].toLowerCase())||+m[2]<=0)return null;
   seen.add(m[1].toLowerCase());paise+=Math.round(+m[2]*100);
   if(!Number.isSafeInteger(paise))return null;
 }
 return {count:seen.size,amount:paise/100};
}
export function brokerLines(text:string){
 return text.split(/\r?\n/).filter(s=>s.trim()).map(line=>{
   const m=/^\s*([a-z ]+?)\s*[:=-]?\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)\s*\/\s*kg\s*$/i.exec(line);
   const oil=m&&oils.find(x=>x.toLowerCase()===m[1].toLowerCase());
   return oil&&m&&Number.isFinite(+m[2])&&+m[2]>0?{line,oil,rate:+m[2]}:{line,oil:null,rate:null};
 });
}
export function validDate(v:unknown):v is string{
 return typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&shiftDay(v,0)===v;
}
export function clipWindow<T extends {at:string}>(rows:T[],day:string,start:string,end:string){
 if(!validDate(day)||![start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||start>end)return null;
 const time=(t:string,s:string)=>Date.parse(day+"T"+t+":"+s+"+05:30");
 return rows.filter(r=>Date.parse(r.at)>=time(start,"00")&&Date.parse(r.at)<=time(end,"59.999"));
}
// Mean absolute pixel change over a downsampled frame. No identity or object inference.
export function frameDelta(a:Uint8ClampedArray,b:Uint8ClampedArray){
 if(!a.length||a.length!==b.length||a.length%4!==0)return null;
 let sum=0;
 for(let i=0;i<a.length;i+=4)sum+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
 return round(100*sum/(a.length/4*3*255));
}
export type Snapshot={branch:string;date:string;cashIn:number;cashOut:number;upiIn:number;upiOut:number};
export function snapshot(v:unknown,today:string):Snapshot|null{
 const x=v as Snapshot;
 if(!x||typeof x.branch!=="string"||!x.branch.trim()||x.branch.length>80||!validDate(x.date)||x.date>today||
 ![x.cashIn,x.cashOut,x.upiIn,x.upiOut].every(numeric))return null;
 return {branch:x.branch.trim(),date:x.date,cashIn:round(x.cashIn),cashOut:round(x.cashOut),upiIn:round(x.upiIn),upiOut:round(x.upiOut)};
}
export function consolidate(rows:Snapshot[],date:string){
 const seen=new Set<string>();let total=0;
 for(const r of rows){
   const k=r.branch.toLowerCase().trim();
   if(r.date!==date||seen.has(k))return null;
   seen.add(k);total+=r.cashIn-r.cashOut+r.upiIn-r.upiOut;
 }
 return round(total);
}
export type Draft={clientId:string;date:string;item:string;qty:number;rateInr:number;paymentMode:"CASH"|"UPI"};
export function draftSale(v:unknown,today:string){
 const d=v as Draft;
 if(!d||typeof d.clientId!=="string"||!/^c[a-z0-9]{6,30}$/.test(d.clientId)||!validDate(d.date)||d.date>today||
 !["sunflower","groundnut","karadi","ekatva"].includes(d.item)||!["CASH","UPI"].includes(d.paymentMode)||
 !numeric(d.qty)||!d.qty||!numeric(d.rateInr)||!d.rateInr||!Number.isFinite(d.qty*d.rateInr)||round(d.qty*d.rateInr)<=0)return null;
 return {clientId:d.clientId,kind:"SALE",date:d.date,item:d.item,qty:d.qty,unit:"kg",rateInr:d.rateInr,amountInr:round(d.qty*d.rateInr),paymentMode:d.paymentMode,counterBill:true,handover:"GIVEN",notes:"Owner-confirmed offline sale"};
}
