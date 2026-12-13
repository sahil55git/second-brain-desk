import { businessDate, postedEntries, splitInfo } from "./register";
import type { RegisterRow } from "./bizReports";

export const round = (x:number)=>Math.round(x*100)/100;
export const shiftDay = (date:string,n:number)=>businessDate(Date.parse(date+"T00:00:00+05:30")+86400000*n);
export const fields = {
  material:"Oil or blend cost / kg", freight:"Freight / kg", packing:"Packaging / kg",
  labour:"Direct labour / kg", power:"Power / kg", shrink:"Wastage cost / kg",
  credit:"Credit cost / kg", fixed:"Allocated overhead for period",
  capital:"Average capital employed", discount:"Extra discounts for period, excluding those in bills"
};
export type Plan=Record<keyof typeof fields,number>;
export function numeric(x:unknown): x is number {return typeof x==="number" && Number.isFinite(x) && x>=0;}
export function validPlan(v:unknown):v is Plan{
  return !!v && typeof v==="object" && Object.keys(v).length===Object.keys(fields).length &&
    Object.keys(fields).every(k=>numeric((v as Record<string,unknown>)[k]));
}
export function kgRows(rows:RegisterRow[],from:string,to:string){
  const candidates=rows.filter(r=>r.date>=from && r.date<=to && ["SALE","SALE_RETURN","FRESH_CRUSH"].includes(r.kind));
  const posted=postedEntries(candidates);
  const products=new Map<string,{key:string;name:string;kg:number;net:number;returns:number;lines:number}>();
  const skipped={unposted:candidates.length-posted.length,split:0,unitOrItem:0,fresh:0};
  for(const r of posted){
    // Split rows can repeat product quantities. Do not assign partial cost or revenue.
    if(splitInfo(r.details)){skipped.split++;continue;}
    if(r.kind==="FRESH_CRUSH"){skipped.fresh++;continue;}
    if(!r.item || r.item==="other" || !r.qty || r.qty<=0 || r.unit?.trim().toLowerCase()!=="kg" || !numeric(r.amountInr)){skipped.unitOrItem++;continue;}
    const p=products.get(r.item)??{key:r.item,name:r.itemLabel||r.item,kg:0,net:0,returns:0,lines:0};
    const sign=r.kind==="SALE"?1:-1;
    p.kg+=sign*r.qty;p.net+=sign*r.amountInr;p.lines++;
    if(sign<0)p.returns+=r.amountInr;
    products.set(r.item,p);
  }
  return {skipped,products:Array.from(products.values(),p=>({...p,kg:Math.round(p.kg*1000)/1000,net:round(p.net),returns:round(p.returns)}))};
}
export function estimate(p:{kg:number;net:number},v:Plan){
  if(!validPlan(v)||v.material<=0||p.kg<=0)return null;
  const variable=v.material+v.freight+v.packing+v.labour+v.power+v.shrink+v.credit;
  const revenue=p.net-v.discount;
  const contribution=revenue/p.kg-variable;
  const profit=contribution*p.kg-v.fixed;
  return {revenue:round(revenue),costKg:round(variable+v.fixed/p.kg),marginKg:round(profit/p.kg),profit:round(profit),
    margin:revenue>0?round(100*profit/revenue):null,breakEvenKg:contribution>0?Math.ceil(v.fixed/contribution*1000)/1000:null,
    returnPct:v.capital>0?round(100*profit/v.capital):null};
}
