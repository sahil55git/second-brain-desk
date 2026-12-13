import {it,expect} from "vitest";
import {kgRows,estimate,validPlan} from "../ownerProfit";
import type {RegisterRow} from "../bizReports";
const day="2026-12-13";
const row={date:day,item:"sunflower",qty:2,unit:"kg",amountInr:300,kind:"SALE",paymentMode:"CASH"} as RegisterRow;
const plan={material:100,freight:5,labour:2,packing:2,power:1,shrink:0,credit:0,discount:10,fixed:20,capital:200};
it("nets returns and separates unsupported and pending rows",()=>{
 const r=kgRows([row,{...row,qty:1,amountInr:150,kind:"SALE_RETURN"},{...row,unit:"litre"},{...row,details:{track:{payPending:true}}},{...row,details:{split:{id:"a",i:1,n:2}}}],day,day);
 expect(r.products[0]).toMatchObject({net:150,kg:1,returns:150});
 expect(r.skipped).toMatchObject({split:1,unitOrItem:1,unposted:1});
});
it("counts overhead once and rejects incomplete assumptions",()=>{
 expect(estimate({kg:2,net:300},plan)).toMatchObject({profit:50,costKg:120,marginKg:25,returnPct:25,breakEvenKg:0.572});
 expect(estimate({kg:0,net:0},plan)).toBeNull();
 expect(validPlan({...plan,power:null})).toBe(false);
 expect(estimate({kg:2,net:200},plan)?.breakEvenKg).toBeNull();
});
