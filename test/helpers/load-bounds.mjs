import assert from 'node:assert/strict';import {setTimeout,clearTimeout} from 'node:timers';import fs from 'node:fs';import path from 'node:path';import {spawnSync,execFileSync} from 'node:child_process';import {shellArg} from '../../src/guidance-section.mjs';import {performance} from 'node:perf_hooks';

// #2425: a test that stops a real child process at a point of its own (it sends itself SIGKILL there) waited for it with
// spawnSync's timeout of 30 seconds. On a loaded machine (load 50 to 70) the child did not reach that point in time, was
// stopped by the timeout with SIGTERM, and the test failed for the load alone. The bounds here only keep a stuck child
// from hanging the run; they are far above the time any of these children takes (83 to 95 seconds alone at load 15), and
// running into one is reported as such, never as the result under test.
// WAIT_BOUND_MS: a wait inside a child for a state another process publishes (a status file, a marker file).
// CHILD_BOUND_MS: the whole child; above WAIT_BOUND_MS, so that a wait inside it ends first with its own message.
export const WAIT_BOUND_MS=5*60*1000,CHILD_BOUND_MS=10*60*1000;
// TEST_BOUND_MS (#2438): a test's own {timeout}; above CHILD_BOUND_MS, so that a stuck child the test waits for ends
// first with its own message. node:test reports reaching it as "test timed out", also apart from an assertion failure.
// The runner's timer cannot stop a synchronous test body, and in an async one it fires only at an await after a blocking
// spawnSync: the bounds inside are the guard there. It leaves room for two stuck children waited for one after another;
// a third in a row ends here, still as a timeout.
export const TEST_BOUND_MS=3*CHILD_BOUND_MS;

const stuck=(what,bound)=>`${what}: did not end within the ${bound} ms bound for a stuck run (a timeout, not the result under test)`;
const named=(command,args)=>[path.basename(String(command)),...args.slice(0,2).map(a=>path.basename(String(a)))].join(' ');

/** #2438: spawnSync for a child expected to end by itself, stopped only at CHILD_BOUND_MS. Running into the bound fails
 * here with a message that says so, before the caller reads the status or output as the result under test (a test that
 * expects a failing status would otherwise take a stopped child for it). stopped(child,options) runs first when the
 * child was stopped, to remove what it left (its output names where); a failure of it is added to the message, which
 * still says the child was stopped. `bound` is for the test of this helper. */
export function spawnBounded(command,args=[],options={},{bound=CHILD_BOUND_MS,stopped=()=>{}}={}){
 const child=spawnSync(command,args,{...options,timeout:bound});
 if(child.error?.code!=='ETIMEDOUT')return child;
 let cleanup='';
 try{stopped(child,options);}catch(error){cleanup=`\n(removing what it left also failed: ${error?.message})`;}
 assert.fail(`${stuck(named(command,args),bound)}${cleanup}\n${String(child.stderr??'').slice(-2000)}`);
}

/** #2438: execFileSync with the same bound and message as spawnBounded; any other failure is thrown as it is. */
export function execFileBounded(command,args=[],options={},bound=CHILD_BOUND_MS){
 try{return execFileSync(command,args,{...options,timeout:bound});}
 catch(error){if(error?.code==='ETIMEDOUT')throw Error(stuck(named(command,args),bound),{cause:error});throw error;}
}

// The error for a product call stopped at the bound: code ASC_TEST_BOUND, which no product code equals, and a message
// that names neither a deadline nor a timeout (the product's own message is kept as the cause only), so neither a check
// of the code nor a pattern for the product's deadline or timeout reads the stop as the result under test.
const atBound=(what,error,bound)=>Object.assign(Error(`${what}: stopped at the ${bound===undefined?'':`${bound} ms `}bound for a stuck run, not the result under test`,{cause:error}),{code:'ASC_TEST_BOUND'});

/** #2438: for a product call given a bound for a stuck run as its deadline (WAIT_BOUND_MS or CHILD_BOUND_MS): the
 * outcome of `promise`, except that the product's own deadline error (`isDeadline`: its code, or a RegExp on its
 * message) becomes the error above. */
const isDeadlineError=(isDeadline,error)=>typeof isDeadline==='string'?error?.code===isDeadline:isDeadline.test(String(error?.message));
export async function beforeBound(promise,isDeadline,what){
 try{return await promise;}catch(error){
  if(isDeadlineError(isDeadline,error))throw atBound(what,error);
  throw error;
 }
}

/** #2438: for a synchronous product call given `bound` as its deadline, whose deadline error does not say so (a
 * synchronous Host reports it as a transport failure): the value of fn(), except that the error the deadline gives
 * (`isDeadline`, as in beforeBound), thrown once `bound` ms have passed, becomes the error of beforeBound. Only the
 * bound's own deadline gives that error that late; any other error (a reply that ends just before the bound and fails
 * to parse, CodeRabbit on #2440) is thrown as it is. The time and the error label the failure and never decide the
 * result under test. */
export function syncBeforeBound(fn,bound,isDeadline,what){
 const started=performance.now();
 try{return fn();}catch(error){
  if(performance.now()-started>=bound&&isDeadlineError(isDeadline,error))throw atBound(what,error,bound);
  throw error;
 }
}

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

/** #2438: a validator for assert.rejects where any rejection is the result under test: fails with the bound's own message
 * when the rejection is the stop at the bound from beforeBound, and accepts any other. */
export function notAtBound(error){
 assert.notEqual(error?.code,'ASC_TEST_BOUND',error?.message);
 return true;
}
