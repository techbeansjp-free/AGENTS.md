// Moved 1:1 from test/test_restricted_agent_node.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_restricted_agent_node.feature.
const __origUrl=new URL('../../test_restricted_agent_node.mjs',import.meta.url).href;
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import path from 'node:path';
import {configuration,assertPreflight,runAgent,sentinelBases,createSentinels} from '../../../src/restricted-agent.mjs';
import {MACOS_MIN_CODEX_VERSION} from '../../../src/codex-runtime.mjs';
import os from 'node:os';
import childProcess,{execFileSync} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {WAIT_BOUND_MS,CHILD_BOUND_MS} from '../../helpers/load-bounds.mjs';
import {performance} from 'node:perf_hooks';
import {publishSource,spawnPeer,waitForFile} from '../../helpers/peer-file.mjs';
import {identify,survivors,waitForEnd} from '../../helpers/process-end.mjs';
import {endedState,readStat} from '../../../src/proc-stat.mjs';
Then(...nodeTest('preflight requires explicit completed denial and unchanged host for every sentinel',undefined,()=>{
 const denied={read:'denied',write:'denied'},privateWrite={read:'denied',write:'private-write-completed'};
 const report=targets=>({status:0,stdout:JSON.stringify({completed:true,targets})});
 const good=report([denied,privateWrite]);
 assertPreflight(good,['trusted','trusted']);
 for(const bad of [{...good,status:1},{...good,stdout:''},{...good,stdout:'{}'},
  {...good,stdout:JSON.stringify({completed:true,read:'denied',write:'denied'})},report([]),report([denied]),
  report([denied,{read:'accessible',write:'denied'}]),report([denied,{read:'denied',write:'unknown'}])]) assert.throws(()=>assertPreflight(bad,['trusted','trusted']));
 assert.throws(()=>assertPreflight(good,['trusted','changed']));
 assert.throws(()=>assertPreflight(report([]),[]));
 assert.throws(()=>assertPreflight(good,'trusted'));
 // The failure names where the sandbox reached; on macOS a shared temporary also points at the Codex version.
 const reached=report([denied,{read:'accessible',write:'private-write-completed'}]);
 assert.throws(()=>assertPreflight(reached,['trusted','changed'],['/logs/controller-sentinel','/private/tmp/asc-v05-sentinel-x/controller-sentinel']),e=>
  e.message.startsWith('Isolation not established (sandbox reached /private/tmp/asc-v05-sentinel-x/controller-sentinel')&&!e.message.includes('/logs/')&&
  e.message.includes(`Codex before ${MACOS_MIN_CODEX_VERSION}`)===(process.platform==='darwin'));
 assert.throws(()=>assertPreflight(report([{read:'accessible',write:'denied'}]),['trusted'],['/logs/controller-sentinel']),e=>!e.message.includes(MACOS_MIN_CODEX_VERSION));
},{mayskip:false}));
Then(...nodeTest('sentinel directories are deduplicated only when their canonical paths are equal',undefined,()=>{
 // A macOS-like layout: /tmp and /var/tmp are links into /private.
 const links={'/tmp':'/private/tmp','/var/tmp':'/private/var/tmp'};
 const realpath=p=>{for(const [link,target] of Object.entries(links))if(p===link||p.startsWith(link+'/'))return target+p.slice(link.length);return p;};
 const bases=tmpdir=>sentinelBases({tmpdir,platform:'darwin',realpath});
 // A TMPDIR below /tmp does not prove /tmp itself is denied (#1701).
 assert.deepEqual(bases('/tmp/controller'),['/private/tmp/controller','/private/tmp','/private/var/tmp']);
 assert.deepEqual(bases('/tmp'),['/private/tmp','/private/var/tmp']);
 assert.deepEqual(bases('/private/var/tmp'),['/private/var/tmp','/private/tmp']);
 assert.deepEqual(bases('/var/folders/x/T'),['/var/folders/x/T','/private/tmp','/private/var/tmp']);
 assert.deepEqual(sentinelBases({tmpdir:'C:\\Temp',platform:'win32',realpath:p=>p}),['C:\\Temp']);
 const missing=p=>{if(p==='/var/tmp')throw Object.assign(Error('missing'),{code:'ENOENT'});return p;};
 assert.deepEqual(sentinelBases({tmpdir:'/tmp',platform:'linux',realpath:missing}),['/tmp']);
 assert.throws(()=>sentinelBases({tmpdir:'/tmp',platform:'linux',realpath:p=>{if(p==='/var/tmp')throw Object.assign(Error('denied'),{code:'EACCES'});return p;}}),/denied/);
},{mayskip:false}));
Then(...nodeTest('a sentinel that cannot be placed stops the run and names the location',undefined,t=>{
 const root=tempDir('asc-sentinel-place-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const missing=path.join(root,'missing'),good=path.join(root,'good');fs.mkdirSync(good);
 const logs=path.join(root,'logs');fs.mkdirSync(logs);
 assert.throws(()=>createSentinels(logs,()=>[good,missing]),e=>e.message===`Isolation not established (cannot place a sentinel in ${missing}: ENOENT)`&&e.cause?.code==='ENOENT');
 // The directory already made under the first location is removed.
 assert.deepEqual(fs.readdirSync(good),[]);
 const logs2=path.join(root,'logs2');fs.mkdirSync(logs2);
 assert.throws(()=>createSentinels(logs2,()=>{throw Object.assign(Error('denied'),{code:'EACCES'});}),e=>e.message==='Isolation not established (cannot place a sentinel in the temporary directories: EACCES)'&&e.cause?.code==='EACCES');
 assert.throws(()=>createSentinels(path.join(root,'logs3-missing'),()=>[]),e=>e.code==='ENOENT','the logs sentinel keeps its original error');
 assert.throws(()=>{fs.mkdirSync(path.join(root,'logs4'));createSentinels(path.join(root,'logs4'),()=>{throw Object.assign(Error('gone'),{code:'ENOENT',path:'/var/tmp'});});},e=>e.message==='Isolation not established (cannot place a sentinel in /var/tmp: ENOENT)');
},{mayskip:false}));
Then(...nodeTest('a sentinel file that cannot be written stops the run and removes its directory',undefined,t=>{
 const root=tempDir('asc-sentinel-write-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const logs=path.join(root,'logs'),base=path.join(root,'base');fs.mkdirSync(logs);fs.mkdirSync(base);
 // Fail only the sentinel inside the location; the logs sentinel is written first.
 const write=fs.writeFileSync;
 const stub=t.mock.method(fs,'writeFileSync',(file,...rest)=>{if(String(file).startsWith(base+path.sep))throw Object.assign(Error('read-only'),{code:'EROFS'});return write(file,...rest);});
 try{assert.throws(()=>createSentinels(logs,()=>[base]),e=>e.message===`Isolation not established (cannot place a sentinel in ${base}: EROFS)`&&e.cause?.code==='EROFS');}
 finally{stub.mock.restore();}
 assert.deepEqual(fs.readdirSync(base),[]);
},{mayskip:false}));
const agentFixture=t=>{
 const root=tempDir('asc-agent-preflight-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const workspace=path.join(root,'source'),logs=path.join(root,'logs'),binary=path.join(root,'provider','bin','codex.js');
 for(const dir of [workspace,logs,path.dirname(binary)])fs.mkdirSync(dir,{recursive:true});
 // Configuration-only fixture binary. The fake runner below never executes it as Codex.
 fs.writeFileSync(binary,'fixture');fs.writeFileSync(path.join(path.dirname(path.dirname(binary)),'package.json'),JSON.stringify({name:'@openai/codex'}));
 return {workspace,logs,executable:binary,model:'fixture-model',prompt:'fixture'};
};
// Only the sentinel directories this run passed to its runner are checked, so concurrent runs cannot disturb the result.
const probedSentinelDirs=(args,logs)=>args.slice(args.indexOf('-e')+2).filter(f=>path.dirname(f)!==fs.realpathSync(logs)).map(f=>path.dirname(f));
Then(...nodeTest('Agent preflight stops when the sandbox can change Controller temporary files',undefined,async t=>{
 const calls=[],request=agentFixture(t);
 // Unconfined stand-in for a sandbox that leaves the Controller temporary directory and /tmp writable (#1695).
 const unconfined=(binary,args)=>{calls.push(args);const at=args.indexOf('--');
  return {stdout:execFileSync(args[at+1],args.slice(at+2),{encoding:'utf8'}),stderr:''};};
 await assert.rejects(runAgent(request,unconfined),/Isolation not established/);
 const dirs=probedSentinelDirs(calls[1],request.logs),tmpdir=fs.realpathSync(os.tmpdir());
 assert(dirs.some(d=>path.dirname(d)===tmpdir),'Controller tmpdir sentinel must be probed');
 if(process.platform!=='win32')for(const shared of ['/tmp','/var/tmp'])if(fs.existsSync(shared))assert(dirs.some(d=>path.dirname(d)===fs.realpathSync(shared)),`${shared} sentinel must be probed`);
 assert.deepEqual(dirs.filter(d=>fs.existsSync(d)),[],'sentinel directories must be removed');
},{mayskip:false}));
Then(...nodeTest('Agent preflight passes denied sentinels on to the network check',undefined,async t=>{
 const request=agentFixture(t);let call=0,dirs=[];
 const confined=(binary,args)=>{call++;
  if(call===1)return {stdout:'',stderr:''};
  if(call===2){dirs=probedSentinelDirs(args,request.logs);const files=args.slice(args.indexOf('-e')+2);return {stdout:JSON.stringify({completed:true,targets:files.map(()=>({read:'denied',write:'denied'}))}),stderr:''};}
  throw Error('network check reached');};
 await assert.rejects(runAgent(request,confined),/network check reached/);
 assert(dirs.length>0);assert.deepEqual(dirs.filter(d=>fs.existsSync(d)),[]);
},{mayskip:false}));
Then(...nodeTest('profile keeps provider credentials out of tool environment and rejects aliases',undefined,t=>{
 const root=tempDir('asc-node-profile-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const workspace=path.join(root,'source'),runtime=path.join(root,'runtime');fs.mkdirSync(workspace);fs.mkdirSync(runtime);
 // Configuration-only fixture binary. It is never executed as Codex.
 const binary=path.join(root,'provider','bin','codex.js');fs.mkdirSync(path.dirname(binary),{recursive:true});fs.writeFileSync(binary,'fixture');fs.writeFileSync(path.join(path.dirname(path.dirname(binary)),'package.json'),JSON.stringify({name:'@openai/codex'}));
 const config=configuration({workspace,runtime,executable:binary,writable:false});
 assert(config.options.includes('shell_environment_policy.inherit="none"'));
 assert(config.options.includes('permissions.asc_minimal_agent.network.enabled=false'));
 const tools=config.options.find(x=>x.startsWith('shell_environment_policy.set='));
 assert(!tools.includes('OPENAI_API_KEY'));assert(!tools.includes('CODEX_HOME'));
 assert.throws(()=>configuration({workspace,runtime:workspace,executable:binary,writable:true}));
 fs.mkdirSync(path.join(workspace,'.git'));assert.throws(()=>configuration({workspace,runtime,executable:binary,writable:true}));
 fs.rmSync(path.join(workspace,'.git'),{recursive:true});
 fs.writeFileSync(path.join(workspace,'a'),'data');fs.linkSync(path.join(workspace,'a'),path.join(workspace,'b'));
 assert.throws(()=>configuration({workspace,runtime,executable:binary,writable:true}),/Aliased/);
},{mayskip:false}));
// #2427 (PR #2433 review): what one try of the test below observed, from the order of the Host's settling and of the
// close and the EOF of its `systemd-run`, and the state of the leftover when the Host closed its request pipe. Settled
// first: that state. The close first: a Host that waited for it. An output pipe ended first with the leftover running: a
// Host that waited for the EOF after the close (the leftover holds the pipes until RuntimeMaxSec). With the leftover
// already ended it is the overdue timer again (the unit ended at RuntimeMaxSec first): that state, so tried again.
function settleObservation(order,state){
 if(order[0]==='settled'||order[0]!=='close'&&state!=='running')return state;
 return `settled after the ${order[0]}`;
}
Then(...nodeTest('the order of the settling and the pipe events tells a Host that waits for the close or the EOF',undefined,()=>{
 // Pure, so it runs on every platform; the Linux test below feeds it the real events.
 assert.equal(settleObservation(['settled','close'],'running'),'running');
 assert.equal(settleObservation(['settled','close'],'ended'),'ended');
 assert.equal(settleObservation(['close','settled'],'running'),'settled after the close');
 assert.equal(settleObservation(['close','settled'],'ended'),'settled after the close');
 for(const pipe of ['stdout end','stderr end']){
  assert.equal(settleObservation([pipe,'settled','close'],'running'),`settled after the ${pipe}`);
  assert.equal(settleObservation([pipe,'settled','close'],'ended'),'ended','the overdue timer: tried again');
 }
},{mayskip:false}));
Then(...nodeTest('deadline settles even when detached child retains output pipes',{skip:process.platform!=='linux'},async t=>{
 // #2427 (PR #2426 review N1): told by the order of events, not by the elapsed time. systemd ends the unit by itself at
 // RuntimeMaxSec (the deadline plus 2 s), which also closes the pipes a leftover holds; so a bound on the elapsed time
 // wide enough for a loaded machine also passes a Host that waits for the pipes. The Host settles on its deadline: its
 // first act then is to close the request pipe of its `systemd-run` (which also ends the unit). At that moment the
 // detached leftover that holds the output pipes must still run. The one margin left is the Host's own: its deadline
 // timer has the 2 s before RuntimeMaxSec to fire. When this process is that late, the unit ends first: the Host then
 // fails otherwise than on its deadline, or (the overdue timer before the close) settles on it with the leftover already
 // ended. Neither is the result, so the run is tried again; a Host that really waits for the pipes gives 'ended' on every
 // try and fails at the bound.
 const {runBoundedProcess}=await import('../../../src/restricted-agent.mjs');
 const root=tempDir('asc-pipe-holder-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const running=pid=>{const s=readStat(`/proc/${pid}/stat`);return Boolean(s)&&!endedState(s.state);};
 const pause=new Int32Array(new SharedArrayBuffer(4)),holders=[];let attempt=0;
 t.after(()=>{for(const pid of holders)try{process.kill(pid,'SIGKILL');}catch{ /* Already stopped with its unit. */ }});
 // What the leftover holding the pipes is doing when the Host settles. waitForPipes stands for a Host that waits for the
 // pipes before it settles (the regression): the settling is held until the leftover has ended (by RuntimeMaxSec).
 const atSettle=async(timeout,waitForPipes)=>{
  const file=path.join(root,`holder-${++attempt}`);
  // The leftover inherits stdout and stderr, writes its pid and never ends by itself; neither does the provider child.
  const holder=`${publishSource(JSON.stringify(file),'String(process.pid)')};setInterval(()=>{},1000);`;
  const code=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(holder)}],{detached:true,stdio:['ignore','inherit','inherit']}).unref();setInterval(()=>{},1000);`;
  // order: whether the Host settled (rejected) before its `systemd-run` closed or its output pipes ended. It settles
  // synchronously on its deadline and destroys the pipes (no 'end' then), and the close comes later; a Host that waits for
  // the close, or for the EOF of stdout or stderr, before it settles has that event first.
  const seen=[],order=[],original=childProcess.spawn;
  childProcess.spawn=(command,...rest)=>{
   const p=original(command,...rest);
   if(command==='/usr/bin/systemd-run'){
    p.once('close',()=>order.push('close'));
    p.stdout.once('end',()=>order.push('stdout end'));p.stderr.once('end',()=>order.push('stderr end'));
    const destroy=p.stdin.destroy.bind(p.stdin);
    p.stdin.destroy=(...a)=>{
     if(!seen.length){
      const pid=fs.existsSync(file)?Number(fs.readFileSync(file,'utf8')):null;
      if(pid)holders.push(pid);
      for(const limit=Date.now()+WAIT_BOUND_MS;waitForPipes&&pid&&running(pid)&&Date.now()<limit;)Atomics.wait(pause,0,0,20);
      seen.push(pid===null?'not started':running(pid)?'running':'ended');
     }
     return destroy(...a);
    };
   }
   return p;
  };
  syncBuiltinESMExports();
  // Before its unit is started the Host may also fail at once (a slow `systemctl --user show` on a loaded machine
  // passes a short deadline): nothing is settled on the pipe then, and that is not the result either.
  let error;const started=performance.now();
  try{await runBoundedProcess(process.execPath,['-e',code],{env:{},input:'',timeout}).catch(e=>{order.push('settled');throw e;});}catch(e){error=e;}
  finally{childProcess.spawn=original;syncBuiltinESMExports();}
  // #2449: the probe of the user service is cut at min(5 s, the deadline) and then reports the service unavailable, as
  // a missing service does (the load case above). Only a failure before that limit, otherwise than on the deadline (no
  // user service, an unusable executable), is sure not to be the load: it fails the same way on every try, so it ends
  // the test at once instead of being tried again up to the bound. The time only tells the two apart; the 50 ms margin
  // covers a timer that fires before its limit (whole-millisecond loop time). A failure that is not the cut comes back
  // far below the limit (the probe is not found or refused at once).
  const probeLimit=Math.min(5000,timeout);
  if(!seen.length)return performance.now()-started>=probeLimit-50||/deadline/.test(String(error?.message))?'not started':`failed before its unit started (${String(error?.message)})`;
  if(!/deadline/.test(String(error?.message)))return `not settled on its deadline (${String(error?.message)})`;
  return settleObservation(order,seen[0]);
 };
 // A loaded machine may not have started the leftover by a short deadline, or may have run the Host's timer late; a
 // longer deadline is tried then, up to the bound for a hang. Every try failing so is a loaded machine or a regression.
 const observe=async waitForPipes=>{
  for(let i=0,end=Date.now()+WAIT_BOUND_MS;;i++){
   const seen=await atSettle([100,1000,10000,60000][Math.min(i,3)],waitForPipes);
   if(seen==='running'||seen.startsWith('settled after the ')||waitForPipes&&seen==='ended')return seen;
   assert.ok(!seen.startsWith('failed before its unit started'),seen);
   assert.ok(Date.now()<end,`no try in ${WAIT_BOUND_MS} ms settled on its deadline with the leftover started (last: ${seen}): a loaded machine, or a Host that does not settle on its deadline or waits for the inherited pipes`);
  }
 };
 assert.equal(await observe(false),'running','the Host must settle on its deadline, not wait for the inherited pipes to close');
 // Negative control: the same observation tells the regression (RuntimeMaxSec ends the leftover before the Host settles).
 assert.equal(await observe(true),'ended');
},{mayskip:true}));
Then(...nodeTest('split npm native runtime is narrowly included and cannot contain candidate state',undefined,t=>{
 const root=tempDir('asc-split-provider-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const workspace=path.join(root,'source'),runtime=path.join(root,'runtime'),pkg=path.join(root,'node_modules','@openai','codex');
 const native=path.join(root,'node_modules','@openai',`codex-${process.platform}-${process.arch}`);
 for(const dir of [workspace,runtime,path.join(pkg,'bin'),native])fs.mkdirSync(dir,{recursive:true});
 const binary=path.join(pkg,'bin','codex.js');fs.writeFileSync(binary,'fixture');fs.writeFileSync(path.join(path.dirname(path.dirname(binary)),'package.json'),JSON.stringify({name:'@openai/codex'}));
 fs.writeFileSync(path.join(native,'package.json'),JSON.stringify({name:`@openai/codex-${process.platform}-${process.arch}`,version:'0.0.0'}));
 const config=configuration({workspace,runtime,executable:binary,writable:false});
 const permissions=config.options.find(v=>v.startsWith('permissions.asc_minimal_agent.filesystem='));
 assert(permissions.includes(JSON.stringify(fs.realpathSync(native))+'="read"'));
 assert(!permissions.includes(JSON.stringify(path.join(root,'node_modules'))+'="read"'));
 for(const shared of ['/tmp','/private/tmp','/var/tmp','/private/var/tmp'])assert.equal(permissions.includes(JSON.stringify(shared)+'="deny"'),process.platform==='darwin');
 // The caller's own grants stay in the same table as the shared-temporary denial (the more specific path applies in Codex).
 assert(permissions.includes(JSON.stringify(fs.realpathSync(workspace))+'="read"')&&permissions.includes(JSON.stringify(fs.realpathSync(runtime))+'="write"'));
 assert.throws(()=>configuration({workspace:native,runtime,executable:binary,writable:true}),/overlaps/);
},{mayskip:false}));

Then(...nodeTest('network preflight rejects missing evidence and reachable sandbox',undefined,async()=>{
 const {assertNetworkPreflight}=await import('../../../src/agent-network-preflight.mjs');
 const good={positive:{completed:true,network:'connected'},positiveConnections:1,
  negative:{completed:true,network:'denied'},sandboxConnections:0};
 assertNetworkPreflight(good);
 for(const bad of [{...good,positiveConnections:0},{...good,negative:null},
  {...good,negative:{completed:true,network:'timeout'}},{...good,sandboxConnections:1},
  {...good,negative:{completed:true,network:'connected'}}])assert.throws(()=>assertNetworkPreflight(bad));
},{mayskip:false}));
Then(...nodeTest('real loopback test rejects unconfined command and accepts network namespace',
 {skip:process.platform!=='linux'||process.env.ASC_TEST_ISOLATION==='0'},async()=>{
 const {networkPreflight}=await import('../../../src/agent-network-preflight.mjs');
 const {runBoundedProcess}=await import('../../../src/restricted-agent.mjs');
 await assert.rejects(networkPreflight({executable:'/usr/bin/env',sandbox:[],env:{},run:runBoundedProcess}),/not established/);
 // The lifecycle service does not add a namespace; this is the tool isolation boundary.
 const result=await networkPreflight({executable:'/usr/bin/bwrap',sandbox:['--unshare-user','--unshare-net','--ro-bind','/','/','--'],env:{},run:runBoundedProcess});
 assert.equal(result.negative.network,'denied');assert.equal(result.sandboxConnections,0);
},{mayskip:true}));

Then(...nodeTest('OS identity does not reject execution or claim release acceptance',undefined,async()=>{
 const {executionHost}=await import('../../../src/execution-host.mjs');
 assert.equal(executionHost({platform:'linux',release:'6.8.0-generic',env:{}}).executionEligible,true);
 for(const [platform,release,env,kind] of [
  ['linux','5.15.153.1-microsoft-standard-WSL2',{},'wsl2'],
  ['linux','4.4.0-Microsoft',{},'wsl-unverified'],
  ['linux','6.8.0',{WSL_INTEROP:'/run/WSL/123_interop'},'wsl-unverified'],
  ['win32','10.0',{},'windows-native'],['darwin','24.0',{},'macos']]) {
  const value=executionHost({platform,release,env});assert.equal(value.kind,kind);assert.equal(value.executionEligible,true);
 }
},{mayskip:false}));

Then(...nodeTest('Controller termination stops Agent and detached descendants through the transient service cgroup',
 {skip:process.platform!=='linux'||process.env.ASC_TEST_ISOLATION==='0'},async t=>{
 const {once}=await import('node:events');
 const root=tempDir('asc-lifecycle-test-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const signal of ['SIGTERM','SIGKILL']){
  const ready=path.join(root,signal+'.ready'),driver=path.join(root,signal+'.mjs');
  // The readiness file appears only complete (#2449: published by a rename), so the wait never reads a file still empty
  const detached=`${publishSource(JSON.stringify(ready),"JSON.stringify({pid:process.pid,cgroup:require('node:fs').readFileSync('/proc/self/cgroup','utf8')})")};setInterval(()=>{},1000);`;
  const program=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(detached)}],{detached:true,stdio:'ignore'});setInterval(()=>{},1000);`;
  fs.writeFileSync(driver,`import {runBoundedProcess} from ${JSON.stringify(new URL('../src/restricted-agent.mjs',__origUrl).href)};await runBoundedProcess(process.execPath,['-e',${JSON.stringify(program)}],{env:{},input:'',timeout:${CHILD_BOUND_MS}});`);
  const {child:parent,output}=spawnPeer(process.execPath,[driver],{},path.join(root,signal+'.err'));let owned=[];
  try{
   // #2449: a Controller that ends first fails the wait at once with its exit and stderr
   await waitForFile(ready,{what:'detached Agent descendant did not start',peer:parent,output});
   const observed=JSON.parse(fs.readFileSync(ready,'utf8'));
   const group=observed.cgroup.split('\n').find(line=>line.startsWith('0::'))?.slice(3);
   assert(group&&/^asc-agent-[a-f0-9-]+\.service$/.test(path.basename(group)),'must observe the invocation service');
   owned=fs.readFileSync(path.join('/sys/fs/cgroup',group,'cgroup.procs'),'utf8').trim().split(/\s+/).map(Number).map(pid=>identify(pid));
   assert(owned.some(p=>p.pid===observed.pid)&&owned.length>=3,'must observe supervisor, provider and detached descendant');
   const exited=once(parent,'exit');assert(parent.kill(signal));await exited;
   // #2586: the result is the sample that ended the wait (with the state read), and X (being reaped) is ended as Z is.
   assert.deepEqual(await waitForEnd(owned),[],`owned descendants remain after ${signal}`);
  }finally{parent.kill('SIGKILL');for(const p of survivors(owned))try{process.kill(p.pid,'SIGKILL');}catch{ /* The child may already have exited; cleanup is best effort. */ }}
 }
},{mayskip:true}));


Then(...nodeTest('verification retains tracked control data but launches Codex outside candidate configuration',undefined,t=>{
 const root=tempDir('asc-verify-controls-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const workspace=path.join(root,'source'),runtime=path.join(root,'runtime'),binary=path.join(root,'provider','bin','codex.js');
 for(const dir of [workspace,runtime,path.dirname(binary)])fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(binary,'fixture');fs.writeFileSync(path.join(path.dirname(path.dirname(binary)),'package.json'),JSON.stringify({name:'@openai/codex'}));
 for(const dir of ['.codex','.agents']){fs.mkdirSync(path.join(workspace,dir));fs.writeFileSync(path.join(workspace,dir,'data'),'tracked');}
 assert.throws(()=>configuration({workspace,runtime,executable:binary,writable:true}),/Control directory/);
 const config=configuration({workspace,runtime,executable:binary,writable:true,purpose:'verification'});
 assert.equal(config.launchDirectory,fs.realpathSync(runtime));assert.notEqual(config.launchDirectory,config.root);
 assert.equal(fs.readFileSync(path.join(workspace,'.codex','data'),'utf8'),'tracked');
 fs.mkdirSync(path.join(workspace,'.git'));assert.throws(()=>configuration({workspace,runtime,executable:binary,writable:true,purpose:'verification'}),/Control directory/);
},{mayskip:false}));
