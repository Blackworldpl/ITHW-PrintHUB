// Run only on the dedicated ui-X.Y.Z branch. No npm dependencies or network.
const fs=require('node:fs'),path=require('node:path');
function make(root,revision,notes){
 const read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
 const engine=JSON.parse(read('tauri.conf.json')).version;
 const html=read('ui/index.html');
 if(!Number.isSafeInteger(revision)||revision<1||!notes?.trim())throw Error('Podaj numer edycji i opis.');
 if(fs.existsSync(path.join(root,'channel.json'))){
  const old=JSON.parse(read('channel.json'));
  if(old.engine!==engine||old.revision>=revision)throw Error('Sprawdź wersję silnika i zwiększ numer edycji.')
 }
 const files={};
 for(const [,name] of html.matchAll(/(?:src|href)="([a-z./-]+\.(?:css|js))"/g)){
  if(['boot.js','js/updater.js'].includes(name))continue;
  if(name.includes('..')||name.startsWith('/'))throw Error('Niepoprawna ścieżka');
  const body=read('ui/'+name);
  if(!body.trim())throw Error('Pusty plik '+name);
  if(name.endsWith('.js'))new (require('node:vm').Script)(body,{filename:name});
  files[name]=body
 }
 if(!files['js/core.js']||!files['style.css'])throw Error('Brak plików interfejsu.');
 const data=JSON.stringify({engine,revision,notes,files})+'\n';
 if(Buffer.byteLength(data)>3*1024*1024)throw Error('Paczka przekracza 3 MB.');
 return data
}
if(require.main===module){
 const root=path.resolve(__dirname,'..'),engine=require('../tauri.conf.json').version;
 const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
 if(git('branch','--show-current')!=='ui-'+engine)throw Error('Przełącz na gałąź ui-'+engine);
 const data=make(root,Number(process.argv[2]),process.argv.slice(3).join(' '));
 fs.writeFileSync(path.join(root,'channel.json'),data);
 console.log('Gotowe. Zatwierdź pliki interfejsu i channel.json na gałęzi ui-'+engine)
}
module.exports=make;
