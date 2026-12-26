// #2586: on Linux, how /proc/<pid>/stat reads while a child is killed and reaped by its parent. The parent (this file)
// starts a child, kills it with SIGKILL and reaps it (libuv waits for it); another process (the same file with
// `observe`) reads the child's stat as fast as it can meanwhile and reports each distinct (state, start) it read.
// Usage: node probe.mjs [count]  ->  JSON: {sequence: times}
import fs from 'node:fs';import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
const self=fileURLToPath(import.meta.url);
if(process.argv[2]==='observe'){
 let buf='';
 process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){const pid=buf.slice(0,i);buf=buf.slice(i+1);
  const seq=[];let last=null;process.stdout.write('go\n');const end=Date.now()+5000;
  for(;;){let s;try{const r=fs.readFileSync(`/proc/${pid}/stat`,'utf8'),f=r.slice(r.lastIndexOf(')')+2).split(' ');s=`${f[0]}@${f[19]}`;}catch(e){s='gone:'+e.code;}
   if(s!==last){seq.push(s);last=s;}if(s.startsWith('gone')||Date.now()>end)break;}
  process.stdout.write(JSON.stringify(seq)+'\n');}});
}else{
 const obs=spawn(process.execPath,[self,'observe'],{stdio:['pipe','pipe','inherit']});
 let out='';const waiters=[];obs.stdout.on('data',d=>{out+=d;let i;while((i=out.indexOf('\n'))>=0){const l=out.slice(0,i);out=out.slice(i+1);waiters.shift()(l);}});
 const next=()=>new Promise(r=>waiters.push(r));
 (async()=>{const counts={};const N=Number(process.argv[2]||500);
  for(let k=0;k<N;k++){const c=spawn('/bin/sleep',['100'],{stdio:'ignore'});await new Promise(r=>c.once('spawn',r));
   const go=next();obs.stdin.write(c.pid+'\n');await go;const res=next();c.kill('SIGKILL');await new Promise(r=>c.once('exit',r));
   // The start is the same in every reading of one child: shown once, as "start", for the sequence of states.
   const seq=JSON.parse(await res),starts=new Set(seq.filter(s=>s.includes('@')).map(s=>s.split('@')[1]));
   const key=JSON.stringify({states:seq.map(s=>s.split('@')[0]),sameStart:starts.size<=1});counts[key]=(counts[key]||0)+1;}
  console.log(JSON.stringify(counts,null,1));obs.kill();})();
}
