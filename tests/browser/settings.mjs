// Settings on one screen: the version first, then Restore from backup and Back up shelf, then a row per section that opens in
// place, one at a time. On a phone nothing has to be scrolled to reach a row, Close or Save. Downloads shows the newest six
// and Show all. Account space: an estimate made from the server's counts, no book's text read; kept for a day, made again by
// Check again; offline it says so. Space on this device: what takes it up, and Remove all chapters, which leaves the account alone. Local mode has neither of the two. No sideways scroll at 320 px, 44 px rows.
// Usage: node tests/browser/settings.mjs [repo dir]
import {start,enterLocalMode} from './lib.mjs';
import {cloud} from './fakefirebase.mjs';

const t=await start('settings',8840);
const {ok,must,vis,text}=t;
const T0=1700000000000,MB=1048576,d={},dl=[];
for(let i=1;i<=11;i++){
  const id='m'+i,title=`Test Manga · ${i}. Part`;
  d['users/u1/meta/'+id]={id,title,author:'',written:'',writtenSort:'',source:'',added:T0+i,shelf:'',words:0,secs:1,opened:0,progress:.3,finished:false,hl:0,bm:0};
  d['users/u1/books/'+id]={id,title,words:0,nChunks:10};
  if(i<=10) dl.push({id,title,bytes:6*MB,saved:T0,opened:Date.now()-i*864e5});
}
const open=async p=>{await p.evaluate(()=>document.querySelector('#setBtn').click());await p.waitForSelector('#setM:not(.hidden)');};
const close=async p=>{await p.click('#setM [data-cancel]');await p.waitForSelector('#setM',{hidden:true});};
const openRows=p=>p.$$eval('#setM .st[open]',l=>l.map(e=>e.id).join());
const until=(p,fn,...a)=>p.waitForFunction(fn,{timeout:6000},...a).then(()=>true,()=>false);

await t.run(async()=>{
  await enterLocalMode(t,must);
  await open(t.page);
  ok('local mode: no Downloads and no Account space',!(await vis('#sDevice'))&&!(await vis('#sCloud')));
  ok('and the account row says where the books are',(await text('#acctV'))==='On this device only');

  const p=await cloud(t,'new');
  await p.evaluate(s=>{localStorage.setItem('__fs',JSON.stringify(s));localStorage.removeItem('__fc');},d);
  await p.evaluate(l=>new Promise(res=>{const r=indexedDB.open('own-shelf-downloads',1);r.onupgradeneeded=()=>{r.result.createObjectStore('info');r.result.createObjectStore('books');};
    r.onsuccess=()=>{const tx=r.result.transaction('info','readwrite');for(const x of l) tx.objectStore('info').put(x,'u1/'+x.id);tx.oncomplete=()=>{r.result.close();res();};};}),dl);
  const load=async()=>{await p.reload({waitUntil:'domcontentloaded'});await p.waitForSelector('[data-open="m1"]');};
  await load();await open(p);
  ok('Account space: 11 chapters of 10 pieces, 6 MB each, is about 66 MB',await until(p,()=>document.querySelector('#czV').textContent==='66 MB of 1 GB'));
  ok('no book’s text was read for it',await p.evaluate(()=>!JSON.parse(localStorage.getItem('__fc')||'[]').some(x=>/\/chunks\//.test(x))&&!window.__memReads&&window.__aggs===6));
  await until(p,()=>document.querySelector('#dlV').textContent);
  ok('each row shows its state: 60 MB on this device, the Look',(await text('#dlV',p))==='60 MB'&&(await text('#lookV',p))==='Leather & vellum');
  const at=await p.evaluate(()=>{const y=q=>document.querySelector(q).getBoundingClientRect(),g=document.querySelector('.set-body');
    return {order:['#setH','#sVersion','#restoreBtn','#sDevice','#trashBtn','#sLooks','#sAcct','#sSave'].map(q=>document.querySelector(q)).every((e,i,l)=>!i||!!(l[i-1].compareDocumentPosition(e)&4)),
      left:y('#restoreBtn').right<=y('#backupBtn').left,scroll:g.scrollHeight-g.clientHeight,foot:y('#sSave').bottom<=innerHeight};});
  ok('the version comes first, then Restore, left of Back up shelf',at.order&&at.left);
  ok('on a phone it all fits: nothing to scroll',at.scroll<=1&&at.foot);
  ok('every section starts closed',(await openRows(p))==='');

  await p.click('#sDevice summary');
  ok('a row opens in place: the newest 6 of 10 chapters, and Show all',(await openRows(p))==='sDevice'&&(await p.$$('#dlList .dl-row')).length===6&&(await text('#dlAll',p))==='Show all 10');
  ok('what takes up the space: the chapters by size, and the total in words',await until(p,()=>/^Downloaded chapters and books60 MB/.test(document.querySelector('#dvList').textContent)&&/This device holds about 6\d MB, as estimated/.test(document.querySelector('#sDevInfo').textContent)));
  await p.click('#dlAll');
  ok('Show all lists the rest',await until(p,()=>document.querySelectorAll('#dlList .dl-row').length===10)&&!(await vis('#dlAll',p)));
  await p.evaluate(()=>document.querySelector('#sPlates summary').scrollIntoView());await p.click('#sPlates summary');
  ok('opening another closes it, and the one opened is in sight',await until(p,()=>{const o=document.querySelectorAll('#setM .st[open]'),g=document.querySelector('.set-body').getBoundingClientRect(),y=document.querySelector('#sPlates').getBoundingClientRect().top;return o.length===1&&o[0].id==='sPlates'&&y>=g.top&&y<g.bottom-100;}));
  ok('Close and Save stay in sight while a section is open',await p.evaluate(()=>{const r=document.querySelector('#sSave').getBoundingClientRect();return r.bottom<=innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2).id==='sSave';}));
  await p.setViewport({width:320,height:640,deviceScaleFactor:1});
  ok('320 px: no sideways scroll, rows at least 44 px',await p.evaluate(()=>{const g=document.querySelector('.set-body');return g.scrollWidth<=g.clientWidth+1&&[...document.querySelectorAll('#setM .st:not(.hidden)>summary,#trashBtn,#restoreBtn,#backupBtn')].every(e=>e.getBoundingClientRect().height>=44);}));
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});
  await close(p);

  const aggs=()=>p.evaluate(()=>window.__aggs||0);
  await load();await open(p);
  ok('opened again the same day: the estimate is there, nothing asked',(await text('#czV',p))==='66 MB of 1 GB'&&(await aggs())===0);
  await p.evaluate(()=>localStorage.setItem('__aggfail','1'));await p.click('#czGo');
  ok('a check that fails says so and keeps the last estimate',await until(p,()=>/66 MB.*Couldn’t check\. Try again\.$/.test(document.querySelector('#czTxt').textContent)));
  // far over the free plan
  await close(p);await p.evaluate(()=>{localStorage.removeItem('__aggfail');localStorage.removeItem('upwind:cloudSize');const s=JSON.parse(localStorage.getItem('__fs'));s['users/u1/books/big']={id:'big',nChunks:12000};localStorage.setItem('__fs',JSON.stringify(s));});
  await load();await open(p);
  ok('7 GB: the row and the line say it is over the free 1 GB, in the warning colour',await until(p,()=>/^7\.1 GB, over 1 GB$/.test(document.querySelector('#czV').textContent)&&/over the free 1 GB/.test(document.querySelector('#czTxt').textContent)&&document.querySelector('#sCloud').classList.contains('over')));
  ok('and the row’s words are not cut',await p.evaluate(()=>{const e=document.querySelector('#czV');return e.scrollWidth<=e.clientWidth;}));
  await p.evaluate(()=>localStorage.removeItem('upwind:cloudSize'));
  await until(p,()=>!document.querySelector('#czGo').disabled);await p.click('#czGo');
  ok('Check again asks the server',await until(p,()=>window.__aggs===12&&/Checked just now\.$/.test(document.querySelector('#czTxt').textContent)));

  // ---- Remove all chapters: this device only, nothing else touched
  await p.evaluate(()=>{localStorage.setItem('upwind:dlQ',JSON.stringify({uid:'u1',ids:['m11'],total:1,tries:0}));});
  const before=await p.evaluate(()=>localStorage.getItem('__fs'));
  await p.evaluate(()=>document.querySelector('#sDevice summary').scrollIntoView());await p.click('#sDevice summary');
  const ask=async b=>{await p.click('#dlClear');await p.waitForSelector('#confirmM:not(.hidden)');await p.click(b);await p.waitForSelector('#confirmM',{hidden:true});};
  await ask('#confirmM [data-cancel]');
  ok('Remove all chapters asks first; Cancel keeps them',/^10 chapters/.test(await text('#dlTotal',p)));
  await ask('#cfGo');
  ok('then all are gone from this device, and so is the button',await until(p,()=>/No chapters are saved/.test(document.querySelector('#dlTotal').textContent)&&document.querySelector('#dlClear').classList.contains('hidden')&&!document.querySelector('#dlList').children.length));
  ok('the account is as it was, and the books are on the shelf',(await p.evaluate(()=>localStorage.getItem('__fs')))===before&&(await p.$$('[data-open^="m"]')).length>0);
  // a browser that can't say how much is used (iOS before 17)
  await p.evaluateOnNewDocument(()=>{Object.defineProperty(navigator.storage,'estimate',{value:undefined});});
  await load();await open(p);await p.click('#sDevice summary');
  ok('no estimate from the browser: it says so, and still shows what it can count',await until(p,()=>/doesn’t say/.test(document.querySelector('#sDevInfo').textContent)&&/^Downloaded chapters and booksNone/.test(document.querySelector('#dvList').textContent)));
});
