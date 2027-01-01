// Opening the Notebook with many marked manga chapters (v83): iPhone Safari ran out of memory on the Words tab, because every
// tab read every marked book whole, all at once. Words reads only books with coral highlights, Highlights three books at a time,
// small copies of the pages are kept, and a second opening reads no book again.
// Usage: node tests/browser/notebookload.mjs [repo dir]
import {start,sleep} from './lib.mjs';

const t=await start('notebookload',8265);
const {page,ok,text}=t;const N=24;
const boot=async q=>{await page.goto(t.base+q,{waitUntil:'domcontentloaded'});await page.waitForSelector('#shelf:not(.hidden),#notebook:not(.hidden)',{timeout:20000});};
const reads=()=>page.evaluate(()=>({n:window.__docs.length,max:window.__max,ids:window.__docs.join()}));
// every doc: read is recorded, and how many run at once (a read counts until its answer is in)
await page.evaluateOnNewDocument(()=>{window.__docs=[];window.__max=0;let now=0;const g=IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get=function(k){const r=g.call(this,k);if(String(k).startsWith('doc:')){window.__docs.push(k.slice(4));window.__max=Math.max(window.__max,++now);r.addEventListener('success',()=>now--);}return r;};});

await t.run(async()=>{
  await boot('').catch(()=>{});
  if(await page.$('#siLocal')&&await t.vis('#signin')){await page.click('#siLocal');await page.waitForSelector('#shelf:not(.hidden)');}
  await page.evaluate(async N=>{
    const c=document.createElement('canvas');c.width=800;c.height=1200;const x=c.getContext('2d'),im=x.createImageData(800,1200);let r=7;
    for(let i=0;i<im.data.length;i++) im.data[i]=i%4===3?255:(r=r*16807%2147483647)&255;
    x.putImageData(im,0,0);const big=c.toDataURL('image/jpeg',.6);window.__big=big.length;
    const db=await new Promise(s=>{const q=indexedDB.open('upwind',1);q.onsuccess=()=>s(q.result);}),tx=db.transaction('kv','readwrite'),st=tx.objectStore('kv');
    const sec=(title,words)=>[{i:0,heading:null,subs:[],words,title,auto:true}],T0=1700000000000;
    const put=(doc,state)=>{st.put(doc,'doc:'+doc.id);st.put({hl:[],bm:[],pos:0,maxP:0,done:[],...state},'state:'+doc.id);
      st.put({id:doc.id,title:doc.title,author:'',written:'',writtenSort:'',source:'',added:doc.added,shelf:'',words:doc.words,secs:1,opened:0,progress:0,finished:false,hl:(state.hl||[]).length,bm:(state.bm||[]).length},'meta:'+doc.id);};
    for(let i=0;i<N;i++) put({id:'m'+i,title:'Lantern Manga · '+(i+1),author:'',written:'',source:'',added:T0+i,words:0,sections:sec('Chapter',0),secLevel:1,notes:[],thanks:'',
      blocks:[0,1,2].map(k=>({id:'b'+k,sec:0,t:'img',src:big}))},{bm:[{id:'bm'+i,pid:'b1',at:T0+i}]});
    const text=id=>({id,title:'Salt '+id,author:'Anon',written:'',source:'',added:T0+100,words:600,sections:sec('One',600),secLevel:1,notes:[],thanks:'',blocks:[{id:'p0',sec:0,t:'p',text:'Lanterns glow along the road tonight. '+'Made-up filler words. '.repeat(40),marks:[],fns:[]}]});
    const hl=(id,color)=>({id,color,note:'',segs:[{pid:'p0',s:0,e:36}],at:T0+200});
    put(text('coral'),{hl:[hl('h1','coral')]});put(text('sky'),{hl:[hl('h2','sky')]});
    st.put({id:'w1',term:'lantern',meaning:'a lamp',examples:[{bookId:'sky',title:'Salt sky',pid:'p0',ws:0,we:8,text:'Lanterns glow along the road tonight.'}],added:T0},'word:w1');
    await new Promise(s=>{tx.oncomplete=s;});db.close();
  },N);

  await boot('?view=notebook&tab=words');
  const shown=await page.waitForFunction(()=>document.querySelector('#wdList').textContent.includes('lantern'),{timeout:10000}).then(()=>true,()=>false);
  const sorted=await page.waitForFunction(()=>/To sort \(1\)/.test(document.querySelector('#wdChips').textContent),{timeout:10000}).then(()=>true,()=>false);
  await sleep(500);let r=await reads();
  ok('Words shows its words, and To sort counts the coral highlight',shown&&sorted);
  ok('Words reads only the book with a coral highlight, no manga chapter',r.ids==='coral'||console.log('  read:',r));

  await page.click('#nbTabHl');
  await page.waitForFunction(n=>document.querySelectorAll('#nbList .hcard').length===n,{timeout:30000},N+2).catch(()=>{});
  r=await reads();
  ok('Highlights, opened from Words, lists every mark',(await page.$$('#nbList .hcard')).length===N+2&&(await text('#nbStats')).startsWith('2 highlights'));
  ok('it reads each other book once, at most three at a time',r.n===N+2&&r.max<=3||console.log('  read:',r.n,'at once:',r.max));
  const pic=await page.evaluate(async()=>{const l=[...document.querySelectorAll('#nbList .hpic img')],i=new Image();i.src=l[0].src;await i.decode();return {n:l.length,longest:Math.max(...l.map(i=>i.src.length)),w:i.width,h:i.height};});
  ok('each bookmarked page shows as a small copy, sharp at 88 px',pic.n===N&&pic.w===264&&pic.h===396&&pic.longest<15e4||console.log('  picture:',pic));

  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForFunction(n=>document.querySelectorAll('#nbList .hcard').length===n,{timeout:30000},N+2).catch(()=>{});
  ok('opening it again reads no book again',(await reads()).n===r.n&&(await page.$$('#nbList .hcard')).length===N+2);
  await page.click('#nbTabWd');
  ok('and To sort keeps its highlight',await t.until(()=>/To sort \(1\)/.test(document.querySelector('#wdChips').textContent)));
});
