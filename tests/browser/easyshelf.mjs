// The shelf asks for less scrolling and fewer choices (v94): a shelf's own page has one Continue, its own, above one line of
// All shelves and the view switch, in all four views; Continue goes past a chapter read to 100% but not finished; in the
// Shelves view a series' row opens at the chapter to read next and keeps the place it is scrolled to; a search starts right
// under the search box; on a phone the bin steps aside on the way down the page and List has no Written column; the cover's
// ⋯ is clear of the title; a shelf's name row fits in every Look. Local mode; the books come from a made-up backup. Usage: node tests/browser/easyshelf.mjs [repo dir]
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,enterLocalMode} from './lib.mjs';

const t=await start('easyshelf',8820);
const {page,ok,must,until}=t;
const PHONE={width:390,height:844,deviceScaleFactor:1};
const frames=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const tap=s=>page.$eval(s,e=>e.click());
// Saga: 40 chapters, 1 to 9 finished, 10 (opened last) and 11 at 100% but not finished. Travel: plain books, one part read.
const backup=()=>page.evaluate(()=>{
  const book=(id,title,i,shelf,st={})=>{const d=finalize(mdToBlocks(`# ${title}\n\n${'Plain words for a plain test chapter on the shelf. '.repeat(8)}`),{title});d.id=id;d.added=17e11+i*6e4;d.color=i%8;
    return {meta:{id},doc:d,state:{hl:[],pos:0,maxP:0,done:[],shelf,...st}};};
  return {app:'upwind',version:1,exported:new Date().toISOString(),words:[],entries:[],shelves:[{id:'saga',name:'Lantern Tide'},{id:'travel',name:'Travel'}],books:[
    ...Array.from({length:40},(_,i)=>book('s'+(i+1),`Saga · ${i+1}. Chapter number ${i+1}`,i,'saga',i<9?{finished:true,maxP:1,opened:1e12+i}:i===9?{maxP:1,opened:1e12+99}:i===10?{maxP:1,opened:1e12+50}:{})),
    book('h','Harbour Notes',60,'travel',{maxP:1,opened:1e12+20}),
    ...Array.from({length:12},(_,i)=>book('t'+i,`Plain travel book ${String.fromCharCode(65+i)}`,70+i,'travel'))]};
});
const row=()=>page.evaluate(()=>{const b=document.querySelector('.shelf-row[data-shelf="saga"] .books'),R=b.getBoundingClientRect();
  return {x:b.scrollLeft,whole:[...b.querySelectorAll('.cover')].filter(c=>{const r=c.getBoundingClientRect();return r.left>=R.left-1&&r.right<=R.right+1;}).map(c=>c.dataset.open)};});
const away=()=>page.$eval('#bin',b=>getComputedStyle(b).pointerEvents==='none');

await t.run(async()=>{
  await page.setViewport(PHONE);
  await enterLocalMode(t,must);
  const file=join(t.tmp,'easyshelf-backup.json');writeFileSync(file,JSON.stringify(await backup()));
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(file);
  await until(()=>/^Restored/.test(document.querySelector('#toast').textContent));
  await tap('#setM [data-cancel]');await until(()=>document.querySelector('#setM').classList.contains('hidden'));
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('.shelf-row[data-shelf="saga"] .cover');await frames();

  const cont=await page.$eval('#contWrap .cont',e=>({id:e.dataset.open,l:e.getAttribute('aria-label')}));
  ok('Continue goes past chapters 10 and 11, both at 100%, to chapter 12',cont.id==='s12'&&/12\. Chapter number 12, unread/.test(cont.l));
  let r=await row();
  ok('the series\' row opens at chapter 12',r.whole[0]==='s12'&&r.x>0);
  ok('with the edge of chapter 11 showing before it',await page.evaluate(()=>{const b=document.querySelector('.shelf-row[data-shelf="saga"] .books');return b.querySelector('[data-open="s11"]').closest('.book').getBoundingClientRect().right>b.getBoundingClientRect().left+4;}));
  ok('a shelf without a series opens at its first book',await page.$eval('.shelf-row[data-shelf="travel"] .books',b=>b.scrollLeft)<10);
  await page.$eval('.shelf-row[data-shelf="saga"] .books',b=>{b.scrollLeft=0;});await frames();
  r=await row();ok('the finished chapters are a swipe back',r.whole[0]==='s1');
  await tap('#segView [data-v="list"]');await page.waitForSelector('#shelfBody tbody tr');
  ok('List on a phone has no Written column',await page.$$eval('#shelfBody .c-written',c=>c.length>0&&c.every(x=>!x.offsetParent)));
  await tap('#segView [data-v="shelves"]');await page.waitForSelector('.shelf-row[data-shelf="saga"] .cover');await frames();
  ok('a row keeps the place it was scrolled to',(await row()).x<10);
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('.shelf-row[data-shelf="saga"] .cover');await frames();

  ok('the ⋯ of a cover is clear of its title and author',await page.$$eval('#shelfBody .book',bs=>bs.every(b=>{const m=b.querySelector('.c-more').getBoundingClientRect();
    return [...b.querySelectorAll('.c-t,.c-a')].every(e=>e.getBoundingClientRect().bottom<=m.top+1);})));

  // a series shelf's name row in each Look (v96): the count and Contents are never broken, the name never inside a word
  for(const look of ['classic','leather','ukiyoe','scroll','lotus','river']){
    await page.evaluate(l=>{const k='upwind:prefs',o=JSON.parse(localStorage.getItem(k)||'{}');o.look=l;localStorage.setItem(k,JSON.stringify(o));},look);
    await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('.shelf-row[data-shelf="saga"] .cover');
    for(const w of [390,320]){
      await page.setViewport({...PHONE,width:w});await frames();
      ok(`${look}, ${w} px: no word of a series shelf's name, count or Contents is broken, no sideways scroll`,await page.evaluate(()=>{
        const l=document.querySelector('.shelf-row[data-shelf="saga"] .shelf-label'),w=document.createTreeWalker(l,NodeFilter.SHOW_TEXT),r=document.createRange();let whole=true,n;
        while((n=w.nextNode())) for(const m of n.data.matchAll(/\S+/g)){r.setStart(n,m.index);r.setEnd(n,m.index+m[0].length);whole=whole&&new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size===1;}
        return whole&&document.documentElement.scrollWidth<=innerWidth;}));
    }
    await page.setViewport(PHONE);
  }

  // the bin
  ok('the bin shows at the top of the page',!(await away()));
  const scroll=async y=>{await page.evaluate(y=>scrollTo(0,y),y);await frames();await frames();};
  await tap('#segView [data-v="list"]');await page.waitForSelector('#shelfBody tbody tr');
  await scroll(600);ok('it steps aside on the way down',await away());
  await scroll(560);ok('and returns on the way up',!(await away()));
  await scroll(900);ok('down again: aside',await away());
  await page.evaluate(()=>document.body.classList.add('drag-book'));ok('a book being dragged brings it back',!(await away()));await page.evaluate(()=>document.body.classList.remove('drag-book'));
  await page.setViewport({...PHONE,width:1280});await frames();ok('on a wide screen it stays',!(await away()));await page.setViewport(PHONE);
  await scroll(0);await tap('#segView [data-v="shelves"]');

  // searching
  await page.type('#q','harbour');await page.waitForSelector('#shelfBody .lib-sum');await until(()=>document.querySelector('#shelfBody .lib-r'));
  ok('searching: the title block is out of the way, the results start in the top third',await page.evaluate(()=>!document.querySelector('.sh-hero').offsetParent&&document.querySelector('#shelfBody .lib-r').getBoundingClientRect().top<innerHeight/3));
  await page.$eval('#q',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});await until(()=>document.querySelector('.sh-hero').offsetParent);
  ok('the search cleared: the title block is back',true);

  // a shelf's own page
  await page.goto(t.base+'?shelf=saga',{waitUntil:'networkidle0'});await page.waitForSelector('#shelfBody .ct-go');
  for(const w of [390,320]){
    await page.setViewport({...PHONE,width:w});
    for(const m of ['contents','grid','recent','covers']){
      await tap(`#shelfBody [data-so="${m}"]`);await frames();
      const s=await page.evaluate(()=>{const R=s=>document.querySelector(s).getBoundingClientRect(),go=document.querySelectorAll('#shelfBody .ct-go');
        return {n:go.length,id:go[0]&&go[0].dataset.open,above:R('#shelfBody .ct-go').bottom<=R('.so-top').top,line:Math.abs(R('.so-back').top+R('.so-back').height/2-R('.so-seg').top-R('.so-seg').height/2)<3,
          main:!!document.querySelector('#contWrap').offsetParent,motto:!!document.querySelector('.sh-motto').offsetParent,score:R('.so-score').height,side:document.documentElement.scrollWidth<=innerWidth};});
      ok(`${w} px, ${m}: one Continue, at the top, for chapter 12; no motto; the score in one row; no sideways scroll`,s.n===1&&s.id==='s12'&&s.above&&!s.main&&!s.motto&&s.score<=48&&s.side);
      if(w===390) ok(`${w} px, ${m}: All shelves and the view switch share a line`,s.line);
    }
  }
  await page.setViewport(PHONE);
  await page.goto(t.base+'?shelf=travel',{waitUntil:'networkidle0'});await page.waitForSelector('#shelfBody .ct-go');
  ok('a book in no series, read to 100%, is still what Continue offers',await page.$eval('#shelfBody .ct-go',e=>e.dataset.open)==='h');
});
