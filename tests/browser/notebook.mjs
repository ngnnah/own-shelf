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
  ok('its state was read once (the count comes with it), and the count is written back',first===1&&(await metaBm())>=1);
  await page.$eval('#nbBack',e=>e.click());await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .bmcard',{timeout:5000});
  ok('the second time its state is read once, for the list only',(await reads())-first===1);
  await page.$eval('#nbBack',e=>e.click());await page.waitForSelector('#shelf:not(.hidden)');
  await t.shot('shelf-top');

  /* ---------- the Notebook's own address: ?view=notebook, tab=, filter=, inbook=, topic= ---------- */
  const url=()=>{const u=new URL(page.url());return u.pathname.replace(/^.*\//,'')+u.search;};
  const q=()=>new URL(page.url()).search;
  const gone=async()=>{await page.waitForSelector('#notebook:not(.hidden)');};
  const seedKv=list=>page.evaluate(list=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
    r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');for(const [k,v] of list) s.put(v,k);tx.oncomplete=()=>{r.result.close();res();};tx.onerror=()=>rej(tx.error);};}),list);
  const qeId=await page.$eval('.cover[aria-label^="The Quiet Engine"]',e=>e.dataset.open);
  const day=Date.now();
  await seedKv([
    ['word:w1',{id:'w1',term:'lighthouse',def:'A tower with a light.',pos:'noun',defSource:'',examples:[{text:'The lighthouse stood.',s:4,e:14,bookId:qeId,pid:'x',ws:4,we:14,title:'The Quiet Engine',at:1}],added:day-3}],
    ['word:f1',{id:'f1',kind:'fact',text:'Ada wrote the first program.',bookId:qeId,title:'The Quiet Engine',added:day-2}],
    ['entry:e1',{id:'e1',text:'Lesson one #sleep',date:'2026-12-01',added:day-5,up:day-5}],
    ['entry:e2',{id:'e2',text:'Lesson two #work',date:'2026-12-02',added:day-4,up:day-4}]]);
  const nb=async(extra='')=>{await page.goto(t.base+(extra||'?view=notebook'),{waitUntil:'networkidle0'});await gone();await sleep(300);};
  const pressed=sel=>page.$$eval(sel+' [aria-pressed=true]',b=>b.map(x=>x.dataset.f??x.dataset.t));
  const tabNow=()=>page.$eval('#nbTabs [aria-selected=true]',b=>b.dataset.tab);

  // opening from the shelf pushes ?view=notebook; Back returns to the shelf in one step
  await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');p.nbTab='hl';localStorage.setItem('upwind:prefs',JSON.stringify(p));});
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard');
  ok('the Notebook button pushes ?view=notebook',q()==='?view=notebook'&&await page.evaluate(()=>history.state&&history.state.own)==='notebook');
  await chip('note');await page.waitForFunction(()=>location.search.includes('filter=note'));
  ok('a chip replaces the address: filter=note',q()==='?view=notebook&filter=note');
  await chip('sky');
  ok('a colour chip is its colour key',q()==='?view=notebook&filter=sky');
  await page.select('#nbBook',qeId);
  ok('the book filter is inbook=',q()==='?view=notebook&filter=sky&inbook='+qeId);
  await chip('all');await page.select('#nbBook','');
  ok('All and All books leave no param',q()==='?view=notebook');
  await page.click('#nbTabWd');await page.waitForSelector('#wdChips [data-f]');
  ok('the Words tab is tab=words (no filter while All)',q()==='?view=notebook&tab=words'&&(await tabNow())==='wd');
  await page.$eval('#wdChips [data-f="facts"]',b=>b.click()); // the chips are drawn again when To sort's count comes
  ok('a Words chip is filter=',q()==='?view=notebook&tab=words&filter=facts');
  await page.$eval('#wdChips [data-f="sort"]',b=>b.click());
  ok('To sort is filter=sort',q()==='?view=notebook&tab=words&filter=sort');
  await page.click('#wdChips [data-f="words"]');
  await page.select('#wdBook',qeId);
  ok('the Words book filter is inbook=',q()==='?view=notebook&tab=words&filter=words&inbook='+qeId);
  await page.click('#nbTabCp');await page.waitForSelector('#cpChips [data-t]');
  ok('Commonplace is tab=commonplace; the other tab\'s filters stay out of it',q()==='?view=notebook&tab=commonplace');
  await page.click('#cpChips [data-t]:not([data-t=""])');
  const topic=await page.$eval('#cpChips [aria-pressed=true]',b=>b.dataset.t);
  ok('a topic chip is topic=',q()==='?view=notebook&tab=commonplace&topic='+encodeURIComponent(topic)&&!!topic);
  await page.click('#cpChips [data-t=""]');
  ok('Commonplace All leaves no topic',q()==='?view=notebook&tab=commonplace');
  await page.click('#nbTabHl');await page.waitForSelector('#nbPanelHl:not(.hidden)');
  ok('back on Highlights, the tab param goes',q()==='?view=notebook');
  await page.goBack();await page.waitForSelector('#shelf:not(.hidden)');
  ok('Back from the Notebook is one step, to the shelf',url()===''||q()==='');

  // a pasted link and a reload, each tab and filter
  const cases=[
    ['?view=notebook&filter=note',async()=>(await tabNow())==='hl'&&(await pressed('#nbChips')).join()==='note'&&await cards()===1],
    ['?view=notebook&filter=sky&inbook='+qeId,async()=>(await pressed('#nbChips')).join()==='sky'&&await page.$eval('#nbBook',e=>e.value)===qeId&&await cards()===2],
    ['?view=notebook&filter=bm',async()=>(await pressed('#nbChips')).join()==='bm'],
    ['?view=notebook&tab=words&filter=facts',async()=>(await tabNow())==='wd'&&(await pressed('#wdChips')).join()==='facts'&&await page.$$eval('#wdList .fcard',e=>e.length)===1],
    ['?view=notebook&tab=words&filter=words&inbook='+qeId,async()=>(await pressed('#wdChips')).join()==='words'&&await page.$eval('#wdBook',e=>e.value)===qeId],
    ['?view=notebook&tab=words&filter=sort',async()=>(await pressed('#wdChips')).join()==='sort'],
    ['?view=notebook&tab=commonplace&topic=sleep',async()=>(await tabNow())==='cp'&&(await pressed('#cpChips')).join()==='sleep'&&await page.$$eval('#cpList .cp-card',e=>e.length)===1]];
  for(const [extra,check] of cases){
    await nb(extra);
    ok('a link opens '+extra,await check()&&q()===extra);
    await page.reload({waitUntil:'networkidle0'});await gone();await sleep(300);
    ok('a reload keeps '+extra,await check()&&q()===extra);
  }
  await nb('');
  ok('plain ?view=notebook shows everything on Highlights',(await tabNow())==='hl'&&(await pressed('#nbChips')).join()==='all'&&await cards()===3+nbBm);

  // Back from a link: the shelf; Back from a book: the Notebook with its tab, filters and scroll
  await nb('?view=notebook&filter=sky');
  await page.click('#nbList .hcard');await t.reader();
  ok('a book opened from the Notebook is ?book=',q().startsWith('?book='));
  await page.goBack();await gone();await page.waitForSelector('#nbList .hcard');
  ok('Back from a book returns to the Notebook with its filter',q()==='?view=notebook&filter=sky'&&(await pressed('#nbChips')).join()==='sky'&&await cards()===2);
  await page.click('#nbTabWd');await page.click('#wdChips [data-f="words"]');await sleep(300);
  await page.evaluate(()=>document.querySelector('#wdList .w-ex')?.click());await sleep(500);
  ok('a word\'s example opens its book',q().startsWith('?book='));
  {
    await page.goBack();await gone();await sleep(400);
    ok('Back from a book opened on Words returns to that tab and chip',q()==='?view=notebook&tab=words&filter=words'&&(await pressed('#wdChips')).join()==='words');
  }

  // an unknown value falls back to the default, quietly
  const errs=[];page.on('pageerror',e=>errs.push(e.message));
  for(const [extra,tab,chipSel,want] of [
    ['?view=notebook&tab=nope&filter=bogus','hl','#nbChips','all'],
    ['?view=notebook&filter=words','hl','#nbChips','all'],
    ['?view=notebook&tab=words&filter=sky','wd','#wdChips','all'],
    ['?view=notebook&tab=commonplace&topic=nothing-here','cp','#cpChips','']]){
    await nb(extra);
    ok('an unknown value in '+extra+' shows All',(await tabNow())===tab&&(await pressed(chipSel)).join()===want&&await page.$eval('#nbBook',e=>e.value)==='');
    ok('...and the address is tidied',q()===(tab==='hl'?'?view=notebook':'?view=notebook&tab='+(tab==='wd'?'words':'commonplace')));
  }
  await nb('?view=notebook&inbook=nosuchbook');
  ok('an unknown book shows All books and drops the param',await page.$eval('#nbBook',e=>e.value)===''&&q()==='?view=notebook'&&await cards()===3+nbBm);
  ok('none of it raised an error',errs.length===0);

  // the other routes still behave
  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  ok('Shelf on a pasted Notebook link goes to the shelf',q()==='');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard');await page.click('#nbTabWd');await page.waitForSelector('#nbPanelWd:not(.hidden)');
  await page.click('#wdStudy').catch(()=>{});await sleep(400);
  ok('Study from the Words tab still opens',await vis('#study')||!(await vis('#wdStudy')));
  await page.click('#syBack').catch(()=>{});await page.waitForSelector('#shelf:not(.hidden)');
  await page.goto(t.base+'?shelf=none',{waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),.cover',{timeout:8000}).catch(()=>{});
  ok('?shelf= still reaches the shelf',await vis('#shelf')&&!(await vis('#notebook')));
});
