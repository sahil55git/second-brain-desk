import {it,expect} from "vitest";
import {managerTime,defaults,priorities,settings,managerPrompt,managerSummary} from "../dailyManager";
import type {Review} from "../ownerReviewServer";

const day="2026-12-13",at=day+"T05:00:00Z";
const sample=()=>({
 today:day,at,view:{facts:{counterGross:100,invoiceGross:0,netSales:100,returns:0,heldLines:1,heldValue:50,outstanding:700,
 latestCount:null,stock:[{name:"Sunflower",date:day,kg:10,perDay:5,days:2,observations:7},{name:"Karadi",date:"2026-12-12",kg:0,days:0}]},
 alerts:[{id:"jwm-2",area:"Job-work",message:"PRIVATE_NAME",severity:"caution"}]},
 report:{counts:[],movements:[],overlaps:[]},kg:{products:[]},plans:[],open:[],tasks:true,work:[{id:"internal",text:"PRIVATE_NOTE"}]
} as unknown as Review);
it("assigns delayed runs to one business window in India",()=>{
 for(const [time,slot] of [["02:04",null],["02:05","Morning"],["07:34","Morning"],["07:35","Midday"],["15:35","Evening"],["18:29","Evening"]]){
  expect(managerTime(Date.parse(day+"T"+time+":00Z"))).toEqual({day,slot});
 }
 expect(managerTime(Date.parse(day+"T18:30:00Z"))).toEqual({day:"2026-12-14",slot:null});
});
it("separates missing stock from zero, uses explicit limits and flags missing evening count",()=>{
 const v=sample();
 const a=priorities(v,defaults,"Morning");
 expect(a.map(x=>x.code)).toEqual(["held","missingOutput","missing","collections","tasks"]);
 const b=priorities(v,{...defaults,cover:2,receivable:700},"Evening");
 expect(b.filter(x=>x.level==="Check today").map(x=>x.code)).toEqual(["cover","closing","collections"]);
 expect(settings({...defaults,cover:-1})).toBeNull();
 expect(settings({...defaults,receivable:"0"})).toBeNull();
 expect(settings({...defaults,ai:"yes"})).toBeNull();
});
it("sends only aggregated numbers and alert codes to optional providers",()=>{
 const v=sample();
 const text=managerPrompt(managerSummary(v),priorities(v,defaults,"Midday"));
 expect(text).not.toContain("PRIVATE");
 expect(text).not.toContain("internal");
 expect(JSON.parse(text).alerts.missingOutput).toBe(1);
});

it("distinguishes a recorded drawer count from a night approval",()=>{
 const v=sample();
 v.view.facts.latestCount=100;
 v.nightApproved=false;
 expect(priorities(v,defaults,"Evening").some(x=>x.code==="nightReview")).toBe(true);
 v.nightApproved=true;
 expect(priorities(v,defaults,"Evening").some(x=>x.code==="nightReview")).toBe(false);
});
