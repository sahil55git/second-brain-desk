import { describe,it,expect } from "vitest";
import { ownerBrief, marketSnapshot, delivered } from "../ownerBrief";
import type { BizData } from "../bizReports";
const today="2026-12-13";
const base:BizData={sales:[],purchases:[],register:[],expenses:[],items:[],closings:[],mfg:[],jobWork:[]};
const sale={date:today,kind:"SALE",amountInr:250,paymentMode:"CASH",partyName:"Private",createdAt:today+"T06:00:00Z",item:"sf",qty:10,unit:"L",itemLabel:null,rateInr:null,notes:null} as const;
describe("owner snapshot",()=>{
  it("keeps missing counts distinct from zero and excludes pending lines",()=>{
    const v=ownerBrief({...base,register:[{...sale,id:"a"},{...sale,id:"b",details:{track:{payPending:true}}},{...sale,id:"r",kind:"SALE_RETURN",amountInr:40}]},today,[]);
    expect(v.facts).toMatchObject({netSales:210,heldLines:1,heldValue:250,latestCount:null});
    expect(JSON.stringify(v.facts)).not.toContain("Private");
    expect(v.facts.stock.every(s=>s.days===null)).toBe(true);
  });
  it("compares completed weeks and uses latest reported kg for each date",()=>{
    const closing=(date:string,hour:string,today:number,reportSale:number)=>({date,createdAt:date+"T"+hour+":00:00Z",stock:{sf:{today,reportSale}},source:"register-stock"});
    const closings=[closing(today,"12",20,100),closing("2026-12-12","12",25,5),closing("2026-12-12","08",27,3)] as unknown as BizData["closings"];
    const v=ownerBrief({...base,closings,register:[{...sale,id:"a",date:"2026-12-06"},{...sale,id:"b",date:"2026-12-05",amountInr:500}]},today,[]);
    expect(v.facts).toMatchObject({lastSeven:250,previousSeven:500,netSales:0});
    expect(v.facts.stock.find(s=>s.name==="Sunflower")).toMatchObject({days:4,observations:1});
    expect(ownerBrief({...base,closings:closings.slice(1)},today,[]).facts.stock.every(s=>s.days===null)).toBe(true);
  });
  it("rejects future, invalid, nonpositive or unsourced market inputs",()=>{
    const q={date:today,name:"Oil",value:110,unit:"INR/kg",source:"https://example.org"};
    const s={sourceDate:today,sourceUrl:q.source,status:"confirmed",summary:"Review"};
    const m=marketSnapshot({quotes:[q,{...q,source:"javascript:x"},{...q,date:"2026-02-30"},{...q,value:-1},{...q,date:"2026-12-14"}],intelligence:{signals:[s,{...s,status:"unverified"}]}},today);
    expect(m.quotes).toHaveLength(1);
    expect(m.signals).toHaveLength(1);
    expect(delivered("Sunflower",0,today,today)).toBeNull();
    expect(delivered("Sunflower",120,today,today)?.rate).toBe(120);
  });
});
