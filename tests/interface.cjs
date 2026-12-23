const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const make=require('../tools/interface.cjs');
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'interface-'));
try{
 fs.mkdirSync(path.join(dir,'ui/js'),{recursive:true});
 const put=(p,s)=>fs.writeFileSync(path.join(dir,p),s);
 put('tauri.conf.json','{"version":"1.16.0"}');
 put('ui/index.html','<link href="style.css"><script src="boot.js"></script><script src="js/core.js"></script><script src="js/updater.js"></script>');
 put('ui/style.css','body{}');put('ui/js/core.js','const x=1;');
 const sample=make(dir,1,'Próba');
 assert.deepEqual(Object.keys(JSON.parse(sample).files),['style.css','js/core.js']);
 put('channel.json',sample);
 assert.throws(()=>make(dir,1,'Powtórka'));
 put('ui/js/core.js','const =');
 assert.throws(()=>make(dir,2,'Błąd'));
 console.log('PASS: paczka, wyłączenia, kolejność i składnia')
}finally{fs.rmSync(dir,{recursive:true,force:true})}
