"use client";

import {useEffect,useState,type FormEvent} from "react";
import type {ManagerData,Digest} from "@/lib/dailyManagerServer";
import {rupees} from "@/lib/ownerBrief";

const time=(at:string)=>new Date(at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
async function api(body?:unknown){
 const r=await fetch("/api/daily-manager",{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 if(r.redirected||!r.headers.get("content-type")?.includes("application/json"))throw Error("Sign in as owner and reload.");
 const data=await r.json();
 if(!r.ok)throw Error(data.error||"Unable to refresh.");
 return data;
}
function Numbers({s}:{s:Digest["summary"]}){
 return <><div className="dmItems">
 <span>Counter <b>{rupees(s.counter)}</b></span><span>Invoices <b>{rupees(s.invoices)}</b></span>
 <span>Returns <b>{rupees(s.returns)}</b></span><span>Held sales <b>{rupees(s.heldValue)}</b></span>
 <span>Cash in <b>{rupees(s.cashIn)}</b></span><span>Cash out <b>{rupees(s.cashOut)}</b></span>
 <span>UPI in <b>{rupees(s.upiIn)}</b></span><span>UPI out <b>{rupees(s.upiOut)}</b></span>
 <span>Udhaar <b>{rupees(s.openCredit)}</b></span><span>Job work <b>{s.seedKg} kg</b></span>
 </div><small>Counter and invoice totals are before returns and may overlap. Held payments and udhaar include earlier dates.</small></>;
}
function History({rows}:{rows:Digest[]}){
 return <section><h2>Last seven days</h2>
 {!rows.length&&<p>No scheduled snapshots recorded yet.</p>}
 {rows.map(r=><details key={r.summary.at}><summary>{r.slot} · {time(r.summary.at)} IST · {r.alerts.length} checks</summary>
 <Numbers s={r.summary}/>{r.alerts.map((x,j)=><p key={j}><b>{x.level}</b> · {x.title}</p>)}
 {r.advice?<p>AI · {r.advice.provider} · verify before acting{"\n"}{r.advice.text}</p>:r.requested?<small>AI commentary pending or unavailable.</small>:null}</details>)}</section>;
}
export default function Manager(){
 const [v,set]=useState<ManagerData|null>(null);
 const [busy,wait]=useState(false),[notice,msg]=useState(""),[all,show]=useState(false),[answer,advice]=useState("");
 async function load(body?:unknown){
  wait(true);msg("");advice("");
  try{
   if(body)await api(body);
   set(await api());
   if(body)msg("Saved. Priorities refreshed.");
  }catch(err){msg((err instanceof Error?err.message:"Refresh failed.")+" Check the timestamp on any previous figures.");}
  finally{wait(false)}
 }
 useEffect(()=>{void load()},[]);
 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const data=new FormData(e.currentTarget);
  const number=(k:string)=>data.get(k)?Number(data.get(k)):null;
  void load({action:"settings",day:v?.day,config:{cover:number("cover"),receivable:number("receivable"),scheduled:data.has("scheduled"),ai:data.has("ai")}});
 }
 async function ask(){
  wait(true);advice("");msg("");
  try{const r=await api({day:v?.day,action:"explain"});advice(time(r.at)+" IST · "+r.advice.provider+"\n"+r.advice.text)}
  catch(e){msg(e instanceof Error?e.message:"AI unavailable.")}
  finally{wait(false)}
 }
 const open=v?.actions.filter(x=>!x.checked)??[];
 const urgent=open.filter(x=>x.level==="Urgent");
 return <main className="owner review daily">
  <header><div><small>MAHADEV TRADERS / OWNER</small><h1>Daily manager</h1></div>
   <nav><a href="/command">Owner desk</a><a href="/command/review">Business review</a><button disabled={busy} onClick={()=>void load()}>↻ Refresh</button></nav></header>
  {(busy||notice)&&<div role="status" className="notice">{busy?"Updating…":notice}</div>}
  {v&&<>
   <small>Business day {v.day} · Updated {time(v.summary.at)} IST</small>
   <div className="rTotals"><div><small>Urgent checks</small><strong>{urgent.length}</strong></div>
   <div><small>All unchecked</small><strong>{open.length}</strong></div>
   <div><small>Unconfirmed</small><strong>{rupees(v.summary.heldValue)}</strong></div>
   <div><small>Open credit</small><strong>{rupees(v.summary.openCredit)}</strong></div></div>
   <div className="dmLayout"><div>
    <section><h2>What to check first</h2><p className="hint">Marking an item reviewed only changes your checklist. Refresh to see new evidence. Changed checks return to the list.</p>
    <div className="dmControls"><button onClick={()=>show(!all)}>{all?"Hide reviewed":"Show reviewed ("+(v.actions.length-open.length)+")"}</button></div>
    {!open.length&&<p>No unchecked priorities in this snapshot.</p>}
    {(all?v.actions:open).map(x=><div className={"dmTask "+(x.level==="Urgent"&&!x.checked?"dmHigh":"")} key={x.id}>
     <div className="dmRank">{x.checked?"Reviewed · "+time(x.checked):x.level}</div>
     <h3>{x.title}</h3><p>{x.detail}</p><div className="dmControls">
     <a href={"/command/review?area="+encodeURIComponent(x.area)}>{x.area}</a>
     <button disabled={busy} className="dmMuted" onClick={()=>void load({action:"check",day:v.day,id:x.id,checked:!x.checked})}>{x.checked?"Reopen":"✓ Mark reviewed"}</button>
     </div></div>)}
    </section>
    {v.aiAvailable&&<section><h2>AI action summary</h2><p>Uses fresh totals and alert counts. Check the underlying records before acting.</p>
    <button disabled={busy} onClick={()=>void ask()}>Generate summary</button><p>{answer}</p></section>}
   </div><div>
    <section><h2>Today’s figures</h2><Numbers s={v.summary}/></section>
    <section><h2>Schedule and alerts</h2><p>7:35 am · 1:05 pm · 9:05 pm IST. Runs may be delayed. Snapshots stay in the app.</p>
    <small>{!v.config.scheduled?"Paused":!v.schedulerConfigured?"Scheduling runs only in production.":v.history.length?"Last recorded · "+time(v.history[0].summary.at)+" IST":"No successful run verified yet."}</small>
    <form onSubmit={save} key={JSON.stringify(v.config)}>
     <label className="dmCheck"><input type="checkbox" name="scheduled" defaultChecked={v.config.scheduled}/>Save scheduled summaries</label>
     <label>Stock cover alert · days or less<input type="number" name="cover" step="1" min="0" defaultValue={v.config.cover??""} placeholder="Optional"/></label>
     <label>Udhaar alert · ₹ or more<input type="number" name="receivable" min="0" step=".01" defaultValue={v.config.receivable??""} placeholder="Optional"/></label>
     {v.aiAvailable&&<label className="dmCheck"><input type="checkbox" name="ai" defaultChecked={v.config.ai}/>Include AI in scheduled summaries</label>}
     <small>These settings apply to the business. AI sends aggregate amounts and alert counts to configured providers. Names and review notes stay out. Provider charges may apply.</small>
     <button disabled={busy}>Save preferences</button></form></section>
    <History rows={v.history}/>
   </div></div>
  </>}
 </main>;
}
