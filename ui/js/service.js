'use strict';
// Service diagnostics, head wear, label usage and the fleet report.
const metricNames={
 'device.unique_id':'Numer seryjny','odometer.total_label_count':'Licznik etykiet','device.uptime':'Czas pracy (odczyt surowy)',
 format:'Format','ezpl.print_width':'Szerokość [pkt]','zpl.label_length':'Długość [pkt]','ezpl.media_type':'Nośnik','ezpl.print_method':'Metoda druku','media.speed':'Prędkość [cale/s]','print.tone_zpl':'Zaczernienie',
 'interface.network.active.mac_addr':'Aktywny MAC','wlan.signal_strength':'Sygnał Wi-Fi (odczyt surowy)','wlan.channel':'Kanał Wi-Fi',
 'power.health':'Stan baterii','power.percent_health':'Kondycja [%]','power.cycle_count':'Cykle ładowania','power.serial_number_string':'SN baterii',
 'power.relative_state_of_charge':'Naładowanie [%]','power.voltage':'Napięcie (odczyt surowy)','power.remaining_capacity':'Pozostała pojemność [mAh]','power.chrgr_status':'Ładowarka','zpl.system_status':'Flagi diagnostyczne'
};
function diagnoses(){
 const wanted=new Map(targets().map(p=>[p.id,p]));
 const reports=new Map();
 for(const entry of db.history){
  const r=entry.result;
  if(r?.op!=='diagnose'||!wanted.has(r.id)||reports.has(r.id))continue;
  const p=wanted.get(r.id);if(p.ip!==r.ip)continue;
  reports.set(r.id,r);if(reports.size===wanted.size)break
 }
 return [...wanted.values()].map(p=>({p,r:reports.get(p.id)}))
}
const attention=r=>!!r&&(!r.ok||r.attention);
const WEAR_KEEP=60,wearLimit=()=>+db.service.wearLimitKm||0;
// Model and firmware seen on the device, kept on the inventory record for the fleet views.
// The test label's QR carries "code ip name"; a scanner may also append a newline or trim the tail.
function proofMatch(scan,code){scan=String(scan).trim();return !!code&&(scan===code||scan.startsWith(code+' '))}
function noteDevice(p,r){
 if(r.model&&r.firmware)p.detected={model:String(r.model),firmware:String(r.firmware),dpm:r.dpm||null,serial:r.serial||p.detected?.serial||'',at:now()};
 recordWear(p,r)
}
// Head odometer snapshots per printer. A drop in the head reading means the head was replaced: the trend starts again.
function recordWear(p,r){
 const m=r.service?.metrics,w=m?.wear||{},labels=parseInt(m?.['odometer.total_label_count']);
 if(w.head==null&&w.total==null&&!Number.isFinite(labels))return;
 const list=db.wear[p.id]||(db.wear[p.id]=[]);list.unshift({at:now(),serial:r.serial||'',total:w.total,head:w.head,clean:w.clean,labels:Number.isFinite(labels)?labels:null});
 if(list.length>WEAR_KEEP)list.length=WEAR_KEEP
}
function wearInfo(id){
 const list=(db.wear[id]||[]).filter(x=>x.head!=null);if(!list.length)return null;
 const last=list[0];let i=0;while(i+1<list.length&&list[i+1].head<=list[i].head&&list[i+1].serial===last.serial)i++;
 const first=list[i],days=(new Date(last.at)-new Date(first.at))/864e5,rate=days>=1?(last.head-first.head)/days:null,limit=wearLimit();
 return {head:last.head,clean:last.clean,total:last.total,at:last.at,rate,limit,share:limit?last.head/limit:null,
  left:limit&&rate>0?Math.max(0,(limit-last.head)/rate):null,points:i+1,replaced:i+1<list.length}
}
// Labels per day from the label counter snapshots of the same device (same serial, counter not going back).
function usage(id){
 const list=(db.wear[id]||[]).filter(x=>x.labels!=null);if(!list.length)return null;
 const last=list[0];let i=0;while(i+1<list.length&&list[i+1].labels<=list[i].labels&&list[i+1].serial===last.serial)i++;
 const first=list[i],days=(new Date(last.at)-new Date(first.at))/864e5;
 let idle=0;for(let j=1;j<=i&&list[j].labels===last.labels;j++)idle=(new Date(last.at)-new Date(list[j].at))/864e5;
 return {labels:last.labels,at:last.at,perDay:days>=1?(last.labels-first.labels)/days:null,days,idle}
}
function latestState(id){let best=latestDiag.get(id)||null;const h=health.get(id);if(h&&(!best||h.at>best.at))best=h;for(const t of tabs){const r=t.last.get(id);if(r&&(!best||r.at>best.at))best=r}return best}
function fleetRows(){return printers().map(p=>{const w=wearInfo(p.id),u=usage(p.id),r=latestState(p.id),d=p.detected||{};return {
 name:p.name,ip:p.ip,group:p.group,model:d.model||p.inventoryModel||'',firmware:d.firmware||'',serial:d.serial||p.serial||'',dpi:d.dpm?Math.round(d.dpm*25.4):'',
 state:r?.state||'',stateAt:r?.at||'',kind:kind(r),head:w?.head??null,limit:w?.limit||null,left:w?.left??null,total:w?.total??null,labels:u?.labels??null,perDay:u?.perDay??null,idle:u?.idle||0,seen:d.at||''}})}
const num=(v,d=0)=>v==null||!Number.isFinite(v)?'':v.toLocaleString('pl-PL',{maximumFractionDigits:d,minimumFractionDigits:d});
function fleetReportCsv(){const rs=fleetRows();return csv('PrintHUB-raport-floty-'+now().slice(0,10)+'.csv',[['Nazwa','IP','Grupa','Model','Firmware','Numer seryjny','DPI','Stan','Odczyt stanu','Głowica [km]','Limit [km]','Do limitu [dni]','Przebieg [km]','Licznik etykiet','Etykiety/dzień','Bez wydruku [dni]','Ostatnia identyfikacja'],
 ...rs.map(r=>[r.name,r.ip,r.group,r.model,r.firmware,r.serial,r.dpi,r.state,r.stateAt,num(r.head,2),r.limit||'',num(r.left),num(r.total,2),r.labels??'',num(r.perDay),num(r.idle),r.seen])])}
function fleetReportHtml(){
 const rs=fleetRows(),count=(f)=>{const m={};rs.forEach(r=>{const k=f(r)||'nieznany';m[k]=(m[k]||0)+1});return Object.entries(m).sort((a,b)=>b[1]-a[1])};
 const worn=rs.filter(r=>r.limit&&r.head>=r.limit*.9),idle=rs.filter(r=>r.idle>=7),bad=rs.filter(r=>r.kind==='lost'||r.kind==='attention'),busiest=rs.filter(r=>r.perDay!=null).sort((a,b)=>b.perDay-a.perDay).slice(0,10);
 const box=(t,list)=>`<section><h2>${t}</h2>${list.length?'<ul>'+list.map(([k,v])=>`<li><b>${esc(v)}</b> · ${esc(k)}</li>`).join('')+'</ul>':'<p>Brak.</p>'}</section>`;
 const rowsHtml=rs.map(r=>`<tr class="${r.kind}"><td>${esc(r.name)}<br><small>${esc(r.group)}</small></td><td>${esc(r.ip)}</td><td>${esc(r.model)}</td><td>${esc(r.firmware)}</td><td>${esc(r.serial)}</td><td>${esc(r.state||'—')}</td><td>${num(r.head,2)}${r.limit?' / '+r.limit:''}</td><td>${r.labels??''}</td><td>${num(r.perDay)}</td></tr>`).join('');
 const html=`<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>Raport floty Zebra · ${esc(new Date().toLocaleDateString('pl-PL'))}</title><style>body{font:13px Segoe UI,Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:0 0 6px}.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:16px 0}section{border:1px solid #ccc;border-radius:6px;padding:10px}ul{margin:0;padding-left:18px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f2f2f2}tr.lost td{background:#fde8e8}tr.attention td{background:#fff4d6}small{color:#666}@media print{body{margin:8mm}section{break-inside:avoid}}</style></head><body>
 <h1>Raport floty Zebra</h1><p>${esc(new Date().toLocaleString('pl-PL'))} · ${rs.length} drukarek · PrintHUB ${esc(version||'')}</p>
 <div class="cards">${box('Modele',count(r=>r.model))}${box('Firmware',count(r=>r.model&&r.firmware?r.model+' · '+r.firmware:''))}${box('Stan (ostatni odczyt)',count(r=>r.state))}
 <section><h2>Do uwagi</h2><ul><li><b>${bad.length}</b> · brak odczytu lub wymaga uwagi</li><li><b>${worn.length}</b> · głowica ≥ 90% limitu</li><li><b>${idle.length}</b> · bez wydruku od 7+ dni</li></ul></section>
 ${box('Najbardziej obciążone (etykiet/dzień)',busiest.map(r=>[r.name+' · '+r.ip,num(r.perDay)]))}</div>
 <table><thead><tr><th>Drukarka</th><th>IP</th><th>Model</th><th>Firmware</th><th>SN</th><th>Stan</th><th>Głowica [km]</th><th>Etykiety</th><th>Etykiet/dzień</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
 return download('PrintHUB-raport-floty-'+now().slice(0,10)+'.html',html)
}
function usagePanel(){
 const rs=fleetRows().filter(r=>r.labels!=null);if(!rs.length)return `<div class="panel"><h2>Zużycie</h2><p>Brak odczytów licznika etykiet. Uruchom diagnostykę (Serwis) albo harmonogram diagnostyki.</p></div>`;
 const busy=rs.filter(r=>r.perDay!=null).sort((a,b)=>b.perDay-a.perDay),idle=rs.filter(r=>r.idle>=7).sort((a,b)=>b.idle-a.idle);
 const list=(xs,f)=>xs.slice(0,8).map(r=>`<div class="log split"><span>${esc(r.name||r.ip)} · <span class="ip">${esc(r.ip)}</span></span><b>${f(r)}</b></div>`).join('')||'<p>Brak danych.</p>';
 return `<div class="panel stack"><div><h2>Zużycie</h2><p>Licznik etykiet z ${rs.length} drukarek. Tempo liczone z kolejnych diagnostyk (potrzebne co najmniej 2 odczyty w odstępie doby).</p></div><div class="grid"><div><h3>Najwięcej etykiet dziennie</h3>${list(busy,r=>num(r.perDay)+' / dzień')}</div><div><h3>Bez wydruku od 7+ dni</h3>${list(idle,r=>num(r.idle)+' dni')}</div></div></div>`
}
function wearText(w){if(!w)return '—';return `${w.head.toFixed(2)} km${w.limit?' / '+w.limit+' km':''}`}
function serviceView(){
 const items=diagnoses(),read=items.filter(x=>x.r),bad=read.filter(x=>attention(x.r));
 const actions=['format','feed','calibrate','printConfig','printNetwork','sensor'].map(k=>btn(k,operations[k])).join('');
 return `<div class="stack"><div class="panel stack">
 <div class="split"><div><h2>Diagnostyka · ${items.length} wybranych</h2><p>Odczyt stanu, liczników, nośnika, Wi-Fi i baterii ZQ.</p></div>${btn('diagnose','Uruchom diagnostykę','primary')}</div>
 <div class="row">${actions}</div>
 <div class="row">${btn('mediaWizard','Kreator nośnika')+btn('rename','Nazwy z ewidencji → drukarki')+btn('clock','Ustaw zegar z komputera')+btn('restart','Restart','danger')}</div>
 <div class="row wearRow"><label>Limit głowicy (km od wymiany, 0 = bez ostrzeżeń)<input id="wearLimit" type="number" min="0" max="1000" step="1" value="${esc(wearLimit())}"></label><p class="muted">Diagnostyka odczytuje przebieg od wymiany i od czyszczenia głowicy (odometer.headnew / headclean). Ostrzeżenie pojawia się od 90% limitu.</p></div></div>
 
 ${items.length?`<div class="panel stack"><div class="split"><div><h3>Raporty serwisowe · ${read.length} z ${items.length}</h3><p>Stan z chwili odczytu. Brak wartości oznacza brak danych.</p></div><div class="row">${bad.length?btn('serviceBad','Wybierz wymagające uwagi · '+bad.length):''}${read.length?btn('serviceCSV','Eksport CSV'):''}</div></div>
 <div class="table svcTable"><table><thead><tr><th>Drukarka</th><th>Stan / uwagi</th><th>Format / licznik</th><th>Głowica</th><th>Bateria / Wi-Fi</th><th></th></tr></thead><tbody>${items.map(({p,r})=>{
 const v=r?.service?.metrics||{},charge=v['power.relative_state_of_charge'];
 return `<tr><td><strong>${esc(p.name||p.ip)}</strong><p>${esc(p.ip)}</p><p>${esc(r?.model||p.inventoryModel)}</p></td><td><span class="badge ${r?attention(r)?'bad':'ok':''}">${esc(r?.state||r?.status||'Brak raportu')}</span><p>${esc(r?.ok?r.service?.warnings?.join(' · '):r?.detail)}</p><p>${r?esc(new Date(r.at).toLocaleString('pl-PL')):''}</p></td><td>${esc(v.format||'—')}<p>${esc(v['odometer.total_label_count']||'—')}</p></td><td>${(()=>{const w=wearInfo(p.id);if(!w)return '—';const pct=w.share==null?null:Math.min(100,Math.round(w.share*100));return `<span class="badge ${pct==null?'':pct>=90?'bad':'ok'}">${esc(wearText(w))}</span>${pct==null?'':`<div class="meter"><i style="width:${pct}%"></i></div>`}<p>${w.left!=null?'ok. '+Math.round(w.left)+' dni do limitu':w.clean!=null?'Od czyszczenia '+w.clean.toFixed(2)+' km':''}</p>`})()}</td><td>${charge?esc(charge)+'%':'—'}<p>${esc(v['wlan.signal_strength']||'—')}</p></td><td>${r?btn('report','Raport','flat',r.key):''}</td></tr>`
 }).join('')}</tbody></table></div></div>`:empty(0,'Wybierz odbiorców','Diagnostyka działa na jednej drukarce lub na całej karcie.',btn('targets','Wybierz drukarki','primary'))}</div>`
}
function reportData(r){
 const pairs=[['Nazwa',r.name],['IP',r.ip],['Data',r.at],['Stan',r.state||r.status],['Opis',r.detail],['Model',r.model],['Firmware',r.firmware],['Punkty/mm',r.dpm]];
 for(const [key,title] of Object.entries(metricNames))pairs.push([title,r.service?.metrics?.[key]]);
 const w=r.service?.metrics?.wear;
 if(w)pairs.push(['Przebieg całkowity [km]',w.total],['Głowica od wymiany [km]',w.head],['Głowica od czyszczenia [km]',w.clean]);
 return pairs
}
function reportAction(a,key){
 const r=db.history.find(e=>e.result?.key===key)?.result;
 if(!r)throw Error('Raport niedostępny');
 const pairs=reportData(r);
 if(a==='reportTXT')return download('Serwis-'+r.at.slice(0,10)+'-'+r.key.slice(0,8)+'.txt',pairs.map(([k,v])=>k+': '+(v??'—')).join('\r\n'));
 const prior=db.history.find(e=>e.result?.op==='diagnose'&&e.result.id===r.id&&e.result.at<r.at&&e.result.serial&&e.result.serial===r.serial&&e.result.service)?.result;
 const changes=[];
 if(prior)for(const k of ['firmware','format','odometer.total_label_count','media.speed','print.tone_zpl','power.serial_number_string','power.cycle_count','power.percent_health']){
 const value=x=>k==='firmware'?x.firmware:x.service?.metrics[k];let old=value(prior),v=value(r);
 if(old&&v&&old!==v)changes.push((metricNames[k]||'Firmware')+': '+old+' → '+v)
 }
 const w=wearInfo(r.id),trend=(db.wear[r.id]||[]).filter(x=>x.head!=null).slice(0,12);
 room('Serwis · '+r.name,`<div class="split"><p>${esc(r.detail)}</p>${btn('reportTXT','Pobierz TXT','',r.key)}</div>
 ${w?`<div class="panel"><h3>Zużycie głowicy</h3><p>${esc(wearText(w))}${w.rate!=null?' · średnio '+(w.rate*1000).toFixed(0)+' m dziennie':''}${w.left!=null?' · limit za ok. '+Math.round(w.left)+' dni':''}${w.replaced?' · wykryto wymianę głowicy':''}</p><pre>${esc(trend.map(x=>new Date(x.at).toLocaleDateString('pl-PL')+'   głowica '+x.head.toFixed(2)+' km'+(x.clean!=null?'   od czyszczenia '+x.clean.toFixed(2)+' km':'')+(x.total!=null?'   całość '+x.total.toFixed(2)+' km':'')).join('\n'))}</pre></div>`:''}
 ${prior?`<div class="panel"><h3>Zmiany od ${esc(new Date(prior.at).toLocaleString('pl-PL'))}</h3><pre>${esc(changes.join('\n')||'Brak zmian w porównywanych polach.')}</pre></div>`:''}
 <div class="grid">${pairs.filter(([,v])=>v!=null).map(([k,v])=>`<div class="wrap"><p>${esc(k)}</p><strong>${esc(v)}</strong></div>`).join('')}</div>
 ${r.service?.missing?.length?`<details><summary>Brak odczytu · ${r.service.missing.length}</summary>${esc(r.service.missing.map(k=>metricNames[k]||k).join(' · '))}</details>`:''}`)
}

paths.push('M2 12h5l3-8 4 16 3-8h5');
paths.push('M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5');
// Monitoring runs only for an explicitly selected, fixed set of destinations.
