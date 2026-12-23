'use strict';
// Printer card: one window per printer with its state and the everyday actions on big buttons.
// Actions here run on this one printer at once, without tabs or recipients.
let cardMsg=null,cardBusy=null,cardConfirm='';
const checking=new Set();
const quickOps={qStatus:'status',qLabel:'label',qFeed:'feed',qCalibrate:'calibrate',qDiagnose:'diagnose',qRestart:'restart'};
const quickNames={status:'Sprawdzenie',label:'Wydruk testu',feed:'Wysunięcie etykiety',calibrate:'Kalibracja',diagnose:'Diagnostyka',restart:'Restart'};

// Turns low-level errors into a sentence that says what to check.
function friendly(e,p){
 const s=String(e?.message||e||'').replace(/^Error:\s*/,'');
 const where=p?.ip?p.ip+':'+(db.network.port||9100):'drukarka';
 if(/limit czasu|timed out|10060|os error 110\b|brak odpowiedzi/i.test(s))return `Drukarka ${where} nie odpowiada. Sprawdź, czy jest włączona, ma kabel sieciowy i czy adres IP się zgadza.`;
 if(/refused|10061|os error 111\b/i.test(s))return `Pod adresem ${where} coś jest, ale port druku jest zamknięty. To może być inne urządzenie albo zły port w Ustawieniach.`;
 if(/unreachable|10051|10065|os error 113\b|no route/i.test(s))return `Brak drogi do ${where}. Ten komputer nie widzi tej sieci (VLAN, VPN albo zły adres).`;
 if(/Numer seryjny różni/i.test(s))return 'Pod tym adresem odpowiada inna drukarka niż w ewidencji (inny numer seryjny). Sprawdź adres IP albo popraw wpis.';
 if(/Brak identyfikacji Zebra|Niepełna odpowiedź/i.test(s))return `Urządzenie pod ${where} odpowiada, ale nie jak drukarka Zebra.`;
 return s
}
const ago=at=>{if(!at)return '';const m=Math.round((Date.now()-new Date(at))/60000);return m<1?'przed chwilą':m<60?m+' min temu':m<1440?Math.round(m/60)+' godz. temu':new Date(at).toLocaleString('pl-PL')};
function stateText(r){if(!r)return 'Jeszcze nie sprawdzona';if(!r.ok)return 'Nie odpowiada';return r.attention&&r.state==='Gotowa'?'Wymaga uwagi':r.state||r.status||'Odpowiada'}

// Waits a moment for a background read of this printer to finish instead of failing at once.
async function waitFree(ids,ms=8000){
 const stop=Date.now()+ms;
 while(ids.some(id=>polling.has(id))&&Date.now()<stop)await new Promise(r=>setTimeout(r,150));
 return !ids.some(id=>polling.has(id))
}

async function quick(op,id){
 const p=printer(id);if(!p)return;
 if(!p.ip)throw Error('Ta drukarka nie ma adresu IP w ewidencji. Kliknij „Edytuj wpis” i wpisz adres.');
 if(op==='restart'&&cardConfirm!=='restart'+id){cardConfirm='restart'+id;cardMsg={id,ok:null,text:'Restart przerwie trwający wydruk. Kliknij „Restart” jeszcze raz, żeby potwierdzić.'};return refreshCard(id)}
 cardConfirm='';
 if(!await waitFree([id]))throw Error('Trwa odczyt stanu tej drukarki. Spróbuj za kilka sekund.');
 if(locked.has(id)||checking.has(id))throw Error('Na tej drukarce trwa już inna operacja. Poczekaj chwilę.');
 const request={op,printer:p,network:{...db.network}};
 if(op==='label'){request.label=labelRequest();request.printedAt=stamp()}
 if(op==='diagnose')request.wearLimitKm=wearLimit();
 if(op==='restart')request.waitS=150;
 checking.add(id);locked.add(id);cardBusy={id,op};cardMsg=null;refreshCard(id);
 const t0=performance.now();let r;
 try{const raw=await execute(request);r={...raw,ok:true,status:raw.attention?'Wymaga uwagi':raw.state||'Sukces'};noteDevice(p,r);if(raw.test)db.printProofs.unshift({id:uid(),code:raw.test,printerId:id,name:p.name,ip:p.ip,at:now()})}
 catch(e){r={ok:false,status:'Błąd',detail:String(e)}}
 finally{checking.delete(id);locked.delete(id);cardBusy=null}
 const ms=Math.round(performance.now()-t0);
 Object.assign(r,{op,ip:p.ip,name:p.name,id,at:now(),action:operations[op]||quickNames[op],key:uid()});
 if(['status','diagnose','calibrate','restart'].includes(op)||!r.ok)health.set(id,{...r,state:r.ok?r.state||'Gotowa':'Brak odczytu',attention:!r.ok||!!r.attention});
 const {response,...saved}=r;db.history.unshift({id:r.key,at:r.at,action:r.action,result:saved});trimLog();save().catch(fail);
 sounds.forResults(op,[r]);
 const what=quickNames[op]||r.action;
 cardMsg=r.ok?{id,ok:r.attention?null:true,text:`${what}: ${r.state||r.detail||'gotowe'}${op==='status'?' · '+ms+' ms':''}`,extra:op==='diagnose'?diagnoseSummary(r):''}:{id,ok:false,text:friendly(r.detail,p),extra:r.detail};
 refreshCard(id);
 if(page===0&&$('rows')){rows();refreshFleetCounts()}
 if(!$('modal').open||$('modal').dataset.card!==id)info((p.name||p.ip)+' · '+(r.ok?what+': '+(r.state||'gotowe'):friendly(r.detail,p)))
}
function diagnoseSummary(r){
 const m=r.service?.metrics||{},w=m.wear||{},warn=r.service?.warnings||[];
 const parts=[w.head!=null?'Głowica: '+Number(w.head).toFixed(2)+' km od wymiany':'',m['odometer.total_label_count']?'Etykiet razem: '+m['odometer.total_label_count']:'',m['media.type']?'Nośnik: '+m['media.type']:'',...warn.map(x=>'Uwaga: '+x)].filter(Boolean);
 return parts.join('\n')
}
let notesOpen='';
// The last operations on one printer, newest first, from the shared history.
function printerHistory(p,n=12){const out=[];for(const h of db.history){const r=h.result||{};if(r.ip&&p.ip&&r.ip===p.ip||!r.ip&&r.name&&r.name===p.name){out.push(h);if(out.length>=n)break}}return out}
// Background updates never redraw the card while someone is typing in it.
function refreshCard(id){const m=$('modal');if(m.open&&m.dataset.card===id&&!m.contains(document.activeElement)||m.open&&m.dataset.card===id&&!/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))device(id,true)}

const bigBtn=(a,title,sub,id,cls='')=>`<button type="button" class="big ${cls}" data-a="${a}" data-id="${esc(id)}" ${cardBusy?.id===id?'disabled':''}><b>${title}</b><small>${sub}</small></button>`;
function device(id,retain=false){
 const p=printer(id);if(!p)return $('modal').close();
 if(!retain){snapshot=net=report=devFiles=null;cardMsg=null;cardConfirm='';notesOpen=''}
 const s=stateOf(id),k=kind(s),d=p.detected||{},w=wearInfo(id),pending=db.pendingIPs?.[id];
 const busyNow=cardBusy?.id===id?quickNames[cardBusy.op]+'…':'';
 const fact=(t,v,c='')=>`<div><dt>${t}</dt><dd class="${c}">${esc(v||'—')}</dd></div>`;
 const scroll=$('modal').open&&$('modal').dataset.card===id?$('modal').scrollTop:0;
 dialog(p.name||p.ip||'Drukarka',`<div class="printerCard stack">
 <div class="cardState ${busyNow?'busy':k}"><i></i><div><b>${busyNow||esc(stateText(s))}</b><p>${busyNow?'Łączenie z '+esc(p.ip)+'…':s?'Sprawdzono '+esc(ago(s.at))+(s.ok?'':' · '+esc(friendly(s.detail,p))):'Kliknij „Sprawdź”, żeby odczytać stan drukarki.'}</p></div></div>
 <dl class="facts">${fact('Adres IP',p.ip,'ip')}${fact('Model',d.model||p.inventoryModel)}${fact('Numer seryjny',p.serial||d.serial)}${fact('Firmware',d.firmware)}${fact('Grupa',p.group)}${fact('Lokalizacja',p.location)}${fact('Głowica',w?wearText(w):'')}</dl>
 <div class="row cardLinks">${btn('asNetwork','Drukuj dane sieciowe','primary',id)+btn('editDevice','Edytuj wpis','',id)}${p.ip?btn('webPanel','Panel WWW drukarki','flat',id)+btn('copyIP','Kopiuj IP','flat',id):''}${p.notes?.length?`<span class="muted">Notatka: ${esc(p.notes[0].text.slice(0,90))}</span>`:''}</div>
 <div class="bigActs">${bigBtn('qStatus','Sprawdź','stan, model, firmware',id,'primary')}${bigBtn('qLabel','Drukuj test','arkusz testowy',id)}${bigBtn('qFeed','Wysuń etykietę','jedna pusta',id)}${bigBtn('qCalibrate','Kalibruj','czujnik nośnika',id)}${bigBtn('qDiagnose','Diagnostyka','głowica, liczniki',id)}${bigBtn('asCard','Etykieta drukarki','nazwa, IP, SN, kod',id)}</div>
 ${cardMsg?.id===id?`<div class="cardMsg ${cardMsg.ok===null?'ask':cardMsg.ok?'good':'badMsg'}"><b>${esc(cardMsg.text)}</b>${cardMsg.extra?`<pre>${esc(cardMsg.extra)}</pre>`:''}</div>`:''}
 <details ${snapshot?'open':''}><summary>Ustawienia drukarki</summary><div class="stack">
  <p class="muted">Odczyt zaczernienia, prędkości, szerokości, długości i przesunięć. Z odczytu zrobisz szablon dla innych drukarek.</p>
  <div class="row">${btn('asRename','Zmień nazwę w drukarce','',id)+btn('varsOpen','Wszystkie ustawienia (podgląd i edycja)','primary',id)+btn('deviceRead','Odczytaj ustawienia','',id)+btn('applyHere','Wgraj szablon…','',id)}</div>
  ${snapshot?`<p>${esc(snapshot.detail)} · SN ${esc(snapshot.serial)}</p>${paramGrid(snapshot.values,true)}<div class="row">${btn('saveSource','Zapisz zaznaczone jako szablon','',id)}</div>
  <label>Skopiuj zaznaczone na drukarki z karty<select id="dest">${tabs.filter(t=>!t.selected.has(id)&&t.selected.size&&!t.job).map(t=>option(t.id,t.name+' · '+t.selected.size+' drukarek',active.id)).join('')||'<option value="">Najpierw zaznacz drukarki docelowe w osobnej karcie</option>'}</select></label>
  <p class="muted">Model i rozdzielczość muszą się zgadzać. Adres IP i nazwa zostają bez zmian.</p><div class="row">${btn('clone','Porównaj i skopiuj…','',id)}</div>`:''}
 </div></details>
 ${blCard(id)}
 <details ${net||pending?'open':''}><summary>Adres IP drukarki</summary><div class="stack">
  ${pending?`<p>Czeka na sprawdzenie: ${esc(pending.iface)} · ${esc(pending.desired.addr)}. Jeśli drukarka wymaga restartu, zrób go przed sprawdzeniem.</p>${btn('verifyIP','Sprawdź nowy adres i zaktualizuj wpis','primary',id)}`:''}
  <div class="row"><select id="iface" aria-label="Interfejs">${option('internal_wired','Ethernet (kabel)',net?.iface||'internal_wired')+option('wlan','Wi-Fi',net?.iface)}</select>${btn('getIP','Odczytaj adres','',id)}</div>
  ${net?`<p>${esc(net.iface)} · ${esc(net.current.protocol)} · ${esc(net.current.addr)} · SN ${esc(net.serial)}</p><div class="grid">${input('addr','Nowy adres IPv4',net.current.addr)+input('netmask','Maska',net.current.netmask)+input('gateway','Brama',net.current.gateway)}</div>${btn('writeIP','Zmień adres…','',id)}`:''}
 </div></details>
 <details ${devFiles?.id===id?'open':''}><summary>Pliki w pamięci (logo, czcionki)</summary><div class="stack">
  <div class="row">${btn('deviceFiles','Pokaż pliki','',id)+btn('filesTab','Wgraj lub usuń…','',id)}</div>
  ${devFiles?.id===id?(devFiles.files?.files?.length?`<p>${esc(devFiles.detail)}</p><div class="row">${devFiles.files.files.map(f=>`<span class="badge">E:${esc(f.name)} · ${Math.ceil(f.size/1024)} KB</span>`).join(' ')}</div>`:`<p>${esc(devFiles.detail||'Brak plików')}</p>`):''}
 </div></details>
 <details ${notesOpen===id?'open':''}><summary>Notatki i historia${p.notes?.length?' ('+p.notes.length+')':''}</summary><div class="stack">
  <div class="row"><input id="noteText" maxlength="500" placeholder="Np. wymieniona głowica, przeniesiona na halę B" aria-label="Nowa notatka">${btn('addNote','Dodaj notatkę','',id)}</div>
  ${(p.notes||[]).map((n,i)=>`<div class="log note"><span class="muted">${esc(new Date(n.at).toLocaleString('pl-PL'))}</span><span>${esc(n.text)}</span>${btn('delNote','Usuń','flat',id+'|'+i)}</div>`).join('')}
  <h4>Ostatnie operacje na tej drukarce</h4>
  ${printerHistory(p).map(h=>`<div class="log"><span class="badge ${h.result.status==='Sukces'?'ok':h.result.status==='Błąd'?'bad':''}">${esc(h.result.status||'')}</span> <span class="muted">${esc(new Date(h.at).toLocaleString('pl-PL'))}</span> ${esc(h.action)}${h.result.detail?' · '+esc(String(h.result.detail).slice(0,140)):''}</div>`).join('')||'<p class="muted">Brak zapisanych operacji.</p>'}
 </div></details>
 <details ${report?'open':''}><summary>Więcej</summary><div class="stack">
  <div class="row">${btn('qRestart',cardConfirm==='restart'+id?'Restart · potwierdź':'Restart',cardConfirm==='restart'+id?'danger':'',id)+btn('dump','Pobierz pełny raport (allcv)','',id)}</div>
  ${report?`<p>Raport może zawierać dane sieciowe i nie jest zapisywany w historii.</p>${btn('downloadReport','Zapisz raport TXT','',id)}<details><summary>Podgląd</summary><pre>${esc(report.report)}</pre></details>`:''}
 </div></details>
 </div>`,()=>{const f=document.activeElement;if(f?.tagName==='INPUT'&&$('modal').contains(f)){if(f.id==='noteText')action('addNote',id).catch(fail);return false}},'Zamknij');
 const el=$('modal');el.dataset.card=id;el.classList.add('room','cardWin');
 el.querySelector('.end [data-a=close]')?.remove();
 for(const b of el.querySelectorAll('form [data-a]'))b.type='button';
 el.scrollTop=scroll;
 el.addEventListener('close',()=>{if(el.dataset.card===id&&!el.open)delete el.dataset.card},{once:true})
}
