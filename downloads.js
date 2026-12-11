// Downloads on this device: the app's own copy of the books of pages (manga chapters) a signed-in device has opened.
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

// Which saved chapters to remove. info: [{id, opened, saved}], meta: the shelf entries ({id, finished}). A chapter goes when
// the account says it is finished (the reader reached its last page: `finished`) and this device has not opened it for more
// than `days`. An unfinished chapter stays however old. A chapter whose book is no longer on the shelf goes too, but only
// when the shelf is known (not empty), so a shelf that failed to load removes nothing.
export function expiredIds(info, meta, days, now) {
  if (!days || !meta || !meta.length) return [];
  const by = new Map(meta.map(m => [m.id, m]));
  return info.filter(r => {
    const m = by.get(r.id);
    if (!m) return true;
    return !!m.finished && now - (r.opened || r.saved || 0) > days * DAY;
  }).map(r => r.id);
}
export const sweepDue = (last, now) => !(last > 0) || now - last >= SWEEP_EVERY || last > now;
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
// "Last chapter: 0.4 s, from this device" (Settings → Downloads on this device); '' when there is none yet. last: { ms, from }
export function lastChapterLine(last) {
  if (!last || !(last.ms >= 0)) return '';
  return `Last chapter: ${(last.ms / 1000).toFixed(1)} s, from ${last.from === 'device' ? 'this device' : 'the server'}`;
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
// every account's downloads: Remove downloaded books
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
        b.put({ doc }, key(id)); i.put({ id, title: doc.title || '', bytes: recordBytes(doc), saved: now, opened: now }, key(id)); return true;
      }, false);
    },
    // the book was rewritten here (a title, a colour): keep the copy in step, only when there is one
    async refresh(id, doc) {
      return run(['info', 'books'], 'readwrite', (i, b) => {
        const g = i.get(key(id));
        g.onsuccess = () => { if (g.result) { b.put({ doc }, key(id)); i.put({ ...g.result, title: doc.title || '', bytes: recordBytes(doc) }, key(id)); } };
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
