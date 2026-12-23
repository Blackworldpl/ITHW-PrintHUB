'use strict';
// Shared state, small helpers, saving (local or shared folder) and dialogs.
const $=id=>document.getElementById(id), call=window.__TAURI__.core.invoke;
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const btn=(a,t,c='',id='')=>`<button class="${c}" data-a="${a}" data-id="${esc(id)}">${t}</button>`;
const option=(v,t,s)=>`<option value="${esc(v)}" ${String(v)===String(s)?'selected':''}>${esc(t)}</option>`;
const input=(id,title,v='',type='text',extra='')=>`<label>${title}<input id="${id}" type="${type}" value="${esc(v)}" ${extra}></label>`;
const paths=['M5 8V3h14v5M5 18H2V8h20v10h-3M5 14h14v8H5zM17 11h2','M4 5l7 7-7 7m9 0h8','M3 3h10l9 9-10 10-9-9zM8 7v2','M3 4h18v6H3zM3 14h18v6H3z','M3 12a9 9 0 1 1 3 7M3 5v7h7m2-5v6l4 2','M4 7h16M4 17h16M8 4v6m8 4v6'];
const icon=(i,n=18)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`;
const pages=['Drukarki','Konsola ZPL','Etykiety','Szablony','Historia','Ustawienia','Serwis','Na żywo','Flota'];
paths.push('M14 6a5 5 0 0 0-6 6L2 18l4 4 6-6a5 5 0 0 0 6-6l-3 3-4-4z');
const fields=['print.tone_zpl','media.speed','ezpl.print_width','zpl.label_length','zpl.left_position','zpl.label_top','ezpl.tear_off','ezpl.print_method'],labels=['Zaczernienie (0–30)','Prędkość (1–18 cali/s)','Szerokość (pkt)','Długość (pkt)','Przesunięcie X (pkt)','Przesunięcie Y (pkt)','Odrywanie (pkt)','Metoda druku'];
const uid=()=>crypto.randomUUID(),now=()=>new Date().toISOString();
let db,page=0,selected=new Set(),last=new Map(),search='',filter='',group='',sort='name',reverse=false,anchor='',draft='~HS',results=[],busy=false,cancel=false,done=0,total=0,timer,undo=[],redo=[],preview=null,pt='',size='0',custom=[100,40],errors=false;
// Newest known state of a printer: from this tab, or from the automatic check of the whole list.
const health=new Map();
function stateOf(id){let best=health.get(id)||null;const r=last.get(id);if(r&&(!best||String(r.at||'')>String(best.at||'')))best=r;return best}
const printers=()=>db.printers,targets=()=>printers().filter(p=>selected.has(p.id)),printer=id=>printers().find(p=>p.id===id);
const text=p=>[p.name,p.ip,p.group,p.location,p.serial,p.inventoryModel,...(p.notes||[]).map(n=>n.text)].join(' ').toLowerCase();
const profile=()=>db.profiles.find(t=>t.id===pt);
const defaults={port:9100,connectTimeoutMs:2000,readTimeoutMs:3000,parallel:12};
// One tab can address the whole fleet; parallel connections are a setting (1–32).
const MAX_TARGETS=500,parallel=()=>Math.max(1,Math.min(32,+db.network.parallel||12));
function info(t){clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=t;timer=setTimeout(()=>$('toast').hidden=true,4800)}
function fail(e){if($('modal').open)$('err').textContent=String(e);else info(String(e));window.sounds?.play('blad')}
let build=0,version='',writes=Promise.resolve(),revision=0,dataPath='',shared=false;
// Every save rewrites desktop.json and its .bak, so history and print proofs keep only the newest entries.
const HISTORY_LIMIT=5000,PROOF_LIMIT=1000;
function trimLog(){if(db.history.length>HISTORY_LIMIT)db.history.length=HISTORY_LIMIT;if(db.printProofs.length>PROOF_LIMIT)db.printProofs.length=PROOF_LIMIT}
// Every save says which revision it builds on; in a shared folder a newer revision from another computer stops it.
function save(){if(active)persistTabs();const data=structuredClone(db);delete data.revision;const next=writes.then(async()=>{try{revision=await call('save',{data,base:revision})}catch(e){if(/^CONFLICT:/.test(e)){conflict(+String(e).slice(9));throw Error('Dane zmienił inny komputer. Wybierz, co zrobić.')}throw e}});writes=next.catch(()=>{});return next}
function conflict(remote){
 dialog('Dane zmieniły się na innym komputerze',`<p>Folder wspólny ma nowszą wersję danych (${remote}, Twoja: ${revision}). Ostatnia zmiana z tego komputera nie została zapisana.</p><p><b>Wczytaj</b> pobiera aktualne dane (Twoja ostatnia zmiana przepada). <b>Nadpisz</b> zapisuje Twoją wersję w miejsce tamtej.</p><div class="row">${btn('forceSave','Nadpisz moją wersją','danger',remote)}</div>`,reloadData,'Wczytaj aktualne dane')
}
function normalize(d){
 d.network={...defaults,...d.network};d.labelOptions={...labelDefaults,...d.labelOptions};d.service={wearLimitKm:25,...d.service};
 d.alerts={...alertDefaults,...(d.alerts&&typeof d.alerts==='object'?d.alerts:{})};d.schedule={...scheduleDefaults,...(d.schedule&&typeof d.schedule==='object'?d.schedule:{})};
 d.firmwareTargets=d.firmwareTargets&&typeof d.firmwareTargets==='object'?d.firmwareTargets:{};d.fileDrive=d.fileDrive==='R'?'R':'E';
 if(typeof d.dark!=='boolean')d.dark=true;d.wear=d.wear&&typeof d.wear==='object'&&!Array.isArray(d.wear)?d.wear:{};d.scheduleRuns=Array.isArray(d.scheduleRuns)?d.scheduleRuns:[];
 d.maps=Array.isArray(d.maps)?d.maps:[];d.opTemplates=Array.isArray(d.opTemplates)?d.opTemplates:[];
 d.baselines=d.baselines&&typeof d.baselines==='object'&&!Array.isArray(d.baselines)?d.baselines:{};d.drift={hours:0,last:0,...(d.drift&&typeof d.drift==='object'?d.drift:{})};if(!DRIFT_HOURS.includes(d.drift.hours))d.drift.hours=0;return d
}
async function reloadData(){
 if(busy)throw Error('Poczekaj na zakończenie operacji.');
 await writes;const r=await call('load');db=normalize(r.data);trimLog();revision=r.revision||0;setSlots(parallel());
 for(const t of tabs)t.selected=new Set([...t.selected].filter(id=>printer(id)));
 selected=active.selected;render();info('Wczytano aktualne dane')
}
// In a shared folder another computer may save at any time; idle copies follow it.
async function followRemote(){
 if(!shared||busy||locked.size||$('modal').open)return;
 const r=await call('revision').catch(()=>null);
 if(typeof r==='number'&&r>revision){await reloadData().catch(e=>console.warn(e))}
}
function dialog(title,body,act,ok='Zapisz',danger=false){
 const el=$('modal');el.classList.remove('room','picker');el.innerHTML=`<form class="stack"><div class="split"><h2>${esc(title)}</h2>${btn('close','✕','flat')}</div>${body}<p class="danger" id="err"></p><div class="end"><button type="button" data-a="close">Anuluj</button><button type="submit" class="${danger?'danger':'primary'}">${ok}</button></div></form>`;
 el.querySelector('.flat').type='button'; if(!el.open)el.showModal();el.scrollTop=0;
 el.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.submitter;if(b)b.disabled=true;try{const result=await act();if(result!==false)el.close()}catch(err){fail(err)}finally{if(b)b.disabled=false}};
}
function empty(i,h,p,actions=''){return `<div class="empty panel">${icon(i,34)}<h2>${h}</h2><p>${p}</p><div class="row">${actions}</div></div>`}
function choose(ids,history=true){
 let next=new Set([...ids].filter(id=>printer(id)));if(next.size>MAX_TARGETS)throw Error('Wybierz maksymalnie '+MAX_TARGETS+' urządzeń.');
 if(history){undo.push([...selected]);undo=undo.slice(-25);redo=[]}
 if(next.size!==selected.size||[...next].some(id=>!selected.has(id)))invalidateWatch(active);
 selected=next;preview=null;autoName();save().catch(fail);if(page===0)rows();else render();bar()
}
function visible(){return printers().filter(p=>text(p).includes(search.trim().toLowerCase())&&(!group||group===p.group)&&(!filter||(filter==='selected'?selected.has(p.id):filter==='fav'?p.favorite:filter==='none'?!!!stateOf(p.id):!!stateOf(p.id)&&attention(stateOf(p.id))===(filter==='bad')))).sort((a,b)=>(reverse?-1:1)*String(a[sort]||'').localeCompare(String(b[sort]||''),'pl',{numeric:true}))}
function rows(){
 if(!$('rows'))return;
 const list=visible();
 const hidden=selected.size-list.filter(p=>selected.has(p.id)).length;
 $('hiddenTargets').innerHTML=hidden?btn('reveal','Pokaż wybrane · '+hidden+' poza filtrem','flat'):'';$('all').checked=!!list.length&&list.every(p=>selected.has(p.id));$('all').indeterminate=!$('all').checked&&list.some(p=>selected.has(p.id));
 $('rows').innerHTML=list.map(p=>{let r=stateOf(p.id);return `<tr class="${selected.has(p.id)?'chosen':''}" data-row="${esc(p.id)}"><td class="pick"><input aria-label="Zaznacz drukarkę" type="checkbox" ${selected.has(p.id)?'checked':''}></td><td>${btn('device',esc(p.name||p.ip),'flat deviceName',p.id)}<p>${esc(p.group||'Bez grupy')}</p></td><td class="ip">${esc(p.ip)}</td><td class="optional">${esc(r?.model||p.inventoryModel||'—')}<p>${esc(p.serial)}</p></td><td>${checking.has(p.id)?'<span class="badge busy">Sprawdzanie…</span>':`<span class="badge ${r?attention(r)?'bad':'ok':''}" title="${esc(r?(r.ok?'':friendly(r.detail,p)+' · ')+'sprawdzono '+ago(r.at):'Jeszcze nie sprawdzona')}">${esc(r?stateText(r):'Nie sprawdzono')}</span>`}</td><td class="rowActs">${btn('fav',p.favorite?'★':'☆','flat star',p.id)} ${btn('qStatus','Sprawdź','flat',p.id)} ${btn('editDevice','Edytuj','flat',p.id)}</td></tr>`}).join('')||'<tr><td colspan="6">Brak pasujących urządzeń.</td></tr>';
}
function fleet(){
 if(!printers().length)return empty(0,'Dodaj pierwszą drukarkę','Wpisz adres IP lub nazwę hosta. Możesz też wczytać ewidencję CSV.',btn('import','Import CSV')+btn('add','+ Dodaj drukarkę','primary'));
 const good=printers().filter(p=>!!stateOf(p.id)&&!attention(stateOf(p.id))).length,bad=printers().filter(p=>attention(stateOf(p.id))).length;
 return `<div class="cards">${[['','Wszystkie',printers().length],['ok','Gotowe',good],['bad','Problem',bad],['none','Nie sprawdzono',printers().length-good-bad]].map(([k,t,n])=>btn('filter',`<p>${t}</p><b>${n}</b>`,'card',k)).join('')}</div>
 <div class="tools"><input type="search" id="query" placeholder="Szukaj nazwy, IP, modelu lub SN     Ctrl+F" value="${esc(search)}"><select id="group">${option('','Wszystkie grupy',group)}${[...new Set(printers().map(p=>p.group).filter(Boolean))].sort().map(g=>option(g,g,group)).join('')}</select><select id="filter">${['','selected','fav','ok','bad','none'].map((k,i)=>option(k,['Cała lista','Zaznaczone','Ulubione','Gotowe','Z problemem','Nie sprawdzone'][i],filter)).join('')}</select>${btn('sets','Zestawy')+btn('paste','Wklej listę')}</div>
 <div id="hiddenTargets"></div><div class="table"><table><thead><tr><th><input type="checkbox" id="all" aria-label="Wybierz widoczne"></th>${[['name','Drukarka'],['ip','Adres'],['inventoryModel','Model / SN']].map(([k,t],i)=>`<th class="${i===2?'optional':''}">${btn('sort',t+(sort===k?(reverse?' ↓':' ↑'):''),'flat',k)}</th>`).join('')}<th>Stan drukarki</th><th></th></tr></thead><tbody id="rows"></tbody></table></div>`
}
const operations={diagnose:'Diagnostyka serwisowa',format:'Sprawdź format',feed:'Wysuń etykietę',printConfig:'Drukuj konfigurację',printNetwork:'Drukuj raport sieci',sensor:'Profil czujnika ZT',identify:'Identyfikacja',files:'Lista plików',upload:'Wgranie pliku',erase:'Usunięcie pliku',status:'Status ~HS',read:'Odczyt ustawień',calibrate:'Kalibracja',label:'Etykieta testowa',preview:'Porównanie',apply:'Wdrożenie',console:'Konsola',rename:'Nazwy z ewidencji',clock:'Ustaw zegar',restart:'Restart',media:'Ustawienie nośnika',print:'Druk z CSV'};
function bar(){
 tabStrip();
 if(active?.job)({done,total,cancel}=active.job);
 $('bar').innerHTML=busy?`<b>Praca w toku · ${done} / ${total}</b><progress value="${done}" max="${total}"></progress>${btn('cancel',cancel?'Zatrzymywanie…':'Anuluj','push')}`:`${selected.size?btn('targets','Zaznaczone · '+selected.size,'')+btn('clear','Odznacz','flat'):page===0?'<span class="hint">Kliknij drukarkę, żeby ją otworzyć. Zaznacz kilka, żeby zrobić coś na wszystkich naraz.</span>':btn('targets','Wybierz drukarki  ·  Ctrl+K','')}<div class="push row">${results.length?btn('results','Wyniki · '+results.length):''}${page===0&&selected.size?btn('more','Więcej')+btn('asNetwork','Drukuj dane sieciowe')+btn('status','Sprawdź','primary'):''}</div>`
}
function logs(items){
 return items.map(r=>`<div class="log"><div class="split"><strong>${esc(r.name||r.ip)} <span class="muted ip">${esc(r.ip)}</span></strong><span class="badge ${attention(r)?'bad':'ok'}">${esc(r.status)}</span></div><p>${esc(r.action)} · ${esc(r.at?new Date(r.at).toLocaleString('pl-PL'):'')}</p><pre>${esc(r.detail)}${r.response?'\n'+esc(r.response):''}${r.values?'\n'+esc(Object.entries(r.values).map(([k,v])=>k+' = '+v).join('  ·  ')):''}</pre>${r.op==='diagnose'?btn('report','Raport serwisowy','flat',r.key):r.values&&r.model?btn('capture','Utwórz szablon','flat',r.key):''}</div>`).join('')
}
