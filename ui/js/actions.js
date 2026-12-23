'use strict';
// Batch operations, the action dispatcher and global input handlers.
function run(op){
 let ps=targets();if(!ps.length)return picker();
 let request={op,network:{...db.network}},message='';
 if(op==='console'){let ed=$('draft');request.text=draft.slice(ed.selectionStart,ed.selectionEnd)||draft;if(!request.text.trim())throw Error('Puste polecenie');message=request.text.slice(0,800)}
 if(op==='label'){request.label=labelRequest();request.printedAt=stamp();const l=request.label;message='Po jednej etykiecie · '+(l.width?l.width+' × '+l.height+' mm':'format z drukarki')+' · '+({auto:'orientacja automatyczna',landscape:'poziomo',portrait:'pionowo'})[l.orientation]}
 if(op==='feed')message='Wysunięcie jednej pustej etykiety na każdym urządzeniu.';
 if(op==='printConfig'||op==='printNetwork')message='Wydruk raportu na każdym urządzeniu. Raport może zawierać dane sieciowe.';
 if(op==='sensor')message='Seria ZT. Drukarka może skalibrować czujniki i wysunąć kilka etykiet.';
 if(op==='calibrate')message='Kalibracja może spowodować wysunięcie kilku etykiet.';
 if(op==='diagnose')request.wearLimitKm=wearLimit();
 if(op==='rename')message='Nazwa z ewidencji trafi do drukarki (device.friendly_name). Polskie znaki zostaną zamienione na łacińskie, a zapis jest sprawdzany odczytem.\n'+ps.slice(0,12).map(p=>p.ip+' → '+(p.name||'(brak nazwy)')).join('\n')+(ps.length>12?'\n…':'');
 if(op==='clock'){request.utcOffsetMin=-new Date().getTimezoneOffset();message='Data i godzina z tego komputera ('+new Date().toLocaleString('pl-PL')+'). Drukarki bez zegara zgłoszą błąd.'}
 if(op==='restart'){request.waitS=150;message='Drukarki zrestartują się. Trwający wydruk zostanie przerwany. Aplikacja czeka do 150 s na powrót każdej z nich i sprawdza numer seryjny.'}
 if(op==='files')request.drive=db.fileDrive;
 if(op==='upload'||op==='erase'){
  const f=pendingFile;pendingFile=null;if(!f)throw Error('Wybierz plik.');Object.assign(request,f);
  message=op==='upload'?`Zapis ${f.drive}:${f.name}.${f.kind==='font'?'TTF':'GRF'} (${Math.ceil(f.hex.length/2/1024)} KB). Plik o tej nazwie zostanie nadpisany.`:`Usunięcie ${f.drive}:${f.file} z każdej drukarki.`
 }
 if(op==='compare'){if(!refId||!ps.some(p=>p.id===refId))throw Error('Wybierz wzorzec spośród wybranych drukarek.');if(ps.length<2)throw Error('Wybierz co najmniej dwie drukarki.');request.op='read';return batch(ps,request)}
 if(op==='preview'||op==='apply'){
 request.template=structuredClone(profile());if(!request.template)throw Error('Wybierz szablon.');
 if(op==='apply'){
 if(!preview||preview.size!==ps.length||ps.some(p=>!preview.has(p.id)))throw Error('Ponownie porównaj wszystkie urządzenia.');
 ps=ps.filter(p=>preview.get(p.id).changed>0);
 if(!ps.length)throw Error('Brak zmian do wysłania.');
 message=ps.map(p=>p.name+' · '+preview.get(p.id).detail).join('\n')
 }}
 if(!message)return batch(ps,request);
 const verify=op==='console'||op==='apply'||ps.length>1;
 dialog(active.name+' · '+operations[op],`<p>Odbiorcy (${ps.length})</p><pre>${esc(ps.map(p=>p.name+' · '+p.ip).join('\n'))}</pre><pre>${esc(message)}</pre>${verify?input('count','Potwierdź, wpisując liczbę urządzeń ('+ps.length+')'):''}`,async()=>{
 if(verify&&$('count').value!==String(ps.length))throw Error('Liczba urządzeń nie pasuje.');
 $('modal').close();await batch(ps,request)
 },'Potwierdź wysyłkę',true)
}
async function batch(ps,request){
 if(busy)return;
 // Background status reads finish within seconds; wait for them only when one is running, so the batch stays tied to this tab.
 if(ps.some(p=>polling.has(p.id))){const tab=active;if(!await waitFree(ps.map(p=>p.id)))throw Error('Trwa odczyt stanu. Spróbuj ponownie za chwilę.');if(active!==tab||busy)return info('Operację wstrzymano, bo w międzyczasie zmieniono kartę. Uruchom ją ponownie.')}
 if(ps.some(p=>locked.has(p.id)))throw Error('Co najmniej jedna drukarka jest zajęta w innej karcie.');
 const owner=active,job={done:0,total:ps.length,cancel:false};owner.job=job;
 ps.forEach(p=>locked.add(p.id));busy=true;results=[];owner.results=results;bar();
 const op=request.op,previous=preview,plans=new Map();preview=null;owner.preview=null;
 try{
 if(op==='apply'){
 for(const p of ps){const r=previous.get(p.id);db.profiles.unshift({id:uid(),name:p.name+' · '+new Date().toLocaleString('pl-PL'),at:now(),printerId:p.id,model:r.model,dpm:r.dpm,serial:r.serial,values:r.values,backup:true})}
 await save()
 }
 const queue=[...ps];
 async function worker(){
 while(queue.length&&!job.cancel){
 const p=queue.shift();let r;
 try{
 const raw=op==='netTicket'?await ticketSend(p,request.network,job):await execute({...request,printer:p,before:previous?.get(p.id)||null});
 if(op==='preview'){
 if(!raw.serial||[...plans.values()].some(x=>x.serial===raw.serial))throw Error('Brak lub duplikat numeru seryjnego celu.');
 plans.set(p.id,raw);
 }
 if(raw.test)db.printProofs.unshift({id:uid(),code:raw.test,printerId:p.id,name:p.name,ip:p.ip,at:now()});
 r={...raw,ok:true,status:raw.attention?'Wymaga uwagi':raw.state||'Sukces'};noteDevice(p,r)
 }catch(e){r={ok:false,status:'Błąd',detail:String(e)}}
 Object.assign(r,{op,templateId:request.template?.id,ip:p.ip,name:p.name,id:p.id,at:now(),action:operations[op],key:uid()});owner.results.push(r);
 if(['diagnose','status','calibrate','sensor'].includes(op))recordState(owner,p,{...r,state:r.state||(r.ok?'Niepotwierdzony':'Brak odczytu'),attention:!!r.attention||!r.state});
 const {response,...saved}=r;db.history.unshift({id:r.key,at:r.at,action:r.action,result:saved});trimLog();job.done++;bar()
 }}
 await Promise.all(Array.from({length:Math.min(parallel(),job.total)},worker));
 if(op==='read')lastReads=owner.results.slice();
 if(['files','upload','erase'].includes(op))lastFiles=owner.results.slice();
 if(op==='preview'&&plans.size===job.total){owner.preview=plans;if(active===owner)preview=plans}
 await save();
 info(owner.name+' · '+job.done+' z '+job.total+' · Błędy: '+owner.results.filter(r=>!r.ok).length);if(!job.cancel)sounds.forResults(op,owner.results)
 }finally{owner.job=null;ps.forEach(p=>locked.delete(p.id));if(active===owner){busy=false;render()}else tabStrip()}
 
}
function showResults(){
 dialog('Wyniki operacji',`<div class="row"><input type="checkbox" id="badOnly"> Tylko błędy</div><div id="loglist">${logs(results)}</div>`,()=>choose(results.filter(r=>!r.ok).map(r=>r.id)),'Wybierz błędne')
}
function sets(){
 dialog('Zestawy drukarek',`<label>Wybierz zestaw<select id="saved">${option('','Nowy zestaw','')}${Object.keys(db.selectionSets).map(k=>option(k,k)).join('')}</select></label>${input('setName','Zapisz bieżący wybór pod nową nazwą')}<p>Wybrano ${selected.size} urządzeń.</p>`,async()=>{
 let name=$('setName').value.trim();if(name){
 if(!selected.size||Object.hasOwn(db.selectionSets,name)||name==='__proto__')throw Error('Wybierz urządzenia i nową nazwę.');
 db.selectionSets[name]=[...selected];await save()
 }else if($('saved').value)choose(db.selectionSets[$('saved').value]);else throw Error('Wybierz zestaw lub podaj nazwę.')
 },'Zastosuj')
}
function paste(){
 let found=[];
 dialog('Dopasuj nazwy, IP lub numery seryjne','<textarea id="paste" placeholder="Jeden wpis w wierszu"></textarea><pre id="matched"></pre>',()=>{if(!found.length)throw Error('Brak dopasowań.');choose(found)},'Wybierz dopasowane');
 $('paste').oninput=()=>{found=[];$('matched').textContent=$('paste').value.split(/[\n,;\t]+/).map(s=>s.trim().toLowerCase()).filter(Boolean).map(s=>{const m=printers().filter(p=>[p.name,p.ip,p.serial].some(v=>v?.toLowerCase()===s));if(m.length===1)found.push(m[0].id);return s+' → '+(m.length===1?m[0].ip:m.length?'niejednoznaczne':'brak')}).join('\n')}
}

async function action(a,id){
 if(a==='close')return $('modal').close();
 if(exclusive)return;
 if(tabAction(a,id))return;
 if(a==='cancel'){if(active.job)active.job.cancel=true;bar();return}
 if(locked.size&&['edit','delete','saveNet','removeT','device','update'].includes(a))throw Error('Poczekaj na zakończenie operacji sieciowych.');
 if(busy)return info('Poczekaj na zakończenie operacji lub ją anuluj.');
 if(Object.hasOwn(operations,a))return run(a);
 if(a.startsWith('cfg'))return setupAction(a,id);
 if(/^(op|hot|br|mp|cli)[A-Z]/.test(a))return extrasAction(a,id);
 if(/^as[A-Z]/.test(a))return assetAction(a,id);
 switch(a){
 case 'page':page=+id;break;
 case 'startWatch':case 'refreshWatch':{
  if(!selected.size)return picker();
  const w=watchOf(active);if(w.reading)return;
  if($('interval'))w.interval=+$('interval').value;
  if(a==='startWatch')w.running=true;
  clearTimeout(w.timer);return scan(active)
 }
 case 'stopWatch':stopWatch(active);return refreshWatch(active);
 case 'watchFilter':watchOf(active).filter=id;return refreshWatch(active);
 case 'watchToTab':{const ids=targets().filter(p=>['lost','attention'].includes(kind(last.get(p.id)))).map(p=>p.id);if(!ids.length)throw Error('Brak drukarek z problemem.');const t=makeTab(uniqueName('Do naprawy · '+ids.length),ids);t.page=6;tabs.push(t);switchTab(t);return}
 case 'mediaWizard':return mediaWizard();
 case 'csvPrint':return csvPrint();
 case 'scanProofs':return scanProofs();
 case 'exportAllT':{const list=db.profiles.filter(t=>!t.backup).map(({name,model,dpm,values})=>({name,model,dpm,values}));if(!list.length)throw Error('Brak szablonów do eksportu.');return download('PrintHUB-szablony.json',JSON.stringify(list,null,2))}
 case 'forceSave':revision=+id;$('modal').close();await save();return info('Zapisano Twoją wersję danych')
 case 'relocate':{const path=$('sharePath').value.trim();if(!path)throw Error('Podaj ścieżkę folderu.');await writes;const r=await call('relocate',{path});info('Dane: '+r);return setTimeout(()=>location.reload(),600)}
 case 'relocateLocal':{await writes.catch(()=>{});await call('relocate',{path:null});return location.reload()}
 case 'saveSchedule':{const t=$('scTime').value;if(!/^\d{2}:\d{2}$/.test(t))throw Error('Podaj godzinę.');db.schedule={...db.schedule,enabled:$('scOn').checked,time:t,scope:$('scScope').value};if(db.schedule.time!==t)db.schedule.last='';await save();return info(db.schedule.enabled?'Harmonogram: codziennie o '+t:'Harmonogram wyłączony')}
 case 'scheduleNow':{if(scheduleRunning)throw Error('Diagnostyka wg harmonogramu już trwa.');if(!scheduleScope().length)throw Error('Zakres harmonogramu jest pusty.');info('Diagnostyka wg harmonogramu · start');await scheduleTick(true);return render()}
 case 'fleetCSV':return fleetReportCsv();
 case 'fleetHTML':return fleetReportHtml();
 case 'saveAlerts':{
  const url=$('alHook').value.trim(),cool=+$('alCool').value;
  if(url&&!/^https:\/\/[^\s/?#]+/.test(url))throw Error('Adres webhooka musi zaczynać się od https://');
  if(!Number.isInteger(cool)||cool<1||cool>1440)throw Error('Przerwa: 1–1440 minut.');
  db.alerts={desktop:$('alDesktop').checked,sound:$('alSound').checked,recovery:$('alRecovery').checked,webhook:url,format:$('alFormat').value,cooldownMin:cool};
  await save();return info('Zapisano ustawienia alarmów')}
 case 'testAlert':{
  const a=db.alerts,m=alertMessage([{type:'bad',p:{name:'Próbna drukarka',ip:'192.0.2.10'},r:{state:'Brak nośnika',detail:'To jest próbny alarm z PrintHUB.'}}]),done=[];
  if(a.sound)sounds.play('alarm',true);
  if(a.desktop){await call('notify',{title:'PrintHUB · '+m.title,body:m.lines[0]});done.push('powiadomienie Windows')}
  if(a.webhook){await call('webhook',{url:a.webhook,format:a.format,title:'PrintHUB · próba · '+m.title,lines:m.lines});done.push('webhook')}
  return info(done.length?'Wysłano: '+done.join(', '):'Włącz powiadomienie Windows albo podaj webhook i zapisz.')}
 case 'watchCSV':return csv('PrintHUB-alerty.csv',[['Data','Drukarka','IP','Poprzedni stan','Stan','Opis'],...watchOf(active).events.map(e=>[e.at,e.name,e.ip,e.from,e.to,e.detail])]);
 case 'serviceBad':return choose(diagnoses().filter(x=>attention(x.r)).map(x=>x.p.id));
 case 'serviceCSV':{const rows=diagnoses().filter(x=>x.r).map(x=>reportData(x.r));if(rows.length)return csv('PrintHUB-serwis.csv',[rows[0].map(x=>x[0]),...rows.map(row=>row.map(x=>x[1]))]);return}
 case 'report':case 'reportTXT':return reportAction(a,id);
 case 'singleService':{const t=makeTab(uniqueName(printer(id).name||printer(id).ip),[id]);t.page=6;tabs.push(t);$('modal').close();switchTab(t);return run('diagnose')}
 case 'blSave':case 'blCheck':case 'blRestore':case 'blReplace':return blAction(a,id);
 case 'blFleet':return blFleetRun().then(r=>{if(r?.bad.length)sounds.play('uwaga');info(r.bad.length?'Zmiany w '+r.bad.length+' drukarkach.':'Wszystkie ustawienia zgodne z kopiami.')});
 case 'blSaveAll':return dialog('Zapisać kopie wszystkich drukarek?',`<p>Program odczyta ustawienia z ${printers().filter(p=>p.ip).length} drukarek i zapisze je jako wzorzec. Poprzednie kopie zostaną zastąpione.</p>`,async()=>{$('modal').close();const r=await blFleetSaveAll();info('Zapisano kopie: '+r.ok+(r.fail?', bez odpowiedzi: '+r.fail:''));render();return false},'Zapisz kopie');
 case 'varsOpen':return varsOpen(printer(id));
 case 'vxSave':return vxSave();
 case 'vxLoadAll':return vxLoad(vx.names);
 case 'vxDownload':return vxDownload();
 case 'vxAdminCheck':return vxAdmin('check');
 case 'vxAdminSet':return vxAdmin('set');
 case 'adminPwSave':return adminPwSave();
 case 'adminPwClear':return adminPwClear();
 case 'device':return device(id);
 case 'usbDiag':return usbDiag();
 case 'usbCopy':return copyText(lastUsbReport,'Skopiowano raport USB. Wklej go w rozmowie albo mailu.');
 case 'usbSave':return download('PrintHUB-diagnostyka-USB.txt',lastUsbReport);
 case 'advToggle':localStorage.setItem('printhub.adv',localStorage.getItem('printhub.adv')==='1'?'0':'1');break;
 case 'autoNow':if(autoRunning)throw Error('Sprawdzanie już trwa.');info('Sprawdzanie wszystkich drukarek…');autoCheck(true).catch(fail);return render();
 case 'qStatus':case 'qLabel':case 'qFeed':case 'qCalibrate':case 'qDiagnose':case 'qRestart':return quick(quickOps[a],id);
 case 'update':return updater();
 case 'finder':return finder();
 case 'webPanel':return call('open_page',{page:'printer',ip:printer(id).ip});
 case 'copyIP':return copyText(printer(id).ip,'Skopiowano adres '+printer(id).ip);
 case 'addNote':{const p=printer(id),t=$('noteText').value.trim();if(!t)throw Error('Wpisz treść notatki.');p.notes=[{at:now(),text:t.slice(0,500)},...(p.notes||[])].slice(0,50);notesOpen=id;await save();return device(id,true)}
 case 'delNote':{const [pid,i]=id.split('|'),p=printer(pid);if(!p?.notes?.[+i])return;p.notes.splice(+i,1);if(!p.notes.length)delete p.notes;notesOpen=pid;await save();return device(pid,true)}
 case 'editDevice':return edit(id);
 case 'dump':case 'ip':case 'getIP':case 'writeIP':case 'verifyIP':case 'saveSource':case 'clone':case 'openOne':case 'downloadReport':case 'deviceRead':case 'applyHere':case 'deviceFiles':case 'filesTab':return single(a,id);
 case 'add':case 'edit':return edit(id);
 case 'delete':return dialog('Usunąć drukarkę?',esc(printer(id).name),async()=>{db.printers=printers().filter(p=>p.id!==id);for(const t of tabs){if(t.selected.delete(id))invalidateWatch(t);t.last.delete(id)}selected.delete(id);last.delete(id);preview=null;for(let k in db.selectionSets)db.selectionSets[k]=db.selectionSets[k].filter(x=>x!==id);await save();render()},'Usuń',true);
 case 'fav':printer(id).favorite=!printer(id).favorite;await save();break;
 case 'filter':filter=id;break;
 case 'reveal':search=group='';filter='selected';break;
 case 'sort':reverse=sort===id&&!reverse;sort=id;break;
 case 'clear':return choose([]);
 case 'targets':return picker();
 case 'paste':return paste();
 case 'sets':return sets();
 case 'results':return showResults();
 case 'more':return dialog('Operacje na drukarkach',`<div class="stack">${['diagnose','read','calibrate','label'].map(k=>btn('via',operations[k],'',k)).join('')}${btn('via','Konsola ZPL / SGD','','1')+btn('via','Szablony','','3')+btn('via','Serwis','','6')}</div>`,()=>{},'Zamknij');
 case 'via':$('modal').close();if(/^\d$/.test(id))page=+id;else return run(id);break;
 case 'open':case 'import':return pick(a);
 case 'scan':return scanDialog();
 case 'compare':return run('compare');
 case 'refTemplate':return refTemplate();
 case 'diffSelect':{const ref=lastReads.find(x=>x.id===refId);return choose(lastReads.filter(r=>r.ok&&r!==ref&&fields.some(k=>r.values?.[k]!==undefined&&r.values[k]!==ref.values?.[k])).map(r=>r.id).concat(refId))}
 case 'fwSelect':{const g=firmwareGroups().find(x=>x.model===id);if(g)choose(g.old.map(p=>p.id));info('Wybrano nieaktualne: '+(g?.old.length||0));return}
 case 'uploadFile':if(!targets().length)return picker();return fileDialog();
 case 'eraseFile':if(!targets().length)return picker();return eraseDialog();
 case 'backup':return download('PrintHUB-kopia.json',JSON.stringify(db,null,2));
 case 'exportZ':return download('etykieta.zpl',draft);
 case 'export':return csv('drukarki.csv',[['Producent','Nazwa','IP','Grupa','Model','Numer seryjny'],...printers().map(p=>['Zebra',p.name,p.ip,p.group,p.inventoryModel,p.serial])]);
 case 'exportH':return csv('historia.csv',[['Data','Operacja','Nazwa','IP','Wynik','Opis'],...db.history.map(e=>[e.at,e.action,e.result?.name,e.result?.ip,e.result?.status,e.result?.detail])]);
 case 'folder':return call('folder');
 case 'introToggle':window.splash?.toggle();break;
 case 'soundSave':sounds.saveForm();return info('Zapisano ustawienia dźwięków');
 case 'soundTest':sounds.play($('sdPick').value,true);return;
 case 'theme':db.dark=!db.dark;await save();break;
 case 'saveNet':{let n={};Object.keys(defaults).forEach((k,i)=>{const v=+$(k).value;if(!Number.isInteger(v)||v<[1,300,300,1][i]||v>[65535,30000,60000,32][i])throw Error('Sprawdź port (1–65535), limity (300–30000 / 300–60000 ms) i liczbę połączeń (1–32).');n[k]=v});setSlots(n.parallel);for(const t of tabs){invalidateWatch(t);t.last.clear();t.preview=null}db.network=n;preview=null;await save();info('Zapisano ustawienia');break}
 case 'errors':errors=!errors;break;
 case 'newT':return template();
 case 'source':return sourcePicker();
 case 'diffCsv':return exportPlan();
 case 'ipPlan':return ipPlanner();
 case 'ipVerify':return verifyIPs();
 case 'importT':return importTemplate();
 case 'exportT':{const {name,model,dpm,values}=profile();return download('PrintHUB-szablon.json',JSON.stringify({name,model,dpm,values},null,2))}
 case 'restore':{
 const t=profile();if(!t?.backup||!printer(t.printerId))throw Error('Brak oryginalnej drukarki w ewidencji.');
 const next=makeTab(uniqueName('Przywracanie · '+printer(t.printerId).name),[t.printerId]);next.page=3;next.pt=t.id;tabs.push(next);switchTab(next);return run('preview')
 }
 case 'copy':return template(profile());
 case 'capture':return template(results.find(r=>r.key===id)||db.history.find(e=>e.id===id)?.result);
 case 'removeT':return dialog('Usunąć szablon?',esc(profile().name),async()=>{db.profiles=db.profiles.filter(t=>t.id!==pt);preview=null;pt='';await save();render()},'Usuń',true);
 case 'proof':{let p=db.printProofs.find(x=>x.id===id);return dialog('Kontrola wydruku',input('qr','Zeskanuj QR')+input('barcode','Zeskanuj Code 128')+'<div class="row"><input type="checkbox" id="frame"> Ramka i powierzchnia bez ubytków</div>'+input('note','Uwagi',p.note),async()=>{p.qrOk=proofMatch($('qr').value,p.qr||p.code);p.barcodeOk=$('barcode').value===(p.barcode||p.code);p.frameOk=p.surfaceOk=$('frame').checked;p.outcome=p.qrOk&&p.barcodeOk&&p.frameOk?'Zaliczony':'Do poprawy';p.note=$('note').value;p.checkedAt=now();await save();render()})}
 }
 render()
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-a]');if(b){e.preventDefault();action(b.dataset.a,b.dataset.id).catch(fail);return}
 const row=e.target.closest('[data-row]');if(!row||busy||exclusive)return;
 // The checkbox column selects; anywhere else on the row opens the printer card.
 if(!e.target.closest('td.pick')){device(row.dataset.row);return}
 const ids=visible().map(p=>p.id),id=row.dataset.row,s=new Set(selected),i=ids.indexOf(anchor),j=ids.indexOf(id);
 if(e.shiftKey&&i>=0)ids.slice(Math.min(i,j),Math.max(i,j)+1).forEach(k=>s.add(k));else if(s.has(id))s.delete(id);else s.add(id);
 anchor=id;try{choose(s)}catch(err){rows();fail(err)}
});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='query'){search=t.value;rows()}if(t.id==='draft')draft=t.value;if(t.id==='width'||t.id==='height'){custom=[+$('width').value,+$('height').value];clearTimeout(drawLabel.wait);drawLabel.wait=setTimeout(drawLabel,250)}});
document.addEventListener('change',e=>{let t=e.target;try{
 if(t.id==='driftHours'){db.drift.hours=+t.value;save().catch(fail);info(+t.value?'Kontrola zmian co '+t.value+' godz.':'Automatyczna kontrola zmian wyłączona');return}
 if(t.id==='autoMin'){db.autoCheckMin=+t.value;save().catch(fail);autoCheck().catch(fail);info(+t.value?'Sprawdzanie co '+t.value+' min':'Automatyczne sprawdzanie wyłączone');return}
 if(t.dataset.fw!==undefined){const v=t.value.trim();if(v)db.firmwareTargets[t.dataset.fw]=v;else delete db.firmwareTargets[t.dataset.fw];save().catch(fail);render();return}
 switch(t.id){
 case 'group':group=t.value;rows();break;
 case 'filter':filter=t.value;rows();break;
 case 'all':{if(busy)return rows();let s=new Set(selected);visible().forEach(p=>t.checked?s.add(p.id):s.delete(p.id));choose(s);break}
 case 'size':size=t.value;render();break;
 case 'wearLimit':{const v=+t.value;if(!(t.value!==''&&v>=0&&v<=1000))throw Error('Limit głowicy: 0–1000 km.');db.service.wearLimitKm=v;save().catch(fail);break}
 case 'refPick':refId=t.value;render();break;
 case 'fileDrive':db.fileDrive=t.value;save().catch(fail);break;
 case 'orient':db.labelOptions.orientation=t.value;save().catch(fail);drawLabel();break;
 case 'lqr':case 'lbar':case 'llarge':db.labelOptions[{lqr:'qr',lbar:'barcode',llarge:'large'}[t.id]]=t.checked;save().catch(fail);drawLabel();break;
 case 'template':pt=t.value;preview=null;render();break;
 case 'snippet':if(t.value){let ed=$('draft');ed.setRangeText(t.value,ed.selectionStart,ed.selectionEnd,'end');draft=ed.value;t.value='';ed.focus()}break;
 case 'badOnly':$('loglist').innerHTML=logs(results.filter(r=>!t.checked||!r.ok));break;
 }}catch(err){rows();fail(err)}});
document.addEventListener('keydown',e=>{
 if(!db||busy||exclusive||$('modal').open||!e.ctrlKey||operatorOn())return;
 const k=e.key.toLowerCase();
 if(k==='k'){e.preventDefault();picker();return}
 if(k==='f'){e.preventDefault();page=0;render();$('query')?.focus()}
 if(k==='enter'&&page===1){e.preventDefault();action('console').catch(fail)}
 if(page===0&&!['INPUT','TEXTAREA'].includes(e.target.tagName)&&['z','y'].includes(k)){e.preventDefault();let [from,to]=k==='z'?[undo,redo]:[redo,undo];if(from.length){to.push([...selected]);choose(from.pop(),false)}}
});
$('modal').addEventListener('close',()=>{if(!$('modal').open){report=net=snapshot=null;$('modal').replaceChildren()}});
