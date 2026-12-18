'use strict';
// Quick finder (Ctrl+E): a printer by name, IP, SN, model, group or note, a page, or a common action.
const finderActions=[['autoNow','Sprawdź teraz stan wszystkich drukarek'],['add','Dodaj drukarkę'],['usbDiag','Diagnostyka USB'],['update','Sprawdź aktualizacje PrintHUB']];
function finderItems(q){
 const words=q.toLowerCase().split(/\s+/).filter(Boolean),hit=t=>words.every(w=>t.includes(w));
 const out=[];
 const found=printers().filter(p=>hit(text(p)+' '+((p.detected||{}).model||'').toLowerCase()+' '+(p.notes||[]).map(n=>n.text).join(' ').toLowerCase()));
 // Exact IP or name first, then names that start with the query.
 const rank=p=>(p.ip===q.trim()||(p.name||'').toLowerCase()===q.trim().toLowerCase()?0:(p.name||'').toLowerCase().startsWith(words[0]||'')?1:2);
 found.sort((a,b)=>rank(a)-rank(b)||String(a.name).localeCompare(String(b.name),'pl'));
 for(const p of found.slice(0,words.length?8:5))out.push({kind:'printer',id:p.id,title:p.name||p.ip,sub:[p.ip,(p.detected||{}).model||p.inventoryModel,p.group].filter(Boolean).join(' · '),state:stateOf(p.id)});
 pages.forEach((name,i)=>{if(!words.length||hit(name.toLowerCase()))out.push({kind:'page',id:i,title:name,sub:'Strona'})});
 for(const [a,name] of finderActions)if(!words.length||hit(name.toLowerCase()))out.push({kind:'action',id:a,title:name,sub:'Akcja'});
 return out.slice(0,14)
}
function finder(){
 let items=[],sel=0;
 dialog('Szybkie przejście',`<input id="findQ" type="search" autocomplete="off" placeholder="Nazwa, IP, numer seryjny, model, grupa albo notatka" aria-label="Szukaj"><div id="findList" class="findList" role="listbox"></div><p class="muted">↑ ↓ wybór · Enter otwiera · Esc zamyka · skrót Ctrl+E</p>`,()=>{go(items[sel]);return false},'Otwórz');
 const m=$('modal');m.classList.add('finder');m.querySelector('.end [data-a=close]')?.remove();
 const q=$('findQ'),list=$('findList');
 const draw=()=>{items=finderItems(q.value);sel=Math.min(sel,Math.max(0,items.length-1));
  list.innerHTML=items.map((it,i)=>{const k=it.kind==='printer'?kind(it.state):'';return `<button type="button" class="findItem ${i===sel?'sel':''}" data-f="${i}" role="option" aria-selected="${i===sel}">${it.kind==='printer'?`<i class="dot ${k}"></i>`:`<i class="dot tag"></i>`}<span><b>${esc(it.title)}</b><small>${esc(it.kind==='printer'?it.sub+(it.state?' · '+stateText(it.state):''):it.sub)}</small></span></button>`}).join('')||'<p class="muted">Nic nie pasuje. Spróbuj fragmentu nazwy albo adresu IP.</p>';
  list.querySelector('.sel')?.scrollIntoView({block:'nearest'})};
 q.oninput=()=>{sel=0;draw()};
 q.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();sel=(sel+(e.key==='ArrowDown'?1:-1)+items.length)%Math.max(1,items.length);draw()}};
 list.onclick=e=>{const b=e.target.closest('[data-f]');if(b){e.stopPropagation();go(items[+b.dataset.f])}};
 draw();q.focus()
}
function go(it){
 if(!it)return;
 if(it.kind==='printer')return device(it.id);
 $('modal').close();
 if(it.kind==='page'){page=+it.id;render();return}
 action(it.id).catch(fail)
}
document.addEventListener('keydown',e=>{
 if(!db||!e.ctrlKey||e.key.toLowerCase()!=='e'||exclusive)return;
 if($('modal').open&&!$('modal').classList.contains('finder'))return;
 e.preventDefault();if(!$('modal').open)finder()
});
