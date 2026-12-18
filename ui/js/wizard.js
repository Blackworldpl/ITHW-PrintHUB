'use strict';
// Kreator nowej drukarki: kroki, gotowe konfiguracje, test połączenia z diagnozą, narzędzia drukarki i podsumowanie.
// Działa na stanie `cfg` ze strony „Nowa drukarka” (setup.js); do drukarki rozmawia tymi samymi operacjami.
const WIZ_PROFILES=[
 {id:'ship',title:'Wysyłka 100 × 150 mm',hint:'Etykiety kurierskie z przerwą, odrywanie.',v:{'ezpl.media_type':'gap/notch','ezpl.print_width':'100','zpl.label_length':'150','media.printmode':'T'}},
 {id:'stock',title:'Magazyn 100 × 50 mm',hint:'Etykiety z przerwą, odrywanie.',v:{'ezpl.media_type':'gap/notch','ezpl.print_width':'100','zpl.label_length':'50','media.printmode':'T'}},
 {id:'shelf',title:'Półka 60 × 30 mm',hint:'Małe etykiety z przerwą, odrywanie.',v:{'ezpl.media_type':'gap/notch','ezpl.print_width':'60','zpl.label_length':'30','media.printmode':'T'}},
 {id:'mark',title:'Czarny znacznik 100 × 150 mm',hint:'Etykiety z czarnym znacznikiem z tyłu.',v:{'ezpl.media_type':'mark','ezpl.print_width':'100','zpl.label_length':'150','media.printmode':'T'}}
];
const WIZ_STEPS=['Połącz','Poznaj drukarkę','Konfiguracja','Zapis i sprawdzenie','Test połączenia'];
const wizState={diag:null,waiting:false,cancel:false};
function wizStep(){
 if(!cfg.device)return 0;
 if(wizState.diag?.ok)return 5;
 if(wizState.diag||cfg.result)return cfg.result&&!wizState.diag?3:4;
 return Object.values(cfg.on).some(Boolean)?2:1
}
function wizSteps(){
 const cur=wizStep();
 return `<div class="wizSteps" aria-label="Kroki konfiguracji">${WIZ_STEPS.map((t,i)=>`<div class="wizStep ${i<cur?'done':i===cur?'now':''}"><b>${i<cur?'✓':i+1}</b><span>${t}</span></div>`).join('')}</div>`
}
function wizProfiles(){
 return `<div class="panel stack"><div><h3>Gotowe konfiguracje</h3><p class="muted">Jedno kliknięcie wypełnia nośnik i tryb pracy. Resztę możesz zmienić na kafelkach, a nic nie jest wysyłane, dopóki nie klikniesz „Wyślij konfigurację”.</p></div><div class="row wizRow">${WIZ_PROFILES.map(p=>btn('cfgProfile',`<b>${esc(p.title)}</b><small>${esc(p.hint)}</small>`,'profileBtn',p.id)).join('')}${btn('cfgPaste','Wklej kod…','flat')}${btn('cfgCopy','Kopiuj z drukarki w sieci…','flat')}</div></div>`
}
function wizApplyProfile(id){
 const p=WIZ_PROFILES.find(x=>x.id===id);if(!p)return;
 Object.assign(cfg.v,p.v);
 for(const t of TILES)if(t.keys?.some(k=>k in p.v))cfg.on[t.id]=true;
 cfg.checks=cfg.result=null;wizState.diag=null;render();info('Wczytano: '+p.title+'. Sprawdź kafelki i wyślij konfigurację.')
}
// ---- addresses -------------------------------------------------------------------------------
const ipNum=a=>String(a).split('.').reduce((n,o)=>n*256+(+o),0);
const ipOk=a=>/^\d{1,3}(\.\d{1,3}){3}$/.test(a)&&String(a).split('.').every(o=>+o<=255);
function sameSubnet(a,b,mask){
 if(!ipOk(a)||!ipOk(b))return null;
 const m=ipOk(mask)?ipNum(mask):0xFFFFFF00;
 return ((ipNum(a)^ipNum(b))&m)===0
}
// The address the printer has or will have: the one being set, else the one we are connected to.
function wizTarget(){
 const w=cfg.on.wired&&cfg.net.internal_wired,f=cfg.on.wifi&&cfg.net.wlan;
 for(const n of [w,f])if(n&&n.protocol==='permanent'&&ipOk(String(n.addr||'').trim()))return {ip:n.addr.trim(),mask:n.netmask||'255.255.255.0',static:true};
 if(cfg.source?.kind==='net')return {ip:cfg.source.ip,mask:'',static:false};
 return {ip:wizState.ip||'',mask:'',static:false}
}
// ---- diagnosis -------------------------------------------------------------------------------
function wizFindings(r,mask){
 const out=[],p=r.ports||{},raw=!!p['9100'],web=!!p['80']||!!p['443'];
 const same=r.local?sameSubnet(r.local,r.ip,mask):null;
 if(same===false)out.push({bad:true,t:`Ten komputer ma adres ${r.local}, a drukarka ${r.ip}. To różne podsieci${mask?'':' (przy masce 255.255.255.0)'}, więc bez routingu się nie zobaczą.`,fix:'Ustaw drukarce adres z tej samej podsieci co komputer albo sprawdź bramę domyślną. Dla kabla USB i DHCP użyj „Drukuj konfigurację sieci”, żeby zobaczyć, jaki adres dostała.'});
 if(raw){
  out.push({ok:true,t:'Port 9100 (druk) jest otwarty. Drukarka przyjmuje dane.'});
  if(!r.ping)out.push({t:'Ping nie dostaje odpowiedzi, ale druk działa. W niektórych sieciach ICMP jest zablokowany i to jest normalne.'})
 }else if(r.ping&&web){
  out.push({bad:true,t:'Drukarka jest w sieci i ma stronę WWW, ale port 9100 jest zamknięty.',fix:'Otwórz panel WWW drukarki i sprawdź, czy włączony jest druk „raw” na porcie 9100. Sprawdź też firewall między komputerem a drukarką.'})
 }else if(r.ping){
  out.push({bad:true,t:'Drukarka odpowiada na ping, ale żaden port nie jest otwarty.',fix:'Zwykle blokuje to firewall albo lista dozwolonych adresów (Zebra ma ją w ustawieniach sieci). Sprawdź też, czy pod tym adresem na pewno jest drukarka, a nie inne urządzenie.'})
 }else{
  out.push({bad:true,t:'Brak odpowiedzi. Nie ma pingu ani otwartych portów.',fix:'Sprawdź po kolei: 1) czy drukarka jest włączona i skończyła restart (zajmuje to do minuty), 2) kabel sieciowy i diody przy gnieździe, 3) czy DHCP nie dało innego adresu (wydrukuj konfigurację sieci), 4) czy adres nie jest zajęty przez inne urządzenie, 5) przy Wi-Fi: SSID, hasło i pasmo 2,4 GHz, 6) VLAN i firewall.'})
 }
 return out
}
async function wizCheck(ip,mask){
 const r=await call('net_check',{ip});
 const findings=wizFindings(r,mask);
 const d={ip,ok:!!r.ports?.['9100'],r,findings,at:now()};
 if(d.ok){
  try{const s=await execute({op:'status',printer:{...(printers().find(x=>x.ip===ip)||{name:cfg.device?.name||'',ip,serial:''}),ip,serial:''},network:{...db.network}});d.status=s.state||s.detail||'';d.statusBad=!!s.attention}
  catch(e){d.status='Port jest otwarty, ale drukarka nie odpowiedziała na pytanie o stan: '+friendly(e,{ip});d.statusBad=true}
 }
 return d
}
async function wizTest(){
 const t=wizTarget();let ip=($('wizIp')?.value||t.ip||'').trim();
 if(!ipOk(ip))throw Error('Wpisz adres IPv4 drukarki, który chcesz sprawdzić.');
 wizState.ip=ip;wizState.cancel=false;wizState.diag={busy:true,ip};render();
 try{wizState.diag=await wizCheck(ip,t.mask);sounds.play(wizState.diag.ok&&!wizState.diag.statusBad?'sukces':'uwaga')}
 catch(e){wizState.diag=null;throw e}
 finally{render()}
}
// After a restart or a new address the printer needs a while: ask every 5 s, up to 2 minutes.
async function wizWait(){
 const t=wizTarget();const ip=($('wizIp')?.value||t.ip||'').trim();
 if(!ipOk(ip))throw Error('Wpisz adres IPv4 drukarki.');
 wizState.ip=ip;wizState.waiting=true;wizState.cancel=false;
 const end=Date.now()+120e3;
 try{
  while(!wizState.cancel&&Date.now()<end){
   wizState.diag={busy:true,ip,waiting:Math.ceil((end-Date.now())/1000)};render();
   const d=await wizCheck(ip,t.mask).catch(()=>null);
   if(d&&d.ok){wizState.diag=d;sounds.play('sukces');return}
   if(d)wizState.diag={...d,waiting:Math.ceil((end-Date.now())/1000),busy:true};
   render();await new Promise(r=>setTimeout(r,5000))
  }
  wizState.diag=wizState.diag?{...wizState.diag,busy:false,waiting:0}:null
 }finally{wizState.waiting=false;render()}
}
function wizDiagView(){
 const d=wizState.diag,t=wizTarget(),usb=cfg.source?.kind==='usb';
 const form=`<div class="row wizRow"><label>Adres IPv4 drukarki<input id="wizIp" value="${esc(d?.ip||wizState.ip||t.ip||'')}" placeholder="np. 192.0.2.50" autocomplete="off"></label>${btn('cfgDiag','Sprawdź połączenie','primary')}${btn('cfgWait','Poczekaj na drukarkę (do 2 min)','flat')}${usb?btn('cfgNetLabel','Drukuj konfigurację sieci','flat'):''}</div>`;
 let body='';
 if(d?.busy)body=`<p>${d.waiting?`Czekam na drukarkę ${esc(d.ip)}… zostało ${d.waiting} s.`:'Sprawdzanie…'}</p>${wizState.waiting?btn('cfgWaitStop','Przerwij','flat'):''}`;
 else if(d)body=`<div class="stack">${d.findings.map(f=>`<div class="cardMsg ${f.ok?'good':f.bad?'badMsg':''}"><b>${esc(f.t)}</b>${f.fix?`<p>${esc(f.fix)}</p>`:''}</div>`).join('')}${d.status?`<div class="cardMsg ${d.statusBad?'badMsg':'good'}"><b>Stan drukarki: ${esc(d.status)}</b></div>`:''}<p class="muted">Komputer: ${esc(d.r.local||'nieznany adres')} · ping ${d.r.ping?'tak':'nie'} · porty: ${Object.entries(d.r.ports).map(([k,v])=>k+(v?' otwarty':' zamknięty')).join(', ')}</p>${d.ok?`<div class="row">${btn('cfgDone','Zakończ i przejdź do podsumowania','primary')}</div>`:''}</div>`;
 else body=`<p class="muted">${usb?'Po zapisie przez USB drukarka z nowym adresem sieciowym zwykle potrzebuje restartu. Wpisz adres, który jej ustawiłeś (przy DHCP odczytasz go z wydruku konfiguracji sieci) i kliknij „Poczekaj na drukarkę”.':'Sprawdzę ping, porty drukarki (9100, 80, 443, 515) i to, czy komputer i drukarka są w tej samej podsieci, a potem zapytam drukarkę o stan.'}</p>`;
 return `<div class="panel stack"><div><h3>Test połączenia i diagnoza</h3></div>${form}${body}</div>`
}
// ---- tools -----------------------------------------------------------------------------------
const WIZ_TOOLS=[
 ['cfgToolConfig','Drukuj konfigurację','Wydruk wszystkich ustawień drukarki.'],
 ['cfgToolNet','Drukuj konfigurację sieci','Adres IP, maska, brama, Wi-Fi.'],
 ['cfgToolFeed','Wysuń etykietę','Jedna pusta etykieta.'],
 ['cfgToolCal','Kalibruj nośnik','Dopasowanie czujnika do etykiet.'],
 ['cfgToolAll','Pełny odczyt ustawień','Wszystkie ustawienia do przeglądania i kopiowania.'],
 ['cfgToolConsole','Konsola ZPL / SGD','Własne polecenia i odpowiedź drukarki.'],
 ['cfgToolNetReset','Przywróć ustawienia sieci','Kasuje adres IP i Wi-Fi (z potwierdzeniem).'],
 ['cfgToolFactory','Przywróć ustawienia fabryczne','Kasuje całą konfigurację (z potwierdzeniem).']
];
function wizAfter(){
 const tools=`<details class="panel wizTools"><summary><h3>Narzędzia drukarki</h3></summary><div class="toolGrid">${WIZ_TOOLS.map(([a,t,h])=>btn(a,`<b>${t}</b><small>${h}</small>`,'profileBtn'+(/Reset|Factory/.test(a)?' dangerBtn':''))).join('')}</div></details>`;
 const sum=wizState.diag?.ok?wizSummary():'';
 return `${sum}${wizDiagView()}${tools}`
}
function wizSource(){const p=sourcePrinter();return {...p,serial:cfg.device?.serial||p.serial||''}}
async function wizRun(op,extra={}){
 return execute({op,printer:wizSource(),network:{...db.network},...extra})
}
async function wizTool(a){
 switch(a){
 case 'cfgToolConfig':await wizRun('printConfig');return info('Konfiguracja wysłana do druku.');
 case 'cfgToolNet':case 'cfgNetLabel':await wizRun('printNetwork');return info('Konfiguracja sieci wysłana do druku.');
 case 'cfgToolFeed':await wizRun('feed');return info('Etykieta wysunięta.');
 case 'cfgToolCal':await wizRun('calibrate');return info('Kalibracja uruchomiona. Zaczekaj, aż drukarka skończy.');
 case 'cfgToolAll':{
  const r=await wizRun('dump');
  const text=String(r.report||'');
  dialog('Wszystkie ustawienia',`<input id="allQ" placeholder="Szukaj w ustawieniach…" autocomplete="off"><pre id="allOut" class="rawCode tall">${esc(text)}</pre><p class="muted">${text.split(/\r?\n/).length} linii. Możesz je skopiować i wkleić jako kod w innym kreatorze.</p>`,async()=>{await copyText(text,'Skopiowano wszystkie ustawienia');return false},'Kopiuj całość');
  $('allQ').oninput=e=>{const q=e.target.value.toLowerCase();$('allOut').textContent=q?text.split(/\r?\n/).filter(l=>l.toLowerCase().includes(q)).join('\n'):text};
  return
 }
 case 'cfgToolConsole':return wizConsole();
 case 'cfgToolNetReset':return wizDanger('Przywrócić ustawienia sieci?','Adres IP, maska, brama i Wi-Fi wrócą do domyślnych (DHCP). Drukarka może zniknąć z sieci, a ta karta zostanie połączona tylko po USB.','^XA^JUN^XZ','SIEĆ');
 case 'cfgToolFactory':return wizDanger('Przywrócić ustawienia fabryczne?','Cała konfiguracja drukarki (nośnik, jakość, sieć, nazwa) wróci do ustawień fabrycznych. Tego nie da się cofnąć, chyba że masz zapisany szablon lub wydruk konfiguracji.','^XA^JUF^XZ','RESET');
 }
}
function wizDanger(title,text,cmd,word){
 dialog(title,`<p class="danger">${esc(text)}</p><p>${esc(cfg.device.model)} · SN ${esc(cfg.device.serial||'—')} · ${cfg.source.kind==='usb'?'USB':esc(cfg.source.ip)}</p><label>Aby potwierdzić, wpisz <b>${word}</b><input id="wizConfirm" autocomplete="off"></label>`,async()=>{
  if($('wizConfirm').value.trim().toUpperCase()!==word)throw Error('Wpisz '+word+', żeby potwierdzić.');
  $('modal').close();
  await guarded(()=>execute({op:'console',printer:wizSource(),network:{...db.network},text:cmd}));
  logSetup(wizSource(),'Zresetowano',cmd);cfg.result=cfg.checks=null;wizState.diag=null;
  await save().catch(fail);render();info('Polecenie wysłane. Odczytaj drukarkę ponownie.');sounds.play('uwaga')
 },'Wykonaj',true)
}
function wizConsole(){
 dialog('Konsola drukarki',`<p class="muted">Polecenia idą prosto do tej drukarki (${cfg.source.kind==='usb'?'USB':esc(cfg.source.ip)}), bez kopii zapasowej i bez sprawdzania. Przykłady: <code>~HS</code>, <code>! U1 getvar "device.unique_id"</code>.</p><textarea id="wizCmd" rows="5" spellcheck="false" placeholder='~HI'></textarea><pre id="wizOut" class="rawCode tall"></pre>`,async()=>{
  const text=$('wizCmd').value.trim();if(!text)throw Error('Wpisz polecenie.');
  if(/\^JU[FNRA]|~JR|\^XA\^SS|device\.restore_defaults|factory/i.test(text))throw Error('Do resetów użyj przycisków w „Narzędziach drukarki”. Mają potwierdzenie.');
  const r=await guarded(()=>execute({op:'console',printer:wizSource(),network:{...db.network},text}));
  $('wizOut').textContent=String(r.response||'(drukarka nic nie odpowiedziała)');return false
 },'Wyślij');
}
// ---- send with address pre-check ---------------------------------------------------------------
async function wizSend(){
 const t=wizTarget();
 const settingAddress=t.static&&!(cfg.source?.kind==='net'&&cfg.source.ip===t.ip);
 if(settingAddress){
  const r=await call('net_check',{ip:t.ip}).catch(()=>null);
  if(r&&(r.ping||Object.values(r.ports||{}).some(Boolean))){
   dialog('Ten adres już odpowiada',`<p class="danger">Pod adresem <b>${esc(t.ip)}</b> coś już jest w sieci (${r.ping?'odpowiada na ping':''}${r.ping&&Object.values(r.ports).some(Boolean)?', ':''}${Object.entries(r.ports).filter(([,v])=>v).map(([k])=>'port '+k).join(', ')}). Dwa urządzenia pod jednym adresem to najczęstsza przyczyna kłopotów z siecią.</p><p>Zmień adres albo wyślij konfigurację mimo to, jeśli wiesz, że to ta sama drukarka.</p>`,async()=>{await sendConfig();return false},'Wyślij mimo to',true);
   return
  }
 }
 await sendConfig();
 if(cfg.result?.accepted&&(cfg.after.restart||settingAddress||cfg.on.wired||cfg.on.wifi)){wizState.diag=null;wizState.ip=t.ip||'';render()}
}
// ---- summary -----------------------------------------------------------------------------------
function wizCard(){
 const d=cfg.device,g=wizState.diag,ok=cfg.checks?.filter(c=>c.ok).length||0,bad=cfg.checks?.filter(c=>c.ok===false).length||0;
 return ['PrintHUB · karta konfiguracji','Data: '+new Date().toLocaleString('pl-PL'),'Model: '+d.model,'Numer seryjny: '+(d.serial||'—'),'Firmware: '+d.firmware,'Rozdzielczość: '+d.dpm+' pkt/mm','Nazwa: '+(d.name||'—'),'Adres IP: '+(g?.ip||'—'),'Połączenie: '+(cfg.source.kind==='usb'?'USB (konfiguracja)':'sieć'),'Stan: '+(g?.status||'—'),cfg.checks?.length?'Ustawienia potwierdzone: '+ok+(bad?', niepotwierdzone: '+bad:''):'Ustawienia: bez zmian','IT HARDWARE'].join('\n')
}
function wizSummary(){
 const d=cfg.device,g=wizState.diag,inv=printers().find(p=>p.ip===g.ip);
 return `<div class="panel stack doneBox"><div class="split"><div><h2>✓ Drukarka gotowa</h2><p>${esc(d.model)} · SN ${esc(d.serial||'—')} · ${esc(g.ip)} · ${esc(g.status||'')}</p></div>${inv?`<span class="badge ok">W ewidencji: ${esc(inv.name||inv.ip)}</span>`:`<span class="badge">Nie ma jej w ewidencji</span>`}</div><div class="row wizRow">${inv?'':btn('cfgAddFound','Dodaj do ewidencji','primary')}${btn('cfgSheet','Drukuj arkusz testowy','flat')}${btn('cfgCardCopy','Kopiuj kartę konfiguracji','flat')}${btn('cfgNext','Konfiguruj następną drukarkę','flat')}</div></div>`
}
async function wizAddFound(){
 const g=wizState.diag,d=cfg.device;
 if(printers().some(p=>p.ip===g.ip))throw Error('Adres '+g.ip+' jest już w ewidencji.');
 const at=now(),entry={id:uid(),ip:g.ip,name:d.name||d.model+' '+g.ip,group:cfg.group||'',inventoryModel:d.model,serial:d.serial||'',detected:{model:d.model,firmware:d.firmware,dpm:d.dpm,serial:d.serial,at}};
 db.printers=[entry,...printers()];await save();render();info('Dodano do ewidencji: '+entry.name)
}
function wizReset(){
 cfg.source=cfg.device=cfg.result=cfg.checks=null;cfg.on={};cfg.v={};cfg.raw='';cfg.unknown=[];cfg.pass='';cfg.error='';
 cfg.net={internal_wired:{protocol:'dhcp'},wlan:{protocol:'dhcp',essid:''}};
 wizState.diag=null;wizState.ip='';render();refreshUsb(true)
}
async function wizAction(a,id){
 switch(a){
 case 'cfgProfile':return wizApplyProfile(id);
 case 'cfgDiag':return wizTest();
 case 'cfgWait':return wizWait();
 case 'cfgWaitStop':wizState.cancel=true;return;
 case 'cfgDone':return render();
 case 'cfgAddFound':return wizAddFound();
 case 'cfgSheet':return testSheet(wizSource()).then(()=>info('Arkusz testowy wysłany do druku.'));
 case 'cfgCardCopy':return copyText(wizCard(),'Skopiowano kartę konfiguracji');
 case 'cfgNext':return wizReset();
 default:if(/^cfgTool|^cfgNetLabel$/.test(a))return wizTool(a)
 }
}
