import {NextRequest,NextResponse} from "next/server";
import {prisma} from "@/lib/db";
import {getUser} from "@/lib/registerServer";
import {featureOn} from "@/lib/featuresServer";
import {writeAudit} from "@/lib/auditServer";
import {ownerReview} from "@/lib/ownerReviewServer";
import {businessDate} from "@/lib/register";
import {validPlan} from "@/lib/ownerProfit";
import {snapshot} from "@/lib/ownerTools";

export const dynamic="force-dynamic";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(error:string,status=400)=>reply({error},status);
async function check(req:NextRequest){
 const u=await getUser(req);
 if(!u)return fail("Sign in again.",401);
 if(!u.isOwner||!await featureOn("commandCentre"))return fail("Owner only.",403);
 return u;
}
export async function GET(req:NextRequest){
 try{
  const u=await check(req);if(u instanceof NextResponse)return u;
  const days=Number(req.nextUrl.searchParams.get("days")??30);
  if(![1,7,30].includes(days))return fail("Select 1, 7 or 30 days.");
  return reply(await ownerReview(days,u.username));
 }catch{return fail("Review unavailable. Retry without changing entries.",503)}
}
export async function POST(req:NextRequest){
 try{
  const u=await check(req);if(u instanceof NextResponse)return u;
  if(!req.headers.get("content-type")?.includes("application/json"))return fail("Expected JSON",415);
  const b=await req.json().catch(()=>null);
  const today=businessDate(Date.now());
  if(!b||b.today!==today)return fail("Refresh for the current business date.",409);
  let key="",data:unknown;
  if(b.kind==="cost"&&[1,7,30].includes(b.days)&&typeof b.key==="string"&&b.key.trim()&&b.key.length<=80&&validPlan(b.value)&&b.value.material>0){
   key="cost:"+b.days+":"+b.key;data=b.value;
  }else if(b.kind==="note"&&typeof b.key==="string"&&b.key.trim()&&b.key.length<=150&&typeof b.value==="string"&&b.value.trim()&&b.value.length<=400){
   key="note:"+b.key;data={note:b.value.trim()};
  }else if(b.kind==="branch"){
   const branch=snapshot(b.value,today);
   if(!branch||branch.date!==today||branch.branch.toLowerCase()==="bidar")return fail("Use another branch and today's date.");
   key="branch:"+branch.branch.toLowerCase();data=branch;
  }else return fail("Invalid review input.");
  const id="review:"+today+":"+key;
  await prisma.$transaction(async tx=>{
   const before=await tx.appSetting.findUnique({where:{key:id}});
   const value={data:JSON.parse(JSON.stringify(data)),updatedBy:u.username||u.name};
   await tx.appSetting.upsert({where:{key:id},create:{key:id,...value},update:value});
   await writeAudit(tx,u,before?"EDIT":"CREATE","OwnerReview",id,"Saved owner "+b.kind,before?.data,data);
  },{isolationLevel:"Serializable"});
  return reply({ok:true});
 }catch{return fail("Save could not be verified. Refresh and check before retrying.",503)}
}
