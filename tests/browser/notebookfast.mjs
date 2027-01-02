// The Notebook and a tapped manga bookmark on a slow connection (v95; Nhat, 2027-01-02: "notebook opens now. but still taking too
// long to load. also when select a manga bookmark it takes awhile to go there. probably because it tries to load full chapter
// first?"). Signed in (Firebase faked), chapters of 20 pages in 10 chunks. What this holds: the cards of chapters not on this
// device take a few chunks each, with the right picture and page number, and save nothing; the list is drawn from this device's
// marks before the server answers, and then follows the server; a tap shows the page before its chapter is in, then the reader on
// that page, with the chapter whole; no mark is written or changed on the way. tools/notebook-measure.mjs times it.
// Usage: node tests/browser/notebookfast.mjs [repo dir]   (SHOTS_DIR: notebook-peek-390.png)
import {join} from 'node:path';
import {start,sleep} from './lib.mjs';
import {FAKE,SDK} from './fakefirebase.mjs';

const t=await start('notebookfast',8810);
const {ok,vis,text}=t;const N=24,P=20,LES='m3';
await t.page.goto(t.base+'manifest.webmanifest');
// page k is 400+k wide, so a picture says which page it is
const pics=await t.page.evaluate(P=>Array.from({length:P},(_,k)=>{const c=document.createElement('canvas');c.width=400+k;c.height=600;const x=c.getContext('2d'),im=x.createImageData(c.width,600);let r=7+k;
  for(let i=0;i<im.data.length;i++) im.data[i]=i%4===3?255:(r=r*16807%2147483647)&255;x.putImageData(im,0,0);return c.toDataURL('image/jpeg',.6);}),P);
const seed=(pics,N,P,LES)=>{window.__seed=docs=>{
  const T=1700000000000,u='users/u1/';docs.set(u+'settings/app',{shelves:[{id:'s0',name:'Manga'}]});
  for(let i=0;i<N;i++){
    const id='m'+i,at=(i*7)%P,base={id,title:'Lantern Manga · '+(i+1)+'. Chapter',author:'',written:'',source:'',added:T+i,words:0};
    docs.set(u+'meta/'+id,{...base,writtenSort:'',shelf:'s0',secs:1,opened:0,progress:0,finished:false,hl:0,bm:1});
    docs.set(u+'marks/'+id,{base:true,pos:0,pg:0,maxP:0,done:[],bmm:{['k'+i]:{id:'k'+i,pid:'b'+at,at:T+1000+i}}});
    docs.set(u+'books/'+id,{...base,...(id===LES?{layout:'pages'}:{}),sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:P/2});
    for(let c=0;c<P/2;c++) docs.set(u+'books/'+id+'/chunks/'+c,{i:c,blocks:[0,1].map(j=>({id:'b'+(c*2+j),sec:0,t:'img',src:pics[c*2+j]}))});
  }};};
await t.page.close();const p=t.page=await t.newPage();
await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
await p.evaluateOnNewDocument(seed,pics,N,P,LES);
const set=o=>p.evaluate(o=>{for(const [k,v] of Object.entries(o)) v==null?localStorage.removeItem(k):localStorage.setItem(k,v);},o);
const boot=async()=>{await p.goto(t.base,{waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden) [data-shelf],#shelf:not(.hidden) [data-open]',{timeout:20000});await p.waitForFunction(()=>window.__pagesSignIns>0,{timeout:15000});};
const wait=(f,...a)=>p.waitForFunction(f,{timeout:20000},...a).then(()=>true,()=>false);
const full=n=>wait(n=>document.querySelectorAll('#nbList .hcard').length===n&&!document.querySelector('#nbList .hwait'),n);
const sent=()=>p.evaluate(()=>window.__sent.slice());
const cards=()=>p.$$eval('#nbList .bmcard',l=>l.map(c=>({book:c.dataset.book,pid:c.dataset.pid,label:c.querySelector('.hpic span').textContent})));
const marks=()=>p.evaluate(()=>JSON.stringify([...window.__fs].filter(([k])=>k.includes('/marks/')).map(([k,v])=>[k,v.hlm||null,v.bmm||null])));
const kept=()=>p.evaluate(()=>new Promise(s=>{const q=indexedDB.open('own-shelf-downloads',1);q.onupgradeneeded=()=>{q.result.createObjectStore('info');q.result.createObjectStore('books');};q.onsuccess=()=>{const g=q.result.transaction('books').objectStore('books').getAll();g.onsuccess=()=>{q.result.close();s(g.result.map(r=>r.doc.id+':'+r.doc.blocks.map(b=>b.id).join()));};};}));
const all=Array.from({length:P},(_,i)=>'b'+i).join();

await t.run(async()=>{
  await p.goto(t.base+'manifest.webmanifest');await p.evaluate(()=>localStorage.clear());
  await boot();const before=await marks();
  await p.click('#nbBtn');
  ok('the first page of cards comes up',await full(20));
  let s=await sent(),of=id=>s.filter(x=>x.startsWith(id+'/')).length;const plain=[...new Set(s.map(x=>x.split('/')[0]))].filter(x=>x!==LES);
  ok(`each card's chapter takes 3 of its 10 chunks at most (${s.length} for 20 cards)`,plain.length>=19&&plain.every(id=>of(id)<=3)&&new Set(s).size===s.length||console.log('  sent',s.join(' ')));
  const c=await cards();
  ok('every card has its page number',c.length===20&&c.every(x=>x.label==='Page '+(+x.pid.slice(1)+1))||console.log(c));
  ok('and nothing of those chapters is saved on this device',(await kept()).length===0);
  const ratio=await p.evaluate(async()=>{const o=[];for(const e of document.querySelectorAll('#nbList .bmcard')){const i=new Image();i.src=e.querySelector('img').src;await i.decode();o.push(Math.abs(i.height/i.width-600/(400+ +e.dataset.pid.slice(1)))<.004);}return o.every(Boolean);});
  ok('and its own picture',ratio);

  // the next session: the list doesn't wait for the server, then follows it
  await p.goto(t.base+'manifest.webmanifest');
  await p.evaluate(()=>{const c=new Set(JSON.parse(localStorage.getItem('__fc')));c.delete('users/u1/marks/m20');localStorage.setItem('__fc',JSON.stringify([...c]));}); // this one's marks were never read here
  await set({__lat:1500});await boot();await p.click('#nbBtn');
  const early=await wait(()=>document.querySelectorAll('#nbList .hcard').length>=19);
  const asked=await p.evaluate(()=>window.__log.some(e=>e.op==='list'&&e.path.endsWith('/marks')));
  ok('the cards are up before the server has answered',early&&!asked);
  ok('without the book whose marks this device never read',!(await cards()).some(x=>x.book==='m20'));
  // another device, meanwhile: m23's bookmark moves to another page, m22's goes, m21 gets a second
  await p.evaluate(()=>{const g=id=>window.__fs.get('users/u1/marks/'+id);g('m23').bmm={z1:{id:'z1',pid:'b19',at:1700000009000}};g('m22').bmm={};g('m21').bmm.z2={id:'z2',pid:'b2',at:1700000008000};});
  const changed=await marks();
  ok('then the server\'s marks are in: one moved, one gone, two added',await wait(()=>{const c=[...document.querySelectorAll('#nbList .bmcard')].map(e=>e.dataset.book+e.dataset.pid+e.querySelector('.hpic span').textContent);
    return !document.querySelector('#nbList .hwait')&&c[0]==='m23b19Page 20'&&c[1]==='m21b2Page 3'&&!c.some(x=>x.startsWith('m22'))&&c.some(x=>x.startsWith('m20b0'))&&c.filter(x=>x.startsWith('m21')).length===2&&c.filter(x=>x.startsWith('m23')).length===1;})||console.log(await cards()));
  ok('the count follows',(await text('#nbStats')).includes(`${N} bookmarks`)||console.log(await text('#nbStats')));
  ok('reading the Notebook changed no mark',(await marks())===changed);

  // a tap: the small copy, the page, the chapter
  await set({__lat:100,__bw:600000});await p.evaluate(()=>window.__sent.length=0);await boot();await p.click('#nbBtn');await full(20);await sleep(300);
  const tapped=(await cards()).find(x=>x.book==='m16'),k=+tapped.pid.slice(1),was=await marks(); // m16: page 13
  await p.evaluate(()=>{window.__saw=[];const look=()=>{const i=document.querySelector('#peek:not(.hidden) img'),w=i&&i.naturalWidth,l=window.__saw;if(w&&(!l.length||l.at(-1).w!==w)) l.push({w,reader:!document.querySelector('#reader').classList.contains('hidden'),chunks:window.__sent.filter(x=>x.startsWith('m16/')).length});requestAnimationFrame(look);};look();});
  await p.evaluate(()=>{window.__sent.length=0;document.querySelector('#nbList [data-book="m16"]').click();});
  await wait(w=>window.__saw.some(x=>x.w===w),400+k);
  if(process.env.SHOTS_DIR) await p.screenshot({path:join(process.env.SHOTS_DIR,'notebook-peek-390.png')});
  const open=await wait(()=>!document.querySelector('#reader').classList.contains('hidden')&&document.querySelector('#busy').classList.contains('hidden')&&document.querySelector('#peek').classList.contains('hidden'));
  const saw=await p.evaluate(()=>window.__saw);
  ok('the small copy shows at once, before any of the chapter',saw.length>=2&&saw[0].w===264&&saw[0].chunks===0||console.log(saw));
  ok('the page itself after one chunk, the reader not open yet',saw[1]&&saw[1].w===400+k&&saw[1].chunks===1&&!saw[1].reader||console.log(saw));
  ok('then the reader, on that page',open&&(await text('#barTitle small')).startsWith(`${k+1} / ${P}`)&&await p.$eval(`#pager .pgs[data-i="${k}"] img`,i=>i.naturalWidth)===400+k);
  s=await sent();ok('each chunk was read once',s.filter(x=>x.startsWith('m16/')).length===10&&new Set(s).size===s.length||console.log(s));
  await wait(()=>new Promise(r=>{const q=indexedDB.open('own-shelf-downloads',1);q.onsuccess=()=>{const g=q.result.transaction('info').objectStore('info').count();g.onsuccess=()=>{q.result.close();r(g.result>0);};};}));
  ok('the chapter is kept whole and in order',(await kept()).join()==='m16:'+all);
  ok('opening it changed no mark',(await marks())===was);

  // given up on the way: nothing stays over the screen
  await p.evaluate(()=>history.back());await p.waitForSelector('#notebook:not(.hidden)');await full(20);
  await p.evaluate(()=>document.querySelector('#nbList [data-book="m15"]').click());await p.waitForSelector('#peek:not(.hidden) img');
  await p.evaluate(()=>history.back());
  ok('Back while it loads: the page goes with it',await wait(()=>document.querySelector('#peek').classList.contains('hidden')&&document.querySelector('#busy').classList.contains('hidden'))&&!(await vis('#reader')));
  await sleep(300);ok('and doesn\'t come back with the next chunk',!(await vis('#peek')));

  // offline: what is kept shows, with its marks
  await set({__bw:null,__lat:null});await boot();
  await p.setOfflineMode(true);await p.evaluate(()=>document.querySelector('#nbBtn').click());
  ok('with no connection the kept cards still show',await wait(()=>document.querySelectorAll('#nbList .hcard').length>=18));
  await p.setOfflineMode(false);
});
