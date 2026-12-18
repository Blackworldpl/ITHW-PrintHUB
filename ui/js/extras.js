'use strict';
// Strony dodatkowe: Automatyzacja (folder obserwowany, most USB do sieci, wiersz poleceń), Drukowanie (tryb operatora) i Plan hali.
// Ustawienia zależne od komputera (folder, port, PIN) leżą w localStorage, a nie we wspólnej ewidencji.
const EXTRA=[];
const AUTO_PAGE=pages.push('Automatyzacja')-1,OPER_PAGE=pages.push('Drukowanie')-1,MAP_PAGE=pages.push('Plan hali')-1;
paths.push('M13 2 4 14h7l-1 8 9-12h-7z','M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z','M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15');
const ls={get:(k,d)=>{try{return JSON.parse(localStorage.getItem('printhub.'+k))??d}catch{return d}},set:(k,v)=>localStorage.setItem('printhub.'+k,JSON.stringify(v))};
const cleanVal=(v,n=200)=>String(v??'').replace(/[\^~\\\u0000-\u001f]/g,' ').trim().slice(0,n);
const sha=async t=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('printhub|'+t)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const withIp=()=>printers().filter(p=>p.ip);
const printerOptions=sel=>withIp().map(p=>option(p.id,(p.name||p.ip)+' · '+p.ip,sel)).join('');
// ---------------------------------------------------------------- Drukowanie (tryb operatora)
const op={tpl:ls.get('op.tpl',''),printer:ls.get('op.printer',''),copies:1,vals:{},log:[],busy:false};
const operatorOn=()=>ls.get('operator',false)===true;
const FIELD_RE=/\{([^{}\s\^~]{1,40})\}/g;
const tplFields=z=>[...new Set([...String(z).matchAll(FIELD_RE)].map(m=>m[1]))];
function opBuild(tpl,vals,copies){
 let z=String(tpl.zpl).replace(FIELD_RE,(_,f)=>cleanVal(vals[f]));
 const n=Math.round(+copies);if(!(n>=1&&n<=500))throw Error('Liczba kopii: 1–500.');
 z=z.replace(/\^PQ[^\^~]*/g,'');
 return z.replace(/\^XZ/g,'^PQ'+n+'^XZ')
}
function opSample(){
 return {id:uid(),name:'Półka 60 × 30',zpl:'^XA^CI28^PW480^LL240\n^FO20,20^A0N,40,40^FD{Nazwa}^FS\n^FO20,80^A0N,28,28^FDLokalizacja: {Lokalizacja}^FS\n^FO20,130^BY2^BCN,60,Y,N,N^FD{Kod}^FS\n^XZ'}
}
function operatorView(){
 const list=db.opTemplates||[],t=list.find(x=>x.id===op.tpl)||list[0],on=operatorOn();
 if(t&&op.tpl!==t.id){op.tpl=t.id;op.vals={}}
 const f=t?tplFields(t.zpl):[];
 const admin=on?'':`<div class="panel stack"><div class="split"><div><h2>Szablony etykiet dla operatorów</h2><p>Pola w klamrach, np. <code>{Nazwa}</code>, zamieniają się na formularz. Znaki ^ i ~ w wpisanych danych są usuwane.</p></div><div class="row">${btn('opNew','+ Nowy szablon','primary')}${btn('opSample','Dodaj przykład')}</div></div>
  ${list.length?`<div class="table"><table><thead><tr><th>Nazwa</th><th>Pola</th><th></th></tr></thead><tbody>${list.map(x=>`<tr><td>${esc(x.name)}</td><td>${tplFields(x.zpl).map(esc).join(', ')||'—'}</td><td><div class="row">${btn('opEdit','Edytuj','',x.id)}${btn('opDelete','Usuń','flat',x.id)}</div></td></tr>`).join('')}</tbody></table></div>`:''}
  <div class="row">${btn('opLock','Włącz tryb operatora (blokada)','')}<span class="muted">Zostaje tylko ta strona. Wyjście wymaga PIN-u, jeśli go ustawisz. To ochrona przed pomyłką, a nie zabezpieczenie systemu.</span></div></div>`;
 if(!list.length)return `<div class="stack">${empty(OPER_PAGE,'Brak szablonów etykiet','Administrator dodaje szablon ZPL z polami, a operator tylko wpisuje dane i drukuje.',on?'':btn('opSample','Dodaj przykładowy szablon','primary'))}${admin}</div>`;
 return `<div class="stack"><div class="panel stack opPanel"><div class="grid"><label>Szablon<select id="opTpl">${list.map(x=>option(x.id,x.name,t.id)).join('')}</select></label><label>Drukarka<select id="opPrinter">${option('','Wybierz drukarkę',op.printer)+printerOptions(op.printer)}</select></label></div>
  ${f.length?`<div class="grid">${f.map(n=>`<label>${esc(n)}<input data-opf="${esc(n)}" value="${esc(op.vals[n]||'')}" maxlength="200" autocomplete="off"></label>`).join('')}</div>`:'<p class="muted">Ten szablon nie ma pól do wpisania.</p>'}
  <div class="row opRow"><label class="opCopies">Kopie<input id="opCopies" type="number" min="1" max="500" value="${op.copies}"></label>${btn('opPrint','Drukuj','primary opBig')}${btn('opClear','Wyczyść pola','flat')}</div>
  <p class="danger" id="opErr"></p></div>
  ${op.log.length?`<div class="panel stack"><h2>Ostatnie wydruki</h2>${op.log.slice(0,8).map(l=>`<div class="log"><div class="split"><strong>${esc(l.name)}</strong><span class="${l.ok?'':'danger'}">${esc(l.text)}</span></div><p class="muted">${esc(l.at)}</p></div>`).join('')}</div>`:''}
  ${admin}</div>`
}
async function opPrint(){
 const list=db.opTemplates||[],t=list.find(x=>x.id===op.tpl);
 const err=m=>{$('opErr').textContent=m;sounds.play('blad')};
 if(!t)return err('Wybierz szablon.');
 const p=printer(op.printer);if(!p)return err('Wybierz drukarkę.');
 const f=tplFields(t.zpl);
 if(f.some(n=>!cleanVal(op.vals[n])))return err('Wypełnij wszystkie pola.');
 if(op.busy)return;op.busy=true;$('opErr').textContent='Drukowanie…';
 let r;
 try{
  const zpl=opBuild(t,op.vals,op.copies);
  r=await execute({op:'print',printer:p,network:{...db.network},zpl});
  op.log.unshift({name:t.name+' · '+(p.name||p.ip),ok:true,text:'Wysłano '+op.copies+' szt.',at:new Date().toLocaleTimeString('pl-PL')});
  db.history.unshift({id:uid(),at:now(),action:'Druk (operator)',result:{name:p.name||'',ip:p.ip,status:'Sukces',detail:t.name+' × '+op.copies}});trimLog();save().catch(()=>{});sounds.play('wydruk')
 }catch(e){op.log.unshift({name:t.name+' · '+(p.name||p.ip),ok:false,text:friendly(e,p),at:new Date().toLocaleTimeString('pl-PL')});sounds.play('blad')}
 finally{op.busy=false}
 render()
}
function opTemplateDialog(id){
 const t=(db.opTemplates||[]).find(x=>x.id===id)||{name:'',zpl:'^XA\n^FO20,20^A0N,40,40^FD{Pole}^FS\n^XZ'};
 dialog(id?'Edytuj szablon':'Nowy szablon',`${input('otn','Nazwa',t.name,'text','required maxlength="60"')}<label>Kod ZPL z polami {Nazwa}<textarea id="otz" rows="12" spellcheck="false" class="mono">${esc(t.zpl)}</textarea></label><p class="muted">Każde pole w klamrach pojawi się operatorowi jako wiersz formularza.</p>`,async()=>{
  const name=$('otn').value.trim(),zpl=$('otz').value.trim();
  if(!name)throw Error('Podaj nazwę.');
  if(!/\^XA/.test(zpl)||(zpl.match(/\^XA/g)||[]).length!==(zpl.match(/\^XZ/g)||[]).length)throw Error('Szablon musi zawierać pary ^XA … ^XZ.');
  if(zpl.length>20000)throw Error('Szablon jest za długi.');
  db.opTemplates??=[];
  if(id)Object.assign(db.opTemplates.find(x=>x.id===id),{name,zpl});else{const n={id:uid(),name,zpl};db.opTemplates.push(n);op.tpl=n.id}
  await save();render()
 })
}
async function opLock(){
 dialog('Tryb operatora',`<p>Po włączeniu program pokazuje tylko stronę „Drukowanie”. Zostaje tak po ponownym uruchomieniu na tym komputerze, aż ktoś wyjdzie z trybu.</p>${input('opPin','PIN do wyjścia (opcjonalnie, 4–12 cyfr)','','password','inputmode="numeric" maxlength="12" autocomplete="off"')}<p class="muted">Bez PIN-u wyjście jest jednym kliknięciem. Ten tryb chroni przed pomyłką, nie przed osobą, która zna system.</p>`,async()=>{
  const pin=$('opPin').value.trim();
  if(pin&&!/^\d{4,12}$/.test(pin))throw Error('PIN to 4–12 cyfr.');
  ls.set('operatorPin',pin?await sha(pin):'');ls.set('operator',true);page=OPER_PAGE;render()
 },'Włącz')
}
async function opUnlock(){
 const hash=ls.get('operatorPin','');
 if(!hash){ls.set('operator',false);render();return}
 dialog('Wyjście z trybu operatora',input('opPin','PIN','','password','inputmode="numeric" maxlength="12" autocomplete="off"'),async()=>{
  if(await sha($('opPin').value.trim())!==hash)throw Error('Zły PIN.');
  ls.set('operator',false);render()
 },'Wyjdź')
}
// ---------------------------------------------------------------- Folder obserwowany
const hot={cfg:ls.get('hot',{folder:'',printer:'',on:false}),log:[],busy:false,fails:{},done:0,failed:0,last:'',msg:''};
async function hotTick(){
 const c=hot.cfg;if(!c.on||hot.busy||!db||exclusive||busy)return;
 const p=printer(c.printer);
 if(!p||!c.folder){hot.msg='Wybierz folder i drukarkę.';return}
 hot.busy=true;
 try{
  const r=await call('hot_scan',{folder:c.folder,limit:5});hot.msg='';
  for(const s of r.skipped||[]){hot.failed++;hotLog(s.name,false,s.reason)}
  for(const f of r.files||[]){
   try{
    await execute({op:'print',printer:p,network:{...db.network},zpl:f.text});
    await call('hot_finish',{folder:c.folder,name:f.name,ok:true});hot.done++;hot.last=f.name;delete hot.fails[f.name];hotLog(f.name,true,'wydrukowano')
   }catch(e){
    const text=String(e),bad=/Niepoprawne zadanie ZPL/.test(text);
    hot.fails[f.name]=(hot.fails[f.name]||0)+1;
    if(bad||hot.fails[f.name]>=3){await call('hot_finish',{folder:c.folder,name:f.name,ok:false});hot.failed++;delete hot.fails[f.name];hotLog(f.name,false,bad?'to nie jest poprawny ZPL (^XA … ^XZ)':friendly(e,p));sounds.play('blad')}
    else hot.msg='Drukarka nie odpowiada, ponawiam: '+f.name;
    break
   }
  }
 }catch(e){hot.msg=String(e)}
 finally{hot.busy=false;if(page===AUTO_PAGE&&$('hotOut'))$('hotOut').innerHTML=hotOut()}
}
function hotLog(name,ok,text){hot.log.unshift({name,ok,text,at:new Date().toLocaleTimeString('pl-PL')});hot.log.length=Math.min(hot.log.length,30)}
const hotSave=()=>ls.set('hot',hot.cfg);
function hotOut(){
 return `${hot.msg?`<p class="danger">${esc(hot.msg)}</p>`:''}<p>${hot.cfg.on?'<span class="badge ok">Działa</span>':'<span class="badge">Zatrzymany</span>'} Wydrukowano: ${hot.done}${hot.failed?` · błędy: ${hot.failed}`:''}${hot.last?` · ostatni: ${esc(hot.last)}`:''}</p>
 ${hot.log.slice(0,8).map(l=>`<div class="log"><div class="split"><strong>${esc(l.name)}</strong><span class="${l.ok?'':'danger'}">${esc(l.text)}</span></div><p class="muted">${esc(l.at)}</p></div>`).join('')}`
}
// ---------------------------------------------------------------- Most USB do sieci
const br={cfg:ls.get('bridge',{usb:'',port:9101,lan:false,allow:'',auto:false}),st:{running:false},usb:[],err:''};
const brSave=()=>ls.set('bridge',br.cfg);
const brConfig=()=>({port:+br.cfg.port,usb:br.cfg.usb,lan:!!br.cfg.lan,allow:String(br.cfg.allow||'').split(/[\s,;]+/).filter(Boolean)});
async function brRefresh(){
 try{br.st=await call('bridge_status');br.usb=await call('usb_list')}catch(e){br.err=String(e)}
 if(page===AUTO_PAGE&&$('brOut'))$('brOut').innerHTML=brOut()
}
function brOut(){
 const s=br.st,u=br.usb;
 return `${br.err?`<p class="danger">${esc(br.err)}</p>`:''}${s.running?`<p><span class="badge ok">Działa</span> port ${s.port} · ${s.lan?'sieć lokalna':'tylko ten komputer'} · zadań: ${s.jobs} · ${Math.ceil(s.bytes/1024)} KB${s.lastClient?` · ostatnio ${esc(s.lastClient)}`:''}</p>${s.lastError?`<p class="danger">${esc(s.lastError)}</p>`:''}`:`<p><span class="badge">Zatrzymany</span> ${u.length?'':'Nie widzę drukarki Zebra na USB.'}</p>`}`
}
// ---------------------------------------------------------------- Strona Automatyzacja
function autoView(){
 const c=hot.cfg,b=br.cfg,running=br.st.running;
 const hotPanel=`<div class="panel stack"><div class="split"><div><h2>Folder obserwowany</h2><p>Plik <code>.zpl</code>, <code>.prn</code> albo <code>.txt</code> wrzucony do folderu (np. przez system magazynowy) jest drukowany na wybranej drukarce. Potem trafia do podfolderu <code>gotowe</code>, a przy błędzie do <code>bledy</code>.</p></div></div>
  <div class="grid">${input('hotFolder','Folder (pełna ścieżka)',c.folder,'text','placeholder="C:\\Etykiety\\Wejscie" spellcheck="false"')}<label>Drukarka<select id="hotPrinter">${option('','Wybierz drukarkę',c.printer)+printerOptions(c.printer)}</select></label></div>
  <div class="row">${btn('hotToggle',c.on?'Zatrzymaj':'Uruchom',c.on?'':'primary')}<span class="muted">Działa przy otwartej aplikacji. Plik jest brany po 1,5 s od ostatniej zmiany, maks. 1 MB.</span></div><div id="hotOut">${hotOut()}</div></div>`;
 const usbOpts=br.usb.map(d=>option(d.path,(d.model||'Zebra')+(d.serial?' · SN '+d.serial:''),b.usb)).join('');
 const brPanel=`<div class="panel stack"><div class="split"><div><h2>Most USB do sieci</h2><p>Drukarka na USB tego komputera jest dostępna w sieci jak zwykła drukarka (surowy TCP). Inni dodają ją w PrintHUB albo w Windows pod adresem komputera i podanym portem.</p></div></div>
  <div class="grid"><label>Drukarka USB<select id="brUsb" ${running?'disabled':''}>${option('','Wybierz drukarkę USB',b.usb)}${usbOpts}</select></label>${input('brPort','Port (1024–65535)',b.port,'number',running?'disabled':'')}
  <label>Kto może drukować<select id="brLan" ${running?'disabled':''}>${option('0','Tylko ten komputer',b.lan?'1':'0')}${option('1','Wybrane adresy w sieci',b.lan?'1':'0')}</select></label>${input('brAllow','Dozwolone adresy (po przecinku)',b.allow,'text','placeholder="10.20.0.15, 10.20.0. lub 10.20.0.0/24" '+(running?'disabled':''))}</div>
  <div class="row">${btn('brToggle',running?'Zatrzymaj most':'Uruchom most',running?'':'primary')}<label class="check"><input type="checkbox" id="brAuto" ${b.auto?'checked':''}> Uruchamiaj razem z programem</label></div>
  <p class="muted">Windows zapyta o zgodę zapory przy pierwszym uruchomieniu dla sieci lokalnej. Gdy most drukuje, inne programy nie mają dostępu do drukarki. Most nie działa, gdy PrintHUB jest zamknięty. Adres komputera sprawdzisz poleceniem <code>ipconfig</code>.</p><div id="brOut">${brOut()}</div></div>`;
 const cliPanel=`<div class="panel stack"><div class="split"><div><h2>Wiersz poleceń</h2><p>Obok <code>PrintHUB.exe</code> leży <code>PrintHUB-CLI.exe</code>. Używa tej samej ewidencji i ustawień sieci, bez okna. Nadaje się do skryptów PowerShell i harmonogramu zadań Windows.</p></div>${btn('cliCopy','Kopiuj przykłady','')}</div><pre>${esc(CLI_EXAMPLES)}</pre><p class="muted">Kod wyjścia: 0 wszystko gotowe, 1 coś wymaga uwagi albo nie odpowiada, 2 błąd użycia.</p></div>`;
 return `<div class="stack">${hotPanel}${brPanel}${cliPanel}</div>`
}
const CLI_EXAMPLES='PrintHUB-CLI.exe status --group Pakowanie\nPrintHUB-CLI.exe status --json\nPrintHUB-CLI.exe list --name "Hala B"\nPrintHUB-CLI.exe print --file etykieta.zpl --name "Pakowanie 3"\n\n# PowerShell: alarm, gdy coś nie działa\n& "$env:LOCALAPPDATA\\Programs\\ITHW\\PrintHUB\\PrintHUB-CLI.exe" status --group Pakowanie\nif ($LASTEXITCODE -ne 0) { Write-Warning "Są drukarki wymagające uwagi" }';
// ---------------------------------------------------------------- Plan hali
const mp={id:ls.get('map.id',''),place:'',edit:false,img:'',imgFor:'',drag:null,q:''};
const mapOf=()=>{const l=db.maps||[];return l.find(m=>m.id===mp.id)||l[0]}
async function mpImage(m){
 if(!m?.image){mp.img='';mp.imgFor='';return}
 if(mp.imgFor===m.image)return;
 try{mp.img=await call('plan_image_load',{id:m.image});mp.imgFor=m.image}catch(e){mp.img='';mp.imgFor=m.image;info(String(e))}
 if(page===MAP_PAGE)render()
}
function mpPin(m,id,pos){
 const p=printer(id);if(!p)return '';
 const k=kind(stateOf(id));
 return `<button type="button" class="mpPin ${k}" data-mpin="${esc(id)}" style="left:${pos.x}%;top:${pos.y}%" title="${esc((p.name||p.ip)+' · '+stateText(stateOf(id)))}"><i></i><span>${esc((p.name||p.ip).slice(0,18))}</span></button>`
}
function mapView(){
 const list=db.maps||[],m=mapOf();
 if(!m)return `<div class="stack">${empty(MAP_PAGE,'Brak planu hali','Wgraj zdjęcie albo rysunek hali i rozmieść na nim drukarki. Kolory pokazują stan z ostatniego sprawdzenia.',btn('mpNew','+ Nowy plan','primary'))}</div>`;
 mpImage(m);
 const placed=new Set(Object.keys(m.pins||{})),q=mp.q.toLowerCase();
 const free=withIp().filter(p=>!placed.has(p.id)&&(!q||(p.name+' '+p.ip+' '+(p.group||'')).toLowerCase().includes(q))).slice(0,150);
 const counts={ready:0,attention:0,lost:0,unknown:0};for(const id of placed)if(printer(id))counts[kind(stateOf(id))]++;
 return `<div class="stack"><div class="panel split"><div class="row"><select id="mpSel" aria-label="Plan">${list.map(x=>option(x.id,x.name,m.id)).join('')}</select>${btn('mpNew','+ Nowy plan','')}</div><div class="row"><span class="badge ok">gotowe ${counts.ready}</span><span class="badge bad">uwaga ${counts.attention}</span><span class="badge">brak odczytu ${counts.lost}</span>${btn('mpRefresh','Sprawdź stan','')}${btn('mpEdit',mp.edit?'Zakończ edycję':'Edytuj rozmieszczenie',mp.edit?'primary':'')}</div></div>
 <div class="mpWrap"><div class="mpSide ${mp.edit?'':'hide'}"><div class="panel stack"><h3>Nieumieszczone</h3><input type="search" id="mpQ" placeholder="Szukaj" value="${esc(mp.q)}">${free.length?free.map(p=>`<button type="button" class="mpFree ${mp.place===p.id?'sel':''}" data-a="mpPick" data-id="${esc(p.id)}">${esc(p.name||p.ip)}<small>${esc(p.ip)}</small></button>`).join(''):'<p class="muted">Wszystkie drukarki są na planie.</p>'}
 <p class="muted">Wybierz drukarkę, potem kliknij miejsce na planie. Pinezki przeciągasz.</p>${btn('mpImg','Zmień tło','flat',m.id)}${btn('mpRename','Zmień nazwę','flat',m.id)}${btn('mpDelete','Usuń plan','flat',m.id)}</div></div>
 <div class="mpMap ${mp.edit?'edit':''} ${mp.img?'':'grid'}" id="mpMap" style="${mp.img?`background-image:url('${mp.img}')`:''}">${Object.entries(m.pins||{}).map(([id,pos])=>mpPin(m,id,pos)).join('')}</div></div></div>`
}
function mpResize(file){
 return new Promise((ok,no)=>{
  if(!/^image\/(png|jpeg|webp)$/.test(file.type))return no(Error('Wybierz obraz PNG, JPEG lub WebP.'));
  const url=URL.createObjectURL(file),im=new Image();
  im.onload=()=>{URL.revokeObjectURL(url);const k=Math.min(1,1600/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);
   let q=.85,d=c.toDataURL('image/jpeg',q);while(d.length>1.8e6&&q>.3){q-=.15;d=c.toDataURL('image/jpeg',q)}d.length>1.9e6?no(Error('Obraz jest za duży nawet po zmniejszeniu.')):ok(d)};
  im.onerror=()=>{URL.revokeObjectURL(url);no(Error('Nie można odczytać obrazu.'))};im.src=url
 })
}
async function mpSetImage(id){
 const el=$('file');el.value='';el.accept='image/png,image/jpeg,image/webp';
 el.onchange=async()=>{
  try{const f=el.files[0];if(!f)return;const d=await mpResize(f);const img=await call('plan_image_save',{data:d});
   const m=db.maps.find(x=>x.id===id);m.image=img;mp.imgFor='';await save();render()}catch(e){fail(e)}
 };el.click()
}
// Pinezki: kliknięcie otwiera kartę drukarki, w trybie edycji pinezkę przeciąga się.
document.addEventListener('pointerdown',e=>{
 const pin=e.target.closest?.('.mpPin');if(!pin||!mp.edit||page!==MAP_PAGE)return;
 e.preventDefault();mp.drag={id:pin.dataset.mpin,el:pin,moved:false};pin.setPointerCapture?.(e.pointerId)
});
document.addEventListener('pointermove',e=>{
 if(!mp.drag)return;const map=$('mpMap').getBoundingClientRect();
 const x=Math.min(100,Math.max(0,(e.clientX-map.left)/map.width*100)),y=Math.min(100,Math.max(0,(e.clientY-map.top)/map.height*100));
 mp.drag.el.style.left=x.toFixed(2)+'%';mp.drag.el.style.top=y.toFixed(2)+'%';mp.drag.x=x;mp.drag.y=y;mp.drag.moved=true
});
document.addEventListener('pointerup',async()=>{
 const d=mp.drag;if(!d)return;mp.drag=null;if(!d.moved)return;
 const m=mapOf();m.pins[d.id]={x:+d.x.toFixed(2),y:+d.y.toFixed(2)};await save().catch(fail)
});
document.addEventListener('click',async e=>{
 if(page!==MAP_PAGE||!db)return;
 const pin=e.target.closest?.('.mpPin');
 if(pin&&!mp.edit){device(pin.dataset.mpin);return}
 if(pin)return;
 const map=e.target.closest?.('#mpMap');
 if(map&&mp.edit&&mp.place){
  const r=map.getBoundingClientRect(),m=mapOf();
  m.pins[mp.place]={x:+Math.min(100,Math.max(0,(e.clientX-r.left)/r.width*100)).toFixed(2),y:+Math.min(100,Math.max(0,(e.clientY-r.top)/r.height*100)).toFixed(2)};
  mp.place='';try{await save()}catch(err){fail(err)}render()
 }
});
function mpNew(){
 dialog('Nowy plan',input('mpName','Nazwa (np. Hala B, parter)','','text','required maxlength="60"'),async()=>{
  const name=$('mpName').value.trim();if(!name)throw Error('Podaj nazwę.');
  db.maps??=[];const m={id:uid(),name,image:'',pins:{}};db.maps.push(m);mp.id=m.id;ls.set('map.id',m.id);mp.edit=true;await save();render()
 })
}
// ---------------------------------------------------------------- Akcje i zdarzenia
async function extrasAction(a,id){
 switch(a){
 case 'opNew':return opTemplateDialog('');
 case 'opEdit':return opTemplateDialog(id);
 case 'opSample':db.opTemplates??=[];db.opTemplates.push(opSample());await save();return render();
 case 'opDelete':return dialog('Usunąć szablon?',esc((db.opTemplates.find(x=>x.id===id)||{}).name||''),async()=>{db.opTemplates=db.opTemplates.filter(x=>x.id!==id);await save();render()},'Usuń',true);
 case 'opPrint':return opPrint();
 case 'opClear':op.vals={};return render();
 case 'opLock':return opLock();
 case 'opUnlock':return opUnlock();
 case 'hotToggle':{
  const c=hot.cfg;c.folder=$('hotFolder').value.trim();c.printer=$('hotPrinter').value;
  if(!c.on){if(!c.folder)throw Error('Podaj folder.');if(!printer(c.printer))throw Error('Wybierz drukarkę.');await call('hot_scan',{folder:c.folder,limit:1})}
  c.on=!c.on;hotSave();hot.msg='';render();if(c.on)hotTick();return
 }
 case 'brToggle':{
  const b=br.cfg;
  if(br.st.running){br.st=await call('bridge_stop');br.err='';return render()}
  b.usb=$('brUsb').value;b.port=+$('brPort').value;b.lan=$('brLan').value==='1';b.allow=$('brAllow').value.trim();brSave();
  br.err='';br.st=await call('bridge_start',{config:brConfig()});return render()
 }
 case 'cliCopy':return copyText(CLI_EXAMPLES,'Skopiowano przykłady');
 case 'mpNew':return mpNew();
 case 'mpEdit':mp.edit=!mp.edit;mp.place='';return render();
 case 'mpPick':mp.place=mp.place===id?'':id;return render();
 case 'mpRefresh':return autoCheck(true).then(()=>render()).catch(fail);
 case 'mpImg':return mpSetImage(id);
 case 'mpRename':return dialog('Nazwa planu',input('mpName','Nazwa',mapOf().name,'text','required maxlength="60"'),async()=>{const n=$('mpName').value.trim();if(!n)throw Error('Podaj nazwę.');mapOf().name=n;await save();render()});
 case 'mpDelete':return dialog('Usunąć plan?',esc(mapOf().name),async()=>{db.maps=db.maps.filter(m=>m.id!==id);mp.id='';mp.edit=false;await save();render()},'Usuń',true);
 }
}
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='opTpl'){op.tpl=t.value;ls.set('op.tpl',op.tpl);op.vals={};render()}
 if(t.id==='opPrinter'){op.printer=t.value;ls.set('op.printer',op.printer)}
 if(t.id==='hotFolder'||t.id==='hotPrinter'){hot.cfg.folder=$('hotFolder').value.trim();hot.cfg.printer=$('hotPrinter').value;hotSave()}
 if(t.id==='brAuto'){br.cfg.auto=t.checked;brSave()}
 if(t.id==='mpSel'){mp.id=t.value;ls.set('map.id',mp.id);mp.place='';render()}
});
document.addEventListener('input',e=>{
 const t=e.target;
 if(t.dataset?.opf!==undefined)op.vals[t.dataset.opf]=t.value;
 if(t.id==='opCopies')op.copies=+t.value;
 if(t.id==='mpQ'){mp.q=t.value;render();$('mpQ')?.focus()}
});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.dataset?.opf!==undefined){e.preventDefault();opPrint()}});
// Rejestracja stron.
EXTRA[AUTO_PAGE]={over:()=>'AUTOMATYZACJA  /  FOLDER, USB, CLI',actions:()=>'',view:autoView};
EXTRA[OPER_PAGE]={over:()=>operatorOn()?'TRYB OPERATORA':'DRUKOWANIE  /  SZABLONY DLA OPERATORÓW',actions:()=>operatorOn()?btn('opUnlock','Wyjdź z trybu operatora','flat'):'',view:operatorView};
EXTRA[MAP_PAGE]={over:()=>'PLAN HALI  /  STAN NA ŻYWO',actions:()=>'',view:mapView};
setInterval(hotTick,3000);
setInterval(()=>{if(page===AUTO_PAGE&&!$('modal').open)brRefresh()},2500);
setTimeout(async()=>{
 if(br.cfg.auto&&br.cfg.usb)try{br.st=await call('bridge_start',{config:brConfig()})}catch(e){br.err='Most nie wystartował: '+e}
 else try{br.st=await call('bridge_status')}catch{}
},4000);
