'use strict';
// Kopie konfiguracji drukarek, kontrola zmian względem kopii (ręczna i automatyczna) i wymiana drukarki.
// Kopia to odczyt `snapshot` (ustawienia nośnika, jakości, trybu pracy i sieci). Hasła nigdy w niej nie ma.
const DRIFT_HOURS=[0,6,12,24],DRIFT_KEEP=['device.friendly_name'];
const blLast=new Map(); // id → wynik ostatniej kontroli: {at,rows,swapped,firmware,error}
let blFleet={running:false,rows:[],at:0,done:0,total:0};
const blOf=id=>db.baselines?.[id];
const blNum=v=>{const n=+String(v??'').trim();return String(v??'').trim()!==''&&Number.isFinite(n)?n:null};
function blSame(a,b){
 const x=String(a??'').trim().toLowerCase(),y=String(b??'').trim().toLowerCase();
 if(x===y)return true;const n=blNum(x),m=blNum(y);return n!==null&&m!==null&&n===m
}
// Różnice między kopią a odczytem na żywo. Klucz, którego drukarka teraz nie zwróciła, nie jest różnicą.
function blDiff(base,live){
 const rows=[];
 for(const [k,was] of Object.entries(base.values||{})){
  if(!(k in (live.values||{})))continue;
  if(!blSame(was,live.values[k]))rows.push({k,was,now:live.values[k]})
 }
 return {rows,swapped:!!(base.serial&&live.serial&&base.serial!==live.serial),firmware:base.firmware&&live.firmware&&base.firmware!==live.firmware?[base.firmware,live.firmware]:null,model:base.model&&live.model&&base.model!==live.model}
}
const blSnap=p=>execute({op:'snapshot',printer:{...p,serial:''},network:{...db.network}});
function blMake(r){
 const net={};for(const [i,o] of Object.entries(r.net||{}))net[i]={protocol:o.protocol,addr:o.addr,netmask:o.netmask,gateway:o.gateway};
 return {at:now(),model:r.model||'',firmware:r.firmware||'',dpm:r.dpm||8,serial:r.serial||'',values:{...r.values},net}
}
async function blSaveOne(id){
 const p=printer(id),r=await blSnap(p);
 db.baselines??={};db.baselines[id]=blMake(r);blLast.delete(id);await save();return db.baselines[id]
}
async function blCheckOne(id){
 const base=blOf(id);if(!base)throw Error('Ta drukarka nie ma zapisanej kopii konfiguracji.');
 const p=printer(id);let r;
 try{r=await blSnap(p)}catch(e){const x={at:now(),error:friendly(e,p),rows:[]};blLast.set(id,x);return x}
 const d=blDiff(base,r),x={at:now(),...d,error:'',live:blMake(r)};blLast.set(id,x);return x
}
function blStatus(id){
 const b=blOf(id);if(!b)return {k:'none',text:'brak kopii'};
 const x=blLast.get(id);if(!x)return {k:'idle',text:'kopia z '+new Date(b.at).toLocaleDateString('pl-PL')};
 if(x.error)return {k:'err',text:'nie sprawdzono: '+x.error};
 if(x.swapped)return {k:'bad',text:'inny numer seryjny, drukarka wymieniona?'};
 return x.rows.length?{k:'bad',text:'zmienione ustawienia: '+x.rows.length}:{k:'ok',text:'bez zmian'}
}
function blRowsTable(rows){
 return `<div class="table"><table><thead><tr><th>Ustawienie</th><th>Kopia</th><th>Teraz</th></tr></thead><tbody>${rows.map(r=>`<tr class="diffRow"><td>${esc(labelOf(r.k))}<p class="muted">${esc(r.k)}</p></td><td>${esc(r.was)}</td><td>${esc(r.now)}</td></tr>`).join('')}</tbody></table></div>`
}
// Sekcja w karcie drukarki.
function blCard(id){
 const b=blOf(id),s=blStatus(id),x=blLast.get(id);
 return `<details ${x||b&&cardMsg?.id===id&&cardMsg.bl?'open':''}><summary>Kopia konfiguracji i zmiany${b?' · '+esc(s.text):''}</summary><div class="stack">
  <p class="muted">Kopia pamięta ustawienia tej drukarki. Dzięki niej zobaczysz, że ktoś coś zmienił, i przywrócisz je, a po awarii skonfigurujesz nową drukarkę jednym kliknięciem.</p>
  ${b?`<p>Kopia z ${esc(new Date(b.at).toLocaleString('pl-PL'))} · ${esc(b.model||'?')} · SN ${esc(b.serial||'—')} · ${Object.keys(b.values).length} ustawień</p>`:''}
  <div class="row">${btn('blSave',b?'Zapisz kopię ponownie':'Zapisz kopię konfiguracji',b?'':'primary',id)}${b?btn('blCheck','Sprawdź zmiany','',id)+btn('blReplace','Wymień drukarkę…','',id):''}</div>
  ${x?(x.error?`<p class="danger">${esc(x.error)}</p>`:x.swapped?`<p class="danger"><b>Numer seryjny jest inny niż w kopii.</b> To już inna drukarka. Wymień ją kreatorem albo zapisz nową kopię.</p>`:'')+(x.firmware?`<p>Firmware: ${esc(x.firmware[0])} → ${esc(x.firmware[1])}</p>`:'')+(x.rows.length?blRowsTable(x.rows)+`<div class="row">${btn('blRestore','Przywróć wartości z kopii','primary',id)}${btn('blSave','Uznaj obecne za wzorzec','',id)}</div>`:x.error?'':'<p><span class="badge ok">✓</span> Ustawienia zgodne z kopią.</p>'):''}
 </div></details>`
}
async function blAction(a,id){
 const p=printer(id);
 if(a==='blSave'||a==='blCheck'){
  return guarded(async()=>{
   if(a==='blSave'){const b=await blSaveOne(id);cardMsg={id,ok:true,text:'Zapisano kopię: '+Object.keys(b.values).length+' ustawień.',bl:true};sounds.play('sukces')}
   else{const x=await blCheckOne(id);cardMsg={id,ok:!x.error&&!x.swapped&&!x.rows.length,text:x.error?'Nie sprawdzono.':x.swapped||x.rows.length?'Znaleziono zmiany.':'Bez zmian.',bl:true};if(!x.error&&(x.swapped||x.rows.length))sounds.play('ostrzezenie')}
   device(id,true)
  })
 }
 if(a==='blRestore'){
  const x=blLast.get(id);if(!x?.rows.length)throw Error('Najpierw sprawdź zmiany.');
  const rows=x.rows.filter(r=>!/^(internal_wired|wlan)\./.test(r.k));
  if(!rows.length)throw Error('Zmienione są tylko ustawienia sieci. Zmień je w „Wszystkie ustawienia”.');
  dialog('Przywrócić wartości z kopii?',`<p>${esc(p.name||p.ip)} · ${rows.length} ustawień</p><pre>${esc(rows.map(r=>labelOf(r.k)+'   '+r.now+' → '+r.was).join('\n'))}</pre><p class="muted">Każda wartość zostanie odczytana z drukarki po zapisie.</p>`,async()=>{
   const r=await guarded(()=>execute({op:'varset',printer:p,network:{...db.network},vars:rows.map(r=>({k:r.k,v:String(r.was)})),confirmNetwork:false}));
   const bad=(r.checks||[]).filter(c=>c.ok===false);
   db.history.unshift({id:uid(),at:now(),action:'Przywrócenie z kopii',result:{name:p.name||'',ip:p.ip,status:bad.length?'Wymaga uwagi':'Sukces',detail:rows.length+' ustawień: '+rows.map(r=>r.k).join(', ').slice(0,200)}});trimLog();
   blLast.delete(id);cardMsg={id,ok:!bad.length,text:bad.length?'Nie przyjęła '+bad.length+' z '+rows.length+' ustawień.':'Przywrócono '+rows.length+' ustawień.',extra:bad.map(c=>labelOf(c.key)+': drukarka ma '+c.got).join('\n'),bl:true};
   sounds.play(bad.length?'blad':'sukces');device(id,true);return false
  },'Przywróć',true);return
 }
 if(a==='blReplace')return blStartReplace(id);
}
// ---------------------------------------------------------------- Wymiana drukarki
function blStartReplace(id){
 const p=printer(id),b=blOf(id);if(!b)throw Error('Najpierw zapisz kopię konfiguracji tej drukarki.');
 dialog('Wymiana drukarki',`<p>${esc(p.name||p.ip)} · ${esc(b.model)} · adres ${esc(p.ip)}</p><p>Podłącz nową drukarkę kablem USB i włącz ją. W kreatorze „Nowa drukarka” zostaną wpisane ustawienia z kopii z ${esc(new Date(b.at).toLocaleDateString('pl-PL'))}, ta sama nazwa i ten sam adres IP.</p><p class="muted">Starą drukarkę odłącz od sieci przed zapisem, żeby dwa urządzenia nie miały tego samego adresu.</p>`,async()=>{
  cfg.replace={id,at:b.at};$('modal').close();page=SETUP_PAGE;cfg.source=cfg.device=cfg.result=cfg.checks=null;wizState.diag=null;render();refreshUsb(true);
  info('Podłącz nową drukarkę kablem USB. Ustawienia z kopii wpiszą się po jej rozpoznaniu.');return false
 },'Zacznij wymianę')
}
// Wywoływane po rozpoznaniu nowej drukarki (setup.js): wypełnia kafelki ustawieniami z kopii.
function blApplyReplace(){
 const r=cfg.replace;if(!r||!cfg.device)return;
 const p=printer(r.id),b=blOf(r.id);if(!p||!b){cfg.replace=null;return}
 const k=cfg.device.dpm/(b.dpm||8),v={};
 for(const [key,val] of Object.entries(b.values)){if(CF[key]?.mm){const n=+val;if(Number.isFinite(n))v[key]=String(Math.round(n*k))}else v[key]=val}
 fillFrom({values:v},false);
 for(const t of TILES)if(t.keys&&t.keys.some(x=>x in v))cfg.on[t.id]=true;
 const w=b.net?.internal_wired;
 if(p.ip){cfg.on.wired=true;cfg.net.internal_wired={...cfg.net.internal_wired,protocol:'permanent',addr:p.ip,netmask:w?.netmask||'255.255.255.0',gateway:w?.gateway||'0.0.0.0'}}
 cfg.v['device.friendly_name']=p.name||cfg.v['device.friendly_name']||'';if(TILES.some(t=>t.id==='name'))cfg.on.name=true;
 cfg.checks=cfg.result=null;
 const warn=cfg.device.model&&b.model&&cfg.device.model!==b.model?' Uwaga: model nowej drukarki ('+cfg.device.model+') jest inny niż starej ('+b.model+'), sprawdź nośnik.':'';
 info('Wpisano ustawienia z kopii drukarki '+(p.name||p.ip)+'.'+warn)
}
// Po udanym teście: wpis starej drukarki dostaje dane nowej (numer seryjny, model), zostaje nazwa, grupa, notatki i historia.
async function blFinishReplace(){
 const r=cfg.replace,d=cfg.device;if(!r||!d)throw Error('Brak wymiany w toku.');
 const p=printer(r.id);if(!p)throw Error('Starej drukarki nie ma już w ewidencji.');
 const old=p.serial;
 p.serial=d.serial||'';p.detected={model:d.model,firmware:d.firmware,dpm:d.dpm,serial:d.serial,at:now()};if(d.model)p.inventoryModel=d.model;
 p.notes=[{at:now(),text:'Wymieniona drukarka'+(old?' (poprzedni SN '+old+')':'')+(d.serial?', nowy SN '+d.serial:'')},...(p.notes||[])];
 delete db.wear?.[r.id];
 db.baselines??={};db.baselines[r.id]=blMake(await blSnap({...p,serial:''}).catch(()=>({model:d.model,firmware:d.firmware,dpm:d.dpm,serial:d.serial,values:{},net:{}})));
 blLast.delete(r.id);cfg.replace=null;await save();render();info('Drukarka wymieniona: '+(p.name||p.ip))
}
// ---------------------------------------------------------------- Kontrola floty
async function blFleetRun(){
 if(blFleet.running)return;
 const ids=printers().filter(p=>p.ip&&blOf(p.id)).map(p=>p.id);
 if(!ids.length)throw Error('Żadna drukarka nie ma jeszcze kopii konfiguracji.');
 blFleet={running:true,rows:[],at:0,done:0,total:ids.length};renderFleetDrift();
 try{
  await Promise.all(ids.map(async id=>{const x=await blCheckOne(id);blFleet.done++;blFleet.rows.push({id,...x});renderFleetDrift()}))
 }finally{blFleet.running=false;blFleet.at=Date.now();renderFleetDrift()}
 db.drift.last=Date.now();await save();
 const bad=blFleet.rows.filter(r=>r.swapped||r.rows.length);
 return {bad,errors:blFleet.rows.filter(r=>r.error).length}
}
async function blFleetSaveAll(){
 const ids=printers().filter(p=>p.ip).map(p=>p.id);let ok=0,fail=0;
 blFleet={running:true,rows:[],at:0,done:0,total:ids.length};renderFleetDrift();
 await Promise.all(ids.map(async id=>{try{const r=await blSnap(printer(id));db.baselines??={};db.baselines[id]=blMake(r);ok++}catch{fail++}blFleet.done++;renderFleetDrift()}));
 blFleet.running=false;await save();return {ok,fail}
}
function driftPanel(){
 const have=printers().filter(p=>blOf(p.id)).length,f=blFleet,bad=f.rows.filter(r=>r.swapped||r.rows.length);
 return `<div class="panel stack" id="driftPanel"><div class="split"><div><h2>Kontrola zmian konfiguracji</h2><p>Porównuje ustawienia drukarek z ich kopiami. Kopie ma ${have} z ${printers().length} drukarek.</p></div><div class="row">${btn('blSaveAll','Zapisz kopie wszystkich','')}${btn('blFleet','Sprawdź teraz','primary')}</div></div>
  <label>Automatyczna kontrola przy otwartej aplikacji<select id="driftHours">${DRIFT_HOURS.map(h=>option(String(h),h?'co '+h+' godz.':'wyłączona',String(db.drift.hours))).join('')}</select></label>
  <div id="driftOut">${driftOut()}</div></div>`
}
function driftOut(){
 const f=blFleet,bad=f.rows.filter(r=>r.swapped||r.rows.length),err=f.rows.filter(r=>r.error);
 if(f.running)return `<p>Sprawdzanie: ${f.done} z ${f.total}…</p>`;
 if(!f.at&&!f.rows.length)return db.drift.last?`<p class="muted">Ostatnia kontrola: ${esc(new Date(db.drift.last).toLocaleString('pl-PL'))}</p>`:'';
 return `<p>${bad.length?`<strong class="bad badge">Zmiany: ${bad.length}</strong>`:'<span class="badge ok">✓ Bez zmian</span>'} z ${f.total} sprawdzonych${err.length?` · bez odpowiedzi: ${err.length}`:''} · ${esc(new Date(f.at||Date.now()).toLocaleTimeString('pl-PL'))}</p>
  ${bad.length?`<div class="table"><table><thead><tr><th>Drukarka</th><th>Co się zmieniło</th><th></th></tr></thead><tbody>${bad.map(r=>{const p=printer(r.id);return `<tr class="diffRow"><td>${esc(p?.name||p?.ip||r.id)}<p class="muted">${esc(p?.ip||'')}</p></td><td>${r.swapped?'<b>inny numer seryjny</b><br>':''}${r.rows.slice(0,6).map(x=>esc(labelOf(x.k))+': '+esc(x.was)+' → '+esc(x.now)).join('<br>')}${r.rows.length>6?'<br>…':''}</td><td>${btn('device','Otwórz','',r.id)}</td></tr>`}).join('')}</tbody></table></div>`:''}`
}
function renderFleetDrift(){if(page===8&&$('driftOut'))$('driftOut').innerHTML=driftOut()}
// Automatyczna kontrola: sprawdza co 10 min, czy minął ustawiony odstęp.
let blAuto=false;
async function blAutoTick(){
 const h=db?.drift?.hours;if(!h||blAuto||blFleet.running||exclusive||busy||$('modal').open)return;
 if(Date.now()-(db.drift.last||0)<h*3600e3)return;
 if(!printers().some(p=>p.ip&&blOf(p.id)))return;
 blAuto=true;
 try{
  const r=await blFleetRun();
  if(r?.bad.length){
   const names=r.bad.slice(0,4).map(x=>printer(x.id)?.name||printer(x.id)?.ip).join(', ');
   if(db.alerts.sound)sounds.play('ostrzezenie');
   if(db.alerts.desktop)call('notify',{title:'PrintHUB · zmiany konfiguracji',body:r.bad.length+' drukarek ma inne ustawienia niż w kopii: '+names+(r.bad.length>4?'…':'')}).catch(e=>console.warn('notify',e))
  }
 }catch(e){console.warn('drift',e)}finally{blAuto=false}
}
setInterval(blAutoTick,600000);
