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
 * own group, so a Ctrl-C reaches it and it kills the test's group before it ends.
 * A descendant that leaves the group (setsid, a detached child) is outside this cleanup.
 * Windows has no process groups here: spawnSync runs the command directly, as before.
 */
import fs from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout,clearTimeout} from 'node:timers';

/** How long the group has after SIGTERM, before SIGKILL. */
export const TERM_GRACE_MS=10000;
// After SIGKILL the group is waited on for at most this long; the members are then being reaped.
const KILL_WAIT_MS=5000,POLL_MS=50;
const SELF=fileURLToPath(import.meta.url);

/**
 * spawnSync(command, [args], options) with the command leading its own process group (off Windows). Options used:
 * cwd, env, stdio (each of the three 'ignore', 'inherit' or a file descriptor), shell, timeout, and graceMs (the time
 * between SIGTERM and SIGKILL at the limit; TERM_GRACE_MS by default).
 */
export function groupSpawnSync(command,args,options){
 if(!Array.isArray(args)){options=args;args=[];}
 const {graceMs=TERM_GRACE_MS,...o}=options??{};
 if(process.platform==='win32')return spawnSync(command,args,o);
 const stdio=o.stdio??['ignore','ignore','ignore'],passed=[];
 // The descriptors the command writes to are handed to the helper as its 3, 4, …, and from it to the command.
 const slots=[0,1,2].map(i=>{const s=Array.isArray(stdio)?stdio[i]:stdio;if(typeof s==='number'||s==='inherit'){passed.push(s==='inherit'?i:s);return 2+passed.length;}return 'ignore';});
 const timeout=Number.isFinite(o.timeout)&&o.timeout>0?o.timeout:null;
 const r=spawnSync(process.execPath,[SELF],{cwd:o.cwd,env:o.env,input:JSON.stringify({command,args,shell:Boolean(o.shell),timeout,graceMs,slots}),
  stdio:['pipe','pipe','pipe',...passed],encoding:'utf8',maxBuffer:1024*1024,
  // A last bound only: the helper itself ends the group at the limit and after the grace period.
  ...(timeout&&{timeout:timeout+graceMs+KILL_WAIT_MS+30000})});
 if(r.error)return {status:null,signal:r.signal??null,error:r.error};
 let out;try{out=JSON.parse(r.stdout);}catch{out=null;}
 if(!out||typeof out!=='object')return {status:null,signal:r.signal??null,error:Object.assign(Error(`test process group runner ended without a result (exit ${r.status??r.signal}): ${String(r.stderr).trim().slice(0,300)}`),{code:'ASC_TEST_GROUP'})};
 return {pid:out.pid,status:out.status,signal:out.signal,...(out.error&&{error:Object.assign(Error(out.error.message),{code:out.error.code})})};
}

/** The helper: reads its order on stdin, writes one JSON result to stdout. */
function main(){
 const {command,args,shell,timeout,graceMs,slots}=JSON.parse(fs.readFileSync(0,'utf8'));
 const report=result=>fs.writeSync(1,JSON.stringify(result));
 let child;
 try{child=spawn(command,args,{shell,stdio:slots,detached:true});}
 catch(error){report({status:null,signal:null,error:{code:error.code,message:error.message}});return;}
 // A group number must name the child's own group: never 0, 1 or a negative value, which would reach other processes.
 const pgid=Number.isSafeInteger(child.pid)&&child.pid>1?child.pid:null;
 let exit=null,timedOut=false,finished=false;const timers=new Set();
 const later=(ms,fn)=>{const t=setTimeout(()=>{timers.delete(t);fn();},ms);timers.add(t);};
 const signalGroup=signal=>{if(pgid)try{process.kill(-pgid,signal);}catch{/* already empty */}};
 // EPERM is seen for a moment while members are reaped (measured on macOS, src/host-process.mjs); it never means empty.
 const groupAlive=()=>{if(!pgid)return false;try{process.kill(-pgid,0);return true;}catch(error){return error.code==='EPERM';}};
 const onSignal=signal=>{signalGroup('SIGKILL');process.exit(signal==='SIGINT'?130:signal==='SIGHUP'?129:143);};
 for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.on(name,onSignal);
 const finish=extra=>{
  if(finished)return;finished=true;for(const t of timers)clearTimeout(t);
  for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.off(name,onSignal);
  report({pid:child.pid,status:exit?.code??null,signal:exit?.signal??null,...extra});
 };
 // Calls done() once the group is empty, or after `ms` (the members are then left to the caller's next step).
 const waitGone=(ms,done)=>{const until=Date.now()+ms;const check=()=>{if(!groupAlive()||Date.now()>=until)return done();later(POLL_MS,check);};check();};
 const timedOutError={code:'ETIMEDOUT',message:`spawn ${shell?'/bin/sh':command} ETIMEDOUT`};
 const cut=()=>{
  timedOut=true;signalGroup('SIGTERM');
  // The runner prints the files it was running after SIGTERM; the leader (a shell) may end before it, so wait on the group.
  waitGone(graceMs,()=>{if(!groupAlive())return finish({error:timedOutError});signalGroup('SIGKILL');waitGone(KILL_WAIT_MS,()=>finish({error:timedOutError}));});
 };
 if(timeout)later(timeout,cut);
 child.on('error',error=>{if(!finished&&!timedOut&&exit===null)finish({error:{code:error.code,message:error.message}});});
 child.on('exit',(code,signal)=>{
  exit={code,signal};if(timedOut)return;
  // A command that ended within the limit can leave members behind: they do not outlive it.
  for(const t of timers)clearTimeout(t);timers.clear();
  if(!groupAlive())return finish({});
  signalGroup('SIGKILL');waitGone(KILL_WAIT_MS,()=>finish({}));
 });
}

if(process.argv[1]===SELF)main();
