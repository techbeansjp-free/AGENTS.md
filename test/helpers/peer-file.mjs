import assert from 'node:assert/strict';import fs from 'node:fs';import {spawn} from 'node:child_process';import {setTimeout as delay} from 'node:timers/promises';
import {WAIT_BOUND_MS} from './load-bounds.mjs';

// #2449: a test that waits for a file another process publishes (a readiness file, a marker, a pid) had two faults.
// The writer used writeFileSync, which creates the file empty before it writes, so a wait on its existence (or on a
// change) could read it empty (#2440, #2444). And the wait looked only at the file, so a writer that ended first left
// it waiting up to WAIT_BOUND_MS with a message that hid why. Here the writer publishes by a rename, and the wait ends
// at once when the writer ends first, with its exit and output; reaching the bound keeps the wording of load-bounds.mjs.
// test_peer_file.mjs keeps tests from waiting another way or writing a waited file directly.

/** The failure when the bound is reached: a timeout, never the result under test (as in load-bounds.mjs). */
export const notReached=(what,bound)=>`${what}: not reached within the ${bound} ms bound for a stuck run (a timeout, not the result under test)`;
/** The failure when the process that was to publish ended first: the result under test, failed at once. */
export const peerEnded=(what,how)=>`${what}: the process that was to publish it ended first (${how}), not after the wait`;

/** Writes `data` to `file` in this process, so that a waiting process sees nothing or the whole file. */
export function publishFile(file,data){
 const temporary=`${file}.${process.pid}.tmp`;
 fs.writeFileSync(temporary,data);fs.renameSync(temporary,file);
}

/** The same as publishFile, as JavaScript source for a fixture process (CommonJS or a module). `file` and `data` are
 * expressions in that source; `rename` names the rename to use when the fixture replaces fs.renameSync with its own
 * (pass the original it saved, or the call recurses). */
export function publishSource(file,data,{rename='fs.renameSync'}={}){
 return `((f,d)=>{const fs=process.getBuiltinModule('node:fs'),t=f+'.'+process.pid+'.tmp';fs.writeFileSync(t,d);(${rename})(t,f);})(${file},${data})`;
}

/** JavaScript source for an expression, in a fixture process, that waits, blocking, until `file` exists (or `until`,
 * an expression, is true), and is then true. `peer` is an expression for the pid of the process that is to publish
 * it: when it is gone first, the wait throws at once. `what` names the wait in both failures; the bound gives
 * notReached, or false with failAtBound false (for a fixture where not seeing it in time is the result under test). */
export function waitSource({file,until=`process.getBuiltinModule('node:fs').existsSync(${file})`,what,peer='undefined',bound=WAIT_BOUND_MS,failAtBound=true}){
 assert.equal(typeof what,'string');
 const atBound=failAtBound?`throw Error(${JSON.stringify(notReached(what,bound))})`:'return false';
 return `((until,peer)=>{const end=Date.now()+${bound},alive=p=>{try{process.kill(p,0);return true;}catch(e){return e.code==='EPERM';}};`+
  `for(;;){if(until())return true;if(peer!==undefined&&!alive(peer)){if(until())return true;throw Error(${JSON.stringify(peerEnded(what,'@'))}.replace('@','pid '+peer+' is gone'));}`+
  `if(Date.now()>end)${atBound};Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}})(()=>(${until}),${peer})`;
}

/** Waits until until() is true. `peer` is the ChildProcess that is to make it true: once it has ended (by a code or a
 * signal) with until() still false, this fails at once with its end and output() (the tail of its stderr). It is
 * required: null states that no process makes it true (a peer still unset, as before a spawn, fails here). */
export async function waitUntil(until,{what,peer,output=()=>'',bound=WAIT_BOUND_MS,interval=10}){
 assert.equal(typeof what,'string');
 assert.ok(peer===null||typeof peer?.exitCode!=='undefined',`${what}: no peer process to watch (pass peer:null when no process publishes it)`);
 const end=Date.now()+bound;
 for(;;){
  if(until())return;
  if(peer&&(peer.exitCode!==null||peer.signalCode!==null)){
   if(until())return;
   assert.fail(`${peerEnded(what,`code=${peer.exitCode} signal=${peer.signalCode}`)}\n${String(output()).slice(-2000)}`);
  }
  if(Date.now()>end)assert.fail(`${notReached(what,bound)}\n${String(output()).slice(-2000)}`);
  await delay(interval);
 }
}

/** Waits until `file` exists: written by the peer with publishFile or publishSource, so it is complete when seen. */
export const waitForFile=(file,options)=>waitUntil(()=>fs.existsSync(file),options);

/** spawn with stderr in `log`, a file (not a pipe, which a descendant could hold open), for waitUntil's output. */
export function spawnPeer(command,args,options,log){
 const fd=fs.openSync(log,'w');
 try{
  const child=spawn(command,args,{...options,stdio:['ignore','ignore',fd]});
  return {child,output:()=>{try{return fs.readFileSync(log,'utf8');}catch{return '';}}};
 }finally{fs.closeSync(fd);}
}
