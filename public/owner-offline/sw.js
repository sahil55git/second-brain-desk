const version="mahadev-owner-offline-v1";
const files=["index.html","desk.mjs","crypto.mjs"].map(x=>new URL(x,self.registration.scope).href);
self.addEventListener("install",e=>e.waitUntil((async()=>{
 const resources=await Promise.all(files.map(async url=>{
  const r=await fetch(url,{cache:"no-store",redirect:"error"});
  if(!r.ok||!r.headers.get("content-type")?.includes(url.endsWith("html")?"text/html":"javascript"))throw Error("Offline assets unavailable");
  return r;
 }));
 const cache=await caches.open(version);
 await Promise.all(resources.map((r,i)=>cache.put(files[i],r)));
 await self.skipWaiting();
})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith("mahadev-owner-offline-")&&k!==version)await caches.delete(k);
 await self.clients.claim();
})()));
self.addEventListener("fetch",e=>{
 if(e.request.method!=="GET"||!files.includes(e.request.url))return;
 e.respondWith(caches.open(version).then(async c=>(await c.match(e.request.url))||fetch(e.request)));
});