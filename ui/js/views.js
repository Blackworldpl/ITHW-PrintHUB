'use strict';
// Page rendering, inventory editing, network scan and the Fleet page.
let shownPage=-1;
function render(){
 if(operatorOn()&&page!==OPER_PAGE)page=OPER_PAGE;
 document.body.classList.toggle('dark',!!db.dark);
 // Page transition only when the page changes, not on every refresh of the same page.
 if(page!==shownPage){shownPage=page;const c=$('content');c.classList.remove('enter');void c.offsetWidth;c.classList.add('enter')}
 // Everyday pages first; the rest folds away under "Zaawansowane" and opens by itself when one of its pages is shown.
 const navBtn=i=>btn('page',icon(i)+pages[i]+(i===7?'<span id="liveCount"></span>':''),i===page?'active':'',i),adv=[6,3,8,1,4,AUTO_PAGE,MAP_PAGE],open=adv.includes(page)||localStorage.getItem('printhub.adv')==='1';
 $('nav').innerHTML=operatorOn()?'<small>TRYB OPERATORA</small>'+navBtn(OPER_PAGE)+'<div class="navEnd">'+btn('opUnlock','Wyjdź z trybu operatora','navGroup')+'</div>':(btn('finder','<span>Szukaj…</span><kbd>Ctrl+E</kbd>','navFind')+'<small>CODZIENNIE</small>'+[0,SETUP_PAGE,7,2,OPER_PAGE].map(navBtn).join('')+btn('advToggle',`<small>ZAAWANSOWANE</small><span class="chev">${open?'▾':'▸'}</span>`,'navGroup'+(open?' open':''))+(open?adv.map(navBtn).join(''):'')+'<div class="navEnd">'+(typeof updateFound!=='undefined'&&updateFound?btn('update','⬆ Nowa wersja '+esc(updateFound.version),'navUpdate'):'')+navBtn(5)+'</div>');
 $('over').textContent=EXTRA[page]?EXTRA[page].over():['EWIDENCJA URZĄDZEŃ','NARZĘDZIA  /  TCP','NARZĘDZIA  /  ZPL','KONFIGURACJA  /  SGD','DZIENNIK OPERACJI','PRINTHUB  /  USTAWIENIA','NARZĘDZIA  /  SERWIS','STAN DRUKAREK  /  TCP','FLOTA  /  FIRMWARE, WZORZEC, PLIKI','NOWA DRUKARKA  /  USB I SIEĆ'][page];
 $('title').textContent=pages[page];$('actions').innerHTML=EXTRA[page]?EXTRA[page].actions():[btn('scan','Skanuj sieć')+btn('import','Import CSV')+btn('add','+ Dodaj drukarkę','primary'),btn('targets','Odbiorcy · '+selected.size),btn('targets','Odbiorcy · '+selected.size),btn('exportAllT','Eksport wszystkich')+btn('read','Odczytaj ustawienia')+btn('newT','+ Nowy szablon','primary'),btn('exportH','Eksport CSV'),'',btn('targets','Odbiorcy · '+selected.size),btn('targets','Odbiorcy · '+selected.size),btn('targets','Odbiorcy · '+selected.size),btn('cfgRefresh','Szukaj drukarek USB')][page];
 $('content').innerHTML=(EXTRA[page]?EXTRA[page].view:[fleet,consoleView,labelView,templates,historyView,settings,serviceView,dashboard,fleetPage,setupView][page])();rows();bar();watchBadge();if(page===2)drawLabel();if(page===SETUP_PAGE&&Date.now()-cfg.usbAt>1500)refreshUsb(true)
}

function edit(id){
 const p=printer(id)||{},modal=$('modal');
 if(id&&!p.id)throw Error('Nie ma takiej drukarki w ewidencji.');
 delete modal.dataset.card;modal.classList.remove('cardWin');
 const fields={ip:'Adres IPv4 lub DNS',name:'Nazwa w ewidencji',inventoryModel:'Model',serial:'Numer seryjny',group:'Grupa',location:'Lokalizacja'};
 const key=k=>k==='group'?'entryGroup':k;
 const box=k=>modal.querySelector('#'+key(k));
 const initial=Object.fromEntries(Object.keys(fields).map(k=>[k,String(p[k]||'')]));
 const form=Object.entries(fields).map(([k,label])=>input(key(k),label,initial[k],'text',k==='ip'||k==='name'?'required':k==='location'?'maxlength="60"':'')).join('');
 dialog(id?'Edytuj drukarkę':'Dodaj drukarkę',`<div class="split"><p>Podaj adres i pobierz dane. Zapis zmienia tylko ewidencję PrintHUB.</p><button type="button" class="primary" id="entryFetch">Pobierz z drukarki</button></div>
 <div class="grid">${form}</div><div id="entryReading" hidden class="panel stack"></div>
 <div class="split"><button type="button" id="entryReset">Przywróć pola</button>${id?btn('delete','Usuń drukarkę','danger',id):''}</div>`,async()=>{
  const v={...p,id:id||uid()};
  for(const k of Object.keys(fields))v[k]=box(k).value.trim();
  if(!v.name||!v.ip||printers().some(x=>x.id!==id&&String(x.ip||'').toLowerCase()===v.ip.toLowerCase()))throw Error('Podaj nazwę i unikalny adres.');
  if(v.ip!==initial.ip&&Object.values(db.pendingIPs||{}).some(x=>x.desired?.addr===v.ip))throw Error('Ten adres czeka na weryfikację.');
  if(id&&db.pendingIPs?.[id]&&v.ip!==initial.ip)throw Error('Najpierw zweryfikuj wcześniejszą zmianę IP.');
  if(v.serial&&v.serial!==initial.serial&&printers().some(x=>x.id!==id&&String(x.serial||'').toUpperCase()===v.serial.toUpperCase()))throw Error('Ten numer seryjny jest już w ewidencji.');
  if(id&&(locked.has(id)||polling.has(id)||checking.has(id)))throw Error('Trwa odczyt. Zapisz za chwilę.');
  if(id&&printer(id)!==p)throw Error('Wpis zmienił się. Otwórz go ponownie.');
  if(v.ip!==initial.ip||v.serial!==initial.serial)delete v.detected;
  const before=printers();db.printers=id?before.map(x=>x.id===id?v:x):[v,...before];
  try{await save()}catch(e){db.printers=before;throw e}
  for(const t of tabs){if(id&&t.selected.has(id)&&v.ip!==initial.ip)invalidateWatch(t);if(id&&(v.ip!==initial.ip||v.serial!==initial.serial))t.last.delete(id);t.preview=null}
  if(id&&(v.ip!==initial.ip||v.serial!==initial.serial))health.delete(id);
  preview=null;if(!id)search=filter=group='';render();info('Zapisano · '+v.name)
 },'Zapisz w ewidencji');
 modal.querySelector('[data-a=delete]')?.setAttribute('type','button');
 const panel=$('entryReading');
 function resetReading(){panel.hidden=true;panel.replaceChildren();$('err').textContent=''}
 box('ip').oninput=resetReading;
 $('entryReset').onclick=()=>{for(const k in fields)box(k).value=initial[k];resetReading()};
 $('entryFetch').onclick=()=>guarded(async()=>{
  const ip=box('ip').value.trim();
  if(!ip)throw Error('Podaj adres IP lub DNS drukarki.');
  const peer=printers().find(x=>x.ip?.toLowerCase()===ip.toLowerCase());
  if(peer&&peer.id!==id)throw Error('Adres jest już przypisany do '+peer.name+'. Otwórz ten wpis.');
  if(id&&(!await waitFree([id])||checking.has(id)||locked.has(id)))throw Error('Drukarka jest zajęta.');
  if(id)locked.add(id);
  let d;
  try{d=await ticketRead({ip,serial:initial.serial},{...db.network})}finally{if(id)locked.delete(id)}
  const data={name:d.name,inventoryModel:d.model,serial:d.serial,ip:d.ip};
  for(const [k,v] of Object.entries(data))if(v&&!box(k).value.trim())box(k).value=v;
  const changes=Object.entries(data).filter(([k,v])=>v&&v!==box(k).value.trim());
  panel.hidden=false;
  panel.innerHTML=`<b>Odczyt z urządzenia</b><div>${ticketLines(d,{ip}).map(l=>esc(l)).join('<br>')}</div>
  ${changes.length?'<p>Puste pola uzupełniono. Wybierz, które istniejące wartości zastąpić.</p>':''}
  ${changes.map(([k,v])=>`<button type="button" data-use="${k}">${fields[k]} · ${esc(v)}</button>`).join('')}`;
  for(const b of panel.querySelectorAll('[data-use]'))b.onclick=()=>{const k=b.dataset.use;box(k).value=data[k];b.disabled=true;b.textContent='Użyto · '+data[k]}
 }).catch(fail)
}
function template(t={}){
 dialog('Nowy szablon',`<div class="grid">${input('tn','Nazwa',t.name||'','text','required')+input('tm','Model',t.code||t.model||'','text','required')}<label>Rozdzielczość<select id="td">${[6,8,12,24].map(v=>option(v,v+' pkt/mm',t.dpm||8)).join('')}</select></label></div><p>Puste pola pozostaną bez zmian.</p><div class="grid">${fields.map((k,i)=>i===7?`<label>Metoda druku<select id="f7">${option('','Pomiń',t.values?.[k]) + option('direct thermal','Termiczna',t.values?.[k])+option('thermal trans','Termotransferowa',t.values?.[k])}</select></label>`:input('f'+i,labels[i],t.values?.[k]??'','number',['min="0" max="30" step="any"','min="1" max="18" step="any"','min="2" max="32000"','min="1" max="32000"','min="-9999" max="9999"','min="-120" max="120"','min="-120" max="120"'][i])).join('')}</div>`,async()=>{
 const values={};fields.forEach((k,i)=>{if($('f'+i).value)values[k]=$('f'+i).value});
 if(!Object.keys(values).length)throw Error('Podaj co najmniej jeden parametr.');
 pt=uid();db.profiles.unshift({id:pt,model:$('tm').value.trim(),dpm:+$('td').value,name:$('tn').value.trim(),at:now(),values,version:1});await save();page=3;preview=null;render()
 })
}
function download(name,data){
 const el=document.createElement('a');el.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));el.download=name;document.body.append(el);el.click();el.remove();setTimeout(()=>URL.revokeObjectURL(el.href),5000)
}
function csv(name,lines){download(name,'\ufeff'+lines.map(row=>row.map(v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n'))}
function pick(a){let el=$('file');el.value='';el.accept=a==='import'?'.csv,.txt':'.zpl,.txt,.prn';el.onchange=async()=>{try{
 const file=el.files[0];if(!file)return;if(file.size>10000000)throw Error('Maksymalny rozmiar pliku to 10 MB.');
 const b=await file.arrayBuffer();let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{text=new TextDecoder('windows-1250').decode(b)}
 if(a==='open'){draft=text;render();return}
 const r=await call('inventory',{text}),items=r.items,known=new Set(printers().map(p=>p.ip.toLowerCase())),fresh=items.filter(p=>!known.has(p.ip.toLowerCase()));
 const skipped=r.skipped.length?`<p>Pominięte błędne wiersze: ${r.skipped.length}</p><pre>${esc(r.skipped.slice(0,200).map(x=>'Wiersz '+x.row+': '+x.reason).join('\n'))}</pre>`:'';
 const other=r.otherBrands?`<p>Pominięte urządzenia innych producentów: ${r.otherBrands}.</p>`:'';
 if(!fresh.length){if(skipped)return dialog('Import ewidencji','<p>Brak nowych drukarek Zebra do dodania.</p>'+skipped+other,()=>{},'OK');throw Error('Brak nowych drukarek Zebra.')}
 dialog('Import ewidencji',`<p>Nowe urządzenia: ${fresh.length}. Pominięte istniejące adresy: ${items.length-fresh.length}.</p><pre>${esc(fresh.map(p=>p.name+'   '+p.ip).join('\n'))}</pre>${skipped}${other}`,async()=>{db.printers.push(...fresh);await save();filter=group=search='';render()},'Importuj')
 }catch(e){fail(e)}};el.click()
}
function scanDialog(){
 let found=null;const p0=printers().find(p=>/^\d+\.\d+\.\d+\.\d+$/.test(p.ip)),prior=db.lastScan;
 const guess=db.scanRange||(p0?p0.ip.replace(/\.\d+$/,'.0/24'):'192.168.1.0/24');
 // Shows a scan result (fresh or remembered from the last scan) with the printers that can still be added.
 const show=(r,at)=>{
  const known=new Set(printers().map(p=>p.ip.toLowerCase()));
  found=r.printers.map(p=>({...p,known:known.has(p.ip)}));
  const fresh=found.filter(p=>!p.known);
  $('scanOut').innerHTML=`<p>${at?'Ostatni skan '+esc(new Date(at).toLocaleString('pl-PL'))+' · '+esc(r.range||'')+'. ':''}Sprawdzono ${r.scanned} adresów. Drukarki Zebra: ${found.length}, nowe: ${fresh.length}.${r.other.length?' Inne urządzenia na porcie '+esc(db.network.port)+': '+esc(r.other.join(', '))+'.':''}</p>`+(found.length?`<div class="table scanTable"><table><thead><tr><th></th><th>Adres</th><th>Model / firmware</th><th>SN / nazwa</th></tr></thead><tbody>${found.map((p,i)=>`<tr><td><input type="checkbox" class="scanPick" data-i="${i}" ${p.known?'disabled':'checked'} aria-label="Dodaj ${esc(p.ip)}"></td><td class="ip">${esc(p.ip)}${p.known?'<p class="muted">w ewidencji</p>':''}</td><td>${esc(p.model)}<p>${esc(p.firmware)} · ${esc(p.dpm)} pkt/mm</p></td><td>${esc(p.serial||'—')}<p>${esc(p.name||'')}</p></td></tr>`).join('')}</tbody></table></div>`:'')+(at?'<button type="button" id="rescan">Skanuj ponownie</button>':'');
  if($('rescan'))$('rescan').onclick=()=>{found=null;$('modal').querySelector('form').requestSubmit()};
  if(fresh.length)$('modal').querySelector('[type=submit]').textContent='Dodaj zaznaczone';else{found=null;$('modal').querySelector('[type=submit]').textContent='Skanuj'}
 };
 dialog('Skanuj sieć',`${input('range','Zakres adresów',guess,'text','required autocomplete="off"')}<p class="muted">Np. 10.20.0.0/24, 10.20.0.10-80 lub 10.20.0.10-10.20.1.40. Najwyżej 1024 adresy. Program łączy się krótko z portem ${esc(db.network.port)} każdego adresu i identyfikuje odpowiadające drukarki Zebra. Niczego na nich nie zmienia.</p><div id="scanOut"></div>`,async()=>{
  if(!found){
   await guarded(async()=>{
    const range=$('range').value.trim();if(!range)throw Error('Podaj zakres.');
    $('scanOut').innerHTML='<p>Skanowanie… to może potrwać do minuty.</p>';
    const r=await call('discover',{range,network:{...db.network}});db.scanRange=range;
    db.lastScan={at:now(),r:{...r,range}};save().catch(fail);show(db.lastScan.r);sounds.play('skan')
   });return false
  }
  const pick=[...document.querySelectorAll('.scanPick:checked')].map(x=>found[+x.dataset.i]).filter(p=>!p.known);
  if(!pick.length)throw Error('Zaznacz drukarki do dodania.');
  const at=now();
  db.printers.push(...pick.map(p=>({id:uid(),ip:p.ip,name:p.name||p.model+' '+p.ip,inventoryModel:p.model,serial:p.serial||'',group:'',detected:{model:p.model,firmware:p.firmware,dpm:p.dpm,serial:p.serial||'',at}})));
  await save();info('Dodano drukarki: '+pick.length);render()
 },'Skanuj');
 if(prior?.r?.printers)show(prior.r,prior.at)
}
// ---------------------------------------------------------------- Flota: firmware, wzorzec, pliki
// Last comparison and file listings stay visible while other operations run.
let refId='',pendingFile=null,lastReads=[],lastFiles=[];
const fwParts=v=>String(v).match(/\d+/g)?.map(Number)||[];
function fwCmp(a,b){const x=fwParts(a),y=fwParts(b);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]||0)-(y[i]||0);if(d)return d}return 0}
function firmwareGroups(){
 const groups=new Map();
 for(const p of printers()){const d=p.detected;if(!d?.firmware)continue;const g=groups.get(d.model)||{model:d.model,list:[]};g.list.push(p);groups.set(d.model,g)}
 return [...groups.values()].sort((a,b)=>a.model.localeCompare(b.model)).map(g=>{
  const versions=[...new Set(g.list.map(p=>p.detected.firmware))].sort(fwCmp).reverse();
  const target=db.firmwareTargets[g.model]||versions[0];
  return {...g,versions,target,custom:!!db.firmwareTargets[g.model],old:g.list.filter(p=>fwCmp(p.detected.firmware,target)<0)}
 })
}
function fleetPage(){
 const groups=firmwareGroups(),known=groups.reduce((n,g)=>n+g.list.length,0),old=groups.reduce((n,g)=>n+g.old.length,0),ps=targets();
 const reads=lastReads,ref=reads.find(r=>r.id===refId&&r.ok),listings=lastFiles;
 const fw=`<div class="panel stack"><div class="split"><div><h2>Wersje firmware</h2><p>Znane dla ${known} z ${printers().length} drukarek${old?` · <strong class="bad badge">nieaktualne: ${old}</strong>`:''}. Firmware zapisuje się przy każdej udanej operacji (identyfikacja, diagnostyka, odczyt).</p></div>${btn('identify','Odczytaj firmware wybranych · '+ps.length,'primary')}</div>
 ${groups.length?`<div class="table"><table><thead><tr><th>Model</th><th>Wersje w flocie</th><th>Wersja docelowa</th><th>Nieaktualne</th></tr></thead><tbody>${groups.map(g=>`<tr><td><strong>${esc(g.model)}</strong><p>${g.list.length} szt.</p></td><td>${g.versions.map(v=>`<span class="badge ${fwCmp(v,g.target)<0?'bad':'ok'}">${esc(v)} · ${g.list.filter(p=>p.detected.firmware===v).length}</span>`).join(' ')}</td><td><input class="fwTarget" data-fw="${esc(g.model)}" value="${esc(g.target)}" aria-label="Wersja docelowa ${esc(g.model)}" list="fw-${esc(g.model)}"><datalist id="fw-${esc(g.model)}">${g.versions.map(v=>`<option value="${esc(v)}">`).join('')}</datalist><p>${g.custom?'ustawiona ręcznie':'najnowsza w flocie'}</p></td><td>${g.old.length?btn('fwSelect','Wybierz · '+g.old.length,'',g.model):'—'}</td></tr>`).join('')}</tbody></table></div>`:'<p>Brak danych. Wybierz drukarki i odczytaj firmware.</p>'}</div>`;
 const cmp=`<div class="panel stack"><div class="split"><div><h2>Porównanie ze wzorcem</h2><p>Odczytuje ${fields.length} ustawień ze wszystkich wybranych drukarek i pokazuje różnice względem wzorca.</p></div><div class="row"><select id="refPick" aria-label="Drukarka wzorcowa">${option('','Wybierz wzorzec…',refId)}${ps.map(p=>option(p.id,p.name+' · '+p.ip,refId)).join('')}</select>${btn('compare','Porównaj ustawienia','primary')}</div></div>
 ${ref?compareTable(ref,reads):reads.length&&refId?'<p class="bad badge">Nie udało się odczytać wzorca.</p>':''}</div>`;
 const files=`<div class="panel stack"><div class="split"><div><h2>Pliki w pamięci drukarki</h2><p>Grafiki (GRF), czcionki TrueType i inne pliki na dysku E: (flash, zostają po restarcie) lub R: (RAM).</p></div><div class="row"><select id="fileDrive" aria-label="Dysk">${option('E','E: flash',db.fileDrive)}${option('R','R: RAM',db.fileDrive)}</select>${btn('files','Pokaż pliki')+btn('uploadFile','Wgraj grafikę lub czcionkę')+btn('eraseFile','Usuń plik','danger')}</div></div>
 ${listings.length?`<div class="table"><table><thead><tr><th>Drukarka</th><th>Wolne</th><th>Pliki</th></tr></thead><tbody>${listings.map(r=>`<tr><td><strong>${esc(r.name)}</strong><p>${esc(r.ip)}</p></td><td>${r.files?.free!=null?Math.round(r.files.free/1024)+' KB':'—'}</td><td>${r.ok?(r.files?.files?.length?r.files.files.map(f=>`<span class="badge">${esc(r.files.drive)}:${esc(f.name)} · ${Math.ceil(f.size/1024)} KB</span>`).join(' '):'Brak plików'):`<span class="bad badge">${esc(r.detail)}</span>`}${r.ok&&r.op!=='files'?`<p>${esc(r.detail)}</p>`:''}</td></tr>`).join('')}</tbody></table></div>`:''}</div>`;
 const report=`<div class="panel split"><div><h2>Raport floty</h2><p>Wszystkie ${printers().length} drukarek: model, firmware, SN, ostatni stan, głowica, licznik i tempo etykiet.</p></div><div class="row">${btn('fleetCSV','Raport CSV')+btn('fleetHTML','Raport HTML (do druku)','primary')}</div></div>`;
 return `<div class="stack">${report}${driftPanel()}${usagePanel()}${ps.length?'':empty(8,'Wybierz drukarki','Porównanie i pliki działają na wybranych drukarkach. Tabela firmware obejmuje całą ewidencję.',btn('targets','Wybierz drukarki','primary'))}${fw}${cmp}${files}</div>`
}
function compareTable(ref,reads){
 const rows=[ref,...reads.filter(r=>r!==ref)],diff=fields.map(k=>reads.filter(r=>r.ok&&r!==ref&&r.values?.[k]!==undefined&&r.values[k]!==ref.values?.[k]).length);
 const differing=reads.filter(r=>r.ok&&r!==ref&&fields.some(k=>r.values?.[k]!==undefined&&r.values[k]!==ref.values?.[k]));
 return `<p>${differing.length?`Różni się ${differing.length} z ${reads.length-1} drukarek.`:'Wszystkie odczytane drukarki mają ustawienia jak wzorzec.'} Inny model lub rozdzielczość wzorca oznacza, że szablonu nie da się na nich wdrożyć.</p>
 <div class="table cmpTable"><table><thead><tr><th>Drukarka</th>${fields.map((k,i)=>`<th title="${esc(k)}">${esc(labels[i])}${diff[i]?`<p class="bad badge">${diff[i]}</p>`:''}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr class="${r===ref?'chosen':''}"><td><strong>${esc(r.name)}</strong>${r===ref?' <span class="badge ok">wzorzec</span>':''}<p>${esc(r.model||'')} · ${esc(r.dpm||'?')} pkt/mm</p></td>${r.ok?fields.map(k=>{const v=r.values?.[k],same=v===undefined||v===ref.values?.[k];return `<td class="${same?'':'diff'}">${v===undefined?'<span class="muted">brak</span>':esc(v)}</td>`}).join(''):`<td colspan="${fields.length}"><span class="bad badge">${esc(r.detail)}</span></td>`}</tr>`).join('')}</tbody></table></div>
 <div class="row">${btn('refTemplate','Utwórz szablon z wzorca','primary')}${differing.length?btn('diffSelect','Wybierz różniące się · '+differing.length):''}</div>`
}
function refTemplate(){
 const r=lastReads.find(x=>x.id===refId&&x.ok);if(!r)throw Error('Najpierw porównaj ustawienia.');
 const values={};for(const k of fields)if(r.values?.[k]!==undefined)values[k]=r.values[k];
 const key=uid();db.profiles.unshift({id:key,name:'Wzorzec · '+r.name+' · '+new Date().toLocaleString('pl-PL'),at:now(),model:r.code||r.model,dpm:r.dpm,values,version:1,source:r.ip,sourceSerial:r.serial});
 pt=key;preview=null;page=3;return save().then(render)
}
function fileDialog(){
 let payload=null;
 dialog('Wgraj plik do drukarek',`<label>Plik (PNG, JPG, BMP, GIF lub czcionka TTF)<input id="upFile" type="file" accept=".png,.jpg,.jpeg,.bmp,.gif,.ttf,.otf" required></label><div class="grid">${input('upName','Nazwa w drukarce (bez rozszerzenia)','','text','required maxlength="16" pattern="[A-Za-z0-9_\\-]{1,16}"')}<label>Dysk<select id="upDrive">${option('E','E: flash',db.fileDrive)}${option('R','R: RAM',db.fileDrive)}</select></label></div><div id="upImage" hidden class="grid">${input('upWidth','Szerokość grafiki (pkt)','400','number','min="8" max="2400"')+input('upLevel','Próg czerni (1–254)','128','number','min="1" max="254"')}</div><canvas id="upPreview" class="upPreview" hidden></canvas><p id="upInfo" class="muted">Grafika jest zamieniana na czarno-białą (1 bit) i zapisywana jako GRF. Grafika do ok. 480 KB po konwersji, czcionka do 8 MB (duże wysyłane binarnie).</p>`,async()=>{
  if(!payload)throw Error('Wybierz plik.');
  const name=$('upName').value.trim().toUpperCase();if(!/^[A-Z0-9_-]{1,16}$/.test(name))throw Error('Nazwa: 1–16 znaków A–Z, 0–9, _ lub -.');
  if(payload.kind==='graphic')Object.assign(payload,graphicPayload());
  pendingFile={...payload,name,drive:$('upDrive').value};run('upload');return false
 },'Dalej');
 let image=null;
 const redraw=()=>{if(image){const g=graphicPayload();$('upInfo').textContent=`Grafika ${g.width} × ${g.height} pkt · ${Math.round(g.hex.length/2/1024)} KB po zapisie GRF.`}};
 const graphicPayload=()=>{
  const width=Math.max(8,Math.min(2400,Math.round(+$('upWidth').value||image.width))),height=Math.max(1,Math.round(image.height*width/image.width)),level=Math.max(1,Math.min(254,+$('upLevel').value||128));
  const c=$('upPreview');c.width=width;c.height=height;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,width,height);g.drawImage(image,0,0,width,height);
  const px=g.getImageData(0,0,width,height),rowBytes=Math.ceil(width/8),bits=new Uint8Array(rowBytes*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,lum=.299*px.data[i]+.587*px.data[i+1]+.114*px.data[i+2],a=px.data[i+3];if(a>127&&lum<level){bits[y*rowBytes+(x>>3)]|=0x80>>(x&7);px.data[i]=px.data[i+1]=px.data[i+2]=0}else px.data[i]=px.data[i+1]=px.data[i+2]=255}
  g.putImageData(px,0,0);c.hidden=false;
  if(bits.length>480000)throw Error('Grafika jest za duża. Zmniejsz szerokość.');
  return {hex:[...bits].map(b=>b.toString(16).padStart(2,'0')).join(''),rowBytes,width,height}
 };
 $('upWidth').oninput=$('upLevel').oninput=()=>{try{redraw()}catch(e){fail(e)}};
 $('upFile').onchange=async()=>{
  const f=$('upFile').files[0];payload=null;image=null;$('upImage').hidden=true;$('upPreview').hidden=true;if(!f)return;
  $('upName').value=f.name.replace(/\.[^.]+$/,'').toUpperCase().replace(/[^A-Z0-9_-]/g,'_').slice(0,16);
  try{
   if(/\.(ttf|otf)$/i.test(f.name)){
    const b=new Uint8Array(await f.arrayBuffer());if(b.length>8*1048576)throw Error('Czcionka jest za duża (najwyżej 8 MB).');
    payload={kind:'font',hex:[...b].map(x=>x.toString(16).padStart(2,'0')).join('')};$('upInfo').textContent=`Czcionka ${Math.round(b.length/1024)} KB, zapis jako .TTF.`;return
   }
   const url=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(f)});
   image=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(Error('Nie można odczytać obrazu.'));i.src=url});
   $('upWidth').value=Math.min(image.width,800);$('upImage').hidden=false;payload={kind:'graphic'};redraw()
  }catch(e){fail(e)}
 }
}
function eraseDialog(){
 const names=[...new Set(lastFiles.filter(r=>r.files?.files).flatMap(r=>r.files.files.map(f=>f.name)))].sort();
 dialog('Usuń plik z drukarek',`<div class="grid">${input('erName','Plik z rozszerzeniem, np. LOGO.GRF','','text','required list="erList" autocomplete="off"')}<label>Dysk<select id="erDrive">${option('E','E: flash',db.fileDrive)}${option('R','R: RAM',db.fileDrive)}</select></label></div><datalist id="erList">${names.map(n=>`<option value="${esc(n)}">`).join('')}</datalist><p class="muted">Bez symboli wieloznacznych. Program sprawdza listę plików przed i po usunięciu. Dyski wbudowane (Z:, B:) są niedostępne.</p>`,async()=>{
  const file=$('erName').value.trim().toUpperCase();if(!/^[A-Z0-9_-]{1,16}\.[A-Z0-9]{1,3}$/.test(file))throw Error('Podaj pełną nazwę pliku, np. LOGO.GRF.');
  pendingFile={file,drive:$('erDrive').value};run('erase');return false
 },'Dalej',true)
}
