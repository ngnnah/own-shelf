// A library search saves nothing on the device (v67, signed in; Firebase faked). The search reads every text book for its index
// but only looks: a book not on the device is read through the second Firestore (memory cache) and not kept in the app's own
// downloads store; a book of pages (words 0) is never read, its title still matches; a book already on the device is used
// and stays; opening a book still saves it. Local mode is unchanged (libsearch.mjs).
// Usage: node tests/browser/libsearch-nosave.mjs [repo dir]
import {writeFileSync} from 'node:fs';
import {start,sleep,addMarkdown} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';

const t=await start('libsearch-nosave',8251);
const {ok,vis,text,until}=t;
const shots=process.env.SHOTS_DIR;
const T0=1700000000000;
const PX='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const page0=(n,w)=>`Made-up words for chapter ${n}. `.repeat(w);

const SHELVES=[{id:'sh1',name:'The Lantern Road'},{id:'sh2',name:'Big Manga'},{id:'sh3',name:'Tiny Manga'},{id:'sh4',name:'Loose Articles'}];
const text1=(id,title,shelf,k,extra={})=>({doc:{id,title,author:'Anon',written:'',source:'',added:T0+k,words:600,sections:[{i:0,heading:null,subs:[],words:600,title:'One',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:1,...extra},
  chunk:{i:0,blocks:[{id:'b0',sec:0,t:'p',text:page0(k,6)+' Lanterns glow along the road.',marks:[],fns:[]}]},shelf,words:600});
const pagesBk=(id,title,shelf,k,nChunks=1)=>({doc:{id,title,author:'',written:'',source:'',added:T0+k,words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',nChunks},
  chunk:{i:0,blocks:[{id:'b0',sec:0,t:'img',src:PX},{id:'b1',sec:0,t:'img',src:PX}]},shelf,words:0});
const books=[
  ...Array.from({length:6},(_,i)=>text1('L'+(i+1),`The Lantern Road · ${i+1}. Chapter ${i+1}`,'sh1',i)),
  ...Array.from({length:30},(_,i)=>pagesBk('M'+(i+1),`Big Manga · ${i+1}. Part`,'sh2',100+i,10)),
  ...Array.from({length:3},(_,i)=>pagesBk('T'+(i+1),`Tiny Manga · ${i+1}. Part`,'sh3',200+i)),
  ...['Salt','Tide','Moss'].map((n,i)=>text1('A'+(i+1),`${n} notes`,'sh4',300+i)),
  text1('X1','A Loose Book','',400)
];
const server=()=>{
  const d={'users/u1/settings/app':{shelves:SHELVES}};
  for(const b of books){
    d['users/u1/books/'+b.doc.id]=b.doc;d[`users/u1/books/${b.doc.id}/chunks/0`]=b.chunk;
    d['users/u1/meta/'+b.doc.id]={id:b.doc.id,title:b.doc.title,author:b.doc.author,written:'',writtenSort:'',source:'',added:b.doc.added,shelf:b.shelf,words:b.words,secs:1,opened:0,progress:0,finished:false,hl:0,bm:0};
  }
  d['users/u1/marks/T1']={base:true,hlm:{h1:{id:'h1',at:T0,color:'sky',img:true,segs:[{pid:'b0',s:0,e:0}],note:'Remember the vigil by the lake'}}};   // a note on a manga page
  d['users/u1/meta/T1'].hl=1;
  return d;
};
async function boot(o={}){
  const p=await cloudIn(t,'new');
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.deleteDatabase('own-shelf-downloads');q.onsuccess=q.onerror=q.onblocked=()=>r();}));   // a new device: the app's own store goes too
  await p.evaluate((s,o)=>{localStorage.setItem('__fs',JSON.stringify(s));localStorage.removeItem('__fc');
    localStorage.setItem('upwind:dlAutoDelay',String(o.auto||3600e3));if(o.lat) localStorage.setItem('__lat',String(o.lat));
    if(o.cache) localStorage.setItem('__fc',JSON.stringify(o.cache));},server(),o);
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});
  await p.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');await p.waitForSelector('[data-open]');
  return p;
}
const dlInfo=p=>p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
  r.onsuccess=()=>{const g=r.result.transaction('info').objectStore('info').getAll();g.onsuccess=()=>{r.result.close();res(g.result.map(x=>({id:x.id,bytes:x.bytes})));};};r.onerror=()=>res([]);}));
const dlIds=async p=>((await dlInfo(p))||[]).map(x=>x.id).sort().join();
const waitIds=async(p,want,ms=8000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)) if((await dlIds(p))===want) return true;return false;};
const cached=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('__fc')||'[]'));
const memReads=p=>p.evaluate(()=>window.__memReads||0);
const gotoShelf=async(p,id)=>{await p.goto(t.base+'?shelf='+id,{waitUntil:'domcontentloaded'});await p.waitForSelector('.sh-title');};
const openSheet=async(p,id)=>{await gotoShelf(p,id);await p.click('.sh-title');await p.waitForSelector('#shelfM:not(.hidden)');await until(()=>document.querySelector('#shDevLine').textContent!=='');await sleep(150);};
const line=p=>p.$eval('#shDevLine',e=>e.textContent);
const prog=p=>p.$eval('#shDevProg',e=>e.classList.contains('hidden')?'':e.textContent);
const waitLine=async(p,re,ms=8000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)) if(re.test(await line(p))) return true;return false;};
const waitProg=async(p,re,ms=8000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(60)) if(re.test(await prog(p))) return true;return false;};
const btn=(p,sel)=>p.$eval(sel,b=>({t:b.textContent,d:b.disabled}));
const closeSheet=async p=>{await p.click('#shelfM [data-cancel]');await p.waitForSelector('#shelfM',{hidden:true});};
const toastText=p=>p.$eval('#toast',e=>e.classList.contains('on')?e.textContent:'');
const restored=async p=>{try{await p.waitForFunction(()=>/\d+ books? added|Restored|already here/i.test(document.querySelector('#rsTxt').textContent+document.querySelector('#toast').textContent),{timeout:20000});}
  catch(e){console.log('restore did not finish:',await p.evaluate(()=>[document.querySelector('#rsTxt').textContent,document.querySelector('#toast').textContent]));throw e;}};
const trigger=p=>p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));


const setQ=(p,q)=>p.$eval('#q',(e,q)=>{e.value=q;e.dispatchEvent(new Event('input'));},q);
const search=async(p,q)=>{await setQ(p,q);await p.waitForFunction(q=>{const b=document.querySelector('#shelfBody'),s=b.querySelector('.lib-sum');return b.textContent.includes('“'+q+'”')&&!(s&&s.textContent.startsWith('Searching'));},{timeout:20000},q);};
const titles=p=>p.$$eval('#shelfBody .lib-r .lib-t',e=>e.map(x=>x.textContent).sort().join('|'));
const rd=p=>p.evaluate(()=>[window.__reads||0,window.__memReads||0]);

await t.run(async()=>{
  const textIds='A1,A2,A3,L1,L2,L3,L4,L5,L6,X1';
  // ---- a new device: a search finds a word in text books and saves nothing
  let p=await boot();
  ok('a new device holds nothing',(await dlIds(p))==='');
  await p.evaluate(()=>{window.__reads=0;window.__memReads=0;});
  await search(p,'lanterns');
  const nl=(await titles(p)).split('|').length;
  ok(`the search finds the word in the ten text books (${nl})`,nl===10&&!/Manga/.test(await titles(p)));
  await sleep(600);
  ok('afterwards the downloads store holds nothing (no text book, no chapter of pages)',(await dlIds(p))==='');
  const [r1,m1]=await rd(p);
  console.log(`     reads: ${r1} through the normal SDK, ${m1} through the second Firestore`);
  ok('no chapter of pages was read: the second Firestore read only the ten text books',m1===10);
  ok('the normal SDK read ten headers and the shelf entries, no manga headers (<= 11 + chunks 0)',r1<=11);
  ok('Firebase\'s persistent cache holds no book chunks',!(await cached(p)).some(x=>/books\/[A-Z]\d+\/chunks/.test(x)));
  await search(p,'vigil');
  ok('a note on a highlighted manga page is found, labelled "Your note"',(await titles(p))==='Tiny Manga · 1. Part'&&await p.$eval('#shelfBody .lib-hit small',e=>e.textContent)==='Your note');
  ok('and still nothing is saved on the device',(await dlIds(p))==='');
  // a manga chapter's title still matches
  await search(p,'tiny');
  ok('a manga chapter\'s title still matches',(await titles(p))==='Tiny Manga · 1. Part|Tiny Manga · 2. Part|Tiny Manga · 3. Part');
  ok('still nothing on the device after title searches',(await dlIds(p))==='');
  // a repeat search reads nothing more
  const before=await rd(p);await search(p,'lanterns');await search(p,'road');
  const after=await rd(p);
  ok('a repeat search reads nothing',before.join()===after.join());

  // the index kept on the device holds each text once (no folded copy beside the parts)
  const ix=await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-libix');r.onsuccess=()=>{const g=r.result.transaction('ix').objectStore('ix').getAll();g.onsuccess=()=>{res(g.result.map(x=>({f:x.f,at:x.at,n:JSON.stringify(x).length,t:x.parts.reduce((a,q)=>a+q.text.length,0)})));};};}));
  console.log(`     index records: ${ix.length}, ${ix.reduce((a,x)=>a+x.n,0)} chars, text in parts ${ix.reduce((a,x)=>a+x.t,0)}`);
  ok('the device copy keeps no folded text or offsets',ix.length>0&&ix.every(x=>x.f===undefined&&x.at===undefined));

  // an index record from before (v1: with its folded text) is used as it is and rewritten without it, no book re-read
  await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-libix');r.onsuccess=()=>{const tx=r.result.transaction('ix','readwrite');tx.objectStore('ix').put({v:1,id:'L1',sig:'600|1|0',f:'a lantern zebra\n',at:[0],parts:[{pid:'b0',text:'A lantern Zebra',sec:''}]},'cu1|L1');tx.oncomplete=()=>res();};}));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');await p.waitForSelector('[data-open]');
  await search(p,'zebra');
  ok('a v1 record is found as it is',(await titles(p))==='The Lantern Road · 1. Chapter 1');
  await sleep(300);
  const v1=await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-libix');r.onsuccess=()=>{const g=r.result.transaction('ix').objectStore('ix').get('cu1|L1');g.onsuccess=()=>res(g.result);};}));
  ok('and rewritten without the folded copy',v1&&v1.f===undefined&&v1.at===undefined&&v1.parts[0].text==='A lantern Zebra');

  // ---- a book already on the device is found and stays
  p=await boot();
  await p.click('[data-open="L2"]');await t.reader();
  ok('opening a book saves it on the device',await waitIds(p,'L2'));
  await p.click('#bHome');await p.waitForSelector('#shelf:not(.hidden)');await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');await p.waitForSelector('[data-open]');
  await p.evaluate(()=>{window.__reads=0;window.__memReads=0;});
  await search(p,'lanterns');
  ok('with one book on the device the search finds all ten',(await titles(p)).split('|').length===10);
  await sleep(600);
  ok('the book on the device is still there and nothing was added',(await dlIds(p))==='L2');
  const [,m2]=await rd(p);
  ok('the book on the device is read from the device, the other nine through the second Firestore',m2===9);
});
