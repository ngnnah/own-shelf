// Scores and sizes, from Juice's design (design/juice/scores-sizes.html): a score of 1 to 7 set in Book details (five stars, then two hearts for the all-time favourites)
// (Save writes it to the reading state and the shelf entry; Clear removes it; it survives a reload and a backup round trip),
// shown as stars on the cover and as the List's Score column; Arrange by Score (unscored last, in the groups and in the List,
// whichever way the column is sorted); a size worked out from the word count at 230 words a minute, shown on the cover and
// in Details (14 and 15 minutes, 44 and 45, 3 hours and one minute over, a book with no length has none); the chips under
// the search box (Short, Medium, Long, Book, ★4+) filtering each alone, together (sizes are alternatives, ★4+ narrows) and
// with a search, Clear filters, kept until a reload; the star gold at 3:1 or better on every Look's paper and sheet, day
// and night; no sideways scroll at 390 and 320 px in every Look, day and night, nor at 1280 px. Local mode; the books come
// from a made-up backup. Screenshots: out/scores/. Usage: node tests/browser/scores.mjs [repo dir].
import {mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,sleep,enterLocalMode,waitForFile} from './lib.mjs';

const t=await start('scores',8461);
const {page,ok,must,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','scores');mkdirSync(shots,{recursive:true});
const PHONE={width:390,height:844,deviceScaleFactor:2};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const settle=()=>page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').get('-');tx.oncomplete=()=>{r.result.close();res();};};}));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);for(const k in o) if(o[k]===null) delete p[k];localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')||'{}'));
const reload=async()=>{await sleep(150);await settle();await page.goto(t.base,{waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');};
const idb=key=>page.evaluate(k=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>{r.result.close();res(g.result);};};}),key);
const noSide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const view=async w=>{await page.setViewport({...PHONE,width:w});await sleep(120);};
const cov=id=>`#shelfBody .cover[data-open="${id}"]`;
// what a cover shows: stars (filled of five), size label
const stars=id=>page.$eval(cov(id),c=>({on:c.querySelectorAll('.c-s i.on').length,all:c.querySelectorAll('.c-s i').length})).catch(()=>null);
const NOSTARS={on:0,all:0}; // an unscored cover has no star row at all
const size=id=>page.$eval(cov(id),c=>(c.querySelector('.c-z')||{}).textContent||'').catch(()=>null);
const titles=()=>page.$$eval('#shelfBody .cover .c-t',a=>a.map(x=>x.textContent));
const chip=k=>`#qf [data-qf="${k}"]`;
const pressed=()=>page.$$eval('#qf [data-qf]',bs=>bs.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.qf).join(','));
const seeing=()=>page.$$eval('#shelfBody .cover',cs=>cs.map(c=>c.dataset.open).sort().join(','));
const idsOf=(...a)=>a.sort().join(',');
const openDetails=async id=>{await page.$eval(`#shelfBody [data-edit="${id}"]`,e=>e.click());await page.waitForSelector('#detM:not(.hidden)');};
const saveDetails=async()=>{await page.click('#dSave');await until(()=>document.querySelector('#detM').classList.contains('hidden'));};
const group=g=>page.click(`#segGroup [data-g="${g}"]`);
const luma=h=>{const c=[0,2,4].map(i=>parseInt(h.slice(1+i,3+i),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
const ratio=(a,b)=>{const x=luma(a),y=luma(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
const shot=(name,o={})=>page.screenshot({path:join(shots,name),...o});

// minutes × 230 words: 14, 15, 44, 45 and 180 minutes, and 181; 3334 words is 14.49 minutes (Short), 3335 is 14.5 (Medium)
const MIN=m=>m*230;
const BOOKS=[ // id, title, words, score, shelf
  ['m14','Fourteen Minutes',MIN(14),5,'travel'],['m15','Fifteen Minutes',MIN(15),4,'travel'],['r14','Almost Fifteen',3334,3,'history'],['r15','Just Fifteen',3335,0,'history'],
  ['m44','Forty-Four Minutes',MIN(44),4,'fantasy'],['m45','Forty-Five Minutes',MIN(45),2,'fantasy'],['m180','Three Hours',MIN(180),0,'fantasy'],['m181','Three Hours One',MIN(181),4,'history'],
  ['none','No Length Known',0,0,'travel'],['tiny','Tiny',40,1,''],
];
function backup(){return page.evaluate(BOOKS=>{
  const book=([id,title,words,score,shelf],i)=>{const d=finalize(mdToBlocks(`# ${title}\n\n`+'Plain words for a plain test book on the shelf. '.repeat(4)),{title});d.id=id;d.added=17e11+i*6e4;d.color=i%8;d.words=words;
    return {meta:{id},doc:d,state:{hl:[],pos:0,maxP:0,done:[],shelf,...(score?{score}:{})}};};
  return {app:'upwind',version:1,exported:new Date().toISOString(),books:BOOKS.map(book),words:[],entries:[],
    shelves:[{id:'travel',name:'Travel'},{id:'history',name:'History'},{id:'fantasy',name:'Fantasy'}]};
},BOOKS);}

await t.run(async()=>{
  await page.setViewport(PHONE);
  await enterLocalMode(t,must);
  const file=join(t.tmp,'scores-backup.json');writeFileSync(file,JSON.stringify(await backup()));
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(file);
  await until(()=>/^Restored/.test(document.querySelector('#toast').textContent));
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#setM').classList.contains('hidden'));
  await setPrefs({look:'leather',theme:'light'});await scheme('light');await reload();

  /* ---------- the choices ---------- */
  ok('Arrange by has Score second: Shelf, Score, Date added, Date written, Author, Title',(await page.$$eval('#segGroup button',b=>b.map(x=>x.textContent).join('|')))==='Shelf|Score|Date added|Date written|Author|Title');
  ok('the chips: Short, Medium, Long, Book, ★4+, none on, under the search box',await page.$$eval('#qf [data-qf]',b=>b.map(x=>x.textContent).join('|'))==='Short|Medium|Long|Book|★4+'&&(await pressed())===''
    &&await page.evaluate(()=>document.querySelector('#qf').getBoundingClientRect().top>=document.querySelector('.search').getBoundingClientRect().bottom));

  /* ---------- sizes, from the word count ---------- */
  const sizes={};for(const [id] of BOOKS) sizes[id]=await size(id);
  ok('14 minutes is Short, 15 is Medium',sizes.m14==='Short'&&sizes.m15==='Medium');
  ok('14.49 minutes rounds to 14 (Short), 14.5 to 15 (Medium), as the "N min" shown does',sizes.r14==='Short'&&sizes.r15==='Medium');
  ok('44 minutes is Medium, 45 is Long',sizes.m44==='Medium'&&sizes.m45==='Long');
  ok('3 hours is Long, one minute over is Book',sizes.m180==='Long'&&sizes.m181==='Book');
  ok('a book with no length has no size label; a 40-word one is Short',sizes.none===''&&sizes.tiny==='Short');
  ok('a cover says its size and stars to a screen reader',await page.$eval(cov('m181'),c=>/Book, 4 stars/.test(c.getAttribute('aria-label')))&&await page.$eval(cov('m14'),c=>/Short, 5 stars/.test(c.getAttribute('aria-label'))));
  await openDetails('m181');
  ok('Details: Size box with the label, the word count and the minutes (3h 1m)',await page.$eval('#dSizeRow',r=>!r.classList.contains('hidden')&&r.querySelector('.sz-name').textContent==='Book'&&r.querySelector('.sz-meta').textContent==='41,630 words'&&r.querySelector('.sz-mins').textContent==='3h 1m'));
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  await openDetails('m44');
  ok('Details: 44 minutes shows "44 min", no hours',(await t.text('#dSizeMins'))==='44 min');
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  await openDetails('none');
  ok('Details: no length, no Size box',await page.$eval('#dSizeRow',r=>r.classList.contains('hidden')||getComputedStyle(r).display==='none'));
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#detM').classList.contains('hidden'));

  /* ---------- a score in Book details ---------- */
  ok('scores from the backup show as stars on the covers; unscored covers have none',JSON.stringify([await stars('m14'),await stars('m45'),await stars('m180'),await stars('none')])===JSON.stringify([{on:5,all:5},{on:2,all:5},NOSTARS,NOSTARS]));
  await openDetails('m180');
  ok('Details: Score row of five stars and two hearts, "Not scored", no Clear yet',(await page.$$('#dScore .sc-star')).length===7&&(await page.$$('#dScore .sc-heart')).length===2&&(await t.text('#dScoreNote'))==='Not scored'&&await page.$eval('#dScoreClear',b=>b.offsetParent===null));
  await page.click('#dScore [data-score="4"]');
  ok('tapping the fourth star fills four, says nothing for 4 and shows Clear',await page.$$eval('#dScore .sc-star.on',s=>s.length)===4&&(await t.text('#dScoreNote'))===''&&await page.$eval('#dScoreClear',b=>b.offsetParent!==null)
    &&await page.$$eval('#dScore .sc-star',s=>s.map(x=>x.getAttribute('aria-checked')).join())==='false,false,false,true,false,false,false');
  await page.click('#dScore [data-score="2"]');
  ok('another star changes it',await page.$$eval('#dScore .sc-star.on',s=>s.length)===2);
  await page.click('#dScore [data-score="5"]');
  await shot('details-390.png');
  await saveDetails();
  ok('Save: five stars on the cover',JSON.stringify(await stars('m180'))===JSON.stringify({on:5,all:5}));
  ok('stored in the reading state and the shelf entry, as the shelf is',(await idb('state:m180')).score===5&&(await idb('meta:m180')).score===5);
  await reload();
  ok('it survives a reload',JSON.stringify(await stars('m180'))===JSON.stringify({on:5,all:5}));
  await openDetails('m180');
  ok('Details opens on it, 5 is "Great"',(await t.text('#dScoreNote'))==='Great'&&await page.$$eval('#dScore .sc-star.on',s=>s.length)===5);
  await page.click('#dScoreClear');
  ok('Clear: no stars, "Not scored", Clear gone',await page.$$eval('#dScore .sc-star.on',s=>s.length)===0&&(await t.text('#dScoreNote'))==='Not scored'&&await page.$eval('#dScoreClear',b=>b.offsetParent===null));
  await saveDetails();
  ok('Save: the cover has no stars; the state and shelf entry hold no score',JSON.stringify(await stars('m180'))===JSON.stringify(NOSTARS)&&!(await idb('state:m180')).score&&!(await idb('meta:m180')).score);
  await reload();
  ok('cleared stays cleared after a reload',JSON.stringify(await stars('m180'))===JSON.stringify(NOSTARS));
  await openDetails('m14');await page.click('#dScore [data-score="1"]');await page.keyboard.press('Escape');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  ok('a tap outside or Escape saves a changed score, like the other fields',JSON.stringify(await stars('m14'))===JSON.stringify({on:1,all:5})&&(await idb('state:m14')).score===1);
  await openDetails('m14');await page.click('#dScore [data-score="4"]');await page.click('#detM [data-cancel]');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  ok('Cancel drops a changed score',JSON.stringify(await stars('m14'))===JSON.stringify({on:1,all:5}));
  await openDetails('m14');await page.click('#dScore [data-score="5"]');await saveDetails();
  // the open book: Details from the reader saves the score through the reader's own state (saveState), to the same fields
  await page.click(cov('tiny'));await t.reader();
  await page.click('.hero .ed').catch(()=>{});
  await page.waitForSelector('#detM:not(.hidden)',{timeout:3000}).catch(()=>{});
  if(await t.vis('#detM')){
    await page.click('#dScore [data-score="2"]');await saveDetails();
    for(let i=0;i<30&&((await idb('state:tiny')).score!==2||(await idb('meta:tiny')).score!==2);i++) await sleep(100);
    ok('the open book: a score set from the reader\'s Details is saved to its state and shelf entry',(await idb('state:tiny')).score===2&&(await idb('meta:tiny')).score===2);
  } else ok('the open book: Details opens from the reader\'s heading',false);
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  ok('back on the shelf the cover shows two stars',JSON.stringify(await stars('tiny'))===JSON.stringify({on:2,all:5}));
  await openDetails('tiny');await page.click('#dScore [data-score="1"]');await saveDetails();
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await page.click('#backupBtn');
  const bkf=await waitForFile(t.dl,/^own-shelf-backup-.*\.json$/);
  const bk=bkf&&JSON.parse(readFileSync(join(t.dl,bkf),'utf8'));
  ok('a backup carries each score in the book\'s state',bk&&bk.books.find(x=>x.doc.id==='m14').state.score===5&&bk.books.find(x=>x.doc.id==='tiny').state.score===1&&!bk.books.find(x=>x.doc.id==='m180').state.score);
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#setM').classList.contains('hidden'));

  /* ---------- Arrange by Score ---------- */
  await group('score');
  const labelsOf=()=>page.$$eval('#shelfBody .shelf-label',h=>h.map(x=>x.textContent.replace(/\d+$/,'')));
  ok('Arrange by Score: groups 5 stars … Not scored, unscored last',(await labelsOf()).join('|')==='5 stars|4 stars|3 stars|2 stars|1 star|Not scored'&&(await prefs()).group==='score');
  ok('within a group, by title; the unscored are the last group',(await titles()).join('|')==='Fourteen Minutes|Fifteen Minutes|Forty-Four Minutes|Three Hours One|Almost Fifteen|Forty-Five Minutes|Tiny|Just Fifteen|No Length Known|Three Hours');
  await page.click('#segView [data-v="list"]');await group('shelf');await group('score');await page.waitForSelector('.tbl');
  const rows=()=>page.$$eval('.tbl tbody tr .tt',r=>r.map(x=>x.textContent));
  ok('List: Arrange by Score puts the highest first, unscored last',(await rows()).slice(0,4).join('|').startsWith('Fourteen Minutes')&&(await rows()).slice(-3).every(x=>['Just Fifteen','No Length Known','Three Hours'].includes(x)));
  ok('List: a Score column last, with its stars; unscored show a dash',await page.$$eval('.tbl th button',b=>b[b.length-1].textContent.replace(/ [↑↓]/,''))==='Score'&&await page.$$eval('.tbl tbody tr',rs=>rs.every(r=>{const c=r.querySelector('td.c-score');return c&&(c.querySelectorAll('.c-s i.on').length>0||c.textContent.trim()==='—');})));
  ok('List: each score cell says its stars',await page.$eval('.tbl tbody tr td.c-score',c=>c.getAttribute('aria-label')==='5 stars'));
  ok('the sorted header says descending',(await page.$eval('.tbl [data-sort="score"]',e=>e.getAttribute('aria-sort')))==='descending');
  await page.click('.tbl [data-sort="score"]');
  const asc=await rows();
  ok('the column clicked again goes lowest first, still unscored last',(await page.$eval('.tbl [data-sort="score"]',e=>e.getAttribute('aria-sort')))==='ascending'&&asc[0]==='Tiny'&&asc.slice(-3).every(x=>['Just Fifteen','No Length Known','Three Hours'].includes(x)));
  await page.click('.tbl [data-sort="score"]');
  ok('the list fits a phone: no sideways scroll for the page, the table inside its box',await noSide());
  await shot('list-390.png');
  await page.click('#segView [data-v="grid"]');
  ok('Grid is still by shelf',(await page.$eval('#segGroup [aria-pressed="true"]',b=>b.dataset.g))==='shelf');
  await page.click('#segView [data-v="shelves"]');await group('shelf');

  /* ---------- the chips ---------- */
  const all=idsOf(...BOOKS.map(b=>b[0]));
  await page.click(chip('Short'));
  ok('Short: under 15 minutes',(await pressed())==='Short'&&(await seeing())===idsOf('m14','r14','tiny'));
  await page.click(chip('Medium'));
  ok('Short and Medium together: either',(await pressed())==='Short,Medium'&&(await seeing())===idsOf('m14','r14','tiny','m15','r15','m44'));
  await page.click(chip('Short'));await page.click(chip('Medium'));
  ok('both off again shows everything',(await pressed())===''&&(await seeing())===all);
  await page.click(chip('Medium'));
  ok('Medium: 15 to 44 minutes',(await seeing())===idsOf('m15','r15','m44'));
  await page.click(chip('Medium'));await page.click(chip('Long'));
  ok('Long: 45 minutes to 3 hours',(await seeing())===idsOf('m45','m180'));
  await page.click(chip('Long'));await page.click(chip('Book'));
  ok('Book: over 3 hours',(await seeing())===idsOf('m181'));
  await page.click(chip('Book'));await page.click(chip('star4'));
  ok('★4+: four stars or five (the unscored are out)',(await seeing())===idsOf('m14','m15','m44','m181'));
  await page.click(chip('Medium'));
  ok('★4+ with Medium: both must hold',(await pressed())==='Medium,star4'&&(await seeing())===idsOf('m15','m44'));
  await page.click(chip('Medium'));await page.click(chip('Long'));
  ok('★4+ with Long: no Long book scores 4 or more now, so none, and a Clear filters button',(await seeing())===''&&await page.$eval('#shelfBody .empty',e=>/No books match those filters/.test(e.textContent)&&!!e.querySelector('[data-qf-clear]')));
  await page.click('#shelfBody [data-qf-clear]');
  ok('Clear filters turns every chip off and shows the shelf',(await pressed())===''&&(await seeing())===all);
  await page.click(chip('Short'));await page.click(chip('Medium'));await page.click(chip('star4'));
  ok('Shelves view: a shelf with nothing to show is left out while filtering (Short or Medium and ★4+)',(await seeing())===idsOf('m14','m15','m44')&&await page.$$eval('#shelfBody .shelf-row',r=>r.every(x=>x.querySelector('.cover'))));
  // with a search: the results are filtered by the chips too
  await page.type('#q','minutes');await until(()=>{const s=document.querySelector('#shelfBody .lib-sum');return s&&!/Searching/.test(s.textContent)&&document.querySelector('#shelfBody .lib-list');});
  const found=()=>page.$$eval('#shelfBody .lib-b .lib-t',a=>a.map(x=>x.textContent).sort().join('|'));
  ok('search with chips: "minutes" among Short or Medium, 4+ stars',(await found())==='Fifteen Minutes|Forty-Four Minutes|Fourteen Minutes'&&await page.$eval('#qf',q=>q.offsetParent!==null));
  await page.click(chip('Short'));
  ok('search narrowed by a chip toggled while searching',await until(()=>document.querySelectorAll('#shelfBody .lib-b').length===2)&&(await found())==='Fifteen Minutes|Forty-Four Minutes');
  await page.click(chip('Medium'));
  ok('Short off, ★4+ alone: the three "minutes" books scoring 4 or more',await until(()=>document.querySelectorAll('#shelfBody .lib-b').length===3)&&(await found())==='Fifteen Minutes|Forty-Four Minutes|Fourteen Minutes');
  await page.click(chip('star4'));await page.click(chip('Medium'));
  ok('Medium alone: the two Medium "minutes" books',(await pressed())==='Medium'&&await until(()=>document.querySelectorAll('#shelfBody .lib-b').length===2)&&(await found())==='Fifteen Minutes|Forty-Four Minutes');
  await page.click(chip('Medium'));
  ok('no chip: the search alone, all four "minutes" books',(await pressed())===''&&await until(()=>document.querySelectorAll('#shelfBody .lib-b').length===4));
  await page.click(chip('Book'));await page.click(chip('star4'));
  await page.type('#q',' zzz');
  ok('search with nothing found says so',await until(()=>/Nothing on the shelf matches/.test(document.querySelector('#shelfBody').textContent)));
  await page.click('#qClear');await page.waitForFunction(()=>!document.querySelector('#shelfBody .lib-list'));
  ok('clearing the search keeps the chips (Book, ★4+) and the shelf they show',(await pressed())==='Book,star4'&&(await seeing())===idsOf('m181'));
  await page.click(chip('Book'));await page.click(chip('star4'));
  // chips are not kept: not in prefs, gone after a reload
  await page.click(chip('Long'));
  ok('the chips are not in prefs',!JSON.stringify(await prefs()).includes('Long')&&!('qf' in (await prefs())));
  await reload();
  ok('after a reload no chip is on and the whole shelf shows',(await pressed())===''&&(await seeing())===all);
  await page.click(chip('Short'));await page.click('#segView [data-v="list"]');await page.waitForSelector('.tbl');
  ok('List: the chips filter the rows',(await rows()).length===3);
  await page.click('#segView [data-v="grid"]');await page.waitForSelector('#shelfBody .g-tray,#shelfBody .g-tiles');
  ok('Grid: the chips filter the books it shows',await page.$$eval('#shelfBody .cover',c=>c.length)<=3);
  await page.click('#segView [data-v="shelves"]');await page.click(chip('Short'));

  /* ---------- scores 6 and 7: all-time favourites ---------- */
  await page.setViewport(PHONE);await setPrefs({look:'leather',theme:'light',view:'shelves',group:'shelf'});await scheme('light');await reload();
  const hearts=id=>page.$eval(cov(id),c=>({stars:c.querySelectorAll('.c-s i:not(.h)').length,on:c.querySelectorAll('.c-s i.on:not(.h)').length,hearts:c.querySelectorAll('.c-s i.h').length})).catch(()=>null);
  await openDetails('m180');await page.click('#dScore [data-score="7"]');
  ok('Details: heart 2 is 7, five stars and both hearts on, "All-time favourite", labelled',await page.$$eval('#dScore .sc-star.on',s=>s.length)===7&&(await t.text('#dScoreNote'))==='All-time favourite'
    &&await page.$eval('#dScore [data-score="7"]',b=>b.getAttribute('aria-label')==='7, all-time favourite'&&b.getAttribute('aria-checked')==='true')&&await page.$eval('#dScore [data-score="5"]',b=>b.getAttribute('aria-label')==='5 stars, great'));
  await page.click('#dScore [data-score="6"]');
  ok('heart 1 is 6: five stars and one heart on',await page.$$eval('#dScore .sc-star.on',s=>s.length)===6&&await page.$eval('#dScore [data-score="7"]',b=>!b.classList.contains('on')));
  await page.click('#dScore [data-score="7"]');
  const hit=await page.$$eval('#dScore .sc-star',b=>b.map(x=>{const r=x.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];}));
  ok('the picker at 390 px: every mark a tap target at least 36 wide and 44 tall, the row not wider than the dialog',hit.every(([w,h])=>w>=36&&h>=44)&&await noSide());
  await shot('scores7-details-picker-390.png');
  await saveDetails();
  ok('Save: a 7 shows five stars and two hearts on the cover',JSON.stringify(await hearts('m180'))===JSON.stringify({stars:5,on:5,hearts:2})&&(await idb('state:m180')).score===7&&(await idb('meta:m180')).score===7);
  await openDetails('tiny');await page.click('#dScore [data-score="6"]');await saveDetails();
  ok('a 6 shows five stars and one heart',JSON.stringify(await hearts('tiny'))===JSON.stringify({stars:5,on:5,hearts:1}));
  ok('a 5 has five stars and no hearts; a 4 shows four on of five and no hearts',JSON.stringify(await hearts('m14'))===JSON.stringify({stars:5,on:5,hearts:0})&&JSON.stringify(await hearts('m15'))===JSON.stringify({stars:5,on:4,hearts:0}));
  ok('a cover says "7, all-time favourite" to a screen reader',await page.$eval(cov('m180'),c=>/7, all-time favourite/.test(c.getAttribute('aria-label'))));
  await reload();
  ok('a book scored 7 survives a reload',JSON.stringify(await hearts('m180'))===JSON.stringify({stars:5,on:5,hearts:2})&&(await idb('state:m180')).score===7);
  ok('the ★4+ chip takes 4 to 7',await (async()=>{await page.click(chip('star4'));const r=(await seeing())===idsOf('m14','m15','m44','m181','m180','tiny');await page.click(chip('star4'));return r;})());
  await group('score');
  ok('Arrange by Score: 7 · All-time favourite, 6 · All-time favourite, 5 stars … 2 stars, Not scored',(await labelsOf()).join('|')==='7 · All-time favourite|6 · All-time favourite|5 stars|4 stars|3 stars|2 stars|Not scored');
  await page.click('#segView [data-v="list"]');await page.waitForSelector('.tbl');
  ok('List: the 7 is first, then the 6, then the 5',(await rows()).slice(0,3).join('|')==='Three Hours|Tiny|Fourteen Minutes');
  ok('List: the 7 cell has five stars and two hearts and says so; a 5 has no hearts',await page.$eval('.tbl tbody tr td.c-score',c=>c.getAttribute('aria-label')==='7, all-time favourite'&&c.querySelectorAll('.c-s i:not(.h)').length===5&&c.querySelectorAll('.c-s i.h').length===2)
    &&await page.$eval('.tbl tbody tr:nth-child(3) td.c-score',c=>c.querySelectorAll('.c-s i.h').length===0));
  await page.click('.tbl [data-sort="score"]');
  ok('List: lowest first puts the 7 and 6 last of the scored, the unscored still last',await (async()=>{const r=await rows();return r.indexOf('Three Hours')>r.indexOf('Tiny')&&r.indexOf('Tiny')>r.indexOf('Fourteen Minutes')&&['Just Fifteen','No Length Known'].includes(r[r.length-1]);})());
  await page.click('.tbl [data-sort="score"]');
  await shot('scores7-list-390.png');
  for(const w of [390,320]){await view(w);ok(`List at ${w} px with a 7: no sideways scroll (the table scrolls inside its box at 320); at 390 the Score cell is fully on screen`,await noSide()&&(w===320||await page.$$eval('.tbl td.c-score',c=>c.every(x=>x.getBoundingClientRect().right<=innerWidth-16))));}
  await view(390);
  await page.click('#segView [data-v="shelves"]');await group('shelf');
  for(const w of [390,320]){await view(w);ok(`covers scored 5, 6 and 7 at ${w} px: marks inside the cover, no sideways scroll`,await noSide()&&await page.$$eval('#shelfBody .c-s',e=>e.every(x=>x.scrollWidth<=x.closest('.cover').clientWidth+.5&&x.getBoundingClientRect().right<=x.closest('.cover').getBoundingClientRect().right)));
    await openDetails('tiny');
    ok(`Book details picker at ${w} px: seven marks tappable (44 tall, 30 or wider), inside the dialog, Clear reachable`,await noSide()&&await page.evaluate(()=>{const d=document.querySelector('#detM .dlg').getBoundingClientRect();return [...document.querySelectorAll('#dScore .sc-star,#dScoreClear')].every(b=>{const r=b.getBoundingClientRect();return r.left>=d.left-.5&&r.right<=d.right+.5&&r.height>=44&&r.width>=30;});}));
    if(w===320) await shot('scores7-details-picker-320.png');
    await page.keyboard.press('Escape');await until(()=>document.querySelector('#detM').classList.contains('hidden'));}
  await view(390);
  await page.click('#segGroup [data-g="shelf"]');
  // a shelf with covers scored 5, 6 and 7: History holds m14? use Travel (m14=5, tiny moved there for the shot)
  await openDetails('tiny');await page.select('#dShelf','travel');await saveDetails();
  await openDetails('m180');await page.select('#dShelf','travel');await saveDetails();
  await group('score');await page.evaluate(()=>scrollTo(0,0));await sleep(3200);await page.evaluate(()=>document.querySelector('#shelfBody').scrollIntoView());await sleep(200); // the covers scored 7, 6 and 5, one group each
  await shot('scores7-shelf-covers-390.png');await group('shelf');
  // clearing a 7
  await openDetails('m180');await page.click('#dScoreClear');await saveDetails();
  ok('Clear removes a 7: no marks, nothing stored',JSON.stringify(await hearts('m180'))===JSON.stringify(null)||JSON.stringify(await stars('m180'))===JSON.stringify(NOSTARS));
  await openDetails('m180');await page.click('#dScore [data-score="7"]');await saveDetails();

  /* ---------- a shelf's own score ---------- */
  const goShelfPage=async id=>{await sleep(150);await settle();await page.goto(t.base+'?shelf='+id,{waitUntil:'networkidle0'});await page.waitForSelector('#soScore');};
  await goShelfPage('history');
  ok('the shelf page has a Shelf score row: seven marks, "Not scored", no Clear',(await page.$$('#soScore .sc-star')).length===7&&(await t.text('.sc-mean'))==='Not scored'&&!(await page.$('#soScore .sc-clear')));
  await page.click('#soScore [data-score="6"]');await sleep(200);
  ok('a tap saves at once: six marks on, "All-time favourite", Clear shown, no Save needed',await page.$$eval('#soScore .sc-star.on',s=>s.length)===6&&(await t.text('.sc-mean'))==='All-time favourite'&&!!(await page.$('#soScore .sc-clear')));
  ok('it is stored on the shelf entry in settings, next to id and name',await (async()=>{for(let i=0;i<20;i++){const a=await idb('settings:app');const h=a&&a.shelves&&a.shelves.find(x=>x.id==='history');if(h&&h.score===6) return h.name==='History';await sleep(100);}return false;})());
  ok('the heading shows five stars and one heart beside the shelf name',await page.$eval('.shelf-row.so .shelf-label',h=>h.querySelectorAll('.c-s i:not(.h)').length===5&&h.querySelectorAll('.c-s i.h').length===1));
  const sPicker=await page.$$eval('#soScore .sc-star',b=>b.map(x=>{const r=x.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];}));
  ok('the shelf picker marks are tap targets (36 wide, 44 tall) and the page does not scroll sideways',sPicker.every(([w,h])=>w>=36&&h>=44)&&await noSide());
  await shot('scores7-shelf-page-picker-390.png');
  await view(320);ok('shelf picker at 320 px: inside the page, 30 or wider, no sideways scroll',await noSide()&&await page.$$eval('#soScore .sc-star,#soScore .sc-clear',b=>b.every(x=>{const r=x.getBoundingClientRect();return r.right<=innerWidth&&r.height>=44&&r.width>=30;})));
  await shot('scores7-shelf-page-picker-320.png');await view(390);
  await reload();
  ok('the shelf score survives a reload (Shelves board)',await page.$eval('.shelf-row[data-shelf="history"] .shelf-label',h=>h.querySelectorAll('.c-s i.h').length===1&&h.querySelectorAll('.c-s i:not(.h)').length===5)&&await page.$eval('.shelf-row[data-shelf="travel"] .shelf-label',h=>!h.querySelector('.c-s')));
  await page.evaluate(()=>document.querySelector('.shelf-row[data-shelf="history"]').scrollIntoView());await sleep(150);
  await shot('scores7-shelf-board-390.png');
  ok('the board marks fit at 390 and 320 px',await (async()=>{let r=true;for(const w of [390,320]){await view(w);r=r&&await noSide()&&await page.$$eval('.shelf-label .c-s',e=>e.every(x=>x.getBoundingClientRect().right<=innerWidth));}await view(390);return r;})());
  // rename keeps it
  await page.click('.shelf-row[data-shelf="history"] .sl-name');await page.waitForSelector('#shelfM:not(.hidden)');
  await page.$eval('#shName',i=>{i.value='';});await page.type('#shName','Old Times');await page.click('#shSave');await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
  ok('renaming the shelf keeps its score',await page.$eval('.shelf-row[data-shelf="history"] .shelf-label',h=>h.querySelector('.sl-name').textContent==='Old Times'&&h.querySelectorAll('.c-s i.h').length===1));
  // the Grid view's tile
  await page.click('#segView [data-v="grid"]');await page.waitForSelector('.g-tiles');
  ok('the Grid view\'s shelf tile shows it too',await page.$eval('.g-tile[data-shelf="history"]',t=>t.querySelectorAll('.c-s i.h').length===1&&/all-time favourite/.test(t.getAttribute('aria-label'))));
  await page.click('#segView [data-v="shelves"]');
  // moving a shelf and a backup carry it
  await page.click('.shelf-row[data-shelf="history"] .sl-name');await page.waitForSelector('#shelfM:not(.hidden)');await page.click('#shDown').catch(()=>{});
  await page.keyboard.press('Escape');await sleep(200);
  ok('moving the shelf keeps its score',await (async()=>{const a=await idb('settings:app');const h=a.shelves.find(x=>x.id==='history');return h&&h.score===6&&h.name==='Old Times';})());
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');rmSync(join(t.dl,bkf));await page.click('#backupBtn');
  const bkf2=await waitForFile(t.dl,/^own-shelf-backup-.*\.json$/);
  const bk2=bkf2&&JSON.parse(readFileSync(join(t.dl,bkf2),'utf8'));
  ok('a backup carries the shelf score',bk2&&bk2.shelves.find(x=>x.id==='history').score===6);
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#setM').classList.contains('hidden'));
  // deleting a shelf to the Trash and restoring keeps it
  await goShelfPage('history');
  await page.click('#soScore .sc-clear');await sleep(200);
  ok('Clear on the shelf page: no marks, "Not scored", the field is gone from the entry',await page.$$eval('#soScore .sc-star.on',s=>s.length)===0&&(await t.text('.sc-mean'))==='Not scored'&&await (async()=>{for(let i=0;i<20;i++){const h=(await idb('settings:app')).shelves.find(x=>x.id==='history');if(h&&!('score' in h)) return true;await sleep(100);}return false;})());
  await page.click('#soScore [data-score="7"]');await sleep(200);
  ok('deleting the shelf keeps its score in the Trash entry',await (async()=>{
    await page.click('.shelf-row.so .sl-name');await page.waitForSelector('#shelfM:not(.hidden)');await page.click('#shDel');await sleep(100);await page.click('#shDel');
    await until(()=>document.querySelector('#shelfM').classList.contains('hidden'));
    const tr=(await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').getAll();g.onsuccess=()=>{r.result.close();res(g.result.filter(x=>x&&x.kind==='shelf'&&x.shelf&&x.shelf.id==='history').map(x=>x.shelf.score));};};})));
    return tr.length===1&&tr[0]===7;})());

  /* ---------- the star gold on every Look's paper ---------- */
  const looks=await page.evaluate(()=>[...document.querySelectorAll('#sLook .lk')].map(b=>b.dataset.look));
  must('the Looks are listed',looks.length>=6);
  const cs=await page.evaluate(()=>{const rs=document.documentElement,out=[];const hex=v=>{v=v.trim();if(/^#/.test(v))return v.length===4?'#'+[...v.slice(1)].map(c=>c+c).join(''):v;const m=v.match(/\d+/g);return '#'+m.slice(0,3).map(n=>(+n).toString(16).padStart(2,'0')).join('');};
    const was=[rs.getAttribute('data-look'),rs.getAttribute('data-theme')];
    for(const lk of [...document.querySelectorAll('#sLook .lk')].map(b=>b.dataset.look)) for(const th of ['light','dark']){rs.setAttribute('data-look',lk);rs.setAttribute('data-theme',th);const s=getComputedStyle(rs);
      out.push({lk,th,star:hex(s.getPropertyValue('--star')),paper:hex(s.getPropertyValue('--paper')),sheet:hex(s.getPropertyValue('--sheet'))});}
    rs.setAttribute('data-look',was[0]);rs.setAttribute('data-theme',was[1]);return out;});
  let worst=99;for(const c of cs){const r=Math.min(ratio(c.star,c.paper),ratio(c.star,c.sheet));worst=Math.min(worst,r);ok(`${c.lk} ${c.th}: the star ${c.star} on paper ${c.paper} and sheet ${c.sheet} reads ${r.toFixed(2)}:1 (3:1 needed)`,r>=3);}
  console.log(`# star gold ${cs[0].star}: worst contrast over ${cs.length} Look and theme pairs ${worst.toFixed(2)}:1`);

  /* ---------- every Look, day and night; widths ---------- */
  await setPrefs({look:'leather',theme:'light',view:'shelves',group:'score'});
  for(const lk of looks) for(const sc of ['light','dark']){
    await setPrefs({look:lk,theme:sc,view:'shelves',group:'score'});await scheme(sc);await reload();
    await page.click(chip('star4'));await page.click(chip('Short'));await page.click(chip('Medium'));
    for(const w of [390,320]){
      await view(w);await page.evaluate(()=>scrollTo(0,0));
      const fit=await page.evaluate(()=>{const R=s=>document.querySelector(s).getBoundingClientRect(),W=innerWidth;
        return document.documentElement.scrollWidth<=W&&R('#qf').right<=W&&R('#segGroup').right<=W+.5&&[...document.querySelectorAll('#qf .chip')].every(c=>c.getBoundingClientRect().right<=W)
          &&[...document.querySelectorAll('#shelfBody .c-s,#shelfBody .c-z')].every(e=>e.getBoundingClientRect().right<=e.closest('.cover').getBoundingClientRect().right);});
      ok(`${lk} ${sc} ${w} px: no sideways scroll; chips, Arrange by and each cover's stars and label fit`,fit);
      await page.click('#segView [data-v="list"]');await page.waitForSelector('.tbl');
      ok(`${lk} ${sc} ${w} px, List: the page does not scroll sideways, the Score column is there`,await noSide()&&await page.$eval('.tbl .c-score',c=>c.getBoundingClientRect().width>0));
      await page.click('#segView [data-v="shelves"]');
      await openDetails('m15');
      ok(`${lk} ${sc} ${w} px, Book details: Score and Size inside the dialog, no sideways scroll`,await noSide()&&await page.evaluate(()=>{const d=document.querySelector('#detM .dlg').getBoundingClientRect();return ['#dScore','#dSizeRow .sz-box'].every(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.left>=d.left-1&&r.right<=d.right+1;});}));
      if(w===390&&(lk==='leather'||lk==='river')) await shot(`details-${lk}-390-${sc}.png`);
      await page.keyboard.press('Escape');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
    }
    await view(390);await page.evaluate(()=>scrollTo(0,0));
    if(lk==='leather'||lk==='river'){
      await page.click(chip('star4'));await page.click(chip('Short'));await page.click(chip('Medium'));await sleep(200);
      await shot(`shelf-${lk}-390-${sc}.png`);
      await page.click(chip('Medium'));await page.click(chip('star4'));await sleep(200);await shot(`shelf-${lk}-390-${sc}-chips.png`);
    }
  }
  await setPrefs({look:'leather',theme:'light',view:'shelves',group:'score'});await scheme('light');await reload();
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});await sleep(200);
  ok('1280 px: no sideways scroll; the chips sit left under the search box',await noSide()&&await page.evaluate(()=>{const q=document.querySelector('#qf').getBoundingClientRect();return q.width>0&&q.top>=document.querySelector('.search').getBoundingClientRect().bottom;}));
  await shot('shelf-1280.png');
  await page.click('#segView [data-v="list"]');await page.waitForSelector('.tbl');await shot('list-1280.png');
  ok('1280 px, List: the Score column shows its stars',await page.$$eval('.tbl td.c-score .c-s',s=>s.length)>=5);
  await page.click('#segView [data-v="shelves"]');await openDetails('m15');await shot('details-1280.png');
  ok('1280 px, Details: no sideways scroll',await noSide());
});
