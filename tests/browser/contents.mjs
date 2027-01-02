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
const extra=process.env.SHOTS_DIR;if(extra) mkdirSync(extra,{recursive:true});
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','contents');mkdirSync(shots,{recursive:true});
const reach=join(dirname(fileURLToPath(import.meta.url)),'out','contents-reach');mkdirSync(reach,{recursive:true});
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
  const book=(id,title,i,shelf,st={})=>{const para='Plain words for a plain test chapter on the shelf. '.repeat(WORDS/8),d=finalize(mdToBlocks(`# ${title}\n\n`+(id==='l3'?[para,'A second paragraph, as plain as the first.','A third one to end on.'].join('\n\n'):para)),{title});d.id=id;d.added=17e11+i*6e4;d.color=i%8;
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
    book('u1','Loose Pages',30,''),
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
  // every view shows a shelf's books in reading order, the order Contents and Next use, whatever order they were added in
  // (Nhat, 2026-12-08: "auto sort as i restore more chapters later too")
  const ids=sel=>page.$$eval(sel,b=>b.map(x=>x.dataset.open).join('|'));
  const FANT='il|l1|l2|l3|l10|l11|af',HIST='p1|p2|p3|a1|a2';
  ok('Covers: the shelf in reading order (Illustrations, 1, 2, 3, 10, 11, Afterword)',(await ids('#shelfBody .book .cover'))===FANT);
  await setPrefs({shelfPage:null});await visit('');
  ok('Shelves: each shelf in reading order, two novels each kept together at its first book\'s place',(await ids('#shelfBody .shelf-row[data-shelf="fantasy"] .cover'))===FANT&&(await ids('#shelfBody .shelf-row[data-shelf="history"] .cover'))===HIST);
  ok('Shelves: a shelf with no series stays newest added first, and Unsorted too',(await ids('#shelfBody .shelf-row[data-shelf="travel"] .cover'))==='t2|t1'&&(await ids('#shelfBody .shelf-row[data-shelf=""] .cover'))==='u1');
  await setPrefs({view:'grid'});await visit('');
  await page.click('#shelfBody .g-tile[data-tile="fantasy"]');await until(()=>location.search==='?shelf=fantasy'&&!!document.querySelector('#shelfBody .so-top'));
  ok('Grid: a tile opens its shelf’s page, on Contents (it has a series)',(await hero())==='Fantasy'&&(await mode())==='contents');
  await setPrefs({view:'list',sort:'shelf',dir:1});await visit('');
  ok('List, by shelf: each shelf\'s rows in reading order',(await page.$$eval('#shelfBody tr[data-open]',r=>r.map(x=>x.dataset.open).filter(id=>/^(il|l\d+|af|p\d|a\d)$/.test(id)).join('|')))===HIST+'|'+FANT);
  await setPrefs({view:'shelves',sort:'added',dir:-1,shelfPage:'covers'});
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
  // the shelf is drawn again as the book's state is saved: tap only once Continue is the book just read (failed twice on GitHub, 2027-01-02)
  await until(id=>document.querySelector('#shelfBody .ct-go')?.dataset.open===id,tapId);
  const named=(await goText()).replace(/^Continue /,'').replace(/ · \d+%$/,'');
  await page.click('#shelfBody .ct-go');await t.reader();
  const got=[named,await h1(),await search(),tapId];
  ok(`Continue opens the book it names (the one just read, as it is unfinished) (${got.join(' | ')})`,got[1].includes(named)&&got[2]==='?book='+tapId);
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
  await page.$eval('.g-more[data-shelf-edit="fantasy"]',e=>e.click());await page.waitForSelector('#shelfM:not(.hidden)');
  await page.click('#shContents');await onShelf();
  ok('a Grid tile\'s ⋯ dialog opens the contents too',(await search())==='?shelf=fantasy'&&(await mode())==='contents');
  await setPrefs({view:'shelves'});


  /* ---------- reach: more ways in (drawer row, end of chapter, top line, Shelves chip) ---------- */
  await setPrefs({look:'leather',theme:'light'});await scheme('light');await view(390);
  const toShelves=async()=>{if(!(await vis('#shelf'))) await page.click('#bHome'); else {await visit('');} await onShelf();await page.waitForSelector('#shelfBody .shelf-row');};
  const openBk=async id=>{await sleep(150);await settle();await page.goto(t.base+'?book='+id,{waitUntil:'networkidle0'});await t.reader();};
  const tocOpen=async()=>{await t.openDrawer('#bToc','#toc');};
  const allRow=()=>page.$eval('#tocAll',e=>{const a=e.querySelector('a.toc-all');return a?{text:a.textContent.replace(/\s+/g,' ').trim(),ico:!!a.querySelector('svg.ico'),chev:!!a.querySelector('svg.chev'),w:a.getBoundingClientRect().width,dw:e.getBoundingClientRect().width,before:!!(e.compareDocumentPosition(document.querySelector('#bmAdd'))&Node.DOCUMENT_POSITION_FOLLOWING)}:null;});
  await openBk('l3');await tocOpen();
  const ar=await allRow();
  ok('a series book: the drawer row reads "All chapters of Love Unseen", with a list icon and a chevron',ar&&ar.text==='All chapters of Love Unseen'&&ar.ico&&ar.chev);
  ok('the row is full width and above "Bookmark this page"',ar.w>=ar.dw-48&&ar.before);
  await page.click('#tocAll a.toc-all');await onShelf();
  ok('the drawer row opens the shelf page on Contents, and the drawer is closed',(await search())==='?shelf=fantasy'&&(await mode())==='contents'&&!(await page.$eval('#toc',e=>e.classList.contains('open'))));
  await setPrefs({shelfPage:'covers'});
  await openBk('l3');await tocOpen();await page.click('#tocAll a.toc-all');await onShelf();
  ok('with the switch on Covers the row opens that (whatever the switch says)',(await search())==='?shelf=fantasy'&&(await mode())==='covers');
  await setPrefs({shelfPage:null});
  await openBk('t1');await tocOpen();
  ok('a book on a shelf with no series: "All books on Travel"',(await allRow()).text==='All books on Travel');
  await page.click('#tocAll a.toc-all');await onShelf();
  ok('and it opens that shelf',(await search())==='?shelf=travel');
  await openBk('u1');await tocOpen();
  ok('an Unsorted book has no row, and Bookmark this page is first',(await allRow())===null&&await vis('#bmAdd'));
  await t.closeDrawer();
  // the end of a chapter
  await openBk('l3');
  await page.$eval('#land',e=>e.scrollIntoView());await sleep(200);
  ok('the end of a chapter leads with Next →, then ← Previous and Contents',await page.$$eval('#land .seq a',as=>as.map(a=>a.textContent.trim().replace(/\s+/g,' ')).join('|'))==='10. The Storm →|← 2. The Letter|Contents');
  await page.screenshot({path:join(reach,'chapter-end-390.png')});
  await page.click('#land .seq a.ct-link');await onShelf();
  ok('the end-of-chapter Contents link opens the page on Contents',(await search())==='?shelf=fantasy'&&(await mode())==='contents');
  await openBk('t1');await page.$eval('#land',e=>e.scrollIntoView());
  ok('a plain shelf book has the link too',await page.$$eval('#land .seq a.ct-link',a=>a.length===1&&a[0].getAttribute('href').endsWith('?shelf=travel')));
  await openBk('u1');
  ok('an Unsorted book has no end-of-chapter nav',!(await page.$('#land .seq')));
  // the top line
  await openBk('l3');
  const tl=await page.$eval('.seriesline a.sl-link',a=>({ico:!!a.querySelector('svg.ico'),dec:getComputedStyle(a).textDecorationLine,h:a.getBoundingClientRect().height}));
  ok('the shelf name in the top line has a list icon and is underlined',tl.ico&&tl.dec.includes('underline'));
  await view(320);await sleep(150);
  ok('the top line stays on one row at 320 px, no sideways scroll',await noSide()&&await page.$eval('.seriesline',e=>[...e.children].every(c=>Math.abs(c.getBoundingClientRect().top+c.getBoundingClientRect().height/2-(e.getBoundingClientRect().top+e.getBoundingClientRect().height/2))<30)&&e.getBoundingClientRect().height<60));
  await page.$eval('.seriesline',e=>e.scrollIntoView({block:'center'}));await sleep(150);
  {const r=await page.$eval('.seriesline',e=>{const b=e.getBoundingClientRect();return {y:Math.max(0,b.top-60),h:b.height+120};});await page.screenshot({path:join(reach,'topline-320.png'),clip:{x:0,y:r.y,width:320,height:r.h}});}
  await view(390);
  // the Shelves view chip
  await toShelves();
  await page.waitForSelector('#shelfBody .shelf-row');
  const chips=await page.$$eval('#shelfBody .shelf-row',rs=>rs.map(r=>[r.dataset.shelf,!!r.querySelector('.sl-ct')].join(':')).join('|'));
  ok('the Contents chip shows only on shelves with a series',chips.includes('fantasy:true')&&chips.includes('history:true')&&chips.includes('saga:true')&&chips.includes('travel:false')&&chips.includes(':false'));
  ok('the chip sits beside the name, not inside its button',await page.$eval('[data-shelf="fantasy"] .sl-ct',c=>c.parentElement.classList.contains('shelf-label')&&!c.closest('.sl-name')));
  await page.$eval('[data-shelf="fantasy"] .shelf-label',e=>e.scrollIntoView({block:'start'}));await sleep(200);
  await page.screenshot({path:join(reach,'shelves-chip-390.png')});
  await page.click('[data-shelf="history"] .sl-ct');await onShelf();
  ok('the chip opens the contents page',(await search())==='?shelf=history'&&(await mode())==='contents');
  await toShelves();
  await page.click('[data-shelf="fantasy"] .sl-name');await page.waitForSelector('#shelfM:not(.hidden)');
  ok('the name still opens the shelf dialog',await vis('#shelfM'));
  await page.keyboard.press('Escape');
  // the drawer with two bookmarks (seeded into the book's state)
  await openBk('l3');
  const pids=await page.$$eval('#col .hp[data-pid]',e=>e.map(x=>x.dataset.pid));
  await toShelves(); // seed from the shelf, so leaving the reader cannot write its old state over it
  await page.evaluate(pids=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');const g=s.get('state:l3');
    g.onsuccess=()=>s.put({...g.result,bm:pids.slice(0,2).map((p,i)=>({id:'bx'+i,pid:p,at:1e12+i}))},'state:l3');tx.oncomplete=()=>{r.result.close();res();};};}),pids);
  await openBk('l3');
  for(const sc of ['light','dark']){
    await setPrefs({theme:sc});await scheme(sc);await openBk('l3');await tocOpen();
    ok(`${sc}: the drawer shows the row and ${Math.min(2,pids.length)} bookmark(s), each with a ribbon icon and no side bar`,await page.$$eval('#tocList .bmgo',b=>b.length>=1&&b.every(x=>x.querySelector('svg.ico')&&getComputedStyle(x).borderLeftWidth==='0px')));
    await page.screenshot({path:join(reach,`drawer-390-${sc}.png`)});
    await t.closeDrawer();
  }
  await setPrefs({theme:'light'});await scheme('light');
  // every Look, day and night, at 390, 375 and 320
  const looks2=await page.evaluate(()=>[...document.querySelectorAll('#sLook .lk')].map(b=>b.dataset.look));
  for(const lk of looks2) for(const sc of ['light','dark']){
    await setPrefs({look:lk,theme:sc});await scheme(sc);
    for(const w of [390,375,320]){
      await view(w);await openBk('l3');await tocOpen();
      ok(`${lk} ${sc} ${w} px: drawer fits`,await noSide()&&await page.$eval('#tocAll .toc-all',a=>a.scrollWidth<=a.clientWidth+1));
      await t.closeDrawer();
      await page.$eval('#land',e=>e.scrollIntoView());await sleep(80);
      ok(`${lk} ${sc} ${w} px: chapter end fits`,await noSide()&&await page.$$eval('#land .seq a',as=>as.every(a=>a.scrollWidth<=a.clientWidth+1)));
      await page.evaluate(()=>scrollTo(0,0));
      ok(`${lk} ${sc} ${w} px: top line fits on one row`,await noSide()&&await page.$eval('.seriesline',e=>e.getBoundingClientRect().height<60));
      await toShelves();await view(w);
      ok(`${lk} ${sc} ${w} px: Shelves view fits with the chip`,await noSide());
    }
  }
  await view(390);
  await setPrefs({look:'leather',theme:'light'});await scheme('light');
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});
  await openBk('l3');await tocOpen();
  ok('1280 px: drawer row, no sideways scroll',(await allRow()).text==='All chapters of Love Unseen'&&await noSide());
  await t.closeDrawer();await page.$eval('#land',e=>e.scrollIntoView());await sleep(100);
  ok('1280 px: chapter end, no sideways scroll',await noSide());
  await toShelves();
  ok('1280 px: Shelves view, no sideways scroll',await noSide());
  await page.setViewport(PHONE);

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

  /* ---------- the page's title is a button that opens the shelf dialog ---------- */
  await setPrefs({look:null,theme:null});await page.setViewport(PHONE);await scheme('light');
  const mid=sel=>page.$eval(sel,e=>e.scrollIntoView({block:'center'}));
  const dlg=async()=>({open:await vis('#shelfM'),name:await page.$eval('#shName',e=>e.value)});
  const tbtn=()=>page.$eval('#shH1 button',b=>({tag:b.tagName,label:b.getAttribute('aria-label'),text:b.textContent,h:b.getBoundingClientRect().height,edit:b.dataset.shelfEdit}));
  for(const m of ['contents','grid','covers']){
    await setPrefs({shelfPage:m});await visit('?shelf=fantasy');
    const b=await tbtn();
    ok(`${m}: the title is a button named "Fantasy: rename, copy link or delete", 44 px tall`,b.tag==='BUTTON'&&b.text==='Fantasy'&&b.label==='Fantasy: rename, copy link or delete'&&b.edit==='fantasy'&&b.h>=44&&(await hero())==='Fantasy');
    await mid('#shH1 button');await page.click('#shH1 button');await until(()=>!document.querySelector('#shelfM').classList.contains('hidden'));
    ok(`${m}: a click opens the shelf dialog with that shelf's name`,(await dlg()).name==='Fantasy'&&await page.$eval('#shH',e=>e.textContent)==='Shelf');
    await page.keyboard.press('Escape');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
    ok(`${m}: Escape closes it`,!(await vis('#shelfM')));
    await page.focus('#shH1 button');await page.keyboard.press('Enter');await until(()=>!document.querySelector('#shelfM').classList.contains('hidden'));
    ok(`${m}: Enter on the focused title opens it`,(await dlg()).name==='Fantasy');
    await page.click('#shelfM [data-cancel]');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
    ok(`${m}: Cancel closes it`,!(await vis('#shelfM')));
    await page.focus('#shH1 button');await page.keyboard.press('Space');await until(()=>!document.querySelector('#shelfM').classList.contains('hidden'));
    ok(`${m}: Space opens it too`,(await dlg()).name==='Fantasy');
    await page.keyboard.press('Escape');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
    for(const w of [320,390]){await view(w);ok(`${m} ${w} px: no sideways scroll with the title button`,await noSide());}
    await view(390);
  }
  await setPrefs({shelfPage:'contents'});await visit('?shelf=fantasy');
  ok('the title shows a focus ring on keyboard focus',await (async()=>{await page.focus('#shH1 button');await page.keyboard.press('Shift');return page.$eval('#shH1 button',b=>b.matches(':focus-visible')&&getComputedStyle(b).outlineStyle!=='none');})());
  if(extra){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(extra,'shelf-title-heading-390.png')});}
  await mid('#shH1 button');await page.click('#shH1 button');await until(()=>!document.querySelector('#shelfM').classList.contains('hidden'));
  if(extra) await page.screenshot({path:join(extra,'shelf-title-dialog-390.png')});
  await page.click('#shelfM [data-cancel]');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
  // a rename through it
  await page.evaluate(()=>scrollTo(0,0));await page.click('#shH1 button');await until(()=>!document.querySelector('#shelfM').classList.contains('hidden'));
  await page.$eval('#shName',e=>{e.value='Fantasy Worlds';});await page.click('#shSave');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
  await sleep(150);
  ok('a rename through the dialog updates the heading, its label and the document title; the address keeps the id',
    (await hero())==='Fantasy Worlds'&&(await tbtn()).label==='Fantasy Worlds: rename, copy link or delete'&&(await page.title())==='Fantasy Worlds · own-shelf'&&(await search())==='?shelf=fantasy');
  await page.evaluate(()=>scrollTo(0,0));await page.click('#shH1 button');await until(()=>!document.querySelector('#shelfM').classList.contains('hidden'));
  ok('the dialog now carries the new name',(await dlg()).name==='Fantasy Worlds');
  // Delete from the page goes back to all shelves
  await page.click('#shDel');await sleep(100);await page.click('#shDel');
  await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));await sleep(200);
  ok('Delete from the shelf page goes back to all shelves',(await search())===''&&(await hero())==='Your shelf'&&!(await page.$('#shH1 button')));
});
