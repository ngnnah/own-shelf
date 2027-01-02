// Chapter to chapter (signed in; Firebase faked, fakefirebase.mjs). Nhat, 2026-12-11: "ch161 to ch162. error Couldnt find that text.
// also sometimes an arbitrary next chapter takes a long while to load. also ch163 to 164 load screen 'reading' for a long time."
// What this holds: the second Firestore (books of pages) is signed in once, when the device signs in, not on the first chapter;
// a second Firestore that fails or answers an empty snapshot, and a header read that fails once, still open the chapter; a read
// with no answer says so (not "Couldn't find that text") and never leaves "Loading…" up; a chapter read in page view reads the
// next one ahead into the app's store a few pages from its end (on line, data saver off, books of pages only), and the next
// chapter then opens from this device; a chapter opened while the one before it is still being saved opens; Settings →
// Downloads on this device says how the last chapter opened.
// Usage: node tests/browser/chapterload.mjs [repo dir]   (TEST_PORT_OFFSET shifts the port; SHOTS_DIR: chapter-load-settings-390.png)
// With a repo dir from before the change it prints the "before" times (the checks of the new behaviour fail there).
import {join} from 'node:path';
import {start,sleep} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';

const t=await start('chapterload',8241);
const {ok,vis,text,until}=t;
const shots=process.env.SHOTS_DIR;
const LAT=300; // ms a server read takes: a phone on a mobile network

// pictures drawn on a canvas, noisy so each is tens of KB, never a real picture
const draw=n=>t.page.evaluate(n=>{const c=document.createElement('canvas');c.width=160;c.height=240;const g=c.getContext('2d'),d=g.createImageData(160,240);
  for(let i=0;i<d.data.length;i+=4){const v=Math.random()*255;d.data[i]=v;d.data[i+1]=(v+n*40)%255;d.data[i+2]=255-v;d.data[i+3]=255;}g.putImageData(d,0,0);
  g.fillStyle='#fff';g.font='bold 120px sans-serif';g.textAlign='center';g.fillText(String(n+1),80,150);return c.toDataURL('image/jpeg',.5);},n);
const imgs=await Promise.all([0,1,2,3,4,5].map(draw));
const T0=1700000000000,PAGES=6;
const names=['One','Two','Three','Four'];
const server=()=>{
  const d={};
  const head=(id,title,k,words)=>({id,title,author:'',written:'',source:'',added:T0+k,words,sections:[{i:0,heading:null,subs:[],words,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',nChunks:1});
  const meta=(id,title,k,words,shelf)=>({id,title,author:'',written:'',writtenSort:'',source:'',added:T0+k,shelf,words,secs:1,opened:0,progress:.3,finished:false,hl:0,bm:0});
  const add=(id,title,k,shelf)=>{
    d['users/u1/books/'+id]=head(id,title,k,0);d[`users/u1/books/${id}/chunks/0`]={i:0,blocks:imgs.slice(0,PAGES).map((src,i)=>({id:'b'+i,sec:0,t:'img',src}))};
    d['users/u1/meta/'+id]=meta(id,title,k,0,shelf);d['users/u1/marks/'+id]={base:true,pos:0,pg:0,maxP:.1,done:[]};
  };
  names.forEach((n,k)=>add('ch'+(k+1),`Test Manga · ${k+1}. ${n}`,k,'s1'));
  add('m1','Mixed · 1. Pictures',10,'s2');
  d['users/u1/books/m2']=head('m2','Mixed · 2. Words',11,40);d['users/u1/books/m2/chunks/0']={i:0,blocks:[{id:'b0',sec:0,t:'p',text:'Some words in a book of text. '.repeat(8),marks:[],fns:[]}]};
  d['users/u1/meta/m2']=meta('m2','Mixed · 2. Words',11,40,'s2');
  d['users/u1/settings/app']={shelves:[{id:'s1',name:'Manga'},{id:'s2',name:'Mixed'}]};
  return d;
};
// a new session on this device with the account above; knobs: localStorage keys of the fake (fakefirebase.mjs)
async function boot(knobs={}){
  const p=await cloudIn(t,'new',{lat:LAT});
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.deleteDatabase('own-shelf-downloads');q.onsuccess=q.onerror=q.onblocked=()=>r();}));   // a new device holds no chapters (the browser keeps IndexedDB across the files' sessions)
  await p.evaluate((s,k)=>{localStorage.setItem('__fs',JSON.stringify(s));localStorage.removeItem('__fc');for(const [a,b] of Object.entries(k)) localStorage.setItem(a,b);},server(),knobs);
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');
  await p.waitForSelector('[data-open="ch1"]');
  return p;
}
const dlIds=p=>p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
  r.onsuccess=()=>{const g=r.result.transaction('info').objectStore('info').getAllKeys();g.onsuccess=()=>{r.result.close();res(g.result.map(k=>k.split('/')[1]).sort().join());};};r.onerror=()=>res('');}));
const waitIds=async(p,want,ms=6000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)) if((await dlIds(p))===want) return true;return false;};
const memReads=p=>p.evaluate(()=>window.__memReads||0);
const cached=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('__fc')||'[]'));
const lastCh=p=>p.evaluate(()=>(JSON.parse(localStorage.getItem('upwind:prefs')||'{}')).lastCh||null);
const title=p=>p.$eval('.hero h1',e=>e.textContent).catch(()=>'');
const pages=p=>p.$$eval('#pager .pgs[data-i]',e=>e.length);
const openFromShelf=async(p,id)=>{await p.evaluate(id=>document.querySelector(`[data-open="${id}"]`).click(),id);await p.waitForFunction(()=>document.querySelectorAll('#pager .pgs[data-i]').length>0,{timeout:20000});await sleep(900);};
const home=async p=>{await p.evaluate(()=>document.querySelector('#bHome').click());await p.waitForSelector('#shelf:not(.hidden)');await sleep(150);};
// the pager to a slide (a page, or the next chapter's slide), as a swipe would: its settle opens the chapter
const slide=(p,sel)=>p.evaluate(sel=>{document.querySelector('#pager '+sel).scrollIntoView({inline:'start',block:'nearest'});},sel);
const toPage=(p,i)=>slide(p,`.pgs[data-i="${i}"]`);
// the next chapter's slide, then wait for the chapter named; → ms from the swipe to its page on screen (includes the app's 100 ms settle wait)
async function next(p,name){
  await toPage(p,PAGES-1);await sleep(400);   // the last page, as a reader comes to it
  await p.evaluate(()=>{window.__t0=performance.now();});
  await slide(p,'[data-side="next"]');
  const w=await p.waitForFunction(n=>document.querySelector('.hero h1')&&document.querySelector('.hero h1').textContent.includes(n)?performance.now()-window.__t0:false,{timeout:40000,polling:'raf'},name).then(h=>h.jsonValue(),()=>-1);
  if(w<0) console.log('DIAG',await p.evaluate(()=>[location.search,document.querySelector(".hero h1")&&document.querySelector(".hero h1").textContent,document.querySelector("#toast").textContent,document.querySelector("#busy").className,document.querySelector("#pager").className,document.querySelector("#barTitle")&&document.querySelector("#barTitle").textContent]));
  await sleep(900);
  return Math.round(w);
}
const saver=p=>p.evaluate(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true},configurable:true}));   // the data saver on: nothing is read ahead, so the chapter after is read when opened
const toast=p=>p.$eval('#toast',e=>e.classList.contains('on')?e.textContent:'');
const shorts=[];

await t.run(async()=>{
  // ---- the second Firestore is signed in when the device signs in
  let p=await boot({__authlat:1200});
  ok('the second Firestore is signed in at start, before any chapter is opened',await p.waitForFunction(()=>window.__pagesSignIns===1,{timeout:8000}).then(()=>true,()=>false)&&(await memReads(p))===0);
  await openFromShelf(p,'ch1');
  ok('opening the first chapter signs nothing in again (once per launch)',(await p.evaluate(()=>window.__pagesSignIns))===1&&(await pages(p))>=1&&await waitIds(p,'ch1'));


  // ---- the next chapter, read from the server (nothing read ahead): the time, and where it came from
  p=await boot();
  await saver(p);
  await openFromShelf(p,'ch1');
  const cold=await next(p,'Two');
  console.log(`TIME next chapter from the server, ${LAT} ms per read, swipe to page on screen: ${cold} ms`);
  ok('the next chapter opens from page view',cold>0&&(await pages(p))>=PAGES);
  const lc=await lastCh(p);
  ok('and the device notes how it opened: where from, how long ('+JSON.stringify(lc)+')',!!lc&&lc.from==='server'&&lc.ms>0&&lc.ms<cold+50);
  await home(p);await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');await until(()=>document.querySelector('#dlTotal').textContent!=='');await sleep(250);
  ok('Settings says so: "'+await text('#dlLast',p)+'"',/^Last chapter: \d+\.\d s, from the server( · [\d.]+ MB)?$/.test(await text('#dlLast',p)));
  await p.evaluate(()=>document.querySelector('#sDevice').scrollIntoView({block:'start'}));await sleep(300);
  if(shots) await p.screenshot({path:join(shots,'chapter-load-settings-390.png')});


  // ---- a second Firestore that answers an empty snapshot (the SDK does when it decides it is offline) or fails
  for(const [knob,label] of [['__memempty','an empty snapshot'],['__memfail','an error']]){
    p=await boot({[knob]:'1'});
    await saver(p);
    await openFromShelf(p,'ch1');
      ok(`the second Firestore answering ${label}: the chapter still opens, read the normal way`,(await pages(p))>=PAGES&&(await cached(p)).includes('users/u1/books/ch1/chunks/0'));
    ok(`…and says nothing is missing (no "Couldn't find that text")`,!/Couldn't find/.test(await toast(p)));
    const c2=await next(p,'Two');
    ok(`…and the next chapter too (${c2} ms)`,c2>0);

  }

  // ---- a header read that fails once is read again
  p=await boot();
  await p.evaluate(()=>localStorage.setItem('__docfail','1'));
  await openFromShelf(p,'ch1');
  ok('a header read that fails once: read again, the chapter opens',(await pages(p))>=PAGES&&!/Couldn't find|No answer/.test(await toast(p)));


  // ---- no answer at all: it says so, and "Loading…" goes
  p=await boot();
  await p.evaluate(()=>{localStorage.setItem('__memfail','1');localStorage.setItem('__chunkfail','1');});
  await p.evaluate(()=>{window.__errs=[];window.addEventListener('unhandledrejection',e=>window.__errs.push(String(e.reason)));});
  await p.evaluate(()=>document.querySelector('[data-open="ch1"]').click());
  await sleep(2500);
  ok('chunks that cannot be read: a message that there was no answer (not "Couldn\'t find that text"), the shelf stays, and Loading… is gone',/No answer from the server/.test(await toast(p))&&await vis('#shelf',p)&&!(await vis('#busy',p)));
  ok('and no error is left unhandled',(await p.evaluate(()=>window.__errs.length))===0);


  // ---- read ahead: a few pages before the end of a chapter read in page view
  p=await boot();
  await openFromShelf(p,'ch1');
  await waitIds(p,'ch1');
  const m0=await memReads(p);
  await toPage(p,2);await sleep(1500);
  ok('three pages from the end is not yet near: nothing read ahead',(await dlIds(p))==='ch1'&&(await memReads(p))===m0);
  await toPage(p,PAGES-3);
  ok('a few pages from the end: the next chapter is read into the app\'s store',await waitIds(p,'ch1,ch2'));
  ok('…one chapter only (the one after it waits)',(await memReads(p))===m0+1&&(await dlIds(p))==='ch1,ch2');
  const m1=await memReads(p);
  const warm=await next(p,'Two');
  console.log(`TIME next chapter read ahead, ${LAT} ms per read, swipe to page on screen: ${warm} ms`);
  ok('the next chapter opens, with no server read for its pages',warm>0&&(await pages(p))>=PAGES&&(await memReads(p))===m1);
  const lc2=await lastCh(p);
  ok('and the device notes it came from this device ('+JSON.stringify(lc2)+')',!!lc2&&lc2.from==='device');
  ok('read ahead is faster than a read from the server ('+warm+' vs '+cold+' ms)',warm>0&&warm<cold);
  await toPage(p,PAGES-3);
  ok('the chapter after that is read ahead in turn',await waitIds(p,'ch1,ch2,ch3'));
  // Settings → Downloads on this device
  await home(p);await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');await until(()=>document.querySelector('#dlTotal').textContent!=='');await sleep(250);
  const line=await text('#dlLast',p);
  ok('Settings, Downloads on this device: "'+line+'"',/^Last chapter: \d+\.\d s, from this device( · [\d.]+ MB)?$/.test(line));
  await p.click('#setM [data-cancel]');await p.waitForSelector('#setM',{hidden:true});


  // ---- nothing read ahead: offline, data saver on, a text book next, a text book open
  p=await boot();
  await openFromShelf(p,'ch1');await waitIds(p,'ch1');
  await p.setOfflineMode(true);await sleep(300);
  const m2=await memReads(p);
  await toPage(p,PAGES-3);await sleep(1500);
  ok('offline: nothing is read ahead',(await dlIds(p))==='ch1'&&(await memReads(p))===m2);
  await p.setOfflineMode(false);await sleep(300);


  p=await boot();
  await p.evaluate(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true},configurable:true}));
  await openFromShelf(p,'ch1');await waitIds(p,'ch1');
  const m3=await memReads(p);
  await toPage(p,PAGES-3);await sleep(1500);
  ok('the data saver on: nothing is read ahead',(await dlIds(p))==='ch1'&&(await memReads(p))===m3);


  p=await boot();
  await openFromShelf(p,'m1');await waitIds(p,'m1');
  const m4=await memReads(p);
  await toPage(p,PAGES-3);await sleep(1500);
  ok('a text book comes next: nothing is read ahead',(await dlIds(p))==='m1'&&(await memReads(p))===m4);
  await home(p);
  await p.evaluate(()=>document.querySelector('[data-open="m2"]').click());await t.reader(p);await sleep(1200);
  ok('a text book open: read when opened (not ahead) and, since v62, saved in the app\'s store like any book',await waitIds(p,'m1,m2')&&(await memReads(p))===m4+1);


  // ---- a chapter opened while the store is busy saving (IndexedDB held for 2.5 s by another connection, as a 9 MB save holds it)
  p=await boot();
  await openFromShelf(p,'ch1');await waitIds(p,'ch1');
  await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);
    r.onsuccess=()=>{const tx=r.result.transaction(['info','books'],'readwrite'),s=tx.objectStore('books'),end=performance.now()+2500;let n=0;
      const spin=()=>{if(performance.now()<end){s.get('x'+(n++)).onsuccess=spin;}};spin();tx.oncomplete=()=>r.result.close();res();};}));
  const n1=await next(p,'Two');
  ok('the next chapter opens while the store is busy with another save ('+n1+' ms)',n1>0&&(await pages(p))>=PAGES);
  ok('and is saved once the store is free, the read ahead and the open having shared one server read',await waitIds(p,'ch1,ch2',9000)&&(await memReads(p))===2);
});
