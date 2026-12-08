// Link import audit: how much of a page's own text the app's link import keeps, and which blocks it drops.
// It runs the app's own pipeline (parse.js's importArticle, as readable() in app.js does) in headless Chrome, then
// matches its blocks against the page's own (parse.js's pageBlocks, on a fresh parse: paragraphs, headings, list
// items, quotes and boxes of the article's part of the page, minus nav, headers, footers, asides, forms, figures,
// hidden and link-heavy blocks and boxes named for chrome). Coverage is the share of the page's letters the import
// holds; a missing block is "in" the article (between the title and the last block kept), or before or after it,
// where it is more likely chrome; extra is the share of the import's letters not among the page's blocks (a
// subtitle, captions, or junk).
//
// Usage: node tools/import-audit.mjs [options] [url|file.html ...]
//   no pages given: the corpus in tools/import-audit.txt
//   --show          list each page's missing blocks (always shown for one page)
//   --extra         list the import's blocks that aren't among the page's
//   --added         list the blocks fillGaps put back
//   --no-fill       run the pipeline without fillGaps
//   --blocks        print the import's blocks (pictures as img: <file> | <caption>)
//   --refresh       fetch again instead of using the cache
//   --repo=<dir>    run another checkout's pipeline (e.g. main, for before-and-after numbers); the page's blocks
//                   still come from this checkout's parse.js
//   --json=<file>   write the results
// An Internet Archive link (https://web.archive.org/web/2id_/<link>) is parsed with the original link as its base,
// as importLink does. Fetched pages are kept in tools/.cache/ (gitignored): never commit them. Needs Chrome for
// Testing (`npm run chrome` once, or CHROME_PATH; see chrome.mjs).
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';
import {CHROME} from './chrome.mjs';

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'..'),cache=join(here,'.cache');
const args=process.argv.slice(2),flag=n=>args.includes('--'+n),opt=n=>(args.find(a=>a.startsWith(`--${n}=`))||'').slice(n.length+3);
const repo=resolve(opt('repo')||root);
let pages=args.filter(a=>!a.startsWith('--'));
if(!pages.length) pages=readFileSync(join(here,'import-audit.txt'),'utf8').split('\n').map(l=>l.replace(/#.*/,'').trim()).filter(Boolean);
mkdirSync(cache,{recursive:true});

// The page as the Worker fetches it (worker/worker.js's headers), cached by its link.
const UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
async function load(src){
  if(!/^https?:/i.test(src)) return {url:'https://example.com/',html:readFileSync(src,'utf8')};
  const file=join(cache,src.replace(/^https?:\/\/(www\.)?/,'').replace(/[^\w.-]+/g,'_').slice(0,80)+'-'+createHash('sha1').update(src).digest('hex').slice(0,8)+'.html');
  const orig=(/^https:\/\/web\.archive\.org\/web\/[^/]+\/(https?:.+)$/.exec(src)||[])[1]; // an archived copy keeps the original link as its base
  if(existsSync(file)&&!flag('refresh')) return {url:orig||src,html:readFileSync(file,'utf8')};
  const r=await fetch(src,{headers:{'User-Agent':UA,'Accept':'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5','Accept-Language':'en'},redirect:'follow',signal:AbortSignal.timeout(20000)});
  if(!r.ok) throw new Error('HTTP '+r.status);
  const html=await r.text();writeFileSync(file,html);return {url:orig||r.url||src,html};
}
// Readability at the version index.html pins, cached.
async function readability(){
  const src=readFileSync(join(repo,'index.html'),'utf8').match(/src="(https:[^"]*readability[^"]*)"/i)[1];
  const file=join(cache,src.replace(/^https:\/\//,'').replace(/[^\w.-]+/g,'_'));
  if(!existsSync(file)) writeFileSync(file,await (await fetch(src)).text());
  return readFileSync(file,'utf8');
}

// Runs in the page with the pipeline's parse.js: the import's blocks. fill: false leaves gaps unfilled.
function runImport(html,url,fill){
  const doc=new DOMParser().parseFromString(html,'text/html'),b=doc.createElement('base');b.href=url;doc.head.prepend(b);
  if(typeof importArticle==='function'){const a=importArticle(doc,{fill});return a?a.blocks:[];}
  const dek=pageDek(doc),a=new Readability(markBareWrappers(unwrapParagraphs(liftArticleHeaders(doc)))).parse(); // a parse.js before importArticle
  return a?withDek(htmlToBlocks(a.content),dek):[];
}
// Runs in the page with this checkout's parse.js: the page's blocks (pageBlocks) matched against the import's.
function match(html,url,blocks){
  const doc=new DOMParser().parseFromString(html,'text/html'),b=doc.createElement('base');b.href=url;doc.head.prepend(b);
  const page=pageBlocks(doc).filter(b=>b.t!=='h1').map(({t,text})=>({t,text})),body=page.filter(b=>b.t!=='h1');
  const inKey=textKey(blocks.map(b=>b.text||'').join(' ')),pageKey=textKey(page.map(b=>b.text).join(' '));
  let total=0,held=0;body.forEach(b=>{const n=textKey(b.text).length;total+=n;held+=n*heldShare(b.text,inKey);});
  let all=0,extra=0;const extras=[];
  blocks.filter(b=>b.text).forEach(b=>{const n=textKey(b.text).length,f=heldShare(b.text,pageKey);all+=n;extra+=n*(1-f);if(f<0.5) extras.push(b.t+': '+b.text);});
  return {page:body.length,blocks:blocks.length,coverage:total?held/total:1,extraShare:all?extra/all:0,missing:missingText(doc,blocks).map(m=>`${m.span} ${m.t}: ${m.text}`),extra:extras};
}

const browser=await puppeteer.launch({executablePath:CHROME,headless:true,
  args:['--no-first-run',...(process.env.CHROME_ARGS||'').split(/\s+/).filter(Boolean)]});
const results=[];
try{
  const page=async dir=>{const p=await browser.newPage();await p.addScriptTag({content:await readability()});await p.addScriptTag({content:readFileSync(join(dir,'parse.js'),'utf8')});return p;};
  const pipe=await page(repo),ref=repo===root?pipe:await page(root);
  const cut=(s,n=150)=>s.length>n?s.slice(0,n-1)+'…':s;
  for(const src of pages){
    let r;
    try{
      const {url,html}=await load(src),blocks=await pipe.evaluate(runImport,html,url,!flag('no-fill'));
      r={src,...await ref.evaluate(match,html,url,blocks.map(({t,text})=>({t,text})))};
      if(flag('blocks')) r.all=blocks.map(b=>b.t==='img'?`img: ${b.src.split('/').pop()} | ${b.caption||''}`:`${b.t}: ${b.text||''}`);
      if(flag('added')){const bare=await pipe.evaluate(runImport,html,url,false),k=new Set(bare.map(b=>b.text));r.added=blocks.filter(b=>b.text&&!k.has(b.text)).map(b=>b.t+': '+b.text);}
    }catch(e){r={src,error:e.message};}
    results.push(r);
    const name=src.replace(/^https?:\/\/(www\.)?/,'');
    if(r.error){console.log(`  —    ${name}: ${r.error}`);continue;}
    const by=s=>r.missing.filter(m=>m.startsWith(s+' ')).length;
    console.log(`${(r.coverage*100).toFixed(0).padStart(4)}% ${name}  (${r.blocks} blocks; missing ${by('in')} in the article, ${by('before')+by('after')} around it, of ${r.page}; extra ${(r.extraShare*100).toFixed(0)}%)`);
    if(flag('show')||pages.length===1) r.missing.forEach(m=>console.log('       - '+cut(m)));
    if(flag('extra')) r.extra.forEach(m=>console.log('       + '+cut(m)));
    if(r.added) r.added.forEach(m=>console.log('       > '+cut(m)));
    if(flag('blocks')) r.all.forEach(m=>console.log('       = '+cut(m)));
  }
}finally{const p=browser.process();await browser.close();for(const s of p?.stdio||[]) s?.destroy();}
const ok=results.filter(r=>!r.error);
if(ok.length>1) console.log(`\n${ok.length} pages: mean coverage ${(ok.reduce((a,r)=>a+r.coverage,0)/ok.length*100).toFixed(1)}%, ${ok.filter(r=>r.coverage>=0.98).length} at 98% or more, mean extra ${(ok.reduce((a,r)=>a+r.extraShare,0)/ok.length*100).toFixed(1)}%${results.length>ok.length?`, ${results.length-ok.length} not fetched`:''}`);
if(opt('json')) writeFileSync(opt('json'),JSON.stringify(results,null,1));
