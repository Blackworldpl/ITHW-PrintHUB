'use strict';
// Live monitoring, alerts and the daily diagnostics schedule.
const polling=new Set();
function watchOf(t){
 return t.watch??={interval:60,running:false,reading:false,generation:0,timer:null,events:[],filter:'all',count:0,rounds:0,skipped:0}
}
function stopWatch(t){
 const w=watchOf(t);
 clearTimeout(w.timer);w.running=false;w.generation++;
}
function invalidateWatch(t){
 const w=watchOf(t);
 if(w.running||w.reading)stopWatch(t);
 w.filter='all';w.rounds=0;w.skipped=0
}
function scopeOf(t){
 return printers().filter(p=>t.selected.has(p.id))
}
function kind(r){
 if(!r)return 'unknown';
 if(!r.ok)return 'lost';
 return r.attention?'attention':'ready'
}
const stateNames={all:'Wszystkie',ready:'Gotowe',attention:'Wymagają uwagi',lost:'Brak odczytu',unknown:'Niesprawdzone'};
function recordState(t,p,r){
 const w=watchOf(t),prev=t.last.get(p.id);
 t.last.set(p.id,r);
 if((!prev&&kind(r)==='ready')||(prev&&prev.state===r.state&&kind(prev)===kind(r)))return false;
 w.events.unshift({at:r.at,ip:p.ip,name:p.name,from:prev?.state||'Brak danych',to:r.state,detail:r.detail});
 w.events.length=Math.min(250,w.events.length);
 return true
}
function watchBadge(){
 const n=$('liveCount');if(!n)return;
 const count=tabs.filter(t=>t.watch?.running).length;
 n.textContent=count?'● '+count:'';
 n.title=count?'Aktywne karty monitoringu: '+count:''
}
function refreshWatch(t){
 watchBadge();
 if(t!==active||page!==7||!$('dashData'))return;
 const y=$('liveTable')?.scrollTop||0;
 $('dashData').innerHTML=watchData();
 $('liveTable').scrollTop=y;
 $('watchControls').innerHTML=watchControls()
}
async function scan(t){
 const w=watchOf(t);if(w.reading)return;
 const generation=w.generation,queue=scopeOf(t).map(p=>({...p}));
 if(!queue.length){stopWatch(t);return}
 const current=()=>generation===w.generation&&tabs.includes(t);
 w.reading=true;w.count=0;w.skipped=0;
 const changes=[],raised=[];
 refreshWatch(t);
 async function probe(){
  while(current()&&queue.length){
   const p=queue.shift();
   if(locked.has(p.id)||polling.has(p.id)||exclusive||$('modal').open||slots<=0){w.skipped++;continue}
   polling.add(p.id);
   try{
    let r;
    try{
     const raw=await execute({op:'status',printer:p,network:{...db.network}});
     if(!raw.state)throw Error('Niepełny status');
     r={...raw,ok:true,at:now(),ip:p.ip}
    }catch(e){r={ok:false,attention:true,state:'Brak odczytu',detail:String(e),at:now(),ip:p.ip}}
    if(!current()||printer(p.id)?.ip!==p.ip)continue;
    const before=t.last.get(p.id);
    if(recordState(t,p,r)){changes.push((p.name||p.ip)+' · '+r.state);const k=kind(r),pk=before&&kind(before);if(k!=='ready')raised.push({p,r,type:'bad'});else if(pk==='lost'||pk==='attention')raised.push({p,r,type:'ok'})}
    w.count++;
    if(t===active&&page===7&&$('scanCount'))$('scanCount').textContent='Odczytano '+w.count+' / '+t.selected.size
   }finally{polling.delete(p.id)}
  }
 }
 try{
  await Promise.all(Array.from({length:Math.min(queue.length,Math.max(3,Math.ceil(parallel()/2)))},probe));
  if(!current())return;
  w.rounds++;
  if(changes.length)info(t.name+' · '+changes[0]+(changes.length>1?' · pozostałe zmiany: '+(changes.length-1):''));
  if(raised.length)raiseAlerts(t,raised)
 }finally{
  w.reading=false;
  if(current()&&w.running)w.timer=setTimeout(()=>scan(t).catch(fail),w.interval*1000);
  refreshWatch(t);
  if(t===active&&page===0&&$('rows')){rows();refreshFleetCounts()}
 }
}
function refreshFleetCounts(){
 const stats=counts(printers());
 document.querySelectorAll('.cards [data-a=filter]').forEach(b=>{
 const k=b.dataset.id;b.querySelector('b').textContent=k==='ok'?stats.ready:k==='bad'?stats.lost+stats.attention:k==='none'?stats.unknown:stats.all
 })
}
function counts(ps){
 const n={all:ps.length,unknown:0,ready:0,attention:0,lost:0};
 for(const p of ps)n[kind(stateOf(p.id))]++;
 return n
}
function watchControls(){
 const w=watchOf(active);
 return `<div class="row"><span class="badge ${w.running?'ok':''}">${w.running?'● Aktywny':'Ręczny'}</span><select id="interval" aria-label="Odstęp między odczytami" ${w.running||w.reading?'disabled':''}>${[30,60,120,300,600].map(n=>option(n,n<60?'30 s':n/60+' min',w.interval)).join('')}</select>${w.running?btn('stopWatch','Zatrzymaj','danger'):btn('startWatch','Włącz monitoring','primary')}${w.reading?'':btn('refreshWatch','Odśwież')}</div>
 <p id="scanCount">${w.reading?'Trwa odczyt…':w.rounds?'Liczba odczytów w ostatnim cyklu: '+w.count+(w.skipped?' · Pominięto zajęte lub wstrzymane: '+w.skipped:''):'Odśwież ręcznie lub włącz cykliczny odczyt.'}</p>`
}
function watchData(){
 const ps=targets(),w=watchOf(active),n=counts(ps);
 const shown=ps.filter(p=>w.filter==='all'||kind(stateOf(p.id))===w.filter).sort((a,b)=>['lost','attention','ready','unknown'].indexOf(kind(stateOf(a.id)))-['lost','attention','ready','unknown'].indexOf(kind(stateOf(b.id))));
 return `<div class="watchStats">${Object.entries(stateNames).map(([k,name])=>btn('watchFilter','<span>'+name+'</span><strong>'+n[k]+'</strong>',(w.filter===k?'focus ':'')+k,k)).join('')}</div>
 <div class="table" id="liveTable"><table><thead><tr><th>Drukarka</th><th>Adres</th><th>Stan</th><th>Odczyt</th></tr></thead><tbody>${shown.map(p=>{
 const r=stateOf(p.id);return `<tr><td>${btn('device',esc(p.name||p.ip),'link',p.id)}<p>${esc(p.group)}</p></td><td class="ip">${esc(p.ip)}</td><td><span class="badge ${r?attention(r)?'bad':'ok':''}">${esc(r?.state||'Bez odczytu')}</span>${r&&r.detail!==r.state?'<p>'+esc(r.detail)+'</p>':''}</td><td>${r?esc(new Date(r.at).toLocaleString('pl-PL')):'—'}</td></tr>`
 }).join('')||'<tr><td colspan="4">Brak drukarek w tym filtrze.</td></tr>'}</tbody></table></div>
 ${n.lost+n.attention?`<div class="panel split"><div><h3>Do naprawy · ${n.lost+n.attention}</h3><p>Brak odczytu: ${n.lost} · wymagają uwagi: ${n.attention}. Nowa karta z tymi drukarkami otwiera się w Serwisie; monitoring tej karty działa dalej.</p></div>${btn('watchToTab','Otwórz kartę serwisową','primary')}</div>`:''}
 <div class="panel"><div class="split"><h3>Zmiany stanu w tej karcie · ${w.events.length}</h3>${w.events.length?btn('watchCSV','Eksport CSV'):''}</div>${w.events.slice(0,20).map(e=>`<div class="log split"><span>${esc(e.name||e.ip)} · ${esc(e.from)} → <b>${esc(e.to)}</b></span><p>${esc(new Date(e.at).toLocaleString('pl-PL'))}</p></div>`).join('')||'<p>Brak zmian w tej sesji.</p>'}</div>`
}
// Alerts: one message per monitoring round, so a whole hall going offline is one notification, not 300.
const alertDefaults={desktop:true,sound:true,recovery:true,webhook:'',format:'teams',cooldownMin:30};
const alerted=new Map(),alertLog=[];
function printersWord(n){const d=n%10,t=n%100;return n===1?'drukarka wymaga':d>=2&&d<=4&&(t<12||t>14)?'drukarki wymagają':'drukarek wymaga'}
function alertMessage(list){
 const bad=list.filter(x=>x.type==='bad'),ok=list.filter(x=>x.type==='ok'),name=x=>x.p.name||x.p.ip;
 const title=bad.length?(bad.length===1?name(bad[0])+' · '+bad[0].r.state:bad.length+' '+printersWord(bad.length)+' uwagi'):(ok.length===1?name(ok[0])+' znowu działa':'Znowu działają: '+ok.length);
 const lines=[...bad.map(x=>name(x)+' ('+x.p.ip+') · '+x.r.state+(x.r.detail&&x.r.detail!==x.r.state?' · '+String(x.r.detail).slice(0,160):'')),...ok.map(x=>name(x)+' ('+x.p.ip+') · '+x.r.state)];
 return {title,lines,bad:bad.length}
}
async function raiseAlerts(t,list){
 const a=db.alerts,ms=Date.now();
 const fresh=list.filter(x=>{
  if(x.type==='ok'){[...alerted.keys()].filter(k=>k.startsWith(x.p.id+'|')).forEach(k=>alerted.delete(k));return a.recovery}
  const key=x.p.id+'|'+x.r.state;if(ms-(alerted.get(key)||0)<a.cooldownMin*60000)return false;alerted.set(key,ms);return true
 });
 if(!fresh.length)return;
 const m=alertMessage(fresh);
 alertLog.unshift({at:now(),tab:t.name,...m});alertLog.length=Math.min(alertLog.length,100);
 if(t===active&&page===7&&$('alertLog'))$('alertLog').innerHTML=alertList();
 if(a.sound)sounds.play(m.bad?'alarm':'powiadomienie');
 if(a.desktop)call('notify',{title:'PrintHUB · '+m.title,body:m.lines.slice(0,4).join('\n')+(m.lines.length>4?'\n…':'')}).catch(e=>console.warn('notify',e));
 if(a.webhook)call('webhook',{url:a.webhook,format:a.format,title:'PrintHUB · '+t.name+' · '+m.title,lines:m.lines}).catch(e=>info('Webhook: '+e));
}
function alertList(){return alertLog.slice(0,15).map(e=>`<div class="log"><div class="split"><strong>${esc(e.title)}</strong><p>${esc(new Date(e.at).toLocaleTimeString('pl-PL'))} · ${esc(e.tab)}</p></div>${e.lines.length>1?`<p>${e.lines.slice(0,6).map(esc).join('<br>')}${e.lines.length>6?'<br>…':''}</p>`:''}</div>`).join('')||'<p>Brak alarmów w tej sesji.</p>'}
function alertSettings(){const a=db.alerts;return `<div class="panel stack"><div class="split"><div><h2>Alarmy z monitoringu</h2><p>Jedna wiadomość na rundę odczytu. Ten sam stan tej samej drukarki nie wraca częściej niż co ${a.cooldownMin} min.</p></div>${btn('testAlert','Wyślij próbny alarm')}</div>
 <div class="row"><label class="row"><input type="checkbox" id="alDesktop" ${a.desktop?'checked':''}> Powiadomienie Windows</label><label class="row"><input type="checkbox" id="alSound" ${a.sound?'checked':''}> Dźwięk</label><label class="row"><input type="checkbox" id="alRecovery" ${a.recovery?'checked':''}> Informuj o powrocie do pracy</label></div>
 <div class="grid">${input('alHook','Webhook (Teams Workflows, Slack lub własny) · https://',a.webhook,'url','placeholder="puste = bez webhooka"')}<label>Format<select id="alFormat">${option('teams','Microsoft Teams (Workflows)',a.format)+option('slack','Slack',a.format)+option('json','Własny JSON',a.format)}</select></label>${input('alCool','Przerwa między powtórkami (min, 1–1440)',a.cooldownMin,'number')}</div>
 <div class="end">${btn('saveAlerts','Zapisz alarmy','primary')}</div></div>`}
// Scheduled diagnostics while the app is open: once a day after the set time, on the whole inventory or one saved set.
const scheduleDefaults={enabled:false,time:'06:00',scope:'all',last:''};
let scheduleRunning=false;
const latestDiag=new Map();
function scheduleScope(){const sc=db.schedule.scope;return (sc==='all'?printers():printers().filter(p=>(db.selectionSets[sc]||[]).includes(p.id))).filter(p=>p.ip)}
function scheduleDue(d=new Date()){const sc=db.schedule;if(!sc.enabled)return false;const [h,m]=sc.time.split(':').map(Number),today=d.toLocaleDateString('sv-SE');return sc.last!==today&&d.getHours()*60+d.getMinutes()>=h*60+m}
async function scheduleTick(force=false){
 if(scheduleRunning||!db||(!force&&!scheduleDue()))return;
 const ps=scheduleScope().filter(p=>!locked.has(p.id));if(!ps.length)return;
 scheduleRunning=true;db.schedule.last=new Date().toLocaleDateString('sv-SE');
 const run={at:now(),total:ps.length,done:0,errors:0,attention:[]},queue=[...ps],raised=[];
 try{
  await save();
  await Promise.all(Array.from({length:Math.min(Math.max(2,Math.ceil(parallel()/2)),queue.length)},async()=>{
   while(queue.length){const p=queue.shift();if(locked.has(p.id))continue;locked.add(p.id);
    try{const raw=await execute({op:'diagnose',printer:p,network:{...db.network},wearLimitKm:wearLimit()});const r={...raw,ok:true,at:now()};noteDevice(p,r);
     const prev=latestDiag.get(p.id);latestDiag.set(p.id,{...r,state:r.state||'Niepotwierdzony'});
     if(r.attention||r.service?.warnings?.length){run.attention.push((p.name||p.ip)+' · '+(r.state||'')+(r.service?.warnings?.length?' · '+r.service.warnings.join(', '):''));if(!prev||prev.state!==r.state)raised.push({type:'bad',p,r:{...r,state:r.state||'Wymaga uwagi'}})}}
    catch(e){run.errors++;latestDiag.set(p.id,{ok:false,attention:true,state:'Brak odczytu',detail:String(e),at:now()});raised.push({type:'bad',p,r:{state:'Brak odczytu',detail:String(e)}})}
    finally{locked.delete(p.id);run.done++}}
  }));
  db.scheduleRuns.unshift(run);db.scheduleRuns.length=Math.min(db.scheduleRuns.length,30);
  db.history.unshift({id:uid(),at:run.at,action:'Diagnostyka wg harmonogramu',result:{status:run.errors?'Błąd':'Sukces',detail:`${run.done} drukarek · bez odczytu: ${run.errors} · do uwagi: ${run.attention.length}`}});trimLog();
  await save();if(raised.length)raiseAlerts({name:'Harmonogram'},raised);
  info('Diagnostyka wg harmonogramu · '+run.done+' drukarek · bez odczytu: '+run.errors);if(page===5||page===6)render()
 }finally{scheduleRunning=false}
}
function scheduleSettings(){const sc=db.schedule,last=db.scheduleRuns[0];return `<div class="panel stack"><div class="split"><div><h2>Harmonogram diagnostyki</h2><p>Raz dziennie po ustawionej godzinie, gdy aplikacja jest otwarta. Zbiera stan, przebieg głowicy i licznik etykiet, więc statystyki i prognozy liczą się same. Problemy trafiają do alarmów.</p></div>${btn('scheduleNow','Uruchom teraz')}</div>
 <div class="grid"><label class="row"><input type="checkbox" id="scOn" ${sc.enabled?'checked':''}> Włączony</label>${input('scTime','Godzina',sc.time,'time')}<label>Zakres<select id="scScope">${option('all','Cała ewidencja · '+printers().length,sc.scope)}${Object.keys(db.selectionSets).map(k=>option(k,'Zestaw: '+k,sc.scope)).join('')}</select></label></div>
 <div class="split"><p class="muted">${last?`Ostatnio: ${esc(new Date(last.at).toLocaleString('pl-PL'))} · ${last.done}/${last.total} · bez odczytu: ${last.errors} · do uwagi: ${last.attention.length}`:'Jeszcze nie uruchomiony.'}${scheduleRunning?' · trwa…':''}</p>${btn('saveSchedule','Zapisz harmonogram','primary')}</div></div>`}
function dashboard(){
 if(!selected.size)return empty(7,'Wybierz drukarki do monitorowania','Każda karta ma własne odczyty i alerty.',btn('targets','Wybierz drukarki','primary'));
 return `<div class="stack"><div class="panel split"><div><h2>${esc(active.name)}</h2><p>Monitoring działa przy otwartej aplikacji.</p></div><div id="watchControls">${watchControls()}</div></div><div class="stack" id="dashData">${watchData()}</div><div class="panel"><div class="split"><h3>Alarmy</h3>${btn('page','Ustawienia alarmów','',5)}</div><div id="alertLog">${alertList()}</div></div></div>`
}
// Automatic check of the whole list: a light ~HS read of every printer after start and every few minutes,
// so the list always shows which printers work. Alarms only for changes after the first round.
let autoTimer=null,autoRunning=false,autoRound=0,autoAt='',autoCount=0,rowsTimer=null;
const autoChoices=[0,2,5,10,15,30];
function autoMinutes(){const m=+db.autoCheckMin;return autoChoices.includes(m)?m:5}
function softRows(){if(page!==0||!$('rows'))return;clearTimeout(rowsTimer);rowsTimer=setTimeout(()=>{rows();refreshFleetCounts()},400)}
async function autoCheck(force=false){
 clearTimeout(autoTimer);
 const min=autoMinutes();
 if(!db||(!min&&!force))return;
 if(!autoRunning&&!busy){
  autoRunning=true;
  const queue=printers().filter(p=>p.ip).map(p=>({...p})),raised=[],first=autoRound===0;autoCount=0;
  try{
   await Promise.all(Array.from({length:Math.min(queue.length,Math.max(3,Math.ceil(parallel()/2)))},async()=>{
    while(queue.length&&!busy){
     const p=queue.shift();if(locked.has(p.id)||polling.has(p.id)||checking.has(p.id))continue;
     polling.add(p.id);checking.add(p.id);softRows();
     try{
      let r;
      try{const raw=await execute({op:'status',printer:p,network:{...db.network}});if(!raw.state)throw Error('Niepełny status');r={...raw,ok:true,at:now(),ip:p.ip}}
      catch(e){r={ok:false,attention:true,state:'Brak odczytu',detail:String(e),at:now(),ip:p.ip}}
      const cur=printer(p.id);if(!cur||cur.ip!==p.ip)continue;
      if(r.ok&&!cur.detected&&r.model)noteDevice(cur,r);
      const before=health.get(p.id);health.set(p.id,r);autoCount++;
      if(!first&&before&&(kind(before)!==kind(r)||before.state!==r.state)){if(kind(r)!=='ready')raised.push({p,r,type:'bad'});else raised.push({p,r,type:'ok'})}
     }finally{polling.delete(p.id);checking.delete(p.id);softRows();refreshCard(p.id)}
    }
   }));
   autoRound++;autoAt=now();
   if(raised.length)raiseAlerts({name:'Sprawdzanie automatyczne'},raised);
  }finally{autoRunning=false;softRows();if(page===5&&$('autoInfo'))$('autoInfo').textContent=autoText()}
 }
 if(min)autoTimer=setTimeout(()=>autoCheck().catch(fail),min*60000)
}
function autoText(){return autoRunning?'Trwa sprawdzanie…':autoAt?'Ostatnio: '+new Date(autoAt).toLocaleTimeString('pl-PL')+' · odczytano '+autoCount+' drukarek':'Jeszcze nie sprawdzano.'}
function autoSettings(){const m=autoMinutes();return `<div class="panel stack"><div class="split"><div><h2>Automatyczne sprawdzanie</h2><p>Program sam odczytuje stan wszystkich drukarek (polecenie ~HS, bez drukowania), żeby lista pokazywała, które działają. <span id="autoInfo">${esc(autoText())}</span></p></div>${btn('autoNow','Sprawdź teraz')}</div>
 <div class="row"><label>Co ile<select id="autoMin">${autoChoices.map(n=>option(n,n?'co '+n+' min':'wyłączone',m)).join('')}</select></label></div></div>`}
