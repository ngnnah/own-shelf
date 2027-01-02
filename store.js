// Storage adapters. Both expose the same small key/value API the app uses:
//   get(key), put(key, value), del(key), all(prefix), watchMeta(cb, onErr), flush()
// A book's reading state ("state:<id>") has more: each highlight and each bookmark is its own entry, added, changed or
// removed on its own, so no device's save can erase another's marks (HANDOFF.md, "How marks are stored"):
//   markBatch(id, ops)                                     ops: [{kind, set: mark} | {kind, del: markId}], one write
//   markSet(id, kind, mark), markDel(id, kind, markId)     kind: 'hl', 'bm' or 'pc' (a picture added to the book); one-op batches
//   putFields(id, fields)                                  the plain fields only (pos, pg, maxP, readMs, done, finished, shelf, score, opened)
//   openState(id, cb, onErr) → Promise<{ state, close }>   the state now, then cb(state) on every change, this device's own
//                                                          writes included (the cloud's snapshot is the truth)
// Both adapters refuse to write unless the app says it knows this layout: makeLocal / makeCloud({ marks: 2 }). An older
// app.js run against this file would store adds but never removals, so it gets one "reload" message and writes nothing.
// get('state:<id>') returns { …plain fields, hl: [...], bm: [...] }; put('state:<id>', state) adds a whole state (a new
// book, a restore): it sets every mark and field it holds and removes nothing.
//   states(ids, { cached })                                many books' states in one go → Map id → state, without those that got no
//                                                          answer; cached: what this device holds, and no wait for the server
// watchMeta calls cb(list) at least once with the current shelf, then again on remote changes.
// Keys: "meta:<id>" (shelf entry), "doc:<id>" (book content), "state:<id>" (highlights,
// position), "settings:app", "plate:<id>" (one bookplate's picture), "pic:<id>" (one picture added to a book), "trash:<id>", "word:<id>", "entry:<id>".
import { mergeExtras, mergeLog, rubyBlock, rubyOf } from './vocab.js';

/* ---------------- this device only (IndexedDB) ---------------- */
// A score is a whole number 1 to 7 (1 to 5 stars, 6 and 7 all-time favourites); anything else is "not scored".
export const validScore = n => Number.isInteger(n) && n >= 1 && n <= 7;
const PLAIN = ['pos', 'pg', 'maxP', 'readMs', 'done', 'finished', 'shelf', 'score', 'opened', 'furi'];   // a state's fields besides its marks (furi: furigana added to a lesson, rubyOf in vocab.js)
const MARKS = ['hl', 'bm', 'pc'];
export const MARKS_VERSION = 2;
export const STALE = 'a newer version is out, reload';   // the code of the error an out-of-date app gets (its message shows the code)
const staleError = () => Object.assign(new Error('Reload: a newer version is out'), { code: STALE, stale: true });
const isId = x => typeof x === 'string' && x.length > 0;
const plainClone = v => v == null ? v : JSON.parse(JSON.stringify(v));
// lists by id: `next` entries replace those of the same id, the others stay in place, new ones go last
const byId = (list, next) => {
  const out = [...(list || [])];
  for (const m of next || []) { const i = out.findIndex(x => x.id === m.id); if (i >= 0) out[i] = m; else out.push(m); }
  return out;
};

export function makeLocal({ onError = () => {}, marks } = {}) {
  let db = null;
  const stale = marks !== MARKS_VERSION;
  let told = false;
  const refuse = () => { if (!told) { told = true; onError(staleError()); } return Promise.resolve(); };
  const mem = new Map();
  const tx = mode => db.transaction('kv', mode).objectStore('kv');
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('own-shelf-state') : null;   // tells other tabs a state changed
  if (chan && chan.unref) chan.unref();   // (Node: don't keep the process alive)
  const blank = () => ({ hl: [], pos: 0, maxP: 0, done: [] });
  const ping = k => { if (chan && (k.startsWith('anime:') || k.startsWith('moment:'))) chan.postMessage({ kind: k.slice(0, k.indexOf(':') + 1) }); };   // tells watch() in other tabs
  // read-modify-write of one state record in one transaction; fn(current) → the record to store
  function mutate(id, fn) {
    if (stale) return refuse();
    const k = 'state:' + id;
    const store = v => { mem.set(k, v); if (chan) chan.postMessage({ id }); };
    if (!db) { store(fn(mem.get(k) || blank())); return Promise.resolve(); }
    return new Promise(res => {
      let t, out;
      try {
        t = db.transaction('kv', 'readwrite');
        const s = t.objectStore('kv'), g = s.get(k);
        g.onsuccess = () => { out = fn(g.result || blank()); s.put(out, k); };
        t.oncomplete = () => { store(out); res(); };
        t.onerror = t.onabort = () => { onError(t.error); res(); };
      } catch (e) { onError(e); res(); }
    });
  }
  const api = {
    kind: 'local',
    async open() {
      try {
        db = await new Promise((res, rej) => {
          const r = indexedDB.open('upwind', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('kv');
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
      } catch (e) { db = null; }
    },
    async get(k) { if (!db) return mem.get(k); try { return await req(tx('readonly').get(k)); } catch (e) { return mem.get(k); } },
    async put(k, v) {
      if (stale) return refuse();
      if (k.startsWith('state:')) return mutate(k.slice(6), cur => {   // a whole state adds to what is there
        const out = { ...(cur || {}), ...v, hl: byId(cur && cur.hl, v.hl), bm: byId(cur && cur.bm, v.bm), pc: byId(cur && cur.pc, v.pc) };
        for (const kind of ['bm', 'pc']) if (!v[kind] && !(cur && cur[kind])) delete out[kind];
        return out;
      });
      mem.set(k, v); if (!db) { ping(k); return; } try { await req(tx('readwrite').put(v, k)); if (/^(doc|moment|pic):/.test(k)) mem.delete(k); } catch (e) { onError(e); } ping(k);   // a stored book isn't held in memory too: a restore writes hundreds
    },
    async del(k) { if (stale) return refuse(); mem.delete(k); if (!db) { ping(k); return; } try { await req(tx('readwrite').delete(k)); } catch (e) {} ping(k); },
    // a whole collection (anime: or moment:) and every change to it, from this tab or another: cb(list, false)
    watch(prefix, cb) {
      const on = e => { if (e.data && e.data.kind === prefix) api.all(prefix).then(l => cb(l, false)).catch(() => {}); };
      if (chan) chan.addEventListener('message', on);
      api.all(prefix).then(l => cb(l, false));
      return () => { if (chan) chan.removeEventListener('message', on); };
    },
    async all(prefix) {
      if (!db) return [...mem].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
      try { return await req(tx('readonly').getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))); } catch (e) { return []; }
    },
    // Each mark operation and each plain-field write reads and writes its record inside one transaction, so two tabs
    // can't overwrite each other. The transaction starts before the first await: a caller that doesn't wait is still ordered.
    // (marks are cloned here, when called: the transaction runs later, and the caller may change the mark by then)
    markBatch(id, ops) {
      const sets = {}, dels = {};
      for (const o of ops || []) {
        if (!MARKS.includes(o.kind)) continue;
        if (o.set && isId(o.set.id)) { (sets[o.kind] ||= new Map()).set(o.set.id, plainClone(o.set)); dels[o.kind]?.delete(o.set.id); }
        else if (isId(o.del)) { (dels[o.kind] ||= new Set()).add(o.del); sets[o.kind]?.delete(o.del); }
      }
      if (!Object.keys(sets).length && !Object.keys(dels).length) return Promise.resolve();
      return mutate(id, st => {
        const out = { ...st };
        for (const kind of MARKS) {
          if (!sets[kind] && !dels[kind]) continue;
          const gone = dels[kind] || new Set();
          out[kind] = byId((st[kind] || []).filter(x => !gone.has(x.id)), [...(sets[kind] || new Map()).values()]);
        }
        return out;
      });
    },
    markSet(id, kind, m) { return api.markBatch(id, [{ kind, set: m }]); },
    markDel(id, kind, mid) { return api.markBatch(id, [{ kind, del: mid }]); },
    putFields(id, f) {
      return mutate(id, st => {
        const out = { ...st };
        for (const [k, v] of Object.entries(f)) if (PLAIN.includes(k)) out[k] = k === 'done' ? [...new Set([...(st.done || []), ...(v || [])])] : v;
        return out;
      });
    },
    async states(ids) {
      const out = new Map();
      await Promise.all(ids.map(async id => { const s = await api.get('state:' + id); if (s) out.set(id, s); }));
      return out;
    },
    async openState(id, cb) {
      const state = await api.get('state:' + id);
      const on = e => { if (e.data && e.data.id === id) api.get('state:' + id).then(s => s && cb(s)).catch(() => {}); };
      if (chan) chan.addEventListener('message', on);
      return { state, fromCache: false, close() { if (chan) chan.removeEventListener('message', on); } };
    },
    watchMeta(cb) { api.all('meta:').then(list => cb(list, false)); return () => {}; },
    async flush() {}
  };
  return api;
}

/* ---------------- Firestore ---------------- */
// Layout under users/{uid}/:
//   meta/{id}                 shelf entry (small)
//   books/{id}                book header (everything except blocks) + nChunks
//   books/{id}/chunks/{i}     slices of the blocks array, each well under Firestore's 1 MiB doc limit
//                             A manga chapter cut down to its marked pages (slim, below) has only those as blocks, under their own ids. Its header says
//                             slim: { at, n, no }: when, how many pages are kept, and each one's page number by block id; each chunk carries the same stamp, slim: at
//   state/{id}                the older reading state: arrays hl and bm and the plain fields. Older apps keep writing it; this
//                             one only reads it, as the base of the overlay below, and never writes it
//   marks/{id}                the book's reading state now: highlights in the map hlm and bookmarks in bmm, each mark an entry
//                             under its id (null: removed, hiding a mark of the older array); the plain fields pos, maxP,
//                             readMs, done, finished, shelf, score, opened; base: true once the older marks are folded in. Read as
//                             an overlay: the older arrays with the maps on top, until base is true, then the maps alone
//   settings/app              app settings that follow you between devices (helper URL, colour meanings, shelves,
//                             the study log, the bookplate list [{ id, added }])
//   pics/{id}                 one picture added to a book, { id, src } (src a data URL, under PLATE_BYTES); read cache-first, never changed.
//                             Its place is in the book's marks/{id}, the map pcm: { id, pid, at, w, h }, pid the block it follows
//   plates/{id}               one bookplate's picture, { id, src } (src a data URL, under PLATE_BYTES); read cache-first
//   trash/{id}                deleted books, highlights and notes, kept 30 days (the app purges them)
//   words/{id}                saved vocabulary with example sentences and a flashcard schedule (see vocab.js)
//   entries/{id}              the commonplace book: { id, text, date, added, up }, one note, lesson or journal entry
//   momentthumbs/{id}         a small copy of one Moment's picture, { id, animeId, src } (JPEG data URL, ~320 px, ~20-40 KB); the Moments wall and
//                             a show's strip read these (all('momentthumb:') downloads only small records, never the 1280 px moments/{id}). Rebuilt
//                             when missing, so never in backups.
export const CHUNK_BYTES = 700 * 1024;
const enc = new TextEncoder();
const size = v => enc.encode(JSON.stringify(v)).length;

export function chunkBlocks(blocks, limit = CHUNK_BYTES) {
  const out = []; let cur = [], curSize = 2;
  for (const b of blocks) {
    const s = size(b) + 1;
    if (cur.length && curSize + s > limit) { out.push(cur); cur = []; curSize = 2; }
    cur.push(b); curSize += s;
  }
  if (cur.length || !out.length) out.push(cur);
  return out;
}

// Which chunk of a long chapter holds a block, guessed from its number: a chapter's blocks are numbered in order ("b17"), and a
// chunk takes as many as fit. k: that number, n: how many chunks, seen: Map chunk → { lo, hi } (the numbers it was found to
// hold). → the chunk to read next, or -1 when it can't be anywhere else.
export const blockNo = pid => { const m = /(\d+)$/.exec(pid || ''); return m ? +m[1] : NaN; };
export function guessChunk(k, n, seen = new Map()) {
  if (!(k >= 0) || !(n > 0)) return -1;
  let L = -1, U = n, near = null;
  for (const [c, { lo, hi }] of seen) {
    if (k > hi) L = Math.max(L, c); else if (k < lo) U = Math.min(U, c); else return -1;   // its place, and it isn't there
    if (!near || Math.abs(lo - k) < Math.abs(near.lo - k)) near = { c, lo, hi };
  }
  if (U - L < 2) return -1;
  const per = near ? Math.max(1, near.c ? near.lo / near.c : near.hi - near.lo + 1) : 2;   // blocks to a chunk; two pictures is usual
  const g = Math.floor(near ? near.c + (k - near.lo) / per : k / per);
  return Math.max(L + 1, Math.min(U - 1, g));
}

// fs: the firebase-firestore module namespace (injected so this can be tested without Firebase)
// pages (optional): the app's own copy of the books of pages, kept out of Firebase's offline store (downloads.js):
//   { get(id) → {doc}|null, save(id, doc), refresh(id, doc), drop(id), fetch(id, n, only, part) → the data of its n chunks (only: of these, in this order; part gets each as it comes) from the server, read
//     without the persistent cache, write(id, parts) → the chunks written to the server through the same second app and
//     acknowledged (rejects when that fails), is(doc) → a book of pages, online() }
//   Every book, text or pages, is read and written this way, so one shelf's books can leave the device alone (v63); only a restore writes through the second app (put's { lean: true }).
// Nothing a book waits for to open may wait for ever: on an iPhone, IndexedDB and a Firestore stream can stop answering, with no
// error, after the app was in the background. within(p, ms) rejects then, and the next way to read the book is tried.
// waits: how long the device's own stores (device) and a list of chunks from the server (server) get. pages.fetch has its own limit.
export const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('no answer in ' + ms + ' ms')), ms); })]).finally(() => clearTimeout(t)); };
export const WAITS = { device: 8000, server: 45000 };
// slimAt(id): when the shelf says a chapter was cut down to its marked pages (0: it wasn't; undefined: not known). A copy or a header
// on this device that disagrees is an old one, and the server's is read instead.
const cutAt = x => x && x.slim ? x.slim.at || 0 : 0;
export const SLIM_MAX = 8 * 1048576;   // one Firestore commit holds 10 MiB
export function makeCloud(fs, db, uid, { onError = () => {}, delay = 2500, marks, pages, slimAt = () => undefined, waits = WAITS } = {}) {
  const held = p => within(p, waits.device);
  const stale = marks !== MARKS_VERSION;
  let told = false;
  const refuse = () => { if (!told) { told = true; onError(staleError()); } return Promise.resolve(); };
  const base = ['users', uid];
  const ref = (...p) => fs.doc(db, ...base, ...p);
  const col = (...p) => fs.collection(db, ...base, ...p);
  const split = k => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)]; };
  const plain = v => v == null ? v : JSON.parse(JSON.stringify(v)); // drops undefined, keeps Firestore happy
  const COLL = { meta: 'meta', state: 'state', settings: 'settings', trash: 'trash', word: 'words', entry: 'entries', plate: 'plates', pic: 'pics', anime: 'anime', moment: 'moments', momentthumb: 'momentthumbs' };   // key kind → collection
  const LISTED = { meta: 'meta', trash: 'trash', word: 'words', entry: 'entries', anime: 'anime', moment: 'moments', momentthumb: 'momentthumbs' };   // key kinds that all(prefix) can list
  const pathFor = (kind, id) => COLL[kind] ? [COLL[kind], id] : null;

  // Read the server copy when it answers quickly, otherwise the offline cache.
  // The browser says it has no connection: read the cache at once instead of waiting 2.5 s per read for a server that can't answer
  // (a cold start offline would otherwise wait that long for every record it reads).
  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  async function fresh(r, ms = 2500) {
    let timer;
    const cache = () => held(fs.getDocFromCache(r)).catch(() => null);
    if (offline()) return cache();
    try {
      const snap = await Promise.race([
        fs.getDoc(r),
        new Promise(res => { timer = setTimeout(() => res('timeout'), ms); })
      ]);
      clearTimeout(timer);
      return snap === 'timeout' ? await cache() : snap;
    } catch (e) { clearTimeout(timer); return await cache(); }
  }
  async function cacheFirst(r) {
    try { const s = await fs.getDocFromCache(r); if (s.exists()) return s; } catch (e) {}
    return fresh(r, 8000);
  }
  // A book with no words may be a book of pages (a manga chapter): its pictures are read around Firebase's persistent store and
  // kept in the app's own (pages), where one chapter can be removed alone. → the book, or null to read it as any other book:
  // not a book of pages, or the read failed or came back empty (the SDK answers an empty snapshot, not an error, when it has
  // decided it is offline). Offline with no copy it is null too, and get('doc:') answers undefined.
  // One read per chapter at a time (flights): the open and a prefetch of the same chapter share it. (A save that is still
  // running needs no wait: IndexedDB runs a later read of the same store after it.)
  // from: where a chapter was last read from ('device' or 'server'); unreached: chapters whose last read got no answer.
  const flights = new Map(), from = new Map(), unreached = new Set();
  // keep false (a library search: get(k, { keep: false })): read the book without saving it; its own flight, so an open that
  // arrives meanwhile still saves.
  const current = (id, x) => { const at = slimAt(id); return at === undefined || cutAt(x) === at; };
  // this device's own copy of a book, or null. One from before its other pages were removed goes, unless there is no connection
  async function ownCopy(id) {
    const own = pages ? await held(pages.get(id)).catch(() => null) : null;
    if (!own || current(id, own.doc) || !pages.online()) return own;
    pages.drop(id);
    return null;
  }
  function pagesDoc(id, head, keep = true, see) {
    const fk = keep ? id : id + '#nokeep', on = flights.get(fk);
    if (on) { if (see) watchFlight(on, see); return on.p; }
    const fl = { parts: [], see }; flights.set(fk, fl);
    // the chunks are noted as they come, for an open that joins: the read may be a prefetch, or an open given up
    fl.part = (p, n, numbered) => { fl.parts.push([p, n, numbered]); if (fl.see) try { fl.see.part(p, n, numbered); } catch (e) {} };
    fl.p = pagesRead(id, head, keep, see, false, fl.part).finally(() => { flights.delete(fk); fl.parts = []; });
    return fl.p;
  }
  // A chapter opened while it is being read already: what has come is shown at once, and the rest as it comes
  async function watchFlight(fl, see) {
    try { await see.begin(); } catch (e) { return; }
    const had = fl.parts.slice(); fl.see = see;
    for (const a of had) try { see.part(...a); } catch (e) {}
  }
  async function pagesRead(id, head, keep = true, see, again, part) {
    const { nChunks, ...rest } = head, want = nChunks || 1, mine = p => (p.slim || 0) === cutAt(head);
    const build = parts => ({ ...rest, blocks: parts.slice(0, nChunks || parts.length).flatMap(p => p.blocks || []) });
    const byI = list => list.sort((a, b) => a.i - b.i);
    let snap = null;
    try { snap = await held(fs.getDocsFromCache(col('books', id, 'chunks'))); } catch (e) {}
    if (snap && !snap.empty && snap.docs.length >= want && snap.docs.every(d => +d.id >= want || mine(d.data()))) {   // already in Firebase's store: opened before downloads, or added here
      from.set(id, 'device');
      const doc = build(byI(snap.docs.map(d => d.data())));
      if (head.words && keep) pages.save(id, doc);   // a text book counts as on this device from now on (a book of pages stays where it is)
      return doc;
    }
    if (!pages.online()) return null;
    let parts;
    try {
      parts = await (see && part && !head.slim ? inReadingOrder(id, want, see, head, part) : pages.fetch(id, want, undefined, part && !head.slim ? p => part(p, want, !head.layout) : undefined));
    } catch (e) { parts = null; }
    if (!again && (!parts || !parts.every(mine))) {   // its pages may have been removed since this header was read (slim)
      const s = await within(fs.getDoc(ref('books', id)), waits.device).catch(() => null), h = s && s.exists() ? s.data() : null;
      if (h && cutAt(h) !== cutAt(head)) return pagesRead(id, h, keep, null, true);
    }
    if (!parts || parts.length < want) return null;   // empty or partial: read it the normal way, never "not found"
    const doc = build(byI(parts));
    if (!head.words && !pages.is(doc)) return null;
    if (keep) { from.set(id, 'server'); pages.save(id, doc); }   // not waited for
    return doc;
  }
  // A book opened at a page (see): that page's chunk first, alone, so nothing shares the connection with it, then those after it and those
  // before, the nearest first, each given to see.part(chunk, n, numbered) as it comes (numbered: not a lesson). see.begin() → { pid } (the
  // page's block) or { pg } (its number, from 0, or 'last'); see.at: its chunk, when known. All of the chunks are needed anyway, so a wrong
  // guess costs nothing but order. A lesson's pages can't be told from a number, so it is read from its start.
  async function inReadingOrder(id, n, see, head, part) {
    const out = new Map(), got = p => { if (!out.has(p.i)) { out.set(p.i, p); part(p, n, !head.layout); } };
    const fetch = async list => { for (const p of await pages.fetch(id, n, list, got)) got(p); };
    const { pid, pg } = await see.begin(), k = pid ? blockNo(pid) : pg, seen = new Map();
    let c = see.at >= 0 && see.at < n ? see.at : pg === 'last' ? n - 1 : pid || (k > 0 && !head.layout) ? guessChunk(k, n) : 0, at = pg === 'last' ? n - 1 : 0;
    for (let turn = 0; turn < 3 && c >= 0 && !seen.has(c); turn++) {
      if (!pid && (!(k > 0) || head.layout)) break;
      await fetch([c]);
      const p = out.get(c);
      if ((p.blocks || []).some(b => pid ? b.id === pid : blockNo(b.id) === k)) { at = c; break; }
      const r = rangeOf(p); if (!r) break;
      seen.set(c, r); c = guessChunk(k, n, seen);
    }
    if (!out.has(at)) await fetch([at]);
    const on = Array.from({ length: n - at - 1 }, (_, i) => at + 1 + i), back = Array.from({ length: at }, (_, i) => at - 1 - i);
    const rest = [...on.slice(0, 2), ...back.slice(0, 1), ...on.slice(2), ...back.slice(1)].filter(i => !out.has(i));
    if (rest.length) await fetch(rest);
    return [...out.values()];
  }
  const rangeOf = p => { const no = (p.blocks || []).map(b => blockNo(b.id)).filter(x => x >= 0); return no.length ? { lo: Math.min(...no), hi: Math.max(...no) } : null; };
  // Only the marked blocks of a book of pages that is not on this device: a chapter is several MB, a marked page one chunk of it.
  // → { head, parts, pageNo }, or null when it has to be read whole. pageNo (Map pid → page number) comes with a chapter of
  // pictures numbered in order, whose pages can be counted from their ids and its first chunk (a page put in later out of that order,
  // in a chunk not read, would shift the count; opening the chapter puts it right, nbWhole in app.js); in any other (a lesson, with text
  // between its pictures) the chunks are read from the start as far as the last marked block, and the pages are counted.
  async function markedParts(id, head, pids) {
    const n = head.nChunks, got = new Map(), need = new Set(pids);
    const add = ps => ps.forEach(p => { got.set(p.i, p); (p.blocks || []).forEach(b => need.delete(b.id)); });
    const fetch = async list => { const l = [...new Set(list)].filter(i => i >= 0 && !got.has(i)); if (l.length) add(await pages.fetch(id, n, l)); return l.length; };
    const inOrder = () => [...got.values()].sort((a, b) => a.i - b.i);
    const numbered = () => inOrder().every(p => { const bl = p.blocks || [], a = bl.length && blockNo(bl[0].id); return bl.length && bl.every((b, j) => b.t === 'img' && blockNo(b.id) === a + j); });
    if (!head.layout && !(head.notes || []).length && pids.every(p => blockNo(p) >= 0)) {
      await fetch([0, guessChunk(blockNo(pids[0]), n)]);
      while (need.size && numbered()) {
        const seen = new Map(inOrder().map(p => [p.i, rangeOf(p)]));
        if (!await fetch([guessChunk(blockNo([...need][0]), n, seen)])) break;
      }
      if (!need.size && numbered()) {
        const a = blockNo(got.get(0).blocks[0].id);
        return { parts: inOrder(), pageNo: new Map(inOrder().flatMap(p => p.blocks.map(b => [b.id, blockNo(b.id) - a + 1]))) };
      }
    }
    const last = () => need.size ? n - 1 : Math.max(...inOrder().filter(p => (p.blocks || []).some(b => pids.includes(b.id))).map(p => p.i));
    for (let i = 0; i <= last(); i += 3) await fetch([i, i + 1, i + 2].filter(j => j <= last()));
    return { parts: inOrder(), pageNo: null };
  }
  // The header of a book: the cache first, then the server, twice at most (8 s, then 15 s): a stream that has just woken after
  // the app was in the background answers late or fails once. → { head } | { gone: true } (the server says there is none)
  // | { unreached: true } (no answer, which is not the same as missing).
  async function headerOf(id) {
    const r = ref('books', id);let old = null;
    try { const s = await held(fs.getDocFromCache(r)); if (s.exists()) { old = { head: s.data() }; if (current(id, old.head)) return old; } } catch (e) {}
    if (old && (offline() || (pages && !pages.online()))) return old;
    for (const ms of [8000, 15000]) {
      let timer, snap = null;
      try {
        snap = await Promise.race([fs.getDoc(r), new Promise(res => { timer = setTimeout(() => res('timeout'), ms); })]);
      } catch (e) { snap = null; }
      clearTimeout(timer);
      if (snap && snap !== 'timeout') {
        if (snap.exists()) return { head: snap.data() };
        if (!(snap.metadata && snap.metadata.fromCache)) return { gone: true };
      }
      if (pages && !pages.online()) break;
    }
    return old || { unreached: true };
  }
  async function chunkDocs(id) {
    let snap = null;
    try { snap = await held(fs.getDocsFromCache(col('books', id, 'chunks'))); } catch (e) {}
    if (!snap || snap.empty) snap = await within(fs.getDocs(col('books', id, 'chunks')), waits.server);
    return snap;
  }

  // Coalesce frequent writes (the reading position and the other plain fields of a state) so a long reading session costs a
  // handful of writes instead of hundreds. A mark is never coalesced: a sync's marks go out as one write (markBatch).
  const pending = new Map(); let timer = null;
  const write = (p, v) => fs.setDoc(ref(...p), plain(v)).catch(onError);
  // the plain fields of a state as a merge write into marks/{id}: `done` only ever grows, so it goes as an arrayUnion
  const fieldWrite = (id, f) => {
    const { done, ...rest } = plain(f), data = { ...rest };
    if (done && done.length) data.done = fs.arrayUnion(...done);
    return Object.keys(data).length ? fs.setDoc(ref('marks', id), data, { merge: true }).catch(onError) : Promise.resolve();
  };
  function flush() {
    clearTimeout(timer); timer = null;
    const jobs = [...pending.entries()].map(([k, { p, v, fields }]) => fields ? fieldWrite(p[1], v) : write(p, v));
    pending.clear();
    return Promise.all(jobs);
  }

  // A book's state is two documents, read as an overlay: the older state/{id} (arrays hl and bm, plain fields), which only
  // older apps write, and marks/{id} (maps hlm and bmm, plain fields, base). The maps win on the same id; a null entry
  // hides an older mark. Once marks/{id} says base: true the older document is no longer read.
  const MAPF = { hl: 'hlm', bm: 'bmm', pc: 'pcm' };
  const marksOf = (arr, map, useOlder) => {
    const out = new Map();
    if (useOlder) for (const m of Array.isArray(arr) ? arr : []) if (m && isId(m.id)) out.set(m.id, m);
    for (const i of Object.keys(map || {}).sort()) { const v = map[i]; if (v && typeof v === 'object') out.set(i, v); else out.delete(i); }
    return [...out.values()];
  };
  const baseOf = new Map();   // book id → whether its marks document had base: true when last read
  function assemble(id, md, ld) {   // md: marks/{id}'s data, ld: state/{id}'s data (either may be undefined)
    if (md === undefined && ld === undefined) return undefined;
    const isBase = !!(md && md.base);
    baseOf.set(id, isBase);
    const { hlm, bmm, pcm, base: _b, ...mine } = md || {};
    const { hl, bm, hlm: _1, bmm: _2, ...older } = (!isBase && ld) || {};
    return { ...older, ...mine, hl: marksOf(ld && ld.hl, hlm, !isBase), bm: marksOf(ld && ld.bm, bmm, !isBase), ...(pcm ? { pc: marksOf(null, pcm, false) } : {}) };   // pc: never in the older document
  }
  // The older document's marks and fields folded into marks/{id}, once, in a transaction: it reads the server's copy of
  // both documents, so it can't act on a stale cache (offline it fails, and the overlay serves). Entries already in the
  // maps, null ones included, are left; the older arrays are never touched.
  const folded = new Set();
  async function fold(id) {
    if (stale || folded.has(id) || !fs.runTransaction) return;
    folded.add(id);
    try {
      await fs.runTransaction(db, async tx => {
        const m = await tx.get(ref('marks', id)), l = await tx.get(ref('state', id));
        const md = m.exists() ? m.data() : {};
        if (md.base) return;
        const ld = l.exists() ? l.data() : {}, data = { base: true }, fields = [new fs.FieldPath('base')];
        for (const kind of MARKS) for (const x of Array.isArray(ld[kind]) ? ld[kind] : []) {
          if (!x || !isId(x.id) || x.id in (md[MAPF[kind]] || {})) continue;
          (data[MAPF[kind]] ||= {})[x.id] = plain(x); fields.push(new fs.FieldPath(MAPF[kind], x.id));
        }
        for (const k of PLAIN) if (ld[k] !== undefined && md[k] === undefined) { data[k] = plain(ld[k]); fields.push(new fs.FieldPath(k)); }
        tx.set(ref('marks', id), data, { mergeFields: fields });
      });
      baseOf.set(id, true);
    } catch (e) { folded.delete(id); }
  }
  // both documents, for a book that isn't watched: the older one only while marks/{id} isn't base. { state, fromCache }
  async function readState(id) {
    const m = await fresh(ref('marks', id)), md = m && m.exists() ? m.data() : undefined;
    let ld, l = null;
    if (!(md && md.base)) { l = await fresh(ref('state', id)); ld = l && l.exists() ? l.data() : undefined; }
    const online = m && m.metadata && !m.metadata.fromCache && (!l || !l.metadata || !l.metadata.fromCache);
    if (online && !(md && md.base)) fold(id);
    return assemble(id, md, ld);
  }
  // Many books' states: 30 to a query, all at once, where a read each would take as many trips to the server (billed the same, one
  // per document). cached: this device's copy, in one read of its list; a book it holds only half of is left out.
  async function statesOf(ids, { cached, ms = 10000 } = {}) {
    const out = new Map(), want = new Set(ids);
    if (!cached && !fs.query) { await Promise.all(ids.map(async id => { const s = await readState(id); if (s) out.set(id, s); })); return out; }
    const local = name => held(fs.getDocsFromCache(col(name))).then(s => new Map(s.docs.filter(d => want.has(d.id)).map(d => [d.id, d.data()])), () => new Map());
    if (cached && ids.length < 4) {   // few: each by its id, not the whole list
      const one = (n, id) => held(fs.getDocFromCache(ref(n, id))).catch(() => null);
      for (const id of ids) { const m = await one('marks', id), md = m && m.exists() ? m.data() : undefined, l = md && !md.base ? await one('state', id) : null; if (md && (md.base || l)) out.set(id, assemble(id, md, l && l.exists() ? l.data() : undefined)); }
      return out;
    }
    if (cached) {
      const mine = await local('marks');
      const older = [...mine.values()].some(d => !d.base) ? await local('state') : new Map();
      for (const [id, md] of mine) if (md.base || older.has(id)) out.set(id, assemble(id, md, older.get(id)));
      return out;
    }
    // no answer from the server (offline, or too slow): what this device holds of a book, even if that is one document of its two, as readState gives
    const rest = async () => {
      if (ids.every(id => out.has(id) || none.has(id))) return out;
      const mine = await local('marks'), older = await local('state');
      for (const id of ids) if (!out.has(id) && !none.has(id)) { const st = assemble(id, mine.get(id), older.get(id)); if (st) out.set(id, st); }
      return out;
    };
    const none = new Set();   // the server says it has neither document
    if (offline()) return rest();
    const list = (name, l) => within(fs.getDocs(fs.query(col(name), fs.where(fs.documentId(), 'in', l))), ms);
    const byDoc = s => new Map(s.docs.map(d => [d.id, d.data()]));
    const jobs = []; for (let i = 0; i < ids.length; i += 30) jobs.push(ids.slice(i, i + 30));
    const unbased = [];
    await Promise.all(jobs.map(async l => {
      try {
        const s = await list('marks', l), sure = !(s.metadata && s.metadata.fromCache), mine = byDoc(s), rest = l.filter(id => !(mine.get(id) || {}).base);
        for (const id of l) if (!rest.includes(id)) out.set(id, assemble(id, mine.get(id)));
        if (!rest.length || !sure) return;   // not the server's answer: a missing document may only be missing here
        const s2 = await list('state', rest), older = byDoc(s2);
        if (s2.metadata && s2.metadata.fromCache) return;
        for (const id of rest) { const st = assemble(id, mine.get(id), older.get(id)); if (st) { out.set(id, st); unbased.push(id); } else none.add(id); }
      } catch (e) {}
    }));
    (async () => { for (const id of unbased) await fold(id); })();
    return rest();
  }
  // the states being watched, each with its newest assembled state, which get() answers from without a read
  const watched = new Map();

  return {
    kind: 'cloud', uid,
    async open() {},
    // Where get('doc:<id>') last read a book from: 'device' (the app's store or Firebase's) or 'server'; and whether it got no
    // answer (a failed or timed-out read), as against the book not being there
    docFrom: id => from.get(id) || '',
    unreached: id => unreached.has(id),
    // What the account holds, counted by the server: no record is read, and a thousand of them cost one read. → { books, chunks
    // (the pieces all books are stored in), moments, pics, anime, words, entries }; rejects offline or when the server can't say.
    async counts() {
      const agg = async (name, spec) => (await within(fs.getAggregateFromServer(col(name), spec), waits.server)).data();
      const n = name => agg(name, { n: fs.count() }).then(r => r.n);
      const [b, moments, pics, anime, words, entries] = await Promise.all([agg('books', { n: fs.count(), chunks: fs.sum('nChunks') }), ...['moments', 'pics', 'anime', 'words', 'entries'].map(n)]);
      return { books: b.n, chunks: b.chunks, moments, pics, anime, words, entries };
    },
    // a book's header (nChunks, words, …) without its chunks, or null
    async header(id) { try { const { head } = await headerOf(id); return head || null; } catch (e) { return null; } },
    // Read a book of pages into the app's store ahead of its being opened. → true when this device holds it after, false when it
    // is not a book of pages, the device is offline, or the read failed. Never throws; an open of the same chapter shares the read.
    async prefetch(id) {
      try {
        if (!pages || !pages.online()) return false;
        if (await ownCopy(id)) return true;
        const { head } = await headerOf(id);
        if (!head) return false;
        return !!(await pagesDoc(id, head));
      } catch (e) { return false; }
    },
    // A book with only the blocks named (its marked pages) when that is less to read: { doc, pageNo, at }. doc.blocks may leave others
    // out (pageNo then says which page each is), at is the chunk each block was in. Nothing is saved on this device; undefined
    // as get('doc:'). A book with words, in one chunk, on this device already, or whose parts can't be read comes whole.
    async getMarked(id, pids) {
      const whole = async () => { const doc = await this.get('doc:' + id, { keep: false }); return doc && { doc }; };
      if (!pages || !pages.online() || !pids.length) return whole();
      const own = await ownCopy(id);
      if (own) return { doc: own.doc };
      const { head } = await headerOf(id);
      if (!head || head.words || head.slim || !(head.nChunks > 1)) return whole();
      if (await held(fs.getDocFromCache(ref('books', id, 'chunks', '0'))).then(s => s.exists(), () => false)) return whole();
      try {
        const { parts, pageNo } = await markedParts(id, head, pids), { nChunks, ...rest } = head;
        const all = parts.length === nChunks;
        return { doc: { ...rest, blocks: parts.flatMap(p => p.blocks || []) }, ...(all ? {} : { part: true }), ...(pageNo ? { pageNo } : {}), at: new Map(parts.flatMap(p => (p.blocks || []).map(b => [b.id, p.i]))) };
      } catch (e) { return whole(); }
    },
    // opts.see: { at, begin, part }: the page to read first, the others after it, each shown as it comes (inReadingOrder)
    // opts.keep === false: a read that only looks (the library search) and saves nothing on this device; a copy already here is used
    async get(k, opts) {
      const keep = !(opts && opts.keep === false);
      const [kind, id] = split(k);
      if (kind === 'state') {
        const w = watched.get(id);
        const st = w && w.last !== undefined ? w.last : await readState(id);
        const q = pending.get(k);
        return q ? { ...(st || { hl: [], bm: [] }), ...plain(q.v) } : plain(st);
      }
      if (pending.has(k)) return plain(pending.get(k).v);
      if (kind === 'doc') {
        unreached.delete(id);
        const own = await ownCopy(id);   // a copy that can't be read: the server's
        if (own) { from.set(id, 'device'); return own.doc; }
        const { head, unreached: no } = await headerOf(id);
        if (!head) { if (no) unreached.add(id); return undefined; }
        if (keep) from.set(id, 'server');   // unless the chunks are in Firebase's store (pagesRead says so)
        if (pages) {
          const got = await pagesDoc(id, head, keep, opts && opts.see);
          if (got) return got;
          if (!pages.online()) return undefined;
        }
        const mine = d => (d.slim || 0) === cutAt(head), snap = await chunkDocs(id);   // failed, or no answer in time: get rejects, never "not there"
        let parts = snap.docs.map(d => d.data()).filter(mine).sort((a, b) => a.i - b.i);
        if (parts.length < (head.nChunks || 0)) {
          const s2 = await within(fs.getDocs(col('books', id, 'chunks')), waits.server);
          parts = s2.docs.map(d => d.data()).filter(mine).sort((a, b) => a.i - b.i);
        }
        // a book of pages short of its chunks is not the book: say there was no answer, don't show a part
        if (parts.length < (head.nChunks || 0) && pages && !head.words && pages.online()) { unreached.add(id); return undefined; }
        const { nChunks, ...rest } = head;
        return { ...rest, blocks: parts.slice(0, nChunks || parts.length).flatMap(p => p.blocks || []) };
      }
      const p = pathFor(kind, id); if (!p) return undefined;
      // a plate, a picture added to a book, a moment and its small copy never change under their id: the device's copy is the one, the server only when there is none.
      // opts.cached (the settings at launch): the device's copy if it has one, so the shelf doesn't wait on the network; the caller refreshes it with a plain get.
      let s;
      if (kind === 'plate' || kind === 'pic' || kind === 'moment' || kind === 'momentthumb') s = await cacheFirst(ref(...p));
      else if (opts && opts.cached) { try { s = await fs.getDocFromCache(ref(...p)); } catch (e) {} if (!s || !s.exists()) s = await fresh(ref(...p)); }
      else s = await fresh(ref(...p));
      return s && s.exists() ? s.data() : undefined;
    },
    async put(k, v, opts) {
      const [kind, id] = split(k);
      if (stale) return refuse();
      if (kind === 'state') {   // a whole state adds to what is there: a merge write of its fields, each mark an entry of its own
        const { hl, bm, pc, ...rest } = plain(v), data = { base: true }, fields = [new fs.FieldPath('base')];   // a book put whole has nothing older to fold in
        for (const [f, x] of Object.entries(rest)) { data[f] = x; fields.push(new fs.FieldPath(f)); }
        for (const [kd, list] of [['hl', hl], ['bm', bm], ['pc', pc]]) for (const m of list || []) if (m && isId(m.id)) { (data[MAPF[kd]] ||= {})[m.id] = m; fields.push(new fs.FieldPath(MAPF[kd], m.id)); }
        fs.setDoc(ref('marks', id), data, { mergeFields: fields }).catch(onError);
        return;
      }
      if (kind === 'doc') {
        const { blocks = [], ...head } = plain(v), cut = head.slim ? { slim: cutAt(head) } : {};
        if (pages) pages.refresh(id, plain(v));
        // opts.head: only what Book details edits. A book of pages is saved this way, so a device that was offline while the chapter's
        // other pages were removed can't send them back.
        if (opts && opts.head) {
          const f = {}; for (const k of ['title', 'author', 'written', 'writtenSort', 'source', 'color']) if (head[k] !== undefined) f[k] = head[k];
          fs.setDoc(ref('books', id), f, { merge: true }).catch(onError);
          return;
        }
        const parts = chunkBlocks(blocks);
        // A restore (importShelf passes { lean: true }) brings whole novels: online, a book Firebase's store doesn't hold goes up
        // through the second app, so it doesn't land in the store, which can't be emptied one book at a time. The chunks are
        // acknowledged before the header goes. If that fails the book is written the normal way; a book the store already holds
        // always is, so its copy there never goes stale. Every other write (a paste, a link, an edit, a split) is the normal
        // one: the persistent cache keeps what was typed if the app closes before the server answers, and it doesn't wait.
        if (opts && opts.lean && pages && pages.write && pages.online()) {
          let held = true;
          try { const c = await fs.getDocsFromCache(col('books', id, 'chunks')); held = !c.empty; } catch (e) {}
          if (!held) {
            try {
              await pages.write(id, parts.map((b, i) => ({ i, blocks: b, ...cut })));
              fs.setDoc(ref('books', id), { ...head, nChunks: parts.length }).catch(onError);
              return;
            } catch (e) {}
          }
        }
        // chunks first, header last: a header always points at chunks that exist
        parts.forEach((b, i) => fs.setDoc(ref('books', id, 'chunks', String(i)), { i, blocks: b, ...cut }).catch(onError));
        fs.setDoc(ref('books', id), { ...head, nChunks: parts.length }).catch(onError);
        // remove leftovers from an older, longer version
        fs.getDocsFromCache(col('books', id, 'chunks')).then(s => s.docs.forEach(d => {
          if (+d.id >= parts.length) fs.deleteDoc(d.ref).catch(onError);
        })).catch(() => {});
        return;
      }
      const p = pathFor(kind, id); if (!p) return;
      if (kind === 'settings' || kind === 'trash' || kind === 'plate' || kind === 'pic' || kind === 'anime' || kind === 'moment' || kind === 'momentthumb') { write(p, v); return; }   // rare: write straight away (the SDK sends writes in order, so a plate lands before the list that names it)
      pending.set(k, { p, v: plain(v) });
      if (!timer) timer = setTimeout(flush, delay);
    },
    // A manga chapter cut down to its marked pages: every page with a highlight or a bookmark stays, under its own id, and the rest is deleted
    // from the cloud. One transaction, so it happens whole or not at all, and only with the server's answer: it is never queued. The marks are read again inside it, so a page
    // marked on another device meanwhile stays too. They are never written. → { done, at, n } | { already, at } | { skip: 'gone' | 'text' | 'big' }; rejects when the server
    // doesn't answer, and nothing has changed then, or it went through and the next call says already.
    async slim(id) {
      if (stale) { refuse(); throw staleError(); }
      const down = () => Object.assign(new Error('offline'), { code: 'unavailable' });
      if (!pages || !pages.online() || offline()) throw down();
      await within(flush(), waits.server);
      const local = await this.get('state:' + id).catch(() => null);   // a mark made here and still on its way up
      const pidsOf = st => st ? [...(st.hl || []).flatMap(h => (h.segs || []).map(g => g.pid)), ...(st.bm || []).map(b => b.pid)] : [];
      const read = async r => { const s = await within(fs.getDoc(r), waits.server); if (s.metadata && s.metadata.fromCache) throw down(); return s.exists() ? s.data() : undefined; };
      const marked = async get => {
        const md = await get(ref('marks', id)), ld = md && md.base ? undefined : await get(ref('state', id));
        return [...new Set([...pidsOf(assemble(id, md, ld)), ...pidsOf(local)])].filter(Boolean);
      };
      const text = h => h.words || h.layout || (h.notes || []).length || (h.sections || []).some(s => s && s.heading);   // not only pictures: left alone
      let out;
      for (let turn = 0; turn < 3; turn++) {
        const head = await read(ref('books', id));
        if (!head) return { skip: 'gone' };
        if (head.slim) { out = { already: true, at: cutAt(head) }; break; }
        if (text(head)) return { skip: 'text' };
        const n = head.nChunks || 1, pids = await marked(read), keep = new Set(pids), no = {}; let blocks = [];
        if (pids.length) {
          const got = await markedParts(id, { ...head, nChunks: n }, pids), all = got.parts.flatMap(p => p.blocks || []);
          if (all.some(b => b.t !== 'img')) return { skip: 'text' };
          blocks = all.filter(b => keep.has(b.id));
          all.forEach((b, i) => { if (keep.has(b.id)) no[b.id] = got.pageNo ? got.pageNo.get(b.id) : i + 1; });   // without pageNo the chunks were read from the first on
        }
        if (size(blocks) > SLIM_MAX) return { skip: 'big' };
        const at = Date.now(), parts = chunkBlocks(blocks);
        out = await within(fs.runTransaction(db, async tx => {
          const get = async r => { const s = await tx.get(r); return s.exists() ? s.data() : undefined; };
          const h = await get(ref('books', id)), now = await marked(get);
          if (!h) return { skip: 'gone' };
          if (h.slim) return { already: true, at: cutAt(h) };
          if ((h.nChunks || 1) !== n || now.some(p => !keep.has(p))) return null;   // changed since it was read: again
          parts.forEach((b, i) => tx.set(ref('books', id, 'chunks', String(i)), { i, blocks: b, slim: at }));
          for (let i = parts.length; i < n; i++) tx.delete(ref('books', id, 'chunks', String(i)));
          tx.set(ref('books', id), { ...h, nChunks: parts.length, slim: { at, n: blocks.length, no } });
          return { done: true, at, n: blocks.length };
        }), 120000);
        if (out) break;
      }
      if (!out) throw Object.assign(new Error('the marks keep changing'), { code: 'aborted' });
      if (out.skip) return out;
      // this device: its own copy goes, and Firebase's store learns what the chapter is now
      await pages.drop(id);
      try {
        await within(fs.getDoc(ref('books', id)), waits.device);
        if (!(await held(fs.getDocsFromCache(col('books', id, 'chunks')))).empty) await within(fs.getDocs(col('books', id, 'chunks')), waits.server);
      } catch (e) {}
      return out;
    },
    // A sync's marks in one write: each added or changed mark replaces exactly its own entry of the map (mergeFields, not
    // merge: a plain merge would merge the entry into the old one, and a note deleted since would survive); each removed
    // one writes null (hiding an older mark of the arrays) or, once the book is base, deletes its entry. No read first;
    // offline the SDK queues the write. Never waited for.
    markBatch(id, ops) {
      if (stale) return refuse();
      const data = {}, fields = new Map();
      for (const o of ops || []) {
        const f = MAPF[o.kind]; if (!f) continue;
        const mid = o.set ? o.set.id : o.del;
        if (!isId(mid)) continue;
        (data[f] ||= {})[mid] = o.set ? plain(o.set) : baseOf.get(id) ? fs.deleteField() : null;
        fields.set(f + '\u0000' + mid, new fs.FieldPath(f, mid));
      }
      if (fields.size) fs.setDoc(ref('marks', id), data, { mergeFields: [...fields.values()] }).catch(onError);
      return Promise.resolve();
    },
    async states(ids, opts) {
      const out = await statesOf([...new Set(ids)].filter(isId), opts);
      for (const id of ids) { const w = watched.get(id); if (w && w.last !== undefined) out.set(id, w.last); if (out.has(id)) out.set(id, plain(out.get(id))); }
      return out;
    },
    markSet(id, kind, m) { return this.markBatch(id, [{ kind, set: m }]); },
    markDel(id, kind, mid) { return this.markBatch(id, [{ kind, del: mid }]); },
    // The plain fields of a state: coalesced, then one merge write of only those fields
    putFields(id, f) {
      if (stale) return refuse();
      const k = 'state:' + id, cur = pending.get(k) || { p: ['marks', id], v: {}, fields: true };
      for (const [x, v] of Object.entries(f)) if (PLAIN.includes(x)) cur.v[x] = x === 'done' ? [...new Set([...(cur.v.done || []), ...(v || [])])] : v;
      pending.set(k, cur);
      if (!timer) timer = setTimeout(flush, delay);
      return Promise.resolve();
    },
    // The state now and every change after it. One listener on marks/{id}, and its first snapshot is the read that opens
    // the book (the cache's, if the server doesn't answer in 2.5 s); while the book isn't base, the older document is read
    // once beside it. Snapshots include this device's own pending writes, so each one is the truth: callers draw their
    // marks from it, with no base and no merge. → { state, fromCache, close }; later, cb(state, { fromCache }).
    openState(id, cb, onErr = onError) {
      return new Promise(resolve => {
        let first = true, tm, older = null;
        const w = { last: undefined };
        const close = () => { unsub(); if (watched.get(id) === w) watched.delete(id); };
        const done = (st, fromCache) => { if (!first) return false; first = false; clearTimeout(tm); resolve({ state: plain(st), fromCache, close }); return true; };
        const fromCacheOnly = async () => {
          const m = await held(fs.getDocFromCache(ref('marks', id))).catch(() => null), md = m && m.exists() ? m.data() : undefined;
          const l = md && md.base ? null : await held(fs.getDocFromCache(ref('state', id))).catch(() => null);
          return assemble(id, md, l && l.exists() ? l.data() : undefined);
        };
        const unsub = fs.onSnapshot(ref('marks', id), async s => {
          const md = s.exists() ? s.data() : undefined, fc = !!(s.metadata && s.metadata.fromCache);
          if (!(md && md.base) && !older) older = fresh(ref('state', id));   // once, for the first snapshot that needs it
          const l = md && md.base ? null : await older;
          if (!watched.has(id) && !first) return;   // closed meanwhile
          const st = assemble(id, md, l && l.exists() ? l.data() : undefined);
          w.last = st;
          if (!done(st, fc)) cb(st, { fromCache: fc });
          if (!fc && !(md && md.base) && l && !(l.metadata && l.metadata.fromCache)) fold(id);   // first time from the server: fold the older marks in
        }, e => { onErr(e); if (first) fromCacheOnly().then(st => done(st, true)); });
        watched.set(id, w);
        tm = setTimeout(async () => { if (first) { const st = await fromCacheOnly(); done(st, true); } }, offline() ? 0 : 2500);
      });
    },
    async del(k) {
      const [kind, id] = split(k);
      if (stale) return refuse();
      pending.delete(k);
      if (kind === 'state') { fs.deleteDoc(ref('marks', id)).catch(onError); folded.delete(id); baseOf.delete(id); return; }   // the older state/{id} is never written
      if (kind === 'doc') {
        if (pages) pages.drop(id);
        try { const s = await fs.getDocs(col('books', id, 'chunks')); s.docs.forEach(d => fs.deleteDoc(d.ref).catch(onError)); } catch (e) {}
        fs.deleteDoc(ref('books', id)).catch(onError);
        return;
      }
      const p = pathFor(kind, id); if (p) fs.deleteDoc(ref(...p)).catch(onError);
    },
    // opts.cached: only what the device holds (no server read, nothing billed)
    async all(prefix, opts) {
      const name = LISTED[prefix.replace(/:$/, '')];
      if (!name) return [];
      let s = null;
      try { s = offline() || (opts && opts.cached) ? await fs.getDocsFromCache(col(name)) : await fs.getDocs(col(name)); } catch (e) { try { s = await fs.getDocsFromCache(col(name)); } catch (e2) {} }
      const list = s ? s.docs.map(d => d.data()) : [];
      // include queued writes (meta is coalesced) so callers see what they just put
      pending.forEach((job, key) => { if (key.startsWith(prefix)) { const i = list.findIndex(x => x.id === job.v.id); if (i >= 0) list[i] = job.v; else list.push(job.v); } });
      return list;
    },
    // a whole collection live (anime: or moment:): other devices' changes show up without a reload. cb(list, fromCache)
    watch(prefix, cb, onErr = onError) {
      const name = LISTED[prefix.replace(/:$/, '')];
      if (!name) return () => {};
      return fs.onSnapshot(col(name), s => cb(s.docs.map(d => d.data()), !!(s.metadata && s.metadata.fromCache)), onErr);
    },
    // live shelf: other devices' changes show up without a reload
    watchMeta(cb, onErr = onError) {
      return fs.onSnapshot(col('meta'), s => {
        const list = s.docs.map(d => d.data());
        pending.forEach((job, key) => { if (key.startsWith('meta:')) { const i = list.findIndex(m => m.id === job.v.id); if (i >= 0) list[i] = job.v; else list.push(job.v); } });
        cb(list, s.metadata.fromCache);
      }, onErr);
    },
    flush
  };
}

/* ---------------- backup and restore ---------------- */
// Format (each file of a backup in parts too): { app: 'upwind', version: 1, exported, books: [{ meta, doc, state }], words, entries, shelves, studyLog }.
// The artifact's "Back up shelf" button writes the same format, without words, entries, shelves and studyLog.
// entries: the commonplace book's entries (entry:<id>); an older backup has none.
// shelves: the shelf list ([{ id, name, score? }] in order; score is 1 to 7); each book's shelf id is in its state (state.shelf).
// studyLog: settings:app's count of Study's reviews by day (see vocab.js).
// bookplates: in a backup, [{ id, src, added }] (src a data URL), as before. In the store, settings:app's `bookplates` is
// only the list and its order, [{ id, added }]; each picture is its own record "plate:<id>" = { id, src }, one under
// users/{uid}/plates/{id} in the cloud. At most BOOKPLATE_MAX plates, each src at most PLATE_BYTES (700 KB, so a record is
// well under Firestore's 1 MiB). A restore adds the ones missing by id, as far as the limits allow (the new list, with src on
// the added plates → res.bookplates).
export const BOOKPLATE_MAX = 6, PLATE_BYTES = 700 * 1024;
export const validPlates = l => (Array.isArray(l) ? l : []).filter(p => p && typeof p.id === 'string' && p.id && !p.id.includes('/') && typeof p.src === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(p.src)).map(({ id, src, added }) => ({ id, src, added: +added || 0 }));
export const plateRefs = l => (Array.isArray(l) ? l : []).filter(p => p && typeof p.id === 'string' && p.id && !p.id.includes('/')).map(({ id, added }) => ({ id, added: +added || 0 }));
// A list that may hold plates stored inline (older settings): writes each one's record and returns the list without src.
// Records first; the caller writes the list after. moved counts the inline entries seen (bad ones are dropped).
export async function plateRecords(db, list) {
  const refs = []; let moved = 0;
  for (const p of Array.isArray(list) ? list : []) {
    if (p && typeof p.src === 'string') {
      moved++;
      const [v] = validPlates([p]);
      if (v) { await db.put('plate:' + v.id, { id: v.id, src: v.src }); refs.push({ id: v.id, added: v.added }); }
    } else refs.push(...plateRefs([p]));
  }
  return { refs, moved };
}
// Moves inline plates of a settings:app value into their own records, once: records, then the list. → the new value, or null
// when nothing was inline.
export async function movePlates(db, set) {
  const { refs, moved } = await plateRecords(db, set && set.bookplates);
  if (!moved) return null;
  const next = { ...set, bookplates: refs };
  await db.put('settings:app', next);
  return next;
}
// A book's bookmarks (state.bm: [{id, pid, at}]) in a backup: well-formed ones only; those whose id or place is already
// there are left out, so restoring twice, or over a book with its own, never doubles one.
const validBookmarks = l => (Array.isArray(l) ? l : []).filter(x => x && typeof x.id === 'string' && x.id && typeof x.pid === 'string' && x.pid && Number.isFinite(x.at));
const newBookmarks = (have, l) => l.filter(x => !(have || []).some(y => y.id === x.id || y.pid === x.pid));
// The pictures added to a book (state.pc: [{ id, pid, at, w, h }], in reading order by pid, then at). In a backup the book carries their records as
// `pics`, [{ id, src }]; a place whose picture isn't in the backup isn't restored.
export const validPics = l => (Array.isArray(l) ? l : []).filter(x => x && isId(x.id) && !x.id.includes('/') && isId(x.pid) && Number.isFinite(x.at)).map(({ id, pid, at, w, h }) => ({ id, pid, at, w: +w || 0, h: +h || 0 }));
// The records of a book's added pictures, and how many couldn't be read
async function bookPics(db, state) {
  const pics = []; let lost = 0;
  for (const p of validPics(state && state.pc)) { const r = await db.get('pic:' + p.id).catch(() => null); if (r && typeof r.src === 'string') pics.push({ id: p.id, src: r.src }); else lost++; }
  return { pics, lost };
}
// Writes the records of a backup's added pictures that `have` lacks, and returns their places. Records first, the places after.
async function restorePics(db, b, have) {
  const src = new Map(validPlates(b.pics).filter(p => p.src.length <= PLATE_BYTES).map(p => [p.id, p.src])), out = [];
  for (const p of validPics(b.state && b.state.pc)) {
    if (!src.has(p.id) || (have || []).some(x => x.id === p.id)) continue;
    await db.put('pic:' + p.id, { id: p.id, src: src.get(p.id) }); out.push(p);
  }
  return out;
}
// Writes the backup as one file, or several when the library is big: a whole library in memory at once, or in one string
// (512 MB at most in Chrome), fails. Yields { blob, n, last } file by file and holds one file's worth at a time, each book
// turned into a Blob as soon as it is read. Every file is a backup of its own in the format above, which any version of the
// app restores. The first holds the words, entries, shows, study log and bookplates, each one the shelf list, and a show's
// pictures come after the books.
// max: bytes a file may reach (a single larger book still gets its file).
// res, filled as it goes: books (how many were written), missing (titles of those that couldn't be read, so aren't in it),
// noMarks (titles of those whose highlights couldn't be read), noPics (of those with an added picture that couldn't be read). onProgress({i, n, title}) is awaited before each book.
export async function* backupParts(db, metas, { shelves, studyLog, bookplates, max = 100 * 1048576, onProgress = () => {}, res = {} } = {}) {
  metas = [...(metas || await db.all('meta:'))];
  Object.assign(res, { books: 0, missing: [], noMarks: [], noPics: [] });
  const json = v => JSON.stringify(v), name = m => m.title || 'Untitled', exported = new Date().toISOString();
  const words = await db.all('word:'), entries = await db.all('entry:'), anime = await db.all('anime:');
  let n = 0, size = 0, books = [], moments = [];
  const close = last => {
    const head = { app: 'upwind', version: 1, exported, ...(shelves ? { shelves } : {}) };
    if (++n === 1) Object.assign(head, { words, entries, ...(anime.length ? { anime } : {}), ...(studyLog ? { studyLog } : {}), ...(bookplates && bookplates.length ? { bookplates } : {}) });
    const list = l => l.flatMap((b, i) => i ? [',', b] : [b]);
    const blob = new Blob([json(head).slice(0, -1), ',"books":[', ...list(books), ']', ...(moments.length || (n === 1 && anime.length) ? [',"moments":[', ...list(moments), ']'] : []), '}'], { type: 'application/json' });
    size = 0; books = []; moments = [];
    return { blob, n, last };
  };
  const full = b => size > 0 && size + b.size > max;
  for (const [i, meta] of metas.entries()) {
    await onProgress({ i, n: metas.length, title: meta.title || '' });
    let b = null, state;
    try {   // keep: false, so a backup doesn't fill the device with every book of the account
      const [doc, st] = await Promise.all([db.get('doc:' + meta.id, { keep: false }), db.get('state:' + meta.id).catch(() => null)]);
      state = st || null;
      if (doc) {
        const { pics, lost } = await bookPics(db, state);
        b = new Blob([json({ meta, doc, state, ...(pics.length ? { pics } : {}) })]);
        if (lost) { res.noPics.push(name(meta)); }
      }
    } catch (e) { console.warn('Backup: a book was left out', e); }
    if (!b) { res.missing.push(name(meta)); continue; }
    if (!state && (meta.hl || meta.bm)) res.noMarks.push(name(meta));
    if (full(b)) yield close(false);
    books.push(b); size += b.size; res.books++;
  }
  if (anime.length) {
    const ids = new Set(anime.map(a => a.id)), all = (await db.all('moment:')).filter(m => ids.has(m.animeId));   // the pictures of shows on the list
    while (all.length) {
      const b = new Blob([json(all.shift())]);
      if (full(b)) yield close(false);
      moments.push(b); size += b.size;
    }
  }
  yield close(true);
}

// Reads a backup file without holding it whole: the file is scanned once in slices, its small fields are parsed, and each
// book and moment becomes a Later, read from the file when importShelf reaches it. So a single file of any size restores,
// also one made before backups came in parts. Throws not_backup when the file isn't one JSON object from start to end (a
// download cut short, say), before anything is written.
class Later {
  constructor(file, from, to) { Object.assign(this, { file, from, to }); }
  async read() { return JSON.parse(await this.file.slice(this.from, this.to).text()); }
}
const now = x => x instanceof Later ? x.read() : x;
const LATER = ['books', 'moments'], SLICE = 4 * 1048576;
export async function readBackup(file, slice = SLICE) {
  const bad = () => { throw new Error('not_backup'); };
  const spans = [], lists = {};
  let depth = 0, ended = false, inStr = false, esc = false;   // esc: the next byte is escaped
  let at = 0, key = null, keyAt = 0, list = null, item = false;   // at: where the current value or list item starts; item: it holds something
  for (let base = 0; base < file.size; base += slice) {
    const buf = new Uint8Array(await file.slice(base, base + slice).arrayBuffer());
    for (let i = base === 0 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF ? 3 : 0; i < buf.length; i++) {
      if (inStr) {   // jump from quote to quote: nearly all of a file is inside strings
        if (esc) { esc = false; continue; }
        const q = buf.indexOf(34, i), end = q < 0 ? buf.length : q;
        let k = end; while (k > i && buf[k - 1] === 92) k--;
        const odd = (end - k) % 2 === 1;
        i = end;
        if (q < 0) esc = odd;
        else if (!odd) { inStr = false; if (depth === 1 && key === null) key = [keyAt, base + q + 1]; }
        continue;
      }
      const c = buf[i], pos = base + i;
      if (c === 32 || c === 10 || c === 13 || c === 9) continue;
      if (ended || (!depth && c !== 123)) bad();
      if (c === 44 || c === 93 || c === 125) {   // , ] }
        if (depth === 2 && list && c !== 125) { if (item) list.push(new Later(file, at, pos)); else if (c === 44) bad(); at = pos + 1; item = false; }
        if (depth === 1 && c !== 93) { if (key) spans.push([key, [at, pos], list]); key = list = null; }
        if (c !== 44) { depth--; if (!depth) ended = true; }
        continue;
      }
      if (depth === 1 && c === 58) { at = pos + 1; key = await file.slice(...(key || bad())).text(); continue; }   // :
      if (depth === 1 && c === 91 && LATER.some(l => key === `"${l}"`)) { list = lists[key.slice(1, -1)] = []; depth = 2; at = pos + 1; item = false; continue; }   // [
      if (depth === 2 && list) item = true;
      if (c === 34) { inStr = true; esc = false; if (depth === 1 && key === null) keyAt = pos; }
      else if (c === 123 || c === 91) depth++;
    }
  }
  if (!ended) bad();
  const data = {};
  for (const [k, span, l] of spans) {
    if (l) continue;
    try { data[JSON.parse(k)] = JSON.parse(await file.slice(...span).text()); } catch (e) { bad(); }
  }
  return Object.assign(data, lists);
}

// Adds books that aren't on the shelf yet (one in the Trash comes back with its stored content and state). For books
// already there, adds the backup's highlights whose ids are missing and leaves everything else alone.
// metaFor(doc, state) builds the shelf entry, so it always matches the content.
// shelves: this shelf's current list. The backup's shelves missing by id go on top, as a new shelf does. A shelf never arranged (no
// list in settings:app) takes the backup's names and order instead, plus those of its own shelves that hold books
// (so a starting shelf deleted in the backup stays deleted). → res.shelves when the stored list changed.
// The backup's study log joins this one (mergeLog: per day, the larger counts). → res.studyLog when it changed.
// All of them land in settings:app in one write.
// data: a parsed backup, or what readBackup returns, whose books and moments are read from the file one at a time.
// opts.res: the result object to fill, so a caller still has what was restored when this throws. opts.onProgress({phase,
// i, n, title}) is awaited before each book ('books': i of n valid books, 0-based, its title) and before the notes
// ('notes': words, entries); a caller that wants the page to paint returns a promise.
export async function importShelf(db, data, existing, metaFor, shelves = [], opts = {}) {
  if (!data || data.app !== 'upwind' || !Array.isArray(data.books)) throw new Error('not_backup');
  if (data.version > 1) throw new Error('newer_version');
  const have = new Set(existing.map(m => m.id));
  const res = Object.assign(opts.res || {}, { added: 0, merged: 0, highlights: 0, bookmarks: 0, pics: 0, metas: [], words: 0, entries: 0, anime: 0, moments: 0, animeIds: [] });
  const say = opts.onProgress || (() => {});
  const isBook = b => !!(b && b.doc && (b.doc.id || (b.meta && b.meta.id)) && Array.isArray(b.doc.blocks));
  res.total = data.books.filter(b => b instanceof Later || isBook(b)).length; let seen = 0;   // one still in the file counts until it is read
  if (Array.isArray(data.shelves) || data.studyLog || Array.isArray(data.bookplates)) {
    const set = (await db.get('settings:app')) || {}, mine = Array.isArray(set.shelves);
    let plateList = null;
    if (Array.isArray(data.shelves)) {
      const theirs = data.shelves.filter(s => s && s.id && s.name).map(({ id, name, score }) => ({ id, name, ...(validScore(score) ? { score } : {}) }));
      const [a, b] = mine ? [set.shelves, theirs] : [theirs, shelves.filter(s => existing.some(m => m.shelf === s.id))];
      const add = b.filter(s => !a.some(x => x.id === s.id));
      if (!mine || add.length) res.shelves = mine ? [...add, ...a] : [...a, ...add];
    }
    const log = mergeLog(set.studyLog, data.studyLog);
    if (log) res.studyLog = log;
    if (Array.isArray(data.bookplates)) {
      const { refs: mine, moved } = await plateRecords(db, set.bookplates), all = [...mine], added = [];
      for (const p of validPlates(data.bookplates)) if (!all.some(x => x.id === p.id) && all.length < BOOKPLATE_MAX && p.src.length <= PLATE_BYTES) { all.push({ id: p.id, added: p.added }); added.push(p); }
      for (const p of added) await db.put('plate:' + p.id, { id: p.id, src: p.src });   // pictures first, the list after
      if (added.length) res.bookplates = all.map(x => { const p = added.find(q => q.id === x.id); return p ? { ...x, src: p.src } : x; });
      if (added.length || moved) plateList = all;   // inline plates found in the stored list are records now
    }
    if (res.shelves || log || plateList) await db.put('settings:app', { ...set, ...(res.shelves ? { shelves: res.shelves } : {}), ...(log ? { studyLog: log } : {}), ...(plateList ? { bookplates: plateList } : {}) });
  }
  for (const x of data.books) {
    if (x instanceof Later) { res.at = 'unreadable'; res.seen = seen + 1; }   // what the message says if reading it throws
    const b = await now(x);
    if (!isBook(b)) { if (x instanceof Later) res.total--; continue; }
    const id = b.doc.id || b.meta.id;
    res.at = b.doc.title || ''; res.seen = ++seen; await say({ phase: 'books', i: seen - 1, n: res.total, title: res.at });
    if (!have.has(id)) {
      // Not on the shelf. A book in the Trash (only its shelf entry is gone) keeps its stored content and state, which
      // may be newer than the backup's, and gains the backup's highlights missing by id; its content isn't written again.
      const kept = await db.get('state:' + id);let stored = kept && await db.get('doc:' + id);
      if (stored && stored.slim && !b.doc.slim) { stored = { ...b.doc, id, blocks: b.doc.blocks.map(rubyBlock) }; await db.put('doc:' + id, stored, { lean: true }); }   // only its marked pages were kept: the file has them all
      let doc, state;
      if (stored) {
        doc = stored; state = { ...kept, hl: kept.hl || [] };
        const ids = new Set(state.hl.map(h => h.id)), extra = ((b.state && b.state.hl) || []).filter(h => h && h.id && !ids.has(h.id));
        const moreBm = newBookmarks(state.bm, validBookmarks(b.state && b.state.bm));
        for (const h of extra) await db.markSet(id, 'hl', h);   // each mark on its own: nothing already stored is rewritten
        for (const x of moreBm) await db.markSet(id, 'bm', x);
        for (const x of await restorePics(db, b, state.pc)) await db.markSet(id, 'pc', x);
        if (extra.length) state.hl = state.hl.concat(extra);
        if (moreBm.length) state.bm = (state.bm || []).concat(moreBm);
      } else {
        doc = { ...b.doc, id, blocks: b.doc.blocks.map(rubyBlock) }; state = { hl: [], pos: 0, maxP: 0, done: [], ...(b.state || {}) };
        if (state.bm) state.bm = validBookmarks(state.bm);
        delete state.pc; const pc = await restorePics(db, b); if (pc.length) state.pc = pc;
        await db.put('doc:' + id, doc, { lean: true }); await db.put('state:' + id, state);
      }
      const meta = metaFor(doc, state); await db.put('meta:' + id, meta);
      have.add(id); res.metas.push(meta); res.added++;
      continue;
    }
    const incoming = (b.state && b.state.hl) || [], marks = validBookmarks(b.state && b.state.bm);
    const mayPics = validPics(b.state && b.state.pc).length > 0;
    if (!incoming.length && !marks.length && !mayPics) continue;
    const state = (await db.get('state:' + id)) || { hl: [], pos: 0, maxP: 0, done: [] };
    const ids = new Set((state.hl || []).map(h => h.id));
    const extra = incoming.filter(h => h && h.id && !ids.has(h.id)), moreBm = newBookmarks(state.bm, marks);
    if (!extra.length && !moreBm.length && !mayPics) continue;
    state.hl = (state.hl || []).concat(extra);
    if (moreBm.length) state.bm = (state.bm || []).concat(moreBm);
    const doc = await db.get('doc:' + id); if (!doc) continue;
    const pc = mayPics ? await restorePics(db, b, state.pc) : [];
    if (!extra.length && !moreBm.length && !pc.length) continue;
    for (const x of pc) await db.markSet(id, 'pc', x);
    for (const h of extra) await db.markSet(id, 'hl', h);   // the backup's marks, each added on its own
    for (const x of moreBm) await db.markSet(id, 'bm', x);
    const meta = metaFor(doc, state); await db.put('meta:' + id, meta);
    res.metas.push(meta); res.merged++; res.highlights += extra.length; res.bookmarks += moreBm.length; res.pics += pc.length;
  }
  // furigana: readings for lesson chapters already on the shelf, [{ id, title, blocks: { block id: text with {漢字|かんじ} } }], from a file
  // made for it. They go into the book's state (furi), never into its text, so highlights and the place stay. The chapter is the
  // one with that id (its build number aside), title, or (renamed since) first word and chapter number, and with at least one line of the file in it; a line must match a block's text exactly (the named block's, else any
  // other's), or it is left out and counted. → res.furi (chapters), furiLines (lines with new readings), furiLeft (lines that
  // matched nothing), furiNot (titles not on the shelf or not readable now)
  Object.assign(res, { furi: 0, furiLines: 0, furiLeft: 0, furiNot: [] });
  const shelf = [...existing, ...res.metas.filter(m => !existing.some(x => x.id === m.id))];
  for (const f of Array.isArray(data.furigana) ? data.furigana : []) {
    if (!f || !f.blocks || typeof f.blocks !== 'object') continue;
    const key = t => { const n = /\b(\d{1,4}(?:\.\d{1,2})?)[.):]\s+\S/.exec(t || ''); return n ? /^\S*/.exec(t)[0].toLowerCase() + ' ' + +n[1] : null; }, k = key(f.title), stem = i => String(i).replace(/(c\d+)-\d+$/, '$1');   // a rebuilt chapter's id ends in another number
    const may = [x => x.id === f.id, x => stem(x.id) === stem(f.id), x => x.title === f.title, x => k && !x.words && key(x.title) === k].flatMap(is => shelf.filter(is));
    const lines = new Set(Object.values(f.blocks).map(t => typeof t === 'string' ? rubyBlock({ t: 'p', text: t }).text : null));
    let m = null, doc = null;
    for (const x of new Set(may)) { doc = await db.get('doc:' + x.id, { keep: false }); if (doc && doc.blocks.some(b => b.text && lines.has(b.text))) { m = x; break; } doc = null; }   // one chapter in memory at a time
    if (!doc) { res.furiNot.push(f.title || 'Untitled'); continue; }
    const st = (await db.get('state:' + m.id)) || {}, had = st.furi || {}, add = {}, byId = new Map(doc.blocks.map(b => [b.id, b]));
    for (const [bid, text] of Object.entries(f.blocks)) {
      const r = typeof text === 'string' ? rubyBlock({ t: 'p', text }) : null;
      if (!r || !r.ruby) { res.furiLeft++; continue; }
      const own = byId.get(bid), to = own && own.text === r.text ? [own] : doc.blocks.filter(b => b.text === r.text && !Object.hasOwn(f.blocks, b.id));
      if (!to.length) res.furiLeft++;
      for (const b of to) if (b.t !== 'code' && rubyOf(b, { [b.id]: text }).length && had[b.id] !== text) add[b.id] = text;
    }
    const n = Object.keys(add).length;
    if (n) { await db.putFields(m.id, { furi: { ...had, ...add } }); res.furi++; res.furiLines += n; }
  }
  res.at = null; await say({ phase: 'notes', i: res.total, n: res.total });
  // words: add missing ones; for words already saved, add examples they don't have (same book, block and place), a
  // missing meaning, and missing synonyms, antonyms and dictionary examples (mergeExtras); the rest stays.
  // Fact cards (kind 'fact', no term) are stored with the words: added when missing, else left alone.
  // Pictures from an older backup (`pics`, since removed) aren't restored, and a word written here loses its own.
  for (const raw of Array.isArray(data.words) ? data.words : []) {
    if (!raw || !raw.id || !(raw.term || raw.kind === 'fact')) continue;
    const { pics, ...w } = raw;
    const have = await db.get('word:' + w.id);
    if (!have) { await db.put('word:' + w.id, w); res.words++; continue; }
    const key = x => [x.bookId, x.pid, x.ws].join('|'), seen = new Set((have.examples || []).map(key));
    const extra = (w.examples || []).filter(x => !seen.has(key(x))), def = !have.def && w.def, more = mergeExtras(have, w);
    if (!extra.length && !def && !more) continue;
    const out = { ...(more || have) };
    delete out.pics;
    if (extra.length) out.examples = [...(have.examples || []), ...extra];
    if (def) out.def = w.def;
    await db.put('word:' + w.id, out); res.words++;
  }
  // entries: added when missing; one on both sides keeps the newer `up`, so an old backup never undoes newer edits.
  // Malformed ones are skipped: id not a non-empty string without '/' (a Firestore path separator), blank or non-string
  // text, date not YYYY-MM-DD (the app sorts by it), added not a number. A missing or non-numeric `up` becomes `added`.
  for (const e of Array.isArray(data.entries) ? data.entries : []) {
    if (!e || typeof e.id !== 'string' || !e.id || e.id.includes('/') || typeof e.text !== 'string' || !e.text.trim()) continue;
    if (typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !Number.isFinite(e.added)) continue;
    const up = Number.isFinite(e.up) ? e.up : e.added;
    const have = await db.get('entry:' + e.id);
    if (have && (have.up || 0) >= up) continue;
    await db.put('entry:' + e.id, { ...e, up }); res.entries++;
  }
  // anime: added when missing; one on both sides keeps the newer `up`. A moment's picture (a record of its own) is added
  // when missing, before the show that names it. Malformed ones are skipped (see validAnime, validMoment).
  for (const x of Array.isArray(data.moments) ? data.moments : []) {
    const m = await now(x);
    if (!validMoment(m) || await db.get('moment:' + m.id)) continue;
    await db.put('moment:' + m.id, m); res.moments++;
  }
  for (const a of Array.isArray(data.anime) ? data.anime : []) {
    if (!validAnime(a)) continue;
    const up = Number.isFinite(a.up) ? a.up : (Number.isFinite(a.added) ? a.added : 0), have = await db.get('anime:' + a.id);
    if (have && (have.up || 0) >= up) continue;
    await db.put('anime:' + a.id, { ...a, up }); res.anime++; res.animeIds.push(a.id);
  }
  return res;
}
// A moment's small copy (`momentthumb:<id>`, {id, animeId, src}): same checks, under THUMB_BYTES. Not in backups (made again when missing).
export const THUMB_BYTES = 100 * 1024;
// A show: an id without '/' and a title. A moment's picture: an id, the show's id and a JPEG or PNG data URL under 1 MiB.
export const MOMENT_BYTES = 1000 * 1024;
export const validAnime = a => !!a && typeof a.id === 'string' && !!a.id && !a.id.includes('/') && typeof a.title === 'string' && !!a.title.trim();
export const validMoment = m => !!m && typeof m.id === 'string' && !!m.id && !m.id.includes('/') && typeof m.animeId === 'string' && !!m.animeId && typeof m.src === 'string' && /^data:image\//.test(m.src) && m.src.length <= MOMENT_BYTES;

// Clears this device's downloaded copy of the account (Firestore's offline cache), never an unsynced change.
// Needs a connection; the app's own queue is flushed, then Firestore's pending writes must reach the server within
// `wait` ms. `reach` then asks the server for something: when it can't answer (Firebase's daily limit is used up), the shelf could
// not load again, so nothing is cleared. Then the instance is terminated and its IndexedDB cache cleared; `after` (device caches that rebuild
// themselves) runs last. → {ok:true} or {ok:false, why}: 'offline', 'pending' (writes not confirmed in time), 'server' (no answer to `reach`),
// 'tabs' (another tab holds the cache: Firestore refuses with failed-precondition), 'error'. A failure after
// 'terminate' leaves the instance dead (`dead: true`): the page must reload before it can write again.
export async function clearDeviceCopy({ db, F, flush = async () => {}, online = () => true, reach = async () => {}, wait = 15000, after = async () => {} }) {
  if (!online()) return { ok: false, why: 'offline' };
  const inTime = async f => { let timer; try { await Promise.race([f(), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), wait); })]); return true; } catch (e) { return false; } finally { clearTimeout(timer); } };
  if (!await inTime(async () => { await flush(); await F.waitForPendingWrites(db); })) return { ok: false, why: 'pending' };
  if (!await inTime(reach)) return { ok: false, why: 'server' };
  try { await F.terminate(db); } catch (e) { return { ok: false, why: 'error', error: e }; }
  try { await F.clearIndexedDbPersistence(db); } catch (e) {
    return { ok: false, why: e && e.code === 'failed-precondition' ? 'tabs' : 'error', error: e, dead: true };
  }
  try { await after(); } catch (e) {}
  return { ok: true };
}
export const validMomentThumb = m => !!m && typeof m.id === 'string' && !!m.id && !m.id.includes('/') && typeof m.src === 'string' && /^data:image\//.test(m.src) && m.src.length <= THUMB_BYTES;
