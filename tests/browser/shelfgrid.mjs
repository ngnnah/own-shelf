// A shelf's Grid (?shelf=<id>, the third choice of Contents | Grid | Covers), from Juice's design for a long series: a tile
// per book in reading order (a series book by its chapter number, any other by its title), ✓ / a percentage / – and the
// book last read outlined with its percentage over a bar; "Chapters" (or "Books") with All N, Unread and Last read, and a
// key; a heading per series on a shelf of several parts; the choice kept per device; Unread hiding the finished ones and
// holding across a switch; Last read bringing All back and scrolling to the tile; a tap opening the book and Back keeping
// the scroll; select mode picking tiles; 120 tiles rendering quickly; five tiles across at 390 px, four at 320; no
// sideways scroll in every Look, day and night, nor at 1280 px; the last row clearing the bin. Local mode; the books come
// from a made-up backup. Screenshots: out/shelfgrid/, and shelf-grid-*.png in $SHOTS_DIR when it is set.
// Usage: node tests/browser/shelfgrid.mjs [repo dir].
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('shelfgrid',8203);
const {page,ok,must,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','shelfgrid');mkdirSync(shots,{recursive:true});
const extra=process.env.SHOTS_DIR;if(extra) mkdirSync(extra,{recursive:true});
const PHONE={width:390,height:844,deviceScaleFactor:2};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const settle=()=>page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').get('-');tx.oncomplete=()=>{r.result.close();res();};};}));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);for(const k in o) if(o[k]===null) delete p[k];localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const onShelf=()=>until(()=>!document.querySelector('#shelf').classList.contains('hidden'));
const visit=async q=>{await sleep(150);await settle();await page.goto(t.base+q,{waitUntil:'networkidle0'});await onShelf();};
const search=()=>page.evaluate(()=>location.search);
const mode=()=>page.evaluate(()=>document.querySelector('#shelfBody .cg')?'grid':document.querySelector('#shelfBody .ct')?'contents':document.querySelector('#shelfBody .shelf-row.so')?'covers':'none');
const pressed=()=>page.$$eval('#shelfBody .so-seg [aria-pressed="true"]',b=>b.map(x=>x.textContent).join());
const seg=()=>page.$$eval('#shelfBody .so-seg button',b=>b.map(x=>x.textContent).join('|'));
// the tiles on screen (not hidden by Unread): label, state, class
const tiles=()=>page.$$eval('#shelfBody .cg-t',ts=>ts.filter(x=>x.offsetParent).map(x=>({n:x.querySelector('.cg-n').textContent,s:x.querySelector('.cg-s').textContent,c:x.className.replace('cg-t ',''),id:x.dataset.open,cur:x.getAttribute('aria-current')==='true',bar:x.querySelector('.cg-bar i')?.style.width||''})));
const labels=async()=>(await tiles()).map(x=>x.n).join('|');
const heads=()=>page.$$eval('#shelfBody .cg .ct-h',h=>h.map(x=>x.textContent));
const chips=()=>page.$$eval('#shelfBody .cg-chip',c=>c.map(x=>x.textContent+(x.getAttribute('aria-pressed')==='true'?'*':'')).join('|'));
const key=()=>page.$$eval('#shelfBody .cg-key span',s=>s.map(x=>x.textContent).join('|'));
const cols=()=>page.$$eval('#shelfBody .cg-grid',g=>{const ts=[...g[g.length-1].querySelectorAll('.cg-t')].filter(x=>x.offsetParent);const top=ts[0].getBoundingClientRect().top;return ts.filter(x=>Math.abs(x.getBoundingClientRect().top-top)<2).length;});
const noSide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const goText=()=>page.$eval('#shelfBody .ct-go',e=>[...e.children].map(c=>c.textContent).join(' ')).catch(()=>null);
const view=async w=>{await page.setViewport({...PHONE,width:w});await sleep(120);};
const shot=async name=>{await page.screenshot({path:join(shots,name)});if(extra) await page.screenshot({path:join(extra,'shelf-grid-'+name)});};

const WORDS=40;
// Fantasy: Illustrations, Love Unseen 1, 2, 3, 10, 11 (added out of order), Afterword; 1 and 2 finished, 3 at 40% and
// opened last. History: two novels, nothing opened. Travel: plain books. Saga: 120 chapters, the first 30 finished,
// chapter 30 opened last.
function backup(){return page.evaluate((WORDS)=>{
  const book=(id,title,i,shelf,st={})=>{const para='Plain words for a plain test chapter on the shelf. '.repeat(WORDS/8),d=finalize(mdToBlocks(`# ${title}\n\n${para}`),{title});d.id=id;d.added=17e11+i*6e4;d.color=i%8;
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
    shelves:[{id:'travel',name:'Travel'},{id:'history',name:'History'},{id:'fantasy',name:'Fantasy'},{id:'saga',name:'Saga'}]};
},WORDS);}
const putMeta=(ids,o)=>page.evaluate((ids,o)=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');
  for(const id of ids){const m=s.get('meta:'+id);m.onsuccess=()=>s.put({...m.result,...o},'meta:'+id);}tx.oncomplete=()=>{r.result.close();res();};};}),ids,o);

await t.run(async()=>{
  await page.setViewport(PHONE);
  await enterLocalMode(t,must);
  const file=join(t.tmp,'shelfgrid-backup.json');writeFileSync(file,JSON.stringify(await backup()));
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(file);
  await until(()=>/^Restored/.test(document.querySelector('#toast').textContent));
  await page.click('#setM [data-cancel]').catch(()=>page.keyboard.press('Escape'));
  await until(()=>document.querySelector('#setM').classList.contains('hidden'));
  await setPrefs({look:'leather',theme:'light'});await scheme('light');

  /* ---------- the switch, the tiles, their states (the 120-chapter shelf) ---------- */
  await visit('?shelf=saga');
  ok('the switch has four choices: Contents, Grid, Recent, Covers',(await seg())==='Contents|Grid|Recent|Covers'&&(await mode())==='contents');
  const ms=await page.evaluate(()=>{const t1=performance.now();document.querySelector('#shelfBody [data-so="grid"]').click();return performance.now()-t1;});
  ok(`Grid shows 120 tiles, quickly (${Math.round(ms)} ms)`,(await mode())==='grid'&&(await pressed())==='Grid'&&(await page.$$('#shelfBody .cg-t')).length===120&&ms<400);
  ok('the tiles are the chapter numbers in order, 1 to 120',(await labels())===Array.from({length:120},(_,i)=>i+1).join('|'));
  const ts=await tiles();
  ok('29 finished tiles with ✓; chapter 30, opened last and finished, outlined with ✓ and no bar',ts.filter(x=>x.c==='done').length===29&&ts.every((x,i)=>i<29?x.s==='✓':true)&&ts[29].c==='last'&&ts[29].s==='✓'&&ts[29].cur&&!ts[29].bar&&ts.filter(x=>x.cur).length===1);
  ok('the 90 unread tiles show –',ts.slice(30).every(x=>x.c==='new'&&x.s==='–'));
  ok('Continue as on Contents: chapter 31',(await goText())==='Continue 31. Chapter number 31');
  ok('"Chapters" with All 120 (on), Unread and Last read; the key names the three colours',await page.$eval('#shelfBody .cg-title',e=>e.textContent)==='Chapters'&&(await chips())==='All 120*|Unread|Last read'&&(await key())==='Finished|Last read|Unread');
  ok('one series on the shelf: no heading over the tiles',(await heads()).length===0);
  ok('a tile says what it is to a screen reader',await page.$eval('#shelfBody .cg-t[data-open="s29"]',e=>e.getAttribute('aria-label'))==='30. Chapter number 30, finished, last read'&&await page.$eval('#shelfBody .cg-t[data-open="s40"]',e=>e.getAttribute('aria-label'))==='41. Chapter number 41, unread');
  ok('five tiles across at 390 px, each at least 44 px wide',(await cols())===5&&await page.$eval('#shelfBody .cg-t',e=>e.getBoundingClientRect().width>=44));
  ok('the whole shelf in under five phone screens',await page.evaluate(()=>document.querySelector('#shelfBody .cg-grid').getBoundingClientRect().height)<844*5);
  await shot('saga-390-day.png');
  await visit('?shelf=saga');
  ok('the choice is kept per device, across a reload',(await mode())==='grid'&&(await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')).shelfPage))==='grid');

  /* ---------- Unread and Last read ---------- */
  await page.click('#shelfBody [data-cg="unread"]');
  let vt=await tiles();
  ok('Unread hides the finished tiles: 90 left, from 31',vt.length===90&&vt[0].n==='31'&&(await chips())==='All 120|Unread*|Last read');
  ok('no gaps where they were: 31 is the first tile, top left',await page.$eval('#shelfBody .cg-t[data-open="s30"]',e=>{const g=e.closest('.cg-grid').getBoundingClientRect(),r=e.getBoundingClientRect();return Math.abs(r.left-g.left)<2&&Math.abs(r.top-g.top)<2;}));
  await page.click('#shelfBody [data-so="covers"]');await page.click('#shelfBody [data-so="grid"]');
  ok('Unread holds across a switch to Covers and back',(await tiles()).length===90&&(await chips())==='All 120|Unread*|Last read');
  await page.$eval('#shelfBody [data-cg-last]',e=>e.scrollIntoView({block:'center'}));   // the shelf's fixed Trash button covers the bottom right, where a taller header can leave it
  await page.click('#shelfBody [data-cg-last]');
  await until(()=>{const r=document.querySelector('#shelfBody .cg-t.last').getBoundingClientRect();return Math.abs(r.top+r.height/2-innerHeight/2)<60;});
  vt=await tiles();
  const lr=await page.$eval('#shelfBody .cg-t.last',e=>{const r=e.getBoundingClientRect();return {mid:r.top+r.height/2,focus:document.activeElement===e};});
  ok(`Last read brings All back and centres chapter 30, focused (${Math.round(lr.mid)} of ${844/2})`,vt.length===120&&(await chips())==='All 120*|Unread|Last read'&&Math.abs(lr.mid-422)<60&&lr.focus);
  await page.click('#shelfBody [data-cg="all"]');

  /* ---------- tap and Back, the scroll kept ---------- */
  await page.evaluate(()=>scrollTo(0,900));await sleep(150);
  const y0=await page.evaluate(()=>scrollY);
  const tapId=await page.evaluate(()=>[...document.querySelectorAll('#shelfBody .cg-t')].find(x=>x.getBoundingClientRect().top>300).dataset.open);
  await page.click(`#shelfBody .cg-t[data-open="${tapId}"]`);await t.reader();
  ok('a tap on a tile opens that book',(await search())==='?book='+tapId);
  await page.goBack();await onShelf();await sleep(300);
  const y1=await page.evaluate(()=>scrollY);
  ok(`Back returns to the Grid at the same scroll (${y0} then ${y1})`,y0>500&&Math.abs(y1-y0)<4&&(await mode())==='grid');
  await page.click('#shelfBody [data-so="contents"]');
  ok('Contents is unchanged beside it: 120 rows',(await mode())==='contents'&&(await page.$$('#shelfBody .ct-row')).length===120);

  /* ---------- Recent (Nhat, 2026-12-23): Read lately by last opened, Added lately by added, ten each ---------- */
  await page.click('#shelfBody [data-so="recent"]');
  const recent=()=>page.evaluate(()=>[...document.querySelectorAll('#shelfBody .rc .ct-part')].map(p=>({h:p.querySelector('.ct-h').textContent,rows:[...p.querySelectorAll('.ct-row')].map(r=>({id:r.dataset.open,w:r.querySelector('.ct-m').textContent}))})));
  const rc=await recent();
  ok('Recent: Read lately, then Added lately, ten rows each, Continue above',(await pressed())==='Recent'&&rc.map(p=>p.h).join('|')==='Read lately|Added lately'&&rc.every(p=>p.rows.length===10)&&(await goText())!==null);
  ok(`Read lately starts with the chapter just opened (${tapId}), "today", then the one opened before it`,rc[0].rows[0].id===tapId&&rc[0].rows[0].w==='today'&&rc[0].rows[1].id===(tapId==='s29'?'s28':'s29'));
  ok('Added lately: the ten added last, newest first (120 down to 111)',rc[1].rows.map(r=>r.id).join()===Array.from({length:10},(_,i)=>'s'+(119-i)).join());
  await shot('saga-recent-390.png');
  await view(320);ok('Recent at 320 px: no sideways scroll',await noSide());await view(390);
  await page.click(`#shelfBody .rc-opened .ct-row[data-open="${tapId}"]`);await t.reader();
  ok('a tap on a Recent row opens that chapter',(await search())==='?book='+tapId);
  await page.goBack();await onShelf();await sleep(200);
  ok('Back returns to Recent',(await pressed())==='Recent'&&(await page.$('#shelfBody .rc'))!==null);
  ok('a shelf\'s page has no main-page Recent',(await page.$('#recentWrap .rc-main'))===null);

  /* ---------- the main page's Read lately (Nhat, 2026-12-23; 2027-01-02: no Added lately, three short rows): across every shelf, a fold kept per device ---------- */
  const mainRecent=()=>page.$$eval('#recentWrap .ct-row',rs=>rs.map(r=>({id:r.dataset.open,h:Math.round(r.getBoundingClientRect().height),sh:(r.querySelector('.ct-t small')||{}).textContent||'',w:r.querySelector('.ct-m').textContent})));
  await putMeta(['t1','a1'],{opened:5});await visit('');
  let mr=await mainRecent();
  ok('the main page shows Read lately, open, and no Added lately',await page.$eval('#recentWrap .rc-main',d=>d.open)&&(await t.text('#recentWrap summary'))==='Read lately'&&!(await t.text('#recentWrap')).includes('Added'));
  ok('three rows, one per novel or manga: Saga\'s chapter just opened, Love Unseen 3 (not its 1 and 2), then one of the two opened long ago',mr.length===3&&mr[0].id===tapId&&mr[1].id==='l3'&&['t1','a1'].includes(mr[2].id));
  ok(`it starts with the chapter just opened (${tapId}), "today"; its title names its shelf, so no shelf name after it`,mr[0].sh===''&&mr[0].w==='today');
  ok(`each row is one line, 44 px tall (${mr.map(r=>r.h)})`,mr.every(r=>r.h>=44&&r.h<=46));
  ok('Read lately sits between Continue and the shelves',await page.evaluate(()=>{const c=document.querySelector('#contWrap').getBoundingClientRect(),r=document.querySelector('#recentWrap').getBoundingClientRect(),b=document.querySelector('#shelfBody').getBoundingClientRect();return c.bottom<=r.top+1&&r.bottom<=b.top+1;}));
  const ct=await page.$eval('#contWrap .cont',e=>({h:Math.round(e.getBoundingClientRect().height),id:e.dataset.open,t:e.tagName,l:e.getAttribute('aria-label')}));
  ok(`Continue is one button, one line (${ct.h} px)`,ct.t==='BUTTON'&&ct.h>=44&&ct.h<=52&&/^Continue reading .+ read/.test(ct.l));
  await shot('main-recent-390.png');
  await view(320);ok('the main page at 320 px: no sideways scroll',await noSide());
  await view(1280,900);await shot('main-recent-1280.png');ok('and at 1280 px, still one line',(await page.$eval('#contWrap .cont',e=>e.getBoundingClientRect().height))<=52);await view(390);

  /* ---------- covers and rows drawn as you reach them (v84) ---------- */
  await page.evaluate(()=>{const b=document.querySelector('.shelf-row[data-shelf="saga"] .books');b.scrollIntoView({block:'center'});});
  const drawn=()=>page.$$eval('.shelf-row[data-shelf="saga"] .cover',c=>c.map(x=>x.dataset.open));
  const d0=(await drawn()).length;
  ok(`Saga's shelf starts with ${d0} of its 120 covers`,d0>=35&&d0<120&& /* as far as chapter 31, where the row opens, and a few more */(await t.text('.shelf-row[data-shelf="saga"] .shelf-label small'))==='120');
  for(let i=0;i<60&&(await drawn()).length<120;i++){await page.$eval('.shelf-row[data-shelf="saga"] .books',b=>{b.scrollLeft=b.scrollWidth;});await sleep(30);}
  ok('scrolling it sideways brings the rest, in order',(await drawn()).join()===Array.from({length:120},(_,i)=>'s'+i).join());
  await page.evaluate(()=>{document.querySelector('[data-v="list"]').click();});await page.waitForSelector('#shelfBody tbody tr');
  const total=await page.evaluate(()=>+document.querySelector('#stats b').textContent),rows=()=>page.$$eval('#shelfBody tbody tr',r=>r.length);
  await page.evaluate(()=>scrollTo(0,0));
  ok('the List view starts with its first 60 rows',(await rows())===60&&total>120);
  for(let i=0;i<30&&(await rows())<total;i++){await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(40);}
  ok(`scrolling down brings all ${total}, each once`,(await rows())===total&&(await page.$$eval('#shelfBody tbody tr',r=>new Set(r.map(x=>x.dataset.open)).size))===total);
  await page.evaluate(()=>{document.querySelector('[data-v="shelves"]').click();scrollTo(0,0);});

  await page.click('#recentWrap .rc-main>summary');
  ok('its title folds it, kept across a reload',await until(()=>!document.querySelector('#recentWrap .rc-main').open)&&(await (async()=>{await visit('');return page.$eval('#recentWrap .rc-main',d=>!d.open);})()));
  await page.click('#recentWrap .rc-main>summary');await until(()=>document.querySelector('#recentWrap .rc-main').open);
  await page.click(`#recentWrap .ct-row[data-open="${tapId}"]`);await t.reader();
  ok('a tap on a Read lately row opens that book',(await search())==='?book='+tapId);
  await page.goBack();await onShelf();
  await putMeta(['t1'],{title:undefined});await visit('');
  ok('a book with no title: the main page still shows its shelves and Read lately',(await page.$$('#shelfBody .shelf-row')).length>0&&(await page.$('#recentWrap .rc-main'))!==null);
  await putMeta(['t1'],{title:'Atlas of Winds',opened:0});await putMeta(['a1'],{opened:0});
  await visit('?shelf=saga');
  await page.click('#shelfBody [data-so="grid"]');

  /* ---------- select mode ---------- */
  await page.click('#bin',{button:'right'});await page.waitForSelector('#binMenu:not(.hidden)');await page.click('#binMenu [data-bm="pick"]');await page.waitForSelector('#pickBar:not(.hidden)');
  await page.evaluate(()=>scrollTo(0,0));await sleep(100);
  await page.$eval('#shelfBody .cg-t[data-open="s2"]',e=>e.scrollIntoView({block:'center',behavior:'instant'}));await sleep(100);
  await page.click('#shelfBody .cg-t[data-open="s2"]');await page.click('#shelfBody .cg-t[data-open="s3"]');
  ok('in select mode a tap picks a tile (outlined), nothing opens',(await search())==='?shelf=saga'&&await page.$$eval('#shelfBody .cg-t.picked',p=>p.map(x=>x.dataset.open).join())==='s2,s3'&&await page.$eval('#pickN',e=>e.textContent)==='2 selected'&&await page.$eval('#shelfBody .cg-t.picked',e=>getComputedStyle(e).outlineStyle==='solid'));
  await page.click('#pickCancel');

  /* ---------- a shelf of several parts, a started book, plain books ---------- */
  await visit('?shelf=fantasy');
  ok('Fantasy in reading order: Illustrations, 1, 2, 3, 10, 11, Afterword',(await labels())==='Illustrations|1|2|3|10|11|Afterword');
  const ft=await tiles(),f=id=>ft.find(x=>x.id===id);
  ok('the plain books show their titles in the small type, inside the tile',f('il').c.includes('word')&&f('af').c.includes('word')&&!f('l1').c.includes('word')&&await page.$$eval('#shelfBody .cg-t.word .cg-n',n=>n.every(x=>x.scrollWidth<=x.clientWidth+1)));
  ok('chapter 3, started and opened last: outlined, 40% over a bar 40% full',f('l3').c==='last'&&f('l3').s==='40%'&&f('l3').bar==='40%'&&f('l3').cur);
  ok('1 and 2 finished (✓), 10 and 11 unread (–)',f('l1').s==='✓'&&f('l2').s==='✓'&&f('l10').s==='–'&&f('l11').s==='–');
  ok('several parts: the series keeps its heading, "Love Unseen 2 of 5 read"',(await heads()).join('|')==='Love Unseen2 of 5 read');
  ok('Continue: 3. A Wager · 40%',(await goText())==='Continue 3. A Wager · 40%');
  await putMeta(['l10'],{progress:.25,opened:1e12-5});await visit('?shelf=fantasy');
  ok('a started book that is not the last read shows its percentage, no outline',await page.$eval('#shelfBody .cg-t[data-open="l10"]',e=>e.classList.contains('begun')&&!e.classList.contains('last')&&e.querySelector('.cg-s').textContent==='25%'&&!e.querySelector('.cg-bar')));
  await putMeta(['l10'],{progress:0,opened:0});
  await visit('?shelf=history');
  ok('two novels: two headings, each in its number order',(await heads()).join('|')==='Pride0 of 3 read|Alice0 of 2 read'&&(await labels())==='1|2|3|1|2');
  ok('nothing opened yet: no Last read chip, nor in the key',(await chips())==='All 5*|Unread'&&(await key())==='Finished|Unread');
  await visit('?shelf=travel');
  ok('a shelf with no series: "Books", titles on the tiles, no heading',await page.$eval('#shelfBody .cg-title',e=>e.textContent)==='Books'&&(await labels())==='Harbour Notes|Atlas of Winds'&&(await heads()).length===0);
  await putMeta(['t1','t2'],{finished:true,progress:1});await visit('?shelf=travel');
  await page.$eval('#shelfBody [data-cg="unread"]',e=>e.scrollIntoView({block:'center'}));   // the shelf score row pushed the chip down under the trash button
  await page.click('#shelfBody [data-cg="unread"]');
  ok('every book finished: Unread shows none and says so',(await tiles()).length===0&&await page.$eval('#shelfBody .cg-none',e=>e.offsetParent!==null&&e.textContent==='Every book here is finished.'));
  await page.click('#shelfBody [data-cg="all"]');
  ok('the line hides again under All',await page.$eval('#shelfBody .cg-none',e=>e.offsetParent===null));
  await putMeta(['t1','t2'],{finished:false,progress:0});

  /* ---------- every Look, day and night; widths ---------- */
  const looks=await page.evaluate(()=>[...document.querySelectorAll('#sLook .lk')].map(b=>b.dataset.look));
  must('the Looks are listed',looks.length>=4);
  for(const lk of looks) for(const sc of ['light','dark']){
    await setPrefs({look:lk,theme:sc});await scheme(sc);await visit('?shelf=saga');
    for(const w of [390,375,320]){
      await view(w);await page.evaluate(()=>scrollTo(0,0));
      ok(`${lk} ${sc} ${w} px: no sideways scroll, ${w===320?4:5} tiles across, the chips on screen`,await noSide()&&(await cols())===(w===320?4:5)&&await page.$$eval('#shelfBody .cg-chip',c=>c.every(x=>x.getBoundingClientRect().right<=innerWidth)));
    }
    await view(390);
    if(lk==='leather'||lk==='lotus'){
      await page.evaluate(()=>document.querySelector('#shelfBody .cg-t.last').scrollIntoView({block:'center'}));await sleep(150);
      await shot(`${lk}-390-${sc}.png`);
      await visit('?shelf=fantasy');await page.$eval('#shelfBody .cg-top',e=>e.scrollIntoView({block:'start',behavior:'instant'}));await sleep(150);await shot(`fantasy-${lk}-390-${sc}.png`);
    }
  }
  await setPrefs({look:'leather',theme:'light'});await scheme('light');await visit('?shelf=saga');
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});await sleep(200);
  ok('1280 px: no sideways scroll, nine or more tiles across, in the list\'s column',await noSide()&&(await cols())>=9&&await page.$eval('#shelfBody .cg-grid',g=>g.getBoundingClientRect().right<800));
  await page.screenshot({path:join(shots,'desktop-1280.png')});
  await page.setViewport(PHONE);
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(200);
  ok('scrolled to the end on a phone, the last row clears the bin',await page.evaluate(()=>{const b=document.querySelector('#bin').getBoundingClientRect();return [...document.querySelectorAll('#shelfBody .cg-t')].slice(-5).every(e=>{const r=e.getBoundingClientRect();return r.bottom<=b.top||r.right<=b.left||r.top>=b.bottom;});}));
});
