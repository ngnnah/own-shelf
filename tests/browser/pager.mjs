// Pages mode of a page book (a book whose blocks are all pictures, drawn here on a canvas): one page at a time in a
// horizontal scroll-snap strip. Right to left by default (a swipe right or a tap on the left third turns forward), left to
// right by a switch; arrow keys; the middle third shows or hides the bars; pinch zoom (a page scale set through the
// DevTools protocol) stops a swipe turning; no end page between chapters (a swipe past the last page opens the next chapter), the end page kept on a chapter with nothing after it; a swipe
// back from page 1 opening the chapter before at its last page; a chapter beyond opening only once the finger lifts, and
// not when the strip is carried onto an outer slide just as a chapter opens; the place (ST.pg) surviving a reload and a mode switch;
// a swipe moving exactly one page (slow or a flick, right to left and left to right), never leaving the chapter from a middle page, and leaving it once and only from the last (first) page; chapter moves replacing the history entry, so Back goes to the shelf in one step; progress and finishing; the bar's bookmark button in Page view (shown only there, follows the page, add, remove, Undo, disabled on the end page, 390 and 320 px); the mini bar (Shelf, the page number, the view switch) while the full bar is hidden; a bookmark on a page and its jump; Scroll mode and a book with text unchanged.
// Usage: node tests/browser/pager.mjs [repo dir]
// Screenshots: out/pager-*.png, and manga-paged-*.png in $SHOTS_DIR when it is set.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('pager',8201);
const {ok,must,vis,text,until}=t;
const page=t.page;

const draw=(n,w,h)=>page.evaluate((n,w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);const col=['#3E7CC9','#2FBF8A','#F2668A','#F28C28','#7A4E2D','#4E8FF0','#6C5CE7','#00A8A8'][n%8];
  g.fillStyle=col;g.fillRect(w*.08,h*.06,w*.84,h*.34);g.fillStyle='#ddd';g.fillRect(w*.08,h*.44,w*.4,h*.24);g.fillRect(w*.52,h*.44,w*.4,h*.24);g.fillStyle='#222';g.font=`bold ${Math.min(w,h)*.35}px sans-serif`;g.textAlign='center';g.fillText(String(n+1),w/2,h*.9);
  g.strokeStyle='#ff00aa';g.lineWidth=6;g.strokeRect(3,3,w-6,h-6);return c.toDataURL('image/png');},n,w,h);
const doc=(id,title,blocks)=>({id,title,author:'',written:'',source:'',words:blocks.reduce((a,b)=>a+(b.text?b.text.split(/\s+/).length:0),0),
  sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',blocks:blocks.map((b,i)=>({id:'b'+i,sec:0,...b}))});
const P=(n)=>draw(n,780,1170),S=(n)=>draw(n,1400,900); // a page and a spread
const ch2=[await P(0),await S(1),await P(2),await P(3)],ch1=[await P(4),await P(5)],ch3=[await P(6),await P(7)];
const book=(id,title,imgs)=>({meta:{id,shelf:'s1'},doc:doc(id,title,imgs.map(src=>({t:'img',src}))),state:{hl:[],pos:0,maxP:0,done:[],shelf:'s1'}});
const long=book('long','Long Pages',[...ch2,...ch1,...ch3,ch2[0],ch2[2],ch1[1],ch3[0]]); // 12 pages, on a shelf of its own (not in the series)
long.meta.shelf=long.state.shelf='s2';
const marked=book('hl1','Marked Pages',[ch1[0],ch1[1],ch2[0],ch2[2]]); // pages 1-3 carry picture highlights: Sunny, Sky with a note, Coral; page 4 none
marked.meta.shelf=marked.state.shelf='s3'; // a shelf of its own: books on one shelf are a series, and a page-1 tap back would open the one before
marked.state.hl=[{id:'hA',color:'sun',note:'',segs:[{pid:'b0',s:0,e:0}],img:true,at:1},{id:'hB',color:'sky',note:'A note on page two',segs:[{pid:'b1',s:0,e:0}],img:true,at:2},{id:'hC',color:'coral',note:'',segs:[{pid:'b2',s:0,e:0}],img:true,at:3}];
const mixed={meta:{id:'mix1'},doc:doc('mix1','Pictures at Sea',[{t:'p',text:'First paragraph of a book with words. '.repeat(8),marks:[],fns:[]},{t:'img',src:ch1[0],alt:'A blue harbour'},{t:'p',text:'Second paragraph. '.repeat(8),marks:[],fns:[]}]),state:{hl:[],pos:0,maxP:0,done:[]}};
writeFileSync(join(t.tmp,'pager.json'),JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),shelves:[{id:'s1',name:'Manga'},{id:'s2',name:'Other'},{id:'s3',name:'Marked'}],
  books:[book('c1','Test Manga · 1. One',ch1),book('c2','Test Manga · 2. Two',ch2),book('c3','Test Manga · 3. Three',ch3),long,marked,mixed]}));

const stateOf=(p,id)=>p.evaluate(id=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get('state:'+id);g.onsuccess=()=>{r.result.close();res(g.result);};};}),id);
const shots=process.env.SHOTS_DIR;
const shot=async(label)=>{await t.shot(label);if(shots) await page.screenshot({path:join(shots,`manga-paged-${label.replace(/^(.*)-(\d+)-(light|dark)$/,'$1-$2-$3')}.png`)});};
const openBook=async title=>{await page.click(`.cover[aria-label^="${title}"]`);await t.reader();await sleep(300);};
const pmIs=async x=>(await text('#pmNum')).split(' · ').pop()===x; // the number's page part: the chapter's number may lead it
const where=()=>text('#barTitle small'); // "3 / 4", or "2 pages" on an end page
const at=async s=>until(s=>document.querySelector('#barTitle small').textContent===s,s);
// a finger drag across the page by dx, 10 steps, so the strip's snap sees a real swipe
const swipe=async dx=>{const y=400,x0=dx>0?80:340;await page.touchscreen.touchStart(x0,y);for(let i=1;i<=10;i++){await page.touchscreen.touchMove(x0+dx*i/10,y);await sleep(8);}await page.touchscreen.touchEnd();};
const tapAt=async fx=>{await page.touchscreen.tap(Math.round(fx*414),420);await sleep(350);};
const barsOn=()=>page.evaluate(()=>getComputedStyle(document.querySelector('#bar')).visibility==='visible'&&document.body.classList.contains('pgbars'));
const home=async()=>{if(!(await barsOn())){await tapAt(.5);}await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');};
// the place is saved about a second after the last move: wait for it to land
const saved=async(id,f)=>{for(let i=0;i<60;i++){const s=await stateOf(page,id);if(s&&f(s)) return true;await sleep(100);}return false;};

await t.run(async()=>{
  await page.setViewport({width:414,height:896,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  if(process.env.THROTTLE) await page.emulateCPUThrottling(+process.env.THROTTLE);
  await enterLocalMode(t,must);
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.tmp,'pager.json'));
  await until(()=>/Restored|Added/i.test(document.querySelector('#toast').textContent));
  await page.waitForSelector('.cover[aria-label^="Test Manga · 2"]');

  // ---- Pages mode is the default for a page book
  await openBook('Test Manga · 2');
  ok('a page book opens in Pages mode: the pager shows, the column does not',await vis('#pager')&&!(await vis('#reader')));
  ok('page 1 of 4, the bars hidden',(await where())==='1 / 4'&&!(await barsOn()));
  let r=await page.$eval('#pager .pgs[data-i="0"] img',i=>{const b=i.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,iw:innerWidth,ih:innerHeight,fit:getComputedStyle(i).objectFit};});
  ok('the page fills the screen, fitted whole (contain), no margins',r.x===0&&r.y===0&&r.w===r.iw&&r.h===r.ih&&r.fit==='contain');
  ok('the picture itself touches both sides: its drawn width is the screen width (portrait phone), and the app adds no padding, border, radius or shadow',await page.$eval('#pager .pgs[data-i="0"] img',i=>{const cs=getComputedStyle(i),k=Math.min(innerWidth/i.naturalWidth,innerHeight/i.naturalHeight);return Math.abs(i.naturalWidth*k-innerWidth)<.5&&['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth','borderRadius'].every(x=>parseFloat(cs[x])===0)&&cs.boxShadow==='none';}));
  ok('only the pages near this one hold their picture',await page.$$eval('#pager .pgs[data-i] img',a=>a.length)===3);
  await until(()=>!document.querySelector('#toast').classList.contains('on'));
  await sleep(700);
  await shot('page-bars-hidden-414-light');

  // ---- the bars: a tap in the middle third
  await tapAt(.5);
  ok('a tap in the middle shows the bars, and the page did not turn',(await barsOn())&&(await where())==='1 / 4');
  ok('the mode button and the order switch are in the bar',(await vis('#bPgMode'))&&(await vis('#bPgDir'))&&!(await vis('#bFind')));
  await shot('bars-shown-414-light');
  await tapAt(.5);
  ok('a second middle tap hides them',!(await barsOn()));

  // ---- the mini bar: Shelf, the page number and the view switch, while the full bar is hidden
  const miniOn=()=>page.evaluate(()=>{const m=document.querySelector('#pgMini');if(!m) return false;const b=m.getBoundingClientRect();return getComputedStyle(m).display!=='none'&&b.width>0;});
  const tapEl=async sel=>{const b=await page.$eval(sel,e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});await page.touchscreen.tap(Math.round(b.x),Math.round(b.y));await sleep(250);};
  ok('the mini bar shows while the full bar is hidden: Shelf, "Ch 2 · 1 / 4", the pen and the view switch, three labelled buttons',(await miniOn())&&(await text('#pmNum'))==='Ch 2 · 1 / 4'&&await page.$eval('#pgMini',m=>{const bs=[...m.querySelectorAll('button')];return bs.length===3&&bs.every(b=>b.getAttribute('aria-label')&&b.tabIndex>=0);}));
  ok('it sits top right, a small pill',await page.$eval('#pgMini',m=>{const b=m.getBoundingClientRect();return b.top>=0&&Math.abs(b.right-(innerWidth-8))<2&&b.height<44;}));
  await shot('minibar-414-light');
  await tapEl('#pmNum');
  ok('a tap on the mini bar\'s number neither turns the page nor shows the full bar',(await where())==='1 / 4'&&!(await barsOn())&&(await miniOn()));
  await page.keyboard.press('Escape');await sleep(100);
  await tapAt(.5);
  ok('when the full bar shows, the mini bar hides',(await barsOn())&&!(await miniOn()));
  await tapAt(.5);
  ok('and it is back when the full bar hides',(await miniOn())&&!(await barsOn()));

  // ---- right to left: swipe right and a tap on the left third turn forward
  await swipe(250);
  ok('right to left: a swipe right goes to the next page',await at('2 / 4'));
  ok('the mini bar\'s number follows the turn',(await pmIs('2 / 4')));
  {const b=await page.$eval('#pgMini',m=>{const r=m.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};});
   await page.touchscreen.touchStart(b.x,b.y);for(let i=1;i<=10;i++){await page.touchscreen.touchMove(b.x-25*i,b.y);await sleep(8);}await page.touchscreen.touchEnd();}
  ok('a swipe that starts on the mini bar still turns the page (back to 1 / 4)',await at('1 / 4'));
  await swipe(250);await at('2 / 4');
  ok('the spread fits whole too: wider than tall, full width',await page.$eval('#pager .pgs[data-i="1"] img',i=>{const n=i.naturalWidth/i.naturalHeight,b=i.getBoundingClientRect();return n>1&&b.width===innerWidth;}));
  await shot('spread-414-light');
  await swipe(-250);
  ok('a swipe left goes back',await at('1 / 4'));
  await tapAt(.12);
  ok('a tap on the left third goes to the next page',await at('2 / 4'));
  await tapAt(.88);
  ok('a tap on the right third goes back',await at('1 / 4'));
  await page.keyboard.press('ArrowLeft');
  ok('ArrowLeft goes to the next page',await at('2 / 4'));
  await page.keyboard.press('ArrowRight');
  ok('ArrowRight goes back',await at('1 / 4'));

  // ---- left to right
  await tapAt(.5);await page.click('#bPgDir');
  ok('the order switch flips it, kept on the device (not in the book\'s state)',await page.evaluate(()=>localStorage.getItem('upwind:pgdir')==='"ltr"'&&document.querySelector('#pager').dir==='ltr'));
  await shot('mode-and-order-414-light');
  await page.click('#bPgDir');await page.click('#bPgDir'); // back to rtl and again to ltr: still working
  await tapAt(.5);
  await swipe(-250);
  ok('left to right: a swipe left goes to the next page',await at('2 / 4'));
  await tapAt(.12);
  ok('a tap on the left third goes back',await at('1 / 4'));
  await tapAt(.88);
  ok('a tap on the right third goes to the next page',await at('2 / 4'));
  await page.keyboard.press('ArrowRight');
  ok('ArrowRight goes forward',await at('3 / 4'));
  await page.keyboard.press('ArrowLeft');await at('2 / 4');
  await tapAt(.5);await page.click('#bPgDir');await tapAt(.5); // back to right to left
  ok('and back to right to left',await page.$eval('#pager',p=>p.dir==='rtl'));

  // ---- zoomed in: a double tap zooms back out to the whole page (Nhat, 2026-12-21). The scale is Emulation's override (CI's Chrome ignores a synthesized pinch),
  // so the check is on the viewport meta's content: the reset content, then the original back
  {
    const c2=await page.createCDPSession();
    const zoomed=()=>page.evaluate(()=>document.querySelector('#pager').classList.contains('zoomed')&&visualViewport.scale>1.02);
    const meta0=await page.evaluate(()=>{window.__m=[];const m=document.querySelector('meta[name=viewport]');new MutationObserver(()=>window.__m.push(m.getAttribute('content'))).observe(m,{attributes:true,attributeFilter:['content']});return m.getAttribute('content');});
    const pg0=await where();
    try{
      await c2.send('Emulation.setPageScaleFactor',{pageScaleFactor:2.2});
      ok('zoomed in: the page is zoomed',await until(()=>document.querySelector('#pager').classList.contains('zoomed')));
      await page.touchscreen.tap(60,420);await sleep(600);
      ok('a single tap while zoomed does nothing: same page, still zoomed, the meta untouched',(await where())===pg0&&await zoomed()&&(await page.evaluate(()=>window.__m.length))===0);
      await page.touchscreen.tap(60,420);await page.touchscreen.tap(62,421);
      ok('a double tap while zoomed changes the viewport meta (a reset content)',await until(()=>window.__m.length>0));
      await sleep(600);
      ok('…and puts its original content back, whatever came between',await page.evaluate(m=>window.__m.length>=2&&window.__m.at(-1)===m&&document.querySelector('meta[name=viewport]').getAttribute('content')===m&&window.__m.slice(0,-1).every(c=>c!==m),meta0));
      ok('…and the reset content drops the zoom for iOS (maximum-scale=1 among the changes) and for Chrome (a new initial-scale)',await page.evaluate(()=>window.__m.some(c=>/maximum-scale=1/.test(c))&&window.__m.some(c=>/initial-scale=1\.001/.test(c))));
      ok('…and no turn came of those taps',(await where())===pg0);
      await tapAt(.5);await tapAt(.5); // two slow taps (over 300 ms apart) in the middle, zoomed: nothing may have come of the double tap's second tap either
      // a pinch (two fingers down on the page, the scale moved by Emulation's override, the fingers lifted): out and ending under 1.5 snaps to the whole page (Nhat, 2026-12-23)
      const pinch=async(to,label,snaps)=>{
        await sleep(400);await page.evaluate(()=>{window.__m=[];});
        await c2.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:150,y:400,id:1},{x:260,y:440,id:2}]});
        await c2.send('Emulation.setPageScaleFactor',{pageScaleFactor:to});
        await c2.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        ok(label,snaps?await until(()=>window.__m.some(c=>/maximum-scale=1/.test(c))):(await sleep(600),(await page.evaluate(()=>window.__m.length))===0));
      };
      await pinch(1.3,'a pinch out that ends under 1.5 snaps to the whole page (the reset content)',true);
      await pinch(2.2,'a pinch in is left alone',false);
      await pinch(1.8,'a pinch out that stays above 1.5 is left alone',false);
      ok('…and no turn came of those pinches',(await where())===pg0);
    }finally{await c2.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});await c2.detach();}
    ok('scale back to 1: the strip turns again',await until(()=>!document.querySelector('#pager').classList.contains('zoomed')&&visualViewport.scale===1));
    await sleep(400);await swipe(250);
    ok('…and a swipe then turns the page',await at('3 / 4'));
    await swipe(-250);await at(pg0);await sleep(400);
    await page.touchscreen.tap(207,420);await page.touchscreen.tap(207,420);
    ok('a middle double tap when not zoomed still opens the page\'s box',await until(()=>!document.querySelector('#tool').classList.contains('hidden')));
    await page.keyboard.press('Escape');await sleep(450);
  }

  // ---- zoom: while zoomed, a swipe pans
  const cdp=await page.createCDPSession();
  await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
  ok('zoomed in: the strip stops turning',await until(()=>document.querySelector('#pager').classList.contains('zoomed')));
  await swipe(-250);await sleep(400); // toward the right: not at the left edge, where Chrome's own swipe-back would take the page away
  ok('a swipe while zoomed does not turn the page, and does not leave the book',(await where())==='2 / 4'&&/book=/.test(await page.evaluate(()=>location.search)));
  await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
  ok('zoomed out: turning again',await until(()=>!document.querySelector('#pager').classList.contains('zoomed')&&visualViewport.scale===1));
  await cdp.detach();await sleep(300);
  await swipe(250);
  {const good=await at('3 / 4');if(!good) console.log('DIAG',page.url(),await page.evaluate(()=>[history.length,document.body.className,document.querySelector('#barTitle').textContent,document.querySelector('#pager').scrollLeft,document.querySelector('#pager').clientWidth,document.querySelector('#pager').className,visualViewport.scale,visualViewport.offsetLeft,visualViewport.offsetTop,scrollX,scrollY]).catch(e=>String(e)));ok('a swipe turns the page again',good);}

  // ---- progress, finishing, the end page
  ok('progress follows the page (page 3 of 4 → 2/3)',await saved('c2',s=>Math.abs(s.maxP-2/3)<.02&&s.pg===2));
  ok('not finished before the last page',!(await stateOf(page,'c2')).finished);
  await swipe(250);await at('4 / 4');
  ok('the last page counts as finished and progress is full',await saved('c2',s=>s.finished===true&&s.maxP===1&&s.pg===3));
  ok('chapter 2 has a chapter after it: no end page in its strip, the next chapter\'s slide follows its last page',await page.$eval('#pager',p=>!p.querySelector('.endp')&&p.querySelectorAll('.pgs').length===6&&[...p.querySelectorAll('.pgs')].pop().dataset.side==='next'));
  ok('on its last page the bar reads "4 / 4" and the mini bar "4 / 4"',(await where())==='4 / 4'&&(await pmIs('4 / 4')));
  await shot('last-page-414-light');
  await swipe(250);
  ok('one swipe past the last page opens the next chapter at its first page, with no end page between',(await until(()=>/Three/.test(document.querySelector('.hero h1').textContent)))&&await at('1 / 2'));
  ok('…and the pager is on it (the first page, the bars hidden)',await vis('#pager')&&!(await barsOn()));
  await shot('next-chapter-414-light');
  ok('chapter 3 is the last of the series: its strip keeps an end page, and no slide after it',await page.$eval('#pager',p=>!!p.querySelector('.endp')&&!p.querySelector('.side[data-side="next"]')));
  await tapAt(.12);await tapAt(.12);
  ok('chapter 3: past its last page comes the end page ("2 pages", mini bar "2 / 2")',(await until(()=>document.querySelector('#barTitle small').textContent==='2 pages'))&&await vis('#pager .endp')&&(await pmIs('2 / 2')));
  ok('the end page has the series line ("3 of 3"), a link back to chapter 2, none forward, and Back to shelf',await page.$eval('#pager .endp',e=>/3 of 3/.test(e.textContent)&&!!e.querySelector('a.prev')&&!e.querySelector('a.next')&&!!e.querySelector('#pgShelf')));
  await shot('end-page-414-light');
  await tapAt(.88);await tapAt(.88);await at('1 / 2');await sleep(800); // back to chapter 3, page 1

  // ---- back before the first page: the chapter before, at its last page
  await swipe(-250);
  ok('a swipe back from page 1 opens the chapter before, at its last page',(await until(()=>/Two/.test(document.querySelector('.hero h1').textContent)))&&await at('4 / 4'));
  ok('chapter 2 again: still no end page, its last slide is the one for chapter 3',await page.$eval('#pager',p=>!p.querySelector('.endp')&&[...p.querySelectorAll('.pgs')].pop().dataset.side==='next'));

  // ---- the place survives a reload and a mode switch
  await tapAt(.88); // 4 → 3
  ok('on page 3',await at('3 / 4'));
  ok('the place is saved as a page number',await saved('c2',s=>s.pg===2));
  await page.reload({waitUntil:'networkidle0'});await t.reader();await sleep(500);
  ok('after a reload: back on page 3',(await where())==='3 / 4'&&await page.evaluate(()=>{const p=document.querySelector('#pager');return p.children[Math.round(Math.abs(p.scrollLeft)/p.clientWidth)].dataset.i==='2';}));
  await tapAt(.5);await page.click('#bPgMode');
  ok('the mode button switches to Scroll: the column shows, the pager is gone, the button is kept on the device',(await until(()=>!!document.querySelector('#col.paged img[src]')))&&await vis('#reader')&&!(await vis('#pager'))&&await page.evaluate(()=>localStorage.getItem('upwind:pgmode')==='"scroll"'));
  await until(()=>{const f=document.querySelector('#col figure.fig[data-pid="b2"]');return f&&f.getBoundingClientRect().top<200&&f.getBoundingClientRect().top>-50;});
  ok('Scroll mode is at page 3 (the page that was on screen)',await page.$eval('#col figure.fig[data-pid="b2"]',f=>{const y=f.getBoundingClientRect().top;return y>-50&&y<200;}));
  await shot('scroll-mode-414-light');
  await page.evaluate(()=>document.querySelector('#col figure.fig[data-pid="b3"]').scrollIntoView());await sleep(300);
  ok('Scroll mode saves the page too (page 4 at the top)',await saved('c2',s=>s.pg===3));
  await page.reload({waitUntil:'networkidle0'});await t.reader();
  await until(()=>{const f=document.querySelector('#col figure.fig[data-pid="b3"]');return f&&f.getBoundingClientRect().top<200&&f.getBoundingClientRect().top>-50;});
  ok('a reload in Scroll mode keeps its place, and it stays in Scroll mode',await vis('#reader')&&!(await vis('#pager'))&&await page.$eval('#col figure.fig[data-pid="b3"]',f=>f.getBoundingClientRect().top>-50&&f.getBoundingClientRect().top<200));
  ok('Scroll mode: the order switch is not shown, the mode button is',!(await vis('#bPgDir'))&&(await vis('#bPgMode')));
  await page.click('#bPgMode');
  ok('back to Pages: on page 4 (kept across the switch)',(await until(()=>document.querySelector('#barTitle small').textContent==='4 / 4'))&&await vis('#pager'));

  // ---- the mini bar's view switch: to Scroll, keeping the page (page 4 here, bars shown after the switch back)
  await tapAt(.5);
  ok('on page 4 with the bars hidden: the mini bar shows "4 / 4"',(await miniOn())&&(await pmIs('4 / 4')));
  await tapEl('#pmMode');
  ok('the mini bar\'s view switch goes to the Scroll view, and the mini bar is gone',(await until(()=>!!document.querySelector('#col.paged img[src]')))&&await vis('#reader')&&!(await vis('#pager'))&&!(await miniOn()));
  ok('…and the page is kept (page 4)',await saved('c2',s=>s.pg===3));
  await page.click('#bPgMode');
  ok('back to Pages on page 4',(await until(()=>document.querySelector('#barTitle small').textContent==='4 / 4'))&&await vis('#pager'));

  // ---- bookmarks on a page
  await tapAt(.88);await tapAt(.88);await at('2 / 4'); // 4 → 3 → 2
  await tapAt(.5);await t.openDrawer('#bToc','#toc');await page.click('#bmAdd');await until(()=>/Bookmarked/.test(document.querySelector('#toast').textContent));
  let st=await stateOf(page,'c2');
  ok('the bookmark button marks the page on screen (its block id is page 2\'s)',st&&st.bm&&st.bm.length===1&&st.bm[0].pid==='b1');
  ok('the page shows a ribbon',await page.$eval('#pager .pgs[data-i="1"]',e=>e.classList.contains('bmk')&&getComputedStyle(e,'::after').content!=='none'));
  await t.closeDrawer();await tapAt(.5);await tapAt(.88);await at('1 / 4'); // away to page 1
  await tapAt(.5);await t.openDrawer('#bToc','#toc');
  ok('Contents lists it as "Page 2"',(await text('#tocList .bmg')).includes('Page 2'));
  await page.click('#tocList .bmgo');
  ok('a tap on it opens that page',await at('2 / 4'));
  await t.closeDrawer();

  // ---- the mini bar's Shelf button leaves the book
  if(await barsOn()) await tapAt(.5);
  ok('the mini bar is there on page 2',(await miniOn())&&(await where())==='2 / 4');
  await tapEl('#pmShelf');await page.waitForSelector('#shelf:not(.hidden)');
  ok('its Shelf button leaves the book for the shelf',!(await vis('#pager')));
  await openBook('Test Manga · 2');

  // ---- the first chapter has no chapter before it: no start slide, and a swipe back from page 1 stays
  await home();await openBook('Test Manga · 1');
  ok('chapter 1: no slide before page 1',await page.$eval('#pager',p=>!p.querySelector('.side[data-side="prev"]')&&!!p.querySelector('.side[data-side="next"]')&&!p.querySelector('.endp')));

  // ---- a wide window
  await home();await openBook('Test Manga · 2');
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1});await sleep(500);
  ok('a wide window: it opens at its saved place (page 2) and the page is fitted whole inside the window',(await where())==='2 / 4'&&await page.$eval('#pager .pgs[data-i="1"] img',i=>{const b=i.getBoundingClientRect();return b.width<=innerWidth&&b.height<=innerHeight&&(b.width===innerWidth||b.height===innerHeight);}));
  await page.keyboard.press('ArrowLeft');
  ok('a Mac: ArrowLeft turns the page',await at('3 / 4'));
  await sleep(350);await page.mouse.click(1280*.9,400);
  ok('a mouse click on the right third goes back',await at('2 / 4'));
  await sleep(350);await page.mouse.click(1280*.1,400);
  ok('a click on the left third goes forward',await at('3 / 4'));
  await sleep(350);await page.mouse.click(640,400);
  ok('a click in the middle shows the bars',await barsOn());
  await shot('desktop-1280-light');
  await saved('c2',s=>s.pg===2); // the viewport change below reloads the page (isMobile): the place must have landed
  await page.setViewport({width:414,height:896,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(400);
  ok('back at phone width: still on page 3, aligned',(await where())==='3 / 4'&&await page.evaluate(()=>{const p=document.querySelector('#pager');return p.children[Math.round(Math.abs(p.scrollLeft)/p.clientWidth)].dataset.i==='2';}));

  // ---- a book with text: nothing changes
  await home();await openBook('Pictures at Sea');
  ok('a book with text: no pager, no mode button, its figures and caption-less pictures as before',!(await vis('#pager'))&&!(await vis('#bPgMode'))&&!(await vis('#bPgDir'))&&await vis('#reader')&&(await vis('#bFind')));

  // ---- the page number: a tap shows a slider under the mini bar; dragging it turns to that page
  await home();await openBook('Test Manga · 2');if(await barsOn()) await tapAt(.5);
  const slid=()=>page.evaluate(()=>{const w=document.querySelector('#pmSlide');return !!w&&!w.hidden&&getComputedStyle(w).display!=='none';});
  const sval=()=>page.$eval('#pmSlide input',r=>+r.value);
  // a drag on the slider's thumb from its value to fraction f of the track (0 = the left end), by finger
  const drag=async f=>{const g=await page.$eval('#pmSlide input',r=>{const b=r.getBoundingClientRect(),n=+r.max-+r.min,k=(+r.value-+r.min)/(n||1),rtl=getComputedStyle(r).direction==='rtl',tw=22;
      return {y:b.y+b.height/2,x0:b.x+tw/2+(rtl?1-k:k)*(b.width-tw),l:b.x+tw/2,w:b.width-tw};});
    const x1=g.l+f*g.w;await page.touchscreen.touchStart(g.x0,g.y);for(let i=1;i<=12;i++){await page.touchscreen.touchMove(g.x0+(x1-g.x0)*i/12,g.y);await sleep(16);}await page.touchscreen.touchEnd();await sleep(150);};
  const from=await where();
  ok('the slider starts hidden',!(await slid()));
  await tapEl('#pmNum');
  ok(`a tap on the page number shows the slider, on the page shown (${from}), pages 1 to 4`,(await slid())&&(await sval())===+from.split(' ')[0]&&await page.$eval('#pmSlide input',r=>r.min==='1'&&r.max==='4'&&r.step==='1')&&(await where())===from&&!(await barsOn()));
  ok('it sits under the mini bar, nearly the screen\'s width',await page.evaluate(()=>{const s=document.querySelector('#pmSlide').getBoundingClientRect(),m=document.querySelector('#pgMini').getBoundingClientRect();return s.top>=m.bottom&&s.width>=innerWidth-30&&s.height<44;}));
  ok('manga order: it runs right to left, page 1 at the right',await page.$eval('#pmSlide input',r=>getComputedStyle(r).direction==='rtl'));
  const marks=()=>page.$$eval('#pmSlide .pm-ticks span',a=>a.map(e=>e.textContent));
  ok('4 pages: the marks are just 1 and 4',JSON.stringify(await marks())==='["1","4"]');
  await drag(0);
  ok('a drag to the left end turns to page 4, the last page (not the end page)',(await at('4 / 4'))&&(await pmIs('4 / 4')));
  await drag(1);
  ok('a drag to the right end turns back to page 1',await at('1 / 4'));
  ok('the slider stays a moment after the finger lifts',await slid());
  ok('…then hides, the page kept',(await until(()=>document.querySelector('#pmSlide').hidden))&&(await where())==='1 / 4');
  await tapEl('#pmNum');await page.keyboard.press('ArrowLeft');
  ok('with the slider focused, an arrow key moves a page (left is forward in manga order)',await at('2 / 4'));
  await page.keyboard.press('Escape');
  ok('Escape hides it, the page kept',!(await slid())&&(await where())==='2 / 4');
  await tapEl('#pmNum');await tapAt(.5);
  ok('a tap on the page while it shows hides it, and neither turns the page nor shows the bars',!(await slid())&&(await where())==='2 / 4'&&!(await barsOn()));
  await tapEl('#pmNum');await swipe(250);
  ok('a swipe while it shows turns the page, and the slider follows',(await at('3 / 4'))&&(await sval())===3);
  await page.keyboard.press('Escape');
  await home();await openBook('Long Pages');if(await barsOn()) await tapAt(.5);
  await tapEl('#pmNum');
  ok('12 pages: the slider runs 1 to 12',(await slid())&&await page.$eval('#pmSlide input',r=>r.max==='12'));
  ok('a book on its own (no series) keeps its end page',await page.$eval('#pager',p=>!!p.querySelector('.endp')));
  ok('12 pages: marks at 1, 5, 10 and 12',JSON.stringify(await marks())==='["1","5","10","12"]');
  // each mark sits under the handle's centre at its page: the handle is 22 px wide, so its centre runs from 11 px in to 11 px from the end
  const markAt=v=>page.evaluate(v=>{const r=document.querySelector('#pmSlide input'),b=r.getBoundingClientRect(),k=(v-1)/(+r.max-1),rtl=getComputedStyle(r).direction==='rtl',
      x=b.x+11+(rtl?1-k:k)*(b.width-22),m=[...document.querySelectorAll('#pmSlide .pm-ticks span')].find(e=>e.textContent===String(v)).getBoundingClientRect();return Math.abs(m.x+m.width/2-x);},v);
  ok('each mark is under the handle at its page (within 1.5 px): 1, 5, 10, 12',(await Promise.all([1,5,10,12].map(markAt))).every(d=>d<=1.5));
  ok('manga order: 1 at the right end, 12 at the left',await page.evaluate(()=>{const a=[...document.querySelectorAll('#pmSlide .pm-ticks span')],x=t=>a.find(e=>e.textContent===t).getBoundingClientRect().x;return x('1')>x('5')&&x('5')>x('10')&&x('10')>x('12');}));
  ok('the marks sit on the slider\'s line, nothing underneath',await page.evaluate(()=>{const r=document.querySelector('#pmSlide input').getBoundingClientRect(),c=r.y+r.height/2;return [...document.querySelectorAll('#pmSlide .pm-ticks span')].every(e=>{const b=e.getBoundingClientRect();return Math.abs(b.y+b.height/2-c)<=2;})&&document.querySelector('#pmSlide').getBoundingClientRect().bottom<=r.bottom+8;}));
  ok('the handle passes over them: the slider is drawn above the marks',await page.evaluate(()=>+getComputedStyle(document.querySelector('#pmSlide input')).zIndex>0&&getComputedStyle(document.querySelector('#pmSlide .pm-ticks')).pointerEvents==='none'));
  ok('the marks are on one line and don\'t overlap',await page.evaluate(()=>{const a=[...document.querySelectorAll('#pmSlide .pm-ticks span')].map(e=>e.getBoundingClientRect()).sort((p,q)=>p.x-q.x);return a.every((r,i)=>!i||r.x>=a[i-1].right+4)&&new Set(a.map(r=>Math.round(r.y))).size===1;}));
  await drag(.5);
  {const w=await where(),n=+w.split(' ')[0];ok(`a drag to the middle lands mid-chapter (${w})`,n>=5&&n<=8&&(await sval())===n);}
  await shot('pageslider-414-light');
  await until(()=>document.querySelector('#pmSlide').hidden); // it hides itself after the drag

  // ---- the switch to Scroll, then straight out of the book: Scroll places the page once the pictures decode (up to 8 s
  // later), and by then the book is closed. That must do nothing; it used to read the closed book's place and throw
  {const errs=[],onErr=e=>errs.push(e.message);page.on('pageerror',onErr);
   await page.evaluate(()=>{document.querySelector('#pmMode').click();document.querySelector('#bHome').click();});
   await page.waitForSelector('#shelf:not(.hidden)');await sleep(600);page.off('pageerror',onErr);
   ok(`the switch to Scroll and straight back to the shelf: no error when the pictures finish decoding${errs.length?` (${errs[0]})`:''}`,!errs.length);
   await page.evaluate(()=>localStorage.setItem('upwind:pgmode',JSON.stringify('pages')));await openBook('Long Pages');}

  // ---- next, then back, with the finger slow (Nhat, 2026-12-08: "go to next then swipe back will jump out of order"). A
  // swipe that pauses with the finger still down opens the other chapter only once it lifts, and a strip carried onto an
  // outer slide just as a chapter opens (the swipe that opened it, still moving) goes back to its page
  {const title=()=>text('.hero h1'),slideOf=()=>page.evaluate(()=>{const p=document.querySelector('#pager'),s=p.children[Math.round(Math.abs(p.scrollLeft)/p.clientWidth)];return s.dataset.i??s.dataset.side??'end';});
   // a finger drag by dx in 10 steps, then held still for ms before it lifts (lift: false keeps it down)
   const hold=async(dx,ms,lift=true)=>{const y=400,x0=dx>0?80:340;await page.touchscreen.touchStart(x0,y);for(let i=1;i<=10;i++){await page.touchscreen.touchMove(x0+dx*i/10,y);await sleep(8);}await sleep(ms);if(lift) await page.touchscreen.touchEnd();};
   await home();await openBook('Test Manga · 2');if(await barsOn()) await tapAt(.5);
   for(let i=0;i<5&&(await where())!=='4 / 4';i++) await tapAt(.12);
   ok('chapter 2\'s last page',(await where())==='4 / 4');
   await hold(300,500,false);
   ok('a swipe from the last page onto the next chapter\'s slide, the finger held there: nothing opens yet',/Two/.test(await title())&&(await slideOf())==='next');
   await page.touchscreen.touchEnd();
   ok('…the finger lifts: chapter 3 opens at its first page',(await until(()=>/Three/.test(document.querySelector('.hero h1').textContent)))&&await at('1 / 2')&&(await slideOf())==='0');
   await hold(-300,500,false);
   ok('a swipe back onto the slide before page 1, held there: nothing opens yet',/Three/.test(await title())&&(await slideOf())==='prev');
   await page.touchscreen.touchEnd();
   ok('…the finger lifts: chapter 2 opens at its last page',(await until(()=>/Two/.test(document.querySelector('.hero h1').textContent)))&&await at('4 / 4')&&(await slideOf())==='3');
   // the strip carried onto a chapter's first slide the moment it opens, as the swipe that opened it might still move it
   const carry=()=>page.evaluate(()=>new Promise(r=>{const h=()=>document.querySelector('.hero h1').textContent,t0=h(),
     iv=setInterval(()=>{if(h()!==t0){clearInterval(iv);document.querySelector('#pager').scrollLeft=0;r();}},5);setTimeout(()=>{clearInterval(iv);r();},6000);}));
   await sleep(800);let c=carry();await swipe(250);await c; // 4 → chapter 3 (no end page between), carried back onto its slide for chapter 2
   ok('chapter 3 opens and the strip is carried onto its slide for chapter 2 at once: it stays in chapter 3, on page 1',(await until(()=>/Three/.test(document.querySelector('.hero h1').textContent)))&&(await sleep(800),/Three/.test(await title()))&&(await where())==='1 / 2'&&(await slideOf())==='0');
   await sleep(800);c=carry();await swipe(-250);await c; // chapter 2 opens at its last page, carried onto its slide for chapter 1
   ok('chapter 2 opens at its last page and is carried onto its slide for chapter 1 at once: it stays in chapter 2, on its last page',(await until(()=>/Two/.test(document.querySelector('.hero h1').textContent)))&&(await sleep(800),/Two/.test(await title()))&&(await where())==='4 / 4'&&(await slideOf())==='3');
   await tapAt(.12);await at('1 / 2');await sleep(800);await swipe(-250); // 4 → chapter 3, page 1
   ok('a moment later, a swipe back from page 1 opens the chapter before as usual',(await until(()=>/Two/.test(document.querySelector('.hero h1').textContent)))&&await at('4 / 4'));
  }

  // ---- the bar's bookmark button in Page view: hidden in Scroll, a ribbon that follows the page on screen, at 390 and 320 px
  const trashBm=()=>page.evaluate(()=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
    r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').getAll();q.onsuccess=()=>{r.result.close();res(q.result.filter(x=>x&&x.kind==='bookmark'&&x.bookId==='c3').length);};};}));
  const bmBtn=()=>page.$eval('#bPgBm',b=>({hidden:getComputedStyle(b).display==='none',on:b.dataset.bm==='true',fill:b.querySelector('path').getAttribute('fill'),label:b.getAttribute('aria-label'),title:b.title,dis:b.disabled}));
  const boxBm=async()=>{await bars();await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));await page.click('#tool [data-a="bm"]');await sleep(150);}; // the one bar button opens the box; its Bookmark toggle does the rest
  const mid=async()=>{await page.touchscreen.tap(Math.round(page.viewport().width/2),420);await sleep(350);};
  const bars=async()=>{if(!(await barsOn())) await mid();};
  const bmCount=async()=>((await stateOf(page,'c3'))||{}).bm?.length||0;
  const toastBtn=()=>page.click('#toast button');
  for(const w of [390,320]){
    await page.setViewport({width:w,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(900);
    if(!(await vis('#shelf'))){await bars();await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}
    await openBook('Test Manga · 3');
    // from a clean slate
    for(let i=0;i<4&&(await where())!=='1 / 2';i++){await page.keyboard.press('ArrowRight');await sleep(250);}
    await bars();
    const pg=`${w}px`;
    let b=await bmBtn();
    ok(`${pg}: page view shows the bar's one page button (a ribbon, outline), "Highlight, note or bookmark this page"; the highlighter button is gone`,!b.hidden&&!b.on&&b.fill==='none'&&b.label==='Highlight, note or bookmark this page'&&b.title===b.label&&!(await page.$('#bPgHl')));
    ok(`${pg}: the bar fits on one row (nothing wider than the screen) and the new button is as big as its neighbour, Reading order`,await page.evaluate(()=>{
      const bs=[...document.querySelectorAll('#bar .bar-in > button')].filter(e=>getComputedStyle(e).display!=='none'),W=innerWidth,
        r=id=>document.getElementById(id).getBoundingClientRect(),n=r('bPgBm'),d=r('bPgDir');
      return document.documentElement.scrollWidth<=W&&bs.every(e=>{const q=e.getBoundingClientRect();return q.left>=-.5&&q.right<=W+.5;})
        &&new Set(bs.map(e=>Math.round(e.getBoundingClientRect().top))).size===1&&Math.abs(n.width-d.width)<1&&Math.abs(n.height-d.height)<1&&n.height>=33;}));
    const tr0=await trashBm();
    if(w===390) await shot('pgbm-off-390-light');
    await boxBm();
    await until(()=>document.querySelector('#bPgBm').dataset.bm==='true');
    b=await bmBtn();
    const bm=await stateOf(page,'c3');
    ok(`${pg}: the box's Bookmark toggle bookmarks the page on screen; the bar's ribbon is filled, "(bookmarked)"`,b.on&&b.fill==='currentColor'&&/bookmarked\)$/.test(b.label)&&b.title===b.label&&bm.bm&&bm.bm.length===1&&bm.bm[0].pid==='b0');
    ok(`${pg}: the toast says Bookmarked with Undo and the page shows its ribbon`,/^Bookmarked/.test(await text('#toast'))&&await page.$eval('#pager .pgs[data-i="0"]',e=>e.classList.contains('bmk')));
    if(w===390){await sleep(300);await shot('pgbm-on-390-light');}
    await mid();await bars(); // the toast stays; make sure the bar is up for the next tap
    await boxBm(); // …and now removes it
    await until(()=>document.querySelector('#bPgBm').dataset.bm==='false');
    ok(`${pg}: a second toggle removes it: unpressed, outline, one Trash entry, none in the state`,(await bmBtn()).fill==='none'&&(await bmCount())===0&&(await trashBm())===tr0+1);
    await toastBtn(); // the toast is "Moved to Trash · Undo"
    await until(()=>document.querySelector('#bPgBm').dataset.bm==='true');
    ok(`${pg}: Undo on the removal brings the bookmark and the pressed button back`,(await bmCount())===1&&(await bmBtn()).on);
    // another page: unpressed; back: pressed
    await page.keyboard.press('ArrowLeft');await at('2 / 2');await sleep(200);
    b=await bmBtn();
    ok(`${pg}: on page 2 the button is outline, "Highlight, note or bookmark this page", and the ribbon is not on page 2`,!b.on&&b.fill==='none'&&b.label==='Highlight, note or bookmark this page'&&await page.$eval('#pager .pgs[data-i="1"]',e=>!e.classList.contains('bmk')));
    await page.keyboard.press('ArrowRight');await at('1 / 2');await sleep(200);
    ok(`${pg}: back on page 1 it is pressed again`,(await bmBtn()).on);
    // the end page has no page to mark: disabled
    await page.keyboard.press('ArrowLeft');await at('2 / 2');await page.keyboard.press('ArrowLeft');await until(()=>document.querySelector('#barTitle small').textContent==='2 pages');
    b=await bmBtn();
    ok(`${pg}: on the end page the button is disabled and unpressed`,b.dis&&!b.on);
    await page.keyboard.press('ArrowRight');await at('2 / 2');
    ok(`${pg}: back on a page it works again`,!(await bmBtn()).dis);
    // Contents lists it as a page; the Trash restore of a removed one brings the button back too
    await bars();await t.openDrawer('#bToc','#toc');
    ok(`${pg}: Contents lists "Page 1"`,(await text('#tocList .bmg')).includes('Page 1'));
    await t.closeDrawer();
    // Scroll view: the button is hidden
    await bars();await page.click('#bPgMode');await t.reader();
    ok(`${pg}: in Scroll view the button is hidden`,(await bmBtn()).hidden);
    await page.click('#bPgMode');await until(()=>!!document.querySelector('#pager .pgs'));
    ok(`${pg}: back in page view it shows again`,!(await bmBtn()).hidden);
    // leave chapter 3 clean for the next width: remove the bookmark on page 1
    await page.keyboard.press('ArrowRight');await at('1 / 2');await boxBm();
    await until(()=>document.querySelector('#bPgBm').dataset.bm==='false');
    ok(`${pg}: removed again, none left in the state`,(await bmCount())===0);
    // ---- the bar's highlighter button in Page view: the picture toolbar for the page on screen (colours, Note, Remove)
    {
      const hlBtn=()=>page.$eval('#bPgBm',b=>({hidden:getComputedStyle(b).display==='none',on:b.dataset.hl!=='',label:b.getAttribute('aria-label'),dis:b.disabled,h:b.getBoundingClientRect().height,w:b.getBoundingClientRect().width,bg:b.style.background}));
      const toolOpen=()=>page.$eval('#tool',e=>!e.classList.contains('hidden'));
      const hls=async()=>((await stateOf(page,'c3'))||{}).hl||[];
      const markOf=()=>page.$eval('#pager .pgs[data-i="0"] .pghl',e=>e.className).catch(()=>null);
      let hb=await hlBtn();
      ok(`${pg}: the page button shows in page view, no highlight tint, as big as the bar's other buttons`,!hb.hidden&&!hb.on&&hb.label==='Highlight, note or bookmark this page'&&hb.h>=33&&hb.w>=28&&!hb.dis&&await page.evaluate(()=>{const a=document.getElementById('bPgBm').getBoundingClientRect(),b=document.getElementById('bPgDir').getBoundingClientRect();return Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1;}));
      await bars();await tapEl('#bPgBm');
      await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      ok(`${pg}: a tap opens the picture toolbar: colours, Note, the ribbon; no Remove, no Word`,await page.$eval('#tool',e=>e.querySelectorAll('.sw').length>=4&&!!e.querySelector('[data-a="note"]')&&!!e.querySelector('[data-a="bm"]')&&!e.querySelector('[data-a="del"]')&&!e.querySelector('[data-a="word"]')));
      ok(`${pg}: the toolbar sits inside the screen`,await page.$eval('#tool',e=>{const r=e.getBoundingClientRect();return r.left>=-.5&&r.right<=innerWidth+.5&&r.top>=0&&r.bottom<=innerHeight+.5;}));
      if(w===390) await shot('pghl-tool-390-light');
      await tapEl('#bPgBm');
      await until(()=>document.querySelector('#tool').classList.contains('hidden'));
      ok(`${pg}: a second tap on the button closes it`,!(await toolOpen())&&(await hls()).length===0);
      await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      await page.click('#tool .sw[data-c="sky"]');
      await until(()=>document.querySelector('#bPgBm').dataset.hl!==''&&!!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      let hl=await hls();
      ok(`${pg}: a colour makes a picture highlight on page 1 (img, one seg, no note), the toolbar closes, the mark and the button show it at once`,hl.length===1&&hl[0].img===true&&hl[0].color==='sky'&&hl[0].segs.length===1&&hl[0].segs[0].pid==='b0'&&!hl[0].note&&!(await toolOpen())&&(await markOf()).includes('c-sky')&&(await hlBtn()).bg!==''&&/highlighted/.test((await hlBtn()).label));
      if(w===390){await sleep(300);await shot('pghl-bar-on-390-light');}
      await bars();await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      ok(`${pg}: on a highlighted page the toolbar marks its colour and offers Remove`,await page.$eval('#tool',e=>!!e.querySelector('.sw.on[data-c="sky"]')&&!!e.querySelector('[data-a="del"]')));
      await page.click('#tool .sw[data-c="coral"]');
      await until(()=>document.querySelector('#pager .pgs[data-i="0"] .pghl.c-coral'));
      hl=await hls();
      ok(`${pg}: another colour recolours it (still one highlight) and the mark follows`,hl.length===1&&hl[0].color==='coral');
      await bars();await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      await page.click('#tool [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');
      await page.type('#noteTa','Seen from the bar.');await page.click('#noteSave');
      await until(()=>document.querySelector('#pager .pgs[data-i="0"] .pghl.noted'));
      hl=await hls();
      ok(`${pg}: Note writes the page highlight's note, and the mark shows the note badge`,hl.length===1&&hl[0].note==='Seen from the bar.'&&/highlighted, with a note/.test((await hlBtn()).label));
      await sleep(450);await bars();await t.openDrawer('#bHl','#drawer');
      ok(`${pg}: the Highlights drawer lists it with its note`,await page.$$eval('#drList .hcard',c=>c.some(x=>x.textContent.includes('Seen from the bar.'))));
      await t.closeDrawer();
      // a turn of the page closes an open toolbar, and a side tap still turns pages
      await bars();await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      await page.keyboard.press('ArrowLeft');await at('2 / 2');
      await until(()=>document.querySelector('#tool').classList.contains('hidden'));
      ok(`${pg}: turning the page closes the toolbar; page 2 has no highlight, its button is unpressed`,!(await hlBtn()).on&&(await hls()).length===1);
      await page.keyboard.press('ArrowRight');await at('1 / 2');
      await tapAt(.1);await until(()=>document.querySelector('#barTitle small').textContent==='2 / 2');
      ok(`${pg}: a tap on the page's side still turns it`,true);
      await page.keyboard.press('ArrowRight');await at('1 / 2');
      // the end page has no page to mark
      await page.keyboard.press('ArrowLeft');await at('2 / 2');await page.keyboard.press('ArrowLeft');await until(()=>document.querySelector('#barTitle small').textContent==='2 pages');
      ok(`${pg}: on the end page the page button is disabled`,(await hlBtn()).dis);
      await page.keyboard.press('ArrowRight');await at('2 / 2');await page.keyboard.press('ArrowRight');await at('1 / 2');
      // Remove from the toolbar takes the mark off at once
      await bars();await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      await page.click('#tool [data-a="del"]');
      await until(()=>!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      ok(`${pg}: Remove deletes the highlight, the mark goes at once and the button is unpressed`,(await hls()).length===0&&!(await hlBtn()).on);
      await toastBtn();await until(()=>!!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      await bars();await tapEl('#bPgBm');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      await page.click('#tool [data-a="del"]');await until(()=>!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      ok(`${pg}: Undo brings it back, and it can be removed again (left clean for the next width)`,(await hls()).length===0);
    }
    // ---- a double tap in the middle of the page opens the same box; edge taps stay instant
    {
      const toolOpen=()=>page.$eval('#tool',e=>!e.classList.contains('hidden'));
      const hlTint=()=>page.$eval('#bPgBm',b=>b.style.background);
      const hls=async()=>((await stateOf(page,'c3'))||{}).hl||[];
      const tapX=async fx=>page.touchscreen.tap(Math.round(fx*w),420);
      const dbl=async fx=>{await tapX(fx);await tapX(fx);}; // two taps back to back, well inside 300 ms
      const calm=async()=>{if(await toolOpen()) await page.keyboard.press('Escape');await sleep(450);}; // let the double-tap window pass
      const boxUp=()=>until(()=>!document.querySelector('#tool').classList.contains('hidden'));
      const boxOk=()=>page.$eval('#tool',e=>{const r=e.getBoundingClientRect();return r.left>=-.5&&r.right<=innerWidth+.5&&r.top>=0&&r.bottom<=innerHeight+.5&&[...e.querySelectorAll('button')].every(b=>{const q=b.getBoundingClientRect();return q.width>=43.5&&q.height>=43.5;});});
      await calm();await until(()=>!document.querySelector('#toast').classList.contains('on')); // the earlier removal's toast would sit in the screenshots
      if(await barsOn()){await mid();}
      const barsBefore=await barsOn();
      await dbl(.5);await boxUp();
      ok(`${pg}: a double tap in the middle opens the box (colours, Note, Bookmark; no Remove, no Word), stays on page 1 and leaves the bars as they were`,await page.$eval('#tool',e=>e.querySelectorAll('.sw').length>=4&&!!e.querySelector('[data-a="note"]')&&!!e.querySelector('[data-a="bm"]')&&!e.querySelector('[data-a="del"]')&&!e.querySelector('[data-a="word"]'))&&(await where())==='1 / 2'&&(await barsOn())===barsBefore);
      ok(`${pg}: every button in the box is a 44 px target and the box fits the screen`,await boxOk());
      if(w===390) await shot('dbltap-box-390-light');
      if(w===320) await shot('dbltap-box-320-light');
      await page.click('#tool .sw[data-c="sun"]');
      await until(()=>!!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      let hl=await hls();
      ok(`${pg}: a colour in the box highlights the page; the box closes; the bar's button takes the tint`,hl.length===1&&hl[0].img===true&&hl[0].segs[0].pid==='b0'&&!(await toolOpen())&&(await hlTint())!=='');
      await sleep(450);await bars();await t.openDrawer('#bHl','#drawer');
      ok(`${pg}: the Highlights drawer lists it`,await page.$$eval('#drList .hcard',c=>c.length>=1));
      await t.closeDrawer();await calm();
      await dbl(.5);await boxUp();
      ok(`${pg}: on a highlighted page the box marks its colour and offers Remove and Edit note`,await page.$eval('#tool',e=>!!e.querySelector('.sw.on')&&!!e.querySelector('[data-a="del"]')&&/Note/.test(e.querySelector('[data-a="note"]').textContent)));
      ok(`${pg}: the box with Remove still fits, every button 44 px`,await boxOk());
      await page.click('#tool [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');
      await page.type('#noteTa','Double tap note.');await page.click('#noteSave');
      await until(()=>document.querySelector('#pager .pgs[data-i="0"] .pghl.noted'));
      hl=await hls();
      ok(`${pg}: Note from the box writes the page's note`,hl.length===1&&hl[0].note==='Double tap note.');
      await calm();
      await dbl(.5);await boxUp();
      await page.click('#tool [data-a="bm"]');
      await until(()=>document.querySelector('#bPgBm').dataset.bm==='true');
      ok(`${pg}: the box's Bookmark toggle bookmarks the page (state, ribbon, bar button), keeping the highlight`,(await bmCount())===1&&await page.$eval('#pager .pgs[data-i="0"]',e=>e.classList.contains('bmk'))&&(await hls()).length===1);
      await sleep(450);await bars();await t.openDrawer('#bToc','#toc');
      ok(`${pg}: Contents lists "Page 1"`,(await text('#tocList .bmg')).includes('Page 1'));
      await t.closeDrawer();await calm();
      await dbl(.5);await boxUp();
      ok(`${pg}: the Bookmark toggle in the box is on for a bookmarked page`,await page.$eval('#tool [data-a="bm"]',b=>b.getAttribute('aria-pressed')==='true'));
      await page.click('#tool [data-a="bm"]');
      await until(()=>document.querySelector('#bPgBm').dataset.bm==='false');
      ok(`${pg}: toggling it again removes the bookmark`,(await bmCount())===0);
      await calm();
      await dbl(.5);await boxUp();
      await page.click('#tool [data-a="del"]');await until(()=>!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      ok(`${pg}: Remove in the box deletes the highlight (left clean for the next width)`,(await hls()).length===0&&!(await toolOpen()));
      await calm();
      // edge taps: a single tap turns at once (no wait for a second tap); a double tap there turns once and opens nothing
      await tapX(.1);
      ok(`${pg}: a tap on the left third turns the page at once`,await until(()=>document.querySelector('#barTitle small').textContent==='2 / 2'));
      await calm();await page.keyboard.press('ArrowRight');await at('1 / 2');await sleep(450);
      await dbl(.1);await sleep(600);
      ok(`${pg}: a double tap on the left edge turns one page, not two, and opens no box`,(await where())==='2 / 2'&&!(await toolOpen()));
      await page.keyboard.press('ArrowRight');await at('1 / 2');await page.keyboard.press('ArrowLeft');await at('2 / 2');await sleep(450);
      await dbl(.9);await sleep(600);
      ok(`${pg}: a double tap on the right edge turns back one page, not into the chapter before, and opens no box`,(await where())==='1 / 2'&&!(await toolOpen()));
      ok(`${pg}: the pager lets the browser pan and pinch but not double-tap zoom (touch-action manipulation)`,await page.$eval('#pager',e=>getComputedStyle(e).touchAction==='manipulation'));
      if(w===390){ // the top bar with the one button, on a highlighted page, for the screenshot
        await sleep(450);await dbl(.5);await boxUp();await page.click('#tool .sw[data-c="sky"]');
        await sleep(450);await until(()=>!document.querySelector('#toast').classList.contains('on'));await bars();await sleep(300);await shot('dbltap-bar-390-light');
        await calm();await dbl(.5);await boxUp();await page.click('#tool [data-a="del"]');await until(()=>!document.querySelector('#pager .pgs[data-i="0"] .pghl'));
      }
    }
  }
  ok('a text book never shows it',await (async()=>{await bars();await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');await openBook('Pictures at Sea');return (await page.$eval('#bPgBm',b=>getComputedStyle(b).display))==='none';})());

  // ---- a page bookmark shows its page's picture, small, in Contents, the Highlights drawer and the Notebook; a text bookmark shows none
  {
    const srcs=sel=>page.$$eval(sel,els=>els.map(e=>e.getAttribute('src')));
    const up=async()=>{if(!(await barsOn())){if(page.viewport().isMobile) await mid(); else{await page.mouse.click(640,400);await sleep(350);}}};
    const toShelf=async()=>{if(!(await vis('#shelf'))){if(await vis('#pager')) await up();await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}};
    await toShelf();
    await openBook('Pictures at Sea');
    await page.evaluate(()=>scrollTo(0,0));await page.keyboard.press('b');await until(()=>/Bookmarked/.test(document.querySelector('#toast').textContent));
    await sleep(300);
    for(const w of [390,1280]){
      await page.setViewport(w===390?{width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true}:{width:1280,height:800,deviceScaleFactor:1});await sleep(900);
      await toShelf();
      await openBook('Pictures at Sea');
      await sleep(450);await bars();await t.openDrawer('#bToc','#toc');
      ok(`${w}px: a text bookmark in Contents has no picture`,(await page.$$('#tocList .bmgo')).length===1&&(await page.$$('#tocList .bmgo img')).length===0);
      await t.closeDrawer();await t.openDrawer('#bHl','#drawer');
      ok(`${w}px: nor in the Highlights drawer`,(await page.$$('#drList .bmcard')).length===1&&(await page.$$('#drList .bmcard img')).length===0);
      await t.closeDrawer();
      await toShelf();await openBook('Test Manga · 2');
      const bmI=(await stateOf(page,'c2')).bm||[];
      ok(`${w}px: chapter 2 holds its page bookmark (page 2)`,bmI.length===1&&bmI[0].pid==='b1');
      await up();await t.openDrawer('#bToc','#toc');
      const tc=await srcs('#tocList .bmgo img');
      ok(`${w}px: Contents shows the page's picture beside "Page 2", small, lazy`,tc.length===1&&tc[0]===ch2[1]&&(await text('#tocList .bmgo')).includes('Page 2')&&await page.$eval('#tocList .bmgo .hpic img',i=>i.loading==='lazy'&&i.getBoundingClientRect().width===64));
      if(w===390) await shot('bmpic-contents-390-light');
      await t.closeDrawer();await t.openDrawer('#bHl','#drawer');
      const dr=await srcs('#drList .bmcard img');
      ok(`${w}px: the Highlights drawer's bookmark card shows it, with "Page 2" and the Bookmark tag`,dr.length===1&&dr[0]===ch2[1]&&(await text('#drList .bmcard')).includes('Page 2')&&(await text('#drList .bmcard .sec')).includes('Bookmark'));
      await t.closeDrawer();
      await toShelf();
      await page.evaluate(()=>document.querySelector('#nbBtn').click());
      await page.waitForSelector('#nbList .bmcard');await sleep(400);
      const nb=await page.$$eval('#nbList .bmcard',cs=>cs.map(c=>{const i=c.querySelector('img');return {book:c.dataset.book,src:i&&i.getAttribute('src'),txt:c.textContent,w:i?i.getBoundingClientRect().width:0};}));
      const pic=nb.find(x=>x.book==='c2'),txt=nb.find(x=>x.book==='mix1');
      ok(`${w}px: the Notebook shows the page bookmark's picture (88 px) with "Page 2", and none for the text bookmark`,!!pic&&pic.src===ch2[1]&&pic.txt.includes('Page 2')&&pic.w===88&&!!txt&&!txt.src);
      if(w===390){await page.evaluate(()=>scrollTo(0,0));await shot('bmpic-notebook-390-light');}
      await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
    }
  }


  // ---- the corner: a swipe down from the page's top right bookmarks it; a mark in that corner shows a picture highlight
  const cshot=async n=>{await t.shot('corner-'+n+'-390-light');if(shots) await page.screenshot({path:join(shots,`page-corner-${n}.png`)});}; // out/pager-corner-*.png, and $SHOTS_DIR when set
  // to page n one key at a time, waiting for each turn (ArrowLeft goes forward in this right-to-left book); a slow run can be on any page
  const goPage=async n=>{for(let i=0;i<10;i++){const c=await where(),k=/pages$/.test(c)?99:+c.split(' ')[0];if(k===n) return;await page.keyboard.press(k<n?'ArrowLeft':'ArrowRight');await sleep(600);}};
  const bmsOf=id=>stateOf(page,id).then(s=>(s&&s.bm)||[]);
  const trashN=()=>page.evaluate(()=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
    r.onsuccess=()=>{const q=r.result.transaction('kv').objectStore('kv').getAll();q.onsuccess=()=>{r.result.close();res(q.result.filter(x=>x&&x.kind==='bookmark'&&x.bookId==='hl1').length);};};}));
  const cur=()=>page.evaluate(()=>{const i=document.querySelector('#barTitle small').textContent;return {i,bmk:document.querySelectorAll('#pager .pgs.bmk').length,
    pressed:document.querySelector('#bPgBm').dataset.bm==='true',toast:document.querySelector('#toast').textContent};});
  for(const [w,h,mode] of [[390,844,'touch'],[320,844,'touch'],[1280,800,'mouse']]){
    const tag=`${w}px ${mode}`,touch=mode==='touch';
    // Each width starts with the browser's touch input switched off and on again. CI (run 48109024176) showed a touch left down by one pass's sideways swipe
    // (ending at 93,56) arriving as touches[0] of the next pass's first touchstart (a touchstart with 34 touches in the 320 px pass; CDP touchCancel did not clear it),
    // so every drag there began as a second finger and the page turned. Dropping touch emulation (a reload) forgets it; a mouse pass already goes through that.
    if(touch){await page.setViewport({width:w,height:h,deviceScaleFactor:2,isMobile:false,hasTouch:false});await sleep(900);}
    await page.setViewport({width:w,height:h,deviceScaleFactor:2,isMobile:touch,hasTouch:touch});await sleep(900);
    if(!(await vis('#shelf'))){if(!(await barsOn())) await page.touchscreen.tap(Math.round(w/2),420).catch(()=>page.mouse.click(w/2,420));await sleep(350);await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}
    await openBook('Marked Pages');
    await sleep(1200);await goPage(1); // the book may still be moving to its saved page
    const zone=await page.$eval('#pgCorner',z=>{const r=z.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,iw:innerWidth,pe:getComputedStyle(z).touchAction};});
    ok(`${tag}: the corner zone is the top right 30% of the screen, 110 px tall, vertical drags reach the page's handlers (touch-action pan-x pinch-zoom)`,Math.abs(zone.w-zone.iw*.3)<1.5&&zone.h===110&&zone.x+zone.w===zone.iw&&zone.pe==='pan-x pinch-zoom');
    const X=Math.round(zone.x+zone.w*.6),Y=Math.round(zone.y+30+20);
    // a drag from (x,y) by (dx,dy) in steps; touch or mouse
    const drag=async(x,y,dx,dy,{lift=true,steps=10}={})=>{
      if(touch){await page.touchscreen.touchStart(x,y);for(let i=1;i<=steps;i++){await page.touchscreen.touchMove(x+dx*i/steps,y+dy*i/steps);await sleep(10);}if(lift) await page.touchscreen.touchEnd();}
      else{await page.mouse.move(x,y);await page.mouse.down();for(let i=1;i<=steps;i++){await page.mouse.move(x+dx*i/steps,y+dy*i/steps);await sleep(10);}if(lift) await page.mouse.up();}
      await sleep(300);};
    const none=async()=>{const c=await cur(),n=(await bmsOf('hl1')).length;return {c,n};};
    for(let k=0;k<4;k++){const l=await bmsOf('hl1');if(!l.length) break;await goPage(+l[0].pid.slice(1)+1);await sleep(300);await page.evaluate(()=>document.querySelector('#bPgBm').click());await sleep(300);await page.evaluate(()=>document.querySelector('#tool [data-a="bm"]').click());await sleep(400);await until(()=>!document.querySelector('#toast').classList.contains('on')).catch(()=>{});} // bookmarks left by an earlier size: off, each on its own page
    await goPage(1);
    let before=await none();
    ok(`${tag}: page 1 starts unbookmarked [${before.c.i}, bookmarks ${JSON.stringify((await bmsOf('hl1')).map(b=>b.pid))}, ${before.c.bmk} ribbons]`,before.n===0&&before.c.bmk===0&&!before.c.pressed&&before.c.i==='1 / 4');
    // short drag, mostly sideways drag, outside the zone, up: nothing
    await drag(X,Y,0,30);
    let a=await none();ok(`${tag}: a drag down of 30 px (under 48) does nothing and does not turn the page`,a.n===0&&a.c.i==='1 / 4'&&a.c.bmk===0);
    await drag(X,Y,60,70);
    a=await none();ok(`${tag}: a mostly sideways diagonal (dy under twice dx) does nothing`,a.n===0&&a.c.bmk===0);
    await drag(Math.round(w*.5),Y,0,120);
    a=await none();ok(`${tag}: a drag down from the middle of the page does nothing`,a.n===0&&a.c.i==='1 / 4');
    if(await barsOn()){await page.mouse.click(w/2,400);await sleep(350);} // a mouse drag ends in the click that shows the bars; put them away
    await drag(X,Math.round(zone.y+zone.h+25),0,120);
    a=await none();ok(`${tag}: a drag down from just below the zone does nothing`,a.n===0&&a.c.i==='1 / 4');
    await drag(X,Y+60,0,-80);
    a=await none();ok(`${tag}: a drag up in the zone does nothing`,a.n===0);
    ok(`${tag}: a short drag springs the ribbon back (no ribbon left showing)`,await page.$eval('#pgCorner .pgrib',r=>+getComputedStyle(r).opacity===0));
    // mid-drag: the ribbon follows the finger
    await drag(X,Y,0,40,{lift:false});
    {const f=await page.$eval('#pgCorner',z=>{const r=z.querySelector('.pgrib').getBoundingClientRect(),zr=z.getBoundingClientRect();return {on:z.classList.contains('drag'),op:+getComputedStyle(z.querySelector('.pgrib')).opacity,top:r.top-zr.top};});
     ok(`${tag}: mid-drag the ribbon shows and has come part way down`,f.on&&f.op>.4&&f.top<46&&f.top>-30);}
    if(w===390&&touch){await cshot(1);}
    if(touch) await page.touchscreen.touchEnd();else await page.mouse.up();
    await sleep(350);
    a=await none();ok(`${tag}: let go short of the threshold, nothing is bookmarked and the page did not turn`,a.n===0&&a.c.i==='1 / 4'&&a.c.bmk===0);
    // the real thing
    await drag(X,Y,4,70);
    a=await none();
    ok(`${tag}: a drag down of 70 px from the corner bookmarks the page: ST.bm, the ribbon on the slide, the bar's button pressed, the toast`,a.n===1&&a.c.bmk===1&&a.c.pressed&&/Bookmarked/.test(a.c.toast)&&a.c.i==='1 / 4');
    ok(`${tag}: it did not turn the page or show the bars`,a.c.i==='1 / 4'&&!(await barsOn()));
    // Undo from the toast
    await page.click('#toast button');await sleep(250);
    a=await none();ok(`${tag}: Undo in the toast takes the bookmark off`,a.n===0&&a.c.bmk===0&&!a.c.pressed);
    await drag(X,Y,0,60);
    a=await none();ok(`${tag}: and a drag adds it again`,a.n===1&&a.c.bmk===1);
    // on a bookmarked page the same drag removes it, to the Trash
    const t0=await trashN();
    await until(()=>!document.querySelector('#toast').classList.contains('on'));
    await drag(X,Y,0,60);
    a=await none();
    ok(`${tag}: on a bookmarked page the drag removes it: nothing in ST.bm, no ribbon, button off, a Trash entry of kind 'bookmark', the toast`,a.n===0&&a.c.bmk===0&&!a.c.pressed&&(await trashN())===t0+1&&/Trash|Moved|removed/i.test(a.c.toast));
    // a horizontal swipe from the corner still turns the page (back from page 2: a swipe left in a right-to-left book)
    await page.keyboard.press('ArrowLeft');await sleep(350);
    {const was=await where();
     await drag(X,Y,-250,6);await at('1 / 4');
     ok(`${tag}: a horizontal swipe that starts in the corner still turns the page, with no bookmark`,was==='2 / 4'&&(await where())==='1 / 4'&&(await bmsOf('hl1')).length===0);
     await page.keyboard.press('ArrowLeft');await sleep(350);}
    // a tap in the zone is a tap: the right third goes back a page
    {const was=await where();
     if(touch) await page.touchscreen.tap(X,Y); else await page.mouse.click(X,Y);
     await at('1 / 4');
     ok(`${tag}: a tap in the corner zone still turns the page (right third), and bookmarks nothing`,was==='2 / 4'&&(await where())==='1 / 4'&&(await bmsOf('hl1')).length===0);}
    // a mouse drag must not also click through
    if(!touch){const was=await where();await drag(X,Y,0,80);ok('1280px mouse: the click that follows a mouse drag turns nothing and toggles no bars',(await where())===was&&!(await barsOn()));
      await drag(X,Y,0,80);}
    else {await drag(X,Y,0,80);}
    // zoomed: nothing
    await page.evaluate(()=>document.querySelector('#pager').classList.add('zoomed'));
    {const n0=(await bmsOf('hl1')).length;await drag(X,Y,0,80);
     ok(`${tag}: while zoomed the corner does nothing`,(await bmsOf('hl1')).length===n0);
     await page.evaluate(()=>document.querySelector('#pager').classList.remove('zoomed'));}
    // the bar's button stays in step
    {const n=(await bmsOf('hl1')).length;await page.keyboard.press('ArrowLeft');await sleep(350);
     ok(`${tag}: the next page is not bookmarked and the bar's button follows (${n} bookmark kept on the first)`,(await cur()).pressed===false);
     await page.keyboard.press('ArrowRight');await sleep(350);
     ok(`${tag}: back on the first page the button is pressed`,(await cur()).pressed===(n>0));}
    // clean up: remove any bookmark left
    if((await bmsOf('hl1')).length){await until(()=>!document.querySelector('#toast').classList.contains('on'));await drag(X,Y,0,80);}
    // the end page ignores it
    for(let i=0;i<6&&!/pages$/.test(await where());i++){
      if(/^4 \/ 4/.test(await where())&&touch) await page.evaluate(()=>document.querySelector('#pager .endp').scrollIntoView({inline:'start'})); // the key stops on the last page; scroll the strip on to the end page
      else await page.keyboard.press('ArrowLeft');
      await sleep(700);}
    ok(`${tag}: on the end page the corner is off`,/pages$/.test(await where())&&await page.$eval('#pgCorner',z=>getComputedStyle(z).display==='none'));
    {const n0=(await bmsOf('hl1')).length;await drag(X,Y,0,80);ok(`${tag}: a drag down in its corner bookmarks nothing`,(await bmsOf('hl1')).length===n0);}

    // ---- the highlight mark
    for(let i=0;i<5&&(await where())!=='1 / 4';i++){await page.keyboard.press('ArrowRight');await sleep(300);}
    const mark=async i=>page.evaluate(i=>{const s=document.querySelector(`#pager .pgs[data-i="${i}"]`),m=s&&s.querySelector('.pghl');if(!m) return null;
      const cs=getComputedStyle(m),mr=m.getBoundingClientRect(),sr=s.getBoundingClientRect(),pe=cs.pointerEvents,bg=cs.backgroundColor,col=cs.color,af=getComputedStyle(m,'::after'),noted=af.content!=='none'&&af.content!=='normal';
      const sw=name=>{const d=document.createElement('i');d.style.color=`var(--${name}S)`;document.body.append(d);const c=getComputedStyle(d).color;d.remove();return c;};
      const lum=c=>{const [r,g,b]=c.match(/[\d.]+/g).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
      const L1=lum(bg),L2=lum(col),cr=(Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
      return {pe,bg,sw:{sun:sw('sun'),sky:sw('sky'),coral:sw('coral')},cr,noted,right:sr.right-mr.right,top:mr.top-sr.top,w:mr.width,svg:!!m.querySelector('svg'),cls:m.className};},i);
    const rib=()=>page.$eval('#pager .pgs[data-i="0"]',s=>{const a=getComputedStyle(s,'::after'),sr=s.getBoundingClientRect();return {right:parseFloat(a.right),w:parseFloat(a.width),top:parseFloat(a.top)};});
    let m0=await mark(0),m1=await mark(1),m3=await mark(3);
    ok(`${tag}: the highlight mark does not keep a page from showing its picture`,await page.$eval('#pager .pgs[data-i="0"]',s=>!!s.querySelector(':scope > .pghl')&&!!s.querySelector(':scope > img')&&s.querySelector('img').naturalWidth>0));
    ok(`${tag}: page 1 (Sunny, no note) shows the mark in Sunny's colour with the highlighter icon, no note badge`,!!m0&&m0.bg===m0.sw.sun&&m0.svg&&!m0.noted&&m0.w===26);
    ok(`${tag}: page 2 (Sky, with a note) shows the mark in Sky's colour with the note badge`,!!m1&&m1.bg===m1.sw.sky&&m1.noted);
    ok(`${tag}: a page with no highlight shows no mark`,m3===null);
    ok(`${tag}: the icon on its disc has at least 3:1 contrast (${m0&&m0.cr.toFixed(1)}:1)`,!!m0&&m0.cr>=3&&m1.cr>=3);
    ok(`${tag}: the mark is only a sign (pointer-events none), at the top right and left of the ribbon's place`,!!m0&&m0.pe==='none'&&m0.right>=30&&m0.right<=40);
    // beside the ribbon: bookmark page 1 and look
    await drag(X,Y,0,70);await until(()=>!document.querySelector('#toast').classList.contains('on'),undefined).catch(()=>{});
    {const g=await page.evaluate(()=>{const s=document.querySelector('#pager .pgs[data-i="0"]'),m=s.querySelector('.pghl').getBoundingClientRect(),sr=s.getBoundingClientRect(),a=getComputedStyle(s,'::after');
       const rl=sr.right-parseFloat(a.right)-parseFloat(a.width);return {bm:s.classList.contains('bmk'),gap:rl-m.right,rt:parseFloat(a.top)+sr.top,mb:m.bottom};});
     ok(`${tag}: with the bookmark ribbon on the same page the mark sits clear of it (gap ${g.gap}px)`,g.bm&&g.gap>=4);}
    if(w===390&&touch){await page.waitForFunction(()=>!document.querySelector('#toast').classList.contains('on'),{timeout:8000}).catch(()=>{});await sleep(300);await cshot(2);}
    // a tap on the mark turns the page
    await goPage(2); // page 2
    {const bx=await page.$eval('#pager .pgs[data-i="1"] .pghl',e=>{const r=e.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};});
     const was=await where();
     if(touch) await page.touchscreen.tap(bx.x,bx.y); else await page.mouse.click(bx.x,bx.y);
     await until(w=>document.querySelector('#barTitle small').textContent!==w,was).catch(()=>{});await sleep(300);
     {const now=await where();ok(`${tag}: a tap on the mark (page 2, right third) turns the page [was ${was}, now ${now}, at ${bx.x},${bx.y}, bars ${await barsOn()}]`,was==='2 / 4'&&now!==was);}}
    // remove the bookmark of page 1 again (the next toast has to clear first)
    await goPage(1);
    if((await bmsOf('hl1')).length){await until(()=>!document.querySelector('#toast').classList.contains('on'));await drag(X,Y,0,70);}
    // the highlights change: remove page 1's highlight from the drawer
    if(!(await barsOn())){if(touch) await page.touchscreen.tap(Math.round(w/2),420);else await page.mouse.click(w/2,420);await sleep(300);}
    await page.click('#bHl');await page.waitForSelector('#drawer.open');await sleep(300);
    const nCards=await page.$$eval('#drList .hcard',c=>c.length);
    await page.$eval('#drList .hcard [data-a="del"]',b=>b.click());await sleep(300);
    ok(`${tag}: removing a highlight in the drawer takes its mark off the page (${nCards} cards before)`,(await page.$$eval('#pager .pghl',a=>a.length))===2);
    // Undo from the Trash toast brings it back
    await page.click('#toast button').catch(()=>{});await sleep(400);
    ok(`${tag}: Undo brings the mark back`,(await page.$$eval('#pager .pghl',a=>a.length))===3);
    await t.closeDrawer();
  }

  // ---- screenshots of the mini bar (only when SHOTS_DIR is set): dark, and a landscape phone
  if(shots){
    await page.setViewport({width:414,height:896,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(900);
    await home();await openBook('Test Manga · 2');if(await barsOn()) await tapAt(.5);
    const sh=n=>page.screenshot({path:join(shots,n)});
    await sh('pager-minibar-414-light.png');
    await home();await openBook('Long Pages');if(await barsOn()) await tapAt(.5);
    await tapEl('#pmNum');await sh('pager-slider-414-light.png');
    await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);await sleep(300);await sh('pager-slider-414-dark.png');
    await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
    await page.keyboard.press('Escape');await home();await openBook('Test Manga · 2');if(await barsOn()) await tapAt(.5);
    await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);await sleep(300);await sh('pager-minibar-414-dark.png');
    await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
    await saved('c2',s=>s.pg>=0);await page.setViewport({width:896,height:414,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(900);
    await t.reader();await sleep(400);await sh('pager-minibar-landscape-light.png');
  }

  // ---- a swipe moves one page; only the last page's swipe (first page's, backward) leaves the chapter, once; moving between
  // chapters replaces the history entry, so Back goes to where reading started (Nhat, 2026-12-11: "swiping left and right sometimes
  // jump to a different chapter or pages or just jump out back to homepage ... works for just tap either edges")
  {
    await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
    if(await vis('#pager')||await vis('#reader')) await page.evaluate(()=>document.querySelector('#bHome').click());
    await page.waitForSelector('#shelf:not(.hidden)');
    const setDir=d=>page.evaluate(d=>localStorage.setItem('upwind:pgdir',JSON.stringify(d)),d);
    // a finger drag by dx in a few steps: slow (10 steps, 8 ms apart) or a flick (3 steps, 6 ms), both lifting while moving
    const drag=async(dx,flick)=>{const y=420,x0=dx>0?45:345,n=flick?3:10,gap=flick?6:8;await page.touchscreen.touchStart(x0,y);for(let i=1;i<=n;i++){await page.touchscreen.touchMove(x0+dx*i/n,y);await sleep(gap);}await page.touchscreen.touchEnd();await sleep(450);};
    const nav=()=>page.evaluate(()=>window.__nav.slice());
    const chap=()=>page.$eval('.hero h1',h=>h.textContent.replace(/^.*·\s*\d+\.\s*/,'').trim()).catch(()=>'');
    const hook=()=>page.evaluate(()=>{window.__nav=[];for(const k of ['pushState','replaceState']){const f=history[k].bind(history);history[k]=(s,t,u)=>{window.__nav.push(k+' '+u);return f(s,t,u);};}});
    for(const dir of ['rtl','ltr']){
      const fwd=dir==='rtl'?250:-250,bwd=-fwd; // the swipe toward the next page, and back
      await setDir(dir);if(dir==='rtl') await hook();
      await openBook('Test Manga · 2');
      await until(()=>/^\d \/ 4$/.test(document.querySelector('#barTitle small').textContent));
      while((await where())!=='1 / 4'){await tapAt(dir==='rtl'?.88:.12);} // it reopens where it was left
      const tag=dir.toUpperCase();
      await page.evaluate(()=>{window.__nav=[];}); // opening from the shelf pushes its entry; what follows is page view's
      await drag(fwd);ok(`${tag}: a swipe forward moves exactly one page`,await at('2 / 4'));
      await drag(fwd,true);ok(`${tag}: a flick forward moves exactly one page (no skipping)`,await at('3 / 4'));
      await drag(bwd,true);ok(`${tag}: a flick back moves exactly one page`,await at('2 / 4'));
      for(let k=0;k<3;k++){await drag(fwd,k%2===0);await drag(bwd,k%2===1);}
      ok(`${tag}: swipes to and fro on middle pages never change chapter`,(await chap())==='Two'&&(await nav()).length===0&&await at('2 / 4'));
      await drag(fwd);await drag(fwd);
      ok(`${tag}: the swipe onto the last page stays in the chapter`,(await at('4 / 4'))&&(await chap())==='Two'&&(await nav()).length===0);
      await drag(fwd);
      ok(`${tag}: the next swipe forward opens the next chapter at its first page`,(await until(()=>/Three/.test(document.querySelector('.hero h1').textContent)))&&await at('1 / 2'));
      await sleep(900);
      ok(`${tag}: …once, and by replacing the history entry: ${JSON.stringify(await nav())}`,(await nav()).length===1&&/^replaceState/.test((await nav())[0]));
      await drag(bwd);
      ok(`${tag}: a swipe back from page 1 opens the chapter before at its last page`,(await until(()=>/Two/.test(document.querySelector('.hero h1').textContent)))&&await at('4 / 4'));
      await sleep(900);
      await tapAt(dir==='rtl'?.12:.88);
      ok(`${tag}: a tap on the forward edge of the last page opens the next chapter, as before`,(await until(()=>/Three/.test(document.querySelector('.hero h1').textContent)))&&await at('1 / 2'));
      await sleep(900);
      ok(`${tag}: three chapter moves, no push: ${JSON.stringify(await nav())}`,(await nav()).length===3&&(await nav()).every(n=>/^replaceState/.test(n)));
      // Back from the third chapter goes to the shelf in one step, where reading started
      await page.evaluate(()=>history.back());
      ok(`${tag}: Back after moving through chapters returns to the shelf in one step`,await until(()=>!document.querySelector('#shelf').classList.contains('hidden')&&!/book=/.test(location.search)));
      await sleep(300);
    }
    await setDir('rtl');
  }
});
