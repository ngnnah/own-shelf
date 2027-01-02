// How fast the library search is on a made-up library of 134 books (most novel chapters of a few thousand words, a few
// long books in two chunks), signed in to the faked Firebase of fakefirebase.mjs, with the CPU throttled 4x and each
// server read slowed to stand in for a phone: the time to first results (a list on screen) and to complete results,
// for a first search on a new device, a different search in the same session, and the first search after the app
// restarts. Times are printed; the checks are server reads and ratios between runs, which hold on a slow machine.
// Usage: node tests/browser/libsearch-speed.mjs [repo dir]
import {start} from './lib.mjs';
import {cloud} from './fakefirebase.mjs';

const t=await start('libsearch-speed',8192);
const {ok,must}=t;
const N=134,O={synth:N,lat:120,clat:25,cpu:4};
// Types q into the shelf's search box and waits for complete results; ms from typing to the first list and to the end
const timed=q=>t.page.evaluate(q=>new Promise((res,rej)=>{
  const b=document.querySelector('#shelfBody'),box=document.querySelector('#q'),r0=window.__reads,t0=performance.now();let first=null,sums=0;
  const chk=()=>{
    const s=b.querySelector('.lib-sum'),now=performance.now()-t0,mine=s&&(s.textContent.startsWith('Searching')||s.textContent.includes('“'+q+'”')); // not the last search's list
    if(mine&&first===null&&b.querySelector('.lib-r')) first=now;
    if(mine&&s.textContent.startsWith('Searching')) sums++;
    if(mine&&!s.textContent.startsWith('Searching')||b.querySelector('.empty')&&b.textContent.includes('“'+q+'”')) return res({first:first===null?now:first,done:now,reads:window.__reads-r0,searching:sums,n:b.querySelectorAll('.lib-r').length});
    if(now>170000) return rej(new Error('search never finished'));
    setTimeout(chk,10);
  };
  box.value=q;box.dispatchEvent(new Event('input'));chk();
}),q);
const fmt=r=>`first ${Math.round(r.first)} ms, complete ${Math.round(r.done)} ms, ${r.reads} reads, ${r.n} books`;

await t.run(async()=>{
  await cloud(t,'new',O);
  must(`${N} books on the shelf`,await t.page.evaluate(n=>+document.querySelector('#stats b').textContent>=n,N));
  const fresh=await timed('ritual');
  console.log('     fresh start, first search: '+fmt(fresh));
  const again=await timed('kamilo');   // another search in the same session
  console.log('     another search in the session: '+fmt(again));
  const same=await timed('ritual');
  console.log('     the same search again: '+fmt(same));
  await cloud(t,'session',O);
  await cloud(t,'session',O);
  const restart=await timed('ritual');
  console.log('     first search after a restart: '+fmt(restart));
  await cloud(t,'session',{...O,dropIx:true});
  const update=await timed('ritual');   // a warm Firestore cache but no device copy: the first search after this change ships
  console.log('     first search with a warm Firestore cache, no device copy: '+fmt(update));
  ok('the list is the same after the restart',restart.n===fresh.n&&fresh.n>20);
  ok('first results show before the text is all read',fresh.searching>0&&fresh.first<fresh.done/2);
  ok('another search in the session reads nothing',again.reads===0&&same.reads===0);
  ok('after a restart, no server read',restart.reads===0);
  console.log('     reads with no device copy: '+update.reads);
  ok('with no device copy, books come from the cache: no server read beyond the highlighted books\' two records (marks and the older state)',update.reads<=2*(N/10)+2&&update.done<fresh.done);
  ok('after a restart, complete results come in well under the first search\'s time',restart.done<fresh.done/3);
  ok('after a restart, first results are under a second',restart.first<1000);
  await cloud(t,'device',O);
  const device=await timed('ritual');
  console.log('     a new device (cache empty): '+fmt(device));
});
