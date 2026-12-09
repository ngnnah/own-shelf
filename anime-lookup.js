// Looks up an anime's facts by title: MyAnimeList through Jikan first, AniList when Jikan fails, times out
// or finds nothing. No DOM use, no dependencies: runs in the page and under node --test.

export const LOOKUP_TIMEOUT_MS = 4000;

const JIKAN = 'https://api.jikan.moe/v4/anime';
const ANILIST = 'https://graphql.anilist.co';
const QUERY = `query($q:String){Page(perPage:8){media(search:$q,type:ANIME){id idMal title{romaji english native} format episodes startDate{year month day} seasonYear description(asHtml:false) coverImage{large extraLarge} siteUrl}}}`;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function plain(s) {
  if (!s) return '';
  return String(s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        try { return String.fromCodePoint(n); } catch { return m; }
      }
      return ENT[e.toLowerCase()] ?? m;
    })
    .replace(/\[Written by MAL Rewrite\]/gi, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim();
}

const pad = (n, w) => String(n).padStart(w, '0');
function airedFrom(y, m, d) {
  if (!y) return '';
  if (!m) return pad(y, 4);
  if (!d) return `${pad(y, 4)}-${pad(m, 2)}`;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

export function fromJikan(item) {
  const it = item || {};
  const date = typeof it.aired?.from === 'string' ? it.aired.from.slice(0, 10) : '';
  const aired = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : (it.year ? String(it.year) : '');
  const year = Number.isFinite(it.year) ? it.year : (aired ? Number(aired.slice(0, 4)) : null);
  const mal = Number.isFinite(it.mal_id) ? it.mal_id : null;
  return {
    source: 'mal', mal, anilist: null,
    title: it.title || '', titleEn: it.title_english || '', titleJa: it.title_japanese || '',
    type: it.type === 'TV Special' ? 'Special' : (it.type || ''),
    eps: Number.isFinite(it.episodes) ? it.episodes : null,
    aired, year,
    synopsis: plain(it.synopsis),
    poster: it.images?.webp?.large_image_url || it.images?.jpg?.large_image_url || '',
    url: it.url || (mal ? `https://myanimelist.net/anime/${mal}` : ''),
    malScore: Number.isFinite(it.score) && it.score > 0 ? it.score : null,
  };
}

const FORMATS = { TV: 'TV', TV_SHORT: 'TV', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music' };

export function fromAniList(media) {
  const m = media || {};
  const sd = m.startDate || {};
  const mal = Number.isFinite(m.idMal) ? m.idMal : null;
  const anilist = Number.isFinite(m.id) ? m.id : null;
  const year = sd.year || m.seasonYear || null;
  return {
    source: 'anilist', mal, anilist,
    title: m.title?.romaji || '', titleEn: m.title?.english || '', titleJa: m.title?.native || '',
    type: FORMATS[m.format] || '',
    eps: Number.isFinite(m.episodes) ? m.episodes : null,
    aired: airedFrom(sd.year, sd.month, sd.day), year,
    synopsis: plain(m.description),
    poster: m.coverImage?.extraLarge || m.coverImage?.large || '',
    url: mal ? `https://myanimelist.net/anime/${mal}` : (m.siteUrl || (anilist ? `https://anilist.co/anime/${anilist}` : '')),
  };
}

// fetch with a timeout; a caller's signal aborts it too. Throws on timeout, abort or network failure.
async function timedFetch(fetchFn, url, init, timeoutMs, signal) {
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
  const onAbort = () => ctl.abort();
  if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', onAbort, { once: true }); }
  try {
    const res = await fetchFn(url, { ...init, signal: ctl.signal });
    if (!res || !res.ok) throw new Error(`HTTP ${res ? res.status : 'none'}`);
    return await res.json();
  } catch (e) {
    if (timedOut) throw new Error('timeout');
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

// After Jikan (MyAnimeList's service) fails to answer (a timeout, a network error, 429 or 5xx), it is skipped for ten
// minutes, so repeated searches and Fill in go straight to AniList while it is down. MAL is first again once it's over.
export const JIKAN_DOWN_MS = 10 * 60 * 1000;
let jikanDownUntil = 0;
export function resetLookup() { jikanDownUntil = 0; }
const jikanDown = msg => msg === 'timeout' || !/^HTTP /.test(msg) || /^HTTP (429|5\d\d)$/.test(msg);

export async function searchAnime(query, { fetch: fetchFn = globalThis.fetch, timeoutMs = LOOKUP_TIMEOUT_MS, signal } = {}) {
  const q = String(query ?? '').trim();
  if (!q) return { source: null, results: [], error: 'empty query' };
  if (typeof fetchFn !== 'function') return { source: null, results: [], error: 'no fetch' };
  const errors = [];
  if (Date.now() < jikanDownUntil) errors.push('jikan: skipped, it was down a moment ago');
  else try {
    const url = `${JIKAN}?q=${encodeURIComponent(q)}&limit=8&sfw=true`;
    const j = await timedFetch(fetchFn, url, { headers: { Accept: 'application/json' } }, timeoutMs, signal);
    const results = (Array.isArray(j?.data) ? j.data : []).map(fromJikan);
    if (results.length) return { source: 'mal', results };
    errors.push('jikan: no results');
  } catch (e) {
    errors.push(`jikan: ${e?.message || e}`);
    if (!signal?.aborted && jikanDown(String(e?.message || e))) jikanDownUntil = Date.now() + JIKAN_DOWN_MS;
  }
  if (signal?.aborted) return { source: null, results: [], error: errors.join('; ') };
  try {
    const j = await timedFetch(fetchFn, ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { q } }),
    }, timeoutMs, signal);
    const results = (j?.data?.Page?.media || []).map(fromAniList);
    if (results.length) return { source: 'anilist', results };
    errors.push('anilist: no results');
  } catch (e) { errors.push(`anilist: ${e?.message || e}`); }
  return { source: null, results: [], error: errors.join('; ') };
}

// ---- MyAnimeList's score ----

// The score on a show's MyAnimeList page (its "ratingValue"), or null when the page has none (not yet aired, too few votes).
export function scoreFromMalPage(html) {
  const m = /itemprop="ratingValue"[^>]*>\s*(\d{1,2}(?:\.\d+)?)\s*</.exec(String(html || ''));
  const n = m ? Number(m[1]) : NaN;
  return n > 0 && n <= 10 ? n : null;
}

// MyAnimeList's score for the show with MAL id `mal`: Jikan first (skipped while it's down, as for searches), else the
// show's MAL page through fetchPage (url → its HTML, or null when there's no way to fetch it: the link-import helper
// needs sign-in). -> {score} when one answered (score null if MAL has none yet), {score: null, error} when none did.
export async function malScore(mal, { fetch: fetchFn = globalThis.fetch, fetchPage, timeoutMs = LOOKUP_TIMEOUT_MS } = {}) {
  if (!Number.isFinite(mal)) return { score: null, error: 'no MAL id' };
  const errors = [];
  if (Date.now() < jikanDownUntil) errors.push('jikan: skipped, it was down a moment ago');
  else if (typeof fetchFn !== 'function') errors.push('jikan: no fetch');
  else try {
    const j = await timedFetch(fetchFn, `${JIKAN}/${mal}`, { headers: { Accept: 'application/json' } }, timeoutMs);
    const s = j?.data?.score;
    return { score: Number.isFinite(s) && s > 0 ? s : null, source: 'jikan' };
  } catch (e) {
    errors.push(`jikan: ${e?.message || e}`);
    if (jikanDown(String(e?.message || e))) jikanDownUntil = Date.now() + JIKAN_DOWN_MS;
  }
  if (typeof fetchPage === 'function') {
    try {
      const html = await fetchPage(`https://myanimelist.net/anime/${mal}`);
      if (typeof html === 'string') return { score: scoreFromMalPage(html), source: 'page' };
      errors.push('page: no way to fetch it');
    } catch (e) { errors.push(`page: ${e?.message || e}`); }
  }
  return { score: null, error: errors.join('; ') };
}

// ---- matching ----

function norm(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[’'`]/g, '').replace(/&/g, ' and ');
}

// -> {tokens, season}: lowercase words without "the" and season markers
function prep(s) {
  let t = norm(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  let season = null;
  t = t.replace(/\b(?:season\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+season|s(\d+))\b/g, (_, a, b, c) => { season = Number(a || b || c); return ' '; });
  const tokens = t.split(/\s+/).filter(w => w && w !== 'the');
  return { tokens, season };
}

function score1(a, b) {
  if (!a.tokens.length || !b.tokens.length) return 0;
  let s;
  const ak = a.tokens.join(' '), bk = b.tokens.join(' ');
  if (ak === bk) s = 1;
  else {
    const bs = new Set(b.tokens), as = new Set(a.tokens);
    const common = [...as].filter(w => bs.has(w)).length;
    if (common === as.size) s = 0.7 + 0.3 * (as.size / bs.size);       // typed words all in the title
    else if (common === bs.size) s = 0.6 + 0.3 * (bs.size / as.size);  // title words all in what was typed
    else s = (2 * common / (as.size + bs.size)) * 0.7;
  }
  // a different season number counts against the match; a missing one means season 1
  const sa = a.season ?? 1, sb = b.season ?? 1;
  if (sa !== sb && (a.season != null || b.season != null)) s *= 0.7;
  return s;
}

export function titleScore(typed, show) {
  const a = prep(typed);
  const sh = show || {};
  let best = 0;
  for (const name of [sh.title, sh.titleEn, sh.titleJa]) {
    if (!name) continue;
    const variants = [name];
    const i = name.indexOf(':');
    if (i > 0) variants.push(name.slice(0, i));
    for (const v of variants) {
      const b = prep(v);
      // a subtitle-less variant inherits a season marker that sat after the colon
      if (v !== name && b.season == null) b.season = prep(name).season;
      best = Math.max(best, score1(a, b) * (v === name ? 1 : 0.95));
    }
  }
  return Math.max(0, Math.min(1, best));
}

export async function bestMatch(title, opts) {
  const r = await searchAnime(title, opts);
  if (!r.results.length) return { show: null, source: r.source, score: 0, error: r.error };
  let top = r.results[0], score = titleScore(title, top);
  const out = { source: r.source };
  if (score < 0.5) return { show: null, ...out, score };
  return { show: top, ...out, score };
}
