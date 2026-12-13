// The same picture twice in a show (2026-12-13, Nhat: "ok all moments found. though there are duplicates" and "thought we make sure filenames are checked to avoid duplicates").
// Cause: a pick that lost entries (the late-snapshot bug) was picked again; v60's dedupe added the lost ones as new moments, then v68's recovery put the
// orphans of the first pick back: it never compared a lost moment's hash with the show's moments. Now: recovery skips what the show holds, a cleanup once
// per sign-in moves duplicates (same exact hash) to the Trash, and a pick also skips a file whose name, size and lastModified match a moment's (`fn`).
// Usage: node tests/browser/moments-dups.mjs [repo dir]   (alone: TEST_PORT_OFFSET=500 node tests/browser/moments-dups.mjs)
import {start,sleep} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';

const t=await start('moments-dups',8770);
const {ok}=t;
const poll=async(fn,ms=30000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)){try{if(await fn())return true;}catch(e){}}return false;};
const N=12;

const draw=async(p,dir,names)=>{ mkdirSync(dir,{recursive:true});
  const fs=[];
  for(let i=0;i<N;i++){const f=join(dir,names?names(i):'m'+i+'.png');
    writeFileSync(f,Buffer.from((await p.evaluate((k)=>{const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');g.fillStyle=`hsl(${k*47%360},45%,${30+k%7*5}%)`;g.fillRect(0,0,900,600);g.fillStyle='#fff';g.font='90px sans-serif';g.fillText('moment '+k,60,200+k%9*20);for(let j=0;j<40;j++){g.fillStyle=`hsl(${(k*13+j*29)%360},70%,60%)`;g.fillRect((k*37+j*53)%850,(k*11+j*71)%550,30+j%5*10,30);}return c.toDataURL('image/png').split(',')[1];},i)),'base64'));
    fs.push(f);}
  return fs;};
const gotoShow=async(p)=>{await p.setViewport({width:390,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true});await p.goto(t.base+'?view=anime&show=cr1',{waitUntil:'domcontentloaded'});await p.waitForSelector('#anPage',{timeout:20000});};
// edit the server's documents while no app page is open (so none of its writes can land over the edit), then open the show
const edit=async(p,fn,arg)=>{await p.goto(t.base+'manifest.webmanifest');await p.evaluate(`(${fn.toString()})(${JSON.stringify(arg===undefined?null:arg)})`);await gotoShow(p);};
const store=p=>p.evaluate(()=>localStorage.getItem('__fs'));
const show=(p,id='cr1')=>p.evaluate(id=>JSON.parse(localStorage.getItem('__fs'))['users/u1/anime/'+id].moments,id);
const trashN=p=>p.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('__fs'))).filter(k=>k.startsWith('users/u1/trash/')).length);
const prog=p=>p.evaluate(()=>(document.querySelector('#anProg .t')||{}).textContent||'');
const pick=async(p,fs)=>{await (await p.$('#anFile')).uploadFile(...fs);return poll(async()=>/moments? added/.test(await prog(p)),60000);};
const seedShow=()=>{const now=Date.now();localStorage.setItem('__fs',JSON.stringify({'users/u1/anime/cr1':{id:'cr1',title:'Chitose Ramune',type:'TV',eps:12,tags:[],moments:[],added:now,up:now}}));localStorage.removeItem('__fc');localStorage.removeItem('__wlat');};

await t.run(async()=>{
  /* ---------- the reported sequence: entries lost, the same files picked again, then the recovery ---------- */
  let p=await cloudIn(t,'new',{});t.page=p;
  await p.goto(t.base+'manifest.webmanifest');const fs=await draw(p,join(t.tmp,'a'));
  await edit(p,seedShow);
  ok('first pick: the end line says 12 moments added',await pick(p,fs));
  await sleep(1500);
  const S1=await store(p);
  // the show's index loses 8 of the 12 entries (the late-snapshot bug); their small copies and pictures are not yet written, as the recovery came later
  await edit(p,(s)=>{const o=JSON.parse(s),a=o['users/u1/anime/cr1'];const gone=a.moments.filter((m,i)=>i%3).map(m=>m.id);a.moments=a.moments.filter((m,i)=>i%3===0);for(const id of gone){delete o['users/u1/moments/'+id];delete o['users/u1/momentthumbs/'+id];}localStorage.setItem('__fs',JSON.stringify(o));localStorage.removeItem('__fc');},S1);
  ok('the same 12 files again: the 4 the show holds are skipped (by name and hash), 8 added',await pick(p,fs)&&/4 already here, skipped/.test(await prog(p)));
  await sleep(1500);
  let ms=await show(p);ok(`the show holds 12 after the second pick (${ms.length})`,ms.length===12);
  // then the recovery of the first pick's orphans runs: their records come back
  await edit(p,(s)=>{const o=JSON.parse(s),n=JSON.parse(localStorage.getItem('__fs')),a=o['users/u1/anime/cr1'],keep=new Set(n['users/u1/anime/cr1'].moments.map(m=>m.id));
    for(const m of a.moments) if(!keep.has(m.id)){n['users/u1/moments/'+m.id]=o['users/u1/moments/'+m.id];n['users/u1/momentthumbs/'+m.id]=o['users/u1/momentthumbs/'+m.id];}
    localStorage.setItem('__fs',JSON.stringify(n));localStorage.removeItem('__fc');},S1);
  await sleep(4000);
  ms=await show(p);
  const info=await p.evaluate(s=>{const o=JSON.parse(s),n=JSON.parse(localStorage.getItem('__fs')),ms=n['users/u1/anime/cr1'].moments,hs=ms.map(m=>m.h),
    orph=o['users/u1/anime/cr1'].moments.filter((m,i)=>i%3).map(m=>o['users/u1/momentthumbs/'+m.id].src);
    const cur=new Set(ms.map(m=>(n['users/u1/momentthumbs/'+m.id]||{}).src));
    return {sameThumb:orph.filter(s=>cur.has(s)).length,orph:orph.length,uniqH:new Set(hs).size};},S1);
  console.log('orphan small copy equals a re-picked small copy:',JSON.stringify(info));
  ok('the re-picked small copies equal the orphans\' (same file, same bytes)',info.sameThumb===info.orph);
  ok(`after the recovery: still 12 moments, all different (${ms.length}, ${info.uniqH} hashes)`,ms.length===12&&info.uniqH===12);
  ok('nothing was moved to the Trash for it',await trashN(p)===0);

  /* ---------- the cleanup of duplicates already in a show ---------- */
  p=await cloudIn(t,'new',{});t.page=p;
  await p.goto(t.base+'manifest.webmanifest');
  await p.evaluate(async()=>{
    const pic=k=>{const c=document.createElement('canvas');c.width=64;c.height=64;const g=c.getContext('2d');g.fillStyle='hsl('+k*60+',50%,40%)';g.fillRect(0,0,64,64);g.fillStyle='#fff';g.fillRect(8,8,40,40);if(k===3){g.fillStyle='#000';g.fillRect(50,50,6,6);}return c.toDataURL('image/png');};   // 2 and 3 differ by a few pixels of a similar picture
    const hx=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
    const pics=[pic(0),pic(1),pic(2),pic(2).replace(/.$/,'A'),pic(3)];   // 3 is pic(2) with another last character: a different hash
    const H=await Promise.all(pics.map(hx)),now=Date.now(),base=now-86400e3,docs={},ms=[];
    const ent=(id,pi,at,o)=>{docs['users/u1/moments/'+id]={id,animeId:'cr1',src:pics[pi],at};docs['users/u1/momentthumbs/'+id]={id,animeId:'cr1',src:pics[pi]};ms.push({id,cap:'',ep:'',at,...(o||{})});};
    ent('ma1aaa0',0,base+1,{h:H[0]});ent('ma2aaa1',0,base+2,{h:H[0],cap:'keep me'});ent('ma3aaa2',0,base+3,{});   // the third has no h: it is worked out from its small copy
    ent('mb1aaa3',1,base+4,{h:H[1]});ent('mb2aaa4',1,base+5,{h:H[1]});
    ent('mc1aaa5',2,base+6,{h:H[2]});ent('mc2aaa6',3,base+7,{h:H[3]});ent('mc3aaa7',4,base+8,{h:H[4]});   // 2, 3 and 4 are similar, different: all stay
    docs['users/u1/anime/cr1']={id:'cr1',title:'Chitose Ramune',type:'TV',eps:12,tags:[],moments:ms,added:now,up:now};
    localStorage.setItem('__fs',JSON.stringify(docs));localStorage.removeItem('__fc');localStorage.removeItem('__wlat');});
  await gotoShow(p);
  ok('cleanup: the three duplicates leave the show',await poll(async()=>(await show(p)).length===5,15000));
  ms=await show(p);
  ok(`cleanup: the one with a caption is kept for its picture, the earliest for the other, the similar ones stay (${ms.map(m=>m.id)})`,
    ['ma2aaa1','mb1aaa3','mc1aaa5','mc2aaa6','mc3aaa7'].every(id=>ms.some(m=>m.id===id))&&ms.find(m=>m.id==='ma2aaa1').cap==='keep me');
  ok('cleanup: the copies are in the Trash as moments (restorable), the pictures stay',await p.evaluate(()=>{const o=JSON.parse(localStorage.getItem('__fs')),tr=Object.entries(o).filter(([k])=>k.startsWith('users/u1/trash/')).map(x=>x[1]);
    return tr.length===3&&tr.every(e=>e.kind==='moment'&&e.animeId==='cr1'&&e.moment&&o['users/u1/moments/'+e.moment.id])&&tr.map(e=>e.moment.id).sort().join()==='ma1aaa0,ma3aaa2,mb2aaa4';}));
  ok('cleanup: says it once',await poll(async()=>/Moved 3 duplicate pictures of Chitose Ramune to Trash/.test(await p.evaluate(()=>document.querySelector('#toast').textContent)),5000));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#anPage',{timeout:20000});await sleep(3000);
  ok('the next visit: a clean show is left alone (5 moments, 3 in the Trash, no message)',(await show(p)).length===5&&await trashN(p)===3&&!/duplicate/.test(await p.evaluate(()=>document.querySelector('#toast').textContent)));

  /* ---------- filenames: name + size + lastModified ---------- */
  p=await cloudIn(t,'new',{});t.page=p;
  await p.goto(t.base+'manifest.webmanifest');const gs=(await draw(p,join(t.tmp,'b'))).slice(0,3);
  await edit(p,seedShow);
  ok('names: three files added',await pick(p,gs));await sleep(1200);
  ms=await show(p);
  ok(`names: each new moment keeps its file's name|size|lastModified (${ms.map(m=>m.fn)})`,ms.length===3&&ms.every(m=>/^m\d\.png\|\d+\|\d+$/.test(m.fn||'')));
  // entry 0 keeps only its fn (no hash, no small copy, no picture); entry 1 only its hash; entry 2 both
  await edit(p,()=>{const o=JSON.parse(localStorage.getItem('__fs')),a=o['users/u1/anime/cr1'];
    const [m0,m1]=a.moments;delete m0.h;delete o['users/u1/momentthumbs/'+m0.id];delete o['users/u1/moments/'+m0.id];delete m1.fn;
    localStorage.setItem('__fs',JSON.stringify(o));localStorage.removeItem('__fc');});
  ok('names: the same three again are all skipped (one by name only, one by hash only)',await pick(p,gs)&&/3 already here, skipped/.test(await prog(p))&&(await show(p)).length===3);
  // the same picture under another name is caught by the hash; another picture under a generic name is not
  const alt=join(t.tmp,'b','copy-of-m1.png');writeFileSync(alt,(await import('node:fs')).readFileSync(gs[1]));
  const one=join(t.tmp,'c');mkdirSync(one,{recursive:true});const gen1=join(one,'image.png');
  writeFileSync(gen1,Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');g.fillStyle='#246';g.fillRect(0,0,900,600);g.fillStyle='#fc0';g.fillRect(100,100,300,200);return c.toDataURL('image/png').split(',')[1];}),'base64'));
  const two=join(t.tmp,'d');mkdirSync(two,{recursive:true});const gen2=join(two,'image.png');
  writeFileSync(gen2,Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');g.fillStyle='#642';g.fillRect(0,0,900,600);g.fillStyle='#0cf';g.fillRect(500,300,300,200);return c.toDataURL('image/png').split(',')[1];}),'base64'));
  ok('names: a copy under another name is skipped by its hash; two different pictures both called image.png both stay',await pick(p,[alt,gen1,gen2])&&/2 moments added · 1 already here, skipped/.test(await prog(p))&&(await show(p)).length===5);
});
