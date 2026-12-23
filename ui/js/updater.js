'use strict';
// Self-update from the public GitHub releases (tags v1.08). No account or token is needed.
let updateFound=null;
const updatePrefs={get auto(){return localStorage.getItem('printhub.updAuto')!=='0'},set auto(v){localStorage.setItem('printhub.updAuto',v?'1':'0')}};
function releaseLine(r){
 const when=r.date?new Date(r.date).toLocaleDateString('pl-PL'):'',size=r.size?(r.size/1048576).toFixed(1)+' MB':'';
 return [r.version,when,size].filter(Boolean).join(' · ')
}
function releaseBox(r){
 if(!r.newer)return `<div class="cardMsg good"><b>Masz najnowszą wersję (${esc(version||r.current)}).</b><p>Najnowsze wydanie na GitHub: ${esc(releaseLine(r))}.</p></div>`;
 return `<div class="cardMsg ask"><b>Dostępna nowa wersja: ${esc(releaseLine(r))}</b><p>Masz ${esc(version||r.current)}. Po kliknięciu „Zainstaluj” program pobierze instalator, sprawdzi sumę SHA-256, zamknie się na chwilę i uruchomi już w nowej wersji. Dane i ustawienia zostają.</p>${r.notes?`<details><summary>Co nowego</summary><pre>${esc(r.notes)}</pre></details>`:''}</div>`
}
const interfaceCall=(action,digest='')=>call('interface_update',{action,digest});
let interfaceOffer=null;
async function interfacePanel(){
 const panel=$('interfacePanel');if(!panel)return;
 const status=await interfaceCall('status');
 if(!status||!panel.isConnected)return;
 let offer=interfaceOffer;
 function paint(){
  panel.innerHTML=`<div class="split"><b>Interfejs · ${status.current?'edycja '+status.current:'wbudowany'}</b>
  <div class="row"><button type="button" id="uiCheck">Sprawdź interfejs</button>${status.current?'<button type="button" id="uiBack">Cofnij</button>':''}</div></div>
  <p>Zmiany widoków i funkcji bez instalatora. Zaczną działać po ponownym otwarciu programu.</p>
  <div id="uiNote"></div>`;
  if(status.pending){done();return}
  const note=panel.querySelector('#uiNote');
  if(offer?.newer){
   note.innerHTML=`<p>Edycja ${offer.revision} · ${Math.ceil(offer.size/1024)} KB</p><pre>${esc(offer.notes)}</pre><button type="button" id="uiGet" class="primary">Pobierz interfejs</button>`;
   bind('uiGet',async()=>{await interfaceCall('install',offer.hash);done()})
  }else if(offer)note.textContent='Interfejs jest aktualny.';
  bind('uiCheck',async()=>{offer=interfaceOffer=await interfaceCall('check');paint()});
  bind('uiBack',async()=>{
   if(!panel.querySelector('#uiConfirm')){
    note.innerHTML='<p>Przywrócić poprzedni interfejs przy następnym starcie?</p><button type="button" id="uiConfirm">Tak, przywróć</button>';
    bind('uiConfirm',async()=>{await interfaceCall('rollback');done()})
   }
  })
 }
 function done(){
  interfaceOffer=null;
  panel.textContent='Zmiana zapisana. Zakończ pracę i otwórz PrintHUB ponownie.'
 }
 function bind(id,fn){
  const b=panel.querySelector('#'+id);if(!b)return;
  b.onclick=async e=>{
   e.stopPropagation();
   const buttons=panel.querySelectorAll('button');buttons.forEach(x=>x.disabled=true);
   try{await fn()}catch(err){panel.querySelector('#uiNote').textContent=String(err)}
   finally{buttons.forEach(x=>x.disabled=false)}
  }
 }
 paint()
}
async function checkInterface(){
 const offer=await interfaceCall('check');
 if(offer?.newer){interfaceOffer=offer;info('Nowy interfejs PrintHUB · edycja '+offer.revision+'. Otwórz aktualizacje w ustawieniach.')}
}
async function updater(){
 let found=null;
 dialog('Aktualizacje PrintHUB',`<p>Masz wersję <b>${esc(version||'?')}</b>${build?' (kompilacja '+build+')':''}. Instalator pochodzi z GitHub Releases. Program pobiera też interfejs z repozytorium PrintHUB, sprawdza ich sumę SHA-256 i nie wymaga żadnego konta ani tokenu.</p><label class="check"><input type="checkbox" id="updAuto" ${updatePrefs.auto?'checked':''}>Sprawdzaj aktualizacje przy każdym uruchomieniu</label><section class="panel stack" id="interfacePanel"></section><div id="release"></div><div class="row">${btn('openReleases','Wydania na GitHub','flat')}</div>`,async()=>{
 await guarded(async()=>{
 if(tabs.some(t=>t.job)||busy)throw Error('Zaczekaj na zakończenie operacji na drukarkach.');
 if(found){
  $('err').textContent='Pobieranie i sprawdzanie instalatora… Program za chwilę się zamknie i uruchomi ponownie.';
  await save();await call('update',{install:found.version});return
 }
 const r=await call('update',{install:''});
 localStorage.setItem('printhub.updAt',String(Date.now()));
 $('release').innerHTML=releaseBox(r);setUpdate(r.newer?r:null);
 if(r.newer){found=r;$('modal').querySelector('[type=submit]').textContent='Zainstaluj '+r.version}
 else window.sounds?.play('sukces')
 });return false
 },updateFound?'Sprawdź ponownie':'Sprawdź aktualizacje');
 interfacePanel().catch(e=>{if($('interfacePanel'))$('interfacePanel').textContent=String(e)});
 if(updateFound)$('release').innerHTML=releaseBox(updateFound);
 $('modal').querySelector('#updAuto').onchange=e=>{updatePrefs.auto=e.target.checked};
 const on=(id,fn)=>{const b=$('modal').querySelector(`[data-a="${id}"]`);if(b){b.type='button';b.onclick=async e=>{e.preventDefault();e.stopPropagation();try{await fn()}catch(err){fail(err)}}}};
 on('openReleases',()=>call('open_page',{page:'releases'}))
}
function setUpdate(r){updateFound=r;const n=$('nav');if(n)render()}
// Quiet check a while after start, at most every 6 hours. Errors stay silent.
async function autoUpdate(){
 if(!updatePrefs.auto||Date.now()-Number(localStorage.getItem('printhub.updAt')||0)<6*3600e3)return;
 checkInterface().catch(()=>{});
 try{const r=await call('update',{install:''});localStorage.setItem('printhub.updAt',String(Date.now()));if(r&&r.newer){setUpdate(r);info('Dostępna nowa wersja PrintHUB '+r.version+'. Kliknij „Nowa wersja” w menu.')}}catch{}
}

start().then(()=>{
 if(db&&active&&$('nav').childElementCount&&!window.interfaceError)interfaceCall('ready').catch(()=>{})
});
