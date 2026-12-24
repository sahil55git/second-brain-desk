"use client";
import { useEffect, useState } from "react";
import { oils, rupees as rs, type ownerBrief, type marketSnapshot } from "@/lib/ownerBrief";
import CommandCentre from "./CommandCentre";
import "./owner.css";

type View = ReturnType<typeof ownerBrief> & {
  at:string; ai:boolean; marketOn:boolean; feedFailed:boolean; market:ReturnType<typeof marketSnapshot>;
  local:{oil:string;rate:number;date:string}[];
};
async function request(body?:object,path="/api/owner-brief") {
  const r = await fetch(path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const value = await r.json();
  if (!r.ok) throw new Error(path==="/api/mandi"?"Market refresh failed.":value.error||"Please retry.");
  return value;
}
const message = (e:unknown)=>e instanceof Error?e.message:"Please retry.";
export default function OwnerDesk() {
  const [view,setView]=useState<View|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [ops,setOps]=useState(false);
  const [question,setQuestion]=useState("");
  const [answer,setAnswer]=useState("");
  const [oil,setOil]=useState(oils[0]);
  const [rate,setRate]=useState("");
  const [date,setDate]=useState("");
  async function load(body?:object,path?:string) {
    setBusy(true); setNotice(""); setAnswer("");
    try {
      if (body) await request(body,path);
      const v:View=await request();
      setView(v);
      if (body) setNotice(path?"Check feed status and quote dates below.":"Saved. Review the dated values below.");
    } catch(e) { setNotice(message(e)+" Any figures still shown are from the previous refresh."); }
    finally { setBusy(false); }
  }
  useEffect(()=>{void load();},[]);
  async function ask(q:string) {
    setQuestion(q); setBusy(true); setAnswer(""); setNotice("");
    try {
      const r=await request({action:"ask",question:q});
      setAnswer(r.provider+" · Verify before acting\n"+r.answer);
    } catch(e) { setAnswer(message(e)); } finally { setBusy(false); }
  }
  const f=view?.facts;
  const copyText=view?[view.brief,...view.local.map(q=>q.oil+" delivered Bidar "+rs(q.rate)+"/kg · "+q.date),
    ...view.market.quotes.map(q=>q.name+" "+q.value+" "+q.unit+" · "+q.date+" "+q.basis+" "+q.source),
    ...view.market.signals.map(s=>s.status+" "+s.date+" · "+s.summary+" "+s.source)].join("\n"):"";
  return <>
    <div className="owner" style={ops?{paddingBottom:0}:undefined}>
      <header><div><small>MAHADEV TRADERS  /  BIDAR</small><h1>Owner desk</h1></div>
        <nav><a href="/reports/operations">▤ Owner operations</a><a href="/command/mobile">▣ Mobile view</a><a href="/">⌂ Home</a><a href="/command/manager">☀ Daily manager</a><a href="/command/review">▦ Business review</a><button onClick={()=>setOps(!ops)}>{ops?"◀ Daily brief":"▦ Operations"}</button>
        {!ops && <button disabled={busy} onClick={()=>void load()}>↻ {busy?"Working…":"Refresh"}</button>}</nav></header>
      {!ops && <><div role="status">{notice || (view?"Updated "+new Date(view.at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST":busy?"Loading records…":"")}</div>
      {view && f && <>
        <div className="oTiles">
          <a href="/reports">Posted sales today<strong>{rs(f.netSales)}</strong>After {rs(f.returns)} returns</a>
          <a href="/cash">Register cash in<strong>{rs(f.cashIn)}</strong>Out {rs(f.cashOut)} · UPI in {rs(f.upiIn)}</a>
          <a href="/cash">Latest count today<strong>{f.latestCount==null?"Missing":rs(f.latestCount)}</strong>{f.systemAtCount!=null?"Expected "+rs(f.systemAtCount):"Check drawer"}</a>
          <a href="/insights#udhaar">Udhaar outstanding<strong>{rs(f.outstanding)}</strong>All open balances</a>
        </div>
        <div className="oGrid"><div>
        <section className="oLead"><small>DAILY BRIEF  /  {f.today}</small><p>{view.brief}</p>
        <button onClick={async()=>{try {await navigator.clipboard.writeText(copyText);setNotice("Brief copied with dated market notes.");}catch{setNotice("Clipboard blocked. Select the text to copy.");}}}>⧉ Copy brief & market notes</button></section>
        <section><h2>Review first · {view.alerts.length}</h2>
          {!!f.heldLines && <a className="oRow warn" href="/register/cashier">⚠ {f.heldLines} unconfirmed sale lines · {rs(f.heldValue)} excluded. Check payment before release ↗</a>}
          {view.alerts.length===0 && <p>No report alerts in loaded records.</p>}
          {view.alerts.map(a=><a className={"oRow "+(a.severity==="critical"?"warn":"")} href={a.area==="Cash"?"/cash":"/reports"} key={a.id}><b>{a.area} ↗</b> {a.message}</a>)}
          <p className="hint">Investigate stock gaps for unrecorded movement. Check missing mill records for unbilled batches.</p>
        </section>
        {view.ai && <section><h2>Ask the business manager</h2><p className="hint">On request, the configured AI receives your question, aggregate figures and market notes. Leave out names and personal details.</p>
          {["What needs attention first?","Which oils need a count or a quote?","Summarise market risks with dates."].map(q=><button key={q} disabled={busy} onClick={()=>void ask(q)}>{q}</button>)}
          <form onSubmit={e=>{e.preventDefault();void ask(question);}}><input required maxLength={600} aria-label="Business question" placeholder="Ask about sales or stock" value={question} onChange={e=>setQuestion(e.target.value)}/><button disabled={busy||!question.trim()}>Ask ↗</button></form>
          <p role="status">{answer}</p></section>}
        <section><h2>Largest open balances</h2>{view.collections.map(r=><a key={r.name} href="/insights#udhaar" className="oRow"><b>{r.name} · {rs(r.balance)}</b> Last activity {r.last} ↗</a>)}
          {!view.collections.length && "No outstanding balances."}</section>
        </div><div>
        <section><h2>Oil stock · physical counts</h2><p className="hint">Cover uses today’s count and average reported sales on recorded days in the previous 14 days. Missing counts or sales leave cover blank.</p>
          {f.stock.map(s=><div key={s.name} className="oRow"><b>{s.name} · {s.kg===null?"Uncounted":s.kg+" kg"} {s.days!==null?"· "+s.days+"d cover":""}</b>
          <small>{s.date||"No tally"} {s.date && s.date!==f.today?"· historical":""} {s.perDay!==null?"· "+s.perDay+" kg/day ("+s.observations+" days)":""}</small></div>)}
        </section>
        {view.marketOn && <>
          <section><h2>Delivered Bidar · ₹/kg</h2><p className="hint">Enter a broker’s all-in delivered oil rate. Saving replaces the displayed quote for that oil.</p>
            <form onSubmit={e=>{e.preventDefault();void load({action:"quote",oil,rate:Number(rate),date:date||f.today});}}>
              <select aria-label="Oil" value={oil} onChange={e=>setOil(e.target.value)}>{oils.map(o=><option key={o}>{o}</option>)}</select>
              <input aria-label="Delivered rate" required type="number" min="0.01" step="0.01" placeholder="₹/kg" value={rate} onChange={e=>setRate(e.target.value)}/>
              <input aria-label="Quote date" type="date" required max={f.today} value={date||f.today} onChange={e=>setDate(e.target.value)}/>
              <button disabled={busy}>＋ Save quote</button>
            </form>{view.local.map(q=><div key={q.oil} className="oRow">{q.oil} · {rs(q.rate)}/kg · {q.date}{q.date!==f.today?" · historical":""}</div>)}</section>
          <section><h2>Seed markets · ₹/quintal</h2><a href="https://data.gov.in/">Agmarknet ↗</a> · Average of modal prices
            <button disabled={busy} onClick={()=>void load({refresh:true},"/api/mandi")}>↻ Fetch prices</button>
            {view.feedFailed && <p className="warn">Feed unavailable. Any saved rates may be old.</p>}
            {!f.seed.length && <p>No seed rates available.</p>}
            {f.seed.map(s=><div className="oRow" key={s.commodity}><b>{s.commodity} · {rs(s.rupeesPerQuintal)}</b>
              <small>{s.date}{s.date!==f.today?" · historical":""} · {s.markets} observations {s.average30!==null?"· 30d avg "+rs(s.average30):""}</small></div>)}</section>
          <section><h2>Oil market intelligence</h2><p className="hint">Import a Mahadev Oil Intelligence JSON snapshot. This replaces the previous import with valid dated quotes and source-linked confirmed notes or unexpired forecasts. Indications exclude local delivery unless specified.</p>
          <input aria-label="Import market snapshot" type="file" accept=".json" disabled={busy} onChange={async e=>{
            const file=e.target.files?.[0]; e.target.value="";
            if(!file)return;
            if(file.size>1000000)return setNotice("Choose a JSON snapshot under 1 MB.");
            try {await load({action:"import",snapshot:JSON.parse(await file.text())});}catch{setNotice("Invalid JSON snapshot.");}
          }}/>
          {!view.market.signals.length && <p>No sourced weather, supply or sentiment notes imported.</p>}
          {view.market.signals.map((s,i)=><a key={i} href={s.source} className="oRow" target="_blank" rel="noreferrer"><b>{s.category} · {s.status} · {s.date} ↗</b> {s.summary}</a>)}
          {view.market.quotes.map((q,i)=><a key={i} href={q.source} className="oRow" target="_blank" rel="noreferrer"><b>{q.name} · {q.value} {q.unit}</b><small>{q.date} ↗ · {q.label} · {q.basis}</small></a>)}</section>
        </>}
        </div></div>
      </>}</>}
    </div>
    {ops && <CommandCentre/>}
  </>;
}
