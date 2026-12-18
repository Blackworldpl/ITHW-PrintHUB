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
 check($('modal').open&&$('modal').dataset.card==='57'&&$('modal').querySelectorAll('.bigActs .big').length===5&&!selected.size,'Row opens printer card');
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
 await action('close');
 window.failUsb=true;await chooseUsb('\\\\?\\usb#vid_0a5f&pid_0166#D4J9#{x}').catch(()=>{});delete window.failUsb;
 check($('content').textContent.includes('Nie udało się odczytać drukarki')&&$('content').textContent.includes('nie odpowiedziała')&&$('content').querySelector('[data-a=cfgRetry]'),'USB read error stays on the page');
 // Updater: public releases without any token, newer release, install request with the tag; quiet start-up check fills the menu badge.
 await action('update');check(!$('gh')&&!$('modal').querySelector('[data-a=openToken]')&&$('modal').textContent.includes('nie wymaga żadnego konta'),'Updater needs no token');
 $('modal').querySelector('[type=submit]').click();await new Promise(r=>setTimeout(r,60));
 check($('release').textContent.includes('Masz najnowszą wersję')&&!invoked.some(([c,a])=>c==='update'&&a&&'token' in a),'Updater: up to date, no token sent');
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
 check(printerHistory({ip:'203.0.113.250',name:'none'}).length===0,'History of an unknown printer is empty');
 await action('close');
 document.title='PASS';
}catch(e){document.title='FAIL '+e.message}
});
