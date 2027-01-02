// Pages mode and clearing the device's downloaded books. A book whose blocks are all pictures (a manga chapter made of
// screenshots; drawn here on a canvas) reads as pages: each at the phone's full width, edge to edge, no gaps, no caption,
// a tap picks a page for a highlight or a bookmark (see the Scroll block), pinch zoom not blocked (viewport meta, touch-action), centred at a reading width on a wide
// screen; the title, page count, bookmarks (placed on a page, jumped to, listed), the reading place after a reload and
// the end-of-chapter ← → links all work. A book with some text keeps its figures, captions, toolbar and viewer.
// Settings → On this device: not offered in local mode; signed in (Firebase faked, fakefirebase.mjs) the cache starts with no
// size limit, shows what the device holds, refuses offline, refuses while writes are unsynced (nothing terminated), tells
// to close other tabs (the page then offers a reload), and on success clears the cache and the search index and reloads.
// Usage: node tests/browser/pages.mjs [repo dir]
// Screenshots: out/pages-*.png.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';
import {cloud as cloudIn} from './fakefirebase.mjs';

const t=await start('pages',8199);
const {ok,must,vis,text,until}=t;

// Pages drawn on a canvas, 780 × 1170 and 780 × 900, each with its number; never a real picture
const draw=(n,h)=>t.page.evaluate((n,h)=>{const c=document.createElement('canvas');c.width=780;c.height=h;const g=c.getContext('2d'),w=780;g.fillStyle='#fff';g.fillRect(0,0,w,h);const col=['#3E7CC9','#2FBF8A','#F2668A','#F28C28','#7A4E2D','#4E8FF0','#6C5CE7','#00A8A8'][n%8];
  g.fillStyle=col;g.fillRect(w*.08,h*.06,w*.84,h*.34);g.fillStyle='#ddd';g.fillRect(w*.08,h*.44,w*.4,h*.24);g.fillRect(w*.52,h*.44,w*.4,h*.24);g.fillStyle='#222';g.font=`bold ${Math.min(w,h)*.35}px sans-serif`;g.textAlign='center';g.fillText(String(n+1),w/2,h*.9);
  g.strokeStyle='#ff00aa';g.lineWidth=6;g.strokeRect(3,3,w-6,h-6);return c.toDataURL('image/jpeg',.8);},n,h);
const doc=(id,title,blocks)=>({id,title,author:'',written:'',source:'',words:blocks.reduce((a,b)=>a+(b.text?b.text.split(/\s+/).length:0),0),
  sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',blocks:blocks.map((b,i)=>({id:'b'+i,sec:0,...b}))});
const imgs=await Promise.all([0,1,2,3,4,5].map(n=>draw(n,n%2?900:1170)));
const book=(id,title,n)=>({doc:doc(id,title,imgs.slice(0,n).map(src=>({t:'img',src}))),state:{hl:[],pos:0,maxP:0,done:[],shelf:'s1'}});
const mixed={doc:doc('mix1','Pictures at Sea',[{t:'p',text:'First paragraph of a book with words. '.repeat(8),marks:[],fns:[]},{t:'img',src:imgs[0],alt:'A blue harbour',caption:'The harbour at dawn'},
  {t:'p',text:'Second paragraph after the picture. '.repeat(8),marks:[],fns:[]},{t:'img',src:imgs[1],alt:'A green hill'}]),state:{hl:[],pos:0,maxP:0,done:[]}};
const backup={app:'upwind',version:1,exported:new Date().toISOString(),shelves:[{id:'s1',name:'Manga'}],
  books:[{meta:{id:'ch1',shelf:'s1'},...book('ch1','Test Manga · 1. One',6)},{meta:{id:'ch2',shelf:'s1'},...book('ch2','Test Manga · 2. Two',3)},{meta:{id:'mix1'},...mixed}]};
writeFileSync(join(t.tmp,'pages.json'),JSON.stringify(backup));

const page0=t.page;
const metaOf=p=>p.$eval('meta[name=viewport]',m=>m.content);
const figs=p=>p.$$eval('#col figure.fig',fs=>fs.map(f=>{const r=f.getBoundingClientRect();return {x:r.x,w:r.width,top:r.top+scrollY,bottom:r.bottom+scrollY,id:f.dataset.pid};}));
const stateOf=(p,id)=>p.evaluate(id=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get('state:'+id);g.onsuccess=()=>{r.result.close();res(g.result);};};}),id);
const openBook=async title=>{await t.page.click(`.cover[aria-label^="${title}"]`);await t.reader();await sleep(400);};
const home=async()=>{await t.page.click('#bHome');await t.page.waitForSelector('#shelf:not(.hidden)');};
const settle=()=>t.page.evaluate(()=>Promise.all([...document.querySelectorAll('#col img')].map(i=>i.decode().catch(()=>{}))));
const shots=process.env.SHOTS_DIR; // where the screenshots for review go (optional)
const shot=async(label)=>{await t.shot(label);if(shots) await t.page.screenshot({path:join(shots,`manga-pages-${label}.png`)});};

await t.run(async()=>{
  await t.page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]); // the Mac running this may be in dark mode
  await enterLocalMode(t,must);
  await t.page.evaluate(()=>localStorage.setItem('upwind:pgmode','"scroll"')); // this file tests Scroll mode (pager.mjs tests Pages mode)
  ok('the page allows pinch zoom: no maximum-scale or user-scalable=no',!/maximum-scale|user-scalable\s*=\s*(no|0)/.test(await metaOf(t.page)));

  // local mode: the library is this device's IndexedDB, so no clearing offered
  await t.page.click('#setBtn');await t.page.waitForSelector('#setM:not(.hidden)');
  ok('local mode: Settings has no "On this device" section',!(await vis('#sDevice')));
  await t.page.click('#setM [data-cancel]');await t.page.waitForSelector('#setM',{hidden:true});

  await t.page.click('#setBtn');await t.page.waitForSelector('#setM:not(.hidden)');
  await (await t.page.$('#restoreFile')).uploadFile(join(t.tmp,'pages.json'));
  await until(()=>/Restored|Added/i.test(document.querySelector('#toast').textContent));
  await t.page.waitForSelector('.cover[aria-label^="Test Manga · 1"]');

  // ---- a pictures-only book reads as pages
  await openBook('Test Manga · 1');
  ok('pictures only: the column is in pages mode',await t.page.$eval('#col',c=>c.classList.contains('paged')));
  let f=await figs(t.page);
  ok('six pages, no captions, no viewer buttons, no text blocks',f.length===6&&!(await t.page.$('#col figcaption'))&&!(await t.page.$('#col .zoom'))&&!(await t.page.$('#col .hp')));
  ok('no padding, border, radius or shadow on a page or its picture',await t.page.$$eval('#col figure.fig, #col figure.fig img',es=>es.every(e=>{const c=getComputedStyle(e);return ['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth','borderRadius'].every(x=>parseFloat(c[x])===0)&&c.boxShadow==='none';})));
  ok('each page is the screen wide, edge to edge (390 px)',f.every(x=>Math.abs(x.x)<.5&&Math.abs(x.w-390)<.5));
  ok('no gap between pages',f.slice(1).every((x,i)=>Math.abs(x.top-f[i].bottom)<1));
  ok('a page keeps its picture\'s proportions (780 × 1170 → 585 px tall)',Math.abs((f[0].bottom-f[0].top)-585)<2);
  ok('the title, the page count and the reading bar',(await text('.hero h1')).includes('Test Manga')&&(await text('.hero .log')).includes('6 pages')&&(await text('#barTitle small'))==='6 pages');
  ok('no "select text to highlight" line, no words or minutes',!(await t.page.$('.hero .howto'))&&!/words|min/.test(await text('.hero .log')));
  ok('page 1 has an alt text for a screen reader',await t.page.$eval('#col figure.fig img',i=>i.alt==='Page 1'));
  ok('the page does not scroll sideways',await t.page.evaluate(()=>{const s=document.createElement('style');s.textContent='html,body{overflow-x:visible!important}';document.head.append(s);const w=document.documentElement.scrollWidth<=document.documentElement.clientWidth;s.remove();return w;}));
  ok('nothing blocks pinch zoom on the pages (touch-action auto)',await t.page.$eval('#col figure.fig img',i=>{for(let e=i;e;e=e.parentElement) if(!['auto','manipulation'].includes(getComputedStyle(e).touchAction)) return false;return true;}));
  await until(()=>!document.querySelector('#toast').classList.contains('on'));await t.page.evaluate(y=>scrollTo(0,y),Math.max(0,f[0].top-150));await sleep(300);
  await shot('book-390-light');

  // Scroll: a tap on a page picks it like a picture in a text book (a ring, the toolbar without Word, with the ribbon); a colour
  // highlights the whole page ("Page N" in the drawer), tapped again it offers Remove; the ribbon bookmarks it. Touch at 390 and 320, mouse at 1280.
  const toolInfo=()=>t.page.evaluate(()=>{const tl=document.querySelector('#tool'),r=tl.getBoundingClientRect(),kids=[...tl.children].map(k=>k.getBoundingClientRect()).filter(k=>k.width>0),b=tl.querySelector('[data-a="bm"]');
    return {docked:tl.classList.contains('docked'),btns:[...tl.querySelectorAll('button')].map(x=>x.dataset.c||(x.dataset.a==='bm'?'bm':x.textContent)),fits:tl.scrollWidth<=tl.clientWidth,inside:r.left>=0&&r.right<=innerWidth,oneRow:Math.max(...kids.map(k=>k.top+k.height/2))-Math.min(...kids.map(k=>k.top+k.height/2))<3,
      bw:b&&b.getBoundingClientRect().width,pressed:b&&b.getAttribute('aria-pressed'),sw:Math.min(...[...tl.querySelectorAll('.sw')].map(x=>x.getBoundingClientRect().width))};});
  const stored=async cond=>{let st;for(let i=0;i<40;i++){st=await stateOf(t.page,'ch1');if(cond(st||{})) return st||{};await sleep(100);}return st||{};};
  const pageXY=async n=>t.page.$$eval('#col figure.fig',(fs,n)=>{fs[n].scrollIntoView({block:'center'});const r=fs[n].getBoundingClientRect();return [innerWidth/2,Math.max(r.top,0)+Math.min(r.bottom,innerHeight)/2-Math.max(r.top,0)/2];},n);
  const tapPage=async(n,touch)=>{const [x,y]=await pageXY(n);await sleep(250);if(touch) await t.page.touchscreen.tap(x,y);else await t.page.mouse.click(x,y);await sleep(350);};
  const toolShown=()=>vis('#tool');
  const flow=async(touch,w)=>{
    const tag=`${w} px ${touch?'touch':'mouse'}`;
    await t.page.setViewport({width:w,height:touch?844:900,deviceScaleFactor:touch?2:1,hasTouch:touch,isMobile:touch});
    await t.page.reload({waitUntil:'networkidle0'});await t.reader();await settle();await sleep(500);
    const ids=(await figs(t.page)).map(x=>x.id);
    await tapPage(3,touch);
    ok(`${tag}: a tap on a page picks it: a ring on that page only, no viewer`,await toolShown()&&!(await vis('#lightbox'))&&await t.page.$$eval('#col figure.sel',fs=>fs.length===1&&fs[0].dataset.pid===document.querySelectorAll('#col figure.fig')[3].dataset.pid)&&(await text('#hlCount'))==='0');
    let ti=await toolInfo();
    ok(`${tag}: the toolbar has four colours, Note and the ribbon, no Word`,ti.btns.join()==='sun,coral,sky,amber,Note,bm'&&ti.pressed==='false'&&ti.docked===touch);
    ok(`${tag}: the toolbar fits: one row, inside the screen, ribbon and swatches wide enough`,ti.fits&&ti.inside&&ti.oneRow&&ti.bw>=28&&ti.sw>=(w===390?40:30));
    if(touch&&w===390) await t.page.screenshot({path:join(process.env.SHOTS_DIR||t.tmp,'page-picked-390.png')});
    ok(`${tag}: the pick ring shows (dashed outline)`,await t.page.$eval('#col figure.sel',f=>getComputedStyle(f).outlineStyle==='dashed'));
    await t.page.click('#tool [data-c="sky"]');
    let st=await stored(s=>(s.hl||[]).length===1);
    ok(`${tag}: a colour makes a picture highlight on that page: img true, one seg on its pid`,st.hl.length===1&&st.hl[0].img===true&&st.hl[0].color==='sky'&&st.hl[0].segs.length===1&&st.hl[0].segs[0].pid===ids[3]&&st.hl[0].segs[0].s===0&&st.hl[0].segs[0].e===0);
    ok(`${tag}: the page shows the highlight look and the count is 1`,await t.page.$eval(`#col figure.fig[data-pid="${ids[3]}"]`,f=>f.classList.contains('pic')&&f.classList.contains('c-sky'))&&(await text('#hlCount'))==='1'&&!(await toolShown()));
    ok(`${tag}: the highlighted page is framed inside itself in the swatch colour (an outline on its picture)`,await t.page.$eval(`#col figure.fig[data-pid="${ids[3]}"] img`,i=>{const c=getComputedStyle(i);return c.outlineStyle==='solid'&&parseFloat(c.outlineWidth)>=8&&parseFloat(c.outlineOffset)<0;}));
    if(touch&&w===390){await t.page.evaluate(()=>scrollBy(0,-100));await sleep(250);await t.page.screenshot({path:join(process.env.SHOTS_DIR||t.tmp,'page-highlighted-390.png')});}
    await t.page.click('#bHl');await t.page.waitForSelector('#drawer.open');
    ok(`${tag}: the Highlights drawer lists it as "Page 4" with a small square of the page`,(await text('#drList .hcard .q')).trim()==='Page 4'&&await t.page.$eval('#drList .hcard .hpic img',i=>i.getBoundingClientRect().width>0&&i.getBoundingClientRect().width<=64));
    await t.closeDrawer();
    await tapPage(3,touch);ti=await toolInfo();
    ok(`${tag}: tapped again it shows its colour, Note, Remove and the ribbon`,ti.btns.join()==='sun,coral,sky,amber,Note,Remove,bm'&&await t.page.$eval('#tool [data-c="sky"]',b=>b.classList.contains('on')));
    ok(`${tag}: that toolbar fits too`,ti.fits&&ti.inside&&ti.oneRow&&ti.bw>=28&&ti.sw>=(w===390?40:30));
    // the ribbon on the picked page: bookmarks it, then un-bookmarks it
    await t.page.click('#tool [data-a="bm"]');
    st=await stored(s=>(s.bm||[]).length===1);
    ok(`${tag}: the ribbon bookmarks the picked page (its pid), and closes the toolbar`,st.bm.length===1&&st.bm[0].pid===ids[3]&&!(await toolShown())&&await t.page.$eval(`#col figure.fig[data-pid="${ids[3]}"]`,f=>f.classList.contains('bmk')));
    await tapPage(3,touch);ti=await toolInfo();
    ok(`${tag}: the ribbon shows pressed on a bookmarked page`,ti.pressed==='true');
    await t.page.click('#tool [data-a="bm"]');
    st=await stored(s=>!(s.bm||[]).length);
    ok(`${tag}: the ribbon again un-bookmarks it`,!(st.bm||[]).length&&!(await t.page.$('#col figure.fig.bmk')));
    // Remove: to the Trash as "Page 4"
    await tapPage(3,touch);await t.page.click('#tool [data-a="del"]');
    st=await stored(s=>!(s.hl||[]).length);
    ok(`${tag}: Remove takes the highlight off the page and into the Trash as "Page 4"`,!(st.hl||[]).length&&(await text('#hlCount'))==='0'&&!(await t.page.$('#col figure.fig.pic')));
    await home();await t.page.click('#setBtn');await t.page.waitForSelector('#setM:not(.hidden)');await t.page.click('#trashBtn');await t.page.waitForSelector('#trashList .tr-row');
    ok(`${tag}: the Trash quotes it as "Page 4"`,(await t.page.$$eval('#trashList .tr-row .q',qs=>qs.map(q=>q.textContent.trim()))).includes('Page 4'));
    for(let i=0;i<3&&await t.page.$('.modal:not(.hidden)');i++){await t.page.keyboard.press('Escape');await sleep(150);}
    await openBook('Test Manga · 1');
    // a swipe that starts on a page scrolls; it doesn't pick it
    if(touch){
      const [x,y]=await pageXY(1);await sleep(250);const y0=await t.page.evaluate(()=>scrollY);
      await t.page.touchscreen.touchStart(x,y);for(let i=1;i<=6;i++) await t.page.touchscreen.touchMove(x,y-i*14);await t.page.touchscreen.touchEnd();await sleep(450);
      ok(`${tag}: a swipe that starts on a page scrolls and picks nothing`,(await t.page.evaluate(()=>scrollY))>y0+20&&!(await toolShown())&&!(await t.page.$('#col figure.sel')));
    }else{
      const [x,y]=await pageXY(1);await t.page.mouse.move(x,y);await t.page.mouse.down();await t.page.mouse.move(x+40,y+30,{steps:4});await t.page.mouse.up();await sleep(350);
      ok(`${tag}: a mouse drag across a page picks nothing`,!(await toolShown())&&!(await t.page.$('#col figure.sel')));
      await t.page.keyboard.press('1');await sleep(200);
      ok(`${tag}: key 1 with nothing picked highlights nothing`,(await text('#hlCount'))==='0');
    }
  };
  await flow(true,390);
  await flow(true,320);
  await flow(false,1280);
  await t.page.setViewport({width:390,height:844,deviceScaleFactor:2,hasTouch:false,isMobile:false});
  await t.page.reload({waitUntil:'networkidle0'});await t.reader();await settle();await sleep(400);
  ok('no page takes focus from the keyboard',await t.page.$$eval('#col figure.fig',fs=>fs.every(f=>f.tabIndex===-1)));

  // bookmarks: the Contents drawer's "Bookmark this page" marks the page at the top; the Contents drawer lists it and jumps to it
  await t.page.evaluate(()=>scrollTo(0,0));await sleep(200);
  const y3=f[2].top-90;await t.page.evaluate(y=>scrollTo(0,y),y3);await sleep(500);
  await t.openDrawer('#bToc','#toc');await t.page.click('#bmAdd');await until(()=>/Bookmarked/.test(document.querySelector('#toast').textContent));
  let st=await stateOf(t.page,'ch1');
  ok('a bookmark is placed on a page: its block id is that page\'s',st&&st.bm&&st.bm.length===1&&st.bm[0].pid===f[2].id);
  ok('the bookmarked page shows a ribbon',await t.page.$eval(`#col figure.fig[data-pid="${f[2].id}"]`,e=>e.classList.contains('bmk')&&getComputedStyle(e,'::after').content!=='none'));
  await t.closeDrawer();await t.page.evaluate(()=>scrollTo(0,0));await sleep(300);
  await t.openDrawer('#bToc','#toc');
  ok('Contents lists the bookmark as "Page 3"',(await text('#tocList .bmg')).includes('Page 3'));
  await t.page.click('#tocList .bmgo');await sleep(700);
  const top=await t.page.$eval(`#col figure.fig[data-pid="${f[2].id}"]`,e=>e.getBoundingClientRect().top);
  ok('a tap on it jumps to that page',top>-2&&top<200);
  await t.page.click('#bHl');await t.page.waitForSelector('#drawer.open');
  ok('the Highlights drawer lists it as a bookmark, "Page 3"',(await text('#drList')).includes('Page 3'));
  await t.closeDrawer();

  // the reading place survives a reload
  const y=Math.round(f[4].top-100);await t.page.evaluate(y=>scrollTo(0,y),y);
  // the place is saved about a second after the last scroll (400 ms to settle, 500 ms to coalesce, then the write); a reload before then keeps the older place. Wait for it to land.
  for(let i=0;i<60&&Math.abs(((await stateOf(t.page,'ch1'))||{}).pos-y)>=6;i++) await sleep(100);
  await t.page.emulateCPUThrottling(20); // a slow phone: the pictures decode after the first frames
  await t.page.reload({waitUntil:'networkidle0'});await t.reader();await settle();await sleep(900);
  await t.page.emulateCPUThrottling(1);
  const y2=await t.page.evaluate(()=>scrollY);
  ok(`after a reload the reader is back at its place (${y} → ${y2})`,Math.abs(y2-y)<6);

  // the end of the chapter: ← → links to the neighbours on the shelf
  await t.page.evaluate(()=>document.querySelector('#land').scrollIntoView());await sleep(400);
  ok('the end shows the chapter links, → to chapter 2 and none back',await t.page.$eval('#land',l=>!!l.querySelector('a.next')&&!l.querySelector('a.prev')));
  ok('"Copy all highlights" and Export are not offered, the message is the chapter\'s',await t.page.$eval('#land',l=>l.querySelector('#landCopy').classList.contains('hidden')&&l.querySelector('#landExp').classList.contains('hidden'))&&(await text('#landMsg')).includes('end of the chapter'));
  await t.page.click('#land a.next');await t.reader();await sleep(500);
  ok('→ opens chapter 2, also pages (3 of them)',(await text('.hero h1')).includes('Two')&&(await figs(t.page)).length===3&&(await text('#barTitle small'))==='3 pages');
  ok('chapter 2 has a ← back to chapter 1',!!(await t.page.$('#land a.prev')));

  // dark, at 390
  await home();await openBook('Test Manga · 1');
  await t.page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);await sleep(300);
  await t.page.evaluate(()=>scrollTo(0,0));await sleep(300);
  await t.page.evaluate(()=>document.querySelector('#col figure.fig').scrollIntoView());await t.page.evaluate(()=>scrollBy(0,-150));await sleep(300);await shot('book-390-dark');
  await t.page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);

  // an iPhone 11, 414 px wide: pages still edge to edge
  await home();await openBook('Test Manga · 1');
  await t.page.setViewport({width:414,height:896,deviceScaleFactor:2});await sleep(500);
  f=await figs(t.page);
  ok('414 px: each page is the screen wide, edge to edge, no gaps',f.every(x=>Math.abs(x.x)<.5&&Math.abs(x.w-414)<.5)&&f.slice(1).every((x,i)=>Math.abs(x.top-f[i].bottom)<1));
  await t.page.evaluate(()=>scrollTo(0,0));await t.page.evaluate(()=>document.querySelector('#col figure.fig').scrollIntoView());await t.page.evaluate(()=>scrollBy(0,-150));await sleep(300);await shot('book-414-light');
  await t.page.setViewport({width:390,height:844,deviceScaleFactor:2});await sleep(300);

  // a wide screen: a reading width, centred
  await home();await openBook('Test Manga · 1');
  await t.page.setViewport({width:1280,height:900,deviceScaleFactor:1});await sleep(500);
  f=await figs(t.page);
  ok('wide screen: pages are a comfortable width (≤ 704 px) and centred, still no gaps',f.every(x=>x.w>=600&&x.w<=705&&Math.abs(x.x+x.w/2-640)<2)&&f.slice(1).every((x,i)=>Math.abs(x.top-f[i].bottom)<1));
  await t.page.evaluate(()=>document.querySelector('#col figure.fig').scrollIntoView());await t.page.evaluate(()=>scrollBy(0,-150));await sleep(300);await shot('book-desktop-1280-light');
  await t.page.setViewport({width:390,height:844,deviceScaleFactor:2});await sleep(300);

  // a book with some text keeps its figures as before
  await home();await openBook('Pictures at Sea');
  ok('a mixed book is not in pages mode, keeps its captions and viewer buttons',!(await t.page.$eval('#col',c=>c.classList.contains('paged')))&&(await t.page.$$('#col figcaption')).length===1&&(await t.page.$$('#col .zoom')).length===2);
  ok('its title line still says words and minutes, and the highlight how-to',/words/.test(await text('.hero .log'))&&!!(await t.page.$('.hero .howto'))&&(await text('#barTitle small')).endsWith('min'));
  await t.page.$eval('#col figure.fig',e=>e.scrollIntoView({block:'center'}));await t.page.click('#col figure.fig img');
  ok('a tap on its picture still gives the toolbar',await until(()=>!document.querySelector('#tool').classList.contains('hidden')));
  ok('and a figure is narrower than the screen, in a frame, as before',(await figs(t.page))[0].w<390&&await t.page.$eval('#col figure.fig img',i=>getComputedStyle(i).borderRadius==='14px'));
  await t.page.keyboard.press('Escape');

  // ---- signed in (Firebase faked)
  const p=await cloudIn(t,'new');
  await p.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);await sleep(200);
  ok('the offline cache starts with no size limit (CACHE_SIZE_UNLIMITED)',await p.evaluate(()=>window.__cacheOpts&&window.__cacheOpts.cacheSizeBytes===-1));
  await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');
  ok('signed in: Settings has "On this device" with the clear button',await vis('#sDevice',p)&&(await text('#devClear',p))==='Clear this device’s copy');
  await p.waitForFunction(()=>document.querySelector('#sDevInfo').textContent.includes('This device holds about'),{timeout:5000}).catch(()=>{});
  ok('it says how much this device holds',/This device holds about \d/.test(await text('#sDevInfo',p)));
  await p.evaluate(()=>document.querySelector('#sDevice').scrollIntoView({block:'center'}));await sleep(200);
  await p.screenshot({path:join(t.repo,'tests/browser/out','pages-settings-390.png')});
  const shotTo=async(name)=>{if(shots) await p.screenshot({path:join(shots,`manga-pages-${name}.png`)});};
  await shotTo('settings-390-light');

  const clickClear=async()=>{await p.evaluate(()=>{localStorage.removeItem('__fslog');});await p.click('#devClear');};
  const confirmUp=()=>p.waitForFunction(()=>!document.querySelector('#confirmM').classList.contains('hidden'),{timeout:3000}).then(()=>true,()=>false);
  const err=()=>p.$eval('#setErr',e=>e.classList.contains('hidden')?'':e.textContent);
  const log=()=>p.evaluate(()=>localStorage.getItem('__fslog')||'');

  // offline: refused before anything
  await p.setOfflineMode(true);
  await clickClear();await sleep(300);
  ok('offline: a plain message, no dialog, nothing touched',/offline/i.test(await err())&&!(await vis('#confirmM',p))&&(await log())==='');
  await p.setOfflineMode(false);
  await sleep(300);

  // unsynced writes: the dialog, then a refusal when Firestore doesn't confirm, with the instance left running
  await p.evaluate(()=>{localStorage.setItem('__pending','1');});
  await clickClear();
  ok('the confirm dialog asks in the app\'s words',await confirmUp()&&(await text('#cfH',p))==='Clear this device’s copy?'&&(await text('#cfBody',p)).includes('Nothing is deleted from your account.'));
  await shotTo('settings-confirm-390-light');
  await p.click('#cfGo');
  const refused=await p.waitForFunction(()=>/haven’t synced/.test(document.querySelector('#setErr').textContent),{timeout:25000}).then(()=>true,()=>false);
  ok('writes not synced within the wait: refused with a plain message',refused);
  ok('and nothing was terminated or cleared',(await log())==='wait'&&(await text('#devClear',p))==='Clear this device’s copy');

  // the server doesn't answer (its daily limit is used up, say): the shelf couldn't load again, so nothing is cleared
  await p.evaluate(()=>{localStorage.removeItem('__pending');localStorage.setItem('__aggfail','1');});
  await clickClear();await confirmUp();await p.click('#cfGo');
  await p.waitForFunction(()=>/account didn’t answer/.test(document.querySelector('#setErr').textContent),{timeout:8000}).catch(()=>{});
  ok('no answer from the account: refused, nothing terminated or cleared',/account didn’t answer/.test(await err())&&(await log())==='wait');
  await p.evaluate(()=>{localStorage.removeItem('__aggfail');});

  // Cancel in the dialog: nothing happens
  await p.evaluate(()=>{localStorage.removeItem('__pending');});
  await clickClear();await confirmUp();await p.click('#confirmM [data-cancel]');await sleep(300);
  ok('Cancel in the dialog touches nothing',(await log())==='');

  // another tab holds the cache
  await p.evaluate(()=>{localStorage.setItem('__othertab','1');});
  await clickClear();await confirmUp();await p.click('#cfGo');
  await p.waitForFunction(()=>/Another own-shelf tab/.test(document.querySelector('#setErr').textContent),{timeout:8000}).catch(()=>{});
  ok('another tab open: told to close the other tabs',/Close the others/.test(await err()));
  ok('the instance was shut down for the attempt, so the button now says Reload',(await log())==='wait,terminate'&&(await text('#devClear',p))==='Reload');

  // success: the cache and the search index go, the page reloads
  await p.evaluate(()=>{localStorage.removeItem('__othertab');});
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('own-shelf-libix',1);q.onupgradeneeded=()=>q.result.createObjectStore('ix');q.onsuccess=()=>{q.result.transaction('ix','readwrite').objectStore('ix').put({id:'zz'},'zz|marker').transaction.oncomplete=()=>{q.result.close();r();};};}));
  await p.reload({waitUntil:'networkidle0'});await p.waitForSelector('#shelf:not(.hidden)');
  await p.click('#setBtn');await p.waitForSelector('#setM:not(.hidden)');
  await p.evaluate(()=>{localStorage.removeItem('__fslog');window.__stay=1;});
  await p.evaluate(async()=>{const c=await caches.open('own-shelf-ext');await c.put('art/old-painting.jpg',new Response('x'));await c.put('https://cdn.jsdelivr.net/kept.js',new Response('x'));localStorage.setItem('__prefsWas',localStorage.getItem('upwind:prefs')||'');});
  await p.click('#devClear');await confirmUp();await p.click('#cfGo');
  const reloaded=await p.waitForFunction(()=>!window.__stay,{timeout:8000}).then(()=>true,()=>false);
  await p.waitForSelector('#shelf:not(.hidden)');
  ok('success: the page reloads',reloaded);
  ok('in order: writes confirmed, terminated, cache cleared',(await log())==='wait,terminate,clear');
  ok('files of older versions are gone; the libraries it needs offline and this device’s settings stay',await p.evaluate(async()=>{const c=await caches.open('own-shelf-ext');
    return !(await c.match('art/old-painting.jpg'))&&!!(await c.match('https://cdn.jsdelivr.net/kept.js'))&&(localStorage.getItem('upwind:prefs')||'')===localStorage.getItem('__prefsWas');}));
  ok('the search index kept on the device is gone too',await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('own-shelf-libix',1);q.onupgradeneeded=()=>q.result.createObjectStore('ix');
    q.onsuccess=()=>{const g=q.result.transaction('ix').objectStore('ix').get('zz|marker');g.onsuccess=()=>{q.result.close();r(g.result===undefined);};};})));
});
