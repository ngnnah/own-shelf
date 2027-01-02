// Restoring a backup shows its progress: one line in Settings (and the same text in the toast while Settings is closed) that
// says what is happening and how far ("Restoring 12 of 48 · title") with a thin bar, advancing per book; the summary at the
// end (added, already here); a second file picked during a restore waiting its turn ("next: <file>") and a summary of the
// whole run; a book that breaks the restore midway (the line says where it stopped and how many came in first, and those
// show on the shelf); no sideways scroll at 390 px. Backups are made up here, books of canvas-drawn pages, as pager.mjs does.
// Usage: node tests/browser/restoreprogress.mjs [repo dir]
// Screenshots: out/restoreprogress-*.png, and restore-progress-*.png in $SHOTS_DIR when it is set.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('restoreprogress',8216);
const {ok,must,vis,text,until}=t;
const page=t.page;
const draw=n=>page.evaluate(n=>{const c=document.createElement('canvas');c.width=520;c.height=780;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,520,780);
  g.fillStyle=['#3E7CC9','#2FBF8A','#F2668A'][n%3];g.fillRect(40,50,440,260);g.fillStyle='#222';g.font='bold 200px sans-serif';g.textAlign='center';g.fillText(String(n),260,600);
  for(let i=0;i<3000;i++){g.fillStyle=`hsl(${(i*37)%360} 40% ${40+i%50}%)`;g.fillRect((i*131)%520,(i*71)%780,6,6);} // noise, so each page is a real weight
  return c.toDataURL('image/png');},n);
const imgs=[await draw(1),await draw(2),await draw(3)];
const doc=(id,title)=>({id,title,author:'',written:'',source:'',words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',
  blocks:imgs.map((src,i)=>({id:'b'+i,sec:0,t:'img',src}))});
const book=(id,title)=>({meta:{id},doc:doc(id,title),state:{hl:[],pos:0,maxP:0,done:[]}});
const backup=(name,books)=>{const f=join(t.tmp,name);writeFileSync(f,JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),books}));return f;};
const A=backup('series-one.json',Array.from({length:12},(_,i)=>book('a'+i,`The Fable · ${i+1}. Chapter`)));
const B=backup('series-two.json',Array.from({length:6},(_,i)=>book('b'+i,`Tide Atlas · ${i+1}. Chapter`)));
const broken=book('c2','Broken Book');delete broken.doc.sections;
const C=backup('series-three.json',[book('c0','Salt Road · 1. Chapter'),book('c1','Salt Road · 2. Chapter'),broken,book('c3','Salt Road · 4. Chapter')]);

const shots=process.env.SHOTS_DIR;
const shot=async(label)=>{await page.evaluate(()=>{const l=document.querySelector('#rsLine');if(l.offsetParent) l.scrollIntoView({block:'center'});});await sleep(250);await t.shot(label);if(shots) await page.screenshot({path:join(shots,`restore-progress-${label}.png`)});};
const line=()=>page.$eval('#rsLine',e=>e.classList.contains('hidden')?'':e.textContent).catch(()=>'');
const bar=()=>page.$eval('#rsBar',e=>e.classList.contains('hidden')||getComputedStyle(e).display==='none'?-1:Math.round(parseFloat(e.firstChild.style.width)||0));
const toast=()=>text('#toast');
const toastOn=()=>page.$eval('#toast',e=>e.classList.contains('on'));
const sideways=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
const pick=async f=>(await page.$('#restoreFile')).uploadFile(...(Array.isArray(f)?f:[f]));
// every text the line shows, in order, and a switch that holds the page's 0 ms timers (the restore's paint breaks) while on
await page.evaluateOnNewDocument(()=>{
  window.__seen=[];window.__held=[];window.__hold=false;
  const st=window.setTimeout;
  window.setTimeout=function(f,d,...a){if(window.__hold&&d===0&&/Restoring \d+ of/.test(document.querySelector('#rsTxt')?.textContent||'')){window.__held.push(()=>f(...a));return 0;}return st.call(window,f,d,...a);};
  window.__release=()=>{window.__hold=false;const l=window.__held;window.__held=[];l.forEach(f=>f());};
  addEventListener('DOMContentLoaded',()=>{if(!document.querySelector('#rsTxt')) return;new MutationObserver(()=>{const x=document.querySelector('#rsTxt');if(x&&x.textContent&&window.__seen.at(-1)!==x.textContent) window.__seen.push(x.textContent);})
    .observe(document.querySelector('#rsTxt'),{childList:true,characterData:true,subtree:true});});
});
const seen=()=>page.evaluate(()=>window.__seen);
// Settings may still be open after a restore that stopped; a tap on the gear beside the short dialog would close it
const openSet=async()=>{if(!(await vis('#setM'))) await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');};
const doneBooks=()=>page.$$eval('.cover',c=>c.length);

await t.run(async()=>{
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await enterLocalMode(t,must);
  await openSet();

  // ---- one file, run free: the line advances book by book
  ok('before any restore the line is not there',(await line())==='');
  await pick(A);
  await until(()=>/added/.test(document.querySelector('#toast').textContent)||/Restored/.test(document.querySelector('#toast').textContent));
  const s1=await seen(),steps=s1.filter(x=>/Restoring \d+ of 12 · /.test(x));
  ok('the line names the file being read, with its size',s1.some(x=>/^Loading series-one\.json \(\d/.test(x)));
  ok('it says "Restoring k of 12 · title" and advances through every book',steps.length===12&&steps[0].startsWith('Restoring 1 of 12 · The Fable · 1.')&&steps[11].startsWith('Restoring 12 of 12'));
  ok('it ends on what came in: 12 books added, none already here',s1.at(-1)==='12 books added, 0 already here');
  ok('the toast still gives the usual summary and Settings closes',(await toast())==='Restored 12 books'&&!(await vis('#setM')));
  ok('the 12 books are on the shelf',(await doneBooks())===12);
  await openSet();
  ok('Settings keeps the result line, without a bar',(await line()).includes('12 books added, 0 already here')&&(await bar())===-1);

  // ---- the same file again: all already here
  await pick(A);
  await until(()=>/already here/.test(document.querySelector('#toast').textContent));
  ok('restoring it again: "Everything in that backup is already here", the line says 12 already here',(await toast())==='Everything in that backup is already here'&&(await seen()).at(-1)==='0 books added, 12 already here');

  // ---- held mid-restore: the line, the bar, a second file, the toast with Settings closed
  await openSet();
  await sleep(300);   // the restore paints at most every 120 ms: the first book of the next one paints at once
  await page.evaluate(()=>{window.__hold=true;});
  await pick(B);
  await until(()=>/Restoring 1 of 6/.test(document.querySelector('#rsTxt').textContent));
  const mid=await line();
  ok('mid-restore the line reads "Restoring 1 of 6 · Tide Atlas · 1. Chapter" with a bar',/^Restoring 1 of 6 · Tide Atlas · 1\./.test(mid)&&(await bar())>0);
  ok('no sideways scroll at 390 px with the line showing',!(await sideways()));
  await sleep(2300);   // the earlier toast is gone
  await shot('mid');
  await page.click('#setM [data-cancel]');
  ok('the page stays usable meanwhile: Settings closes at a tap',!(await vis('#setM')));
  await pick(C);   // a second file, with Settings closed
  await until(()=>/next: series-three\.json/.test(document.querySelector('#toast').textContent));
  ok('with Settings closed the same text shows in the toast, with the second file queued as "next: series-three.json"',/^Restoring 1 of 6 · Tide Atlas.* · next: series-three\.json$/.test(await toast())&&await toastOn());
  ok('no sideways scroll at 390 px with the toast',!(await sideways()));
  await shot('mid-toast');
  await openSet();
  ok('Settings opened again shows the line still going, the second file next',/^Restoring 1 of 6 .* · next: series-three\.json$/.test(await line()));
  await page.evaluate(()=>window.__release());
  await until(()=>/files restored/.test(document.querySelector('#toast').textContent));

  // ---- the run's summary and the broken book
  const end=await toast(),s2=await seen();
  ok('the run ends with one summary: 1 of 2 files restored, books added, a stopped file',end==='1 of 2 files restored: 8 books added, 0 already here, 1 stopped');
  const stop=s2.find(x=>/stopped at book 3 of 4/.test(x));
  ok('the broken third file says where it stopped and how many came in first',!!stop&&/series-three\.json: The restore stopped at book 3 of 4 \(Broken Book\)\. 2 books came in first\./.test(stop));
  ok('the books before it are on the shelf (12 + 6 + 2)',(await doneBooks())===20);
  await openSet();
  ok('the error stays in Settings, and the line there gives the run\'s totals',(await page.$eval('#setErr',e=>!e.classList.contains('hidden')&&e.textContent)).includes('stopped at book 3 of 4')&&(await line()).startsWith('1 of 2 files restored'));
  ok('no sideways scroll at 390 px at the end',!(await sideways()));
  await shot('end');
  ok('the line has no bar once it is over',(await bar())===-1);
});
