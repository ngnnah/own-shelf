// Measures the Notebook and a tap on a manga bookmark at phone speed: 390 px, CPU 4x slower, a mobile connection, signed in
// (Firebase faked, tests/browser/fakefirebase.mjs) with a made-up library: BOOKS books, MARKED of them manga chapters with one bookmarked page,
// 20 pages of about 300 KB in 10 chunks. Times in ms from the tap. Compare two versions by giving each one's folder.
// Usage: node tools/notebook-measure.mjs [repo dir]   (env: RTT ms 200, BW bytes a second 1500000, MARKED 120, BOOKS 400, CPU 4)
import {start,sleep} from '../tests/browser/lib.mjs';
import {FAKE,SDK} from '../tests/browser/fakefirebase.mjs';

const E=(k,d)=>Number(process.env[k]||d),RTT=E('RTT',200),BW=E('BW',1.5e6),MARKED=E('MARKED',120),BOOKS=E('BOOKS',400),CPU=E('CPU',4);
const t=await start('notebook-measure',8895);
await t.page.goto(t.base+'manifest.webmanifest');
const pics=await t.page.evaluate(()=>[1,2,3,4].map(k=>{ // noise, so a page weighs what a scanned one does
  const c=document.createElement('canvas');c.width=900;c.height=1350;const x=c.getContext('2d'),im=x.createImageData(900,1350);let r=7*k;
  for(let i=0;i<im.data.length;i++) im.data[i]=i%4===3?255:200+((r=r*16807%2147483647)%(42+k));
  x.putImageData(im,0,0);x.font='200px serif';x.fillText('Page '+k,80,500);return c.toDataURL('image/jpeg',.8);}));
console.log('page sizes, KB',pics.map(p=>Math.round(p.length/1024)).join(' '));
const seed=(pics,BOOKS,MARKED)=>{window.__seed=docs=>{
  const T=1700000000000,u='users/u1/',P=20;
  docs.set(u+'settings/app',{shelves:[{id:'s0',name:'Manga'}],bookplates:[]});
  for(let i=0;i<BOOKS;i++){
    const id='m'+i,at=(i*7)%P,mk=i<MARKED,title='Lantern Manga · '+(i+1)+'. Chapter',base={id,title,author:'Anon',written:'',source:'',added:T+i*1000,words:0};
    docs.set(u+'meta/'+id,{...base,writtenSort:'',shelf:'s0',secs:1,opened:0,progress:0,finished:false,hl:0,bm:mk?1:0});
    docs.set(u+'marks/'+id,{base:true,pos:0,pg:0,maxP:0,done:[],...(mk?{bmm:{['k'+i]:{id:'k'+i,pid:'b'+at,at:T+1e6+i*1000}}}:{})});
    if(!mk) continue;
    docs.set(u+'books/'+id,{...base,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:P/2});
    for(let c=0;c<P/2;c++) docs.set(u+'books/'+id+'/chunks/'+c,{i:c,blocks:[0,1].map(j=>({id:'b'+(c*2+j),sec:0,t:'img',src:pics[(c*2+j+i)%4]}))});
  }};};
await t.page.close();
const p=t.page=await t.newPage();
await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});if(!r.url().startsWith(t.base)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:')) return r.abort();r.continue();});
await p.evaluateOnNewDocument(seed,pics,BOOKS,MARKED);
// what is on screen, looked at every frame: window.__m holds the first time of each
await p.evaluateOnNewDocument(()=>{window.__go=(f,marks)=>{const t0=performance.now(),b0=window.__bytes||0;window.__m={};f();
  const look=()=>{for(const [k,fn] of Object.entries(marks)) if(!(k in window.__m)){let v=false;try{v=fn();}catch(e){}if(v) window.__m[k]=Math.round(performance.now()-t0);}
    if(Object.keys(marks).every(k=>k in window.__m)){window.__m.MB=+((window.__bytes-b0)/1e6).toFixed(1);window.__done=true;return;}requestAnimationFrame(look);};window.__done=false;look();};});
const run=async(label,fn,ms=100000)=>{await p.evaluate(fn);await p.waitForFunction(()=>window.__done,{timeout:ms,polling:100}).catch(()=>{});console.log(label.padEnd(52),JSON.stringify(await p.evaluate(()=>window.__m)));};
const boot=async()=>{await p.goto(t.base,{waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden) [data-shelf],#shelf:not(.hidden) [data-open]',{timeout:20000});await p.waitForFunction(()=>window.__pagesSignIns>0,{timeout:20000});await sleep(1500);};
const openNb=()=>window.__go(()=>document.querySelector('#nbBtn').click(),{list:()=>document.querySelectorAll('#nbList .hcard,#nbList .hwait').length>0,card1:()=>document.querySelector('#nbList .hpic img').src.length>0,
  card4:()=>document.querySelectorAll('#nbList .hpic img').length>=4,card20:()=>document.querySelectorAll('#nbList .hpic img').length>=20});
const tap=()=>window.__go(()=>document.querySelectorAll('#nbList .bmcard')[2].click(),{picture:()=>[...document.querySelectorAll('#peek:not(.hidden) img, body.pgon #pager .pgs img')].some(i=>i.complete&&i.naturalWidth>0),
  sharp:()=>[...document.querySelectorAll('#peek:not(.hidden) img, body.pgon #pager .pgs img')].some(i=>i.complete&&i.naturalWidth>=800),
  reader:()=>document.querySelector('#busy').classList.contains('hidden')&&!document.querySelector('#reader').classList.contains('hidden')});
p.on('console',m=>process.env.DEBUG&&console.log('  page:',m.text()));p.on('pageerror',e=>console.log('  error:',e.message));
await t.run(async()=>{
  await p.goto(t.base+'manifest.webmanifest');
  await p.evaluate((l,b)=>{localStorage.clear();localStorage.setItem('__lat',l);localStorage.setItem('__clat',5);localStorage.setItem('__bw',b);localStorage.setItem('__real','1');},RTT,BW);
  await p.emulateCPUThrottling(CPU);
  if(process.env.DEBUG){await p.goto(t.base);await sleep(6000);await p.screenshot({path:'/tmp/m.png'});console.log(await p.evaluate(()=>document.querySelector('#shelf').className+document.body.innerText.slice(0,300)));}
  await boot();await run('Notebook, first time on this device',openNb);
  await boot();await run('Notebook, later (its cards are kept here)',openNb);
  await run('bookmark tap, chapter not on this device',tap);
  await p.evaluate(()=>document.querySelector('#bHome').click());await sleep(800);
  await boot();await run('Notebook again',openNb);
  await run('bookmark tap, chapter on this device',tap);
});
