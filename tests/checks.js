window.addEventListener('load',async()=>{
try{
 // Headless Chrome with a virtual time budget does not advance CSS transitions, so compare end states.
 document.head.insertAdjacentHTML('beforeend','<style>*,*::before,*::after{transition:none!important}</style>');
 const check=(v,m)=>{if(!v)throw Error(m)};
 check(document.querySelectorAll('[data-row]').length===520,'Rows');
 db.autoCheckMin=0;clearTimeout(autoTimer);
 check(!!window.splash&&!!window.sounds,'Splash and sound API');window.splash.skip();check(!document.getElementById('splash')&&!document.querySelector('main').inert,'Splash restores interaction');
 const q={quiet:true,from:'22:00',to:'06:00'};check(sounds.quiet(q,new Date(2026,0,1,23,30))&&sounds.quiet(q,new Date(2026,0,1,5,59))&&!sounds.quiet(q,new Date(2026,0,1,12,0))&&!sounds.quiet({...q,quiet:false},new Date(2026,0,1,23,30)),'Quiet hours');
 check(!sounds.allowed('klik')&&sounds.allowed('alarm')&&!sounds.allowed('nieznany'),'Sound defaults');
 await action('page',String(pages.indexOf('Ustawienia')));check($('sdVolume')&&$('sdPick').options.length===11,'Sound settings');
 $('sdUi').checked=true;$('sdVolume').value='35';await action('soundSave');check(sounds.settings().ui&&sounds.settings().volume===35,'Sound save');
 $('sdQuiet').checked=true;$('sdFrom').value='06:00';$('sdTo').value='06:00';let quietErr='';try{await action('soundSave')}catch(e){quietErr=String(e)}check(/Cisza|dwie/.test(quietErr+$('toast').textContent),'Quiet hours validation');
 localStorage.removeItem('printhub.sound');await action('page','0');
 for(let i=0;i<pages.length;i++){
  await action('page',String(i));
  check($('title').textContent===pages[i]&&$('content').children.length,'View '+i);
  check(document.documentElement.scrollWidth<=innerWidth+1,'Window overflow '+i);
  check($('bar').getBoundingClientRect().bottom<=innerHeight+1,'Footer '+i);
 }
 await action('page','0');await action('scan');check($('range').value==='192.0.2.0/24','Scan range guess');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 check(document.querySelectorAll('.scanPick:checked').length===1&&$('scanOut').textContent.includes('nowe: 1'),'Scan results');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 check(printers().length===521&&printer(printers()[520].id).name==='Pakowanie 3'&&printers()[520].detected.dpm===12,'Scan adds printers');
 db.printers.pop();render();
 await action('scan');check($('scanOut').textContent.includes('Ostatni skan')&&$('rescan'),'Scan memory');await action('close');
 await action('device','3');await action('deviceFiles','3');check($('modal').textContent.includes('E:LOGO.GRF'),'Device files');await action('close');
 choose(['0','1','2']);await action('page','8');
 for(const id of ['0','1'])printer(id).detected={model:'ZT411',firmware:id==='0'?'V92.21.39Z':'V92.19.10Z',dpm:8};
 render();check($('content').textContent.includes('nieaktualne: 1'),'Outdated firmware');
 await action('fwSelect','ZT411');check(selected.size===1&&selected.has('1'),'Select outdated');
 choose(['0','1','2']);$('refPick').value='0';$('refPick').dispatchEvent(new Event('change',{bubbles:true}));
 await action('compare');check(document.querySelectorAll('.cmpTable tbody tr').length===3&&$('content').textContent.includes('wzorzec'),'Reference compare');
 await action('refTemplate');check(page===3&&profile()?.name.startsWith('Wzorzec')&&profile().sourceSerial==='SRC1234','Template from reference');
 db.profiles.shift();pt='';await action('page','8');
 await action('files');check($('content').textContent.includes('Brak plików')||$('content').textContent.includes('E:'),'File listing');
 await action('eraseFile');$('erName').value='logo.grf';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,50));
 check($('modal').open&&$('modal').textContent.includes('Usunięcie E:LOGO.GRF'),'Erase confirmation');await action('close');
 for(const id of ['0','1'])delete printer(id).detected;choose([]);db.history.length=0;
 await action('page','2');await new Promise(r=>setTimeout(r,50));
 check(document.querySelector('#labelPreview svg image')&&document.querySelectorAll('#labelPreview svg rect').length>40&&$('labelNote').textContent.includes('małe kody'),'Label preview');
 $('orient').value='portrait';$('orient').dispatchEvent(new Event('change',{bubbles:true}));check(db.labelOptions.orientation==='portrait','Label orientation');
 $('size').value='custom';$('size').dispatchEvent(new Event('change',{bubbles:true}));$('width').value='300';$('width').dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,400));
 check($('labelPreview').textContent.includes('poza zakresem'),'Label limits');
 $('size').value='0';$('size').dispatchEvent(new Event('change',{bubbles:true}));
 await action('page','0');
 $('query').value='SN12345657';$('query').dispatchEvent(new Event('input',{bubbles:true}));
 check(document.querySelectorAll('[data-row]').length===1,'Filtering');
 document.querySelector('[data-row] td.ip').click();
 check($('modal').open&&$('modal').dataset.card==='57'&&$('modal').querySelectorAll('.bigActs .big').length===6&&!selected.size,'Row opens printer card');
 await action('qStatus','57');check($('modal').querySelector('.cardMsg.good')&&stateOf('57')?.state==='Gotowa'&&$('modal').querySelector('.cardState.ready'),'Card check');
 window.fakeState='Brak nośnika';await action('qStatus','57');delete window.fakeState;check($('modal').querySelector('.cardState.attention')&&$('modal').textContent.includes('Brak nośnika'),'Card shows a problem');
 await action('qRestart','57');check($('modal').querySelector('.cardMsg.ask')&&!window.invoked.some(([c,a])=>c==='execute'&&a.request.op==='restart'),'Restart asks first');
 await action('close');check(!$('modal').open,'Card closes');
 check(friendly('Brak odpowiedzi drukarki (limit czasu)',{ip:'10.0.0.5'}).includes('nie odpowiada')&&friendly('os error 10061',{ip:'10.0.0.5'}).includes('port'),'Friendly errors');
 document.querySelector('[data-row] td.pick input').click();
 check(targets()[0].id==='57','Select');
 let blocked=false;
 try{choose(printers().map(p=>p.id))}catch{blocked=true}
 check(blocked,'Fleet size');
 choose(['1','2']);
 const h0=db.history.length;await action('identify');
 check(db.history.length===h0+2&&!$('modal').open,'No automatic results');
 await action('results');check($('modal').open,'On demand results');
 await action('close');await action('add','');
 check($('modal').open&&$('ip'),'Add dialog');
 check(document.body.classList.contains('dark'),'Dark theme by default');
 await action('close');await action('theme');check(!document.body.classList.contains('dark'),'Light theme');await action('theme');check(document.body.classList.contains('dark'),'Dark theme');
 const first=active;choose(['5']);draft='~HI';
 await action('newTab');
 check(!$('tabname')&&$('modal').open&&document.activeElement===$('pq'),'No naming prompt');
 $('pall').click();check($('err').textContent.includes('520'),'Limit feedback');
 $('pgroup').value='Pakowanie';$('pgroup').dispatchEvent(new Event('change'));
 $('pall').click();check($('ptray').children.length===260,'Group selection');
 $('pclear').click();
 $('pgroup').value='';$('pgroup').dispatchEvent(new Event('change'));
 $('pq').value='SN12345657';$('pq').dispatchEvent(new Event('input'));
 $('plist').firstElementChild.click();$('modal').querySelector('form').requestSubmit();
 await new Promise(r=>setTimeout(r,10));
 check(tabs.length===2&&targets().length===1&&active.name==='Zebra 57','Auto name');
 await action('targets');$('pclear').click();await action('close');check(targets().length===1,'Cancel changes');
 const second=active;choose(printers().slice(10,40).map(p=>p.id));draft='~HS';
 const pending=action('identify');await action('switch',first.id);
 check(targets().length===1&&draft==='~HI','Single printer');
 await pending;
 check(second.results.length===30&&first.results.length===2,'Independent results');
 check(targets()[0].id==='5','Isolated receivers');
 await action('switch',second.id);check(targets().length===30&&draft==='~HS','Group');
 await action('device','5');check($('iface')&&$('modal').open,'Printer settings');
 await action('close');await action('update');check($('modal').textContent.includes('Aktualizacje PrintHUB'),'Updater');await action('close');
 check(db.workspaces[0].ids.length===1&&db.workspaces[1].ids.length===30,'Restore data');
 const rail=$('tabs');
 check(rail.querySelectorAll('[role=tab]').length===2,'Browser tabs');
 const node=rail.lastElementChild;
 bar();check(rail.lastElementChild===node,'Stable progress');
 node.firstElementChild.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
 check(active===first&&rail.querySelectorAll('[aria-selected=true]').length===1,'Keyboard switch');
 node.querySelector('[data-a=closeTab]').click();
 check($('modal').open&&$('modal').textContent.includes('Różne drukarki'),'Close background');
 await action('close');check(active===first&&tabs.length===2,'Cancel close');
 check(getComputedStyle(rail.firstElementChild).backgroundColor===getComputedStyle(document.body).backgroundColor,'Joined surface');
 await action('page','6');
 await action('diagnose');
 check($('content').textContent.includes('Brak nośnika'),'Actual service state');
 check(diagnoses()[0].r.attention,'Attention required');
 await action('report',results[0].key);
 check($('modal').textContent.includes('Cykle ładowania'),'Mobile battery');
 check($('modal').textContent.includes('Zużycie głowicy')&&$('modal').textContent.includes('24.10 km / 25 km'),'Head wear report');
 check(printer('5').detected?.firmware==='V92.21.39Z'&&db.wear['5']?.length===1,'Detected firmware and wear');
 await action('close');await action('page','0');
 check(!$('rows').querySelector('[data-row="5"]')&&$('hiddenTargets').querySelector('button'),'Hidden recipient');
 $('hiddenTargets').querySelector('button').click();
 check($('rows').querySelector('[data-row="5"] .badge.bad')?.textContent==='Brak nośnika','Printer state in inventory');
 await action('page','6');await action('sensor');
 check($('modal').open&&$('modal').textContent.includes('skalibrować'),'Sensor confirmation');
 await action('close');
 for(let i=0;i<pages.length;i++){
  await action('page',String(i));
  check(!$('content').textContent.includes('Ostatnia operacja'),'No repeated panel');
 }
 await action('page','7');
 const prior=db.history.length,oldResults=results;
 await action('startWatch');
 check(watchOf(active).running&&$('liveTable').textContent.includes('Gotowa'),'Start watch');
 const alertsBefore=alertLog.length;window.fakeState='Brak nośnika';
 await action('refreshWatch');
 const count=watchOf(active).events.length;
 check(count>=2&&$('liveTable').textContent.includes('Brak nośnika'),'Alert changes');
 await action('refreshWatch');check(watchOf(active).events.length===count,'No repeated alerts');
 check(alertLog.length===alertsBefore+1&&/Brak nośnika/.test(alertLog[0].title),'Alert raised once');check(invoked.some(x=>x[0]==='notify'&&/Brak nośnika/.test(x[1].title)),'Alert notify');check($('alertLog').textContent.includes('Brak nośnika'),'Alert panel');
 check(!invoked.some(x=>x[0]==='webhook'),'No webhook without address');
 check(db.history.length===prior&&results===oldResults,'No polling in history');
 {const owner=active,n=tabs.length;check($('content').textContent.includes('Do naprawy'),'Repair panel');await action('watchToTab');check(tabs.length===n+1&&active.page===6&&active.selected.size>=1&&watchOf(owner).running,'Repair tab');switchTab(owner)}
 await action('watchFilter','attention');check($('liveTable').querySelectorAll('tbody tr').length===1,'Filter');
 choose(['4']);check(!watchOf(active).running,'Stop after changing receivers');
 await action('startWatch');await action('stopWatch');check(!watchOf(active).running,'Manual stop');
 await action('page','5');$('alHook').value='http://example.com';await action('saveAlerts').then(()=>check(false,'Webhook must be https')).catch(e=>check(/https/.test(e),'Webhook https'));
 $('alHook').value='https://example.com/hook';$('alFormat').value='slack';$('alCool').value='5';await action('saveAlerts');
 check(db.alerts.webhook==='https://example.com/hook'&&db.alerts.format==='slack'&&db.alerts.cooldownMin===5,'Save alerts');
 await action('testAlert');check(invoked.some(x=>x[0]==='webhook'&&x[1].format==='slack'&&x[1].lines[0].includes('Próbna')),'Test alert');
 check(proofMatch('482913 192.0.2.1 Zebra 0','482913')&&proofMatch('482913','482913')&&!proofMatch('48291','482913')&&!proofMatch('x','')&&!proofMatch('4829130','482913'),'Proof QR match');
 {const real=download;let got=[];window.download=(n,d)=>got.push([n,d]);
  await action('page','8');check($('content').textContent.includes('Raport floty')&&$('content').textContent.includes('Najwięcej etykiet'),'Fleet report panel');
  await action('fleetCSV');await action('fleetHTML');window.download=real;
  check(got.length===2&&got[0][0].endsWith('.csv')&&got[0][1].includes('Licznik etykiet')&&got[0][1].split('\r\n').length===521&&got[1][1].includes('<table>')&&got[1][1].includes('V92.21.39Z'),'Fleet report files')}
 await action('page','3');await action('source');
 check($('srcId').options.length===520,'Source inventory');
 await single('deviceRead','0');
 check(document.querySelectorAll('[data-field]:disabled').length===5,'Unavailable settings');
 document.querySelector('[data-field="media.speed"]').checked=false;
 document.querySelector('[data-field="zpl.label_top"]').checked=true;
 $('dest').value=active.id;
 await action('clone','0');
 check(Object.keys(profile().values).length===1&&profile().values['zpl.label_top']==='-5','Selective clone');
 check(preview.size===1&&$('content').textContent.includes('Plan zmian'),'Review clone');
 await action('apply');check($('modal').open&&$('count'),'Explicit confirmation');await action('close');
 check(!db.profiles.some(x=>x.backup),'No write on cancel');
 choose(['4','5']);await action('ipPlan');
 $('firstIP').value='198.51.100.40';$('fillIP').click();
 check(document.querySelectorAll('.newIP')[1].value==='198.51.100.41','Sequential IP');
 let rejected=0;for(const list of [['192.0.2.1','198.51.100.2'],['198.51.100.2','198.51.100.2']])try{validateRoster(targets(),list)}catch{rejected++}
 check(rejected===2,'Duplicates and inventory conflicts');
 await action('close');
 // Service upkeep: rename, clock, restart go through the confirmation with the device count.
 choose(['0','1']);await action('page','6');check($('content').textContent.includes('Kreator nośnika')&&$('content').textContent.includes('Ustaw zegar'),'Upkeep buttons');
 await action('rename');check($('modal').textContent.includes('192.0.2.1 → Zebra 0'),'Rename preview');$('count').value='2';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,200));
 check(db.history[0].action==='Nazwy z ewidencji'&&results.length===2,'Rename batch');
 await action('clock');check(/Data i godzina/.test($('modal').textContent),'Clock confirm');$('count').value='2';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,200));
 check(invoked.some(x=>x[1]?.request?.op==='clock'&&Number.isInteger(x[1].request.utcOffsetMin)),'Clock offset');
 await action('mediaWizard');$('mwType').value='mark';$('mwWidth').value='60';$('mwLength').value='30';$('mwCal').checked=false;$('count').value='2';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,1200));
 check(invoked.some(x=>x[1]?.request?.op==='media'&&x[1].request.media.type==='mark'&&x[1].request.media.widthMm===60)&&invoked.some(x=>x[1]?.request?.op==='label'&&x[1].request.label.width===60&&x[1].request.label.height===30),'Media wizard');
 // Print from CSV on one printer.
 await action('page','1');await action('csvPrint').then(()=>check(false,'CSV needs one printer')).catch(e=>check(/jedną/.test(e),'CSV one printer'));
 choose(['0']);draft='^XA^FD{x}^FS^XZ';render();await action('csvPrint');
 // Blob reads are real I/O: headless Chrome would skip virtual time ahead meanwhile, so the file text comes from memory.
 {const realRead=readText;window.readText=async()=>'x\n1\n2\n3\n';const dt=new DataTransfer();dt.items.add(new File(['x'],'a.csv'));$('csvFile').files=dt.files;await $('csvFile').onchange();window.readText=realRead}
 check($('csvInfo').textContent.includes('3 etykiet'),'CSV merge info');$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,200));
 check(db.history[0].result.detail==='Wysłano 3 etykiet z CSV'&&!locked.size,'CSV print');
 // Scanner check of a test sheet.
 db.printProofs.unshift({id:'pp',code:'654321',name:'Zebra 0',ip:'192.0.2.1',at:now()});
 check(proofScan('999999')?.ok===false&&proofScan('654321 192.0.2.1 Zebra 0').ok&&db.printProofs[0].outcome===undefined&&proofScan('654321').text.includes('komplet')&&db.printProofs[0].outcome==='Zaliczony','Scanner proof');
 await action('page','2');await action('scanProofs');$('scanIn').value='654321';$('scanIn').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));check($('scanLog').textContent.includes('Code 128 OK'),'Scanner dialog');await action('close');
 // Templates: export all and import a list.
 db.profiles.push({id:'t1',name:'Magazyn',model:'ZT411',dpm:8,values:{'media.speed':'4'}});
 {const real=download;let got;window.download=(n,d)=>got=[n,d];await action('exportAllT');window.download=real;const list=JSON.parse(got[1]);check(list.some(t=>t.name==='Magazyn')&&!list.some(t=>t.backup),'Export all templates');
  check(validTemplate(list.find(t=>t.name==='Magazyn'))&&!validTemplate({...list[0],values:{'x.y':'1'}}),'Template validation')}
 // Scheduled diagnostics on a saved set.
 db.selectionSets.harm=['0','1','2'];db.schedule={enabled:true,time:'00:00',scope:'harm',last:''};
 check(scheduleDue(new Date(2026,0,5,0,1)),'Schedule due');const runs=db.scheduleRuns.length;await scheduleTick(true);
 check(db.scheduleRuns.length===runs+1&&db.scheduleRuns[0].done===3&&db.history[0].action==='Diagnostyka wg harmonogramu'&&!scheduleDue(),'Scheduled run');
 check(latestState('1')?.state==='Brak nośnika','Scheduled state in reports');
 await action('page','5');check($('content').textContent.includes('Harmonogram diagnostyki')&&$('content').textContent.includes('3/3'),'Schedule panel');
 // Shared folder: a conflict asks, overwrite keeps this computer's data; an idle copy follows a newer remote revision.
 window.conflictOnce=true;await save().catch(()=>{});await new Promise(r=>setTimeout(r,50));check($('modal').open&&$('modal').textContent.includes('innym komputerze'),'Conflict dialog');
 await action('forceSave','9');check(revision===10&&!$('modal').open,'Force save');
 shared=true;window.remoteRev=revision+3;await followRemote();check(revision===window.rev&&printers().length===520,'Follow remote');shared=false;
 // Konfiguracja: a USB printer is found and read, tiles fill, the result is checked item by item.
 window.usbPrinters=[{path:'\\\\?\\usb#vid_0a5f&pid_0166#D4J9#{28d78fad-5a12-11d1-ae5b-0000f803a8c2}',pid:'0166',serial:'D4J9'}];
 await action('page',String(SETUP_PAGE));await refreshUsb(true);await new Promise(r=>setTimeout(r,200));
 check($('title').textContent==='Nowa drukarka'&&cfg.device?.model==='ZD421-300dpi'&&cfg.source.kind==='usb','USB printer picked and read');
 check(cfg.v['ezpl.print_width']==='100'&&document.querySelectorAll('.tile').length===TILES.length,'Tiles from printer (1200 pkt at 12/mm = 100 mm)');
 check(document.documentElement.scrollWidth<=innerWidth+1,'Setup overflow');
 await action('cfgPaste');$('cfgCode').value='^XA^MNY^PW812~SD22^FDX^XZ';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,50));
 check(cfg.on.media&&cfg.on.quality&&cfg.on.wired&&cfg.v['ezpl.print_width']==='67.7'&&cfg.net.internal_wired.addr==='10.20.0.60'&&$('content').textContent.includes('Kod bez kafelka (1)'),'Paste code fills tiles');
 cfg.on.wired=false;cfg.v['ezpl.power_up_action']='feed';cfg.on.mode=true;cfg.after.add=true;render();
 await action('cfgSend');check($('modal').open&&$('modal').textContent.includes('Zaczernienie')&&$('modal').textContent.includes('812 pkt'),'Send summary');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 const sent=window.invoked.filter(c=>c[1]?.request?.op==='configure').pop()[1].request;
 check(sent.printer.usb&&sent.config.settings['ezpl.print_width']==='812'&&sent.config.settings['print.tone_zpl']==='22'&&!sent.config.wired,'Configure request');
 check(cfg.result&&!cfg.result.accepted&&document.querySelectorAll('.checkTable tr.diffRow').length===1&&$('content').textContent.includes('✗'),'Rejected item marked');
 check(/brak adresu IP/.test(cfg.result.added),'DHCP printer not added without address');
 cfg.v['ezpl.power_up_action']='';cfg.on.wired=true;cfg.net.internal_wired={protocol:'permanent',addr:'192.0.2.1',netmask:'255.255.255.0',gateway:'0.0.0.0'};render();
 await action('cfgSend');$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 check(cfg.result.accepted&&/ma już/.test(cfg.result.added)&&printers().length===520,'Address clash keeps inventory');
 // Kreator: steps, ready-made profiles, address pre-check, connection test with plain-language diagnosis, tools, summary.
 check(document.querySelectorAll('.wizStep').length===5&&document.querySelector('.wizStep.now span'),'Wizard shows five steps');
 await action('cfgProfile','ship');
 check(cfg.v['ezpl.print_width']==='100'&&cfg.v['zpl.label_length']==='150'&&cfg.v['ezpl.media_type']==='gap/notch'&&cfg.on.media&&cfg.on.mode,'Profile fills the media tile');
 cfg.net.internal_wired={protocol:'permanent',addr:'192.0.2.99',netmask:'255.255.255.0',gateway:'0.0.0.0'};cfg.on.wired=true;render();
 window.netMock=a=>({ip:a.ip,ping:true,ports:{9100:true,80:true,443:false,515:false},local:'192.0.2.7'});
 const configs=()=>window.invoked.filter(c=>c[1]?.request?.op==='configure').length,before=configs();
 await action('cfgSend');
 check($('modal').open&&$('modal').textContent.includes('Ten adres już odpowiada')&&configs()===before,'Used address blocks the send until confirmed');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check($('modal').open&&$('modal').textContent.includes('Wysłać konfigurację?'),'Warning leads to the normal summary');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,120));
 check(configs()===before+1,'Send after the warning goes through');
 window.netMock=a=>({ip:a.ip,ping:false,ports:{9100:false,80:false,443:false,515:false},local:'198.51.100.7'});
 $('wizIp').value='203.0.113.77';await action('cfgDiag');
 check(document.querySelector('.doneBox')===null&&$('content').textContent.includes('różne podsieci')&&$('content').textContent.includes('Brak odpowiedzi')&&$('content').textContent.includes('DHCP'),'Diagnosis: other subnet and silence explained');
 window.netMock=a=>({ip:a.ip,ping:true,ports:{9100:false,80:true,443:false,515:false},local:'192.0.2.7'});
 $('wizIp').value='203.0.113.77';await action('cfgDiag');
 check($('content').textContent.includes('port 9100 jest zamknięty'),'Diagnosis: raw port closed, web page open');
 window.netMock=a=>({ip:a.ip,ping:false,ports:{9100:true,80:false,443:false,515:false},local:'192.0.2.7'});
 $('wizIp').value='203.0.113.77';await action('cfgDiag');
 check($('content').textContent.includes('ICMP')&&$('content').textContent.includes('Stan drukarki')&&document.querySelector('.doneBox'),'Diagnosis: ping blocked but printing works, summary appears');
 check([...document.querySelectorAll('.wizStep.done')].length===5||document.querySelector('.wizStep.now')===null,'All steps done');
 await action('cfgAddFound');check(printers().some(p=>p.ip==='203.0.113.77'),'Summary adds the printer to the inventory');
 await action('cfgCardCopy');check(!document.querySelector('.doneBox .badge:not(.ok)'),'Card copy leaves the summary intact');
 await action('cfgToolConfig');check(window.invoked.some(c=>c[1]?.request?.op==='printConfig'&&c[1].request.printer.usb),'Tool prints the configuration over USB');
 await action('cfgToolAll');check($('modal').open&&$('modal').textContent.includes('ezpl.print_width'),'Full settings readout');await action('close');
 await action('cfgToolFactory');check($('modal').open&&$('modal').textContent.includes('RESET'),'Factory reset asks for a typed word');
 $('wizConfirm').value='nie';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check(!window.invoked.some(c=>c[1]?.request?.op==='console'&&/JUF/.test(c[1].request.text)),'Wrong confirmation sends nothing');
 $('wizConfirm').value='reset';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,120));
 check(window.invoked.some(c=>c[1]?.request?.op==='console'&&c[1].request.text==='^XA^JUF^XZ'),'Confirmed factory reset sends the command');
 await action('cfgToolConsole');$('wizCmd').value='^XA^JUF^XZ';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check($('err').textContent.includes('Narzędziach drukarki'),'Console refuses reset commands');
 $('wizCmd').value='~HS';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check($('wizOut').textContent==='OK:~HS','Console shows the printer reply');await action('close');
 // v1.10: tiles for orientation and Bluetooth, print quality assistant, printer actions, settings file, console files.
 {
  const sent=()=>window.invoked.filter(c=>c[1]?.request?.op==='console').map(c=>c[1].request.text);
  const tick=(ms=80)=>new Promise(r=>setTimeout(r,ms));
  delete window.netMock;
  cfg.on.media=true;cfg.on.bluetooth=true;cfg.v['ezpl.print_orientation']='inverted';cfg.v['bluetooth.enable']='off';render();
  check($('content').querySelector('[data-k="ezpl.print_orientation"]')&&$('content').querySelector('[data-k="bluetooth.discoverable"]'),'Orientation and Bluetooth fields are on the tiles');
  const keepAdd=cfg.after.add;cfg.after.add=false;
  window.invoked.length=0;await action('cfgSend');await tick(60);$('modal').querySelector('[type=submit]').click();await tick(150);
  const conf=window.invoked.find(c=>c[1]?.request?.op==='configure')?.[1].request.config.settings||{};
  check(conf['ezpl.print_orientation']==='inverted'&&conf['bluetooth.enable']==='off','Orientation and Bluetooth go into the configuration');
  cfg.after.add=keepAdd;cfg.on.bluetooth=false;cfg.on.media=false;cfg.checks=cfg.result=null;
  // Print quality assistant: levels around the current darkness, nothing but ~SD changed, original restored.
  check(JSON.stringify(qualityLevels(10,5,2))==='[6,8,10,12,14]'&&JSON.stringify(qualityLevels(1,5,3))==='[0,1,4,7]','Darkness levels are centred and clamped');
  window.invoked.length=0;await action('cfgToolQuality');check($('modal').open&&$('modal').textContent.includes('Liczba etykiet'),'Quality assistant opens');
  $('modal').querySelector('[type=submit]').click();await tick(150);
  const q=sent().find(t=>/ZACZERNIENIE/.test(t))||'';
  check(q.includes('~SD06')&&q.includes('~SD14')&&q.endsWith('~SD10')&&!/\^PW|\^LL|\^BY\d+,\d+,(?!10\b)\d+/.test(q),'Ladder prints five darkness levels and restores the original');
  check($('modal').textContent.includes('Które zaczernienie wygląda najlepiej'),'Assistant asks which label is best');
  $('qBest').value='12';$('modal').querySelector('[type=submit]').click();await tick();
  check(cfg.v['print.tone_zpl']==='12'&&cfg.on.quality,'Chosen darkness lands in the quality tile');
  cfg.on.quality=false;
  // Printer actions.
  window.invoked.length=0;
  for(const a of ['cfgToolPause','cfgToolResume','cfgToolCancel','cfgToolDiagOn','cfgToolDiagOff','cfgToolDir'])await action(a);
  const out=sent();
  check(['~PP','~PS','~JA','~JD','~JE'].every(c=>out.includes(c))&&out.some(t=>t.includes('^WDE:*.*')&&t.includes('^WDR:*.*')),'Pause, resume, cancel, diagnostics and directory list send their commands');
  window.invoked.length=0;await action('cfgToolReboot');check($('modal').open&&$('modal').textContent.includes('RESTART'),'Restart asks for a typed word');
  $('wizConfirm').value='nie';$('modal').querySelector('[type=submit]').click();await tick();
  check(!sent().includes('~JR'),'Wrong word does not restart');
  $('wizConfirm').value='restart';$('modal').querySelector('[type=submit]').click();await tick(150);
  check(sent().includes('~JR'),'Confirmed restart sends ~JR');
  // Settings file: save as plain SGD lines, load back into tiles.
  const saved=[],realDownload=download;download=(n,d)=>saved.push([n,d]);
  await action('cfgToolSave');
  check(saved[0]?.[0].startsWith('PrintHUB-ustawienia-')&&saved[0][1].includes('! U1 setvar "print.tone_zpl" "10"')&&!saved[0][1].includes('friendly_name'),'Settings file is plain SGD without the printer name');
  const wired0={on:cfg.on.wired,net:{...cfg.net.internal_wired}};
  const file=new File(['^XA^MNY^PW812^XZ'],'a.txt');
  wizLoadSettings();Object.defineProperty($('file'),'files',{value:[file],configurable:true});await $('file').onchange();await tick();
  check(cfg.on.media&&cfg.on.quality&&$('content').textContent.includes('Rozpoznano')||cfg.on.media&&cfg.on.quality,'Settings file ticks the matching tiles');
  cfg.on.media=cfg.on.quality=false;cfg.on.wired=wired0.on;cfg.net.internal_wired=wired0.net;cfg.raw='';cfg.unknown=[];render();
  // Console: open a file into the editor, save the reply.
  await action('cfgToolConsole');
  $('wizOpen').click();Object.defineProperty($('file'),'files',{value:[new File(['~HS'],'cmd.zpl')],configurable:true});await $('file').onchange();await tick();
  check($('wizCmd').value==='~HS','Console opens a command file');
  $('modal').querySelector('[type=submit]').click();await tick();$('wizSaveOut').click();
  check(saved.at(-1)?.[0].startsWith('PrintHUB-odpowiedz-')&&saved.at(-1)[1]==='OK:~HS','Console saves the reply to a file');
  download=realDownload;await action('close');
 }
 // v1.11: all settings of one printer (groups, search, edit with read-back) and the shared admin password.
 {
  const tick=(ms=150)=>new Promise(r=>setTimeout(r,ms));
  const p0=printers().find(p=>p.ip),pageBefore=page;
  window.invoked.length=0;await action('varsOpen',p0.id);await tick();
  check($('modal').open&&$('modal').dataset.vars==='1'&&$('modal').textContent.includes('ezpl')&&$('modal').textContent.includes('wlan'),'Settings window lists the groups');
  $('modal').querySelector('details[data-vg="ezpl"]').open=true;await tick(300);
  const inp=()=>$('modal').querySelector('[data-vk="ezpl.print_width"]');
  check(inp()?.value==='832','Opening a group reads its values');
  inp().value='800';inp().dispatchEvent(new Event('input',{bubbles:true}));
  check($('vxCount').textContent==='Zmienione: 1','An edited value is counted');
  await action('vxSave');check($('modal').textContent.includes('Zapisać zmiany w drukarce?')&&$('modal').textContent.includes('ezpl.print_width'),'Saving shows what changes');
  $('modal').querySelector('[type=submit]').click();await tick(250);
  const set=window.invoked.find(c=>c[1]?.request?.op==='varset')?.[1].request;
  check(set?.vars.length===1&&set.vars[0].k==='ezpl.print_width'&&set.vars[0].v==='800'&&!set.confirmNetwork,'Only the changed value is sent');
  check($('modal').dataset.vars==='1'&&$('modal').textContent.includes('Drukarka przyjęła wszystkie zmiany')&&inp()?.value==='800'&&$('vxCount').textContent==='Brak zmian','Result is shown and the editor stays open');
  // Network settings need an explicit confirmation.
  $('modal').querySelector('details[data-vg="wlan"]').open=true;await tick(300);
  const ess=$('modal').querySelector('[data-vk="wlan.essid"]');ess.value='Magazyn';ess.dispatchEvent(new Event('input',{bubbles:true}));
  await action('vxSave');check($('modal').textContent.includes('Rozumiem, zmieniam sieć'),'Network change asks for confirmation');
  $('modal').querySelector('[type=submit]').click();await tick();
  check($('err').textContent.includes('sieci')&&!window.invoked.some(c=>c[1]?.request?.op==='varset'&&c[1].request.vars[0].k==='wlan.essid'),'Unconfirmed network change is not sent');
  $('vxNet').checked=true;$('modal').querySelector('[type=submit]').click();await tick(250);
  check(window.invoked.some(c=>c[1]?.request?.op==='varset'&&c[1].request.confirmNetwork===true),'Confirmed network change is sent');
  // A secret is hidden; search narrows the list.
  $('modal').querySelector('details[data-vg="ip"]').open=true;await tick(300);
  const sec=$('modal').querySelector('[data-vk="ip.http.admin_password"]');
  check(sec&&sec.value===''&&sec.placeholder.includes('nowe')&&!$('modal').textContent.includes('1234'),'A secret value is never shown');
  $('vxQ').value='tone';$('vxQ').dispatchEvent(new Event('input',{bubbles:true}));await tick(600);
  check($('vxList').textContent.includes('print.tone_zpl')&&!$('vxList').textContent.includes('media.speed'),'Search filters the settings');
  await action('close');
  // Shared admin password: saved by the program, never shown back.
  page=5;render();check($('content').textContent.includes('Hasło administratora drukarek')&&$('content').textContent.includes('brak'),'Settings page has the admin password panel');
  $('adminPw').value='Magazyn-1';await action('adminPwSave');await tick(60);
  check(window.adminSetArg==='Magazyn-1'&&adminPw===true&&$('content').textContent.includes('zapisane')&&!$('adminPw').value,'Admin password is handed to the program and cleared from the field');
  await action('varsOpen',p0.id);await tick();
  window.invoked.length=0;await action('vxAdminCheck');await tick(100);
  check(window.invoked.some(c=>c[1]?.request?.op==='adminpw'&&c[1].request.mode==='check')&&$('modal').textContent.includes('inne hasło'),'Editor can check the password on the printer');
  await action('close');
  await action('adminPwClear');check(adminPw===false&&!window.adminSaved,'Saved password can be removed');
  page=pageBefore;render();
 }
 delete window.netMock;
 cfg.net.internal_wired.addr='10.20.0.61';await action('cfgSend');$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 check(printers().length===521&&printers()[0].ip==='10.20.0.61'&&printers()[0].serial==='D4J9'&&db.history[0].action==='Konfiguracja drukarki','Configured printer added');
 db.printers.shift();
 cfg.on.wifi=true;render();await action('cfgSend').catch(e=>check(/SSID/.test(e),'Wi-Fi needs SSID'));
 cfg.net.wlan.essid='ITHW';cfg.pass='tajne-haslo';await action('cfgSend');$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 check(!JSON.stringify(db).includes('tajne-haslo')&&cfg.pass==='','Wi-Fi password never stored');
 cfg.on.wifi=false;await action('cfgCopy');$('cfgFrom').value='0';$('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,100));
 check(cfg.v['ezpl.media_type']==='mark'&&cfg.v['ezpl.print_width']==='100'&&cfg.v['device.friendly_name']!=='Wzor','Copy from network (mm kept, name not copied)');
 window.usbPrinters=[];await action('cfgRefresh');check($('usbList').textContent.includes('Nie widzę drukarki Zebra na USB'),'USB unplugged');
 // Automatic check of the whole list, and an alarm only for a change after the first round.
 delete window.fakeState;await action('page','0');health.clear();autoRound=0;const alarms0=alertLog.length,withIp=printers().filter(p=>p.ip).length;
 await autoCheck(true);check(health.size===withIp&&[...health.values()].every(r=>r.state==='Gotowa')&&autoRound===1&&alertLog.length===alarms0,'Automatic check');
 await new Promise(r=>setTimeout(r,500));check(document.querySelector('.cards [data-id=ok] b').textContent===String(withIp),'Counts from automatic check');
 alerted.clear();window.fakeState='Brak nośnika';await autoCheck(true);delete window.fakeState;check(alertLog.length===alarms0+1&&alertLog[0].lines.length===withIp,'One alarm for a whole round');
 clearTimeout(autoTimer);
 check(!document.querySelector('nav [data-id="1"]')&&document.querySelector('nav [data-a=advToggle]'),'Advanced pages folded');
 await action('advToggle');check(document.querySelector('nav [data-id="1"]'),'Advanced pages open');await action('advToggle');localStorage.removeItem('printhub.adv');
 // USB diagnostics in plain words.
 await action('page',String(SETUP_PAGE));await action('usbDiag');await new Promise(r=>setTimeout(r,50));
 check($('modal').textContent.includes('nie widzi żadnego urządzenia Zebra')&&lastUsbReport.includes('diagnostyka USB'),'USB report without devices');
 window.usbReportMock={os:'windows',devices:[{instance:'USB\\VID_0A5F&PID_0166\\D4J9',name:'ZTC ZD421-300dpi ZPL',class:'USB',service:'usbprint',problem:0}],interfaces:['\\\\?\\usb#vid_0a5f&pid_0166#D4J9#{x}'],queues:[{name:'ZDesigner ZD421-300dpi ZPL',port:'USB001',driver:'ZDesigner ZD421-300dpi ZPL',status:0,jobs:0}],probes:[{path:'\\\\?\\usb#vid_0a5f&pid_0166#D4J9#{x}',open:false,code:32,error:'Port USB jest zajęty (drukuje inny program?)'}]};
 await action('usbDiag');await new Promise(r=>setTimeout(r,50));delete window.usbReportMock;
 check($('modal').textContent.includes('Windows widzi urządzenie')&&$('modal').textContent.includes('zajęty przez inny program')&&$('modal').textContent.includes('SN D4J9')&&$('modal').textContent.includes('USB001'),'USB report explains a busy port');
 window.usbReportMock={os:'windows',devices:[{instance:'USB\\VID_0A5F&PID_01BD\\ABC123',name:'ZTC ZT231-203dpi ZPL',class:'USB',service:'usbprint',problem:0}],interfaces:['\\\\?\\usb#vid_0a5f&pid_01bd#ABC123#{x}'],queues:[{name:'ZDesigner ZT231-203dpi ZPL',port:'USB014',driver:'ZDesigner ZT231-203dpi ZPL',status:0,jobs:0,bidi:true}],probes:[{path:'\\\\?\\usb#vid_0a5f&pid_01bd#ABC123#{x}',open:true,steps:[{cmd:'~HI',ms:3000,error:'USB: brak odpowiedzi'},{cmd:'~HS',ms:3000,error:'USB: brak odpowiedzi'}]}],spool:[{queue:'ZDesigner ZT231-203dpi ZPL',port:'USB014',bidi:true,tries:[{mode:'w trakcie zadania',ms:3000,error:'brak odpowiedzi w 3 s'},{mode:'po zakończeniu zadania',ms:420,bytes:30,reply:'<STX>ZT231<ETX>'}]}],hints:[{k:'warn',t:'Kolejki Windows tej drukarki mają włączoną obsługę dwukierunkową (ZDesigner ZT231-203dpi ZPL).'},{k:'ok',t:'Odpowiedź drukarki przychodzi przez kolejkę „ZDesigner ZT231-203dpi ZPL”.'}]};
 await action('usbDiag');await new Promise(r=>setTimeout(r,50));delete window.usbReportMock;
 check($('modal').textContent.includes('obsługę dwukierunkową')&&$('modal').textContent.includes('przychodzi przez kolejkę')&&lastUsbReport.includes('Odczyt przez kolejkę Windows')&&lastUsbReport.includes('po zakończeniu zadania: 420 ms')&&lastUsbReport.includes('dwukierunkowa tak'),'USB report shows hints and the queue read');
 await action('close');
 window.failUsb=true;await chooseUsb('\\\\?\\usb#vid_0a5f&pid_0166#D4J9#{x}').catch(()=>{});delete window.failUsb;
 check($('content').textContent.includes('Nie udało się odczytać drukarki')&&$('content').textContent.includes('nie odpowiedziała')&&$('content').querySelector('[data-a=cfgRetry]'),'USB read error stays on the page');
 // Updater: public releases without any token, newer release, install request with the tag; quiet start-up check fills the menu badge.
 await action('update');check(!$('gh')&&!$('modal').querySelector('[data-a=openToken]')&&$('modal').textContent.includes('nie wymaga żadnego konta'),'Updater needs no token');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check($('release').textContent.includes('Masz najnowszą wersję')&&!invoked.some(([c,a])=>c==='update'&&a&&'token' in a),'Updater: up to date, no token sent');
 $("uiCheck").click();await new Promise(r=>setTimeout(r,40));check($("uiGet"),"Interface offer");
 $("uiGet").click();await new Promise(r=>setTimeout(r,40));check(invoked.some(([c,a])=>c==="interface_update"&&a.action==="install"&&a.digest==="test"),"Interface digest pinned");
 $('modal').querySelector('[data-a=openReleases]').click();check(invoked.some(([c,a])=>c==='open_page'&&a.page==='releases'),'Releases page opens');
 await action('close');
 window.updateMock=a=>a.install?(window.installed=a.install,{version:a.install,newer:true}):{source:'release',version:'v1.09',current:'1.08',newer:true,date:'2026-12-18T10:00:00Z',size:9.5e6,notes:'Nowe: aktualizacje z Releases'};
 localStorage.removeItem('printhub.updAt');await autoUpdate();
 check(updateFound?.version==='v1.09'&&$('nav').textContent.includes('Nowa wersja v1.09'),'Start-up check shows the new version');
 await action('update');check($('release').textContent.includes('v1.09')&&$('release').textContent.includes('Co nowego'),'Updater shows the release');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check($('modal').querySelector('[type=submit]').textContent.includes('Zainstaluj v1.09'),'Install button names the version');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check(window.installed==='v1.09','Install asks for exactly that release');
 await action('close');delete window.updateMock;updateFound=null;render();
 localStorage.setItem('printhub.updAt',String(Date.now()));const calls=invoked.length;await autoUpdate();check(invoked.length===calls,'Start-up check waits 6 hours');
 // Quick finder: printer by IP opens its card, a page by name.
 const target=printers().find(p=>p.ip);finder();$('findQ').value=target.ip;$('findQ').dispatchEvent(new Event('input'));
 check($('findList').querySelector('.findItem.sel')?.textContent.includes(target.name),'Finder finds a printer by IP');
 $('modal').querySelector('form').requestSubmit();await new Promise(r=>setTimeout(r,30));
 check($('modal').dataset.card===target.id,'Finder opens the printer card');
 await action('close');finder();$('findQ').value='histor';$('findQ').dispatchEvent(new Event('input'));$('modal').querySelector('form').requestSubmit();await new Promise(r=>setTimeout(r,30));
 check(page===4&&!$('modal').open,'Finder opens a page');page=0;render();
 // Notes and history on the printer card.
 await action('device',target.id);$('noteText').value='Wymieniona głowica';await action('addNote',target.id);
 check(printer(target.id).notes[0].text==='Wymieniona głowica'&&$('modal').textContent.includes('Notatki i historia (1)')&&$('modal').open,'Note added on the card');
 check(text(printer(target.id)).includes('wymieniona głowica'),'Notes are searchable');
 $('noteText').value='Druga';$('noteText').focus();$('modal').querySelector('form').requestSubmit();await new Promise(r=>setTimeout(r,30));
 check($('modal').open&&printer(target.id).notes.length===2,'Enter in the note adds it and keeps the card');
 await action('delNote',target.id+'|0');await action('delNote',target.id+'|0');check(!printer(target.id).notes&&$('modal').open,'Notes removed');
 check($('modal').querySelector('[data-a=webPanel]')&&$('modal').querySelector('[data-a=copyIP]'),'Card links');
 await action('webPanel',target.id);check(invoked.some(([c,a])=>c==='open_page'&&a.page==='printer'&&a.ip===target.ip),'Printer web page');

 // v1.12: configuration copy, change check, restore, fleet drift check and printer replacement.
 {
  const tick=(ms=150)=>new Promise(r=>setTimeout(r,ms));
  const withIp=printers().filter(p=>p.ip),p0=withIp[0],p1=withIp[1],pageBefore=page;
  await action('device',p0.id);check($('modal').textContent.includes('Kopia konfiguracji i zmiany')&&$('modal').textContent.includes('Zapisz kopię konfiguracji'),'Card offers a configuration copy');
  await action('blSave',p0.id);await tick();
  const b=db.baselines[p0.id];
  check(b&&b.values['media.speed']==='4'&&b.model==='ZT411'&&b.serial==='SRC1234'&&!JSON.stringify(b).toLowerCase().includes('passphrase'),'Copy keeps the settings and no secrets');
  check($('modal').textContent.includes('Zapisano kopię'),'Saving the copy is confirmed');
  await action('blCheck',p0.id);await tick();
  check(blLast.get(p0.id).rows.length===0&&$('modal').textContent.includes('Ustawienia zgodne z kopią'),'Unchanged printer matches its copy');
  b.values['media.speed']='2';b.values['print.tone_zpl']='10.0';
  await action('blCheck',p0.id);await tick();
  const x=blLast.get(p0.id);
  check(x.rows.length===1&&x.rows[0].k==='media.speed'&&x.rows[0].was==='2'&&x.rows[0].now==='4','Only the real change is reported (10.0 equals 10)');
  check($('modal').textContent.includes('Przywróć wartości z kopii')&&$('modal').textContent.includes('Prędkość'),'Changes are listed with a restore button');
  window.invoked.length=0;await action('blRestore',p0.id);
  check($('modal').textContent.includes('Przywrócić wartości z kopii?'),'Restore asks first');
  $('modal').querySelector('[type=submit]').click();await tick(300);
  const rs=window.invoked.find(c=>c[1]?.request?.op==='varset')?.[1].request;
  check(rs?.vars.length===1&&rs.vars[0].k==='media.speed'&&rs.vars[0].v==='2'&&rs.confirmNetwork===false,'Restore sends only the changed value');
  check(db.history[0].action==='Przywrócenie z kopii','Restore is logged');
  // A different serial number means the printer was swapped.
  b.serial='OLD0001';await action('device',p0.id);await action('blCheck',p0.id);await tick();
  check($('modal').textContent.includes('Numer seryjny jest inny'),'A swapped printer is flagged');
  await action('close');
  // Fleet check.
  await blSaveOne(p1.id);db.baselines[p1.id].values['media.speed']='9';b.serial='SRC1234';b.values['media.speed']='4';
  page=8;render();check($('driftPanel')&&$('driftPanel').textContent.includes('Kontrola zmian konfiguracji'),'Fleet page has the drift panel');
  await action('blFleet');await tick(300);
  check(blFleet.rows.length>=2&&$('driftOut').textContent.includes('Zmiany: 1'),'Fleet check finds the one changed printer');
  check(!blFleet.running&&db.drift.last>0,'Fleet check finishes and remembers the time');
  $('driftHours').value='12';$('driftHours').dispatchEvent(new Event('change',{bubbles:true}));await tick();
  check(db.drift.hours===12,'Automatic check interval is stored');db.drift.hours=0;
  // Replacement: the new printer inherits the settings, name and address of the old one.
  b.values['ezpl.print_width']='800';b.dpm=8;
  await action('device',p0.id);await action('blReplace',p0.id);check($('modal').textContent.includes('Wymiana drukarki'),'Replacement explains the steps');
  $('modal').querySelector('[type=submit]').click();await tick();
  check(page===SETUP_PAGE&&cfg.replace?.id===p0.id,'Replacement opens the new printer wizard');
  await chooseUsb('\\\\?\\usb#vid_0a5f&pid_0166#D4J9#{x}');await tick();
  check(cfg.on.wired&&cfg.net.internal_wired.protocol==='permanent'&&cfg.net.internal_wired.addr===p0.ip,'The new printer gets the old address');
  check(cfg.v['media.speed']==='4'&&cfg.v['ezpl.print_width']==='100','Settings come from the copy, converted to the new resolution');
  const name=p0.name,oldSerial=p0.serial;
  await blFinishReplace();
  check(printer(p0.id).serial==='D4J9'&&printer(p0.id).name===name&&printer(p0.id).notes[0].text.includes('Wymieniona drukarka')&&!cfg.replace,'Replacement updates the same inventory entry');
  check(db.baselines[p0.id].serial!=='OLD0001','A fresh copy is stored for the new printer');
  page=pageBefore;wizReset();render();
 }

 // v1.13: operator mode, watched folder, USB bridge, warehouse plan.
 {
  const tick=(ms=150)=>new Promise(r=>setTimeout(r,ms));
  const p0=printers().find(p=>p.ip),pageBefore=page;
  const submit=async()=>{$('modal').querySelector('[type=submit]').click();await tick(250)};
  // --- Operator printing
  page=OPER_PAGE;render();check($('content').textContent.includes('Brak szablonów etykiet'),'Operator page starts empty');
  await action('opSample');check(db.opTemplates.length===1&&$('content').textContent.includes('Lokalizacja')&&$('content').textContent.includes('Kod'),'Sample template becomes a form');
  const tpl=db.opTemplates[0];
  const z=opBuild(tpl,{Nazwa:'A^B~C',Lokalizacja:'L1',Kod:'123'},3);
  check(z.includes('^PQ3^XZ')&&z.includes('FDA B C^FS')&&!z.includes('{'),'Fields are filled in, ^ and ~ removed, copies added');
  check(opBuild({zpl:'^XA^PQ9,0,1,N^FD{a}^FS^XZ'},{a:'x'},2).match(/\^PQ/g).length===1,'An old ^PQ is replaced');
  for(const bad of [0,501,'x'])check((()=>{try{opBuild(tpl,{},bad);return false}catch{return true}})(),'Copies '+bad+' refused');
  op.printer=p0.id;render();
  await action('opPrint');check($('opErr').textContent.includes('Wypełnij'),'Empty fields block printing');
  for(const [n,v] of [['Nazwa','Klej'],['Lokalizacja','A-12'],['Kod','4006381333931']]){const el=document.querySelector('[data-opf="'+n+'"]');el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))}
  $('opCopies').value='2';$('opCopies').dispatchEvent(new Event('input',{bubbles:true}));
  window.invoked.length=0;await action('opPrint');await tick(250);
  const pr=window.invoked.find(c=>c[1]?.request?.op==='print')?.[1].request;
  check(pr&&pr.zpl.includes('FDKlej^FS')&&pr.zpl.includes('A-12')&&pr.zpl.includes('^PQ2^XZ')&&pr.printer.id===p0.id,'Operator print sends the filled label');
  check($('content').textContent.includes('Ostatnie wydruki')&&db.history[0].action==='Druk (operator)','Print is shown and logged');
  window.printErr='Brak odpowiedzi drukarki (limit czasu)';await action('opPrint');await tick(250);delete window.printErr;
  check(op.log[0].ok===false,'A failed print is reported');
  // --- Operator lock
  await action('opLock');$('opPin').value='12';await submit();check($('err').textContent.includes('PIN'),'A short PIN is refused');
  $('opPin').value='1234';await submit();
  check(operatorOn()&&$('nav').textContent.includes('Wyjdź z trybu operatora')&&!$('nav').textContent.includes('Flota')&&!$('nav').textContent.includes('Szukaj'),'Operator mode hides the rest of the program');
  page=0;render();check(page===OPER_PAGE,'Operator mode keeps the printing page');
  await action('opUnlock');$('opPin').value='9999';await submit();check(operatorOn()&&$('err').textContent.includes('Zły PIN'),'A wrong PIN does not unlock');
  $('opPin').value='1234';await submit();check(!operatorOn()&&$('nav').textContent.includes('Flota')===false&&$('nav').textContent.includes('Szukaj'),'The right PIN unlocks');
  // --- Watched folder
  window.hotFinished=[];hot.cfg={folder:'C:\\Etykiety\\Wejscie',printer:p0.id,on:true};
  window.hotFiles=[{name:'a.zpl',size:14,text:'^XA^FDa^FS^XZ'}];window.invoked.length=0;await hotTick();
  check(window.invoked.some(c=>c[1]?.request?.op==='print'&&c[1].request.zpl==='^XA^FDa^FS^XZ')&&window.hotFinished[0]?.ok===true&&hot.done===1,'A dropped file is printed and moved to "gotowe"');
  window.printErr='Niepoprawne zadanie ZPL (^XA/^XZ)';window.hotFiles=[{name:'bad.zpl',size:5,text:'hello'}];await hotTick();
  check(window.hotFinished[1]?.ok===false&&window.hotFinished[1].name==='bad.zpl'&&hot.failed===1,'A file that is not ZPL goes to "bledy" at once');
  window.printErr='Brak odpowiedzi drukarki (limit czasu)';
  for(let i=1;i<=2;i++){window.hotFiles=[{name:'wait.zpl',size:5,text:'^XA^XZ'}];await hotTick()}
  check(window.hotFinished.length===2&&hot.msg.includes('ponawiam'),'A silent printer keeps the file for another try');
  window.hotFiles=[{name:'wait.zpl',size:5,text:'^XA^XZ'}];await hotTick();
  check(window.hotFinished[2]?.ok===false&&window.hotFinished[2].name==='wait.zpl','After three failures the file goes to "bledy"');
  delete window.printErr;hot.cfg.on=false;
  page=AUTO_PAGE;render();$('hotFolder').value='C:\\Etykiety\\Wejscie';$('hotPrinter').value=p0.id;
  await action('hotToggle');check(hot.cfg.on&&ls.get('hot').on&&$('content').textContent.includes('Działa'),'The folder can be started from the page');
  await action('hotToggle');check(!hot.cfg.on,'And stopped');
  $('hotFolder').value='';hot.cfg.on=false;await action('hotToggle').catch(e=>{window.hotErr2=String(e)});check(window.hotErr2?.includes('Podaj folder'),'Starting without a folder is refused');delete window.hotErr2;
  // --- USB bridge
  window.usbPrinters=[{path:'usb#1',pid:'0166',serial:'D4J9',model:'ZD421'}];await brRefresh();render();
  check($('brUsb').textContent.includes('ZD421')&&$('content').textContent.includes('Most USB do sieci'),'The bridge lists USB printers');
  $('brUsb').value='usb#1';$('brPort').value='9101';$('brAllow').value='10.20.0.0/24, 10.30.0.5';window.invoked.length=0;
  await action('brToggle');const bc=window.invoked.find(c=>c[0]==='bridge_start')?.[1].config;
  check(bc&&bc.port===9101&&bc.usb==='usb#1'&&bc.lan===false&&bc.allow.length===2&&bc.allow[0]==='10.20.0.0/24','The bridge starts with the chosen settings');
  check($('content').textContent.includes('Zatrzymaj most')&&$('brOut').textContent.includes('Działa'),'The bridge shows it is running');
  await action('brToggle');check(!br.st.running&&$('brOut').textContent.includes('Zatrzymany'),'The bridge stops');
  check($('content').textContent.includes('PrintHUB-CLI.exe status'),'The CLI examples are shown');
  // --- Warehouse plan
  window.usbPrinters=[];page=MAP_PAGE;render();check($('content').textContent.includes('Brak planu hali'),'Plan page starts empty');
  await action('mpNew');$('mpName').value='Hala B';await submit();
  check(db.maps.length===1&&mp.edit&&$('content').textContent.includes('Nieumieszczone'),'A new plan opens in edit mode');
  await action('mpPick',p0.id);const map=$('mpMap'),r=map.getBoundingClientRect();
  map.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*.25,clientY:r.top+r.height*.5}));await tick();
  const pin=db.maps[0].pins[p0.id];
  check(pin&&Math.abs(pin.x-25)<1&&Math.abs(pin.y-50)<1&&document.querySelector('.mpPin'),'A printer is placed where the plan was clicked');
  await action('mpEdit');document.querySelector('.mpPin').click();await tick(250);
  check($('modal').open&&$('modal').textContent.includes('Kopia konfiguracji'),'Clicking a pin opens the printer card');await action('close');
  const png=await new Promise(res=>{const c=document.createElement('canvas');c.width=40;c.height=20;c.toBlob(res,'image/png')});
  const small=await mpResize(new File([png],'a.png',{type:'image/png'}));
  check(small.startsWith('data:image/jpeg;base64,'),'A plan image is shrunk to JPEG');
  check(await mpResize(new File(['x'],'a.gif',{type:'image/gif'})).then(()=>false,()=>true),'Other image types are refused');
  await action('mpEdit');await action('mpDelete',db.maps[0].id);await submit();check(db.maps.length===0,'A plan can be deleted');
  page=pageBefore;ls.set('operator',false);ls.set('hot',{folder:'',printer:'',on:false});render();
 }
 {
  // --- Printer label: location from the inventory, other data from the printer
  const tick=(ms=150)=>new Promise(r=>setTimeout(r,ms));
  const submit=async()=>{$('modal').querySelector('[type=submit]').click();await tick(400)};
  const assetCalls=()=>window.invoked.filter(c=>c[0]==='execute'&&c[1].request.op==='asset').map(c=>c[1].request);
  await action('close');page=0;render();
  const a=printer('0'),b=printer('2');delete a.location;delete b.location;
  await action('device','0');check($('modal').querySelector('[data-a=asCard]'),'The printer card has the label button');
  await action('asCard','0');check($('modal').querySelector('[data-asloc="0"]')&&$('asWhere').value==='self','The label dialog asks for the location');
  window.invoked.length=0;await submit();
  check(assetCalls().length===1&&assetCalls()[0].print,'Location is optional');
  await action('asCard','0');window.invoked.length=0;
  $('modal').querySelector('[data-asloc="0"]').value='Magazyn A';await submit();await tick(300);
  let req=assetCalls();
  check(a.location==='Magazyn A'&&req.length===1&&req[0].print===true&&req[0].printer.location==='Magazyn A','The label prints on the printer itself with the saved location');
  choose(['0','2']);page=2;render();check($('content').textContent.includes('Etykiety drukarek · 2'),'The labels page has the printer label panel');
  await action('asOpen');$('asAll').value='Hala B';await action('asFill');
  check($('modal').open&&$('modal').querySelector('[data-asloc="0"]').value==='Magazyn A'&&$('modal').querySelector('[data-asloc="2"]').value==='Hala B','Fill sets only empty locations');
  $('asWhere').value='5';window.invoked.length=0;await submit();await tick(600);
  req=assetCalls();const last=req.at(-1);
  check(req.length===3&&req.slice(0,2).every(r=>!r.print)&&last.print===true&&last.printer.id==='5'&&last.labels.length===2&&last.labels[0].name==='Zebra 0'&&last.labels[1].location==='Hala B'&&b.location==='Hala B','All labels go to one chosen printer after reading each printer');
  check(db.history[0].action==='Etykieta drukarki'&&db.history[0].result.status==='Sukces','The label job is in the history');
  choose([]);page=0;render();
 }
 check(printerHistory({ip:'203.0.113.250',name:'none'}).length===0,'History of an unknown printer is empty');
 await action('close');
 document.title='PASS';
}catch(e){document.title='FAIL '+e.message}
});
