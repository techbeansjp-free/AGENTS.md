/**
 * A test command that review-run runs, in a process group of its own and with a time limit (#2430).
 *
 * spawnSync's time-out sends SIGTERM to its direct child only. A command run through /bin/sh (a --test-command, or any
 * compound command) then loses the shell alone: the test runner does not print which files were still running, and it
 * and its workers are left behind. Here the command is started with an asynchronous spawn as the leader of a new process
 * group; at the limit the whole group gets SIGTERM, so the runner reports and ends its workers, and what is still there
 * after a grace period gets SIGKILL. The result is read only once the group is empty, so the runner's last output is in
 * the log. Members left in the group after a normal exit are killed too (as probe's runOnce does).
 *
 * review-run's test is synchronous, so groupSpawnSync runs this file as a short-lived Node process (spawnSync) and returns
 * what spawnSync would: {status, signal, error}, with error.code ETIMEDOUT at the limit. The helper stays in the caller's
 * own group, so a Ctrl-C reaches it and it ends the test's group (SIGTERM, then SIGKILL after a grace of at most
 * STOP_GRACE_MS; it waits, bounded, for the group to be empty) before it ends.
 * The helper's result goes to a file of its own in a private directory, not to its stdout: a preload in NODE_OPTIONS
 * runs in the helper too and may print there, and the command does not know the file (CodeRabbit on #2444).
 * A group still not empty KILL_WAIT_MS after SIGKILL is reported (groupLeft; after a normal exit an error), so a test whose
 * processes could not be stopped is not taken for a passed one.
 * The group is signalled only until it is first seen empty: while it has members its number cannot be reused (POSIX), and
 * once it is empty the number may name someone else's group.
 * On Linux a group whose members are all unreaped zombies (under a PID 1 or a subreaper that does not reap them) still
 * answers kill(-pgid, 0); there the members are read from /proc and zombies are not counted (liveMembers). Where /proc
 * cannot tell (macOS, or a /proc that does not show this process), the signal's answer stands: such a group is reported as
 * left, a false alarm and never a false pass.
 * Once its result is written the helper exits, so a direct child that is still there does not keep it to the outer limit.
 * stopGraceMs (the base's light-path.json testStopGraceMs, read by the caller) replaces STOP_GRACE_MS as the grace after a
 * stop, and lengthens the grace at the limit when it is longer than graceMs: a test that needs longer to end what it
 * started is waited for. Without it the grace is as before (at most STOP_GRACE_MS on a stop, graceMs at the limit).
 * The helper killed outright (SIGKILL: no handler runs) would leave the test's group with no one to end it, and a signal
 * to the caller's group no longer reaches it. So the helper starts a watcher (this file with --watch) in a session of its
 * own, out of reach of a signal to the caller's group, holding the read end of a pipe from the helper. The helper stands
 * it down ("d") on each way it ends; a pipe that closes without that (the helper killed) has the watcher end the group as
 * the helper would on a stop: SIGTERM, the grace (only what is left of it when the helper had already sent SIGTERM: "s" on
 * a stop, "c" at the limit, whose grace is the one at the limit),
 * then SIGKILL. The watcher ends once the group is first seen empty and never signals it after that.
 * A descendant that leaves the group (setsid, a detached child) is outside this cleanup.
 * Windows has no process groups here: spawnSync runs the command directly, as before.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout,clearTimeout,setInterval,clearInterval} from 'node:timers';
import {endedState,readStat} from './proc-stat.mjs';

/** How long the group has after SIGTERM, before SIGKILL. */
export const TERM_GRACE_MS=10000;
/** On a signal to the helper (a stop asked for), the grace is at most this long (#2782). */
export const STOP_GRACE_MS=3000;
// After SIGKILL the group is waited on for at most this long; the members are then being reaped.
const KILL_WAIT_MS=5000,POLL_MS=50,PARENT_POLL_MS=500;
/** The range of a declared stop grace (testStopGraceMs): 1 second to 2 minutes. */
export const STOP_GRACE_MIN_MS=1000,STOP_GRACE_MAX_MS=120000;
const SELF=fileURLToPath(import.meta.url);

/**
 * spawnSync(command, [args], options) with the command leading its own process group (off Windows). Options used:
 * cwd, env, stdio (each of the three 'ignore', 'inherit' or a file descriptor), shell, timeout, and graceMs (the time
 * between SIGTERM and SIGKILL at the limit; TERM_GRACE_MS by default). A run cut at the limit whose stdout is a file also
 * returns cutOutputBytes: that file's size when the group got SIGTERM (#2759). stopGraceMs: the grace after a stop (and the
 * least grace at the limit), STOP_GRACE_MIN_MS to STOP_GRACE_MAX_MS; without it the grace is as before.
 */
export function groupSpawnSync(command,args,options){
 if(!Array.isArray(args)){options=args;args=[];}
 const {graceMs=TERM_GRACE_MS,stopGraceMs=null,...o}=options??{};
 if(stopGraceMs!==null&&!(Number.isInteger(stopGraceMs)&&stopGraceMs>=STOP_GRACE_MIN_MS&&stopGraceMs<=STOP_GRACE_MAX_MS))throw RangeError(`stopGraceMs must be an integer from ${STOP_GRACE_MIN_MS} to ${STOP_GRACE_MAX_MS}: ${stopGraceMs}`);
 if(process.platform==='win32')return spawnSync(command,args,o);
 const stdio=o.stdio??['ignore','ignore','ignore'],passed=[];
 // The descriptors the command writes to are handed to the helper as its 3, 4, …, and from it to the command.
 const slots=[0,1,2].map(i=>{const s=Array.isArray(stdio)?stdio[i]:stdio;if(typeof s==='number'||s==='inherit'){passed.push(s==='inherit'?i:s);return 2+passed.length;}return 'ignore';});
 const timeout=Number.isFinite(o.timeout)&&o.timeout>0?o.timeout:null;
 // Absolute: a relative TMPDIR would name another place from the helper's cwd (CodeRabbit on #2444).
 const dir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-test-group-'))),resultFile=path.join(dir,'result.json');
 let r,text=null;
 try{
  r=spawnSync(process.execPath,[SELF],{cwd:o.cwd,env:o.env,input:JSON.stringify({command,args,shell:Boolean(o.shell),timeout,graceMs,stopGraceMs,slots,resultFile,caller:process.pid}),
   // The helper's own stdout is not read (a preload may print there); its stderr is kept for a helper that fails.
   stdio:['pipe','ignore','pipe',...passed],encoding:'utf8',maxBuffer:1024*1024,
   // A last bound only: the helper itself ends the group at the limit and after the grace period.
   ...(timeout&&{timeout:timeout+Math.max(graceMs,stopGraceMs??0)+KILL_WAIT_MS+30000})});
  try{text=fs.readFileSync(resultFile,'utf8');}catch{/* no result */}
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 // A run cut at the limit names the signal sent there (SIGTERM), as spawnSync does: the leader may have ended before its
 // exit was seen (a group already empty, Linux), or the helper itself was cut by its own bound and ended on that signal.
 const cutSignal=(code,signal)=>signal??(code==='ETIMEDOUT'?'SIGTERM':null);
 if(r.error)return {status:null,signal:cutSignal(r.error.code,r.signal),error:r.error};
 let out;try{out=JSON.parse(text);}catch{out=null;}
 if(!out||typeof out!=='object')return {status:null,signal:r.signal??null,error:Object.assign(Error(`test process group runner ended without a result (exit ${r.status??r.signal}): ${String(r.stderr).trim().slice(0,300)}`),{code:'ASC_TEST_GROUP'})};
 return {pid:out.pid,status:out.status,signal:cutSignal(out.error?.code,out.signal??null),...(out.groupLeft&&{groupLeft:true}),...(Number.isSafeInteger(out.cutOutputBytes)&&out.cutOutputBytes>=0&&{cutOutputBytes:out.cutOutputBytes}),...(out.error&&{error:Object.assign(Error(out.error.message),{code:out.error.code})})};
}

/**
 * Whether the process group pgid has a member that is not a zombie, read from procDir (Linux /proc): true or false, or
 * null when procDir cannot tell (not readable, or it does not show this process: another pid namespace or no /proc).
 */
export function liveMembers(pgid,procDir='/proc'){
 let names;try{names=fs.readdirSync(procDir);}catch{return null;}
 const stat=readStat;
 if(!stat(path.join(procDir,String(process.pid),'stat')))return null;
 // The process's stat shows its main thread: a process whose main thread ended while others run shows Z there, so a
 // Z process is a zombie only if none of its threads (task/*/stat) is still running; a task list it cannot read is alive.
 // X (being reaped) is ended as Z is (endedState): a member read in X is not taken for a live one.
 const running=name=>{let tasks;try{tasks=fs.readdirSync(path.join(procDir,name,'task'));}catch{return true;}
  return tasks.some(id=>{const s=stat(path.join(procDir,name,'task',id,'stat'));return s&&!endedState(s.state);});};
 for(const name of names){
  if(!/^\d+$/.test(name))continue;
  const s=stat(path.join(procDir,name,'stat'));if(s&&s.pgrp===pgid&&(!endedState(s.state)||running(name)))return true;
 }
 return false;
}

/** The helper: reads its order on stdin, writes one JSON result to the file the order names. */
function main(){
 const {command,args,shell,timeout,graceMs,stopGraceMs=null,slots,resultFile,caller}=JSON.parse(fs.readFileSync(0,'utf8'));
 // The grace after a stop, and the one at the limit: a declared stop grace is used as declared (it is not cut to graceMs).
 const stopGrace=stopGraceMs??Math.min(graceMs,STOP_GRACE_MS),cutGrace=Math.max(graceMs,stopGraceMs??0);
 const report=result=>fs.writeFileSync(resultFile,JSON.stringify(result),{flag:'wx',mode:0o600});
 let child;
 try{child=spawn(command,args,{shell,stdio:slots,detached:true});}
 catch(error){report({status:null,signal:null,error:{code:error.code,message:error.message}});return;}
 // A group number must name the child's own group: never 0, 1 or a negative value, which would reach other processes.
 const pgid=Number.isSafeInteger(child.pid)&&child.pid>1?child.pid:null;
 // #2804: the watcher that ends the group if this helper is killed outright (it cannot start: the run goes on without it).
 // The descriptors handed to the command (3, …) are not handed to it: each is the null device there, so a pipe the caller reads
 // (stdio 'inherit') is not held open by the watcher after the helper ends.
 let watcher=null;
 if(pgid)try{watcher=spawn(process.execPath,[SELF,'--watch',String(pgid),String(stopGrace),String(Math.min(cutGrace,STOP_GRACE_MAX_MS))],{stdio:['pipe',...Array(Math.max(2,...slots.filter(Number.isInteger))).fill('ignore')],detached:true});watcher.on('error',()=>{watcher=null;});watcher.stdin.on('error',()=>{});watcher.unref();watcher.stdin.unref?.();}catch{watcher=null;}
 const tellWatcher=word=>{try{watcher?.stdin.write(word);}catch{/* the watcher is gone */}};
 // Every way the helper ends stands the watcher down first: the group is then gone, or SIGKILL has been sent to it.
 const exit=code=>{tellWatcher('d');process.exit(code);};
 let childExit=null,timedOut=false,finished=false,stopping=false,killing=false,gone=false,stopSignal=null;const timers=new Set();
 const later=(ms,fn)=>{const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);};
 // Once the group is seen empty (ESRCH) it is never signalled again: its number may then be reused by another group.
 const signalGroup=signal=>{if(pgid&&!gone)try{process.kill(-pgid,signal);}catch(error){if(error.code==='ESRCH')gone=true;}};
 // EPERM is seen for a moment while members are reaped (measured on macOS, src/host-process.mjs); it never means empty.
 // A group of zombies only is not alive (Linux, liveMembers); the group number is still held then, so gone stays false.
 const groupAlive=()=>{if(!pgid||gone)return false;try{process.kill(-pgid,0);return !(process.platform==='linux'&&liveMembers(pgid)===false);}catch(error){if(error.code==='EPERM')return true;gone=true;return false;}};
 // Calls done() once the group is empty, or after `ms` (the members are then left to the caller's next step).
 const waitGone=(ms,done)=>{const until=Date.now()+ms;const check=()=>{if(!groupAlive()||Date.now()>=until)return done();later(POLL_MS,check);};check();};
 // A signal to the helper ends the group as the limit does (#2782): SIGTERM first, so the test can end what it started
 // (a child in a group of its own is out of the helper's reach), then SIGKILL to what is still there after a short grace.
 // A second signal during the grace sends SIGKILL at once.
 const onSignal=signal=>{
  // The exit status names the first signal: a second one only hastens SIGKILL (CodeRabbit on #2785).
  stopSignal??=signal;
  const leave=()=>exit(stopSignal==='SIGINT'?130:stopSignal==='SIGHUP'?129:143);
  if(stopping){if(!killing){killing=true;for(const t of timers)clearTimeout(t);timers.clear();signalGroup('SIGKILL');waitGone(KILL_WAIT_MS,leave);}return;}
  stopping=true;finished=true;clearInterval(watch);for(const t of timers)clearTimeout(t);timers.clear();
  signalGroup('SIGTERM');tellWatcher('s');
  waitGone(stopGrace,()=>{if(killing)return;killing=true;if(!groupAlive())return leave();signalGroup('SIGKILL');waitGone(KILL_WAIT_MS,leave);});
 };
 for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.on(name,onSignal);
 // #2606: the caller (review-run) killed outright (SIGKILL sends no signal here) leaves the helper with another parent.
 // The test then ends with it, as on a signal: its slot of the machine-wide test slots (src/test-slots.mjs) is freed when
 // the caller is gone, so its test must not go on beside the next one. The caller names its own pid in the order: a
 // caller killed before the helper first reads its parent is seen too (the parent is then already another process).
 const parent=Number.isSafeInteger(caller)?caller:process.ppid,watch=setInterval(()=>{if(process.ppid!==parent)onSignal('SIGTERM');},PARENT_POLL_MS);
 // groupLeft: the group still had members when the wait after SIGKILL ended (its stop is not confirmed).
 const finish=extra=>{
  if(finished)return;finished=true;clearInterval(watch);for(const t of timers)clearTimeout(t);
  for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.off(name,onSignal);
  report({pid:child.pid,status:childExit?.code??null,signal:childExit?.signal??null,...(groupAlive()&&{groupLeft:true}),...extra});
  // The result is written: a direct child still there (groupLeft) must not hold the helper to the outer limit.
  exit(0);
 };
 const timedOutError={code:'ETIMEDOUT',message:`spawn ${shell?'/bin/sh':command} ETIMEDOUT`};
 const leftError={code:'ASC_TEST_GROUP_LEFT',message:`試験のprocess group（${pgid}）がSIGKILLの${KILL_WAIT_MS/1000}秒後にも残っている（停止を確認できない）`};
 // #2759: the size of the command's stdout (a file) when the group got SIGTERM: what the log held before the cut, so the
 // caller can tell a test the cut ended (reported after it) from one that ended on the same signal before it. Read just
 // after the signal, so a line written in between counts as before the cut (a failure, never a hidden one); null when
 // stdout is not a file this helper can read.
 const outputBytes=()=>{const fd=slots[1];if(typeof fd!=='number')return null;try{const s=fs.fstatSync(fd);return s.isFile()?s.size:null;}catch{return null;}};
 const cut=()=>{
  timedOut=true;signalGroup('SIGTERM');tellWatcher('c');const cutOutputBytes=outputBytes();
  const timedOutResult={error:timedOutError,...(cutOutputBytes!==null&&{cutOutputBytes})};
  // The runner prints the files it was running after SIGTERM; the leader (a shell) may end before it, so wait on the group.
  waitGone(cutGrace,()=>{if(!groupAlive())return finish(timedOutResult);signalGroup('SIGKILL');waitGone(KILL_WAIT_MS,()=>finish(timedOutResult));});
 };
 if(timeout)later(timeout,cut);
 child.on('error',error=>{if(!finished&&!timedOut&&childExit===null)finish({error:{code:error.code,message:error.message}});});
 child.on('exit',(code,signal)=>{
  childExit={code,signal};if(timedOut||stopping)return;
  // A command that ended within the limit can leave members behind: they do not outlive it, and if they cannot be
  // stopped the run is not a pass. SIGKILL goes whatever groupAlive says: a /proc listing can miss a member forked after
  // it (CodeRabbit on #2444); signalGroup does not signal a group already seen empty.
  for(const t of timers)clearTimeout(t);timers.clear();
  signalGroup('SIGKILL');waitGone(KILL_WAIT_MS,()=>finish(groupAlive()?{error:leftError}:{}));
 });
}

/**
 * The watcher (#2804): argv pgid, the grace after a stop and the grace at the limit. It reads the pipe from the helper:
 * "s" when the helper sent SIGTERM to the group on a stop, "c" when it sent it at the limit, "d" when the helper ends having stopped the group (or seen it end). The pipe closing without "d" means the helper
 * was killed: the group then gets SIGTERM (unless the helper sent it), what is left of the grace, and SIGKILL. The group is
 * read every PARENT_POLL_MS; once it is seen empty (ESRCH) the watcher ends and never signals that number again.
 */
function watch(pgid,stopGrace,cutGrace){
 let gone=false,termAt=null,grace=stopGrace,done=false;
 const alive=()=>{if(gone)return false;try{process.kill(-pgid,0);return true;}catch(error){if(error.code==='EPERM')return true;gone=true;return false;}};
 const signal=name=>{if(alive())try{process.kill(-pgid,name);}catch(error){if(error.code==='ESRCH')gone=true;}};
 // Linux: a group of zombies only is ended (liveMembers), but its number is still held, so `gone` stays false.
 const live=()=>alive()&&!(process.platform==='linux'&&liveMembers(pgid)===false);
 const waitLive=(ms,next)=>{const until=Date.now()+ms;const check=()=>{if(!live()||Date.now()>=until)return next();setTimeout(check,POLL_MS);};check();};
 const poll=setInterval(()=>{if(!alive())process.exit(0);},PARENT_POLL_MS);
 const stop=()=>{
  if(done)return;done=true;clearInterval(poll);
  if(!alive())return process.exit(0);
  if(termAt===null){termAt=Date.now();signal('SIGTERM');}
  waitLive(Math.max(0,termAt+grace-Date.now()),()=>{if(!live())return process.exit(0);signal('SIGKILL');waitLive(KILL_WAIT_MS,()=>process.exit(0));});
 };
 process.stdin.on('data',chunk=>{const text=String(chunk);if(text.includes('d'))process.exit(0);if(termAt===null&&/[sc]/.test(text)){termAt=Date.now();grace=/s/.test(text)&&!/c/.test(text)?stopGrace:cutGrace;}});
 process.stdin.on('end',stop);process.stdin.on('error',stop);process.stdin.on('close',stop);
}

if(process.argv[1]===SELF){
 if(process.argv[2]==='--watch'){
  const [pgid,stopGrace,cutGrace]=process.argv.slice(3,6).map(Number),ms=v=>Number.isInteger(v)&&v>=0&&v<=STOP_GRACE_MAX_MS;
  // Only a number that can name the test's own group (as the helper's): never 0, 1 or a negative value.
  if(Number.isSafeInteger(pgid)&&pgid>1&&ms(stopGrace)&&ms(cutGrace))watch(pgid,stopGrace,cutGrace);
 }else main();
}
