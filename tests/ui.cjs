// Load the exact packaged frontend with mock IPC in a disposable Chrome profile.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'studio-ui-'));
fs.cpSync('ui',tmp,{recursive:true});
const script=path.join(tmp,'index.html');
fs.writeFileSync(script,fs.readFileSync(script,'utf8').replace('<script src="js/core.js">','<script src="fixture.js"></script><script src="js/core.js">').replace('</body>','<script src="checks.js"></script></body>'));
fs.copyFileSync('tests/fixture.js',path.join(tmp,'fixture.js'));
fs.copyFileSync('tests/checks.js',path.join(tmp,'checks.js'));
for(const [w,h] of [[1280,820],[900,610]]){
 const args=['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+path.join(tmp,'chrome'+w),'--window-size='+w+','+h,'--virtual-time-budget=30000','--dump-dom',require('node:url').pathToFileURL(script).href];
 const result=spawnSync(path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),args,{encoding:'utf8',timeout:45000,maxBuffer:5000000});
 const html=result.stdout||'';
 console.log(w,h,html.match(/<title>.*?<\/title>/)?.[0]);
 if(!html.includes('<title>PASS</title>'))throw Error((result.error||result.stderr||'UI failure').toString().slice(-800));
}
