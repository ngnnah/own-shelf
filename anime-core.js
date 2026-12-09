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
// the address to open: http(s) only, www. gets https://; '' for anything else
export function linkHref(s) {
  s = String(s || '').trim(); if (!isLink(s)) return '';
  const u = /^www\./i.test(s) ? 'https://' + s : s;
  try { return /^https?:$/.test(new URL(u).protocol) ? u : ''; } catch (e) { return ''; }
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
export const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const hay = a => fold([a.title, a.titleEn, a.titleJa, a.note, ...(a.tags || []), ...(a.moments || []).map(m => m.cap)].filter(Boolean).join(' \n '));
export const matches = (a, q) => { const t = fold(q).split(/\s+/).filter(Boolean), h = hay(a); return t.every(x => h.includes(x)); };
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
