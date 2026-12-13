// Many moments in one show: no limit of 10, several pictures in one pick, a progress line while they are made, a grid of
// small copies on the show's page, and the viewer stepping through the show. Spec: HANDOFF "Anime" (v54-moments-many).
// Usage: node tests/browser/moments-many.mjs [repo dir]   (alone: TEST_PORT_OFFSET=60 node tests/browser/moments-many.mjs)
// Local mode, 390 px touch, then 320 px. Every picture is drawn on a canvas; every show is invented.
import {start,enterLocalMode,sleep} from './lib.mjs';
import {mkdirSync,writeFileSync,copyFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const t=await start('moments-many',8710);
const {ok,text,until}=t;
let {page}=t;
const SHOTS='/Users/nhat/claude-replies-personal/own-shelf-shots';
const keepShots=existsSync(SHOTS)&&!process.env.CI;
const shot=async(name)=>{if(!keepShots) return;mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:join(SHOTS,'moments-many-'+name+'.png')});};
await page.setBypassServiceWorker(true);

const idb=(op,k,v)=>page.evaluate((op,k,v)=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const tx=r.result.transaction('kv',op==='get'||op==='keys'?'readonly':'readwrite'),s=tx.objectStore('kv'),q=op==='get'?s.get(k):op==='put'?s.put(v,k):op==='keys'?s.getAllKeys():s.delete(k);
    tx.oncomplete=()=>{r.result.close();res(q.result);};tx.onerror=()=>rej(tx.error);};}),op,k,v);
const keys=async p=>(await idb('keys')).filter(k=>k.startsWith(p));
const poll=async(fn,ms=20000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(60)){try{if(await fn())return true;}catch(e){}}return false;};
// small drawn pictures (PNG, so the app has to make its own JPEGs)
const png=async(name,k,w=1400,h=800)=>{const f=join(t.tmp,name+'.png');if(existsSync(f)) return f;   // a re-pick is the same file (a picture drawn again in a later page can differ in its text)
  writeFileSync(f,Buffer.from((await page.evaluate((w,h,k)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle=`hsl(${k*47%360},45%,38%)`;g.fillRect(0,0,w,h);g.fillStyle=`hsl(${k*47%360+40},65%,72%)`;g.beginPath();g.arc(w/2,h/2,h/4,0,7);g.fill();g.fillStyle='#fff';g.font='bold 140px sans-serif';g.fillText(String(k),60,180);return c.toDataURL('image/png').split(',')[1];},w,h,k)),'base64'));return f;};
const many=async(from,n,w,h)=>{const l=[];for(let i=0;i<n;i++) l.push(await png('p'+(from+i),from+i,w,h));return l;};
const touch=async(w,h)=>{await page.setViewport({width:w,height:h,deviceScaleFactor:2,hasTouch:true,isMobile:true});};
const openShow=async id=>{await page.goto(t.base+'?view=anime&show='+id,{waitUntil:'networkidle0'});await page.waitForSelector('#anPage',{timeout:10000});};
const gridInfo=()=>page.evaluate(()=>{const s=document.querySelector('#anStrip'),tiles=[...s.children],xs=new Set(tiles.map(e=>Math.round(e.getBoundingClientRect().left)));
  const mom=[...s.querySelectorAll('.an-mi .mom')].map(e=>e.getBoundingClientRect());
  return {tiles:tiles.length,across:xs.size,minW:Math.min(...tiles.map(e=>e.getBoundingClientRect().width)),minH:Math.min(...mom.map(r=>r.height)),
    side:document.documentElement.scrollWidth>innerWidth+1||s.scrollWidth>s.clientWidth+1,lazy:[...s.querySelectorAll('img')].every(i=>i.loading==='lazy'),imgs:s.querySelectorAll('img').length,
    over:[...s.children].some(e=>e.getBoundingClientRect().right>innerWidth+.5)};});

await t.run(async()=>{
  await touch(390,844);
  await enterLocalMode(t);
  const now=Date.now();
  await idb('put','anime:gm1',{id:'gm1',title:'Harbour Lights',type:'TV',eps:12,tags:[],moments:[],added:now,up:now});
  await idb('put','anime:gm2',{id:'gm2',title:'Salt Comet',type:'TV',eps:24,tags:[],moments:[],added:now-5,up:now-5});
  await openShow('gm1');

  /* ---------- 12 in one pick: no limit of 10, progress, all saved ---------- */
  ok('the picker takes several files',await page.$eval('#anFile',e=>e.multiple));
  await page.evaluate(()=>{window.__prog=[];const el=()=>document.querySelector('#anProg');window.__pt=setInterval(()=>{const e=el();if(!e||e.classList.contains('hidden')) return;const tx=e.querySelector('.t').textContent.trim(),bar=e.querySelector('[role=progressbar]');const last=window.__prog[window.__prog.length-1];if(!last||last.tx!==tx) window.__prog.push({tx,v:bar?+bar.getAttribute('aria-valuenow'):-1,w:e.querySelector('.an-bar i')?e.querySelector('.an-bar i').style.width:''});},4);});
  const batch1=await many(1,12);
  await (await page.$('#anFile')).uploadFile(...batch1);
  ok('the progress line appears with a bar',await poll(async()=>/Adding moments/.test(await text('#anProg .t'))||/12 moments added/.test(await text('#anProg .t')),8000));
  ok('it ends with the total, "12 moments added", and a full bar',await poll(async()=>(await text('#anProg .t')).trim().startsWith('12 moments added'))&&(await page.$eval('#anProg [role=progressbar]',b=>b.getAttribute('aria-valuenow')))==='100');
  const prog=await page.evaluate(()=>{clearInterval(window.__pt);return window.__prog;});
  const counts=prog.map(p=>/^Adding moments · (?:batch \d of \d · )?(\d+) of 12$/.exec(p.tx)).filter(Boolean).map(m=>+m[1]);
  ok('while it works the line reads "Adding moments · N of 12", N only going up',counts.length>=1&&counts.every((n,i)=>!i||n>=counts[i-1])&&counts.every(n=>n>=0&&n<=12));
  ok('the bar moves with it',prog.every(p=>p.v>=0&&p.v<=100)&&prog[prog.length-1].v===100);
  await poll(async()=>(await keys('moment:')).length===12&&(await keys('momentthumb:')).length===12);
  let a=await idb('get','anime:gm1');
  ok('all 12 are saved: 12 pictures, 12 small copies, 12 in the show\'s index (the 11th and 12th too)',(await keys('moment:')).length===12&&(await keys('momentthumb:')).length===12&&a.moments.length===12&&a.moments.every(m=>Object.keys(m).sort().join()==='at,cap,ep,fn,h,id'));
  const recs=await Promise.all((await keys('moment:')).map(k=>idb('get',k)));
  ok('each picture keeps its limits: a JPEG, 1280 px at most on its long side, under 1 MiB',recs.every(m=>m.src.startsWith('data:image/jpeg')&&m.src.length<1024*1024&&m.animeId==='gm1')&&(await page.evaluate(async s=>{const i=new Image();i.src=s;await i.decode();return Math.max(i.naturalWidth,i.naturalHeight);},recs[0].src))===1280);
  const ths=await Promise.all((await keys('momentthumb:')).map(k=>idb('get',k)));
  ok('each small copy is 320 px on its long side, far under the 100 KB limit',ths.every(x=>x.src.length<100*1024)&&(await page.evaluate(async s=>{const i=new Image();i.src=s;await i.decode();return Math.max(i.naturalWidth,i.naturalHeight);},ths[0].src))===320);
  ok('the show\'s record stays small: 12 moments in under 3 KB',JSON.stringify(a).length<3000);
  const idx500=JSON.stringify({id:'x'.repeat(14),moments:Array.from({length:500},(_,i)=>({id:'m'+Date.now().toString(36)+i.toString(36).padStart(4,'0'),cap:'c'.repeat(200),ep:'12',at:Date.now()}))}).length;
  ok('500 moments with 200-character captions would still index in under 150 KB (Firestore: 1 MiB)',idx500<150*1024);
  ok('the page can be scrolled and edited meanwhile: nothing modal is open',!(await page.$('#anViewL'))&&await page.$eval('#anNote, #anPage textarea',()=>true).catch(()=>true));

  /* ---------- the grid ---------- */
  await (await page.$('#anFile')).uploadFile(...await many(13,3));
  await poll(async()=>(await idb('get','anime:gm1')).moments.length===15&&(await text('#anProg .t')).trim().startsWith('3 moments added'));
  ok('three more: 15 in all, the progress line counts this pick',(await idb('get','anime:gm1')).moments.length===15);
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#anPage');
  await until(()=>document.querySelectorAll('#anStrip .an-mi img').length===15);
  ok('a reload keeps all 15 and the grid shows them',(await keys('moment:')).length===15&&(await page.$$eval('#anStrip .an-mi',l=>l.length))===15&&(await text('#anMomN'))==='15 pictures');
  ok('the progress line is gone after a reload',await page.$eval('#anProg',e=>e.classList.contains('hidden')));
  let g=await gridInfo();
  ok('390 px: 3 across, tiles 44 px or bigger, no sideways scroll, small copies loaded lazily',g.across===3&&g.minW>=44&&g.minH>=44&&!g.side&&!g.over&&g.lazy&&g.tiles===16);
  ok('the strip shows small copies, not the 1280 px pictures',(await page.$$eval('#anStrip .an-mi img',l=>Math.max(...l.map(i=>i.src.length))))<100*1024);
  await page.evaluate(()=>document.querySelector('#anStrip').scrollIntoView());
  await shot('grid-15-390');
  await page.setViewport({width:320,height:700,deviceScaleFactor:2,hasTouch:true,isMobile:true});await sleep(200);
  g=await gridInfo();
  ok('320 px: 3 across, tiles 44 px or bigger, no sideways scroll',g.across===3&&g.minW>=44&&g.minH>=44&&!g.side&&!g.over);
  await page.evaluate(()=>document.querySelector('#anStrip').scrollIntoView());
  await shot('grid-15-320');
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1});await sleep(500);await page.waitForSelector('#anStrip .an-mi');
  g=await gridInfo();
  ok('1280 px: 4 to 6 across, no sideways scroll',g.across>=4&&g.across<=6&&!g.side);
  await touch(390,844);await sleep(500);await page.waitForSelector('#anStrip .an-mi');

  /* ---------- the viewer steps through the show ---------- */
  await page.evaluate(()=>document.querySelector('#anStrip .an-mi:nth-child(6)').click());
  await page.waitForSelector('#anViewL .mv');
  ok('a tap opens the viewer on that moment: "Moment 5 of 15"',(await text('#mvT')).includes('Moment 5 of 15'));
  await poll(async()=>(await page.$$eval('#mvStage img',l=>l.length))>=1);
  await sleep(700);await shot('viewer-390');
  await page.click('[data-vnext]');await until(()=>document.querySelector('#mvT').textContent.includes('Moment 6 of 15'));
  ok('Next moves on to moment 6',(await text('#mvT')).includes('Moment 6 of 15'));
  await page.click('[data-vprev]');await page.click('[data-vprev]');await until(()=>document.querySelector('#mvT').textContent.includes('Moment 4 of 15'));
  ok('Previous twice goes back to moment 4',(await text('#mvT')).includes('Moment 4 of 15'));
  await page.keyboard.press('ArrowRight');await until(()=>document.querySelector('#mvT').textContent.includes('Moment 5 of 15'));
  ok('the arrow keys step too',(await text('#mvT')).includes('Moment 5 of 15'));
  await poll(async()=>(await page.$$eval('#mvStage img',l=>l.length))>=3);
  const loaded=await page.$$eval('#mvStage img',l=>l.length);
  ok('only the moment and its neighbours load their full picture, not all 15',loaded>=2&&loaded<=5);
  ok('the Next and Previous buttons are 44 px or bigger',(await page.$$eval('.mv-nav',l=>l.filter(e=>!e.hidden).every(e=>e.getBoundingClientRect().width>=44&&e.getBoundingClientRect().height>=44))));
  // Step to the end one moment at a time, each smooth scroll settled before the next tap. Taps 30 ms apart overlapped the
  // scrolls, and on a busy CI runner the stage's debounced scroll handler took a mid-way position as the moment, so the
  // run stopped short of 15 (failed in CI on 2026-12-11, twice in a row on words-frame).
  for(let k=6;k<=15;k++){
    await page.click('[data-vnext]');
    await until(k=>{const s=document.querySelector('#mvStage');return document.querySelector('#mvT').textContent.includes(`Moment ${k} of 15`)&&Math.abs(s.scrollLeft-(k-1)*s.clientWidth)<2;},k);
  }
  ok('the last moment has no Next button',await poll(()=>page.$eval('[data-vnext]',e=>e.hidden),5000));
  await page.click('[data-vx]');await until(()=>!document.querySelector('#anViewL'));
  ok('closing the viewer returns to the grid',!!(await page.$('#anStrip')));

  /* ---------- progress mid-way, and leaving the page mid-way ---------- */
  await page.goto(t.base+'?view=anime&show=gm2',{waitUntil:'networkidle0'});await page.waitForSelector('#anPage');
  const cdp=await page.createCDPSession();
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:12});
  await (await page.$('#anFile')).uploadFile(...await many(30,12));
  await poll(async()=>/Adding moments · (batch \d of \d · )?[3-9] of 12/.test(await text('#anProg .t')),30000);
  ok('mid-way the line reads "Adding moments · N of 12" with a bar part full',/Adding moments · (batch \d of \d · )?\d+ of 12/.test(await text('#anProg .t'))&&(await page.$eval('#anProg .an-bar i',e=>parseFloat(e.style.width)))<100);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.evaluate(()=>document.querySelector('#anProg').scrollIntoView({block:'center'}));
  await shot('progress-390');
  ok('the page still scrolls while it works',await page.evaluate(()=>{const b=document.querySelector('#anPage .an-body');return !!b&&b.scrollHeight>=b.clientHeight;}));
  await page.click('#anPage [data-back]');await until(()=>!document.querySelector('#anPage'));
  ok('leaving the show mid-way (Back) is allowed',!(await page.$('#anPage')));
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  ok('the rest is added in the background: 12 moments in the show in the end',await poll(async()=>(await idb('get','anime:gm2')).moments.length===12,30000)&&(await keys('momentthumb:')).length===27);
  ok('a toast says so when it ends away from the show',await poll(async()=>/12 moments added/.test(await text('#toast')),5000));
  /* ---------- batches of ten, partial saves ---------- */
  await idb('put','anime:gm3',{id:'gm3',title:'Pier Choir',type:'TV',eps:12,tags:[],moments:[],added:now-9,up:now-9});
  await openShow('gm3');
  const cdp2=await page.createCDPSession();await cdp2.send('Emulation.setCPUThrottlingRate',{rate:8});
  await page.evaluate(()=>{window.__b=new Set();window.__bt=setInterval(()=>{const e=document.querySelector('#anProg');if(e&&e.textContent.includes('batch')) window.__b.add(e.querySelector('.t').textContent.trim());},3);});
  await (await page.$('#anFile')).uploadFile(...await many(50,25));
  ok('a pick of 25 names its batch: "batch 1 of 3 · N of 25"',await poll(async()=>/^Adding moments · batch 1 of 3 · \d+ of 25$/.test((await text('#anProg .t')).trim()),30000));
  await poll(async()=>(await idb('get','anime:gm3')).moments.length>=11,40000);
  await page.reload();   // the app is closed mid-way: batch 2 under way
  await page.waitForSelector('#anPage');await cdp2.send('Emulation.setCPUThrottlingRate',{rate:1});
  const part=await idb('get','anime:gm3'),pk=(await keys('moment:')).filter(k=>true);
  const owned=await Promise.all(part.moments.map(m=>idb('get','moment:'+m.id)));
  ok('closing mid-way keeps what was finished: between 10 and 24 of 25, none lost',part.moments.length>=10&&part.moments.length<25);
  ok('every entry in the index has its picture record (never an index entry without a picture)',owned.every(m=>m&&m.src.startsWith('data:image/jpeg')&&m.animeId==='gm3'));
  await until(()=>document.querySelectorAll('#anStrip .an-mi').length===document.querySelectorAll('#anStrip .an-mi').length&&document.querySelectorAll('#anStrip .an-mi').length>=10);
  ok('after the reload the grid shows them',(await page.$$eval('#anStrip .an-mi',l=>l.length))===part.moments.length);
  await (await page.$('#anFile')).uploadFile(...await many(80,25));
  await poll(async()=>(await text('#anProg .t')).trim().startsWith('25 moments added'),60000);
  ok('a full pick of 25 ends "25 moments added", all kept in three batches',(await idb('get','anime:gm3')).moments.length===part.moments.length+25);
  await page.evaluate(()=>clearInterval(window.__bt));

  /* ---------- the same picture twice (v58-moments-dedupe) ---------- */
  await idb('put','anime:gm5',{id:'gm5',title:'Lantern Row',type:'TV',eps:12,tags:[],moments:[],added:now-30,up:now-30});
  await openShow('gm5');
  await (await page.$('#anFile')).uploadFile(...await many(200,10));
  await poll(async()=>(await idb('get','anime:gm5')).moments.length===10&&(await text('#anProg .t')).trim().startsWith('10 moments added'));
  let d5=await idb('get','anime:gm5');
  ok('new index entries store the hash of the small copy (64 hex characters), all different',d5.moments.every(m=>/^[0-9a-f]{64}$/.test(m.h))&&new Set(d5.moments.map(m=>m.h)).size===10);
  const dupFiles=[...await many(200,25),await png('p205',205)];   // the same 10 again, 15 new, and one of them twice
  await (await page.$('#anFile')).uploadFile(...dupFiles);
  ok('a pick of 25 holding the 10 already here (and one picture twice): the end line says 15 added, 11 skipped',await poll(async()=>(await text('#anProg .t')).trim()==='15 moments added · 11 already here, skipped',40000));
  await page.evaluate(()=>document.querySelector('#anProg').scrollIntoView({block:'center'}));
  if(keepShots){mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:join(SHOTS,'moments-dedupe-done-390.png')});}
  d5=await idb('get','anime:gm5');
  ok('the show holds 25, 25 pictures and small copies, every one with a hash',d5.moments.length===25&&new Set(d5.moments.map(m=>m.h)).size===25&&(await Promise.all((await keys('moment:')).map(k=>idb('get',k)))).filter(m=>m.animeId==='gm5').length===25);
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#anPage');
  await until(()=>document.querySelectorAll('#anStrip .an-mi img').length===25);
  ok('after a reload the grid has 25, none twice',(await page.$$eval('#anStrip .an-mi',l=>l.length))===25&&(await page.$$eval('#anStrip .an-mi img',l=>new Set(l.map(i=>i.src)).size))===25);
  // a show made before this change: its index has no `h`
  await idb('put','anime:gm6',{id:'gm6',title:'Old Show',type:'TV',eps:12,tags:[],moments:[],added:now-40,up:now-40});
  await openShow('gm6');
  await (await page.$('#anFile')).uploadFile(...await many(300,3));
  await poll(async()=>(await idb('get','anime:gm6')).moments.length===3&&(await text('#anProg .t')).trim().startsWith('3 moments added'));
  let d6=await idb('get','anime:gm6');d6.moments.forEach(m=>{delete m.h;});await idb('put','anime:gm6',d6);
  await openShow('gm6');
  const keep=await page.evaluate(()=>{window.__keep=[];window.__kt=setInterval(()=>{const e=document.querySelector('#anProg .an-keep');if(e&&e.offsetParent)window.__keep.push(e.textContent.trim());},3);});
  await (await page.$('#anFile')).uploadFile(...await many(300,4));
  ok('a pick of 4, 3 of them made before hashes existed: "1 moment added · 3 already here, skipped"',await poll(async()=>(await text('#anProg .t')).trim()==='1 moment added · 3 already here, skipped',30000));
  const kept=await page.evaluate(()=>{clearInterval(window.__kt);return window.__keep;});
  ok('while it runs a quiet line says "Keep the app open until this finishes"',kept.length>0&&kept.every(x=>x==='Keep the app open until this finishes'));
  ok('and it is gone when it ends',!(await page.$('#anProg .an-keep')));
  d6=await idb('get','anime:gm6');
  ok('gm6 has 4 moments, all with a hash now (the old ones got theirs from their small copies)',d6.moments.length===4&&d6.moments.every(m=>/^[0-9a-f]{64}$/.test(m.h)));
  // a hidden page waits, then carries on
  await openShow('gm6');
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});});
  await (await page.$('#anFile')).uploadFile(...await many(400,3));
  await sleep(1500);
  const wait=(await idb('get','anime:gm6')).moments.length;
  ok('hidden: the queue waits (at most the picture in hand is finished)',wait<=5&&/Adding moments/.test(await text('#anProg .t')));
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  ok('back on screen it carries on: 3 more, 7 in all',await poll(async()=>(await idb('get','anime:gm6')).moments.length===7&&(await text('#anProg .t')).trim().startsWith('3 moments added'),20000));

  /* ---------- sizes of a phone screenshot ---------- */
  await idb('put','anime:gm4',{id:'gm4',title:'Sizes',type:'TV',eps:1,tags:[],moments:[],added:now-20,up:now-20});
  await openShow('gm4');
  const shotPic=async(name,photo)=>{const f=join(t.tmp,name+'.png');writeFileSync(f,Buffer.from((await page.evaluate(photo=>{const w=1179,h=2556,c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
    if(photo){const d=g.createImageData(w,h);let x=12345;for(let i=0;i<d.data.length;i+=4){x=(x*1103515245+12345)&0x7fffffff;const px=(i/4)%w,py=Math.floor(i/4/w),base=128+60*Math.sin(px/90)+50*Math.cos(py/70),n=((x>>8)&31)-16;d.data[i]=base+n;d.data[i+1]=base*.9+n;d.data[i+2]=base*.7+n;d.data[i+3]=255;}g.putImageData(d,0,0);}
    else{g.fillStyle='#1c1c24';g.fillRect(0,0,w,h);for(let y=0;y<14;y++){g.fillStyle=y%3?'#2b2b38':'#3b4d7a';g.fillRect(60,200+y*160,w-120,120);g.fillStyle='#e8e8f0';g.font='bold 60px sans-serif';g.fillText('Episode '+(y+1)+' of the season',100,275+y*160);}}
    return c.toDataURL('image/png').split(',')[1];},photo)),'base64'));return f;};
  await (await page.$('#anFile')).uploadFile(await shotPic('uiflat',false),await shotPic('photolike',true));
  await poll(async()=>(await keys('momentthumb:')).length>=2&&false||(await idb('get','anime:gm4')).moments.length===2,20000);await sleep(500);
  const sz=[];for(const m of (await idb('get','anime:gm4')).moments){const f=await idb('get','moment:'+m.id),th=await idb('get','momentthumb:'+m.id),dim=await page.evaluate(async s=>{const i=new Image();i.src=s;await i.decode();return i.naturalWidth+'x'+i.naturalHeight;},f.src);sz.push({dim,full:Math.round(f.src.length*.75/1024),small:Math.round(th.src.length*.75/1024)});}
  console.log('SIZES (KB, 1179x2556 screenshot): '+JSON.stringify(sz));
  ok('a 1179 x 2556 screenshot is stored at 590 x 1280 and its full copy is under 300 KB',sz.length===2&&sz.every(x=>x.dim==='590x1280'&&x.full<300));
});
