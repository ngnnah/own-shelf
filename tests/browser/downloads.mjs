// Downloads on this device (signed in; Firebase faked, fakefirebase.mjs). A book of pages (a manga chapter: its blocks are
// all pictures, its header says no words) is read around Firebase's persistent store, by a second Firestore that keeps
// nothing, and kept in the app's own IndexedDB database (downloads.js): the first open saves it there and not in the
// persistent cache; the next opens from there, also offline; Settings → Downloads on this device lists it with its size and
// when it was last read, and Remove takes it off (it downloads again when opened online; opened offline it says it was
// removed from this device). The cleanup (at start and when the app comes back on screen, at most once an hour) removes a
// chapter that is finished and not opened for the chosen days, keeps an unfinished one and a recent one, and does nothing on
// Never. Text books, and a book already in the persistent cache, read as before. If the second Firestore fails the book still
// opens. Local mode (not signed in) never removes anything. Remove downloaded books empties the app's store too.
// 44 px targets and no sideways scroll at 320 and 390 px. The choice is a device preference, never written to the account.
// Usage: node tests/browser/downloads.mjs [repo dir]
// Screenshots (when SHOTS_DIR is set): downloads-*.png there.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep} from './lib.mjs';
import {cloud as cloudIn,FAKE,SDK} from './fakefirebase.mjs';

const t=await start('downloads',8240);
const {ok,must,vis,text,until}=t;
const shots=process.env.SHOTS_DIR;
const DAY=864e5;

// pages drawn on a canvas, never a real picture
const draw=n=>t.page.evaluate(n=>{const c=document.createElement('canvas');c.width=780;c.height=1170;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,780,1170);
  g.fillStyle=['#3E7CC9','#2FBF8A','#F2668A','#E8A33D','#7A5BC7','#2B8C9E'][n%6];g.fillRect(60,70,660,400);g.fillStyle='#ddd';g.fillRect(60,520,310,280);g.fillRect(410,520,310,280);
  g.fillStyle='#222';g.font='bold 300px sans-serif';g.textAlign='center';g.fillText(String(n+1),390,1050);return c.toDataURL('image/jpeg',.7);},n);
const imgs=await Promise.all([0,1,2,3,4,5].map(draw));
const T0=1700000000000;
// The account's documents, as the fake's server holds them: users/u1/…
const chapters=[
  {id:'ch1',title:'Test Manga · 1. One',pages:6,finished:true},
  {id:'ch2',title:'Test Manga · 2. Two',pages:3,finished:false},
  {id:'ch3',title:'Test Manga · 3. Three',pages:4,finished:true},
  {id:'ch4',title:'Test Manga · 4. Four (opened before downloads)',pages:2,finished:false},
  {id:'ch5',title:'Test Manga · 5. Five',pages:2,finished:false}
];
const server=()=>{
  const d={};
  chapters.forEach((c,k)=>{
    const blocks=imgs.slice(0,c.pages).map((src,i)=>({id:'b'+i,sec:0,t:'img',src}));
    d['users/u1/books/'+c.id]={id:c.id,title:c.title,author:'',written:'',source:'',added:T0+k,words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',nChunks:1};
    d[`users/u1/books/${c.id}/chunks/0`]={i:0,blocks};
    d['users/u1/meta/'+c.id]={id:c.id,title:c.title,author:'',written:'',writtenSort:'',source:'',added:T0+k,shelf:'',words:0,secs:1,opened:0,progress:c.finished?1:.3,finished:c.finished,hl:0,bm:0};
    d['users/u1/marks/'+c.id]=c.finished?{base:true,pos:0,pg:c.pages-1,maxP:1,finished:true,done:[0]}:{base:true,pos:0,pg:0,maxP:.3,done:[]};
  });
  d['users/u1/books/tx1']={id:'tx1',title:'A Text Book',author:'Anon',written:'',source:'',added:T0+9,words:40,sections:[{i:0,heading:null,subs:[],words:40,title:'One',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:1};
  d['users/u1/books/tx1/chunks/0']={i:0,blocks:[{id:'b0',sec:0,t:'p',text:'Some words in a book of text. '.repeat(8),marks:[],fns:[]}]};
  d['users/u1/meta/tx1']={id:'tx1',title:'A Text Book',author:'Anon',written:'',writtenSort:'',source:'',added:T0+9,shelf:'',words:40,secs:1,opened:0,progress:0,finished:false,hl:0,bm:0};
  return d;
};

// a new session on this device: the server holds `server()`, this device holds nothing (how 'device') unless `keep`
async function boot(keep){
  const p=await cloudIn(t,'new');
  await p.evaluate(s=>{localStorage.setItem('__fs',JSON.stringify(s));localStorage.removeItem('__fc');},server());
  await p.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  if(keep) await p.evaluate(ps=>localStorage.setItem('__fc',JSON.stringify(ps)),keep);
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');
  await p.waitForSelector('[data-open="ch1"]');
  return p;
}
const dlInfo=p=>p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
  r.onsuccess=()=>{const g=r.result.transaction('info').objectStore('info').getAll();g.onsuccess=()=>{r.result.close();res(g.result.map(x=>({id:x.id,bytes:x.bytes,saved:x.saved,opened:x.opened,title:x.title})));};};r.onerror=()=>res(null);}));
const dlIds=async p=>((await dlInfo(p))||[]).map(x=>x.id).sort().join();
// change a copy's opened date (the app's store is the device's own, so the test edits it as the clock would)
const setOpened=(p,id,daysAgo)=>p.evaluate((id,ms)=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onsuccess=()=>{const tx=r.result.transaction('info','readwrite'),s=tx.objectStore('info'),k='u1/'+id,g=s.get(k);
  g.onsuccess=()=>{s.put({...g.result,opened:Date.now()-ms},k);};tx.oncomplete=()=>{r.result.close();res();};};}),id,daysAgo*DAY);
const memReads=p=>p.evaluate(()=>window.__memReads||0);
const cached=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('__fc')||'[]'));
const openId=async(p,id)=>{await p.evaluate(id=>document.querySelector(`[data-open="${id}"]`).click(),id);await t.reader(p);await sleep(300);};
const home=async p=>{await p.evaluate(()=>document.querySelector('#bHome').click());await p.waitForSelector('#shelf:not(.hidden)');await sleep(150);};
const openSettings=async p=>{await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');await until(()=>document.querySelector('#dlTotal').textContent!=='');await sleep(250);};
const closeSettings=async p=>{await p.click('#setM [data-cancel]');await p.waitForSelector('#setM',{hidden:true});};
const rows=p=>p.$$eval('#dlList .dl-row',rs=>rs.map(r=>({t:r.querySelector('b').textContent,s:r.querySelector('small').textContent})));
const toastText=p=>p.$eval('#toast',e=>e.classList.contains('on')?e.textContent:'');
const shotTo=async(p,name)=>{if(shots) await p.screenshot({path:join(shots,`downloads-${name}.png`)});};

await t.run(async()=>{
  // ---- opening a book of pages, signed in
  let p=await boot(['users/u1/books/ch4','users/u1/books/ch4/chunks/0']); // ch4: opened before this change, already in Firebase's store
  await openId(p,'ch1');
  ok('a book of pages opens (6 pictures)',(await p.$$eval('#pager .pgs, #col figure.fig',e=>e.length))>=6);
  ok('its chunks came from the second Firestore (a server read, counted)',(await memReads(p))>=1);
  ok('and are not in the persistent cache (the fake records what the SDK stores)',!(await cached(p)).some(x=>x.startsWith('users/u1/books/ch1/chunks')));
  ok('the app\'s own store holds it',await (async()=>{for(let i=0;i<30;i++){if((await dlIds(p))==='ch1') return true;await sleep(100);}return false;})());
  const info=(await dlInfo(p))[0];
  ok('the record: title, size in bytes, saved and opened now (got '+JSON.stringify(info)+')',info.title==='Test Manga · 1. One'&&info.bytes>10000&&Math.abs(info.opened-Date.now())<60000&&info.saved<=info.opened);
  await home(p);

  // a text book is read the same way since v62 (shelfdownloads.mjs has the rest): through the second Firestore, kept in the app's store
  const m0=await memReads(p);
  await openId(p,'tx1');
  ok('a text book: read through the second Firestore, kept in the app\'s store, not in the persistent cache',(await memReads(p))>m0&&!(await cached(p)).includes('users/u1/books/tx1/chunks/0')&&await (async()=>{for(let i=0;i<30;i++){if((await dlIds(p))==='ch1,tx1') return true;await sleep(100);}return false;})());
  await p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onsuccess=()=>{const tx=r.result.transaction(['info','books'],'readwrite');tx.objectStore('info').delete('u1/tx1');tx.objectStore('books').delete('u1/tx1');tx.oncomplete=()=>{r.result.close();res();};};}));   // the rest of this file is about books of pages
  await home(p);
  // a book of pages already in Firebase's store (ch4) reads from it, as today
  const m0b=await memReads(p);
  await openId(p,'ch4');
  ok('a book of pages already in Firebase\'s store: read from it, nothing saved, no second read',(await memReads(p))===m0b&&(await dlIds(p))==='ch1');
  await home(p);

  // the second Firestore failing must not stop a book opening
  await p.evaluate(()=>localStorage.setItem('__memfail','1'));
  await openId(p,'ch5');
  ok('the second Firestore failing: the book still opens, through the normal path, and is not in the app\'s store',(await p.$$eval('#pager .pgs, #col figure.fig',e=>e.length))>=2&&(await dlIds(p))==='ch1'&&(await cached(p)).includes('users/u1/books/ch5/chunks/0'));
  await p.evaluate(()=>localStorage.removeItem('__memfail'));
  await home(p);

  // ---- opens again from the app's store, also offline
  const m1=await memReads(p);
  await openId(p,'ch1');
  ok('opened again: from the app\'s store, no server read',(await memReads(p))===m1);
  await home(p);
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="ch1"]');
  await p.setOfflineMode(true);await sleep(200);
  await openId(p,'ch1');
  ok('offline, after a reload: it opens from the app\'s store',(await p.$$eval('#pager .pgs, #col figure.fig',e=>e.length))>=6&&await p.evaluate(()=>!document.querySelector('#reader').classList.contains('hidden')));
  await home(p);
  await p.setOfflineMode(false);await sleep(200);

  // ---- Settings → Downloads on this device
  await openId(p,'ch3');await home(p);await openId(p,'ch2');await home(p);
  for(let i=0;i<30&&(await dlIds(p))!=='ch1,ch2,ch3';i++) await sleep(100);
  await setOpened(p,'ch2',3);await setOpened(p,'ch3',1); // read 3 days ago, yesterday
  await openSettings(p);
  ok('Settings: Downloads on this device, signed in only',await vis('#sDevice',p)&&/^Downloads on this device/.test(await text('#sDevice > span',p)));
  const rs=await rows(p);
  ok('three saved chapters listed, last read first',rs.length===3&&rs[0].t==='Test Manga · 1. One');
  ok('each with its size (MB, one decimal) and when it was last read',rs.every(r=>/^\d+\.\d MB · last read /.test(r.s))&&/last read today$/.test(rs[0].s)&&/last read yesterday$/.test(rs[1].s)&&/last read 3 days ago$/.test(rs[2].s));
  ok('and the total',/^3 chapters on this device · \d+\.\d MB$/.test(await text('#dlTotal',p)));
  ok('the choice: Never, 7 days, 30 days, 7 days by default',(await p.$$eval('#dlDays button',b=>b.map(x=>x.textContent+':'+x.getAttribute('aria-pressed'))).then(a=>a.join()))==='Never:false,7 days:true,30 days:false');
  await p.evaluate(()=>document.querySelector('#sDevice').scrollIntoView({block:'start'}));await sleep(250);
  await shotTo(p,'settings-390');
  // 44 px targets and no sideways scroll, at 390 and 320
  for(const w of [390,320]){
    await p.setViewport({width:w,height:844,deviceScaleFactor:2});await sleep(300);
    await p.evaluate(()=>document.querySelector('#sDevice').scrollIntoView({block:'start'}));await sleep(200);
    const m=await p.evaluate(()=>({small:[...document.querySelectorAll('#dlList .dl-rm,#dlDays button,#devClear')].filter(b=>{const r=b.getBoundingClientRect();return r.height<43.5||r.width<43.5;}).map(b=>b.textContent),
      over:document.documentElement.scrollWidth>innerWidth+1,dlg:(d=>d.scrollWidth>d.clientWidth+1)(document.querySelector('#setM .dlg')),
      cut:[...document.querySelectorAll('#dlList .dl-row,#dlDays')].some(r=>r.getBoundingClientRect().right>innerWidth+0.5)}));
    ok(`${w} px: every button 44 px or more, nothing cut off, no sideways scroll`,m.small.length===0&&!m.over&&!m.dlg&&!m.cut);
    if(w===320) await shotTo(p,'settings-320');
  }
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});await sleep(300);

  // Remove on one chapter
  const m2=await memReads(p);
  await p.evaluate(()=>[...document.querySelectorAll('#dlList .dl-row')].find(r=>r.querySelector('b').textContent.includes('1. One')).querySelector('.dl-rm').click());
  await until(()=>document.querySelectorAll('#dlList .dl-row').length===2);
  ok('Remove takes the chapter off the list and out of the app\'s store',(await dlIds(p))==='ch2,ch3'&&(await rows(p)).length===2&&/^2 chapters/.test(await text('#dlTotal',p)));
  ok('the account is untouched: no write to the server\'s documents by this',await p.evaluate(()=>{const fs=JSON.parse(localStorage.getItem('__fs')||'{}');return !!fs['users/u1/books/ch1']&&!!fs['users/u1/meta/ch1']&&!!fs['users/u1/books/ch1/chunks/0']&&!/dlDays/.test(JSON.stringify(fs));}));
  await closeSettings(p);
  await openId(p,'ch1');
  ok('opened online again: it downloads again',(await memReads(p))>m2&&await (async()=>{for(let i=0;i<30;i++){if((await dlIds(p))==='ch1,ch2,ch3') return true;await sleep(100);}return false;})());
  await home(p);

  // ---- removed, then offline: a clear message
  await openSettings(p);
  await p.evaluate(()=>[...document.querySelectorAll('#dlList .dl-row')].find(r=>r.querySelector('b').textContent.includes('1. One')).querySelector('.dl-rm').click());
  await until(()=>document.querySelectorAll('#dlList .dl-row').length===2);
  await closeSettings(p);
  // ---- Book details: a manga chapter's size on this device (Nhat, 2026-12-11: "in each manga chapter, where to see size...?")
  const sizeIn=async id=>{await p.evaluate(id=>document.querySelector(`[data-edit="${id}"]`).click(),id);await p.waitForSelector('#detM:not(.hidden)');
    await until(()=>document.querySelector('#dSizeRow').classList.contains('hidden')||document.querySelector('#dSizeName').textContent!=='');
    if(id==='ch2') await shotTo(p,'details-size-390');
    const r=await p.evaluate(()=>({shown:!document.querySelector('#dSizeRow').classList.contains('hidden'),name:document.querySelector('#dSizeName').textContent,meta:document.querySelector('#dSizeMeta').textContent,mins:(e=>e.classList.contains('hidden')?'':e.textContent)(document.querySelector('#dSizeMins'))}));
    await p.click('#detM [data-cancel]');await p.waitForSelector('#detM',{hidden:true});return r;};
  const s2=await sizeIn('ch2');
  ok('Book details, a saved chapter: its size on this device (got '+JSON.stringify(s2)+')',s2.shown&&/^\d+\.\d MB on this device$/.test(s2.name)&&!s2.meta&&!s2.mins);
  const s1=await sizeIn('ch1');
  ok('Book details, a chapter taken off this device: says so (got '+JSON.stringify(s1)+')',s1.shown&&s1.name==="Not in this device's downloads");
  const sx=await sizeIn('tx1');
  ok('Book details, a text book: words and reading time as before (got '+JSON.stringify(sx)+')',sx.shown&&/words?$/.test(sx.meta)&&!/MB/.test(sx.name));
  await p.setOfflineMode(true);await sleep(200);
  await p.evaluate(()=>{window.__errs=[];window.addEventListener('error',e=>window.__errs.push(e.message));});
  await p.evaluate(()=>document.querySelector('[data-open="ch1"]').click());await sleep(900);
  const msg=await toastText(p);
  ok('removed and offline: a message saying it was removed from this device to save space and needs a connection',/removed from this device to save space/.test(msg)&&/Connect to the internet/.test(msg));
  ok('and the shelf stays: no blank page, no reader',await vis('#shelf',p)&&!(await vis('#reader',p))&&!(await vis('#busy',p)));
  ok('no error thrown',(await p.evaluate(()=>window.__errs.length))===0);
  await shotTo(p,'offline-390');
  await p.setViewport({width:320,height:700,deviceScaleFactor:2});await sleep(300);
  await p.evaluate(()=>document.querySelector('[data-open="ch1"]').click());await sleep(700);
  await shotTo(p,'offline-320');
  ok('320 px: the message is not cut off',await p.$eval('#toast',e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+0.5&&e.classList.contains('on');}));
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});
  await p.setOfflineMode(false);await sleep(300);
  // a text book offline, never downloaded: the old message
  // (a chapter never opened here and offline says the same: nothing is on this device)

  // ---- the cleanup
  // ch1 (finished) opened 8 days ago, ch2 (unfinished) 40 days ago, ch3 (finished) 2 days ago
  await openId(p,'ch1');await home(p);for(let i=0;i<30&&(await dlIds(p))!=='ch1,ch2,ch3';i++) await sleep(100);
  await setOpened(p,'ch1',8);await setOpened(p,'ch2',40);await setOpened(p,'ch3',2);
  await p.evaluate(()=>localStorage.removeItem('upwind:dlSweep'));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="ch1"]');
  for(let i=0;i<30&&(await dlIds(p))!=='ch2,ch3';i++) await sleep(100);
  ok('at start: the chapter finished and not opened for 8 days goes; the unfinished old one and the recent finished one stay',(await dlIds(p))==='ch2,ch3');
  ok('the sweep ran once: the time is kept',await p.evaluate(()=>Date.now()-JSON.parse(localStorage.getItem('upwind:dlSweep'))<60000));
  // at most once an hour: a chapter that became old a minute later is left until the hour is up
  await setOpened(p,'ch3',9);
  await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await sleep(600);
  ok('coming back on screen within the hour: no second sweep',(await dlIds(p))==='ch2,ch3');
  await p.evaluate(()=>localStorage.setItem('upwind:dlSweep',String(Date.now()-3700e3)));
  await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  for(let i=0;i<30&&(await dlIds(p))!=='ch2';i++) await sleep(100);
  ok('after the hour, coming back on screen sweeps again: ch3 goes now',(await dlIds(p))==='ch2');
  // Never keeps everything
  await openId(p,'ch3');await home(p);for(let i=0;i<30&&(await dlIds(p))!=='ch2,ch3';i++) await sleep(100);
  await setOpened(p,'ch3',100);
  await openSettings(p);await p.evaluate(()=>[...document.querySelectorAll('#dlDays button')].find(b=>b.textContent==='Never').click());await sleep(500);
  ok('Never: nothing is removed, even a finished chapter opened 100 days ago, and the choice shows',(await dlIds(p))==='ch2,ch3'&&await p.$eval('#dlDays button[data-d="0"]',b=>b.getAttribute('aria-pressed')==='true'));
  ok('the choice is this device\'s: in localStorage prefs, not in the account',await p.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')).dlDays===0&&!/dlDays/.test(localStorage.getItem('__fs')||'')));
  await p.evaluate(()=>localStorage.removeItem('upwind:dlSweep'));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="ch1"]');await sleep(800);
  ok('Never, after a restart: still everything',(await dlIds(p))==='ch2,ch3');
  await openSettings(p);
  ok('the choice persists (Never still on)',await p.$eval('#dlDays button[data-d="0"]',b=>b.getAttribute('aria-pressed')==='true'));
  await p.evaluate(()=>[...document.querySelectorAll('#dlDays button')].find(b=>b.textContent==='7 days').click());
  for(let i=0;i<30&&(await dlIds(p))!=='ch2';i++) await sleep(100);
  ok('choosing 7 days again sweeps at once: the old finished chapter goes, the unfinished stays',(await dlIds(p))==='ch2'&&(await rows(p)).length===1);
  await p.evaluate(()=>[...document.querySelectorAll('#dlDays button')].find(b=>b.textContent==='30 days').click());await sleep(300);
  ok('30 days is a choice too',await p.$eval('#dlDays button[data-d="30"]',b=>b.getAttribute('aria-pressed')==='true')&&await p.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')).dlDays===30));
  await p.evaluate(()=>[...document.querySelectorAll('#dlDays button')].find(b=>b.textContent==='7 days').click());await sleep(300);

  // ---- Remove downloaded books empties the app's store
  await closeSettings(p);
  await openId(p,'ch1');await home(p);for(let i=0;i<30&&(await dlIds(p))!=='ch1,ch2';i++) await sleep(100);
  await openSettings(p);
  await p.evaluate(()=>{localStorage.removeItem('__fslog');window.__stay=1;});
  await p.click('#devClear');await p.waitForFunction(()=>!document.querySelector('#confirmM').classList.contains('hidden'),{timeout:3000});await p.click('#cfGo');
  await p.waitForFunction(()=>!window.__stay,{timeout:8000}).catch(()=>{});await p.waitForSelector('#shelf:not(.hidden)');
  ok('Remove downloaded books: the app\'s own store is empty after it',(await dlIds(p))==='');
  await openSettings(p);
  ok('and the list says so',/No chapters are saved/.test(await text('#dlTotal',p))&&(await rows(p)).length===0);
  await closeSettings(p);

  // ---- local mode: none of this
  await t.page.close();const q=t.page=await t.newPage();
  // the Firebase SDK is the fake here too, signed out: the real one is fetched from the CDN, and on a slow network or a loaded
  // Mac the sign-in screen came later than enterLocalMode waits for it (the page showed nothing, 15 s) (2026-12-10)
  await q.setBypassServiceWorker(true);await q.setRequestInterception(true);
  q.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
  await q.goto(t.base+'manifest.webmanifest');
  await q.evaluate(()=>{localStorage.clear();localStorage.setItem('__signedout','1');});
  // a copy from a signed-in session lies in the device's store, long finished and unopened
  const book=(id,title,n)=>({doc:{id,title,author:'',written:'',source:'',words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',blocks:imgs.slice(0,n).map((src,i)=>({id:'b'+i,sec:0,t:'img',src}))},state:{hl:[],pos:0,maxP:1,done:[0],finished:true,pg:n-1}});
  writeFileSync(join(t.tmp,'local.json'),JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),shelves:[],books:[{meta:{id:'ch1'},...book('ch1','Local Chapter',3)}]}));
  // enterLocalMode's steps, without its networkidle0 wait: this page also fetches fonts and scripts from the CDNs, which on a slow network or a loaded Mac never went quiet within 30 s
  await q.goto(t.base,{waitUntil:'domcontentloaded'});await q.waitForSelector('#signin:not(.hidden)',{timeout:30000});
  await q.click('#siLocal');await q.waitForSelector('#shelf:not(.hidden)');
  await q.click('#setBtn');await q.waitForSelector('#setM:not(.hidden)');
  await (await q.$('#restoreFile')).uploadFile(join(t.tmp,'local.json'));
  await until(()=>/Restored|Added/i.test(document.querySelector('#toast').textContent));
  await q.waitForSelector('[data-open="ch1"]');
  if(await vis('#setM',q)){await q.keyboard.press('Escape');}
  await q.waitForSelector('#setM',{hidden:true});
  await q.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
    r.onsuccess=()=>{const tx=r.result.transaction(['info','books'],'readwrite');tx.objectStore('info').put({id:'ch1',title:'x',bytes:5,saved:1,opened:1},'u1/ch1');tx.objectStore('books').put({doc:{id:'ch1'}},'u1/ch1');tx.oncomplete=()=>{r.result.close();res();};};}));
  await q.reload({waitUntil:'domcontentloaded'});await q.waitForSelector('[data-open="ch1"]');
  await q.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await sleep(800);
  ok('local mode: no Downloads section',!(await vis('#sDevice',q)));
  ok('local mode: the cleanup removes nothing (a finished, long-unopened copy is still there) and the book is still readable',(await dlIds(q))==='ch1'&&(await q.$$('[data-open="ch1"]')).length===1);
  ok('local mode: the library is the device\'s IndexedDB, untouched by the cleanup',await q.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get('doc:ch1');g.onsuccess=()=>{r.result.close();res(!!g.result);};};})));
});
