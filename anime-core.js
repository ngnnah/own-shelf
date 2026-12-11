// The anime list's logic with no page in it: what status a show has, the stats line, the sections, search, the card's
// lines. A show is one record `anime:<id>` (see HANDOFF "Anime"): {id, mal, anilist, title, titleEn, titleJa, type, eps,
// aired, year, synopsis, poster, url, malScore (MyAnimeList's score, null when it has none) and malScoreAt (ms, when it
// was read), source (the place watched), started, finished (YYYY-MM-DD, Nhat's own dates), dropped, score (Nhat's own
// 1-5), tags, note, moments: [{id, cap, ep, at}], added, up}.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const isYmd = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parts = s => s.split('-').map(Number);
const dayNo = s => { const [y, m, d] = parts(s); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
// 'dropped' overrides; else Finished; else Started; else To watch
export const statusOf = a => a.dropped ? 'dropped' : isYmd(a.finished) ? 'finished' : isYmd(a.started) ? 'watching' : 'towatch';
export const STATUS_NAME = { dropped: 'Dropped', finished: 'Finished', watching: 'Watching', towatch: 'To watch' };
// "Day 38": the day of watching, the start day being day 1; null before the start or without one
export const dayCount = (a, today) => isYmd(a.started) && isYmd(today) && dayNo(today) >= dayNo(a.started) ? dayNo(today) - dayNo(a.started) + 1 : null;
// "Nov 2", with the year when it isn't this one
export const dateShort = (s, today) => { if (!isYmd(s)) return ''; const [y, m, d] = parts(s); return `${MON[m - 1]} ${d}` + (isYmd(today) && y !== parts(today)[0] ? ` ${y}` : ''); };
export const dateLong = s => { if (!s) return ''; const p = String(s).split('-').map(Number), [y, m, d] = p; return d ? `${d} ${MON[m - 1]} ${y}` : m ? `${MON[m - 1]} ${y}` : String(y); };
export const sinceLabel = (a, today) => isYmd(a.started) ? 'Since ' + dateShort(a.started, today) : '';
export const hasDetails = a => !!(a.mal || a.anilist || a.synopsis || a.poster || a.eps || a.type || a.aired);
// a place can be pasted text, and a link is welcome there: it shows as its host on cards, chips and the Trash
export const isLink = s => /^(https?:\/\/|www\.)\S/i.test(String(s || '').trim());
// the address to open: http(s) only, with a host that has a dot (so a half-typed "https://crunch" isn't one yet);
// www. gets https://; '' for anything else
export function linkHref(s) {
  s = String(s || '').trim(); if (!isLink(s)) return '';
  const u = /^www\./i.test(s) ? 'https://' + s : s;
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) && /[^.]\.[^.]/.test(x.hostname) ? u : ''; } catch (e) { return ''; }
}
// "crunchyroll.com" for a link, else the text as it is
export function placeName(s) {
  s = String(s || '').trim(); const h = linkHref(s);
  if (!h) return s;
  try { return new URL(h).hostname.replace(/^www\./i, '') || s; } catch (e) { return s; }
}
export const epsText = a => a.type === 'Movie' ? 'Movie' : a.eps > 0 ? `${a.eps} ${a.eps === 1 ? 'ep' : 'eps'}` : '';
// the card's second line: "Crunchyroll · 12 eps", or whichever part there is
export const metaLine = a => [placeName(a.source), epsText(a)].filter(Boolean).join(' · ');
// "2026: 14 finished · 3 watching · 5 to watch": finished counts this year's Finished dates; watching and to watch are as they stand
export function statsLine(list, today) {
  if (!list.length) return '';
  const y = String(today).slice(0, 4);
  const fin = list.filter(a => statusOf(a) === 'finished' && String(a.finished).startsWith(y)).length;
  return `${y}: ${fin} finished · ${list.filter(a => statusOf(a) === 'watching').length} watching · ${list.filter(a => statusOf(a) === 'towatch').length} to watch`;
}
// Watching: newest start first. To watch: oldest added first (the queue). Finished: newest Finished first, by year.
export const byStarted = (a, b) => (b.started > a.started ? 1 : b.started < a.started ? -1 : (b.added || 0) - (a.added || 0));
export const byFinished = (a, b) => (b.finished > a.finished ? 1 : b.finished < a.finished ? -1 : (b.up || 0) - (a.up || 0));
export const byAdded = (a, b) => (a.added || 0) - (b.added || 0);
export function groupFinished(list) {
  const out = [];
  for (const a of list.filter(x => statusOf(x) === 'finished').sort(byFinished)) {
    const y = a.finished.slice(0, 4), g = out.find(x => x.year === y);
    g ? g.items.push(a) : out.push({ year: y, items: [a] });
  }
  return out;
}
// accents and case folded, so "Tōmei" matches "tomei"
// curly quotes (what a phone keyboard types) fold to straight ones, so "didn’t" finds "Didn't"
export const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’ʼ′]/g, "'").replace(/[“”]/g, '"').toLowerCase();
// ---- search ----
// Every text a show is remembered by, folded once and kept with the record (a WeakMap keyed by the record and checked
// against its `up`, which every save bumps), so a keystroke only does substring tests on ready strings.
// Fields and their weights: titles 4 (5 at a word's start), picked phrases (My take) and places 3, your own words (the note) and moment captions 2, synopsis 1.
const FIELDS = [['titles', 4, 'in the title'], ['tags', 3, 'in your take'], ['place', 3, 'where you watch'], ['note', 2, 'in your take'], ['moms', 2, 'in a moment'], ['syn', 1, 'in the synopsis']];
const textOf = (a, f) => f === 'titles' ? [a.title, a.titleEn, a.titleJa] : f === 'tags' ? a.tags || [] : f === 'place' ? [a.source] : f === 'note' ? [a.note] : f === 'moms' ? (a.moments || []).map(m => m && m.cap) : [a.synopsis];
const keys = new WeakMap();
export function searchKey(a) {
  const c = keys.get(a); if (c && c.up === a.up) return c.k;
  const k = { years: yearsOf(a) };
  for (const [f] of FIELDS) k[f] = fold(textOf(a, f).filter(Boolean).join('\n'));
  keys.set(a, { up: a.up, k }); return k;
}
const yr = s => /^\d{4}/.test(String(s || '')) ? Number(String(s).slice(0, 4)) : null;
// The years a show counts for. aired: the year of its first-aired date (else `year`). Watched, from..to: Started's year
// through Finished's year. With no Finished date, a dropped show ends in the year it was started (there is no Dropped
// date), and a show still being watched runs on through the current year. Finished with no Started: its Finished year only.
export function yearsOf(a) {
  const s = isYmd(a.started) ? yr(a.started) : null, f = isYmd(a.finished) ? yr(a.finished) : null;
  let from = s ?? f, to = f ?? (s == null ? null : a.dropped ? s : Infinity);
  if (from != null && to < from) [from, to] = [to, from];
  return { aired: yr(a.aired) ?? (Number.isFinite(a.year) ? a.year : null), from, to };
}
export const isYearWord = w => /^(19\d\d|20\d\d|2100)$/.test(w);
const yearHit = (k, y, thisYear) => k.years.aired === y ? 'aired' : k.years.from != null && k.years.from <= y && y <= (k.years.to === Infinity ? Math.max(thisYear, k.years.from) : k.years.to) ? 'watched' : '';
export const queryWords = q => fold(q).split(/\s+/).filter(Boolean);
// The shows that match every word of q, best first (a stable sort: ties keep the list's order). A word matches a show
// when it is in any of its texts; a four-digit year (1900-2100) also matches by the year rule above. Returns
// [{a, score, hit}]; hit says where the first word the title doesn't hold was found: {label, field, word}, or
// {label: 'aired in 2026' | 'watched in 2026'} for a year; null when the title accounts for every word.
export function search(list, q, today = ymd()) {
  const words = queryWords(q); if (!words.length) return list.map(a => ({ a, score: 0, hit: null }));
  const thisYear = Number(String(today).slice(0, 4)), out = [];
  for (const a of list) {
    const k = searchKey(a); let score = 0, hit = null, ok = true;
    for (const w of words) {
      let best = 0, how = null;
      for (const [f, wt, label] of FIELDS) {
        const t = k[f]; if (!t.includes(w)) continue;
        const v = f === 'titles' && (t.startsWith(w) || t.includes('\n' + w) || t.includes(' ' + w)) ? wt + 1 : wt;
        if (v > best) { best = v; how = { label, field: f, word: w }; }
      }
      if (isYearWord(w)) { const y = Number(w), h = yearHit(k, y, thisYear); if (h && best < 3) { best = 3; how = { label: `${h === 'aired' ? 'aired' : 'watched'} in ${y}` }; } }
      if (!best) { ok = false; break; }
      score += best; if (!hit && how.field !== 'titles') hit = how;
    }
    if (ok) out.push({ a, score, hit });
  }
  return out.sort((x, y) => y.score - x.score);
}
export const matches = (a, q) => search([a], q).length > 0;
// A short piece of the field's own text around the word, for the card's "in your take: …" line; '' for a year hit
export function snippet(a, hit, max = 44) {
  if (!hit || !hit.field) return '';
  for (const t of textOf(a, hit.field).filter(Boolean).map(String)) {
    const chars = [...t], starts = []; let f = '';
    for (const ch of chars) { starts.push(f.length); f += fold(ch); }
    const at = f.indexOf(hit.word); if (at < 0) continue;
    let i = 0; while (i + 1 < chars.length && starts[i + 1] <= at) i++;
    let from = i > 20 ? i - 20 : 0; while (from > 0 && from < i && chars[from - 1] !== ' ') from++;   // start on a word
    const s = chars.slice(from, from + max).join('').replace(/\s+/g, ' ').trim();
    return (from > 0 ? '…' : '') + s + (from + max < chars.length ? '…' : '');
  }
  return '';
}
// the chips: All, the four statuses, then one per place, most used first
export function chipCounts(list) {
  const c = { all: list.length, watching: 0, finished: 0, towatch: 0, dropped: 0, moments: 0 }, places = new Map();
  for (const a of list) {
    c[statusOf(a)]++; c.moments += (a.moments || []).length;
    if (a.source) { const p = placeName(a.source); places.set(p, (places.get(p) || 0) + 1); }
  }
  return { ...c, places: [...places].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])) };
}
// a chip's filter: 'all', a status, 'moments' (shows the wall: not a filter on shows) or 'place:<name>'
export const passes = (a, chip) => chip === 'all' || chip === 'moments' || (chip.startsWith('place:') ? placeName(a.source) === chip.slice(6) : statusOf(a) === chip);
// Every moment of the listed shows, newest first: [{m: {id, cap, ep, at}, a: show}]
export const wallOf = list => list.flatMap(a => (a.moments || []).map(m => ({ m, a }))).sort((x, y) => (y.m.at || 0) - (x.m.at || 0));
// a new record from what the lookup found (or just a typed title)
export function fromShow(s, now = Date.now()) {
  const keep = ['mal', 'anilist', 'title', 'titleEn', 'titleJa', 'type', 'eps', 'aired', 'year', 'synopsis', 'poster', 'url', 'malScore'];
  const o = {}; for (const k of keep) if (s && s[k] != null && s[k] !== '') o[k] = s[k];
  if (o.malScore) o.malScoreAt = now;
  return { id: 'a' + now.toString(36) + Math.random().toString(36).slice(2, 6), tags: [], moments: [], added: now, up: now, ...o, title: String(o.title || '').trim() };
}
// the details a lookup gives, applied to an existing show (Fill in): its own words, dates and place stay
export function withDetails(a, s, now = Date.now()) {
  const keep = ['mal', 'anilist', 'titleEn', 'titleJa', 'type', 'eps', 'aired', 'year', 'synopsis', 'poster', 'url', 'malScore'];
  const o = { ...a, up: now }; for (const k of keep) if (s && s[k] != null && s[k] !== '') o[k] = s[k];
  if (s && s.malScore) o.malScoreAt = now;
  return o;
}
// "9.24": MyAnimeList's score as MAL shows it, two decimals; '' when there's none
export const malText = a => Number.isFinite(a.malScore) && a.malScore > 0 ? a.malScore.toFixed(2) : '';
// a show whose MAL score is missing or a week old, and that has a MAL id to ask with
export const SCORE_AGE_MS = 7 * 864e5;
export const scoreDue = (a, now = Date.now()) => Number.isFinite(a.mal) && !(a.malScoreAt > now - SCORE_AGE_MS);
