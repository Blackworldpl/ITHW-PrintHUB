const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const noop=()=>{},elements={},locked=new Set();
let submit,reads=0;
const modal={dataset:{},classList:{remove:noop},querySelector:k=>elements[k.slice(1)]};
const db={printers:[{id:'p',ip:'192.0.2.1',name:'Moja nazwa',group:'A',notes:['note']},{id:'q',ip:'192.0.2.2'}]};
const ctx=vm.createContext({health:new Map(),db,locked,checking:new Set(),polling:new Set(),tabs:[],network:{},printers:()=>db.printers,printer:id=>db.printers.find(p=>p.id===id),
 input:(k,t,v)=>{elements[k]={value:v};return ''},btn:noop,dialog:(t,b,handler)=>submit=handler,waitFree:async()=>true,
 $:k=>k==='modal'?modal:elements[k]??={replaceChildren:noop,querySelectorAll:()=>[]},
 guarded:async f=>f(),fail:e=>{throw e},ticketLines:()=>[],esc:String,save:async()=>{},render:noop,info:noop,
 ticketRead:async()=>{reads++;return {name:'Device',ip:'192.0.2.1',serial:'SERIAL1',model:'ZT411'}}
});
const source=fs.readFileSync('ui/js/views.js','utf8');
vm.runInContext("'use strict';let preview;"+source.slice(source.indexOf('function edit(id)'),source.indexOf('function template(t=')),ctx);
(async()=>{
 ctx.edit('p');await elements.entryFetch.onclick();
 assert.equal(elements.name.value,'Moja nazwa');assert.equal(elements.serial.value,'SERIAL1');
 assert.equal(elements.inventoryModel.value,'ZT411');assert.equal(db.printers[0].serial,undefined);
 elements.entryReset.onclick();assert.equal(elements.serial.value,'');
 elements.ip.value='192.0.2.2';await assert.rejects(submit,/unikalny/);await assert.rejects(elements.entryFetch.onclick,/przypisany/);
 assert.equal(reads,1);elements.entryReset.onclick();await elements.entryFetch.onclick();
 elements.entryGroup.value='B';await submit();
 assert.equal(db.printers[0].group,'B');assert.equal(db.printers[0].notes[0],'note');
 assert.equal(locked.size,0);console.log('PASS: edit, preserve alias, fill, reset, duplicates, group, notes')
})().catch(e=>{console.error(e);process.exitCode=1});
