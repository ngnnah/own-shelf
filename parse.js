// ===== PARSE START =====
const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
const MON_RE='(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
function monthIdx(s){s=s.toLowerCase().replace('.','');return MONTHS.findIndex(m=>m.startsWith(s.slice(0,3)));}
function parseDate(s){
  if(!s) return '';
  s=String(s).trim();
  let m=s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/); if(m) return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
  m=s.match(new RegExp('('+MON_RE+')\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})','i')); if(m) return `${m[3]}-${String(monthIdx(m[1])+1).padStart(2,'0')}-${m[2].padStart(2,'0')}`;
  m=s.match(new RegExp('(\\d{1,2})\\s+('+MON_RE+'),?\\s+(\\d{4})','i')); if(m) return `${m[3]}-${String(monthIdx(m[2])+1).padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  m=s.match(new RegExp('('+MON_RE+'),?\\s+(\\d{4})','i')); if(m) return `${m[2]}-${String(monthIdx(m[1])+1).padStart(2,'0')}-01`;
  m=s.match(/\b(1[5-9]\d\d|20\d\d)\b/); if(m) return `${m[1]}-01-01`;
  return '';
}
function isDateLine(t){
  t=t.trim(); if(t.length>48) return false;
  const core=t.replace(/^(published|posted|updated|written|last updated|date)\s*(on|:)?\s*/i,'').replace(/[.]$/,'');
  return new RegExp('^(?:'+MON_RE+'\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\s+'+MON_RE+',?\\s+\\d{4}|'+MON_RE+',?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})$','i').test(core);
}
// Lower case, no accents (đ as d): how searches and topics compare text.
function nbFold(s){return String(s==null?'':s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');}
/* ---------- the commonplace book ---------- */
// An entry's topics: its #hashtags. # then a letter, then letters, digits, - or _ (any script; a trailing - or _ isn't
// part of it), not after a letter, digit, / or & (so "# Title", a link's #fragment and "&#39;" don't count).
// tagSpans(text) → [{at, end, key, label}] for every #tag in the text, where it sits (the cards make them tappable).
// tagsOf(text) → [{key, label}], each topic once, in the order first written: key is folded for matching, label as first written.
function tagSpans(text){
  const out=[];
  for(const m of String(text||'').matchAll(/(?<![\p{L}\p{M}\p{N}\/&])#(\p{L}(?:[\p{L}\p{M}\p{N}_-]*[\p{L}\p{M}\p{N}])?)/gu))
    out.push({at:m.index,end:m.index+m[0].length,key:nbFold(m[1]),label:m[1]});
  return out;
}
function tagsOf(text){
  const out=[],seen=new Set();
  for(const t of tagSpans(text)) if(!seen.has(t.key)){seen.add(t.key);out.push({key:t.key,label:t.label});}
  return out;
}
// A paste whose first non-empty line is a date on its own ("March 3, 2024", "3 March 2024", "2024-03-03", "March 2024")
// → {date: 'YYYY-MM-DD', text: the rest, without leading blank lines}; else {date: '', text} unchanged. A paste that is
// only the date stays text.
function pastedDate(text){
  text=String(text||'');
  const lines=text.split('\n'),i=lines.findIndex(l=>l.trim());
  if(i<0||!isDateLine(lines[i])) return {date:'',text};
  const rest=lines.slice(i+1).join('\n').replace(/^(\s*\n)+/,'');
  return rest.trim()?{date:parseDate(lines[i]),text:rest}:{date:'',text};
}
/* ---------- a web page's publish date (link import) ---------- */
// Readability 0.5.0's publishedTime reads only the first schema.org JSON-LD article (its "@context" exactly
// "http(s)://schema.org", "@type" a string) and <meta property="article:published_time"> (og:article:… too).
// pageDate is the fallback for the rest, never a modified date, in this order: JSON-LD datePublished or dateCreated
// (any script, arrays, @graph, mainEntity; articles before web pages), publish-date meta tags, a date on the page
// marked as published or next to the title (not in a sidebar, comments or related links), then a date in the link,
// which comes last because it can be the day the piece was started (BBC Future). → "October 30, 2026", "October 2026"
// when only the month is known, or ''. Run it on a document Readability hasn't changed (it removes the scripts).
// y, m, d → that date as link import writes it ("October 30, 2026"; no day: "October 2026"), or '' when it can't
// be a publish date: before 1900, more than a day ahead, or no such day.
function dateOut(y,m,d){
  y=+y;m=+m;d=+(d||0);
  if(y<1900||m<1||m>12||d>new Date(y,m,0).getDate()||new Date(y,m-1,d||1)-Date.now()>864e5) return '';
  const mon=MONTHS[m-1][0].toUpperCase()+MONTHS[m-1].slice(1);
  return d?`${mon} ${d}, ${y}`:`${mon} ${y}`;
}
// A date as pages write it: ISO (time and zone ignored: the date the page gives), 2026/10/30, 20261030, "Oct 30, 2026",
// "30 October 2026", "Fri, 30 Oct 2026 …", "October 2026", 2026-10. A year alone isn't enough.
function dateText(s){
  s=String(s||'').trim();let m;
  if((m=s.match(/(?:^|\D)(\d{4})([-/.])(\d{1,2})(?:\2(\d{1,2}))?(?!\d)/))) return dateOut(m[1],m[3],m[4]);
  if((m=s.match(/^(\d{4})(\d\d)(\d\d)(?:T|$)/))) return dateOut(m[1],m[2],m[3]);
  if((m=s.match(new RegExp('\\b('+MON_RE+')\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b','i')))) return dateOut(m[3],monthIdx(m[1])+1,m[2]);
  if((m=s.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?('+MON_RE+'),?\\s+(\\d{4})\\b','i')))) return dateOut(m[3],monthIdx(m[2])+1,m[1]);
  if((m=s.match(new RegExp('\\b('+MON_RE+'),?\\s+(\\d{4})\\b','i')))) return dateOut(m[2],monthIdx(m[1])+1);
  return '';
}
// Parsed JSON-LD (an object, an array of them, or of whole scripts) → its publish dates, article nodes first.
const LD_ARTICLE=/(?:Article|Posting|^Report|^APIReference)$/;
function ldDates(json){
  const nodes=[],walk=v=>{if(Array.isArray(v)) v.forEach(walk);else if(v&&typeof v==='object'){nodes.push(v);walk(v['@graph']);walk(v.mainEntity);}};
  walk(json);
  const types=n=>[].concat(n['@type']||[]).map(t=>String(t).replace(/^.*[/#:]/,'')),
    str=v=>typeof v==='string'?v:Array.isArray(v)?str(v[0]):v&&typeof v==='object'?str(v['@value']):'',
    of=re=>nodes.filter(n=>types(n).some(t=>re.test(t))).map(n=>str(n.datePublished)||str(n.dateCreated));
  return [...of(LD_ARTICLE),...of(/Page$/)].filter(Boolean);
}
// Meta tags (property, name or itemprop) that hold a publish date, most specific first.
const META_DATES=['article:published_time','og:article:published_time','og:published_time','published_time','article:published',
  'datepublished','parsely-pub-date','sailthru.date','citation_publication_date','citation_date','citation_online_date',
  'prism.publicationdate','dc.date.issued','dcterms.issued','dc.date.created','dcterms.created','dc.date','dcterms.date',
  'date','pubdate','publishdate','publish-date','publish_date','publication_date'];
// A link's path → the date in it: /2026/10/30/, /2026/Oct/30/, -2026-10-30-, /20261030- (BBC), then /2026/10/ (a month).
function urlDate(url){
  const p=String(url||'').replace(/^[a-z][\w+.-]*:\/\/[^/?#]*/i,'').split(/[?#]/)[0],Y='((?:19|20)\\d\\d)',end='(?=$|[/_.-])',mon=new RegExp('^'+MON_RE+'$','i');let m;
  if((m=p.match(new RegExp('/'+Y+'/(\\d{1,2})/(\\d{1,2})(?=/|$)')))&&dateOut(m[1],m[2],m[3])) return dateOut(m[1],m[2],m[3]);
  if((m=p.match(new RegExp('/'+Y+'/([a-z]{3,9})/(\\d{1,2})(?=/|$)','i')))&&mon.test(m[2])) return dateOut(m[1],monthIdx(m[2])+1,m[3]);
  if((m=p.match(new RegExp('(?:^|[/_-])'+Y+'-?(\\d\\d)-?(\\d\\d)'+end)))&&dateOut(m[1],m[2],m[3])) return dateOut(m[1],m[2],m[3]);
  if((m=p.match(new RegExp('/'+Y+'/(\\d{1,2})(?=/|$)')))) return dateOut(m[1],m[2]);
  return '';
}
// Where a date belongs to something else: a sidebar, navigation, the page's footer, comments, related links.
const DATE_OFF=/comment(?!ary)|related|sidebar|recommend|popular|trending|teaser|promo|widget|repl(?:y|ies)|discuss|more-?stories|read-?next|newsletter/i;
const DATE_CLASS=/(?:^|[\s_-])(?:date(?:line)?|pubdate|published)(?=$|[\s_-])/i;
function pageDate(doc,url){
  const h1s=[...doc.querySelectorAll('h1')].filter(h=>!h.closest('aside,nav,[hidden]')),r=doc.createRange();
  // off: inside an aside, a nav, the page's footer or something hidden, or under a sidebar, comments or related links
  // (their class or id); ancestors that also hold the title are the page's own wrappers ("has-sidebar") and don't count
  const off=el=>{
    if(el.closest('aside,nav,[hidden],[role=complementary],[role=navigation]')) return true;
    const f=el.closest('footer,[role=contentinfo]');if(f&&!f.closest('article')) return true;
    for(let a=el.parentElement;a&&a!==doc.body&&!h1s.some(h=>a.contains(h));a=a.parentElement)
      if(DATE_OFF.test((a.getAttribute('class')||'')+' '+a.id)) return true;
    return false;
  };
  const scripts=[...doc.querySelectorAll('script[type="application/ld+json" i]')].map(s=>{
    try{return JSON.parse(s.textContent.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g,''));}catch(e){return null;}
  });
  const metas={};
  doc.querySelectorAll('meta[content]').forEach(m=>{
    if(doc.body&&doc.body.contains(m)&&off(m)) return; // microdata in the body can be a comment's
    for(const a of ['property','name','itemprop']){const k=(m.getAttribute(a)||'').trim().toLowerCase();if(k&&!(k in metas)) metas[k]=m.getAttribute('content');}
  });
  // On the page: <time>, itemprop=datePublished, and short elements with a date class ("date", "post-date",
  // "dateline"); first those marked as published, then those by the title: in its <header>, under 800 letters of text
  // below it (a long standfirst, as Martin Fowler's abstracts, comes first) or 200 above. Never one marked or
  // labelled as updated.
  const marks=el=>[el,el.parentElement].map(e=>e?[e.getAttribute('class'),e.id,e.getAttribute('itemprop')].join(' '):'').join(' ');
  let tl;const times=()=>tl||(tl=[...doc.querySelectorAll('time,[itemprop~="datePublished"]:not(meta),[class*="date" i],[id*="date" i]')].filter(el=>{
    if(!el.matches('time,[itemprop~="datePublished"]')&&(!DATE_CLASS.test(el.getAttribute('class')||'')&&!DATE_CLASS.test(el.id)||el.textContent.trim().length>80)) return false;
    if(off(el)||/modif|updat|revis/i.test(marks(el))||/^\W*(?:last\s+)?(?:updated|modified|revised|edited)\b/i.test(el.textContent)) return false;
    r.selectNodeContents(el.parentElement);r.setEndBefore(el);
    return !/(?:updated|modified|revised|edited)\W*(?:on|at)?\W*$/i.test(r.toString());
  }));
  const marked=el=>el.matches('[itemprop~="datePublished"],[pubdate]')||/publish|posted|pub-?date|dateline/i.test(marks(el));
  const near=el=>h1s.some(h=>{
    if(h.closest('header')&&h.closest('header').contains(el)) return true;
    const after=h.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING;
    if(after){r.setStartAfter(h);r.setEndBefore(el);}else{r.setStartAfter(el);r.setEndBefore(h);}
    return textKey(r.toString()).length<(after?800:200);
  });
  // its text nodes joined with spaces: Al Jazeera's "Published On 4 Nov 2026" and "4 Nov 2026" are two spans
  const value=el=>el.getAttribute('datetime')||el.getAttribute('content')||[...el.childNodes].map(n=>n.nodeType===1?value(n):n.nodeType===3?n.nodeValue:'').join(' ');
  // the sources in order, each looked at only if those before found no full date: the first date with its day wins,
  // else the first with only a month (Nature's citation_publication_date is "2026/10", its JSON-LD has the day)
  const sources=[()=>ldDates(scripts),()=>META_DATES.map(k=>metas[k]),()=>times().filter(marked).map(value),
    ()=>times().filter(el=>!marked(el)&&near(el)).map(value),()=>[urlDate(url)]];
  let month='';
  for(const s of sources) for(const v of s()){const d=dateText(v);if(d.includes(',')) return d;month=month||d;}
  return month;
}
const BULLET=/^[•●▪◦‣■□➢►✓✔–]\s*/;

/* ---------- PDF ---------- */
function linesFromPages(pages){
  let lines=[];
  pages.forEach((items,pi)=>{
    const rows=[];
    items.forEach(it=>{
      if(!it.str || !it.str.trim()) return;
      const x=it.transform[4], y=it.transform[5], h=Math.abs(it.transform[3])||it.height||10;
      let row=rows.find(r=>Math.abs(r.y-y)<Math.max(2,h*0.35));
      if(!row){row={y,h,items:[]};rows.push(row);}
      row.items.push({x,w:it.width||0,s:it.str,h});
    });
    rows.sort((a,b)=>b.y-a.y);
    rows.forEach(r=>{
      r.items.sort((a,b)=>a.x-b.x);
      let txt='',end=null;
      r.items.forEach(i=>{
        if(end!==null){const gap=i.x-end; if(gap>i.h*0.15 && !/\s$/.test(txt) && !/^\s/.test(i.s)) txt+=' ';}
        txt+=i.s; end=i.x+i.w;
      });
      txt=txt.replace(/\s+/g,' ').trim();
      if(!txt) return;
      lines.push({page:pi,x:r.items[0].x,y:r.y,h:r.h,right:end,text:txt});
    });
  });
  // repeated headers / footers + page numbers
  let source='',titleHint='';
  const nPages=pages.length;
  if(nPages>=2){
    const freq={};
    for(let p=0;p<nPages;p++){
      const pl=lines.filter(l=>l.page===p); const edge=[...pl.slice(0,2),...pl.slice(-2)];
      new Set(edge.map(l=>l.text.replace(/\d+/g,'#'))).forEach(k=>freq[k]=(freq[k]||0)+1);
    }
    const need=Math.max(2,Math.ceil(nPages*0.5));
    lines=lines.filter((l,i)=>{
      const pl=lines.filter(x=>x.page===l.page); const idx=pl.indexOf(l);
      const atEdge=idx<2||idx>=pl.length-2;
      const k=l.text.replace(/\d+/g,'#');
      if(atEdge && (freq[k]>=need || /^(page\s*)?\d+(\s*(\/|of)\s*\d+)?$/i.test(l.text))){
        const u=l.text.match(/https?:\/\/\S+/); if(u&&!source) source=u[0];
        const hd=l.text.match(/^\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s*(?:[AP]M)?\s+(.+)$/i); if(hd&&!titleHint) titleHint=hd[1].trim();
        return false;
      }
      return true;
    });
  }
  // keep the main text column
  const counts={};
  lines.filter(l=>l.text.length>40).forEach(l=>{const k=Math.round(l.x/4)*4;counts[k]=(counts[k]||0)+1;});
  let left=null,best=0;for(const k in counts){if(counts[k]>best){best=counts[k];left=+k;}}
  if(left!==null) lines=lines.filter(l=>l.x>=left-14);
  return {lines,source,titleHint};
}
function blocksFromLines(lines){
  if(!lines.length) return [];
  const gaps=[];
  for(let i=1;i<lines.length;i++){ if(lines[i].page===lines[i-1].page){const g=lines[i-1].y-lines[i].y; if(g>0) gaps.push(g);} }
  gaps.sort((a,b)=>a-b);
  const lh=gaps.length?gaps[Math.floor(gaps.length*0.3)]:12;
  const rights=lines.map(l=>l.right).sort((a,b)=>a-b);
  const maxRight=rights[Math.floor(rights.length*0.9)]||0;
  const out=[];let cur=null;
  lines.forEach((l,i)=>{
    let text=l.text, li=null;
    const prev=lines[i-1];
    if(BULLET.test(text)){li='ul';text=text.replace(BULLET,'');}
    else if(/^\d{1,2}[.)]\s+\S/.test(text) && cur && (cur.list==='ol' || /:$/.test(prev?prev.text:''))){li='ol';}
    if(!cur){cur={t:li?'li':'p',list:li||undefined,depth:0,text,brk:false};out.push(cur);return;}
    let newPara=!!li,brk=false;
    if(l.page===prev.page){const g=prev.y-l.y; if(g>lh*1.45) newPara=true; if(g>lh*3.2) brk=true;}
    else{
      const full=prev.right>=maxRight*0.86, terminal=/[.?!:"”)\]]$/.test(prev.text), lower=/^[a-z]/.test(text);
      if(!(lower||(full&&!terminal))) newPara=true;
    }
    if(newPara){
      if(li==='ol'){const m=text.match(/^(\d{1,2})[.)]\s+/); text=text.slice(m[0].length); cur={t:'li',list:'ol',depth:0,num:+m[1],text,brk};}
      else cur={t:li?'li':'p',list:li||undefined,depth:0,text,brk};
      out.push(cur);
    } else {
      if(/-$/.test(cur.text) && /^[A-Za-z]/.test(text)) cur.text+=text; else cur.text+=' '+text;
    }
  });
  out.forEach(b=>{b.marks=autoLinks(b.text);});
  return out;
}
function autoLinks(text){
  const marks=[];const re=/https?:\/\/[^\s<>()"]+[^\s<>().,;:!?'"]/g;let m;
  while((m=re.exec(text))) marks.push({k:'a',s:m.index,e:m.index+m[0].length,href:m[0]});
  return marks;
}

/* ---------- Markdown / plain text ---------- */
function inlineMD(str,note){
  // note: the highlight-note dialect: only <u>, **, *, ***; marks keep their raw `inner` so they can nest
  let text='';const marks=[];
  const re=note
    ?/(<u>(.+?)<\/u>)|(\*\*\*([^*]+)\*\*\*)|(\*\*((?:[^*]|\*[^*\n]+\*)+)\*\*)|(\*([^*\s](?:[^*]|\*\*[^*]+\*\*)*?)\*(?!\*))/g
    :/(`([^`]+)`)|(\*\*([^*]+)\*\*)|(__([^_]+)__)|(\*([^*\s][^*]*?)\*)|(\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\))|(https?:\/\/[^\s<>()"]+[^\s<>().,;:!?'"])|(<u>(.+?)<\/u>)/g;
  let last=0,m;
  while((m=re.exec(str))){
    text+=str.slice(last,m.index); const s=text.length;
    if(note){
      const k=m[1]?'u':m[3]?'bi':m[5]?'b':'i',inner=m[2]||m[4]||m[6]||m[8];
      text+=inner;marks.push({k,s,e:text.length,inner});
    }
    else if(m[1]){text+=m[2];marks.push({k:'code',s,e:text.length});}
    else if(m[3]||m[5]){text+=(m[4]||m[6]);marks.push({k:'b',s,e:text.length});}
    else if(m[7]){text+=m[8];marks.push({k:'i',s,e:text.length});}
    else if(m[9]){text+=m[10];marks.push({k:'a',s,e:text.length,href:m[11]});}
    else if(m[12]){text+=m[12];marks.push({k:'a',s,e:text.length,href:m[12]});}
    else if(m[13]){text+=m[14];marks.push({k:'u',s,e:text.length});} // the exact pair <u>…</u>, as in notes
    last=m.index+m[0].length;
  }
  text+=str.slice(last);
  return {text,marks};
}
/* ---------- Highlight notes: Markdown subset (**bold**, *italic*, <u>underline</u>, \n) ---------- */
function noteFmt(md,html){
  const X=t=>html?String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'):t;
  const TAG={u:['<u>','</u>'],b:['<b>','</b>'],i:['<i>','</i>'],bi:['<b><i>','</i></b>']};
  const line=str=>{
    const r=inlineMD(str,true);let o='',p=0;
    r.marks.forEach(m=>{o+=X(r.text.slice(p,m.s));const t=TAG[m.k],inner=line(m.inner);o+=html?t[0]+inner+t[1]:inner;p=m.e;});
    return o+X(r.text.slice(p));
  };
  return String(md==null?'':md).replace(/\r/g,'').split('\n').map(line).join(html?'<br>':'\n');
}
function noteHTML(md){return noteFmt(md,true);}
function noteText(md){return noteFmt(md,false);}
function editorToNote(html){
  const ent={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
  const dec=t=>t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi,(a,n)=>{
    if(n[0]==='#'){const c=n[1].toLowerCase()==='x'?parseInt(n.slice(2),16):parseInt(n.slice(1),10);return c===160?' ':String.fromCodePoint(c);}
    const v=ent[n.toLowerCase()];return v===undefined?a:v;}).replace(/\u00a0/g,' ');
  const BLOCK=/^(div|p|li|ul|ol|h[1-6]|blockquote|pre|tr)$/;
  const segs=[];let atStart=true,need=false;
  const nl=()=>{segs.push({nl:1});atStart=true;need=false;};
  const text=(t,f)=>{if(need&&!atStart)nl();need=false;t.split('\n').forEach((x,i)=>{if(i)nl();if(x){segs.push({t:x,u:f.u,b:f.b,i:f.i});atStart=false;}});};
  const st=[{f:{u:0,b:0,i:0},tag:''}];let skip=0;
  const re=/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)|</g;let m;
  const flags=(tag,attr,f)=>{
    const g={u:f.u,b:f.b,i:f.i};const style=((attr.match(/style\s*=\s*(?:"([^"]*)"|'([^']*)')/i)||[])[1]||(attr.match(/style\s*=\s*'([^']*)'/i)||[])[1]||'').toLowerCase().replace(/\s+/g,'');
    if(tag==='b'||tag==='strong')g.b=1;if(tag==='i'||tag==='em')g.i=1;if(tag==='u')g.u=1;
    if(/font-weight:(bold|bolder|[6-9]00)/.test(style))g.b=1;else if(/font-weight:(normal|[1-5]00)/.test(style))g.b=0;
    if(/font-style:(italic|oblique)/.test(style))g.i=1;else if(/font-style:normal/.test(style))g.i=0;
    if(/text-decoration(-line)?:[^;]*underline/.test(style))g.u=1;
    return g;};
  while((m=re.exec(html==null?'':String(html)))){
    if(m[2]){
      const tag=m[2].toLowerCase(),top=st[st.length-1];
      if(m[1]){ // close: pop to the matching open tag, if any
        for(let k=st.length-1;k>0;k--)if(st[k].tag===tag){while(st.length>k){const x=st.pop();if(x.skip)skip--;if(BLOCK.test(x.tag))need=true;}break;}
      }else if(tag==='br'){if(!skip){if(need&&!atStart)nl();need=false;nl();}}
      else if(/\/\s*$/.test(m[3])||/^(img|hr|input|meta|link|wbr)$/.test(tag)){if(tag==='hr')need=true;}
      else{
        if(BLOCK.test(tag)&&!atStart)need=true;
        const sk=/^(script|style|head|title)$/.test(tag)?1:0;if(sk)skip++;
        st.push({f:flags(tag,m[3],top.f),tag,skip:sk});
      }
    }else if(m[4]&&!skip)text(dec(m[4]),st[st.length-1].f);
  }
  while(segs.length&&segs[segs.length-1].nl)segs.pop();
  const emit=(list,lv)=>{ // nest u, then b, then i; whitespace stays outside a mark, empty marks vanish
    if(lv===3)return list.map(x=>x.nl?'\n':x.t).join('');
    const key='ubi'[lv];let o='',k=0;
    while(k<list.length){
      const on=!list[k].nl&&list[k][key];let j=k;
      while(j<list.length&&(list[j].nl?!on&&true:!!list[j][key]===!!on))j++;
      const inner=emit(list.slice(k,j),lv+1);
      if(!on)o+=inner;
      else{const lead=inner.match(/^\s*/)[0],core=inner.trim(),tail=inner.slice(lead.length+core.length);
        const w=key==='u'?['<u>','</u>']:key==='b'?['**','**']:['*','*'];
        o+=core?lead+w[0]+core+w[1]+tail:inner;}
      k=j;
    }
    return o;};
  return emit(segs,0);
}
function mdToBlocks(raw){
  const lines=raw.replace(/\r/g,'').replace(/\u00a0/g,' ').split('\n');
  const hasBlank=lines.some((l,i)=>!l.trim()&&i>0&&i<lines.length-1);
  const out=[];let para=null,blank=0,code=null;
  const flush=()=>{if(para){const r=inlineMD(para.raw.replace(/\s+/g,' ').trim());if(r.text){para.text=r.text;para.marks=r.marks;delete para.raw;out.push(para);}}para=null;};
  lines.forEach(line=>{
    if(/^\s*```/.test(line)){ if(code){out.push(code);code=null;} else {flush();code={t:'code',text:'',marks:[]};} return; }
    if(code){code.text+=(code.text?'\n':'')+line;return;}
    if(!line.trim()){flush();blank++;return;}
    const brk=blank>=2; blank=0;
    let m;
    if((m=line.match(/^(#{1,6})\s+(.*)$/))){flush();const r=inlineMD(m[2].replace(/#+\s*$/,'').trim());out.push({t:'h',level:m[1].length,text:r.text,marks:r.marks,brk});return;}
    if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)){flush();out.push({t:'hr'});return;}
    if((m=line.match(/^\s*!\[([^\]]*)\]\(((?:https?:|data:image\/)[^)\s]+)\)\s*$/))){flush();out.push({t:'img',src:m[2],alt:m[1]});return;}
    if((m=line.match(/^(\s*)([-*+•●▪◦]|(\d{1,3})[.)])\s+(.*)$/))){
      flush();const depth=Math.min(4,Math.floor(m[1].replace(/\t/g,'  ').length/2));
      para={t:'li',list:m[3]?'ol':'ul',num:m[3]?+m[3]:undefined,depth,raw:m[4],brk};
      if(!hasBlank) flush();
      return;
    }
    if((m=line.match(/^\s*>\s?(.*)$/))){ if(para&&para.t==='quote') para.raw+=' '+m[1]; else {flush();para={t:'quote',raw:m[1],brk};} if(!hasBlank) flush(); return;}
    if(para && hasBlank && para.t!=='quote'){para.raw+=' '+line.trim();return;}
    flush(); para={t:'p',raw:line.trim(),brk}; if(!hasBlank) flush();
  });
  flush(); if(code) out.push(code);
  return out;
}

/* ---------- rich HTML ---------- */
// A lazy-load placeholder: a stand-in picture (BBC, 2026: grey-placeholder.png, class hide-when-no-script) that the page's
// script swaps for the real one, or that sits beside it. Dropped only when a real picture stands beside it in the same
// figure (or the same parent), or in a <noscript> next to it, which is then kept in its place; a lone placeholder stays.
const PLACEHOLDER_SRC=/(^|[\/_.-])(grey|gray|blank|spacer|placeholder|transparent|pixel)[\w.-]*\.(png|gif|jpe?g|webp|svg)(\?|$)|^data:image\/(gif|png);base64,.{0,200}$/i;
function dropPlaceholderImages(dom){
  const isPh=im=>PLACEHOLDER_SRC.test(im.getAttribute('src')||'');
  dom.querySelectorAll('img').forEach(im=>{
    if(!isPh(im)||im.closest('noscript')) return;
    const box=im.closest('figure')||im.parentElement; if(!box) return;
    const real=[...box.querySelectorAll('img')].find(o=>o!==im&&!isPh(o)&&(o.getAttribute('src')||o.getAttribute('data-src')||o.getAttribute('srcset')));
    if(!real) return;
    if(real.closest('noscript')) im.replaceWith(real); else im.remove();
  });
}
function htmlToBlocks(html){
  const dom=new DOMParser().parseFromString(html,'text/html');
  dropPlaceholderImages(dom);
  dom.querySelectorAll('script,style,noscript,iframe,svg,button,nav,form,input,select,textarea,template,object,video,audio,canvas,meta,link').forEach(n=>n.remove());
  // A credit drawn over a picture (BBC, 2026: a <span> beside the <img>, outside the <figcaption>) would read as a
  // stray paragraph and part the caption from its picture. Text in a <figure>, outside its caption, that the caption
  // or a picture's alt text already holds is dropped.
  const pic='img,picture,figcaption';
  dom.querySelectorAll('figure').forEach(fig=>{
    const held=[...fig.querySelectorAll('figcaption,img')].map(e=>textKey(e.tagName==='IMG'?e.alt:e.textContent)).filter(Boolean);
    if(held.length) [...fig.querySelectorAll('*')].filter(e=>!e.matches(pic)&&!e.querySelector(pic)&&!e.closest('figcaption')
      &&e.parentElement.closest('figure')===fig&&(e.parentElement===fig||e.parentElement.querySelector(pic)))
      .forEach(e=>{const k=textKey(e.textContent);if(k&&held.some(h=>h.includes(k))) e.remove();});
  });
  const out=[];let cur=null,quote=0,inLi=0,brRun=0,pendingBrk=false;const lists=[];
  const flush=()=>{
    if(cur){
      const lead=cur.text.length-cur.text.trimStart().length; cur.text=cur.text.trim();
      cur.marks=cur.marks.map(m=>({...m,s:Math.max(0,m.s-lead),e:Math.min(cur.text.length,m.e-lead)})).filter(m=>m.e>m.s);
      if(cur.text){ if(pendingBrk){cur.brk=true;pendingBrk=false;} out.push(cur); }
    }
    cur=null;
  };
  const open=(t,extra)=>{flush();cur=Object.assign({t,text:'',marks:[]},extra||{});};
  const append=(s,f)=>{
    s=s.replace(/[\s\u00a0]+/g,' ');
    if(!cur){ if(!s.trim()) return; cur={t:quote?'quote':'p',text:'',marks:[]}; }
    if((cur.text===''||/\s$/.test(cur.text)) && s.startsWith(' ')) s=s.slice(1);
    if(!s) return;
    if(s.trim()) brRun=0;
    const st=cur.text.length; cur.text+=s; const en=cur.text.length;
    if(f.b) cur.marks.push({k:'b',s:st,e:en}); if(f.i) cur.marks.push({k:'i',s:st,e:en});
    if(f.code) cur.marks.push({k:'code',s:st,e:en}); if(f.a) cur.marks.push({k:'a',s:st,e:en,href:f.a});
  };
  const BLOCK=/^(P|DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|FIGURE|DD|DT|DL|TR|TABLE|TBODY|THEAD|TFOOT|CENTER|ADDRESS|DETAILS|SUMMARY|CAPTION)$/;
  function kids(n,f){ n.childNodes.forEach(c=>walk(c,f)); }
  function walk(n,f){
    if(n.nodeType===3){append(n.nodeValue,f);return;}
    if(n.nodeType!==1) return;
    const tag=n.tagName, st=(n.getAttribute('style')||'').toLowerCase();
    if(n.getAttribute('aria-hidden')==='true'||n.hidden||/display\s*:\s*none/.test(st)) return;
    let g=f;
    const fw=st.match(/font-weight\s*:\s*(\w+)/), fs=st.match(/font-style\s*:\s*(\w+)/);
    let b=f.b,i=f.i;
    if(/^(B|STRONG)$/.test(tag)) b=true;
    if(fw) b=/bold|[6-9]00/.test(fw[1]);
    if(/^(I|EM|CITE)$/.test(tag)) i=true;
    if(fs) i=fs[1]==='italic'||fs[1]==='oblique';
    const code=f.code||/^(CODE|KBD|SAMP|TT)$/.test(tag);
    let a=f.a; if(tag==='A'){const h=n.getAttribute('href')||''; if(/^(https?:|mailto:)/i.test(h)) a=h;}
    if(b!==f.b||i!==f.i||code!==f.code||a!==f.a) g={b,i,code,a};
    if(/^H[1-6]$/.test(tag)){open('h',{level:+tag[1]});kids(n,{...g,b:false});flush();return;}
    if(tag==='UL'||tag==='OL'){flush();lists.push({type:tag==='OL'?'ol':'ul',n:(parseInt(n.getAttribute('start'))||1)-1});kids(n,g);lists.pop();flush();return;}
    if(tag==='LI'){const L=lists[lists.length-1]||{type:'ul',n:0};L.n++;open('li',{list:L.type,depth:Math.max(0,lists.length-1),num:L.n});inLi++;kids(n,g);inLi--;flush();return;}
    if(tag==='BLOCKQUOTE'){flush();quote++;kids(n,g);flush();quote--;return;}
    if(tag==='PRE'){flush();const t=n.textContent.replace(/\n+$/,'');if(t.trim()) out.push({t:'code',text:t,marks:[]});return;}
    if(tag==='PICTURE'){const im=n.querySelector('img');if(im) walk(im,g);return;}
    if(tag==='IMG'){
      const src=n.getAttribute('src')||n.getAttribute('data-src')||'';
      if(!/^(https?:|data:image\/)/i.test(src)) return;
      const w=parseInt(n.getAttribute('width'))||0,h=parseInt(n.getAttribute('height'))||0;
      if((w&&w<64)||(h&&h<48)) return;
      flush();out.push({t:'img',src,alt:n.getAttribute('alt')||''});return;
    }
    if(tag==='HR'){flush();out.push({t:'hr'});return;}
    if(tag==='BR'){ if(cur&&(cur.t==='li'||cur.t==='h')){append(' ',g);return;} flush(); brRun++; if(brRun>=3&&out.length) pendingBrk=true; return; }
    if(tag==='TD'||tag==='TH'){ if(cur&&cur.text.trim()) append(' | ',{}); kids(n,g); return; }
    if(tag==='FIGCAPTION'){open('cap');kids(n,g);flush();return;}
    if(BLOCK.test(tag)){
      if(inLi&&cur&&cur.t==='li'){ if(cur.text.trim()) append(' ',{}); kids(n,g); return; }
      flush();kids(n,g);flush();return;
    }
    kids(n,g);
  }
  walk(dom.body,{b:false,i:false,code:false,a:null});
  flush();
  // attach captions, merge adjacent marks
  const res=[];
  out.forEach(b=>{
    if(b.t==='cap'){const p=res[res.length-1]; if(p&&p.t==='img'&&!p.caption){p.caption=b.text;return;} b.t='p';}
    if(b.marks) b.marks=mergeMarks(b.marks);
    res.push(b);
  });
  return res;
}
function mergeMarks(ms){
  const r=[];ms.sort((a,b)=>a.k.localeCompare(b.k)||(a.href||'').localeCompare(b.href||'')||a.s-b.s);
  ms.forEach(m=>{const l=r[r.length-1]; if(l&&l.k===m.k&&(l.href||'')===(m.href||'')&&m.s<=l.e) l.e=Math.max(l.e,m.e); else r.push({...m});});
  return r;
}

/* ---------- remove ranges from text, remapping marks ---------- */
function cutRanges(b,ranges){
  if(!ranges.length) return;
  ranges.sort((a,z)=>a[0]-z[0]);
  const np=x=>{let d=0;for(const [a,z] of ranges){ if(x>=z) d+=z-a; else if(x>a){d+=x-a;} }return x-d;};
  let t='',last=0; ranges.forEach(([a,z])=>{t+=b.text.slice(last,a);last=z;}); t+=b.text.slice(last);
  b.marks=(b.marks||[]).map(m=>({...m,s:np(m.s),e:np(m.e)})).filter(m=>m.e>m.s);
  b.text=t; return np;
}

/* ---------- finalize into a document ---------- */
function same(a,b){return !!a&&!!b&&a.toLowerCase().replace(/[^a-z0-9]/g,'')===b.toLowerCase().replace(/[^a-z0-9]/g,'');}
function finalize(blocks,o){
  o=o||{};
  blocks=JSON.parse(JSON.stringify(blocks)).filter(b=>b.t==='img'||b.t==='hr'||(b.text&&b.text.trim()));
  blocks.forEach(b=>{if(b.text!==undefined){b.marks=b.marks||[];b.fns=[];}});
  let title=o.title||'',strong=!!o.title,author=o.author||'',written=o.written||'';
  let k=0,guard=0;
  while(!o.verbatim&&k<blocks.length&&guard++<10){
    const b=blocks[k];
    if(b.t==='img'||b.t==='hr'){k++;continue;}
    const tx=b.text.trim();
    if(isDateLine(tx)){if(!written) written=tx.replace(/^(published|posted|updated|written|last updated|date)\s*(on|:)?\s*/i,'');blocks.splice(k,1);continue;}
    const by=tx.match(/^(?:by|written by|author:?)\s+(.{2,90})$/i);
    if(by&&tx.length<110){
      const parts=by[1].split(/\s*[·•|—–]\s*|,\s(?=[A-Z][a-z]+\s+\d)/);
      if(!author) author=parts[0].trim();
      parts.slice(1).forEach(p=>{if(!written&&parseDate(p)) written=p.trim();});
      blocks.splice(k,1);continue;
    }
    if(b.t==='h'&&b.level<=2&&k<=1&&(!strong&&!title||same(title,tx))){ if(!strong) title=tx; strong=true; blocks.splice(k,1); continue; }
    if(same(title,tx)||same(o.hint,tx)){ if(!strong) title=tx; strong=true; blocks.splice(k,1); continue; }
    if(!strong&&!title&&k===0&&b.t==='p'&&tx.length<90&&!/[.?!,;:]$/.test(tx)&&tx.split(/\s+/).length<=14){title=tx;strong=true;blocks.splice(k,1);continue;}
    break;
  }
  if(!title) title=o.hint||((blocks.find(b=>b.text)||{}).text||'Untitled').split(/\s+/).slice(0,8).join(' ');
  // notes
  let ni=-1;const from=Math.floor(blocks.length*0.4);
  for(let i=from;!o.verbatim&&i<blocks.length;i++){const b=blocks[i];if(b.text&&/^(notes|footnotes|endnotes)$/i.test(b.text.trim())){ni=i;break;}}
  let body=blocks,tail=[];
  if(ni>=0){body=blocks.slice(0,ni);tail=blocks.slice(ni+1);}
  else if(!o.verbatim){
    const gi=blocks.findIndex((b,i)=>i>=from&&b.t==='p'&&/^Notes\s*\[1\]/.test(b.text));
    if(gi>=0){blocks[gi].text=blocks[gi].text.replace(/^Notes\s*/,'');body=blocks.slice(0,gi);tail=blocks.slice(gi);}
    else{
      const li=blocks.length-1-[...blocks].reverse().findIndex(b=>b.t==='p');
      const lb=blocks[li]; const m=lb&&lb.text.match(/^(.*?)Notes\s*(\[1\][\s\S]*)$/);
      if(m){body=blocks.slice(0,li+1);tail=[{t:'p',text:m[2]}].concat(blocks.slice(li+1));lb.text=m[1].trim();}
    }
  }
  let thanks='';const notes=[];
  tail.forEach(p=>{
    if(!p.text) return;
    let t=p.text;
    const th=t.match(/^(.*?)\s*((?:Thanks|Thank you) to .*)$/);
    if(th){thanks=th[2];t=th[1];if(!t) return;}
    t.split(/(?=\[\d+\]\s)/).forEach(part=>{
      const m=part.match(/^\[(\d+)\]\s*([\s\S]*)$/);
      if(m) notes.push({n:+m[1],text:m[2].trim()});
      else if(notes.length) notes[notes.length-1].text+=' '+part.trim();
      else if(part.trim()) notes.push({n:0,text:part.trim()});
    });
  });
  const noteSet=new Set(notes.map(n=>n.n));
  body.forEach((b,i)=>{
    b.id='b'+i;
    if(!noteSet.size||!b.text||b.t==='code'||b.t==='h') return;
    const re=/\s?\[(\d{1,3})\]/g;let m;const rng=[],refs=[];
    while((m=re.exec(b.text))){if(noteSet.has(+m[1])){rng.push([m.index,m.index+m[0].length]);refs.push({n:+m[1],a:m.index});}}
    if(rng.length){const np=cutRanges(b,rng);b.fns=refs.map(r=>({n:r.n,at:np(r.a)}));}
  });
  const doc={v:2,title:title.trim(),author:author.trim(),written:written.trim(),writtenSort:parseDate(written),source:o.source||'',
    blocks:body,notes:notes.map(n=>({id:'n'+n.n,n:n.n,text:n.text.replace(/\s+/g,' ').trim()})),thanks};
  computeSections(doc);
  return doc;
}
function computeSections(doc){
  const B=doc.blocks;const hs=B.filter(b=>b.t==='h');
  let secLevel=0;
  if(hs.length){const lv=[1,2,3,4,5,6].filter(l=>hs.filter(h=>h.level===l).length>=2);secLevel=lv.length?lv[0]:Math.min(...hs.map(h=>h.level));}
  const useBrk=!hs.length&&B.some((b,i)=>i>0&&b.brk);
  const secs=[];let cur=null,textCount=0;
  const teaser=b=>(b&&b.text?b.text.split(/\s+/).slice(0,7).join(' ').replace(/[,;:.]$/,'')+'…':'Images');
  B.forEach((b,i)=>{
    let start=i===0;
    if(secLevel&&b.t==='h'&&b.level<=secLevel) start=true;
    else if(useBrk&&b.brk) start=true;
    else if(!secLevel&&!useBrk&&b.text&&textCount>=9) start=true;
    if(start){cur={i:secs.length,heading:(b.t==='h'&&secLevel&&b.level<=secLevel)?b.id:null,subs:[],words:0};secs.push(cur);textCount=0;}
    if(b.t==='h'&&!(cur.heading===b.id)) cur.subs.push({id:b.id,title:b.text});
    b.sec=cur.i; if(b.text){textCount++;cur.words+=b.text.split(/\s+/).length;}
  });
  secs.forEach(s=>{const first=B.find(b=>b.sec===s.i&&b.text&&b.t!=='h');const hb=s.heading&&B.find(b=>b.id===s.heading);s.title=hb?hb.text:teaser(first);s.auto=!hb;});
  doc.sections=secs; doc.secLevel=secLevel;
  doc.words=B.reduce((a,b)=>a+(b.text?b.text.split(/\s+/).length:0),0)+(doc.notes||[]).reduce((a,n)=>a+n.text.split(/\s+/).length,0);
}
/* ---------- Kindle notebook export ---------- */
// Kindle's "Notebook Export" .html holds the highlights, not the book. Its markup is machine-made and regular, so it is
// read as text (no DOMParser, so Node tests run it): each tag with one of these classes starts an item that runs to the
// next one. Older exports use <h3> headings and close noteText with </h3>; that works too.
const KINDLE_TAG=/<([a-z][a-z0-9]*)\b[^>]*\bclass\s*=\s*["']?(bookTitle|authors|sectionHeading|noteHeading|noteText)\b[^>]*>/gi;
// Kindle's aqua is the blue of its older apps, so it joins blue as Sky; green is Mint.
const KINDLE_COLORS={yellow:'sun',orange:'amber',pink:'coral',red:'coral',blue:'sky',purple:'sky',aqua:'sky',green:'mint'};
const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
function isKindleNotebook(html){return /\bclass\s*=\s*["']?noteHeading\b/i.test(html)&&/\bclass\s*=\s*["']?noteText\b/i.test(html);}
function htmlText(s){
  return s.replace(/<br\s*\/?>/gi,' ').replace(/<[^>]*>/g,'')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
      if(e[0]!=='#') return ENTITIES[e.toLowerCase()]||m;
      const n=/x/i.test(e[1])?parseInt(e.slice(2),16):+e.slice(1);return n>0&&n<0x110000?String.fromCodePoint(n):m;})
    .replace(/[\s ]+/g,' ').trim();
}
// "Abercrombie, Joe" → "Joe Abercrombie"; several authors come separated by semicolons.
const flipName=s=>s.split(/\s*;\s*/).map(p=>{const m=p.match(/^([^,]+),\s*([^,]+)$/);return m?m[2]+' '+m[1]:p;}).join(', ');
// "Highlight(yellow) - Like a King > Page 4 · Location 133", "Note - Page 4 · Location 134", "Bookmark - Location 60"
function kindleHead(s){
  const m=/^(.*?)\s*(?:\(([^)]*)\))?\s+[-–—]\s+(.*)$/.exec(s)||[s,s,'',''];
  const color=(m[2]||'').trim().toLowerCase(),parts=m[3].split(/\s+>\s+/),end=parts[parts.length-1];
  const where=/\b(page|location)\b/i.test(end);
  return {kind:/^bookmark/i.test(m[1])?'bookmark':color?'highlight':/^note/i.test(m[1])?'note':'highlight',
    color:KINDLE_COLORS[color]||'sun',chapter:(where?parts.slice(0,-1):parts).join(' > '),loc:+((/location\s+(\d+)/i.exec(end)||[])[1])||null};
}
// A note belongs to the highlight just before it when its location falls inside that passage (about 60 characters a
// location, plus slack). Without locations, it belongs to the one before it.
const noteFits=(b,h)=>b.kh.loc==null||h.loc==null||(h.loc>=b.kh.loc&&h.loc-b.kh.loc<=Math.ceil(b.text.length/60)+2);
// → {title, author, blocks}. Parts become h2, chapters h3 (again after each new part), each highlight a paragraph that
// carries kh:{color, note, loc} for kindleHighlights(). A note on no highlight is a passage of its own. Bookmarks are skipped.
function kindleNotebook(html){
  html=html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi,'');
  const tags=[];let m;KINDLE_TAG.lastIndex=0;
  while((m=KINDLE_TAG.exec(html))) tags.push({cls:m[2].toLowerCase(),from:m.index+m[0].length,at:m.index});
  let title='',author='',sec='',chap='',head=null,last=null;const blocks=[];
  tags.forEach((t,i)=>{
    const text=htmlText(html.slice(t.from,i+1<tags.length?tags[i+1].at:html.length));
    if(t.cls==='booktitle'){title=title||text;return;}
    if(t.cls==='authors'){author=author||flipName(text);return;}
    if(t.cls==='sectionheading'){if(text){blocks.push({t:'h',level:2,text,marks:[]});sec=text;chap='';last=null;}return;}
    if(t.cls==='noteheading'){head=kindleHead(text);return;}
    const h=head;head=null;
    if(!h||!text||h.kind==='bookmark') return;
    if(h.chapter&&h.chapter!==chap){chap=h.chapter;if(chap!==sec){blocks.push({t:'h',level:3,text:chap,marks:[]});last=null;}}
    if(h.kind==='note'){
      if(last&&noteFits(last,h)) last.kh.note=last.kh.note?last.kh.note+'\n\n'+text:text;
      else{blocks.push({t:'p',text,marks:[],kh:{color:'sun',note:text,loc:h.loc}});last=null;}
      return;
    }
    last={t:'p',text,marks:[],kh:{color:h.color,note:'',loc:h.loc}};blocks.push(last);
  });
  return {title,author,blocks};
}
// After finalize(): one full-passage highlight per kh block, newest first in book order. Removes kh from the blocks.
function kindleHighlights(doc,at){
  const hl=[];
  doc.blocks.forEach(b=>{if(!b.kh) return;const k=b.kh,i=hl.length;delete b.kh;
    hl.push({id:'h'+at.toString(36)+i.toString(36).padStart(3,'0'),color:k.color,note:k.note||'',segs:[{pid:b.id,s:0,e:b.text.length}],at:at-i});});
  return hl;
}
// A newer export of a Kindle book on the shelf. Old blocks map to new ones by type and text, in order, so the old
// highlights (own-shelf colours, notes, partial highlights) move to the new doc; a Kindle highlight is added only for a
// passage that wasn't there before. Highlights on passages gone from the new export are dropped.
// Older imports gave two Kindle colours another colour: orange came in as coral (before amber), aqua as mint (before it
// joined blue as sky). A whole-passage highlight still in the old colour, on a passage the new export marks with the new
// one, moves over. Any other colour is the owner's choice and stays. Limitation: a blue passage's highlight the owner
// turned mint looks the same as an old aqua one, so it moves to sky too.
// → {hl, added, dropped, recoloured: {colour: count}, same}; same: the export holds exactly the old passages and nothing
// was recoloured.
const KINDLE_WAS={amber:'coral',sky:'mint'}; // a Kindle colour's own-shelf colour now → what older imports gave it
function mergeKindle(oldDoc,oldHl,newDoc,newHl){
  const key=b=>b.t+'\u0001'+b.text,free=new Map(),len={};
  newDoc.blocks.forEach(b=>{if(b.text===undefined) return;len[b.id]=b.text.length;const k=key(b);if(!free.has(k)) free.set(k,[]);free.get(k).push(b.id);});
  const map={};let olds=0;
  oldDoc.blocks.forEach(b=>{if(b.text===undefined) return;olds++;const q=free.get(key(b));if(q&&q.length) map[b.id]=q.shift();});
  const kc={};newHl.forEach(h=>{kc[h.segs[0].pid]=h.color;});
  const had=new Set(Object.values(map));let dropped=0;const recoloured={},hl=[];
  oldHl.forEach(h=>{
    const segs=h.segs.map(s=>map[s.pid]&&Object.assign({},s,{pid:map[s.pid]}));
    if(!segs.length||!segs.every(Boolean)){dropped++;return;}
    const s=segs[0],to=kc[s.pid],moved=!!to&&KINDLE_WAS[to]===h.color&&segs.length===1&&s.s===0&&s.e===len[s.pid];
    if(moved) recoloured[to]=(recoloured[to]||0)+1;
    hl.push(Object.assign({},h,{segs},moved?{color:to}:{}));
  });
  const add=newHl.filter(h=>!had.has(h.segs[0].pid));
  const news=newDoc.blocks.filter(b=>b.text!==undefined).length;
  return {hl:hl.concat(add),map,added:add.length,dropped,recoloured,same:!Object.keys(recoloured).length&&had.size===olds&&olds===news};
}

/* ---------- joining highlights ---------- */
// A new highlight `fresh` joins the highlights it overlaps, or touches with only whitespace between them in one block,
// into one, as Kindle does (touching across blocks doesn't count: a Kindle book's passages sit side by side). The joined
// highlight covers the union of their segs, one per block in reading order, takes fresh's colour (null: keeps its own)
// and their notes in reading order, separated by a blank line, without repeats. It is the earliest-made of those that
// are sorted in To sort (study) or have a fact card (`linked`, a Set of ids), else the earliest-made of all: it keeps
// its id, `at` and study, so To sort, fact cards and Kindle re-imports still find it. A fresh highlight inside one
// recolours that one. texts: pid → block text for fresh's blocks; order: pid → place in the book.
// → {h, hit, n}: h replaces the highlights in hit (none: h is fresh); n how many highlights became h, fresh included
// (0 when nothing joined: a new highlight or a recolour).
function joinHighlights(hl,fresh,texts,order,linked){
  const inside=fresh.segs.length?hl.filter(h=>fresh.segs.every(f=>h.segs.some(g=>g.pid===f.pid&&g.s<=f.s&&f.e<=g.e))).pop():null;
  const meet=(f,g)=>{if(f.pid!==g.pid) return false;const [x,y]=f.s<=g.s?[f,g]:[g,f],t=texts[f.pid];return y.s<=x.e||(t!=null&&!/\S/.test(t.slice(x.e,y.s)));};
  const hit=inside?[inside]:hl.filter(h=>h.segs.some(g=>fresh.segs.some(f=>meet(f,g))));
  if(!hit.length) return {h:fresh,hit,n:0};
  const before=(a,b)=>((order[a.pid]??1e9)-(order[b.pid]??1e9))||a.s-b.s,head=h=>h.segs.reduce((a,g)=>before(g,a)<0?g:a);
  const linkedOnes=hit.filter(h=>h.study||(linked&&linked.has(h.id)));
  const keep=(linkedOnes.length?linkedOnes:hit).reduce((a,h)=>(h.at||0)<(a.at||0)?h:a);
  const by=new Map();
  if(!inside) [fresh,...hit].forEach(h=>h.segs.forEach(g=>{const u=by.get(g.pid);if(u){u.s=Math.min(u.s,g.s);u.e=Math.max(u.e,g.e);}else by.set(g.pid,{pid:g.pid,s:g.s,e:g.e});}));
  const notes=[];
  [fresh,...hit].sort((a,b)=>before(head(a),head(b))).forEach(h=>{const t=(h.note||'').trim();if(t&&!notes.includes(t)) notes.push(t);});
  const h=Object.assign({},keep,{color:fresh.color||keep.color,note:notes.join('\n\n'),segs:inside?keep.segs:[...by.values()].sort(before)});
  return {h,hit,n:inside?0:hit.length+1};
}

/* ---------- links ---------- */
// The http(s) links in shared text, without trailing punctuation or brackets.
const urlsIn=s=>(String(s||'').match(/https?:\/\/[^\s<>"'“”‘’]+/gi)||[]).map(u=>u.replace(/[.,;:!?)\]}>]+$/,''));
function firstUrl(s){return urlsIn(s)[0]||'';}
const isLoneUrl=s=>/^\s*https?:\/\/\S+\s*$/i.test(String(s||''));
// The first link of a text/uri-list (RFC 2483: one per line, a # line is a comment).
const firstUri=s=>String(s||'').split(/\r?\n/).map(l=>l.trim()).find(l=>l&&l[0]!=='#')||'';
// The one web link a short copied text stands for, or '': the link is in the text or comes in `links` (a copied URL,
// an anchor's href), and besides it the text holds at most a title, 150 characters or fewer on one or two lines
// ("Title https://…", "Title\nhttps://…", an anchor's own words). Two different links, or a paragraph that holds a
// link, stand for none. The same link with other query or # parts (tracking parameters) counts once; the first given
// is kept, so a copied URL wins over the text's.
function sharedLink(text,links=[]){
  const s=String(text||''),inText=urlsIn(s);
  const all=[...links,...inText].filter(u=>/^https?:\/\/\S+$/i.test(u||''));
  const key=u=>u.replace(/^https?:\/\/(www\.)?/i,'').replace(/[?#].*$/,'').replace(/\/+$/,'').toLowerCase();
  if(!all.length||new Set(all.map(key)).size>1) return '';
  const rest=inText.reduce((r,u)=>r.split(u).join(' '),s).split('\n').map(l=>l.trim()).filter(l=>/[\p{L}\p{N}]/u.test(l));
  return rest.length<=2&&rest.join(' ').length<=150?all[0]:'';
}
// Readability keeps the best-scoring block and its strong siblings. An <article>'s <header> (title, standfirst,
// summary box) scores too low as a whole and is dropped; unwrapped, its paragraphs are judged one by one.
function liftArticleHeaders(doc){doc.querySelectorAll('article header').forEach(h=>h.replaceWith(...h.childNodes));return doc;}
// Readability also keeps the best block's siblings that score at least 10 (or a fifth of the best block's score, if
// higher); a sibling with the same non-empty class gets that fifth as a bonus. Some sites wrap each chunk of an
// article in a bare <div> (no attributes, one element inside): a short chunk, such as a two-paragraph intro, scores
// under 10 and, having no class, gets no bonus. One shared class makes such wrappers side by side count as alike.
// Readability's clean-up also judges a wrapper by its own class: a classless one goes when over a fifth of its text
// is links (and it has under 10 commas), though the chunk inside, with a class like "content", would stay; MIT
// Technology Review's The Download lost its closing list of links that way. So a wrapper takes its chunk's standing:
// "bare-wrapper bare-content" when the chunk's class or id is positive by Readability's own patterns (the wrapper's
// score gets the 25 the chunk's gets), else "bare-wrapper", which matches none and changes no score.
function markBareWrappers(doc){
  const {positive,negative}=Readability.prototype.REGEXPS,weight=s=>s?(positive.test(s)?1:0)-(negative.test(s)?1:0):0;
  doc.querySelectorAll('div').forEach(d=>{
    if(d.attributes.length||d.childElementCount!==1||[...d.childNodes].some(n=>n.nodeType===3&&n.nodeValue.trim())) return;
    const c=d.firstElementChild;d.className=weight(c.getAttribute('class'))+weight(c.id)>0?'bare-wrapper bare-content':'bare-wrapper';
  });
  return doc;
}
// Readability turns a <div> holding only a <p> into that <p> (for sites that wrap each paragraph), but one level only.
// A paragraph wrapped in several such <div>s (BBC, 2026: div > div[data-component=text-block] > div > div > p) adds
// its score to its wrappers, and the article holding them all gets a ninth of it; a boxed aside whose paragraphs sit
// side by side then outscores the whole article and is all that's kept. unwrapParagraphs collapses the whole chain:
// <div>s each holding only the next one and no text, ending in a <p> under a quarter links (Readability's limit for
// its own one-level unwrap), become that <p>. A wrapper that tells Readability something stays: a class or id its
// patterns match, a role, hidden. So does a paragraph under 25 letters, which Readability doesn't score: wrapped,
// clean-up removes it, as before; unwrapped, BBC's "--" separators and "More like this:" (over links that are
// dropped) would come through.
function unwrapParagraphs(doc){
  const R=Readability.prototype.REGEXPS,len=e=>e.textContent.replace(/\s+/g,' ').trim().length;
  const plain=d=>d.tagName==='DIV'&&d.childElementCount===1&&![...d.childNodes].some(n=>n.nodeType===3&&n.nodeValue.trim())
    &&!d.hasAttribute('role')&&!d.hasAttribute('hidden')&&d.getAttribute('aria-hidden')!=='true'
    &&!(s=>R.positive.test(s)||R.negative.test(s)||R.unlikelyCandidates.test(s))(d.className+' '+d.id);
  doc.querySelectorAll('p').forEach(p=>{
    const t=len(p);if(t<25||[...p.querySelectorAll('a')].reduce((a,l)=>a+len(l),0)/t>=0.25) return;
    let w=p;while(w.parentElement&&plain(w.parentElement)) w=w.parentElement;
    if(w!==p) w.replaceWith(p);
  });
  return doc;
}
// A page's subtitle (dek, standfirst) often sits in a header beside the article body, which Readability leaves out.
// pageDek finds it before Readability runs: the element just under an <h1> (at most 200 letters of other text
// between them) whose text is the page's own description (og:description, twitter:description or description).
// → its paragraphs as blocks, or [] when the page shows no such element. withDek puts them first in the article's
// blocks unless the article already holds that text.
const textKey=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
function pageDek(doc){
  const descs=new Set([...doc.querySelectorAll('meta[property="og:description"],meta[name="twitter:description"],meta[name="description"]')]
    .map(m=>textKey(m.getAttribute('content'))).filter(k=>k.length>=20));
  if(!descs.size||!doc.body) return [];
  const all=[...doc.body.getElementsByTagName('*')],r=doc.createRange();
  for(const h of doc.body.getElementsByTagName('h1')){
    for(let i=all.indexOf(h)+1;i<all.length;i++){
      let el=all[i];if(h.contains(el)) continue;
      r.setStartAfter(h);r.setEndBefore(el);if(textKey(r.toString()).length>200) break;
      const k=textKey(el.textContent);
      if(!descs.has(k)||el.closest('[hidden],[aria-hidden="true"]')) continue;
      for(let c;(c=[...el.children].find(c=>textKey(c.textContent)===k));) el=c;
      return htmlToBlocks(el.innerHTML).filter(b=>b.text).map(b=>({t:'p',text:b.text,marks:b.marks}));
    }
  }
  return [];
}
function withDek(blocks,dek){
  const all=textKey(blocks.map(b=>b.text||'').join(' ')),k=textKey(dek.map(b=>b.text).join(' '));
  return k&&!all.includes(k)?dek.concat(blocks):blocks;
}
// A boxed callout in the article (Longevity Edition, 2026: div.widget.widget--callout > div.rich-text > h4 + p) is
// dropped: "widget" is one of Readability's negative words, so the box scores below zero and clean-up removes it.
// boxCallouts makes each box whose class names a callout (and not a newsletter, share or promo box) a <blockquote>,
// which Readability keeps and the reader draws as a box. Its heading becomes the box's first line, in bold, so it
// doesn't start a section of its own.
function boxCallouts(doc){
  const len=e=>e.textContent.replace(/\s+/g,' ').trim().length;
  doc.querySelectorAll('[class*=callout i]').forEach(el=>{
    if(el.closest('blockquote')||!el.querySelector('p')||/newsletter|subscri|sign-?up|promo|related|share|social|advert/i.test(el.className)) return;
    const t=len(el);if(t<25||[...el.querySelectorAll('a')].reduce((a,l)=>a+len(l),0)/t>=0.5) return;
    el.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach(h=>{const p=doc.createElement('p'),b=doc.createElement('strong');b.append(...h.childNodes);p.append(b);h.replaceWith(p);});
    const q=doc.createElement('blockquote');q.append(...el.childNodes);el.replaceWith(q);
  });
  return doc;
}

// A React page sent in pieces (LessWrong, 2026) holds them out of order: each late piece is a <div hidden id="S:n">, and a small
// script, $RC("B:n","S:n"), puts it where its <template id="B:n"> waits. The import runs no scripts, so a post could come in
// without its text. unstream makes the same moves, in the scripts' order: $RC and $RR put a piece in place of the template
// and its stand-in, up to the closing <!--/$-->; $RS puts one in place of a placeholder.
function unstream(doc){
  const moves=[];doc.querySelectorAll('script').forEach(s=>{for(const m of s.textContent.matchAll(/\$R([CRS])\("([^"]+)","([^"]+)"/g)) moves.push(m);});
  for(const [,kind,a,b] of moves){
    const at=doc.getElementById(kind==='S'?b:a),piece=doc.getElementById(kind==='S'?a:b);
    if(!at||!piece||piece.contains(at)) continue;
    if(kind!=='S') for(let n=at.nextSibling,open=0,next;n;n=next){
      next=n.nextSibling;
      if(n.nodeType===8){if(/^\/[$&]$/.test(n.data)){if(!open) break;open--;}else if(/^[$&][?!~]?$/.test(n.data)) open++;}
      n.remove();
    }
    at.replaceWith(...piece.childNodes);piece.remove();
  }
  return doc;
}
// The readers' comments under an article. Long ones outscore a short article, and Readability then keeps them with it or
// instead of it. dropComments takes out each element whose class or id has a word for comments ("comments-area",
// "CommentsSection", "comment-12", "disqus_thread", WordPress's "respond"). Kept: a wrapper that only tells the state
// ("comments-open"), one holding an <h1>, code (a highlighter's class="comment"), and everything on a page that is itself a
// discussion, with under 500 letters of paragraphs besides.
function dropComments(doc){
  const word=t=>{const w=t.replace(/([a-z])([A-Z])/g,'$1-$2').toLowerCase();
    return /^(disqus(_thread)?|respond)$/.test(w)||(/(^|[-_])comments?($|[-_])/.test(w)&&!/(^|[-_])(open|closed|status|count|enabled|disabled|on|off|no|has|with|link|button|selection)($|[-_])/.test(w));};
  const all=[...doc.querySelectorAll('[class],[id]')].filter(e=>PAGE_BLOCK.test(e.tagName)&&!e.closest('pre,code,p')
    &&((e.getAttribute('class')||'')+' '+e.id).split(/\s+/).some(word)&&!e.querySelector('h1')),off=new Set(all);
  const inside=e=>{for(let a=e;a;a=a.parentElement) if(off.has(a)) return true;return false;};
  const left=[...doc.querySelectorAll('p')].filter(p=>!inside(p)).reduce((n,p)=>n+textKey(p.textContent).length,0);
  if(left>=500) all.forEach(e=>e.remove());
  return doc;
}

/* ---------- link import: the page's own text, to check an import is whole and fill its gaps ---------- */
// pageBlocks: the page's text blocks in reading order (paragraphs, headings, list items, quotes, other boxes of
// text) in the article's part of the page: the <main> or <article> holding the <h1>, widened until it holds most
// long paragraphs. Left out: navigation, headers, footers, asides, forms, figures (captions come with pictures),
// hidden and link-heavy blocks, and boxes named for page chrome (share, related, newsletter, ads, comments,
// bylines) unless they hold most of the text. → [{t:'h1'|'h2'…|'p'|'li'|'div'…,text,el}]; the h1 marks the title.
const PAGE_SKIP='nav,header,footer,aside,form,figure,script,style,noscript,template,button,select,textarea,dialog,iframe,svg,[hidden],[aria-hidden=true],[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[role=dialog],[role=tooltip]';
const PAGE_CHROME=/share|social|newsletter|subscri|sign-?up|related|recirc|promo|advert|(^|[\s_-])ads?([\s_-]|$)|sponsor|comment|breadcrumb|cookie|consent|byline|author|(^|[\s_-])(tags?|meta)([\s_-]|$)|toolbar|popular|trending|most-read|read-?next|more-?from|recommend|caption|credit|disclos|disclaim|affiliate|visually-hidden|sr-only|screen-reader|skip|modal|tooltip|(^|\s)hidden(\s|$)|(^|[\s_-])(audio|video|player)([\s_-]|$)|embed|footer|masthead|(^|[\s_-])nav|menu|sidebar/i;
const PAGE_BLOCK=/^(P|DIV|H[1-6]|LI|UL|OL|DL|DD|DT|BLOCKQUOTE|PRE|TABLE|THEAD|TBODY|TR|TD|TH|SECTION|ARTICLE|MAIN|ASIDE|HEADER|FOOTER|NAV|FIGURE|FIGCAPTION|FORM|DETAILS|SUMMARY|ADDRESS|HR|CENTER)$/;
function pageBlocks(doc){
  const body=doc.body;if(!body) return [];
  const h1=body.querySelector('h1'),scopes=[...body.querySelectorAll('main,[role=main],article')];
  let top=scopes.filter(s=>h1&&s.contains(h1)).pop()||body.querySelector('main,[role=main]')||scopes[0]||body;
  const long=[...body.querySelectorAll('p')].filter(p=>p.textContent.trim().length>80);
  while(top!==body&&long.length&&long.filter(p=>top.contains(p)).length<long.length*0.6) top=top.parentElement;
  const size=e=>e.textContent.replace(/\s+/g,'').length,whole=size(top);
  const hidden=e=>/display\s*:\s*none|visibility\s*:\s*hidden/i.test(e.getAttribute('style')||'');
  const own=e=>{let t='',links=0;const go=n=>n.childNodes.forEach(c=>{
    if(c.nodeType===3){t+=c.nodeValue;if(c.parentElement.closest('a')) links+=c.nodeValue.trim().length;}
    else if(c.nodeType===1&&c.tagName==='BR') t+=' ';
    else if(c.nodeType===1&&!PAGE_BLOCK.test(c.tagName)&&!c.matches(PAGE_SKIP)&&!hidden(c)) go(c);});
    go(e);return {t:t.replace(/\s+/g,' ').trim(),links};};
  const out=[];
  // skip: inside a left-out element under top (one holding the title is walked for the title alone)
  const walk=(e,skip)=>{
    if(e!==top&&(hidden(e)||e.matches(PAGE_SKIP)||PAGE_CHROME.test((typeof e.className==='string'?e.className:'')+' '+e.id)&&size(e)<whole*0.3)){
      if(!(h1&&e.contains(h1))) return;skip=true;}
    if(PAGE_BLOCK.test(e.tagName)){
      const {t,links}=own(e),n=textKey(t).length,tag=e.tagName.toLowerCase();
      if(e===h1) out.push({t:'h1',text:t,el:e});
      else if(!skip&&(/^h[2-6]$/.test(tag)?n>=3:n>=(tag==='li'?15:25))&&links/Math.max(1,t.length)<0.5) out.push({t:tag,text:t,el:e});
    }
    [...e.children].forEach(c=>walk(c,skip));
  };
  walk(top,false);
  return out;
}
// How much of a text the import holds, 0 to 1: all of it when its letters appear in a row, else the share of its
// sentences that do. inKey is textKey of the import's text.
function heldShare(text,inKey){
  const k=textKey(text);if(!k||inKey.includes(k)) return 1;
  const parts=String(text).split(/(?<=[.!?:;”"])\s+/).map(textKey).filter(s=>s.length>=12),tot=parts.reduce((a,s)=>a+s.length,0);
  return tot?parts.filter(s=>inKey.includes(s)).reduce((a,s)=>a+s.length,0)/tot:0;
}
// The page's blocks the import doesn't hold (under half their text found), each with its kind, text, place in the
// page (at: its index in page) and span: 'in' between the title (or the first block kept) and the last block kept,
// where something was lost from the article's own run; 'before' or 'after' it, more likely page chrome. A heading
// is missing only with the text under it (a "Filed under" over a list of links is a label, not a section).
// page: pageBlocks' list (or any [{t,text}]); blocks: the import's blocks. The title (t 'h1') is never missing.
function unmatched(page,blocks){
  const inKey=textKey(blocks.map(b=>b.text||'').join(' ')),held=page.map(b=>b.t==='h1'||heldShare(b.text,inKey)>=0.5);
  const head=b=>/^h[2-6]$/.test(b.t),lost=i=>!held[i]&&(!head(page[i])||!!page[i+1]&&!held[i+1]&&!head(page[i+1]));
  const kept=page.map((b,i)=>b.t!=='h1'&&held[i]?i:-1).filter(i=>i>=0),title=page.findIndex(b=>b.t==='h1');
  const start=!kept.length?-1:title>=0&&title<kept[0]?title:kept[0],end=kept.length?kept[kept.length-1]:page.length;
  return page.map((b,at)=>({t:b.t,text:b.text,at,span:at<start?'before':at>end?'after':'in'})).filter((b,i)=>lost(i));
}
function missingText(doc,blocks){return unmatched(pageBlocks(doc),blocks);}
// Readability keeps the best block and its strong siblings, so a part of the article elsewhere in the page is lost:
// a short intro in its own row (NCCIH's tips, 2026), the first half of a story split by an ad (Ars Technica), the
// summary above a docs page's body (MDN). fillGaps puts back the page's blocks that lie between the title and the
// last block kept and that the import lacks, each before the first kept block that follows it in the page. Only
// paragraphs, list items, quotes and headings come back (a <div> of text is more often a bio or a label), and no
// short line holding a date (a byline or dateline). Page chrome is left out as pageBlocks leaves it out.
// doc: the page as Readability got it (before it changed it).
const DATED=new RegExp(MON_RE+'\\s+\\d{1,2},?\\s+\\d{4}|\\d{1,2}\\s+'+MON_RE+',?\\s+\\d{4}|\\d{1,2}:\\d{2}\\s*[ap]\\.?m\\b','i');
function fillGaps(blocks,doc){
  const page=pageBlocks(doc),gaps=unmatched(page,blocks).filter(g=>g.span==='in'&&/^(p|h[2-6]|li|blockquote|pre|dd|dt)$/.test(g.t)&&!(g.text.length<80&&DATED.test(g.text)));
  return gaps.length?insertGaps(blocks,page,gaps):blocks;
}
// The blocks with the given gaps (from missingText or unmatched, in page order, each with its place `at` in page, the
// list pageBlocks gave) put back, each before the first kept block that follows it in the page. page: pageBlocks(doc).
function insertGaps(blocks,page,gaps){
  if(!gaps.length) return blocks;
  // each import block's place in the page: the page block holding its text, or the previous block's place
  const keys=page.map(b=>textKey(b.text));let last=-1;
  const at=blocks.map(b=>{const k=textKey(b.text);if(k.length<12) return last;
    let i=keys.findIndex((p,j)=>j>=last&&p.length>=12&&(p.includes(k)||k.includes(p)));
    if(i<0) i=keys.findIndex(p=>p.length>=12&&(p.includes(k)||k.includes(p)));
    return i<0?last:(last=i);});
  const out=[];let g=0;
  const put=lim=>{for(;g<gaps.length&&gaps[g].at<lim;g++) out.push(...ownBlocks(page[gaps[g].at].el));};
  blocks.forEach((b,j)=>{if(at[j]>=0) put(at[j]);out.push(b);});
  return out;
}
// A page block's own text as import blocks: without the blocks inside it, a list item as a list item, a paragraph
// in a quote as a quote.
function ownBlocks(el){
  const c=el.cloneNode(true);[...c.querySelectorAll('*')].filter(e=>PAGE_BLOCK.test(e.tagName)).forEach(e=>e.remove());
  const list=el.parentElement&&el.parentElement.tagName==='OL'?'ol':'ul',html=el.tagName==='LI'?`<${list}>${c.outerHTML}</${list}>`:c.outerHTML;
  return htmlToBlocks(html).filter(b=>b.text).map(b=>el.closest('blockquote')&&b.t==='p'?{...b,t:'quote'}:b);
}
// Link import's article extraction, as readable() in app.js runs it (and tools/import-audit.mjs): put a streamed page in
// order, take out the readers' comments, find the subtitle,
// box callouts, lift article headers, unwrap paragraphs, mark bare wrappers, Readability, blocks, subtitle first,
// gaps filled. doc: the fetched page, parsed; changed in place. → Readability's article with .blocks and .page (a
// copy of the page before Readability changed it; null with fill:false), or null.
function importArticle(doc,o={}){
  dropComments(unstream(doc));
  const dek=pageDek(doc); // before Readability, which changes the document
  markBareWrappers(unwrapParagraphs(liftArticleHeaders(boxCallouts(doc))));
  const page=o.fill===false?null:doc.cloneNode(true);
  const a=new Readability(doc).parse();
  if(!a||!a.content) return null;
  const blocks=withDek(htmlToBlocks(a.content),dek);
  return {...a,blocks:page?fillGaps(blocks,page):blocks,page}; // page: the document as it was before Readability, for missingText and insertGaps
}
// Fetched bytes → text, honouring the charset in the Content-Type header or a <meta> tag.
function decodeBody(buf,type){
  let cs=(/charset=["']?([\w-]+)/i.exec(type||'')||[])[1];
  if(!cs){const head=new TextDecoder('latin1').decode(new Uint8Array(buf).slice(0,4096));cs=(/<meta[^>]+charset=["']?([\w-]+)/i.exec(head)||[])[1];}
  try{return new TextDecoder(cs||'utf-8').decode(buf);}catch(e){return new TextDecoder('utf-8').decode(buf);}
}
// ===== PARSE END =====
// Pages mode: a book whose blocks are all pictures (a manga chapter made of screenshots) reads as pages; no field needed.
// A book that also holds text (a manga lesson book) says so with layout: 'pages' (set by whoever makes the restore file);
// without it one text block makes an ordinary book. A footnote or a note (doc.notes) always does.
function isPages(d){return !!d&&Array.isArray(d.blocks)&&(d.blocks.length>0||!!d.slim)&&!(d.notes&&d.notes.length)&&(d.blocks.every(b=>b&&b.t==='img')||(d.layout==='pages'&&d.blocks.some(b=>b&&b.t==='img')));}
// A book of pages as the pages it shows: each picture is one; a run of text blocks between two pictures is one more
// ({text:true}). pid: the page's first block that has one in the reader (a rule, hr, has none; a run of only rules is no page).
// A manga page's own lines as text (isLine: a plain paragraph with an id like "t011-2", scan page 11, line 2) right after its
// picture aren't a page of their own: they read below the picture, on its page (below: the lines). at is the page's number as it was counted
// when they were one (v104 and before): the place is saved by it, so a place saved then, or by a device not yet updated, is still right.
const isLine=b=>b.t==='p'&&!b.les&&/^t\d+-\d+$/.test(b.id);
function pagesOf(d){
  const out=[];let run=null,at=0;
  const add=p=>{p.at=at++;out.push(p);return p;};
  if(d&&d.slim) add({pid:'slim',text:true,slim:true,blocks:[]}); // a chapter cut down to its marked pages opens with a note that says so
  for(const b of (d&&d.blocks)||[]){
    if(b.t==='img'){add({pid:b.id,text:false,blocks:[b]});run=null;continue;}
    if(!run){
      if(b.t==='hr') continue;
      const p=out[out.length-1];
      if(isLine(b)&&p&&!p.text){if(!p.below){p.below=[];at++;}p.below.push(b);p.blocks.push(b);continue;}
      run=add({pid:b.id,text:true,blocks:[]});
    }
    run.blocks.push(b);
  }
  return out;
}
if(typeof module!=='undefined') module.exports={isPages,pagesOf,unstream,dropComments,nbFold,tagSpans,tagsOf,pastedDate,linesFromPages,blocksFromLines,mdToBlocks,finalize,parseDate,isDateLine,inlineMD,firstUrl,isLoneUrl,noteHTML,noteText,editorToNote,firstUri,sharedLink,decodeBody,isKindleNotebook,kindleNotebook,kindleHighlights,mergeKindle,joinHighlights,withDek,heldShare,unmatched};
