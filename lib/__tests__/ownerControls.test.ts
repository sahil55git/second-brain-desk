import {it,expect} from "vitest";
import {controls,replenish,crush} from "../ownerControls";
import type {BizData} from "../bizReports";
it("separates minimum stock need from budget and pre-delivery exposure",()=>{
 expect(replenish(12,10,2,3,5,100,1000)).toMatchObject({need:33,affordable:10,cost:3300,gap:2300,beforeDelivery:8});
 expect(replenish(12,0,2,3,5,100,1000)).toBeNull();
});
it("credits cake once and compares same output with buying",()=>{
 const lot={seed:100,oil:30,cake:68};
 expect(crush(lot,50,300,10,180,160)).toEqual({credit:680,unit:154,profit:780,advantage:180});
 expect(crush({...lot,cake:null},50,300,10,180,160)).toBeNull();
});
it("excludes held bills and only matches named same-day amounts",()=>{
 const date="2026-12-13",at=date+"T06:00:00Z";
 const line={id:"sale",date,createdAt:at,kind:"SALE",amountInr:500,paymentMode:"CASH",partyName:"Shop",createdByName:"A"};
 const d={register:[line,{...line,id:"held",details:{track:{payPending:true}}}],closings:[],sales:[{id:"i",date,party:{name:"SHOP"},totalInr:500,paymentMode:"CASH"}]} as unknown as BizData;
 const v=controls(d,date,date,[{id:"m",source:"sf",beforeKg:10,afterKg:8,startedAt:at,finishedAt:at}],[]);
 expect(v.overlaps[0].matches).toEqual(["sale"]);
 expect(v.staff[0].lines).toBe(1);
 expect(v.movements[0].candidates).toHaveLength(1);
 expect(v.customers[0].gross).toBe(500);
});