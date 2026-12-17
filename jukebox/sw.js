// Network first so new catalog data and app updates show on refresh; cache is the offline fallback.
const C="jukebox-v2";
self.addEventListener("install",e=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin)return;
  e.respondWith(fetch(e.request,{cache:"no-store"}).then(r=>{const c=r.clone();caches.open(C).then(x=>x.put(e.request.url.split("?")[0],c));return r})
    .catch(()=>caches.match(e.request.url.split("?")[0])));
});
