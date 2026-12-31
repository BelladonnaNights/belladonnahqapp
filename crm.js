/* Venues CRM views: Pipeline board, Sales Dashboard and a block-style page per venue / lead / prospect.
   Reads and writes the same records as Prospects, Leads and Our Venues, so nothing is copied. */
(function(){
'use strict';
const E=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const B=()=>window.crmBridge;
const day=d=>{if(!d)return '';const x=new Date(typeof d==='number'?d:String(d).length===10?d+'T12:00:00':d);return isNaN(x)?'':x.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});};
const iso=x=>{if(!x)return '';if(x.toDate)x=x.toDate();if(typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x))return x;const d=new Date(x);return isNaN(d)?'':d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const today=()=>iso(Date.now());
const allLeads=()=>(typeof leads!=='undefined'?leads:[]);
const allVenues=()=>(typeof venues!=='undefined'&&Array.isArray(venues)?venues:[]);
const prospects=()=>(B().S.venues||[]).filter(v=>v&&v.name&&v.stage!=='lead'&&!B().isBlocked(v)&&!(window.hqDupWhere&&window.hqDupWhere(v.name,v.id)));
const openLeads=()=>allLeads().filter(l=>l.stage!=='transferred'&&!venueForLead(l));
const nameKey=s=>String(s||'').toLowerCase().replace(/^the\s+/,'').replace(/[^a-z0-9]/g,'');
const WHAT={email:'Email',email1:'Email',email2:'Email',email3:'Email','cold-email':'Email',pitch:'Email',dm:'DM','ig-dm':'DM','cold-dm':'DM','ig-follow':'Instagram Follow',call:'Call',text:'Text',visit:'Visit',reply:'Reply',no:'Said No',notnow:'Not Now'};
const OUT=['Email','Call','DM','Text','Visit'];

/* every logged contact, including visits saved on a prospect */
function contacts(){
  const out=B().otAll().filter(t=>t.kind!=='sponsor').map(t=>({tid:t.tid,name:t.name,date:t.date,at:t.at||0,what:WHAT[t.step]||'Contact',subject:t.subject||'',note:t.note||'',body:t.body||''}));
  (B().S.venues||[]).forEach(v=>Object.values(v.visits||{}).forEach(x=>out.push({tid:v.id,name:v.name,date:iso(x.at),at:x.at||0,what:'Visit',subject:'',note:[x.who,x.said,x.outcome].filter(Boolean).join(' \u00b7 '),body:''})));
  return out.filter(t=>t.date).sort((a,b)=>b.date.localeCompare(a.date)||b.at-a.at);
}
const contactsFor=(rec,all)=>{const n=nameKey(rec.name),ids=[rec.id,rec.prospectId,rec.leadId].filter(Boolean);return all.filter(t=>ids.includes(t.tid)||(n&&nameKey(t.name)===n));};

const STAGES=[['target','Not Contacted'],['followup','Contacted'],['yes','Said Yes'],['new','New Lead'],['contact','First Contact'],['interview','Interview'],['negotiation','Negotiations'],['contract','Agreement Sent'],['won','Won']];
function cards(){
  const all=contacts(),out=[],aside=[];
  prospects().forEach(v=>{
    let st=B().prStage(v);if(st==='onboarding')st='yes';
    const c={type:'prospect',rec:v,col:st,next:v.followUpOn||'',T:contactsFor(v,all)};
    (['closed','no','gonecold'].includes(st)?aside:out).push(c);
  });
  openLeads().forEach(l=>{
    let st=l.stage||'new';if(st==='signed'||st==='active')st='won';
    const c={type:'lead',rec:l,col:st,next:l.followUpNone?'':l.nextFollowUp||'',T:contactsFor(l,all)};
    (st==='paused'?aside:out).push(c);
  });
  return {out,aside};
}
function cardHtml(c){
  const r=c.rec,due=c.next&&c.next<=today()&&c.col!=='won';
  return '<button class="cr-card'+(due?' due':'')+'" data-cr="open" data-t="'+c.type+'" data-id="'+E(r.id)+'"><b>'+E(r.name)+'</b>'+
    '<span>'+E([r.city,r.contactName].filter(Boolean).join(' \u00b7 '))+'</span>'+
    '<span>'+(c.T.length?'Last: '+E(c.T[0].what)+' '+E(day(c.T[0].date)):'No Contact Logged')+'</span>'+
    (c.next?'<em>'+(due?'Follow Up Due ':'Next ')+E(day(c.next))+'</em>':'')+'</button>';
}
let Q='';
function pipeline(){
  const el=document.getElementById('crmPipeline');if(!el||!B())return;
  const {out,aside}=cards(),q=Q.toLowerCase(),hit=c=>!q||(c.rec.name+' '+(c.rec.city||'')).toLowerCase().includes(q);
  const keep=document.activeElement&&document.activeElement.id==='crmQ';
  el.innerHTML='<div class="cr-top"><div class="section-title">Pipeline</div><label class="cr-find">Search <input class="form-input" id="crmQ" value="'+E(Q)+'"></label></div><div class="cr-board">'+
    STAGES.filter(s=>s[0]!=='target').map(s=>{const L=out.filter(c=>c.col===s[0]&&hit(c)).sort((a,b)=>(a.next||'9999').localeCompare(b.next||'9999')||a.rec.name.localeCompare(b.rec.name));
      return '<div class="cr-col"><div class="cr-h">'+s[1]+'<i>'+L.length+'</i></div>'+L.map(cardHtml).join('')+'</div>';}).join('')+'</div>'+
    '<details class="cr-aside"><summary>Set Aside ('+aside.filter(hit).length+')</summary><div class="cr-grid">'+aside.filter(hit).map(cardHtml).join('')+'</div></details>';
  if(keep){const i=document.getElementById('crmQ');i.focus();i.setSelectionRange(Q.length,Q.length);}
}

/* ── dashboard ── */
let MONTH=today().slice(0,7);
/* MONTH is YYYY-MM, or YYYY-all for the whole year */
const isYear=()=>MONTH.slice(5)==='all',inP=d=>String(d).indexOf(isYear()?MONTH.slice(0,4):MONTH)===0;
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
function wins(){
  const out=[];
  allLeads().forEach(l=>{if(['signed','active','transferred'].includes(l.stage))out.push({name:l.name,date:iso(l.wonAt||l.updatedAt),kind:'Venue',type:'lead',rec:l});});
  (typeof evPipe!=='undefined'?evPipe:[]).forEach(p=>{if(p.stage==='booked'||p.stage==='done')out.push({name:evName(p),who:evWho(p),date:iso(p.bookedAt||p.updatedAt),kind:'Private Event',rec:p});});
  return out.filter(w=>w.date);
}
function dashboard(){
  const el=document.getElementById('crmDash');if(!el||!B())return;
  const all=contacts(),W=wins(),inM=all.filter(t=>inP(t.date)),n=k=>inM.filter(t=>t.what===k).length,won=W.filter(w=>inP(w.date)).sort((a,b)=>b.date.localeCompare(a.date));
  const Y=MONTH.slice(0,4),MM=MONTH.slice(5),months=[];
  if(isYear())for(let i=1;i<=12;i++)months.push(Y+'-'+String(i).padStart(2,'0'));
  else{const b=new Date(MONTH+'-15T12:00:00');for(let i=5;i>=0;i--)months.push(iso(new Date(b.getFullYear(),b.getMonth()-i,15)).slice(0,7));}
  const data=months.map(m=>({m,c:all.filter(t=>t.date.slice(0,7)===m&&OUT.includes(t.what)).length,w:W.filter(x=>x.date.slice(0,7)===m).length}));
  const max=Math.max(1,...data.map(d=>Math.max(d.c,d.w)));
  const opt=(v,l,s)=>'<option value="'+v+'"'+(v===s?' selected':'')+'>'+l+'</option>';
  const nowY=+today().slice(0,4),first=Math.min(nowY-1,+Y,...all.concat(W).map(t=>+String(t.date).slice(0,4)).filter(y=>y>2000)),years=[];for(let y=nowY+1;y>=first;y--)years.push(String(y));
  const picks='<div class="cr-picks"><select class="form-input" id="crmMonth" aria-label="Month">'+opt('all','Whole Year',MM)+MONTHS.map((n,i)=>opt(String(i+1).padStart(2,'0'),n,MM)).join('')+'</select><select class="form-input" id="crmYear" aria-label="Year">'+years.map(y=>opt(y,y,Y)).join('')+'</select></div>';
  const due=cards().out.filter(c=>c.next&&c.next<=today()&&c.col!=='won').sort((a,b)=>a.next.localeCompare(b.next));
  const tile=(v,l,k)=>'<button class="cr-tile cr-click" data-cr="list" data-k="'+k+'"><b>'+v+'</b><span>'+l+'</span></button>';
  ROWS=[];
  el.innerHTML='<div class="cr-top"><div class="section-title">Sales Dashboard</div>'+picks+'</div>'+
    '<div class="cr-tiles">'+tile(n('Email'),'Emails','Email')+tile(n('Call'),'Calls','Call')+tile(n('DM')+n('Text'),'DMs And Texts','DM')+tile(n('Visit'),'Visits','Visit')+tile(n('Reply'),'Replies','Reply')+tile(won.length,'Turned Into Bookings','won')+'</div>'+
    '<div class="cr-cols"><div class="cr-block"><h5>'+(isYear()?Y+' By Month':'Last Six Months')+'</h5><div class="cr-chart'+(isYear()?' cr-year':'')+'">'+data.map(d=>'<div class="cr-bar cr-click" data-cr="month" data-m="'+d.m+'"><div class="cr-bars"><i style="height:'+Math.round(d.c/max*100)+'%" title="'+d.c+' contacts"></i><u style="height:'+Math.round(d.w/max*100)+'%" title="'+d.w+' bookings"></u></div><span>'+new Date(d.m+'-15T12:00:00').toLocaleDateString('en-US',{month:'short'})+'</span><small>'+d.c+' \u00b7 '+d.w+'</small></div>').join('')+'</div><div class="cr-key"><i></i>Contacts <u></u>Bookings</div></div>'+
    '<div class="cr-block"><h5>Turned Into Bookings</h5>'+(won.map(winRow).join('')||'<div class="cr-none">Nothing booked for this time yet.</div>')+'</div>'+
    '<div class="cr-block"><h5>Follow Ups Due</h5>'+(due.map(c=>'<button class="cr-row cr-click" data-cr="open" data-t="'+c.type+'" data-id="'+E(c.rec.id)+'"><span><b>'+E(c.rec.name)+'</b></span><em>'+E(day(c.next))+'</em></button>').join('')||'<div class="cr-none">Nothing due.</div>')+'</div>'+
    '<div class="cr-block"><h5>Calls And Emails</h5><div class="cr-log">'+(inM.map(t=>logRow(t,true)).join('')||'<div class="cr-none">Nothing logged for this time.</div>')+'</div></div></div>';
}
const winRow=w=>{const T=contactsFor(w.rec,contacts()).filter(t=>OUT.includes(t.what)),t=w.type==='lead'?(venueForLead(w.rec)?'venue':'lead'):'event',id=t==='venue'?venueForLead(w.rec).id:w.rec.id;
  return '<button class="cr-row cr-click" data-cr="open" data-t="'+t+'" data-id="'+E(id)+'"><span><b>'+E(w.name)+'</b>'+(w.who?'<small>'+E(w.who)+'</small>':'')+'<small>'+w.kind+' \u00b7 '+E(day(w.date))+'</small></span><em>'+(T.length?T.length+' Contact'+(T.length>1?'s':'')+' Since '+E(day(T[T.length-1].date)):'No Contact Logged')+'</em></button>';};
let ROWS=[];
const logRow=(t,click)=>'<div class="cr-row'+(click?' cr-click" data-cr="contact" data-i="'+(ROWS.push(t)-1):'')+'"><span><b>'+E(t.what)+' \u00b7 '+E(t.name)+'</b><small>'+E([day(t.date),t.subject,t.note].filter(Boolean).join(' \u00b7 '))+'</small>'+(t.body?'<details><summary>Read It</summary><div class="cr-body">'+E(t.body)+'</div></details>':'')+'</span></div>';

/* ── one record, in blocks ── */
let CUR=null,MOVED='',TRAIL=[];
const pop=document.createElement('div');pop.id='crmPop';pop.innerHTML='<div class="cr-box"><div id="crmPage"></div></div>';document.body.appendChild(pop);
const isOpen=()=>pop.classList.contains('on');
const shut=()=>{pop.classList.remove('on');document.body.style.overflow='';TRAIL=[];};
const events=()=>(typeof evPipe!=='undefined'?evPipe:[]);
const evName=p=>p.name||p.contactName||p.venueName||p.eventType||'Private Event';
const evWho=p=>p.name&&p.contactName&&p.contactName!==p.name?p.contactName:'';
/* which record a logged contact belongs to */
function who(t){
  const n=nameKey(t.name),m=x=>x.id===t.tid||(n&&nameKey(x.name)===n);
  let r=allVenues().find(m);if(r)return{t:'venue',id:r.id};
  r=openLeads().find(m);if(r)return{t:'lead',id:r.id};
  r=prospects().find(m);if(r)return{t:'prospect',id:r.id};
  r=allLeads().find(m);if(r){const v=venueForLead(r);if(v)return{t:'venue',id:v.id};}
  r=events().find(p=>p.id===t.tid||(n&&[evName(p),p.contactName].some(x=>nameKey(x)===n)));if(r)return{t:'event',id:r.id};
  return{t:'contact',id:t.tid||t.name,entry:t};
}
const top=()=>'<div class="cr-top">'+(TRAIL.length?'<button class="btn-sm" data-cr="back">\u2190 Back</button>':'<span></span>')+'<button class="btn-sm" data-cr="close">Close \u2715</button></div>';
function listPage(el){
  ROWS=[];const k=CUR.k,label={Email:'Emails',Call:'Calls',DM:'DMs And Texts',Visit:'Visits',Reply:'Replies',won:'Turned Into Bookings'}[k];
  const body=k==='won'?wins().filter(w=>inP(w.date)).map(winRow).join(''):contacts().filter(t=>inP(t.date)&&(k==='DM'?t.what==='DM'||t.what==='Text':t.what===k)).map(t=>logRow(t,true)).join('');
  el.innerHTML=top()+block(label,body||'<div class="cr-none">Nothing for this time.</div>');
}
function eventPage(el){
  const p=events().find(x=>x.id===CUR.id);if(!p){el.innerHTML=top()+'<div class="cr-none">This event is no longer listed.</div>';return;}
  const rows=L=>L.filter(x=>x[1]).map(x=>'<div class="cr-row"><span><small>'+x[0]+'</small><b class="cr-body">'+E(Array.isArray(x[1])?x[1].join(', '):x[1])+'</b></span></div>').join('')||'<div class="cr-none">Nothing saved yet.</div>';
  el.innerHTML=top()+'<div class="cr-hero"><div><small>Private Event \u00b7 '+E(p.stage||'')+'</small><h3>'+E(evName(p))+'</h3>'+(evWho(p)?'<span style="display:block">'+E(evWho(p))+'</span>':'')+'<span>'+E([p.eventType,day(p.eventDate)].filter(Boolean).join(' \u00b7 '))+'</span></div></div>'+
    '<div class="cr-cols"><div>'+block('Client',rows([['Name',p.contactName],['Phone',p.phone],['Email',p.email],['Billing Name',p.billingName],['Billing Email',p.billingEmail],['Heard About Us',p.heardAbout]]))+block('Notes',rows([['Notes',p.notes]]),'cr-special')+'</div><div>'+
    block('The Event',rows([['Type',p.eventType],['Date',day(p.eventDate)],['Setup',p.setupTime],['Start',p.startTime],['End',p.endTime],['Guests',p.guests],['Venue',p.venueName],['Address',p.venueAddress||p.location],['Services',p.services]]))+block('Money And Next Step',rows([['Budget',p.budget],['Quoted',p.quotedPrice],['Booked At',p.bookedPrice],['Next Follow Up',day(p.nextFollowUp)]]))+'</div></div>'+
    '<button class="btn-sm btn-gold" data-cr="editev">Edit Event</button>';
}
function openPop(next){
  if(isOpen()&&CUR)TRAIL.push(CUR);else TRAIL=[];
  CUR=next;MOVED='';B().start();pop.classList.add('on');document.body.style.overflow='hidden';
  document.getElementById('crmPage').dataset.rec='';page();pop.scrollTop=0;
}
function rec(){
  if(!CUR)return null;
  const L=CUR.t==='prospect'?(B().S.venues||[]):CUR.t==='lead'?allLeads():allVenues();
  const r=L.find(x=>x.id===CUR.id)||null;
  if(r&&((CUR.t==='prospect'&&r.stage==='lead')||(CUR.t==='lead'&&(r.stage==='transferred'||venueForLead(r)))))return null;
  if(r&&CUR.t==='prospect'&&!r.email&&/@/.test(r.contact||''))r.email=r.contact;
  return r;
}
const fld=(r,k,label,type)=>'<label class="cr-f">'+label+(type==='area'?'<textarea class="form-textarea" data-crf="'+k+'" rows="4">'+E(r[k]||'')+'</textarea>':'<input class="form-input" type="'+(type||'text')+'" data-crf="'+k+'" value="'+E(r[k]||'')+'">')+'</label>';
const block=(title,body,cls)=>'<div class="cr-block'+(cls?' '+cls:'')+'"><h5>'+title+'</h5>'+body+'</div>';
function page(){
  const el=document.getElementById('crmPage');if(!el||!B())return;
  if(CUR&&CUR.t==='list'){el.dataset.rec='';listPage(el);return;}
  if(CUR&&CUR.t==='event'){el.dataset.rec='';eventPage(el);return;}
  if(CUR&&CUR.t==='contact'){const t=CUR.entry;el.dataset.rec='';el.innerHTML=top()+block(E(t.name),logRow(t)+'<div class="cr-none">This name is not on your venue, lead, prospect or event lists.</div>');return;}
  const r=rec();
  if(!r){el.innerHTML=top()+'<div class="cr-none">'+E(MOVED||'This record is no longer on this list.')+'</div>';return;}
  const busy=el.contains(document.activeElement)&&/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if(busy&&el.dataset.rec===CUR.t+r.id)return;
  /* the old forms share ids with this one, and are rebuilt whenever their tab opens */
  ['prospectsBody','leadHistory'].forEach(i=>{const x=document.getElementById(i);if(x)x.innerHTML='';});
  el.dataset.rec=CUR.t+r.id;
  const t=CUR.t,T=contactsFor(r,contacts()),next=t==='prospect'?r.followUpOn:t==='lead'?r.nextFollowUp:'';
  const stage=t==='venue'?'Our Venue':t==='lead'?leadStageLabel(r.stage||'new'):(STAGES.find(s=>s[0]===B().prStage(r))||['',{onboarding:'Handed Off',closed:'Closed',no:'Said No',gonecold:'Gone Cold'}[B().prStage(r)]||''])[1];
  const tile=(v,l)=>'<div class="cr-tile"><b>'+v+'</b><span>'+l+'</span></div>';
  let h=top()+'<div class="cr-hero"><div><small>'+E(stage)+(t==='prospect'?' \u00b7 Prospect':t==='lead'?' \u00b7 Lead':'')+'</small><h3>'+E(r.name)+'</h3><span>'+E([r.city,r.contactName].filter(Boolean).join(' \u00b7 '))+'</span>'+(window.luSentTag?'<div>'+window.luSentTag(r,t==='prospect'?'pr_'+r.id:t==='lead'?'ld_'+r.id:'')+'</div>':'')+'</div><div class="cr-tiles">'+
    tile(T.length?E(day(T[0].date)):'None','Last Contact')+(t==='venue'?tile(E((r.gigs||[]).join(', ')||'None'),'Their Nights'):tile(next?E(day(next)):'Not Set','Next Follow Up'))+tile(T.filter(x=>OUT.includes(x.what)).length,'Contacts Made')+'</div></div>';
  h+='<div class="cr-page"><div>';
  h+=block('Special Notes',fld(r,'notes','','area'),'cr-special');
  h+=block('Calls And Emails',(t==='venue'?'':window.hqLogFormHtml(t==='prospect'?'pr':'ld',r))+'<div class="cr-log">'+(T.map(t=>logRow(t)).join('')||'<div class="cr-none">Nothing logged yet.</div>')+'</div>');
  h+='</div><div>';
  if(t!=='venue'){
    const opts=t==='prospect'?[['target','Not Contacted'],['followup','Contacted'],['yes','Said Yes'],['no','Said No']]:LEAD_STAGES.filter(s=>s.key!=='transferred').map(s=>[s.key,s.label]),cur=t==='prospect'?B().prStage(r):(r.stage||'new');
    h+=block('Stage','<select class="form-input" id="crmStage">'+(opts.some(o=>o[0]===cur)?'':'<option value="'+E(cur)+'" selected>'+E(stage)+'</option>')+opts.map(o=>'<option value="'+o[0]+'"'+(o[0]===cur?' selected':'')+'>'+E(o[1])+'</option>').join('')+'</select><div class="cr-btns">'+
      (t==='prospect'?'<button class="btn-sm btn-gold" data-cr="tolead">Move To Leads</button>':'<button class="btn-sm btn-gold" data-cr="tovenue">Transfer To Our Venues</button>'+(r.stage==='signed'||r.stage==='active'?'':'<button class="btn-sm" data-cr="toprospect">Move Back To Prospects</button>'))+'</div>');
  }
  h+=block('Main Contact',fld(r,'contactName','Name')+fld(r,'email','Email','email')+fld(r,'phone','Phone','tel'));
  h+=block('Owner And Manager',[['owner','Owner'],['manager','Manager']].map(p=>'<div class="cr-two">'+fld(r,p[0],p[1])+fld(r,p[0]+'Phone',p[1]+' Phone','tel')+fld(r,p[0]+'Email',p[1]+' Email','email')+'</div>').join(''));
  const ppl=Array.isArray(r.people)?r.people.filter(p=>p&&(p.name||p.email||p.phone)):[];
  if(ppl.length)h+=block('More Contacts',ppl.map(p=>'<div class="cr-row"><span><b>'+E(p.name||p.email||p.phone)+'</b><small>'+E([p.role||p.title,p.email,p.phone].filter(Boolean).join(' \u00b7 '))+'</small></span></div>').join(''));
  h+=block('The Place',fld(r,'city','City')+fld(r,'address','Address')+fld(r,'hours','Hours','area')+fld(r,'website','Website')+fld(r,'instagram','Instagram')+fld(r,'facebook','Facebook'));
  if(t==='venue')h+=block('Categories','<label class="cr-row" style="cursor:pointer"><span><b>Family Friendly</b></span><input type="checkbox" data-crfam '+(window.hqVenueFamily&&window.hqVenueFamily(r)?'checked':'')+'></label>');
  if(t==='prospect'&&(r.evidence||r.pitch))h+=block('Why Them',fld(r,'evidence','What We Know','area')+fld(r,'pitch','The Pitch','area'));
  if(t==='lead'&&Array.isArray(r.interests)&&r.interests.length)h+=block('What They Want',r.interests.map(i=>'<div class="cr-row"><span><b>'+E(formatLeadInterest(i))+'</b></span></div>').join(''));
  if(t==='venue'){const pa=r.payAmounts||{};h+=block('What They Pay',['Karaoke','Bingo','Trivia','Events'].filter(k=>pa[k]).map(k=>'<div class="cr-row"><span><b>'+k+'</b></span><em>$'+E(String(pa[k]).replace(/^\$/,''))+'</em></div>').join('')||'<div class="cr-none">No rates saved.</div>');}
  h+=block('Full Record','<button class="btn-sm" data-cr="full">Open Every Field</button>');
  el.innerHTML=h+'</div></div>';
}

async function save(k,val){
  const r=rec();if(!r)return;val=val.trim();
  if(CUR.t==='prospect'){r[k]=val;await window.hqPfSave(r.id,k,val);return;}
  r[k]=val;
  if(CUR.t==='lead'){
    try{await db.collection('leads').doc(r.id).set({[k]:val,updatedAt:new Date().toISOString()},{merge:true});hqToast('Saved.');try{window.hqSyncProfile(r.name,{[k]:val},'lead');}catch(e){}}catch(e){hqToast('Not saved: '+e.message,true);}
  }else{persist('venues-list',venues,'venuesSave');hqToast('Saved.');try{window.hqSyncProfile(r.name,{[k]:val},'venue');}catch(e){}}
}
function show(sub){
  const area=/^crm/.test(sub)?'pipeline':'venues';
  const tab=document.querySelector('.tab[onclick*="\''+area+'\'"]');if(tab&&!document.getElementById('panel-'+area).classList.contains('active'))showTab(area,tab);
  document.querySelectorAll('#panel-'+area+' .subpanel').forEach(p=>p.classList.toggle('active',p.id==='sub-'+area+'-'+sub));
  document.querySelectorAll('#panel-'+area+' .subtab').forEach(p=>p.classList.toggle('active',area==='pipeline'?p.dataset.crmtab===sub:(p.getAttribute('onclick')||'').includes("'"+sub+"'")));
}
function draw(sub){B().start();if(sub==='crmpipe')pipeline();else dashboard();}
const active=()=>['crmpipe','crmdash'].find(s=>{const p=document.getElementById('sub-pipeline-'+s);return p&&p.classList.contains('active')&&p.offsetParent;});
window.crmShow=sub=>{show(sub);draw(sub);window.scrollTo(0,0);};
window.crmOpen=(t,id)=>openPop({t,id});
window.crmRefresh=()=>{if(isOpen()){document.getElementById('crmPage').dataset.rec='';if(document.activeElement)document.activeElement.blur();page();}const a=active();if(a)draw(a);};

document.addEventListener('click',async e=>{
  const b=e.target.closest&&e.target.closest('[data-cr]');if(!b)return;
  const a=b.dataset.cr;
  if(a==='contact'){if(e.target.closest('details'))return;openPop(who(ROWS[+b.dataset.i]));return;}
  if(a==='open'){e.preventDefault();e.stopPropagation();window.crmOpen(b.dataset.t,b.dataset.id);return;}
  if(a==='list'){openPop({t:'list',k:b.dataset.k});return;}
  if(a==='month'){MONTH=b.dataset.m;dashboard();return;}
  if(a==='close'){shut();window.crmRefresh();return;}
  if(a==='back'){CUR=TRAIL.pop();MOVED='';document.getElementById('crmPage').dataset.rec='';page();return;}
  if(a==='editev'){openEvModal(CUR.id);return;}
  const r=rec();
  if(!r)return;
  else if(a==='tolead'){MOVED='Moved to Venues \u203a Leads.';b.textContent='Sent To Leads';await window.hqProspectToLead(r.id,b);window.crmRefresh();}
  else if(a==='toprospect'){MOVED='Moved to Venues \u203a Prospects.';b.textContent='Sent To Prospects';await window.hqLeadToProspect(r.id,b);window.crmRefresh();}
  else if(a==='tovenue'){shut();transferLeadToVenue(r.id);}
  else if(a==='full'){shut();if(CUR.t==='venue')openVenueModal(r.id);else if(CUR.t==='lead')openLeadModal(r.id);else{B().S.open['pr_'+r.id]=true;window.PR.q=r.name;show('prospects');renderProspects(1);}}
},true);
pop.addEventListener('mousedown',e=>{if(e.target===pop){shut();window.crmRefresh();}});
document.addEventListener('input',e=>{if(e.target.id==='crmQ'){Q=e.target.value;pipeline();}});
document.addEventListener('change',async e=>{
  const x=e.target;
  if(x.id==='crmMonth'||x.id==='crmYear'){MONTH=document.getElementById('crmYear').value+'-'+document.getElementById('crmMonth').value;dashboard();}
  else if(x.id==='crmStage'){const r=rec();if(!r)return;if(CUR.t==='lead')setLeadStage(r.id,x.value);else{r.stage=x.value;try{await B().col('agent_venues').doc(r.id).update({stage:x.value,goneCold:false});hqToast('Saved.');}catch(er){hqToast('Not saved: '+er.message,true);}}x.blur();window.crmRefresh();}
  else if(x.dataset&&x.dataset.crf&&x.closest('#crmPage'))save(x.dataset.crf,x.value);
  else if(x.dataset&&x.dataset.crfam!==undefined&&x.closest('#crmPage')){const r=rec();if(!r)return;r.familyFriendly=x.checked;persist('venues-list',venues,'venuesSave');await window.hqSetFamily(r,x.checked);hqToast('Saved.');}
});
/* keep the open view current as records load or change */
let sig='';
setInterval(()=>{const a=active(),o=isOpen();if((!a&&!o)||!B())return;const s=a+o+JSON.stringify([B().S.venues,allLeads(),events(),B().S.cfg.outreach&&B().S.cfg.outreach.touches,o&&CUR&&CUR.id?rec():0]).length;if(s!==sig){sig=s;if(a)draw(a);if(o)page();}},1500);

const css=document.createElement('style');
css.textContent='#crmPop{position:fixed;inset:0;z-index:199;background:rgba(0,0,0,.85);display:none;overflow:auto;padding:12px}#crmPop.on{display:block}.cr-box{background:var(--bg,#0b0a09);border:1px solid var(--gold);border-radius:12px;padding:1rem;min-height:40vh}'+
'.cr-click{cursor:pointer}.cr-click:hover{background:rgba(201,169,110,.1)}button.cr-tile{text-align:left;font:inherit;color:var(--text)}.cr-body{white-space:pre-wrap}'+
'.cr-top{display:flex;gap:.7rem;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:.9rem}.cr-top .form-input{width:auto;max-width:100%}'+
'.cr-picks{display:flex;gap:.5rem;flex-wrap:wrap}.cr-bar{min-width:0}.cr-year{gap:2px}.cr-year .cr-bars{gap:1px}.cr-year .cr-bars i,.cr-year .cr-bars u{flex:0 1 14px;min-width:0}.cr-year small{font-size:.6rem}'+
'.cr-board{display:flex;gap:.7rem;overflow-x:auto;padding-bottom:.6rem;align-items:flex-start;-webkit-overflow-scrolling:touch}.cr-col{flex:1 0 210px;border:1px solid var(--border);border-radius:10px;padding:.55rem;background:var(--surface)}'+
'.cr-h{display:flex;justify-content:space-between;color:var(--gold);font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;margin-bottom:.5rem}.cr-h i{font-style:normal;color:var(--text3)}'+
'.cr-card{display:block;width:100%;text-align:left;background:var(--bg,#0b0a09);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:.6rem .7rem;margin-bottom:.45rem;cursor:pointer;font:inherit}.cr-card:hover{border-color:var(--gold)}.cr-card.due{border-left:3px solid var(--gold)}.cr-card b{display:block;font-weight:600}.cr-card span{display:block;font-size:.74rem;color:var(--text3)}.cr-card em{display:block;font-style:normal;font-size:.74rem;color:var(--gold);margin-top:.25rem}'+
'.cr-aside{margin-top:.9rem}.cr-aside summary{cursor:pointer;color:var(--gold)}.cr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:.5rem;margin-top:.6rem}'+
'.cr-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:.6rem;margin-bottom:.8rem}.cr-tile{border:1px solid var(--border);border-radius:10px;padding:.7rem .8rem;background:var(--surface)}.cr-tile b{display:block;font-size:1.35rem;color:var(--gold);font-weight:600}.cr-tile span{font-size:.68rem;letter-spacing:.12em;text-transform:uppercase;color:var(--text3)}'+
'.cr-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:.8rem;align-items:start}'+
'.cr-block{border:1px solid var(--border);border-radius:10px;background:var(--surface);padding:.85rem 1rem;margin-bottom:.8rem;min-width:0}.cr-block h5{margin:0 0 .65rem;color:var(--gold);font-weight:600;font-size:.74rem;letter-spacing:.16em;text-transform:uppercase}'+
'.cr-special{border-color:var(--gold)}.cr-special textarea{min-height:90px}'+
'.cr-row{display:flex;gap:.6rem;justify-content:space-between;align-items:flex-start;width:100%;padding:.45rem 0;border:0;border-top:1px solid var(--border);background:none;color:var(--text);font:inherit;text-align:left}button.cr-row{cursor:pointer}.cr-row b{display:block;font-weight:600;font-size:.88rem}.cr-row small{display:block;color:var(--text3);font-size:.75rem}.cr-row em{font-style:normal;color:var(--gold);font-size:.75rem;text-align:right}'+
'.cr-log{max-height:420px;overflow:auto}.cr-body{white-space:pre-wrap;font-size:.8rem;margin-top:.3rem}.cr-none{color:var(--text3);font-size:.82rem;padding:.4rem 0}'+
'.cr-chart{display:flex;gap:.6rem;align-items:flex-end}.cr-bar{flex:1;text-align:center}.cr-bars{height:140px;display:flex;gap:4px;align-items:flex-end;justify-content:center}.cr-bars i[style="height:0%"],.cr-bars u[style="height:0%"]{visibility:hidden}.cr-find{display:flex;gap:.5rem;align-items:center;color:var(--gold);font-size:.72rem;letter-spacing:.14em;text-transform:uppercase}.cr-bars i,.cr-key i{width:14px;border:1px solid var(--gold);box-sizing:border-box}.cr-bars u,.cr-key u{width:14px;background:var(--gold)}.cr-bar span{color:var(--text,#f3ede1);display:block;font-size:.72rem;margin-top:.3rem}.cr-bar small{color:var(--text3);font-size:.7rem}.cr-key{display:flex;gap:.4rem;align-items:center;font-size:.72rem;color:var(--text3);margin-top:.6rem}.cr-key i,.cr-key u{height:12px;text-decoration:none;display:inline-block}'+
'.cr-hero{display:flex;gap:1rem;justify-content:space-between;flex-wrap:wrap;border:1px solid var(--gold);border-radius:12px;padding:1rem 1.2rem;margin-bottom:.8rem;background:var(--surface)}.cr-hero h3{color:var(--text,#f3ede1);margin:.2rem 0;font-size:1.8rem;font-weight:600}.cr-hero small{color:var(--gold);letter-spacing:.14em;text-transform:uppercase;font-size:.7rem}.cr-hero span{color:var(--text3)}.cr-hero .cr-tiles{margin:0;flex:1;max-width:560px;min-width:min(100%,300px)}.cr-hero .cr-tile b{font-size:1.05rem}'+
'.cr-page{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:.8rem;align-items:start}@media(max-width:900px){.cr-page{grid-template-columns:minmax(0,1fr)}}'+
'.cr-f{display:block;font-size:.68rem;color:var(--text3);margin-bottom:.5rem}.cr-f .form-input,.cr-f .form-textarea{width:100%;box-sizing:border-box;margin-top:2px}.cr-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0 .6rem}.cr-btns{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.7rem}#crmStage{width:100%}';
document.head.appendChild(css);
})();
