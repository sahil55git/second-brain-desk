import {it,expect} from "vitest";
import {settlement,frameDelta,draftSale,brokerLines,snapshot,consolidate,clipWindow} from "../ownerTools";
it("compares local RGB samples without alpha or a theft classification",()=>{
 const a=new Uint8ClampedArray([0,0,0,255]);
 expect(frameDelta(a,a)).toBe(0);
 expect(frameDelta(a,new Uint8ClampedArray([255,255,255,0]))).toBe(100);
 expect(frameDelta(a,new Uint8ClampedArray([]))).toBeNull();
});
it("adds gross UPI amounts in paise and rejects duplicate references",()=>{
 expect(settlement("r1,100.20\nr2\t24.80")).toEqual({count:2,amount:125});
 expect(settlement("r1,125\nR1,125")).toBeNull();
 expect(settlement("r1,-10")).toBeNull();
});
const date="2026-12-13";
it("leaves ambiguous supplier lines for review",()=>{
 const a=brokerLines("Sunflower ₹142.50/kg\nMustard ₹1400/10kg\nGroundnut 200");
 expect(a.map(r=>r.rate)).toEqual([142.5,null,null]);
});
it("matches clip minutes in India time, including the last second",()=>{
 expect(clipWindow([{at:"2026-12-12T18:30:59.999Z"}],date,"00:00","00:00")).toHaveLength(1);
 expect(clipWindow([],date,"11:00","10:00")).toBeNull();
});
it("prevents duplicate branches and mixed days",()=>{
 const a={branch:"Bidar",date,cashIn:110,cashOut:20,upiIn:30,upiOut:10};
 expect(snapshot({...a,date:"2026-02-30"},date)).toBeNull();
 expect(consolidate([a,{...a,branch:" BIDAR "}],date)).toBeNull();
 expect(consolidate([a,{...a,branch:"Latur"}],date)).toBe(220);
 expect(consolidate([a],"2026-12-12")).toBeNull();
});
it("reconstructs only approved fields for stable register retries",()=>{
 const d={clientId:"cabcdefg",date,qty:1.5,rateInr:151,item:"karadi",paymentMode:"CASH",amountInr:1,kind:"PAYMENT"};
 expect(draftSale(d,date)).toMatchObject({amountInr:226.5,kind:"SALE",clientId:d.clientId});
 expect(draftSale({...d,qty:-1},date)).toBeNull();
 expect(draftSale({...d,date:"2026-12-14"},date)).toBeNull();
});
