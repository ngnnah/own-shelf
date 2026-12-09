// Every bookmark count reads the same set of bookmarks: the ones whose place is still in the book. A Kindle book rebuilt
// from a newer export gives its passages new block ids; its bookmarks follow their passages (as its highlights do), and
// one whose passage is gone from the export is dropped, so the shelf entry (meta.bm), the Export checklist, the reader's
// drawer and the Notebook (stats line, Bookmarks chip, All) agree. Synthetic data only.
// Usage: node tests/browser/bookmark-counts.mjs [repo dir]
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,enterLocalMode,sleep} from './lib.mjs';

const t=await start('bookmark-counts',8480);
const {page,ok,must,text,until}=t;
const fixture=readFileSync(join(t.repo,'tests/fixtures/kindle-notebook.html'),'utf8');
const file=(name,body)=>{const p=join(t.tmp,name);writeFileSync(p,body);return p;};
// the fixture with the "no chapter" highlight gone and a new one at the start of Part Two: the passages after it shift
const newHl=(text,loc)=>`<div class="noteHeading">Highlight(<span class="annotation_yellow">yellow</span>) - Storms > Page 19 · Location ${loc}</div><div class="noteText">${text}</div>`;
const newer=fixture.replace(/<div class="noteHeading">\s*Highlight\(<span class="annotation_purple">[\s\S]*?no chapter at all\.\s*<\/div>/,'')
  .replace('Part Two\n</div>','Part Two\n</div>'+newHl('A brand new line from the second read.',290));
const kv=key=>page.evaluate(k=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>{r.result.close();res(g.result);};g.onerror=()=>rej(g.error);};}),key);
const toast=s=>until(s=>document.querySelector('#toast').textContent.includes(s),s);

await t.run(async()=>{
  await enterLocalMode(t,must);
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await (await page.$('#file')).uploadFile(file('Ledger - Notebook.html',fixture));
  await until(()=>document.querySelector('#det').textContent.includes('Kindle highlights'));
  await page.click('#impGo');await t.reader();
  const BOOK=await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:last')));

  // three bookmarks, written as the app stores them: a passage before the new one, one after it, and the one the merge drops
  const texts=await page.$$eval('#col .hp[data-pid]',els=>els.map(e=>[e.dataset.pid,e.textContent.trim()]));
  const at=i=>texts[i][0],lost=texts.find(x=>x[1].includes('no chapter at all'))[0],after=texts[texts.length-3][0];
  const put=(key,fn)=>page.evaluate((k,fn)=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const db=r.result,tx=db.transaction('kv','readwrite'),st=tx.objectStore('kv'),g=st.get(k);
    g.onsuccess=()=>{const v=g.result;new Function('v',fn)(v);st.put(v,k);};tx.oncomplete=()=>{db.close();res();};};}),key,fn);
  const bm=[at(1),after,lost].map((pid,i)=>({id:'bt'+i,pid,at:1000+i}));
  await put('state:'+BOOK,`v.bm=${JSON.stringify(bm)}`);await put('meta:'+BOOK,'v.bm=3');
  const was=Object.fromEntries(bm.map(b=>[b.id,texts.find(x=>x[0]===b.pid)[1]]));
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(await page.$('#shelf:not(.hidden)')){await page.click(`[data-open="${BOOK}"]`);await t.reader();}
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');

  // a newer export merges
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await (await page.$('#file')).uploadFile(file('Ledger - Notebook (2).html',newer));
  await until(()=>document.querySelector('#det').textContent.includes('Kindle highlights'));
  await page.click('#impGo');await t.reader();await toast('Merged');
  await sleep(600);

  const st=await kv('state:'+BOOK),meta=await kv('meta:'+BOOK);
  const now=await page.$$eval('#col .hp[data-pid]',els=>Object.fromEntries(els.map(e=>[e.dataset.pid,e.textContent.trim()])));
  ok('each kept bookmark still marks its own passage',(st.bm||[]).length===2&&st.bm.every(b=>now[b.pid]===was[b.id]));
  ok('the bookmark of the passage the export dropped is gone',!(st.bm||[]).some(b=>b.id==='bt2'));
  ok('the shelf entry counts what the book holds',meta.bm===2);
  await t.openDrawer('#bHl','#drawer');
  ok('the reader\'s drawer counts the same',(await text('#drFilters')).includes('Bookmarks 2'));
  await t.closeDrawer();
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  ok('the shelf card\'s ✎ counts highlights and bookmarks, as the pen does ('+meta.hl+' + 2)',(await page.$eval(`.cover[data-open="${BOOK}"] .c-f`,e=>e.textContent)).includes('✎ '+(meta.hl+2)));
  await page.click('#nbBtn');await page.waitForSelector('#nbList .bmcard',{timeout:5000});
  ok('the Notebook lists the same',(await page.$$eval('#nbList .bmcard',c=>c.length))===2&&(await text('#nbStats')).includes('2 bookmarks'));

  // a bookmark whose place is not in the book (left by an older build) is in no count: the shelf entry the Notebook back-fills agrees
  await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  await put('state:'+BOOK,"v.bm=v.bm.concat([{id:'bx',pid:'gone9',at:5}])");await put('meta:'+BOOK,'delete v.bm');
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');
  if(await page.$('#reader:not(.hidden)')){await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}
  await page.click('#nbBtn');await page.waitForSelector('#nbList .bmcard',{timeout:5000});
  ok('a bookmark with no place is in no count: the back-filled shelf entry and the Notebook agree',(await kv('meta:'+BOOK)).bm===2&&(await text('#nbStats')).includes('2 bookmarks'));
});
