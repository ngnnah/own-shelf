// downloads.js: the cleanup rule, the setting, the labels. (The IndexedDB side is tested in tests/browser/downloads.mjs.)
import {deviceParts,cloudEstimate,queueMerge,queueDone,queueLine,queueLeft,expiredIds,sweepDue,agoLabel,totalBytes,recordBytes,dlDaysOf,DAY,SWEEP_EVERY,DL_CHOICES,aheadWanted,lastChapterLine,shelfSummary,toFetch,estimateBytes,needsAsk,progressLine,firstChapters,groupDownloads,sizeText,CHUNK_MAX,BIG_DOWNLOAD,rangeBetween,inOrder,pickLine} from './downloads.js';
import {ok,done} from './test-util.mjs';
import {chunkBlocks} from './store.js';

{ // Space on this device: the rest is what the browser counts beyond the chapters and the app; never below zero, null when it can't say
  const a=deviceParts({usage:100,downloads:60,app:10}),b=deviceParts({usage:50,downloads:60,app:10}),c=deviceParts({usage:null,downloads:60,app:10});
  ok('device parts: the rest',a.total===100&&a.rest===30&&a.told);
  ok('device parts: an estimate below what was counted',b.total===70&&b.rest===0);
  ok('device parts: no estimate',c.total===70&&c.rest===null&&!c.told);
}
// Account space: an estimate from the number of pieces (chunkBlocks) the books are stored in, against what they really take
{
  let seed=7;const R=()=>(seed=seed*16807%2147483647)/2147483647,bytes=c=>c.reduce((a,x)=>a+JSON.stringify(x).length,0);
  for(const kb of [90,250,600]){
    const made=Array.from({length:60},()=>{const c=chunkBlocks(Array.from({length:15+Math.floor(R()*10)},(_,i)=>({id:'b'+i,sec:0,t:'img',src:'x'.repeat(Math.round(kb*1024*(.5+R())))})));return {words:0,bytes:bytes(c),chunks:c.length};});
    const real=made.reduce((a,b)=>a+b.bytes,0),e=cloudEstimate({chunks:made.reduce((a,b)=>a+b.chunks,0)},made.map(b=>({words:0})),made.slice(0,10));
    ok(`the estimate of 60 chapters of ${kb} KB pictures is within 10%`,Math.abs(e.books/real-1)<.1);
  }
  const text=cloudEstimate({chunks:3},[{words:1000},{words:1000},{words:1000}]);
  ok('text books count by their words, not as full pieces',text.books===24000&&text.total===24000);
  const mix=cloudEstimate({chunks:11,moments:2},[{words:1000},{words:0}],[{words:0,bytes:5e6,chunks:10}],500);
  ok('pages, text, moments and bookplates add up',mix.books===8000+10*5e5&&mix.moments===540e3&&mix.total===mix.books+mix.moments+500);
  ok('an empty account takes nothing',cloudEstimate({chunks:0},[]).total===0);
}

const now=new Date(2026,11,10,15,0).getTime();
const ago=d=>now-d*DAY;
const meta=[{id:'a',finished:true},{id:'b',finished:false},{id:'c',finished:true},{id:'d',finished:true}];
const info=[{id:'a',opened:ago(8)},{id:'b',opened:ago(90)},{id:'c',opened:ago(2)},{id:'d',opened:ago(7)}];
ok('7 days: a finished chapter not opened for more than 7 days goes',expiredIds(info,meta,7,now).join()==='a');
ok('an unfinished chapter stays however old (b, 90 days)',!expiredIds(info,meta,7,now).includes('b')&&!expiredIds(info,meta,30,now).includes('b'));
ok('a finished chapter opened 2 days ago stays; exactly 7 days is not more than 7',!expiredIds(info,meta,7,now).includes('c')&&!expiredIds(info,meta,7,now).includes('d'));
ok('30 days: nothing here is old enough',expiredIds(info,meta,30,now).length===0&&expiredIds([{id:'a',opened:ago(31)}],meta,30,now).join()==='a');
ok('Never (0) removes nothing',expiredIds(info,meta,0,now).length===0&&expiredIds(info,meta,undefined,now).length===0);
ok('opened missing: the saved date counts',expiredIds([{id:'a',saved:ago(10)}],meta,7,now).join()==='a'&&expiredIds([{id:'a'}],meta,7,now).join()==='a');
ok('a chapter whose book left the shelf goes, but only when the shelf is known',expiredIds([{id:'gone',opened:now}],meta,7,now).join()==='gone'&&expiredIds([{id:'gone',opened:now}],[],7,now).length===0&&expiredIds([{id:'gone',opened:now}],null,7,now).length===0);
ok('the cleanup runs at most once an hour',sweepDue(0,now)&&sweepDue(undefined,now)&&!sweepDue(now-1000,now)&&sweepDue(now-SWEEP_EVERY,now)&&sweepDue(now+5*SWEEP_EVERY,now));
ok('the setting: 7 by default, 0, 7 and 30 kept, anything else back to 7',dlDaysOf({})===7&&dlDaysOf(null)===7&&dlDaysOf({dlDays:0})===0&&dlDaysOf({dlDays:30})===30&&dlDaysOf({dlDays:12})===7&&DL_CHOICES.map(c=>c.label).join()==='Never,7 days,30 days');
ok('last read: today, yesterday, n days ago, then the date',agoLabel(ago(0),now)==='today'&&agoLabel(now-3*3600e3,now)==='today'&&agoLabel(ago(1),now)==='yesterday'&&agoLabel(ago(3),now)==='3 days ago'&&agoLabel(ago(13),now)==='13 days ago'&&/\d/.test(agoLabel(ago(20),now))&&!/ago/.test(agoLabel(ago(20),now)));
ok('a date from another year carries the year; never opened says so',/2025/.test(agoLabel(new Date(2025,2,3).getTime(),now))&&!/2026/.test(agoLabel(ago(20),now))&&agoLabel(0,now)==='not opened');
ok('sizes: the blocks\' own JSON length, summed',recordBytes({blocks:[{src:'x'.repeat(100)}]})>100&&recordBytes({})===2&&totalBytes([{bytes:3},{bytes:4},{}])===7);
const A={pageView:true,online:true,saveData:false,n:20,at:17,next:{id:'x',words:0}};
ok('read ahead: page view, on line, 3 pages from the end of a book of pages, the next one a book of pages',aheadWanted(A)&&aheadWanted({...A,at:19})&&aheadWanted({...A,n:3,at:0}));
ok('not before the last three pages',!aheadWanted({...A,at:16})&&!aheadWanted({...A,at:0}));
ok('not offline, not with the data saver on, not in scroll view',!aheadWanted({...A,online:false})&&!aheadWanted({...A,saveData:true})&&!aheadWanted({...A,pageView:false}));
ok('not when no chapter follows, or the next book is text (words), or the book is empty',!aheadWanted({...A,next:null})&&!aheadWanted({...A,next:{id:'t',words:40}})&&!aheadWanted({...A,next:{id:'u'}})&&!aheadWanted({...A,n:0,at:0}));
ok('the last-chapter line: seconds to one decimal, and where it came from',lastChapterLine({ms:400,from:'device'})==='Last chapter: 0.4 s, from this device'&&lastChapterLine({ms:2840,from:'server'})==='Last chapter: 2.8 s, from the server'&&lastChapterLine({ms:0,from:'device'})==='Last chapter: 0.0 s, from this device');
ok('no line before a chapter was opened here',lastChapterLine(undefined)===''&&lastChapterLine({})===''&&lastChapterLine({ms:-1,from:'server'})==='');
// ---- a shelf's downloads (v62)
ok('a downloaded text book stays when its shelf entry has words, however old; a book of pages still goes',expiredIds([{id:'t',opened:ago(90)},{id:'a',opened:ago(90)}],[{id:'t',words:900,finished:true},{id:'a',words:0,finished:true}],7,now).join()==='a');
ok('a text book whose entry left the shelf goes too',expiredIds([{id:'t',opened:now}],[{id:'x',words:3}],7,now).join()==='t');
const bk=n=>Array.from({length:n},(_,i)=>({id:'c'+(i+1),words:900}));
ok('summary: "8 of 12 chapters on this device · 1.4 MB"',shelfSummary(bk(12),new Map([...Array(8)].map((_,i)=>['c'+(i+1),183500])))==='8 of 12 chapters on this device · 1.4 MB');
ok('summary: none on the device has no size; one chapter is singular; books off the shelf are not counted',shelfSummary(bk(12),new Map())==='0 of 12 chapters on this device'&&shelfSummary(bk(1),new Map([['c1',2048]]))==='1 of 1 chapter on this device · 2 KB'&&shelfSummary(bk(2),new Map([['zz',9e9]]))==='0 of 2 chapters on this device');
ok('what to fetch: the shelf\'s books not on the device, in shelf order',toFetch(bk(5),new Map([['c2',1],['c4',1]])).join()==='c1,c3,c5'&&toFetch(bk(2),new Map([['c1',1],['c2',1]])).length===0);
ok('the progress line',progressLine(3,12)==='Downloading 3 of 12');
ok('estimate: each chunk at most 700 KB; a book with no nChunks counts one; ask above 200 MB',estimateBytes(['a','b'],new Map([['a',3]]))===4*CHUNK_MAX&&!needsAsk(BIG_DOWNLOAD)&&needsAsk(BIG_DOWNLOAD+1)&&needsAsk(estimateBytes(Array.from({length:160},(_,i)=>'m'+i),new Map(Array.from({length:160},(_,i)=>['m'+i,10])))));
ok('sizes in words: KB, MB with a decimal under 10 MB, GB',sizeText(500)==='1 KB'&&sizeText(1.5*1048576)==='1.5 MB'&&sizeText(30*1048576)==='30 MB'&&sizeText(2.5*1073741824)==='2.5 GB');
const part=(series,n,w=900)=>({series,books:Array.from({length:n},(_,i)=>({id:series+(i+1),words:w}))});
const F=o=>firstChapters({shelf:'s1',parts:[part('Novel',12)],have:new Map(),handled:[],...o});
ok('first chapters: the first three of a novel shelf, in order',F({}).join()==='Novel1,Novel2,Novel3');
ok('first chapters: fewer than three chapters gives what there is; a count can be set',F({parts:[part('Novel',2)]}).join()==='Novel1,Novel2'&&F({count:1}).join()==='Novel1');
ok('first chapters: never a book of pages (words 0), never a shelf of articles (no series)',F({parts:[part('Fable',50,0)]}).length===0&&F({parts:[part('',5)]}).length===0&&F({parts:[part('Novel',1)]}).length===0);
ok('first chapters: once any book of the shelf is on the device, or the shelf was handled, never again',F({have:new Map([['Novel9',5]])}).length===0&&F({parts:[part('Novel',12),{series:'',books:[{id:'loose',words:50}]}],have:new Map([['loose',5]])}).length===0&&F({handled:['s0','s1']}).length===0&&F({handled:['s0']}).length===3);
ok('first chapters: no shelf, no answer',firstChapters({shelf:'',parts:[part('Novel',3)],have:new Map(),handled:[]}).length===0);
const infos=[{id:'a',bytes:3e6,opened:5},{id:'b',bytes:1e6,opened:9},{id:'c',bytes:2e6,opened:7},{id:'d',bytes:1e6,opened:1}],shOf=id=>({a:'s1',b:'s1',c:'s2',d:''})[id];
const g=groupDownloads(infos,shOf,x=>'Shelf '+x);
ok('Settings rows: two books of one shelf are one row with count, size and its own ids; a lone book of a shelf and a loose book stay single',g.length===3&&g[0].kind==='shelf'&&g[0].name==='Shelf s1'&&g[0].n===2&&g[0].bytes===4e6&&g[0].ids.join()==='a,b'&&g[1].kind==='book'&&g[1].id==='c'&&g[2].id==='d');
ok('Settings rows: newest opened first, and nothing is lost',groupDownloads([],shOf,String).length===0&&g.reduce((a,r)=>a+(r.n||1),0)===4);

// Choose chapters
const ids=['a','b','c','d','e','f'];
ok('a range runs from the anchor to the target, both in',rangeBetween(ids,'b','e').join()==='b,c,d,e');
ok('a range runs either way (the target before the anchor)',rangeBetween(ids,'e','b').join()==='b,c,d,e');
ok('a range of one is that one; a missing end gives none',rangeBetween(ids,'c','c').join()==='c'&&rangeBetween(ids,'x','c').length===0&&rangeBetween(ids,'c','x').length===0&&rangeBetween([],'a','b').length===0);
ok('the picks come in reading order; those the page does not know follow, in the order picked',inOrder(['d','z','a','y','c'],new Map(ids.map((x,i)=>[x,i]))).join()==='a,c,d,z,y');
ok('the bar says how many are picked and how many are on this device',pickLine(12,8)==='12 selected · 8 on this device'&&pickLine(1,0)==='1 selected · 0 on this device');
ok('with no device store (on is -1) it only counts; with none picked it invites a tap',pickLine(3,-1)==='3 selected'&&pickLine(0,5)==='Tap books to select'&&pickLine(0,-1)==='Tap books to select');

// the download queue
const q0=queueMerge(null,'u1',['a','b','c','d']);
ok('queue: a new one holds the ids in order, the total, no tries',q0.ids.join()==='a,b,c,d'&&q0.total===4&&q0.tries===0&&queueDone(q0)===0);
ok('queue: a new start keeps what an older queue of the same account still holds, after its own ids, without doubles',queueMerge({uid:'u1',ids:['c','d','e'],total:5,tries:2},'u1',['b','c']).ids.join()==='b,c,d,e');
ok('queue: another account\'s old queue is not kept',queueMerge({uid:'u2',ids:['x'],total:1,tries:0},'u1',['a']).ids.join()==='a');
const q1={uid:'u1',ids:['c','d'],total:4,tries:0};
ok('queue line: running says which of how many and that it carries on while the app is open',queueLine(q1,true)==='Downloading 3 of 4 · carries on while the app is open');
ok('queue line: waiting says how many are left and when it resumes',queueLine(q1,false)==='2 of 4 chapters still to download · carries on when the app is open and online');
ok('queue left: a chapter already on the device, or no longer on the shelf, is dropped',queueLeft(q1,new Set(['c','d']),new Map([['c',1]])).join()==='d'&&queueLeft(q1,new Set(['c']),new Map()).join()==='c');
done();
