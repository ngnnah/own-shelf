// Offline shell for own-shelf. Book data is offline through Firestore's own cache, not this.
//   the shell (SHELL below): ONE versioned unit. The files are fetched together, fresh, into the cache named by VERSION
//     when this worker installs, and the worker only takes over once all of them are stored; a page always gets its
//     files from that one cache (cache first), never a mix of fresh and cached files (a new store.js under an old app.js
//     stores adds but never removals). A deploy that changes any shell file MUST change VERSION, which changes this
//     file, which makes the browser install the new worker; the new shell is used from the next load.
//   other same-origin files (icons, textures, art, fonts):  network first (4 s), cache fallback
//   CDN scripts, fonts: stale-while-revalidate
//   everything else (Firestore, Google sign-in and its helper pages under __/, the link Worker): not touched
const VERSION = 'v63-shelf-downloads';
const CACHE = 'own-shelf-' + VERSION;
const SHELL = ['./', 'index.html', 'styles.css', 'parse.js', 'store.js', 'downloads.js', 'vocab.js', 'config.js', 'app.js', 'anime.js', 'anime-core.js', 'anime-lookup.js', 'anime-phrases.js', 'update.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/mark.svg', 'icons/mark-small.svg'];
const shellUrls = new Set(SHELL.map(p => new URL(p, self.registration.scope).href));
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener('install', e => {
  // every file straight from the network (not the browser's HTTP cache, which could hold an older copy of one of them);
  // if any fails, the install fails and the old worker and its cache stay
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(p => fetch(new Request(p, { cache: 'reload' })).then(res => { if (!res.ok) throw new Error(p + ' ' + res.status); return c.put(new URL(p, self.registration.scope).href, res); }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// the page asks which version served it (Settings shows it): answered on the port it sends
self.addEventListener('message', e => { if (e.data === 'version' && e.ports && e.ports[0]) e.ports[0].postMessage(VERSION); });
self.addEventListener('fetch', e => {
  const r = e.request;
  const u = new URL(r.url);
  if (r.method !== 'GET' || u.pathname.includes('/__/')) return;
  const key = u.origin + u.pathname;
  if (u.origin === location.origin && (shellUrls.has(key) || (r.mode === 'navigate' && shellUrls.has(new URL('./', self.registration.scope).href) && key.startsWith(new URL('./', self.registration.scope).href)))) e.respondWith(shellFirst(r, key));
  else if (u.origin === location.origin) e.respondWith(networkFirst(r));
  else if (CDN.test(r.url)) e.respondWith(staleWhileRevalidate(r));
});

// a shell file: from this version's cache; a navigation (any query) gets the page
async function shellFirst(r, key) {
  const cache = await caches.open(CACHE);
  const page = new URL('./', self.registration.scope).href;
  const hit = await cache.match(r.mode === 'navigate' ? page : key);
  return hit || fetch(r);
}
const keep = res => res && (res.ok || res.type === 'opaque');
async function networkFirst(r) {
  const cache = await caches.open(CACHE);
  // stored without the query, so ?add=… and ?book=… deep links don't pile up copies of the page
  // revalidate (a 304 when unchanged): GitHub Pages sends max-age=600, which would hide a deploy for 10 minutes
  const net = (r.mode === 'navigate' ? fetch(r.url, { cache: 'no-cache' }) : fetch(r, { cache: 'no-cache' }))
    .then(res => { if (res.ok) cache.put(r.url.split('?')[0], res.clone()); return res; });
  try {
    return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]);
  } catch (e) {
    const hit = await cache.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' && await cache.match('./'));
    if (hit) { net.catch(() => {}); return hit; }
    return net; // nothing cached yet: keep waiting for the network
  }
}
async function staleWhileRevalidate(r) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(r);
  const net = fetch(r).then(res => { if (keep(res)) cache.put(r, res.clone()); return res; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
