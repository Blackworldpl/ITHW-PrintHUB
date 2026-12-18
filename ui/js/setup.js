'use strict';
// Konfiguracja: setting up a new printer by USB cable or over the network. Tiles turn groups of settings
// on and off; every sent value is read back and marked as accepted or not.
paths.push('M9 2v6m6-6v6M6 8h12v5a6 6 0 0 1-12 0zM12 19v3');
const SETUP_PAGE=pages.push('Nowa drukarka')-1;
const ACTIONS_OPTS=[['calibrate','Kalibracja'],['feed','Wysuń etykietę'],['length','Pomiar długości'],['short cal','Krótka kalibracja'],['no motion','Bez ruchu']];
const CF={
 'device.friendly_name':{label:'Nazwa w drukarce',text:40},
 'ezpl.media_type':{label:'Rodzaj nośnika',opts:[['gap/notch','Etykiety z przerwą'],['mark','Czarny znacznik'],['continuous','Ciągły']]},
 'ezpl.print_method':{label:'Metoda druku',opts:[['direct thermal','Termiczna'],['thermal trans','Termotransferowa (taśma)']]},
 'ezpl.print_width':{label:'Szerokość (mm)',mm:[10,220]},
 'zpl.label_length':{label:'Długość etykiety (mm)',mm:[5,1000]},
 'print.tone_zpl':{label:'Zaczernienie (0–30)',num:[0,30]},
 'media.speed':{label:'Prędkość (1–18 cali/s)',num:[1,18]},
 'zpl.left_position':{label:'Przesunięcie X (pkt)',num:[-9999,9999]},
 'zpl.label_top':{label:'Przesunięcie Y (pkt)',num:[-120,120]},
 'ezpl.tear_off':{label:'Odrywanie (pkt)',num:[-120,120]},
 'media.printmode':{label:'Tryb pracy',opts:[['T','Odrywanie'],['P','Odklejanie'],['R','Nawijanie'],['C','Obcinacz'],['D','Obcinacz z opóźnieniem'],['A','Aplikator'],['K','Kiosk']]},
 'ezpl.power_up_action':{label:'Po włączeniu',opts:ACTIONS_OPTS},
 'ezpl.head_close_action':{label:'Po zamknięciu głowicy',opts:ACTIONS_OPTS},
 'ezpl.print_orientation':{label:'Orientacja wydruku',opts:[['normal','Normalna'],['inverted','Odwrócona (góra etykiety wychodzi pierwsza)']]},
 'bluetooth.enable':{label:'Bluetooth',opts:[['on','Włączony'],['off','Wyłączony']]},
 'bluetooth.discoverable':{label:'Widoczność Bluetooth',opts:[['on','Widoczna dla innych urządzeń'],['off','Ukryta']]}
};
const TILES=[
 {id:'name',title:'Nazwa',hint:'Nazwa zapisana w drukarce (bez polskich znaków). Pojawia się na wydruku konfiguracji i w skanie sieci.',keys:['device.friendly_name']},
 {id:'wired',title:'Sieć przewodowa',hint:'DHCP albo stały adres IPv4. Nowy adres zaczyna działać po restarcie drukarki.',net:'internal_wired'},
 {id:'wifi',title:'Wi-Fi',hint:'WPA2-PSK. Hasło nie jest nigdzie zapisywane: do drukarki trafia tylko wyliczony z niego klucz.',net:'wlan'},
 {id:'media',title:'Nośnik',hint:'Rodzaj etykiet, metoda druku i format. Puste pole zostaje bez zmian.',keys:['ezpl.media_type','ezpl.print_method','ezpl.print_width','zpl.label_length','ezpl.print_orientation']},
 {id:'quality',title:'Jakość druku',hint:'Zaczernienie, prędkość i przesunięcia.',keys:['print.tone_zpl','media.speed','zpl.left_position','zpl.label_top','ezpl.tear_off']},
 {id:'mode',title:'Tryb pracy',hint:'Odrywanie, odklejanie, obcinacz oraz co drukarka robi po włączeniu i zamknięciu głowicy.',keys:['media.printmode','ezpl.power_up_action','ezpl.head_close_action']},
 {id:'bluetooth',title:'Bluetooth',hint:'Tylko modele z Bluetooth (np. ZD z modułem, ZQ, QLn). Na pozostałych drukarka zgłosi to w wyniku.',keys:['bluetooth.enable','bluetooth.discoverable']},
 {id:'clock',title:'Zegar',hint:'Data i godzina z tego komputera. Drukarki bez zegara zgłoszą to w wyniku.'},
 {id:'after',title:'Po zapisie',hint:'Kolejne kroki po wysłaniu konfiguracji.'}
];
const cfg={pass:'',source:null,device:null,on:{},v:{},net:{internal_wired:{protocol:'dhcp'},wlan:{protocol:'dhcp',essid:''}},after:{calibrate:false,restart:false,test:false,add:true},raw:'',unknown:[],sendRaw:false,checks:null,result:null,usb:[],usbAt:0,group:''};
const dpm=()=>cfg.device?.dpm||8;
const mmOf=(k,dots)=>{const n=+dots;return Number.isFinite(n)&&n>0?String(Math.round(n/dpm()*10)/10):''};

function setupView(){
 const d=cfg.device,src=cfg.source;
 const usb=`<div class="stack"><div class="split"><h3>USB</h3><div class="row">${btn('usbDiag','Diagnostyka USB','flat')}${btn('cfgRefresh','Odśwież','flat')}</div></div><div id="usbList">${usbCards()}</div></div>`;
 const net=`<div class="stack"><h3>Albo drukarka z ewidencji (sieć)</h3><div class="row"><select id="cfgPick" aria-label="Drukarka z ewidencji">${option('','Wybierz drukarkę…',src?.kind==='net'?src.id:'')}${printers().map(p=>option(p.id,(p.name||p.ip)+' · '+p.ip,src?.kind==='net'?src.id:'')).join('')}</select></div><p class="muted">Ta sama konfiguracja po sieci, np. dla drukarki już podłączonej do LAN.</p></div>`;
 const card=d?`<div class="panel deviceCard"><div class="split"><div><small>${src.kind==='usb'?'USB':'SIEĆ · '+esc(src.ip)}</small><h2>${esc(d.model)} <span class="muted">· ${esc(d.dpm)} pkt/mm</span></h2><p>SN ${esc(d.serial||'—')} · firmware ${esc(d.firmware)}${d.name?' · nazwa „'+esc(d.name)+'”':''}</p></div><div class="row">${btn('cfgRead','Odczytaj z drukarki')}${btn('cfgPaste','Wklej kod')}${btn('cfgCopy','Kopiuj z drukarki w sieci')}</div></div></div>`
  :cfg.reading?`<div class="panel">${empty(9,'Odczytywanie drukarki…',src?.kind==='usb'?'Łączenie przez USB. To trwa kilka sekund.':'Łączenie z '+esc(src?.ip||'')+'.')}</div>`
  :cfg.error&&src?`<div class="panel">${empty(9,'Nie udało się odczytać drukarki',esc(cfg.error),btn('cfgRetry','Spróbuj ponownie','primary')+(src.kind==='usb'?btn('usbDiag','Diagnostyka USB'):''))}</div>`
  :`<div class="panel">${empty(9,'Podłącz drukarkę','Podłącz drukarkę Zebra kablem USB i włącz ją. Pojawi się na liście w ciągu kilku sekund. Możesz też wybrać drukarkę z ewidencji.')}</div>`;
 const tiles=TILES.map(tileView).join('');
 const chosen=TILES.filter(t=>cfg.on[t.id]&&t.id!=='after').length;
 const raw=cfg.raw?`<div class="panel stack"><div class="split"><div><h3>Kod bez kafelka (${cfg.unknown.length})</h3><p class="muted">Polecenia z wklejonego kodu, których nie ma na kafelkach. Wysyłane bez zmian i bez sprawdzania.</p></div><label class="check"><input type="checkbox" id="cfgSendRaw" ${cfg.sendRaw?'checked':''}> Wyślij też ten kod</label></div><pre class="rawCode">${esc(cfg.raw)}</pre></div>`:'';
 const res=cfg.result?resultPanel():'';
 return `<div class="stack">${wizSteps()}<div class="panel setupSource">${usb}${net}</div>${card}${d?`${wizProfiles()}${res}${wizAfter()}<div class="tileGrid">${tiles}</div>${raw}<div class="panel split sendBar"><p>${chosen?`Wybrane kafelki: <b>${chosen}</b>. Każde wysłane ustawienie zostanie odczytane z drukarki i oznaczone ✓ lub ✗.`:'Włącz kafelki, które chcesz zmienić.'}</p>${btn('cfgSend','Wyślij konfigurację','primary')}</div>`:''}</div>`
}
function usbCards(){
 if(!cfg.usbAt)return '<p class="muted">Szukanie drukarek USB…</p>';
 if(!cfg.usb.length)return `<p class="muted">Nie widzę drukarki Zebra na USB. Sprawdź kabel (najlepiej bez huba) i czy drukarka jest włączona. Jeśli jest podłączona, a jej tu nie ma, kliknij „Diagnostyka USB”.</p>`;
 return `<div class="usbCards">${cfg.usb.map(u=>`<button class="usbCard ${cfg.source?.usb===u.path?'chosen':''}" data-a="cfgUsb" data-id="${esc(u.path)}">${icon(9,22)}<span><b>Zebra · USB ${esc(u.pid)}</b><small>${u.serial?'SN '+esc(u.serial):'bez numeru seryjnego USB'}</small></span></button>`).join('')}</div>`
}
function fieldView(k){
 const f=CF[k],v=cfg.v[k]??'';
 if(f.opts)return `<label>${f.label}<select data-k="${k}">${option('','Bez zmian',v)}${f.opts.map(([a,b])=>option(a,b,v)).join('')}</select></label>`;
 if(f.text)return `<label>${f.label}<input data-k="${k}" value="${esc(v)}" maxlength="${f.text}" autocomplete="off"></label>`;
 const [min,max]=f.mm||f.num;
 return `<label>${f.label}<input data-k="${k}" type="number" value="${esc(v)}" min="${min}" max="${max}" step="${f.mm?'0.1':'1'}" placeholder="bez zmian"></label>`
}
function netView(iface){
 const n=cfg.net[iface],fixed=n.protocol==='permanent',w=iface==='wlan';
 return `${w?`<div class="grid">${`<label>SSID (nazwa sieci)<input data-n="${iface}" data-f="essid" value="${esc(n.essid||'')}" maxlength="32" autocomplete="off"></label>`}<label>Hasło Wi-Fi<input id="wifiPass" type="password" autocomplete="new-password" maxlength="64" placeholder="8–63 znaki" value="${esc(cfg.pass)}"></label></div>`:''}
 <div class="row seg">${['dhcp','permanent'].map(p=>`<label class="check"><input type="radio" name="proto-${iface}" data-n="${iface}" data-f="protocol" value="${p}" ${n.protocol===p?'checked':''}> ${p==='dhcp'?'DHCP (adres z serwera)':'Stały adres'}</label>`).join('')}</div>
 ${fixed?`<div class="grid">${['addr','netmask','gateway'].map((f,i)=>`<label>${['Adres IPv4','Maska','Brama'][i]}<input data-n="${iface}" data-f="${f}" value="${esc(n[f]||(f==='netmask'?'255.255.255.0':''))}" inputmode="decimal" autocomplete="off"></label>`).join('')}</div>`:''}`
}
function tileView(t){
 const on=!!cfg.on[t.id];
 let body='';
 if(t.keys)body=`<div class="grid">${t.keys.map(fieldView).join('')}</div>`;
 if(t.net)body=netView(t.net);
 if(t.id==='clock')body='<p class="muted">Po zapisie program ustawi datę i godzinę i sprawdzi je odczytem.</p>';
 if(t.id==='after')body=`<div class="stack">${[['calibrate','Kalibracja nośnika (~JC)'],['restart','Restart drukarki (potrzebny dla nowego adresu IP)'],['test','Wydruk arkusza testowego'],['add','Dodaj lub zaktualizuj w ewidencji']].map(([k,l])=>`<label class="check"><input type="checkbox" data-after="${k}" ${cfg.after[k]?'checked':''}> ${l}</label>`).join('')}${input('cfgGroup','Grupa w ewidencji',cfg.group)}</div>`;
 const marks=tileMarks(t);
 return `<div class="tile ${on||t.id==='after'?'on':''}"><label class="tileHead">${t.id==='after'?'':`<input type="checkbox" data-tile="${t.id}" ${on?'checked':''}>`}<span><b>${t.title}</b><small>${t.hint}</small></span>${marks}</label>${on||t.id==='after'?`<div class="tileBody">${body}</div>`:''}</div>`
}
// After sending: one mark per tile, details on hover and in the result list.
function tileMarks(t){
 if(!cfg.checks)return '';
 const keys=t.keys?t.keys.map(k=>k==='print.tone_zpl'?['print.tone_zpl','print.tone']:[k]).flat():t.net?null:t.id==='clock'?['rtc']:[];
 const mine=cfg.checks.filter(c=>keys?keys.includes(c.key):c.key.startsWith(t.net+'.'));
 if(!mine.length)return '';
 const bad=mine.filter(c=>c.ok===false).length;
 return `<span class="badge ${bad?'bad':'ok'}" title="${esc(mine.map(c=>c.key+': '+(c.ok===null?'wysłano, nie do odczytu':c.ok?'✓ '+c.got:'✗ wysłano '+c.want+', jest '+c.got)).join('\n'))}">${bad?'✗ '+bad+' z '+mine.length:'✓ przyjęte'}</span>`
}
function resultPanel(){
 const r=cfg.result;
 return `<div class="panel stack ${r.accepted?'':'warnPanel'}"><div class="split"><div><h2>${r.accepted?'✓ Drukarka przyjęła konfigurację':r.error?'✗ Konfiguracja nie została wysłana':'Część ustawień nie została przyjęta'}</h2><p>${esc(r.detail||r.error||'')}</p></div>${r.added?`<span class="badge ok">${esc(r.added)}</span>`:''}</div>
 ${cfg.checks?.length?`<div class="table checkTable"><table><thead><tr><th>Ustawienie</th><th>Wysłano</th><th>Drukarka zgłasza</th><th></th></tr></thead><tbody>${cfg.checks.map(c=>`<tr class="${c.ok===false?'diffRow':''}"><td>${esc(labelOf(c.key))}<p class="muted">${esc(c.key)}</p></td><td>${esc(c.want)}</td><td>${c.ok===null?'<span class="muted">nie da się odczytać (klucz WPA2 jest ukryty)</span>':esc(c.got)}</td><td>${c.ok===null?'·':c.ok?'<span class="badge ok">✓</span>':'<span class="badge bad">✗</span>'}</td></tr>`).join('')}</tbody></table></div>`:''}</div>`
}
function labelOf(k){
 if(CF[k])return CF[k].label.replace(' (mm)',' (pkt)');
 const m={'print.tone':'Zaczernienie','rtc':'Zegar','wlan.essid':'Wi-Fi SSID','wlan.security':'Wi-Fi zabezpieczenie','wlan.wpa.psk':'Wi-Fi klucz'};
 if(m[k])return m[k];
 const n=k.match(/^(internal_wired|wlan)\.ip\.(\w+)$/);
 return n?(n[1]==='wlan'?'Wi-Fi ':'LAN ')+({protocol:'tryb adresu',addr:'adres',netmask:'maska',gateway:'brama'}[n[2]]||n[2]):k
}

// ---------------------------------------------------------------- USB list, refreshed while the page is open
async function refreshUsb(force){
 if(page!==SETUP_PAGE&&!force)return;
 const list=await call('usb_list').catch(()=>[]);
 const before=JSON.stringify(cfg.usb),count=cfg.usbAt?cfg.usb.length:-1;cfg.usb=Array.isArray(list)?list:[];cfg.usbAt=Date.now();
 if(count>=0&&cfg.usb.length!==count)sounds.play(cfg.usb.length>count?'usb-on':'usb-off');
 if(page===SETUP_PAGE&&$('usbList')&&(before!==JSON.stringify(cfg.usb)||force))$('usbList').innerHTML=usbCards();
 // A new printer plugged in while nothing is chosen gets picked at once.
 if(page===SETUP_PAGE&&!cfg.source&&cfg.usb.length===1&&!refreshUsb.auto){refreshUsb.auto=true;chooseUsb(cfg.usb[0].path).catch(fail)}
}
setInterval(()=>{if(db&&!$('modal').open)refreshUsb()},3000);

function sourcePrinter(){
 const s=cfg.source;if(!s)throw Error('Wybierz drukarkę USB albo z ewidencji.');
 if(s.kind==='usb')return {usb:s.usb,name:cfg.device?.name||'USB',ip:'',serial:cfg.device?.serial||''};
 const p=printer(s.id);if(!p)throw Error('Drukarki nie ma już w ewidencji.');return p
}
async function chooseUsb(path){
 cfg.source={kind:'usb',usb:path};cfg.device=null;cfg.result=cfg.checks=null;render();
 await identifySource()
}
async function chooseNet(id){
 if(!id){cfg.source=cfg.device=null;render();return}
 const p=printer(id);cfg.source={kind:'net',id,ip:p.ip};cfg.device=null;cfg.result=cfg.checks=null;render();
 await identifySource()
}
async function identifySource(){
 const p=sourcePrinter();let r;
 cfg.reading=true;cfg.error='';render();
 try{r=await execute({op:'snapshot',printer:{...p,serial:''},network:{...db.network}})}
 catch(e){cfg.device=null;cfg.error=cfg.source?.kind==='usb'?usbHint(e):friendly(e,p);sounds.play('blad');return}
 finally{cfg.reading=false;render()}
 cfg.device={model:r.model,firmware:r.firmware,dpm:r.dpm,serial:r.serial||'',name:r.values?.['device.friendly_name']||''};
 fillFrom(r,true);if(cfg.replace)blApplyReplace();render();if(!cfg.replace)info('Odczytano '+r.model+(r.serial?' · SN '+r.serial:''))
}
// Fills the tiles from a snapshot. Without `network`, address fields stay as they are (copying from another printer).
function fillFrom(r,network){
 for(const [k,v] of Object.entries(r.values||{}))cfg.v[k]=CF[k]?.mm?mmOf(k,v):v;
 if(network&&r.net){
  const w=r.net.internal_wired;if(w)cfg.net.internal_wired={...cfg.net.internal_wired,...w,protocol:w.protocol==='permanent'?'permanent':'dhcp'};
  const l=r.net.wlan;if(l)cfg.net.wlan={...cfg.net.wlan,...l,essid:l.essid==='125'?'':l.essid||'',protocol:l.protocol==='permanent'?'permanent':'dhcp'};
 }
}
function readForm(){
 const pass=cfg.pass;cfg.group=$('cfgGroup')?.value.trim()??cfg.group;
 const c={settings:{},clock:!!cfg.on.clock,calibrate:cfg.after.calibrate,restart:cfg.after.restart};
 for(const t of TILES)if(cfg.on[t.id]&&t.keys)for(const k of t.keys){
  let v=String(cfg.v[k]??'').trim();if(!v)continue;
  const f=CF[k];
  if(f.mm){const n=+v.replace(',','.');if(!(n>=f.mm[0]&&n<=f.mm[1]))throw Error(f.label+': '+f.mm[0]+'–'+f.mm[1]+' mm');v=String(Math.round(n*dpm()))}
  if(f.num){const n=+v;if(!Number.isFinite(n)||n<f.num[0]||n>f.num[1])throw Error(f.label+': poza zakresem');}
  c.settings[k]=v
 }
 for(const [id,iface] of [['wired','internal_wired'],['wifi','wlan']])if(cfg.on[id]){
  const n=cfg.net[iface],o={protocol:n.protocol};
  if(n.protocol==='permanent'){for(const f of ['addr','netmask','gateway'])o[f]=String(n[f]||(f==='netmask'?'255.255.255.0':f==='gateway'?'0.0.0.0':'')).trim();if(!/^\d+\.\d+\.\d+\.\d+$/.test(o.addr))throw Error('Podaj adres IPv4 ('+(id==='wifi'?'Wi-Fi':'LAN')+').')}
  if(iface==='wlan'){o.essid=String(n.essid||'').trim();if(!o.essid)throw Error('Podaj nazwę sieci Wi-Fi (SSID).');if(pass.length<8)throw Error('Hasło Wi-Fi: 8–63 znaki.');o.passphrase=pass}
  c[id]=o
 }
 if(cfg.sendRaw&&cfg.raw)c.raw=cfg.raw;
 return c
}
function summary(c){
 const lines=[];
 for(const [k,v] of Object.entries(c.settings))lines.push(labelOf(k)+': '+(CF[k]?.mm?v+' pkt ('+(+v/dpm()).toFixed(1)+' mm)':(CF[k]?.opts?.find(o=>o[0]===v)?.[1]||v)));
 for(const [id,name] of [['wired','LAN'],['wifi','Wi-Fi']])if(c[id])lines.push(name+': '+(c[id].essid?'SSID '+c[id].essid+', WPA2, ':'')+(c[id].protocol==='dhcp'?'DHCP':c[id].addr+' / '+c[id].netmask+', brama '+c[id].gateway));
 if(c.clock)lines.push('Zegar z komputera');
 if(c.raw)lines.push('Własny kod: '+c.raw.split(/\r?\n/).length+' linii');
 if(c.calibrate)lines.push('Kalibracja');
 if(c.restart)lines.push('Restart');
 return lines.join('\n')
}
async function sendConfig(){
 const c=readForm(),p=sourcePrinter();
 if(!Object.keys(c.settings).length&&!c.wired&&!c.wifi&&!c.clock&&!c.raw)throw Error('Włącz kafelek i wpisz co najmniej jedno ustawienie.');
 const moving=(c.wired||c.wifi)&&cfg.source.kind==='net';
 dialog('Wysłać konfigurację?',`<p>${esc(cfg.device.model)} · SN ${esc(cfg.device.serial||'—')} · ${cfg.source.kind==='usb'?'USB':esc(cfg.source.ip)}</p><pre>${esc(summary(c))}</pre>${moving?'<p class="danger">Zmieniasz sieć drukarki, z którą łączysz się po sieci. Po restarcie będzie dostępna tylko pod nowym adresem.</p>':''}`,async()=>{
  $('modal').close();
  info('Wysyłanie konfiguracji…');
  let r;
  try{r=await execute({op:'configure',printer:{...p,serial:cfg.device.serial},network:{...db.network},config:c,utcOffsetMin:-new Date().getTimezoneOffset()})}
  catch(e){cfg.result={accepted:false,error:String(e)};cfg.checks=null;logSetup(p,'Błąd',String(e));render();sounds.play('blad');throw e}
  cfg.checks=r.checks||[];cfg.result={accepted:!!r.accepted,detail:r.detail};cfg.pass='';
  if(r.values)fillFrom(r,false);
  if(c.settings['device.friendly_name'])cfg.device.name=c.settings['device.friendly_name'];
  if(cfg.after.add)cfg.result.added=await addToInventory(c,r).catch(e=>'Ewidencja: '+e);
  logSetup(p,r.accepted?'Sukces':'Wymaga uwagi',r.detail);sounds.play(r.accepted?'sukces':'uwaga');
  if(cfg.after.test)await testSheet(p,r.ip).catch(e=>{cfg.result.detail+=' · arkusz testowy: '+e});
  await save().catch(fail);render();info(r.accepted?'Konfiguracja przyjęta':'Sprawdź pozycje oznaczone ✗')
 },'Wyślij',true)
}
function logSetup(p,status,detail){
 db.history.unshift({id:uid(),at:now(),action:'Konfiguracja drukarki',result:{name:cfg.device?.name||p.name||'',ip:p.ip||'USB',status,detail,model:cfg.device?.model,serial:cfg.device?.serial}});trimLog()
}
// The configured printer lands in the inventory with the address it will use.
async function addToInventory(c,r){
 const d=cfg.device,ip=c.wired?.protocol==='permanent'?c.wired.addr:c.wifi?.protocol==='permanent'?c.wifi.addr:r.ip||(cfg.source.kind==='net'?cfg.source.ip:'');
 if(!ip)return 'Do ewidencji: brak adresu IP (DHCP). Dodasz ją po restarcie, gdy dostanie adres.';
 const name=c.settings['device.friendly_name']||d.name||d.model+' '+ip,at=now();
 const same=printers().find(x=>d.serial&&x.serial&&x.serial.toLowerCase()===d.serial.toLowerCase())||(cfg.source.kind==='net'?printer(cfg.source.id):null);
 const clash=printers().find(x=>x.ip.toLowerCase()===ip.toLowerCase()&&x!==same);
 if(clash)return 'Adres '+ip+' ma już „'+(clash.name||clash.ip)+'” w ewidencji. Nie zmieniono ewidencji.';
 const entry={...(same||{id:uid(),group:cfg.group}),ip,name,inventoryModel:d.model,serial:d.serial||same?.serial||'',detected:{model:d.model,firmware:d.firmware,dpm:d.dpm,serial:d.serial,at}};
 if(cfg.group)entry.group=cfg.group;
 db.printers=same?printers().map(x=>x===same?entry:x):[entry,...printers()];
 if(cfg.source.kind==='net')cfg.source={kind:'net',id:entry.id,ip:entry.ip};
 return (same?'Zaktualizowano w ewidencji: ':'Dodano do ewidencji: ')+name+' · '+ip
}
async function testSheet(p){
 await execute({op:'label',printer:{...p,serial:cfg.device.serial},network:{...db.network},label:labelRequest(),printedAt:stamp()})
}
function pasteCode(){
 dialog('Wklej kod konfiguracji',`<p class="muted">Wklej polecenia ZPL (np. ^MNY^PW812~SD20) lub SGD (! U1 setvar …). Program rozpozna znane ustawienia i zaznaczy je na kafelkach. Resztę pokaże osobno.</p><textarea id="cfgCode" rows="12" spellcheck="false" placeholder="^XA^MNY^MTT^PW812^LL406~SD22^PR4^XZ"></textarea>`,async()=>{
  const r=await applyCode($('cfgCode').value);
  render();info('Rozpoznano ustawień: '+r.found+(cfg.unknown.length?' · bez kafelka: '+cfg.unknown.length:''))
 },'Rozpoznaj')
}
// Turns pasted code or a settings file into ticked tiles; shared by "Wklej kod" and "Wczytaj ustawienia z pliku".
async function applyCode(text){
 const r=await call('parse_config',{text});
 for(const [k,v] of Object.entries(r.settings||{}))cfg.v[k]=CF[k]?.mm?mmOf(k,v):v;
 for(const t of TILES)if(t.keys?.some(k=>k in (r.settings||{})))cfg.on[t.id]=true;
 if(r.wired){cfg.net.internal_wired={...cfg.net.internal_wired,...r.wired,protocol:r.wired.protocol==='permanent'||r.wired.addr?'permanent':'dhcp'};cfg.on.wired=true}
 if(r.wifi){cfg.net.wlan={...cfg.net.wlan,...r.wifi,protocol:r.wifi.protocol==='permanent'?'permanent':'dhcp'};cfg.on.wifi=true}
 cfg.raw=r.raw||'';cfg.unknown=r.unknown||[];cfg.sendRaw=false;cfg.checks=cfg.result=null;
 return r
}
function copyFromNetwork(){
 const ps=printers().filter(p=>cfg.source.kind!=='net'||p.id!==cfg.source.id);
 if(!ps.length)throw Error('W ewidencji nie ma innych drukarek.');
 dialog('Kopiuj konfigurację z drukarki w sieci',`<label>Drukarka źródłowa<select id="cfgFrom">${ps.map(p=>option(p.id,(p.name||p.ip)+' · '+p.ip+(p.inventoryModel?' · '+p.inventoryModel:''),'')).join('')}</select></label><p class="muted">Kopiowane są nazwa, nośnik, jakość i tryb pracy. Adres IP, sieć i Wi-Fi zostają do wpisania, żeby dwie drukarki nie dostały tego samego adresu.</p>`,async()=>{
  const src=printer($('cfgFrom').value);
  const r=await guarded(()=>execute({op:'snapshot',printer:{...src,serial:''},network:{...db.network}}));
  if(r.dpm&&cfg.device&&r.dpm!==cfg.device.dpm)info('Uwaga: źródło ma '+r.dpm+' pkt/mm, ta drukarka '+cfg.device.dpm+'. Format przeliczono w mm.');
  const v={...r.values};delete v['device.friendly_name'];
  fillFrom({values:v},false);
  // Widths and lengths are kept in millimetres, so a 203 dpi source fits a 300 dpi target.
  for(const k of ['ezpl.print_width','zpl.label_length'])if(r.values?.[k])cfg.v[k]=String(Math.round(+r.values[k]/(r.dpm||8)*10)/10);
  for(const t of TILES)if(t.keys&&t.id!=='name'&&t.keys.some(k=>k in v))cfg.on[t.id]=true;
  if(cfg.on.wired&&cfg.net.internal_wired.addr===src.ip)cfg.net.internal_wired.addr='';
  cfg.checks=cfg.result=null;render();info('Skopiowano ustawienia z '+(src.name||src.ip)+'. Sieć wpisz osobno.')
 },'Kopiuj')
}
async function setupAction(a,id){
 switch(a){
 case 'cfgRefresh':return refreshUsb(true);
 case 'cfgRetry':return identifySource();
 case 'cfgUsb':refreshUsb.auto=true;return chooseUsb(id);
 case 'cfgRead':cfg.checks=cfg.result=null;return identifySource();
 case 'cfgPaste':return pasteCode();
 case 'cfgCopy':return copyFromNetwork();
 case 'cfgSend':return wizSend();
 default:return wizAction(a,id);
 }
}
document.addEventListener('input',e=>{
 const t=e.target;if(page!==SETUP_PAGE)return;
 if(t.dataset.k)cfg.v[t.dataset.k]=t.value;
 if(t.dataset.n&&t.type!=='radio')cfg.net[t.dataset.n][t.dataset.f]=t.value;
 if(t.id==='cfgGroup')cfg.group=t.value;
 if(t.id==='wifiPass')cfg.pass=t.value;
});
document.addEventListener('change',e=>{
 const t=e.target;if(page!==SETUP_PAGE)return;
 try{
  if(t.dataset.tile){cfg.on[t.dataset.tile]=t.checked;render();return}
  if(t.dataset.n&&t.type==='radio'){cfg.net[t.dataset.n].protocol=t.value;render();return}
  if(t.dataset.after){cfg.after[t.dataset.after]=t.checked;return}
  if(t.id==='cfgSendRaw'){cfg.sendRaw=t.checked;return}
  if(t.id==='cfgPick'){chooseNet(t.value).catch(fail);return}
 }catch(err){fail(err)}
});

// USB diagnostics: what Windows sees, why the printer cannot be used, and a report to copy.
let lastUsbReport='';
function usbHint(e){
 const s=String(e?.message||e||'');
 if(/zajęty|os error (5|32)\b/i.test(s))return 'Port USB drukarki jest zajęty przez inny program. Zamknij ZebraDesigner, Zebra Setup Utilities albo inny program drukujący i spróbuj ponownie. Jeśli nie pomoże, kliknij „Diagnostyka USB”.';
 if(/odłączona|zmieniła port|os error (2|3)\b/i.test(s))return 'Drukarka zniknęła z USB w trakcie odczytu. Sprawdź kabel i kliknij „Spróbuj ponownie”.';
 if(/limit czasu|brak odpowiedzi|timed out/i.test(s))return 'Drukarka przyjęła dane przez USB, ale nie odpowiedziała. Część drukarek odpowiada po USB dopiero po kilku sekundach od włączenia. Spróbuj ponownie, a jeśli dalej nic, kliknij „Diagnostyka USB”.';
 if(/tylko w systemie Windows/i.test(s))return 'USB działa tylko w Windows.';
 return s
}
function copyText(t,msg){
 if(!t)throw Error('Najpierw uruchom diagnostykę.');
 return navigator.clipboard.writeText(t).then(()=>info(msg),()=>{const a=document.createElement('textarea');a.value=t;document.body.append(a);a.select();document.execCommand('copy');a.remove();info(msg)})
}
const problemCodes={1:'źle skonfigurowane',10:'nie może się uruchomić',22:'wyłączone w Menedżerze urządzeń',24:'nie jest obecne albo nie działa poprawnie',28:'nie ma zainstalowanego sterownika',31:'sterownik nie działa poprawnie',43:'Windows zatrzymał urządzenie (błąd sprzętu lub kabla)',45:'jest odłączone'};
// Turns the raw report into plain sentences, most important first.
function usbFindings(r){
 const out=[],devs=r.devices||[],probes=r.probes||[],queues=(r.queues||[]).filter(q=>/zebra|zdesigner/i.test(q.driver+' '+q.name));
 if(r.os!=='windows'){out.push(['bad','USB działa tylko w Windows.']);return out}
 if(!devs.length)out.push(['bad','Windows nie widzi żadnego urządzenia Zebra na USB. Sprawdź kabel (najlepiej podłączony prosto do komputera, bez huba i stacji dokującej), zasilanie i włącznik drukarki. Spróbuj innego portu USB.']);
 for(const d of devs){
  const name=d.name||d.description||'Urządzenie Zebra';
  if(d.problem)out.push(['bad',`${name}: urządzenie ${problemCodes[d.problem]||'ma problem (kod '+d.problem+')'}. Otwórz Menedżera urządzeń i sprawdź je.${d.problem===28?' Zainstaluj sterownik ZDesigner albo pozwól Windows zainstalować „Obsługa drukowania USB”.':''}`]);
  else out.push(['ok',`${name}: Windows widzi urządzenie (klasa ${d.class||'?'}, sterownik ${d.service||'?'}).`]);
 }
 if(devs.length&&!probes.length)out.push(['bad','Drukarka jest podłączona, ale nie jako drukarka USB. Program rozmawia z nią przez interfejs „USB Printing Support” (USBPRINT). Sprawdź w Menedżerze urządzeń, czy pod drukarką jest „Obsługa drukowania USB”. Jeśli drukarka ma inny sterownik od Zebry (np. z Zebra Setup Utilities), ten sterownik może blokować dostęp.']);
 for(const p of probes){
  const sn=parsePathSerial(p.path);
  if(!p.open){out.push(['bad',`Drukarka${sn?' SN '+sn:''}: nie można otworzyć połączenia. ${usbHint(p.error).replace(/ Jeśli nie pomoże.*$/,'')}`]);if((p.code===5||p.code===32)&&queues.some(q=>/^USB/i.test(q.port)))out.push(['warn','Port może trzymać sterownik Windows (kolejka ZDesigner na porcie USB). Może pomóc: Ustawienia Windows → Drukarki → ta drukarka → Właściwości drukarki → Porty → odznacz „Włącz obsługę dwukierunkową”, potem odłącz i podłącz kabel.']);continue}
  const [hi,hs]=p.steps||[];
  if(hi?.reply){out.push(['ok',`Drukarka${sn?' SN '+sn:''} odpowiada przez USB w ${hi.ms} ms: ${hi.reply.replace(/<STX>|<ETX>|\\r|\\n/g,' ').trim()}.`]);if(!hs?.reply)out.push(['warn','Stan drukarki (~HS) nie przyszedł. Odczyt stanu po USB może nie działać na tym modelu.'])}
  else out.push(['bad',`Drukarka${sn?' SN '+sn:''}: połączenie się otwiera, ale drukarka nic nie odpowiada (${hi?.error||'brak danych'}). Najczęściej to USB działające tylko w jedną stronę albo inny program, który przechwytuje odpowiedzi. Wyłącz i włącz drukarkę i spróbuj ponownie.`]);
 }
 for(const h of r.hints||[])out.push([h.k==='ok'?'ok':'warn',h.t]);
 if(queues.length)out.push(['info','Drukarki Zebra w Windows: '+queues.map(q=>q.name+' ('+q.port+(q.jobs?', zadania w kolejce: '+q.jobs:'')+')').join(', ')+'.']);
 return out
}
function parsePathSerial(path){const s=String(path).split('#')[2]||'';return /&/.test(s)?'':s}
function usbText(r,f){
 return ['PrintHUB '+(version||'')+' · diagnostyka USB · '+new Date().toLocaleString('pl-PL'),'',...f.map(([k,t])=>({ok:'[OK] ',bad:'[!!] ',warn:'[ ! ] ',info:'[ i ] '}[k]+t)),'',
  'Urządzenia Zebra (VID 0A5F):',...(r.devices||[]).map(d=>`  ${d.instance} | ${d.name||d.description} | klasa ${d.class} | sterownik ${d.service} | problem ${d.problem??'?'}`),
  'Interfejsy USBPRINT:',...(r.interfaces||[]).map(p=>'  '+p),
  'Próby połączenia:',...(r.probes||[]).map(p=>'  '+p.path+'\n    '+(p.open?(p.steps||[]).map(s=>s.cmd+': '+(s.reply?s.ms+' ms, '+s.bytes+' B, '+s.reply:'błąd '+s.error+(s.code!=null?' (kod '+s.code+')':''))).join('\n    '):'otwarcie: '+p.error+(p.code!=null?' (kod '+p.code+')':''))),
  'Kolejki drukarek Windows:',...(r.queues||[]).map(q=>`  ${q.name} | port ${q.port} | sterownik ${q.driver} | status ${q.status} | zadania ${q.jobs} | dwukierunkowa ${q.bidi==null?'?':q.bidi?'tak':'nie'}${q.offline?' | OFFLINE':''}`),
  'Odczyt przez kolejkę Windows (tylko diagnostyka):',...((r.spool||[]).length?(r.spool||[]).flatMap(q=>[`  ${q.queue} | port ${q.port} | dwukierunkowa ${q.bidi?'tak':'nie'}`,...(q.tries||[]).map(t=>`    ${t.mode}: ${t.reply?t.ms+' ms, '+t.bytes+' B, '+t.reply:'błąd '+t.error+(t.code!=null?' (kod '+t.code+')':'')}`)]):['  brak kolejek do sprawdzenia'])].join('\n')
}
async function usbDiag(){
 dialog('Diagnostyka USB','<p id="usbOut">Sprawdzanie USB… to trwa do kilku sekund.</p>',()=>{},'Zamknij');
 $('modal').querySelector('.end [data-a=close]')?.remove();
 const r=await call('usb_diag'),f=usbFindings(r);lastUsbReport=usbText(r,f);
 if(!$('modal').open||!$('usbOut'))return;
 $('usbOut').outerHTML=`<div class="stack usbFindings">${f.map(([k,t])=>`<div class="cardMsg ${k==='ok'?'good':k==='bad'?'badMsg':'ask'}"><b>${esc(t)}</b></div>`).join('')}</div>
 <details><summary>Pełny raport</summary><pre class="rawCode">${esc(lastUsbReport)}</pre></details>
 <div class="row">${btn('usbCopy','Kopiuj raport','primary')}${btn('usbSave','Zapisz do pliku')}${btn('usbDiag','Sprawdź ponownie')}</div>`;
 for(const b of $('modal').querySelectorAll('form [data-a]'))b.type='button';
 sounds.play(f.some(x=>x[0]==='bad')?'uwaga':'sukces');
 refreshUsb(true)
}
