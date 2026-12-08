// Demo screenshots for the README and the blog: WEBP_DIR=<dir> node tests/browser/screenshots.mjs (WEBP_DIR optional: also writes the blog's WebPs; lib.mjs reads argv[2] as the repo, so no args)
// Local mode, public-domain demo books only (Long's 1862 Meditations, Enchiridion). Not part of `npm run test:browser`.
import {start,addMarkdown,enterLocalMode} from './lib.mjs';
import {mkdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const img=join(dirname(fileURLToPath(import.meta.url)),'..','..','docs','img');
const webp=process.env.WEBP_DIR;if(webp)mkdirSync(webp,{recursive:true});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const t=await start('screenshots',8211);
const p=t.page;
const snap=async(name,webName)=>{
  await p.addStyleTag({content:'#toast{display:none!important}'}).catch(()=>{});
  await wait(300);
  await p.screenshot({path:join(img,`screen-${name}.png`)});
  if(webp&&webName)await p.screenshot({path:join(webp,`${webName}.webp`),type:'webp',quality:80});
};
const med=`# Meditations

By Marcus Aurelius

## Book 2

Begin the morning by saying to thyself, I shall meet with the busy-body, the ungrateful, arrogant, deceitful, envious, unsocial. All these things happen to them by reason of their ignorance of what is good and evil.

Remember how long thou hast been already putting off these things, and how often thou hast received an opportunity from the gods, and yet dost not use it.

Such as are thy habitual thoughts, such also will be the character of thy mind; for the soul is dyed by the thoughts.

## Book 4

Take away thy opinion, and then there is taken away the complaint, I have been harmed. Take away the complaint, I have been harmed, and the harm is taken away.

The best way of avenging thyself is not to become like the wrong-doer.`;
const filler=(s,n)=>Array(n).fill(s).join(' ');
const books=[
  ['enchiridion.md',`# Enchiridion\n\nBy Epictetus\n\nSome things are in our control and others not. ${filler('Opinion, pursuit, desire and aversion are in our control.',12)}\n\n${filler('Remember that thou art an actor in a play, of such a part as the master may choose.',14)}`],
  ['walk.md',`# Notes on walking slowly\n\nBy A pasted article\n\n${filler('Walking slowly lets the day arrive at the pace it wants.',20)}\n\n${filler('Notice one small thing and write it down.',25)}`],
  ['letters.md',`# Letters from a Stoic\n\nBy Seneca\n\n${filler('It is not that we have a short time to live, but that we waste much of it.',30)}\n\n${filler('We suffer more often in imagination than in reality.',30)}`],
  ['med.md',med],
];
await t.run(async()=>{
  await p.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
  await enterLocalMode(t,()=>{});
  // import sheet: the Add dialog with a pasted passage
  await p.click('#addBtn');await p.waitForSelector('#importM:not(.hidden)');
  await p.evaluate(()=>{const d=new DataTransfer();d.setData('text/plain','Notes on walking slowly\n\nWalking slowly lets the day arrive at the pace it wants. Notice one small thing and write it down.');document.querySelector('#paste').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));});
  await wait(900);
  await snap('import','');
  await p.keyboard.press('Escape');await wait(400);
  if(await t.vis('#importM')){await p.evaluate(()=>document.querySelector('#importM').classList.add('hidden'));}
  for(const [f,md] of books)await addMarkdown(t,f,md,f);
  await wait(800);
  // reader: highlight + note
  await p.evaluate(()=>document.querySelector('#col .sec-h, #col h2')?.scrollIntoView());
  await p.evaluate(()=>{for(const e of document.querySelectorAll('#col p')){if(/^Remember how/.test(e.textContent))e.id='demoA';if(/^Such as are/.test(e.textContent))e.id='demoB';}});
  await t.select('#demoA');
  await p.click('#tool [data-c="sky"]');await wait(400);
  await p.click('mark.hl.c-sky');await t.until(()=>!document.querySelector('#tool').classList.contains('hidden'));
  await p.click('#tool [data-a="note"]');await p.waitForSelector('#noteBox:not(.hidden)');
  await p.type('#noteTa','Read this before the morning meeting.');await p.click('#noteSave');await wait(500);
  await t.select('#demoB');await p.keyboard.press('3');await wait(400);
  await p.evaluate(()=>getSelection().removeAllRanges());
  await p.evaluate(()=>{const h=[...document.querySelectorAll('#col h2,#col h3,#col .sec')].find(e=>/Book 2/.test(e.textContent));(h||document.querySelector('#col p')).scrollIntoView();window.scrollBy(0,-90);});
  await snap('reader','own-shelf-reader');
  // desktop reader
  await p.setViewport({width:1280,height:800,deviceScaleFactor:1});await wait(500);
  await snap('desktop','');
  await p.setViewport({width:390,height:844,deviceScaleFactor:2});await wait(300);
  // shelf
  await p.click('#bHome');await p.waitForSelector('#shelf:not(.hidden)');await wait(600);
  await p.evaluate(()=>{const e=[...document.querySelectorAll('#shelfBody *')].find(x=>/Unsorted/.test(x.textContent)&&x.children.length===0);window.scrollTo(0,(e?.getBoundingClientRect().top||0)+scrollY-60);});
  await snap('shelf','own-shelf-shelf');
  // notebook
  await p.click('#nbBtn');await p.waitForSelector('#nbList .hcard');await wait(600);
  await snap('notebook','own-shelf-notebook');
});
// Keep each PNG small: quantise to 48 colours with Pillow.
import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
for(const f of readdirSync(img).filter(f=>/^screen-.*\.png$/.test(f)))
  execFileSync('python3',['-c','import sys;from PIL import Image;i=Image.open(sys.argv[1]).convert("RGB");i.quantize(48,dither=Image.Dither.FLOYDSTEINBERG).save(sys.argv[1],optimize=True)',join(img,f)]);
