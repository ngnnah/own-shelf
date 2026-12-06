// Getting out of a search: the shelf's search box replaces the shelf with its results, so the page needs ways back.
// Covers: the brand as a link home (address, name, focus; it clears a search and leaves a shelf's own page), the clear
// button in the box (only with text, a 44 px target, brings the shelf back at its old scroll), Escape, a reload starting
// empty, Back clearing the search (one history entry however much is typed; a book opened from the results returns to them),
// no sideways scroll at 390, 375 and 320 px in every Look, day and night. Usage: node tests/browser/searchexit.mjs [repo dir].
// Screenshots go to tests/browser/out/searchexit/ (or to $SHOTS_DIR).
import {start,enterLocalMode,addMarkdown,sleep} from './lib.mjs';
import {mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const t=await start('searchexit',8198);
const {page,ok,must,vis,until}=t;
const shots=process.env.SHOTS_DIR||join(dirname(fileURLToPath(import.meta.url)),'out','searchexit');mkdirSync(shots,{recursive:true});
const view=(w,h=844)=>page.setViewport({width:w,height:h,deviceScaleFactor:2});
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,300)))));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const md=title=>`# ${title}\n\n`+'Plain words for a plain chapter of a plain novel. '.repeat(12);
const onShelf=()=>until(()=>!document.querySelector('#shelf').classList.contains('hidden'));
const box=()=>page.$eval('#q',e=>e.value);
const clearVis=()=>vis('#qClear');
const results=()=>page.$('#shelfBody .lib-list').then(Boolean);
const ctrlShown=()=>vis('#ctrl');
const search=()=>page.evaluate(()=>location.search);
const hist=()=>page.evaluate(()=>({n:history.length,own:history.state&&history.state.own}));
// type into the box as a person does, and wait for the results (or "nothing matches") to be drawn
const type=async s=>{await page.click('#q');await page.keyboard.type(s);await until(()=>!!document.querySelector('#shelfBody .lib-sum, #shelfBody .empty'));await frames();};
const noText=async()=>{await page.$eval('#q',e=>{e.value='';});};
const noSideways=async label=>{const o=await page.evaluate(()=>({d:document.documentElement.scrollWidth-innerWidth,b:document.body.scrollWidth-innerWidth}));ok(`no sideways scroll ${label}`,o.d<=0&&o.b<=0);};
const shot=async(name,o={})=>{await sleep(250);await page.screenshot({path:join(shots,name+'.png'),...o});};

await t.run(async()=>{
  await scheme('light');
  await enterLocalMode(t,must);
  await addMarkdown(t,'a.md',md('Salt and Sails'),'Salt and Sails');
  await addMarkdown(t,'b.md',md('Harbour Notes'),'Harbour Notes');
  await page.click('#bHome');await onShelf();await frames();

  /* ---------- the brand ---------- */
  const b=await page.$eval('#brandHome',e=>({tag:e.tagName,href:e.getAttribute('href'),label:e.getAttribute('aria-label'),abs:e.href}));
  ok('the brand is a link named "own-shelf, home" to the app\'s root',b.tag==='A'&&b.label==='own-shelf, home'&&new URL(b.abs).pathname===new URL(t.base).pathname&&!new URL(b.abs).search);
  await page.focus('#brandHome');
  ok('the brand takes keyboard focus',await page.evaluate(()=>document.activeElement.id==='brandHome'));
  ok('the box starts empty with no × and autocomplete off',(await box())===''&&!(await clearVis())&&(await page.$eval('#q',e=>e.autocomplete))==='off');
  ok('the brand\'s mark keeps its place: the link adds no underline or colour of its own',await page.$eval('#brandHome',e=>{const s=getComputedStyle(e);return s.textDecorationLine==='none'&&s.display==='flex';}));

  /* ---------- the × ---------- */
  await page.evaluate(()=>{document.body.style.minHeight='3000px';});
  const h0=await hist();
  await page.focus('#q');await page.evaluate(()=>scrollTo(0,200));await frames();
  await page.keyboard.type('salt');await until(()=>!!document.querySelector('#shelfBody .lib-sum, #shelfBody .empty'));await frames();
  ok('typing shows results in place of the shelf, and the ×',(await results())&&!(await ctrlShown())&&(await clearVis()));
  const r=await page.$eval('#qClear',e=>{const x=e.getBoundingClientRect(),q=document.querySelector('#q').getBoundingClientRect();return {w:x.width,h:x.height,inside:x.right<=q.right+1&&x.right>=q.right-1};});
  ok('the × is at least 44 px square, at the box\'s right end',r.w>=44&&r.h>=44&&r.inside);
  const h1=await hist();
  ok('a search pushes its own history entry (the length can stay put when it cuts off forward entries)',h0.own!=='search'&&h1.own==='search');
  await page.keyboard.type('x');await frames();await page.keyboard.press('Backspace');await frames();
  ok('typing on adds no entry',(await hist()).n===h1.n);
  await page.evaluate(()=>scrollTo(0,0));await frames();
  await page.click('#qClear');
  ok('× empties the box and hides itself',(await box())===''&&!(await clearVis()));
  ok('× brings the shelf back: controls, no results',(await ctrlShown())&&!(await results()));
  ok('× returns to the scroll from before the search',await until(()=>Math.abs(scrollY-200)<=2));
  ok('× keeps the box focused for typing again',await page.evaluate(()=>document.activeElement.id==='q'));
  ok('× drops the search\'s history entry',await until(()=>history.state?.own!=='search'));
  await sleep(200);
  ok('the entry is gone: history is no longer than with it',(await hist()).n<=h1.n);
  await page.evaluate(()=>{document.body.style.minHeight='';scrollTo(0,0);});

  // a finger's tap ends the search: the box blurs (the keyboard drops); a click with no touch keeps it focused (above)
  await type('salt');
  await page.$eval('#qClear',e=>e.dispatchEvent(new PointerEvent('click',{pointerType:'touch',bubbles:true,cancelable:true})));
  ok('a touch tap on × clears the box and blurs it',(await box())===''&&(await ctrlShown())&&await page.evaluate(()=>document.activeElement.id!=='q'));

  /* ---------- Escape ---------- */
  await type('harbour');
  ok('a second search shows its results',(await results())&&(await clearVis()));
  await page.keyboard.press('Escape');
  ok('Escape in the box clears it and shows the shelf',(await box())===''&&!(await clearVis())&&(await ctrlShown())&&!(await results()));
  await page.keyboard.press('Escape'); // nothing to clear now: nothing breaks
  ok('Escape on an empty box does nothing',(await ctrlShown()));
  await page.$eval('#q',e=>e.blur());

  /* ---------- the brand clears a search ---------- */
  await type('salt');
  await page.evaluate(()=>scrollTo(0,0));
  await page.click('#brandHome');
  ok('the brand clears the box and the results',(await box())===''&&!(await results())&&(await ctrlShown())&&!(await clearVis()));
  ok('the address stays at the root and the entry is not marked as a search',(await search())===''&&(await hist()).own!=='search');
  await page.goBack().catch(()=>{});await onShelf();
  ok('after the brand, Back does not return to a search',(await box())==='');
  await page.goForward().catch(()=>{});await onShelf();

  /* ---------- the brand leaves a shelf's own page ---------- */
  await page.goto(t.base+'?shelf=travel',{waitUntil:'networkidle0'});await onShelf();
  ok('?shelf= shows one shelf alone',(await page.$$('#shelfBody .shelf-row')).length===1&&(await search())==='?shelf=travel');
  await page.click('#brandHome');await until(()=>document.querySelectorAll('#shelfBody .shelf-row').length>1||document.querySelector('#shelfBody .books'));
  ok('the brand leaves it for the whole shelf at the root address',(await search())===''&&(await page.$$('#shelfBody .shelf-row')).length>1);
  await page.goBack();await until(()=>new URLSearchParams(location.search).get('shelf')==='travel');await until(()=>document.querySelectorAll('#shelfBody .shelf-row').length===1);
  ok('Back from there returns to the shelf\'s page',(await search())==='?shelf=travel');
  await type('salt');
  ok('a search on the shelf\'s page shows results',(await results()));
  await page.click('#brandHome');await until(()=>document.querySelectorAll('#shelfBody .shelf-row').length>1);
  ok('the brand clears the search and leaves the shelf\'s page in one tap',(await box())===''&&(await search())===''&&(await page.$$('#shelfBody .shelf-row')).length>1&&!(await results()));

  /* ---------- Back leaves the search ---------- */
  await page.goto(t.base,{waitUntil:'networkidle0'});await onShelf();
  const url0=page.url();
  await page.evaluate(()=>{document.body.style.minHeight='3000px';scrollTo(0,150);});await frames();
  await page.focus('#q');await page.evaluate(()=>scrollTo(0,150));await frames();
  await page.keyboard.type('salt');await until(()=>!!document.querySelector('#shelfBody .lib-sum, #shelfBody .empty'));await frames();
  await page.goBack();
  ok('Back clears the search and stays in the app',await until(()=>document.querySelector('#q').value===''&&!document.querySelector('#shelfBody .lib-list'))&&page.url()===url0&&(await vis('#shelf')));
  ok('Back shows the shelf again at its old scroll',(await ctrlShown())&&await until(()=>Math.abs(scrollY-150)<=2));
  await page.evaluate(()=>{document.body.style.minHeight='';});
  // a book opened from the results: Back returns to them, one more clears them
  await type('harbour');
  await page.click('#shelfBody .lib-list [data-at], #shelfBody .lib-list [data-open]');await t.reader();
  await page.goBack();await onShelf();
  ok('Back from a book opened from the results shows the results again',await until(()=>!!document.querySelector('#shelfBody .lib-list'))&&(await box())==='harbour');
  await page.goBack();
  ok('one more Back clears them',await until(()=>document.querySelector('#q').value===''&&!document.querySelector('#shelfBody .lib-list'))&&(await vis('#shelf')));

  /* ---------- a reload starts empty ---------- */
  await type('salt');
  await page.reload({waitUntil:'networkidle0'});await onShelf();
  ok('a reload starts with an empty box, the shelf and no ×',(await box())===''&&(await ctrlShown())&&!(await clearVis())&&!(await results()));
  ok('the reloaded page does not keep the search entry',(await hist()).own!=='search');

  /* ---------- every Look, day and night: no sideways scroll with results and the × showing ---------- */
  const looks=['classic','leather','ukiyoe','scroll','lotus','river'];
  for(const look of looks) for(const night of [false,true]){
    await scheme(night?'dark':'light');await setPrefs({look,theme:night?'dark':'light'});
    await view(390);
    await page.reload({waitUntil:'networkidle0'});await onShelf();await frames();
    const label=`${look} ${night?'night':'day'}`;
    await type('salt');
    ok(`${label}: results and × show`,(await results())&&(await clearVis()));
    for(const w of [390,375,320]){
      await view(w);await frames();
      await noSideways(`in ${label} at ${w} px, searching`);
      const fit=await page.evaluate(()=>{const x=document.querySelector('#qClear').getBoundingClientRect(),w=innerWidth;return x.left>=0&&x.right<=w;});
      ok(`${label} at ${w} px: the × sits inside the page`,fit);
      if(look==='leather'&&!night&&w===320) await shot('header-320-day-results',{clip:{x:0,y:0,width:320,height:300}});
    }
    await view(390);await frames();
    if(look==='leather'&&!night) await shot('phone-390-day-results',{clip:{x:0,y:0,width:390,height:520}});
    if(look==='leather'&&night) await shot('phone-390-night-results',{clip:{x:0,y:0,width:390,height:520}});
    if(look==='leather'&&!night){await view(1280,800);await frames();await shot('desktop-1280-results',{clip:{x:0,y:0,width:1280,height:520}});await view(390);}
    await page.click('#qClear');
    for(const w of [375,320]){
      await view(w);await frames();await noSideways(`in ${label} at ${w} px, the shelf`);
      if(look==='leather'&&night&&w===320) await shot('header-320-night',{clip:{x:0,y:0,width:320,height:260}});
      if(look==='leather'&&!night&&w===320) await shot('header-320-day',{clip:{x:0,y:0,width:320,height:260}});
    }
    await view(390);
  }
});
