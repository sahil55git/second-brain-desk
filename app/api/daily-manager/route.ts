import {NextRequest,NextResponse} from "next/server";
import {getUser} from "@/lib/registerServer";
import {featureOn} from "@/lib/featuresServer";
import {writeAudit} from "@/lib/auditServer";
import {prisma} from "@/lib/db";
import {currentManager,explain,configKey,markKey,readManager} from "@/lib/dailyManagerServer";
import {managerTime,settings} from "@/lib/dailyManager";

export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(error:string,status=400)=>reply({error},status);
async function check(req:NextRequest){
 const u=await getUser(req);
 if(!u)return fail("Sign in again.",401);
 if(!u.isOwner||!u.username||!await featureOn("commandCentre"))return fail("Owner access required.",403);
 const live=await prisma.user.findUnique({where:{username:u.username},select:{id:true,active:true,role:true}});
 if(!live?.active||live.role!=="OWNER")return fail("Owner access required.",403);
 return {...u,id:live.id};
}
export async function GET(req:NextRequest){
 try{
  const user=await check(req);
  if(user instanceof NextResponse)return user;
  return reply(await readManager(user.id));
 }catch{return fail("Unable to refresh the daily manager.",503)}
}
export async function POST(req:NextRequest){
 try{
  const user=await check(req);
  if(user instanceof NextResponse)return user;
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Use JSON.",415);
  const b=await req.json().catch(()=>null);
  const now=Date.now(),{day}=managerTime(now);
  if(!b||b.day!==day)return fail("Refresh for the current business date.",409);
  if(b.action==="check"&&typeof b.id==="string"&&/^[a-f0-9]{64}$/.test(b.id)&&typeof b.checked==="boolean"){
   const key=markKey(day,user.id)+b.id;
   if(b.checked)await prisma.appSetting.upsert({where:{key},create:{key,data:true,updatedBy:user.username},update:{data:true,updatedBy:user.username}});
   else await prisma.appSetting.deleteMany({where:{key}});
   return reply({ok:true});
  }
  if(b.action==="explain"){
   if(!await featureOn("askBusiness"))return fail("AI disabled.",403);
   const brief=await currentManager(now);
   const advice=await explain(brief);
   return advice?reply({advice,at:brief.summary.at}):fail("AI unavailable. Use the recorded priorities.",503);
  }
  const next=settings(b.config);
  if(b.action!=="settings"||!next)return fail("Invalid settings.");
  if(next.ai&&!await featureOn("askBusiness"))return fail("AI disabled.",403);
  await prisma.$transaction(async tx=>{
   const before=await tx.appSetting.findUnique({where:{key:configKey}});
   const value={data:{...next},updatedBy:user.username};
   await tx.appSetting.upsert({where:{key:configKey},create:{key:configKey,...value},update:value});
   await writeAudit(tx,user,before?"EDIT":"CREATE","OwnerReview",configKey,"Daily manager settings",before?.data,next);
  });
  return reply({ok:true});
 }catch{return fail("Unable to finish. Refresh to check the saved state.",503)}
}
