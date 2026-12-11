import {ok,done} from './test-util.mjs';
import {statusOf,dayCount,dateShort,dateLong,sinceLabel,epsText,metaLine,statsLine,groupFinished,matches,search,snippet,yearsOf,searchKey,chipCounts,passes,wallOf,fromShow,withDetails,hasDetails,isYmd,ymd,isLink,linkHref,placeName,malText,scoreDue,SCORE_AGE_MS} from './anime-core.js';
import {PHRASE_GROUPS,PHRASES} from './anime-phrases.js';

ok('status: nothing → To watch; Started → Watching; Finished → Finished; Dropped overrides',statusOf({})==='towatch'&&statusOf({started:'2026-11-02'})==='watching'&&statusOf({started:'2026-11-02',finished:'2026-12-01'})==='finished'&&statusOf({finished:'2026-12-01'})==='finished'&&statusOf({started:'2026-11-02',dropped:true})==='dropped'&&statusOf({finished:'2026-12-01',dropped:true})==='dropped');
ok('status: a bad date counts as none',statusOf({started:'soon'})==='towatch');
ok('day count: the start day is day 1',dayCount({started:'2026-11-02'},'2026-12-09')===38&&dayCount({started:'2026-12-09'},'2026-12-09')===1&&dayCount({started:'2026-12-10'},'2026-12-09')===null&&dayCount({},'2026-12-09')===null);
ok('day count: across a leap day and a year',dayCount({started:'2024-02-28'},'2024-03-01')===3&&dayCount({started:'2025-12-31'},'2026-01-02')===3);
ok('dates: short drops this year, long is d Mon yyyy',dateShort('2026-11-02','2026-12-09')==='Nov 2'&&dateShort('2025-11-02','2026-12-09')==='Nov 2 2025'&&dateLong('2023-09-29')==='29 Sep 2023'&&dateLong('2023-09')==='Sep 2023'&&dateLong('2023')==='2023'&&dateLong('')==='');
ok('since label',sinceLabel({started:'2026-11-02'},'2026-12-09')==='Since Nov 2'&&sinceLabel({},'2026-12-09')==='');
ok('episodes: plural, one, movie, none',epsText({eps:12})==='12 eps'&&epsText({eps:1})==='1 ep'&&epsText({type:'Movie',eps:1})==='Movie'&&epsText({})==='');
ok('meta line joins what there is',metaLine({source:'Crunchyroll',eps:12})==='Crunchyroll · 12 eps'&&metaLine({source:'Netflix',type:'Movie'})==='Netflix · Movie'&&metaLine({eps:3})==='3 eps'&&metaLine({})==='');
const L=[{id:1,title:'A',finished:'2026-03-01',started:'2026-02-01'},{id:2,title:'B',finished:'2026-07-01'},{id:3,title:'C',finished:'2025-12-30'},{id:4,title:'D',started:'2026-11-02'},{id:5,title:'E',started:'2026-11-03'},{id:6,title:'F'},{id:7,title:'G',started:'2026-01-01',dropped:true}];
ok('stats line: this year\'s finished by date, watching, to watch',statsLine(L,'2026-12-09')==='2026: 2 finished · 2 watching · 1 to watch');
ok('stats line: empty list says nothing',statsLine([],'2026-12-09')==='');
const g=groupFinished(L);
ok('finished groups: by year of Finished, newest first',g.length===2&&g[0].year==='2026'&&g[0].items.map(a=>a.id).join()==='2,1'&&g[1].year==='2025'&&g[1].items[0].id===3);
ok('search: title, English and Japanese titles, own words, phrases, accents folded',matches({title:'Lantern Tide',titleJa:'Tōmei no Shio'},'tomei')&&matches({title:'x',titleEn:'Moss Cathedral'},'cathedral moss')&&matches({title:'x',note:'the harbour scene'},'HARBOUR')&&matches({title:'x',tags:['Made me cry']},'cry')&&!matches({title:'Lantern'},'kite')&&matches({title:'x',moments:[{cap:'dusk'}]},'dusk'));
const C=[{status:0,source:'Netflix',moments:[1,2]},{source:'Crunchyroll',started:'2026-01-01'},{source:'Netflix',finished:'2026-01-01'},{source:'',dropped:true}];
const cc=chipCounts(C);
ok('chip counts: all, statuses, moments, places by use',cc.all===4&&cc.towatch===1&&cc.watching===1&&cc.finished===1&&cc.dropped===1&&cc.moments===2&&cc.places.map(p=>p.join(':')).join()==='Netflix:2,Crunchyroll:1');
ok('chip filter: status, place, all',passes({source:'Netflix'},'place:Netflix')&&!passes({source:'Hulu'},'place:Netflix')&&passes({finished:'2026-01-01'},'finished')&&!passes({},'finished')&&passes({},'all'));
ok('wall: every moment, newest first, with its show',wallOf([{id:'a',title:'A',moments:[{id:'1',at:5},{id:'2',at:9}]},{id:'b',title:'B',moments:[{id:'3',at:7}]}]).map(x=>x.m.id).join()==='2,3,1');
const f=fromShow({title:' Kite Season ',eps:12,type:'TV',synopsis:'',mal:5,foo:1},1000);
ok('new record: lookup fields kept, empty ones dropped, trimmed title, lists present',f.title==='Kite Season'&&f.eps===12&&f.mal===5&&!('synopsis' in f)&&!('foo' in f)&&f.tags.length===0&&f.moments.length===0&&f.added===1000&&/^a/.test(f.id)&&!f.id.includes('/'));
ok('new record: a typed title alone has no details',!hasDetails(fromShow({title:'Mist'}))&&hasDetails(fromShow({title:'Mist',eps:2})));
const w=withDetails({id:'a1',title:'mist',started:'2026-11-02',note:'mine',source:'Netflix',up:1},{title:'Mist Parade',eps:12,mal:3,synopsis:'s'},50);
ok('details applied: lookup fields in, the user\'s title, dates, place and words stay',w.title==='mist'&&w.eps===12&&w.mal===3&&w.synopsis==='s'&&w.started==='2026-11-02'&&w.note==='mine'&&w.source==='Netflix'&&w.up===50);
ok('ymd: local date as YYYY-MM-DD',ymd(new Date(2026,0,5))==='2026-01-05'&&isYmd('2026-01-05')&&!isYmd('2026-1-5'));
ok('phrases: nine groups, no duplicates, the groups in the design\'s order',PHRASE_GROUPS.map(g=>g[0]).join()==='Overall,Story,Characters,Look,Music and voices,How it felt,Pace and length,Who and when,Next'&&new Set(PHRASES).size===PHRASES.length&&PHRASES.length===PHRASE_GROUPS.reduce((n,[,l])=>n+l.length,0));
ok('isLink: http, https and www. only',isLink('https://a.com/x')&&isLink(' HTTP://a.com')&&isLink('www.a.com')&&!isLink('Netflix')&&!isLink('javascript:alert(1)')&&!isLink('ftp://a.com')&&!isLink('https://')&&!isLink('')&&!isLink(null));
ok('linkHref: http(s) addresses only, www. gets https',linkHref('www.a.com/x')==='https://www.a.com/x'&&linkHref('http://a.com')==='http://a.com'&&linkHref('javascript:alert(1)')===''&&linkHref('Netflix')==='');
ok('linkHref: a host without a dot (an address half typed) is no link yet',linkHref('https://crunch')===''&&linkHref('https://crunchyroll.com')==='https://crunchyroll.com'&&linkHref('www.')==='');
ok('placeName: a link is its host without www., other text stays',placeName('https://www.crunchyroll.com/series/G6/some-show?x=1')==='crunchyroll.com'&&placeName('www.netflix.com/title/1')==='netflix.com'&&placeName('http://Anime.Example.test:8080/a')==='anime.example.test'&&placeName('Library loan')==='Library loan'&&placeName('')==='');
const L2=[{source:'https://www.crunchyroll.com/a'},{source:'https://crunchyroll.com/b'},{source:'Crunchyroll'},{source:'www.hulu.com/x'}];
ok('chips group links by host; a chip filters by host',chipCounts(L2).places.map(p=>p.join(':')).join()==='crunchyroll.com:2,Crunchyroll:1,hulu.com:1'&&passes(L2[0],'place:crunchyroll.com')&&passes(L2[1],'place:crunchyroll.com')&&!passes(L2[2],'place:crunchyroll.com')&&passes(L2[2],'place:Crunchyroll'));
ok('metaLine shows a link as its host',metaLine({source:'https://www.crunchyroll.com/a/b',type:'TV',eps:12})==='crunchyroll.com · 12 eps');
// MyAnimeList's score: kept from a lookup with when it was read, shown with two decimals, asked again after a week
{
  const n=fromShow({title:'X',mal:5,malScore:8.1},1000);
  ok('fromShow keeps malScore with malScoreAt',n.malScore===8.1&&n.malScoreAt===1000);
  ok('fromShow without a score has neither',!('malScore' in fromShow({title:'X',mal:5},1000))&&!('malScoreAt' in fromShow({title:'X'},1000)));
  const w=withDetails({id:'a',title:'X',score:4,malScore:7,malScoreAt:1},{mal:5,malScore:8.25},2000);
  ok('withDetails takes the new score and its time, Nhat\'s own score stays',w.malScore===8.25&&w.malScoreAt===2000&&w.score===4);
  ok('withDetails without a score keeps the old one',withDetails({id:'a',malScore:7,malScoreAt:1},{mal:5},2000).malScoreAt===1);
  ok('malText: two decimals, blank without',malText({malScore:9.2})==='9.20'&&malText({malScore:8.734})==='8.73'&&malText({malScore:null})===''&&malText({})==='');
  const now=10*SCORE_AGE_MS;
  ok('scoreDue: a MAL id with no score yet',scoreDue({mal:1},now)&&scoreDue({mal:1,malScore:null},now));
  ok('scoreDue: not within a week, yes after',!scoreDue({mal:1,malScoreAt:now-1000},now)&&scoreDue({mal:1,malScoreAt:now-SCORE_AGE_MS-1},now));
  ok('scoreDue: a checked show with no MAL score yet waits a week too',!scoreDue({mal:1,malScore:null,malScoreAt:now-5},now));
  ok('scoreDue: none without a MAL id',!scoreDue({anilist:3},now)&&!scoreDue({},now));
}
// ---- search: fields, accents, words, years, ranking, speed ----
{
  const S=(list,q,today='2026-12-10')=>search(list,q,today).map(r=>r.a.id).join();
  const show=(id,o)=>({id,title:'Show '+id,...o});
  const one=(o,q)=>matches({id:'x',title:'Plain',...o},q);
  ok('search fields: every title',one({titleEn:'Moss Cathedral'},'cathedral')&&one({titleJa:'灯潮'},'灯潮')&&one({},'plain'));
  ok('search fields: synopsis, note, phrases, place, moment captions',one({synopsis:'A keeper and a robot'},'robot')&&one({note:'the harbour scene'},'harbour')&&one({tags:['Made me cry']},'cry')&&one({source:'Crunchyroll'},'crunchy')&&one({moments:[{cap:'Dusk on the pier'}]},'pier')&&!one({moments:[{cap:'x'}]},'pier'));
  ok('search: accents and case fold both ways',one({titleJa:'Tōmei no Shio'},'TOMEI')&&one({title:'Tomei'},'tōmei')&&one({note:'Café'},'cafe'));
  ok('search: every word must match, anywhere in the show',one({note:'harbour',synopsis:'robot'},'robot harbour')&&!one({note:'harbour'},'robot harbour')&&one({title:'Lantern'},'  lantern  ')&&!one({},'zzz'));
  ok('search: a blank query lists everything unranked',S([show('a'),show('b')],'   ')==='a,b');
  const Y=[show('aired',{aired:'2026-01-10'}),show('airedYear',{year:2026}),show('span',{started:'2025-11-01',finished:'2027-02-01'}),show('startedIn',{started:'2026-03-01',finished:'2026-05-01'}),show('before',{started:'2025-01-01',finished:'2025-12-31'}),
    show('watching',{started:'2025-06-01'}),show('droppedEnd',{started:'2025-06-01',dropped:true}),show('droppedFin',{started:'2025-06-01',finished:'2026-02-01',dropped:true}),show('finOnly',{finished:'2026-08-01'}),show('queue',{}),show('notYet',{started:'2027-01-01'})];
  const ids=q=>new Set(search(Y,q,'2026-12-10').map(r=>r.a.id));
  const y26=ids('2026');
  ok('year: first aired that year, by date or by `year`',y26.has('aired')&&y26.has('airedYear'));
  ok('year: Started in or before it and Finished in or after it',y26.has('span')&&y26.has('startedIn')&&!y26.has('before')&&ids('2025').has('span')&&ids('2027').has('span')&&!ids('2024').has('span'));
  ok('year: still watching runs through every year up to the current one, not beyond',y26.has('watching')&&ids('2025').has('watching')&&!ids('2024').has('watching')&&!ids('2027').has('watching'));
  ok('year: dropped with no Finished date counts for its Started year only; with a Finished date, through it',!y26.has('droppedEnd')&&ids('2025').has('droppedEnd')&&y26.has('droppedFin')&&ids('2025').has('droppedFin'));
  ok('year: Finished with no Started counts for its Finished year; unstarted shows only by aired year',y26.has('finOnly')&&!ids('2025').has('finOnly')&&!y26.has('queue')&&!y26.has('notYet'));
  ok('year: only four digits from 1900 to 2100 are years, else plain text',ids('1899').size===0&&ids('202').size===0&&S([show('t',{title:'Year 1899'})],'1899')==='t'&&search([show('o',{started:'2100-01-01',finished:'2100-02-01'})],'2100').length===1);
  ok('year: yearsOf',JSON.stringify(yearsOf({started:'2025-06-01',finished:'2026-01-01',aired:'2024'}))==='{"aired":2024,"from":2025,"to":2026}'&&yearsOf({}).from===null);
  ok('year + words: "2026 frieren" narrows, either order',S([show('f',{title:'Frieren',aired:'2026'}),show('g',{title:'Frieren',aired:'2023'}),show('h',{title:'Other',aired:'2026'})],'2026 frieren')==='f'&&S([show('f',{title:'Frieren',started:'2026-01-01',finished:'2026-02-01'})],'frieren 2026')==='f');
  ok('year hit says where: aired or watched; none when the title holds it',search([show('a',{aired:'2026-01'})],'2026')[0].hit.label==='aired in 2026'&&search([show('a',{started:'2026-01-01'})],'2026')[0].hit.label==='watched in 2026'&&search([show('a',{title:'Year 2026'})],'2026')[0].hit===null);
  const R=[show('syn',{title:'Aaa',synopsis:'a quiet harbour'}),show('cap',{title:'Bbb',moments:[{cap:'harbour lights'}]}),show('title',{title:'Harbour Days'}),show('mid',{title:'Ccc',tags:['harbour']}),show('inword',{title:'Seaharbour'})];
  ok('ranking: title (word start first), then phrase, then caption, then synopsis',S(R,'harbour')==='title,inword,mid,cap,syn');
  ok('ranking: a hit outside the title is named; a title hit has none',search(R,'harbour').map(r=>r.hit&&r.hit.label).join('|')==='||in your take|in a moment|in the synopsis');
  // My take: a phrase picked in Overall, Story or More phrases, and his own words, each found and named "in your take"
  const T=(rec,q)=>{const r=search([show('t',rec)],q);return r.length===1?r[0].hit:undefined;};
  ok('my take: a phrase picked in Overall, in Story and in More phrases is found, line says "in your take"',[['Glad I finished it','glad'],['Slow start, great payoff','payoff'],['Made me cry','cry'],["Didn't click for me",'click']].every(([t,q])=>{const h=T({tags:[t]},q);return h&&h.label==='in your take'&&snippet(show('t',{tags:[t]}),h)===t;}));
  ok('my take: his own words are found, line says "in your take" with a snippet',(()=>{const rec={note:'Cried at the lighthouse, then wanted a second season.'},h=T(rec,'lighthouse');return h&&h.label==='in your take'&&/lighthouse/.test(snippet(show('t',rec),h));})());
  ok('my take: a curly apostrophe from a phone keyboard finds "Didn\'t"; punctuation in the phrase needs no typing',T({tags:["Didn't click for me"]},'didn’t')!==undefined&&T({tags:['Slow start, great payoff']},'start great')!==undefined&&T({note:"it’s fine"},"it's")!==undefined);
  ok('my take: weights hold, own words 2 like the note, a picked phrase 3 like tags, title above both',(()=>{const L=[show('own',{title:'A',note:'ember'}),show('ph',{title:'B',tags:['ember']}),show('ti',{title:'Ember'})];return S(L,'ember')==='ti,ph,own'&&search(L,'ember').map(r=>r.score).join()==='5,3,2';})());
  const sn=snippet({note:'We walked the long way round to the harbour scene at dusk, every single time.'},{field:'note',word:'harbour'});
  ok('snippet: a short piece around the word, with ellipses; accents mapped; none for a year hit',sn.includes('harbour')&&sn.startsWith('…')&&sn.endsWith('…')&&sn.length<=50&&snippet({note:'Tōmei harbour'},{field:'note',word:'tomei'})==='Tōmei harbour'&&snippet({},{label:'aired in 2026'})==='');
  ok('index: built once per record, rebuilt when `up` changes',(()=>{const a={id:'k',title:'One',up:1};const k1=searchKey(a);const same=searchKey(a)===k1;a.title='Two';a.up=2;return same&&matches(a,'two')&&!matches(a,'one');})());
  // speed: 500 shows with long synopses, notes and captions
  const words='harbour lantern moss kite fog tide tin lighthouse robot keeper islands lights weather flames debts quiet slow turning adventure stranger water counting sea'.split(' ');
  let seed=7;const pick=()=>words[(seed=(seed*1103515245+12345)%2147483648)%words.length],sent=n=>Array.from({length:n},pick).join(' ');
  const big=Array.from({length:500},(_,i)=>({id:'b'+i,title:sent(3)+' '+i,titleEn:sent(2),titleJa:'灯'+i,synopsis:sent(90),note:i%3?sent(25):'',tags:['Made me cry','Slow burn'],source:'Crunchyroll',aired:String(1990+i%37),started:i%2?`20${10+i%16}-03-01`:undefined,finished:i%4===1?`20${12+i%14}-05-01`:undefined,moments:[{id:'m'+i,cap:sent(6),at:i}],up:i}));
  let t0=performance.now();big.forEach(searchKey);const build=performance.now()-t0;
  const qs=['h','ha','har','harb','harbour','harbour 2026','2026 lantern','moss kite fog'];
  t0=performance.now();let n=0;for(let r=0;r<20;r++)for(const q of qs)n+=search(big,q,'2026-12-10').length;const per=(performance.now()-t0)/(20*qs.length);
  console.log(`search timing, 500 shows: index built once in ${build.toFixed(1)} ms; one keystroke's filter and ranking ${per.toFixed(2)} ms (${n} results over the runs)`);
  ok('speed: 500 shows, one keystroke well under a frame',per<8&&n>0);
}
done();
