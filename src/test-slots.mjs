/**
 * The machine-wide slot a test run of ASC can take before it starts (review-run, local-check, host-session's re-check
 * gate). Off unless the user turns it on (ASC_TEST_SLOTS): measured with three real test files at once, the slots made
 * no fewer tests fail and took longer in all, so a machine runs every test at once unless its user limits it.
 *
 * Each run sizes its own parallelism as if it had the machine to itself (node --test: one worker per CPU but one). With
 * several agents running the whole suite at once, the machine switches between far more processes than it has CPUs.
 * With the slots on, a run first takes one of a fixed number of slots; the others wait, say why and how many others wait,
 * and take a slot when one comes free. Which waiting run takes it is not decided (no queue): the first to find it free.
 *
 * The slots are in a directory of the machine's user (under the temp directory, named with the uid; mode 0700):
 * - slot-<n>/<token>.json (n = 1..ASC_TEST_SLOTS): the slot n, held by the run whose record (pid, start, token) it holds.
 *   A run takes it by renaming a directory it prepared (pending-<pid>-<token>/, its record already written whole) onto
 *   slot-<n>. The system does that rename at once and only while slot-<n> is missing or empty, so of the runs that try at
 *   once one takes the slot, and no run ever reads a record half written. No other lock is taken.
 * - waiting/<pid>-<token>.json: a run waiting; read only to say how many others wait (it decides nothing).
 * A record names its process by pid and start time (the start, so a later process with the same pid is not taken for
 * it). A run that finds the holder of a slot ended (SIGKILL, a crash) removes that holder's record, by the holder's own
 * token, then the slot directory if it is empty: what it removes can only be the ended holder's record, never that of a
 * run that took the slot since (another name), and a slot directory that is not empty stays. A process whose start
 * cannot be read (a probe that timed out) counts as alive while its pid is; a record that cannot be read (a permission
 * or I/O error, or not a record) counts as held and is never removed.
 *
 * A run started inside a slot (a test of the run, ASC_TEST_SLOT_HELD set) or inside a node:test test file
 * (NODE_TEST_CONTEXT set: ASC's own tests call review-run) takes no slot of its own: it would wait on the slot its own
 * run holds.
 *
 * Settings (environment, a property of the machine and not of a project):
 * - ASC_TEST_SLOTS: how many runs test at once (an integer 0..256; 0, the default, turns the slots off). All runs of the
 *   machine must use the same number.
 * - ASC_TEST_SLOT_WAIT_MS: the longest wait for a slot (milliseconds, 1000..86400000; default two hours). Past it the
 *   run stops with the reason, and no test has run.
 * - ASC_TEST_SLOT_DIR: another directory for the slots (all runs of the machine must name the same one).
 * A slot limits how many runs test at once, not how many workers each run starts: the runner keeps its own default.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout} from 'node:timers';
import {endedState,readStat,runningStart} from './proc-stat.mjs';

export const HELD_ENV='ASC_TEST_SLOT_HELD',SLOTS_ENV='ASC_TEST_SLOTS',WAIT_ENV='ASC_TEST_SLOT_WAIT_MS',DIR_ENV='ASC_TEST_SLOT_DIR';
export const DEFAULT_WAIT_MS=2*60*60*1000,MAX_SLOTS=256;
const POLL_MS=1000,REPORT_EVERY_MS=60*1000,IDENTITY_TTL_MS=30*1000,PROBE_TIMEOUT_MS=15000;

const settingError=message=>Object.assign(Error(message),{code:'ASC_TEST_SLOT_SETTING'});
// A slot directory that cannot be made, read or written stops the run as a setting does (the test has not started).
const ioError=(dir,error)=>settingError(`試験の枠のdirectory（${dir}）を作れないか、書けない（${error?.code??'error'}）。親のdirectoryがあり、この利用者が読み書きできるようにするか、${DIR_ENV}に別のdirectoryを指定する。`);
/** {slots, waitMs} from the environment; throws ASC_TEST_SLOT_SETTING on a value that is set and not valid. */
export function slotSettings(env=process.env){
 const read=(name,min,max,fallback)=>{
  const raw=env[name];if(raw===undefined||raw==='')return fallback;
  if(!/^\d+$/.test(String(raw).trim())||Number(raw)<min||Number(raw)>max)throw settingError(`環境変数${name}の値（${String(raw).slice(0,40)}）を読めない。${min}〜${max}の整数にするか、消して既定（${fallback}）にする。`);
  return Number(raw);
 };
 return {slots:read(SLOTS_ENV,0,MAX_SLOTS,0),waitMs:read(WAIT_ENV,1000,24*60*60*1000,DEFAULT_WAIT_MS)};
}

/** The slot directory of this machine's user, made (0700) if missing and checked to be the user's own directory. */
export function slotDirectory(env=process.env){
 const user=typeof process.getuid==='function'?String(process.getuid()):String(os.userInfo().username).replace(/[^\w.-]/g,'_');
 const dir=env[DIR_ENV]?path.resolve(env[DIR_ENV]):path.join(fs.realpathSync(os.tmpdir()),`asc-test-slots-${user}`);
 try{fs.mkdirSync(dir,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw ioError(dir,error);}
 let st;try{st=fs.lstatSync(dir);}catch(error){throw ioError(dir,error);}
 // Another user's (or a link's) directory on a shared /tmp would let them hold or free our slots.
 if(!st.isDirectory()||typeof process.getuid==='function'&&(st.uid!==process.getuid()||(st.mode&0o077)!==0))
  throw settingError(`試験の枠のdirectory（${dir}）が、この利用者だけのdirectoryでない（linkか、他の利用者のもの、または他の利用者が書ける）。消すか、${DIR_ENV}に自分だけのdirectoryを指定する。`);
 try{fs.mkdirSync(path.join(dir,'waiting'),{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw ioError(dir,error);}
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
 * The state of every process as one ps shows it (macOS: pid -> stat, zombies included), or null when ps gave no answer.
 * One call for all the records of a scan, not one per record: a poll each second on a loaded machine starts one process.
 */
function psStates(){
 const p=spawnSync('ps',['-ax','-o','pid=,stat='],{encoding:'utf8',timeout:PROBE_TIMEOUT_MS,maxBuffer:64*1024*1024,env:{...process.env,LC_ALL:'C',LANG:'C'}});
 if(p.status!==0)return null;
 const states=new Map();
 for(const line of p.stdout.split('\n')){const m=/^\s*(\d+)\s+(\S+)/.exec(line);if(m)states.set(Number(m[1]),m[2]);}
 return states;
}

/**
 * Whether pid is running: false when it is not there, and when it has ended and is not yet reaped (a zombie: kill(pid,0)
 * still answers for it; Linux reads Z or X from /proc, elsewhere Z from stateOf, the state ps showed); on EPERM true (it
 * is there). A state that cannot be read counts as running.
 */
function pidAlive(pid,stateOf){
 if(!Number.isSafeInteger(pid)||pid<1)return false;
 try{process.kill(pid,0);}catch(error){return error.code==='EPERM';}
 if(process.platform==='linux'){const st=readStat(`/proc/${pid}/stat`);if(st&&endedState(st.state))return false;}
 return !/^Z/.test(stateOf(pid)??'');
}

const sleepSync=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
const sleepAsync=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const seconds=ms=>`${Math.floor(ms/60000)}分${Math.floor(ms%60000/1000)}秒`;
const remove=file=>{try{fs.unlinkSync(file);}catch{/* gone already */}};
const removeDir=dir=>{try{fs.rmdirSync(dir);}catch{/* not empty (taken since) or gone */}};
// A directory that cannot be read stops the run (ASC_TEST_SLOT_SETTING): read as empty, its slots would look free (one
// slot too many) or its waiting runs none. A directory that is gone has no entries.
const entries=dir=>{try{return fs.readdirSync(dir).sort();}catch(error){if(error.code==='ENOENT')return [];throw settingError(`試験の枠のdirectory（${dir}）を読めない（${error.code}）。この利用者が読み書きできるようにするか、消して作り直させる。`);}};
/** A record file: null when it is gone; {record} when read; {unknown} when it is there and cannot be read as a record. */
function readRecord(file){
 let text;try{text=fs.readFileSync(file,'utf8');}catch(error){return error.code==='ENOENT'?null:{unknown:error.code??'error'};}
 let record=null;try{record=JSON.parse(text);}catch{/* not a record */}
 return record&&typeof record==='object'&&Number.isSafeInteger(record.pid)?{record}:{unknown:'not a record'};
}
// The rename onto a slot that is held fails with these (Windows: a slot directory that is there, even empty).
const TAKEN=new Set(['ENOTEMPTY','EEXIST',...(process.platform==='win32'?['EPERM','EACCES','EBUSY']:[])]);

/**
 * A lease of one slot for the test of this run. hold() (synchronous) or holdAsync() waits for a slot and returns the
 * slot's facts: {skipped, slots, active, waitedMs, waiting} (skipped: 'nested', 'node-test' or 'off', and then no wait;
 * waiting: how many other runs waited when this one began). env(): the variables the test command gets. release():
 * frees the slot (also when the process exits). A wait past the limit throws ASC_TEST_SLOT_WAIT, with the reason.
 * Options are for tests: env, pid, identity, now, sleep, report (where the waiting lines go: stderr by default), pollMs,
 * states (the states of the processes, read once per attempt: a Map pid -> state, or null when they cannot be read).
 */
export function testSlotLease(options={}){
 const {env=process.env,pid=process.pid,identity=processIdentity,now=Date.now,report=line=>process.stderr.write(`${line}\n`),pollMs=POLL_MS,label='',states=process.platform==='darwin'?psStates:()=>null}=options;
 let info=null,dir=null,heldFile=null,heldDir=null,pending=null,marker=null;
 const known=new Map();
 // The states are read at most once per attempt, and only when a record's pid is there (none are read for no record).
 let snapshot;
 const stateOf=p=>{if(snapshot===undefined)snapshot=states();return snapshot?.get(p)??null;};
 // A holder or a waiter is alive while its pid runs and (when both can be read) its start is the recorded one.
 const alive=record=>{
  if(!pidAlive(record.pid,stateOf))return false;
  if(typeof record.start!=='string')return true;
  // The start is read again after a while: the pid may have ended and been given to another process since.
  let seen=known.get(record.pid);
  if(!seen||now()-seen.at>IDENTITY_TTL_MS){seen={read:identity(record.pid),at:now()};known.set(record.pid,seen);}
  return seen.read===null||seen.read===record.start;
 };
 const slotPath=n=>path.join(dir,`slot-${n}`);
 // The slots 1..slots: how many are held, and which look free. The record of an ended holder is removed by its own name
 // (its token), and the slot directory once it is empty; a slot taken since keeps its new record (another name).
 function scan(slots){
  let held=0;const free=[];
  for(let n=1;n<=slots;n++){
   const slot=slotPath(n);let live=false;
   for(const name of entries(slot)){
    const r=readRecord(path.join(slot,name));
    if(r===null)continue;
    if(r.unknown||alive(r.record)){live=true;continue;}
    remove(path.join(slot,name));
   }
   if(live)held++;else{removeDir(slot);free.push(n);}
  }
  return {held,free};
 }
 // The runs waiting besides this one (their markers; an ended one's marker, of its own unique name, is removed). The
 // directories prepared by runs that ended before they took a slot are removed too (also of unique names).
 function waitingOthers(){
  let count=0;
  for(const name of entries(path.join(dir,'waiting'))){
   const file=path.join(dir,'waiting',name);if(file===marker)continue;
   const r=readRecord(file);if(r===null)continue;
   if(r.unknown||alive(r.record))count++;else remove(file);
  }
  for(const name of entries(dir)){
   if(!name.startsWith('pending-')||path.join(dir,name)===pending)continue;
   const inside=path.join(dir,name),records=entries(inside);
   // Empty: a run that ended between making it and writing its record (its pid, from the name, no longer runs).
   const r=records.length===1?readRecord(path.join(inside,records[0])):null;
   if(r?.record?!alive(r.record):records.length===0&&!pidAlive(Number(name.split('-')[1]),stateOf))fs.rmSync(inside,{recursive:true,force:true});
  }
  return count;
 }
 const exitRelease=()=>release();
 function release(){
  // The own record by its own name, then the slot directory if it is empty (a run may have taken it in between: it stays).
  if(heldFile){remove(heldFile);removeDir(heldDir);heldFile=null;heldDir=null;}
  if(pending){fs.rmSync(pending,{recursive:true,force:true});pending=null;}
  if(marker){remove(marker);marker=null;}
  process.off('exit',exitRelease);
 }
 function start(){
  if(info)return {done:true};
  if(env[HELD_ENV]){info={skipped:'nested',waitedMs:0};return {done:true};}
  if(env.NODE_TEST_CONTEXT){info={skipped:'node-test',waitedMs:0};return {done:true};}
  const settings=slotSettings(env);
  if(settings.slots===0){info={skipped:'off',waitedMs:0};return {done:true};}
  dir=slotDirectory(env);
  const token=randomUUID(),record={pid,start:identity(pid),token,label:String(label).slice(0,200),at:new Date(now()).toISOString()},bytes=JSON.stringify(record);
  process.on('exit',exitRelease);
  // The record is written whole before it can be seen in a slot (the directory is renamed there with it).
  // What it made before a failure (no space, no permission) is removed: the run stops and leaves nothing.
  try{
   pending=path.join(dir,`pending-${pid}-${token}`);
   fs.mkdirSync(pending,{mode:0o700});fs.writeFileSync(path.join(pending,`${token}.json`),bytes,{flag:'wx',mode:0o600});
   marker=path.join(dir,'waiting',`${pid}-${token}.json`);
   fs.writeFileSync(marker,bytes,{flag:'wx',mode:0o600});
  }catch(error){
   try{release();}catch{/* the stop names the first error */}
   throw ioError(dir,error);
  }
  return {done:false,settings,token,began:now(),lastReport:null,lastPlace:null,firstWaiting:null};
 }
 // One attempt: {done:true} with the slot taken, or {done:false} after the waiting line (when one is due).
 function attempt(s){
  snapshot=undefined;
  const {held,free}=scan(s.settings.slots),waiting=waitingOthers();
  if(s.firstWaiting===null)s.firstWaiting=waiting;
  for(const n of free){
   // Past the limit no slot is taken, even one that came free just now: the test does not start late.
   if(now()-s.began>=s.settings.waitMs)break;
   try{fs.renameSync(pending,slotPath(n));}catch(error){if(TAKEN.has(error.code))continue;throw ioError(dir,error);}
   heldDir=slotPath(n);heldFile=path.join(heldDir,`${s.token}.json`);pending=null;remove(marker);marker=null;
   const waitedMs=now()-s.began,active=held+1;
   info={skipped:null,slots:s.settings.slots,active,waitedMs,waiting:s.firstWaiting,dir};
   if(s.lastReport!==null)report(`ASC: 試験の枠を取った（${seconds(waitedMs)}待った。同時に流す数${s.settings.slots}、いま${active}本）。`);
   return {done:true};
  }
  const waited=now()-s.began;
  if(waited>=s.settings.waitMs){
   release();
   throw Object.assign(Error(`試験の枠を${seconds(waited)}待っても取れなかった（同時に流す数${s.settings.slots}、試験中${held}本、ほかに待っているrun${waiting}本。待つ上限${seconds(s.settings.waitMs)}）。試験は実行していない。他の試験が終わってから同じ命令を実行する（上限は${WAIT_ENV}、同時に流す数は${SLOTS_ENV}で変えられる）。`),{code:'ASC_TEST_SLOT_WAIT',waitedMs:waited});
  }
  // A line when the wait starts, when the number waiting or testing changes, and once a minute.
  const place=`${waiting}/${held}`;
  if(s.lastReport===null||place!==s.lastPlace||now()-s.lastReport>=REPORT_EVERY_MS){
   // The first line also names the case of a run started by a test of another run that dropped the marker of its slot:
   // it would wait on that run.
   report(`ASC: 試験の枠を待っている（同じ機械で同時に試験を流す数${s.settings.slots}を、${held}本が使っている。ほかに待っているrun${waiting}本。空いた枠は先に見つけたrunが取る（順番は決めない）。待った時間${seconds(waited)}、上限${seconds(s.settings.waitMs)}）。${SLOTS_ENV}で数を変えられる。${s.lastReport===null?`試験の中から起動したASCなら、外側のrunの枠を待っている。試験の環境に${HELD_ENV}を残すか、${SLOTS_ENV}=0を渡す。`:''}`);
   s.lastReport=now();s.lastPlace=place;
  }
  return {done:false};
 }
 const sleep=options.sleep;
 return {
  hold(){const s=start();if(s.done)return info;for(;;){try{if(attempt(s).done)return info;}catch(error){release();throw error;}(sleep??sleepSync)(pollMs);}},
  async holdAsync(){const s=start();if(s.done)return info;for(;;){try{if(attempt(s).done)return info;}catch(error){release();throw error;}await (sleep??sleepAsync)(pollMs);}},
  env(){if(!info||info.skipped)return {};return {[HELD_ENV]:heldFile};},
  get info(){return info;},
  release,
 };
}

/** One line on the slot for a report: how long the run waited and how many tested at once (empty when none was taken). */
export function slotNote(info){
 if(!info||info.skipped)return '';
 return `試験の枠の待ち${seconds(info.waitedMs)}（同時に流す数${info.slots}、試験の開始時に${info.active}本）`;
}
