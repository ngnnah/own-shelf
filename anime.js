// The Anime view: a list of shows watched (posters, status from Nhat's own dates, a take in picked phrases and his own
// words) and Moments, the screenshots he keeps of a show. Spec: HANDOFF "Anime". The page's logic with no DOM is in
// anime-core.js; phrases and places in anime-phrases.js; the lookup (MyAnimeList, then AniList) in anime-lookup.js,
// loaded the first time it's needed so a missing or blocked lookup never stops the view.
// Data: one record `anime:<id>` per show; each moment's picture is its own record `moment:<id>` = {id, animeId, src, at},
// and the show's record holds only the small index of them: moments [{id, cap, ep, at}] (cap and ep are edited there).
import {statusOf, STATUS_NAME, dayCount, sinceLabel, dateShort, dateLong, hasDetails, epsText, isLink, linkHref, placeName, statsLine, groupFinished, byStarted, byAdded, byFinished, matches, search, snippet, chipCounts, passes, wallOf, fromShow, withDetails, ymd, malText, scoreDue} from './anime-core.js';
import {PHRASE_GROUPS, FIRST_GROUPS, PLACES} from './anime-phrases.js';
import {MOMENT_BYTES, validMomentThumb} from './store.js';

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M12 5v14M5 12h14"/></svg>';
const XI = s => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const MCI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><rect x="8" y="8" width="8" height="8" rx="1.5" fill="currentColor"/></svg>';
const PEN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/></svg>';
const BIN = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 002 2h7a2 2 0 002-2l1-12M9 7V4h6v3"/></svg>';
const TV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M9 21h6M8 3l4 3 4-3"/></svg>';
const CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const today = () => ymd(new Date());

let ctx = null;                    // what app.js gives: db(), toast, undoOff, movedToTrash, toTrash, shrinkImage, STAR, show, goShelf
let A = new Map();                 // id → show, the account's list (kept live by watch)
let M = new Map();                 // moment id → {id, animeId, src, at}: pictures, never change once written (read only when one is opened)
let T = new Map();                 // moment id → small copy (data URL, ~320 px): what the wall and the strip show
let loaded = null, unwatch = () => {}, gen = 0;
let chip = 'all', query = '', lk = null, lkTried = false;
const LAYOUTS = [['list', 'List'], ['s', 'Grid S'], ['m', 'Grid M'], ['l', 'Grid L']];   // the layout choice, kept per device like the shelf's View (ls 'prefs'-style key)
let lay = 'm';
const S = { open: null };          // the open show page: {rec (draft), orig (JSON of what was last saved), isNew, more, fromOther: the place is what the Other box holds}
const db = () => ctx.db();
const listOf = () => [...A.values()];

/* ---------- the lookup, loaded on first use ---------- */
async function lookup() {
  if (lk || lkTried) return lk;
  lkTried = true;
  try { lk = await import('./anime-lookup.js'); } catch (e) { lk = null; }
  return lk;
}

/* ---------- loading and live updates ---------- */
export function reset() {   // the store changed (sign in or out): forget everything
  unwatch(); unwatch = () => {}; A = new Map(); mine.clear(); recovered = false; M = new Map(); T = new Map(); TQ.length = 0; TSEEN.clear(); loaded = null; gen++;
  closeLayers();
}
/* A snapshot of the list can arrive late: the SDK raises the event for a local write only once its offline store has saved the
   write, which behind the big pictures of a pick takes long, and the page has gone on meanwhile (2026-12-13: 51 pictures
   added, 17 shown). Taking it whole put an older copy of the show over the newer one, and the next picture was appended to that
   older list: the entries in between were lost, their pictures kept. `mine` holds the `up` of this device's latest save of
   each show (save() makes it rise with every save); a snapshot whose copy is older than that is that write's earlier echo, so
   the show stays as this device has it, until an echo that shows the write comes (or two minutes pass: a show deleted
   elsewhere must not stay for good). */
const mine = new Map(), STALE_MS = 120000;
function mergeSnap(list) {
  const next = new Map(list.filter(a => a && a.id).map(a => [a.id, a]));
  for (const [id, up] of mine) {
    const own = A.get(id), s = next.get(id);
    if (!own || Date.now() - up > STALE_MS) { mine.delete(id); continue; }
    if (!s || (s.up || 0) < up) next.set(id, own); else mine.delete(id);
  }
  return next;
}
function load() {
  if (!db()) return Promise.resolve();
  if (loaded) return loaded;
  const my = gen;
  loaded = new Promise(res => {
    let first = true;
    unwatch = db().watch('anime:', list => {
      if (my !== gen) return;
      A = mergeSnap(list);
      if (first) { first = false; res(); if (!UP.busy) recoverLost(); }
      else { if (visible()) render(); if (S.open) sheetSeen(); }
    }, () => { if (first) { first = false; res(); } });
  });
  return loaded;
}
const visible = () => { const e = $('#anime'); return !!e && !e.classList.contains('hidden'); };
async function getMoments(ids) {
  await Promise.all(ids.filter(id => !M.has(id)).map(async id => { try { const m = await db().get('moment:' + id); if (m) M.set(id, m); } catch (e) {} }));
}
/* Small copies: `momentthumb:<id>` = {id, animeId, src}, a record of its own (a thumb inside the moment's record would still
   download every 1280 px picture when the wall lists them). The wall lists only these; a moment without one (added before
   v49) is fetched whole once, shown from that, its small copy made and saved, one at a time, THUMB_GAP ms apart. */
const THUMB_PX = 320, THUMB_Q = .8, THUMB_GAP = 350;
const TQ = [], TSEEN = new Set(); let tBusy = false;
const thumbOf = id => T.get(id) || (M.get(id) && M.get(id).src) || '';
async function loadThumbs(ids) {   // ids: the moments on screen, or null for every one (the wall)
  try {
    if (ids) await Promise.all(ids.filter(id => !T.has(id)).map(async id => { const t = await db().get('momentthumb:' + id); if (validMomentThumb(t)) T.set(id, t.src); }));
    else {   // the wall: the small copies this device holds, then only the ones it lacks, one read each; a device with few of them (a new one) asks for the whole collection once
      const want = []; for (const a of A.values()) for (const m of a.moments || []) want.push(m.id);
      for (const t of await db().all('momentthumb:', { cached: true })) if (validMomentThumb(t)) T.set(t.id, t.src);
      const miss = want.filter(id => !T.has(id));
      if (miss.length > want.length / 2) { for (const t of await db().all('momentthumb:')) if (validMomentThumb(t)) T.set(t.id, t.src); }
      else for (let i = 0; i < miss.length; i += 8) await Promise.all(miss.slice(i, i + 8).map(async id => { const t = await db().get('momentthumb:' + id); if (validMomentThumb(t)) T.set(id, t.src); }));
    }
  } catch (e) {}
}
function paintThumb(id) {   // a tile or strip item that is on screen takes its picture as soon as there is one
  const src = thumbOf(id); if (!src) return;
  document.querySelectorAll('#anime [data-mid]').forEach(b => { if (b.dataset.mid === id) { const w = b.querySelector('.mom'); if (w && !w.querySelector('img')) w.innerHTML = `<img src="${esc(src)}" alt="">`; else if (w) w.querySelector('img').src = src; } });
}
function needThumbs(ids) { for (const id of ids) if (!T.has(id) && !TSEEN.has(id)) { TSEEN.add(id); TQ.push(id); } thumbPump(); }
async function thumbPump() {
  if (tBusy) return; tBusy = true; const g = gen;
  while (TQ.length && g === gen) {
    const id = TQ.shift();
    try {
      let m = M.get(id); if (!m) { m = await db().get('moment:' + id); if (m) M.set(id, m); }
      if (!m || g !== gen) continue;
      paintThumb(id);   // the full picture shows meanwhile, as before
      const src = await makeThumb(m.src);
      if (!src || g !== gen) continue;
      T.set(id, src); paintThumb(id);
      db().put('momentthumb:' + id, { id, animeId: m.animeId, src });
    } catch (e) {}
    await new Promise(r => setTimeout(r, THUMB_GAP));
  }
  tBusy = false;
}
async function makeThumb(src) {   // a full picture's data URL → its small copy
  try { return await ctx.shrinkImage(await (await fetch(src)).blob(), THUMB_PX, THUMB_Q); } catch (e) { return null; }
}
const save = a => { a.up = Math.max(Date.now(), (mine.get(a.id) || 0) + 1); mine.set(a.id, a.up); A.set(a.id, a); db().put('anime:' + a.id, JSON.parse(JSON.stringify(a))); };

/* ---------- posters ---------- */
// A lookup's poster is a link; kept as a small picture in the record so it shows offline. When the fetch fails (CORS,
// offline) the link stays and the page shows it with a plain <img>.
async function fetchPoster(url) {
  if (!/^https?:/.test(url || '')) return null;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
  try { const r = await fetch(url, { signal: ac.signal }); if (!r.ok) return null; return await ctx.shrinkImage(await r.blob(), 450, .8) || null; }
  catch (e) { return null; } finally { clearTimeout(t); }
}
async function keepPoster(id) {   // after a save: the poster link becomes a picture in the record, if it can
  const a = A.get(id);
  if (!a || !/^https?:/.test(a.poster || '')) return;
  const url = a.poster, src = await fetchPoster(url), now = A.get(id);
  if (!src || !now || now.poster !== url) return;
  save({ ...now, poster: src });
  if (visible()) render();
}
/* ---------- MyAnimeList's score ---------- */
// Each show with a MAL id keeps MAL's score (malScore, read at malScoreAt). While the view is open it fills in missing
// scores and refreshes week-old ones, one show at a time: Jikan first, else the show's MAL page through the link-import
// helper (ctx.fetchPage, signed in only). A show that fails is tried again on the next visit; one MAL hasn't scored yet
// stores null and is asked again in a week. The write keeps `up`: a score isn't an edit of Nhat's.
let scoring = false, scoreTried = new Set(), scoreGen = -1;
async function freshenScores() {
  if (scoring || !db()) return;
  if (scoreGen !== gen) { scoreGen = gen; scoreTried = new Set(); }
  const my = gen, due = () => listOf().find(a => scoreDue(a) && !scoreTried.has(a.id) && !(S.open && S.open.rec.id === a.id));
  if (!due()) return;
  scoring = true;
  try {
    const l = await lookup();
    if (!l || typeof l.malScore !== 'function') return;
    for (let a; my === gen && visible() && (a = due());) {
      scoreTried.add(a.id);
      const r = await l.malScore(a.mal, { fetchPage: ctx.fetchPage });
      const cur = A.get(a.id);
      if (r.error || !cur || my !== gen || (S.open && S.open.rec.id === a.id)) continue;
      const n = { ...cur, malScore: r.score, malScoreAt: Date.now() };
      A.set(n.id, n); db().put('anime:' + n.id, JSON.parse(JSON.stringify(n)));
      if (visible()) render();
      await new Promise(res => setTimeout(res, 700));   // gentle on MAL and Jikan (3 a second at most)
    }
  } finally { scoring = false; }
}
const malBadge = a => malText(a) ? `<span class="an-mal" title="MyAnimeList score">MAL ${malText(a)}</span>` : '';
const poster = (a, big) => a.poster ? `<div class="an-pos"><img src="${esc(a.poster)}" alt="" ${big ? '' : 'loading="lazy"'}></div>` : plainPoster(a);
const plainPoster = (a, tag) => `<div class="an-pos plain">${tag ? `<span class="tag">${esc(tag)}</span>` : ''}<b>${esc(a.title)}</b></div>`;

/* ---------- the page ---------- */
const BAR = `<div class="sh-top"><button class="home" id="anBack" type="button" title="Back to your shelf"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M4 4h4v16H4zM10 4h4v16h-4z"/><path d="M16.5 5.2l3.6-1 3.4 15.4-3.6 1z"/></svg>Shelf</button></div>`;
function build() {
  if ($('#anime')) return;
  const s = document.createElement('section');
  s.id = 'anime'; s.className = 'hidden';
  s.innerHTML = `${BAR}<div class="sh-hero nb-hero"><div><h1>Anime</h1><p class="motto">Every season, remembered.</p><p class="sh-stats" id="anStats"></p></div></div>
  <div class="an-ctrl"><div class="an-row"><label class="search">${SEARCH}<input class="f" id="anQ" type="search" autocomplete="off" placeholder="Search your anime" aria-label="Search your anime"></label><button class="btn sea" id="anAdd" type="button">${PLUS}Add anime</button></div><div class="an-lay seg" id="anLay" role="group" aria-label="Layout">${LAYOUTS.map(([k, l]) => `<button type="button" data-lay="${k}" aria-pressed="${k === lay}">${l}</button>`).join('')}</div><div class="nb-chips" id="anChips" role="group" aria-label="Show"></div></div>
  <div id="anNoDet"></div><div id="anBody"></div>`;
  document.body.appendChild(s);
  $('#anBack').onclick = () => ctx.back();
  $('#anQ').oninput = () => { query = $('#anQ').value; render(); };   // no debounce: the search strings are built once per record (anime-core searchKey)
  $('#anAdd').onclick = () => openAdd();
  $('#anLay').onclick = e => { const b = e.target.closest('[data-lay]'); if (b) { lay = b.dataset.lay; ctx.ls.set('anlayout', lay); render(); } };
  $('#anChips').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { chip = b.dataset.c; render(); } };
  $('#anNoDet').onclick = e => { if (e.target.closest('[data-fill]')) openFill(); };
  $('#anBody').onclick = e => {
    const c = e.target.closest('[data-id]'); if (c) return openShow(A.get(c.dataset.id));
    const w = e.target.closest('[data-mid]'); if (w) openWall(w.dataset.mid);
  };
  // a poster link that fails (offline, refused) falls back to the plain poster
  s.addEventListener('error', e => { const i = e.target; if (i.tagName === 'IMG' && i.closest('.an-pos')) { const p = i.closest('.an-pos'), c = i.closest('[data-id]'), a = c && A.get(c.dataset.id); if (a) p.outerHTML = plainPoster(a); } }, true);
}
function card(a, tod) {
  if (lay === 'list') return row(a, tod);
  const st = statusOf(a), n = (a.moments || []).length, d = st === 'watching' ? dayCount(a, tod) : null;
  const tag = d ? `Day ${d}` : '';
  const pos = a.poster ? `<div class="an-pos"><img src="${esc(a.poster)}" alt="" loading="lazy">${tag ? `<span class="tag">${tag}</span>` : ''}</div>` : plainPoster(a, tag);
  const second = [placeName(a.source), epsText(a) || (!hasDetails(a) ? 'No details yet' : '')].filter(Boolean);
  const l2 = second.length ? `<span class="pl">${esc(second[0])}</span>${second[1] ? `<span aria-hidden="true">·</span><span>${esc(second[1])}</span>` : ''}` : '';
  const mc = n ? `${l2 ? '<span aria-hidden="true">·</span>' : ''}<span class="mc" aria-label="${plural(n, 'moment')}">${MCI}${n}</span>` : '';
  if (lay === 's') return `<button class="an-card" type="button" data-id="${esc(a.id)}">${pos}<p class="an-name">${esc(a.title)}</p>`
    + (a.score || malText(a) ? `<div class="an-meta">${malBadge(a)}${a.score ? stars(a.score) : ''}</div>` : '') + '</button>';
  if (lay === 'l') return `<button class="an-card" type="button" data-id="${esc(a.id)}">${pos}<p class="an-name">${esc(a.title)}${malBadge(a)}</p>`
    + (a.score ? `<div class="an-meta">${stars(a.score)}</div>` : '')
    + `<div class="an-meta"><span>${esc(STATUS_NAME[st] + (d ? `, day ${d}` : ''))}</span></div>`
    + (l2 || mc ? `<div class="an-meta">${l2}${mc}</div>` : '')
    + (a.synopsis ? `<p class="an-blurb">${esc(a.synopsis)}</p>` : '') + '</button>';
  return `<button class="an-card" type="button" data-id="${esc(a.id)}">${pos}<p class="an-name">${esc(a.title)}${malBadge(a)}</p>`
    + (a.score ? `<div class="an-meta">${stars(a.score)}</div>` : '')
    + (st === 'watching' && a.started ? `<div class="an-meta"><span>${esc(sinceLabel(a, tod))}</span></div>` : '')
    + (l2 || mc ? `<div class="an-meta">${l2}${mc}</div>` : '') + '</button>';
}
// List: one row per show, the whole row opens its page
function row(a, tod) {
  const st = statusOf(a), d = st === 'watching' ? dayCount(a, tod) : null;
  const status = STATUS_NAME[st] + (d ? `, day ${d}` : '');
  const pos = a.poster ? `<div class="an-pos"><img src="${esc(a.poster)}" alt="" loading="lazy"></div>` : plainPoster(a);
  const parts = [`<span>${esc(status)}</span>`, placeName(a.source) ? `<span class="pl">${esc(placeName(a.source))}</span>` : ''].filter(Boolean).join('<span aria-hidden="true">·</span>');
  return `<button class="an-card an-li" type="button" data-id="${esc(a.id)}">${pos}<div class="an-lb"><p class="an-name">${esc(a.title)}${malBadge(a)}</p><div class="an-meta">${a.score ? stars(a.score) : ''}${parts}</div></div></button>`;
}
const scoreName = n => n > 5 ? `${n}, all-time favourite` : plural(n, 'star');
const stars = n => `<span class="mst" role="img" aria-label="${scoreName(n)}">` + [1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}">${ctx.STAR}</i>`).join('') + [6, 7].filter(i => i <= n).map(() => `<i class="on h">${ctx.HEART}</i>`).join('') + '</span>';
const grid = (list, tod) => `<div class="${lay === 'list' ? 'an-list' : 'an-grid' + (lay === 's' || lay === 'l' ? ' ' + lay : '')}">${list.map(a => card(a, tod)).join('')}</div>`;
// Posters that are still links (their copy into the record failed: offline, slow or refused when the show was saved): tried
// again once each per page load while the view is open and online, so the record keeps the picture and the list shows it
// offline (the record is in Firestore's cache). One at a time.
const retried = new Set();
let retrying = false;
async function retryPosters() {
  if (retrying || navigator.onLine === false) return;
  retrying = true;
  try {
    for (const a of listOf()) {
      if (!visible() || navigator.onLine === false) break;
      if (!/^https?:/.test(a.poster || '') || retried.has(a.id + a.poster)) continue;
      retried.add(a.id + a.poster);
      await keepPoster(a.id);
    }
  } finally { retrying = false; }
}
function render() {
  if (!visible()) return;
  freshenScores(); retryPosters();
  const all = listOf(), tod = today(), cc = chipCounts(all);
  const stat = statsLine(all, tod);
  $('#anStats').innerHTML = stat ? `<b>${esc(stat.slice(0, 5))}</b>${esc(stat.slice(5))}` : '';
  if (chip !== 'all' && chip !== 'moments' && !/^(watching|finished|towatch|dropped)$/.test(chip) && !cc.places.some(p => 'place:' + p[0] === chip)) chip = 'all';
  const cb = (c, label, n, icon) => `<button class="chip" type="button" data-c="${esc(c)}" aria-pressed="${chip === c}">${icon || ''}${esc(label)} <span class="n">${n}</span></button>`;
  $('#anChips').innerHTML = cb('all', 'All', cc.all) + cb('watching', 'Watching', cc.watching) + cb('finished', 'Finished', cc.finished) + cb('towatch', 'To watch', cc.towatch) + cb('dropped', 'Dropped', cc.dropped)
    + cb('moments', 'Moments', cc.moments, MCI.replace('<svg', '<svg width="13" height="13"'))
    + (cc.places.length ? '<span class="chip-sep"></span>' + cc.places.map(([p, n]) => cb('place:' + p, p, n)).join('') : '');
  const nd = all.filter(a => !hasDetails(a)).length;
  $('#anNoDet').innerHTML = nd ? `<p class="an-nodet"><span>${plural(nd, 'show')} without details</span><span aria-hidden="true">·</span><button class="an-link" type="button" data-fill>Fill in</button></p>` : '';
  $('#anLay').classList.toggle('hidden', chip === 'moments');
  $('#anLay').querySelectorAll('[data-lay]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lay === lay)));
  const q = query.trim(), res = q ? search(all.filter(a => passes(a, chip)), q, tod) : null;   // best match first
  const shown = res ? res.map(r => r.a) : all.filter(a => passes(a, chip));
  const body = $('#anBody');
  if (chip === 'moments') return renderWall(shown, body);
  if (!all.length) { body.innerHTML = '<div class="empty">No anime yet.<br>Add a show to start your list.</div>'; return; }
  if (!shown.length) { body.innerHTML = `<div class="empty">Nothing matches${q ? ' “' + esc(q) + '”' : ''}.${q ? '<br>Try fewer words, or a year like 2026.' : ''}</div>`; return; }
  if (res) {   // a search: one list, best match first, each card saying where it matched when that isn't the title
    body.innerHTML = `<section class="an-sec"><h2>Matches <small>${res.length}</small></h2>${grid(shown, tod)}</section>`;
    const cards = new Map([...body.querySelectorAll('.an-card')].map(c => [c.dataset.id, c]));
    for (const { a, hit } of res.slice(0, 100)) {
      const sn = hit && snippet(a, hit), c = cards.get(a.id);
      if (hit && c) (c.querySelector('.an-lb') || c).insertAdjacentHTML('beforeend', `<div class="an-meta an-hit">${esc(hit.label)}${sn ? ': ' + esc(sn) : ''}</div>`);
    }
    return;
  }
  const sec = (title, list, extra) => list.length ? `<section class="an-sec"><h2>${title} <small>${extra || list.length}</small></h2>${grid(list, tod)}</section>` : '';
  const by = s => shown.filter(a => statusOf(a) === s);
  const fin = groupFinished(shown), y = tod.slice(0, 4);
  body.innerHTML = sec('Watching now', by('watching').sort(byStarted))
    + (fin.length ? `<section class="an-sec"><h2>Finished <small>${fin.reduce((n, g) => n + g.items.length, 0)}</small></h2>${fin.map(g => `<h3>${g.year}</h3>${grid(g.items, tod)}`).join('')}</section>` : '')
    + sec('To watch', by('towatch').sort(byAdded)) + sec('Dropped', by('dropped').sort((a, b) => (b.up || 0) - (a.up || 0)));
}
async function renderWall(shown, body) {
  const my = ++renderWall.n;
  body.innerHTML = '<div class="empty">Gathering your moments…</div>';
  await loadThumbs(null);
  if (my !== renderWall.n || chip !== 'moments') return;
  const w = wallOf(shown);
  needThumbs(w.map(x => x.m.id));
  body.innerHTML = w.length ? `<section class="an-sec"><h2>Moments <small>${w.length}, newest first</small></h2><div class="an-wall">${w.map(({ m, a }) => `<button class="an-wt" type="button" data-mid="${esc(m.id)}" aria-label="${esc(a.title)}${m.ep ? ', ' + esc(epLabel(m.ep)) : ''}"><div class="mom">${thumbOf(m.id) ? `<img src="${esc(thumbOf(m.id))}" alt="" loading="lazy" decoding="async">` : ''}</div><div class="st"><span>${esc(a.title)}</span>${m.ep ? `<span class="ep">${esc(epLabel(m.ep))}</span>` : ''}</div></button>`).join('')}</div></section>`
    : '<div class="empty">No moments yet.<br>Open a show and add screenshots to keep its best scenes.</div>';
}
renderWall.n = 0;
const epLabel = e => /^\d+$/.test(String(e).trim()) ? 'Ep ' + String(e).trim() : String(e);

/* ---------- layers: sheets and the viewer ---------- */
const layers = new Map();
function layer(name, html, cls) {
  closeLayer(name);
  const d = document.createElement('div'); d.id = name; d.className = cls || ''; d.innerHTML = html;
  document.body.appendChild(d); layers.set(name, d);
  document.documentElement.classList.add('an-lock');
  return d;
}
function closeLayer(name) {
  const d = layers.get(name); if (!d) return;
  d.remove(); layers.delete(name);
  if (![...layers.keys()].length) document.documentElement.classList.remove('an-lock');
  dock();
}
function closeLayers() { [...layers.keys()].forEach(n => closeLayer(n)); S.open = null; }
// a sheet sits above the keyboard (iOS keeps fixed boxes on the full-height frame)
function dock() {
  const vv = window.visualViewport;
  document.querySelectorAll('.an-sheet').forEach(sh => {
    if (!vv) return;
    const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    sh.style.bottom = kb > 80 ? kb + 'px' : ''; if (!sh.classList.contains('an-page')) sh.style.maxHeight = kb > 80 ? Math.round(vv.height * .94) + 'px' : '';
  });
}
if (window.visualViewport) { visualViewport.addEventListener('resize', dock); visualViewport.addEventListener('resize', () => growNote()); visualViewport.addEventListener('scroll', dock); }
const sheetHTML = (id, label, title, body, foot) => `<div class="an-scrim" data-close></div><div class="an-sheet wide" role="dialog" aria-modal="true" aria-label="${esc(label)}" id="${id}"><div class="an-grab"></div><div class="an-head"><h2>${esc(title)}</h2><button class="an-x" type="button" aria-label="Close" data-close>${XI(20)}</button></div><div class="an-body">${body}</div>${foot ? `<div class="an-foot">${foot}</div>` : ''}</div>`;

/* ---------- add ---------- */
let AD = null;   // {fill: id of a show to fill in, n: search counter}
export function openAdd(opts = {}) {
  AD = { fill: opts.fill || '', n: 0 };
  const d = layer('anAddL', sheetHTML('anAddS', 'Add anime', opts.fill ? 'Find details' : 'Add anime',
    `<label class="search" style="display:block;flex:none">${SEARCH}<input class="f" id="anAddQ" type="search" autocomplete="off" placeholder="Search anime by title" aria-label="Search anime" style="min-height:48px"></label><p class="an-hint" id="anAddNote" role="status"></p><ul class="an-res" id="anRes"></ul><ul class="an-res an-just hidden" id="anJust"></ul>`));
  const inp = d.querySelector('#anAddQ'); inp.value = opts.q || '';
  let t; inp.oninput = () => { clearTimeout(t); t = setTimeout(() => runSearch(inp.value), 350); drawJust(inp.value); };
  inp.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(t); runSearch(inp.value); } };
  d.onclick = e => {
    if (e.target.closest('[data-close]')) return closeLayer('anAddL');
    const r = e.target.closest('[data-i]'); if (r) return pickResult(AD.list[+r.dataset.i]);
    if (e.target.closest('[data-title]')) return pickTitle(inp.value.trim());
  };
  drawJust(inp.value); drawRes([]);
  setTimeout(() => inp.focus(), 30);
  if (opts.q) runSearch(opts.q);
}
function drawJust(q) {
  const j = $('#anJust'); if (!j) return;
  q = q.trim();
  if (!q || AD.fill) { j.classList.add('hidden'); return; }
  j.classList.remove('hidden');
  j.innerHTML = `<li data-title tabindex="0" role="button">${plainPoster({ title: q })}<div style="min-width:0"><b>Add “${esc(q)}” with just its title</b><span class="m">No details yet. You can fill them in later.</span></div></li>`;
}
function drawRes(list) {
  AD.list = list;
  $('#anRes').innerHTML = list.map((s, i) => `<li data-i="${i}" tabindex="0" role="button">${s.poster ? `<div class="an-pos"><img src="${esc(s.poster)}" alt=""></div>` : plainPoster(s)}<div style="min-width:0"><b>${esc(s.title)}</b><span class="m">${esc([s.year || (s.aired || '').slice(0, 4), epsText(s) || (s.type === 'Movie' ? 'Movie' : '')].filter(Boolean).join(' · '))}</span></div>${s.type ? `<span class="tp">${esc(s.type)}</span>` : ''}</li>`).join('');
}
async function runSearch(q) {
  q = q.trim(); const my = ++AD.n, note = $('#anAddNote'); if (!note) return;
  if (q.length < 2) { drawRes([]); note.textContent = 'Type a title to look it up.'; return; }
  note.textContent = 'Searching…'; drawRes([]);
  if (navigator.onLine === false) { note.textContent = 'You’re offline, so there’s no search. You can still add it by its title.'; return; }
  const L = await lookup();
  if (!L) { if (my === AD.n && $('#anAddNote')) $('#anAddNote').textContent = 'The search isn’t available right now. You can still add it by its title.'; return; }
  let r; try { r = await L.searchAnime(q, { timeoutMs: L.LOOKUP_TIMEOUT_MS }); } catch (e) { r = { results: [], error: String(e) }; }
  if (my !== AD.n || !$('#anAddNote')) return;
  drawRes(r.results || []);
  const none = !(r.results || []).length, answered = /(jikan|anilist): no results/.test(r.error || '');   // a site that answered with nothing is not an outage
  $('#anAddNote').textContent = none && r.error && !answered ? 'Couldn’t reach the search just now. You can still add it by its title.' : none ? 'Nothing found. You can still add it by its title.' : 'Tap a show to fill in its details.';
}
function pickResult(s) {
  if (!s) return;
  if (AD.fill) { const a = A.get(AD.fill); closeLayer('anAddL'); if (a) { save(withDetails(a, s)); keepPoster(a.id); ctx.toast(`Filled in ${a.title}`); render(); } return; }
  const dup = listOf().find(a => (s.mal && a.mal === s.mal) || (s.anilist && a.anilist === s.anilist));
  closeLayer('anAddL');
  if (dup) { ctx.toast(`${dup.title} is already on your list`); openShow(dup); return; }
  openShow(fromShow(s), true);
}
function pickTitle(t) { if (!t) return; closeLayer('anAddL'); openShow(fromShow({ title: t }), true); }

/* ---------- a show's page ---------- */
// A full-screen page over the list with its own address, ?view=anime&show=<id>, pushed in history. A new show has no
// address until it's saved: its entry keeps ?view=anime (state 'anime-new'), and Back still closes it, dropping it.
// The overlays (viewer, Add, Fill in) push nothing: Back closes the top one and puts the page's own entry back.
const snapshot = a => JSON.stringify({ ...a, moments: undefined, up: undefined });
const listUrl = () => location.pathname + '?view=anime';
const showUrl = id => listUrl() + '&show=' + encodeURIComponent(id);
const here = () => S.open ? { state: { own: S.open.isNew ? 'anime-new' : 'anime-show' }, url: S.open.isNew ? listUrl() : showUrl(S.open.rec.id) } : visible() ? { state: { own: 'anime' }, url: listUrl() } : null;
function pinned(rec) {  // the show as the store has it now (its moments change there at once)
  return A.get(rec.id) || rec;
}
const ARROW = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
export function openShow(a, isNew, o = {}) {
  if (!a) return;
  if (backing) { backing.then(() => openShow(a, isNew, o)); return; }
  if (S.open) finish({ save: !S.open.isNew && dirty(), nav: false });
  ctx.undoOff();
  const rec = JSON.parse(JSON.stringify(a)); rec.tags = rec.tags || []; rec.moments = rec.moments || [];
  const link = isLink(rec.source);
  S.open = { rec, orig: snapshot(rec), isNew: !!isNew, more: false, fromOther: link };
  if (o.nav !== 'none') { const h = here(); history.pushState(h.state, '', h.url); }
  const d = layer('anSheetL', `<div class="an-sheet an-page" role="dialog" aria-modal="true" aria-label="${esc(rec.title)}" id="anPage"><div class="an-head an-ptop"><button class="an-pback" type="button" data-back aria-label="Back to Anime">${ARROW}<span>Anime</span></button><h2>${esc(rec.title)}</h2></div><div class="an-body"><div class="an-col">${sheetBody(rec)}</div></div><div class="an-foot"><button class="btn ghost" type="button" data-cancel>Cancel</button><button class="btn sea" type="button" id="anSave">Save</button></div></div>`);
  d.onclick = sheetClick; d.oninput = sheetInput; d.onchange = sheetInput;
  d.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'anOtherIn') { e.preventDefault(); otherDone(); } });
  drawAll(); fillStrip(); dock();
}
function sheetBody(a) {
  const facts = [a.aired ? 'First aired ' + dateLong(a.aired) : '', a.type, epsText(a) && a.type !== 'Movie' ? epsText(a) : ''].filter(Boolean).join(' · ');
  const alt = [a.titleEn && a.titleEn !== a.title ? a.titleEn : '', a.titleJa].filter(Boolean).join(' · ');
  return `<div class="an-show">${a.poster ? `<div class="an-pos"><img src="${esc(a.poster)}" alt=""></div>` : plainPoster(a)}<div style="min-width:0"><h3>${esc(a.title)}${malBadge(a)}</h3>${alt ? `<p class="an-jp">${esc(alt)}</p>` : ''}<p class="an-facts">${esc(facts || 'No details yet')}</p></div></div>
  ${a.synopsis ? `<p class="an-syn" id="anSyn">${esc(a.synopsis)}</p>` : ''}
  ${a.url ? `<div class="an-linkrow"><a class="an-link" href="${esc(a.url)}" target="_blank" rel="noopener">${/anilist/.test(a.url) ? 'AniList' : 'MyAnimeList'} ↗</a></div>` : ''}
  <label class="an-words"><span class="lb">In my own words</span><textarea id="anNote" class="an-note" placeholder="What stayed with you?" rows="1" enterkeyhint="enter"></textarea></label>
  <div class="an-mh"><h4>Moments</h4><span id="anMomN"></span></div><div class="an-prog hidden" id="anProg" role="status"></div><div class="an-strip" id="anStrip"></div>
  <input type="file" id="anFile" accept="image/*" multiple hidden>
  <div class="an-yours"><h4>Yours</h4>
    <div class="an-f"><span class="lb">Where I watch</span><div class="an-chips" id="anPlaces" role="radiogroup" aria-label="Where I watch"></div><div class="an-other" id="anOther"><textarea class="f" id="anOtherIn" rows="1" placeholder="Other: paste a link or type a place" aria-label="Where I watch, other" enterkeyhint="done" autocapitalize="off" spellcheck="false"></textarea><a class="btn ghost an-open hidden" id="anOtherOpen" target="_blank" rel="noopener">Open ↗</a></div></div>
    <div class="an-f"><div class="an-date"><span class="dl">Started</span><input type="date" id="anStarted" aria-label="Started"><button class="tb" type="button" data-today="started">Today</button><button class="tb clr" type="button" data-clear="started" aria-label="Clear Started">${XI(16)}</button></div>
    <div class="an-date"><span class="dl">Finished</span><input type="date" id="anFinished" aria-label="Finished"><button class="tb" type="button" data-today="finished">Today</button><button class="tb clr" type="button" data-clear="finished" aria-label="Clear Finished">${XI(16)}</button></div></div>
    <p class="an-status" id="anStatus" role="status"></p>
    <div class="an-f"><div class="an-sw"><div><span class="lb" id="anDropLb">Dropped</span></div><button class="an-swb" type="button" role="switch" id="anDrop" aria-checked="false" aria-labelledby="anDropLb"></button></div></div>
    <div class="an-f"><span class="lb">My score<span class="d-note" id="anScoreNote"></span></span><div class="sc-pick" id="anScore" role="radiogroup" aria-label="My score"><span class="sc-stars"></span><button type="button" class="sc-clear" data-score="0">Clear</button></div></div>
    <div class="an-f" id="take"><span class="lb">My take</span><div class="an-picked" id="anPicked"></div><div id="anGroups"></div><button class="an-more" type="button" id="anMoreBtn"></button></div>
  </div>
  ${S.open && S.open.isNew ? '' : `<div class="an-rm"><button class="btn danger" type="button" id="anRemove">Remove from my list</button></div>`}`;
}
function drawAll() {
  const r = S.open.rec;
  $('#anStarted').value = r.started || ''; $('#anFinished').value = r.finished || ''; $('#anNote').value = r.note || ''; growNote();
  drawPlaces(); drawStatus(); drawScore(); drawTake();
}
function placeList(r) {   // links never become chips; a place being typed in the Other box isn't one until Enter
  const o = S.open, extra = new Set(); listOf().forEach(a => { if (a.source && !isLink(a.source)) extra.add(a.source); });
  if (r.source && !isLink(r.source) && !(o && o.fromOther)) extra.add(r.source);
  return [...PLACES, ...[...extra].filter(p => !PLACES.includes(p)).sort()];
}
const placesHTML = () => { const o = S.open, r = o.rec;
  return placeList(r).map(p => `<button class="chip" type="button" role="radio" aria-checked="${r.source === p}" aria-pressed="${r.source === p}" data-place="${esc(p)}">${esc(p)}</button>`).join('')
; };
// The Other box is always open under the chips, ready for a paste (Nhat, 2026-12-10): it holds the place when the place
// is a link or is being typed, and is empty when a chip is picked.
function drawPlaces() {
  const o = S.open, r = o.rec, ta = $('#anOtherIn');
  $('#anPlaces').innerHTML = placesHTML();
  ta.value = o.fromOther ? r.source || '' : '';
  drawOpen(); grow(ta);
}
function grow(ta) {   // one row to start, then as tall as its text: nothing is cut off
  if (!ta || !ta.offsetParent) return;
  ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + (ta.offsetHeight - ta.clientHeight) + 'px';
}
// The note grows with its text, never scrolling inside (Nhat, 2026-12-11). CSS field-sizing:content does it where the browser
// has it; elsewhere (iOS Safari before 26) the height is set from scrollHeight. The page's scroller keeps its place while
// the box collapses and regrows, and a caret at the end of the text is kept above the keyboard (the page is docked above it).
const FS = !!(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'));
function growNote(typing) {
  const ta = $('#anNote'), sc = ta && ta.closest('.an-body');
  if (!ta || !ta.offsetParent) return;
  const top = sc ? sc.scrollTop : 0;
  if (!FS) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + (ta.offsetHeight - ta.clientHeight) + 'px'; }
  if (sc) sc.scrollTop = top;
  if (typing && sc && document.activeElement === ta && ta.selectionEnd === ta.value.length) {
    const vv = window.visualViewport, floor = Math.min(sc.getBoundingClientRect().bottom, vv ? vv.offsetTop + vv.height : innerHeight) - 16;
    const over = ta.getBoundingClientRect().bottom - floor;
    if (over > 0) sc.scrollTop += over;
  }
}
function drawOpen() {   // a valid address in the box gets an Open link beside it (linkHref: http and https, a host with a dot)
  const a = $('#anOtherOpen'), o = S.open, h = o && o.fromOther ? linkHref(o.rec.source) : '';
  if (!a) return;
  if (h) a.setAttribute('href', h); else a.removeAttribute('href');
  a.classList.toggle('hidden', !h);
}
function otherInput(ta) {
  const o = S.open, v = ta.value.replace(/[\r\n]+/g, ' ');
  if (v !== ta.value) ta.value = v;
  o.fromOther = true; o.rec.source = v.trim(); drawOpen(); grow(ta); $('#anPlaces').innerHTML = placesHTML();   // the Open link first: it narrows the box
}
function otherDone() {   // Enter: a typed place becomes a chip, picked, and the box empties; a link stays in the box
  const o = S.open, ta = $('#anOtherIn'), v = o.rec.source;
  if (v && !isLink(v)) { o.fromOther = false; drawPlaces(); } else ta.blur();
}
function drawStatus() {
  const r = S.open.rec, st = statusOf(r), d = st === 'watching' ? dayCount(r, today()) : null;
  $('#anStatus').innerHTML = `Status: <b>${STATUS_NAME[st]}</b>${d ? `, day ${d}` : st === 'finished' ? ` ${esc(dateShort(r.finished, today()))}` : ''}`;
  $('#anDrop').setAttribute('aria-checked', String(!!r.dropped));
  document.querySelector('[data-clear="started"]').classList.toggle('hidden', !r.started);
  document.querySelector('[data-clear="finished"]').classList.toggle('hidden', !r.finished);
}
function drawScore() {
  const n = S.open.rec.score || 0;
  $('#anScore .sc-stars').innerHTML = ctx.scorePickHTML(n);
  $('#anScoreNote').textContent = ctx.scoreMeaning(n);
  $('#anScore .sc-clear').classList.toggle('hidden', !n);
}
function drawTake() {
  const o = S.open, tags = o.rec.tags;
  $('#anPicked').innerHTML = tags.length ? tags.map(t => `<button class="chip" type="button" aria-pressed="true" data-tag="${esc(t)}" aria-label="${esc(t)}, picked. Tap to remove">${esc(t)}</button>`).join('') : '<span class="none">Tap phrases below</span>';
  const groups = o.more ? PHRASE_GROUPS : PHRASE_GROUPS.slice(0, FIRST_GROUPS);
  $('#anGroups').innerHTML = groups.map(([g, l]) => { const rest = l.filter(t => !tags.includes(t)); return rest.length ? `<div class="an-grp"><p class="gl">${g}</p><div class="an-chips">${rest.map(t => `<button class="chip" type="button" aria-pressed="false" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>` : ''; }).join('');
  $('#anMoreBtn').innerHTML = (o.more ? 'Fewer phrases' : 'More phrases') + CHEV.replace('<svg', `<svg style="transform:rotate(${o.more ? 180 : 0}deg)"`);
  $('#anMoreBtn').setAttribute('aria-expanded', String(o.more));
}
function sheetInput(e) {
  const r = S.open && S.open.rec; if (!r) return;
  if (e.target.id === 'anStarted' || e.target.id === 'anFinished') { r[e.target.id === 'anStarted' ? 'started' : 'finished'] = e.target.value; drawStatus(); }
  else if (e.target.id === 'anNote') { r.note = e.target.value; growNote(true); }
  else if (e.target.id === 'anOtherIn') { if (e.type === 'input') otherInput(e.target); }   // not its change on blur: that redraws the chips between a chip's press and its click, and the tap is lost
  else if (e.target.id === 'anFile') { const f = [...e.target.files]; e.target.value = ''; if (f.length) addMoments(f); }
}
function sheetClick(e) {
  const o = S.open; if (!o) return;
  const r = o.rec, t = e.target;
  if (t.closest('[data-back]')) return finish({ save: !o.isNew && dirty() });   // Back keeps changes to a saved show, drops a new one
  if (t.closest('[data-cancel]')) return finish({ save: false });
  let b;
  if ((b = t.closest('[data-place]'))) { r.source = r.source === b.dataset.place ? '' : b.dataset.place; o.fromOther = false; drawPlaces(); }
  else if ((b = t.closest('[data-today]'))) { r[b.dataset.today] = today(); $('#an' + (b.dataset.today === 'started' ? 'Started' : 'Finished')).value = r[b.dataset.today]; drawStatus(); }
  else if ((b = t.closest('[data-clear]'))) { r[b.dataset.clear] = ''; $('#an' + (b.dataset.clear === 'started' ? 'Started' : 'Finished')).value = ''; drawStatus(); }
  else if (t.closest('#anDrop')) { r.dropped = !r.dropped; drawStatus(); }
  else if ((b = t.closest('[data-score]'))) { r.score = +b.dataset.score; drawScore(); if (!r.score) $('#anScore .sc-star').focus(); }
  else if ((b = t.closest('[data-tag]'))) { const x = b.dataset.tag; r.tags = r.tags.includes(x) ? r.tags.filter(y => y !== x) : [...r.tags, x]; drawTake(); }
  else if (t.closest('#anMoreBtn')) { o.more = !o.more; drawTake(); }
  else if (t.closest('#anSave')) saveSheet();
  else if (t.closest('#anRemove')) removeShow();
  else if (t.closest('[data-addm]')) addMomentsTap();
  else if ((b = t.closest('[data-mom]'))) openViewer(momentItems(pinned(r)), +b.dataset.mom);
}
const dirty = () => { const o = S.open; return !!o && (snapshot(o.rec) !== o.orig); };
// Leave the page: save the draft or drop it, then step history back to the list (when the address was pushed, else
// rewrite it). nav is false when the browser's Back already moved.
function finish({ save: sv, nav = true } = {}) {
  const o = S.open; if (!o) return;
  const r = o.rec, cur = A.get(r.id);
  closeLayer('anSheetL'); S.open = null;
  if (sv) {
    const out = { ...r, moments: cur ? cur.moments : r.moments };   // moments change in the store at once
    if (!out.source) delete out.source;
    save(out); keepPoster(out.id);
  }
  if (nav) leaveAddress();
  if (visible()) render();
}
let backing = null;   // history.back() is under way: a page opened before it lands would be closed by it
const backed = () => { if (backing) { const b = backing; backing = null; clearTimeout(b.t); b.res(); } };
function leaveAddress() {
  const own = history.state && history.state.own;
  if (own !== 'anime-show' && own !== 'anime-new') { history.replaceState(history.state, '', listUrl()); return; }
  let res; const b = new Promise(r => { res = r; }); b.res = res; b.t = setTimeout(backed, 700); backing = b; history.back();
}
const saveSheet = () => finish({ save: true });
function sheetSeen() { /* another device changed the list while a sheet is open: the sheet keeps its draft */ }
function removeShow() {
  const o = S.open, a = A.get(o.rec.id); if (!a) return;
  closeLayer('anSheetL'); S.open = null; leaveAddress();
  const e = ctx.toTrash('anime', { title: a.title, anime: JSON.parse(JSON.stringify(a)) });
  A.delete(a.id); db().del('anime:' + a.id); render();
  ctx.movedToTrash(e);
}

/* ---------- moments ---------- */
async function ensureSaved() {   // a new show is saved before it gets a picture, so the picture has a show
  const o = S.open; if (!o) return null;
  if (o.isNew) { const out = { ...o.rec }; if (!out.source) delete out.source; save(out); o.isNew = false; o.orig = snapshot(o.rec); history.replaceState({ own: 'anime-show' }, '', showUrl(o.rec.id)); document.querySelector('#anRemove') || (document.querySelector('.an-col').insertAdjacentHTML('beforeend', '<div class="an-rm"><button class="btn danger" type="button" id="anRemove">Remove from my list</button></div>')); keepPoster(o.rec.id); render(); }
  return A.get(o.rec.id);
}
function addMomentsTap() { const f = $('#anFile'); if (f) f.click(); }
/* Several pictures in one pick: they are queued and made one after another (resize, small copy, the two records, the
   index), the writes never awaited. The queue lives here, not in the page, so leaving the show goes on in the background;
   the progress line in the show's page (`#anProg`) is drawn from AD whenever that page is on screen. A show holds at
   most MAX_MOMENTS moments: its index (about 70 bytes each, 270 with a 200-character caption) is rewritten with the
   record, and 500 of them stay near 135 KB of Firestore's 1 MiB document. */
const MAX_MOMENTS = 500;
const BATCH = 10;   // a big pick is made ten at a time: each moment is saved as soon as it is made, so a stop keeps what is done
const UP = { q: [], total: 0, nb: 0, done: 0, bad: 0, over: 0, dup: 0, id: null, busy: false, fin: false, seen: null, seenFn: null };
/* The same picture twice: a pick is checked against the show's moments by the hash (`h`, SHA-256 hex) of the small copy. Moments
   made before v58 have none: theirs is made from their small copy (the grid loads it anyway) once and kept in the index. */
async function hashOf(str) {
  try { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
  catch (e) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0; return 'x' + str.length + '-' + h.toString(16); }   // no crypto.subtle (plain http)
}
async function knownHashes(id) {
  const seen = new Set(), a = A.get(id); if (!a) return seen;
  let changed = false;
  for (const e of a.moments || []) {
    if (!e.h) {
      try {
        let src = T.get(e.id); if (!src) { const t = await db().get('momentthumb:' + e.id); if (validMomentThumb(t)) src = t.src; }
        if (!src) { const m = M.get(e.id) || await db().get('moment:' + e.id); if (m) src = await makeThumb(m.src); }
        if (src) { e.h = await hashOf(src); changed = true; }
      } catch (x) {}
    }
    if (e.h) seen.add(e.h);
  }
  if (changed) { const cur = A.get(id); if (cur) save(cur); }
  return seen;
}
const pageShown = () => new Promise(res => { if (!document.hidden) return res(); const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); res(); } }; document.addEventListener('visibilitychange', f); });
function drawProg() {
  const el = $('#anProg'); if (!el) return;
  const mine = S.open && UP.id === S.open.rec.id && UP.total > 0;
  el.classList.toggle('hidden', !mine); if (!mine) return;
  const pct = Math.round(100 * (UP.done + UP.bad + UP.over + UP.dup) / UP.total);
  let msg;
  const tot = UP.total - UP.over, nbat = Math.ceil(tot / BATCH), cur = Math.min(nbat, Math.floor((UP.done + UP.bad + UP.dup) / BATCH) + 1);
  if (!UP.fin) msg = `Adding moments · ${nbat > 1 ? `batch ${cur} of ${nbat} · ` : ''}${UP.done + UP.bad + UP.dup} of ${tot}`;
  else {
    msg = `${plural(UP.done, 'moment')} added`;
    const no = [UP.dup ? `${UP.dup} already here, skipped` : '', UP.bad ? `${UP.bad} couldn’t be read` : '', UP.over ? `${UP.over} over the ${MAX_MOMENTS} a show keeps` : ''].filter(Boolean).join(', ');
    if (no) msg = `${plural(UP.done, 'moment')} added · ${no}`;
  }
  el.innerHTML = `<span class="t">${esc(msg)}</span><span class="an-bar" role="progressbar" aria-label="Adding moments" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></span>${UP.fin ? '' : '<span class="an-keep">Keep the app open until this finishes</span>'}`;
}
let stripAt = 0;
function stripSoon(force) {
  const now = Date.now();
  if (force || now - stripAt > 500) { stripAt = now; fillStrip(); }
}
/* Moments lost from a show's index (see mergeSnap): each moment's small copy is a record of its own that names its show
   (`momentthumb:<id>`, {id, animeId, src}), so one the show's index doesn't list, and the Trash doesn't hold, is put back, in
   the order of its id (it carries the time it was made, base 36). Once per sign-in, on the first load of the list; not while a
   pick is being added. The caption and episode of a lost entry are gone with it. */
let recovered = false;
const idTime = id => parseInt(String(id).slice(1, -4), 36) || 0;
async function recoverLost() {
  if (recovered || UP.busy || !db()) return;
  // it reads every small copy there is (a few thousand records, billed one by one): once a day on this device, not on each launch that opens the page
  if (Date.now() - ctx.ls.get('anRecover', 0) < 864e5) return;
  recovered = true; const my = gen; ctx.ls.set('anRecover', Date.now());
  try {
    const [thumbs, trash] = await Promise.all([db().all('momentthumb:'), db().all('trash:')]);
    if (my !== gen || UP.busy) { recovered = false; ctx.ls.set('anRecover', 0); return; }
    const held = new Set();
    for (const e of trash || []) { if (e && e.kind === 'moment' && e.moment) held.add(e.moment.id); if (e && e.kind === 'anime' && e.anime) for (const m of e.anime.moments || []) held.add(m.id); }
    for (const a of A.values()) for (const m of a.moments || []) held.add(m.id);
    const lost = new Map();
    for (const t of thumbs || []) if (validMomentThumb(t) && !held.has(t.id) && A.has(t.animeId)) { if (!lost.has(t.animeId)) lost.set(t.animeId, []); lost.get(t.animeId).push(t); }
    let n = 0, shows = [];
    for (const [id, list] of lost) {
      const a = A.get(id), room = Math.max(0, MAX_MOMENTS - (a.moments || []).length);
      if (!a || !room) continue;
      const add = [], seen = await knownHashes(id);   // a lost picture the show already holds (picked again since) or another lost one has is not put back
      for (const t of list.sort((x, y) => idTime(x.id) - idTime(y.id) || (x.id < y.id ? -1 : 1))) {
        if (add.length >= room) break;
        const h = await hashOf(t.src);
        if (seen.has(h)) continue;
        seen.add(h); T.set(t.id, t.src); TSEEN.add(t.id);
        add.push({ id: t.id, cap: '', ep: '', at: idTime(t.id) || Date.now(), h });
      }
      const cur = A.get(id); if (!cur || UP.busy) continue;
      cur.moments = [...(cur.moments || []).filter(m => !add.some(x => x.id === m.id)), ...add].sort((x, y) => x.at - y.at); save(cur);
      if (S.open && S.open.rec.id === id) S.open.rec.moments = cur.moments;
      n += add.length; shows.push(cur.title);
    }
    if (n) {
      ctx.toast(`Put back ${plural(n, 'picture')} missing from ${shows.length > 1 ? plural(shows.length, 'show') : shows[0]}`);
      if (S.open) stripSoon(true);
      if (visible()) render();
    }
    await cleanDups();
  } catch (e) { recovered = false; ctx.ls.set('anRecover', 0); }
}
/* Duplicates already in a show (the same picture put back by the recovery after it was picked again): moments with the same exact
   hash. One stays, the one with a caption or an episode, else the earliest; the others go to the Trash like a removed moment
   (restorable, the pictures stay). Once per sign-in with the recovery, never during a pick. Exact only: consecutive frames of an
   episode look alike and are different pictures. */
async function cleanDups() {
  const my = gen; let n = 0; const shows = [];
  for (const id of [...A.keys()]) {
    if (my !== gen || UP.busy) return;
    if (((A.get(id) || {}).moments || []).length < 2) continue;
    await knownHashes(id);
    const a = A.get(id); if (!a || my !== gen || UP.busy) continue;
    const groups = new Map(), drop = new Set();
    for (const m of a.moments) if (m.h) { if (!groups.has(m.h)) groups.set(m.h, []); groups.get(m.h).push(m); }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const by = g.slice().sort((x, y) => x.at - y.at), keep = by.find(m => m.cap || m.ep) || by[0];
      for (const m of g) if (m !== keep) drop.add(m);
    }
    if (!drop.size) continue;
    for (const m of drop) ctx.toTrash('moment', { title: a.title, animeId: a.id, moment: { ...m } });
    a.moments = a.moments.filter(m => !drop.has(m)); save(a);
    if (S.open && S.open.rec.id === id) S.open.rec.moments = a.moments;
    n += drop.size; shows.push(a.title);
  }
  if (!n) return;
  ctx.toast(`Moved ${plural(n, 'duplicate picture')} of ${shows.length > 1 ? plural(shows.length, 'show') : shows[0]} to Trash`);
  if (S.open) stripSoon(true);
  if (visible()) render();
}
/* A picked file is known by its name, size and last-modified time together (`fn` on the moment), never the name alone: a phone
   calls many pictures image.jpg. Moments made before v69 have none; the hash check catches those. */
const fileKey = f => (f && (f.name || f.size) ? `${f.name}|${f.size}|${f.lastModified}` : '');
async function addMoments(files) {
  const base = await ensureSaved(); if (!base) return;
  const id0 = base.id;
  if (UP.busy && UP.id !== id0) { ctx.toast('Still adding moments to another show'); return; }
  if (!UP.busy) Object.assign(UP, { q: [], total: 0, done: 0, bad: 0, over: 0, dup: 0, fin: false, seen: null, seenFn: null });
  UP.id = id0;
  const room = Math.max(0, MAX_MOMENTS - ((A.get(id0) || {}).moments || []).length - UP.q.length);
  UP.total += files.length; UP.over += Math.max(0, files.length - room);
  UP.q.push(...files.slice(0, room));
  drawProg();
  if (UP.busy) return;
  UP.busy = true;
  let n = 0;
  UP.seen = await knownHashes(id0);
  UP.seenFn = new Set(((A.get(id0) || {}).moments || []).map(m => m.fn).filter(Boolean));
  while (UP.q.length) {
    if (document.hidden) await pageShown();   // sent to the background: the queue waits, nothing is lost, it carries on when the page is back
    const f = UP.q.shift();
    try {
      const fn = fileKey(f), known = !!fn && UP.seenFn.has(fn);
      const src = known ? '' : await ctx.shrinkImage(f, 1280, .85);
      if (known) { UP.dup++; }
      else if (!src || src.length > MOMENT_BYTES) { UP.bad++; }
      else {
        const ts = await makeThumb(src), h = ts ? await hashOf(ts) : '';
        if (h && UP.seen.has(h)) { UP.dup++; }
        else {
          if (h) UP.seen.add(h);
          if (fn) UP.seenFn.add(fn);
          const at = Date.now() + n++, m = { id: newId('m'), animeId: id0, src, at };
          M.set(m.id, m); db().put('moment:' + m.id, m);                 // the picture first, then the index that names it
          if (ts) { T.set(m.id, ts); TSEEN.add(m.id); db().put('momentthumb:' + m.id, { id: m.id, animeId: id0, src: ts }); }   // its small copy
          const cur = A.get(id0); if (!cur) { UP.q.length = 0; UP.bad++; break; }
          cur.moments = [...(cur.moments || []), { id: m.id, cap: '', ep: '', at, ...(h ? { h } : {}), ...(fn ? { fn } : {}) }]; save(cur);
          if (S.open && S.open.rec.id === id0) S.open.rec.moments = cur.moments;
          UP.done++;
        }
      }
    } catch (e) { UP.bad++; }
    drawProg(); if (S.open && S.open.rec.id === id0) stripSoon();
    await new Promise(r => setTimeout(r, (UP.done + UP.bad + UP.dup) % BATCH === 0 ? 60 : 0));   // a breath between pictures, a longer one between batches
  }
  UP.busy = false; UP.fin = true;
  drawProg(); stripSoon(true); if (visible()) render();
  if (!S.open || S.open.rec.id !== id0) ctx.toast(UP.bad || UP.over || UP.dup ? `${plural(UP.done, 'moment')} added, ${UP.bad + UP.over + UP.dup} not${UP.dup ? ` (${UP.dup} already here)` : ''}` : `${plural(UP.done, 'moment')} added`);
}
async function fillStrip() {
  const o = S.open; if (!o) return;
  const a = pinned(o.rec), ms = (a.moments || []).slice().sort((x, y) => x.at - y.at);
  const strip = $('#anStrip'); if (!strip) return;
  await loadThumbs(ms.map(m => m.id));
  if (!S.open || !$('#anStrip')) return;
  needThumbs(ms.map(m => m.id));
  $('#anMomN').textContent = ms.length ? plural(ms.length, 'picture') : '';
  $('#anStrip').innerHTML = `<button class="an-add" type="button" data-addm aria-label="Add moments"><span style="display:grid;place-items:center;gap:.2rem">${PLUS}<span>Add moments</span><small>Pick pictures from your photos</small></span></button>` + ms.map((m, i) => `<button class="an-mi" type="button" data-mom="${i}" data-mid="${esc(m.id)}" aria-label="Moment ${i + 1} of ${ms.length}${m.ep ? ', ' + esc(epLabel(m.ep)) : ''}"><div class="mom">${thumbOf(m.id) ? `<img src="${esc(thumbOf(m.id))}" alt="" loading="lazy" decoding="async">` : ''}</div>${m.ep || m.cap ? `<div class="cap">${m.ep ? `<span class="ep">${esc(epLabel(m.ep))}</span>` : ''}${m.cap ? `<span>${esc(m.cap)}</span>` : ''}</div>` : ''}</button>`).join('');
  drawProg();
}
const momentItems = a => (a.moments || []).slice().sort((x, y) => x.at - y.at).map(m => ({ m, a }));

/* ---------- the full-screen viewer ---------- */
const V = { items: [], i: 0, from: '' };
const slideHTML = x => `<div class="mv-slide" data-sid="${esc(x.m.id)}">${M.get(x.m.id) ? `<img src="${esc(M.get(x.m.id).src)}" alt="${esc(x.m.cap || x.a.title)}">` : ''}</div>`;
async function fillSlides() {   // the full pictures of this moment and its neighbours
  const near = V.items.slice(Math.max(0, V.i - 1), V.i + 2), g = V.items;
  await getMoments(near.map(x => x.m.id));
  if (g !== V.items) return;
  for (const x of near) {
    const sl = [...document.querySelectorAll('#mvStage .mv-slide')].find(e => e.dataset.sid === x.m.id);
    if (sl && !sl.querySelector('img') && M.get(x.m.id)) sl.innerHTML = `<img src="${esc(M.get(x.m.id).src)}" alt="${esc(x.m.cap || x.a.title)}">`;
  }
}
async function openViewer(items, i) {
  if (!items.length) return;
  V.items = items; V.i = i; V.from = S.open ? 'sheet' : 'wall';
  await getMoments(items.slice(Math.max(0, i - 1), i + 2).map(x => x.m.id));   // the full pictures come a few at a time, never all of a big show
  const slides = () => V.items.map(slideHTML).join('');
  const d = layer('anViewL', `<div class="mv" role="dialog" aria-modal="true" aria-label="Moment"><div class="mv-top"><button type="button" aria-label="Close" data-vx>${XI(22)}</button><div class="t" id="mvT"></div><button type="button" aria-label="Edit caption and episode" data-vedit>${PEN}</button><button type="button" aria-label="Remove this moment" data-vdel>${BIN}</button></div>
    <div class="mv-mid"><div class="mv-sw"><button class="mv-nav pv" type="button" aria-label="Previous moment" data-vprev>‹</button><button class="mv-nav nx" type="button" aria-label="Next moment" data-vnext>›</button><div class="mv-stage" id="mvStage">${slides()}</div></div><div class="mv-info" id="mvInfo"></div></div></div>`);
  d.onclick = e => {
    if (e.target.closest('[data-vx]')) return closeViewer();
    if (e.target.closest('[data-vedit]')) return editMoment();
    if (e.target.closest('[data-vdel]')) return removeMoment();
    if (e.target.closest('[data-vprev]')) return goMoment(V.i - 1);
    if (e.target.closest('[data-vnext]')) return goMoment(V.i + 1);
    const dot = e.target.closest('[data-dot]'); if (dot) goMoment(+dot.dataset.dot);
  };
  const st = d.querySelector('#mvStage');
  let tm; st.addEventListener('scroll', () => { clearTimeout(tm); tm = setTimeout(() => { const j = Math.round(st.scrollLeft / st.clientWidth); if (j !== V.i && j >= 0 && j < V.items.length) { V.i = j; drawInfo(); fillSlides(); } }, 60); });
  st.scrollLeft = V.i * st.clientWidth; drawInfo(); fillSlides();
  requestAnimationFrame(() => { st.scrollLeft = V.i * st.clientWidth; });
}
function drawInfo() {
  const x = V.items[V.i]; if (!x) return;
  $('#mvT').innerHTML = `${esc(x.a.title)}<small>Moment ${V.i + 1} of ${V.items.length}</small>`;
  const n = V.items.length;
  const pv = $('#anViewL [data-vprev]'), nx = $('#anViewL [data-vnext]'); if (pv) pv.hidden = V.i <= 0; if (nx) nx.hidden = V.i >= n - 1;
  $('#mvInfo').innerHTML = `${x.m.cap ? `<p class="c">${esc(x.m.cap)}</p>` : ''}${x.m.ep ? `<span class="ep">${esc(epLabel(x.m.ep))}</span>` : ''}${n > 1 && n <= 14 ? `<div class="mv-dots">${V.items.map((_, i) => `<i class="${i === V.i ? 'on' : ''}" data-dot="${i}"></i>`).join('')}</div>` : ''}`;
}
function goMoment(j) {
  j = Math.max(0, Math.min(V.items.length - 1, j)); const st = $('#mvStage'); if (!st) return;
  V.i = j; st.scrollTo({ left: j * st.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); drawInfo(); fillSlides();
}
function closeViewer() { closeLayer('anViewL'); if (S.open) fillStrip(); }
function editMoment() {
  const x = V.items[V.i]; if (!x) return;
  const mv = $('#anViewL .mv'); if ($('#mvEdit')) return;
  mv.insertAdjacentHTML('beforeend', `<div class="mv-edit" id="mvEdit" role="dialog" aria-label="Edit moment"><div class="mv-card"><label class="fl">Caption<input class="f" id="mvCap" maxlength="200" value="${esc(x.m.cap || '')}" placeholder="What is this scene?"></label><label class="fl">Episode<input class="f" id="mvEp" maxlength="12" value="${esc(x.m.ep || '')}" placeholder="e.g. 7" inputmode="numeric"></label><div class="an-foot" style="padding:.8rem 0 0;border:0;background:none"><button class="btn ghost" type="button" data-ec>Cancel</button><button class="btn sea" type="button" data-es>Save</button></div></div></div>`);
  const ed = $('#mvEdit'); ed.querySelector('#mvCap').focus();
  const done = ok => {
    if (ok) {
      const cap = $('#mvCap').value.trim(), ep = $('#mvEp').value.trim(), a = A.get(x.a.id);
      if (a) { a.moments = a.moments.map(m => m.id === x.m.id ? { ...m, cap, ep } : m); save(a); x.m = a.moments.find(m => m.id === x.m.id); x.a = a; if (S.open && S.open.rec.id === a.id) S.open.rec.moments = a.moments; if (visible()) render(); }
    }
    ed.remove(); drawInfo();
  };
  ed.onclick = e => { if (e.target.closest('[data-ec]')) done(false); else if (e.target.closest('[data-es]')) done(true); };
  ed.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); done(true); } };
}
function removeMoment() {
  const x = V.items[V.i]; if (!x) return;
  const a = A.get(x.a.id); if (!a) return;
  const e = ctx.toTrash('moment', { title: a.title, animeId: a.id, moment: { ...x.m } });
  a.moments = a.moments.filter(m => m.id !== x.m.id); save(a);
  if (S.open && S.open.rec.id === a.id) S.open.rec.moments = a.moments;
  V.items.splice(V.i, 1); if (visible()) render();
  ctx.movedToTrash(e);
  if (!V.items.length) { closeViewer(); return; }
  V.i = Math.min(V.i, V.items.length - 1);
  rebuildSlides();
}
function rebuildSlides() {
  const st = $('#mvStage'); if (!st) return;
  st.innerHTML = V.items.map(slideHTML).join('');
  st.scrollLeft = V.i * st.clientWidth; drawInfo(); fillSlides();
}
async function openWall(mid) {
  const w = wallOf(listOf().filter(a => passes(a, chip) && (!query.trim() || matches(a, query))));
  const items = w.map(({ m, a }) => ({ m, a })), i = items.findIndex(x => x.m.id === mid);
  if (i >= 0) openViewer(items, i);
}

/* ---------- Fill in ---------- */
const FILL = { skip: new Set() };
async function openFill() {
  const todo = listOf().filter(a => !hasDetails(a)).sort(byAdded);
  if (!todo.length) return;
  const d = layer('anFillL', sheetHTML('anFillS', 'Fill in details', 'Fill in details',
    `<p class="an-facts" style="margin:0 0 .9rem">Best match for each show, from MyAnimeList first, then AniList.</p><div class="an-fill" id="anFillList">${todo.map(a => `<div class="an-fi" data-fid="${esc(a.id)}"><p class="was">You typed <b>“${esc(a.title)}”</b></p><div class="fi-body"><p class="an-facts">Looking…</p></div></div>`).join('')}</div>`,
    `<button class="btn ghost" type="button" data-close>Done</button>`));
  const hits = new Map();
  d.onclick = e => {
    if (e.target.closest('[data-close]')) return closeLayer('anFillL');
    const row = e.target.closest('[data-fid]'), b = e.target.closest('[data-fa]'); if (!row || !b) return;
    const id = row.dataset.fid, a = A.get(id), s = hits.get(id);
    if (b.dataset.fa === 'no') row.remove();
    else if (b.dataset.fa === 'use' && a && s) { save(withDetails(a, s)); keepPoster(id); row.querySelector('.fi-body').innerHTML = '<p class="an-facts">Filled in.</p>'; setTimeout(() => row.remove(), 600); render(); }
    else if (b.dataset.fa === 'hand') { closeLayer('anFillL'); openAdd({ fill: id, q: a ? a.title : '' }); }
  };
  const L = await lookup();
  for (let i = 0; i < todo.length; i++) {
    const a = todo[i], row = () => document.querySelector(`#anFillList [data-fid="${a.id}"] .fi-body`);
    if (!layers.has('anFillL')) return;
    let r = { show: null };
    if (!L) r = { show: null, error: 'x' };
    else { try { r = await L.bestMatch(a.title, { timeoutMs: L.LOOKUP_TIMEOUT_MS }); } catch (e) { r = { show: null, error: String(e) }; } }
    const el = row(); if (!el) { if (!layers.has('anFillL')) return; continue; }
    if (r.show) {
      hits.set(a.id, r.show); const s = r.show, src = r.source === 'anilist' ? 'AniList' : 'MyAnimeList';
      el.innerHTML = `<div class="hit">${s.poster ? `<div class="an-pos"><img src="${esc(s.poster)}" alt=""></div>` : plainPoster(s)}<div style="min-width:0"><b>${esc(s.title)}<span class="an-src">${src}</span></b><span class="m">${esc([s.year || (s.aired || '').slice(0, 4), s.type, epsText(s)].filter(Boolean).join(' · '))}</span></div></div><div class="btns"><button class="btn ghost" type="button" data-fa="no">Not this one</button><button class="btn sea" type="button" data-fa="use">Use this</button></div>`;
    } else {
      el.innerHTML = `<div class="hit"><div style="min-width:0"><b style="font-weight:500;font-style:italic;color:var(--muted)">${r.error ? 'Couldn’t look this up (offline?)' : 'No match on either site'}</b></div></div><div class="btns"><button class="btn ghost" type="button" data-fa="hand">Search by hand</button></div>`;
    }
    if (i < todo.length - 1) await new Promise(res => setTimeout(res, FILL.delay ?? 400));   // Jikan allows three requests a second
  }
}

/* ---------- trash ---------- */
// {kind:'anime', title, anime: the show as it was, with its moments' index; the pictures stay as records}
// {kind:'moment', title (the show's), animeId, moment: {id, cap, ep, at}; the picture stays as a record}
export function trashParts(e) {
  if (e.kind === 'anime') {
    const a = e.anime || {}, n = (a.moments || []).length;
    return { what: 'Anime', stripe: 'var(--wave)', body: `<p class="tr-meta">${esc([placeName(a.source), epsText(a), n ? plural(n, 'moment') : ''].filter(Boolean).join(' · ') || 'No details')}</p>` };
  }
  const m = e.moment || {};
  return { what: 'Moment', stripe: 'var(--wave)', body: `<p class="q">${esc(m.cap || 'A saved scene')}</p><p class="tr-meta">${esc(m.ep ? epLabel(m.ep) : 'Picture')}</p>` };
}
export async function restore(e) {
  const d = db();
  if (e.kind === 'anime') {
    const a = e.anime; if (!a || !a.id) { d.del('trash:' + e.id); return ''; }
    if (!A.has(a.id)) { a.up = Date.now(); mine.set(a.id, a.up); d.put('anime:' + a.id, a); A.set(a.id, a); }
    d.del('trash:' + e.id); return '';
  }
  let a = A.get(e.animeId) || await d.get('anime:' + e.animeId);
  if (!a) return 'Can’t restore: that show is gone. If it’s in the Trash, restore it first.';
  A.set(a.id, a);
  if (!(a.moments || []).some(m => m.id === e.moment.id)) { a.moments = [...(a.moments || []), e.moment].sort((x, y) => x.at - y.at); save(a); }
  d.del('trash:' + e.id); return '';
}
export async function forget(e, d) {
  if (e.kind === 'anime' && e.anime) {
    if (!(await d.get('anime:' + e.anime.id))) for (const m of e.anime.moments || []) { d.del('moment:' + m.id); d.del('momentthumb:' + m.id); }
  } else if (e.kind === 'moment' && e.moment) {
    const a = await d.get('anime:' + e.animeId);
    if (!a || !(a.moments || []).some(m => m.id === e.moment.id)) { d.del('moment:' + e.moment.id); d.del('momentthumb:' + e.moment.id); }
  }
}
// a show or moment back from a backup leaves the Trash
export async function untrash(ids) {
  const s = new Set(ids); if (!s.size) return;
  try { (await db().all('trash:')).forEach(e => { if (e.kind === 'anime' && e.anime && s.has(e.anime.id)) db().del('trash:' + e.id); }); } catch (x) {}
}
export function refresh() { if (visible()) { loaded ? render() : load().then(render); } }
export const isOpen = visible;
export const isBusy = () => UP.busy;

/* ---------- opening ---------- */
// the top overlay (not the page itself): the caption editor, then the viewer, Add or Fill in
function closeTop() {
  if ($('#mvEdit')) { $('#mvEdit').remove(); drawInfo(); return true; }
  const top = [...layers.keys()].filter(n => n !== 'anSheetL').pop();
  if (!top) return false;
  top === 'anViewL' ? closeViewer() : closeLayer(top);
  return true;
}
// The address says where we are (app.js applyRoute calls this for ?view=anime[&show=<id>]); Back, which closes the
// page, is handled by the popstate listener below, so the list is left as it is (scroll, filter, search).
export async function route(id) {
  if (!visible()) return open({ nav: 'none', show: id });
  if (!id) return;
  if (S.open && S.open.rec.id === id) return;
  await load(); const a = A.get(id);
  if (a) openShow(a, false, { nav: 'none' }); else unknownShow();
}
function unknownShow() { ctx.toast('That show isn’t on your list'); history.replaceState(history.state, '', listUrl()); }
export async function open(o = {}) {
  build(); chip = 'all'; query = ''; $('#anQ').value = '';
  ctx.show('anime'); window.scrollTo(0, 0);
  if (o.nav !== 'none') history.pushState({ own: 'anime' }, '', listUrl());
  $('#anBody').innerHTML = '<div class="empty">Gathering your anime…</div>';
  await load(); render();
  if (o.show) { const a = A.get(o.show); a ? openShow(a, false, { nav: 'none' }) : unknownShow(); }
}
export function init(c) {
  ctx = c; const sv = ctx.ls.get('anlayout', 'm'); lay = LAYOUTS.some(l => l[0] === sv) ? sv : 'm'; build();
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (closeTop()) { e.preventDefault(); return; }
      if (S.open) { finish({ save: !S.open.isNew && dirty() }); e.preventDefault(); }
    } else if (layers.has('anViewL') && !$('#mvEdit') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { goMoment(V.i + (e.key === 'ArrowRight' ? 1 : -1)); e.preventDefault(); }
  });
  // Back: an overlay closes first (and the entry Back used comes back); else the page closes, keeping a saved show's changes
  addEventListener('popstate', () => {
    if (backing) { backed(); return; }   // the Back this page asked for
    if (closeTop()) { const h = here(); if (h) history.pushState(h.state, '', h.url); return; }
    if (S.open) finish({ save: !S.open.isNew && dirty(), nav: false });
  });
  addEventListener('resize', () => grow($('#anOtherIn')));
  window.__anime = { fillDelay: ms => { FILL.delay = ms; } };
}
