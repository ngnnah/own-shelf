// Opening the Notebook with many marked manga chapters (v83): iPhone Safari ran out of memory on the Words tab, because every
// tab read every marked book whole, all at once. Words reads only books with coral highlights, Highlights a page of
// 20 marks at a time, two books at once (v84); small copies of the pages are kept on the device, so a reload or a second opening reads no book again.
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

  const cards=()=>page.$$eval('#nbList .hcard',c=>c.length),has=n=>page.waitForFunction(n=>document.querySelectorAll('#nbList .hcard').length===n&&!document.querySelector('#nbList .hwait'),{timeout:30000},n).then(()=>true,()=>false);
  await page.setViewport({width:390,height:600});
  await page.click('#nbTabHl');const one=await has(20);await sleep(300);
  r=await reads();
  ok('Highlights, opened from Words, draws the newest 20 marks',one&&(await text('#nbMore'))===`Show more · 20 of ${N+2}`);
  ok('and counts every mark before its book is read',(await text('#nbStats'))===`2 highlights · 0 notes · ${N+2} books · ${N} bookmarks`&&(await text('#nbChips .chip'))===`All ${N+2}`);
  ok('it reads only the books of those 20, two at a time at most',r.n===20&&r.max<=2||console.log('  read:',r.n,'at once:',r.max));
  const pic=await page.evaluate(async()=>{const l=[...document.querySelectorAll('#nbList .hpic img')],i=new Image();i.src=l[0].src;await i.decode();return {n:l.length,longest:Math.max(...l.map(i=>i.src.length)),w:i.width,h:i.height};});
  ok('each bookmarked page shows as a small copy, sharp at 88 px',pic.n===18&&pic.w===264&&pic.h===396&&pic.longest<15e4||console.log('  picture:',pic));
  await page.evaluate(()=>{document.querySelector('#nbList').children[0].mark=1;scrollTo(0,document.documentElement.scrollHeight);});
  ok('scrolling to the end brings the rest, and Show more goes',await has(N+2)&&!(await t.vis('#nbMore'))&&(await reads()).n===N+2);
  ok('the cards already there are the same elements',await page.evaluate(()=>document.querySelector('#nbList').children[0].mark===1));

  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await has(20);
  ok('opening it again reads no book again',(await reads()).n===N+2);
  await page.click('#nbTabWd');
  ok('and To sort keeps its highlight',await t.until(()=>/To sort \(1\)/.test(document.querySelector('#wdChips').textContent)));

  // a reload (Safari's own, after it ran out of memory) goes on from what the device kept
  await boot('?view=notebook');await has(20);
  ok('after a reload no book is read again',(await reads()).n===0);
  await page.type('#nbQ','Lantern Manga · 3');
  ok('a search looks in every book, past the 20 shown',await page.waitForFunction(()=>{const c=[...document.querySelectorAll('#nbList .hcard .sec b')].map(b=>b.textContent);return c.length===3&&['3','13','23'].every(n=>c.includes('Lantern Manga · '+n))&&!document.querySelector('.nb-busy');},{timeout:10000}).then(()=>true,()=>false));

  // killed halfway: what was read stays read
  await page.evaluate(()=>new Promise(s=>{const q=indexedDB.deleteDatabase('own-shelf-libix');q.onsuccess=q.onerror=q.onblocked=s;}));
  await boot('?view=notebook');await page.waitForFunction(()=>window.__docs.length>=6,{timeout:10000});
  await boot('?view=notebook');await has(20);const half=(await reads()).n;
  ok(`stopped after a few books, the next opening reads only the others (${half} of 20)`,half>0&&half<=16);

  // a changed mark is read again, a removed book leaves the device copy
  await page.evaluate(()=>new Promise(s=>{const q=indexedDB.open('upwind',1);q.onsuccess=()=>{const tx=q.result.transaction('kv','readwrite'),k=tx.objectStore('kv'),g=k.get('state:sky');g.onsuccess=()=>{g.result.hl[0].note='A new note.';k.put(g.result,'state:sky');};k.delete('meta:m5');k.delete('doc:m5');k.delete('state:m5');tx.oncomplete=()=>{q.result.close();s();};};}));
  await boot('?view=notebook');await has(20);await sleep(300);
  ok('a mark changed since is read again, with its note',(await text('#nbList')).includes('A new note.')&&(await reads()).ids.includes('sky'));
  ok('a book removed since leaves the copy on this device',await page.evaluate(()=>new Promise(s=>{const q=indexedDB.open('own-shelf-libix');q.onsuccess=()=>{const g=q.result.transaction('ix').objectStore('ix').getAllKeys();g.onsuccess=()=>{q.result.close();s(g.result.some(k=>k.startsWith('nb:'))&&!g.result.some(k=>k.endsWith('|m5')));};};})));
});
