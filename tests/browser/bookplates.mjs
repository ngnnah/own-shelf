// Bookplates: Settings → Bookplates (add, reorder, remove with Undo, the limits), one record per plate ("plate:<id>" next to
// settings:app's list), the move from plates stored inline, and the shelf's footer (one plate a day).
// Usage: node tests/browser/bookplates.mjs [repo dir]
// Every picture is drawn on a canvas here (the repo is public; the real plates are Nhat's family and never go in it).
// Screenshots of the footer and Settings, light and dark, at 390 and 1280 px, go to tests/browser/out/bookplates/.
import {start,enterLocalMode,addMarkdown,sleep,waitForFile,readSettings,dayKey} from './lib.mjs';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const t=await start('bookplates',8171);
const {page,ok,vis,text,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','bookplates');mkdirSync(shots,{recursive:true});
await page.setBypassServiceWorker(true);
await page.setRequestInterception(true);
page.on('request',req=>['api.datamuse.com','en.wiktionary.org','en.wikipedia.org'].includes(new URL(req.url()).hostname)?req.abort('internetdisconnected'):req.continue());
// The date can be moved by whole days: localStorage "t-shift" (days) is added to Date.now() and new Date() on every load.
await page.evaluateOnNewDocument(()=>{
  const D=Date,sh=()=>Number(localStorage.getItem('t-shift')||0)*864e5;
  class F extends D{constructor(...a){a.length?super(...a):super(D.now()+sh());} static now(){return D.now()+sh();}}
  window.Date=F;
});

/* ---------- pictures: a drawn plate (smooth, small) or noise (big once compressed) ---------- */
let pic=0;
async function draw(name,{w=900,h=1200,noise=0}={}){
  const b64=await page.evaluate((w,h,noise,k)=>{
    const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
    if(noise){for(let y=0;y<h;y+=noise)for(let x=0;x<w;x+=noise){g.fillStyle=`rgb(${Math.random()*255|0},${Math.random()*255|0},${Math.random()*255|0})`;g.fillRect(x,y,noise,noise);}}
    else{g.fillStyle=`hsl(${k*47},35%,85%)`;g.fillRect(0,0,w,h);g.strokeStyle=`hsl(${k*47},45%,30%)`;g.lineWidth=14;g.strokeRect(40,40,w-80,h-80);
      g.fillStyle=`hsl(${k*47},45%,30%)`;g.beginPath();g.arc(w/2,h/2,Math.min(w,h)/4,0,7);g.fill();g.font='bold 90px serif';g.textAlign='center';g.fillText('Ex libris '+k,w/2,h-120);}
    return c.toDataURL('image/png').split(',')[1];
  },w,h,noise,++pic);
  const f=join(t.tmp,name+'.png');writeFileSync(f,Buffer.from(b64,'base64'));return f;
}
const upload=async f=>{await (await page.$('#bpFile')).uploadFile(f);};

/* ---------- helpers ---------- */
const shown=sel=>page.waitForSelector(sel+':not(.hidden)',{timeout:8000});
const toast=()=>text('#toast');
const toastIs=re=>until(s=>new RegExp(s).test(document.querySelector('#toast').textContent),re.source);
const plates=async()=>((await readSettings(page))||{}).bookplates||[];   // the list: [{id, added}]
const idb=(op,k,v)=>page.evaluate((op,k,v)=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const tx=r.result.transaction('kv',op==='get'?'readonly':'readwrite'),s=tx.objectStore('kv'),q=op==='get'?s.get(k):op==='put'?s.put(v,k):s.delete(k);
    tx.oncomplete=()=>{r.result.close();res(q.result);};tx.onerror=()=>rej(tx.error);};}),op,k,v);
const rec=id=>idb('get','plate:'+id);                       // one plate's record: {id, src}
const srcs=async()=>Promise.all((await plates()).map(async p=>((await rec(p.id))||{}).src));
async function plateKeys(){return page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').getAllKeys();q.onsuccess=()=>{r.result.close();res(q.result.filter(k=>k.startsWith('plate:')));};};}));}
async function settle(n){for(let i=0;i<50;i++){if((await plates()).length===n)return;await sleep(100);}}
const ids=async()=>(await plates()).map(p=>p.id);
async function openSettings(){await page.evaluate(()=>{for(const m of document.querySelectorAll('.modal:not(.hidden)'))m.classList.add('hidden');});if(!(await vis('#shelf'))){await page.click('#bHome');await shown('#shelf');}await page.click('#setBtn');await shown('#setM');}
const closeSettings=async()=>{await page.$eval('#setM [data-cancel]',e=>e.click());await until(()=>document.querySelector('#setM').classList.contains('hidden'));};
const listed=()=>page.$$eval('#bpList .bpl-i',l=>l.map(e=>e.dataset.id));
const info=()=>text('#bpInfo');
const addPlate=async f=>{const n=(await plates()).length;await upload(f);await settle(n+1);};
const footSrc=()=>page.$eval('#plateFoot img',i=>i.src).catch(()=>null);
const footer=()=>page.waitForSelector('#plateFoot:not(.hidden) img',{timeout:8000}).catch(()=>null); // the plates load after the shelf shows
async function shift(days){await page.evaluate(d=>localStorage.setItem('t-shift',d),days);await page.reload({waitUntil:'networkidle0'});await shown('#shelf');await footer();}
const NOISE=7.5; // size in px of the random colour cells that make a picture compress to about 285 KB at 700 px
const clk=sel=>page.$eval(sel,e=>e.click());
const wide=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1||document.body.scrollWidth>innerWidth+1);

await t.run(async()=>{
  await enterLocalMode(t);
  await addMarkdown(t,'one.md','# The First Book\n\n'+'Plain words for a plain test book on the shelf. '.repeat(10),'The First Book');
  await addMarkdown(t,'two.md','# The Second Book\n\n'+'Plain words for a plain test book on the shelf. '.repeat(10),'The Second Book');
  await page.click('#bHome');await shown('#shelf');

  /* ---------- none yet ---------- */
  ok('no plates: no footer',!(await vis('#plateFoot'))&&(await page.$eval('#plateFoot',e=>e.innerHTML))==='');
  await openSettings();
  ok('Settings lists no plates, shows an Add tile and 0 of 6 · 0 KB, each up to 700 KB',(await listed()).length===0&&await vis('#bpAdd')&&/^0 of 6 · 0 KB, each up to 700 KB/.test(await info()));

  /* ---------- add ---------- */
  await addPlate(await draw('big',{w:1400,h:1900}));
  let l=await plates();
  const r0=await rec(l[0].id);
  ok('adding writes the picture as its own record {id, src} and only {id, added} in settings:app',l.length===1&&Object.keys(l[0]).sort().join()==='added,id'&&l[0].id&&l[0].added>0&&r0&&Object.keys(r0).sort().join()==='id,src'&&r0.id===l[0].id&&/^data:image\/jpeg;base64,/.test(r0.src));
  const dim=await page.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r([i.width,i.height]);i.src=src;}),r0.src);
  ok('the picture is shrunk to 700 px on its long side',Math.max(...dim)===700&&Math.min(...dim)===Math.round(700*1400/1900));
  ok('a toast says it was added and the list and total show it',await toastIs(/Bookplate added/)&&(await listed()).length===1&&/^1 of 6 · \d+ KB, each up to 700 KB/.test(await info()));
  ok('Settings still holds its other fields (no extra keys)',Object.keys(await readSettings(page)).join()==='bookplates');
  for(let i=0;i<4;i++) await addPlate(await draw('p'+i));
  l=await plates();
  ok('five plates in order added',l.length===5&&l.every((p,i)=>!i||p.added>=l[i-1].added)&&(await listed()).join()===l.map(p=>p.id).join());
  await addPlate(await draw('p5'));
  ok('the sixth fills the list: no Add tile, 6 of 6',(await plates()).length===6&&!(await page.$('#bpAdd'))&&/^6 of 6/.test(await info()));

  /* ---------- the limits ---------- */
  const before=JSON.stringify(await readSettings(page));
  await upload(await draw('seventh'));
  ok('a seventh: a toast says why, nothing is written',await toastIs(/Only 6 bookplates\. Remove one first/)&&(await sleep(300),JSON.stringify(await readSettings(page)))===before);
  ok('six plates: settings:app stays tiny (no pictures in it) and six records exist',JSON.stringify(await readSettings(page)).length<1024&&(await plateKeys()).length===6);

  /* ---------- reorder ---------- */
  l=await ids();
  await page.click(`#bpList [data-id="${l[2]}"] [data-a="up"]`);await until(()=>true);
  for(let i=0;i<50&&(await ids())[1]!==l[2];i++) await sleep(100);
  const o=await ids();
  ok('← moves a plate earlier',o.join()===[l[0],l[2],l[1],...l.slice(3)].join()&&(await listed()).join()===o.join());
  ok('the first plate\'s ← and the last one\'s → are disabled',await page.$eval('#bpList .bpl-i:first-child [data-a="up"]',b=>b.disabled)&&await page.$eval('#bpList .bpl-i:last-child [data-a="down"]',b=>b.disabled));
  await page.click(`#bpList [data-id="${o[0]}"] [data-a="down"]`);
  for(let i=0;i<50&&(await ids())[0]!==o[1];i++) await sleep(100);
  ok('→ moves a plate later',(await ids()).join()===[o[1],o[0],...o.slice(2)].join());

  /* ---------- remove and Undo ---------- */
  l=await ids();const gone=l[3];
  await page.click(`#bpList [data-id="${gone}"] [data-a="rm"]`);await settle(5);
  ok('Remove: no second tap; the toast says Moved to Trash with Undo',(await ids()).length===5&&!(await ids()).includes(gone)&&await toastIs(/Moved to Trash/)&&await vis('#toast button'));
  ok('the Add tile is back',!!(await page.$('#bpAdd')));
  await page.click('#toast button');await settle(6);
  ok('Undo puts it back in its place',(await ids()).join()===l.join()&&(await listed()).join()===l.join());
  await page.click(`#bpList [data-id="${gone}"] [data-a="rm"]`);await settle(5);
  await page.click('#trashBtn');await shown('#trashM');await until(()=>!document.querySelector('#trashList').textContent.includes('Opening'));
  const row=await page.$$eval('#trashList .tr-row',rs=>rs.map(r=>({what:r.querySelector('.sec b').textContent,img:!!r.querySelector('img.tr-plate')})));
  ok('the Trash shows it as a Bookplate with its picture, and nothing else',row.length===1&&row[0].what==='Bookplate'&&row[0].img);
  await page.click('#trashList [data-a="restore"]');await settle(6);
  ok('Restore in the Trash puts it back in its place',(await ids()).join()===l.join());
  await page.click('#trashM [data-cancel]');await until(()=>document.querySelector('#trashM').classList.contains('hidden'));
  // restoring past the limit is refused
  await openSettings();
  await page.click(`#bpList [data-id="${gone}"] [data-a="rm"]`);await settle(5);
  await addPlate(await draw('filler'));
  await page.click('#trashBtn');await shown('#trashM');await until(()=>!document.querySelector('#trashList').textContent.includes('Opening'));
  await page.click('#trashList [data-a="restore"]');
  ok('restoring into a full list says why and writes nothing',await toastIs(/Can’t restore: there are already 6 bookplates/)&&(await plates()).length===6&&!(await ids()).includes(gone));
  await page.click('#trashM [data-cancel]');await until(()=>document.querySelector('#trashM').classList.contains('hidden'));

  /* ---------- six big plates: Nhat's fine engravings come to about 285 KB each as data URLs ---------- */
  await openSettings();
  for(const id of await ids()) await page.click(`#bpList [data-id="${id}"] [data-a="rm"]`),await sleep(150);
  await settle(0);
  for(let i=0;i<6;i++) await addPlate(await draw('big'+i,{w:1400,h:1400,noise:NOISE}));
  const bigL=await plates(),bigS=await srcs(),sizes=bigS.map(x=>x.length);
  console.log('six big plates, data URL KB each:',sizes.map(n=>Math.round(n/1024)).join(' '),'in all',Math.round(sizes.reduce((a,n)=>a+n,0)/1024));
  ok('six plates of about 285 KB each are all saved (past the old 600 KB in all, even past 1 MiB)',bigL.length===6&&sizes.every(n=>n>200*1024&&n<400*1024)&&sizes.reduce((a,n)=>a+n,0)>1024*1024);
  ok('each picture is its own record under the per-plate limit; settings:app stays a small list',(await plateKeys()).length>=6&&bigL.every((p,i)=>Object.keys(p).sort().join()==='added,id')&&sizes.every(n=>n<=700*1024)&&JSON.stringify(await readSettings(page)).length<1024);
  ok('Settings lists all six pictures, 6 of 6, no Add tile',(await listed()).length===6&&(await page.$$('#bpList img')).length===6&&!(await page.$('#bpAdd'))&&/^6 of 6 · 1\d\d\d KB, each up to 700 KB/.test(await info()));
  const keys6=(await plateKeys()).length,set6=JSON.stringify(await readSettings(page));
  await upload(await draw('seventh-big',{w:1400,h:1400,noise:NOISE}));
  ok('a seventh big one: the toast says only 6, nothing is written (no new record, same list)',await toastIs(/Only 6 bookplates\. Remove one first/)&&(await sleep(300),(await plateKeys()).length)===keys6&&JSON.stringify(await readSettings(page))===set6);
  await closeSettings();
  const seen=[];
  for(let d=0;d<6;d++){await shift(d);const i=await page.$$eval('#plateFoot .bp-dots i',x=>x.findIndex(y=>y.classList.contains('on')));seen.push(i);
    if((await footSrc())!==bigS[i]){seen.push('wrong');break;}}
  ok('the footer shows each big plate on its day, all six, from the records',seen.length===6&&!seen.includes('wrong')&&new Set(seen).size===6);
  await shift(0);
  await openSettings();
  for(const id of await ids()) await page.click(`#bpList [data-id="${id}"] [data-a="rm"]`),await sleep(150);
  await settle(0);
  /* Trash: Remove keeps the record; Delete forever and Empty Trash remove it */
  const inTrash=async()=>{await page.click('#trashBtn');await shown('#trashM');await until(()=>!document.querySelector('#trashList').textContent.includes('Opening'));};
  const leaveTrash=async()=>{await page.click('#trashM [data-cancel]');await until(()=>document.querySelector('#trashM').classList.contains('hidden'));};
  ok('Remove leaves each picture\'s record in place (the Trash entry has no picture in it)',(await plateKeys()).length===keys6&&await (async()=>{const t=await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').getAll();q.onsuccess=()=>{r.result.close();res(q.result.filter(e=>e&&e.kind==='bookplate'));};};}));return t.length>=6&&t.every(e=>!('src' in e.plate));})());
  await inTrash();
  const rows0=(await page.$$('#trashList .tr-row')).length;
  const fid=await page.$eval('#trashList .tr-row:first-child',r=>r.dataset.id);
  const fplate=await page.evaluate(id=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').get('trash:'+id);q.onsuccess=()=>{r.result.close();res(q.result.plate.id);};};}),fid);
  ok('before Delete forever the plate has its record',!!(await rec(fplate)));
  await page.click('#trashList .tr-row:first-child [data-a="forget"]');await page.click('#trashList .tr-row:first-child [data-a="forget"]');
  await until(n=>document.querySelectorAll('#trashList .tr-row').length===n,rows0-1);
  for(let i=0;i<30&&await rec(fplate);i++) await sleep(100);
  ok('Delete forever removes the plate\'s record, and only that one',!(await rec(fplate))&&(await plateKeys()).length===keys6-1);
  await page.click('#trashEmpty');await page.waitForSelector('#confirmM:not(.hidden)');await page.type('#cfInput','yes');await page.click('#cfGo');
  for(let i=0;i<50&&(await plateKeys()).length;i++) await sleep(100);
  ok('Empty Trash removes the remaining plates\' records',(await plateKeys()).length===0);
  await leaveTrash();

  /* ---------- six plates for the rest ---------- */
  for(let i=0;i<6;i++) await addPlate(await draw('q'+i));
  l=await plates();const L=await srcs();
  await closeSettings();

  /* ---------- the footer ---------- */
  ok('plates: the footer shows under the shelf with a rule, one plate, six dots and the caption',await vis('#plateFoot')&&(await page.$$('#plateFoot .bp img')).length===1&&(await page.$$('#plateFoot .bp-dots i')).length===6&&(await page.$$('#plateFoot .bp-dots i.on')).length===1&&await page.$('#plateFoot .bp-rule b')&&(await text('#plateFoot .bp-cap'))==='Ex libris · today’s plate, a new one each day');
  ok('it comes after the last shelf',await page.evaluate(()=>{const f=document.querySelector('#plateFoot').getBoundingClientRect().top,b=document.querySelector('#shelfBody').getBoundingClientRect().bottom;return f>=b;}));
  ok('it is centred',await page.evaluate(()=>{const r=document.querySelector('#plateFoot .bp').getBoundingClientRect();return Math.abs((r.left+r.right)/2-innerWidth/2)<2;}));
  const todayIdx=await page.$$eval('#plateFoot .bp-dots i',d=>d.findIndex(x=>x.classList.contains('on')));
  ok('the plate shown is the one the dots mark',(await footSrc())===L[todayIdx]);
  // the daily change: the next days show the next plates, cycling
  const seq=[todayIdx];
  for(let d=1;d<=7;d++){await shift(d);seq.push(await page.$$eval('#plateFoot .bp-dots i',x=>x.findIndex(y=>y.classList.contains('on'))));}
  ok('each day the next plate in order, then round to the first',seq.every((v,i)=>!i||v===(seq[i-1]+1)%6));
  const src7=await footSrc();
  ok('the plate shown follows the dots',src7===L[seq[7]]);
  await page.reload({waitUntil:'networkidle0'});await shown('#shelf');await footer();
  ok('the same day, after a reload: the same plate',(await footSrc())===src7);
  await shift(0);
  ok('back to today: today\'s plate',await page.$$eval('#plateFoot .bp-dots i',x=>x.findIndex(y=>y.classList.contains('on')))===todayIdx);

  /* ---------- not in the reader ---------- */
  await page.click('.cover[aria-label^="The First Book"]');await t.reader();
  ok('the reader has no footer',await page.$eval('#plateFoot',e=>e.offsetParent===null));
  await page.click('#bHome');await shown('#shelf');

  /* ---------- Settings Save keeps the plates; the study log's daily save too ---------- */
  await openSettings();
  await page.$eval('#sMeanings [data-c="sky"]',e=>{e.value='Needs a second look';});
  await page.click('#sSave');await until(()=>document.querySelector('#setM').classList.contains('hidden'));
  let s;for(let i=0;i<50;i++){s=await readSettings(page);if(s.meanings)break;await sleep(100);}
  ok('Save rewrites the whole record and keeps the plates',s.meanings&&s.meanings.sky==='Needs a second look'&&s.bookplates.length===6&&s.bookplates.every(p=>Object.keys(p).sort().join()==='added,id')&&(await rec(s.bookplates[0].id)).src===L[0]);
  const now=Date.now();
  await page.evaluate(now=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),st=tx.objectStore('kv');
    for(const [id,term] of [['wa','abate'],['wb','bucolic']]) st.put({id,term,def:'',pos:'',defSource:'',examples:[{text:`A ${term} here.`,s:2,e:2+term.length,bookId:'b1',pid:'p1',ws:0,we:0,title:'Word Book',at:now}],added:1,srs:{due:now-6e4,interval:3,ease:2.5,reps:2,lapses:0,seen:2}},'word:'+id);
    tx.oncomplete=()=>{r.result.close();res();};tx.onerror=()=>rej(tx.error);};}),now);
  await page.reload({waitUntil:'networkidle0'});await shown('#shelf');
  await page.click('#nbBtn');await shown('#notebook');
  if(await page.$eval('#nbTabWd',e=>e.getAttribute('aria-selected'))!=='true') await page.click('#nbTabWd');
  await until(()=>!document.querySelector('#wdList').textContent.includes('Gathering'));
  await page.click('#wdStudy');await shown('#study');await until(()=>!document.querySelector('#syCard').textContent.includes('Gathering'));
  await page.keyboard.press('Space');await sleep(50);await page.keyboard.press('2');await sleep(200);
  await page.click('#syBack');await shown('#shelf');
  let log;for(let i=0;i<50;i++){s=await readSettings(page);log=(s.studyLog||{})[dayKey()];if(log)break;await sleep(100);}
  ok('Study\'s daily save writes the log and keeps the plates and meanings',log&&log.reviews===1&&s.bookplates.length===6&&(await rec(s.bookplates[5].id)).src===L[5]&&s.meanings.sky==='Needs a second look');
  console.log('settings:app with 6 plates and a study log:',JSON.stringify(s).length,'bytes');

  /* ---------- backup round trip ---------- */
  await openSettings();
  await page.click('#backupBtn');
  const bk=await waitForFile(t.dl,/own-shelf-backup.*\.json$/);
  const data=bk&&JSON.parse(readFileSync(join(t.dl,bk),'utf8'));
  ok('the backup carries the plates with their pictures, in the same file format as before',!!data&&data.bookplates&&data.bookplates.length===6&&data.bookplates[2].src===L[2]&&data.bookplates[2].id===l[2].id&&Object.keys(data.bookplates[2]).sort().join()==='added,id,src');
  const trashN=async()=>{await openSettings();await page.click('#trashBtn');await shown('#trashM');await until(()=>!document.querySelector('#trashList').textContent.includes('Opening'));const n=(await page.$$('#trashList .tr-row')).length;await page.click('#trashM [data-cancel]');await until(()=>document.querySelector('#trashM').classList.contains('hidden'));return n;};
  const trash0=await trashN();
  await openSettings();
  const keep=l.slice(0,2).map(p=>p.id),dropped=l.slice(2).map(p=>p.id);
  for(const id of dropped) await page.click(`#bpList [data-id="${id}"] [data-a="rm"]`),await sleep(150);
  await settle(2);
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));
  await settle(6);
  ok('restore merges by id: the four missing plates return after the two kept, none doubled',(await ids()).join()===[...keep,...dropped].join()&&await toastIs(/Restored 4 bookplates/));
  ok('the restored plates leave the Trash',await trashN()===trash0);
  await openSettings();
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));
  ok('restoring the same backup again adds nothing',await toastIs(/already here/)&&(await plates()).length===6);
  await page.reload({waitUntil:'networkidle0'});await shown('#shelf');await footer();
  ok('after a reload the plates and the footer are still there',(await plates()).length===6&&await vis('#plateFoot'));
  // a backup with no plates leaves the plates alone; an older backup has none
  delete data.bookplates;writeFileSync(join(t.dl,'old.json'),JSON.stringify(data));
  await openSettings();await (await page.$('#restoreFile')).uploadFile(join(t.dl,'old.json'));await sleep(500);
  ok('a backup without plates leaves them alone',(await plates()).length===6);
  await closeSettings();

  /* ---------- plates stored inline (an older version, or an older backup's settings) move to their own records ---------- */
  const jpeg=(k)=>page.evaluate(k=>{const c=document.createElement('canvas');c.width=300;c.height=400;const g=c.getContext('2d');g.fillStyle=`hsl(${k*60},40%,80%)`;g.fillRect(0,0,300,400);g.fillStyle=`hsl(${k*60},50%,30%)`;g.fillRect(60,80,180,240);return c.toDataURL('image/jpeg',.8);},k);
  const old3=[];for(let k=1;k<=3;k++) old3.push({id:'old'+k,src:await jpeg(k),added:k});
  const settingsNow=await readSettings(page);
  for(const key of await plateKeys()) await idb('del',key);
  await idb('put','settings:app',{...settingsNow,bookplates:old3});
  await page.reload({waitUntil:'networkidle0'});await shown('#shelf');await footer();
  let mv;for(let i=0;i<50;i++){mv=await readSettings(page);if(mv.bookplates.every(p=>!('src' in p)))break;await sleep(100);}
  ok('the move: the list keeps its ids and order and loses the pictures, which are now their own records',mv.bookplates.map(p=>p.id).join()==='old1,old2,old3'&&mv.bookplates.every(p=>Object.keys(p).sort().join()==='added,id')&&(await Promise.all(old3.map(async p=>((await rec(p.id))||{}).src===p.src))).every(Boolean)&&mv.workerUrl===settingsNow.workerUrl);
  ok('and the footer shows one of them with three dots',await vis('#plateFoot')&&(await page.$$('#plateFoot .bp-dots i')).length===3&&old3.some(p=>p.src===null)===false);
  const firstSrc=await footSrc();ok('the plate shown is one of the three',old3.some(p=>p.src===firstSrc));
  // interrupted: the pictures were written but the list is still inline, and one picture is missing. A reload finishes it.
  await idb('del','plate:old2');
  await idb('put','settings:app',{...mv,bookplates:old3});
  await page.reload({waitUntil:'networkidle0'});await shown('#shelf');await footer();
  for(let i=0;i<50;i++){mv=await readSettings(page);if(mv.bookplates.every(p=>!('src' in p)))break;await sleep(100);}
  ok('an interrupted move finishes on the next load: nothing lost, nothing doubled',mv.bookplates.map(p=>p.id).join()==='old1,old2,old3'&&(await plateKeys()).length===3&&((await rec('old2'))||{}).src===old3[1].src);
  // a Trash entry from before (the picture inside it, no record) restores and writes the record
  const legacy={id:'tlegacy',kind:'bookplate',deletedAt:Date.now(),title:'Bookplate',plate:{id:'oldT',src:await jpeg(5),added:9},at:1};
  await idb('put','trash:tlegacy',legacy);
  await openSettings();await inTrash();
  await page.click('#trashList [data-a="restore"]');await settle(4);
  ok('an older Trash entry restores into its place and its picture gets a record',(await ids()).join()==='old1,oldT,old2,old3'&&((await rec('oldT'))||{}).src===legacy.plate.src);
  await leaveTrash();await closeSettings();

  /* ---------- Looks, day and night, sideways scroll ---------- */
  const looks=await (async()=>{await openSettings();const v=await page.$$eval('#sLook .lk',e=>e.map(x=>x.dataset.look));await closeSettings();return v;})();
  const setLook=async v=>{await openSettings();await clk(`#sLook .lk[data-look="${v}"]`);await closeSettings();};
  const theme=async m=>page.evaluate(m=>document.documentElement.setAttribute('data-theme',m),m);
  const phone=w=>page.setViewport({width:w,height:780,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  let sideways=[],hides=[];
  for(const look of looks){
    await setLook(look);
    for(const mode of ['light','dark']){
      await theme(mode);
      for(const w of [375,320]){
        await phone(w);await sleep(200);
        if(await wide()) sideways.push(`${look} ${mode} ${w} shelf`);
        const bad=await page.evaluate(()=>{const f=document.querySelector('#plateFoot .bp').getBoundingClientRect();return f.left<0||f.right>innerWidth;});
        if(bad) hides.push(`${look} ${mode} ${w}`);
        await clk('#setBtn');await shown('#setM');await sleep(200);
        if(await wide()) sideways.push(`${look} ${mode} ${w} settings`);
        const sb=await page.$eval('#bpList',e=>[...e.querySelectorAll('.bpl-i,.bpl-add')].some(x=>{const r=x.getBoundingClientRect(),d=e.closest('.dlg').getBoundingClientRect();return r.right>d.right+1;}));
        if(sb) sideways.push(`${look} ${mode} ${w} plate list`);
        await closeSettings();
      }
    }
  }
  ok(`no sideways scroll at 375 and 320 px in every Look (${looks.join(', ')}), day and night`,!sideways.length);
  if(sideways.length) console.log(sideways.join('\n'));
  ok('the footer plate stays inside the screen in every Look',!hides.length);
  const night=await (async()=>{await setLook('leather');await theme('dark');const c=await page.$eval('#plateFoot .bp',e=>getComputedStyle(e).backgroundColor);await theme('light');return c;})();
  ok('night: the plate sits on a parchment card (not a bright white one)',night!=='rgb(251, 248, 240)');

  /* ---------- screenshots ---------- */
  await setLook('leather');
  const shotFoot=async(label)=>{
    await page.evaluate(()=>document.querySelector('#plateFoot').scrollIntoView({block:'end'}));await sleep(300);
    await page.screenshot({path:join(shots,`footer-${label}.png`)});
  };
  const shotSet=async(label)=>{await page.click('#setBtn');await shown('#setM');await page.$eval('#bpList',e=>e.scrollIntoView({block:'center'}));await sleep(300);await page.screenshot({path:join(shots,`settings-${label}.png`)});await closeSettings();};
  for(const [w,h] of [[390,844],[1280,900]]){
    await page.setViewport({width:w,height:h,deviceScaleFactor:2});
    for(const m of ['light','dark']){await theme(m);await shotFoot(`${m==='light'?'day':'night'}-${w}`);await shotSet(`${m==='light'?'day':'night'}-${w}`);}
  }
  await theme('light');
  console.log('screenshots:',shots);
});
