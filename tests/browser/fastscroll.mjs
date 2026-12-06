// The scrubber: under 1180 px, where the rail of sections isn't shown, the bookmark under the reader's bar is a handle
// on a 30 px track with a diamond per section. Dragging it (a finger or a mouse) moves through the whole text, with
// "N. Section · 42%" under it while held; a tap on the track jumps there, all the way to either end within 24 px of it;
// the reading position is saved after a jump.
// The arrow keys move by a section, Home and End to either end, with an aria label and value. The track sits below
// the top 47 px and keeps 14 px inert at each side; Focus mode folds it back to the progress line; the drawers cover
// it. There is no handle at the right edge any more, on any screen size, and at 1280 px, where the rail shows, the
// line under the bar is the plain progress line. Every Look, day and night.
// Usage: node tests/browser/fastscroll.mjs [repo dir]
// Screenshots go to tests/browser/out/fastscroll/: 390 px day and night at rest and dragging, 375 px, 1280 px, and the
// bar in each Look and mode.
import {start,enterLocalMode,addMarkdown,sleep} from './lib.mjs';
import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const t=await start('fastscroll',8153);
const {page,ok,must,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','fastscroll');mkdirSync(shots,{recursive:true});

/* ---------- the book ---------- */
const filler=n=>('Filler words for the body of the text, read slowly. '.repeat(n)).trim();
const TITLES=['The harbour','The mole','The lanterns','The ledger','The breakwater','The long way home'];
const LONG=`# Long Text\n\nBy Lee Tester\n\n${filler(10)}\n\n`+TITLES.map(s=>`## ${s}\n\n${filler(40)}\n\n${filler(40)}\n`).join('\n');

/* ---------- helpers ---------- */
const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const Y=()=>page.evaluate(()=>scrollY);
const end=()=>page.evaluate(()=>document.documentElement.scrollHeight-innerHeight);
const dragging=()=>page.$eval('#hbar',e=>e.classList.contains('drag'));
// the label, when it shows
const tip=()=>page.$eval('#hbar',e=>e.matches('.drag,.kb')&&getComputedStyle(e.querySelector('.tr-tip')).display!=='none'?e.querySelector('.tr-tip').textContent:'');
const geo=()=>page.evaluate(()=>{const r=e=>{const b=(typeof e==='string'?document.querySelector(e):e).getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right,w:b.width,h:b.height,x:b.left+b.width/2,y:b.top+b.height/2};};
  return {trk:r('#hbar'),rib:r('#hbar .bookmark'),tip:r('#hbar .tr-tip'),bar:r('#bar'),buttons:r('#bar .bar-in'),w:innerWidth,h:innerHeight};});
// where on screen the track puts p (0 to 1): its line runs 8 px inside each end
const xAt=(g,p)=>g.trk.left+8+(g.trk.w-16)*p;
// what the label should say at the current position: the section whose start is above it (as the rail and the
// contents count; the opening paragraph is section 1, titled from its first words) and the percentage
const expected=()=>page.evaluate(()=>{let i=0;const off=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)+20;
  document.querySelectorAll('.leg').forEach(l=>{if(scrollY>=l.getBoundingClientRect().top+scrollY-off-5) i=+l.dataset.sec;});
  return `${i+1}. ${document.querySelectorAll('.toc-inline .tt')[i].textContent} · ${Math.round(scrollY/(document.documentElement.scrollHeight-innerHeight)*100)}%`;});
// Drag from x0 to x1 along the track's middle with a finger or the mouse; `hold` keeps it pressed.
async function drag(x0,x1,{mouse=false,hold=false}={}){
  const y=(await geo()).trk.y;
  if(mouse){await page.mouse.move(x0,y);await page.mouse.down();for(let i=1;i<=8;i++) await page.mouse.move(x0+(x1-x0)*i/8,y);if(!hold) await page.mouse.up();}
  else{await page.touchscreen.touchStart(x0,y);for(let i=1;i<=8;i++) await page.touchscreen.touchMove(x0+(x1-x0)*i/8,y);if(!hold) await page.touchscreen.touchEnd();}
  await frame();
}
const release=mouse=>(mouse?page.mouse.up():page.touchscreen.touchEnd()).then(frame);
const idb=key=>page.evaluate(key=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const db=r.result,q=db.transaction('kv').objectStore('kv').get(key);q.onsuccess=()=>{db.close();res(q.result);};q.onerror=()=>rej(q.error);};}),key);
const shot=(label,opts={})=>page.screenshot({path:join(shots,label+'.png'),...opts});
const phone=(width,height)=>page.setViewport({width,height,deviceScaleFactor:2,hasTouch:true,isMobile:true});
const prefsSet=o=>page.evaluate(o=>{const k='upwind:prefs',p=JSON.parse(localStorage.getItem(k)||'{}');localStorage.setItem(k,JSON.stringify({...p,...o}));},o);
const reload=async()=>{await page.reload({waitUntil:'networkidle0'});await t.reader();await frame();};
const ticks=()=>page.$$eval('#hbar .ticks i',is=>is.map(i=>({x:i.getBoundingClientRect().left+i.getBoundingClientRect().width/2,t:+i.dataset.t,done:i.classList.contains('done'),
  border:getComputedStyle(i).borderTopColor,shown:getComputedStyle(i).display!=='none'&&getComputedStyle(i.parentNode).display!=='none'})));
// the chevrons once their fade is over
const chev=async()=>{await page.waitForFunction(()=>[...document.querySelectorAll('#hbar .chev')].every(c=>!c.getAnimations().length),{timeout:2000}).catch(()=>{});
  return page.$$eval('#hbar .chev',cs=>cs.map(c=>getComputedStyle(c).display!=='none'&&getComputedStyle(c).visibility!=='hidden'&&+getComputedStyle(c).opacity>0));};

await t.run(async()=>{
  await phone(390,844);await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  await enterLocalMode(t,must);
  await addMarkdown(t,'long-text.md',LONG,'Long Text');
  const book=await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:last')));
  must('the long text is over three screens',(await end())>844*3);
  await page.evaluate(()=>scrollTo(0,0));await frame();

  /* ---------- 1. at rest ---------- */
  let g=await geo();
  ok('no handle at the right edge any more',await page.$('#scrub')===null&&await page.evaluate(()=>!document.querySelector('.sc-thumb')));
  ok('the track under the bar is about 30 px tall, under the bar\'s buttons',g.trk.h>=28&&g.trk.h<=32&&g.trk.top>=g.buttons.bottom-1&&g.trk.bottom<=g.bar.bottom+1);
  ok('…below the top 47 px, where a tap scrolls to the top on iOS',g.trk.top>=47);
  ok('…with 14 px clear at each side, for Safari\'s edge swipes',Math.round(g.trk.left)>=14&&Math.round(g.trk.right)<=g.w-14&&
    await page.evaluate(y=>[6,13,innerWidth-6,innerWidth-13].every(x=>!document.elementFromPoint(x,y)?.closest('#hbar')),g.trk.y));
  ok('…and the page doesn\'t pan when it\'s dragged (touch-action none)',await page.$eval('#hbar',e=>getComputedStyle(e).touchAction==='none'));
  ok('the ribbon is the handle: 18 × 34 at the start of the line',Math.round(g.rib.w)===18&&Math.round(g.rib.h)===34&&Math.abs(g.rib.x-xAt(g,0))<=1);
  let tk=await ticks();
  const legs=await page.$$eval('.leg',ls=>ls.length);
  ok(`a diamond marks each section (${tk.length} of ${legs})`,tk.length===legs&&tk.every(x=>x.shown)&&tk.every((x,i)=>!i||x.x>tk[i-1].x+10));
  ok('…none filled at the start',tk.every(x=>!x.done));
  ok('at rest a chevron beside the ribbon says it drags (only the right one at the start)',(await chev()).join()==='false,true');
  ok('the track is a slider for the keyboard and screen readers',await page.$eval('#hbar',e=>e.getAttribute('role')==='slider'&&e.tabIndex===0&&e.getAttribute('aria-label')==='Reading position'&&
    !e.hasAttribute('aria-hidden')&&e.getAttribute('aria-valuemin')==='0'&&e.getAttribute('aria-valuemax')==='100'&&e.getAttribute('aria-valuenow')==='0'));
  ok('…its value text names the section and the percentage',await page.$eval('#hbar',e=>e.getAttribute('aria-valuetext'))===await expected());
  ok('no label at rest',(await tip())==='');
  await page.evaluate(()=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*.42));await frame();
  await shot('390-light-rest');
  ok('mid-text both chevrons show',(await chev()).join()==='true,true');

  /* ---------- 2. dragging with a finger ---------- */
  g=await geo();
  await drag(g.rib.x+5,g.w-2,{hold:true});
  ok('dragged to the right end with a finger, the text reaches its end',Math.abs((await Y())-(await end()))<=2);
  ok('…and the label says the last section and 100%',(await tip())===`7. ${TITLES[5]} · 100%`&&(await expected())===`7. ${TITLES[5]} · 100%`);
  g=await geo();
  ok('…under the bar, inside the screen',g.tip.top>=g.bar.bottom&&g.tip.right<=g.w-7&&g.tip.left>=7);
  ok('the chevrons fade while dragging',(await chev()).join()==='false,false');
  ok('every section mark is filled at the end',(await ticks()).every(x=>x.done));
  await release();
  ok('let go, the label hides',!(await dragging())&&(await tip())==='');
  g=await geo();
  await drag(g.rib.x,xAt(g,.45),{hold:true});
  const mid=await Y();
  ok('dragged to the middle, the text moves there',Math.abs(mid/(await end())-.45)<.02);
  ok('…and the label shows the section there and the percentage',(await tip())===(await expected())&&/^\d\. .+ · 4[45]%$/.test(await tip()));
  g=await geo();
  ok('…held, the ribbon grows a little',g.rib.h>36);
  await shot('390-light-drag');
  await release();
  tk=await ticks();const pm=mid/(await end());
  ok('the marks before the ribbon are filled, the rest not',tk.some(x=>x.done)&&tk.some(x=>!x.done)&&tk.every(x=>x.done===(x.t<=pm+1e-3)));
  await sleep(1000);
  ok('the reading position is saved after the jump',Math.abs(((await idb('state:'+book))||{}).pos-mid)<=2);
  // pressing the ribbon off its centre doesn't move the text: it stays under the finger
  g=await geo();
  await page.touchscreen.touchStart(g.rib.x+6,g.trk.y);await frame();
  ok('pressing the ribbon off its centre doesn\'t jump',Math.abs((await Y())-mid)<=2&&await dragging());
  await page.touchscreen.touchEnd();await frame();

  /* ---------- 3. a tap on the track jumps ---------- */
  g=await geo();await page.touchscreen.tap(xAt(g,.2),g.trk.y);await frame();
  ok('a tap on the track jumps there',Math.abs((await Y())/(await end())-.2)<.02&&!(await dragging()));
  const at20=await Y();
  await page.touchscreen.tap(8,g.trk.y);await frame();
  ok('a tap in the 14 px at the edge does nothing',Math.abs((await Y())-at20)<=1);
  // near either end: all the way
  g=await geo();await page.touchscreen.tap(xAt(g,1)-20,g.trk.y);await frame();
  ok('a tap 20 px from the right end goes all the way to the end',(await Y())===(await end()));
  g=await geo();await page.touchscreen.tap(xAt(g,0)+20,g.trk.y);await frame();
  ok('a tap 20 px from the left end goes all the way to the top',(await Y())===0);
  g=await geo();await page.touchscreen.tap(xAt(g,0)+40,g.trk.y);await frame();
  ok('…while a tap 40 px in still goes where it lands',(await Y())>0&&Math.abs((await Y())/(await end())-40/(g.trk.w-16))<.02);

  /* ---------- 4. the mouse ---------- */
  g=await geo();
  await drag(g.rib.x,g.trk.left-30,{mouse:true,hold:true});
  ok('the mouse drags it to the start',(await Y())===0&&(await tip())===(await expected())&&(await tip()).endsWith(' · 0%'));
  await release(true);
  ok('…and lets go',!(await dragging())&&(await tip())==='');
  g=await geo();await page.mouse.click(xAt(g,.75),g.trk.y);await frame();
  ok('a click on the track jumps there',Math.abs((await Y())/(await end())-.75)<.02);

  /* ---------- 5. night ---------- */
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);
  await page.evaluate(()=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*.42));await frame();await sleep(300); // the last label's fade
  await shot('390-dark-rest');
  g=await geo();await drag(g.rib.x,xAt(g,.6),{hold:true});await shot('390-dark-drag');
  ok('night: the label shows while dragging',(await tip())===(await expected()));
  await release();
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);

  /* ---------- 6. the keyboard ---------- */
  await page.evaluate(()=>scrollTo(0,0));await frame();
  await page.focus('#hbar');
  const starts=await page.evaluate(()=>{const off=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)+20;return [...document.querySelectorAll('.leg')].map(l=>Math.round(l.getBoundingClientRect().top+scrollY-off));});
  await page.keyboard.press('ArrowRight');await frame();
  ok('→ moves to the next section\'s start (the opening paragraph, under the title)',Math.abs((await Y())-starts[0])<=2&&(await tip())===(await expected())&&(await tip()).startsWith('1. '));
  await page.keyboard.press('ArrowRight');await frame();
  ok('→ again, the one after',Math.abs((await Y())-starts[1])<=2&&(await tip()).startsWith('2. The harbour · '));
  ok('…the value follows',await page.$eval('#hbar',e=>e.getAttribute('aria-valuetext'))===(await expected())&&+(await page.$eval('#hbar',e=>e.getAttribute('aria-valuenow')))===Math.round((await Y())/(await end())*100));
  await page.keyboard.press('ArrowLeft');await frame();
  ok('← goes back a section',(await tip()).startsWith('1. '));
  await page.keyboard.press('End');await frame();
  ok('End goes to the end',Math.abs((await Y())-(await end()))<=2&&(await tip()).endsWith(' · 100%'));
  await page.keyboard.press('Home');await frame();
  ok('Home to the start',(await Y())===0);
  await sleep(1700);
  ok('the label hides 1.5 s after the last key',(await tip())==='');
  await page.evaluate(()=>document.activeElement.blur());

  /* ---------- 7. Focus mode folds it back to the line; the drawers cover it ---------- */
  await page.evaluate(()=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*.42));await frame();
  const before=await geo(),y0=await Y();
  await page.tap('#bFocus');await frame();
  g=await geo();
  ok('Focus mode hides the scrubber: the bar keeps only the progress line',g.trk.h<=5&&g.bar.h<before.bar.h-20&&(await chev()).join()==='false,false'&&(await ticks()).every(x=>!x.shown));
  ok('…not focusable or read out',await page.$eval('#hbar',e=>e.tabIndex===-1&&e.getAttribute('aria-hidden')==='true'));
  await page.touchscreen.tap(xAt(before,.9),before.trk.y);await frame();
  ok('…and a tap where the track was doesn\'t jump',Math.abs((await Y())-y0)<=2);
  await shot('390-light-focus');
  await page.tap('#bFocus');await frame();
  ok('Focus off, the scrubber is back',(await geo()).trk.h>=28&&await page.$eval('#hbar',e=>e.tabIndex===0));
  await t.openDrawer('#bHl','#drawer');
  g=await geo();
  ok('the highlights drawer and its scrim cover it',await page.evaluate(g=>[.1,.5,.9].every(p=>!document.elementFromPoint(g.trk.left+g.trk.w*p,g.trk.y)?.closest('#hbar')),g));
  await t.closeDrawer();

  /* ---------- 8. a smaller phone ---------- */
  await phone(375,667);await t.reader();await frame();
  g=await geo();await drag(g.rib.x,xAt(g,.5),{hold:true});
  ok('375×667: dragging shows the section and the percentage',(await tip())===(await expected()));
  await shot('375-drag');await release();

  /* ---------- 9. every Look, day and night ---------- */
  await phone(390,844);await t.reader();
  for(const look of ['classic','leather','ukiyoe','scroll']) for(const theme of ['light','dark']){
    await prefsSet({look,theme});await reload();await sleep(200);
    await page.evaluate(()=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*.42));await frame();
    g=await geo();
    const s=await page.evaluate(()=>{const h=document.querySelector('#hbar'),c=(e,ps)=>getComputedStyle(e,ps);
      const fill=c(h.querySelector('.fill')),line=c(h,'::before'),bar=c(document.querySelector('#bar'));
      return {h:h.getBoundingClientRect().height,bg:c(h).backgroundColor,fill:fill.backgroundImage!=='none'||fill.backgroundColor!=='rgba(0, 0, 0, 0)',
        line:line.content!=='none'&&line.backgroundColor!=='rgba(0, 0, 0, 0)',rib:c(h.querySelector('.bookmark')).display!=='none',
        chev:c(h.querySelector('.chev.r')).stroke,tick:c(h.querySelector('.ticks i')).borderTopColor,ink:bar.color};});
    ok(`${look} ${theme}: the track, its line, fill, ribbon, chevrons and marks all show`,Math.abs(g.rib.x-xAt(g,.42))<=2&&s.h>=28&&s.bg==='rgba(0, 0, 0, 0)'&&s.fill&&s.line&&s.rib&&!/rgba\(0, 0, 0, 0\)|none/.test(s.chev+s.tick));
    await shot(`bar-${look}-${theme}`);
  }
  await prefsSet({look:'leather',theme:'auto'});await reload();

  /* ---------- 10. a desktop: the rail, and the plain line ---------- */
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});await t.reader(); // touch off: puppeteer reloads
  await page.evaluate(()=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*.42));await frame();
  g=await geo();
  ok('at 1280 px, where the rail shows, the line under the bar is the plain progress line',await t.vis('#rail')&&g.trk.h<=5&&
    await page.$eval('#hbar',e=>e.tabIndex===-1&&e.getAttribute('aria-hidden')==='true'&&getComputedStyle(e.querySelector('.bookmark')).display==='none'));
  ok('…and there is no right-edge handle there either',await page.$('#scrub')===null);
  const y1=await Y();await page.mouse.click(g.trk.left+g.trk.w*.9,g.trk.y);await frame();
  ok('…a click on it doesn\'t jump',Math.abs((await Y())-y1)<=2);
  await shot('1280');
  await page.setViewport({width:1100,height:800,deviceScaleFactor:1});await frame();
  g=await geo();
  ok('at 1100 px, without the rail, the scrubber is there with a mouse',!(await t.vis('#rail'))&&g.trk.h>=28&&await page.$eval('#hbar',e=>e.tabIndex===0));
});
