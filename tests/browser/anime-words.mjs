// "In my own words" on a show's page: first class text box, placed before Moments, growing with its text (Nhat, 2026-12-11).
// Spec: HANDOFF "Anime" (v63-anime-words). Usage: node tests/browser/anime-words.mjs [repo dir]   (alone: TEST_PORT_OFFSET=200 ...)
// Local mode, touch viewport at 390 and 320 px. Every show and every word is invented.
import {start,enterLocalMode,sleep} from './lib.mjs';
import {mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const t=await start('anime-words',8730);
const {ok}=t;
let {page}=t;
const SHOTS='/Users/nhat/claude-replies-personal/own-shelf-shots';
const keepShots=existsSync(SHOTS)&&!process.env.CI;
const shot=async name=>{if(!keepShots) return;mkdirSync(SHOTS,{recursive:true});await page.screenshot({path:join(SHOTS,name+'.png')});};
await page.setBypassServiceWorker(true);

const idb=(op,k,v)=>page.evaluate((op,k,v)=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const tx=r.result.transaction('kv',op==='get'?'readonly':'readwrite'),s=tx.objectStore('kv'),q=op==='get'?s.get(k):s.put(v,k);
    tx.oncomplete=()=>{r.result.close();res(q.result);};tx.onerror=()=>rej(tx.error);};}),op,k,v);
const touch=(w,h)=>page.setViewport({width:w,height:h,deviceScaleFactor:2,hasTouch:true,isMobile:true});
const openShow=async id=>{await page.goto(t.base+'?view=anime&show='+id,{waitUntil:'networkidle0'});await page.waitForSelector('#anPage',{timeout:10000});};
const para=(i)=>`Paragraph ${i}: the lamplighter walks the harbour wall at dusk and counts the lanterns twice, because the sea keeps its own tally and never agrees with hers. `.repeat(3).trim();
const LONG=Array.from({length:8},(_,i)=>para(i+1)).join('\n\n').slice(0,3000);
const box=()=>page.$eval('#anNote',e=>{const r=e.getBoundingClientRect(),cs=getComputedStyle(e);
  return {sh:e.scrollHeight,ch:e.clientHeight,h:r.height,fs:parseFloat(cs.fontSize),lh:parseFloat(cs.lineHeight),ws:cs.whiteSpace,
    beforeMoments:!!(e.compareDocumentPosition(document.querySelector('.an-mh'))&Node.DOCUMENT_POSITION_FOLLOWING),
    afterLink:!!(document.querySelector('.an-syn')&&(document.querySelector('.an-syn').compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)),
    top:r.top,innerH:innerHeight,side:document.documentElement.scrollWidth>innerWidth+1,right:r.right,left:r.left};});

await t.run(async()=>{
  await touch(390,844);
  await enterLocalMode(t);
  const now=Date.now();
  await idb('put','anime:w1',{id:'w1',title:'Harbour Lights',type:'TV',eps:12,synopsis:'A lamplighter and the tide. A quiet slow adventure about debts, weather and small flames.',url:'https://myanimelist.net/anime/1',tags:[],moments:[],added:now,up:now});
  await idb('put','anime:w2',{id:'w2',title:'Salt Comet',type:'TV',eps:24,tags:[],moments:[],added:now-5,up:now-5});
  await openShow('w1');

  /* ---------- place, empty, font ---------- */
  let b=await box();
  ok('the box comes after the synopsis and before Moments',b.beforeMoments&&b.afterLink);
  ok('the box is on the first screen (its top is within the viewport at 390 px)',b.top<b.innerH-100);
  ok('empty: about three lines tall (3 x line height, within 24 px)',Math.abs(b.h-b.lh*3)<24&&b.h>=b.lh*3-2);
  ok('font size is 16 px or more (17.6 here), line height about 1.55, paragraphs kept (pre-wrap)',b.fs>=16&&Math.abs(b.lh/b.fs-1.55)<.03&&b.ws==='pre-wrap');
  ok('no sideways scroll, the box inside the screen',!b.side&&b.left>=0&&b.right<=390.5);
  await shot('anime-words-empty-390');
  ok('empty: the same solid frame, 3:1 or more',await frameOk());
  for(const scheme of ['light','dark']){await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:scheme}]);await sleep(200);ok(`${scheme} theme: the frame 3:1 or more`,await frameOk());}
  await page.emulateMediaFeatures([]);   // back to the browser's own scheme for the rest
  await sleep(200);

  /* ---------- a one-line note is tidy ---------- */
  await page.type('#anNote','Quiet and warm.');
  b=await box();
  ok('one line: no big empty block (under 2 lines, at least a 44 px target)',b.h<b.lh*2&&b.h>=43.5);
  ok('one line: no inner scroll',b.sh<=b.ch+1);

  /* ---------- 3,000 characters ---------- */
  await page.$eval('#anNote',(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},LONG);
  b=await box();
  ok(`3,000 characters (${LONG.length}) at 390 px: scrollHeight equals clientHeight, no inner scroll`,LONG.length>=2990&&b.sh===b.ch);
  ok('the box is taller than a screen: the page scrolls, not the box',b.h>844);
  const h1=b.h;
  await page.focus('#anNote');
  await page.keyboard.press('End');
  await page.keyboard.type('\n\nOne more paragraph that makes the passage longer still, then a last line to be sure.');
  b=await box();
  ok('typing more grows it, with no inner scroll',b.h>h1&&b.sh===b.ch);
  ok('typing at the end keeps the caret above the foot bar (the box bottom is on screen)',await page.$eval('#anNote',e=>{const s=e.closest('.an-body').getBoundingClientRect();return e.getBoundingClientRect().bottom<=s.bottom+1;}));
  await page.$eval('#anNote',e=>e.blur());
  ok('not focused, with text: a solid frame you can see (Nhat: "NEED a frame"), 3:1 or more against the box',await frameOk());
  await page.$eval('.an-body',e=>{e.scrollTop=document.querySelector('#anNote').offsetTop-80;});
  await sleep(250);
  await shot('anime-words-long-390');
  await page.$eval('#anNote',e=>{e.focus();e.setSelectionRange(40,40);});
  await sleep(250);
  await shot('anime-words-edit-390');
  ok('focused: the ink frame',await page.$eval('#anNote',e=>{const c=getComputedStyle(e);return c.borderTopStyle==='solid'&&parseFloat(c.borderTopWidth)>=1&&c.borderTopColor===getComputedStyle(document.body).color;}));
  await page.$eval('#anNote',e=>e.blur());

    // The frame's contrast with the box behind it: WCAG's 3:1 for a control's edge. The border colour is composited over the background.
  async function frameOk(){return page.$eval('#anNote',async e=>{await Promise.all(e.getAnimations().map(a=>a.finished));   // a blur fades the ink frame out over .15 s
    const c=getComputedStyle(e),rgb=s=>{const f=/^color\(srgb/.test(s),m=s.replace(/^color\(srgb/,'').match(/[\d.]+/g).map(Number),k=f?255:1;return {r:m[0]*k,g:m[1]*k,b:m[2]*k,a:m.length>3?m[3]:1};};
    const bg=rgb(c.backgroundColor),bd=rgb(c.borderTopColor),mix=k=>bd[k]*bd.a+bg[k]*(1-bd.a),L=o=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;};return .2126*f(o.r)+.7152*f(o.g)+.0722*f(o.b);};
    const l1=L({r:mix('r'),g:mix('g'),b:mix('b')}),l2=L(bg),ratio=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
    return c.borderTopStyle==='solid'&&parseFloat(c.borderTopWidth)>=1&&ratio>=3;});}   // Chrome draws 1.5px as 1 device pixel at 1x
/* ---------- the same at 320 px ---------- */
  await touch(320,700);
  await sleep(300);
  b=await box();
  ok('3,000+ characters at 320 px: scrollHeight equals clientHeight',b.sh===b.ch);
  ok('320 px: no sideways scroll, the box inside the screen, font still 16 px or more',!b.side&&b.left>=0&&b.right<=320.5&&b.fs>=16);
  await touch(390,844);
  await sleep(300);

  /* ---------- save, reload, search ---------- */
  const want=await page.$eval('#anNote',e=>e.value);
  await page.click('#anSave');
  await sleep(500);
  let r=await idb('get','anime:w1');
  ok('the note saved as typed (paragraph breaks kept)',r&&r.note===want&&/\n\n/.test(r.note));
  await openShow('w1');
  ok('after a reload the note is there and the box is grown: no inner scroll',await page.$eval('#anNote',e=>e.value)===want&&(b=await box(),b.sh===b.ch));
  await page.evaluate(()=>history.back());
  await page.waitForSelector('#anQ',{timeout:8000});
  await page.type('#anQ','lamplighter tally');
  await sleep(400);
  ok('the Anime search still finds a word in the note',await page.evaluate(()=>/Harbour Lights/.test(document.body.innerText)&&!/Salt Comet/.test(document.getElementById('anList')?.innerText||document.body.innerText.split('Matches')[1]||'')));

  /* ---------- 44 px targets ---------- */
  await openShow('w2');
  b=await box();
  ok('a show with no synopsis and no link: the box still comes before Moments',b.beforeMoments);
  ok('an empty note is a 44 px target or taller, with no sideways scroll at 390',b.h>=44&&!b.side);
  await touch(320,700);await sleep(250);
  b=await box();
  ok('320 px: still 44 px or taller, no sideways scroll',b.h>=44&&!b.side);

  /* ---------- the fallback (a browser without field-sizing: iOS Safari before 26) ---------- */
  await page.evaluateOnNewDocument(()=>{const o=CSS.supports.bind(CSS);CSS.supports=(a,b)=>String(a).includes('field-sizing')?false:o(a,b);});
  await touch(390,844);
  await openShow('w1');
  b=await box();
  ok('fallback: the saved long note shows whole, scrollHeight equals clientHeight',b.sh===b.ch&&b.h>844);
  await page.$eval('#anNote',e=>{e.focus();e.setSelectionRange(e.value.length,e.value.length);});
  await page.keyboard.type('\n\nAnd a few more words on a new line.');
  const b2=await box();
  ok('fallback: typing grows it, no inner scroll',b2.h>b.h&&b2.sh===b2.ch);
  await page.$eval('#anNote',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});
  b=await box();
  ok('fallback: emptied, it is back to about three lines',Math.abs(b.h-b.lh*3)<24&&b.sh<=b.ch+1);
});
