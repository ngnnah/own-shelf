// A shelf on this device (v63, signed in; Firebase faked, fakefirebase.mjs). Every book, text or pages, is read through the second
// Firestore (memoryLocalCache) and kept in the app's own IndexedDB (downloads.js), so one shelf's books can be removed alone.
// The shelf's settings sheet (its title on the shelf page) has "On this device": "8 of 12 chapters on this device · 1.4 MB",
// Download all (one at a time, "Downloading 3 of 12", stops when the connection goes and keeps what came), Remove from this
// device (the account keeps the books), and for a manga shelf an estimated size with a question above 200 MB. A novel shelf (a
// series of text books) none of whose books is on the device gets its first three chapters in the background, once: never a
// manga shelf, not offline, not with the data saver on, not a shelf already read from or removed. A restore file leaves only
// those three on the device, not the whole novel. Settings → Downloads on this device groups a shelf's books in one row.
// A downloaded text book opens offline. (Library search, the Notebook, word lookups, export and the Kindle notebooks read
// books through the same get('doc:'): libsearch.mjs, notebook.mjs, wordcard.mjs, kindle.mjs and the other files cover them.)
// 44 px targets and no sideways scroll at 390 and 320 px.
// Usage: node tests/browser/shelfdownloads.mjs [repo dir]
// Screenshots (when SHOTS_DIR is set): shelf-downloads-sheet-390.png and shelf-downloads-settings-390.png there.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,addMarkdown} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';

const t=await start('shelfdownloads',8250);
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

await t.run(async()=>{
  // ---- the sheet: summary, Download all with progress
  let p=await boot({lat:200});
  await openSheet(p,'sh1');
  ok('the sheet has an "On this device" part, signed in',await vis('#shDev',p)&&/On this device/.test(await text('#shDev .sh-dev-h',p)));
  ok('the summary: none of six chapters yet',(await line(p))==='0 of 6 chapters on this device');
  ok('Remove is off with nothing to remove; Download all is on',(await btn(p,'#shDevRm')).d&&!(await btn(p,'#shDevAll')).d);
  await p.click('#shDevAll');
  ok('Download all: the progress line counts, "Downloading 2 of 6"',await waitProg(p,/^Downloading [2-6] of 6$/));
  ok('the button turns to Stop while it runs, Remove is off',(await btn(p,'#shDevAll')).t==='Stop'&&(await btn(p,'#shDevRm')).d);
  ok('all six come, one at a time: the summary names the size',await waitLine(p,/^6 of 6 chapters on this device · \d+(\.\d)? KB$/,15000));
  ok('the store holds the six; the persistent cache holds none of their chunks',(await dlIds(p))==='L1,L2,L3,L4,L5,L6'&&!(await cached(p)).some(x=>/books\/L\d\/chunks/.test(x)));
  ok('when done the progress line goes and Download all is off',(await prog(p))===''&&(await btn(p,'#shDevAll')).d&&(await btn(p,'#shDevAll')).t==='Download all');
  // ---- Remove from this device
  await p.click('#shDevRm');
  ok('Remove from this device: the six go, the summary says none, a toast says so',await waitLine(p,/^0 of 6 chapters/)&&(await dlIds(p))===''&&/Removed 6 books from this device/.test(await toastText(p)));
  ok('the account keeps them: server books, chunks and shelf entries are all still there',await p.evaluate(()=>{const f=JSON.parse(localStorage.getItem('__fs'));return [1,2,3,4,5,6].every(i=>f['users/u1/books/L'+i]&&f[`users/u1/books/L${i}/chunks/0`]&&f['users/u1/meta/L'+i]);}));
  await closeSheet(p);
  // ---- offline part-way, what is done stays, then finish
  await p.evaluate(()=>localStorage.setItem('__lat','700'));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('.sh-title');await p.click('.sh-title');await p.waitForSelector('#shelfM:not(.hidden)');await sleep(300);
  await p.click('#shDevAll');
  await waitProg(p,/^Downloading 2 of 6$/,15000);
  await p.setOfflineMode(true);
  ok('offline part-way: it stops cleanly and says how far it got',await waitProg(p,/^Stopped: no connection\. [12] of 6 downloaded\.$/,15000));
  const got=(await dlIds(p)).split(',').filter(Boolean).length;
  ok('what was done stays on the device (1 or 2 chapters), the line agrees',got>=1&&got<=2&&await waitLine(p,new RegExp(`^${got} of 6 chapters`)));
  if(shots) await p.screenshot({path:join(shots,'shelf-downloads-sheet-390.png')});   // the real line after the connection went
  ok('the button is Download all again, Remove is on',(await btn(p,'#shDevAll')).t==='Download all'&&!(await btn(p,'#shDevRm')).d);
  await p.setOfflineMode(false);await p.evaluate(()=>localStorage.setItem('__lat','0'));await sleep(300);
  await p.click('#shDevAll');
  ok('on line again it fetches only the rest',await waitLine(p,/^6 of 6 chapters/,15000)&&(await dlIds(p))==='L1,L2,L3,L4,L5,L6');
  ok('and a book of the shelf opens offline from the store (a reload first, then the connection goes)',await (async()=>{
    await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="L3"]');await p.setOfflineMode(true);await sleep(200);
    await p.evaluate(()=>document.querySelector('[data-open="L3"]').click());await t.reader(p);await sleep(200);
    const r=await p.evaluate(()=>/Made-up words for chapter 2/.test(document.querySelector('#reader').textContent));await p.setOfflineMode(false);return r;})());
  // never downloaded, offline: a message, the shelf stays
  await p.evaluate(()=>{document.querySelector('#bHome').click();});await p.waitForSelector('#shelf:not(.hidden)');
  await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onsuccess=()=>{const tx=r.result.transaction(['info','books'],'readwrite');tx.objectStore('info').delete('u1/L4');tx.objectStore('books').delete('u1/L4');tx.oncomplete=()=>{r.result.close();res();};};}));
  await p.setOfflineMode(true);await sleep(200);
  await p.evaluate(()=>document.querySelector('[data-open="L4"]').click());await sleep(900);
  ok('a text book not on the device, offline: a clear message, the shelf stays',/isn’t on this device/.test(await toastText(p))&&await vis('#shelf',p)&&!(await vis('#reader',p)));
  await p.setOfflineMode(false);await sleep(300);

  // ---- a book already in Firebase's store (opened before v63) joins the app's store when opened, with no server read
  p=await boot({cache:['users/u1/books/L2','users/u1/books/L2/chunks/0']});
  const m0=await memReads(p);
  await p.evaluate(()=>document.querySelector('[data-open="L2"]').click());await t.reader(p);
  ok('a text book Firebase already holds: read from there, and from now on counted on this device',(await memReads(p))===m0&&await waitIds(p,'L2'));

  // ---- the text book itself reads through the second Firestore
  await p.evaluate(()=>{document.querySelector('#bHome').click();});await p.waitForSelector('#shelf:not(.hidden)');
  await p.evaluate(()=>document.querySelector('[data-open="L5"]').click());await t.reader(p);
  ok('a text book opened online: second Firestore, the app\'s store, and not Firebase\'s persistent cache',(await memReads(p))>m0&&await waitIds(p,'L2,L5')&&!(await cached(p)).includes('users/u1/books/L5/chunks/0'));
  ok('the text shows',await p.evaluate(()=>/Made-up words for chapter 4/.test(document.querySelector('#reader').textContent)));

  // ---- manga: the estimate and the question
  p=await boot();
  await openSheet(p,'sh2');
  ok('a manga shelf has the same part: 0 of 30',(await line(p))==='0 of 30 chapters on this device');
  await p.click('#shDevAll');
  await p.waitForFunction(()=>!document.querySelector('#confirmM').classList.contains('hidden'),{timeout:8000});
  const q=await p.evaluate(()=>({h:document.querySelector('#cfH').textContent,b:document.querySelector('#cfBody').textContent}));
  ok('Download all on a big manga shelf shows its estimated size and asks first (about 210 MB for 30 chapters of 10 chunks)',/Download 30 chapters\?/.test(q.h)&&/About 2\d\d MB/.test(q.b));
  await p.click('#confirmM [data-cancel]');await sleep(500);
  ok('saying no downloads nothing and the button is Download all again',(await dlIds(p))===''&&(await btn(p,'#shDevAll')).t==='Download all'&&!(await vis('#confirmM',p)));
  await closeSheet(p);
  await openSheet(p,'sh3');
  await p.click('#shDevAll');
  ok('a small manga shelf asks nothing and downloads (3 of 3)',await waitLine(p,/^3 of 3 chapters on this device · /,10000)&&!(await vis('#confirmM',p)));

  // ---- Settings → Downloads on this device groups by shelf
  await closeSheet(p);
  await gotoShelf(p,'sh1');await p.click('.sh-title');await p.waitForSelector('#shelfM:not(.hidden)');await sleep(300);
  await p.click('#shDevAll');await waitLine(p,/^6 of 6/,10000);await closeSheet(p);
  await p.evaluate(()=>document.querySelector('[data-open="L1"]').scrollIntoView());
  await p.goto(t.base,{waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="X1"]');
  await p.evaluate(()=>document.querySelector('[data-open="X1"]').click());await t.reader(p);await sleep(300);
  await p.evaluate(()=>document.querySelector('#bHome').click());await p.waitForSelector('#shelf:not(.hidden)');
  await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');await until(()=>document.querySelector('#dlTotal').textContent!=='');await sleep(300);
  const rows=await p.$$eval('#dlList .dl-row',rs=>rs.map(r=>({t:r.querySelector('b').textContent,s:r.querySelector('small').textContent,shelf:r.dataset.shelf||''})));
  ok('Settings groups a shelf: one row each for The Lantern Road (6 books) and Tiny Manga (3), the loose book on its own',rows.length===3&&rows.some(r=>r.t==='The Lantern Road'&&/^6 books · \d/.test(r.s)&&r.shelf==='sh1')&&rows.some(r=>r.t==='Tiny Manga'&&/^3 books · /.test(r.s))&&rows.some(r=>r.t==='A Loose Book'&&/last read today/.test(r.s)));
  ok('the total counts every book',/^10 chapters on this device · /.test(await text('#dlTotal',p)));
  await p.evaluate(()=>document.querySelector('#sDevice').scrollIntoView({block:'start'}));await sleep(250);
  if(shots) await p.screenshot({path:join(shots,'shelf-downloads-settings-390.png')});
  for(const w of [390,320]){
    await p.setViewport({width:w,height:844,deviceScaleFactor:2});await sleep(300);
    await p.evaluate(()=>document.querySelector('#sDevice').scrollIntoView({block:'start'}));await sleep(200);
    const m=await p.evaluate(()=>({small:[...document.querySelectorAll('#dlList .dl-rm')].filter(b=>{const r=b.getBoundingClientRect();return r.height<43.5||r.width<43.5;}).length,
      over:document.documentElement.scrollWidth>innerWidth+1,dlg:(d=>d.scrollWidth>d.clientWidth+1)(document.querySelector('#setM .dlg')),cut:[...document.querySelectorAll('#dlList .dl-row')].some(r=>r.getBoundingClientRect().right>innerWidth+.5)}));
    ok(`${w} px: Settings rows 44 px, nothing cut off, no sideways scroll`,m.small===0&&!m.over&&!m.dlg&&!m.cut);
  }
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});await sleep(300);
  await p.evaluate(()=>[...document.querySelectorAll('#dlList .dl-row')].find(r=>r.dataset.shelf==='sh1').querySelector('.dl-rm').click());
  await until(()=>document.querySelectorAll('#dlList .dl-row').length===2);
  ok('the shelf row\'s Remove takes all six off, the other rows stay',(await dlIds(p))==='T1,T2,T3,X1');
  await p.click('#setM [data-cancel]');await p.waitForSelector('#setM',{hidden:true});

  // ---- the sheet at 390 and 320
  await openSheet(p,'sh3');
  for(const w of [390,320]){
    await p.setViewport({width:w,height:844,deviceScaleFactor:2});await sleep(300);
    const m=await p.evaluate(()=>({small:[...document.querySelectorAll('#shDev .btn')].filter(b=>{const r=b.getBoundingClientRect();return r.height<43.5||r.width<43.5;}).map(b=>b.textContent),
      over:document.documentElement.scrollWidth>innerWidth+1,dlg:(d=>d.scrollWidth>d.clientWidth+1)(document.querySelector('#shelfM .dlg')),cut:[...document.querySelectorAll('#shDev .btn')].some(b=>b.getBoundingClientRect().right>innerWidth+.5)}));
    ok(`${w} px: the sheet's buttons 44 px, nothing cut off, no sideways scroll`,m.small.length===0&&!m.over&&!m.dlg&&!m.cut);
  }
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});await sleep(300);
  await p.click('#shDevRm');await waitLine(p,/^0 of 3/);await p.click('#shDevAll');await waitLine(p,/^3 of 3/,10000);
  await closeSheet(p);

  // ---- first chapters, on their own
  p=await boot({auto:600});
  ok('a new device: a novel shelf gets its first three chapters on its own, in shelf order',await waitIds(p,'L1,L2,L3',10000));
  await sleep(2500);
  ok('only those three, and no manga shelf, no shelf of articles, no loose book',(await dlIds(p))==='L1,L2,L3');
  await openSheet(p,'sh1');
  ok('the sheet agrees: 3 of 6',(await line(p))==='3 of 6 chapters on this device'||await waitLine(p,/^3 of 6 chapters/));
  await p.click('#shDevRm');await waitLine(p,/^0 of 6/);await closeSheet(p);
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open]');await sleep(3000);
  ok('once: after Remove, a restart brings nothing back',(await dlIds(p))==='');
  await trigger(p);await sleep(4500);
  ok('and coming back on screen does not either',(await dlIds(p))==='');

  p=await boot();
  await p.setOfflineMode(true);await sleep(200);
  await trigger(p);await sleep(4500);
  ok('offline: nothing',(await dlIds(p))==='');
  await p.setOfflineMode(false);
  await p.evaluate(()=>Object.defineProperty(navigator,'connection',{get:()=>({saveData:true}),configurable:true}));
  await trigger(p);await sleep(4500);
  ok('with the browser\'s data saver on: nothing',(await dlIds(p))==='');
  await p.evaluate(()=>Object.defineProperty(navigator,'connection',{get:()=>({saveData:false}),configurable:true}));
  await trigger(p);
  ok('data saver off and on line: the first three come',await waitIds(p,'L1,L2,L3',12000));

  p=await boot();
  await p.evaluate(()=>document.querySelector('[data-open="L6"]').click());await t.reader(p);await waitIds(p,'L6');
  await p.evaluate(()=>{document.querySelector('#bHome').click();});await p.waitForSelector('#shelf:not(.hidden)');
  await trigger(p);await sleep(4500);
  ok('a shelf already read from on this device is left alone (only the opened chapter is there)',(await dlIds(p))==='L6');

  // ---- a restore file leaves only the first three on the device
  p=await boot({auto:900});
  const ch=n=>({meta:{id:'I'+n},doc:{id:'I'+n,title:`Paper Moon · ${n}. Part`,author:'',written:'',source:'',added:T0+500+n,words:600,sections:[{i:0,heading:null,subs:[],words:600,title:'One',auto:true}],secLevel:1,notes:[],thanks:'',
    blocks:[{id:'b0',sec:0,t:'p',text:page0(n,6),marks:[],fns:[]}]},state:{hl:[],pos:0,maxP:0,done:[],shelf:'imp'}});
  const f=join(t.tmp,'moon.json');writeFileSync(f,JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),shelves:[{id:'imp',name:'Paper Moon'}],books:Array.from({length:8},(_,i)=>ch(i+1))}));
  await p.evaluate(()=>{window.__memWrites=0;});
  await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');
  await (await p.$('#restoreFile')).uploadFile(f);
  await restored(p);
  ok('the restore went up through the second Firestore (8 books)',(await p.evaluate(()=>window.__memWrites))>=8&&await p.evaluate(()=>{const f=JSON.parse(localStorage.getItem('__fs'));return [1,2,3,4,5,6,7,8].every(n=>f[`users/u1/books/I${n}/chunks/0`]&&f['users/u1/books/I'+n]);}));
  ok('and none of the 8 chapters entered Firebase\'s persistent cache',!(await cached(p)).some(x=>/books\/I\d\/chunks/.test(x)));
  await p.keyboard.press('Escape');
  const mine=async()=>((await dlIds(p)).split(',').filter(x=>x[0]==='I').join());
  ok('after a while exactly the first three restored chapters are on the device (the other novel\'s own first three too, the rest of the library none)',await (async()=>{for(const end=Date.now()+15000;Date.now()<end;await sleep(200)) if(await mine()==='I1,I2,I3') break;await sleep(2000);return await mine()==='I1,I2,I3'&&(await dlIds(p))==='I1,I2,I3,L1,L2,L3';})());
  ok('every chapter still opens (the fourth is fetched when opened)',await (async()=>{await p.goto(t.base+'?shelf=imp',{waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="I4"]');
    await p.evaluate(()=>document.querySelector('[data-open="I4"]').click());await t.reader(p);return p.evaluate(()=>/Made-up words for chapter 4/.test(document.querySelector('#reader').textContent));})());
  // the second Firestore refusing a write: the book is written the normal way, so nothing is lost
  await p.evaluate(()=>{localStorage.setItem('__memwritefail','1');});
  const g1=join(t.tmp,'sun.json');writeFileSync(g1,JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),books:[{meta:{id:'S1'},doc:{...ch(1).doc,id:'S1',title:'Sun Book'},state:{hl:[],pos:0,maxP:0,done:[]}}]}));
  await p.evaluate(()=>document.querySelector('#bHome').click());await p.waitForSelector('#shelf:not(.hidden)');
  await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');
  await (await p.$('#restoreFile')).uploadFile(g1);
  await restored(p);
  ok('second Firestore failing: the book is still saved, the normal way',await p.evaluate(()=>{const f=JSON.parse(localStorage.getItem('__fs'));return !!f['users/u1/books/S1/chunks/0'];})&&(await cached(p)).includes('users/u1/books/S1/chunks/0'));

  // ---- a paste, a link, an edit: the normal write, never through the second Firestore (v63): with its server never answering, the
  // book is still saved (the persistent cache keeps it and would sync it later), the add does not wait, and it opens after the page closes
  p=await boot();
  await p.evaluate(()=>{localStorage.setItem('__memhang','1');window.__memWrites=0;});
  await addMarkdown(t,'typed.md','# Typed Here\n\nBy Sam Tester\n\n'+'Words typed by hand and nowhere else. '.repeat(20)+'\n','Typed Here');
  ok('adding a book while the second Firestore never answers: saved at once, nothing sent through it, its chunks in Firebase\'s persistent cache',(await p.evaluate(()=>window.__memWrites))===0&&(await cached(p)).some(x=>/books\/[^/]+\/chunks\/0$/.test(x)&&!/\/(L|M|T|A|X)\d+\//.test(x)));
  await p.evaluate(()=>document.querySelector('#bHome').click());await p.waitForSelector('#shelf:not(.hidden)');
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');
  ok('after the page is closed and opened again the book is there and opens',await (async()=>{await p.waitForFunction(()=>[...document.querySelectorAll('.cover[data-open]')].some(e=>/Typed Here/.test(e.textContent)||/Typed Here/.test(e.getAttribute('aria-label')||'')),{timeout:8000}).catch(()=>{});
    const id=await p.evaluate(()=>{const e=[...document.querySelectorAll('[data-open]')].find(e=>/Typed Here/.test(e.textContent+(e.getAttribute('aria-label')||'')));return e&&e.dataset.open;});if(!id) return false;
    await p.evaluate(id=>document.querySelector(`[data-open="${id}"]`).click(),id);await t.reader(p);return p.evaluate(()=>/Words typed by hand/.test(document.querySelector('#reader').textContent));})());
});
