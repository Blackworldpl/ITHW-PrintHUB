'use strict';
// All settings of one printer: browse by group or search, edit single values and save them with a read-back.
// The shared admin password of the printers' web pages is kept by the program (encrypted for this Windows
// account). This file can only say whether one is saved, replace it or delete it, and never sees its value.
const vx={p:null,names:[],secret:new Set(),vals:{},edits:{},open:new Set(),q:'',loading:'',msg:null,model:'',serial:'',run:0,timer:0};
let adminPw=false;
call('admin_password_status').then(v=>{adminPw=!!v}).catch(()=>{});
const VX_BATCH=60,VX_SHOW=150;
const vxNet=k=>/^(internal_wired\.|wlan\.|ip\.(?!https?\.))/.test(k);
const vxRun=(op,extra={})=>execute({op,printer:vx.p,network:{...db.network},...extra});
const vxOn=()=>$('modal').open&&$('modal').dataset.vars==='1';
const vxCount=()=>Object.keys(vx.edits).filter(k=>vx.edits[k]!==''||!vx.secret.has(k)).length;

function vxRows(keys){
 return `<table><thead><tr><th>Ustawienie</th><th>Wartość</th><th></th></tr></thead><tbody>${keys.map(k=>{
  const sec=vx.secret.has(k),v=vx.vals[k],ed=k in vx.edits,val=ed?vx.edits[k]:sec?'':(v??'');
  return `<tr class="${ed?'diffRow':''}"><td><code>${esc(k)}</code>${vxNet(k)?' <span class="badge" title="Zmiana może odciąć drukarkę od sieci">sieć</span>':''}${sec?' <span class="badge" title="Wartość jest ukryta w programie">ukryte</span>':''}</td><td>${v===undefined&&!ed?'<span class="muted">…</span>':`<input class="vxIn" data-vk="${esc(k)}" value="${esc(val)}" placeholder="${sec?'wpisz nowe, aby zmienić':''}" maxlength="255" autocomplete="off" spellcheck="false">`}</td><td class="muted">${v==='?'?'brak w tej drukarce':''}</td></tr>`}).join('')}</tbody></table>`
}
function vxListHtml(){
 if(vx.loading&&!vx.names.length)return `<p class="muted">${esc(vx.loading)}</p>`;
 if(!vx.names.length)return '';
 const q=vx.q.trim().toLowerCase();
 if(q){
  const hit=vx.names.filter(k=>k.includes(q));
  const shown=hit.slice(0,VX_SHOW);
  return `<p class="muted">Pasuje ${hit.length} z ${vx.names.length}${hit.length>VX_SHOW?' (pokazano '+VX_SHOW+', zawęź szukanie)':''}.</p>${shown.length?`<div class="table vxTable">${vxRows(shown)}</div>`:''}`
 }
 const groups=new Map();
 for(const k of vx.names){const g=k.split('.')[0];if(!groups.has(g))groups.set(g,[]);groups.get(g).push(k)}
 return [...groups].map(([g,keys])=>`<details data-vg="${esc(g)}" ${vx.open.has(g)?'open':''}><summary><b>${esc(g)}</b> <span class="muted">· ${keys.length}</span>${keys.some(k=>k in vx.edits)?' <span class="badge bad">zmienione</span>':''}</summary>${vx.open.has(g)?`<div class="table vxTable">${vxRows(keys)}</div>`:''}</details>`).join('')
}
function vxBar(){
 const n=vxCount();
 return `<div class="split vxBar"><span id="vxStatus" class="muted">${esc(vx.loading)}</span><div class="row"><span id="vxCount" class="${n?'':'muted'}">${n?'Zmienione: '+n:'Brak zmian'}</span>${btn('vxSave','Zapisz zmiany…','primary')}</div></div>`
}
function vxShow(){
 const p=vx.p,m=vx.msg;
 dialog('Wszystkie ustawienia',`<div class="stack vxWin">
  <p>${esc(vx.model||'Drukarka')}${vx.serial?' · SN '+esc(vx.serial):''} · ${p.usb?'USB':esc(p.ip||'')}</p>
  ${m?`<div class="cardMsg ${m.bad?'badMsg':'good'}"><b>${esc(m.text)}</b>${m.rows?`<pre>${esc(m.rows)}</pre>`:''}</div>`:''}
  <div class="row"><input id="vxQ" type="search" placeholder="Szukaj ustawienia (np. tone, wlan, media)…" value="${esc(vx.q)}" autocomplete="off" aria-label="Szukaj ustawienia">${btn('vxLoadAll','Wczytaj wszystkie wartości','flat')}${btn('vxDownload','Zapisz do pliku TXT','flat')}</div>
  ${adminPw?`<div class="row"><span class="muted">Hasło administratora WWW:</span>${btn('vxAdminCheck','Sprawdź','flat')}${btn('vxAdminSet','Ustaw zapisane hasło','flat')}</div>`:''}
  <div id="vxList" class="stack">${vxListHtml()}</div>${vxBar()}</div>`,()=>{},'Zamknij');
 const el=$('modal');el.dataset.vars='1';el.classList.add('room');
 for(const b of el.querySelectorAll('form [data-a]'))b.type='button';
 el.addEventListener('close',()=>{if(!el.open){delete el.dataset.vars;vx.run++}},{once:true})
}
function vxList(){if(vxOn()&&$('vxList'))$('vxList').innerHTML=vxListHtml();if(vxOn()&&$('vxStatus'))$('vxStatus').textContent=vx.loading}

async function varsOpen(p){
 if(!p)throw Error('Nie wybrano drukarki.');
 Object.assign(vx,{p:{...p},names:[],secret:new Set(),vals:{},edits:{},open:new Set(),q:'',loading:'Wczytywanie listy ustawień…',msg:null,model:'',serial:''});
 const run=++vx.run;vxShow();
 try{
  const r=await vxRun('varnames');
  if(run!==vx.run)return;
  vx.names=r.names;vx.secret=new Set(r.secret);vx.model=r.model;vx.serial=r.serial;vx.loading='';
  vx.p.serial=vx.p.serial||r.serial
 }catch(e){vx.loading='';vx.msg={bad:true,text:friendly(e,p)}}
 if(run===vx.run)vxShow()
}
async function vxLoad(keys){
 const run=vx.run,need=keys.filter(k=>!(k in vx.vals));
 for(let i=0;i<need.length&&vxOn()&&run===vx.run;i+=VX_BATCH){
  vx.loading=`Wczytywanie ${Math.min(i+VX_BATCH,need.length)} z ${need.length}…`;vxList();
  try{const r=await vxRun('varget',{keys:need.slice(i,i+VX_BATCH)});Object.assign(vx.vals,r.values)}
  catch(e){vx.loading='';vx.msg={bad:true,text:friendly(e,vx.p)};if(vxOn())vxShow();return}
 }
 vx.loading='';vxList()
}
const vxVisible=()=>{const q=vx.q.trim().toLowerCase();return q?vx.names.filter(k=>k.includes(q)).slice(0,VX_SHOW):vx.names.filter(k=>vx.open.has(k.split('.')[0]))};

document.addEventListener('toggle',e=>{
 const d=e.target,g=d?.dataset?.vg;if(g===undefined||!vxOn())return;
 // Re-rendering the list creates fresh <details open> elements that fire this event again: act only on a real change.
 if(d.open){if(vx.open.has(g))return;vx.open.add(g);vxList();vxLoad(vx.names.filter(k=>k.split('.')[0]===g)).catch(fail)}else vx.open.delete(g)
},true);
document.addEventListener('input',e=>{
 const t=e.target;if(!vxOn())return;
 if(t.id==='vxQ'){vx.q=t.value;vxList();clearTimeout(vx.timer);vx.timer=setTimeout(()=>{if(vx.q.trim())vxLoad(vxVisible()).catch(fail)},350);return}
 if(t.classList?.contains('vxIn')){
  const k=t.dataset.vk,orig=vx.secret.has(k)?'':vx.vals[k]??'';
  if(t.value===orig)delete vx.edits[k];else vx.edits[k]=t.value;
  const n=vxCount();$('vxCount').textContent=n?'Zmienione: '+n:'Brak zmian';$('vxCount').className=n?'':'muted';
  t.closest('tr')?.classList.toggle('diffRow',k in vx.edits)
 }
});

function vxSave(){
 const changes=Object.entries(vx.edits).filter(([k,v])=>v!==''||!vx.secret.has(k)).map(([k,v])=>({k,v}));
 if(!changes.length)throw Error('Nie ma zmian do zapisania.');
 const net=changes.some(c=>vxNet(c.k));
 dialog('Zapisać zmiany w drukarce?',`<p>${esc(vx.model)} · SN ${esc(vx.serial||'—')} · ${vx.p.usb?'USB':esc(vx.p.ip||'')}</p>
  <div class="table"><table><thead><tr><th>Ustawienie</th><th>Było</th><th>Będzie</th></tr></thead><tbody>${changes.map(c=>`<tr><td><code>${esc(c.k)}</code></td><td>${vx.secret.has(c.k)?'ukryte':esc(vx.vals[c.k]??'')}</td><td>${vx.secret.has(c.k)?'ukryte':esc(c.v)}</td></tr>`).join('')}</tbody></table></div>
  ${net?'<p class="danger">Zmieniasz ustawienia sieci. Zły adres lub hasło Wi-Fi mogą odciąć drukarkę od sieci, a wtedy pomoże tylko USB albo reset sieci.</p><label class="check"><input type="checkbox" id="vxNet"> Rozumiem, zmieniam sieć</label>':''}
  <p class="muted">Każde ustawienie zostanie odczytane z drukarki po zapisie. Niektóre zmiany wchodzą w życie dopiero po restarcie.</p>`,async()=>{
  if(net&&!$('vxNet').checked)throw Error('Zaznacz, że rozumiesz zmianę ustawień sieci.');
  const rows=[];let accepted=true;
  for(let i=0;i<changes.length;i+=30){
   const r=await guarded(()=>vxRun('varset',{vars:changes.slice(i,i+30),confirmNetwork:net}));
   for(const c of r.checks||[]){
    rows.push((c.ok===false?'✗ ':c.ok===null?'… ':'✓ ')+c.key+(c.ok===false?' (drukarka zgłasza: '+c.got+')':c.ok===null?' (wysłano, nie do odczytu)':''));
    if(c.ok===false)accepted=false;
    else{delete vx.edits[c.key];if(!vx.secret.has(c.key))vx.vals[c.key]=c.got}
   }
  }
  logSetup(vx.p,accepted?'Sukces':'Wymaga uwagi',`Ustawienia drukarki: ${changes.length} zmian (${changes.map(c=>c.k).join(', ').slice(0,200)})`);
  save().catch(fail);sounds.play(accepted?'sukces':'uwaga');
  vx.msg={bad:!accepted,text:accepted?'Drukarka przyjęła wszystkie zmiany.':'Część zmian nie została przyjęta.',rows:rows.join('\n')};
  vxShow();return false
 },'Zapisz zmiany');
}
async function vxAdmin(mode){
 const r=await guardedModal(()=>vxRun('adminpw',{mode}));
 const t={match:'Hasło zgodne z zapisanym.',different:'Na tej drukarce jest inne hasło niż zapisane.',empty:'Hasło na drukarce jest puste.',unsupported:'Ta drukarka nie ma hasła WWW.'}[r.admin]||r.detail;
 vx.msg={bad:r.admin!=='match',text:mode==='set'?(r.accepted?'Ustawiono zapisane hasło administratora.':'Drukarka nie przyjęła hasła.'):t};
 vxShow()
}
// Modal-independent guard: the editor lives in the modal, so a plain call is enough.
const guardedModal=fn=>guarded(fn);
function vxDownload(){
 const keys=vx.names.filter(k=>k in vx.vals&&!vx.secret.has(k));
 if(!keys.length)throw Error('Najpierw wczytaj wartości (przycisk „Wczytaj wszystkie wartości”).');
 download(`PrintHUB-ustawienia-pelne-${(vx.model||'drukarka').replace(/[^\w-]+/g,'_')}-${new Date().toISOString().slice(0,10)}.txt`,keys.map(k=>`${k}\t${vx.vals[k]}`).join('\r\n')+'\r\n')
}
function adminPwPanel(){
 return `<div class="panel stack"><div class="split"><div><h2>Hasło administratora drukarek</h2><p class="muted">Jedno hasło do stron WWW drukarek (ustawienie ip.http.admin_password). Zapisane tylko na tym komputerze, zaszyfrowane kontem Windows. Nie trafia do ewidencji, wspólnego folderu, historii ani raportów, a program nigdy go nie pokazuje.</p></div><span class="badge ${adminPw?'ok':''}">${adminPw?'zapisane':'brak'}</span></div>
 <div class="row"><input id="adminPw" type="password" autocomplete="new-password" maxlength="25" placeholder="${adminPw?'Nowe hasło (zastąpi zapisane)':'Hasło administratora (do 25 znaków)'}">${btn('adminPwSave','Zapisz hasło','primary')}${adminPw?btn('adminPwClear','Usuń zapisane hasło'):''}</div>
 <p class="muted">PrintHUB nie potrzebuje tego hasła, żeby czytać i zmieniać ustawienia: port 9100 i USB nie mają logowania. Hasło służy do ustawienia go na drukarkach i sprawdzenia, na których jest inne. Według dokumentacji Zebry drukarka oddaje je w odpowiedzi na zwykłe zapytanie na porcie 9100, więc nie chroni przed ludźmi w sieci drukarek.</p></div>`
}
async function adminPwSave(){
 const el=$('adminPw'),v=el?.value||'';
 if(!v)throw Error('Wpisz hasło.');
 await call('admin_password_set',{password:v});
 el.value='';adminPw=true;render();info('Hasło zapisane na tym komputerze (zaszyfrowane).')
}
async function adminPwClear(){
 await call('admin_password_clear');adminPw=false;render();info('Zapisane hasło usunięte z tego komputera.')
}
