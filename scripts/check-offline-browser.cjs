const {chromium}=require("playwright-core"), http=require("node:http"),fs=require("fs"), assert=require("node:assert/strict");
let sends=0;
const server=http.createServer((req,res)=>{
 if(req.url==='/api/owner-offline'){
 res.setHeader("content-type","application/json");
 if(req.method==='POST'){sends++;let s='';req.on("data",c=>s+=c);req.on("end",()=>res.end(JSON.stringify({clientId:JSON.parse(s).draft.clientId,id:"sale1"})));return}
 return res.end(JSON.stringify({username:'localtest',owner:'owner1'}));
 }
 if(!/^\/owner-offline\/(index.html|sw.js|crypto.mjs|desk.mjs)$/.test(req.url)){res.statusCode=404;return res.end()}
 res.setHeader("content-type",req.url.endsWith('js')?'application/javascript':'text/html');res.end(fs.readFileSync('public'+req.url));
});
server.listen(0,"127.0.0.1",async()=>{
 const browser=await chromium.launch({channel:"chrome"});
 try{
 const ctx=await browser.newContext({viewport:{width:360,height:720},isMobile:true,hasTouch:true});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on("pageerror",err=>console.log(String(err)));p.on("dialog",d=>d.accept());
 const testPass=crypto.randomUUID();
 await p.goto("http://127.0.0.1:"+server.address().port+"/owner-offline/index.html");
 const login=async()=>{await p.fill("#user","localtest");await p.fill("#pass",testPass);await p.click("#enter")};
 await p.getByText(/Offline ready/).waitFor();await login();await p.fill("#again",testPass);await p.click("#enter");await p.waitForSelector("#desk");console.log("setup ready");
 await ctx.setOffline(true);await p.reload();await login();await p.fill("#kg","2");await p.fill("#rate","125");await p.click("#add button");await p.getByText(/1 drafts/).waitFor();assert.equal(sends,0);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.reload();await login();await p.getByText(/1 drafts/).waitFor();console.log("offline reload and encrypted restore passed");
 const [download]=await Promise.all([p.waitForEvent("download"),p.click("#backup")]);const path=await download.path();assert(!fs.readFileSync(path,"utf8").includes("sunflower"));
 await p.getByText("Discard after reconciliation").click();await p.getByText(/0 drafts/).waitFor();
 await p.setInputFiles("#file",path);await p.fill("#original",testPass);await p.click("#restore");await p.getByText(/1 drafts/).waitFor();console.log("backup restore passed");
 await ctx.setOffline(false);assert.equal(sends,0);await p.getByText("Review and post online").click();await p.getByText(/0 drafts/).waitFor();assert.equal(sends,1);console.log("manual posting to local stub passed");
 }catch(e){console.error(e.message);process.exitCode=1}finally{await browser.close();server.close()}
});
