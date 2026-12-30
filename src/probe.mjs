/** Machine check that a review finding is resolved, with the project's own tests (shadow: recorded, never a verdict).
 * `probe pre` runs one new, uncommitted test at the unfixed HEAD and records that it fails on an assertion (not an error),
 * with the hash of the test's patch and the environment. `probe post` runs every recorded test at the fixed HEAD and checks
 * that the committed test file is the file pre ran (or a later recorded pre's file that appends to it). Only the project's declared testCommand runs
 * (.agent-skill-chain/light-path.json at HEAD, or the package.json script it names); probe adds only selection and reporter
 * options. Supported: node:test (TAP), jest and vitest (JSON), pytest (JUnit XML). Anything else, or a result that is not
 * one of pass / assertion failure (pre), goes to the AI re-check: probe never closes it.
 * Threat model: careless shortcuts, not a parent that rewrites the evidence (it can write every file here). */
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as later,clearTimeout} from 'node:timers';
import {fileURLToPath} from 'node:url';
import {localConfig,hasTestCommand} from './risk-check.mjs';
// The guards' judgement of a command probe starts (the same as a Bash command of the Host).
import {startedCommandDecision} from './edit-context.mjs';
import {GIT_NULL_DEVICE,gitPathOutput} from './source-limits.mjs';

export const CLOSURES_FILE='closures.json';
const SCHEMA='asc-probe-closures/v1',RUNS=2,DEFAULT_TIMEOUT_MS=120000,MAX_PATCH=64*1024;
const sha256=v=>createHash('sha256').update(v).digest('hex');
const AI='ai-recheck';

function git(cwd,args){
 const p=spawnSync('git',args,{cwd,maxBuffer:64*1024*1024});
 if(p.error||p.status!==0)return {ok:false,out:'',err:String(p.stderr??p.error?.message??'').trim()};
 return {ok:true,out:p.stdout.toString('utf8')};
}
function must(cwd,args){const r=git(cwd,args);if(!r.ok)throw Error(`git ${args[0]} failed: ${r.err.slice(0,300)}`);return r.out;}

/** The declared test command at a commit: {argv, source, configSha256} or {reason} (not declared, or not usable). */
export function declaredCommand(worktree,commit='HEAD'){
 const cfg=localConfig(worktree,commit);
 if(cfg?.invalid)return {reason:'.agent-skill-chain/light-path.json cannot be read at HEAD'};
 if(!hasTestCommand(cfg))return {reason:'no testCommand is declared (.agent-skill-chain/light-path.json testCommand, an argv array)'};
 const argv=cfg.testCommand;
 const configSha256=sha256(JSON.stringify(argv)),tool=path.basename(argv[0]);
 // npm test / npm run <script> (pnpm, yarn alike): the script's own command, when it is one plain command.
 if(['npm','pnpm','yarn'].includes(tool)){
  const rest=argv.slice(1),name=rest.length===1&&rest[0]==='test'?'test':rest.length===2&&['run','run-script'].includes(rest[0])?rest[1]:null;
  if(!name)return {reason:`the declared testCommand ${JSON.stringify(argv)} is not "${tool} test" or "${tool} run <script>"`};
  const pkg=git(worktree,['show',`${commit}:package.json`]);let script;
  try{script=JSON.parse(pkg.out).scripts?.[name];}catch{script=undefined;}
  if(!pkg.ok||typeof script!=='string')return {reason:`package.json at HEAD has no scripts.${name}`};
  // Plain words only: no quotes, variables, globs the shell would expand differently, or operators.
  const words=script.trim().split(/\s+/);
  if(!/^[\w@%+=:,./*-]+(?: [\w@%+=:,./*-]+)*$/.test(script.trim().replace(/\s+/g,' '))||words[0].includes('='))return {reason:`scripts.${name} is not one plain command (${JSON.stringify(script).slice(0,120)})`};
  return {argv:words,source:`package.json scripts.${name}`,configSha256:sha256(JSON.stringify([argv,script])),binPath:true};
 }
 return {argv,source:'.agent-skill-chain/light-path.json testCommand',configSha256};
}

const NODE_VALUE=new Set(['--import','--require','-r','--loader','--experimental-loader','--test-concurrency','--test-timeout','--test-name-pattern','--test-skip-pattern','--test-reporter','--test-reporter-destination','--conditions','-C','--env-file','--test-shard']);
const escapeRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** The runner of an argv and the argv that runs one test with a machine-readable report, or {reason}. */
export function runnerInvocation(argv,{file,name},report){
 const base=argv.map(a=>path.basename(a).replace(/\.(?:c?js|mjs|cmd|exe)$/,''));
 const leaf=name.split(/ > |::/).at(-1);
 if(/^node$/.test(base[0])&&argv.includes('--test')){
  // Options before the files; the declared files are replaced by the one file (a speed-up: the verdict is read from the report).
  const at=argv.indexOf('--test'),head=argv.slice(0,at+1),tail=[];
  for(let i=at+1;i<argv.length;i++){
   const a=argv[i];
   if(/^--test-reporter(?:-destination)?(?:=|$)/.test(a)){if(!a.includes('='))i++;continue;}
   if(a.startsWith('-')){tail.push(a);if(NODE_VALUE.has(a)&&i+1<argv.length)tail.push(argv[++i]);continue;}
  }
  return {kind:'node:test',argv:[...head,...tail,'--test-reporter=tap',`--test-reporter-destination=${report}`,`--test-name-pattern=${escapeRe(leaf)}`,file]};
 }
 const jest=base.indexOf('jest');
 if(jest>=0)return {kind:'jest',argv:[...argv,'--ci','--watchAll=false','--json',`--outputFile=${report}`,`--testNamePattern=${escapeRe(leaf)}`,'--runTestsByPath',file]};
 const vitest=base.indexOf('vitest');
 if(vitest>=0){
  const next=argv[vitest+1];let v=[...argv];
  if(next===undefined||next.startsWith('-'))v.splice(vitest+1,0,'run');else if(next!=='run')return {reason:`vitest ${next} is not a single run`};
  return {kind:'vitest',argv:[...v,'--reporter=json',`--outputFile=${report}`,`--testNamePattern=${escapeRe(leaf)}`,file]};
 }
 const m=argv.indexOf('-m');
 if(['pytest','py.test'].includes(base[0])||(m>0&&argv[m+1]==='pytest'))return {kind:'pytest',argv:[...argv,'-p','no:cacheprovider',`--junitxml=${report}`,`${file}::${name.split(' > ').join('::')}`]};
 return {reason:`the runner of ${JSON.stringify(argv).slice(0,160)} is not supported (node:test, jest, vitest, pytest)`};
}

// ---- Reports: each parser returns the test cases [{file, names:[...], status, origin}] and file-level failures. ----

const urlPath=v=>{try{return v.startsWith('file:')?fileURLToPath(v):v;}catch{return v;}};
/** The first source location of a stack outside node internals and node_modules: where an assertion was thrown. */
export function stackOrigin(text){
 // node:internal frames carry path-like parts (node:internal/process/task_queues:95:5): drop them first.
 for(const m of String(text).replace(/\bnode:[^\s()]+/g,'').matchAll(/(file:\/\/\/?[^\s()]+?|\/[^\s():]+|[A-Za-z]:[\\/][^\s():]+):\d+(?::\d+)?/g)){
  const p=urlPath(m[1]);
  if(!/[\\/]node_modules[\\/]/.test(p))return p;
 }
 return null;
}

/** node:test TAP. Names nest by 4-space indentation; the YAML block carries failureType, name and code. */
export function parseTap(text){
 const lines=String(text).split('\n'),stack=[],cases=[];
 for(let i=0;i<lines.length;i++){
  const sub=/^( *)# Subtest: (.*)$/.exec(lines[i]);
  if(sub){const level=sub[1].length/4;stack.length=level;stack[level]=sub[2];continue;}
  const t=/^( *)(not ok|ok) \d+ - (.*)$/.exec(lines[i]);if(!t)continue;
  const level=t[1].length/4;let desc=t[3],directive=null;
  const d=/ # (SKIP|TODO)\b.*$/i.exec(desc);if(d){directive=d[1].toUpperCase();desc=desc.slice(0,d.index);}
  desc=desc.replace(/\\#/g,'#').replace(/\\\\/g,'\\');
  const yaml={};
  if(lines[i+1]?.trim()==='---'){
   const indent=' '.repeat(t[1].length+2);let inStack=false;yaml.stack='';
   for(let j=i+2;j<lines.length&&lines[j].trim()!=='...';j++){
    if(inStack&&lines[j].startsWith(indent+'  ')){yaml.stack+=lines[j].trim()+'\n';continue;}
    inStack=lines[j]===`${indent}stack: |-`;
    const kv=/^\s*(failureType|name|code|location|error): (.*)$/.exec(lines[j]);if(kv&&!(kv[1] in yaml))yaml[kv[1]]=kv[2].replace(/^['"]|['"]$/g,'');
   }
  }
  const names=[...stack.slice(0,level),desc];
  const loc=/^(file:\/\/.*?)(?::\d+:\d+)?$/.exec(yaml.location??'');
  let status;
  if(directive)status='skipped';
  else if(t[2]==='ok')status='pass';
  else if(yaml.failureType==='testTimeoutFailure')status='timeout';
  else if(yaml.failureType==='testCodeFailure'&&(yaml.name==='AssertionError'||yaml.code==='ERR_ASSERTION'))status='assertion-failure';
  else if(yaml.failureType==='testCodeFailure'&&yaml.code==='ERR_TEST_FAILURE'&&yaml.error==='test failed'&&!yaml.name)status='file-failure';
  else if(/^(?:testCodeFailure|hookFailure|cancelledByParent|uncaughtException|unhandledRejection)$/.test(yaml.failureType??'')&&/Error$/.test(yaml.name??''))status='error';
  else status='unclassifiable';
  cases.push({file:loc?urlPath(loc[1]):null,names,status,origin:status==='assertion-failure'?stackOrigin(yaml.stack):null});
 }
 return cases;
}

const JEST_STATUS={passed:'pass',pending:'skipped',skipped:'skipped',todo:'skipped',disabled:'skipped',focused:'pass'};
/** jest and vitest --json (the same shape). Assertion: a matcher result, or an AssertionError message. */
export function parseJestJson(text){
 const data=JSON.parse(text),cases=[];
 for(const f of Array.isArray(data?.testResults)?data.testResults:[]){
  const results=Array.isArray(f.assertionResults)?f.assertionResults:[];
  if(f.status==='failed'&&!results.length)cases.push({file:f.name,names:[],status:'file-failure'});
  for(const a of results){
   let status=JEST_STATUS[a.status];
   if(a.status==='failed'){
    const msg=String(a.failureMessages?.[0]??''),details=Array.isArray(a.failureDetails)?a.failureDetails[0]:null;
    if(/Exceeded timeout of \d+ ?ms|^Error: Test timed out in \d+ ?ms/m.test(msg))status='timeout';
    else if(details?.matcherResult||/^AssertionError\b|^assert\.\w+\(received, expected\)/.test(msg))status='assertion-failure';
    else if(/^(?:\w*Error|Error)\b/.test(msg))status='error';
    else status='unclassifiable';
   }
   const origin=status==='assertion-failure'?stackOrigin(String(a.failureMessages?.[0]??'').split('\n').filter(l=>/^\s+at\s/.test(l)).join('\n')):null;
   cases.push({file:f.name,names:[...(a.ancestorTitles??[]),a.title],status:status??'unclassifiable',origin});
  }
 }
 return cases;
}

const unxml=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#10;/g,'\n').replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/&amp;/g,'&');
const attr=(tag,name)=>{const m=new RegExp(`\\s${name}="([^"]*)"`).exec(tag);return m?unxml(m[1]):null;};
/** pytest --junitxml. <error> is an error (setup, collection); a <failure> whose exception is AssertionError is an assertion. */
export function parseJunit(text){
 const cases=[];
 for(const m of String(text).matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)){
  const head=m[1],body=m[2]??'',classname=attr(head,'classname')??'',name=attr(head,'name')??'';
  let status='pass',lastFrame=null;
  if(/<error\b/.test(body))status='error';
  else if(/<skipped\b/.test(body))status='skipped';
  else if(/<failure\b/.test(body)){
   const fm=/<failure\b([^>]*)>([\s\S]*?)<\/failure>|<failure\b([^>]*)\/>/.exec(body),message=attr(fm[1]??fm[3]??'','message')??'',inner=unxml(fm[2]??'');
   lastFrame=/(?:^|\n)([^\n]*?):\d+: (\w+)\s*$/.exec(inner);const last=lastFrame?.[2];
   if(last==='AssertionError'||(!last&&/^(?:assert |AssertionError\b)/.test(message)))status='assertion-failure';
   else if(/^Failed: Timeout\b|\bTimeout\b.*\bexceeded\b/.test(message))status='timeout';
   else if(last&&/(?:Error|Exception|Exit|Interrupt)$/.test(last))status='error';
   else status='unclassifiable';
  }
  // A collection failure is reported as a test named after the module, with an empty classname.
  if(!classname&&status==='error')cases.push({file:null,module:name,names:[],status:'file-failure'});
  else cases.push({file:null,classname,names:[name],status,origin:status==='assertion-failure'?lastFrame?.[1]??null:null});
 }
 return cases;
}

/** The outcome of the selected test in parsed cases: one of the statuses, or not-found / ambiguous. An assertion failure
 * counts only when it was thrown in the test file itself: an assert in the product code (an invariant) or in a helper is
 * not the test's check, so it is unclassifiable (the AI re-check), as is one whose place cannot be read. */
export function selectOutcome(kind,cases,{file,name},worktree){
 const abs=path.resolve(worktree,file),real=p=>{try{return fs.realpathSync(p);}catch{return p;}},target=real(abs);
 let hits,fileFailed;
 if(kind==='pytest'){
  const parts=name.split('::'),module=file.replace(/\.py$/,'').split('/').join('.');
  const cls=[module,...parts.slice(0,-1)].join('.');
  hits=cases.filter(c=>c.status!=='file-failure'&&c.names[0]===parts.at(-1)&&(c.classname===cls||c.classname.endsWith(`.${cls}`)||cls.endsWith(`.${c.classname}`)));
  fileFailed=cases.some(c=>c.status==='file-failure'&&(c.module===module||module.endsWith(`.${c.module}`)||c.module===file||c.module===file.replace(/\.py$/,'')));
  // The selected file did not load: a test of the same name elsewhere is not its result. Suffix matches of more than one
  // class name are other modules' tests (pytest tests/ with a.test_x and b.test_x): ambiguous.
  if(fileFailed)return 'error';
  if(new Set(hits.map(c=>c.classname)).size>1)return 'ambiguous';
 }else{
  const sameFile=c=>c.file&&real(c.file)===target;
  const names=name.split(' > ');
  hits=cases.filter(c=>c.status!=='file-failure'&&(c.file===null?kind==='node:test':sameFile(c))&&(names.length===1?c.names.at(-1)===names[0]:c.names.join(' > ')===name));
  fileFailed=cases.some(c=>c.status==='file-failure'&&(c.file===null||sameFile(c)||c.names.at(-1)===abs||c.names.at(-1)===target));
 }
 const inTest=c=>c.origin!==null&&c.origin!==undefined&&real(path.resolve(worktree,c.origin))===target;
 const statuses=[...new Set(hits.map(c=>c.status==='assertion-failure'&&!inTest(c)?'unclassifiable':c.status))];
 if(statuses.length===1)return statuses[0];
 if(statuses.length>1)return 'ambiguous';
 return fileFailed?'error':'not-found';
}

/** One run in its own process group, killed as a group at the bound. tail: keep the end of the output (the last 8192
 * characters) instead of its start (#2179: host-session's re-check gate names the end of a failed test run).
 * bound(fire,timeoutMs): when the bound is reached; it calls fire then and returns a function that cancels it. The
 * default is the timer; an in-process test passes its own to reach the bound at an event of the run instead of a
 * time the load decides (#2509). Never set from the command line.
 * endWithCaller (POSIX): the run ends with the caller however the caller ends, SIGKILL too (no handler runs then). The
 * group is then led by a small supervisor (SUPERVISOR) that starts the command in its group and kills the group when
 * its stdin, a pipe only the caller holds, closes, also after the command ended while a worker it left is there. The group number, the bound, the output and the result are as
 * without it. host-session's re-check gate sets it: its test slot is freed when the caller is gone, so its test must
 * not go on beside the next one. env: variables added to the run's environment (the test slot's, #2606); the
 * supervisor passes them to the command with the rest. stopGraceMs (endWithCaller only; host-session's re-check gate
 * passes the base's testStopGraceMs): a stop (the caller's SIGINT or SIGTERM, or the caller gone) first sends SIGTERM to
 * the group and gives the command that long to end what it started (a child in a group of its own) before SIGKILL; the
 * caller stopped by a signal waits, bounded, for the group to be empty before it exits, and a second signal sends
 * SIGKILL at once. Without it a stop sends SIGKILL at once, as before. The bound (the time limit) is not changed by it. */
const timerBound=(fire,ms)=>{const timer=later(fire,ms);return ()=>clearTimeout(timer);};
/** The supervisor of an endWithCaller run (exported for its test): reads {argv, env} as one line on stdin, runs argv in
 * its own group with its stdout and stderr, and reports on fd 3, as one JSON object, how argv ended ({code, signal}) or
 * that it could not start ({error}). It does not re-raise the signal: one that Node ignores (SIGPIPE) or handles
 * (SIGUSR1) would not end it. It prints nothing itself. Once it has reported it closes its stdout, stderr and fd 3 and
 * stays: a worker argv left in the group may still hold the output, and the group must still end with the caller then.
 * Its stdin closing (the caller gone, or done) kills its group: itself and the members, never another group, as it is a
 * member. A report it cannot write kills the group at once, so the caller reads no result, never a pass. SIGINT, SIGTERM
 * and SIGHUP do not end it. With stopGraceMs in the order, its stdin closing while the command runs sends SIGTERM to the
 * group first, and SIGKILL once the command has ended or after stopGraceMs. */
export const SUPERVISOR=`'use strict';const {spawn,spawnSync}=require('node:child_process'),fs=require('node:fs');
const end=()=>{try{process.kill(0,'SIGKILL');}catch{}};
// A signal the command sends to its own group does not end the supervisor before it reports (the caller's stop is SIGKILL
// to the group, or its stdin closing; a terminal's Ctrl-C does not reach this group).
for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.on(name,()=>{});
// Once stopping (the caller gone) no one reads the report: a write that fails then does not cut the grace.
const report=r=>{if(stopping)return;try{fs.writeSync(3,JSON.stringify(r));}catch{return end();}for(const fd of [1,2,3])try{fs.closeSync(fd);}catch{}};
const fail=e=>report({error:String(e&&e.message||e)});
let order='',child=null,grace=0,stopping=false;
// The caller gone (stdin closed): with a grace and the command still running, SIGTERM to the group first; SIGKILL once
// no member but this supervisor is left (pgrep; a command that ended before what it started, such as a shell, does not
// cut the grace of the rest) or after the grace. A group pgrep cannot read is waited on for the whole grace.
const others=()=>{const r=spawnSync('pgrep',['-g',String(process.pid)],{encoding:'utf8'});if(r.error||r.status!==0&&r.status!==1)return true;
 return String(r.stdout).split('\\n').map(Number).some(p=>p>0&&p!==process.pid&&p!==r.pid);};
const stop=()=>{if(stopping)return;stopping=true;
 if(!(grace>0&&child&&child.exitCode===null&&child.signalCode===null))return end();
 try{process.kill(0,'SIGTERM');}catch{}
 const until=Date.now()+grace,check=()=>{if(Date.now()>=until||!others())return end();setTimeout(check,100);};setTimeout(check,100);};
// As text: a character split across two reads is joined before it is read.
process.stdin.setEncoding('utf8');
process.stdin.on('data',d=>{if(child)return;order+=d;const i=order.indexOf('\\n');if(i<0)return;
 let argv,env,stopGraceMs;try{({argv,env,stopGraceMs}=JSON.parse(order.slice(0,i)));}catch(e){return fail(e);}
 grace=Number.isInteger(stopGraceMs)&&stopGraceMs>0?stopGraceMs:0;
 // fd 3 of the command is a pipe of its own, read and dropped here: the report's fd 3 (not close-on-exec) would
 // otherwise be inherited by the command and its workers, which could write into the report or hold it open.
 try{child=spawn(argv[0],argv.slice(1),{env,stdio:['ignore','inherit','inherit','pipe']});}catch(e){return fail(e);}
 child.stdio[3].on('error',()=>{});child.stdio[3].resume();
 child.on('error',fail);
 child.on('exit',(code,signal)=>report({code,signal}));
});
for(const name of ['end','close','error'])process.stdin.on(name,stop);`;
export function runOnce(worktree,argv,{binPath,timeoutMs,tail:keepEnd=false,bound=timerBound,endWithCaller=false,env:extraEnv={},stopGraceMs=null}){
 return new Promise(resolve=>{
  const env={...process.env,...extraEnv,CI:'1',NO_COLOR:'1',FORCE_COLOR:'0',PYTHONDONTWRITEBYTECODE:'1'};
  // A run started from inside node --test would otherwise report to that parent, not to the requested reporter.
  delete env.NODE_TEST_CONTEXT;
  if(binPath)env.PATH=`${path.join(worktree,'node_modules','.bin')}${path.delimiter}${env.PATH??''}`;
  let child,timedOut=false,out='',report='';
  const supervised=endWithCaller&&process.platform!=='win32';
  // The supervisor gets no NODE_OPTIONS (a preload could print into the run's output); the command gets the whole env.
  try{child=supervised
   ?spawn(process.execPath,['-e',SUPERVISOR],{cwd:worktree,env:{PATH:env.PATH??''},stdio:['pipe','pipe','pipe','pipe'],detached:true})
   :spawn(argv[0],argv.slice(1),{cwd:worktree,env,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32'});}
  catch(error){resolve({error:error.message});return;}
  if(supervised){
   child.stdin.on('error',()=>{/* the supervisor is gone: its close reports */});child.stdin.write(`${JSON.stringify({argv,env,...(Number.isInteger(stopGraceMs)&&stopGraceMs>0&&{stopGraceMs})})}\n`);
   child.stdio[3].on('data',b=>{report+=b.toString('utf8');});
  }
  const closePipes=()=>{for(const s of child.stdio)s?.destroy();};
  const keep=b=>{if(keepEnd)out=(out+b.toString('utf8')).slice(-8192);else if(out.length<8192)out+=b.toString('utf8');};
  child.stdout.on('data',keep);child.stderr.on('data',keep);
  // The whole tree: the process group on POSIX, taskkill /T on Windows (the runner's workers are grandchildren).
  const kill=()=>{
   try{if(process.platform==='win32')spawnSync('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore',timeout:10000});else process.kill(-child.pid,'SIGKILL');}catch{/* gone already */}
  };
  // probe itself stopped (Ctrl-C, SIGTERM) or exiting: take the run down with it.
  const graceful=supervised&&Number.isInteger(stopGraceMs)&&stopGraceMs>0;
  // Once stopped with a grace the run never resolves: a test that ends cleanly on SIGTERM is not a result (it would be
  // recorded as a pass), and only the wait below ends this process.
  let stopped=false;
  const onSignal=signal=>{
   const code=signal==='SIGINT'?130:143;
   if(!graceful){kill();process.exit(code);}
   stopped=true;
   // With a grace: the supervisor ends the group (SIGTERM, the grace, SIGKILL) once its stdin closes; this process waits,
   // bounded, for the group to be empty, so it does not end while the test still runs. A second signal: SIGKILL at once.
   for(const name of ['SIGINT','SIGTERM'])process.on(name,()=>{kill();process.exit(code);});
   child.stdin.destroy();
   const until=Date.now()+stopGraceMs+5000;
   const check=()=>{let alive=true;try{process.kill(-child.pid,0);}catch(error){alive=error.code==='EPERM';}
    if(!alive)process.exit(code);if(Date.now()>=until){kill();process.exit(code);}later(check,50);};
   check();
  };
  process.once('SIGINT',onSignal);process.once('SIGTERM',onSignal);process.once('exit',kill);
  let done=false,grace;
  const finish=result=>{
   if(done||stopped)return;done=true;cancelBound();clearTimeout(grace);
   process.off('SIGINT',onSignal);process.off('SIGTERM',onSignal);process.off('exit',kill);if(supervised)closePipes();resolve(result);
  };
  // At the bound: kill, and do not wait for 'close' longer than a moment (a process that left the group can hold the pipes).
  const cancelBound=bound(()=>{if(done)return;timedOut=true;kill();grace=later(()=>{closePipes();finish({code:null,signal:'SIGKILL',timedOut,tail:out.slice(-2000)});},3000);},timeoutMs);
  child.on('error',error=>finish({error:error.message}));
  // A runner that ended normally can leave children behind in its group (no pipe held): take the group down too (POSIX).
  // Stopped with a grace: the supervisor ends the group, so a report of the command's end neither kills it nor resolves.
  const ended=(code,signal)=>{if(stopped)return;if(timedOut||process.platform!=='win32')kill();finish({code,signal,timedOut,tail:out.slice(-2000)});};
  if(!supervised){child.on('close',ended);return;}
  // Supervised, the supervisor stays after its report (it holds the group to the caller), so its 'close' does not come:
  // the run has ended once the output and fd 3 are closed, as 'close' is once the output is. The supervisor's report
  // tells how the command ended, or that it did not start (as spawn's error without it).
  // A supervisor that ended with no report (a signal to its group from the command itself, or one from outside) is a
  // failed run with its own end, as the command's group leader's end is without endWithCaller; an exit 0 with no report
  // is not taken for a pass.
  let open=3,exited=null;
  const settle=()=>{
   if(open>0||stopped)return;
   let r;try{r=report?JSON.parse(report):null;}catch{r=null;}
   if(timedOut)return ended(null,'SIGKILL');
   if(r&&typeof r.error==='string'){kill();return finish({error:r.error});}
   if(r&&'code' in r)return ended(r.code,r.signal);
   // A report that cannot be read is no result: a failed run, not one left to the bound.
   if(report)return ended(null,null);
   if(exited)ended(exited.code===0?null:exited.code,exited.signal);
  };
  child.on('exit',(code,signal)=>{exited={code,signal};settle();});
  for(const stream of [child.stdout,child.stderr,child.stdio[3]])stream.on('close',()=>{open--;settle();});
 });
}

const refusedLine=(argv,d)=>`the command ${JSON.stringify(argv)} is not run: the ASC guards would ${d.decision==='deny'?'refuse':'ask the user about'} it as a Bash command (${String(d.reason).replace(/\s+/g,' ').slice(0,200)}), and nobody can confirm inside probe`;
/** Run the selected test RUNS times; flaky when the runs differ. */
export async function runSelected(worktree,command,test,{timeoutMs=DEFAULT_TIMEOUT_MS}={}){
 const runs=[];let kind=null;
 for(let i=0;i<RUNS;i++){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-probe-'));
  try{
   const report=path.join(dir,'report'),inv=runnerInvocation(command.argv,test,report);
   if(inv.reason)return {unsupported:inv.reason};
   // It runs here and not through the Bash tool: a deny or an ask stops before anything starts.
   const guard=startedCommandDecision(inv.argv,worktree);
   if(guard)return {unsupported:refusedLine(inv.argv,guard)};
   kind=inv.kind;
   const r=await runOnce(worktree,inv.argv,{binPath:command.binPath,timeoutMs});
   let outcome,detail;
   if(r.error){outcome='error';detail=`could not start: ${r.error}`;}
   else if(r.timedOut){outcome='timeout';detail=`killed after ${timeoutMs} ms`;}
   else if(!fs.existsSync(report)){outcome='unclassifiable';detail=`no report (exit ${r.code??r.signal}): ${String(r.tail).slice(-300)}`;}
   else{
    const text=fs.readFileSync(report,'utf8');
    try{const cases=kind==='node:test'?parseTap(text):kind==='pytest'?parseJunit(text):parseJestJson(text);outcome=selectOutcome(kind,cases,test,worktree);}
    catch(error){outcome='unclassifiable';detail=`report not readable: ${error.message}`;}
   }
   runs.push(detail?{outcome,detail}:{outcome});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
 const set=[...new Set(runs.map(r=>r.outcome))];
 return {kind,runs,outcome:set.length===1?set[0]:'flaky'};
}

function runnerVersion(worktree,kind,argv,decide){
 if(kind==='jest'||kind==='vitest'){
  for(let dir=worktree;;dir=path.dirname(dir)){
   try{return JSON.parse(fs.readFileSync(path.join(dir,'node_modules',kind,'package.json'),'utf8')).version??null;}catch{/* look higher */}
   if(path.dirname(dir)===dir)return null;
  }
 }
 const m=argv.indexOf('-m'),v=kind==='pytest'&&m>0?[...argv.slice(0,m+2),'--version']:[argv[0],'--version'];
 if(!decide||decide(v,worktree))return null;
 const p=spawnSync(v[0],v.slice(1),{cwd:worktree,encoding:'utf8',timeout:15000,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 return p.status===0?(String(p.stdout||p.stderr).trim().split('\n')[0]||null):null;
}

const environment=()=>({node:process.version,platform:process.platform,arch:process.arch});

/** The selector `<file>::<test name>` (nested names joined by ` > `; pytest classes by `::`). */
export function parseSelector(selector){
 const at=String(selector).indexOf('::');
 if(at<=0||at+2>=selector.length)throw Error(`--test must be <file>::<test name>: ${selector}`);
 const file=selector.slice(0,at),name=selector.slice(at+2);
 if(path.isAbsolute(file)||file.includes('\\')||file.split('/').some(p=>!p||p==='.'||p==='..'))throw Error(`--test file must be a relative path inside the worktree: ${file}`);
 return {file,name,selector};
}

/** Runs of consecutive added lines in a git diff: the parts of the patch a committed test must still hold. */
export function addedHunks(patch){
 const hunks=[];let cur=null;
 for(const line of String(patch).split('\n')){
  if(line.startsWith('+')&&!line.startsWith('+++ ')){(cur??=[]).push(line.slice(1));continue;}
  if(cur){hunks.push(cur);cur=null;}
 }
 if(cur)hunks.push(cur);
 return hunks;
}

/** A test file's bytes as compared: CRLF as LF, so a checkout that converts line ends matches its blob. */
export const fileBytesOf=buf=>Buffer.from(Buffer.from(buf).toString('latin1').replace(/\r\n/g,'\n'),'latin1');

/** The committed test file against the file at pre: exact, contained, or changed. contained: the file is exactly the
 * file of another recorded pre (a later test in the same file, in this round or a later one passed to post), and that
 * file is this pre file with whole lines appended. Any other change, an appended one included (a rebinding at the end
 * of a pytest module, a hoisted jest.mock), is changed: the test would no longer be the one pre ran. */
export function testFileMatch(buf,{fileSha256,fileBytes},peers=[]){
 buf=fileBytesOf(buf);
 const hash=sha256(buf);
 if(hash===fileSha256)return 'exact';
 if(!(Number.isInteger(fileBytes)&&fileBytes>0&&buf.length>fileBytes))return 'changed';
 if(!peers.some(p=>p?.fileSha256===hash))return 'changed';
 if(sha256(buf.subarray(0,fileBytes))!==fileSha256)return 'changed';
 return buf[fileBytes-1]===0x0a||buf[fileBytes]===0x0a?'contained':'changed';
}

function testPatch(worktree,file){
 const tracked=git(worktree,['ls-files','--error-unmatch','--',file]).ok;
 const r=tracked?git(worktree,['diff','--no-ext-diff','--no-color','HEAD','--',file]):spawnSync('git',['diff','--no-index','--no-ext-diff','--no-color',GIT_NULL_DEVICE,file],{cwd:worktree,encoding:'utf8',maxBuffer:64*1024*1024});
 const out=tracked?r.out:r.stdout??'';
 return {tracked,patch:out};
}

function porcelain(worktree){return must(worktree,['status','--porcelain=v1','-z','--untracked-files=all']);}
function changedPaths(status){
 const parts=status.split('\0').filter(Boolean),out=[];
 for(let i=0;i<parts.length;i++){const p=parts[i];out.push({code:p.slice(0,2),path:p.slice(3)});if(/^[RC]/.test(p))i++;}
 return out;
}

/** The output directory: --review / --output-dir, else the worktree's own Git directory (never committed, removed with it). */
export function outputDir(worktree,{review,output}){
 let dir=review??output;
 if(!dir)dir=path.join(gitPathOutput(must(worktree,['rev-parse','--absolute-git-dir'])),'asc-probe');
 dir=path.resolve(dir);
 if(!review)fs.mkdirSync(dir,{recursive:true});
 if(!fs.statSync(dir).isDirectory())throw Error(`not a directory: ${dir}`);
 const root=fs.realpathSync(worktree),rel=path.relative(root,fs.realpathSync(dir));
 if(rel===''||(!rel.startsWith('..')&&!path.isAbsolute(rel)&&rel.split(path.sep)[0]!=='.git'))throw Error(`the probe output must be outside the worktree (it would change the tree): ${dir}`);
 return dir;
}

/** The review round's catalogue, when its result has one: the ids of the last fenced asc-findings block. */
export function reviewCatalog(dir){
 const read=name=>{try{return fs.readFileSync(path.join(dir,name));}catch{return null;}};
 const status=read('status.json'),result=read('result.txt');
 const out={dir,statusSha256:status?sha256(status):null,resultSha256:result?sha256(result):null,catalog:'absent',ids:null};
 if(!result)return out;
 const lines=result.toString('utf8').split('\n');let block=null;
 for(let i=0;i<lines.length;i++){
  const open=/^\s*(`{3,}|~{3,})\s*asc-findings\s*$/.exec(lines[i]);if(!open)continue;
  const end=lines.findIndex((l,k)=>k>i&&l.trim()===open[1]);if(end<0)break;
  block=lines.slice(i+1,end).join('\n');i=end;
 }
 if(block===null)return out;
 try{const list=JSON.parse(block);if(!Array.isArray(list)||!list.every(f=>f&&typeof f.id==='string'))throw Error('shape');out.catalog='ok';out.ids=list.map(f=>f.id);out.sameKind=sameKindOf(list);}
 catch{out.catalog='invalid';}
 return out;
}

/** #2268: the places of the same kind each finding lists ({id: [{where, counterexample}]}). The field is optional: a
 * malformed element (not an object with a non-blank where string) is dropped and the well-formed places are kept, so
 * they still hold the finding open; a finding whose sameKind is missing, not an array or has no well-formed place has
 * no entry (as before). */
function sameKindOf(list){
 const out=Object.create(null); // ids are the Reviewer's text: "__proto__" stays a key
 for(const f of list){
  if(Object.hasOwn(out,f.id)||!Array.isArray(f.sameKind))continue;
  const places=[];
  for(const p of f.sameKind){
   if(!p||typeof p!=='object'||typeof p.where!=='string'||!p.where.trim()||places.some(q=>q.where===p.where))continue;
   places.push({where:p.where,counterexample:typeof p.counterexample==='string'?p.counterexample:null});
  }
  if(places.length)out[f.id]=places;
 }
 return out;
}

function readClosures(file){
 if(!fs.existsSync(file))return null;
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 if(data?.schema!==SCHEMA||!Array.isArray(data.entries))throw Error(`not a probe record: ${file}`);
 return data;
}
function writeClosures(file,data){
 const tmp=`${file}.${process.pid}.tmp`;
 fs.writeFileSync(tmp,`${JSON.stringify(data,null,2)}\n`,{mode:0o600});fs.renameSync(tmp,file);
}

const NOTE='Shadow record: it does not change any review verdict or merge-check result. A finding is closed only when its main test (where null) is closed and every place of its sameKind has a closed test (where) or a notApplicable reason; any other finding goes to the AI re-check.';
const MAX_REASON=1000;
const whereOf=e=>e.where??null;
const placesOf=(map,id)=>map&&typeof map==='object'&&Object.hasOwn(map,id)&&Array.isArray(map[id])?map[id].filter(p=>typeof p?.where==='string'):null;

/** probe pre: record that each new test fails on an assertion at the unfixed HEAD. pairs: [{finding, test, where?}]
 * (where: a place of the same kind the catalogue lists; none for the main counterexample). notApplicable:
 * [{finding, where, reason}], places the parent leaves out of the requirement, with its reason (no test is run). */
export async function probePre(worktree,pairs,{review,output,timeoutMs,notApplicable=[]}={}){
 if(!pairs.length&&!notApplicable.length)throw Error('probe pre needs --finding <id> --test <file>::<name> (one pair or more) or --not-applicable <id>:<where> --reason <text>');
 worktree=path.resolve(worktree);
 if(fs.realpathSync(must(worktree,['rev-parse','--show-toplevel']).trim())!==fs.realpathSync(worktree))throw Error('probe runs at the root of a worktree');
 const text=(v,what,max)=>{if(typeof v!=='string'||!v.trim()||/[\r\n]/.test(v)&&what==='where'||v.length>max)throw Error(`${what} must be a non-empty string of at most ${max} characters${what==='where'?' on one line':''}`);return v;};
 const tests=pairs.map(p=>({finding:p.finding,where:p.where===undefined||p.where===null?null:text(p.where,'where',300),test:parseSelector(p.test)}));
 const excluded=notApplicable.map(n=>({finding:n.finding,where:text(n.where,'where',300),reason:text(n.reason,'reason',MAX_REASON)}));
 const dir=outputDir(worktree,{review,output}),catalog=review?reviewCatalog(dir):null;
 if(catalog?.catalog==='ok'){
  const unknown=[...tests,...excluded].filter(t=>!catalog.ids.includes(t.finding)).map(t=>t.finding);if(unknown.length)throw Error(`finding not in the review's asc-findings block: ${[...new Set(unknown)].join(', ')} (ids: ${catalog.ids.join(', ')})`);
  // A place must be written as the catalogue lists it, or post could not tell it is covered.
  for(const t of [...tests,...excluded]){
   const places=placesOf(catalog.sameKind,t.finding);
   if(t.where!==null&&places&&!places.some(p=>p.where===t.where))throw Error(`${t.where} is not a sameKind place of ${t.finding} in the review's asc-findings block (places: ${places.map(p=>p.where).join(', ')})`);
  }
 }
 const head=must(worktree,['rev-parse','HEAD']).trim(),command=declaredCommand(worktree,'HEAD'),file=path.join(dir,CLOSURES_FILE);
 const data=readClosures(file)??{schema:SCHEMA,shadow:true,note:NOTE,review:null,entries:[]};
 // pre runs at the unfixed code: only the new tests (of this call and of the records not yet committed) may differ from
 // HEAD. An untracked module or conftest.py could change the result too, so untracked files count (ignored ones do not).
 // A call with reasons only runs no test, so it may come after the fix (with --review or --output-dir).
 const files=new Set([...tests.map(t=>t.test.file),...data.entries.filter(e=>e.pre&&!e.post).map(e=>e.test.file)]),before=porcelain(worktree);
 const others=tests.length?changedPaths(before).filter(c=>!files.has(c.path)).map(c=>c.path):[];
 if(others.length)throw Error(`probe pre runs at the unfixed HEAD: only the new tests may be uncommitted or untracked. Commit, undo or move away first: ${others.slice(0,10).join(', ')}`);
 // Ids repeat across review rounds, so a record is replaced only by its own round, and never once closed. The round is the
 // review result (findingKey) when --review names one, else the HEAD of the earlier pre: pre again after a post that said
 // "run pre again" works at that HEAD (or with the same --review); another round's record is kept and the call stops.
 // The HEAD tells no round for reasons (they may come after the fix), so a call with reasons only and a reason record
 // are told apart by findingKey alone. Without it no sameKind is recorded, so a reason there changes no verdict.
 // A finding has one record per place (where; null for the main test): a closed place is kept, another place is added.
 const key=catalog?.resultSha256?`${catalog.resultSha256}:`:null,round=e=>e.head??e.pre?.head??null;
 const otherKey=e=>Boolean(key&&e.findingKey)&&e.findingKey!==`${key}${e.finding}`;
 const otherRound=e=>key&&e.findingKey?otherKey(e):tests.length>0&&round(e)!==head;
 data.notApplicable??=[];
 const clash=[...tests,...excluded].flatMap(t=>[...data.entries.filter(e=>e.finding===t.finding&&((e.closedBy&&whereOf(e)===t.where&&!t.reason)||otherRound(e))),...data.notApplicable.filter(e=>e.finding===t.finding&&otherKey(e))]);
 if(clash.length)throw Error(`${[...new Set(clash.map(e=>e.finding))].join(', ')} already recorded in ${file} by another round${clash[0].closedBy?' and closed':''} (pre at ${round(clash[0])?.slice(0,12)??'-'}): use --review <this round's output> or a new --output-dir for each round`);
 if(catalog)data.review={dir:catalog.dir,statusSha256:catalog.statusSha256,resultSha256:catalog.resultSha256,findingsCatalog:catalog.catalog};
 if(catalog?.catalog==='ok')data.sameKind=catalog.sameKind;
 const at=new Date().toISOString();
 for(const n of excluded){
  data.notApplicable=data.notApplicable.filter(e=>!(e.finding===n.finding&&e.where===n.where));
  data.notApplicable.push({...n,head,findingKey:key?`${key}${n.finding}`:null,at});
 }
 for(const {finding,where,test} of tests){
  const entry={finding,where,head,findingKey:catalog?.resultSha256?`${catalog.resultSha256}:${finding}`:null,test,command:null,runner:null,env:environment(),pre:null,post:null,closedBy:null,route:AI,reason:null};
  const abs=path.join(worktree,test.file);
  if(command.reason)entry.reason=command.reason;
  else if(!fs.existsSync(abs))entry.reason=`test file not found: ${test.file}`;
  else{
   entry.command={argv:command.argv,source:command.source,configSha256:command.configSha256};
   const {patch,tracked}=testPatch(worktree,test.file),hunks=addedHunks(patch);
   if(!hunks.length)entry.reason=`${test.file} has no uncommitted change: write the test first, before the fix (pre)`;
   else if(patch.length>MAX_PATCH)entry.reason=`the test patch is over ${MAX_PATCH} bytes`;
   else{
    const r=await runSelected(worktree,command,test,{timeoutMs});
    if(r.unsupported)entry.reason=r.unsupported;
    else{
     entry.runner={kind:r.kind,version:runnerVersion(worktree,r.kind,command.argv,startedCommandDecision)};
     entry.pre={head,at:new Date().toISOString(),tracked,patchSha256:sha256(patch),addedSha256:sha256(JSON.stringify(hunks)),fileSha256:sha256(fileBytesOf(fs.readFileSync(abs))),fileBytes:fileBytesOf(fs.readFileSync(abs)).length,addedHunks:hunks,runs:r.runs,outcome:r.outcome};
     entry.status=r.outcome==='assertion-failure'?'pre-recorded':'not-machine';
     if(r.outcome!=='assertion-failure')entry.reason=r.outcome==='pass'?'the test passes before the fix: it does not reproduce the finding':`pre outcome is ${r.outcome}, not an assertion failure`;
    }
   }
  }
  entry.status??='not-machine';
  if(entry.status==='pre-recorded')entry.route=null;
  data.entries=data.entries.filter(e=>!(e.finding===finding&&whereOf(e)===where));data.entries.push(entry);
 }
 const mine=data.entries.filter(e=>tests.some(t=>t.finding===e.finding&&t.where===whereOf(e)));
 if(porcelain(worktree)!==before)for(const e of mine)if(e.pre){e.status='not-machine';e.route=AI;e.reason='the test run changed the worktree';}
 writeClosures(file,data);
 return {schema:'asc-probe-result/v1',step:'pre',shadow:true,file,head,findings:mine.map(e=>({finding:e.finding,...(e.where?{where:e.where}:{}),status:e.status,outcome:e.pre?.outcome??null,route:e.route,reason:e.reason})),
  ...(excluded.length?{notApplicable:excluded.map(({finding,where})=>({finding,where}))}:{})};
}

/** #2268: whether each finding of one record is closed. Closed: the main test (where null) closed by post, and every place
 * of the same kind its catalogue listed with a closed test or a reason. A closed main test with a place left is partial,
 * which is not closed (closedBy null, the AI re-check). Returns one summary line per finding. */
function findingVerdicts(data,itemOf){
 const lines=[],reasons=data.notApplicable??[];
 for(const finding of [...new Set(data.entries.map(e=>e.finding))]){
  const main=data.entries.find(e=>e.finding===finding&&whereOf(e)===null);
  if(!main){lines.push(`${finding}: open。主な反例のtest（--whereなし）の記録が無い`);continue;}
  // post has just run every recorded test, so the main test is closed, open or not-machine here (never partial).
  if(main.status!=='closed'){lines.push(`${finding}: ${main.status==='not-machine'?'not-machine':'open'}${main.reason?`（${main.reason}）`:''}`);continue;}
  const missing=(placesOf(data.sameKind,finding)??[]).map(p=>p.where).filter(where=>!data.entries.some(e=>e.finding===finding&&e.where===where&&e.status==='closed')&&!reasons.some(n=>n.finding===finding&&n.where===where));
  if(!missing.length){lines.push(`${finding}: closed`);continue;}
  // Not closed: the main test's own pass stays in its post record.
  const reason=`partial。同じ種類の箇所 ${missing.join(', ')} にtestも要求外の理由も無い`;
  Object.assign(main,{status:'partial',closedBy:null,route:AI,reason,missing});
  const item=itemOf(main);if(item)Object.assign(item,{closed:false,status:'partial',route:AI,reason});
  lines.push(`${finding}: ${reason}`);
 }
 return lines;
}

/** probe post: at HEAD, rerun every recorded test of the given rounds; closed only on pass in every run with the patch held. */
export async function probePost(worktree,{reviews=[],outputs=[],timeoutMs}={}){
 worktree=path.resolve(worktree);
 if(fs.realpathSync(must(worktree,['rev-parse','--show-toplevel']).trim())!==fs.realpathSync(worktree))throw Error('probe runs at the root of a worktree');
 const dirs=[...reviews.map(r=>outputDir(worktree,{review:r})),...outputs.map(o=>outputDir(worktree,{output:o}))];
 if(!dirs.length)dirs.push(outputDir(worktree,{}));
 const head=must(worktree,['rev-parse','HEAD']).trim(),before=porcelain(worktree),changed=changedPaths(before),dirty=new Set(changed.map(c=>c.path));
 const command=declaredCommand(worktree,'HEAD'),summary=[],files=[],lines=[];
 // post runs the fix that HEAD holds: with an uncommitted or untracked file the run would test the working tree instead.
 const unclean=changed.length?`the worktree differs from HEAD (${changed.slice(0,5).map(c=>c.path).join(', ')}${changed.length>5?', ...':''}): commit the fix and the test, then run post again`:null;
 const loaded=dirs.map(dir=>{const file=path.join(dir,CLOSURES_FILE);return {file,data:readClosures(file)};});
 // The pre files of every record passed: the states of a shared test file that a later pre ran.
 const peers=loaded.flatMap(l=>l.data?.entries??[]).filter(e=>e.pre);
 for(const {file,data} of loaded){
  if(!data){summary.push({file,reason:'no closures.json (run probe pre first)'});continue;}
  files.push(file);
  const items=new Map(),add=(e,item)=>{const full={finding:e.finding,...(e.where?{where:e.where}:{}),...item};items.set(e,full);summary.push(full);};
  for(const e of data.entries){
   if(!e.pre||e.status==='not-machine'){add(e,{closed:false,status:'not-machine',route:AI,reason:e.reason});continue;}
   const post={head,at:new Date().toISOString(),testMatch:null,runs:[],outcome:null};
   let reason=null;
   const blob=spawnSync('git',['show',`${head}:${e.test.file}`],{cwd:worktree,maxBuffer:64*1024*1024});
   if(!git(worktree,['merge-base','--is-ancestor',e.pre.head,head]).ok)reason='HEAD does not descend from the pre HEAD';
   else if(command.reason)reason=command.reason;
   else if(unclean)reason=unclean;
   else if(command.configSha256!==e.command?.configSha256)reason='the declared test command changed since pre: run pre again';
   if(blob.error||blob.status!==0)post.testMatch='missing';
   else if(dirty.has(e.test.file))post.testMatch='uncommitted';
   else post.testMatch=testFileMatch(blob.stdout,e.pre,peers.filter(p=>p!==e&&p.test.file===e.test.file).map(p=>p.pre));
   if(!reason&&!['exact','contained'].includes(post.testMatch))reason=post.testMatch==='changed'?'the committed test does not hold the patch recorded by pre: run pre again (withdrawing a past test needs the decision-maker\'s record)':`the test is ${post.testMatch} at HEAD`;
   if(!reason){
    const r=await runSelected(worktree,command,e.test,{timeoutMs});
    if(r.unsupported)reason=r.unsupported;
    else{post.runs=r.runs;post.outcome=r.outcome;if(r.outcome!=='pass')reason=`post outcome is ${r.outcome}`;}
   }
   e.post=post;
   e.closedBy=reason?null:{kind:'probe',preHead:e.pre.head,postHead:head,patchSha256:e.pre.patchSha256,selector:e.test.selector,runner:e.runner};
   e.route=reason?AI:null;e.reason=reason;e.status=reason?'open':'closed';delete e.missing;
   add(e,{closed:!reason,status:e.status,route:e.route,outcome:post.outcome,testMatch:post.testMatch,reason});
  }
  if(porcelain(worktree)!==before)for(const e of data.entries)if(e.post?.head===head&&e.closedBy){e.closedBy=null;e.route=AI;e.status='open';e.reason='the test run changed the worktree';const s=items.get(e);if(s)Object.assign(s,{closed:false,status:'open',route:AI,reason:e.reason});}
  // After the revert above: a finding is closed only with every place of the same kind covered.
  lines.push(...findingVerdicts(data,e=>items.get(e)));
  writeClosures(file,data);
 }
 return {schema:'asc-probe-result/v1',step:'post',shadow:true,head,files,findings:summary,summary:lines};
}

/** #2268: the places a parent left out of the requirement (probe pre --not-applicable) in a review output directory, for
 * the re-check request. Only a record of that review's result (resultSha256); anything unreadable gives none. */
export function probeNotApplicable(dir,resultSha256){
 try{
  const data=readClosures(path.join(dir,CLOSURES_FILE));
  if(!data||data.review?.resultSha256!==resultSha256||!Array.isArray(data.notApplicable))return [];
  const one=(v,max)=>String(v).replace(/\s+/g,' ').trim().slice(0,max);
  return data.notApplicable.filter(n=>n&&typeof n.finding==='string'&&typeof n.where==='string'&&typeof n.reason==='string').slice(0,50).map(n=>({finding:one(n.finding,40),where:one(n.where,300),reason:one(n.reason,MAX_REASON)}));
 }catch{return [];}
}
