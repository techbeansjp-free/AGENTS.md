import {spawnSync,execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

/**
 * #2910: several `gh` reads run at the same time, for a caller that is synchronous (merge-check). One child Node process
 * starts every call with at most `concurrency` of them running, and prints each answer as `defaultGhRunner` would have
 * returned it ({status, stdout, stderr, error}), in the order asked. The caller checks each call before it asks (this
 * module runs whatever it is given), and a batch that fails as a whole (the child could not start, timed out, printed no
 * JSON or a wrong count) answers null, so the caller reads those calls one by one as before.
 */
export const GH_CALL_TIMEOUT_MS=60000,GH_MAX_BUFFER=64*1024*1024,DEFAULT_CONCURRENCY=8;
const SELF=fileURLToPath(import.meta.url);

export function parallelGh(calls,{env=process.env,concurrency=DEFAULT_CONCURRENCY,spawn=spawnSync,command='gh',maxBuffer=GH_MAX_BUFFER,timeoutMs=GH_CALL_TIMEOUT_MS}={}){
 if(!Array.isArray(calls)||!calls.length)return [];
 const rounds=Math.ceil(calls.length/concurrency);
 // Every round of calls may take up to its own timeout; a few seconds more for the child Node process itself. The answers
 // come back as JSON, whose escapes can make them up to about twice their size.
 const p=spawn(process.execPath,[SELF],{input:JSON.stringify({calls,concurrency,command,maxBuffer,timeoutMs}),encoding:'utf8',env,timeout:rounds*timeoutMs+10000,maxBuffer:2*calls.length*maxBuffer+1024*1024});
 if(p.error||p.status!==0)return null;
 let answers;try{answers=JSON.parse(p.stdout);}catch{return null;}
 if(!Array.isArray(answers)||answers.length!==calls.length)return null;
 return answers.map(a=>({status:a?.status??null,stdout:String(a?.stdout??''),stderr:String(a?.stderr??''),error:a?.error?Object.assign(Error(String(a.error)),{code:a.code}):undefined}));
}

function runOne(command,args,{maxBuffer,timeoutMs}){
 return new Promise(resolve=>{
  const child=execFile(command,args,{encoding:'utf8',timeout:timeoutMs,maxBuffer},(error,stdout,stderr)=>{
   // A call that exited with a status is an answer (spawnSync's status); one that could not start, overflowed its buffer
   // or was killed by its timeout is an error, with the code spawnSync gives (ENOBUFS, ETIMEDOUT), so a retry reads only
   // the timeout as transient. Node kills the child on an overflow too, so the overflow is told apart first; a child
   // killed by its timeout is a timeout even when it caught the signal and exited with a status (CodeRabbit), as spawnSync.
   const overflow=error?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
   if(!overflow&&!child.killed){
    if(!error)return resolve({status:0,stdout,stderr});
    if(typeof error.code==='number')return resolve({status:error.code,stdout,stderr});
   }
   const code=overflow?'ENOBUFS':child.killed?'ETIMEDOUT':error.code;
   const message=['ENOBUFS','ETIMEDOUT'].includes(code)?`spawnSync ${command} ${code}`:String(error.message);
   resolve({status:null,stdout:stdout??'',stderr:stderr??'',error:message,code});
  });
 });
}

async function main(){
 let input='';for await(const chunk of process.stdin)input+=chunk;
 const {calls,concurrency,command,maxBuffer,timeoutMs}=JSON.parse(input);
 const answers=new Array(calls.length);let next=0;
 const worker=async()=>{while(next<calls.length){const i=next++;answers[i]=await runOne(command,calls[i],{maxBuffer,timeoutMs});}};
 await Promise.all(Array.from({length:Math.max(1,Math.min(concurrency,calls.length))},worker));
 process.stdout.write(JSON.stringify(answers));
}

if(process.argv[1]===SELF)main().catch(error=>{process.stderr.write(String(error?.stack??error));process.exitCode=1;});
