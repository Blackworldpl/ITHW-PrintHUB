const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync('ui/js/'+name+'.js','utf8');
const noop=()=>{},accepted=[],queue=[],locked=new Set(),active={name:'Test'};
let confirm,malformed=false;
const printers=Array.from({length:30},(_,i)=>({id:String(i),ip:'192.0.2.'+(i+1),name:'Alias',serial:'ABCD'+i}));
const context=vm.createContext({
 TextEncoder,checking:new Set(),operations:{},active,locked,polling:new Set(),busy:false,preview:null,results:[],db:{history:[],network:{}},
 noteDevice:noop,trimLog:noop,uid:noop,now:noop,bar:noop,render:noop,info:noop,save:noop,parallel:()=>5,sounds:{forResults:noop},
 $:()=>({close:noop}),esc:String,printer:id=>printers[+id],dialog:(t,b,handler)=>confirm=handler,
 execute:async q=>{
  const p=q.printer;
  if(q.op==='print'){accepted.push(q);return {printed:1}}
  assert.equal(q.op,'varget');
  assert(!q.keys.some(k=>/password|key|psk|secret/.test(k)));
  const values={'device.friendly_name':'Nazwa '+p.id+' ^XZ~JR','ip.addr':p.ip,'ezpl.print_width':malformed?'?':'480','zpl.label_length':'240',
   'wlan.ip.addr':p.ip,'wlan.ip.netmask':'255.255.255.0','wlan.ip.gateway':'192.0.2.254','wlan.ip.protocol':'dhcp',
   'internal_wired.ip.addr':'198.51.100.55','interface.network.active.mac_addr':'02:00:00:00:00:00',
   'wlan.essid':'Test','wlan.channel':'44','wlan.signal_strength':'78'};
  queue.push(q);
  if(p.id==='5')throw Error('offline');
  return {model:'ZT411',firmware:'1.0',dpm:8,serial:p.id==='6'?'OTHER':p.serial,values}
 }
});
vm.runInContext(read('asset')+'\n'+read('actions').split('async function batch')[1].split('function showResults')[0].replace(/^\(ps,request\)/,'async function batch(ps,request)'),context);
(async()=>{
 context.ticketStart(printers);
 assert.equal(accepted.length,0);await confirm();
 assert.equal(accepted.length,28);assert.equal(active.results.filter(x=>!x.ok).length,2);
 for(const q of accepted){
  assert.equal(q.zpl.match(/\^XZ/g).length,1);assert(!q.zpl.includes('~JR'));
  const text=q.zpl.replace(/_([A-F0-9]{2})/g,(_,n)=>String.fromCharCode(parseInt(n,16)));
  for(const s of ['Nazwa '+q.printer.id+' ',q.printer.ip,q.printer.serial,'LAN','Wi-Fi','255.255.255.0','192.0.2.254','02:00:00:00:00:00','SSID Test'])assert(text.includes(s),s)
 }
 assert.equal(locked.size,0);
 await context.ticketStart([printers[0]]);assert.equal(accepted.length,29);
 const d=await context.ticketRead(printers[0],{});
 for(const dpm of [8,12,24])for(const [w,h] of [[60,30],[100,40],[100,50]])assert(context.ticketZpl({...d,dpm,width:w*dpm,height:h*dpm},printers[0]).endsWith('^XZ'));
 malformed=true;await context.ticketStart([printers[0]]);assert.equal(accepted.length,29);
 await assert.rejects(context.ticketSend(printers[0],{},{cancel:true}),/Anulowano/);
 console.log('PASS: 30 printers, mismatched SN, offline, cancellation, ZPL escaping, LAN/Wi-Fi, 9 formats, missing dimensions')
})().catch(e=>{console.error(e);process.exitCode=1});
