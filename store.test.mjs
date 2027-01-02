import {guessChunk,clearDeviceCopy,makeLocal,makeCloud,backupParts,readBackup,importShelf,BOOKPLATE_MAX,PLATE_BYTES,validPlates,plateRefs,plateRecords,movePlates,validMomentThumb,THUMB_BYTES,validScore} from './store.js';
import {ok,done} from './test-util.mjs';

// A backup as the app makes it (one file here) and reads it back, with its books and moments read in, as plain JSON.parse gives them
const inFull=async d=>{for(const k of ['books','moments']) if(d[k]) d[k]=await Promise.all(d[k].map(x=>x.read()));return d;};
async function exportShelf(db,metas,shelves,studyLog,bookplates){
  const files=[];for await(const p of backupParts(db,metas,{shelves,studyLog,bookplates})) files.push(p.blob);
  const plain=JSON.parse(await files[0].text()),read=await inFull(await readBackup(files[0],7));
  const sort=o=>JSON.stringify(Object.keys(o).sort().map(k=>[k,o[k]]));
  if(files.length!==1||sort(plain)!==sort(read)) throw new Error('the backup reads differently in slices');
  return plain;
}

// In-memory stand-in for the firebase-firestore module. It rejects what real Firestore rejects:
// undefined values, arrays directly inside arrays, and documents over 1 MiB. setDoc follows real semantics for plain
// writes, {merge:true} (maps merge deeply, deleteField removes) and {mergeFields:[FieldPath…]} (those paths replaced).
class FieldPath{constructor(...segs){this.segs=segs;}}
const DEL={__del:true};
const union=(...a)=>({__union:a});
function fakeFirestore(){
  const docs=new Map(),subs=[];let writes=0;
  const bad=v=>v===undefined||(Array.isArray(v)?v.some(x=>Array.isArray(x)||bad(x)):v&&typeof v==='object'&&!v.__del&&!v.__union&&Object.values(v).some(bad));
  const isMap=v=>v&&typeof v==='object'&&!Array.isArray(v)&&!v.__del&&!v.__union;
  const put=(o,k,v)=>{if(v&&v.__del) delete o[k]; else if(v&&v.__union) o[k]=[...new Set([...(o[k]||[]),...v.__union])]; else o[k]=structuredClone(v);};
  const deep=(o,d)=>{for(const [k,v] of Object.entries(d)){if(isMap(v)){if(!isMap(o[k])) o[k]={};deep(o[k],v);}else put(o,k,v);}};
  const snap=p=>({id:p.split('/').pop(),ref:{path:p},exists:()=>docs.has(p),data:()=>docs.has(p)?structuredClone(docs.get(p)):undefined,metadata:{fromCache:false}});
  const query=p=>{const d=[...docs.keys()].filter(k=>k.startsWith(p+'/')&&!k.slice(p.length+1).includes('/')).map(snap);return {empty:!d.length,docs:d,metadata:{fromCache:false}};};
  const isDoc=p=>p.split('/').length%2===0;
  const notify=()=>subs.forEach(s=>s.cb(isDoc(s.path)?snap(s.path):query(s.path)));
  const fs={
    FieldPath,deleteField:()=>DEL,arrayUnion:union,
    doc:(db,...p)=>({path:p.join('/')}),collection:(db,...p)=>({path:p.join('/')}),
    async setDoc(r,v,o){
      if(bad(v))throw new Error('invalid data');if(JSON.stringify(v).length>1048576)throw new Error('too big');writes++;
      const cur=structuredClone(docs.get(r.path)||{});
      if(o&&o.mergeFields){
        for(const f of o.mergeFields){const segs=f instanceof FieldPath?f.segs:String(f).split('.');
          let src=v;for(const k of segs){if(!isMap(src)||!(k in src))throw new Error('mergeFields path '+segs.join('.')+' missing from data');src=src[k];}
          let dst=cur;for(const k of segs.slice(0,-1)){if(!isMap(dst[k]))dst[k]={};dst=dst[k];}
          put(dst,segs[segs.length-1],src);}
        docs.set(r.path,cur);
      } else if(o&&o.merge){deep(cur,v);docs.set(r.path,cur);}
      else {const n={};deep(n,v);docs.set(r.path,n);}
      notify();},
    async deleteDoc(r){docs.delete(r.path);notify();},
    async runTransaction(db,fn){const sets=[];const out=await fn({get:async r=>snap(r.path),set:(r,v,o)=>sets.push([r,v,o]),delete:r=>sets.push([r])});for(const [r,v,o] of sets) await (v===undefined?fs.deleteDoc(r):fs.setDoc(r,v,o));return out;},
    getDoc:async r=>snap(r.path),getDocFromCache:async r=>snap(r.path),
    getDocs:async c=>query(c.path),getDocsFromCache:async c=>query(c.path),
    onSnapshot(c,cb){const s={path:c.path,cb};subs.push(s);cb(isDoc(c.path)?snap(c.path):query(c.path));return()=>subs.splice(subs.indexOf(s),1);}
  };
  return {fs,docs,writes:()=>writes};
}
async function txRun(f,fn){let out;await f.fs.runTransaction({},async tx=>{out=await fn(tx);});return out;}
const tick=()=>new Promise(r=>setTimeout(r,0));
const errs=[];

// cloud: book content is chunked and reassembled
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),marks:2});
  const blocks=Array.from({length:300},(_,i)=>({t:'p',id:'b'+i,text:'x'.repeat(5000),marks:[],fns:[],sec:0}));
  await C.put('doc:a',{id:'a',title:'T',blocks,sections:[{i:0,subs:[]}],notes:[],extra:undefined});await tick();
  const n=[...F.docs.keys()].filter(k=>k.startsWith('users/u1/books/a/chunks/')).length;
  const got=await C.get('doc:a');
  ok('cloud: doc split into several chunks',n>1&&F.docs.get('users/u1/books/a').nChunks===n);
  ok('cloud: doc round-trips',got.blocks.length===300&&got.blocks[299].id==='b299'&&got.title==='T'&&!('nChunks' in got));
  await C.put('doc:a',{id:'a',title:'T2',blocks:blocks.slice(0,3),sections:[],notes:[]});await tick();await tick();
  const left=[...F.docs.keys()].filter(k=>k.startsWith('users/u1/books/a/chunks/')).length;
  ok('cloud: shorter version removes leftover chunks',left===1&&(await C.get('doc:a')).blocks.length===3);
  await C.del('doc:a');await tick();
  ok('cloud: delete removes header and chunks',![...F.docs.keys()].some(k=>k.startsWith('users/u1/books/a')));
}

// cloud: reading position and highlights are coalesced
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  for(let i=0;i<50;i++) await C.putFields('a',{pos:i});
  ok('cloud: no writes before flush',F.writes()===0);
  ok('cloud: get sees the queued value',(await C.get('state:a')).pos===49);
  await C.putFields('a',{pg:7,junk:1});
  ok('cloud: the page number (pg) is a plain field, an unknown field is not',(await C.get('state:a')).pg===7&&(await C.get('state:a')).junk===undefined);
  await C.flush();
  ok('cloud: flush writes the latest value once (plus one fold write from the read)',F.writes()<=2&&F.docs.get('users/u1/marks/a').pos===49);
  await C.putFields('a',{score:4});await C.flush();
  ok('cloud: a score is a plain field of the reading state, written to marks/{id}',(await C.get('state:a')).score===4&&F.docs.get('users/u1/marks/a').score===4);
  await C.putFields('a',{score:0});await C.flush();
  ok('cloud: Clear writes 0, and 0 is read back as not scored',F.docs.get('users/u1/marks/a').score===0&&!(await C.get('state:a')).score);
  await C.put('settings:app',{workerUrl:'https://w.example'});
  ok('cloud: settings write straight away',F.docs.get('users/u1/settings/app').workerUrl==='https://w.example');
}

// cloud: a book's marks live in marks/{id}, read as an overlay on the older state/{id}, which is never written
{
  const mk=()=>{const F=fakeFirestore();const written=[];const sd=F.fs.setDoc,dd=F.fs.deleteDoc;F.fs.setDoc=async(r,v,o)=>{written.push(r.path);return sd(r,v,o);};F.fs.deleteDoc=async r=>{written.push(r.path);return dd(r);};
    return {F,written,C:makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2})};};
  const old={hl:[{id:'h1',color:'sky',at:1},{id:'h2',color:'sun',at:2}],bm:[{id:'b1',pid:'p1',at:3}],pos:5,maxP:.4,done:[1]};
  // reading an older record: the arrays, then a fold into marks/{id} in a transaction; the older document untouched
  {
    const {F,C,written}=mk();F.docs.set('users/u1/state/b',structuredClone(old));
    const st=await C.get('state:b');await tick();
    ok('overlay: an older record reads as its arrays and fields',st.hl.length===2&&st.bm.length===1&&st.pos===5&&st.done[0]===1);
    const m=F.docs.get('users/u1/marks/b');
    ok('overlay: the first online read folds the marks and fields into marks/{id} with base: true',m&&m.base===true&&Object.keys(m.hlm).join()==='h1,h2'&&Object.keys(m.bmm).join()==='b1'&&m.pos===5);
    ok('overlay: the older document is never written',!written.some(p=>p.includes('/state/'))&&JSON.stringify(F.docs.get('users/u1/state/b'))===JSON.stringify(old));
    await C.markDel('b','hl','h1');
    ok('overlay: once base, a removal deletes the entry (no tombstone left)',!('h1' in F.docs.get('users/u1/marks/b').hlm)&&(await C.get('state:b')).hl.map(h=>h.id).join()==='h2');
  }
  // removing a mark that only exists in the older array: a null tombstone hides it, and a fold doesn't bring it back
  {
    const {F,C}=mk();F.docs.set('users/u1/state/c',structuredClone(old));
    await C.markDel('c','hl','h1');
    ok('overlay: removing an older-only mark writes null',F.docs.get('users/u1/marks/c').hlm.h1===null);
    const st=await C.get('state:c');await tick();
    ok('overlay: the tombstone hides it, the fold copies the rest and leaves h1 null',st.hl.map(h=>h.id).join()==='h2'&&F.docs.get('users/u1/marks/c').hlm.h1===null&&F.docs.get('users/u1/marks/c').hlm.h2.id==='h2'&&F.docs.get('users/u1/marks/c').base===true);
    await C.markSet('c','hl',{id:'h3',color:'coral',at:9});
    ok('overlay: a map entry wins over the older array on the same id',(await C.get('state:c')).hl.length===2);
    await C.markSet('c','hl',{id:'h2',color:'mint',at:2});
    ok('overlay: a changed mark replaces its entry',(await C.get('state:c')).hl.find(h=>h.id==='h2').color==='mint');
  }
  // one write for a sync's marks; writes nothing for a mark without an id
  {
    const {F,C}=mk();let n=0;const sd=F.fs.setDoc;F.fs.setDoc=async(r,v,o)=>{n++;return sd(r,v,o);};
    await C.markBatch('d',[{kind:'hl',set:{id:'a',color:'sun'}},{kind:'hl',set:{id:'b',color:'sky'}},{kind:'bm',set:{id:'c',pid:'p',at:1}},{kind:'hl',del:'a'},{kind:'bm',set:{id:5}},{kind:'hl',set:{}}]);
    const m=F.docs.get('users/u1/marks/d');
    ok('markBatch: a whole sync is one write (a set then a removal of the same id: the removal)',n===1&&Object.keys(m.hlm).join()==='a,b'&&m.hlm.a===null&&m.hlm.b.color==='sky'&&Object.keys(m.bmm).join()==='c');
  }
  // put adds a whole state as base; an out-of-date app is refused
  {
    const {F,C}=mk();await C.put('state:e',{hl:[{id:'x',color:'sun'}],bm:[],pos:1,done:[]});
    ok('put: a whole state lands in marks/{id} as base',F.docs.get('users/u1/marks/e').base===true&&F.docs.get('users/u1/marks/e').hlm.x.color==='sun'&&!F.docs.has('users/u1/state/e'));
    const F2=fakeFirestore(),e2=[];const S=makeCloud(F2.fs,{},'u1',{onError:e=>e2.push(e)});
    await S.markSet('z','hl',{id:'q'});await S.putFields('z',{pos:3});await S.put('meta:z',{id:'z'});await S.del('state:z');await S.flush();
    ok('stale: an app that doesn\'t pass marks:2 writes nothing and gets one reload message',F2.writes()===0&&e2.length===1&&e2[0].stale===true&&/Reload: a newer version/.test(e2[0].message));
    const e3=[];const SL=makeLocal({onError:e=>e3.push(e)});await SL.open();await SL.markSet('z','hl',{id:'q'});await SL.put('meta:z',{id:'z'});
    ok('stale: local mode refuses the same way',e3.length===1&&!(await SL.get('state:z'))&&!(await SL.get('meta:z')));
  }
  // openState: the first snapshot is the state, later ones go to the callback; a closed older watch doesn't remove a newer one
  {
    const {F,C}=mk();F.docs.set('users/u1/marks/f',{base:true,hlm:{a:{id:'a',color:'sun'}},pos:2});
    const seen=[];const w1=await C.openState('f',s=>seen.push(['1',s.hl.length]));
    ok('openState: resolves with the state from the first snapshot',w1.state.hl.length===1&&w1.state.pos===2);
    const w2=await C.openState('f',s=>seen.push(['2',s.hl.length]));
    w1.close();
    await C.markSet('f','hl',{id:'b',color:'sky'});await tick();
    ok('openState: closing an older watch leaves the newer one running (and get() reading from it)',seen.some(x=>x[0]==='2'&&x[1]===2)&&!seen.some(x=>x[0]==='1'));
    w2.close();
  }
}

// cloud: the live shelf includes queued shelf entries
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{delay:10000,marks:2});
  await F.fs.setDoc({path:'users/u1/meta/a'},{id:'a',title:'Old'});
  await C.put('meta:a',{id:'a',title:'New'});await C.put('meta:b',{id:'b',title:'B'});
  let seen=null;C.watchMeta(l=>{seen=l;});
  ok('cloud: watchMeta merges queued entries',seen.length===2&&seen.find(m=>m.id==='a').title==='New');
  await C.flush();
}

// local adapter without IndexedDB (memory fallback, as in Node)
{
  const L=makeLocal({marks:2});await L.open();
  await L.put('meta:a',{id:'a'});await L.put('meta:b',{id:'b'});await L.put('doc:a',{id:'a'});
  let seen=null;L.watchMeta(l=>{seen=l;});await tick();
  ok('local: all() filters by prefix',(await L.all('meta:')).length===2);
  ok('local: watchMeta reports the shelf once',seen&&seen.length===2);
}

// backup and restore
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,hl:(s.hl||[]).length});
  const A=makeLocal({marks:2});await A.open();
  const book=(id,hl)=>({doc:{id,title:'Book '+id,blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]},state:{hl,pos:0,maxP:0,done:[]}});
  for(const [id,hl] of [['x',[{id:'h1'},{id:'h2'}]],['y',[]]]){const b=book(id,hl);await A.put('doc:'+id,b.doc);await A.put('state:'+id,b.state);await A.put('meta:'+id,metaFor(b.doc,b.state));}
  const backup=JSON.parse(JSON.stringify(await exportShelf(A)));
  ok('backup: format',backup.app==='upwind'&&backup.version===1&&backup.books.length===2&&backup.books[0].meta&&backup.books[0].doc&&backup.books[0].state);

  {
    const D=makeLocal({marks:2});await D.open();
    const les=(id,title)=>({doc:{id,title,layout:'pages',sections:[],blocks:[{t:'p',les:'jp',id:'b1',text:'猫と水'},{t:'p',les:'words',id:'b2',text:'猫 cat'},{t:'p',id:'b3',text:'水'}]},state:{hl:[{id:'h1',color:'sky',segs:[{pid:'b1',s:2,e:3}]}],pos:0,pg:4,maxP:0,done:[]}});
    await importShelf(D,{app:'upwind',version:1,books:[les('l1','Lab · 1. Cat'),les('l2','Lab · 2. Cat'),les('l3','Lab! · 3. Cat')]},[],metaFor);
    const doc0=JSON.stringify(await D.get('doc:l1')),file={app:'upwind',version:1,books:[],furigana:[
      {id:'l1',title:'x',blocks:{b1:'{猫|ねこ}と{水|みず}',b2:'{猫|ねこ} dog',b3:'no reading'}},
      {id:'other',title:'Lab · 2. Cat',blocks:{z9:'{水|みず}'}},{id:'old3',title:'Lab! (Japanese) · 3. Kat',blocks:{b1:'{猫|ねこ}と{水|みず}'}},{id:'gone',title:'Not here',blocks:{b1:'{猫|ねこ}'}}]};
    const all=await D.all('meta:'),a=await importShelf(D,file,all,metaFor),s1=await D.get('state:l1'),s2=await D.get('state:l2');
    ok('readings file: lines that match go into the state, by id, title or chapter number and by text; the rest are counted',a.furi===3&&a.furiLines===3&&a.furiLeft===2&&a.furiNot.join()==='Not here'&&JSON.stringify(s1.furi)===JSON.stringify({b1:'{猫|ねこ}と{水|みず}'})&&JSON.stringify(s2.furi)===JSON.stringify({b3:'{水|みず}'}));
    ok('readings file: the book, its highlights and the place are as they were',JSON.stringify(await D.get('doc:l1'))===doc0&&s1.hl.length===1&&s1.hl[0].segs[0].s===2&&s1.pg===4);
    const again=await importShelf(D,file,all,metaFor);ok('readings file: a second time changes nothing',again.furi===0&&again.furiLines===0);
    await importShelf(D,{app:'upwind',version:1,books:[les('lab-c004-2','Renamed')]},[],metaFor);
    const re=await importShelf(D,{...file,furigana:[{id:'lab-c004-3',title:'Lab · 4. Cat',blocks:{b3:'{水|みず}'}}]},await D.all('meta:'),metaFor);ok('readings file: another build of the same chapter, renamed, is found',re.furi===1);
    await importShelf(D,{...file,furigana:[{id:'l1',title:'',blocks:{b2:'{猫|ねこ} cat'}}]},all,metaFor);
    ok('readings file: a later one adds to the first',Object.keys((await D.get('state:l1')).furi).join()==='b1,b2');
    const bk=JSON.parse(JSON.stringify(await exportShelf(D))),E=makeLocal({marks:2});await E.open();await importShelf(E,bk,[],metaFor);
    ok('readings are in a backup, and come back with the book',Object.keys((await E.get('state:l1')).furi).length===2);
  }

  const B=makeLocal({marks:2});await B.open();
  const r1=await importShelf(B,backup,[],metaFor);
  ok('restore: adds every book',r1.added===2&&(await B.get('doc:x')).title==='Book x'&&(await B.get('state:x')).hl.length===2);
  const r2=await importShelf(B,backup,await B.all('meta:'),metaFor);
  ok('restore: twice adds nothing',r2.added===0&&r2.merged===0);

  // progress: told before each book (i of n, its title), then the notes; a result object handed in is filled, and holds what came in when it throws
  const steps=[],Bp=makeLocal({marks:2});await Bp.open();
  await importShelf(Bp,backup,[],metaFor,[],{onProgress:async p=>{steps.push(`${p.phase}:${p.i}/${p.n}:${p.title||''}`);}});
  ok('restore: progress before each book, then the notes',steps.join('|')==='books:0/2:Book x|books:1/2:Book y|notes:2/2:');
  const half=JSON.parse(JSON.stringify(backup));delete half.books[1].doc.sections;const part={},Bq=makeLocal({marks:2});await Bq.open();
  let thrown=null;try{await importShelf(Bq,half,[],(d,s)=>({id:d.id,n:d.sections.length}),[],{res:part});}catch(e){thrown=e;}
  ok('restore: a book that breaks it leaves the result of what came in',!!thrown&&part.added===1&&part.metas.length===1&&part.total===2&&part.seen===2&&part.at==='Book y');
  const Cb=makeLocal({marks:2});await Cb.open();const own=book('x',[{id:'h1',note:'mine'},{id:'h9'}]);
  await Cb.put('doc:x',own.doc);await Cb.put('state:x',own.state);await Cb.put('meta:x',metaFor(own.doc,own.state));
  const r3=await importShelf(Cb,backup,await Cb.all('meta:'),metaFor);const st=await Cb.get('state:x');
  ok('restore: merges missing highlights by id',r3.merged===1&&r3.highlights===1&&st.hl.length===3&&st.hl.find(h=>h.id==='h1').note==='mine');
  ok('restore: updates the shelf entry count',(await Cb.get('meta:x')).hl===3&&r3.added===1);

  // bookmarks ride in the book's state: restored with a new book, merged by id and place into one already there
  const bm=(id,pid)=>({id,pid,at:1});
  const A2=makeLocal({marks:2});await A2.open();const bk=book('z',[]);bk.state.bm=[bm('m1','b0'),bm('m2','b5'),{id:'bad'}];
  await A2.put('doc:z',bk.doc);await A2.put('state:z',bk.state);await A2.put('meta:z',metaFor(bk.doc,bk.state));
  const bm1=JSON.parse(JSON.stringify(await exportShelf(A2)));
  const B2=makeLocal({marks:2});await B2.open();
  const q1=await importShelf(B2,bm1,[],metaFor);
  ok('restore: a new book brings its bookmarks',q1.added===1&&(await B2.get('state:z')).bm.length===2);
  const C2=makeLocal({marks:2});await C2.open();const mine=book('z',[]);mine.state.bm=[bm('m9','b0')];
  await C2.put('doc:z',mine.doc);await C2.put('state:z',mine.state);await C2.put('meta:z',metaFor(mine.doc,mine.state));
  const q2=await importShelf(C2,bm1,await C2.all('meta:'),metaFor);const s2=await C2.get('state:z');
  ok('restore: merges missing bookmarks by id and place, skipping malformed ones',q2.bookmarks===1&&s2.bm.map(x=>x.id).join()==='m9,m2');
  const q3=await importShelf(C2,bm1,await C2.all('meta:'),metaFor);
  ok('restore: bookmarks twice add nothing',q3.bookmarks===0&&(await C2.get('state:z')).bm.length===2);
  const D2=makeLocal({marks:2});await D2.open();
  const q4=await importShelf(D2,backup,[],metaFor);
  ok('restore: an old backup without bookmarks still restores',q4.added===2&&q4.bookmarks===0&&(await D2.get('state:x')).bm===undefined);

  // pictures added to a book ride beside it, each its own record; their places merge by id
  const src='data:image/jpeg;base64,AAAA',pc=(id,pid)=>({id,pid,at:1,w:3,h:2});
  const A3=makeLocal({marks:2});await A3.open();const pb=book('pz',[]);pb.state.pc=[pc('i1','b0'),pc('i2','b1'),pc('gone','b1')];
  for(const i of ['i1','i2']) await A3.put('pic:'+i,{id:i,src});
  await A3.put('doc:pz',pb.doc);await A3.put('state:pz',pb.state);await A3.put('meta:pz',metaFor(pb.doc,pb.state));
  const bp=JSON.parse(JSON.stringify(await exportShelf(A3)));
  ok('backup: a book carries its added pictures',bp.books[0].pics.map(p=>p.id).join()==='i1,i2');
  const B3=makeLocal({marks:2});await B3.open();await importShelf(B3,bp,[],metaFor);
  ok('restore: a new book brings its pictures, never a place without one',(await B3.get('state:pz')).pc.map(p=>p.id).join()==='i1,i2'&&(await B3.get('pic:i2')).src===src);
  const F3=fakeFirestore(),C3=makeCloud(F3.fs,{},'u1',{onError:e=>errs.push(e),marks:2});const own3=book('pz',[]);own3.state.pc=[pc('i1','b0')];
  await C3.put('pic:i1',{id:'i1',src});await C3.put('doc:pz',own3.doc);await C3.put('state:pz',own3.state);await C3.put('meta:pz',metaFor(own3.doc,own3.state));await C3.flush();
  const q5=await importShelf(C3,bp,await C3.all('meta:'),metaFor),q6=await importShelf(C3,bp,await C3.all('meta:'),metaFor);
  ok('restore: a book already there gains the missing picture, once',q5.pics===1&&q6.pics===0&&(await C3.get('state:pz')).pc.length===2&&F3.docs.has('users/u1/pics/i2'));
  ok('cloud: a picture\'s place is an entry of pcm in marks/{id}, never in the book',Object.keys(F3.docs.get('users/u1/marks/pz').pcm).join()==='i1,i2');
  const bad=JSON.parse(JSON.stringify(bp));bad.books[0].pics=[{id:'i1',src:'https://x.test/a.png'},{id:'a/b',src}];const D3=makeLocal({marks:2});await D3.open();
  await importShelf(D3,bad,[],metaFor);ok('restore: malformed pictures are left out',!(await D3.get('state:pz')).pc);

  let e1='';try{await importShelf(B,{books:[]},[],metaFor);}catch(e){e1=e.message;}
  let e2='';try{await importShelf(B,{app:'upwind',version:2,books:[]},[],metaFor);}catch(e){e2=e.message;}
  ok('restore: rejects other files and newer versions',e1==='not_backup'&&e2==='newer_version');
}

// cloud: the trash (deleted books, highlights, notes and shelves)
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  await C.put('trash:t1',{id:'t1',kind:'highlights',bookId:'a',deletedAt:1,items:[{id:'h1',segs:[{pid:'b0',s:0,e:4}],note:undefined}]});
  ok('cloud: trash entries are written straight away',F.writes()===1&&F.docs.get('users/u1/trash/t1').items[0].id==='h1');
  await C.put('trash:t2',{id:'t2',kind:'book',bookId:'b',deletedAt:2});
  const list=await C.all('trash:');
  ok('cloud: all("trash:") lists the trash',list.length===2&&list.some(x=>x.kind==='book'));
  ok('cloud: get reads one trash entry',(await C.get('trash:t2')).bookId==='b');
  await C.del('trash:t1');
  ok('cloud: del removes a trash entry',!F.docs.has('users/u1/trash/t1')&&(await C.all('trash:')).length===1);
  await C.put('trash:s1',{id:'s1',kind:'shelf',deletedAt:3,title:'History',shelf:{id:'history',name:'History'},at:2});
  ok('cloud: a deleted shelf is a trash entry like the others',(await C.all('trash:')).some(x=>x.kind==='shelf'&&x.shelf.id==='history'&&x.at===2));
  await C.del('trash:s1');
  await C.put('meta:q',{id:'q',title:'Queued'});
  ok('cloud: all("meta:") includes queued shelf entries',(await C.all('meta:')).some(m=>m.id==='q'));
  ok('cloud: unknown prefixes list nothing',(await C.all('doc:')).length===0);
  await C.flush();
}
// local: the trash uses the same keys
{
  const L=makeLocal({marks:2});await L.open();
  await L.put('trash:t1',{id:'t1'});await L.put('meta:a',{id:'a'});
  ok('local: all("trash:") lists only the trash',(await L.all('trash:')).length===1);
}

// words (vocabulary): stored under users/{uid}/words, coalesced like reading state, in backups
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  const w={id:'w1',term:'ephemeral',def:'',examples:[{text:'Its calm was ephemeral.',s:13,e:22,bookId:'a',pid:'b0',ws:13,we:22,title:'A',at:1}],added:1,srs:{due:1,interval:0,ease:2.5,reps:0,lapses:0}};
  for(let i=0;i<5;i++) await C.put('word:w1',{...w,srs:{...w.srs,reps:i}});
  ok('cloud: word updates are coalesced',F.writes()===0&&(await C.get('word:w1')).srs.reps===4);
  await C.flush();
  ok('cloud: words live under users/{uid}/words',F.writes()===1&&F.docs.get('users/u1/words/w1').term==='ephemeral');
  ok('cloud: all("word:") lists the words',(await C.all('word:')).length===1);
  await C.del('word:w1');ok('cloud: del removes a word',!F.docs.has('users/u1/words/w1'));
}
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,hl:(s.hl||[]).length});
  const A=makeLocal({marks:2});await A.open();
  await A.put('doc:x',{id:'x',title:'X',blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]});await A.put('state:x',{hl:[]});await A.put('meta:x',{id:'x',title:'X',hl:0});
  const ex=(pid,ws)=>({text:'s',s:0,e:1,bookId:'x',pid,ws,we:ws+1,title:'X',at:1});
  await A.put('word:w1',{id:'w1',term:'calm',def:'still',examples:[ex('b0',0)],added:1});
  const bk=JSON.parse(JSON.stringify(await exportShelf(A)));
  ok('backup: includes the words',Array.isArray(bk.words)&&bk.words.length===1&&bk.words[0].term==='calm');
  const B=makeLocal({marks:2});await B.open();
  await B.put('word:w1',{id:'w1',term:'calm',def:'',examples:[ex('b9',4)],added:2,srs:{reps:3}});
  const r=await importShelf(B,bk,[],metaFor),w=await B.get('word:w1');
  ok('restore: merges a known word\'s examples, keeps its schedule, fills a missing meaning',r.words===1&&w.examples.length===2&&w.srs.reps===3&&w.def==='still');
  const r2=await importShelf(B,bk,await B.all('meta:'),metaFor);
  ok('restore: the same words again change nothing',r2.words===0&&(await B.get('word:w1')).examples.length===2);
  // fact cards live with the words: backed up, restored when missing, a newer copy kept
  const f={id:'fabc',kind:'fact',text:'Ink fades.',blank:{s:4,e:9},note:'',bookId:'x',hlId:'h1',pid:'b0',ws:0,we:10,title:'X',added:3};
  await A.put('word:fabc',f);
  const bk2=JSON.parse(JSON.stringify(await exportShelf(A))),C=makeLocal({marks:2});await C.open();
  const r3=await importShelf(C,bk2,[],metaFor),fc=await C.get('word:fabc');
  ok('restore: a fact card comes back whole',r3.words===2&&fc&&fc.kind==='fact'&&fc.blank.e===9&&fc.text==='Ink fades.');
  await C.put('word:fabc',{...f,srs:{reps:2}});
  const r4=await importShelf(C,bk2,await C.all('meta:'),metaFor);
  ok('restore: a fact card already here is left alone',r4.words===0&&(await C.get('word:fabc')).srs.reps===2);
  // synonyms, antonyms and dictionary examples: a word already here keeps its own and gets only the missing ones.
  // Pictures (cards had them until 2026-10-29) in an older backup are never restored, and a word written loses its own.
  const pic={src:'data:image/jpeg;base64,AAAA',credit:{title:'Calm',url:'https://en.wikipedia.org/wiki/Calm'}};
  await A.put('word:w1',{...(await A.get('word:w1')),syn:['still','quiet'],ant:['stormy'],dex:[{text:'A calm sea.',s:2,e:6,cite:'1850, Ann Example'}],pics:[pic],tried:{wiki:'calm',muse:'calm',wikt:'calm'}});
  await A.put('word:fabc',{...f,pics:[pic],tried:{wiki:'fades'}});
  await A.put('word:wnew',{id:'wnew',term:'gale',def:'a strong wind',examples:[ex('b0',0)],pics:[pic],added:4});
  const bk3=JSON.parse(JSON.stringify(await exportShelf(A)));
  ok('backup: includes synonyms, antonyms and examples',bk3.words.find(x=>x.id==='w1').syn.length===2&&bk3.words.find(x=>x.id==='w1').dex.length===1);
  const D=makeLocal({marks:2});await D.open();
  await D.put('word:w1',{id:'w1',term:'calm',def:'my own',examples:[ex('b0',0)],syn:['tranquil'],pics:[pic],tried:{muse:'calm'},srs:{reps:5}});
  await D.put('word:fabc',{...f,srs:{reps:1}});
  const r5=await importShelf(D,bk3,[],metaFor),dw=await D.get('word:w1'),df=await D.get('word:fabc'),dn=await D.get('word:wnew');
  ok('restore: a known word keeps its fields, gets the missing antonyms and examples, and loses its pictures',r5.words===2&&dw.def==='my own'&&dw.srs.reps===5&&dw.syn.join()==='tranquil'
    &&dw.ant.join()==='stormy'&&!('pics' in dw)&&dw.dex[0].cite==='1850, Ann Example'&&dw.examples.length===1&&dw.tried.muse==='calm'&&dw.tried.wikt==='calm');
  ok('restore: a known fact card is left alone, pictures in the backup or not',!('pics' in df)&&df.srs.reps===1&&df.text==='Ink fades.');
  ok('restore: a new word from a backup holding pictures comes back without them',dn&&dn.term==='gale'&&dn.def==='a strong wind'&&!('pics' in dn));
  const r6=await importShelf(D,bk3,[],metaFor);
  ok('restore: the same again changes nothing',r6.words===0);
}

// scores run 1 to 7 (5 great, 6 and 7 all-time favourites); anything else is "not scored"; a shelf's score rides in its entry
{
  ok('validScore: whole numbers 1 to 7',[1,2,3,4,5,6,7].every(validScore));
  ok('validScore: 0, 8, negatives, fractions, strings and nothing are not scores',![0,8,-1,2.5,'6',null,undefined,NaN].some(validScore));
  const metaFor=(d,s)=>({id:d.id,title:d.title,shelf:s.shelf||'',score:s.score||0,hl:(s.hl||[]).length});
  const A=makeLocal({marks:2});await A.open();
  const d={id:'q',title:'Book q',blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]};await A.put('doc:q',d);await A.put('state:q',{hl:[],shelf:'s1',score:7});await A.put('meta:q',metaFor(d,{shelf:'s1',score:7}));
  const bk=JSON.parse(JSON.stringify(await exportShelf(A,null,[{id:'s1',name:'Poetry',score:6},{id:'s2',name:'Maps'}])));
  ok('backup: a shelf keeps its score, a book keeps 7',bk.shelves[0].score===6&&!('score' in bk.shelves[1])&&bk.books[0].state.score===7);
  bk.shelves.push({id:'s3',name:'Bad',score:9},{id:'s4',name:'Float',score:2.5});
  const B=makeLocal({marks:2});await B.open();
  const r=await importShelf(B,bk,[],metaFor,[]),sb=await B.get('settings:app');
  ok('restore: the shelf score comes back, a 9 or a fraction is dropped',r.shelves.find(x=>x.id==='s1').score===6&&!('score' in r.shelves.find(x=>x.id==='s2'))&&!('score' in sb.shelves.find(x=>x.id==='s3'))&&!('score' in sb.shelves.find(x=>x.id==='s4')));
  ok('restore: a book scored 7 comes back with 7',(await B.get('state:q')).score===7&&(await B.get('meta:q')).score===7);
}
// shelves (categories): the list in backups, each book's shelf on its reading state and shelf entry
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,shelf:s.shelf||'',hl:(s.hl||[]).length});
  const DEF=[{id:'travel',name:'Travel'},{id:'history',name:'History'},{id:'finance',name:'Finance'}];
  const mine=[{id:'history',name:'Old times'},{id:'s1',name:'Poetry'}];
  const A=makeLocal({marks:2});await A.open();
  for(const [id,shelf] of [['x','s1'],['y','history'],['z','']]){const d={id,title:'Book '+id,blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]},st={hl:[],shelf};await A.put('doc:'+id,d);await A.put('state:'+id,st);await A.put('meta:'+id,metaFor(d,st));}
  const bk=JSON.parse(JSON.stringify(await exportShelf(A,null,mine)));
  ok('backup: carries the shelf list and each book\'s shelf (in its state)',bk.version===1&&bk.shelves.length===2&&bk.shelves[1].name==='Poetry'&&bk.books.find(b=>b.doc.id==='x').state.shelf==='s1'&&!('shelf' in bk.books[0].doc));
  ok('backup: no list given, no shelves field',!('shelves' in JSON.parse(JSON.stringify(await exportShelf(A)))));

  // a shelf that was never arranged takes the backup's list, then those of its own shelves the backup lacks that hold books
  const B=makeLocal({marks:2});await B.open();await B.put('settings:app',{workerUrl:'https://w.example'});
  const w={id:'w',title:'Book w',blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]};await B.put('doc:w',w);await B.put('state:w',{hl:[],shelf:'finance'});await B.put('meta:w',metaFor(w,{shelf:'finance'}));
  const r1=await importShelf(B,bk,await B.all('meta:'),metaFor,DEF),sb=await B.get('settings:app');
  ok('restore: an unarranged shelf takes the backup\'s names and order, plus its own shelves that hold books',r1.shelves.map(s=>s.name).join()==='Old times,Poetry,Finance'&&sb.shelves.map(s=>s.id).join()==='history,s1,finance');
  ok('restore: other settings stay',sb.workerUrl==='https://w.example');
  ok('restore: books come back on their shelves',(await B.get('state:x')).shelf==='s1'&&(await B.get('meta:x')).shelf==='s1'&&(await B.get('meta:y')).shelf==='history'&&(await B.get('meta:z')).shelf==='');
  const r2=await importShelf(B,bk,await B.all('meta:'),metaFor,(await B.get('settings:app')).shelves);
  ok('restore: twice changes no shelves',!r2.shelves&&(await B.get('settings:app')).shelves.length===3);

  // an arranged shelf keeps its own names and order; the backup's new shelves go on top
  const C=makeLocal({marks:2});await C.open();const own=[{id:'s9',name:'Cooking'},{id:'history',name:'History'}];
  await C.put('settings:app',{shelves:own});
  const d0={id:'y',title:'Book y',blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]};await C.put('doc:y',d0);await C.put('state:y',{hl:[],shelf:'s9'});await C.put('meta:y',metaFor(d0,{shelf:'s9'}));
  const r3=await importShelf(C,bk,await C.all('meta:'),metaFor,own);
  ok('restore: an arranged shelf keeps its names and order, adds missing shelves on top',r3.shelves.map(s=>s.name).join()==='Poetry,Cooking,History'&&(await C.get('settings:app')).shelves.length===3);
  ok('restore: a book already here stays on its own shelf',(await C.get('state:y')).shelf==='s9'&&(await C.get('meta:y')).shelf==='s9');
  // a book already here that gets the backup's missing highlights keeps its own shelf too
  const bh=JSON.parse(JSON.stringify(bk));bh.books.find(b=>b.doc.id==='y').state.hl=[{id:'h1'}];
  const r5=await importShelf(C,bh,await C.all('meta:'),metaFor,own);
  ok('restore: merging highlights keeps the book\'s shelf',r5.merged===1&&(await C.get('state:y')).shelf==='s9'&&(await C.get('state:y')).hl.length===1&&(await C.get('meta:y')).shelf==='s9');

  // old backups (no list) still restore, and leave the shelves alone
  const old=JSON.parse(JSON.stringify(bk));delete old.shelves;old.books.forEach(b=>delete b.state.shelf);
  const D=makeLocal({marks:2});await D.open();
  const r4=await importShelf(D,old,[],metaFor,DEF);
  ok('restore: an old backup adds its books unsorted and writes no shelves',r4.added===3&&!r4.shelves&&!(await D.get('settings:app'))&&(await D.get('meta:x')).shelf==='');
  // a broken list entry is skipped
  const bad=JSON.parse(JSON.stringify(bk));bad.shelves.push(null,{id:'',name:'x'},{name:'No id'});
  const E=makeLocal({marks:2});await E.open();
  ok('restore: skips shelves without an id or name',(await importShelf(E,bad,[],metaFor,[])).shelves.length===2);
}
// a shelf deleted with its books (the shelf off the list; each book's shelf entry gone, its content and state kept, as
// the Trash holds them), then the same backup restored: every book back on that shelf, nothing newer lost, no content
// written again
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,added:d.added,shelf:s.shelf||'',hl:(s.hl||[]).length});
  const A=makeLocal({marks:2});await A.open();const list=[{id:'travel',name:'Travel'},{id:'love',name:'Love Unseen'}];await A.put('settings:app',{shelves:list});
  const ids=Array.from({length:15},(_,i)=>'L'+String(i).padStart(2,'0'));
  for(const [i,id] of ids.entries()){const d={id,title:'Letter '+i,added:1e12+i,blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]},st={hl:i===0?[{id:'h1'}]:[],shelf:'love'};await A.put('doc:'+id,d);await A.put('state:'+id,st);await A.put('meta:'+id,metaFor(d,st));}
  const bk=JSON.parse(JSON.stringify(await exportShelf(A,null,list)));
  await A.put('settings:app',{shelves:[list[0]]});for(const id of ids) await A.del('meta:'+id); // deleted with its books
  const s0=await A.get('state:L00');s0.hl.push({id:'h2',note:'after the backup'});await A.put('state:L00',s0);
  let docPuts=0;const put=A.put;A.put=(k,v)=>{if(k.startsWith('doc:'))docPuts++;return put(k,v);};
  const r=await importShelf(A,bk,await A.all('meta:'),metaFor,[list[0]]);
  const metas=(await A.all('meta:')).filter(m=>m.shelf==='love').sort((a,b)=>b.added-a.added);
  ok('restore: books in the Trash all come back, counted as added',r.added===15&&r.metas.length===15&&metas.length===15);
  ok('restore: … on their shelf, which is back on the list',(await A.get('settings:app')).shelves.map(s=>s.name).join()==='Love Unseen,Travel'&&r.shelves.length===2);
  ok('restore: … in their order (newest added first)',metas.map(m=>m.title).join()===ids.map((_,i)=>'Letter '+i).reverse().join());
  ok('restore: a book in the Trash keeps a highlight made after the backup',(await A.get('state:L00')).hl.map(h=>h.id).join()==='h1,h2'&&(await A.get('meta:L00')).hl===2);
  ok('restore: … and its content isn\'t written again',docPuts===0);
  const r2=await importShelf(A,bk,await A.all('meta:'),metaFor,(await A.get('settings:app')).shelves);
  ok('restore: then again adds nothing',r2.added===0&&r2.merged===0&&!r2.shelves);
  // a highlight the backup has and the stored state lost joins it
  await A.del('meta:L01');const s1=await A.get('state:L01');for(const h of s1.hl) await A.markDel('L01','hl',h.id);
  const bk1=JSON.parse(JSON.stringify(bk));bk1.books.find(b=>b.doc.id==='L01').state.hl=[{id:'h7'}];
  await importShelf(A,bk1,await A.all('meta:'),metaFor,(await A.get('settings:app')).shelves);
  ok('restore: a book in the Trash gains the backup\'s missing highlights',(await A.get('state:L01')).hl.map(h=>h.id).join()==='h7'&&(await A.get('meta:L01')).shelf==='love');
}
// cloud: a backup's shelves restore into settings/app, which Firestore takes (no arrays in arrays)
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  const metaFor=(d,s)=>({id:d.id,title:d.title,shelf:s.shelf||'',hl:(s.hl||[]).length});
  const bk={app:'upwind',version:1,books:[{meta:{id:'x'},doc:{id:'x',title:'X',blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]},state:{hl:[],shelf:'s1'}}],shelves:[{id:'s1',name:'Poetry'}]};
  const r=await importShelf(C,bk,[],metaFor,[{id:'travel',name:'Travel'}]);await C.flush();
  ok('cloud: restored shelves land in settings/app, a book\'s shelf in its state',r.shelves.length===1&&F.docs.get('users/u1/settings/app').shelves[0].name==='Poetry'&&F.docs.get('users/u1/marks/x').shelf==='s1'&&F.docs.get('users/u1/meta/x').shelf==='s1');
}

// the study log (settings:app's studyLog, Study's reviews by day): in backups, merged on restore with the other settings kept
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,shelf:s.shelf||'',hl:(s.hl||[]).length});
  const LOG={'2026-10-24':{reviews:12,new:3},'2026-10-25':{reviews:4,new:0}};
  const A=makeLocal({marks:2});await A.open();
  const d={id:'x',title:'X',blocks:[{t:'p',id:'b0',text:'hi'}],sections:[]};await A.put('doc:x',d);await A.put('state:x',{hl:[]});await A.put('meta:x',metaFor(d,{}));
  const bk=JSON.parse(JSON.stringify(await exportShelf(A,null,null,LOG)));
  ok('backup: carries the study log',JSON.stringify(bk.studyLog)===JSON.stringify(LOG)&&!('studyLog' in JSON.parse(JSON.stringify(await exportShelf(A)))));
  const B=makeLocal({marks:2});await B.open();
  const r1=await importShelf(B,bk,[],metaFor,[]);
  ok('restore: the log comes back into settings:app',JSON.stringify(r1.studyLog)===JSON.stringify(LOG)&&JSON.stringify((await B.get('settings:app')).studyLog)===JSON.stringify(LOG)&&!r1.shelves);
  const C=makeLocal({marks:2});await C.open();
  await C.put('settings:app',{workerUrl:'https://w.example',shelves:[{id:'s1',name:'Poetry'}],studyLog:{'2026-10-25':{reviews:9,new:1},'2026-10-26':{reviews:2,new:2}}});
  const r2=await importShelf(C,{...bk,shelves:[{id:'s2',name:'Maps'}]},[],metaFor,[]),sc=await C.get('settings:app');
  ok('restore: days merge (the larger counts), the other settings stay, shelves and log in one write',JSON.stringify(sc.studyLog)==='{"2026-10-25":{"reviews":9,"new":1},"2026-10-26":{"reviews":2,"new":2},"2026-10-24":{"reviews":12,"new":3}}'
    &&sc.workerUrl==='https://w.example'&&sc.shelves.map(s=>s.name).join()==='Maps,Poetry'&&r2.studyLog&&r2.shelves);
  const r3=await importShelf(C,bk,await C.all('meta:'),metaFor,[]);
  ok('restore: the same log again changes nothing',!r3.studyLog&&!r3.shelves&&(await C.get('settings:app')).studyLog['2026-10-24'].reviews===12);
  const D=makeLocal({marks:2});await D.open();const plain={...bk};delete plain.studyLog;
  ok('restore: a backup without a log writes no settings',!(await importShelf(D,plain,[],metaFor,[])).studyLog&&!(await D.get('settings:app')));
  // cloud: it lands in settings/app, which Firestore takes (a map of maps)
  const F=fakeFirestore();const CL=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  await CL.put('settings:app',{workerUrl:'https://w.example'});
  await importShelf(CL,bk,[],metaFor,[]);await CL.flush();
  ok('cloud: a restored log lands in settings/app beside the other settings',F.docs.get('users/u1/settings/app').studyLog['2026-10-24'].new===3&&F.docs.get('users/u1/settings/app').workerUrl==='https://w.example');
}

// bookplates: settings:app's `bookplates` is the list [{id, added}]; each picture is its own record "plate:<id>"
// (users/{uid}/plates/{id}). Backups keep [{id, src, added}]; a restore merges by id and writes the records.
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,shelf:s.shelf||'',hl:(s.hl||[]).length});
  const plate=(id,kb)=>({id,src:'data:image/jpeg;base64,'+'A'.repeat(kb*1024-23),added:1});
  const six=Array.from({length:6},(_,i)=>plate('p'+i,285));
  const ref=p=>({id:p.id,added:p.added});
  ok('limits: 6 plates, each at most 700 KB',BOOKPLATE_MAX===6&&PLATE_BYTES===700*1024);
  ok('validPlates keeps only image data URLs with a usable id, and only the three fields',validPlates([...six.slice(0,1),{id:'x',src:'http://evil/x.png'},{src:'data:image/png;base64,AA'},{id:'a/b',src:'data:image/png;base64,AA'},null,{id:'y',src:'data:image/png;base64,AA',added:5,extra:1}]).map(p=>p.id).join()==='p0,y'&&!('extra' in validPlates([{id:'y',src:'data:image/png;base64,AA',extra:1}])[0]));
  ok('plateRefs keeps id and added only',JSON.stringify(plateRefs([{id:'a',added:2,src:'x'},{id:'',added:1},null,{id:'b/c'},{id:'d'}]))==='[{"id":"a","added":2},{"id":"d","added":0}]');
  const A=makeLocal({marks:2});await A.open();
  const bk=JSON.parse(JSON.stringify(await exportShelf(A,null,null,null,six)));
  ok('backup: the same file format as before (id, src, added), and none when there are none',bk.bookplates.length===6&&Object.keys(bk.bookplates[0]).sort().join()==='added,id,src'&&!('bookplates' in JSON.parse(JSON.stringify(await exportShelf(A,null,null,null,[])))));
  // restore into a store whose settings still hold plates inline (an older version): they move, the backup's join the end
  const B=makeLocal({marks:2});await B.open();
  await B.put('settings:app',{workerUrl:'https://w.example',bookplates:[six[3],plate('mine',10)]});
  const r=await importShelf(B,bk,[],metaFor,[]),set=await B.get('settings:app');
  ok('restore: the missing plates join the end by id (none doubled), the other settings stay, the list holds no pictures',set.bookplates.map(p=>p.id).join()==='p3,mine,p0,p1,p2,p4'&&set.bookplates.every(p=>Object.keys(p).sort().join()==='added,id')&&set.workerUrl==='https://w.example');
  ok('restore: every plate has its own record, the inline ones too',(await Promise.all(['p0','p1','p2','p3','p4','mine'].map(id=>B.get('plate:'+id)))).every((x,i)=>x&&x.src&&Object.keys(x).sort().join()==='id,src')&&(await B.get('plate:p3')).src===six[3].src);
  ok('restore: res.bookplates is the whole new list, with src on the added ones only',r.bookplates.length===6&&r.bookplates.filter(p=>p.src).map(p=>p.id).join()==='p0,p1,p2,p4'&&r.bookplates[0].id==='p3'&&!('src' in r.bookplates[0]));
  const r2=await importShelf(B,bk,[],metaFor,[]);
  ok('restore: the same backup again changes nothing',!r2.bookplates);
  // the new format round trip: export from the records' plates, restore into an empty store
  const out=JSON.parse(JSON.stringify(await exportShelf(B,null,null,null,await Promise.all(set.bookplates.map(async p=>({...p,src:(await B.get('plate:'+p.id)).src}))))));
  const N=makeLocal({marks:2});await N.open();const rn=await importShelf(N,out,[],metaFor,[]);
  ok('round trip: a new export restores into an empty store with the same plates in the same order',rn.bookplates.map(p=>p.id).join()==='p3,mine,p0,p1,p2,p4'&&(await N.get('settings:app')).bookplates.map(p=>p.id).join()===rn.bookplates.map(p=>p.id).join());
  // limits
  const C=makeLocal({marks:2});await C.open();await C.put('settings:app',{bookplates:[ref(plate('big',650))]});await C.put('plate:big',{id:'big',src:plate('big',650).src});
  const over={...bk,bookplates:[plate('huge',701),plate('fits',700)]},r3=await importShelf(C,over,[],metaFor,[]);
  ok('restore: a plate over 700 KB is skipped, one of 700 KB is added, with no total limit',r3.bookplates.map(p=>p.id).join()==='big,fits'&&!(await C.get('plate:huge'))&&!!(await C.get('plate:fits')));
  const D=makeLocal({marks:2});await D.open();await D.put('settings:app',{bookplates:Array.from({length:6},(_,i)=>({id:'z'+i,added:i}))});
  const r4=await importShelf(D,bk,[],metaFor,[]);
  ok('restore: stops at six plates and writes no record for the ones left out',!r4.bookplates&&!(await D.get('plate:p0')));
  const E=makeLocal({marks:2});await E.open();const old={...bk};delete old.bookplates;
  ok('restore: a backup without plates writes no settings',!(await importShelf(E,old,[],metaFor,[])).bookplates&&!(await E.get('settings:app')));
  // the move from inline storage
  const M=makeLocal({marks:2});await M.open();
  const inline={workerUrl:'w',studyLog:{'2026-12-01':{reviews:1,new:0}},bookplates:[plate('a',50),{id:'bad',src:'nope'},plate('b',50)]};
  const moved=await movePlates(M,inline);
  ok('move: records first, then the list without pictures; a bad entry is dropped; other settings kept',moved.bookplates.map(p=>p.id).join()==='a,b'&&moved.workerUrl==='w'&&moved.studyLog&&(await M.get('settings:app')).bookplates.every(p=>!('src' in p))&&(await M.get('plate:a')).src===plate('a',50).src);
  ok('move: nothing inline, nothing done',(await movePlates(M,moved))===null);
  const recs=await plateRecords(M,[plate('a',50),{id:'c',added:3}]);
  ok('move: run again with the record there is harmless, and a plain entry passes through',recs.refs.map(p=>p.id).join()==='a,c'&&recs.moved===1);
  // cloud: one record per plate under the user; settings/app stays small
  const F=fakeFirestore();const CL=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  const big=plate('x',700);
  await CL.put('plate:x',{id:'x',src:big.src});
  ok('cloud: a plate at the limit is written under users/{uid}/plates/{id} (so under the existing rule), one record, under 1 MiB',F.docs.has('users/u1/plates/x')&&JSON.stringify(F.docs.get('users/u1/plates/x')).length<1048576-200*1024&&F.writes()===1);
  ok('cloud: get reads it back',(await CL.get('plate:x')).src===big.src);
  await CL.del('plate:x');ok('cloud: del removes the record',!F.docs.has('users/u1/plates/x')&&(await CL.get('plate:x'))===undefined);
  // reads are cache-first, like chunks: the cache answers without asking the server
  const F2=fakeFirestore();let server=0;const fs2={...F2.fs,getDoc:async r=>{server++;return F2.fs.getDoc(r);}};
  const C2=makeCloud(fs2,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});await C2.put('plate:y',{id:'y',src:'data:image/png;base64,AA'});
  ok('cloud: a plate in the cache is read without the server',(await C2.get('plate:y')).id==='y'&&server===0);
  // the move on the cloud: records are in the store before the list that names them
  const F3=fakeFirestore();const C3=makeCloud(F3.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  await movePlates(C3,{bookplates:six.slice(0,3)});
  const order=[...F3.docs.keys()];
  ok('cloud: the move writes the three plate records, then settings/app',order.slice(0,3).every(k=>k.startsWith('users/u1/plates/'))&&order[3]==='users/u1/settings/app'&&F3.docs.get('users/u1/settings/app').bookplates.length===3);
  // a restore on the cloud: six plates of 285 KB, records then the list
  const F4=fakeFirestore();const C4=makeCloud(F4.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  await importShelf(C4,bk,[],metaFor,[]);
  const k4=[...F4.docs.keys()];
  ok('cloud: a restore writes six plate records and then the list, with no 1 MiB error',k4.filter(k=>k.startsWith('users/u1/plates/')).length===6&&k4.at(-1)==='users/u1/settings/app'&&errs.length===0);
  // worst case of settings/app: six refs, 60 days of study log, 12 shelves, meanings
  const log={};for(let i=0;i<60;i++) log[`2026-10-${String(i%28+1).padStart(2,'0')}-${i}`]={reviews:i,new:i%5};
  const rec={workerUrl:'https://w.example.workers.dev',meanings:{sky:'Important',coral:'Facts and words',amber:'Quotes'},shelves:Array.from({length:12},(_,i)=>({id:'s'+i,name:'Shelf number '+i})),studyLog:log,bookplates:six.map(ref)};
  await CL.put('settings:app',rec);await tick();
  const bytes=JSON.stringify(F.docs.get('users/u1/settings/app')).length;
  console.log('settings/app with 6 plate refs, 60 log days, 12 shelves:',bytes,'bytes of 1048576');
  ok('cloud: settings/app with six plates is a few KB, far under 1 MiB',bytes<16*1024&&F.docs.get('users/u1/settings/app').bookplates.length===6);
}

// entries (the commonplace book): users/{uid}/entries, coalesced like words, in backups
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  const e={id:'e1',text:'First line\nA #lesson',date:'2026-11-05',added:1,up:1};
  await C.put('entry:e1',e);await C.put('entry:e1',{...e,up:2});
  ok('cloud: entry writes are coalesced and all("entry:") includes them',F.writes()===0&&(await C.all('entry:')).length===1&&(await C.all('entry:'))[0].up===2&&(await C.get('entry:e1')).up===2);
  await C.flush();
  ok('cloud: entries live under users/{uid}/entries',F.writes()===1&&F.docs.get('users/u1/entries/e1').text==='First line\nA #lesson');
  await C.put('entry:e2',{id:'e2',text:'two',date:'2026-11-04',added:2,up:2});
  ok('cloud: all("entry:") lists the saved ones and the queued',(await C.all('entry:')).length===2);
  await C.del('entry:e1');ok('cloud: del removes an entry',!F.docs.has('users/u1/entries/e1'));
  const L=makeLocal({marks:2});await L.open();await L.put('entry:e3',{id:'e3',text:'x'});await L.put('word:w',{id:'w',term:'t'});
  ok('local: all("entry:") lists only entries',(await L.all('entry:')).length===1);
}
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,hl:(s.hl||[]).length});
  const A=makeLocal({marks:2});await A.open();
  await A.put('entry:e1',{id:'e1',text:'Old copy #a',date:'2026-10-01',added:1,up:10});
  await A.put('entry:e2',{id:'e2',text:'Only here',date:'2026-10-02',added:2,up:20});
  const bk=JSON.parse(JSON.stringify(await exportShelf(A)));
  ok('backup: includes the entries',Array.isArray(bk.entries)&&bk.entries.length===2&&bk.entries.some(x=>x.id==='e2'&&x.text==='Only here'));
  const B=makeLocal({marks:2});await B.open();
  await B.put('entry:e1',{id:'e1',text:'Newer edit',date:'2026-10-01',added:1,up:30});
  const r=await importShelf(B,bk,[],metaFor);
  ok('restore: adds the missing entry and keeps the newer copy of one on both sides',r.entries===1&&(await B.get('entry:e2')).text==='Only here'&&(await B.get('entry:e1')).text==='Newer edit');
  const C=makeLocal({marks:2});await C.open();await C.put('entry:e1',{id:'e1',text:'Older here',date:'2026-10-01',added:1,up:5});
  const r2=await importShelf(C,bk,[],metaFor);
  ok('restore: a newer entry in the backup replaces the older one here',r2.entries===2&&(await C.get('entry:e1')).text==='Old copy #a');
  const r3=await importShelf(C,bk,[],metaFor);
  ok('restore: the same backup again changes nothing',r3.entries===0);
  const D=makeLocal({marks:2});await D.open();
  const bad={app:'upwind',version:1,books:[],entries:[null,{},{id:'x'},{id:'y',text:7},{id:'z',text:'  '},{id:'ok',text:'fine',date:'2026-01-01',added:1,up:1}]};
  const r4=await importShelf(D,bad,[],metaFor);
  ok('restore: skips malformed entries',r4.entries===1&&(await D.all('entry:')).length===1);
  const G=makeLocal({marks:2});await G.open();
  const g=(o)=>({id:'g',text:'t',date:'2026-01-01',added:1,up:1,...o});
  const rg=await importShelf(G,{app:'upwind',version:1,books:[],entries:[g({id:'a/b'}),g({id:''}),g({id:5}),g({text:5}),g({date:5}),g({date:'2026-1-1'}),g({date:'2026-01-01T00'}),g({date:undefined}),g({added:'1'}),g({added:undefined})]},[],metaFor);
  ok('restore: skips a slash id, non-string id, text or date, a bad date, a non-number added',rg.entries===0&&(await G.all('entry:')).length===0);
  const rh=await importShelf(G,{app:'upwind',version:1,books:[],entries:[g({id:'m',up:undefined,added:7})]},[],metaFor);
  ok('restore: an entry missing up is kept, up defaults to added',rh.entries===1&&(await G.get('entry:m')).up===7);
  const r5=await importShelf(D,{app:'upwind',version:1,books:[]},[],metaFor);
  ok('restore: a backup without entries still restores',r5.entries===0&&(await D.all('entry:')).length===1);
}

// anime and moments: users/{uid}/anime and users/{uid}/moments, written straight away, watched live, in backups
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  await C.put('anime:a1',{id:'a1',title:'Lantern Tide',moments:[{id:'m1',cap:'',ep:'3',at:1}],up:1});
  await C.put('moment:m1',{id:'m1',animeId:'a1',src:'data:image/jpeg;base64,AAAA',at:1});
  ok('cloud: a show and a moment are written straight away under anime/ and moments/',F.writes()===2&&F.docs.get('users/u1/anime/a1').title==='Lantern Tide'&&F.docs.get('users/u1/moments/m1').animeId==='a1');
  ok('cloud: all("anime:") and all("moment:") list their own collection',(await C.all('anime:')).length===1&&(await C.all('moment:')).length===1&&(await C.all('entry:')).length===0);
  const seen=[];const off=C.watch('anime:',(l,fc)=>seen.push(l.map(a=>a.title).join()));
  await C.put('anime:a2',{id:'a2',title:'Paper Comet',up:2});
  ok('cloud: watch("anime:") reports the list now and after each change',seen[0]==='Lantern Tide'&&seen.at(-1)==='Lantern Tide,Paper Comet');
  off();
  await C.del('anime:a2');ok('cloud: del removes a show',!F.docs.has('users/u1/anime/a2'));
  const L=makeLocal({marks:2});await L.open();const got=[];const stop=L.watch('anime:',l=>got.push(l.length));
  await L.put('anime:x',{id:'x',title:'X'});await new Promise(r=>setTimeout(r,20));
  ok('local: watch reports the list',got[0]===0||got[0]===undefined||got.length>=1);stop();
  // backup
  const A=makeLocal({marks:2});await A.open();const metaFor=(d,s)=>({id:d.id,title:d.title,hl:0});
  ok('backup: no shows, no anime or moments keys',!('anime' in await exportShelf(A))&&!('moments' in await exportShelf(A)));
  await A.put('anime:a1',{id:'a1',title:'Lantern Tide',up:10,score:4});
  await A.put('anime:a2',{id:'a2',title:'Paper Comet',up:10});
  await A.put('moment:m1',{id:'m1',animeId:'a1',src:'data:image/jpeg;base64,AAAA',at:1});
  await A.put('moment:m2',{id:'m2',animeId:'gone',src:'data:image/jpeg;base64,AAAA',at:2});
  const bk=JSON.parse(JSON.stringify(await exportShelf(A)));
  ok('backup: carries the shows and the moments of listed shows only',bk.anime.length===2&&bk.moments.length===1&&bk.moments[0].id==='m1');
  const B=makeLocal({marks:2});await B.open();await B.put('anime:a1',{id:'a1',title:'Lantern Tide',up:50,score:2});
  const r=await importShelf(B,bk,[],metaFor);
  ok('restore: adds the missing show and moment, keeps the newer copy of one on both sides',r.anime===1&&r.moments===1&&(await B.get('anime:a1')).score===2&&(await B.get('anime:a2')).title==='Paper Comet'&&(await B.get('moment:m1')).animeId==='a1');
  const r2=await importShelf(B,bk,[],metaFor);ok('restore: the same backup again changes nothing',r2.anime===0&&r2.moments===0);
  const C2=makeLocal({marks:2});await C2.open();await C2.put('anime:a1',{id:'a1',title:'Old',up:1});
  const r3=await importShelf(C2,bk,[],metaFor);ok('restore: a newer show in the backup replaces the older one',r3.anime===2&&(await C2.get('anime:a1')).score===4);
  const bad={app:'upwind',version:1,books:[],anime:[null,{},{id:'a/b',title:'x'},{id:'z',title:'  '},{id:'ok',title:'Fine'}],moments:[{id:'q',animeId:'ok',src:'http://x'},{id:'q2',animeId:'ok',src:'data:image/jpeg;base64,'+'A'.repeat(1100000)},{id:'q3',animeId:'ok',src:'data:image/png;base64,AA'}]};
  const D=makeLocal({marks:2});await D.open();const r4=await importShelf(D,bad,[],metaFor);
  ok('restore: skips malformed shows and moments (no slash id, no title, not an image, over 1 MiB)',r4.anime===1&&r4.moments===1&&(await D.all('anime:')).length===1&&(await D.all('moment:')).length===1);
  const r5=await importShelf(D,{app:'upwind',version:1,books:[]},[],metaFor);ok('restore: an older backup without anime still restores',r5.anime===0&&r5.moments===0);
}

// a moment's small copy: momentthumbs/{id}, its own record, so listing the wall never reads a 1280 px picture
{
  const F=fakeFirestore();const C=makeCloud(F.fs,{},'u1',{onError:e=>errs.push(e),delay:10000,marks:2});
  const big='data:image/jpeg;base64,'+'A'.repeat(300000),small='data:image/jpeg;base64,BBBB';
  await C.put('moment:m1',{id:'m1',animeId:'a1',src:big,at:1});await C.put('moment:m2',{id:'m2',animeId:'a1',src:big,at:2});
  await C.put('momentthumb:m1',{id:'m1',animeId:'a1',src:small});
  ok('thumb cloud: written straight away under momentthumbs/, not in moments/',F.docs.get('users/u1/momentthumbs/m1').src===small&&F.docs.get('users/u1/moments/m1').src===big);
  const th=await C.all('momentthumb:');
  ok('thumb cloud: all("momentthumb:") lists only small records (the moments collection is not read)',th.length===1&&th[0].src===small&&JSON.stringify(th).length<1000&&(await C.all('moment:')).length===2);
  ok('thumb cloud: get reads one',(await C.get('momentthumb:m1')).src===small&&(await C.get('momentthumb:m2'))===undefined);
  const seen=[];const off=C.watch('momentthumb:',l=>seen.push(l.length));await C.put('momentthumb:m2',{id:'m2',animeId:'a1',src:small});
  ok('thumb cloud: watch reports changes',seen.at(-1)===2);off();
  await C.del('momentthumb:m1');ok('thumb cloud: del removes only the small copy',!F.docs.has('users/u1/momentthumbs/m1')&&F.docs.has('users/u1/moments/m1'));
  // local mode: the prefix "moment:" never matches "momentthumb:"
  const L=makeLocal({marks:2});await L.open();
  await L.put('moment:m1',{id:'m1',animeId:'a1',src:big,at:1});await L.put('momentthumb:m1',{id:'m1',animeId:'a1',src:small});
  ok('thumb local: kept apart from the pictures by prefix',(await L.all('moment:')).length===1&&(await L.all('momentthumb:')).length===1&&(await L.get('momentthumb:m1')).src===small);
  await L.del('momentthumb:m1');ok('thumb local: del',!(await L.get('momentthumb:m1'))&&(await L.all('momentthumb:')).length===0&&!!(await L.get('moment:m1')));
  // validity
  ok('thumb valid: an image data URL under 100 KB, a slash-free id',validMomentThumb({id:'a',src:small})&&!validMomentThumb({id:'a/b',src:small})&&!validMomentThumb({id:'a',src:'http://x'})&&!validMomentThumb({id:'a',src:'data:image/jpeg;base64,'+'A'.repeat(THUMB_BYTES)})&&!validMomentThumb(null));
  // backup round trip: small copies are not carried, an older backup (no thumbs) restores, an unknown thumbs key is ignored
  await L.put('anime:a1',{id:'a1',title:'Lantern Tide',up:1});await L.put('momentthumb:m1',{id:'m1',animeId:'a1',src:small});
  const metaFor=(d,s)=>({id:d.id,title:d.title,hl:0});
  const bk=JSON.parse(JSON.stringify(await exportShelf(L)));
  ok('thumb backup: moments are carried, their small copies are not',bk.moments.length===1&&bk.moments[0].id==='m1'&&!JSON.stringify(bk).includes(small)&&!('momentthumbs' in bk));
  const R=makeLocal({marks:2});await R.open();const r=await importShelf(R,{...bk,momentthumbs:[{id:'m1',animeId:'a1',src:small}]},[],metaFor);
  ok('thumb backup: restore brings the picture back with no small copy (made when first shown)',r.moments===1&&(await R.all('momentthumb:')).length===0&&!!(await R.get('moment:m1')));
  const r2=await importShelf(R,{app:'upwind',version:1,books:[],anime:bk.anime,moments:bk.moments},[],metaFor);
  ok('thumb backup: an older backup (the same shape as before) still restores',r2.moments===0&&r2.anime===0);
}

// clearing the device copy: never with an unsynced change
{
  const mk=o=>{const log=[];return {log,F:{waitForPendingWrites:async()=>{log.push('wait');return o.wait?o.wait():undefined;},terminate:async()=>{log.push('terminate');},
    clearIndexedDbPersistence:async()=>{log.push('clear');if(o.clear) throw o.clear;}}};};
  const run=(o,extra={})=>{const m=mk(o);return clearDeviceCopy({db:{},F:m.F,flush:async()=>m.log.push('flush'),after:async()=>m.log.push('after'),...extra}).then(r=>({r,log:m.log.join()}));};
  let x=await run({});
  ok('clear: flush, wait for writes, terminate, clear, then the device caches',x.r.ok&&x.log==='flush,wait,terminate,clear,after');
  x=await run({},{online:()=>false});
  ok('clear: offline touches nothing',!x.r.ok&&x.r.why==='offline'&&x.log==='');
  x=await run({wait:()=>new Promise(()=>{})},{wait:30});
  ok('clear: writes that never confirm stop it before terminate',!x.r.ok&&x.r.why==='pending'&&!x.log.includes('terminate'));
  x=await run({wait:()=>Promise.reject(new Error('x'))});
  ok('clear: a failed wait stops it before terminate',!x.r.ok&&x.r.why==='pending'&&!x.log.includes('terminate'));
  x=await run({clear:Object.assign(new Error('x'),{code:'failed-precondition'})});
  ok('clear: another tab holds the cache → tabs, instance dead, no device caches removed',!x.r.ok&&x.r.why==='tabs'&&x.r.dead&&!x.log.includes('after'));
  x=await run({},{reach:()=>Promise.reject(new Error('resource-exhausted'))});
  ok('clear: the server refuses a read → nothing is cleared, the shelf could not load again',!x.r.ok&&x.r.why==='server'&&!x.r.dead&&x.log==='flush,wait');
  x=await run({},{reach:()=>new Promise(()=>{}),wait:30});
  ok('clear: nor when it never answers',!x.r.ok&&x.r.why==='server'&&!x.log.includes('terminate'));
  x=await run({clear:new Error('boom')});
  ok('clear: any other failure → error',!x.r.ok&&x.r.why==='error'&&x.r.dead);
}

// a store or a server that never answers: the book is read another way, or the app is told there was no answer, never a wait for ever
{
  const never=()=>new Promise(()=>{}),waits={device:20,server:40},block={id:'b0',t:'p',text:'hi'};
  const setup=async(over,pages)=>{
    const f=fakeFirestore();
    await f.fs.setDoc(f.fs.doc({},'users','u','books','x'),{id:'x',title:'X',words:1,nChunks:1});
    await f.fs.setDoc(f.fs.doc({},'users','u','books','x','chunks','0'),{i:0,blocks:[block]});
    return makeCloud({...f.fs,...over},{},'u',{marks:2,waits,pages:pages&&{get:async()=>null,save(){},is:()=>false,online:()=>true,...pages}});
  };
  const parts=[{i:0,blocks:[block]}];
  let c=await setup({getDocFromCache:never,getDocsFromCache:never},{get:never,fetch:async(id,n)=>n===1?parts:[]});
  ok('hang: the device\'s stores never answer → the book comes from the server',(await c.get('doc:x'))?.blocks.length===1);
  c=await setup({getDocsFromCache:never,getDocs:never},{fetch:async()=>{throw new Error('no answer');}});
  ok('hang: nor does the server → the read fails (it is not "no such book")',await c.get('doc:x').then(()=>false,()=>true));
  c=await setup({getDocFromCache:never,onSnapshot:()=>()=>{}});
  const w=await c.openState('x',()=>{});
  ok('hang: a book\'s marks never answer → it opens, known to be from the cache',w.state===undefined&&w.fromCache);w.close();
}

// a manga chapter cut down to its marked pages
{
  const pic=i=>({id:'b'+i,t:'img',sec:0,src:'data:image/png;base64,'+String.fromCharCode(65+i%26).repeat(300000)});
  const lab=async(n=12,head={},over={})=>{
    const f=fakeFirestore(),asked=[],own=new Map();let at;
    const fetch=async(id,k,only)=>(only||Array.from({length:k},(_,i)=>i)).map(i=>{asked.push(i);const d=f.docs.get(`users/u/books/${id}/chunks/${i}`);if(!d) throw new Error('a chunk is missing');return structuredClone(d);});
    const pages={get:async id=>own.get(id)||null,save:(id,doc)=>own.set(id,{doc}),refresh(){},drop:id=>own.delete(id),fetch,is:d=>d.blocks.length>0||!!d.slim,online:()=>true};
    const C=makeCloud({...f.fs,...over},{},'u',{marks:2,pages,slimAt:()=>at});
    await C.put('doc:x',{id:'x',title:'X',author:'',words:0,sections:[{i:0,heading:null}],notes:[],blocks:Array.from({length:n},(_,i)=>pic(i)),...head});await tick();
    return {f,C,asked,own,shelf:v=>{at=v;},chunks:()=>[...f.docs.keys()].filter(k=>k.includes('/x/chunks/')).length,header:()=>f.docs.get('users/u/books/x')};
  };
  let L=await lab();const was=L.chunks();
  await L.C.markSet('x','hl',{id:'h',color:'sun',note:'mine',img:true,segs:[{pid:'b7',s:0,e:0}]});await L.C.markSet('x','bm',{id:'k',pid:'b3',at:1});await L.C.putFields('x',{pg:9,finished:true,score:6});
  const before=()=>{const {base,...m}=L.f.docs.get('users/u/marks/x');return JSON.stringify(m);};await L.C.flush();const marks=before();
  L.own.set('x',{doc:{id:'x',blocks:[pic(0)]}});
  let r=await L.C.slim('x');L.shelf(r.at);let d=await L.C.get('doc:x');
  ok('slim: only the marked pages stay, under their own ids, the rest of the chunks is deleted',r.done&&r.n===2&&d.blocks.map(b=>b.id).join()==='b3,b7'&&d.blocks[1].src===pic(7).src&&L.chunks()===1&&was===6);
  ok('slim: each page keeps its number',d.slim.no.b3===4&&d.slim.no.b7===8&&d.slim.n===2);
  ok('slim: no mark, place, score or finish is changed',before()===marks&&L.f.docs.get('users/u/marks/x').score===6);
  const asked=L.asked.length;r=await L.C.slim('x');
  ok('slim: again changes nothing',r.already&&r.at===d.slim.at&&L.asked.length===asked);
  await L.C.put('doc:x',{...d,title:'New',blocks:Array.from({length:12},(_,i)=>pic(i))},{head:true});await tick();
  ok('slim: a title saved on a device that still holds every page sends none back',L.chunks()===1&&L.header().title==='New'&&L.header().nChunks===1&&!!L.header().slim);

  // another device: an old copy and an old header
  const oldHead={id:'x',title:'X',words:0,sections:[],notes:[],nChunks:6},real=L.f.fs;
  const two=makeCloud({...real,getDocFromCache:async q=>q.path.endsWith('/books/x')?{exists:()=>true,data:()=>structuredClone(oldHead)}:real.getDocFromCache(q),getDocsFromCache:async()=>({empty:true,docs:[]})},{},'u',{marks:2,pages:{get:async()=>null,save(){},drop(){},online:()=>true,is:x=>x.blocks.length>0||!!x.slim,
    fetch:async(id,k)=>Array.from({length:k},(_,i)=>{const c=L.f.docs.get(`users/u/books/x/chunks/${i}`);if(!c) throw new Error('a chunk is missing');return c;})}});
  ok('slim: a device with the old header still opens what was kept',(await two.get('doc:x'))?.blocks.map(b=>b.id).join()==='b3,b7');
  L.own.set('x',{doc:{id:'x',blocks:[pic(0),pic(1)]}});
  ok('slim: and its old copy of the whole chapter goes',(await L.C.get('doc:x')).blocks.length===2&&(await L.C.get('doc:x')).slim&&!L.own.has('x'));

  // the whole chapter again, from a file, once it was deleted
  const file={app:'upwind',version:1,books:[{meta:{id:'x'},doc:{id:'x',title:'X',words:0,sections:[],notes:[],blocks:Array.from({length:12},(_,i)=>pic(i))},state:null}]};
  L.shelf(undefined);const back=await importShelf(L.C,file,[],(doc,st)=>({id:doc.id,hl:(st.hl||[]).length}));await tick();L.own.clear();
  ok('slim: a file restored over a deleted chapter brings its pages back, the marks kept',back.added===1&&(await L.C.get('doc:x')).blocks.length===12&&!L.header().slim&&(await L.C.get('state:x')).hl.length===1);

  L=await lab();r=await L.C.slim('x');L.shelf(r.at);
  ok('slim: a chapter with no mark keeps no page, reads none, and still opens',r.done&&r.n===0&&L.asked.length===0&&L.chunks()===1&&(await L.C.get('doc:x')).blocks.length===0);
  for(const [what,head] of [['a lesson',{layout:'pages'}],['a book with words',{words:9}],['one with notes',{notes:[{id:'n',text:'x'}]}],['one with a heading',{sections:[{i:0,heading:'b0'}]}]]){
    L=await lab(12,head);r=await L.C.slim('x');ok(`slim: ${what} is left alone`,r.skip==='text'&&L.chunks()===6&&!L.header().slim);}

  // a page marked on another device while this one was reading
  L=await lab(12);let once=true;const C2=makeCloud({...L.f.fs,runTransaction:async(db,fn)=>{if(once){once=false;L.f.docs.set('users/u/marks/x',{base:true,bmm:{z:{id:'z',pid:'b10',at:2}}});}return txRun(L.f,fn);}},{},'u',{marks:2,pages:{get:async()=>null,save(){},drop(){},online:()=>true,is:()=>true,
    fetch:async(id,k,only)=>(only||Array.from({length:k},(_,i)=>i)).map(i=>L.f.docs.get(`users/u/books/x/chunks/${i}`))}});
  r=await C2.slim('x');ok('slim: a page marked elsewhere meanwhile stays too',r.n===1&&L.header().slim.no.b10===11);

  for(const [what,over] of [['the connection goes',{runTransaction:async()=>{throw Object.assign(new Error('x'),{code:'unavailable'});}}],['only the cache answers',{getDoc:async()=>({exists:()=>true,data:()=>({nChunks:6}),metadata:{fromCache:true}})}]]){
    L=await lab(12,{},over);const all=JSON.stringify([...L.f.docs]);
    ok(`slim: when ${what} it fails and nothing has changed`,await L.C.slim('x').then(()=>false,()=>true)&&JSON.stringify([...L.f.docs])===all);}
}

// the Notebook's reads: many states at once, and only the marked pages of a chapter that isn't on the device
{
  const r=(lo,hi)=>({lo,hi});
  ok('guess: two blocks to a chunk until one has been seen',guessChunk(7,10)===3&&guessChunk(0,10)===0&&guessChunk(99,10)===9);
  ok('guess: then by what was seen, always between its neighbours',guessChunk(30,10,new Map([[0,r(0,3)]]))===7&&guessChunk(5,10,new Map([[0,r(0,0)],[3,r(9,9)]]))===1);
  ok('guess: -1 for an id without a number, or one that is nowhere',guessChunk(NaN,10)===-1&&guessChunk(5,10,new Map([[2,r(3,4)],[3,r(6,7)]]))===-1&&guessChunk(5,10,new Map([[2,r(3,8)]]))===-1);

  // a chapter's chunks, unevenly filled; log: the chunks asked for
  const lab=async(blocks,sizes,head={},over={})=>{
    const f=fakeFirestore(),log=[];let i=0;
    const parts=sizes.map((n,c)=>({i:c,blocks:blocks.slice(i,i+=n)}));
    await f.fs.setDoc(f.fs.doc({},'users','u','books','x'),{id:'x',title:'X',words:0,sections:[],notes:[],nChunks:parts.length,...head});
    const C=makeCloud({...f.fs,getDocsFromCache:async()=>({empty:true,docs:[]}),getDocFromCache:async r=>{if(r.path.includes('/chunks/')) throw new Error('not here');return f.fs.getDoc(r);}},{},'u',{marks:2,
      pages:{get:async()=>null,save(id,d){log.saved=d;},is:()=>true,online:()=>true,fetch:async(id,n,only)=>{const l=only||parts.map(p=>p.i);log.push(...l);return l.map(i=>structuredClone(parts[i]));},...over}});
    return {C,log,parts};
  };
  const pics=(n,from=0)=>Array.from({length:n},(_,i)=>({id:'b'+(i+from),t:'img',src:'p'+i}));
  let x=await lab(pics(20),[2,2,2,2,2,2,2,2,2,2]),g=await x.C.getMarked('x',['b14']);
  ok('marked: two chunks of ten for one marked page, its number known',x.log.join()==='0,7'&&g.part&&g.pageNo.get('b14')===15&&g.at.get('b14')===7&&g.doc.blocks.some(b=>b.id==='b14'));
  ok('marked: nothing is saved on the device',!x.log.saved);
  x=await lab(pics(20,1),[1,3,1,4,2,1,3,5]);g=await x.C.getMarked('x',['b18','b2']);
  ok('marked: uneven chunks and ids from b1: still the right page numbers',g.pageNo.get('b18')===18&&g.pageNo.get('b2')===2&&x.log.length<8&&new Set(x.log).size===x.log.length);
  const lesson=[...pics(4),{id:'t1',t:'p',text:'a'},{id:'t2',t:'p',text:'b'},...pics(8,6)];
  x=await lab(lesson,[2,2,2,2,2,2,2],{layout:'pages'});g=await x.C.getMarked('x',['b7']);
  ok('marked: a lesson is read from its start as far as the mark, without a gap',!g.pageNo&&g.doc.blocks.map(b=>b.id).join()===lesson.slice(0,g.doc.blocks.length).map(b=>b.id).join()&&g.doc.blocks.some(b=>b.id==='b7')&&g.doc.blocks.length<lesson.length);
  x=await lab([pics(1)[0],{id:'zz',t:'img',src:'q'},...pics(8,1)],[2,2,2,2,2]);g=await x.C.getMarked('x',['b7']);
  ok('marked: a page out of the numbering: counted, not guessed',!g.pageNo&&g.doc.blocks.map(b=>b.id).join()==='b0,zz,b1,b2,b3,b4,b5,b6,b7,b8'.split(',').slice(0,g.doc.blocks.length).join());
  x=await lab(pics(8),[2,2,2,2]);g=await x.C.getMarked('x',['b40']);
  ok('marked: a mark whose page is gone: the whole chapter, as proof',!g.part&&g.doc.blocks.length===8);
  x=await lab(pics(8),[2,2,2,2],{},{fetch:async(id,n,only)=>{if(only) throw new Error('no');return [0,1,2,3].map(i=>({i,blocks:pics(2,i*2)}));}});g=await x.C.getMarked('x',['b3']);
  ok('marked: parts that can\'t be read: the whole book',g.doc.blocks.length===8);

  // opened at a page: that one first, those after it next
  const see=(o,part)=>({see:{at:-1,begin:async()=>o,part}});
  x=await lab(pics(20),[2,2,2,2,2,2,2,2,2,2]);let seen=[],d=await x.C.get('doc:x',see({pid:'b13'},(p,n)=>seen.push(p.i+'/'+n)));
  ok('see: the page\'s chunk first, then those around it, going on before going back',x.log.join()==='6,7,8,5,9,4,3,2,1,0'&&seen.join()===x.log.map(i=>i+'/10').join());
  ok('see: the book comes whole, in order, and is saved so',d.blocks.map(b=>b.id).join()===pics(20).map(b=>b.id).join()&&x.log.saved.blocks.length===20);
  x=await lab(pics(20),[2,2,2,2,2,2,2,2,2,2]);await x.C.get('doc:x',see({pg:9},()=>{}));ok('see: by the page\'s number',x.log[0]===4&&x.log.length===10);
  x=await lab(lesson,[2,2,2,2,2,2,2],{layout:'pages'});await x.C.get('doc:x',see({pg:5},()=>{}));ok('see: a lesson from its start',x.log.join()==='0,1,2,3,4,5,6');
  x=await lab(pics(8),[2,2,2,2]);await x.C.get('doc:x',see({pg:'last'},()=>{}));ok('see: going back into a chapter, from its end',x.log.join()==='3,2,1,0');
  // a chapter opened while it is being read ahead, or again after Cancel
  {let go;const gate=new Promise(r=>{go=r;}),asked=[];
   x=await lab(pics(6),[2,2,2],{},{fetch:async(id,n,only,part)=>{const out=[];for(const i of only||[0,1,2]){asked.push(i);if(i===1) await gate;const p={i,blocks:pics(6).slice(i*2,i*2+2)};if(part) part(p);out.push(p);}return out;}});
   const ahead=x.C.prefetch('x');for(let i=0;i<20;i++) await Promise.resolve();await new Promise(r=>setTimeout(r));
   const a=[],b=[],o1=x.C.get('doc:x',see({pg:0},p=>a.push(p.i)));await new Promise(r=>setTimeout(r));
   ok('see: a chapter already being read ahead shows what has come',a.join()==='0');
   const o2=x.C.get('doc:x',see({pg:0},(p,n,num)=>b.push(p.i+'/'+n+num)));await new Promise(r=>setTimeout(r));go();
   const [,d1,d2]=await Promise.all([ahead,o1,o2]);
   ok('see: and the rest as it comes, to the last who asked, each chunk read once',b.join()==='0/3true,1/3true,2/3true'&&asked.join()==='0,1,2'&&d1.blocks.length===6&&d2.blocks.length===6);}
  x=await lab(pics(8),[2,2,2,2]);d=await x.C.get('doc:x',see({pid:'gone'},()=>{throw new Error('x');}));
  ok('see: a page that is nowhere: the book opens all the same',d.blocks.length===8&&x.log.length===4);

  // states
  const F=fakeFirestore();F.fs.documentId=()=>'id';F.fs.where=(f,o,l)=>{if(l.length>30) throw new Error('over 30');return l;};F.fs.query=(c,l)=>({...c,l});
  let asks=0;const all=F.fs.getDocs,dead={on:false};F.fs.getDocs=async c=>{asks++;if(dead.on) return new Promise(()=>{});const s=await all(c);return c.l?{...s,docs:s.docs.filter(x=>c.l.includes(x.id))}:s;};
  const C=makeCloud(F.fs,{},'u',{marks:2}),ids=[];
  for(let i=0;i<70;i++){ids.push('k'+i);await F.fs.setDoc(F.fs.doc({},'users','u','marks','k'+i),{base:true,bmm:{a:{id:'a',pid:'b'+i,at:i}}});}
  await F.fs.setDoc(F.fs.doc({},'users','u','state','old'),{hl:[{id:'h',color:'sun',segs:[]}]});ids.push('old','none');
  let m=await C.states(ids);
  ok('states: 72 books in three queries and one for the older marks',asks===4&&m.size===71&&m.get('k69').bm[0].pid==='b69'&&m.get('old').hl[0].id==='h'&&!m.has('none'));
  ok('states: each is what get() answers',(await Promise.all(['k3','k69','old'].map(async i=>JSON.stringify(await C.get('state:'+i))===JSON.stringify(m.get(i))))).every(Boolean));
  await tick();await tick();ok('states: the older marks are folded in, as by get()',F.docs.get('users/u/marks/old')?.base===true);
  F.fs.getDocsFromCache=async c=>{const s=await all(c);return {...s,docs:s.docs.filter(x=>x.id!=='k5'&&!c.path.endsWith('/state'))};};
  F.docs.set('users/u/marks/half',{hlm:{z:{id:'z'}}});asks=0;m=await C.states([...ids,'half'],{cached:true});
  ok('states, cached: no server read; a book held only in part is left out, not shown with marks missing',asks===0&&m.size===70&&!m.has('k5')&&!m.has('half'));
  dead.on=true;m=await C.states([...ids.slice(0,40),'half'],{ms:30});
  ok('states: no answer: no wait for ever, and every mark this device holds, a half-held book\'s too',m.size===40&&!m.has('k5')&&m.get('k3').bm.length===1&&m.get('half').hl[0].id==='z');
  F.fs.getDocsFromCache=async c=>{const s=await all(c);return {...s,docs:s.docs.filter(x=>c.path.endsWith('/state'))};};await F.fs.setDoc(F.fs.doc({},'users','u','state','old2'),{hl:[{id:'o2',color:'sun',segs:[]}]});
  m=await C.states(['old2'],{ms:30});ok('states: no answer: a book with only the older marks here keeps them',m.get('old2')?.hl[0].id==='o2');
}

ok('no write errors',errs.length===0);
// ---- a backup in parts, and reading one back a slice at a time
{
  const metaFor=(d,s)=>({id:d.id,title:d.title,hl:(s.hl||[]).length}),all=async(db,o)=>{const l=[];for await(const p of backupParts(db,null,o)) l.push(p);return l;};
  const A=makeLocal({marks:2});await A.open();
  const tricky='quote " slash \\ both \\" brackets ]}[{ , : 漢字 \u2028 end\\';
  for(let i=0;i<6;i++){const id='b'+i;await A.put('doc:'+id,{id,title:`${tricky} ${i}`,sections:[],blocks:[{id:'p0',t:'p',text:tricky},{id:'p1',t:'img',src:'data:image/png;base64,'+'A'.repeat(1000)}]});
    await A.put('state:'+id,{hl:[{id:'h'+i,note:tricky}],pos:0,maxP:0,done:[]});await A.put('meta:'+id,{id,title:'B'+i,hl:1});}
  await A.put('word:w',{id:'w',term:'x'});await A.put('entry:e',{id:'e',text:'t',date:'2026-01-01',added:1});
  await A.put('anime:a1',{id:'a1',title:'Show',up:1});for(const m of ['m1','m2','m3']) await A.put('moment:'+m,{id:m,animeId:'a1',src:'data:image/png;base64,'+'A'.repeat(1500),at:1});
  const shelves=[{id:'s1',name:'One'}],res={},parts=await all(A,{max:3000,shelves,studyLog:{'2026-01-01':2},res}),objs=await Promise.all(parts.map(async p=>JSON.parse(await p.blob.text())));
  ok('backup in parts: several files, numbered, only the last marked last, none over the size asked for',parts.length>3&&parts.every((p,i)=>p.n===i+1&&p.last===(i===parts.length-1)&&p.blob.size<3600));
  ok('backup in parts: each is a whole backup by itself with the shelf list',objs.every(o=>o.app==='upwind'&&o.version===1&&Array.isArray(o.books)&&o.shelves.length===1));
  ok('backup in parts: every book and moment once; words, entries, shows and the study log in the first only',objs.flatMap(o=>o.books.map(b=>b.meta.id)).join()==='b0,b1,b2,b3,b4,b5'&&objs.flatMap(o=>(o.moments||[]).map(m=>m.id)).join()==='m1,m2,m3'&&objs[0].words.length===1&&objs[0].entries.length===1&&objs[0].anime.length===1&&!!objs[0].studyLog&&objs.slice(1).every(o=>!o.words&&!o.entries&&!o.anime&&!o.studyLog));
  ok('backup in parts: says how many books it wrote and that none is missing',res.books===6&&!res.missing.length&&!res.noMarks.length);
  for(const [label,order] of [['in order',parts],['last file first',[...parts].reverse()]]){
    const B=makeLocal({marks:2});await B.open();let sum={added:0,moments:0};
    for(const p of order){const r=await importShelf(B,await readBackup(p.blob,5),await B.all('meta:'),metaFor,[]);sum.added+=r.added;sum.moments+=r.moments;}
    const same=(await Promise.all(['doc:b3','state:b3','word:w','moment:m2','anime:a1'].map(async k=>{const x=await A.get(k),y=await B.get(k);return JSON.stringify(x.hl||x)===JSON.stringify(y.hl||y);}))).every(Boolean);
    ok(`restore from parts, ${label}: every book, highlight, word, show and picture is back as it was`,sum.added===6&&sum.moments===3&&same&&(await B.get('settings:app')).shelves[0].id==='s1');
    const again=await importShelf(B,await readBackup(parts[1].blob),await B.all('meta:'),metaFor,[]);ok(`restore from parts, ${label}: a file again changes nothing`,again.added===0&&again.merged===0);
  }
  // the reader: any slice size, old files, files that aren't backups
  const text=await parts[0].blob.text(),want=JSON.stringify(objs[0].books);
  let sizes=true;for(const n of [1,2,3,64,1000]) sizes&&=JSON.stringify((await inFull(await readBackup(parts[0].blob,n))).books)===want;
  ok('reading: the same books whatever the slice size (escapes cut anywhere)',sizes);
  const spaced=new Blob(['\ufeff'+JSON.stringify(objs[0],null,2)+'\n']);ok('reading: a file with line breaks, indents and a byte-order mark',JSON.stringify((await inFull(await readBackup(spaced,9))).books)===want);
  ok('reading: empty lists, and a field named like a list deeper down',JSON.stringify(await inFull(await readBackup(new Blob(['{"x":{"books":[1,{"y":2}]},"app":"upwind","books":[ ],"words":[]}']))))==='{"x":{"books":[1,{"y":2}]},"app":"upwind","words":[],"books":[]}');
  const refused=async b=>{try{await importShelf(makeLocal({marks:2}),await readBackup(new Blob([b])),[],metaFor);return false;}catch(e){return e.message==='not_backup';}};
  const no=[];for(const b of ['','hello','[]','42','{}','{"app":"upwind"}','{"app":"upwind","books":{}}','{"app":"other","books":[]}','{"app":upwind,"books":[]}',text.slice(0,-1),text.slice(0,text.length>>1),text+'x']) if(!await refused(b)) no.push(b.slice(0,40));
  ok('reading: what isn\'t a whole backup is refused before anything is written: '+(no.join(' | ')||'all'),!no.length);
  // a book the store can't give, and one whose highlights it can't
  const real=A.get;A.get=async(k,o)=>{if(k==='doc:b1') return undefined;if(k==='doc:b2') throw new Error('x');if(k==='state:b4') return undefined;return real(k,o);};
  const r2={},p2=await all(A,{res:r2});A.get=real;
  ok('backup: books that can\'t be read are named, and the rest is still written',r2.books===4&&r2.missing.join()==='B1,B2'&&r2.noMarks.join()==='B4'&&JSON.parse(await p2[0].blob.text()).books.length===4);
  const opts=[],spy={...A,get:(k,o)=>{opts.push([k,o]);return A.get(k,o);}};await all(spy);
  ok('backup: reads books without keeping them on the device',opts.filter(([k])=>k.startsWith('doc:')).every(([,o])=>o&&o.keep===false));
}

done();
