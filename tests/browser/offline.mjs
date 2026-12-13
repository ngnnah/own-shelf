// Offline launch and downloads that carry on (v70, signed in; Firebase faked, fakefirebase.mjs).
// Nhat, 2026-12-13: "can we allow download in background? load all app components and downloaded content so app can be
// launched and used offline".
//   - the worker stores at install, before any use: the Firebase SDK, pdf.js and its worker, Readability, the page's fonts (all
//     subsets), a Look's font (its latin subset), and the textures and ornaments the Looks draw with (sw.js EXTRA, FONTS, SHELL)
//   - a cold start offline (the page closed and a new one opened, the connection gone): the shelf, a downloaded book, the Notebook,
//     the Anime list with its posters and a show's page with the small copies of its moments all show, in a few seconds
//   - the download queue is kept on the device: a Download all cut by a reload resumes by itself and finishes, with no question
//     asked again (a manga shelf over 200 MB asks once); the select bar's Download goes on when the person leaves the shelf (Cancel
//     stops it); Settings → Downloads on this device shows where it is, with Stop, which clears it
// The CDN hosts (Firebase SDK, Google Fonts, cdnjs, jsDelivr, the poster host) are mapped to a local HTTPS server of this file
// (Chrome's host rules and --ignore-certificate-errors), so the real worker fetches them; the connection is cut by emulating
// "offline" on the page and on the worker. Needs openssl. Nothing here reaches the real sites.
// Usage: node tests/browser/offline.mjs [repo dir]   (alone: TEST_PORT_OFFSET=600 node tests/browser/offline.mjs)
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {start,sleep,repo} from './lib.mjs';
import {FAKE} from './fakefirebase.mjs';

const PORT=8780,TLS=PORT+1+Number(process.env.TEST_PORT_OFFSET||0);
const HOSTS=['www.gstatic.com','fonts.googleapis.com','fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net','cdn.myanimelist.net'];
const PX='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const JPG=Buffer.from(PX.split(',')[1],'base64');

// ---- the fake CDN
const dir=mkdtempSync(join(tmpdir(),'own-shelf-tls-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'k.pem'),'-out',join(dir,'c.pem'),'-days','2','-subj','/CN=localhost'],{stdio:'ignore'});
const hits=[];
const sdkV=/FIREBASE_VERSION='([\d.]+)'/.exec(readFileSync(join(repo,'app.js'),'utf8'))[1];
const cdn=createServer({key:readFileSync(join(dir,'k.pem')),cert:readFileSync(join(dir,'c.pem'))},(req,res)=>{
  const host=(req.headers.host||'').split(':')[0],u=new URL(req.url,'https://'+host);hits.push(host+u.pathname);
  const send=(type,body)=>{res.writeHead(200,{'content-type':type,'access-control-allow-origin':'*','cache-control':'max-age=600'});res.end(body);};
  let m;
  if(host==='www.gstatic.com'&&(m=/firebase-(app|auth|firestore)\.js$/.exec(u.pathname))) return send('text/javascript',FAKE[m[1]]);
  if(host==='fonts.googleapis.com'){
    const main=u.searchParams.get('family').startsWith('EB Garamond'),tag=u.searchParams.get('family').split(':')[0].replace(/\W+/g,'');
    // the page's own fonts use private-use ranges, so the page never downloads (and fails to decode) these made-up files
    return send('text/css',[['latin',main?'U+E000-E0FF':'U+0000-00FF'],['cyrillic',main?'U+E100-E1FF':'U+0400-045F']].map(([n,r])=>`/* ${n} */\n@font-face{font-family:'${tag}';src:url(https://fonts.gstatic.com/s/${tag}-${n}.woff2) format('woff2');unicode-range:${r}}`).join('\n'));
  }
  if(host==='fonts.gstatic.com') return send('font/woff2','x');
  if(host==='cdn.myanimelist.net') return send('image/jpeg',JPG);
  send('text/javascript','/* stub */');
});
await new Promise(r=>cdn.listen(TLS,'127.0.0.1',r));
process.on('exit',()=>cdn.close());

const t=await start('offline',PORT,{args:['--ignore-certificate-errors','--host-resolver-rules='+HOSTS.map(h=>`MAP ${h} 127.0.0.1:${TLS}`).join(',')]});
const {ok,vis,until}=t;

// ---- the account
const T0=1700000000000,page0=(n,w)=>`Made-up words for chapter ${n}. `.repeat(w);
const SHELVES=[{id:'sh1',name:'The Lantern Road'},{id:'sh2',name:'Big Manga'},{id:'sh3',name:'Pick Shelf'}];
const text1=(id,title,shelf,k,hl=0)=>({doc:{id,title,author:'Anon',written:'',source:'',added:T0+k,words:600,sections:[{i:0,heading:null,subs:[],words:600,title:'One',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:1},
  chunk:{i:0,blocks:[{id:'b0',sec:0,t:'p',text:page0(k,6)+' Lanterns glow along the road.',marks:[],fns:[]}]},shelf,words:600,hl});
const pagesBk=(id,title,shelf,k)=>({doc:{id,title,author:'',written:'',source:'',added:T0+k,words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',nChunks:10},
  chunk:{i:0,blocks:[{id:'b0',sec:0,t:'img',src:PX},{id:'b1',sec:0,t:'img',src:PX}]},shelf,words:0,hl:0});
const books=[
  ...Array.from({length:10},(_,i)=>text1('L'+(i+1),`The Lantern Road · ${i+1}. Chapter ${i+1}`,'sh1',i,i===0?1:0)),
  ...Array.from({length:30},(_,i)=>pagesBk('M'+(i+1),`Big Manga · ${i+1}. Part`,'sh2',100+i)),
  ...Array.from({length:8},(_,i)=>text1('P'+(i+1),`Pick Shelf · ${i+1}. Part`,'sh3',200+i))
];
const server=()=>{
  const d={'users/u1/settings/app':{shelves:SHELVES}};
  for(const b of books){
    d['users/u1/books/'+b.doc.id]=b.doc;d[`users/u1/books/${b.doc.id}/chunks/0`]=b.chunk;
    for(let i=1;i<b.doc.nChunks;i++) d[`users/u1/books/${b.doc.id}/chunks/${i}`]={i,blocks:[{id:'c'+i,sec:0,t:'img',src:PX}]};
    d['users/u1/meta/'+b.doc.id]={id:b.doc.id,title:b.doc.title,author:b.doc.author,written:'',writtenSort:'',source:'',added:b.doc.added,shelf:b.shelf,words:b.words,secs:1,opened:0,progress:0,finished:false,hl:b.hl,bm:0};
  }
  d['users/u1/state/L1']={hl:[{id:'h1',color:'sun',note:'Offline note kept',segs:[{pid:'b0',s:0,e:4}],at:T0}],pos:0,maxP:0,done:[]};
  // two shows on the list: posters still links to the poster host (their copy into the record failed when saved); one has a moment with a small copy
  d['users/u1/anime/a1']={id:'a1',title:'Lantern Tide',type:'TV',eps:12,year:2023,poster:'https://cdn.myanimelist.net/images/anime/1/a1.jpg',tags:[],moments:[{id:'m1',cap:'',ep:1,at:T0}],added:T0,up:T0};
  d['users/u1/anime/a2']={id:'a2',title:'Mist Parade',type:'TV',eps:12,year:2024,poster:'https://cdn.myanimelist.net/images/anime/2/a2.jpg',tags:[],moments:[],added:T0+1,up:T0+1};
  d['users/u1/momentthumbs/m1']={id:'m1',animeId:'a1',src:PX};
  return d;
};

// ---- helpers
const dlInfo=p=>p.evaluate(()=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
  r.onsuccess=()=>{const g=r.result.transaction('info').objectStore('info').getAll();g.onsuccess=()=>{r.result.close();res(g.result.map(x=>x.id));};};r.onerror=()=>res([]);}));
const dlCount=async(p,re=/./)=>(await dlInfo(p)).filter(x=>re.test(x)).length;
const waitCount=async(p,re,n,ms=20000)=>{for(const end=Date.now()+ms;Date.now()<end;await sleep(100)) if(await dlCount(p,re)>=n) return true;return false;};
const lsGet=(p,k)=>p.evaluate(k=>{try{return JSON.parse(localStorage.getItem('upwind:'+k));}catch(e){return null;}},k);
const extUrls=p=>p.evaluate(async()=>{const c=await caches.open('own-shelf-ext');return (await c.keys()).map(r=>r.url);});
const shellUrls=p=>p.evaluate(async()=>{const k=(await caches.keys()).find(x=>/^own-shelf-v/.test(x));if(!k) return [];return (await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname);});
const swOffline=async off=>{
  const target=await t.browser.waitForTarget(x=>x.type()==='service_worker',{timeout:10000}),s=await target.createCDPSession();
  await s.send('Network.enable');await s.send('Network.emulateNetworkConditions',{offline:off,latency:0,downloadThroughput:-1,uploadThroughput:-1});
};
const gotoApp=async(p,q='')=>{await p.goto(t.base+q,{waitUntil:'domcontentloaded'});};
const shelfUp=p=>p.waitForSelector('#shelf:not(.hidden) [data-open]',{timeout:15000});
const toastText=p=>p.$eval('#toast',e=>e.classList.contains('on')?e.textContent:'');
const openSheet=async(p,id)=>{await gotoApp(p,'?shelf='+id);await p.waitForSelector('.sh-title');await p.click('.sh-title');await p.waitForSelector('#shelfM:not(.hidden)');await until(()=>document.querySelector('#shDevLine').textContent!=='');await sleep(150);};

await t.run(async()=>{
  let p=t.page;
  // ---- install: the worker stores the extras before the app uses them
  await gotoApp(p,'manifest.webmanifest');
  await p.evaluate(s=>{localStorage.clear();localStorage.setItem('__fs',JSON.stringify(s));localStorage.setItem('upwind:dlAutoDelay','3600000');localStorage.setItem('upwind:dlResumeDelay','300');},server());
  await gotoApp(p);await shelfUp(p);
  await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await p.reload({waitUntil:'domcontentloaded'});await shelfUp(p);
  await until(()=>!!navigator.serviceWorker.controller);
  const wantExt=[...['app','auth','firestore'].map(m=>`https://www.gstatic.com/firebasejs/${sdkV}/firebase-${m}.js`),
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js','https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js','https://cdn.jsdelivr.net/npm/@mozilla/readability@0.5.0/Readability.js'];
  const indexHtml=readFileSync(join(repo,'index.html'),'utf8'),fontsCss=/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/.exec(indexHtml)[1].replace(/&amp;/g,'&');
  const got=async()=>{const u=await extUrls(p);return {u,missing:[...wantExt,fontsCss].filter(x=>!u.includes(x))};};
  for(const end=Date.now()+15000;Date.now()<end&&(await got()).missing.length;await sleep(200));
  const g=await got();
  ok('the worker stored the Firebase SDK, pdf.js with its worker, Readability and the fonts stylesheet at install'+(g.missing.length?' (missing: '+g.missing.join(' ')+')':''),g.missing.length===0);
  ok('the app\'s own fonts are stored in every subset (two font files), before the page asks for them',g.u.filter(x=>/fonts\.gstatic\.com\/s\/EBGaramond/.test(x)).length===2);
  ok('a Look\'s font, never asked for by the page, is stored as its latin subset only (the stylesheet and one font file)',g.u.some(x=>/css2\?family=IM\+Fell\+English/.test(x))&&g.u.filter(x=>/fonts\.gstatic\.com\/s\/IMFellEnglish/.test(x)).length===1&&g.u.some(x=>/IMFellEnglish-latin/.test(x)));
  const sh=await shellUrls(p);
  ok('the textures and ornaments the Looks draw with are in the shell cache at install (textures/, art/textures/, art/ornaments/)',['/textures/leather.jpg','/textures/wood.webp','/art/textures/waves-day.webp','/art/ornaments/peach.svg'].every(x=>sh.some(s=>s.endsWith(x))));
  ok('the Scene pictures (2 MB) are not part of the install',!sh.some(s=>/art\/scenes\//.test(s))&&!g.u.some(x=>/art\/scenes\//.test(x)));

  // ---- the queue: Download all of ten, cut after a few by a reload, resumes by itself, finishes with no question
  await p.evaluate(()=>localStorage.setItem('__lat','250'));
  await openSheet(p,'sh1');
  await p.click('#shDevAll');
  ok('Download all of 10 starts',await waitCount(p,/^L/,3,15000));
  const q1=await lsGet(p,'dlQ');
  ok('the queue is kept on the device: ten in all, the rest still to come',!!q1&&q1.total===10&&q1.ids.length>0&&q1.ids.length<10);
  await p.reload({waitUntil:'domcontentloaded'});   // the app is closed and opened again: the download is cut
  const cut=await dlCount(p,/^L/);
  ok('cut short: fewer than ten are on the device and the queue still holds the rest',cut<10&&(await lsGet(p,'dlQ'))?.ids?.length>0);
  await p.waitForSelector('#shelf:not(.hidden)');
  ok('it resumes by itself after the reload and finishes all ten, with no tap and no question',await waitCount(p,/^L/,10,25000)&&!(await vis('#confirmM',p)));
  ok('the queue is gone when it is done',await (async()=>{for(const end=Date.now()+5000;Date.now()<end;await sleep(100)) if(!(await lsGet(p,'dlQ'))) return true;return false;})());

  // ---- a manga shelf over 200 MB asks once; Settings shows the queue and Stop clears it
  await p.evaluate(()=>localStorage.setItem('__lat','400'));
  await openSheet(p,'sh2');
  await p.click('#shDevAll');
  await p.waitForFunction(()=>!document.querySelector('#confirmM').classList.contains('hidden'),{timeout:10000});
  ok('a big manga shelf asks first, once',/Download 30 chapters\?/.test(await p.$eval('#confirmM',e=>e.textContent)));
  await p.type('#cfInput','yes');await p.click('#cfGo');
  ok('Download: the first chapters come',await waitCount(p,/^M/,3,20000));
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden)');
  const before=await dlCount(p,/^M/);
  ok('after the reload the queue resumes without asking again: more chapters come and no question is shown',await waitCount(p,/^M/,before+2,20000)&&!(await vis('#confirmM',p)));
  await p.click('#setBtn');
  await p.waitForSelector('#setM:not(.hidden)');await until(()=>!document.querySelector('#dlQ').classList.contains('hidden'));
  const line=await p.$eval('#dlQTxt',e=>e.textContent);
  ok('Settings → Downloads on this device shows the queue: "Downloading n of 30 · carries on while the app is open"',/^Downloading \d+ of 30 · carries on while the app is open$/.test(line)&&await vis('#dlQStop',p));
  await p.click('#dlQStop');
  ok('Stop clears the queue and the line goes',await (async()=>{for(const end=Date.now()+4000;Date.now()<end;await sleep(100)) if(!(await lsGet(p,'dlQ'))&&!(await vis('#dlQ',p))) return true;return false;})());
  const atStop=await dlCount(p,/^M/);await sleep(1800);
  ok('and nothing more is downloaded after Stop (at most the chapter in flight)',(await dlCount(p,/^M/))<=atStop+1&&(await lsGet(p,'dlQ'))===null);
  await p.click('#setM [data-cancel]');await p.waitForSelector('#setM',{hidden:true});

  // ---- the select bar's Download goes on when the person leaves the shelf
  await p.evaluate(()=>localStorage.setItem('__lat','300'));
  await openSheet(p,'sh3');
  await p.click('#shDevPick');await p.waitForFunction(()=>document.body.classList.contains('picking'),{timeout:8000});
  await p.evaluate(()=>document.querySelectorAll('#shelfBody .ct-row[data-open]').forEach(e=>e.click()));
  await until(()=>/^8 selected/.test(document.querySelector('#pickN').textContent));
  await p.click('#pickDl');
  ok('the bar\'s Download starts',await waitCount(p,/^P/,1,10000));
  await p.evaluate(()=>document.querySelector('#anBtn').click());await p.waitForSelector('#anime:not(.hidden)');
  ok('leaving the shelf for the Anime view ends select mode',!(await p.evaluate(()=>document.body.classList.contains('picking'))));
  ok('the download carries on in the Anime view and finishes all eight',await waitCount(p,/^P/,8,20000));
  await p.evaluate(()=>localStorage.setItem('__lat','0'));

  // ---- the show list and a show's page, online first (what the phone has seen), then cold start offline
  await gotoApp(p,'?view=notebook');await p.waitForSelector('#notebook:not(.hidden)');
  await until(()=>document.querySelector('#notebook').textContent.includes('Offline note kept'));
  await gotoApp(p,'?view=anime');await p.waitForSelector('#anime:not(.hidden) .an-card[data-id]');
  ok('the poster links are copied into the shows\' records while the list is open online (tried again, one at a time)',await p.waitForFunction(()=>{const im=[...document.querySelectorAll('.an-card[data-id] .an-pos img')];return im.length===2&&im.every(i=>i.src.startsWith('data:image/'));},{timeout:8000}).then(()=>true,()=>false));
  ok('the worker keeps no copy of the poster host\'s pictures',!(await extUrls(p)).some(x=>/cdn\.myanimelist\.net/.test(x)));
  await p.evaluate(()=>document.querySelector('.an-card[data-id="a1"]').click());
  await p.waitForSelector('#anStrip [data-mid]');

  hits.length=0;
  await swOffline(true);await p.setOfflineMode(true);
  const net=await p.evaluate(()=>fetch('/no-such-file-offline.txt').then(()=>'online',()=>'offline'));
  ok('the connection is cut for the page and the worker (a file nobody stored cannot be fetched)',net==='offline');
  await p.close();
  p=t.page=await t.newPage();await p.setOfflineMode(true);
  const t0=Date.now();
  await gotoApp(p);
  await shelfUp(p);
  const took=Date.now()-t0;
  ok('cold start offline: the shelf shows from the cache, in under 3.5 s (no waiting 4 s per file, none for the server)'+` (${took} ms)`,took<3500);
  ok('the books of the shelf are listed',(await p.$$('[data-open]')).length>=10);
  ok('the page came from the worker with no network (no request reached the CDN host)',hits.length===0);
  await p.evaluate(()=>document.querySelector('[data-open="L2"]').click());await t.reader(p);await sleep(200);
  ok('a downloaded chapter opens offline',await p.evaluate(()=>/Made-up words for chapter 1/.test(document.querySelector('#reader').textContent)));
  await gotoApp(p,'?view=notebook');await p.waitForSelector('#notebook:not(.hidden)');
  ok('the Notebook shows its highlight and note offline',await until(()=>document.querySelector('#notebook').textContent.includes('Offline note kept')));
  const tA=Date.now();
  await gotoApp(p,'?view=anime');await p.waitForSelector('#anime:not(.hidden) .an-card[data-id]');
  ok('the Anime list shows both shows offline',(await p.$$('.an-card[data-id]')).length===2);
  ok('their posters show (the copies in their records)',await p.waitForFunction(()=>{const im=[...document.querySelectorAll('.an-card[data-id] .an-pos img')];return im.length===2&&im.every(i=>i.complete&&i.naturalWidth>0);},{timeout:5000}).then(()=>true,()=>false));
  await p.evaluate(()=>document.querySelector('.an-card[data-id="a1"]').click());
  await p.waitForSelector('#anStrip [data-mid]',{timeout:5000}).catch(()=>{});
  ok('a show\'s page opens offline with its moment\'s small copy',await p.waitForFunction(()=>{const i=document.querySelector('#anStrip [data-mid] img');return !!i&&i.complete&&i.naturalWidth>0;},{timeout:5000}).then(()=>true,()=>false));
  ok('the Anime view opened in under 4 s',Date.now()-tA<4000);
  await swOffline(false);
});
cdn.close();
