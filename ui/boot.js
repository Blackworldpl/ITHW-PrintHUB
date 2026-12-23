'use strict';
// This guard is embedded in the executable and runs before any replaceable module.
window.addEventListener('error',e=>{
 if(e.message||e.target?.tagName==='SCRIPT')window.interfaceError=true
},true);
