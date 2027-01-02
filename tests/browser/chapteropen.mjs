// Opening a chapter that isn't on this device, from the shelf, on a slow connection (v97; Nhat, 2027-01-02: "yotsuba chapter 1 still
// taking too long to load", "roughly more than 1 min. i think because we try to load whole chapter"). Signed in (Firebase faked; reads made together are
// answered together, as the real SDK's are), 20 pages in 10 chunks. What this holds: a chapter slower than the time limit for a dead
// connection is not begun again; its page shows before the rest is in, at the place last read, and the pages after it can be swiped
// to, by a swipe, a click or a key (Nhat, 2027-01-02, on a Mac: "i see maybe loading 10/20 but i cannot go next"), and a page not in yet
// says so, then shows; the same for a next chapter that was being read ahead; the reader opens where the reader had got to; nothing of the book is saved before it is whole; a lesson's text pages show too.
// Usage: node tests/browser/chapteropen.mjs [repo dir]   (SHOTS_DIR: chapter-loading-390.png, chapter-loading-lesson-390.png)
import {join} from 'node:path';
import {start} from './lib.mjs';
import {FAKE,SDK} from './fakefirebase.mjs';

const t=await start('chapteropen',8830);
const {ok,vis,text}=t;const P=20;
await t.page.goto(t.base+'manifest.webmanifest');
// page k is 400+k wide, so a picture says which page it is
const pics=await t.page.evaluate(P=>Array.from({length:P},(_,k)=>{const c=document.createElement('canvas');c.width=400+k;c.height=600;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,400,600);g.addColorStop(0,'#fff');g.addColorStop(1,'#99a');x.fillStyle=g;x.fillRect(0,0,500,600);x.fillStyle='#223';x.font='90px serif';x.fillText('Page '+(k+1),60,320);return c.toDataURL('image/jpeg',.8);}),P);
const seed=(pics,P)=>{window.__seed=docs=>{
  const T=1700000000000,u='users/u1/';docs.set(u+'settings/app',{shelves:[]});
  const put=(id,title,blocks,per,st={},head={})=>{
    const base={id,title,author:'',written:'',source:'',added:T,words:0},n=Math.ceil(blocks.length/per);
    docs.set(u+'meta/'+id,{...base,writtenSort:'',shelf:'',secs:1,opened:0,progress:0,finished:false,hl:0,bm:0});
    docs.set(u+'marks/'+id,{base:true,pos:0,pg:0,maxP:0,done:[],...st});
    docs.set(u+'books/'+id,{...base,...head,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:n});
    for(let c=0;c<n;c++) docs.set(u+'books/'+id+'/chunks/'+c,{i:c,blocks:blocks.slice(c*per,c*per+per).map(b=>b.src?{...b,pad:'x'.repeat(60000)}:b)});
  };
  const img=(k,i=k)=>({id:'b'+i,sec:0,t:'img',src:pics[k]});
  put('s1','Tale · 1. One',pics.slice(0,4).map((_,k)=>img(k)),4);put('s2','Tale · 2. Two',pics.map((_,k)=>img(k)),2);put('new','Lantern one',pics.map((_,k)=>img(k)),2);put('out','Lantern three',pics.map((_,k)=>img(k)),2);put('mid','Lantern two',pics.map((_,k)=>img(k)),2,{pg:7,maxP:.4,bmm:{k1:{id:'k1',pid:'b3',at:T}}});
  const les=[];for(let k=0;k<6;k++){les.push(img(k,les.length));for(const [l,x] of [['jp','犬がいる'],['mean','There is a dog '+k],['q','Which one '+k],['a','Secret '+k]]) les.push({id:'b'+les.length,sec:0,t:'p',text:x,les:l,marks:[],fns:[]});}
  put('les','Lantern lesson',les,4,{},{layout:'pages'});
  for(const id of ['s1','s2']) docs.get(u+'meta/'+id).shelf='sh';docs.get(u+'settings/app').shelves.push({id:'sh',name:'Tales'});
  // pages with their lines as text, split between two chunks; the place saved counts the lines as a page (v104): 1 is the first page's lines, 4 the fourth's
  const line=(k,l)=>({id:`t01${k}-${l}`,sec:0,t:'p',text:`いぬ ${k}.${l}`,marks:[],fns:[]}),lin=[0,1,2,3,4,5].flatMap(k=>[img(k),...(k%2?[]:[line(k,1),line(k,2),line(k,3)])]);
  put('lin','Lantern lines',lin,3,{pg:1},{layout:'pages'});
  for(const k of ['new','mid','les','lin','out','s2']) for(const [p,v] of docs) if(p.startsWith(u+'books/'+k+'/chunks/')) v.blocks.forEach(b=>{if(b.pad) b.src+='#'+b.pad,delete b.pad;}); // (a data URL's fragment: weight without decoding)
};};
await t.page.close();const p=t.page=await t.newPage();
await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
await p.evaluateOnNewDocument(seed,pics,P);
const wait=(f,...a)=>p.waitForFunction(f,{timeout:12000},...a).then(()=>true,()=>false);
const boot=async()=>{await p.goto(t.base+'manifest.webmanifest');await p.evaluate(async()=>{await new Promise(r=>{const q=indexedDB.deleteDatabase('own-shelf-downloads');q.onsuccess=q.onerror=q.onblocked=()=>r();});localStorage.clear();for(const [k,v] of Object.entries({__lat:60,__bw:350000,__together:1,'upwind:pgStall':1500})) localStorage.setItem(k,v);});
  await p.goto(t.base,{waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden) [data-open="new"]',{timeout:20000});await p.waitForFunction(()=>window.__pagesSignIns>0,{timeout:15000});await p.evaluate(()=>{window.__sent.length=0;});};
const tap=id=>p.evaluate(id=>document.querySelector(`[data-open="${id}"]`).click(),id);
const shown=()=>p.evaluate(()=>{const b=document.querySelector('#peek'),i=Math.round(Math.abs(b.scrollLeft)/b.clientWidth),s=b.children[i],m=s&&s.querySelector('img');return {i,w:m?m.naturalWidth:0,text:s?s.textContent:'',n:b.children.length,reader:!document.querySelector('#reader').classList.contains('hidden'),chunks:window.__sent.length};});
const peek=()=>wait(()=>!document.querySelector('#peek').classList.contains('hidden'));
const open=()=>wait(()=>!document.querySelector('#reader').classList.contains('hidden')&&document.querySelector('#busy').classList.contains('hidden')&&document.querySelector('#peek').classList.contains('hidden'));
const swipeTo=i=>p.evaluate(i=>{const b=document.querySelector('#peek');b.scrollTo({left:-i*b.clientWidth});},i);
const rec=id=>p.evaluate(id=>JSON.stringify(window.__fs.get('users/u1/marks/'+id)),id);

await t.run(async()=>{
  await boot();const was=await rec('new');
  await tap('new');ok('the first page shows',await peek());let s=await shown();
  ok('before the chapter is in, and before the reader',s.w===400&&s.chunks<=4&&!s.reader||console.log(s));
  await wait(()=>document.querySelectorAll('#peek .pks').length>=5);
  ok('with how much has come: "'+await text('#busy>div')+'"',/^Loading… \d+ of 10/.test(await text('#busy>div')));
  await swipeTo(3);ok('a swipe goes on to the pages that are in',await wait(()=>document.querySelector('#peek').children[3].querySelector('img')?.naturalWidth===403));
  if(process.env.SHOTS_DIR) await p.screenshot({path:join(process.env.SHOTS_DIR,'chapter-loading-390.png')});
  ok('nothing of the book is saved meanwhile',(await rec('new'))===was&&!(await vis('#reader')));
  ok('the reader opens on the page swiped to',await open()&&(await text('#barTitle small'))==='4 / 20'||console.log(await text('#barTitle small')));
  const sent=await p.evaluate(()=>window.__sent.slice());
  ok('a chapter slower than the time limit is not begun again: each chunk came once',sent.length===10&&new Set(sent).size===10||console.log(sent));
  ok('and the place is saved from there',await wait(()=>window.__fs.get('users/u1/marks/new').pg===3));

  // at the place last read
  await boot();await tap('mid');await peek();s=await shown();
  ok('a chapter begun before shows the page last read first',s.w===407&&s.chunks<=5||console.log(s));
  ok('and opens there, its bookmark as it was',await open()&&(await text('#barTitle small'))==='8 / 20'&&JSON.parse(await rec('mid')).bmm.k1.pid==='b3');

  // turned with the keys and the mouse, past what has come, and back
  const at=f=>wait(f=>{const b=document.querySelector('#peek'),s=b.children[Math.round(Math.abs(b.scrollLeft)/b.clientWidth)],m=s&&s.querySelector('img');return f==='wait'?s&&s.textContent==='Loading this page…':m&&m.naturalWidth===f;},f);
  const slow=async bw=>{await boot();await p.evaluate(bw=>{localStorage.setItem('__bw',bw);localStorage.setItem('upwind:pgStall',9000);},bw);await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('#shelf:not(.hidden) [data-open="new"]');await p.waitForFunction(()=>window.__pagesSignIns>0);};
  await slow(150000);await p.setViewport({width:1280,height:800});
  await tap('new');await peek();
  // Safari moves a right-to-left strip by what is added at its end, so the page turned by itself as the chapter came (Nhat, 2027-01-03: "allow
  // turning while loading, not auto turn to the current loading page"). Chrome doesn't: what can be held here is that the strip never grows.
  await p.evaluate(()=>{const b=document.querySelector('#peek');window.__w=new Set();(function f(){if(!b.classList.contains('hidden')) window.__w.add(b.scrollWidth);requestAnimationFrame(f);})();});
  await p.keyboard.press('ArrowLeft');ok('the left arrow goes on (right to left)',await at(401));
  await p.keyboard.press('ArrowRight');ok('the right one goes back',await at(400));
  await p.keyboard.press(' ');ok('Space goes on',await at(401));
  await p.keyboard.press('PageDown');ok('a page not in yet says it is loading',await at('wait'));
  if(process.env.SHOTS_DIR) await p.screenshot({path:join(process.env.SHOTS_DIR,'chapter-loading-wait-1280.png')});
  ok('and shows by itself once it has come, before the chapter is in',await at(402)&&!(await vis('#reader')));
  await p.mouse.click(100,400);ok('a click on the left goes on',await at(403));
  await p.mouse.click(1200,400);ok('and on the right goes back',await at(402));
  ok('the strip keeps its length while the pages come in',await p.evaluate(()=>window.__sent.length>=5&&window.__w.size===1)||console.log(await p.evaluate(()=>[...window.__w])));
  ok('the reader opens on that page',await open()&&(await text('#barTitle small'))==='3 / 20'||console.log(await text('#barTitle small')));

  await slow(150000);await tap('mid');await peek();await p.keyboard.press('ArrowRight');
  ok('back from the page last read: the one before it',await at(406));
  await p.keyboard.press('ArrowRight');await p.keyboard.press('ArrowRight');await p.keyboard.press('ArrowRight');ok('and further back, one that is loading',await at('wait'));
  ok('which opens in the reader if the chapter is in first',await open()&&(await text('#barTitle small'))==='4 / 20'||console.log(await text('#barTitle small')));

  // the next chapter, opened while it is being read ahead (the chapter before has 4 pages: that starts at its second)
  await slow(150000);await tap('s1');await open();
  await p.keyboard.press('ArrowLeft');await p.waitForFunction(()=>window.__sent.some(x=>x.startsWith('s2/')));
  await p.evaluate(()=>new Promise(r=>setTimeout(r,800))); // just after a chapter opens, the slide beyond isn't taken (PG_CARRY)
  for(let i=0;i<3;i++) await p.keyboard.press('ArrowLeft');
  ok('the next chapter, already on its way, shows its page too',await peek()&&await at(400));
  await p.keyboard.press('ArrowLeft');ok('and turns',await at(401));
  ok('not the chapter left behind, whose place stays',await wait(()=>window.__fs.get('users/u1/marks/s1').pg!==0)&&JSON.parse(await rec('s1')).pg===3||console.log(await rec('s1')));
  ok('each of its chunks read once',await open()&&(await text('#barTitle small'))==='2 / 20'&&(await p.evaluate(()=>{const l=window.__sent.filter(x=>x.startsWith('s2/'));return l.length===10&&new Set(l).size===10;})));
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});

  // a lesson
  // a page with its lines below it, as it loads and then in the reader
  await boot();await tap('lin');await peek();
  ok('a page shows with its lines below it, also those in the next chunk',await wait(()=>{const s=document.querySelector('#peek').children[0];return s.querySelector('img')?.naturalWidth===400&&s.querySelectorAll('.pgtext .hp').length===3;})&&(await shown()).w===400);
  ok('the next page is a picture, not the lines',await wait(()=>document.querySelector('#peek').querySelectorAll('.pks:not(.wait)').length>=2)&&await p.evaluate(()=>!document.querySelector('#peek').children[1].classList.contains('txt')));
  await swipeTo(1);ok('the reader opens on the page swiped to, the lines no page',await open()&&(await text('#barTitle small'))==='2 / 6'||console.log(await text('#barTitle small')));
  ok('and its place is saved as it was counted before',await wait(()=>window.__fs.get('users/u1/marks/lin').pg===2));
  await boot();await tap('les');await peek();await wait(()=>document.querySelectorAll('#peek .pks:not(.wait)').length>=2);await swipeTo(1);
  await wait(()=>Math.round(Math.abs(document.querySelector('#peek').scrollLeft)/innerWidth)===1);s=await shown();
  if(process.env.SHOTS_DIR) await p.screenshot({path:join(process.env.SHOTS_DIR,'chapter-loading-lesson-390.png')});
  ok('a lesson\'s text page shows, its answer left out',s.text.includes('犬がいる')&&s.text.includes('Which one 0')&&!s.text.includes('Secret')||console.log(s));
  ok('and the reader opens on it',await open()&&(await text('#barTitle small')).startsWith('2 / 12')||console.log(await text('#barTitle small')));
  // given up: a chapter not opened above, since those are on the device by now
  await boot();await p.evaluate(()=>{localStorage.setItem('__bw',100000);localStorage.setItem('upwind:pgStall',9000);});await p.reload({waitUntil:'domcontentloaded'});
  await p.waitForSelector('#shelf:not(.hidden) [data-open="out"]');await p.waitForFunction(()=>window.__pagesSignIns>0);
  await tap('out');ok('a slow one shows its page too',await peek());await p.waitForSelector('#busyOut:not(.hidden)',{timeout:8000});await p.click('#busyOut');
  ok('Cancel takes the pages away and leaves the shelf',await wait(()=>document.querySelector('#peek').classList.contains('hidden')&&document.querySelector('#busy').classList.contains('hidden'))&&await vis('#shelf')&&!(await vis('#reader')));
});
