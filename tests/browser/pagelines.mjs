// A manga page's own lines as text (blocks with ids like "t011-2" right after its picture; pagesOf in parse.js): they read below the
// picture, on its page, reached by scrolling down, and count neither as a page nor as a lesson. Highlights, bookmarks, swipes, the corner
// swipe, pinch zoom, the Down key, a laptop's wheel; a place saved when the lines were a page of their own opens at the right page.
// All text and pictures here are made up.
// Usage: node tests/browser/pagelines.mjs [repo dir]
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('pagelines',8851);
const {ok,must,until}=t;
const page=t.page;

const draw=n=>page.evaluate(n=>{const c=document.createElement('canvas');c.width=390;c.height=585;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,390,585);g.fillStyle='#222';g.font='bold 200px sans-serif';g.textAlign='center';g.fillText(String(n),195,360);return c.toDataURL('image/png');},n);
const book=(id,title,blocks,more={})=>({meta:{id},doc:{id,title,author:'',written:'',source:'',words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',blocks:blocks.map((b,i)=>({id:'b'+i,sec:0,...b})),...more},state:{hl:[],pos:0,maxP:0,done:[]}});
const pics=[];for(let i=1;i<=5;i++) pics.push({t:'img',src:await draw(i)});
const books=[
  // the chapter with page text: Japanese picture, its lines (ids t<scan page>-<line>), the English picture, its lesson
  book('lines','Robot Lines',[pics[0],{t:'p',id:'t009-1',text:'{犬|いぬ}がいる！'},{t:'p',id:'t009-2',text:'ほんとだ'},pics[1],{t:'h',level:3,text:'On this page'},{t:'p',les:'jp',text:'いるよ'},{t:'p',les:'mean',text:'It is there.'},
    pics[2],...Array.from({length:12},(_,i)=>({t:'p',id:`t010-${i+1}`,text:`{空|そら}は{青|あお}い、${i+1}。`})),pics[3],{t:'h',level:3,text:'On this page'},{t:'p',les:'jp',text:'あおい'},{t:'p',les:'mean',text:'blue'},pics[4]],{layout:'pages'})];
writeFileSync(join(t.tmp,'lines.json'),JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),books}));

const rec=key=>page.evaluate(key=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(key);g.onsuccess=()=>{r.result.close();res(g.result);};};}),key);
const openBook=async title=>{await page.click(`.cover[aria-label^="${title}"]`);await t.reader();};
const counter=()=>page.evaluate(()=>document.querySelector('#barTitle small').textContent);
const at=s=>until(s=>document.querySelector('#barTitle small').textContent===s,s);
const tap=async(fx,y=430)=>{await sleep(450);await page.touchscreen.tap(Math.round(fx*page.viewport().width),y);};
const swipe=async(dx,y=430)=>{const x0=dx>0?60:330;await page.touchscreen.touchStart(x0,y);for(let i=1;i<=10;i++){await page.touchscreen.touchMove(x0+dx*i/10,y);await sleep(8);}await page.touchscreen.touchEnd();};
const toShelf=async()=>{await page.click('#pmShelf');await page.waitForSelector('#shelf:not(.hidden)');};
const press=async s=>{await page.$eval(s,e=>e.scrollIntoView({block:'center'}));await sleep(150);await page.click(s);};

await t.run(async()=>{
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await enterLocalMode(t,must);
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.tmp,'lines.json'));
  await until(()=>/Restored|Added/i.test(document.querySelector('#toast').textContent));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.cover[aria-label^="Robot Lines"]');

  // ---- a page's own lines are below its picture, on one screen that scrolls; they are no lesson and no page
  const D=i=>`#pager .pgs[data-i="${i}"]`,top=i=>page.$eval(D(i),s=>s.scrollTop),state=()=>rec('state:lines');
  const drag=async(x,y0,y1)=>{await page.touchscreen.touchStart(x,y0);for(let i=1;i<=12;i++){await page.touchscreen.touchMove(x,y0+(y1-y0)*i/12);await sleep(16);}await page.touchscreen.touchEnd();};
  const moved=i=>until(s=>document.querySelector(s).scrollTop>40,D(i));
  await openBook('Robot Lines');
  ok('page text adds no page: "1 / 7"',(await counter())==='1 / 7'&&await page.$$eval('#pager .pgs.duo',l=>l.length===2));
  const box=()=>page.$eval(D(0),s=>{const im=s.querySelector('img').getBoundingClientRect(),t=s.querySelector('.pgtext .hp').getBoundingClientRect();return {w:im.width,h:im.height,top:im.top,bottom:im.bottom,text:t.top,left:t.left,rt:!!s.querySelector('.pgtext rt')};});
  await until(s=>Math.abs(document.querySelector(s+' .pgpic').getBoundingClientRect().height-44-585)<2,D(0));
  const b0=await box();
  ok('on a phone the picture is as wide as the screen, the lines right below it, with furigana, on the same screen',Math.round(b0.w)===390&&Math.abs(b0.h-585)<2&&b0.text>=b0.bottom&&b0.text<b0.bottom+40&&b0.text<844&&b0.left<40&&b0.rt);
  await t.shot('lines-390');
  await swipe(250);await at('2 / 7');await sleep(150);await tap(.1);await at('3 / 7');
  ok('only lessons are counted',(await page.$eval(D(2)+' .lhead b',b=>b.textContent))==='Lesson 1 of 2');
  await press(D(2)+' [data-lgo]');ok('Next lesson goes to the next lesson',await at('6 / 7'));
  await sleep(300);await swipe(-250);await at('5 / 7');await sleep(300);await swipe(-250);await at('4 / 7');await sleep(300);
  await drag(200,700,250);
  ok('a drag up scrolls to the lines, and the page stays',await moved(3)&&(await counter())==='4 / 7');
  ok('scrolled down, the corner swipe is away',await until(()=>document.querySelector('#pgCorner').hidden));
  await sleep(400);await t.shot('lines-scrolled-390');
  await page.evaluate(()=>{const el=document.querySelector('#pager [data-pid="t010-2"]'),r=document.createRange();r.setStart(el.lastChild,0);r.setEnd(el.lastChild,3);getSelection().removeAllRanges();getSelection().addRange(r);});
  await until(()=>!document.querySelector('#tool').classList.contains('hidden'));await page.click('#tool .sw[data-c="sky"]');
  ok('a line is highlighted under its own id',await until(()=>!!document.querySelector('#pager .pgtext mark.hl'))&&(await state()).hl[0].segs[0].pid==='t010-2');
  await page.evaluate(()=>getSelection().removeAllRanges());await sleep(500);
  await swipe(250,500);ok('a swipe that starts on the lines turns the page',await at('5 / 7'));
  await sleep(300);await swipe(-250);await at('4 / 7');
  ok('a page come back to is at its top, the corner swipe is back',(await top(3))===0&&!(await page.$eval('#pgCorner',c=>c.hidden)));
  await page.keyboard.press('ArrowDown');ok('the Down key scrolls to the lines',await moved(3)&&(await counter())==='4 / 7');
  const cdp=await page.createCDPSession();await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
  if(await until(()=>document.querySelector('#pager').classList.contains('zoomed'))) ok('zoomed in, the page itself does not scroll',await page.$eval(D(3),s=>getComputedStyle(s).overflowY==='hidden'));
  else ok('zoomed in, the page itself does not scroll',false);
  await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});await until(()=>!document.querySelector('#pager').classList.contains('zoomed'));
  // the place is saved as it was counted when the lines were a page of their own, so one saved then still opens right
  await until(()=>true);ok('the place saved counts as before (the 4th page, the 5th then)',await (async()=>{for(let i=0;i<40;i++){if((await state()).pg===4) return true;await sleep(100);}return false;})());
  const setState=f=>page.evaluate(f=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const s=r.result.transaction('kv','readwrite').objectStore('kv'),g=s.get('state:lines');g.onsuccess=()=>{const p=s.put({...g.result,...f},'state:lines');p.onsuccess=()=>{r.result.close();res();};};};}),f);
  await toShelf();await sleep(600);
  for(const [pg,want] of [[5,'4 / 7'],[1,'1 / 7'],[7,'6 / 7'],[8,'7 / 7']]){
    await setState({pg});await openBook('Robot Lines');
    ok(`a place saved by the version before, page ${pg+1} of 9, opens at ${want}`,await at(want));await toShelf();await sleep(600);
  }
  // a bookmark made on a page of text by the version before
  await setState({pg:0,bm:[{id:'bold',pid:'t010-9',at:1}]});await openBook('Robot Lines');
  ok('its page shows the ribbon',await until(s=>document.querySelector(s).classList.contains('bmk'),D(3)));
  await page.evaluate(()=>{document.querySelector('#bToc').click();});await page.waitForSelector('#toc.open [data-bmgo="bold"]');
  await page.$eval('#toc [data-bmgo="bold"]',b=>b.click());
  ok('an old bookmark on a line opens its page at the line',await at('4 / 7')&&await until(()=>{const r=document.querySelector('#pager [data-pid="t010-9"]').getBoundingClientRect();return r.top>0&&r.bottom<innerHeight;}));
  await sleep(600);await page.setViewport({width:1280,height:800});await t.reader();await at('4 / 7');await until(s=>!!document.querySelector(s+' img'),D(3)); // a change to a laptop loads the page again
  await page.$eval(D(3),s=>{s.scrollTop=0;});
  ok('on a laptop the picture keeps the full height, the lines below',await page.$eval(D(3),s=>{const im=s.querySelector('img').getBoundingClientRect();return Math.abs(im.height-800)<2&&Math.abs(im.top)<2&&s.scrollHeight>900;}));
  await page.mouse.move(640,400);await page.mouse.wheel({deltaY:500});
  ok('the wheel scrolls to the lines',await moved(3)&&(await counter())==='4 / 7');await sleep(300);await t.shot('lines-1280');
});
