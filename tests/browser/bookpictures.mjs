// Pictures in a book: select text in a paragraph, tap Picture, pick an image (the file input, a drawn PNG); it lands after
// that paragraph as a figure with a Remove button; it survives a reload; highlights on later paragraphs stay on their text;
// Remove takes it out and Undo puts it back; a page book's selection toolbar has no Picture button; no sideways scroll
// at 390 px. Screenshots: tests/browser/out/bookpictures-*.png.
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
  ok('Remove takes the figure out and says Removed · Undo',await until(()=>!document.querySelector('#col figure.fig'))&&(await text('#toast')).includes('Removed')&&(await text('#toast')).includes('Undo'));
  await page.click('#toast button');
  ok('Undo puts it back where it was',await until(()=>document.querySelectorAll('#col figure.fig .bkrm').length===1)&&(await kinds()).join()===['Alpha','Bravo','added','Charl','Delta'].join());
  await page.click('#col figure.fig .bkrm');await until(()=>!document.querySelector('#col figure.fig'));
  await reload();
  ok('a removed picture stays removed after a reload',(await kinds()).join()===['Alpha','Bravo','Charl','Delta'].join());

  // a page book: all pictures, so the selection toolbar never offers Picture
  await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');
  const pg=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=420;const g=c.getContext('2d');g.fillStyle='#2FBF8A';g.fillRect(0,0,300,420);return c.toDataURL('image/jpeg',.8);});
  await page.click('#addBtn');await page.waitForSelector('#importM:not(.hidden)');
  await pasteHtml(page,`<h1>Two Pages</h1><figure><img src="${pg}" alt=""></figure><figure><img src="${pg}" alt=""></figure>`,'x');
  await until(()=>document.querySelector('#det').textContent.includes('Two Pages'));
  await page.click('#impGo');await t.reader();
  ok('a page book has no text to select and no Picture button',await page.evaluate(()=>!document.querySelector('#col p.hp')&&!document.querySelector('#tool [data-a="pic"]')&&!document.querySelector('.bkrm')));
});
