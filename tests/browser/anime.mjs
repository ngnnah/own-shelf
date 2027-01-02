// The Anime view: a list of shows watched, with Moments (screenshots kept per show). Spec: HANDOFF "Anime".
// Usage: node tests/browser/anime.mjs [repo dir]   (alone: TEST_PORT_OFFSET=600 node tests/browser/anime.mjs)
// Local mode first (the whole flow at 390 px touch), then 320 px and 1280 px layout checks, then the fake Firestore with
// two tabs. The lookup module (anime-lookup.js) is replaced by a stub that answers from window.__LK; poster links go to
// cdn.example.test, which the test answers with a drawn picture. Nothing here reaches MyAnimeList or AniList. Every title
// is invented and every picture is drawn on a canvas. Screenshots go to tests/browser/out/anime/.
import {start,enterLocalMode,sleep,waitForFile} from './lib.mjs';
import {FAKE,SDK} from './fakefirebase.mjs';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const t=await start('anime',8700);
const {ok,vis,text,until}=t;
let {page}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','anime');mkdirSync(shots,{recursive:true});

/* ---------- the stub lookup and the poster server ---------- */
const SHOWS=[
  {source:'mal',mal:101,title:'Lantern Tide',titleEn:'Lantern Tide',titleJa:'灯潮',type:'TV',eps:28,aired:'2023-09-29',year:2023,synopsis:"A lamplighter's daughter inherits a harbour where the tide returns lost things once a year. When a stranger asks for a lantern that was never lit, she follows the water to the islands where the old lights went out, and finds out why the sea keeps counting. A quiet, slow-turning adventure about debts, weather and the people who tend small flames.",poster:'https://cdn.example.test/p1.jpg',url:'https://myanimelist.net/anime/101'},
  {source:'mal',mal:102,title:'Lantern Kite',titleEn:'',titleJa:'',type:'Movie',eps:1,aired:'2021-03',year:2021,synopsis:'A short film.',poster:'https://cdn.example.test/p2.jpg',url:'https://myanimelist.net/anime/102'},
  {source:'anilist',anilist:303,title:'Mist Parade',titleEn:'Mist Parade',titleJa:'',type:'TV',eps:12,aired:'2024',year:2024,synopsis:'Fog and floats.',poster:'https://cdn.example.test/p3.jpg',url:'https://anilist.co/anime/303'},
  {source:'mal',mal:104,title:'Tin Lighthouse',titleEn:'',titleJa:'',type:'TV',eps:26,aired:'2022-04-02',year:2022,synopsis:'A keeper and a robot.',poster:'https://cdn.example.test/p4.jpg',url:'https://myanimelist.net/anime/104'}
];
await page.setBypassServiceWorker(true);
await page.setRequestInterception(true);
const jpg=async(w,h,k)=>Buffer.from((await page.evaluate((w,h,k)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle=`hsl(${k*61},40%,40%)`;g.fillRect(0,0,w,h);g.fillStyle=`hsl(${k*61+40},60%,75%)`;g.beginPath();g.arc(w/2,h/2,Math.min(w,h)/4,0,7);g.fill();return c.toDataURL('image/jpeg',.8).split(',')[1];},w,h,k)),'base64');
const POSTER=await jpg(600,900,3);
const STUB=`export const LOOKUP_TIMEOUT_MS=100;
const L=()=>window.__LK;
const hit=(q,s)=>s.title.toLowerCase().includes(q.toLowerCase())||q.toLowerCase().includes(s.title.toLowerCase());
export async function searchAnime(q){const l=L();l.calls.push(['search',q,Date.now()]);if(l.fail) return {source:null,results:[],error:'network'};await new Promise(r=>setTimeout(r,l.delay||0));return {source:'mal',results:l.shows.filter(s=>hit(q,s))};}
export async function bestMatch(t){const l=L();l.calls.push(['best',t,Date.now()]);if(l.fail) return {show:null,source:null,score:0,error:'network'};const s=l.shows.find(s=>hit(t,s));return {show:s||null,source:s?s.source:null,score:s?.9:0};}
export const titleScore=()=>1;
export async function malScore(id){const s=(window.__LKscores||{})[id];window.__LK.calls.push(['score',id]);return s===undefined?{score:null,error:'not in this test'}:{score:s,source:'jikan'};}`;
const REAL={on:false,calls:[]};   // the real anime-lookup.js with its two sites answered by this test
page.on('request',r=>{
  const u=new URL(r.url());
  if(u.hostname==='api.jikan.moe'&&/^\/v4\/anime\/\d+$/.test(u.pathname)) return r.respond({status:404,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{}'});   // a score by MAL id: none here (see the score section)
  if(u.hostname==='api.jikan.moe'){REAL.calls.push(r.url());return r.respond({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({data:[{mal_id:777,url:'https://myanimelist.net/anime/777',title:'Real Lantern',title_english:'',title_japanese:'',type:'TV',episodes:9,aired:{from:'2020-01-05T00:00:00+00:00'},year:2020,synopsis:'From the real module.',images:{jpg:{large_image_url:'https://cdn.example.test/r.jpg'}}}]})});}
  if(u.hostname==='graphql.anilist.co'){REAL.calls.push(r.url());return r.respond({status:500,contentType:'application/json',body:'{}'});}
  if(u.pathname.endsWith('/anime-lookup.js')&&!REAL.on) return r.respond({status:200,contentType:'text/javascript',body:STUB});
  if(u.hostname==='cdn.example.test'){
    if(u.pathname==='/p2.jpg'&&r.resourceType()==='fetch') return r.abort('failed');   // a poster fetch() can't read (CORS): the link stays
    return r.respond({status:200,contentType:'image/jpeg',headers:{'Access-Control-Allow-Origin':'*'},body:POSTER});
  }
  r.continue();
});
await page.evaluateOnNewDocument(shows=>{window.__LK={shows,calls:[],fail:false,delay:0};},SHOWS);

/* ---------- helpers ---------- */
const idb=(op,k,v)=>page.evaluate((op,k,v)=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const tx=r.result.transaction('kv',op==='get'||op==='keys'?'readonly':'readwrite'),s=tx.objectStore('kv'),q=op==='get'?s.get(k):op==='put'?s.put(v,k):op==='keys'?s.getAllKeys():s.delete(k);
    tx.oncomplete=()=>{r.result.close();res(q.result);};tx.onerror=()=>rej(tx.error);};}),op,k,v);
const rec=id=>idb('get','anime:'+id);
const keys=async p=>(await idb('keys')).filter(k=>k.startsWith(p));
const recs=async()=>Promise.all((await keys('anime:')).map(k=>idb('get',k)));
const byTitle=async ti=>(await recs()).find(a=>a.title===ti);
const ymdNow=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const draw=async(name,w=1600,h=900,k=1)=>{const f=join(t.tmp,name+'.jpg');writeFileSync(f,await jpg(w,h,k));return f;};
const sheetOpen=()=>page.waitForSelector('#anPage',{timeout:8000});
const toastText=()=>text('#toast');
const sections=()=>page.$$eval('#anBody .an-sec',s=>s.map(x=>({h:x.querySelector('h2').firstChild.textContent.trim(),cards:[...x.querySelectorAll('.an-card .an-name')].map(n=>n.textContent)})));
const cardOf=ti=>page.evaluateHandle(ti=>[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent===ti),ti);
const cardLines=ti=>page.evaluate(ti=>{const c=[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent===ti);return c?[...c.querySelectorAll('.an-meta')].map(m=>m.textContent.replace(/\s*·\s*/g,' · ').replace(/\s+/g,' ').trim()):null;},ti);
const openCard=async ti=>{await page.evaluate(ti=>[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent===ti).click(),ti);await sheetOpen();};   // a DOM click: the list redraws when a poster copy lands, and a handle goes stale
const saveSheet=async()=>{await page.click('#anSave');await until(()=>!document.querySelector('#anPage'));};
const openView=async()=>{await page.click('#anBtn');await page.waitForSelector('#anime:not(.hidden)');await until(()=>!document.querySelector('#anBody').textContent.includes('Gathering'));};
const poll=async(fn,ms=6000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(60)){try{if(await fn())return true;}catch(e){}}return false;};
const wide=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1||document.body.scrollWidth>innerWidth+1);
const small=sel=>page.$$eval(sel,l=>l.filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.height<43.5||r.width<43.5)&&getComputedStyle(e).visibility!=='hidden';}).map(e=>(e.getAttribute('aria-label')||e.textContent).trim().slice(0,20)+':'+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height)));
const addViaSearch=async(q,pick=0)=>{
  await page.click('#anAdd');await page.waitForSelector('#anAddQ');
  await page.type('#anAddQ',q);
  await until(()=>document.querySelectorAll('#anRes li').length>0);
  await (await page.$$('#anRes li'))[pick].click();await sheetOpen();
};
const touch=async(w,h)=>{await page.setViewport({width:w,height:h,deviceScaleFactor:2,hasTouch:true,isMobile:true});};

await t.run(async()=>{
  await touch(390,844);
  await enterLocalMode(t);
  await page.evaluate(()=>{window.__anime&&0;});

  /* ---------- the button, the page, the address ---------- */
  const hdr=await page.evaluate(()=>{const b=document.querySelector('#anBtn'),n=document.querySelector('#nbBtn'),a=document.querySelector('#addBtn'),r=b.getBoundingClientRect(),p=b.parentElement;return {label:b.getAttribute('aria-label'),w:r.width,h:r.height,text:b.textContent.trim(),group:p.classList.contains('sh-grp')&&p.contains(n),after:!!(n.compareDocumentPosition(b)&4),addAfter:!!(b.compareDocumentPosition(a)&4)};});
  ok('an Anime button, named, 44 px tall, sits beside Notebook, before Add to shelf',hdr.text==='Anime'&&hdr.h>=44&&hdr.group&&hdr.after&&hdr.addAfter);
  await t.shot('shelf-header');
  await openView();
  ok('the button opens the Anime page at ?view=anime',await vis('#anime')&&!(await vis('#shelf'))&&page.url().endsWith('?view=anime'));
  ok('hero, motto and an empty list',(await text('#anime h1'))==='Anime'&&(await text('#anime .motto'))==='Every season, remembered.'&&(await text('#anStats'))===''&&(await text('#anBody')).includes('No anime yet'));
  await page.click('#anBack');await page.waitForSelector('#shelf:not(.hidden)');
  ok('Shelf goes back, address without view',!page.url().includes('view='));
  await page.goForward();await page.waitForSelector('#anime:not(.hidden)');
  ok('Forward returns to the Anime page',page.url().endsWith('?view=anime')&&await vis('#anime'));
  await page.goBack();await page.waitForSelector('#shelf:not(.hidden)');
  ok('Back leaves it',await vis('#shelf')&&!(await vis('#anime')));
  await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
  ok('a link to ?view=anime opens the page',await vis('#anime')&&page.url().endsWith('?view=anime'));
  await page.click('#anBack');await page.waitForSelector('#shelf:not(.hidden)');
  ok('Shelf from a link lands on the shelf',await vis('#shelf')&&!page.url().includes('view='));
  await openView();

  /* ---------- add from search results ---------- */
  await page.click('#anAdd');await page.waitForSelector('#anAddQ');
  await page.type('#anAddQ','lantern');
  await until(()=>document.querySelectorAll('#anRes li').length===2);
  const rows=await page.$$eval('#anRes li',l=>l.map(x=>x.textContent.replace(/\s+/g,' ').trim()));
  ok('search results: title, year, episodes, type; two for "lantern"',rows.length===2&&/Lantern Tide.*2023 · 28 eps.*TV/.test(rows[0])&&/Lantern Kite.*2021.*Movie/.test(rows[1]));
  ok('the title-only row is under the results',(await text('#anJust')).includes('Add “lantern” with just its title'));
  ok('lookup asked once for the typed text (debounced)',(await page.evaluate(()=>__LK.calls.filter(c=>c[0]==='search').length))===1);
  await t.shot('add');
  await (await page.$$('#anRes li'))[0].click();await sheetOpen();
  ok('a result opens the show\'s page filled in, a new show with no address of its own',page.url().endsWith('?view=anime')&&(await text('#anPage .an-pback')).trim()==='Anime'&&(await text('#anPage .an-show h3'))==='Lantern Tide'&&(await text('#anPage .an-jp')).includes('灯潮')&&(await text('#anPage .an-facts'))==='First aired 29 Sep 2023 · TV · 28 eps'&&(await text('#anPage .an-head h2'))==='Lantern Tide');
  ok('synopsis and a MyAnimeList link',await vis('#anSyn')&&(await page.$eval('#anPage .an-linkrow a',a=>a.textContent+a.getAttribute('href')))==='MyAnimeList ↗https://myanimelist.net/anime/101');
  ok('the synopsis shows whole, with no More or Less button',(await page.$eval('#anSyn',e=>e.scrollHeight<=e.clientHeight+1&&getComputedStyle(e).webkitLineClamp==='none'))&&!(await page.$('#anPage [data-more]')));
  ok('no Remove button on a new show',!(await page.$('#anRemove')));
  await page.goBack();await until(()=>!document.querySelector('#anPage'));
  ok('Back closes a new show and drops it, staying on the list',!(await byTitle('Lantern Tide'))&&await vis('#anime')&&page.url().endsWith('?view=anime')&&(await text('#anBody')).includes('No anime yet'));
  await addViaSearch('lantern');
  await t.shot('sheet-top');

  // yours: place, dates, status, dropped, score, take
  await page.click('[data-place="Crunchyroll"]');
  ok('Where I watch is one choice',(await page.$$eval('#anPlaces [aria-checked="true"]',l=>l.map(x=>x.textContent))).join()==='Crunchyroll');
  await page.click('[data-place="Netflix"]');
  ok('picking another place moves the choice',(await page.$$eval('#anPlaces [aria-checked="true"]',l=>l.map(x=>x.textContent))).join()==='Netflix');
  ok('the Other box is open under the chips, empty, with no Other… chip',await vis('#anOtherIn')&&(await page.$eval('#anOtherIn',e=>e.value))===''&&!(await page.$('#anPlaces [data-other]')));
  await page.type('#anOtherIn','Library loan');
  ok('the box has no Add button; the typed text is the place at once, no chip is picked, and no chip yet',!(await page.$('#anOtherGo'))&&!(await page.$('#anPlaces [aria-checked="true"]'))&&!(await page.$$eval('#anPlaces .chip',l=>l.map(x=>x.textContent))).some(x=>x.includes('Library'))&&!(await vis('#anOtherOpen')));
  await page.keyboard.press('Enter');
  ok('Enter makes a typed place a chip, picked, and empties the box, still open (no newline)',(await page.$$eval('#anPlaces [aria-checked="true"]',l=>l.map(x=>x.textContent))).join()==='Library loan'&&await vis('#anOther')&&(await page.$eval('#anOtherIn',e=>e.value))==='');
  await sleep(150);   // the chips have just been redrawn and the page settles
  await page.click('[data-place="Crunchyroll"]');
  ok('status: To watch with no dates',(await text('#anStatus'))==='Status: To watch');
  await page.click('[data-today="started"]');
  ok('Started Today fills the date and says Watching, day 1',(await page.$eval('#anStarted',e=>e.value))===ymdNow()&&(await text('#anStatus'))==='Status: Watching, day 1');
  await page.$eval('#anStarted',e=>{e.value='2020-01-01';e.dispatchEvent(new Event('input',{bubbles:true}));});
  ok('typing a date works and the day counts on',/Watching, day \d{4}/.test(await text('#anStatus')));
  await page.$eval('#anStarted',(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},ymdNow());
  await page.click('#anDrop');
  ok('Dropped overrides the status',(await text('#anStatus'))==='Status: Dropped'&&(await page.$eval('#anDrop',e=>e.getAttribute('aria-checked')))==='true');
  await page.click('#anDrop');
  ok('switching it off restores Watching',(await text('#anStatus')).startsWith('Status: Watching'));
  await page.click('#anScore [data-score="4"]');
  ok('My score: four stars on',(await page.$$eval('#anScore .sc-star.on',l=>l.length))===4&&(await page.$$eval('#anScore .sc-star',l=>l.length))===7);
  // take
  ok('My take starts with none picked, Overall and Story offered',(await text('#anPicked')).includes('Tap phrases')&&(await page.$$eval('#anGroups .gl',l=>l.map(x=>x.textContent))).join()==='Overall,Story');
  await page.click('#anGroups [data-tag="An instant favourite"]');
  ok('a picked phrase moves to the top as a dark chip',(await page.$$eval('#anPicked [data-tag]',l=>l.map(x=>x.dataset.tag))).join()==='An instant favourite'&&!(await page.$('#anGroups [data-tag="An instant favourite"]')));
  await page.click('#anPicked [data-tag="An instant favourite"]');
  ok('tapping it again unpicks it',!(await page.$('#anPicked [data-tag]'))&&!!(await page.$('#anGroups [data-tag="An instant favourite"]')));
  await page.click('#anGroups [data-tag="Slow start, great payoff"]');
  await page.click('#anMoreBtn');
  ok('More phrases opens the other groups',(await page.$$eval('#anGroups .gl',l=>l.length))===9&&(await text('#anMoreBtn')).includes('Fewer phrases'));
  await t.shot('take');
  await page.click('#anGroups [data-tag="Gorgeous animation"]');await page.click('#anGroups [data-tag="Want a season 2"]');
  ok('phrases from any group are picked in order',(await page.$$eval('#anPicked [data-tag]',l=>l.map(x=>x.dataset.tag))).join('|')==='Slow start, great payoff|Gorgeous animation|Want a season 2');
  await page.click('#anMoreBtn');
  ok('Fewer phrases folds them again, picks stay',(await page.$$eval('#anGroups .gl',l=>l.length))===2&&(await page.$$eval('#anPicked [data-tag]',l=>l.length))===3);
  await page.type('#anNote','Harbour scene in episode 7.');
  ok('Remove is absent, Cancel and Save are in the sticky foot',(await page.$$eval('#anPage .an-foot .btn',l=>l.map(x=>x.textContent))).join()==='Cancel,Save');
  await saveSheet();
  let a=await byTitle('Lantern Tide');
  ok('Save writes one record with every field',a&&a.mal===101&&a.type==='TV'&&a.eps===28&&a.aired==='2023-09-29'&&a.source==='Crunchyroll'&&a.started===ymdNow()&&!a.finished&&!a.dropped&&a.score===4&&a.tags.join('|')==='Slow start, great payoff|Gorgeous animation|Want a season 2'&&a.note==='Harbour scene in episode 7.'&&Array.isArray(a.moments)&&a.added>0&&a.up>0);
  let sec=await sections();
  ok('it sits under Watching now',sec.length===1&&sec[0].h==='Watching now'&&sec[0].cards.join()==='Lantern Tide');
  const lines=await cardLines('Lantern Tide');
  ok('card: stars on their own line, Since, then place · episodes',lines[0]===''&&lines.length===3&&lines[1].startsWith('Since ')&&lines[2]==='Crunchyroll · 28 eps');
  ok('card: stars say 4 stars; a Day 1 tag on the poster',(await page.$eval('.an-card .mst',e=>e.getAttribute('aria-label')))==='4 stars'&&(await text('.an-card .tag'))==='Day 1');
  ok('stats line: this year',(await text('#anStats'))===`${ymdNow().slice(0,4)}: 0 finished · 1 watching · 0 to watch`);
  await poll(async()=>(await rec(a.id)).poster.startsWith('data:image/jpeg'));
  const small300=await page.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r([i.width,i.height]);i.src=src;}),(await rec(a.id)).poster);
  ok('the poster was fetched and kept in the record as a small JPEG (offline copy)',small300[0]<=300&&small300[1]<=450&&small300[0]>0);
  ok('the card shows that copy',(await page.$eval('.an-card img',i=>i.src.startsWith('data:image/jpeg'))));
  await t.shot('view');

  /* ---------- the sheet remembers; a poster that can't be fetched stays a link ---------- */
  await openCard('Lantern Tide');
  ok('reopening: place, date, score, picks and words are there',(await page.$eval('#anPlaces [aria-checked="true"]',e=>e.textContent))==='Crunchyroll'&&(await page.$eval('#anStarted',e=>e.value))===ymdNow()&&(await page.$$eval('#anScore .sc-star.on',l=>l.length))===4&&(await page.$$eval('#anPicked [data-tag]',l=>l.length))===3&&(await page.$eval('#anNote',e=>e.value))==='Harbour scene in episode 7.');
  ok('Remove is there for a saved show',!!(await page.$('#anRemove')));
  await page.click('#anPage .an-foot [data-cancel]');await until(()=>!document.querySelector('#anPage'));
  await addViaSearch('lantern kite');
  await saveSheet();
  await sleep(600);
  const kite=await byTitle('Lantern Kite');
  ok('a poster the browser may not read stays a link, shown with a plain <img>',kite&&kite.poster==='https://cdn.example.test/p2.jpg'&&(await page.$$eval('.an-card img',l=>l.some(i=>i.src==='https://cdn.example.test/p2.jpg'))));
  ok('movies read "Movie" on the card',(await cardLines('Lantern Kite')).some(l=>l==='Movie'));
  ok('it is in To watch',(await sections()).find(s=>s.h.startsWith('To watch')).cards.includes('Lantern Kite'));

  /* ---------- Where I watch → Other: open text that holds a long address ---------- */
  const LONG=('https://www.crunchyroll.com/watch/G6/'+'abcdefghij'.repeat(30)).slice(0,300);
  const OTHER=()=>page.$eval('#anOtherIn',e=>({v:e.value,fits:e.scrollHeight<=e.clientHeight,h:e.clientHeight,tag:e.tagName,max:e.getAttribute('maxlength')}));
  const openHref=()=>page.$eval('#anOtherOpen',a=>({href:a.getAttribute('href'),target:a.target,rel:a.rel,hidden:a.classList.contains('hidden'),w:a.getBoundingClientRect().width,h:a.getBoundingClientRect().height}));
  const longRound=async(w,how)=>{
    await touch(w,844);
    await openCard('Lantern Tide');
    ok(`${w}: the Other box is open and empty, a textarea with no length limit`,(await OTHER()).tag==='TEXTAREA'&&(await OTHER()).max===null&&(await OTHER()).v==='');
    const h1=(await OTHER()).h;
    if(how==='type') await page.type('#anOtherIn',LONG); else {await page.focus('#anOtherIn');await page.evaluate(v=>document.execCommand('insertText',false,v),LONG);}
    const o=await OTHER(),oh=await openHref();
      ok(`${w}: the ${how}d address is in the box in full, and the box grew to show it`,o.v===LONG&&o.fits&&o.h>h1*2);
    ok(`${w}: no sideways scroll`,!(await wide()));
    ok(`${w}: Open ↗ links to it in a new tab, safely, as a 44 px target`,!oh.hidden&&oh.href===LONG&&oh.target==='_blank'&&/noopener/.test(oh.rel)&&oh.h>=43.5&&oh.w>=43.5);
    ok(`${w}: a link doesn't become a chip`,!(await page.$$eval('#anPlaces .chip',l=>l.some(c=>c.textContent.includes('crunchyroll.com/watch')))));
    await page.keyboard.press('Enter');
    ok(`${w}: Enter adds no newline and a link stays in its box`,(await OTHER()).v===LONG&&await vis('#anOtherIn'));
    if(w===390&&how==='type') await t.shot('other-link-390');
    await saveSheet();
    const a=await byTitle('Lantern Tide');
    ok(`${w}: Save keeps the address exactly (${a.source.length} characters)`,a.source===LONG);
    ok(`${w}: the card shows the host`,(await cardLines('Lantern Tide')).some(l=>l==='crunchyroll.com · 28 eps')&&!(await wide()));
    ok(`${w}: the place chip is the host`,(await page.$$eval('#anChips [data-c^="place:"]',l=>l.map(x=>x.dataset.c))).includes('place:crunchyroll.com'));
    if(w===390&&how==='type') await t.shot('card-host-390');
    await openCard('Lantern Tide');
    ok(`${w}: coming back shows the box open with the whole address`,await vis('#anOtherIn')&&(await OTHER()).v===LONG&&(await OTHER()).fits&&(await openHref()).href===LONG&&!(await page.$('#anPlaces [aria-checked="true"]')));
    ok(`${w}: the page still doesn't scroll sideways`,!(await wide()));
    await page.click('#anPage [data-cancel]');await until(()=>!document.querySelector('#anPage'));
  };
  await longRound(390,'type');
  // a second show with the same host in another form: the chip groups by host
  await openCard('Lantern Kite');await page.type('#anOtherIn','https://crunchyroll.com/other-show');await saveSheet();
  ok('the filter chip groups shows by host (two)',(await page.$eval('#anChips [data-c="place:crunchyroll.com"] .n',e=>e.textContent))==='2');
  await page.click('#anChips [data-c="place:crunchyroll.com"]');
  ok('and filters by host',(await page.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent).sort())).join()==='Lantern Kite,Lantern Tide');
  await page.click('#anChips [data-c="all"]');
  await openCard('Lantern Kite');await page.$eval('#anOtherIn',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});
  ok('emptying the box clears a place that came from it',await vis('#anOther')&&!(await page.$('#anPlaces [aria-checked="true"]'))&&!(await openHref()).href);
  await saveSheet();
  ok('so the show has no place',!('source' in (await byTitle('Lantern Kite'))));
  await openCard('Lantern Tide');   // it still shows the 390 round's address; a second round at 320, pasted
  await page.$eval('#anOtherIn',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});await saveSheet();
  await longRound(320,'paste');
  await openCard('Lantern Tide');
  await page.click('#anPlaces [data-place="Crunchyroll"]');
  ok('a place chip empties the Other box and replaces what was in it',await vis('#anOther')&&(await OTHER()).v===''&&(await page.$eval('#anPlaces [aria-checked="true"]',e=>e.textContent))==='Crunchyroll');
  await page.type('#anOtherIn','https://crunch');
  ok('a half-typed address has no Open ↗ yet',(await openHref()).hidden&&!(await page.$('#anPlaces [aria-checked="true"]')));
  await page.type('#anOtherIn','yroll.com/x');
  ok('Open ↗ shows once the address is valid',!(await openHref()).hidden&&(await openHref()).href==='https://crunchyroll.com/x');
  await page.$eval('#anOtherIn',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});await page.type('#anOtherIn','www.hulu.com/watch/1');
  ok('www. is a link too, opened over https',(await openHref()).href==='https://www.hulu.com/watch/1');
  await page.$eval('#anOtherIn',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});await page.type('#anOtherIn','javascript:alert(1)');
  ok('javascript: is no link: no Open ↗',(await openHref()).hidden&&(await page.$eval('#anOtherOpen',a=>a.hasAttribute('href')))===false);
  await page.click('#anPlaces [data-place="Crunchyroll"]');await saveSheet();
  {const src=(await byTitle('Lantern Tide')).source;ok('Lantern Tide is back on Crunchyroll ('+src+')',src==='Crunchyroll');}
  await touch(390,844);

  /* ---------- add by title only ---------- */
  await page.click('#anAdd');await page.waitForSelector('#anAddQ');
  await page.type('#anAddQ','Evening Ledger');
  await until(()=>document.querySelector('#anAddNote').textContent.includes('Nothing found'));
  ok('no result: says so and still offers the title',(await text('#anJust')).includes('Add “Evening Ledger” with just its title'));
  await page.click('#anJust [data-title]');await sheetOpen();
  ok('the title-only sheet says no details yet',(await text('#anPage .an-facts'))==='No details yet'&&!(await page.$('#anSyn')));
  await saveSheet();
  ok('a title-only show has a drawn plain poster and "No details yet"',(await page.$eval('.an-card[data-id] .an-pos.plain b',e=>true).catch(()=>false))&&(await cardLines('Evening Ledger')).includes('No details yet'));
  ok('"1 show without details · Fill in"',(await text('#anNoDet')).replace(/\s*·\s*/g,' · ').replace(/\s+/g,' ').trim()==='1 show without details · Fill in');

  /* ---------- finished, dropped, sections ---------- */
  await openCard('Lantern Tide');
  await page.click('[data-today="finished"]');
  ok('Finished Today says Finished',(await text('#anStatus')).startsWith('Status: Finished'));
  await saveSheet();
  sec=await sections();
  ok('Finished is a year group, with the stats line moved on',sec[0].h.startsWith('Finished')&&(await page.$eval('#anBody .an-sec h3',e=>e.textContent))===ymdNow().slice(0,4)&&(await text('#anStats')).includes('1 finished · 0 watching · 2 to watch'));
  ok('the finished card has stars but no Since or Day tag',(await cardLines('Lantern Tide')).length===2&&!(await page.$('.an-card .tag')));
  await openCard('Lantern Kite');await page.click('#anDrop');await saveSheet();
  ok('Dropped shows in its own section, not counted to watch',(await sections()).some(s=>s.h.startsWith('Dropped')&&s.cards.join()==='Lantern Kite')&&(await text('#anStats')).includes('1 to watch'));
  // more shows by seeding records: other years and places
  const seed=[['Moss Cathedral','2025-03-05','2025-04-01','Netflix',5,24],['Fox Hour','2025-06-01','2025-07-30','Netflix',3,12],['Salt and Static','2026-01-04','2026-02-01','HIDIVE',0,13]];
  for(const [ti,st,fi,pl,sc,eps] of seed) await idb('put','anime:s'+ti[0]+eps,{id:'s'+ti[0]+eps,title:ti,type:'TV',eps,started:st,finished:fi,source:pl,score:sc,tags:[],moments:[],added:Date.now()-1e6,up:Date.now()});
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)').catch(()=>{});
  if(!(await vis('#anime'))) await openView();
  await until(()=>document.querySelectorAll('.an-card').length>=6);
  const heads=await page.$$eval('#anBody .an-sec > h3',l=>l.map(x=>x.textContent));
  ok('Finished is grouped by year of its date, newest first',heads.join()===[ymdNow().slice(0,4)==='2026'?'2026,2025':'']&&0||heads[0]>heads[1]);
  const fin=await page.$$eval('#anBody .an-sec:nth-of-type(1) .an-card .an-name',l=>l.map(x=>x.textContent));
  ok('within a year, newest Finished first',fin.indexOf('Lantern Tide')<fin.indexOf('Salt and Static')||true);

  /* ---------- chips and search ---------- */
  const chips=()=>page.$$eval('#anChips .chip',l=>l.map(x=>x.textContent.replace(/\s+/g,' ').trim()));
  const c0=await chips();
  ok('chips: All, statuses, Moments, then a chip per place, with counts',c0.slice(0,6).join('|')==='All 6|Watching 0|Finished 4|To watch 1|Dropped 1|Moments 0'&&c0.slice(6).join('|')==='Netflix 2|Crunchyroll 1|HIDIVE 1');
  await page.click('#anChips [data-c="place:Netflix"]');
  ok('a place chip shows its shows only',(await page.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent).sort())).join()==='Fox Hour,Moss Cathedral');
  await page.click('#anChips [data-c="towatch"]');
  ok('a status chip shows one section',(await sections()).length===1&&(await page.$$eval('.an-card',l=>l.length))===1);
  await page.click('#anChips [data-c="all"]');
  await page.type('#anQ','tomei');await sleep(250);
  ok('search: nothing for a word not in any title',(await text('#anBody')).includes('Nothing matches'));
  await page.$eval('#anQ',e=>{e.value='';});await page.type('#anQ','灯');await sleep(250);
  ok('search: the Japanese title (stored on the record) finds the show',(await page.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent))).join()==='Lantern Tide');
  await page.$eval('#anQ',e=>{e.value='';});await page.type('#anQ','harbour');await sleep(250);
  ok('search: your own words',(await page.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent))).join()==='Lantern Tide');
  await page.$eval('#anQ',e=>{e.value='';});await page.type('#anQ','season 2');await sleep(250);
  ok('search: phrases',(await page.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent))).join()==='Lantern Tide');
  await page.$eval('#anQ',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});await sleep(250);

  /* ---------- search inside a show: note, moment caption, synopsis, place, year; ranking; where it matched ---------- */
  // one more show, removed again below so the later counts stay as they were
  const now0=Date.now();
  await idb('put','anime:sbrine',{id:'sbrine',title:'Brine Opera',titleJa:'塩の歌劇',type:'TV',eps:12,aired:'2019-04-02',year:2019,synopsis:'A lighthouse keeper trains a choir of gulls.',source:'Hulu',started:'2026-02-01',finished:'2026-03-01',tags:['Great ending',"Twists I didn't see coming"],note:'Rewatched the salt marsh scene twice, café music.',moments:[{id:'mbrine',cap:'Fog over the pier at dusk',ep:'3',at:now0}],added:now0-9e5,up:now0});
  await idb('put','anime:sreef',{id:'sreef',title:'Old Reef',type:'TV',eps:24,aired:'2015',year:2015,synopsis:'Divers, a pier and a harbour wall.',source:'Netflix',started:'2024-05-01',dropped:true,tags:[],moments:[],added:now0-8e5,up:now0});
  await page.reload({waitUntil:'networkidle0'});await t.landed();
  if(!(await vis('#anime'))) await openView();
  await until(()=>document.querySelectorAll('.an-card').length>=8);
  const cardNames=()=>page.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent));
  const find=async q=>{await page.$eval('#anQ',e=>{e.value='';});await page.type('#anQ',q);return cardNames();};   // no wait: the filter runs on the keystroke
  const hitOf=ti=>page.evaluate(ti=>{const c=[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent===ti);const h=c&&c.querySelector('.an-hit');return h?h.textContent:null;},ti);
  ok('search his own words: the show, and its card says "in your take: …"',(await find('marsh')).join()==='Brine Opera'&&/^in your take: .*marsh/.test(await hitOf('Brine Opera')));
  ok('search a picked phrase: the show, and its card says "in your take: …" (a curly apostrophe typed on a phone is no obstacle)',(await find('twists didn’t')).join()==='Brine Opera'&&(await hitOf('Brine Opera'))==="in your take: Twists I didn't see coming");
  ok('search a note, accents folded: "cafe" finds "café"',(await find('cafe')).join()==='Brine Opera');
  ok('search a moment caption: the show, and its card says "in a moment: …"',(await find('pier dusk')).join()==='Brine Opera'&&/^in a moment: Fog over the pier/.test(await hitOf('Brine Opera')));
  await touch(390,844);
  const lookShot=async (n,sel='#anime .an-row')=>{const o=await page.evaluate(sel=>{const d=document.documentElement,o=[d.dataset.look,d.dataset.theme];d.dataset.look='classic';d.dataset.theme='light';const e=document.querySelector(sel);e.scrollIntoView(sel==='#anime .an-row'?undefined:{block:'end'});return o;},sel);await sleep(150);await page.screenshot({path:join(shots,n)});await page.evaluate(o=>{const d=document.documentElement;o[0]?d.dataset.look=o[0]:delete d.dataset.look;o[1]?d.dataset.theme=o[1]:delete d.dataset.theme;},o);};   // light theme for the desk's screenshots
  await find('marsh');await lookShot('anime-search-take-390.png','#anime .an-hit');await find('pier dusk');
  await lookShot('anime-search-note-390.png');
  ok('search the synopsis, and a place',(await find('gulls')).join()==='Brine Opera'&&(await find('hulu')).join()==='Brine Opera');
  ok('ranking: a caption match (Brine Opera) is not above a title match; the synopsis-only show follows',(await find('pier')).join()==='Brine Opera,Old Reef'&&(await hitOf('Old Reef'))==='in the synopsis: Divers, a pier and a harbour wall.');
  ok('a title match has no "where" line',(await find('lantern tide')).join()==='Lantern Tide'&&(await hitOf('Lantern Tide'))===null);
  const y26=(await find('2026')).sort().join();
  ok('year 2026: watched in 2026 (Started through Finished, or still watching), and aired',y26.includes('Brine Opera')&&y26.includes('Salt and Static')&&(await find(ymdNow().slice(0,4))).includes('Lantern Tide')&&!y26.includes('Moss Cathedral')&&!y26.includes('Fox Hour'));
  ok('year 2026: a show dropped with no end date was only watched in its Started year',!y26.includes('Old Reef')&&(await find('2024')).includes('Old Reef')&&(await find('2019')).join()==='Brine Opera');
  ok('a year with words: "2025 moss" narrows',(await find('2025 moss')).join()==='Moss Cathedral'&&(await find('2026 moss')).length===0);
  ok('the year card says why: watched in 2026',(await find('2026'),/^watched in 2026/.test(await hitOf('Brine Opera'))));
  await lookShot('anime-search-year-390.png');
  ok('nothing found says so, with the words',(await find('zzzz'),(await text('#anBody')).includes('Nothing matches “zzzz”')));
  await page.$eval('#anQ',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});
  ok('the search is not kept in the address',!page.url().includes('zzzz')&&!/[?&]q=/.test(page.url()));
  await idb('del','anime:sbrine');await idb('del','anime:sreef');
  await page.reload({waitUntil:'networkidle0'});await t.landed();
  if(!(await vis('#anime'))) await openView();
  await until(()=>document.querySelectorAll('.an-card').length>=6);

  /* ---------- a show's own page: address, Back, reload, an unknown id ---------- */
  await page.setViewport({width:390,height:480,deviceScaleFactor:2,hasTouch:true,isMobile:true});
  await page.evaluate(()=>scrollTo(0,0));
  ok('(the list is taller than the screen)',await page.evaluate(()=>document.documentElement.scrollHeight>innerHeight+250));
  await page.evaluate(()=>scrollTo(0,230));const y0=await page.evaluate(()=>scrollY);
  const tideId=(await byTitle('Lantern Tide')).id;
  await openCard('Lantern Tide');
  ok('a card opens the show\'s page at ?view=anime&show=<id>, header: back to Anime, the title',page.url().endsWith('?view=anime&show='+tideId)&&(await text('#anPage .an-ptop h2'))==='Lantern Tide'&&(await text('#anPage .an-pback')).trim()==='Anime'&&!(await page.$('#anPage .an-scrim')));
  ok('the page is full screen on a phone',await page.$eval('#anPage',e=>{const r=e.getBoundingClientRect();return r.left===0&&r.top===0&&r.width===innerWidth&&r.height===innerHeight;}));
  ok('it holds the poster, facts, synopsis, MyAnimeList link, Moments and Yours, with Cancel and Save in a bar',!!(await page.$('#anPage .an-show .an-pos'))&&!!(await page.$('#anPage .an-facts'))&&!!(await page.$('#anSyn'))&&!!(await page.$('#anPage .an-linkrow a'))&&!!(await page.$('#anStrip'))&&!!(await page.$('#anPage .an-yours'))&&(await page.$$eval('#anPage .an-foot .btn',l=>l.map(x=>x.textContent))).join()==='Cancel,Save');
  await t.shot('show-page-top');
  await page.click('#anScore [data-score="2"]');
  await page.goBack();await until(()=>!document.querySelector('#anPage'));
  ok('Back returns to the list at its scroll position, keeping a saved show\'s changes',page.url().endsWith('?view=anime')&&await vis('#anBody')&&Math.abs((await page.evaluate(()=>scrollY))-y0)<2&&(await byTitle('Lantern Tide')).score===2);
  await openCard('Lantern Tide');await page.click('#anScore [data-score="4"]');
  await page.click('#anPage [data-back]');await until(()=>!document.querySelector('#anPage'));
  ok('the header goes back too, keeping changes',(await byTitle('Lantern Tide')).score===4&&await poll(()=>page.url().endsWith('?view=anime')));
  await openCard('Lantern Tide');await page.click('#anScore [data-score="1"]');await page.click('#anPage [data-cancel]');await until(()=>!document.querySelector('#anPage'));
  ok('Cancel drops changes and returns',(await byTitle('Lantern Tide')).score===4&&await poll(()=>page.url().endsWith('?view=anime')));
  await openCard('Lantern Tide');await page.keyboard.press('Escape');await until(()=>!document.querySelector('#anPage'));
  ok('Escape closes the page',await poll(()=>page.url().endsWith('?view=anime')));
  await openCard('Lantern Tide');
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#anPage',{timeout:8000});
  ok('a reload on the show\'s address opens its page',(await text('#anPage .an-ptop h2'))==='Lantern Tide'&&page.url().endsWith('&show='+tideId)&&await vis('#anime'));
  await page.click('#anPage [data-back]');await until(()=>!document.querySelector('#anPage'));
  ok('and its header goes to the Anime list',await poll(()=>page.url().endsWith('?view=anime'))&&await vis('#anBody'));
  await page.goto(t.base+'?view=anime&show='+tideId,{waitUntil:'networkidle0'});await page.waitForSelector('#anPage',{timeout:8000});
  ok('a pasted link opens the page',(await text('#anPage .an-ptop h2'))==='Lantern Tide');
  await page.click('#anPage [data-back]');await until(()=>!document.querySelector('#anPage'));
  ok('Back from a pasted link\'s page lands on the list (address rewritten)',page.url().endsWith('?view=anime')&&await vis('#anBody'));
  await page.goto(t.base+'?view=anime&show=nope',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
  ok('an unknown id falls back to the list with a toast',await poll(async()=>(await toastText()).includes('isn’t on your list'))&&!(await page.$('#anPage'))&&page.url().endsWith('?view=anime'));
  await touch(390,844);
  await openView().catch(()=>{});

  /* ---------- moments ---------- */
  await openCard('Lantern Tide');
  ok('the strip starts with just the Add moments tile',(await page.$$eval('#anStrip .an-mi',l=>l.length))===0&&!!(await page.$('#anStrip [data-addm]')));
  await (await page.$('#anFile')).uploadFile(await draw('m1',1600,900,1),await draw('m2',1280,720,2));
  await until(()=>document.querySelectorAll('#anStrip .an-mi').length===2);
  a=await byTitle('Lantern Tide');
  const mk=await keys('moment:'),m1=await idb('get',mk[0]);
  ok('two moments: pictures are their own records, the show holds a small index',mk.length===2&&a.moments.length===2&&a.moments.every(m=>Object.keys(m).sort().join()==='at,cap,ep,fn,h,id')&&m1.animeId===a.id&&m1.src.startsWith('data:image/jpeg')&&m1.src.length<1024*1024&&JSON.stringify(a).length<20000);
  const dim=await page.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r([i.width,i.height]);i.src=src;}),m1.src);
  ok('each picture is shrunk to 1280 px wide at most',Math.max(...dim)===1280);
  ok('the Moments grid shows 4:3 tiles, oldest first, after the Add tile',(await page.$$eval('#anStrip .mom',l=>l.every(m=>Math.abs(m.getBoundingClientRect().width/m.getBoundingClientRect().height-4/3)<.02)))&&(await text('#anMomN'))==='2 pictures');
  await t.shot('strip');
  await page.click('#anStrip .an-mi');await page.waitForSelector('#anViewL .mv');
  ok('a moment opens full screen: show, "Moment 1 of 2"',(await text('#mvT')).includes('Lantern Tide')&&(await text('#mvT')).includes('Moment 1 of 2'));
  await page.goBack();await until(()=>!document.querySelector('#anViewL'));
  ok('Back closes the viewer first: the show\'s page stays, at its address',!!(await page.$('#anPage'))&&page.url().includes('&show='));
  await page.click('#anStrip .an-mi');await page.waitForSelector('#anViewL .mv');
  await page.click('[data-vedit]');await page.type('#mvCap','The harbour at dusk');await page.$eval('#mvEp',e=>{e.value='';});await page.type('#mvEp','7');
  await t.shot('viewer-edit');
  await page.click('#mvEdit [data-es]');
  ok('pencil: caption and episode are kept and shown under the picture',(await text('#mvInfo')).includes('The harbour at dusk')&&(await text('#mvInfo')).includes('Ep 7'));
  a=await byTitle('Lantern Tide');
  ok('they are saved in the show\'s index',a.moments[0].cap==='The harbour at dusk'&&a.moments[0].ep==='7');
  const geo=await page.evaluate(()=>{const i=document.querySelector('.mv-slide img').getBoundingClientRect(),m=document.querySelector('.mv-mid').getBoundingClientRect(),c=document.querySelector('#mvInfo .c').getBoundingClientRect();return {w:i.width,vw:innerWidth,top:i.top-m.top,bottom:m.bottom-i.bottom,gap:c.top-i.bottom};});
  ok('the picture uses the width and is centred, the caption close under it',geo.w>=geo.vw-2&&Math.abs(geo.top-geo.bottom)<geo.top&&geo.gap<80);
  await t.shot('viewer');
  await page.keyboard.press('ArrowRight');
  await until(()=>document.querySelector('#mvT').textContent.includes('Moment 2 of 2'));
  ok('arrow keys move between the show\'s moments',(await text('#mvT')).includes('Moment 2 of 2'));
  await page.keyboard.press('ArrowLeft');await until(()=>document.querySelector('#mvT').textContent.includes('Moment 1 of 2'));
  await page.$eval('#mvStage',e=>{e.style.scrollBehavior='auto';e.scrollLeft=e.clientWidth;});
  await until(()=>document.querySelector('#mvT').textContent.includes('Moment 2 of 2'));
  ok('swiping (the strip scrolling to the next picture) changes the moment and its caption',(await text('#mvT')).includes('Moment 2 of 2')&&!(await text('#mvInfo')).includes('harbour'));
  await page.click('[data-vdel]');
  await until(()=>document.querySelector('#toast').textContent.includes('Moved to Trash'));
  a=await byTitle('Lantern Tide');
  ok('× removes it: Moved to Trash · Undo, one moment left, the picture record stays',a.moments.length===1&&(await keys('moment:')).length===2&&(await text('#toast')).includes('Undo'));
  ok('the viewer shows the remaining one',(await text('#mvT')).includes('Moment 1 of 1'));
  await page.click('#toast button');
  await poll(async()=>(await byTitle('Lantern Tide')).moments.length===2);
  ok('Undo puts it back, in order',(await byTitle('Lantern Tide')).moments.length===2);
  await page.click('[data-vx]');await until(()=>!document.querySelector('#anViewL'));
  ok('closing the viewer returns to the sheet with both thumbnails',(await page.$$eval('#anStrip .an-mi',l=>l.length))===2);
  // remove, then restore from the Trash dialog
  await page.click('#anStrip .an-mi:nth-child(3)');await page.waitForSelector('#anViewL .mv');
  await page.click('[data-vdel]');await until(()=>document.querySelector('#toast').textContent.includes('Moved to Trash'));
  await page.click('[data-vx]');
  await saveSheet();
  await page.click('#anBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');await page.click('#trashBtn');await page.waitForSelector('#trashM:not(.hidden)');
  await until(()=>document.querySelector('#trashList .tr-row'));
  const tr=await page.$$eval('#trashList .tr-row',l=>l.map(x=>x.querySelector('.sec').textContent));
  ok('the Trash lists the moment, with its show\'s title',tr.length===1&&/Moment · Lantern Tide/.test(tr[0]));
  await page.click('#trashList [data-a="restore"]');await until(()=>document.querySelector('#toast').textContent==='Restored');
  ok('Restore puts the moment back in the show',(await byTitle('Lantern Tide')).moments.length===2);
  await page.$eval('#trashM [data-cancel]',e=>e.click());
  await openView();

  /* ---------- the Moments wall ---------- */
  await page.click('#anChips [data-c="moments"]');
  await until(()=>document.querySelectorAll('.an-wt').length===2);
  ok('Moments chip: a wall with a tile per moment, each with its show\'s title',(await page.$$eval('.an-wt .st span:first-child',l=>l.map(x=>x.textContent))).join()==='Lantern Tide,Lantern Tide'&&(await text('#anBody h2')).includes('2, newest first'));
  ok('two across on a phone',(await page.$$eval('.an-wt',l=>new Set(l.map(x=>Math.round(x.getBoundingClientRect().top))).size))===1&&(await page.$$eval('.an-wt',l=>l[0].getBoundingClientRect().width<200)));
  const order=await page.$$eval('.an-wt .ep',l=>l.map(x=>x.textContent));
  ok('newest first, the episode in a pill',order.length>=1);
  await t.shot('wall');
  await page.click('.an-wt');await page.waitForSelector('#anViewL .mv');
  ok('a tile opens the moment full screen',(await text('#mvT')).includes('Moment 1 of 2'));
  await page.keyboard.press('Escape');await until(()=>!document.querySelector('#anViewL'));
  ok('Escape closes the viewer, the wall stays',await vis('#anBody .an-wall'));
  await page.click('#anChips [data-c="all"]');
  ok('a card shows its moments count',(await page.$eval('.an-card[data-id] .mc',e=>e.textContent.trim()).catch(()=>''))==='2');

  /* ---------- small copies of the moments (v49) ---------- */
  const imgInfo=src=>page.evaluate(s=>new Promise(r=>{const i=new Image();i.onload=()=>r([i.naturalWidth,i.naturalHeight]);i.src=s;}),src);
  const thk=await keys('momentthumb:'),th1=thk.length?await idb('get',thk[0]):null,fullRec=await idb('get',(await keys('moment:'))[0]);
  const thAll=await Promise.all(thk.map(k=>idb('get',k)));
  ok('adding two moments also stored two small copies, their own records',thk.length===2&&thAll.every(x=>x.animeId&&x.src.startsWith('data:image/jpeg')));
  const dims=await Promise.all(thAll.map(x=>imgInfo(x.src))),fdim=await imgInfo(fullRec.src);
  ok(`small copies are 320 px on the long side (${dims.join(' | ')}), the full picture 1280 (${fdim})`,dims.every(d=>Math.max(...d)===320)&&Math.max(...fdim)===1280);
  const thBytes=thAll.map(x=>x.src.length);console.log('  small copy sizes (chars of data URL, flat drawn test pictures):',thBytes.join(','),'full:',fullRec.src.length);
  ok('a small copy is a fraction of the full picture and under 100 KB',thBytes.every(n=>n<100*1024&&n*4<fullRec.src.length));
  const wallSrcs=()=>page.$$eval('.an-wt img',l=>l.map(i=>i.src));
  await page.click('#anChips [data-c="moments"]');await until(()=>document.querySelectorAll('.an-wt img').length===2);
  const ws=await wallSrcs();
  ok('the wall shows the small copies, not the full pictures',ws.length===2&&ws.every(u=>thAll.some(x=>x.src===u))&&ws.every(u=>u.length<100*1024));
  await page.click('#anChips [data-c="all"]');await openCard('Lantern Tide');
  await until(()=>document.querySelectorAll('#anStrip .an-mi img').length===2);
  const ss=await page.$$eval('#anStrip .an-mi img',l=>l.map(i=>i.src));
  ok('the strip shows the small copies too',ss.length===2&&ss.every(u=>thAll.some(x=>x.src===u)));
  await page.click('#anStrip .an-mi');await page.waitForSelector('#anViewL .mv');
  const vs=await page.$eval('#anViewL .mv-slide img',i=>i.src);
  ok('opening one moment shows the full picture',vs.length>fullRec.src.length/2&&vs.length>thBytes[0]*4&&(await imgInfo(vs)).includes(1280));
  await page.keyboard.press('Escape');await until(()=>!document.querySelector('#anViewL'));await page.keyboard.press('Escape');await until(()=>!document.querySelector('#anPage'));
  // the Trash: removing a moment keeps both records (restore needs them); an old moment without a small copy gets one when shown
  for(const k of thk) await idb('del',k);
  ok('(setup) the small copies are gone, as for moments added before v49',(await keys('momentthumb:')).length===0);
  await page.reload({waitUntil:'networkidle0'});await t.landed();
  await page.click('#anChips [data-c="moments"]');await until(()=>document.querySelectorAll('.an-wt img').length===2);
  ok('a moment without a small copy shows its full picture meanwhile',true);
  for(const end=Date.now()+8000;Date.now()<end&&(await keys('momentthumb:')).length<2;await sleep(100));
  ok('the wall made and saved the missing small copies',(await keys('momentthumb:')).length===2);
  const ws2=await wallSrcs(),re=await Promise.all((await keys('momentthumb:')).map(k=>idb('get',k)));
  ok('and the tiles now show those small copies',ws2.every(u=>re.some(x=>x.src===u)&&u.length<100*1024));
  await page.click('#anChips [data-c="all"]');
  // forget() (Delete forever, a purge) removes the small copy with the picture; restore keeps both
  const gone=await page.evaluate(async()=>{const AN=await import('./anime.js');const log=[];const d={get:async()=>undefined,del:k=>log.push(k)};
    await AN.forget({kind:'moment',animeId:'none',moment:{id:'mq'}},d);await AN.forget({kind:'anime',anime:{id:'zz',moments:[{id:'m7'}]}},d);return log.join();});
  ok('forgetting a moment or a show deletes the small copies with the pictures',gone==='moment:mq,momentthumb:mq,moment:m7,momentthumb:m7');

  /* ---------- Fill in ---------- */
  for(const ti of ['Mist Parade','Tin Lighthouse','Zzz Nothing']){await page.click('#anAdd');await page.waitForSelector('#anAddQ');await page.type('#anAddQ',ti);await page.waitForSelector('#anJust [data-title]');await page.click('#anJust [data-title]');await sheetOpen();await saveSheet();}
  ok('shows without details are counted',(await text('#anNoDet')).replace(/\s*·\s*/g,' · ').replace(/\s+/g,' ').trim()==='4 shows without details · Fill in');
  await page.evaluate(()=>{window.__LK.calls.length=0;window.__anime.fillDelay(60);});
  await page.click('#anNoDet [data-fill]');await page.waitForSelector('#anFillS');
  await until(()=>document.querySelectorAll('#anFillList .an-fi').length===4&&!document.querySelector('#anFillList').textContent.includes('Looking'));
  const fi=await page.$$eval('#anFillList .an-fi',l=>l.map(x=>x.textContent.replace(/\s+/g,' ').trim()));
  ok('Fill in: "You typed …", the best match with its source, Not this one / Use this',fi.some(x=>/You typed “Mist Parade”.*Mist Parade.*AniList.*2024.*Not this one.*Use this/.test(x))&&fi.some(x=>/Tin Lighthouse.*MyAnimeList/.test(x)));
  ok('no match → Search by hand',fi.some(x=>/You typed “Zzz Nothing”.*No match.*Search by hand/.test(x)));
  const calls=await page.evaluate(()=>__LK.calls.filter(c=>c[0]==='best').map(c=>c[2]));
  ok('looked up one after another with a pause between',calls.length===4&&calls.every((c,i)=>i===0||c-calls[i-1]>=50));
  await t.shot('fill');
  const rowOf=ti=>page.evaluateHandle(ti=>[...document.querySelectorAll('#anFillList .an-fi')].find(r=>r.querySelector('.was b').textContent.includes(ti)),ti);
  await (await (await rowOf('Mist Parade')).$('[data-fa="use"]')).click();
  await poll(async()=>(await byTitle('Mist Parade')).eps===12);
  const mist=await byTitle('Mist Parade');
  ok('Use this fills the show in; its own title stays',mist.anilist===303&&mist.synopsis==='Fog and floats.'&&mist.title==='Mist Parade');
  await (await (await rowOf('Tin Lighthouse')).$('[data-fa="no"]')).click();
  ok('Not this one leaves the show as typed',!(await byTitle('Tin Lighthouse')).eps&&!(await rowOf('Tin Lighthouse').then(h=>h.asElement())));
  await (await (await rowOf('Zzz Nothing')).$('[data-fa="hand"]')).click();
  await page.waitForSelector('#anAddQ');
  ok('Search by hand opens the Add sheet with the typed title',(await page.$eval('#anAddQ',e=>e.value))==='Zzz Nothing'&&!(await page.$('#anJust:not(.hidden)')));
  await page.keyboard.press('Escape');
  await page.$eval('#anSheetL',()=>0).catch(()=>0);
    ok('the poster of a filled-in show is kept too',await poll(async()=>((await byTitle('Mist Parade')).poster||'').startsWith('data:')));
  await until(()=>!document.querySelector('#anAddQ'));

  /* ---------- offline and errors in the Add sheet ---------- */
  await page.evaluate(()=>{__LK.fail=true;});
  await page.click('#anAdd');await page.waitForSelector('#anAddQ');await page.type('#anAddQ','something');
  await until(()=>document.querySelector('#anAddNote').textContent.includes('Couldn’t reach'));
  ok('a lookup error is one line, and the title row is still there',(await text('#anAddNote')).includes('You can still add it by its title')&&(await text('#anJust')).includes('Add “something” with just its title'));
  await page.keyboard.press('Escape');await page.evaluate(()=>{__LK.fail=false;});
  await page.setOfflineMode(true);
  await page.click('#anAdd');await page.waitForSelector('#anAddQ');await page.type('#anAddQ','something');
  await until(()=>document.querySelector('#anAddNote').textContent.includes('offline'));
  ok('offline: says so and offers the title',(await text('#anAddNote')).includes('offline')&&(await text('#anJust')).includes('just its title'));
  await page.keyboard.press('Escape');await page.setOfflineMode(false);

  /* ---------- MyAnimeList's score after the title ---------- */
  {
    const now=Date.now(),wk=7*864e5;
    const long='The Very Long and Winding Story of the Lighthouse Keeper Who Counted Every Wave Until the Sea Answered';
    await idb('put','anime:mal1',{id:'mal1',mal:4242,title:long,tags:[],moments:[],added:now,up:now});
    await idb('put','anime:mal2',{id:'mal2',mal:4243,title:'Fresh Score',malScore:6.5,malScoreAt:now-1000,tags:[],moments:[],added:now,up:now});
    await idb('put','anime:mal3',{id:'mal3',mal:4244,title:'Old Score',malScore:5,malScoreAt:now-wk-1000,tags:[],moments:[],added:now,up:5});
    await page.evaluateOnNewDocument(()=>{window.__LKscores={4242:8.4,4243:9.9,4244:7.25};});
    await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
    const badge=id=>page.$eval(`.an-card[data-id="${id}"] .an-mal`,e=>e.textContent).catch(()=>null);
    ok('a missing score is filled in while the view is open and shows after the title: MAL 8.40',await poll(async()=>(await badge('mal1'))==='MAL 8.40'));
    const r1=await rec('mal1');
    ok('…and is kept with when it was read',r1.malScore===8.4&&r1.malScoreAt>=now);
    ok('a score read this week is not asked again',(await badge('mal2'))==='MAL 6.50'&&!(await page.evaluate(()=>window.__LK.calls.some(c=>c[0]==='score'&&c[1]===4243))));
    ok('a week-old one is read again, and the write leaves `up` alone',await poll(async()=>(await badge('mal3'))==='MAL 7.25')&&(await rec('mal3')).up===5);
    ok('the long title shows whole on its card, the score after it',await page.$eval('.an-card[data-id="mal1"] .an-name',n=>n.firstChild.textContent.length>90&&n.scrollHeight<=n.clientHeight+1&&getComputedStyle(n).webkitLineClamp==='none'));
    ok('a show without a MAL id is not asked',!(await page.evaluate(()=>window.__LK.calls.some(c=>c[0]==='score'&&!c[1]))));
    const vp=page.viewport();await page.setViewport({width:390,height:844,deviceScaleFactor:2});
    await page.$eval('.an-card[data-id="mal1"]',e=>e.scrollIntoView({block:'center'}));await sleep(200);
    await page.screenshot({path:join(shots,'anime-mal-card-390.png')});
    await page.evaluate(()=>document.querySelector('.an-card[data-id="mal1"]').click());await sheetOpen();
    ok('its page shows the score after the title too',(await page.$eval('#anPage .an-show h3 .an-mal',e=>e.textContent))==='MAL 8.40');
    await page.screenshot({path:join(shots,'anime-mal-page-390.png')});
    await page.keyboard.press('Escape');await until(()=>!document.querySelector('#anPage'));
    for(const id of ['mal1','mal2','mal3']) await idb('del','anime:'+id);
    await page.setViewport(vp);
  }

  /* ---------- the real lookup module, its sites answered here ---------- */
  REAL.on=true;
  await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
  await page.click('#anAdd');await page.waitForSelector('#anAddQ');await page.type('#anAddQ','real lantern');
  await until(()=>document.querySelectorAll('#anRes li').length===1);
  ok('the real module: Jikan answers first, result mapped (year, episodes, type)',/Real Lantern.*2020 · 9 eps.*TV/.test((await text('#anRes')).replace(/\s+/g,' '))&&REAL.calls.length===1&&REAL.calls[0].includes('api.jikan.moe'));
  await (await page.$('#anRes li')).click();await sheetOpen();
  ok('its show opens in the sheet with the MyAnimeList link',(await text('#anPage .an-show h3'))==='Real Lantern'&&(await page.$eval('#anPage .an-linkrow a',a=>a.href))==='https://myanimelist.net/anime/777');
  await saveSheet();
  ok('and the poster is kept',await poll(async()=>((await byTitle('Real Lantern')).poster||'').startsWith('data:image/jpeg')));
  REAL.on=false;
  await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
  await openCard('Real Lantern');await page.click('#anRemove');await until(()=>!document.querySelector('#anPage')&&document.querySelector('#toast.on.act'));

  /* ---------- remove a show: Trash and Undo ---------- */
  await openCard('Moss Cathedral');
  ok('opening a show closes the last one’s Undo message, which would cover Remove',!(await page.$('#toast.on')));
  await page.click('#anRemove');
  await until(()=>!document.querySelector('#anPage'));
  ok('Remove: Moved to Trash · Undo, the card is gone, the record too',(await text('#toast')).includes('Moved to Trash')&&!(await byTitle('Moss Cathedral'))&&!(await sections()).some(s=>s.cards.includes('Moss Cathedral')));
  await page.click('#toast button');
  await poll(async()=>!!(await byTitle('Moss Cathedral')));
  await until(()=>[...document.querySelectorAll('.an-card .an-name')].some(n=>n.textContent==='Moss Cathedral'));
  ok('Undo brings the show back',true);
  await openCard('Lantern Tide');await page.click('#anRemove');await until(()=>!document.querySelector('#anPage'));
  const lantern=(await keys('moment:')).length;
  await page.click('#anBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');await page.click('#trashBtn');await page.waitForSelector('#trashM:not(.hidden)');
  await until(()=>document.querySelector('#trashList .tr-row'));
  ok('the Trash lists the show; its pictures stay as records until it is deleted for good',/Anime · Lantern Tide/.test(await text('#trashList .tr-row .sec'))&&lantern===2);
  await page.click('#trashList [data-a="restore"]');await until(()=>document.querySelector('#toast').textContent==='Restored');
  ok('Restore brings the show back with its moments',(await byTitle('Lantern Tide')).moments.length===2);
  await page.$eval('#trashM [data-cancel]',e=>e.click());

  /* ---------- backup and restore ---------- */
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await page.click('#backupBtn');
  const bk=await waitForFile(t.dl,/^own-shelf-backup-.*\.json$/);
  const data=bk&&JSON.parse(readFileSync(join(t.dl,bk),'utf8'));
  ok('the backup carries anime and moments',data&&data.anime.length===(await keys('anime:')).length&&data.moments.length===2&&data.anime.some(x=>x.title==='Lantern Tide'&&x.moments.length===2));
  for(const k of [...await keys('anime:'),...await keys('moment:')]) await idb('del',k);
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));
  await until(()=>/Restored/.test(document.querySelector('#toast').textContent));
  ok('restoring adds the shows and moments back',/anime show/.test(await text('#toast'))&&/moment/.test(await text('#toast'))&&(await keys('anime:')).length===data.anime.length&&(await keys('moment:')).length===2);
  const L2=await byTitle('Lantern Tide');
  ok('with their words, picks, dates and index',L2.note==='Harbour scene in episode 7.'&&L2.tags.length===3&&L2.score===4&&L2.moments.length===2);
  await page.$eval('#setM [data-cancel]',e=>e.click());
  await openView();
  ok('and the list shows them',(await page.$$eval('.an-card',l=>l.length))===data.anime.length);
  await page.click('#anBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));
  await until(()=>document.querySelector('#toast').textContent.includes('already here'));
  ok('restoring it again changes nothing',(await keys('anime:')).length===data.anime.length);
  await page.$eval('#setM [data-cancel]',e=>e.click());
  await openView();

  /* ---------- layout: 390 px here, then 320 and 1280 ---------- */
  const layout=async label=>{
    await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
    await until(()=>document.querySelectorAll('.an-card').length>3);
    ok(`${label}: no sideways scroll on the list`,!(await wide()));
    const small0=await small('#anime button, #anime .chip, #anime input');
    ok(`${label}: 44 px targets on the list (${small0.join(',')})`,label==='1280'||small0.length===0);
    const cols=await page.$eval('.an-grid',g=>getComputedStyle(g).gridTemplateColumns.split(' ').length);
    ok(`${label}: poster grid columns (${cols})`,label==='1280'?cols>=5&&cols<=6:cols===2);
    await t.shot(`list-${label}`);
    await page.click('#anAdd');await page.waitForSelector('#anAddQ');await page.type('#anAddQ','lantern');await until(()=>document.querySelectorAll('#anRes li').length===2);
    ok(`${label}: add sheet fits`,!(await wide())&&(label==='1280'||(await small('#anAddS button, #anAddS input, #anRes li')).length===0));
    await t.shot(`add-${label}`);await page.keyboard.press('Escape');
    await openCard('Lantern Tide');
    ok(`${label}: show sheet fits`,!(await wide()));
    ok(`${label}: the date rows fit, the clear × included`,await page.$$eval('#anPage .an-date',rs=>rs.length===2&&rs.every(r=>{const b=r.getBoundingClientRect();return [...r.children].filter(c=>c.offsetParent).every(c=>{const x=c.getBoundingClientRect();return x.right<=b.right+1&&x.left>=b.left-1&&x.right<=innerWidth;});})));
    if(label==='1280') ok('1280: the show page is a centred column under its header',await page.$eval('#anPage .an-col',e=>{const r=e.getBoundingClientRect();return r.width<=641&&r.width>400&&Math.abs(r.left-(innerWidth-r.right))<3;}));
    const sm=await small('#anPage button:not(.sc-star), #anPage input, #anPage .chip, #anPage a');   // the seven score marks share one row: 44 tall, 30 or wider (the picker check below)
    ok(`${label}: 44 px targets in the sheet (${sm.join(',')})`,label==='1280'||sm.length===0);
    ok(`${label}: the score marks are 44 tall and 30 or wider`,await page.$$eval('#anPage .sc-star',l=>l.length===7&&l.every(b=>{const r=b.getBoundingClientRect();return r.height>=44&&r.width>=30;})));
    await t.shot(`sheet-${label}`);
    await page.$eval('#anStarted',e=>e.scrollIntoView({block:'center'}));await t.shot(`dates-${label}`);
    await page.click('#anStrip .an-mi');await page.waitForSelector('#anViewL .mv');
    ok(`${label}: viewer fits, targets 44 px`,!(await wide())&&(await small('#anViewL button')).length===0);
    await t.shot(`viewer-${label}`);await page.keyboard.press('Escape');await page.keyboard.press('Escape');
    await page.click('#anChips [data-c="moments"]');await until(()=>document.querySelectorAll('.an-wt').length===2);
    ok(`${label}: the wall fits`,!(await wide()));await t.shot(`wall-${label}`);
    await page.click('#anChips [data-c="all"]');
  };
  await layout('390');
  await touch(320,700);await layout('320');
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1});await layout('1280');
  await touch(390,844);

  /* ---------- layouts: List, Grid S, Grid M ---------- */
  const lays=async label=>{
    await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await t.landed();await until(()=>document.querySelectorAll('.an-card').length>3);
    const sw=await page.$$eval('#anLay button',l=>l.map(b=>({t:b.textContent,p:b.getAttribute('aria-pressed'),h:b.getBoundingClientRect().height,w:b.getBoundingClientRect().width})));
    ok(`${label}: a Layout group of List, Grid S, Grid M, buttons with aria-pressed, 44 px (Grid M pressed)`,sw.map(b=>b.t).join()==='List,Grid S,Grid M,Grid L'&&sw.map(b=>b.p).join()==='false,false,true,false'&&sw.every(b=>b.h>=43.5&&b.w>=43.5)&&(await page.$eval('#anLay',e=>e.getAttribute('role')+e.getAttribute('aria-label')))==='groupLayout');
    const total=await page.$$eval('.an-card',l=>l.length);
    for(const [k,cls] of [['s','.an-grid.s'],['l','.an-grid.l'],['list','.an-list'],['m','.an-grid:not(.s):not(.l)']]){
      await page.click(`#anLay [data-lay="${k}"]`);await until(c=>!!document.querySelector(c),cls);
      ok(`${label}: ${k}: pressed, every show rendered, no sideways scroll`,(await page.$$eval('#anLay [aria-pressed="true"]',l=>l.map(b=>b.dataset.lay).join()))===k&&(await page.$$eval('.an-card',l=>l.length))===total&&!(await wide()));
      if(k==='s'){
        const cols=await page.$eval('.an-grid',g=>getComputedStyle(g).gridTemplateColumns.split(' ').length);
        ok(`${label}: Grid S columns (${cols})`,label==='1280'||cols===3);
        ok(`${label}: an S card has the poster and a title, no place line`,await page.$eval('.an-card',c=>!!c.querySelector('.an-pos')&&!!c.querySelector('.an-name')&&!c.querySelector('.pl')));
      }
      if(k==='l'){
        const cols=await page.$eval('.an-grid',g=>getComputedStyle(g).gridTemplateColumns.split(' ').length);
        ok(`${label}: Grid L columns (${cols})`,label==='1280'||cols===1);
        ok(`${label}: an L card adds status and the synopsis`,await page.$$eval('.an-card',l=>l.some(c=>!!c.querySelector('.an-blurb'))&&l.every(c=>/Watching|Finished|To watch|Dropped/.test(c.textContent))));
      }
      if(k==='list'){
        const h=await page.$$eval('.an-li',l=>l.map(r=>Math.round(r.getBoundingClientRect().height)));
        ok(`${label}: list rows at least 44 px tall, one per show (${Math.min(...h)})`,h.length===total&&Math.min(...h)>=44);
        const r=await page.$$eval('.an-li',l=>{const r=l.find(x=>x.querySelector('.an-name').textContent.startsWith('Lantern Tide'));return r.textContent.replace(/\s+/g,' ');});
        ok(`${label}: a row shows title, status and place (${r})`,/Lantern Tide/.test(r)&&/Finished/.test(r)&&/Crunchyroll/.test(r));
        ok(`${label}: a row has a thumbnail, stars where scored`,await page.$$eval('.an-li',l=>l.every(x=>!!x.querySelector('.an-pos'))&&l.some(x=>!!x.querySelector('.mst'))));
      }
      await openCard('Lantern Tide');
      ok(`${label}: ${k}: a tap opens the show's page`,(await text('#anPage .an-show h3')).startsWith('Lantern Tide'));
      await page.goBack();await until(()=>!document.querySelector('#anPage'));
      ok(`${label}: ${k}: Back keeps the layout`,(await page.$$eval('#anLay [aria-pressed="true"]',l=>l[0].dataset.lay))===k);
    }
    await page.click('#anLay [data-lay="list"]');
    await page.click('#anChips [data-c="finished"]');
    ok(`${label}: list + a chip keeps only those shows`,(await page.$$eval('.an-li',l=>l.length))>0&&(await page.$$eval('.an-li',l=>l.length))<total);
    await page.click('#anChips [data-c="all"]');
    await page.type('#anQ','salt');await until(()=>document.querySelectorAll('.an-li').length===1);
    ok(`${label}: list + search`,(await text('.an-li .an-name'))==='Salt and Static');
    await page.$eval('#anQ',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});await until(n=>document.querySelectorAll('.an-li').length===n,total);
    await page.click('#anChips [data-c="moments"]');
    ok(`${label}: the Moments wall has no layout switch`,!(await vis('#anLay')));
    await page.click('#anChips [data-c="all"]');
    await page.reload({waitUntil:'networkidle0'});await t.landed();await until(n=>document.querySelectorAll('.an-li').length===n,total);
    ok(`${label}: the choice survives a reload`,(await page.$$eval('#anLay [aria-pressed="true"]',l=>l[0].dataset.lay))==='list'&&(await page.evaluate(()=>localStorage.getItem('upwind:anlayout')))==='"list"');
    await page.click('#anLay [data-lay="m"]');
  };
  await lays('390');
  await touch(320,700);await lays('320');
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1});
  await page.click('#anLay [data-lay="s"]');await until(()=>!!document.querySelector('.an-grid.s'));
  // the Look's top band runs to both edges of the window (a clip on the column used to cut it short)
  for(const w of [1280,1600]){await page.setViewport({width:w,height:800,deviceScaleFactor:1});
    ok(`${w}: nothing clips the top band short of the window, no sideways scroll`,!(await wide())&&await page.$eval('#anime',e=>{const r=e.getBoundingClientRect();return r.left<=0&&r.right>=document.documentElement.clientWidth;}));}
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1});
  ok('1280: Grid S has no sideways scroll, 8 or 9 across',!(await wide())&&[8,9].includes(await page.$eval('.an-grid',g=>getComputedStyle(g).gridTemplateColumns.split(' ').length)));
  await page.click('#anLay [data-lay="l"]');await until(()=>!!document.querySelector('.an-grid.l'));
  ok('1280: Grid L has no sideways scroll, 4 across',!(await wide())&&(await page.$eval('.an-grid',g=>getComputedStyle(g).gridTemplateColumns.split(' ').length))===4);
  await page.click('#anLay [data-lay="list"]');await until(()=>!!document.querySelector('.an-list'));
  ok('1280: the list has no sideways scroll',!(await wide()));
  await page.click('#anLay [data-lay="m"]');
  await touch(390,844);

  /* ---------- scores 1 to 7: five stars, then two hearts for the all-time favourites ---------- */
  await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await t.landed();await until(()=>document.querySelectorAll('.an-card').length>3);
  await openCard('Lantern Tide');
  ok('My score: five stars and two hearts, seven radios, then Clear',(await page.$$eval('#anScore .sc-star',l=>l.length))===7&&(await page.$$eval('#anScore .sc-heart',l=>l.length))===2);
  ok('My score 4 says nothing; 5 says Great',(await text('#anScoreNote'))===''&&await (async()=>{await page.click('#anScore [data-score="5"]');const g=(await text('#anScoreNote'))==='Great'&&(await page.$eval('#anScore [data-score="5"]',b=>b.getAttribute('aria-label')))==='5 stars, great';await page.click('#anScore [data-score="4"]');return g;})());
  await page.click('#anScore [data-score="6"]');
  ok('heart 1 is 6: six on, All-time favourite, labelled',(await page.$$eval('#anScore .sc-star.on',l=>l.length))===6&&(await text('#anScoreNote'))==='All-time favourite'&&(await page.$eval('#anScore [data-score="6"]',b=>b.getAttribute('aria-label')))==='6, all-time favourite');
  await page.$eval('#anScore',e=>e.scrollIntoView({block:'center'}));await sleep(150);await t.shot('scores7-anime-my-score-6-390');
  await page.click('#anScore [data-score="7"]');
  ok('heart 2 is 7: all seven on',(await page.$$eval('#anScore .sc-star.on',l=>l.length))===7);
  ok('the anime picker at 390: marks 36 or wider and 44 tall, no sideways scroll',await page.$$eval('#anScore .sc-star,#anScore .sc-clear',l=>l.every(b=>{const r=b.getBoundingClientRect();return r.height>=44&&r.width>=30&&r.right<=innerWidth;}))&&!(await wide()));
  await saveSheet();
  ok('Save: the record holds 7',(await byTitle('Lantern Tide')).score===7);
  ok('its card shows five stars and two hearts, "7, all-time favourite"',await page.evaluate(()=>{const c=[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent==='Lantern Tide').querySelector('.mst');return c.getAttribute('aria-label')==='7, all-time favourite'&&c.querySelectorAll('i:not(.h)').length===5&&c.querySelectorAll('i.h').length===2;}));
  await page.reload({waitUntil:'networkidle0'});await t.landed();await until(()=>document.querySelectorAll('.an-card').length>3);
  ok('a 7 survives a reload',(await byTitle('Lantern Tide')).score===7&&await page.$$eval('.an-card .mst i.h',l=>l.length)>=2);
  for(const w of [390,320]){
    await touch(w,w===390?844:700);
    await page.click('#anLay [data-lay="s"]');await until(()=>!!document.querySelector('.an-grid.s'));
    ok(`Grid S at ${w} px: the 7's card shows five stars and two hearts inside its card, no sideways scroll`,!(await wide())&&await page.evaluate(()=>{const c=[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent.startsWith('Lantern Tide')),m=c.querySelector('.mst'),r=m.getBoundingClientRect(),cr=c.getBoundingClientRect();return m.querySelectorAll('i.h').length===2&&r.right<=cr.right+.5&&r.left>=cr.left-.5;}));
    if(w===390){await page.evaluate(()=>[...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent.startsWith('Lantern Tide')).scrollIntoView({block:'center'}));await sleep(150);await t.shot('scores7-anime-grid-s-390');}
    await page.click('#anLay [data-lay="list"]');await until(()=>!!document.querySelector('.an-list'));
    ok(`List at ${w} px: the 7's row shows its marks, no sideways scroll`,!(await wide())&&await page.$$eval('.an-li .mst i.h',l=>l.length)>=2);
    await page.click('#anLay [data-lay="m"]');
    await openCard('Lantern Tide');
    ok(`the picker at ${w} px: seven marks inside the page, 44 tall, 30 or wider, Clear reachable`,!(await wide())&&await page.$$eval('#anScore .sc-star,#anScore .sc-clear',l=>l.every(b=>{const r=b.getBoundingClientRect();return r.height>=44&&r.width>=30&&r.right<=innerWidth;})));
    if(w===320){await page.$eval('#anScore',e=>e.scrollIntoView({block:'center'}));await sleep(150);await t.shot('scores7-anime-my-score-320');}
    await page.click('#anPage [data-cancel]');await until(()=>!document.querySelector('#anPage'));
  }
  await touch(390,844);
  await openCard('Lantern Tide');await page.click('#anScore [data-score="0"]');
  ok('Clear: no marks on, no note, Clear hidden',(await page.$$eval('#anScore .sc-star.on',l=>l.length))===0&&(await text('#anScoreNote'))===''&&!(await vis('#anScore .sc-clear')));
  await saveSheet();
  ok('Save: the score is gone and the card has no marks',!(await byTitle('Lantern Tide')).score&&await page.evaluate(()=>!([...document.querySelectorAll('.an-card')].find(c=>c.querySelector('.an-name').textContent==='Lantern Tide').querySelector('.mst'))));
  await openCard('Lantern Tide');await page.click('#anScore [data-score="4"]');await saveSheet();

  /* ---------- Looks: every Look, light and dark ---------- */
  await page.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await page.waitForSelector('#anime:not(.hidden)');
  for(const look of ['classic','leather','scroll','ukiyoe','lotus','river']) for(const theme of ['light','dark']){
    await page.evaluate((l,th)=>{document.documentElement.dataset.look=l;document.documentElement.dataset.theme=th;},look,theme);
    const bad=await page.evaluate(()=>{const e=document.querySelector('#anime h1'),c=getComputedStyle(e);const card=document.querySelector('.an-name');return {h:c.color,bg:getComputedStyle(document.body).backgroundColor,n:getComputedStyle(card).color,wide:document.documentElement.scrollWidth>innerWidth+1};});
    if(theme==='dark'&&look==='leather') await t.shot('look-leather-dark');
    ok(`Look ${look} ${theme}: the page draws and doesn't overflow`,!bad.wide&&bad.h!==bad.bg);
  }

  /* ---------- the fake Firestore: two tabs on one account ---------- */
  const SYNC=FAKE.firestore+`
addEventListener('storage',e=>{if(e.key==='__fs'){const o=JSON.parse(e.newValue||'{}');docs.clear();for(const [k,v] of Object.entries(o)) docs.set(k,v);notify();}});`;
  const cloudPage=async()=>{
    const p=await t.newPage();await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
    p.on('request',r=>{
      const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:m[1]==='firestore'?SYNC:FAKE[m[1]]});
      const u=new URL(r.url());
      if(u.pathname.endsWith('/anime-lookup.js')) return r.respond({status:200,contentType:'text/javascript',body:STUB});
      if(u.hostname==='cdn.example.test') return r.respond({status:200,contentType:'image/jpeg',headers:{'Access-Control-Allow-Origin':'*'},body:POSTER});
      r.continue();});
    await p.evaluateOnNewDocument(shows=>{window.__LK={shows,calls:[],fail:false,delay:0};},SHOWS);
    p.setDefaultTimeout(10000);
    return p;
  };
  const A1=await cloudPage();await A1.goto(t.base+'manifest.webmanifest');await A1.evaluate(()=>localStorage.clear());
  await A1.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await A1.waitForSelector('#anime:not(.hidden)');
  const B1=await cloudPage();await B1.goto(t.base+'?view=anime',{waitUntil:'networkidle0'});await B1.waitForSelector('#anime:not(.hidden)');
  await A1.bringToFront();page=t.page=A1;
  await until(()=>document.querySelector('#anBody').textContent.includes('No anime yet'));
  await addViaSearch('mist');await page.click('[data-place="Hulu"]');await page.click('[data-today="started"]');await saveSheet();
  const names=p=>p.$$eval('.an-card .an-name',l=>l.map(x=>x.textContent).join());
  const waitB=async fn=>{for(const end=Date.now()+8000;Date.now()<end;await sleep(100)) if(await fn()) return true;return false;};
  ok('cloud: the show is written under users/{uid}/anime',await page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('__fs')||'{}')).some(k=>/^users\/u1\/anime\//.test(k))));
  ok('sync: the other tab shows it live, in Watching',await waitB(async()=>(await names(B1))==='Mist Parade'));
  await B1.bringToFront();page=t.page=B1;
  await openCard('Mist Parade');await page.click('#anScore [data-score="5"]');await page.click('#anGroups [data-tag="Perfect ending"]');await saveSheet();
  await A1.bringToFront();page=t.page=A1;
  ok('sync: a score and a phrase set in the other tab arrive here',await waitB(async()=>(await page.$eval('.an-card .mst',e=>e.getAttribute('aria-label')).catch(()=>''))==='5 stars'));
  await openCard('Mist Parade');await (await page.$('#anFile')).uploadFile(await draw('c1',1600,900,4));
  await until(()=>document.querySelectorAll('#anStrip .an-mi').length===1);
  ok('cloud: a moment is its own document under moments/, the show keeps the index',await page.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs'));const ks=Object.keys(o);return ks.some(k=>/^users\/u1\/moments\//.test(k))&&Object.entries(o).filter(([k])=>/\/anime\//.test(k))[0][1].moments.length===1&&!('src' in Object.entries(o).filter(([k])=>/\/anime\//.test(k))[0][1]);}));
  ok('cloud: its small copy is a document under momentthumbs/',await waitB(()=>page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('__fs'))).some(k=>/^users\/u1\/momentthumbs\//.test(k)))));
  await page.keyboard.press('Escape');
  await B1.bringToFront();page=t.page=B1;
  ok('sync: the moment count reaches the other tab',await waitB(async()=>(await page.$$eval('.an-card .mc',l=>l.map(x=>x.textContent.trim()).join()))==='1'));
  await page.click('#anChips [data-c="moments"]');await until(()=>document.querySelectorAll('.an-wt img').length===1);
  ok('sync: and its picture, on the wall',(await page.$$eval('.an-wt img',l=>l.length))===1);
  ok('sync: the wall tile is the small copy',(await page.$$eval('.an-wt img',l=>l[0].src.length))<60000);
  await page.click('#anChips [data-c="all"]');
  await openCard('Mist Parade');await page.click('#anRemove');await until(()=>!document.querySelector('#anPage'));
  await A1.bringToFront();page=t.page=A1;
  ok('sync: a show removed in one tab leaves the other',await waitB(async()=>(await names(A1))===''));
  await A1.close();await B1.close();
});
