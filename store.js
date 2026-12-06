// Storage adapters. Both expose the same small key/value API the app uses:
//   get(key), put(key, value), del(key), all(prefix), watchMeta(cb, onErr), watchState(id, cb, onErr), flush()
// watchMeta calls cb(list) at least once with the current shelf, then again on remote changes.
// Keys: "meta:<id>" (shelf entry), "doc:<id>" (book content), "state:<id>" (highlights,
// position), "settings:app", "plate:<id>" (one bookplate's picture), "trash:<id>", "word:<id>", "entry:<id>".
import { mergeExtras, mergeLog } from './vocab.js';

/* ---------------- this device only (IndexedDB) ---------------- */
export function makeLocal({ onError = () => {} } = {}) {
  let db = null;
  const mem = new Map();
  const tx = mode => db.transaction('kv', mode).objectStore('kv');
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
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
    async get(k, opts) { if (!db) return mem.get(k); try { return await req(tx('readonly').get(k)); } catch (e) { return mem.get(k); } },
    async put(k, v) { mem.set(k, v); if (!db) return; try { await req(tx('readwrite').put(v, k)); } catch (e) { onError(e); } },
    async del(k) { mem.delete(k); if (!db) return; try { await req(tx('readwrite').delete(k)); } catch (e) {} },
    async all(prefix) {
      if (!db) return [...mem].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
      try { return await req(tx('readonly').getAll(IDBKeyRange.bound(prefix, prefix + '￿'))); } catch (e) { return []; }
    },
    watchMeta(cb) { api.all('meta:').then(list => cb(list, false)); return () => {}; },
    // the plain fields of a state, merged into the stored one (a field merge in the cloud)
    async putFields(k, fields) { api.put(k, { ...((await api.get(k)) || {}), ...fields }); },
    watchState() { return () => {}; },   // tabs in one browser merge when they save (mergeState)
    async flush() {}
  };
  return api;
}

/* ---------------- Firestore ---------------- */
// Layout under users/{uid}/:
//   meta/{id}                 shelf entry (small)
//   books/{id}                book header (everything except blocks) + nChunks
//   books/{id}/chunks/{i}     slices of the blocks array, each well under Firestore's 1 MiB doc limit
//   state/{id}                highlights, reading position, checkpoints, the book's shelf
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

  // Coalesce frequent writes (reading position, highlights) so a long reading
  // session costs a handful of writes instead of hundreds.
  const pending = new Map(); let timer = null;
  const write = (p, v) => fs.setDoc(ref(...p), plain(v)).catch(onError);
  function flush() {
    clearTimeout(timer); timer = null;
    const jobs = [...pending.values()].map(({ p, v }) => write(p, v));
    pending.clear();
    return Promise.all(jobs);
  }

  return {
    kind: 'cloud', uid,
    async open() {},
    // opts.stored: the server's copy, for the app to merge its own against (see mergeState): never this device's queued
    // write, never the offline cache (which can be older than the server's copy, and a merge would then take its missing
    // items for removals). If the server doesn't answer within opts.ms (4 s) or the SDK answers from its cache, it throws.
    async get(k, opts) {
      const [kind, id] = split(k);
      if (opts && opts.stored) {
        const p = pathFor(kind, id); if (!p) return undefined;
        let timer;
        try {
          const s = await Promise.race([fs.getDoc(ref(...p)), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('server unreachable')), opts.ms || 4000); })]);
          if (s.metadata && s.metadata.fromCache) throw new Error('server unreachable');
          return s.exists() ? s.data() : undefined;
        } finally { clearTimeout(timer); }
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
    async del(k) {
      const [kind, id] = split(k);
      pending.delete(k);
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
    // Writes only these fields of a document, leaving the rest as stored: Firestore queues it offline and applies it later
    // without touching what other devices wrote. Coalesced into this device's queued whole write of the key, if any.
    async putFields(k, fields) {
      const [kind, id] = split(k), p = pathFor(kind, id); if (!p) return;
      if (pending.has(k)) { Object.assign(pending.get(k).v, plain(fields)); return; }
      fs.setDoc(ref(...p), plain(fields), { merge: true }).catch(onError);
    },
    // live reading state of one book: cb(state) when another device writes it (not for this device's own writes or the cache)
    watchState(id, cb, onErr = onError) {
      return fs.onSnapshot(ref('state', id), s => {
        if (!s.exists() || (s.metadata && (s.metadata.fromCache || s.metadata.hasPendingWrites))) return;
        cb(s.data());
      }, onErr);
    },
    flush
  };
}

/* ---------------- merging a book's reading state ---------------- */
// A book's state is written whole, so a device holding an older copy would erase what another device added. Before a write
// the app merges its copy (local) with the latest stored one (stored), against base, the ids of hl and bm as last read
// from or written to the store: { hl: [ids], bm: [ids] }.
//   hl, bm: an item only in the store and not in base was added elsewhere: kept. One in base but gone from the store was
//     removed elsewhere: dropped. Local adds and removes win for their own items. On both sides, the newer stamp (up, else
//     at) wins, local on a tie.
//   pos, shelf and the rest: local. maxP and readMs: the larger. done: the union. finished: true if either is.
// Returns a new state; the lists keep local order, items from elsewhere after.
const stamp = x => x.up || x.at || 0;
function mergeList(baseIds, local, stored) {
  const base = new Set(baseIds || []), mine = new Map(local.map(x => [x.id, x])), theirs = new Map(stored.map(x => [x.id, x]));
  const out = [];
  for (const x of local) {
    const o = theirs.get(x.id);
    if (o) out.push(stamp(o) > stamp(x) ? o : x);
    else if (!base.has(x.id)) out.push(x);
  }
  for (const x of stored) if (!mine.has(x.id) && !base.has(x.id)) out.push(x);
  return out;
}
export function mergeState(base, local, stored, { reset = false } = {}) {   // reset: the reader reset progress on purpose (Mark as reading), so the plain fields stay local
  if (!stored) return local;
  const out = { ...stored, ...local };
  out.hl = mergeList(base && base.hl, local.hl || [], stored.hl || []);
  if (local.bm || stored.bm) out.bm = mergeList(base && base.bm, local.bm || [], stored.bm || []);
  if (reset) return out;
  out.maxP = Math.max(local.maxP || 0, stored.maxP || 0);
  out.readMs = Math.max(local.readMs || 0, stored.readMs || 0);
  out.done = [...new Set([...(local.done || []), ...(stored.done || [])])];
  out.finished = !!(local.finished || stored.finished);
  if (!out.finished) delete out.finished;
  return out;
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
        if (extra.length) state.hl = state.hl.concat(extra);
        if (moreBm.length) state.bm = (state.bm || []).concat(moreBm);
        if (extra.length || moreBm.length) await db.put('state:' + id, state);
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
    await db.put('state:' + id, state);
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
