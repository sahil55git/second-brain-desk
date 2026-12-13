"use client";
import {useEffect,useState,type FormEvent,type ReactNode} from "react";
import {useScale} from "@/components/ScaleProvider";
import ClipReview from "./ClipReview";
import type {Review} from "@/lib/ownerReviewServer";
import {fields,estimate,validPlan,type Plan} from "@/lib/ownerProfit";
import {crush,replenish} from "@/lib/ownerControls";
import {rupees as rs} from "@/lib/ownerBrief";
import {settlement,brokerLines,clipWindow,consolidate,draftSale,snapshot,type Draft} from "@/lib/ownerTools";
import {businessDate} from "@/lib/register";

const tabs=["Profit","Exceptions","Purchasing","Manufacturing","Accounts","Staff","Customers","WhatsApp","Camera review","Daily manager","Offline sales","Branches"];
const stamp=(s:string)=>new Date(s).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"});
function Totals({items}:{items:Record<string,ReactNode>}){
 return <div className="rTotals">{Object.entries(items).map(([k,v])=><div key={k}><small>{k}</small><strong>{v??"—"}</strong></div>)}</div>;
}
function Numbers({labels,run,initial,action="Calculate"}:{labels:Record<string,string>;run:(n:Record<string,number>)=>void;initial?:Record<string,number>;action?:string}){
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const data=new FormData(e.currentTarget);
  run(Object.fromEntries(Object.keys(labels).map(k=>[k,Number(data.get(k))])));
 }
 return <form onSubmit={submit}>{Object.entries(labels).map(([k,label])=><label key={k}>{label}<input name={k} type="number" min="0" step="any" inputMode="decimal" defaultValue={initial?.[k]} required/></label>)}<button>{action}</button></form>;
}
async function request(path:string,body?:unknown){
 const r=await fetch(path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 if(r.redirected||!r.headers.get("content-type")?.includes("application/json"))throw Error("Sign in again and retry.");
 const v=await r.json();if(!r.ok)throw Error(v.error||"Request failed.");return v;
}
type Save=(kind:string,key:string,value:unknown)=>Promise<void>;
type Props={v:Review;save:Save};
function Profit({v,save}:Props){
 const [chosen,set]=useState("");
 const p=v.kg.products.find(x=>x.key===chosen)||v.kg.products[0];
 const s=v.kg.skipped;
 const scored=v.kg.products.map(x=>{const plan=v.plans.find(z=>z.key===x.key)?.plan;return {...x,plan,result:plan?estimate(x,plan):null}});
 const counted=scored.filter(x=>x.result);
 return <><section><h2>Counter profit estimates</h2><p>Posted kg sales less returns. GST invoices are separate. Enter costs on the same tax basis as sales. Recheck assumptions if quantities change.</p>
 <Totals items={{"Costed products":counted.length+" / "+scored.length,"Estimated result on costed products":counted.length?rs(counted.reduce((a,x)=>a+(x.result?.profit??0),0)):null}}/>
 <p className="hint">Excluded lines · {s.unposted} unposted, {s.split} split payment, {s.unitOrItem} missing item or unsupported units, {s.fresh} fresh crush.</p>
 {scored.map(x=><div className="rLine" key={x.key}><button onClick={()=>set(x.key)}>{x.name}</button> {x.kg} kg · {rs(x.net)} net · {rs(x.returns)} returns
 {x.result?<Totals items={{"Cost/kg":rs(x.result.costKg),"Margin/kg":rs(x.result.marginKg),"Period result":rs(x.result.profit),"Margin":x.result.margin===null?null:x.result.margin+"%","Break-even":x.result.breakEvenKg===null?null:x.result.breakEvenKg+" kg","Period return":x.result.returnPct===null?null:x.result.returnPct+"%"}}/>:<small>{x.kg<=0?"No positive net volume":"Cost inputs required"}</small>}</div>)}
 {!p&&<p>No qualifying kg sales in this period.</p>}</section>
 {p&&<section><h2>Costs · {p.name}</h2><p>Enter ₹ amounts. Use zero for a cost only if it does not apply. A zero capital value leaves return blank. Inputs are saved for this product, end date and period only.</p>
 <Numbers key={p.key} labels={fields} initial={v.plans.find(x=>x.key===p.key)?.plan} action="Save and calculate" run={n=>{if(validPlan(n))void save("cost",p.key,n as Plan)}}/></section>}</>;
}
function Note({v,save,id}:{id:string}&Props){
 const note=v.notes.find(n=>n.key===id);
 return <details><summary>{note?"Review note · "+note.by:"Add review note"}</summary>
 {note&&<small>{stamp(note.at)} · {note.note}</small>}
 <form onSubmit={e=>{e.preventDefault();void save("note",id,new FormData(e.currentTarget).get("note"))}}><input name="note" aria-label="Review note" maxLength={400} defaultValue={note?.note} required placeholder="Check, outcome or next action"/><button>Save note</button></form></details>;
}
function Bridge(){
 const {readings,connected}=useScale();
 const [now,clock]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>clock(Date.now()),2000);return ()=>clearInterval(timer)},[]);
 return <section><h2>Scale readings · {connected?"connected":"offline"}</h2>
 <small>Read only. No stock adjustment from this panel. The existing tank recorder is configured for SI850-KARADI.</small>
 {!Object.keys(readings).length&&<p>Waiting for the local bridge or Bluetooth scale.</p>}
 {Object.entries(readings).map(([name,r])=><div key={name} className="rLine">{name} · {r.weight} {r.unit||"unit unknown"} · {!connected||now-r.receivedAt>=10000?"last known":r.stable?"stable":"moving or unverified"}<small>{stamp(new Date(r.receivedAt).toISOString())}</small></div>)}</section>;
}
function Exceptions(p:Props){
 const {v}=p,r=v.report;
 return <><section><h2>Investigate before correcting</h2><p>Check for unrecorded stock movement or unbilled job work. Matches are time coincidences only. Check transfers, machine logs and receipts. Notes are dated today and never change the books.</p>
 {v.view.alerts.map(a=><div key={a.id} className="rLine rDanger"><b>{a.area}</b> · {a.message}<Note {...p} id={a.id}/></div>)}
 {r.counts.filter(c=>c.mismatch).map(c=><div key={c.id} className="rLine">{c.date} · {c.session} · {rs(Math.abs(c.diff))} {c.diff>0?"short":"extra"}<Note {...p} id={"cash-"+c.id}/></div>)}
 {!v.view.alerts.length&&!r.counts.some(c=>c.mismatch)&&"No report flags."}</section>
 <section><h2>Register watch · kg sales and other entries</h2>{v.watch.length===0&&"No unusual entries flagged."}{v.watch.map((w,j)=><p className="rDanger" key={j}>{w.date} · {w.area} · {w.text}</p>)}</section>
 <Bridge/><section><h2>Recorded tank drops</h2>{!r.movements.length&&"No drops found. Check scale connectivity."}
 {r.movements.map(m=><div className="rLine" key={m.id}><b>{m.source} · {m.drop} kg</b><small>{stamp(m.startedAt)} to {stamp(m.finishedAt)}</small>
 {m.candidates.length?m.candidates.map(x=><small key={x.id}>{x.id} · {x.item} {x.qty} {x.unit}</small>):<p className="rDanger">No posted sale during this movement. Check for missing billing or a transfer.</p>}<Note {...p} id={"tank-"+m.id}/></div>)}</section></>;
}
function Buying({v}:{v:Review}){
 const [out,set]=useState<ReactNode>(null);
 return <><section><h2>Replenishment scenarios</h2><p>Uses today’s physical count and average reported kg on recorded days over the last 14 completed days. Include only confirmed deliveries due within the planning window. Each calculation uses its own budget.</p>
 {v.view.facts.stock.map(s=><details key={s.name}><summary>{s.name} · {s.kg??"?"} kg · {s.date||"count missing"}</summary>
 {s.date===v.today&&s.kg!==null&&s.perDay&&s.perDay>0?<><p>{s.perDay} kg/day across {s.observations} recorded days.</p><Numbers labels={{lead:"Lead days",buffer:"Extra cover days",inbound:"Incoming kg",rate:"Delivered ₹/kg",budget:"Available ₹"}} run={n=>{
 const x=replenish(s.kg!,s.perDay!,n.lead,n.buffer,n.inbound,n.rate,n.budget);
 set(x?<><h2>{s.name} · last calculation</h2><Totals items={{"Required kg":x.need,"Affordable kg":x.affordable,"Order value":rs(x.cost),"Funding gap":rs(x.gap),"Potential shortfall before delivery, kg":x.beforeDelivery}}/></>:"Check rate and stock.");
 }}/></>:<p>Need a current count and positive recorded demand.</p>}</details>)}{out}</section>
 <section><h2>Delivered quotes and open orders</h2>{v.local.map(q=><p key={q.oil}>{q.oil} · {rs(q.rate)}/kg · {q.date}</p>)}
 {v.open.map(o=><div key={o.no} className="rLine">{o.no} · {o.supplier} · {o.status} · due {o.due||"unknown"}{o.lines.map((l,j)=><small key={j}>{l.item} · {l.left} {l.unit} estimated open</small>)}</div>)}
 {!v.open.length&&(v.orders?"No open orders found.":"Purchase orders disabled.")}
 <p>Check supplier receipts and units before including an order.</p></section></>;
}
function Manufacturing({v}:{v:Review}){
 const [out,set]=useState<ReactNode>(null);
 return <section><h2>Crush or buy</h2><p>Use the actual seed cost per kg, all processing costs for the batch, and the value of saleable khali only. Enter verified saleable kg separately. Exclude sediment and enter zero if none was recovered. Compare equivalent oil grades.</p>
 {v.machine.map(m=><div key={m.machine} className="rLine"><b>{m.machine}</b> · {m.batches} batches · {m.hours} running hours · {m.downtimeHrs} downtime hours · {m.unitsPerQtl??"?"} power units/qtl {m.serviceDue?" · Service due":""}</div>)}
 {!v.lots.length&&"No production batches in this period."}
 {v.lots.map(b=><details key={b.id}><summary>{b.product} · {b.barrel} · {b.date} · {b.recovery?.toFixed(1)??"?"}% recovery</summary>
 <p>{b.suppliers||"Supplier unrecorded"} · {b.seed} kg seed · {b.oil??"?"} kg oil · {b.cake??"?"} kg residue · {b.loss?.toFixed(2)??"?"}% unexplained loss</p>
 {b.review&&<p className="rDanger">Check yield or mass discrepancy before relying on this estimate.</p>}
 <Numbers labels={{seed:"Seed ₹/kg",process:"Batch processing ₹",saleable:"Saleable khali kg",cake:"Khali ₹/kg",sell:"Oil selling ₹/kg",buy:"Ready oil ₹/kg"}} run={n=>{
 const x=n.saleable+(b.oil??0)>b.seed||b.cake===null?null:crush({...b,cake:n.saleable},n.seed,n.process,n.cake,n.sell,n.buy);
 set(x?<><h2>Barrel {b.barrel} · last scenario</h2><Totals items={{"Khali credit":rs(x.credit),"Oil ₹/kg":rs(x.unit),"Batch contribution":rs(x.profit),"Savings vs buying":rs(x.advantage)}}/></>:"Check oil plus saleable khali against seed weight, complete batch weights and enter positive rates.");
 }}/></details>)}{out}</section>;
}
function Accounts(p:Props){
 const r=p.v.report;
 const [gap,set]=useState<string>();
 const [rows,paste]=useState("");const batch=settlement(rows);
 return <><section><h2>Register reconciliation</h2><p>Compare the selected period with cash movement and gross UPI activity. Exclude opening balances. Check bank fees and delayed settlements separately.</p>
 <Totals items={{"Cash in":rs(r.cashIn),"Cash out":rs(r.cashOut),"UPI in":rs(r.upiIn),"UPI out":rs(r.upiOut)}}/>
 <Numbers labels={{cash:"Actual cash in ₹",cashOut:"Actual cash out ₹",upi:"UPI received ₹",upiOut:"UPI paid ₹"}} run={n=>set("Actual less recorded · cash "+rs(n.cash-n.cashOut-r.cashIn+r.cashOut)+" · UPI "+rs(n.upi-n.upiOut-r.upiIn+r.upiOut))}/><p>{gap}</p></section>
 <section><h2>UPI receipt check</h2><p>Paste reference and gross amount per line separated by a comma or tab, for example ABC123,450.50. Use this period only. Only totals are compared. Rows remain on this device.</p>
 <textarea aria-label="UPI statement rows" maxLength={200000} value={rows} onChange={e=>paste(e.target.value)}/>
 {rows&&(batch?<Totals items={{Receipts:batch.count,Statement:rs(batch.amount),"Statement less register":rs(batch.amount-r.upiIn)}}/>:"Remove headers, invalid amounts and duplicate references.")}</section>
 <section><h2>Possible duplicate entries · {r.overlaps.length}</h2><p>Same name, business date and amount in the counter and invoice books. No automatic reversals.</p>
 {r.overlaps.map(o=><div className="rLine" key={o.id}>{o.invoice} · {o.party} · {o.date} · {rs(o.amount)}<small>Counter IDs · {o.matches.join(", ")}</small><Note {...p} id={"invoice-"+o.id}/></div>)}</section>
 <section><h2>Open credit invoices · all dates</h2>{r.invoices.map(x=><div key={x.id} className="rLine">{x.invoiceNo} · {x.party} · {x.date} · {rs(x.openInr)} open</div>)}</section></>;
}
function Staff(p:Props){
 const {v}=p;
 return <><section><h2>Activity by recorded name</h2><p>Lines include payments and split parts. Shared names may combine accounts. Changes and denied requests require context.</p>
 {v.report.staff.map(a=><div key={a.name} className="rLine">{a.name} · {a.lines} lines · {a.edits} changes · {a.blocked} denials</div>)}
 <h2>Due and overdue tasks</h2>{!v.work.length&&(v.tasks?"No open tasks due.":"Tasks disabled.")}{v.work.map(t=><p key={t.id}>{t.username} · {t.text} · {t.due}</p>)}</section>
 <section><h2>Changes and denials</h2>{v.report.actions.map(a=><div key={a.id} className="rLine">{a.by} · {a.action} · {a.entity} {a.entityId}<small>{stamp(a.at)}</small><Note {...p} id={"audit-"+a.id}/></div>)}</section></>;
}
function Customers({v}:{v:Review}){
 const [q,set]=useState("");
 return <section><h2>Customer activity · {rs(v.report.outstanding)} outstanding</h2>
 <p>Named counter sales before returns in the selected period. Balances include credit invoices across all dates. Check shared names and duplicate entries before following up.</p>
 <input className="full" aria-label="Find customer" placeholder="Search customers" value={q} onChange={e=>set(e.target.value)}/>
 {v.report.customers.filter(x=>x.name.toLowerCase().includes(q.toLowerCase())).map(c=><details key={c.name}><summary>{c.name} · {rs(c.balance)} balance</summary><p>{c.days} buying days · {rs(c.gross)} gross · Last purchase {c.last||"outside period"}</p>
 {c.balance>0&&<><small>Reminder draft · check before sharing</small><textarea readOnly value={"Hello "+c.name+", our Mahadev Traders records show "+rs(c.balance)+" outstanding as of "+v.today+". Please let us know if a payment is missing. Thank you."}/></>}</details>)}</section>;
}
function Broker({v,reload}:{v:Review;reload:()=>void}){
 const [raw,set]=useState(""),[day,date]=useState(v.today),[status,msg]=useState("");
 const lines=brokerLines(raw);
 return <section><h2>WhatsApp broker import</h2><p>Paste price lines only. Use the format Sunflower ₹142/kg. Check delivery to Bidar, tax, grade and date. Saving replaces that oil’s previous quote. No WhatsApp account is connected.</p>
 <label>Quote date<input type="date" max={v.today} value={day} onChange={e=>date(e.target.value)}/></label>
 <textarea aria-label="Broker prices" value={raw} maxLength={4000} onChange={e=>set(e.target.value)}/>
 <p role="status">{status}</p>
 {lines.map((x,j)=><div key={j} className="rLine">{x.line} · {x.rate&&v.market?<button onClick={async()=>{
 if(!window.confirm("Replace the delivered "+x.oil+" quote for "+day+" at ₹"+x.rate+"/kg?"))return;
 try{await request("/api/owner-brief",{action:"quote",date:day,oil:x.oil,rate:x.rate});msg("Saved "+x.oil);reload()}catch{msg("Save failed. Check the date and owner access.")}
 }}>Confirm {rs(x.rate)}/kg</button>:v.market?"Review format or units":"Market disabled"}</div>)}</section>;
}
function Camera(p:Props){
 const {v}=p;
 const [day,date]=useState(v.today),[start,a]=useState(""),[end,b]=useState("");
 const events=clipWindow(v.report.events,day,start,end);
 const changes=clipWindow(v.report.actions,day,start,end);
 const [clip,set]=useState("");
 useEffect(()=>()=>{if(clip)URL.revokeObjectURL(clip)},[clip]);
 return <section><h2>Camera evidence · manual review</h2><p>Select a local clip and its clock interval in IST. The video stays in this browser. Match timestamps after correcting camera clock drift. This tool does not identify people or detect theft.</p>
 <input type="file" accept="video/*" aria-label="Local video" onChange={e=>set(e.target.files?.[0]?URL.createObjectURL(e.target.files[0]):"")}/>
 {clip&&<ClipReview key={clip} clip={clip}/>}
 <form onSubmit={e=>e.preventDefault()}><label>Date<input type="date" value={day} min={v.from} max={v.today} onChange={e=>date(e.target.value)}/></label>
 <label>Start<input type="time" value={start} onChange={e=>a(e.target.value)}/></label><label>End<input type="time" value={end} onChange={e=>b(e.target.value)}/></label></form>
 {events&&day>=v.from&&day<=v.today?<><p>{events.length} posted lines · {changes?.length} audit changes</p>
 {events.map(e=><div key={e.id} className="rLine">{stamp(e.at)} · {e.operator} · {e.type} · {rs(e.amount)} · {e.mode}<small>{e.id}</small></div>)}
 {changes?.map(x=><p key={x.id}>{stamp(x.at)} · {x.by} · {x.action} · {x.entityId}</p>)}
 <Note key={day+start+end} {...p} id={"clip-"+day+"-"+start+"-"+end}/></>:"Select a same-day interval within this report."}</section>;
}
function Manager({v}:{v:Review}){
 const [answer,set]=useState("");
 return <><section><h2>Owner priorities · {v.today}</h2>
 <p>{v.view.brief}</p><p>Selected period · {v.report.overlaps.length} potential duplicate invoices, {v.report.movements.filter(x=>!x.candidates.length).length} tank drops without a concurrent sale, {v.lots.filter(l=>l.review).length} flagged batches.</p>
 {v.view.alerts.slice(0,6).map(a=><p key={a.id} className="rDanger">{a.message}</p>)}
 <p>{v.work.length} visible due tasks · {v.open.filter(o=>o.status==="late").length} visible late purchase orders.</p>
 {v.ask&&<><p>Optional AI summary uses the existing daily brief aggregates and market feed. Names and review notes are excluded. Runs only when requested.</p>
 <button disabled={answer==="Working…"} onClick={async()=>{set("Working…");try{set((await request("/api/owner-brief",{action:"ask",question:"Rank three checks for today using only dated facts. Include missing counts, collections, mill and market uncertainty."})).answer)}catch{set("AI unavailable. Use the recorded figures above.")}}}>Generate AI summary</button><p>{answer}</p></>}</section>
 <section><h2>Today’s review notes</h2>{v.notes.map(n=><div key={n.key} className="rLine">{n.key} · {n.note}<small>{n.by} · {stamp(n.at)}</small></div>)}</section></>;
}
function Offline({v,reload}:{v:Review;reload:()=>void}){
 const [rows,set]=useState<Draft[]>([]),[status,msg]=useState(""),[busy,wait]=useState(false);
 const prefix="desk:offline:"+v.username+":";
 function read(){
  try{
   const list=Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>JSON.parse(localStorage.getItem(k)||"null") as Draft);
   set(list.filter(d=>!!draftSale(d,businessDate(Date.now()))));
  }catch{msg("Cannot read local drafts. Verify device storage.")}
 }
 // Each draft has its own key so concurrent tabs cannot overwrite another bill.
 useEffect(()=>{
  const fn=()=>{read()};
  read();window.addEventListener("storage",fn);
  return ()=>window.removeEventListener("storage",fn);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[prefix]);
 function add(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const data=new FormData(e.currentTarget);
  const d={clientId:"c"+crypto.randomUUID().replace(/-/g,"").slice(0,26),date:businessDate(Date.now()),qty:Number(data.get("kg")),rateInr:Number(data.get("rate")),item:String(data.get("item")),paymentMode:data.get("payment")};
  if(!draftSale(d,v.today)){msg("Check quantity, rate and business date. Refresh after midnight.");return}
  try{localStorage.setItem(prefix+d.clientId,JSON.stringify(d));msg("Saved locally only.");read();e.currentTarget.reset()}catch{msg("Device could not save this draft.")}
 }
 async function post(d:Draft){
  const body=draftSale(d,businessDate(Date.now()));
  if(!body||busy||!confirm("Post a real sale for "+rs(body.amountInr)+" dated "+d.date+"? Confirm payment received, oil handed over and no existing bill."))return;
  wait(true);
  try{
   const current=await request("/api/owner-review?days=1");
   if(current.username!==v.username||current.today!==d.date){msg("Owner or business date changed. Reconcile this draft manually.");return}
   const r=await request("/api/register",body);
   if(!r.data?.id)throw Error();
   localStorage.removeItem(prefix+d.clientId);read();msg((r.duplicate?"Already posted · ":"Saved · ")+r.data.id);reload();
  }catch{msg("Posting not confirmed. Check register and retry this same draft only.")}
  finally{wait(false)}
 }
 return <section><h2>Offline sales · owner device</h2>
 <p>Keep this page open during a connection loss. Single paid kg sales only. Drafts stay unencrypted on this browser until posted or discarded. Use a private device. Closing or clearing browser storage can lose drafts.</p>
 <form onSubmit={add}><label>Oil<select name="item">{["sunflower","groundnut","karadi","ekatva"].map(s=><option key={s}>{s}</option>)}</select></label>
 <label>kg<input type="number" name="kg" step=".001" min=".001" required/></label>
 <label>₹/kg<input type="number" name="rate" step=".01" min=".01" required/></label>
 <label>Payment<select name="payment"><option>CASH</option><option>UPI</option></select></label>
 <button>Save local draft</button></form><p role="status">{status}</p>
 {rows.map(d=><div key={d.clientId} className="rLine">{d.date} · {d.item} · {d.qty} kg × {rs(d.rateInr)} · {d.paymentMode} · {rs(d.qty*d.rateInr)}
 <small>{d.clientId}</small>
 <button disabled={busy} onClick={()=>void post(d)}>Review and post online</button>
 <button disabled={busy} onClick={()=>{if(confirm("Discard local draft after checking register?")){localStorage.removeItem(prefix+d.clientId);read()}}}>Discard draft</button></div>)}</section>;
}
function Branches({v,save}:Props){
 const [name,set]=useState(""),[error,msg]=useState("");
 const rows=[v.own,...v.branches],net=consolidate(rows,v.today);
 return <section><h2>Daily branch comparison</h2>
 <p>Bidar uses current register flows. Enter verified daily totals from another branch. Saving the same branch name again replaces today’s snapshot. Transfers are included. This is movement, not profit.</p>
 {rows.map(r=><div key={r.branch}><b>{r.branch} · {r.date}</b><Totals items={{"Cash in":rs(r.cashIn),"Cash out":rs(r.cashOut),"UPI in":rs(r.upiIn),"UPI out":rs(r.upiOut)}}/></div>)}
 <h2>Combined net movement · {net===null?"Check names and dates":rs(net)}</h2>
 <label>Other branch<input maxLength={80} value={name} onChange={e=>set(e.target.value)}/></label>
 <Numbers labels={{cashIn:"Cash in ₹",cashOut:"Cash out ₹",upiIn:"UPI in ₹",upiOut:"UPI out ₹"}} action="Save branch totals" run={n=>{
 const x=snapshot({...n,date:v.today,branch:name},v.today);
 if(!x||x.branch.toLowerCase()==="bidar"){msg("Enter a different branch name.");return}
 if(v.branches.some(r=>r.branch.toLowerCase()===x.branch.toLowerCase())&&!confirm("Replace today’s snapshot for "+x.branch+"?"))return;
 msg("");void save("branch",x.branch,x);
 }}/><p>{error}</p></section>;
}
export default function ReviewDesk(){
 const [v,set]=useState<Review|null>(null),[busy,wait]=useState(false),[index,tab]=useState(0),[status,msg]=useState("");
 async function load(days:number,body?:unknown){
  wait(true);msg("");
  try{
   if(body)await request("/api/owner-review",body);
   set(await request("/api/owner-review?days="+days));
   if(body)msg("Saved and refreshed.");
  }catch(e){msg((e instanceof Error?e.message:"Refresh failed.")+" Check the last refresh time before relying on the figures.")}
  finally{wait(false)}
 }
 useEffect(()=>{void load(30)},[]);
 const reload=()=>void load(v?.days||30);
 const save:Save=async(kind,key,value)=>{if(v&&!busy)await load(v.days,{today:v.today,kind,key,value,days:v.days})};
 const Screen=[Profit,Exceptions,Buying,Manufacturing,Accounts,Staff,Customers,Broker,Camera,Manager,Offline,Branches][index];
 return <main className="owner review"><header><div><small>MAHADEV TRADERS / OWNER</small><h1>Business review</h1></div>
 <nav><a href="/command">Daily brief</a><button disabled={busy} onClick={reload}>Refresh</button></nav></header>
 {(busy||status)&&<div className="notice" role="status">{busy?"Working…":status}</div>}
 {v&&<><small>{v.from} to {v.today} · Updated {stamp(v.at)} IST</small>
 <select aria-label="Period" value={v.days} disabled={busy} onChange={e=>void load(Number(e.target.value))}><option value="1">Today</option><option value="7">7 days</option><option value="30">30 days</option></select>
 <nav className="rTabs">{tabs.map((t,j)=><button key={t} aria-pressed={index===j} onClick={()=>{tab(j);msg("")}}>{t}</button>)}</nav>
 <Screen key={index+"-"+v.days+"-"+v.today} v={v} save={save} reload={reload}/></>}
 </main>;
}
