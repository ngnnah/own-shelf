import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { searchAnime, bestMatch, titleScore, fromJikan, fromAniList, LOOKUP_TIMEOUT_MS, resetLookup, JIKAN_DOWN_MS, malScore, scoreFromMalPage } from '../anime-lookup.js';

const jikanItem = (o = {}) => ({
  mal_id: 9001, url: 'https://myanimelist.net/anime/9001/Made_Up', title: 'Sora no Test', title_english: 'Test of the Sky',
  title_japanese: 'テストの空', type: 'TV', episodes: 12, aired: { from: '2023-09-29T00:00:00+00:00' }, year: 2023,
  synopsis: 'A made-up story.\n\n[Written by MAL Rewrite]', score: 8.73,
  images: { webp: { large_image_url: 'https://cdn.example/a.webp' }, jpg: { large_image_url: 'https://cdn.example/a.jpg' } }, ...o,
});
const aniMedia = (o = {}) => ({
  id: 77, idMal: 9001, title: { romaji: 'Sora no Test', english: 'Test of the Sky', native: 'テストの空' }, format: 'TV_SHORT', episodes: 12,
  startDate: { year: 2023, month: 9, day: 29 }, seasonYear: 2023, description: 'A <i>made-up</i> story.<br><br>Fish &amp; chips &#39;n&#x27; more',
  coverImage: { large: 'https://s4.example/l.jpg', extraLarge: 'https://s4.example/xl.jpg' }, siteUrl: 'https://anilist.co/anime/77', ...o,
});

beforeEach(() => resetLookup());
const ok = body => ({ ok: true, status: 200, json: async () => body });
const bad = status => ({ ok: false, status, json: async () => ({}) });
const jikanOk = (...items) => ok({ data: items });
const aniOk = (...m) => ok({ data: { Page: { media: m } } });

// routes a call by URL; each handler may be a response or a function (url, init) -> response
function fake({ jikan, anilist }) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push(String(url));
    const h = String(url).includes('jikan') ? jikan : anilist;
    return typeof h === 'function' ? h(url, init) : h;
  };
  f.calls = calls;
  return f;
}
const hang = (_u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));

test('Jikan success maps a show', async () => {
  const f = fake({ jikan: jikanOk(jikanItem()), anilist: bad(500) });
  const r = await searchAnime('sora', { fetch: f });
  assert.equal(r.source, 'mal');
  assert.deepEqual(r.results[0], {
    source: 'mal', mal: 9001, anilist: null, title: 'Sora no Test', titleEn: 'Test of the Sky', titleJa: 'テストの空', type: 'TV', eps: 12,
    aired: '2023-09-29', year: 2023, synopsis: 'A made-up story.', poster: 'https://cdn.example/a.webp', url: 'https://myanimelist.net/anime/9001/Made_Up',
    malScore: 8.73,
  });
  assert.match(f.calls[0], /q=sora&limit=8&sfw=true/);
  assert.equal(f.calls.length, 1);
  assert.equal(LOOKUP_TIMEOUT_MS, 4000);
});

test('Jikan falls back to the jpg poster', () => {
  assert.equal(fromJikan(jikanItem({ images: { jpg: { large_image_url: 'j' } } })).poster, 'j');
  assert.equal(fromJikan(jikanItem({ images: {} })).poster, '');
});

test('Jikan timeout falls back to AniList', async () => {
  const f = fake({ jikan: hang, anilist: aniOk(aniMedia()) });
  const r = await searchAnime('sora', { fetch: f, timeoutMs: 20 });
  assert.equal(r.source, 'anilist');
  assert.equal(r.results[0].anilist, 77);
});

test('Jikan 429 falls back to AniList', async () => {
  const r = await searchAnime('sora', { fetch: fake({ jikan: bad(429), anilist: aniOk(aniMedia()) }) });
  assert.equal(r.source, 'anilist');
  assert.equal(r.results.length, 1);
});

test('Jikan empty falls back to AniList', async () => {
  const r = await searchAnime('sora', { fetch: fake({ jikan: jikanOk(), anilist: aniOk(aniMedia()) }) });
  assert.equal(r.source, 'anilist');
});

test('Jikan network error falls back to AniList', async () => {
  const r = await searchAnime('sora', { fetch: fake({ jikan: () => { throw new Error('offline'); }, anilist: aniOk(aniMedia()) }) });
  assert.equal(r.source, 'anilist');
});

test('both fail: no results, a source of null, an error, and no throw', async () => {
  const r = await searchAnime('sora', { fetch: fake({ jikan: hang, anilist: bad(500) }), timeoutMs: 20 });
  assert.deepEqual(r.results, []);
  assert.equal(r.source, null);
  assert.match(r.error, /jikan: timeout/);
  assert.match(r.error, /anilist: HTTP 500/);
  const e = await searchAnime('x', { fetch: () => { throw new Error('boom'); } });
  assert.equal(e.source, null);
  assert.ok(e.error);
});

test('both empty gives an error too', async () => {
  const r = await searchAnime('zzz', { fetch: fake({ jikan: jikanOk(), anilist: aniOk() }) });
  assert.deepEqual([r.source, r.results.length, typeof r.error], [null, 0, 'string']);
});

test("a caller's signal aborts both sites", async () => {
  const ctl = new AbortController();
  const f = fake({ jikan: hang, anilist: hang });
  const p = searchAnime('sora', { fetch: f, signal: ctl.signal, timeoutMs: 5000 });
  setTimeout(() => ctl.abort(), 20);
  const r = await p;
  assert.equal(r.source, null);
  assert.equal(f.calls.length, 1);
});

test('AniList: tags stripped, entities decoded, format mapped, MAL url preferred', () => {
  const s = fromAniList(aniMedia());
  assert.equal(s.synopsis, "A made-up story.\n\nFish & chips 'n' more");
  assert.equal(s.type, 'TV');
  assert.equal(s.url, 'https://myanimelist.net/anime/9001');
  assert.equal(s.poster, 'https://s4.example/xl.jpg');
  assert.equal(s.titleEn, 'Test of the Sky');
  assert.equal(fromAniList(aniMedia({ idMal: null })).url, 'https://anilist.co/anime/77');
  assert.equal(fromAniList(aniMedia({ idMal: null })).mal, null);
  const fm = f => fromAniList(aniMedia({ format: f })).type;
  assert.deepEqual(['MOVIE', 'OVA', 'ONA', 'SPECIAL', 'MUSIC'].map(fm), ['Movie', 'OVA', 'ONA', 'Special', 'Music']);
});

test('AniList request is a GraphQL POST', async () => {
  let seen;
  await searchAnime('sora', { fetch: fake({ jikan: bad(500), anilist: (u, init) => { seen = init; return aniOk(aniMedia()); } }) });
  assert.equal(seen.method, 'POST');
  const b = JSON.parse(seen.body);
  assert.equal(b.variables.q, 'sora');
  assert.match(b.query, /Page\(perPage:8\)/);
});

test('aired dates with missing parts', () => {
  const a = sd => fromAniList(aniMedia({ startDate: sd, seasonYear: null })).aired;
  assert.equal(a({ year: 2023, month: 9, day: 29 }), '2023-09-29');
  assert.equal(a({ year: 2023, month: 9, day: null }), '2023-09');
  assert.equal(a({ year: 2023, month: null, day: null }), '2023');
  assert.equal(a({ year: null, month: null, day: null }), '');
  assert.equal(fromJikan(jikanItem({ aired: { from: null }, year: 2020 })).aired, '2020');
  assert.equal(fromJikan(jikanItem({ aired: { from: null }, year: null })).aired, '');
  assert.equal(fromJikan(jikanItem({ aired: { from: null }, year: null })).year, null);
  assert.equal(fromJikan(jikanItem({ episodes: null })).eps, null);
});

test('titleScore: frieren', () => {
  const a = { title: 'Sousou no Frieren', titleEn: 'Frieren: Beyond Journey\'s End', titleJa: '葬送のフリーレン' };
  assert.ok(titleScore('frieren', a) >= 0.9);
  assert.ok(titleScore('frieren', { title: 'Sousou no Frieren' }) >= 0.7);
  assert.ok(titleScore('Frieren: Beyond Journey\'s End', { title: 'x', titleEn: a.titleEn }) === 1);
  assert.ok(titleScore('frieren beyond journeys end', { title: 'x', titleEn: a.titleEn }) >= 0.95);
});

test('titleScore: season variants', () => {
  const s2 = { title: 'Made Up Hero 2nd Season' };
  assert.ok(titleScore('Made Up Hero Season 2', s2) >= 0.95);
  assert.ok(titleScore('Made Up Hero S2', s2) >= 0.95);
  assert.ok(titleScore('Made Up Hero 2nd Season', { title: 'Made Up Hero Season 2' }) >= 0.95);
  assert.ok(titleScore('Made Up Hero Season 2', { title: 'Made Up Hero' }) < titleScore('Made Up Hero Season 2', s2));
  assert.ok(titleScore('Made Up Hero', { title: 'Made Up Hero' }) > titleScore('Made Up Hero', s2));
});

test('titleScore: case, accents, punctuation, "The"', () => {
  assert.equal(titleScore('pokémon', { title: 'Pokemon' }), 1);
  assert.equal(titleScore('THE MADE-UP  HERO!', { title: 'Made Up Hero' }), 1);
  assert.equal(titleScore("Hero's Quest", { title: 'Heros Quest' }), 1);
  assert.equal(titleScore('Made Up Hero', { title: 'x', titleJa: 'Made Up Hero' }), 1);
});

test('titleScore: a different title scores under 0.5', () => {
  assert.ok(titleScore('naruto', { title: 'Sousou no Frieren', titleEn: 'Frieren: Beyond Journey\'s End' }) < 0.5);
  assert.ok(titleScore('one piece', { title: 'Sora no Test', titleEn: 'Test of the Sky' }) < 0.5);
  assert.equal(titleScore('', { title: 'x' }), 0);
});

test('bestMatch returns the top result with its score', async () => {
  const f = fake({ jikan: jikanOk(jikanItem()), anilist: bad(500) });
  const r = await bestMatch('Sora no Test', { fetch: f });
  assert.equal(r.show.mal, 9001);
  assert.equal(r.source, 'mal');
  assert.equal(r.score, 1);
});

test('bestMatch gives null under 0.5, and on failure', async () => {
  const r = await bestMatch('completely different', { fetch: fake({ jikan: jikanOk(jikanItem()), anilist: bad(500) }) });
  assert.equal(r.show, null);
  assert.ok(r.score < 0.5);
  const e = await bestMatch('x', { fetch: fake({ jikan: bad(429), anilist: bad(500) }) });
  assert.equal(e.show, null);
  assert.equal(e.source, null);
  assert.ok(e.error);
});

// Jikan down: skipped for ten minutes
const realNow = Date.now;
test('after a Jikan failure, Jikan is skipped for ten minutes, then asked again', async () => {
  let now = 1e12; Date.now = () => now;
  try {
    const f = fake({ jikan: bad(503), anilist: aniOk(aniMedia()) });
    const a = await searchAnime('sora', { fetch: f });
    assert.equal(a.source, 'anilist');
    assert.equal(f.calls.filter(u => u.includes('jikan')).length, 1);
    now += 60_000;
    const b = await searchAnime('sora', { fetch: f });
    assert.equal(b.source, 'anilist');
    assert.equal(f.calls.filter(u => u.includes('jikan')).length, 1, 'no second Jikan call within ten minutes');
    now += JIKAN_DOWN_MS;
    const g = fake({ jikan: jikanOk(jikanItem()), anilist: aniOk(aniMedia()) });
    const c = await searchAnime('sora', { fetch: g });
    assert.equal(c.source, 'mal', 'MAL is first again once the pause is over');
  } finally { Date.now = realNow; }
});
test('a timeout, a network error and a 429 start the pause; an empty answer or a 404 do not', async () => {
  for (const [jikan, down] of [[() => { throw new Error('Failed to fetch'); }, true], [bad(429), true], [bad(500), true], [bad(404), false], [jikanOk(), false]]) {
    resetLookup();
    const f = fake({ jikan, anilist: aniOk(aniMedia()) });
    await searchAnime('sora', { fetch: f });
    await searchAnime('sora', { fetch: f });
    assert.equal(f.calls.filter(u => u.includes('jikan')).length, down ? 1 : 2);
  }
  resetLookup();
  const slow = fake({ jikan: (u, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted')))), anilist: aniOk(aniMedia()) });
  await searchAnime('sora', { fetch: slow, timeoutMs: 20 });
  await searchAnime('sora', { fetch: slow, timeoutMs: 20 });
  assert.equal(slow.calls.filter(u => u.includes('jikan')).length, 1, 'a timeout starts the pause');
});
test('a caller aborting is not a Jikan failure', async () => {
  const ctl = new AbortController(); ctl.abort();
  const f = fake({ jikan: jikanOk(jikanItem()), anilist: aniOk(aniMedia()) });
  await searchAnime('sora', { fetch: f, signal: ctl.signal });
  const g = fake({ jikan: jikanOk(jikanItem()), anilist: aniOk(aniMedia()) });
  assert.equal((await searchAnime('sora', { fetch: g })).source, 'mal');
});
test('bestMatch goes straight to AniList while Jikan is paused', async () => {
  const f = fake({ jikan: bad(500), anilist: aniOk(aniMedia()) });
  await bestMatch('Sora no Test', { fetch: f });
  const n = f.calls.filter(u => u.includes('jikan')).length;
  const r = await bestMatch('Sora no Test', { fetch: f });
  assert.equal(r.source, 'anilist');
  assert.equal(f.calls.filter(u => u.includes('jikan')).length, n);
});

// ---- MyAnimeList's score ----

const page = score => `<div class="score" data-title="score"><div class="score-label score-9" itemprop="ratingValue" class="x">${score}</div></div>`;

test('fromJikan: no score (not yet aired) is null; AniList has no MAL score', () => {
  assert.equal(fromJikan(jikanItem({ score: null })).malScore, null);
  assert.equal(fromJikan(jikanItem({ score: 0 })).malScore, null);
  assert.equal(fromAniList(aniMedia()).malScore, undefined);
});

test('scoreFromMalPage reads ratingValue, null without one', () => {
  assert.equal(scoreFromMalPage('<span itemprop="ratingValue" class="score-label score-9">9.24</span>'), 9.24);
  assert.equal(scoreFromMalPage(page('7.1')), 7.1);
  assert.equal(scoreFromMalPage('<span itemprop="ratingValue">N/A</span>'), null);
  assert.equal(scoreFromMalPage(''), null);
  assert.equal(scoreFromMalPage(null), null);
});

test('malScore asks Jikan by MAL id first', async () => {
  const f = fake({ jikan: ok({ data: { mal_id: 52991, score: 9.24 } }) });
  let paged = 0;
  const r = await malScore(52991, { fetch: f, fetchPage: async () => { paged++; return page('1.00'); } });
  assert.deepEqual(r, { score: 9.24, source: 'jikan' });
  assert.equal(f.calls[0], 'https://api.jikan.moe/v4/anime/52991');
  assert.equal(paged, 0);
});

test('malScore: Jikan answers with no score yet -> null, no error', async () => {
  const r = await malScore(1, { fetch: fake({ jikan: ok({ data: { score: null } }) }) });
  assert.deepEqual(r, { score: null, source: 'jikan' });
});

test('malScore reads the MAL page when Jikan times out, then skips Jikan while it is down', async () => {
  const f = fake({ jikan: hang });
  const asked = [];
  const fetchPage = async url => { asked.push(url); return page('8.40'); };
  assert.deepEqual(await malScore(52991, { fetch: f, fetchPage, timeoutMs: 20 }), { score: 8.4, source: 'page' });
  assert.deepEqual(asked, ['https://myanimelist.net/anime/52991']);
  assert.deepEqual(await malScore(7, { fetch: f, fetchPage, timeoutMs: 20 }), { score: 8.4, source: 'page' });
  assert.equal(f.calls.length, 1); // the second went straight to the page
});

test('malScore: a 404 from Jikan does not mark it down; the page still answers', async () => {
  const f = fake({ jikan: bad(404) });
  const r = await malScore(5, { fetch: f, fetchPage: async () => page('6.5') });
  assert.equal(r.score, 6.5);
  await malScore(6, { fetch: f, fetchPage: async () => page('6.5') });
  assert.equal(f.calls.length, 2);
});

test('malScore: neither answers -> an error, so the caller tries again later', async () => {
  const noHelper = await malScore(5, { fetch: fake({ jikan: bad(503) }), fetchPage: async () => null });
  assert.equal(noHelper.score, null);
  assert.match(noHelper.error, /jikan: HTTP 503; page: no way to fetch it/);
  resetLookup();
  const thrown = await malScore(5, { fetch: fake({ jikan: bad(500) }), fetchPage: async () => { throw new Error('The site answered 403.'); } });
  assert.match(thrown.error, /page: The site answered 403/);
  resetLookup();
  const none = await malScore(5, { fetch: fake({ jikan: bad(500) }) });
  assert.match(none.error, /^jikan: HTTP 500$/);
  assert.match((await malScore(null)).error, /no MAL id/);
});
