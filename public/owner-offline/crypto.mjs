const enc=new TextEncoder();
const encode=b=>btoa(Array.from(new Uint8Array(b),n=>String.fromCharCode(n)).join(""));
const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export function salt(){return encode(crypto.getRandomValues(new Uint8Array(16)))}
export async function keyFor(password,seed){
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",salt:decode(seed),iterations:600000,hash:"SHA-256"},key,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function seal(key,id,value){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(id)},key,enc.encode(JSON.stringify(value)));
 return encode(iv)+"."+encode(encrypted);
}
export async function open(key,id,box){
 const parts=box.split(".");
 if(parts.length!==2)throw Error("Invalid record");
 const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(parts[0]),additionalData:enc.encode(id)},key,decode(parts[1]));
 return JSON.parse(new TextDecoder().decode(bytes));
}
export function amount(d){return Math.round(d.qty*d.rateInr*100)/100}
export function valid(d){
 return !!d && typeof d.clientId==="string" && /^c[a-z0-9]{6,30}$/.test(d.clientId) &&
 typeof d.date==="string" && /^\d{4}-\d\d-\d\d$/.test(d.date)&&Number.isFinite(Date.parse(d.date))&&
 ["sunflower","groundnut","karadi","ekatva"].includes(d.item)&&["CASH","UPI"].includes(d.paymentMode)&&
 Number.isFinite(d.qty)&&d.qty>0&&Number.isFinite(d.rateInr)&&d.rateInr>0&&amount(d)>0&&amount(d)<=10000000;
}
export async function saveDraft(storage,prefix,key,d){
 if(!valid(d))throw Error("Invalid sale");
 const id=prefix+d.clientId;
 const encrypted=await seal(key,id,d);
 const old=storage.getItem(id);
 if(old!==null){
  const prior=await open(key,id,old);
  if(!valid(prior)||["date","item","qty","rateInr","paymentMode","clientId"].some(k=>d[k]!==prior[k]))throw Error("Conflicting draft");
  return false;
 }
 storage.setItem(id,encrypted);
 if(storage.getItem(id)!==encrypted)throw Error("Storage failed");
 return true;
}
export async function migrate(storage,username,prefix,key){
 const old="desk:offline:"+username+":";
 let count=0,failed=0;
 for(const id of Object.keys(storage).filter(k=>k.startsWith(old))){
  const raw=storage.getItem(id);
  try{
   const d=JSON.parse(raw);
   if(!valid(d)||id!==old+d.clientId)throw Error();
   await saveDraft(storage,prefix,key,d);
   if(storage.getItem(id)===raw)storage.removeItem(id);
   count++;
  }catch{failed++}
 }
 return {count,failed};
}