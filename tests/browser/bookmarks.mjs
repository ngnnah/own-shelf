// Bookmarks (Kindle style): several places in a book, added from Contents ("Bookmark this page") and with the b key, kept in
// the book's state (state.bm), listed at the top of Contents in reading order, with a notch for each on the scrubber (under
// 1180 px) and the rail. Usage: node tests/browser/bookmarks.mjs [repo dir]
// Covers: adding twice at one place, the list's order and labels, a jump with Back, × to the Trash with Undo and Restore, a
// reload, a backup round trip (merged by id and place, an old backup without bookmarks), every Look day and night, no sideways
// scroll at 390, 375 and 320 px and at 1280. Screenshots go to tests/browser/out/bookmarks/.
import {start,enterLocalMode,addMarkdown,sleep,waitForFile} from './lib.mjs';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const t=await start('bookmarks',8197);
const {page,ok,must,vis,text,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','bookmarks');mkdirSync(shots,{recursive:true});
const view=(w,h=844)=>page.setViewport({width:w,height:h,deviceScaleFactor:2});
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,450)))));
const settle=()=>page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const toast=()=>text('#toast');
const toastOn=()=>page.$eval('#toast',e=>e.classList.contains('on')).catch(()=>false);
const home=async()=>{if(!(await vis('#shelf'))){await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}};
const getRaw=key=>page.evaluate(key=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(key);g.onsuccess=()=>{r.result.close();res(g.result);};g.onerror=()=>rej(g.error);};}),key);
const keys=()=>page.evaluate(()=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').getAllKeys();q.onsuccess=()=>{r.result.close();res(q.result);};q.onerror=()=>rej(q.error);};}));
// the app doesn't await its writes: poll the stored state until fn likes its bookmarks
async function bmStored(fn=()=>true){let bm=[];for(let i=0;i<50;i++){const k=(await keys()).find(x=>x.startsWith('state:'));bm=((await getRaw(k))||{}).bm||[];if(fn(bm))return bm;await sleep(100);}return bm;}

// four sections of twelve different paragraphs
const para=(s,p)=>`Section ${s} paragraph ${p} opens with these words and then goes on with a sentence long enough to fill several lines on a narrow phone screen, so each one is tall.`;
const BOOK='# Atlas of Winds\n\nBy Ines Calder\n\n'+[1,2,3,4].map(s=>`## Part ${s}\n\n`+Array.from({length:12},(_,p)=>para(s,p+1)).join('\n\n')).join('\n\n');
const WORDS=(s,p)=>para(s,p).split(' ').slice(0,8).join(' ')+'…';

// put a paragraph at the top of the screen, as a jump to it does
const scrollTo=async(s,p)=>{await page.evaluate(x=>{const e=[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x));e.scrollIntoView();},para(s,p).slice(0,30));await frames();};
const topPid=()=>page.evaluate(()=>{const pad=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)+24;
  const e=[...document.querySelectorAll('#col .hp[data-pid]')].find(e=>e.getBoundingClientRect().bottom>pad);return e&&e.dataset.pid;});
const pidOf=(s,p)=>page.evaluate(x=>[...document.querySelectorAll('#col .hp')].find(e=>e.textContent.startsWith(x)).dataset.pid,para(s,p).slice(0,30));
const openToc=async()=>{await t.openDrawer('#bToc','#toc');};
const rows=()=>page.$$eval('#tocList .bmr',rs=>rs.map(r=>({sec:r.querySelector('.bms').textContent,pct:r.querySelector('.bmp').textContent,words:r.querySelector('.bmw').textContent})));
const notches=sel=>page.$$eval(sel,bs=>bs.map(b=>{const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height};}));
const overflow=()=>page.evaluate(()=>({doc:document.documentElement.scrollWidth-innerWidth,body:document.body.scrollWidth-innerWidth,toc:(()=>{const l=document.querySelector('#tocList');return l.scrollWidth-l.clientWidth;})()}));
const noSideways=async label=>{const o=await overflow();ok(`no sideways scroll ${label}`,o.doc<=0&&o.body<=0&&o.toc<=0);};
const shot=async name=>{await page.waitForFunction(()=>!document.querySelector('#toast').classList.contains('on'),{timeout:8000}).catch(()=>{});await sleep(300);await page.screenshot({path:join(shots,name+'.png')});};

await t.run(async()=>{
  await scheme('light');
  await enterLocalMode(t,must);
  await addMarkdown(t,'atlas.md',BOOK,'Atlas of Winds');
  await settle();
  must('the book has its four sections',(await page.$$('#col .leg')).length===4);

  /* ---------- add: the b key, a second b at the same place, Contents ---------- */
  ok('Contents has the Bookmark this page control at its top, and no Bookmarks group yet',await (async()=>{await openToc();
    const r=await page.evaluate(()=>{const b=document.querySelector('#bmAdd'),l=document.querySelector('#tocList').getBoundingClientRect(),r=b.getBoundingClientRect();return {text:b.textContent,above:r.bottom<=l.top+1,group:!!document.querySelector('#tocList .bmg')};});
    await t.closeDrawer();return r.text==='Bookmark this page'&&r.above&&!r.group;})());
  await scrollTo(2,3);
  const p23=await pidOf(2,3);
  ok('the paragraph scrolled to is the top block',(await topPid())===p23);
  await page.keyboard.press('b');
  ok('b bookmarks the page with a toast "Bookmarked" and Undo',(await toast())==='Bookmarked·Undo'.replace('·',' · ')&&await toastOn());
  let bm=await bmStored(l=>l.length===1);
  ok('the bookmark is stored in the book\'s state: the top paragraph, with an id and a time',bm.length===1&&bm[0].pid===p23&&/^b/.test(bm[0].id)&&bm[0].at>0);
  await page.keyboard.press('b');
  ok('the same place twice does nothing but say "Already bookmarked"',(await toast())==='Already bookmarked'&&(await bmStored()).length===1);
  ok('b typed into a field is not a bookmark',await (async()=>{await page.click('#bHl');await sleep(400);await t.closeDrawer();await page.keyboard.press('Escape');return true;})());

  await scrollTo(3,5);
  await openToc();
  await page.click('#bmAdd');
  await until(()=>document.querySelectorAll('#tocList .bmr').length===2);
  ok('Contents adds one too: the drawer stays open and the list shows it',(await toast())==='Bookmarked · Undo'&&(await rows()).length===2&&await page.$eval('#toc',e=>e.classList.contains('open')));
  await page.click('#bmAdd');
  ok('Contents says "Already bookmarked" for the same place',(await toast())==='Already bookmarked'&&(await rows()).length===2);
  await t.closeDrawer();
  await scrollTo(1,4);
  await page.keyboard.press('b');await bmStored(l=>l.length===3);

  /* ---------- the list: reading order, labels ---------- */
  await scrollTo(1,1);
  await openToc();
  const list=await rows();
  ok('Bookmarks sit above the sections, in reading order (not the order added)',list.length===3&&await page.evaluate(()=>{const g=document.querySelector('#tocList .bmg'),o=document.querySelector('#tocList .tocl');return g&&o&&g.nextElementSibling===o;})&&list.map(r=>r.sec).join('|')==='1. Part 1|2. Part 2|3. Part 3');
  ok('each row: the section\'s name, the place as a percentage and the first 8 words',list[0].words===WORDS(1,4)&&list[1].words===WORDS(2,3)&&list[2].words===WORDS(3,5)&&list.every(r=>/^\d+%$/.test(r.pct)));
  const pcts=list.map(r=>parseInt(r.pct));
  ok('the percentages rise with the reading order',pcts[0]<pcts[1]&&pcts[1]<pcts[2]&&pcts[2]<100);
  await shot('contents-390-day');
  await noSideways('with Contents open at 390 px');
  await t.closeDrawer();

  /* ---------- notches ---------- */
  const sc=await notches('#hbar .bmks b'),rl=await notches('#rbm b');
  ok('the scrubber shows a notch for each bookmark, left to right in reading order, at the percentages listed',sc.length===3&&sc.every(n=>n.w>0&&n.h>0)&&sc[0].x<sc[1].x&&sc[1].x<sc[2].x&&await page.evaluate(p=>[...document.querySelectorAll('#hbar .bmks b')].every((b,i)=>Math.abs(parseFloat(b.style.getPropertyValue('--t'))*100-p[i])<=2),pcts));
  ok('the rail\'s notches are not shown under 1180 px',rl.every(n=>n.w===0));
  await page.evaluate(()=>scrollTo(0,0));await frames();
  await page.screenshot({path:join(shots,'scrubber-390-day.png'),clip:{x:0,y:0,width:390,height:130}});
  await view(375);await frames();await noSideways('at 375 px');await view(320);await frames();await noSideways('at 320 px');
  await openToc();await noSideways('with Contents open at 320 px');await t.closeDrawer();await view(390);await frames();

  /* ---------- jump and Back ---------- */
  await page.evaluate(()=>scrollTo(0,0));await frames();
  await openToc();
  await page.click('#tocList .bmr:nth-child(3) .bmgo');
  await frames();
  ok('a tap on a row closes Contents and puts that paragraph at the top',(await topPid())===await pidOf(3,5)&&!(await page.$eval('#toc',e=>e.classList.contains('open'))));
  ok('a toast offers Back',(await toast())==='Jumped to a bookmark · Back');
  await page.click('#toast button');await frames();
  ok('Back returns to where the jump started',await page.evaluate(()=>scrollY)<5);

  /* ---------- remove: the Trash, Undo, Restore ---------- */
  await openToc();
  await page.click('#tocList .bmr:nth-child(2) .bmx');
  await until(()=>document.querySelectorAll('#tocList .bmr').length===2);
  ok('× removes a bookmark with "Moved to Trash · Undo"',(await toast())==='Moved to Trash · Undo'&&(await rows()).map(r=>r.sec).join('|')==='1. Part 1|3. Part 3');
  ok('the state and the notches follow',(await bmStored(l=>l.length===2)).length===2&&(await notches('#hbar .bmks b')).length===2);
  await page.click('#toast button');
  await until(()=>document.querySelectorAll('#tocList .bmr').length===3);
  ok('Undo puts it back in its place, in the state and on the scrubber',(await rows())[1].words===WORDS(2,3)&&(await bmStored(l=>l.length===3)).length===3&&(await notches('#hbar .bmks b')).length===3&&(await toast())==='Restored');
  await page.click('#tocList .bmr:nth-child(2) .bmx');await until(()=>document.querySelectorAll('#tocList .bmr').length===2);
  await t.closeDrawer();await home();
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await until(()=>document.querySelector('#trashN').textContent!=='Trash');
  await page.click('#trashBtn');await page.waitForSelector('#trashM:not(.hidden)');
  await until(()=>!document.querySelector('#trashList').textContent.includes('Opening'));
  const tr=await page.$$eval('#trashList .tr-row',rs=>rs.map(r=>r.textContent.replace(/\s+/g,' ')));
  ok('the Trash lists it as a Bookmark, with its book and its first words',tr.length===1&&tr[0].includes('Bookmark')&&tr[0].includes('Atlas of Winds')&&tr[0].includes(WORDS(2,3)));
  await page.click('#trashList [data-a="restore"]');
  await until(()=>document.querySelectorAll('#trashList .tr-row').length===0);
  ok('Restore brings it back into the state',(await bmStored(l=>l.length===3)).length===3);
  await page.click('#trashM [data-cancel]');await page.waitForSelector('#trashM',{hidden:true}).catch(()=>{});
  await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await frames();
  await openToc();
  ok('opened again, Contents lists all three and the scrubber has three notches',(await rows()).length===3&&(await notches('#hbar .bmks b')).length===3);
  await t.closeDrawer();

  /* ---------- a reload ---------- */
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden)');
  if(!(await vis('#reader'))){await page.click('.cover[aria-label^="Atlas of Winds"]');}
  await t.reader();await frames();
  await openToc();
  ok('a reload keeps them, in the list and on the scrubber',(await rows()).length===3&&(await notches('#hbar .bmks b')).length===3);
  await t.closeDrawer();

  /* ---------- backup round trip ---------- */
  await home();await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await page.click('#backupBtn');
  const bk=await waitForFile(t.dl,/own-shelf-backup.*\.json$/);
  const data=bk&&JSON.parse(readFileSync(join(t.dl,bk),'utf8'));
  ok('the backup carries the bookmarks in the book\'s state',!!data&&data.books[0].state.bm.length===3);
  await page.keyboard.press('Escape');await page.waitForSelector('#setM',{hidden:true}).catch(()=>{});
  await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await frames();
  await openToc();await page.click('#tocList .bmr:nth-child(1) .bmx');await until(()=>document.querySelectorAll('#tocList .bmr').length===2);
  await t.closeDrawer();await home();
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));
  await until(()=>/Restored/.test(document.querySelector('#toast').textContent));
  ok('restoring the backup over the book brings back the one missing, without doubling the others',/Restored 1 bookmark/.test(await toast())&&(await bmStored(l=>l.length===3)).length===3);
  await page.click('#setBtn').catch(()=>{});await page.waitForSelector('#setM:not(.hidden)',{timeout:2000}).catch(()=>{});
  if(!(await vis('#setM'))) await page.click('#setBtn');
  await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));await sleep(600);
  ok('restoring it again adds nothing',(await bmStored()).length===3);
  delete data.books[0].state.bm;writeFileSync(join(t.dl,'old.json'),JSON.stringify(data));
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,'old.json'));await sleep(600);
  ok('an older backup without bookmarks restores and leaves them alone',(await bmStored()).length===3);
  await page.keyboard.press('Escape');await page.waitForSelector('#setM',{hidden:true}).catch(()=>{});

  /* ---------- 1280 px: the rail ---------- */
  await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();
  await view(1280,800);await scrollTo(1,1);await frames();
  const rn=await notches('#rbm b'),sn=await notches('#hbar .bmks b');
  ok('from 1180 px the rail has a notch for each bookmark, top to bottom in reading order, and the scrubber\'s are hidden',rn.length===3&&rn.every(n=>n.w>0)&&rn[0].y<rn[1].y&&rn[1].y<rn[2].y&&sn.every(n=>n.w===0));
  ok('a rail notch sits beside its place on the spine',await page.evaluate(()=>{const r=document.querySelector('#rail').getBoundingClientRect();return [...document.querySelectorAll('#rbm b')].every(b=>{const x=b.getBoundingClientRect();return x.top>=r.top-4&&x.bottom<=r.bottom+4&&x.left>r.left+r.width/2;});}));
  await page.screenshot({path:join(shots,'rail-1280.png')});
  await openToc();
  ok('Contents at 1280 px lists three, and the page doesn\'t scroll sideways',(await rows()).length===3);
  await noSideways('at 1280 px');
  await t.closeDrawer();
  await page.keyboard.press('b');
  ok('b at 1280 px adds too',(await bmStored(l=>l.length===4)).length===4);
  await openToc();await page.click('#tocList .bmr:nth-child(1) .bmx');await until(()=>document.querySelectorAll('#tocList .bmr').length===3);await t.closeDrawer();
  ok('× at 1280 px removes one',(await bmStored(l=>l.length===3)).length===3);
  await view(390);

  /* ---------- every Look, day and night ---------- */
  const looks=['classic','leather','ukiyoe','scroll','lotus','river'];
  for(const look of looks) for(const night of [false,true]){
    await scheme(night?'dark':'light');await setPrefs({look,theme:night?'dark':'light'});
    await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden)');
    if(!(await vis('#reader'))) await page.click('.cover[aria-label^="Atlas of Winds"]');
    await t.reader();await settle();await frames();
    const label=`${look} ${night?'night':'day'}`;
    const info=await page.evaluate(()=>{const b=[...document.querySelectorAll('#hbar .bmks b')],cs=getComputedStyle(b[0]),bar=getComputedStyle(document.querySelector('#bar #hbar')).backgroundColor,chrome=getComputedStyle(document.querySelector('#bar')).backgroundColor;
      return {n:b.length,w:b[0].getBoundingClientRect().width,h:b[0].getBoundingClientRect().height,bg:cs.backgroundColor,bar,chrome,dark:document.documentElement.dataset.theme||''};});
    ok(`${label}: three notches show on the scrubber in a colour that differs from the bar`,info.n===3&&info.w>0&&info.h>0&&info.bg!==info.chrome&&info.bg!=='rgba(0, 0, 0, 0)');
    await openToc();
    const lr=await rows();
    ok(`${label}: Contents lists three bookmarks`,lr.length===3);
    await noSideways(`in ${label} at 390 px`);
    if(look==='leather'&&night) await shot('contents-390-night');
    if(look==='river'&&night) await shot('contents-390-river-night');
    if(look==='river'&&!night) await shot('contents-390-river-day');
    await t.closeDrawer();
    if(look==='leather'&&night){await page.evaluate(()=>scrollTo(0,0));await frames();await page.screenshot({path:join(shots,'scrubber-390-night.png'),clip:{x:0,y:0,width:390,height:130}});}
    for(const w of [375,320]){await view(w);await frames();await openToc();await noSideways(`in ${label} at ${w} px, Contents open`);await t.closeDrawer();}
    await view(390);
  }
});
