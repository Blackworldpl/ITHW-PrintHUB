'use strict';
// Settings templates, cloning, upkeep dialogs (media, CSV print, scanner check) and template import.
function paramName(k){return labels[fields.indexOf(k)]||k}
function paramGrid(values,selectable=false){
 return '<div class="paramGrid">'+fields.map((k,i)=>{
  const present=values?.[k]!=null;
  if(!present&&!selectable)return '';
  return `<label class="param ${!present?'unavailable':''}">${selectable?`<input type="checkbox" data-field="${k}" ${!present?'disabled':i<4?'checked':''}>`:''}<span>${esc(labels[i])}<strong>${present?esc(values[k]):'Brak odczytu'}</strong></span></label>`
 }).join('')+'</div>'
}
function diffView(){
 if(!preview)return '';
 const changes=targets().filter(p=>preview.get(p.id)?.changed>0);
 return `<div class="panel stack"><div class="split"><h3>Plan zmian · ${changes.length} z ${selected.size} drukarek</h3>${btn('diffCsv','Eksport CSV')}</div>
 <div class="table"><table><thead><tr><th>Drukarka / SN</th><th>Parametr</th><th>Obecnie</th><th>Po zmianie</th></tr></thead><tbody>
 ${targets().map(p=>{
 const x=preview.get(p.id);if(!x)return '';
 const changed=Object.keys(x.requested).filter(k=>Number.isFinite(+x.requested[k])?+x.requested[k]!==+x.values[k]:x.values[k]!==x.requested[k]);
 const who=`<td>${esc(p.name||p.ip)}<p>${esc(p.ip)} · ${esc(x.serial)}</p></td>`;
 return changed.length?changed.map(k=>`<tr>${who}<td>${esc(paramName(k))}</td><td>${esc(x.values[k])}</td><td><strong>${esc(x.requested[k])}</strong></td></tr>`).join(''):`<tr>${who}<td colspan="3">Bez zmian</td></tr>`
 }).join('')}</tbody></table></div>
 <div class="split"><p>Kopia powstanie przed wysłaniem. Zgodne urządzenia zostaną pominięte.</p>${changes.length?btn('apply',profile()?.backup?'Przywróć ustawienia':'Zastosuj zmiany','primary'):''}</div></div>`
}
function templates(){
 const t=profile(),list=db.profiles.filter(x=>!x.backup),copies=db.profiles.filter(x=>x.backup);
 const options=arr=>arr.map(x=>option(x.id,x.name+' · '+x.model+' · '+x.dpm+' pkt/mm',pt)).join('');
 return `<div class="stack"><div class="panel stack">
 <div class="split"><div><h2>Klonowanie</h2><p>Odczytaj źródło, wybierz pola i porównaj je z odbiorcami.</p></div>${btn('source','Wybierz źródło','primary')}</div>
 <div class="row">${btn('targets','Odbiorcy · '+selected.size)+btn('ipPlan','Plan adresów IP')+btn('ipVerify','Zweryfikuj IP')+btn('importT','Import JSON')}</div></div>
 <div class="panel stack"><label>Szablon lub kopia ustawień<select id="template">${option('','Wybierz…',pt)}<optgroup label="Szablony">${options(list)}</optgroup><optgroup label="Kopie przed zmianą">${options(copies)}</optgroup></select></label>
 ${t?`<div class="split"><strong>${esc(t.name)}</strong><p>${esc(t.model)} · ${esc(t.dpm)} pkt/mm</p></div>
 ${t.backup?`<p>Przywracanie wyłącznie na urządzeniu o SN ${esc(t.serial)}.</p>`:''}
 ${paramGrid(t.values)}<div class="row">${(t.backup?'':btn('copy','Powiel / edytuj')+btn('exportT','Eksport JSON'))+btn('removeT','Usuń','danger')+(t.backup?btn('restore','Porównaj z oryginałem','primary push'):btn('preview','Porównaj','primary push'))}</div>`:'<p>Wybierz zapisany szablon lub kopię sprzed zmiany.</p>'}
 </div>${t?diffView():''}${!preview&&results.some(r=>r.op==='preview'&&!r.ok&&r.templateId===pt)?`<div class="panel split"><p>Nie wszystkie cele przeszły kontrolę. Wdrożenie zablokowane.</p>${btn('results','Sprawdź błędy')}</div>`:''}</div>`
}
function sourcePicker(){
 if(!printers().length)throw Error('Dodaj drukarkę do ewidencji.');
 dialog('Drukarka źródłowa',`<p>Wybierz urządzenie, którego ustawienia chcesz skopiować. Odczyt nie zmienia konfiguracji.</p><input id="sq" type="search" placeholder="Nazwa, IP, grupa, model, SN"><select id="srcId" size="8"></select>`,async()=>{
  const id=$('srcId').value;if(!printer(id))throw Error('Wybierz jedną drukarkę.');
  if(locked.has(id)||polling.has(id))throw Error('Drukarka zajęta.');
  await single('deviceRead',id);return false
 },'Odczytaj parametry');
 const filter=()=>{$('srcId').innerHTML=printers().filter(p=>text(p).includes($('sq').value.trim().toLowerCase())).map(p=>option(p.id,(p.name||p.ip)+' · '+p.ip+' · '+(p.inventoryModel||''))).join('');if($('srcId').options.length===1)$('srcId').selectedIndex=0};
 $('sq').oninput=filter;filter();$('sq').focus()
}
function selectedFields(){
 const values={};
 for(const el of $('modal').querySelectorAll('[data-field]:checked'))if(!el.disabled)values[el.dataset.field]=snapshot.values[el.dataset.field];
 if(!Object.keys(values).length)throw Error('Wybierz co najmniej jeden dostępny parametr.');
 return values
}
function exportPlan(){
 const rows=[['Nazwa','IP','SN','Parametr','Obecnie','Po zmianie']];
 for(const p of targets()){
 const x=preview.get(p.id);
 for(const k of Object.keys(x.requested))rows.push([p.name,p.ip,x.serial,k,x.values[k],x.requested[k]])
 }
 csv('PrintHUB-plan.csv',rows)
}
function mediaWizard(){
 const ps=targets();if(!ps.length)return picker();
 const [w,h]=labelSize();
 dialog('Kreator nośnika · '+ps.length+' drukarek',`<p>Ustawia rodzaj nośnika, metodę druku i format, zapisuje go (^JUS), opcjonalnie kalibruje i drukuje arkusz testowy. Każde ustawienie jest sprawdzane odczytem.</p>
 <div class="grid"><label>Rodzaj nośnika<select id="mwType">${option('gap/notch','Etykiety z przerwą (gap/notch)','gap/notch')+option('mark','Czarny znacznik (mark)','')+option('continuous','Ciągły (paragon, bez przerw)','')}</select></label>
 <label>Metoda druku<select id="mwMethod">${option('direct thermal','Termiczny bezpośredni (bez taśmy)','')+option('thermal trans','Termotransferowy (z taśmą)','')}</select></label>
 ${input('mwWidth','Szerokość etykiety (mm)',w>=10&&w<=220?w:100,'number','min="10" max="220" step="0.1"')+input('mwLength','Długość etykiety (mm)',h>=5&&h<=1000?h:50,'number','min="5" max="1000" step="0.1"')}</div>
 <div class="row"><label class="row"><input type="checkbox" id="mwCal" checked> Kalibracja po zmianie (wysunie kilka etykiet)</label><label class="row"><input type="checkbox" id="mwTest" checked> Drukuj arkusz testowy</label></div>
 ${ps.length>1?input('count','Potwierdź, wpisując liczbę drukarek ('+ps.length+')'):''}`,async()=>{
  if(ps.length>1&&$('count').value!==String(ps.length))throw Error('Liczba drukarek nie pasuje.');
  const media={type:$('mwType').value,method:$('mwMethod').value,widthMm:+$('mwWidth').value,lengthMm:+$('mwLength').value,calibrate:$('mwCal').checked},test=$('mwTest').checked;
  if(!(media.widthMm>=10&&media.widthMm<=220)||!(media.lengthMm>=5&&media.lengthMm<=1000))throw Error('Szerokość 10–220 mm, długość 5–1000 mm.');
  $('modal').close();await batch(ps,{op:'media',network:{...db.network},media});
  const ok=new Set(results.filter(r=>r.ok).map(r=>r.id));
  if(test&&ok.size){await new Promise(r=>setTimeout(r,media.calibrate?6000:500));await batch(ps.filter(p=>ok.has(p.id)),{op:'label',network:{...db.network},label:{...labelRequest(),width:Math.min(220,Math.max(20,media.widthMm)),height:Math.min(500,Math.max(15,media.lengthMm))},printedAt:stamp()})}
  return false
 },'Ustaw nośnik')
}
// Print from CSV: the console editor holds the ZPL template with {kolumna} fields, one label per CSV row.
function csvPrint(){
 const ps=targets();if(ps.length!==1)throw Error('Druk z CSV idzie na jedną drukarkę. Wybierz dokładnie jedną.');
 const p=ps[0];let merged=null;
 dialog('Druk z CSV · '+(p.name||p.ip),`<p>Szablonem jest skrypt z edytora. Pola w nawiasach klamrowych, np. <code>{Lokalizacja}</code>, zostaną zastąpione wartościami z kolumn o tej samej nazwie. Znaki ^ i ~ w danych są zamieniane na spację.</p>
 <label>Plik CSV (pierwszy wiersz to nazwy kolumn)<input id="csvFile" type="file" accept=".csv,.txt" required></label><div id="csvInfo" class="muted"></div>`,async()=>{
  if(!merged)throw Error('Wybierz plik CSV.');
  const labels=merged.zpl.split(/(?<=\^XZ)\s*/).filter(x=>x.trim()),chunks=[];let cur='',n=0;
  for(const l of labels){if(cur&&(n>=200||cur.length+l.length>800000)){chunks.push(cur);cur='';n=0}cur+=(cur?'\r\n':'')+l;n++}if(cur)chunks.push(cur);
  if(locked.has(p.id)||polling.has(p.id))throw Error('Drukarka jest zajęta.');
  locked.add(p.id);let sent=0;
  try{for(const [i,zpl] of chunks.entries()){const r=await execute({op:'print',printer:p,network:{...db.network},zpl});sent+=r.printed||0;info('Druk z CSV · '+sent+' / '+merged.count+' · paczka '+(i+1)+' z '+chunks.length)}}
  catch(e){db.history.unshift({id:uid(),at:now(),action:operations.print,result:{name:p.name,ip:p.ip,status:'Błąd',detail:'Wysłano '+sent+' z '+merged.count+' · '+e}});trimLog();await save();throw Error('Przerwano po '+sent+' z '+merged.count+' etykiet: '+e)}
  finally{locked.delete(p.id)}
  db.history.unshift({id:uid(),at:now(),action:operations.print,result:{name:p.name,ip:p.ip,status:'Sukces',detail:'Wysłano '+sent+' etykiet z CSV'}});trimLog();await save();info('Wysłano '+sent+' etykiet');
 },'Drukuj');
 $('csvFile').onchange=async()=>{try{merged=null;const f=$('csvFile').files[0];if(!f)return;if(f.size>8e6)throw Error('Plik większy niż 8 MB.');
  merged=await call('merge_labels',{template:draft,text:await readText(f)});
  $('csvInfo').innerHTML=`<p><b>${merged.count}</b> etykiet · kolumny: ${merged.headers.map(esc).join(', ')}${merged.replaced?' · zamienione znaki ^/~: '+merged.replaced:''}</p><details open><summary>Pierwsza etykieta</summary><pre>${esc(merged.first)}</pre></details>`;
  $('modal').querySelector('[type=submit]').textContent='Drukuj '+merged.count+' etykiet'}catch(e){merged=null;$('csvInfo').textContent=String(e.message||e)}}
}
async function readText(f){const b=new Uint8Array(await f.arrayBuffer());try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return new TextDecoder('windows-1250').decode(b)}}
// Scanner check: a USB/Bluetooth scanner types the code and Enter. QR (code ip name) and Code 128 (code) of each test sheet are matched to its print.
function proofScan(code){
 code=String(code).trim();if(!code)return null;const id=code.split(/\s+/)[0],p=db.printProofs.find(x=>x.code===id);if(!p)return {ok:false,text:code.slice(0,40)+' · nie pasuje do żadnego wydruku'};
 if(code.includes(' ')){p.qrOk=proofMatch(code,p.code)}else p.barcodeOk=code===p.code;
 if(p.qrOk&&p.barcodeOk){p.outcome=p.frameOk===false?'Do poprawy':'Zaliczony';p.checkedAt=now()}
 return {ok:true,text:(p.name||p.ip)+' · '+p.code+' · '+(code.includes(' ')?'QR':'Code 128')+' OK'+(p.qrOk&&p.barcodeOk?' · komplet':'')}
}
function scanProofs(){
 dialog('Kontrola wydruków skanerem',`<p>Zeskanuj QR i Code 128 z arkuszy testowych. Każdy skan od razu przypisuje się do wydruku. Komplet (oba kody) oznacza wydruk jako zaliczony.</p>${input('scanIn','Skan','', 'text','autocomplete="off"')}<div id="scanLog" class="stack"></div>`,async()=>{await save();render()},'Zakończ');
 const el=$('scanIn');el.focus();el.onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();const r=proofScan(el.value);el.value='';if(r)$('scanLog').insertAdjacentHTML('afterbegin',`<div class="log"><span class="badge ${r.ok?'ok':'bad'}">${r.ok?'OK':'?'}</span> ${esc(r.text)}</div>`)}
}
function validTemplate(x){return x&&!x.backup&&typeof x.model==='string'&&typeof x.name==='string'&&[6,8,12,24].includes(x.dpm)&&x.values&&Object.keys(x.values).length&&!Object.keys(x.values).some(k=>!fields.includes(k)||!['number','string'].includes(typeof x.values[k]))}
function importTemplate(){
 const el=$('file');el.value='';el.accept='.json';
 el.onchange=async()=>{
 try{
 const file=el.files[0];if(!file)return;
 if(file.size>2097152)throw Error('Maksymalny rozmiar pliku szablonów wynosi 2 MB.');
 const x=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
 if(Array.isArray(x)){
  const ok=x.filter(validTemplate);if(!ok.length)throw Error('Plik nie zawiera obsługiwanych szablonów.');
  for(const t of ok)db.profiles.push({id:uid(),name:db.profiles.some(p=>p.name===t.name)?t.name+' (import)':t.name,model:t.model,dpm:t.dpm,values:{...t.values},at:now()});
  await save();render();return info('Zaimportowano szablony: '+ok.length+(x.length>ok.length?' · pominięte: '+(x.length-ok.length):''))
 }
 if(!validTemplate(x))throw Error('Nieobsługiwany szablon. Sprawdź model, rozdzielczość i pola.');
 template(x)
 }catch(e){fail(e)}
 };el.click()
}
