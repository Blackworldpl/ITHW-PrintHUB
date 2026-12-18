'use strict';
// Sound effects. Settings are kept per computer (localStorage), not in the shared inventory:
// one person may want alarms loud while a colleague on the same data wants silence.
const sounds=(()=>{
 const KEY='printhub.sound';
 const groups={start:'start',sukces:'confirm',blad:'confirm',wydruk:'confirm',skan:'confirm','usb-on':'confirm','usb-off':'confirm',alarm:'alerts',uwaga:'alerts',powiadomienie:'alerts',klik:'ui'};
 const labels={start:'Start aplikacji',sukces:'Sukces',blad:'Błąd',alarm:'Alarm',uwaga:'Ostrzeżenie',powiadomienie:'Powiadomienie',wydruk:'Wydruk',skan:'Koniec skanu','usb-on':'USB podłączone','usb-off':'USB odłączone',klik:'Kliknięcie'};
 const defaults={enabled:true,volume:60,start:true,confirm:true,alerts:true,ui:false,quiet:false,from:'22:00',to:'06:00'};
 const cache={},last={};
 function settings(){
  let s={};try{s=JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch{}
  const o={...defaults};
  for(const k of Object.keys(defaults))if(typeof s[k]===typeof defaults[k])o[k]=s[k];
  o.volume=Math.min(100,Math.max(0,Math.round(o.volume)));
  if(!/^\d\d:\d\d$/.test(o.from))o.from=defaults.from;if(!/^\d\d:\d\d$/.test(o.to))o.to=defaults.to;
  return o
 }
 function store(s){try{localStorage.setItem(KEY,JSON.stringify(s))}catch{}}
 const minutes=t=>{const [h,m]=t.split(':').map(Number);return h*60+m};
 // Quiet hours may cross midnight (22:00–06:00).
 function quiet(s,d=new Date()){
  if(!s.quiet)return false;const n=d.getHours()*60+d.getMinutes(),a=minutes(s.from),b=minutes(s.to);
  return a===b?false:a<b?n>=a&&n<b:n>=a||n<b
 }
 function allowed(name,s=settings()){return !!groups[name]&&s.enabled&&s[groups[name]]&&!quiet(s)}
 // force=true plays even when muted (the test button in Settings).
 function play(name,force=false){
  const s=settings();
  if(!groups[name]||(!force&&!allowed(name,s)))return false;
  const t=Date.now();if(!force&&t-(last[name]||0)<400)return false;last[name]=t;
  try{
   cache[name]=cache[name]||new Audio('sounds/'+name+'.wav');
   const a=cache[name].paused?cache[name]:cache[name].cloneNode();
   a.volume=s.volume/100;a.currentTime=0;
   const p=a.play();if(p&&p.catch)p.catch(()=>{});
   return true
  }catch{return false}
 }
 // Result of a whole batch: one sound, not one per printer.
 function forResults(op,list){
  if(!list.length)return;
  if(list.some(r=>!r.ok))return play('blad');
  if(list.some(r=>r.attention))return play('uwaga');
  play(['label','feed','printConfig','printNetwork','csvPrint','test'].includes(op)?'wydruk':'sukces')
 }
 function panel(){
  const s=settings(),box=(id,t)=>`<label class="row"><input type="checkbox" id="${id}" ${s[id.slice(2).toLowerCase()]?'checked':''}> ${t}</label>`;
  return `<div class="panel stack"><div class="split"><div><h2>Dźwięki</h2><p>Ustawienia tego komputera. Alarmy z monitoringu grają też tylko wtedy, gdy w alarmach zaznaczono „Dźwięk”.</p></div><div class="row">${btn('soundTest','Odtwórz')}<select id="sdPick" aria-label="Dźwięk do odsłuchania">${Object.keys(labels).map(k=>option(k,labels[k],'start')).join('')}</select></div></div>
 <div class="row">${box('sdEnabled','Dźwięki włączone')}${box('sdStart','Start aplikacji')}${box('sdConfirm','Wyniki operacji')}${box('sdAlerts','Alarmy i ostrzeżenia')}${box('sdUi','Kliknięcia')}</div>
 <div class="grid"><label><span>Głośność: <b id="sdVolOut">${s.volume}</b>%</span><input id="sdVolume" type="range" min="0" max="100" step="5" value="${s.volume}"></label><label class="row"><input type="checkbox" id="sdQuiet" ${s.quiet?'checked':''}> Cisza nocna</label>${input('sdFrom','Cisza od',s.from,'time')}${input('sdTo','Cisza do',s.to,'time')}</div>
 <div class="end">${btn('soundSave','Zapisz dźwięki','primary')}</div></div>`
 }
 function saveForm(){
  const v=id=>document.getElementById(id),s=settings();
  for(const k of ['enabled','start','confirm','alerts','ui','quiet'])s[k]=v('sd'+k[0].toUpperCase()+k.slice(1)).checked;
  s.volume=+v('sdVolume').value;
  const from=v('sdFrom').value,to=v('sdTo').value;
  if(s.quiet&&(!/^\d\d:\d\d$/.test(from)||!/^\d\d:\d\d$/.test(to)||from===to))throw Error('Cisza nocna: podaj dwie różne godziny.');
  if(/^\d\d:\d\d$/.test(from))s.from=from;if(/^\d\d:\d\d$/.test(to))s.to=to;
  store(s);return s
 }
 // Clicks are opt-in; only real controls click, not every bit of text.
 document.addEventListener('click',e=>{if(e.target.closest?.('button,[data-a],input[type=checkbox],select'))play('klik')},true);
 document.addEventListener('input',e=>{if(e.target.id==='sdVolume'){const o=document.getElementById('sdVolOut');if(o)o.textContent=e.target.value}});
 if(window.splash?.active())play('start');
 return {play,forResults,settings,store,quiet,allowed,panel,saveForm,labels}
})();
window.sounds=sounds;
