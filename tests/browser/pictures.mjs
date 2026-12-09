// Picture highlights: a tap on a picture in the reader gives the highlight toolbar (no Word), a colour highlights the
// whole picture (stored as {segs:[{pid, s:0, e:0}], img:true}), a tap on it again shows its colour and Remove; keys 1–4,
// Note, recolouring, Remove with Undo, the viewer from the picked picture's corner; a press that moves isn't a tap
// (mouse and finger); a text selection across a picture still highlights only the text; the drawer, its colour filter
// and jumping back; the Notebook (the picture small with its caption or alt and the note, search, chips, opening at it);
// To sort leaving a Coral picture out; Copy all and the export in md, html and txt; the Trash's quote; a backup round
// trip; reload. Screenshots of a highlighted picture with the toolbar and of the Notebook, Leather & vellum and Classic,
// day and night, at 390 (touch) and 1280 px: tests/browser/out/pictures-*.png.
// Usage: node tests/browser/pictures.mjs [repo dir]
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,enterLocalMode,pasteHtml,waitForFile,sleep} from './lib.mjs';

const t=await start('pictures',8177);
const {page,ok,must,vis,text,until}=t;

const kv=key=>page.evaluate(k=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>{r.result.close();res(g.result);};g.onerror=()=>rej(g.error);};}),key);
// the open book's stored highlights once they pass cond (saveState waits 0.5 s)
async function stored(cond){let hl=[];for(let i=0;i<40;i++){const st=await kv('state:'+BOOK);hl=(st&&st.hl)||[];if(cond(hl)) return hl;await sleep(100);}return hl;}
let BOOK='';
const count=n=>until(n=>document.querySelector('#hlCount').textContent===n,String(n));
const toolOn=()=>until(()=>!document.querySelector('#tool').classList.contains('hidden'));
const toolOff=()=>until(()=>document.querySelector('#tool').classList.contains('hidden'));
const toolBtns=()=>page.$$eval('#tool button',bs=>bs.map(b=>b.dataset.c||b.textContent));
const figCls=n=>page.$eval(`#col figure.fig[data-pid="${PIDS[n-1]}"]`,f=>f.className);
let PIDS=[];
const figSel=n=>`#col figure.fig[data-pid="${PIDS[n-1]}"]`;
const tapFig=async n=>{await page.$eval(figSel(n),f=>f.scrollIntoView({block:'center'}));await page.click(figSel(n)+' img');await toolOn();};
// a press on the picture, moved and brought back or not, then the click the browser would send
const press=(n,moves)=>page.$eval(figSel(n)+' img',(im,moves)=>{const r=im.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,o={bubbles:true,pointerId:7,pointerType:'mouse'};
  im.dispatchEvent(new PointerEvent('pointerdown',{...o,clientX:x,clientY:y}));
  let at=[x,y];for(const [dx,dy] of moves){at=[x+dx,y+dy];im.dispatchEvent(new PointerEvent('pointermove',{...o,clientX:at[0],clientY:at[1]}));}
  im.dispatchEvent(new PointerEvent('pointerup',{...o,clientX:at[0],clientY:at[1]}));im.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:at[0],clientY:at[1]}));},moves);

await t.run(async()=>{
  await enterLocalMode(t,must);

  // a book with two pictures (drawn here as data URLs): one with a caption and alt text, one with alt text only
  const [a,b]=await page.evaluate(()=>[['#3E7CC9','#F2C94C'],['#2FBF8A','#7A4E2D']].map(([x,y])=>{const c=document.createElement('canvas');c.width=480;c.height=300;
    const g=c.getContext('2d'),gr=g.createLinearGradient(0,0,480,300);gr.addColorStop(0,x);gr.addColorStop(1,y);g.fillStyle=gr;g.fillRect(0,0,480,300);
    g.fillStyle='rgba(255,255,255,.75)';g.beginPath();g.arc(360,90,42,0,7);g.fill();return c.toDataURL('image/jpeg',.8);}));
  const para=(s,n=6)=>`<p>${s} `+'Words that fill the page and carry the reader along the coast. '.repeat(n)+'</p>';
  const html=`<h1>Pictures at Sea</h1><p>By Ada Rivers</p>${para('First paragraph.')}<figure><img src="${a}" alt="A blue harbour at dawn"><figcaption>The harbour at dawn</figcaption></figure>${para('Second paragraph.',2)}<figure><img src="${b}" alt="A green hill"></figure>${para('Third paragraph.')}${para('Fourth paragraph.')}`;
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await pasteHtml(page,html,'x');
  await until(()=>document.querySelector('#det').textContent.includes('Pictures at Sea'));
  await page.click('#impGo');await t.reader();
  BOOK=await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:last')));
  PIDS=await page.$$eval('#col figure.fig',fs=>fs.map(f=>f.dataset.pid));
  ok('two pictures in the reader, each with its block id and focusable',PIDS.length===2&&PIDS.every(Boolean)&&await page.$$eval('#col figure.fig',fs=>fs.every(f=>f.tabIndex===0)));
  ok('the how-to line mentions tapping a picture',(await text('.hero .howto')).includes('or tap a picture'));

  // a tap: the toolbar, four colours and Note, no Word, no Remove; the picture picked, with the viewer's button
  await tapFig(1);
  ok('a tap on a picture shows the toolbar: four colours and Note, no Word',JSON.stringify(await toolBtns())===JSON.stringify(['sun','coral','sky','amber','Note']));
  ok('the tapped picture is picked, its viewer button shown',(await figCls(1)).includes('sel')&&await page.$eval(figSel(1)+' .zoom',z=>getComputedStyle(z).display!=='none'));
  await page.click(figSel(1)+' .zoom');
  ok('the corner button opens the picture viewer',await vis('#lightbox')&&(await page.$eval('#lightbox img',i=>i.src)).startsWith('data:image/jpeg'));
  await page.click('#lightbox');await until(()=>document.querySelector('#lightbox').classList.contains('hidden'));
  await page.click('#tool [data-c="sky"]');await count(1);await toolOff();
  let hl=await stored(h=>h.length===1);
  ok('a colour highlights the whole picture',(await figCls(1)).split(' ').includes('pic')&&(await figCls(1)).includes('c-sky')&&!(await figCls(1)).includes('sel'));
  ok('stored as the picture block id, an empty range and img',hl.length===1&&hl[0].img===true&&hl[0].color==='sky'&&JSON.stringify(hl[0].segs)===JSON.stringify([{pid:PIDS[0],s:0,e:0}]));
  ok('the frame is drawn in the swatch colour',(await page.$eval(figSel(1),f=>getComputedStyle(f).boxShadow)).includes('rgb(78, 143, 240)'));
  ok('no text mark for the picture',(await page.$$('#col mark.hl')).length===0);

  // tapped again: its colour marked, Note and Remove; a colour recolours it
  await tapFig(1);
  ok('a highlighted picture shows its colour and Remove',JSON.stringify(await toolBtns())===JSON.stringify(['sun','coral','sky','amber','Note','Remove'])&&await page.$eval('#tool [data-c="sky"]',b=>b.classList.contains('on')));
  await page.click('#tool [data-c="amber"]');await toolOff();
  hl=await stored(h=>h[0]&&h[0].color==='amber');
  ok('recolouring keeps one highlight',(await figCls(1)).includes('c-amber')&&hl.length===1&&hl[0].color==='amber'&&(await text('#hlCount'))==='1');

  // Note: the note box, then the badge
  await tapFig(1);await page.click('#tool [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');
  await page.type('#noteTa','The light on the water.');await page.click('#noteSave');
  hl=await stored(h=>h[0]&&h[0].note);
  ok('a note on the picture is saved and shown as a badge',(await figCls(1)).includes('noted')&&hl[0].note==='The light on the water.');

  // keys 1–4 on a tapped picture; Note on a new one makes a Sunny highlight
  await tapFig(2);await page.keyboard.press('2');await count(2);
  ok('key 2 highlights a tapped picture Coral',(await figCls(2)).includes('c-coral'));

  // a press that moves isn't a tap; one that stays within 8 px is
  await page.keyboard.press('Escape');await toolOff();
  await press(2,[[20,0],[0,0]]);await sleep(250);
  ok('a press that moves 20 px and comes back is not a tap',!(await vis('#tool')));
  await press(2,[[5,3]]);
  ok('a press that moves 5 px is a tap',await toolOn());
  await page.keyboard.press('Escape');await toolOff();
  const cap=await page.$eval(figSel(1)+' figcaption',c=>{c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  await page.mouse.move(cap.x-40,cap.y);await page.mouse.down();await page.mouse.move(cap.x+40,cap.y,{steps:6});await page.mouse.up();await sleep(300);
  ok('a mouse drag across a caption is not a tap',!(await vis('#tool')));
  await page.evaluate(()=>getSelection().removeAllRanges());

  // a text selection across the first picture highlights the paragraphs only, as before
  const ps=await page.$$eval('#col p.hp',ps=>ps.map(p=>p.dataset.pid));
  await t.select(`#col p.hp[data-pid="${ps[0]}"]`,`#col p.hp[data-pid="${ps[1]}"]`);
  ok('a selection across a picture offers Word, as text does',(await toolBtns()).includes('Word'));
  await page.keyboard.press('2');await count(3);
  hl=await stored(h=>h.length===3);
  const txt=hl.find(h=>!h.img);
  ok('the text highlight covers the two paragraphs and not the picture',txt&&JSON.stringify(txt.segs.map(s=>s.pid))===JSON.stringify([ps[0],ps[1]])&&(await figCls(1)).includes('c-amber')&&hl.filter(h=>h.img).length===2);

  // the drawer: reading order, the picture small with its caption, the note, a colour chip, jumping back
  await t.openDrawer('#bHl','#drawer');
  const dr=await page.$$eval('#drList .hcard',cs=>cs.map(c=>({pic:!!c.querySelector('.hpic img'),q:c.querySelector('.q').textContent,nt:c.querySelector('.nt')?.textContent||''})));
  ok('the drawer lists the picture highlights in reading order',dr.length===3&&!dr[0].pic&&dr[1].pic&&dr[2].pic);
  ok('a picture card shows the picture, its caption and the note',dr[1].q==='The harbour at dawn'&&dr[1].nt==='The light on the water.');
  ok('a picture with only alt text shows that',dr[2].q==='A green hill');
  await page.click('#drFilters [data-f="amber"]');
  ok('the colour chip keeps the amber picture',(await page.$$eval('#drList .hcard',cs=>cs.length))===1);
  // Copy all, as Markdown and as plain text (the clipboard stubbed)
  await page.evaluate(()=>{navigator.clipboard.writeText=s=>{window.__copied=s;return Promise.resolve();};});
  await page.click('#segFmt [data-fmt="md"]');await page.click('#copyAll');await until(()=>window.__copied);
  let cp=await page.evaluate(()=>window.__copied);
  ok('Copy all (Markdown) has the picture as an image, its caption and note',cp.includes('![A blue harbour at dawn](data:image/jpeg')&&cp.includes('_The harbour at dawn_')&&cp.includes('**Note:** The light on the water.'));
  await page.click('#segFmt [data-fmt="txt"]');await page.evaluate(()=>{window.__copied='';});await page.click('#copyAll');await until(()=>window.__copied);
  cp=await page.evaluate(()=>window.__copied);
  ok('Copy all (plain text) names each picture by its caption or alt',cp.includes('2. [Picture: The harbour at dawn]')&&cp.includes('3. [Picture: A green hill]')&&!cp.includes('data:'));
  await page.click('#segFmt [data-fmt="md"]');
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.click('#drList .hcard .q');await t.drawersGone();
  ok('a picture card jumps back to the picture',await until(p=>{const f=document.querySelector(`#col figure.fig[data-pid="${p}"]`);const r=f.getBoundingClientRect();return f.classList.contains('flash')&&r.top<innerHeight&&r.bottom>0;},PIDS[0]));

  // the export: md, html, txt
  await t.openDrawer('#bHl','#drawer');await page.click('#expBook');await page.waitForSelector('#expM:not(.hidden)');
  const exp={};
  for(const f of ['md','html','txt']){
    await t.afterChange('#expPrev',()=>page.click(`#expFmt [data-f="${f}"]`)).catch(()=>{});
    await page.click('#expDl');const n=await waitForFile(t.dl,new RegExp(`^pictures-at-sea-notes\\.${f}$`));
    exp[f]=n?readFileSync(join(t.dl,n),'utf8'):'';
  }
  ok('export md: the picture as an image with its caption and note',exp.md.includes('![A blue harbour at dawn](data:image/jpeg')&&exp.md.includes('_The harbour at dawn_')&&exp.md.includes('**Note:** The light on the water.')&&exp.md.includes('![A green hill](data:image/jpeg'));
  ok('export html: the picture itself with its caption',exp.html.includes('<figure><img src="data:image/jpeg')&&exp.html.includes('<figcaption>The harbour at dawn</figcaption>')&&exp.html.includes('alt="A green hill"'));
  ok('export txt: the caption or alt text',exp.txt.includes('[Picture: The harbour at dawn]')&&exp.txt.includes('[Picture: A green hill]')&&exp.txt.includes('Note: The light on the water.'));
  ok('export counts the pictures',(await text('#expSum')).startsWith('3 highlights, 1 with notes'));
  await page.keyboard.press('Escape');

  // Remove with Undo
  await tapFig(2);await page.click('#tool [data-a="del"]');await count(2);
  ok('Remove takes the picture\'s frame away',!(await figCls(2)).includes('pic'));
  await page.click('#toast button');await count(3);
  ok('Undo puts the picture highlight back',(await figCls(2)).includes('c-coral')&&(await stored(h=>h.length===3)).length===3);

  // To sort leaves the Coral picture out (the Coral text highlight is there)
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#nbBtn');await page.waitForSelector('#nbList .hcard');
  const nb=await page.$$eval('#nbList .hcard',cs=>cs.map(c=>({pic:c.querySelector('.hpic img')?.src||'',q:c.querySelector('.q').textContent,nt:c.querySelector('.nt')?.textContent||''})));
  ok('the Notebook shows each picture small with its caption or alt',nb.length===3&&nb.filter(c=>c.pic.startsWith('data:image/jpeg')).length===2&&nb.some(c=>c.q==='The harbour at dawn'&&c.nt==='The light on the water.')&&nb.some(c=>c.q==='A green hill'));
  ok('Notebook stats count picture highlights',(await text('#nbStats')).startsWith('3 highlights · 1 note'));
  await page.$eval('#nbQ',e=>{e.value='harbour';e.dispatchEvent(new Event('input',{bubbles:true}));});
  ok('Notebook search finds a picture by its caption',(await page.$$eval('#nbList .hcard',cs=>cs.length))===1);
  await page.$eval('#nbQ',e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.click('#nbChips [data-f="coral"]');
  ok('the Coral chip has the text and the picture',(await page.$$eval('#nbList .hcard',cs=>cs.length))===2);
  await page.click('#nbChips [data-f="all"]');
  await page.click('#nbTabWd');await until(()=>/To sort \(\d+\)/.test(document.querySelector('#wdChips').textContent));
  ok('To sort lists the Coral text, not the Coral picture',(await text('#wdChips')).includes('To sort (1)'));
  await page.click('#nbTabHl');await page.waitForSelector('#nbList .hcard');
  await page.click('#nbList .hcard .hpic');await t.reader();
  ok('a picture card opens the book at the picture',await until(()=>document.querySelector('#col figure.fig.flash')));

  // the Trash's quote names the picture
  await tapFig(1);await page.click('#tool [data-a="del"]');await count(2);
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await page.click('#trashBtn');await page.waitForSelector('#trashList .tr-row');
  ok('the Trash shows a removed picture by its caption',(await page.$$eval('#trashList .tr-row .q',qs=>qs.map(q=>q.textContent))).includes('Picture: The harbour at dawn'));
  await page.$$eval('#trashList .tr-row',rs=>rs.find(r=>r.textContent.includes('Picture: The harbour at dawn')).querySelector('[data-a="restore"]').click());
  await until(()=>!document.querySelector('#trashList').textContent.includes('Picture: The harbour'));
  const shut=async()=>{for(let i=0;i<3&&await page.$('.modal:not(.hidden)');i++){await page.keyboard.press('Escape');await sleep(150);}};
  await shut();
  const openIt=async()=>{await page.click(`[data-open="${BOOK}"]`);await t.reader();};
  await openIt();
  ok('Restore in the Trash brings the picture highlight back with its note',(await figCls(1)).includes('c-amber')&&(await figCls(1)).includes('noted')&&(await text('#hlCount'))==='3');

  // backup round trip: the backup holds the picture highlight; removed, then restored from it, it comes back
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await page.click('#backupBtn');
  const bk=await waitForFile(t.dl,/^own-shelf-backup-.*\.json$/);
  const data=bk&&JSON.parse(readFileSync(join(t.dl,bk),'utf8'));
  const bp=data?data.books[0].state.hl.filter(h=>h.img):[];
  ok('the backup holds the picture highlights as stored',bp.length===2&&bp.some(h=>h.segs[0].pid===PIDS[0]&&h.segs[0].e===0&&h.note==='The light on the water.'));
  await shut();await openIt();
  await tapFig(1);await page.click('#tool [data-a="del"]');await count(2);
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.dl,bk));
  await until(()=>document.querySelector('#toast').textContent.startsWith('Restored'));
  await shut();await openIt();
  ok('restoring the backup brings the picture highlight back',(await figCls(1)).includes('c-amber')&&(await figCls(1)).includes('noted')&&(await text('#hlCount'))==='3');

  // reload keeps it (the app reopens the book being read, else the shelf does); search still works around the picture
  const reloadTo=async()=>{await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)',{timeout:10000});if(await vis('#shelf')) await openIt(); else await t.reader();};
  await reloadTo();
  ok('after a reload the picture is still highlighted',(await figCls(1)).includes('c-amber')&&(await figCls(1)).includes('noted'));
  await t.openDrawer('#bFind','#find');await page.type('#findQ','harbour');await sleep(400);
  ok('search in the book skips pictures without failing',(await text('#findSub'))==='No matches');
  await t.closeDrawer();

  // screenshots: a highlighted picture with the toolbar, and the Notebook, per Look, width and mode
  for(const look of ['leather','classic']){
    await page.evaluate(l=>{const k='upwind:prefs',o=JSON.parse(localStorage.getItem(k)||'{}');o.look=l;localStorage.setItem(k,JSON.stringify(o));},look);
    for(const w of [390,1280]){
      const touch=w<600;
      await page.setViewport({width:w,height:touch?844:900,deviceScaleFactor:touch?2:1,hasTouch:touch,isMobile:touch});
      await reloadTo();
      for(const mode of ['light','dark']){
        await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:mode}]);
        await page.$eval(figSel(1),f=>f.scrollIntoView({block:'center'}));await sleep(150);
        if(touch){const r=await page.$eval(figSel(1)+' img',i=>{const b=i.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];});await page.touchscreen.tap(...r);}
        else await page.click(figSel(1)+' img');
        await toolOn();await sleep(200);
        if(look==='leather'&&mode==='light') ok(`${w} px: the toolbar ${touch?'docks':'floats'} for a picture`,await page.$eval('#tool',(e,touch)=>e.classList.contains('docked')===touch,touch));
        await t.shot(`${look}-${w}-${mode}-reader`);
        await page.keyboard.press('Escape');await toolOff();
      }
      if(touch&&look==='leather'){
        // a finger that swipes from the picture scrolls; it isn't a tap
        const r=await page.$eval(figSel(2)+' img',i=>{i.scrollIntoView({block:'center'});const b=i.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];});
        await page.touchscreen.touchStart(...r);for(let i=1;i<=6;i++) await page.touchscreen.touchMove(r[0],r[1]-i*12);await page.touchscreen.touchEnd();await sleep(450);
        ok('a finger swipe starting on a picture is not a tap',!(await vis('#tool')));
        await page.touchscreen.tap(...(await page.$eval(figSel(2)+' img',i=>{const b=i.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];})));
        ok('a finger tap on a picture shows the docked toolbar',await toolOn()&&await page.$eval('#tool',e=>e.classList.contains('docked')));
        ok('no sideways scroll with a picked, highlighted picture',await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
        await page.keyboard.press('Escape');await toolOff();
      }
      await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
      await page.click('#nbBtn');await page.waitForSelector('#nbList .hpic');await sleep(200);
      await page.$eval('#nbList .hpic',e=>{e.closest('.hcard').scrollIntoView({block:'start'});scrollBy(0,-90);});await sleep(150);
      for(const mode of ['light','dark']){await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:mode}]);await sleep(150);await t.shot(`${look}-${w}-${mode}-notebook`);}
      await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
      await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
    }
  }
});
