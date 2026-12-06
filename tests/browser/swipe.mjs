// Swipe actions on Commonplace cards (a touch swipe left shows Copy, Share and Delete; a long swipe deletes; a vertical
// scroll stays a scroll; a tap opens the sheet; another card or a tap elsewhere closes an open one; with a mouse or the
// keyboard the ⋯ button shows the same actions). Usage: node tests/browser/swipe.mjs [repo dir]
// Screenshots (a swiped card at 390 px, day and night, in both Looks) go to tests/browser/out/swipe/.
import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,enterLocalMode,sleep,dayKey} from './lib.mjs';

const t=await start('swipe',8190);
const {page,ok,must,vis,text,until}=t;
const shots=join(dirname(fileURLToPath(import.meta.url)),'out','swipe');mkdirSync(shots,{recursive:true});
// clipboard writes and navigator.share, stubbed before the app loads
await page.evaluateOnNewDocument(()=>{
  window.__copied=[];window.__shared=[];window.__ev=[];
  for(const n of ['touchstart','touchend','touchcancel','pointerdown','pointerup','pointercancel','click','contextmenu']) addEventListener(n,e=>{window.__ev.push(Math.round(performance.now())+' '+n+' '+(e.target.className||e.target.tagName)+' '+(e.clientX|0)+','+(e.clientY|0));if(window.__ev.length>40)window.__ev.shift();},true);
  Object.defineProperty(Navigator.prototype,'clipboard',{configurable:true,get:()=>({writeText:s=>{window.__copied.push(s);return Promise.resolve();},readText:()=>Promise.resolve(''),read:()=>Promise.resolve([])})});
  navigator.share=d=>{window.__shared.push(d.text);return Promise.resolve();};
});

const putEntries=list=>page.evaluate(list=>new Promise((res,rej)=>{
  const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite'),s=tx.objectStore('kv');for(const e of list)s.put(e,'entry:'+e.id);
    tx.oncomplete=()=>{r.result.close();res();};tx.onerror=()=>rej(tx.error);};
}),list);
const stored=()=>page.evaluate(()=>new Promise((res,rej)=>{
  const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const out={},tx=r.result.transaction('kv'),c=tx.objectStore('kv').openCursor();
    c.onsuccess=()=>{const k=c.result;if(!k)return;if(String(k.key).startsWith('entry:'))out[k.value.id]=k.value;k.continue();};
    tx.oncomplete=()=>{r.result.close();res(out);};tx.onerror=()=>rej(tx.error);};
}));
const E=(id,text,n)=>({id,text,date:dayKey(),added:Date.now()-1e6+n,up:Date.now()-1e6+n});
async function openTab(n){
  await page.keyboard.press('Escape');
  if(await vis('#notebook')){await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');}
  await page.click('#nbBtn');await page.waitForSelector('#notebook:not(.hidden)');
  if(await page.$eval('#nbTabCp',b=>b.getAttribute('aria-selected')!=='true')) await page.click('#nbTabCp');
  const ids=Object.keys(await stored());
  await until((ids,n)=>{const c=[...document.querySelectorAll('#cpList .cp-card')].map(e=>e.dataset.id);return c.length===n&&c.every(i=>ids.includes(i));},ids,n);
  await sleep(250);
}
// a point on the card's right side, so a long swipe stays on screen; left: its left side (the part an open card leaves visible)
const center=(id,left)=>page.$eval(`.cp-wrap[data-id="${id}"] .cp-text`,(el,left)=>{const r=el.getBoundingClientRect();return {x:left?40:Math.min(r.right-6,innerWidth-24),y:r.top+Math.min(r.height/2,20)};},left);
// a touch drag from the card's middle by dx, dy in 8 steps; hold keeps the finger down
async function drag(id,dx,dy=0,hold=false){
  await still();const c=await center(id);await page.touchscreen.touchStart(c.x,c.y);
  for(let i=1;i<=8;i++) await page.touchscreen.touchMove(c.x+dx*i/8,c.y+dy*i/8);
  if(!hold){await page.touchscreen.touchEnd();await sleep(350);}
}
const shift=id=>page.$eval(`.cp-wrap[data-id="${id}"] .cp-card`,c=>Math.round(c.getBoundingClientRect().left-c.parentElement.getBoundingClientRect().left));
const isOpen=id=>page.$eval(`.cp-wrap[data-id="${id}"]`,w=>w.classList.contains('open'));
const sideways=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.body.scrollWidth<=innerWidth);
const closeSheet=async()=>{await page.keyboard.press('Escape');await until(()=>document.querySelector('#entryBox').classList.contains('hidden'));await sleep(400);};
// a touch scroll can fling on after the finger lifts, and a tap during the fling only stops it: wait for the page to rest
const still=async()=>{let y=-1;for(let n=0;n<40;n++){const z=await page.evaluate(()=>scrollY);if(z===y)return;y=z;await sleep(150);}};
// Swipe a card open and tap one of its actions. The card slides for 0.2 s, and on a slow machine that can run past the
// pause after the drag: a tap on the button then lands on the card still covering it. So wait until the button is what a
// finger at its centre would hit (the card has slid clear and its actions are visible), then tap.
async function tapAct(id,act){
  await drag(id,-150);await still();
  const sel=`.cp-wrap[data-id="${id}"] .cp-act.${act}`;
  const probe=await page.evaluate((sel)=>{const b=document.querySelector(sel),r=b.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return e===b;},sel);if(!probe)console.log('PROBE not hittable at first look: '+act);
  const hit=await until((sel)=>{const b=document.querySelector(sel),r=b.getBoundingClientRect(),e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return b.closest('.cp-wrap').classList.contains('open')&&e===b&&getComputedStyle(b).visibility==='visible';},sel);
  if(!hit) console.log('note: '+act+' button not hittable after 5 s');
  const V=process.env.TAPV||'none';
  if(V==='sleep') await sleep(300);
  if(V==='hold'){const r=await page.$eval(sel,b=>{const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});await page.touchscreen.touchStart(r.x,r.y);await sleep(80);await page.touchscreen.touchEnd();}
  else await page.tap(sel);
}
const cards=()=>page.$$eval('#cpList .cp-card',els=>els.map(e=>e.dataset.id).join());

await t.run(async()=>{
  await enterLocalMode(t,must);
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true});await page.reload();
  const many=[E('s1','First note #idea\n\nA few more words in the card.',5),E('s2','Second note',4),E('s3','Third note',3)];
  for(let i=0;i<14;i++) many.push(E('f'+i,'Filler '+i,-i));
  await putEntries(many);await page.reload();await openTab(many.length);

  // a swipe left reveals the actions
  await drag('s1',-150);
  ok('a swipe left opens the card over its actions',await isOpen('s1')&&(await shift('s1'))<-150);
  ok('Copy, Share and Delete are shown, labelled',JSON.stringify(await page.$$eval('.cp-wrap[data-id="s1"] .cp-act',b=>b.map(x=>x.getAttribute('aria-label'))))==='["Copy entry","Share entry","Delete entry"]'&&await vis('.cp-wrap[data-id="s1"] .cp-act.del'));
  ok('the page does not scroll sideways while swiped',await sideways());
  ok('the card did not open the sheet',!(await vis('#entryBox')));
  await t.shot('swipe-ignored');
  // tapping the open card closes it
  const c1=await center('s1',true);await page.touchscreen.tap(c1.x,c1.y);await sleep(350);
  ok('a tap on the open card closes it, without opening the sheet',!(await isOpen('s1'))&&(await shift('s1'))===0&&!(await vis('#entryBox')));

  // a short swipe springs back
  await drag('s1',-40);
  ok('a short swipe springs back',!(await isOpen('s1'))&&(await shift('s1'))===0);

  // another card closes the open one
  await drag('s1',-150);await drag('s2',-150);
  ok('swiping another card closes the first',!(await isOpen('s1'))&&await isOpen('s2'));
  const c3=await center('s3');await page.touchscreen.touchStart(c3.x,c3.y);await page.touchscreen.touchEnd();await sleep(350);
  ok('a tap elsewhere closes the open card (and opens that card)',!(await isOpen('s2')));
  await closeSheet();

  // vertical scroll stays a scroll
  const y0=await page.evaluate(()=>scrollY);
  await drag('s2',-10,-300);
  ok('a vertical drag scrolls the page and does not swipe',(await page.evaluate(()=>scrollY))>y0&&!(await isOpen('s2'))&&(await shift('s2'))===0);
  await page.evaluate(()=>scrollTo(0,0));await still();

  // a tap still opens
  const c2=await center('s2');await page.touchscreen.tap(c2.x,c2.y);
  ok('a tap opens the entry sheet',await until(()=>!document.querySelector('#entryBox').classList.contains('hidden')));
  await closeSheet();

  // Copy
  await tapAct('s2','copy');
  await until(()=>window.__copied.length&&document.querySelector('#toast').textContent.includes('Copied'));
  const cp=JSON.stringify(await page.evaluate(()=>__copied)),open2=await isOpen('s2');
  ok('Copy puts the entry text on the clipboard, says Copied and closes',cp==='["Second note"]'&&!open2,cp+' '+open2);
  if(!(cp==='["Second note"]'&&!open2)) console.log('DIAG copy',cp,open2,JSON.stringify(await page.evaluate(()=>({ev:__ev,toast:document.querySelector('#toast').textContent,t:performance.now()|0}))));
  await sleep(350);if(await isOpen('s2')) await page.touchscreen.tap(40,(await center('s2',true)).y);
  await tapAct('s2','share');await until(()=>window.__shared.length);
  const sh=JSON.stringify(await page.evaluate(()=>__shared)),open3=await isOpen('s2');
  ok('Share hands the text to navigator.share',sh==='["Second note"]'&&!open3,sh+' '+open3);
  if(!(sh==='["Second note"]'&&!open3)) console.log('DIAG share',sh,open3,JSON.stringify(await page.evaluate(()=>({ev:__ev,toast:document.querySelector('#toast').textContent,t:performance.now()|0}))));

  // the button Delete
  await tapAct('s3','del');await until(()=>!document.querySelector('.cp-card[data-id="s3"]'));
  ok('Delete moves it to the Trash with Undo',!(await stored()).s3&&(await text('#toast')).replace(/\s+/g,' ').includes('Moved to Trash')&&(await text('#toast')).includes('Undo'));
  await page.click('#toast button');await until(()=>document.querySelector('.cp-card[data-id="s3"]'));
  ok('Undo brings it back',!!(await stored()).s3);

  // a long swipe deletes
  await drag('s2',-300);await until(()=>!document.querySelector('.cp-card[data-id="s2"]'));
  ok('a long swipe deletes, with Moved to Trash · Undo',!(await stored()).s2&&(await text('#toast')).includes('Moved to Trash')&&!(await cards()).includes('s2')&&await sideways());
  await page.click('#toast button');await until(()=>document.querySelector('.cp-card[data-id="s2"]'));
  ok('…and Undo restores it',!!(await stored()).s2);

  // screenshots, Leather & vellum (default) and Classic, day and night
  await page.evaluate(()=>scrollTo(0,0));
  for(const look of ['leather','classic']) for(const dark of [false,true]){
    await page.evaluate((look,dark)=>{const r=document.documentElement;look==='classic'?r.removeAttribute('data-look'):r.setAttribute('data-look',look);r.dataset.theme=dark?'dark':'light';},look,dark);
    await sleep(200);await drag('s1',-150,0,false);
    await page.screenshot({path:join(shots,`swiped-${look}-${dark?'night':'day'}.png`)});
    ok(`${look} ${dark?'night':'day'}: swiped, no sideways scroll`,await isOpen('s1')&&await sideways());
    await page.tap('#cpStats');await sleep(300);
  }
  await page.evaluate(()=>{document.documentElement.dataset.theme='light';document.documentElement.setAttribute('data-look','leather');});

  // narrow screen
  await page.setViewport({width:320,height:700,deviceScaleFactor:2,hasTouch:true,isMobile:true});await sleep(300);
  await drag('s1',-150);
  ok('at 320 px a swiped card does not scroll the page sideways',await isOpen('s1')&&await sideways());
  await page.tap('#cpStats');await sleep(300);
  await page.setViewport({width:375,height:700,deviceScaleFactor:2,hasTouch:true,isMobile:true});await sleep(300);
  await drag('s1',-300);await until(()=>!document.querySelector('.cp-card[data-id="s1"]'));
  ok('at 375 px a long swipe deletes and the page stays put',!(await stored()).s1&&await sideways());
  await page.click('#toast button');await until(()=>document.querySelector('.cp-card[data-id="s1"]'));

  // a mouse: the ⋯ button
  await page.setViewport({width:1280,height:900,deviceScaleFactor:1});await page.reload();await openTab(many.length);
  await page.hover('.cp-wrap[data-id="s1"] .cp-card');
  ok('the ⋯ button shows on hover (where the device hovers)',await page.$eval('.cp-wrap[data-id="s1"] .cp-dots',b=>!matchMedia('(hover:hover)').matches||getComputedStyle(b).opacity==='1'));
  await page.click('.cp-wrap[data-id="s1"] .cp-dots');await sleep(350);
  ok('⋯ reveals the actions and says so',await isOpen('s1')&&await page.$eval('.cp-wrap[data-id="s1"] .cp-dots',b=>b.getAttribute('aria-expanded')==='true')&&await vis('.cp-wrap[data-id="s1"] .cp-act.del'));
  await page.click('.cp-wrap[data-id="s2"] .cp-dots');await sleep(350);
  ok('opening another closes the first',!(await isOpen('s1'))&&await isOpen('s2'));
  await page.keyboard.press('Escape');await sleep(300);
  ok('Escape closes it',!(await isOpen('s2')));
  await page.click('.cp-wrap[data-id="s1"] .cp-dots');await sleep(350);await page.click('.cp-wrap[data-id="s1"] .cp-act.copy');await sleep(200);
  ok('Copy with a mouse',(await page.evaluate(()=>__copied)).pop().startsWith('First note')&&!(await isOpen('s1')));
  await page.click('.cp-wrap[data-id="s1"] .cp-dots');await sleep(350);await page.mouse.click(1100,300);await sleep(350);
  ok('a click elsewhere closes it',!(await isOpen('s1')));

  // keyboard: Tab reaches the ⋯ button and then the actions
  await page.focus('.cp-wrap[data-id="s1"] .cp-card');await page.keyboard.press('Tab');
  ok('Tab from a card reaches its ⋯ button, labelled',await page.evaluate(()=>document.activeElement.className==='cp-dots'&&document.activeElement.getAttribute('aria-label')==='Entry actions'));
  await page.keyboard.press('Enter');await sleep(350);
  ok('Enter on ⋯ opens the actions and focuses the first',await page.evaluate(()=>document.activeElement.classList.contains('cp-act')));
  await page.keyboard.press('Tab');await page.keyboard.press('Tab');
  ok('Tab goes through Copy, Share, Delete',await page.evaluate(()=>document.activeElement.dataset.act==='del'));
  await page.keyboard.press('Enter');await until(()=>!document.querySelector('.cp-card[data-id="s1"]'));
  ok('Enter on Delete deletes',!(await stored()).s1);
  ok('closed actions are not tabbable',await page.$$eval('.cp-wrap:not(.open) .cp-act',b=>b.every(x=>getComputedStyle(x).visibility==='hidden')));
});
