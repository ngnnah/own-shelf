// Backing up a big library: one book at a time into files of a limited size (here 700 KB, `backupMax`). The first file is saved by
// itself, each later one by a tap on the same button; the line in Settings meanwhile, and "Last backup" after, kept over a
// reload; a book that can't be read is named; every file restored on an empty shelf brings all of it back; a file cut short is
// refused and adds nothing; a small library is still one file under the old name. No sideways scroll at 390 and 320 px.
// Usage: node tests/browser/backupparts.mjs [repo dir]   Screenshots: out/backupparts-*.png
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode,waitForFile} from './lib.mjs';

const t=await start('backupparts',8794);
const {ok,must,vis,text,until}=t,page=t.page;
const openSet=async()=>{await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');};
const sideways=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
const label=()=>text('#backupBtn');
const files=()=>readdirSync(t.dl).filter(f=>f.endsWith('.json')).sort();
const db=(fn,...a)=>page.evaluate(`(async()=>{const d=await new Promise(r=>{const q=indexedDB.open('upwind',1);q.onsuccess=()=>r(q.result);}),s=()=>d.transaction('kv','readwrite').objectStore('kv'),req=r=>new Promise(ok=>{r.onsuccess=()=>ok(r.result);});const out=await (${fn})(s,req,...${JSON.stringify(a)});d.close();return out;})()`);
const N=5;

await t.run(async()=>{
  await enterLocalMode(t,must);
  await openSet();
  ok('before any backup Settings says none is recorded',(await text('#bkLast'))==='No backup recorded yet.');
  await db(async(s,req,N)=>{for(let i=0;i<N;i++){const id='m'+i,title=`Tide Atlas · ${i+1}. Chapter`;
    await req(s().put({id,title,words:0,added:i+1,sections:[{i:0,heading:null,subs:[],words:0,title:'C'}],secLevel:1,notes:[],blocks:[0,1].map(k=>({id:'b'+k,sec:0,t:'img',src:'data:image/png;base64,'+'AB'[k].repeat(150000)}))},'doc:'+id));
    await req(s().put({hl:[{id:'h'+i,color:'sun',note:'note '+i,segs:[{pid:'b0',s:0,e:0}],at:1}],pos:0,maxP:0,done:[]},'state:'+id));
    await req(s().put({id,title,author:'',words:0,secs:1,added:i+1,shelf:'',hl:1,bm:0},'meta:'+id));}},N);
  await page.evaluate(()=>localStorage.setItem('upwind:backupMax','700000'));
  await page.reload({waitUntil:'networkidle0'});await openSet();

  // ---- three files: two books, two books, one
  await page.click('#backupBtn');
  await until(()=>document.querySelector('#backupBtn').textContent==='Save file 2');
  const first=await waitForFile(t.dl,/-part-1\.json$/);
  ok('the first file is saved by itself, the second waits for a tap',!!first&&(await label())==='Save file 2'&&files().length===1);
  ok('the line says the file is ready, with its size',/^File 2 is ready \(\d+ KB\)\. Tap Save file 2\.$/.test(await text('#bkTxt')));
  ok('no "last backup" while files are still to be saved',(await text('#bkLast'))==='No backup recorded yet.');
  await page.$eval('#backupBtn',e=>e.scrollIntoView({block:'center'}));await sleep(250);await t.shot('ready');
  ok('no sideways scroll at 390 px',!(await sideways()));
  await page.setViewport({width:320,height:640});ok('nor at 320 px',!(await sideways()));await page.setViewport({width:390,height:844,deviceScaleFactor:2});
  await page.click('#setM [data-cancel]');await openSet();
  ok('Settings closed and opened again still offers the file',(await label())==='Save file 2');
  await page.click('#backupBtn');
  await until(()=>document.querySelector('#backupBtn').textContent==='Save file 3');
  ok('the last file says it is the last',/^File 3, the last one, is ready/.test(await text('#bkTxt')));
  await page.click('#backupBtn');
  await until(()=>/^Backed up/.test(document.querySelector('#toast').textContent));
  await waitForFile(t.dl,/-part-3-last\.json$/);
  const names=files(),data=names.map(f=>JSON.parse(readFileSync(join(t.dl,f),'utf8')));
  ok('three files, numbered, the last one named so',names.length===3&&/-part-1\.json$/.test(names[0])&&/-part-2\.json$/.test(names[1])&&/-part-3-last\.json$/.test(names[2]));
  ok('together they hold every book once',data.flatMap(d=>d.books.map(b=>b.meta.id)).sort().join()==='m0,m1,m2,m3,m4');
  ok('the toast and the button are as after any backup',(await text('#toast'))==='Backed up 5 books in 3 files'&&(await label())==='Back up shelf'&&!(await vis('#bkLine')));
  ok('"Last backup" gives the day, the books and the files',/^Last backup: .*20\d\d.*, 5 books in 3 files\.$/.test(await text('#bkLast')));
  await t.shot('done');
  await page.reload({waitUntil:'networkidle0'});await openSet();
  ok('it is still there after a reload',/5 books in 3 files/.test(await text('#bkLast')));

  // ---- a file cut short, then all of them on an empty shelf
  const before=await db((s,req)=>req(s().get('doc:m3')));
  await db((s,req)=>req(s().clear()));
  await page.reload({waitUntil:'networkidle0'});await openSet();
  const whole=readFileSync(join(t.dl,names[0]),'utf8'),cut=join(t.tmp,'cut.json');writeFileSync(cut,whole.slice(0,whole.length*.7|0));
  const input=await page.$('#restoreFile');
  await input.uploadFile(cut);
  await until(()=>!document.querySelector('#setErr').classList.contains('hidden'));
  ok('a file cut short is refused and adds nothing',/isn’t an own-shelf backup/.test(await text('#setErr'))&&!(await db((s,req)=>req(s().getAllKeys()))).some(k=>/^(meta|doc):/.test(k)));
  await input.uploadFile(...[...names].reverse().map(f=>join(t.dl,f)));
  await until(()=>/files restored/.test(document.querySelector('#toast').textContent));
  ok('the three files picked together bring every book back',(await text('#toast'))==='3 of 3 files restored: 5 books added, 0 already here'&&(await page.$$eval('.cover',c=>c.length))===N);
  const after=await db((s,req)=>req(s().get('doc:m3'))),st=await db((s,req)=>req(s().get('state:m3')));
  ok('with the same pages and highlights',JSON.stringify(after.blocks)===JSON.stringify(before.blocks)&&st.hl.length===1&&st.hl[0].note==='note 3');

  // ---- one file again when it fits, and a book that can't be read
  await page.evaluate(()=>localStorage.removeItem('upwind:backupMax'));
  await db((s,req)=>req(s().delete('doc:m1')));
  await page.reload({waitUntil:'networkidle0'});await openSet();
  await page.click('#backupBtn');
  const one=await waitForFile(t.dl,/^own-shelf-backup-\d{4}-\d\d-\d\d\.json$/);
  ok('a library that fits is one file under the usual name',!!one&&JSON.parse(readFileSync(join(t.dl,one),'utf8')).books.length===4);
  await until(()=>!document.querySelector('#setErr').classList.contains('hidden'));
  ok('a book that can\'t be read is named, not dropped quietly',/^1 book couldn’t be read and is not in the backup: Tide Atlas · 2\. Chapter\./.test(await text('#setErr'))&&/4 books, 1 left out\.$/.test(await text('#bkLast')));
});
