import {NextRequest,NextResponse} from "next/server";
import {capture} from "@/lib/dailyManagerServer";

export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:NextRequest){
 const secret=process.env.CRON_SECRET;
 if(!secret||req.headers.get("authorization")!=="Bearer "+secret)return NextResponse.json({error:"Scheduler access required."},{status:401});
 try{return NextResponse.json({status:await capture()})}
 catch{return NextResponse.json({error:"Scheduled review unavailable."},{status:503})}
}
