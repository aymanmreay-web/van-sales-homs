const V="vs-v8",SHELL=[
  "./","./index.html","./manager.html","./manifest.json","./icons/icon.svg",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/MarkerCluster.Default.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.heat/0.2.0/leaflet-heat.js",
  "https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.4/chart.umd.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"
];
const TILES="vs-tiles",MAX=600;
self.addEventListener("install",e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!==TILES).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
async function trim(c){const k=await c.keys();if(k.length>MAX)await Promise.all(k.slice(0,k.length-MAX).map(x=>c.delete(x)))}
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||/supabase\.co|overpass|nominatim/.test(u.host))return;
  if(/tile|basemaps|arcgisonline/.test(u.host)){
    e.respondWith(caches.open(TILES).then(async c=>{
      const m=await c.match(e.request);
      const f=fetch(e.request).then(r=>{if(r.ok){c.put(e.request,r.clone());trim(c)}return r}).catch(()=>m);
      return m||f;
    }));
    return;
  }
  e.respondWith(caches.match(e.request).then(m=>m||fetch(e.request).then(r=>{
    if(r.ok&&(u.origin===location.origin||/cdnjs|jsdelivr/.test(u.host))){
      const cp=r.clone();caches.open(V).then(c=>c.put(e.request,cp));
    }
    return r;
  }).catch(()=>caches.match("./index.html"))));
});
