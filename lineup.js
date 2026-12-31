/* Monthly Lineup: the monthly email to venues (HQ, Venue Events tab).
   Saved in hq_data: lineup-YYYY-MM (that month's choices), lineup-library (usual price and poster
   per event name), lineup-mail (address and key of the sending script).
   Saved in eventPortal (venues open these without signing in): ln_* = one venue's month,
   lp_* = one poster. */
(function(){
'use strict';
const PAGE='https://belladonnanights.github.io/belladonnahqapp/lineup.html';
const LOGO='https://belladonnanights.github.io/belladonnahqapp/logo.png';
let month='',M=null,LIB={},MAIL={},REPLIES={},POSTERS={},OPEN={},CUT={},ready=false,unsub=null,saveT=null;

const E=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const nk=n=>String(n||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const rand=n=>{const a=new Uint8Array(n);crypto.getRandomValues(a);return Array.from(a,x=>'abcdefghijklmnopqrstuvwxyz0123456789'[x%36]).join('');};
const pad=n=>String(n).padStart(2,'0');
const ym=(d)=>d.getFullYear()+'-'+pad(d.getMonth()+1);
const monthName=m=>new Date(m+'-15T12:00:00').toLocaleDateString('en-US',{month:'long',year:'numeric'});
const day=d=>d?new Date(d+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}):'';
const clock=t=>{const m=/^(\d\d?):(\d\d)/.exec(t||'');if(!m)return '';const h=+m[1];return ((h%12)||12)+(m[2]==='00'?'':':'+m[2])+(h<12?' AM':' PM');};
const money=v=>{const n=String(v||'').replace(/[^0-9.]/g,'');return n?'$'+Number(n).toLocaleString('en-US',{maximumFractionDigits:2}):'';};
const toast=(m,bad)=>{if(window.hqToast)hqToast(m,bad);};
const portal=id=>db.collection('eventPortal').doc(id);
const hqDoc=k=>db.collection('hq_data').doc(k);
const readHq=async k=>{const s=await hqDoc(k).get();if(!s.exists)return null;try{return JSON.parse(s.data().value);}catch(e){return null;}};
const writeHq=(k,v)=>hqDoc(k).set({value:JSON.stringify(v)}).catch(e=>toast('Not saved: '+e.message,true));

/* ── venues and contacts ── */
const venueKey=v=>String(v.venueId||v.id);
function venueList(){
  return (typeof venues!=='undefined'&&Array.isArray(venues)?venues:[]).filter(v=>v&&v.name&&!v.inactive)
    .slice().sort((a,b)=>a.name.localeCompare(b.name));
}
/* prospects and open leads get the same email with wording for someone we do not work with yet */
const firstEmail=t=>{const m=String(t||'').match(/[^\s,;<>]+@[^\s,;<>]+\.[^\s,;<>]+/);return m?m[0]:'';};
function outsiders(kind){
  const B=window.crmBridge,mk=(p,r,extra)=>Object.assign({},r,{id:p+r.id,recId:r.id,venueId:'',payAmounts:{},outreach:kind,email:[r.email,firstEmail(r.contact)].filter(Boolean).join(', ')},extra||{});
  const sort=a=>a.sort((x,y)=>String(x.name).localeCompare(String(y.name)));
  try{
    if(kind==='lead')return sort((typeof leads!=='undefined'?leads:[]).filter(l=>l.name&&!['transferred','paused'].includes(l.stage)&&!venueForLead(l)).map(l=>mk('ld_',l)));
    if(!B)return [];
    if(!B.S.started)B.start();
    return sort((B.S.venues||[]).filter(v=>v&&v.name&&v.stage!=='lead'&&!B.isBlocked(v)&&!(window.hqDupWhere&&window.hqDupWhere(v.name,v.id))&&!['closed','no','gonecold'].includes(B.prStage(v))).map(v=>mk('pr_',v)));
  }catch(e){return [];}
}
const anyList=()=>venueList().concat(outsiders('prospect'),outsiders('lead'));
const findV=vk=>venueList().find(x=>venueKey(x)===vk)||anyList().find(x=>venueKey(x)===vk);
function sameVenue(v,name,id){
  if(id&&v.venueId)return String(id)===String(v.venueId);
  return veTok(v.name)===veTok(name);
}
function contacts(v){
  const out=[],seen={};
  const add=(name,role,email)=>{String(email||'').split(/[,;\s]+/).forEach(x=>{const e=x.trim().toLowerCase();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)||seen[e])return;seen[e]=1;out.push({name:name||'',role:role||'',email:e});});};
  add(v.owner,'Owner',v.ownerEmail);add(v.manager,'Manager',v.managerEmail);
  (Array.isArray(v.people)?v.people:[]).forEach(p=>add(p.name,p.role,p.email));
  add(v.contactName,'Contact',v.email);
  return out;
}

/* ── the month's events ── */
function scheduled(){
  return veEvents().filter(p=>String(p.date||'').slice(0,7)===month).map(p=>{
    const g=veGigOf(p);
    return {name:veName(p),date:p.date,time:veTime(p),venue:veVenueOf(p),venueId:g&&g.venueId,gigId:g&&g.id,pizazz:isPizazz(g),gkind:(g&&g.kind)||''};
  }).filter(x=>x.name);
}
/* one entry per event name: the ones on the schedule plus the ones added here */
function items(){
  const by={};
  scheduled().forEach(s=>{
    const k=nk(s.name);if(!k)return;
    const it=by[k]||(by[k]={key:k,name:s.name,date:s.date,time:s.time,pizazz:false,on:[],manual:false});
    it.on.push(s);if(s.pizazz)it.pizazz=true;
  });
  (M.manual||[]).forEach(a=>{
    const k=a.key;
    const it=by[k]||(by[k]={key:k,name:a.name,date:a.date,time:a.time,pizazz:false,on:[],manual:true});
    it.manual=true;it.added=a;
  });
  return Object.values(by).filter(i=>!(M.hidden||{})[i.key]).sort((a,b)=>((a.date||'9')+a.name).localeCompare((b.date||'9')+b.name));
}
const lib=it=>LIB[it.key]||{};
const posterOf=it=>lib(it).url?'':lib(it).poster||'';
const urlOf=it=>lib(it).url||'';
/* which game an event goes with: a venue that runs that game weekly gets it as a Pizazz Gig on that night,
   a venue that doesn't gets it as its own event on another day */
const GAMES=[['Bingo','Bingo'],['Karaoke','Karaoke'],['Trivia','Trivia'],['any','Any regular night'],['sep','Always its own event']];
const isGame=k=>k==='Bingo'||k==='Karaoke'||k==='Trivia';
function gameOf(it){
  const l=lib(it);if(l.game)return l.game;if(l.type==='event')return 'sep';
  const m=/bingo|karaoke|trivia/i.exec(it.name);if(m)return m[0][0].toUpperCase()+m[0].slice(1).toLowerCase();
  const k=it.on.map(x=>plannerKindKey(x.gkind)).find(isGame);if(k)return k;
  return it.pizazz||l.type==='pizazz'?'any':'sep';
}
const shortDay=d=>new Date(d+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});
let NIGHTS={};
function nights(v){
  if(v.outreach)return [];
  const id=month+'|'+venueKey(v);if(NIGHTS[id])return NIGHTS[id];
  const out=[],p=month.split('-'),last=new Date(+p[0],+p[1],0).getDate(),was=dashboardKindFilter;
  dashboardKindFilter='all';
  try{
    for(let d=1;d<=last;d++){
      const date=month+'-'+pad(d);
      (getDashboardGigsForDate(date,new Date(date+'T12:00:00').getDay())||[]).forEach(g=>{
        if(!g||g.cancelled||isEvKind(g.kind))return;
        const hq=g.hqGigId&&gigSchedule.find(x=>x.id===g.hqGigId);if(!sameVenue(v,g.venue,hq&&hq.venueId))return;
        const t=timeSortKey(g.time);out.push({date,time:t==='99:99'?'':t,kind:g.kind,host:g.host||'',id:g.hqGigId||''});
      });
    }
  }finally{dashboardKindFilter=was;}
  return NIGHTS[id]=out;
}
const nearest=(list,date)=>{const t=new Date((date||month+'-01')+'T12:00:00');return list.slice().sort((a,b)=>Math.abs(new Date(a.date+'T12:00:00')-t)-Math.abs(new Date(b.date+'T12:00:00')-t))[0];};
const ownNight=(it,v)=>v.outreach?null:it.on.find(s=>sameVenue(v,s.venue,s.venueId))||null;
const matching=(v,game)=>game==='sep'?[]:nights(v).filter(n=>game==='any'||plannerKindKey(n.kind)===game);
/* The two boxes on the event decide who hears about it: Pizazz Gig = included for venues that already run
   that game (on that night), offered to the rest as a one-time gig at the Price; Add-On Event = a stand-alone
   event, showing how much more than their usual rate it is. Unticking a venue in its own list leaves it off. */
const priceNum=v=>Number(String(v||'').replace(/[^0-9.]/g,''))||0;
const rateNum=v=>Number((/\d+(\.\d+)?/.exec(String(v||'').replace(/,/g,''))||[0])[0]);
function choice(v,it){
  const c=((M.picks||{})[venueKey(v)]||{})[it.key]||{},own=ownNight(it,v),game=gameOf(it),l=lib(it);
  const pz=!!l.pz&&game!=='sep';
  const runs=matching(v,game).length>0,applies=!!(own||pz||l.ao),on=c.on!=null?c.on:applies;
  let date=c.date||(own?own.date:it.date)||'',time=c.time||(own?own.time:it.time)||'',night='',type;
  /* a night already on this venue's schedule stays what it is there */
  if(own)type=isEvKind(own.gkind)?'event':'pizazz';
  else type=runs&&(pz||!l.ao)?'pizazz':'event';
  const once=!own&&!runs&&pz;
  /* 'Open Date': a Pizazz Gig we have not put on a night yet */
  const tbd=type==='pizazz'&&c.night==='open';
  if(tbd){date='';time='';}
  else if(type==='pizazz'){
    const L=matching(v,game);
    let n=c.date?nights(v).find(x=>x.date===c.date&&(!c.night||x.kind===c.night)):null;
    if(!n&&own&&!c.date)night=own.gkind;
    else{if(!n&&!own)n=nearest(L,date);if(n){date=n.date;time=n.time||time;night=n.kind;}}
  }
  const price=l.price||'';
  let mode='',extra=0,rate=0,needRate='';
  if(on)mode=type==='pizazz'||own?'inc':(String(price).trim()&&!priceNum(price)?'free':'paid');
  /* a stand-alone event shows how much more it is than their usual rate */
  if(mode==='paid'&&!once&&priceNum(price)){
    const L=nights(v),n=L.find(x=>plannerKindKey(x.kind)===game)||L[0],k=n?plannerKindKey(n.kind):'';
    if(k){rate=rateNum((v.payAmounts||{})[k]);if(!rate)needRate=k;else if(priceNum(price)>rate)extra=priceNum(price)-rate;}
  }
  /* an add-on they have not booked has no date yet: the venue picks it */
  if(!own&&type==='event'){date='';time='';}
  return {mode,date,time,type,night,game,price,extra,rate,needRate,once,tbd,own:!!own,on,out:!!v.outreach};
}
const included=v=>items().map(it=>({it,c:choice(v,it)})).filter(x=>x.c.mode);
function problems(v){
  const out=[];
  included(v).forEach(({it,c})=>{
    if(c.mode==='inc'&&!c.date&&!c.tbd)out.push(it.name+' has no date');
    if(c.needRate)out.push(it.name+': type their '+c.needRate+' rate in the box beside it');
    if(c.mode==='paid'&&!priceNum(c.price))out.push(it.name+' has no price (type 0 if it is free)');
  });
  return out;
}

/* ── saving ── */
function save(){clearTimeout(saveT);const m=month,data=M;saveT=setTimeout(()=>writeHq('lineup-'+m,data),500);}
function flush(){if(!saveT)return;clearTimeout(saveT);saveT=null;writeHq('lineup-'+month,M);}
function setLib(key,patch){LIB[key]=Object.assign({},LIB[key]||{},patch);writeHq('lineup-library',LIB);}
function setPick(vk,key,patch){
  M.picks=M.picks||{};const v=M.picks[vk]||(M.picks[vk]={});v[key]=Object.assign({},v[key]||{},patch);save();
}

/* ── posters ── */
function shrink(file){
  return new Promise((res,rej)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      let w=Math.min(720,img.width),q=.84,out='';
      for(let i=0;i<8;i++){
        const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(img.height*w/img.width);
        const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
        out=c.toDataURL('image/jpeg',q);
        if(out.length<190000)break;
        if(q>.66)q-=.08;else w*=.85;
      }
      URL.revokeObjectURL(url);res(out);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);rej(new Error('That file is not a picture'));};
    img.src=url;
  });
}
/* a picture link (Cloudflare etc.): the sending script downloads it and puts it inside the email */
function setUrl(key,u){
  u=u.trim();
  if(!u){setLib(key,{url:''});draw();return;}
  if(!/^https:\/\/\S+$/i.test(u)){toast('The link has to start with https://',true);draw();return;}
  const img=new Image();
  img.onload=()=>{setLib(key,{url:u});draw();toast('Picture added.');};
  img.onerror=()=>{toast('That link did not open as a picture. Use the link to the image file itself.',true);draw();};
  img.src=u;
}
async function addPoster(key,file){
  try{
    toast('Adding poster\u2026');
    const data=await shrink(file),id='lp_'+rand(20);
    await portal(id).set({type:'lineupPoster',img:data});
    POSTERS[id]=data;setLib(key,{poster:id,url:''});draw();toast('Poster added.');
  }catch(e){toast('Poster not saved: '+e.message,true);}
}

/* ── the email design: her words, look and layout, the same for every venue ── */
let DES={},desT=0,DZ={tab:'art',venue:'',show:'edit'};
const STD={
  words:{subject:'{month} at {venue}',
    kicker:'The',headline:'Entertainment Menu',edition:'Venue Partner Edition',hello:'Hey {name}!',
    note:'Here\u2019s a look at what\u2019s coming up for {month}. This includes our featured Pizazz Gigs, stand-alone events, and add-on opportunities you can bring to your venue.\n\nLet us know what you\u2019d like to book, add to your existing nights, or learn more about. We\u2019re happy to customize details for your space, crowd and schedule.',
    noteHead:'A Note For Your Venue',
    pzHead:'This Month\u2019s Featured Events',pzTag:'Pizazz Gig',included:'Included in your weekly {gig} gigs',inclTag:'Included',
    runOne:'Want to run one as a one-time gig? Tap Add To My Venue to choose your date.',
    optOut:'If you\u2019d like to opt out of any of these, just reply to this email and let us know.',
    once:'Would you want to run this as a one-time gig? It is {price}. If you want it, choose a date here.',
    onceFree:'Would you want to run this as a one-time gig? There is no extra cost. If you want it, choose a date here.',
    evHead:'Stand-Alone Event Feature',
    evMore:'More Stand-Alone Events',booked:'You\u2019re Booked',
    more:'This is a stand-alone event, on a day separate from your regular weekly gigs. It is {more} more than your usual gig. If you want it, choose a date here.',
    moreFull:'(Making the full price {usual} + {more} = {price})',
    alone:'This is a stand-alone event, on a day separate from your regular weekly gigs. It is {price}. If you want it, choose a date here.',
    free:'This is a stand-alone event, on a day separate from your regular weekly gigs. There is no extra cost. If you want it, choose a date here.',
    button:'Add To My Venue \u2192',evButton:'Book This Event \u2192',
    edOut:'Let\u2019s Work Together',
    noteOut:'We host karaoke, trivia, music bingo and themed events, and we would love to bring one to {venue}. Here\u2019s a look at what\u2019s coming up for {month}.\n\nPick anything that sounds like your crowd. We\u2019re happy to customize details for your space and schedule.',
    onceOut:'Would you want to run this at your venue? It is {price}. If you want it, choose a date here.',
    aloneOut:'This is a full themed event we can bring to your venue. It is {price}. If you want it, choose a date here.',
    freeOut:'We would love to bring this to your venue at no cost. If you want it, choose a date here.',
    vnOut:'Events can be booked as a one-time night.\nWeekly karaoke, trivia and music bingo nights are available too.\nNeed something custom? Let us build it for your crowd.',
    priceEvents:'Stand-Alone Events',priceHead:'Pricing At A Glance',priceNote:'On top of your regular {usual} gig price, so {price} total',
    vnHead:'Venue Notes',vn:'Events can be added to your existing weekly lineup.\nPizazz Gigs are enhancements (themed versions of karaoke, bingo or trivia).\nStand-alone events are larger, fully themed experiences.\nNeed something custom? Let us build it for your crowd.',
    closing:'Ready To Add An Event?',book:'View My Lineup',reply:'Questions? Just reply to this email\nor reach out directly.',
    sign:'Ahnna\nBelladonna Entertainment',web:'www.belladonnanights.com'},
  look:{bg:'#fbf4e6',card:'#fffaf0',border:'#e3d3b4',text:'#221a17',soft:'#6b5d52',accent:'#4a0f24',good:'#14543a',btn:'#4a0f24',btnText:'#ffffff',gold:'#e8cd92',dark:'#11100f',font:'Trebuchet',headFont:'Georgia',sz_head:100,sz_title:100,sz_pz:100,sz_ev:100,sz_price:100,sz_notes:100,sz_footer:100,sz_btnPz:190,sz_btnEv:190,sz_btnBook:190,sz_seal:56,btnSize:13,headSize:50,nameSize:19,textSize:14,pic:200,radius:8,btnShape:'soft'},
  blocks:[{id:'top',type:'top'},{id:'pizazz',type:'pizazz'},{id:'events',type:'events'},{id:'prices',type:'prices'},{id:'vnotes',type:'vnotes'},{id:'closing',type:'closing'},{id:'sign',type:'sign'}]
};
/* her brand fonts: live in the preview and the picture; headings go out as pictures so every inbox shows them */
const BRAND={'Bebas Neue':"'Bebas Neue',Impact,'Arial Narrow',sans-serif",Cinzel:"Cinzel,Georgia,serif",'Cormorant Garamond':"'Cormorant Garamond',Garamond,Georgia,serif",'EB Garamond':"'EB Garamond',Garamond,Georgia,serif",'DM Sans':"'DM Sans',Arial,sans-serif",'Josefin Sans':"'Josefin Sans','Trebuchet MS',sans-serif"};
const FONT_CSS='https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Cinzel:wght@400;700&family=Cormorant+Garamond:ital,wght@0,400;0,700;1,700&family=EB+Garamond:ital,wght@0,400;0,700;1,400;1,700&family=DM+Sans:wght@400;700&family=Josefin+Sans:wght@400;700&display=swap';
const FONT_LINK='<link rel="stylesheet" href="'+FONT_CSS+'">';
const FONTS={...BRAND,Trebuchet:"'Trebuchet MS',Helvetica,Arial,sans-serif",Arial:'Arial,Helvetica,sans-serif',Verdana:'Verdana,Geneva,sans-serif',Georgia:"Georgia,'Times New Roman',serif",Palatino:"Palatino,'Palatino Linotype','Book Antiqua',serif",Times:"'Times New Roman',Times,serif",Courier:"'Courier New',Courier,monospace"};
/* a line she has emptied stays empty, so it drops out of the email */
const wd=k=>{const w=DES.words||{};return k in w?w[k]:STD.words[k];};
/* every part of the email has its own font; one left alone follows the old heading or body choice */
const HEAD_FONTS=[['fTitle','Title'],['fMonth','Month Line'],['fHello','Greeting'],['fHead','Section Headings'],['fName','Event Names']];
const TEXT_FONTS=[['fText','Paragraphs'],['fPrice','Pricing List'],['fBtn','Buttons And Tags'],['fSign','Sign-Off And Footer']];
const lk=()=>{const L=Object.assign({},STD.look,DES.menu||{});HEAD_FONTS.forEach(([k])=>L[k]=L[k]||L.headFont);TEXT_FONTS.forEach(([k])=>L[k]=L[k]||L.font);return L;};
const blocks=()=>{const b=(DES.blocks||[]).slice();STD.blocks.forEach((s,i)=>{if(!b.some(x=>x.type===s.type))b.splice(Math.min(i,b.length),0,Object.assign({},s));});return b;};
const fill=(t,vars)=>String(t||'').replace(/\{(\w+)\}/g,(m,k)=>k in vars?vars[k]:m).replace(/[ \t]{2,}/g,' ').trim();

/* ── the email ── */
const monthWord=()=>new Date(month+'-15T12:00:00').toLocaleDateString('en-US',{month:'long'});
function words(v){
  const who=((M.picks||{})[venueKey(v)]||{})._to,list=contacts(v);
  const first=who&&who.length===1?((list.find(c=>c.email===who[0])||{}).name||'').trim().split(/\s+/)[0]:'';
  const vars={venue:v.name,name:first||'there',month:monthWord()};
  return {
    hello:fill(wd('hello'),vars),
    edition:fill(wd(v.outreach?'edOut':'edition'),vars),
    headline:fill(M.headline||wd('headline'),vars),
    note:fill(v.outreach?wd('noteOut'):M.note||wd('note'),vars),
    closing:fill(M.closing||wd('closing'),vars),
    subject:fill(M.subject||wd('subject'),vars)||(monthWord()+' at '+v.name)
  };
}
const br=s=>E(s).replace(/\n/g,'<br>');
const gameWord=c=>{const k=plannerKindKey(c.night);return isGame(k)?k.toLowerCase():'';};
const lineVars=c=>({price:money(c.price),more:money(c.extra),usual:money(c.rate),gig:gameWord(c),month:monthWord()});
const isPz=c=>c.once||c.type==='pizazz';
const inclLine=c=>fill(wd('included'),lineVars(c));
const addLine=c=>c.out?fill(wd(c.mode!=='paid'?'freeOut':c.once?'onceOut':'aloneOut'),lineVars(c)):fill(wd(c.once?(c.mode==='paid'?'once':'onceFree'):c.mode!=='paid'?'free':c.extra?'more':'alone'),lineVars(c));
const fullLine=c=>!c.once&&c.mode==='paid'&&c.extra?fill(wd('moreFull'),lineVars(c)):'';
/* pizazz gigs first (included, then one-time), then stand-alone events (booked, then offered) */
const inOrder=v=>included(v).sort((a,b)=>rankOf(a.c)-rankOf(b.c));
const rankOf=c=>(isPz(c)?0:2)+(c.mode==='inc'?0:1);
const blockSrc=(b,srcFor)=>b.url?E(b.url):b.poster?srcFor(b.poster):'';
const ART='https://belladonnanights.github.io/belladonnahqapp/email-';
const venueNote=v=>String(((M.picks||{})[venueKey(v)]||{})._note||'').trim();
/* what each event costs this venue, for the list at the bottom */
const priceWord=c=>c.mode==='inc'?(c.type==='pizazz'?'Included':wd('booked')):c.mode==='free'?'No Extra Cost':!c.once&&c.extra?'+'+money(c.extra):money(c.price);
function emailHtml(v,token,srcFor,sample){
  const W=words(v),list=sample||inOrder(v),L=lk();
  const link=q=>PAGE+'?v='+token+(TRACK?'&amp;r='+TRACK:'')+(q||'');
  const fam=k=>'font-family:'+(FONTS[L[k]]||FONTS.Georgia)+';',B=k=>'font-weight:'+(L[k]==='Bebas Neue'?'normal':'bold')+';',pics=k=>BRAND[L[k]]?' data-bf="1"':'';
  const F=fam('fText');
  const vars={venue:v.name,month:monthWord()},say=k=>fill(wd(k),vars);
  const txt=(t,size,color,extra,font)=>t?'<div style="'+(font||F)+'font-size:'+size+'px;line-height:1.55;color:'+color+';'+(extra||'')+'">'+br(t)+'</div>':'';
  const tbl=(rows,extra)=>'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;'+(extra||'')+'">'+rows+'</table>';
  const radius=L.btnShape==='round'?30:L.btnShape==='soft'?7:0;
  const rule='<td style="vertical-align:middle"><div style="border-top:1px solid '+L.accent+';height:0;font-size:0;line-height:0">&nbsp;</div></td>';
  const flanked=(k,t,size,color,space)=>t?tbl('<tr>'+rule+'<td style="padding:0 10px;text-align:center;white-space:nowrap;'+fam(k)+'font-size:'+size+'px;'+B(k)+'letter-spacing:'+space+'px;text-transform:uppercase;color:'+color+'"'+pics(k)+'>'+E(t)+'</td>'+rule+'</tr>'):'';
  const art=k=>artId(k)?srcFor(artId(k)):'';
  const wide=(src,alt,href,pct)=>{const p=Number(pct)||100,i='<img src="'+src+'" width="'+Math.round(6*p)+'" alt="'+E(alt)+'" style="display:block;width:'+p+'%;height:auto;border:0;margin:0 auto">';return '<div style="text-align:center">'+(href?'<a href="'+href+'">'+i+'</a>':i)+'</div>';};
  const pbtn=(k,t,href)=>art(k)?'<a href="'+href+'"><img src="'+art(k)+'" width="'+L['sz_'+k]+'" alt="'+E(t||'Book')+'" style="display:inline-block;width:100%;max-width:'+L['sz_'+k]+'px;height:auto;border:0"></a>':'';
  const head=(k,t,size,color,extra)=>txt(t,size,color,extra,fam(k)).replace('<div ','<div'+pics(k)+' ');
  const band=t=>t?'<div style="background:'+L.accent+';padding:12px 14px;text-align:center">'+head('fHead',t,17,'#f7ead2','letter-spacing:4px;text-transform:uppercase;'+B('fHead'))+'</div>':'';
  const tab=t=>t?'<div style="padding:16px 20px 4px;text-align:center"><div'+pics('fHead')+' style="'+fam('fHead')+'display:inline-block;background:'+L.gold+';color:'+L.text+';font-size:15px;'+B('fHead')+'letter-spacing:2px;text-transform:uppercase;padding:6px 22px;border-radius:4px">'+E(t)+'</div></div>':'';
  const btn=(t,href,bg,color,edge)=>t?'<a href="'+href+'" style="'+fam('fBtn')+'display:inline-block;background:'+bg+';border:1px solid '+edge+';color:'+color+';font-size:'+L.btnSize+'px;'+B('fBtn')+'letter-spacing:1px;text-transform:uppercase;text-decoration:none;padding:'+Math.round(L.btnSize*.85)+'px '+Math.round(L.btnSize*1.4)+'px;border-radius:'+radius+'px">'+E(t)+'</a>':'';
  const bookBtn=(it,pz)=>{
    const k=pz?'btnPz':'btnEv',w=wd(pz?'button':'evButton'),href=link('&amp;yes='+encodeURIComponent(it.key));
    const b=art(k)?pbtn(k,w,href):btn(w,href,pz?L.btn:L.gold,pz?L.btnText:L.text,pz?L.btn:'#8a6a34');
    return b?'<div style="margin-top:11px">'+b+'</div>':'';
  };
  const when=c=>day(c.date)+(clock(c.time)?' \u00b7 '+clock(c.time):'');
  const row=({it,c},i,some,two)=>{
    const src=urlOf(it)?E(urlOf(it)):posterOf(it)&&srcFor(posterOf(it)),pz=isPz(c),open=c.mode!=='inc';
    /* posters are 4:5 */
    const img=src?'<img src="'+src+'" width="'+L.pic+'" alt="'+E(it.name)+'" style="display:block;width:100%;max-width:'+L.pic+'px;height:auto;margin:0 auto;border-radius:'+L.radius+'px;border:0">':'';
    const pic=src?'<td width="'+(L.pic+14)+'" style="width:'+Math.round((L.pic+14)/6)+'%;vertical-align:top;padding:0 14px 0 0">'+img+'</td>':'';
    const body=head('fName',(it.pizazz?'\u2605 ':'')+it.name,L.nameSize,L.accent,B('fName')+'text-transform:uppercase;line-height:1.25')+
      (open||c.tbd?'':txt(when(c),13,L.soft,'margin-top:4px'))+
      txt(lib(it).blurb,L.textSize,L.text,'margin-top:7px')+
      (open?(pz?(c.mode!=='paid'?txt('This one is included, at no extra cost.',13,L.good,'font-weight:bold;margin-top:7px'):txt(money(c.price),16,L.text,'font-weight:bold;margin-top:7px')):txt(addLine(c),13,L.text,'margin-top:7px')+txt(fullLine(c),12,L.soft,'margin-top:3px'))
        :c.type==='pizazz'?''
        :wd('booked')?'<div style="margin-top:9px"><span style="'+fam('fBtn')+'display:inline-block;background:#e2f3ea;color:'+L.good+';font-size:12px;font-weight:bold;padding:5px 12px;border-radius:20px">'+E(wd('booked'))+'</span></div>':'');
    /* the button sits apart from the words, so two side by side line up; a gig they already run says so just above it */
    const foot=open?bookBtn(it,pz):c.type==='pizazz'?txt(wd('inclTag'),12,L.good,'font-style:italic;margin-top:9px')+bookBtn(it,true).replace('margin-top:11px','margin-top:4px'):'';
    if(two)return [img+'<div style="margin-top:'+(img?10:0)+'px">'+body.replace(/text-align:left/g,'text-align:center')+'</div>',foot.replace(/text-align:left/g,'text-align:center')];
    return '<div style="padding:14px 20px;'+(i<some.length-1?'border-bottom:1px solid '+L.border:'')+'">'+tbl(pic&&foot
      /* short blurb: the button drops to the bottom of the poster; long blurb: it just follows the words */
      ?'<tr>'+pic.replace('<td ','<td rowspan="2" ')+'<td style="vertical-align:top;text-align:left">'+body+'</td></tr><tr><td height="1" style="height:1px;vertical-align:bottom;text-align:left">'+foot.replace(/display:inline-block;width:100%/g,'display:inline-block;vertical-align:bottom;width:100%')+'</td></tr>'
      :'<tr>'+pic+'<td style="vertical-align:top;text-align:left">'+body+foot+'</td></tr>')+'</div>';
  };
  let h='<div style="background:'+L.bg+';max-width:600px;margin:0 auto">'+
    wide(art('head')||ART+'head.jpg','Belladonna Entertainment','https://www.belladonnanights.com',L.sz_head);
  const bannerHtml=x=>{
    const id=bannerOf(x.it),src=id&&x.c.mode!=='inc'&&srcFor(id);
    return src?'<div style="padding:4px 0">'+wide(src,x.it.name+' \u00b7 '+priceWord(x.c),link('&amp;yes='+encodeURIComponent(x.it.key)),L.sz_ev)+'<div style="text-align:center">'+bookBtn(x.it,false)+'</div></div>':'';
  };
  /* with four or more featured gigs, the event banners sit in the middle of them */
  const on=t=>blocks().some(b=>b.type===t&&!b.off);
  const between=on('pizazz')&&on('events')&&list.filter(x=>isPz(x.c)).length>=4;
  const part=b=>{
    if(b.type==='top'){
      const vnote=venueNote(v);
      const hi=head('fHello',W.hello,25,L.accent,'font-style:italic;'+B('fHello')+'margin-bottom:8px')+txt(W.note,L.textSize,L.text);
      const card=vnote?'<div style="background:'+L.card+';border:1px solid '+L.border+';border-radius:6px;padding:14px">'+
        (art('seal')?'<img src="'+art('seal')+'" width="'+L.sz_seal+'" alt="" style="display:block;width:'+L.sz_seal+'px;max-width:100%;height:auto;margin:0 0 8px auto;border:0">':'<div style="'+fam('fTitle')+'width:42px;height:42px;line-height:42px;border-radius:21px;background:'+L.accent+';color:'+L.gold+';font-size:24px;font-style:italic;text-align:center;margin:0 0 8px auto">B</div>')+
        head('fHead',say('noteHead'),15,L.accent,B('fHead')+'letter-spacing:2px;text-transform:uppercase')+txt(vnote,13,L.text,'margin-top:8px')+'</div>':'';
      h+=art('title')&&!v.outreach?wide(art('title'),say('kicker')+' '+W.headline,'',L.sz_title):'<div style="padding:12px 24px 4px;text-align:center">'+flanked('fTitle',say('kicker'),20,L.text,5)+
        head('fTitle',W.headline,Math.round(L.headSize*.7),L.text,'font-size:min('+L.headSize+'px,'+(L.headSize*.18).toFixed(1)+'vw);overflow-wrap:break-word;'+B('fTitle')+'text-transform:uppercase;line-height:1.02;margin:4px 0 8px')+
        head('fMonth',monthWord(),20,L.accent,B('fMonth')+'letter-spacing:6px;text-transform:uppercase')+flanked('fMonth',W.edition,14,L.accent,3)+'</div>'+
        '<div style="padding:14px 24px 18px">'+tbl('<tr><td '+(card?'width="54%" ':'')+'style="vertical-align:top;text-align:left'+(card?';width:54%;padding-right:14px;border-right:1px solid '+L.border:'')+'">'+hi+'</td>'+(card?'<td style="vertical-align:top;padding-left:14px;text-align:left">'+card+'</td>':'')+'</tr>')+'</div>';
    }
    else if(b.type==='pizazz'){const some=list.filter(x=>isPz(x.c));if(some.length)h+=(art('pz')?wide(art('pz'),say('pzHead'),'',L.sz_pz):band(say('pzHead')))+
      (()=>{
      if(some.length===3)return some.map((x,i)=>row(x,i,some)).join('');
      const cell=(html,solo,pad,valign)=>'<td width="50%" align="center"'+(solo?' colspan="2"':'')+' style="width:50%;vertical-align:'+valign+';padding:'+pad[0]+'px '+(solo?'25%':'9px')+' '+pad[1]+'px;text-align:center">'+html+'</td>';
      const grid=(a,from)=>{let rows='';
        for(let i=0;i<a.length;i+=2){
          const solo=i+1>=a.length,pair=a.slice(i,i+2).map((x,j)=>row(x,from+i+j,some,true));
          rows+='<tr>'+pair.map(p=>cell(p[0],solo,[14,0],'top')).join('')+'</tr><tr>'+pair.map(p=>cell(p[1],solo,[0,18],'bottom')).join('')+'</tr>';
        }
        return tbl(rows,'table-layout:fixed');};
      const mid=between?list.filter(x=>!isPz(x.c)).map(bannerHtml).join(''):'';
      if(!mid)return grid(some,0);
      const cut=2*Math.floor(some.length/4);
      return grid(some.slice(0,cut),0)+mid+grid(some.slice(cut),cut);
    })()+
      /* said once for the whole section, not on every card */
      [some.some(x=>x.c.mode!=='inc')?say('runOne'):'',v.outreach?'':say('optOut')].map((t,i)=>txt(t,i?12:L.textSize,i?L.soft:L.text,'padding:'+(i?4:14)+'px 24px '+(i?14:0)+'px;text-align:center')).join('');}
    else if(b.type==='events'){const some=list.filter(x=>!isPz(x.c));if(!some.length)return;
      /* an event with its own banner shows as that banner; the rest follow as usual */
      const rest=[];let shown=false;
      some.forEach(x=>{
        const banner=bannerHtml(x);
        if(!banner){rest.push(x);return;}
        shown=true;
        if(!between)h+=banner;
      });
      if(rest.length)h+=tab(say(shown?'evMore':'evHead'))+rest.map((x,i)=>row(x,i,rest)).join('');
    }
    else if(b.type==='prices'){
      /* a menu card: gigs and events listed apart, one ruled line each */
      const line=({it,c},i)=>{const p=priceWord(c)||(isPz(c)?'Included':''),inc=c.mode==='inc'||p==='Included';
        /* "+$50" alone reads as the whole price, so say what it adds to */
        const more=c.mode==='paid'&&!c.once&&c.extra?fill(wd('priceNote'),lineVars(c)):'',pad=more?'11px 8px 2px 0':'11px 8px 11px 0';
        return '<tr><td style="'+fam('fName')+'font-size:15px;line-height:1.35;color:'+L.text+';padding:'+pad+';text-align:left;vertical-align:middle'+(i?';border-top:1px solid '+L.border:'')+'">'+E(it.name)+'</td>'+
          '<td style="'+fam('fPrice')+(inc?'font-size:12px;font-style:italic;color:'+L.good:'font-size:18px;font-weight:bold;color:'+L.accent)+';text-align:right;white-space:nowrap;vertical-align:middle;padding:'+(more?'11px 0 2px':'11px 0')+(i?';border-top:1px solid '+L.border:'')+'">'+E(p||'\u2014')+'</td></tr>'+(more?'<tr><td colspan="2" style="'+F+'font-size:11px;font-style:italic;line-height:1.35;color:'+L.soft+';text-align:right;padding:0 0 11px">'+E(more)+'</td></tr>':'');};
      const group=(label,a)=>a.length?(label?'<div style="'+fam('fHead')+'font-size:11px;letter-spacing:3px;text-transform:uppercase;text-align:center;color:'+L.accent+';background:'+L.gold+';padding:5px 8px;border-radius:3px;margin:10px 0 2px">'+E(label)+'</div>':'')+tbl(a.map(line).join('')):'';
      if(list.length)h+=(art('price')?'<div style="padding:8px 0 0">'+wide(art('price'),say('priceHead'),'',L.sz_price*(CUT[artId('price')]||1))+'</div>':tab(say('priceHead')))+
        '<div style="margin:10px 24px 14px;border:2px solid '+L.accent+';border-radius:10px;padding:4px;background:'+L.card+'"><div style="border:1px solid '+L.gold+';border-radius:6px;padding:2px 16px 6px">'+
        group('',list.filter(x=>isPz(x.c)))+group(say('priceEvents'),list.filter(x=>!isPz(x.c)))+'</div></div>';
    }
    else if(b.type==='vnotes'){
      const lines=String(wd(v.outreach?'vnOut':'vn')).split('\n').map(x=>fill(x,vars)).filter(Boolean);
      const strip=art('notes')||(wd('vnHead')===STD.words.vnHead?ART+'notes-head.png':'');
      if(lines.length)h+=(strip?wide(strip,wd('vnHead'),'',art('notes')?L.sz_notes:100):'')+'<div style="padding:8px 24px 18px">'+(strip?'':head('fHead',wd('vnHead')?'\ud83d\udccc '+say('vnHead'):'',17,L.accent,B('fHead')+'letter-spacing:3px;text-transform:uppercase;margin-bottom:8px'))+
        tbl(lines.map(x=>'<tr><td width="24" style="width:24px;'+F+'font-size:22px;line-height:21px;color:'+L.text+';vertical-align:top;padding:0 0 0 6px">\u2022</td><td style="'+F+'font-size:14px;line-height:1.5;color:'+L.text+';text-align:left;padding:0 0 3px">'+E(x)+'</td></tr>').join(''))+'</div>';
    }
    else if(b.type==='closing'){
      if(art('footer')){h+=wide(art('footer'),W.closing,link(),L.sz_footer);return;}
      /* made to match the header: same black, torn paper edge, lilies, gold rule */
      const flower=(side,align)=>'<td width="19%" style="width:19%;vertical-align:bottom"><img src="'+ART+'cta-'+side+'.png" width="112" alt="" style="display:block;width:100%;max-width:112px;height:auto;border:0;margin-'+align+':auto"></td>';
      const pic=(n,w)=>'<img src="'+ART+'cta-'+n+'.png" width="'+w+'" alt="" style="display:block;width:100%;max-width:'+w+'px;height:auto;border:0;margin:0 auto">';
      h+='<div style="padding-top:6px">'+pic('top',600)+'<div style="background:'+L.dark+'">'+tbl('<tr>'+flower('l','right')+'<td style="vertical-align:middle;text-align:center;padding:12px 6px 18px">'+
        head('fHead',W.closing,13,'#f7ead2','letter-spacing:2px;line-height:1.75;text-transform:uppercase')+
        '<div style="padding:10px 0 12px">'+pic('rule',220)+'</div>'+
        (art('btnBook')?pbtn('btnBook',say('book'),link()):btn(say('book'),link(),L.dark,L.gold,L.gold))+txt(say('reply'),12,'#f7ead2','font-style:italic;margin-top:12px',fam('fSign'))+'</td>'+flower('r','left')+'</tr>')+'</div></div>';
    }
    else if(b.type==='sign'){
      const web=wd('web'),href='https://'+E(web.replace(/^https?:\/\//,''));
      if(wd('sign')||web)h+='<div style="background:'+L.dark+';text-align:center;padding:6px 20px 18px">'+txt(wd('sign'),13,'#d9c8ae','',fam('fSign'))+(web?'<div style="'+fam('fSign')+'font-size:13px;margin-top:4px"><a href="'+href+'" style="color:'+L.gold+'">'+E(web)+'</a></div>':'')+'</div>';
    }
    else if(b.type==='text')h+=txt(fill(b.text,vars),b.big?21:L.textSize,L.text,'padding:12px 24px;text-align:center'+(b.big?';font-weight:bold':''));
    else if(b.type==='image'){const src=blockSrc(b,srcFor);if(src)h+='<div style="padding:10px 24px"><img src="'+src+'" width="552" alt="" style="display:block;width:100%;height:auto;margin:0 auto;border-radius:'+L.radius+'px;border:0"></div>';}
  };
  /* the reply button is the one button in the email, so it is there even with the ending switched off */
  const lone=()=>'<div style="padding:16px 20px;text-align:center">'+(art('btnBook')?pbtn('btnBook',say('book'),link()):btn(say('book'),link(),L.btn,L.btnText,L.btn))+'</div>';
  /* each part is wrapped so the design screen can point to it */
  blocks().forEach(b=>{if(b.off)return;const at=h.length;part(b);if(h.length>at)h=h.slice(0,at)+'<div data-bk="'+E(b.id)+'">'+h.slice(at)+'</div>';});
  if(!on('closing'))h+=lone();
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td align="center" style="padding:0">'+
    '<table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;max-width:600px;margin:0 auto"><tr><td style="padding:0;text-align:left">'+h+'</div></td></tr></table></td></tr></table>';
}
function emailText(v,token){
  const W=words(v);
  return W.hello+'\n'+W.headline+' - '+monthWord()+'\n\n'+W.note+(venueNote(v)?'\n\n'+venueNote(v):'')+'\n\n'+inOrder(v).map(({it,c})=>it.name+(c.date?' - '+day(c.date):'')+' - '+(c.mode!=='inc'?addLine(c)+(fullLine(c)?' '+fullLine(c):''):c.type==='pizazz'?inclLine(c):wd('booked'))+(lib(it).blurb?'\n'+lib(it).blurb+'\n':'')).join('\n')+
    '\n\nSee it all here: '+PAGE+'?v='+token+(TRACK?'&r='+TRACK:'')+'\n\n'+W.closing+'\n\n'+wd('sign')+'\n'+wd('web');
}

/* ── the design screen ── */
/* what she writes herself; everything else is automatic wording and stays folded away */
const YOURS=['subject','hello','note','closing','sign'];
const MONTH_KEYS=[['subject','Subject Line'],['headline','Headline'],['note','A Note Under The Headline',1],['closing','Last Line',1]];
const FIELDS=[['Top Of The Email',[['subject','Subject Line'],['hello','Greeting',1],['headline','Headline'],['note','A Note Under The Headline',1]]],
  ['Title And Greeting',[['kicker','Small Word Above The Title'],['edition','Line Under The Month'],['noteHead','Venue Note Heading']]],
  ['Pizazz Gigs',[['pzHead','Section Heading'],['runOne','Line Above The Gigs',1],['optOut','Opt Out Line',1],['inclTag','Word Above The Button'],['included','They Already Run This Gig, On Their Reply Page',1],['once','One-Time Gig, On Their Reply Page',1],['onceFree','No Cost Gig, On Their Reply Page',1]]],
  ['Stand-Alone Events',[['evHead','Section Heading'],['evMore','Heading Under A Banner'],['evButton','Yes Button'],['more','Costs More Than Their Usual Gig',1],['moreFull','The Math Under It',1],['alone','Full Price Only',1],['free','No Extra Cost',1],['booked','Already Booked Label']]],
  ['For Prospects And Leads',[['edOut','Line Under The Month'],['noteOut','Greeting Message',1],['onceOut','Pizazz Gig With A Price',1],['aloneOut','Stand-Alone Event With A Price',1],['freeOut','No Cost',1],['vnOut','Notes, One Per Line',1]]],
  ['Pricing And Venue Notes',[['priceEvents','Price List: Events Label'],['priceHead','Pricing Heading'],['priceNote','Small Line Under An Extra Price',1],['vnHead','Venue Notes Heading'],['vn','Venue Notes, One Per Line',1]]],
  ['Buttons And Ending',[['button','Pizazz Yes Button'],['closing','Last Line',1],['book','Reply Button'],['reply','Under The Bottom Button',1],['sign','Sign-Off',1],['web','Website']]]];
const FILLS=[['venue','Venue Name'],['name','First Name'],['month','Month'],['price','Full Price'],['more','Extra Amount'],['usual','Usual Price'],['gig','Gig Type']];
const COLORS=[['bg','Background'],['card','Note Box'],['border','Divider Lines'],['text','Main Text'],['soft','Small Text'],['accent','Headings And Bands'],['good','Included Text'],['btn','Button'],['btnText','Button Text'],['gold','Gold Accents'],['dark','Bottom Background']];
function saveDes(){clearTimeout(desT);desT=setTimeout(flushDes,600);}
function flushDes(){if(!desT)return;clearTimeout(desT);desT=0;writeHq('lineup-design',DES);}
/* the venue shown in the preview; before any events are picked, sample ones stand in */
function dzVenue(){
  const all=anyList();
  return all.find(v=>venueKey(v)===DZ.venue)||all.slice().sort((a,b)=>included(b).length-included(a).length)[0]||{name:'Your Venue'};
}
function dzSample(){
  const real=items(),L=real.length?real:[{key:'sample',name:'Sample Event',on:[]}],base={night:'',date:month+'-12',time:'19:00',price:'250',extra:50,rate:200};
  const kinds=[{type:'pizazz',mode:'inc'},{type:'event',mode:'paid',once:true},{type:'event',mode:'paid'}];
  return kinds.map((k,i)=>({it:L[i%L.length],c:Object.assign({},base,k,{night:(dzVenueNight()||'')},k.once?{price:'200'}:{})}));
}
const dzVenueNight=()=>{const n=nights(dzVenue())[0];return n?n.kind:'';};
function dzPreview(){
  const ov=document.getElementById('luDz');if(!ov)return;
  const v=dzVenue(),real=included(v).length,sample=real?null:dzSample(),f=ov.querySelector('iframe');
  ov.querySelector('.dz-subj').textContent='Subject: '+words(v).subject;
  ov.querySelector('.dz-sample').textContent=real?'':'Showing sample events and prices until this venue has events picked.';
  const html=emailHtml(v,'preview',id=>POSTERS[id]||'',sample);
  const doc=f.contentDocument;
  if(f.dataset.on&&doc&&doc.body)doc.body.innerHTML=html;
  else{f.dataset.on='1';f.onload=()=>f.contentDocument&&f.contentDocument.addEventListener('click',dzTapPreview);f.srcdoc='<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+FONT_LINK+'<body style="margin:0">'+html+'</body>';}
}
/* tapping a setting outlines what it changes: draw the email again with only that setting altered and compare */
function dzChanged(ref){
  const v=dzVenue(),sample=included(v).length?null:dzSample();
  const render=()=>{const t=document.createElement('template');t.innerHTML=emailHtml(v,'preview',id=>POSTERS[id]||'',sample);return t.content;};
  const before=render(),des=DES,own=M,library=LIB;let after;
  try{
    DES=Object.assign({},des);M=Object.assign({},own);
    if(ref.w){const s=String(wd(ref.w)).split('\n').map(x=>x+'\u00a7').join('\n');DES.words=Object.assign({},des.words||{},{[ref.w]:s});if(M[ref.w])M[ref.w]=s;}
    else if(ref.evb){LIB=Object.assign({},library,{[ref.evb]:Object.assign({},library[ref.evb]||{},{banner:'hl-sample'})});POSTERS['hl-sample']='data:,x';}
    else if(ref.art){DES.art=Object.assign({},des.art||{},{[ref.art]:'hl-sample'});POSTERS['hl-sample']='data:,x';}
    else{
      const k=ref.l,cur=lk()[k];
      const other=typeof cur==='number'?cur+1:k==='font'||/^f[A-Z]/.test(k)?(cur==='Verdana'?'Arial':'Verdana'):k==='btnShape'?(cur==='round'?'square':'round'):'#010203';
      DES.menu=Object.assign({},des.menu||{},{[k]:other});
    }
    after=render();
  }finally{DES=des;M=own;LIB=library;delete POSTERS['hl-sample'];}
  const found=[],text=n=>[...n.childNodes].filter(c=>c.nodeType===3).map(c=>c.textContent).join('');
  const attrs=n=>[...n.attributes||[]].map(a=>a.name+'='+a.value).join('|');
  const walk=(a,b,path)=>{
    if(path.length&&(a.tagName!==b.tagName||attrs(a)!==attrs(b)||text(a)!==text(b)))found.push(path);
    if(a.tagName!==b.tagName)return;
    if(a.children.length!==b.children.length){if(path.length)found.push(path);return;}
    [...a.children].forEach((c,i)=>walk(c,b.children[i],path.concat(i)));
  };
  walk(before,after,[]);
  return found;
}
let flashed=[],flashTimer=null;
function dzFlash(ref,quiet){
  const ov=document.getElementById('luDz');if(!ov)return;
  clearTimeout(flashTimer);
  const off=()=>{flashed.forEach(([el,was])=>{el.style.outline=was[0];el.style.outlineOffset=was[1];});flashed=[];};
  off();
  const f=ov.querySelector('iframe'),doc=f.contentDocument;if(!doc||!doc.body)return;
  let els=[];
  if(ref.w==='subject')els=[ov.querySelector('.dz-subj')];
  else if(ref.b)els=[doc.body.querySelector('[data-bk="'+ref.b+'"]')].filter(Boolean);
  else els=[...new Set(dzChanged(ref).map(p=>p.reduce((n,i)=>n&&n.children[i],doc.body)).filter(Boolean))];
  if(!els.length){if(!quiet)toast(/Out$/.test(ref.w||'')&&!dzVenue().outreach?'That only shows for prospects and leads. Pick one at the top.':'That one is not showing in this preview.');return;}
  els.forEach(el=>{flashed.push([el,[el.style.outline,el.style.outlineOffset]]);el.style.outline='3px solid #ff1f8f';el.style.outlineOffset='-3px';});
  const first=els[0];
  if(first.ownerDocument===doc&&f.offsetParent){const w=f.contentWindow,r=first.getBoundingClientRect();if(r.top<0||r.bottom>w.innerHeight)w.scrollTo({top:w.scrollY+r.top-w.innerHeight/4,behavior:'smooth'});}
  flashTimer=setTimeout(off,2200);
}
function dzPoint(e){
  const t=e.target;if(!t.closest||!t.closest('.dz-ctl')||t.closest('[data-dz]'))return;
  const label=t.closest('label'),card=t.closest('.lu-card');
  const next=label&&label.nextElementSibling,word=t.closest('[data-w],[data-m]')||(next&&(next.hasAttribute('data-w')||next.hasAttribute('data-m'))?next:null);
  const look=t.closest('[data-l]')||(label&&label.querySelector('[data-l]'));
  const art=card&&card.querySelector('[data-art]');
  const ref=word?{w:word.dataset.w||word.dataset.m}:look?{l:look.dataset.l}:art?{art:art.dataset.art}:card&&card.dataset.evcard?{evb:card.dataset.evcard}:card&&card.dataset.b?{b:card.dataset.b}:null;
  if(!ref)return;
  DZ.point=ref;dzFlash(ref);
}
/* how big each picture shows: buttons and the seal in pixels, wide pieces as a share of the email */
const SIZES={btnPz:[90,340],btnEv:[90,340],btnBook:[90,340],seal:[30,170]};
const standAlone=()=>items().filter(it=>{const l=lib(it);return !l.pz||gameOf(it)==='sep';});
/* one banner card for each stand-alone event */
function bannerCards(){
  const list=standAlone();
  return '<div class="lu-sec">Stand-Alone Event Banners</div>'+(list.length?list.map(it=>{const id=bannerOf(it),d=POSTERS[id];
    return '<div class="lu-card" data-evcard="'+E(it.key)+'"><div class="dz-row"><b>'+E(it.name)+'</b><small>1200 wide</small></div>'+(d?'<img class="dz-pic" src="'+d+'" alt="">':'')+
      '<div class="lu-btns"><label class="btn-sm lu-up">'+(id?'Change Banner':'Upload A PNG')+'<input type="file" accept="image/*" data-evb="'+E(it.key)+'"></label>'+(id?'<button class="btn-sm" data-dz="evbdel" data-k="'+E(it.key)+'">Remove</button>':'')+'</div>'+(id?sizeRow('ev'):'')+'</div>';}).join(''):'<div class="lu-none">No stand-alone events this month.</div>');
}
async function addBanner(key,file){
  try{
    toast('Adding picture\u2026');
    const data=await artData(file,1200),pid='lp_'+rand(20);
    await portal(pid).set({type:'lineupPoster',img:data});POSTERS[pid]=data;setLib(key,{banner:pid});toast('Banner added.');
  }catch(err){toast('Picture not saved: '+err.message,true);}
}
/* a banner uploaded before banners belonged to events moves onto its event */
function adoptBanner(){
  const id=DES.art&&DES.art.ev;if(!id)return;
  const key=DES.evFor||(standAlone()[0]||{}).key;if(!key)return;
  if(!(LIB[key]||{}).banner)setLib(key,{banner:id});
  const A=Object.assign({},DES.art);delete A.ev;DES.art=A;delete DES.evFor;saveDes();
}
function sizeRow(k){const r=SIZES[k]||[30,100],v=lk()['sz_'+k];return '<label class="lu-l">Size</label><input type="range" min="'+r[0]+'" max="'+r[1]+'" value="'+v+'" data-l="sz_'+k+'" style="width:100%">';}
/* tap a line in the preview and its box opens: draw once with a hidden tag on every wording, then read the tag under the finger */
function dzTapPreview(e){
  e.preventDefault();
  const ov=document.getElementById('luDz');if(!ov)return;
  const doc=ov.querySelector('iframe').contentDocument,v=dzVenue(),sample=included(v).length?null:dzSample();
  const des=DES,own=M,tag=(t,k)=>String(t).split('\n').map(x=>x.trim()?x+'\u2063'+k+'\u2063':x).join('\n');
  let marked;
  try{
    DES=Object.assign({},des);M=Object.assign({},own);
    const words=Object.assign({},des.words||{});
    FIELDS.forEach(g=>g[1].forEach(([k])=>{const t=String(wd(k));if(t.trim())words[k]=tag(t,k);if(M[k]&&MONTH_KEYS.some(m=>m[0]===k))M[k]=tag(M[k],k);}));
    DES.words=words;
    const t=document.createElement('template');t.innerHTML=emailHtml(v,'preview',id=>POSTERS[id]?'p:'+id:'',sample);marked=t.content;
  }finally{DES=des;M=own;}
  const path=[];for(let el=e.target;el&&el!==doc.body;el=el.parentElement)path.unshift([...el.parentElement.children].indexOf(el));
  let key='';
  for(let n=path.length;n&&!key;n--){
    const el=path.slice(0,n).reduce((x,i)=>x&&x.children[i],marked);if(!el)continue;
    const found=([...el.childNodes].filter(c=>c.nodeType===3).map(c=>c.textContent).join('')+(el.getAttribute('alt')||'')).match(/\u2063(\w+)\u2063/);
    if(found)key=found[1];
  }
  if(!key){if(e.target.textContent.trim())toast('That comes from the event or venue, not from these words.');return;}
  const month_=!!own[key]&&MONTH_KEYS.some(m=>m[0]===key);
  DZ.tab='words';if(!month_&&!YOURS.includes(key))DZ.auto=true;
  if(DZ.show!=='edit'){const t=ov.querySelector('[data-dz=toggle]');if(t)t.click();}
  dzControls();
  const box=ov.querySelector('.dz-ctl ['+(month_?'data-m':'data-w')+'="'+key+'"]');if(!box)return;
  box.scrollIntoView({block:'center'});box.focus({preventScroll:true});
  box.style.outline='3px solid #ff1f8f';setTimeout(()=>{box.style.outline='';},2200);
}
function dzControls(){
  const box=document.querySelector('#luDz .dz-ctl');if(!box)return;
  const top=box.scrollTop,L=lk();
  let h='<div class="dz-tabs">'+[['art','Pictures'],['words','Words'],['look','Look'],['layout','Layout']].map(t=>'<button class="btn-sm'+(DZ.tab===t[0]?' btn-gold':'')+'" data-dz="tab" data-t="'+t[0]+'">'+t[1]+'</button>').join('')+'</div>';
  if(DZ.tab==='art'){
    h+=ARTS.filter(a=>a[0]!=='ev').map(([k,label,size])=>{const d=POSTERS[artId(k)];return '<div class="lu-card"><div class="dz-row"><b>'+label+'</b><small>'+size+'</small></div>'+(d?'<img class="dz-pic" src="'+d+'" alt="">':'')+
      '<div class="lu-btns"><label class="btn-sm lu-up">'+(artId(k)?'Change Picture':'Upload A PNG')+'<input type="file" accept="image/*" data-art="'+k+'"></label>'+(artId(k)?'<button class="btn-sm" data-dz="artdel" data-k="'+k+'">Remove</button>':'')+'</div>'+(artId(k)||k==='head'?sizeRow(k):'')+'</div>';}).join('')+bannerCards();
  }else if(DZ.tab==='words'){
    const all=FIELDS.flatMap(g=>g[1]),box=(k,label,area,attr,val)=>'<label class="lu-l">'+label+'</label>'+(area?'<textarea class="form-textarea" rows="3" '+attr+'="'+k+'">'+E(val)+'</textarea>':'<input class="form-input" '+attr+'="'+k+'" value="'+E(val)+'">');
    const field=([k,label,area])=>box(k,label,area,'data-w',wd(k))+(MONTH_KEYS.some(m=>m[0]===k)&&M[k]?'<div class="lu-none">'+E(monthName(month))+'\u2019s own box above is showing instead.</div>':'');
    h+='<div class="dz-fills"><span>Add A Fill-In At Your Cursor</span>'+FILLS.map(f=>'<button class="btn-sm" data-dz="fill" data-t="'+f[0]+'">'+f[1]+'</button>').join('')+'</div>'+
      '<div class="lu-sec">Yours To Edit: Just For '+E(monthName(month))+'</div><div class="lu-none">A blank box uses your every-month wording.</div>'+MONTH_KEYS.map(([k,label,area])=>box(k,label,area,'data-m',M[k]||'')).join('')+
      '<div class="lu-sec">Yours To Edit: Every Month</div>'+YOURS.map(k=>field(all.find(f=>f[0]===k))).join('')+
      '<div class="lu-sec"><button class="btn-sm" data-dz="auto">'+(DZ.auto?'\u25be':'\u25b8')+' Automatic Wording</button></div>'+
      (DZ.auto?FIELDS.map(([title,list])=>{const rest=list.filter(f=>!YOURS.includes(f[0]));return rest.length?'<div class="lu-sec">'+title+'</div>'+rest.map(field).join(''):'';}).join(''):'');
  }else if(DZ.tab==='look'){
    const pick=(k,label,opts)=>'<label>'+label+'<select class="form-input" data-l="'+k+'">'+opts.map(o=>'<option value="'+o[0]+'"'+(String(L[k])===String(o[0])?' selected':'')+'>'+o[1]+'</option>').join('')+'</select></label>';
    const range=(k,label,min,max)=>'<label>'+label+'<input type="range" min="'+min+'" max="'+max+'" value="'+L[k]+'" data-l="'+k+'"></label>';
    h+='<div class="lu-sec">Colors</div><div class="dz-grid">'+COLORS.map(c=>'<label>'+c[1]+'<input type="color" data-l="'+c[0]+'" value="'+L[c[0]]+'"></label>').join('')+'</div>'+
      '<div class="lu-sec">Fonts</div><div class="dz-grid">'+HEAD_FONTS.concat(TEXT_FONTS).map(([k,label])=>pick(k,label,Object.keys(FONTS).map(f=>[f,f]))).join('')+'</div>'+
      '<div class="lu-sec">Style</div><div class="dz-grid">'+pick('btnShape','Button Shape',[['round','Round'],['soft','Soft Corners'],['square','Square']])+'</div>'+
      '<div class="lu-sec">Sizes</div><div class="dz-grid">'+range('headSize','Title',30,64)+range('nameSize','Event Names',16,34)+range('textSize','Body Text',12,20)+range('pic','Poster Size',140,260)+range('radius','Box Corners',0,32)+range('btnSize','Typed Button Size',10,20)+'</div>';
  }else{
    const B=blocks(),names={top:'Title And Greeting',prices:'Pricing At A Glance',vnotes:'Venue Notes',pizazz:'Pizazz Gigs',events:'Stand-Alone Events',closing:'Last Line',sign:'Sign-Off',text:'Your Text',image:'Your Picture'};
    h+=B.map((b,i)=>'<div class="lu-card" data-b="'+b.id+'"><div class="dz-row"><b>'+names[b.type]+'</b><button class="btn-sm" data-dz="up"'+(i?'':' disabled')+'>\u2191</button><button class="btn-sm" data-dz="down"'+(i<B.length-1?'':' disabled')+'>\u2193</button>'+
      (b.type==='text'||b.type==='image'?'<button class="btn-sm" data-dz="del">Delete</button>':'<button class="btn-sm" data-dz="off">'+(b.off?'Show':'Hide')+'</button>')+'</div>'+
      (b.type==='text'?'<textarea class="form-textarea" rows="4" data-bt="text">'+E(b.text||'')+'</textarea><label class="lu-chk"><input type="checkbox" data-bt="big"'+(b.big?' checked':'')+'>Big And Bold</label>':'')+
      (b.type==='image'?(b.url||POSTERS[b.poster]?'<img class="dz-pic" src="'+E(b.url||POSTERS[b.poster])+'" alt="">':'')+'<label class="lu-l">Picture Link</label><input class="form-input" data-bt="url" inputmode="url" value="'+E(b.url||'')+'"><div class="lu-btns"><label class="btn-sm lu-up">Upload A Picture<input type="file" accept="image/*" data-bt="file"></label></div>':'')+'</div>').join('')+
      '<div class="lu-btns"><button class="btn-sm btn-gold" data-dz="addtext">+ Add Text</button><button class="btn-sm btn-gold" data-dz="addimage">+ Add A Picture</button></div>';
  }
  h+='<div class="lu-btns"><button class="btn-sm" data-dz="reset">Reset To Standard</button></div>';
  box.innerHTML=h;box.scrollTop=top;
}
function dzOpen(){
  if(!ready)return;
  let ov=document.getElementById('luDz');if(ov)ov.remove();
  ov=document.createElement('div');ov.id='luDz';
  const all=anyList();DZ.venue=venueKey(dzVenue());DZ.show='edit';
  ov.innerHTML='<div class="dz-bar"><b class="logo">Design <span class="logo-accent">Email</span></b><label>Previewing<select class="form-input" data-dzv>'+[['Our Venues',''],['Prospects','prospect'],['Leads','lead']].map(g=>'<optgroup label="'+g[0]+'">'+all.filter(v=>(v.outreach||'')===g[1]).map(v=>'<option value="'+E(venueKey(v))+'"'+(venueKey(v)===DZ.venue?' selected':'')+'>'+E(v.name)+'</option>').join('')+'</optgroup>').join('')+'</select></label><button class="btn-sm dz-toggle" data-dz="toggle">Show Preview</button><button class="btn-sm" data-dz="png">Download PNG</button><button class="btn-sm btn-gold" data-dz="done">Done</button></div>'+
    '<div class="dz-main" data-show="edit"><div class="dz-ctl"></div><div class="dz-view"><div class="dz-subj"></div><div class="dz-sample"></div><iframe title="Email preview"></iframe></div></div>';
  document.body.appendChild(ov);
  dzControls();dzPreview();
  ov.addEventListener('click',dzClick);ov.addEventListener('click',dzPoint);ov.addEventListener('input',dzInput);ov.addEventListener('change',dzChange);
  ov.addEventListener('focusin',e=>{if(e.target.dataset.w||e.target.dataset.m||e.target.dataset.bt==='text')DZ.last=e.target;});
  loadPosters(blocks().map(b=>b.poster).concat(items().map(posterOf),artIds())).then(()=>{dzControls();dzPreview();});
}
function dzBlocks(fn){const B=blocks();fn(B);DES.blocks=B;saveDes();dzControls();dzPreview();}
function dzClick(e){
  const b=e.target.closest('[data-dz]');if(!b)return;
  const a=b.dataset.dz,row=b.closest('[data-b]'),id=row&&row.dataset.b,ov=document.getElementById('luDz');
  if(a==='done'){flushDes();ov.remove();draw();}
  else if(a==='png'){const v=dzVenue();savePng(v,included(v).length?null:dzSample());}
  else if(a==='artdel'){const A=Object.assign({},DES.art||{});delete A[b.dataset.k];DES.art=A;saveDes();dzControls();dzPreview();}
  else if(a==='evbdel'){setLib(b.dataset.k,{banner:''});dzControls();dzPreview();}
  else if(a==='auto'){DZ.auto=!DZ.auto;DZ.last=null;dzControls();}
  else if(a==='tab'){DZ.tab=b.dataset.t;DZ.last=null;dzControls();}
  else if(a==='toggle'){DZ.show=DZ.show==='edit'?'view':'edit';ov.querySelector('.dz-main').dataset.show=DZ.show;b.textContent=DZ.show==='edit'?'Show Preview':'Show Editor';if(DZ.show==='view'&&DZ.point)setTimeout(()=>dzFlash(DZ.point,true),150);}
  else if(a==='fill'){
    const el=DZ.last;if(!el||!el.isConnected){toast('Tap inside a box first.',true);return;}
    const tag='{'+b.dataset.t+'}',s=el.selectionStart,n=el.selectionEnd;
    el.value=el.value.slice(0,s)+tag+el.value.slice(n);el.focus();el.setSelectionRange(s+tag.length,s+tag.length);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }
  else if(a==='up'||a==='down')dzBlocks(B=>{const i=B.findIndex(x=>x.id===id),j=i+(a==='up'?-1:1);if(B[j]){const t=B[i];B[i]=B[j];B[j]=t;}});
  else if(a==='off')dzBlocks(B=>{const x=B.find(x=>x.id===id);x.off=!x.off;});
  else if(a==='del'){if(confirm('Delete this from the email?'))dzBlocks(B=>B.splice(B.findIndex(x=>x.id===id),1));}
  else if(a==='addtext'||a==='addimage')dzBlocks(B=>{const i=B.findIndex(x=>x.type==='closing');B.splice(i<0?B.length:i,0,{id:'b'+rand(8),type:a==='addtext'?'text':'image'});});
  else if(a==='reset'){if(confirm('Put the whole email design back to standard?')){DES={};saveDes();dzControls();dzPreview();}}
}
function dzInput(e){
  const el=e.target,d=el.dataset;
  if(d.m){M[d.m]=el.value.trim()?el.value:'';save();dzPreview();return;}
  if(d.w){DES.words=Object.assign({},DES.words||{},{[d.w]:el.value});}
  else if(d.l){DES.menu=Object.assign({},DES.menu||{},{[d.l]:el.type==='range'?Number(el.value):el.value});}
  else if(d.bt==='text'||d.bt==='big'){const B=blocks(),x=B.find(b=>b.id===el.closest('[data-b]').dataset.b);x[d.bt]=d.bt==='big'?el.checked:el.value;DES.blocks=B;}
  else return;
  saveDes();dzPreview();
  if(d.l&&el.type!=='color')dzFlash({l:d.l},true);
}
async function dzChange(e){
  const el=e.target,d=el.dataset;
  if(d.evb){if(el.files&&el.files[0]){await addBanner(d.evb,el.files[0]);dzControls();dzPreview();}return;}
  if('dzv' in d){DZ.venue=el.value;await loadPosters(items().map(posterOf));dzPreview();return;}
  if(d.art){
    if(!el.files||!el.files[0])return;
    try{
      toast('Adding picture\u2026');
      const k=d.art,size=ARTS.find(a=>a[0]===k)[2],raw=await artData(el.files[0],parseInt(size,10)),data=TRIM.includes(k)?await trimPic(raw):raw,pid='lp_'+rand(20);
      await portal(pid).set({type:'lineupPoster',img:data});POSTERS[pid]=k==='price'?await cutHead(pid,data):data;DES.art=Object.assign({},DES.art||{},{[k]:pid});saveDes();dzControls();dzPreview();toast('Picture added.');
    }catch(err){toast('Picture not saved: '+err.message,true);}
    return;
  }
  if(d.bt!=='url'&&d.bt!=='file')return;
  const id=el.closest('[data-b]').dataset.b,put=patch=>dzBlocks(B=>Object.assign(B.find(b=>b.id===id),patch));
  if(d.bt==='url'){
    const u=el.value.trim();
    if(!u){put({url:''});return;}
    if(!/^https:\/\/\S+$/i.test(u)){toast('The link has to start with https://',true);return;}
    const img=new Image();img.onload=()=>{put({url:u,poster:''});toast('Picture added.');};img.onerror=()=>toast('That link did not open as a picture. Use the link to the image file itself.',true);img.src=u;
  }else if(el.files&&el.files[0]){
    try{
      toast('Adding picture\u2026');
      const data=await shrink(el.files[0]),pid='lp_'+rand(20);
      await portal(pid).set({type:'lineupPoster',img:data});POSTERS[pid]=data;put({poster:pid,url:''});toast('Picture added.');
    }catch(err){toast('Picture not saved: '+err.message,true);}
  }
}

/* her own artwork: PNGs keep their see-through parts; a solid picture is saved as a sharper, smaller JPEG */
const ARTS=[['head','Header','1200 wide'],['title','Title Area (replaces The Entertainment Menu and the month)','1200 wide'],['pz','Featured Events Banner','1200 wide'],['ev','Stand-Alone Events Banner','1200 wide'],['price','Pricing Banner','1200 wide'],['notes','Venue Notes Banner','1200 wide'],['footer','Footer (the whole bottom, tapping it opens their page)','1200 wide'],
  ['btnPz','Add To My Venue Button','600 wide'],['btnEv','Book This Event Button','600 wide'],['btnBook','Reply Button','600 wide'],['seal','Wax Seal On The Venue Note','200 wide']];
const artId=k=>(DES.art||{})[k]||'';
const bannerOf=it=>lib(it).banner||'';
const artIds=()=>Object.values(DES.art||{}).concat(M?items().map(bannerOf):[]).filter(Boolean);
const readPic=src=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(new Error('That file is not a picture'));i.src=src;});
async function artData(file,max){
  const url=URL.createObjectURL(file);
  try{
    const img=await readPic(url),c=document.createElement('canvas');
    let w=Math.min(max,img.width),q=.92;
    for(let n=0;n<14;n++){
      c.width=Math.round(w);c.height=Math.max(1,Math.round(img.height*w/img.width));
      const x=c.getContext('2d');x.drawImage(img,0,0,c.width,c.height);
      const px=x.getImageData(0,0,c.width,c.height).data;let clear=false;
      for(let i=3;i<px.length;i+=4)if(px[i]<250){clear=true;break;}
      const out=clear?c.toDataURL('image/png'):c.toDataURL('image/jpeg',q);
      if(out.length<900000)return out;
      if(!clear&&q>.75)q-=.06;else w*=.88;
    }
    throw new Error('That picture is too big');
  }finally{URL.revokeObjectURL(url);}
}
/* the mail script sends JPEGs, so see-through parts are filled with the color behind them */
async function asJpeg(data,behind){
  if(data.indexOf('data:image/png')!==0)return data;
  const img=await readPic(data),c=document.createElement('canvas');c.width=img.width;c.height=img.height;
  const x=c.getContext('2d');x.fillStyle=behind;x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0);
  return c.toDataURL('image/jpeg',.92);
}
const TRIM=['btnPz','btnEv','btnBook','seal'];
async function trimPic(data,flat){
  try{
    const i=await readPic(data),c=document.createElement('canvas');c.width=i.width;c.height=i.height;
    const g=c.getContext('2d');g.drawImage(i,0,0);const p=g.getImageData(0,0,c.width,c.height).data;
    let l=c.width,t=c.height,r=-1,b=-1;
    /* flat: a plain one-colour surround counts as empty too */
    const same=n=>flat&&p[3]>250&&Math.abs(p[n]-p[0])+Math.abs(p[n+1]-p[1])+Math.abs(p[n+2]-p[2])<24;
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(p[(y*c.width+x)*4+3]>12&&!same((y*c.width+x)*4)){if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>b)b=y;}
    if(r<0||(l===0&&t===0&&r===c.width-1&&b===c.height-1))return data;
    const o=document.createElement('canvas');o.width=r-l+1;o.height=b-t+1;o.getContext('2d').drawImage(c,l,t,o.width,o.height,0,0,o.width,o.height);
    return o.toDataURL('image/png');
  }catch(e){return data;}
}
/* the price heading picture loses its empty border but keeps the size it showed at */
async function cutHead(id,data){
  const t=await trimPic(data,true);
  if(t!==data){const a=await readPic(data),b=await readPic(t);CUT[id]=b.width/a.width;}
  return t;
}
async function loadPosters(ids){
  await Promise.all(ids.filter(id=>id&&!POSTERS[id]).map(async id=>{try{const s=await portal(id).get();if(s.exists){const img=s.data().img;POSTERS[id]=artId('price')===id?await cutHead(id,img):TRIM.some(k=>artId(k)===id)?await trimPic(img):img;}}catch(e){}}));
}

/* ── send ── */
function tokenFor(v){
  M.tokens=M.tokens||{};const vk=venueKey(v);
  if(!M.tokens[vk]){M.tokens[vk]='ln_'+rand(24);save();}
  return M.tokens[vk];
}
const recipients=v=>{const to=((M.picks||{})[venueKey(v)]||{})._to,list=contacts(v).map(c=>c.email);return to?to.filter(e=>list.includes(e)):[];};
/* wait for the brand fonts before anything is measured or drawn */
async function fontsReady(d){
  /* the picture maker draws with this page's fonts, so both pages need them */
  if(!document.querySelector('link[data-brandfonts]'))document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" data-brandfonts href="'+FONT_CSS+'">');
  for(const doc of [document,d]){
    const link=doc.querySelector(doc===d?'link[rel=stylesheet]':'link[data-brandfonts]');
    if(link&&!link.sheet)await new Promise(ok=>{link.addEventListener('load',ok);link.addEventListener('error',ok);setTimeout(ok,6000);});
  }
  const L=lk(),want=[...new Set(HEAD_FONTS.concat(TEXT_FONTS).map(([k])=>L[k]))].filter(f=>BRAND[f]);
  await Promise.all(want.map(f=>Promise.all([d,document].flatMap(doc=>['','bold ','italic ','italic bold '].map(s=>doc.fonts.load(s+'20px "'+f+'"').catch(()=>{}))))));
  await d.fonts.ready;await document.fonts.ready;
}
/* Gmail drops web fonts, so each heading is drawn as a picture in the chosen font */
async function headingPictures(html,images){
  const frame=document.createElement('iframe');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:600px;height:800px;border:0';
  document.body.appendChild(frame);
  try{
    const d=frame.contentDocument;
    d.open();d.write('<!DOCTYPE html><meta charset="utf-8">'+FONT_LINK+'<body style="margin:0">'+html+'</body>');d.close();
    await fontsReady(d);
    const lost=HEAD_FONTS.map(([k])=>lk()[k]).find(f=>BRAND[f]&&!d.fonts.check('20px "'+f+'"'));
    if(lost)throw new Error('the '+lost+' font did not load, try again');
    const w=frame.contentWindow,work=[];
    d.querySelectorAll('[data-bf]').forEach((el,n)=>{
      const cs=w.getComputedStyle(el),px=parseFloat(cs.fontSize),sp=parseFloat(cs.letterSpacing)||0;
      const width=Math.floor(el.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight));
      if(width<1)return;
      const lh=parseFloat(cs.lineHeight)||px*1.3,text=el.textContent,shown=cs.textTransform==='uppercase'?text.toUpperCase():text;
      let bg='#ffffff';
      for(let p=el;p&&p.nodeType===1;p=p.parentElement){const c=w.getComputedStyle(p).backgroundColor;if(c&&c!=='transparent'&&c!=='rgba(0, 0, 0, 0)'){bg=c;break;}}
      const font=cs.fontStyle+' '+cs.fontWeight+' '+px+'px '+cs.fontFamily;
      /* draw on the frame's own canvas, where the font is loaded */
      const dc=d.createElement('canvas'),g=dc.getContext('2d');
      g.font=font;if('letterSpacing' in g)g.letterSpacing=sp+'px';
      const lines=[];let line='';
      shown.split(/\s+/).filter(Boolean).forEach(word=>{const t=line?line+' '+word:word;if(line&&g.measureText(t).width>width+4){lines.push(line);line=word;}else line=t;});
      lines.push(line);
      /* a few pixels of give, so a heading that just fits is not split in two */
      const wide=Math.max(width,Math.ceil(Math.max(...lines.map(l=>g.measureText(l).width))));
      const height=Math.ceil(lines.length*lh);
      dc.width=wide*2;dc.height=height*2;g.scale(2,2);
      g.fillStyle=bg;g.fillRect(0,0,wide,height);
      g.font=font;if('letterSpacing' in g)g.letterSpacing=sp+'px';
      g.fillStyle=cs.color;g.textBaseline='middle';
      const align=cs.textAlign==='center'?'center':'left';g.textAlign=align;
      lines.forEach((l,i)=>g.fillText(l,align==='center'?wide/2:0,lh*(i+.5)));
      work.push([el,'h'+n,dc.toDataURL('image/jpeg',.92),wide,text]);
    });
    work.forEach(([el,id,data,width,text])=>{
      images[id]=data.split(',')[1];
      const img=d.createElement('img');
      img.src='cid:'+id;img.alt=text;img.width=width;
      img.setAttribute('style','display:inline-block;width:'+width+'px;max-width:100%;height:auto;border:0');
      el.textContent='';el.style.fontSize='0';el.style.lineHeight='0';el.appendChild(img);el.removeAttribute('data-bf');
    });
    return d.body.innerHTML;
  }finally{frame.remove();}
}
/* lay the email out at its real width, then write each picture's exact width and height on it, so no mail app has to work one out */
async function sizePictures(html,images){
  const frame=document.createElement('iframe');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:600px;height:800px;border:0';
  document.body.appendChild(frame);
  try{
    const d=frame.contentDocument;
    const shown=html.replace(/src="cid:([^"]+)"/g,(m,id)=>images[id]?'data-cid="'+id+'" src="data:image/jpeg;base64,'+images[id]+'"':m);
    d.open();d.write('<!DOCTYPE html><meta charset="utf-8">'+FONT_LINK+'<body style="margin:0">'+shown+'</body>');d.close();
    await fontsReady(d);
    const all=[...d.images];
    await Promise.all(all.map(im=>im.complete?0:new Promise(ok=>{im.onload=im.onerror=ok;setTimeout(ok,15000);})));
    all.map(im=>{const w=Math.round(im.getBoundingClientRect().width);return [im,w,im.naturalWidth?Math.round(w*im.naturalHeight/im.naturalWidth):0];}).forEach(([im,w,h])=>{
      if(!w||!h)return;
      im.setAttribute('width',w);im.setAttribute('height',h);
      im.style.width=w+'px';im.style.maxWidth='100%';im.style.height='auto';
    });
    all.forEach(im=>{const id=im.getAttribute('data-cid');if(id){im.setAttribute('src','cid:'+id);im.removeAttribute('data-cid');}});
    return d.body.innerHTML;
  }finally{frame.remove();}
}
/* opens and clicks: each contact gets their own copy, so we can tell who did what */
const TRACK_URL='https://us-central1-belladonna-hq.cloudfunctions.net/lineupTrack';
let TRACK='';
function ridsFor(v,to){
  const vk=venueKey(v);M.rids=M.rids||{};const r=M.rids[vk]||(M.rids[vk]={});
  to.forEach(e=>{if(!r[e])r[e]=rand(10).toLowerCase().replace(/[^a-z0-9]/g,'x');});
  save();return r;
}
async function sendOne(v,test){
  const sentMonth=month,sentData=M;
  const list=inOrder(v),to=test?[test]:recipients(v),W=words(v);
  let token;
  if(test){M.testTokens=M.testTokens||{};const vk=venueKey(v);if(!M.testTokens[vk]){M.testTokens[vk]='ln_'+rand(24);save();}token=M.testTokens[vk];}
  else token=tokenFor(v);
  const extras=blocks().filter(b=>b.type==='image'&&!b.off);
  const ids=[...new Set(list.map(x=>posterOf(x.it)).concat(extras.map(b=>b.url?'':b.poster),artIds()).filter(Boolean))];
  await loadPosters(ids);
  const rids=test?null:ridsFor(v,to);
  const page={type:'lineup',out:!!v.outreach,venueName:v.name,month,headline:W.headline,hello:W.hello,
    items:list.map(({it,c})=>({key:it.key,name:it.name,date:c.date,time:c.time,type:c.type,night:c.night,url:urlOf(it),mode:c.mode,price:c.mode==='paid'?money(c.price):'',more:c.extra?money(c.extra):'',once:c.once,line:c.mode!=='inc'?addLine(c):c.type==='pizazz'?inclLine(c):'',full:fullLine(c),poster:posterOf(it),pizazz:!!it.pizazz,blurb:lib(it).blurb||'',set:!!c.own&&!c.tbd,nights:c.type==='pizazz'&&c.mode==='inc'&&(!c.own||c.tbd)?[...new Set(matching(v,c.game).map(n=>n.date))]:[]})),
    style:{head:artId('head')||'',look:lk(),pzHead:wd('pzHead'),evHead:wd('evHead'),booked:wd('booked'),sign:wd('sign'),web:wd('web'),font:FONTS[lk().fText]||FONTS.Trebuchet,headFont:FONTS[lk().fTitle]||FONTS.Georgia},
    sentAt:Date.now(),test:!!test};
  if(rids)page.rids=Object.values(rids);
  await portal(token).set(page,{merge:true});
  const links={};list.map(x=>urlOf(x.it)).concat(extras.map(b=>b.url)).filter(Boolean).forEach((u,i)=>{links['u'+i]={url:u,inHtml:E(u)};});
  const images={},used=[];TRACK=rids?'__RID__':'';
  let html,text;
  try{html=emailHtml(v,token,id=>{if(!POSTERS[id])return '';used.push(id);return 'cid:'+id;});text=emailText(v,token)+'';}finally{TRACK='';}
  for(const id of used){const slot=Object.keys(DES.art||{}).find(k=>DES.art[k]===id),behind=slot==='footer'||slot==='btnBook'?lk().dark:slot==='btnPz'||slot==='btnEv'||slot==='seal'?(slot==='seal'?lk().card:lk().bg):lk().bg;images[id]=(await asJpeg(POSTERS[id],behind)).split(',')[1];}
  if(html.includes('data-bf="1"'))html=await headingPictures(html,images);
  html=await sizePictures(html,images);
  const mail=async(who,h,t)=>{
    const r=await fetch(MAIL.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({key:MAIL.key,to:who,subject:(test?'[Test] ':'')+W.subject,html:h,text:t,images,links})});
    let out=null;try{out=await r.json();}catch(e){}
    if(!out||!out.ok)throw new Error((out&&out.error)||'the mail script did not answer');
  };
  if(test)await mail(to.join(','),html,text);
  else{
    const done=[];
    try{
      for(const e of to){
        const rid=rids[e],pixel='<img src="'+TRACK_URL+'?t='+token+'&amp;r='+rid+'" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">';
        await mail(e,html.split('__RID__').join(rid)+pixel,text.split('__RID__').join(rid));done.push(e);
      }
    }catch(err){
      if(!done.length)throw err;
      sentData.sent=sentData.sent||{};sentData.sent[venueKey(v)]={at:Date.now(),to:done};writeHq('lineup-'+sentMonth,sentData);
      throw new Error('it only reached '+done.join(', ')+' ('+err.message+')');
    }
  }
  if(test)return;
  sentData.sent=sentData.sent||{};sentData.sent[venueKey(v)]={at:Date.now(),to};
  if(sentData===M)save();else writeHq('lineup-'+sentMonth,sentData);
  SENT[sentMonth]=Object.assign({},sentData.sent);showSent();
}
/* which venues have had their lineup, read from every month's saved file */
let SENT={},sentSub=null,sentWas='';
function sentListen(){
  if(sentSub||!db)return;
  const id=firebase.firestore.FieldPath.documentId();
  sentSub=db.collection('hq_data').where(id,'>=','lineup-2').where(id,'<','lineup-3').onSnapshot(sn=>{
    SENT={};sn.docs.forEach(d=>{try{const x=JSON.parse(d.data().value);if(x&&x.sent)SENT[d.id.slice(7)]=x.sent;}catch(e){}});
    showSent();
  },()=>{sentSub=null;});
}
function showSent(){
  const now=JSON.stringify(SENT);if(now===sentWas)return;sentWas=now;
  try{if(typeof renderVenueManage==='function')renderVenueManage();}catch(e){}
  try{if(window.crmRefresh)window.crmRefresh();}catch(e){}
}
/* the small mark on a venue: the lineup sent most recently */
window.luSentTag=function(v,key){
  const vk=key||venueKey(v);let last=null;
  Object.keys(SENT).forEach(m=>{const x=SENT[m][vk];if(x&&(!last||x.at>last.at))last={m,at:x.at};});
  if(!last)return '';
  return '<span class="lu-sent">\u2713 '+E(new Date(last.m+'-15T12:00:00').toLocaleDateString('en-US',{month:'long'}))+' Lineup Sent '+E(new Date(last.at).toLocaleDateString('en-US',{month:'short',day:'numeric'}))+'</span>';
};
/* a test goes only to the address in Send Test To: its own reply page, never counted as the venue's answer and never marked sent */
const TEST_TO='ahnna@belladonnanights.com';
const testTo=()=>MAIL.testTo||TEST_TO;
async function sendTest(vk){
  const v=findV(vk);if(!v)return;
  if(!MAIL.url){OPEN.set=true;draw();toast('Set up sending first, in Settings.',true);return;}
  if(!included(v).length){toast('Pick at least one event for '+v.name+'.',true);return;}
  try{const who=testTo();toast('Sending a test to '+who+'\u2026');await sendOne(v,who);toast('Test sent to '+who+'.');}
  catch(e){toast('Not sent: '+e.message,true);}
}
async function send(vk){
  const v=findV(vk);if(!v)return;
  if(!MAIL.url){OPEN.set=true;draw();toast('Set up sending first, in Settings.',true);return;}
  if(!included(v).length){toast('Pick at least one event for '+v.name+'.',true);return;}
  if(!recipients(v).length){toast('Tick who it goes to.',true);return;}
  const bad=problems(v);if(bad.length){alert(bad.join('\n'));return;}
  const missing=included(v).filter(x=>!posterOf(x.it)&&!urlOf(x.it)&&!bannerOf(x.it)).map(x=>x.it.name);
  const again=(M.sent||{})[vk];
  if(!confirm((again?'You already sent this once. Send again':'Send this')+' to '+recipients(v).join(', ')+'?'+(missing.length?'\n\nNo poster yet for: '+missing.join(', '):'')))return;
  try{toast('Sending to '+v.name+'\u2026');await sendOne(v);toast('Sent to '+v.name+'.');}
  catch(e){toast('Not sent: '+e.message,true);}
  draw();
}
async function preview(vk){
  const v=findV(vk);if(!v)return;
  if(!included(v).length){toast('Pick at least one event for '+v.name+'.',true);return;}
  await loadPosters(included(v).map(x=>posterOf(x.it)).concat(artIds()));
  const o=document.createElement('div');o.className='lu-pv';
  o.innerHTML='<div class="lu-pvbox"><div class="lu-bar"><b>'+E(words(v).subject)+'</b><button class="btn-sm" data-lu="pvclose">Close</button></div><iframe title="Email preview"></iframe></div>';
  document.body.appendChild(o);
  o.querySelector('iframe').srcdoc='<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1">'+FONT_LINK+'<body style="margin:0;background:#fff6ea">'+emailHtml(v,'preview',id=>POSTERS[id]||'').replace(/href="[^"]*"/g,'');
}

/* ── the whole email as one long picture ── */
let h2c=null;
function loadH2C(){
  if(window.html2canvas)return Promise.resolve();
  return h2c||(h2c=new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';s.onload=ok;s.onerror=()=>{h2c=null;s.remove();no(new Error('check your internet and try again'));};document.head.appendChild(s);}));
}
const asData=async u=>{const r=await fetch(u);if(!r.ok)throw new Error('missing');const b=await r.blob();return new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(b);});};
async function savePng(v,sample){
  let frame=null;
  try{
    toast('Making your picture\u2026');
    await loadPosters((sample||included(v)).map(x=>posterOf(x.it)).concat(blocks().map(b=>b.poster),artIds()));
    await loadH2C();
    frame=document.createElement('iframe');
    frame.style.cssText='position:fixed;left:-10000px;top:0;width:600px;height:800px;border:0';
    document.body.appendChild(frame);
    const d=frame.contentDocument;
    d.open();d.write('<!DOCTYPE html><meta charset="utf-8">'+FONT_LINK+'<body style="margin:0">'+emailHtml(v,'preview',id=>POSTERS[id]||'',sample)+'</body>');d.close();
    await fontsReady(d);
    const missed=[];
    await Promise.all([...d.images].map(async im=>{
      try{const src=im.getAttribute('src');if(src.indexOf('data:')!==0)im.src=await asData(src);await im.decode();}
      catch(e){missed.push(im.alt||'a picture');im.remove();}
    }));
    const body=d.body.firstElementChild,tall=body.scrollHeight;
    frame.style.height=tall+'px';
    /* phones refuse very large pictures, so long emails are drawn a little smaller */
    const canvas=await html2canvas(body,{scale:Math.min(2,Math.sqrt(16000000/(600*tall))),windowWidth:600,windowHeight:tall,backgroundColor:lk().bg});
    const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'));
    if(!blob)throw new Error('the email is too long for this device');
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);
    a.download=(String(v.name).replace(/[^\w ]+/g,'').trim()+' '+monthName(month)+' Lineup.png').trim();
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    if(missed.length)alert('Saved, but these pictures could not be copied from their links:\n'+missed.join('\n')+'\n\nAdd them with + Poster instead and download again.');
    else toast('Picture downloaded.');
  }catch(e){toast('Picture not made: '+e.message,true);}
  if(frame)frame.remove();
}
function downloadPng(vk){
  const v=findV(vk);if(!v)return;
  if(!included(v).length){toast('Pick at least one event for '+v.name+'.',true);return;}
  savePng(v);
}

/* ── answers ── */
function answersFor(vk){
  const token=(M.tokens||{})[vk],d=token&&REPLIES[token];if(!d||!d.details)return [];
  const picks=d.details.picks||{};
  /* included gigs they neither added nor opted out of are listed too, as No Answer */
  return (d.items||[]).filter(i=>picks[i.key]?(i.mode!=='inc'||i.type==='pizazz'):d.details.submitted&&i.type==='pizazz'&&(i.mode==='inc'||i.mode==='free')).map(i=>({item:Object.assign({},i,{date:(d.details.dates||{})[i.key]||i.date,picked:!!(d.details.dates||{})[i.key]}),answer:picks[i.key]||'',done:(d.confirmed||{})[i.key]||''}));
}
const waiting=()=>Object.values(REPLIES).reduce((n,d)=>n+(d.items||[]).filter(i=>(i.mode!=='inc'||i.type==='pizazz')&&((d.details||{}).picks||{})[i.key]==='yes'&&!(d.confirmed||{})[i.key]).length,0);
function badge(){
  const n=waiting(),b=document.getElementById('luOpen');
  if(b)b.textContent='Monthly Lineup'+(n?' ('+n+' to confirm)':'');
}
function listen(){
  if(unsub||!db)return;
  unsub=db.collection('eventPortal').where('type','==','lineup').onSnapshot(sn=>{
    REPLIES={};sn.docs.forEach(d=>{if(!d.data().test)REPLIES[d.id]=d.data();});badge();requestsCard();
    const a=document.activeElement;if(!(a&&a.closest&&a.closest('#luOv')&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)))draw();
  },()=>{unsub=null;});
}
/* ── one list on the Dashboard of everything a venue has sent in ── */
let MENU=[],menuSub=null,menuErr='';
function menuListen(){
  if(menuSub||!db)return;
  menuSub=db.collection('venueMenuBookingRequests').onSnapshot(sn=>{menuErr='';MENU=sn.docs.map(d=>d.data()).filter(r=>(r.status||'new')==='new');requestsCard();},
    e=>{menuSub=null;menuErr='Venue Menu requests could not load.';requestsCard();});
}
function lineupAsks(){
  return Object.values(REPLIES).map(d=>{
    const x=d.details||{},done=d.confirmed||{};
    const L=(d.items||[]).filter(i=>(x.picks||{})[i.key]&&!done[i.key]&&(i.mode!=='inc'||i.type==='pizazz'));
    return L.length?{name:d.venueName,month:d.month,what:L.map(i=>(x.picks[i.key]!=='yes'?'Opted Out: ':'')+i.name+((x.dates||{})[i.key]?' ('+shortDay(x.dates[i.key])+')':'')).join(', ')}:null;
  }).filter(Boolean);
}
function requestsCard(){
  const box=document.getElementById('vrCard');if(!box)return;
  const forms=(typeof webLeads!=='undefined'?webLeads:[]).filter(l=>(l.status||'new')==='new');
  const rows=lineupAsks().map(a=>['Monthly Lineup',a.name,a.what,'data-vr="lineup" data-m="'+E(a.month||'')+'" data-n="'+E(a.name)+'"'])
    .concat(forms.map(l=>['Website Form',l.venue||l.name||'No Venue Name',[l.name,l.interest].filter(Boolean).join(' \u00b7 '),'data-vr="form"']))
    .concat(MENU.map(r=>['Venue Menu',r.venue||'Venue',(r.items||[]).map(i=>i.name||i.title||i.kind).filter(Boolean).join(', '),'data-vr="menu"']));
  box.innerHTML='<div class="vr-head">Venue Requests'+(rows.length?' <span>'+rows.length+'</span>':'')+'</div>'+
    (rows.length?rows.map(r=>'<button class="vr-row" '+r[3]+'><em>'+r[0]+'</em><b>'+E(r[1])+'</b><small>'+E(r[2])+'</small></button>').join(''):'<div class="vr-none">Nothing waiting.</div>')+
    (menuErr?'<div class="vr-none">'+menuErr+'</div>':'');
}
window.requestsCard=requestsCard;
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-vr]');if(!b)return;
  const a=b.dataset.vr;
  if(a==='menu'){window.open('https://belladonnanights.github.io/venuemenu/index.html','_blank','noopener');return;}
  if(a==='form'){const t=[...document.querySelectorAll('[onclick*="showTab(\'leadnote\'"]')][0];if(t)t.click();return;}
  const v=venueList().concat(outsiders('prospect'),outsiders('lead')).find(x=>veTok(x.name)===veTok(b.dataset.n));
  if(b.dataset.m)month=b.dataset.m;
  if(v)OPEN['v'+venueKey(v)]=true;
  open();
});

/* a confirmed yes goes on the schedule (which feeds Venue Events, Clio and the Planner) */
function book(token,key){
  const d=REPLIES[token],found=d&&(d.items||[]).find(x=>x.key===key);if(!found)return false;
  const typed=document.querySelector('#luOv [data-ad="'+key+'"]');
  const i=Object.assign({},found,{date:(typed&&typed.value)||((d.details||{}).dates||{})[key]||found.date});
  if(!i.date){toast('Choose a date for it first.',true);return false;}
  const v=venueList().find(x=>veTok(x.name)===veTok(d.venueName));
  const venue=v?v.name:d.venueName,vid=v&&v.venueId||null;
  const same=gigSchedule.filter(g=>g.date===i.date&&g.status!=='cancelled'&&veTok(g.venue)===veTok(venue));
  if(same.some(g=>nk(g.bigName||g.title)===nk(i.name)))return true;
  const note='Lineup add-on'+(i.price?': '+i.price:' (no extra cost)');
  let reg=i.type==='event'?null:same.find(g=>!isEvKind(g.kind)&&!g.bigName);
  if(reg&&!i.type&&!confirm(venue+' already has '+reg.kind+' on '+day(i.date)+'. Add "'+i.name+'" to that night as a Pizazz Gig?\n\nCancel adds it as its own Venue Event.'))reg=null;
  let weekly=null;
  if(!reg&&i.type==='pizazz'&&v){const shown=month;month=i.date.slice(0,7);NIGHTS={};weekly=nights(v).find(n=>n.date===i.date&&(!i.night||n.kind===i.night));month=shown;NIGHTS={};}
  if(reg){
    reg.bigNight=true;reg.bigName=i.name;reg.notes=[reg.notes,note].filter(Boolean).join('\n');persistGig(reg,false);
  }else if(weekly){
    const g={id:Date.now()+'_'+rand(4),date:i.date,time:weekly.time,endTime:'',kind:weekly.kind,venue,venueId:vid,host:weekly.host||'Unassigned',status:'scheduled',notes:note,bigNight:true,bigName:i.name};
    gigSchedule.push(g);persistGig(g,false);
  }else{
    const g={id:Date.now()+'_'+rand(4),date:i.date,time:i.time||'',endTime:'',kind:'Events',venue,venueId:vid,host:'Unassigned',status:'scheduled',notes:note,bigNight:true,bigName:i.name};
    gigSchedule.push(g);persistGig(g,false);
  }
  try{renderScheduleAll();}catch(e){}try{renderDashboardWeek();}catch(e){}try{veRender();}catch(e){}
  return true;
}
async function decide(token,key,yes){
  if(yes&&!book(token,key))return;
  const d=REPLIES[token],c=Object.assign({},d.confirmed||{},{[key]:yes?'yes':'no'});
  d.confirmed=c;badge();draw();requestsCard();
  try{await portal(token).update({confirmed:c});toast(yes?'Booked. It is on the schedule now.':'Marked as not booking.');}
  catch(e){toast('Not saved: '+e.message,true);}
}

/* ── mail script ── */
/* runs in Google Apps Script, not in HQ: it is copied into the script as text */
function findSubs() {
  const list = [];
  const q = 'newer_than:730d -from:quickbooks@notification.intuit.com {from:noreply@quicken.com subject:receipt subject:"subscription payment" subject:"thank you for your payment" subject:"payment received" subject:"you paid" subject:"account has been funded" subject:"payment successful" subject:"your invoice"}';
  let found = [];
  for (let from = 0; from < 400; from += 100) {
    const page = GmailApp.search(q, from, 100);
    found = found.concat(page);
    if (page.length < 100) break;
  }
  found.forEach(function (t) {
    t.getMessages().forEach(function (m) {
      const from = m.getFrom(), subject = m.getSubject();
      if (/belladonnanights\.com|quickbooks@notification/i.test(from)) return;
      const body = m.getPlainBody().slice(0, 4000).replace(/[|*]/g, ' ').replace(/\s+/g, ' ');
      const d = Utilities.formatDate(m.getDate(), 'America/Los_Angeles', 'yyyy-MM-dd');
      const num = function (s) { return Number(s.replace(/,/g, '')); };
      if (/quicken\.com/i.test(from)) {
        if (!/bill was paid/i.test(subject)) return;
        const re = /You paid \$([\d,]+\.\d\d) to (.{2,40}?)\.(?=\s|$)/;
        const x = body.match(re);
        if (x) list.push({ id: m.getId(), d: d, who: x[2].trim(), amt: num(x[1]), sub: true, yearly: false });
        return;
      }
      if (!/receipt|subscription|your invoice|thank you for your payment|payment received|payment successful|you paid|account has been funded/i.test(subject)) return;
      const amt = body.match(/(?:amount paid|total|we charged|payment of|you paid)\D{0,14}\$\s?([\d,]+\.\d\d)/i) || body.match(/\$\s?([\d,]+\.\d\d)/);
      if (!amt || !num(amt[1])) return;
      const r = subject.match(/receipt from (.+?)(?:\s+#[\w-]+)?\.?$/i);
      const who = (r ? r[1] : from.replace(/<.*>/, '').replace(/"/g, '')).trim().replace(/^The | Team$/g, '').trim();
      if (!who) return;
      list.push({ id: m.getId(), d: d, who: who, amt: num(amt[1]), sub: /subscri|renew|monthly|per month|\/month|annual|your plan|credit balance/i.test(subject + ' ' + body), yearly: /annual|yearly|per year|\/year/i.test(subject + ' ' + body) });
    });
  });
  return list;
}

function scriptCode(k){
  return "const KEY = '"+(k||MAIL.key)+"';\n\nfunction doPost(e) {\n  try {\n    const d = JSON.parse(e.postData.contents);\n    if (d.key !== KEY) return out({ ok: false, error: 'wrong key' });\n    const images = {};\n    Object.keys(d.images || {}).forEach(function (id) {\n      images[id] = Utilities.newBlob(Utilities.base64Decode(d.images[id]), 'image/jpeg', id + '.jpg');\n    });\n    let html = d.html;\n    Object.keys(d.links || {}).forEach(function (id) {\n      try {\n        images[id] = UrlFetchApp.fetch(d.links[id].url).getBlob().setName(id);\n        html = html.split(d.links[id].inHtml).join('cid:' + id);\n      } catch (err) {}\n    });\n    GmailApp.sendEmail(d.to, d.subject, d.text, { htmlBody: html, inlineImages: images, name: 'Belladonna Entertainment' });\n    return out({ ok: true });\n  } catch (err) {\n    return out({ ok: false, error: String(err) });\n  }\n}\n\nfunction out(o) {\n  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);\n}\n\n// Run this once so Google asks for permission to send as you and fetch linked pictures\nfunction allow() {\n  GmailApp.getAliases();\n  UrlFetchApp.getRequest('https://www.belladonnanights.com');\n}\n";
}
function moneyScript(k){
  return "const KEY = '"+k+"';\n\nfunction doPost(e) {\n  try {\n    const d = JSON.parse(e.postData.contents);\n    if (d.key !== KEY) return out({ ok: false, error: 'wrong key' });\n    let subs = [], subsError = '';\n    try { subs = findSubs(); } catch (err) { subsError = String(err); }\n    return out({ ok: true, payments: payments(), subs: subs, subsError: subsError });\n  } catch (err) {\n    return out({ ok: false, error: String(err) });\n  }\n}\n\n// Reads the QuickBooks payment emails so HQ can mark who has been paid\nfunction payments() {\n  const list = [];\n  const day = function (d) { return Utilities.formatDate(d, 'America/Los_Angeles', 'yyyy-MM-dd'); };\n  const slash = function (s) { const a = s.split('/'); return a[2] + '-' + a[0] + '-' + a[1]; };\n  const read = function (query, fn) {\n    GmailApp.search(query + ' newer_than:400d', 0, 200).forEach(function (t) {\n      t.getMessages().forEach(function (m) {\n        const body = m.getPlainBody().replace(/[|*]/g, ' ').replace(/\\s+/g, ' ');\n        const p = fn(m, body);\n        if (p) list.push(p);\n      });\n    });\n  };\n  read('from:quickbooks@notification.intuit.com subject:\"Payment received\"', function (m, body) {\n    const who = m.getSubject().match(/-\\((.*)\\)\\s*$/);\n    const amt = body.match(/\\$\\s?([\\d,]+\\.\\d\\d)\\s*Payment has been received/) || body.match(/Invoice amount\\s*\\$\\s?([\\d,]+\\.\\d\\d)/);\n    if (!who || !amt || /sample customer/i.test(who[1])) return null;\n    const no = m.getSubject().match(/#(\\d+)/), on = body.match(/Paid date\\s*(\\d\\d\\/\\d\\d\\/\\d{4})/);\n    return { id: m.getId(), dir: 'in', d: on ? slash(on[1]) : day(m.getDate()), who: who[1], amt: Number(amt[1].replace(/,/g, '')), no: no ? no[1] : '' };\n  });\n  read('from:do-not-reply@intuit.com subject:\"payment has been scheduled\"', function (m, body) {\n    const x = body.match(/Your payment of (?:US)?\\$\\s?([\\d,]+\\.\\d\\d) to (.+?) has been scheduled/);\n    if (!x) return null;\n    const on = body.match(/delivered to .+? on (\\d\\d\\/\\d\\d\\/\\d{4})/);\n    return { id: m.getId(), dir: 'out', d: on ? slash(on[1]) : day(m.getDate()), who: x[2], amt: Number(x[1].replace(/,/g, '')), no: '' };\n  });\n  return list;\n}\n\nfunction out(o) {\n  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);\n}\n\n// Run this once so Google asks for permission to read your receipt emails\nfunction allow() {\n  GmailApp.search('newer_than:1d', 0, 1);\n}\n\n// Reads receipt emails so HQ can keep the bills list up to date\n"+findSubs.toString()+"\n";
}
window.moneyScript=moneyScript;
window.luScript=scriptCode;
function setupHtml(){
  const has=!!MAIL.url;
  let h='<div class="lu-card"><div class="lu-head"><b>Email Script</b><em>'+(has?'Connected':'One-time setup needed')+'</em></div>';
  h+='<ol class="lu-steps"><li>Go to script.google.com signed in as ahnna@belladonnanights.com and press <b>New project</b>.</li><li>Delete what is there, paste the code (button below) and press <b>Save</b>.</li><li>At the top, choose <b>allow</b> in the function list, press <b>Run</b>, and approve.</li><li>Press <b>Deploy</b>, <b>New deployment</b>, type <b>Web app</b>. Execute as <b>Me</b>, access <b>Anyone</b>. Deploy.</li><li>Copy the web app URL and paste it here.</li></ol><button class="btn-sm btn-gold" data-lu="copy">Copy the code</button><label class="lu-l">Email Script Address</label><input class="form-input" data-f="mailurl" value="'+E(MAIL.url||'')+'">';
  return h+'</div>';
}

/* ── screen ── */
function monthOptions(){
  const out=[],n=new Date();
  for(let i=0;i<13;i++){const m=ym(new Date(n.getFullYear(),n.getMonth()+i,1));out.push('<option value="'+m+'"'+(m===month?' selected':'')+'>'+E(monthName(m))+'</option>');}
  return out.join('');
}
function itemsHtml(list){
  return list.map(it=>{
    const src=urlOf(it)?E(urlOf(it)):POSTERS[posterOf(it)];
    const where=it.on.length?'On the schedule at '+[...new Set(it.on.map(s=>s.venue))].join(', '):'';
    const l=lib(it),has=!!(urlOf(it)||posterOf(it)),g=gameOf(it);
    return '<div class="lu-item" data-k="'+E(it.key)+'"><label class="lu-poster" title="'+(src?'Change poster':'Add poster')+'">'+(src?'<img src="'+src+'" alt="">':'<span>+ Poster</span>')+'<input type="file" accept="image/*" data-f="poster"></label><div class="lu-mid">'+
      '<b>'+(it.pizazz?'\u2605 ':'')+E(it.name)+'</b><small>'+E([day(it.date),clock(it.time)].filter(Boolean).join(' \u00b7 '))+'</small>'+(where?'<small>'+E(where)+'</small>':'')+
      '<label class="lu-l">Description</label><textarea class="form-textarea lu-blurb" rows="3" data-f="blurb">'+E(l.blurb||'')+'</textarea>'+
      '<div class="lu-row"><button class="btn-sm" data-lu="pic">Picture Link'+(has?' <span class="lu-yes">\u2713</span>':'')+'</button>'+
      (!l.pz||g==='sep'?'<label class="btn-sm lu-up">'+(l.banner?'Change Banner <span class="lu-yes">\u2713</span>':'Add Banner')+'<input type="file" accept="image/*" data-f="banner"></label>'+(l.banner?'<button class="btn-sm" data-lu="nobanner">Remove Banner</button>':''):'')+'</div>'+
      '<div class="lu-row"><label>Goes With<select class="form-input" data-f="game">'+GAMES.map(t=>'<option value="'+t[0]+'"'+(g===t[0]?' selected':'')+'>'+t[1]+'</option>').join('')+'</select></label>'+
      (g==='sep'?'':'<label class="lu-chk"><input type="checkbox" data-f="pz"'+(l.pz?' checked':'')+'>Pizazz Gig</label>')+
      '<label class="lu-chk"><input type="checkbox" data-f="ao"'+(l.ao?' checked':'')+'>Add-On Event</label>'+
      '<label>Price<input class="form-input lu-price" inputmode="decimal" data-f="usual" value="'+E(l.price||'')+'"></label></div>'+
      '<div class="lu-row"><button class="btn-sm" data-lu="drop">'+(it.on.length?'Don\u2019t Offer This':'Delete Event')+'</button></div></div></div>';
  }).join('')||'<div class="empty-state">Nothing on the schedule for this month yet.</div>';
}
function picHtml(list){
  const it=list.find(x=>x.key===OPEN.pic);if(!it)return '';
  const src=urlOf(it)?E(urlOf(it)):POSTERS[posterOf(it)];
  return '<div class="lu-pop"><div class="lu-popbox" data-k="'+E(it.key)+'"><b>'+E(it.name)+'</b>'+(src?'<img src="'+src+'" alt="">':'')+
    '<label class="lu-l">Picture Link</label><input class="form-input" data-f="url" inputmode="url" value="'+E(urlOf(it))+'">'+
    '<div class="lu-btns"><label class="btn-sm lu-up">Upload A Picture<input type="file" accept="image/*" data-f="poster"></label><button class="btn-sm btn-gold" data-lu="picclose">Done</button></div></div></div>';
}
function whenBoxes(v,c){
  if(c.type==='pizazz'){
    const L=matching(v,c.game).slice();
    if(c.night&&!c.tbd&&!L.some(n=>n.date===c.date&&n.kind===c.night))L.unshift({date:c.date,time:c.time,kind:c.night});
    if(L.length)return '<label>Pizazz Gig on<select class="form-input" data-f="night">'+
      '<option value="open"'+(c.tbd?' selected':'')+'>Open Date</option>'+
      L.map(n=>'<option value="'+n.date+'|'+n.time+'|'+E(n.kind)+'"'+(!c.tbd&&n.date===c.date&&n.kind===c.night?' selected':'')+'>'+E(shortDay(n.date)+' \u00b7 '+n.kind)+'</option>').join('')+'</select></label>';
  }
  return '<small class="lu-none">'+(c.type==='pizazz'?'Pizazz Gig':'Its own event')+'</small>'+
    '<label>Date<input type="date" class="form-input" data-f="date" value="'+E(c.date)+'"></label><label>Time<input type="time" class="form-input" data-f="time" value="'+E(c.time)+'"></label>';
}
function outsHtml(list){
  return [['prospect','Prospects'],['lead','Leads']].map(([k,label])=>{
    const all=outsiders(k),open=OPEN['o'+k];
    return '<div class="lu-group"><div class="lu-card"><div class="lu-head" data-lu="tog" data-k="o'+k+'"><span>'+(open?'\u25be':'\u25b8')+'</span><b>'+label+'</b><em>'+all.length+'</em></div>'+(open?'<label class="lu-l">Search</label><input class="form-input" data-find>':'')+'</div>'+(open?venuesHtml(list,all):'')+'</div>';
  }).join('');
}
const shortAt=t=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric'});
function personTrack(vk,email){
  const d=REPLIES[(M.tokens||{})[vk]],rid=((M.rids||{})[vk]||{})[email];return (d&&d.track&&d.track[rid])||null;
}
function activityHtml(v){
  const vk=venueKey(v),r=(M.rids||{})[vk];if(!r||!(M.sent||{})[vk])return '';
  const d=REPLIES[(M.tokens||{})[vk]]||{},name=k=>((d.items||[]).find(i=>i.key===k)||{}).name||'';
  const word={yes:'Yes, Add It',no:'Opt Out / Keep',date:'Picked A Date',menu:'Venue Menu'};
  return '<div class="lu-sec">Email Activity</div>'+M.sent[vk].to.map(e=>{
    const t=personTrack(vk,e)||{},who=(contacts(v).find(c=>c.email===e)||{}).name||e,bits=[];
    if(t.open)bits.push('Opened '+shortAt(t.open.first));
    if(t.view){
      const from=Object.keys(t.from||{}).map(k=>k==='main'?'Main Button':name(k)).filter(Boolean);
      bits.push('Clicked: '+from.join(', '),'Viewed The Page '+shortAt(t.view.last)+(t.view.n>1?' ('+t.view.n+' times)':''),'Scrolled '+(t.scroll||0)+'%');
    }
    const pressed=Object.keys(t.clicks||{}).map(k=>{const a=k.split('|');return word[a[0]]+(name(a[1])?' ('+name(a[1])+')':'');});
    if(pressed.length)bits.push('Pressed: '+pressed.join(', '));
    if(t.view||t.submit)bits.push(t.submit?'Submitted '+shortAt(t.submit):'Not Submitted');
    return '<div class="lu-ans"><span><b>'+E(who)+'</b> \u00b7 '+E(bits.join(' \u00b7 ')||'No Activity Yet')+'</span></div>';
  }).join('');
}
function totalsHtml(who){
  let sent=0,opened=0,clicked=0,done=0;
  who.forEach(v=>{const vk=venueKey(v);if(!(M.rids||{})[vk]||!(M.sent||{})[vk])return;
    M.sent[vk].to.forEach(e=>{const t=personTrack(vk,e)||{};sent++;if(t.open||t.view)opened++;if(t.view)clicked++;if(t.submit)done++;});});
  return sent?'<div class="lu-note">People Emailed: '+sent+' \u00b7 Opened: '+opened+' \u00b7 Clicked: '+clicked+' \u00b7 Submitted: '+done+'</div>':'';
}
function venuesHtml(list,who){
  return totalsHtml(who||venueList())+(who||venueList()).map(v=>{
    const vk=venueKey(v),open=OPEN['v'+vk],n=included(v).length,sent=(M.sent||{})[vk],ans=answersFor(vk);
    const wait=ans.filter(a=>a.answer==='yes'&&!a.done).length;
    const state=wait?wait+' to confirm':ans.length?'Answered':sent?'':'Not Sent';
    let h='<div class="lu-card" data-v="'+E(vk)+'"><div class="lu-head" data-lu="tog" data-k="v'+E(vk)+'"><span>'+(open?'\u25be':'\u25b8')+'</span><b>'+E(v.name)+'</b>'+(sent?'<span class="lu-sent">\u2713 Sent '+E(new Date(sent.at).toLocaleDateString('en-US',{month:'short',day:'numeric'}))+'</span>':'')+'<em'+(wait?' class="hot"':'')+'>'+n+' event'+(n===1?'':'s')+(state?' \u00b7 '+E(state):'')+'</em></div>';
    if(open){
      h+=activityHtml(v);
      if(ans.length)h+='<div class="lu-sec">Their answers</div>'+ans.map(a=>'<div class="lu-ans"><span><b>'+(!a.answer?'Included, No Answer':a.answer!=='yes'?'Opted Out':a.item.mode==='inc'&&a.item.picked?'Date Picked':'Yes')+'</b> \u00b7 '+E(a.item.name)+(a.item.date?' \u00b7 '+E(day(a.item.date)):' \u00b7 No Date Picked')+(a.item.price?' \u00b7 '+E(a.item.price):'')+'</span>'+
        (a.answer==='no'?(a.done?'<em>Noted</em>':'<button class="btn-sm" data-lu="deny" data-i="'+E(a.item.key)+'">Got It</button>'):a.done?'<em>'+(a.done==='yes'?'Booked':'Not booked')+'</em>':(a.item.date?'':'<input type="date" class="form-input" data-ad="'+E(a.item.key)+'">')+'<button class="btn-sm btn-gold" data-lu="confirm" data-i="'+E(a.item.key)+'">Confirm and book</button><button class="btn-sm" data-lu="deny" data-i="'+E(a.item.key)+'">Don\u2019t book</button>')+'</div>').join('')+
        (((REPLIES[(M.tokens||{})[vk]]||{}).details||{}).note?'<div class="lu-note">'+br(REPLIES[M.tokens[vk]].details.note)+'</div>':'');
      const people=contacts(v),to=recipients(v);
      h+='<div class="lu-sec">A Note For This Venue</div><textarea class="form-textarea" rows="3" data-f="vnote">'+E(((M.picks||{})[vk]||{})._note||'')+'</textarea>';
      h+='<div class="lu-sec">Send to</div>'+(people.length?people.map(c=>'<label class="lu-to"><input type="checkbox" data-f="to" value="'+E(c.email)+'"'+(to.includes(c.email)?' checked':'')+'> <span>'+E([c.name,c.role].filter(Boolean).join(', ')||c.email)+'<small>'+E(c.email)+'</small></span></label>').join(''):'<div class="lu-to">No email saved for this venue yet. <button class="btn-sm" data-lu="addc">Add a contact</button></div>');
      h+='<div class="lu-sec">Their Events</div>'+list.map(it=>{
        const c=choice(v,it);
        return '<div class="lu-pick" data-k="'+E(it.key)+'"><label class="lu-chk lu-name"><input type="checkbox" data-f="on"'+(c.mode?' checked':'')+'>'+E(it.name)+'</label>'+
          (c.needRate?'<label>Their '+E(c.needRate)+' Rate ($)<input class="form-input lu-price" inputmode="decimal" data-f="rate" data-kind="'+E(c.needRate)+'"></label>':'')+
          (!c.mode?'':c.mode==='paid'||c.mode==='free'?'<small class="lu-none">'+(c.once?'One-Time Pizazz Gig':'Stand-Alone Event')+' \u00b7 '+(c.mode==='free'?'Free':c.extra?E(money(c.extra))+' More \u00b7 Full Price '+E(money(c.rate))+' + '+E(money(c.extra))+' = '+E(money(c.price)):E(money(c.price)||'No Price Yet'))+' \u00b7 They Pick The Date</small>'
            :c.type==='pizazz'&&!(c.own&&!c.night&&!c.tbd)?whenBoxes(v,c):'<small class="lu-none">Booked \u00b7 '+E(shortDay(c.date))+'</small>')+'</div>';
      }).join('');
      h+='<div class="lu-sec">Send Test To</div><input class="form-input" type="email" data-f="testto" value="'+E(testTo())+'">';
      h+='<div class="lu-btns"><button class="btn-sm" data-lu="preview">Preview</button><button class="btn-sm" data-lu="png">Download PNG</button><button class="btn-sm" data-lu="test">Send Test</button><button class="btn-sm btn-gold" data-lu="send">Send</button></div>';
    }
    return h+'</div>';
  }).join('');
}
document.addEventListener('input',e=>{
  if(!e.target.hasAttribute||!e.target.hasAttribute('data-find'))return;
  const q=e.target.value.trim().toLowerCase();
  e.target.closest('.lu-group').querySelectorAll('.lu-card[data-v]').forEach(c=>{c.style.display=c.querySelector('.lu-head b').textContent.toLowerCase().includes(q)?'':'none';});
});
function draw(){
  const ov=document.getElementById('luOv');if(!ov||!ready)return;
  NIGHTS={};
  adoptBanner();
  const body=ov.querySelector('.lu-body'),top=ov.querySelector('.lu-scroll').scrollTop,list=items();
  const settings=!OPEN.set?'':'<div class="lu-pop"><div class="lu-popbox lu-set"><div class="lu-row" style="justify-content:space-between;align-items:center;margin:0"><b>Settings</b><button class="btn-sm btn-gold" data-lu="setclose">Done</button></div>'+
    setupHtml()+'</div></div>';
  body.innerHTML='<h4>Events in '+E(monthName(month))+'</h4>'+itemsHtml(list)+
    '<div class="lu-btns">'+(OPEN.add?'':'<button class="btn-sm" data-lu="addopen">+ Add an event to offer</button>')+(Object.keys(M.hidden||{}).length?'<button class="btn-sm" data-lu="restore">Bring back left-out events</button>':'')+'</div>'+
    (OPEN.add?'<div class="lu-card lu-add"><label class="lu-l">Event name</label><input class="form-input" id="luName"><label class="lu-l">Description</label><textarea class="form-textarea lu-blurb" rows="3" id="luBlurb"></textarea><label class="lu-l">Goes with</label><select class="form-input" id="luType"><option value="">Go by the name</option>'+GAMES.map(t=>'<option value="'+t[0]+'">'+t[1]+'</option>').join('')+'</select><label class="lu-l">Picture link</label><input class="form-input" id="luUrl" inputmode="url"><div class="lu-row"><label>Date<input type="date" class="form-input" id="luDate"></label><label>Time<input type="time" class="form-input" id="luTime"></label></div><div class="lu-row"><label class="lu-chk"><input type="checkbox" id="luPz">Pizazz Gig</label><label class="lu-chk"><input type="checkbox" id="luAo">Add-On Event</label><label>Price<input class="form-input lu-price" inputmode="decimal" id="luPrice"></label></div><div class="lu-btns"><button class="btn-sm btn-gold" data-lu="addsave">Add</button><button class="btn-sm" data-lu="addcancel">Cancel</button></div></div>':'')+
    '<h4>Venues</h4>'+venuesHtml(list)+outsHtml(list)+picHtml(list)+settings;
  ov.querySelector('.lu-scroll').scrollTop=top;
}
async function loadMonth(){
  ready=false;const b=document.querySelector('#luOv .lu-body');if(b)b.innerHTML='<div class="empty-state">Loading\u2026</div>';
  try{
    const [m,l,mail,des]=await Promise.all([readHq('lineup-'+month),readHq('lineup-library'),readHq('lineup-mail'),readHq('lineup-design')]);
    if(!desT)DES=des||{};
    M=m||{};LIB=l||{};MAIL=mail||{};
    if(!MAIL.key){MAIL.key=rand(32);await writeHq('lineup-mail',MAIL);}
    ready=true;draw();
    await loadPosters(items().map(posterOf));draw();
  }catch(e){if(b)b.innerHTML='<div class="empty-state">Could not load: '+E(e.message)+'</div>';}
}
function open(){
  if(!db){toast('Not connected yet.',true);return;}
  if(!month){const n=new Date();month=ym(new Date(n.getFullYear(),n.getMonth()+2,1));}
  let ov=document.getElementById('luOv');if(ov)ov.remove();
  ov=document.createElement('div');ov.id='luOv';
  ov.innerHTML='<div class="lu-scroll"><div class="lu-wrap"><div class="lu-bar"><b class="logo">Monthly <span class="logo-accent">Lineup</span></b><select class="form-input" data-f="month">'+monthOptions()+'</select><button class="btn-sm btn-gold" data-lu="design">Design Email</button><button class="btn-sm" data-lu="settings">Settings</button><button class="btn-sm" data-lu="close">Close</button></div><div class="lu-body"></div></div></div>';
  document.body.appendChild(ov);
  hqLoadPicks();veListen();listen();loadMonth();
}

document.addEventListener('click',function(ev){
  const b=ev.target.closest&&ev.target.closest('[data-lu]');if(!b)return;
  const a=b.dataset.lu;
  if(a==='open'){open();return;}
  if(a==='pvclose'){b.closest('.lu-pv').remove();return;}
  const card=b.closest('[data-v]'),vk=card&&card.dataset.v,row=b.closest('[data-k]');
  if(a==='close'){flush();document.getElementById('luOv').remove();}
  else if(a==='tog'){OPEN[b.dataset.k]=!OPEN[b.dataset.k];draw();}
  else if(a==='pic'){OPEN.pic=row.dataset.k;draw();}
  else if(a==='picclose'){OPEN.pic='';draw();}
  else if(a==='addopen'){OPEN.add=true;draw();}
  else if(a==='nobanner'){setLib(b.closest('[data-k]').dataset.k,{banner:''});draw();}
  else if(a==='addcancel'){OPEN.add=false;draw();}
  else if(a==='addsave'){
    const name=document.getElementById('luName').value.trim();if(!name){toast('Give it a name.',true);return;}
    const key=nk(name),date=document.getElementById('luDate').value,time=document.getElementById('luTime').value,price=document.getElementById('luPrice').value.trim(),blurb=document.getElementById('luBlurb').value.trim();
    M.manual=(M.manual||[]).filter(x=>x.key!==key).concat([{key,name,date,time}]);if(M.hidden)delete M.hidden[key];
    setLib(key,Object.assign({game:document.getElementById('luType').value,pz:document.getElementById('luPz').checked,ao:document.getElementById('luAo').checked},price?{price}:{},blurb?{blurb}:{}));
    const link=document.getElementById('luUrl').value;OPEN.add=false;save();draw();if(link.trim())setUrl(key,link);
  }
  else if(a==='drop'){
    const k=row.dataset.k,it=items().find(x=>x.key===k);
    if(it&&!it.on.length){if(!confirm('Delete '+it.name+'?'))return;M.manual=(M.manual||[]).filter(x=>x.key!==k);Object.keys(M.picks||{}).forEach(vk=>delete M.picks[vk][k]);}
    else{M.hidden=M.hidden||{};M.hidden[k]=true;}
    save();draw();
  }
  else if(a==='restore'){M.hidden={};save();draw();}
  else if(a==='preview')preview(vk);
  else if(a==='send')send(vk);
  else if(a==='test')sendTest(vk);
  else if(a==='png')downloadPng(vk);
  else if(a==='design')dzOpen();
  else if(a==='settings'){OPEN.set=true;draw();}
  else if(a==='setclose'){OPEN.set=false;draw();}
  else if(a==='confirm'||a==='deny')decide(M.tokens[vk],b.dataset.i,a==='confirm');
  else if(a==='addc'){const v=findV(vk);flush();document.getElementById('luOv').remove();try{if(v.outreach){const x=document.createElement('button');x.dataset.cr='open';x.dataset.t=v.outreach;x.dataset.id=v.recId;x.hidden=true;document.body.appendChild(x);x.click();x.remove();return;}openVenueModal(v.id);}catch(e){toast('Open '+v.name+' on the Venues tab to add an email.');}}
  else if(a==='copy'){
    const code=scriptCode(),ok=()=>toast('Code copied.');
    if(navigator.clipboard)navigator.clipboard.writeText(code).then(ok).catch(()=>prompt('Copy this:',code));else prompt('Copy this:',code);
  }
});
document.addEventListener('change',function(ev){
  const el=ev.target;if(!el.closest||!el.closest('#luOv'))return;
  const f=el.dataset.f;if(!f)return;
  const card=el.closest('[data-v]'),vk=card&&card.dataset.v,row=el.closest('[data-k]:not(.lu-head)');
  const key=row&&row.dataset.k;
  if(f==='month'){flush();month=el.value;loadMonth();return;}
  if(!ready)return;
  if(f==='mailurl'){
    const u=el.value.trim();
    if(u&&!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)){toast('That should start with https://script.google.com and end in /exec',true);return;}
    MAIL.url=u;writeHq('lineup-mail',MAIL);draw();toast('Saved.');
  }
  else if(f==='testto'){
    const to=el.value.trim();
    if(to&&!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(to)){toast('That does not look like an email address.',true);el.value=testTo();return;}
    MAIL.testTo=to;writeHq('lineup-mail',MAIL);el.value=testTo();
  }
  else if(f==='poster'){if(el.files&&el.files[0])addPoster(key,el.files[0]);}
  else if(f==='banner'){if(el.files&&el.files[0])addBanner(key,el.files[0]).then(draw);}
  else if(f==='url')setUrl(key,el.value);
  else if(f==='game'){setLib(key,{game:el.value,type:''});draw();}
  else if(f==='night'){if(el.value==='open'){setPick(vk,key,{date:'',time:'',night:'open'});draw();}else if(el.value){const a=el.value.split('|');setPick(vk,key,{date:a[0],time:a[1],night:a[2]});draw();}}
  else if(f==='blurb'){setLib(key,{blurb:el.value.trim()});}
  else if(f==='rate'){
    const z=findV(vk);
    if(z&&el.value.trim()){z.payAmounts=Object.assign({},z.payAmounts||{},{[el.dataset.kind]:el.value.trim()});persist('venues-list',venues,'venuesSave');draw();}
  }
  else if(f==='usual'){setLib(key,{price:el.value.trim()});draw();}
  else if(f==='pz'||f==='ao'){setLib(key,{[f]:el.checked});draw();}
  else if(f==='on'){setPick(vk,key,{on:el.checked});draw();}
  else if(f==='vnote'){M.picks=M.picks||{};const p=M.picks[vk]||(M.picks[vk]={});p._note=el.value.trim();save();}
  else if(f==='to'){const v=((M.picks||{})[vk]||{})._to||[];M.picks=M.picks||{};const p=M.picks[vk]||(M.picks[vk]={});p._to=el.checked?v.concat([el.value]):v.filter(x=>x!==el.value);save();}
  else if(f==='date'||f==='time'){setPick(vk,key,{[f]:el.value});}
});

const css=document.createElement('style');
css.textContent='#luOv{position:fixed;inset:0;z-index:9000;background:var(--bg,#0b0a09);color:var(--text,#eee)}'+
'#luOv .lu-scroll{height:100%;overflow:auto;-webkit-overflow-scrolling:touch}#luOv .lu-wrap{width:100%;box-sizing:border-box;padding:0 18px 60px}'+
'.lu-bar{display:flex;gap:.6rem;align-items:center;justify-content:space-between;flex-wrap:wrap}'+
'#luOv .lu-bar{position:sticky;top:0;z-index:2;background:var(--bg,#0b0a09);padding:14px 0;border-bottom:1px solid var(--gold)}#luOv .lu-bar b{margin-right:auto}#luOv .lu-bar select{width:auto}'+
'#luOv h4{color:var(--gold);font-weight:400;letter-spacing:.1em;text-transform:uppercase;margin:1.6rem 0 .6rem;font-size:.9rem}'+
'#luOv .lu-card,#luOv .lu-item{border:1px solid var(--border);background:var(--surface);padding:.75rem .9rem;margin-top:.55rem}'+
'#luOv .lu-head{display:flex;gap:.6rem;align-items:center;cursor:pointer;flex-wrap:wrap}#luOv .lu-head>span:first-child{color:var(--gold);width:12px}#luOv .lu-head b{font-weight:600}#luOv .lu-head em{margin-left:auto;font-style:normal;font-size:.78rem;color:var(--text3)}#luOv .lu-head em.hot{color:var(--gold);font-weight:700}'+
'#luOv .lu-item{display:flex;gap:1.4rem;align-items:stretch}#luOv .lu-poster{width:360px;aspect-ratio:4/5;box-sizing:border-box;flex:none;border:1px dashed var(--gold);display:flex;align-items:center;justify-content:center;cursor:pointer;color:var(--gold);font-size:.75rem;overflow:hidden;align-self:flex-start}#luOv .lu-poster img{width:100%;height:100%;object-fit:contain;display:block}#luOv .lu-poster input{display:none}'+
'#luOv .lu-mid{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:.4rem}#luOv .lu-mid>b{font-size:1.4rem}#luOv .lu-mid small{color:var(--text3);font-size:.95rem}'+
'#luOv .lu-mid .lu-l,#luOv .lu-mid .lu-row label{font-size:.85rem}#luOv .lu-mid .lu-row{gap:1rem;margin-top:.8rem}#luOv .lu-mid>input.form-input{width:100%;box-sizing:border-box}'+
'@media(max-width:800px){#luOv .lu-item{flex-direction:column;gap:.8rem}#luOv .lu-poster{width:100%;max-width:360px;align-self:center}}'+
'#luOv .lu-row{display:flex;gap:.6rem;flex-wrap:wrap;align-items:flex-end;margin-top:.45rem}#luOv .lu-row label,#luOv .lu-pick label{font-size:.68rem;color:var(--text3);display:flex;flex-direction:column;gap:2px}'+
'#luOv .lu-mid textarea.lu-blurb{width:100%;box-sizing:border-box;resize:vertical;min-height:76px}'+
'#luOv .lu-add textarea.lu-blurb{width:100%;box-sizing:border-box;resize:vertical;min-height:76px}'+
'#luOv .lu-price{width:96px}#luOv .lu-row .form-input,#luOv .lu-pick .form-input{width:auto}'+
'#luOv .lu-row label,#luOv .lu-pick label{min-width:0;max-width:100%}#luOv select.form-input{max-width:100%;text-overflow:ellipsis}#luOv .lu-none{font-size:.68rem;color:var(--text3);align-self:center}#luOv .lu-row .lu-price,#luOv .lu-pick .lu-price{width:96px}'+
'#luOv .lu-sec{color:var(--gold);font-size:.7rem;letter-spacing:.1em;text-transform:uppercase;margin:.9rem 0 .35rem;border-top:1px solid var(--border);padding-top:.7rem}'+
'#luOv .lu-to{display:flex;gap:.6rem;align-items:center;margin:.3rem 0;font-size:.85rem}#luOv .lu-to input{width:18px;height:18px;accent-color:var(--gold);flex:none}#luOv .lu-to small{display:block;color:var(--text3);overflow-wrap:anywhere}'+
'#luOv .lu-pick{display:flex;gap:.6rem;flex-wrap:wrap;align-items:flex-end;padding:.45rem 0;border-bottom:1px solid var(--border)}#luOv .lu-pick>span{flex:1;min-width:150px;align-self:center}'+
'#luOv .lu-btns{display:flex;gap:.6rem;flex-wrap:wrap;margin-top:.8rem}#luOv .lu-ans{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center;margin:.35rem 0;font-size:.85rem}#luOv .lu-ans span{flex:1;min-width:200px}#luOv .lu-ans em{font-style:normal;color:var(--gold)}#luOv .lu-note{font-size:.85rem;color:var(--text2);margin:.4rem 0}'+
'#luOv .lu-l{display:block;font-size:.72rem;color:var(--text3);margin:.7rem 0 3px}#luOv .lu-steps{font-size:.85rem;line-height:1.7;padding-left:1.2rem;margin:.7rem 0}'+
'#luOv .lu-row label.lu-chk,#luOv .lu-pick label.lu-chk{flex-direction:row;align-items:center;gap:.5rem;font-size:.9rem;color:var(--text);cursor:pointer;min-height:38px}#luOv .lu-chk input{width:20px;height:20px;accent-color:var(--gold);flex:none}#luOv .lu-pick label.lu-name{flex:1;min-width:180px}'+
'#luOv .lu-popbox.lu-set{max-width:760px}#luOv .lu-set .form-input,#luOv .lu-set .form-textarea{width:100%;box-sizing:border-box}'+
'#luOv .lu-yes{color:#3fbf6f;font-weight:700;font-size:1.1em;margin-left:.3rem}'+
'#luOv .lu-pop{position:fixed;inset:0;z-index:5;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;padding:14px}#luOv .lu-popbox{width:100%;max-width:620px;max-height:100%;overflow:auto;box-sizing:border-box;background:var(--surface);border:1px solid var(--gold);border-radius:12px;padding:18px}#luOv .lu-popbox b{color:var(--gold);font-weight:600}#luOv .lu-popbox img{display:block;max-width:100%;max-height:40vh;margin:12px auto 0}#luOv .lu-popbox .form-input{width:100%;box-sizing:border-box}#luOv .lu-up{cursor:pointer}#luOv .lu-up input{display:none}'+
'#luDz{position:fixed;inset:0;z-index:9300;display:flex;flex-direction:column;background:var(--bg,#0b0a09);color:var(--text,#eee)}'+
'#luDz .dz-bar{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center;padding:12px 18px;border-bottom:1px solid var(--gold)}#luDz .dz-bar b{margin-right:auto}#luDz .dz-bar label{display:flex;gap:.5rem;align-items:center;font-size:.8rem;color:var(--text3)}#luDz .dz-bar select{width:auto;max-width:200px}#luDz .dz-toggle{display:none}'+
'#luDz .dz-main{flex:1;min-height:0;display:flex}#luDz .dz-ctl{width:44%;box-sizing:border-box;overflow:auto;padding:14px 18px 50px}#luDz .dz-view{flex:1;min-width:0;display:flex;flex-direction:column;border-left:1px solid var(--border)}#luDz .dz-subj{padding:10px 14px;font-size:.85rem;color:var(--gold)}#luDz .dz-sample{padding:0 14px 8px;font-size:.75rem;color:var(--text3)}#luDz iframe{flex:1;border:0;width:100%;background:#fff}'+
'#luDz .dz-tabs{display:flex;gap:.5rem;margin-bottom:.8rem;flex-wrap:wrap}#luDz .dz-fills{display:flex;gap:.4rem;flex-wrap:wrap;align-items:center;margin:.5rem 0}#luDz .dz-fills span{width:100%;font-size:.72rem;color:var(--text3)}'+
'#luDz .form-input,#luDz .form-textarea{width:100%;box-sizing:border-box}#luDz .dz-bar .form-input{width:auto}#luDz .lu-l{display:block;font-size:.72rem;color:var(--text3);margin:.7rem 0 3px}#luDz .lu-sec{color:var(--gold);font-size:.75rem;letter-spacing:.1em;text-transform:uppercase;margin:1.1rem 0 .4rem;border-top:1px solid var(--border);padding-top:.7rem}#luDz .lu-none{font-size:.75rem;color:var(--gold)}'+
'#luDz .dz-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.8rem}#luDz .dz-grid label{display:flex;flex-direction:column;gap:4px;font-size:.75rem;color:var(--text3)}#luDz input[type=color]{width:100%;height:40px;padding:2px;background:transparent;border:1px solid var(--border)}#luDz input[type=range]{width:100%;accent-color:var(--gold)}'+
'#luDz .lu-card{border:1px solid var(--border);background:var(--surface);padding:.7rem .9rem;margin-top:.55rem}#luDz .dz-row{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap}#luDz .dz-row b{margin-right:auto;font-weight:600}#luDz .dz-pic{display:block;max-width:100%;max-height:160px;margin:.6rem auto 0}#luDz .lu-chk{display:flex;gap:.5rem;align-items:center;margin-top:.5rem}#luDz .lu-chk input{width:20px;height:20px;accent-color:var(--gold)}#luDz .lu-btns{display:flex;gap:.6rem;flex-wrap:wrap;margin-top:.8rem}#luDz .lu-up{cursor:pointer}#luDz .lu-up input{display:none}'+
'@media(max-width:800px){#luDz .dz-toggle{display:inline-block}#luDz .dz-ctl{width:100%}#luDz .dz-view{border-left:0}#luDz .dz-main[data-show=edit] .dz-view{display:none}#luDz .dz-main[data-show=view] .dz-ctl{display:none}}'+
'.lu-pv{position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:12px}.lu-pvbox{width:100%;max-width:600px;height:100%;display:flex;flex-direction:column;background:#fff6ea}.lu-pv .lu-bar{background:#111;color:#eee;padding:10px 12px}.lu-pv iframe{flex:1;border:0;width:100%}';
css.textContent+='#vrCard{margin-bottom:1rem;padding:12px 14px}#vrCard .vr-head{font-size:.8rem;letter-spacing:.3em;text-transform:uppercase;color:var(--gold);font-weight:600}#vrCard .vr-head span{letter-spacing:0;margin-left:.3rem}#vrCard .vr-row{display:flex;flex-wrap:wrap;gap:.3rem .8rem;width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--border);padding:.55rem 0 .1rem;margin-top:.45rem;color:var(--text);font:inherit;cursor:pointer}#vrCard em{font-style:normal;font-size:.68rem;letter-spacing:.1em;text-transform:uppercase;color:var(--gold);min-width:8.5rem}#vrCard small{color:var(--text3);flex:1;min-width:12rem}#vrCard .vr-none{font-size:.75rem;color:var(--text3);margin-top:.4rem}';
css.textContent+='.lu-sent,#luOv .lu-head .lu-sent{display:inline-block;width:auto;font-size:.66rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--gold);border:1px solid var(--gold);border-radius:20px;padding:.12rem .55rem;white-space:nowrap}';
document.head.appendChild(css);

/* show how many yeses are waiting, without opening the screen */
function start(){
  if(typeof db!=='undefined'&&db&&typeof authInst!=='undefined'&&authInst)authInst.onAuthStateChanged(u=>{if(u){M=M||{};listen();sentListen();menuListen();try{wlListen();}catch(e){}requestsCard();}});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
