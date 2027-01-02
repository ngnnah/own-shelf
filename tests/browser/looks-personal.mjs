// The two personal Looks, Lotus & peach and Perfume River (design/looks.json pins; art in art/ornaments and art/textures,
// at stable paths the CSS names): their cards in Settings → Look, picking one (per device, at once, kept), their fonts
// and art files loading only when chosen, every art file the CSS names served as an image, the ornaments on screen
// (the horse and the pig as bookends on every shelf, a Look's own line under each shelf, a peach or a flag at each
// checkpoint, a peach or the Thiên Mụ tower on "The end.", the quill and inkpot beside the note editor, a cream plate
// behind the dark art at night), the peach bookmark as the reader's ribbon and as the scrubber's handle under the bar
// (the same size and hit area as the other Looks', and it still scrubs), text, ribbon and highlight colours as readable
// as in the other Looks, no sideways scroll at 390, 375 and 320 px. Screenshots, shelf and reader at 390 and 1280 px,
// day and night: tests/browser/out/looks-personal/.
// Usage: node tests/browser/looks-personal.mjs [repo dir]
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,sleep,enterLocalMode,addMarkdown,readSettings} from './lib.mjs';

const t=await start('looks-personal',8195);
const {page,ok,must,until}=t;
const outDir=join(dirname(fileURLToPath(import.meta.url)),'out','looks-personal');mkdirSync(outDir,{recursive:true});
const css=readFileSync(join(t.repo,'styles.css'),'utf8');
const NAMES={lotus:'Lotus & peach',river:'Perfume River'};
const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')||'{}'));
const setPrefs=o=>page.evaluate(o=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');Object.assign(p,o);localStorage.setItem('upwind:prefs',JSON.stringify(p));},o);
const look=()=>page.evaluate(()=>document.documentElement.dataset.look||'');
const tok=n=>page.evaluate(n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim(),n);
const fontLinks=()=>page.$$eval('link[rel=stylesheet]',ls=>ls.map(l=>l.href).filter(h=>h.includes('fonts.googleapis.com')).join(' '));
const settle=()=>page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const home=async()=>{if(await t.vis('#notebook')){await page.click('#nbBack');await page.waitForSelector('#shelf:not(.hidden)');}if(!(await t.vis('#shelf'))){await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}};
const reload=async()=>{await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');await home();await settle();};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
const view=(w,h=844,d=2)=>page.setViewport({width:w,height:h,deviceScaleFactor:d});
const closeSettings=async()=>{await page.keyboard.press('Escape');await page.waitForSelector('#setM',{hidden:true}).catch(()=>{});};
// the computed background-image of an element's pseudo-element (or itself)
const bg=(sel,ps=null)=>page.$eval(sel,(e,ps)=>getComputedStyle(e,ps).backgroundImage,ps).catch(()=>'');
const BOOK='# Atlas of Winds\n\nBy Ines Calder\n\n'+[1,2,3,4].map(i=>`## Part ${i}\n\n`+'Plain words for a plain test book on the shelf, long enough to scroll. '.repeat(30).replace(/(.{240}) /g,'$1\n\n')).join('\n\n');
// WCAG contrast of a token pair, and of ink on each highlight tint laid over the page
const pairs=()=>page.evaluate(()=>{
  const cs=getComputedStyle(document.documentElement),c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const rgba=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data];};
  const over=(top,bot)=>{c.fillStyle=bot;c.fillRect(0,0,1,1);c.fillStyle=top;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data];};
  const lum=a=>{const [r,g,b]=a.slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return +((Math.max(x,y)+.05)/(Math.min(x,y)+.05)).toFixed(2);};
  const v=n=>cs.getPropertyValue('--'+n).trim(),paper=v('paper'),sheet=v('sheet'),ink=rgba(v('ink'));
  const o={'ink on page':ratio(ink,rgba(paper)),'ink on card':ratio(ink,rgba(sheet)),'muted on page':ratio(rgba(v('muted')),rgba(paper)),'muted on card':ratio(rgba(v('muted')),rgba(sheet)),
    'ribbon colour on page':ratio(rgba(v('buoy')),rgba(paper)),'accent on page':ratio(rgba(v('sea')),rgba(paper)),'bar text on bar':ratio(rgba(v('chrome-ink')),rgba(v('chrome')))};
  for(const k of ['sky','coral','amber','sun','mint']) o['ink on '+k]=ratio(ink,over(v(k),paper));
  return o;
});

await t.run(async()=>{
  await scheme('light');
  await enterLocalMode(t,must);
  await addMarkdown(t,'atlas.md',BOOK,'Atlas of Winds');
  await home();await settle();
  // a second shelf holds a book, so the shelves show several rows
  await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();
  await home();

  /* the cards */
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  const opts=await page.$$eval('#sLook .lk',os=>os.map(o=>o.dataset.look+':'+o.querySelector('.lk-name').textContent));
  ok('Settings → Look lists Classic, the three Looks and the two personal Looks',opts.join('|')==='classic:Classic|leather:Leather & vellum|ukiyoe:Ukiyo-e|scroll:Scroll|lotus:Lotus & peach|river:Perfume River');
  ok('a radiogroup of six cards, each at least 44 px tall',await page.$$eval('#sLook .lk',bs=>bs.length===6&&bs.every(b=>b.getBoundingClientRect().height>=44)));
  const card=await page.$$eval('#sLook .lk',bs=>Object.fromEntries(bs.filter(b=>/lotus|river/.test(b.dataset.look)).map(b=>[b.dataset.look,['.lk-pic','.lk-band','.lk-t'].map(q=>{const e=b.querySelector(q),c=getComputedStyle(e);return q==='.lk-t'?c.color:c.backgroundColor;}).concat(b.querySelector('.lk-d').textContent)])));
  const rgb=h=>{const n=parseInt(h.slice(1),16);return `rgb(${n>>16}, ${n>>8&255}, ${n&255})`;};
  ok('Lotus & peach\'s card draws its own paper, peach leather and ink',card.lotus[0]===rgb('#EBD7BA')&&card.lotus[1]===rgb('#753322')&&card.lotus[2]===rgb('#2A1B12'));
  ok('Perfume River\'s card draws its own paper, pale band and ink',card.river[0]===rgb('#EFDFC6')&&card.river[1]===rgb('#D9CDB2')&&card.river[2]===rgb('#1D2626'));
  await page.$eval('#sLooks',e=>{e.open=true;});await page.focus('#sLook .lk[data-look=scroll]');await page.keyboard.press('ArrowRight');
  ok('arrow keys reach the personal cards',await page.evaluate(()=>document.activeElement.dataset.look)==='lotus');
  await closeSettings();
  await view(320,640);
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');await settle();
  ok('at 320 px the six cards fit: no sideways scroll, none clipped',await page.evaluate(()=>{const d=document.documentElement,m=document.querySelector('.set-body');return d.scrollWidth<=d.clientWidth&&m.scrollWidth<=m.clientWidth&&[...document.querySelectorAll('#sLook .lk')].every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;});}));
  await closeSettings();await view(390);

  /* picking each */
  const ART={lotus:{orn:['bookends-horse-pig','bookmark-peach','quill-inkpot','peach','divider-lotus','corner-vine'],tex:['paper-lotus-day.jpg','leather-peach.webp']},
             river:{orn:['bookends-horse-pig','bookmark-peach','quill-inkpot','checkpoint-flag','thien-mu-tower','wave-sun','lily'],tex:['vellum-river-day.jpg']}};
  for(const v of ['lotus','river']){
    await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
    await page.click(`#sLook .lk[data-look="${v}"]`);await settle();
    ok(`${NAMES[v]}: one tap applies it at once, with its card checked`,await look()===v&&await page.$eval('#sLook .lk[aria-checked=true]',b=>b.dataset.look)===v);
    ok(`${NAMES[v]}: kept in this device's prefs, never in the synced settings`,(await prefs()).look===v&&!JSON.stringify(await readSettings(page)||{}).includes(v));
    await closeSettings();
    await reload();
    ok(`${NAMES[v]}: still the Look after a reload`,await look()===v);
    const f=await fontLinks();
    ok(`${NAMES[v]}: ${v==='lotus'?'asks for Cormorant Garamond only':'asks for no heading font beyond the base'}`,v==='lotus'?/Cormorant\+Garamond/.test(f)&&!/IM\+Fell|Zen/.test(f):!/Cormorant|IM\+Fell|Zen/.test(f));
    ok(`${NAMES[v]}: headings use its font`,(await tok('--display')).startsWith(v==='lotus'?'"Cormorant Garamond"':'"EB Garamond"'));
    ok(`${NAMES[v]}: the browser bar takes its chrome`,await page.$$eval('meta[name=theme-color]',(ms,c)=>ms.every(m=>m.content===c),await tok('--chrome')));
    // the art the CSS names for this Look is served, as an image, and is small
    const urls=await page.evaluate(()=>{const o=new Set();for(const s of document.styleSheets){let rs;try{rs=s.cssRules;}catch(e){continue;}for(const r of rs){const x=r.cssText;if(!x.includes('data-look="'+document.documentElement.dataset.look+'"')) continue;for(const m of x.matchAll(/url\("?(art\/[^")]+)"?\)/g)) o.add(m[1]);}}return [...o];});
    const st=await page.evaluate(async us=>{const o=[];for(const u of us){const r=await fetch(u),b=await r.blob();o.push([u,r.status,r.headers.get('content-type')||'',b.size]);}return o;},urls);
    const miss=ART[v].orn.filter(n=>!urls.includes(`art/ornaments/${n}.svg`)).concat(ART[v].tex.filter(n=>!urls.includes(`art/textures/${n}`)));
    ok(`${NAMES[v]}: names its ornaments and textures (${urls.length} files${miss.length?', missing '+miss:''})`,miss.length===0);
    ok(`${NAMES[v]}: every art file is served as an image`,st.length>0&&st.every(s=>s[1]===200&&s[2].startsWith('image/')));
    ok(`${NAMES[v]}: no texture over 40 KB (${Math.max(...st.filter(s=>s[0].includes('textures')).map(s=>Math.round(s[3]/1024)))} KB biggest)`,st.filter(s=>s[0].includes('textures')).every(s=>s[3]<40*1024));
    // on the shelf
    const books=await page.evaluate(()=>{const r=document.querySelector('.shelf-row:not(.shut) .books');if(!r) return null;const b=getComputedStyle(r,'::before'),a=getComputedStyle(r,'::after');return {b:b.backgroundImage,a:a.backgroundImage,bw:parseFloat(b.width),aw:parseFloat(a.width),bh:parseFloat(b.height)};});
    ok(`${NAMES[v]}: the horse and the pig stand as bookends on every open shelf`,!!books&&books.b.includes('bookends-horse-pig')&&books.a.includes('bookends-horse-pig')&&books.bw>20&&books.aw>20&&books.bh>40);
    const pl=await bg('.plank','::before');
    ok(`${NAMES[v]}: ${v==='lotus'?'peach leather under each shelf':'a river line under each shelf'}`,v==='lotus'?pl.includes('leather-peach'):pl.includes('data:image/svg')&&await page.$eval('.plank',e=>parseFloat(getComputedStyle(e,'::before').height))===12);
    ok(`${NAMES[v]}: a ${v==='lotus'?'peach':'lily'} beside each shelf's name`,(await bg('.shelf-label','::after')).includes(v==='lotus'?'peach.svg':'lily.svg'));
    // the reader
    await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await settle();
    const dots=await page.$$eval('.cp .dot',ds=>ds.map(d=>getComputedStyle(d).backgroundImage));
    ok(`${NAMES[v]}: ${v==='lotus'?'a peach':'a flag'} at each checkpoint (${dots.length})`,dots.length>=2&&dots.every(d=>d.includes(v==='lotus'?'peach.svg':'checkpoint-flag.svg')));
    ok(`${NAMES[v]}: the checkpoint's check mark is hidden under the art`,await page.$eval('.cp .dot',e=>getComputedStyle(e).color==='rgba(0, 0, 0, 0)'));
    const land=await page.$eval('.land',e=>{const c=getComputedStyle(e,'::after');return {bg:c.backgroundImage,w:parseFloat(c.width),h:parseFloat(c.height)};});
    ok(`${NAMES[v]}: ${v==='lotus'?'a peach':'the Thiên Mụ tower'} on "The end."`,land.bg.includes(v==='lotus'?'peach.svg':'thien-mu-tower.svg')&&land.w>30&&land.h>40);
    ok(`${NAMES[v]}: the ribbon is the peach bookmark, in the bar and on the rail`,(await bg('#hbar .bookmark')).includes('bookmark-peach.svg')&&(await bg('#rail .bookmark')).includes('bookmark-peach.svg'));
    ok(`${NAMES[v]}: the checkpoint art is drawn: ${dots.length} on the page, the flag ${v==='river'?'in a pastel gold, not red':'a peach'}`,v==='lotus'||/#D2B062/i.test(readFileSync(join(t.repo,'art/ornaments/checkpoint-flag.svg'),'utf8')));
    // the ornament between sections and the title's corner
    ok(`${NAMES[v]}: a corner ornament beside the title`,(await bg('.hero','::after')).includes(v==='lotus'?'corner-vine.svg':'lily.svg'));
    // the note editor
    await t.select('#col p.hp');await page.click('#tool [data-a="note"]');await page.waitForSelector('#noteBox:not(.hidden)');await settle();
    const q=await page.$eval('#noteBox .row',e=>{const c=getComputedStyle(e,'::before'),r=e.getBoundingClientRect();return {bg:c.backgroundImage,w:parseFloat(c.width),h:parseFloat(c.height),inView:r.right<=innerWidth+1&&r.left>=-1};});
    ok(`${NAMES[v]}: the quill and inkpot beside the note editor, inside the screen`,q.bg.includes('quill-inkpot.svg')&&q.w>30&&q.h>40&&q.inView);
    await t.page.screenshot({path:join(outDir,`${v}-light-390-note.png`)});
    await page.click('#noteSave');await page.waitForSelector('#noteBox',{hidden:true}).catch(()=>{});
    await home();
  }

  /* the ribbon as the scrubber's handle: the same size and hit area as another Look's, visible, and it scrubs */
  const handle=async v=>{
    await setPrefs({look:v,theme:'light'});await view(390);await reload();
    await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await settle();
    return page.evaluate(()=>{const h=document.querySelector('#hbar'),b=h.querySelector('.bookmark'),r=h.getBoundingClientRect(),m=b.getBoundingClientRect(),cs=getComputedStyle(b);
      const mid=document.elementFromPoint(m.left+m.width/2,m.top+m.height/2);
      return {bar:[Math.round(r.width),Math.round(r.height)],mark:[+m.width.toFixed(1),+m.height.toFixed(1)],display:cs.display,vis:cs.visibility,ptr:cs.pointerEvents,hit:!!mid&&(mid===h||h.contains(mid)),shown:m.bottom>0&&m.top>=0&&r.top<innerHeight};});
  };
  const ref=await handle('leather');
  for(const v of ['lotus','river']){
    const h=await handle(v);
    ok(`${NAMES[v]}: the ribbon under the bar is the same size as Leather's (${h.mark.join('×')} px), the track the same (${h.bar.join('×')})`,h.mark.join()===ref.mark.join()&&h.bar.join()===ref.bar.join()&&h.bar[1]===30);
    ok(`${NAMES[v]}: the ribbon is shown, takes no clicks itself and the tap lands on the track`,h.display==='block'&&h.vis==='visible'&&h.ptr==='none'&&h.hit&&h.shown);
    const box=await page.$eval('#hbar',e=>{const r=e.getBoundingClientRect();return {x:r.left,y:r.top+r.height/2,w:r.width};});
    const before=await page.evaluate(()=>scrollY);
    await page.mouse.move(box.x+20,box.y);await page.mouse.down();await page.mouse.move(box.x+box.w*.5,box.y,{steps:6});await page.mouse.move(box.x+box.w*.8,box.y,{steps:6});
    const mid=await page.evaluate(()=>({y:scrollY,drag:document.querySelector('#hbar').classList.contains('drag'),tip:getComputedStyle(document.querySelector('#hbar .tr-tip')).opacity}));
    await page.mouse.up();
    ok(`${NAMES[v]}: dragging the peach scrubs through the text (${Math.round(before)} → ${Math.round(mid.y)})`,mid.y>before+200&&mid.drag);
    ok(`${NAMES[v]}: the tip shows while it is held`,mid.tip==='1');
    ok(`${NAMES[v]}: the ribbon's art is drawn, not the app's ribbon (the symbol is hidden)`,await page.$eval('#hbar .bookmark',e=>getComputedStyle(e.querySelector('use')).display==='none'&&getComputedStyle(e).backgroundImage.includes('bookmark-peach')));
    // Focus mode keeps the app's short ribbon size
    await page.click('#bFocus');await sleep(150);
    const fm=await page.$eval('#hbar .bookmark',e=>{const r=e.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)];});
    ok(`${NAMES[v]}: in Focus mode the ribbon keeps the app's size (${fm.join('×')})`,fm[0]===9&&fm[1]===13);
    await page.click('#bFocus');await sleep(100);
  }

  /* day and night: text, ribbon and highlights as readable as in the other Looks; the cream plate behind the dark art */
  for(const v of ['leather','lotus','river']) for(const s of ['light','dark']){
    await setPrefs({look:v,theme:s});await view(390);await reload();
    const p=await pairs();
    if(v==='leather'){console.log(`  leather ${s}:`,JSON.stringify(p));continue;}
    console.log(`  ${v} ${s}:`,JSON.stringify(p));
    const bad=Object.entries(p).filter(([k,r])=>r<(k==='ribbon colour on page'||k==='accent on page'?4.5:k.includes('bar')||k.startsWith('ink')||k.startsWith('muted')?4.5:4.5));
    ok(`${NAMES[v]} ${s}: ink, muted text, ribbon colour, accent, bar text and the five highlight tints all read at 4.5:1 or more${bad.length?' (fail: '+bad.map(b=>b.join(' ')).join(', ')+')':''}`,bad.length===0);
    ok(`${NAMES[v]} ${s}: the page texture is a file`,(await page.evaluate(()=>getComputedStyle(document.body).backgroundImage)).includes('/art/textures/'));
    if(s==='dark'){
      ok(`${NAMES[v]} night: the dark art sits on a cream plate (--plate), the bookends lifted`,(await tok('--plate'))==='#EFE3C8'&&(await tok('--lift')).startsWith('brightness'));
      ok(`${NAMES[v]} night: the bookends are lifted on the shelf`,await page.$eval('.shelf-row:not(.shut) .books',e=>getComputedStyle(e,'::before').filter.startsWith('brightness')));
      await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await settle();
      ok(`${NAMES[v]} night: the end's ornament has the cream plate`,await page.$eval('.land',e=>getComputedStyle(e,'::after').backgroundColor)==='rgb(239, 227, 200)');
      ok(`${NAMES[v]} night: the theme is dark`,await page.evaluate(()=>document.documentElement.dataset.theme)==='dark');
      await home();
    }else{
      ok(`${NAMES[v]} day: no plate behind the art`,(await tok('--plate'))==='transparent');
    }
  }
  // automatic Theme follows the system
  await setPrefs({look:'lotus',theme:'auto'});await reload();await scheme('dark');await settle();
  ok('automatic Theme: a dark system gives Lotus & peach its night, plate included',(await tok('--paper'))==='#2A2017'&&(await tok('--plate'))==='#EFE3C8'&&await page.$eval('meta[name=theme-color]',m=>m.content)==='#4A1E14');
  await setPrefs({look:'river'});await reload();await settle();
  ok('…and Perfume River its night',(await tok('--paper'))==='#1C2224'&&(await tok('--plate'))==='#EFE3C8');
  await scheme('light');await settle();
  ok('…and a light system its day',(await tok('--paper'))==='#EFDFC6');

  /* no sideways scroll at 390, 375 and 320 px, on the shelf, in the reader and at the end of the text */
  for(const v of ['lotus','river']) for(const w of [390,375,320]) for(const s of ['light','dark']){
    await setPrefs({look:v,theme:s,view:'shelves'});await view(w,700);await reload();
    await page.addStyleTag({content:'html,body{overflow-x:visible!important}'});
    const shelf=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
    await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await settle();
    const rd=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(150);
    const end=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.land').getBoundingClientRect().right<=innerWidth);
    ok(`${NAMES[v]} ${s} at ${w} px: no sideways scroll on the shelf, in the reader, at the end (backstop off)`,shelf&&rd&&end);
    await home();
  }

  /* screenshots: shelf and reader, 390 and 1280 px, day and night, both Looks */
  for(const v of ['lotus','river']) for(const s of ['light','dark']) for(const [w,h,d] of [[390,844,2],[1280,900,1]]){
    await setPrefs({look:v,theme:s,view:'shelves'});await view(w,h,d);await reload();await sleep(200);
    await page.screenshot({path:join(outDir,`${v}-${s}-${w}-shelf.png`)});
    await page.click('.cover[aria-label^="Atlas of Winds"]');await t.reader();await settle();
    await page.evaluate(()=>scrollTo(0,document.querySelector('.cp')?document.querySelector('.cp').getBoundingClientRect().top+scrollY-420:300));await sleep(300);
    await page.screenshot({path:join(outDir,`${v}-${s}-${w}-reader.png`)});
    await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));await sleep(300);
    await page.screenshot({path:join(outDir,`${v}-${s}-${w}-end.png`)});
    await home();
  }
});
