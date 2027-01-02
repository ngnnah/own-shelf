// The bin and select mode on the shelf. The bin, in the bottom corner, takes a dragged cover (mouse, and touch after the
// hold) in the Shelves and Grid views, with the toolbar scrolled away: removed as Book details' Remove does ("yes" when
// it has highlights; Undo). A tap opens the Trash; a right-click or a long press opens its menu (Select books, Open
// Trash). Select books: covers picked by tap (nothing opens, nothing drags), a shelf's name picks all its books (again:
// none), Delete with one "yes" for those with highlights and one Undo for all, Cancel and Escape, search results, the
// Grid tray, the shelf-alone view. A shelf deleted with its books (the shelf dialog), Undo and the Trash's Restore
// bringing both back, and Nhat's round trip: a restored shelf of 15 books deleted, then the same backup restored.
// A Grid tile's shelf dialog by its ⋯, a right-click and a long press (a tap opens its page): rename, delete, Undo.
// Usage: node tests/browser/trashbin.mjs [repo dir]. Screenshots: tests/browser/out/trashbin/ (390 and 1280 px,
// Leather & vellum and Classic, day and night).
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('trashbin',8172);
const {page,ok,must,vis,text,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','trashbin');mkdirSync(shots,{recursive:true});
const PHONE={width:390,height:844,deviceScaleFactor:2},TOUCH={...PHONE,isMobile:true,hasTouch:true},DESK={width:1280,height:900,deviceScaleFactor:1};
const settle=()=>page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').get('-');tx.oncomplete=()=>{r.result.close();res();};};}));
const reload=async()=>{await sleep(150);await settle();await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');};
// a viewport whose hasTouch differs reloads the page: the app's last writes (an Undo's, say) land first, or the reload
// cuts them off (seen after the main merge of 2026-12-06: the Grid shelf's Undo lost, its entry left in the Trash)
const view=async v=>{await settle();await page.setViewport(v);await page.waitForSelector('#shelf:not(.hidden)');await sleep(100);};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const setLook=async look=>{await page.evaluate(l=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');p.look=l;localStorage.setItem('upwind:prefs',JSON.stringify(p));},look);await reload();};
// light and dark of what's on screen now
const shoot=async label=>{for(const s of ['light','dark']){await scheme(s);await sleep(200);await page.screenshot({path:join(shots,`${label}-${s}.png`)});}await scheme('light');};
const trash=async(fn=()=>true)=>{for(let i=0;;i++){
  const l=await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').getAll(IDBKeyRange.bound('trash:','trash:￿'));q.onsuccess=()=>{r.result.close();res(q.result);};};}));
  if(fn(l)||i>=50) return l;await sleep(100);}};
const cov=title=>`#shelfBody .cover[aria-label^="${title}"]`;
const has=async title=>!!(await page.$(cov(title)));
const rows=()=>page.$$eval('#shelfBody .shelf-row',rs=>rs.map(r=>({id:r.dataset.shelf,name:r.querySelector('.shelf-label :is(.sl-name,span)').textContent.trim(),books:[...r.querySelectorAll('.c-t')].map(x=>x.textContent)})));
const on=async name=>((await rows()).find(r=>r.name===name)||{books:[]}).books;
const names=async()=>(await rows()).map(r=>r.name).join('|');
const toastHas=s=>until(s=>document.querySelector('#toast').classList.contains('on')&&document.querySelector('#toast').textContent.includes(s),s);
const toast=()=>text('#toast');
const undo=()=>page.click('#toast button');
const hidden=sel=>until(s=>document.querySelector(s).classList.contains('hidden'),sel);
const ghost=()=>page.$('.drag-ghost').then(Boolean);
const binLit=()=>page.$eval('#bin',e=>e.classList.contains('drop'));
const binScale=()=>page.$eval('#bin',e=>e.getBoundingClientRect().width/e.offsetWidth);
// back where it belongs first: on a phone it hides on the way down the page, and returns a frame after a scroll up
const binBack=()=>page.waitForFunction(()=>{const b=document.querySelector('#bin');return !b.classList.contains('away')||document.body.classList.contains('drag-book');});
const binSpot=async()=>(await binBack(),page.$eval('#bin',e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};}));
// a point inside an element, brought into view sideways inside its shelf (the page stays put while the element shows)
const spot=(sel,scroll=true)=>page.$eval(sel,(e,scroll)=>{if(scroll)e.scrollIntoView({block:'nearest',inline:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+Math.min(r.height/2,40)};},scroll);
const noSideways=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const picks=()=>page.$$eval('#shelfBody .book.picked .c-t',l=>l.map(x=>x.textContent));
const pickN=()=>text('#pickN');
// the shelf's toolbar scrolled out of view, the Unsorted shelf at the top of the screen
const toolbarAway=()=>page.evaluate(()=>{const r=document.querySelector('#shelfBody .shelf-row,#shelfBody .g-tray');scrollTo(0,r.getBoundingClientRect().top+scrollY-4);return document.querySelector('#setBtn').getBoundingClientRect().bottom<0;});

// Mouse: press on the cover, past the threshold, onto the bin; let go there (or not)
async function mouseToBin(title,{drop=true,shot}={}){
  const a=await spot(cov(title));
  await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(a.x+12,a.y+12,{steps:3});
  const grew=await page.evaluate(()=>document.body.classList.contains('drag-book')),b=await binSpot();
  await page.mouse.move(b.x,b.y,{steps:10});await sleep(250); // the bin's transition
  const r={lifted:await ghost(),grew,lit:await binLit(),scale:await binScale()};
  if(shot) await shot();
  if(drop) await page.mouse.up();
  return r;
}
// Touch: hold the cover ~0.55 s, then move the finger onto the bin in steps, and lift it
async function touchToBin(title){
  const a=await spot(cov(title));
  await page.touchscreen.touchStart(a.x,a.y);await sleep(550);
  const lifted=await ghost(),b=await binSpot();
  for(let i=1;i<=10;i++) await page.touchscreen.touchMove(a.x+(b.x-a.x)*i/10,a.y+(b.y-a.y)*i/10);
  await sleep(200);const lit=await binLit();await page.touchscreen.touchEnd();
  return {lifted,lit};
}
async function settings(){await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');}
async function restoreFile(path){
  await settings();await page.evaluate(()=>{document.querySelector('#toast').textContent='';});
  await (await page.$('#restoreFile')).uploadFile(path);
  await until(()=>/^(Restored|Everything)/.test(document.querySelector('#toast').textContent));
}
const menuOpen=()=>vis('#binMenu');
async function startPick(){await page.click('#bin',{button:'right'});await page.waitForSelector('#binMenu:not(.hidden)');await page.click('#binMenu [data-bm="pick"]');await page.waitForSelector('#pickBar:not(.hidden)');}

const LETTERS=Array.from({length:15},(_,i)=>'Letter '+String(i+1).padStart(2,'0'));

await t.run(async()=>{
  await page.setViewport(PHONE);
  await enterLocalMode(t,must);
  // a backup of the shape Nhat restored: a new shelf (Love Unseen) holding 15 books, plus a few more books
  const bk=await page.evaluate(letters=>{
    const book=(id,title,i,shelf,hl=[])=>{const d=finalize(mdToBlocks(`# ${title}\n\n`+'Plain words for a plain test book on the shelf. '.repeat(10)),{title});d.id=id;d.added=17e11+i*6e4;d.color=i%8;
      const pid=d.blocks.find(b=>b.text&&b.t!=='h').id;
      return {meta:{id},doc:d,state:{hl:hl.map((n,k)=>({id:id+'h'+k,color:'sky',note:n,segs:[{pid,s:0,e:5}],at:d.added})),pos:0,maxP:0,done:[],shelf}};};
    const books=[...letters.map((t,i)=>book('love'+i,t,i,'love',i===2?['']:[])),
      book('u1','Atlas of Winds',20,''),book('u2','Salt and Sails',21,'',['','why it matters']),book('u3','Night Ferries',22,''),book('u4','Orchard Letters',23,''),book('t1','The Copper Road',24,'travel')];
    return {app:'upwind',version:1,exported:new Date().toISOString(),books,words:[],entries:[],
      shelves:[{id:'travel',name:'Travel'},{id:'adventure',name:'Adventure'},{id:'history',name:'History'},{id:'love',name:'Love Unseen'}]};
  },LETTERS);
  const bkFile=join(t.tmp,'own-shelf-backup-love.json');writeFileSync(bkFile,JSON.stringify(bk));
  await restoreFile(bkFile);
  ok('the made-up backup restores 20 books and the Love Unseen shelf',(await toast())==='Restored 20 books and 1 shelf'&&(await on('Love Unseen')).join()===[...LETTERS].reverse().join());

  // the bin: in the bottom corner, a tap opens the Trash
  const b0=await page.$eval('#bin',e=>{const r=e.getBoundingClientRect();return {right:innerWidth-r.right,bottom:innerHeight-r.bottom,w:r.width};});
  ok('the bin sits in the bottom corner',await vis('#bin')&&b0.right>=12&&b0.right<=20&&b0.bottom>=12&&b0.bottom<=20&&b0.w>=44);
  await page.click('#bin');await page.waitForSelector('#trashM:not(.hidden)');
  ok('a click on the bin opens the Trash',await vis('#trashM'));
  await page.click('#trashM [data-cancel]');await hidden('#trashM');

  // mouse: a book without highlights dropped on the bin, the toolbar scrolled away
  ok('the toolbar is scrolled out of view',await toolbarAway());
  let r=await mouseToBin('Atlas of Winds',{shot:()=>page.screenshot({path:join(shots,'drag-390-light.png')})});
  ok('mouse: lifting a cover grows the bin',r.lifted&&r.grew&&r.scale>1.2);
  ok('mouse: over the bin it lights up',r.lit&&r.scale>1.4);
  await toastHas('Moved to Trash');
  let tr=await trash(l=>l.length===1);
  ok('dropped on the bin: the book goes to the Trash with "Moved to Trash · Undo", no "yes" asked',(await toast())==='Moved to Trash · Undo'&&!(await has('Atlas of Winds'))&&!(await vis('#confirmM'))&&tr.length===1&&tr[0].kind==='book'&&tr[0].title==='Atlas of Winds');
  ok('the bin shrinks back after the drop',!(await page.evaluate(()=>document.body.classList.contains('drag-book')))&&!(await binLit()));
  await undo();await toastHas('Restored');
  ok('Undo puts it back',await has('Atlas of Winds')&&(await trash(l=>!l.length)).length===0);
  // let go elsewhere: nothing happens; Escape mid-drag: nothing
  r=await mouseToBin('Night Ferries',{drop:false});await page.keyboard.press('Escape');await page.mouse.up();
  ok('Escape over the bin drops nothing',await has('Night Ferries')&&!(await ghost())&&(await trash()).length===0);

  // a book with highlights asks for "yes"
  await toolbarAway();await mouseToBin('Salt and Sails');
  await page.waitForSelector('#confirmM:not(.hidden)');
  ok('dropping a book with highlights asks for "yes", as Remove does',(await text('#cfH'))==='Remove this book?'&&(await text('#cfBody')).includes('2 highlights and 1 note')&&(await text('#cfGo'))==='Remove book');
  await page.click('#confirmM [data-cancel]');await hidden('#confirmM');
  ok('Cancel keeps it',await has('Salt and Sails')&&(await trash()).length===0);

  // touch: hold, drag onto the bin
  await view(TOUCH);
  await toolbarAway();
  r=await touchToBin('Salt and Sails');
  ok('touch: after the hold the cover lifts and the bin lights up under it',r.lifted&&r.lit);
  await page.waitForSelector('#confirmM:not(.hidden)');
  await page.type('#cfInput','yes');await page.click('#cfGo');await hidden('#confirmM');
  await toastHas('Moved to Trash');
  ok('touch: "yes" moves it to the Trash',!(await has('Salt and Sails'))&&(await trash(l=>l.length===1)).length===1);
  await undo();await toastHas('Restored');
  ok('Undo brings it back with its highlights',await has('Salt and Sails')&&(await text(cov('Salt and Sails')+' .c-f')).includes('✎ 2'));

  // touch: a long press opens the menu (and not the Trash); a tap opens the Trash
  await page.evaluate(()=>scrollTo(0,0));let b=await binSpot();
  await page.touchscreen.touchStart(b.x,b.y);await sleep(700);
  const held=await menuOpen();await page.touchscreen.touchEnd();await sleep(300);
  ok('touch: a long press on the bin opens its menu, not the Trash',held&&await menuOpen()&&!(await vis('#trashM')));
  ok('the menu offers Select books and Open Trash',(await page.$$eval('#binMenu [role=menuitem]',l=>l.map(x=>x.textContent.trim()))).join()==='Select books,Open Trash');
  ok('no sideways scroll with the menu open',await noSideways());
  await page.screenshot({path:join(shots,'menu-390-light.png')});
  const out=await page.$eval('.sh-hero h1',e=>{const r=e.getBoundingClientRect();return {x:r.left+10,y:r.top+r.height/2};});
  await page.touchscreen.tap(out.x,out.y); // outside, on the heading
  ok('a tap outside closes the menu',!(await menuOpen()));
  await page.touchscreen.tap(b.x,b.y);await page.waitForSelector('#trashM:not(.hidden)',{timeout:3000}).catch(()=>{});
  ok('touch: a tap on the bin opens the Trash',await vis('#trashM'));
  await page.click('#trashM [data-cancel]');await hidden('#trashM');
  await page.touchscreen.touchStart(b.x,b.y);await sleep(700);await page.touchscreen.touchEnd();await sleep(200);
  await page.click('#binMenu [data-bm="trash"]');await page.waitForSelector('#trashM:not(.hidden)');
  ok('the menu’s Open Trash opens the Trash',await vis('#trashM')&&!(await menuOpen()));
  await page.click('#trashM [data-cancel]');await hidden('#trashM');

  // select mode by touch: a tap picks, nothing opens
  await page.touchscreen.touchStart(b.x,b.y);await sleep(700);await page.touchscreen.touchEnd();await sleep(200);
  await page.click('#binMenu [data-bm="pick"]');await page.waitForSelector('#pickBar:not(.hidden)');
  ok('Select books: the bar replaces the bin, every cover a check',await vis('#pickBar')&&!(await vis('#bin'))&&(await pickN())==='Tap books to select'&&await page.$eval('#pickDel',e=>e.disabled)
    &&(await page.$$eval('#shelfBody .cover',l=>l.every(c=>c.getAttribute('aria-pressed')==='false'))));
  let p=await spot(cov('Night Ferries'));await page.touchscreen.tap(p.x,p.y);await sleep(150);
  ok('touch: a tap picks a cover and opens nothing',(await picks()).join()==='Night Ferries'&&(await pickN())==='1 selected'&&await vis('#shelf')&&!(await vis('#reader')));
  p=await spot(cov('Orchard Letters'));await page.touchscreen.touchStart(p.x,p.y);await sleep(600);
  ok('touch: holding a cover lifts nothing',!(await ghost()));
  await page.touchscreen.touchEnd();await sleep(150);
  await page.click('#pickCancel');await hidden('#pickBar');
  ok('Cancel ends select mode',!(await vis('#pickBar'))&&await vis('#bin')&&!(await page.$('#shelfBody .cover[aria-pressed]'))&&!(await page.$('#shelfBody .picked')));

  // mouse: right-click opens the menu; Escape closes it and gives the bin its focus back
  await view(PHONE);
  await page.click('#bin',{button:'right'});await page.waitForSelector('#binMenu:not(.hidden)');
  ok('a right-click on the bin opens its menu, focus on its first item',await page.evaluate(()=>document.activeElement.dataset.bm==='pick'));
  await page.keyboard.press('ArrowDown');
  ok('arrow keys move through it',await page.evaluate(()=>document.activeElement.dataset.bm==='trash'));
  await page.keyboard.press('Escape');
  ok('Escape closes it, focus back on the bin',!(await menuOpen())&&await page.evaluate(()=>document.activeElement.id==='bin'));

  // select three (one with highlights), delete with one "yes", one Undo
  await startPick();
  for(const x of ['Salt and Sails','Night Ferries','Orchard Letters']) await page.click(cov(x));
  ok('three picked: "3 selected", Delete on',(await pickN())==='3 selected'&&!(await page.$eval('#pickDel',e=>e.disabled))&&(await picks()).sort().join()==='Night Ferries,Orchard Letters,Salt and Sails');
  await page.click(cov('Night Ferries'));
  ok('a second tap unpicks',(await pickN())==='2 selected');await page.click(cov('Night Ferries'));
  p=await spot(cov('Atlas of Winds'));
  await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+30,p.y+30,{steps:4});
  ok('mouse: nothing drags in select mode',!(await ghost()));await page.mouse.up();
  await page.click(cov('Atlas of Winds')); // that press ended as a click: unpick it again
  must('three picked',(await pickN())==='3 selected');
  ok('no sideways scroll in select mode (390)',await noSideways());
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(shots,'pick-390-light.png')});
  await page.click('#pickDel');await page.waitForSelector('#confirmM:not(.hidden)');
  ok('Delete asks for "yes" once, saying which have highlights',(await text('#cfH'))==='Remove 3 books?'&&(await text('#cfBody')).includes('This removes 3 books. “Salt and Sails” has 2 highlights and 1 note.')&&(await text('#cfGo'))==='Remove 3 books');
  await page.click('#confirmM [data-cancel]');await hidden('#confirmM');
  ok('Cancel there keeps the picks',(await pickN())==='3 selected'&&await vis('#pickBar'));
  await page.click('#pickDel');await page.waitForSelector('#confirmM:not(.hidden)');await page.type('#cfInput','yes');await page.click('#cfGo');await hidden('#confirmM');
  await toastHas('Moved 3 books');
  tr=await trash(l=>l.length===3);
  ok('"Moved 3 books to Trash · Undo", select mode over',(await toast())==='Moved 3 books to Trash · Undo'&&!(await vis('#pickBar'))&&await vis('#bin'));
  ok('three Trash entries, one per book',tr.length===3&&tr.every(e=>e.kind==='book')&&tr.find(e=>e.title==='Salt and Sails').hl===2);
  ok('they left the shelf',!(await has('Salt and Sails'))&&!(await has('Night Ferries'))&&!(await has('Orchard Letters')));
  await undo();await toastHas('Restored 3 books');
  ok('Undo restores all three',await has('Salt and Sails')&&await has('Night Ferries')&&await has('Orchard Letters')&&(await trash(l=>!l.length)).length===0);
  await settle();await reload();
  ok('… and they stay after a reload',await has('Salt and Sails')&&await has('Night Ferries')&&await has('Orchard Letters'));

  // Escape ends select mode
  await startPick();await page.click(cov('Atlas of Winds'));await page.keyboard.press('Escape');await hidden('#pickBar');
  ok('Escape ends select mode',!(await page.$('#shelfBody .picked'))&&await vis('#bin'));
  await page.click(cov('Atlas of Winds'));await t.reader();
  ok('after it a tap opens a book again',await vis('#reader'));
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');

  // a shelf's name picks all its books; again, none
  await startPick();
  await page.click('#shelfBody [data-shelf-edit="love"]');
  ok('in select mode a shelf’s name picks all its books (and opens no dialog)',(await pickN())==='15 selected'&&!(await vis('#shelfM')));
  await page.click('#shelfBody [data-shelf-edit="love"]');
  ok('again: none of them',(await pickN())==='Tap books to select');
  await page.click('#shelfBody .shelf-row[data-shelf=""] .shelf-label span');
  ok('Unsorted’s name picks Unsorted’s books',(await pickN())==='4 selected');
  await page.click('#shelfBody .shelf-row[data-shelf=""] .shelf-label span');
  // while searching: a result (or one of its snippets) picks its book, and opens nothing
  await page.type('#q','plain');await page.waitForSelector('#shelfBody .lib-b[data-open="u3"]'); // a word in every book's text
  await page.click('#shelfBody .lib-b[data-open="u3"]');await sleep(100);
  ok('while searching, a tap on a result picks its book (nothing opens)',(await pickN())==='1 selected'&&await page.$eval('#shelfBody .lib-b[data-open="u3"]',e=>e.classList.contains('picked')&&e.getAttribute('aria-pressed')==='true')&&!(await vis('#reader')));
  await page.waitForSelector('#shelfBody .lib-hit[data-at="u3"]',{timeout:8000});
  await page.$eval('#shelfBody .lib-b[data-open="u3"]',e=>e.scrollIntoView({block:'center'}));await shoot('pick-search-390');
  await page.click('#shelfBody .lib-hit[data-at="u3"]');await sleep(100); // libRender redraws as the index fills
  ok('a tap on its snippet picks it off again, and opens nothing',(await pickN())==='Tap books to select'&&!(await vis('#reader')));
  await page.click('#shelfBody .lib-b[data-open="u3"]');
  await page.$eval('#q',e=>{e.value='';e.dispatchEvent(new Event('input'));});await sleep(100);
  ok('the picks survive the search ending',(await pickN())==='1 selected'&&(await picks()).join()==='Night Ferries');
  await page.click('#pickCancel');

  // Nhat's round trip, by select mode: all of Love Unseen to the Trash, then the same backup restored
  await startPick();await page.click('#shelfBody [data-shelf-edit="love"]');
  await page.click('#pickDel');await page.waitForSelector('#confirmM:not(.hidden)');
  ok('15 books, one with a highlight: one "yes"',(await text('#cfBody')).includes('This removes 15 books. “Letter 03” has 1 highlight.'));
  await page.type('#cfInput','yes');await page.click('#cfGo');await toastHas('Moved 15 books');
  ok('the shelf is left empty',(await on('Love Unseen')).length===0&&(await trash(l=>l.length===15)).length===15);
  await restoreFile(bkFile);
  ok('restoring the same backup brings all 15 back on Love Unseen, in order',(await toast())==='Restored 15 books'&&(await on('Love Unseen')).join()===[...LETTERS].reverse().join());
  ok('… and takes them out of the Trash',(await trash(l=>!l.length)).length===0);

  // the shelf dialog: Delete shelf, then the books too
  await page.click('#shelfBody [data-shelf-edit="love"]');await page.waitForSelector('#shelfM:not(.hidden)');
  ok('a shelf with books: no choice before Delete is tapped',!(await vis('#shDelPick')));
  await page.click('#shDel');
  ok('Delete shelf: a second tap keeps the books (to Unsorted), or delete them too',(await text('#shDel'))==='Tap again to delete'&&await vis('#shDelPick')
    &&(await text('#shDelText'))==='Its 15 books go to Unsorted. Or delete them too:'&&(await text('#shDelAll'))==='Delete shelf and 15 books');
  await shoot('shelf-delete-390');
  await page.click('#shDelAll');await page.waitForSelector('#confirmM:not(.hidden)');
  ok('with a highlight among them, "yes" first',(await text('#cfH'))==='Delete Love Unseen and its 15 books?'&&(await text('#cfGo'))==='Delete shelf and books');
  await page.type('#cfInput','yes');await page.click('#cfGo');await hidden('#shelfM');
  await toastHas('Moved Love Unseen');
  tr=await trash(l=>l.length===16);
  ok('"Moved Love Unseen and its 15 books to Trash · Undo": shelf and books gone',(await toast())==='Moved Love Unseen and its 15 books to Trash · Undo'&&!(await names()).includes('Love Unseen')&&!(await has('Letter 01')));
  const sh=tr.find(e=>e.kind==='shelf');
  ok('the Trash holds the shelf (naming its books) and each book',tr.length===16&&sh&&sh.books.length===15&&tr.filter(e=>e.kind==='book').length===15);
  await undo();await toastHas('Restored');
  ok('one Undo brings back the shelf, in its place, and its books',(await names())==='Unsorted|Travel|Adventure|History|Love Unseen'&&(await on('Love Unseen')).join()===[...LETTERS].reverse().join()&&(await trash(l=>!l.length)).length===0);
  // again, then the Trash's Restore on the shelf's row
  await page.click('#shelfBody [data-shelf-edit="love"]');await page.waitForSelector('#shelfM:not(.hidden)');await page.click('#shDel');await page.click('#shDelAll');
  await page.waitForSelector('#confirmM:not(.hidden)');await page.type('#cfInput','yes');await page.click('#cfGo');await hidden('#shelfM');await trash(l=>l.length===16);
  await page.click('#bin');await page.waitForSelector('#trashM:not(.hidden)');await until(()=>document.querySelectorAll('#trashList .tr-row').length===16);
  const shRow=await page.$$eval('#trashList .tr-row',l=>l.map(x=>x.textContent.replace(/\s+/g,' ')).find(s=>s.includes('Shelf · Love Unseen')));
  ok('its Trash row says the books went with it',!!shRow&&shRow.includes('15 books deleted with it'));
  await page.evaluate(()=>[...document.querySelectorAll('#trashList .tr-row')].find(x=>x.textContent.includes('Shelf · Love Unseen')).querySelector('[data-a="restore"]').click());
  await until(()=>!document.querySelector('#trashList .tr-row'));
  ok('Restore on the shelf’s row brings its books back too, and empties the list',(await text('#trashList')).includes('The Trash is empty')&&(await trash(l=>!l.length)).length===0);
  await page.click('#trashM [data-cancel]');await hidden('#trashM');
  ok('… the shelf with its 15 books',(await on('Love Unseen')).length===15);
  // again, then the backup: Nhat's "delete the imported shelf and restore again"
  await page.click('#shelfBody [data-shelf-edit="love"]');await page.waitForSelector('#shelfM:not(.hidden)');await page.click('#shDel');await page.click('#shDelAll');
  await page.waitForSelector('#confirmM:not(.hidden)');await page.type('#cfInput','yes');await page.click('#cfGo');await hidden('#shelfM');await trash(l=>l.length===16);
  await restoreFile(bkFile);
  ok('round trip: restoring the backup brings the shelf and its 15 books back, in order',(await toast())==='Restored 15 books and 1 shelf'&&/(^|Unsorted\|)Love Unseen\|/.test(await names())&&(await on('Love Unseen')).join()===[...LETTERS].reverse().join());
  ok('round trip: nothing left in the Trash',(await trash(l=>!l.length)).length===0);
  ok('round trip: the highlight is back',(await text(cov('Letter 03')+' .c-f')).includes('✎ 1'));
  // keep the books: the second tap, as before
  await page.click('#shelfBody [data-shelf-edit="history"]');await page.waitForSelector('#shelfM:not(.hidden)');await page.click('#shDel');
  ok('an empty shelf offers no books choice',!(await vis('#shDelPick')));
  await page.click('#shDel');await hidden('#shelfM');await toastHas('Moved to Trash');await undo();await toastHas('Restored');

  // the Grid view: a tray cover onto the bin; select mode in the tray
  await page.click('#segView [data-v="grid"]');await page.waitForSelector('#shelfBody .g-tray');
  await toolbarAway();
  r=await mouseToBin('Night Ferries');
  await toastHas('Moved to Trash');
  ok('Grid: a tray cover dropped on the bin is removed',r.lifted&&r.lit&&!(await has('Night Ferries')));
  await undo();await toastHas('Restored');
  ok('Grid: Undo',await has('Night Ferries'));
  await startPick();
  await page.click(cov('Night Ferries'));
  ok('Grid: a tap on a tray cover picks it',(await pickN())==='1 selected');
  await page.click('#shelfBody .g-tray .shelf-label>span');
  ok('Grid: the tray’s name picks all of its books',(await pickN())==='4 selected');
  await page.click('#shelfBody .g-tile[data-tile="love"]');
  await until(()=>location.search==='?shelf=love'&&!!document.querySelector('#shelfBody .so-top'));
  ok('Grid: a tile opens its shelf’s page in select mode too, the picks kept',(await text('#shH1'))==='Love Unseen'&&(await pickN())==='4 selected');
  await shoot('grid-pick-opened-390');
  await page.click('#pickCancel');await page.goBack();await page.waitForSelector('#shelfBody .g-tray');

  // a Grid tile's own dialog (rename, link, move, delete): its ⋯, a right-click, a long press; a tap still opens its page
  const tileName=id=>page.$eval(`#shelfBody .g-tile[data-tile="${id}"] .g-name`,e=>e.textContent).catch(()=>null);
  const onGrid=async()=>(await page.evaluate(()=>location.search))===''&&!!(await page.$('#shelfBody .g-tray'));
  const shelfOpen=async name=>{await page.waitForSelector('#shelfM:not(.hidden)',{timeout:3000}).catch(()=>{});return await vis('#shelfM')&&(await page.$eval('#shName',i=>i.value))===name;};
  const closeShelf=async()=>{await page.click('#shelfM [data-cancel]');await hidden('#shelfM');};
  ok('Grid: no menu for Unsorted (only shelves have tiles and ⋯)',(await page.$$('#shelfBody .g-more')).length===(await page.$$('#shelfBody .g-tile')).length&&!(await page.$('#shelfBody .g-more[data-shelf-edit=""]')));
  await page.$eval('#shelfBody .g-tile[data-tile="adventure"]+.g-more',e=>e.scrollIntoView({block:'center'}));   // the shelf's fixed Trash button covers the bottom right, where a taller header can leave it
  await page.click('#shelfBody .g-tile[data-tile="adventure"]+.g-more');
  ok('Grid: a tile’s ⋯ opens its shelf’s dialog, still on the Grid',await shelfOpen('Adventure')&&await onGrid()&&await vis('#shDel')&&await vis('#shLink'));
  await page.$eval('#shName',i=>{i.value='';});await page.type('#shName','Adventures');await page.click('#shSave');await hidden('#shelfM');
  ok('Grid: rename from the tile',(await tileName('adventure'))==='Adventures');
  await page.click('#shelfBody .g-tile[data-tile="history"]',{button:'right'});
  ok('Grid: a right-click on a tile opens its dialog, still on the Grid',await shelfOpen('History')&&await onGrid());
  await closeShelf();
  await view(TOUCH);await page.click('#segView [data-v="grid"]').catch(()=>{});await page.waitForSelector('#shelfBody .g-tray');
  const dot=await page.$eval('#shelfBody .g-tile[data-tile="travel"]+.g-more',e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,o:getComputedStyle(e).opacity,x:r.left+r.width/2,y:r.top+r.height/2};});
  ok('Grid, touch: every tile shows its ⋯, a 44 px target',dot.o==='1'&&dot.w>=44&&dot.h>=44);
  let tp=await page.$eval('#shelfBody .g-tile[data-tile="travel"]',e=>{e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+40,y:r.top+r.height/2};});
  await page.touchscreen.touchStart(tp.x,tp.y);await sleep(650);await page.touchscreen.touchEnd();await sleep(250);
  ok('Grid, touch: a long press on a tile opens its dialog, still on the Grid',await shelfOpen('Travel')&&await onGrid());
  await closeShelf();
  await page.touchscreen.tap(tp.x,tp.y);await until(()=>location.search==='?shelf=travel');
  ok('Grid, touch: a tap on a tile opens its shelf’s page',(await text('#shH1'))==='Travel'&&!(await vis('#shelfM')));
  await page.goBack();await page.waitForSelector('#shelfBody .g-tray');
  await page.evaluate(()=>document.querySelector('#shelfBody .g-tiles').scrollIntoView({block:'start'}));await shoot('grid-tiles-390');
  const lv=await page.$eval('#shelfBody .g-tile[data-tile="love"]+.g-more',e=>{e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});
  await page.touchscreen.tap(lv.x,lv.y);
  ok('Grid, touch: a tap on ⋯ opens the dialog',await shelfOpen('Love Unseen'));
  await shoot('grid-tile-dialog-390');
  // delete from there: the books too, then Undo; an empty shelf, then Undo
  await page.click('#shDel');await page.click('#shDelAll');await page.waitForSelector('#confirmM:not(.hidden)');await page.type('#cfInput','yes');await page.click('#cfGo');await hidden('#shelfM');
  await toastHas('Moved Love Unseen');
  ok('Grid: Delete shelf and its books from the tile’s dialog',!(await page.$('#shelfBody .g-tile[data-tile="love"]'))&&(await trash(l=>l.length===16)).length===16);
  await undo();await toastHas('Restored');
  ok('Grid: Undo brings the tile back with its 15 books',(await page.$eval('#shelfBody .g-tile[data-tile="love"] small',e=>e.textContent).catch(()=>''))==='15'&&(await trash(l=>!l.length)).length===0);
  await page.click('#shelfBody .g-tile[data-tile="adventure"]+.g-more');await shelfOpen('Adventures');
  await page.click('#shDel');await page.click('#shDel');await hidden('#shelfM');await toastHas('Moved to Trash');
  ok('Grid: deleting an empty shelf from its tile',!(await page.$('#shelfBody .g-tile[data-tile="adventure"]')));
  await undo();await toastHas('Restored');
  ok('Grid: … and Undo',(await tileName('adventure'))==='Adventures');
  await view(PHONE);

  // the List view: rows don't drag, but select mode works on them
  await page.click('#segView [data-v="list"]');await page.waitForSelector('#shelfBody .tbl');
  await startPick();
  await page.click('#shelfBody tr[data-open="u3"]');await page.click('#shelfBody tr[data-open="u4"]');
  ok('List: a tap on a row picks it and opens nothing',(await pickN())==='2 selected'&&(await page.$$('#shelfBody tr.picked[aria-selected="true"]')).length===2&&!(await vis('#reader')));
  await page.click('#pickCancel');
  ok('List: Cancel clears the rows',!(await page.$('#shelfBody tr.picked,#shelfBody tr[aria-selected]')));
  await page.click('#segView [data-v="grid"]');await page.waitForSelector('#shelfBody .g-tray');

  // the shelf shown alone (?shelf=): select mode works there; nothing drags there, so the bin is a tap and its menu
  await page.goto(t.base+'?shelf=love',{waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');
  await until(()=>document.querySelector('#shelfBody .so'));
  await startPick();await page.click('#shelfBody [data-shelf-edit="love"]');
  ok('the shelf alone: its name picks its 15 books',(await pickN())==='15 selected');
  await page.click('#pickCancel');
  await page.click('#shelfBody [data-all-shelves]');await page.waitForSelector('#shelfBody .g-tray');
  await page.click('#segView [data-v="shelves"]');await page.waitForSelector('#shelfBody .shelf-row');

  // 320 px: no sideways scroll with the bar and the menu
  await view({width:320,height:640,deviceScaleFactor:2});
  await startPick();await page.click('#shelfBody [data-shelf-edit="love"]');
  ok('320 px: no sideways scroll in select mode, the bar inside the screen',await noSideways()&&await page.$eval('#pickBar',e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}));
  await page.click('#pickCancel');
  await page.click('#bin',{button:'right'});await page.waitForSelector('#binMenu:not(.hidden)');
  ok('320 px: the menu inside the screen',await page.$eval('#binMenu',e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.top>=0;}));
  await page.keyboard.press('Escape');

  // screenshots: 390 and 1280; Leather & vellum (the default) and Classic; day and night
  for(const look of ['leather','classic']){
    if(look==='classic') await setLook('classic');
    for(const [w,v] of [['390',PHONE],['1280',DESK]]){
      await view(v);await page.evaluate(()=>scrollTo(0,0));
      await mouseToBin('Atlas of Winds',{drop:false,shot:()=>shoot(`${look}-drag-${w}`)});
      await page.keyboard.press('Escape');await page.mouse.up();
      await page.click('#bin',{button:'right'});await page.waitForSelector('#binMenu:not(.hidden)');await shoot(`${look}-menu-${w}`);await page.keyboard.press('Escape');
      await startPick();for(const x of ['Atlas of Winds','Salt and Sails','Letter 15']) await page.click(cov(x));
      await page.evaluate(()=>scrollTo(0,0));await shoot(`${look}-pick-${w}`);await page.click('#pickCancel');
    }
  }
  ok('nothing removed by the screenshots',(await trash()).length===0&&await has('Atlas of Winds'));
});
