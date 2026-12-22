import assert from 'node:assert/strict';import {setTimeout,clearTimeout} from 'node:timers';import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {shellArg} from '../../src/guidance-section.mjs';

// #2425: a test that stops a real child process at a point of its own (it sends itself SIGKILL there) waited for it with
// spawnSync's timeout of 30 seconds. On a loaded machine (load 50 to 70) the child did not reach that point in time, was
// stopped by the timeout with SIGTERM, and the test failed for the load alone. The bounds here only keep a stuck child
// from hanging the run; they are far above the time any of these children takes (83 to 95 seconds alone at load 15), and
// running into one is reported as such, never as the result under test.
// WAIT_BOUND_MS: a wait inside a child for a state another process publishes (a status file, a marker file).
// CHILD_BOUND_MS: the whole child; above WAIT_BOUND_MS, so that a wait inside it ends first with its own message.
export const WAIT_BOUND_MS=5*60*1000,CHILD_BOUND_MS=10*60*1000;

/** Runs `node <script>` to the point where it kills itself with SIGKILL, and returns the spawnSync result. Running
 * into CHILD_BOUND_MS fails with a message that says so; any other end than SIGKILL fails as the result under test. */
export function runToKillPoint(script){
 const child=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:CHILD_BOUND_MS});
 assert.notEqual(child.error?.code,'ETIMEDOUT',`the child did not reach its SIGKILL point within the ${CHILD_BOUND_MS} ms bound for a stuck run (not the result under test)\n${child.stderr}`);
 assert.equal(child.signal,'SIGKILL',child.stderr);
 return child;
}

/** Puts a `git` that records each run before the Git in PATH, until restore(); calls() is the number of Git processes
 * started meanwhile (by this process and its children). A count, unlike elapsed time, does not depend on the load.
 * On Windows (no sh wrapper) it counts nothing: calls() is null. */
export function countGit(dir){
 if(process.platform==='win32')return {calls:()=>null,restore:()=>{}};
 const bin=path.join(dir,'count-git'),log=path.join(bin,'calls'),PATH=process.env.PATH;
 const real=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
 assert(path.isAbsolute(real),`no git in PATH: ${real}`);
 fs.mkdirSync(bin);fs.writeFileSync(log,'');fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\necho >> ${shellArg(log)}\nexec ${shellArg(real)} "$@"\n`,{mode:0o755});
 process.env.PATH=`${bin}${path.delimiter}${PATH}`;
 return {calls:()=>fs.readFileSync(log,'utf8').length,restore:()=>{process.env.PATH=PATH;}};
}

/** #2427: the value of `promise`, or a failure that names `what` once `bound` ms pass without it settling. For a test
 * whose point is that something does not wait for an event that never comes (a pipe a leftover holds, a stream that
 * stays open, a child that sleeps far past the bound): settling at all is the result, and the bound only keeps a
 * regression from hanging the run. The timer is cleared on settling, so a passing test does not idle for the bound. */
export async function settlesWithin(promise,what,bound=WAIT_BOUND_MS){
 let timer;
 const late=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(`${what}: not settled within the ${bound} ms bound`)),bound);});
 try{return await Promise.race([promise,late]);}finally{clearTimeout(timer);}
}

/** #2427: the CPU time in ms this process spends in fn(). For a bound on bounded work (a cut, a cap on lines): unlike
 * the wall clock, it is not stretched by the other processes of a loaded machine. */
export function cpuTime(fn){
 const started=process.cpuUsage();fn();const used=process.cpuUsage(started);
 return (used.user+used.system)/1000;
}
