// Pictures in a book: select text in a paragraph, tap Picture, pick an image (the file input, a drawn PNG); it lands after
// that paragraph as a figure with a Remove button, kept as its own record, the book's text not rewritten; it survives a reload; highlights on later paragraphs stay on their text;
// Remove takes it out and Undo puts it back; a page book's selection toolbar has no Picture button; no sideways scroll
// at 390 px. Also: Undo pressed from the shelf or another book, the Trash, a picture's highlight, none on a footnote or in a lesson
// book, a Kindle re-import, a backup round trip. Screenshots: tests/browser/out/bookpictures-*.png.
// Usage: node tests/browser/bookpictures.mjs [repo dir]
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,enterLocalMode,pasteHtml,sleep} from './lib.mjs';

const t=await start('bookpictures',8210);
const {page,ok,must,vis,text,until}=t;
let BOOK='';
const toolBtns=()=>page.$$eval('#tool button',bs=>bs.map(b=>b.dataset.c||b.textContent));
const kinds=()=>page.$$eval('#col .hp,#col figure.fig',es=>es.map(e=>e.tagName==='FIGURE'?(e.querySelector('.bkrm')?'added':'fig'):e.textContent.slice(0,5)));
const noSide=()=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth);
const reload=async()=>{await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden)',{timeout:10000});if(await vis('#shelf')){await page.click(`[data-open="${BOOK}"]`);}await t.reader();};

// scroll the paragraph that starts with word into view and select it
const selP=async word=>{await page.evaluate(w=>{const p=[...document.querySelectorAll('#col p.hp')].find(p=>p.textContent.startsWith(w));p.id='sel-'+w;p.scrollIntoView({block:'center'});},word);await sleep(150);await t.select('#sel-'+word);};

await t.run(async()=>{
  await enterLocalMode(t,must);
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=380;const g=c.getContext('2d');g.fillStyle='#3E7CC9';g.fillRect(0,0,600,380);g.fillStyle='#F2C94C';g.beginPath();g.arc(420,120,60,0,7);g.fill();return c.toDataURL('image/png').split(',')[1];});
  const file=join(t.tmp,'map.png');writeFileSync(file,Buffer.from(png,'base64'));
  const para=s=>`<p>${s} `+'Words that fill the page and carry the reader along the coast. '.repeat(4)+'</p>';
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await pasteHtml(page,`<h1>Charts and Maps</h1><p>By Ada Rivers</p>${para('Alpha.')}${para('Bravo.')}${para('Charlie.')}${para('Delta.')}`,'x');
  await until(()=>document.querySelector('#det').textContent.includes('Charts and Maps'));
  await page.click('#impGo');await t.reader();
  BOOK=await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:last')));

  // a highlight on the last paragraph, to see it stay put
  await selP('Delta');await page.click('#tool [data-c="sky"]');await until(()=>document.querySelector('#hlCount').textContent==='1');
  const hlText=()=>page.$eval('#col mark.hl',m=>m.textContent.slice(0,5));
  ok('the highlight is on Delta.',await hlText()==='Delta');

  // select in Bravo: the toolbar offers Picture
  await selP('Bravo');
  ok('a selection in a text paragraph shows Picture',(await toolBtns()).includes('Picture'));
  await t.shot('toolbar');
  const [chooser]=await Promise.all([page.waitForFileChooser(),page.click('#tool [data-a="pic"]')]);
  await chooser.accept([file]);
  ok('a figure lands right after Bravo, before Charlie',await until(()=>document.querySelectorAll('#col figure.fig .bkrm').length===1)&&(await kinds()).join()===['Alpha','Bravo','added','Charl','Delta'].join());
  ok('it has a Remove button and its picture shows',await page.$eval('#col figure.fig .bkrm',b=>b.textContent==='Remove'&&b.closest('figure').querySelector('img').src.startsWith('data:image/jpeg')));
  ok('the highlight stayed on Delta.',await hlText()==='Delta'&&(await text('#hlCount'))==='1');
  ok('no sideways scroll at 390 px',await noSide());
  await page.$eval('#col figure.fig',f=>f.scrollIntoView({block:'center'}));await sleep(200);await t.shot('added');

  await reload();
  ok('after a reload the figure is still after Bravo',(await kinds()).join()===['Alpha','Bravo','added','Charl','Delta'].join()&&await hlText()==='Delta');

  // a phone: the docked toolbar holds Picture and its buttons fit
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,hasTouch:true,isMobile:true});await reload();
  await selP('Charlie');
  ok('docked on a touch screen, the toolbar fits with Picture',await page.$eval('#tool',e=>e.classList.contains('docked')&&e.scrollWidth<=e.clientWidth+1&&!!e.querySelector('[data-a="pic"]')));
  await t.shot('docked');await page.keyboard.press('Escape');

  // Remove, then Undo
  await page.$eval('#col figure.fig .bkrm',b=>b.scrollIntoView({block:'center'}));await page.click('#col figure.fig .bkrm');
  ok('Remove takes the figure out and says Moved to Trash · Undo',await until(()=>!document.querySelector('#col figure.fig'))&&(await text('#toast')).includes('Moved to Trash')&&(await text('#toast')).includes('Undo'));
  await page.click('#toast button');
  ok('Undo puts it back where it was',await until(()=>document.querySelectorAll('#col figure.fig .bkrm').length===1)&&(await kinds()).join()===['Alpha','Bravo','added','Charl','Delta'].join());
  await page.click('#col figure.fig .bkrm');await until(()=>!document.querySelector('#col figure.fig'));await sleep(300);
  await reload();
  ok('a removed picture stays removed after a reload',(await kinds()).join()===['Alpha','Bravo','Charl','Delta'].join());

  // the record and the place are stored apart from the book's text
  const db=fn=>page.evaluate(f=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);r.onsuccess=()=>{const s=r.result.transaction('kv').objectStore('kv'),q=new Function('s','return '+f)(s);q.onsuccess=()=>{r.result.close();res(q.result);};};}),fn);
  const recs=async()=>(await db('s.getAllKeys()')).filter(k=>k.startsWith('pic:')).length;
  const add=async(word)=>{await selP(word);const [c]=await Promise.all([page.waitForFileChooser(),page.evaluate(()=>document.querySelector('#tool [data-a="pic"]').click())]);const n=await page.$$eval('.bkrm',l=>l.length);await c.accept([file]);return until(n=>document.querySelectorAll('.bkrm').length===n+1,n);};
  const home=async()=>{await page.evaluate(()=>document.querySelector('#bHome').click());await page.waitForSelector('#shelf:not(.hidden)');};
  const open=async id=>{await page.evaluate(id=>document.querySelector(`[data-open="${id}"]`).click(),id);await t.reader();};
  const tap=sel=>page.evaluate(s=>document.querySelector(s).click(),sel);
  ok('two pictures after one paragraph stay in the order added, a third elsewhere',await add('Alpha')&&await add('Alpha')&&await add('Charlie')&&(await kinds()).join()===['Alpha','added','added','Bravo','Charl','added','Delta'].join());
  const stored=await db(`s.get('doc:${BOOK}')`),st0=await db(`s.get('state:${BOOK}')`);
  ok('the book\'s text holds no picture; its state names three, each with its size',stored.blocks.every(b=>b.t!=='img')&&st0.pc.length===3&&st0.pc.every(p=>p.w===600&&p.h===380)&&!JSON.stringify(st0).includes('data:image'));
  await tap('#barTitle');await page.waitForSelector('#detM:not(.hidden)');await page.type('#dAuthor',' II');await tap('#dSave');await sleep(500);
  ok('saving Details keeps the pictures, and out of the text',(await page.$$('.bkrm')).length===3&&(await db(`s.get('doc:${BOOK}')`)).blocks.every(b=>b.t!=='img'));

  // a picture with a highlight, removed; Undo from the shelf and in another book goes to its own book
  await page.$eval('#col figure.fig',f=>f.scrollIntoView({block:'center'}));await sleep(200);await page.click('#col figure.fig img');await page.waitForSelector('#tool:not(.hidden)');await page.click('#tool [data-c="coral"]');
  must('the picture is highlighted',await until(()=>document.querySelectorAll('#col figure.fig.pic').length===1));
  await tap('.fig.pic .bkrm');await until(()=>document.querySelectorAll('.bkrm').length===2);
  ok('its highlight goes with it',(await text('#hlCount'))==='1');
  await home();await tap('#toast button');await sleep(500);await open(BOOK);
  ok('Undo from the shelf puts the picture and its highlight back',await until(()=>document.querySelectorAll('.bkrm').length===3&&document.querySelectorAll('figure.pic').length===1)&&(await text('#hlCount'))==='2');
  await home();await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await pasteHtml(page,`<h1>Another Book</h1>${para('Echo.')}${para('Foxtrot.')}`,'x');await until(()=>document.querySelector('#det').textContent.includes('Another Book'));await page.click('#impGo');await t.reader();
  const OTHER=await page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:last')));
  await home();await open(BOOK);await tap('.bkrm');await until(()=>document.querySelector('#toast').textContent.includes('Undo'));await home();await open(OTHER);
  await tap('#toast button');await sleep(700);
  ok('Undo in another book leaves that book alone',!(await page.$('.bkrm')));
  await home();await open(BOOK);ok('and the picture is back in its own',await until(()=>document.querySelectorAll('.bkrm').length===3));

  // the Trash: Restore, then Delete forever
  await tap('.bkrm');await until(()=>document.querySelectorAll('.bkrm').length===2);await home();
  const trash=async()=>{await tap('#setBtn');await sleep(200);await tap('#trashBtn');await page.waitForSelector('#trashM:not(.hidden) .tr-row');};
  await trash();
  ok('the Trash shows the picture and where it was',await until(()=>{const r=document.querySelector('.tr-row');return r.textContent.includes('Picture')&&r.textContent.includes('After “Alpha.')&&r.querySelector('img').src.startsWith('data:image/jpeg');}));
  await t.shot('trash');
  await tap('.tr-row [data-a="restore"]');await sleep(500);await tap('#trashM [data-cancel]');await open(BOOK);
  ok('Restore puts it back',await until(()=>document.querySelectorAll('.bkrm').length===3));
  const n0=await recs();await tap('.bkrm');await until(()=>document.querySelectorAll('.bkrm').length===2);await home();await trash();
  await tap('.tr-row [data-a="forget"]');await sleep(100);await tap('.tr-row [data-a="forget"]');await sleep(500);
  ok('Delete forever deletes its record',(await recs())===n0-1);await tap('#trashM [data-cancel]');

  // the Notebook and a backup round trip
  await open(BOOK);await page.$eval('#col figure.fig',f=>f.scrollIntoView({block:'center'}));await sleep(200);await page.click('#col figure.fig img');await page.waitForSelector('#tool:not(.hidden)');await page.click('#tool [data-c="sun"]');await home();
  await tap('#nbBtn');ok('the Notebook shows a highlighted picture',await until(()=>[...document.querySelectorAll('#nbList .hpic img')].some(i=>i.src.startsWith('data:image/jpeg'))));
  await tap('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');
  const bk=await page.evaluate(async()=>{const S=await import('./store.js'),A=S.makeLocal({marks:2});await A.open();for await(const p of S.backupParts(A)) return JSON.parse(await p.blob.text());});
  const mine=bk.books.find(b=>b.doc.id===BOOK);
  ok('a backup holds the added pictures beside the book',mine.pics.length===2&&mine.state.pc.length>=2&&!bk.books.find(b=>b.doc.id===OTHER).pics);
  const back=join(t.tmp,'back.json');
  // the same book under a new id, as on a shelf that never had it
  const copy=JSON.parse(JSON.stringify(mine).replaceAll(`"${BOOK}"`,'"copy1"'));copy.doc.title='Charts Copy';copy.pics.forEach((p,i)=>{const o=p.id;p.id='q'+i;copy.state.pc.find(x=>x.id===o).id='q'+i;});
  const px='data:image/png;base64,'+png,lesson={meta:{id:'les'},doc:{id:'les',title:'Lesson',author:'',layout:'pages',words:9,notes:[],sections:[{i:0,title:'L',subs:[],words:9,heading:null}],blocks:[{id:'b0',sec:0,t:'img',src:px,alt:''},{id:'b1',sec:0,t:'p',text:'Lesson text with enough words to select here.',marks:[],fns:[]},{id:'b2',sec:0,t:'img',src:px,alt:''}]},state:{hl:[],pos:0,maxP:0,done:[]}};
  const noted={meta:{id:'fn'},doc:{id:'fn',title:'Noted',author:'',words:30,sections:[{i:0,title:'N',subs:[],words:30,heading:null}],notes:[{id:'n1',n:1,text:'A footnote with enough words to select.'}],blocks:[{id:'b0',sec:0,t:'p',text:'A paragraph with enough words in it.',marks:[],fns:[]}]},state:{hl:[],pos:0,maxP:0,done:[]}};
  writeFileSync(back,JSON.stringify({app:'upwind',version:1,books:[copy,lesson,noted]}));
  await (await page.$('#restoreFile')).uploadFile(back);await page.waitForSelector('[data-open="copy1"]',{timeout:8000});await sleep(500);
  await page.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.classList.add('hidden')));
  await open('copy1');
  ok('restored on another shelf, the pictures are in their places',await until(()=>document.querySelectorAll('.bkrm').length===2)&&await until(()=>[...document.querySelectorAll('.fig img')].every(i=>i.src.startsWith('data:image/jpeg'))));
  await home();await open('fn');
  await page.evaluate(()=>{document.querySelector('.note .hp').id='fnote';});await t.select('#fnote');await sleep(300);
  ok('no Picture on a footnote',(await toolBtns()).includes('Word')&&!(await toolBtns()).includes('Picture'));
  await page.keyboard.press('Escape');await home();await open('les');await page.evaluate(()=>{getSelection().removeAllRanges();});await page.keyboard.press('ArrowLeft');await sleep(600);
  const card=await page.evaluate(()=>{const e=[...document.querySelectorAll('#pager .hp')].find(e=>e.textContent.startsWith('Lesson text'));if(e) e.id='lescard';return !!e;});
  if(card){await t.select('#lescard');await sleep(400);}
  ok('no Picture in a lesson book',card&&(await toolBtns()).includes('Word')&&!(await toolBtns()).includes('Picture'));
  await page.keyboard.press('Escape');

  // a page book: all pictures, so the selection toolbar never offers Picture
  await home();
  const pg=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=420;const g=c.getContext('2d');g.fillStyle='#2FBF8A';g.fillRect(0,0,300,420);return c.toDataURL('image/jpeg',.8);});
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await pasteHtml(page,`<h1>Two Pages</h1><figure><img src="${pg}" alt=""></figure><figure><img src="${pg}" alt=""></figure>`,'x');
  await until(()=>document.querySelector('#det').textContent.includes('Two Pages'));
  await page.click('#impGo');await t.reader();
  ok('a page book has no text to select and no Picture button',await page.evaluate(()=>!document.querySelector('#col p.hp')&&!document.querySelector('#tool [data-a="pic"]')&&!document.querySelector('.bkrm')));
});
