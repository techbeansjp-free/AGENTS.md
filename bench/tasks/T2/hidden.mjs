import {parsePort} from './src/port.mjs';const ok=['1','80','65535'],bad=['0','65536','70000','-1','8.5','','abc',' 80','0x50','1e3'];let f=[];
for(const s of ok){try{if(parsePort(s)!==Number(s))f.push('val '+s)}catch{f.push('ok '+s)}}
for(const s of bad){try{parsePort(s);f.push('accepts '+JSON.stringify(s))}catch{}}
console.log(JSON.stringify(f));
