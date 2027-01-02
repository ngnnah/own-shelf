// A new version reloads the app by itself when nobody is mid-task. Nhat, 2026-12-11: "i shouldnt have to click reload myself
// when open the app as new -- it should just be done auto".
// Usage: node tests/browser/autoupdate.mjs [repo dir]   (TEST_PORT_OFFSET shifts the port)
// Local mode with the real service worker; a new version taking over is the worker's own `controllerchange`, fired by hand
// (smoke.mjs does the same), and "coming back on screen" is a `visibilitychange` (the page is visible all along).
// Covers: a fresh page reloads at once with no pill; the first install does not; a tap, then a new version: the pill and no
// reload; the pending version reloads when the app comes back on screen; a focused field or an open dialog blocks it, and it
// goes once they are gone; one reload per version; an edit made just before the reload is kept (local and, with a stubbed
// worker, signed in through the fake Firebase); the screen after a reload is the one before (shelf, a book, the Anime page).
import {start,enterLocalMode,addQuietEngine,sleep} from './lib.mjs';
import {cloud} from './fakefirebase.mjs';

const t=await start('autoupdate',8720);
const {ok,vis,text,until}=t;
let {page}=t;

const newVersion=p=>p.evaluate(()=>navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
const comeBack=p=>p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
const mark=p=>p.evaluate(()=>{window.__same=1;});                 // gone after a reload
const same=p=>p.evaluate(()=>window.__same===1);
const noMarker=p=>p.evaluate(()=>sessionStorage.removeItem('upwind:reloadedFor'));
const pill=p=>p.evaluate(()=>/new version/.test(document.querySelector('#toast').textContent)&&document.querySelector('#toast').classList.contains('on'));
// run action; true when the page reloads within 4 s
const reloads=async(p,action)=>{const nav=p.waitForNavigation({waitUntil:'domcontentloaded',timeout:4000}).then(()=>true,()=>false);await action();return nav;};
// stays put: no reload within 1.2 s
const stays=async(p,action)=>{await action();await sleep(1200);return same(p);};
const fresh=async p=>{await noMarker(p);await p.reload({waitUntil:'networkidle0'});await p.waitForFunction(()=>!!navigator.serviceWorker.controller);await p.waitForSelector('#shelf:not(.hidden), #reader:not(.hidden), #anime:not(.hidden)');await mark(p);};

await t.run(async()=>{
  await enterLocalMode(t);
  await addQuietEngine(t);
  const bookUrl=page.url();
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller); // the first install is done: a page reloaded before that counts as a first install, which neither reloads nor shows the pill
  await page.reload({waitUntil:'networkidle0'});await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const swv=await page.evaluate(()=>new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=e=>r(e.data);navigator.serviceWorker.controller.postMessage('version',[c.port2]);}));

  // fresh app: reloads at once, no pill
  await mark(page);
  ok('a fresh page and a new version: reloads by itself',await reloads(page,()=>newVersion(page)));
  await page.waitForSelector('#shelf:not(.hidden)');
  ok('and remembers the version it reloaded for',(await page.evaluate(()=>sessionStorage.getItem('upwind:reloadedFor')))===swv);
  ok('no pill after it',!(await pill(page))&&!(await page.$('#sReload')));

  // once per version
  await mark(page);
  ok('the same version again: no second reload',await stays(page,()=>newVersion(page)));
  ok('the pill stays instead',await until(()=>/new version/.test(document.querySelector('#toast').textContent)));
  ok('and coming back on screen does not reload either',await stays(page,()=>comeBack(page)));

  // in use: a tap, then a new version: the pill, no reload
  await fresh(page);
  await page.keyboard.press('Shift');
  ok('in use and a new version: no reload',await stays(page,()=>newVersion(page)));
  ok('the pill is offered',await until(()=>/new version/.test(document.querySelector('#toast').textContent)&&!!document.querySelector('#toast button')));
  // pending, then back on screen: reloads
  ok('the pending version reloads when the app comes back on screen',await reloads(page,()=>comeBack(page)));
  await page.waitForSelector('#shelf:not(.hidden)');

  // found more than FRESH_MS after the page came on screen, with nothing touched: the pill, then a reload on the next return
  await fresh(page);
  await page.evaluate(()=>{const n=Date.now;Date.now=()=>n()+31000;});
  ok('found after 30 s, untouched: no reload',await stays(page,()=>newVersion(page)));
  ok('and the pill is offered',await until(()=>/new version/.test(document.querySelector('#toast').textContent)));
  ok('the next return reloads it',await reloads(page,()=>comeBack(page)));
  await page.waitForSelector('#shelf:not(.hidden)');
  await fresh(page);
  await page.evaluate(()=>{const n=Date.now;Date.now=()=>n()+29000;});
  ok('found at 29 s, untouched: reloads at once',await reloads(page,()=>newVersion(page)));
  await page.waitForSelector('#shelf:not(.hidden)');

  // a focused field blocks it; once it is gone the next return reloads
  await fresh(page);
  await page.keyboard.press('Shift');await newVersion(page);
  await page.focus('#q');
  ok('a focused text field: no reload on coming back',await stays(page,()=>comeBack(page)));
  await page.evaluate(()=>document.activeElement.blur());
  ok('the field left: the next return reloads',await reloads(page,()=>comeBack(page)));
  await page.waitForSelector('#shelf:not(.hidden)');

  // an open dialog blocks it
  await fresh(page);
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');await newVersion(page);
  ok('an open dialog: no reload on coming back',await stays(page,()=>comeBack(page)));
  await page.keyboard.press('Escape');await until(()=>document.querySelector('#setM').classList.contains('hidden'));
  ok('the dialog closed: the next return reloads',await reloads(page,()=>comeBack(page)));
  await page.waitForSelector('#shelf:not(.hidden)');

  // moments being added on the Anime page block it (anime.js isBusy)
  await fresh(page);
  await page.keyboard.press('Shift');await newVersion(page);
  ok('the app reports idle when no moments are being added',await page.evaluate(async()=>(await import('./anime.js')).isBusy()===false));

  // an edit made just before the reload is kept; the book is still open at its address
  await fresh(page);
  await page.goto(bookUrl,{waitUntil:'networkidle0'});await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await t.reader();await noMarker(page);await mark(page);
  await page.$eval('#barTitle',e=>e.click());await page.waitForSelector('#detM:not(.hidden)');
  await page.$eval('#dTitle',e=>{e.value='Edited Just Before';e.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.click('#dSave');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  await newVersion(page);await sleep(200);
  ok('a book open, a title edited (still queued), a new version, back on screen: reloads',await reloads(page,()=>comeBack(page)));
  await t.landed();
  ok('the edit is kept after the reload',(await text('#barTitle')).includes('Edited Just Before'));
  ok('the book is open at the same address',page.url()===bookUrl&&await vis('#reader'));

  // the shelf and the Anime page come back too
  await noMarker(page);await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#anBtn');await page.waitForSelector('#anime:not(.hidden)');
  const animeUrl=page.url();await page.keyboard.press('Shift');await newVersion(page);
  ok('on the Anime page: a return reloads',await reloads(page,()=>comeBack(page)));
  await t.landed();
  ok('the Anime page is back at its address',page.url()===animeUrl&&await vis('#anime'));
  ok('the shelf\'s address is the bare path',await page.evaluate(()=>{history.replaceState(null,'',location.pathname);return !location.search;}));

  // signed in (fake Firebase): an edit queued just before the reload is flushed. The worker is stubbed there: the fake
  // Firebase pages run with service workers bypassed.
  page=await cloud(t,'new',{});
  await page.evaluateOnNewDocument(()=>{
    const sw=new EventTarget();const ctl={postMessage:(m,[p])=>p.postMessage('vCLOUD')};sw.controller=localStorage.getItem('__first')?null:ctl;window.__takeOver=()=>{sw.controller=ctl;sw.dispatchEvent(new Event('controllerchange'));};sw.register=()=>Promise.resolve({update:()=>Promise.resolve()});
    Object.defineProperty(navigator,'serviceWorker',{value:sw,configurable:true});
  });
  await page.evaluate(()=>{localStorage.setItem('__fs',JSON.stringify({'users/u1/books/c1':{id:'c1',title:'Cloud Book',author:'',written:'',source:'',added:1,words:0,sections:[{i:0,heading:null,subs:[],words:5,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',nChunks:1},
    'users/u1/books/c1/chunks/0':{i:0,blocks:[{id:'b0',sec:0,t:'p',text:'A few words in a book.',marks:[],fns:[]}]},'users/u1/marks/c1':{base:true,pos:0,pg:0,maxP:0,done:[]},
    'users/u1/meta/c1':{id:'c1',title:'Cloud Book',author:'',written:'',writtenSort:'',source:'',added:1,shelf:null,words:0,secs:0,opened:0,progress:0,finished:false,hl:0,bm:0}}));});
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('[data-open="c1"]',{timeout:15000});
  // the first install: no worker controlled the page before, so nothing reloads and no pill
  await page.evaluate(()=>localStorage.setItem('__first','1'));await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('[data-open="c1"]',{timeout:15000});
  await page.evaluate(()=>{window.__same=1;window.__takeOver();});await sleep(1200);
  ok('the first install: no reload and no pill',await same(page)&&!(await pill(page)));
  await page.evaluate(()=>localStorage.removeItem('__first'));await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('[data-open="c1"]',{timeout:15000});
  await page.keyboard.press('Shift');
  await page.evaluate(()=>navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
  ok('signed in, in use: the pill, no reload',await until(()=>/new version/.test(document.querySelector('#toast').textContent)));
  await page.evaluate(()=>{window.__same=1;});
  await page.evaluate(()=>{const b=document.querySelector('[data-open="c1"]');b.click();});await t.reader(page);
  await page.$eval('#barTitle',e=>e.click());await page.waitForSelector('#detM:not(.hidden)');
  await page.$eval('#dTitle',e=>{e.value='Cloud Edited';e.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.click('#dSave');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  const nav=page.waitForNavigation({waitUntil:'domcontentloaded',timeout:4000}).then(()=>true,()=>false);
  await comeBack(page);
  ok('signed in: back on screen right after the edit reloads',await nav);
  const server=await page.evaluate(()=>{const fs=JSON.parse(localStorage.getItem('__fs')||'{}');return [(fs['users/u1/meta/c1']||{}).title,(fs['users/u1/books/c1']||{}).title];});
  ok('the edit reached the server before the page went',server.includes('Cloud Edited'));
});
