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
// Auth made with initializeAuth and no resolver answers at once; the default getAuth also waits for the sign-in helper page (localStorage.__helperlat ms), as the SDK's does (a model, not a measurement)
export const initializeAuth=(a,o)=>{const x=getAuth(a);if(o&&o.persistence&&o.persistence!==inMemoryPersistence) x.lite=true;return x;},inMemoryPersistence={type:'NONE'},indexedDBLocalPersistence={type:'LOCAL'},browserLocalPersistence={type:'LOCAL'},browserPopupRedirectResolver={};export class GoogleAuthProvider{setCustomParameters(){}}
export const getRedirectResult=()=>Promise.resolve(null);
export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(localStorage.getItem('__signedout')?null:user),a&&a.lite?0:Number(localStorage.getItem('__helperlat')||0));return()=>{};};   // __signedout: a visit that is not signed in (the sign-in screen, local mode)
export const signInWithPopup=()=>new Promise(()=>{});export const signInWithRedirect=signInWithPopup;export const signOut=()=>Promise.resolve();`,
  firestore:`const LAT=Number(localStorage.getItem('__lat')||0),CLAT=Number(localStorage.getItem('__clat')||0),wait=ms=>ms?new Promise(r=>setTimeout(r,ms)):0;
const load=k=>JSON.parse(localStorage.getItem(k)||'null');
const docs=new Map(Object.entries(load('__fs')||{})),cache=new Set(load('__fc')||[]),subs=[];window.__reads=0;
const SYN=Number(localStorage.getItem('__synth')||0),NOSAVE=SYN||Number(localStorage.getItem('__synth2')||0)||!!window.__seed;   // NOSAVE: the server's documents are built here, not stored
// window.__log: every read the server would bill, in order: {op: get|list|listen, path, n: documents billed, bytes, t: ms since the page began}
// (a getDoc is one, a getDocs one per document or one for an empty result; a listener bills what its cache does not already hold, all of it once localStorage.__stale
// is set: a listener that was closed for over 30 minutes re-reads its whole query). localStorage.__real: a listener answers from the offline cache at once
// (fromCache true, when the cache has held that query before) and from the server LAT ms later, as the SDK does.
window.__log=[];const REAL=!!localStorage.getItem('__real'),STALE=!!localStorage.getItem('__stale');
const L=(op,path,keys,fromDocs)=>{const bytes=keys.reduce((a,k)=>a+JSON.stringify(docs.get(k)).length,0);window.__log.push({op,path,n:Math.max(1,keys.length),bytes,t:Math.round(performance.now())});};
// window.__seed(docs), set before the page loads, puts documents too big for localStorage on the server. localStorage.__bw: the connection's bytes a second, shared by
// every answer (one after another, as on one stream); window.__bytes counts what the server sent, window.__sent lists the chunks of books it sent
if(window.__seed) window.__seed(docs);window.__fs=docs; // (a test changes it as another device would)
const BW=Number(localStorage.getItem('__bw')||0),sizes=new Map();let lineFree=0;window.__bytes=0;window.__sent=[];
const sizeOf=p=>{const v=docs.get(p);if(!v) return 60;if(!sizes.has(v)) sizes.set(v,(v.blocks||[]).reduce((a,b)=>a+(b.src||b.text||'').length+60,120)+(v.blocks?0:JSON.stringify(v).length));return sizes.get(v);};
const line=async paths=>{await wait(LAT);const n=paths.reduce((a,p)=>a+sizeOf(p),0);window.__bytes+=n;paths.forEach(p=>{const m=p.split('/');if(m[4]==='chunks') window.__sent.push(m[3]+'/'+m[5]);});
  if(BW){const now=performance.now();lineFree=Math.max(lineFree,now)+n/BW*1000;await wait(lineFree-now);}};
const save=()=>{if(!NOSAVE) localStorage.setItem('__fs',JSON.stringify(Object.fromEntries(docs)));localStorage.setItem('__fc',JSON.stringify([...cache]));};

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
// __synth2: Nhat's library, made up (about 600 books of manga chapters and novels on 15 shelves, 100 shows with a 40 KB poster each and a moments index,
// 3000 moment pictures with a small copy each, a few hundred highlights): the shape of the records is the real one, the content is not.
{
  const N=Number(localStorage.getItem('__synth2')||0),T0=performance.now();
  if(N){
    const T=1700000000000,shelves=[];for(let k=0;k<15;k++) shelves.push({id:'sh'+k,name:'Shelf '+k});
    docs.set('users/u1/settings/app',{shelves,bookplates:[]});
    for(let i=0;i<N;i++){
      const id='b'+i,sh='sh'+(i%15),hl=i%3===0?1:0;
      docs.set('users/u1/books/'+id,{id,title:'Series '+(i%15)+' · '+(Math.floor(i/15)+1)+'. Chapter',author:'Anon',added:T+i*1000,words:600,sections:[{i:0,heading:null,subs:[],words:600,title:'One',auto:true}],secLevel:1,notes:[],nChunks:1});
      docs.set('users/u1/books/'+id+'/chunks/0',{i:0,blocks:[{id:'p0',sec:0,t:'p',text:'Made-up chapter '+i+'. '+'Words of the chapter. '.repeat(40),marks:[],fns:[]}]});
      docs.set('users/u1/meta/'+id,{id,title:'Series '+(i%15)+' · '+(Math.floor(i/15)+1)+'. Chapter',author:'Anon',written:'',writtenSort:'',source:'',added:T+i*1000,shelf:sh,words:600,secs:1,opened:i<40?T+i:0,progress:i<40?0.5:0,finished:i%7===0,hl});
      if(hl) docs.set('users/u1/marks/'+id,{hlm:{h1:{id:'h1',color:'sun',note:'a made-up note',segs:[{pid:'p0',s:0,e:3}],at:T}},pos:0,maxP:0,base:true});
    }
    const poster='data:image/jpeg;base64,'+'A'.repeat(54000);
    for(let a=0;a<100;a++){
      const ms=[];for(let m=0;m<30;m++){const id='m'+a+'_'+m;ms.push({id,cap:'',ep:1+m%12,at:T+m});
        docs.set('users/u1/moments/'+id,{id,animeId:'a'+a,src:'data:image/jpeg;base64,'+'B'.repeat(1500)});
        docs.set('users/u1/momentthumbs/'+id,{id,animeId:'a'+a,src:'data:image/jpeg;base64,'+'C'.repeat(700)});}
      docs.set('users/u1/anime/a'+a,{id:'a'+a,title:'Show '+a,type:'TV',eps:12,year:2020,poster,tags:[],moments:ms,added:T+a,up:T+a});
    }
    window.__synthMs=Math.round(performance.now()-T0);
  }
}
const snap=p=>({id:p.split('/').pop(),ref:{path:p},metadata:{fromCache:false},exists:()=>docs.has(p),data:()=>docs.has(p)?structuredClone(docs.get(p)):undefined});
const under=(p,ids)=>ids?ids.map(i=>p+'/'+i).filter(k=>docs.has(k)):[...docs.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/'));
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
// What the app's "Clear this device’s copy" needs (pages.mjs): the options it started the cache with (window.__cacheOpts),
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
// the one query the app makes: documents by id, 30 at most (store.js, states)
export const documentId=()=>'__name__',where=(f,op,ids)=>{if(f!=='__name__'||op!=='in'||!ids.length||ids.length>30) throw new Error('fake where: '+op+' of '+ids.length);return {ids};},query_=(c,w)=>({...c,ids:w.ids});export {query_ as query};
${SEMANTICS}
// the second Firestore writes to the server only (never the cache); offline, or with localStorage.__memwritefail set, it fails;
// localStorage.__memhang: its writes never answer (the server is slow and the app is closed meanwhile); window.__memWrites counts its writes (shelfdownloads.mjs)
const memOk=()=>{if(!navigator.onLine||localStorage.getItem('__memwritefail')||!localStorage.getItem('__pagesauth')) throw Object.assign(new Error('boom'),{code:'unavailable'});window.__memWrites=(window.__memWrites||0)+1;};
export async function setDoc(r,v,o){if(r.mem){if(localStorage.getItem('__memhang')) return new Promise(()=>{});memOk();docs.set(r.path,applySet(docs.get(r.path),v,o));save();notify();return;}docs.set(r.path,applySet(docs.get(r.path),v,o));cache.add(r.path);save();notify();}
export async function deleteDoc(r){docs.delete(r.path);if(!r.mem) cache.delete(r.path);save();notify();}
// A transaction reads the server and writes at the end, all of it or, offline or with localStorage.__txfail set, nothing; window.__txs counts the ones that went through. As in the SDK, what it writes isn't in the offline cache
export async function runTransaction(db,fn){
  const sets=[];if(!navigator.onLine||localStorage.getItem('__txfail')) throw Object.assign(new Error('boom'),{code:localStorage.getItem('__txfail')||'unavailable'});
  const out=await fn({get:async r=>{await wait(LAT);return snap(r.path);},set:(r,v,o)=>sets.push([r,v,o]),delete:r=>sets.push([r])});
  for(const [r,v,o] of sets) v===undefined?docs.delete(r.path):docs.set(r.path,applySet(docs.get(r.path),v,o));
  window.__txs=(window.__txs||0)+1;save();notify();return out;
}
// __memdead: its reads never answer at all. __memstall=1: the next one doesn't, nor any after it until the network is turned off and on (disableNetwork), never answer
let stalled=false;export const disableNetwork=async()=>{note('offnet');stalled=false;},enableNetwork=async()=>{note('onnet');};
const never=()=>new Promise(()=>{});let memOut=0;const memWait=[];
export async function getDoc(r){
  if(r.mem){if(!navigator.onLine) throw Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'});
    if(!localStorage.getItem('__pagesauth')||localStorage.getItem('__memfail')) throw Object.assign(new Error('boom'),{code:'permission-denied'});
    if(localStorage.getItem('__memdead')) return never();
    const st=Number(localStorage.getItem('__memstall')||0);if(st){localStorage.setItem('__memstall',st-1);stalled=true;}if(stalled) return never();
    // __together: reads made together are answered together, when the last is in, as the SDK does (measured 2027-01-02)
    memOut++;await line([r.path]);memOut--;if(localStorage.getItem('__together')){if(memOut) await new Promise(r=>memWait.push(r));else memWait.splice(0).forEach(r=>r());}
    if(localStorage.getItem('__memempty')) throw Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'});
    window.__memReads=(window.__memReads||0)+1;return snap(r.path);}   // server only: nothing enters the cache
  window.__reads++;await line([r.path]);if(localStorage.getItem('__docfail')==='1'&&r.path.split('/').length===4&&r.path.split('/')[2]==='books'){localStorage.setItem('__docfail','0');throw Object.assign(new Error('Failed to get document because the client is offline.'),{code:'unavailable'});}   // __docfail=1: the next read of a book's header fails once
  if(docs.has(r.path)){cache.add(r.path);save();}L('get',r.path,docs.has(r.path)?[r.path]:[]);return snap(r.path);}
// counts and sums the server makes (store.js counts): no record is read; __aggs counts them
export const count=()=>({}),sum=f=>({sum:f});
export async function getAggregateFromServer(c,spec){if(!navigator.onLine||localStorage.getItem('__aggfail')) throw Object.assign(new Error('offline'),{code:'unavailable'});
  window.__aggs=(window.__aggs||0)+1;await wait(LAT);const l=under(c.path).map(p=>docs.get(p)),out={};for(const [k,a] of Object.entries(spec)) out[k]=a.sum?l.reduce((t,d)=>t+(Number(d[a.sum])||0),0):l.length;return {data:()=>out};}
export async function getDocFromCache(r){await wait(CLAT);if(!cache.has(r.path)) throw Object.assign(new Error('Failed to get document from cache.'),{code:'unavailable'});return snap(r.path);}
export async function getDocs(c){
  if(c.mem){if(!navigator.onLine) throw Object.assign(new Error('Failed to get documents from server. Client is offline.'),{code:'unavailable'});
    if(!localStorage.getItem('__pagesauth')||localStorage.getItem('__memfail')) throw Object.assign(new Error('boom'),{code:'permission-denied'});
    if(localStorage.getItem('__memdead')||localStorage.getItem('__memstall')==='1') return never();
    await line(under(c.path));if(localStorage.getItem('__memempty')) return query([]);   // what the SDK answers when it decides it is offline: its cache, which is empty (no error)
    const k=under(c.path);window.__memReads=(window.__memReads||0)+Math.max(1,k.length);return query(k);}   // server only: nothing enters the cache
  if(localStorage.getItem('__chunkhang')&&c.path.endsWith('/chunks')) return never();   // the first Firestore's answer never comes either
  await line(under(c.path,c.ids));if(localStorage.getItem('__chunkfail')&&c.path.endsWith('/chunks')) throw Object.assign(new Error('Failed to get documents from server.'),{code:'unavailable'});
  const k=under(c.path,c.ids);window.__reads+=Math.max(1,k.length);L('list',c.path,k);k.forEach(p=>cache.add(p));save();return query(k);}
export async function getDocsFromCache(c){await wait(CLAT);return query(under(c.path,c.ids).filter(p=>cache.has(p)));}
const isDocPath=p=>p.split('/').length%2===0;
const notify2=s=>isDocPath(s.path)?snap(s.path):query(under(s.path));
export function onSnapshot(c,cb){
  const s={path:c.path,cb};subs.push(s);
  if(!REAL){setTimeout(()=>cb(notify2(s)));return()=>{const i=subs.indexOf(s);if(i>=0)subs.splice(i,1);};}
  const mark='q:'+c.path,all=isDocPath(c.path)?(docs.has(c.path)?[c.path]:[]):under(c.path),held=all.filter(p=>cache.has(p));let off=false;
  if(cache.has(mark)) setTimeout(()=>{if(!off){const d=held.map(snap);cb(isDocPath(c.path)?{...snap(c.path),metadata:{fromCache:true},exists:()=>held.length>0}:{empty:!d.length,docs:d,metadata:{fromCache:true}});}},CLAT);
  setTimeout(()=>{if(off) return;L('listen',c.path,STALE?all:all.filter(p=>!cache.has(p)));all.forEach(p=>cache.add(p));cache.add(mark);save();cb(notify2(s));},LAT);
  return()=>{off=true;const i=subs.indexOf(s);if(i>=0)subs.splice(i,1);};
}`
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
