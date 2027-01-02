// Space on this device: the app's own copy of the books of pages (manga chapters) a signed-in device has opened.
// Firebase's offline store can only be emptied whole, so a book of pages is read around it (app.js `pagesFetch`) and kept
// here, in an IndexedDB database of its own, where one chapter can go on its own. Signed in only; the account is never touched.
// Two object stores keyed by "<uid>/<book id>": `info` (small: id, title, bytes, saved, opened) and `books` ({ doc }, the
// book as store.js's get('doc:<id>') returns it, pictures included). `opened` is when this device last opened the chapter.
// Every method answers null / false / [] when IndexedDB is missing or refuses (a full disk, a private window): the book
// then reads from the server each time, as before.
export const DAY = 864e5;
export const SWEEP_EVERY = 36e5;        // the cleanup runs at most this often
export const DL_DEFAULT = 7;            // days; 0 is Never
export const DL_CHOICES = [{ days: 0, label: 'Never' }, { days: 7, label: '7 days' }, { days: 30, label: '30 days' }];
export const dlDaysOf = prefs => { const d = prefs && prefs.dlDays; return DL_CHOICES.some(c => c.days === d) ? d : DL_DEFAULT; };

// Which saved chapters to remove (books of pages only, text books stay). info: [{id, opened, saved}], meta: the shelf entries ({id, finished}). A chapter goes when
// the account says it is finished (the reader reached its last page: `finished`) and this device has not opened it for more
// than `days`. An unfinished chapter stays however old. A chapter whose book is no longer on the shelf goes too, but only
// when the shelf is known (not empty), so a shelf that failed to load removes nothing.
export function expiredIds(info, meta, days, now) {
  if (!days || !meta || !meta.length) return [];
  const by = new Map(meta.map(m => [m.id, m]));
  return info.filter(r => {
    const m = by.get(r.id);
    if (!m) return true;
    if (m.words > 0) return false;   // a downloaded text book stays until it is removed by hand
    return !!m.finished && now - (r.opened || r.saved || 0) > days * DAY;
  }).map(r => r.id);
}
export const sweepDue = (last, now) => !(last > 0) || now - last >= SWEEP_EVERY || last > now;
// Copies from before a chapter was cut down to its marked pages, or after it came back whole: they no longer match the shelf
export const staleCopies = (info, meta) => { const by = new Map(meta.map(m => [m.id, m])); return info.filter(r => by.has(r.id) && (r.slim || 0) !== (by.get(r.id).slim || 0)).map(r => r.id); };
export const recordBytes = doc => JSON.stringify((doc && doc.blocks) || []).length;
export const totalBytes = info => info.reduce((a, r) => a + (r.bytes || 0), 0);
// "today", "yesterday", "3 days ago" (up to 13), then the date ("Nov 3", with the year when it is not this one)
export function agoLabel(t, now) {
  if (!t) return 'not opened';
  const day = x => { const d = new Date(x); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const n = Math.round((day(now) - day(t)) / DAY);
  if (n <= 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n < 14) return n + ' days ago';
  const d = new Date(t), y = d.getFullYear() !== new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(y ? { year: 'numeric' } : {}) });
}

// Read the next chapter ahead? n: the open chapter's pages, at: the page shown (0-based), next: the next chapter's shelf entry
// or null, in page view, on line, data saver off. Only a book of pages (its shelf entry has no words), a few pages from the end.
export const AHEAD_PAGES = 3;
export function aheadWanted({ pageView, online, saveData, n, at, next }) {
  return !!pageView && !!online && !saveData && !!next && next.words === 0 && n > 0 && at >= n - AHEAD_PAGES;
}
// "Last chapter: 0.4 s, from this device" (Settings → Space on this device); '' when there is none yet. last: { ms, from, mb }
export function lastChapterLine(last) {
  if (!last || !(last.ms >= 0)) return '';
  return `Last chapter: ${(last.ms / 1000).toFixed(1)} s, from ${last.from === 'device' ? 'this device' : 'the server'}${last.mb > 0 ? ` · ${last.mb} MB` : ''}`;
}

/* ---- a shelf's downloads (the shelf settings sheet, Settings → Space on this device) ---- */
export const FIRST_CHAPTERS = 3;
export const BIG_DOWNLOAD = 200 * 1048576;   // Download all asks first above this many bytes
export const CHUNK_MAX = 700 * 1024;          // a chunk of a book's blocks is at most this (store.js CHUNK_BYTES)
const mbText = n => n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(n < 1.05e7 ? 1 : 0)} MB` : `${(n / 1073741824).toFixed(1)} GB`;
export const sizeText = mbText;
// "8 of 12 chapters on this device · 1.4 MB". books: the shelf's entries in reading order, have: Map id → bytes.
export function shelfSummary(books, have) {
  const on = books.filter(b => have.has(b.id)), n = books.length;
  const line = `${on.length} of ${n} ${n === 1 ? 'chapter' : 'chapters'} on this device`;
  return on.length ? `${line} · ${mbText(on.reduce((a, b) => a + (have.get(b.id) || 0), 0))}` : line;
}
// The ids Download all fetches: the shelf's books not on the device yet, in order.
export const toFetch = (books, have) => books.filter(b => !have.has(b.id)).map(b => b.id);
// Estimated size of those books from their headers' nChunks (each chunk is at most CHUNK_MAX): heads is Map id → nChunks.
export const estimateBytes = (ids, heads) => ids.reduce((a, id) => a + (heads.get(id) || 1) * CHUNK_MAX, 0);
export const needsAsk = bytes => bytes > BIG_DOWNLOAD;
export const progressLine = (i, n) => `Downloading ${i} of ${n}`;
// The download queue, kept on the device (app.js `dlQ`): {uid, ids: the chapters still to fetch, in order, total, tries}. A queue cut short
// (the app closed, the phone locked, the connection gone) resumes by itself the next time the app is open, on screen and online.
// iOS runs a home-screen app only while it is on screen: nothing downloads while it is closed or the phone is locked.
export const QUEUE_TRIES = 5;   // a queue whose resumes fetched nothing this many times in a row is dropped
export const queueMerge = (old, uid, ids) => {
  const left = [...ids, ...(old && old.uid === uid ? old.ids : []).filter(x => !ids.includes(x))];
  return { uid, ids: left, total: left.length, tries: 0 };
};
export const queueDone = q => q.total - q.ids.length;
export const queueLine = (q, running) => running
  ? `Downloading ${Math.min(queueDone(q) + 1, q.total)} of ${q.total} · carries on while the app is open`
  : `${q.ids.length} of ${q.total} chapters still to download · carries on when the app is open and online`;
// what a queue still has to fetch: its chapters that are still on the shelf and not yet on the device
export const queueLeft = (q, known, have) => q.ids.filter(x => known.has(x) && !have.has(x));
// The first chapters of a novel shelf to download on their own, or []. parts: the shelf's parts as app.js shelfParts gives them
// ({series, books}); have: Map id → bytes (what this device holds); handled: shelf ids this rule or a reader has already dealt
// with on this device. Only a series of text books (words > 0), never a book of pages, and only a shelf none of whose books is
// on the device and that has not been handled.
export function firstChapters({ shelf, parts, have, handled, count = FIRST_CHAPTERS }) {
  if (!shelf || (handled || []).includes(shelf)) return [];
  if (parts.some(p => p.books.some(b => have.has(b.id)))) return [];
  const part = parts.find(p => p.series && p.books.length >= 2);
  if (!part || part.books.some(b => !(b.words > 0))) return [];
  return part.books.slice(0, count).map(b => b.id);
}
// Choose chapters (the select bar). ids: the chapters as a page shows them; the ids from `a` to `b`, both in, whichever comes
// first; [] when either is not there.
export function rangeBetween(ids, a, b) {
  const i = ids.indexOf(a), j = ids.indexOf(b);
  return i < 0 || j < 0 ? [] : ids.slice(Math.min(i, j), Math.max(i, j) + 1);
}
// The picks in reading order: `at` is a Map id → position; picks it doesn't know keep their order, after the rest.
export function inOrder(ids, at) {
  return ids.map((id, i) => [id, i]).sort((x, y) => (at.has(x[0]) ? at.get(x[0]) : Infinity) - (at.has(y[0]) ? at.get(y[0]) : Infinity) || x[1] - y[1]).map(x => x[0]);
}
// The bar's status: "12 selected · 8 on this device"; on is -1 when there is no device store (local mode).
export function pickLine(n, on) {
  if (!n) return 'Tap books to select';
  return on >= 0 ? `${n} selected · ${on} on this device` : `${n} selected`;
}
// Settings rows: a shelf with more than one book on the device is one row (name, count, size, its own Remove); the rest stay
// one row each. info: saved records, shelfOf(id) → shelf id or '', nameOf(shelfId) → name. Newest opened first.
export function groupDownloads(info, shelfOf, nameOf) {
  const by = new Map();
  for (const r of info) { const s = shelfOf(r.id); if (s) by.set(s, [...(by.get(s) || []), r]); }
  const out = [], done = new Set();
  for (const r of info.slice().sort((a, b) => (b.opened || 0) - (a.opened || 0))) {
    const s = shelfOf(r.id), g = s && by.get(s);
    if (g && g.length > 1) {
      if (done.has(s)) continue; done.add(s);
      out.push({ kind: 'shelf', shelf: s, name: nameOf(s), ids: g.map(x => x.id), n: g.length, bytes: totalBytes(g), opened: Math.max(...g.map(x => x.opened || 0)) });
    } else out.push({ kind: 'book', ...r });
  }
  return out;
}

/* ---- Settings → Account space: an estimate, no book is read ---- */
export const CLOUD_FREE = 1073741824;   // what Firebase's free plan stores
// What one record takes, where only their number is known (bytes): a moment or an added picture (a JPEG of at most 1280 px, as a
// data URL) with its small copy, a show with its poster, a word, a Commonplace entry; PIECE: a full-size piece of a manga chapter.
const EACH = { moments: 270e3, pics: 250e3, anime: 60e3, words: 1500, entries: 1500 }, PIECE = 580 * 1024, WORD = 8;
// counts: store.js counts(). books: [{ words }], all of them, the Trash's too. samples: [{ words, bytes, chunks }], books whose
// size this device knows (chunks only needed for those without words). plates: the bookplates' bytes. → { books, moments, other, total }
export function cloudEstimate(counts, books, samples = [], plates = 0) {
  const sum = (l, f) => l.reduce((a, x) => a + f(x), 0), ratio = (l, a, b, or) => { const d = sum(l, b); return d ? sum(l, a) / d : or; };
  const perWord = ratio(samples.filter(s => s.words > 0), s => s.bytes, s => s.words, WORD);
  const piece = Math.min(CHUNK_MAX, ratio(samples.filter(s => !s.words && s.chunks), s => s.bytes, s => s.chunks, PIECE));
  const text = books.filter(b => b.words > 0).map(b => b.words * perWord);
  const textPieces = sum(text, t => Math.max(1, Math.ceil(t / CHUNK_MAX)));   // the other pieces hold pictures
  const size = { books: sum(text, t => t) + Math.max(0, counts.chunks - textPieces) * piece, moments: (counts.moments || 0) * EACH.moments,
    other: plates + sum(['pics', 'anime', 'words', 'entries'], k => (counts[k] || 0) * EACH[k]) };
  return { ...size, total: size.books + size.moments + size.other };
}

/* ---- Settings → Space on this device ---- */
// usage: what the browser says the whole site holds (null where it can't say, before iOS 17); downloads and app: bytes counted
// here. rest: what is left, the library's own copy (Firestore's store) and the search index, null when it can't be told.
export function deviceParts({ usage, downloads = 0, app = 0 }) {
  const known = downloads + app, told = usage > 0;
  return { total: told ? Math.max(usage, known) : known, downloads, app, rest: told ? Math.max(0, usage - known) : null, told };
}

const NAME = 'own-shelf-downloads';
let shared = null;
const open = () => shared || (shared = new Promise(res => {
  try {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('info'); r.result.createObjectStore('books'); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); shared = null; }; res(r.result); };
    r.onerror = r.onblocked = () => { shared = null; res(null); };
  } catch (e) { shared = null; res(null); }
}));
// run fn(stores…) in one transaction over `names`; resolves with the request fn returns (its result), else with fn's own
// value, once the transaction has completed; with `bad` when anything fails
async function run(names, mode, fn, bad = null) {
  const db = await open();
  if (!db) return bad;
  return new Promise(res => {
    try {
      const t = db.transaction(names, mode);
      let out = bad;
      const r = fn(...names.map(n => t.objectStore(n)));
      if (r && typeof r === 'object' && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      else if (r !== undefined) out = r;
      t.oncomplete = () => res(out); t.onerror = t.onabort = () => res(bad);
    } catch (e) { res(bad); }
  });
}
// every account's downloads: Clear this device’s copy
export const clearDownloads = () => run(['info', 'books'], 'readwrite', (i, b) => { i.clear(); b.clear(); return true; }, false);

// This account's downloads
export function makeDownloads(uid) {
  const key = id => uid + '/' + id, range = () => IDBKeyRange.bound(uid + '/', uid + '/￿');
  return {
    async get(id) { const r = await run(['books'], 'readonly', b => b.get(key(id))); return r && r.doc ? r : null; },
    // a book just read from the server: a new copy (saved and opened now)
    async save(id, doc) {
      const now = Date.now();
      return run(['info', 'books'], 'readwrite', (i, b) => {
        b.put({ doc }, key(id)); i.put({ id, title: doc.title || '', bytes: recordBytes(doc), saved: now, opened: now, ...(doc.slim ? { slim: doc.slim.at } : {}) }, key(id)); return true;
      }, false);
    },
    // the book was rewritten here (a title, a colour): keep the copy in step, only when there is one
    async refresh(id, doc) {
      return run(['info', 'books'], 'readwrite', (i, b) => {
        const g = i.get(key(id));
        g.onsuccess = () => { if (g.result) { b.put({ doc }, key(id)); i.put({ ...g.result, title: doc.title || '', bytes: recordBytes(doc), slim: doc.slim ? doc.slim.at : 0 }, key(id)); } };
        return true;
      }, false);
    },
    // opened now (or at `now`), only when there is a copy
    async touch(id, now = Date.now()) {
      return run(['info'], 'readwrite', i => {
        const g = i.get(key(id));
        g.onsuccess = () => { if (g.result) i.put({ ...g.result, opened: now }, key(id)); };
        return true;
      }, false);
    },
    async del(id) { return run(['info', 'books'], 'readwrite', (i, b) => { i.delete(key(id)); b.delete(key(id)); return true; }, false); },
    async list() { return (await run(['info'], 'readonly', i => i.getAll(range()), [])) || []; }
  };
}
