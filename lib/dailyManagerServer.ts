import {createHash} from "node:crypto";
import {prisma} from "./db";
import {featureOn} from "./featuresServer";
import {ownerReview} from "./ownerReviewServer";
import {runAi} from "./aiProvider";
import {managerTime,managerSummary,managerPrompt,priorities,settings,defaults,type Slot,type Priority} from "./dailyManager";
import {shiftDay} from "./ownerProfit";

export const configKey="dailyManager:settings";
export const historyKey="dailyManager:archive:";
export const markKey=(day:string,owner:string)=>"dailyManager:checked:"+day+":"+owner+":";
export const fingerprint=(day:string,x:Priority)=>createHash("sha256").update(JSON.stringify([day,x])).digest("hex");
export async function preferences(){
 const row=await prisma.appSetting.findUnique({where:{key:configKey}});
 return settings(row?.data)??defaults;
}
export async function currentManager(now:number){
 const {day,slot}=managerTime(now);
 const [config,v]=await Promise.all([preferences(),ownerReview(1,"",now)]);
 const items=priorities(v,config,slot);
 const summary=managerSummary(v);
 return {day,slot,config,summary,items,aiAvailable:v.ask};
}
type Brief=Awaited<ReturnType<typeof currentManager>>;
export async function explain(b:Brief){
 if(!b.aiAvailable)return null;
 const prompt=managerPrompt(b.summary,b.items);
 const result=await runAi("You are an oil mill owner’s assistant. Give at most three short actions in plain English using only these aggregate INR figures and alert counts. Mention missing data when relevant. Never infer theft, urgent orders, profit, unpaid customers or cause. Cash flows are not profit. Counter and invoice books may overlap, held lines are unconfirmed. Use no new amounts, percentages, forecasts or thresholds.",prompt);
 return result.ok&&result.text?{provider:result.provider,text:result.text.slice(0,1400)}:null;
}
type Advice=Awaited<ReturnType<typeof explain>>;
export interface Digest {
 slot:Slot;
 summary:Brief["summary"];
 alerts:{level:Priority["level"];title:string}[];
 advice:Advice;
 requested:boolean;
}
export async function capture(now=Date.now()){
 const {day,slot}=managerTime(now);
 if(!slot||!await featureOn("commandCentre"))return "inactive";
 const key=historyKey+day+":"+slot;
 if(await prisma.appSetting.findUnique({where:{key},select:{key:true}}))return "exists";
 if(!(await preferences()).scheduled)return "paused";
 const brief=await currentManager(now);
 if(!brief.config.scheduled)return "paused";
 const requested=brief.config.ai&&brief.aiAvailable;
 const digest:Digest={slot,summary:brief.summary,alerts:brief.items.map(({level,title})=>({level,title})),advice:null,requested};
 // Commit the source figures first. Only the winning worker may request commentary.
 const added=await prisma.appSetting.createMany({data:[{key,data:JSON.parse(JSON.stringify(digest))}],skipDuplicates:true});
 if(!added.count)return "exists";
 if(requested){
  try{
   const advice=await explain(brief);
   if(advice)await prisma.appSetting.update({where:{key},data:{data:JSON.parse(JSON.stringify({...digest,advice}))}});
  }catch{ /* Recorded checklist remains available even if the provider fails. */ }
 }
 return "saved";
}
export async function readManager(owner:string){
 const brief=await currentManager(Date.now());
 const prefix=markKey(brief.day,owner);
 const [marks,history]=await Promise.all([
  prisma.appSetting.findMany({where:{key:{startsWith:prefix}},select:{key:true,updatedAt:true}}),
  prisma.appSetting.findMany({where:{key:{startsWith:historyKey,gte:historyKey+shiftDay(brief.day,-6)}},orderBy:{updatedAt:"desc"},take:21})
 ]);
 const checked=new Map(marks.map(m=>[m.key.slice(prefix.length),m.updatedAt.toISOString()]));
 const actions=brief.items.map(x=>{
  const id=fingerprint(brief.day,x);
  return {id,level:x.level,title:x.title,area:x.area,detail:x.detail,checked:checked.get(id)??null};
 });
 return {day:brief.day,summary:brief.summary,config:brief.config,aiAvailable:brief.aiAvailable,
  schedulerConfigured:process.env.VERCEL_ENV==="production",actions,history:history.map(x=>x.data as unknown as Digest).sort((a,b)=>b.summary.at.localeCompare(a.summary.at))};
}
export type ManagerData=Awaited<ReturnType<typeof readManager>>;
