// The Notebook: every highlight on the shelf in one list. Usage: node tests/browser/notebook.mjs [repo dir]
import {start,enterLocalMode,addQuietEngine,highlightQuietEngine,addFootnoteBook,sleep} from './lib.mjs';
import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const t=await start('notebook',8122);
const {page,ok,must,vis,text,until}=t;

await t.run(async()=>{
  await enterLocalMode(t,must);

  // loading state, then the empty state
  ok('shelf has the Notebook button, not Export notes',await vis('#nbBtn')&&!(await page.$('#expShelf')));
  const loading=await page.evaluate(()=>{document.querySelector('#nbBtn').click();return document.querySelector('#nbList').textContent;});
  ok('notebook shows a loading state',loading==='Gathering your highlights…'&&await vis('#notebook')&&!(await vis('#shelf')));
  await until(()=>document.querySelector('#nbList').textContent.includes('No highlights yet'));
  ok('empty notebook explains how to highlight',(await text('#nbList'))==='No highlights yet.Select any passage while reading and pick a color.'&&!(await vis('#nbCtrl')));
  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  ok('Shelf button leaves the notebook',!(await vis('#notebook')));

  // two books: The Quiet Engine with 2 sky highlights, the older one with a note; Footnote Test with 1 sunny one
  await addQuietEngine(t,must);
  await highlightQuietEngine(t,must);
  await page.click('mark.hl.c-sky');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  await page.click('#tool [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');
  await page.type('#noteTa','Worth **rereading**. Ghi chú: đọc lại.');await page.click('#noteSave');
  ok('note saved on the highlight',(await page.$$('mark.hl.noted')).length>0&&!(await vis('#noteBox')));
  await addFootnoteBook(t,must);
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');

  const cards=()=>page.$$eval('#nbList .hcard',els=>els.length);
  const titles=()=>page.$$eval('#nbList .hcard .sec b',els=>els.map(e=>e.textContent));
  const chips=()=>page.$$eval('#nbChips .chip',els=>els.map(e=>e.textContent));
  const search=q=>page.$eval('#nbQ',(e,q)=>{e.value=q;e.dispatchEvent(new Event('input',{bubbles:true}));},q);
  const chip=f=>page.click(`#nbChips [data-f="${f}"]`);
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard',{timeout:5000});
  ok('notebook lists every highlight',await cards()===3);
  ok('notebook stats',(await text('#nbStats'))==='3 highlights · 1 note · 2 books');
  ok('newest highlight first',same(await titles(),['Footnote Test','The Quiet Engine','The Quiet Engine']));
  ok('card shows section, quote and note',(await page.$eval('#nbList .hcard:last-child',e=>e.querySelector('.nt')?.textContent))==='Worth rereading. Ghi chú: đọc lại.'&&(await text('#nbList .hcard:first-child .sec')).includes('Notes'));
  ok('chips: All, With note, one per color present',same(await chips(),['All 3','With note 1','Important 2','Lesser 1']));
  ok('a note with **b** shows bold in the card, without the asterisks',(await page.$eval('#nbList .hcard .nt b',e=>e.textContent))==='rereading'&&!(await text('#nbList')).includes('**'));
  ok('no horizontal scroll at phone width',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);await t.shot('light',{fullPage:true});
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);await t.shot('dark',{fullPage:true});
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);

  // chips, search, book filter (all re-render synchronously)
  await chip('note');
  ok('With note chip filters to 1 card',await cards()===1&&(await page.$$('#nbList .hcard .nt')).length===1);
  await chip('sun');
  ok('color chip filters (Sunny)',await cards()===1&&(await titles())[0]==='Footnote Test');
  await chip('sky');
  ok('color chip filters (Important)',await cards()===2);
  await chip('all');await search('source of the claim');
  ok('search matches quote text',await cards()===1&&(await titles())[0]==='Footnote Test');
  await search('ADA rivers');
  ok('search matches author, ignoring case',await cards()===2);
  await search('doc lai');
  ok('search matches notes, ignoring accents and đ',await cards()===1);
  await search('quíet');
  ok('search matches titles, ignoring accents',await cards()===2);
  await search('zzzz');
  ok('no-match state',(await text('#nbList'))==='Nothing matches.');
  await search('');
  const bookId=title=>page.$eval('#nbBook',(s,title)=>[...s.options].find(o=>o.text===title).value,title);
  ok('book filter lists All books and each book',same(await page.$$eval('#nbBook option',o=>o.map(x=>x.text)),['All books','Footnote Test','The Quiet Engine']));
  await page.select('#nbBook',await bookId('Footnote Test'));
  ok('book filter',await cards()===1&&(await titles())[0]==='Footnote Test');
  await page.select('#nbBook',await bookId('The Quiet Engine'));await chip('note');await search('rereading');
  ok('filters combine (book + chip + search)',await cards()===1&&same(await chips(),['All 1','With note 1','Important 1']));
  await t.shot('filtered',{fullPage:true});
  await search('source');
  ok('combined filters with no match',(await text('#nbList'))==='Nothing matches.');

  // export the whole shelf from the notebook
  await page.select('#nbBook',''); // a book filter would open the export on that book (export-pick.mjs)
  await page.click('#nbExp');await page.waitForSelector('#expM:not(.hidden)');
  await until(()=>document.querySelector('#expSum').textContent.includes('from 2 books'));
  const ex={wrap:await vis('#expScopeWrap'),sum:await text('#expSum'),prev:await text('#expPrev')};
  // the preview is in the last format picked (Markdown by default): "# My reading notes" or "My reading notes"
  ok('Export… opens the export dialog for the whole shelf (Choose books and All books offered)',ex.wrap&&await page.$eval('#expScope [aria-pressed=true]',b=>b.dataset.s)==='shelf'&&ex.sum==='3 highlights, 1 with notes, from 2 books.'&&/^(# )?my reading notes/i.test(ex.prev)&&/footnote test/i.test(ex.prev)&&/the quiet engine/i.test(ex.prev));
  await page.keyboard.press('Escape');
  ok('closing export returns to the notebook',await vis('#notebook')&&!(await vis('#expM')));

  // reopening reloads and resets the filters
  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard',{timeout:5000});
  ok('reopening resets the filters',await cards()===3&&(await page.$eval('#nbQ',e=>e.value))===''&&(await page.$eval('#nbBook',e=>e.value))==='');

  // tapping a card opens the reader at that highlight
  const inView=h=>page.$eval(`mark[data-h="${h}"]`,m=>{const r=m.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.height>0;}).catch(()=>false);
  const tap=await page.$eval('#nbList .hcard:first-child',e=>({b:e.dataset.book,h:e.dataset.hl}));
  await page.click('#nbList .hcard:first-child');await t.reader();
  ok('tapping a card opens the book at that highlight',(await text('.hero h1')).includes('Footnote')&&await inView(tap.h)&&await page.evaluate(()=>scrollY>200));
  // opening from the shelf still restores the reading position
  const pos=await page.evaluate(()=>scrollY);
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click(`.cover[data-open="${tap.b}"]`);await t.reader();
  ok('opening from the shelf restores the saved position',Math.abs(await page.evaluate(()=>scrollY)-pos)<5);
  // Enter on a focused card opens it too
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard',{timeout:5000});
  const last=await page.$eval('#nbList .hcard:last-child',e=>e.dataset.hl);
  await page.focus('#nbList .hcard:last-child');await page.keyboard.press('Enter');await t.reader();
  ok('Enter on a card opens that highlight',(await text('.hero h1')).includes('Quiet')&&await inView(last));
  /* ---------- bookmarks in the list ---------- */
  const shots=join(dirname(fileURLToPath(import.meta.url)),'out','bookmarks-notes');mkdirSync(shots,{recursive:true});
  const paraTexts={};
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  // bookmark with the b key: Quiet Engine at its top and further down, Footnote Test once; keep each paragraph's text
  const mark=async book=>{
    await page.waitForSelector('#shelf:not(.hidden)');
    await page.click(`.cover[aria-label^="${book}"]`);await t.reader();await sleep(300);
    for(const y of book==='The Quiet Engine'?[0,700]:[0]){
      await page.evaluate(y=>scrollTo(0,y),y);await sleep(400);
      const before=await page.evaluate(()=>document.querySelectorAll('#col .hp.bmk').length);
      await page.keyboard.press('b');
      await until(b=>document.querySelectorAll('#col .hp.bmk').length>b,before);
      (paraTexts[book]=paraTexts[book]||[]).push(await page.evaluate(()=>[...document.querySelectorAll('#col .hp.bmk')].pop().textContent));
    }
    await sleep(700); // the state is written about half a second after
    await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  };
  await mark('The Quiet Engine');await mark('Footnote Test');
  const bmCards=()=>page.$$eval('#nbList .bmcard',els=>els.length);
  const bmWordsOf=t12=>{const w=t12.trim().split(/\s+/);return w.slice(0,12).join(' ')+(w.length>12?'…':'');};
  await page.click('#nbBtn');await page.waitForSelector('#nbList .bmcard',{timeout:5000});
  const nbBm=paraTexts['The Quiet Engine'].length+paraTexts['Footnote Test'].length;
  ok('the Notebook lists bookmarks with the highlights',await cards()===3+nbBm&&nbBm>=3);
  ok('the stats line adds the bookmarks',(await text('#nbStats'))===`3 highlights · 1 note · 2 books · ${nbBm} bookmarks`);
  ok('chips: the Bookmarks chip comes after the colours',same(await chips(),['All '+(3+nbBm),'With note 1','Important 2','Lesser 1','Bookmarks '+nbBm]));
  const bc=await page.$$eval('#nbList .bmcard',cs=>cs.map(c=>({tag:c.querySelector('.bmtag').textContent,svg:!!c.querySelector('.bmtag svg'),b:c.querySelector('.sec b').textContent,q:c.querySelector('.q').textContent})));
  ok('a bookmark card: ribbon, "Bookmark", the book, the first 12 words of its paragraph',bc.every(c=>c.tag==='Bookmark'&&c.svg)&&bc.some(c=>c.b==='The Quiet Engine'&&c.q===bmWordsOf(paraTexts['The Quiet Engine'][0]))&&bc.some(c=>c.b==='Footnote Test'&&c.q.startsWith('A sentence that needs a source')));
  ok('newest first, bookmarks among the highlights by the time they were made',(await page.$$eval('#nbList .hcard',cs=>cs.map(c=>c.classList.contains('bmcard')?'b':'h').join('')))==='b'.repeat(nbBm)+'hhh');
  await chip('bm');
  ok('the Bookmarks chip filters to bookmarks',await cards()===nbBm&&await bmCards()===nbBm);
  await page.select('#nbBook',await bookId('Footnote Test'));
  ok('the book filter applies to bookmarks',await cards()===1&&(await titles())[0]==='Footnote Test');
  await page.select('#nbBook','');
  const tail2=paraTexts['The Quiet Engine'][0].trim().split(/\s+/).slice(-2).join(' ');
  await search(tail2);
  ok('search matches the paragraph\'s text, past the first words shown',(await bmCards())>=1&&(await titles()).includes('The Quiet Engine'));
  await search('');await chip('all');
  await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');p.hlGroup='color';localStorage.setItem('upwind:prefs',JSON.stringify(p));});
  await page.click('#nbGroup [data-hg="color"]');
  ok('grouped by colour, the bookmarks are a last group',await page.evaluate(n=>{const h=[...document.querySelectorAll('#nbList .cgh')],l=h[h.length-1];return l.classList.contains('bmhd')&&l.textContent.startsWith('Bookmarks')&&l.querySelector('small').textContent==String(n);},nbBm));
  await page.click('#nbGroup [data-hg="off"]');
  for(const w of [390,375,320]){
    await page.setViewport({width:w,height:844,deviceScaleFactor:2});await sleep(300);
    ok(`the Notebook with bookmarks at ${w} px: no sideways scroll`,await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth&&document.querySelector('#nbChips').scrollWidth<=document.querySelector('#nbChips').clientWidth+1));
  }
  await page.setViewport({width:390,height:844,deviceScaleFactor:2});await chip('bm');await sleep(300);
  await page.screenshot({path:join(shots,'notebook-390-day.png')});
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);await sleep(400);
  await page.screenshot({path:join(shots,'notebook-390-night.png')});
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1});await chip('all');await sleep(300);
  ok('at 1280 px: no sideways scroll',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  await chip('bm');await sleep(300);
  await page.screenshot({path:join(shots,'notebook-1280.png')});
  await page.setViewport({width:390,height:844,deviceScaleFactor:2});
  // a tap opens the book with that paragraph at the top
  const target=await page.$eval('#nbList .bmcard',e=>({b:e.dataset.book,p:e.dataset.pid}));
  await page.click('#nbList .bmcard');await t.reader();await sleep(400);
  ok('tapping a bookmark opens its book at the paragraph',await page.evaluate(p=>{const e=document.querySelector(`#col .hp[data-pid="${p}"]`),r=e&&e.getBoundingClientRect();return !!e&&r.top>=0&&r.top<200;},target.p));
  await page.$eval('#bHome',e=>e.click());await page.waitForSelector('#shelf:not(.hidden)');

  /* ---------- a shelf entry from before bookmarks (no bm) is counted once, then not read again ---------- */
  const bid=target.b;
  const metaBm=()=>page.evaluate(id=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get('meta:'+id);g.onsuccess=()=>{r.result.close();res(g.result.bm);};};}),bid);
  ok('every shelf entry now carries its bookmark count',(await metaBm())>=1);
  await page.evaluate(id=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const db=r.result,tx=db.transaction('kv','readwrite'),st=tx.objectStore('kv'),g=st.get('meta:'+id);
    g.onsuccess=()=>{const m=g.result;delete m.bm;st.put(m,'meta:'+id);};tx.oncomplete=()=>{db.close();res();};};}),bid);
  ok('the entry is stripped, as an old one is',(await metaBm())===undefined);
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');
  await page.evaluate(id=>{window.__reads=0;const g=IDBObjectStore.prototype.get;IDBObjectStore.prototype.get=function(k){if(k==='state:'+id) window.__reads++;return g.call(this,k);};},bid);
  const reads=()=>page.evaluate(()=>window.__reads);
  await page.click('#nbBtn');await page.waitForSelector('#nbList .bmcard',{timeout:5000});
  const first=await reads();
  ok('the Notebook still finds that book\'s bookmarks',(await bmCards())===nbBm);
  ok('its state was read twice the first time (the count, then the Notebook), and the count is written back',first===2&&(await metaBm())>=1);
  await page.$eval('#nbBack',e=>e.click());await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .bmcard',{timeout:5000});
  ok('the second time its state is read once, for the list only',(await reads())-first===1);
  await page.$eval('#nbBack',e=>e.click());await page.waitForSelector('#shelf:not(.hidden)');
  await t.shot('shelf-top');
});
