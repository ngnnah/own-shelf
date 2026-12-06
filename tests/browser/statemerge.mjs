// A book's reading state merges across devices and tabs instead of being overwritten: a bookmark or highlight added in
// one tab (or on another device) is still there after an older copy in another tab saves, and one removed there stays
// removed. Two pages in one browser profile share one IndexedDB (local mode); the cloud half does the same through a
// faked Firestore shared by two pages, and counts the server reads a save costs.
// Usage: node tests/browser/statemerge.mjs [repo dir]
// Covers: page A holds an older copy of the book; page B adds a bookmark and a highlight; A then saves by a scroll, by
// the tab hiding, and by going Home; B removes a bookmark A also loaded and A saves; A draws what B added (ribbon, mark,
// count) without a reload; plain fields (position, furthest point, finished); Mark as reading is not undone; the same in
// the cloud, where a save costs at most one server read.
import {start,enterLocalMode,addMarkdown,sleep} from './lib.mjs';

// The Firebase SDK, faked as libsearch.mjs does, but shared by two pages: the server's documents live in localStorage (one
// origin, so both pages see them), a write in one page reaches the other's onSnapshot through the storage event,
// window.__reads counts server reads (getDoc) and window.__writes the state documents written whole (a {merge:true} write of some fields isn't counted). window.__rtt delays a server read by that many ms (a slow network); window.__offline makes the
// server unreachable: getDoc answers from the cache (metadata.fromCache) and snapshots stop.
const FAKE={
  app:'export const initializeApp=c=>({options:c});',
  auth:`const user={uid:'u1',email:'reader@example.com',getIdToken:async()=>'test-token'};
export const getAuth=()=>({currentUser:user});export class GoogleAuthProvider{setCustomParameters(){}}
export const getRedirectResult=()=>Promise.resolve(null);
export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(user));return()=>{};};
export const signInWithPopup=()=>new Promise(()=>{});export const signInWithRedirect=signInWithPopup;export const signOut=()=>Promise.resolve();`,
  firestore:`const docs=new Map(),subs=[];window.__reads=0;window.__writes=0;
const refresh=()=>{docs.clear();Object.entries(JSON.parse(localStorage.getItem('__fs')||'{}')).forEach(([k,v])=>docs.set(k,v));};refresh();
const save=()=>localStorage.setItem('__fs',JSON.stringify(Object.fromEntries(docs)));
const meta=()=>({fromCache:!!window.__offline,hasPendingWrites:false});
const snap=p=>({id:p.split('/').pop(),ref:{path:p},metadata:meta(),exists:()=>docs.has(p),data:()=>docs.has(p)?structuredClone(docs.get(p)):undefined});
const under=p=>[...docs.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/'));
const query=keys=>{const d=keys.map(snap);return {empty:!d.length,docs:d,metadata:meta()};};
const isDoc=p=>p.split('/').length%2===0;
const notify=()=>{if(window.__offline) return;setTimeout(()=>subs.forEach(s=>s.cb(isDoc(s.path)?snap(s.path):query(under(s.path)))));};
addEventListener('storage',e=>{if(e.key==='__fs'){refresh();notify();}});
export const initializeFirestore=()=>({}),getFirestore=()=>({}),persistentLocalCache=()=>({}),persistentMultipleTabManager=()=>({});
export const doc=(db,...p)=>({path:p.join('/')}),collection=(db,...p)=>({path:p.join('/')});
export async function setDoc(r,v,o){refresh();if(r.path.includes('/state/')&&!(o&&o.merge))window.__writes++;docs.set(r.path,o&&o.merge?{...(docs.get(r.path)||{}),...structuredClone(v)}:structuredClone(v));save();notify();}
export async function deleteDoc(r){refresh();docs.delete(r.path);save();notify();}
export async function getDoc(r){refresh();window.__reads++;if(window.__rtt) await new Promise(x=>setTimeout(x,window.__rtt));return snap(r.path);}
export async function getDocFromCache(r){refresh();return snap(r.path);}
export async function getDocs(c){refresh();return query(under(c.path));}
export async function getDocsFromCache(c){refresh();return query(under(c.path));}
export function onSnapshot(c,cb){const s={path:c.path,cb};subs.push(s);setTimeout(()=>cb(isDoc(c.path)?snap(c.path):query(under(c.path))));return()=>{const i=subs.indexOf(s);if(i>=0)subs.splice(i,1);};}`
};
const SDK=/^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js$/;

const t=await start('statemerge',8260);
const {ok,must,until}=t;
const para=(s,p)=>`Section ${s} paragraph ${p} opens with these words and then goes on with a sentence long enough to fill several lines on a narrow phone screen, so each one is tall.`;
const BOOK='# Atlas of Winds\n\nBy Ines Calder\n\n'+[1,2,3].map(s=>`## Part ${s}\n\n`+Array.from({length:10},(_,p)=>para(s,p+1)).join('\n\n')).join('\n\n');
const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,450)))));
const idb=(p,fn,...a)=>p.evaluate((fn,...a)=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const tx=r.result.transaction('kv'),s=tx.objectStore('kv');const q=new Function('s','a','return ('+fn+')(s,a)')(s,a);q.onsuccess=()=>{r.result.close();res(q.result);};q.onerror=()=>rej(q.error);};}),fn.toString(),...a);
const stateOf=async p=>{const k=(await idb(p,'s=>s.getAllKeys()')).find(x=>x.startsWith('state:'));return (await idb(p,'(s,a)=>s.get(a[0])',k))||{};};
const scrollTo=async(p,s,n)=>{await p.evaluate(x=>{[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x)).scrollIntoView();},para(s,n).slice(0,30));await frames(p);};
const bookmark=async(p,s,n)=>{await p.bringToFront();await scrollTo(p,s,n);await p.keyboard.press('b');};
const highlight=async(p,s,n)=>{
  await p.bringToFront();
  await p.evaluate(x=>{const e=[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x));e.scrollIntoView();const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);},para(s,n).slice(0,30));
  await p.waitForFunction(()=>!document.querySelector('#tool').classList.contains('hidden'),{timeout:5000});
  await p.click('#tool [data-c="sky"]');
};
const hidden=async p=>{await p.bringToFront();return p.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));delete document.visibilityState;});};
const nudge=async p=>{await p.bringToFront();await p.evaluate(()=>{scrollBy(0,40);dispatchEvent(new Event('scroll'));});};
// poll until fn likes the stored state
async function waitState(p,fn){let st={};for(let i=0;i<40;i++){st=await stateOf(p);if(fn(st))return st;await sleep(100);}return st;}
const counts=st=>`${(st.bm||[]).length} bookmarks, ${(st.hl||[]).length} highlights`;
const ribbons=p=>p.$$eval('#col .hp.bmk',e=>e.length);
const hlCount=p=>p.$eval('#hlCount',e=>e.textContent);

await t.run(async()=>{
  const A=t.page;
  await enterLocalMode(t,must);
  await addMarkdown(t,'atlas.md',BOOK,'Atlas of Winds');
  must('A has the book open',await t.vis('#reader'));
  await bookmark(A,1,2);   // one bookmark both pages will have loaded
  await waitState(A,s=>(s.bm||[]).length===1);

  // page B: same profile, same IndexedDB, opens the same book and adds a bookmark and a highlight
  const B=await t.newPage();
  await B.goto(t.base,{waitUntil:'networkidle0'});await B.waitForSelector('#reader:not(.hidden)');await frames(B);   // the app reopens the book last read
  ok('B loaded A\'s bookmark',(await ribbons(B))===1);
  await bookmark(B,2,3);await highlight(B,2,5);
  let st=await waitState(B,s=>(s.bm||[]).length===2&&(s.hl||[]).length===1);
  must('B stored its bookmark and highlight ('+counts(st)+')',(st.bm||[]).length===2&&(st.hl||[]).length===1);

  // A, still on the older copy, saves by scrolling
  await nudge(A);await sleep(1500);
  st=await stateOf(A);
  ok('A scrolls: B\'s bookmark and highlight are still stored ('+counts(st)+')',(st.bm||[]).length===2&&(st.hl||[]).length===1);
  ok('A draws what B added: the ribbon, the highlight, the count',(await ribbons(A))===2&&await A.$$eval('#col mark.hl',m=>m.length)>0&&(await hlCount(A))==='1');

  // the tab hiding
  await bookmark(B,3,4);await waitState(B,s=>(s.bm||[]).length===3);
  await hidden(A);await sleep(1200);
  st=await stateOf(A);
  ok('A\'s tab hides: B\'s third bookmark is still stored ('+counts(st)+')',(st.bm||[]).length===3&&(st.hl||[]).length===1);

  // removal: B removes a bookmark A also holds (A merged it above), then A saves
  await B.bringToFront();await B.evaluate(()=>{document.querySelector('#bToc').click();});await B.waitForSelector('#toc.open #tocList .bmx');
  await B.click('#tocList .bmx');await waitState(B,s=>(s.bm||[]).length===2);
  await B.keyboard.press('Escape');await sleep(500);
  await nudge(A);await sleep(1500);
  st=await stateOf(A);
  ok('B removes a bookmark, A saves: it does not come back ('+counts(st)+')',(st.bm||[]).length===2);
  ok('and A\'s page drops its ribbon',(await ribbons(A))===2);

  // Home: B adds another highlight, A leaves the book
  await highlight(B,3,7);await waitState(B,s=>(s.hl||[]).length===2);
  await A.bringToFront();await A.click('#bHome');await A.waitForSelector('#shelf:not(.hidden)');await sleep(800);
  st=await stateOf(A);
  ok('A goes Home: B\'s second highlight is still stored ('+counts(st)+')',(st.hl||[]).length===2&&(st.bm||[]).length===2);

  // plain fields: another device read further and finished (written straight to the store); A saves with its older numbers
  await A.evaluate(()=>document.querySelector('.cover[data-open]').click());await A.waitForSelector('#reader:not(.hidden)');await frames(A);
  await B.evaluate(()=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');
    s.getAllKeys().onsuccess=e=>{const k=e.target.result.find(x=>x.startsWith('state:'));s.get(k).onsuccess=g=>{s.put({...g.target.result,maxP:0.9,readMs:999999,finished:true,done:[0,1,2]},k);};};tx.oncomplete=()=>{r.result.close();res();};tx.onerror=()=>rej(tx.error);};}));
  await nudge(A);await sleep(1500);
  st=await stateOf(A);
  ok('plain fields: the larger furthest point and reading time, finished from either, done united ('+counts(st)+')',
    st.maxP>=0.9&&st.readMs>=999999&&st.finished===true&&[0,1,2].every(i=>(st.done||[]).includes(i))&&(st.hl||[]).length===2);
  ok('and the position is A\'s own, not the other copy\'s',typeof st.pos==='number'&&st.pos>0);


  /* ---------- the cloud: the same, through a faked Firestore shared by two pages ---------- */
  await A.close();await B.close();
  const cloud=async()=>{
    const p=await t.newPage();
    await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
    p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
    return p;
  };
  const CA=t.page=await cloud();
  await CA.goto(t.base+'manifest.webmanifest');await CA.evaluate(()=>localStorage.clear());
  await CA.goto(t.base,{waitUntil:'networkidle0'});await CA.waitForSelector('#shelf:not(.hidden)');
  await addMarkdown(t,'atlas2.md',BOOK,'Atlas of Winds');
  const server=()=>CA.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs')||'{}'),k=Object.keys(o).find(k=>k.includes('/state/'));return k?o[k]:{};});
  const serverWait=async fn=>{let st={};for(let i=0;i<60;i++){st=await server();if(fn(st))return st;await sleep(200);}return st;};
  await bookmark(CA,1,2);
  await serverWait(s=>(s.bm||[]).length===1);
  const CB=await cloud();
  await CB.goto(t.base,{waitUntil:'networkidle0'});await CB.waitForSelector('#reader:not(.hidden)');await frames(CB);
  ok('cloud: B opens the book with A\'s bookmark',(await ribbons(CB))===1);

  // live: B adds a bookmark and a highlight; A, with the book open, takes them in without a reload or a save of its own
  await bookmark(CB,2,3);await highlight(CB,2,5);
  st=await serverWait(s=>(s.bm||[]).length===2&&(s.hl||[]).length===1);
  await CA.bringToFront();
  ok('cloud: A shows B\'s bookmark and highlight as they arrive',await CA.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===2&&document.querySelectorAll('#col mark.hl').length>0&&document.querySelector('#hlCount').textContent==='1',{timeout:8000}).then(()=>true,()=>false));

  // the server unreachable: A (older copy) must not write over the server's copy, and B's later addition survives
  await CA.evaluate(()=>{window.__offline=true;});
  await bookmark(CB,3,4);await serverWait(s=>(s.bm||[]).length===3);
  const w0=await CA.evaluate(()=>window.__writes);
  await nudge(CA);await sleep(6000);
  st=await server();
  ok('cloud: with the server unreachable A holds the lists: no whole state written, B\'s third bookmark intact ('+counts(st)+')',(await CA.evaluate(()=>window.__writes))===w0&&(st.bm||[]).length===3);
  await CA.evaluate(()=>{window.__offline=false;});
  const r0=await CA.evaluate(()=>window.__reads);
  await nudge(CA);await sleep(3500);
  st=await server();
  ok('cloud: back online A\'s next save merges: B\'s bookmarks stay and A draws the third ('+counts(st)+')',(st.bm||[]).length===3&&(await ribbons(CA))===3);
  const reads=(await CA.evaluate(()=>window.__reads))-r0;
  ok('cloud: that save cost one server read of the state document (counted '+reads+')',reads===1);

  // removal through the cloud
  await CB.bringToFront();await CB.evaluate(()=>{document.querySelector('#bToc').click();});await CB.waitForSelector('#toc.open #tocList .bmx');
  await CB.click('#tocList .bmx');await serverWait(s=>(s.bm||[]).length===2);await CB.keyboard.press('Escape');
  await nudge(CA);await sleep(3500);
  st=await server();
  ok('cloud: B removes a bookmark, A saves: it does not come back ('+counts(st)+')',(st.bm||[]).length===2);

  /* ---------- leaving the book stays quick, and offline reading keeps its place ---------- */
  await CA.bringToFront();
  await CA.evaluate(()=>{window.__rtt=400;});   // a slow network: every server read takes 400 ms
  await nudge(CA);await sleep(1200);
  const t0=Date.now();
  await CA.click('#bHome');await CA.waitForSelector('#shelf:not(.hidden)');
  const leave=Date.now()-t0;
  console.log(`INFO leaving the book with a 400 ms server read: the shelf shows after ${leave} ms`);
  ok('leaving the book does not wait for the server read (shelf after '+leave+' ms with a 400 ms read)',leave<250);
  await sleep(1500);
  await CA.evaluate(()=>{window.__rtt=0;});
  await CA.evaluate(()=>document.querySelector('.cover[data-open]').click());await CA.waitForSelector('#reader:not(.hidden)');await frames(CA);

  // offline: A scrolls and leaves; B has added a bookmark meanwhile. A's place is stored, B's marks survive
  await CA.evaluate(()=>{window.__offline=true;});
  await bookmark(CB,3,6);await serverWait(s=>(s.bm||[]).length===3);
  await CA.bringToFront();await scrollTo(CA,3,8);
  const y=await CA.evaluate(()=>scrollY);
  await CA.click('#bHome');await CA.waitForSelector('#shelf:not(.hidden)');await sleep(2500);
  st=await server();
  ok('cloud: offline, A scrolls and leaves: its place is stored ('+Math.round(st.pos)+' of '+Math.round(y)+') and B\'s three bookmarks survive ('+counts(st)+')',Math.abs((st.pos||0)-y)<5&&(st.bm||[]).length===3);
  await CA.evaluate(()=>{window.__offline=false;});
});
