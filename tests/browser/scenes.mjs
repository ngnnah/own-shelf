// Scenes: Settings → Scene (None, then Library, Highlands, Ship, Zen garden, Forest, Dark fantasy, Cabin, Beach, Water
// village), an optional public-domain painting per device in prefs.scene (never synced), None by default and then
// today's look unchanged; data-scene on <html> picks it and styles.css draws #scene. Each scene sets at once and
// survives a reload, its picture loads and is credited, None restores the Look; on a phone the picture fills the shelf
// screen behind the books under paper cards and is the reader's top bar, on a wide screen a paper card holds the shelf
// and the reader's page is a card between the picture's margins; the page itself stays plain paper; text on a card, and
// the bar's icons under their scrim, meet 4.5:1 over the lightest and the darkest picture, day and night, in every Look.
// Screenshots: tests/browser/out/scenes/.
// Usage: node tests/browser/scenes.mjs [repo dir]
import {mkdirSync,existsSync,readFileSync,statSync,readdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {start,enterLocalMode,addQuietEngine} from './lib.mjs';

const t=await start('scenes',8222);
const {page,ok,must}=t;
const outDir=join(dirname(fileURLToPath(import.meta.url)),'out','scenes');mkdirSync(outDir,{recursive:true});
const IDS=['library','highlands','ship','zen','forest','dark','cabin','beach','water'];
const NAMES=['None','Library','Highlands','Ship','Zen garden','Forest','Dark fantasy','Cabin','Beach','Water village'];
const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('upwind:prefs')||'{}'));
const scene=()=>page.evaluate(()=>document.documentElement.dataset.scene||'');
const settle=()=>page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
const home=async()=>{if(!(await t.vis('#shelf'))){await page.click('#bHome');await page.waitForSelector('#shelf:not(.hidden)');}};
const reload=async()=>{await page.reload({waitUntil:'networkidle0'});await page.waitForSelector('#shelf:not(.hidden),#reader:not(.hidden),#notebook:not(.hidden)');await home();await settle();};
const view=async(w,h)=>{await page.setViewport({width:w,height:h,deviceScaleFactor:1,hasTouch:w<600,isMobile:w<600});await settle();};
const scheme=s=>page.emulateMediaFeatures([{name:'prefers-color-scheme',value:s}]);
async function pick(label){
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  await page.click(`#sScene .sc[data-scene="${label}"]`);
  await page.keyboard.press('Escape');await page.waitForSelector('#setM',{hidden:true}).catch(()=>{});await settle();
}
async function setLook(v){await page.evaluate(v=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');p.look=v;localStorage.setItem('upwind:prefs',JSON.stringify(p));},v);}
async function setScene(v){await page.evaluate(v=>{const p=JSON.parse(localStorage.getItem('upwind:prefs')||'{}');p.scene=v;localStorage.setItem('upwind:prefs',JSON.stringify(p));},v);}
const openBook=async()=>{await page.evaluate(()=>document.querySelector('#shelfBody [data-open]').click());await t.reader();await settle();};
// what an element sits on: [r,g,b,a] of the first ancestor with an opaque colour, or 'scene' when a picture is met first
const sits=(sel)=>page.evaluate(sel=>{
  for(let e=document.querySelector(sel);e;e=e.parentElement){
    const c=getComputedStyle(e);if(c.backgroundImage.includes('art/scenes')) return 'scene';
    const m=c.backgroundColor.match(/[\d.]+/g).map(Number);if((m[3]??1)>=.99) return m.slice(0,3);
  }
  return 'none';
},sel);
// worst-case contrast of an element's text colour over what it sits on: the element's translucent paper card laid over
// pure white and pure black (the lightest and darkest a picture can be), the worse of the two
const cardContrast=(sel,cardSel)=>page.evaluate((sel,cardSel)=>{
  const px=(v)=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data];};
  const lum=a=>{const [r,g,b]=a.slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  const el=document.querySelector(sel),card=document.querySelector(cardSel);if(!el||!card) return 0;
  const q=px(getComputedStyle(card).backgroundColor),m=q.slice(0,3),a=q[3]/255;
  const ink=px(getComputedStyle(el).color);
  return Math.min(...[[255,255,255],[0,0,0]].map(u=>ratio(ink,m.slice(0,3).map((v,i)=>v*a+u[i]*(1-a)))));
},sel,cardSel);
// white icons over the bar's two-colour scrim, the lightest picture under the lighter end of it
const barContrast=()=>page.evaluate(()=>{
  const bar=document.querySelector('#bar'),bg=getComputedStyle(bar).backgroundImage;
  const alphas=[...bg.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)].map(m=>+m[1]);if(!alphas.length) return 0;
  const a=Math.min(...alphas),dark=[12,9,6],under=dark.map(v=>v*a+255*(1-a));
  const lum=c=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
  const icon=(getComputedStyle(document.querySelector('#bar .ib')).color.match(/\d+/g)||[]).slice(0,3).map(Number);
  const x=lum(icon),y=lum(under);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
});
const geo=sel=>page.evaluate(sel=>{const e=document.querySelector(sel);if(!e) return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return {x:r.left,y:r.top,w:r.width,h:r.height,disp:c.display,bgc:c.backgroundColor,bgi:c.backgroundImage,rad:parseFloat(c.borderTopLeftRadius)||0,pad:c.paddingTop+'|'+c.paddingLeft+'|'+c.maxWidth};},sel);
const alpha=c=>{const m=c.match(/[\d.]+/g).map(Number);return m[3]??1;};

await t.run(async()=>{
  await scheme('light');
  await enterLocalMode(t,must);
  await addQuietEngine(t,must);
  await home();await settle();

  /* None is the default and leaves today's look unchanged */
  const base={shelf:await geo('#shelf'),hero:await geo('.sh-hero>div')};
  ok('first visit: no scene (prefs.scene unset, no data-scene on <html>)',!(await prefs()).scene&&await scene()==='');
  ok('…and #scene is not drawn',(await geo('#scene')).disp==='none');
  ok('…so the shelf has no card and no paper behind its title',base.shelf.rad===0&&alpha(base.shelf.bgc)===0&&alpha(base.hero.bgc)===0);

  /* the picker */
  await page.click('#setBtn');await page.waitForSelector('#setM:not(.hidden)');
  const cards=()=>page.$$eval('#sScene .sc',bs=>bs.map(b=>[b.dataset.scene,b.getAttribute('aria-checked'),b.tabIndex,b.querySelector('.lk-name').textContent]));
  const cs=await cards();
  ok('Settings → Scene is a radiogroup of ten cards: None, then the nine scenes',cs.length===10&&cs.map(c=>c[3]).join('|')===NAMES.join('|')&&await page.$eval('#sScene',g=>g.getAttribute('role')==='radiogroup'&&!!g.getAttribute('aria-labelledby')));
  ok('None is checked and is the tab stop',cs[0][1]==='true'&&cs[0][2]===0&&cs.slice(1).every(c=>c[1]==='false'&&c[2]===-1));
  ok('the Scene picker sits right after the Look picker',await page.evaluate(()=>{const a=document.querySelector('#sLook').closest('.fl'),b=document.querySelector('#sScene').closest('.fl');let e=a.nextElementSibling;while(e&&e!==b) e=e.nextElementSibling;return !!e&&b.compareDocumentPosition(document.querySelector('#sWorker'))&Node.DOCUMENT_POSITION_FOLLOWING;}));
  ok('each scene card shows its own small picture',await page.$$eval('#sScene .sc[data-scene]:not([data-scene=""]) .sc-pic',ps=>ps.every(p=>/art\/scenes\/t\/\w+\.webp/.test(p.style.backgroundImage))));
  await page.focus('#sScene .sc[data-scene=""]');await page.keyboard.press('ArrowRight');
  ok('the arrow keys move through the cards (roving tab stop)',await page.evaluate(()=>document.activeElement.dataset.scene)==='library'&&(await cards()).filter(c=>c[2]===0).map(c=>c[0]).join()==='library');
  await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');
  ok('…and wrap round to the last',await page.evaluate(()=>document.activeElement.dataset.scene)==='water');
  await page.keyboard.press('Escape');await page.waitForSelector('#setM',{hidden:true}).catch(()=>{});

  /* the pictures: files, sizes, credits */
  const credits=readFileSync(join(t.repo,'art/scenes/CREDITS.md'),'utf8');
  for(const id of IDS){
    const f=join(t.repo,'art/scenes',id+'.webp'),th=join(t.repo,'art/scenes/t',id+'.webp');
    ok(`${id}: picture under 250 KB, thumbnail under 20 KB`,existsSync(f)&&statSync(f).size<250*1024&&existsSync(th)&&statSync(th).size<20*1024);
    ok(`${id}: credited with a Commons page and a public-domain licence`,new RegExp('`'+id+'\\.webp`[^\\n]*commons\\.wikimedia\\.org/wiki/File:[^\\n]*PD-').test(credits));
  }
  ok('no other picture is in art/scenes',readdirSync(join(t.repo,'art/scenes')).filter(n=>n.endsWith('.webp')).length===9);

  /* choosing each scene: at once, per device, kept across a reload, never synced */
  for(const id of IDS){
    await pick(id);
    const ok1=await scene()===id&&(await prefs()).scene===id;
    const g=await geo('#scene');
    const loads=await page.evaluate(id=>fetch(`art/scenes/${id}.webp`).then(r=>r.ok&&r.headers.get('content-type')).catch(()=>false),id);
    ok(`${id}: chosen at once, kept in this device's prefs, drawn as #scene with its own picture`,ok1&&g.disp==='block'&&g.bgi.includes(`art/scenes/${id}.webp`)&&/image\/webp/.test(loads));
    await reload();
    ok(`${id}: still chosen after a reload, and its card is the checked one`,await scene()===id&&await page.evaluate(()=>{const b=document.querySelector('#sScene .sc[aria-checked=true]');return b&&b.dataset.scene;})===id);
  }
  ok('the choice is not in the synced settings',!JSON.stringify(await page.evaluate(()=>new Promise(res=>{const r=indexedDB.open('upwind',1);r.onsuccess=()=>{const g=r.result.transaction('kv').objectStore('kv').get('settings:app');g.onsuccess=()=>{r.result.close();res(g.result||{});};};}))).includes('water'));

  /* None restores today's look */
  await pick('');
  ok('None clears data-scene and prefs.scene',await scene()===''&&!(await prefs()).scene);
  const back={shelf:await geo('#shelf'),hero:await geo('.sh-hero>div')};
  ok('…and the shelf is as it was before any scene (no #scene, no card, no paper behind the title)',(await geo('#scene')).disp==='none'&&JSON.stringify(back)===JSON.stringify(base));
  if(JSON.stringify(back)!==JSON.stringify(base)) console.log(JSON.stringify(base),'\n',JSON.stringify(back));
  await reload();
  ok('…also after a reload',await scene()===''&&(await geo('#scene')).disp==='none');

  /* where the design puts the picture, in every Look, day and night */
  const LOOKS=['classic','leather','ukiyoe','scroll','lotus','river'];
  const SHOW={leather:'highlands',classic:'forest',ukiyoe:'zen',scroll:'library',lotus:'beach',river:'water'};
  for(const look of LOOKS){
    for(const mode of ['light','dark']){
      await scheme(mode);
      await setLook(look);await setScene(SHOW[look]);
      /* phone: 390 */
      await view(390,844);await reload();
      const tag=`${look} ${mode} 390`;
      const sc=await geo('#scene'),shelf=await geo('#shelf'),hero=await geo('.sh-hero>div');
      ok(`${tag}: the picture fills the shelf screen behind the books`,sc.disp==='block'&&sc.w===390&&sc.h===844&&sc.y===0);
      ok(`${tag}: #shelf is no card (transparent, square), so the picture shows behind the books`,alpha(shelf.bgc)===0&&shelf.rad===0);
      ok(`${tag}: the title sits on a paper card`,alpha(hero.bgc)>.9&&hero.rad>=10);
      ok(`${tag}: the title card's text reads (4.5:1 over the lightest and the darkest picture)`,await cardContrast('.sh-hero h1','.sh-hero>div')>=4.5&&await cardContrast('.sh-hero .sh-stats','.sh-hero>div')>=4.5);
      ok(`${tag}: the Arrange by / View card and a shelf's name read`,await cardContrast('.sh-ctrl span','.sh-ctrl')>=4.5&&await cardContrast('.shelf-label','.shelf-label')>=4.5);
      if(await page.evaluate(()=>!!document.querySelector('#shVer')?.textContent)) ok(`${tag}: the version line sits on its own paper pill and reads`,await cardContrast('#shVer','#shVer')>=4.5);
      ok(`${tag}: nothing scrolls sideways`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(outDir,`${look}-${mode}-390-shelf.png`)});
      await openBook();
      const bar=await geo('#bar'),rd=await geo('#reader'),col=await geo('.col');
      ok(`${tag}: in the reader the picture is the top bar's, and the full-screen one is off`,bar.bgi.includes(`art/scenes/${SHOW[look]}.webp`)&&(await geo('#scene')).disp==='none');
      ok(`${tag}: the bar's icons read over the picture (scrim; 4.5:1 over its lightest pixel)`,await barContrast()>=4.5);
      ok(`${tag}: the page is plain paper (opaque, no picture under the text)`,Array.isArray(await sits('#col .hp'))&&alpha(rd.bgc)===1&&!rd.bgi.includes('art/scenes')&&!col.bgi.includes('art/scenes'));
      await page.screenshot({path:join(outDir,`${look}-${mode}-390-reader.png`)});
      await home();
      /* laptop: 1280 */
      await view(1280,800);await reload();
      const tag2=`${look} ${mode} 1280`;
      const sc2=await geo('#scene'),sh2=await geo('#shelf');
      ok(`${tag2}: a paper card holds the shelf, floating over the picture with the picture all round it`,sc2.disp==='block'&&alpha(sh2.bgc)===1&&sh2.rad>=18&&sh2.x>=16&&sh2.x+sh2.w<=1280-16&&sh2.y>=16);
      ok(`${tag2}: the shelf's text sits on the card's paper, not on the picture`,Array.isArray(await sits('.sh-hero h1'))&&Array.isArray(await sits('.shelf-label')));
      ok(`${tag2}: nothing scrolls sideways`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(outDir,`${look}-${mode}-1280-shelf.png`)});
      await openBook();
      const col2=await geo('.col'),rd2=await geo('#reader'),sc3=await geo('#scene');
      ok(`${tag2}: in the reader the picture shows in the margins beside the page`,sc3.disp==='block'&&col2.x>=100&&col2.x+col2.w<=1280-100&&alpha(rd2.bgc)===0);
      ok(`${tag2}: the page itself is plain paper`,alpha(col2.bgc)===1&&Array.isArray(await sits('#col .hp'))&&!col2.bgi.includes('art/scenes'));
      await page.screenshot({path:join(outDir,`${look}-${mode}-1280-reader.png`)});
      await home();
    }
  }
  await scheme('light');await view(390,844);

  /* the shelf's card is narrow on a laptop (the design's card is about 70% of the screen, the picture showing on both
     sides), only with a scene on; Scene None and a phone are unchanged; every view still fits it */
  await setLook('classic');await setScene('');
  const plain={};
  for(const w of [390,1280]){await view(w,800);await reload();const g=await geo('#shelf');plain[w]=[g.x,g.w];}
  await setScene('library');
  await view(390,844);await reload();
  const ph=await geo('#shelf');
  ok('390 px with a scene: the shelf is as wide as with Scene None (phones unchanged)',ph.x===plain[390][0]&&ph.w===plain[390][1]);
  for(const w of [900,1280,1440]){
    await view(w,800);await reload();
    const g=await geo('#shelf');
    ok(`${w} px with a scene: the card leaves painting on both sides, at least the design's margin (12% of the width)`,g.x>=w*.12&&w-(g.x+g.w)>=w*.12);
    for(const v of ['shelves','list','grid']){
      await page.click(`#segView [data-v="${v}"]`);await settle();
      ok(`${w} px, ${v} view: fits the narrower card, nothing scrolls sideways`,await page.evaluate(()=>{const s=document.querySelector('#shelf');return document.documentElement.scrollWidth<=innerWidth&&s.scrollWidth<=s.clientWidth+1;}));
    }
    await page.click('#segView [data-v="shelves"]');await settle();
    if(w===1280){
      await page.click('[data-shelf-new]');await page.waitForSelector('#shelfM:not(.hidden)');await page.type('#shName','Tales');await page.click('#shSave');await page.waitForSelector('#shelfM',{hidden:true});
      await page.click('#segView [data-v="grid"]');await settle();await page.click('[data-tile]');await settle();
      ok('1280 px: a shelf\'s own page (?shelf=) fits the card too',!!new URL(page.url()).searchParams.get('shelf')&&await page.evaluate(()=>{const s=document.querySelector('#shelf');return document.documentElement.scrollWidth<=innerWidth&&s.scrollWidth<=s.clientWidth+1;}));
      await page.goBack();await settle();
    }
  }
  await setScene('');await view(1280,800);await reload();
  const back1280=await geo('#shelf');
  ok('1280 px with Scene None: the shelf is as wide as before any scene',back1280.x===plain[1280][0]&&back1280.w===plain[1280][1]);

  /* Dark fantasy has a lighter night dim than the other scenes; by day every scene has none */
  const dimOf=async(id,mode)=>{await scheme(mode);await setScene(id);await reload();return page.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dim')));};
  const dDark=await dimOf('dark','dark'),dOther=await dimOf('library','dark');
  ok(`Dark fantasy's night dim (${dDark}) is lower than Library's (${dOther}), and still dims`,dDark>0&&dDark<dOther);
  ok('…the other scenes keep the same night dim',(await dimOf('forest','dark'))===dOther&&(await dimOf('water','dark'))===dOther);
  ok('…and by day Dark fantasy has no dim',(await dimOf('dark','light'))===0);
  await scheme('light');await view(390,844);

  await setLook('leather');await setScene('cabin');await reload();
  ok('with a scene chosen the app still opens and shows its shelf',await t.vis('#shelf')&&await scene()==='cabin');
  /* the sign-in screen draws no picture */
  ok('#scene is hidden while the sign-in screen is up',await page.evaluate(()=>{const s=document.querySelector('#signin');s.classList.remove('hidden');const d=getComputedStyle(document.querySelector('#scene')).display;s.classList.add('hidden');return d==='none';}));
});
