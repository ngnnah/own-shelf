// Next and Previous between the books of a shelf that reads as a series: chapter numbers sort numerically (2 before 10),
// books without a number keep their place against the series as the shelf shows them (newest first), a shelf with
// two numbered novels keeps each apart, the links at the end of a book and the
// "Shelf · 2 of 5" line at the top, none on an ordinary shelf's top, none in Unsorted, the address bar, Back.
// Usage: node tests/browser/series.mjs [repo dir]. Screenshots: tests/browser/out/series-*.png (390 px, day and night).
import {start,enterLocalMode,addMarkdown,sleep} from './lib.mjs';

const t=await start('series',8161);
const {page,ok,must,vis,text,until}=t;
const md=title=>`# ${title}\n\n`+'Plain words for a plain chapter of a plain novel. '.repeat(12);
const toEnd=()=>page.evaluate(()=>{scrollTo(0,document.documentElement.scrollHeight);dispatchEvent(new Event('scroll'));});
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const home=async()=>{await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');};
// put the open book on a shelf through Details (the title is hidden at phone width: click it in script)
const shelve=async id=>{await page.$eval('#barTitle',e=>e.click());await page.waitForSelector('#detM:not(.hidden)');await page.select('#dShelf',id);await page.click('#dSave');await until(()=>document.querySelector('#detM').classList.contains('hidden'));};
const add=async(title,shelf)=>{await addMarkdown(t,title.replace(/\W+/g,'-')+'.md',md(title),title);if(shelf) await shelve(shelf);};
const open=async title=>{if(!(await vis('#shelf'))) await home();await page.click(`.cover[aria-label^="${title.replace(/"/g,'\\"')}"]`);await t.reader();};
const links=()=>page.$$eval('#land .seq a[data-seq]',as=>as.map(a=>a.textContent.trim().replace(/\s+/g,' ')));
const h1=()=>page.$$eval('.hero h1 .ln',ls=>ls.map(l=>l.textContent).join(' '));
const top=()=>page.$eval('.seriesline',e=>e.textContent.replace(/\s+/g,' ').trim()).catch(()=>null);
const hasSeq=()=>page.$('#land .seq').then(Boolean);
const bookParam=()=>page.evaluate(()=>new URLSearchParams(location.search).get('book'));
const idOf=title=>page.$eval(`.cover[aria-label^="${title}"]`,c=>c.dataset.open);

await t.run(async()=>{
  await enterLocalMode(t,must);
  // Fantasy holds a novel in chapters, added out of order; as a restore sets them, "Afterword" is added first and
  // "Illustrations" last, so the shelf (newest first) shows Illustrations in front and Afterword behind
  const P='Love Unseen · ';
  const titles=['Afterword',P+'1. First Meeting',P+'10. The Storm',P+'2. The Letter',P+'11. Home Again',P+'3. A Wager','Illustrations'];
  for(const x of titles) await add(x,'fantasy');
  // an ordinary shelf, no numbers; Unsorted: one numbered book
  await add('Atlas of Winds','travel');await add('Harbour Notes','travel');
  await add('Stray · 1. Alone');
  // History holds two numbered novels, added interleaved: each keeps its own order
  for(const x of ['Alice · 2. The Pool of Tears','Pride · Chapter 2: The Visit','Alice · 1. Down the Rabbit-Hole','Pride · Chapter 1: Netherfield','Pride · Chapter 3: The Ball']) await add(x,'history');
  await home();

  // the first book: no Previous. Illustrations sits in front of the chapters on the shelf, so it opens the series
  await open('Illustrations');await toEnd();
  ok('the first book has Next only',JSON.stringify(await links())==='["1. First Meeting →"]');
  ok('the top line counts it 1 of 7',(await top())==='‹Fantasy · 1 of 7›');
  // follow Next through the chapters in number order: 1, 2, 3, 10, 11, Afterword
  const seen=[];
  for(let i=0;i<6;i++){
    await toEnd();const l=await links();
    const next=l.find(x=>x.endsWith('→'));if(!next) break;
    await page.click('#land .seq a.next');await t.reader();
    seen.push(await h1());
  }
  ok('Next follows the numbers: 1, 2, 3, 10, 11 then Afterword',JSON.stringify(seen)===JSON.stringify(['Love Unseen · 1. First Meeting','Love Unseen · 2. The Letter','Love Unseen · 3. A Wager','Love Unseen · 10. The Storm','Love Unseen · 11. Home Again','Afterword'].map(s=>s.replace(/\s+/g,' '))));
  await toEnd();
  ok('the last book has Previous only, with the shared prefix dropped',JSON.stringify(await links())==='["← 11. Home Again"]');
  ok('the address bar follows the last book',!!(await bookParam()));
  // middle book: both links, shortened
  await home();await open(P+'2. The Letter');await toEnd();
  ok('a middle chapter has both links, shortened',JSON.stringify(await links())==='["← 1. First Meeting","3. A Wager →"]');
  ok('the top line shows its place with arrows',(await top())==='‹Fantasy · 3 of 7›');
  ok('the top arrows link to the same books',await page.$$eval('.seriesline a[data-seq]',as=>as.map(a=>a.getAttribute('aria-label')).join('|'))==='Previous: 1. First Meeting|Next: 3. A Wager');
  const thisId=await bookParam();
  // Next, then Back
  await page.click('#land .seq a.next');await t.reader();
  ok('Next opens that book and the address bar follows',(await h1()).includes('3. A Wager')&&(await bookParam())!==thisId&&!!(await bookParam()));
  await page.goBack();await t.reader();
  ok('Back returns to the chapter before',(await h1()).includes('2. The Letter')&&(await bookParam())===thisId);
  // the top arrow too
  await page.click('.seriesline a[aria-label^="Next"]');await t.reader();
  ok('the top › opens the next chapter',(await h1()).includes('3. A Wager'));
  ok('the top line has no sideways scroll at 390 px',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  // saved position: scroll a chapter, leave via Next, come back by Previous
  await toEnd();const y=await page.evaluate(()=>scrollY);
  await page.click('#land .seq a.next');await t.reader();
  await toEnd();await page.click('#land .seq a.prev');await t.reader();await sleep(300);
  ok('Previous reopens a chapter at its saved position (as from the shelf)',y>300&&Math.abs((await page.evaluate(()=>scrollY))-y)<60);

  // screenshots: the end of a chapter and the top, 390 px, day and night
  await open(P+'2. The Letter');
  for(const s of ['light','dark']){await scheme(s);await page.evaluate(()=>scrollTo(0,0));await sleep(150);await t.shot(`top-${s}`);await toEnd();await sleep(150);await t.shot(`end-${s}`);}
  await scheme('light');
  for(const w of [375,320]){await page.setViewport({width:w,height:844,deviceScaleFactor:2});await toEnd();await sleep(150);
    ok(`no sideways scroll at ${w} px`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
  await page.setViewport({width:390,height:844,deviceScaleFactor:2});

  // two novels on one shelf: each book reads in its own series, its words kept ("Chapter 2: …")
  await open('Pride · Chapter 2: The Visit');await toEnd();
  ok('two novels on one shelf: a Pride chapter links to Pride\'s, in number order',JSON.stringify(await links())==='["← Chapter 1: Netherfield","Chapter 3: The Ball →"]');
  ok('…and counts only Pride\'s',(await top())==='‹History · 2 of 3›');
  await open('Alice · 1. Down the Rabbit-Hole');await toEnd();
  ok('an Alice chapter links to Alice\'s',JSON.stringify(await links())==='["2. The Pool of Tears →"]');

  // an ordinary shelf: the shelf's own order (newest first), links at the end, no line at the top
  await open('Harbour Notes');await toEnd();
  ok('an ordinary shelf links in its own order: newest first, so Next is the older book',JSON.stringify(await links())==='["Atlas of Winds →"]');
  ok('an ordinary shelf has no line at the top',(await top())===null);
  // Unsorted: nothing, even a numbered book
  await open('Stray · 1. Alone');await toEnd();
  ok('Unsorted gets no links, at the end or the top',!(await hasSeq())&&(await top())===null);
});
