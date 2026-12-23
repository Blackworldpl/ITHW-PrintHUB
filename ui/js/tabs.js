'use strict';
// Start-up, connection tabs, the receiver picker and the single-device window.
async function start(){
 try{window.splash?.step('Wczytywanie ewidencji…',30);const r=await call('load');window.splash?.step('Ewidencja: '+((r.data&&r.data.printers||[]).length)+' drukarek',70);db=normalize(r.data);revision=r.revision||0;dataPath=r.path||'';shared=!!r.shared;setSlots(parallel());trimLog();setInterval(()=>{followRemote();scheduleTick()},30000);setTimeout(scheduleTick,5000);setTimeout(()=>autoCheck().catch(fail),2500);setTimeout(()=>autoUpdate(),20000);
 tabs=(db.workspaces||[]).map(t=>Object.assign(makeTab(t.name,t.ids),{auto:!!t.auto}));if(!tabs.length)tabs.push(makeTab('Karta 1'));
 switchTab(tabs[db.activeWorkspace]||tabs[0],false);build=await call('build_number').then(v=>Number.isFinite(+v)?+v:0).catch(()=>0);version=await call('app_version').then(v=>typeof v==='string'?v:'').catch(()=>'');$('ver').textContent=version?'v'+version:'';if(version)call('interface_update',{action:'status',digest:''}).then(status=>{
  if(status?.current&&$('ver')){
   $('ver').textContent='v'+version+' · UI '+status.current;
   $('ver').title='Wersja programu i numer interfejsu. Aktualizacje znajdziesz w ustawieniach.'
  }
 }).catch(()=>{});
 if(r.migrated)info('Skopiowano dane z '+r.source)}
 catch(e){$('title').textContent='Problem z danymi';$('content').innerHTML=empty(5,'Nie udało się otworzyć ewidencji',esc(e),btn('folder','Otwórz folder')+btn('relocateLocal','Użyj danych lokalnych'));window.splash?.skip()}
 finally{window.splash?.step('Gotowe',100);window.splash?.ready()}
}

let tabs=[],active,exclusive=false;
const locked=new Set(),waiting=[];
let slots=12,slotLimit=12;
// Applies a new connection limit without dropping calls already in flight.
function setSlots(n){slots+=n-slotLimit;slotLimit=n;while(slots>0&&waiting.length){slots--;waiting.shift()()}}
async function execute(request){
 if(slots)slots--;else await new Promise(resolve=>waiting.push(resolve));
 try{return await call('execute',{request})}finally{if(waiting.length)waiting.shift()();else slots++}
}
function makeTab(name,ids=[]){
 return {id:uid(),name,selected:new Set(ids.filter(id=>printer(id)).slice(0,MAX_TARGETS)),last:new Map(),page:0,search:'',filter:'',group:'',sort:'name',reverse:false,anchor:'',draft:'~HS',results:[],undo:[],redo:[],preview:null,pt:'',size:'0',custom:[100,40],errors:false,job:null}
}
function remember(){
 if(active)Object.assign(active,{page,selected,last,search,filter,group,sort,reverse,anchor,draft,results,undo,redo,preview,pt,size,custom,errors})
}
function persistTabs(){
 remember();db.workspaces=tabs.map(t=>({name:t.name,auto:!!t.auto,ids:[...t.selected]}));db.activeWorkspace=tabs.indexOf(active)
}
function switchTab(t,saveIt=true){
 if(!t)return;
 remember();active=t;
 ({page,selected,last,search,filter,group,sort,reverse,anchor,draft,results,undo,redo,preview,pt,size,custom,errors}=t);
 busy=!!t.job;render();$('content').scrollTop=0;
 if(saveIt)save().catch(fail)
}
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let lastTabId=null;
function tabStrip(){
 if(!active)return;
 const dock=$('dock');
 if(!$('tabs')){
  dock.innerHTML='<div id="tabs" role="tablist" aria-label="Karty drukarek"></div><button data-a="newTab" aria-label="Nowa karta" title="Nowa karta"><svg width="18" height="18" viewBox="0 0 18 18"><path d="M3 9h12M9 3v12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button><button data-a="tabOptions" title="Opcje aktywnej karty" aria-label="Opcje aktywnej karty"><svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor"><circle cx="4" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="14" cy="9" r="1.5"/></svg></button>';
  $('tabs').addEventListener('wheel',e=>{
   if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&$('tabs').scrollWidth>$('tabs').clientWidth){
    e.preventDefault();$('tabs').scrollLeft+=e.deltaY
   }
  },{passive:false});
  $('tabs').addEventListener('keydown',e=>{
   if(!e.target.matches('[role=tab]')||exclusive)return;
   const i=tabs.indexOf(active);
   const target={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
   if(target===undefined)return;
   e.preventDefault();switchTab(tabs[target]);$('tabs').querySelector('[aria-selected=true]').focus({preventScroll:true})
  });
 }
 const rail=$('tabs'),changed=active.id!==lastTabId;
 const current=new Map([...rail.children].map(node=>[node.dataset.key,node]));
 const prev=[...current.keys()].indexOf(lastTabId);
 for(const [id,node] of current)if(!tabs.some(t=>t.id===id))node.remove();
 for(const t of tabs){
  let node=current.get(t.id);
  if(!node){
   node=document.createElement('div');node.className='browserTab';node.dataset.key=t.id;
   node.innerHTML=`<button role="tab" data-a="switch" aria-controls="content">${icon(0,16)}<span></span><b></b></button><button data-a="closeTab"><svg width="14" height="14" viewBox="0 0 14 14"><path d="M3.5 3.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button><i></i>`;
   rail.append(node);
   if(lastTabId&&!reduced.matches)node.animate([{opacity:0,transform:'translateY(7px) scale(.93)'},{opacity:1,transform:'none'}],{duration:200,easing:'ease-out'})
  }
  const main=node.firstElementChild,close=main.nextElementSibling,on=t===active;
  node.classList.toggle('active',on);node.classList.toggle('working',!!t.job);
  main.dataset.id=close.dataset.id=t.id;main.tabIndex=on?0:-1;
  main.setAttribute('aria-selected',String(on));main.title=t.name+' · drukarki: '+t.selected.size;
  main.querySelector('span').textContent=t.name;
  main.querySelector('b').textContent=t.job?t.job.done+'/'+t.job.total:t.selected.size;
  close.hidden=tabs.length===1;close.disabled=!!t.job;close.title='Zamknij kartę '+t.name;close.setAttribute('aria-label',close.title);
  node.lastElementChild.style.transform='scaleX('+(t.job?t.job.done/t.job.total:0)+')'
 }
 if(changed){
  const on=rail.querySelector('.active');
  on.scrollIntoView({block:'nearest',inline:'nearest',behavior:reduced.matches?'instant':'smooth'});
  if(lastTabId&&!reduced.matches){
   const dx=prev<tabs.indexOf(active)?10:-10;
   $('content').getAnimations().forEach(a=>a.cancel());
   $('content').animate([{opacity:.55,transform:'translateX('+dx+'px)'},{opacity:1,transform:'none'}],{duration:175,easing:'cubic-bezier(.2,.8,.2,1)'})
  }
  lastTabId=active.id
 }
}
function confirmClose(t){
 if(!t||tabs.length<2)return;
 if(t.job)throw Error('Poczekaj na zakończenie zadania.');
 dialog('Zamknąć kartę „'+t.name+'”?','Usuniesz wybór, tekst konsoli i wyniki tej karty. Drukarki pozostaną w ewidencji.',async()=>{
  const idx=tabs.indexOf(t),node=$('tabs').children[idx];
  if(idx<0||t.job||tabs.length<2)return;
  if(node&&!reduced.matches){
   const anim=node.animate([{opacity:1,maxWidth:node.offsetWidth+'px'},{opacity:0,maxWidth:'0px',minWidth:'0px',transform:'translateY(6px)'}],{duration:155,easing:'ease-in',fill:'forwards'});
   await anim.finished.catch(()=>{})
  }
  stopWatch(t);tabs.splice(idx,1);
  if(t===active)switchTab(tabs[Math.min(idx,tabs.length-1)]);
  else {tabStrip();await save()}
 },'Zamknij kartę',true)
}
function uniqueName(base,tab){
 let name=base,n=2;
 while(tabs.some(t=>t!==tab&&t.name===name))name=base+' ('+(n++)+')';
 return name
}
function autoName(){
 if(!active.auto)return;
 const ps=targets(),first=ps[0];
 let base='Nowa karta';
 if(ps.length===1)base=first.name||first.ip;
 else if(ps.length){
  if(first.group&&ps.every(p=>p.group===first.group))base=first.group;
  else if(first.inventoryModel&&ps.every(p=>p.inventoryModel===first.inventoryModel))base=first.inventoryModel;
  else base='Różne drukarki'
 }
 active.name=uniqueName(base,active)
}
function tabForm(){
 dialog('Opcje karty',input('tabname','Nazwa własna',active.auto?'':active.name,'text','maxlength="48" placeholder="Automatycznie według wyboru"')+
 `<p>Pozostaw puste, aby użyć nazwy drukarki, grupy lub modelu.</p><div class="row">${btn('duplicateTab','Kopiuj wybór do nowej karty')+(tabs.length>1?btn('dropTab','Zamknij kartę','danger'):'')}</div>`,()=>{
 const n=$('tabname').value.trim();
 if(n&&tabs.some(t=>t!==active&&t.name===n))throw Error('Ta nazwa jest już używana.');
 active.auto=!n;if(n)active.name=n;else autoName();tabStrip();save().catch(fail)
 })
}
function picker(){
 if(!printers().length){page=0;render();return}
 const picked=new Set(selected),byId=new Map(printers().map(p=>[p.id,p]));
 const fold=s=>String(s||'').toLocaleLowerCase('pl').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ł','l');
 const ordered=[...printers()].sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)||(a.name||a.ip).localeCompare(b.name||b.ip,'pl',{numeric:true}));
 const index=new Map(ordered.map(p=>[p.id,fold(text(p))]));
 const opts=(k,label)=>option('',label,'')+[...new Set(ordered.map(p=>p[k]).filter(Boolean))].sort().map(v=>option(v,v)).join('');
 let shown=[],anchorId=null,onlyFav=false;
 dialog('Wybierz drukarki',`<div class="pickTools"><input id="pq" type="search" autocomplete="off" placeholder="Szukaj po nazwie, IP, SN lub modelu" aria-label="Szukaj drukarek"><button type="button" id="pfav" aria-pressed="false">☆ Ulubione</button>
 <select id="pgroup" aria-label="Grupa">${opts('group','Wszystkie grupy')}</select><select id="pmodel" aria-label="Model">${opts('inventoryModel','Wszystkie modele')}</select>
 <select id="pset" aria-label="Zestaw">${option('','Wszystkie zestawy','')+Object.keys(db.selectionSets).map(k=>option(k,k)).join('')}</select></div>
 <div class="pickGrid"><div><div class="pickHead"><b id="pmatches"></b><button type="button" class="flat" id="pall"></button></div><div id="plist"></div></div>
 <div><div class="pickHead"><b id="pcnt" aria-live="polite"></b><button type="button" class="flat" id="pclear">Wyczyść</button></div><div id="ptray"></div></div></div>
 <p class="pickHint">Shift + klik zaznacza zakres. Zmiana filtrów zachowuje wybór.</p>`,()=>{choose(picked)},'Zastosuj');
 const modal=$('modal');modal.classList.add('picker');
 function update(ids,add){
  const next=new Set(picked);
  for(const id of ids)add?next.add(id):next.delete(id);
  if(next.size>MAX_TARGETS){$('err').textContent='Po tej zmianie wybrano by '+next.size+' drukarek. Limit to '+MAX_TARGETS+'. Zawęź wyniki.';return false}
  picked.clear();next.forEach(id=>picked.add(id));$('err').textContent='';paint();return true
 }
 function paint(){
  const all=shown.length>0&&shown.every(p=>picked.has(p.id));
  $('pall').textContent=all?'Odznacz widoczne':'Zaznacz widoczne';$('pall').disabled=!shown.length;
  $('pmatches').textContent='Wyniki · '+shown.length;
  $('pcnt').textContent='Wybrane · '+picked.size+'/100';$('pclear').disabled=!picked.size;
  modal.querySelector('[type=submit]').textContent='Zastosuj ('+picked.size+')';
  for(const b of $('plist').children)if(b.dataset.pick)b.setAttribute('aria-pressed',String(picked.has(b.dataset.pick)));
  $('ptray').innerHTML=[...picked].map(id=>{
   const p=byId.get(id);
   return `<button type="button" data-remove="${esc(id)}" aria-label="Usuń z wyboru ${esc(p.name||p.ip)}"><span>${esc(p.name||p.ip)}<small>${esc(p.ip)}</small></span>×</button>`
  }).join('')||'<p>Wybierz drukarki z listy po lewej.</p>'
 }
 function filterList(){
  anchorId=null;$('err').textContent='';
  const q=fold($('pq').value).trim().split(/\s+/),g=$('pgroup').value,m=$('pmodel').value,k=$('pset').value;
  const set=k?new Set(db.selectionSets[k]):null;
  shown=ordered.filter(p=>(!onlyFav||p.favorite)&&(!g||g===p.group)&&(!m||m===p.inventoryModel)&&(!set||set.has(p.id))&&q.every(v=>index.get(p.id).includes(v)));
  $('plist').innerHTML=shown.map(p=>`<button type="button" data-pick="${esc(p.id)}"><i></i><span>${p.favorite?'★ ':''}${esc(p.name||p.ip)}<small>${esc([p.group,p.inventoryModel,p.serial].filter(Boolean).join(' · '))}</small></span><code>${esc(p.ip)}</code></button>`).join('')||'<p>Brak wyników. Zmień filtr lub wyszukiwaną frazę.</p>';
  $('plist').scrollTop=0;paint()
 }
 $('pq').oninput=filterList;
 $('pq').onkeydown=e=>{
  if(e.key==='ArrowDown'){e.preventDefault();$('plist').querySelector('button')?.focus()}
  if(e.key==='Enter'){e.preventDefault();if(shown.length===1&&update([shown[0].id],true))modal.querySelector('form').requestSubmit();else if(shown.length!==1)$('plist').querySelector('button')?.focus()}
 };
 for(const k of ['pgroup','pmodel','pset'])$(k).onchange=filterList;
 $('pfav').onclick=()=>{onlyFav=!onlyFav;$('pfav').setAttribute('aria-pressed',String(onlyFav));$('pfav').textContent=(onlyFav?'★':'☆')+' Ulubione';filterList()};
 $('plist').onclick=e=>{
  const b=e.target.closest('[data-pick]');if(!b)return;
  const id=b.dataset.pick,ids=shown.map(p=>p.id),i=ids.indexOf(anchorId),j=ids.indexOf(id);
  if(e.shiftKey&&i>=0)update(ids.slice(Math.min(i,j),Math.max(i,j)+1),true);
  else if(update([id],!picked.has(id)))anchorId=id
 };
 $('ptray').onclick=e=>{const b=e.target.closest('[data-remove]');if(b)update([b.dataset.remove],false)};
 $('pall').onclick=()=>update(shown.map(p=>p.id),!shown.every(p=>picked.has(p.id)));
 $('pclear').onclick=()=>{anchorId=null;update([...picked],false)};
 filterList();$('pq').focus()
}
function tabAction(a,id){
 if(a==='switch'){if(active.id===id)return true;switchTab(tabs.find(t=>t.id===id));return true}
 if(a==='newTab'){
 const t=makeTab(uniqueName('Nowa karta'));t.auto=true;tabs.push(t);switchTab(t);picker();return true
 }
 if(a==='tabOptions'){tabForm();return true}
 if(a==='duplicateTab'){
 const t=makeTab(active.name+' · '+(tabs.length+1),[...selected]);tabs.push(t);$('modal').close();switchTab(t);return true
 }
 if(a==='dropTab'||a==='closeTab'){confirmClose(a==='dropTab'?active:tabs.find(t=>t.id===id));return true}
 return false
}


let snapshot=null,net=null,report=null;
function room(title,body){
 dialog(title,body,()=>{},'Gotowe');$('modal').classList.add('room');
 for(const b of $('modal').querySelectorAll('[data-a]'))b.type='button'
}
let devFiles=null;
async function guarded(fn){
 if(exclusive)throw Error('Operacja w toku.');
 exclusive=true;const el=$('modal');const old=el.querySelector('form');old.inert=true;
 const block=e=>e.preventDefault();el.addEventListener('cancel',block);
 $('err').textContent='Przetwarzanie…';
 try{return await fn()}finally{exclusive=false;old.inert=false;el.removeEventListener('cancel',block);if($('err')?.textContent==='Przetwarzanie…')$('err').textContent=''}
}
async function single(a,id){
 if(!await waitFree([id]))throw Error('Trwa odczyt stanu drukarki. Spróbuj ponownie za chwilę.');
 const p=printer(id),request={printer:p,network:db.network};
 if(a==='openOne'||a==='applyHere'||a==='filesTab'){
 const t=makeTab(p.name||p.ip,[id]);t.page=a==='applyHere'?3:a==='filesTab'?8:1;tabs.push(t);$('modal').close();switchTab(t);return
 }
 if(a==='downloadReport')return download('PrintHUB-'+report.serial.replace(/[^a-z0-9_-]/gi,'_')+'-allcv.txt',report.report);
 if(a==='saveSource'){return template({...snapshot,values:selectedFields(),name:p.name})}
 if(a==='clone'){
 const values=selectedFields();
 const t=tabs.find(x=>x.id===$('dest').value);
 if(!t||t.job||!t.selected.size||t.selected.has(id))throw Error('Wybierz kartę z odbiorcami bez drukarki źródłowej.');
 if(!snapshot.code)throw Error('Nierozpoznany model źródłowy.');
 const key=uid();db.profiles.unshift({id:key,name:'Kopia parametrów · '+p.name+' · '+new Date().toLocaleString('pl-PL'),at:now(),model:snapshot.code,dpm:snapshot.dpm,values,version:1,source:p.ip,sourceSerial:snapshot.serial});
 await save();$('modal').close();switchTab(t);page=3;pt=key;preview=null;render();return run('preview')
 }
 if(a==='writeIP'){
 const desired={protocol:'permanent',addr:$('addr').value.trim(),netmask:$('netmask').value.trim(),gateway:$('gateway').value.trim()};
 if(net.iface!==$('iface').value)throw Error('Odczytaj ponownie wybrany interfejs.');
 if(printers().some(x=>x.id!==id&&x.ip===desired.addr))throw Error('Ten adres jest już w ewidencji.');
 const change={iface:net.iface,before:net,desired};
 dialog('Potwierdź zmianę sieci',`<p>${esc(p.name)} · SN ${esc(net.serial)} · ${esc(net.iface)}</p><pre>${esc(Object.keys(desired).map(k=>k+'   '+net.current[k]+' → '+desired[k]).join('\n'))}</pre><p>Potwierdź, że adres jest wolny w sieci. Zmiana może przerwać połączenie. Nie nastąpi automatyczny restart.</p>${input('typed','Wpisz ponownie nowy adres IP')}`,async()=>{
 if($('typed').value.trim()!==desired.addr)throw Error('Adresy nie są zgodne.');
 await guarded(async()=>{
 await call('validate_ip',{desired});
 db.pendingIPs??={};db.pendingIPs[id]=change;db.networkBackups??=[];db.networkBackups.unshift({...change,at:now(),id,oldIp:p.ip});await save();
 try{await execute({...request,...change,op:'set_ip'})}catch(e){device(id);throw Error('Nie potwierdzono operacji. '+e)}
 device(id);$('err').textContent='Wysłano konfigurację. Sprawdź adres po aktywacji zmian.'
 });return false
 },'Zmień IP',true);return
 }
 return guarded(async()=>{
 if(a==='verifyIP'){
 const pending=db.pendingIPs[id];
 if(printers().some(x=>x.id!==id&&x.ip===pending.desired.addr))throw Error('Adres jest już zajęty w ewidencji.');
 await execute({...request,...pending,op:'verify_ip',printer:{...p,ip:pending.desired.addr}});
 p.ip=pending.desired.addr;delete db.pendingIPs[id];for(const t of tabs){if(t.selected.has(id))invalidateWatch(t);t.preview=null;t.last.delete(id)}preview=null;await save();render()
 }
 if(a==='getIP')net=await execute({...request,op:'network',iface:$('iface').value});
 if(a==='deviceRead'){net=report=null;snapshot=await execute({...request,op:'read'})}
 if(a==='dump')report=await execute({...request,op:'dump'});
 if(a==='deviceFiles')devFiles={id,...await execute({...request,op:'files',drive:'E'})};
 device(id,true)
 })
}
