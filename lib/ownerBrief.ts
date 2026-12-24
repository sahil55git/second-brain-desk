import {paymentWatch} from "./paymentWatch";
import { attentionList, cashReport, salesReport, udhaarReport, expenseReport, jobWorkReport, type BizData } from "./bizReports";
import { businessDate, postedEntries } from "./register";
import { STOCK_PRODUCTS, type StockProductEntry } from "./calculations";
import { mandiSignals, COMMODITIES, type MandiRow } from "./mandi";

const offset = (day: string, days: number) => businessDate(Date.parse(day + "T00:00:00+05:30") + days * 86400000);
const dated = (v: unknown, today: string): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today && Number.isFinite(Date.parse(v)) && offset(v,0) === v;
const link = (s: unknown): s is string => {
  if (typeof s !== "string") return false;
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; }
};
const clean = (s: unknown) => typeof s === "string" ? s.trim().slice(0,400) : "";
function records(x: unknown): Record<string, unknown>[] {
  return Array.isArray(x) ? x.slice(0,150).filter(v => v && typeof v === "object") : [];
}
export function marketSnapshot(input: unknown, today: string) {
  const raw = input as {quotes?: unknown; intelligence?: { signals?: unknown }} | null;
  const quotes = records(raw?.quotes).flatMap(q => {
    if (!dated(q.date,today) || !link(q.source) || !clean(q.name) || !clean(q.unit) || typeof q.value !== "number" || !Number.isFinite(q.value) || q.value <= 0) return [];
    return [{ name: clean(q.name), unit: clean(q.unit), value: q.value, date: q.date, source: q.source, basis: clean(q.basis), label: clean(q.label) }];
  });
  const signals = records(raw?.intelligence?.signals).flatMap(s => {
    if ((s.status !== "confirmed" && !(s.status==="forecast" && dated(s.validUntil,"9999-12-31") && s.validUntil>=today)) || !dated(s.sourceDate,today) || !link(s.sourceUrl) || !clean(s.summary)) return [];
    return [{ status: clean(s.status), validUntil:clean(s.validUntil), category: clean(s.category), title: clean(s.title), summary: clean(s.summary), date: s.sourceDate, source: s.sourceUrl }];
  });
  return { quotes, signals };
}
export const oils = ["Sunflower","Rice bran","Soyabean","Groundnut","Mustard","Karadi","Til","Coconut","Ekatva"];
export function delivered(oil: unknown, rate: unknown, date: unknown, today: string) {
  return typeof oil === "string" && oils.includes(oil) && typeof rate === "number" && Number.isFinite(rate) && rate > 0 && dated(date,today) ? { oil, rate, date } : null;
}
export const rupees = (n: number) => "₹" + n.toLocaleString("en-IN",{maximumFractionDigits:2});
export function ownerBrief(data: BizData, today: string, rows: MandiRow[], now = Date.now()) {
  const span = {from:today,to:today};
  const d = {...data,register:postedEntries(data.register)};
  const posted = new Set(d.register.map(e=>e.id));
  const held = data.register.filter(e=>!posted.has(e.id) && (e.kind==="SALE" || e.kind==="FRESH_CRUSH") && e.date<=today);
  const sales = salesReport(d,span);
  const cash = cashReport(d,span);
  const debt = udhaarReport(d,today);
  const expenses = expenseReport(d,span).total;
  const week = salesReport(d,{from:offset(today,-7),to:offset(today,-1)});
  const prior = salesReport(d,{from:offset(today,-14),to:offset(today,-8)});
  const stock = oilCoverage(d.closings,today);
  const alerts = attentionList(d,today,now).filter(a=>a.severity!=="info");
  const seed = mandiSignals(rows.filter(r=>COMMODITIES.includes(r.commodity) && dated(r.date,today) && r.modalQtl>0 && r.variety!=="manual"),COMMODITIES)
    .map(m=>({commodity:m.commodity,date:m.latestDate,rupeesPerQuintal:m.latest,average30:m.avg30,markets:m.markets}));
  const jobs = jobWorkReport(d,span,now);
  const verifyBills=paymentWatch(data.register.filter(x=>x.date===today&&x.kind==="SALE").map(r=>({...r,createdByName:null}))).length;
  const facts = {today,verifyBills, counterGross:sales.counterTotal, invoiceGross:sales.invoiceTotal, jobIntakes:jobs.intakes, seedKg:jobs.seedKg, overdueJobs:jobs.overdue, netSales:sales.total, returns:sales.refundTotal, expenses, cashIn:cash.cashIn, cashOut:cash.cashOut, upiIn:cash.upiIn, latestCount:cash.counts[0]?.counter??null,
    systemAtCount:cash.counts[0]?.system??null, cashFlags:cash.mismatches, outstanding:debt.outstanding, heldLines:held.length,
    heldValue:Math.round(held.reduce((n,e)=>n+e.amountInr,0)*100)/100, lastSeven:week.total, previousSeven:prior.total,
    stock, seed, critical:alerts.filter(a=>a.severity==="critical").length, cautions:alerts.filter(a=>a.severity==="caution").length};
  const brief = [
    today+" · Posted sales "+rupees(sales.total)+" after "+rupees(sales.refundTotal)+" returns. Expenses and payments "+rupees(expenses)+".",
    "Counter "+rupees(sales.counterTotal)+" + GST invoices "+rupees(sales.invoiceTotal)+" before returns. Check for duplicate entries across books.",
    "Job work · "+jobs.intakes+" intakes, "+jobs.seedKg+" kg today. "+jobs.overdue+" overdue settlements overall.",
    "Register cash in "+rupees(cash.cashIn)+", out "+rupees(cash.cashOut)+". "+(cash.counts.length?cash.mismatches+" flagged counts.":"Cash count missing."),
    held.length?held.length+" sale lines awaiting payment or confirmation ("+rupees(facts.heldValue)+"). Check before release.":"",
    "Udhaar outstanding "+rupees(debt.outstanding)+". "+facts.critical+" critical alerts and "+facts.cautions+" cautions.",
    "Last 7 complete days "+rupees(week.total)+" vs "+rupees(prior.total)+" the week before.",
    ...stock.filter(s=>s.kg!==null && s.date===today).map(s=>s.name+" "+s.kg+" kg"+(s.days===null?"":", about "+s.days+" days left")+"."),
    stock.some(s=>s.kg===null || s.date!==today)?"Some oils lack a complete count today. Check stock before ordering.":"",
    ...seed.map(m=>m.commodity+" seed "+rupees(m.rupeesPerQuintal)+"/qtl · "+m.date)
  ].filter(Boolean).join("\n");
  return {facts, brief, alerts, collections:debt.rows.filter(r=>r.balance>0).slice(0,5)};
}

export function oilCoverage(closings:{date:string;createdAt:string;stock:unknown}[],today:string){
  // Prefer the latest reported sale for each completed date. Tank drops may include transfers.
  const counts = closings.filter(c=>c.stock && c.date<=today).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const since = offset(today,-14);
  const stock = STOCK_PRODUCTS.filter(p=>p.key!=="teapowder").map(p=>{
    let kg:number|null=null, date:string|null=null;
    const salesByDay = new Map<string,number>();
    for (const c of counts) {
      const cell = (c.stock as Record<string, StockProductEntry>)[p.key];
      if (typeof cell?.today==="number" && (!date || c.date>date)) { kg=cell.today; date=c.date; }
      if (p.hasReportSale && c.date>=since && c.date<today && typeof cell?.reportSale==="number" && cell.reportSale>=0 && !salesByDay.has(c.date)) salesByDay.set(c.date,cell.reportSale);
    }
    const avg = salesByDay.size ? Array.from(salesByDay.values()).reduce((a,b)=>a+b,0)/salesByDay.size : null;
    return {name:p.label,date,kg,observations:salesByDay.size,perDay:avg===null?null:Math.round(avg*100)/100,
      days:date===today && kg!==null && kg>=0 && avg && avg>0 ? Math.floor(kg/avg):null};
  });
  return stock;
}
