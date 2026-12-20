// Measures a launch of own-shelf at phone speed: 390 px, CPU 4x slower, a slow 4G-like network, signed in (Firebase faked,
// tests/browser/fakefirebase.mjs) with Nhat's library made up (__synth2: 600 books on 15 shelves, 100 shows, 3000 moments).
// Real service worker (the CDN hosts are mapped to a local HTTPS server that answers after a delay, as offline.mjs does).
// Usage: TEST_PORT_OFFSET=800 node tools/launch-measure.mjs [repo dir] > out.json     (a table goes to stderr)
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {start,sleep,repo} from '../tests/browser/lib.mjs';
import {FAKE} from '../tests/browser/fakefirebase.mjs';

const PORT=8890,TLS=PORT+1+Number(process.env.TEST_PORT_OFFSET||0);
const HOSTS=['www.gstatic.com','fonts.googleapis.com','fonts.gstatic.com','cdnjs.cloudflare.com','cdn.jsdelivr.net','cdn.myanimelist.net'];
const RTT=Number(process.env.RTT||300);   // what a Firestore read and a CDN file cost on a slow 4G phone
const dir=mkdtempSync(join(tmpdir(),'own-shelf-tls-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'k.pem'),'-out',join(dir,'c.pem'),'-days','2','-subj','/CN=localhost'],{stdio:'ignore'});
const cdn=createServer({key:readFileSync(join(dir,'k.pem')),cert:readFileSync(join(dir,'c.pem'))},(req,res)=>{
  const host=(req.headers.host||'').split(':')[0],u=new URL(req.url,'https://'+host);
  const send=(type,body)=>setTimeout(()=>{res.writeHead(200,{'content-type':type,'access-control-allow-origin':'*','cache-control':'max-age=600'});res.end(body);},RTT);
  let m;
  if(host==='www.gstatic.com'&&(m=/firebase-(app|auth|firestore)\.js$/.exec(u.pathname))) return send('text/javascript',FAKE[m[1]]);
  if(host==='fonts.googleapis.com') return send('text/css','/* latin */\n@font-face{font-family:x;src:url(https://fonts.gstatic.com/s/x/x.woff2) format("woff2");unicode-range:U+E000-E0FF}');
  if(host==='fonts.gstatic.com') return send('font/woff2','x');
  send('text/javascript','/* stub */');
});
await new Promise(r=>cdn.listen(TLS,'127.0.0.1',r));
process.on('exit',()=>cdn.close());
const t=await start('launch-measure',PORT,{args:['--ignore-certificate-errors','--host-resolver-rules='+HOSTS.map(h=>`MAP ${h} 127.0.0.1:${TLS}`).join(',')]});

const watch=()=>{   // runs in each new document: when the shelf (a cover) and the reader first show, and long tasks
  window.__t={};window.__long=[];
  try{new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__long.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({type:'longtask',buffered:true});}catch(e){}
  const check=()=>{const d=document;
    if(!window.__t.shelf&&d.querySelector('#shelf:not(.hidden) [data-open]')) window.__t.shelf=Math.round(performance.now());
    if(!window.__t.reader&&d.querySelector('#reader:not(.hidden)')&&d.querySelector('#busy.hidden')) window.__t.reader=Math.round(performance.now());};
  new MutationObserver(check).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
};
const kind=p=>p.replace(/^users\/u1\//,'').replace(/\/[^/]+$/,m=>/^\/(app)$/.test(m)?'/app':'/*').replace(/^(books\/\*)\/chunks$/,'books/chunks');
const out={};
async function launch(label,{set={},wait=9000,throttle=true,after=null}={}){
  const p=t.page;
  await p.evaluate(s=>{for(const [k,v] of Object.entries(s)) v==null?localStorage.removeItem(k):localStorage.setItem(k,v);},set);
  const cdp=await p.createCDPSession();await cdp.send('Network.enable');await cdp.send('Performance.enable');
  let bytes=0,reqs=0;cdp.on('Network.loadingFinished',e=>{bytes+=e.encodedDataLength;});cdp.on('Network.requestWillBeSent',()=>{reqs++;});
  if(throttle){await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:200*1024,uploadThroughput:90*1024});await p.emulateCPUThrottling(4);}
  const id=await p.evaluateOnNewDocument(watch);
  const t0=Date.now();
  await p.goto(t.base,{waitUntil:'domcontentloaded'});
  let shelf=null,reader=null;
  for(const end=Date.now()+30000;Date.now()<end;await sleep(50)){
    const x=await p.evaluate(()=>window.__t).catch(()=>({}));
    if(x.shelf||x.reader){shelf=x.shelf||null;reader=x.reader||null;break;}
  }
  if(after){await sleep(1500);await after(p);}
  const m1=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const at=Date.now()-t0;
  await sleep(Math.max(0,wait-at));
  const m2=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const r=await p.evaluate(async()=>{
    const log=window.__log||[],res=performance.getEntriesByType('resource').filter(e=>/app\.js|anime\.js|store\.js|parse\.js|firebase-/.test(e.name)).map(e=>[e.name.split('/').pop(),Math.round(e.responseEnd)]);
    const est=await navigator.storage.estimate().catch(()=>({}));
    const sw=await new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=e=>r(e.data);navigator.serviceWorker.controller?navigator.serviceWorker.controller.postMessage('version',[c.port2]):r('none');setTimeout(()=>r('?'),1500);});
    return {synth:window.__synthMs,log,res,est:Math.round((est.usage||0)/1e6)+' MB',sw,long:window.__long,t:window.__t,n:document.querySelectorAll('#shelf [data-open]').length};
  });
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await p.emulateCPUThrottling(1);
  await p.removeScriptToEvaluateOnNewDocument(id.identifier).catch(()=>{});await cdp.detach();
  const reads={};for(const e of r.log){const k=e.op+' '+kind(e.path);const a=reads[k]||(reads[k]={docs:0,kb:0,calls:0,first:e.t});a.docs+=e.n;a.kb+=Math.round(e.bytes/1024);a.calls++;}
  const lt=r.long.filter(x=>!shelf||x[0]<(shelf||1e9)).reduce((a,x)=>a+x[1],0);
  out[label]={shelfMs:shelf,readerMs:reader,netKB:Math.round(bytes/1024),requests:reqs,scriptMsToShelf:Math.round(m1.ScriptDuration*1000),taskMsToShelf:Math.round(m1.TaskDuration*1000),scriptMs9s:Math.round(m2.ScriptDuration*1000),taskMs9s:Math.round(m2.TaskDuration*1000),longTaskMsBeforeShelf:lt,longTasks:r.long,reads,res:r.res,synthMs:r.synth,storage:r.est,version:r.sw,covers:r.n};
  console.error(label,JSON.stringify({shelf,reader,netKB:out[label].netKB,script:out[label].scriptMsToShelf,scriptAll:out[label].scriptMs9s,reads}));
}
await t.run(async()=>{
  const p=t.page;
  if(process.env.DEBUG){p.on('console',m=>console.error('C',m.text().slice(0,200)));p.on('requestfailed',r=>console.error('RF',r.url(),r.failure()?.errorText));}
  await p.goto(t.base+'manifest.webmanifest');
  const base={__synth2:String(process.env.N||600),__real:'1',__lat:String(RTT),__clat:'5',__stale:null,'upwind:last':null};
  await p.evaluate(()=>{localStorage.clear();});
  await launch('cold (first ever launch, shelf)',{set:base,wait:12000});
  await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await sleep(3000);
  const L3=async(label,o)=>{const a=[];for(let i=0;i<3;i++){await launch(label+' #'+(i+1),o);a.push(out[label+' #'+(i+1)]);}
    const med=k=>a.map(x=>x[k]).sort((x,y)=>x-y)[1];out[label]={...a[2],shelfMs:med('shelfMs'),readerMs:a[2].readerMs&&med('readerMs'),runsShelf:a.map(x=>x.shelfMs),runsReader:a.map(x=>x.readerMs)};};
  await L3('warm relaunch (shelf)',{set:base});
  await L3('relaunch after 30+ min (shelf)',{set:{...base,__stale:'1'}});
  await L3('warm relaunch, sign-in helper page 900 ms (modelled)',{set:{...base,__helperlat:'900'}});
  await L3('warm relaunch, Firestore answers in 3 s (a bad connection)',{set:{...base,__lat:'3000'},wait:11000});
  await launch('warm relaunch, then the Anime button',{set:base,wait:12000,after:async p=>{await p.click('#anBtn');await sleep(4000);}});
  await launch('same day, Anime button again',{set:base,wait:12000,after:async p=>{await p.click('#anBtn');await sleep(4000);}});
  await launch('prime the last book',{set:{...base,'upwind:last':'"b3"'},throttle:false,wait:4000});
  await L3('warm relaunch into the last book',{set:{...base,'upwind:last':'"b3"'}});
});
import {writeFileSync} from 'node:fs';writeFileSync(process.env.OUT||'launch.json',JSON.stringify(out,null,1));
process.exit(0);
