// The Grid view: a third choice under View, kept per device, always by shelf. A tray of Unsorted's books (newest
// first, scrolling sideways inside itself) over a tile per shelf (name, count, up to four small covers; two columns on
// a phone, more on a wide screen). Covers dragged from the tray onto a tile with a mouse and with a finger (the tile
// lights up; one write to the shelf entry and one to the state; the toast; no page scrolling needed on a phone); a tap
// or click on a book still opens it; a tap on a tile opens its shelf's page (?shelf=), from the keyboard too, and Back
// or ← All shelves comes back to the Grid; search shows the Shelves view's results; Arrange by in Grid; + New shelf;
// an empty Unsorted. Usage: node tests/browser/grid.mjs [repo dir].
// Screenshots: tests/browser/out/grid/ (390 and 1280 px, light and dark).
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,sleep,enterLocalMode,addMarkdown} from './lib.mjs';

const t=await start('grid',8165);
const {page,ok,must,vis,text,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','grid');mkdirSync(shots,{recursive:true});
const md=title=>`# ${title}\n\n`+'Plain words for a plain test book on the shelf. '.repeat(10);
const KINDLE='The Lighthouse Ledger (Harbour Tales Book 2)';
const BOOKS=['Atlas of Winds','A Ledger of Kings','Salt and Sails','The Copper Road','Night Ferries','Orchard Letters','Maps of the Interior','Quiet Harbours'];
const home=async()=>{await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');};
// Before a reload, let the writes land (IndexedDB runs a store's readwrite transactions in order)
const settle=()=>page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').get('-');tx.oncomplete=()=>{r.result.close();res();};};}));
const reload=async()=>{await sleep(150);await settle();await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');};
const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')||'{}'));
const idb=key=>page.evaluate(k=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>{r.result.close();res(g.result);};};}),key);
// counts the page's writes to its store from here on, by key
const spy=()=>page.evaluate(()=>{window.__puts={};const P=IDBObjectStore.prototype;if(P.__spied) return;P.__spied=1;
  const put=P.put;P.put=function(v,k){window.__puts[k]=(window.__puts[k]||0)+1;return put.apply(this,arguments);};});
const puts=()=>page.evaluate(()=>window.__puts);
const cov=title=>`.cover[aria-label^="${title.replace(/"/g,'\\"')}"]`;
const tileSel=id=>`#shelfBody .g-tile[data-shelf="${id}"]`;
const idOf=title=>page.$eval(cov(title),c=>c.dataset.open);
// the tray (Unsorted's books): its name, its count, its titles, its hint
const tray=()=>page.$eval('#shelfBody .g-tray',tr=>({name:tr.querySelector('.shelf-label>span').textContent,count:(tr.querySelector('.shelf-label small')||{}).textContent||'',
  books:[...tr.querySelectorAll('.c-t')].map(x=>x.textContent),hint:(tr.querySelector('.g-hint')||{}).textContent||''})).catch(()=>null);
const tiles=()=>page.$$eval('#shelfBody .g-tile',ts=>ts.map(x=>({id:x.dataset.shelf,name:x.querySelector('.g-name').textContent,count:(x.querySelector('small')||{}).textContent||'',
  minis:x.querySelectorAll('.g-mini').length,hint:!!x.querySelector('.sl-hint')})));
const tile=async id=>(await tiles()).find(x=>x.id===id);
// a point inside an element; a cover in the tray is first brought into view inside the tray (the page stays put)
const spot=sel=>page.$eval(sel,e=>{if(e.closest('.g-tray .books'))e.scrollIntoView({block:'nearest',inline:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+Math.min(r.height/2,40)};});
const toastHas=s=>until(s=>document.querySelector('#toast').classList.contains('on')&&document.querySelector('#toast').textContent.includes(s),s);
const lit=()=>page.$$eval('#shelfBody .drop',rs=>rs.map(r=>r.dataset.shelf));
const ghost=()=>page.$('.drag-ghost').then(Boolean);
const trayTop=()=>page.evaluate(()=>{const tr=document.querySelector('#shelfBody .g-tray');scrollTo(0,tr.getBoundingClientRect().top+scrollY-8);});
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
// (the tiles fade between the schemes' colours: wait that out)
const shoot=async(label,opts={})=>{for(const s of ['light','dark']){await scheme(s);await sleep(250);await page.screenshot({path:join(shots,`${label}-${s}.png`),...opts});}await scheme('light');};
const PHONE={width:390,height:844,deviceScaleFactor:2},TOUCH={...PHONE,isMobile:true,hasTouch:true},DESK={width:1280,height:900,deviceScaleFactor:1};
const noSideways=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const columns=()=>page.$$eval('#shelfBody .g-tile',ts=>new Set(ts.map(x=>Math.round(x.getBoundingClientRect().left))).size);

// Mouse: press on the cover, move past the threshold, then onto the target (a selector), and let go there.
async function mouseDrag(title,to,{drop=true}={}){
  const a=await spot(cov(title));
  await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(a.x+12,a.y+12,{steps:3});
  const b=await page.$eval(to,e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});await page.mouse.move(b.x,b.y,{steps:8});
  const r={lifted:await ghost(),lit:await lit()};
  if(drop) await page.mouse.up();
  return r;
}
// Touch: hold the cover ~0.55 s, then move the finger onto the target in steps, and lift it.
async function touchDrag(title,to){
  const a=await spot(cov(title));
  await page.evaluate(()=>{window.__tm={n:0,prevented:0};});
  await page.touchscreen.touchStart(a.x,a.y);await sleep(550);
  const lifted=await ghost(),b=await page.$eval(to,e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});
  for(let i=1;i<=8;i++) await page.touchscreen.touchMove(a.x+(b.x-a.x)*i/8,a.y+(b.y-a.y)*i/8);
  const r={lifted,lit:await lit()};await page.touchscreen.touchEnd();
  r.tm=await page.evaluate(()=>window.__tm);return r;
}
const countTouchMoves=()=>page.evaluate(()=>window.addEventListener('touchmove',e=>{window.__tm.n++;if(e.defaultPrevented)window.__tm.prevented++;},{passive:true}));
// one write to the book's shelf entry and one to its state, nothing else (the state is written a moment later)
async function wroteOnce(id){
  await until(id=>window.__puts&&window.__puts['state:'+id],id);await settle();
  const p=await puts();return Object.keys(p).length===2&&p['meta:'+id]===1&&p['state:'+id]===1;
}

await t.run(async()=>{
  await enterLocalMode(t,must);
  for(const title of BOOKS){await addMarkdown(t,title.replace(/\W/g,'')+'.md',md(title),title);await home();}
  const k=join(t.tmp,'k.html');writeFileSync(k,readFileSync(join(t.repo,'tests/fixtures/kindle-notebook.html'),'utf8'));
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');await (await page.$('#file')).uploadFile(k);
  await until(()=>document.querySelector('#det').textContent.includes('Kindle highlights'));await page.click('#impGo');await t.reader();await home();
  const NEWEST=[KINDLE,...[...BOOKS].reverse()];

  // the View control, and Grid kept per device
  ok('View offers Shelves, List and Grid',(await page.$$eval('#segView button',bs=>bs.map(b=>b.textContent).join('|')))==='Shelves|List|Grid');
  await page.click('#segView [data-v="grid"]');
  ok('Grid: a tray over a tile per shelf, and Grid is pressed',!!(await tray())&&(await tiles()).map(x=>x.name).join('|')==='Travel|Adventure|History|Finance|Fantasy|Philosophy'
    &&(await page.$eval('#segView [data-v="grid"]',b=>b.getAttribute('aria-pressed')))==='true'&&!(await page.$('#shelfBody .shelf-row')));
  ok('Grid arranges by shelf: Arrange by shows Shelf',(await page.$eval('#segGroup [aria-pressed="true"]',b=>b.dataset.g))==='shelf');
  await reload();
  ok('Grid is kept after a reload (this device\'s prefs)',(await prefs()).view==='grid'&&!!(await tray()));

  // the tray: Unsorted, newest first; the tiles: empty, none marked
  let tr=await tray();
  ok('the tray shows Unsorted\'s books, newest first, with the count',tr.name==='Unsorted'&&tr.count==='9'&&tr.books.join('|')===NEWEST.join('|'));
  ok('every tile is empty, with a hint to drag books there',(await tiles()).every(x=>x.hint&&!x.count&&!x.minis));
  ok('+ New shelf shows in Grid; Collapse all doesn\'t',await vis('#shTools [data-shelf-new]')&&!(await vis('#foldAll')));
  ok('two columns of tiles at 390 px',(await columns())===2);
  ok('no sideways scroll on the page',await noSideways());
  ok('the tray scrolls sideways inside itself',await page.$eval('#shelfBody .g-tray .books',b=>b.scrollWidth>b.clientWidth+50&&getComputedStyle(b).overflowX==='auto'));
  await trayTop();
  const fit=await page.evaluate(()=>{const tr=document.querySelector('.g-tray').getBoundingClientRect(),ts=[...document.querySelectorAll('.g-tile')];return Math.max(...ts.map(x=>x.getBoundingClientRect().bottom))-tr.top;});
  ok('the tray and every tile fit one phone screen',fit<=844-60);
  await shoot('start-390');

  // mouse: from the tray onto a tile, at phone size, without scrolling the page
  await spy();const y0=await page.evaluate(()=>scrollY);
  const atlas=await idOf('Atlas of Winds');
  const m1=await mouseDrag('Atlas of Winds',tileSel('history'),{drop:false});
  const size=await page.evaluate(()=>[document.querySelector('.drag-ghost .cover'),document.querySelector('.book.lifted .cover')].map(c=>c.getBoundingClientRect().width));
  ok('the lifted book keeps the tray\'s smaller size',size[1]<130&&Math.abs(size[0]-size[1])<12);
  await sleep(250);await shoot('drag-390');
  await page.mouse.up();
  ok('mouse: the book lifts and the tile under the pointer lights up',m1.lifted&&m1.lit.join()==='history');
  ok('mouse: dropping moves the book there, with a toast',await toastHas('Moved to History')&&!(await tray()).books.includes('Atlas of Winds')&&(await tile('history')).count==='1'&&(await tile('history')).minis===1);
  ok('mouse: … one write to the shelf entry and one to the state',await wroteOnce(atlas));
  ok('mouse: … into its state and shelf entry, never its doc',(await idb('state:'+atlas)).shelf==='history'&&(await idb('meta:'+atlas)).shelf==='history'&&!('shelf' in (await idb('doc:'+atlas))));
  ok('mouse: the page didn\'t scroll, and no ghost is left',(await page.evaluate(()=>scrollY))===y0&&!(await ghost())&&!(await lit()).length&&await vis('#shelf'));
  // the tray keeps its sideways place after a drop
  {
    await page.$eval('#shelfBody .g-tray .books',b=>{b.scrollLeft=b.scrollWidth;});const x0=await page.$eval('#shelfBody .g-tray .books',b=>b.scrollLeft);
    const last=(await tray()).books.at(-1);await mouseDrag(last,tileSel('history'));await toastHas('Moved to History');
    const x1=await page.$eval('#shelfBody .g-tray .books',b=>b.scrollLeft);
    ok('after a drop the tray stays scrolled where it was',x0>0&&x1>0&&Math.abs(x1-x0)<200);
  }
  // a click on a book in the tray opens it
  await page.click(cov('Orchard Letters'));await t.reader();
  ok('mouse: a click on a book in the tray opens it',(await page.title()).startsWith('Orchard Letters'));
  await home();
  ok('back from the book: still the Grid',!!(await tray())&&(await prefs()).view==='grid');

  // touch: hold a cover in the tray, then drag it onto a tile
  await page.setViewport(TOUCH);await reload();await countTouchMoves();await trayTop();await spy();
  const salt=await idOf('Salt and Sails');
  const t1=await touchDrag('Salt and Sails',tileSel('travel'));
  ok('touch: holding a cover lifts the book',t1.lifted);
  ok('touch: the tile under the finger lights up',t1.lit.join()==='travel');
  ok('touch: the page doesn\'t scroll while dragging',t1.tm.n>0&&t1.tm.prevented===t1.tm.n);
  ok('touch: lifting the finger moves the book, with a toast',await toastHas('Moved to Travel')&&(await tile('travel')).count==='1'&&!(await tray()).books.includes('Salt and Sails'));
  ok('touch: … one write to the shelf entry and one to the state',await wroteOnce(salt));
  // a few more, so the tiles show their covers (one a Kindle notebook's ruled one)
  for(const [title,to] of [[KINDLE,'philosophy'],['The Copper Road','history'],['Night Ferries','history'],['Maps of the Interior','travel']]){await touchDrag(title,tileSel(to));await toastHas('Moved to');}
  ok('a tile shows at most four covers, and the count',(await tile('history')).count==='4'&&(await tile('history')).minis===4&&(await tile('philosophy')).minis===1
    &&await page.$eval(tileSel('philosophy')+' .g-mini',m=>m.classList.contains('nb')));
  // a tap on a book in the tray still opens it
  await page.touchscreen.tap(...Object.values(await spot(cov('Quiet Harbours'))));await t.reader();
  ok('touch: a tap on a book in the tray opens it',(await page.title()).startsWith('Quiet Harbours'));
  await home();await trayTop();
  ok('Unsorted now holds the two books left',(await tray()).books.join('|')==='Quiet Harbours|Orchard Letters');
  await shoot('grid-390');

  // a tap on a tile opens its shelf's page (Covers: History has no series), at its top; Back comes back to the Grid
  const at=()=>page.evaluate(()=>location.search);
  const soBooks=()=>page.$$eval('#shelfBody .so .c-t',x=>x.map(e=>e.textContent).join('|'));
  await page.touchscreen.tap(...Object.values(await spot(tileSel('history'))));
  await until(()=>location.search==='?shelf=history'&&!!document.querySelector('#shelfBody .so-top'));
  ok('a tap on a tile opens its shelf\'s page, its name on top, its books in reading order, no tray',(await text('#shH1'))==='History'
    &&(await soBooks())==='Night Ferries|The Copper Road|A Ledger of Kings|Atlas of Winds'&&!(await tray()));
  ok('… scrolled to its top',(await page.evaluate(()=>scrollY))===0);
  await shoot('opened-390');
  await page.goBack();await page.waitForSelector('#shelfBody .g-tray');
  tr=await tray();
  ok('Back comes back to the Grid: Unsorted in the tray, the tiles, the address without the shelf',(await at())===''&&tr.name==='Unsorted'
    &&tr.books.join('|')==='Quiet Harbours|Orchard Letters'&&(await tiles()).length===6&&(await text('#shH1'))==='Your shelf');
  ok('… no tile marked as picked',!(await page.$('#shelfBody .g-tile[aria-pressed]')));
  // from the keyboard: Enter on an empty shelf's tile opens its page; ← All shelves comes back
  await page.focus(tileSel('finance'));await page.keyboard.press('Enter');
  await until(()=>location.search==='?shelf=finance'&&!!document.querySelector('#shelfBody .so-top'));
  ok('from the keyboard, Enter on an empty shelf\'s tile opens its page',(await text('#shH1'))==='Finance'&&(await text('#shelfBody .so .sl-hint'))==='No books on this shelf yet.');
  await page.click('#shelfBody [data-all-shelves]');await page.waitForSelector('#shelfBody .g-tray');
  ok('… and ← All shelves comes back to the Grid',(await at())===''&&(await tray()).name==='Unsorted');

  // search: one list of results, as in the Shelves view (libsearch.mjs tests it)
  await page.setViewport(PHONE);await reload();
  const search=async()=>{await page.type('#q','orchard');await until(()=>(document.querySelector('#shelfBody .lib-sum')||{}).textContent==='1 book with “orchard”');};
  const clear=()=>page.$eval('#q',i=>{i.value='';i.dispatchEvent(new Event('input'));});
  await search();
  const libRows=()=>page.$$eval('#shelfBody .lib-r',rs=>rs.map(r=>r.querySelector('.lib-t').textContent+': '+r.querySelector('.lib-a').textContent).join('|'));
  const found=await libRows();
  ok('search in Grid shows the results list in place of the tray and tiles, the View buttons aside',!(await tray())&&!(await page.$('#shelfBody .g-tile'))&&found==='Orchard Letters: Unsorted'&&!(await vis('#shTools'))&&!(await vis('#ctrl')));
  await clear();await page.click('#segView [data-v="shelves"]');await search();
  ok('… the same as the Shelves view\'s',(await libRows())===found);
  await clear();await page.click('#segView [data-v="grid"]');await search();
  await clear();
  ok('clearing the search brings the tray and tiles back',!!(await tray())&&(await tiles()).length===6&&await vis('#shTools'));
  await page.setViewport(DESK);await page.evaluate(()=>scrollTo(0,0));await shoot('grid-1280',{fullPage:true});await page.setViewport(PHONE);

  // Arrange by in Grid: Shelf stays; another choice goes to the Shelves view arranged that way
  await page.click('#segGroup [data-g="shelf"]');
  ok('choosing Shelf in Grid keeps the Grid',!!(await tray()));
  await page.click('#segGroup [data-g="title"]');
  ok('choosing Title in Grid goes to the Shelves view by title',(await prefs()).view==='shelves'&&(await prefs()).group==='title'&&!(await tray())
    &&(await page.$eval('#segView [aria-pressed="true"]',b=>b.dataset.v))==='shelves');
  await page.click('#segView [data-v="grid"]');
  ok('Grid again: by shelf, while Arrange by keeps Title for the Shelves view',!!(await tray())&&(await page.$eval('#segGroup [aria-pressed="true"]',b=>b.dataset.g))==='shelf'&&(await prefs()).group==='title');
  await page.click('#segView [data-v="shelves"]');await page.click('#segGroup [data-g="shelf"]');await page.click('#segView [data-v="grid"]');

  // + New shelf in Grid: a tile on top
  await page.click('#shTools [data-shelf-new]');await page.waitForSelector('#shelfM:not(.hidden)');await page.type('#shName','Poetry');await page.click('#shSave');
  await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
  // the page smooth-scrolls to the new tile; a drag measured mid-scroll misses its cover, so wait for it to stop
  await until(()=>new Promise(r=>{const y=scrollY;setTimeout(()=>r(scrollY===y),150);}));
  const poetry=(await tiles())[0];
  ok('+ New shelf adds a tile on top, empty',poetry.name==='Poetry'&&poetry.hint&&(await tiles()).length===7);
  // drag a tile beside another: the order is the shelves' own
  const names=async()=>(await tiles()).map(x=>x.name),was=await names();
  const mid=async i=>page.$$eval('.g-tile',(l,i)=>{l[0].scrollIntoView({block:'center'});const r=l[i].getBoundingClientRect();return {l:r.left,x:r.left+r.width/2,y:r.top+r.height/2,r:r.right};},i);
  const a0=await mid(0),a1=await mid(2);
  await page.mouse.move(a0.x,a0.y);await page.mouse.down();await page.mouse.move(a0.x+12,a0.y+12,{steps:3});await page.mouse.move(a1.r-8,a1.y,{steps:6});
  const seen=await page.evaluate(()=>[!!document.querySelector('.g-tile.drag-ghost'),!!document.querySelector('.shelf-mark:not(.hidden)')]);await page.mouse.up();
  const now=await names();
  ok('a tile dragged past the third goes there, with a line to show it, and opens nothing',seen.every(Boolean)&&now.join()===[was[1],was[2],was[0],...was.slice(3)].join()&&!!(await page.$('.g-tile'))||console.log('  got',seen,was,now));
  // finger: hold, drag back to the front
  await page.setViewport(TOUCH);await sleep(200);
  const f=await mid(2),g0=await mid(0);await page.touchscreen.touchStart(f.x,f.y);await sleep(550);
  for(let i=1;i<=8;i++) await page.touchscreen.touchMove(f.x+(g0.l+8-f.x)*i/8,f.y+(g0.y-f.y)*i/8);
  await page.touchscreen.touchEnd();
  ok('a held tile moves by finger too',(await names()).join()===was.join()||console.log('  got',await names()));
  const h=await mid(1);await page.touchscreen.touchStart(h.x,h.y);await sleep(600);await page.touchscreen.touchEnd();
  ok('a tile held and let go in place opens its dialog',await until(()=>!document.querySelector('#shelfM').classList.contains('hidden')));
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
  // Newest first: Poetry was made last, so moved to the end it comes back on top; Undo puts it back
  await page.setViewport(DESK);await sleep(200);
  const p0=await mid(0),pe=await mid(6);await page.mouse.move(p0.x,p0.y);await page.mouse.down();await page.mouse.move(p0.x+12,p0.y+12,{steps:3});await page.mouse.move(pe.r-8,pe.y,{steps:6});await page.mouse.up();
  const moved=await names();await page.click('#shNewest');const newest=await names();
  ok('Newest first puts the newest shelf on top',moved.at(-1)==='Poetry'&&newest[0]==='Poetry'||console.log('  got',moved,newest));
  await page.click('#toast button');ok('…and Undo brings the old order back',(await names()).join()===moved.join());
  await page.click('#shNewest');await page.setViewport(TOUCH);await sleep(200);

  // a wide screen: more columns; a drag from the tray at desktop size
  await page.setViewport(DESK);
  ok('1280 px: five columns or more',(await columns())>=5&&await noSideways());
  await trayTop();
  await mouseDrag('Quiet Harbours',tileSel('adventure'),{drop:false});await sleep(250);await shoot('drag-1280');
  await page.mouse.up();
  ok('a drag at desktop size moves the book too',await toastHas('Moved to Adventure')&&(await tile('adventure')).count==='1');

  // an empty Unsorted
  const left=(await tray()).books;
  for(const title of left){await trayTop();await mouseDrag(title,tileSel(poetry.id));await toastHas('Moved to Poetry');}
  tr=await tray();
  ok('an empty Unsorted: the tray says every book is on a shelf',left.length>0&&tr.name==='Unsorted'&&!tr.books.length&&!tr.count&&tr.hint==='Every book is on a shelf. Tap one to open it.');
  ok('… the tiles still show, Poetry with its books',(await tiles()).length===7&&(await tile(poetry.id)).count===String(left.length)&&(await tile(poetry.id)).minis===Math.min(4,left.length));
  await page.setViewport(PHONE);
  ok('no sideways scroll with an empty Unsorted',await noSideways());
  await trayTop();await shoot('empty-390');
  // at 320 px, still two columns and no sideways scroll
  await page.setViewport({width:320,height:700,deviceScaleFactor:2});
  ok('320 px: two columns, no sideways scroll',(await columns())===2&&await noSideways());
  await page.setViewport(PHONE);
});
