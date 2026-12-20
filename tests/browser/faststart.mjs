// Launch time and server reads (v72-fast-start; Nhat, 2026-12-20: "drastic improve startup launch time and data load cost on phone").
// Signed in on the faked Firebase with a made-up library (fakefirebase.mjs __synth2: books on 15 shelves, 100 shows, thousands of moments), a launch on a
// device that has opened the app before (its offline cache holds the shelf) while the server answers 4 s late:
//   - the shelf is up in well under that: it waits for no server read (not the settings, not the sign-in helper page)
//   - a shelf-only launch opens no listener and reads no collection of the Anime page; opening the page does
//   - the Trash is not read before the shelf is up, nor on every launch (once a day)
//   - the Anime page's repair of lost small copies reads every `momentthumbs` record once a day, not each time the page opens
//   - the index starts the SDK and the module files downloading with the page (modulepreload), the SDK at the version app.js names
// Usage: node tests/browser/faststart.mjs [repo dir]   (alone: TEST_PORT_OFFSET=800 node tests/browser/faststart.mjs)
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,repo} from './lib.mjs';
import {FAKE,SDK} from './fakefirebase.mjs';

const t=await start('faststart',8790);
const {ok}=t;

// A page on the faked SDK. flags: localStorage values (null removes); fresh: forget everything first (a new device)
async function open(flags,{fresh=false,wait=false}={}){
  await t.page.close();
  const p=t.page=await t.newPage();
  p.requests=[];p.on('request',r=>p.requests.push(r.url().split('/').pop().split('?')[0]));
  await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
  p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
  await p.goto(t.base+'manifest.webmanifest');
  await p.evaluate((flags,fresh)=>{if(fresh) localStorage.clear();for(const [k,v] of Object.entries(flags)) v==null?localStorage.removeItem(k):localStorage.setItem(k,v);},flags,fresh);
  const t0=Date.now();
  await p.goto(t.base,{waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden) [data-open]',{timeout:30000});
  const ms=Date.now()-t0;
  const log=await p.evaluate(()=>window.__log.map(e=>e.op+' '+e.path.replace(/^users\/u1\//,'').replace(/\/[^/]+$/,m=>m==='/app'?m:'/*')));
  return {p,ms,log};
}
const logNow=()=>t.page.evaluate(()=>window.__log.map(e=>e.op+' '+e.path.replace(/^users\/u1\//,'').replace(/\/[^/]+$/,m=>m==='/app'?m:'/*')));
const base={__synth2:'80',__real:'1',__lat:'30',__clat:'5',__helperlat:null,__stale:null,'upwind:purgeDelay':'1500'};

await t.run(async()=>{
  // ---- the index
  const html=readFileSync(join(repo,'index.html'),'utf8'),appJs=readFileSync(join(repo,'app.js'),'utf8');
  const v=/FIREBASE_VERSION='([\d.]+)'/.exec(appJs)[1];
  ok('index.html preloads the three Firebase SDK files at the version app.js names',['app','auth','firestore'].every(m=>html.includes(`<link rel="modulepreload" href="https://www.gstatic.com/firebasejs/${v}/firebase-${m}.js">`)));
  ok('index.html preloads the module files app.js imports',['store.js','downloads.js','anime.js'].every(f=>html.includes(`modulepreload" href="${f}"`)));

  // ---- the first launch on a device: fills its cache; the Anime page is not there
  let r=await open(base,{fresh:true});
  await sleep(2500);   // the purge's delay, and the settings refresh
  const first=await logNow();
  ok('it reads the shelf (meta), the settings and, a moment later, the Trash; nothing of the Anime page, the moments, words or entries',
    first.every(x=>/^(listen meta|get settings\/app|list trash)/.test(x))&&first.some(x=>x==='listen meta')&&first.some(x=>x==='get settings/app'),first.join(' | '));

  // ---- relaunch with a server 4 s late
  r=await open({...base,__lat:'4000',__helperlat:'3000','upwind:trashPurge':String(Date.now())});
  ok(`relaunch, the server 4 s late and the sign-in helper 3 s: the shelf is up in ${r.ms} ms (under 2.5 s)`,r.ms<2500);
  ok('it was up before any read had been answered by the server',r.log.length===0);
  const covers=await t.page.evaluate(()=>document.querySelectorAll('#shelf [data-open]').length);
  ok('with every book from the device',covers>=80);
  await sleep(4600);
  const later=await logNow();
  ok('the settings are then read from the server (a refresh), once',later.filter(x=>x==='get settings/app').length===1);
  ok('the Trash is not read again within a day of the last time',!later.some(x=>x.startsWith('list trash')));

  // ---- the Anime page
  r=await open({...base,'upwind:trashPurge':String(Date.now()),'upwind:anRecover':null});
  await t.page.click('#anBtn');await t.page.waitForSelector('#anime:not(.hidden) .an-card, #anime:not(.hidden) [data-id]',{timeout:15000}).catch(()=>{});
  ok('the Anime button shows the page',await t.vis('#anime'));
  await sleep(1500);
  const an=await logNow();if(process.env.SHOW) console.log(an.join(' | '));
  ok('its first open reads the shows and, to look for lost small copies, the moments\' small copies',an.includes('listen anime')&&an.includes('list momentthumbs'));
  ok('it reads no full moment picture',!an.some(x=>/(^| )(listen|list|get) moments(\/\*)?$/.test(x)));
  r=await open({...base,'upwind:trashPurge':String(Date.now())});
  await t.page.click('#anBtn');await sleep(2500);
  const again=await logNow();if(process.env.SHOW) console.log(again.join(' | '));
  ok('opening it again the same day does not read the small copies again',again.includes('listen anime')&&!again.includes('list momentthumbs'));
  // the Moments wall: the small copies this device holds, no whole-collection read
  await t.page.click('#anChips [data-c="moments"]');await t.page.waitForSelector('.an-wall .an-wt',{timeout:20000});await sleep(1500);
  const wall=await logNow();
  ok('the Moments wall reads no collection from the server when the device holds the small copies',!wall.includes('list momentthumbs')&&!wall.some(x=>/^get momentthumbs/.test(x)));
});
