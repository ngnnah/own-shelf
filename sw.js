// Offline shell for own-shelf. Book data is offline through Firestore's own cache and the app's own downloads store, not this.
//   the shell (SHELL below): ONE versioned unit. The app's files, icons, textures and ornaments are fetched together, fresh,
//     into the cache named by VERSION when this worker installs, and the worker only takes over once all of them are stored; a
//     page always gets its files from that one cache (cache first), never a mix of fresh and cached files (a new store.js under
//     an old app.js stores adds but never removals). A deploy that changes any shell file MUST change VERSION, which changes this
//     file, which makes the browser install the new worker; the new shell is used from the next load.
//   the extras (EXTRA below, own cache EXT, kept across versions, never part of the all-or-nothing install): the Firebase SDK,
//     pdf.js with its worker, Readability and the page's fonts, stored at install and again when the app starts online
//     ('warm'), each one only if not stored yet. The app launches offline, signed in, because of these.
//   everything else from this site (the Scene pictures) and from a CDN: from EXT at once, and refreshed in the background (stale-while-revalidate, no waiting on a slow connection); stored when first used
//   everything else (Firestore, Google sign-in and its helper pages under __/, the link Worker): not touched
const VERSION = 'v95-faster-notebook';
const CACHE = 'own-shelf-' + VERSION;
const EXT = 'own-shelf-ext';
const SHELL = ['./', 'index.html', 'styles.css', 'parse.js', 'store.js', 'downloads.js', 'vocab.js', 'config.js', 'app.js', 'anime.js', 'anime-core.js', 'anime-lookup.js', 'anime-phrases.js', 'update.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/mark.svg', 'icons/mark-small.svg',
  // what the Looks draw with (CSS url(), not scenes: those are 2 MB, a choice, kept once used)
  'art/ornaments/bookends-horse-pig.svg', 'art/ornaments/bookmark-peach.svg', 'art/ornaments/checkpoint-flag.svg', 'art/ornaments/corner-vine.svg', 'art/ornaments/divider-lotus.svg', 'art/ornaments/lily.svg', 'art/ornaments/peach.svg', 'art/ornaments/quill-inkpot.svg', 'art/ornaments/thien-mu-tower.svg', 'art/ornaments/wave-sun.svg', 'art/textures/leather-peach.webp', 'art/textures/paper-lotus-day.jpg', 'art/textures/paper-lotus-night.jpg', 'art/textures/vellum-river-day.jpg', 'art/textures/vellum-river-night.jpg', 'art/textures/washi-petals-day.jpg', 'art/textures/washi-petals-night.jpg', 'art/textures/waves-day.webp', 'art/textures/waves-night.webp', 'textures/leather.jpg', 'textures/parchment-day.jpg', 'textures/parchment-night.jpg', 'textures/roll.webp', 'textures/vellum-day.jpg', 'textures/vellum-night.jpg', 'textures/washi-day.jpg', 'textures/washi-night.jpg', 'textures/wave-img-day.svg', 'textures/wave-img-night.svg', 'textures/wave-land-day.svg', 'textures/wave-land-night.svg', 'textures/wood.webp', 'textures/woodblock.webp'];
const shellUrls = new Set(SHELL.map(p => new URL(p, self.registration.scope).href));
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|www\.gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
// Must match app.js (FIREBASE_VERSION) and index.html; tests/browser/offline.mjs checks both
const FIREBASE = '10.12.2';
const EXTRA = [
  ...['app', 'auth', 'firestore'].map(m => `https://www.gstatic.com/firebasejs/${FIREBASE}/firebase-${m}.js`),
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',   // 1.1 MB: a PDF import offline needs it
  'https://cdn.jsdelivr.net/npm/@mozilla/readability@0.5.0/Readability.js'
];
// Google Fonts: the stylesheet and its font files. every = all of a family's subsets (the page's own fonts); else the latin
// subset only (a Look's font, kept in full once used: Zen Old Mincho has over a hundred subsets)
const FONTS = [
  { css: 'https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400..700;1,400..700&family=Newsreader:ital,opsz,wght@0,6..72,400..600;1,6..72,400..500&display=swap', every: true },
  ...['IM+Fell+English:ital@0;1', 'Zen+Old+Mincho:wght@400;500;600;700;900', 'Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500']
    .map(f => ({ css: `https://fonts.googleapis.com/css2?family=${f}&display=swap`, every: false }))
];

self.addEventListener('install', e => {
  // every shell file straight from the network (not the browser's HTTP cache, which could hold an older copy of one of them);
  // if any fails, the install fails and the old worker and its cache stay
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(p => fetch(new Request(p, { cache: 'reload' })).then(res => { if (!res.ok) throw new Error(p + ' ' + res.status); return c.put(new URL(p, self.registration.scope).href, res); }))))
    // the extras are best effort and may not hold the new version up for long: whatever is missing comes at the next start
    .then(() => Promise.race([warm(), new Promise(r => setTimeout(r, 20000))]))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('own-shelf-') && k !== CACHE && k !== EXT).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// the page asks which version served it (Settings shows it): answered on the port it sends. 'warm': the app started online, store the extras not stored yet
self.addEventListener('message', e => {
  if (e.data === 'version' && e.ports && e.ports[0]) e.ports[0].postMessage(VERSION);
  else if (e.data === 'warm') e.waitUntil(warm());
});

let warming = null;
const warm = () => warming || (warming = warmAll().catch(() => {}).finally(() => { warming = null; }));
async function stash(cache, url) {
  if (await cache.match(url, { ignoreVary: true })) return true;
  try { const res = await fetch(url); if (!res.ok) return false; await cache.put(url, res); return true; } catch (e) { return false; }
}
async function warmAll() {
  if (self.navigator && navigator.onLine === false) return;
  const c = await caches.open(EXT);
  await Promise.all([...EXTRA.map(u => stash(c, u)), ...FONTS.map(f => warmFont(c, f))]);
}
async function warmFont(c, f) {
  if (!await stash(c, f.css)) return;
  const css = await (await c.match(f.css, { ignoreVary: true })).text();
  const faces = css.split('@font-face').slice(1).filter(b => f.every || /U\+0000-00FF/i.test(b));
  await Promise.all(faces.map(b => { const m = /url\(([^)]+)\)/.exec(b); return m && stash(c, m[1].replace(/['"]/g, '')); }));
}

self.addEventListener('fetch', e => {
  const r = e.request;
  const u = new URL(r.url);
  if (r.method !== 'GET' || u.pathname.includes('/__/')) return;
  const key = u.origin + u.pathname;
  if (u.origin === location.origin && (shellUrls.has(key) || (r.mode === 'navigate' && shellUrls.has(new URL('./', self.registration.scope).href) && key.startsWith(new URL('./', self.registration.scope).href)))) e.respondWith(shellFirst(r, key));
  else if (u.origin === location.origin || CDN.test(r.url)) e.respondWith(staleWhileRevalidate(r, u.origin === location.origin));
});

// a shell file: from this version's cache; a navigation (any query) gets the page
async function shellFirst(r, key) {
  const cache = await caches.open(CACHE);
  const page = new URL('./', self.registration.scope).href;
  const hit = await cache.match(r.mode === 'navigate' ? page : key);
  return hit || fetch(r);
}
const keep = res => res && (res.ok || res.type === 'opaque');
// From the cache at once (never a wait on a slow or missing connection), and refreshed in the background when there is one.
// Not cached yet: from the network. Same-origin files revalidate (a 304 when unchanged): GitHub Pages sends max-age=600.
async function staleWhileRevalidate(r, same) {
  const cache = await caches.open(EXT);
  const hit = await cache.match(r, { ignoreVary: true, ignoreSearch: same });
  const offline = self.navigator && navigator.onLine === false;
  if (hit && offline) return hit;
  const net = fetch(same ? new Request(r.url, { cache: 'no-cache', headers: r.headers, credentials: r.credentials }) : r)
    .then(res => { if (keep(res)) cache.put(same ? r.url.split('?')[0] : r, res.clone()).catch(() => {}); return res; });
  if (hit) { net.catch(() => {}); return hit; }
  return net;
}
