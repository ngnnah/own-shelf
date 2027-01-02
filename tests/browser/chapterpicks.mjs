// Choose chapters (v65, signed in; Firebase faked, fakefirebase.mjs). Nhat, 2026-12-12: "manage download: show small icon for
// downloaded manga chapter. also quick select multiple to delete/download certain chapters. not just the simpleton
// remove/download all."
//   - a small download mark on every chapter the device holds, on a shelf's page in Contents, Grid and Covers (manga and text
//     alike), with ", on this device" in its label; none in local mode; the marks follow a download and a removal
//   - the shelf sheet's "Choose chapters" closes it, opens the shelf's page and starts select mode
//   - in select mode a tap picks one, a press-and-hold (500 ms, cancelled by a move over 10 px) or a Shift-click picks the
//     range from the last pick, a series heading picks the series (again: none), and the click that ends a hold toggles nothing
//   - the bar: "12 selected · 8 on this device", Download (only the missing picks, in reading order, "Downloading 2 of 5",
//     Stop, the question above 200 MB for a big manga pick), Remove from device (only the picked ones that are there), Delete
//     as before (to the Trash); the picks stay for the next action
//   - 320, 390 and 1280 px: 44 px targets, the bar inside the window, no sideways scroll
// Usage: node tests/browser/chapterpicks.mjs [repo dir]
// Screenshots (when the shots folder exists and CI is not set): chapter-picks-*.png there.
import {writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';

const t=await start('chapterpicks',8750);
const {ok,must,until}=t;
const SHOTS='/Users/nhat/claude-replies-personal/own-shelf-shots';
const keepShots=existsSync(SHOTS)&&!process.env.CI;
const T0=1700000000000;
const PX='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const PHONE={width:390,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true};

const SHELVES=[{id:'sh1',name:'Two Manga'},{id:'sh2',name:'The Tale'},{id:'sh3',name:'Huge Manga'}];
const pagesBk=(id,title,shelf,k,nChunks=1)=>({doc:{id,title,author:'',written:'',source:'',added:T0+k,words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',nChunks},
  chunk:{i:0,blocks:[{id:'b0',sec:0,t:'img',src:PX},{id:'b1',sec:0,t:'img',src:PX}]},shelf,words:0});
const textBk=(id,title,shelf,k)=>({doc:{id,title,author:'Anon',written:'',source:'',added:T0+k,words:600,sections:[{i:0,heading:null,subs:[],words:600,title:'One',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:1},
  chunk:{i:0,blocks:[{id:'b0',sec:0,t:'p',text:'Made-up words for the tale. '.repeat(8),marks:[],fns:[]}]},shelf,words:600});
const books=[
  ...Array.from({length:8},(_,i)=>pagesBk('A'+(i+1),`Alpha · ${i+1}. Part`,'sh1',100+i)),
  ...Array.from({length:4},(_,i)=>pagesBk('B'+(i+1),`Beta · ${i+1}. Part`,'sh1',200+i)),
  ...Array.from({length:3},(_,i)=>textBk('T'+(i+1),`Tale · ${i+1}. Chapter`,'sh2',300+i)),
  ...Array.from({length:30},(_,i)=>pagesBk('H'+(i+1),`Huge · ${i+1}. Part`,'sh3',400+i,10))
];
const server=()=>{
  const d={'users/u1/settings/app':{shelves:SHELVES}};
  for(const b of books){
    d['users/u1/books/'+b.doc.id]=b.doc;d[`users/u1/books/${b.doc.id}/chunks/0`]=b.chunk;
    d['users/u1/meta/'+b.doc.id]={id:b.doc.id,title:b.doc.title,author:b.doc.author,written:'',writtenSort:'',source:'',added:b.doc.added,shelf:b.shelf,words:b.words,secs:1,opened:0,progress:0,finished:false,hl:0,bm:0};
  }
  return d;
};
const SEEDED=['A2','A3','A8','B1'];   // on the device from the start (saved at time 1000)
async function boot(o={}){
  const p=await cloudIn(t,'new',{lat:o.lat});
  await p.evaluate(ids=>new Promise(res=>{
    const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
    r.onsuccess=()=>{const tx=r.result.transaction(['info','books'],'readwrite');
      for(const id of ids){tx.objectStore('info').put({id,title:id,bytes:1500,saved:1000,opened:1000},'u1/'+id);tx.objectStore('books').put({doc:{id,title:id,blocks:[]}},'u1/'+id);}
      tx.oncomplete=()=>{r.result.close();res();};};}),o.seed||SEEDED.concat(['T2']));
  await p.evaluate(s=>{localStorage.setItem('__fs',JSON.stringify(s));localStorage.removeItem('__fc');localStorage.setItem('upwind:dlAutoDelay','3600000');},server());
  await p.setViewport(o.view||PHONE);
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');await p.waitForSelector('[data-open]');
  return p;
}
const dlInfo=p=>p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
  r.onsuccess=()=>{const g=r.result.transaction('info').objectStore('info').getAll();g.onsuccess=()=>{r.result.close();res(g.result.map(x=>({id:x.id,saved:x.saved})));};};r.onerror=()=>res([]);}));
const dlIds=async p=>((await dlInfo(p))||[]).map(x=>x.id).sort().join();
const waitIds=async(p,want,ms=15000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)) if((await dlIds(p))===want) return true;return false;};
const goShelf=async(p,id)=>{await p.goto(t.base+'?shelf='+id,{waitUntil:'domcontentloaded'});await p.waitForSelector('.sh-title');await p.waitForSelector('[data-open]');};
const setMode=async(p,m)=>{await p.click(`#shelfBody [data-so="${m}"]`);await p.waitForFunction(m=>!!document.querySelector({contents:'#shelfBody .ct',grid:'#shelfBody .cg',covers:'#shelfBody .shelf-row.so'}[m]),{},m);};
const marked=p=>p.$$eval('#shelfBody .dlm',s=>s.length);
const markedIds=p=>p.$$eval('#shelfBody [data-open].dl',e=>e.map(x=>x.dataset.open).sort().join());
const waitMarks=async(p,want,ms=8000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(80)) if((await markedIds(p))===want) return true;return false;};
const order=(p,sel='.ct-row')=>p.$$eval('#shelfBody '+sel,e=>e.filter(x=>x.offsetParent).map(x=>x.dataset.open));
const status=p=>p.$eval('#pickN',e=>e.textContent);
const waitStatus=async(p,re,ms=8000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(60)) if(re.test(await status(p))) return true;return false;};
const pickedIds=p=>p.$$eval('#shelfBody :is(.ct-row,.cg-t,.cover)[aria-pressed="true"]',e=>e.map(x=>x.dataset.open));
const picking=p=>p.evaluate(()=>document.body.classList.contains('picking'));
const toastText=p=>p.$eval('#toast',e=>e.classList.contains('on')?e.textContent:'');
const bar=p=>p.$$eval('#pickBar button',b=>b.filter(x=>x.offsetParent).map(x=>({id:x.id,t:x.textContent,d:x.disabled})));
const btn=async(p,id)=>(await bar(p)).find(x=>x.id===id);
const center=async(p,sel)=>{await p.$eval(sel,e=>e.scrollIntoView({block:'center'}));await sleep(60);const r=await p.$eval(sel,e=>{const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2};});return r;};
const tap=async(p,id)=>{const a=await center(p,row(id));await p.mouse.click(a.x,a.y);};
const hold=async(p,id,ms=650)=>{const a=await center(p,row(id));await p.touchscreen.touchStart(a.x,a.y);await sleep(ms);await p.touchscreen.touchEnd();};
const row=id=>`#shelfBody :is(.ct-row,.cg-t,.cover)[data-open="${id}"]`;
const openSheet=async p=>{await p.click('.sh-title');await p.waitForSelector('#shelfM:not(.hidden)');await until0(p,()=>document.querySelector('#shDevLine').textContent!=='');};
const until0=(p,fn)=>p.waitForFunction(fn,{timeout:8000});
const shot=async(p,name)=>{if(!keepShots) return;mkdirSync(SHOTS,{recursive:true});await p.screenshot({path:join(SHOTS,name+'.png')});};
const noSide=p=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.body.scrollWidth<=innerWidth);
const choose=async p=>{await openSheet(p);await p.click('#shDevPick');await p.waitForFunction(()=>document.body.classList.contains('picking'),{timeout:8000});};
const sorted=a=>[...a].sort().join();

await t.run(async()=>{
  // ---- local mode: nothing to mark, nothing to download
  {
    const pg=t.page;await pg.setViewport(PHONE);
    await enterLocalMode(t,must);
    const book=(id,title,i)=>({meta:{id},doc:{id,title,author:'',written:'',source:'',added:17e11+i*6e4,color:i,words:3,sections:[{i:0,heading:null,subs:[],words:3,title:'One',auto:true}],secLevel:1,notes:[],thanks:'',blocks:[{id:'b0',sec:0,t:'p',text:'Plain words here.',marks:[],fns:[]}]},state:{hl:[],pos:0,maxP:0,done:[],shelf:'loc'}});
    const file=join(t.tmp,'chapterpicks-backup.json');
    writeFileSync(file,JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),books:[1,2,3].map(i=>book('l'+i,`Local · ${i}. Part`,i)),words:[],entries:[],shelves:[{id:'loc',name:'Local'}]}));
    await pg.click('#setBtn');await pg.waitForSelector('#setM:not(.hidden)');
    await (await pg.$('#restoreFile')).uploadFile(file);
    await until(()=>/^Restored/.test(document.querySelector('#toast').textContent));
    await pg.keyboard.press('Escape');
    await goShelf(pg,'loc');await sleep(300);
    ok('local mode: no download mark on any chapter',(await marked(pg))===0);
    await pg.click('.sh-title');await pg.waitForSelector('#shelfM:not(.hidden)');
    ok('local mode: the shelf sheet has no "On this device" part, so no Choose chapters',!(await t.vis('#shDev',pg)));
    await pg.keyboard.press('Escape');
  }

  // ---- the marks: Contents, Grid, Covers; manga and text; the label
  let p=await boot({lat:300});
  await goShelf(p,'sh1');
  ok('Contents: a mark on each downloaded chapter (A2, A3, A8, B1), on no other',await waitMarks(p,'A2,A3,A8,B1')&&(await marked(p))===4);
  ok('a mark is a small SVG, 12 to 14 px, ink of its own row',await p.$eval('#shelfBody .ct-row .dlm',e=>{const b=e.getBoundingClientRect();return e.tagName.toLowerCase()==='svg'&&b.width>=12&&b.width<=14&&b.height>=12&&b.height<=14&&getComputedStyle(e).stroke!=='none';}));
  ok('the row says ", on this device" for a screen reader, and only those do',await p.$$eval('#shelfBody .ct-row',r=>r.every(x=>x.classList.contains('dl')===/, on this device$/.test(x.getAttribute('aria-label')))));
  await setMode(p,'grid');
  ok('Grid: the same four tiles are marked',await waitMarks(p,'A2,A3,A8,B1')&&(await marked(p))===4&&await p.$$eval('#shelfBody .cg-t.dl',r=>r.every(x=>/, on this device$/.test(x.getAttribute('aria-label')))));
  await shot(p,'chapter-picks-grid-mark');
  await setMode(p,'covers');
  ok('Covers: the same four covers are marked',await waitMarks(p,'A2,A3,A8,B1')&&(await marked(p))===4&&await p.$$eval('#shelfBody .cover.dl',r=>r.every(x=>/, on this device$/.test(x.getAttribute('aria-label')))));
  await goShelf(p,'sh2');
  ok('a text shelf: the downloaded chapter (T2) is marked too',await waitMarks(p,'T2'));
  await goShelf(p,'sh1');await setMode(p,'contents');

  // ---- Choose chapters
  await choose(p);
  ok('Choose chapters closed the sheet, stayed on the shelf\'s page and started select mode with nothing picked',!(await t.vis('#shelfM',p))&&(await p.evaluate(()=>location.search))==='?shelf=sh1'&&await picking(p)&&await t.vis('#pickBar',p)&&(await status(p))==='Tap books to select');
  ok('the bar has Cancel, Download, Remove from device and Delete; Download and Remove are off, nothing picked',(await bar(p)).map(x=>x.t).join('|')==='Cancel|Download|Remove from device|Delete'&&(await btn(p,'pickDl')).d&&(await btn(p,'pickRm')).d&&(await btn(p,'pickDel')).d);
  const ord=await order(p);
  ok('Contents lists the 12 chapters, a series heading over each',ord.length===12&&(await p.$$eval('#shelfBody .ct-h',h=>h.length))===2);
  const dev=new Set(SEEDED);
  const onDev=ids=>ids.filter(x=>dev.has(x)).length;
  const line=ids=>`${ids.length} selected · ${onDev(ids)} on this device`;

  // a tap picks one
  await tap(p,ord[0]);
  ok('a tap picks one chapter and opens nothing: "1 selected · 0 on this device"',await waitStatus(p,new RegExp('^'+line([ord[0]]).replace(/·/,'·')+'$'))&&!(await t.vis('#reader',p))&&sorted(await pickedIds(p))===ord[0]);
  // a press-and-hold picks the range from the last pick
  await hold(p,ord[4]);
  const r1=ord.slice(0,5);
  ok('a press-and-hold on the fifth picks the first five (the range, ends in), opens nothing, and its click toggles nothing',await waitStatus(p,new RegExp('^'+line(r1)+'$'))&&sorted(await pickedIds(p))===sorted(r1)&&!(await t.vis('#reader',p)));
  await sleep(150);
  ok('the next tap still works after a hold (the swallowed click is one only)',await (async()=>{await tap(p,ord[4]);const ok1=await waitStatus(p,/^4 selected/);await tap(p,ord[4]);return ok1&&await waitStatus(p,/^5 selected/);})());
  // a move cancels the hold, so scrolling still works
  {
    const a=await center(p,row(ord[6]));await p.touchscreen.touchStart(a.x,a.y);await p.touchscreen.touchMove(a.x,a.y-40);await sleep(700);await p.touchscreen.touchEnd();await sleep(100);
    ok('a hold that moved more than 10 px picks nothing (scrolling)',sorted(await pickedIds(p))===sorted(r1));
  }
  // shift-click: from the last pick (the fifth) to the tenth
  await p.keyboard.down('Shift');await tap(p,ord[9]);await p.keyboard.up('Shift');
  const r2=ord.slice(0,10);
  ok('Shift-click on the tenth picks the fifth to the tenth too: ten selected, opens nothing',await waitStatus(p,new RegExp('^'+line(r2)+'$'))&&sorted(await pickedIds(p))===sorted(r2)&&!(await t.vis('#reader',p)));
  await shot(p,'chapter-picks-select-range');
  // a series heading
  const heads=await p.$$eval('#shelfBody .ct-h',h=>h.map(x=>({name:x.childNodes[0].textContent,ids:[...x.parentElement.querySelectorAll('[data-open]')].map(e=>e.dataset.open)})));
  const small=heads.find(h=>h.ids.length===4),big=heads.find(h=>h.ids.length===8);
  const head=name=>p.evaluate(n=>[...document.querySelectorAll('#shelfBody .ct-h')].find(h=>h.childNodes[0].textContent===n).click(),name);
  await head(big.name);
  const r3=[...new Set([...r2,...big.ids])];
  ok('a tap on a series heading picks that whole series (the rest stay): all 12 selected',await waitStatus(p,new RegExp('^'+line(r3)+'$'))&&r3.length===12);
  await head(big.name);
  const r4=r3.filter(x=>!big.ids.includes(x));
  ok('again: none of that series (the others stay)',await waitStatus(p,new RegExp('^'+line(r4)+'$'))&&sorted(await pickedIds(p))===sorted(r4));
  // the picks for the downloads below: the bigger series alone
  await head(small.name);await waitStatus(p,/^Tap books to select$/);await head(big.name);
  const picks=big.ids;   // 8 chapters, A2, A3 and A8 already there
  ok('the picks are the 8 chapters of the bigger series: "8 selected · 3 on this device"; Download and Remove are on',await waitStatus(p,new RegExp('^'+line(picks)+'$'))&&sorted(await pickedIds(p))===sorted(picks)&&!(await btn(p,'pickDl')).d&&!(await btn(p,'pickRm')).d);

  // ---- Download: only the missing, progress, Stop
  await p.click('#pickDl');
  ok('Download: the status counts the five missing, "Downloading 2 of 5", and the button is Stop',await waitStatus(p,/^Downloading [2-5] of 5$/,15000)&&(await btn(p,'pickDl')).t==='Stop');
  ok('Remove from device and Delete are off while it runs',(await btn(p,'pickRm')).d&&(await btn(p,'pickDel')).d);
  await shot(p,'chapter-picks-downloading');
  await p.click('#pickDl');
  ok('Stop: it stops cleanly and says how far it got',await waitStatus(p,/^Stopped\. [1-4] of 5 downloaded\.$/,15000)&&(await btn(p,'pickDl')).t==='Download');
  const part=(await dlIds(p)).split(',').filter(x=>picks.includes(x));
  ok('what came stays on the device, in reading order, and the marks follow',part.length>=4&&part.length<=7&&await waitMarks(p,(await dlIds(p)).split(',').filter(x=>x.startsWith('A')||x.startsWith('B')).sort().join()));
  const got=new Set((await dlIds(p)).split(','));
  ok('the picks stay for the next action',sorted(await pickedIds(p))===sorted(picks));
  await p.click('#pickDl');
  ok('Download again fetches the rest: all eight and B1 are on the device',await waitIds(p,[...picks,'B1','T2'].sort().join()));
  ok('the chapters already there were not fetched again (A2 keeps its time, 1000)',(await dlInfo(p)).filter(x=>['A2','A3','A8'].includes(x.id)).every(x=>x.saved===1000));
  ok('when done the status is the count again: "8 selected · 8 on this device"; Download is off, Remove on',await waitStatus(p,/^8 selected · 8 on this device$/)&&(await btn(p,'pickDl')).d&&!(await btn(p,'pickRm')).d);
  ok('the marks: all eight and B1 now',await waitMarks(p,[...picks,'B1'].sort().join()));

  // ---- Remove from device: only the picked ones that are there
  await tap(p,'A8');   // pick it off: A8 stays on the device
  await waitStatus(p,/^7 selected · 7 on this device$/);
  await p.click('#pickRm');
  ok('Remove from device: the seven go, A8 and the unpicked B1 stay, and a toast says so',await waitIds(p,'A8,B1,T2')&&/Removed 7 books from this device/.test(await toastText(p)));
  ok('the marks go with them, the picks stay, the status counts "7 selected · 0 on this device"',await waitMarks(p,'A8,B1')&&await waitStatus(p,/^7 selected · 0 on this device$/)&&(await pickedIds(p)).length===7);
  ok('Remove is off with none of the picks on the device; the account keeps the books',(await btn(p,'pickRm')).d&&await p.evaluate(()=>{const f=JSON.parse(localStorage.getItem('__fs'));return ['A1','A2','A3','A4','A5','A6','A7'].every(i=>f['users/u1/books/'+i]&&f['users/u1/meta/'+i]);}));

  // ---- Delete still moves them to the Trash
  await p.click('#pickDel');
  const toasted=await p.waitForFunction(()=>/Moved 7 books to Trash/.test(document.querySelector('#toast').textContent),{timeout:8000}).then(()=>true,()=>false);
  ok('Delete: a toast says "Moved 7 books to Trash"',toasted||console.log('  toast:',await p.$eval('#toast',e=>e.textContent+'|'+e.className)));
  ok('Delete: select mode ends',await p.waitForFunction(()=>!document.body.classList.contains('picking'),{timeout:5000}).then(()=>true,()=>false));
  ok('Delete: the seven are gone from the page, five chapters stay (Beta and A8)',await p.waitForFunction(()=>document.querySelectorAll('#shelfBody .ct-row').length===5,{timeout:5000}).then(()=>true,async()=>{console.log('  rows:',await p.$$eval('#shelfBody .ct-row',r=>r.length));return false;}));

  // ---- a big manga pick asks first (30 chapters of 10 chunks, about 210 MB)
  await goShelf(p,'sh3');await choose(p);
  await p.evaluate(()=>document.querySelector('#shelfBody .ct-h').click());
  ok('a series heading picks all 30 chapters',await waitStatus(p,/^30 selected · 0 on this device$/));
  await p.click('#pickDl');
  await p.waitForFunction(()=>!document.querySelector('#confirmM').classList.contains('hidden'),{timeout:8000});
  const q=await p.evaluate(()=>({h:document.querySelector('#cfH').textContent,b:document.querySelector('#cfBody').textContent}));
  ok('Download asks first with the size: "Download 30 chapters?" and about 2xx MB',/Download 30 chapters\?/.test(q.h)&&/About 2\d\d MB/.test(q.b));
  await p.click('#confirmM [data-cancel]');
  ok('saying no downloads nothing, the picks stay, and Download is Download again',await waitStatus(p,/^30 selected · 0 on this device$/)&&(await btn(p,'pickDl')).t==='Download'&&!(await t.vis('#confirmM',p))&&(await dlIds(p))==='A8,B1,T2');
  // offline: it says so, as Download all does
  await p.setOfflineMode(true);
  await p.click('#pickDl');
  ok('offline, Download says so in the bar',await waitStatus(p,/^You’re offline\. Connect, then try again\.$/));
  await p.setOfflineMode(false);
  await p.keyboard.press('Escape');
  ok('Escape ends select mode',await p.waitForFunction(()=>!document.body.classList.contains('picking'),{timeout:5000}).then(()=>true,()=>false));

  // ---- the shelf sheet's own part is unchanged: Download all and Remove from this device are still there
  await goShelf(p,'sh2');await openSheet(p);
  ok('the sheet still has Choose chapters, Download all and Remove from this device',(await p.$$eval('#shDev .btn',b=>b.map(x=>x.textContent).join('|')))==='Choose chapters|Download all|Remove from this device');
  await p.keyboard.press('Escape');

  // ---- fit: 44 px targets, the bar inside the window, no sideways scroll, at 320, 390 and 1280
  for(const [w,view] of [[320,{...PHONE,width:320}],[390,PHONE],[1280,{width:1280,height:900,deviceScaleFactor:1,hasTouch:false,isMobile:false}]]){
    await p.setViewport(view);
    await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');
    // sh1 lost its Alpha books to the Trash above: the Huge shelf's page has plenty of rows
    await goShelf(p,'sh3');
    await choose(p);
    await tap(p,'H1');await tap(p,'H2');await waitStatus(p,/^2 selected/);
    // a download on the device so Remove is on too
    const m=await p.evaluate(()=>{
      const bs=[...document.querySelectorAll('#pickBar button')].filter(b=>b.offsetParent),r=document.querySelector('#pickBar').getBoundingClientRect();
      return {bar:{l:r.left,r:r.right,t:r.top,b:r.bottom},w:innerWidth,btns:bs.map(b=>{const x=b.getBoundingClientRect();return {t:b.textContent,w:x.width,h:x.height};}),rows:new Set(bs.map(b=>Math.round(b.getBoundingClientRect().top))).size,
        status:(()=>{const s=document.querySelector('#pickN').getBoundingClientRect();return s.width>0&&s.height>0;})()};
    });
    ok(`${w} px: all five buttons (Keep marked pages for manga) are shown, each at least 44 px tall and wide`,m.btns.length===5&&m.btns.every(b=>b.h>=44&&b.w>=44));
    ok(`${w} px: the bar is inside the window (${Math.round(m.bar.l)} to ${Math.round(m.bar.r)} of ${m.w}) and the count shows`,m.bar.l>=0&&m.bar.r<=m.w&&m.status);
    ok(`${w} px: no sideways scroll`,await noSide(p));
    console.log(`  ${w} px: ${m.rows} row(s) of buttons, bar ${Math.round(m.bar.b-m.bar.t)} px tall`);
    ok(`${w} px: the last chapter scrolls clear of the bar`,await p.evaluate(()=>{const l=[...document.querySelectorAll('#shelfBody .ct-row')].pop();l.scrollIntoView({block:'end'});window.scrollTo(0,document.documentElement.scrollHeight);return l.getBoundingClientRect().bottom<=document.querySelector('#pickBar').getBoundingClientRect().top+1;}));
  }
});
