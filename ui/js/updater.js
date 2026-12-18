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
async function updater(){
 let found=null;
 dialog('Aktualizacje PrintHUB',`<p>Masz wersję <b>${esc(version||'?')}</b>${build?' (kompilacja '+build+')':''}. Program pobiera tylko oficjalne wydania z zakładki Releases, sprawdza ich sumę SHA-256 i nie wymaga żadnego konta ani tokenu.</p><label class="check"><input type="checkbox" id="updAuto" ${updatePrefs.auto?'checked':''}>Sprawdzaj aktualizacje przy każdym uruchomieniu</label><div id="release"></div><div class="row">${btn('openReleases','Wydania na GitHub','flat')}</div>`,async()=>{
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
 if(updateFound)$('release').innerHTML=releaseBox(updateFound);
 $('modal').querySelector('#updAuto').onchange=e=>{updatePrefs.auto=e.target.checked};
 const on=(id,fn)=>{const b=$('modal').querySelector(`[data-a="${id}"]`);if(b){b.type='button';b.onclick=async e=>{e.preventDefault();e.stopPropagation();try{await fn()}catch(err){fail(err)}}}};
 on('openReleases',()=>call('open_page',{page:'releases'}))
}
function setUpdate(r){updateFound=r;const n=$('nav');if(n)render()}
// Quiet check a while after start, at most every 6 hours. Errors stay silent.
async function autoUpdate(){
 if(!updatePrefs.auto||Date.now()-Number(localStorage.getItem('printhub.updAt')||0)<6*3600e3)return;
 try{const r=await call('update',{install:''});localStorage.setItem('printhub.updAt',String(Date.now()));if(r&&r.newer){setUpdate(r);info('Dostępna nowa wersja PrintHUB '+r.version+'. Kliknij „Nowa wersja” w menu.')}}catch{}
}

start();
