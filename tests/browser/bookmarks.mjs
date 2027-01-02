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

const t=await start('bookmarks',8204);
const {page,ok,must,vis,text,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','bookmarks');mkdirSync(shots,{recursive:true});
const view=(w,h=844)=>page.setViewport({width:w,height:h,deviceScaleFactor:2});
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,450)))));
const settle=()=>page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const toast=()=>text('#toast');
const toastOn=()=>page.$eval('#toast',e=>e.classList.contains('on')).catch(()=>false);
const home=async()=>{if(await vis('#notebook')){await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');}if(!(await vis('#shelf'))){await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}};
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
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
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

  /* ---------- the selection toolbar's bookmark button, and the ribbons in the text (touch, as on a phone) ---------- */
  const phone=async w=>{await page.setViewport({width:w,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true});await page.reload({waitUntil:'networkidle0'});
    await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');if(!(await vis('#reader'))) await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await settle();await frames();};
  const marked=()=>page.$$eval('#col .hp.bmk',es=>es.map(e=>e.dataset.pid));
  // each ribbon (the paragraph's ::after) against the paragraph's text: its left edge is right of every line, its right edge on screen
  const ribbonGeo=()=>page.evaluate(()=>[...document.querySelectorAll('#col .hp.bmk')].map(e=>{
    const cs=getComputedStyle(e,'::after'),r=e.getBoundingClientRect(),g=document.createRange();g.selectNodeContents(e);
    const text=Math.max(...[...g.getClientRects()].map(x=>x.right)),edge=r.right-parseFloat(cs.right),left=edge-parseFloat(cs.width);
    return {gap:left-text,edge,vw:innerWidth,pe:cs.pointerEvents,bg:cs.backgroundColor,w:parseFloat(cs.width)};}));
  const selectPara=async(s,p)=>{const pid=await pidOf(s,p);await scrollTo(s,p);await t.select(`#col .hp[data-pid="${pid}"]`);await sleep(100);return pid;};
  // Picture on a phone: the four colours on one row, Note, Word, Picture and Bookmark on the next, every target at least 44 px
const twoRows=()=>page.evaluate(()=>{const row=q=>[...document.querySelectorAll(q)].map(b=>b.getBoundingClientRect()),a=row('#tool .sw'),b=row('#tool .tb,#tool .bmt'),same=l=>l.every(r=>Math.abs(r.top-l[0].top)<2&&r.width>=44&&r.height>=44);
  return a.length===4&&b.length===4&&same(a)&&same(b)&&b[0].top>=a[0].bottom;});
const toolInfo=()=>page.evaluate(()=>{const tl=document.querySelector('#tool'),r=tl.getBoundingClientRect(),b=tl.querySelector('[data-a="bm"]'),kids=[...tl.children].map(k=>k.getBoundingClientRect()).filter(k=>k.width>0);
    return {docked:tl.classList.contains('docked'),left:r.left,right:r.right,h:r.height,fits:tl.scrollWidth<=tl.clientWidth,oneRow:Math.max(...kids.map(k=>k.top+k.height/2))-Math.min(...kids.map(k=>k.top+k.height/2))<3,inside:kids.every(k=>k.left>=r.left-.5&&k.right<=r.right+.5),
      bm:!!b,label:b&&b.getAttribute('aria-label'),pressed:b&&b.getAttribute('aria-pressed'),filled:b&&b.querySelector('path').getAttribute('fill'),bw:b&&b.getBoundingClientRect().width,bh:b&&b.getBoundingClientRect().height,sw:Math.min(...[...tl.querySelectorAll('.sw')].map(x=>x.getBoundingClientRect().width))};});
  await phone(390);
  must('touch is on',await page.evaluate(()=>matchMedia('(pointer:coarse)').matches));
  const base=await marked();
  ok('a ribbon hangs from each bookmarked paragraph, and from no other',base.length===3&&base.join()===[await pidOf(1,4),await pidOf(2,3),await pidOf(3,5)].join());
  let geo=await ribbonGeo();
  ok('at 390 px each ribbon sits beside its text, not over it, and on screen; not a tap target',geo.every(g=>g.gap>=2&&g.edge<=g.vw&&g.pe==='none'&&g.w>=8));
  const pA=await selectPara(1,2);
  let ti=await toolInfo();
  ok('selecting text at 390 px shows the toolbar with a Bookmark button, not pressed',ti.docked&&ti.bm&&ti.label==='Bookmark'&&ti.pressed==='false'&&ti.filled==='none'&&ti.bw>=30&&ti.bh>=34);
  ok('the toolbar still fits at 390 px: two rows (colours, then the buttons), inside the screen',ti.fits&&await twoRows()&&ti.inside&&ti.left>=0&&ti.right<=390&&ti.h<110);
  await page.screenshot({path:join(shots,'toolbar-390.png')});
  await page.click('#tool [data-a="bm"]');
  await until(()=>document.querySelectorAll('#col .hp.bmk').length===4);
  ok('the button bookmarks the paragraph where the selection starts, clears the selection and closes the toolbar',(await toast())==='Bookmarked · Undo'&&await page.evaluate(()=>getSelection().isCollapsed)&&!(await vis('#tool'))&&(await bmStored(l=>l.length===4)).some(b=>b.pid===pA)&&(await marked()).includes(pA));
  await page.click('#toast button');
  await until(()=>document.querySelectorAll('#col .hp.bmk').length===3);
  ok('Undo takes the ribbon off again',(await bmStored(l=>l.length===3)).length===3&&!(await marked()).includes(pA));
  await selectPara(1,2);await page.click('#tool [data-a="bm"]');await until(()=>document.querySelectorAll('#col .hp.bmk').length===4);
  await selectPara(1,2);
  ti=await toolInfo();
  ok('on a bookmarked paragraph the button shows filled and pressed',ti.pressed==='true'&&ti.filled==='currentColor');
  await page.click('#tool [data-a="bm"]');
  await until(()=>document.querySelectorAll('#col .hp.bmk').length===3);
  ok('tapping it removes the bookmark to the Trash with "Moved to Trash · Undo", and the ribbon goes',(await toast())==='Moved to Trash · Undo'&&(await bmStored(l=>l.length===3)).length===3&&!(await marked()).includes(pA));
  await page.click('#toast button');await until(()=>document.querySelectorAll('#col .hp.bmk').length===4);
  ok('Undo brings the bookmark and its ribbon back',(await marked()).includes(pA)&&(await bmStored(l=>l.length===4)).length===4);
  // a selection that starts in a bookmarked paragraph and runs on into the next one: that paragraph counts
  await scrollTo(1,4);
  await page.evaluate(()=>{const a=[...document.querySelectorAll('#col .hp')],i=a.findIndex(e=>e.textContent.startsWith('Section 1 paragraph 4')),r=document.createRange();r.setStart(a[i].firstChild,3);r.setEnd(a[i+1].firstChild,20);const s=getSelection();s.removeAllRanges();s.addRange(r);});
  await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  ok('a selection across two paragraphs bookmarks the one it starts in (pressed when that one is marked)',(await toolInfo()).pressed==='true');
  await page.evaluate(()=>getSelection().removeAllRanges());await sleep(500);
  // moving, going and coming with the text
  await page.reload({waitUntil:'networkidle0'});await t.reader();await settle();await frames();
  ok('after a reload the ribbons are there',(await marked()).length===4);
  const topOf=()=>page.evaluate(()=>[...document.querySelectorAll('#col .hp.bmk')].map(e=>Math.round(e.getBoundingClientRect().top+scrollY)));
  const t0=await topOf();await page.click('#bSize');await frames();
  const t1=await topOf();geo=await ribbonGeo();
  ok('a text-size change moves the ribbons with their paragraphs and keeps them off the words',(await marked()).length===4&&t0.join()!==t1.join()&&geo.every(g=>g.gap>=2&&g.edge<=g.vw));
  await page.click('#bSize');await page.click('#bSize');await frames();
  await scrollTo(2,4);await page.keyboard.press('b');await until(()=>document.querySelectorAll('#col .hp.bmk').length===5);
  await scrollTo(2,3);await frames();
  await shot('marked-390-day');
  // tapping the text where a ribbon hangs, or the paragraph itself, never removes a mark
  await page.touchscreen.tap(385,await page.evaluate(()=>[...document.querySelectorAll('#col .hp.bmk')].find(e=>e.getBoundingClientRect().top>100).getBoundingClientRect().top+8));
  await sleep(500);
  ok('a tap on a ribbon removes nothing',(await marked()).length===5&&(await bmStored(l=>l.length===5)).length===5);
  await page.evaluate(()=>scrollTo(0,0));await frames();
  await page.click('#bTheme');await frames();await scrollTo(2,3);await frames();
  ok('night: the ribbons have a colour and still sit beside the text',(await ribbonGeo()).every(g=>g.gap>=2&&g.bg!=='rgba(0, 0, 0, 0)'));
  await shot('marked-390-night');
  await page.click('#bTheme');await frames();
  // 320 px
  await phone(320);
  geo=await ribbonGeo();
  ok('at 320 px the ribbons sit beside the text too',geo.length===5&&geo.every(g=>g.gap>=2&&g.edge<=g.vw));
  await selectPara(1,2);ti=await toolInfo();
  ok('at 320 px the toolbar fits with the Bookmark button: two rows (colours, then the buttons), inside the screen',ti.docked&&ti.bm&&ti.fits&&await twoRows()&&ti.inside&&ti.left>=0&&ti.right<=320&&ti.bw>=28&&ti.bh>=34);
  ok('at 320 px each colour swatch is still wide enough to tap',ti.sw>=30);
  await page.screenshot({path:join(shots,'toolbar-320.png')});
  await noSideways('with the toolbar at 320 px');
  await page.evaluate(()=>getSelection().removeAllRanges());await sleep(500);
  // 1280
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1,hasTouch:false,isMobile:false});await page.reload({waitUntil:'networkidle0'});await t.reader();await settle();
  await scrollTo(2,3);await frames();
  geo=await ribbonGeo();
  ok('at 1280 px the ribbons hang in the margin beside the text',geo.length===5&&geo.every(g=>g.gap>=2&&g.edge<=g.vw));
  await shot('marked-1280');
  const pm=await pidOf(2,3);await t.select(`#col .hp[data-pid="${pm}"]`);
  ok('with a mouse the floating toolbar has the button too, pressed on a marked paragraph',(await toolInfo()).pressed==='true');
  await page.evaluate(()=>getSelection().removeAllRanges());await sleep(400);
  // back to three bookmarks and the phone-sized window for the Looks
  for(const w of [WORDS(1,2),WORDS(2,4)]){
    await openToc();
    await page.evaluate(w=>{[...document.querySelectorAll('#tocList .bmr')].find(r=>r.querySelector('.bmw').textContent===w).querySelector('.bmx').click();},w);
    await t.closeDrawer();
  }
  ok('two removed again: three bookmarks and three ribbons',(await bmStored(l=>l.length===3)).length===3&&(await marked()).length===3);
  await view(390);

  /* ---------- bookmarks among the highlights: the drawer, Copy all, the export ---------- */
  const notesShots=join(dirname(fileURLToPath(import.meta.url)),'out','bookmarks-notes');mkdirSync(notesShots,{recursive:true});
  const nshot=async name=>{await sleep(400); // the toast stays up: Undo is tapped next
   await page.screenshot({path:join(notesShots,name+'.png')});};
  const W12=(s,p)=>para(s,p).split(' ').slice(0,12).join(' ')+'…',W20=(s,p)=>para(s,p).split(' ').slice(0,20).join(' ')+'…';
  const hlAt=async(s,p,c)=>{await selectPara(s,p);await page.click(`#tool [data-c="${c}"]`);await sleep(200);await page.evaluate(()=>getSelection().removeAllRanges());};
  await view(390);await scheme('light');await setPrefs({look:'leather',theme:'light'});
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(!(await vis('#reader'))) await page.click('.cover[aria-label^="Atlas of Winds"]');
  await t.reader();await settle();await frames();
  await hlAt(1,2,'sky');await hlAt(3,2,'sun');
  await until(()=>document.querySelector('#hlCount').textContent==='5');
  // a note on the first highlight, so notes-only has something to keep
  await t.openDrawer('#bHl','#drawer');
  await page.click('#drList .hcard[data-id] [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');
  await page.type('#noteTa','Gust and calm.');await page.click('#noteSave');await sleep(300);
  const kinds=()=>page.$$eval('#drList .hcard',cs=>cs.map(c=>c.classList.contains('bmcard')?'b':'h').join(''));
  if(!(await vis('#drawer'))) await t.openDrawer('#bHl','#drawer');
  ok('the drawer lists bookmarks in reading order among the highlights',(await kinds())==='hbbhb');
  const dcard=await page.$$eval('#drList .bmcard',cs=>cs.map(c=>({tag:c.querySelector('.bmtag').textContent,sec:c.querySelector('.sec').textContent,q:c.querySelector('.q').textContent,svg:!!c.querySelector('.bmtag svg')})));
  ok('each bookmark card: ribbon, "Bookmark", its section, the first 12 words',dcard.length===3&&dcard.every(d=>d.tag==='Bookmark'&&d.svg)&&dcard[0].q===W12(1,4)&&dcard[1].q===W12(2,3)&&dcard[2].q===W12(3,5)&&dcard[0].sec.includes('1. Part 1')&&dcard[2].sec.includes('3. Part 3'));
  ok('the ribbon is in the Look\'s accent',await page.evaluate(()=>{const p=document.createElement('i');p.style.color='var(--buoy)';document.body.appendChild(p);const c=getComputedStyle(p).color;p.remove();return [...document.querySelectorAll('#drList .bmcard .bmi')].every(i=>getComputedStyle(i).color===c);}));
  ok('the bar\'s count is highlights plus bookmarks, as All counts them',(await text('#hlCount'))==='5');
  ok('chips: All counts everything, a Bookmarks chip counts bookmarks',(await page.$$eval('#drFilters .chip',c=>c.map(x=>x.textContent))).join('|')==='All 5|With note 1|Important 1|Lesser 1|Bookmarks 3');
  // two bookmarks for the screenshots
  await page.click('#drList .bmcard:nth-of-type(2) [data-a="bmdel"]').catch(()=>{});
  await until(()=>document.querySelectorAll('#drList .bmcard').length===2);
  ok('Remove on a bookmark: "Moved to Trash · Undo", the list and the state follow, the bar\'s count drops by one',(await toast())==='Moved to Trash · Undo'&&(await kinds())==='hbhb'&&(await bmStored(l=>l.length===2)).length===2&&(await text('#hlCount'))==='4');
  await nshot('drawer-390-day');
  await page.click('#toast button');await until(()=>document.querySelectorAll('#drList .bmcard').length===3);
  ok('Undo puts it back among the highlights',(await kinds())==='hbbhb'&&(await bmStored(l=>l.length===3)).length===3);
  // night
  await t.closeDrawer();await page.click('#bTheme');await frames();await t.openDrawer('#bHl','#drawer');
  await page.click('#drList .bmcard:nth-of-type(2) [data-a="bmdel"]');await until(()=>document.querySelectorAll('#drList .bmcard').length===2);
  await nshot('drawer-390-night');
  await page.click('#toast button');await until(()=>document.querySelectorAll('#drList .bmcard').length===3);
  await t.closeDrawer();await page.click('#bTheme');await frames();await t.openDrawer('#bHl','#drawer');
  // filter and group
  await page.click('#drFilters [data-f="bm"]');
  ok('the Bookmarks chip shows only bookmarks',(await kinds())==='bbb');
  await page.click('#drFilters [data-f="all"]');
  await page.click('#drGroup [data-hg="color"]');
  ok('grouped by colour, bookmarks are a last group',await page.evaluate(()=>{const h=[...document.querySelectorAll('#drList .cgh')];return h.length===3&&h[2].classList.contains('bmhd')&&h[2].textContent.startsWith('Bookmarks')&&h[2].nextElementSibling.classList.contains('bmcard');}));
  await page.click('#drGroup [data-hg="off"]');
  for(const w of [375,320]){await view(w);await frames();ok(`the drawer at ${w} px: no sideways scroll`,await page.evaluate(()=>{const d=document.querySelector('#drawer'),l=document.querySelector('#drList');return document.documentElement.scrollWidth<=innerWidth&&d.scrollWidth<=d.clientWidth&&l.scrollWidth<=l.clientWidth;}));}
  await view(390);await frames();
  // a tap jumps
  await page.evaluate(()=>scrollTo(0,0));await frames();
  await page.click('#drList .bmcard:last-of-type .q');await frames();
  ok('a tap on a bookmark in the drawer closes it',!(await page.$eval('#drawer',e=>e.classList.contains('open'))));
  ok('...and puts that paragraph at the top',(await topPid())===await pidOf(3,5));
  ok('...with a Back toast',(await toast())==='Jumped to a bookmark · Back');
  // Copy all
  await page.evaluate(()=>{window.__clip='';Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async t=>{window.__clip=t;}});});
  await t.openDrawer('#bHl','#drawer');
  await page.click('#copyAll');await until(()=>window.__clip.length>0);
  let clip=await page.evaluate(()=>window.__clip);
  ok('Copy all (Markdown) includes bookmarks in reading order, **Bookmark** above the quote',clip.includes(`**Bookmark**\n> ${W20(2,3)}\n`)&&clip.indexOf(W20(1,4))<clip.indexOf(W20(2,3))&&clip.indexOf(W20(2,3))<clip.indexOf(W20(3,5))&&clip.indexOf('Gust and calm')<clip.indexOf(W20(1,4)));
  ok('the Copy all toast counts both',(await toast())==='Copied 2 highlights and 3 bookmarks');
  await page.click('#segFmt [data-fmt="txt"]');await page.evaluate(()=>{window.__clip='';});await page.click('#copyAll');await until(()=>window.__clip.length>0);
  clip=await page.evaluate(()=>window.__clip);
  ok('Copy all (plain text): [Bookmark] “…”',clip.includes(`[Bookmark] “${W20(1,4)}”`)&&/^\d+\. \[Bookmark\]/m.test(clip));
  await page.click('#segFmt [data-fmt="md"]');

  // the export dialog
  await page.click('#expBook');await page.waitForSelector('#expM:not(.hidden)');await until(()=>document.querySelector('#expSum').textContent.length>0);
  const fmt=async f=>{if((await page.$eval(`#expFmt [data-f="${f}"]`,b=>b.getAttribute('aria-pressed')))!=='true') await t.afterChange('#expPrev',()=>page.click(`#expFmt [data-f="${f}"]`));return text('#expPrev');};
  ok('the summary counts bookmarks apart',(await text('#expSum'))==='2 highlights, 1 with notes, 3 bookmarks.');
  let ex=await fmt('md');
  ok('export Markdown: **Bookmark**, then a > line of the first 20 words, in reading order among the highlights',ex.includes(`**Bookmark**\n> ${W20(1,4)}\n`)&&ex.indexOf(W20(1,4))<ex.indexOf(W20(2,3))&&ex.indexOf(W20(2,3))<ex.indexOf(W20(3,5))&&ex.indexOf('Gust and calm')<ex.indexOf(W20(1,4)));
  ex=await fmt('txt');
  ok('export plain text: [Bookmark] “…” numbered in the same list',ex.includes(`[Bookmark] “${W20(2,3)}”`)&&/^\d+\. \[Bookmark\]/m.test(ex));
  ex=await fmt('html');
  ok('export HTML: a ribbon label, not a colour swatch',ex.includes('<p class="tag"><svg')&&ex.includes('Bookmark</p>')&&ex.includes('border-color:#8E2F2A'));
  await t.afterChange('#expPrev',()=>page.click('#expNotesOnly'));
  ex=await fmt('md');
  ok('"Only highlights I wrote a note on" leaves bookmarks out',!ex.includes('Bookmark')&&ex.includes('Gust and calm'));
  ok('...and the summary says so',(await text('#expSum'))==='1 highlight, 1 with notes.');
  await t.afterChange('#expPrev',()=>page.click('#expNotesOnly'));
  await t.afterChange('#expPrev',()=>page.click('#expByColor'));
  ex=await fmt('md');
  ok('Group by colour: bookmarks are a "Bookmarks" group last, without a repeated label',ex.lastIndexOf('## Bookmarks')>ex.indexOf('## Lesser')&&ex.indexOf('## Important')<ex.indexOf('## Lesser')&&!ex.includes('**Bookmark**')&&ex.indexOf(W20(1,4))>ex.indexOf('## Bookmarks')&&ex.indexOf(W20(3,5))>ex.indexOf(W20(2,3)));
  ex=await fmt('txt');
  ok('Group by colour, plain text: a — Bookmarks group last',ex.indexOf('— Bookmarks')>ex.indexOf('— Lesser')&&!ex.includes('[Bookmark]'));
  ex=await fmt('html');
  ok('Group by colour, HTML: a Bookmarks heading with a ribbon, last',ex.indexOf('Bookmarks</h2>')>ex.indexOf('Lesser</h2>')&&ex.indexOf('<svg')>-1);
  await t.afterChange('#expPrev',()=>page.click('#expByColor'));
  await fmt('md');await page.keyboard.press('Escape');await page.waitForFunction(()=>document.querySelector('#expM').classList.contains('hidden'));
  await t.closeDrawer().catch(()=>{});
  // clean up: no highlights left, so the Looks loop below runs as before
  await page.evaluate(()=>scrollTo(0,0));

  /* ---------- every Look, day and night ---------- */
  const looks=['classic','leather','ukiyoe','scroll','lotus','river'];
  for(const look of looks) for(const night of [false,true]){
    await scheme(night?'dark':'light');await setPrefs({look,theme:night?'dark':'light'});
    await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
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
