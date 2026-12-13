import {NextRequest,NextResponse} from "next/server";
import {authorizedManagerJob} from "@/lib/managerIdentity";
import {capture} from "@/lib/dailyManagerServer";

export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:NextRequest){
 if(!await authorizedManagerJob(req.headers.get("authorization")))return NextResponse.json({error:"Scheduler access required."},{status:401});
 try{return NextResponse.json({status:await capture()})}
 catch{return NextResponse.json({error:"Scheduled review unavailable."},{status:503})}
}
