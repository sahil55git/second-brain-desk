import {salt,keyFor,seal,open,valid,amount,saveDraft,migrate} from "./crypto.mjs";
const el=id=>document.getElementById(id);
const say=t=>{el("msg").textContent=t};
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const money=n=>"₹"+n.toLocaleString("en-IN",{maximumFractionDigits:2});
let vault=null,working=false,timer;
const header=user=>"mahadev:v1:user:"+encodeURIComponent(user);
const bucket=owner=>"mahadev:v1:sales:"+owner+":";
function status(){
 el("network").textContent=navigator.onLine?"Network detected · owner checked before posting":"Offline · save drafts locally";
}
window.addEventListener("online",status);
window.addEventListener("offline",status);
status();
async function cachePage(){
 if(!("serviceWorker" in navigator))throw Error();
 const reg=await navigator.serviceWorker.register("./sw.js");
 if(!reg.active)await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,20000))]);
 if(!(await caches.match(location.origin+location.pathname)))throw Error();
 el("ready").textContent="Offline ready · Bookmark this page";
}
cachePage().catch(()=>{el("ready").textContent="Page not cached. Keep open and reconnect to prepare offline access."});
async function api(body){
 const r=await fetch("/api/owner-offline",{redirect:"error",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json();
 if(!r.ok)throw new Error(data.error);
 return data;
}
async function run(fn){
 if(working)return;
 working=true;say("");
 document.querySelectorAll("button").forEach(b=>b.disabled=true);
 try{await fn()}catch{say("Action incomplete. Check storage, owner login and connection. Retain any pending draft.")}
 finally{working=false;document.querySelectorAll("button").forEach(b=>b.disabled=false)}
}
function lock(){
 if(working){timer=setTimeout(lock,10000);return}
 vault=null;clearTimeout(timer);el("rows").replaceChildren();el("heading").textContent="Local drafts";
 el("access").hidden=false;el("desk").hidden=true;
 el("unlock").reset();el("add").reset();el("file").value="";el("original").value="";el("total").textContent="₹0";
 el("againLabel").hidden=true;el("enter").textContent="Continue";say("Drafts locked.");
}
function touch(){clearTimeout(timer);if(vault)timer=setTimeout(lock,300000)}
for(const evt of ["pointerdown","keydown","scroll"])document.addEventListener(evt,touch,{passive:true});
window.addEventListener("pagehide",()=>{vault=null;el("rows").replaceChildren();el("desk").hidden=true});
window.addEventListener("pageshow",e=>{if(e.persisted)lock()});
el("lock").onclick=lock;
el("user").oninput=()=>{el("againLabel").hidden=true;el("again").value="";el("enter").textContent="Continue"};
el("unlock").onsubmit=e=>{
 e.preventDefault();
 run(async()=>{
  const user=el("user").value.trim(),id=header(user),raw=localStorage.getItem(id);
  const pass=el("pass").value;
  if(!crypto.subtle||!user)return say("Use a secure browser and the owner username.");
  let key,owner;
  if(!raw){
   const live=await api();
   if(!live.owner||live.username!==user)return say("Sign in online with this owner username to set up drafts.");
   if(el("againLabel").hidden){
    el("againLabel").hidden=false;el("enter").textContent="Set up offline sales";return say("Choose a separate passphrase and repeat it below.");
   }
   if(pass!==el("again").value)return say("Passphrases do not match.");
   const seed=salt();owner=live.owner;key=await keyFor(pass,seed);
   const check=await seal(key,id,{owner,user});
   if(localStorage.getItem(id))return say("Setup changed in another tab. Reload.");
   localStorage.setItem(id,JSON.stringify({seed,check}));
  }else{
   try{
    const h=JSON.parse(raw);key=await keyFor(pass,h.seed);
    const who=await open(key,id,h.check);
    if(!who.owner||who.user!==user)throw Error();
    owner=who.owner;
   }catch{return say("Passphrase incorrect or local key record damaged. Keep your backup.")}
  }
  el("unlock").reset();el("againLabel").hidden=true;el("enter").textContent="Continue";
  vault={key,user,owner,prefix:bucket(owner)};touch();
  el("desk").hidden=false;el("access").hidden=true;
  const m=await migrate(localStorage,user,vault.prefix,key);
  say(m.failed?m.failed+" older records remain unencrypted. Check device storage and reconcile them before clearing anything.":m.count?m.count+" older drafts encrypted.":"Unlocked. Locks after five minutes of inactivity.");
  await render();
 });
};
const keys=v=>Object.keys(localStorage).filter(k=>k.startsWith(v.prefix)).sort();
let revision=0;
async function render(){
 const v=vault,rev=++revision;if(!v)return;
 const box=document.createDocumentFragment();
 let count=0,total=0,bad=0;
 for(const id of keys(v)){
  const raw=localStorage.getItem(id);
  let d;
  try{d=await open(v.key,id,raw);if(!valid(d)||id!==v.prefix+d.clientId)throw Error()}catch{bad++;continue}
  count++;total+=amount(d);
  const a=document.createElement("article");
  const add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;a.append(n);return n};
  add("b",d.date+" · "+d.item+" · "+d.paymentMode);
  add("p",d.qty+" kg × "+money(d.rateInr)+" = "+money(amount(d)));
  add("small",d.clientId);
  if(d.date===today())add("button","Review and post online").onclick=()=>run(async()=>{
   if(!vault||localStorage.getItem(id)!==raw)return render();
   if(!confirm("Post this real "+money(amount(d))+" sale? Confirm payment, handover and no existing bill."))return;
   try{
    const r=await api({owner:v.owner,confirmed:true,draft:d});
    if(!r.id||r.clientId!==d.clientId)throw Error();
    if(localStorage.getItem(id)===raw)localStorage.removeItem(id);
    say((r.duplicate?"Already recorded · ":"Posted · ")+r.id);
    await render();
   }catch{say("Posting unconfirmed. Check the register and owner login. Retry only this same draft.")}
  });
  else add("p","Different business date. Reconcile manually.");
  const discard=add("button","Discard after reconciliation");discard.className="light";
  discard.onclick=()=>run(async()=>{
   if(vault&&localStorage.getItem(id)===raw&&confirm("Permanently discard this local draft? Check the register and backup first.")){
    localStorage.removeItem(id);await render();
   }
  });
  box.append(a);
 }
 if(vault!==v||revision!==rev)return;
 el("rows").replaceChildren(box);
 el("heading").textContent=count+" drafts · "+money(total)+(bad?" · "+bad+" unreadable, retained":"");
}
window.addEventListener("storage",e=>{if(vault&&(!e.key||e.key===header(vault.user)))lock();else if(vault)void render()});
el("add").oninput=()=>{el("total").textContent=money(Math.round(+el("kg").value*+el("rate").value*100)/100)};
el("add").onsubmit=e=>{
 e.preventDefault();run(async()=>{
  const d={clientId:"c"+crypto.randomUUID().replaceAll("-","").slice(0,26),item:el("item").value,date:today(),qty:+el("kg").value,rateInr:+el("rate").value,paymentMode:el("payment").value};
  if(!valid(d))return say("Check weight, rate and amount.");
  await saveDraft(localStorage,vault.prefix,vault.key,d);
  el("add").reset();el("total").textContent="₹0";say("Encrypted on this device. No register posting yet.");await render();
 });
};
el("backup").onclick=()=>run(async()=>{
 const v=vault,h=JSON.parse(localStorage.getItem(header(v.user)));
 const rows=keys(v).map(id=>[id,localStorage.getItem(id)]);
 if(!rows.length)return say("No saved drafts.");
 const payload=await seal(v.key,"backup:"+v.owner,rows);
 const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,seed:h.seed,payload})],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="Mahadev-drafts-"+today()+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
 say("Check your downloads for the encrypted backup.");
});
el("restore").onclick=()=>run(async()=>{
 const f=el("file").files[0],v=vault;
 if(!f||!el("original").value)return say("Choose an encrypted backup and enter its original passphrase.");
 let rows;
 try{
  const b=JSON.parse(await f.text());
  if(b.version!==1)throw Error();
  const key=await keyFor(el("original").value,b.seed);
  rows=await open(key,"backup:"+v.owner,b.payload);
  if(!Array.isArray(rows))throw Error();
  rows=await Promise.all(rows.map(async ([id,raw])=>{
    const d=await open(key,id,raw);if(!valid(d)||id!==v.prefix+d.clientId)throw Error();return d;
  }));
 }catch{return say("Backup could not be verified. Check account, file and passphrase.")}
 finally{el("original").value=""}
 if(!confirm("Review "+rows.length+" backup records for restoration? Existing drafts will be retained."))return;
 let count=0,failed=0;
 for(const d of rows){try{if(await saveDraft(localStorage,v.prefix,v.key,d))count++}catch{failed++}}
 await render();say(count+" restored · "+failed+" conflicts or storage errors. Check the register before posting.");
});