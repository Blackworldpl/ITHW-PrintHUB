'use strict';
// Etykieta drukarki: lokalizacja, model, nazwa z kodem kreskowym, adres IP i numer seryjny.
// Nazwę, model, numer seryjny i adres program odczytuje z drukarki. Lokalizację drukarka zwykle nie zna,
// więc operator wpisuje ją raz, a program zapisuje ją w ewidencji (pole location wpisu drukarki).
operations.asset='Etykieta drukarki';
const ASSET_ONE_TARGET=200;
function assetPanel(){
 return `<div class="panel stack"><div class="split"><div><h2>Etykieta drukarki</h2><p>Lokalizacja, model, nazwa drukarki z dużym kodem kreskowym, adres IP i numer seryjny. Dane program odczytuje z drukarki, a lokalizację bierze z ewidencji i dopyta o nią, gdy jej brakuje.</p></div>${btn('asOpen','Etykiety drukarek · '+selected.size,'primary')}</div></div>`
}
function assetDialog(ids){
 const ps=ids.map(printer).filter(Boolean);
 if(!ps.length)return picker();
 const one=ps.length===1;
 const rows=ps.map(p=>`<tr><td>${esc(p.name||p.ip)}<p>${esc(p.ip||'brak adresu')}</p></td><td><input data-asloc="${esc(p.id)}" value="${esc(p.location||'')}" maxlength="60" placeholder="np. Magazyn, rampa 2" aria-label="Lokalizacja ${esc(p.name||p.ip)}" autocomplete="off"></td></tr>`).join('');
 dialog(one?'Etykieta drukarki · '+(ps[0].name||ps[0].ip):'Etykiety drukarek · '+ps.length,`<p>Nazwę, model, numer seryjny i adres IP program odczyta z ${one?'drukarki':'każdej drukarki'}. Lokalizacji drukarka nie zna: wpisz ją raz, zostanie zapisana w ewidencji.</p>
 ${one?'':`<div class="row"><input id="asAll" maxlength="60" placeholder="Dla wszystkich pustych" aria-label="Lokalizacja dla pustych" autocomplete="off">${btn('asFill','Uzupełnij puste','')}</div>`}
 <div class="table"><table><thead><tr><th>Drukarka</th><th>Lokalizacja</th></tr></thead><tbody>${rows}</tbody></table></div>
 <label>Gdzie drukować<select id="asWhere">${option('self',one?'Na tej drukarce':'Każda drukarka drukuje swoją etykietę','self')}<optgroup label="Wszystkie na jednej drukarce">${printerOptions('')}</optgroup></select></label>
 <p class="muted">Układ 100 × 50 mm dopasowuje się do szerokości i długości etykiety ustawionej w drukarce, która drukuje (także 300 i 600 dpi). Nazwa z polskimi znakami drukuje się bez kodu kreskowego, bo Code 128 ich nie obsługuje.</p>`,async()=>{
  const locs=new Map([...$('modal').querySelectorAll('[data-asloc]')].map(el=>[el.dataset.asloc,cleanVal(el.value,60)]));
  const missing=ps.filter(p=>!locs.get(p.id));
  if(missing.length)throw Error('Wpisz lokalizację: '+missing.slice(0,5).map(p=>p.name||p.ip).join(', ')+(missing.length>5?' i '+(missing.length-5)+' innych':''));
  if(busy)throw Error('Poczekaj na zakończenie trwającej operacji.');
  const where=$('asWhere').value,target=where==='self'?null:printer(where);
  if(where!=='self'&&!target)throw Error('Wybierz drukarkę.');
  if(target&&ps.length>ASSET_ONE_TARGET)throw Error('Na jedną drukarkę najwyżej '+ASSET_ONE_TARGET+' etykiet naraz.');
  let changed=false;for(const p of ps){const v=locs.get(p.id);if(p.location!==v){p.location=v;changed=true}}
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
 case 'asOpen':return assetDialog([...selected]);
 case 'asCard':return assetDialog([id]);
 case 'asFill':{const v=cleanVal($('asAll').value,60);if(!v)throw Error('Wpisz lokalizację.');for(const el of $('modal').querySelectorAll('[data-asloc]'))if(!el.value.trim())el.value=v;return}
 }
}
