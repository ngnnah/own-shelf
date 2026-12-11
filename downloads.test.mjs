// downloads.js: the cleanup rule, the setting, the labels. (The IndexedDB side is tested in tests/browser/downloads.mjs.)
import {expiredIds,sweepDue,agoLabel,totalBytes,recordBytes,dlDaysOf,DAY,SWEEP_EVERY,DL_CHOICES,aheadWanted,lastChapterLine} from './downloads.js';
import {ok,done} from './test-util.mjs';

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
done();
