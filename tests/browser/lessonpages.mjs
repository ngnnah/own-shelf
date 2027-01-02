// A book of pages that also holds text (doc.layout 'pages': a manga lesson book, a picture page, then the English page, then a
// lesson): each run of text between two pictures is one more page in page view, a card that scrolls inside itself, with
// selection, highlights, saved words and bookmarks; swipes, edge taps, the counter, the slider and the saved place count it.
// Furigana ({漢字|かんじ} in a restored block) draws as <ruby>, stored as the base text, so search and copying leave the
// readings out. A book of pictures only and a text book open as before. All text and pictures here are made up.
// Usage: node tests/browser/lessonpages.mjs [repo dir]
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {start,sleep,enterLocalMode} from './lib.mjs';

const t=await start('lessonpages',8745);
const {ok,must,text,until}=t;
const page=t.page;

const draw=n=>page.evaluate(n=>{const c=document.createElement('canvas');c.width=390;c.height=585;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,390,585);g.fillStyle='#222';g.font='bold 200px sans-serif';g.textAlign='center';g.fillText(String(n),195,360);return c.toDataURL('image/png');},n);
const book=(id,title,blocks,more={})=>({meta:{id},doc:{id,title,author:'',written:'',source:'',words:0,sections:[{i:0,heading:null,subs:[],words:0,title:'Chapter',auto:false}],secLevel:1,notes:[],thanks:'',blocks:blocks.map((b,i)=>({id:'b'+i,sec:0,...b})),...more},state:{hl:[],pos:0,maxP:0,done:[]}});
const pics=[];for(let i=1;i<=5;i++) pics.push({t:'img',src:await draw(i)});
const filler=Array.from({length:14},(_,i)=>({t:'p',text:`Made-up practice line ${i+1}: {空|そら} is blue today, and the little robot waves at it.`}));
const lesson=[{t:'h',level:3,text:'Bubble 1'},{t:'p',text:'{今日|きょう}はいい{天気|てんき}ですね。{元気|げんき}ですか。'},{t:'p',text:'kyō wa ii tenki desu ne. Nice weather today, is it not?'},{t:'li',list:'ul',text:'{天気|てんき} (tenki): weather'},{t:'hr'},...filler];
const books=[
  book('les','Robot Lessons · 1. Weather',[pics[0],pics[1],...lesson,pics[2],pics[3],{t:'p',text:'Second lesson: {猫|ねこ} means cat. A brace like {a|b} stays.'}],{layout:'pages'}),
  book('cards','Robot Cards',[pics[0],{t:'h',level:3,text:'On this page'},{t:'p',les:'jp',text:'えらいぞ'},{t:'p',les:'ro',text:'erai zo'},{t:'p',les:'mean',text:'Good for you!'},
    {t:'h',level:3,text:'Grammar'},{t:'p',les:'jp',text:'verb + に'},{t:'p',les:'mean',text:'A made-up point.'},{t:'p',les:'exjp',text:'{水|みず}を{飲|の}む'},{t:'p',les:'ro',text:'mizu o nomu'},{t:'p',les:'words',text:'水 water · を object · 飲む drink · 毎日 every day · 友達 friend'},{t:'p',les:'mean',text:'to drink water'},
    {t:'h',level:3,text:'N5: made up'},{t:'p',les:'rule',text:'A rule.'},{t:'p',les:'q',text:'A question?'},{t:'p',les:'a',text:'An answer.'},pics[1],{t:'p',les:'jp',text:'ねこ'},{t:'p',les:'mean',text:'cat'},pics[2]],{layout:'pages'}),
  book('pic','Plain Pictures',[pics[4],pics[0]]),
  book('txt','A Text Book',[{t:'p',text:'{東京|とうきょう} is a big city. '+'Plain words fill the paragraph. '.repeat(8)},pics[0]],{words:50})];
writeFileSync(join(t.tmp,'lessons.json'),JSON.stringify({app:'upwind',version:1,exported:new Date().toISOString(),books}));

const rec=key=>page.evaluate(key=>new Promise((res,rej)=>{const r=indexedDB.open('upwind',1);r.onerror=()=>rej(r.error);
  r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get(key);g.onsuccess=()=>{r.result.close();res(g.result);};};}),key);
const openBook=async title=>{await page.click(`.cover[aria-label^="${title}"]`);await t.reader();};
const counter=()=>page.evaluate(()=>document.querySelector('#barTitle small').textContent);
const at=s=>until(s=>document.querySelector('#barTitle small').textContent===s,s);
const tap=async(fx,y=430)=>{await sleep(450);await page.touchscreen.tap(Math.round(fx*page.viewport().width),y);};
const swipe=async(dx,y=430)=>{const x0=dx>0?60:330;await page.touchscreen.touchStart(x0,y);for(let i=1;i<=10;i++){await page.touchscreen.touchMove(x0+dx*i/10,y);await sleep(8);}await page.touchscreen.touchEnd();};
const toShelf=async()=>{await page.click('#pmShelf');await page.waitForSelector('#shelf:not(.hidden)');};
const noSideways=()=>page.evaluate(()=>{const c=document.querySelector('#pager .pgs[data-i="2"] .pgcard');return document.documentElement.scrollWidth<=innerWidth&&c.scrollWidth<=c.clientWidth+1&&c.getBoundingClientRect().right<=innerWidth;});
const CARD='#pager .pgs[data-i="2"] .pgcard';
// select the characters [a, b) of a block's base text in the card, as a finger's handles would
const select=(pid,a,b)=>page.evaluate((sel,a,b)=>{const el=document.querySelector(sel),w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('rt')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
  const pt=off=>{w.currentNode=el;let n,at=0;while((n=w.nextNode())){if(off<at+n.length) return [n,off-at];at+=n.length;}return null;};
  const s=pt(a),e=pt(b-1),r=document.createRange();r.setStart(...s);r.setEnd(e[0],e[1]+1);getSelection().removeAllRanges();getSelection().addRange(r);},`${CARD} [data-pid="${pid}"]`,a,b);

await t.run(async()=>{
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await enterLocalMode(t,must);
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.tmp,'lessons.json'));
  await until(()=>/Restored|Added/i.test(document.querySelector('#toast').textContent));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.cover[aria-label^="Robot Lessons"]');
  const doc=await rec('doc:les'),b3=doc.blocks[3];
  ok('a restored block is stored as its base text plus the readings; other braces stay',b3.text==='今日はいい天気ですね。元気ですか。'&&b3.ruby.length===3&&b3.ruby[0].r==='きょう'&&b3.text.slice(b3.ruby[1].s,b3.ruby[1].e)==='天気'&&doc.layout==='pages'&&doc.blocks.at(-1).text.includes('{a|b}'));

  // ---- page view: 2 pictures, a lesson, 2 pictures, a lesson = 6 pages
  await openBook('Robot Lessons');
  ok('the lesson book opens in page view with 6 pages, "1 / 6"',await page.evaluate(()=>document.body.classList.contains('pgon'))&&(await counter())==='1 / 6'&&await page.$$eval('#pager .pgs[data-i]',l=>l.length===6&&l[2].classList.contains('txt')&&l[5].classList.contains('txt')));
  await swipe(250);ok('a swipe turns to the English page',await at('2 / 6'));
  await sleep(150);await tap(.1);ok('an edge tap turns to the lesson page',await at('3 / 6'));
  ok('the card draws furigana above the kanji',await page.$eval(CARD,c=>{const r=c.querySelector('ruby');return !!r&&r.querySelector('rt').textContent==='きょう'&&r.firstChild.textContent==='今日'&&r.querySelector('rt').getBoundingClientRect().bottom<=r.getBoundingClientRect().bottom;}));
  ok('the card scrolls inside itself',await page.$eval(CARD,c=>{const long=c.scrollHeight>c.clientHeight+50;c.scrollTop=200;const moved=c.scrollTop>0;c.scrollTop=0;return long&&moved&&c.getBoundingClientRect().bottom<=innerHeight;}));
  ok('390 px: no sideways scroll',await noSideways());
  ok('on a text page the pen is off and the corner swipe is away',await page.$eval('#pmPen',b=>b.disabled)&&await page.$eval('#pgCorner',c=>c.hidden));
  await t.shot('card-390');

  // ---- highlight and save a word, offsets into the base text
  await select('b3',5,7);await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  await page.click('#tool .sw[data-c="sky"]');await until(sel=>!!document.querySelector(sel+' mark.hl'),CARD);
  const hl=(await rec('state:les')).hl;
  ok('selected words are highlighted, kept as offsets into the base text',hl.length===1&&hl[0].segs[0].pid==='b3'&&hl[0].segs[0].s===5&&hl[0].segs[0].e===7&&await page.$eval(CARD+' mark.hl',m=>m.textContent.startsWith('天気')&&!!m.closest('ruby')));
  await select('b3',11,13);await until(()=>!!document.querySelector('#tool [data-a="word"]'));
  const copied=await page.evaluate(()=>{const r=getSelection().getRangeAt(0).cloneRange(),p=document.querySelector('#pager [data-pid="b3"]');r.selectNodeContents(p);getSelection().removeAllRanges();getSelection().addRange(r);
    const dt=new DataTransfer();document.dispatchEvent(new ClipboardEvent('copy',{clipboardData:dt,cancelable:true,bubbles:true}));return dt.getData('text/plain');});
  ok('copying leaves the readings out',copied.trim()==='今日はいい天気ですね。元気ですか。');
  await page.evaluate(()=>getSelection().removeAllRanges());await sleep(600);
  await select('b3',11,13);await sleep(600);await until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  await page.click('#tool [data-a="word"]');await until(()=>!document.querySelector('#wordBox').classList.contains('hidden'));
  const word=(await rec('state:les'))&&await page.evaluate(()=>document.querySelector('#wbTerm').textContent);
  ok('Word saves the Japanese selected, not the whole run',word==='元気');
  await page.click('#wbClose');await until(()=>!!document.querySelector('#pager .wd'));
  ok('the saved word is underlined in the card',await page.$eval(CARD+' .wd',w=>w.textContent.startsWith('元気')));
  await page.evaluate(()=>getSelection().removeAllRanges());await sleep(500);

  // ---- edge taps go on, the counter and slider count text pages
  await tap(.1);ok('an edge tap turns on from the lesson',await at('4 / 6'));
  await tap(.9);ok('and back',await at('3 / 6'));
  await swipe(250,600);ok('a swipe that starts on the card turns the page',await at('4 / 6'));
  await swipe(-250);await at('3 / 6');
  await page.click('#pmNum');
  ok('the slider runs to 6',await page.$eval('#pmSlide input',r=>r.max==='6'&&r.value==='3'));
  await page.click('#pmNum');
  // ---- bookmark the text page from the top bar, then leave and come back to the same page
  await tap(.5);await until(()=>document.body.classList.contains('pgbars'));
  await sleep(400); // the bar slides in
  await page.click('#bPgBm');
  ok('the ribbon button bookmarks the text page',await until(()=>document.querySelector('#pager .pgs[data-i="2"]').classList.contains('bmk')));
  await sleep(600);await page.reload({waitUntil:'networkidle0'});await t.reader();
  ok('after a reload the book is at the lesson page, highlight and bookmark kept',await at('3 / 6')&&await page.$eval(CARD,c=>!!c.querySelector('mark.hl'))&&await page.$eval('#pager .pgs[data-i="2"]',s=>s.classList.contains('bmk')));
  await page.setViewport({width:320,height:640,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(300);
  ok('320 px: no sideways scroll, the card fits',await noSideways());
  await t.shot('card-320');
  await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});await sleep(300);
  // ---- Scroll view holds the text too, and comes back to the page
  await page.click('#pmMode');await until(()=>!document.body.classList.contains('pgon'));await sleep(1000); // the column is placed once the pictures decode
  ok('Scroll view shows pictures and lessons in one column',await page.$$eval('#col figure.fig',l=>l.length===4)&&await page.$$eval('#col ruby',l=>l.length>5));
  await page.evaluate(()=>document.querySelector('#bPgMode').click());await until(()=>document.body.classList.contains('pgon'));
  ok('back in page view, on the lesson page',await at('3 / 6'));
  await page.evaluate(()=>document.querySelector('#bHome').click());await page.waitForSelector('#shelf:not(.hidden)');

  // ---- a lesson made of parts: boxes, listen, Romaji, Quiz, the next lesson
  await page.evaluate(()=>{window.__said=[];SpeechSynthesis.prototype.speak=u=>window.__said.push([u.text,u.lang]);SpeechSynthesis.prototype.getVoices=()=>[];});
  await openBook('Robot Cards');await page.click('#pager .pgs[data-i="0"]',{offset:{x:30,y:400}});await at('2 / 5');await sleep(500);
  const C1='#pager .pgs[data-i="1"] .pgcard',vis=s=>page.$eval(s,e=>getComputedStyle(e).visibility==='visible'&&e.getClientRects().length>0),press=async s=>{await page.$eval(s,e=>e.scrollIntoView({block:'center'}));await sleep(150);await page.click(s);};
  ok('the bar says which lesson, the items are boxes',(await page.$eval(C1+' .lhead b',b=>b.textContent))==='Lesson 1 of 2'&&await page.$$eval(C1+' .lx',l=>l.length===4));
  ok('a listen button for Japanese only, not a pattern in English',await page.$$eval(C1+' .lsay',l=>l.length===2));
  await press(C1+' .lxe .lsay');
  ok('Listen says the line without its readings, in Japanese, and the page stays',await page.evaluate(()=>JSON.stringify(window.__said)==='[["水を飲む","ja-JP"]]')&&(await counter())==='2 / 5');
  ok('the answer is covered, the meanings are not',!(await vis(C1+' .les-a'))&&await vis(C1+' .les-mean'));
  await press(C1+' .lc.a .lcov');ok('a tap shows the answer, and the page stays',await vis(C1+' .les-a')&&(await counter())==='2 / 5');
  await press(C1+' [data-les="romaji"]');ok('Romaji off hides the romaji',!(await vis(C1+' .les-ro')));
  await press(C1+' [data-les="quiz"]');ok('Quiz covers the meanings and the word-by-word line',!(await vis(C1+' .les-mean'))&&!(await vis(C1+' .les-words')));
  ok('the bar stays at the card\'s top edge while it scrolls',await page.$eval(C1,c=>{c.style.height='300px';c.scrollTop=150;const d=c.querySelector('.lhead').getBoundingClientRect().top-c.getBoundingClientRect().top,moved=c.scrollTop>50;c.style.height='';return moved&&Math.abs(d)<3;}));
  await press(C1+' .lc.mean .lcov');ok('one tap shows one meaning',await vis(C1+' .les-mean')&&await page.$$eval(C1+' .lc.mean.open',l=>l.length===1));
  ok('buttons are 44 px or more, nothing sideways',await page.$$eval(C1+' button',l=>l.filter(b=>b.getClientRects().length).every(b=>b.getBoundingClientRect().height>=43.5))&&await page.$eval(C1,c=>c.scrollWidth<=c.clientWidth+1));
  await press(C1+' [data-lgo]');ok('Next lesson goes to the next lesson',await at('4 / 5'));
  ok('Romaji and Quiz hold on every lesson',!(await vis('#pager .pgs[data-i="3"] .les-mean')));
  await page.click('#pager .pgs[data-i="3"] [data-lgo]');await at('2 / 5');
  ok('a meaning shown is covered again when the page is left',!(await vis(C1+' .les-mean')));
  await press(C1+' [data-les="quiz"]');await press(C1+' [data-les="romaji"]');ok('both switch back',await vis(C1+' .les-mean')&&await vis(C1+' .les-ro'));
  await t.shot('parts-390');
  // ---- a readings file: furigana on every kind of line of a chapter already here, its text and a highlight untouched
  const before=await rec('doc:cards');
  await toShelf();
  const furi={b10:'{水|みず} water · を object · {飲|の}む drink · {毎日|まいにち} every day · {友達|ともだち} friend',b11:'to drink {水|みず}'};
  writeFileSync(join(t.tmp,'furi.json'),JSON.stringify({app:'upwind',version:1,books:[],furigana:[{id:'cards',title:'Robot Cards',blocks:furi}]}));
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await (await page.$('#restoreFile')).uploadFile(join(t.tmp,'furi.json'));
  ok('the file says what it added, and what did not match',await until(()=>/Furigana added to 1 chapter · 1 line didn.t match/.test(document.querySelector('#toast').textContent)));
  await openBook('Robot Cards');await until(s=>!!document.querySelector(s),C1+' .les-words rt');
  ok('the word-by-word line has its reading above, 9 px or more, and no line is hidden under another',await page.$eval(C1+' .les-words',e=>{const rt=e.querySelector('rt'),a=rt.getBoundingClientRect(),up=e.previousElementSibling.getBoundingClientRect();return rt.textContent==='みず'&&parseFloat(getComputedStyle(rt).fontSize)>=9&&a.top>=up.bottom-1;}));
  ok('the stored book is as it was',JSON.stringify(await rec('doc:cards'))===JSON.stringify(before)&&(await rec('state:cards')).furi.b10===furi.b10);
  await t.shot('readings-390');
  await toShelf();

  // ---- the other two kinds of book are unchanged
  await openBook('Plain Pictures');
  ok('a book of pictures only opens in page view, "1 / 2", no text cards',(await counter())==='1 / 2'&&!(await page.$('#pager .pgcard'))&&!(await page.$eval('#pmPen',b=>b.disabled)));
  await toShelf();
  await openBook('A Text Book');
  ok('a book with words and a picture opens in the text reader, with furigana',await page.evaluate(()=>!document.body.classList.contains('pgon'))&&await page.$eval('#col .hp ruby rt',r=>r.textContent==='とうきょう'));
});
