// Export of several books: Export's "Choose books" checklist (the books that have highlights, by shelf in shelf order,
// each shelf's books in Next and Previous order, a tick per shelf, each book's highlight count), "This series" in the
// reader, the Notebook's book filter carrying into the dialog as a pick, the file's books in that order and its title and
// file name ("Notes: Love Unseen" for one series, "Notes: Travel" for one shelf, else "My reading notes"), long lists
// scrolling inside the dialog, no sideways scroll at 390, 375 and 320 px in the default Look and Lotus & peach, day and night.
// Usage: node tests/browser/export-pick.mjs [repo dir]. Screenshots: tests/browser/out/export-pick/ (390 px day and night, 1280 px).
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,enterLocalMode,addMarkdown,waitForFile,sleep} from './lib.mjs';

const t=await start('export-pick',8196);
const {page,ok,must,vis,text,until}=t;
const outDir=join(dirname(fileURLToPath(import.meta.url)),'out','export-pick');mkdirSync(outDir,{recursive:true});
const md=title=>`# ${title}\n\n`+'Plain words for a plain chapter of a plain novel. '.repeat(12);
const P='Love Unseen · ';
const home=async()=>{if(await vis('#notebook')){await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');}if(!(await vis('#shelf'))){await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}};
const shelve=async id=>{await page.$eval('#barTitle',e=>e.click());await page.waitForSelector('#detM:not(.hidden)');await page.select('#dShelf',id);await page.click('#dSave');await until(()=>document.querySelector('#detM').classList.contains('hidden'));};
// add a book, give it n highlights and a shelf
const add=async(title,shelf,n=1)=>{
  await addMarkdown(t,title.replace(/\W+/g,'-')+'.md',md(title),title);
  if(n){await t.select('#col p.hp');await page.click('#tool [data-c="sky"]');await until(()=>document.querySelector('#hlCount').textContent==='1');await page.evaluate(()=>getSelection().removeAllRanges());}
  if(shelf) await shelve(shelf);
};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const settle=()=>page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const view=(w,h=844)=>page.setViewport({width:w,height:h,deviceScaleFactor:2});
const reload=async()=>{await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');await home();await settle();};
const idOf=title=>page.$eval(`.cover[aria-label^="${title}"]`,c=>c.dataset.open);
const sum=()=>text('#expSum');
const prev=()=>text('#expPrev');
const headings=()=>prev().then(p=>[...p.matchAll(/^#{1,2} (.+)$/gm)].map(m=>m[1]));
const pressed=()=>page.$eval('#expScope [aria-pressed=true]',b=>b.dataset.s);
const scopeBtns=()=>page.$$eval('#expScope button',bs=>bs.filter(b=>!b.hidden).map(b=>b.textContent));
const rows=()=>page.$$eval('#expPick .xp-shelf',s=>s.map(x=>({shelf:x.querySelector('.xp-head b').textContent,books:[...x.querySelectorAll('.xp-book')].map(b=>b.querySelector('span').textContent+'|'+b.querySelector('small').textContent)})));
// a click in script: the list scrolls under a pointer click as the focus moves, and a click can then land on its neighbour
const tick=sel=>page.$eval(`#expPick ${sel}`,e=>e.click());
const tickBook=id=>tick(`[data-book="${id}"]`);
const waitSum=re=>until(re=>new RegExp(re).test(document.querySelector('#expSum').textContent),re.source);
const openNotebookExport=async()=>{await home();await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard');await page.click('#nbExp');await page.waitForSelector('#expM:not(.hidden)');await until(()=>document.querySelector('#expSum').textContent.length>0);};
const closeExport=async()=>{await page.keyboard.press('Escape');await page.waitForFunction(()=>document.querySelector('#expM').classList.contains('hidden'));};
const fits=async label=>{
  const r=await page.evaluate(()=>{const d=document.querySelector('#expM .dlg'),l=document.querySelector('#expPick');return {page:document.documentElement.scrollWidth<=innerWidth,dlg:d.scrollWidth<=d.clientWidth,list:l.scrollWidth<=l.clientWidth,in:d.getBoundingClientRect().right<=innerWidth+.5&&d.getBoundingClientRect().left>=-.5};});
  ok(`${label}: no sideways scroll`,r.page&&r.dlg&&r.list&&r.in);
};

await t.run(async()=>{
  await scheme('light');
  await enterLocalMode(t,must);
  // Fantasy: a novel added out of number order (so the shelf shows 1, 10, 2), an Afterword behind it and an Illustrations
  // in front with no highlight; Travel: two plain books; Unsorted: one
  await add('Afterword','fantasy');
  for(const x of ['2. The Letter','10. The Storm','1. First Meeting']) await add(P+x,'fantasy');
  await add('Illustrations','fantasy',0);
  // History: two novels added interleaved
  for(const x of ['Alice · 2. The Pool of Tears','Pride · Chapter 2: The Visit','Alice · 1. Down the Rabbit-Hole','Pride · Chapter 1: Netherfield']) await add(x,'history');
  await add('Atlas of Winds','travel');await add('Harbour Notes','travel');
  await add('Stray Note');
  await home();
  const id={};for(const k of [P+'1. First Meeting',P+'2. The Letter',P+'10. The Storm','Afterword','Atlas of Winds','Harbour Notes','Stray Note','Pride · Chapter 1','Pride · Chapter 2','Alice · 1.','Alice · 2.']) id[k]=await idOf(k);

  /* the checklist, from the Notebook */
  await openNotebookExport();
  ok('from the Notebook with no filter: everything, and the choices are Choose books and All books',await pressed()==='shelf'&&JSON.stringify(await scopeBtns())==='["Choose books","All books"]'&&!(await vis('#expPick')));
  ok('whole shelf with books from several shelves is "My reading notes"',(await headings())[0]==='My reading notes');
  await page.click('#expScope [data-s=pick]');
  ok('Choose books shows the checklist, nothing ticked',await pressed()==='pick'&&await vis('#expPick')&&(await page.$$('#expPick [data-book]:checked')).length===0&&(await sum())==='Tick the books to export.');
  const r=await rows();
  ok('shelves in shelf order with Unsorted last; books with no highlights left out',JSON.stringify(r.map(x=>x.shelf))==='["Travel","History","Fantasy","Unsorted"]'&&!r.flatMap(x=>x.books).some(b=>b.startsWith('Illustrations')));
  ok('Fantasy reads in Next order (1, 2, 10, then Afterword), the chapters without the series prefix, each with its highlight count',JSON.stringify(r[2].books)===JSON.stringify(['1. First Meeting|1','2. The Letter|1','10. The Storm|1','Afterword|1']));
  ok('Travel keeps the shelf\'s own order, newest first',JSON.stringify(r[0].books)==='["Harbour Notes|1","Atlas of Winds|1"]');
  ok('under a series each chapter drops the shared prefix, as Next does; the box keeps the whole title as its name',JSON.stringify(r[1].books.map(b=>b.split('|')[0]))==='["Chapter 1: Netherfield","Chapter 2: The Visit","1. Down the Rabbit-Hole","2. The Pool of Tears"]'&&(await page.$eval(`#expPick [data-book="${id[P+'1. First Meeting']}"]`,i=>i.getAttribute('aria-label')))===P+'1. First Meeting');
  ok('What\'s pills start at the left like Format\'s',await page.evaluate(()=>{const l=e=>e.getBoundingClientRect().left;return Math.abs(l(document.querySelector('#expScope button:not([hidden])'))-l(document.querySelector('#expFmt button')))<=2;}));
  // groups: a series under its shelf, with a tick and counts on each heading
  const grp=await page.$$eval('#expPick .xp-shelf',gs=>gs.map(g=>({shelf:g.querySelector('.xp-head b').textContent,series:[...g.querySelectorAll('.xp-sub')].map(x=>x.querySelector('b').textContent+' '+x.querySelector('small').textContent),loose:g.querySelectorAll(':scope>.xp-book').length})));
  ok('each shelf lists its series as sub-headings with counts; a shelf with two novels shows two',JSON.stringify(grp.map(g=>g.series))==='[[],["Pride 0 of 2 books · 2 highlights","Alice 0 of 2 books · 2 highlights"],["Love Unseen 0 of 3 books · 3 highlights"],[]]'&&grp[2].loose===1&&grp[0].loose===2);
  ok('a shelf heading counts its books and highlights',JSON.stringify(await page.$$eval('#expPick .xp-head small',x=>x.map(e=>e.textContent)))==='["0 of 2 books · 2 highlights","0 of 4 books · 4 highlights","0 of 4 books · 4 highlights","0 of 1 book · 1 highlight"]');
  // a series tick picks only its chapters, in number order
  const tickSeries=n=>page.evaluate(n=>{[...document.querySelectorAll('#expPick .xp-sub')].find(x=>x.querySelector('b').textContent===n).querySelector('input').click();},n);
  await tickSeries('Pride');await waitSum(/from 2 books/);
  ok('ticking one series picks only its chapters, in number order, and names the file for it',(await sum())==='2 highlights, 0 with notes, from 2 books.'&&JSON.stringify(await headings())==='["Notes: Pride","Pride · Chapter 1: Netherfield","Pride · Chapter 2: The Visit"]');
  ok('the other novel stays clear, the shelf is part-way',await page.evaluate(()=>{const g=[...document.querySelectorAll('#expPick .xp-sub')].map(x=>x.querySelector('input'));return g[0].checked&&!g[0].indeterminate&&!g[1].checked&&!g[1].indeterminate&&document.querySelector('#expPick [data-shelf=history]').indeterminate;}));
  await tickBook(id['Pride · Chapter 2']);await waitSum(/1 highlight,/);
  ok('a part-picked series shows the mixed state',await page.evaluate(()=>{const i=document.querySelector('#expPick .xp-sub input');return i.indeterminate&&!i.checked&&i.closest('.xp-grp').querySelector('small').textContent==='1 of 2 books · 2 highlights';}));
  await tickSeries('Alice');await tickSeries('Pride');await waitSum(/from 4 books/);
  ok('both novels of the shelf: "Notes: History", Pride then Alice as the shelf lists them, each in number order',JSON.stringify(await headings())==='["Notes: History","Pride · Chapter 1: Netherfield","Pride · Chapter 2: The Visit","Alice · 1. Down the Rabbit-Hole","Alice · 2. The Pool of Tears"]');
  await tick('[data-shelf=history]');await waitSum(/Tick the books/);
  // two of three books
  await tickBook(id['Atlas of Winds']);await tickBook(id[P+'2. The Letter']);
  await waitSum(/from 2 books/);
  ok('picking two books: the summary and the preview follow',(await sum())==='2 highlights, 0 with notes, from 2 books.'&&JSON.stringify((await headings()).slice(1))===JSON.stringify(['Atlas of Winds',P+'2. The Letter']));
  ok('two books from two shelves: "My reading notes"',(await headings())[0]==='My reading notes');
  await tickBook(id[P+'2. The Letter']);await waitSum(/1 highlight,/);
  ok('unticking updates at once; one book is exported as itself',(await sum())==='1 highlight, 0 with notes, from 1 book.'&&(await headings())[0]==='Atlas of Winds');
  // a shelf tick
  await tickBook(id['Atlas of Winds']);await tick('[data-shelf=fantasy]');
  await waitSum(/from 4 books/);
  ok('a shelf tick picks all its books, in number order',(await sum())==='4 highlights, 0 with notes, from 4 books.'&&JSON.stringify((await headings()).slice(1))===JSON.stringify([P+'1. First Meeting',P+'2. The Letter',P+'10. The Storm','Afterword']));
  ok('one series (Afterword is on its reading path): "Notes: Love Unseen"',(await headings())[0]==='Notes: Love Unseen');
  ok('the shelf line counts 4 of 4',await page.$eval('#expPick [data-shelf=fantasy]',i=>i.checked&&!i.indeterminate&&i.closest('.xp-head').querySelector('small').textContent==='4 of 4 books · 4 highlights'));
  await tickBook(id['Afterword']);await waitSum(/from 3 books/);
  ok('unticking one book leaves its shelf tick part-way, the title unchanged',await page.$eval('#expPick [data-shelf=fantasy]',i=>!i.checked&&i.indeterminate)&&(await headings())[0]==='Notes: Love Unseen');
  // the download is named after the series
  await page.click('#expDl');
  const f=await waitForFile(t.dl,/\.md$/);
  ok('the file is love-unseen-notes.md with its books in that order',f==='love-unseen-notes.md'&&(()=>{const s=readFileSync(join(t.dl,f),'utf8');return s.startsWith('# Notes: Love Unseen')&&s.indexOf('1. First Meeting')<s.indexOf('2. The Letter')&&s.indexOf('2. The Letter')<s.indexOf('10. The Storm');})());
  // a shelf that isn't a series is named by the shelf; a mix isn't
  await tick('[data-shelf=fantasy]'); // part-way → all
  await tick('[data-shelf=fantasy]'); // all → none
  await tick('[data-shelf=travel]');await waitSum(/from 2 books/);
  ok('every book from one plain shelf: "Notes: Travel"',(await headings())[0]==='Notes: Travel');
  await tickBook(id['Stray Note']);await waitSum(/from 3 books/);
  ok('a book from another shelf too: "My reading notes"',(await headings())[0]==='My reading notes');
  await tickBook(id['Stray Note']);await tick('[data-shelf=travel]');await tick('[data-shelf=fantasy]');await tickBook(id['Afterword']);await tickBook(id['Afterword']);
  // HTML and plain text name it too
  await waitSum(/from 4 books/);
  await page.click('#expFmt [data-f=html]');await until(()=>document.querySelector('#expPrev').textContent.includes('<title>Notes: Love Unseen</title>'));
  ok('the HTML file has the same title',(await prev()).includes('<title>Notes: Love Unseen</title>')&&(await prev()).includes('<h1>Notes: Love Unseen</h1>'));
  await page.click('#expFmt [data-f=txt]');await until(()=>document.querySelector('#expPrev').textContent.startsWith('NOTES: LOVE UNSEEN'));
  ok('the plain text file has it in capitals',(await prev()).startsWith('NOTES: LOVE UNSEEN'));
  await page.click('#expFmt [data-f=md]');
  // nothing is remembered: reopening starts clean
  await closeExport();await page.click('#nbExp');await page.waitForSelector('#expM:not(.hidden)');
  ok('reopening ticks nothing and is on everything',await pressed()==='shelf'&&!(await vis('#expPick')));
  await page.click('#expScope [data-s=pick]');
  ok('the ticks were not kept',(await page.$$('#expPick [data-book]:checked')).length===0);
  await closeExport();

  /* the Notebook's book filter carries in */
  await page.select('#nbBook',id[P+'10. The Storm']);
  await page.click('#nbExp');await page.waitForSelector('#expM:not(.hidden)');await waitSum(/1 highlight/);
  ok('a book filter opens the export on that book as a pick',await pressed()==='pick'&&await vis('#expPick')&&JSON.stringify(await page.$$eval('#expPick [data-book]:checked',i=>i.map(x=>x.dataset.book)))===JSON.stringify([id[P+'10. The Storm']]));
  ok('only that book, exported as itself',(await sum())==='1 highlight, 0 with notes, from 1 book.'&&(await headings())[0]===P+'10. The Storm');
  await tick('[data-shelf=fantasy]');await waitSum(/from 4 books/);
  ok('more can be ticked from there',(await headings())[0]==='Notes: Love Unseen');
  await closeExport();
  await page.select('#nbBook','');
  await page.click('#nbExp');await page.waitForSelector('#expM:not(.hidden)');
  ok('with the filter cleared it opens on everything again',await pressed()==='shelf');
  await closeExport();

  /* This series, from the reader */
  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click(`.cover[aria-label^="${P+'2. The Letter'}"]`);await t.reader();
  await t.openDrawer('#bHl','#drawer');await page.click('#expBook');await page.waitForSelector('#expM:not(.hidden)');
  ok('in a series the reader offers This book, This series, Choose books and All books',JSON.stringify(await scopeBtns())==='["This book","This series","Choose books","All books"]'&&await pressed()==='book');
  await page.click('#expScope [data-s=series]');await waitSum(/from 4 books/);
  ok('This series: the series\' books in reading order, titled by the series',(await sum())==='4 highlights, 0 with notes, from 4 books.'&&(await headings())[0]==='Notes: Love Unseen'&&JSON.stringify((await headings()).slice(1))===JSON.stringify([P+'1. First Meeting',P+'2. The Letter',P+'10. The Storm','Afterword']));
  await page.click('#expScope [data-s=pick]');await waitSum(/1 highlight,/);
  ok('Choose books starts with the open book ticked',JSON.stringify(await page.$$eval('#expPick [data-book]:checked',i=>i.map(x=>x.dataset.book)))===JSON.stringify([id[P+'2. The Letter']]));
  await closeExport();
  await home();await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();
  await t.openDrawer('#bHl','#drawer');await page.click('#expBook');await page.waitForSelector('#expM:not(.hidden)');
  ok('a book that is in no series gets no This series',JSON.stringify(await scopeBtns())==='["This book","Choose books","All books"]');
  await closeExport();await closeDrawerSafe();

  /* sizes, Looks, day and night */
  const states=[['leather','light'],['leather','dark'],['lotus','light'],['lotus','dark']];
  for(const [lk,th] of states){
    await setPrefs({look:lk,theme:th});await scheme(th);await view(390);await reload();
    await openNotebookExport();await page.click('#expScope [data-s=pick]');await tick('[data-shelf=fantasy]');await waitSum(/from 4 books/);await settle();
    const sc=await page.$eval('#expPick',e=>({h:e.scrollHeight,c:e.clientHeight,o:getComputedStyle(e).overflowY}));
    ok(`${lk} ${th}: a long list scrolls inside the dialog`,sc.h>sc.c&&sc.o==='auto');
    for(const w of [390,375,320]){await view(w);await settle();await fits(`${lk} ${th} at ${w} px`);}
    await view(390);await settle();
    // a ticked series and its shelf's mixed tick in view: Afterword cleared, the list scrolled to Fantasy
    await tickBook(id['Afterword']);await waitSum(/from 3 books/);
    await page.$eval('#expPick [data-shelf=fantasy]',e=>{const l=document.querySelector('#expPick');l.scrollTop=e.closest('.xp-grp').offsetTop-l.offsetTop-4;});
    ok(`${lk} ${th}: the ticked series and the mixed shelf tick are in the list's view`,await page.evaluate(()=>{const l=document.querySelector('#expPick').getBoundingClientRect(),vis=e=>{const r=e.getBoundingClientRect();return r.top>=l.top-1&&r.bottom<=l.bottom+1;};const h=document.querySelector('#expPick [data-shelf=fantasy]'),sr=document.querySelector('#expPick [data-series^=fantasy]');return h.indeterminate&&sr.checked&&vis(h)&&vis(sr)&&vis(document.querySelector('#expPick [data-book]:checked'));}));
    const acts=async label=>ok(`${label}: Copy and Download are on screen`,await page.evaluate(()=>{const b=document.querySelector('#expDl').getBoundingClientRect(),c=document.querySelector('#expCopy').getBoundingClientRect();return b.bottom<=innerHeight+.5&&c.bottom<=innerHeight+.5&&b.top>=0;}));
    await acts(`${lk} ${th} at 390 x 844`);
    const tag=lk==='leather'?'':lk+'-';
    await page.screenshot({path:join(outDir,`checklist-390-${tag}${th==='light'?'day':'night'}.png`)});
    if(lk==='leather'&&th==='light'){await view(1280,900);await settle();await acts('1280 x 900');await page.screenshot({path:join(outDir,'checklist-1280.png')});await fits('1280 px');await view(390);}
    await closeExport();
  }
  // the reader's four choices at 320 px
  await setPrefs({look:'leather',theme:'light'});await scheme('light');await view(320);await reload();
  await page.click(`.cover[aria-label^="${P+'2. The Letter'}"]`);await t.reader();
  await t.openDrawer('#bHl','#drawer');await page.click('#expBook');await page.waitForSelector('#expM:not(.hidden)');
  await fits('the reader\'s four choices at 320 px');
  ok('in the reader What\'s pills start at the left like Format\'s',await page.evaluate(()=>{const l=e=>e.getBoundingClientRect().left;return Math.abs(l(document.querySelector('#expScope button:not([hidden])'))-l(document.querySelector('#expFmt button')))<=2;}));
  await page.click('#expScope [data-s=pick]');await waitSum(/1 highlight/);
  ok('at 320 px the actions stay on screen with the checklist open',await page.evaluate(()=>document.querySelector('#expDl').getBoundingClientRect().bottom<=innerHeight+.5));
  await fits('the checklist at 320 px');
  ok('the four choices fit the dialog\'s width',await page.$eval('#expScope',e=>e.getBoundingClientRect().right<=e.closest('.dlg').getBoundingClientRect().right));
});

async function closeDrawerSafe(){await page.keyboard.press('Escape');await sleep(100);}
