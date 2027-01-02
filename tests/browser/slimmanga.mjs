// Finished manga cut down to its marked pages, to free up storage (Nhat, 2027-01-02: "these are the ones i finished so we could keep the
// bookmarked pages, the rest could remove to free up storage"). Signed in (Firebase faked), six made-up chapters of 12 pages in 6 chunks: what
// the dialog says stays and goes, chapters not finished and lessons left alone, the "yes", saving to files first, the cloud after it, the marks
// untouched, a run that fails midway and is taken up again, the chapter's note and page numbers, a tapped bookmark, the Notebook, another
// device's old copy, and the chapters picked by hand.
// Usage: node tests/browser/slimmanga.mjs [repo dir]   (SHOTS_DIR: slim-*.png)
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {start,waitForFile} from './lib.mjs';
import {FAKE,SDK} from './fakefirebase.mjs';

const t=await start('slimmanga',8850);
const {ok}=t,P=12;
await t.page.goto(t.base+'manifest.webmanifest');
// page k is 400+k wide, so a picture says which page it is
const pics=await t.page.evaluate(P=>Array.from({length:P},(_,k)=>{const c=document.createElement('canvas');c.width=400+k;c.height=600;const x=c.getContext('2d');x.fillStyle=`hsl(${k*30} 60% 70%)`;x.fillRect(0,0,c.width,600);x.fillStyle='#222';x.font='60px serif';x.fillText('Page '+(k+1),100,300);return c.toDataURL('image/jpeg',.6);}),P);
// m0: bookmarks on pages 3 and 9, a highlight with a note on 9 and one on 5; m1: nothing marked; m2: a bookmark on page 12; m3: not finished; m4: a lesson; m5: finished, page 1
const seed=(pics,P)=>{window.__seed=docs=>{
  const T=1700000000000,u='users/u1/',saved=JSON.parse(localStorage.getItem('__world')||'null');if(saved){for(const [k,v] of saved) docs.set(k,v);return;}
  docs.set(u+'settings/app',{shelves:[{id:'s0',name:'Lantern Manga'}]});
  const bm={m0:[2,8],m2:[11],m3:[4],m4:[1],m5:[0]};
  for(let i=0;i<6;i++){
    const id='m'+i,base={id,title:'Lantern Manga · '+(i+1)+'. Chapter',author:'',written:'',source:'',added:T+i,words:0,color:1},fin=i!==3;
    docs.set(u+'meta/'+id,{...base,writtenSort:'',shelf:'s0',score:i?0:6,secs:1,opened:0,progress:fin?1:.4,finished:fin,hl:i?0:2,bm:(bm[id]||[]).length});
    docs.set(u+'marks/'+id,{base:true,pos:0,pg:fin?11:4,maxP:fin?1:.4,finished:fin,shelf:'s0',...(i?{}:{score:6}),done:[],bmm:Object.fromEntries((bm[id]||[]).map((p,j)=>['k'+i+j,{id:'k'+i+j,pid:'b'+p,at:T+1000+i*10+j}])),
      hlm:i?{}:{h0:{id:'h0',color:'sun',note:'the lantern goes out',img:true,segs:[{pid:'b8',s:0,e:0}],at:T},h1:{id:'h1',color:'sky',note:'',img:true,segs:[{pid:'b4',s:0,e:0}],at:T}}});
    docs.set(u+'books/'+id,{...base,...(i===4?{layout:'pages'}:{}),sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:true}],secLevel:1,notes:[],thanks:'',nChunks:P/2});
    for(let c=0;c<P/2;c++) docs.set(u+'books/'+id+'/chunks/'+c,{i:c,blocks:[0,1].map(j=>({id:'b'+(c*2+j),sec:0,t:'img',src:pics[c*2+j]}))});
  }};};
await t.page.close();const p=t.page=await t.newPage();
await p.setBypassServiceWorker(true);await p.setRequestInterception(true);
p.on('request',r=>{const m=r.url().match(SDK);if(m) return r.respond({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:FAKE[m[1]]});r.continue();});
await p.evaluateOnNewDocument(seed,pics,P);
const wait=(f,...a)=>p.waitForFunction(f,{timeout:15000},...a).then(()=>true,()=>false);
const boot=async(q='')=>{await p.goto(t.base+q,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__pagesSignIns>0,{timeout:15000});};
// the server as it is now, for the next load (a reload builds it again)
const keep=()=>p.evaluate(()=>localStorage.setItem('__world',JSON.stringify([...window.__fs])));
const chunks=id=>p.evaluate(id=>[...window.__fs.keys()].filter(k=>k.startsWith(`users/u1/books/${id}/chunks/`)).length,id);
const get=k=>p.evaluate(k=>window.__fs.get('users/u1/'+k),k);
const blocks=id=>p.evaluate(id=>[...window.__fs].filter(([k])=>k.startsWith(`users/u1/books/${id}/chunks/`)).flatMap(([,v])=>v.blocks.map(b=>b.id)).join(),id);
const marks=()=>p.evaluate(()=>JSON.stringify([...window.__fs].filter(([k])=>k.includes('/marks/'))));
const txt=s=>p.$eval(s,e=>e.textContent);
const shown=s=>p.$eval(s,e=>e.offsetParent!==null);
const shot=n=>process.env.SHOTS_DIR?p.screenshot({path:join(process.env.SHOTS_DIR,n)}):0;
const ready=()=>wait(()=>!document.querySelector('#slAsk').classList.contains('hidden'));
const idle=()=>wait(()=>/ done\./.test(document.querySelector('#slTxt').textContent));
const shelfDialog=async()=>{await p.evaluate(()=>document.querySelector('#shelfBody .sl-name').click());await p.waitForSelector('#shelfM:not(.hidden)');};

await t.run(async()=>{
  await p.goto(t.base+'manifest.webmanifest');await p.evaluate(()=>localStorage.clear());
  await boot();await p.waitForSelector('#shelfBody .sl-name');const before=await marks();

  // the dialog
  await shelfDialog();ok('a shelf of manga offers to keep only the marked pages',await shown('#shSlim'));
  await p.click('#shSlim');ok('it looks at the chapters first',await ready());
  ok('only finished chapters, and it says which',/^4 chapters: Lantern Manga · 1\. Chapter/.test(await txt('#slWhat'))||console.log(await txt('#slWhat')));
  ok('what stays: each marked page counted once',(await txt('#slStay')).startsWith('5 marked pages, and every chapter’s place')||console.log(await txt('#slStay')));
  ok('what goes, with a size',/All the other pages.*roughly \d/.test(await txt('#slGoes')));
  ok('the lesson stays whole, the unfinished one waits for its box',(await txt('#slLeft'))==='1 lesson chapter stays whole.'&&(await txt('#slAllT'))==='Also the 1 chapter not marked as finished'&&!await p.$eval('#slAll',e=>e.checked));
  ok('it warns that this can be the only copy',(await txt('.sl-warn')).includes('can’t be undone'));
  ok('nothing runs without "yes"',await p.$eval('#slGo',b=>b.disabled));
  ok('no sideways scroll',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#slimM .dlg').scrollWidth<=document.querySelector('#slimM .dlg').clientWidth));
  await shot('slim-dialog-390.png');
  // files first
  await p.click('#slSave');const f=await waitForFile(t.dl,/lantern-manga.*\.json$/);
  const file=f&&JSON.parse(readFileSync(join(t.dl,f),'utf8'));
  ok('Save to files first saves those chapters whole, marks and all',file&&file.books.length===4&&file.books.every(b=>b.doc.blocks.length===P)&&file.books.some(b=>b.state.hl.length===2)||console.log(f));
  ok('and says so, without counting as a backup of the shelf',await wait(()=>/4 chapters saved in 1 file/.test(document.querySelector('#slSaved').textContent))&&!(await get('settings/app')).lastBackup);

  // no connection midway
  await p.evaluate(()=>{const w=window.__fs,n=()=>{if(window.__txs>=1) localStorage.setItem('__txfail','unavailable');else setTimeout(n,1);};n();});
  await p.type('#slInput','yes');await p.click('#slGo');await idle();
  const done1=(await Promise.all(['m0','m1','m2','m5'].map(chunks))).filter(n=>n===1).length;
  ok('a lost connection stops it: some chapters done, the rest whole',/^Stopped: no answer from the server\. \d of 4 chapters done\. The rest are as they were/.test(await txt('#slTxt'))&&done1>=1&&done1<4||console.log(await txt('#slTxt'),done1));
  ok('no mark changed',(await marks())===before);
  await p.evaluate(()=>localStorage.removeItem('__txfail'));await p.click('#slCancel');
  // again: the rest
  await shelfDialog();await p.click('#shSlim');await ready();
  ok('doing it again takes only the rest',(await txt('#slWhat')).startsWith(`${4-done1} chapter`));
  await p.type('#slInput','yes');await p.click('#slGo');await idle();
  ok('and finishes them',(await txt('#slTxt')).startsWith(`${4-done1} of ${4-done1} chapter`)||console.log(await txt('#slTxt')));
  ok('the cloud holds the marked pages only',(await blocks('m0'))==='b2,b4,b8'&&(await blocks('m1'))===''&&(await blocks('m2'))==='b11'&&(await blocks('m5'))==='b0'&&(await chunks('m0'))===1);
  ok('the unfinished chapter and the lesson are whole',(await chunks('m3'))===6&&(await chunks('m4'))===6);
  ok('marks, scores, place and finish are as they were',(await marks())===before);
  await p.click('#slCancel');await wait(()=>true);
  await p.evaluate(()=>new Promise(r=>setTimeout(r,3000)));   // the shelf entries go up 2.5 s later, as every entry does
  const m0=await get('meta/m0');ok('the shelf entry keeps title, score, shelf and finish, and knows',m0.slim>0&&m0.score===6&&m0.finished&&m0.shelf==='s0'&&m0.hl===2&&m0.bm===2||console.log(m0));
  await keep();

  // reading such a chapter
  await boot('?book=m0');await p.waitForSelector('#pager .slimcard');
  ok('the chapter opens with a note that says why',/Only the 3 pages you marked are kept\. The other pages were removed on .* to free up storage/.test(await txt('#pager .slimcard'))||console.log(await txt('#pager .slimcard')));
  await shot('slim-note-390.png');
  ok('then its marked pages, in order',(await p.$$eval('#pager .pgs[data-pid]',l=>l.map(x=>x.dataset.pid).join()))==='slim,b2,b4,b8');
  await p.evaluate(()=>{const g=document.querySelector('#pager');g.scrollLeft=-g.clientWidth*3;});   // m0 leads the series: no slide before its note
  ok('a page keeps its number',await wait(()=>document.querySelector('#barTitle small').textContent==='Page 9'&&document.querySelector('#pmNum').textContent==='Ch 1 · Page 9')||console.log(await txt('#barTitle small')));
  ok('with its highlight and bookmark on it',await p.$eval('#pager .pgs[data-pid="b8"]',e=>e.classList.contains('bmk')&&!!e.querySelector('.pghl.noted')));
  await p.evaluate(()=>{document.querySelector('#bPgMode').click();});
  ok('scroll view has the note too',await wait(()=>document.querySelectorAll('#col figure.fig img').length===3&&/Only the 3 pages/.test(document.querySelector('#col .slimnote').textContent)));
  await p.evaluate(()=>{document.querySelector('#bPgMode').click();});
  await boot('?book=m1');await p.waitForSelector('#pager .slimcard');
  ok('a chapter with nothing marked says so',(await txt('#pager .slimcard')).includes('No page of this chapter was marked')&&(await p.$$('#pager .pgs[data-pid]')).length===1);
  ok('reading them moved no place, progress or finish',await p.evaluate(()=>{const g=k=>window.__fs.get('users/u1/marks/'+k);return g('m0').pg===11&&g('m1').pg===11&&g('m1').finished===true&&g('m0').maxP===1;}));

  // the Notebook and a tapped bookmark, on a device that has neither copy
  await p.evaluate(()=>{const c=JSON.parse(localStorage.getItem('__fc')).filter(k=>!k.includes('/books/'));localStorage.setItem('__fc',JSON.stringify(c));});
  await boot('?view=notebook&tab=hl');
  ok('the Notebook still shows every mark',await wait(()=>document.querySelectorAll('#nbList .hcard').length===8&&!document.querySelector('#nbList .hwait'))||console.log(await p.$$eval('#nbList .hcard',l=>l.map(x=>x.textContent))));
  const cards=await p.$$eval('#nbList .bmcard',l=>l.map(c=>c.dataset.book+c.dataset.pid+c.querySelector('.hpic span').textContent));
  ok('with the page numbers they had',['m0b2Page 3','m0b8Page 9','m2b11Page 12','m5b0Page 1'].every(x=>cards.includes(x))||console.log(cards));
  await p.evaluate(()=>document.querySelector('#nbList .bmcard[data-book="m0"][data-pid="b8"]').click());
  ok('a tapped bookmark opens its page',await wait(()=>document.querySelector('#busy').classList.contains('hidden')&&document.querySelector('#barTitle small').textContent==='Page 9'&&document.querySelector('#pager .pgs[data-pid="b8"] img')?.naturalWidth===408));

  // another device that had the whole chapter, and marked a page that is gone while it was offline
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('own-shelf-downloads',1);q.onsuccess=()=>{const x=q.result.transaction(['info','books'],'readwrite');x.objectStore('info').put({id:'m2',title:'old',bytes:9,saved:1,opened:1},'u1/m2');
    x.objectStore('books').put({doc:{id:'m2',title:'old',words:0,sections:[{i:0,heading:null,subs:[]}],notes:[],blocks:Array.from({length:12},(_,i)=>({id:'b'+i,t:'img',sec:0,src:'data:image/png;base64,AA'}))}},'u1/m2');x.oncomplete=()=>{q.result.close();r();};};}));
  await p.evaluate(()=>{const m=window.__fs.get('users/u1/marks/m2');m.bmm.late={id:'late',pid:'b6',at:1700000009000};});await keep();
  await boot();
  ok('its copy of the whole chapter goes',await wait(()=>new Promise(r=>{const q=indexedDB.open('own-shelf-downloads',1);q.onsuccess=()=>{const g=q.result.transaction('info').objectStore('info').get('u1/m2');g.onsuccess=()=>{q.result.close();r(!g.result);};};})));
  await boot('?book=m2');await p.waitForSelector('#pager .pgs[data-pid="b6"]');
  ok('the late mark is still there, on a page that says it was removed',(await get('marks/m2')).bmm.late.pid==='b6'&&(await p.$$eval('#pager .pgs[data-pid]',l=>l.map(x=>x.dataset.pid).join()))==='slim,b11,b6');

  // chapters picked by hand
  await boot('?shelf=s0');await p.waitForSelector('#shelfBody [data-open="m3"]');
  await p.click('.sh-title');
  ok('Choose chapters',await wait(()=>!document.querySelector('#shelfM').classList.contains('hidden')));
  await p.click('#shDevPick');await wait(()=>document.body.classList.contains('picking'));
  await p.evaluate(()=>document.querySelector('#shelfBody [data-open="m3"]').click());
  ok('the bar has Keep marked pages, and fits',await shown('#pickSlim')&&await p.evaluate(()=>{const r=document.querySelector('#pickBar').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;}));
  await shot('slim-pick-390.png');
  await p.click('#pickSlim');await ready();
  ok('one picked that isn’t finished: nothing until its box is ticked',(await txt('#slWhat'))==='No chapter to change.');
  await p.click('#slAll');ok('then it is the one',(await txt('#slWhat')).startsWith('1 chapter: Lantern Manga · 4.'));
  await p.click('#slCancel');ok('Cancel changes nothing',(await chunks('m3'))===6);
});
