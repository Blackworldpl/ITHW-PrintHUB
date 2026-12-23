'use strict';
// Etykieta drukarki: lokalizacja, model, nazwa z kodem kreskowym, adres IP i numer seryjny.
// Nazwę, model, numer seryjny i adres program odczytuje z drukarki. Lokalizację drukarka zwykle nie zna,
// więc operator wpisuje ją raz, a program zapisuje ją w ewidencji (pole location wpisu drukarki).
operations.asset='Etykieta drukarki';
const ASSET_ONE_TARGET=200;
function assetPanel(){
 return `<div class="panel stack"><div class="split"><div><h2>Etykieta drukarki</h2><p>Lokalizacja, model, nazwa drukarki z dużym kodem kreskowym, adres IP i numer seryjny. Dane program odczytuje z drukarki, a lokalizację bierze z ewidencji lub pomija, gdy jej brakuje. Drukuj dane sieciowe od razu na każdej drukarce. Dostępne pola obejmują LAN, Wi-Fi, maskę, bramę i MAC.</p></div>${btn('asNetwork','Drukuj dane sieciowe','primary')+btn('asOpen','Etykiety drukarek · '+selected.size,'')}</div></div>`
}
function assetDialog(ids){
 const ps=ids.map(printer).filter(Boolean);
 if(!ps.length)return picker();
 const one=ps.length===1;
 const rows=ps.map(p=>`<tr><td>${esc(p.name||p.ip)}<p>${esc(p.ip||'brak adresu')}</p></td><td><input data-asloc="${esc(p.id)}" value="${esc(p.location||'')}" maxlength="60" placeholder="np. Magazyn, rampa 2" aria-label="Lokalizacja ${esc(p.name||p.ip)}" autocomplete="off"></td></tr>`).join('');
 dialog(one?'Etykieta drukarki · '+(ps[0].name||ps[0].ip):'Etykiety drukarek · '+ps.length,`<p>Nazwę, model, numer seryjny i adres IP program odczyta z ${one?'drukarki':'każdej drukarki'}. Lokalizacja jest opcjonalna. Wpisaną wartość zapiszemy w ewidencji.</p>
 ${one?'':`<div class="row"><input id="asAll" maxlength="60" placeholder="Dla wszystkich pustych" aria-label="Lokalizacja dla pustych" autocomplete="off">${btn('asFill','Uzupełnij puste','')}</div>`}
 <div class="table"><table><thead><tr><th>Drukarka</th><th>Lokalizacja</th></tr></thead><tbody>${rows}</tbody></table></div>
 <label>Gdzie drukować<select id="asWhere">${option('self',one?'Na tej drukarce':'Każda drukarka drukuje swoją etykietę','self')}<optgroup label="Wszystkie na jednej drukarce">${printerOptions('')}</optgroup></select></label>
 <p class="muted">Układ 100 × 50 mm dopasowuje się do szerokości i długości etykiety ustawionej w drukarce, która drukuje (także 300 i 600 dpi). Nazwa z polskimi znakami drukuje się bez kodu kreskowego, bo Code 128 ich nie obsługuje.</p>`,async()=>{
  const locs=new Map([...$('modal').querySelectorAll('[data-asloc]')].map(el=>[el.dataset.asloc,cleanVal(el.value,60)]));
  if(busy)throw Error('Poczekaj na zakończenie trwającej operacji.');
  const where=$('asWhere').value,target=where==='self'?null:printer(where);
  if(where!=='self'&&!target)throw Error('Wybierz drukarkę.');
  if(target&&ps.length>ASSET_ONE_TARGET)throw Error('Na jedną drukarkę najwyżej '+ASSET_ONE_TARGET+' etykiet naraz.');
  let changed=false;for(const p of ps){const v=locs.get(p.id);if((p.location||'')!==v){p.location=v;changed=true}}
  if(changed)await save();
  $('modal').close();
  if(!target){await batch(ps,{op:'asset',print:true,network:{...db.network}});return false}
  await assetOnTarget(ps,target);return false
 },one?'Drukuj':'Drukuj '+ps.length+' etykiet');
 $('modal').querySelector('[data-a=asFill]')?.setAttribute('type','button');
 const first=$('modal').querySelector('[data-asloc]');if(first&&!first.value)first.focus()
}
// Wszystkie etykiety na jednej drukarce: najpierw odczyt danych z każdej drukarki, potem jedno zadanie na wybranej.
async function assetOnTarget(ps,target){
 const owner=active,before=owner.results;
 await batch(ps,{op:'asset',network:{...db.network}});
 if(owner.results===before)throw Error('Odczyt drukarek nie wystartował. Spróbuj ponownie.');
 const got=new Map((owner.results||[]).filter(r=>r.ok&&r.asset).map(r=>[r.id,r.asset]));
 const labels=ps.filter(p=>got.has(p.id)).map(p=>({...got.get(p.id),location:p.location||''}));
 const skipped=ps.length-labels.length;
 if(!labels.length)throw Error('Nie udało się odczytać żadnej drukarki. Nic nie zostało wydrukowane.');
 if(!await waitFree([target.id])||locked.has(target.id))throw Error('Drukarka '+(target.name||target.ip)+' jest zajęta. Spróbuj za chwilę.');
 locked.add(target.id);let r;
 try{r=await execute({op:'asset',printer:target,network:{...db.network},print:true,labels})}
 catch(e){db.history.unshift({id:uid(),at:now(),action:operations.asset,result:{name:target.name,ip:target.ip,status:'Błąd',detail:String(e)}});trimLog();await save().catch(()=>{});sounds.play('blad');throw Error(friendly(e,target))}
 finally{locked.delete(target.id)}
 db.history.unshift({id:uid(),at:now(),action:operations.asset,result:{name:target.name,ip:target.ip,status:'Sukces',detail:r.detail}});trimLog();await save().catch(()=>{});
 sounds.play(skipped?'uwaga':'wydruk');
 info('Wysłano '+labels.length+' etykiet na '+(target.name||target.ip)+(skipped?' · pominięte (brak odczytu): '+skipped:''))
}
async function assetAction(a,id){
 switch(a){
 case 'asRename':return ticketRename(id);
 case 'asNetwork':return ticketStart(id?[printer(id)].filter(Boolean):targets());
 case 'asOpen':return assetDialog([...selected]);
 case 'asCard':return assetDialog([id]);
 case 'asFill':{const v=cleanVal($('asAll').value,60);if(!v)throw Error('Wpisz lokalizację.');for(const el of $('modal').querySelectorAll('[data-asloc]'))if(!el.value.trim())el.value=v;return}
 }
}

// UI 2. Read only the non-secret fields used on the label. Never copy a full configuration.
operations.netTicket='Etykieta sieciowa';
const ticketKeys=['device.friendly_name','ip.addr','ezpl.print_width','zpl.label_length','interface.network.active.mac_addr',
 ...['internal_wired','wlan'].flatMap(iface=>['addr','netmask','gateway','protocol'].map(k=>iface+'.ip.'+k)),
 'wlan.essid','wlan.signal_strength','wlan.channel','ip.netmask','ip.gateway','ip.protocol'];
function ticketValue(v){
 const s=String(v??'').replace(/[\x00-\x1f\x7f]/g,' ').trim();
 return /^(\?+|unknown|n\/a|null|undefined)$/i.test(s)?'':s.slice(0,100)
}
function ticketIP(s){
 return /^\d{1,3}(\.\d{1,3}){3}$/.test(s)&&s.split('.').every(x=>Number(x)<=255)&&s!=='0.0.0.0'&&s!=='255.255.255.255'?s:''
}
async function ticketRead(p,network,cancel=()=>false){
 let keys=[...ticketKeys],first;
 const values={};
 while(keys.length){
  if(cancel())throw Error('Anulowano odczyt.');
  const r=await execute({op:'varget',keys,network,printer:{...p,serial:first?.serial||p.serial||''}});
  const serial=ticketValue(r.serial);
  if(!serial||serial.length<4||serial.toUpperCase()!==(first?.serial||p.serial||serial).trim().toUpperCase())throw Error('Nie potwierdzono numeru seryjnego. Sprawdź wpis drukarki.');
  first??={serial,model:ticketValue(r.model),firmware:ticketValue(r.firmware),dpm:+r.dpm};
  for(const k of keys)if(r.values?.[k]!=null)values[k]=ticketValue(r.values[k]);
  const left=keys.filter(k=>r.left?.includes(k));
  if(left.length===keys.length)break;
  keys=left
 }
 const links=[];
 for(const [key,label] of [['internal_wired','LAN'],['wlan','Wi-Fi'],['','IP']]){
  const get=k=>values[(key?key+'.':'')+'ip.'+k]||'';
  const ip=ticketIP(get('addr'));if(!ip)continue;
  const item={label,ip,mask:get('netmask'),gateway:get('gateway'),mode:get('protocol')};
  const same=links.find(x=>x.ip===ip);
  if(!key&&same){for(const k of ['mask','gateway','mode'])same[k]||=item[k];continue}
  links.push(item)
 }
 const primary=links.find(x=>x.ip===p.ip)||links.find(x=>x.ip===values['ip.addr'])||(links.length===1?links[0]:null);
 return {...first,links,ip:primary?.ip||'',name:values['device.friendly_name']||'',width:+values['ezpl.print_width'],height:+values['zpl.label_length'],
  mac:values['interface.network.active.mac_addr'],ssid:values['wlan.essid'],signal:values['wlan.signal_strength'],channel:values['wlan.channel']}
}
function ticketLines(d,p){
 const rows=[d.name||p.name||d.model||d.serial,[d.model,'SN '+d.serial].filter(Boolean).join('  /  ')];
 for(const l of d.links){
  rows.push([l.label,l.ip,l.mode].filter(Boolean).join(' '));
  if(l.mask||l.gateway)rows.push('Maska '+(l.mask||'-')+'  GW '+(l.gateway||'-'))
 }
 if(!d.links.length)rows.push('Adres polaczenia: '+p.ip);
 if(d.mac)rows.push('MAC '+d.mac);
 if(d.ssid)rows.push('SSID '+d.ssid);
 if(d.channel||d.signal)rows.push('Wi-Fi   Kanal '+(d.channel||'-')+'   Sygnal '+(d.signal||'-'));
 if(d.firmware)rows.push('FW '+d.firmware);
 if(p.location)rows.push('Lok. '+p.location);
 return rows
}
function ticketZpl(d,p){
 const {width:w,height:h,dpm}=d;
 if(![w,h,dpm].every(Number.isInteger)||dpm<6||dpm>24||w<30*dpm||h<18*dpm||w>220*dpm||h>350*dpm)
  throw Error('Nie udało się ustalić bezpiecznego formatu etykiety. Sprawdź szerokość i długość nośnika.');
 const rows=ticketLines(d,p),pad=Math.round(dpm*1.3),usable=w-2*pad;
 const step=Math.floor((h-2*pad)/(rows.length+0.55));
 if(step<Math.max(12,dpm*1.35))throw Error('Za mała etykieta na dane sieciowe. Użyj dłuższej etykiety.');
 let y=pad,z='^XA^CI28';
 rows.forEach((s,i)=>{
  const line=String(s).replace(/[\x00-\x1f\x7f]/g,' ').trim();
  const space=i?step:Math.floor(step*1.55),size=Math.min(Math.floor(space*.85),dpm*(i?3.5:5));
  const wide=Math.floor(Math.min(size,usable/Math.max(1,[...line].length)));
  if(wide<6)throw Error('Tekst za długi na bieżącą szerokość. Wybierz szerszą etykietę.');
  const hex=Array.from(new TextEncoder().encode(line),b=>'_'+b.toString(16).padStart(2,'0').toUpperCase()).join('');
  z+='^FO'+pad+','+y+'^A0N,'+Math.floor(size)+','+wide+'^FH_^FD'+hex+'^FS';
  y+=space
 });
 return z+'^XZ'
}
async function ticketSend(p,network,job){
 const d=await ticketRead(p,network,()=>job.cancel);
 if(job.cancel)throw Error('Anulowano przed wysłaniem.');
 if(!d.links.length&&!p.ip)throw Error('Brak adresu połączenia i IP urządzenia.');
 const r=await execute({op:'print',printer:{...p,serial:d.serial},network,zpl:ticketZpl(d,p)});
 return {...r,detail:'Wysłano etykietę · '+(d.name||p.name||d.model)+' · '+(d.links.map(l=>l.label+' '+l.ip).join(' / ')||'adres połączenia '+p.ip)}
}
function ticketStart(ps){
 if(!ps.length)return picker();
 const send=()=>{if(ps.some(p=>printer(p.id)!==p))throw Error('Zmieniono adres drukarki. Spróbuj ponownie.');
  $('modal').close();return batch(ps,{op:'netTicket',network:{...db.network}})};
 if(ps.length===1)return send();
 dialog('Etykiety sieciowe · '+ps.length,`<p>Każda drukarka odczyta własne dane i wydrukuje jedną etykietę. Wydruk może zawierać nazwę Wi-Fi i adresy sieciowe.</p><pre>${esc(ps.map(p=>p.name+' · '+p.ip).join('\n'))}</pre>`,send,'Drukuj na '+ps.length+' drukarkach')
}

async function ticketRename(id){
 const p=printer(id);
 if(!p?.ip)throw Error('Uzupełnij adres w ewidencji.');
 await guarded(async()=>{
  if(!await waitFree([id])||locked.has(id)||checking.has(id))throw Error('Drukarka jest zajęta.');
  locked.add(id);
  const network={...db.network};
  let r;
  try{r=await execute({op:'varget',keys:['device.friendly_name'],printer:p,network})}
  finally{locked.delete(id)}
  const serial=ticketValue(r.serial);
  if(serial.length<4)throw Error('Nie potwierdzono numeru seryjnego.');
  const current=ticketValue(r.values?.['device.friendly_name']);
  delete $('modal').dataset.card;
  dialog('Zmień nazwę w drukarce',`<p>${esc(p.ip)} · SN ${esc(serial)}</p><p>Obecna nazwa · <b>${esc(current||'brak odczytu')}</b></p>
  ${input('ticketName','Nowa nazwa urządzenia',current||p.name||'','text','required maxlength="40"')}
  <p>Po zatwierdzeniu PrintHUB zapisze nazwę w urządzeniu i odczyta ją ponownie. Nazwa w ewidencji pozostanie bez zmian.</p>`,async()=>{
   const name=$('ticketName').value.trim();
   if(!/^[a-zA-Z0-9._ -]{1,40}$/.test(name))throw Error('Użyj do 40 znaków: liter bez ogonków, cyfr, spacji, kropki, myślnika lub podkreślenia.');
   if(name===current)throw Error('Nazwa jest już ustawiona.');
   if(printer(id)!==p||locked.has(id)||checking.has(id))throw Error('Sprawdź drukarkę ponownie.');
   $('modal').close();
   await batch([{...p,serial}],{op:'rename',name,network})
  },'Zapisz w drukarce',true)
 })
}
