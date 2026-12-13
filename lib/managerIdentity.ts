import {createRemoteJWKSet,jwtVerify,type JWTPayload} from "jose";

const issuer="https://token.actions.githubusercontent.com";
const audience="https://mahadev-second-brain.vercel.app/api/bot/cron/manager";
const keys=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks"));
const repo="sahil55git/second-brain-desk";
export function allowedManagerJob(p:JWTPayload){
 return p.repository_id==="1374100881"&&p.repository_owner_id==="223784771"&&p.repository===repo&&
  p.ref==="refs/heads/main"&&p.workflow_ref===repo+"/.github/workflows/bot-digest.yml@refs/heads/main"&&
  (p.event_name==="schedule"||p.event_name==="workflow_dispatch")&&typeof p.exp==="number";
}
export async function authorizedManagerJob(auth:string|null){
 if(!auth?.startsWith("Bearer ")||auth.length>16384||process.env.VERCEL_ENV!=="production")return false;
 try{
  const {payload}=await jwtVerify(auth.slice(7),keys,{issuer,audience,algorithms:["RS256"],maxTokenAge:"5m"});
  return allowedManagerJob(payload);
 }catch{return false}
}
