/**
 * The machine-wide slot a test run of ASC takes before it starts (review-run, local-check, host-session's re-check gate).
 *
 * Each run sizes its own parallelism as if it had the machine to itself (node --test: one worker per CPU but one). With
 * several agents running the whole suite at once, the machine then switches between far more processes than it has CPUs,
 * and every run takes several times as long (load 800 on 8 CPUs, 40 minutes a run). A run here first takes one of a fixed
 * number of slots; the others wait, in the order they came, and say why and how many are ahead of them.
 *
 * The slots are files in a directory of the machine's user (under the temp directory, named with the uid; mode 0700):
 * - queue/<time>-<pid>-<random>.json: a run waiting, oldest first.
 * - held/<token>.json: a run holding a slot.
 * Each file names its process by pid and start time (the start, so a later process with the same pid is not taken for
 * it): a file whose process has ended is removed by the next run that reads it, so a run that dies (SIGKILL, a crash)
 * leaves no slot taken. A process whose start cannot be read (a probe that timed out) counts as alive while its pid is.
 * Taking a slot (count the live holders, check the queue, write the held file) happens under a short lock (a file made
 * with the exclusive flag, slotLock), so two runs do not both take the last slot.
 *
 * A run started inside a slot (a test of the run, ASC_TEST_SLOT_HELD set) or inside a node:test test file
 * (NODE_TEST_CONTEXT set: ASC's own tests call review-run) takes no slot of its own: it would wait on the slot its own
 * run holds.
 *
 * Settings (environment, a property of the machine and not of a project):
 * - ASC_TEST_SLOTS: how many runs test at once (an integer 1..256; 0 turns the slots off). By default a quarter of the
 *   CPUs, at least 1; none in a CI job (CI set), whose machine runs that job only.
 * - ASC_TEST_SLOT_WAIT_MS: the longest wait for a slot (milliseconds, 1000..86400000; default two hours). Past it the
 *   run stops with the reason, and no test has run.
 * - ASC_TEST_SLOT_DIR: another directory for the slots (all runs of the machine must name the same one).
 * The test command gets ASC_TEST_CONCURRENCY: the CPUs but one, divided by the runs testing at that moment (at least 1).
 * A runner that cannot read it from the environment (node --test refuses --test-concurrency in NODE_OPTIONS) can be
 * given it in the project's test script.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout} from 'node:timers';
import {endedState,readStat,runningStart} from './proc-stat.mjs';

export const HELD_ENV='ASC_TEST_SLOT_HELD',SLOTS_ENV='ASC_TEST_SLOTS',WAIT_ENV='ASC_TEST_SLOT_WAIT_MS',DIR_ENV='ASC_TEST_SLOT_DIR',CONCURRENCY_ENV='ASC_TEST_CONCURRENCY';
export const DEFAULT_WAIT_MS=2*60*60*1000,MAX_SLOTS=256;
const POLL_MS=1000,REPORT_EVERY_MS=60*1000,IDENTITY_TTL_MS=30*1000,LOCK_STALE_MS=60*1000,PROBE_TIMEOUT_MS=15000;

const cpuCount=()=>typeof os.availableParallelism==='function'?os.availableParallelism():os.cpus().length;
/** The default number of slots: a quarter of the CPUs, at least 1 (each run already uses about all of them). */
export const defaultSlots=(cpus=cpuCount())=>Math.max(1,Math.floor(cpus/4));
/** The parallelism a run gets while `active` runs (itself included) test: the CPUs but one, shared, at least 1. */
export const concurrencyFor=(active,cpus=cpuCount())=>Math.max(1,Math.floor((cpus-1)/Math.max(1,active)));

const settingError=message=>Object.assign(Error(message),{code:'ASC_TEST_SLOT_SETTING'});
/** {slots, waitMs} from the environment; throws ASC_TEST_SLOT_SETTING on a value that is set and not valid. */
export function slotSettings(env=process.env,cpus=cpuCount()){
 const read=(name,min,max,fallback)=>{
  const raw=env[name];if(raw===undefined||raw==='')return fallback;
  if(!/^\d+$/.test(String(raw).trim())||Number(raw)<min||Number(raw)>max)throw settingError(`環境変数${name}の値（${String(raw).slice(0,40)}）を読めない。${min}〜${max}の整数にするか、消して既定（${fallback}）にする。`);
  return Number(raw);
 };
 // A CI job (CI set, as GitHub Actions and most CI services do) has its machine to itself: no slots unless set.
 const ci=typeof env.CI==='string'&&env.CI!==''&&!/^(?:0|false)$/i.test(env.CI);
 return {slots:read(SLOTS_ENV,0,MAX_SLOTS,ci?0:defaultSlots(cpus)),waitMs:read(WAIT_ENV,1000,24*60*60*1000,DEFAULT_WAIT_MS)};
}

/** The slot directory of this machine's user, made (0700) if missing and checked to be the user's own directory. */
export function slotDirectory(env=process.env){
 const user=typeof process.getuid==='function'?String(process.getuid()):String(os.userInfo().username).replace(/[^\w.-]/g,'_');
 const dir=env[DIR_ENV]?path.resolve(env[DIR_ENV]):path.join(fs.realpathSync(os.tmpdir()),`asc-test-slots-${user}`);
 try{fs.mkdirSync(dir,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
 const st=fs.lstatSync(dir);
 // Another user's (or a link's) directory on a shared /tmp would let them hold or free our slots.
 if(!st.isDirectory()||typeof process.getuid==='function'&&(st.uid!==process.getuid()||(st.mode&0o077)!==0))
  throw settingError(`試験の枠のdirectory（${dir}）が、この利用者だけのdirectoryでない（linkか、他の利用者のもの、または他の利用者が書ける）。消すか、${DIR_ENV}に自分だけのdirectoryを指定する。`);
 for(const sub of ['queue','held'])try{fs.mkdirSync(path.join(dir,sub),{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
 return dir;
}

/**
 * The start time of the process pid as the system shows it (a string to compare, never to compute with), or null when
 * it cannot be read: Linux /proc (clock ticks since boot), macOS ps (to the second; in UTC and the C locale, so runs with
 * another TZ or language read the same text), Windows PowerShell (file time, UTC).
 */
export function processIdentity(pid,platform=process.platform){
 if(!Number.isSafeInteger(pid)||pid<1)return null;
 if(platform==='linux')return runningStart(pid);
 const run=(cmd,args)=>{const p=spawnSync(cmd,args,{encoding:'utf8',timeout:PROBE_TIMEOUT_MS,env:{...process.env,LC_ALL:'C',LANG:'C',TZ:'UTC'},windowsHide:true});return p.status===0?p.stdout.trim()||null:null;};
 if(platform==='win32')return run('powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc()`]);
 return run('ps',['-o','lstart=','-p',String(pid)]);
}

/**
 * Whether pid is running: false when it is not there, and on Linux when it has ended and is not yet reaped (a zombie,
 * Z or X: kill(pid,0) still answers for it); on EPERM true (it is there).
 */
function pidAlive(pid){
 if(!Number.isSafeInteger(pid)||pid<1)return false;
 try{process.kill(pid,0);}catch(error){return error.code==='EPERM';}
 if(process.platform==='linux'){const st=readStat(`/proc/${pid}/stat`);if(st&&endedState(st.state))return false;}
 return true;
}

/**
 * The short lock of a slot directory (a file made with the exclusive flag), under which a run counts the holders and
 * takes a slot. tryLock(): true when taken. A lock whose owner ended (or, with no readable owner, one older than
 * LOCK_STALE_MS) is broken and false returned (the next attempt takes it). unlock(): removes the lock only while it is this run's own (its token).
 * Breaking and unlocking move the file aside first and read what they moved: a lock that is not the one judged (another
 * run took a new one in between) is put back with a hard link, which never replaces a lock that is there. What is left
 * is a lock taken, put aside and replaced between two file operations of another run, while its owner had died holding
 * it: then one slot too many can be taken once.
 */
export function slotLock(dir,{pid=process.pid,start=null,now=Date.now,identity=processIdentity}={}){
 const file=path.join(dir,'lock.json');let token=null;
 // Moves the lock aside if its token is `expected` (null: a lock with no readable token); true when it was removed.
 const removeIf=expected=>{
  const moved=`${file}.${randomUUID()}`;
  try{fs.renameSync(file,moved);}catch{return false;}
  const seen=readJson(moved)?.token??null;
  if(seen!==expected){try{fs.linkSync(moved,file);}catch{/* a newer lock is there: it stays */}remove(moved);return false;}
  remove(moved);return true;
 };
 return {
  tryLock(){
   const mine=randomUUID();
   try{fs.writeFileSync(file,JSON.stringify({pid,start,token:mine}),{flag:'wx',mode:0o600});token=mine;return true;}catch(error){if(error.code!=='EEXIST')throw error;}
   const owner=readJson(file);let age;try{age=now()-fs.statSync(file).mtimeMs;}catch{return false;}
   // A lock whose owner ended is broken; one whose owner runs is never (it may only be paused, and would go on under
   // it). A lock older than LOCK_STALE_MS has its owner's start read too: a pid now of another process (the owner died
   // under the lock and its pid was reused) is an ended owner. A lock without a readable owner (being written, or left
   // by a crash between its creation and its write) is broken after LOCK_STALE_MS.
   const reused=()=>{if(age<LOCK_STALE_MS||typeof owner.start!=='string')return false;const read=identity(owner.pid);return read!==null&&read!==owner.start;};
   if(owner?pidAlive(owner.pid)&&!reused():age<LOCK_STALE_MS)return false;
   removeIf(owner?.token??null);
   return false;
  },
  unlock(){if(token!==null&&readJson(file)?.token===token)removeIf(token);token=null;},
 };
}

const sleepSync=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
const sleepAsync=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const seconds=ms=>`${Math.floor(ms/60000)}分${Math.floor(ms%60000/1000)}秒`;
const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
const listJson=dir=>{try{return fs.readdirSync(dir).filter(n=>n.endsWith('.json')).sort();}catch{return [];}};
const remove=file=>{try{fs.unlinkSync(file);}catch{/* gone already */}};

/**
 * A lease of one slot for the test of this run. hold() (synchronous) or holdAsync() waits for a slot and returns the
 * slot's facts: {skipped, slots, active, waitedMs, ahead, concurrency} (skipped: 'nested', 'node-test' or 'off', and
 * then no wait). env(): the variables the test command gets. release(): frees the slot (also when the process exits).
 * A wait past the limit throws ASC_TEST_SLOT_WAIT, with the reason. Options are for tests: env, dir, cpus, pid, identity,
 * now, sleep, report (where the waiting lines go: stderr by default), pollMs.
 */
export function testSlotLease(options={}){
 const {env=process.env,cpus=cpuCount(),pid=process.pid,identity=processIdentity,now=Date.now,report=line=>process.stderr.write(`${line}\n`),pollMs=POLL_MS,label=''}=options;
 let info=null,heldFile=null,ticket=null,dir=null,ownStart=null;
 const known=new Map();
 // A holder or a waiter is alive while its pid runs and (when both can be read) its start is the recorded one.
 const alive=record=>{
  if(!record||!pidAlive(record.pid))return false;
  if(typeof record.start!=='string')return true;
  // The start is read again after a while: the pid may have ended and been given to another process since.
  let seen=known.get(record.pid);
  if(!seen||now()-seen.at>IDENTITY_TTL_MS){seen={read:identity(record.pid),at:now()};known.set(record.pid,seen);}
  return seen.read===null||seen.read===record.start;
 };
 const live=sub=>listJson(path.join(dir,sub)).filter(name=>{
  const file=path.join(dir,sub,name);
  // A file that is gone counts no more; one that cannot be read (not ENOENT) counts, as its holder may be alive. Only a
  // file read whole that is not JSON is one being written: it counts while new, and is removed once old (a crash between
  // its creation and its write).
  let text;try{text=fs.readFileSync(file,'utf8');}catch(error){return error.code!=='ENOENT';}
  let record=null;try{record=JSON.parse(text);}catch{/* being written */}
  if(record===null||typeof record!=='object'){try{return now()-fs.statSync(file).mtimeMs<LOCK_STALE_MS||(remove(file),false);}catch{return false;}}
  if(alive(record))return true;
  remove(file);return false;
 });
 let lock=null;
 const tryLock=()=>(lock??=slotLock(dir,{pid,start:ownStart,now,identity})).tryLock(),unlock=()=>lock.unlock();
 // Under the lock only the cheap check (the pid runs): no start-time probe, which may take seconds on a loaded machine,
 // so the lock is held for a few file operations. A file whose pid was reused counts as held here: never one slot too many.
 const heldNow=()=>listJson(path.join(dir,'held')).filter(name=>{const r=readJson(path.join(dir,'held',name));return r===null||pidAlive(r.pid);}).length;
 const exitRelease=()=>release();
 function release(){
  if(heldFile){remove(heldFile);heldFile=null;}
  if(ticket){remove(ticket);ticket=null;}
  process.off('exit',exitRelease);
 }
 function start(){
  if(info)return {done:true};
  if(env[HELD_ENV]){info={skipped:'nested',waitedMs:0};return {done:true};}
  if(env.NODE_TEST_CONTEXT){info={skipped:'node-test',waitedMs:0};return {done:true};}
  const settings=slotSettings(env,cpus);
  if(settings.slots===0){info={skipped:'off',waitedMs:0};return {done:true};}
  dir=slotDirectory(env);
  ownStart=identity(pid);
  const record={pid,start:ownStart,label:String(label).slice(0,200),at:new Date(now()).toISOString()};
  const name=`${String(now()).padStart(15,'0')}-${String(process.hrtime.bigint()).padStart(20,'0')}-${pid}-${randomUUID().slice(0,8)}.json`;
  ticket=path.join(dir,'queue',name);
  fs.writeFileSync(ticket,JSON.stringify(record),{flag:'wx',mode:0o600});
  process.on('exit',exitRelease);
  return {done:false,settings,record,name,began:now(),lastReport:null,lastAhead:null,firstAhead:null};
 }
 // One attempt: {done:true} with the slot taken, or {done:false} after the waiting line (when one is due).
 function attempt(s){
  const holders=live('held'),waiting=live('queue');
  const ahead=waiting.indexOf(s.name);
  if(ahead<0){fs.writeFileSync(ticket,JSON.stringify(s.record),{flag:'w',mode:0o600});return {done:false};}
  if(s.firstAhead===null)s.firstAhead=ahead;
  // Past the limit no slot is taken, even one that came free just now: the test does not start late.
  if(now()-s.began<s.settings.waitMs&&ahead<s.settings.slots-holders.length&&tryLock()){
   try{
    // Counted again under the lock: another run may have taken a slot since.
    const count=heldNow();
    if(count<s.settings.slots){
     const file=path.join(dir,'held',`${randomUUID()}.json`);
     fs.writeFileSync(file,JSON.stringify(s.record),{flag:'wx',mode:0o600});
     heldFile=file;remove(ticket);ticket=null;
     const waitedMs=now()-s.began,active=count+1;
     info={skipped:null,slots:s.settings.slots,active,waitedMs,ahead:s.firstAhead,concurrency:concurrencyFor(active,cpus),dir};
     if(s.lastReport!==null)report(`ASC: 試験の枠を取った（${seconds(waitedMs)}待った。同時に流す数${s.settings.slots}、いま${active}本）。`);
     return {done:true};
    }
   }finally{unlock();}
  }
  const waited=now()-s.began;
  if(waited>=s.settings.waitMs){
   release();
   throw Object.assign(Error(`試験の枠を${seconds(waited)}待っても取れなかった（同時に流す数${s.settings.slots}、試験中${holders.length}本、前に${ahead}本。待つ上限${seconds(s.settings.waitMs)}）。試験は実行していない。他の試験が終わってから同じ命令を実行する（上限は${WAIT_ENV}、同時に流す数は${SLOTS_ENV}で変えられる）。`),{code:'ASC_TEST_SLOT_WAIT',waitedMs:waited});
  }
  // A line when the wait starts, when the place or the number testing changes, and once a minute.
  const place=`${ahead}/${holders.length}`;
  if(s.lastReport===null||place!==s.lastAhead||now()-s.lastReport>=REPORT_EVERY_MS){
   // The first line also names the case of a run started by a test of another run that dropped the marker of its slot:
   // it would wait on that run.
   report(`ASC: 試験の枠を待っている（同じ機械で同時に試験を流す数${s.settings.slots}を、${holders.length}本が使っている。前に${ahead}本。待った時間${seconds(waited)}、上限${seconds(s.settings.waitMs)}）。${SLOTS_ENV}で数を変えられる。${s.lastReport===null?`試験の中から起動したASCなら、外側のrunの枠を待っている。試験の環境に${HELD_ENV}を残すか、${SLOTS_ENV}=0を渡す。`:''}`);
   s.lastReport=now();s.lastAhead=place;
  }
  return {done:false};
 }
 const sleep=options.sleep;
 return {
  hold(){const s=start();if(s.done)return info;for(;;){try{if(attempt(s).done)return info;}catch(error){release();throw error;}(sleep??sleepSync)(pollMs);}},
  async holdAsync(){const s=start();if(s.done)return info;for(;;){try{if(attempt(s).done)return info;}catch(error){release();throw error;}await (sleep??sleepAsync)(pollMs);}},
  env(){if(!info||info.skipped)return {};return {[HELD_ENV]:heldFile,[CONCURRENCY_ENV]:String(info.concurrency)};},
  get info(){return info;},
  release,
 };
}

/** One line on the slot for a report: how long the run waited and how many tested at once (empty when none was taken). */
export function slotNote(info){
 if(!info||info.skipped)return '';
 return `試験の枠の待ち${seconds(info.waitedMs)}（同時に流す数${info.slots}、試験の開始時に${info.active}本、並列数の目安${info.concurrency}）`;
}
