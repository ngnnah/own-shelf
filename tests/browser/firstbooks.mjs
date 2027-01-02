// The shelf opens with books on screen (v87): in every Look, with Continue and a full Read lately above them, the first
// shelf's name and the top of its first cover show without scrolling at 390 x 664 (an iPhone in Safari, its bars shown)
// and 1280 x 720; at 375 x 553 (a small iPhone) the shelf's name does. Nothing in the header overlaps or is lost, and the
// controls fit at 320 px with Newest first among them. Usage: node tests/browser/firstbooks.mjs [repo dir]
import {start,enterLocalMode,addMarkdown} from './lib.mjs';

const t=await start('firstbooks',8800);
const {page,ok,must,until}=t;
const home=async()=>{await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');};
const frames=()=>page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const size=async(width,height)=>{await page.setViewport({width,height,deviceScaleFactor:1});await frames();};
// from the top of the page (a reload into another Look can nudge it by the 4 px its bar differs: scroll anchoring),
// how far the first shelf's name (whole) and the first cover (its top) are above the window's bottom edge
const room=()=>page.evaluate(()=>(scrollTo(0,0),{label:innerHeight-document.querySelector('.shelf-label').getBoundingClientRect().bottom,book:innerHeight-document.querySelector('#shelfBody .book').getBoundingClientRect().top}));
const header=()=>page.evaluate(()=>{
  const R=s=>document.querySelector(s).getBoundingClientRect(),all=['#shH1','.sh-motto','#stats'].map(R);
  const apart=all.every((a,i)=>all.every((b,j)=>i>=j||a.right<=b.left+.5||b.right<=a.left+.5||a.bottom<=b.top+2||b.bottom<=a.top+2));
  return {h:R('.sh-hero').height,apart,shown:all.every(r=>r.width>20&&r.height>10&&r.right<=innerWidth)};
});

await t.run(async()=>{
  await enterLocalMode(t,must);
  for(const [i,title] of ['Harbour Lights','Orchard Letters','Quiet Harbours'].entries()){
    await addMarkdown(t,`${i}.md`,`# ${title}\n\nBy Ines Calder\n\n`+('Plain words for a plain test book on the shelf. '.repeat(20)+'\n\n').repeat(20),title);
    if(i===2){ // read part of the last, for Continue
      await page.evaluate(()=>scrollTo(0,document.body.scrollHeight*.4));
      await until(()=>scrollY>100);await frames();
    }
    await home();
  }
  await until(()=>document.querySelector('#contWrap .cont'));
  must('Continue and three rows of Read lately are above the shelves',(await page.$$('#contWrap .cont')).length===1&&(await page.$$('.rc-main[open] .ct-row')).length===3);

  for(const look of ['classic','leather','ukiyoe','scroll','lotus','river']){
    await page.evaluate(l=>{const k='upwind:prefs',o=JSON.parse(localStorage.getItem(k)||'{}');o.look=l;localStorage.setItem(k,JSON.stringify(o));},look);
    await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden)');await page.waitForSelector('#shelfBody .book');
    await size(390,664);
    let r=await room(),h=await header();
    ok(`${look}, 390 x 664: the first covers show without scrolling`,r.label>0&&r.book>=40);
    ok(`${look}, 390 x 664: the header is at most 60 px, its name, counts and motto whole and apart`,h.h<=60&&h.apart&&h.shown);
    await t.shot(`${look}-390`);
    await size(375,553);r=await room();
    ok(`${look}, 375 x 553: the first shelf's name shows without scrolling`,r.label>0);
    await size(1280,720);r=await room();h=await header();
    ok(`${look}, 1280 x 720: most of the first covers show without scrolling`,r.book>=150);
    ok(`${look}, 1280 x 720: the header is one line`,h.h<=45&&h.apart&&h.shown);
  }

  await page.$eval('#shNewest',b=>b.classList.remove('hidden')); // as when the shelves are out of order: a third tool
  for(const w of [390,375,320]){
    await size(w,664);
    ok(`${w} px: no sideways scroll, every control on screen with Newest first shown`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('#ctrl button')].filter(b=>b.offsetParent).every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})));
  }
  ok('the labels hidden on a phone are still there for screen readers',await page.$$eval('#ctrl>div>span',s=>s.map(x=>x.textContent+' '+getComputedStyle(x).display).join('|'))==='Arrange by block|View block');
});
