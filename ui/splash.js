'use strict';
/* PrintHUB start screen: the "HUB" label slides out of the printer slot while the data loads.
   No network or printer operations. Esc / Pomiń, reduced motion, startup errors and a 7 s limit all remove it. */
(()=>{
 const KEY='printhub.splash';
 let allowed=true,ready=false,shownAt=0,overlay=null,limit=0,finished=false,blocked=[],status=null,bar=null;
 try{allowed=localStorage.getItem(KEY)!=='0'}catch{}
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const MIN=1900; // the label animation finishes before the app is revealed
 const api={
  enabled:()=>allowed,
  active:()=>!!overlay&&!finished,
  toggle(){allowed=!allowed;try{localStorage.setItem(KEY,allowed?'1':'0')}catch{}if(!allowed)finish(true)},
  step(text,pct){if(status&&text)status.textContent=text;if(bar&&pct!=null)bar.style.width=Math.max(8,Math.min(100,pct))+'%'},
  ready(){ready=true;if(bar)bar.style.width='100%';if(overlay)setTimeout(()=>finish(),Math.max(0,MIN-(performance.now()-shownAt)))},
  skip:()=>finish(true)
 };
 window.splash=api;
 function onKey(e){if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish(true)}}
 function finish(now){
  if(finished)return;finished=true;clearTimeout(limit);window.removeEventListener('keydown',onKey,true);
  for(const el of blocked)el.inert=false;blocked=[];
  if(!overlay)return;const o=overlay;overlay=null;
  if(now){o.remove();return}
  o.classList.add('out');setTimeout(()=>o.remove(),480)
 }
 if(!allowed||reduced){finished=true;return}
 try{
  overlay=document.createElement('div');overlay.id='splash';overlay.setAttribute('role','status');overlay.setAttribute('aria-label','Uruchamianie PrintHUB');
  overlay.innerHTML=`<div class="sp-card"><svg class="sp-logo" viewBox="0 0 477.23 130.00" aria-hidden="true"><path fill="#F4F4F4" d="M3.91 91H24.22V69.03H34.81C52.2 69.03 63.09 59.21 63.09 43.64C63.09 28.06 52.2 18.25 34.81 18.25H3.91ZM24.22 52.33V34.95H33.3C39.4 34.95 43.26 38.31 43.26 43.64C43.26 48.96 39.4 52.33 33.3 52.33Z M65.99 91H85.53V66.29C85.53 59.41 89.38 55.06 95.49 55.06H102.62V39.44H97.73C90.65 39.44 86.89 41.88 85.04 48.81H84.94V39.44H65.99Z M104.6 91H124.13V39.44H104.6ZM114.31 36.02C120.42 36.02 124.71 32.11 124.71 26.6C124.71 21.13 120.42 17.27 114.31 17.27C108.21 17.27 103.91 21.13 103.91 26.6C103.91 32.11 108.21 36.02 114.31 36.02Z M149.06 63.66C149.06 57.7 151.64 54.77 156.23 54.77C160.82 54.77 163.41 57.7 163.41 62.88V91H182.94V58.48C182.94 46.08 177.04 38.27 165.56 38.27C157.46 38.27 152.23 42.12 148.81 48.03V39.44H129.53V91H149.06Z M223.99 39.44H213.34V25.38H193.81V39.44H185.12V54.28H193.81V75.57C193.81 86.31 199.72 91 213.24 91H223.99V76.16H217.83C214.27 76.16 213.34 75.23 213.34 72.15V54.28H223.99Z"/><g transform="translate(237.94,0)"><g class="lg-paper"><g transform="translate(8.00,8.80)"><path fill="#FF8F00" d="M0 2Q0 0 2 0H221.29Q223.29 0 223.29 2V110.2L213.14 121.2L202.99 110.2L192.84 121.2L182.69 110.2L172.54 121.2L162.39 110.2L152.25 121.2L142.1 110.2L131.95 121.2L121.8 110.2L111.65 121.2L101.5 110.2L91.35 121.2L81.2 110.2L71.05 121.2L60.9 110.2L50.75 121.2L40.6 110.2L30.45 121.2L20.3 110.2L10.15 121.2L0 110.2Z"/><path fill="#0A0A0A" d="M26.36 79.99H43.83V55.59H64.66V79.99H82.12V17.42H64.66V40.81H43.83V17.42H26.36Z M114.94 81C131.28 81 141.9 71.85 141.9 57.74V17.42H124.94V56.31C124.94 62.15 120.82 66.3 114.94 66.3C109.15 66.3 104.95 62.1 104.95 56.31V17.42H87.98V57.74C87.98 71.89 98.57 81 114.94 81Z M147.76 79.99H177.24C190.8 79.99 198.82 72.52 198.82 62.27C198.82 53.45 192.69 47.41 184.63 47.11V47.03C191.89 45.64 196.72 40.31 196.72 33.04C196.72 23.93 189.16 17.42 174.89 17.42H147.76ZM164.73 66.89V54.54H173.96C178.2 54.54 180.93 56.98 180.93 60.72C180.93 64.45 178.2 66.89 173.96 66.89ZM164.73 42.2V30.53H172.91C176.78 30.53 179.25 32.83 179.25 36.36C179.25 39.89 176.78 42.2 172.91 42.2Z"/></g></g><rect class="lg-slot" width="239.29" height="16.00" rx="8.00" fill="#4a4a4a"/></g></svg><div class="sp-steps"><div class="sp-prog"><i></i></div><p class="sp-status">Uruchamianie…</p></div><small class="sp-ver">IT HARDWARE</small><div class="sp-teeth"></div></div><button type="button" class="sp-skip">Pomiń · Esc</button>`;
  status=overlay.querySelector('.sp-status');bar=overlay.querySelector('.sp-prog i');
  overlay.querySelector('.sp-skip').onclick=()=>finish(true);
  blocked=[...document.querySelectorAll('body > aside, body > main')].filter(el=>!el.inert);for(const el of blocked)el.inert=true;
  document.body.append(overlay);shownAt=performance.now();
  window.addEventListener('keydown',onKey,true);
  limit=setTimeout(()=>finish(),7000);
 }catch{finish(true)}
})();
