import { expect,it,vi,beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET,POST } from "../../app/api/owner-brief/route";

const mock=vi.hoisted(()=>({user:vi.fn(),flag:vi.fn(),load:vi.fn(),save:vi.fn(),ai:vi.fn()}));
vi.mock("@/lib/registerServer",()=>({getUser:mock.user}));
vi.mock("@/lib/featuresServer",()=>({featureOn:mock.flag}));
vi.mock("@/lib/aiServer",()=>({loadYear:mock.load}));
vi.mock("@/lib/aiProvider",()=>({runAi:mock.ai}));
vi.mock("@/lib/mandiServer",()=>({loadMandi:async()=>({rows:[]})}));
vi.mock("@/lib/db",()=>({prisma:{appSetting:{upsert:mock.save,findMany:async()=>[]},jobWorkDayOutput:{findMany:async()=>[]}}}));
const req=(body?:object)=>new NextRequest("https://example.org/api/owner-brief",body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});
beforeEach(()=>{
  vi.resetAllMocks();
  mock.flag.mockResolvedValue(true);
  mock.user.mockResolvedValue({isOwner:true});
});
it("requires a signed-in owner before accessing records, AI or settings",async()=>{
  mock.user.mockResolvedValue(null);
  expect((await GET(req())).status).toBe(401);
  mock.user.mockResolvedValue({isOwner:false});
  expect((await GET(req())).status).toBe(403);
  expect((await POST(req({action:"quote"}))).status).toBe(403);
  expect((await POST(req({action:"ask",question:"Sales?"}))).status).toBe(403);
  expect(mock.load).not.toHaveBeenCalled();
  expect(mock.ai).not.toHaveBeenCalled();
  expect(mock.save).not.toHaveBeenCalled();
});
it("respects feature gates and leaves invalid imports untouched",async()=>{
  expect((await POST(req({action:"import",snapshot:{quotes:[]}}))).status).toBe(400);
  mock.flag.mockImplementation(async (k:string)=>k==="commandCentre");
  expect((await POST(req({action:"quote"}))).status).toBe(403);
  expect((await POST(req({action:"ask",question:"Sales?"}))).status).toBe(403);
  expect(mock.save).not.toHaveBeenCalled();
  expect(mock.ai).not.toHaveBeenCalled();
});
it("keeps customer names out of provider requests and never calls AI on GET",async()=>{
  mock.load.mockResolvedValue({today:"2026-12-13",d:{sales:[],purchases:[],register:[{id:"a",date:"2026-12-13",kind:"SALE",paymentMode:"CREDIT",partyName:"PRIVATE_CUSTOMER",amountInr:120}],expenses:[],items:[],closings:[],mfg:[],jobWork:[]}});
  const res=await GET(req());
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toContain("no-store");
  expect((await res.json()).collections[0].name).toBe("PRIVATE_CUSTOMER");
  expect(mock.ai).not.toHaveBeenCalled();
  mock.ai.mockResolvedValue({ok:true,text:"Answer"});
  expect((await POST(req({action:"ask",question:"What is due?"}))).status).toBe(200);
  expect(JSON.stringify(mock.ai.mock.calls)).not.toContain("PRIVATE_CUSTOMER");
});
