'use strict';
// Console editor and the diagnostic label sheet with its live preview.
function consoleView(){return `<div class="stack"><div class="panel stack"><div class="split"><h3>Edytor ZPL / SGD</h3><div class="row"><select id="snippet"><option value="">Wstaw polecenie</option>${['~HI','~HS','^XA^HH^XZ','! U1 getvar "appl.name"','! U1 getvar "allcv"','^XA^CI28^FO30,30^A0N,40,36^FDIT HARDWARE^FS^XZ'].map(s=>option(s,s.slice(0,35))).join('')}</select>${btn('open','Otwórz plik')+btn('exportZ','Zapisz ZPL')}</div></div><textarea class="editor" spellcheck="false" id="draft">${esc(draft)}</textarea><div class="split"><p>Zaznaczenie lub cały skrypt · Ctrl + Enter · pola {kolumna} dla druku z CSV</p><div class="row">${btn('csvPrint','Druk z CSV')+btn('console','Wyślij polecenie','primary')}</div></div></div></div>`}
const SIZES={'0':['Automatycznie z drukarki'],'100':['100 × 40 mm',100,40],'10050':['100 × 50 mm',100,50],'100150':['100 × 150 mm',100,150],'60':['60 × 30 mm',60,30],'5732':['57 × 32 mm',57,32],'4025':['40 × 25 mm',40,25],'custom':['Własny format']};
const labelDefaults={orientation:'auto',qr:true,barcode:true,large:false};
function labelSize(){return size==='custom'?custom:size==='0'?[0,0]:SIZES[size]?SIZES[size].slice(1):[100,40]}
function labelRequest(){const [width,height]=labelSize(),o=db.labelOptions;return {width,height,orientation:o.orientation,qr:o.qr,barcode:o.barcode,large:o.large}}
function stamp(){const d=new Date(),z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`}
function labelView(){const o=db.labelOptions,check=(id,t,v)=>`<label class="check"><input type="checkbox" id="${id}" ${v?'checked':''}>${t}</label>`;
 return `<div class="stack">${assetPanel()}<div class="grid labelGrid"><div class="panel stack"><h2>Arkusz diagnostyczny</h2><label>Format nośnika<select id="size">${Object.entries(SIZES).map(([k,v])=>option(k,v[0],size)).join('')}</select></label>${size==='custom'?`<div class="grid">${input('width','Szerokość (mm)',custom[0],'number','min="20" max="220" step="0.1"')+input('height','Długość (mm)',custom[1],'number','min="15" max="500" step="0.1"')}</div>`:''}
 <label>Orientacja treści<select id="orient">${[['auto','Automatycznie'],['landscape','Poziomo'],['portrait','Pionowo (90°)']].map(([k,t])=>option(k,t,o.orientation)).join('')}</select></label>
 <div class="row">${check('lqr','Kod QR',o.qr)+check('lbar','Code 128',o.barcode)+check('llarge','Duży tekst (tylko dane i kody)',o.large)}</div>
 <p>Na arkuszu: dane drukarki i jej ustawienia, QR, Code 128, DataMatrix, czcionki od 1,5 do 16 mm, negatyw, wzorce szczegółowości (linie 1–4 pkt, szachownice, szarości, koło, skosy), logo w 3 rozmiarach, test głowicy, narożniki, znaczniki środka i linijki X/Y w mm. Elementy, które się nie mieszczą, są pomijane od najmniej ważnych.</p>${btn('label','Drukuj test','primary')}</div>
 <div class="panel stack"><small>PODGLĄD</small><div id="labelPreview" class="labelPreview"><p>Przygotowuję podgląd…</p></div><p id="labelNote" class="muted"></p></div></div><div class="panel"><div class="split"><h3>Kontrola wydruków</h3>${db.printProofs.length?btn('scanProofs','Skanuj kody skanerem'):''}</div>${db.printProofs.slice(0,40).map(p=>`<div class="split log"><span>${esc(p.name)} · ${esc(p.code)} · ${esc(p.outcome||'Do sprawdzenia')}</span>${btn('proof','Sprawdź','',p.id)}</div>`).join('')||'<p>Brak wydruków.</p>'}</div></div>`}
let previewTicket=0;
async function drawLabel(){
 const box=$('labelPreview'),note=$('labelNote');if(!box)return;
 const ticket=++previewTicket,first=targets()[0],seen=first&&last.get(first.id),values=seen?.values||{};
 let r=labelRequest(),guess='';
 const dpm=+(seen?.dpm||first?.dpm||8);
 if(!r.width){const w=+values['ezpl.print_width'],h=+values['zpl.label_length'];if(w>0&&h>0){r.width=Math.round(w/dpm*10)/10;r.height=Math.round(h/dpm*10)/10;guess=`Format z ostatniego odczytu: ${r.width} × ${r.height} mm.`}else{r.width=100;r.height=50;guess='Format nieznany: podgląd dla 100 × 50 mm, na wydruku format z drukarki.'}}
 try{
  const l=await call('label_preview',{options:{...r,dpm,printedAt:stamp(),name:first?.name||'Drukarka',ip:first?.ip||'10.0.0.5',model:seen?.model||first?.inventoryModel||'',firmware:seen?.firmware||'',serial:seen?.serial||first?.serial||''}});
  if(ticket!==previewTicket)return;
  box.innerHTML=labelSvg(l);
  note.textContent=[guess,`${l.dimensions} · ${l.width} × ${l.height} pkt · ${({6:152,8:203,12:300,24:600})[l.dpm]||l.dpm} dpi${l.rotated?' · treść pionowo':''}.`,l.omitted.length?'Pominięte: '+l.omitted.join(', ')+'.':'Wszystkie elementy mieszczą się.','Code 128 w podglądzie jest prawdziwy; QR i DataMatrix są schematem, a czcionki drukarki wyglądają nieco inaczej.'].filter(Boolean).join(' ');
 }catch(e){if(ticket===previewTicket){box.innerHTML=`<p class="bad">${esc(e)}</p>`;note.textContent=''}}
}
function bitmapUrl(f){
 const c=document.createElement('canvas');c.width=f.w;c.height=f.h;const g=c.getContext('2d'),img=g.createImageData(f.w,f.h);
 for(let y=0;y<f.h;y++)for(let x=0;x<f.w;x++){const byte=parseInt(f.bits.substr((y*f.rb+(x>>3))*2,2),16);if(byte&(0x80>>(x&7)))img.data[(y*f.w+x)*4+3]=255}
 g.putImageData(img,0,0);return c.toDataURL()
}
// Code 128 module patterns 0–105 (11 modules each) followed by the 13-module stop pattern.
const C128='110110011001100110110011001100110100100110001001000110010001001100100110010001001100010010001100100110010010001100100010011000100100101100111001001101110010011001110101110011001001110110010011100110110011100101100101110011001001110110111001001100111010011101101110111010011001110010110011100100110111011001001110011010011100110010110110110001101100011011000110110101000110001000101100010001000110101100010001000110100010001100010110100010001100010100011000100010101101110001011000111010001101110101110110001011100011010001110110111011101101101000111011000101110110111010001101110001011011101110111010110001110100011011100010110111011010001110110001011100011010111011110101100100001011110001010101001100001010000110010010110000100100001101000010110010000100110101100100001011000010010011010000100110000101000011010010000110010110000100101100101000011110111010110000101001000111101010100111100100101111001001001111010111100100100111101001001111001011110100100111100101001111001001011011011110110111101101111011011010101111000101000111101000101111010111101000101111000101111010100011110100010101110111101011110111011101011110111101011101101000010011010010000110100111001100011101011';
/** Real Code 128 subset C modules for an even-length digit string: start C, pairs, checksum, stop. */
function code128c(digits){
 const codes=[105];for(let i=0;i<digits.length;i+=2)codes.push(+digits.slice(i,i+2));
 codes.push(codes.reduce((sum,c,i)=>sum+c*(i||1),0)%103);
 return codes.map(c=>C128.substr(c*11,11)).join('')+C128.substr(106*11,13)
}
function labelSvg(l){
 const out=[],hash=(t,i)=>{let h=2166136261;for(const ch of t+i)h=Math.imul(h^ch.charCodeAt(0),16777619);return (h>>>0)%7<3};
 for(const f of l.fields){
  const {x,y,w,h,u}=f;
  switch(f.t){
  case 'Frame':out.push(`<rect x="${x+u/2}" y="${y+u/2}" width="${w-u}" height="${h-u}" fill="none" stroke="#000" stroke-width="${u}"/>`);break;
  case 'Line':case 'Box':out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`);break;
  case 'Circle':{const r=Math.min(w,h)/2;out.push(`<circle cx="${x+r}" cy="${y+r}" r="${r-u/2}" fill="none" stroke="#000" stroke-width="${u}"/>`);break}
  case 'Diagonal':out.push(f.rise?`<line x1="${x}" y1="${y+h}" x2="${x+w}" y2="${y}" stroke="#000" stroke-width="${u}"/>`:`<line x1="${x}" y1="${y}" x2="${x+w}" y2="${y+h}" stroke="#000" stroke-width="${u}"/>`);break;
  case 'Graphic':out.push(`<image x="${x}" y="${y}" width="${w}" height="${h}" href="${bitmapUrl(f)}" style="image-rendering:pixelated"/>`);break;
  case 'Text':{const len=f.rot?h:w,font=f.font==='A'?'Consolas,monospace':'"Arial Narrow",Arial,sans-serif',attrs=`font-size="${f.s}" textLength="${len}" lengthAdjust="spacingAndGlyphs" font-family='${font}' ${f.bold||f.font!=='A'?'font-weight="700"':''} fill="${f.rev?'#fff':'#000'}"`;
   out.push(f.rot?`<text transform="translate(${x+w},${y}) rotate(90)" x="0" y="${f.s*.82}" ${attrs}>${esc(f.v)}</text>`:`<text x="${x}" y="${y+f.s*.82}" ${attrs}>${esc(f.v)}</text>`);break}
  case 'Barcode':{const m=/^(\d\d)+$/.test(f.v)?code128c(f.v):'';for(let i=0;i<m.length;i++)if(m[i]==='1')out.push(f.rot?`<rect x="${x}" y="${y+i*u}" width="${w}" height="${u}"/>`:`<rect x="${x+i*u}" y="${y}" width="${u}" height="${h}"/>`);break}
  case 'Qr':case 'DataMatrix':{
   const qr=f.t==='Qr',q=qr?4*u:u,real=qr&&typeof f.m==='string'?f.m:'',n=real?Math.round(Math.sqrt(real.length)):Math.round((w-2*q)/u),ox=x+q,oy=y+q;
   for(let r=0;r<n;r++)for(let c=0;c<n;c++){
    let on;
    if(real)on=real[r*n+c]==='1';
    else if(qr){const finder=(a,b)=>a<7&&b<7&&(a===0||a===6||b===0||b===6||(a>1&&a<5&&b>1&&b<5));const inF=(a,b)=>a<8&&b<8;
     if(inF(r,c)||inF(r,n-1-c)||inF(n-1-r,c))on=finder(r,c)||finder(r,n-1-c)||finder(n-1-r,c);else on=hash(f.v,r*n+c)}
    else on=c===0||r===n-1||(r===0&&c%2===0)||(c===n-1&&r%2===1)||(r>0&&c>0&&r<n-1&&c<n-1&&hash(f.v,r*n+c));
    if(on)out.push(`<rect x="${ox+c*u}" y="${oy+r*u}" width="${u}" height="${u}"/>`)}
   break}
  }
 }
 return `<svg viewBox="0 0 ${l.width} ${l.height}" width="${l.width}" height="${l.height}" style="width:min(100%,${Math.round(520*l.width/l.height)}px)" role="img" aria-label="Podgląd etykiety ${esc(l.dimensions)}" shape-rendering="crispEdges"><rect width="${l.width}" height="${l.height}" fill="#fff"/>${out.join('')}</svg>`
}
