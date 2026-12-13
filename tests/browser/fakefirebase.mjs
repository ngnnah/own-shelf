// The Firebase SDK, faked (shared by libsearch.mjs and libsearch-speed.mjs): signed in as a made-up account; Firestore in memory, with the server's documents and an
// offline cache (the paths this device has read or written) both kept in localStorage, so a reload is a new session on
// the same device and clearing the cache is a new device. window.__reads counts server reads as Firestore bills them:
// one per document returned, one for an empty query. The cache, as the real one, answers getDocFromCache only for
// paths it holds and getDocsFromCache with those it holds.
export const SEMANTICS=`// setDoc as Firestore does: plain = replace, {merge:true} merges maps deeply, {mergeFields:[FieldPath]} replaces those paths;
// deleteField() removes, arrayUnion() unites (a state's marks are map entries, see store.js)
export class FieldPath{constructor(...s){this.segs=s;}}
export const deleteField=()=>({__del:1}),arrayUnion=(...a)=>({__union:a});
const isMap=v=>v&&typeof v==='object'&&!Array.isArray(v)&&!v.__del&&!v.__union;
const putV=(o,k,v)=>{if(v&&v.__del) delete o[k]; else if(v&&v.__union) o[k]=[...new Set([...(o[k]||[]),...v.__union])]; else o[k]=structuredClone(v);};
const deepMerge=(o,d)=>{for(const [k,v] of Object.entries(d)){if(isMap(v)){if(!isMap(o[k])) o[k]={};deepMerge(o[k],v);}else putV(o,k,v);}};
// the document after setDoc(v, o) on one holding old (undefined if none)
const applySet=(old,v,o)=>{
  const cur=structuredClone(old||{});
  if(o&&o.mergeFields){for(const f of o.mergeFields){const segs=f instanceof FieldPath?f.segs:String(f).split('.');let src=v;for(const k of segs) src=src[k];let dst=cur;for(const k of segs.slice(0,-1)){if(!isMap(dst[k])) dst[k]={};dst=dst[k];}putV(dst,segs[segs.length-1],src);}return cur;}
  if(o&&o.merge){deepMerge(cur,v);return cur;}
  const n={};deepMerge(n,v);return n;
};`;
export const FAKE={
  app:'export const initializeApp=(c,name)=>({options:c,name:name||"[DEFAULT]"});',
  auth:`const user={uid:'u1',email:'reader@example.com',getIdToken:async()=>'test-token'};
const auths=new Map();export const getAuth=a=>{const k=a&&a.name||'[DEFAULT]';if(!auths.has(k)) auths.set(k,{currentUser:k==='[DEFAULT]'?user:null,name:k});return auths.get(k);};
export const updateCurrentUser=async(a,u)=>{const L=Number(localStorage.getItem('__authlat')||0);if(L) await new Promise(r=>setTimeout(r,L));if(localStorage.getItem('__authfail')) throw Object.assign(new Error('auth/invalid-auth'),{code:'auth/invalid-auth'});a.currentUser=u;localStorage.setItem('__pagesauth',u?u.uid:'');window.__pagesSignIns=(window.__pagesSignIns||0)+1;};
export const initializeAuth=a=>getAuth(a),inMemoryPersistence={type:'NONE'};export class GoogleAuthProvider{setCustomParameters(){}}
export const getRedirectResult=()=>Promise.resolve(null);
export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(localStorage.getItem('__signedout')?null:user));return()=>{};};   // __signedout: a visit that is not signed in (the sign-in screen, local mode)
export const signInWithPopup=()=>new Promise(()=>{});export const signInWithRedirect=signInWithPopup;export const signOut=()=>Promise.resolve();`,
  firestore:`const LAT=Number(localStorage.getItem('__lat')||0),CLAT=Number(localStorage.getItem('__clat')||0),wait=ms=>ms?new Promise(r=>setTimeout(r,ms)):0;
const load=k=>JSON.parse(localStorage.getItem(k)||'null');
const docs=new Map(Object.entries(load('__fs')||{})),cache=new Set(load('__fc')||[]),subs=[];window.__reads=0;
const SYN=Number(localStorage.getItem('__synth')||0);
const save=()=>{if(!SYN) localStorage.setItem('__fs',JSON.stringify(Object.fromEntries(docs)));localStorage.setItem('__fc',JSON.stringify([...cache]));};

// A made-up library of __synth books (the server's documents are built here, not stored: too big for localStorage):
// most are novel chapters of 2,500 to 4,500 words in one chunk, one in thirty a long book of 150,000 words in two
// chunks, one in ten has a highlight with a note, one in five holds "ritual" a few times, two have it in the title.
{
  let s=1;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;},pick=a=>a[Math.floor(rnd()*a.length)];
  const syl=['ka','lo','mi','ren','tu','sa','vel','dor','an','pe','ri','shu','mor','ta','be','ul','fen','gi','nor','ha'];
  const word=()=>{let w='';for(let i=0,n=1+Math.floor(rnd()*3);i<n;i++) w+=pick(syl);return w;};
  const para=(n,ritual)=>{const w=[];for(let i=0;i<n;i++) w.push(word());if(ritual) w[Math.floor(rnd()*n)]='ritual';w[0]=w[0][0].toUpperCase()+w[0].slice(1);return w.join(' ')+'.';};
  for(let i=0;i<SYN;i++){
    const id='syn'+i,long=i%30===7,words=long?150000:2500+Math.floor(rnd()*2000),nb=Math.ceil(words/80),rit=i%5===1;
    const blocks=[];for(let j=0;j<nb;j++) blocks.push({id:'p'+j,t:'p',text:para(80,rit&&j%Math.ceil(nb/3)===1),sec:0});
    const per=long?Math.ceil(nb/2):nb,n=Math.ceil(nb/per),title=i===3||i===90?'The Ritual of '+word():'Book '+word()+' '+i,author=word()+' '+word();
    docs.set('users/u1/books/'+id,{id,title,author,added:1700000000000+i*1000,words,sections:[{title:'One'}],nChunks:n});
    for(let c=0;c<n;c++) docs.set('users/u1/books/'+id+'/chunks/'+c,{i:c,blocks:blocks.slice(c*per,(c+1)*per)});
    const hl=i%10===4;
    if(hl) docs.set('users/u1/state/'+id,{hl:[{id:'h1',color:'sun',note:'a note on '+word()+(i%20===4?' ritual':''),segs:[{pid:'p0',s:0,e:3}],at:1700000000000}],pos:0,maxP:0,done:[]});
    docs.set('users/u1/meta/'+id,{id,title,author,written:'',writtenSort:'',source:'',added:1700000000000+i*1000,shelf:'',words,secs:1,opened:0,progress:0,finished:false,hl:hl?1:0});
  }
}
const snap=p=>({id:p.split('/').pop(),ref:{path:p},metadata:{fromCache:false},exists:()=>docs.has(p),data:()=>docs.has(p)?structuredClone(docs.get(p)):undefined});
const under=p=>[...docs.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/'));
const query=keys=>{const d=keys.map(snap);return {empty:!d.length,docs:d,metadata:{fromCache:false}};};
// __wlat: a listener's snapshot of a local write reaches it that many ms late, and shows the documents as they were when the write was made (the SDK
// raises its local events only once its offline store has saved the write, which on a phone takes long behind big pictures; the app has gone on meanwhile)
const WLAT=Number(localStorage.getItem('__wlat')||0);
const frozen=q=>({...q,docs:q.docs.map(x=>{const v=x.data();return {...x,data:()=>structuredClone(v)};})});
const notify=()=>{if(!WLAT) return setTimeout(()=>subs.forEach(s=>s.cb(isDocPath(s.path)?snap(s.path):query(under(s.path)))));
  subs.forEach(s=>{const sn=isDocPath(s.path)?snap(s.path):frozen(query(under(s.path)));setTimeout(()=>s.cb(sn),WLAT);});};
// A second Firestore (app.js reads books of pages around the persistent cache, downloads.mjs) is made with memoryLocalCache:
// its reads are counted in window.__memReads and never enter the cache; it needs the user copied across (updateCurrentUser),
// and, offline (navigator.onLine false), a read fails as the SDK's does.
export const memoryLocalCache=()=>({mem:1});
export const initializeFirestore=(a,o)=>({mem:!!(o&&o.localCache&&o.localCache.mem),app:a}),getFirestore=()=>({}),persistentLocalCache=o=>{window.__cacheOpts=o;return {};},persistentMultipleTabManager=()=>({});
// What the app's "Remove downloaded books" needs (pages.mjs): the options it started the cache with (window.__cacheOpts),
// writes that never confirm while localStorage.__pending is set, a cache another tab holds (failed-precondition) while
// localStorage.__othertab is set, and localStorage.__fslog listing the calls in order.
export const CACHE_SIZE_UNLIMITED=-1;
const note=n=>localStorage.setItem('__fslog',(localStorage.getItem('__fslog')||'')+(localStorage.getItem('__fslog')?',':'')+n);
export const waitForPendingWrites=async()=>{note('wait');if(localStorage.getItem('__pending')) await new Promise(()=>{});};
export const terminate=async()=>{note('terminate');};
export async function clearIndexedDbPersistence(){
  if(localStorage.getItem('__othertab')) throw Object.assign(new Error('Failed to clear persistence: another tab has it open'),{code:'failed-precondition'});
  note('clear');cache.clear();save();
}
export const doc=(db,...p)=>({path:p.join('/'),mem:!!(db&&db.mem)}),collection=(db,...p)=>({path:p.join('/'),mem:!!(db&&db.mem)});
${SEMANTICS}
// the second Firestore writes to the server only (never the cache); offline, or with localStorage.__memwritefail set, it fails;
// localStorage.__memhang: its writes never answer (the server is slow and the app is closed meanwhile); window.__memWrites counts its writes (shelfdownloads.mjs)
const memOk=()=>{if(!navigator.onLine||localStorage.getItem('__memwritefail')||!localStorage.getItem('__pagesauth')) throw Object.assign(new Error('boom'),{code:'unavailable'});window.__memWrites=(window.__memWrites||0)+1;};
export async function setDoc(r,v,o){if(r.mem){if(localStorage.getItem('__memhang')) return new Promise(()=>{});memOk();docs.set(r.path,applySet(docs.get(r.path),v,o));save();notify();return;}docs.set(r.path,applySet(docs.get(r.path),v,o));cache.add(r.path);save();notify();}
export async function deleteDoc(r){docs.delete(r.path);if(!r.mem) cache.delete(r.path);save();notify();}
export async function getDoc(r){window.__reads++;await wait(LAT);if(localStorage.getItem('__docfail')==='1'&&r.path.split('/').length===4&&r.path.split('/')[2]==='books'){localStorage.setItem('__docfail','0');throw Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'});}   // __docfail=1: the next read of a book's header fails once
  if(docs.has(r.path)){cache.add(r.path);save();}return snap(r.path);}
export async function getDocFromCache(r){await wait(CLAT);if(!cache.has(r.path)) throw Object.assign(new Error('Failed to get document from cache.'),{code:'unavailable'});return snap(r.path);}
export async function getDocs(c){
  if(c.mem){if(!navigator.onLine) throw Object.assign(new Error('Failed to get documents from server. Client is offline.'),{code:'unavailable'});
    if(!localStorage.getItem('__pagesauth')||localStorage.getItem('__memfail')) throw Object.assign(new Error('boom'),{code:'permission-denied'});
    await wait(LAT);if(localStorage.getItem('__memempty')) return query([]);   // what the SDK answers when it decides it is offline: its cache, which is empty (no error)
    const k=under(c.path);window.__memReads=(window.__memReads||0)+Math.max(1,k.length);return query(k);}   // server only: nothing enters the cache
  await wait(LAT);if(localStorage.getItem('__chunkfail')&&c.path.endsWith('/chunks')) throw Object.assign(new Error('Failed to get documents from server.'),{code:'unavailable'});
  const k=under(c.path);window.__reads+=Math.max(1,k.length);k.forEach(p=>cache.add(p));save();return query(k);}
export async function getDocsFromCache(c){await wait(CLAT);return query(under(c.path).filter(p=>cache.has(p)));}
const isDocPath=p=>p.split('/').length%2===0;
const notify2=s=>isDocPath(s.path)?snap(s.path):query(under(s.path));
export function onSnapshot(c,cb){const s={path:c.path,cb};subs.push(s);setTimeout(()=>cb(notify2(s)));return()=>{const i=subs.indexOf(s);if(i>=0)subs.splice(i,1);};}`
};

export const SDK=/^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js$/;
// A new page signed in to the fake. how: 'new' (nothing stored), 'device' (same server, empty cache: a new device),
// 'session' (same server and cache: the next session on this device). o: {synth: books in the made-up library,
// lat, clat: ms a server read and a cache read take, cpu: CPU throttle rate, dropIx: a session without the search's device copy}. The library search's own index (an
// IndexedDB database) goes with a new device, as the Firestore cache does.
export async function cloud(t,how,o={}){
  await t.page.close();
  const p=t.page=await t.newPage();
  await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
  p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
  await p.goto(t.base+'manifest.webmanifest');
  await p.evaluate(async(how,o)=>{
    if(how==='new') localStorage.clear();if(how==='device') localStorage.removeItem('__fc');
    if(how!=='session'||o.dropIx) await new Promise(r=>{const q=indexedDB.deleteDatabase('own-shelf-libix');q.onsuccess=q.onerror=q.onblocked=()=>r();});
    if(how!=='session') await new Promise(r=>{const q=indexedDB.deleteDatabase('own-shelf-downloads');q.onsuccess=q.onerror=q.onblocked=()=>r();});   // a new device holds none of the app's own copies either
    for(const [k,v] of [['__synth',o.synth],['__lat',o.lat],['__clat',o.clat]]) v?localStorage.setItem(k,v):localStorage.removeItem(k);
  },how,o);
  if(o.cpu) await p.emulateCPUThrottling(o.cpu);
  await p.goto(t.base,{waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)',{timeout:30000});   // not networkidle0: the CDN fonts and scripts can keep it from going quiet
  return p;
}
