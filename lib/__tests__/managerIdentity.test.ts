import {it,expect} from "vitest";
import {allowedManagerJob,authorizedManagerJob} from "../managerIdentity";
it("accepts only scheduled or dispatched runs from the pinned main workflow after signature verification",async()=>{
 const p={repository_id:"1374100881",repository_owner_id:"223784771",repository:"sahil55git/second-brain-desk",
  ref:"refs/heads/main",workflow_ref:"sahil55git/second-brain-desk/.github/workflows/bot-digest.yml@refs/heads/main",event_name:"schedule",exp:2000000000};
 expect(allowedManagerJob(p)).toBe(true);
 expect(allowedManagerJob({...p,event_name:"workflow_dispatch"})).toBe(true);
 for(const k of Object.keys(p))expect(allowedManagerJob({...p,[k]:"untrusted"})).toBe(false);
 expect(await authorizedManagerJob(null)).toBe(false);
});