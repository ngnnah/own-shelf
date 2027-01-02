// A book that gets no answer (Firebase faked, fakefirebase.mjs). Nhat, 2027-01-02: "yotsuba now load screen Reading forever".
// On an iPhone a Firestore connection can stay dead, with no error, after the app was in the background. What this holds: a
// dead connection is made anew and the chapter opens by itself; "Loading…" offers Cancel, which leaves the reader where they
// were (the shelf, the same page of the chapter before), at launch too, and the next launch then starts on the shelf; Back
// gives the book up; a book that can't be drawn says so instead of leaving "Loading…" up.
// Usage: node tests/browser/loadstuck.mjs [repo dir]   (TEST_PORT_OFFSET shifts the port; SHOTS_DIR: loading-cancel-390.png)
import {join} from 'node:path';
import {start} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';

const t=await start('loadstuck',8266);
const {ok,vis,text}=t;
const T0=1700000000000,N=6,PX='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const server=()=>{
  const d={'users/u1/settings/app':{shelves:[{id:'s1',name:'Manga'}]}};
  ['One','Two','Broken'].forEach((n,k)=>{
    const id='ch'+(k+1),title=`Test Manga · ${k+1}. ${n}`,base={id,title,author:'',written:'',source:'',added:T0+k,words:0};
    d['users/u1/books/'+id]={...base,...(n==='Broken'?{}:{sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}]}),secLevel:1,notes:[],thanks:'',nChunks:2};
    for(const c of [0,1]) d[`users/u1/books/${id}/chunks/${c}`]={i:c,blocks:[0,1,2].map(i=>({id:'b'+(c*3+i),sec:0,t:'img',src:PX}))};
    d['users/u1/meta/'+id]={...base,writtenSort:'',shelf:'s1',secs:1,opened:0,progress:0,finished:false,hl:0,bm:0};
    d['users/u1/marks/'+id]={base:true,pos:0,pg:0,maxP:0,done:[]};
  });
  return d;
};
const shelfUp=p=>p.waitForSelector('#shelf:not(.hidden)',{timeout:10000});
async function boot(){
  const p=await cloudIn(t,'new');
  await p.evaluate(s=>{localStorage.setItem('__fs',JSON.stringify(s));localStorage.setItem('upwind:pgStall','700');},server());
  await p.reload({waitUntil:'domcontentloaded'});await shelfUp(p);await p.waitForSelector('[data-open="ch1"]');
  await p.waitForFunction(()=>window.__pagesSignIns===1,{timeout:8000});
  return p;
}
const dead=(p,on)=>p.evaluate(on=>{for(const k of ['__memdead','__chunkhang']) on?localStorage.setItem(k,'1'):localStorage.removeItem(k);},on);
const tap=(p,id)=>p.evaluate(id=>document.querySelector(`[data-open="${id}"]`).click(),id);
const open=(p,name)=>p.waitForFunction(n=>document.querySelector('#busy').classList.contains('hidden')&&!document.querySelector('#reader').classList.contains('hidden')&&document.querySelector('.hero h1')?.textContent.includes(n)&&document.querySelectorAll('#pager .pgs[data-i]').length>0,{timeout:10000},name).then(()=>true,()=>false);
const cancel=async p=>{const b=await p.waitForSelector('#busyOut:not(.hidden)',{timeout:8000}).catch(()=>null);if(b) await p.click('#busyOut');return !!b;};
const gone=p=>p.waitForFunction(()=>document.querySelector('#busy').classList.contains('hidden'),{timeout:10000}).then(()=>true,()=>false);

// each part has a page of its own; they run one after another (one browser context holds one account)
await t.run(async()=>{
  let p=await boot();
  await p.evaluate(()=>localStorage.setItem('__memstall','1'));
  await tap(p,'ch1');
  ok('the loading screen says Loading…',(await text('#busy',p)).startsWith('Loading…'));
  const healed=await open(p,'One');
  ok('a connection that went dead is made anew, and the chapter opens by itself',healed);
  if(!healed) return; // an app from before the change: stuck here

  // the next chapter, from the pager
  const pg=()=>p.evaluate(()=>document.querySelector('#barTitle small').textContent);
  const slide=sel=>p.evaluate(s=>document.querySelector('#pager '+s).scrollIntoView({inline:'start',block:'nearest'}),sel);
  await p.evaluate(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true},configurable:true})); // nothing read ahead
  const toLast=async()=>{await slide(`.pgs[data-i="${N-1}"]`);return p.waitForFunction(n=>document.querySelector('#barTitle small').textContent===`${n} / ${n}`,{timeout:5000},N).then(()=>true,()=>false);};
  await toLast();await p.waitForFunction(()=>performance.now()>0&&!document.querySelector('#pager').matches('.zoomed'));
  await dead(p,true);
  await p.waitForFunction(()=>{const g=document.querySelector('#pager [data-side="next"]');if(document.querySelector('#busy').classList.contains('hidden')) g.scrollIntoView({inline:'start',block:'nearest'});return !document.querySelector('#busy').classList.contains('hidden');},{timeout:8000,polling:300});
  ok('the next chapter gets no answer: Cancel is offered',await cancel(p));
  ok('…and goes back to the page that was open',await gone(p)&&(await pg())===`${N} / ${N}`&&await p.evaluate(n=>{const g=document.querySelector('#pager'),r=g.querySelector(`.pgs[data-i="${n-1}"]`).getBoundingClientRect();return Math.abs(r.left-g.getBoundingClientRect().left)<2;},N));
  await dead(p,false);
  await p.waitForFunction(()=>{const g=document.querySelector('#pager [data-side="next"]');if(g&&document.querySelector('#busy').classList.contains('hidden')) g.scrollIntoView({inline:'start',block:'nearest'});return document.querySelector('.hero h1').textContent.includes('Two');},{timeout:20000,polling:300}).catch(()=>{});
  ok('…and the next chapter opens once there is an answer',await open(p,'Two'));

  // from the shelf
  p=await boot();await dead(p,true);await tap(p,'ch1');
  await p.waitForSelector('#busyOut:not(.hidden)',{timeout:8000}).catch(()=>{});
  if(process.env.SHOTS_DIR) await p.screenshot({path:join(process.env.SHOTS_DIR,'loading-cancel-390.png')});
  ok('from the shelf: Cancel leaves the shelf as it was',await cancel(p)&&await gone(p)&&await vis('#shelf',p)&&!(await vis('#reader',p)));
  await dead(p,false);await tap(p,'ch1');
  ok('…and the same chapter opens on the next tap',await open(p,'One'));

  // at launch: the last book opens by itself (this device's copies are gone, so it has to be fetched)
  await dead(p,true);
  const relaunch=async()=>{await p.goto(t.base+'manifest.webmanifest');await p.evaluate(()=>new Promise(r=>{const q=indexedDB.deleteDatabase('own-shelf-downloads');q.onsuccess=q.onerror=q.onblocked=()=>r();}));await p.goto(t.base,{waitUntil:'domcontentloaded'});};
  await relaunch();
  ok('at launch the last book loads, with Cancel',await cancel(p));
  ok('…which shows the shelf',await shelfUp(p).then(()=>true,()=>false)&&await gone(p));
  await relaunch();
  ok('…and the next launch starts on the shelf',await p.waitForSelector('[data-open="ch1"]',{timeout:10000}).then(()=>true,()=>false)&&!(await vis('#busy',p)));

  // a direct link, then Back while it loads
  await dead(p,false);await tap(p,'ch1');await open(p,'One');
  await p.evaluate(()=>document.querySelector('#bHome').click());await shelfUp(p);
  await dead(p,true);
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('own-shelf-downloads',1);q.onsuccess=()=>{const x=q.result.transaction(['info','books'],'readwrite');x.objectStore('info').clear();x.objectStore('books').clear();x.oncomplete=()=>{q.result.close();r();};};}));
  await p.goForward({waitUntil:'domcontentloaded'}).catch(()=>{});
  await p.waitForSelector('#busy:not(.hidden)',{timeout:8000});
  await p.evaluate(()=>history.back());
  ok('Back while a book loads gives it up: the shelf, at its own address',await gone(p)&&await vis('#shelf',p)&&await p.evaluate(()=>!location.search.includes('book=')));
  await dead(p,false);

  // a book that can't be drawn
  await tap(p,'ch3');
  ok('a broken book says so, and Loading… goes',await p.waitForFunction(()=>/couldn’t be opened/.test(document.querySelector('#toast').textContent),{timeout:10000}).then(()=>true,()=>false)&&await gone(p)&&await vis('#shelf',p)&&!(await vis('#reader',p)));
  await tap(p,'ch1');
  ok('…and the other books still open',await open(p,'One'));
});
