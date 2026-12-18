'use strict';
// IP planning and verification, history view and application settings.
function ipRoster(){
 const ps=targets();
 if(!ps.length)throw Error('Wybierz drukarki docelowe.');
 if(ps.some(p=>locked.has(p.id)||polling.has(p.id)))throw Error('Urządzenie zajęte. Poczekaj na zakończenie odczytu.');
 return ps
}
function validateRoster(ps,addresses){
 const occupied=new Set(printers().map(p=>p.ip));
 for(const x of Object.values(db.pendingIPs||{}))occupied.add(x.desired.addr);
 if(addresses.length!==ps.length||new Set(addresses).size!==ps.length)throw Error('Każda drukarka musi mieć inny adres.');
 for(const addr of addresses)if(occupied.has(addr))throw Error('Adres jest już w ewidencji lub oczekuje na weryfikację: '+addr);
 if(ps.some(p=>db.pendingIPs?.[p.id]))throw Error('Najpierw zweryfikuj wcześniejsze zmiany IP.');
}
function ipPlanner(){
 const ps=ipRoster();
 dialog('Plan stałych adresów IPv4',`<p>Wpisz adresy z zatwierdzonej puli. Kontrola obejmuje ewidencję i oczekujące zmiany. Sprawdź rezerwacje DHCP przed zapisem.</p>
 <div class="grid"><label>Interfejs<select id="lan"><option value="wlan">Wi-Fi</option><option value="internal_wired">Ethernet</option></select></label>${input('firstIP','Pierwszy adres (opcjonalnie)')+input('maskIP','Maska podsieci')+input('gateIP','Brama')}</div>
 <button type="button" id="fillIP">Wypełnij kolejnymi adresami</button>
 <div class="table"><table><thead><tr><th>Drukarka</th><th>Teraz</th><th>Nowy adres</th></tr></thead><tbody>${ps.map((p,i)=>`<tr><td>${esc(p.name)}</td><td>${esc(p.ip)}</td><td><input required aria-label="Nowy adres ${i+1}" class="newIP"></td></tr>`).join('')}</tbody></table></div>`,async()=>{
 const addresses=[...$('modal').querySelectorAll('.newIP')].map(e=>e.value.trim());
 validateRoster(ps,addresses);
 const iface=$('lan').value,netmask=$('maskIP').value.trim(),gateway=$('gateIP').value.trim();
 const plan=[],serials=new Set();
 await guarded(async()=>{
 for(const addr of addresses)await call('validate_ip',{desired:{addr,netmask,gateway,protocol:'permanent'}});
 for(const [i,p] of ps.entries()){
 $('err').textContent='Odczyt '+(i+1)+' / '+ps.length+' · '+p.ip;
 const before=await execute({op:'network',network:db.network,printer:p,iface});
 if(serials.has(before.serial)||!before.serial)throw Error('Brak SN lub powtórzony SN dla '+p.ip);
 if(addresses.includes(before.current.addr))throw Error('Adres jest używany na odczytanym interfejsie: '+before.current.addr);
 serials.add(before.serial);
 plan.push({p,change:{iface,before,desired:{addr:addresses[i],netmask,gateway,protocol:'permanent'}}})
 }
 });
 confirmIP(plan);return false
 },'Sprawdź i porównaj');
 $('modal').classList.add('room');
 $('fillIP').onclick=()=>{
 const ip=$('firstIP').value.trim().split('.');
 if(ip.length!==4||ip.some(x=>!/^(0|[1-9]\d{0,2})$/.test(x)||+x>255)||+ip[3]+ps.length-1>255){$('err').textContent='Sprawdź pierwszy adres. Automatyczna numeracja obejmuje ostatni oktet.';return}
 $('err').textContent='';$('modal').querySelectorAll('.newIP').forEach((el,i)=>el.value=ip.slice(0,3).join('.')+'.'+(+ip[3]+i))
 }
}
function confirmIP(plan){
 const first=plan[0].change;
 dialog('Potwierdzenie zmiany IP',`<p>${esc(first.iface)} · maska ${esc(first.desired.netmask)} · brama ${esc(first.desired.gateway)}</p>
 <pre>${esc(plan.map(({p,change:c})=>[p.name,c.before.serial,c.before.current.addr+' → '+c.desired.addr].join(' · ')).join('\n'))}</pre>
 <p>Zmiana może przerwać połączenie. Wysyłka po kolei zatrzyma się przy błędzie. Nie będzie automatycznego restartu ani cofnięcia wcześniejszych zmian.</p>
 ${input('countIP','Potwierdź wolne adresy, wpisując liczbę drukarek ('+plan.length+')')}`,async()=>{
 if($('countIP').value!==String(plan.length))throw Error('Liczba urządzeń nie pasuje.');
 validateRoster(plan.map(x=>x.p),plan.map(x=>x.change.desired.addr));
 const lines=[];
 await guarded(async()=>{
 db.pendingIPs??={};db.networkBackups??=[];
 for(const {p,change} of plan){
 try{
 const at=now();db.networkBackups.unshift({...change,id:p.id,oldIp:p.ip,at});
 db.pendingIPs[p.id]=change;
 await save();
 $('err').textContent='Wysyłanie do '+p.ip;
 await execute({...change,printer:p,op:'set_ip',network:db.network});
 lines.push(p.ip+' → '+change.desired.addr+' · wysłano, wymaga weryfikacji');
 }catch(e){lines.push(p.ip+' · zatrzymano · '+String(e));break}
 }
 });
 room('Wynik zmiany adresów',`<pre>${esc(lines.join('\n'))}</pre><p>Po aktywacji ustawień kliknij „Zweryfikuj IP”. Wpis zmieni się po potwierdzeniu SN i parametrów.</p>`);
 return false
 },'Wyślij ustawienia',true)
}
function verifyIPs(){
 const ps=ipRoster().filter(p=>db.pendingIPs?.[p.id]);
 if(!ps.length)throw Error('Wśród odbiorców nie ma oczekujących zmian IP.');
 dialog('Zweryfikuj nowe adresy',`<pre>${esc(ps.map(p=>p.name+' · '+p.ip+' → '+db.pendingIPs[p.id].desired.addr).join('\n'))}</pre><p>Sprawdzenie odczyta dane z nowych adresów i zaktualizuje tylko potwierdzone wpisy.</p>`,async()=>{
 const lines=[];
 await guarded(async()=>{
 for(const p of ps){
 const change=db.pendingIPs[p.id],ip=change.desired.addr;
 try{
 if(printers().some(x=>x.id!==p.id&&x.ip===ip))throw Error('Adres zajęty w ewidencji');
 await execute({...change,printer:{...p,ip},op:'verify_ip',network:db.network});
 const old=p.ip;p.ip=ip;delete db.pendingIPs[p.id];
 try{await save()}catch(e){p.ip=old;db.pendingIPs[p.id]=change;throw e}
 for(const t of tabs){if(t.selected.has(p.id))invalidateWatch(t);t.last.delete(p.id);t.preview=null}
 preview=null;lines.push(p.name+' · '+ip+' · potwierdzono')
 }catch(e){lines.push(p.name+' · '+ip+' · '+String(e))}
 }
 });
 render();room('Wynik weryfikacji','<pre>'+esc(lines.join('\n'))+'</pre>');return false
 },'Sprawdź adresy')
}
function historyView(){
 let items=db.history.map(e=>({...e.result,action:e.action,at:e.at,key:e.id,ok:e.result?.ok??!String(e.result?.status).match(/błąd|error/i)})).filter(r=>!errors||!r.ok);
 return `<div class="panel"><div class="split"><h3>${items.length} wpisów</h3>${btn('errors',errors?'Pokaż wszystkie':'Tylko błędy')}</div>${logs(items.slice(0,300))||'<p>Brak wpisów.</p>'}${items.length>300?'<p>Pokazano ostatnie 300 wpisów. Eksport obejmuje całą historię.</p>':''}</div>`
}
function settings(){return `<div class="stack"><div class="panel split"><div><h3>PrintHUB ${esc(version||'?')} · kompilacja ${build}</h3><p>${updateFound?'Dostępna nowa wersja '+esc(updateFound.version)+'.':'Windows x64 · aktualizacje z zakładki Releases na GitHub.'}</p></div>${btn('update','Sprawdź aktualizacje','primary')}</div><div class="panel stack"><h2>Połączenie TCP</h2><div class="grid">${Object.keys(defaults).map((k,i)=>input(k,['Port','Limit połączenia (ms)','Limit odczytu (ms)','Równoległe połączenia (1–32)'][i],db.network[k],'number')).join('')}</div><div class="end">${btn('saveNet','Zapisz ustawienia','primary')}</div></div>${autoSettings()}${alertSettings()}${adminPwPanel()}${sounds.panel()}${scheduleSettings()}<div class="panel stack"><div class="split"><h3>Wygląd</h3>${btn('theme',db.dark?'Włącz jasny motyw':'Włącz ciemny motyw')}</div><div class="split"><div><h3>Ekran startowy</h3><p>Logo wysuwane ze szczeliny przy uruchomieniu. Esc pomija.</p></div>${btn('introToggle',window.splash?.enabled()?'Wyłącz ekran startowy':'Włącz ekran startowy')}</div><div class="split"><div><h3>${shared?'Dane we wspólnym folderze':'Dane lokalne'}</h3><p>${esc(dataPath||'%LOCALAPPDATA%\\ITHW\\PrintHUB')} · wersja danych ${revision}</p></div>${btn('folder','Otwórz folder')}</div>
 <div class="grid">${input('sharePath','Wspólny folder sieciowy (pełna ścieżka, np. \\\\serwer\\IT\\PrintHUB)',shared?dataPath:'')}<div class="row end">${btn('relocate',shared?'Zmień folder':'Użyj wspólnego folderu')}${shared?btn('relocateLocal','Wróć do danych lokalnych'):''}</div></div>
 <p class="muted">Kilka osób pracuje wtedy na tej samej ewidencji, szablonach i historii. Zmiany innych pojawiają się w ciągu 30 s. Gdy dwie osoby zapiszą naraz, aplikacja zapyta, którą wersję zostawić. Pusty folder dostaje kopię obecnych danych.</p><div class="row">${btn('export','Eksport drukarek CSV')+btn('backup','Pobierz kopię JSON')}</div></div></div>`}
