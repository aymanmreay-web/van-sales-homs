const V = 'vs-react-v1';
const TILES = 'vs-tiles';
const MAX_TILES = 600;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(V).then((c) => c.addAll(['./', './index.html', './manifest.json', './icons/icon.svg'])).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

async function trimTiles(c) {
  const keys = await c.keys();
  if (keys.length > MAX_TILES) {
    await Promise.all(keys.slice(0, keys.length - MAX_TILES).map((k) => c.delete(k)));
  }
}

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || /supabase\.co|overpass|nominatim/.test(u.host)) return;
  if (/tile|basemaps|arcgisonline/.test(u.host)) {
    e.respondWith(
      caches.open(TILES).then(async (c) => {
        const m = await c.match(e.request);
        const f = fetch(e.request)
          .then((r) => {
            if (r.ok) {
              c.put(e.request, r.clone());
              trimTiles(c);
            }
            return r;
          })
          .catch(() => m);
        return m || f;
      })
    );
    return;
  }
  if (u.origin === location.origin) {
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          if (r.ok) {
            const cp = r.clone();
            caches.open(V).then((c) => c.put(e.request, cp));
          }
          return r;
        })
        .catch(() => caches.match(e.request).then((m) => m || caches.match('./index.html')))
    );
  }
});
