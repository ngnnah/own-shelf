// Storage adapters. Both expose the same small key/value API the app uses:
//   get(key), put(key, value), del(key), all(prefix), watchMeta(cb, onErr), flush()
// A book's reading state ("state:<id>") has more: each highlight and each bookmark is its own entry, added, changed or
// removed on its own, so no device's save can erase another's marks (HANDOFF.md, "How marks are stored"):
//   markSet(id, kind, mark), markDel(id, kind, markId)    kind: 'hl' or 'bm'
//   putFields(id, fields)                                  the plain fields only (pos, maxP, readMs, done, finished, shelf, opened)
//   openState(id, cb, onErr) → Promise<{ state, close }>   the state now, then cb(state) on every change, this device's own
//                                                          writes included (the cloud's snapshot is the truth)
// get('state:<id>') returns { …plain fields, hl: [...], bm: [...] }; put('state:<id>', state) adds a whole state (a new
// book, a restore): it sets every mark and field it holds and removes nothing.
// watchMeta calls cb(list) at least once with the current shelf, then again on remote changes.
// Keys: "meta:<id>" (shelf entry), "doc:<id>" (book content), "state:<id>" (highlights,
// position), "settings:app", "plate:<id>" (one bookplate's picture), "trash:<id>", "word:<id>", "entry:<id>".
import { mergeExtras, mergeLog } from './vocab.js';

/* ---------------- this device only (IndexedDB) ---------------- */
const PLAIN = ['pos', 'maxP', 'readMs', 'done', 'finished', 'shelf', 'opened'];   // a state's fields besides its marks
const MARKS = ['hl', 'bm'];
const plainClone = v => v == null ? v : JSON.parse(JSON.stringify(v));
// lists by id: `next` entries replace those of the same id, the others stay in place, new ones go last
const byId = (list, next) => {
  const out = [...(list || [])];
  for (const m of next || []) { const i = out.findIndex(x => x.id === m.id); if (i >= 0) out[i] = m; else out.push(m); }
  return out;
};

export function makeLocal({ onError = () => {} } = {}) {
  let db = null;
  const mem = new Map();
  const tx = mode => db.transaction('kv', mode).objectStore('kv');
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('own-shelf-state') : null;   // tells other tabs a state changed
  if (chan && chan.unref) chan.unref();   // (Node: don't keep the process alive)
  const blank = () => ({ hl: [], pos: 0, maxP: 0, done: [] });
  // read-modify-write of one state record in one transaction; fn(current) → the record to store
  function mutate(id, fn) {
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
      if (k.startsWith('state:')) return mutate(k.slice(6), cur => {   // a whole state adds to what is there
        const out = { ...(cur || {}), ...v, hl: byId(cur && cur.hl, v.hl), bm: byId(cur && cur.bm, v.bm) };
        if (!v.bm && !(cur && cur.bm)) delete out.bm;
        return out;
      });
      mem.set(k, v); if (!db) return; try { await req(tx('readwrite').put(v, k)); } catch (e) { onError(e); }
    },
    async del(k) { mem.delete(k); if (!db) return; try { await req(tx('readwrite').delete(k)); } catch (e) {} },
    async all(prefix) {
      if (!db) return [...mem].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
      try { return await req(tx('readonly').getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))); } catch (e) { return []; }
    },
    // Each mark operation and each plain-field write reads and writes its record inside one transaction, so two tabs
    // can't overwrite each other. The transaction starts before the first await: a caller that doesn't wait is still ordered.
    markSet(id, kind, m) { return mutate(id, st => ({ ...st, [kind]: byId(st[kind], [plainClone(m)]) })); },
    markDel(id, kind, mid) { return mutate(id, st => ({ ...st, [kind]: (st[kind] || []).filter(x => x.id !== mid) })); },
    putFields(id, f) {
      return mutate(id, st => {
        const out = { ...st };
        for (const [k, v] of Object.entries(f)) if (PLAIN.includes(k)) out[k] = k === 'done' ? [...new Set([...(st.done || []), ...(v || [])])] : v;
        return out;
      });
    },
    async openState(id, cb) {
      const state = await api.get('state:' + id);
      const on = e => { if (e.data && e.data.id === id) api.get('state:' + id).then(s => s && cb(s)).catch(() => {}); };
      if (chan) chan.addEventListener('message', on);
      return { state, close() { if (chan) chan.removeEventListener('message', on); } };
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
//   state/{id}                the book's reading state. Highlights are the map hlm and bookmarks the map bmm, each mark an
//                             entry under its id; plain fields pos, maxP, readMs, done, finished, shelf, opened. Older
//                             records hold the arrays hl and bm instead; they are read, and moved into the maps once
//   settings/app              app settings that follow you between devices (helper URL, colour meanings, shelves,
//                             the study log, the bookplate list [{ id, added }])
//   plates/{id}               one bookplate's picture, { id, src } (src a data URL, under PLATE_BYTES); read cache-first
//   trash/{id}                deleted books, highlights and notes, kept 30 days (the app purges them)
//   words/{id}                saved vocabulary with example sentences and a flashcard schedule (see vocab.js)
//   entries/{id}              the commonplace book: { id, text, date, added, up }, one note, lesson or journal entry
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

// fs: the firebase-firestore module namespace (injected so this can be tested without Firebase)
export function makeCloud(fs, db, uid, { onError = () => {}, delay = 2500 } = {}) {
  const base = ['users', uid];
  const ref = (...p) => fs.doc(db, ...base, ...p);
  const col = (...p) => fs.collection(db, ...base, ...p);
  const split = k => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)]; };
  const plain = v => v == null ? v : JSON.parse(JSON.stringify(v)); // drops undefined, keeps Firestore happy
  const COLL = { meta: 'meta', state: 'state', settings: 'settings', trash: 'trash', word: 'words', entry: 'entries', plate: 'plates' };   // key kind → collection
  const LISTED = { meta: 'meta', trash: 'trash', word: 'words', entry: 'entries' };   // key kinds that all(prefix) can list
  const pathFor = (kind, id) => COLL[kind] ? [COLL[kind], id] : null;

  // Read the server copy when it answers quickly, otherwise the offline cache.
  async function fresh(r, ms = 2500) {
    let timer;
    const cache = () => fs.getDocFromCache(r).catch(() => null);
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
  async function chunkDocs(id) {
    let snap = null;
    try { snap = await fs.getDocsFromCache(col('books', id, 'chunks')); } catch (e) {}
    if (!snap || snap.empty) snap = await fs.getDocs(col('books', id, 'chunks'));
    return snap;
  }

  // Coalesce frequent writes (the reading position and the other plain fields of a state) so a long reading session costs a
  // handful of writes instead of hundreds. A mark is never coalesced: each is its own write (markSet, markDel).
  const pending = new Map(); let timer = null;
  const write = (p, v, o) => (o ? fs.setDoc(ref(...p), plain(v), o) : fs.setDoc(ref(...p), plain(v))).catch(onError);
  // the plain fields of a state as a merge write: `done` only ever grows, so it goes as an arrayUnion
  const fieldWrite = (id, f) => {
    const { done, ...rest } = plain(f), data = { ...rest };
    if (done && done.length) data.done = fs.arrayUnion(...done);
    return Object.keys(data).length ? fs.setDoc(ref('state', id), data, { merge: true }).catch(onError) : Promise.resolve();
  };
  function flush() {
    clearTimeout(timer); timer = null;
    const jobs = [...pending.entries()].map(([k, { p, v, fields }]) => fields ? fieldWrite(p[1], v) : write(p, v));
    pending.clear();
    return Promise.all(jobs);
  }

  // A state record: marks from the maps, plus the legacy arrays (the map wins on the same id). A record that still holds
  // the arrays is remembered, so that this device moves it into the maps before its first mark operation on that book.
  const MAPF = { hl: 'hlm', bm: 'bmm' };
  const legacy = new Map();   // book id → { hl, bm, in: { hl: Set of ids in the map, bm } } for a record seen with arrays
  const marksOf = (arr, map) => {
    const out = new Map();
    for (const m of Array.isArray(arr) ? arr : []) if (m && typeof m.id === 'string' && m.id) out.set(m.id, m);
    const ids = Object.keys(map || {}).filter(i => map[i]).sort();
    for (const i of ids) out.set(i, map[i]);
    return [...out.values()];
  };
  function assemble(id, d) {
    if (!d) { legacy.delete(id); return undefined; }
    const { hlm, bmm, hl, bm, ...rest } = d;
    if (Array.isArray(hl) || Array.isArray(bm)) legacy.set(id, { hl: Array.isArray(hl) ? hl : null, bm: Array.isArray(bm) ? bm : null, in: { hl: new Set(Object.keys(hlm || {})), bm: new Set(Object.keys(bmm || {})) } });
    else legacy.delete(id);
    return { ...rest, hl: marksOf(hl, hlm), bm: marksOf(bm, bmm) };
  }
  // One write: the legacy marks the maps don't hold go into the maps, the arrays are deleted. Before any mark operation,
  // so the operation after it (a removal of a legacy mark, say) lands on the maps.
  function migrate(id) {
    const L = legacy.get(id); if (!L) return;
    legacy.delete(id);
    const data = {}, fields = [];
    for (const kind of MARKS) {
      if (!L[kind]) continue;
      for (const m of L[kind]) {
        if (!m || typeof m.id !== 'string' || !m.id || L.in[kind].has(m.id)) continue;
        (data[MAPF[kind]] ||= {})[m.id] = plain(m); fields.push(new fs.FieldPath(MAPF[kind], m.id));
      }
      data[kind] = fs.deleteField(); fields.push(new fs.FieldPath(kind));
    }
    if (fields.length) fs.setDoc(ref('state', id), data, { mergeFields: fields }).catch(onError);
  }
  // the states being watched, each with its newest snapshot, which get() answers from without a read
  const watched = new Map();

  return {
    kind: 'cloud', uid,
    async open() {},
    async get(k) {
      const [kind, id] = split(k);
      if (kind === 'state') {
        const w = watched.get(id);
        let st;
        if (w && w.last !== undefined) st = w.last;
        else { const s = await fresh(ref('state', id)); st = s && s.exists() ? assemble(id, s.data()) : undefined; }
        const q = pending.get(k);
        return q ? { ...(st || { hl: [], bm: [] }), ...plain(q.v) } : plain(st);
      }
      if (pending.has(k)) return plain(pending.get(k).v);
      if (kind === 'doc') {
        const h = await cacheFirst(ref('books', id));
        if (!h || !h.exists()) return undefined;
        const head = h.data();
        const snap = await chunkDocs(id);
        const parts = snap.docs.map(d => d.data()).sort((a, b) => a.i - b.i);
        if (parts.length < (head.nChunks || 0)) {
          const s2 = await fs.getDocs(col('books', id, 'chunks'));
          parts.splice(0, parts.length, ...s2.docs.map(d => d.data()).sort((a, b) => a.i - b.i));
        }
        const { nChunks, ...rest } = head;
        return { ...rest, blocks: parts.slice(0, nChunks || parts.length).flatMap(p => p.blocks || []) };
      }
      const p = pathFor(kind, id); if (!p) return undefined;
      const s = kind === 'plate' ? await cacheFirst(ref(...p)) : await fresh(ref(...p));
      return s && s.exists() ? s.data() : undefined;
    },
    async put(k, v) {
      const [kind, id] = split(k);
      if (kind === 'state') {   // a whole state adds to what is there: a merge write of its fields, each mark an entry of its own
        const { hl, bm, ...rest } = plain(v), data = {}, fields = [];
        for (const [f, x] of Object.entries(rest)) { data[f] = x; fields.push(new fs.FieldPath(f)); }
        for (const [kd, list] of [['hl', hl], ['bm', bm]]) for (const m of list || []) if (m && typeof m.id === 'string' && m.id) { (data[MAPF[kd]] ||= {})[m.id] = m; fields.push(new fs.FieldPath(MAPF[kd], m.id)); }
        migrate(id);
        if (fields.length) fs.setDoc(ref('state', id), data, { mergeFields: fields }).catch(onError);
        return;
      }
      if (kind === 'doc') {
        const { blocks = [], ...head } = plain(v);
        const parts = chunkBlocks(blocks);
        // chunks first, header last: a header always points at chunks that exist
        parts.forEach((b, i) => fs.setDoc(ref('books', id, 'chunks', String(i)), { i, blocks: b }).catch(onError));
        fs.setDoc(ref('books', id), { ...head, nChunks: parts.length }).catch(onError);
        // remove leftovers from an older, longer version
        fs.getDocsFromCache(col('books', id, 'chunks')).then(s => s.docs.forEach(d => {
          if (+d.id >= parts.length) fs.deleteDoc(d.ref).catch(onError);
        })).catch(() => {});
        return;
      }
      const p = pathFor(kind, id); if (!p) return;
      if (kind === 'settings' || kind === 'trash' || kind === 'plate') { write(p, v); return; }   // rare: write straight away (the SDK sends writes in order, so a plate lands before the list that names it)
      pending.set(k, { p, v: plain(v) });
      if (!timer) timer = setTimeout(flush, delay);
    },
    // One mark, added or changed: exactly that entry of the map is replaced (mergeFields, not merge: a plain merge would
    // merge the entry into the old one, and a note deleted since would survive). No read first; the SDK queues it offline.
    markSet(id, kind, m) {
      migrate(id);
      fs.setDoc(ref('state', id), { [MAPF[kind]]: { [m.id]: plain(m) } }, { mergeFields: [new fs.FieldPath(MAPF[kind], m.id)] }).catch(onError);
      return Promise.resolve();   // never wait for the server: offline, the SDK queues the write
    },
    // One mark removed: its entry only. merge:true creates the document when it isn't there yet.
    markDel(id, kind, mid) {
      migrate(id);
      fs.setDoc(ref('state', id), { [MAPF[kind]]: { [mid]: fs.deleteField() } }, { merge: true }).catch(onError);
      return Promise.resolve();
    },
    // The plain fields of a state: coalesced, then one merge write of only those fields
    putFields(id, f) {
      const k = 'state:' + id, cur = pending.get(k) || { p: ['state', id], v: {}, fields: true };
      for (const [x, v] of Object.entries(f)) if (PLAIN.includes(x)) cur.v[x] = x === 'done' ? [...new Set([...(cur.v.done || []), ...(v || [])])] : v;
      pending.set(k, cur);
      if (!timer) timer = setTimeout(flush, delay);
      return Promise.resolve();
    },
    // The state now and every change after it. One listener, and its first snapshot is the read that opens the book
    // (the cache's, if the server doesn't answer in 2.5 s). Snapshots include this device's own pending writes, so each one
    // is the truth: callers draw their marks from it, with no base and no merge.
    openState(id, cb, onErr = onError) {
      return new Promise(resolve => {
        let first = true, tm;
        const w = { last: undefined };
        const handle = { close() { unsub(); watched.delete(id); } };
        const settle = st => { if (!first) return false; first = false; clearTimeout(tm); resolve({ state: plain(st), close: handle.close }); return true; };
        const unsub = fs.onSnapshot(ref('state', id), s => {
          const st = assemble(id, s.exists() ? s.data() : undefined);
          w.last = st;
          if (!settle(st)) cb(st, { fromCache: !!(s.metadata && s.metadata.fromCache) });
          if (!(s.metadata && s.metadata.fromCache) && legacy.has(id)) migrate(id);   // the first time this device opens the book from the server
        }, e => { onErr(e); if (first) { first = false; clearTimeout(tm); fs.getDocFromCache(ref('state', id)).then(s => resolve({ state: s.exists() ? plain(assemble(id, s.data())) : undefined, close: handle.close }), () => resolve({ state: undefined, close: handle.close })); } });
        watched.set(id, w);
        tm = setTimeout(async () => {
          if (!first) return;
          const s = await fs.getDocFromCache(ref('state', id)).catch(() => null);
          if (!first) return;
          first = false; resolve({ state: s && s.exists() ? plain(assemble(id, s.data())) : undefined, close: handle.close });
        }, 2500);
      });
    },
    async del(k) {
      const [kind, id] = split(k);
      pending.delete(k);
      if (kind === 'state') legacy.delete(id);
      if (kind === 'doc') {
        try { const s = await fs.getDocs(col('books', id, 'chunks')); s.docs.forEach(d => fs.deleteDoc(d.ref).catch(onError)); } catch (e) {}
        fs.deleteDoc(ref('books', id)).catch(onError);
        return;
      }
      const p = pathFor(kind, id); if (p) fs.deleteDoc(ref(...p)).catch(onError);
    },
    async all(prefix) {
      const name = LISTED[prefix.replace(/:$/, '')];
      if (!name) return [];
      let s = null;
      try { s = await fs.getDocs(col(name)); } catch (e) { try { s = await fs.getDocsFromCache(col(name)); } catch (e2) {} }
      const list = s ? s.docs.map(d => d.data()) : [];
      // include queued writes (meta is coalesced) so callers see what they just put
      pending.forEach((job, key) => { if (key.startsWith(prefix)) { const i = list.findIndex(x => x.id === job.v.id); if (i >= 0) list[i] = job.v; else list.push(job.v); } });
      return list;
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
// Format: { app: 'upwind', version: 1, exported, books: [{ meta, doc, state }], words, entries, shelves, studyLog }.
// The artifact's "Back up shelf" button writes the same format, without words, entries, shelves and studyLog.
// entries: the commonplace book's entries (entry:<id>); an older backup has none.
// shelves: the shelf list ([{ id, name }] in order); each book's shelf id is in its state (state.shelf).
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
export async function exportShelf(db, metas, shelves, studyLog, bookplates) {
  metas = metas || await db.all('meta:');
  const books = [];
  for (const meta of metas) {
    const [doc, state] = await Promise.all([db.get('doc:' + meta.id), db.get('state:' + meta.id)]);
    if (doc) books.push({ meta, doc, state: state || null });
  }
  const words = await db.all('word:'), entries = await db.all('entry:');
  return { app: 'upwind', version: 1, exported: new Date().toISOString(), books, words, entries, ...(shelves ? { shelves } : {}), ...(studyLog ? { studyLog } : {}), ...(bookplates && bookplates.length ? { bookplates } : {}) };
}

// Adds books that aren't on the shelf yet (one in the Trash comes back with its stored content and state). For books
// already there, adds the backup's highlights whose ids are missing and leaves everything else alone.
// metaFor(doc, state) builds the shelf entry, so it always matches the content.
// shelves: this shelf's current list. The backup's shelves missing by id join its end. A shelf never arranged (no
// list in settings:app) takes the backup's names and order instead, plus those of its own shelves that hold books
// (so a starting shelf deleted in the backup stays deleted). → res.shelves when the stored list changed.
// The backup's study log joins this one (mergeLog: per day, the larger counts). → res.studyLog when it changed.
// All of them land in settings:app in one write.
export async function importShelf(db, data, existing, metaFor, shelves = []) {
  if (!data || data.app !== 'upwind' || !Array.isArray(data.books)) throw new Error('not_backup');
  if (data.version > 1) throw new Error('newer_version');
  const have = new Set(existing.map(m => m.id));
  const res = { added: 0, merged: 0, highlights: 0, bookmarks: 0, metas: [], words: 0, entries: 0 };
  if (Array.isArray(data.shelves) || data.studyLog || Array.isArray(data.bookplates)) {
    const set = (await db.get('settings:app')) || {}, mine = Array.isArray(set.shelves);
    let plateList = null;
    if (Array.isArray(data.shelves)) {
      const theirs = data.shelves.filter(s => s && s.id && s.name).map(({ id, name }) => ({ id, name }));
      const [a, b] = mine ? [set.shelves, theirs] : [theirs, shelves.filter(s => existing.some(m => m.shelf === s.id))];
      const add = b.filter(s => !a.some(x => x.id === s.id));
      if (!mine || add.length) res.shelves = [...a, ...add];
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
  for (const b of data.books) {
    const id = b && b.doc && (b.doc.id || (b.meta && b.meta.id));
    if (!id || !Array.isArray(b.doc.blocks)) continue;
    if (!have.has(id)) {
      // Not on the shelf. A book in the Trash (only its shelf entry is gone) keeps its stored content and state, which
      // may be newer than the backup's, and gains the backup's highlights missing by id; its content isn't written again.
      const kept = await db.get('state:' + id), stored = kept && await db.get('doc:' + id);
      let doc, state;
      if (stored) {
        doc = stored; state = { ...kept, hl: kept.hl || [] };
        const ids = new Set(state.hl.map(h => h.id)), extra = ((b.state && b.state.hl) || []).filter(h => h && h.id && !ids.has(h.id));
        const moreBm = newBookmarks(state.bm, validBookmarks(b.state && b.state.bm));
        for (const h of extra) await db.markSet(id, 'hl', h);   // each mark on its own: nothing already stored is rewritten
        for (const x of moreBm) await db.markSet(id, 'bm', x);
        if (extra.length) state.hl = state.hl.concat(extra);
        if (moreBm.length) state.bm = (state.bm || []).concat(moreBm);
      } else {
        doc = { ...b.doc, id }; state = { hl: [], pos: 0, maxP: 0, done: [], ...(b.state || {}) };
        if (state.bm) state.bm = validBookmarks(state.bm);
        await db.put('doc:' + id, doc); await db.put('state:' + id, state);
      }
      const meta = metaFor(doc, state); await db.put('meta:' + id, meta);
      have.add(id); res.metas.push(meta); res.added++;
      continue;
    }
    const incoming = (b.state && b.state.hl) || [], marks = validBookmarks(b.state && b.state.bm);
    if (!incoming.length && !marks.length) continue;
    const state = (await db.get('state:' + id)) || { hl: [], pos: 0, maxP: 0, done: [] };
    const ids = new Set((state.hl || []).map(h => h.id));
    const extra = incoming.filter(h => h && h.id && !ids.has(h.id)), moreBm = newBookmarks(state.bm, marks);
    if (!extra.length && !moreBm.length) continue;
    state.hl = (state.hl || []).concat(extra);
    if (moreBm.length) state.bm = (state.bm || []).concat(moreBm);
    const doc = await db.get('doc:' + id); if (!doc) continue;
    for (const h of extra) await db.markSet(id, 'hl', h);   // the backup's marks, each added on its own
    for (const x of moreBm) await db.markSet(id, 'bm', x);
    const meta = metaFor(doc, state); await db.put('meta:' + id, meta);
    res.metas.push(meta); res.merged++; res.highlights += extra.length; res.bookmarks += moreBm.length;
  }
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
  return res;
}
