// Marks are stored one entry each, so no device's save erases another device's highlights or bookmarks (HANDOFF.md,
// "How marks are stored"). Two pages stand for two devices. Cloud: a faked Firestore shared through localStorage, with
// the real one's rules for setDoc ({merge}, {mergeFields}, deleteField, arrayUnion), snapshots that include a page's own
// pending writes, and an offline switch that queues writes until the page is back (window.__offline, __goOnline()).
// Local: two tabs on one IndexedDB.
// Usage: node tests/browser/marksync.mjs [repo dir]
// Covers: the reviewer's cases for the first attempt (a remote mark between a read and a flush, offline saves, closing the
// tab or leaving right after a change, a removal then leaving, deleting a book during its leave-save), the state-merge
// branch's (A's save never erases B's marks, a removal stays removed, offline then back online), legacy-array records and
// their migration (reading, removing a legacy mark, one write), a selection or an open note box not disturbed by a
// snapshot, no read added by a mark operation, a backup round trip, and local mode across two tabs.
import {start,enterLocalMode,addMarkdown,sleep,waitForFile} from './lib.mjs';
import {SEMANTICS,SDK} from './fakefirebase.mjs';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';

const FAKE={
  app:'export const initializeApp=c=>({options:c});',
  auth:`const user={uid:'u1',email:'reader@example.com',getIdToken:async()=>'test-token'};
export const getAuth=()=>({currentUser:user});export class GoogleAuthProvider{setCustomParameters(){}}
export const getRedirectResult=()=>Promise.resolve(null);
export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(user));return()=>{};};
export const signInWithPopup=()=>new Promise(()=>{});export const signInWithRedirect=signInWithPopup;export const signOut=()=>Promise.resolve();`,
  firestore:`${SEMANTICS}
const server=new Map(),subs=[],pend=[];window.__reads=0;window.__writes=[];window.__offline=!!window.__startOffline;
const refresh=()=>{server.clear();Object.entries(JSON.parse(localStorage.getItem('__fs')||'{}')).forEach(([k,v])=>server.set(k,v));};refresh();
const save=()=>localStorage.setItem('__fs',JSON.stringify(Object.fromEntries(server)));
// what this page last saw of the server while online: an offline page reads this cache, which freezes when it goes offline
let seen=new Map(server);
const base=()=>window.__offline?seen:(seen=new Map(server));
// this page's view: its cache (or the server, online) with its own pending writes on top
const view=()=>{const m=new Map(base());for(const w of pend) m.set(w.path,w.del?undefined:applySet(m.get(w.path),w.v,w.o));return m;};
const snap=(m,p)=>({id:p.split('/').pop(),ref:{path:p},metadata:{fromCache:!!window.__offline,hasPendingWrites:pend.length>0},exists:()=>m.get(p)!==undefined,data:()=>m.get(p)!==undefined?structuredClone(m.get(p)):undefined});
const under=(m,p)=>[...m.keys()].filter(k=>m.get(k)!==undefined&&k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/'));
const query=(m,p)=>{const d=under(m,p).map(k=>snap(m,k));return {empty:!d.length,docs:d,metadata:{fromCache:!!window.__offline}};};
const isDoc=p=>p.split('/').length%2===0;
const out=s=>isDoc(s.path)?snap(view(),s.path):query(view(),s.path);
const notify=()=>setTimeout(()=>subs.forEach(s=>s.cb(out(s))));
addEventListener('storage',e=>{if(e.key==='__fs'&&!window.__offline){refresh();notify();}});
const apply=w=>{refresh();if(w.del) server.delete(w.path); else server.set(w.path,applySet(server.get(w.path),w.v,w.o));save();};
const log=(path,v,o)=>window.__writes.push({path,v:v&&JSON.parse(JSON.stringify(v,(k,x)=>x&&x.__del?'<DEL>':x)),opts:o?Object.keys(o)[0]:''});
window.__goOnline=()=>{window.__offline=false;refresh();while(pend.length) apply(pend.shift());notify();};
window.__goOffline=()=>{refresh();seen=new Map(server);window.__offline=true;};
// offline: this page never had the paths holding s, in its cache or its queue (it went offline before another device added them)
window.__forget=s=>{for(const k of [...seen.keys()]) if(k.includes(s)) seen.delete(k);for(let i=pend.length;i--;) if(pend[i].path.includes(s)) pend.splice(i,1);notify();};
export const initializeFirestore=()=>({}),getFirestore=()=>({}),persistentLocalCache=()=>({}),persistentMultipleTabManager=()=>({});
export const doc=(db,...p)=>({path:p.join('/')}),collection=(db,...p)=>({path:p.join('/')});
export async function setDoc(r,v,o){
  const w={path:r.path,v:structuredClone(v),o};log(r.path,v,o);
  if(window.__offline) pend.push(w); else apply(w);notify();}
export async function deleteDoc(r){const w={path:r.path,del:true};window.__writes.push({path:r.path,del:true});if(window.__offline) pend.push(w); else apply(w);notify();}
// a transaction reads the server's copy and fails offline, as Firestore's does
export async function runTransaction(db,fn){
  if(window.__offline) throw Object.assign(new Error('offline'),{code:'unavailable'});
  refresh();const sets=[];
  await fn({get:async r=>snap(new Map(server),r.path),set:(r,v,o)=>{sets.push([r,v,o]);log(r.path,v,o);}});
  for(const [r,v,o] of sets) apply({path:r.path,v:structuredClone(v),o});notify();}
export async function getDoc(r){if(window.__offline) throw Object.assign(new Error('offline'),{code:'unavailable'});refresh();window.__reads++;if(window.__rtt) await new Promise(x=>setTimeout(x,window.__rtt));return snap(view(),r.path);}
export async function getDocFromCache(r){if(window.__nocache&&/\\/(marks|state)\\//.test(r.path)) throw Object.assign(new Error('Failed to get document from cache.'),{code:'unavailable'});return snap(view(),r.path);}
export async function getDocs(c){if(window.__offline) throw Object.assign(new Error('offline'),{code:'unavailable'});refresh();window.__reads++;return query(view(),c.path);}
export async function getDocsFromCache(c){return query(view(),c.path);}
export function onSnapshot(c,cb){const s={path:c.path,cb},d=c.path.includes('/marks/')&&window.__snapDelay||0;let gone=false;window.__reads++;const go=()=>{if(gone)return;subs.push(s);cb(out(s));};d?setTimeout(go,d):(subs.push(s),setTimeout(()=>cb(out(s))));return()=>{gone=true;const i=subs.indexOf(s);if(i>=0)subs.splice(i,1);};}`
};

const t=await start('marksync',8470);
const {ok,must}=t;
const para=(s,p)=>`Section ${s} paragraph ${p} opens with these words and then goes on with a sentence long enough to fill several lines on a narrow phone screen, so each one is tall.`;
const BOOK='# Atlas of Winds\n\nBy Ines Calder\n\n'+[1,2,3].map(s=>`## Part ${s}\n\n`+Array.from({length:10},(_,p)=>para(s,p+1)).join('\n\n')).join('\n\n');
const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,450)))));
const scrollTo=async(p,s,n)=>{await p.bringToFront();await p.evaluate(x=>{[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x)).scrollIntoView();},para(s,n).slice(0,30));await frames(p);};
const bookmark=async(p,s,n)=>{await scrollTo(p,s,n);await p.keyboard.press('b');};
const highlight=async(p,s,n)=>{
  await p.bringToFront();
  await p.evaluate(x=>{const e=[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x));e.scrollIntoView();const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);},para(s,n).slice(0,30));
  await p.waitForFunction(()=>!document.querySelector('#tool').classList.contains('hidden'),{timeout:5000});
  await p.click('#tool [data-c="sky"]');
};
const hidden=async p=>{await p.bringToFront();return p.evaluate(()=>{Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});document.dispatchEvent(new Event('visibilitychange'));delete document.visibilityState;});};
const nudge=async p=>{await p.bringToFront();await p.evaluate(()=>{scrollBy(0,40);dispatchEvent(new Event('scroll'));});};
const ribbons=p=>p.$$eval('#col .hp.bmk',e=>e.length);
const marks=p=>p.$$eval('#col mark.hl',e=>new Set(e.map(x=>x.dataset.h)).size);
const removeBm=async p=>{await p.bringToFront();await p.evaluate(()=>document.querySelector('#bToc').click());await p.waitForSelector('#toc.open #tocList .bmx');await p.evaluate(()=>document.querySelector('#tocList .bmx').click());await p.keyboard.press('Escape');await sleep(300);};
const cloudPage=async()=>{
  const p=await t.newPage();await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
  p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
  return p;
};
const until=async(fn,ms=6000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)){if(await fn())return true;}return false;};

await t.run(async()=>{
  /* ---------------- the cloud ---------------- */
  await t.page.close();
  const A=t.page=await cloudPage();
  await A.goto(t.base+'manifest.webmanifest');await A.evaluate(()=>localStorage.clear());
  await A.goto(t.base,{waitUntil:'networkidle0'});await A.waitForSelector('#shelf:not(.hidden)');
  await addMarkdown(t,'atlas.md',BOOK,'Atlas of Winds');
  const X=await t.newPage();await X.goto(t.base+'manifest.webmanifest');   // the server, read and written directly: "another device" at its rawest
  const srv=()=>X.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs')||'{}'),k=Object.keys(o).find(k=>k.includes('/marks/'));return k?o[k]:{};});
  const live=o=>Object.keys(o||{}).filter(k=>o[k]);
  const srvMark=async()=>{const s=await srv();return {hl:live(s.hlm),bm:live(s.bmm),arrays:('hl' in s)||('bm' in s)};};
  const metaDocs=()=>X.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('__fs')||'{}')).filter(k=>k.includes('/meta/')).length);
  const remote=(fn,...a)=>X.evaluate((fn,...a)=>{const o=JSON.parse(localStorage.getItem('__fs')||'{}'),k=Object.keys(o).find(k=>k.includes('/marks/'));const s=o[k];new Function('s','a',fn)(s,a);localStorage.setItem('__fs',JSON.stringify(o));},fn,...a);   // a write landing on the marks document
  const pids=await A.evaluate(()=>[...document.querySelectorAll('#col .hp[data-pid]')].map(e=>e.dataset.pid));
  await bookmark(A,1,2);
  must('A stored its bookmark as a map entry, no arrays',await until(async()=>(await srvMark()).bm.length===1)&&!(await srvMark()).arrays);
  const first=(await srvMark()).bm[0];

  // a second device, B, opens the book (a second page, the same fake server)
  const B=await cloudPage();
  await B.goto(t.base,{waitUntil:'networkidle0'});await B.waitForSelector('#reader:not(.hidden)');await frames(B);
  ok('B opens the book with A\'s bookmark',(await ribbons(B))===1);

  // a picture added on A to a book B already holds: B shows it, and B's own edit of the book's details doesn't lose it
  const png=await A.evaluate(()=>{const c=document.createElement('canvas');c.width=90;c.height=60;c.getContext('2d').fillRect(0,0,90,60);return c.toDataURL('image/png').split(',')[1];});
  const pf=join(t.tmp,'pic.png');writeFileSync(pf,Buffer.from(png,'base64'));
  await A.bringToFront();
  await A.evaluate(()=>{const e=document.querySelectorAll('#col p.hp')[3];e.scrollIntoView({block:'center'});const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);});
  await A.waitForSelector('#tool:not(.hidden) [data-a="pic"]');
  const bookWrites=p=>p.evaluate(()=>window.__writes.filter(w=>w.path.includes('/books/')).length),bw=await bookWrites(A);
  const [fc]=await Promise.all([A.waitForFileChooser(),A.click('#tool [data-a="pic"]')]);await fc.accept([pf]);
  const pics=p=>p.$$eval('#col .bkrm',l=>l.length);
  ok('A adds a picture without writing the book again',await until(async()=>(await pics(A))===1)&&(await bookWrites(A))===bw);
  await B.bringToFront();
  ok('B, which already held the book, draws A\'s picture with no reload',await until(async()=>(await pics(B))===1)&&await until(()=>B.$eval('#col .bkrm',b=>b.closest('figure').querySelector('img').src.startsWith('data:image/jpeg'))));
  await B.evaluate(()=>document.querySelector('#barTitle').click());await B.waitForSelector('#detM:not(.hidden)');await B.type('#dAuthor',' Jr');await B.evaluate(()=>document.querySelector('#dSave').click());await sleep(600);
  const held=await X.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs'));return {pics:Object.keys(o).filter(k=>k.includes('/pics/')).length,inBook:Object.entries(o).some(([k,v])=>k.includes('/chunks/')&&JSON.stringify(v).includes('"img"'))};});
  ok('B edits the book\'s details: the picture is still on the server and on both, and not in the text',held.pics===1&&!held.inBook&&(await pics(A))===1&&(await pics(B))===1);
  await B.evaluate(()=>document.querySelector('#col .bkrm').click());
  ok('B removes it: it leaves A too',await until(async()=>(await pics(A))===0&&(await pics(B))===0));

  // live: B adds a bookmark and a highlight; A takes them in with no reload and no save of its own
  await bookmark(B,2,3);await highlight(B,2,5);
  await A.bringToFront();
  ok('A draws B\'s bookmark and highlight as they arrive, from the snapshot',await A.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===2&&document.querySelectorAll('#col mark.hl').length>0&&document.querySelector('#hlCount').textContent==='3',{timeout:8000}).then(()=>true,()=>false));

  // reviewer: a remote mark landing between A's save and its flush is not wiped by A's save
  await nudge(A);await sleep(1300);
  await remote("s.bmm=s.bmm||{};s.bmm.bRemote1={id:'bRemote1',pid:a[0],at:Date.now()}",pids[12]);
  ok('a remote bookmark landing between A\'s save and its flush shows on A',await A.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===3,{timeout:4000}).then(()=>true,()=>false));
  await sleep(3500);await nudge(A);await sleep(3500);
  let m=await srvMark();
  ok('and it is still on the server after A\'s flush and next save ('+m.bm.length+' bookmarks)',m.bm.includes('bRemote1')&&m.bm.includes(first)&&m.bm.length===3&&(await ribbons(A))===3);

  // a save writes no list and no mark: only plain fields
  const w0=await A.evaluate(()=>window.__writes.length);
  await nudge(A);await sleep(3500);
  const ws=(await A.evaluate(()=>window.__writes)).slice(w0).filter(w=>w.path.includes('/marks/'));
  ok('A\'s scroll saves write only plain fields, never hlm, bmm, hl or bm',ws.length>0&&ws.every(w=>Object.keys(w.v).every(k=>['pos','maxP','readMs','done','finished','shelf','opened'].includes(k))));

  // offline: A saves twice, B's mark lands on the server meanwhile; A's queued writes erase nothing
  await A.evaluate(()=>{window.__offline=true;});
  await remote("s.bmm.bRemote3={id:'bRemote3',pid:a[0],at:Date.now()}",pids[16]);
  await nudge(A);await sleep(1100);await nudge(A);await sleep(3500);
  await bookmark(A,3,2);   // a mark made offline too
  await sleep(500);
  ok('offline: A draws its own new bookmark at once (the snapshot holds its pending write)',(await ribbons(A))===4);
  await A.evaluate(()=>window.__goOnline());await sleep(1500);
  m=await srvMark();
  ok('back online: the queued writes land and every bookmark is there ('+m.bm.length+')',m.bm.length===5&&m.bm.includes('bRemote3')&&m.bm.includes('bRemote1'));
  ok('and A draws all five',await A.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===5,{timeout:4000}).then(()=>true,()=>false));

  // removal stays removed: B removes one A also has; A saves and goes offline-and-back
  await removeBm(B);
  await sleep(500);
  m=await srvMark();const after=m.bm.length;
  await nudge(A);await sleep(3500);
  m=await srvMark();
  ok('B removes a bookmark, A saves: it stays removed ('+after+' then '+m.bm.length+')',after===4&&m.bm.length===4&&(await ribbons(A))===4);

  // a note deleted on one device does not survive a note edit's field-level replace
  await highlight(B,3,5);
  ok('B\'s second highlight reaches A (the pen: 2 highlights + 4 bookmarks)',await A.waitForFunction(()=>document.querySelector('#hlCount').textContent==='6',{timeout:6000}).then(()=>true,()=>false));
  const hid=(await srvMark()).hl[0];
  await remote("s.hlm['"+hid+"'].note='a note'",);
  await A.waitForFunction(h=>document.querySelector('mark[data-h="'+h+'"]')?.classList.contains('noted'),{timeout:6000},hid);
  // the stand-in server is one localStorage entry that every page rewrites whole, so a page saving within the same few
  // milliseconds as this write can put the note back (Firestore can't): first let both pages' own saves finish
  {const sent=async()=>(await Promise.all([A,B].map(p=>p.evaluate(()=>window.__writes.length)))).join();
   let was='',since=0;must('both pages have finished saving',await until(async()=>{const n=await sent();if(n!==was){was=n;since=Date.now();}return Date.now()-since>1500;},15000));}
  await remote("delete s.hlm['"+hid+"'].note");
  ok('a note removed elsewhere is gone on A (whole entries replace, nothing merges back)',await A.waitForFunction(h=>!document.querySelector('mark[data-h="'+h+'"]')?.classList.contains('noted'),{timeout:6000},hid).then(()=>true,()=>false));

  // a snapshot arriving mid-selection does not touch the page; it lands when the selection ends
  await A.bringToFront();
  await scrollTo(A,1,7);
  await A.evaluate(x=>{const e=[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x));const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);},para(1,7).slice(0,30));
  await A.waitForFunction(()=>!document.querySelector('#tool').classList.contains('hidden'),{timeout:5000});
  await remote("s.bmm.bMid={id:'bMid',pid:a[0],at:Date.now()}",pids[20]);
  await sleep(800);
  const selKept=await A.evaluate(()=>!getSelection().isCollapsed&&!document.querySelector('#tool').classList.contains('hidden'));
  ok('a remote bookmark arriving mid-selection leaves the selection and toolbar alone',selKept);
  await A.evaluate(()=>getSelection().removeAllRanges());
  ok('and shows once the selection ends',await A.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===5,{timeout:5000}).then(()=>true,()=>false));

  // an open note box keeps its text while a snapshot for another mark arrives
  await scrollTo(A,1,5);
  await A.evaluate(x=>{const e=[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x));const r=document.createRange();r.selectNodeContents(e);getSelection().removeAllRanges();getSelection().addRange(r);},para(1,5).slice(0,30));
  await A.waitForFunction(()=>!document.querySelector('#tool').classList.contains('hidden'),{timeout:5000});
  await A.evaluate(()=>document.querySelector('#tool [data-a="note"]').click());
  await A.waitForSelector('#noteBox:not(.hidden)');
  await A.evaluate(()=>{const n=document.querySelector('#noteTa')||document.querySelector('#noteEd');n.focus();if('value' in n) n.value='typing'; else n.textContent='typing';n.dispatchEvent(new Event('input',{bubbles:true}));});
  await remote("s.bmm.bMid2={id:'bMid2',pid:a[0],at:Date.now()}",pids[22]);await sleep(800);
  ok('an open note box keeps its draft when a remote mark arrives, and the mark shows',await A.evaluate(()=>{const n=document.querySelector('#noteTa')||document.querySelector('#noteEd');return !document.querySelector('#noteBox').classList.contains('hidden')&&/typing/.test(n.value||n.textContent);})&&await A.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===6,{timeout:4000}).then(()=>true,()=>false));
  await A.keyboard.press('Escape');await sleep(800);

  // reviewer: close the tab 100 ms after a bookmark (a slow network)
  await A.evaluate(()=>{window.__rtt=300;});
  await scrollTo(A,2,8);const before=(await srvMark()).bm.length;
  await A.keyboard.press('b');await sleep(100);
  await A.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false})));
  await sleep(300);
  ok('a bookmark and the tab closing 100 ms later: it is stored ('+before+' then '+(await srvMark()).bm.length+')',(await srvMark()).bm.length===before+1);
  await A.evaluate(()=>{window.__rtt=0;});

  // reviewer: a bookmark, then Home 0.6 to 3 s later; a bookmark, then the app hiding; a removal, then Home
  await scrollTo(A,3,5);const b1=(await srvMark()).bm.length;
  await A.keyboard.press('b');await sleep(600);
  await A.click('#bHome');await A.waitForSelector('#shelf:not(.hidden)');await sleep(500);
  ok('a bookmark and Home 0.6 s later: stored',(await srvMark()).bm.length===b1+1);
  await A.evaluate(()=>document.querySelector('.cover[data-open]').click());await t.reader(A);await frames(A);
  await scrollTo(A,3,8);const b2=(await srvMark()).bm.length;await A.keyboard.press('b');await sleep(1500);await hidden(A);await sleep(300);
  ok('a bookmark and the app hiding 1.5 s later: stored, and still drawn ('+(await srvMark()).bm.length+')',(await srvMark()).bm.length===b2+1&&(await ribbons(A))===b2+1);
  const b3=(await srvMark()).bm.length;await removeBm(A);await sleep(1500);
  await A.click('#bHome');await A.waitForSelector('#shelf:not(.hidden)');await sleep(500);
  ok('a removal, then Home: the bookmark stays removed ('+b3+' then '+(await srvMark()).bm.length+')',(await srvMark()).bm.length===b3-1);

  // no read added: a mark operation is one write; opening the book is one listener
  await A.evaluate(()=>document.querySelector('.cover[data-open]').click());await t.reader(A);await frames(A);
  const r0=await A.evaluate(()=>window.__reads);
  await bookmark(A,1,9);await highlight(A,1,3);await nudge(A);await sleep(3200);
  ok('two mark operations and a save add no server read ('+((await A.evaluate(()=>window.__reads))-r0)+')',(await A.evaluate(()=>window.__reads))===r0);

  // reviewer: delete the book while its leave-save is slow; the shelf entry must not come back
  await A.evaluate(()=>{window.__rtt=900;});
  await nudge(A);await sleep(500);
  await A.click('#bHome');await A.waitForSelector('#shelf:not(.hidden)');
  await A.evaluate(()=>document.querySelector('#bin').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));await A.waitForSelector('#binMenu:not(.hidden)');await A.evaluate(()=>document.querySelector('#binMenu [data-bm="pick"]').click());await A.waitForSelector('#pickBar:not(.hidden)');
  await A.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(150); // clear of the select bar
  ok('the shelf scrolls its last book clear of the select bar',await A.evaluate(()=>document.querySelector('.cover[data-open]').getBoundingClientRect().bottom<=document.querySelector('#pickBar').getBoundingClientRect().top));
  await A.click('.cover[data-open]');await A.click('#pickDel');
  await A.waitForSelector('#confirmM:not(.hidden)');const typed=true;await A.type('#cfInput','yes');await A.click('#cfGo');
  await sleep(4000);
  await A.evaluate(()=>{window.__rtt=0;});
  ok('a deleted book stays off the shelf and its shelf entry stays deleted (covers '+(await A.$$eval('.cover[data-open]',e=>e.length))+', meta docs '+(await metaDocs())+', confirm shown '+!!typed+')',(await A.$$eval('.cover[data-open]',e=>e.length))===0&&(await metaDocs())===0);

  await B.close();await A.close();   // (the sections below use fresh pages; a page still open on the book would answer the rewrites too)

  /* ---------------- the older state/{id}: an overlay, folded once, never written ---------------- */
  // the server's documents for the one book on it, read and written raw: "an older app" and "another device"
  const bid=()=>X.evaluate(()=>{const k=Object.keys(JSON.parse(localStorage.getItem('__fs')||'{}')).filter(k=>/\/books\/[^/]+$/.test(k)).sort().pop();return k&&k.split('/').pop();});
  const rd=async kind=>{const id=await bid();return X.evaluate((kind,id)=>JSON.parse(localStorage.getItem('__fs')||'{}')['users/u1/'+kind+'/'+id]||null,kind,id);};
  const wr=async(kind,obj)=>{const id=await bid();return X.evaluate((kind,id,obj)=>{const o=JSON.parse(localStorage.getItem('__fs')||'{}'),k='users/u1/'+kind+'/'+id;if(obj===null) delete o[k]; else o[k]=obj;localStorage.setItem('__fs',JSON.stringify(o));},kind,id,obj);};
  const oldRec=pids=>({hl:[{id:'hOld1',color:'sky',note:'old note',segs:[{pid:pids[3],s:0,e:5}],at:1700000000000},{id:'hOld2',color:'sun',note:'',segs:[{pid:pids[5],s:0,e:5}],at:1700000001000}],
    bm:[{id:'bOld1',pid:pids[7],at:1700000002000},{id:'bOld2',pid:pids[9],at:1700000003000}],pos:0,maxP:0.3,done:[]});
  const stateWrites=p=>p.evaluate(()=>window.__writes.filter(w=>w.path.includes('/state/')).length);
  const L=await cloudPage();t.page=L;
  await L.goto(t.base+'manifest.webmanifest');await L.evaluate(()=>localStorage.clear());
  await L.goto(t.base,{waitUntil:'networkidle0'});await L.waitForSelector('#shelf:not(.hidden)');
  await addMarkdown(t,'atlas2.md',BOOK,'Atlas of Winds');
  await sleep(800);
  const lp=await L.evaluate(()=>[...document.querySelectorAll('#col .hp[data-pid]')].map(e=>e.dataset.pid));
  await L.click('#bHome');await L.waitForSelector('#shelf:not(.hidden)');await sleep(1200);
  // the record as the older app wrote it: state/{id} with arrays, and nothing under marks/
  if(process.env.DBG) console.log('DBG0',await bid(),Object.keys(await X.evaluate(()=>JSON.parse(localStorage.getItem('__fs')||'{}'))).filter(k=>!k.includes('chunks')).join(' '));
  const OLD=oldRec(lp);await wr('marks',null);await wr('state',OLD);
  const L2=await cloudPage();t.page=L2;await L.close();
  await L2.goto(t.base,{waitUntil:'networkidle0'});await L2.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(await L2.$('#shelf:not(.hidden)')) await L2.evaluate(()=>document.querySelector('.cover[data-open]').click());
  await t.reader();await frames(L2);await sleep(1200);
  if(process.env.DBG) console.log('DBG',JSON.stringify(await X.evaluate(()=>Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('__fs')||'{}')).filter(([k])=>!k.includes('chunks'))))),await ribbons(L2),await marks(L2),JSON.stringify(await L2.evaluate(()=>window.__writes)),lp.join());
  ok('an older record shows its highlights and bookmarks (the overlay)',(await ribbons(L2))===2&&(await marks(L2))===2);
  let ss=await srv();
  ok('opening it folded the older marks into marks/{id} with base: true, in one transaction write',ss.base===true&&live(ss.hlm).join()==='hOld1,hOld2'&&live(ss.bmm).join()==='bOld1,bOld2'&&ss.hlm.hOld1.note==='old note'&&(await L2.evaluate(()=>window.__writes.filter(w=>w.path.includes('/marks/')&&w.v.base).length))===1);
  ok('and never wrote state/{id}: it is exactly what the older app left',(await stateWrites(L2))===0&&JSON.stringify(await rd('state'))===JSON.stringify(OLD));

  // review s1: a device still on the older app keeps writing state/{id} (whole, with its own idea of the marks); the new data is untouched
  await bookmark(L2,3,2);await highlight(L2,2,4,'coral');await sleep(800);
  const mine=await srv();
  await wr('state',{...OLD,hl:[OLD.hl[0],{id:'hOldApp',color:'sun',note:'',segs:[{pid:lp[11],s:0,e:5}],at:1700000009000}],bm:[],pos:50,maxP:0.9,done:[0,1]});   // drops hOld2 and both bookmarks, adds its own, as an older app's save would
  await sleep(1500);await nudge(L2);await sleep(3200);
  ss=await srv();
  ok('an older app writing state/{id} leaves the new marks alone: every bookmark and highlight stays ('+live(ss.hlm).join()+' | '+live(ss.bmm).join()+')',live(ss.hlm).length===live(mine.hlm).length&&live(ss.bmm).length===live(mine.bmm).length&&live(ss.hlm).includes('hOld2')&&!live(ss.hlm).includes('hOldApp')&&live(ss.bmm).includes('bOld1'));
  ok('and this device still draws them all',(await ribbons(L2))===live(mine.bmm).length&&(await marks(L2))===live(mine.hlm).length);
  ok('and its own plain fields were not taken from the older record (maxP 0.9 there)',ss.maxP!==0.9);
  await L2.click('#bHome');await L2.waitForSelector('#shelf:not(.hidden)');await sleep(500);

  // review s2 and the null tombstone: a device offline with the older record cached removes an older-only mark and adds one; another device folds the record, removes a mark and recolours a highlight meanwhile
  await wr('marks',null);await wr('state',OLD);
  const SB=await cloudPage();await SB.evaluateOnNewDocument(()=>{window.__startOffline=true;});
  await SB.goto(t.base,{waitUntil:'networkidle0'});await SB.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  t.page=SB;if(await SB.$('#shelf:not(.hidden)')) await SB.evaluate(()=>document.querySelector('.cover[data-open]').click());
  await t.reader();await frames(SB);await sleep(800);
  ok('offline, from its cache, the older record shows through the overlay',(await ribbons(SB))===2&&(await marks(SB))===2);
  const SN=await cloudPage();t.page=SN;
  await SN.goto(t.base,{waitUntil:'networkidle0'});await SN.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(await SN.$('#shelf:not(.hidden)')) await SN.evaluate(()=>document.querySelector('.cover[data-open]').click());
  await t.reader();await frames(SN);await sleep(1200);   // folds here
  await removeBm(SN);   // the first bookmark in reading order: bOld1
  await SN.evaluate(h=>{const m=document.querySelector('#col mark.hl[data-h="hOld2"]');m.scrollIntoView();},'hOld2');await frames(SN);
  await SN.click('#col mark.hl[data-h="hOld2"]');await SN.waitForFunction(()=>!document.querySelector('#tool').classList.contains('hidden'),{timeout:5000});
  await SN.click('#tool [data-c="coral"]');await sleep(1000);
  ss=await srv();
  ok('the other device folded, removed bOld1 (its entry is gone, base) and recoloured hOld2',ss.base===true&&!live(ss.bmm).includes('bOld1')&&ss.hlm.hOld2.color==='coral');
  t.page=SB;await SB.bringToFront();
  const twice=await SB.$('#toc.open');
  await removeBm(SB);   // offline: SB still shows bOld1 first, and removes it: an older-only mark, so a null entry
  await bookmark(SB,3,4);await sleep(500);
  const q=await SB.evaluate(()=>window.__writes.filter(w=>w.path.includes('/marks/')).map(w=>JSON.stringify(w.v)));
  ok('offline, removing an older-only mark queues a null entry ('+q.join(' ')+') and no write touches state/{id}',q.some(x=>/"bOld1":null/.test(x))&&(await stateWrites(SB))===0);
  await SB.evaluate(()=>window.__goOnline());await sleep(1500);
  ss=await srv();
  ok('back online: the removed bookmark stays removed, the other device\'s recolour and removal stand, the new bookmark is there ('+live(ss.bmm).join()+' | hOld2 '+(ss.hlm.hOld2||{}).color+')',!live(ss.bmm).includes('bOld1')&&ss.hlm.hOld2.color==='coral'&&live(ss.bmm).length===2&&live(ss.bmm).includes('bOld2')&&live(ss.hlm).length===2&&JSON.stringify(await rd('state'))===JSON.stringify(OLD));
  await SN.close();await SB.close();

  /* ---------------- review s3: a highlight open in the note box when another device recolours or removes it ---------------- */
  const S=await cloudPage();t.page=S;
  await S.goto(t.base+'manifest.webmanifest');await S.evaluate(()=>localStorage.clear());await X.evaluate(()=>localStorage.clear());
  await S.goto(t.base,{waitUntil:'networkidle0'});await S.waitForSelector('#shelf:not(.hidden)');
  await addMarkdown(t,'atlas4.md',BOOK,'Atlas of Winds');
  await highlight(S,1,4);await highlight(S,2,4,'sun');await sleep(1000);
  const [h1,h2]=live((await srv()).hlm).sort();
  const openNoteOn=async h=>{await S.evaluate(h=>document.querySelector(`#col mark.hl[data-h="${h}"]`).scrollIntoView(),h);await frames(S);await S.click(`#col mark.hl[data-h="${h}"]`);
    await S.waitForFunction(()=>!document.querySelector('#tool').classList.contains('hidden'),{timeout:5000});await S.click('#tool [data-a="note"]');await S.waitForSelector('#noteBox:not(.hidden)');};
  const typeNote=txt=>S.evaluate(x=>{const n=document.querySelector('#noteTa');n.focus();n.textContent=x;n.dispatchEvent(new Event('input',{bubbles:true}));},txt);
  await openNoteOn(h1);
  await remote("s.hlm[a[0]].color='coral';",h1);await sleep(1200);
  await typeNote('typed here');await sleep(1800);
  let s3=await srv();
  ok('a colour changed elsewhere survives this device\'s note autosave, and the note is kept ('+s3.hlm[h1].color+', '+s3.hlm[h1].note+')',s3.hlm[h1].color==='coral'&&s3.hlm[h1].note==='typed here');
  ok('the open highlight took the new colour in place',(await S.$eval(`#col mark.hl[data-h="${h1}"]`,e=>e.classList.contains('c-coral'))));
  await S.click('#noteSave');await sleep(800);
  await openNoteOn(h2);
  await remote("delete s.hlm[a[0]];",h2);await sleep(1200);
  ok('a highlight removed elsewhere while its note is open: a toast says so',/removed on another device/.test(await S.$eval('#toast',e=>e.textContent)));
  await typeNote('more on h2');await sleep(1800);
  s3=await srv();
  ok('and the autosave doesn\'t bring it back; the draft is still in the box',!(s3.hlm||{})[h2]&&await S.$eval('#noteTa',e=>/more on h2/.test(e.textContent)));
  await S.click('#noteSave');await sleep(1000);
  ok('closing the box drops it from the page, still not stored',!(await S.$(`#col mark.hl[data-h="${h2}"]`))&&!((await srv()).hlm||{})[h2]);

  /* ---------------- review s4: the same text added again ---------------- */
  const C=await cloudPage();
  await X.evaluate(()=>localStorage.removeItem('upwind:last'));   // C starts on the shelf: it never opened the book
  await C.goto(t.base,{waitUntil:'networkidle0'});await C.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(await C.$('#reader:not(.hidden)')){await C.click('#bHome');await C.waitForSelector('#shelf:not(.hidden)');}
  await C.evaluate(()=>window.__goOffline());
  // (a) C's shelf is behind: it went offline before the book was added, so it doesn't know it, and adds the same text
  const atlas=await X.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('__fs')||'{}')).find(k=>k.includes('/marks/')).split('/').pop());
  await C.evaluate(id=>window.__forget('/'+id),atlas);
  must('C\'s shelf doesn\'t have the book',await until(()=>C.evaluate(()=>!document.querySelector('.cover[data-open]'))));
  t.page=S;await S.bringToFront();
  await S.click('#bHome').catch(()=>{});await S.waitForSelector('#shelf:not(.hidden)').catch(()=>{});await sleep(1500);
  await remote("s.pos=3000;s.maxP=0.6;s.readMs=1800000;s.done=[0];");   // S's reading: its place, progress, time and a checkpoint
  const before4=await srvMark();
  t.page=C;await C.bringToFront();
  await addMarkdown(t,'atlas-again.md',BOOK,'Atlas of Winds');await sleep(600);
  const dels=await C.evaluate(()=>window.__writes.filter(w=>w.del).map(w=>w.path));
  await C.evaluate(()=>window.__goOnline());await sleep(1800);
  const after4=await srvMark();
  ok('(a) a device adding the same text again deletes nothing and N\'s marks all survive ('+before4.hl.length+' highlights, '+before4.bm.length+' bookmarks then '+after4.hl.length+', '+after4.bm.length+')',!dels.some(p=>/\/(marks|state)\//.test(p))&&after4.hl.length>=before4.hl.length&&after4.bm.length>=before4.bm.length);
  const s4=await srv();
  ok('(a) and S\'s place, progress, reading time and checkpoint survive too ('+JSON.stringify({pos:s4.pos,maxP:s4.maxP,readMs:s4.readMs,done:s4.done})+')',s4.pos===3000&&s4.maxP===0.6&&s4.readMs>=1800000&&JSON.stringify(s4.done)==='[0]');
  await C.close();
  // (b) the Trash: the book is removed with its highlights, then the same text is added again: it comes back, marks and all
  t.page=S;await S.bringToFront();
  await S.goto(t.base,{waitUntil:'networkidle0'});await S.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(await S.$('#reader:not(.hidden)')){await S.click('#bHome');await S.waitForSelector('#shelf:not(.hidden)');}
  const kept=(await srvMark()).hl.length;
  await S.evaluate(()=>document.querySelector('#bin').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));await S.waitForSelector('#binMenu:not(.hidden)');
  await S.evaluate(()=>document.querySelector('#binMenu [data-bm="pick"]').click());await S.waitForSelector('#pickBar:not(.hidden)');
  await S.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(150); // clear of the select bar
  await S.click('.cover[data-open]');await S.click('#pickDel');await S.waitForSelector('#confirmM:not(.hidden)');await S.type('#cfInput','yes');await S.click('#cfGo');await sleep(2500);
  const trashKinds=()=>X.evaluate(()=>Object.entries(JSON.parse(localStorage.getItem('__fs')||'{}')).filter(([k])=>k.includes('/trash/')).map(([,v])=>v.kind));
  ok('removed with its highlights: in the Trash, marks kept ('+kept+')',(await trashKinds()).includes('book')&&(await srvMark()).hl.length===kept);
  await addMarkdown(t,'atlas-third.md',BOOK,'Atlas of Winds');await sleep(2500);
  ok('the same text added again comes back from the Trash with its highlights; the Trash entry is gone',!(await trashKinds()).includes('book')&&(await srvMark()).hl.length===kept&&(await S.$$eval('#col mark.hl',e=>e.length))>0);
  await S.close();

  /* ---------------- review s5: version skew ---------------- */
  const K=await t.newPage();t.page=K;
  await K.goto(t.base+'manifest.webmanifest');
  const gate=await K.evaluate(async base=>{
    const m=await import(base+'store.js');const errs=[];
    const L=m.makeLocal({onError:e=>errs.push(e)});await L.open();
    await L.markSet('zz','hl',{id:'q',color:'sun'});await L.putFields('zz',{pos:5});await L.put('meta:zz',{id:'zz'});await L.markDel('zz','hl','q');
    const ok2=m.makeLocal({marks:m.MARKS_VERSION,onError:e=>errs.push(e)});await ok2.open();
    await ok2.markSet('zy','hl',{id:'q',color:'sun'});
    return {errs:errs.map(e=>e.message+'|'+e.stale),wrote:!!(await L.get('state:zz')),writtenOk:!!(await ok2.get('state:zy')),v:m.MARKS_VERSION};
  },t.base);
  ok('a store used without {marks:2} refuses every write with one "Reload: a newer version is out", and a current app writes ('+gate.errs.join(',')+')',gate.v===2&&gate.errs.length===1&&/Reload: a newer version is out\|true/.test(gate.errs[0])&&!gate.wrote&&gate.writtenOk);
  await K.close();
  // the service worker installs the shell as one versioned unit
  const W=await t.newPage();t.page=W;
  await W.goto(t.base,{waitUntil:'networkidle0'});
  const sw=await W.evaluate(async()=>{await navigator.serviceWorker.ready;await new Promise(r=>setTimeout(r,800));
    const names=await caches.keys(),out={names};for(const n of names){out[n]=(await (await caches.open(n)).keys()).map(r=>new URL(r.url).pathname.split('/').pop()||'./');}return out;});
  const shellCache=Object.keys(sw).find(k=>k.startsWith('own-shelf-v'));
  ok('the service worker\'s shell is one versioned cache (beside the unversioned extras cache) holding app.js, store.js, parse.js, vocab.js, index.html and styles.css ('+sw.names.join()+')',sw.names.filter(n=>/^own-shelf-v/.test(n)).length===1&&sw.names.every(n=>/^own-shelf-v\d+/.test(n)||n==='own-shelf-ext')&&/^own-shelf-v\d+/.test(shellCache)&&['app.js','store.js','parse.js','vocab.js','index.html','styles.css'].every(f=>sw[shellCache].includes(f)));
  await W.close();

  /* ---------------- review s7: a slow first read must not set the place back ---------------- */
  const N7=await cloudPage();t.page=N7;
  await N7.goto(t.base+'manifest.webmanifest');await N7.evaluate(()=>localStorage.clear());await X.evaluate(()=>localStorage.clear());
  await N7.goto(t.base,{waitUntil:'networkidle0'});await N7.waitForSelector('#shelf:not(.hidden)');
  await addMarkdown(t,'atlas5.md',BOOK,'Atlas of Winds');
  await bookmark(N7,2,2);await highlight(N7,2,4);
  await N7.click('#bHome');await N7.waitForSelector('#shelf:not(.hidden)');await sleep(3000);await N7.close();
  await remote("s.maxP=0.8;s.readMs=3600000;s.pos=4000;");
  const D=await cloudPage();t.page=D;
  await D.evaluateOnNewDocument(()=>{window.__snapDelay=4000;window.__nocache=true;});
  await D.goto(t.base,{waitUntil:'networkidle0'});await D.waitForSelector('#shelf:not(.hidden)');
  await D.evaluate(()=>document.querySelector('.cover[data-open]').click());await t.reader();await frames(D);
  await nudge(D);await sleep(600);await nudge(D);   // reading a little before the late snapshot: nothing may be sent
  const early=await D.evaluate(()=>window.__writes.filter(w=>w.path.includes('/marks/')).map(w=>Object.keys(w.v)));
  await sleep(5200);
  ok('until a server snapshot arrives, the blank start sends no plain field ('+JSON.stringify(early)+')',early.length===0);
  ok('the late snapshot brings the marks in',(await ribbons(D))===1&&(await marks(D))===1);
  await nudge(D);await sleep(6000);await nudge(D);await sleep(3500);
  ss=await srv();
  ok('after a short read the server keeps its furthest point and reading time ('+ss.maxP+', '+ss.readMs+')',ss.maxP>=0.8&&ss.readMs>=3600000);
  await D.close();

  /* ---------------- a backup round trip ---------------- */
  const Q=await cloudPage();t.page=Q;
  await Q.goto(t.base+'manifest.webmanifest');await Q.evaluate(()=>localStorage.clear());
  await Q.goto(t.base,{waitUntil:'networkidle0'});await Q.waitForSelector('#shelf:not(.hidden)');
  await addMarkdown(t,'atlas6.md',BOOK,'Atlas of Winds');
  await bookmark(Q,1,2);await bookmark(Q,2,3);await highlight(Q,1,5);await highlight(Q,2,5);await highlight(Q,3,5);await sleep(1500);
  await Q.click('#bHome');await Q.waitForSelector('#shelf:not(.hidden)');await sleep(500);
  await Q.click('#setBtn');await Q.waitForSelector('#setM:not(.hidden)');
  await Q.waitForSelector('#backupBtn',{visible:true});
  await Q.click('#backupBtn');
  const bk=await waitForFile(t.dl,/^own-shelf-backup-.*\.json$/);
  const data=JSON.parse(readFileSync(join(t.dl,bk),'utf8'));
  const bs=data.books[0].state;
  ok('the backup keeps the array format: hl and bm arrays, no maps',Array.isArray(bs.hl)&&Array.isArray(bs.bm)&&bs.hl.length===3&&bs.bm.length===2&&!('hlm' in bs)&&!('bmm' in bs));
  // restore on a fresh device
  const R=await cloudPage();
  await R.goto(t.base+'manifest.webmanifest');await R.evaluate(()=>localStorage.clear());
  await X.evaluate(()=>localStorage.clear());
  await R.goto(t.base,{waitUntil:'networkidle0'});await R.waitForSelector('#shelf:not(.hidden)');
  await R.click('#setBtn');await R.waitForSelector('#setM:not(.hidden)');
  await (await R.$('#restoreFile')).uploadFile(join(t.dl,bk));
  await sleep(2500);
  ss=await srv();
  ok('a restore writes each mark as its own map entry ('+Object.keys(ss.hlm||{}).length+' highlights, '+Object.keys(ss.bmm||{}).length+' bookmarks)',Object.keys(ss.hlm||{}).length===3&&Object.keys(ss.bmm||{}).length===2&&!('hl' in ss)&&!('bm' in ss));
  await R.evaluate(()=>{document.querySelector('#setM [data-cancel]')?.click();});

  /* ---------------- local mode: two tabs on one IndexedDB ---------------- */
  await Q.close();await R.close();await X.close();
  const LA=t.page=await t.newPage();
  await enterLocalMode(t,must);
  await addMarkdown(t,'atlas3.md',BOOK,'Atlas of Winds');
  const idb=(p,fn,...a)=>p.evaluate((fn,...a)=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
    r.onsuccess=()=>{const tx=r.result.transaction('kv'),s=tx.objectStore('kv');const q=new Function('s','a','return ('+fn+')(s,a)')(s,a);q.onsuccess=()=>{r.result.close();res(q.result);};q.onerror=()=>rej(q.error);};}),fn.toString(),...a);
  const stateOf=async p=>{const k=(await idb(p,'s=>s.getAllKeys()')).find(x=>x.startsWith('state:'));return (await idb(p,'(s,a)=>s.get(a[0])',k))||{};};
  const cnt=st=>`${(st.bm||[]).length} bookmarks, ${(st.hl||[]).length} highlights`;
  await bookmark(LA,1,2);await sleep(800);
  const LB=await t.newPage();
  await LB.goto(t.base,{waitUntil:'networkidle0'});await LB.waitForSelector('#reader:not(.hidden)');await frames(LB);
  ok('tab B loaded A\'s bookmark',(await ribbons(LB))===1);
  await bookmark(LB,2,3);await highlight(LB,2,5);await sleep(800);
  ok('tab A draws what B added without a reload (BroadcastChannel)',await LA.waitForFunction(()=>document.querySelectorAll('#col .hp.bmk').length===2&&document.querySelectorAll('#col mark.hl').length>0,{timeout:6000}).then(()=>true,()=>false));
  await nudge(LA);await sleep(1200);await hidden(LA);await sleep(600);
  let st=await stateOf(LA);
  ok('A saves by scrolling and hiding: B\'s marks are still stored ('+cnt(st)+')',(st.bm||[]).length===2&&(st.hl||[]).length===1);
  await removeBm(LB);await sleep(800);
  await nudge(LA);await sleep(1200);
  st=await stateOf(LA);
  ok('B removes a bookmark, A saves: it stays removed ('+cnt(st)+')',(st.bm||[]).length===1&&(await ribbons(LA))===1);
  await bookmark(LA,3,2);await highlight(LB,3,7);await sleep(900);
  st=await stateOf(LA);
  ok('each tab\'s new mark lands whole in one transaction each ('+cnt(st)+')',(st.bm||[]).length===2&&(st.hl||[]).length===2);
});
