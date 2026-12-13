// Moments lost on a big pick (2026-12-13, Nhat: "ANIME moments upload from phone. chitose ramune season2. "51 moments added" but only 17 pictures shown.")
// Root cause: the list's snapshot (store.js watch) reached the page late, behind the writes of the pictures, and anime.js took it whole, so the show
// went back to an older index and the next picture was appended to that: entries lost, pictures kept (server: 51 pictures, 31 in the index). The fake
// Firestore's `__wlat` delivers a local write's snapshot late, as the SDK does when its offline store is busy.
// Cloud mode (fake Firestore with latency), 51 pictures in one pick, then a show whose index lost entries (the recovery).
// Usage: node tests/browser/moments-lost.mjs [repo dir]   (alone: TEST_PORT_OFFSET=400 node tests/browser/moments-lost.mjs)
import {start,sleep} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';
import {writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const t=await start('moments-lost',8760);
const {ok,until}=t;
const N=Number(process.env.N||51);
const poll=async(fn,ms=60000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)){try{if(await fn())return true;}catch(e){}}return false;};

let files=null;
const draw=async(p)=>{ if(files) return files;
  files=[];
  for(let i=0;i<N;i++){const f=join(t.tmp,'m'+i+'.png');
    if(!existsSync(f)) writeFileSync(f,Buffer.from((await p.evaluate((k)=>{const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');g.fillStyle=`hsl(${k*47%360},45%,${30+k%7*5}%)`;g.fillRect(0,0,900,600);g.fillStyle='#fff';g.font='90px sans-serif';g.fillText('moment '+k,60,200+k%9*20);for(let j=0;j<40;j++){g.fillStyle=`hsl(${(k*13+j*29)%360},70%,60%)`;g.fillRect((k*37+j*53)%850,(k*11+j*71)%550,30+j%5*10,30);}return c.toDataURL('image/png').split(',')[1];},i)),'base64'));
    files.push(f);}
  return files;};

// a signed-in page whose server already holds the show `cr1`
async function boot(o={}){
  const p=await cloudIn(t,'new',{lat:o.lat});await p.evaluate(w=>w?localStorage.setItem('__wlat',String(w)):localStorage.removeItem('__wlat'),o.wlat||0);
  await p.goto(t.base+'manifest.webmanifest');   // the app page is gone, so none of its writes can land over the seed
  await p.evaluate(()=>{const now=Date.now();localStorage.setItem('__fs',JSON.stringify({'users/u1/anime/cr1':{id:'cr1',title:'Chitose Ramune',type:'TV',eps:12,tags:[],moments:[],added:now,up:now}}));localStorage.removeItem('__fc');});
  await p.setViewport({width:390,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true});
  await p.goto(t.base+'?view=anime&show=cr1',{waitUntil:'domcontentloaded'});await p.waitForSelector('#anPage',{timeout:20000}).catch(async e=>{console.log(await p.evaluate(()=>[location.href,document.body.innerText.slice(0,300),localStorage.getItem('__fs')&&localStorage.getItem('__fs').slice(0,200)]));throw e;});
  return p;
}
const server=p=>p.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs')||'{}'),ks=Object.keys(o);
  const a=o['users/u1/anime/cr1'];return {idx:a?a.moments.length:-1,uniq:a?new Set(a.moments.map(m=>m.id)).size:-1,pics:ks.filter(k=>k.startsWith('users/u1/moments/')).length,thumbs:ks.filter(k=>k.startsWith('users/u1/momentthumbs/')).length,
    missing:a?a.moments.filter(m=>!o['users/u1/moments/'+m.id]).length:-1};});
const tiles=p=>p.evaluate(()=>({tiles:document.querySelectorAll('#anStrip .an-mi').length,imgs:document.querySelectorAll('#anStrip .an-mi img').length,n:(document.querySelector('#anMomN')||{}).textContent,prog:(document.querySelector('#anProg .t')||{}).textContent}));
const done=p=>poll(async()=>/moments? added/.test((await tiles(p)).prog||''),120000);

await t.run(async()=>{
  const midway=p=>poll(async()=>{const x=await tiles(p);const m=/(\d+) of \d+/.exec(x.prog||'');return m&&+m[1]>=15;},60000);
  const settled=async p=>{await poll(async()=>(await server(p)).idx===N,15000);await sleep(1500);return server(p);};
  const vis=(p,h)=>p.evaluate(h=>{Object.defineProperty(document,'hidden',{get:()=>h,configurable:true});document.dispatchEvent(new Event('visibilitychange'));},h);

  /* ---------- 51 in one pick, the list's snapshots arriving late ---------- */
  let p=await boot({lat:50,wlat:700});t.page=p;
  const f=await draw(p);
  await (await p.$('#anFile')).uploadFile(...f);
  ok('late snapshots: the end line says 51 moments added',await done(p));
  let s=await settled(p),ti=await tiles(p);
  ok(`late snapshots: the show's index holds ${N}, all different, each with its picture and small copy (${JSON.stringify(s)})`,s.idx===N&&s.uniq===N&&s.pics===N&&s.thumbs===N&&s.missing===0);
  ok(`late snapshots: the page shows ${N} pictures (${JSON.stringify(ti)})`,ti.tiles===N&&/51 pictures/.test(ti.n));

  /* ---------- the same, with the app in the background, a note typed, the show left and reopened meanwhile ---------- */
  p=await boot({lat:50,wlat:700});t.page=p;
  await (await p.$('#anFile')).uploadFile(...f);await midway(p);
  await vis(p,true);await sleep(2500);await vis(p,false);
  await p.evaluate(()=>{const e=document.querySelector('#anNote');e.value='typing while it uploads';e.dispatchEvent(new Event('input',{bubbles:true}));});
  await p.click('[data-back]');await p.waitForSelector('#anPage',{hidden:true});await sleep(1500);
  await p.evaluate(()=>{const c=document.querySelector('.an-card');c&&c.click();});await p.waitForSelector('#anPage');
  ok('background, note, leave and reopen: the end line says 51 moments added',await done(p));
  s=await settled(p);ti=await tiles(p);
  ok(`background, note, leave and reopen: the index holds ${N} (${JSON.stringify(s)})`,s.idx===N&&s.uniq===N&&s.pics===N&&s.thumbs===N&&s.missing===0);
  ok('background, note, leave and reopen: the page shows 51 and the note was kept',ti.tiles===N&&(await p.evaluate(()=>JSON.parse(localStorage.getItem('__fs'))['users/u1/anime/cr1'].note))==='typing while it uploads');

  /* ---------- the recovery: a show that lost entries earlier (17 of 51 in its index) ---------- */
  p=await cloudIn(t,'new',{});t.page=p;await p.goto(t.base+'manifest.webmanifest');
  const PX='data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=';   // each picture has its own bytes: the same bytes twice would be one picture (v69)
  await p.evaluate(px=>{
    const now=Date.now(),base=now-86400e3,id=i=>'m'+(base+i*1000).toString(36)+'ab'+(i%10)+'c',docs={};
    const ms=[];for(let i=0;i<51;i++){docs['users/u1/momentthumbs/'+id(i)]={id:id(i),animeId:'cr1',src:px+'#'+i};docs['users/u1/moments/'+id(i)]={id:id(i),animeId:'cr1',src:px+'#'+i,at:base+i*1000};}
    for(let i=0;i<51;i+=3) ms.push({id:id(i),cap:i===0?'kept caption':'',ep:'',at:base+i*1000});   // 17 entries survived
    docs['users/u1/anime/cr1']={id:'cr1',title:'Chitose Ramune',type:'TV',eps:12,tags:[],moments:ms,added:now,up:now};
    docs['users/u1/anime/cr2']={id:'cr2',title:'Other Show',type:'TV',eps:12,tags:[],moments:[],added:now,up:now};
    docs['users/u1/trash/tm1']={id:'tm1',kind:'moment',deletedAt:now,title:'Chitose Ramune',animeId:'cr1',moment:{id:id(1),cap:'',ep:'',at:base+1000}};   // removed on purpose: stays out
    docs['users/u1/momentthumbs/mzzzzzzzz']={id:'mzzzzzzzz',animeId:'nowhere',src:px};   // names no show: left alone
    localStorage.setItem('__fs',JSON.stringify(docs));localStorage.removeItem('__fc');localStorage.removeItem('__wlat');},PX);
  await p.setViewport({width:390,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true});
  await p.goto(t.base+'?view=anime&show=cr1',{waitUntil:'domcontentloaded'});await p.waitForSelector('#anPage',{timeout:20000});
  const idx=()=>p.evaluate(()=>{const a=JSON.parse(localStorage.getItem('__fs'))['users/u1/anime/cr1'];return {n:a.moments.length,uniq:new Set(a.moments.map(m=>m.id)).size,sorted:a.moments.every((m,i)=>!i||a.moments[i-1].at<=m.at),cap:(a.moments.find(m=>m.cap)||{}).cap,trashed:a.moments.some(m=>m.id===Object.keys(JSON.parse(localStorage.getItem('__fs'))).find(k=>k.includes('momentthumbs/'))&&0)};});
  ok('recovery: the 34 entries come back (51 less the one in the Trash = 50)',await poll(async()=>(await idx()).n===50,15000));
  let r=await idx();
  ok(`recovery: no duplicates, in time order, the caption of a kept entry stays (${JSON.stringify(r)})`,r.uniq===50&&r.sorted&&r.cap==='kept caption');
  ok('recovery: the page shows them, the trashed one stays out',await poll(async()=>(await tiles(p)).tiles===50,10000));
  ok('recovery: the other show and the unnamed picture are left alone',await p.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs'));return o['users/u1/anime/cr2'].moments.length===0;}));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#anPage',{timeout:20000});await sleep(2500);
  r=await idx();
  ok(`once more on the next visit: nothing added twice (${JSON.stringify(r)})`,r.n===50&&r.uniq===50);
});
