// Moved 1:1 from test/test_test_process_group.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_test_process_group.feature.
const __origUrl=new URL('../../test_test_process_group.mjs',import.meta.url).href;
// #2430: review-run's test command leads its own process group; at the limit the group gets SIGTERM and then SIGKILL,
// and none of its processes is left behind. Real processes: the boundary under test is the process group itself.
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {setTimeout} from 'node:timers';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {publishSource,waitForFile} from '../../helpers/peer-file.mjs';
import {groupSpawnSync,liveMembers,STOP_GRACE_MS} from '../../../src/test-process-group.mjs';
const posix={skip:process.platform==='win32'};
// Whether pid is a process that still runs. kill(pid, 0) also answers for an unreaped zombie (under a PID 1 or a subreaper
// that does not reap), so where procDir (Linux /proc) shows the process, one whose threads (task/*/stat) are all Z is
// ended; a task list it cannot read, or a thread not in Z, is still running (CodeRabbit on #2444). fs is passed in so
// the same function runs in the driver below, which is CommonJS.
const running=(fs,pid,procDir='/proc')=>{
 try{process.kill(pid,0);}catch(error){if(error.code==='ESRCH')return false;}
 const state=file=>{try{const t=fs.readFileSync(file,'utf8');return t.slice(t.lastIndexOf(')')+2).split(' ')[0];}catch{return null;}};
 // #2586: X (being reaped) is ended as Z is (src/proc-stat.mjs endedState; written out here, as this runs in the driver).
 const ended=s=>s==='Z'||s==='X';
 if(!ended(state(procDir+'/'+pid+'/stat')))return true;
 let tasks;try{tasks=fs.readdirSync(procDir+'/'+pid+'/task');}catch{return true;}
 return tasks.length===0||tasks.some(id=>!ended(state(procDir+'/'+pid+'/task/'+id+'/stat')));
};
// A process just sent SIGKILL may be there for a moment before it is reaped: it is waited on for up to 2 s.
const alive=pid=>{const until=Date.now()+2000;while(running(fs,pid)){if(Date.now()>=until)return true;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20);}return false;};
const node=JSON.stringify(process.execPath);
// A process that ignores SIGTERM and publishes its pid: only SIGKILL ends it. The pid file appears only whole (a rename,
// #2449), so the shell's wait for it and the reads of it never see it empty or partly written.
const STUBBORN=`process.on('SIGTERM',()=>{});${publishSource('process.argv[2]','String(process.pid)')};setInterval(()=>{},1000);`;
function setup(t){
 const dir=tempDir('asc-test-group-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'stubborn.cjs'),STUBBORN);
 const log=path.join(dir,'log'),fd=fs.openSync(log,'w');t.after(()=>{try{fs.closeSync(fd);}catch{/* closed */}});
 const pids=[];t.after(()=>{for(const pid of pids)try{process.kill(pid,'SIGKILL');}catch{/* gone */}});
 const pid=name=>{const p=Number(fs.readFileSync(path.join(dir,name),'utf8'));pids.push(p);return p;};
 return {dir,fd,log:()=>fs.readFileSync(log,'utf8'),pid};
}

Then(...nodeTest('a command within its limit: its status and output, as spawnSync gives them',posix,t=>{
 const g=setup(t);
 const argv=groupSpawnSync(process.execPath,['-e','console.log("out");process.exit(3)'],{cwd:g.dir,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(argv.status,3);assert.equal(argv.error,undefined);
 const shell=groupSpawnSync('echo shell; exit 4',{cwd:g.dir,stdio:['ignore',g.fd,g.fd],shell:true,timeout:60000});
 assert.equal(shell.status,4);assert.equal(g.log(),'out\nshell\n');
 const missing=groupSpawnSync('asc-no-such-runner-2430',['x'],{cwd:g.dir,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(missing.error?.code,'ENOENT',JSON.stringify(missing));
},{mayskip:true}));

Then(...nodeTest('at the limit the whole group gets SIGTERM, then SIGKILL after the grace period; nothing is left',posix,t=>{
 const g=setup(t);
 // The shell starts a process that ignores SIGTERM, waits until it has written its pid, and then waits on it.
 const command=`${node} stubborn.cjs pid & while [ ! -s pid ]; do sleep 0.05; done; echo ready; wait`;
 const started=Date.now();
 const r=groupSpawnSync(command,{cwd:g.dir,stdio:['ignore',g.fd,g.fd],shell:true,timeout:3000,graceMs:500});
 const elapsed=Date.now()-started;
 assert.equal(r.error?.code,'ETIMEDOUT',JSON.stringify(r));assert.equal(r.status,null);
 // As spawnSync: a run cut at the limit names SIGTERM (local-check's record and merge-check read it).
 assert.equal(r.signal,'SIGTERM',JSON.stringify(r));
 assert.match(g.log(),/ready/);
 const stubborn=g.pid('pid');
 assert.equal(alive(stubborn),false,`the process that ignored SIGTERM (${stubborn}) must be killed`);
 assert(elapsed>=3500,`SIGKILL comes only after the grace period (${elapsed} ms)`);
 // #2759: the size of the log when the group got SIGTERM; what a member writes after it (here 200 ms after) is past it.
 // late.cjs writes its marker once its handler is set, and the shell prints ready only after it; a run cut before ready
 // (a loaded machine) is run again with a longer limit, and so is one where after was already written when the helper
 // read the size (the helper held for 200 ms between the signal and the read: the whole log is then before the cut). The
 // result is decided on those events and not on the time; a helper that reads the size late on every run still fails.
 fs.writeFileSync(path.join(g.dir,'late.cjs'),"process.on('SIGTERM',()=>setTimeout(()=>{process.stdout.write('after\\n');process.exit(0);},200));require('fs').writeFileSync(process.argv[2],'');setInterval(()=>{},1000);");
 let late,text='';
 for(const [i,limit] of [3000,15000,60000].entries()){
  const log=path.join(g.dir,`late-${i}.log`),fd=fs.openSync(log,'w');
  try{late=groupSpawnSync(`${node} late.cjs late-ready-${i} & while [ ! -f late-ready-${i} ]; do sleep 0.05; done; echo ready; wait`,{cwd:g.dir,stdio:['ignore',fd,fd],shell:true,timeout:limit,graceMs:2000});}finally{fs.closeSync(fd);}
  text=fs.readFileSync(log,'utf8');if(text.startsWith('ready\n')&&late.cutOutputBytes!==Buffer.byteLength(text))break;
 }
 assert.equal(late.error?.code,'ETIMEDOUT',JSON.stringify(late));
 assert.equal(text,'ready\nafter\n');assert.equal(late.cutOutputBytes,'ready\n'.length,JSON.stringify(late));
 // A command whose output is not a file returns none (there is no size to read).
 const piped=groupSpawnSync(`${node} -e "setInterval(()=>{},1000)"`,{cwd:g.dir,stdio:['ignore','ignore','ignore'],shell:true,timeout:500,graceMs:500});
 assert.equal(piped.error?.code,'ETIMEDOUT',JSON.stringify(piped));assert.equal('cutOutputBytes' in piped,false,JSON.stringify(piped));
},{mayskip:true}));

Then(...nodeTest('members left in the group after the command ended within its limit are killed',posix,t=>{
 const g=setup(t);
 const r=groupSpawnSync(`${node} stubborn.cjs pid & while [ ! -s pid ]; do sleep 0.05; done`,{cwd:g.dir,stdio:['ignore',g.fd,g.fd],shell:true,timeout:60000});
 assert.equal(r.status,0,JSON.stringify(r));
 const left=g.pid('pid');
 assert.equal(alive(left),false,`the background process (${left}) must not outlive the command`);
},{mayskip:true}));

// CodeRabbit on #2444: a preload in NODE_OPTIONS runs in the helper too; what it prints must not break the helper's result,
// and the command's own output (with the preload's) is still in the log.
Then(...nodeTest('a preload that prints does not break the result, which does not travel on the helper stdout',posix,t=>{
 const g=setup(t);
 fs.writeFileSync(path.join(g.dir,'preload.cjs'),"console.log('preload says hi');");
 const env={...process.env,NODE_OPTIONS:`--require=${path.join(g.dir,'preload.cjs')}`};
 const r=groupSpawnSync(process.execPath,['-e','console.log("ran");process.exit(5)'],{cwd:g.dir,env,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(r.status,5,JSON.stringify(r));assert.equal(r.error,undefined);
 assert.match(g.log(),/preload says hi\nran\n/);
},{mayskip:true}));

// CodeRabbit on #2444: a signal to the helper ends the test's group and waits for it to be empty before the helper ends.
Then(...nodeTest('a signal to the helper kills the group and the helper ends only once it is empty',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../src/test-process-group.mjs',__origUrl).href;
 // The driver keeps SIGTERM from ending itself, so it reads what the helper returns and checks the member at once.
 const driver=`process.on('SIGTERM',()=>{});const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
const r=groupSpawnSync(${JSON.stringify(`${node} stubborn.cjs pid & wait`)},{cwd:${JSON.stringify(g.dir)},stdio:'ignore',shell:true,timeout:60000});
const pid=Number(require('node:fs').readFileSync(${JSON.stringify(path.join(g.dir,'pid'))},'utf8'));const alive=(${running})(require('node:fs'),pid);
console.log(JSON.stringify({code:r.error?.code??null,pid,alive}));`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','pipe','inherit']});
 let out='';child.stdout.on('data',d=>{out+=d;});
 const closed=new Promise(resolve=>child.on('close',resolve));
 // The driver is the peer: if it ends before the member has published its pid, the wait fails at once.
 await waitForFile(path.join(g.dir,'pid'),{what:'the stubborn member started',peer:child,bound:30000,interval:50});
 // The driver and its helper share the driver's group; the test command leads a group of its own.
 process.kill(-child.pid,'SIGTERM');
 await closed;
 g.pid('pid');const result=JSON.parse(out.trim());
 assert.equal(result.code,'ASC_TEST_GROUP',out);
 assert.equal(result.alive,false,`the member (${result.pid}) must be gone when the helper ends`);
},{mayskip:true}));

// CodeRabbit on #2444: after a normal exit the group gets SIGKILL whatever the group check says, since a /proc listing
// can miss a member forked after it. A preload in the helper makes that check say "no live member" (a Linux /proc that
// shows this process alone) while a member that ignores SIGTERM is still there.
Then(...nodeTest('after a normal exit the group is killed even when the check finds no live member',posix,t=>{
 const g=setup(t);
 fs.writeFileSync(path.join(g.dir,'blind.cjs'),`const fs=require('node:fs'),r=fs.readdirSync,f=fs.readFileSync;
Object.defineProperty(process,'platform',{value:'linux'});
fs.readdirSync=(p,...a)=>p==='/proc'?[String(process.pid)]:r.call(fs,p,...a);
fs.readFileSync=(p,...a)=>p==='/proc/'+process.pid+'/stat'?process.pid+' (node) S 1 '+process.pid+' '+process.pid+' 0 -1':f.call(fs,p,...a);`);
 const env={...process.env,NODE_OPTIONS:`--require=${path.join(g.dir,'blind.cjs')}`};
 const r=groupSpawnSync(`${node} stubborn.cjs pid & while [ ! -s pid ]; do sleep 0.05; done`,{cwd:g.dir,env,stdio:['ignore',g.fd,g.fd],shell:true,timeout:60000});
 assert.equal(r.status,0,JSON.stringify(r));
 const left=g.pid('pid');
 assert.equal(alive(left),false,`the background process (${left}) must be killed though the check missed it`);
},{mayskip:true}));

// CodeRabbit on #2444: the tests' own liveness check takes an unreaped zombie for ended, and a process with a running
// thread for running. This process stands for the pid, which kill(pid, 0) answers; the /proc it reads is a fake one.
Then(...nodeTest('the tests liveness check: a zombie is ended, a Z main thread with a running thread is not',undefined,t=>{
 const dir=tempDir('asc-test-group-alive-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(rel,line)=>{fs.mkdirSync(path.join(dir,path.dirname(rel)),{recursive:true});fs.writeFileSync(path.join(dir,rel),line);};
 const me=process.pid;
 assert.equal(running(fs,me,path.join(dir,'none')),true,'no /proc: the signal answers');
 put(`${me}/stat`,`${me} (a) Z (b) Z 1 7 7 0 -1`);put(`${me}/task/${me}/stat`,`${me} (a) Z (b) Z 1 7 7 0 -1`);
 assert.equal(running(fs,me,dir),false,'a zombie whose threads are all Z is ended');
 put(`${me}/stat`,`${me} (a) X 1 7 7 0 -1`);put(`${me}/task/${me}/stat`,`${me} (a) X 1 7 7 0 -1`);
 assert.equal(running(fs,me,dir),false,'a process being reaped (X) is ended (#2586)');
 put(`${me}/stat`,`${me} (a) Z (b) Z 1 7 7 0 -1`);put(`${me}/task/${me}/stat`,`${me} (a) Z (b) Z 1 7 7 0 -1`);
 put(`${me}/task/99999/stat`,'99999 (a) S 1 7 7 0 -1');
 assert.equal(running(fs,me,dir),true,'a running thread keeps it running');
 fs.rmSync(path.join(dir,String(me),'task'),{recursive:true});
 assert.equal(running(fs,me,dir),true,'a task list that cannot be read is running');
 put(`${me}/stat`,`${me} (a) S 1 7 7 0 -1`);
 assert.equal(running(fs,me,dir),true,'not Z');
 assert.equal(running(fs,2**22+12345,dir),false,'no such process');
},{mayskip:false}));

// CodeRabbit on #2444: a relative TMPDIR still gives the helper a result file it can write from the command's cwd.
Then(...nodeTest('a relative TMPDIR does not lose the result',posix,t=>{
 const g=setup(t),tmp=path.join(g.dir,'tmp');fs.mkdirSync(tmp);
 const saved=process.env.TMPDIR,cwd=process.cwd();
 t.after(()=>{process.chdir(cwd);if(saved===undefined)delete process.env.TMPDIR;else process.env.TMPDIR=saved;});
 // TMPDIR is 'tmp' from this process's cwd; the command (and the helper) run in another directory.
 const sub=path.join(g.dir,'sub');fs.mkdirSync(sub);process.chdir(g.dir);process.env.TMPDIR='tmp';
 const r=groupSpawnSync(process.execPath,['-e','process.exit(6)'],{cwd:sub,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(r.status,6,JSON.stringify(r));assert.equal(r.error,undefined);
},{mayskip:true}));

// CodeRabbit on #2444: a group of unreaped zombies only is not taken for a live one; /proc that cannot tell gives null.
Then(...nodeTest('liveMembers counts the members of the group that are not zombies, and says null when /proc cannot tell',undefined,t=>{
 const dir=tempDir('asc-test-group-proc-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const put=(pid,line)=>{fs.mkdirSync(path.join(dir,String(pid)),{recursive:true});fs.writeFileSync(path.join(dir,String(pid),'stat'),line);};
 assert.equal(liveMembers(777,path.join(dir,'none')),null,'no /proc');
 put(1001,'1001 (sh) S 1 777 777 0 -1');
 assert.equal(liveMembers(777,dir),null,'a /proc that does not show this process');
 put(process.pid,`${process.pid} (node) S 1 ${process.pid} ${process.pid} 0 -1`);
 fs.writeFileSync(path.join(dir,'1001','stat'),'1001 (a) Z (b) Z 1 777 777 0 -1');
 put(1002,'1002 (x) Z 1 777 777 0 -1');put(1003,'1003 (y) S 1 778 778 0 -1');fs.mkdirSync(path.join(dir,'self'));
 // A zombie's task list holds its main thread alone, in Z.
 put('1001/task/1001','1001 (a) Z (b) Z 1 777 777 0 -1');put('1002/task/1002','1002 (x) Z 1 777 777 0 -1');
 assert.equal(liveMembers(777,dir),false,'zombies only, whatever their command name holds');
 // #2586: a member being reaped reads X a moment after Z: it is ended too, not a live member.
 put(1006,'1006 (w) X 1 777 777 0 -1');put('1006/task/1006','1006 (w) X 1 777 777 0 -1');
 assert.equal(liveMembers(777,dir),false,'a member being reaped (X) is not a live one');
 // A process whose main thread ended while another thread runs shows Z in its own stat but is alive.
 put('1002/task/1005','1005 (x) S 1 777 777 0 -1');
 assert.equal(liveMembers(777,dir),true,'a Z main thread with a running thread is alive');
 fs.rmSync(path.join(dir,'1002','task','1005'),{recursive:true});fs.rmSync(path.join(dir,'1001','task'),{recursive:true});
 assert.equal(liveMembers(777,dir),true,'a Z process whose threads cannot be read is taken for alive');
 put('1001/task/1001','1001 (a) Z (b) Z 1 777 777 0 -1');
 put(1004,'1004 (node test) R 1 777 777 0 -1');
 assert.equal(liveMembers(777,dir),true);
 // On Linux the real /proc shows this process's own group as live.
 if(process.platform==='linux'){const t=fs.readFileSync('/proc/self/stat','utf8');assert.equal(liveMembers(Number(t.slice(t.lastIndexOf(')')+2).split(' ')[2])),true);}
},{mayskip:false}));

// CodeRabbit on #2444: once the result is written the helper ends, though its direct child is still there (groupLeft).
// A preload in the helper keeps its signals from reaching the group, so the child outlives the wait after SIGKILL.
Then(...nodeTest('the helper returns groupLeft at once when its direct child outlives SIGKILL',{...posix,timeout:60000},t=>{
 const g=setup(t);
 fs.writeFileSync(path.join(g.dir,'nokill.cjs'),"const k=process.kill;process.kill=(pid,sig)=>(pid<0&&sig!==0?true:k.call(process,pid,sig));");
 const env={...process.env,NODE_OPTIONS:`--require=${path.join(g.dir,'nokill.cjs')}`};
 const started=Date.now();
 const r=groupSpawnSync('sleep',['30'],{cwd:g.dir,env,stdio:['ignore',g.fd,g.fd],timeout:300,graceMs:200});
 const elapsed=Date.now()-started;
 if(Number.isSafeInteger(r.pid)&&r.pid>1)try{process.kill(-r.pid,'SIGKILL');}catch{/* gone */}
 assert.equal(r.error?.code,'ETIMEDOUT',JSON.stringify(r));assert.equal(r.groupLeft,true,JSON.stringify(r));
 assert(elapsed<20000,`the helper must not wait for the outer limit (${elapsed} ms)`);
},{mayskip:true}));

// #2606: the caller killed outright (SIGKILL: no signal reaches the helper) frees its slot of the machine-wide test slots,
// so its test must not go on: the helper sees its parent change and ends the test's group.
Then(...nodeTest('the caller killed with SIGKILL: the helper ends the test group',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../../../src/test-process-group.mjs',import.meta.url).href;
 const driver=`const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
groupSpawnSync(${JSON.stringify(`${node} stubborn.cjs pid & wait`)},{cwd:${JSON.stringify(g.dir)},stdio:'ignore',shell:true,timeout:60000});`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','ignore','inherit']});
 const closed=new Promise(resolve=>child.on('close',resolve));
 await waitForFile(path.join(g.dir,'pid'),{what:'the stubborn member started',peer:child,bound:30000,interval:50});
 const member=g.pid('pid');
 // Only the driver (the caller) is killed: the helper is its child in the same group, and is left running.
 process.kill(child.pid,'SIGKILL');await closed;
 const until=Date.now()+30000;
 while(running(fs,member)&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(running(fs,member),false,`the member (${member}) of the killed caller's test must end`);
},{mayskip:true}));

// #2606: the caller names its pid in the order, so a helper whose parent is already another process when it starts (its
// caller was killed before the helper first read its parent) ends the test's group too.
Then(...nodeTest('a helper whose caller is not its parent from the start ends the test group',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawnSync}=await import('node:child_process');
 const helper=new URL('../../../src/test-process-group.mjs',import.meta.url).pathname,resultFile=path.join(g.dir,'result.json');
 // The caller named is a pid that is not the helper's parent (this test process is): as a caller already gone.
 const order={command:`${node} stubborn.cjs pid & wait`,args:[],shell:true,timeout:60000,graceMs:1000,slots:['ignore','ignore','ignore'],resultFile,caller:1};
 const started=Date.now();
 const r=spawnSync(process.execPath,[helper],{cwd:g.dir,input:JSON.stringify(order),encoding:'utf8',timeout:50000});
 assert.equal(r.status,143,`the helper stops as on SIGTERM (${r.status} ${r.signal} ${r.stderr})`);
 assert(Date.now()-started<40000,'it does not run to the limit');
 if(fs.existsSync(path.join(g.dir,'pid')))assert.equal(alive(g.pid('pid')),false,'the member of the test group must end');
},{mayskip:true}));

// #2782: a signal to the helper first sends SIGTERM to the test's group, so a test that runs a child in another group
// (outside the helper's reach) can end that child before it ends. SIGKILL at once left that child behind.
Then(...nodeTest('a signal to the helper sends SIGTERM first, so the test can end its child in another group',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../../../src/test-process-group.mjs',import.meta.url).href;
 // The test leads the group; its child leads a group of its own and ignores SIGTERM. On SIGTERM the test kills the child
 // and exits once it is gone.
 fs.writeFileSync(path.join(g.dir,'tidy.cjs'),`const {spawn}=require('node:child_process');const fs=require('node:fs');
const c=spawn(process.execPath,['stubborn.cjs','pid'],{detached:true,stdio:'ignore'});
process.on('SIGTERM',()=>{try{process.kill(c.pid,'SIGKILL');}catch{}c.on('exit',()=>process.exit(0));});
setInterval(()=>{},1000);`);
 const driver=`process.on('SIGTERM',()=>{});const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
groupSpawnSync(process.execPath,['tidy.cjs'],{cwd:${JSON.stringify(g.dir)},stdio:'ignore',timeout:60000});`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','ignore','inherit']});
 const closed=new Promise(resolve=>child.on('close',resolve));
 await waitForFile(path.join(g.dir,'pid'),{what:'the child in another group started',peer:child,bound:30000,interval:50});
 const other=g.pid('pid');
 const started=Date.now();
 process.kill(-child.pid,'SIGTERM');
 await closed;
 assert.equal(alive(other),false,`the child in another group (${other}) must be ended by the test`);
 const elapsed=Date.now()-started;
 assert(elapsed<STOP_GRACE_MS,`a test that ends on SIGTERM does not wait for the grace period (${elapsed} ms)`);
},{mayskip:true}));

// #2782: a second signal during the grace does not wait it out: what is still in the group gets SIGKILL at once, and
// the helper still ends as on the first signal.
Then(...nodeTest('a second signal during the grace sends SIGKILL at once',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../../../src/test-process-group.mjs',import.meta.url).href;
 const driver=`process.on('SIGTERM',()=>{});process.on('SIGINT',()=>{});const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
const r=groupSpawnSync(${JSON.stringify(`${node} stubborn.cjs pid & wait`)},{cwd:${JSON.stringify(g.dir)},stdio:'ignore',shell:true,timeout:60000});
const pid=Number(require('node:fs').readFileSync(${JSON.stringify(path.join(g.dir,'pid'))},'utf8'));const alive=(${running})(require('node:fs'),pid);
console.log(JSON.stringify({code:r.error?.code??null,message:r.error?.message??'',pid,alive}));`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','pipe','inherit']});
 let out='';child.stdout.on('data',d=>{out+=d;});
 const closed=new Promise(resolve=>child.on('close',resolve));
 await waitForFile(path.join(g.dir,'pid'),{what:'the stubborn member started',peer:child,bound:30000,interval:50});
 const started=Date.now();
 process.kill(-child.pid,'SIGINT');
 await new Promise(resolve=>setTimeout(resolve,200));
 process.kill(-child.pid,'SIGTERM');
 await closed;
 const elapsed=Date.now()-started;
 g.pid('pid');const result=JSON.parse(out.trim());
 assert.equal(result.alive,false,`the member (${result.pid}) must be gone when the helper ends`);
 // The helper's status names the first signal (SIGINT: 130), not the second (CodeRabbit on #2785).
 assert.match(result.message,/exit 130/,out);
 assert(elapsed<STOP_GRACE_MS,`the second signal does not wait for the grace period (${elapsed} ms)`);
},{mayskip:true}));

// #2804: the base's testStopGraceMs lengthens the grace after a stop. A test that takes 6 s (more than the default
// STOP_GRACE_MS) to end its child in another group is waited for, so nothing of it is left when the caller ends.
Then(...nodeTest('a declared stop grace waits for a test that takes longer than the default to end its child',{...posix,timeout:90000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../../../src/test-process-group.mjs',import.meta.url).href;
 // On SIGTERM the test waits 6 s, then kills its child (a group of its own, ignoring SIGTERM) and exits once it is gone.
 fs.writeFileSync(path.join(g.dir,'slow-tidy.cjs'),`const {spawn}=require('node:child_process');
const c=spawn(process.execPath,['stubborn.cjs','pid'],{detached:true,stdio:'ignore'});
process.on('SIGTERM',()=>{setTimeout(()=>{try{process.kill(c.pid,'SIGKILL');}catch{}c.on('exit',()=>process.exit(0));},6000);});
setInterval(()=>{},1000);`);
 const driver=`process.on('SIGTERM',()=>{});const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
groupSpawnSync(process.execPath,['slow-tidy.cjs'],{cwd:${JSON.stringify(g.dir)},stdio:'ignore',timeout:60000,stopGraceMs:20000});`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','ignore','inherit']});
 const closed=new Promise(resolve=>child.on('close',resolve));
 await waitForFile(path.join(g.dir,'pid'),{what:'the child in another group started',peer:child,bound:30000,interval:50});
 const other=g.pid('pid');
 const started=Date.now();
 process.kill(-child.pid,'SIGTERM');
 await closed;
 const elapsed=Date.now()-started;
 assert.equal(alive(other),false,`the child in another group (${other}) must be ended by the test before the caller ends (${elapsed} ms)`);
 assert(elapsed>=STOP_GRACE_MS,`the caller waited for the test's own end (${elapsed} ms)`);
},{mayskip:true}));

// #2804: the helper killed outright (SIGKILL: no handler runs) leaves no one in the caller's group to end the test, and
// a signal to that group no longer reaches the test's. The watcher, in a session of its own, ends the group as the helper
// would: SIGTERM, the grace, then SIGKILL (the member here ignores SIGTERM).
Then(...nodeTest('the helper killed with SIGKILL: its watcher ends the test group',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const helper=new URL('../../../src/test-process-group.mjs',import.meta.url).pathname,resultFile=path.join(g.dir,'result.json');
 const order={command:`${node} stubborn.cjs pid & wait`,args:[],shell:true,timeout:60000,graceMs:10000,stopGraceMs:1000,slots:['ignore','ignore','ignore'],resultFile,caller:process.pid};
 const h=spawn(process.execPath,[helper],{cwd:g.dir,stdio:['pipe','ignore','inherit']});
 const closed=new Promise(resolve=>h.on('close',resolve));
 h.stdin.end(JSON.stringify(order));
 await waitForFile(path.join(g.dir,'pid'),{what:'the stubborn member started',peer:h,bound:30000,interval:50});
 const member=g.pid('pid');
 process.kill(h.pid,'SIGKILL');await closed;
 const until=Date.now()+30000;
 while(running(fs,member)&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(running(fs,member),false,`the member (${member}) of the killed helper's test must end`);
 assert.equal(fs.existsSync(resultFile),false,'a killed helper writes no result');
},{mayskip:true}));

// #2804: the caller's whole group killed during the grace (the helper with it), with a test that ignores SIGTERM: the
// watcher keeps to what is left of the grace and then sends SIGKILL.
Then(...nodeTest('the caller\'s group killed with SIGKILL during the grace: the watcher ends the test group',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../../../src/test-process-group.mjs',import.meta.url).href;
 const driver=`process.on('SIGTERM',()=>{});const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
groupSpawnSync(${JSON.stringify(`${node} stubborn.cjs pid & wait`)},{cwd:${JSON.stringify(g.dir)},stdio:'ignore',shell:true,timeout:60000,stopGraceMs:2000});`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','ignore','inherit']});
 const closed=new Promise(resolve=>child.on('close',resolve));
 await waitForFile(path.join(g.dir,'pid'),{what:'the stubborn member started',peer:child,bound:30000,interval:50});
 const member=g.pid('pid');
 process.kill(-child.pid,'SIGTERM');
 await new Promise(resolve=>setTimeout(resolve,300));
 process.kill(-child.pid,'SIGKILL');await closed;
 const until=Date.now()+30000;
 while(running(fs,member)&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(running(fs,member),false,`the member (${member}) must end after the grace`);
},{mayskip:true}));

// #2804: the helper killed during the grace at the time limit (10 s here, longer than the grace after a stop): the
// watcher keeps to what is left of that grace, so the runner still has the time to report the files it was running.
Then(...nodeTest('the helper killed during the grace at the limit: the watcher waits what is left of that grace',{...posix,timeout:90000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const helper=new URL('../../../src/test-process-group.mjs',import.meta.url).pathname,resultFile=path.join(g.dir,'result.json');
 const order={command:`${node} stubborn.cjs pid & wait`,args:[],shell:true,timeout:300,graceMs:10000,slots:['ignore','ignore','ignore'],resultFile,caller:process.pid};
 const started=Date.now(),h=spawn(process.execPath,[helper],{cwd:g.dir,stdio:['pipe','ignore','inherit']});
 const closed=new Promise(resolve=>h.on('close',resolve));
 h.stdin.end(JSON.stringify(order));
 await waitForFile(path.join(g.dir,'pid'),{what:'the stubborn member started',peer:h,bound:30000,interval:50});
 const member=g.pid('pid');
 // 4 s into the 10 s grace at the limit: past the grace after a stop (3 s), well before the end of this one.
 await new Promise(resolve=>setTimeout(resolve,4000));
 process.kill(h.pid,'SIGKILL');await closed;
 await new Promise(resolve=>setTimeout(resolve,1000));
 assert.equal(running(fs,member),true,`the member (${member}) still has the rest of the grace at the limit`);
 const until=Date.now()+30000;
 while(running(fs,member)&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(running(fs,member),false,`the member (${member}) ends after the grace`);
 // What is left of the grace, not a new one from the helper's end (that would end near 15 s): the cut is about 0.3 s
 // after the start, so the grace ends near 10.3 s; the slack covers a slow start and SIGKILL's reaping.
 assert(Date.now()-started<13500,`the member ends within the grace at the limit (${Date.now()-started} ms from the start)`);
},{mayskip:true}));
