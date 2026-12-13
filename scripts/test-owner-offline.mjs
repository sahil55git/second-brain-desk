import {test} from "node:test";
import assert from "node:assert/strict";
import {keyFor,open,seal,salt,migrate,saveDraft} from "../public/owner-offline/crypto.mjs";
const d={date:"2026-12-13",paymentMode:"CASH",item:"groundnut",qty:1.5,rateInr:200,clientId:"cdrafttest01"};
const prefix="mahadev:v1:sales:owner:";
const old="desk:offline:owner:"+d.clientId;
class Store{
 getItem(k){return this[k]??null}
 setItem(k,v){this[k]=v}
 removeItem(k){delete this[k]}
}
const pass=crypto.randomUUID();
const seed=salt();
const key=await keyFor(pass,seed);
test("authenticated encryption binds each draft to its key and uses fresh IVs",async()=>{
 const a=await seal(key,"id",d);
 assert.notEqual(a,await seal(key,"id",d));
 assert(!a.includes(d.item));
 assert.deepEqual(await open(await keyFor(pass,seed),"id",a),d);
 await assert.rejects(open(key,"wrong",a));
 await assert.rejects(open(await keyFor("wrong",seed),"id",a));
 await assert.rejects(open(key,"id",a.slice(0,-5)+"AAAAA"));
});
test("migration preserves corrupt records, other owners and failed writes",async()=>{
 const s=new Store();s[old]=JSON.stringify(d);s[old+"x"]="bad";s["desk:offline:other:x"]="other";
 s.setItem=()=>{throw Error("quota")};
 await migrate(s,"owner",prefix,key);
 assert(s[old]);delete s.setItem;
 assert.deepEqual(await migrate(s,"owner",prefix,key),{count:1,failed:1});
 assert(!s[old]);assert.equal(s[old+"x"],"bad");assert.equal(s["desk:offline:other:x"],"other");
 assert.deepEqual(await open(key,prefix+d.clientId,s[prefix+d.clientId]),d);
});
test("backup is account bound, restore is repeatable and cannot silently overwrite a conflict",async()=>{
 const id=prefix+d.clientId,s=new Store();
 await saveDraft(s,prefix,key,d);
 const backup=await seal(key,"backup:owner",[[id,s[id]]]);
 await assert.rejects(open(key,"backup:different",backup));
 const [[k,raw]]=await open(key,"backup:owner",backup);
 const item=await open(key,k,raw);
 assert.equal(await saveDraft(s,prefix,key,item),false);
 await assert.rejects(saveDraft(s,prefix,key,{...item,qty:7}));
 assert.equal((await open(key,id,s[id])).qty,1.5);
});