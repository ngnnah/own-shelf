// A shelf's contents page (?shelf=<id>): a Contents | Covers switch kept per device, opening on Contents when the shelf
// holds a series and on Covers otherwise; the contents in reading order (2 before 10, an Illustrations in front and an
// Afterword behind, two novels as two headings), each row's reading time and state (✓, a percentage, nothing), the book
// last read marked, Continue's choice, a tap opening the book and Back keeping the scroll; the ways in (the reader's top
// line, the shelf dialog's Contents); a shelf of 120 books rendering quickly; no sideways scroll at 390, 375 and 320 px
// in every Look, day and night. Local mode; the books come from a made-up backup. Screenshots: out/contents/.
// Usage: node tests/browser/contents.mjs [repo dir].
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('contents',8197);
const {page,ok,must,vis,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','contents');mkdirSync(shots,{recursive:true});
const PHONE={width:390,height:844,deviceScaleFactor:2};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const settle=()=>page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').get('-');tx.oncomplete=()=>{r.result.close();res();};};}));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);for(const k in o) if(o[k]===null) delete p[k];localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const onShelf=()=>until(()=>!document.querySelector('#shelf').classList.contains('hidden'));
const visit=async q=>{await sleep(150);await settle();await page.goto(t.base+q,{waitUntil:'networkidle0'});await onShelf();};
const search=()=>page.evaluate(()=>location.search);
const mode=()=>page.evaluate(()=>document.querySelector('#shelfBody .ct')?'contents':document.querySelector('#shelfBody .shelf-row.so')?'covers':'none');
const pressed=()=>page.$$eval('#shelfBody .so-seg [aria-pressed="true"]',b=>b.map(x=>x.textContent).join());
const rowsText=()=>page.$$eval('#shelfBody .ct-row .ct-t',r=>r.map(x=>x.firstChild.textContent));
const heads=()=>page.$$eval('#shelfBody .ct-h',h=>h.map(x=>x.textContent));
const row=title=>page.evaluate(x=>{const r=[...document.querySelectorAll('#shelfBody .ct-row')].find(e=>e.querySelector('.ct-t').firstChild.textContent===x);return r?{m:r.querySelector('.ct-m').textContent,s:r.querySelector('.ct-s').textContent,last:r.classList.contains('last'),id:r.dataset.open}:null;},title);
const goText=()=>page.$eval('#shelfBody .ct-go',e=>[...e.children].map(c=>c.textContent).join(' ')).catch(()=>null);
const sum=()=>page.$eval('#stats',e=>e.textContent);
const hero=()=>page.$eval('#shH1',e=>e.textContent);
const noSide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const h1=()=>page.$$eval('.hero h1 .ln',ls=>ls.map(l=>l.textContent).join(' '));
const view=async w=>{await page.setViewport({...PHONE,width:w});await sleep(120);};

const WORDS=40;
const LOVE='Love Unseen · ';
// the made-up backup: Fantasy holds a novel added out of order with an Illustrations and an Afterword; History two novels;
// Travel plain books; Saga 120 chapters. States: {maxP, finished, opened}
function backup(){return page.evaluate((WORDS)=>{
  const book=(id,title,i,shelf,st={})=>{const d=finalize(mdToBlocks(`# ${title}\n\n`+'Plain words for a plain test chapter on the shelf. '.repeat(WORDS/8)),{title});d.id=id;d.added=17e11+i*6e4;d.color=i%8;
    return {meta:{id},doc:d,state:{hl:[],pos:0,maxP:0,done:[],shelf,...st}};};
  const L='Love Unseen · ';
  const books=[
    book('af','Afterword',1,'fantasy'),
    book('l1',L+'1. First Meeting',2,'fantasy',{finished:true,maxP:1,opened:1e12+1}),
    book('l10',L+'10. The Storm',3,'fantasy'),
    book('l2',L+'2. The Letter',4,'fantasy',{finished:true,maxP:1,opened:1e12+2}),
    book('l11',L+'11. Home Again',5,'fantasy'),
    book('l3',L+'3. A Wager',6,'fantasy',{maxP:.4,opened:1e12+3}),
    book('il','Illustrations',7,'fantasy'),
    book('a2','Alice · 2. The Pool of Tears',10,'history'),book('p2','Pride · Chapter 2: The Visit',11,'history'),book('a1','Alice · 1. Down the Rabbit-Hole',12,'history'),
    book('p1','Pride · Chapter 1: Netherfield',13,'history'),book('p3','Pride · Chapter 3: The Ball',14,'history'),
    book('t1','Atlas of Winds',20,'travel'),book('t2','Harbour Notes',21,'travel'),
    ...Array.from({length:120},(_,i)=>book('s'+i,`Saga · ${i+1}. Chapter number ${i+1}`,100+i,'saga',i<30?{finished:true,maxP:1,opened:1e12+10+i}:{})),
  ];
  return {app:'upwind',version:1,exported:new Date().toISOString(),books,words:[],entries:[],
    shelves:[{id:'travel',name:'Travel'},{id:'adventure',name:'Adventure'},{id:'history',name:'History'},{id:'fantasy',name:'Fantasy'},{id:'saga',name:'Saga'}]};
},WORDS);}

await t.run(async()=>{
  await page.setViewport(PHONE);
  await enterLocalMode(t,must);
  const file=join(t.tmp,'contents-backup.json');writeFileSync(file,JSON.stringify(await backup()));
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(file);
  await until(()=>/^Restored/.test(document.querySelector('#toast').textContent));
  await page.click('#setM [data-cancel]').catch(()=>page.keyboard.press('Escape'));
  await until(()=>document.querySelector('#setM').classList.contains('hidden'));

  /* ---------- the switch and its default ---------- */
  await visit('?shelf=fantasy');
  ok('a shelf holding a series opens on Contents',(await mode())==='contents'&&(await pressed())==='Contents');
  await visit('?shelf=travel');
  ok('a shelf with no series opens on Covers',(await mode())==='covers'&&(await pressed())==='Covers'&&(await page.$$('#shelfBody .book')).length===2);
  await page.click('#shelfBody [data-so="contents"]');
  ok('the switch shows the plain shelf as contents, in its own order',(await mode())==='contents'&&(await rowsText()).join('|')==='Harbour Notes|Atlas of Winds'&&(await heads()).length===0);
  await visit('?shelf=fantasy');
  ok('the choice is kept per device: Fantasy stays on Contents',(await mode())==='contents');
  await page.click('#shelfBody [data-so="covers"]');
  ok('Covers has the shelf as its hero too',(await hero())==='Fantasy'&&/^7 books · \d+ finished$/.test(await sum()));
  ok('Covers shows the shelf as covers',(await mode())==='covers'&&(await pressed())==='Covers'&&(await page.$$('#shelfBody .book')).length===7);
  await visit('?shelf=saga');
  ok('the choice holds on every shelf and across a reload: Covers',(await mode())==='covers'&&(await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')).shelfPage))==='covers');
  await setPrefs({shelfPage:null});

  /* ---------- order, titles, states ---------- */
  await visit('?shelf=fantasy');
  const rt=await rowsText();
  ok('Illustrations in front, the chapters 1, 2, 3, 10, 11 with their shared words dropped, the Afterword behind',rt.join('|')==='Illustrations|1. First Meeting|2. The Letter|3. A Wager|10. The Storm|11. Home Again|Afterword');
  ok('one heading: the novel, with "2 of 5 read"',(await heads()).join('|')==='Love Unseen2 of 5 read');
  ok('the hero is the shelf: "Fantasy" and "7 books · 2 finished", no second heading on Contents',(await hero())==='Fantasy'&&(await sum())==='7 books · 2 finished'&&!(await page.$('#shelfBody .ct .shelf-label')));
  const gap=await page.evaluate(()=>{const r=id=>[...document.querySelectorAll('#shelfBody .ct-row')].find(e=>e.dataset.open===id).getBoundingClientRect();return r('af').top-r('l11').bottom;});
  ok(`between the last chapter and the Afterword one rule, no empty band (${gap} px)`,gap>=0&&gap<=2);
  ok('the root page keeps its own hero',await (async()=>{await visit('');return (await hero())==='Your shelf'&&/texts/.test(await sum());})());
  await visit('?shelf=fantasy');
  const r1=await row('1. First Meeting'),r3=await row('3. A Wager'),r10=await row('10. The Storm');
  ok('a finished book shows ✓, a started one its percentage, an unread one nothing',r1.s==='✓'&&r3.s==='40%'&&r10.s==='');
  ok('each row has its reading time',/^\d+ min$/.test(r1.m)&&r1.m==='1 min');
  ok('the book last opened on the shelf is marked',r3.last&&!r1.last&&(await page.$$('#shelfBody .ct-row.last')).length===1);
  ok('Continue names it, shortened, with its percentage',(await goText())==='Continue 3. A Wager · 40%');
  ok('the plain books outside the series are not under the heading',await page.$$eval('#shelfBody .ct-part',p=>p.length===3&&p[0].classList.contains('plain')&&!p[0].querySelector('.ct-h')&&p[1].querySelector('.ct-h')&&p[2].classList.contains('plain')));
  await visit('?shelf=history');
  ok('two novels on one shelf: two headings (at their first books place), each in its own number order',(await heads()).join('|')==='Pride0 of 3 read|Alice0 of 2 read'&&(await rowsText()).join('|')==='Chapter 1: Netherfield|Chapter 2: The Visit|Chapter 3: The Ball|1. Down the Rabbit-Hole|2. The Pool of Tears');
  ok('with nothing opened, Continue is the first unfinished book in reading order',(await goText())==='Continue Chapter 1: Netherfield');
  ok('no mark when nothing was opened',(await page.$$('#shelfBody .ct-row.last')).length===0);

  /* ---------- Continue's choice ---------- */
  // last opened is finished: the next unfinished after it
  await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');
    for(const [id,o] of [['l3',{maxP:1,finished:true,opened:1e12+3}],['l2',{opened:1e12+9}]]){const g=s.get('state:'+id);g.onsuccess=()=>{s.put({...g.result,...o},'state:'+id);const m=s.get('meta:'+id);m.onsuccess=()=>s.put({...m.result,...o,progress:o.finished?1:m.result.progress},'meta:'+id);};}
    tx.oncomplete=()=>{r.result.close();res();};};}));
  await visit('?shelf=fantasy');
  ok('when the book last opened is finished, Continue is the next unfinished one after it (here 10, as 3 is done)',(await goText())==='Continue 10. The Storm'&&(await row('2. The Letter')).last);
  // everything finished: no Continue
  await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');
    for(const id of ['af','il','l10','l11']){const m=s.get('meta:'+id);m.onsuccess=()=>s.put({...m.result,finished:true,progress:1,opened:1e12+20},'meta:'+id);}
    tx.oncomplete=()=>{r.result.close();res();};};}));
  await visit('?shelf=fantasy');
  ok('with every book finished there is no Continue, and the counts say so',(await goText())===null&&(await sum())==='7 books · 7 finished');
  await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');
    for(const id of ['af','il','l10','l11']){const m=s.get('meta:'+id);m.onsuccess=()=>s.put({...m.result,finished:false,progress:0,opened:0},'meta:'+id);}
    for(const id of ['l2','l3']){const m=s.get('meta:'+id);m.onsuccess=()=>s.put({...m.result,finished:id==='l2',progress:id==='l2'?1:.4,opened:id==='l3'?1e12+30:1e12+2},'meta:'+id);}
    tx.oncomplete=()=>{r.result.close();res();};};}));
  await visit('?shelf=fantasy');
  ok('an unfinished last-opened book is Continue again',(await goText())==='Continue 3. A Wager · 40%');

  /* ---------- tap and Back, the scroll kept (the 120-chapter shelf) ---------- */
  await visit('?shelf=saga');
  ok('the Saga shelf of 120 books opens on Contents with 120 rows, 30 finished',(await mode())==='contents'&&(await page.$$('#shelfBody .ct-row')).length===120&&(await sum())==='120 books · 30 finished'&&(await heads()).join()==='Saga30 of 120 read');
  ok('Continue on it is chapter 31 (the last opened was 30, done)',(await goText())==='Continue 31. Chapter number 31');
  const rer=await page.evaluate(()=>new Promise(res=>{ // the app's own switch: Covers, then time Contents
    document.querySelector('[data-so="covers"]').click();const t1=performance.now();document.querySelector('[data-so="contents"]').click();res(performance.now()-t1);}));
  ok(`120 rows render quickly (${Math.round(rer)} ms)`,rer<400);
  await setPrefs({shelfPage:null});await visit('?shelf=saga');
  await page.evaluate(()=>scrollTo(0,2200));await sleep(150);
  const y0=await page.evaluate(()=>scrollY);
  const tapId=await page.evaluate(()=>{const rs=[...document.querySelectorAll('#shelfBody .ct-row')];const r=rs.find(x=>x.getBoundingClientRect().top>200&&x.getBoundingClientRect().top<500);return r.dataset.open;});
  await page.click(`#shelfBody .ct-row[data-open="${tapId}"]`);await t.reader();
  ok('a tap opens that book, its link in the address bar',(await search())==='?book='+tapId);
  await page.goBack();await onShelf();await sleep(300);
  const y1=await page.evaluate(()=>scrollY);
  ok(`Back returns to the contents at the same scroll position (${y0} then ${y1})`,y0>1500&&Math.abs(y1-y0)<4&&(await search())==='?shelf=saga'&&(await mode())==='contents');
  await page.click(`#shelfBody .ct-row[data-open="${tapId}"]`);await t.reader();
  await page.click('#bHome');await onShelf();await sleep(300);
  ok('the reader\'s own back button keeps it too',Math.abs((await page.evaluate(()=>scrollY))-y0)<4);
  // reopen: a tap on Continue opens the book at its saved place
  await page.evaluate(()=>scrollTo(0,0));
  const named=(await goText()).replace(/^Continue /,'').replace(/ · \d+%$/,'');
  await page.click('#shelfBody .ct-go');await t.reader();
  ok('Continue opens the book it names (the one just read, as it is unfinished)',(await h1()).includes(named)&&(await search())==='?book='+tapId);
  await page.click('#bHome');await onShelf();

  /* ---------- the ways in ---------- */
  await visit('');
  await page.click('#shelfBody .cover[aria-label^="3. A Wager"], #shelfBody .cover[aria-label^="Love Unseen · 3. A Wager"]');await t.reader();
  const line=await page.$eval('.seriesline',e=>e.textContent.replace(/\s+/g,' ').trim());
  ok('the reader\'s top line still reads ‹Fantasy · 4 of 7›',line==='‹Fantasy · 4 of 7›');
  ok('the shelf name in it is a link to the shelf page',await page.$eval('.seriesline a.sl-link',a=>a.getAttribute('href').endsWith('?shelf=fantasy')&&a.textContent==='Fantasy'));
  await page.click('.seriesline a.sl-link');await onShelf();
  ok('a tap on it opens that shelf\'s contents',(await search())==='?shelf=fantasy'&&(await mode())==='contents');
  await page.goBack();await t.reader();
  ok('Back from there returns to the book',(await h1()).includes('3. A Wager'));
  await page.click('#bHome');await onShelf();
  await visit('');
  // the dialog, from the Shelves view
  await page.click('[data-shelf-edit="history"]');await page.waitForSelector('#shelfM:not(.hidden)');
  ok('the shelf dialog has Contents beside Copy link',await page.$eval('#shLink',e=>[...e.querySelectorAll('button')].map(b=>b.textContent).join())==='Contents,Copy link');
  await t.shot('dialog-390');
  ok('the dialog fits at 390 px',await page.$eval('#shelfM .dlg',d=>d.scrollWidth<=d.clientWidth+1));
  await page.click('#shContents');await onShelf();
  ok('Contents in the dialog opens the page (a new entry)',(await search())==='?shelf=history'&&(await mode())==='contents'&&!(await vis('#shelfM')));
  await page.goBack();await onShelf();
  ok('Back returns to all shelves',(await search())===''&&(await page.$$('#shelfBody .shelf-row')).length>3);
  // on a plain shelf the same button opens Covers
  await page.click('[data-shelf-edit="travel"]');await page.waitForSelector('#shelfM:not(.hidden)');
  await page.click('#shContents');await onShelf();
  ok('on a shelf with no series it opens Covers (the switch not set)',(await search())==='?shelf=travel'&&(await mode())==='covers');
  await page.click('[data-shelf-edit="travel"]');await page.waitForSelector('#shelfM:not(.hidden)');
  ok('on the shelf\'s own page the dialog has no Contents button',!(await vis('#shContents')));
  await page.keyboard.press('Escape');
  // a Grid tile's ⋯
  await page.click('[data-all-shelves]');await onShelf();
  await setPrefs({view:'grid'});await visit('');
  await page.click('.g-more[data-shelf-edit="fantasy"]');await page.waitForSelector('#shelfM:not(.hidden)');
  await page.click('#shContents');await onShelf();
  ok('a Grid tile\'s ⋯ dialog opens the contents too',(await search())==='?shelf=fantasy'&&(await mode())==='contents');
  await setPrefs({view:'shelves'});

  /* ---------- Looks, widths, screenshots ---------- */
  const looks=await page.evaluate(()=>[...document.querySelectorAll('#sLook .lk')].map(b=>b.dataset.look));
  must('the Looks are listed',looks.length>=4);
  for(const lk of looks){
    for(const sc of ['light','dark']){
      await setPrefs({look:lk,theme:sc});await visit('?shelf=saga');await scheme(sc);
      for(const w of [390,375,320]){await view(w);await page.evaluate(()=>scrollTo(0,0));
        ok(`${lk} ${sc} ${w} px: no sideways scroll on the contents`,await noSide());}
      await visit('?shelf=fantasy');await view(320);
      ok(`${lk} ${sc} 320 px: Fantasy's contents fit, its titles inside the rows`,await noSide()&&await page.$$eval('#shelfBody .ct-row',rs=>rs.every(r=>r.scrollWidth<=r.clientWidth+1)));
      await view(390);
      if(lk==='leather'){await page.evaluate(()=>scrollTo(0,0));await sleep(150);await page.screenshot({path:join(shots,`novel-390-${sc}.png`)});}
      if(lk==='lotus'&&sc==='dark'){await page.screenshot({path:join(shots,'lotus-night-390.png')});}
    }
  }
  await setPrefs({look:'leather',theme:'light'});await visit('?shelf=fantasy');await scheme('light');
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});await sleep(200);
  ok('1280 px: contents, no sideways scroll',await noSide());
  ok('1280 px: the switch stays in the list\'s column, at its right edge',await page.evaluate(()=>{const s=document.querySelector('.so-seg').getBoundingClientRect(),l=document.querySelector('.ct-list').getBoundingClientRect();return Math.abs(s.right-l.right)<2&&s.right<800;}));
  await page.screenshot({path:join(shots,'desktop-1280.png')});
  // the switch at 1280 and in covers
  await page.click('[data-so="covers"]');ok('1280 px: covers, no sideways scroll',await noSide());
  await page.click('[data-so="contents"]');
  await page.setViewport(PHONE);
  await visit('?shelf=saga');await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(200);
  ok('scrolled to the end on a phone, the last row clears the bin',await page.evaluate(()=>{const r=[...document.querySelectorAll('#shelfBody .ct-row')].pop().getBoundingClientRect(),b=document.querySelector('#bin').getBoundingClientRect();return r.bottom<=b.top||r.right<=b.left||r.top>=b.bottom;}));
});
