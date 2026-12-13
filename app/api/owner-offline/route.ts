import {NextRequest, NextResponse} from "next/server";
import {getUser} from "@/lib/registerServer";
import {prisma} from "@/lib/db";
import {featureOn} from "@/lib/featuresServer";
import {businessDate} from "@/lib/register";
import {draftSale} from "@/lib/ownerTools";
import {POST as postRegister} from "@/app/api/register/route";

export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const fail=(error:string,status:number)=>reply({error},status);
async function identity(req:NextRequest){
 const u=await getUser(req);
 if(!u)return fail("Sign in again.",401);
 if(!u.isOwner||!u.username||!await featureOn("commandCentre"))return fail("Owner access required.",403);
 const live=await prisma.user.findUnique({where:{username:u.username},select:{active:true,role:true,id:true}});
 if(!live?.active||live.role!=="OWNER")return fail("Owner access unavailable.",403);
 return {owner:live.id,username:u.username,today:businessDate(Date.now())};
}
export async function GET(req:NextRequest){
 try{
  const who=await identity(req);
  return who instanceof NextResponse?who:reply(who);
 }catch{return fail("Unable to confirm owner.",503)}
}
export async function POST(req:NextRequest){
 try{
  const who=await identity(req);
  if(who instanceof NextResponse)return who;
  if(!req.headers.get("content-type")?.startsWith("application/json"))return fail("Use JSON.",415);
  const b=await req.json().catch(()=>null);
  if(!b||b.owner!==who.owner||b.confirmed!==true)return fail("Confirm the sale as the original owner.",403);
  const sale=draftSale(b.draft,who.today);
  if(!sale||sale.date!==who.today||sale.amountInr>10000000)return fail("Review the date, amount and quantity. Reconcile older bills manually.",409);
  // Send only the reconstructed fields through the same gates, lock and client claim as counter billing.
  const headers=new Headers(req.headers);
  headers.delete("content-length");
  const r=await postRegister(new NextRequest(new URL("/api/register",req.url),{method:"POST",headers,body:JSON.stringify(sale)}));
  if(!r.ok)return fail("Register did not confirm this sale. Check the register before retrying.",r.status);
  const result=await r.json();
  const row=result.data;
  if(!row?.id||row.details?.clientId!==sale.clientId||row.kind!==sale.kind||row.date!==sale.date||
    row.item!==sale.item||row.unit!==sale.unit||row.qty!==sale.qty||row.rateInr!==sale.rateInr||
    row.amountInr!==sale.amountInr||row.paymentMode!==sale.paymentMode)
    return fail("The register entry differs from this draft. Retain it for reconciliation.",409);
  return reply({id:row.id,clientId:sale.clientId,duplicate:!!result.duplicate});
 }catch{return fail("Posting status unknown. Retain this draft and check the register.",503)}
}
