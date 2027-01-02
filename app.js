// own-shelf app (formerly Upwind). Started as a Claude artifact (Upwind); all data goes through the store.js adapters.
import {CHUNK_BYTES,blockNo,MARKS_VERSION,makeLocal,makeCloud,clearDeviceCopy,backupParts,readBackup,importShelf,BOOKPLATE_MAX,PLATE_BYTES,validPlates,plateRefs,movePlates} from './store.js';
import {firebaseConfig,WORKER_URL} from './config.js';
import * as AN from './anime.js';
import {staleCopies,makeDownloads,cloudEstimate,deviceParts,CLOUD_FREE,queueMerge,queueDone,queueLine,queueLeft,QUEUE_TRIES,clearDownloads,expiredIds,sweepDue,agoLabel,totalBytes,dlDaysOf,DL_CHOICES,aheadWanted,lastChapterLine,shelfSummary,toFetch,estimateBytes,needsAsk,progressLine,firstChapters,groupDownloads,sizeText,rangeBetween,pickLine,inOrder} from './downloads.js';
import {reloadNow,FRESH_MS} from './update.js';
import {rubyOf,wordId,normTerm,termKey,sentenceAround,isJapanese,isDue,schedule,nextLabel,dayStart,progress,dueByDay,LOG_DAYS,logReview,newOn,pruneLog,reviewsByDay,streak,cloze,datamuseUrl,parseDatamuse,wiktionaryUrl,parseWiktionary,baseForms,isFact,factId,factCloze,wordsIn,snapWords,
  datamuseRelUrl,parseDatamuseWords,wikitextUrl,parseWikitext,cleanText,parseList,parseExamples,mergeExtras} from './vocab.js';
/* ================= utils ================= */
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function hash(s){let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;return (h>>>0).toString(36);}
// A message at the bottom for about 2 s. With an action ({label, run}) a button follows it ("Moved to Trash · Undo"),
// and it stays 6 s, longer while hovered or focused. The next toast replaces it; Escape dismisses it. The button is
// never focused for you; it's the last stop in the tab order, and when it goes, focus returns to where it came from.
function toast(m,act){
  const t=$('#toast');toastBlur();
  t.classList.toggle('act',!!act);
  if(act){t.innerHTML=`${esc(m)}<span class="dot" aria-hidden="true"> · </span><button type="button">${esc(act.label)}</button>`;t.lastChild.onclick=()=>{toastOff();act.run();};}
  else t.textContent=m;
  t.classList.add('on');toastWait(act?6000:2100);
}
const toastHeld=()=>{const t=$('#toast');return t.classList.contains('act')&&(t.matches(':hover')||t.contains(document.activeElement));};
function toastWait(ms){clearTimeout(toast.t);toast.end=Date.now()+ms;if(!toastHeld())toast.t=setTimeout(toastOff,ms);}
function toastOff(){clearTimeout(toast.t);toastBlur();$('#toast').classList.remove('on');}
// Book details and a show's page close a waiting Undo: it would cover their lower buttons and take the taps meant for them
function undoOff(){const b=$('#toast.on.act button');if(b&&b.textContent==='Undo')toastOff();}
// focus inside the toast goes back where it came from before the toast changes or goes
function toastBlur(){const t=$('#toast');if(!t.contains(document.activeElement))return;const b=toast.back;toast.back=null;if(b&&b.isConnected&&b!==document.body)b.focus({preventScroll:true});else document.activeElement.blur();}
{
  const t=$('#toast'),hold=()=>clearTimeout(toast.t);
  const resume=()=>{if(t.classList.contains('on')&&!toastHeld())toastWait(Math.max(toast.end-Date.now(),2000));};
  t.addEventListener('mouseenter',hold);t.addEventListener('mouseleave',resume);
  t.addEventListener('focusin',e=>{if(!t.contains(e.relatedTarget))toast.back=e.relatedTarget;hold();});
  t.addEventListener('focusout',()=>setTimeout(resume));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&t.classList.contains('on'))toastOff();});
}
// Highlight colours. The UI names a colour by its meaning, which the owner can rename in Settings (SETTINGS.meanings
// holds the renamed ones); chips and groups go in meaning order. PICKS are the toolbar's swatches in order (keys 1–4):
// Mint isn't offered there, but highlights that have it (Kindle's green imports as Mint) keep it, and it stays in the
// filters, groups, the export and Settings.
const COLORS=[['sun','Sunny'],['mint','Mint'],['coral','Coral'],['sky','Sky'],['amber','Amber']];
const PICKS=COLORS.filter(c=>c[0]!=='mint');
const MEANINGS={sky:'Important',coral:'Facts & words',amber:'Quotes',sun:'Lesser',mint:'Other'}; // the defaults, in meaning order
const BY_MEANING=Object.keys(MEANINGS);
const COLORNAME=c=>(COLORS.find(x=>x[0]===c)||[c,c])[1];
const meaning=c=>((SETTINGS.meanings||{})[c]||'').trim()||MEANINGS[c]||COLORNAME(c);
// [[colour, items]] in meaning order (any other colour last), each group keeping the order it was given.
function byColor(items){
  const g=new Map(BY_MEANING.map(c=>[c,[]]));
  items.forEach(x=>{if(!g.has(x.color)) g.set(x.color,[]);g.get(x.color).push(x);});
  return [...g].filter(([,l])=>l.length);
}
// A colour's heading when highlights are grouped by colour: swatch, meaning, count.
const colorHead=(c,n)=>`<h3 class="cgh"><i style="background:var(--${esc(c)}S)"></i>${esc(meaning(c))}<small>${n}</small></h3>`;
// cloth bindings: [cover, text]. Books store an index into this list; changing its length recolours them.
const COVERS=[['#2F5A43','#F3EAD7'],['#8E2F2A','#F8EEDD'],['#23395B','#EFE4CC'],['#B7802A','#2E2119'],['#5C3B24','#F3EAD7'],['#45706C','#F8EEDD'],['#D9C9A8','#2E2119'],['#6B3426','#F3D9B0']];
const COVER_NAMES=['Green','Oxblood','Navy','Ochre','Brown','Teal','Tan','Rust'];
// The book's binding: the colour picked in Details or at adding; books from before colours were stored hash their id.
const coverIdx=m=>m.color!=null?m.color%COVERS.length:parseInt(hash(m.id),36)%COVERS.length;
const coverOf=m=>COVERS[coverIdx(m)];
const cover=id=>coverOf(META.find(x=>x.id===id)||{id});
const fmtMonth=ms=>new Date(ms).toLocaleDateString(undefined,{month:'long',year:'numeric'});
const fmtDay=ms=>new Date(ms).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
const ls={get(k,d){try{const v=localStorage.getItem('upwind:'+k);return v?JSON.parse(v):d;}catch(e){return d;}},set(k,v){try{localStorage.setItem('upwind:'+k,JSON.stringify(v));}catch(e){}}};

/* ================= storage (a store.js adapter, chosen at sign-in) ================= */
let DB=null,DL=null; // DL: this account's downloads (downloads.js), signed in only
let SETTINGS={}; // settings:app, e.g. {workerUrl}
let META=[];           // shelf entries
let DOC=null, ST=null; // open document + its reading state
let HL=[];
let prefs=Object.assign({size:1,theme:'auto',fmt:'md',group:'shelf',view:'shelves',sort:'added',dir:-1},ls.get('prefs',{}));
const SIZES=['1.08rem','1.22rem','1.38rem'];
function savePrefs(){ls.set('prefs',prefs);}
// Arrange by Shelf came after the others: everyone is switched to it once, then their choice is kept
if(!prefs.byShelf){prefs.byShelf=1;prefs.group='shelf';if(prefs.view==='list'){prefs.sort='shelf';prefs.dir=1;}savePrefs();}
// Looks (design/themes-lab.html; styles.css scopes each by data-look on <html>), per device in prefs.look. The Theme
// button switches day and night within the Look. Each loads its heading font only when chosen.
const LOOKS={classic:{name:'Classic'},leather:{name:'Leather & vellum',font:'IM+Fell+English:ital@0;1'},ukiyoe:{name:'Ukiyo-e',font:'Zen+Old+Mincho:wght@400;500;600;700;900'},scroll:{name:'Scroll',font:'IM+Fell+English:ital@0;1'},lotus:{name:'Lotus & peach',font:'Cormorant+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500'},river:{name:'Perfume River'}};
const LOOK_DEFAULT='leather';
const lookOf=()=>LOOKS[prefs.look]?prefs.look:LOOK_DEFAULT;
const LOOK_BLURB={classic:'Library green',leather:'Navy leather, gilt',ukiyoe:'Washi and indigo',scroll:'Parchment, curled edges',lotus:'Peach leather, lotus paper',river:'Huế, waves and a tower'};
// Settings → Look cards: one radio per Look; the grid's .n is night, so each card draws its Look in the mode on screen
function markLookCards(look){
  const g=document.getElementById('sLook');if(!g) return;
  $('#lookV').textContent=LOOKS[look].name;
  const dt=document.documentElement.dataset.theme;
  g.classList.toggle('n',dt==='dark'||(dt!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches));
  g.querySelectorAll('.lk').forEach(b=>{const on=b.dataset.look===look;b.setAttribute('aria-checked',on);b.tabIndex=on?0:-1;});
}
function applyLook(){
  const look=lookOf(),root=document.documentElement,f=LOOKS[look].font;
  if(look==='classic') root.removeAttribute('data-look'); else root.setAttribute('data-look',look);
  if(f&&!document.querySelector(`link[data-look-font="${f}"]`)){
    const l=document.createElement('link');l.rel='stylesheet';l.dataset.lookFont=f;l.href=`https://fonts.googleapis.com/css2?family=${f}&display=swap`;document.head.append(l);
  }
  markLookCards(look);
  // the browser's bar takes the Look's chrome (the bands at the top), in the mode on screen; Classic keeps index.html's
  const chrome=look==='classic'?'':getComputedStyle(root).getPropertyValue('--chrome').trim();
  for(const [m,c] of THEME_COLORS) m.content=chrome||c;
}
const THEME_COLORS=[...document.querySelectorAll('meta[name="theme-color"]')].map(m=>[m,m.content]);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyLook);
function applyPrefs(){
  document.documentElement.style.setProperty('--fs',SIZES[prefs.size]);
  if(prefs.theme==='auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme',prefs.theme);
  applyLook();
  document.querySelectorAll('#segFmt button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.fmt===prefs.fmt));
  document.querySelectorAll('#segGroup button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.g===(prefs.view==='grid'?'shelf':prefs.group))); // Grid is always by shelf
  document.querySelectorAll('#segView button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===prefs.view));
  document.querySelectorAll('#nbGroup button,#drGroup button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.hg===(prefs.hlGroup==='color'?'color':'off')));
}
applyPrefs();
function metaFor(doc,st){
  return {id:doc.id,title:doc.title,author:doc.author||'',written:doc.written||'',writtenSort:doc.writtenSort||'',source:doc.source||'',added:doc.added,
    color:doc.color,shelf:st.shelf||'',score:st.score||0,words:doc.words,secs:doc.sections.length,opened:st.opened||0,progress:st.finished?1:Math.min(1,st.maxP||0),finished:!!st.finished,hl:(st.hl||[]).length,bm:bmLive(doc,st.bm).length,...(doc.slim?{slim:doc.slim.at}:{})};
}
// The one place bookmark counts come from: a book's bookmarks whose place is still in it, a text block or, in a pictures-only
// book, a page. The shelf entry (meta.bm), the Export checklist, the Notebook's entries and the reader's list all hold these.
const bmLive=(doc,bm)=>{const ids=new Set(),pages=isPages(doc);(doc.blocks||[]).forEach(b=>{if(b.text!==undefined||(pages&&b.t==='img')) ids.add(b.id);});(doc.notes||[]).forEach(n=>ids.add(n.id));return (bm||[]).filter(b=>b&&b.pid&&ids.has(b.pid));};
// A meta from before bookmarks has no bm: read that book's state once, count, and write the meta back, so each book pays once.
// Called before anything that finds books by m.hl>0||m.bm>0 (the Notebook, the export and its checklist).
let bmCounting=null;
function bmCounts(){
  const old=META.filter(m=>m.bm===undefined&&!(DOC&&DOC.id===m.id));
  if(!old.length) return bmCounting||Promise.resolve();
  return bmCounting=(bmCounting||Promise.resolve()).then(()=>bookPool(old.filter(m=>m.bm===undefined),async m=>{
    const s=await DB.get('state:'+m.id),l=(s||{}).bm||[],d=l.length?await DB.get('doc:'+m.id,{keep:false}):null;m.bm=d?bmLive(d,l).length:l.length;await DB.put('meta:'+m.id,m);}));
}
// Reading many books: BOOK_PAR at a time, fn keeping only what it needs of each. A manga chapter is several MB of pictures, and
// reading every marked one at once ran the iPhone out of memory (2027-01-01). → the results in the list's order; a book that
// can't be read is undefined.
const BOOK_PAR=3;
async function bookPool(list,fn,par=BOOK_PAR){
  const out=new Array(list.length);let i=0;
  await Promise.all(Array.from({length:Math.min(par,list.length)},async()=>{while(i<list.length){const k=i++;try{out[k]=await fn(list[k]);}catch(e){console.warn('Reading a book',e);}}}));
  return out;
}
const hasMarks=m=>m.hl>0||m.bm>0;
async function saveMeta(){ if(!DOC) return; const m=metaFor(DOC,{...ST,hl:HL}); META=META.filter(x=>x.id!==m.id).concat(m); await DB.put('meta:'+m.id,m); }

/* A book's marks (highlights ST.hl, bookmarks ST.bm) are stored one entry each (store.js, markBatch): a save never writes
   a list, so one device's save can't erase another device's marks, and no write reads first. The open book keeps MARKED,
   each list as it last went to (or came from) the store, id → JSON; syncMarks sends the difference between that and
   HL / ST.bm, entry by entry in one write, then updates MARKED. Every change to the open book's marks goes through
   saveState (commit and the bookmark functions call it), which runs syncMarks at once, never debounced. The store's own
   snapshots (onRemoteState) bring in other devices' marks; they are the truth, so there is nothing to merge. */
const markMap=l=>new Map((l||[]).map(m=>[m.id,JSON.stringify(m)]));
let MARKED={hl:new Map(),bm:new Map(),pc:new Map()};
let sendSeq=0;           // counts the syncs that sent something: a remote state read before a later send is stale
const GONE=new Set();    // highlights removed on another device while open in the note box or toolbar: not written back
// the store's calls for the difference between a list and the ids and JSON it was read as → {sets, dels}
function markDiff(was,list){
  const sets=[],seen=new Set();
  for(const m of list||[]){seen.add(m.id);if(was.get(m.id)!==JSON.stringify(m)) sets.push(m);}
  return {sets,dels:[...was.keys()].filter(i=>!seen.has(i))};
}
const markOps=(kind,{sets,dels})=>[...sets.map(m=>({kind,set:m})),...dels.map(i=>({kind,del:i}))];
function syncMarks(){
  if(!DOC||!ST||!DB) return;
  const ops=[];
  for(const [kind,all] of [['hl',HL],['bm',ST.bm||[]],['pc',ST.pc||[]]]){
    const list=kind==='hl'?all.filter(m=>!GONE.has(m.id)):all,d=markDiff(MARKED[kind],list);
    if(d.sets.length||d.dels.length){ops.push(...markOps(kind,d));MARKED[kind]=markMap(list);}
  }
  if(ops.length){sendSeq++;DB.markBatch(DOC.id,ops);}
}
// The same for a book that isn't open: its state was read as `before` (marksSnap), edited, and is now `st`. One write.
const marksSnap=st=>({hl:markMap(st.hl),bm:markMap(st.bm),pc:markMap(st.pc)});
async function pushMarks(id,st,before){
  const ops=[...markOps('hl',markDiff(before.hl,st.hl)),...markOps('bm',markDiff(before.bm,st.bm)),...markOps('pc',markDiff(before.pc,st.pc))];
  if(ops.length) await DB.markBatch(id,ops);
}
// The plain fields the open book has changed since they were last sent (or read): only these go out, so a device that
// only scrolled never writes over another's finished, and a device that didn't touch the furthest point never sends it.
const PLAINF=['pos','pg','maxP','readMs','done','finished','shelf','score','opened'];
let SENT={};
let serverSeen=true; // false from opening a book the cache didn't hold until a server snapshot arrives: nothing of the blank start is sent
const fieldsOf=st=>Object.fromEntries(PLAINF.filter(k=>st[k]!==undefined).map(k=>[k,JSON.stringify(st[k])]));
function changedFields(){
  const now=fieldsOf(ST),out={};
  for(const k of PLAINF) if(now[k]!==undefined&&now[k]!==SENT[k]){out[k]=JSON.parse(now[k]);SENT[k]=now[k];}
  return out;
}
// A snapshot's plain fields. A field this device hasn't changed (its value still is what it last sent or read) takes the
// snapshot's, so a slow first read doesn't leave the place set back; one it has changed keeps its change, except that the
// furthest point is the larger of the two, the reading time the snapshot's plus what this device added, and the checkpoints
// the union. finished, shelf and opened changed here stay: the later write.
function adoptFields(st){
  for(const k of ['maxP','readMs','finished','done']){
    if(st[k]===undefined) continue;
    const rs=JSON.stringify(st[k]);
    if(rs===SENT[k]) continue;
    if(ST[k]===undefined||JSON.stringify(ST[k])===SENT[k]){ST[k]=JSON.parse(rs);SENT[k]=rs;}
    else if(k==='maxP'){ST.maxP=Math.max(ST.maxP||0,st.maxP);SENT.maxP=rs;}
    else if(k==='readMs'){ST.readMs=st.readMs+Math.max(0,(ST.readMs||0)-(JSON.parse(SENT.readMs||'0')));SENT.readMs=rs;}
    else if(k==='done'){ST.done=[...new Set([...(ST.done||[]),...st.done])];SENT.done=rs;}
  }
}
// Marks go out now; the plain fields, the book's own, after 500 ms (the store coalesces them again). Both, without a
// meta write: for a book that is leaving.
function saveFields(){
  if(!DOC||!ST||!DB) return;
  syncMarks();
  if(!serverSeen) return;
  const f=changedFields();
  if(Object.keys(f).length) return DB.putFields(DOC.id,f);
}
let stT;function saveState(now){
  clearTimeout(stT);syncMarks();
  const id=DOC&&DOC.id,f=()=>{if(!DOC||DOC.id!==id)return;const p=saveFields();return Promise.all([p,saveMeta()]);};
  if(now) return f(); stT=setTimeout(f,500);
}
// The open book's state, watched: another device's marks arrive while the book is open. onRemoteState runs for each
// snapshot after the first (openBook takes that one as the state it opens with).
let stWatch=null,openTok=0;
function closeStateWatch(){if(stWatch){stWatch.close();stWatch=null;}remotePending=null;GONE.clear();}
let remotePending=null; // {id, st, info, seq}: a snapshot held back while a selection is being made
const inText=n=>$('#col').contains(n)||$('#pager').contains(n); // the column, or a text page in page view
function selecting(){
  if(!$('#tool').classList.contains('hidden')) return true;
  const sel=getSelection();return !!(sel&&!sel.isCollapsed&&sel.rangeCount&&inText(sel.anchorNode));
}
// When the selection ends: the held snapshot, unless this device has sent something since it was read (then it is stale;
// the cloud's next snapshot includes that send; local mode has no echo, so read the record again).
function applyHeld(){
  const p=remotePending;remotePending=null;if(!p||!DOC||DOC.id!==p.id) return;
  if(p.seq===sendSeq) onRemoteState(p.id,p.st,p.info);
  else if(DB.kind==='local'){const id=p.id;DB.get('state:'+id).then(s=>s&&onRemoteState(id,s)).catch(()=>{});}
}
// A highlight that was open in the note box or toolbar when another device removed it: dropped once that closes
function dropGone(){
  if(!GONE.size||!DOC) return;
  const drop=HL.filter(h=>GONE.has(h.id)&&h!==noteTarget&&h!==editing);
  if(!drop.length) return;
  drop.forEach(h=>GONE.delete(h.id));
  HL=HL.filter(h=>!drop.includes(h));ST.hl=HL;
  rerender(drop.flatMap(h=>h.segs.map(g=>g.pid)));updateCount();bmRefresh();
}
function onRemoteState(id,st,info){
  if(!DOC||DOC.id!==id||!st) return;
  if(info&&!info.fromCache) serverSeen=true;
  syncMarks(); // what this device changed and hasn't sent goes first; the snapshot after it includes it
  if(selecting()){remotePending={id,st,info,seq:sendSeq};return;} // a selection is being made: the page isn't redrawn under it
  remotePending=null;
  adoptFields(st);
  const dirty=new Set();let changed=false,bmChanged=false;
  // highlights: keep this device's objects (the note box and the toolbar hold them), updated in place
  const remote=new Map((st.hl||[]).map(h=>[h.id,h])),next=[];
  for(const c of HL){
    const r=remote.get(c.id),busy=c===noteTarget||c===editing;
    if(!r){
      if(busy){ // removed elsewhere while being edited: kept on screen until it closes, never written back
        if(!GONE.has(c.id)){GONE.add(c.id);MARKED.hl.delete(c.id);if(c===noteTarget) toast('That highlight was removed on another device. Your note stays open but won’t be saved.');}
        next.push(c);continue;
      }
      c.segs.forEach(g=>dirty.add(g.pid));MARKED.hl.delete(c.id);changed=true;continue;
    }
    remote.delete(c.id);GONE.delete(c.id);
    if(JSON.stringify(r)!==JSON.stringify(c)){
      c.segs.forEach(g=>dirty.add(g.pid));
      const was=JSON.parse(MARKED.hl.get(c.id)||'{}'),note=c.note,mineNote=busy&&c.note!==was.note; // a note being written here is kept
      Object.keys(c).forEach(k=>delete c[k]);Object.assign(c,JSON.parse(JSON.stringify(r)));
      if(mineNote) c.note=note;
      c.segs.forEach(g=>dirty.add(g.pid));changed=true;
    }
    MARKED.hl.set(c.id,JSON.stringify(r));
    next.push(c);
  }
  for(const r of remote.values()){const h=JSON.parse(JSON.stringify(r));next.push(h);MARKED.hl.set(h.id,JSON.stringify(h));h.segs.forEach(g=>dirty.add(g.pid));changed=true;}
  if(changed) HL=next;
  // bookmarks: plain entries, replaced as a list
  const bms=(st.bm||[]).map(b=>JSON.parse(JSON.stringify(b)));
  if(JSON.stringify(bms)!==JSON.stringify(ST.bm||[])){ST.bm=bms;bmChanged=true;}
  MARKED.bm=markMap(ST.bm);
  // added pictures: entries replaced as a list; the page is drawn again at the same place
  const pcs=JSON.parse(JSON.stringify(st.pc||[])),pcKey=l=>(l||[]).map(p=>p.id+'@'+p.pid).sort().join(),pcChanged=pcKey(pcs)!==pcKey(ST.pc);
  ST.pc=pcs;
  MARKED.pc=markMap(ST.pc);
  if(!changed&&!bmChanged&&!pcChanged) return;
  ST.hl=HL;
  if(pcChanged) redrawPics();
  if(changed){rerender([...dirty]);updateCount();}
  bmRefresh();
  const m=META.find(x=>x.id===id);if(m&&(m.hl!==HL.length||m.bm!==bmLive(DOC,ST.bm).length)) saveMeta();
}

/* ================= views ================= */
function show(view){
  if(view!=='study') syFlush(); // leaving Study writes the day's count (see syLog)
  $('#signin').classList.toggle('hidden',view!=='signin');
  $('#shelf').classList.toggle('hidden',view!=='shelf');if(view==='shelf') rowsToPlace(); // a hidden row loses its place
  $('#notebook').classList.toggle('hidden',view!=='notebook');
  $('#anime').classList.toggle('hidden',view!=='anime');
  $('#study').classList.toggle('hidden',view!=='study');
  ['#bar','#rail','#reader'].forEach(s=>$(s).classList.toggle('hidden',view!=='reader'));
  if(view!=='reader') document.body.classList.remove('pgon','pgbars'); // the pager belongs to the reader
  hideTool();closeDrawers();
  if(view!=='shelf'){endPick(true);binMenuClose();} // select mode and the bin's menu end with the shelf
}
// Addresses: the root for the shelf, ?shelf=<id> for one shelf alone, ?book=<id> while reading (ids are base-36 or
// 's'+base-36, encoded anyway). Opening a book pushes its address, so the browser's Back and Forward move between the
// shelf and a book (popstate, below); a book pushed from the shelf is marked, and the reader's own back button then
// steps Back instead of piling up entries. keepUrl: the address already says where we are (popstate).
let shelfOnly=null; // the id of the shelf shown alone (?shelf=), else null
let shelfBack=null; // {id, y}: the shelf page's scroll when a book was opened from it, put back by goShelf
const appUrl=(k,id)=>location.pathname+(k?'?'+k+'='+encodeURIComponent(id):'');
const shelfUrl=()=>appUrl(shelfOnly&&'shelf',shelfOnly);
const fullUrl=(k,id)=>location.origin+appUrl(k,id);
async function goShelf(keepUrl){
  saveCards(); // an open note box or word card is saved, as by a tap outside
  if(DOC){keepPos();await saveState(true);}
  resetFind();
  if(cpObs) cpObs.disconnect();closeStateWatch();DOC=null;ST=null;HL=[];show('shelf');ls.set('last',null);renderShelf();
  const sb=shelfBack;shelfBack=null;window.scrollTo(0,sb&&shelfOnly&&sb.id===shelfOnly?sb.y:0); // back from a book to a shelf page: where it was left
  if(keepUrl!==true) history.replaceState(null,'',shelfUrl());
}
$('#bHome').onclick=()=>{if(history.state&&history.state.own==='shelf-book') history.back(); else goShelf();};

/* ================= shelf ================= */
// Category shelves (Arrange by Shelf), one per book. The list ([{id, name}] in order) is settings:app's `shelves`; until
// it's first changed, the starting six. A book's shelf id is in its reading state (state:, small and coalesced) and shelf
// entry; none, or a deleted shelf's: Unsorted ('').
const SHELVES=['Travel','Adventure','History','Finance','Fantasy','Philosophy'].map(name=>({id:name.toLowerCase(),name}));
const shelves=()=>Array.isArray(SETTINGS.shelves)?SETTINGS.shelves:SHELVES;
const shelfOf=m=>m.shelf&&shelves().some(s=>s.id===m.shelf)?m.shelf:'';
const shelfName=id=>(shelves().find(s=>s.id===id)||{name:'Unsorted'}).name;
const shelfIdx=m=>{const i=shelves().findIndex(s=>s.id===shelfOf(m));return i<0?shelves().length:i;};
// Arranged by title: shelved under the first letter, ignoring a leading "The", "A" or "An" and accents; the rest under "#".
const sortTitle=m=>nbFold(m.title).replace(/^(the|an?)\s+/,'');
function groupKey(m){
  if(prefs.group==='title'){const c=sortTitle(m)[0]||'';return /[a-z]/.test(c)?{k:c,label:c.toUpperCase()}:{k:'~',label:'#'};}
  if(prefs.group==='score'){const s=m.score||0;return {k:s,label:s?(s>5?`${s} · All-time favourite`:scoreText(s)):'Not scored'};} // 7 first, Not scored last
  if(prefs.group==='added') return {k:new Date(m.added).getFullYear()*100+new Date(m.added).getMonth(),label:fmtMonth(m.added)};
  if(prefs.group==='written') return m.writtenSort?{k:+m.writtenSort.slice(0,4),label:m.writtenSort.slice(0,4)}:{k:-1,label:'Undated'};
  return m.author?{k:m.author.toLowerCase(),label:m.author}:{k:'￿',label:'Unknown author'};
}
// A text's length, compact: "40 words", "4.2k words", "200k words". '' when unknown (older shelf entries have no count).
const fmtWords=w=>!(w>0)?'':w<1000?`${w} word${w===1?'':'s'}`:`${w<9950?(w/1000).toFixed(1).replace(/\.0$/,''):Math.round(w/1000)}k words`;
// Score and size (Nhat, 2026-12-08; Juice's design is design/juice/scores-sizes.html). A score is 1 to 5 stars, set in Book
// details and kept as `score` in the book's reading state and shelf entry, as `shelf` is; 0 or none is "not scored". A size
// is worked out from the word count at 230 words a minute (minsOf, so it agrees with the "N min" shown): under 15 minutes
// Short, 15 to 44 Medium, 45 minutes to 3 hours Long, over 3 hours Book; none when the length is unknown.
const STAR='<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26"/></svg>';
const HEART='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.2C5.2 16.8 1.6 12.8 1.6 8.7 1.6 5.8 3.8 3.6 6.6 3.6c2.2 0 4.1 1.2 5.4 3.1 1.3-1.9 3.2-3.1 5.4-3.1 2.8 0 5 2.2 5 5.1 0 4.1-3.6 8.1-10.4 12.5z"/></svg>';
// Scores run 1 to 7 (Nhat, 2026-12-10): 1 to 5 stars, 5 is great; 6 and 7 are all-time favourites, five stars plus one or
// two hearts. The marks shown are the ones the score earns: a 5 has five stars and no empty hearts.
const starsHTML=(n,cls)=>`<span class="${cls}" aria-hidden="true">`+[1,2,3,4,5].map(i=>`<i class="${i<=n?'on':'off'}">${STAR}</i>`).join('')+[6,7].filter(i=>i<=n).map(()=>`<i class="on h">${HEART}</i>`).join('')+'</span>';
const scoreText=n=>n>5?`${n}, all-time favourite`:`${n} star${n===1?'':'s'}`;
const scoreLabel=n=>n===5?'5 stars, great':scoreText(n);
const scoreMeaning=n=>n===5?'Great':n>5?'All-time favourite':'';
const scorePickHTML=n=>[1,2,3,4,5,6,7].map(i=>`<button type="button" class="sc-star${i>5?' sc-heart':''}${i===6?' gap':''}${i<=n?' on':''}" data-score="${i}" role="radio" aria-checked="${i===n}" aria-label="${scoreLabel(i)}">${i>5?HEART:STAR}</button>`).join('');
const shScoreAria=s=>s.score?`, ${scoreText(s.score)}`:'';
const sizeOf=w=>{if(!(w>0)) return null;const mins=minsOf(w);return {mins,name:mins<15?'Short':mins<45?'Medium':mins<=180?'Long':'Book'};};
const fmtMins=m=>m<60?`${m} min`:`${Math.floor(m/60)}h${m%60?` ${m%60}m`:''}`;
// The chips under the search box (Short, Medium, Long, Book, ★4+) filter what the shelf shows: sizes are alternatives,
// ★4+ and the search narrow further. Held until the page reloads, as the search box is: not in prefs, so a book never
// stays hidden by a filter forgotten on another visit.
const QF={sizes:new Set(),star4:false};
const qfOn=()=>QF.sizes.size>0||QF.star4;
const qfPass=m=>{if(QF.sizes.size){const z=sizeOf(m.words);if(!z||!QF.sizes.has(z.name)) return false;}return !QF.star4||(m.score||0)>=4;};
const qfList=l=>qfOn()?l.filter(qfPass):l;
// The page block's thickness in px, on a log scale: ~4 at 200 words, ~30 at 150k, clamped to 3–32. Unknown → 3.
const pagesPx=w=>w>0?Math.round(Math.min(32,Math.max(3,9.04*Math.log10(w)-16.8))):3;
// A Kindle notebook (your highlights, not the book) gets a ruled-paper cover. Its id is 'k' + one hash (see readFile);
// every other id is two hashes, so in practice longer than 8 characters.
const isKindleId=id=>/^k[0-9a-z]{1,7}$/.test(id);
function bookHTML(m){
  const [bc,bt]=cover(m.id), h=186+parseInt(hash(m.id+'h'),36)%34, nb=isKindleId(m.id);
  const pct=Math.round(m.progress*100), yr=m.writtenSort?m.writtenSort.slice(0,4):'', len=fmtWords(m.words), z=sizeOf(m.words), sc=m.score||0;
  return `<div class="book" style="--pg:${pagesPx(m.words)}px">
    <button class="cover${nb?' nb':''}" data-open="${m.id}" style="--bc:${bc};--bt:${bt};--h:${h}px" aria-label="${esc(m.title)}${m.author?' by '+esc(m.author):''}${nb?', Kindle notebook':''}${len?`, ${m.words.toLocaleString()} word${m.words===1?'':'s'}`:''}${z?', '+z.name:''}${sc?', '+scoreText(sc):''}, ${m.finished?'finished':pct+'% read'}">
      <span class="c-t">${esc(m.title)}</span>${m.author?`<span class="c-a">${esc(m.author)}</span>`:''}${sc?starsHTML(sc,'c-s'):''}${m.finished?'<span class="c-done">✓ Finished</span>':''}${z?`<span class="c-z">${z.name}</span>`:''}${len?`<span class="c-l">${len}</span>`:''}
      <span class="c-f"><span>${yr}</span><span>${m.hl+(m.bm||0)?`✎ ${m.hl+(m.bm||0)}`:''}${pct&&!m.finished?` · ${pct}%`:''}</span></span>
      <span class="c-p"><i style="width:${pct}%"></i></span></button><span class="pages" aria-hidden="true"></span>
    <button class="c-more" data-edit="${m.id}" aria-label="Details for ${esc(m.title)}">⋯</button></div>`;
}
// A shelf draws only the covers near its left edge, and the List view its first LZ_ROWS rows; the rest (kept in LZ, by the box's data-lz) is
// added as you scroll to it (Nhat, 2027-01-02: "try lazy loading for all book items and shelves"). The covers are plain CSS, so what this saves
// is elements: a library of a thousand chapters had some fifteen thousand of them on the main page.
const LZ=[],LZ_ROWS=60,lzN=()=>Math.max(24,Math.ceil(innerWidth/130)+6);
function lazyHTML(l,html,n){const k=l.length>n+4?n:l.length;if(k===l.length) return {html:l.map(html).join(''),at:''};LZ.push({l:l.slice(k),html});return {html:l.slice(0,k).map(html).join(''),at:` data-lz="${LZ.length-1}"`};}
const booksDiv=(l,at='',min=0)=>{const z=lazyHTML(l,bookHTML,Math.max(min,lzN()));return `<div class="books"${z.at}${at}>${z.html}</div>`;};
function lzFill(box,n){
  const z=LZ[box.dataset.lz];if(!z) return false;
  box.insertAdjacentHTML('beforeend',z.l.splice(0,n).map(z.html).join(''));if(!z.l.length) box.removeAttribute('data-lz');
  markDl();if(PICK) markPicks();return !!z.l.length;
}
const lzRest=sec=>[...sec.querySelectorAll('[data-lz]')].flatMap(b=>LZ[b.dataset.lz].l); // the books of a section not drawn yet
function lzSide(box,x=box.scrollLeft){while(box.dataset.lz!==undefined&&x+box.clientWidth*2>box.scrollWidth) if(!lzFill(box,lzN())) break;}
function lzDown(y=scrollY){const t=document.querySelector('#shelfBody tbody[data-lz]');if(t&&onShelf()) while(t.dataset.lz!==undefined&&t.getBoundingClientRect().bottom+scrollY<y+innerHeight*2) if(!lzFill(t,LZ_ROWS)) break;}
$('#shelfBody').addEventListener('scroll',e=>{if(e.target.matches&&e.target.matches('.books[data-lz]')) lzSide(e.target);},{capture:true,passive:true});
addEventListener('scroll',()=>lzDown(),{passive:true});
function renderShelf(){
  LZ.length=0;
  renderPlateFoot();
  const all=META;
  const shown=shelfOnly&&shelves().some(x=>x.id===shelfOnly)?all.filter(m=>shelfOf(m)===shelfOnly):all; // a shelf shown alone counts its own books
  const hl=shown.reduce((a,m)=>a+m.hl,0), fin=shown.filter(m=>m.finished).length;
  const so=shelfOnly&&shelves().find(x=>x.id===shelfOnly); // a shelf's own page: the hero is that shelf
  // A shelf's own page: its name is a button that opens the shelf dialog (the board's name does the same); the icon is CSS.
  if(so) $('#shH1').innerHTML=`<button type="button" class="sh-title" data-shelf-edit="${esc(so.id)}" aria-label="${esc(so.name)}${shScoreAria(so)}: rename, copy link or delete">${esc(so.name)}</button>`;
  else $('#shH1').textContent='Your shelf';
  if(!$('#shelf').classList.contains('hidden')) document.title=so?so.name+' · own-shelf':'own-shelf';
  $('#stats').innerHTML=so?`<b>${plural(shown.length,'book')}</b> · <b>${fin}</b> finished`:all.length?`<b>${shown.length}</b> ${shown.length===1?'text':'texts'} · <b>${hl}</b> highlights · <b>${fin}</b> finished`:'Nothing here yet';
  const cont=goOn([...all].filter(m=>!m.finished&&m.progress>0.01).sort((a,b)=>b.opened-a.opened)[0]);
  const cpc=cont?Math.round(cont.progress*100):0,cmin=cont&&cont.words?Math.max(1,Math.round(cont.words*(1-cont.progress)/230)):0;
  $('#contWrap').innerHTML=cont?`<button type="button" class="cont" data-open="${esc(cont.id)}" aria-label="Continue reading ${esc(cont.title)}, ${cpc?cpc+'% read':'unread'}${cmin?`, about ${cmin} min left`:''}"><i style="background:${cover(cont.id)[0]}"></i><small>Continue</small><b>${esc(cont.title)}</b><span>${cpc?`${cpc}%${cmin?`<em> · ${fmtMins(cmin)} left</em>`:''}`:cmin?fmtMins(cmin):''}</span></button>`:'';
  const body=$('#shelfBody'),q=!!$('#q').value.trim();
  $('#shTools').classList.toggle('hidden',!dragOn()||q); // New shelf, Collapse all: not while searching
  $('#shNewest').classList.toggle('hidden',!dragOn()||q||newestFirst().every((s,i)=>s===shelves()[i])); // nothing to do when they already are
  $('#foldAll').classList.toggle('hidden',prefs.view==='grid'); // Grid has nothing to collapse
  $('#qf').classList.toggle('hidden',!all.length||(!!shelfOnly&&!q)); // the filter chips: not on a shelf's own page unless searching
  document.querySelectorAll('#qf [data-qf]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.qf==='star4'?QF.star4:QF.sizes.has(b.dataset.qf)));
  {const rw=$('#recentWrap');if(rw) try{rw.innerHTML=!so&&all.length&&!q?recentMainHTML(all):'';}catch(err){rw.innerHTML='';console.warn('Recent',err);}} // never in the way of the shelves (2026-12-23: a v77 phone didn't load)
  $('#contWrap').classList.toggle('hidden',q||!!so); // a shelf's page has its own Continue, first thing under its name
  $('.sh-hero').classList.toggle('hidden',q);$('#shelf').classList.toggle('so-page',!!so); // searching: the results start right under the search box and its chips
  $('#ctrl').classList.toggle('hidden',!all.length||q); // while searching, the results come right after the stats
  if(!all.length){
    body.innerHTML=`<div class="empty-shelf"><img src="icons/mark.svg" alt=""><h2>An empty shelf, for now.</h2><p>Add a PDF, a text file, or paste any article. It lands here as a book you can read, highlight and come back to.</p><button class="btn sea" data-add>Add your first text</button></div>`;
    return;
  }
  if(q){libRender();return;} // one list of results in every view (see search the library)
  let list=META;
  if(shelfOnly&&!shelves().some(x=>x.id===shelfOnly)){shelfOnly=null;history.replaceState(null,'',shelfUrl());} // its shelf was deleted
  if(shelfOnly){$('#ctrl').classList.add('hidden');body.innerHTML=shelfOnlyHTML(list);return;}
  list=qfList(list);
  if(qfOn()&&!list.length){body.innerHTML='<div class="empty">No books match those filters.<br><button class="btn ghost" data-qf-clear>Clear filters</button></div>';return;}
  if(prefs.view==='list'){
    const cols=[['title','Title'],['author','Author'],['shelf','Shelf'],['written','Written'],['words','Length'],['added','Added'],['progress','Progress'],['hl','Highlights'],['score','Score']];
    const val=(m,c)=>c==='written'?(m.writtenSort||''):c==='title'?sortTitle(m):c==='author'?(m.author||'￿').toLowerCase():c==='words'?(m.words||0):c==='shelf'?shelfIdx(m):c==='score'?(m.score||(prefs.dir>0?9:0)):m[c]; // a book with no score stays last either way
    // by shelf: in shelf order, Unsorted last, each shelf in its reading order (shelfBooks)
    const rank=prefs.sort==='shelf'?new Map(['',...shelves().map(s=>s.id)].flatMap(id=>shelfBooks(id,list).map((m,i)=>[m.id,i]))):null;
    const rows=[...list].sort((a,b)=>{const A=val(a,prefs.sort),B=val(b,prefs.sort);return (A<B?-1:A>B?1:0)*prefs.dir||(rank?rank.get(a.id)-rank.get(b.id):0);});
    const z=lazyHTML(rows,m=>`<tr data-open="${m.id}" tabindex="0"><td><span class="tt">${isKindleId(m.id)?'<i class="nb"></i>':`<i style="background:${cover(m.id)[0]}"></i>`}${esc(m.title)}</span><span class="tt-a">${esc(m.author)}</span></td><td class="mut c-author">${esc(m.author||'—')}</td><td class="mut c-shelf">${esc(shelfName(shelfOf(m)))}</td><td class="mut c-written">${esc(m.written||'—')}</td><td class="mut c-words">${fmtWords(m.words)||'—'}</td><td class="mut c-added">${fmtDay(m.added)}</td><td>${m.finished?'Finished':`<span class="pbar"><i style="width:${Math.round(m.progress*100)}%"></i></span>${Math.round(m.progress*100)}%`}</td><td class="mut c-hl">${m.hl}</td><td class="c-score"${m.score?` aria-label="${scoreText(m.score)}"`:''}>${m.score?starsHTML(m.score,'c-s'):'<span class="mut">—</span>'}</td></tr>`,LZ_ROWS);
    body.innerHTML=`<table class="tbl${prefs.sort==='shelf'?' by-shelf':''}"><thead><tr>${cols.map(([c,l])=>`<th class="c-${c}"><button data-sort="${c}" aria-sort="${prefs.sort===c?(prefs.dir>0?'ascending':'descending'):'none'}">${l}${prefs.sort===c?(prefs.dir>0?' ↑':' ↓'):''}</button></th>`).join('')}</tr></thead><tbody${z.at}>${z.html}</tbody></table>`;
    return;
  }
  if(prefs.view==='grid'){
    // the tray keeps its sideways scroll, so the next book is where the moved one was
    const x=body.querySelector('.g-tray .books')?.scrollLeft||0;
    body.innerHTML=gridHTML(list);const row=body.querySelector('.g-tray .books');if(row&&x){lzSide(row,x);row.scrollLeft=x;}return;
  }
  if(prefs.group==='shelf'){
    body.innerHTML=shelfRows(list);rowsToPlace();const rs=[...body.querySelectorAll('.shelf-row')];
    $('#foldAll').textContent=rs.length&&rs.every(r=>r.classList.contains('shut'))?'Expand all':'Collapse all';return;
  }
  const groups=new Map();
  list.forEach(m=>{const g=groupKey(m);if(!groups.has(g.label))groups.set(g.label,{k:g.k,items:[]});groups.get(g.label).items.push(m);});
  const ord=[...groups.entries()].sort((a,b)=>{const A=a[1].k,B=b[1].k;if(prefs.group==='author'||prefs.group==='title') return A<B?-1:A>B?1:0; return B-A;});
  const inner=m=>prefs.group==='added'?-m.added:prefs.group==='written'?-(+(m.writtenSort||'0').replace(/-/g,'')):-(+(m.writtenSort||'0').replace(/-/g,''));
  body.innerHTML=ord.map(([label,g])=>`<section class="shelf-row"><h3 class="shelf-label">${esc(label)}<small>${g.items.length}</small></h3>${booksDiv(g.items.sort(prefs.group==='title'||prefs.group==='score'?(a,b)=>sortTitle(a).localeCompare(sortTitle(b)):(a,b)=>inner(a)-inner(b)))}<div class="plank"></div></section>`).join('');
}
// A shelf link (?shelf=): that shelf alone, with a way back to all shelves and a Contents | Grid | Covers switch
// (Contents: the shelf's books in reading order, see contentsHTML; Grid: a numbered tile per book, see cgHTML; Covers:
// its books as covers, in the Shelves layout whatever the view; nothing drags here). The switch is this device's
// (prefs.shelfPage); until it is set a shelf holding a series opens on Contents and any other on Covers. Its name opens
// the shelf dialog (rename, Contents, Copy link).
const SHELF_PAGES=[['contents','Contents'],['grid','Grid'],['recent','Recent'],['covers','Covers']];
const shelfPageMode=sh=>SHELF_PAGES.some(([k])=>k===prefs.shelfPage)?prefs.shelfPage:shelfParts(sh).some(p=>p.series)?'contents':'covers';
// A shelf's own score (1 to 7, the same marks as a book's), set on its page and saved at once; `score` is an optional field
// of the shelf's entry in settings:app, so a rename, a move, the Trash and a backup carry it with the entry.
const shelfScoreHTML=s=>`<div class="so-score"><div class="d-lab"><span class="so-sl" id="soScoreLb">Shelf score</span><span class="sc-mean${s.score?'':' none'}">${s.score?scoreMeaning(s.score):'Not scored'}</span></div><div class="sc-pick" id="soScore" role="radiogroup" aria-labelledby="soScoreLb" data-shelf="${esc(s.id)}"><span class="sc-stars">${scorePickHTML(s.score||0)}</span>${s.score?'<button type="button" class="sc-clear" data-score="0">Clear</button>':''}</div></div>`;
function setShelfScore(id,n){saveShelves(shelves().map(x=>{if(x.id!==id) return x;const {score,...r}=x;return n?{...r,score:n}:r;}));}
function shelfOnlyHTML(list){
  const s=shelves().find(x=>x.id===shelfOnly),q=$('#q').value.trim(),mode=shelfPageMode(s.id);
  const top=`<div class="so-top"><button class="btn ghost so-back" data-all-shelves>← All shelves</button><div class="seg so-seg" role="group" aria-label="Show this shelf as">`+
    SHELF_PAGES.map(([k,l])=>`<button data-so="${k}" aria-pressed="${k===mode}">${l}</button>`).join('')+`</div></div>`;
  const sc=shelfScoreHTML(s),head=shelfGoHTML(shelfState(s))+top+sc; // Continue, then the switch, then the score, the same on all four
  if(mode==='contents') return `<div class="ct-col">${head}${contentsHTML(s)}</div>`;
  if(mode==='grid') return `<div class="ct-col">${head}${cgHTML(s)}</div>`;
  if(mode==='recent') return `<div class="ct-col">${head}${recentHTML(s)}</div>`;
  const l=shelfBooks(shelfOnly,list);
  return head+`<section class="shelf-row so" data-shelf="${esc(s.id)}"><h3 class="shelf-label">`+
    `<button class="sl-name" data-shelf-edit="${esc(s.id)}" aria-label="${esc(s.name)}${shScoreAria(s)}: rename, copy link or delete">${esc(s.name)}</button>${s.score?starsHTML(s.score,'c-s sl-s'):''}${l.length?`<small>${l.length}</small>`:''}</h3>`+
    (l.length?booksDiv(l):`<div class="books"><p class="sl-hint">${q?`Nothing on this shelf matches “${esc(q)}”.`:'No books on this shelf yet.'}</p></div>`)+`<div class="plank"></div></section>`;
}
// What a shelf's Contents and Grid share: its parts in reading order, the book last opened on it, Continue's book (the
// book last opened if unfinished, else the next unfinished one after it in reading order, else the first) and titles
// shortened as Next and Previous shorten them (they keep their chapter number).
// A chapter read to its end but not finished (a skim: a finish takes real reading time) is left behind: Continue goes on to
// the next one of its series that is neither. At the end of the series, or for a book in none, the book itself.
const readOut=m=>m.finished||pcOf(m)>=100;
function goOn(m){
  const c=m&&!m.finished&&readOut(m)&&chapNum(m.title),sr=c&&seriesOf(m.id);if(!sr) return m;
  const by=new Map(META.map(x=>[x.id,x]));
  return sr.ids.slice(sr.pos).map(id=>by.get(id)).find(x=>x&&!readOut(x)&&chapNum(x.title)?.pre===c.pre)||m;
}
function shelfState(s){
  const parts=shelfParts(s.id),books=parts.flatMap(p=>p.books),fin=books.filter(m=>m.finished).length;
  const last=books.reduce((a,m)=>m.opened>(a?a.opened:0)?m:a,null);
  const pre=new Map();parts.forEach(p=>p.books.forEach(m=>pre.set(m.id,p.series?p.pre:'')));
  const short=m=>pre.get(m.id)?seqTitle(pre.get(m.id),m.title):m.title;
  let next=last&&!last.finished?goOn(last):null;
  if(!next&&fin<books.length) next=books.slice(books.indexOf(last)+1).find(m=>!m.finished)||books.find(m=>!m.finished);
  return {parts,books,fin,last,next,short};
}
const pcOf=m=>Math.round(m.progress*100);
const shelfGoHTML=({next,short})=>next?`<button class="btn ct-go" data-open="${esc(next.id)}" aria-label="Continue: ${esc(short(next))}"><b>Continue</b><span>${esc(short(next))}${next.progress>=.01&&!next.finished?` · ${pcOf(next)}%`:''}</span></button>`:'';
// A shelf's Contents (its name and "N books · M finished" are the page's hero): Continue, then each series as a heading
// ("k of N read") over its books in reading order; books in no series stay in their place with no heading. A row:
// title, reading time, ✓ or a percentage; the book last opened is marked. One list of plain buttons, so a hundred
// chapters cost nothing.
function contentsHTML(s){
  const ss=shelfState(s),{parts,books,last,short}=ss,pc=pcOf;
  const row=m=>{
    const st=m.finished?'finished':m.progress>=.01?pc(m)+'% read':'unread',mins=minsOf(m.words||0);
    return `<li><button class="ct-row${m===last?' last':''}${m.finished?' done':''}" data-open="${esc(m.id)}"${m===last?' aria-current="true"':''} aria-label="${esc(short(m))}, ${mins} min, ${st}${m===last?', last read':''}">`+
      `<span class="ct-t">${esc(short(m))}${m===last?'<small>Last read</small>':''}</span><span class="ct-m">${mins} min</span>`+
      `<span class="ct-s">${m.finished?'✓':m.progress>=.01?pc(m)+'%':''}</span></button></li>`;
  };
  const withSeries=parts.some(p=>p.series);
  return `<section class="ct" data-shelf="${esc(s.id)}">`+
    (books.length?'':`<p class="ct-sum">No books on this shelf yet.</p>`)+
    parts.map(p=>`<div class="ct-part${p.series?'':withSeries?' plain':''}">${p.series?`<h4 class="ct-h">${esc(p.series)}<small>${p.books.filter(m=>m.finished).length} of ${p.books.length} read</small></h4>`:''}<ol class="ct-list">${p.books.map(row).join('')}</ol></div>`).join('')+`</section>`;
}
// A shelf's Recent (Nhat, 2026-12-23: "a Recent tab/section to show most recently added/read items/chapters in a shelf (manga)"): Continue as on
// Contents, then "Read lately", its books by when each was last opened, and "Added lately", by when each came onto the app, RECENT_N each, newest
// first. A row is Contents' row (data-open, so a tap, Back's scroll and select mode work the same) with when (agoLabel) in place of the reading time.
const RECENT_N=10;
function recentHTML(s){
  const ss=shelfState(s),{books,last,short}=ss,now=Date.now();
  if(!books.length) return `<section class="ct rc" data-shelf="${esc(s.id)}"><p class="ct-sum">No books on this shelf yet.</p></section>`;
  const row=(m,t)=>{
    const st=m.finished?'finished':m.progress>=.01?pcOf(m)+'% read':'unread',w=agoLabel(t,now);
    return `<li><button class="ct-row${m===last?' last':''}${m.finished?' done':''}" data-open="${esc(m.id)}"${m===last?' aria-current="true"':''} aria-label="${esc(short(m))}, ${esc(w)}, ${st}">`+
      `<span class="ct-t">${esc(short(m))}</span><span class="ct-m">${esc(w)}</span><span class="ct-s">${m.finished?'✓':m.progress>=.01?pcOf(m)+'%':''}</span></button></li>`;
  };
  const part=(head,k,none)=>{const l=books.filter(m=>m[k]).sort((a,b)=>b[k]-a[k]).slice(0,RECENT_N);
    return `<div class="ct-part rc-${k}"><h4 class="ct-h">${head}</h4>${l.length?`<ol class="ct-list">${l.map(m=>row(m,m[k])).join('')}</ol>`:`<p class="ct-sum">${none}</p>`}</div>`;};
  return `<section class="ct rc" data-shelf="${esc(s.id)}">`+part('Read lately','opened','Nothing here opened yet.')+part('Added lately','added','')+`</section>`;
}
// The main page's Read lately (Nhat, 2026-12-23: "can we also include Recent section in the main page"; 2027-01-02: "remove added lately section on
// homepage. also only show 3 entries in read lately section, which we could keep short in height"): the books last opened across every shelf,
// RECENT_MAIN one-line rows, the shelf's name after a title that doesn't start with it. One row per novel or manga: a series (the chapters of a shelf
// that share a title before their number, as shelfParts groups them) shows only its newest chapter; a book in no series is a row of its own.
// A fold (details), shut or open per device (prefs.recentShut). Rows are data-open buttons, opened by #shelf's click handler.
const RECENT_MAIN=3;
function recentMainHTML(all){
  const now=Date.now(),seen=new Set(),l=[];
  const key=m=>{const sh=shelfOf(m),c=sh&&chapNum(m.title);return c?sh+'|'+c.pre:'b:'+m.id;};
  for(const m of all.filter(m=>m.opened).sort((a,b)=>b.opened-a.opened)){const y=key(m);if(seen.has(y)) continue;seen.add(y);l.push(m);if(l.length===RECENT_MAIN) break;}
  if(!l.length) return '';
  const row=m=>{const sh=shelfName(shelfOf(m)),w=agoLabel(m.opened,now),tag=String(m.title||'').toLowerCase().startsWith(sh.toLowerCase())?'':sh; // "Saga · 21. …" names its shelf already
    return `<li><button class="ct-row${m.finished?' done':''}" data-open="${esc(m.id)}" aria-label="${esc(m.title)}, ${esc(sh)}, ${esc(w)}${m.finished?', finished':m.progress>=.01?', '+pcOf(m)+'% read':''}">`+
      `<span class="ct-t">${esc(m.title)}${tag?`<small>${esc(tag)}</small>`:''}</span><span class="ct-m">${esc(w)}</span><span class="ct-s">${m.finished?'✓':m.progress>=.01?pcOf(m)+'%':''}</span></button></li>`;};
  return `<details class="rc-main"${prefs.recentShut?'':' open'}><summary>Read lately</summary><ol class="ct-list">${l.map(row).join('')}</ol></details>`;
}
$('#recentWrap')?.addEventListener('toggle',e=>{const d=e.target;if(!d.matches||!d.matches('.rc-main')) return;if(!!prefs.recentShut===!d.open) return;prefs.recentShut=!d.open;savePrefs();},true);
// A shelf's Grid, from Juice's design for a long series (Nhat, 2026-12-08: "a grid/cleaner view of all chapters in
// large/long shelf"): Continue as on Contents; "Chapters" ("Books" on a shelf with no series) with All N, Unread (hides
// the finished ones) and Last read (scrolls to that tile); a key of the three colours; then a tile per book in reading
// order: a series book by its chapter number, any other by its title, ✓ when finished, a percentage once started, – when
// unread, the book last opened outlined (its percentage over a small bar). On a shelf of several parts each series keeps
// its heading. The tiles are plain buttons with data-open, like Contents' rows, so a tap, Back's scroll and select mode
// work the same. The Unread chip holds until the app reloads (cgUnread).
let cgUnread=false;
function cgHTML(s){
  const st=shelfState(s),{parts,books,fin,last,short}=st;
  if(!books.length) return `<section class="cg" data-shelf="${esc(s.id)}"><p class="ct-sum">No books on this shelf yet.</p></section>`;
  const noun=parts.some(p=>p.series)?['Chapters','chapter']:['Books','book'];
  const tile=(m,num)=>{
    const begun=!m.finished&&m.progress>=.01,isLast=m===last,label=num&&chapNum(m.title)?String(chapNum(m.title).n):short(m);
    const state=m.finished?'finished':begun?pcOf(m)+'% read':'unread';
    return `<li${m.finished?' class="d"':''}><button class="cg-t ${isLast?'last':m.finished?'done':'new'}${begun&&!isLast?' begun':''}${label===short(m)?' word':''}" data-open="${esc(m.id)}"${isLast?' aria-current="true"':''} aria-label="${esc(short(m))}, ${state}${isLast?', last read':''}">`+
      `<span class="cg-n">${esc(label)}</span><span class="cg-s">${m.finished?'✓':begun?pcOf(m)+'%':'–'}</span>`+
      (isLast&&begun?`<span class="cg-bar"><i style="width:${pcOf(m)}%"></i></span>`:'')+`</button></li>`;
  };
  return `<section class="cg${cgUnread?' unread':''}" data-shelf="${esc(s.id)}">`+
    `<div class="cg-top"><h4 class="cg-title">${noun[0]}</h4><div class="cg-chips" role="group" aria-label="Show">`+
    `<button class="cg-chip" data-cg="all" aria-pressed="${!cgUnread}">All ${books.length}</button><button class="cg-chip" data-cg="unread" aria-pressed="${cgUnread}">Unread</button>`+
    (last?`<button class="cg-chip" data-cg-last>Last read</button>`:'')+`</div></div>`+
    `<p class="cg-key" aria-hidden="true"><span><i class="done"></i>Finished</span>${last?'<span><i class="last"></i>Last read</span>':''}<span><i class="new"></i>Unread</span></p>`+
    parts.map(p=>`<div class="cg-part">${parts.length>1&&p.series?`<h4 class="ct-h">${esc(p.series)}<small>${p.books.filter(m=>m.finished).length} of ${p.books.length} read</small></h4>`:''}<ol class="cg-grid">${p.books.map(m=>tile(m,!!p.series)).join('')}</ol></div>`).join('')+
    (fin===books.length?`<p class="cg-none">Every ${noun[1]} here is finished.</p>`:'')+`</section>`;
}
// the Unread chip, and Last read: All again, then the tile last read scrolled to the middle and focused
function cgShow(unread){
  cgUnread=unread;const g=$('#shelfBody .cg');if(!g) return;
  g.classList.toggle('unread',unread);g.querySelectorAll('[data-cg]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.cg==='unread')===unread)));
}
function cgToLast(){
  cgShow(false);const t=$('#shelfBody .cg-t.last');if(!t) return;
  t.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});t.focus({preventScroll:true});
}
// Open a shelf's page from the reader's top line or the shelf dialog: a new history entry, so Back returns
async function openContents(id){
  shelfOnly=id;shelfBack=null;await goShelf(true);history.pushState({},'',shelfUrl());
}
// Arranged by shelf: Unsorted first while it holds books (a new shelf's books are in view), then every shelf in order.
// A collapsed shelf is a slim strip, its name and count on a bare board, and still takes a dropped book. Searching
// shows one list of results instead (libRender).
// A series opens its row at the chapter to read next, the finished ones a swipe back. The place a row was scrolled to is
// kept (ROWX) while that chapter stays the same, as a render draws the row again.
const ROWX=new Map();
function rowAt(s,parts,l){
  if(!s.id||!parts.some(p=>p.series)) return [];
  const {last,next}=shelfState(s),m=last&&(next||last),i=m?l.indexOf(m):-1;
  return i>0&&parts.some(p=>p.series&&p.books.includes(m))?[` data-cur="${esc(m.id)}" data-ci="${i}"`,i+5]:[]; // drawn as far as that chapter and a few more
}
function rowsToPlace(){
  document.querySelectorAll('#shelfBody .books[data-cur]').forEach(b=>{
    if(!b.clientWidth) return; // not on screen: show() calls again
    const id=b.closest('[data-shelf]').dataset.shelf,cur=b.dataset.cur,i=+b.dataset.ci,was=ROWX.get(id);
    const x=was&&was.cur===cur?was.x:Math.round(b.children[i].getBoundingClientRect().left-b.getBoundingClientRect().left+b.scrollLeft)-42; // 42: the gap and the edge of the one before, so there is more that way
    lzSide(b,x);b.scrollLeft=x;ROWX.set(id,{cur,x});
  });
}
$('#shelfBody').addEventListener('scroll',e=>{const b=e.target;if(b.matches&&b.matches('.books[data-cur]')&&b.clientWidth) ROWX.set(b.closest('[data-shelf]').dataset.shelf,{cur:b.dataset.cur,x:b.scrollLeft});},{capture:true,passive:true});
function shelfRows(list){
  const all=[{id:'',name:'Unsorted'},...shelves()],shut=shutSet();
  return all.map(s=>{const parts=shelfParts(s.id,list),l=parts.flatMap(p=>p.books);if(!l.length&&(!s.id||qfOn())) return ''; // Unsorted, and while a chip filters, every shelf with nothing to show, is left out
    const fold=shut.has(s.id);
    return `<section class="shelf-row${fold?' shut':l.length?'':' bare'}" data-shelf="${esc(s.id)}"><h3 class="shelf-label">`+
      `<button class="sl-fold" data-fold="${esc(s.id)}" aria-label="${fold?'Expand':'Collapse'} ${esc(s.name)}" title="${fold?'Expand':'Collapse'}">${fold?'▸':'▾'}</button>`+
      `${s.id?`<button class="sl-name" data-shelf-edit="${esc(s.id)}" aria-label="${esc(s.name)}${shScoreAria(s)}: rename, move or delete">${esc(s.name)}</button>${s.score?starsHTML(s.score,'c-s sl-s'):''}`:'<span>Unsorted</span>'}${l.length?`<small>${l.length}</small>`:''}${s.id&&parts.some(p=>p.series)?`<a class="sl-ct" href="${esc(appUrl('shelf',s.id))}" data-contents="${esc(s.id)}">${ICO_LIST}Contents</a>`:''}${s.id?'<span class="sl-grip" aria-hidden="true" title="Drag to move this shelf"><i></i></span>':''}</h3>`+
      (fold?'':l.length?booksDiv(l,...rowAt(s,parts,l)):'<div class="books"><p class="sl-hint">Drag books here</p></div>')+'<div class="plank"></div></section>';}).join('');
}
// The Grid view, by shelf whatever Arrange by says: a tray of Unsorted's books, newest first, over a tile per shelf with
// its name, count and first four covers in its reading order (shelfBooks). A tap on a tile opens that shelf's page
// (openContents: Contents, Grid or Covers), with Back to here (Nhat, 2026-12-08: "click a shelf should go to that shelf
// content, not just showing it on top shelf"). The tray's covers drag as on the shelves, onto a tile. Nothing collapses here.
function gridHTML(list){
  const by=new Map(['',...shelves().map(s=>s.id)].map(id=>[id,shelfBooks(id,list)]));
  const l=by.get(''),name=shelfName('');
  const mini=m=>`<i class="g-mini${isKindleId(m.id)?' nb':''}" style="height:${Math.round((186+parseInt(hash(m.id+'h'),36)%34)*.2)}px${isKindleId(m.id)?'':';background:'+coverOf(m)[0]}"></i>`;
  return `<section class="g-tray" data-pick="" aria-label="${esc(name)}"><h3 class="shelf-label"><span>${esc(name)}</span>${l.length?`<small>${l.length}</small>`:''}</h3>`+
    (l.length?booksDiv(l):`<p class="sl-hint g-hint">Every book is on a shelf. Tap one to open it.</p>`)+
    `<div class="plank"></div></section><div class="g-tiles">${shelves().map(s=>{const b=by.get(s.id);
      return `<div class="g-cell"><button class="g-tile" data-tile="${esc(s.id)}" data-shelf="${esc(s.id)}" aria-label="${esc(s.name)}${shScoreAria(s)}, ${b.length?plural(b.length,'book'):'empty'}"><span class="g-name">${esc(s.name)}</span>${b.length?`<small>${b.length}</small>`:''}${s.score?starsHTML(s.score,'c-s sl-s'):''}`+
        `<span class="g-minis">${b.length?b.slice(0,4).map(mini).join(''):'<span class="sl-hint">Drag books here</span>'}</span></button>`+
        `<button class="g-more" data-shelf-edit="${esc(s.id)}" aria-label="${esc(s.name)}: rename, move or delete" title="Rename, move or delete">⋯</button></div>`;}).join('')}</div>`;
}
// A tile's own dialog (#shelfM, as a shelf's name opens in the Shelves view): its ⋯ (a sibling laid over the tile's
// corner: a button can't hold one), a right-click, or a ~500 ms touch hold, whose click is then swallowed. A tap still
// opens the shelf's page, and only covers drag, so the hold doesn't fight a drag or a drop.
let tileHold=null,tileHeld=false;const tileBody=$('#shelfBody');
tileBody.addEventListener('contextmenu',e=>{const ti=e.target.closest('.g-tile');if(!ti||DRAG) return;e.preventDefault();if(!tileHeld) openShelf(ti.dataset.tile);});
tileBody.addEventListener('touchstart',e=>{
  clearTimeout(tileHold&&tileHold.t);tileHold=null;tileHeld=false;
  const ti=e.target.closest('.g-tile'),p=e.touches[0];if(!ti||e.touches.length!==1) return;
  tileHold={x:p.clientX,y:p.clientY,t:setTimeout(()=>{tileHeld=true;openShelf(ti.dataset.tile);},500)};
},{passive:true});
document.addEventListener('touchmove',e=>{const p=tileHold&&e.touches[0];if(p&&Math.hypot(p.clientX-tileHold.x,p.clientY-tileHold.y)>10){clearTimeout(tileHold.t);tileHold=null;}},{passive:true});
['touchend','touchcancel'].forEach(t=>document.addEventListener(t,e=>{if(!tileHold) return;clearTimeout(tileHold.t);tileHold=null;if(tileHeld&&e.cancelable) e.preventDefault();}));
tileBody.addEventListener('click',e=>{if(tileHeld&&e.target.closest('.g-tile')){tileHeld=false;e.stopPropagation();e.preventDefault();}},true);
// Collapsed shelves are this device's (prefs.shut: their ids, '' for Unsorted), never synced. A new shelf isn't in the
// list, so it starts expanded. Collapse all takes the shelves on screen; Expand all clears the list.
const shutSet=()=>new Set(Array.isArray(prefs.shut)?prefs.shut:[]);
function setShut(ids,focus){
  const known=new Set(['',...shelves().map(s=>s.id)]);prefs.shut=ids.filter(id=>known.has(id));savePrefs();renderShelf();
  const b=focus!=null&&document.querySelector(`#shelfBody [data-fold="${CSS.escape(focus)}"]`);if(b) b.focus({preventScroll:true}); // the key's focus stays on the arrow
}
function foldShelf(id,btn){const s=shutSet();s.has(id)?s.delete(id):s.add(id);setShut([...s],document.activeElement===btn?id:null);}
// When a shelf came: the time in the id of one made here, else its oldest book's (a shelf from a restore file)
const shelfAge=s=>{const m=/^s([0-9a-z]{8})[0-9a-z]{3}$/.exec(s.id),t=m?parseInt(m[1],36):0;return t>1.6e12&&t<=Date.now()?t:Math.min(...META.filter(b=>shelfOf(b)===s.id).map(b=>b.added||0),Infinity)%Infinity||0;};
const newestFirst=()=>{const l=shelves(),a=new Map(l.map(s=>[s.id,shelfAge(s)]));return [...l].sort((x,y)=>a.get(y.id)-a.get(x.id));};
$('#shNewest').onclick=()=>{const was=shelves();saveShelves(newestFirst());toast('Newest shelves first',{label:'Undo',run:()=>{saveShelves(was);toast('Undone');}});};
$('#foldAll').onclick=()=>{const ids=[...$('#shelfBody').querySelectorAll('.shelf-row')].map(r=>r.dataset.shelf),s=shutSet();setShut(ids.every(id=>s.has(id))?[]:ids);};
$('#shelf').addEventListener('click',e=>{
  const h=e.target.closest('[data-at]'); if(h){libOpen(h);return;}
  const o=e.target.closest('[data-open]'); if(o){openBook(o.dataset.open);return;}
  const ed=e.target.closest('[data-edit]'); if(ed){openDetails(ed.dataset.edit);return;}
  if(e.target.closest('[data-add]')){resumeImport();return;}
  const ss=e.target.closest('#soScore [data-score]'); if(ss){setShelfScore(ss.closest('#soScore').dataset.shelf,+ss.dataset.score);return;}
  const cg=e.target.closest('[data-cg]'); if(cg){cgShow(cg.dataset.cg==='unread');return;}
  if(e.target.closest('[data-cg-last]')){cgToLast();return;}
  const so=e.target.closest('[data-so]'); if(so){prefs.shelfPage=so.dataset.so;savePrefs();renderShelf();const b=document.querySelector(`#shelfBody [data-so="${so.dataset.so}"]`);if(b) b.focus({preventScroll:true});return;}
  if(e.target.closest('[data-all-shelves]')){shelfOnly=null;history.pushState({},'',appUrl());renderShelf();window.scrollTo(0,0);return;}
  const ti=e.target.closest('[data-tile]'); if(ti){openContents(ti.dataset.tile);return;}
  const fo=e.target.closest('[data-fold]'); if(fo){foldShelf(fo.dataset.fold,fo);return;}
  const se=e.target.closest('[data-shelf-edit]'); if(se){openShelf(se.dataset.shelfEdit);return;}
  if(e.target.closest('[data-shelf-new]')){openShelf(null);return;}
  const s=e.target.closest('[data-sort]'); if(s){const c=s.dataset.sort;if(prefs.sort===c) prefs.dir*=-1; else {prefs.sort=c;prefs.dir=['title','author','shelf'].includes(c)?1:-1;}savePrefs();renderShelf();}
});
$('#shelf').addEventListener('keydown',e=>{if(e.key==='Enter'){const r=e.target.closest('tr[data-open]');if(r) openBook(r.dataset.open);}});
document.addEventListener('click',e=>{ // the filter chips under the search box, and Clear filters
  const c=e.target.closest('#qf [data-qf]');
  if(c){const k=c.dataset.qf;if(k==='star4') QF.star4=!QF.star4; else if(!QF.sizes.delete(k)) QF.sizes.add(k);renderShelf();return;}
  if(e.target.closest('[data-qf-clear]')){QF.sizes.clear();QF.star4=false;renderShelf();}
});
$('#segGroup').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(prefs.view==='grid'&&b.dataset.g!=='shelf') prefs.view='shelves';prefs.group=b.dataset.g;if(prefs.view==='list'){prefs.sort=prefs.group;prefs.dir=['author','title','shelf'].includes(prefs.group)?1:-1;}savePrefs();applyPrefs();renderShelf();};
$('#segView').onclick=e=>{const b=e.target.closest('button');if(!b)return;prefs.view=b.dataset.v;savePrefs();applyPrefs();renderShelf();};
// typing waits for a pause (the text search runs over every book); clearing shows the shelf at once
// Leaving a search: a search pushes one history entry (marked own:'search'; typing on changes nothing), so Back or an edge
// swipe clears the box instead of leaving the app. A book opened from the results stacks on that entry, so Back from the
// book returns to the results and one more Back clears them. SRCH.y is the scroll from before the search.
const SRCH={on:false,y:0};
function syncClear(){$('#qClear').classList.toggle('hidden',!$('#q').value);}
function searchEnded(){ // the box is empty again: drop its history entry, if we are still on it
  if(!SRCH.on) return;SRCH.on=false;
  if(history.state&&history.state.own==='search') history.back();
}
function clearSearch(){
  const had=!!$('#q').value;$('#q').value='';syncClear();clearTimeout(LIB.t);
  searchEnded();LIB.ix.forEach((x,id)=>{if(x.err) LIB.ix.delete(id);});
  if(had){renderShelf();lzDown(SRCH.y);scrollTo(0,SRCH.y);}
}
$('#q').oninput=()=>{clearTimeout(LIB.t);syncClear();
  if($('#q').value.trim()){
    if(!SRCH.on){SRCH.on=true;SRCH.y=scrollY;history.pushState({own:'search'},'',location.href);}
    LIB.t=setTimeout(renderShelf,200);return;}
  searchEnded();LIB.ix.forEach((x,id)=>{if(x.err) LIB.ix.delete(id);});renderShelf();};
$('#q').addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#q').value){e.preventDefault();e.stopPropagation();clearSearch();}});
// A finger ends the search: the box blurs, so the iPhone keyboard drops and the shelf shows. A mouse keeps the focus to type again.
$('#qClear').onclick=e=>{clearSearch();if(e.pointerType==='touch'||matchMedia('(pointer: coarse)').matches) $('#q').blur(); else $('#q').focus({preventScroll:true});};
// The brand goes home: no search, the whole shelf (a shelf's own page included), the top of the page.
$('#brandHome').onclick=e=>{
  if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return; // a middle or modified click opens the link itself
  e.preventDefault();
  const had=!!$('#q').value,was=shelfOnly;
  $('#q').value='';syncClear();clearTimeout(LIB.t);LIB.ix.forEach((x,id)=>{if(x.err) LIB.ix.delete(id);});
  shelfOnly=null;
  if(SRCH.on){SRCH.on=false;history.replaceState(null,'',appUrl());} // the search's entry becomes the home entry
  else if(was) history.pushState({},'',appUrl());
  if(had||was) renderShelf();
  window.scrollTo(0,0);$('#q').blur();
};
// a reload starts with an empty box (autocomplete=off covers Chrome; a page restored from the back-forward cache is cleared too)
$('#q').value='';syncClear();
if(history.state&&history.state.own==='search') history.replaceState(null,'',location.href);
addEventListener('pageshow',e=>{if(e.persisted){$('#q').value='';syncClear();SRCH.on=false;}});
$('#addBtn').onclick=()=>resumeImport();

/* ================= shelves: moving books, managing the list ================= */
// A book onto another shelf: its shelf entry at once, then its reading state (never the doc, which in Firestore would
// rewrite every chunk), in a queue so quick moves land in order. Only the shelf field is written, with no read first.
let shelfQ=Promise.resolve();
function moveBook(id,shelf){
  const m=META.find(x=>x.id===id);if(!m||shelfOf(m)===shelf) return;
  const nm={...m,shelf};META=META.map(x=>x===m?nm:x);DB.put('meta:'+id,nm);renderShelf();toast(`Moved to ${shelfName(shelf)}`);
  shelfQ=shelfQ.then(async()=>{
    if(DOC&&DOC.id===id){ST.shelf=shelf;saveState();} else await DB.putFields(id,{shelf});
  }).catch(e=>console.error(e));
}
// The list changes on this device and is written once (settings:app goes straight to Firestore). Books keep their
// shelf ids: a deleted shelf's books show under Unsorted without a write each.
function saveShelves(l){SETTINGS={...SETTINGS,shelves:l};DB.put('settings:app',SETTINGS);renderShelf();}
// The shelf dialog: a new shelf (id null), or rename, move or delete one
let shId=null,shWas='';
const shErr=m=>{$('#shErr').textContent=m||'';$('#shErr').classList.toggle('hidden',!m);};
function openShelf(id){
  const s=shelves().find(x=>x.id===id);shId=s?id:null;
  $('#shH').textContent=s?'Shelf':'New shelf';$('#shName').value=s?s.name:'';$('#shSave').textContent=s?'Save':'Add shelf';
  ['#shSub','#shMove','#shLink','#shDel'].forEach(x=>$(x).classList.toggle('hidden',!s));$('#shDelPick').classList.add('hidden');shErr('');
  const del=$('#shDel');if(del.dataset.armed){clearTimeout(+del.dataset.armed);delete del.dataset.armed;del.textContent=del.dataset.orig;} // a first tap doesn't carry over
  $('#shContents').classList.toggle('hidden',shelfOnly===shId); // already on its page
  shMoves();$('#shSlimRow').classList.toggle('hidden',!s||!slimmable(shelfBooks(id).map(b=>b.id)).length);shWas=$('#shName').value;if(shJob&&shJob.done) shJob=null;shDevRender();openModal('#shelfM');
  if(!s) $('#shName').focus();
}
function shMoves(){const l=shelves(),i=l.findIndex(s=>s.id===shId);$('#shUp').disabled=i<=0;$('#shDown').disabled=i<0||i===l.length-1;}
const shMove=by=>{const l=[...shelves()],i=l.findIndex(s=>s.id===shId),j=i+by;if(i<0||j<0||j>=l.length) return;[l[i],l[j]]=[l[j],l[i]];saveShelves(l);shMoves();};
$('#shUp').onclick=()=>shMove(-1);
$('#shDown').onclick=()=>shMove(1);
$('#shSave').onclick=()=>{
  const name=$('#shName').value.trim().replace(/\s+/g,' '),l=shelves(),s=l.find(x=>x.id===shId);
  if(!name){shErr('Give the shelf a name.');return;}
  if(name.toLowerCase()==='unsorted'||l.some(x=>x.id!==shId&&x.name.toLowerCase()===name.toLowerCase())){shErr(`There’s already a shelf called ${name}.`);return;}
  closeModal('#shelfM');if(s&&s.name===name) return;
  if(s){saveShelves(l.map(x=>x===s?{...x,name}:x));return;}
  const id='s'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);saveShelves([{id,name},...l]); // a new shelf goes on top (Nhat: "newer shelves should go to the top of the view")
  const row=document.querySelector(`#shelfBody [data-shelf="${id}"]`);if(row) row.scrollIntoView({block:'nearest',behavior:'smooth'});
};
/* ----- A shelf on this device (the shelf dialog): Download all, Remove from this device, and the first chapters of a novel
   shelf on their own. Signed in only. The app's own store (downloads.js) holds the books; the account is never touched. ----- */
// The marks: a small download mark on every chapter this device holds, on a shelf's page (Grid tiles, Contents rows, Covers),
// signed in only. DLC caches id → bytes (one list per change, never per item); the stores that change what's held (save, del,
// Clear this device’s copy) call dlDirty, which reads it again and redraws the marks and the select bar's count.
let DLC=new Map(),dlLoaded=false,dlT=0;
const DLM='<svg class="dlm" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5v10M8 9.8l4 4 4-4M5 19.5h14"/></svg>';
const dlOn=()=>!!(DL&&DB&&DB.kind==='cloud');
const DLSAY=', on this device';
function markDl(){
  const on=dlOn()&&!!shelfOnly;
  document.querySelectorAll('#shelfBody .ct-row,#shelfBody .cg-t,#shelfBody .cover').forEach(el=>{
    const has=on&&DLC.has(el.dataset.open);if(el.classList.contains('dl')===has) return;
    el.classList.toggle('dl',has);
    const l=el.getAttribute('aria-label')||'';
    if(has){
      (el.querySelector('.ct-m')||el).insertAdjacentHTML('afterbegin',DLM);
      el.setAttribute('aria-label',l+DLSAY);
    }else{
      el.querySelectorAll('.dlm').forEach(x=>x.remove());
      el.setAttribute('aria-label',l.endsWith(DLSAY)?l.slice(0,-DLSAY.length):l);
    }
  });
}
function dlDirty(){clearTimeout(dlT);dlT=setTimeout(dlSync,120);}
async function dlSync(){
  const d=DL;DLC=d?await dlHave():new Map();if(d!==DL) return;
  dlLoaded=true;markDl();if(PICK) markPicks();if(!$('#shelfM').classList.contains('hidden')) shDevRender();
}
const dlHave=async()=>new Map((DL?await DL.list():[]).map(r=>[r.id,r.bytes||0]));
const dlHandled=()=>ls.get('dlAuto',[]);
function dlHandle(sh){const l=dlHandled();if(sh&&!l.includes(sh)) ls.set('dlAuto',[...l,sh].slice(-300));}
let shJob=null; // Download all: {shelf, done, stop, msg}
async function shDevRender(){
  const id=shId,s=id&&shelves().find(x=>x.id===id),on=!!(s&&DB&&DB.kind==='cloud'&&DL);
  $('#shDev').classList.toggle('hidden',!on);if(!on) return;
  const books=shelfBooks(id),have=await dlHave();
  if(shId!==id) return;
  const job=shJob&&shJob.shelf===id?shJob:null,running=!!(job&&!job.done);
  $('#shDevLine').textContent=books.length?shelfSummary(books,have):'No books on this shelf yet.';
  $('#shDevProg').classList.toggle('hidden',!(job&&job.msg));$('#shDevProg').textContent=job&&job.msg||'';
  $('#shDevAll').textContent=running?'Stop':'Download all';
  $('#shDevAll').disabled=!running&&!toFetch(books,have).length;
  $('#shDevRm').disabled=running||!books.some(b=>have.has(b.id));
  $('#shDevPick').disabled=!books.length;
}
/* ----- Finished manga cut down to its marked pages, to free up storage (store.js slim) -----
   For one chapter (Book details), the chapters picked (Select books, Choose chapters) or a whole shelf (its dialog); signed in only. The dialog
   counts what stays and what goes, offers to save the chapters to files, and runs them one by one: each is changed whole or not at all, so a
   run that is cut short (Stop, no connection, the app closed) leaves the rest as they were, and the next run takes those. Nothing starts
   again by itself. Lesson chapters, and any with text, are never touched; one not marked finished only when its box is ticked. */
const slimmable=ids=>dlOn()&&DB.slim?ids.map(x=>META.find(m=>m.id===x)).filter(m=>m&&m.words===0&&!m.slim):[];
const SL={tok:0,run:null,list:[],name:''}; // list: the chapters looked at, [{m, kind: ready|open|text, pages, bytes}]; run: the one going on, {stop}
const slErr=m=>{$('#slErr').textContent=m||'';$('#slErr').classList.toggle('hidden',!m);};
function slShow(txt,frac){
  $('#slLine').classList.toggle('hidden',!txt);$('#slTxt').textContent=txt;
  $('#slBar').classList.toggle('hidden',frac==null);if(frac!=null) $('#slBar').firstChild.style.width=Math.round(frac*100)+'%';
}
const slPicks=()=>SL.list.filter(x=>x.kind==='ready'||x.kind==='open'&&$('#slAll').checked);
function slDraw(){
  const go=slPicks(),pages=go.reduce((a,x)=>a+x.pages,0),n=k=>SL.list.filter(x=>x.kind===k).length,open=n('open'),text=n('text');
  $('#slWhat').textContent=go.length?`${plural(go.length,'chapter')}: ${someTitles(go.map(x=>x.m.title))}.`:'No chapter to change.';
  $('#slStay').textContent=`${pages?plural(pages,'marked page'):'No page, as none is marked'}, and every chapter’s place, title, cover, score, progress, highlights, notes and bookmarks.`;
  $('#slGoes').textContent=go.length?`All the other pages, from your account and your devices: roughly ${mb(go.reduce((a,x)=>a+x.bytes,0))}.`:'Nothing.';
  $('#slLeft').classList.toggle('hidden',!text);$('#slLeft').textContent=text?`${plural(text,'lesson chapter')} ${text===1?'stays':'stay'} whole.`:'';
  $('#slAllL').classList.toggle('hidden',!open);$('#slAllT').textContent=`Also the ${plural(open,'chapter')} not marked as finished`;
  $('#slGo').disabled=!go.length||$('#slInput').value.trim().toLowerCase().replace(/[.!]$/,'')!=='yes'||BK.busy;
  $('#slSave').disabled=!go.length||BK.busy&&!BK.save;
}
async function openSlim(ids,name=''){
  openModal('#slimM');if(SL.run) return; // still going: its progress
  const tok=++SL.tok,db=DB,ms=slimmable(ids);SL.list=[];SL.name=name;
  $('#slAsk').classList.add('hidden');$('#slGo').classList.remove('hidden');$('#slGo').disabled=true;$('#slWhat').textContent='';$('#slInput').value='';$('#slAll').checked=false;$('#slSaved').classList.add('hidden');slErr('');
  try{
    const have=await dlHave(),sts=await db.states(ms.map(m=>m.id)),list=[];let b=0,c=0;
    for(let i=0;i<ms.length;i+=8){
      if(tok!==SL.tok||db!==DB) return;
      slShow(`Checking ${Math.min(i+8,ms.length)} of ${ms.length}`,i/ms.length);
      list.push(...await Promise.all(ms.slice(i,i+8).map(async m=>{
        const h=await db.header(m.id),s=sts.get(m.id)||{};if(!h) throw new Error('no answer');
        const pages=new Set([...(s.hl||[]).flatMap(x=>(x.segs||[]).map(g=>g.pid)),...(s.bm||[]).map(x=>x.pid)]).size;
        if(have.get(m.id)&&!h.slim){b+=have.get(m.id);c+=h.nChunks||1;}
        return {m,pages,n:h.nChunks||1,kind:h.layout||(h.notes||[]).length||(h.sections||[]).some(x=>x&&x.heading)?'text':m.finished?'ready':'open'};
      })));
    }
    if(tok!==SL.tok) return;
    const per=c?b/c:CHUNK_BYTES*.75; // a chunk's size: measured on the chapters this device holds, else a guess
    for(const x of list) x.bytes=Math.max(0,(x.n-x.pages*.6)*per);
    SL.list=list;slShow('');$('#slAsk').classList.remove('hidden');slDraw();
  }catch(e){if(tok===SL.tok){console.warn('Marked pages',e);slShow('');slErr('The chapters couldn’t be checked. Check your connection and try again.');}}
}
$('#slInput').oninput=$('#slAll').onchange=slDraw;
$('#slSave').onclick=async e=>{
  const go=slPicks(),all=go.length===SL.list.length;if(!go.length) return;
  const name=(SL.name||go[0].m.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'').slice(0,40);
  const p=backUp(e.currentTarget,go.map(x=>x.m),{show:slShow,err:slErr,name,away:()=>$('#slimM').classList.contains('hidden')?'where you started it':''});slDraw();
  const r=await p;slDraw();
  if(r){$('#slSaved').textContent=`${plural(r.books,'chapter')} saved in ${plural(r.files,'file')}. Check that ${r.files===1?'it is':'they are'} in your downloads before you go on.`;$('#slSaved').classList.remove('hidden');}
};
$('#slInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!$('#slGo').disabled){e.preventDefault();$('#slGo').click();}});
$('#slCancel').addEventListener('click',()=>{if(SL.run) SL.run.stop=true;else SL.tok++;});
$('#slGo').onclick=async()=>{
  const go=slPicks(),db=DB;if(!go.length||SL.run) return;
  const run=SL.run={stop:false},big=[];let n=0,why='';
  $('#slAsk').classList.add('hidden');$('#slGo').classList.add('hidden');$('#slCancel').textContent='Stop';$('#slWhat').textContent='You can close this. It goes on while the app is open.';slErr('');
  for(const [i,{m}] of go.entries()){
    if(run.stop){why='Stopped.';break;}
    if(DB!==db) break;
    slShow(`Removing pages: ${i+1} of ${go.length} · ${clip(m.title||'Untitled')}`,i/go.length);
    try{
      const open=!!(DOC&&DOC.id===m.id);if(open){keepPos();await saveState(true);}
      const r=await db.slim(m.id);if(DB!==db) break;
      if(r.skip){if(r.skip==='big') big.push(m.title);continue;}
      const now=META.find(x=>x.id===m.id);if(now){const nm={...now,slim:r.at};META=META.map(x=>x===now?nm:x);DB.put('meta:'+m.id,nm);}
      n++;if(open&&DOC&&DOC.id===m.id) await openBook(m.id,{nav:'none'});
    }catch(e){console.warn('Marked pages',e);why=e&&e.code==='resource-exhausted'?'Stopped: Firebase’s free limit for today is used up. Go on tomorrow.':'Stopped: no answer from the server.';break;}
  }
  SL.run=null;await db.flush();
  const msg=`${why?why+' ':''}${n} of ${go.length} ${go.length===1?'chapter':'chapters'} done.${why&&n<go.length?' The rest are as they were. Do the same again to go on.':''}${big.length?` Left whole, as nearly every page is marked: ${someTitles(big)}.`:''}`;
  ls.set('cloudSize',null); // the estimate in Settings is out of date
  slShow(msg);$('#slCancel').textContent='Close';$('#slWhat').textContent='';if($('#slimM').classList.contains('hidden')){toast(msg);toastWait(8000);}
  if(onShelf()) renderShelf();
};
new MutationObserver(()=>{if($('#slimM').classList.contains('hidden')&&!SL.run) $('#slCancel').textContent='Cancel';}).observe($('#slimM'),{attributes:true,attributeFilter:['class']});
// Another device's copies of a chapter go once the shelf says its pages were removed (or came back)
let slimT=0;
function slimSync(){clearTimeout(slimT);slimT=setTimeout(async()=>{
  if(!dlOn()||!META.length||navigator.onLine===false) return;
  const d=DL;for(const id of staleCopies(await d.list(),META)) if(!(DOC&&DOC.id===id)) await d.del(id);
},1500);}
$('#shSlim').onclick=()=>{const s=shelves().find(x=>x.id===shId);if(!s) return;const ids=shelfBooks(shId).map(b=>b.id);closeModal('#shelfM');openSlim(ids,s.name);};
$('#dSlim').onclick=()=>{const id=detId;closeModal('#detM');openSlim([id]);};
const setMClosed=()=>$('#setM').classList.contains('hidden');
// One download job for both Download all and the select bar: ids in reading order (the ones not on this device), a job
// {done, stop, msg} the caller made, and show() to redraw its status. A manga pick first estimates its size from the headers
// and asks above BIG_DOWNLOAD. Sets job.done and job.msg (the reason it stopped, or ''); → how many came.
let dlJob=null; // the download job that is running (one at a time), whoever started it
const DLQ_OFF=()=>ls.set('dlQ',null);
const dlqGet=()=>{const q=ls.get('dlQ',null);return q&&Array.isArray(q.ids)&&q.ids.length?q:null;};
// The queue is kept on the device (ls dlQ, downloads.js queueMerge): a job takes its next chapter from it and takes each one off as
// it arrives, so a queue cut short (app closed, phone locked, connection gone) is picked up again by dlqResume. Only the person
// stops it for good (Stop, here or in Settings). iOS runs a home-screen app only while it is on screen: nothing downloads while it
// is closed or the phone is locked. resume: the queue's own chapters, no size question (it was asked when the queue started).
async function dlRun(ids,job,show,resume){
  let n=0,total=ids.length;
  const end=msg=>{job.done=true;job.msg=msg;if(dlJob===job) dlJob=null;show();dlqShow();if(!setMClosed()) dlRender();return n;};
  if(dlJob&&!dlJob.done) return end('Another download is still running. Stop it in Settings first.');
  if(navigator.onLine===false) return end('You’re offline. Connect, then try again.');
  if(!resume&&ids.some(x=>{const m=META.find(b=>b.id===x);return m&&m.words===0;})){ // a manga job: what it would take, from the chapters' sizes, and ask when it is a lot
    job.msg='Checking the size…';show();
    const heads=new Map();
    for(let i=0;i<ids.length&&!job.stop;i+=8) await Promise.all(ids.slice(i,i+8).map(async x=>{const h=await DB.header(x);heads.set(x,(h&&h.nChunks)||1);}));
    const est=estimateBytes(ids,heads);
    if(job.stop||(needsAsk(est)&&!await confirmTyped(`Download ${plural(ids.length,'chapter')}?`,`About ${sizeText(est)} at most (an estimate). It uses space on this device, and mobile data away from Wi-Fi.`,'Download',true))) return end('');
  }
  if(dlJob&&!dlJob.done) return end('Another download is still running. Stop it in Settings first.');
  const db=DB;
  if(!resume) ls.set('dlQ',queueMerge(dlqGet(),db.uid,ids));
  dlJob=job;total=(dlqGet()||{total:total}).total;
  let why='',cut=false;
  for(;;){
    const q=dlqGet(),x=q&&q.uid===db.uid&&q.ids[0];
    if(!x) break;
    if(job.stop){why='Stopped.';DLQ_OFF();break;}
    if(DB!==db){cut=true;break;}
    if(navigator.onLine===false){why='Stopped: no connection.';break;}
    job.msg=progressLine(queueDone(q)+1,q.total);show();dlqShow();
    if(!await DB.prefetch(x)){
      why=navigator.onLine===false?'Stopped: no connection.':'Stopped: a chapter could not be downloaded.';
      const w=dlqGet();if(w&&document.visibilityState==='visible'&&navigator.onLine!==false) ls.set('dlQ',{...w,tries:(w.tries||0)+1});
      break;
    }
    n++;
    const w=dlqGet();if(w) ls.set('dlQ',{...w,ids:w.ids.filter(y=>y!==x),tries:0});
  }
  if(cut) return end('');
  if(!why) DLQ_OFF();   // everything came
  return end(why?`${why} ${n} of ${total} downloaded.`:'');
}
// The Settings line for the queue, while one exists: where it is, and Stop (which clears it)
function dlqShow(){
  const q=dlqGet(),on=!!(q&&dlOn()&&q.uid===DB.uid);
  $('#dlQ').classList.toggle('hidden',!on);if(on) $('#dlQTxt').textContent=queueLine(q,!!(dlJob&&!dlJob.done));
  dlValue(on?`${queueDone(q)} of ${q.total} downloaded`:null);
}
// the row's state in Settings: the queue while there is one, else the total (dlRender)
let dlSum='';const dlValue=(queue,sum)=>{if(sum!=null) dlSum=sum;$('#dlV').textContent=queue||dlSum;};
$('#dlQStop').onclick=()=>{if(dlJob&&!dlJob.done) dlJob.stop=true;DLQ_OFF();dlqShow();};
// A queue left over (the app was closed, the phone locked, the connection went) carries on by itself, a few seconds after the app
// is open on screen and online: at start, on coming back to the screen and when the connection returns.
let dlqT=0;
function dlqResume(delay){
  clearTimeout(dlqT);
  dlqT=setTimeout(async()=>{
    const q=dlqGet();dlqShow();
    if(!q||!dlOn()||DB.uid!==q.uid||(dlJob&&!dlJob.done)||document.visibilityState!=='visible'||navigator.onLine===false||!META.length) return;
    if((q.tries||0)>=QUEUE_TRIES){DLQ_OFF();dlqShow();return;}
    const have=await dlHave(),left=queueLeft(q,new Set(META.map(b=>b.id)),have);
    if(!left.length){DLQ_OFF();dlqShow();return;}
    ls.set('dlQ',{...q,ids:left});
    dlRun(left,{done:false,stop:false,msg:''},()=>{},true);
  },delay===undefined?ls.get('dlResumeDelay',4000):delay);
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible') dlqResume();});
addEventListener('online',()=>dlqResume());
$('#shDevAll').onclick=async()=>{
  if(shJob&&!shJob.done&&shJob.shelf===shId){shJob.stop=true;return;}
  if(!DL||!DB||DB.kind!=='cloud') return;
  const id=shId,books=shelfBooks(id),ids=toFetch(books,await dlHave());if(!ids.length) return;
  const job=shJob={shelf:id,done:false,stop:false,msg:''};
  if(await dlRun(ids,job,()=>{if(shId===id) shDevRender();})) dlHandle(id);
};
// Choose chapters: the shelf's page, in select mode (the bar's Download and Remove from device act on the picks)
$('#shDevPick').onclick=async()=>{
  if(!shId) return;const id=shId;closeModal('#shelfM');
  if(shelfOnly!==id) await openContents(id);
  startPick();
};
$('#shDevRm').onclick=async()=>{
  const id=shId,have=await dlHave(),ids=shelfBooks(id).map(b=>b.id).filter(x=>have.has(x));if(!ids.length||!DL) return;
  for(const x of ids) await DL.del(x);
  dlHandle(id);toast(`Removed ${plural(ids.length,'book')} from this device`);
  if(shId===id) shDevRender();if(!setMClosed()) dlRender();
};
// A novel shelf (a series of text books) none of whose books is on this device gets its first chapters, once, in the background:
// a while after start and when the app comes back on screen, on line with data saver off, one shelf at a time.
let autoBusy=false,autoAt=0;
async function dlAuto(){
  const quiet=()=>navigator.onLine===false||!!(navigator.connection&&navigator.connection.saveData);
  if(autoBusy||!DL||!DB||DB.kind!=='cloud'||!META.length||quiet()) return;
  autoBusy=true;autoAt=Date.now();
  try{
    const db=DB;
    for(const s of shelves()){
      if(DB!==db||quiet()) break;
      const ids=firstChapters({shelf:s.id,parts:shelfParts(s.id),have:await dlHave(),handled:dlHandled()});
      let got=0;
      for(const x of ids){if(DB!==db||quiet()||!await DB.prefetch(x)) break;got++;}
      if(got) dlHandle(s.id);
    }
  }catch(e){console.warn('First chapters',e);}
  finally{autoBusy=false;}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-autoAt>3e5) setTimeout(dlAuto,3000);});
$('#shContents').onclick=()=>{if(shId){const id=shId;closeModal('#shelfM');openContents(id);}};
$('#shCopy').onclick=()=>{if(shId) copyText(fullUrl('shelf',shId),'Link copied');};
$('#shName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#shSave').click();}});
// nothing is lost (the books go to Unsorted), so a second tap instead of a typed "yes". The shelf goes to the Trash
// with its place; its books keep its id, so Undo or Restore puts it back there and they show on it again.
// The first tap also offers, for a shelf that holds books, to move them to the Trash with it (#shDelAll).
$('#shDel').onclick=e=>{
  const l=shelves(),s=l.find(x=>x.id===shId),n=s?META.filter(m=>shelfOf(m)===s.id).length:0;if(!s) return;
  if(!armed(e.currentTarget,'Tap again to delete')){
    if(n){$('#shDelText').textContent=`Its ${plural(n,'book')} go${n===1?'es':''} to Unsorted. Or delete ${n===1?'it':'them'} too:`;$('#shDelAll').textContent=`Delete shelf and ${plural(n,'book')}`;$('#shDelPick').classList.remove('hidden');}
    return;
  }
  const tr=toTrash('shelf',{title:s.name,shelf:s,at:l.indexOf(s)});saveShelves(l.filter(x=>x!==s));closeModal('#shelfM');movedToTrash(tr);
};
// The shelf and its books to the Trash: one entry per book (each restorable alone) and the shelf's, which names them, so
// its Undo or Restore brings them all back. Books with highlights: "yes" typed first.
$('#shDelAll').onclick=async()=>{
  const s=shelves().find(x=>x.id===shId);if(!s) return;
  const ids=META.filter(m=>shelfOf(m)===s.id).map(m=>m.id),q=`${s.name} and its ${plural(ids.length,'book')}`;
  const trs=await trashBooks(ids,{title:`Delete ${q}?`,label:'Delete shelf and books'});if(!trs) return;
  const l=shelves(),tr=toTrash('shelf',{title:s.name,shelf:s,at:l.findIndex(x=>x.id===s.id),books:trs.map(x=>x.id)});
  saveShelves(l.filter(x=>x.id!==s.id));closeModal('#shelfM');movedToTrash(tr,`Moved ${q} to Trash`);
};

// Dragging on the shelves (Arrange by Shelf, Shelves view): a cover onto another shelf, or a shelf by its name to
// another place in the list (Unsorted stays first). Mouse: press and drag. Touch: hold ~400 ms, then drag; moving sooner
// is a scroll, and a tap still opens the book or the shelf's dialog. The shelf a book would land on lights up, a collapsed
// one too; a line shows where a shelf would go. Near the window's top or bottom edge the page scrolls. Touch uses touch
// events: preventing touchmove is what stops iOS scrolling.
// In the Grid view a cover in the tray drags onto a shelf's tile (or ← Unsorted) the same way.
let DRAG=null,dragClick=false;
const dragOn=()=>!shelfOnly&&(prefs.view==='grid'||prefs.group==='shelf'&&prefs.view==='shelves');
// el: a cover, a shelf's name (its grip stands for it) or a Grid tile (not while searching, when some shelves are hidden). src fades; look is what's lifted.
function dragStart(el,x,y,touch,pid){
  let d;
  if(el.dataset.open){const m=META.find(b=>b.id===el.dataset.open);if(!m) return;d={id:m.id,from:shelfOf(m),src:el.parentElement,look:el.parentElement};}
  else{if($('#q').value.trim()) return;d=el.dataset.tile?{shelf:el.dataset.tile,tile:true,src:el.closest('.g-cell'),look:el}:{shelf:el.dataset.shelfEdit,src:el.closest('.shelf-row'),look:el.parentElement};}
  DRAG={...d,touch,pid,x,y,cx:x,cy:y};
  if(touch) DRAG.hold=setTimeout(lift,400);
}
// → true while something is lifted (then the move is the drag's, not the page's)
function dragTo(x,y){
  const d=DRAG;d.cx=x;d.cy=y;
  if(d.ghost){placeGhost();return true;}
  if(Math.hypot(x-d.x,y-d.y)>8){if(d.touch) dragStop(false); else lift();}
  return !!(DRAG&&DRAG.ghost);
}
function lift(){
  const d=DRAG;if(!d||d.ghost) return;clearTimeout(d.hold);
  const r=d.look.getBoundingClientRect(),g=d.ghost=d.look.cloneNode(true);d.dx=d.x-r.left;d.dy=d.y-r.top;
  g.querySelectorAll('.c-more,.sl-grip').forEach(x=>x.remove());if(d.tile){g.style.width=r.width+'px';clearTimeout(tileHold&&tileHold.t);tileHold=null;}g.querySelectorAll('button').forEach(x=>{['data-open','data-shelf-edit','data-fold'].forEach(a=>x.removeAttribute(a));x.tabIndex=-1;});
  g.classList.add('drag-ghost');g.setAttribute('aria-hidden','true');document.body.appendChild(g);
  // a book lifted from Grid's tray (smaller covers) stays its size: the ghost scales about its corner by the same ratio
  const k=r.width/g.getBoundingClientRect().width;if(!d.shelf&&k<.98){d.k=k;g.style.transformOrigin='0 0';}
  if(d.shelf){d.mark=document.createElement('div');d.mark.className='shelf-mark hidden';document.body.appendChild(d.mark);}
  d.src.classList.add('lifted');document.body.classList.add('dragging');if(!d.shelf) document.body.classList.add('drag-book');getSelection().removeAllRanges(); // drag-book: the bin grows
  placeGhost();d.raf=requestAnimationFrame(dragScroll);
}
function placeGhost(){
  const d=DRAG;d.ghost.style.transform=`translate(${d.cx-d.dx}px,${d.cy-d.dy}px) rotate(${d.shelf?-1:-2}deg)${d.k?` scale(${d.k})`:''}`;
  if(d.shelf){placeMark();return;}
  const el=document.elementFromPoint(d.cx,d.cy),row=el&&el.closest('#shelfBody :is(.shelf-row,.g-tile),#bin'),to=row&&row.dataset.shelf!==d.from?row:null;
  if(to!==d.over){if(d.over) d.over.classList.remove('drop');d.over=to;if(to) to.classList.add('drop');}
}
// A dragged shelf goes before the first named shelf whose middle is below the pointer, else last. d.order is the new
// list when that changes it (the line shows between the two rows), else null (no line).
function placeMark(){
  if(DRAG.tile){placeTileMark();return;}
  const d=DRAG,named=[...$('#shelfBody').querySelectorAll('.shelf-row:not([data-shelf=""])')],box=r=>r.getBoundingClientRect();
  const i=named.findIndex(r=>{const b=box(r);return d.cy<b.top+b.height/2;}),at=i<0?null:named[i];
  const s=shelves().find(x=>x.id===d.shelf),l=shelves().filter(x=>x!==s);
  if(s){const k=at?l.findIndex(x=>x.id===at.dataset.shelf):-1;l.splice(k<0?l.length:k,0,s);}
  d.order=s&&l.some((x,j)=>x!==shelves()[j])?l:null;
  d.mark.classList.toggle('hidden',!d.order);if(!d.order) return;
  const prev=at?at.previousElementSibling:named.at(-1),y=at?(prev?(box(prev).bottom+box(at).top)/2:box(at).top-6):box(prev).bottom+9,b=box($('#shelfBody'));
  Object.assign(d.mark.style,{left:b.left+'px',width:b.width+'px',top:Math.round(y-2)+'px'});
}
// In Grid: beside the nearest tile, before it when the pointer is on its left half; the line stands between the two
function placeTileMark(){
  const d=DRAG,cells=[...$('#shelfBody').querySelectorAll('.g-cell')].map(c=>({id:c.querySelector('.g-tile').dataset.shelf,b:c.getBoundingClientRect()}));
  const far=b=>Math.hypot(Math.max(b.left-d.cx,0,d.cx-b.right),Math.max(b.top-d.cy,0,d.cy-b.bottom)),at=cells.reduce((a,c)=>!a||far(c.b)<far(a.b)?c:a,null);
  const s=shelves().find(x=>x.id===d.shelf),l=shelves().filter(x=>x!==s);d.order=null;
  if(s&&at&&at.id!==s.id){
    const before=d.cx<at.b.left+at.b.width/2,k=l.findIndex(x=>x.id===at.id);l.splice(before?k:k+1,0,s);
    if(l.some((x,j)=>x!==shelves()[j])){d.order=l;Object.assign(d.mark.style,{width:'4px',height:at.b.height+'px',top:at.b.top+'px',left:Math.round(before?at.b.left-7:at.b.right+3)+'px'});}
  }
  d.mark.classList.toggle('hidden',!d.order);
}
// up to 16 px a frame, faster the closer to the edge; not while over the bin, which sits in the bottom edge
function dragScroll(){
  const d=DRAG;if(!d||!d.ghost) return;
  const E=70,v=d.over&&d.over.id==='bin'?0:d.cy<E?d.cy-E:d.cy>innerHeight-E?d.cy-innerHeight+E:0;
  if(v){scrollBy(0,Math.round(16*Math.max(-1,Math.min(1,v/E))));placeGhost();}
  d.raf=requestAnimationFrame(dragScroll);
}
function dragStop(drop){
  const d=DRAG;DRAG=null;if(!d) return;clearTimeout(d.hold);if(!d.ghost) return;
  cancelAnimationFrame(d.raf);d.ghost.remove();d.src.classList.remove('lifted');document.body.classList.remove('dragging','drag-book');dragClick=true;
  if(d.mark){d.mark.remove();if(drop&&d.order) saveShelves(d.order);} // one write per drop
  if(drop&&d.tile&&d.touch&&Math.hypot(d.cx-d.x,d.cy-d.y)<10) openShelf(d.shelf); // a tile held and let go in place: its dialog
  if(d.over){d.over.classList.remove('drop');if(drop) d.over.id==='bin'?binDrop(d.id):moveBook(d.id,d.over.dataset.shelf);}
}
const shelfBody=$('#shelfBody');
const grip=e=>{if(PICK) return null;const g=e.target.closest('.sl-grip');return g?g.parentElement.querySelector('.sl-name'):e.target.closest('.cover,.sl-name,.g-tile');}; // nothing drags in select mode
shelfBody.addEventListener('pointerdown',e=>{const c=grip(e);if(c&&e.pointerType==='mouse'&&!e.button&&!DRAG&&dragOn()) dragStart(c,e.clientX,e.clientY,false);});
addEventListener('pointermove',e=>{if(DRAG&&!DRAG.touch&&e.pointerType==='mouse'){if(e.buttons&1) dragTo(e.clientX,e.clientY); else dragStop(false);}}); // released outside the window: no drop
addEventListener('pointerup',e=>{if(DRAG&&!DRAG.touch&&e.pointerType==='mouse') dragStop(true);});
shelfBody.addEventListener('touchstart',e=>{
  if(DRAG){dragStop(false);return;} // a second finger: a pinch, not a drag
  const c=grip(e),p=e.changedTouches[0];if(c&&e.touches.length===1&&dragOn()) {dragStart(c,p.clientX,p.clientY,true,p.identifier);if(DRAG&&e.target.closest('.sl-grip')) lift();} // the grip needs no hold
},{passive:true});
const myTouch=e=>DRAG&&DRAG.touch&&[...e.changedTouches].find(p=>p.identifier===DRAG.pid);
document.addEventListener('touchmove',e=>{
  const p=myTouch(e);if(!p) return;
  if(!e.cancelable&&!DRAG.ghost){dragStop(false);return;} // the browser is already scrolling
  if(dragTo(p.clientX,p.clientY)) e.preventDefault();
},{passive:false});
document.addEventListener('touchend',e=>{if(!myTouch(e)) return;if(DRAG.ghost&&e.cancelable) e.preventDefault();dragStop(true);},{passive:false}); // no click after a drag
document.addEventListener('touchcancel',e=>{if(myTouch(e)) dragStop(false);});
addEventListener('keydown',e=>{if(e.key==='Escape'&&DRAG) dragStop(false);});
addEventListener('blur',()=>{if(DRAG) dragStop(false);});
shelfBody.addEventListener('contextmenu',e=>{if(DRAG) e.preventDefault();}); // Android's long-press menu
// the click that ends a drag doesn't open the book or the shelf's dialog; the next press or key starts afresh
['pointerdown','keydown'].forEach(t=>addEventListener(t,()=>{dragClick=false;},true));
$('#shelf').addEventListener('click',e=>{if(dragClick){dragClick=false;e.stopPropagation();e.preventDefault();}},true);

/* ================= the bin and select mode ================= */
// The bin sits in the shelf screen's bottom corner, so it stays in reach mid-drag on a phone with the toolbar scrolled
// away; while a book is dragged it grows, and under the book it turns oxblood. A book dropped on it is removed as Book
// details' Remove does (typed "yes" when it has highlights). A tap opens the Trash; a right-click, a long press (iOS
// sends no contextmenu) or the keyboard's menu key opens its menu: Select books, Open Trash.
// Select books: a check on every cover; a tap on a cover picks it (and opens nothing), a tap on a shelf's name picks all
// its books (again: none of them); nothing drags. The bar's Delete moves them all to the Trash with one Undo; Cancel or
// Escape ends it, and so does leaving the shelf. The picks are ids, so they survive a search or a redraw.
const bin=$('#bin'),binMenu=$('#binMenu');
// The bin steps aside while the page moves down, so it covers no stars, ticks or covers, and returns on the way up, at either end, or as a
// book is dragged or its menu is open (styles.css, .bin.away).
let binY=0;
addEventListener('scroll',()=>{
  const y=scrollY,end=y+innerHeight>=document.documentElement.scrollHeight-4;
  if(y<40||end||y<binY-6) bin.classList.remove('away');else if(y>binY+6) bin.classList.add('away');else return; // a small move either way changes nothing
  binY=y;
},{passive:true});
let PICK=null,PICKAT=null,PJOB=null,binHeld=false; // PICK: the picked ids in select mode, else null. binHeld: a long press opened the menu
// Removes books from the shelf: only their shelf entries go; content and state stay until the Trash lets go of them.
// Any with highlights: "yes" typed first (ask: that question's title and button). → their Trash entries, or null.
async function trashBooks(ids,ask){
  const ms=ids.map(id=>META.find(x=>x.id===id)).filter(Boolean);if(!ms.length) return null;
  const marked=ms.filter(m=>m.hl),hls=new Map(await Promise.all(marked.map(async m=>[m.id,DOC&&DOC.id===m.id?HL:(((await DB.get('state:'+m.id))||{}).hl||[])])));
  const hlN=m=>(hls.get(m.id)||[]).length||m.hl,ntN=m=>(hls.get(m.id)||[]).filter(h=>h.note).length,one=ms.length===1;
  if(marked.length){
    const loss=lossText(marked.reduce((a,m)=>a+hlN(m),0),marked.reduce((a,m)=>a+ntN(m),0));
    const body=one?`This removes “${ms[0].title}” and its ${loss}.`:`This removes ${ms.length} books. ${marked.length===1?`“${marked[0].title}” has`:`${marked.length} of them have`} ${loss}.`;
    if(!await confirmTyped(ask?ask.title:one?'Remove this book?':`Remove ${ms.length} books?`,`${body} ${TRASH_NOTE}`,ask?ask.label:one?'Remove book':`Remove ${ms.length} books`)) return null;
  }
  const trs=ms.map(m=>toTrash('book',{bookId:m.id,title:m.title,meta:m,hl:hlN(m),notes:ntN(m)})),gone=new Set(ms.map(m=>m.id));
  gone.forEach(id=>DB.del('meta:'+id));META=META.filter(x=>!gone.has(x.id));
  return trs;
}
async function binDrop(id){const trs=await trashBooks([id]);if(trs){renderShelf();movedToTrash(trs[0]);}}
function binMenuOpen(){binMenu.classList.remove('hidden');bin.setAttribute('aria-expanded','true');binMenu.querySelector('button').focus({preventScroll:true});}
function binMenuClose(back){if(binMenu.classList.contains('hidden')) return;binMenu.classList.add('hidden');bin.setAttribute('aria-expanded','false');if(back) bin.focus({preventScroll:true});}
bin.onclick=()=>{if(binHeld){binHeld=false;return;}binMenuClose();openTrash();}; // the click that may end a long press isn't a tap
bin.addEventListener('contextmenu',e=>{e.preventDefault();if(!DRAG) binMenuOpen();});
bin.addEventListener('touchstart',e=>{const p=e.touches[0];clearTimeout(bin.t);binHeld=false;bin.at=[p.clientX,p.clientY];bin.t=setTimeout(()=>{binHeld=true;binMenuOpen();},500);},{passive:true});
bin.addEventListener('touchmove',e=>{const p=e.touches[0];if(Math.hypot(p.clientX-bin.at[0],p.clientY-bin.at[1])>10) clearTimeout(bin.t);},{passive:true});
['touchend','touchcancel'].forEach(t=>bin.addEventListener(t,e=>{clearTimeout(bin.t);if(binHeld&&e.cancelable) e.preventDefault();})); // no click after the hold
bin.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse') binHeld=false;});
binMenu.onclick=e=>{const b=e.target.closest('[data-bm]');if(!b) return;binMenuClose();if(b.dataset.bm==='pick') startPick(); else openTrash();};
binMenu.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.stopPropagation();binMenuClose(true);return;}
  if(!/^Arrow(Up|Down)$/.test(e.key)) return;e.preventDefault();
  const bs=[...binMenu.querySelectorAll('button')],i=bs.indexOf(document.activeElement);bs[(i+(e.key==='ArrowDown'?1:bs.length-1))%bs.length].focus();
});
binMenu.addEventListener('focusout',e=>{if(!binMenu.contains(e.relatedTarget)&&e.relatedTarget!==bin) binMenuClose();});
document.addEventListener('pointerdown',e=>{if(!binMenu.contains(e.target)&&!bin.contains(e.target)) binMenuClose();},true);
function startPick(){PICK=new Set();PICKAT=null;PJOB=null;document.body.classList.add('picking');$('#pickBar').classList.remove('hidden');markPicks();}
// carry: the shelf was left, not select mode cancelled: a running download goes on (Cancel and Escape stop it)
function endPick(carry){if(!PICK) return;if(!carry&&PJOB&&!PJOB.done) PJOB.stop=true;PICK=null;PICKAT=null;PJOB=null;document.body.classList.remove('picking');$('#pickBar').classList.add('hidden');bin.classList.remove('away');markPicks();}
// the checks follow PICK; renderShelf redraws #shelfBody, which this observer catches
function markPicks(){
  document.querySelectorAll('#shelfBody [data-open]').forEach(el=>{
    const on=!!PICK&&PICK.has(el.dataset.open),a=el.tagName==='TR'?'aria-selected':'aria-pressed';(el.closest('.book')||el).classList.toggle('picked',on);
    if(PICK) el.setAttribute(a,on); else el.removeAttribute(a);
  });
  const n=PICK?PICK.size:0,dl=dlOn(),on=PICK?[...PICK].filter(x=>DLC.has(x)):[],run=!!(PJOB&&!PJOB.done);
  $('#pickN').textContent=PJOB&&PJOB.msg?PJOB.msg:pickLine(n,dl?on.length:-1);$('#pickDel').disabled=!n||run;
  $('#pickDl').classList.toggle('hidden',!dl);$('#pickRm').classList.toggle('hidden',!dl);$('#pickSlim').classList.toggle('hidden',!slimmable(PICK?[...PICK]:[]).length);$('#pickSlim').disabled=run;
  $('#pickDl').textContent=run?'Stop':'Download';$('#pickDl').disabled=!run&&!(n&&on.length<n);$('#pickRm').disabled=run||!on.length;
}
// the picks changed by hand: a finished download's message gives way to the count again
const pickChanged=()=>{if(PJOB&&PJOB.done) PJOB=null;markPicks();};
new MutationObserver(()=>{if(dlLoaded) markDl(); else if(dlOn()) dlSync();if(PICK) markPicks();}).observe(shelfBody,{childList:true});
// a page's chapters as it shows them (what a range runs over): the visible rows, tiles and covers
const PICKABLE='.ct-row,.cg-t,.cover';
const shownItems=()=>[...shelfBody.querySelectorAll(PICKABLE)].filter(el=>el.offsetParent!==null);
// from the last picked chapter to this one, both ends in, in the order the page shows them; no anchor picks just this one
function pickRange(id){
  const ids=shownItems().map(el=>el.dataset.open),r=PICKAT&&rangeBetween(ids,PICKAT,id);
  (r&&r.length?r:[id]).forEach(x=>PICK.add(x));PICKAT=id;pickChanged();
}
// a press-and-hold (~500 ms, cancelled by a move of more than 10 px, so scrolling works) picks the range; its click is swallowed
let rangeHold=null,rangeHeld=false;
shelfBody.addEventListener('touchstart',e=>{
  if(rangeHold){clearTimeout(rangeHold.t);rangeHold=null;}rangeHeld=false;
  const el=PICK&&e.touches.length===1&&e.target.closest(PICKABLE),p=e.touches[0];if(!el||!el.dataset.open) return;
  rangeHold={x:p.clientX,y:p.clientY,t:setTimeout(()=>{rangeHeld=true;pickRange(el.dataset.open);},500)};
},{passive:true});
document.addEventListener('touchmove',e=>{const p=rangeHold&&e.touches[0];if(p&&Math.hypot(p.clientX-rangeHold.x,p.clientY-rangeHold.y)>10){clearTimeout(rangeHold.t);rangeHold=null;}},{passive:true});
['touchend','touchcancel'].forEach(t=>document.addEventListener(t,e=>{if(!rangeHold) return;clearTimeout(rangeHold.t);rangeHold=null;if(rangeHeld&&e.cancelable) e.preventDefault();}));
shelfBody.addEventListener('contextmenu',e=>{if(PICK&&e.target.closest(PICKABLE)) e.preventDefault();}); // Android's long-press menu
addEventListener('pointerdown',()=>{rangeHeld=false;},true); // a hold whose click never came (touchend cancelled it) doesn't swallow the next press
// in select mode a tap picks: a cover, a List row or a search result (its snippets too), or a shelf's name (the Grid
// tray's too) for all its books
$('#shelf').addEventListener('click',e=>{
  if(!PICK||!shelfBody.contains(e.target)) return;
  if(rangeHeld){rangeHeld=false;e.stopPropagation();e.preventDefault();return;} // the click that ends a hold
  const o=e.target.closest('[data-open],[data-at]'),sr=!o&&e.target.closest('.ct-h'),h=!o&&!sr&&!e.target.closest('[data-fold],[data-tile]')&&e.target.closest('.shelf-label');if(!o&&!sr&&!h) return;
  e.stopPropagation();e.preventDefault();
  if(o){
    const id=o.dataset.open||o.dataset.at;
    if(e.shiftKey&&o.matches(PICKABLE)) pickRange(id);
    else if(PICK.has(id)) PICK.delete(id); else{PICK.add(id);PICKAT=id;} // the anchor is the last chapter picked
  }
  else if(sr){ // a series heading: all of that series on the page (again: none of them)
    const l=[...sr.parentElement.querySelectorAll(PICKABLE)].filter(el=>el.offsetParent!==null).map(el=>el.dataset.open),all=l.every(id=>PICK.has(id));
    l.forEach(id=>all?PICK.delete(id):PICK.add(id));
  }
  else{
    const sec=h.closest('.shelf-row,.g-tray'),sh=sec&&(sec.dataset.shelf??sec.dataset.pick);if(!sec) return;
    const l=sh!=null?META.filter(m=>shelfOf(m)===sh).map(m=>m.id):[...[...sec.querySelectorAll('[data-open]')].map(x=>x.dataset.open),...lzRest(sec).map(m=>m.id)],all=l.every(id=>PICK.has(id));
    l.forEach(id=>all?PICK.delete(id):PICK.add(id));
  }
  pickChanged();
},true);
$('#shelf').addEventListener('keydown',e=>{if(PICK&&e.key==='Enter'&&e.target.matches('tr[data-open]')){e.stopPropagation();e.target.click();}},true);
addEventListener('keydown',e=>{if(e.key==='Escape'&&PICK&&!document.querySelector('.modal:not(.hidden)')&&binMenu.classList.contains('hidden')) endPick();},true);
$('#pickCancel').onclick=()=>endPick();
// The picks in reading order: the shelf page's order first, then any others as picked
function pickOrder(){
  const at=new Map(),o=shelfOnly?shelfParts(shelfOnly).flatMap(p=>p.books):[];o.forEach((m,i)=>at.set(m.id,i));
  return inOrder([...PICK],at);
}
$('#pickDl').onclick=async()=>{
  if(PJOB&&!PJOB.done){PJOB.stop=true;return;}
  if(!PICK||!dlOn()) return;
  const have=await dlHave(),ids=pickOrder().filter(x=>!have.has(x));if(!ids.length) return;
  const job=PJOB={done:false,stop:false,msg:''};
  if(await dlRun(ids,job,()=>{if(PJOB===job) markPicks();})) new Set(ids.map(x=>{const m=META.find(b=>b.id===x);return m&&shelfOf(m);})).forEach(dlHandle);
};
$('#pickRm').onclick=async()=>{
  if(!PICK||!dlOn()||(PJOB&&!PJOB.done)) return;
  const have=await dlHave(),ids=pickOrder().filter(x=>have.has(x));if(!ids.length) return;
  for(const x of ids) await DL.del(x);
  new Set(ids.map(x=>{const m=META.find(b=>b.id===x);return m&&shelfOf(m);})).forEach(dlHandle);
  toast(`Removed ${plural(ids.length,'book')} from this device`);await dlSync();if(!setMClosed()) dlRender();
};
$('#pickSlim').onclick=()=>{if(PICK&&!(PJOB&&!PJOB.done)) openSlim(pickOrder());};
$('#pickDel').onclick=async()=>{
  const trs=PICK&&await trashBooks([...PICK]);if(!trs) return; // a "yes" refused keeps the picks
  endPick();renderShelf();movedToTrash(trs.length>1?trs:trs[0],trs.length>1?`Moved ${trs.length} books to Trash`:undefined);
};

/* ================= import ================= */
let pending=null; // {name, blocks, hint, author, source}
function openModal(id){$(id).classList.remove('hidden');}
function closeModal(id){$(id).classList.add('hidden');}
// A tap outside or Escape: Book details and Settings save (Details closes quietly when nothing changed), the Add dialog
// keeps its draft, the rest cancel.
function dismiss(m){
  if(m.id==='detM'&&detNow()!==detWas) $('#dSave').click();
  else if(m.id==='setM') $('#sSave').click();
  else if(m.id==='shelfM'&&$('#shName').value.trim()!==shWas.trim()) $('#shSave').click(); // a name typed: saved like Save
  else{if(m.id==='importM') impDraft=true;closeModal('#'+m.id);}
}
// A tap outside starts and ends on the backdrop: a press inside that ends there (selecting a field's text) isn't one.
document.querySelectorAll('.modal').forEach(m=>{
  let down=false,up=false;
  m.addEventListener('pointerdown',e=>{down=e.target===m;});
  m.addEventListener('pointerup',e=>{up=e.target===m;});
  m.addEventListener('click',e=>{if(e.target.closest('[data-cancel]')) closeModal('#'+m.id); else if(e.target===m&&down&&up) dismiss(m);down=up=false;});
});
// A tap outside keeps what's in the Add dialog for the next time Add opens it. Cancel and adding a book drop it, and a
// deep link or a dropped file opens the dialog fresh.
let impDraft=false;
const resumeImport=()=>{if(!impDraft) return openImport();impDraft=false;openModal('#importM');};
function openImport(file){
  pending=null;impDraft=false;$('#paste').innerHTML='';$('#link').value='';$('#paste').classList.add('empty');['#fTitle','#fAuthor','#fWritten'].forEach(s=>{$(s).value='';});
  $('#fTitle').placeholder='Detected automatically';$('#fAuthor').placeholder='Optional';$('#fWritten').placeholder='e.g. July 2023';
  $('#det').textContent='';$('#detMiss').textContent='';$('#impErr').classList.add('hidden');renderPending();openModal('#importM');
  if(file) loadFile(file); else setTimeout(()=>$('#paste').focus(),50);
}
$('#pickFile').onclick=()=>$('#file').click();
// One file goes through the review step; several go straight to the shelf.
const addFiles=fs=>{if(fs.length===1) loadFile(fs[0]); else if(fs.length) addMany(fs);};
$('#file').onchange=e=>{const fs=[...e.target.files];e.target.value='';addFiles(fs);};
const dz=$('#dz');
['dragenter','dragover'].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.add('over');}));
['dragleave','drop'].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.remove('over');}));
dz.addEventListener('drop',e=>{e.stopPropagation();addFiles([...e.dataTransfer.files]);});
function renderPending(){
  $('#dzHint').innerHTML=pending?`<span class="chipf">${esc(pending.name)}<button aria-label="Remove file" id="rmFile">✕</button></span>`:'PDF, .txt, .md, .html or a Kindle notebook — or drop them here';
  if(pending) $('#rmFile').onclick=()=>{pending=null;renderPending();detect();};
}
const nameTitle=n=>n.replace(/\.[^.]+$/,'').replace(/^\d{6,}_/,'').replace(/[_-]+/g,' ').trim();
async function pdfBlocks(file){
  if(!window.pdfjsLib) throw new Error('pdf.js missing');
  pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
  const pages=[];for(let i=1;i<=pdf.numPages;i++){const pg=await pdf.getPage(i);pages.push((await pg.getTextContent()).items);}
  let info={};try{info=(await pdf.getMetadata()).info||{};}catch(e){}
  const L=linesFromPages(pages);const blocks=blocksFromLines(L.lines);
  if(blocks.length<2) throw new Error('no text');
  const mt=(info.Title||'').trim();const okT=mt&&!/^(untitled|microsoft word|document\d*|.*\.(pdf|docx?))$/i.test(mt)&&mt.length<160;
  return {blocks,hint:okT?mt:(L.titleHint||nameTitle(file.name)),author:(info.Author||'').trim().length<80?(info.Author||'').trim():'',source:L.source};
}
// A file → {blocks, hint, author, source, …}. A Kindle notebook export also sets `kindle`, the book's id: it comes from
// the export's own title and author, so a newer export of the same book merges into it.
async function readFile(f){
  if(/\.pdf$/i.test(f.name)||f.type==='application/pdf') return pdfBlocks(f);
  const t=await f.text();
  if(isKindleNotebook(t)){const k=kindleNotebook(t);return {blocks:k.blocks,title:k.title,hint:k.title,author:k.author,source:'',kindle:'k'+hash((k.title+'|'+k.author).toLowerCase())};}
  return {blocks:/\.html?$/i.test(f.name)||/^\s*</.test(t)?htmlToBlocks(t):mdToBlocks(t),hint:nameTitle(f.name),author:'',source:''};
}
async function loadFile(f){
  $('#impErr').classList.add('hidden');$('#dzHint').textContent='Loading '+f.name+'…';
  try{pending=Object.assign({name:f.name},await readFile(f));}
  catch(e){console.error(e);pending=null;impErr(/pdf\.js/.test(e.message)?"The PDF reader didn't load. Try again, or paste the text instead.":"Couldn't read any text from that file. If it's a scanned PDF, paste the text instead.");}
  renderPending();detect();
}
// The source plus whatever the review step's fields override → a finalized doc, or an error message.
function finalizeSource(s,o){
  const d=finalize(s.blocks,Object.assign({title:s.title,hint:s.hint,author:s.author,written:s.written,source:s.source,verbatim:!!s.kindle},o));
  if(s.kindle){if(!d.blocks.some(b=>b.kh)) return {err:'That Kindle notebook has no highlights.'};d.id=s.kindle;}
  else if(d.words<20&&!d.blocks.some(b=>b.t==='img')) return {err:'That looks too short to read — paste the full text.'};
  return {d};
}
const plural=(n,w)=>`${n} ${w}${n===1?'':'s'}`;
async function addMany(files){
  $('#impErr').classList.add('hidden');toast(`Adding ${plural(files.length,'file')}…`);
  const n={added:0,merged:0,same:0,failed:0};
  for(const [i,f] of files.entries()){
    $('#dzHint').textContent=`Adding ${i+1} of ${files.length}…`;
    try{const s=await readFile(f),{d}=finalizeSource(s);if(!d){n.failed++;continue;}n[await addDoc(d,{kindle:!!s.kindle,quiet:true})]++;}
    catch(e){console.error(e);n.failed++;}
  }
  closeModal('#importM');renderPending();if(!DOC) renderShelf();
  const msg=[n.added&&`added ${plural(n.added,'book')}`,n.merged&&`merged ${n.merged}`,n.same&&`${n.same} already on the shelf`,n.failed&&`${n.failed} couldn't be read`].filter(Boolean).join(' · ');
  toast(msg[0].toUpperCase()+msg.slice(1));
}
function impErr(m){const e=$('#impErr');e.textContent=m;e.classList.remove('hidden');}
// rich paste
const pasteBox=$('#paste');
function blocksToHTML(blocks){
  let h='';const stack=[];
  const close=d=>{while(stack.length>d)h+='</li></'+stack.pop()+'>';};
  blocks.forEach(b=>{
    if(b.t==='li'){
      const d=b.depth||0;
      close(d+1);
      if(stack.length===d+1&&stack[d]!==b.list) close(d);
      if(stack.length===d+1) h+='</li><li>'; else while(stack.length<d+1){h+=`<${b.list}><li>`;stack.push(b.list);}
      h+=inlineHTML(b,true);return;
    }
    close(0);
    if(b.t==='h') h+=`<h${b.level||2}>${inlineHTML(b,true)}</h${b.level||2}>`;
    else if(b.t==='quote') h+=`<blockquote><p>${inlineHTML(b,true)}</p></blockquote>`;
    else if(b.t==='code') h+=`<pre>${esc(b.text)}</pre>`;
    else if(b.t==='img') h+=`<figure><img src="${esc(b.src)}" alt="${esc(b.alt||'')}">${b.caption?`<figcaption>${esc(b.caption)}</figcaption>`:''}</figure>`;
    else if(b.t==='hr') h+='<hr>';
    else h+=`<p>${inlineHTML(b,true)}</p>`;
  });
  close(0);return h;
}
// ≤1400 px (max); a data URL over ~600 KB is redone at 1000 px (or max, if smaller) / q-0.15 so one image never breaks a 700 KB storage chunk
function shrinkImage(file,max=1400,q=.85){return new Promise(res=>{const fr=new FileReader();fr.onload=()=>{const img=new Image();img.onload=()=>{const draw=(max,q)=>{const s=Math.min(1,max/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',q);};let u=draw(max,q);if(u.length>600*1024)u=draw(Math.min(max,1000),q-.15);res(u);};img.onerror=()=>res(null);img.src=fr.result;};fr.readAsDataURL(file);});}
function insertAtCaret(html){
  const sel=getSelection();let r=sel.rangeCount?sel.getRangeAt(0):null;
  if(!r||!pasteBox.contains(r.commonAncestorContainer)){r=document.createRange();r.selectNodeContents(pasteBox);r.collapse(false);}
  r.deleteContents();const frag=r.createContextualFragment(html);const last=frag.lastChild;r.insertNode(frag);
  if(last){const r2=document.createRange();r2.setStartAfter(last);r2.collapse(true);sel.removeAllRanges();sel.addRange(r2);}
}
async function insertClip(html,txt,imgs){
  let out='';
  if(html&&html.trim()) out=blocksToHTML(htmlToBlocks(html));
  else if(txt) out=blocksToHTML(mdToBlocks(txt));
  if(!out.trim()||(!html&&imgs.length)) for(const f of imgs){const u=await shrinkImage(f);if(u) out+=`<figure><img src="${u}" alt=""></figure>`;}
  if(out) insertAtCaret(out);
  pasteBox.classList.toggle('empty',!pasteBox.textContent.trim()&&!pasteBox.querySelector('img'));
  detect();
}
pasteBox.addEventListener('paste',async e=>{
  const cd=e.clipboardData;if(!cd) return;
  e.preventDefault();
  const c=clipOf(cd.getData('text/html'),cd.getData('text/plain'),firstUri(cd.getData('text/uri-list')),[...(cd.files||[])].filter(f=>/^image\//.test(f.type)));
  const url=canImportLinks()&&clipLink(c);
  if(url){$('#link').value=url;importLink(url);return;}
  await insertClip(c.html,c.txt,c.imgs);
});
pasteBox.addEventListener('input',()=>{pasteBox.classList.toggle('empty',!pasteBox.textContent.trim()&&!pasteBox.querySelector('img'));clearTimeout(detect.t);detect.t=setTimeout(detect,500);});
function currentSource(){
  if(pending) return pending;
  if(!pasteBox.textContent.trim()&&!pasteBox.querySelector('img')) return null;
  return {blocks:htmlToBlocks(pasteBox.innerHTML),hint:'',author:'',source:''};
}
function detect(){
  const s=currentSource();const det=$('#det');
  if(!s){det.textContent='';$('#detMiss').textContent='';$('#fTitle').placeholder='Detected automatically';return;}
  const d=finalize(s.blocks,{title:s.title,hint:s.hint,author:s.author,written:s.written,source:s.source,verbatim:!!s.kindle});
  const c={li:0,img:0,h:0};d.blocks.forEach(b=>{if(c[b.t]!==undefined)c[b.t]++;});const kh=d.blocks.filter(b=>b.kh).length;
  det.innerHTML=`Found <b>${esc(d.title)}</b>${d.author?` by <b>${esc(d.author)}</b>`:''}${d.written?`, written <b>${esc(d.written)}</b>`:''} · ${d.words.toLocaleString()} words · ${d.sections.length} section${d.sections.length===1?'':'s'}${c.li?` · ${c.li} list items`:''}${c.img?` · ${c.img} image${c.img>1?'s':''}`:''}${d.notes.length?` · ${d.notes.length} notes`:''}${kh?` · ${plural(kh,'Kindle highlight')}`:''}${s.note?`<br>${esc(s.note)}.`:''}`;
  $('#fTitle').placeholder=d.title;$('#fAuthor').placeholder=d.author||'Optional';$('#fWritten').placeholder=d.written||'e.g. July 2023';
  renderMissing(s);
}
// After a link import, the page's text inside the article that the import lacks (missingText, kept to span 'in': the
// blocks before or after the article are mostly page clutter). Nothing is added unless he taps: Add puts one back in
// its page position (insertGaps), Add all every one. s.page is the page as Readability got it (importArticle).
let missOpen=true;
function renderMissing(s){
  const box=$('#detMiss');
  if(!s.page||s!==pending){box.textContent='';return;}
  const gaps=missingText(s.page,s.blocks).filter(g=>g.span==='in');
  if(!gaps.length){box.innerHTML='<p class="miss-ok">All the page’s text came through.</p>';return;}
  const put=list=>{s.blocks=insertGaps(s.blocks,pageBlocks(s.page),list);detect();};
  box.innerHTML=`<details class="miss"${missOpen?' open':''}><summary>${plural(gaps.length,'passage')} on the page didn’t come through</summary><ul>${gaps.map((g,i)=>`<li><span>${esc(g.text)}</span><button class="chip" type="button" data-i="${i}" aria-label="Add this passage">Add</button></li>`).join('')}</ul>${gaps.length>1?'<button class="chip" type="button" id="missAll">Add all</button>':''}</details>`;
  box.querySelector('details').ontoggle=e=>{missOpen=e.target.open;};
  box.querySelector('ul').onclick=e=>{const b=e.target.closest('[data-i]');if(b) put([gaps[+b.dataset.i]]);};
  const all=$('#missAll');if(all) all.onclick=()=>put(gaps);
}
$('#impGo').onclick=async()=>{
  const s=currentSource();
  if(!s){impErr('Choose a file or paste something first.');return;}
  const {d,err}=finalizeSource(s,{title:$('#fTitle').value.trim()||s.title,author:$('#fAuthor').value.trim()||s.author,written:$('#fWritten').value.trim()||s.written});
  if(err){impErr(err);return;}
  await addDoc(d,{kindle:!!s.kindle});closeModal('#importM');
};
// Adds a finalized doc and opens it (quiet: neither opens nor toasts, for a batch). A Kindle notebook's kh blocks become
// its highlights, and a newer export of a Kindle book on the shelf merges into it. → 'added', 'merged' or 'same'.
async function addDoc(d,{kindle,quiet}={}){
  const hl=kindleHighlights(d,Date.now());
  d.id=d.id||hash(JSON.stringify(d.blocks.map(b=>b.text||b.src)).slice(0,200000))+hash(d.title);
  if(META.some(m=>m.id===d.id)){
    const r=kindle?await mergeInto(d,hl,quiet):null;
    if(!quiet){toast(r?mergedText(r):kindle?'No new highlights — opening it':'Already on your shelf — opening it');openBook(d.id);}
    return r?'merged':'same';
  }
  // The same text added again while its old copy is in the Trash: the old copy comes back, marks and all (the Trash keeps
  // it 30 days). A newer export of a Kindle notebook in the Trash then merges into it, as it would on the shelf.
  const gone=(await DB.all('trash:')).find(e=>e.kind==='book'&&e.bookId===d.id);
  if(gone&&!(await restoreEntry(gone))){
    const r=kindle?await mergeInto(d,hl,quiet):null;
    if(!quiet){toast('Restored from the Trash'+(r?' · '+mergedText(r):''));openBook(d.id);}
    return 'added';
  }
  d.added=Date.now();
  const used=META.slice().sort((a,b)=>b.added-a.added).slice(0,3).map(m=>m.color);let c=META.length%COVERS.length;while(used.includes(c))c=(c+1)%COVERS.length;d.color=c;
  // The state holds no place, progress or checkpoints: a device whose shelf is behind (offline since before another one
  // added this text) can't tell a new book from one read elsewhere, and a whole state's fields overwrite the stored ones.
  // Readers take a missing one as the start.
  const st={hl,opened:Date.now()};
  await DB.put('doc:'+d.id,d);await DB.put('state:'+d.id,st);const m=metaFor(d,st);await DB.put('meta:'+d.id,m);META.push(m);
  untrashBook(d.id); // the same text added again while its old copy is in the Trash
  if(!quiet) openBook(d.id);
  return 'added';
}
const mergedText=r=>`Merged: ${plural(r.added,'new highlight')}${r.dropped?` · ${r.dropped} no longer in the notebook`:''}${Object.entries(r.recoloured).map(([c,n])=>` · ${n} moved to ${meaning(c)}`).join('')}`;
// A newer export of a Kindle book on the shelf: the book is rebuilt from it and keeps its highlights (see mergeKindle)
// and what Details can edit. → {added, dropped, recoloured}, or null when the export holds nothing new. An open book is reloaded.
async function mergeInto(d,hl,quiet){
  const id=d.id,open=!!(DOC&&DOC.id===id);
  if(open){keepPos();await saveState(true);}
  const old=open?DOC:await DB.get('doc:'+id),st=(open?{...ST,hl:HL}:await DB.get('state:'+id))||{hl:[],pos:0,maxP:0,done:[]};
  const before=marksSnap(st);
  const added=new Set((st.pc||[]).map(p=>p.id)),onPic=h=>h.img&&added.has(h.segs[0].pid),picHls=(st.hl||[]).filter(onPic); // a highlight on an added picture stays with it
  const r=old?mergeKindle(old,(st.hl||[]).filter(h=>!onPic(h)),d,hl):{hl,added:hl.length,dropped:0,recoloured:{}};
  if(r.same) return null;
  if(old) ['added','color','title','author','written','writtenSort','source'].forEach(k=>{d[k]=old[k];}); else d.added=Date.now();
  st.hl=r.hl.concat(picHls);
  if(r.map&&st.pc) st.pc=movePics(st.pc,old.blocks,r.map,d.blocks);
  if(r.map) st.bm=(st.bm||[]).filter(b=>r.map[b.pid]).map(b=>({...b,pid:r.map[b.pid]})); // a bookmark follows its passage to the new id, or goes with it
  await DB.put('doc:'+id,d);await pushMarks(id,st,before); // the highlights that changed, added or dropped, each on its own
  if(open){HL=st.hl;ST.hl=HL;ST.bm=st.bm||[];ST.pc=st.pc||[];MARKED=marksSnap({hl:HL,bm:ST.bm,pc:ST.pc});} // the open book is reloaded by the caller
  const m=metaFor(d,st);META=META.filter(x=>x.id!==id).concat(m);await DB.put('meta:'+id,m);
  if(open&&quiet) await openBook(id);
  return {added:r.added,dropped:r.dropped,recoloured:r.recoloured};
}
// drop anywhere
let dragDepth=0;
addEventListener('dragenter',e=>{if(e.dataTransfer&&[...e.dataTransfer.types].includes('Files')&&$('#importM').classList.contains('hidden')){dragDepth++;$('#dropAll').classList.add('on');}});
addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)$('#dropAll').classList.remove('on');});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();dragDepth=0;$('#dropAll').classList.remove('on');const fs=[...((e.dataTransfer&&e.dataTransfer.files)||[])];
  if(!fs.length||!$('#importM').classList.contains('hidden')) return;if(fs.length>1) addMany(fs); else openImport(fs[0]);});

/* ================= details ================= */
let detId=null,detWas='';
// what the fields and the cover pick hold, so a tap outside can tell whether there is anything to save
const detNow=()=>{const p=$('#dCover [aria-pressed="true"]');return ['#dTitle','#dAuthor','#dWritten','#dSource'].map(s=>$(s).value.trim()).concat(p?p.dataset.c:'',$('#dShelf').value,detScore).join('\n');};
// Score in Details: five stars, two hearts and Clear, held here until Save (or a tap outside) like the other fields; Size is worked out
// from the length (sizeOf), nothing stored
let detScore=0;
function drawScore(){
  $('#dScore .sc-stars').innerHTML=scorePickHTML(detScore);
  $('#dScoreNote').textContent=detScore?scoreMeaning(detScore):'Not scored';
  $('#dScoreClear').classList.toggle('hidden',!detScore);
}
$('#dScore').onclick=e=>{
  const b=e.target.closest('[data-score]');if(b){detScore=+b.dataset.score;drawScore();return;}
  if(e.target.closest('#dScoreClear')){detScore=0;drawScore();$('#dScore .sc-star').focus();}
};
async function openDetails(id){
  detId=id;const m=META.find(x=>x.id===id);if(!m)return;
  $('#dTitle').value=m.title;$('#dAuthor').value=m.author;$('#dWritten').value=m.written;$('#dSource').value=m.source;renderDone(m);
  // a Kindle notebook keeps its ruled-paper cover, so it has no binding to pick
  $('#dCoverRow').classList.toggle('hidden',isKindleId(id));
  $('#dCover').innerHTML=COVERS.map(([bc],i)=>`<button type="button" class="cv-sw" data-c="${i}" aria-pressed="${i===coverIdx(m)}" aria-label="${COVER_NAMES[i]}" title="${COVER_NAMES[i]}" style="--c:${bc}"></button>`).join('');
  $('#dShelf').innerHTML=[...shelves(),{id:'',name:'Unsorted'}].map(s=>`<option value="${esc(s.id)}"${s.id===shelfOf(m)?' selected':''}>${esc(s.name)}</option>`).join('');
  detScore=m.score||0;drawScore();
  const z=sizeOf(m.words),chap=!z&&m.words===0&&!!DL;$('#dSizeRow').classList.toggle('hidden',!z&&!chap);$('#dSizeMins').classList.toggle('hidden',!z);
  if(z){$('#dSizeName').textContent=z.name;$('#dSizeMeta').textContent=`${m.words.toLocaleString()} word${m.words===1?'':'s'}`;$('#dSizeMins').textContent=fmtMins(z.mins);}
  else if(chap){ // a manga chapter: its size where this device keeps it (Settings, Space on this device), signed in only
    $('#dSizeName').textContent='';$('#dSizeMeta').textContent='';$('#dSizeMins').textContent='';
    DL.list().then(list=>{if(detId!==id) return;const r=list.find(x=>x.id===id);$('#dSizeName').textContent=r?`${mbOne(r.bytes||0)} on this device`:"Not in this device's downloads";}).catch(()=>{});
  }
  $('#dSlimRow').classList.toggle('hidden',!slimmable([id]).length);
  detWas=detNow();undoOff();openModal('#detM');
}
// Date written quick picks: Today, Yesterday, and a calendar chip with a transparent native date input lying over it,
// so one tap opens the phone's own picker (iOS has no showPicker() for dates). The date is written the way link import
// writes a published one ("October 23, 2026"), which parseDate sorts.
const CAL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
document.querySelectorAll('.dq').forEach(q=>{
  const f=$('#'+q.dataset.for);
  q.innerHTML=`<button type="button" class="chip" data-ago="0">Today</button><button type="button" class="chip" data-ago="1">Yesterday</button><span class="chip dq-cal">${CAL}<input type="date" aria-label="Pick a date"></span>`;
  q.onclick=e=>{const b=e.target.closest('[data-ago]');if(!b) return;const d=new Date();d.setDate(d.getDate()-b.dataset.ago);f.value=published(d);};
  const cal=q.querySelector('input'),pick=()=>{const [y,m,d]=cal.value.split('-').map(Number);if(d) f.value=published(new Date(y,m-1,d));}; // local midnight, not UTC
  cal.addEventListener('pointerdown',()=>{cal.value='';}); // so it opens on today
  cal.addEventListener('click',()=>{try{cal.showPicker();}catch(e){}}); // desktop browsers; a tap opens it on phones
  cal.addEventListener('input',pick);cal.addEventListener('change',pick);
});
$('#dCover').onclick=e=>{const b=e.target.closest('[data-c]');if(b) $('#dCover').querySelectorAll('[data-c]').forEach(x=>x.setAttribute('aria-pressed',x===b));};
function renderDone(m){
  $('#dState').textContent=m.finished?'✓ Finished':`Reading · ${Math.round(m.progress*100)}%`;
  $('#dFinish').textContent=m.finished?'Mark as reading':'Mark as finished';
}
// A manual override of the automatic finish. Mark as finished: done, at 100%. Mark as reading: progress goes back to
// the share of sections you'd reached, and finishing on its own again needs fresh reading time.
$('#dFinish').onclick=async()=>{
  const id=detId,m=META.find(x=>x.id===id),open=!!(DOC&&DOC.id===id),d=open?DOC:await DB.get('doc:'+id);if(!d||!m)return;
  const st=open?ST:((await DB.get('state:'+id))||{hl:[],pos:0,maxP:0,done:[]}),fin=!m.finished;
  if(fin){st.finished=true;st.maxP=1;}
  else{st.finished=false;st.readMs=0;st.maxP=Math.min(.99,(st.done||[]).length/Math.max(1,(d.sections||[]).length));}
  if(open){await saveState(true);onScroll();}
  else{await DB.putFields(id,{finished:st.finished,maxP:st.maxP,...(fin?{}:{readMs:0})});const nm=metaFor(d,st);META=META.filter(x=>x.id!==id).concat(nm);await DB.put('meta:'+id,nm);renderShelf();}
  renderDone(META.find(x=>x.id===id));toast(fin?'Marked as finished':'Marked as reading');
};
$('#dSave').onclick=async()=>{
  const d=DOC&&DOC.id===detId?DOC:await DB.get('doc:'+detId);if(!d)return;
  const fields=()=>JSON.stringify([d.title,d.author,d.written,d.writtenSort,d.source,d.color]),was=fields();
  d.title=$('#dTitle').value.trim()||d.title;d.author=$('#dAuthor').value.trim();d.written=$('#dWritten').value.trim();d.writtenSort=parseDate(d.written);
  const src=$('#dSource').value.trim();d.source=/^https?:\/\//i.test(src)?src:'';
  const pick=$('#dCover [aria-pressed="true"]');if(pick&&!isKindleId(d.id)) d.color=+pick.dataset.c;
  if(fields()!==was) await DB.put('doc:'+d.id,bareDoc(d),{head:isPages(d)}); // a chapter's pages aren't sent again; only the shelf changed: no doc write
  // the shelf goes in the reading state (the open book's saves on its own); a state that can't be read isn't overwritten
  const open=!!(DOC&&DOC.id===d.id),sh=$('#dShelf').value,st=open?ST:await DB.get('state:'+d.id);
  if(st&&((st.shelf||'')!==sh||(st.score||0)!==detScore)){
    const f={};if((st.shelf||'')!==sh){st.shelf=sh;f.shelf=sh;}if((st.score||0)!==detScore){st.score=detScore;f.score=detScore;}
    if(open) saveState(); else DB.putFields(d.id,f);
  }
  const m=metaFor(d,st||{hl:[],shelf:sh,score:detScore});META=META.filter(x=>x.id!==m.id).concat(m);await DB.put('meta:'+m.id,m);
  closeModal('#detM');toast('Details saved');
  if(DOC&&DOC.id===d.id){DOC=d;buildReader();} else renderShelf();
};
function armed(btn,label){
  if(btn.dataset.armed){clearTimeout(+btn.dataset.armed);delete btn.dataset.armed;btn.textContent=btn.dataset.orig;return true;}
  btn.dataset.orig=btn.textContent;btn.textContent=label;
  btn.dataset.armed=setTimeout(()=>{btn.textContent=btn.dataset.orig;delete btn.dataset.armed;},3500);return false;
}
// Deleting highlights or notes needs "yes" typed in a dialog; resolves true only then. plain: a change that deletes
// nothing asks the same question without the typing, and its button isn't red.
let cfDone=null,cfPlain=false;
const cfOk=()=>cfPlain||$('#cfInput').value.trim().toLowerCase()==='yes';
function confirmTyped(title,body,label,plain=false){
  return new Promise(res=>{
    cfPlain=plain;
    $('#cfH').textContent=title;$('#cfBody').textContent=body;$('#cfGo').textContent=label;$('#cfInput').value='';$('#cfGo').disabled=!plain;
    $('#cfInput').closest('label').classList.toggle('hidden',plain);$('#cfGo').classList.toggle('danger',!plain);$('#cfGo').classList.toggle('sea',plain);
    cfDone=v=>{cfDone=null;closeModal('#confirmM');res(v);};
    openModal('#confirmM');(plain?$('#cfGo'):$('#cfInput')).focus(); // synchronous, so iOS opens the keyboard when this runs from a tap
  });
}
$('#cfInput').addEventListener('input',()=>{$('#cfGo').disabled=!cfOk();});
$('#cfInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&cfOk()&&cfDone){e.preventDefault();cfDone(true);}});
$('#cfGo').onclick=()=>{if(cfOk()&&cfDone)cfDone(true);};
// Cancel, a tap outside or Escape all hide the dialog: that answers no
new MutationObserver(()=>{if($('#confirmM').classList.contains('hidden')&&cfDone)cfDone(false);}).observe($('#confirmM'),{attributes:true,attributeFilter:['class']});
const lossText=(n,nn)=>`${n} highlight${n===1?'':'s'}${nn?` and ${nn} note${nn===1?'':'s'}`:''}`;
const TRASH_NOTE='They go to the Trash, where you can restore them for 30 days.';
// A soft delete (trashBooks): with highlights "yes" typed, without them a second tap. The bin's drop does the same.
$('#dRemove').onclick=async e=>{
  const id=detId,m=META.find(x=>x.id===id);if(!m)return;
  if(!m.hl&&!armed(e.currentTarget,'Tap again to remove'))return;
  const trs=await trashBooks([id]);if(!trs) return;
  const open=!!(DOC&&DOC.id===id);if(open){clearTimeout(stT);keepPos();saveFields();closeStateWatch();DOC=null;} // saved without its shelf entry
  closeModal('#detM');movedToTrash(trs[0]);if(open) goShelf(); else renderShelf();
};
$('#dCopyLink').onclick=()=>{if(detId) copyText(fullUrl('book',detId),'Link copied');};
$('#barTitle').onclick=()=>DOC&&openDetails(DOC.id);

/* ================= reader ================= */
let blockIndex={},order={},secOf={},picIndex={}; // picIndex: the open book's picture blocks by id (order and secOf hold them too)
// The loading screen. It offers Cancel once a book takes long (BUSY_OUT ms): Back to where the reader was, or the shelf at launch.
const BUSY_OUT=4000;
let busyT=0;
function busy(on){clearTimeout(busyT);$('#busy').classList.toggle('hidden',!on);$('#busyOut').classList.add('hidden');if(on) busyT=setTimeout(()=>$('#busyOut').classList.remove('hidden'),BUSY_OUT);}
// The pages of a chapter that is still coming, over the screen: the one asked for and, in page view, the others as they arrive, to turn
// to by a swipe, a click or a key, as in the pager. A page not in yet has a slide that says so and becomes the page when it comes. They
// are only looked at: nothing of the book is open until it is whole, so no place, mark or progress can be saved from a part of it. The
// reader then opens at the page on screen, and this goes once the reader has drawn it (a picture not decoded yet would flash white
// between the two).
// PK: the chapter being shown: got (its chunks by number), n (how many), from (the page asked for: its chunk and block, once known),
// lead (the slides before that page: as many as the pages before it, or one when their number isn't known), back (those of them that are in,
// by their distance from it: -1 …), pages (it and those after it, without a gap), at (the slide on screen), moved (turned by the reader)
let peekN=0,PK=null;
const pkBox=$('#peek');
function peekShow(){pkBox.classList.remove('hidden');$('#busy').classList.add('peeking');}
// o: {src: a small copy to show first, pid: the block asked for, or pg: the page's number from 0 or 'last', more: false for that page alone}
function peekStart(o){
  peekOff();PK={...o,got:new Map(),n:0,from:null,lead:0,back:new Map(),pages:[],at:0,moved:false};
  pkBox.dir=pgRtl()?'rtl':'ltr';pkBox.classList.toggle('alone',o.more===false);
  if(!o.src) return;
  const k=PK,i=new Image();i.src=o.src;i.alt='';
  i.decode().then(()=>{if(PK!==k||k.pages.length) return;const s=document.createElement('div');s.className='pks';s.append(i);pkBox.replaceChildren(s);peekShow();},()=>{});
}
// a chunk has come: p {i, blocks}, n: how many the chapter has, numbered: its pages are pictures, which can be counted by their ids (not a lesson's)
function peekPart(p,n,numbered){
  const k=PK;if(!k) return;
  k.got.set(p.i,p);k.n=n;$('#busyN').textContent=n>1?` ${k.got.size} of ${n}`:'';
  const upTo=c=>{const l=[];for(;k.got.has(c);c++) l.push(...k.got.get(c).blocks);return {blocks:l,whole:c>=n,end:c};};
  // a run of text goes on into the next chunk unless a picture or the chapter's end closes it
  const closed=({blocks,whole})=>{const l=pagesOf({blocks});if(l.length&&l[l.length-1].text&&!whole) l.pop();return l;};
  const pics=p=>numbered&&p.blocks.every(x=>x.t==='img'),has=(p,pid)=>p.blocks.some(b=>b.id===pid);
  if(!k.from){
    const front=upTo(0),l=closed(front);
    if(k.pid){const at=pagesOf(p).find(x=>has(x,k.pid));if(at) k.from={c:p.i,pid:at.pid};} // a line of text: the page it is on
    else if(k.pg==='last'){const e=p.i===n-1&&pagesOf(p).pop();if(e) k.from={c:p.i,pid:e.pid};}
    else if(l.length&&l[l.length-1].at>=k.pg){const pid=l[pgOf(l,k.pg)].pid;k.from={c:[...k.got.values()].find(x=>has(x,pid)).i,pid};}
    else{const b=pics(p)&&p.blocks.find(x=>blockNo(x.id)===k.pg);if(b) k.from={c:p.i,pid:b.id};} // numbered from 0, as the app numbers them
    if(!k.from) return;
    const at=k.from.c<front.end?l.findIndex(x=>x.blocks.some(b=>b.id===k.from.pid)):-1,no=blockNo(k.from.pid);
    k.lead=k.more===false?0:at>=0?at:pics(k.got.get(k.from.c))&&no>=0?no:1;k.at=k.lead;
    if(at>=0) l.slice(0,k.lead).forEach((x,i)=>k.back.set(i-k.lead,x));
  }
  const r=upTo(k.from.c),l=closed({...r,blocks:r.blocks.slice(r.blocks.findIndex(b=>b.id===k.from.pid))}),was=k.pages.length,no=blockNo(k.from.pid);
  k.pages=k.more===false?l.slice(0,1):l;
  const late=[]; // pages before the one asked for that have come now
  if(k.lead&&pics(k.got.get(k.from.c))) for(const q of k.got.values()) if(pics(q)) for(const b of q.blocks){const i=blockNo(b.id)-no;if(i<0&&i>=-k.lead&&!k.back.has(i)){k.back.set(i,{pid:b.id,text:false,blocks:[b]});late.push(i);}}
  if(!k.pages.length) return;
  const whole=r.whole||k.more===false;
  if(!k.slides) k.slides=Array.from({length:k.lead},(_,i)=>peekSlide(k.back.get(i-k.lead)));
  else late.forEach(i=>peekSlide(k.back.get(i),k.slides[k.lead+i]));
  k.pages.slice(0,was).forEach((x,i)=>{if(x.below) pgBelow(k.slides[k.lead+i],x.below,true);}); // the lines below a page can go on in the next chunk
  for(let i=was;i<k.pages.length;i++) k.slides[k.lead+i]=peekSlide(k.pages[i],k.slides[k.lead+i]); // the first of them takes the slide that waited
  // The strip has its full length from the start, more slides than the chapter can need: Safari moves a strip that runs right to left by
  // what is added at its end, so each piece that came turned the page by itself (v97 to v106; Chrome stays put)
  if(!was){if(!whole) for(let i=k.slides.length,to=i+8*n+20;i<to;i++) k.slides.push(peekSlide());}
  else if(!whole&&k.slides.length===k.lead+k.pages.length) for(let i=0;i<50;i++) k.slides.push(peekSlide()); // very many small pages
  if(was){
    if(!k.slides[0].isConnected) return; // the first is still being decoded: they go in with it
    const add=k.slides.filter(s=>!s.isConnected);if(add.length){pkBox.append(...add);peekTo(k.at);}
    peekFill();return;
  }
  const first=()=>{if(PK!==k) return;pkBox.replaceChildren(...k.slides);peekShow();peekTo(k.at);peekFill();};
  if(k.pages[0].text){first();return;}
  const i=new Image();i.src=k.pages[0].blocks[0].src;i.alt='';pgSetImg(k.slides[k.lead],i);i.decode().then(first,first);
}
// a slide: of page p (its picture comes with peekFill), or of one not in yet; s: the slide that waited for it
function peekSlide(p,s=document.createElement('div')){
  s.className='pks'+(p?p.text?' txt':'':' wait');
  s.innerHTML=!p?'<p>Loading this page…</p>':p.text?'<div class="pkcard">'+p.blocks.filter(b=>b.les!=='a'&&!(b.les==='mean'&&prefs.lesQuiz)).map(b=>blockHTML(b,false,true).replace(/ id="h-[^"]*"/,'')).join('')+'</div>':'';
  if(p&&p.below) pgBelow(s,p.below,true);
  return s;
}
const peekTo=i=>{pkBox.scrollLeft=(pgRtl()?-1:1)*i*pkBox.clientWidth;};
const peekOf=i=>i<PK.lead?PK.back.get(i-PK.lead):PK.pages[i-PK.lead];
const peekAt=()=>Math.min(pkBox.children.length-1,Math.max(0,Math.round(Math.abs(pkBox.scrollLeft)/(pkBox.clientWidth||1))));
function peekFill(){ // the pages near the one on screen hold their picture, as in the pager
  if(!PK||!PK.pages.length) return;const at=peekAt();
  [...pkBox.children].forEach((s,i)=>{const p=peekOf(i),im=pgImg(s);if(!p||p.text) return;
    if(Math.abs(i-at)<=2){if(!im){const e=document.createElement('img');e.alt='';e.decoding='async';e.draggable=false;e.src=p.blocks[0].src;pgSetImg(s,e);}}else if(im) im.remove();});
}
let pkT=0,pkFinger=0;
pkBox.addEventListener('scroll',()=>{if(!PK||!PK.pages.length) return;pkT=performance.now();if(peekAt()!==PK.at){PK.at=peekAt();PK.moved=true;peekFill();}},{passive:true});
for(const k of ['touchstart','touchend','touchcancel']) pkBox.addEventListener(k,e=>{pkFinger=e.touches.length;pkT=performance.now();},{passive:true});
function peekGo(d){ // d pages on, or back
  if(!PK||!PK.pages.length||PK.more===false||pkBox.matches('.hidden,.done')) return;
  peekTo(Math.max(0,Math.min(pkBox.children.length-1,peekAt()+d)));
}
pkBox.onclick=e=>{const x=e.clientX/innerWidth,d=x<1/3?-1:x>2/3?1:0;if(d) peekGo(pgRtl()?-d:d);}; // the sides turn the page, as in the pager
// The chapter, d, is whole: a turn under way is let finish. → the page the reader should open at, if it isn't the one asked for
async function peekEnd(d){
  for(const end=performance.now()+3000;PK&&performance.now()<end&&(pkFinger||performance.now()-pkT<160);) await new Promise(r=>setTimeout(r,40));
  if(!PK||!PK.moved||!PK.from) return null;
  const l=pagesOf(d),a=l.findIndex(p=>p.blocks.some(b=>b.id===PK.from.pid)); // counted from the page asked for: the one on screen may not have come yet
  return a<0?null:l[Math.max(0,Math.min(l.length-1,a+peekAt()-PK.lead))].pid;
}
function peekOff(){peekN++;PK=null;pkFinger=0;pkBox.classList.add('hidden');pkBox.classList.remove('done');pkBox.replaceChildren();$('#busy').classList.remove('peeking');$('#busyN').textContent='';}
function peekDone(img){pkBox.classList.add('done');const n=++peekN,off=()=>{if(n===peekN) peekOff();};if(!img||$('#peek').classList.contains('hidden')) return off();Promise.race([img.decode().catch(()=>{}),new Promise(r=>setTimeout(r,800))]).then(off);}
// A book that didn't open leaves the screen as it was: the pager back on its page (it had gone to the next chapter's slide), and at launch the shelf, never a blank screen
function notOpened(forget){
  busy(false);peekOff();
  if(DOC){if(PGON&&pgLeaving){pgLeaving=false;pgAlign();}}
  else if($('#reader').classList.contains('hidden')&&!onShelf()&&!nbShown()&&!AN.isOpen()){if(forget) ls.set('last',null);show('shelf');renderShelf();} // forget: the next launch doesn't try the same book again
}
let openEnd=()=>{}; // ends the wait of whoever asked for the book now loading (openBook's answer)
function cancelOpen(byHand){if($('#busy').classList.contains('hidden')) return;openTok++;notOpened(true);openEnd(byHand===true);}
$('#busyOut').onclick=()=>cancelOpen(true);
// The last book asked for wins; one that was cancelled, or asked for before it, opens nothing when its read ends.
// → false when another book, or Back, took its place: its caller then leaves the screen and the address alone.
async function openBook(id,opts){
  const tok=++openTok;openEnd(false);
  try{return await Promise.race([openBookNow(id,opts,tok).then(()=>tok===openTok),new Promise(r=>{openEnd=r;})]);}
  catch(e){ // whatever went wrong, the loading screen goes
    console.warn('Opening a book',e);if(tok!==openTok) return false;
    if(DOC&&DOC.id===id){closeStateWatch();DOC=null;ST=null;HL=[];$('#reader').classList.add('hidden');} // half drawn
    notOpened(true);toast(`This book couldn’t be opened (${clip(String(e&&e.message||e),80)})`);toastWait(9000);return true;
  }
}
async function openBookNow(id,opts,tok){
  const fromShelf=onShelf(),nav=opts&&opts.nav;
  if(nbShown()) history.replaceState(Object.assign({},history.state,{y:scrollY}),''); // the Notebook's scroll, for Back (applyRoute)
  if(fromShelf&&shelfOnly) shelfBack={id:shelfOnly,y:scrollY};
  busy(true);peekOff();
  const t0=performance.now();
  // a book of pages that has to be fetched: the page asked for first (a bookmark's, or the one last read), then those after it
  const pages=(META.find(x=>x.id===id)||{}).words===0,pk=opts&&opts.peek;let see;
  if(pages&&!(META.find(x=>x.id===id)||{}).slim&&DB.kind==='cloud'&&!(opts&&opts.hl)&&(pgMode()||opts&&opts.pid)){
    see={at:pk?pk.at:-1,part:(p,n,numbered)=>{if(tok===openTok) peekPart(p,n,numbered);},
      begin:async()=>{ // asked only when the book isn't on this device
        if(opts&&opts.pid) return {pid:opts.pid};
        let pg=opts&&opts.pg;
        if(pg===undefined){const s=(await DB.states([id],{cached:true}).catch(()=>new Map())).get(id)||await DB.get('state:'+id).catch(()=>null);pg=s&&s.pg||0;}
        if(tok===openTok) peekStart({pg});
        return {pg};
      }};
    if(opts&&opts.pid) peekStart({pid:opts.pid,src:pk&&pk.src,more:pgMode()});
  }
  FURI=null;if(see) DB.states([id],{cached:true}).then(m=>{const s=m.get(id);if(tok===openTok&&s&&s.furi) FURI=s.furi;}).catch(()=>{}); // for a lesson read while the rest loads
  let d,thrown=false;
  try{d=await DB.get('doc:'+id,see&&{see});}catch(e){console.warn('Opening a book',e);thrown=true;} // a read that throws must not leave "Loading…" on screen
  if(tok!==openTok) return;
  if(!d){
    // a chapter taken off this device to save space (Settings, Space on this device), opened with no connection
    const gone=DB.kind==='cloud'&&navigator.onLine===false&&(META.find(x=>x.id===id)||{}).words===0,goneText=DB.kind==='cloud'&&navigator.onLine===false&&(META.find(x=>x.id===id)||{}).words>0;
    // no answer from the server (a read that failed or timed out, twice) is not the same as the book being missing
    const lost=thrown||!!(DB.unreached&&DB.unreached(id));
    toast(gone?'This chapter was removed from this device to save space. Connect to the internet to download it again.':goneText?'This book isn’t on this device. Connect to the internet to download it.':lost?'No answer from the server for that text. Check the connection and open it again.':"Couldn't find that text");if(gone||goneText||lost) toastWait(9000);
    notOpened();
    return;
  }
  if(DB.kind==='cloud'&&DL){DL.touch(id);const om=META.find(x=>x.id===id);if(om&&shelfOf(om)) dlHandle(shelfOf(om));} // this device opened it now (its copy, if it keeps one); a shelf read from is no longer for the first-chapters rule
  resetFind(id);
  // read first: the save timers expect DOC and ST together. The read is the state's first snapshot; the ones after it
  // (other devices' marks) go to onRemoteState while this book is open.
  const w=await DB.openState(id,(s,info)=>onRemoteState(id,s,info));
  const st=w.state||{hl:[],pos:0,maxP:0,done:[]};
  const onPage=await peekEnd(d); // swiped on while it loaded
  if(tok!==openTok){w.close();return;} // another book was asked for meanwhile, or Cancel
  if(onPage) opts={...opts,pid:onPage,pg:undefined};
  closeStateWatch(); // the book left behind
  const sm=META.find(x=>x.id===id);if(sm){st.shelf=sm.shelf||'';if(sm.score!==undefined) st.score=sm.score;} // a move or a score just before opening may not be in the state yet
  stWatch=w;
  // no place stored (a book just added here, see addDoc) is the start, already sent: landing there sends nothing, and a place
  // from another device, once its snapshot comes, is taken (adoptFields)
  FURI=st.furi||null;PICS.clear();DOC=withPics(withGone(d,st.hl,st.bm),st.pc);ST=st;ST.done=ST.done||[];if(!ST.pc) ST.pc=[];if(ST.pos===undefined) ST.pos=0;HL=ST.hl||[];if(!ST.bm) ST.bm=[];MARKED=marksSnap({hl:HL,bm:ST.bm,pc:ST.pc});SENT=fieldsOf(ST);serverSeen=w.state!==undefined||!w.fromCache;ST.opened=Date.now();landSeen=false;lastTick=Date.now();
  pgStart(d,opts);show('reader');buildReader();holdPos=PAGES&&!PGON;document.body.classList.remove('pgbars');busy(false);if(PGON) peekDone(PGI<PGS.length?pgImg(pgSlide(PGI)):null);nbWhole(d);
  if(DB.kind==='cloud'&&PAGES&&DB.docFrom){prefs.lastCh={ms:Math.round(performance.now()-t0),from:DB.docFrom(id)==='device'?'device':'server',mb:Math.round(d.blocks.reduce((a,b)=>a+(b.src||b.text||'').length,0)/104857.6)/10};savePrefs();} // Settings, Downloads: how the last chapter opened
  pgAhead();
  ls.set('last',id);
  if(nav!=='none'&&new URLSearchParams(location.search).get('book')!==id){
    if(nav==='replace') history.replaceState(history.state,'',appUrl('book',id)); // the entry keeps its mark (shelf-book), so Back and the reader's shelf button still step back to where reading began
    else history.pushState({own:fromShelf?'shelf-book':'book'},'',appUrl('book',id));
  }
  const h=opts&&opts.hl&&HL.find(x=>x.id===opts.hl);
  requestAnimationFrame(()=>{if(!DOC||DOC.id!==id) return; // Back before the first frame
    if(PGON){if(h&&!h.img) jumpTo(h);else if(opts&&opts.pid) pgLine(opts.pid);return;} // the pager is already on its page (pgSync); a text highlight, or a bookmarked line below a picture, is brought into view
    const bp=opts&&opts.pid&&bmEl(opts.pid)||opts&&opts.pg!==undefined&&PAGES&&bmEl(pgPid(pgAt()));
    const go=()=>{if(!DOC||DOC.id!==id) return;if(h)jumpTo(h);else if(bp)bp.scrollIntoView();else if(!DOC.slim){window.scrollTo(0,ST.pos||0);pgAlignScroll();}peekOff();holdPos=false;lastH=0;onScroll();};
    // pages have no height until decoded: restore the place once they have (at most 8 s), so it isn't clamped short; the place isn't saved meanwhile (holdPos), or a scroll clamped by the short page would overwrite it
    if(PAGES) Promise.race([Promise.all([...document.querySelectorAll('#col figure.fig img')].map(im=>im.decode().catch(()=>{}))),new Promise(r=>setTimeout(r,8000))]).then(go);else go();});
  saveState();
}
let FURI=null; // the open book's added furigana (ST.furi), set before its text is drawn, also while it loads
function inlineHTML(b,plain){
  const t=b.text||'',L=t.length,cl=x=>Math.max(0,Math.min(L,x));
  const cuts=new Set([0,L]);const marks=b.marks||[];
  marks.forEach(m=>{cuts.add(cl(m.s));cuts.add(cl(m.e));});
  const fns=plain?[]:(b.fns||[]);fns.forEach(f=>cuts.add(cl(f.at)));
  const hs=[];if(!plain)HL.forEach(h=>h.segs.forEach(s=>{if(s.pid===b.id){hs.push({s:s.s,e:s.e,h});cuts.add(cl(s.s));cuts.add(cl(s.e));}}));
  const wds=plain?[]:wordSpans(b);wds.forEach(w=>{cuts.add(cl(w.s));cuts.add(cl(w.e));}); // saved words (see vocabulary)
  const ruby=rubyOf(b,FURI);ruby.forEach(r=>{cuts.add(cl(r.s));cuts.add(cl(r.e));});
  const c=[...cuts].sort((a,z)=>a-z);let out='';
  const fnAt=p=>fns.filter(f=>cl(f.at)===p).map(f=>`<button class="fn" data-n="${f.n}" aria-expanded="false" aria-label="Note ${f.n}">${f.n}</button>`).join('');
  for(let i=0;i<c.length-1;i++){
    const a=c[i],z=c[i+1];out+=fnAt(a);
    if(ruby.some(r=>r.s===a)) out+='<ruby lang="ja">'; // the reading closes it; a highlight or a saved word sits inside, on the base
    let s=esc(t.slice(a,z));const act=marks.filter(m=>m.s<=a&&m.e>=z);
    if(act.some(m=>m.k==='code')) s=`<code>${s}</code>`;
    if(act.some(m=>m.k==='i')) s=`<em>${s}</em>`;
    if(act.some(m=>m.k==='b')) s=`<strong>${s}</strong>`;
    if(act.some(m=>m.k==='u')) s=`<u>${s}</u>`;
    const wd=wds.find(w=>w.s<=a&&w.e>=z);if(wd) s=`<span class="wd" data-w="${esc(wd.id)}" data-ws="${wd.s}">${s}</span>`;
    let cov=null;hs.forEach(x=>{if(x.s<=a&&x.e>=z)cov=x.h;});
    if(cov) s=`<mark class="hl c-${cov.color}${cov.note?' noted':''}" data-h="${cov.id}">${s}</mark>`;
    const ln=act.find(m=>m.k==='a');
    if(ln&&/^(https?:|mailto:)/i.test(ln.href)) s=`<a href="${esc(ln.href)}" target="_blank" rel="noopener noreferrer">${s}</a>`;
    out+=s;
    const r=ruby.find(x=>x.e===z);if(r) out+=`<rt>${esc(r.r)}</rt></ruby>`;
  }
  return out+fnAt(L);
}
function pickPulls(){
  const res={};let lastAt=-99;
  const imp=/^(Don't|Never|Be|Try|Use|Seek|Work|Take|Make|Have|Develop|Avoid|Begin|Start|Notice|Keep|Find|Ask|Err|When in doubt|Choose|Always|Remember)\b/;
  DOC.blocks.forEach((b,i)=>{
    if(b.t!=='p'||i-lastAt<6) return;
    const sents=b.text.match(/[^.!?]+[.!?]+["”']?/g)||[];let best=null,bs=0,off=0;
    sents.forEach(s=>{const tt=s.trim();const st=b.text.indexOf(tt,off);off=st+tt.length;const w=tt.split(/\s+/).length;
      if(w<5||w>16||/^[a-z(]/.test(tt)) return;let sc=1;if(imp.test(tt))sc+=2;if(w<=11)sc+=1;if(sc>bs){bs=sc;best={t:tt,s:st,e:st+tt.length};}});
    if(best&&bs>=4){res[b.id]=best;lastAt=i;}
  });
  return res;
}
const minsOf=w=>Math.max(1,Math.round(w/230));
const CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const PENCIL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const ZOOM='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
// A picture highlight marks a whole picture: {id, color, note, segs:[{pid, s:0, e:0}], img:true, at}. Its one seg names
// the picture block, so whatever sorts, groups or counts highlights by segs[0] takes it as it is, and its empty range
// keeps it out of every text block's marks. At most one per picture. The figure shows it (.pic, the colour, .noted).
const picHl=pid=>HL.find(h=>h.img&&h.segs[0].pid===pid);
const picCls=h=>h?` pic c-${h.color}${h.note?' noted':''}`:'';
let PAGES=false,holdPos=false,PGON=false,PGS=[]; // PAGES: the open book reads as pages (isPages in parse.js); PGON: the pager shows it (Pages mode, below); PGS: its pages (pagesOf)
// What a lesson's paragraph is (block.les, set by whoever makes the restore file): jp starts an item and exjp an example, each
// followed by its ro (romaji), words (word by word) and mean (the meaning); rule is an N5 lesson's rule; q and a are its question and answer
const LES=new Set(['jp','ro','mean','exjp','words','rule','q','a']);
function blockHTML(b,first,plain){
  const pid=`data-pid="${b.id}"`;
  // a page: no caption, no button, not focusable (a tap does nothing); the picture is already in memory, so not lazy
  if(b.t==='img'&&PAGES&&!plain) return `<figure class="fig" ${pid}><img ${PGON?'':`src="${esc(b.src)}" `}alt="${esc(b.alt||'Page '+pgNo(b.id))}" decoding="async" referrerpolicy="no-referrer"></figure>`;
  if(b.t==='h'){const lv=Math.min(4,Math.max(3,(b.level||2)-(DOC&&DOC.secLevel||1)+3));return `<h${lv} class="hp" id="h-${b.id}" ${pid}>${inlineHTML(b,plain)}</h${lv}>`;}
  if(b.t==='quote') return `<blockquote class="hp" ${pid}>${inlineHTML(b,plain)}</blockquote>`;
  if(b.t==='code') return `<pre class="hp" ${pid}>${esc(b.text)}</pre>`;
  if(b.t==='hr') return '<hr class="hr">';
  if(b.t==='img'){
    // in the reader a tap picks the picture (the toolbar); its corner button, shown while picked, opens the viewer
    const h=!plain&&picHl(b.id),cap=b.caption?`<figcaption>${esc(b.caption)}</figcaption>`:'';
    return `<figure class="fig${picCls(h)}" ${pid}${h?` data-h="${h.id}"`:''}${plain?'':' tabindex="0"'}><img ${picAttrs(b)} alt="${esc(b.alt||'')}" loading="lazy" referrerpolicy="no-referrer">${cap}${plain?'':`<button class="zoom" tabindex="-1" aria-label="View larger" title="View larger">${ZOOM}</button>${b.pic?'<button class="bkrm" type="button">Remove</button>':''}`}</figure>`;
  }
  const les=LES.has(b.les)?` les-${b.les}`:'';
  return `<p class="hp${first&&b.text.length>140&&/^[A-Za-z"“]/.test(b.text)?' first':''}${les}"${les&&/jp$/.test(b.les)?' lang="ja"':''} ${pid}>${inlineHTML(b,plain)}</p>`;
}
function listMark(b,depth){return b.list==='ol'?(b.num||1)+'.':(depth%2?'◦':'•');}
/* Series: books on one shelf that read in order, such as a novel split into chapters. A title with a chapter number
   ("Love Unseen · 2. The Letter") sorts by it, so 2 comes before 10; two or more books on a shelf sharing the text before
   the number make a series, and a numbered book reads in its own series (a shelf holding two novels keeps them apart).
   Books on the shelf without a number keep their place against the series as the shelf shows them (newest added
   first): before its first chapter there, or after its last (an "Illustrations" in front, an "Afterword" behind). A
   shelf with no series keeps its own order, newest added first. Unsorted has none. Every view shows a shelf's books in
   this order (shelfBooks), so chapters added later, in any order, fall into place (Nhat, 2026-12-08). */
const chapNum=t=>{const m=/^(.*?)\b(\d{1,4}(?:\.\d{1,2})?)[.):]\s+\S/.exec(t||'');return m?{n:+m[2],pre:m[1].trim()}:null;};
function seriesOf(id){
  const m=META.find(x=>x.id===id);if(!m) return null;
  const sh=shelfOf(m);if(!sh) return null;
  const l=META.filter(x=>shelfOf(x)===sh).sort((a,b)=>b.added-a.added); // the shelf's own order
  const groups=new Map();l.forEach(x=>{const c=chapNum(x.title);if(c) groups.set(c.pre,[...(groups.get(c.pre)||[]),{x,n:c.n}]);});
  const all=[...groups.values()].filter(g=>g.length>=2),inSeries=new Set(all.flatMap(g=>g.map(e=>e.x.id)));
  const best=all.find(g=>g.some(e=>e.x.id===id))||all.sort((a,b)=>b.length-a.length)[0]; // its own series, else the biggest
  let order=l,series=false,pre='';
  if(best){
    series=true;pre=chapNum(best[0].x.title).pre;
    const at=new Map(l.map((x,i)=>[x.id,i])),first=Math.min(...best.map(g=>at.get(g.x.id)));
    const rest=l.filter(x=>!inSeries.has(x.id));
    order=[...rest.filter(x=>at.get(x.id)<first),...best.slice().sort((a,b)=>a.n-b.n||b.x.added-a.x.added).map(g=>g.x),...rest.filter(x=>at.get(x.id)>first)];
  }
  const i=order.findIndex(x=>x.id===id);if(i<0||order.length<2) return null;
  return {series,pre,shelf:sh,ids:order.map(x=>x.id),name:shelfName(sh),pos:i+1,total:order.length,prev:order[i-1]||null,next:order[i+1]||null};
}
// A shelf's books in the order Next and Previous use, as parts: a series ({series: its name, books}) or a run of books in
// none ({series:'', books}). A shelf with two novels keeps each together, at its first book's place; Unsorted has no
// series. Export's checklist and its files read in this order.
const seriesName=pre=>(pre.replace(/[^·:|–—-]*$/,'').replace(/[\s·:|–—-]+$/,''))||pre.replace(/[\s·:|–—-]+$/,'');
function shelfParts(sh,src=META){
  const l=src.filter(x=>shelfOf(x)===sh).sort((a,b)=>b.added-a.added);
  if(!sh) return l.length?[{series:'',books:l}]:[];
  const groups=new Map();l.forEach(x=>{const c=chapNum(x.title);if(c) groups.set(c.pre,[...(groups.get(c.pre)||[]),{x,n:c.n}]);});
  const of=new Map([...groups].filter(([,g])=>g.length>=2).flatMap(([pre,g])=>g.map(e=>[e.x.id,{pre,g}]))),done=new Set(),out=[];
  const plain=x=>{const o=out[out.length-1];if(o&&!o.series) o.books.push(x);else out.push({series:'',books:[x]});};
  l.forEach(x=>{const e=of.get(x.id);if(!e) plain(x);else if(!done.has(e.g)){done.add(e.g);out.push({series:seriesName(e.pre),pre:e.pre,books:e.g.slice().sort((a,b)=>a.n-b.n||b.x.added-a.x.added).map(y=>y.x)});}});
  return out;
}
const shelfBooks=(sh,src)=>shelfParts(sh,src).flatMap(p=>p.books);
// a book's title in a link, without the shared text before the number up to its last separator ("Love Unseen · "; for
// "Pride · Chapter 2: …" only "Pride · ", so "Chapter 2: …" stays whole)
const ICO_LIST='<svg class="ico" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const ICO_RIB='<svg class="ico" viewBox="0 0 24 24" width="14" height="18" aria-hidden="true"><path d="M7 3.5h10v17l-5-4.2-5 4.2z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const seqTitle=(pre,t)=>{const p=pre.replace(/[^·:|–—-]*$/,'').trim();return p&&t.startsWith(p+' ')&&t.length>p.length+1?t.slice(p.length+1):t;};
function seriesHTML(){
  const sr=seriesOf(DOC.id);if(!sr) return {top:'',end:'',series:false,rest:DOC.title,next:false};
  const a=(b,cls,txt)=>`<a class="${cls}" href="${esc(appUrl('book',b.id))}" data-seq="${esc(b.id)}">${txt}</a>`;
  const t=b=>esc(seqTitle(sr.pre,b.title));
  return {
    top:sr.series?`<p class="seriesline">${sr.prev?`<a href="${esc(appUrl('book',sr.prev.id))}" data-seq="${esc(sr.prev.id)}" aria-label="Previous: ${esc(seqTitle(sr.pre,sr.prev.title))}">‹</a>`:'<span class="off">‹</span>'}<span><a class="sl-link" href="${esc(appUrl('shelf',sr.shelf))}" data-contents="${esc(sr.shelf)}">${ICO_LIST}<span>${esc(sr.name)}</span></a><span class="tail"> · ${sr.pos} of ${sr.total}</span></span>${sr.next?`<a href="${esc(appUrl('book',sr.next.id))}" data-seq="${esc(sr.next.id)}" aria-label="Next: ${esc(seqTitle(sr.pre,sr.next.title))}">›</a>`:'<span class="off">›</span>'}</p>`:'',
    // the end of a chapter: what most readers want next leads, full width and filled; Previous and Contents share a row under it
    end:`<nav class="seq" aria-label="${esc(sr.name)}">${sr.next?a(sr.next,'btn next',`<span>${t(sr.next)}</span> <span aria-hidden="true">→</span>`):''}${sr.prev?a(sr.prev,'btn ghost prev',`<span aria-hidden="true">←</span> <span>${t(sr.prev)}</span>`):''}<a class="btn ghost ct-link" href="${esc(appUrl('shelf',sr.shelf))}" data-contents="${esc(sr.shelf)}">${ICO_LIST}Contents</a></nav>`,
    series:sr.series,rest:sr.series?seqTitle(sr.pre,DOC.title):DOC.title,next:!!sr.next};
}
document.addEventListener('click',e=>{const c=e.target.closest('a[data-contents]');if(c&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.button){e.preventDefault();closeDrawers();openContents(c.dataset.contents);return;}const a=e.target.closest('a[data-seq]');if(!a||e.metaKey||e.ctrlKey||e.shiftKey||e.button) return;e.preventDefault();(async()=>{const pgm=PGON;if(DOC){keepPos();await saveState(true);}openBook(a.dataset.seq,pgm?{nav:'replace'}:undefined);})();}); // this book's place is kept first, as leaving for the shelf does
function buildReader(){
  const col=$('#col');blockIndex={};order={};secOf={};picIndex={};
  PAGES=isPages(DOC);PGS=PAGES?pagesOf(DOC):[];PGON=PAGES&&pgMode();col.classList.toggle('paged',PAGES);col.classList.toggle('one',PAGES&&DOC.sections.length<2);
  const S=DOC.sections,N=S.length,mins=minsOf(DOC.words),nPages=PGS.length-(DOC.slim?1:0),pgs=`${nPages} page${nPages===1?'':'s'}${DOC.slim?' kept':''}`;
  $('#barTitle').innerHTML=esc(DOC.title)+`<small>${PAGES?pgs:mins+' min'}</small>`;
  document.title=DOC.title+' · own-shelf';
  const sq=seriesHTML(),part=sq.rest!==DOC.title; // a chapter: the novel's name small over the chapter's own title, not one long title broken in three
  const tw=DOC.title.split(/\s+/),per=Math.ceil(tw.length/Math.min(3,tw.length)),lines=[];
  for(let i=0;i<tw.length;i+=per) lines.push(tw.slice(i,i+per).join(' '));
  if(part) lines.splice(0,lines.length,DOC.title.slice(0,-sq.rest.length).trim(),sq.rest);
  const hint=!PAGES&&!HL.length&&!META.some(m=>m.hl); // how to highlight: until the first highlight anywhere
  const by=(DOC.author?'by '+esc(DOC.author):'')+(DOC.source?`<a href="${esc(DOC.source)}" target="_blank" rel="noopener noreferrer">Original ↗</a>`:'');
  let h=`<header class="hero${sq.series?' ser':''}"><h1 class="${part?'part':DOC.title.length>34?'long':''}" title="Edit details">${lines.map((l,i)=>`<span class="ln">${part&&!i?esc(l).replace(/\s*[·:|–—-]$/,'<i class="dot">$&</i>'):esc(l)}</span>`).join('')}</h1>
    <p class="byline">${by}<button class="ed${by?'':' solo'}" aria-label="Edit details" title="Edit details">${PENCIL}</button></p>
    <div class="log">${DOC.written?`<span>Written <b>${esc(DOC.written)}</b></span>`:''}${PAGES?`<span><b>${nPages}</b> page${nPages===1?'':'s'}${DOC.slim?' kept':''}</span>`:`<span><b>${DOC.words.toLocaleString()}</b> words</span><span><b>${mins}</b> min</span>`}${PAGES&&N<2?'':`<span><b>${N}</b> section${N>1?'s':''}</span>`}${DOC.notes.length?`<span><b>${DOC.notes.length}</b> notes</span>`:''}</div>${sq.top}
    ${!hint?'':`<div class="howto">Select text${DOC.blocks.some(b=>b.t==='img')?' or tap a picture':''} to highlight in ${PICKS.map(c=>`<span class="sw" style="background:var(--${c[0]}S)" title="${esc(meaning(c[0]))}"></span>`).join('')} ${coarse?'':`· keys 1–${PICKS.length} work too`}</div>`}
    ${N>1?`<details class="toc-inline"${N<=12&&!sq.series?' open':''}><summary>Contents · ${N} sections</summary><ol class="tocl">${tocItems()}</ol></details>`:''}</header>`;
  if(DOC.slim) h+=`<p class="slimnote">${esc(slimText(DOC))}</p>`;
  const pulls=pickPulls();let idx=0,wordsAfter=DOC.words;
  S.forEach((s,si)=>{
    const bl=DOC.blocks.filter(b=>b.sec===si);
    const head=s.heading?bl.find(b=>b.id===s.heading):null;
    h+=`<div class="leg" id="sec-${si}" data-sec="${si}"><span class="n">${si+1}</span>${head?`<h2 class="hp" data-pid="${head.id}">${inlineHTML(head)}</h2>`:'<span class="orn" aria-hidden="true">❦</span>'}</div>`;
    if(head){blockIndex[head.id]=head;order[head.id]=idx++;secOf[head.id]=si;}
    let firstText=true,inList=false;
    bl.forEach(b=>{
      if(b===head) return;
      if(b.text!==undefined){blockIndex[b.id]=b;order[b.id]=idx++;secOf[b.id]=si;}
      else if(b.t==='img'){picIndex[b.id]=b;order[b.id]=idx++;secOf[b.id]=si;}
      if(b.t==='li'){
        if(!inList){h+='<div class="list" role="list">';inList=true;}
        const d=b.depth||0;h+=`<div class="hp li" role="listitem" style="--d:${d}" data-mark="${listMark(b,d)}" data-pid="${b.id}">${inlineHTML(b)}</div>`;
        firstText=false;return;
      }
      if(inList){h+='</div>';inList=false;}
      const pq=pulls[b.id];
      if(pq&&!firstText) h+=`<aside class="pull" aria-hidden="true">${esc(pq.t)}<button tabindex="-1" data-pq="${b.id}:${pq.s}:${pq.e}">Highlight this</button></aside>`;
      h+=blockHTML(b,firstText&&b.t==='p');
      if(b.text&&b.t!=='h') firstText=false;
    });
    if(inList) h+='</div>';
    wordsAfter-=s.words;
    if(si<N-1) h+=`<div class="cp${ST.done.includes(si)?' reached':''}" data-cp="${si}"><span class="dot">${CHECK}</span><span><b>Checkpoint ${si+1} of ${N-1}</b> · ${Math.round((si+1)/N*100)}% · about ${minsOf(wordsAfter)} min left</span><button class="nx" data-go="${si+1}">Next: ${esc(S[si+1].title)}</button></div>`;
  });
  if(DOC.notes.length){
    h+=`<section class="notes" id="notes"><h2>Notes</h2>`;
    DOC.notes.forEach(n=>{const b={id:n.id,text:n.text,marks:[],fns:[]};blockIndex[b.id]=b;order[b.id]=idx++;secOf[b.id]=-1;
      h+=`<div class="note" id="note-${n.n}"><span class="nn">${n.n||''}</span><p class="hp" data-pid="${b.id}">${inlineHTML(b)}</p></div>`;});
    if(DOC.thanks) h+=`<p class="thanks">${esc(DOC.thanks)}</p>`;
    h+='</section>';
  }
  h+=`<section class="land" id="land"><h2>The end.</h2><p id="landMsg"></p>${sq.end}<div class="acts"><button class="btn${sq.next?' ghost':''}" id="landCopy">Copy all highlights</button><button class="btn ghost" id="landOpen">Review them</button><button class="btn ghost" id="landExp">Export</button><button class="btn ghost" id="landShelf">Back to shelf</button></div></section>`;
  col.innerHTML=h;
  col.querySelectorAll('.pull button').forEach(btn=>btn.onclick=()=>{const [pid,s,e]=btn.dataset.pq.split(':');addHighlight([{pid,s:+s,e:+e}],'sun','','Highlighted');});
  col.querySelectorAll('figure.fig img').forEach(im=>{im.onerror=()=>{const f=im.closest('figure');f.innerHTML=`<span class="imgfail">This image can't load here${/^https?:/.test(im.src)?` · <a href="${esc(im.src)}" target="_blank" rel="noopener noreferrer">open it</a>`:''}</span>`;};});
  $('#landCopy').onclick=copyAll;$('#landOpen').onclick=()=>openDrawer('#drawer');$('#landShelf').onclick=goShelf;$('#landExp').onclick=()=>openExport('book');
  // updateCount shows these three once there is a highlight. A book of pictures never offers Copy or Export: a page's highlights stay in the Highlights drawer and the Notebook
  // The heading opens Details on every screen (phones hide the bar's title), on a plain tap only: not after selecting
  // its text. A mouse waits out a double click, which selects a word.
  const hd=col.querySelector('.hero h1');let ptr='',hdT=0;
  hd.onpointerdown=e=>{ptr=e.pointerType;};
  hd.onclick=e=>{clearTimeout(hdT);if(e.detail>1) return;hdT=setTimeout(()=>{if(DOC&&getSelection().isCollapsed) openDetails(DOC.id);},ptr==='mouse'?300:0);};
  col.querySelector('.hero .ed').onclick=()=>openDetails(DOC.id);
  updateCount();observeCheckpoints();lastH=0;pgSync();watchPics(col);
}
function tocItems(){
  return DOC.sections.map((s,i)=>{
    const n=HL.filter(h=>secOf[h.segs[0].pid]===i).length;
    return `<li><button class="toci${ST.done.includes(i)||ST.finished?' done':''}" data-go="${i}"><span class="tn">${i+1}</span><span class="tt${s.auto?' auto':''}">${esc(s.title)}</span><span class="tm">${minsOf(s.words)} min${n?`<i>✎ ${n}</i>`:''}</span></button>${s.subs.map(x=>`<button class="tocsub" data-goh="${x.id}">${esc(x.title)}</button>`).join('')}</li>`;
  }).join('')+(DOC.notes.length?`<li><button class="toci" data-gonotes><span class="tn">✱</span><span class="tt">Notes</span><span class="tm">${DOC.notes.length}</span></button></li>`:'');
}
// the drawer's way to the shelf's contents page: the series name, else the shelf's; nothing in Unsorted
function tocAll(){
  const m=META.find(x=>x.id===DOC.id),sh=m&&shelfOf(m);if(!sh) return '';
  const sr=seriesOf(DOC.id),name=sr&&sr.series&&seriesName(sr.pre);
  return `<a class="toc-all" href="${esc(appUrl('shelf',sh))}" data-contents="${esc(sh)}">${ICO_LIST}<span>${name?'All chapters of '+esc(name):'All books on '+esc(shelfName(sh))}</span><svg class="chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>`;
}
function renderToc(){
  const done=ST.finished?DOC.sections.length:ST.done.length;
  $('#tocSub').textContent=`${done} of ${DOC.sections.length} sections done · ${Math.round((ST.maxP||0)*100)}% read`;
  $('#tocAll').innerHTML=tocAll();
  $('#tocList').innerHTML=bmGroup()+`<ol class="tocl">${tocItems()}</ol>`;
  const c=$('#tocList').querySelector(`[data-go="${curSec}"]`);if(c){c.classList.add('cur');c.scrollIntoView({block:'nearest'});}
}
function goSec(i){closeDrawers();const el=document.getElementById('sec-'+i);if(el) el.scrollIntoView();}
document.addEventListener('click',e=>{
  const g=e.target.closest('[data-go]');if(g&&DOC){e.preventDefault();goSec(+g.dataset.go);return;}
  const gh=e.target.closest('[data-goh]');if(gh){closeDrawers();const el=document.getElementById('h-'+gh.dataset.goh);if(el)el.scrollIntoView();return;}
  if(e.target.closest('[data-gonotes]')){closeDrawers();$('#notes').scrollIntoView();}
});
/* Bookmarks: several named places in a book, kept in its state (ST.bm: [{id, pid, at}], pid the paragraph at the top of the
   screen when it was added, at the time). Listed at the top of Contents in reading order, with a notch for each on the
   scrubber and the rail. Removing one sends it to the Trash (kind 'bookmark'); a backup carries them in the book's state. */
const bmList=()=>ST.bm||(ST.bm=[]);
// a page of a pictures-only book (Pages mode) takes a bookmark as a paragraph does
const BM_EL='#col .hp[data-pid],#col.paged figure.fig[data-pid]';
const bmEl=pid=>[...document.querySelectorAll(BM_EL)].find(e=>e.dataset.pid===pid);
const bmTop=()=>parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||90;
// the paragraph at the top of the screen: the first whose bottom clears the bar by a line
function topBlock(){
  if(PGON) return bmEl(pgPid(Math.min(PGI,PGS.length-1)))||null; // Pages mode: the page on screen
  const y=bmTop()+24;
  return [...document.querySelectorAll(BM_EL)].find(e=>!e.closest('.fn-card')&&e.getBoundingClientRect().bottom>y)||null;
}
const bmPlace=b=>{if(PGON){const n=PGS.length,i=pgIdx(b.pid);return n>1&&i>0?i/(n-1):0;}const e=bmEl(b.pid);return e?Math.min(1,Math.max(0,(e.getBoundingClientRect().top+scrollY-bmTop())/Math.max(1,document.documentElement.scrollHeight-innerHeight))):0;};
const bmSorted=()=>[...bmList()].filter(b=>blockIndex[b.pid]||picIndex[b.pid]).sort((a,z)=>((order[a.pid]??1e9)-(order[z.pid]??1e9))||(a.at-z.at));
const wordsOf=(t,n)=>{const w=(t||'').trim().split(/\s+/).filter(Boolean);return w.slice(0,n).join(' ')+(w.length>n?'…':'');};
const bmWords=(pid,n=8)=>picIndex[pid]?`Page ${PAGES?pgNo(pid):Object.keys(picIndex).indexOf(pid)+1}`:wordsOf(blockIndex[pid]&&blockIndex[pid].text,n);
// A bookmark as the Highlights drawer, the Notebook and the exports list it: a ribbon in the Look's accent and the word "Bookmark"
const BM_PATH='M7 3.5h10v17l-5-4.2-5 4.2z';
const bmIcon=()=>`<svg class="bmi" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="${BM_PATH}" fill="currentColor"/></svg>`;
const bmTag=()=>`<span class="bmtag">${bmIcon()}Bookmark</span>`;
const bmHead=n=>`<h3 class="cgh bmhd">${bmIcon()}Bookmarks<small>${n}</small></h3>`;
// [[colour, items]] groups of highlights, then a Bookmarks group last; card(item) draws each
const groupedList=(list,card,n=(c,l)=>l)=>byColor(list.filter(x=>!x.bm)).map(([c,l])=>colorHead(c,n(c,l.length))+l.map(card).join('')).join('')+(list.some(x=>x.bm)?bmHead(n('bm',list.filter(x=>x.bm).length))+list.filter(x=>x.bm).map(card).join(''):'');
const bmSec=pid=>{const i=secOf[pid];return i===-1?'Notes':i!=null&&DOC.sections[i]?(DOC.sections.length>1?`${i+1}. `:'')+DOC.sections[i].title:'';};
function bmGroup(){
  const l=bmSorted();if(!l.length) return '';
  return `<section class="bmg" aria-label="Bookmarks"><h3 class="bmh">Bookmarks</h3><ul class="bml">${l.map(b=>`<li class="bmr"><button type="button" class="bmgo" data-bmgo="${esc(b.id)}">${ICO_RIB}<span class="bms">${esc(bmSec(b.pid))}</span><span class="bmp">${Math.round(bmPlace(b)*100)}%</span><span class="bmw">${picIndex[b.pid]?pagePic(picIndex[b.pid],bmWords(b.pid)):esc(bmWords(b.pid))}</span></button><button type="button" class="bmx" data-bmx="${esc(b.id)}" aria-label="Remove bookmark: ${esc(bmWords(b.pid))}">×</button></li>`).join('')}</ul></section>`;
}
// notches on the scrubber (under 1180 px) and the rail (from 1180 px); both are always drawn, CSS shows one
function layoutBm(){
  if(!DOC) return;
  const l=bmSorted().map(b=>bmPlace(b));
  hbar.querySelector('.bmks').innerHTML=l.map(p=>`<b style="--t:${p.toFixed(4)}"></b>`).join('');
  const on=new Set(bmSorted().map(b=>b.pid)); // a small ribbon hangs from each bookmarked paragraph (styles.css, .bmk)
  document.querySelectorAll(BM_EL).forEach(e=>e.classList.toggle('bmk',on.has(e.dataset.pid)&&!e.closest('.fn-card')));
  $('#rbm').innerHTML=l.map(p=>`<b style="top:${(p*100).toFixed(2)}%"></b>`).join('');
  pgRibbons();pgHlMarks();pgBmSync();penCount();
}
// the toolbar's button: a ribbon, filled when the paragraph is bookmarked (then it removes the bookmark)
function bmButton(pid){
  const on=!!pid&&bmList().some(b=>b.pid===pid);
  return `<button class="bmt" data-a="bm" aria-label="Bookmark" aria-pressed="${on}" title="Bookmark"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 3.5h10v17l-5-4.2-5 4.2z" fill="${on?'currentColor':'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>`;
}
// Page view's ribbon button in the bar: shown only in page view, filled when the page on screen is bookmarked, off on the end page
function pgBmSync(){
  const b=$('#bPgBm');if(!b) return;
  b.classList.toggle('hidden',!PGON);if(!PGON||!DOC) return;
  const n=PGS.length,pid=PGI<n?pgPid(PGI):null,text=!!pid&&PGS[PGI].text,on=!!pid&&bmList().some(x=>pgIdx(x.pid)===PGI),h=pid&&picHl(pid);
  b.disabled=!pid;b.dataset.bm=on;b.dataset.hl=h?h.color:'';
  const pp=$('#pmPen');if(pp){pp.disabled=!pid||text;pp.dataset.hl=h?h.color:'';pp.style.background=h?`var(--${h.color}S)`:'';const pt=text?'To highlight, select the words':'Highlight this page'+(h?(h.note?' (highlighted, with a note)':' (highlighted)'):'');pp.title=pt;pp.setAttribute('aria-label',pt);} // tinted like the bar's ribbon
  pgCornerOff();
  b.querySelector('path').setAttribute('fill',on?'currentColor':'none');
  b.style.background=h?`var(--${h.color}S)`:''; // a highlighted page tints the button with its colour
  const t=(text?'Bookmark this page':'Highlight, note or bookmark this page')+(on||h?` (${[on&&'bookmarked',h&&(h.note?'highlighted, with a note':'highlighted')].filter(Boolean).join(', ')})`:'');b.title=t;b.setAttribute('aria-label',t);
}
// the corner swipe works on a picture page at its top: not on the end page, nor where there is text, which scrolls and selects there
function pgCornerOff(){const z=$('#pgCorner'),p=PGS[PGI];if(z) z.hidden=!p||p.text||!!p.below&&(pgSlide(PGI)||{}).scrollTop>0;}
function bmRefresh(){layoutBm();if($('#toc').classList.contains('open')) renderToc();if($('#drawer').classList.contains('open')) renderDrawer();}
function bmAdd(at){
  if(!DOC||!ST) return;
  const e=at?null:topBlock();if(!at&&!e) return;
  const pid=at||e.dataset.pid;
  if(bmList().some(b=>b.pid===pid)){toast('Already bookmarked');return;}
  const b={id:'b'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),pid,at:Date.now()};
  bmList().push(b);saveState();bmRefresh();
  toast('Bookmarked',{label:'Undo',run:()=>{ST.bm=bmList().filter(x=>x.id!==b.id);saveState();bmRefresh();}});
}
function bmGo(id){
  const b=bmList().find(x=>x.id===id),e=b&&bmEl(b.pid);
  if(!e){closeDrawers();toast('Can’t find that place');return;}
  if(PGON){const back=PGI;closeDrawers();pgGo(pgIdx(b.pid));pgLine(b.pid);toast('Jumped to a bookmark',{label:'Back',run:()=>pgGo(back)});return;}
  const back=scrollY;closeDrawers();e.scrollIntoView();
  toast('Jumped to a bookmark',{label:'Back',run:()=>{window.scrollTo(0,back);onScroll();}});
}
function bmRemove(id){
  const b=bmList().find(x=>x.id===id);if(!b) return;
  const e=toTrash('bookmark',{bookId:DOC.id,title:DOC.title,bm:b,quote:bmWords(b.pid)});
  ST.bm=bmList().filter(x=>x.id!==id);saveState();bmRefresh();movedToTrash(e);
}
$('#bmAdd').onclick=()=>bmAdd();
function pgBmToggle(){ // Page view: bookmarks the page on screen, or removes its bookmark (to the Trash)
  if(!PGON||!DOC||PGI>=PGS.length||PGS[PGI].slim) return;
  const pid=pgPid(PGI),had=bmList().find(x=>pgIdx(x.pid)===PGI);
  if(had) bmRemove(had.id); else bmAdd(pid);
}
$('#tocList').addEventListener('click',e=>{
  const g=e.target.closest('[data-bmgo]'),x=e.target.closest('[data-bmx]');
  if(g) bmGo(g.dataset.bmgo); else if(x) bmRemove(x.dataset.bmx);
});
// A book counts as finished when the end is on screen AND you've spent real time reading it: at least 30% of its
// estimated reading time (20 s minimum). Time only accrues while the page is visible and you've scrolled, tapped,
// typed or selected in the last 90 s, so flicking or jumping to the end doesn't finish a book.
let landSeen=false,lastActive=0,lastTick=Date.now();
const markActive=()=>{lastActive=Date.now();};
addEventListener('scroll',markActive,{passive:true});addEventListener('pointerdown',markActive,{passive:true});addEventListener('keydown',markActive);document.addEventListener('selectionchange',markActive);
const finishAfterMs=()=>Math.max(20000,minsOf(DOC.words)*60000*0.3);
function maybeFinish(){if(DOC&&ST&&!ST.finished&&!DOC.slim&&landSeen&&(ST.readMs||0)>=finishAfterMs()){ST.finished=true;ST.maxP=1;saveState();}}
setInterval(()=>{const now=Date.now();if(DOC&&ST&&document.visibilityState==='visible'&&now-lastActive<90000){ST.readMs=(ST.readMs||0)+Math.min(now-lastTick,60000);maybeFinish();}lastTick=now;},5000);
let cpObs=null;
function observeCheckpoints(){
  if(cpObs) cpObs.disconnect();
  if(!('IntersectionObserver' in window)) return;
  cpObs=new IntersectionObserver(es=>es.forEach(en=>{
    if(!ST) return; // the book was left meanwhile
    const el=en.target;
    if(el.id==='land'){ landSeen=en.isIntersecting; maybeFinish(); return; }
    if(!en.isIntersecting) return;
    const i=+el.dataset.cp; if(!ST.done.includes(i)){ST.done.push(i);el.classList.add('reached');saveState();}
  }),{threshold:.9});
  document.querySelectorAll('.cp').forEach(c=>cpObs.observe(c));cpObs.observe($('#land'));
}

/* rail + scroll. The rail is a straight spine drawn in index.html and centred by CSS; JS only sets each mark's top.
   A section starts 20 px above where a jump to it puts its heading (scroll-padding-top, taller under the scrubber). */
let legPos=[],curSec=0,lastH=0,ticking=false;
const hbar=$('#hbar');
function layoutRail(){
  const total=Math.max(1,document.documentElement.scrollHeight-innerHeight),off=(parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||90)+20;
  legPos=[...document.querySelectorAll('.leg')].map(l=>({i:+l.dataset.sec,y:l.getBoundingClientRect().top+scrollY-off}));
  $('#wps').innerHTML=legPos.map(l=>{const p=Math.min(1,Math.max(0,l.y/total));return `<button class="wp" style="top:${p*100}%" data-go="${l.i}" aria-label="Section ${l.i+1}"><span class="tip">${l.i+1}. ${esc(DOC.sections[l.i].title)}</span></button>`;}).join('');
  // the scrubber's section marks, thinned so two are never closer than 10 px on a phone's track
  let last=-1;const tw=Math.max(1,innerWidth-44);
  hbar.querySelector('.ticks').innerHTML=legPos.map(l=>{const p=Math.min(1,l.y/total);if(p<=0||(p-last)*tw<10) return '';last=p;return `<i style="--t:${p.toFixed(4)}" data-t="${p.toFixed(4)}"></i>`;}).join('');
  layoutBm();
}
const secAt=y=>{let i=0;legPos.forEach(l=>{if(y>=l.y-5)i=l.i;});return i;}; // the section at scroll position y
function onScroll(){
  if(!DOC||PGON) return;
  const H=document.documentElement.scrollHeight;if(H!==lastH){lastH=H;layoutRail();}
  const p=Math.min(1,Math.max(0,scrollY/Math.max(1,H-innerHeight)));
  $('#routeFg').setAttribute('stroke-dasharray',`${(p*1000).toFixed(1)} 1000`);
  $('#railMark').style.top=(p*100)+'%';
  curSec=secAt(scrollY);
  trackAt(p);
  document.querySelectorAll('#wps .wp').forEach((w,i)=>w.classList.toggle('done',ST.done.includes(i)||!!ST.finished||(legPos[i]&&scrollY>=legPos[i].y+5&&i<curSec)));
  if(!DOC.slim&&p>(ST.maxP||0)+0.004){ST.maxP=p;saveState();}
  if(document.body.classList.contains('focus')){
    const mid=innerHeight*.42;let best=null,bd=1e9;
    document.querySelectorAll('#col .hp').forEach(el=>{const r=el.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)return;const dd=r.top<=mid&&r.bottom>=mid?0:Math.min(Math.abs(r.top-mid),Math.abs(r.bottom-mid));if(dd<bd){bd=dd;best=el;}});
    document.querySelectorAll('#col .hp.lit').forEach(el=>el!==best&&el.classList.remove('lit'));if(best)best.classList.add('lit');
  }
  clearTimeout(onScroll.t);onScroll.t=setTimeout(()=>{if(DOC&&!holdPos){keepPos();saveState();}},400);
}
addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(()=>{ticking=false;onScroll();});}},{passive:true});
addEventListener('resize',()=>{lastH=0;onScroll();});

/* The scrubber: under 1180 px, where the rail isn't shown, and out of Focus mode, the bookmark under the bar is a handle
   on a thin track (styles.css). Drag it, or tap the track to jump there, to move through the whole text, with
   "N. Section · 42%" under it while you hold; with the track focused, the arrow keys move by a section (by a tenth in a
   text of one section), Page Up and Down by a tenth, Home and End to either end. Its place always follows scrollY, so a
   jump saves the reading position like any scroll. It replaces a handle at the right edge, which showed beside iOS's
   own scroll indicator. */
const trackMQ=matchMedia('(max-width:1179.98px)');let trDrag=null,trKb;
const trackOn=()=>trackMQ.matches&&!document.body.classList.contains('focus');
const trRoom=()=>Math.max(1,document.documentElement.scrollHeight-innerHeight);
function trLabel(){
  const i=secAt(scrollY),s=DOC.sections[i];
  return (DOC.sections.length>1&&s?`${i+1}. ${s.title} · `:'')+Math.round(Math.min(1,scrollY/trRoom())*100)+'%';
}
function syncTrack(){ // only a working scrubber is focusable and read out
  const on=trackOn();hbar.tabIndex=on?0:-1;
  if(on) hbar.removeAttribute('aria-hidden'); else{hbar.setAttribute('aria-hidden','true');if(document.activeElement===hbar) hbar.blur();}
}
function trackAt(p){
  hbar.style.setProperty('--p',p.toFixed(5));
  hbar.setAttribute('aria-valuenow',Math.round(p*100));hbar.setAttribute('aria-valuetext',trLabel());
  if(!trackOn()) return;
  const tw=hbar.clientWidth-16;
  hbar.querySelector('.chev.l').classList.toggle('off',p*tw<30);hbar.querySelector('.chev.r').classList.toggle('off',(1-p)*tw<30);
  hbar.querySelectorAll('.ticks i').forEach(t=>t.classList.toggle('done',+t.dataset.t<=p+1e-4));
  if(trDrag||hbar.classList.contains('kb')) trTip();
}
function trTip(){ // the label under the ribbon, kept 8 px inside the screen
  const t=hbar.querySelector('.tr-tip'),r=hbar.getBoundingClientRect();t.textContent=trLabel();
  const x=8+(r.width-16)*Math.min(1,Math.max(0,scrollY/trRoom())),half=t.offsetWidth/2;
  t.style.left=Math.max(half+8-r.left,Math.min(innerWidth-8-half-r.left,x))+'px';
}
function trGo(y){window.scrollTo(0,Math.max(0,Math.min(trRoom(),y)));onScroll();}
// within TR_END px of either end of the line, a tap or drag goes all the way there, so the top and the end of a text are
// one easy tap (Nhat, 2026-12-06)
const TR_END=24;
function trMove(e){
  const r=hbar.getBoundingClientRect(),tw=Math.max(1,r.width-16),px=e.clientX-trDrag.dx-r.left-8;
  trGo((px<=TR_END?0:px>=tw-TR_END?1:px/tw)*trRoom());
}
hbar.addEventListener('pointerdown',e=>{
  const r=hbar.getBoundingClientRect();
  if(!DOC||!trackOn()||e.button||e.clientX<r.left||e.clientX>r.right) return; // Chrome moves a touch near the track onto it
  const x=r.left+8+(r.width-16)*Math.min(1,scrollY/trRoom());
  // a press on the ribbon keeps it under the finger; anywhere else on the track jumps there first
  trDrag={id:e.pointerId,dx:Math.abs(e.clientX-x)<=14?e.clientX-x:0};
  hbar.setPointerCapture(e.pointerId);hbar.classList.add('drag');e.preventDefault();trMove(e);
});
hbar.addEventListener('pointermove',e=>{if(trDrag&&e.pointerId===trDrag.id) trMove(e);});
const endTrack=()=>{if(!trDrag) return;trDrag=null;hbar.classList.remove('drag');};
['pointerup','pointercancel','lostpointercapture'].forEach(n=>hbar.addEventListener(n,endTrack));
hbar.addEventListener('keydown',e=>{
  if(!DOC||!trackOn()) return;
  const room=trRoom(),d={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];let y;
  if(d&&legPos.length>1) y=d>0?(legPos.find(l=>l.y>scrollY+5)||{y:room}).y:([...legPos].reverse().find(l=>l.y<scrollY-5)||{y:0}).y;
  else if(d) y=scrollY+d*room/10;
  else if(e.key==='PageDown'||e.key==='PageUp') y=scrollY+(e.key==='PageDown'?1:-1)*room/10;
  else if(e.key==='Home') y=0;
  else if(e.key==='End') y=room;
  else return;
  e.preventDefault();hbar.classList.add('kb');trGo(y);trTip();
  clearTimeout(trKb);trKb=setTimeout(()=>hbar.classList.remove('kb'),1500);
});
hbar.addEventListener('blur',()=>{clearTimeout(trKb);hbar.classList.remove('kb');});
trackMQ.addEventListener('change',()=>{syncTrack();lastH=0;if(DOC) onScroll();});
syncTrack();

/* bar actions */
$('#bFocus').onclick=e=>{const on=document.body.classList.toggle('focus');e.currentTarget.setAttribute('aria-pressed',on);syncTrack();onScroll();};
$('#bSize').onclick=()=>{prefs.size=(prefs.size+1)%SIZES.length;savePrefs();applyPrefs();lastH=0;onScroll();toast(['Smaller','Regular','Larger'][prefs.size]+' text');};
$('#sLook').innerHTML=Object.entries(LOOKS).map(([k,l])=>`<button type="button" class="lk" role="radio" data-look="${k}" aria-checked="false"><span class="lk-pic" aria-hidden="true"><span class="lk-band"></span><span class="lk-t">Aa</span><span class="lk-books"><i></i><i></i><i></i></span><span class="lk-plank"></span></span><span class="lk-name">${l.name}</span><span class="lk-d">${LOOK_BLURB[k]}</span><span class="lk-tick" aria-hidden="true">✓</span></button>`).join('');
markLookCards(lookOf());
$('#sLook').onclick=e=>{const b=e.target.closest('.lk');if(!b) return;prefs.look=b.dataset.look;savePrefs();applyLook();};
const radioKeys=cls=>e=>{
  const d={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!d) return;
  const bs=[...e.currentTarget.querySelectorAll(cls)],i=bs.indexOf(document.activeElement);if(i<0) return;
  e.preventDefault();const n=bs[(i+d+bs.length)%bs.length];bs.forEach(b=>b.tabIndex=b===n?0:-1);n.focus();
};
$('#sLook').onkeydown=radioKeys('.lk');
$('#bTheme').onclick=()=>{const dark=matchMedia('(prefers-color-scheme: dark)').matches;const cur=prefs.theme==='auto'?(dark?'dark':'light'):prefs.theme;prefs.theme=cur==='dark'?'light':'dark';savePrefs();applyPrefs();};
$('#bToc').onclick=()=>{renderToc();openDrawer('#toc');};
$('#bHl').onclick=()=>openDrawer('#drawer');
function openDrawer(id){closeDrawers();if(id==='#drawer')renderDrawer();$(id).classList.add('open');$('#scrim').classList.add('on');}
function closeDrawers(){document.querySelectorAll('.drawer').forEach(d=>d.classList.remove('open'));$('#scrim').classList.remove('on');}
$('#scrim').onclick=closeDrawers;document.querySelectorAll('[data-close]').forEach(b=>b.onclick=closeDrawers);

/* ================= Pages mode (a page book, one page at a time) =================
   A page book (isPages) reads in one of two modes, a setting of this device (ls 'pgmode', 'pages' by default, never
   synced): Pages, below, or Scroll, the vertical strip of full-width pages. The pager (#pager) is one horizontal
   scroll-snap strip, so the browser's own momentum swipe and snap turn the pages; direction:rtl puts page 1 at the
   right (manga), ltr (ls 'pgdir') for comics. Its slides, in reading order: [a start slide if the book has a chapter
   before it], one slide per page, then either the next chapter's slide (when a chapter follows: no end page between chapters,
   Nhat, 2026-12-08: "Dont need the The end screen between chapters") or the end page (the last chapter of a series, a book
   on its own: Back to shelf and the series links). A swipe onto either outer slide
   opens that chapter, at its first page going on, at its last going back. Only the pages near the current one hold
   their <img>, so a long chapter's pictures aren't all in memory twice. The chapter beyond opens only once the finger is
   off the strip, so a swipe that pauses on its slide doesn't have the strip rebuilt under it; and for a moment after a
   chapter opens, the strip carried onto an outer slide (the swipe that opened it, still moving) goes back to its page
   instead of opening another (Nhat, 2026-12-08: "go to next then swipe back will jump out of order"). Pinch zoom is the browser's: while the page is
   zoomed (visualViewport.scale > 1) the strip stops scrolling, so a swipe pans; a double tap zooms back out (pgZoomOut).
   The place is ST.pg, the page index (a plain field, synced). keepPos() writes it in both modes, and ST.pos too in Scroll
   mode; Scroll mode opens at ST.pos only when it is on page ST.pg, so a place moved by another device's Pages mode wins.
   A Japanese page with its lines as text (PGS[i].below) is one slide that scrolls up and down: the picture, as large as on any
   page, then the lines. A page turned to is at its top.
   Progress: the page's share of the chapter (maxP); the last page counts as finished. */
const ICO_SHELF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h4v16H4zM10 4h4v16h-4z"/><path d="M16.5 5.2l3.6-1 3.4 15.4-3.6 1z"/></svg>';
const ICO_PAGE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="1.5"/><path d="M3 9v6M21 9v6"/></svg>';
const ICO_PEN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M9 11l-5 5v3h3l5-5M14 6l4 4M12.5 7.5l5-5 4 4-5 5z"/></svg>'; // the pen of the bar's Highlights button
const ICO_SCROLL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="6" y="2" width="12" height="9" rx="1.5"/><rect x="6" y="13" width="12" height="9" rx="1.5"/></svg>';
const ICO_RTL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M20 12H5M10 6l-6 6 6 6"/></svg>';
const ICO_LTR='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 12h15M14 6l6 6-6 6"/></svg>';
const pgMode=()=>ls.get('pgmode','pages')!=='scroll';
const pgRtl=()=>ls.get('pgdir','rtl')!=='ltr';
let PGI=0,pgOff=0,pgLeaving=false,pgT=0,pgW=0; // PGI: the page shown, PGS.length for the end page (only a book with nothing after it has one); pgOff: 1 when a start slide leads
let pgTouch=0,pgBuilt=0; // fingers on the strip; when it was last built (performance.now())
const pgPid=i=>PGS[i]&&PGS[i].pid;
const pgIdx=pid=>PGS.findIndex(p=>p.blocks.some(b=>b.id===pid));
// A chapter cut down to its marked pages (store.js slim): each page keeps the number it had, and the place, progress and finish it was
// left with stay as they are, since there is no chapter left to be read.
const pgNo=pid=>DOC&&DOC.slim?(DOC.slim.no||{})[pid]||'?':pgIdx(pid)+1;
// ST.pg is a page's "at" (pagesOf): its place in PGS, unless the book has lines of text below its pictures
const pgOf=(l,at)=>{let i=l.length-1;while(i>0&&l[i].at>at) i--;return Math.max(0,i);};
const pgAt=()=>DOC&&DOC.slim?PGI:ST.pg===undefined?undefined:pgOf(PGS,ST.pg),pgPut=i=>{if(!DOC.slim) ST.pg=PGS[i]?PGS[i].at:i;};
const slimText=d=>`${d.slim.n?`Only the ${d.slim.n===1?'page':plural(d.slim.n,'page')} you marked ${d.slim.n===1?'is':'are'} kept.`:'No page of this chapter was marked, so none is kept.'} The other pages were removed on ${fmtDay(d.slim.at)} to free up storage. To get them back, delete this chapter, then restore a file it was saved in.`;
function keepPos(){ // the place, to be saved
  if(!DOC||!ST||holdPos) return;
  if(PGON){pgPut(Math.min(PGI,PGS.length-1));return;}
  ST.pos=scrollY;
  if(PAGES){const e=topBlock(),i=e?pgIdx(e.dataset.pid):-1;if(i>=0) pgPut(i);}
}
// Scroll mode: the page ST.pg is the one at the top, else scroll to it
function pgAlignScroll(){
  if(!PAGES||DOC.slim||ST.pg===undefined) return;
  const e=topBlock();if(e&&pgIdx(e.dataset.pid)===pgAt()) return;
  const f=bmEl(pgPid(pgAt()));if(f) f.scrollIntoView();
}
// before the reader is built: which page the pager starts on
function pgStart(d,opts){
  if(!isPages(d)){PGI=0;return;}
  PGS=pagesOf(d);const n=PGS.length;
  const to=opts&&opts.pg!==undefined?opts.pg==='last'?n-1:opts.pg:undefined;if(to!==undefined) pgPut(to);
  const hl=opts&&opts.hl&&HL.find(x=>x.id===opts.hl),pid=opts&&opts.pid||(hl&&!hl.img?hl.segs[0].pid:''); // a text highlight opens its page
  const bi=pid?pgIdx(pid):-1;
  PGI=Math.max(0,Math.min(n-1,bi>=0?bi:d.slim?to||0:pgOf(PGS,ST.pg||0)));
}
function pgSync(){ // after buildReader: the pager follows PGON
  const pg=$('#pager'),body=document.body;
  $('#bPgMode').classList.toggle('hidden',!PAGES);$('#bPgDir').classList.toggle('hidden',!PGON);
  if(PAGES){
    $('#bPgMode').innerHTML=PGON?ICO_SCROLL:ICO_PAGE;
    const mt=PGON?'Scroll view: all pages in a column':'Page view: one page at a time';$('#bPgMode').title=mt;$('#bPgMode').setAttribute('aria-label',mt);
  }
  body.classList.toggle('pgon',PGON);pgBmSync();
  if(!PGON){pg.innerHTML='';pg.removeAttribute('dir');return;}
  const sr=seriesOf(DOC.id),N=PGS.length,sq=seriesHTML(),rtl=pgRtl();
  pgOff=sr&&sr.prev?1:0;pgLeaving=false;pgTouch=0;pgBuilt=performance.now();
  pg.dir=rtl?'rtl':'ltr';pg.classList.remove('zoomed');
  $('#bPgDir').innerHTML=rtl?ICO_RTL:ICO_LTR;
  const dt=rtl?'Reading right to left (manga). Tap to read left to right':'Reading left to right (comics). Tap to read right to left';$('#bPgDir').title=dt;$('#bPgDir').setAttribute('aria-label',dt);
  pg.innerHTML=(pgOff?`<div class="pgs side" data-side="prev"><span>‹ ${esc(seqTitle(sr.pre,sr.prev.title))}</span></div>`:'')
    +PGS.map((p,i)=>p.text?`<div class="pgs txt" data-i="${i}" data-pid="${p.pid}"><div class="pgcard${p.slim?' slimcard':''}">${p.slim?`<h2>${DOC.slim.n?'Marked pages only':'No pages kept'}</h2><p>${esc(slimText(DOC))}</p>`:lessonHTML(p.blocks,i)}</div></div>`:`<div class="pgs" data-i="${i}" data-pid="${p.pid}"></div>`).join('')
    +(sr&&sr.next?'':`<div class="pgs endp" data-end><h2>The end.</h2><p class="et">${esc(DOC.title)}</p>${sq.top}${sq.end}<p><button class="btn ghost" id="pgShelf">Back to shelf</button></p></div>`)
    +(sr&&sr.next?`<div class="pgs side" data-side="next"><span>${esc(seqTitle(sr.pre,sr.next.title))} ›</span></div>`:'');
  if($('#pgShelf')) $('#pgShelf').onclick=goShelf;
  PGS.forEach((p,i)=>{if(p.below) pgBelow(pgSlide(i),p.below);});
  lesSync();
  // the mini bar. A fixed element doesn't hand its scroll to the strip, so a swipe that starts on it is read here and turns the page
  pg.insertAdjacentHTML('beforeend',`<div id="pgMini" role="toolbar" aria-label="Reading controls"><button type="button" id="pmShelf" title="Back to your shelf" aria-label="Back to your shelf">${ICO_SHELF}</button><span id="pmNum" role="button" tabindex="0" title="Go to a page" aria-controls="pmSlide" aria-expanded="false"></span><button type="button" id="pmPen" title="Highlight this page" aria-label="Highlight this page">${ICO_PEN}</button><button type="button" id="pmMode" aria-label="Scroll view: all pages in a column" title="Scroll view: all pages in a column">${ICO_SCROLL}</button></div>`);
  pg.insertAdjacentHTML('beforeend',`<div id="pgCorner" aria-hidden="true"><i class="pgrib"></i></div>`);pgCornerSetup();
  pg.insertAdjacentHTML('beforeend',`<div id="pmSlide" hidden><div class="pm-track"><div class="pm-ticks" aria-hidden="true"></div><input type="range" min="1" max="${N}" step="1" aria-label="Page"></div></div>`);
  {let sx=0,sy=0;const m=$('#pgMini');
   m.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY;},{passive:true});
   m.addEventListener('touchend',e=>{const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
     if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.5&&!$('#pager').classList.contains('zoomed')){pgGo(PGI+(dx>0===pgRtl()?1:-1));}});}
  $('#pmShelf').onclick=()=>$('#bHome').click();
  $('#pmMode').onclick=()=>$('#bPgMode').click();
  // the pen opens the box a double tap opens, for the page on screen; a second tap on it closes the box (as #bPgBm does). It is a button, so the pager's tap handler never sees it
  $('#pmPen').addEventListener('mousedown',()=>{const pid=PGI<PGS.length?pgPid(PGI):null;pgHlWas=!tool.classList.contains('hidden')&&!!pid&&picPid===pid;});
  $('#pmPen').onclick=()=>{if(pgHlWas){pgHlWas=false;return;}pgBox($('#pmPen').getBoundingClientRect());};
  $('#pmNum').onclick=()=>pgSlider();$('#pmNum').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();pgSlider();}};
  {const r=$('#pmSlide input');
   r.oninput=()=>{clearTimeout(pgSlT);pgSlFill(r);const i=+r.value-1;if(i!==PGI) pgGo(i);};
   r.onchange=()=>{clearTimeout(pgSlT);pgSlT=setTimeout(()=>pgSlider(false),1500);};
   r.addEventListener('pointerdown',()=>clearTimeout(pgSlT));
   r.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();pgSlider(false);$('#pmNum').focus();}};}
  pgFill();pgAlign();pgSeen(false);
}
const pgSlide=i=>$('#pager').children[i+pgOff];
// A slide whose picture has lines of text below it: a box that holds the picture's place also while the picture isn't loaded, then the lines
function pgBelow(s,blocks,plain){
  if(!s.classList.contains('duo')){
    s.classList.add('duo');const im=pgImg(s);s.insertAdjacentHTML('afterbegin','<div class="pgpic"></div><div class="pgtext"></div>');if(im) pgSetImg(s,im);
    if(!plain) s.addEventListener('scroll',pgCornerOff,{passive:true});
  }
  const t=s.querySelector('.pgtext');if(t.children.length!==blocks.length) t.innerHTML=blocks.map(b=>blockHTML(b,false,plain)).join('');
}
const pgImgBox=s=>s.querySelector(':scope>.pgpic')||s,pgImg=s=>pgImgBox(s).querySelector(':scope>img');
function pgSetImg(s,im){ // the picture goes into its slide; its shape sets how much room the lines have under it
  const b=pgImgBox(s);b.append(im);if(b===s) return;
  const fit=()=>{if(im.naturalWidth) b.style.setProperty('--ar',(im.naturalWidth/im.naturalHeight).toFixed(4));};
  if(im.complete) fit();im.addEventListener('load',fit);
}
function pgLine(pid){const e=$('#pager').querySelector(`.pgtext [data-pid="${CSS.escape(pid)}"]`);if(e) e.scrollIntoView({block:'center',inline:'nearest'});}
// A text page's blocks, as the column draws them (highlights, saved words, furigana), without the ids the column holds
function runHTML(blocks){
  let h='',list=false;
  blocks.forEach(b=>{
    if(b.t==='li'){
      if(!list){h+='<div class="list" role="list">';list=true;}
      const d=b.depth||0;h+=`<div class="hp li" role="listitem" style="--d:${d}" data-mark="${listMark(b,d)}" data-pid="${b.id}">${inlineHTML(b)}</div>`;return;
    }
    if(list){h+='</div>';list=false;}
    h+=blockHTML(b,false).replace(/ id="h-[^"]*"/,'');
  });
  return h+(list?'</div>':'');
}
// A lesson page (v80; Nhat: "improve layout, add mobile-first UI elements to help with learning"): a bar that stays at the top
// (which lesson, Romaji, Quiz), each item a box with its Japanese large and a listen button, and the lessons before and after at
// the end, on the side the book reads toward. Quiz covers every meaning until it's tapped; an N5 lesson's answer is always covered
const ICO_SAY='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>';
const sayable=t=>/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)&&!/[A-Za-z]/.test(t); // "verb stem + に来る" isn't
function lessonHTML(blocks,i){
  const all=PGS.map((p,k)=>p.text?k:-1).filter(k=>k>=0),n=all.indexOf(i),has=r=>blocks.some(b=>b.les===r);
  let h='',item=false,ex=false,plain=[];
  const flush=()=>{if(plain.length) h+=runHTML(plain);plain=[];},endEx=()=>{if(ex) h+='</div>';ex=false;},end=()=>{flush();endEx();if(item) h+='</div>';item=false;};
  for(const b of blocks){
    if(!LES.has(b.les)){if(item) end();plain.push(b);continue;}
    flush();
    if(b.les==='jp'||b.les==='rule'||b.les==='q'){end();h+=`<div class="lx${b.les==='q'?' ask':''}">`;item=true;}
    if(b.les==='exjp'){endEx();h+='<div class="lxe">';ex=true;}
    const t=blockHTML(b,false);
    if(/jp$/.test(b.les)) h+=`<div class="ljp">${t}${'speechSynthesis' in window&&sayable(b.text)?`<button type="button" class="lsay" data-say="${b.id}" aria-label="Listen">${ICO_SAY}</button>`:''}</div>`;
    else if(b.les==='mean'||b.les==='a') h+=`<div class="lc ${b.les}">${t}<button type="button" class="lcov">${b.les==='a'?'Show the answer':'Show the meaning'}</button></div>`;
    else h+=t;
  }
  end();
  const sw=(k,l)=>`<button type="button" data-les="${k}" aria-pressed="${!!lesOn(k)}">${l}</button>`;
  const go=(k,l)=>k===undefined?'<span></span>':`<button type="button" data-lgo="${k}">${l}</button>`,rtl=pgRtl();
  const prev=go(all[n-1],rtl?'Previous ›':'‹ Previous'),next=go(all[n+1],rtl?'‹ Next lesson':'Next lesson ›');
  return `<div class="lhead"><b>Lesson ${n+1} <span>of ${all.length}</span></b>${has('ro')?sw('romaji','Romaji'):''}${has('mean')?sw('quiz','Quiz'):''}</div>${h}`
    +(all.length>1?`<nav class="lnav" aria-label="Lessons">${rtl?next+prev:prev+next}</nav>`:'');
}
const lesOn=k=>k==='romaji'?!prefs.lesNoRomaji:!!prefs.lesQuiz;
function lesSync(){
  const pg=$('#pager');pg.classList.toggle('noro',!lesOn('romaji'));pg.classList.toggle('quiz',lesOn('quiz'));
  pg.querySelectorAll('[data-les]').forEach(b=>b.setAttribute('aria-pressed',String(lesOn(b.dataset.les))));
}
const lesCover=not=>$('#pager').querySelectorAll('.lc.open').forEach(c=>{if(!not||!not.contains(c)) c.classList.remove('open');});
function say(t){
  const sy=speechSynthesis,vs=sy.getVoices(),ja=vs.find(v=>/^ja\b/i.test(v.lang));
  if(vs.length&&!ja){toast('This device has no Japanese voice');return;}
  sy.cancel();const u=new SpeechSynthesisUtterance(t.replace(/[〜~…]/g,' ').trim());u.lang='ja-JP';if(ja) u.voice=ja;u.rate=.8;sy.speak(u);
}
$('#pager').addEventListener('click',e=>{
  const b=e.target.closest('.pgcard button');if(!b) return;
  if(b.dataset.say) say(blockIndex[b.dataset.say].text);
  else if(b.dataset.lgo) pgGo(+b.dataset.lgo);
  else if(b.classList.contains('lcov')) b.parentElement.classList.add('open');
  else if(b.dataset.les){if(b.dataset.les==='romaji') prefs.lesNoRomaji=lesOn('romaji');else{prefs.lesQuiz=!lesOn('quiz');lesCover();}savePrefs();lesSync();}
});
// a tap on the mini bar's page number shows a slider under it (Nhat, 2026-12-08: "let's build and ship slider box"): drag it
// and the page follows; let go and it hides a moment later, the page kept. It runs the way the book reads (page 1 on the right in
// manga order). A tap on the page or Escape hides it, and that tap doesn't also turn the page
let pgSlT=0;
function pgSlider(on){
  const w=$('#pmSlide'),n=$('#pmNum');if(!w||!DOC) return;
  clearTimeout(pgSlT);if(on===undefined) on=w.hidden;
  w.hidden=!on;n.setAttribute('aria-expanded',String(on));
  if(!on) return;
  const r=w.querySelector('input'),N=PGS.length,rtl=pgRtl();
  r.max=N;r.value=Math.min(PGI+1,N);w.style.direction=rtl?'rtl':'ltr';w.classList.toggle('rtl',rtl);pgSlFill(r);
  w.querySelector('.pm-ticks').innerHTML=DOC.slim?'':pgTicks(r.clientWidth,N,rtl); // kept pages aren't numbered in a row
  r.focus({preventScroll:true});
}
const pgSlFill=r=>r.closest('#pmSlide').style.setProperty('--p',((r.value-r.min)/Math.max(1,r.max-r.min)).toFixed(4)); // the line's coloured part
// the page numbers on the slider's line (Nhat: "slider need some markers/milestones e.g. 0 5 10 15", "the page numbers can go over
// the slider itself", "dont need underneath"): page 1, every 5th page (every 10th, 20th … when they'd crowd), and the last, none
// within 26 px of an end's. Each sits where the handle's centre is at that page, so the handle covers the page it's on: the handle
// is 22 px wide (styles.css), so its centre travels from 11 px to the width less 11 px
function pgTicks(w,N,rtl){
  if(N<2) return '';
  const tw=22,per=(w-tw)/(N-1),st=[5,10,20,25,50,100,250,500].find(s=>s*per>=30)||1000,pages=[1];
  for(let v=st;v<N;v+=st) if((v-1)*per>=26&&(N-v)*per>=26) pages.push(v);
  pages.push(N);
  return pages.map(v=>{const k=(v-1)/(N-1);return `<span style="left:calc(${tw/2}px + ${(rtl?1-k:k).toFixed(4)} * (100% - ${tw}px))">${v}</span>`;}).join('');
}
function pgFill(){ // the pages near the current one hold their picture
  $('#pager').querySelectorAll('.pgs[data-i]').forEach(s=>{
    const i=+s.dataset.i,near=Math.abs(i-PGI)<=2,im=pgImg(s);
    if(PGS[i].text) return;
    if(i!==PGI&&s.scrollTop) s.scrollTop=0; // a page left is at its top again
    if(near&&!im){const b=PGS[i].blocks[0],e=document.createElement('img');e.alt=b.alt||'Page '+pgNo(b.id);e.decoding='async';e.draggable=false;e.src=b.src;pgSetImg(s,e);}
    else if(!near&&im) im.remove();
  });
  pgRibbons();pgHlMarks();
}
function pgRibbons(){
  if(!PGON||!DOC) return;
  const on=new Set(bmList().map(b=>pgIdx(b.pid)));
  $('#pager').querySelectorAll('.pgs[data-pid]').forEach(s=>s.classList.toggle('bmk',on.has(+s.dataset.i)));
}
// A page with a picture highlight wears a round mark at its top right, left of the bookmark ribbon: the highlighter on a disc
// in the highlight's colour, a pencil badge when it has a note. Only a sign (pointer-events none in styles.css)
const ICO_HLM='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l-5 5v3h3l5-5M14 6l4 4M12.5 7.5l5-5 4 4-5 5z"/></svg>';
function pgHlMarks(){
  pgBmSync();
  if(!PGON||!DOC) return;
  const by=new Map(HL.filter(h=>h.img).map(h=>[h.segs[0].pid,h]));
  $('#pager').querySelectorAll('.pgs[data-pid]').forEach(s=>{
    const h=by.get(s.dataset.pid),m=s.querySelector('.pghl');
    if(!h){if(m) m.remove();return;}
    const cls='pghl c-'+h.color+(h.note?' noted':''),lbl=h.note?'Highlighted, with a note':'Highlighted';
    if(m){if(m.className!==cls){m.className=cls;m.setAttribute('aria-label',lbl);}}
    else s.insertAdjacentHTML('beforeend',`<span class="${cls}" role="img" aria-label="${lbl}">${ICO_HLM}</span>`);
  });
}
// Page view's one bar button (#bPgBm, a ribbon, tinted with the highlight's colour) and a double tap on the page (the click handler below)
// open the picture toolbar for the page on screen: colours, Note or Edit note, Remove, the Bookmark toggle; the one a tap on a picture opens in Scroll
let pgHlWas=false; // the toolbar was open for this page when the press began: the tap then closes it
function pgBox(rect){
  if(!PGON||!DOC||PGI>=PGS.length) return;
  const pid=pgPid(PGI);if(!picIndex[pid]) return;
  getSelection().removeAllRanges();showTool(rect,picHl(pid)||null,pid);
}
$('#bPgBm').addEventListener('mousedown',()=>{const pid=PGI<PGS.length?pgPid(PGI):null;pgHlWas=!tool.classList.contains('hidden')&&!!pid&&picPid===pid;});
$('#bPgBm').onclick=()=>{if(pgHlWas){pgHlWas=false;return;}if(PGS[PGI]&&PGS[PGI].text){pgBmToggle();return;}pgBox($('#bPgBm').getBoundingClientRect());};
// Swipe down from the top right corner of a page: its bookmark toggles (Nhat: "similar to kindle app"). The zone is #pgCorner
// (30% of the width, 110 px tall, under the safe-area inset, where an iPhone's own swipe opens Control Center). touch-action
// pan-x lets a sideways drag there still turn the page while a vertical one reaches these handlers. The ribbon follows the finger
function pgCornerSetup(){
  const z=$('#pgCorner'),rib=z.firstElementChild;let d=null;
  const BAR=48,reset=()=>{rib.style.transform='';rib.style.opacity='';z.classList.remove('drag');$('#pager').classList.remove('pgdrag');};
  const lift=dy=>{const k=Math.max(0,Math.min(dy,BAR)),had=$('#pager .pgs.bmk[data-i="'+PGI+'"]');
    // not yet bookmarked: the ribbon fades in and settles into its place (the mini bar covers its top); bookmarked: it slides down and away
    rib.style.transform=`translateY(${had?k:k/BAR*10-10}px)`;rib.style.opacity=had?String(1-k/BAR*.7):String(.35+k/BAR*.65);};
  z.addEventListener('pointerdown',e=>{
    if(!PGON||!DOC||PGI>=PGS.length||PGS[PGI].slim||(e.pointerType==='mouse'&&e.button!==0)) return;
    z.dataset.moved='';d={id:e.pointerId,x:e.clientX,y:e.clientY,go:false,moved:false};
  });
  z.addEventListener('pointermove',e=>{
    if(!d||e.pointerId!==d.id) return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(Math.abs(dx)>8||Math.abs(dy)>8) d.moved=true;
    if(!d.go){
      if(Math.abs(dy)>8&&dy>0&&Math.abs(dy)>2*Math.abs(dx)){d.go=true;try{z.setPointerCapture(e.pointerId);}catch(_){}z.classList.add('drag');$('#pager').classList.add('pgdrag');}
      else return;
    }
    if(Math.abs(dy)<=2*Math.abs(dx)) return;
    lift(dy);
  });
  const end=e=>{
    if(!d||e.pointerId!==d.id) return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y,hit=e.type==='pointerup'&&d.go&&dy>=BAR&&Math.abs(dy)>2*Math.abs(dx);
    z.dataset.moved=d.moved?'1':'';d=null;
    if(hit){reset();pgBmToggle();return;}
    if(z.classList.contains('drag')){rib.style.transition='transform .2s,opacity .2s';lift(0);if($('#pager .pgs.bmk[data-i="'+PGI+'"]')) rib.style.opacity='0';setTimeout(()=>{rib.style.transition='';reset();},220);}
  };
  z.addEventListener('pointerup',end);z.addEventListener('pointercancel',end);
  // a fixed element hands no scroll to the strip (as with the mini bar), so a sideways swipe that starts here turns the page from touch events
  {let sx=0,sy=0;
   z.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY;},{passive:true});
   z.addEventListener('touchend',e=>{const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;
     if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)*1.5) pgGo(PGI+(dx>0===pgRtl()?1:-1));});}
  // a drag that moved is not a tap: the click a mouse sends after it never reaches the pager (which would turn the page)
  z.addEventListener('click',e=>{if(z.dataset.moved){z.dataset.moved='';e.stopPropagation();}},true);
}
function pgAlign(){ // put the strip on slide PGI (after building, and when the width changes)
  const pg=$('#pager');pgW=pg.clientWidth;pg.scrollLeft=(pgRtl()?-1:1)*(PGI+pgOff)*pgW;
}
function pgSeen(user){ // the page shown counts: the place, the progress, the last page finishes
  const N=PGS.length,p=Math.min(PGI,N-1);
  pgPut(p);
  const prog=N>1?p/(N-1):1;if(!DOC.slim&&prog>(ST.maxP||0)+.004) ST.maxP=prog;
  if(p===N-1&&!ST.finished&&!DOC.slim){ST.finished=true;ST.maxP=1;}
  const num=DOC.slim&&(PGS[p].slim?`${DOC.slim.n} kept`:'Page '+pgNo(pgPid(p))),lbl=num||(PGI>=N?`${N} pages`:`${PGI+1} / ${N}`);
  $('#barTitle small').textContent=lbl;const pn=$('#pmNum');if(pn){const c=chapNum(DOC.title);pn.textContent=(c?`Ch ${c.n} · `:'')+(num||`${Math.min(PGI+1,N)} / ${N}`);} // a chapter's number leads when its title has one // the end page reads as the last page (Nhat)
  const sl=$('#pmSlide input');if(sl){sl.value=Math.min(PGI+1,N);pgSlFill(sl);} // the slider follows a swipe
  pgBmSync();
  lesCover(pgSlide(PGI)); // answers shown on the page left behind are covered again
  if(picPid&&PGI<N&&picPid!==pgPid(PGI)) hideTool(); // the toolbar was for the page left behind
  if(user) saveState();
}
function pgBars(on){document.body.classList.toggle('pgbars',on);}
// the strip came to rest: on a page, the end page, or a chapter beyond (opened)
function pgSettle(){
  const pg=$('#pager'),k=Math.round(Math.abs(pg.scrollLeft)/Math.max(1,pg.clientWidth)),s=pg.children[k];
  if(!s||!DOC) return;
  if(pg.clientWidth!==pgW){pgAlign();return;} // the width changed (a turned phone, a resized window): the strip is put back on its page, not read
  if(s.dataset.side){
    if(pgTouch) return; // the finger is still down: its lift settles again
    if(performance.now()-pgBuilt<PG_CARRY){pgAlign();return;} // carried there just after this chapter opened: back to its page
    pgSide(s.dataset.side);return;
  }
  const i=s.hasAttribute('data-end')?PGS.length:+s.dataset.i;
  if(i===PGI) return;
  if(pendingSegs){getSelection().removeAllRanges();hideTool();} // words selected on the page left behind
  PGI=i;pgFill();pgSeen(true);pgBars(false);pgAhead();
}
// The next chapter of a series of manga chapters, read into this device's store while this one is read in page view, a few
// pages before its end: on line, never with the browser's data saver on, one chapter, and only a book of pages (its shelf
// entry has no words). The chapter after is read ahead once this one has been opened, in turn.
let aheadId='';
function pgAhead(){
  if(!DOC||!PAGES||!DB||!DB.prefetch) return;
  const sr=seriesOf(DOC.id),to=sr&&sr.next;if(!to||aheadId===to.id) return;
  if(!aheadWanted({pageView:PGON,online:navigator.onLine!==false,saveData:!!(navigator.connection&&navigator.connection.saveData),n:PGS.length,at:PGI,next:META.find(x=>x.id===to.id)})) return;
  aheadId=to.id;
  DB.prefetch(to.id).then(ok=>{if(!ok&&aheadId===to.id) aheadId='';}); // a failed read may be tried again from the next page
}
async function pgSide(side){
  if(pgLeaving) return;
  const sr=seriesOf(DOC.id),to=sr&&sr[side==='next'?'next':'prev'];if(!to) return;
  pgLeaving=true;keepPos();await saveState(true);openBook(to.id,{pg:side==='next'?0:'last',nav:'replace'}); // a chapter is the same reading: its entry replaces this one, so Back (the edge swipe included) leaves for where reading began, not through every chapter (Nhat, 2026-12-11)
}
function pgGo(i){ // to page i (the end page is PGS.length), as a swipe would
  const pg=$('#pager'),s=pgSlide(i);if(!s) return;
  pg.scrollLeft=(pgRtl()?-1:1)*(i+pgOff)*pg.clientWidth;pgSettle();
}
$('#pager').addEventListener('scroll',()=>{clearTimeout(pgT);pgT=setTimeout(pgSettle,100);},{passive:true});
const PG_CARRY=700; // ms after a chapter opens in which an outer slide isn't taken
$('#pager').addEventListener('touchstart',e=>{pgTouch=e.touches.length;},{passive:true});
for(const ev of ['touchend','touchcancel']) $('#pager').addEventListener(ev,e=>{pgTouch=e.touches.length;if(!pgTouch){clearTimeout(pgT);pgT=setTimeout(pgSettle,100);}},{passive:true});
if('ResizeObserver' in window) new ResizeObserver(()=>{if(PGON&&DOC&&$('#pager').clientWidth!==pgW) pgAlign();}).observe($('#pager'));
if(window.visualViewport) visualViewport.addEventListener('resize',()=>{if(PGON) $('#pager').classList.toggle('zoomed',visualViewport.scale>1.02);});
// a tap: the left third and right third turn (to the next page on the side the book reads toward), the middle shows or hides the bars
// Taps stay instant at the edges. A double tap is read in the middle third only: the first tap shows or hides the bars as ever, a second within
// PG_DBL ms puts the bars back as they were and opens the page's box. An edge tap swallows taps for PG_DBL ms, so a double tap there turns once.
const PG_DBL=300;let pgLast={t:0,mid:false,bars:false};
// Zoomed in (a pinch), a double tap anywhere on the page, two taps within PG_DBL and 40 px, zooms back out to the whole page so a swipe turns pages
// again (Nhat, 2026-12-21: "manga reading page view. feature: double tap to zoom out snap to full page to allow navigate back forth"). A single tap does
// nothing. The browser has no script call for zoom, so the viewport meta is changed for a moment and its own content put back (a pinch works again).
// One change carries both resets, each engine answering its own: a new initial-scale drops Chrome to scale 1 (maximum-scale=1 does not, in Chrome's
// mobile emulation), maximum-scale=1 is the known reset on iOS Safari. In one step, not two 80 ms apart, so the phone starts zooming out at once
// (Nhat, 2026-12-23: "double tap works on my phone though kinda slow"). A tap that moved is a pan and fires no click.
// A pinch that zooms out and ends under PG_SNAP snaps the rest of the way to the whole page, so a swipe or an edge tap turns again (Nhat, 2026-12-23:
// "allow pinching out for fully snap to full page so i can swipe/tap left and right to navigate"). A pinch out from far in that stays above it is left alone.
const PG_SNAP=1.5;let zmTap={t:0,x:0,y:0},zmMeta=null,zmPinch=0;
function pgZoomOut(){
  const m=document.querySelector('meta[name=viewport]');if(!m||zmMeta!==null) return;
  const o=zmMeta=m.getAttribute('content')||'';
  const back=()=>{try{m.setAttribute('content',o);}finally{zmMeta=null;}};
  try{
    m.setAttribute('content',o.replace(/initial-scale=[\d.]+/,'initial-scale=1.001')+',maximum-scale=1');
    setTimeout(back,150);
  }catch(err){back();}
}
// a pinch on the page: the scale it started at; when the last finger lifts, a pinch that went out and ended under PG_SNAP snaps to the whole page
$('#pager').addEventListener('touchstart',e=>{if(PGON&&e.touches.length>1&&!zmPinch&&window.visualViewport) zmPinch=visualViewport.scale;},{passive:true});
for(const ev of ['touchend','touchcancel']) $('#pager').addEventListener(ev,e=>{
  if(e.touches.length||!zmPinch) return;
  const from=zmPinch;zmPinch=0;
  setTimeout(()=>{const s=visualViewport.scale;if(PGON&&s>1.02&&s<PG_SNAP&&s<from-.05) pgZoomOut();},120); // the scale once Safari's pinch has settled
},{passive:true});
// On a text page a tap that ends a selection or closes the toolbar only does that: it doesn't turn the page
let pgBusy=false;
$('#pager').addEventListener('pointerdown',e=>{pgBusy=!!e.target.closest('.pgs.txt,.pgtext')&&(!getSelection().isCollapsed||!tool.classList.contains('hidden'));},true);
$('#pager').addEventListener('click',e=>{
  if(PGON&&e.target.closest('.pgs.txt,.pgtext')){
    if(pgBusy){pgBusy=false;return;}
    if(!getSelection().isCollapsed) return;
    const m=e.target.closest('mark.hl');if(m&&!e.target.closest('a')){showTool(m.getBoundingClientRect(),HL.find(h=>h.id===m.dataset.h));return;}
  }
  if(PGON&&$('#pager').classList.contains('zoomed')){
    if(e.target.closest('a,button,#pgMini,#pmSlide')) return;
    const t=performance.now(),p=zmTap;
    if(t-p.t<PG_DBL&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<40){zmTap={t:0,x:0,y:0};pgZoomOut();}else zmTap={t,x:e.clientX,y:e.clientY};
    return;}
  if(!PGON||e.target.closest('a,button,#pgMini,#pmSlide')) return;
  const sl=$('#pmSlide');if(sl&&!sl.hidden){pgSlider(false);return;} // a tap away hides the slider and does nothing else
  const r=$('#pager').getBoundingClientRect(),x=(e.clientX-r.left)/r.width,t=performance.now(),dt=t-pgLast.t,prev=pgLast;
  if(x>1/3&&x<2/3){
    if(prev.mid&&dt<PG_DBL){pgLast={t:0,mid:false,bars:false};pgBars(prev.bars);if(!e.target.closest('.pgtext')) pgBox(new DOMRect(e.clientX,e.clientY,0,0));return;}
    const was=document.body.classList.contains('pgbars');pgLast={t,mid:true,bars:was};pgBars(!was);return;}
  if(!prev.mid&&dt<PG_DBL){pgLast.t=t;return;} // the second tap of a double tap on an edge: the first already turned
  pgLast={t,mid:false,bars:false};
  const left=x<=1/3;pgGo(PGI+(left===pgRtl()?1:-1));
});
function pgLines(e,s){ // the up and down arrows go to the lines below the picture of slide s, and back
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp'||e.metaKey||e.ctrlKey||e.altKey||!s||!s.classList.contains('duo')||e.target.closest&&e.target.closest('[role=slider]')) return false;
  e.preventDefault();s.scrollBy({top:(e.key==='ArrowDown'?1:-1)*s.clientHeight*.4,behavior:'smooth'});return true;
}
function pgKeyDir(e){ // the pages a key turns: 1, -1 or 0
  if(e.metaKey||e.ctrlKey||e.altKey||e.key===' '&&e.target.closest('button,a,select,[role=slider]')) return 0; // Space presses the focused control
  let d=0;
  if(e.key==='ArrowLeft') d=pgRtl()?1:-1;
  else if(e.key==='ArrowRight') d=pgRtl()?-1:1;
  else if(e.key==='PageDown'||(e.key===' '&&!e.shiftKey)) d=1;
  else if(e.key==='PageUp'||(e.key===' '&&e.shiftKey)) d=-1;
  return d;
}
function pgKey(e){
  // while a book loads its pages turn (peekGo), never those of the chapter left behind, still open under it
  if(!$('#busy').classList.contains('hidden')){const d=pgKeyDir(e);if(d){e.preventDefault();peekGo(d);}else pgLines(e,pkBox.children[peekAt()]);return true;}
  if(!PGON||document.querySelector('.modal:not(.hidden),.drawer.open')) return false;
  if(pgLines(e,pgSlide(PGI))) return true;
  const d=pgKeyDir(e);if(!d) return false;
  e.preventDefault();pgGo(PGI+d);return true;
}
// the bar's two buttons: the mode (kept at the page) and the order
$('#bPgMode').onclick=()=>{
  if(!DOC||!PAGES) return;
  if(!PGON){const e=topBlock(),i=e?pgIdx(e.dataset.pid):-1;PGI=Math.max(0,i<0?pgAt()||0:i);} // from Scroll: the page at the top
  else PGI=Math.min(PGI,PGS.length-1);
  pgPut(PGI);ls.set('pgmode',PGON?'scroll':'pages');
  const toScroll=PGON,id=DOC.id;
  holdPos=toScroll;buildReader();pgBars(true);
  // the page is placed once the pictures decode (up to 8 s): by then the book may be closed, another open, or Pages back on
  if(toScroll) requestAnimationFrame(()=>Promise.race([Promise.all([...document.querySelectorAll('#col figure.fig img')].map(im=>im.decode().catch(()=>{}))),new Promise(r=>setTimeout(r,8000))]).then(()=>{
    if(!DOC||DOC.id!==id||PGON) return;
    holdPos=false;const f=bmEl(pgPid(pgAt()));if(f) f.scrollIntoView();lastH=0;onScroll();}));
  else window.scrollTo(0,0);
  saveState();
};
$('#bPgDir').onclick=()=>{
  if(!PGON) return;
  ls.set('pgdir',pgRtl()?'ltr':'rtl');pgSync();
  toast(pgRtl()?'Right to left (manga)':'Left to right (comics)');
};

/* footnotes, images, marks */
$('#col').addEventListener('click',e=>{
  const fn=e.target.closest('.fn');
  if(fn){e.preventDefault();const p=fn.closest('.hp'),n=fn.dataset.n;
    const ex=p.nextElementSibling&&p.nextElementSibling.classList.contains('fn-card')&&p.nextElementSibling.dataset.n===n;
    document.querySelectorAll('.fn-card').forEach(c=>c.remove());document.querySelectorAll('.fn[aria-expanded="true"]').forEach(f=>f.setAttribute('aria-expanded','false'));
    if(!ex){const note=DOC.notes.find(x=>String(x.n)===n);const c=document.createElement('div');c.className='fn-card';c.dataset.n=n;const nb=note&&blockIndex[note.id];c.innerHTML=`<b>${n}</b>`+(nb?`<span class="hp" data-pid="${note.id}">${inlineHTML(nb)}</span>`:esc(note?note.text:'Note not found.'));p.after(c);fn.setAttribute('aria-expanded','true');}
    return;}
  if(PGON&&e.target.closest('figure.fig')){hideTool();return;} // a page in page view: a tap turns the page (the strip's own handler). In Scroll a page is picked like a picture
  const rm=e.target.closest('figure.fig .bkrm');if(rm){removeBookPic(rm.closest('figure').dataset.pid);return;}
  const z=e.target.closest('figure.fig .zoom');if(z){const im=z.parentElement.querySelector('img');if(im){$('#lightbox img').src=im.src;$('#lightbox').classList.remove('hidden');}return;}
  const fg=e.target.closest('figure.fig[data-pid]');if(fg){if(picTapped(e)&&!e.target.closest('a')) pickPic(fg); else hideTool();return;}
  const m=e.target.closest('mark.hl');if(m&&getSelection().isCollapsed&&!e.target.closest('a')) showTool(m.getBoundingClientRect(),HL.find(h=>h.id===m.dataset.h));
});
$('#lightbox').onclick=()=>$('#lightbox').classList.add('hidden');
// A picture is picked by a tap: a press that moves 8 px or less (as the note box counts taps) and selects nothing; a
// scroll or a drag that starts on it doesn't count. Enter or Space on a focused picture picks it too.
let picDown=null;
$('#col').addEventListener('pointerdown',e=>{picDown=e.target.closest('figure.fig')?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;});
$('#col').addEventListener('pointermove',e=>{if(picDown&&e.pointerId===picDown.id&&far(e,picDown)) picDown.moved=true;});
$('#col').addEventListener('pointercancel',()=>{picDown=null;});
const picTapped=e=>{const d=picDown;picDown=null;return !!d&&!d.moved&&!far(e,d)&&getSelection().isCollapsed;};
$('#col').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('figure.fig[data-pid]')){e.preventDefault();pickPic(e.target);}});

/* ================= highlighting ================= */
const tool=$('#tool');let pendingSegs=null,editing=null,picPid=null; // picPid: the picture the toolbar is for
const coarse=matchMedia('(pointer:coarse)').matches;
function pointOffset(block,node,off){const r=document.createRange();r.setStart(block,0);try{r.setEnd(node,off);}catch(e){return 0;}const f=r.cloneContents();f.querySelectorAll('.fn,rt').forEach(x=>x.remove());return f.textContent.length;}
function rangeToSegs(range){
  const segs=[];
  document.querySelectorAll('#col .hp,#pager .hp').forEach(b=>{
    if(!range.intersectsNode(b)) return;const pid=b.dataset.pid;if(!blockIndex[pid]) return;const t=blockIndex[pid].text;
    let s=b.contains(range.startContainer)?pointOffset(b,range.startContainer,range.startOffset):0;
    let e=b.contains(range.endContainer)?pointOffset(b,range.endContainer,range.endOffset):t.length;
    s=Math.max(0,Math.min(s,t.length));e=Math.max(0,Math.min(e,t.length));
    while(s<e&&/\s/.test(t[s]))s++;while(e>s&&/\s/.test(t[e-1]))e--;
    if(e>s){const ex=segs.find(x=>x.pid===pid);if(ex){ex.s=Math.min(ex.s,s);ex.e=Math.max(ex.e,e);}else segs.push({pid,s,e});}
  });
  return segs;
}
function segText(h){return h.segs.map(s=>blockIndex[s.pid]?blockIndex[s.pid].text.slice(s.s,s.e):'').join('\n\n');}
function rerender(pids){pgHlMarks();new Set(pids).forEach(pid=>{if(picIndex[pid]){paintPic(pid);return;}const b=blockIndex[pid];if(!b||b.t==='code')return;document.querySelectorAll(`#col .hp[data-pid="${pid}"],#pager .hp[data-pid="${pid}"]`).forEach(el=>{el.innerHTML=inlineHTML(b);});});}
// a picture's figure keeps its image (no reload, no flicker): only its classes change
function paintPic(pid){const h=picHl(pid);document.querySelectorAll(`#col figure.fig[data-pid="${pid}"]`).forEach(f=>{f.className='fig'+picCls(h)+(f.classList.contains('sel')?' sel':'');if(h) f.dataset.h=h.id; else delete f.dataset.h;});}
function commit(){ST.hl=HL;saveState();updateCount();pgHlMarks();if($('#drawer').classList.contains('open'))renderDrawer();}
const newHlId=now=>'h'+now.toString(36)+Math.random().toString(36).slice(2,5);
// A tapped picture's highlight. color null (the toolbar's Note): Sunny. One already there is recoloured.
function addPic(pid,color){
  let h=picHl(pid);
  if(h){if(color) h.color=color;}
  else{const now=Date.now();h={id:newHlId(now),color:color||'sun',note:'',segs:[{pid,s:0,e:0}],img:true,at:now};HL=HL.concat(h);}
  commit();rerender([pid]);return h;
}
function pickPic(fg){const pid=fg.dataset.pid;if(!picIndex[pid]) return;getSelection().removeAllRanges();showTool(fg.getBoundingClientRect(),picHl(pid)||null,pid);}
function markPicked(){document.querySelectorAll('#col figure.sel').forEach(f=>f.classList.remove('sel'));if(picPid) document.querySelectorAll(`#col figure.fig[data-pid="${picPid}"]`).forEach(f=>f.classList.add('sel'));}
// A new highlight joins the ones it overlaps or touches (joinHighlights in parse.js); "Joined N highlights · Undo".
// color null (the toolbar's Note): the colour of the one it joins, else Sunny. said: the toast when nothing joins.
function addHighlight(segs,color,note,said){
  const now=Date.now(),texts={},linked=new Set(),id=DOC.id;
  segs.forEach(s=>{texts[s.pid]=blockIndex[s.pid]&&blockIndex[s.pid].text;});
  if(WORDS) WORDS.forEach(w=>{if(isFact(w)&&w.bookId===id) linked.add(w.hlId);});
  const {h,hit,n}=joinHighlights(HL,{id:newHlId(now),color:color||null,note:note||'',segs,at:now},texts,order,linked);
  if(!h.color) h.color='sun';
  const was=JSON.parse(JSON.stringify(hit));
  HL=HL.filter(x=>!hit.includes(x)).concat(h);commit();rerender(h.segs.map(s=>s.pid));
  if(n) toast(`Joined ${n} highlights`,{label:'Undo',run:()=>unjoin(id,h,was)});else if(said) toast(said);
  return h;
}
// Undo for a join: the joined highlight gives way to the ones it was made from, as they were.
async function unjoin(id,h,was){
  const open=!!(DOC&&DOC.id===id),st=open?ST:await DB.get('state:'+id),hl=open?HL:st&&st.hl,i=hl?hl.findIndex(x=>x.id===h.id):-1;
  if(i<0) return;
  const before=open?null:marksSnap(st);
  hl.splice(i,1,...was);
  if(open){commit();rerender(h.segs.map(s=>s.pid));if(noteTarget===h) closeNote();}
  else{await pushMarks(id,st,before);const m=META.find(x=>x.id===id);if(m){m.hl=hl.length;DB.put('meta:'+id,m);}}
  toast('Undone');
}
// The pen's number in the bar: highlights plus bookmarks, as the Highlights drawer's "All" counts them (Nhat, 2026-12-08)
function penCount(){const c=$('#hlCount');if(c&&DOC) c.textContent=HL.length+bmSorted().length;}
function updateCount(){
  penCount();const lm=$('#landMsg');if(!lm)return;const nn=HL.filter(h=>h.note).length;
  const txt=!PAGES||DOC.blocks.some(b=>b.text);$('#landOpen').classList.toggle('hidden',!HL.length);['#landCopy','#landExp'].forEach(s=>$(s).classList.toggle('hidden',!HL.length||!txt));
  lm.textContent=PAGES?'You made it to the end of the chapter.':HL.length?`You marked ${HL.length} highlight${HL.length>1?'s':''}${nn?` and wrote ${nn} note${nn>1?'s':''}`:''}. Take them with you.`:'You made it to the end. Select any passage above to highlight it.';
}
// h: the highlight tapped (its colour marked, Remove); pic: a tapped picture's block id (no Word for a picture)
function showTool(rect,h,pic){
  editing=h||null;picPid=pic||null;markPicked();
  const two=!h&&!pic&&!!picAfter(pendingSegs); // Picture is offered: on a phone the buttons take a second row, so the colours keep their width
  // background-color, not the background shorthand, so the stylesheet's background-clip holds (styles.css, #tool .sw)
  tool.innerHTML=PICKS.map((c,i)=>{const m=`${esc(meaning(c[0]))} (${i+1})`;return `<button class="sw${h&&h.color===c[0]?' on':''}" style="background-color:var(--${c[0]}S)" data-c="${c[0]}" aria-label="${m}" title="${m}"></button>`;}).join('')+
    `<span class="sep"></span><button class="tb" data-a="note">${h&&h.note?'Edit note':'Note'}</button>`+(h?`<button class="tb" data-a="del">Remove</button>`:pic?'':`<button class="tb" data-a="word">Word</button>`+(two?`<button class="tb" data-a="pic">Picture</button>`:'')+bmButton(pendingSegs&&pendingSegs[0]&&pendingSegs[0].pid))+(pic&&PAGES?bmButton(pic):''); // a page also takes the ribbon; a picture in a text book does not
  tool.classList.remove('hidden');
  tool.classList.toggle('pgbox',PGON&&!!pic||two&&coarse);tool.classList.toggle('two',two);
  if(coarse){tool.classList.add('docked');return;}
  tool.classList.remove('docked');const w=tool.offsetWidth,hh=tool.offsetHeight;
  let top=rect.top-hh-10;if(top<70)top=rect.bottom+10;
  top=Math.max(70,Math.min(top,innerHeight-hh-10)); // a page taller than the window: the bar floats over it, on screen
  tool.style.top=top+'px';tool.style.left=Math.max(10,Math.min(innerWidth-w-10,rect.left+rect.width/2-w/2))+'px';tool.style.transform='none';
}
function hideTool(){tool.classList.add('hidden');pendingSegs=null;editing=null;if(picPid){picPid=null;markPicked();}if(remotePending&&DOC) applyHeld();dropGone();}
tool.addEventListener('mousedown',e=>e.preventDefault());
tool.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.c){
    if(editing){editing.color=b.dataset.c;commit();rerender(editing.segs.map(s=>s.pid));}
    else if(pendingSegs){addHighlight(pendingSegs,b.dataset.c);getSelection().removeAllRanges();}
    else if(picPid) addPic(picPid,b.dataset.c);
    hideTool();return;}
  if(b.dataset.a==='del'&&editing){const pids=editing.segs.map(s=>s.pid),tr=trashHighlights([editing]);HL=HL.filter(x=>x!==editing);commit();rerender(pids);hideTool();movedToTrash(tr);return;}
  if(b.dataset.a==='bm'&&(pendingSegs||picPid)){ // bookmarks, or un-bookmarks, the paragraph where the selection starts, or the picked page
    const pid=pendingSegs?pendingSegs[0].pid:picPid,had=bmList().find(x=>x.pid===pid);getSelection().removeAllRanges();hideTool();
    if(had) bmRemove(had.id); else bmAdd(pid);return;}
  if(b.dataset.a==='word'&&pendingSegs){saveWordFromSel(pendingSegs);return;}
  if(b.dataset.a==='pic'&&pendingSegs){const pid=picAfter(pendingSegs);if(!pid) return;bkTo={book:DOC.id,pid};getSelection().removeAllRanges();hideTool();$('#bkPic').click();return;}
  if(b.dataset.a==='note'){let h=editing;if(!h&&pendingSegs){h=addHighlight(pendingSegs,null);getSelection().removeAllRanges();}else if(!h&&picPid) h=addPic(picPid,null);if(h)openNote(h,tool.getBoundingClientRect());hideTool();}
});
/* Pictures in a book: select text, Picture, pick an image; it lands after that paragraph, with a Remove button. The book's text is never
   rewritten: the picture is its own record "pic:<id>" ({id, src}, at most PLATE_BYTES, never changed), and its place is an entry of the reading
   state, ST.pc: [{id, pid, at, w, h}] (pid the block it follows), stored and synced one by one as bookmarks are. withPics puts a block
   {t:'img', pic:true, id} in the open book for each, so highlights and the exports take it as any picture; bareDoc takes them out before a book is
   saved. Not in books of pages. Removing one sends it to the Trash (kind 'picture') with its highlight; the record goes with Delete forever. */
const PICS=new Map(); // the open book's added pictures read so far, id → data URL
function withPics(doc,pc){
  const blocks=(doc.blocks||[]).filter(b=>!b.pic);
  if(!(pc||[]).length||isPages({...doc,blocks})) return blocks.length===(doc.blocks||[]).length?doc:{...doc,blocks};
  const at=new Map(),ids=new Set(blocks.map(b=>b.id)),last=blocks[blocks.length-1];
  for(const p of [...pc].sort((a,b)=>a.at-b.at||(a.id<b.id?-1:1))){const k=ids.has(p.pid)?p.pid:last&&last.id;if(!at.has(k)) at.set(k,[]);at.get(k).push(p);} // a place no longer in the book: the end
  return {...doc,blocks:blocks.flatMap(b=>[b,...(at.get(b.id)||[]).map(p=>({t:'img',id:p.id,pic:true,src:'',alt:'',w:p.w,h:p.h,sec:b.sec}))])};
}
const bareDoc=doc=>({...doc,blocks:doc.blocks.filter(b=>!b.pic&&!b.gone)});
// A mark made on a device that was offline while its page was removed (slim) is still a mark: it shows, with a blank page that says so
const GONE_PIC='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#eee"/><text x="300" y="400" font-family="sans-serif" font-size="32" text-anchor="middle" fill="#555">This page was removed</text></svg>');
function withGone(doc,hl,bm){
  if(!doc.slim) return doc;
  const have=new Set(doc.blocks.map(b=>b.id)),miss=[...new Set([...(hl||[]).flatMap(h=>(h.segs||[]).map(g=>g.pid)),...(bm||[]).map(b=>b.pid)])].filter(p=>p&&!have.has(p));
  return miss.length?{...doc,blocks:[...doc.blocks,...miss.map(id=>({t:'img',id,gone:true,sec:0,src:GONE_PIC,alt:'A removed page'}))]}:doc;
}
// Picture is offered on a selection that starts in the text of a book that isn't pages (not in a footnote): the block it would follow, else null
const picAfter=segs=>{const pid=segs&&segs[0]&&segs[0].pid;return DOC&&!PAGES&&pid&&DOC.blocks.some(b=>b.id===pid)?pid:null;};
// a newer Kindle export gives its passages new ids (map): a picture follows its passage, or the nearest one before it that is still there
function movePics(pc,old,map,now){
  const ord=old.filter(b=>!b.pic).map(b=>b.id);
  return pc.map(p=>{let i=ord.indexOf(p.pid);while(i>=0&&!map[ord[i]]) i--;return {...p,pid:i>=0?map[ord[i]]:(now[0]||{}).id||p.pid};});
}
// An added picture's <img>: an empty one of its size until it is read, so nothing moves when it shows
const picBlank=p=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${p.w||600}" height="${p.h||400}"/>`);
const picAttrs=p=>p.pic&&!p.src?`src="${PICS.get(p.id)||picBlank(p)}"${PICS.has(p.id)?'':` data-pic="${esc(p.id)}"`}`:`src="${esc(p.src)}"`;
// Reads the pictures near the screen only: a long book's are never all in memory at once by being opened
const picSeen=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){picSeen.unobserve(e.target);readPic(e.target);}}),{rootMargin:'1200px 0px'});
function watchPics(root){root.querySelectorAll('img[data-pic]').forEach(im=>picSeen.observe(im));}
async function readPic(im){
  const id=im.dataset.pic,db=DB;if(!id||!db) return;
  const r=PICS.has(id)?{src:PICS.get(id)}:await db.get('pic:'+id).catch(()=>null);
  if(db!==DB||!im.isConnected) return;
  if(r&&typeof r.src==='string'){if(picIndex[id]) PICS.set(id,r.src);im.src=r.src;delete im.dataset.pic;return;}
  const f=im.closest('figure');if(f&&!f.querySelector('.imgfail')) im.insertAdjacentHTML('afterend','<span class="imgfail">This picture isn’t on this device yet. Connect to the internet to see it.</span>');
}
addEventListener('online',()=>document.querySelectorAll('figure .imgfail').forEach(x=>{const im=x.previousElementSibling;if(im&&im.matches('img[data-pic]')){x.remove();readPic(im);}}));
// The open book drawn again with the pictures ST.pc names, the paragraph at the top of the screen staying where it is
function redrawPics(){
  const e=topBlock(),pid=e&&e.dataset.pid,top=e?e.getBoundingClientRect().top:0;
  DOC=withPics(DOC,ST.pc);for(const id of [...PICS.keys()]) if(!ST.pc.some(p=>p.id===id)) PICS.delete(id);
  buildReader();
  const n=pid&&bmEl(pid);if(n) window.scrollTo({top:scrollY+n.getBoundingClientRect().top-top,behavior:'instant'});
  onScroll();if($('#drawer').classList.contains('open')) renderDrawer();
}
let bkTo=null; // {book, pid}: where the picture being picked goes
$('#bkPic').addEventListener('change',async e=>{
  const f=e.target.files[0],to=bkTo;e.target.value='';bkTo=null;if(!f||!to) return;
  const src=await shrinkImage(f);
  if(!src||!src.startsWith('data:image/')){toast('That file isn’t a picture I can read.');return;}
  if(src.length>PLATE_BYTES){toast(`Not added: the picture is ${kb(src.length)} KB, over ${kb(PLATE_BYTES)} KB. Try a smaller one.`);return;}
  const im=new Image();im.src=src;await im.decode().catch(()=>{});
  const now=Date.now(),p={id:'p'+now.toString(36)+Math.random().toString(36).slice(2,6),pid:to.pid,at:now,w:im.naturalWidth,h:im.naturalHeight};
  DB.put('pic:'+p.id,{id:p.id,src}); // the picture first, then the place that names it
  if(DOC&&DOC.id===to.book){PICS.set(p.id,src);ST.pc.push(p);saveState();redrawPics();}
  else DB.markSet(to.book,'pc',p); // the book was left while the picture was being read
  toast('Picture added');
});
function removeBookPic(id){
  const p=ST.pc.find(x=>x.id===id);if(!p) return;
  const gone=HL.filter(h=>h.img&&h.segs[0].pid===id),b=blockIndex[p.pid];
  const e=toTrash('picture',{bookId:DOC.id,title:DOC.title,pic:p,items:gone,quote:b?wordsOf(b.text,12):''});
  ST.pc=ST.pc.filter(x=>x.id!==id);if(gone.length) HL=HL.filter(h=>!gone.includes(h));
  commit();redrawPics();movedToTrash(e);
}
// A picture back from the Trash, with its highlight, in the book it came from, open or not. Its record is still there.
async function restorePic(e){
  const id=e.bookId,open=!!(DOC&&DOC.id===id),p=e.pic;
  const r=PICS.has(p.id)?true:await DB.get('pic:'+p.id).catch(()=>null);
  if(!r) return navigator.onLine===false?'Can’t restore: its picture isn’t on this device. Connect to the internet and try again.':'Can’t restore: its picture is gone.';
  const st=open?ST:(await DB.get('state:'+id))||{hl:[],pos:0,maxP:0,done:[]},before=open?null:marksSnap(st),hl=open?HL:(st.hl=st.hl||[]);
  st.pc=st.pc||[];if(!st.pc.some(x=>x.id===p.id)) st.pc.push(p);
  hl.push(...(e.items||[]).filter(h=>!hl.some(x=>x.id===h.id)));
  if(open){commit();redrawPics();}
  else{await pushMarks(id,st,before);const m=META.find(x=>x.id===id);if(m){m.hl=hl.length;DB.put('meta:'+id,m);}}
  DB.del('trash:'+e.id);return '';
}
// The records of a book's added pictures, deleted with it. Not if the state can't be read: a picture left over is better than one lost.
async function forgetPics(id,db){const s=await db.get('state:'+id).catch(()=>null);(s&&s.pc||[]).forEach(p=>db.del('pic:'+p.id));}
let selT;
function checkSel(){
  const sel=getSelection();
  if(!DOC||sel.isCollapsed||!sel.rangeCount){if(!editing&&!picPid)hideTool();return;}
  const r=sel.getRangeAt(0);if(!inText(r.commonAncestorContainer))return;
  const segs=rangeToSegs(r);if(!segs.length){hideTool();return;}
  pendingSegs=segs;showTool(r.getBoundingClientRect(),null);
}
document.addEventListener('selectionchange',()=>{clearTimeout(selT);selT=setTimeout(checkSel,coarse?350:180);});
document.addEventListener('mousedown',e=>{if(!tool.contains(e.target)&&!e.target.closest('mark.hl,#col figure.fig,#lightbox')&&!$('#noteBox').contains(e.target)){editing=null;if(getSelection().isCollapsed)hideTool();}});
addEventListener('scroll',()=>{if(tool.classList.contains('hidden')||coarse)return;if(editing||picPid){hideTool();return;}const sel=getSelection();if(pendingSegs&&sel.rangeCount&&!sel.isCollapsed){const s=pendingSegs;showTool(sel.getRangeAt(0).getBoundingClientRect(),null);pendingSegs=s;}},{passive:true});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){hideTool();closeDrawers();saveNote();saveEntry();$('#lightbox').classList.add('hidden');document.querySelectorAll('.modal:not(.hidden)').forEach(dismiss);return;}
  if(e.target.matches('textarea,input,[contenteditable]'))return;
  if(pgKey(e)) return;
  if(e.key==='b'&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&DOC&&!$('#reader').classList.contains('hidden')&&!document.querySelector('.modal:not(.hidden)')){e.preventDefault();bmAdd();return;}
  if(/^[1-9]$/.test(e.key)&&PICKS[+e.key-1]&&(pendingSegs||picPid&&!editing)&&!tool.classList.contains('hidden')){
    const c=PICKS[+e.key-1][0];if(pendingSegs){addHighlight(pendingSegs,c);getSelection().removeAllRanges();}else addPic(picPid,c);hideTool();}
});
// The note box and the word card stay inside the visible area, which an on-screen keyboard shrinks (visualViewport;
// on an iPhone the page keeps its full height under the keyboard): docked at the bottom when `at` is null, else with
// its top left corner at `at`, moved inside if need be. Their max-height keeps them inside as they grow (styles.css).
// → where it went: null when docked, else {x,y}.
function placeCard(box,at){
  const vv=window.visualViewport,vt=vv?vv.offsetTop:0,vl=vv?vv.offsetLeft:0,vh=vv?vv.height:innerHeight,vw=vv?vv.width:innerWidth,s=box.style;
  if(!at){
    const sab='env(safe-area-inset-bottom,0px)';
    Object.assign(s,{left:'50%',transform:'translateX(-50%)',top:'auto',bottom:`calc(${sab} + 16px)`});
    const under=box.getBoundingClientRect().bottom-(vt+vh-16); // under the keyboard: lift it above
    if(under>0) s.bottom=`calc(${sab} + ${16+under}px)`;
    s.maxHeight=`calc(${box.getBoundingClientRect().bottom-vt-12}px - env(safe-area-inset-top,0px))`;
    return null;
  }
  Object.assign(s,{transform:'none',bottom:'auto',maxHeight:vh-24+'px'});
  const x=Math.max(vl+10,Math.min(vl+vw-box.offsetWidth-10,at.x)),y=Math.max(vt+12,Math.min(vt+vh-box.offsetHeight-12,at.y));
  Object.assign(s,{left:x+'px',top:y+'px',maxHeight:vt+vh-y-12+'px'});
  return {x,y};
}
// On a phone (a coarse pointer or a narrow screen) the note box and the word card are sheets across the screen, docked
// above the keyboard, whose fields grow with their text up to the visible area (the box's max-height) and then scroll
// inside themselves: a fixed-height field showed three lines of a long note, and an iPhone has no grip to make it taller.
// → whether box opens as a sheet; a field grown there (ta) goes back to its usual height when it doesn't.
function asSheet(box,ta){
  const s=coarse||innerWidth<600;
  if(!s&&box.classList.contains('sheet')) ta.style.height='';
  box.classList.toggle('sheet',s);return s;
}
// A sheet's text field grown to its text, at most max px. Also run when the visible area changes; a caret at the end
// (where it is on opening) stays in view as the field shrinks (end: scrolled to its end, else where it was).
function growTa(ta,max=Infinity,end=ta.selectionEnd===ta.value.length){
  const st=ta.scrollTop;
  ta.style.height='auto';ta.style.height=Math.min(max,ta.scrollHeight+ta.offsetHeight-ta.clientHeight)+'px';
  ta.scrollTop=end?ta.scrollHeight:st;
}
let noteTarget=null,noteAt=null; // the highlight whose note is open (noteAt: unused now; the box is placed by placeNote)
// The editor (#noteTa) is a contenteditable; the note is Markdown. noteHTML / editorToNote come from parse.js (looked up at
// call time); the fallbacks keep plain text. `value` reads and writes it as Markdown, as the old textarea's did.
const toHTML=s=>(globalThis.noteHTML||(x=>esc(x).replace(/\n/g,'<br>')))(s);
const toNote=h=>(globalThis.editorToNote||(x=>{const t=document.createElement('textarea');t.innerHTML=x.replace(/<div[^>]*><br\s*\/?><\/div>/gi,'<div></div>').replace(/<br\s*\/?>/gi,'\n').replace(/<(div|p)[^>]*>/gi,'\n').replace(/<[^>]+>/g,'');return t.value.replace(/^\n/,'');}))(h);
const NED=$('#noteTa');
Object.defineProperty(NED,'value',{get:()=>toNote(NED.innerHTML),set:v=>{NED.innerHTML=toHTML(v);}});
NED.addEventListener('paste',e=>{e.preventDefault();const t=(e.clipboardData||window.clipboardData).getData('text/plain');document.execCommand('insertText',false,t);});
const fmtState=()=>document.querySelectorAll('#noteBox .fmt button').forEach(b=>{let on=false;try{on=document.queryCommandState(b.dataset.cmd);}catch(_){}b.setAttribute('aria-pressed',on&&document.activeElement===NED?'true':'false');});
document.querySelectorAll('#noteBox .fmt button').forEach(b=>{
  b.addEventListener('pointerdown',e=>e.preventDefault()); // the editor keeps its selection and the keyboard
  b.addEventListener('mousedown',e=>e.preventDefault());
  b.addEventListener('click',()=>{NED.focus();document.execCommand(b.dataset.cmd);fmtState();});
});
NED.addEventListener('keydown',e=>{
  const c=(e.metaKey||e.ctrlKey)&&!e.altKey&&{b:'bold',i:'italic',u:'underline'}[e.key.toLowerCase()];
  if(c){e.preventDefault();document.execCommand(c);fmtState();}
});
document.addEventListener('selectionchange',()=>{if(noteTarget) fmtState();});
// The box: a sheet on a phone (all but the top 12% of the visible area, which shows the dimmed page to tap) (asSheet's rule), sized to the visible area so the bar sits above the keyboard;
// a tall panel at the right on a wide screen with a mouse. Inline styles are for the sheet only.
function placeNote(){
  const nb=$('#noteBox'),s=nb.style,sheet=nb.classList.contains('sheet');
  const vv=window.visualViewport,vt=vv?vv.offsetTop:0,vl=vv?vv.offsetLeft:0,vh=vv?vv.height:innerHeight,vw=vv?vv.width:innerWidth;
  if(!sheet){s.cssText='';Object.assign(s,{top:vt+16+'px',bottom:'auto',height:Math.max(200,vh-32)+'px'});return;}
  const gap=Math.round(vh*.12); // the dimmed page left to tap
  Object.assign(s,{left:vl+'px',top:vt+gap+'px',width:vw+'px',height:vh-gap+'px',transform:'none',bottom:'auto',maxHeight:'none'});
}
const caretIntoView=()=>{const sel=getSelection();if(!sel.rangeCount||!NED.contains(sel.anchorNode)) return;
  const r=sel.getRangeAt(0).cloneRange();r.collapse(false);const c=r.getClientRects()[0],b=NED.getBoundingClientRect();
  if(c&&c.bottom>b.bottom-4) NED.scrollTop+=c.bottom-b.bottom+8;else if(c&&c.top<b.top) NED.scrollTop-=b.top-c.top+8;};
function openNote(h){
  saveCards(); // another note or the word card open: saved first
  noteTarget=h;const nb=$('#noteBox');
  const sheet=coarse||innerWidth<600;nb.classList.toggle('sheet',sheet);nb.classList.toggle('panel',!sheet);
  $('#noteQuote').textContent=segText(h).replace(/\n\n/g,' … ').replace(/\s+/g,' ').trim();
  nb.classList.remove('hidden');noteOrig=h.note||'';NED.value=noteOrig;NED.scrollTop=0;placeNote();
  setTimeout(()=>{NED.focus();const r=document.createRange();r.selectNodeContents(NED);r.collapse(false);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);NED.scrollTop=NED.scrollHeight;fmtState();},30);
}
function growNote(){} // the editor fills the box and scrolls itself
// Autosave: about 1 s after typing stops the note is stored as it is (the box stays open, the editor untouched; only the
// highlight's blocks are redrawn). An emptied note isn't stored until the box closes, where it goes to the Trash.
let noteOrig='',noteTimer=0; // noteOrig: the note as it was on opening, which Undo puts back
function autosaveNote(){
  clearTimeout(noteTimer);noteTimer=0;
  const h=noteTarget;if(!h) return;
  const v=NED.value.trim();if(!v||v===(h.note||'')) return;
  h.note=v;commit();rerender(h.segs.map(s=>s.pid));
}
NED.addEventListener('input',()=>{if(!NED.textContent&&NED.innerHTML) NED.innerHTML='';caretIntoView();fmtState();clearTimeout(noteTimer);noteTimer=setTimeout(autosaveNote,1000);});
function closeNote(){clearTimeout(noteTimer);noteTimer=0;$('#noteBox').classList.add('hidden');noteTarget=null;dropGone();}
// Done, a tap outside, the quote and Escape close the box and keep the note. Changed since opening: "Note saved · Undo"
// (Undo puts the old note back); a cleared one goes to the Trash. Nothing changed: it just closes.
function saveNote(){
  const h=noteTarget;if(!h) return;
  const old=noteOrig,v=NED.value.trim(),pids=h.segs.map(s=>s.pid);closeNote();
  if(v===old){if((h.note||'')!==old){h.note=old;commit();rerender(pids);}return;}
  h.note=v;
  const tr=old&&!v&&DOC?toTrash('note',{bookId:DOC.id,title:DOC.title,hlId:h.id,text:old,quote:quoteOf(h),color:h.color}):null;
  commit();rerender(pids);
  if(tr) movedToTrash(tr);
  else toast(v?'Note saved':'Note cleared',{label:'Undo',run:()=>{if(!HL.includes(h)) return;h.note=old;commit();rerender(pids);toast('Undone');}});
}
$('#noteSave').onclick=saveNote;
$('#noteQuote').onclick=saveNote; // the quoted passage at the top of the sheet is a place to tap to close

/* highlights drawer & export */
let filter='all';
function sorted(list=HL){return [...list].sort((a,b)=>{const A=a.segs[0],B=b.segs[0];return ((order[A.pid]??1e9)-(order[B.pid]??1e9))||(A.s-B.s);});}
const secNameOf=pid=>{const i=secOf[pid];return i===-1?'Notes':i!=null&&DOC.sections[i]?`${i+1}. ${DOC.sections[i].title}`:'';};
const secName=h=>{const i=secOf[h.segs[0].pid];return i===-1?'Notes':i!=null&&DOC.sections[i]?`${i+1}. ${DOC.sections[i].title}`:'';};
function renderDrawer(){
  const counts={};HL.forEach(h=>counts[h.color]=(counts[h.color]||0)+1);const nn=HL.filter(h=>h.note).length,bms=DOC?bmSorted():[];
  const keep=h=>filter==='all'||(filter==='noted'?h.note:filter==='bm'?false:h.color===filter);
  if(!(filter==='all'||(filter==='bm'&&bms.length)||HL.some(keep)))filter='all';
  $('#drFilters').innerHTML=`<button class="chip" aria-pressed="${filter==='all'}" data-f="all">All ${HL.length+bms.length}</button>`+(nn?`<button class="chip" aria-pressed="${filter==='noted'}" data-f="noted">With note ${nn}</button>`:'')+BY_MEANING.filter(c=>counts[c]).map(c=>`<button class="chip" aria-pressed="${filter===c}" data-f="${c}"><i style="background:var(--${c}S)"></i>${esc(meaning(c))} ${counts[c]}</button>`).join('')+(bms.length?`<button class="chip" aria-pressed="${filter==='bm'}" data-f="bm">${bmIcon()}Bookmarks ${bms.length}</button>`:'');
  $('#drFilters').querySelectorAll('.chip').forEach(b=>b.onclick=()=>{filter=b.dataset.f;renderDrawer();});
  $('#drGroupRow').classList.toggle('hidden',!HL.length&&!bms.length);
  // highlights and bookmarks in reading order (a bookmark ahead of a highlight that starts in the same paragraph)
  const items=[...sorted().filter(keep).map(h=>({k:[order[h.segs[0].pid]??1e9,h.segs[0].s],h})),...(filter==='all'||filter==='bm'?bms.map(b=>({k:[order[b.pid]??1e9,-1],b})):[])]
    .sort((x,y)=>(x.k[0]-y.k[0])||(x.k[1]-y.k[1])).map(x=>x.h||{bm:true,color:'',id:x.b.id,pid:x.b.pid});
  const card=h=>h.bm?`<div class="hcard bmcard" data-bm="${esc(h.id)}"><div class="sec">${bmTag()} · ${esc(bmSec(h.pid))}</div><p class="q" tabindex="0">${picIndex[h.pid]?pagePic(picIndex[h.pid],bmWords(h.pid)):esc(bmWords(h.pid,12))}</p><div class="acts"><button data-a="bmdel">Remove</button></div></div>`
    :`<div class="hcard" style="border-left-color:var(--${h.color}S)" data-id="${h.id}"><div class="sec">${esc(secName(h))}</div><p class="q" tabindex="0">${h.img&&picIndex[h.segs[0].pid]?picCard(openPic(h.segs[0].pid)):esc(segText(h)).replace(/\n\n/g,' <span style="color:var(--muted)">¶</span> ')}</p>${h.note?`<div class="nt">${noteHTML(h.note)}</div>`:''}<div class="acts"><button data-a="note">${h.note?'Edit note':'Add note'}</button><button data-a="del">Remove</button></div></div>`;
  $('#drList').innerHTML=!items.length?`<div class="empty">No highlights yet.<br>Select any passage and pick a color.</div>`
    :prefs.hlGroup==='color'?groupedList(items,card):items.map(card).join('');
  $('#drList').querySelectorAll('.hcard[data-id]').forEach(card=>{
    const h=HL.find(x=>x.id===card.dataset.id);
    card.querySelector('.q').onclick=()=>jumpTo(h);card.querySelector('.q').onkeydown=e=>{if(e.key==='Enter')jumpTo(h);};
    card.querySelector('[data-a="note"]').onclick=()=>openNote(h,card.getBoundingClientRect());
    card.querySelector('[data-a="del"]').onclick=()=>{const pids=h.segs.map(s=>s.pid),tr=trashHighlights([h]);HL=HL.filter(x=>x!==h);commit();rerender(pids);movedToTrash(tr);};
  });
  $('#drList').querySelectorAll('.hcard[data-bm]').forEach(card=>{
    const id=card.dataset.bm;
    card.querySelector('.q').onclick=()=>bmGo(id);card.querySelector('.q').onkeydown=e=>{if(e.key==='Enter')bmGo(id);};
    card.querySelector('[data-a="bmdel"]').onclick=()=>bmRemove(id);
  });
  watchPics($('#drList'));
}
function jumpTo(h){closeDrawers();const at=PGON&&!h.img?'#pager':'#col';if(at==='#pager') pgGo(pgIdx(h.segs[0].pid));const m=document.querySelector(`${at} [data-h="${h.id}"]`);if(!m)return;m.scrollIntoView({block:'center',inline:'nearest'});document.querySelectorAll(`${at} [data-h="${h.id}"]`).forEach(x=>{x.classList.remove('flash');void x.offsetWidth;x.classList.add('flash');});}
$('#segFmt').onclick=e=>{const b=e.target.closest('button');if(!b)return;prefs.fmt=b.dataset.fmt;savePrefs();applyPrefs();};
// Group: the drawer (book order | colour) and the Notebook (newest | colour) share one remembered choice
function groupBy(e,render){const b=e.target.closest('[data-hg]');if(!b)return;prefs.hlGroup=b.dataset.hg;savePrefs();applyPrefs();render();}
$('#drGroup').onclick=e=>groupBy(e,renderDrawer);
$('#clearAll').onclick=async()=>{
  if(!HL.length)return;
  if(!await confirmTyped('Clear all highlights?',`This removes all ${lossText(HL.length,HL.filter(h=>h.note).length)} in “${DOC.title}”. ${TRASH_NOTE}`,'Clear all'))return;
  const tr=trashHighlights(HL);
  const pids=HL.flatMap(h=>h.segs.map(s=>s.pid));HL=[];commit();rerender(pids);movedToTrash(tr);
};
// A picture highlight's picture p (its block: src, alt, caption) in the drawer and Notebook cards and in the exports
// A page of a pages book (p.page: its number among the pictures, as bmWords counts) has no caption: its name is "Page N" (the alt the reader gives it)
const picWords=p=>p.caption||p.alt||(p.page?`Page ${p.page}`:'');
const picLabel=p=>p.page?picWords(p):'Picture'+(picWords(p)?': '+picWords(p):'');
const openPic=pid=>{const p=picIndex[pid];return p&&PAGES?{...p,page:pgNo(pid)}:p;}; // the open book's picture, with its page number in a pages book
const picCard=p=>`<span class="hpic"><img ${picAttrs(p)} alt="${esc(p.alt||'')}" loading="lazy" referrerpolicy="no-referrer"><span>${picWords(p)?esc(picWords(p)):'<i>Picture</i>'}</span></span>`;
// a page bookmark: the page's picture as a picture highlight shows it, with "Page N" as its caption
const pagePic=(p,label)=>`<span class="hpic"><img src="${esc(p.src)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${esc(label)}</span></span>`;
const picMd=p=>`![${(p.alt||p.caption||(p.page?picWords(p):'')).replace(/[[\]]/g,'')}](${p.src})`+(p.caption&&p.caption!==p.alt?`\n\n_${p.caption}_`:'');
const picHtml=p=>`<figure><img src="${esc(p.src)}" alt="${esc(p.alt||(p.page?picWords(p):''))}">${p.caption?`<figcaption>${esc(p.caption)}</figcaption>`:''}</figure>`;
function exportText(){
  const picOf=h=>h.img&&openPic(h.segs[0].pid);
  const list=[...sorted().map(h=>({k:[order[h.segs[0].pid]??1e9,h.segs[0].s],h})),...bmSorted().map(b=>({k:[order[b.pid]??1e9,-1],b}))]
    .sort((x,y)=>(x.k[0]-y.k[0])||(x.k[1]-y.k[1]));
  if(prefs.fmt==='md'){
    let o=`# Highlights: ${DOC.title}\n`+[DOC.author&&`by ${DOC.author}`,DOC.written,DOC.source].filter(Boolean).map(x=>`_${x}_`).join(' · ')+'\n\n';
    let lastSec=null;
    list.forEach(({h,b})=>{const s=h?secName(h):secNameOf(b.pid);if(s&&s!==lastSec&&DOC.sections.length>1){o+=`## ${s}\n\n`;lastSec=s;}
      if(b){o+=`**Bookmark**\n> ${bmWords(b.pid,20)}\n\n`;return;}
      o+=picOf(h)?picMd(picOf(h))+'\n':segText(h).split('\n\n').map(p=>'> '+p).join('\n>\n')+'\n';if(h.note)o+=`\n**Note:** ${h.note}\n`;o+=`\n<sub>${meaning(h.color)}</sub>\n\n`;});
    return o.trim()+'\n';
  }
  let o=`Highlights: ${DOC.title}${DOC.author?' — '+DOC.author:''}\n\n`;
  list.forEach(({h,b},i)=>{if(b){o+=`${i+1}. [Bookmark] “${bmWords(b.pid,20)}”\n\n`;return;}
    o+=`${i+1}. ${picOf(h)?`[${picLabel(picOf(h))}]`:`“${segText(h).replace(/\n\n/g,' … ')}”`}\n`;if(h.note)o+=`   Note: ${noteText(h.note).replace(/\n/g,'\n         ')}\n`;o+='\n';});
  return o.trim()+'\n';
}
function copyText(t,msg){
  const done=()=>toast(msg);
  const fb=()=>{const ta=document.createElement('textarea');ta.value=t;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');done();}catch(e){toast("Couldn't copy — select the text manually");}ta.remove();};
  if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done,fb); else fb();
}
function copyAll(){
  const nb=DOC?bmSorted().length:0;
  if(!HL.length&&!nb){toast('No highlights to copy yet');return;}
  const p=[HL.length&&`${HL.length} highlight${HL.length>1?'s':''}`,nb&&`${nb} bookmark${nb>1?'s':''}`].filter(Boolean);
  copyText(exportText(),`Copied ${p.join(' and ')}`);
}
$('#copyAll').onclick=copyAll;
// Copying a passage with furigana takes the text alone, without the readings
document.addEventListener('copy',e=>{
  const sel=getSelection();if(!sel.rangeCount||sel.isCollapsed||!e.clipboardData) return;
  const f=sel.getRangeAt(0).cloneContents();if(!f.querySelector('rt')) return;
  f.querySelectorAll('rt').forEach(x=>x.remove());
  const d=document.createElement('div');d.style.cssText='position:fixed;left:-9999px;top:0;width:40rem';d.append(f);document.body.append(d);
  e.clipboardData.setData('text/plain',d.innerText);d.remove();e.preventDefault();
});

/* ================= export ================= */
let EX={scope:'book',pick:new Set(),fmt:prefs.exFmt||'md',notesOnly:false,byColor:!!prefs.exByColor,items:[],text:''};
const COLORHEX={sun:'#F4C21B',mint:'#2FBF8A',coral:'#F2668A',sky:'#4E8FF0',amber:'#F28C28'};
// A book's highlights in reading order as {id, at, text: [each block's part], note, color, section}; a picture
// highlight has no text and its picture block as pic.
// pageNo: the page numbers, when doc has only some of its pages (getMarked)
function entriesFor(doc,hl,bm=[],pageNo=null){
  doc=withGone(doc,hl,bm);
  const map={},sec={},ord={},pics={},pg={};let i=0,np=0;
  const pagesBook=isPages(doc),pageAt=pageNo||doc.slim&&new Map(doc.blocks.map(b=>[b.id,(doc.slim.no||{})[b.id]||'?']))||new Map(pagesBook?pagesOf(doc).map((p,k)=>[p.pid,k+1]):[]); // a picture's page number counts the text pages too
  doc.blocks.forEach(b=>{if(b.text!==undefined){map[b.id]=b.text;sec[b.id]=b.sec;ord[b.id]=i++;}else if(b.t==='img'){pics[b.id]=b;pg[b.id]=pageAt.get(b.id)||++np;sec[b.id]=b.sec;ord[b.id]=i++;}});
  (doc.notes||[]).forEach(n=>{map[n.id]=n.text;sec[n.id]=-1;ord[n.id]=i++;});
  const secOfPid=pid=>{const si=sec[pid];return si===-1?'Notes':(doc.sections[si]&&doc.sections.length>1?`${si+1}. ${doc.sections[si].title}`:'');};
  const hs=[...hl].filter(h=>h.segs&&h.segs.length&&(h.img?!!pics[h.segs[0].pid]:map[h.segs[0].pid]!==undefined))
    .map(h=>({o:ord[h.segs[0].pid],s:h.segs[0].s,e:{id:h.id,at:h.at,text:h.img?[]:h.segs.map(s=>(map[s.pid]||'').slice(s.s,s.e)).filter(Boolean),...(h.img?{pic:pagesBook&&pg[h.segs[0].pid]?{...pics[h.segs[0].pid],page:pg[h.segs[0].pid]}:pics[h.segs[0].pid]}:{}),note:h.note||'',color:h.color,section:secOfPid(h.segs[0].pid)}}));
  // a bookmark is an entry of its own kind: the first 20 words of its paragraph (full: all of them, for the Notebook's search), no note, no colour
  const bs=bmLive(doc,bm)
    .map(b=>({o:ord[b.pid],s:-1,e:{id:b.id,at:b.at,bm:true,pid:b.pid,...(pics[b.pid]?{pagePic:pics[b.pid]}:{}),text:[map[b.pid]!==undefined?wordsOf(map[b.pid],20):`Page ${pg[b.pid]}`],full:map[b.pid]!==undefined?map[b.pid]:`Page ${pg[b.pid]}`,note:'',color:'',section:secOfPid(b.pid)}}));
  return [...hs,...bs].sort((a,b)=>(a.o-b.o)||(a.s-b.s)).map(x=>x.e);
}
async function gatherExport(){
  let books=[];
  const part=(doc,hl,bm)=>({doc:{...doc,blocks:[]},entries:entriesFor(doc,hl,bm).filter(e=>!EX.notesOnly||e.note)}); // the book's text and pages aren't held
  if(EX.scope==='book'&&DOC) books=[part(DOC,HL,ST.bm||[])];
  else{
    await bmCounts();
    let ms=META.filter(hasMarks).sort((a,b)=>b.added-a.added);
    if(EX.scope==='pick') ms=pickGroups().flatMap(g=>g.books).filter(m=>EX.pick.has(m.id));
    else if(EX.scope==='series'&&DOC){const ids=(seriesOf(DOC.id)||{ids:[DOC.id]}).ids;ms=ids.map(id=>META.find(m=>m.id===id)).filter(m=>m&&(hasMarks(m)||m.id===DOC.id));}
    for(const m of ms){
      if(DOC&&m.id===DOC.id){books.push(part(DOC,HL,ST.bm||[]));continue;} // the open book's highlights may not be saved yet
      const d=await DB.get('doc:'+m.id,{keep:false}),s=await DB.get('state:'+m.id);if(d&&s) books.push(part(withPics(d,s.pc),s.hl||[],s.bm||[]));
    }
  }
  return books.filter(b=>b.entries.length);
}
// The books that have highlights, by shelf in shelf order (Unsorted last), each shelf's books in reading order.
const pickGroups=()=>[...shelves().map(s=>s.id),''].map(id=>{
  const parts=shelfParts(id).map(p=>({...p,books:p.books.filter(hasMarks)})).filter(p=>p.books.length);
  return {id,name:shelfName(id),parts,books:parts.flatMap(p=>p.books)};
}).filter(g=>g.books.length);
// What the file is called when it holds several books: the series, or else the shelf, when every book is from one.
function exportName(books){
  const ids=books.map(b=>b.doc.id),ms=ids.map(id=>META.find(m=>m.id===id));
  if(ms.length<2||ms.some(m=>!m)) return '';
  const sh=shelfOf(ms[0]);if(ms.some(m=>shelfOf(m)!==sh)) return '';
  const sr=seriesOf(ids[0]);
  if(sr&&sr.series&&ids.every(id=>sr.ids.includes(id))){
    const n=seriesName(sr.pre);
    if(n) return n;
  }
  return sh?shelfName(sh):'';
}
const exportMulti=books=>EX.scope==='shelf'||books.length>1;
const exportTitle=books=>{const n=exportMulti(books)&&exportName(books);return n?'Notes: '+n:'My reading notes';};
function metaLine(d){return [d.author&&'by '+d.author,d.written,d.source].filter(Boolean);}
// A book's entries under their headings → [{head, color, entries}]: runs of one section (no heading when it has none),
// or, grouped by colour, one group per colour in meaning order, headed by its meaning.
function exportGroups(entries){
  if(EX.byColor){
    const bs=entries.filter(e=>e.bm),gs=byColor(entries.filter(e=>!e.bm)).map(([c,l])=>({head:meaning(c),color:c,entries:l}));
    return bs.length?[...gs,{head:'Bookmarks',bm:true,entries:bs}]:gs;
  }
  const gs=[];
  entries.forEach(e=>{const g=gs[gs.length-1];if(g&&(!e.section||e.section===g.head)) g.entries.push(e); else gs.push({head:e.section,entries:[e]});});
  return gs;
}
// A highlight's colour in words: its meaning (as Settings names it), unless the export is grouped by colour (the heading says it)
const exportTag=e=>e.bm?(EX.byColor?'':'Bookmark'):!EX.byColor&&e.color&&COLORHEX[e.color]?meaning(e.color):'';
const BM_HEX='#8E2F2A',bmSvg='<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" style="vertical-align:-1px;margin-right:.35rem"><path d="'+BM_PATH+'" fill="'+BM_HEX+'"/></svg>';
function renderExport(books,fmt){
  const multi=exportMulti(books),mtitle=exportTitle(books);
  const today=new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'});
  if(fmt==='md'){
    let o=multi?`# ${mtitle}\n_Exported ${today} · ${books.length} book${books.length===1?'':'s'}_\n\n`:'';
    books.forEach(b=>{
      const H=multi?'##':'#',S=multi?'###':'##';
      o+=`${H} ${b.doc.title}\n`;const ml=metaLine(b.doc);if(ml.length)o+=ml.map(x=>`_${x}_`).join(' · ')+'\n';o+='\n';
      exportGroups(b.entries).forEach(g=>{if(g.head)o+=`${S} ${g.head}\n\n`;
        g.entries.forEach(e=>{if(exportTag(e))o+=`**${exportTag(e)}**\n`;o+=e.pic?picMd(e.pic)+'\n':e.text.map(p=>'> '+p).join('\n>\n')+'\n';if(e.note)o+=`\n**Note:** ${e.note}\n`;o+='\n';});});
    });
    return o.trim()+'\n';
  }
  if(fmt==='txt'){
    let o=multi?`${mtitle.toUpperCase()}\nExported ${today}\n\n`:'';
    books.forEach(b=>{
      o+=b.doc.title.toUpperCase()+'\n';const ml=metaLine(b.doc);if(ml.length)o+=ml.join(' · ')+'\n';o+='\n';
      let n=0;
      exportGroups(b.entries).forEach(g=>{if(g.head)o+=`— ${g.head}\n\n`;
        g.entries.forEach(e=>{o+=`${++n}. ${exportTag(e)?`[${exportTag(e)}] `:''}${e.pic?`[${picLabel(e.pic)}]`:`“${e.text.join(' … ')}”`}\n`;if(e.note)o+=`   Note: ${noteText(e.note).replace(/\n/g,'\n         ')}\n`;o+='\n';});});
      o+='\n';
    });
    return o.trim()+'\n';
  }
  const title=multi?mtitle:'Notes: '+books[0].doc.title;
  let body='';
  books.forEach(b=>{
    body+=`<article><h${multi?2:1}>${esc(b.doc.title)}</h${multi?2:1}>`;const ml=metaLine(b.doc);
    if(ml.length) body+=`<p class="meta">${ml.map(x=>/^https?:/.test(x)?`<a href="${esc(x)}">${esc(x)}</a>`:esc(x)).join(' · ')}</p>`;
    exportGroups(b.entries).forEach(g=>{
      if(g.head) body+=`<h${multi?3:2}>${g.bm?bmSvg:g.color?`<i class="sw" style="background:${COLORHEX[g.color]||'#999'}"></i>`:''}${esc(g.head)}</h${multi?3:2}>`;
      g.entries.forEach(e=>{body+=`${exportTag(e)?`<p class="tag">${e.bm?bmSvg:`<i class="sw" style="background:${COLORHEX[e.color]}"></i>`}${esc(exportTag(e))}</p>`:''}<blockquote style="border-color:${e.bm?BM_HEX:COLORHEX[e.color]||'#999'}">${e.pic?picHtml(e.pic):e.text.map(p=>`<p>${esc(p)}</p>`).join('')}</blockquote>${e.note?`<p class="note"><b>Note</b> ${noteHTML(e.note)}</p>`:''}`;});
    });
    body+='</article>';
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:18px/1.6 Georgia,serif;color:#2E2119;background:#FBF6EA;max-width:40rem;margin:0 auto;padding:2.5rem 1.2rem}h1,h2,h3{font-family:system-ui,sans-serif;line-height:1.15}h1{font-size:2.2rem}h2{margin-top:2.4rem}h3{color:#2F5A43;font-size:1.05rem;margin-top:1.8rem}.meta{color:#6B5A48;font:15px system-ui,sans-serif}blockquote{margin:1.1rem 0;padding:.2rem 0 .2rem 1rem;border-left:5px solid}blockquote p{margin:.3rem 0}.note{font:15px/1.5 system-ui,sans-serif;background:#F3EAD7;border-radius:10px;padding:.5rem .8rem;margin:-.4rem 0 1.4rem}article+article{border-top:2px solid #DCCBA8;margin-top:3rem}a{color:#2F5A43}.stamp{color:#6B5A48;font:14px system-ui,sans-serif}.sw{display:inline-block;width:.7em;height:.7em;border-radius:50%;margin-right:.45em}.tag{margin:1.1rem 0 -.7rem;color:#6B5A48;font:13px system-ui,sans-serif}figure{margin:.4rem 0}figure img{display:block;max-width:100%;height:auto;border-radius:8px}figcaption{color:#6B5A48;font:15px/1.4 system-ui,sans-serif;margin-top:.35rem}</style></head>
<body>${multi?`<h1>${esc(mtitle)}</h1><p class="stamp">Exported ${esc(today)}</p>`:''}${body}</body></html>
`;
}
async function refreshExport(){
  document.querySelectorAll('#expScope button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.s===EX.scope));
  document.querySelectorAll('#expFmt button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.f===EX.fmt));
  $('#expErr').classList.add('hidden');
  $('#expPick').classList.toggle('hidden',EX.scope!=='pick');
  if(EX.scope==='pick') syncPick();
  const run=EX.run=(EX.run||0)+1,books=await gatherExport();
  if(run!==EX.run) return; // a later tick or choice is already refreshing; the last one wins
  EX.books=books;
  const all=books.reduce((a,b)=>a+b.entries.length,0),nm=books.reduce((a,b)=>a+b.entries.filter(e=>e.bm).length,0),n=all-nm,nn=books.reduce((a,b)=>a+b.entries.filter(e=>e.note).length,0);
  if(!all){EX.text='';$('#expSum').textContent=EX.notesOnly?'No highlights with notes yet.':(EX.scope==='pick'&&!EX.pick.size?'Tick the books to export.':'No highlights to export yet. Select text while reading to add some.');$('#expPrev').textContent='';$('#expPrev').classList.add('hidden');return;}
  EX.text=renderExport(books,EX.fmt);
  $('#expSum').textContent=`${n} highlight${n===1?'':'s'}, ${nn} with notes${nm?`, ${nm} bookmark${nm===1?'':'s'}`:''}${EX.scope!=='book'?`, from ${books.length} book${books.length===1?'':'s'}`:''}.`;
  $('#expPrev').classList.remove('hidden');$('#expPrev').textContent=EX.text.length>6000?EX.text.slice(0,6000)+'\n…':EX.text;
}
// Scopes: book (the open one), series (the open book's series, in reading order), pick (the checklist; ids tick the
// books to start with) and shelf (everything). Nothing of the ticks outlives the dialog.
async function openExport(scope,ids){
  await bmCounts(); // old shelf entries get their bookmark count first: the checklist lists books by it
  const sr=DOC&&seriesOf(DOC.id);
  if(!DOC&&(scope==='book'||scope==='series')) scope='shelf';
  if(scope==='series'&&!(sr&&sr.series)) scope='book';
  EX.scope=scope;EX.pick=new Set(ids||[]);
  $('#expScope [data-s=book]').hidden=!DOC;$('#expScope [data-s=series]').hidden=!(sr&&sr.series);
  $('#expByColor').checked=EX.byColor;
  closeDrawers();openModal('#expM');
  if(scope==='pick') buildPick();
  await refreshExport();
}
// The checklist: a tick per shelf (all its books, or none) over a tick per book with its highlight count. Built when
// "Choose books" is picked or the dialog opens on it; a tick then only changes the boxes in place, so the list keeps its
// scroll and focus.
function buildPick(){
  // under its series a chapter drops the shared prefix, as Next and Previous do; the box keeps the whole title as its name
  const book=(m,pre)=>`<label class="xp-book"><input type="checkbox" data-book="${esc(m.id)}" aria-label="${esc(m.title)}"><span>${esc(pre?seqTitle(pre,m.title):m.title)}</span><small>${(m.hl||0)+(m.bm||0)}</small></label>`;
  const head=(cls,attr,name)=>`<label class="${cls}"><input type="checkbox" ${attr}><b>${esc(name)}</b><small></small></label>`;
  $('#expPick').innerHTML=pickGroups().map(g=>`<div class="xp-grp xp-shelf">${head('xp-head',`data-shelf="${esc(g.id)}"`,g.name)}${g.parts.map((p,i)=>p.series?`<div class="xp-grp xp-series">${head('xp-sub',`data-series="${esc(g.id+':'+i)}"`,p.series)}${p.books.map(m=>book(m,p.pre)).join('')}</div>`:p.books.map(m=>book(m)).join('')).join('')}</div>`).join('')||'<p class="sub">No highlights on the shelf yet.</p>';
}
// Each group's tick shows all, none or part-way, and its line the books picked of its books and their highlights.
function syncPick(){
  const n=(k,w)=>`${k} ${w}${k===1?'':'s'}`;
  document.querySelectorAll('#expPick [data-book]').forEach(i=>{i.checked=EX.pick.has(i.dataset.book);});
  document.querySelectorAll('#expPick .xp-grp').forEach(g=>{
    const bs=[...g.querySelectorAll('[data-book]')],k=bs.filter(i=>i.checked).length,h=g.querySelector(':scope>.xp-head,:scope>.xp-sub'),t=h.querySelector('input');
    t.checked=k===bs.length;t.indeterminate=k>0&&k<bs.length;
    h.querySelector('small').textContent=`${k} of ${n(bs.length,'book')} · ${n(bs.reduce((a,i)=>a+(+i.closest('.xp-book').querySelector('small').textContent),0),'highlight')}`;
  });
}
$('#expPick').onchange=e=>{
  const i=e.target,g=i.closest('.xp-grp');if(!g) return;
  if(i.dataset.book===undefined) g.querySelectorAll('[data-book]').forEach(b=>EX.pick[i.checked?'add':'delete'](b.dataset.book));
  else EX.pick[i.checked?'add':'delete'](i.dataset.book);
  refreshExport();
};
$('#expScope').onclick=e=>{const b=e.target.closest('button');if(!b)return;EX.scope=b.dataset.s;
  if(EX.scope==='pick'){if(!EX.pick.size&&DOC) EX.pick.add(DOC.id);buildPick();}
  refreshExport();};
$('#expFmt').onclick=e=>{const b=e.target.closest('button');if(!b)return;EX.fmt=b.dataset.f;prefs.exFmt=EX.fmt;savePrefs();refreshExport();};
$('#expNotesOnly').onchange=e=>{EX.notesOnly=e.target.checked;refreshExport();};
$('#expByColor').onchange=e=>{EX.byColor=prefs.exByColor=e.target.checked;savePrefs();refreshExport();};
$('#expCopy').onclick=()=>{if(!EX.text){toast('Nothing to copy yet');return;}copyText(EX.text,'Copied to clipboard');};
// text: a string or a Blob. keep: the caller lets the file go, by calling what this returns (a big one may take a while to save)
function download(name,text,type,keep){
  const u=URL.createObjectURL(text instanceof Blob?text:new Blob([text],{type})),drop=()=>URL.revokeObjectURL(u);const a=document.createElement('a');
  a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();if(!keep) setTimeout(drop,4000);
  return drop;
}
$('#expDl').onclick=()=>{
  if(!EX.text){toast('Nothing to export yet');return;}
  const bs=EX.books||[],multi=exportMulti(bs),named=multi?exportName(bs):'',slugify=x=>x.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
  const slug=(multi?(named?slugify(named)+'-notes':'reading-notes'):slugify(bs[0].doc.title)+'-notes')||'notes';
  download(`${slug}.${EX.fmt}`,EX.text,{md:'text/markdown',html:'text/html',txt:'text/plain'}[EX.fmt]+';charset=utf-8');toast('Downloaded');
};
$('#nbBtn').onclick=()=>openNotebook();
// The Anime page (anime.js): its own view, address ?view=anime, and a show's own page at ?view=anime&show=<id>. The shelf's TV button pushes it; Shelf (or Back) returns.
AN.init({ls,db:()=>DB,toast,undoOff,movedToTrash,toTrash,shrinkImage,STAR,HEART,scorePickHTML,scoreMeaning,show,goShelf,fetchPage:helperPage,back:()=>{if(history.state&&history.state.own==='anime') history.back(); else goShelf();}});
$('#anBtn').onclick=()=>{AN.open();};
$('#expBook').onclick=()=>openExport('book');

/* ================= search in book ================= */
// Find on Page for the reader: a home-screen web app on iPhone has no Safari "Find on Page".
let FIND={book:null,q:'',hits:[],idx:null,t:0}; // hits: [{pid,s,e}] as offsets into each block's text
const FOLD=new Map();
// Lower case, no accents, đ→d, straight quotes, plain spaces. a[k]..z[k] is the original span of folded char k.
function foldCh(ch){let f=FOLD.get(ch);if(f===undefined){f=ch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s/g,' ');FOLD.set(ch,f);}return f;}
// fold(s).t alone, without the offset maps: the index folds every paragraph of every book and needs only the text
const foldT=s=>/[^\x20-\x7e]/.test(s)?s.replace(/[^\x00-\x7f]/gu,foldCh).toLowerCase().replace(/\s/g,' '):s.toLowerCase();   // plain printable ASCII: lower case only
function fold(s){
  let t='',i=0;const a=[],z=[];
  for(const ch of s){
    const f=foldCh(ch);
    if(!f&&z.length) z[z.length-1]=i+ch.length; // a dropped combining mark belongs to the letter before it
    for(let k=0;k<f.length;k++){a.push(i);z.push(i+ch.length);}
    t+=f;i+=ch.length;
  }
  return {t,a,z};
}
const findIdx=()=>Object.keys(order).filter(pid=>blockIndex[pid]).sort((x,y)=>order[x]-order[y]).map(pid=>Object.assign({pid},fold(blockIndex[pid].text||'')));
const findSec=pid=>{const i=secOf[pid];return i===-1?'<small>Notes</small>':DOC.sections.length>1&&DOC.sections[i]?`<small>${esc(`${i+1}. ${DOC.sections[i].title}`)}</small>`:'';};
// The text around t[s..e], cut at spaces about 40 characters either side, with the ranges in marks (sorted, apart) in bold
function snipOf(t,s,e,marks=[[s,e]]){
  const L=t.length;let a=Math.max(0,s-40),b=Math.min(L,e+40);
  if(a>0){const sp=t.indexOf(' ',a);if(sp>-1&&sp<s)a=sp+1;}
  if(b<L){const sp=t.lastIndexOf(' ',b);if(sp>e)b=sp;}
  let out=a>0?'…':'',at=a;
  for(const [x,y] of marks){if(x<at||y>b) continue;out+=esc(t.slice(at,x))+'<b>'+esc(t.slice(x,y))+'</b>';at=y;}
  return out+esc(t.slice(at,b))+(b<L?'…':'');
}
const snippet=h=>snipOf(blockIndex[h.pid].text,h.s,h.e);
function runFind(){
  clearTimeout(FIND.t);const q=$('#findQ').value.trim().replace(/\s+/g,' ');if(q===FIND.q) return;
  FIND.q=q;FIND.hits=[];clearFindMark();const f=fold(q).t;let more=false;
  if(DOC&&q.length>=2&&f){
    FIND.idx=FIND.idx||findIdx();
    for(const x of FIND.idx){
      for(let k=x.t.indexOf(f);k>-1&&!more;k=x.t.indexOf(f,k+f.length)){if(FIND.hits.length===200) more=true; else FIND.hits.push({pid:x.pid,s:x.a[k],e:x.z[k+f.length-1]});}
      if(more) break;
    }
  }
  const n=FIND.hits.length;
  $('#findSub').textContent=q.length<2?'':!n?'No matches':more?'200+ matches':n===1?'1 match':`${n} matches`;
  $('#findList').innerHTML=FIND.hits.map((h,i)=>`<button class="fhit" data-i="${i}">${findSec(h.pid)}<span>${snippet(h)}</span></button>`).join('');
  $('#findList').scrollTop=0;
}
// text offset → DOM point, skipping footnote markers (the reverse of pointOffset)
function textPoint(el,off,end){
  const w=document.createTreeWalker(el,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{acceptNode:n=>n.nodeType===3?NodeFilter.FILTER_ACCEPT:n.classList.contains('fn')||n.nodeName==='RT'?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_SKIP});
  let n,last=null;while((n=w.nextNode())){if(off<n.length||(end&&off===n.length)) return [n,off];off-=n.length;last=n;}
  return last?[last,last.length]:[el,0];
}
const clearFindMark=()=>{if(window.CSS&&CSS.highlights) CSS.highlights.delete('find');document.querySelectorAll('#col .found').forEach(x=>x.classList.remove('found'));};
function openHit(i){
  const h=FIND.hits[i];if(!h) return;
  $('#findQ').blur();closeDrawers();
  const el=[...document.querySelectorAll(`#col .hp[data-pid="${h.pid}"]`)].find(x=>!x.closest('.fn-card'));if(!el) return;
  const r=document.createRange();r.setStart(...textPoint(el,h.s));r.setEnd(...textPoint(el,h.e,true));
  const box=r.getBoundingClientRect();if(box.height) scrollBy(0,box.top+box.height/2-innerHeight/2); else el.scrollIntoView({block:'center'});
  if(window.Highlight&&window.CSS&&CSS.highlights) CSS.highlights.set('find',new Highlight(r));
  else{clearFindMark();void el.offsetWidth;el.classList.add('found');}
}
// keeps the query and results while the same book stays open
function resetFind(id){
  if(id&&id===FIND.book) return;
  clearTimeout(FIND.t);clearFindMark();FIND={book:id||null,q:'',hits:[],idx:null,t:0};
  $('#findQ').value='';$('#findSub').textContent='';$('#findList').innerHTML='';
}
$('#bFind').onclick=()=>{openDrawer('#find');$('#findQ').focus({preventScroll:true});};
$('#findQ').oninput=()=>{clearTimeout(FIND.t);FIND.t=setTimeout(runFind,200);};
$('#findQ').addEventListener('keydown',e=>{
  if(e.key==='Escape') e.preventDefault(); // keep the query; the document handler closes the drawer
  if(e.key==='Enter'&&!e.isComposing){e.preventDefault();runFind();openHit(0);}
});
$('#findList').onclick=e=>{const b=e.target.closest('[data-i]');if(b) openHit(+b.dataset.i);};

/* ================= search the library ================= */
// The shelf's search box finds the books whose title, author, text or highlight notes hold every word typed, folded as
// the in-book search folds (fold: case, accents, đ, curly quotes). Title and author matches come first, then the rest by
// how often the words appear in the text and notes (counted to 200, as in a book); each book shows up to two snippets,
// which open it at that place and mark it, as a hit of the in-book search does (a note's opens at its highlight). One
// list replaces the shelf in every view while the box holds words; clearing it brings the shelf back as it was. Words
// of one letter match titles and authors only.
// The text comes from an index filled on the first search, through the store: each book's doc (cache-first in
// Firestore, so a book costs server reads only the first time this device reads it) and, for a book with highlights,
// its reading state (one read, for the notes), LIB_PAR books at a time. The folded index is kept on this device too
// (LIX, an IndexedDB database of its own, per account), so the next session loads it in one read and reads only the
// books that changed. A book is read again when its shelf entry's words, sections or highlights change (libSig: opening
// a book changes no text), and dropped when it leaves the shelf.
const LIB_PAR=8,LIX_V=1;
const LIB={db:null,ix:new Map(),wip:new Set(),ready:false,t:0,draw:0,html:''};
const libSig=m=>[m.words,m.secs,m.hl].join('|');
// The device copy: key "<account>|<book id>", value the index entry. Any failure (no IndexedDB, private mode, a full
// disk) leaves the search working from the store alone.
const LIX={p:null};
const lixDb=()=>LIX.p||(LIX.p=new Promise(res=>{try{const r=indexedDB.open('own-shelf-libix',1);r.onupgradeneeded=()=>r.result.createObjectStore('ix');r.onsuccess=()=>res(r.result);r.onerror=r.onblocked=()=>res(null);}catch(e){res(null);}}));
const lixNs=()=>DB.kind==='cloud'?'c'+DB.uid:'local';
const lixDo=async(mode,f)=>{const d=await lixDb();if(!d) return null;return new Promise(res=>{try{const q=f(d.transaction('ix',mode).objectStore('ix'));q.onsuccess=()=>res(q.result);q.onerror=()=>res(null);}catch(e){res(null);}});};
const lixLoad=ns=>lixDo('readonly',st=>st.getAll(IDBKeyRange.bound(ns+'|',ns+'|\uffff'))).then(l=>(l||[]).filter(x=>x&&x.v===LIX_V));
const lixPut=(ns,x)=>lixDo('readwrite',st=>st.put(x,ns+'|'+x.id));
const lixDel=(ns,id)=>lixDo('readwrite',st=>st.delete(ns+'|'+id));
const libTodo=()=>META.filter(m=>{const x=LIB.ix.get(m.id);return !x||x.sig!==libSig(m);});
// A book's searchable parts: its blocks in reading order (with the section the in-book search shows), then its notes,
// each folded once into f, joined by newlines (no word holds one); at[i] is where part i starts in f.
async function libRead(m){
  // A book of pages (words 0: manga, comics) has no text; a Kindle notebook's highlights count as words, so they are read.
  // A search only looks: { keep: false } reads a book that is not on the device without saving it there (store.js get).
  const [d,st]=await Promise.all([m.words===0?null:DB.get('doc:'+m.id,{keep:false}),m.hl?DB.get('state:'+m.id):null]);
  const parts=[],S=(d&&d.sections)||[];
  for(const b of (d&&d.blocks)||[]) if(b.text) parts.push({pid:b.id,text:b.text,sec:b.sec===-1?'Notes':S.length>1&&S[b.sec]?`${b.sec+1}. ${S[b.sec].title}`:''});
  for(const h of (st&&st.hl)||[]) if(h.note) parts.push({hl:h.id,text:h.note,sec:'Your note'});
  return libFoldIx({v:LIX_V,id:m.id,sig:libSig(m),parts});
}
// The folded text f and the part offsets at are made from parts when an entry is made or loaded, never stored: the device copy
// keeps each text once (libPack). An entry from before (v1 with f) is used as it is and rewritten without f on load.
function libFoldIx(x){let f='';x.at=x.parts.map(p=>{const i=f.length;f+=foldT(p.text)+'\n';return i;});x.f=f;return x;}
const libPack=({f,at,...rest})=>rest;
// Loads the device copy once (title and author matches show meanwhile), then reads the books missing from the index or
// changed, LIB_PAR at a time, and redraws the results as each comes in. A book that can't be read (offline, never
// cached) counts as empty until the box is cleared, then is tried again.
function libFill(){
  if(LIB.db!==DB){ // another account, or local mode
    LIB.db=DB;LIB.ix=new Map();LIB.wip=new Set();LIB.ready=false;
    const db=DB;lixLoad(lixNs()).then(l=>{if(LIB.db!==db) return;l.forEach(x=>{if(typeof x.f==='string'&&Array.isArray(x.at)) lixPut(lixNs(),libPack(x)); else libFoldIx(x); LIB.ix.set(x.id,x);});LIB.ready=true;libFill();libSoon();});
  }
  if(!LIB.ready) return;
  const ids=new Set(META.map(m=>m.id)),db=DB;LIB.ix.forEach((x,id)=>{if(!ids.has(id)){LIB.ix.delete(id);lixDel(lixNs(),id);}});
  for(const m of libTodo()){
    if(LIB.wip.size>=LIB_PAR) break;if(LIB.wip.has(m.id)) continue;
    LIB.wip.add(m.id);
    libRead(m).catch(()=>({id:m.id,sig:libSig(m),f:'',at:[],parts:[],err:1})).then(x=>{if(LIB.db!==db) return;LIB.wip.delete(m.id);LIB.ix.set(m.id,x);if(!x.err) lixPut(lixNs(),libPack(x));libFill();libSoon();});
  }
}
function libSoon(){if(!LIB.draw) LIB.draw=setTimeout(()=>{LIB.draw=0;if(onShelf()&&$('#q').value.trim()) libRender();},150);}
// The words typed, each once: {w: as typed, f: folded}
function libTerms(raw){const seen=new Set();return raw.split(/\s+/).map(w=>({w,f:fold(w).t.trim()})).filter(x=>x.f&&!seen.has(x.f)&&seen.add(x.f));}
// Where the words (of two letters or more) are in t, as sorted, merged [start, end] ranges of t
function libMarks(t,terms){
  const {t:f,a,z}=fold(t),r=[],out=[];
  for(const tm of terms) if(tm.f.length>1) for(let k=f.indexOf(tm.f);k>-1;k=f.indexOf(tm.f,k+tm.f.length)) r.push([a[k],z[k+tm.f.length-1]]);
  r.sort((p,q)=>p[0]-q[0]).forEach(x=>{const l=out.at(-1);if(l&&x[0]<=l[1]) l[1]=Math.max(l[1],x[1]); else out.push(x);});
  return out;
}
const libBold=(t,r)=>{let s='',at=0;for(const [x,y] of r){s+=esc(t.slice(at,x))+'<b>'+esc(t.slice(x,y))+'</b>';at=y;}return s+esc(t.slice(at));};
const libPart=(x,k)=>{let lo=0,hi=x.at.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(x.at[mid]<=k) lo=mid; else hi=mid-1;}return lo;};
// A book's matches: n (over 200 means "200+") and up to two hits {p: part, s, e: offsets in its text, w: the word},
// the first in reading order and the next in another part or further on. Kept per book for the last words searched.
function libHits(x,terms){
  const key=terms.map(t=>t.f).join(' ');if(x.key===key) return x.res;
  let n=0;const first=[];
  for(const tm of terms){
    if(tm.f.length<2) continue;let c=0;
    for(let k=x.f.indexOf(tm.f);k>-1;k=x.f.indexOf(tm.f,k+tm.f.length)){if(c++<3) first.push({k,tm});if(++n>200&&c>=3) break;}
  }
  const pick=[];
  for(const h of first.sort((p,q)=>p.k-q.k)) if(!pick.length||libPart(x,h.k)!==libPart(x,pick[0].k)||h.k-pick[0].k>120){pick.push(h);if(pick.length===2) break;}
  const hits=pick.map(({k,tm})=>{const i=libPart(x,k),p=x.parts[i],{a,z}=fold(p.text),kk=k-x.at[i];return {p,s:a[kk],e:z[kk+tm.f.length-1],w:tm.w};});
  x.key=key;x.res={n,hits};return x.res;
}
function libRender(){
  const raw=$('#q').value.trim(),terms=libTerms(raw),text=terms.some(t=>t.f.length>1);
  if(text) libFill();
  const res=[];
  for(const m of qfList(META)){
    const ta=fold(m.title+' '+(m.author||'')).t,byTa=terms.every(t=>ta.includes(t.f)),x=text&&LIB.ix.get(m.id),h=x&&x.f?libHits(x,terms):null;
    const inText=!!(h&&h.n)&&terms.every(t=>t.f.length<2||ta.includes(t.f)||x.f.includes(t.f));
    if(byTa||inText) res.push({m,byTa,n:inText?h.n:0,hits:inText?h.hits:[]});
  }
  res.sort((a,b)=>b.byTa-a.byTa||b.n-a.n||b.m.added-a.m.added);
  const todo=text&&META.some(m=>!LIB.ix.has(m.id)),q=`“${esc(raw)}”`; // a changed book is read again quietly, its old text meanwhile
  const hit=(m,{p,s,e,w})=>`<button class="fhit lib-hit" data-at="${esc(m.id)}"${p.hl?` data-hl="${esc(p.hl)}"`:` data-pid="${esc(p.pid)}" data-s="${s}" data-w="${esc(w)}"`}>${p.sec?`<small>${esc(p.sec)}</small>`:''}<span>${snipOf(p.text,s,e,libMarks(p.text,terms))}</span></button>`;
  const row=({m,n,hits})=>`<article class="lib-r"><button class="lib-b" data-open="${esc(m.id)}">${isKindleId(m.id)?'<i class="nb"></i>':`<i style="background:${cover(m.id)[0]}"></i>`}`+
    `<span class="lib-t">${libBold(m.title,libMarks(m.title,terms))}</span><span class="lib-a">${[m.author&&libBold(m.author,libMarks(m.author,terms)),esc(shelfName(shelfOf(m))),n&&`<span class="lib-n">${n>200?'200+ matches':n===1?'1 match':n+' matches'}</span>`].filter(Boolean).join(' · ')}</span></button>`+
    hits.map(h=>hit(m,h)).join('')+'</article>';
  const html=`<p class="lib-sum" role="status">${todo?`Searching ${plural(META.length,'book')}…${res.length?` ${res.length} found so far`:''}`:res.length?`${plural(res.length,'book')} with ${q}`:''}</p>`+
    (res.length?`<div class="lib-list">${res.map(row).join('')}</div>`:todo?'':`<div class="empty">Nothing on the shelf matches ${q}.</div>`);
  if(html!==LIB.html||!$('#shelfBody .lib-sum')){LIB.html=html;$('#shelfBody').innerHTML=html;} // unchanged: no redraw, so a tap in progress lands
}
// A snippet opens its book at that place, marked as the in-book search marks a hit, with the word in its search box;
// a note's opens at its highlight
async function libOpen(b){
  const {at:id,hl,pid,w}=b.dataset,s=+b.dataset.s;
  if(hl){openBook(id,{hl});return;}
  await openBook(id);if(!DOC||DOC.id!==id) return;
  requestAnimationFrame(()=>{ // after openBook's own scroll to the reading position
    $('#findQ').value=w;runFind();
    const i=FIND.hits.findIndex(h=>h.pid===pid&&h.s===s);
    openHit(i>-1?i:Math.max(0,FIND.hits.findIndex(h=>h.pid===pid)));
  });
}

/* ================= link import ================= */
// The Worker (worker/worker.js) fetches the page; Readability extracts the article here.
const workerUrl=()=>(SETTINGS.workerUrl||WORKER_URL||'').trim().replace(/\/+$/,'');
const canImportLinks=()=>!!(DB&&DB.kind==='cloud'&&workerUrl());
const published=s=>{const d=s?new Date(s):null;return d&&!isNaN(d)?d.toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'}):'';};
function readable(html,url){
  if(!window.Readability) throw new Error('readability missing');
  const doc=new DOMParser().parseFromString(html,'text/html');
  const base=doc.createElement('base');base.href=url;doc.head.prepend(base); // relative links and images resolve against the page
  const a=importArticle(doc); // parse.js: the clean-up steps, Readability, the subtitle, gaps filled
  if(!a) throw new Error('no article');
  const by=(a.byline||'').replace(/^\s*by\s+/i,'').trim(),title=(a.title||'').trim();
  return {blocks:a.blocks,title,hint:title,author:by.length<80?by:'',written:published(a.publishedTime)||pageDate(unstream(new DOMParser().parseFromString(html,'text/html')),url),source:url,page:a.page};
}
const LINK_ERR={'pdf.js missing':"The PDF reader didn't load. Try again, or paste the text instead.",'no text':"Couldn't read any text from that PDF.",
  'readability missing':"The article reader didn't load. Try again.",'no article':"Couldn't find an article on that page. Copy the text and paste it instead."};
const ARCHIVE='https://web.archive.org/web/';
const REFUSALS=new Set([401,403,429,451,503]);
const sameSite=(a,b)=>{try{return new URL(a).hostname.replace(/^www\./,'')===new URL(b).hostname.replace(/^www\./,'');}catch(e){return false;}};
// One call to the helper. A failure throws the helper's message; .refused is set when the site itself answered with a
// refusal (not a redirect loop, a miss or an unreachable site).
// A page's HTML through the link-import helper, for the Anime view's MyAnimeList scores: null without sign-in or a helper.
async function helperPage(url){
  if(!DB||DB.kind!=='cloud'||!fb||!fb.auth.currentUser) return null;
  const base=workerUrl();if(!base) return null;
  return (await helperGet(base,await fb.auth.currentUser.getIdToken(),url)).text();
}
async function helperGet(base,token,target){
  let r;
  try{r=await fetch(base+'/?url='+encodeURIComponent(target),{headers:{Authorization:'Bearer '+token}});}
  catch(e){throw new Error('The link import helper didn’t answer. Check its URL in Settings.');}
  if(!r.ok){
    let m='';try{m=(await r.json()).error;}catch(e){}
    const err=new Error(m||`The link import helper answered ${r.status}.`);
    err.status=r.status;err.refused=r.status===502&&REFUSALS.has(+((/^The site answered (\d{3})/.exec(m||''))||[])[1]);
    throw err;
  }
  return r;
}
async function importLink(raw){
  const url=firstUrl(raw);
  if(!url){impErr('That doesn’t look like a web link.');return false;}
  if(!DB||DB.kind!=='cloud'){impErr('Importing links needs Google sign-in. You can still paste the article text below.');return false;}
  const base=workerUrl();
  if(!base){impErr('Add the link import helper URL in Settings first.');return false;}
  const host=new URL(url).hostname.replace(/^www\./,'');
  $('#impErr').classList.add('hidden');pending=null;$('#dzHint').textContent='Fetching '+host+'…';$('#linkGo').disabled=true;
  try{
    const token=await fb.auth.currentUser.getIdToken();
    let r,snap=null;
    try{r=await helperGet(base,token,url);}
    catch(e){
      if(!e.refused) throw e;
      // The site turned the helper away: try the Internet Archive's newest copy ('2' = the latest capture, 'id_' = the original HTML)
      try{r=await helperGet(base,token,ARCHIVE+'2id_/'+url);}
      catch(e2){throw new Error(`${e.message} ${e2.status===502&&/answered 404/.test(e2.message)?'The Internet Archive has no copy of it either.':'The Internet Archive’s copy didn’t load either.'} Copy the text and paste it instead.`);}
      const ts=(/\/web\/(\d{14})id_\//.exec(r.headers.get('X-Final-URL')||'')||[])[1];
      snap={ts,note:'From the Internet Archive’s copy'+(ts?' of '+published(`${ts.slice(0,4)}-${ts.slice(4,6)}-${ts.slice(6,8)}T12:00:00`):'')};
    }
    const final=snap?url:r.headers.get('X-Final-URL')||url; // an archived page keeps the original link as its base and source
    const type=(r.headers.get('Content-Type')||'').toLowerCase(),buf=await r.arrayBuffer();
    let res;
    if(/application\/pdf/.test(type)){
      let name='';try{name=decodeURIComponent(new URL(final).pathname.split('/').pop());}catch(e){}
      res=await pdfBlocks(new File([buf],name||host+'.pdf',{type:'application/pdf'}));res.source=final;
    }
    else if(/text\/(plain|markdown)/.test(type)) res={blocks:mdToBlocks(decodeBody(buf,type)),hint:'',author:'',source:final};
    else res=readable(decodeBody(buf,type),final);
    if(snap){
      res.note=snap.note;
      // a site that refuses the helper often refuses pictures from other pages too (MIT Alumni): its own pictures load from the archive
      if(snap.ts) for(const b of res.blocks||[]) if(b.t==='img'&&sameSite(b.src,url)) b.src=`${ARCHIVE}${snap.ts}im_/${b.src}`;
    }
    pending=Object.assign({name:host},res);renderPending();detect();return true;
  }catch(e){console.error(e);pending=null;renderPending();impErr(LINK_ERR[e.message]||e.message);return false;}
  finally{$('#linkGo').disabled=false;}
}
$('#linkGo').onclick=()=>importLink($('#link').value);
$('#link').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();importLink($('#link').value);}});
// The clipboard → clipOf(); rejects when the read is refused or unsupported. Call it from a tap with no await before
// it: iOS reads the clipboard only while the tap is fresh, and shows its own Paste bubble for it.
async function readClip(){
  let html='',txt='',uri='';const imgs=[];
  if(navigator.clipboard&&navigator.clipboard.read){
    for(const it of await navigator.clipboard.read()){
      if(!html&&it.types.includes('text/html')) html=await (await it.getType('text/html')).text();
      if(!txt&&it.types.includes('text/plain')) txt=await (await it.getType('text/plain')).text();
      // a URL that can't be read leaves the rest as it was
      if(!uri&&it.types.includes('text/uri-list')) uri=firstUri(await it.getType('text/uri-list').then(b=>b.text(),()=>''));
      const im=it.types.find(t=>/^image\//.test(t));if(im) imgs.push(new File([await it.getType(im)],'clipboard',{type:im}));
    }
  } else txt=await navigator.clipboard.readText();
  return clipOf(html,txt,uri,imgs);
}
// {html, txt, uri, imgs}. A link copied in another iOS app can come as a URL alone (public.url): WebKit gives it to
// the page as text/uri-list only, with no text/plain, so a clipboard with nothing else reads as that link's text, as
// a paste into a text field does. A copied picture's own URL never does.
const clipOf=(html,txt,uri,imgs)=>({html,txt:txt||(html||imgs.length?'':uri),uri,imgs});
const clipEmpty=c=>!c.html.trim()&&!c.txt.trim()&&!c.imgs.length;
// The link a clipboard stands for, or '': its text is a lone link (as before), or, with no picture, the clipboard
// holds one link and at most its title (sharedLink in parse.js): a copied URL beside a title, "Title https://…", or
// copied rich text that is one anchor.
function clipLink(c){
  if(isLoneUrl(c.txt)) return c.txt.trim();
  if(c.imgs.length) return '';
  if(!c.html.trim()) return sharedLink(c.txt,[c.uri]);
  const b=htmlToBlocks(c.html);
  if(b.some(x=>x.t==='img')) return '';
  return sharedLink(b.map(x=>x.text||'').join('\n'),[c.uri,...b.flatMap(x=>(x.marks||[]).filter(m=>m.k==='a').map(m=>m.href))]);
}
// Paste: a link imports as a link, anything else goes into the paste box. From the shelf (add), the Add dialog opens
// fresh first, and a link's book is added straight away, as a deep link's is.
async function pasteClip(add){
  let c;
  try{c=await readClip();}
  catch(e){if(add) openImport();toast('Couldn’t read the clipboard. Paste into the box instead.');pasteBox.focus();return;}
  const url=clipLink(c);
  if(url){if(add) addLink(url); else{$('#link').value=url;importLink(url);}return;}
  if(clipEmpty(c)){toast('The clipboard is empty');return;}
  if(add) openImport();
  await insertClip(c.html,c.txt,c.imgs);
}
$('#pasteBtn').onclick=()=>pasteClip(false);
$('#addPaste').onclick=()=>pasteClip(true);
// Paste link: the clipboard's link fills the link field and is fetched for review.
$('#linkPaste').onclick=()=>readClip().then(c=>{
  if(clipEmpty(c)){toast('The clipboard is empty');return;}
  const url=clipLink(c)||firstUrl(c.txt)||firstUrl(c.uri);if(url) $('#link').value=url;
  importLink(url||c.txt);
},()=>{toast('Couldn’t read the clipboard. Paste the link into the field instead.');$('#link').focus();});

/* ================= notebook ================= */
// Every highlight on the shelf, newest first. Read-only; the books are reloaded each time it opens.
// got: what this opening has read, 0 nothing, 1 the coral highlights (To sort), 2 every mark; wait: that read
const NB_PAGE=20,NB_PAR=2;
// items: an entry per mark, newest first, drawn NB_PAGE at a time (n shown); wait on one means its book hasn't been read, so its words aren't known
let NB={items:[],f:'all',book:'',run:0,n:NB_PAGE,rank:new Map(),state:new Map(),want:[],wip:new Set(),busy:0,t:0,drawn:false,hl:null,wd:null,first:null,marks:null};
const nbCount=(n,w)=>`<b>${n}</b> ${w}${n===1?'':'s'}`;
// The Notebook's address: ?view=notebook, plus tab=words|commonplace (Highlights is the default and has none), filter=
// (Highlights: note, bm or a colour key; Words: words, facts or sort), inbook=<book id> (Highlights and Words) and
// topic=<tag key> (Commonplace). All is no param. Opening pushes it; changing a tab or filter replaces it, so Back
// leaves the Notebook in one step. An unknown value falls back to All (nbRoute, openNotebook, openCommonplace).
const NB_TAB_NAMES={hl:'',wd:'words',cp:'commonplace'};
const nbShown=()=>!$('#notebook').classList.contains('hidden');
function nbRoute(q){
  const tab=Object.keys(NB_TAB_NAMES).find(k=>NB_TAB_NAMES[k]&&NB_TAB_NAMES[k]===q.get('tab'))||'hl',f=q.get('filter')||'';
  return {tab,inbook:q.get('inbook')||'',topic:q.get('topic')||'',
    f:tab==='hl'?(f==='note'||f==='bm'||BY_MEANING.includes(f)?f:'all'):tab==='wd'?(WD_CHIPS.some(c=>c[0]===f&&f!=='all')?f:'all'):'all'};
}
function nbUrl(r){
  if(!r){const t=prefs.nbTab;r={tab:t,f:t==='hl'?NB.f:t==='wd'?WD.f:'all',inbook:t==='hl'?NB.book:t==='wd'?($('#wdBook').value||WD.want||''):'',topic:CP.topic};}
  const q=new URLSearchParams({view:'notebook'});
  if(NB_TAB_NAMES[r.tab]) q.set('tab',NB_TAB_NAMES[r.tab]);
  if(r.f!=='all') q.set('filter',r.f);
  if(r.inbook) q.set('inbook',r.inbook);
  if(r.tab==='cp'&&r.topic) q.set('topic',r.topic);
  return location.pathname+'?'+q;
}
function nbSync(){if(nbShown()) history.replaceState(history.state,'',nbUrl());}
// o.route: open as the address says (a link, Back to it); o.nav 'none': the address already says so; o.y: the scroll to return to
async function openNotebook(o={}){
  const run=++NB.run,was=nbShown(),r=o.route?nbRoute(new URLSearchParams(location.search)):{tab:prefs.nbTab,f:'all',inbook:'',topic:''};
  if(o.nav!=='none'&&!was) history.pushState({own:'notebook'},'',nbUrl(r)); // before anything redraws and syncs the address
  show('notebook');window.scrollTo(0,0);
  SORT=sortReset(); // the Words tab's To sort waits for the books below
  NB.f=r.tab==='hl'?r.f:'all';NB.book=r.tab==='hl'?r.inbook:'';
  const tabP=nbTab(r.tab,true,r);
  $('#nbQ').value='';$('#nbStats').innerHTML='';$('#nbCtrl').classList.add('hidden');
  $('#nbList').innerHTML='<div class="empty">Gathering your highlights…</div>';
  clearTimeout(NB.t);Object.assign(NB,{items:[],state:new Map(),want:[],wip:new Set(),t:0,drawn:false,hl:null,wd:null,marks:null});if(!o.y) NB.n=NB_PAGE;$('#nbMore').classList.add('hidden');
  await nbGather(prefs.nbTab);await tabP;if(run!==NB.run) return;
  nbSync();
  if(o.y){while(prefs.nbTab==='hl'&&NB.n<nbView().list.length&&document.documentElement.scrollHeight<o.y+innerHeight){NB.n+=NB_PAGE;renderNotebook();}window.scrollTo(0,o.y);}
}
// What a tab needs, once per opening: Highlights the marks of every book, and the books of the cards on screen; Words the books with coral
// highlights (To sort); Commonplace nothing.
function nbGather(tab){return tab==='hl'?NB.hl=NB.hl||nbReadHl(NB.run):tab==='wd'?NB.wd=NB.wd||nbReadSort(NB.run):null;}
const nbLive=run=>run===NB.run&&nbShown();
// The marks of every marked book (small: no text, no pictures), read once per opening and shared by the tabs: first what this device
// holds (held), then the server's (now), which has other devices' marks. now has held's entry for a book the server didn't answer for.
function nbMarks(){
  if(NB.marks) return NB.marks;
  const ids=META.filter(m=>hasMarks(m)||m.bm===undefined).map(m=>m.id),none=()=>new Map();
  const held=DB.states(ids,{cached:true}).catch(none),now=DB.kind==='local'?held:Promise.all([held,DB.states(ids).catch(none)]).then(([a,b])=>new Map([...a,...b]));
  return NB.marks={held,now,ids};
}
const nbMarksOf=(m,s)=>({m,hl:(s&&s.hl)||[],bm:(s&&s.bm)||[],pc:(s&&s.pc)||[]});
async function nbReadSort(run){
  const mk=nbMarks(),held=await mk.held; // a server that is slow to answer isn't waited for when this device knows every book's marks
  const now=await Promise.race([mk.now,...(mk.ids.every(i=>held.has(i))?[new Promise(r=>setTimeout(()=>r(held),2500))]:[])]);
  if(!nbLive(run)) return;
  const got=(await bookPool(META.filter(m=>m.hl>0),async m=>{if(!nbLive(run)) return null;const st=nbMarksOf(m,now.get(m.id));return st.hl.some(h=>h.color==='coral'&&!h.img)?nbBook(st):null;})).filter(Boolean);
  if(nbLive(run)&&!SORT.items) sortLoaded(got);
}
// Highlights (Nhat, 2027-01-02: "gathering your highlights take forever. seem like it crashes and retries on repeat", "we should add pagination. and also
// lazy loading"). The marks alone give the order, the counts and the book list, so a book is read only when one of its cards is within the NB.n shown
// (or a search needs its words), newest first, NB_PAR at a time. What it gave is kept on the device (nbBook), so a reload starts from there.
// The list is drawn from the marks this device holds, and the server's answer changes only the books whose marks differ.
async function nbReadHl(run){
  const ms=META.filter(m=>hasMarks(m)||m.bm===undefined),{held,now}=nbMarks();
  NB.rank=new Map(ms.map((m,i)=>[m.id,i]));
  const first=new Promise(res=>{NB.first=res;});
  const take=(got,last)=>{
    if(!nbLive(run)) return;
    const fresh=new Map();
    for(const m of ms){
      if(!got.has(m.id)) continue;
      const st=nbMarksOf(m,got.get(m.id)),was=NB.state.get(m.id);
      if(last&&m.bm===undefined&&!st.bm.length){m.bm=0;DB.put('meta:'+m.id,m);} // from before bookmarks: see bmCounts
      if(was&&JSON.stringify([was.hl,was.bm,was.pc])===JSON.stringify([st.hl,st.bm,st.pc])) continue;
      NB.state.set(m.id,st);NB.wip.delete(m.id);fresh.set(m.id,st);
    }
    if(!fresh.size&&!last) return;
    if(fresh.size) NB.items=NB.items.filter(e=>!fresh.has(e.book)).concat([...fresh.values()].flatMap(nbWaiting));
    if(!NB.items.length&&!last) return; // nothing to show yet, and the server may know more
    if(fresh.size||!NB.drawn){nbSort();nbTally();nbSoon();}
  };
  held.then(g=>{take(g,false);if(nbLive(run)) nbPrune();});
  now.then(g=>take(g,true));
  return first;
}
// a book's entries: as kept from an earlier read, else one per mark that waits for its book
function nbWaiting(st){
  const c=nbHave(st);if(c) return c.items;
  return [...st.hl.map(h=>({id:h.id,at:h.at,note:h.note||'',color:h.color})),...st.bm.map(b=>({id:b.id,at:b.at,bm:true,pid:b.pid,note:'',color:''}))].map((e,i)=>({...e,i,wait:true,book:st.m.id,title:st.m.title}));
}
const nbSort=()=>NB.items.sort((a,b)=>(b.at||0)-(a.at||0)||NB.rank.get(a.book)-NB.rank.get(b.book)||a.i-b.i);
function nbTally(){
  const bk=[...new Map(NB.items.map(e=>[e.book,e.title]))].sort((a,b)=>a[1].localeCompare(b[1])),html='<option value="">All books</option>'+bk.map(([id,t])=>`<option value="${esc(id)}">${esc(t)}</option>`).join('');
  if(NB.opts!==html||!$('#nbBook').options.length){NB.opts=html;$('#nbBook').innerHTML=html;} // unchanged: an open picker stays open
  $('#nbBook').value=NB.book;if($('#nbBook').value!==NB.book) $('#nbBook').value='';NB.book=$('#nbBook').value; // an unknown book is All books
  const nm=NB.items.filter(e=>e.bm).length,n=NB.items.length-nm;
  $('#nbStats').innerHTML=n||nm?`${nbCount(n,'highlight')} · ${nbCount(NB.items.filter(e=>e.note).length,'note')} · ${nbCount(bk.length,'book')}${nm?` · ${nbCount(nm,'bookmark')}`:''}`:'';
  $('#nbCtrl').classList.toggle('hidden',!NB.items.length);
}
// Reads the books wanted, the first first; leaving the Notebook stops it after those under way
function nbPump(){
  while(NB.busy<NB_PAR&&nbShown()){
    const id=NB.want.find(x=>!NB.wip.has(x));if(!id) return;
    const run=NB.run,st=NB.state.get(id);NB.wip.add(id);NB.busy++;
    nbBook(st).catch(e=>{console.warn('Reading a book',e);return null;}).then(c=>{NB.busy--;if(run===NB.run&&NB.state.get(id)===st) nbGot(id,c);nbPump();}); // marks that changed meanwhile: it is read again
  }
}
// A book that can't be read (offline, never opened here) leaves the list, as its words aren't known
function nbGot(id,c){
  NB.items=NB.items.filter(e=>e.book!==id).concat(c?c.items:[]);nbSort();nbTally();
  const m=META.find(x=>x.id===id);if(c&&m&&m.bm===undefined){m.bm=c.items.filter(e=>e.bm).length;DB.put('meta:'+id,m);}
  nbSoon();
}
// Draws at once when everything on the page is known; else what there is, at most a few times a second
function nbSoon(){
  const v=nbView();nbLoad(v);
  if(!v.wait){clearTimeout(NB.t);NB.t=0;renderNotebook();}
  else if(!NB.t) NB.t=setTimeout(()=>{NB.t=0;if(nbShown()) renderNotebook();},250);
}
function nbLoad(v){NB.want=[...new Set([...v.top.filter(e=>e.wait),...v.rest].map(e=>e.book))];nbPump();}
// What the Notebook shows of one book: its entries (items) and its coral highlights (sort), never the book itself. Kept while the app is open (NBC)
// and on this device, beside the library's index (LIX, key "nb:<account>|<book id>"), so a book is read again only when its marks or text changed.
const NBC=new Map(),NBX='nb:',nbKey=id=>NBX+lixNs()+'|'+id;
const nbSig=({m,hl,bm,pc})=>{const t=JSON.stringify([1,libSig(m),m.title,m.author,hl,bm,...(pc&&pc.length?[pc]:[])]);return hash(t)+'.'+t.length;};
const nbHave=st=>{const c=NBC.get(st.m.id);return c&&c.db===DB&&c.sig===nbSig(st)?c:null;};
async function nbBook(st){
  const have=nbHave(st);if(have) return have;
  const db=DB,{m,hl,bm,pc}=st,sig=nbSig(st),kept=await lixDo('readonly',s=>s.get(nbKey(m.id)));
  let c=kept&&kept.sig===sig?kept:null;
  if(!c){
    // of a manga chapter only the marked pages, where the store can read them alone (getMarked)
    const pids=[...new Set([...hl.flatMap(h=>(h.segs||[]).map(g=>g.pid)),...bm.map(b=>b.pid)])].filter(Boolean);
    const got=m.words===0&&!pc.length&&db.getMarked?await db.getMarked(m.id,pids):{doc:await db.get('doc:'+m.id,{keep:false})};if(!got||!got.doc) return null;
    const doc=withPics(got.doc,pc);let whole=true;
    const items=entriesFor(doc,hl,bm,got.pageNo).map((e,i)=>Object.assign(e,{i,book:doc.id,title:doc.title,hay:nbFold([...(e.bm?[e.full]:e.text),e.pic?picWords(e.pic):'',noteText(e.note),doc.title,doc.author].join(' '))}));
    for(const e of items) if(e.pic&&e.pic.pic){const r=await db.get('pic:'+e.pic.id).catch(()=>null);if(r&&r.src) e.pic={...e.pic,src:r.src}; else{e.pic={...e.pic,src:picBlank(e.pic)};whole=false;}} // a picture not here yet isn't kept as missing
    for(const e of items) for(const k of ['pic','pagePic']) if(e[k]) e[k]=await nbThumb(e[k]);
    c={sig,id:m.id,items,sort:sortItems(doc,hl)};if(got.part) c.part=true;if(got.at) c.at=Object.fromEntries(pids.filter(p=>got.at.has(p)).map(p=>[p,got.at.get(p)])); // at: the chunk each mark is in, for opening it
    if(db===DB&&whole) await lixDo('readwrite',s=>s.put(c,nbKey(m.id)));
  }
  c={...c,db};NBC.set(m.id,c);return c;
}
// A chapter opened whole: what was kept of it from some of its pages is made again from all of them, next time the Notebook needs it
async function nbWhole(doc){
  const k=nbKey(doc.id),c=await lixDo('readonly',s=>s.get(k));
  if(c&&c.part){NBC.delete(doc.id);lixDo('readwrite',s=>s.delete(k));}
}
// Books no longer on the shelf leave the device copy
async function nbPrune(){
  const ns=nbKey(''),ids=new Set(META.map(m=>m.id));
  for(const k of await lixDo('readonly',s=>s.getAllKeys(IDBKeyRange.bound(ns,ns+'\uffff')))||[]) if(!ids.has(k.slice(ns.length))) lixDo('readwrite',s=>s.delete(k));
}
// A page's picture is drawn at 88 px in the list: keep a small copy of a big one, not the page
async function nbThumb(p){
  if(!/^data:image\//.test(p.src||'')||p.src.length<6e4) return p;
  try{
    const img=new Image();img.src=p.src;await img.decode();
    const k=Math.min(1,264/Math.min(img.width,img.height)),c=document.createElement('canvas');
    c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    const src=c.toDataURL('image/jpeg',.8);c.width=c.height=0;img.src='';
    return {...p,src};
  }catch(e){return p;}
}
// What the filters let through: list in the order shown, top its first NB.n, wait how many of those aren't read yet, rest the entries a search
// still has to read
function nbView(){
  const terms=nbFold($('#nbQ').value).split(/\s+/).filter(Boolean),book=$('#nbBook').value;
  const mine=NB.items.filter(e=>!book||e.book===book),rest=terms.length?mine.filter(e=>e.wait):[];
  const base=mine.filter(e=>!terms.length||(!e.wait&&terms.every(t=>e.hay.includes(t))));
  let list=base.filter(e=>NB.f==='all'||(NB.f==='note'?e.note:NB.f==='bm'?e.bm:!e.bm&&e.color===NB.f));
  if(prefs.hlGroup==='color') list=[...byColor(list.filter(e=>!e.bm)).flatMap(([,l])=>l),...list.filter(e=>e.bm)];
  const top=list.slice(0,NB.n);return {base,list,top,rest,wait:top.filter(e=>e.wait).length};
}
// Chips redrawn while books load keep their elements, so a tap in progress lands
function chipsDraw(box,html){
  const t=document.createElement('template');t.innerHTML=html;const now=[...t.content.children],was=[...box.children];
  if(now.length!==was.length||now.some((c,i)=>c.dataset.f!==was[i].dataset.f)){box.replaceChildren(...now);return;}
  now.forEach((c,i)=>{const w=was[i];w.setAttribute('aria-pressed',c.getAttribute('aria-pressed'));if(w.innerHTML!==c.innerHTML) w.innerHTML=c.innerHTML;});
}
function renderNotebook(){
  const box=$('#nbList'),more=$('#nbMore');NB.drawn=true;NB.first&&NB.first();
  if(!NB.items.length){more.classList.add('hidden');box.innerHTML='<div class="empty">No highlights yet.<br>Select any passage while reading and pick a color.</div>';return;}
  const v=nbView(),{base,list,top,rest}=v;nbLoad(v);
  const counts={note:base.filter(e=>e.note).length,bm:base.filter(e=>e.bm).length};base.forEach(e=>{if(!e.bm) counts[e.color]=(counts[e.color]||0)+1;});
  const chip=(f,label,sw)=>counts[f]||NB.f===f?`<button class="chip" aria-pressed="${NB.f===f}" data-f="${f}">${sw===2?bmIcon():sw?`<i style="background:var(--${f}S)"></i>`:''}${label} ${counts[f]||0}</button>`:'';
  chipsDraw($('#nbChips'),`<button class="chip" aria-pressed="${NB.f==='all'}" data-f="all">All ${base.length}</button>`+chip('note','With note')+BY_MEANING.map(c=>chip(c,esc(meaning(c)),true)).join('')+chip('bm','Bookmarks',2));
  const card=e=>e.wait?`<div class="hwait" aria-hidden="true"><b>${esc(e.title)}</b><i></i></div>`
    :e.bm?`<div class="hcard bmcard" tabindex="0" data-book="${e.book}" data-bmk="${esc(e.id)}" data-pid="${esc(e.pid)}"><div class="sec">${bmTag()} · <b>${esc(e.title)}</b>${e.section?` · ${esc(e.section)}`:''}</div><p class="q">${e.pagePic?pagePic(e.pagePic,e.full):esc(wordsOf(e.full,12))}</p></div>`
    :`<div class="hcard" style="border-left-color:var(--${e.color}S)" tabindex="0" data-book="${e.book}" data-hl="${e.id}"><div class="sec"><b>${esc(e.title)}</b>${e.section?` · ${esc(e.section)}`:''}</div><p class="q">${e.pic?picCard(e.pic):e.text.map(esc).join(' <span style="color:var(--muted)">¶</span> ')}</p>${e.note?`<div class="nt">${noteHTML(e.note)}</div>`:''}</div>`;
  const left=new Set(rest.map(e=>e.book)).size,busy=left?`<p class="nb-busy" role="status">Searching ${nbCount(left,'more book')}…</p>`:'';
  nbDraw(!list.length?busy||'<div class="empty">Nothing matches.</div>':busy+(prefs.hlGroup==='color'?groupedList(top,card,c=>list.filter(e=>c==='bm'?e.bm:!e.bm&&e.color===c).length):top.map(card).join('')));
  more.classList.toggle('hidden',list.length<=top.length);more.textContent=`Show more · ${top.length} of ${list.length}`;
  if(nbSeen){nbSeen.unobserve(more);if(!v.wait) nbSeen.observe(more);}
}
// A card that hasn't changed keeps its element, so its picture isn't decoded again and a tap in progress lands
function nbDraw(html){
  const box=$('#nbList'),t=document.createElement('template');t.innerHTML=html;
  const was=new Map([...box.children].map(c=>[c.outerHTML,c])),now=[...t.content.children].map(c=>was.get(c.outerHTML)||c);
  if(now.length!==box.children.length||now.some((c,i)=>c!==box.children[i])) box.replaceChildren(...now);
}
// The next NB_PAGE come when Show more nears the screen; a tap on it does the same
const nbMoreNow=()=>{NB.n+=NB_PAGE;renderNotebook();};
const nbSeen=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)&&nbShown()) nbMoreNow();},{rootMargin:'500px 0px'}):null;
$('#nbMore').onclick=nbMoreNow;
// a new search or filter starts from the first page
const nbFilter=()=>{NB.n=NB_PAGE;renderNotebook();};
const nbOpen=c=>{if(c&&getSelection().isCollapsed) openBook(c.dataset.book,c.dataset.bmk?{pid:c.dataset.pid,peek:nbPeek(c.dataset.book,c.dataset.pid)}:{hl:c.dataset.hl});};
function nbPeek(id,pid){const c=NBC.get(id),e=c&&c.items.find(x=>x.bm&&x.pid===pid&&x.pagePic);return e?{src:e.pagePic.src,at:c.at&&pid in c.at?c.at[pid]:-1}:undefined;}
$('#nbBack').onclick=()=>{if(history.state&&history.state.own==='notebook') history.back(); else goShelf();};
$('#nbQ').oninput=nbFilter;
$('#nbBook').onchange=()=>{NB.book=$('#nbBook').value;nbFilter();nbSync();};
$('#nbChips').onclick=e=>{const b=e.target.closest('[data-f]');if(!b)return;NB.f=b.dataset.f;nbFilter();nbSync();};
$('#nbGroup').onclick=e=>groupBy(e,nbFilter);
$('#nbExp').onclick=()=>{const b=$('#nbBook').value;if(b) openExport('pick',[b]);else openExport('shelf');}; // a book filter carries into the export as a pick
$('#nbList').onclick=e=>nbOpen(e.target.closest('[data-hl],[data-bmk]'));
$('#nbList').onkeydown=e=>{if(e.key==='Enter') nbOpen(e.target.closest('[data-hl],[data-bmk]'));};
// Three tabs: Highlights (above), Words (see vocabulary) and Commonplace (see commonplace). The last one picked opens
// next time; opening resets its filters.
const NB_TABS={hl:'Hl',wd:'Wd',cp:'Cp'}; // tab → the suffix of its button, panel and stats line ids
function nbTab(tab,opening,r){
  if(!NB_TABS[tab]) tab='hl';
  if(prefs.nbTab!==tab){prefs.nbTab=tab;savePrefs();}
  for(const [k,s] of Object.entries(NB_TABS)){
    const on=k===tab;
    $('#nbTab'+s).setAttribute('aria-selected',on);$('#nbTab'+s).tabIndex=on?0:-1;$('#nbPanel'+s).classList.toggle('hidden',!on);
  }
  $('#nbStats').classList.toggle('hidden',tab!=='hl');$('#wdStats').classList.toggle('hidden',tab!=='wd');$('#cpStats').classList.toggle('hidden',tab!=='cp');
  if(opening){$('#wdQ').value='';$('#wdBook').value='';WD.f=r&&tab==='wd'?r.f:'all';WD.want=r&&tab==='wd'?r.inbook:'';cpReset();CP.topic=r&&tab==='cp'?r.topic:'';}
  else{nbSync();nbGather(tab);}
  if(tab==='wd') return openWords(opening);
  if(tab==='cp') return openCommonplace();
}
$('#nbTabs').onclick=e=>{const b=e.target.closest('[data-tab]');if(b&&b.getAttribute('aria-selected')!=='true') nbTab(b.dataset.tab);};
$('#nbTabs').onkeydown=e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  const k=Object.keys(NB_TABS),t=k[(k.indexOf(prefs.nbTab)+(e.key==='ArrowRight'?1:k.length-1))%k.length];
  nbTab(t);$('#nbTab'+NB_TABS[t]).focus();
};

/* ================= commonplace ================= */
// The Notebook's Commonplace tab: your own notes, lessons and journals, not tied to a book (spec:
// docs/superpowers/specs/2026-10-26-commonplace-book-design.md). An entry is entry:<id> → {id, text, date, added, up}:
// text is Markdown as typed or pasted, date the entry's own day (YYYY-MM-DD, local), added and up in ms. Topics are
// the #tags in the text (tagsOf, tagSpans in parse.js), never stored. ENTRIES caches the account's entries (id →
// entry), loaded like WORDS: on first use, kept in step with every change made here, reread each time the Notebook opens.
let ENTRIES=null,entriesDb=null,entriesLoad=null,cpStale=true; // cpStale: the Notebook opened since the last read
const entryReads=new Set(); // one Map per read in flight: id → entry (saved or restored) or null (deleted) since it started
const entryTouched=(id,e)=>entryReads.forEach(m=>m.set(id,e));
function loadEntries(fresh){
  if(entriesDb!==DB){entriesDb=DB;ENTRIES=null;entriesLoad=null;}
  if(fresh) entriesLoad=null;
  if(!entriesLoad){
    const db=DB,touched=new Map();entryReads.add(touched);
    entriesLoad=db.all('entry:').catch(()=>[]).then(list=>{
      entryReads.delete(touched);
      if(db===DB){ // what changed while the read ran wins over what it returned
        ENTRIES=new Map(list.filter(e=>e&&e.id&&typeof e.text==='string').map(e=>[e.id,e]));
        touched.forEach((e,id)=>e?ENTRIES.set(id,e):ENTRIES.delete(id));
      }
      return ENTRIES;});
  }
  return entriesLoad;
}
function putEntry(e){e.up=Date.now();(ENTRIES||(ENTRIES=new Map())).set(e.id,e);entryTouched(e.id,e);DB.put('entry:'+e.id,e);}
const newEntryId=()=>'e'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
// a day as entries store it, in local time, and as the date row shows it ("2026-11-05" ↔ "November 5, 2026"; parseDate
// turns the shown form back)
const ymd=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const ymdHuman=s=>{const [y,m,d]=String(s||'').split('-').map(Number);return d?published(new Date(y,m-1,d)):'';};
// the tab's state: its search, the chosen topic (a folded key, '' for all) and how many cards to draw
const CP={q:'',topic:'',shown:100};
function cpTopicOk(){if(CP.topic&&ENTRIES&&![...ENTRIES.values()].some(e=>tagsOf(e.text).some(t=>t.key===CP.topic))){CP.topic='';nbSync();}} // an address's topic nobody has falls back to All
function cpReset(){CP.q='';CP.topic='';CP.shown=100;$('#cpQ').value='';cpStale=true;}
// Shows what's in memory at once, then rereads the entries once per Notebook open.
async function openCommonplace(){
  if(ENTRIES&&entriesDb===DB){cpTopicOk();renderEntries();}
  else{$('#cpStats').innerHTML='';$('#cpList').innerHTML='<div class="empty">Gathering your entries…</div>';}
  const fresh=cpStale;cpStale=false;await loadEntries(fresh);
  if(prefs.nbTab==='cp'&&nbShown()){cpTopicOk();renderEntries();}
}

/* ---------- commonplace: the list (stats, months, cards, Show more) ---------- */
// Draws the stats line, the chips and the cards for cpFiltered(), grouped by month. A tap on a card opens it in the entry
// sheet; a #tag in it picks that topic, a link opens as a link, Show more unclips a tall card.
// "2026-11-05" → "November 2026" (a month heading) and "Nov 5" (a card's day)
const cpDay=(d,o)=>{const [y,m,n]=String(d||'').split('-').map(Number);return m?new Date(y,m-1,n||1).toLocaleDateString('en-US',o):'';};
const cpMonth=d=>cpDay(d,{month:'long',year:'numeric'})||'Undated';
// A card's text as Markdown through the reader's blockHTML (plain: no highlights, words or notes; pictures skipped).
function cpBody(text){
  let h='',inList=false;
  mdToBlocks(text).filter(b=>b.t!=='img').forEach(b=>{
    const x={...b,id:'',marks:b.marks||[]};
    if(b.t==='li'){ // the reader draws list items itself (buildReader), so the same markup here
      if(!inList){h+='<div class="list" role="list">';inList=true;}
      const d=b.depth||0;h+=`<div class="hp li" role="listitem" style="--d:${d}" data-mark="${listMark(b,d)}">${inlineHTML(x,true)}</div>`;return;
    }
    if(inList){h+='</div>';inList=false;}
    h+=blockHTML(x,false,true).replace(/ ?data-pid=""/g,'').replace(/ id="h-"/g,'');
  });
  return h+(inList?'</div>':'');
}
// Wraps each #tag found in a card's text nodes in a button (not inside a link, code or an existing button).
function cpTagify(root){
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
  for(let n;n=w.nextNode();) if(!n.parentElement.closest('a,code,pre,button')) nodes.push(n);
  nodes.forEach(n=>{
    const sp=tagSpans(n.data);if(!sp.length) return;
    const f=document.createDocumentFragment();let at=0;
    sp.forEach(s=>{
      if(s.at>at) f.append(n.data.slice(at,s.at));
      const b=document.createElement('button');b.className='cp-tag';b.type='button';b.dataset.tag=s.key;b.textContent=n.data.slice(s.at,s.end);f.append(b);at=s.end;
    });
    if(at<n.data.length) f.append(n.data.slice(at));
    n.replaceWith(f);
  });
}
function renderEntries(){
  const list=cpFiltered();renderCpChips();
  const n=ENTRIES?ENTRIES.size:0,tp=new Set();
  if(n) ENTRIES.forEach(e=>tagsOf(e.text).forEach(t=>tp.add(t.key)));
  $('#cpStats').innerHTML=n?`<b>${n}</b> ${n===1?'entry':'entries'}${tp.size?` · <b>${tp.size}</b> ${tp.size===1?'topic':'topics'}`:''}`:'';
  const box=$('#cpList');cpOpen=null;
  if(!list.length){box.innerHTML=n?'<div class="empty">Nothing matches.</div>'
    :'<div class="empty">Your own notes, lessons and journals. Paste or type one; #tags make topics.</div>';return;}
  const shown=list.slice(0,CP.shown),groups=[];
  shown.forEach(e=>{const m=cpMonth(e.date),g=groups[groups.length-1];if(g&&g.m===m) g.l.push(e);else groups.push({m,l:[e]});});
  const total={};list.forEach(e=>{const m=cpMonth(e.date);total[m]=(total[m]||0)+1;});
  box.innerHTML=groups.map(g=>`<h3 class="cgh">${esc(g.m)}<small> · ${total[g.m]}</small></h3>`+g.l.map(e=>{
    return `<div class="cp-wrap" data-id="${esc(e.id)}"><div class="cp-acts" role="group" aria-label="Entry actions"><button class="cp-act copy" type="button" data-act="copy" aria-label="Copy entry">Copy</button>${navigator.share?'<button class="cp-act share" type="button" data-act="share" aria-label="Share entry">Share</button>':''}<button class="cp-act del" type="button" data-act="del" aria-label="Delete entry">Delete</button></div><article class="cp-card" data-id="${esc(e.id)}" tabindex="0"><div class="cp-head"><div class="cp-day">${cpDay(e.date,{month:'short',day:'numeric'})}</div><button class="cp-dots" type="button" aria-label="Entry actions" aria-expanded="false">⋯</button></div><div class="cp-text">${cpBody(e.text)}</div></article></div>`;}).join('')).join('')
    +(list.length>shown.length?`<button class="btn ghost cp-more-list" id="cpMoreList">Show more</button>`:'');
  box.querySelectorAll('.cp-text').forEach(t=>{
    cpTagify(t);
    if(t.scrollHeight>t.clientHeight+2){t.classList.add('clip');t.insertAdjacentHTML('afterend','<button class="cp-more" type="button">Show more</button>');}
  });
}
// Swipe actions: a touch swipe left on a card slides it over Copy, Share (where navigator.share exists) and Delete, as in
// Mail; a swipe past 55% of the card's width deletes. A mouse or the keyboard uses the ⋯ button instead. One card is open
// at a time (cpOpen): a tap elsewhere, another card or Escape closes it. touch-action: pan-y leaves vertical scrolling to
// the browser; the first 8 px decide whether a gesture is a swipe.
let cpOpen=null,cpDrag=null,cpSwiped=0;
function cpSlide(w,x,anim){const c=w.querySelector('.cp-card');c.style.transition=anim?'':'none';c.style.transform=x?`translateX(${x}px)`:'';w.style.setProperty('--dx',-x+'px');}
function cpShut(except){if(cpOpen&&cpOpen!==except){const w=cpOpen;cpOpen=null;w.classList.remove('open');cpSlide(w,0,true);const d=w.querySelector('.cp-dots');if(d)d.setAttribute('aria-expanded','false');}}
function cpReveal(w){cpShut(w);cpOpen=w;w.classList.add('open');cpSlide(w,-w.querySelector('.cp-acts').scrollWidth,true);w.querySelector('.cp-dots').setAttribute('aria-expanded','true');}
const cpList=$('#cpList');
document.addEventListener('pointerdown',e=>{if(cpOpen&&!e.target.closest('.cp-wrap')) cpShut();},true);
cpList.addEventListener('pointerdown',e=>{
  const w=e.target.closest('.cp-wrap');
  if(cpOpen&&cpOpen!==w) cpShut(w);
  if(!w||e.pointerType==='mouse'||e.target.closest('.cp-acts,.cp-dots')) return;
  cpDrag={w,id:e.pointerId,x:e.clientX,y:e.clientY,on:false,from:w===cpOpen?-w.querySelector('.cp-acts').scrollWidth:0};
});
cpList.addEventListener('pointermove',e=>{
  const d=cpDrag;if(!d||e.pointerId!==d.id) return;
  const dx=e.clientX-d.x,dy=e.clientY-d.y;
  if(!d.on){
    if(Math.abs(dx)<8&&Math.abs(dy)<8) return;
    if(Math.abs(dy)>=Math.abs(dx)){cpDrag=null;return;} // a vertical scroll stays a scroll
    d.on=true;d.w.classList.add('open','drag');d.max=d.w.querySelector('.cp-card').offsetWidth;
  }
  d.at=Math.max(-d.max,Math.min(0,d.from+dx));cpSlide(d.w,d.at,false);
});
const cpEnd=e=>{
  const d=cpDrag;if(!d||e.pointerId!==d.id) return;cpDrag=null;
  if(!d.on) return;
  cpSwiped=Date.now();d.w.classList.remove('drag');
  const wide=d.w.querySelector('.cp-acts').scrollWidth,en=ENTRIES&&ENTRIES.get(d.w.dataset.id);
  if(e.type==='pointerup'&&en&&d.at<-d.max*.55){cpOpen=null;deleteEntry(en);}
  else if(e.type==='pointerup'&&d.at<-wide/2) cpReveal(d.w);
  else{if(cpOpen===d.w) cpOpen=null;d.w.classList.remove('open');cpSlide(d.w,0,true);const b=d.w.querySelector('.cp-dots');b&&b.setAttribute('aria-expanded','false');}
};
cpList.addEventListener('pointerup',cpEnd);cpList.addEventListener('pointercancel',cpEnd);
addEventListener('keydown',e=>{if(e.key==='Escape'&&cpOpen){const d=cpOpen.querySelector('.cp-dots');cpShut();if(d&&cpList.contains(document.activeElement)) d.focus();}},true);
cpList.onclick=e=>{
  const w=e.target.closest('.cp-wrap'),en=w&&ENTRIES&&ENTRIES.get(w.dataset.id);
  const ab=e.target.closest('.cp-act');
  if(ab&&en){
    cpShut();
    if(ab.dataset.act==='del') deleteEntry(en);
    else if(ab.dataset.act==='copy') copyText(en.text,'Copied');
    else navigator.share({text:en.text}).catch(()=>{});
    return;
  }
  if(e.target.closest('.cp-dots')&&w){if(cpOpen===w) cpShut();else{cpReveal(w);const f=w.querySelector('.cp-act');f&&f.focus({preventScroll:true});}return;}
  if(cpOpen&&w===cpOpen){cpShut();return;} // a tap on the open card closes it
  if(Date.now()-cpSwiped<350) return;
  const tg=e.target.closest('.cp-tag');if(tg){cpPick(tg.dataset.tag);return;}
  const mb=e.target.closest('.cp-more');if(mb){const tx=mb.previousElementSibling;tx.classList.remove('clip');tx.classList.add('open');mb.remove();return;}
  if(e.target.closest('#cpMoreList')){CP.shown+=100;renderEntries();return;}
  if(e.target.closest('a')) return;
  const c=e.target.closest('.cp-card');if(c&&getSelection().isCollapsed&&ENTRIES.has(c.dataset.id)) openEntry(ENTRIES.get(c.dataset.id));
};
cpList.onkeydown=e=>{if(e.key==='Enter'&&e.target.classList.contains('cp-card')&&ENTRIES.has(e.target.dataset.id)) openEntry(ENTRIES.get(e.target.dataset.id));};
/* ---------- end of the list ---------- */

/* ---------- commonplace: topics and search ---------- */
// The entries matching the search: every word typed appears in the folded text (topics are part of it), newest first
// (by date, then added).
function cpSearched(){
  const terms=nbFold(CP.q).split(/\s+/).filter(Boolean);
  return [...(ENTRIES||new Map()).values()].sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.added||0)-(a.added||0))
    .filter(e=>{const h=nbFold(e.text);return terms.every(t=>h.includes(t));});
}
// The entries to show: those matching the search and, when a topic is chosen, holding it.
function cpFiltered(){const l=cpSearched();return CP.topic?l.filter(e=>tagsOf(e.text).some(t=>t.key===CP.topic)):l;}
// The topic chips row (#cpChips): All, then each topic with its count over the search, most used first, then by name.
function renderCpChips(){
  $('#cpCtrl').classList.toggle('hidden',!(ENTRIES&&ENTRIES.size));
  const base=cpSearched(),by=new Map();
  for(const e of base) for(const t of tagsOf(e.text)){const o=by.get(t.key);if(o)o.n++;else by.set(t.key,{key:t.key,label:t.label,n:1});}
  if(CP.topic&&!by.has(CP.topic)) by.set(CP.topic,{key:CP.topic,label:CP.topic,n:0});
  const tops=[...by.values()].sort((a,b)=>b.n-a.n||a.key.localeCompare(b.key));
  $('#cpChips').innerHTML=tops.length?`<button class="chip" aria-pressed="${!CP.topic}" data-t="">All ${base.length}</button>`
    +tops.map(t=>`<button class="chip" aria-pressed="${CP.topic===t.key}" data-t="${esc(t.key)}">#${esc(t.label.replace(/^#/,''))} ${t.n}</button>`).join(''):'';
}
$('#cpChips').onclick=e=>{const b=e.target.closest('[data-t]');if(b) b.dataset.t?cpPick(b.dataset.t):(CP.topic='',CP.shown=100,renderEntries(),nbSync());};
$('#cpQ').oninput=()=>{CP.q=$('#cpQ').value;CP.shown=100;renderEntries();};
// Picks a topic by its folded key, or clears it when it's the one chosen (its chip, or a #tag tapped in a card).
function cpPick(key){CP.topic=CP.topic===key?'':key;CP.shown=100;renderEntries();nbSync();}
/* ---------- end of topics and search ---------- */

/* ---------- commonplace: the entry sheet ---------- */
let EN=null; // the open entry sheet: {e: the entry (null until a new one is first saved), orig: {text,date} as opened (null: new), last: as last saved, t: autosave timer}
const ENTRY_MAX=800*1024; // bytes of text one entry may hold (a Firestore document is 1 MiB)
// The note editor's room: on a phone (asSheet's rule) the screen but its top 12%, where the dimmed page shows and a tap
// closes the sheet; with a mouse a tall panel. Follows the visible area (keyboard, pan, resize). Inline styles: sheet only.
function placeEntry(){
  const box=$('#entryBox'),s=box.style,sheet=coarse||innerWidth<600;
  box.classList.toggle('sheet',sheet);box.classList.toggle('panel',!sheet);
  const vv=window.visualViewport,vt=vv?vv.offsetTop:0,vl=vv?vv.offsetLeft:0,vh=vv?vv.height:innerHeight,vw=vv?vv.width:innerWidth;
  if(!sheet){s.cssText='';return;}
  const strip=Math.round(vh*.12);
  Object.assign(s,{left:vl+'px',top:vt+strip+'px',width:vw+'px',height:vh-strip+'px',transform:'none',bottom:'auto',maxHeight:'none'});
}
// Opens an entry, or a new one (e null) holding text and date (YYYY-MM-DD; today when none), as the note box opens.
function openEntry(e,{text='',date=''}={}){
  saveCards(); // another sheet open: saved first
  if(EN&&!$('#entryBox').classList.contains('hidden')) return; // an entry sheet that can't be saved (a bad date) stays open, with its toast
  const box=$('#entryBox'),ta=$('#enTa'),d=e?e.date:date||ymd();
  EN={e:e||null,orig:e?{text:e.text,date:e.date}:null,last:e?{text:e.text.replace(/\s+$/,''),date:e.date}:null,t:0};
  ta.value=e?e.text:text;$('#enDate').value=ymdHuman(d);
  $('#enDel').classList.toggle('hidden',!e);box.classList.remove('hidden');placeEntry();ta.scrollTop=0;
  setTimeout(()=>{ta.focus();if(!ta.selectionStart&&!ta.selectionEnd) ta.setSelectionRange(ta.value.length,ta.value.length);},30); // the caret goes to the end unless it already moved
}
function closeEntry(){clearTimeout(EN&&EN.t);$('#entryBox').classList.add('hidden');EN=null;}
// Writes what the sheet holds when it differs from the last save: a new entry is created once it has text. A date
// parseDate can't read, or text over the limit, writes nothing; loud: it says so (a close), else it waits quietly.
// → false when it couldn't (the sheet stays open on a close).
function autosaveEntry(loud){
  if(!EN) return true;
  clearTimeout(EN.t);
  const v=$('#enTa').value.replace(/\s+$/,''),shown=$('#enDate').value.trim();
  const date=shown?parseDate(shown):(EN.e?EN.e.date:ymd());
  if(!EN.e&&!v.trim()) return true;
  if(!date){if(loud) toast('Write the date like November 5, 2026');return false;}
  if(new TextEncoder().encode(v).length>ENTRY_MAX){if(loud) toast('Too long for one entry. Add it to the shelf as a book instead.');return false;}
  if(EN.last&&v===EN.last.text&&date===EN.last.date) return true;
  const n=EN.e||{id:newEntryId(),added:Date.now()};
  Object.assign(n,{text:v,date});EN.e=n;EN.last={text:v,date};putEntry(n);renderEntries();
  $('#enDel').classList.remove('hidden');
  return true;
}
// Done, Escape, a tap outside and the top strip: saved, then closed. Changed since it opened: "Entry saved · Undo" puts
// back what it was (a new entry: removes it).
function saveEntry(){
  if(!EN) return;
  if(!autosaveEntry(true)) return;
  const {e,orig}=EN;closeEntry();
  if(!e||(orig&&e.text.replace(/\s+$/,'')===orig.text.replace(/\s+$/,'')&&e.date===orig.date)) return;
  toast('Entry saved',{label:'Undo',run:()=>{
    if(!orig){if(ENTRIES) ENTRIES.delete(e.id);entryTouched(e.id,null);DB.del('entry:'+e.id);}
    else{Object.assign(e,{text:orig.text,date:orig.date});putEntry(e);}
    renderEntries();}});
}
// A change in the text or the date: saved 1 s after typing stops.
function entryEdited(){if(!EN) return;clearTimeout(EN.t);EN.t=setTimeout(()=>autosaveEntry(false),1000);}
$('#cpNew').onclick=()=>openEntry(null);
$('#enSave').onclick=saveEntry;
$('#enDel').onclick=()=>{const e=EN&&EN.e;closeEntry();if(e) deleteEntry(e);};
$('#enTa').addEventListener('input',entryEdited);$('#enDate').addEventListener('input',entryEdited);
// B, I and U wrap the selection (or the word at the caret) in **…**, *…*, <u>…</u>, or unwrap it when it already is.
function wrapEntry(kind){
  const ta=$('#enTa'),v=ta.value,u=kind==='u',o=u?'<u>':kind,c=u?'</u>':kind;
  let s=ta.selectionStart,e=ta.selectionEnd;
  if(s===e){const w=/[\p{L}\p{N}_]/u;while(s>0&&w.test(v[s-1]))s--;while(e<v.length&&w.test(v[e]))e++;}
  while(s<e&&/\s/.test(v[s]))s++;while(e>s&&/\s/.test(v[e-1]))e--;
  const sel=v.slice(s,e);
  // already wrapped? by markers just outside the selection (1), or inside it (2). For * and **, runs of stars count: an
  // odd run holds an italic, a run of two or more a bold (***x*** holds both).
  const run=(str,i,d)=>{let n=0;while(str[i+d*n]==='*')n++;return n;},has=m=>kind==='**'?m>=2:m%2===1;
  const near=Math.min(run(v,s-1,-1),run(v,e,1)),far=Math.min(run(sel,0,1),run(sel,sel.length-1,-1));
  const un=u?(v.slice(s-3,s)==='<u>'&&v.slice(e,e+4)==='</u>'?1:sel.length>7&&sel.startsWith('<u>')&&sel.endsWith('</u>')?2:0)
    :s<e&&has(near)?1:sel.length>2*far&&has(far)?2:0;
  let a=s,b=e,rep=o+sel+c,from=s+o.length,to=from+sel.length;
  if(un===1){a=s-o.length;b=e+c.length;rep=sel;from=a;to=a+sel.length;}
  else if(un===2){rep=sel.slice(o.length,sel.length-c.length);from=s;to=s+rep.length;}
  ta.focus();ta.setSelectionRange(a,b);
  if(!document.execCommand('insertText',false,rep)){ta.setRangeText(rep,a,b,'end');ta.dispatchEvent(new Event('input',{bubbles:true}));}
  ta.setSelectionRange(from,to);
}
$('#entryBox').addEventListener('click',e=>{if(e.target.closest('.dq')) setTimeout(entryEdited);}); // a date quick pick or the calendar
$('#entryBox').addEventListener('change',e=>{if(e.target.closest('.dq')) setTimeout(entryEdited);});
document.querySelectorAll('#entryBox .fmt button').forEach(b=>{
  b.addEventListener('pointerdown',e=>e.preventDefault()); // the field keeps its selection and the keyboard
  b.addEventListener('mousedown',e=>e.preventDefault());
  b.addEventListener('click',()=>wrapEntry(b.dataset.w));
});
$('#enTa').addEventListener('keydown',e=>{
  const k=(e.metaKey||e.ctrlKey)&&!e.altKey&&{b:'**',i:'*',u:'u'}[e.key.toLowerCase()];
  if(k){e.preventDefault();wrapEntry(k);}
});
function keepEntryInView(){if(!EN||$('#entryBox').classList.contains('hidden')) return;placeEntry();}
window.visualViewport?.addEventListener('resize',keepEntryInView);window.visualViewport?.addEventListener('scroll',keepEntryInView);
/* ---------- end of the entry sheet ---------- */

/* ---------- commonplace: paste ---------- */
// Text → a new entry's sheet, its first-line date split off (pastedDate). No text: a picture only says so, else empty.
function cpPasted(txt,pics){
  if(!(txt||'').trim()){toast(pics?'Commonplace keeps text only.':'The clipboard is empty');return;}
  const {date,text}=pastedDate(txt);openEntry(null,{text,date});
}
// Read the clipboard from the tap itself (iOS), no await before it.
$('#cpPaste').onclick=()=>readClip().then(c=>cpPasted(c.txt||(c.html&&new DOMParser().parseFromString(c.html,'text/html').body.textContent)||'',c.imgs.length),
  ()=>{openEntry(null);toast('Couldn’t read the clipboard. Paste into the box instead.');$('#enTa').focus();});
// A paste into the empty text of a new entry takes its date too; any other paste is left alone.
$('#enTa').addEventListener('paste',e=>{
  const ta=e.target,cd=e.clipboardData;
  if(!EN||EN.e||ta.value||!cd) return;
  const t=cd.getData('text/plain');if(!t.trim()) return;
  e.preventDefault();
  const {date,text}=pastedDate(t);ta.value=text;if(date) $('#enDate').value=ymdHuman(date);entryEdited();
});
// ⌘V / Ctrl+V on the tab outside any field, with no sheet or dialog open.
document.addEventListener('paste',e=>{
  if(e.defaultPrevented||!e.clipboardData) return;
  if($('#notebook').classList.contains('hidden')||prefs.nbTab!=='cp'||$('#nbPanelCp').classList.contains('hidden')) return;
  const a=document.activeElement;
  if(a&&(/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)||a.isContentEditable)) return;
  if(document.querySelector('#entryBox:not(.hidden), #wordBox:not(.hidden), .modal:not(.hidden)')) return;
  e.preventDefault();
  cpPasted(e.clipboardData.getData('text/plain'),[...(e.clipboardData.files||[])].some(f=>/^image\//.test(f.type))||[...(e.clipboardData.items||[])].some(i=>/^image\//.test(i.type)));
});
/* ---------- end of paste ---------- */

/* ---------- commonplace: delete ---------- */
// To the Trash as it was; Undo and the Trash's Restore put it back (restoreEntry).
function deleteEntry(e){
  const first=(e.text.split('\n').find(l=>l.trim())||'').trim(),title=first.length>80?first.slice(0,80).replace(/\s+\S*$/,'')+'…':first;
  const tr=toTrash('entry',{title,entry:e});
  if(ENTRIES) ENTRIES.delete(e.id);entryTouched(e.id,null);DB.del('entry:'+e.id);renderEntries();movedToTrash(tr);
}
/* ---------- end of delete ---------- */

/* ================= vocabulary ================= */
// Words saved from the reader with the sentences they were found in (format: vocab.js). The toolbar's Word saves the
// selection and shows its card; the meaning, synonyms, antonyms and examples are looked up in the
// background (see enrich); saved places are underlined in the text
// (inlineHTML); the Notebook's Words tab lists them all. WORDS caches the account's words (id → word): loaded on
// first use, kept in step with every change made here, and reloaded each time the Notebook opens.
let WORDS=null,wordsDb=null,wordsLoad=null,wordsWait=false;
let WIDX=null; // the open book's saved places by block id: {book, map: {pid: [{s, e, id, term}]}}
function loadWords(fresh){
  if(wordsDb!==DB){wordsDb=DB;WORDS=null;wordsLoad=null;WIDX=null;}
  if(fresh) wordsLoad=null;
  if(!wordsLoad){const db=DB;wordsLoad=db.all('word:').catch(()=>[]).then(list=>{if(db===DB){WORDS=new Map(list.filter(w=>w&&w.id).map(w=>[w.id,w]));WIDX=null;}return WORDS;});}
  return wordsLoad;
}
// Saving a card (here and in Study's syRate) drops the pictures it may hold from before cards lost them; they're never
// shown, and stay stored until the card is next saved.
function putWord(w){delete w.pics;WORDS.set(w.id,w);WIDX=null;DB.put('word:'+w.id,w);}
function wordIndex(){
  if(WIDX&&WIDX.book===DOC.id) return WIDX.map;
  const map={};
  WORDS.forEach(w=>(w.examples||[]).forEach(x=>{if(x.bookId===DOC.id)(map[x.pid]=map[x.pid]||[]).push({s:x.ws,e:x.we,id:w.id,term:w.term});}));
  WIDX={book:DOC.id,map};return map;
}
// For inlineHTML: the saved places in block b of the open book, where the text still reads the word. None until the
// words have loaded; the blocks that have some are drawn again once they arrive.
function wordSpans(b){
  if(!DOC||!b.text) return [];
  if(!WORDS||wordsDb!==DB){
    if(!wordsWait){wordsWait=true;loadWords().then(()=>{wordsWait=false;if(DOC&&WORDS) rerender(Object.keys(wordIndex()));});}
    return [];
  }
  return (wordIndex()[b.id]||[]).filter(x=>x.e>x.s&&termKey(b.text.slice(x.s,x.e))===termKey(x.term));
}

// The toolbar's Word: a word or a phrase of up to 4 words inside one block, stretched to whole words and without the
// punctuation around it, is saved with the sentence around it. No highlight is made.
const WCH=/[\p{L}\p{M}\p{N}]/u;
async function saveWordFromSel(segs){
  const seg=segs.length===1?segs[0]:null,b=seg&&blockIndex[seg.pid],t=b?b.text:'',isW=i=>i>=0&&i<t.length&&WCH.test(t[i]);
  let ws=seg?seg.s:0,we=seg?seg.e:0;
  const join=i=>isW(i)&&!isJapanese(t[i]); // Japanese has no spaces: what was selected is the word
  while(join(ws-1)&&join(ws))ws--;
  while(join(we)&&join(we-1))we++;
  while(ws<we&&!isW(ws))ws++;
  while(we>ws&&!isW(we-1))we--;
  const raw=normTerm(t.slice(ws,we));
  if(!raw||raw.split(' ').length>4||raw.length>60){toast('Select a word or a short phrase');return;}
  const sel=getSelection(),rect=sel.rangeCount?sel.getRangeAt(0).getBoundingClientRect():null;
  sel.removeAllRanges();hideTool();
  const r=await saveWordAt(DOC,b,ws,we);if(!r) return; // signed out meanwhile
  if(!r.dup) rerender([b.id]);
  toast(r.dup?'Already in Words':'Saved to Words');
  openWordCard(r.w.id,r.ex,rect);
}
// Saves b.text[ws..we) of a book's block b as a word, with the sentence around it: a new word (no srs yet: new, and
// due), or one more example of a word already saved. Lower case, unless it's capitalised mid-sentence (likely a name).
// → {w, ex, dup}: dup when that place was saved before; null when signed out meanwhile.
async function saveWordAt(book,b,ws,we){
  const raw=normTerm(b.text.slice(ws,we));
  const ex=Object.assign(sentenceAround(b.text,ws,we),{bookId:book.id,pid:b.id,ws,we,title:book.title,at:Date.now()});
  const name=b.t!=='h'&&/^\p{Lu}/u.test(raw)&&/[\p{L}\p{N}]/u.test(ex.text.slice(0,ex.s));
  const term=name?raw:raw.toLowerCase(),id=wordId(term);
  await loadWords();if(!WORDS) return null;
  let w=WORDS.get(id);
  const dup=!!w&&(w.examples||[]).some(x=>x.bookId===ex.bookId&&x.pid===ex.pid&&x.ws===ex.ws);
  if(!w){w={id,term,def:'',pos:'',defSource:'',examples:[ex],added:ex.at};LOOKUP.delete(id);}
  else if(!dup) w.examples=[...(w.examples||[]),ex];
  if(!dup) putWord(w);
  return {w,ex,dup};
}

// A dictionary's JSON; soft: a 404 is null (nothing there). Throws when offline or the service fails.
async function getJSON(url,soft){const r=await fetch(url,{signal:AbortSignal.timeout?.(8000)});if(r.ok) return r.json();if(soft&&r.status===404) return null;throw new Error('HTTP '+r.status);}
// Meanings: Datamuse, then Datamuse on simple base forms ("ships" → "ship"), then Wiktionary.
// → {def, pos, defSource}; null when none of them has the word; undefined when offline or a service failed.
async function lookUp(term){
  if(navigator.onLine===false) return;
  try{
    for(const f of [term,...baseForms(term)]){const d=parseDatamuse(await getJSON(datamuseUrl(f)));if(d) return d;}
    return parseWiktionary(await getJSON(wiktionaryUrl(term),true));
  }catch(e){return;}
}
// One lookup per word and session: 'busy', 'done', 'none' (nothing found; tried again after a reload) or 'fail'
// (offline or a service failed; tried again the next time the word is shown). Saving never waits for it.
const LOOKUP=new Map();
function fillDef(w){
  const st=LOOKUP.get(w.id);if(isFact(w)||w.def||(st&&st!=='fail')) return;
  LOOKUP.set(w.id,'busy');
  lookUp(w.term).then(d=>{
    LOOKUP.set(w.id,d?'done':d===null?'none':'fail');
    const cur=WORDS&&WORDS.get(w.id);if(!cur) return;
    if(d&&!cur.def){cur.def=d.def;cur.pos=d.pos||cur.pos||'';cur.defSource=d.defSource;putWord(cur);}
    showDef(cur);
  });
  showDef(w);
}
const defPh=w=>({busy:'Looking up the meaning…',none:'No meaning found. Write your own.',fail:'Couldn’t look it up. Write your own.'})[LOOKUP.get(w.id)]||'Write the meaning';
const srcText=w=>w.def&&w.defSource?'from '+w.defSource:'';
// A meaning typed by hand is no longer the dictionary's; its line breaks stay (cleanText). → whether it changed.
function setDef(w,v){v=cleanText(v);if(v===(w.def||'')) return false;w.def=v;w.defSource='';putWord(w);return true;}
// A lookup's result, in the open card and the Words tab; a meaning already typed there stays.
function showDef(w){
  if(CARD&&CARD.id===w.id){
    const ta=$('#wbDef');if(!ta.value.trim()&&w.def) ta.value=w.def;
    ta.placeholder=defPh(w);$('#wbPos').textContent=w.pos||'';$('#wbSrc').textContent=srcText(w);growCard();
  }
  const c=document.querySelector(`#wdList .wcard[data-id="${w.id}"]`);if(!c) return;
  const d=c.querySelector('.w-def');if(!d.textContent.trim()&&w.def) d.textContent=w.def;
  d.dataset.ph=defPh(w);c.querySelector('.w-pos').textContent=w.pos||'';c.querySelector('.w-src').textContent=srcText(w);
}
const exampleHTML=x=>esc(x.text.slice(0,x.s))+'<b>'+esc(x.text.slice(x.s,x.e))+'</b>'+esc(x.text.slice(x.e));

/* synonyms, antonyms and the dictionary's examples (format: vocab.js) */
// A word's, looked up once per word and source: when it's saved, and for older words the first time they're shown
// without them. Datamuse gives the synonyms and antonyms, Wiktionary the examples (and synonyms and antonyms when
// Datamuse has none). w.tried keeps each source's query once it answered, found or not, so a miss isn't asked again; a
// failure (offline, a service down) is tried again the next time the word is shown. Two words look up at a time;
// saving never waits. Fact cards have none of these.
// the sources a word still needs
function needs(w){
  const q=isFact(w)?'':termKey(w.term),t=w.tried||{},none=k=>!(w[k]||[]).length,out=[];
  if(!q) return out;
  if((none('syn')||none('ant'))&&t.muse!==q) out.push('muse');
  if((none('dex')||none('syn')||none('ant'))&&t.wikt!==q) out.push('wikt');
  return out;
}
// Each source → what it found; null when it has nothing; undefined when it failed.
async function findNyms(q){try{const [syn,ant]=await Promise.all(['syn','ant'].map(async r=>parseDatamuseWords(await getJSON(datamuseRelUrl(q,r)),q)));return {syn,ant};}catch(e){return;}}
async function findWikt(q){try{return parseWikitext(await getJSON(wikitextUrl(q),true),q);}catch(e){return;}}
const BUSY=new Set();
async function enrich(id){
  let w=WORDS&&WORDS.get(id);const want=w?needs(w):[];
  if(!want.length||BUSY.has(id)||navigator.onLine===false) return;
  BUSY.add(id);
  const q=termKey(w.term),db=DB,has=s=>want.includes(s);
  const [nyms,wk]=await Promise.all([has('muse')&&findNyms(q),has('wikt')&&findWikt(q)]);
  BUSY.delete(id);
  w=db===DB&&WORDS&&WORDS.get(id);if(!w) return;
  const tried={...(w.tried||{})},none=k=>!(w[k]||[]).length;let changed=false;
  const got=(s,r)=>{if(!has(s)||r===undefined) return null;tried[s]=q;return r;}; // a failed source isn't marked tried
  const m=got('muse',nyms),x=got('wikt',wk);
  ['syn','ant'].forEach(k=>{const l=m&&m[k].length?m[k]:x?x[k]:[];if(none(k)&&l.length){w[k]=l;changed=true;}});
  if(x&&none('dex')&&x.dex.length){w.dex=x.dex;changed=true;}
  if(!changed&&JSON.stringify(tried)===JSON.stringify(w.tried||{})) return;
  w.tried=tried;putWord(w);showExtras(w);
}
const FILLQ=[];let filling=0;
function queueFill(w,first){
  if(w&&needs(w).length&&!BUSY.has(w.id)&&!FILLQ.includes(w.id)) first?FILLQ.unshift(w.id):FILLQ.push(w.id);
  while(filling<2&&FILLQ.length){filling++;enrich(FILLQ.shift()).catch(e=>console.warn('Lookup',e)).finally(()=>{filling--;queueFill();});}
}
// Synonyms or antonyms as "a, b", examples one a line (vocab.js). → whether they changed.
function setExtra(w,k,text){
  const v=k==='dex'?parseExamples(text,w.dex,w.term):parseList(text);
  if(JSON.stringify(v)===JSON.stringify(w[k]||[])) return false;
  w[k]=v;putWord(w);return true;
}
// A word's extras, in the word card and the Words tab: the dictionary's examples, synonyms and antonyms (edited in
// place like the meaning; hidden when empty), and Add for what's missing: a section to type in.
const XL={dex:'Examples',syn:'Synonyms',ant:'Antonyms'};
const markWord=x=>x.e>x.s&&x.e<=x.text.length?exampleHTML(x):esc(x.text);
function extraHTML(w,k){
  if(k==='add'){
    const miss=['dex','syn','ant'].filter(k=>!(w[k]||[]).length);
    return `<div class="w-add" data-x="add">${miss.length?'<span class="w-addl">Add</span>':''}${miss.map(k=>`<button class="w-addb" data-add="${k}">${k==='dex'?'Example':XL[k]}</button>`).join('')}</div>`;
  }
  const v=w[k]||[],val=k==='dex'?v.map(x=>markWord(x)+(x.cite?`<span class="wx-cite"> — ${esc(x.cite)}</span>`:'')).join('\n'):esc(v.join(', '));
  return `<section class="wx${v.length?'':' hidden'}" data-x="${k}"><h3 class="w-lbl">${XL[k]}</h3><p class="wx-f" data-k="${k}" contenteditable="plaintext-only" role="textbox" aria-label="${XL[k]} of ${esc(w.term)}"${k==='dex'?' aria-multiline="true" data-ph="One a line"':' data-ph="Separate them with commas"'}>${val}</p></section>`;
}
// Redraws a card's extras where it shows (the word card, the Words tab), except a field being edited; `only` some.
function showExtras(w,only){
  const box=CARD&&CARD.id===w.id?$('#wordBox'):null,c=document.querySelector(`#wdList .wcard[data-id="${CSS.escape(w.id)}"]`);
  [box,c].filter(Boolean).forEach(r=>r.querySelectorAll('[data-x]').forEach(el=>{
    const k=el.dataset.x,f=el.querySelector('.wx-f');
    if((only&&!only.includes(k))||(f&&(f.dataset.dirty||f===document.activeElement))) return;
    el.outerHTML=extraHTML(w,k);
  }));
  if(box){CARD.at=placeCard(box,CARD.at);growCard();} // grown: still inside the visible area
}
// Add: shows an empty section to type in.
function revealExtra(root,k){
  const s=root.querySelector(`[data-x="${k}"]`);if(!s) return;
  s.classList.remove('hidden');root.querySelector(`[data-add="${k}"]`)?.remove();
  if(root.id==='wordBox') CARD.at=placeCard(root,CARD.at);
  s.querySelector('.wx-f').focus();
}
// the clicks that both places share; → true when handled
function extrasClick(e,root){
  const add=e.target.closest('[data-add]');if(add){revealExtra(root,add.dataset.add);return true;}
  return false;
}
['#wordBox','#wdList'].forEach(s=>{
  const el=$(s);
  el.addEventListener('input',e=>{const f=e.target.closest&&e.target.closest('.wx-f');if(f) f.dataset.dirty='1';});
});

// The word card: term, part of speech, the meaning to edit, the dictionary's examples, synonyms and antonyms, and the
// sentence from your reading (the one at `at`, else the newest). Delete sits in its head, away from Save.
let CARD=null; // {id, at: where placeCard put it} while open
function openWordCard(id,at,rect){
  const w=WORDS&&WORDS.get(id);if(!w) return;
  const exs=w.examples||[],ex=(at&&exs.find(x=>x.bookId===at.bookId&&x.pid===at.pid&&x.ws===at.ws))||exs[exs.length-1];
  saveCards(); // the note box or another card open: saved first
  CARD={id};
  const box=$('#wordBox'),sheet=asSheet(box,$('#wbDef'));
  $('#wbTerm').textContent=w.term;$('#wbDel').setAttribute('aria-label',`Delete “${w.term}”`);
  $('#wbDef').value=w.def||'';$('#wbEx').innerHTML=ex?exampleHTML(ex):'';$('#wbRead').classList.toggle('hidden',!ex);
  box.querySelectorAll('[data-x]').forEach(el=>{el.outerHTML=extraHTML(w,el.dataset.x);});
  showDef(w);fillDef(w);
  box.classList.remove('hidden');box.style.maxHeight='';$('#wbMore').scrollTop=$('#wbBody').scrollTop=0;
  // a sheet on phones; elsewhere under the word, or above it near the bottom (docked without a word to go by)
  let to=null;
  if(!(sheet||!rect)){
    const bw=box.offsetWidth,bh=box.offsetHeight;let top=rect.bottom+12;if(top+bh>innerHeight-12) top=Math.max(70,rect.top-bh-12);
    to={x:rect.left+rect.width/2-bw/2,y:top};
  }
  CARD.at=placeCard(box,to);growCard();
  queueFill(w,true);
}
function closeWordCard(){$('#wordBox').classList.add('hidden');CARD=null;}
// The word card as a sheet: the meaning grows with its text up to the room between the head and the buttons, then
// scrolls inside itself (to its end only while you type there), and so do the other fields (--room); the middle
// scrolls so the field being edited stays in view at its caret. Run on opening, typing, focusing a field and whenever
// the visible area changes (end: whether the meaning follows its end; by default while the caret is there).
function growCard(end){
  const box=$('#wordBox'),body=$('#wbBody'),ta=$('#wbDef');if(!CARD||box.classList.contains('hidden')||!box.classList.contains('sheet')) return;
  const cs=getComputedStyle(body),st=body.scrollTop,f=document.activeElement;
  const room=Math.max(80,(parseFloat(getComputedStyle(box).maxHeight)||innerHeight)-(box.offsetHeight-body.clientHeight)-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom));
  box.style.setProperty('--room',room+'px');
  growTa(ta,room,f===ta&&(end??ta.selectionEnd===ta.value.length));body.scrollTop=st; // the field's moment at no height mustn't scroll the middle
  if(!f||!body.contains(f)) return;
  let r=f.getBoundingClientRect();const s=getSelection();
  if(f.isContentEditable&&s.rangeCount&&f.contains(s.focusNode)){const c=s.getRangeAt(0).cloneRange();c.collapse(false);r=c.getClientRects()[0]||r;}
  const b=body.getBoundingClientRect(),pad=8;
  if(r.bottom>b.bottom-pad) body.scrollTop+=r.bottom-b.bottom+pad;
  else if(r.top<b.top+pad) body.scrollTop-=b.top+pad-r.top;
}
$('#wordBox').addEventListener('input',()=>growCard());
$('#wordBox').addEventListener('focusin',()=>requestAnimationFrame(()=>growCard()));
// Delete: the word goes to the Trash, with what was typed into the card left out; Undo brings it back.
$('#wbDel').onclick=()=>{const id=CARD&&CARD.id;closeWordCard();if(id) deleteWord(id);};
// Dragging the card by its head moves it anywhere inside the visible area, until it closes. Not a sheet.
let wbDrag=null;
const wbHead=$('#wordBox .wb-head'),endWbDrag=()=>{wbDrag=null;$('#wordBox').classList.remove('drag');};
wbHead.addEventListener('pointerdown',e=>{
  if(!CARD||e.button||e.target.closest('button')||$('#wordBox').classList.contains('sheet')) return;
  const r=$('#wordBox').getBoundingClientRect();
  wbDrag={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top};
  wbHead.setPointerCapture(e.pointerId);$('#wordBox').classList.add('drag');e.preventDefault(); // the field keeps focus
});
wbHead.addEventListener('pointermove',e=>{if(wbDrag&&CARD&&e.pointerId===wbDrag.id) CARD.at=placeCard($('#wordBox'),{x:e.clientX-wbDrag.dx,y:e.clientY-wbDrag.dy});});
wbHead.addEventListener('pointerup',endWbDrag);wbHead.addEventListener('pointercancel',endWbDrag);
// Both cards follow the visible area: the keyboard opening or closing, iOS panning it (to the field, or as the page
// scrolls), a resize. A field showing its end with the caret there keeps showing it; one scrolled up to read stays put.
const showsEnd=ta=>ta.selectionEnd===ta.value.length&&ta.scrollTop+ta.clientHeight>=ta.scrollHeight-2;
function keepCardsInView(){
  const nb=$('#noteBox');
  if(!nb.classList.contains('hidden')){const end=NED.scrollTop+NED.clientHeight>=NED.scrollHeight-2;placeNote();if(end) NED.scrollTop=NED.scrollHeight;}
  if(CARD){const end=showsEnd($('#wbDef'));CARD.at=placeCard($('#wordBox'),CARD.at);growCard(end);}
}
window.visualViewport?.addEventListener('resize',keepCardsInView);window.visualViewport?.addEventListener('scroll',keepCardsInView);
addEventListener('resize',keepCardsInView);
$('#wbClose').onclick=closeWordCard;
// Save, a tap outside and Escape keep what was typed (Cancel drops it)
function saveWordCard(){
  const w=CARD&&WORDS&&WORDS.get(CARD.id);
  if(w){
    const d=setDef(w,$('#wbDef').value),x=[...document.querySelectorAll('#wordBox .wx-f')].filter(f=>setExtra(w,f.dataset.k,f.innerText)).length;
    if(d||x) toast(x?'Saved':'Meaning saved');
  }
  closeWordCard();
}
$('#wbSave').onclick=saveWordCard;
$('#wordBox').addEventListener('click',e=>{if(CARD) extrasClick(e,$('#wordBox'));});
document.addEventListener('keydown',e=>{if(e.key==='Escape') saveWordCard();});
// A tap outside the note box or the word card saves it, as Save does, once the tap has done what it does there (its
// click, or 0.4 s when a tap makes none): saving redraws the drawer and the passage, which would swallow a tap on
// another note's Edit note. Only a tap: a press that moves (scrolling, a drag) or that selects text doesn't count, nor
// one on the toast (its Undo) or the picture viewer.
let outTap=null,tapped=0; // tapped: the timer of a tap outside, until it's saved
function saveCards(){clearTimeout(tapped);tapped=0;saveNote();saveWordCard();saveEntry();}
const far=(e,o)=>Math.hypot(e.clientX-o.x,e.clientY-o.y)>8;
const inCards=n=>{const el=n&&(n.nodeType===1?n:n.parentElement);return !!el&&!!el.closest('#noteBox,#wordBox,#entryBox');};
document.addEventListener('pointerdown',e=>{outTap=(noteTarget||CARD||EN)&&!e.target.closest('#noteBox,#wordBox,#entryBox,#toast,#lightbox')?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;},true);
document.addEventListener('pointermove',e=>{if(outTap&&e.pointerId===outTap.id&&far(e,outTap)) outTap=null;},true);
document.addEventListener('pointercancel',()=>{outTap=null;},true);
document.addEventListener('pointerup',e=>{
  const o=outTap,s=getSelection();outTap=null;
  if(o&&e.pointerId===o.id&&!far(e,o)&&(s.isCollapsed||inCards(s.anchorNode))){clearTimeout(tapped);tapped=setTimeout(saveCards,400);}
},true);
// A finger that starts scrolling the page while a sheet's field has the focus drops the keyboard, as in Messages: the
// sheet stays open with its text, and a tap on the field brings the keyboard back. On an iPhone the visible area slides
// inside the page before the page moves, so a sheet pinned to the page sinks behind the keyboard (Save with it) until
// iOS reports the move; the keyboard gone, there is nothing to sink behind. A touch that starts inside a sheet (a long
// note scrolling in its field, the word card's body) is not the page's, and the app's own scrolling (keeping the caret
// in view, the visible area moving as the keyboard opens) makes no touchmove, so neither drops it.
let padTouch=null;
const sheetField=()=>{const a=document.activeElement;return a&&a.matches('textarea,input,[contenteditable]')&&a.closest('.sheet:not(.hidden)')?a:null;};
addEventListener('touchstart',e=>{const t=e.touches[0];
  padTouch=e.touches.length===1&&sheetField()&&!e.target.closest('#noteBox,#wordBox,#entryBox')?{x:t.clientX,y:t.clientY}:null;},{capture:true,passive:true});
addEventListener('touchmove',e=>{const t=e.touches[0],f=padTouch&&sheetField();
  if(f&&Math.hypot(t.clientX-padTouch.x,t.clientY-padTouch.y)>8){padTouch=null;f.blur();}},{capture:true,passive:true});
addEventListener('touchend',()=>{padTouch=null;},{capture:true,passive:true});addEventListener('touchcancel',()=>{padTouch=null;},{capture:true,passive:true});
addEventListener('click',()=>{if(tapped) saveCards();}); // on window, after the click's own handlers (opening a card saves too)
// Tapping a saved word in the text opens its card. Capture: a word inside a highlight opens its card, not the toolbar.
const wdTap=e=>{
  const u=e.target.closest('.wd');if(!u||!DOC||!getSelection().isCollapsed||e.target.closest('a')) return;
  e.stopPropagation();hideTool();
  const p=u.closest('[data-pid]');
  openWordCard(u.dataset.w,{bookId:DOC.id,pid:p&&p.dataset.pid,ws:+u.dataset.ws},u.getBoundingClientRect());
};
$('#col').addEventListener('click',wdTap,true);$('#pager').addEventListener('click',wdTap,true);

// The Notebook's Words tab: every word and fact card, newest first, with search, a book filter and Study. Chips pick
// All, Words, Facts or To sort (coral highlights waiting to become words or fact cards, see below).
let WD={run:0,f:'all',want:''}; // want: the book an address asks for, taken once the book list exists
const wordBook=x=>(META.find(m=>m.id===x.bookId)||x).title||'';
// Shows the cached words at once; fresh: reloads them too (other devices, a restored backup) and redraws only on a
// change, and not while a meaning is being edited.
const wordsSig=()=>JSON.stringify([...WORDS.values()].sort((a,b)=>a.id<b.id?-1:1),(k,v)=>k==='pics'?undefined:v); // pictures from before aren't shown
async function openWords(fresh){
  const run=++WD.run,ready=!!WORDS&&wordsDb===DB,shown=ready?wordsSig():null;
  if(ready) renderWords();
  else{$('#wdStats').innerHTML='';$('#wdProg').classList.add('hidden');$('#wdCtrl').classList.add('hidden');$('#wdList').innerHTML='<div class="empty">Gathering your words…</div>';}
  if(ready&&!fresh) return;
  await Promise.all([loadWords(fresh),fresh&&freshSettings()]); // the study log too: another device may have studied
  if(run!==WD.run||prefs.nbTab!=='wd'||!WORDS) return;
  if(wordsSig()!==shown&&!$('#wdList').contains(document.activeElement)) renderWords(); else wdProgress();
}
function renderWords(){
  const all=WORDS?[...WORDS.values()]:[];
  $('#wdStudy').classList.toggle('hidden',typeof openStudy!=='function'); // the Study screen defines openStudy
  // the book filter lists the books of what the chip shows
  const books=new Map(),add=(id,t)=>{if(!books.has(id)) books.set(id,t);};
  if(WD.f==='sort') (SORT.items||[]).forEach(it=>add(it.bookId,it.title));
  else all.forEach(w=>isFact(w)?add(w.bookId,wordBook(w)):(w.examples||[]).forEach(x=>add(x.bookId,wordBook(x))));
  const sel=$('#wdBook'),cur=sel.value||WD.want||'';
  sel.innerHTML='<option value="">All books</option>'+[...books].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,t])=>`<option value="${esc(id)}">${esc(t)}</option>`).join('');
  sel.value=books.has(cur)?cur:'';
  if(WD.f!=='sort'||SORT.items) WD.want=''; // an address's book waits for To sort's books
  wdChips();listWords();
}
// The chips, To sort with how many highlights wait (within the search and book filter). The controls show once there
// are words, fact cards or coral highlights.
const WD_CHIPS=[['all','All'],['words','Words'],['facts','Facts'],['sort','To sort']];
function wdChips(){
  wdProgress(); // To sort's Fact and Undo change the cards too
  const n=SORT.items?sortBase().filter(it=>!it.h.study).length:null;
  $('#wdCtrl').classList.toggle('hidden',!(WORDS&&WORDS.size)&&!(SORT.items&&SORT.items.length));
  chipsDraw($('#wdChips'),WD_CHIPS.map(([f,l])=>`<button class="chip" aria-pressed="${WD.f===f}" data-f="${f}">${l}${f==='sort'&&n!==null?` (${n})`:''}</button>`).join(''));
}
// The Progress panel at the top of the tab, over every card whatever the chips, search and book filter show: the
// counts line under the title, the figures (vocab.js progress(), which says what each counts), the streak, Study, and
// under "Reviews by day" the cards coming up in the next two weeks and the reviews of the last 30 days (the study log).
// Shown once there's a card.
function wdProgress(){
  const all=WORDS?[...WORDS.values()]:[],nf=all.filter(isFact).length,now=Date.now(),log=SETTINGS.studyLog,st=streak(log,now);
  $('#wpStreak').textContent=st?`${st>=LOG_DAYS?LOG_DAYS+'+ day':st+'-day'} streak`:'';
  $('#wdStats').innerHTML=all.length?[all.length>nf&&nbCount(all.length-nf,'word'),nf&&nbCount(nf,'fact')].filter(Boolean).join(' · '):'';
  $('#wdProg').classList.toggle('hidden',!all.length);
  if(!all.length) return;
  const p=progress(all,now,syNewToday(),STUDY_NEW);
  $('#wpFigs').innerHTML=[['due','Due today','Cards to review by midnight, overdue ones included'],['newLeft','New left',`New cards Study still takes today (${STUDY_NEW} a day)`],
    ['learning','Learning','Cards whose next review is under three weeks after the last'],['learned','Learned','Cards whose next review is three weeks or more after the last'],['total','Total','Every word and fact card']]
    .map(([k,label,tip])=>`<div class="wp-fig" data-k="${k}" title="${tip}"><dt>${label}</dt><dd>${p[k]}</dd></div>`).join('');
  const due=dueByDay(all,now,14);
  const done=reviewsByDay(log,now,30),sum=l=>l.reduce((a,b)=>a+b,0);
  $('#wpCharts').innerHTML=wpChart('Coming up',due,dayStart(now),0,'card',`${plural(sum(due),'card')} in 14 days`,'Nothing due in the next two weeks.')+
    wpChart('Reviewed',done,dayStart(now,-29),29,'review',`${plural(sum(done),'review')} in 30 days`,'No reviews in the last 30 days.');
}
// A bar per day, the first on the day starting at `from`, in one colour; today's bar (index `today`) carries its count.
// Hovering or tapping a bar reads its day and count beside the title, and each bar says it to screen readers.
function wpChart(title,vals,from,today,unit,sum,empty){
  const max=Math.max(0,...vals),n=vals.length,day=i=>dayStart(from,i);
  const name=i=>i===today?'Today':new Date(day(i)).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
  const end=i=>i===today?'Today':new Date(day(i)).toLocaleDateString(undefined,{month:'short',day:'numeric'});
  const bars=vals.map((v,i)=>{const tip=`${name(i)}: ${plural(v,unit)}`;
    return `<li data-tip="${esc(tip)}" style="--h:${max?(v/max*100).toFixed(1):0}%">${v?`<i>${i===today?`<em aria-hidden="true">${v}</em>`:''}</i>`:''}<span class="vh">${esc(tip)}</span></li>`;}).join('');
  return `<figure class="wp-chart"><figcaption class="wp-cap"><b>${title}</b><span class="wp-read" data-def="${esc(sum)}">${esc(sum)}</span></figcaption>`+
    (max?`<ol class="wp-bars" style="--n:${n}">${bars}</ol><div class="wp-axis" aria-hidden="true"><span>${end(0)}</span><span>${end(n-1)}</span></div>`:`<p class="wp-none">${empty}</p>`)+'</figure>';
}
// a bar under the pointer or a finger: its day and count beside the chart's title, until the mouse leaves the bars
function wpRead(ol,li){
  const r=ol.closest('.wp-chart').querySelector('.wp-read');
  ol.querySelectorAll('li.on').forEach(x=>x.classList.remove('on'));
  if(li) li.classList.add('on');
  r.textContent=li?li.dataset.tip:r.dataset.def;
}
$('#wpCharts').addEventListener('pointerover',e=>{const li=e.target.closest('.wp-bars li');if(li) wpRead(li.parentElement,li);});
$('#wpCharts').addEventListener('pointerout',e=>{const ol=e.target.closest('.wp-bars');if(ol&&e.pointerType==='mouse'&&!ol.contains(e.relatedTarget)) wpRead(ol,null);});
// The charts fold away: open at first on screens wider than a phone, then as last left (a tap on the summary).
$('#wpMore').open=prefs.wpOpen??matchMedia('(min-width:601px)').matches;
$('#wpMore>summary').addEventListener('click',()=>{prefs.wpOpen=!$('#wpMore').open;savePrefs();});
// A fact card in the list: its text with the blanked phrase marked, where it's from (opens the highlight), its note.
const factQ=f=>{const c=factCloze(f);return c?esc(c.before)+`<span class="f-gap">${esc(c.phrase)}</span>`+esc(c.after):esc(f.text||'');};
const factFrom=f=>[wordBook(f),f.section].filter(Boolean).join(' · ');
const factHTML=f=>`<article class="wcard fcard" data-id="${esc(f.id)}"><div class="w-head"><span class="f-tag">Fact</span><button class="w-del" data-a="del" aria-label="Delete this fact card">Delete</button></div>`+
  `<button class="w-ex" data-book="${esc(f.bookId)}" data-hl="${esc(f.hlId)}" data-pid="${esc(f.pid)}"><span class="w-q">${factQ(f)}</span><span class="w-bk">${esc(factFrom(f))}</span></button>`+
  (f.note?`<p class="f-note">${noteHTML(f.note)}</p>`:'')+'</article>';
// A word: its meaning, the dictionary's examples, synonyms and antonyms, then the sentences from your reading.
const wordHTML=w=>{
  const xs=w.examples||[];
  return `<article class="wcard" data-id="${esc(w.id)}"><div class="w-head"><h3 class="w-term">${esc(w.term)}</h3><span class="w-pos">${esc(w.pos||'')}</span><button class="w-del" data-a="del" aria-label="Delete “${esc(w.term)}”">Delete</button></div>`+
    `<p class="w-def" contenteditable="plaintext-only" role="textbox" aria-label="Meaning of ${esc(w.term)}" data-ph="${esc(defPh(w))}">${esc(w.def||'')}</p><p class="w-src">${esc(srcText(w))}</p>`+
    ['dex','syn','ant'].map(k=>extraHTML(w,k)).join('')+(xs.length?'<h3 class="w-lbl">From your reading</h3>':'')+
    xs.map(x=>`<button class="w-ex" data-book="${esc(x.bookId)}" data-pid="${esc(x.pid)}" data-ws="${x.ws}"><span class="w-q">${exampleHTML(x)}</span><span class="w-bk">${esc(wordBook(x))}</span></button>`).join('')+extraHTML(w,'add')+'</article>';
};
// Older words look up their synonyms, antonyms and examples once they're on screen (see enrich).
const wdSeen=typeof IntersectionObserver==='function'?new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting) return;wdSeen.unobserve(e.target);queueFill(WORDS&&WORDS.get(e.target.dataset.id));}),{rootMargin:'200px 0px'}):null;
function listWords(){
  wdSeen?.disconnect();
  if(WD.f==='sort') return listSort();
  const all=WORDS?[...WORDS.values()]:[],facts=WD.f==='facts',mine=all.filter(w=>WD.f==='all'||isFact(w)===facts);
  if(!mine.length){$('#wdList').innerHTML=facts?'<div class="empty">No fact cards yet.<br>Make them from your coral highlights in To sort.</div>':'<div class="empty">No words yet.<br>Select a word while reading and tap Word.</div>';return;}
  const terms=nbFold($('#wdQ').value).split(/\s+/).filter(Boolean),book=$('#wdBook').value;
  const list=mine.filter(w=>{
    const f=isFact(w);if(book&&!(f?w.bookId===book:(w.examples||[]).some(x=>x.bookId===book))) return false;
    const h=nbFold((f?[w.text,noteText(w.note),wordBook(w),w.section]:[w.term,w.def,...(w.syn||[]),...(w.ant||[]),...(w.examples||[]).map(x=>x.text)]).join(' '));return terms.every(t=>h.includes(t));
  }).sort((a,b)=>(b.added||0)-(a.added||0));
  $('#wdList').innerHTML=list.length?list.map(w=>isFact(w)?factHTML(w):wordHTML(w)).join(''):'<div class="empty">Nothing matches.</div>';
  $('#wdList').querySelectorAll('.wcard[data-id]').forEach(c=>wdSeen?.observe(c));
  list.forEach(fillDef);
}
// Deleting asks nothing: the whole word or fact card goes to the Trash, and Restore puts it back. A fact card's
// highlight stays sorted. From the Words tab, the word card and Study (w: Study's copy, when the words aren't loaded).
function deleteWord(id,w=WORDS&&WORDS.get(id)){
  if(!w) return;
  const tr=toTrash('word',{title:isFact(w)?wordBook(w):w.term,word:w});
  if(WORDS){WORDS.delete(id);WIDX=null;}DB.del('word:'+id);movedToTrash(tr);underline(w);
}
// The open book's blocks where a word was saved, drawn again: its underline goes with a delete and comes back with Undo.
function underline(w){if(DOC) rerender((w.examples||[]).filter(x=>x.bookId===DOC.id).map(x=>x.pid));}
// A word back from the Trash. Saved again meanwhile: its examples are merged in, and the newer copy keeps its meaning
// and flashcard schedule unless it has none, and its synonyms, antonyms and dictionary examples unless it lacks them.
// A fact card made again meanwhile is the newer one and stays.
async function restoreWord(w){
  await loadWords();
  const have=await DB.get('word:'+w.id);
  if(have&&isFact(w)) w=have;
  else if(have){
    const key=x=>[x.bookId,x.pid,x.ws].join('|'),seen=new Set((have.examples||[]).map(key)),now=Date.now();
    w={...(mergeExtras(have,w)||have),def:have.def||w.def||'',pos:have.def?have.pos:(w.pos||have.pos||''),defSource:have.def?have.defSource:(w.defSource||''),
      examples:[...(w.examples||[]).filter(x=>!seen.has(key(x))),...(have.examples||[])].sort((a,b)=>(a.at||0)-(b.at||0)),
      added:Math.min(have.added||now,w.added||now),srs:have.srs||w.srs};
  }
  putWord(w);
}
// An example's book, opened at the word: scrolled to the middle and flashed, like a highlight opened from the Notebook.
async function openAtWord(bookId,pid,ws,id){
  if(!META.some(m=>m.id===bookId)){toast('That book isn’t on your shelf any more');return;}
  await openBook(bookId);if(!DOC||DOC.id!==bookId) return;
  requestAnimationFrame(()=>{ // after openBook's own scroll to the reading position
    if(PGON) pgGo(pgIdx(pid));
    const at=PGON?'#pager':'#col',p=[...document.querySelectorAll(`${at} .hp[data-pid="${CSS.escape(pid)}"]`)].find(x=>!x.closest('.fn-card'));if(!p) return;
    const us=[...p.querySelectorAll(`.wd[data-w="${CSS.escape(id)}"][data-ws="${ws}"]`)];
    (us[0]||p).scrollIntoView({block:'center'});
    us.forEach(u=>{u.classList.remove('flash');void u.offsetWidth;u.classList.add('flash');});
  });
}
// A fact card's highlight, opened in its book (scrolled to and flashed); its first block when the highlight is gone.
async function openAtHl(bookId,hlId,pid){
  if(!META.some(m=>m.id===bookId)){toast('That book isn’t on your shelf any more');return;}
  await openBook(bookId,{hl:hlId});if(!DOC||DOC.id!==bookId||HL.some(h=>h.id===hlId)) return;
  requestAnimationFrame(()=>{if(PGON) pgGo(pgIdx(pid));const p=document.querySelector(`${PGON?'#pager':'#col'} .hp[data-pid="${CSS.escape(pid)}"]`);if(p) p.scrollIntoView({block:'center',inline:'nearest'});});
}
$('#wdQ').oninput=()=>{wdChips();listWords();};
$('#wdBook').onchange=()=>{WD.want='';wdChips();listWords();nbSync();};
$('#wdStudy').onclick=()=>{if(typeof openStudy==='function') openStudy();};
// leaving To sort ends its visit: what was sorted there can't be undone any more
$('#wdChips').onclick=e=>{const b=e.target.closest('[data-f]');if(!b||b.dataset.f===WD.f) return;if(WD.f==='sort') SORT=sortReset(SORT.items);WD.f=b.dataset.f;renderWords();nbSync();};
$('#wdList').addEventListener('click',e=>{
  const sc=e.target.closest('.scard');if(sc){sortClick(e,sc);return;}
  const st=e.target.closest('[data-st]');if(st){if(st.dataset.st==='skipped'){SORT.skipped=!SORT.skipped;listSort();}else if(st.dataset.st==='rest') sortRest();return;}
  const c=e.target.closest('.wcard');if(!c) return;
  if(e.target.closest('[data-a="del"]')){deleteWord(c.dataset.id);renderWords();return;}
  if(extrasClick(e,c)) return;
  const x=e.target.closest('.w-ex');if(!x||!getSelection().isCollapsed) return;
  if(x.dataset.hl) openAtHl(x.dataset.book,x.dataset.hl,x.dataset.pid); else openAtWord(x.dataset.book,x.dataset.pid,+x.dataset.ws,c.dataset.id);
});
// the meaning, synonyms, antonyms and examples, edited in place: leaving one saves it, and so does Enter, except in
// the examples (one a line); Shift+Enter starts a new line in the meaning
$('#wdList').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&e.target.matches('.w-def,.wx-f:not([data-k="dex"])')){e.preventDefault();e.target.blur();}});
$('#wdList').addEventListener('focusout',e=>{
  const f=e.target.closest('.w-def,.wx-f'),c=f&&f.closest('.wcard'),w=c&&WORDS&&WORDS.get(c.dataset.id);if(!w) return;
  if(f.matches('.w-def')){
    if(setDef(w,f.innerText)){f.textContent=w.def;f.dataset.ph=defPh(w);c.querySelector('.w-src').textContent='';toast('Meaning saved');}
    return;
  }
  const k=f.dataset.k;delete f.dataset.dirty;
  if(setExtra(w,k,f.innerText)) toast(XL[k]+' saved');
  showExtras(w,[k,'add']); // an emptied section hides; Add follows
});

/* To sort: coral highlights become words or fact cards */
// Every coral highlight on the shelf waits in To sort until it's sorted: h.study = {as: 'words' | 'fact' | 'skip', at},
// kept on the highlight in its book's state (a merged Kindle export keeps it: see mergeKindle). Tapping a word in it
// saves the word, as the reader's Word does, and sorts it as words; Fact makes it a fact card, with the phrase selected
// in it blanked out; Skip hides it until "Show skipped". Deleting the word or card later doesn't bring it back.
// SORT, for one visit to To sort:
//   items    the coral highlights, newest books first, then in reading order; null until the books have loaded
//   keep     highlights sorted as words during the visit: they stay listed, with their chosen words and Undo
//   taps     per highlight, the words tapped in it, for Undo: [{id, term, pid, ws}]
//   prev     per highlight, its h.study before the first tap, put back when every tap is undone
//   blank    per highlight, the phrase selected for its fact card: {s, e} in the item's text
//   skipped  whether skipped highlights are listed too
let SORT=sortReset();
function sortReset(items=null){return {items,keep:new Set(),taps:new Map(),prev:new Map(),blank:new Map(),skipped:false};}
// From the books the Notebook read: each coral highlight with its text (its blocks joined with a space) and its words,
// each word's place in the text (a, z) and in its block (k: which segment, s, e).
function sortLoaded(got){
  const added=id=>(META.find(m=>m.id===id)||{}).added||0;
  SORT.items=[...got].sort((a,b)=>added(b.id)-added(a.id)).flatMap(c=>c.sort);
  if($('#nbPanelWd').classList.contains('hidden')) return;
  if(WD.f==='sort') renderWords(); else wdChips();
}
function sortItems(doc,hl){
  const coral=hl.filter(h=>h.color==='coral'&&!h.img);if(!coral.length) return []; // a picture has no words to sort
  const blocks={},byId=new Map(coral.map(h=>[h.id,h]));
  doc.blocks.forEach(b=>{if(b.text!==undefined) blocks[b.id]=b;});(doc.notes||[]).forEach(n=>{blocks[n.id]={id:n.id,text:n.text};});
  return entriesFor(doc,coral).map(e=>{
    const h=byId.get(e.id),segs=h.segs.filter(g=>blocks[g.pid]).map(g=>({pid:g.pid,s:g.s,e:g.e,b:blocks[g.pid]}));
    let text='';const toks=[];
    segs.forEach((g,k)=>{if(k) text+=' ';const t=g.b.text.slice(g.s,g.e),o=text.length;wordsIn(t).forEach(w=>toks.push({a:o+w.s,z:o+w.e,k,s:g.s+w.s,e:g.s+w.e}));text+=t;});
    return {key:doc.id+'|'+h.id,bookId:doc.id,title:doc.title,section:e.section,h,segs,text,toks,hay:nbFold([text,noteText(h.note),doc.title,doc.author].join(' '))};
  });
}
// the highlights the search and book filter let through
function sortBase(){
  const terms=nbFold($('#wdQ').value).split(/\s+/).filter(Boolean),book=$('#wdBook').value;
  return (SORT.items||[]).filter(it=>(!book||it.bookId===book)&&terms.every(t=>it.hay.includes(t)));
}
// Where saved words sit in the books ("bookId|pid" → [[ws, we]]): a word saved there shows as chosen.
function wordPlaces(){const m=new Map();if(WORDS) WORDS.forEach(w=>(w.examples||[]).forEach(x=>{const k=x.bookId+'|'+x.pid;if(!m.has(k)) m.set(k,[]);m.get(k).push([x.ws,x.we]);}));return m;}
const chosenAt=(it,x,places)=>(places.get(it.bookId+'|'+it.segs[x.k].pid)||[]).some(([s,e])=>s<=x.s&&x.e<=e);
function listSort(){
  if(!SORT.items){$('#wdList').innerHTML='<div class="empty">Gathering your highlights…</div>';return;}
  const base=sortBase(),as=it=>it.h.study&&it.h.study.as,places=wordPlaces();
  const n=base.filter(it=>!as(it)).length,sk=base.filter(it=>as(it)==='skip').length;
  const list=base.filter(it=>!as(it)||SORT.keep.has(it.key)||(SORT.skipped&&as(it)==='skip'));
  const bar=list.length||sk||SORT.skipped?`<div class="st-bar">${list.length?'<p class="st-hint">Tap a word to save it. Select a phrase to blank it on the fact card.</p>':''}<span class="st-acts">${sk||SORT.skipped?`<button class="chip" data-st="skipped" aria-pressed="${SORT.skipped}">Show skipped (${sk})</button>`:''}${n?'<button class="btn ghost" data-st="rest">Make the rest facts</button>':''}</span></div>`:'';
  $('#wdList').innerHTML=bar+(list.length?list.map(it=>sortCardHTML(it,places)).join(''):
    `<div class="empty">${!SORT.items.length?'Nothing to sort.<br>Coral highlights wait here, Kindle’s red, pink and orange ones too.':!base.length?'Nothing matches.':'All sorted.'}</div>`);
}
// A highlight to sort: where it's from, its text with each word to tap (chosen ones marked, the blank boxed), its note,
// then Undo and Clear blank when they apply, Skip and Fact.
function sortCardHTML(it,places){
  const taps=SORT.taps.get(it.key)||[],b=SORT.blank.get(it.key),skipped=!!it.h.study&&it.h.study.as==='skip',t=it.text;
  let q='',at=0;
  it.toks.forEach((x,i)=>{
    q+=esc(t.slice(at,x.a))+(b&&x.a===b.s?'<span class="f-gap">':'')+`<span class="st-w${chosenAt(it,x,places)?' on':''}" data-t="${i}">${esc(t.slice(x.a,x.z))}</span>`+(b&&x.z===b.e?'</span>':'');
    at=x.z;
  });
  q+=esc(t.slice(at));
  const info=(taps.length?`<span>Saved: ${esc(taps.map(x=>x.term).join(', '))}</span><button class="sc-link" data-st="undo">Undo</button>`:'')+(b?'<button class="sc-link" data-st="clear">Clear blank</button>':'');
  return `<article class="wcard scard" data-k="${esc(it.key)}"><div class="sec"><b>${esc(it.title)}</b>${it.section?` · ${esc(it.section)}`:''}${skipped?' · Skipped':''}</div>`+
    `<p class="st-text">${q}</p>${it.h.note?`<p class="f-note">${noteHTML(it.h.note)}</p>`:''}`+
    `<div class="sc-foot"><span class="sc-info">${info}</span><span class="sc-acts">${taps.length||skipped?'':'<button class="btn ghost" data-st="skip">Skip</button>'}<button class="btn" data-st="fact">Fact</button></span></div></article>`;
}
function sortClick(e,card){
  const it=SORT.items&&SORT.items.find(x=>x.key===card.dataset.k),b=e.target.closest('[data-st]');if(!it) return;
  if(b){const a=b.dataset.st;if(a==='fact') sortFact(it);else if(a==='skip') sortSkip(it);else if(a==='undo') sortUndo(it);else if(a==='clear'){SORT.blank.delete(it.key);listSort();}return;}
  const w=e.target.closest('.st-w');if(w&&getSelection().isCollapsed) sortTap(it,+w.dataset.t);
}
// A tapped word is saved like the reader's Word (its sentence from its block, its meaning looked up) and sorts the
// highlight as words; tapping it again, or Undo, takes it back.
async function sortTap(it,i){
  const x=it.toks[i],g=it.segs[x.k],mine=(SORT.taps.get(it.key)||[]).find(y=>y.pid===g.pid&&y.ws===x.s);
  if(mine) return sortUndo(it,mine);
  await loadWords();if(!WORDS) return;
  if(chosenAt(it,x,wordPlaces())){toast('Already in Words');return;}
  const r=await saveWordAt({id:it.bookId,title:it.title},g.b,x.s,x.e);if(!r) return;
  if(r.dup){toast('Already in Words');return;}
  fillDef(r.w);queueFill(r.w,true);
  const taps=SORT.taps.get(it.key)||[];
  if(!taps.length) SORT.prev.set(it.key,it.h.study||null);
  SORT.taps.set(it.key,[...taps,{id:r.w.id,term:r.w.term,pid:g.pid,ws:x.s}]);SORT.keep.add(it.key);
  if(!it.h.study||it.h.study.as!=='words') setStudy(it,{as:'words',at:Date.now()});
  toast('Saved to Words');listSort();wdChips();
}
// Takes back a tapped word (the last one by default): its example goes, and the word with it when that was its only one.
// With no tapped word left, the highlight is as it was before.
function sortUndo(it,tap){
  const taps=SORT.taps.get(it.key)||[];tap=tap||taps[taps.length-1];if(!tap) return;
  const w=WORDS&&WORDS.get(tap.id);
  if(w){
    const rest=(w.examples||[]).filter(x=>!(x.bookId===it.bookId&&x.pid===tap.pid&&x.ws===tap.ws));
    if(rest.length){w.examples=rest;putWord(w);} else {WORDS.delete(w.id);WIDX=null;DB.del('word:'+w.id);}
  }
  const left=taps.filter(y=>y!==tap);SORT.taps.set(it.key,left);
  if(!left.length){setStudy(it,SORT.prev.get(it.key)||null);SORT.prev.delete(it.key);}
  toast('Undone');listSort();wdChips();
}
async function sortFact(it){
  await loadWords();if(!WORDS) return;
  makeFact(it,SORT.blank.get(it.key));setStudy(it,{as:'fact',at:Date.now()});
  ['keep','taps','prev','blank'].forEach(k=>SORT[k].delete(it.key));
  toast('Made a fact card');listSort();wdChips();
}
function sortSkip(it){setStudy(it,{as:'skip',at:Date.now()});SORT.keep.delete(it.key);toast('Skipped');listSort();wdChips();}
// "Make the rest facts": every highlight listed and not sorted yet becomes a fact card (with its blank, if one was
// selected), in list order. It deletes nothing, so a plain question is enough.
async function sortRest(){
  const rest=sortBase().filter(it=>!it.h.study),n=rest.length;if(!n) return;
  if(!await confirmTyped(`Make ${n===1?'1 highlight a fact card':`${n} highlights fact cards`}?`,'Each one becomes a card to study. Nothing is deleted.','Make fact cards',true)) return;
  await loadWords();if(!WORDS) return;
  const at=Date.now(),v={as:'fact',at},by=new Map();
  rest.forEach((it,i)=>{
    makeFact(it,SORT.blank.get(it.key),at+i);it.h.study=v;SORT.blank.delete(it.key);
    if(!by.has(it.bookId)) by.set(it.bookId,new Set());by.get(it.bookId).add(it.h.id);
  });
  by.forEach((ids,id)=>editState(id,hl=>hl.forEach(h=>{if(ids.has(h.id)) h.study=v;}))); // one write per book: all its changed highlights go in one markBatch
  toast(`Made ${plural(n,'fact card')}`);listSort();wdChips();
}
// A highlight's fact card (format: vocab.js). Made again, it keeps its schedule.
function makeFact(it,blank,at=Date.now()){
  const id=factId(it.bookId,it.h.id),have=WORDS.get(id),g=it.segs[0]||{};
  putWord({...have,id,kind:'fact',text:it.text,blank:blank||null,note:it.h.note||'',bookId:it.bookId,hlId:it.h.id,pid:g.pid,ws:g.s,we:g.e,title:it.title,section:it.section||'',added:(have&&have.added)||at});
}
// Sorts a highlight (v: {as, at}, or null for not sorted): the list shows it at once, its book's state follows.
function setStudy(it,v){
  if(v) it.h.study=v; else delete it.h.study;
  editState(it.bookId,hl=>{const h=hl.find(x=>x.id===it.h.id);if(!h) return;if(v) h.study=v; else delete h.study;});
}
// Changes a book's highlights in its stored state: one change at a time per book, each made to the latest copy, so none
// is lost to another device or a merged Kindle export. The open book's highlights change in place.
const EDITS=new Map();
function editState(id,fn){
  const db=DB,p=(EDITS.get(id)||Promise.resolve()).then(async()=>{
    if(DOC&&DOC.id===id){fn(HL);commit();return;}
    const st=await db.get('state:'+id);if(!st||db!==DB) return;
    const before=marksSnap(st);
    fn(st.hl=st.hl||[]);await pushMarks(id,st,before); // only the highlights that changed are written
  }).catch(e=>console.warn('Sorting',e));
  EDITS.set(id,p);return p;
}
// A phrase selected in a highlight's text becomes the blank on its fact card, stretched to whole words: with a mouse
// once the button is let go, otherwise (touch, keyboard) once the selection has settled. Never while a mouse button is
// down: a settle timer left from before the drag would take half the phrase and end the drag.
let stMouse=false;
function sortSelect(){
  if(stMouse||WD.f!=='sort'||$('#notebook').classList.contains('hidden')) return;
  const sel=getSelection();if(sel.isCollapsed||!sel.rangeCount) return;
  const r=sel.getRangeAt(0),el=n=>{const e=n.nodeType===1?n:n.parentElement;return e&&e.closest('#wdList .st-text');},tx=el(r.startContainer);
  if(!tx||tx!==el(r.endContainer)) return;
  const it=SORT.items&&SORT.items.find(x=>x.key===tx.closest('.scard').dataset.k);if(!it) return;
  const at=(n,o)=>{const q=document.createRange();q.setStart(tx,0);q.setEnd(n,o);return q.toString().length;};
  const b=snapWords(it.text,at(r.startContainer,r.startOffset),at(r.endContainer,r.endOffset));
  sel.removeAllRanges();if(!b) return;
  SORT.blank.set(it.key,b);listSort();
}
$('#wdList').addEventListener('pointerdown',e=>{stMouse=e.pointerType==='mouse';});
document.addEventListener('pointerup',()=>{if(stMouse){stMouse=false;setTimeout(sortSelect);}});
document.addEventListener('selectionchange',()=>{clearTimeout(sortSelect.t);if(!stMouse&&WD.f==='sort') sortSelect.t=setTimeout(sortSelect,600);});

/* ================= settings, backup ================= */
function setErr(m){const e=$('#setErr');e.textContent=m;e.classList.toggle('hidden',!m);}
function openSettings(){
  const cloud=!!(DB&&DB.kind==='cloud'),u=cloud&&fb&&fb.auth.currentUser;
  $('#acct').textContent=cloud?`Signed in as ${(u&&u.email)||'your Google account'}`:'On this device only';
  $('#acctV').textContent=cloud?(u&&u.email)||'Signed in':'On this device only';
  document.querySelectorAll('#setM details').forEach(d=>{d.open=false;});$('.set-body').scrollTop=0;dlWhole=false;
  $('#acctLocal').classList.toggle('hidden',cloud);
  $('#signOut').classList.toggle('hidden',!cloud);$('#signIn').classList.toggle('hidden',cloud||!fb);
  $('#sWorker').value=SETTINGS.workerUrl||'';$('#sWorker').placeholder=WORKER_URL||'https://own-shelf-fetch.example.workers.dev';$('#sWorker').disabled=!cloud;
  $('#workerV').textContent=!cloud?'Needs sign-in':SETTINGS.workerUrl?'Your own':WORKER_URL?'Built in':'Not set';
  $('#meanV').innerHTML=BY_MEANING.map(c=>`<i style="background:var(--${c}S)"></i>`).join('');
  $('#sMeanings').innerHTML=BY_MEANING.map(c=>`<label class="cm"><i style="background:var(--${c}S)" title="${COLORNAME(c)}"></i><input class="f" data-c="${c}" value="${esc(meaning(c))}" placeholder="${esc(MEANINGS[c])}" maxlength="40" autocomplete="off" aria-label="What ${COLORNAME(c)} highlights mean"></label>`).join('');
  renderBookplates();bkLast();
  $('#sCloud').classList.toggle('hidden',!cloud);if(cloud) cloudSize();
  $('#sDevice').classList.toggle('hidden',!cloud); // in local mode this device's IndexedDB is the library: never offered
  $('#sDevInfo').textContent='';$('#dvList').innerHTML='';if(cloud) dlRender();
  $('#trashN').textContent='Trash';DB.all('trash:').then(l=>{$('#trashN').textContent=trashLabel(l.length);},()=>{});
  // no answer at the start (too slow, or a forced reload, which no worker serves): ask the installed worker now
  if(!APPV&&navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(r=>swVersion(r&&r.active)).then(v=>{if(v&&!APPV){APPV=v;showVersion();}},()=>{});
  $('#setErr').classList.add('hidden');openModal('#setM');
}
$('#setBtn').onclick=openSettings;
// One section is open at a time (the details share a name). Where a longer one above it closed, the one just opened could be left
// above the top of the dialog: bring its row back.
document.querySelectorAll('#setM .st').forEach(d=>d.addEventListener('toggle',()=>{
  if(!d.open) return;
  document.querySelectorAll('#setM .st[open]').forEach(o=>{if(o!==d) o.open=false;}); // where a shared name does nothing (Safari before 17.2)
  const g=$('.set-body'),top=d.getBoundingClientRect().top-g.getBoundingClientRect().top;
  if(top<0||top>g.clientHeight*.55) g.scrollTop+=top-12;
}));
// Account space: cloudEstimate (downloads.js) from counts the server makes and the sizes of books on this device. Kept a
// day on this device (localStorage cloudSize); a restore clears it. Costs some 16 reads: six counts and ten headers.
let czT=0;
function czShow(c,note){
  const e=c&&c.size,over=!!e&&e.total>CLOUD_FREE,size=e&&`About ${mb(e.total)}`,t=e&&size+(over?', over 1 GB':' of 1 GB');
  $('#czV').textContent=t?t.replace('About ',''):note||'';$('#sCloud').classList.toggle('over',over);
  $('#czBar').classList.toggle('hidden',!e);if(e) $('#czBar').firstChild.style.width=Math.min(100,e.total/CLOUD_FREE*100)+'%';
  $('#czTxt').textContent=[t&&`${size}${over?', over the free 1 GB':' of 1 GB used'}: books ${mb(e.books)}${e.moments?`, anime moments ${mb(e.moments)}`:''}${e.other?`, the rest ${mb(e.other)}`:''}. Checked ${ago(Date.now()-c.at)}.`,note].filter(Boolean).join(' ');
}
async function cloudSize(force){
  const db=DB,had=ls.get('cloudSize',null),old=had&&had.uid===db.uid?had:null,my=++czT,live=()=>my===czT&&db===DB;
  czShow(old,old?'':'Checking…');
  if(old&&!force&&Date.now()-old.at<DAY) return;
  if(navigator.onLine===false){czShow(old,'Connect to check.');return;}
  $('#czGo').disabled=true;if(old) czShow(old,'Checking…');
  try{
    const [counts,trash,here]=await Promise.all([db.counts(),db.all('trash:').catch(()=>[]),DL.list()]);
    const byId=new Map(META.map(m=>[m.id,m])),books=[...META,...trash.filter(e=>e.kind==='book'&&e.meta&&!byId.has(e.bookId)).map(e=>e.meta)];
    const known=here.filter(r=>byId.has(r.id)&&r.bytes>0).map(r=>({id:r.id,bytes:r.bytes,words:byId.get(r.id).words||0}));
    const pages=known.filter(r=>!r.words&&!byId.get(r.id).slim).slice(0,10); // kept pages fill less of a piece
    await Promise.all(pages.map(async r=>{const h=await db.header(r.id);r.chunks=(h&&h.nChunks)||0;}));
    if(!live()) return;
    const c={uid:db.uid,at:Date.now(),size:cloudEstimate(counts,books,[...known.filter(r=>r.words),...pages],plates().reduce((a,p)=>a+p.src.length,0))};
    ls.set('cloudSize',c);czShow(c);
  }catch(err){console.warn('Space in the account',err);if(live()) czShow(old,'Couldn’t check. Try again.');}
  finally{if(my===czT) $('#czGo').disabled=false;}
}
$('#czGo').onclick=()=>cloudSize(true);
// Space on this device (signed in only): the browser's figure for the whole site, and what it is made of (deviceParts, downloads.js).
const mb=n=>n<1048576?`${Math.max(1,Math.round(n/1024))} KB`:n<1073741824?`${(n/1048576).toFixed(n<1.05e7?1:0)} MB`:`${(n/1073741824).toFixed(1)} GB`;
// The app's own files: read once a visit, one at a time, when the section is opened
let appSize=null;
const appBytes=()=>appSize||(appSize=(async()=>{let n=0;
  for(const k of await caches.keys()) if(k.startsWith('own-shelf-')){const c=await caches.open(k);for(const r of await c.keys()){const f=await c.match(r);if(f) n+=(await f.blob()).size;}}
  return n;})().catch(()=>{appSize=null;return 0;}));
let dvT=0;
async function deviceInfo(){
  const my=++dvT,db=DB,open=$('#sDevice').open;let usage=null;
  try{const e=await navigator.storage.estimate();if(e&&e.usage>0) usage=e.usage;}catch(err){}
  const downloads=totalBytes(DL?await DL.list():[]),app=open?await appBytes():0;
  if(my!==dvT||db!==DB) return;
  const d=deviceParts({usage,downloads,app});
  dlValue($('#dlQ').classList.contains('hidden')?null:$('#dlV').textContent,d.told?mb(d.total):downloads?`${mb(downloads)} downloaded`:'');
  $('#sDevInfo').textContent=d.told?`This device holds about ${mb(d.total)}, as estimated by the browser.`:'This browser doesn’t say how much space is used in all.';
  if(open) $('#dvList').innerHTML=[['Downloaded chapters and books',downloads?mb(downloads):'None'],['The app itself, so it opens offline',app?mb(app):''],['Library, anime pictures and search',d.rest?mb(d.rest):'']]
    .filter(r=>r[1]).map(r=>`<li class="dl-row"><span>${r[0]}</span><b>${r[1]}</b></li>`).join('');
}
$('#sDevice').addEventListener('toggle',()=>{if($('#sDevice').open&&DB&&DB.kind==='cloud') deviceInfo();});
/* ----- Space on this device: the books of pages this device keeps (downloads.js); signed in only ----- */
// Taken off this device: chapters the account says are finished and this device has not opened for the chosen days. Only the
// app's own store is touched, never the account. At most once an hour (`force`: the choice just changed).
let dlBusy=false;
const mbOne=n=>(n/1048576).toFixed(1)+' MB';
async function dlSweep(force){
  if(dlBusy||!DL||!DB||DB.kind!=='cloud'||!META.length) return;
  const now=Date.now();
  if(!force&&!sweepDue(ls.get('dlSweep',0),now)) return;
  dlBusy=true;
  try{
    ls.set('dlSweep',now);
    const ids=expiredIds(await DL.list(),META,dlDaysOf(prefs),now);
    for(const id of ids) await DL.del(id);
    if(ids.length&&!$('#setM').classList.contains('hidden')) dlRender();
  }catch(e){console.warn('Downloads cleanup',e);}
  finally{dlBusy=false;}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible') dlSweep();});
// The list: the newest DL_ROWS, until Show all (a long list pushed the rest of Settings off the screen)
const DL_ROWS=6;let dlWhole=false;
$('#dlAll').onclick=()=>{dlWhole=true;dlRender();};
async function dlRender(){
  dlqShow();
  const days=dlDaysOf(prefs);
  $('#dlDays').innerHTML=DL_CHOICES.map(c=>`<button type="button" data-d="${c.days}" aria-pressed="${c.days===days}">${c.label}</button>`).join('');
  const list=DL?await DL.list():[];
  if(!DL||$('#setM').classList.contains('hidden')) return;
  const now=Date.now(),metaOf=id=>META.find(x=>x.id===id),rows=groupDownloads(list,id=>{const m=metaOf(id);return m?shelfOf(m):'';},sh=>shelfName(sh));
  const cut=!dlWhole&&rows.length>DL_ROWS+2;
  $('#dlAll').classList.toggle('hidden',!cut);$('#dlAll').textContent=`Show all ${rows.length}`;
  $('#dlList').innerHTML=(cut?rows.slice(0,DL_ROWS):rows).map(r=>{
    if(r.kind==='shelf') return `<li class="dl-row" data-shelf="${esc(r.shelf)}"><div class="dl-t"><b>${esc(r.name)}</b><small>${plural(r.n,'book')} · ${mbOne(r.bytes)}</small></div><button type="button" class="btn ghost dl-rm" aria-label="Remove ${esc(r.name)} from this device">Remove</button></li>`;
    const m=metaOf(r.id),t=(m&&m.title)||r.title||'Untitled';
    return `<li class="dl-row" data-id="${esc(r.id)}"><div class="dl-t"><b>${esc(t)}</b><small>${mbOne(r.bytes||0)} · last read ${esc(agoLabel(r.opened,now))}</small></div><button type="button" class="btn ghost dl-rm" aria-label="Remove ${esc(t)} from this device">Remove</button></li>`;}).join('');
  $('#dlLast').textContent=lastChapterLine(prefs.lastCh);
  $('#dlClear').classList.toggle('hidden',!list.length);deviceInfo();
  $('#dlTotal').textContent=list.length?`${plural(list.length,'chapter')} on this device · ${mbOne(totalBytes(list))}`:'No chapters are saved on this device.';
}
$('#dlDays').onclick=e=>{const b=e.target.closest('button');if(!b) return;prefs.dlDays=+b.dataset.d;savePrefs();dlRender();dlSweep(true);};
$('#dlList').onclick=async e=>{
  const b=e.target.closest('.dl-rm');if(!b||!DL) return;
  b.disabled=true;const row=b.closest('.dl-row');
  if(row.dataset.shelf){const sh=row.dataset.shelf,have=await dlHave(),ids=shelfBooks(sh).map(x=>x.id).filter(x=>have.has(x));for(const x of ids) await DL.del(x);dlHandle(sh);}
  else await DL.del(row.dataset.id);
  dlRender();toast('Removed from this device');
};
// Every chapter in the app's own store. Highlights, places and unsent changes are not in it (they are in Firestore's), so this can't lose one.
$('#dlClear').onclick=async e=>{
  const b=e.currentTarget,db=DB,dl=DL;if(!dl||db.kind!=='cloud') return;
  $('#setErr').classList.add('hidden');
  const list=await dl.list();
  if(!await confirmTyped(`Remove ${plural(list.length,'chapter')} from this device?`,`Frees about ${mb(totalBytes(list))}. They stay in your account with their highlights, notes and place, and download again when you open them, which needs a connection.`,'Remove',true)||db!==DB) return;
  b.disabled=true;
  if(!$('#dlQ').classList.contains('hidden')) $('#dlQStop').click(); // or the queue would bring them back
  for(const r of await dl.list()){await dl.del(r.id);const m=META.find(x=>x.id===r.id);if(m&&shelfOf(m)) dlHandle(shelfOf(m));}
  b.disabled=false;
  if((await dl.list()).length) setErr(DEV_WHY.error);else toast('Removed from this device');
  dlRender();
};
// What the app stored along the way and no longer needs: files of this site outside the installed version (old paintings, say). The
// version's own files and the libraries and fonts it needs offline stay.
const dropOldFiles=async()=>{const c=await caches.open('own-shelf-ext');for(const r of await c.keys()) if(new URL(r.url).origin===location.origin) await c.delete(r);};
const DEV_WHY={
  offline:'You’re offline. Connect first: changes not yet synced must reach your account before this device is cleared.',
  pending:'Some changes haven’t synced to your account yet, so nothing was removed. Check your connection and try again. If it goes on, Firebase’s free limit for today may be used up: try tomorrow.',
  server:'Your account didn’t answer, so nothing was removed: the shelf couldn’t load again without it. Firebase’s free limit for today may be used up. Try again later.',
  tabs:'Another own-shelf tab or window is open. Close the others, then reload this page and try again.',
  error:'Couldn’t remove everything. Reload this page and try again.'
};
$('#devClear').onclick=async e=>{
  const b=e.currentTarget;
  if(b.dataset.reload){location.reload();return;}
  if(!DB||DB.kind!=='cloud'||!fb) return;
  $('#setErr').classList.add('hidden');
  if(navigator.onLine===false){setErr(DEV_WHY.offline);return;}
  if(!await confirmTyped('Clear this device’s copy?','Nothing is deleted from your account. Changes not yet synced are sent first. The shelf and the books you open then download again.','Clear',true)) return;
  const label=b.textContent;b.disabled=true;b.textContent='Clearing…';
  try{
    if(DOC){keepPos();await saveState(true);}
    syFlush();
    const r=await clearDeviceCopy({db:fb.db,F:fb.F,flush:()=>DB.flush(),online:()=>navigator.onLine!==false,reach:()=>DB.counts(),
      after:async()=>{await dropOldFiles().catch(()=>{});await clearDownloads();dlDirty();const d=await lixDb();if(d) d.close();LIX.p=null;await new Promise(res=>{const q=indexedDB.deleteDatabase('own-shelf-libix');q.onsuccess=q.onerror=q.onblocked=()=>res();});}});
    if(r.ok){location.reload();return;}
    setErr(DEV_WHY[r.why]||DEV_WHY.error);
    if(r.dead){b.textContent='Reload';b.dataset.reload='1';} // Firestore was shut down for the attempt: this page can't write until it reloads
    else b.textContent=label;
  }catch(err){console.error(err);setErr(DEV_WHY.error);b.textContent=label;}
  finally{b.disabled=false;}
};
$('#sSave').onclick=async()=>{
  const v=$('#sWorker').value.trim();
  if(v&&!/^(https:\/\/[^\s/]+|http:\/\/localhost[:/])/i.test(v)){setErr('The helper URL should start with https://');return;}
  // colour meanings: only the renamed ones are kept; a blank field goes back to the default
  const mn={};document.querySelectorAll('#sMeanings [data-c]').forEach(i=>{const c=i.dataset.c,m=i.value.trim().replace(/\s+/g,' ');if(m&&m!==MEANINGS[c]) mn[c]=m;});
  const old=SETTINGS.meanings||{},renamed=BY_MEANING.some(c=>(mn[c]||'')!==(old[c]||''));
  if(DB&&(v!==(SETTINGS.workerUrl||'')||renamed)){SETTINGS={...SETTINGS,workerUrl:v,meanings:mn};await DB.put('settings:app',SETTINGS);toast('Settings saved');}
  closeModal('#setM');
};
// Backing up: backupParts (store.js) reads one book at a time and hands over a file each time one is full, so a big library
// never sits in memory at once. A library that fits in one file is saved as before. Of several, the first is saved by itself
// and each later one by a tap on the same button: a phone's browser may ignore a download that no tap asked for, and the next
// file is only built once this one is handed over. #bkLine says how far it is; #bkLast when the last whole backup was made
// (settings:app's lastBackup, {at, books, files, missing?}, so every device shows it).
const BK={busy:false,save:null};
const BK_MAX=matchMedia('(pointer:coarse)').matches?100*1048576:400*1048576; // a phone or tablet has less memory
function bkShow(txt,frac){
  $('#bkLine').classList.toggle('hidden',!txt);$('#bkTxt').textContent=txt;
  const bar=$('#bkBar');bar.classList.toggle('hidden',frac==null);if(frac!=null) bar.firstChild.style.width=Math.round(frac*100)+'%';
}
function bkLast(){
  const l=SETTINGS.lastBackup;
  $('#bkLast').textContent=l&&l.at?`Last backup: ${fmtDay(l.at)}, ${plural(l.books,'book')}${l.files>1?` in ${l.files} files`:''}${l.missing?`, ${l.missing} left out`:''}.`:'No backup recorded yet.';
}
const someTitles=l=>l.slice(0,3).map(t=>clip(t)).join(', ')+(l.length>3?` and ${l.length-3} more`:'');
$('#backupBtn').onclick=e=>backUp(e.currentTarget,META,{show:bkShow,err:setErr,away:()=>$('#setM').classList.contains('hidden')?'in Settings':'',whole:true});
// metas: the whole shelf, or the chapters about to lose their pages (openSlim). b: the button that also saves the files after the first. ui: show(text, share) and
// err(text) for its line and its errors, away(): where the button is when its dialog is closed, else ''; whole: it counts as the last backup; name: part of the files' name. → { books, files, missing } or null
async function backUp(b,metas,ui){
  if(BK.save){if(BK.by===b) BK.save();else ui.err('Another backup is waiting for you to save its next file.');return null;} // the next file is ready: this tap saves it
  if(BK.busy){if(BK.by!==b) ui.err('Another backup is still running.');return null;}
  const label=b.textContent,db=DB,res={},day=new Date().toISOString().slice(0,10);
  let drop=()=>{},files=0,t=0,ok=null;
  BK.busy=true;BK.by=b;b.disabled=true;b.textContent='Backing up…';ui.err('');
  try{
    await db.flush();
    for await(const p of backupParts(db,metas,{shelves:shelves(),studyLog:SETTINGS.studyLog,bookplates:validPlates(plates()),max:ls.get('backupMax',BK_MAX),res,onProgress:async({i,n,title})=>{
      ui.show(`Backing up ${i+1} of ${n} · ${clip(title||'Untitled')}`,(i+1)/n);
      if(performance.now()-t>120){t=performance.now();await rsPaint();}
    }})){
      const one=p.last&&p.n===1,save=()=>{drop();drop=download(`own-shelf-backup-${ui.name?ui.name+'-':''}${day}${one?'':`-part-${p.n}${p.last?'-last':''}`}.json`,p.blob,'application/json',true);files++;};
      if(p.n===1) save();
      else{
        ui.show(`File ${p.n}${p.last?', the last one,':''} is ready (${mb(p.blob.size)}). Tap Save file ${p.n}.`,null);
        b.textContent=`Save file ${p.n}`;b.disabled=false;
        if(ui.away()) toast(`Backup file ${p.n} is ready to save ${ui.away()}`);
        await new Promise(go=>{BK.save=()=>{BK.save=null;save();go();};});
        b.disabled=true;b.textContent='Backing up…';
      }
    }
    const out=res.missing.length;
    ok={books:res.books,files,missing:out};
    if(ui.whole&&db===DB){SETTINGS={...SETTINGS,lastBackup:{at:Date.now(),books:res.books,files,...(out?{missing:out}:{})}};DB.put('settings:app',SETTINGS);bkLast();}
    toast(`Backed up ${plural(res.books,'book')}${files>1?` in ${files} files`:''}`);
    const why=[out&&`${plural(out,'book')} couldn’t be read and ${out===1?'is':'are'} not in the backup: ${someTitles(res.missing)}.`,res.noMarks.length&&`The highlights of ${plural(res.noMarks.length,'book')} couldn’t be read and are not in the backup: ${someTitles(res.noMarks)}.`,res.noPics.length&&`Pictures added to ${plural(res.noPics.length,'book')} couldn’t be read and are not in the backup: ${someTitles(res.noPics)}.`].filter(Boolean);
    if(why.length) ui.err(`${why.join(' ')} Check your connection and back up again.`);
  }catch(err){console.error(err);ui.err('The backup failed. Try again.');}
  finally{const d=drop;setTimeout(()=>d(),60000);BK.busy=false;BK.save=null;b.disabled=false;b.textContent=label;ui.show('');}
  return ok;
}
$('#restoreBtn').onclick=()=>$('#restoreFile').click();
// Restoring: one file at a time. Files picked while one runs wait their turn (RS.q), and the line names the next one. The page
// stays usable (the work is awaited in small steps, the dialog may be closed meanwhile): #rsLine in Settings and, while Settings
// is closed, the same text in the toast say what it is doing. Where the time goes: scanning the file (readBackup), then each book's text and state written here (awaited, book by book), and
// in the cloud the same writes only queued (never awaited, as everywhere), so the upload runs on after the loop: the last phase.
const RS={q:[],busy:false,t:0,last:''};
const clip=(t,k=40)=>t.length>k?t.slice(0,k-1).trimEnd()+'…':t;
function rsShow(txt,frac){
  const nx=RS.q.length?` · next: ${clip(RS.q[0].name,28)}${RS.q.length>1?` and ${RS.q.length-1} more`:''}`:'';
  RS.last=txt;$('#rsLine').classList.remove('hidden');$('#rsTxt').textContent=txt+nx;
  const bar=$('#rsBar');bar.classList.toggle('hidden',frac==null);if(frac!=null) bar.firstChild.style.width=Math.round(frac*100)+'%';
  if($('#setM').classList.contains('hidden')){toast(txt+nx);toastWait(8000);} // dialog closed: the same line in the toast
}
const rsPaint=()=>new Promise(r=>setTimeout(r,0));
$('#restoreFile').onchange=async e=>{
  const fs=[...e.target.files].sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));e.target.value='';if(!fs.length) return;
  $('#setErr').classList.add('hidden');
  const wait=RS.busy;RS.q.push(...fs);
  if(wait){rsShow(RS.last||'Restoring…',$('#rsBar').classList.contains('hidden')?null:parseFloat($('#rsBar').firstChild.style.width)/100);return;}
  RS.busy=true;const run={files:0,added:0,here:0,failed:0};
  try{while(RS.q.length){const f=RS.q.shift();run.files++;if(!await restoreOne(f,run)){run.failed++;break;}}}
  finally{
    const left=RS.q.length;RS.q=[];RS.busy=false;
    if(run.files>1||left){
      const m=`${run.files-run.failed} of ${run.files+left} files restored: ${plural(run.added,'book')} added, ${run.here} already here`+(run.failed?', 1 stopped':'')+(left?`, ${left} not started`:'');
      $('#rsTxt').textContent=m;$('#rsBar').classList.add('hidden');toast(m);
    }
  }
  if(run.added) ls.set('cloudSize',null); // the estimate in Settings is out of date
  if(run.added&&DB.kind==='cloud'&&fb&&navigator.onLine!==false){ // queued writes: the books are here already, the upload goes on
    const keep=$('#rsTxt').textContent;rsShow('Uploading to your account…',null);
    try{await DB.flush();await Promise.race([fb.F.waitForPendingWrites(fb.db),new Promise(r=>addEventListener('offline',r,{once:true}))]);ls.set('cloudSize',null);}catch(err){console.warn('Restore upload',err);}
    if(!RS.busy){$('#rsTxt').textContent=keep;if($('#setM').classList.contains('hidden')) toastOff();}
  }
};
// what a readings file did (importShelf, furigana); '' for a file without one
function furiLine(r){
  const l=[r.furi?`Furigana added to ${plural(r.furi,'chapter')}`:r.furiNot.length||r.furiLeft?'':'That furigana is already here'];
  if(r.furiLeft) l.push(`${plural(r.furiLeft,'line')} didn’t match`);
  if(r.furiNot.length) l.push(`not found: ${r.furiNot.map(t=>clip(t)).join(', ')}`);
  const s=l.filter(Boolean).join(' · ');return s[0].toUpperCase()+s.slice(1);
}
// → true when the file was restored, false when it stopped (the line says why, and what had come in before)
async function restoreOne(f,run){
  const name=f.name||'backup',pre=run.files>1?`${name}: `:'';
  rsShow(`Loading ${clip(name,28)} (${mb(f.size)})…`,null);await rsPaint();
  let data;try{data=await readBackup(f);}catch(err){$('#rsLine').classList.add('hidden');setErr(`${pre}That file isn’t an own-shelf backup.`);return false;}
  const had=new Set(shelves().map(s=>s.id)),r={};
  const apply=()=>{ // what came in so far, on screen: after a failure too, so the books already restored show on the shelf
    if(r.shelves) SETTINGS={...SETTINGS,shelves:r.shelves};if(r.studyLog) SETTINGS={...SETTINGS,studyLog:r.studyLog};
    const nPl=r.bookplates?r.bookplates.length-plates().length:0;if(r.bookplates){r.bookplates.forEach(p=>{if(p.src) PLATE_SRC.set(p.id,p.src);});SETTINGS={...SETTINGS,bookplates:plateRefs(r.bookplates)};untrashPlates();}
    if(r.animeIds&&r.animeIds.length) AN.untrash(r.animeIds);if(r.anime||r.moments) AN.refresh();
    (r.metas||[]).forEach(m=>{META=META.filter(x=>x.id!==m.id).concat(m);untrashBook(m.id);});if(r.shelves) untrashShelves();
    cpStale=true;return nPl;
  };
  try{
    await importShelf(DB,data,META,metaFor,shelves(),{res:r,onProgress:async p=>{
      if(p.phase==='books') rsShow(`${pre}Restoring ${p.i+1} of ${p.n} · ${clip(p.title||'Untitled')}`,(p.i+1)/p.n);
      else rsShow(`${pre}Restoring words and notes…`,1);
      if(performance.now()-RS.t>120){RS.t=performance.now();await rsPaint();} // paint now and then, not per book
    }});
    const nPl=apply(),newShelves=r.shelves?r.shelves.filter(s=>!had.has(s.id)).length:0,here=r.total-r.added;
    run.added+=r.added;run.here+=here;
    $('#rsTxt').textContent=`${pre}${plural(r.added,'book')} added, ${here} already here`;$('#rsBar').classList.add('hidden');
    const furi=data.furigana?furiLine(r):'';if(furi) $('#rsTxt').textContent=pre+furi;
    if(!RS.q.length) closeModal('#setM');
    renderShelf();if(r.added) setTimeout(dlAuto,5000); // a novel just restored here gets its first chapters on this device
    if(!RS.q.length&&run.files===1){
      const n=(k,one,many=one+'s')=>`${k} ${k===1?one:many}`,parts=[];
      if(r.added) parts.push(n(r.added,'book')); // a merge into books already here adds none
      if(r.highlights) parts.push(n(r.highlights,'highlight'));
      if(r.bookmarks) parts.push(n(r.bookmarks,'bookmark'));
      if(r.pics) parts.push(n(r.pics,'picture'));
      if(r.words) parts.push(n(r.words,'word'));
      if(r.entries) parts.push(n(r.entries,'entry','entries'));
      if(r.anime) parts.push(n(r.anime,'anime show'));
      if(r.moments) parts.push(n(r.moments,'moment'));
      if(newShelves) parts.push(n(newShelves,'shelf','shelves')); // one deleted since the backup is back on the list
      if(nPl) parts.push(n(nPl,'bookplate'));
      if(furi){toast(furi);if(r.furiLeft||r.furiNot.length) toastWait(9000);}
      else toast(parts.length?`Restored ${parts.length>1?parts.slice(0,-1).join(', ')+' and '+parts.at(-1):parts[0]}`:'Everything in that backup is already here');
    }
    if(r.entries&&prefs.nbTab==='cp'&&!$('#notebook').classList.contains('hidden')) openCommonplace();
    return true;
  }catch(err){
    console.warn('Restore stopped',err);apply();renderShelf();run.added+=r.added||0;
    const total=r.total||0;
    $('#rsBar').classList.add('hidden');
    if(err.message==='not_backup'||err.message==='newer_version'){$('#rsLine').classList.add('hidden');setErr(`${pre}${err.message==='not_backup'?'That file isn’t an own-shelf backup.':'That backup comes from a newer version of own-shelf.'}`);return false;}
    const m=`${pre}The restore stopped${r.at?` at book ${r.seen} of ${total} (${clip(r.at)})`:' before the books'}. ${plural(r.added||0,'book')} came in first. Run it again: books already restored are skipped.`;
    $('#rsTxt').textContent=m;setErr(m);
    if($('#setM').classList.contains('hidden')) toast(m);
    return false;
  }
}

/* ================= bookplates ================= */
// settings:app's `bookplates` is the list and its order, [{id, added}], at most BOOKPLATE_MAX. Each picture (a JPEG data URL,
// at most PLATE_BYTES) is its own record "plate:<id>" ({id, src}; users/{uid}/plates/{id} in the cloud), read cache-first and
// held in PLATE_SRC. Plates stored inline in settings (older versions) move to records on load, records first. Each add,
// move and remove writes at once, as the shelves do. The shelf's footer shows one plate a day, by local date, cycling in order.
const PLATE_SRC=new Map(); // id → data URL, as far as loaded
const plates=()=>plateRefs(SETTINGS.bookplates).map(p=>({...p,src:PLATE_SRC.get(p.id)||''}));
const kb=n=>Math.round(n/1024);
function savePlates(l){SETTINGS={...SETTINGS,bookplates:plateRefs(l)};DB.put('settings:app',SETTINGS);renderBookplates();renderPlateFoot();}
// Takes the pictures from settings (inline ones move to their own records), reads the rest, then draws. Not awaited at start:
// a slow network must not hold the shelf.
async function loadPlates(){
  const db=DB;if(!db) return;
  try{
    for(const p of validPlates(SETTINGS.bookplates)) PLATE_SRC.set(p.id,p.src);
    const moved=await movePlates(db,SETTINGS);if(moved&&db===DB) SETTINGS=moved;
    await Promise.all(plateRefs(SETTINGS.bookplates).filter(p=>!PLATE_SRC.has(p.id)).map(async p=>{const r=await db.get('plate:'+p.id).catch(()=>null);if(r&&typeof r.src==='string'&&db===DB) PLATE_SRC.set(p.id,r.src);}));
  }catch(err){console.warn('Bookplates',err);}
  if(db===DB){renderPlateFoot();renderBookplates();}
}
const plateIdx=(n,d=new Date())=>n?Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5)%n:0;
function renderPlateFoot(){
  const f=$('#plateFoot'),l=plates(),i=plateIdx(l.length),ok=!!(l[i]&&l[i].src);f.classList.toggle('hidden',!ok);
  if(!ok){f.innerHTML='';return;}
  f.innerHTML=`<div class="bp-rule" aria-hidden="true"><b>❦</b></div><figure class="bp"><img src="${esc(l[i].src)}" alt="Bookplate"></figure>`+
    (l.length>1?`<div class="bp-dots" aria-hidden="true">${l.map((_,k)=>`<i${k===i?' class="on"':''}></i>`).join('')}</div>`:'');
}
function renderBookplates(){
  const l=plates(),b=l.reduce((a,p)=>a+p.src.length,0);
  $('#bpList').innerHTML=l.map((p,i)=>`<div class="bpl-i" data-id="${esc(p.id)}">${p.src?`<img src="${esc(p.src)}" alt="Bookplate ${i+1}">`:`<span class="bpl-wait" role="img" aria-label="Bookplate ${i+1}, not loaded"></span>`}<div class="bpl-a">`+
    `<button class="btn ghost" data-a="up" aria-label="Move earlier"${i?'':' disabled'}>←</button><button class="btn ghost" data-a="down" aria-label="Move later"${i<l.length-1?'':' disabled'}>→</button>`+
    `<button class="btn ghost" data-a="rm" aria-label="Remove">Remove</button></div></div>`).join('')+
    (l.length<BOOKPLATE_MAX?`<button class="bpl-add" id="bpAdd" type="button"><b>+</b><span>Add a bookplate</span></button>`:'');
  $('#bpV').textContent=`${l.length} of ${BOOKPLATE_MAX}`;
  $('#bpInfo').textContent=`${l.length} of ${BOOKPLATE_MAX} · ${kb(b)} KB, each up to ${kb(PLATE_BYTES)} KB. Each is kept as its own record${DB&&DB.kind==='cloud'?', synced to your account':' on this device'}. One shows under the shelf each day.`;
}
$('#bpList').onclick=ev=>{
  if(ev.target.closest('#bpAdd')){$('#bpFile').click();return;}
  const b=ev.target.closest('[data-a]'),id=b&&b.closest('[data-id]').dataset.id,l=plates(),i=l.findIndex(p=>p.id===id);if(i<0) return;
  // Remove keeps the picture's record until Delete forever
  if(b.dataset.a==='rm'){const [p]=l.splice(i,1);savePlates(l);movedToTrash(toTrash('bookplate',{title:'Bookplate',plate:{id:p.id,added:p.added},at:i}));return;}
  const j=i+(b.dataset.a==='up'?-1:1);if(j<0||j>=l.length) return;
  [l[i],l[j]]=[l[j],l[i]];savePlates(l);
  const k=$(`#bpList [data-id="${CSS.escape(id)}"] [data-a="${b.dataset.a}"]`);if(k&&!k.disabled) k.focus(); else $(`#bpList [data-id="${CSS.escape(id)}"] [data-a="rm"]`).focus();
};
$('#bpFile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f) return;
  if(plates().length>=BOOKPLATE_MAX){toast(`Only ${BOOKPLATE_MAX} bookplates. Remove one first.`);return;}
  const src=await shrinkImage(f,700,.8);
  if(!src||!src.startsWith('data:image/')){toast('That file isn’t a picture I can read.');return;}
  const l=plates(); // read again: another change may have landed while the picture was shrinking
  if(l.length>=BOOKPLATE_MAX){toast(`Only ${BOOKPLATE_MAX} bookplates. Remove one first.`);return;}
  if(src.length>PLATE_BYTES){toast(`Not added: the picture is ${kb(src.length)} KB, over ${kb(PLATE_BYTES)} KB. Try a smaller one.`);return;}
  const id='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  PLATE_SRC.set(id,src);DB.put('plate:'+id,{id,src}); // the picture first, then the list that names it
  savePlates([...l,{id,added:Date.now()}]);toast('Bookplate added');
};
// A removed plate goes back to its place (the end, if the list is shorter now), if there is room. Already back (a backup
// brought it): the entry just goes. Its picture is still in its record; an entry from before (with src) writes it again.
async function restorePlate(e){
  const l=plates(),p=e.plate;
  if(!l.some(x=>x.id===p.id)){
    if(l.length>=BOOKPLATE_MAX) return `Can’t restore: there are already ${BOOKPLATE_MAX} bookplates. Remove one first.`;
    if(!PLATE_SRC.has(p.id)){
      const r=typeof p.src==='string'&&p.src?{src:p.src}:await DB.get('plate:'+p.id).catch(()=>null);
      if(!r||typeof r.src!=='string'||!r.src) return 'Can’t restore: its picture is gone.';
      if(r.src.length>PLATE_BYTES) return `Can’t restore: the picture is over ${kb(PLATE_BYTES)} KB.`;
      PLATE_SRC.set(p.id,r.src);DB.put('plate:'+p.id,{id:p.id,src:r.src});
    }
    l.splice(Math.min(e.at,l.length),0,p);savePlates(l);
  }
  DB.del('trash:'+e.id);return '';
}
// plates back from a backup leave the Trash
function untrashPlates(){const ids=new Set(plates().map(p=>p.id));DB.all('trash:').then(l=>l.forEach(e=>{if(e.kind==='bookplate'&&e.plate&&ids.has(e.plate.id))DB.del('trash:'+e.id);})).catch(()=>{});}

/* ================= trash ================= */
// Removed books, highlights and notes wait 30 days under "trash:<id>", then go for good. Entries:
//   {id, kind:'book', deletedAt, bookId, title, meta, hl, notes}       only meta: was deleted; doc: and state: stay
//   {id, kind:'highlights', deletedAt, bookId, title, items, quote}    items: the full highlight objects
//   {id, kind:'note', deletedAt, bookId, title, hlId, text, quote, color}
//   {id, kind:'bookmark', deletedAt, bookId, title, bm, quote}        bm: {id, pid, at} as it was in the state's bm list
//   {id, kind:'picture', deletedAt, bookId, title, pic, items, quote}  pic: {id, pid, at, w, h} as it was in the state's pc list; items: its
//                                                                     highlight; the picture stays as a record
//   {id, kind:'word', deletedAt, title, word}                         word: the whole word (title is its term), or a
//                                                                     fact card (title is its book's)
//   {id, kind:'entry', deletedAt, title, entry}                       entry: the whole commonplace entry; title is its first line
//   {id, kind:'anime', deletedAt, title, anime}                       anime: the show as it was (its moments' index too; their pictures stay as records)
//   {id, kind:'moment', deletedAt, title, animeId, moment}            moment: {id, cap, ep, at} as it was in the show's index; the picture stays as a record
//   {id, kind:'bookplate', deletedAt, title, plate, at}                plate: {id, src, added} as it was; at: its place in the list
//   {id, kind:'shelf', deletedAt, title, shelf, at}                   shelf: {id, name} as it was in the list; at: its
//                                                                     place there. Its books keep its id (Unsorted)
// Backups (exportShelf) cover the shelf only, so trashed books, words and shelves aren't in them.
const TRASH_DAYS=30,DAY=864e5;
let TRASH=[]; // the open Trash dialog's entries, newest first
// a highlight's text in about 140 characters, its blocks joined as in the plain-text export ("Picture: caption" for one)
const quoteOf=h=>{const p=h.img&&openPic(h.segs[0].pid),s=(p?picLabel(p):segText(h).replace(/\n\n/g,' … ')).replace(/\s+/g,' ').trim();return s.length>140?s.slice(0,140).replace(/\s+\S*$/,'')+'…':s;};
function toTrash(kind,o){
  const e=JSON.parse(JSON.stringify(Object.assign({id:kind[0]+Date.now().toString(36)+Math.random().toString(36).slice(2,6),kind,deletedAt:Date.now()},o)));
  DB.put('trash:'+e.id,e);return e;
}
// highlights removed from the open book; the quote is the first one in reading order
function trashHighlights(items){return toTrash('highlights',{bookId:DOC.id,title:DOC.title,items,quote:quoteOf(sorted(items)[0])});}
// After a delete: "Moved to Trash · Undo". Undo restores just that entry (or those, for several books at once), as the
// Trash's Restore does. Another toast (the next delete, say) takes the button away; the entry stays in the Trash.
function movedToTrash(e,msg='Moved to Trash'){
  const l=[].concat(e);
  toast(msg,{label:'Undo',run:async()=>{const why=(await Promise.all(l.map(restoreEntry))).find(Boolean);if(why){toast(why);return;}afterRestore(l[0]);toast(l.length>1?`Restored ${plural(l.length,'book')}`:'Restored');}});
}
// Shows what came back where it's on screen; restoreEntry itself redraws the open book.
function afterRestore(e){
  if(e.kind==='anime'||e.kind==='moment'){AN.refresh();return;}
  const nb=!$('#notebook').classList.contains('hidden'),words=prefs.nbTab==='wd';
  if(onShelf()) renderShelf();
  else if(nb&&words&&e.kind==='word') renderWords();
  else if(nb&&prefs.nbTab==='cp'){if(e.kind==='entry') renderEntries();}
  else if(nb&&!words&&e.kind!=='word'&&e.kind!=='entry') openNotebook(); // the Highlights tab reads the books again
  if(e.kind==='word'){underline(e.word);syRestored(e.word);}
}
// Puts an entry back. Returns '' or why it can't.
async function restoreEntry(e){
  if(e.kind==='word'){await restoreWord(e.word);DB.del('trash:'+e.id);return '';}
  if(e.kind==='entry'){const x=e.entry;DB.put('entry:'+x.id,x);if(ENTRIES) ENTRIES.set(x.id,x);entryTouched(x.id,x);DB.del('trash:'+e.id);return '';}
  if(e.kind==='anime'||e.kind==='moment') return AN.restore(e);
  if(e.kind==='shelf') return restoreShelf(e);
  if(e.kind==='bookplate') return restorePlate(e);
  const id=e.bookId,open=!!(DOC&&DOC.id===id);
  const doc=open?DOC:await DB.get('doc:'+id);
  if(!doc) return 'Can’t restore: the book was deleted for good.';
  if(e.kind==='picture') return restorePic(e);
  if(e.kind==='bookmark'){
    const st=open?ST:(await DB.get('state:'+id))||{hl:[],pos:0,maxP:0,done:[]},l=st.bm=st.bm||[],before=open?null:marksSnap(st);
    if(!l.some(x=>x.id===e.bm.id||x.pid===e.bm.pid)) l.push(e.bm); // one at that place already: it stays
    if(open){saveState();bmRefresh();} else{await pushMarks(id,st,before);const m=META.find(x=>x.id===id);if(m){const d=await DB.get('doc:'+id);m.bm=d?bmLive(d,l).length:l.length;DB.put('meta:'+id,m);}}
    DB.del('trash:'+e.id);return '';
  }
  if(e.kind==='book'){
    if(!META.some(m=>m.id===id)){const m=metaFor(doc,(await DB.get('state:'+id))||{});META=META.filter(x=>x.id!==id).concat(m);DB.put('meta:'+id,m);}
  } else {
    // a book that is itself in the Trash still gets these back in its state
    const st=open?ST:(await DB.get('state:'+id))||{hl:[],pos:0,maxP:0,done:[]};
    const hl=open?HL:(st.hl=st.hl||[]),before=open?null:marksSnap(st);let pids;
    if(e.kind==='highlights'){const have=new Set(hl.map(h=>h.id)),add=e.items.filter(h=>!have.has(h.id));hl.push(...add);pids=add.flatMap(h=>h.segs.map(s=>s.pid));}
    else{
      const h=hl.find(x=>x.id===e.hlId);
      if(!h) return 'Can’t restore: that highlight is gone. If it’s in the Trash, restore it first.';
      h.note=h.note?h.note+'\n'+e.text:e.text;pids=h.segs.map(s=>s.pid);
    }
    if(open){commit();rerender(pids);}
    else{
      await pushMarks(id,st,before);
      if(META.some(m=>m.id===id)){const m=metaFor(doc,st);META=META.filter(x=>x.id!==id).concat(m);DB.put('meta:'+id,m);}
    }
  }
  DB.del('trash:'+e.id);return '';
}
// A shelf goes back to its place (the end, if the list is shorter now), and the books still carrying its id show on
// it again. Already back (a backup brought it): the entry just goes. Names are unique, so a newer shelf with its name
// has to be renamed first. Books deleted with it (e.books: their Trash entries' ids) come back too, those still there.
async function restoreShelf(e){
  const l=[...shelves()],s=e.shelf;
  if(!l.some(x=>x.id===s.id)){
    if(l.some(x=>x.name.toLowerCase()===s.name.toLowerCase())) return `Can’t restore: there’s already a shelf called ${s.name}. Rename that one first.`;
    l.splice(Math.min(e.at,l.length),0,s);saveShelves(l);
  }
  if(e.books) await Promise.all(e.books.map(async id=>{const b=await DB.get('trash:'+id);if(b) await restoreEntry(b);}));
  DB.del('trash:'+e.id);return '';
}
// a book back on the shelf (added again, or restored from a backup) leaves the Trash
function untrashBook(id){DB.all('trash:').then(l=>l.forEach(e=>{if(e.kind==='book'&&e.bookId===id)DB.del('trash:'+e.id);})).catch(()=>{});}
// so does a shelf back on the list (a backup's)
function untrashShelves(){const ids=new Set(shelves().map(s=>s.id));DB.all('trash:').then(l=>l.forEach(e=>{if(e.kind==='shelf'&&ids.has(e.shelf.id))DB.del('trash:'+e.id);})).catch(()=>{});}
// Deletes an entry for good; a book takes its content along, unless it's back on the shelf (added again, or restored elsewhere).
function forget(e,db=DB){
  db.del('trash:'+e.id);
  if(e.kind==='anime'||e.kind==='moment') AN.forget(e,db);
  if(e.kind==='book'&&!META.some(m=>m.id===e.bookId)){db.del('doc:'+e.bookId);forgetPics(e.bookId,db).then(()=>{if(!META.some(m=>m.id===e.bookId)) db.del('state:'+e.bookId);});}
  if(e.kind==='picture'&&e.pic) db.get('state:'+e.bookId).then(s=>{if(!((s&&s.pc)||[]).some(p=>p.id===e.pic.id)) db.del('pic:'+e.pic.id);}).catch(()=>{}); // unless it's back in the book
  if(e.kind==='bookplate'&&e.plate&&!plateRefs(SETTINGS.bookplates).some(p=>p.id===e.plate.id)){db.del('plate:'+e.plate.id);PLATE_SRC.delete(e.plate.id);} // unless it's back in the list
}
// once per start, quietly
async function purgeTrash(){   // the whole Trash is read from the server: once a day (an entry lives 30 days), after the shelf is up
  const db=DB,cut=Date.now()-TRASH_DAYS*DAY;
  if(!db||Date.now()-ls.get('trashPurge',0)<DAY) return;
  ls.set('trashPurge',Date.now());
  try{(await db.all('trash:')).filter(e=>e.deletedAt<cut).forEach(e=>forget(e,db));}catch(err){console.warn('Trash purge',err);}
}
const trashLabel=n=>n?`Trash · ${n} item${n===1?'':'s'}`:'Trash is empty';
function ago(ms){const m=Math.floor(ms/6e4),h=Math.floor(m/60),d=Math.floor(h/24);return m<1?'just now':m<60?`${m} min ago`:h<24?`${h} hour${h===1?'':'s'} ago`:d===1?'yesterday':`${d} days ago`;}
function trashRow(e){
  const now=Date.now(),left=Math.max(1,Math.ceil((e.deletedAt+TRASH_DAYS*DAY-now)/DAY));
  let what,stripe,body;
  if(e.kind==='book'){
    const m=e.meta||{id:e.bookId};what='Book';stripe=coverOf(m)[0];
    body=`<p class="tr-meta">${esc([m.author,e.hl?lossText(e.hl,e.notes):'No highlights'].filter(Boolean).join(' · '))}</p>`;
  } else if(e.kind==='entry'){
    const x=e.entry||{};what='Entry';stripe='var(--sea)';
    body=`<p class="q" style="white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden">${esc(x.text||'')}</p><p class="tr-meta">${esc(ymdHuman(x.date))}</p>`;
  } else if(e.kind==='anime'||e.kind==='moment'){
    ({what,stripe,body}=AN.trashParts(e));
  } else if(e.kind==='bookplate'){
    what='Bookplate';stripe='var(--wave)';body=`<img class="tr-plate" src="${esc(PLATE_SRC.get((e.plate||{}).id)||(e.plate||{}).src||'')}" alt="">`;
  } else if(e.kind==='shelf'){
    const n=META.filter(m=>m.shelf===e.shelf.id).length,k=(e.books||[]).length;what='Shelf';stripe='var(--plank)';
    body=`<p class="tr-meta">${n?plural(n,'book'):k?`${plural(k,'book')} deleted with it`:'No books'}</p>`;
  } else if(e.kind==='picture'){
    what='Picture';stripe='var(--wave)';body=`<img class="tr-plate" ${picAttrs({...e.pic,pic:true})} alt="">${e.quote?`<p class="tr-meta">After “${esc(e.quote)}”</p>`:''}`;
  } else if(e.kind==='bookmark'){
    what='Bookmark';stripe='var(--buoy)';body=`<p class="q">${esc(e.quote)}</p>`;
  } else if(e.kind==='highlights'){
    const n=e.items.length;what=n===1?'Highlight':`${n} highlights`;stripe=`var(--${esc(e.items[0].color)}S)`;
    body=`<p class="q">${esc(e.quote)}</p>`;
  } else if(e.kind==='word'&&isFact(e.word)){
    what='Fact';stripe='var(--coralS)';body=`<p class="q">${esc(e.word.text||'')}</p>`;
  } else if(e.kind==='word'){
    const w=e.word||{},x=(w.examples||[])[0];what='Word';stripe='var(--sea)';
    body=`<p class="q">${w.def?esc(w.def):x?exampleHTML(x):''}</p>`;
  } else {what='Note';stripe=`var(--${esc(e.color||'sun')}S)`;body=`<p class="q">${esc(e.quote)}</p><div class="nt">${esc(e.text)}</div>`;}
  return `<div class="hcard tr-row" style="border-left-color:${stripe}" data-id="${esc(e.id)}"><div class="sec"><b>${what}</b> · ${esc(e.title)}</div>${body}
    <div class="tr-foot"><span class="tr-when">deleted ${ago(now-e.deletedAt)} · ${left} day${left===1?'':'s'} left</span><span class="tr-acts"><button class="btn danger" data-a="forget">Delete forever</button><button class="btn ghost" data-a="restore">Restore</button></span></div></div>`;
}
function renderTrash(){
  $('#trashList').innerHTML=TRASH.length?TRASH.map(trashRow).join(''):'<div class="empty">The Trash is empty.</div>';
  $('#trashEmpty').classList.toggle('hidden',!TRASH.length);watchPics($('#trashList'));
}
async function openTrash(){
  closeModal('#setM');TRASH=[];$('#trashList').innerHTML='<div class="empty">Opening the Trash…</div>';$('#trashEmpty').classList.add('hidden');openModal('#trashM');
  TRASH=(await DB.all('trash:')).sort((a,b)=>b.deletedAt-a.deletedAt);
  renderTrash();
}
$('#trashBtn').onclick=openTrash;
$('#trashList').onclick=async ev=>{
  const b=ev.target.closest('[data-a]'),row=b&&b.closest('[data-id]'),e=row&&TRASH.find(x=>x.id===row.dataset.id);if(!e)return;
  if(b.dataset.a==='forget'){if(!armed(b,'Tap again to delete'))return;forget(e);toast('Deleted for good');}
  else{b.disabled=true;const why=await restoreEntry(e);if(why){b.disabled=false;toast(why);return;}toast('Restored');afterRestore(e);}
  const back=b.dataset.a==='restore'?new Set(e.books||[]):new Set(); // a shelf's books restored with it leave the list
  TRASH=TRASH.filter(x=>x!==e&&!back.has(x.id));renderTrash();
};
$('#trashEmpty').onclick=async()=>{
  const n=TRASH.length;if(!n)return;
  if(!await confirmTyped('Empty the Trash?',`This deletes ${n} item${n===1?'':'s'} for good. They can’t be restored.`,'Empty Trash'))return;
  TRASH.forEach(e=>forget(e));TRASH=[];renderTrash();toast('Trash emptied');
};

/* ================= study ================= */
// Flashcards for the saved words (word:<id>, see vocab.js). Opening builds the session's queue: every due word,
// most overdue first, then new words (no srs yet), oldest first, at most STUDY_NEW a day; a new word counts toward
// the day once rated (the study log, see syLog). "Again" brings the card back STUDY_AGAIN cards later. Two kinds of card
// (prefs.studyMode): 'word' shows the word and asks for its meaning; 'cloze' shows a sentence with the word blanked
// out and the meaning as a hint, and asks for the word. srs.seen counts reviews; each one starts the examples one
// further along, so the front sentence changes. Fact cards (vocab.js) share the queue, the schedule and the day's new
// allowance; the card type doesn't apply to them. SY.gone: the cards deleted in this session, which Undo puts back.
const STUDY_NEW=20,STUDY_AGAIN=5,RATINGS=['again','good','easy'];
let SY={words:[],queue:[],i:0,shown:false,done:new Set(),gone:new Set()},syRun=0;
// The study log (settings:app's studyLog, vocab.js): each rating counts toward its day, a new card's first toward the
// day's new cards, which every device shares. It changes in memory and is written once: when Study closes (show) or the
// page hides (persist), never per card, as settings:app writes go straight to Firestore. Opening Study reads settings:app
// again first, so the write starts from the stored copy (another device's study or shelf changes).
let syDirty=false;
const syNewToday=()=>newOn(SETTINGS.studyLog,Date.now());
function syLog(isNew){SETTINGS={...SETTINGS,studyLog:logReview(SETTINGS.studyLog,Date.now(),isNew)};syDirty=true;}
function syFlush(){if(!syDirty||!DB) return;syDirty=false;SETTINGS={...SETTINGS,studyLog:pruneLog(SETTINGS.studyLog,Date.now())};DB.put('settings:app',SETTINGS);}
// settings:app as stored, unless a count waits to be written; db: the store it was asked of, still the one in use
async function freshSettings(){const db=DB,s=await db.get('settings:app').catch(()=>null);if(s&&db===DB&&!syDirty){SETTINGS=s;loadPlates();}}
const syMidnight=(t,days=0)=>{const d=new Date(t);d.setHours(24*days,0,0,0);return d.getTime();}; // local, so DST-safe
// when the next card is due: "in 5 min", "later today", "tomorrow", "in 3 days"
function syWhen(t,now){
  if(t<=now) return 'now';
  if(t-now<36e5) return `in ${Math.max(1,Math.round((t-now)/6e4))} min`;
  const days=Math.round((syMidnight(t)-syMidnight(now))/DAY);
  return days<1?'later today':days===1?'tomorrow':days<45?`in ${days} days`:`in ${Math.round(days/30)} months`;
}
// the examples in rotation order: the front shows the first, the back up to two more
function syExamples(w){const xs=(w.examples||[]).filter(x=>x&&x.text),k=xs.length?((w.srs&&w.srs.seen)||0)%xs.length:0;return xs.slice(k).concat(xs.slice(0,k));}
const syHasWord=x=>Number.isInteger(x.s)&&Number.isInteger(x.e)&&x.s>=0&&x.s<x.e&&x.e<=x.text.length;
// the sentence with the word in bold, or blanked out by cloze()
function sySentence(x,blank){
  if(!syHasWord(x)) return esc(x.text);
  if(!blank) return esc(x.text.slice(0,x.s))+'<b>'+esc(x.text.slice(x.s,x.e))+'</b>'+esc(x.text.slice(x.e));
  const c=cloze(x),gap=c.length-x.text.length+x.e-x.s;
  return esc(c.slice(0,x.s))+`<span class="sy-gap" aria-label="blank">${esc(c.slice(x.s,x.s+gap))}</span>`+esc(c.slice(x.s+gap));
}
async function openStudy(){
  const run=++syRun;SY={words:[],queue:[],i:0,shown:false,done:new Set(),gone:new Set()};
  show('study');window.scrollTo(0,0);syHead(false);
  $('#syCard').innerHTML='<div class="empty">Gathering your words…</div>';$('#syActs').innerHTML='';
  let words=[];try{[words]=await Promise.all([DB.all('word:'),freshSettings()]);}catch(e){console.warn('Study',e);}
  if(run!==syRun) return;
  const now=Date.now();
  const due=words.filter(w=>w.srs&&isDue(w.srs,now)).sort((a,b)=>(a.srs.due||0)-(b.srs.due||0));
  const fresh=words.filter(w=>!w.srs).sort((a,b)=>(a.added||0)-(b.added||0)).slice(0,Math.max(0,STUDY_NEW-syNewToday()));
  SY.words=words;SY.queue=[...due,...fresh];syRender();
}
function syHead(on){
  $('#syProg').textContent=on?`${SY.i+1} of ${SY.queue.length}`:'';
  $('#syMode').classList.toggle('hidden',!on);
  const m=prefs.studyMode==='cloze'?'cloze':'word';
  document.querySelectorAll('#syMode button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===m));
}
// no words at all, or the session is over
function syEnd(title,body){
  syHead(false);
  $('#syCard').innerHTML=`<div class="sy-end"><span class="sy-orn" aria-hidden="true">❦</span><h2>${title}</h2>${body}</div>`;
  $('#syActs').innerHTML='<button class="btn sea sy-big" data-sy="back">Back to shelf</button>';
}
function syRender(){
  const w=SY.queue[SY.i],now=Date.now();
  if(!SY.words.length) return syEnd('No words yet','<p>Select a word while reading and tap <b>Word</b>. It’s saved here with its sentence, ready to study.</p>');
  if(!w){
    // new words left over wait for tomorrow's allowance
    const next=SY.words.reduce((m,x)=>Math.min(m,x.srs?x.srs.due||0:syMidnight(now,1)),Infinity);
    const done=SY.words.filter(x=>SY.done.has(x.id)),nf=done.filter(isFact).length,nw=done.length-nf;
    return syEnd('All caught up',`<p>${done.length?`You reviewed ${[nw&&plural(nw,'word'),nf&&plural(nf,'fact')].filter(Boolean).join(' and ')}.`:'Nothing is due right now.'}</p><p class="sy-next">Next review ${syWhen(next,now)}.</p>`);
  }
  syHead(true);
  if(isFact(w)) return syFact(w,now);
  // a cloze needs a sentence that holds the word; without one the card shows the word
  const xs=syExamples(w),x=xs[0],cl=prefs.studyMode==='cloze'&&!!x&&syHasWord(x),open=SY.shown;
  const term=`<h2 class="sy-term">${esc(w.term)}</h2>${w.pos?`<p class="sy-pos">${esc(w.pos)}</p>`:''}`;
  const sent=x?`<p class="sy-sent">${sySentence(x,cl&&!open)}</p>`:'';
  const more=xs.slice(1,3).map(y=>`<li><p class="sy-sent">${sySentence(y)}</p>${y.title?`<p class="sy-from">${esc(y.title)}</p>`:''}</li>`).join('');
  const lines=w.def&&w.def.includes('\n')?' lines':''; // a meaning with line breaks reads left-aligned
  const front=cl?`<p class="sy-ask">Which word fits?</p>${sent}${w.def?`<p class="sy-hint${lines}"><span>Meaning</span>${esc(w.def)}</p>`:''}`:term+sent;
  const back=(cl?term:w.def?`<p class="sy-def${lines}">${esc(w.def)}</p>`:'<p class="sy-def none">No meaning saved yet</p>')+syNyms(w)+(more?`<ul class="sy-more">${more}</ul>`:'');
  syCard(w,now,front,back,cl?'Show word':'Show meaning');
}
// a word's synonyms and antonyms, for the back
const syNyms=w=>['syn','ant'].map(k=>(w[k]||[]).length?`<p class="sy-nyms"><span>${XL[k]}</span>${esc(w[k].join(', '))}</p>`:'').join('');
// A fact card. With a blank: the text with the phrase blanked out, and the back fills it in. Without: the text to
// recall, and the back gives the note and where it's from. A long text reads left-aligned.
function syFact(f,now){
  const c=factCloze(f),t=String(f.text||'');
  const text=c?esc(c.before)+(SY.shown?`<b class="sy-fill">${esc(c.phrase)}</b>`:'<span class="sy-gap" aria-label="blank">_____</span>')+esc(c.after):esc(t);
  const front=`<p class="sy-ask">${c?'What’s missing?':'Remember this?'}</p><p class="sy-sent sy-fact${t.length>160?' long':''}">${text}</p>`;
  const back=(f.note?`<p class="sy-note">${noteHTML(f.note)}</p>`:'')+`<p class="sy-book"><b>${esc(wordBook(f))}</b>${f.section?`<span>${esc(f.section)}</span>`:''}</p>`;
  syCard(f,now,front,back,c?'Show answer':f.note?'Show note':'Show source');
}
// the card, its back once shown (with Delete in the top corner), and the button that shows it or the three ratings
function syCard(w,now,front,back,show){
  const open=SY.shown,del=`<button class="w-del sy-del" data-sy="del" aria-label="${isFact(w)?'Delete this fact card':`Delete “${esc(w.term)}”`}">Delete</button>`;
  $('#syCard').innerHTML=`<article class="sy-card">${front}${open?`<div class="sy-back"><div class="sy-rule" aria-hidden="true">❦</div>${back}</div>${del}`:''}</article>`;
  $('#syActs').innerHTML=open?`<div class="sy-rate">${RATINGS.map((r,i)=>`<button class="sy-r ${r}" data-r="${r}" aria-keyshortcuts="${i+1}"><b>${r[0].toUpperCase()+r.slice(1)}</b><small>${nextLabel(w.srs,r,now)}</small></button>`).join('')}</div>`
    :`<button class="btn sy-big" data-sy="show" aria-keyshortcuts="Space Enter">${show}</button>`;
}
function syShow(){if(SY.queue[SY.i]&&!SY.shown){SY.shown=true;syRender();}}
function syRate(r){
  const w=SY.queue[SY.i];if(!w||!SY.shown) return;
  syLog(!w.srs);
  w.srs=Object.assign(schedule(w.srs,r,Date.now()),{seen:((w.srs&&w.srs.seen)||0)+1});
  delete w.pics;DB.put('word:'+w.id,w);SY.done.add(w.id); // as putWord: pictures from before go
  const c=wordsDb===DB&&WORDS&&WORDS.get(w.id);if(c&&c!==w) c.srs=w.srs; // the cached copy, written again by a later lookup, keeps it
  if(r==='again') SY.queue.splice(Math.min(SY.queue.length,SY.i+1+STUDY_AGAIN),0,w);
  SY.i++;SY.shown=false;syRender();window.scrollTo(0,0);
}
// Delete, on the back: the card goes to the Trash like any word and the next one shows. Undo puts it back next in
// the deck while this session is open (syRestored).
function syDelete(){
  const w=SY.queue[SY.i];if(!w||!SY.shown) return;
  deleteWord(w.id,(wordsDb===DB&&WORDS&&WORDS.get(w.id))||w);
  SY.queue=SY.queue.filter((x,i)=>i<SY.i||x.id!==w.id);SY.words=SY.words.filter(x=>x.id!==w.id);SY.gone.add(w.id);
  SY.shown=false;syRender();window.scrollTo(0,0);
}
function syRestored(w){
  if(!SY.gone.delete(w.id)||$('#study').classList.contains('hidden')) return;
  const c=(wordsDb===DB&&WORDS&&WORDS.get(w.id))||w;
  SY.queue.splice(SY.i,0,c);SY.words.push(c);SY.shown=false;syRender();window.scrollTo(0,0);
}
$('#syCard').onclick=e=>{if(e.target.closest('[data-sy="del"]')) syDelete();};
$('#syBack').onclick=goShelf;
// a pointer click lets go of the focus, so Space goes back to the card instead of this button
$('#syMode').onclick=e=>{const b=e.target.closest('[data-m]');if(!b)return;if(e.detail)b.blur();prefs.studyMode=b.dataset.m;savePrefs();SY.shown=false;syRender();};
$('#syActs').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.r)syRate(b.dataset.r);else if(b.dataset.sy==='show')syShow();else if(b.dataset.sy==='back')goShelf();};
// Space or Enter shows the back (a focused button keeps its own Space and Enter); 1, 2, 3 rate
document.addEventListener('keydown',e=>{
  if($('#study').classList.contains('hidden')||!SY.queue[SY.i]||e.ctrlKey||e.metaKey||e.altKey||e.repeat) return;
  if(e.target.closest('input,textarea,select,[contenteditable]')) return;
  if((e.key===' '||e.key==='Enter')&&!SY.shown&&!e.target.closest('button,a')){e.preventDefault();syShow();}
  else if(/^[1-3]$/.test(e.key)&&SY.shown){e.preventDefault();syRate(RATINGS[e.key-1]);}
});

/* ================= accounts ================= */
const FIREBASE_VERSION='10.12.2';
const FB=`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-`;
let fb=null,unwatch=()=>{},incoming=null,siNote='';
// Google sign-in's helper pages live at https://<authDomain>/__/auth/ (config.js). Only when they're served
// from this site does a redirect sign-in come back signed in: Safari 16.1+, Firefox 109+ and Chrome 115+
// partition the storage of a third-party helper, such as Firebase's default upwind-reader.firebaseapp.com.
const authHere=firebaseConfig.authDomain.split('/')[0]===location.host;
// An iPhone or iPad home-screen app. Firebase can't use a popup there: it opens the helper with a plain
// link, so there's no window to report back to, and iOS loads it outside the app's own storage.
const homeScreen=()=>(/iPhone|iPad|iPod/.test(navigator.userAgent)||/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1)&&(navigator.standalone===true||matchMedia('(display-mode: standalone)').matches);
const onShelf=()=>!$('#shelf').classList.contains('hidden');
// Errors a new copy of own-shelf hits while its Firebase project is being set up (README: Make your own shelf).
// Each names the project from config.js, so a fork that still has someone else's config can tell.
function setupError(e){
  const c=e&&e.code||'',p=`the Firebase project “${firebaseConfig.projectId}”`,host=location.hostname;
  if(c==='auth/unauthorized-domain') return `${host} isn’t an authorized domain of ${p}. Add it under Authentication → Settings → Authorized domains.`;
  if(c.startsWith('auth/requests-from-referer-')) return `The API key of ${p} doesn’t accept requests from ${host}. Add this site to the key’s website restrictions (Google Cloud console → Credentials).`;
  if(c.startsWith('auth/requests-to-this-api-')) return `The API key of ${p} blocks sign-in. Allow Identity Toolkit API and Token Service API in the key’s API restrictions.`;
  if(c==='auth/operation-not-allowed') return `Google sign-in is off in ${p}. Turn it on under Authentication → Sign-in method.`;
  if(c==='auth/configuration-not-found') return `Authentication isn’t set up in ${p}. Open Authentication and click Get started.`;
  if(c==='auth/invalid-api-key'||c.startsWith('auth/api-key-not-valid')) return `The apiKey in config.js isn’t a valid key for ${p}.`;
  if(/database \S+ does not exist|Cloud Firestore API has not been used/.test(e&&e.message||'')) return `${p} has no Firestore database yet. Create one under Firestore Database.`;
  return '';
}
function syncError(e){console.error(e);toast(e&&e.stale?'Reload: a newer version is out':setupError(e)||(e&&e.code==='permission-denied'?'Sync was refused. Check the Firestore rules.':'Couldn’t sync a change'+(e&&e.code?` (${e.code})`:'')));}
async function loadFirebase(){
  const [app,A,F]=await Promise.all(['app','auth','firestore'].map(m=>import(FB+m+'.js')));
  const fa=app.initializeApp(firebaseConfig);
  let db;try{db=F.initializeFirestore(fa,{localCache:F.persistentLocalCache({tabManager:F.persistentMultipleTabManager(),cacheSizeBytes:F.CACHE_SIZE_UNLIMITED})});}catch(e){db=F.getFirestore(fa);}
  // Auth without the sign-in helper: the default getAuth loads Google's helper page (an iframe) and its script before it first says who is signed in,
  // a few round trips on every launch. A.browserPopupRedirectResolver goes to the calls that need the helper (signIn, redirectSignIn, the return from a redirect).
  let auth;try{auth=A.initializeAuth(fa,{persistence:[A.indexedDBLocalPersistence,A.browserLocalPersistence].filter(Boolean)});}catch(e){auth=A.getAuth(fa);}
  return {app,A,F,auth,db};
}
// A book of pages is read around Firebase's persistent store: a second Firebase app of the same project whose Firestore keeps
// nothing (memoryLocalCache), signed in as the same user. The SDK writes every server read into its persistent store, which can
// only be emptied whole; the pictures are kept in the app's own store instead (downloads.js, store.js `pages`).
// Signed in once per launch and account, as soon as the device signs in (startCloud), not on the first chapter: Auth for this app
// has no popup/redirect resolver and keeps its user in memory, so it loads no sign-in iframe (on iOS the default Auth loads
// the iframe and gapi first, and updateCurrentUser waits behind it) and touches no IndexedDB. A failed or slow (8 s) sign-in
// is not remembered: the next read tries again, and the book falls back to the normal read meanwhile.
let pagesApp=null,pagesSign=null;
function pagesSignIn(){
  const u=fb&&fb.auth.currentUser;if(!u) return Promise.reject(new Error('not signed in'));
  if(pagesSign&&pagesSign.uid===u.uid) return pagesSign.p;
  const p=(async()=>{
    if(!pagesApp){
      let a;try{a=fb.app.initializeApp(firebaseConfig,'pages');}catch(e){a=fb.app.getApp('pages');}
      let au;try{au=fb.A.initializeAuth(a,{persistence:fb.A.inMemoryPersistence});}catch(e){au=fb.A.getAuth(a);}
      pagesApp={auth:au,db:fb.F.initializeFirestore(a,{localCache:fb.F.memoryLocalCache()})};
    }
    let t;await Promise.race([fb.A.updateCurrentUser(pagesApp.auth,u),new Promise((_,rej)=>{t=setTimeout(()=>rej(new Error('pages sign-in timed out')),8000);})]).finally(()=>clearTimeout(t));
  })();
  pagesSign={uid:u.uid,p};p.catch(()=>{if(pagesSign&&pagesSign.p===p) pagesSign=null;});
  return p;
}
// The n chunks of a book (only: these of them, in this order), PG_PAR at a time; part gets each as it comes. Firestore answers reads
// made together only when the last of them is in (measured with its real SDK, 2027-01-02: 20 chunks asked for at once all came at
// 8.9 s, three at a time from 1.5 s on), so all at once a slow chapter looked like a dead connection: after 20 s it was dropped and
// begun again, and Yotsuba's chapter 1 took over a minute (v91 to v96). A connection that gives nothing for PG_STALL ms is dead (after
// iOS had the app in the background Firestore can wait on it for ever): it is made anew and the chunks still missing are asked for, one
// at a time. Rejects when a new connection gives nothing either.
const PG_STALL=20000,PG_PAR=3;
async function pagesFetch(uid,id,n,only,part){
  const u=fb&&fb.auth.currentUser;if(!u||u.uid!==uid) throw new Error('not signed in');
  await pagesSignIn();
  const F=fb.F,db=pagesApp.db,got=new Map(),list=only||Array.from({length:n},(_,i)=>i);
  for(let par=PG_PAR;;par=1){
    let t,stalled=false,over=false;const had=got.size;
    try{
      await new Promise((res,rej)=>{
        const beat=()=>{clearTimeout(t);t=setTimeout(()=>{stalled=true;rej(new Error('no answer from the server'));},ls.get('pgStall',PG_STALL));};beat();
        const left=list.filter(i=>!got.has(i));
        Promise.all(Array.from({length:par},async()=>{
          while(left.length&&!over){
            const i=left.shift(),s=await F.getDoc(F.doc(db,'users',uid,'books',id,'chunks',String(i)));
            if(over) return;
            if(!s.exists()) throw new Error('a chunk is missing');
            const d=s.data();got.set(i,d);beat();if(part) try{part(d);}catch(e){console.warn('Showing a page',e);}
          }
        })).then(res,rej);
      });
      return [...got.values()];
    }catch(e){
      if(!stalled||(par===1&&got.size===had)) throw e;
      await Promise.race([F.disableNetwork(db).then(()=>F.enableNetwork(db)),new Promise(r=>setTimeout(r,2000))]).catch(()=>{});
    }finally{clearTimeout(t);over=true;}
  }
}
// A book written through the second app (store.js put('doc:'): the chunks are acknowledged by the server before it resolves,
// and chunks left from an older, longer version are deleted). Rejects after 25 s, and the book is then written the normal way.
async function pagesWrite(uid,id,parts){
  const u=fb&&fb.auth.currentUser;if(!u||u.uid!==uid) throw new Error('not signed in');
  await pagesSignIn();
  const F=fb.F,db=pagesApp.db;let t;
  await Promise.race([(async()=>{
    await Promise.all(parts.map(c=>F.setDoc(F.doc(db,'users',uid,'books',id,'chunks',String(c.i)),c)));
    const s=await F.getDocs(F.collection(db,'users',uid,'books',id,'chunks'));
    s.docs.forEach(d=>{if(+d.id>=parts.length) F.deleteDoc(d.ref).catch(()=>{});});
  })(),new Promise((_,rej)=>{t=setTimeout(()=>rej(new Error('pages write timed out')),25000);})]).finally(()=>clearTimeout(t));
}
async function start(store){
  unwatch();syFlush();if(DB) await DB.flush();
  closeStateWatch();AN.reset();DB=store;await DB.open();DOC=null;ST=null;HL=[];
  // first shelf: wait briefly for the server when the offline cache is empty (a new device)
  META=await new Promise(res=>{let first=true,t=null;
    const settle=l=>{if(first){first=false;clearTimeout(t);res(l);}};
    unwatch=DB.watchMeta((list,fromCache)=>{
      if(first){if(fromCache&&!list.length&&!t){t=setTimeout(()=>settle(list),3000);return;}settle(list);return;}
      META=list;slimSync();if(onShelf())renderShelf();
    },e=>{syncError(e);settle([]);});
  });
  SETTINGS=(await DB.get('settings:app',{cached:true}))||{};syDirty=false;PLATE_SRC.clear();loadPlates(); // the device's copy: the shelf doesn't wait on the network (refreshSettings, below)
  const last=ls.get('last',null);
  shelfOnly=null; // a book or shelf link from another account or session isn't kept
  if(!incoming&&/[?&](book|shelf|view)=/.test(location.search)) history.replaceState(null,'',location.pathname);
  if(incoming){show('shelf');renderShelf();runIncoming();}
  else if(last&&META.find(m=>m.id===last)) openBook(last,{nav:'replace'}); else {show('shelf');renderShelf();}
  dlSweep();setTimeout(dlAuto,ls.get('dlAutoDelay',20000));dlqResume();
  slimSync();refreshSettings();setTimeout(purgeTrash,ls.get('purgeDelay',4000));
}
// settings:app from the server, once the shelf is up: taken when nothing here changed the settings meanwhile (an edit made within that second goes out as it always did)
async function refreshSettings(){
  const db=DB,base=SETTINGS;if(!db||db.kind!=='cloud') return;
  const s=await db.get('settings:app').catch(()=>null);
  if(s&&db===DB&&SETTINGS===base&&!syDirty&&JSON.stringify(s)!==JSON.stringify(base)){SETTINGS=s;PLATE_SRC.clear();loadPlates();if(onShelf()) renderShelf();}
}
const startLocal=()=>start(makeLocal({marks:MARKS_VERSION,onError:e=>toast(e&&e.stale?'Reload: a newer version is out':'Storage is full — some changes may not be saved')}));
function startCloud(user){
  if(DB&&DB.kind==='cloud'&&DB.uid===user.uid) return;
  ls.set('mode',null);siNote='';
  DL=makeDownloads(user.uid);DLC=new Map();dlLoaded=false;
  for(const k of ['save','del']){const f=DL[k];DL[k]=async(...a)=>{const r=await f(...a);dlDirty();return r;};} // every change to what's on this device redraws the marks
  start(makeCloud(fb.F,fb.db,user.uid,{onError:syncError,marks:MARKS_VERSION,pages:{
    get:id=>DL.get(id),save:(id,d)=>DL.save(id,d),refresh:(id,d)=>DL.refresh(id,d),drop:id=>DL.del(id),
    fetch:(id,n,only,part)=>pagesFetch(user.uid,id,n,only,part),write:(id,parts)=>pagesWrite(user.uid,id,parts),is:isPages,online:()=>navigator.onLine!==false},slimAt:id=>{const m=META.find(x=>x.id===id);return m&&(m.slim||0);}}));
  setTimeout(()=>{if(DB&&DB.uid===user.uid) pagesSignIn().catch(e=>console.warn('Second Firestore sign-in',e));},800); // after the shelf is drawn
}
const siErr=m=>{$('#siErr').textContent=m||'';$('#siErr').classList.toggle('hidden',!m);};
function showSignin(msg){
  unwatch();unwatch=()=>{};closeStateWatch();DB=null;META=[];DOC=null;ST=null;HL=[];SETTINGS={};PLATE_SRC.clear();impDraft=false;AN.reset();
  document.querySelectorAll('.modal').forEach(m=>m.classList.add('hidden'));
  show('signin');document.title='own-shelf';
  $('#siGoogle').classList.toggle('hidden',!fb);
  siErr(msg||siNote);siNote='';
}
function authMessage(e){
  const c=e&&e.code||'';
  const safari=`Open ${location.host}${location.pathname.replace(/index\.html$/,'')} in Safari and sign in there, or use own-shelf on this device only.`;
  const setup=setupError(e);if(setup) return setup;
  if(c==='auth/network-request-failed') return 'No connection. Try again when you’re online.';
  if(c==='own/home-screen') return 'Google sign-in doesn’t work in the home-screen app yet. '+safari;
  // any other failure there, such as a return without an account: Firebase's helper shows errors like
  // "missing initial state" on its own page, so the app only sees the user come back signed out
  if(homeScreen()) return 'Google sign-in didn’t finish in the home-screen app'+(c.startsWith('auth/')?` (${c})`:'')+'. '+safari;
  if(c==='auth/popup-blocked') return 'The sign-in window was blocked. Allow pop-ups for this site, then try again.';
  if(c==='own/no-result') return 'Google sign-in didn’t finish. Try again.';
  return 'Sign-in didn’t work'+(c?` (${c})`:'')+'.';
}
// On the sign-in screen, now or once boot opens it; otherwise in Settings, where the other sign-in button is.
function authError(e){
  console.warn('Sign-in:',e);
  const m=authMessage(e);
  if(!$('#signin').classList.contains('hidden')) siErr(m);
  else if(DB){openSettings();setErr(m);}
  else siNote=m;
}
async function signIn(){
  if(!fb){toast('Sign-in isn’t available right now. Check your connection and reload.');return;}
  siErr('');
  const p=new fb.A.GoogleAuthProvider();p.setCustomParameters({prompt:'select_account'}); // always let Google ask which account
  if(homeScreen()) return authHere?redirectSignIn(p):authError({code:'own/home-screen'});
  try{await fb.A.signInWithPopup(fb.auth,p,fb.A.browserPopupRedirectResolver);}
  catch(e){
    if(e.code==='auth/popup-blocked'&&authHere) return redirectSignIn(p); // elsewhere a redirect comes back signed out
    if(e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request') authError(e);
  }
}
// Leaves the page. The time it left lets boot report a return without an account, once, instead of
// showing a plain sign-in screen that invites the same redirect again.
async function redirectSignIn(p){
  ls.set('redirectAt',Date.now());
  try{await fb.A.signInWithRedirect(fb.auth,p,fb.A.browserPopupRedirectResolver);}catch(e){ls.set('redirectAt',null);authError(e);}
}
async function signOut(){
  if(DOC){keepPos();await saveState(true);}
  if(DB) await DB.flush();
  closeModal('#setM');
  await fb.A.signOut(fb.auth); // onAuthStateChanged shows the sign-in screen
  if(pagesApp){pagesUser=null;fb.A.updateCurrentUser(pagesApp.auth,null).catch(()=>{});}
}
$('#siGoogle').onclick=signIn;
$('#siLocal').onclick=()=>{ls.set('mode','local');startLocal();};
$('#signIn').onclick=()=>{closeModal('#setM');signIn();};
$('#signOut').onclick=signOut;

/* ================= deep links: ?add=, ?url=, ?text= (iOS Shortcut, Android share), ?study=1 ================= */
function readDeepLink(){
  const raw=new URLSearchParams(location.search);const v=raw.get('add')||raw.get('url')||raw.get('text')||'';
  if(!v.trim()&&!raw.has('study')&&raw.get('view')==='notebook'&&!raw.get('book')){incoming={route:true};return;} // ?view=notebook
  if(!v.trim()){if(raw.has('study'))incoming={study:true};else if(raw.get('book')||raw.get('shelf')||raw.get('view')==='anime')incoming={route:true};return;}
  const url=firstUrl(v);incoming=url?{url}:{text:v};
}
async function runIncoming(){
  const x=incoming;incoming=null;if(!x) return;
  if(x.route){await applyRoute();return;} // the address stays, as it's the page's own
  const q=new URLSearchParams(location.search);['add','url','text','title','study'].forEach(k=>q.delete(k));
  history.replaceState(null,'',location.pathname+(q.toString()?'?'+q:'')+location.hash);
  if(x.study){openStudy();return;}
  if(x.url) await addLink(x.url);
  else{openImport();await insertClip('',x.text,[]);}
}
// A link fetched in a fresh Add dialog and its book added straight away (a deep link, the shelf's Paste); an error
// stays in the dialog.
async function addLink(url){openImport();$('#link').value=url;if(await importLink(url)) $('#impGo').click();}

/* ================= direct links: ?book=<id>, ?shelf=<id>, and the browser's Back and Forward ================= */
// The address bar says where we are: apply it. A removed book, a shelf that's gone or another account's link says so
// and shows the shelf. It runs for a link at boot (after sign-in, as the address stays until then) and on popstate.
async function applyRoute(){
  const q=new URLSearchParams(location.search),b=q.get('book');let s=q.get('shelf');
  if(q.get('view')==='anime'&&!b){ // ?view=anime: the Anime page (a link, or Forward to it)
    if(DOC){keepPos();await saveState(true);closeStateWatch();DOC=null;ST=null;HL=[];}
    await AN.route(q.get('show'));return; // the list, or one show's page (?show=<id>); on the list already, Back from a page leaves it as it is
  }
  if(q.get('view')==='notebook'&&!b){ // ?view=notebook: the Notebook (a link, or Back to it from a book)
    if(DOC){keepPos();await saveState(true);closeStateWatch();DOC=null;ST=null;HL=[];}
    await openNotebook({route:true,nav:'none',y:history.state&&history.state.y});return;
  }
  if(AN.isOpen()&&!b){shelfOnly=s&&shelves().some(x=>x.id===s)?s:null;await goShelf(true);return;} // Back from the Anime page
  if(b){
    if(DOC&&DOC.id===b) return;
    if(META.some(m=>m.id===b)){if(await openBook(b,{nav:'none'})===false) return;}
    else toast("That book isn’t on your shelf");
    if(DOC&&DOC.id===b) return;
    history.replaceState(null,'',shelfUrl());
    if(DOC) await goShelf(true); else if(onShelf()) renderShelf();
    return;
  }
  if(nbShown()&&!b){shelfOnly=s&&shelves().some(x=>x.id===s)?s:null;await goShelf(true);return;} // Back from the Notebook
  if(s&&!shelves().some(x=>x.id===s)){toast("That shelf isn’t on your shelf");s=null;history.replaceState(null,'',location.pathname);}
  shelfOnly=s||null;
  if(DOC) await goShelf(true); else if(onShelf()) renderShelf();
}
// Back or Forward with a dialog open closes it first (as Escape does: Details saves), then moves.
addEventListener('popstate',async()=>{
  if(!DB) return;
  cancelOpen(); // Back while a book loads gives that book up
  document.querySelectorAll('.modal:not(.hidden)').forEach(dismiss);
  const left=SRCH.on&&!(history.state&&history.state.own==='search'); // Back from the results: the box clears
  if(left){SRCH.on=false;$('#q').value='';syncClear();}
  await applyRoute();
  if(left&&onShelf()){lzDown(SRCH.y);scrollTo(0,SRCH.y);}
});

/* ================= keep changes when the tab is hidden or closed ================= */
// Everything goes out before the first await: marks already went with their change; this sends the plain fields and flushes the store's queue.
function persist(){
  syFlush();
  if(DOC&&ST){keepPos();clearTimeout(stT);saveFields();saveMeta();}
  if(DB) DB.flush();
}
addEventListener('pagehide',persist);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden') persist();});

/* ================= version ================= */
// The running version is the one the worker that served this page holds (VERSION in sw.js), shown at the bottom of
// Settings. A newer worker taking over (controllerchange, after its install fetched the whole shell) means a new version
// is downloaded: a note with Reload, in a toast and in Settings. iOS resumes a home-screen app without loading it again,
// so no update check runs then: the app asks for one itself whenever it comes back into view (at most once a minute).
let APPV='',NEWV=false;
function swVersion(w){return new Promise(res=>{
  if(!w) return res('');
  const c=new MessageChannel(),t=setTimeout(()=>res(''),2000);
  c.port1.onmessage=e=>{clearTimeout(t);res(String(e.data||''));};
  try{w.postMessage('version',[c.port2]);}catch(e){clearTimeout(t);res('');}
});}
function showVersion(){ // Settings' first line and the shelf's footer say the same
  for(const [sel,id,cls] of [['#sVersion','sReload','btn ghost'],['#shVer','shReload','sh-reload']]){
    const el=$(sel);if(!el) continue;
    el.innerHTML=(APPV?`Version ${esc(APPV)}`:'')+(NEWV?`${APPV?' · ':''}A new version is ready <button type="button" class="${cls}" id="${id}">Reload</button>`:'');
    const b=$('#'+id);if(b) b.onclick=()=>location.reload();
  }
}
// A new version that takes control reloads the page by itself when nobody is mid-task: at once while the app is fresh
// (found within FRESH_MS of loading or of the last return, before any tap, key or typing), else the next time it comes back on screen. Otherwise
// the toast's Reload stays. Once per version (sessionStorage); never with a field focused, a dialog open, moments being added, or a backup or restore under way.
let touched=false,PENDV='',shownAt=Date.now();
for(const ev of ['pointerdown','keydown','input']) addEventListener(ev,()=>{touched=true;},true);
const busyNow=()=>{
  const a=document.activeElement;
  return !!(a&&(/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)||a.isContentEditable))||!!document.querySelector('.modal:not(.hidden)')||AN.isBusy()||BK.busy||RS.busy;
};
function autoReload(resumed){
  if(!NEWV) return false;
  let done=null;try{done=sessionStorage.getItem('upwind:reloadedFor');}catch(e){}
  if(!reloadNow({version:PENDV,doneFor:done,touched,sinceShown:Date.now()-shownAt,resumed,busy:busyNow()})) return false;
  try{sessionStorage.setItem('upwind:reloadedFor',PENDV);}catch(e){return false;} // no marker, no reload: it could loop
  persist(); // the store's queue goes out first (pagehide would too)
  location.reload();
  return true;
}
function swSetup(){
  if(!('serviceWorker' in navigator&&isSecureContext)) return;
  const sw=navigator.serviceWorker,had=!!sw.controller;
  sw.register('sw.js').then(reg=>{
    const warm=()=>{if(navigator.onLine!==false&&reg.active) reg.active.postMessage('warm');}; // the worker stores the SDK, fonts and scripts not stored yet
    if(sw.ready) sw.ready.then(warm,()=>{});addEventListener('online',warm);
    let last=Date.now();
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-last>60000){last=Date.now();reg.update().catch(()=>{});}});
  }).catch(()=>{});
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState!=='visible') return;
    autoReload(true);touched=false;shownAt=Date.now(); // a pending version reloads before anything is done; else the page counts as fresh again
  });
  swVersion(sw.controller).then(v=>{APPV=v;showVersion();});
  sw.addEventListener('controllerchange',async()=>{
    if(!had||NEWV){if(!had) swVersion(sw.controller).then(v=>{APPV=v;showVersion();});return;} // the first install serves this same version
    NEWV=true;showVersion();
    PENDV=(await swVersion(sw.controller))||'?';
    if(autoReload(false)) return;
    toast('A new version of own-shelf is ready',{label:'Reload',run:()=>location.reload()});toastWait(60000);
  });
}

/* ================= boot ================= */
(async function(){
  readDeepLink();
  swSetup();
  const local=ls.get('mode',null)==='local';
  if(local) startLocal();
  let fbErr=null;
  try{fb=await loadFirebase();}catch(e){console.warn('Firebase did not load',e);fb=null;fbErr=e;}
  if(!fb){if(!local) showSignin(setupError(fbErr)||'Sign-in isn’t available right now (offline?). You can still use own-shelf on this device only.');return;}
  const left=ls.get('redirectAt',0);ls.set('redirectAt',null); // a redirect sign-in this app started
  if(left){ // coming back from a redirect sign-in: its result first, as the default Auth would; otherwise no helper page is loaded
    try{const r=await fb.A.getRedirectResult(fb.auth,fb.A.browserPopupRedirectResolver);if(!r&&Date.now()-left<6e5&&!fb.auth.currentUser) authError({code:'own/no-result'});}catch(e){authError(e);}
  }
  fb.A.onAuthStateChanged(fb.auth,user=>{
    if(user) startCloud(user);
    else if(ls.get('mode',null)==='local'){if(!DB||DB.kind!=='local') startLocal();}
    else showSignin();
  });
})();
