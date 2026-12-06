// Searching the whole library from the shelf's search box: books whose title, author, text or highlight notes hold the
// words, accent-folded; title and author matches first, then by count; counts and snippets with the word marked; a
// snippet opening the book at that place (marked as the in-book search marks it) or at a note's highlight; the book
// opening as before; the list in every view and clearing it; a book added or removed after the index was built; a note
// added; nothing past the screen's edge at 375 and 320 px. Local mode, then signed in with a faked Firebase whose
// in-memory Firestore counts server reads and keeps an offline cache, to measure what a first and a repeat search cost.
// Usage: node tests/browser/libsearch.mjs [repo dir]
// Screenshots: out/libsearch-{390,1280}-{day,night}.png.
import {start,sleep,enterLocalMode,addMarkdown} from './lib.mjs';

const t=await start('libsearch',8191);
const {ok,must,vis,text,until}=t;
const filler=(w,n)=>`${w} words fill the page between the parts that matter here. `.repeat(n);
const BOOKS={
  rites:['rites.md','Harbour Rites',['# Harbour Rites','','By Mara Quill','','## Dawn','',
    'Every morning the fishers keep a small ritual at the quay: they touch the bollard and say the boat’s name.','',filler('Morning',20),'',
    '## Dusk','','At dusk the RITUAL is longer, and the children learn it by heart.','',filler('Evening',20),'',
    'The last rituál of the year is sung, not spoken, and a ritual-of-the-tide-https://example.com/'+'a'.repeat(90)+' follows it.','']],
  ledger:['ledger.md','Salt Ledger',['# Salt Ledger','','By Ivo Penn','','The ledger keeps one ritual: the salt is weighed twice before it is sold.','',filler('Ledger',20),'']],
  garden:['garden.md','The Ritual Garden',['# The Ritual Garden','','By Oona Fell','','Planting is a ritual here, and so is the first watering.','',filler('Garden',20),'','Another ritual closes the season.','']],
  weather:['weather.md','Plain Weather',['# Plain Weather','','By Teo Marsh','','We stopped for coffee at a café near Đà Lạt, where the hills were green and the rain was warm.','',filler('Weather',20),'']],
  tide:['tide.md','Tidetablesforeveryharbouralongthenortherncoastline',['# Tidetablesforeveryharbouralongthenortherncoastline','','By Lio Grey','',
    'A ritual of tides: high water, then low, then the ritual again, and the ritual once more.','',filler('Tide',20),'']]
};
const add=k=>{const [f,title,lines]=BOOKS[k];return addMarkdown(t,f,lines.join('\n'),title);};
const home=async()=>{await t.page.click('#bHome');await t.page.waitForSelector('#shelf:not(.hidden)');};
const setQ=q=>t.page.$eval('#q',(e,q)=>{e.value=q;e.dispatchEvent(new Event('input'));},q);
// Type the words, then wait until the search has read every book: the list or the empty line names the words
const search=async q=>{await setQ(q);return until(q=>{const b=document.querySelector('#shelfBody'),s=b.querySelector('.lib-sum');return b.textContent.includes('“'+q+'”')&&!(s&&s.textContent.startsWith('Searching'));},q);};
const results=()=>t.page.$$eval('#shelfBody .lib-r',rs=>rs.map(r=>({t:r.querySelector('.lib-t').textContent,a:r.querySelector('.lib-a').textContent,n:r.querySelector('.lib-n')?.textContent||'',
  hits:[...r.querySelectorAll('.lib-hit')].map(h=>({sec:h.querySelector('small')?.textContent||'',text:h.querySelector('span').textContent,b:[...h.querySelectorAll('b')].map(b=>b.textContent)}))})));
const titles=async()=>(await results()).map(r=>r.t).join('|');
const marked=()=>t.page.evaluate(()=>CSS.highlights&&CSS.highlights.has('find')?[...CSS.highlights.get('find')][0].toString():null);
const onScreen=()=>t.page.evaluate(()=>{const r=[...CSS.highlights.get('find')][0].getBoundingClientRect();return r.height>0&&r.top>=0&&r.bottom<=innerHeight;});
// With the html/body overflow-x:clip backstop off, as overflow.mjs measures: the page is no wider than the screen
const fits=()=>t.page.evaluate(()=>{const off=document.createElement('style');off.textContent='html,body{overflow-x:visible!important}';document.head.append(off);const de=document.documentElement,w=de.scrollWidth<=de.clientWidth;off.remove();return w;});

// The Firebase SDK, faked: signed in as a made-up account; Firestore in memory, with the server's documents and an
// offline cache (the paths this device has read or written) both kept in localStorage, so a reload is a new session on
// the same device and clearing the cache is a new device. window.__reads counts server reads as Firestore bills them:
// one per document returned, one for an empty query. The cache, as the real one, answers getDocFromCache only for
// paths it holds and getDocsFromCache with those it holds.
const FAKE={
  app:'export const initializeApp=c=>({options:c});',
  auth:`const user={uid:'u1',email:'reader@example.com',getIdToken:async()=>'test-token'};
export const getAuth=()=>({currentUser:user});export class GoogleAuthProvider{setCustomParameters(){}}
export const getRedirectResult=()=>Promise.resolve(null);
export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(user));return()=>{};};
export const signInWithPopup=()=>new Promise(()=>{});export const signInWithRedirect=signInWithPopup;export const signOut=()=>Promise.resolve();`,
  firestore:`const load=k=>JSON.parse(localStorage.getItem(k)||'null');
const docs=new Map(Object.entries(load('__fs')||{})),cache=new Set(load('__fc')||[]),subs=[];window.__reads=0;
const save=()=>{localStorage.setItem('__fs',JSON.stringify(Object.fromEntries(docs)));localStorage.setItem('__fc',JSON.stringify([...cache]));};
const snap=p=>({id:p.split('/').pop(),ref:{path:p},exists:()=>docs.has(p),data:()=>docs.has(p)?structuredClone(docs.get(p)):undefined});
const under=p=>[...docs.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/'));
const query=keys=>{const d=keys.map(snap);return {empty:!d.length,docs:d,metadata:{fromCache:false}};};
const notify=()=>setTimeout(()=>subs.forEach(s=>s.cb(query(under(s.path)))));
export const initializeFirestore=()=>({}),getFirestore=()=>({}),persistentLocalCache=()=>({}),persistentMultipleTabManager=()=>({});
export const doc=(db,...p)=>({path:p.join('/')}),collection=(db,...p)=>({path:p.join('/')});
export async function setDoc(r,v){docs.set(r.path,structuredClone(v));cache.add(r.path);save();notify();}
export async function deleteDoc(r){docs.delete(r.path);cache.delete(r.path);save();notify();}
export async function getDoc(r){window.__reads++;if(docs.has(r.path)){cache.add(r.path);save();}return snap(r.path);}
export async function getDocFromCache(r){if(!cache.has(r.path)) throw Object.assign(new Error('Failed to get document from cache.'),{code:'unavailable'});return snap(r.path);}
export async function getDocs(c){const k=under(c.path);window.__reads+=Math.max(1,k.length);k.forEach(p=>cache.add(p));save();return query(k);}
export async function getDocsFromCache(c){return query(under(c.path).filter(p=>cache.has(p)));}
export function onSnapshot(c,cb){if(c.path.split('/').length%2===0) return()=>{};const s={path:c.path,cb};subs.push(s);setTimeout(()=>cb(query(under(c.path))));return()=>{const i=subs.indexOf(s);if(i>=0)subs.splice(i,1);};}`
};
const SDK=/^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js$/;
// A new page signed in to the fake. how: 'new' (nothing stored), 'device' (same server, empty cache: a new device),
// 'session' (same server and cache: the next session on this device).
async function cloud(how){
  await t.page.close();
  const p=t.page=await t.newPage();
  await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
  p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
  await p.goto(t.base+'manifest.webmanifest');
  await p.evaluate(how=>{if(how==='new') localStorage.clear();if(how==='device') localStorage.removeItem('__fc');},how);
  await p.goto(t.base,{waitUntil:'networkidle0'});await p.waitForSelector('#shelf:not(.hidden)');
  return p;
}
const reads=()=>t.page.evaluate(()=>window.__reads);

await t.run(async()=>{
  const {page}=t;
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  await enterLocalMode(t,must);
  for(const k of ['rites','ledger','garden','weather']){await add(k);await home();}
  must('four books on the shelf',(await page.$$('.book')).length===4);

  // the first search builds the index, saying so, then lists the books
  await page.$eval('#shelfBody',b=>{window.__sums=[];new MutationObserver(()=>{const s=b.querySelector('.lib-sum');if(s) window.__sums.push(s.textContent);}).observe(b,{childList:true,subtree:true});});
  ok('a search finishes',await search('ritual'));
  ok('while the index fills: "Searching 4 books…"',(await page.evaluate(()=>window.__sums)).some(s=>s.startsWith('Searching 4 books…')));
  let r=await results();
  ok(`title matches first, then by count (${r.map(x=>x.t+' '+x.n).join(', ')})`,r.map(x=>x.t).join('|')==='The Ritual Garden|Harbour Rites|Salt Ledger');
  ok('the summary counts the books',(await text('.lib-sum'))==='3 books with “ritual”');
  ok('counts: accents and case folded ("RITUAL", "rituál")',r.map(x=>x.n).join('|')==='2 matches|4 matches|1 match');
  ok('the title match marks the word in the title',await page.$eval('#shelfBody .lib-r .lib-t b',b=>b.textContent)==='Ritual');
  const rites=r[1];
  ok('two snippets: the first in reading order, the next in another part',rites.hits.length===2&&rites.hits[0].b.join()==='ritual'&&rites.hits[1].b.join()==='RITUAL'&&rites.hits[0].text.includes('fishers keep a small ritual'));
  ok('a snippet names its section, as the in-book search does',rites.hits.every(h=>/^\d\. /.test(h.sec)));
  ok('author and shelf under the title',rites.a.startsWith('Mara Quill · Unsorted · '));
  ok('one snippet for a single match',r[2].hits.length===1&&r[2].hits[0].b.join()==='ritual');
  ok('the shelf\'s controls and Continue reading step aside while searching',!(await vis('#ctrl'))&&!(await vis('#contWrap'))&&!(await vis('#shTools')));

  // accents in the query, several words, titles and authors
  await search('RITUÁL');
  ok('an accented, upper-case query finds the same',(await titles())==='The Ritual Garden|Harbour Rites|Salt Ledger');
  await search('da lat');
  r=await results();
  ok('Vietnamese: "da lat" finds "Đà Lạt", each word marked',r.length===1&&r[0].t==='Plain Weather'&&r[0].hits[0].b.join('|')==='Đà|Lạt'&&r[0].n==='2 matches');
  await search('cafe');
  ok('"cafe" finds "café"',(await results()).map(x=>x.t+':'+x.hits[0]?.b.join()).join()==='Plain Weather:café');
  await search('quill');
  r=await results();
  ok('an author match, the name marked',r.length===1&&r[0].t==='Harbour Rites'&&await page.$eval('#shelfBody .lib-a b',b=>b.textContent)==='Quill');
  await search('ritual nowhere');
  ok('every word must appear',(await text('#shelfBody .empty'))==='Nothing on the shelf matches “ritual nowhere”.');
  await setQ('r');await sleep(350);
  r=await results();
  ok('one letter matches titles and authors only, newest first',r.map(x=>x.t).join('|')==='Plain Weather|The Ritual Garden|Salt Ledger|Harbour Rites'&&r.every(x=>!x.n&&!x.hits.length));

  // a snippet opens the book at that place, marked as the in-book search marks a hit
  await search('ritual');
  await page.click('#shelfBody .lib-r:nth-child(2) .lib-hit:nth-child(3)');await t.reader();
  ok('a snippet opens its book',(await text('.hero h1')).includes('Harbour'));
  ok('… with the match marked as the in-book search marks it',await until(()=>CSS.highlights&&CSS.highlights.has('find'))&&(await marked())==='RITUAL');
  ok('… scrolled into view',await onScreen());
  ok('… and the word in the book\'s search box, its hits listed',(await page.$eval('#findQ',e=>e.value))==='ritual'&&(await text('#findSub'))==='4 matches');
  await home();
  ok('back on the shelf, the results are still there',(await titles())==='The Ritual Garden|Harbour Rites|Salt Ledger'&&(await page.$eval('#q',e=>e.value))==='ritual');
  await page.click('#shelfBody .lib-r:nth-child(2) .lib-hit:nth-child(2)');await t.reader();
  ok('the first snippet marks the first match',await until(()=>CSS.highlights&&CSS.highlights.has('find')&&[...CSS.highlights.get('find')][0].toString()==='ritual')&&await page.evaluate(()=>[...CSS.highlights.get('find')][0].startContainer.parentElement.closest('.hp').textContent.includes('fishers')));
  await home();
  await page.click('#shelfBody .lib-r:nth-child(3) .lib-b');await t.reader();
  ok('tapping the book opens it as before, with nothing marked',(await text('.hero h1')).includes('Ledger')&&!(await marked()));
  await home();

  // the list is the same in every view; clearing the box brings the view back as it was
  for(const v of ['list','grid']){
    await setQ('');await page.click(`#segView [data-v="${v}"]`);
    await search('ritual');
    ok(`${v} view: the same list`,(await titles())==='The Ritual Garden|Harbour Rites|Salt Ledger'&&!(await page.$('#shelfBody .tbl,#shelfBody .g-tile')));
  }
  await setQ('');
  ok('clearing the box shows the Grid again, at once',!!(await page.$('#shelfBody .g-tile'))&&!(await page.$('#shelfBody .lib-r'))&&await vis('#ctrl'));
  await page.click('#segView [data-v="shelves"]');
  ok('… and the Shelves view',(await page.$$('#shelfBody .shelf-row')).length>0&&await vis('#shTools'));

  // a book added after the index was built is found; a removed one goes
  await add('tide');await home();
  await search('ritual');
  ok('a book added later is read in (3 matches, by count)',(await titles())==='The Ritual Garden|Harbour Rites|Tidetablesforeveryharbouralongthenortherncoastline|Salt Ledger');
  await setQ('');
  await page.$$eval('.book',bs=>bs.find(b=>b.querySelector('.c-t').textContent==='Salt Ledger').querySelector('.c-more').click());await page.waitForSelector('#detM:not(.hidden)');
  await page.click('#dRemove');await page.click('#dRemove');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  await search('ritual');
  ok('a removed book is gone from the results',(await titles())==='The Ritual Garden|Harbour Rites|Tidetablesforeveryharbouralongthenortherncoastline');

  // a highlight note is searched; adding one reads the book again
  await search('vigil');
  ok('no note yet',!!(await page.$('#shelfBody .empty')));
  await search('cafe');await page.click('#shelfBody .lib-b');await t.reader();
  await t.select('#col p.hp');await page.click('#tool [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');
  await page.type('#noteTa','Remember the vigil by the lake');await page.click('#noteSave');await until(()=>document.querySelector('#noteBox').classList.contains('hidden'));
  await home();
  await setQ('vigil');await until(()=>!!document.querySelector('#shelfBody .lib-r')&&document.querySelector('.lib-sum').textContent.includes('“vigil”')); // read again quietly
  r=await results();
  ok('the note is found, its snippet labelled',r.length===1&&r[0].t==='Plain Weather'&&r[0].hits[0].sec==='Your note'&&r[0].hits[0].b.join()==='vigil'&&r[0].n==='1 match');
  await page.click('#shelfBody .lib-hit');await t.reader();
  ok('a note\'s snippet opens the book at its highlight',await until(()=>!!document.querySelector('mark.hl.flash')));
  await home();

  // screenshots, and nothing past the screen's edge
  await search('ritual');
  await page.evaluate(()=>{scrollTo(0,0);document.querySelector('#toast').classList.remove('on');});
  await t.shot('390-day');
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);await sleep(100);await t.shot('390-night');
  for(const w of [375,320]){await page.setViewport({width:w,height:740,deviceScaleFactor:2});await sleep(150);ok(`${w} px: the results fit (a long title, a long link in a snippet)`,await fits());}
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});await sleep(150);await t.shot('1280-night');
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);await sleep(100);await t.shot('1280-day');
  await page.setViewport({width:390,height:844,deviceScaleFactor:2});

  // signed in: what the index costs in Firestore reads
  await cloud('new');
  for(const k of ['rites','ledger','garden']){await add(k);if(k==='rites'){await t.select('#col p.hp');await t.page.click('#tool [data-c="sky"]');await until(()=>document.querySelector('#hlCount').textContent==='1');}await home();}
  must('three books, one with a highlight',(await t.page.$$('.book')).length===3);
  // the shelf entries and states are written a moment later (coalesced): wait until the server has them
  must('the writes reached the server',await until(()=>{const d=JSON.parse(localStorage.getItem('__fs')||'{}'),k=Object.keys(d);return k.filter(x=>x.includes('/meta/')).length===3&&k.some(x=>x.includes('/state/')&&(d[x].hl||[]).length===1);}));
  await t.page.evaluate(()=>{window.__reads=0;});
  ok('signed in: the search finds them',await search('ritual')&&(await titles())==='The Ritual Garden|Harbour Rites|Salt Ledger');
  const here=await reads();
  await cloud('device');await t.page.evaluate(()=>{window.__reads=0;});
  await search('ritual');
  const fresh=await reads();
  await search('harbour');await search('ritual');
  const again=await reads()-fresh;
  ok('a new device: the same results',(await titles())==='The Ritual Garden|Harbour Rites|Salt Ledger');
  await cloud('session');await t.page.evaluate(()=>{window.__reads=0;});
  await search('ritual');
  const next=await reads();
  console.log(`     reads: added on this device ${here}; a new device's first search ${fresh}; a repeat search ${again}; the next session's first search ${next}`);
  ok('reads: a new device reads each book once (header and chunk) and the highlighted book\'s state',fresh===3*2+1);
  ok('reads: a repeat search in the session reads nothing',again===0);
  ok('reads: the next session reads only the highlighted book\'s state (the rest from the cache)',next===1&&here===1);
});
