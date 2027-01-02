// host-session's re-check gate runs the declared test in a process group of its own (probe runOnce). A caller stopped by
// SIGINT or SIGTERM takes the group down; a caller killed by SIGKILL runs no handler, so the test and its children went
// on beside the next run's test. With endWithCaller the group ends with the caller, whatever stopped it.
// Real processes: the boundary under test is the death of the caller and the process group itself.
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';import {setTimeout,setInterval,clearInterval} from 'node:timers';
import {tempDir} from './helpers/temp-dir.mjs';
import {publishSource,waitForFile,waitSource} from './helpers/peer-file.mjs';
import {runOnce,SUPERVISOR} from '../src/probe.mjs';
import {passedGateTest} from '../src/host-session.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const posix={skip:process.platform==='win32'};
// Whether pid still runs: an unreaped zombie answers kill(pid, 0) too, so a process whose threads are all Z or X in
// Linux /proc is ended (as in test_test_process_group.mjs).
const running=pid=>{
 try{process.kill(pid,0);}catch(error){if(error.code==='ESRCH')return false;}
 const state=file=>{try{const t=fs.readFileSync(file,'utf8');return t.slice(t.lastIndexOf(')')+2).split(' ')[0];}catch{return null;}};
 const ended=s=>s==='Z'||s==='X';
 if(!ended(state(`/proc/${pid}/stat`)))return true;
 let tasks;try{tasks=fs.readdirSync(`/proc/${pid}/task`);}catch{return true;}
 return tasks.length===0||tasks.some(id=>!ended(state(`/proc/${pid}/task/${id}/stat`)));
};
// A process just killed may be there for a moment before it is reaped: waited on for up to 5 s.
const gone=async pid=>{const until=Date.now()+5000;while(running(pid)){if(Date.now()>=until)return false;await new Promise(r=>setTimeout(r,20));}return true;};
const HOST_SESSION=pathToFileURL(path.resolve(import.meta.dirname,'..','src','host-session.mjs')).href;
const PROBE=pathToFileURL(path.resolve(import.meta.dirname,'..','src','probe.mjs')).href;
// The declared test: a runner that ignores SIGTERM, starts a worker in its group and publishes both pids.
const RUNNER=`process.on('SIGTERM',()=>{});const {spawn}=require('node:child_process'),path=require('node:path'),dir=process.argv[2];`+
 `const w=spawn(process.execPath,['-e',${JSON.stringify(`process.on('SIGTERM',()=>{});${publishSource("process.argv[1]",'String(process.pid)')};setInterval(()=>{},1000);`)},path.join(dir,'worker.pid')],{stdio:'ignore'});`+
 `${publishSource("path.join(dir,'runner.pid')",'String(process.pid)')};setInterval(()=>{},1000);`;

function repo(t){
 const root=tempDir('asc-gate-killed-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // The processes that published a pid are killed before their directory goes: a failed test leaves none of them.
 const dir=tempDir('asc-gate-killed-pids-');t.after(()=>{
  for(const n of ['runner.pid','worker.pid'])try{process.kill(Number(fs.readFileSync(path.join(dir,n),'utf8')),'SIGKILL');}catch{/* none, or gone */}
  fs.rmSync(dir,{recursive:true,force:true});
 });
 fs.writeFileSync(path.join(dir,'runner.cjs'),RUNNER);
 const g=(...a)=>{const r=spawnSync('git',['-C',root,...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');g('config','commit.gpgsign','false');
 fs.mkdirSync(path.join(root,'.agent-skill-chain'));
 fs.writeFileSync(path.join(root,'.agent-skill-chain','light-path.json'),JSON.stringify({enabled:false,testCommand:[process.execPath,path.join(dir,'runner.cjs'),dir]}));
 g('add','-A');g('commit','-qm','base');
 return {root,dir,head:g('rev-parse','HEAD')};
}
const pidOf=(dir,name)=>Number(fs.readFileSync(path.join(dir,name),'utf8'));

test('host-session re-check gate: the caller killed by SIGKILL during the test leaves no process of the test',{...posix,timeout:60000},async t=>{
 const {root,dir,head}=repo(t);
 const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
 // The caller: the gate alone, in a process that is killed outright while the test runs.
 const driver=spawn(process.execPath,['--input-type=module','-e',`const {recheckTestGate}=await import(${JSON.stringify(HOST_SESSION)});await recheckTestGate({targetDirectory:${JSON.stringify(root)},targetHead:${JSON.stringify(head)}});`],{stdio:['ignore',fd,fd]});
 fs.closeSync(fd);
 t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
 const output=()=>fs.readFileSync(log,'utf8');
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:driver,output});
 await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:driver,output});
 const [runner,worker]=[pidOf(dir,'runner.pid'),pidOf(dir,'worker.pid')];
 driver.kill('SIGKILL');
 assert.equal(await gone(runner),true,`the runner (${runner}) ended with its caller`);
 assert.equal(await gone(worker),true,`the worker (${worker}) ended with its caller`);
});

test('runOnce with endWithCaller: the caller killed by SIGKILL ends the run and its worker',{...posix,timeout:60000},async t=>{
 const {dir}=repo(t);
 const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
 const argv=[process.execPath,path.join(dir,'runner.cjs'),dir];
 const driver=spawn(process.execPath,['--input-type=module','-e',`const {runOnce}=await import(${JSON.stringify(PROBE)});await runOnce(${JSON.stringify(dir)},${JSON.stringify(argv)},{binPath:false,timeoutMs:600000,endWithCaller:true});`],{stdio:['ignore',fd,fd]});
 fs.closeSync(fd);
 t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
 const output=()=>fs.readFileSync(log,'utf8');
 await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:driver,output});
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:driver,output});
 const [runner,worker]=[pidOf(dir,'runner.pid'),pidOf(dir,'worker.pid')];
 driver.kill('SIGKILL');
 assert.equal(await gone(runner),true,`the runner (${runner}) ended with its caller`);
 assert.equal(await gone(worker),true,`the worker (${worker}) ended with its caller`);
});

// The result the gate reads stays as it was: the exit code, the signal, the output's tail, a command that cannot start,
// the bound (recheckTestBound, #2509) and a worker left in the group after a normal exit.
test('runOnce with endWithCaller: code, signal (one Node ignores or handles too), tail, env, a missing command, the bound and a left worker are as without it',{...posix,timeout:60000},async t=>{
 const dir=tempDir('asc-gate-run-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const endWithCaller of [false,true]){
  const o={binPath:false,timeoutMs:60000,tail:true,endWithCaller};
  const ended=await runOnce(dir,[process.execPath,'-e','console.log("out");console.error("err");process.exit(3)'],o);
  assert.deepEqual({code:ended.code,signal:ended.signal,timedOut:ended.timedOut},{code:3,signal:null,timedOut:false},String(endWithCaller));
  assert.match(ended.tail,/out/);assert.match(ended.tail,/err/);
  const signalled=await runOnce(dir,[process.execPath,'-e','process.kill(process.pid,"SIGTERM")'],o);
  assert.equal(signalled.signal,'SIGTERM',JSON.stringify(signalled));assert.equal(signalled.code,null);
  // A signal Node ignores (SIGPIPE) or handles (SIGUSR1) ends the command: the same signal, not an exit code.
  for(const name of ['PIPE','USR1']){
   const r=await runOnce(dir,['sh','-c',`kill -${name} $$`],o);
   assert.deepEqual({code:r.code,signal:r.signal},{code:null,signal:`SIG${name}`},`${name} ${endWithCaller}`);
  }
  // The command's environment as given, a multi-byte character across the reads of the order included.
  const big='あ'.repeat(30000);
  const seen=await runOnce(dir,[process.execPath,'-e','process.exit(process.env.ASC_BIG===process.argv[1]?0:5)',big],{...o,timeoutMs:60000});
  assert.equal(seen.code,5,'the variable is not set: the check itself can fail');
  process.env.ASC_BIG=big;
  try{assert.equal((await runOnce(dir,[process.execPath,'-e','process.exit(process.env.ASC_BIG===process.argv[1]?0:5)',big],o)).code,0,String(endWithCaller));}
  finally{delete process.env.ASC_BIG;}
  const missing=await runOnce(dir,['asc-no-such-runner-2627','x'],o);
  assert.match(String(missing.error),/ENOENT/,JSON.stringify(missing));
  const started=path.join(dir,`started-${endWithCaller}`);
  const atStart=fire=>{const timer=setInterval(()=>{if(fs.existsSync(started)){clearInterval(timer);fire();}},10);return ()=>clearInterval(timer);};
  const cut=await runOnce(dir,[process.execPath,'-e',`${publishSource(JSON.stringify(started),"''")};setInterval(()=>{},1000)`],{...o,bound:atStart});
  assert.equal(cut.timedOut,true,JSON.stringify(cut));
  // The wait is bounded below the test's timeout: a worker that never publishes fails here, naming the wait (an unreaped
  // worker still answers kill(pid, 0), so a peer check would not see it end).
  const left=path.join(dir,`left-${endWithCaller}.pid`);
  const leaves=await runOnce(dir,[process.execPath,'-e',`const c=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(`${publishSource('process.argv[1]','String(process.pid)')};setInterval(()=>{},1000)`)},${JSON.stringify(left)}],{stdio:'ignore'});c.unref();${waitSource({file:JSON.stringify(left),what:'the left worker pid',bound:15000})};`],o);
  assert.equal(leaves.code,0,JSON.stringify(leaves));
  const p=Number(fs.readFileSync(left,'utf8'));t.after(()=>{try{process.kill(p,'SIGKILL');}catch{/* gone */}});
  assert.equal(await gone(p),true,'a worker left in the group after a normal exit is killed');
 }
});

// The command signals its own group, the supervisor too: the result is as without endWithCaller (a SIGTERM the command
// lives through, a SIGKILL that also ends the supervisor before it reports), and not a command that could not start.
test('runOnce with endWithCaller: a command that signals its own group ends as without it',{...posix,timeout:60000},async t=>{
 const dir=tempDir('asc-gate-run-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={binPath:false,timeoutMs:60000,tail:true};
 for(const argv of [['sh','-c','trap "kill 0" EXIT; exit 4'],['sh','-c','kill -KILL 0']]){
  const plain=await runOnce(dir,argv,o),supervised=await runOnce(dir,argv,{...o,endWithCaller:true});
  assert.equal(supervised.error,undefined,JSON.stringify(supervised));
  assert.deepEqual({code:supervised.code,signal:supervised.signal},{code:plain.code,signal:plain.signal},JSON.stringify({argv,plain,supervised}));
  assert.notEqual(supervised.code,0,JSON.stringify(supervised));
 }
});

// The command's fd 3 is not the supervisor's report: what the command writes there does not change the result, and the
// run does not wait for the bound.
test('runOnce with endWithCaller: a command that writes to its fd 3 ends as without it',{...posix,timeout:60000},async t=>{
 const dir=tempDir('asc-gate-run-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const argv=['sh','-c','echo garbage >&3; exit 2'],o={binPath:false,timeoutMs:20000,tail:true};
 const plain=await runOnce(dir,argv,o),supervised=await runOnce(dir,argv,{...o,endWithCaller:true});
 assert.deepEqual({code:supervised.code,signal:supervised.signal,timedOut:supervised.timedOut,error:supervised.error},{code:2,signal:null,timedOut:false,error:undefined},JSON.stringify(supervised));
 assert.equal(plain.code,2,JSON.stringify(plain));
});

// A report the supervisor cannot write (fd 3 not open here) is lost: it then ends its group at once, so the caller reads
// no result, and never a pass.
test('the supervisor kills its group when its report on fd 3 is lost, whatever the command returned',{...posix,timeout:60000},async()=>{
 // Detached as runOnce starts it (its stdin closing kills its own group); stdin stays open until it ends.
 const run=argv=>new Promise(resolve=>{
  const c=spawn(process.execPath,['-e',SUPERVISOR],{stdio:['pipe','ignore','ignore'],detached:true});
  c.stdin.on('error',()=>{});c.stdin.write(`${JSON.stringify({argv,env:process.env})}\n`);c.on('exit',(code,signal)=>resolve({code,signal}));
 });
 for(const argv of [[process.execPath,'-e','process.exit(3)'],[process.execPath,'-e','process.exit(0)'],['asc-no-such-runner-2627']])
  assert.deepEqual(await run(argv),{code:null,signal:'SIGKILL'},JSON.stringify(argv));
});

// The command ended, and a worker it left holds the output: runOnce waits for the output to close, and the supervisor
// stays (CodeRabbit on this change). The caller killed then still ends the worker.
const LEAVER=`const {spawn}=require('node:child_process'),path=require('node:path'),dir=process.argv[2];`+
 `const w=spawn(process.execPath,['-e',${JSON.stringify(`${publishSource("process.argv[1]",'String(process.pid)')};setInterval(()=>{},1000);`)},path.join(dir,'worker.pid')],{stdio:['ignore','inherit','inherit']});`+
 `${waitSource({file:"path.join(dir,'worker.pid')",what:'the worker pid',bound:15000})};${publishSource("path.join(dir,'runner.pid')",'String(process.pid)')};process.exit(0);`;
test('runOnce with endWithCaller: the caller killed after the command ended ends the worker that holds the output',{...posix,timeout:60000},async t=>{
 const {dir}=repo(t);
 fs.writeFileSync(path.join(dir,'leaver.cjs'),LEAVER);
 const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
 const argv=[process.execPath,path.join(dir,'leaver.cjs'),dir];
 const driver=spawn(process.execPath,['--input-type=module','-e',`const {runOnce}=await import(${JSON.stringify(PROBE)});await runOnce(${JSON.stringify(dir)},${JSON.stringify(argv)},{binPath:false,timeoutMs:600000,endWithCaller:true});`],{stdio:['ignore',fd,fd]});
 fs.closeSync(fd);
 t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
 const output=()=>fs.readFileSync(log,'utf8');
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:driver,output});
 const [runner,worker]=[pidOf(dir,'runner.pid'),pidOf(dir,'worker.pid')];
 assert.equal(await gone(runner),true,`the command (${runner}) ended by itself`);
 assert.equal(running(worker),true,'the worker it left is still there');
 driver.kill('SIGKILL');
 assert.equal(await gone(worker),true,`the worker (${worker}) ended with its caller`);
});

// The base's testStopGraceMs reaches the re-check gate's runner too: a stop first sends SIGTERM to the test's group and
// gives the test that long to end what it started (here a child in a group of its own, ended 2 s after SIGTERM), before
// SIGKILL. Without it the child was left: SIGKILL at once gave the test no time.
const TIDY=`const {spawn}=require('node:child_process'),path=require('node:path'),dir=process.argv[2];`+
 `const c=spawn(process.execPath,['-e',${JSON.stringify(`process.on('SIGTERM',()=>{});${publishSource("process.argv[1]",'String(process.pid)')};setInterval(()=>{},1000);`)},path.join(dir,'worker.pid')],{detached:true,stdio:'ignore'});`+
 `process.on('SIGTERM',()=>{setTimeout(()=>{try{process.kill(c.pid,'SIGKILL');}catch{}c.on('exit',()=>process.exit(0));},2000);});`+
 `${publishSource("path.join(dir,'runner.pid')",'String(process.pid)')};setInterval(()=>{},1000);`;
function tidyRepo(t,config){
 const r=repo(t);fs.writeFileSync(path.join(r.dir,'tidy.cjs'),TIDY);
 const g=(...a)=>{const x=spawnSync('git',['-C',r.root,...a],{encoding:'utf8'});assert.equal(x.status,0,x.stderr);return x.stdout.trim();};
 fs.writeFileSync(path.join(r.root,'.agent-skill-chain','light-path.json'),JSON.stringify({enabled:false,testCommand:[process.execPath,path.join(r.dir,'tidy.cjs'),r.dir],...config}));
 g('add','-A');g('commit','-qm','tidy');
 return {...r,head:g('rev-parse','HEAD')};
}

test('host-session re-check gate: with the base\'s testStopGraceMs, the caller killed by SIGKILL leaves no child of the test',{...posix,timeout:60000},async t=>{
 const {root,dir,head}=tidyRepo(t,{testStopGraceMs:20000});
 const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
 const driver=spawn(process.execPath,['--input-type=module','-e',`const {recheckTestGate}=await import(${JSON.stringify(HOST_SESSION)});await recheckTestGate({targetDirectory:${JSON.stringify(root)},targetHead:${JSON.stringify(head)},base:${JSON.stringify(head)}});`],{stdio:['ignore',fd,fd]});
 fs.closeSync(fd);
 t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
 const output=()=>fs.readFileSync(log,'utf8');
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:driver,output});
 await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:driver,output});
 const [runner,worker]=[pidOf(dir,'runner.pid'),pidOf(dir,'worker.pid')];
 driver.kill('SIGKILL');
 const until=Date.now()+15000;
 while(running(worker)&&Date.now()<until)await new Promise(r=>setTimeout(r,100));
 assert.equal(running(worker),false,`the child in another group (${worker}) was ended by the test`);
 assert.equal(await gone(runner),true,`the runner (${runner}) ended`);
});

test('runOnce with endWithCaller and stopGraceMs: the caller stopped by SIGTERM ends only once the test has ended its child; a second signal sends SIGKILL at once',{...posix,timeout:60000},async t=>{
 const {dir}=repo(t);fs.writeFileSync(path.join(dir,'tidy.cjs'),TIDY);
 const drive=(script,grace)=>{
  const argv=[process.execPath,path.join(dir,script),dir];
  for(const n of ['runner.pid','worker.pid'])fs.rmSync(path.join(dir,n),{force:true});
  const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
  const driver=spawn(process.execPath,['--input-type=module','-e',`const {runOnce}=await import(${JSON.stringify(PROBE)});await runOnce(${JSON.stringify(dir)},${JSON.stringify(argv)},{binPath:false,timeoutMs:600000,endWithCaller:true,stopGraceMs:${grace}});`],{stdio:['ignore',fd,fd]});
  fs.closeSync(fd);t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
  return {driver,closed:new Promise(r=>driver.on('close',r)),output:()=>fs.readFileSync(log,'utf8')};
 };
 const a=drive('tidy.cjs',20000);
 await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:a.driver,output:a.output});
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:a.driver,output:a.output});
 const worker=pidOf(dir,'worker.pid'),started=Date.now();
 a.driver.kill('SIGTERM');await a.closed;
 assert.equal(await gone(worker),true,`the child in another group (${worker}) is gone when the caller ends`);
 assert(Date.now()-started>=1500,'the caller waited for the test to end its child');
 // A runner that ignores SIGTERM: the second signal does not wait out the grace.
 const b=drive('runner.cjs',20000);
 await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:b.driver,output:b.output});
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:b.driver,output:b.output});
 const [runner,w2]=[pidOf(dir,'runner.pid'),pidOf(dir,'worker.pid')],at=Date.now();
 b.driver.kill('SIGTERM');await new Promise(r=>setTimeout(r,300));b.driver.kill('SIGTERM');await b.closed;
 assert.equal(await gone(runner),true,`the runner (${runner}) is gone`);assert.equal(await gone(w2),true,`the worker (${w2}) is gone`);
 assert(Date.now()-at<15000,`the second signal did not wait for the 20 s grace (${Date.now()-at} ms)`);
});

// A test that ends cleanly (exit 0) on SIGTERM during a stop with a grace is no result: the gate records no pass for the
// tree (the next re-check would skip the test) and its caller ends on the signal (143), not on the test's exit.
test('host-session re-check gate: stopped by SIGTERM with a grace, a test that exits 0 on SIGTERM is not recorded as passed',{...posix,timeout:60000},async t=>{
 const {root,dir,head}=tidyRepo(t,{testStopGraceMs:20000});
 const argv=JSON.parse(fs.readFileSync(path.join(root,'.agent-skill-chain','light-path.json'),'utf8')).testCommand;
 const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
 const driver=spawn(process.execPath,['--input-type=module','-e',`const {recheckTestGate}=await import(${JSON.stringify(HOST_SESSION)});const r=await recheckTestGate({targetDirectory:${JSON.stringify(root)},targetHead:${JSON.stringify(head)},base:${JSON.stringify(head)}});console.log('resolved',JSON.stringify(r));`],{stdio:['ignore',fd,fd]});
 fs.closeSync(fd);
 t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
 const closed=new Promise(r=>driver.on('close',code=>r(code)));
 const output=()=>fs.readFileSync(log,'utf8');
 await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:driver,output});
 await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:driver,output});
 const worker=pidOf(dir,'worker.pid');
 driver.kill('SIGTERM');
 assert.equal(await closed,143,output());
 assert.doesNotMatch(output(),/resolved/,'the gate did not go on after the stop');
 assert.equal(passedGateTest(root,argv),null,'no pass is recorded for the tree');
 assert.equal(await gone(worker),true,`the child in another group (${worker}) was ended by the test`);
});

// The command a shell that runs the test and ends first (sh -c '… & wait' ends on SIGTERM at once): the grace is the
// test's, not the shell's. The supervisor waits until no member but itself is left, so the test still ends its child.
test('runOnce with endWithCaller and stopGraceMs: a shell that ends first does not cut the grace of the test it started',{...posix,timeout:60000},async t=>{
 const {dir}=repo(t);fs.writeFileSync(path.join(dir,'tidy.cjs'),TIDY);
 for(const stop of ['SIGTERM','SIGKILL']){
  for(const n of ['runner.pid','worker.pid'])fs.rmSync(path.join(dir,n),{force:true});
  const argv=['sh','-c',`${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(dir,'tidy.cjs'))} ${JSON.stringify(dir)} & wait`];
  const log=path.join(dir,'driver.log'),fd=fs.openSync(log,'w');
  const driver=spawn(process.execPath,['--input-type=module','-e',`const {runOnce}=await import(${JSON.stringify(PROBE)});await runOnce(${JSON.stringify(dir)},${JSON.stringify(argv)},{binPath:false,timeoutMs:600000,endWithCaller:true,stopGraceMs:20000});`],{stdio:['ignore',fd,fd]});
  fs.closeSync(fd);t.after(()=>{try{driver.kill('SIGKILL');}catch{/* gone */}});
  const closed=new Promise(r=>driver.on('close',r)),output=()=>fs.readFileSync(log,'utf8');
  await waitForFile(path.join(dir,'worker.pid'),{what:'the worker pid',peer:driver,output});
  await waitForFile(path.join(dir,'runner.pid'),{what:'the runner pid',peer:driver,output});
  const worker=pidOf(dir,'worker.pid');
  driver.kill(stop);await closed;
  const until=Date.now()+15000;
  while(running(worker)&&Date.now()<until)await new Promise(r=>setTimeout(r,100));
  assert.equal(running(worker),false,`${stop}: the child in another group (${worker}) was ended by the test`);
 }
});
