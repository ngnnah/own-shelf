// The pen in page view's mini bar and the chapter number beside the page number (2026-12-12, Nhat: "also add pen/highlight
// button in page view manga too; and also chapter number next to current page/number page"): the pen is a button in #pgMini,
// a tap opens the page's box for the page on screen (without turning the page or toggling the bars), a colour highlights the whole
// page, a second tap on the pen closes the box, the double tap still works; the number reads "Ch N · p / n" for a numbered
// chapter and follows a page turn and the move to the next chapter, a book with no number shows pages only; 390, 320 and 1280 px fit.
// Usage: node tests/browser/pagepen.mjs [repo dir]
// Screenshots: page-pen-*.png in the screenshots folder when it exists (not on CI).
import {writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('pagepen',8740);
const {ok,must,text,until}=t;
const page=t.page;
const SHOTS='/Users/nhat/claude-replies-personal/own-shelf-shots';
const keepShots=existsSync(SHOTS)&&!process.env.CI;
const shot=async name=>{if(!keepShots) return;mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:join(SHOTS,name+'.png')});};

const draw=(n,w,h)=>page.evaluate((n,w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,w,h);const col=['#3E7CC9','#2FBF8A','#F2668A','#F28C2A'][n%4];
  g.fillStyle=col;g.fillRect(w*.08,h*.06,w*.84,h*.34);g.fillStyle='#222';g.font=`bold ${Math.min(w,h)*.35}px sans-serif`;g.textAlign='center';g.fillText(String(n+1),w/2,h*.8);return c.toDataURL('image/png');},n,w,h);
const doc=(id,title,blocks)=>({id,title,author:'',written:'',source:'',words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',blocks:blocks.map((b,i)=>({id:'b'+i,sec:0,...b}))});
const pics=async(n,off)=>{const a=[];for(let i=0;i<n;i++) a.push(await draw(off+i,780,1170));return a;};
const book=async(id,title,n,off,shelf)=>({meta:{id,shelf},doc:doc(id,title,(await pics(n,off)).map(src=>({t:'img',src}))),state:{hl:[],pos:0,maxP:0,done:[],shelf}});
const books=[await book('c161','Pen Manga · 161. First',3,0,'s1'),await book('c162','Pen Manga · 162. Second',4,3,'s1'),await book('solo','Plain Pages',3,7,'s2')];
writeFileSync(join(t.tmp,'pen.json'),JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),shelves:[{id:'s1',name:'Manga'},{id:'s2',name:'Other'}],books}));

const stateOf=(id)=>page.evaluate(id=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get('state:'+id);g.onsuccess=()=>{r.result.close();res(g.result);};};}),id);
const openBook=async title=>{await page.click(`.cover[aria-label^="${title}"]`);await t.reader();await until(()=>!!document.querySelector('#pmNum')&&document.querySelector('#pmNum').textContent!=='');};
const num=()=>text('#pmNum');
const barsOn=()=>page.evaluate(()=>document.body.classList.contains('pgbars'));
const toolOpen=()=>page.$eval('#tool',e=>!e.classList.contains('hidden'));
const tapEl=async sel=>{const b=await page.$eval(sel,e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});await page.touchscreen.tap(Math.round(b.x),Math.round(b.y));};
const tapAt=async fx=>{await page.touchscreen.tap(Math.round(fx*page.viewport().width),420);};
const pageNow=()=>page.evaluate(()=>(document.querySelector('#barTitle small').textContent));
const toHome=async()=>{await page.click('#pmShelf');await page.waitForSelector('#shelf:not(.hidden)');};
const fitsInfo=()=>page.$eval('#pgMini',m=>{const d=document.documentElement;return JSON.stringify({l:m.getBoundingClientRect().left,r:m.getBoundingClientRect().right,iw:innerWidth,sw:d.scrollWidth,bs:[...m.querySelectorAll('button,#pmNum')].map(b=>{const q=b.getBoundingClientRect(),c=(q.left+q.right)/2,y=q.top+q.height/2;return [b.id,q.width,q.height,document.elementFromPoint(c,y-21.5)?.id||document.elementFromPoint(c,y-21.5)?.tagName,document.elementFromPoint(c,y+21.5)?.id];})});});
const fits=()=>page.$eval('#pgMini',m=>{const r=m.getBoundingClientRect(),d=document.documentElement;return r.left>=0&&r.right<=innerWidth&&d.scrollWidth<=innerWidth+1&&[...m.querySelectorAll('button,#pmNum')].every(b=>{const q=b.getBoundingClientRect(),c=(q.left+q.right)/2,y=q.top+q.height/2;
  const hit=e=>e&&(e===b||b.contains(e));return q.width>=43.5&&hit(document.elementFromPoint(c,y-21.5))&&hit(document.elementFromPoint(c,y+21.5));});});

await t.run(async()=>{
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  await enterLocalMode(t,must);
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.tmp,'pen.json'));
  await until(()=>/Restored|Added/i.test(document.querySelector('#toast').textContent));
  await page.waitForSelector('.cover[aria-label^="Pen Manga · 162"]');

  // ---- chapter 162 (4 pages)
  await openBook('Pen Manga · 162');
  ok('a numbered chapter reads "Ch 162 · 1 / 4"',(await num())==='Ch 162 · 1 / 4');
  ok('the pen is in the mini bar, labelled "Highlight this page", with a 44 px target at 390 px',await page.$eval('#pgMini #pmPen',b=>b.getAttribute('aria-label')==='Highlight this page'&&b.title==='Highlight this page'&&!!b.querySelector('svg')&&b.getBoundingClientRect().width>=44)&&await fits());
  ok('the number still names the slider: it is a button that controls it',await page.$eval('#pmNum',n=>n.getAttribute('role')==='button'&&n.getAttribute('aria-controls')==='pmSlide'));
  await shot('page-pen-minibar-390');
  // a tap on the pen opens the box for page 1, without turning the page or showing the full bar
  await tapEl('#pmPen');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  ok('a tap on the pen opens the page box (colours, Note, Bookmark) and stays on page 1 with the bars hidden',await page.$eval('#tool',e=>e.classList.contains('pgbox')&&e.querySelectorAll('.sw').length>=4&&!!e.querySelector('[data-a="note"]')&&!!e.querySelector('[data-a="bm"]'))&&(await pageNow())==='1 / 4'&&!(await barsOn()));
  await shot('page-pen-box-390');
  await tapEl('#pmPen');await until(()=>document.querySelector('#tool').classList.contains('hidden'));
  ok('a second tap on the pen closes the box, still on page 1',!(await toolOpen())&&(await pageNow())==='1 / 4');
  // the box is for the page on screen: turn to page 3 and highlight it
  await page.keyboard.press('ArrowLeft');await until(()=>document.querySelector('#barTitle small').textContent==='2 / 4');
  await page.keyboard.press('ArrowLeft');await until(()=>document.querySelector('#barTitle small').textContent==='3 / 4');
  ok('the mini bar follows the turns',(await num())==='Ch 162 · 3 / 4');
  await tapEl('#pmPen');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  await page.click('#tool .sw[data-c="sky"]');
  await until(()=>!!document.querySelector('#pager .pgs[data-i="2"] .pghl'));
  const hl=((await stateOf('c162'))||{}).hl||[];
  ok('a colour highlights the whole page on screen (page 3), the badge is drawn and the pen carries the colour',hl.length===1&&hl[0].img===true&&hl[0].segs[0].pid==='b2'&&!(await page.$('#pager .pgs[data-i="0"] .pghl'))&&await page.$eval('#pmPen',b=>b.dataset.hl==='sky'&&b.style.background!==''));
  ok('the box closed and the page did not turn',!(await toolOpen())&&(await pageNow())==='3 / 4');
  await tapEl('#pmPen');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  ok('on a highlighted page the box shows its colour and Remove',await page.$eval('#tool',e=>!!e.querySelector('.sw.on[data-c="sky"]')&&!!e.querySelector('[data-a="del"]')));
  await shot('page-pen-highlighted-390');
  await tapEl('#pmPen');await until(()=>document.querySelector('#tool').classList.contains('hidden'));
  // the double tap still works (the page's middle, twice)
  await sleep(450);
  await tapAt(.5);await tapAt(.5);await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  ok('the double tap in the middle still opens the box, on page 3',await page.$eval('#tool',e=>e.classList.contains('pgbox'))&&(await pageNow())==='3 / 4'&&!(await barsOn()));
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#tool').classList.contains('hidden'));
  await sleep(450);
  // the top bar already holds the ribbon button (#bPgBm), which opens the same box, so it gets no second pen
  await tapAt(.5);await until(()=>document.body.classList.contains('pgbars'));
  ok('the top bar has no second pen: its ribbon button (#bPgBm) is there, and the mini bar is hidden while the bar shows',await page.$eval('#bPgBm',b=>getComputedStyle(b).display!=='none')&&await page.$eval('#pgMini',m=>getComputedStyle(m).display==='none'));
  await sleep(450);await tapAt(.5);await until(()=>!document.body.classList.contains('pgbars'));

  // ---- another chapter: back from page 1 of 162 opens 161 at its last page
  await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
  await until(()=>document.querySelector('#barTitle small').textContent==='1 / 4');
  await page.keyboard.press('ArrowRight');
  ok('moving to the chapter before updates the number: "Ch 161 · 3 / 3"',await until(()=>document.querySelector('#pmNum').textContent==='Ch 161 · 3 / 3'));
  await tapEl('#pmPen');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  ok('the pen works in the new chapter, on its page 3',(await pageNow())==='3 / 3'&&await page.$eval('#tool',e=>e.classList.contains('pgbox')));
  await tapEl('#pmPen');await until(()=>document.querySelector('#tool').classList.contains('hidden'));
  await toHome();

  // ---- a book with no number
  await openBook('Plain Pages');
  ok('a book with no chapter number shows only pages ("1 / 3")',(await num())==='1 / 3'&&await page.$eval('#pmPen',b=>!!b));

  // ---- fit: 320 and 1280
  await page.setViewport({width:320,height:640,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(200);
  ok('320 px: the mini bar fits with 44 px targets and no sideways scroll',await fits());
  await toHome();await openBook('Pen Manga · 162');
  ok('320 px: "Ch 162 · 1 / 4" in full, fitting',(await num())==='Ch 162 · 1 / 4'&&await fits());
  await shot('page-pen-minibar-320');
  await page.setViewport({width:1280,height:800,deviceScaleFactor:1,isMobile:false,hasTouch:false});await sleep(200);
  ok('1280 px: the mini bar fits',await fits());
  await page.click('#pmPen');await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  ok('1280 px: a click on the pen opens the box inside the screen',await page.$eval('#tool',e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}));
  await page.click('#pmPen');await until(()=>document.querySelector('#tool').classList.contains('hidden'));
  ok('1280 px: a second click closes it',!(await toolOpen()));
});
