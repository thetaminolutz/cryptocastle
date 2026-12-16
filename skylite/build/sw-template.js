/* Skylite service worker. Serves files from the verified offline cache.
 * The page downloads files into "skylite-files-<version>" and, after verifying every
 * file, records the version in the "skylite-meta" cache under "active". The SW never
 * deletes caches on its own: the page promotes a verified update on the next launch,
 * so an update can never happen in the middle of a flight. Saves live in IndexedDB,
 * which no update touches. */
const SW_VERSION = '__SKYLITE_VERSION__';
const META = 'skylite-meta';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function activeCacheName() {
  const meta = await caches.open(META);
  const r = await meta.match('active');
  return r ? 'skylite-files-' + (await r.text()) : null;
}

function relPath(url) {
  const scope = new URL(self.registration.scope);
  let p = url.pathname.startsWith(scope.pathname) ? url.pathname.slice(scope.pathname.length) : url.pathname;
  if (p === '' || p.endsWith('/')) p += 'index.html';
  return p;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The manifest and SW are always fetched live so updates can be found.
  if (url.pathname.endsWith('offline-manifest.json') || url.pathname.endsWith('/sw.js')) return;
  // The page's own downloader fetches straight from the network.
  if (url.searchParams.has('sl-dl')) return;
  event.respondWith((async () => {
    const name = await activeCacheName();
    const key = req.mode === 'navigate' ? 'index.html' : relPath(url);
    if (name) {
      const cache = await caches.open(name);
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    try {
      return await fetch(req);
    } catch (err) {
      // Offline and not in the active cache: try any Skylite cache as a last resort.
      const keys = await caches.keys();
      for (const k of keys) {
        if (!k.startsWith('skylite-files-')) continue;
        const hit = await (await caches.open(k)).match(key);
        if (hit) return hit;
      }
      throw err;
    }
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'version') e.source && e.source.postMessage({ swVersion: SW_VERSION });
});
