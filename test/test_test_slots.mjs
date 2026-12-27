// #2606: the machine-wide slot a test run takes (src/test-slots.mjs), and review-run's test inside it.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';import {setTimeout} from 'node:timers';import {fileURLToPath,pathToFileURL} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {testSlotLease,slotLock,slotSettings,slotDirectory,defaultSlots,processIdentity,HELD_ENV} from '../src/test-slots.mjs';
import {runVerification} from '../src/review-run.mjs';
import {localCheck} from '../src/local-check.mjs';
import {recheckTestGate} from '../src/host-session.mjs';
import {endedState,readStat} from '../src/proc-stat.mjs';

const MODULE=pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','src','test-slots.mjs')).href;
const scratch=t=>{const dir=tempDir('asc-test-slots-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
// The environment of a run outside any slot and outside node:test, with its own slot directory.
const machine=(dir,extra={})=>({ASC_TEST_SLOT_DIR:path.join(dir,'slots'),...extra});
const files=dir=>{try{return fs.readdirSync(dir).filter(n=>n.endsWith('.json'));}catch{return [];}};
// Waits (bounded) until check() is true; the bound is a failure, not a pass.
async function until(check,what,ms=60000){const end=Date.now()+ms;while(!check()){if(Date.now()>end)assert.fail(`not seen within ${ms} ms: ${typeof what==='function'?what():what}`);await new Promise(r=>setTimeout(r,50));}}

test('settings: the default is a quarter of the CPUs (at least 1); a value set and not valid stops; 0 turns the slots off',()=>{
 assert.equal(defaultSlots(8),2);assert.equal(defaultSlots(2),1);assert.equal(defaultSlots(1),1);assert.equal(defaultSlots(64),16);
 assert.deepEqual(slotSettings({},8),{slots:2,waitMs:2*60*60*1000});
 assert.deepEqual(slotSettings({ASC_TEST_SLOTS:'3',ASC_TEST_SLOT_WAIT_MS:'5000'},8),{slots:3,waitMs:5000});
 assert.equal(slotSettings({ASC_TEST_SLOTS:'0'},8).slots,0);
 // A CI job has its machine to itself: no slots by default, the setting still wins.
 assert.equal(slotSettings({CI:'true'},8).slots,0);assert.equal(slotSettings({CI:'1',ASC_TEST_SLOTS:'2'},8).slots,2);for(const off of ['false','FALSE','0',''])assert.equal(slotSettings({CI:off},8).slots,2,`CI=${off}`);
 for(const bad of [{ASC_TEST_SLOTS:'-1'},{ASC_TEST_SLOTS:'two'},{ASC_TEST_SLOTS:'257'},{ASC_TEST_SLOT_WAIT_MS:'10'},{ASC_TEST_SLOT_WAIT_MS:'1.5'}])
  assert.throws(()=>slotSettings(bad,8),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/環境変数ASC_TEST_SLOT/.test(e.message),JSON.stringify(bad));
});

test('a run inside a slot, inside node:test, or with the slots off takes none and waits for none',t=>{
 const dir=scratch(t);
 for(const [env,why] of [[machine(dir,{[HELD_ENV]:'/x/held.json'}),'nested'],[machine(dir,{NODE_TEST_CONTEXT:'child-v8'}),'node-test'],[machine(dir,{ASC_TEST_SLOTS:'0'}),'off']]){
  const lease=testSlotLease({env});assert.equal(lease.hold().skipped,why);assert.deepEqual(lease.env(),{});lease.release();
 }
 assert.equal(fs.existsSync(path.join(dir,'slots')),false,'no slot directory is made');
});

// Who may hold or free a slot: only this user. A directory others can write, or a link, is refused before any slot is read.
test('the slot directory is refused when it is a link or others can write it; a directory of this user only is used',{skip:process.platform==='win32'&&'no POSIX owner or mode on Windows'},t=>{
 const dir=scratch(t),own=path.join(dir,'own'),open=path.join(dir,'open'),link=path.join(dir,'link');
 assert.equal(slotDirectory({ASC_TEST_SLOT_DIR:own}),own);assert.equal(fs.statSync(own).mode&0o777,0o700);
 fs.mkdirSync(open);fs.chmodSync(open,0o777);fs.symlinkSync(own,link);
 for(const refused of [open,link]){
  assert.throws(()=>slotDirectory({ASC_TEST_SLOT_DIR:refused}),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/この利用者だけのdirectoryでない/.test(e.message),refused);
  assert.throws(()=>testSlotLease({env:{ASC_TEST_SLOT_DIR:refused,ASC_TEST_SLOTS:'1'}}).hold(),e=>e.code==='ASC_TEST_SLOT_SETTING');
 }
 fs.chmodSync(open,0o750);assert.throws(()=>slotDirectory({ASC_TEST_SLOT_DIR:open}),e=>e.code==='ASC_TEST_SLOT_SETTING','a group that can read it is refused too');
 assert.equal(fs.readdirSync(open).length,0,'nothing is written into a refused directory');
});

// A held file that cannot be read (not gone) is not taken for a free slot; one that is not JSON counts while new only.
test('a held file that cannot be read counts as held; an old one that is not JSON does not',{skip:(process.platform==='win32'||process.getuid?.()===0)&&'file modes do not stop reading here'},t=>{
 const dir=scratch(t),held=path.join(dir,'slots','held');fs.mkdirSync(held,{recursive:true,mode:0o700});fs.chmodSync(path.join(dir,'slots'),0o700);
 const unreadable=path.join(held,'unreadable.json');fs.writeFileSync(unreadable,'{}');fs.chmodSync(unreadable,0);
 const old=new Date(Date.now()-120000);fs.utimesSync(unreadable,old,old);t.after(()=>{try{fs.chmodSync(unreadable,0o600);}catch{/* gone */}});
 let clock=0;
 const waiting=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{}});
 assert.throws(()=>waiting.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT','an unreadable held file holds its slot');
 assert.ok(fs.existsSync(unreadable),'and it is not removed');
 fs.chmodSync(unreadable,0o600);fs.writeFileSync(unreadable,'{"pid":');fs.utimesSync(unreadable,old,old);
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1'})});assert.equal(lease.hold().active,1,'an old file that is not JSON frees its slot');lease.release();
 assert.equal(fs.existsSync(unreadable),false);
});

test('a held slot gives the test command the slot (and no parallelism: no runner reads one), and is freed on release',t=>{
 const dir=scratch(t),lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2'}),cpus:8});
 const info=lease.hold();
 assert.equal(info.skipped,null);assert.equal(info.slots,2);assert.equal(info.active,1);assert.equal(info.ahead,0);assert.equal('concurrency' in info,false);
 const env=lease.env();assert.ok(fs.existsSync(env[HELD_ENV]));assert.deepEqual(Object.keys(env),[HELD_ENV]);
 const second=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2'}),cpus:8}).hold();
 assert.equal(second.active,2);
 lease.release();assert.equal(fs.existsSync(env[HELD_ENV]),false);
 if(process.platform!=='win32')assert.equal(fs.statSync(path.join(dir,'slots')).mode&0o777,0o700);
});

// Completion criterion: three runs at once with two slots: never more than two test at once, the third waits and says so,
// and starts once one ends. Judged by what the runs wrote (order and overlap), not by durations.
test('three runs at once with two slots: two test, the third waits (with its place) and starts when one ends',async t=>{
 const dir=scratch(t),log=path.join(dir,'events'),release=path.join(dir,'release');fs.mkdirSync(log);
 const holder=path.join(dir,'holder.mjs');
 fs.writeFileSync(holder,`import fs from 'node:fs';import path from 'node:path';import {testSlotLease} from ${JSON.stringify(MODULE)};
const [log,release,id]=process.argv.slice(2);
const lease=testSlotLease({env:{ASC_TEST_SLOT_DIR:process.env.ASC_TEST_SLOT_DIR,ASC_TEST_SLOTS:'2'},pollMs:50,cpus:8});
const info=lease.hold();
fs.writeFileSync(path.join(log,'start-'+id),JSON.stringify(info));
while(!fs.existsSync(release+'-'+id))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
fs.writeFileSync(path.join(log,'end-'+id),'');lease.release();
`);
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('NODE_TEST')&&k!==HELD_ENV));
 const children=['a','b','c'].map(id=>{const c=spawn(process.execPath,[holder,log,release,id],{env:{...env,...machine(dir)},stdio:['ignore','ignore','pipe']});c.err='';c.stderr.on('data',d=>{c.err+=d;});c.done=new Promise(r=>c.on('exit',r));return c;});
 t.after(()=>{for(const c of children)c.kill('SIGKILL');});
 const started=()=>fs.readdirSync(log).filter(n=>n.startsWith('start-')).map(n=>n.slice(6));
 await until(()=>started().length>=2,'two runs holding a slot');
 const waiting=['a','b','c'].find(id=>!started().includes(id)),child=children[['a','b','c'].indexOf(waiting)];
 await until(()=>/ASC: 試験の枠を待っている（同じ機械で同時に試験を流す数2を、2本が使っている。前に0本。/.test(child.err),()=>`the waiting line of the third (stderr: ${child.err})`);
 assert.deepEqual(started().sort(),['a','b','c'].filter(id=>id!==waiting).sort(),'the third has not started while two hold the slots');
 const first=started()[0];fs.writeFileSync(`${release}-${first}`,'');
 await until(()=>started().includes(waiting),'the third starts once a slot is freed');
 assert.ok(fs.existsSync(path.join(log,`end-${first}`)),'it started after the first ended');
 const info=JSON.parse(fs.readFileSync(path.join(log,`start-${waiting}`),'utf8'));
 assert.equal(info.active,2);assert.ok(info.waitedMs>0);assert.match(child.err,/ASC: 試験の枠を取った（/);
 for(const id of ['a','b','c'])fs.writeFileSync(`${release}-${id}`,'');
 for(const c of children)assert.equal(await c.done,0,c.err);
 assert.deepEqual(files(path.join(dir,'slots','held')),[]);assert.deepEqual(files(path.join(dir,'slots','queue')),[]);
});

// Completion criterion: a holder that dies leaves no slot taken.
test('the slot of a run that was killed is taken by the next run',async t=>{
 const dir=scratch(t),holder=path.join(dir,'holder.mjs');
 fs.writeFileSync(holder,`import {testSlotLease} from ${JSON.stringify(MODULE)};
testSlotLease({env:{ASC_TEST_SLOT_DIR:process.env.ASC_TEST_SLOT_DIR,ASC_TEST_SLOTS:'1'}}).hold();
process.stdout.write('held\\n');setInterval(()=>{},1000);
`);
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('NODE_TEST')&&k!==HELD_ENV));
 const c=spawn(process.execPath,[holder],{env:{...env,...machine(dir)},stdio:['ignore','pipe','pipe']});let out='';c.stdout.on('data',d=>{out+=d;});
 const exited=new Promise(r=>c.on('exit',r));t.after(()=>c.kill('SIGKILL'));
 await until(()=>out.includes('held'),'the child holding the slot');
 assert.equal(files(path.join(dir,'slots','held')).length,1);
 c.kill('SIGKILL');await exited;
 // SIGKILL runs no exit handler: the file stays, and is read as the slot of a process that ended.
 assert.equal(files(path.join(dir,'slots','held')).length,1);
 const lines=[],lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'60000'}),pollMs:50,report:l=>lines.push(l)});
 const info=lease.hold();t.after(()=>lease.release());
 assert.equal(info.skipped,null);assert.equal(info.active,1);assert.deepEqual(lines,[],'it did not wait');
});

test('a slot file whose pid now names another process (a different start) is not a held slot; the right start is',t=>{
 const dir=scratch(t),own=processIdentity(process.pid);
 if(own===null)return t.skip('the start of a process cannot be read here');
 const held=path.join(dir,'slots','held');
 fs.mkdirSync(held,{recursive:true,mode:0o700});fs.chmodSync(path.join(dir,'slots'),0o700);
 fs.writeFileSync(path.join(held,'reused.json'),JSON.stringify({pid:process.pid,start:`not ${own}`}));
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1'}),pid:process.pid});
 assert.equal(lease.hold().active,1,'the file of an earlier process with this pid does not hold the slot');
 assert.equal(fs.existsSync(path.join(held,'reused.json')),false,'and it is removed');
 lease.release();
 // The same pid with its own start holds the slot: the next run waits, to its limit (a clock the test moves).
 fs.writeFileSync(path.join(held,'live.json'),JSON.stringify({pid:process.pid,start:own}));
 let clock=0;const lines=[];
 const waiting=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:400,report:l=>lines.push(l)});
 assert.throws(()=>waiting.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT'&&/試験の枠を0分1秒待っても取れなかった（同時に流す数1、試験中1本、前に0本。待つ上限0分1秒）。試験は実行していない。/.test(e.message));
 assert.match(lines[0],/試験の枠を待っている.*試験の中から起動したASCなら、外側のrunの枠を待っている。試験の環境にASC_TEST_SLOT_HELDを残すか、ASC_TEST_SLOTS=0を渡す。/,'the first line names the nested case');
 assert.deepEqual(files(path.join(dir,'slots','queue')),[],'the waiting run leaves no place in the queue');
});

function repo(t){
 const dir=scratch(t),g=(...a)=>{const p=spawnSync('git',['-C',dir,...a],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 g('init','-q');g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-q','--allow-empty','-m','x');
 return {dir,head:g('rev-parse','HEAD')};
}

test('review-run runs its test inside a slot: the test gets the slot, the report and record give the wait and the test time apart',t=>{
 const r=repo(t),seen=[],slots=scratch(t);
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'2'}),cpus:8});
 const run=(command,io)=>{seen.push(io.env);fs.writeSync(io.stdio[1],'ℹ tests 1\nℹ pass 1\nℹ fail 0\n');return {status:0,signal:null};};
 const v=runVerification({worktree:r.dir,base:'HEAD',head:r.head,o:{testCommand:'node --test'},config:null,run,decide:()=>null,slot:lease});
 assert.equal(v.ok,true,v.message);
 assert.equal(seen.length,1);assert.ok(seen[0][HELD_ENV]);assert.equal(seen[0].ASC_TEST_CONCURRENCY,undefined);
 assert.match(v.request[0],/成功（exit 0。ℹ tests 1、ℹ pass 1、ℹ fail 0。log: .*。試験\d+分\d+秒、試験の枠の待ち\d+分\d+秒（同時に流す数2、試験の開始時に1本）/);
 assert.match(v.shown,/^ASC review-run: test 成功（node --test。ℹ tests 1、ℹ pass 1、ℹ fail 0。試験\d+分\d+秒、試験の枠の待ち/);
 assert.ok(Number.isInteger(v.timing.slotWaitMs)&&v.timing.slotWaitMs>=0);assert.equal(v.timing.slots,2);assert.ok(Number.isInteger(v.timing.testMs));
 assert.deepEqual(files(path.join(slots,'slots','held')),[],'the slot is freed after the test');
});

test('review-run does not start its test past the wait for a slot, and says it is no test failure',t=>{
 const r=repo(t),slots=scratch(t),own=processIdentity(process.pid),held=path.join(slots,'slots','held');
 fs.mkdirSync(held,{recursive:true,mode:0o700});fs.chmodSync(path.join(slots,'slots'),0o700);
 fs.writeFileSync(path.join(held,'live.json'),JSON.stringify({pid:process.pid,start:own}));
 let clock=0,ran=0;
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{}});
 const v=runVerification({worktree:r.dir,base:'HEAD',head:r.head,o:{testCommand:'node --test'},config:null,run:()=>{ran++;return {status:0,signal:null};},decide:()=>null,slot:lease});
 assert.equal(ran,0);assert.equal(v.ok,false);
 assert.match(v.message,/^ASC review-run: test（node --test）を始めていない。試験の枠を0分1秒待っても取れなかった（.*testの失敗ではない。Reviewerを起動していない。$/);
});

// Completion criterion, through review-run's own wiring (no lease given: the one review-run takes from the environment):
// three runs at once with two slots, each a real test command in its own process group.
test('three review-run verifications at once with two slots: two tests run, the third starts after one ends',async t=>{
 const dir=scratch(t),log=path.join(dir,'events'),release=path.join(dir,'release');fs.mkdirSync(log);
 const marker=path.join(dir,'marker.mjs'),runner=path.join(dir,'runner.mjs');
 fs.writeFileSync(marker,`import fs from 'node:fs';import path from 'node:path';
const [log,release,id]=process.argv.slice(2);
fs.writeFileSync(path.join(log,'start-'+id),JSON.stringify({held:process.env.ASC_TEST_SLOT_HELD??null,concurrency:process.env.ASC_TEST_CONCURRENCY??null}));
while(!fs.existsSync(release+'-'+id))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
fs.writeFileSync(path.join(log,'end-'+id),'');console.log('ℹ tests 1');console.log('ℹ pass 1');console.log('ℹ fail 0');
`);
 fs.writeFileSync(runner,`import {runVerification} from ${JSON.stringify(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','src','review-run.mjs')).href)};
const [worktree,head,command]=process.argv.slice(2);
const v=runVerification({worktree,base:'HEAD',head,o:{testCommand:command},config:null,decide:()=>null});
process.stdout.write(JSON.stringify({ok:v.ok,message:v.message??null,timing:v.timing??null,shown:v.shown??null}));
`);
 const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('NODE_TEST')&&!k.startsWith('ASC_TEST_'))),...machine(dir,{ASC_TEST_SLOTS:'2'})};
 const ids=['a','b','c'],repos=ids.map(()=>repo(t));
 const children=ids.map((id,i)=>{
  const command=[process.execPath,marker,log,release,id].map(a=>JSON.stringify(a)).join(' ');
  const c=spawn(process.execPath,[runner,repos[i].dir,repos[i].head,command],{env,stdio:['ignore','pipe','pipe']});
  c.out='';c.err='';c.stdout.on('data',d=>{c.out+=d;});c.stderr.on('data',d=>{c.err+=d;});c.done=new Promise(r=>c.on('exit',r));return c;});
 t.after(()=>{for(const c of children)c.kill('SIGKILL');for(const id of ids)try{fs.writeFileSync(`${release}-${id}`,'');}catch{/* gone */}});
 const started=()=>fs.readdirSync(log).filter(n=>n.startsWith('start-')).map(n=>n.slice(6));
 await until(()=>started().length>=2,'two tests running');
 const waiting=ids.find(id=>!started().includes(id)),child=children[ids.indexOf(waiting)];
 await until(()=>/ASC: 試験の枠を待っている（同じ機械で同時に試験を流す数2を、2本が使っている。/.test(child.err),()=>`the waiting line of the third (stderr: ${child.err})`);
 assert.equal(started().length,2,'no third test while two hold the slots');
 for(const id of started()){const seen=JSON.parse(fs.readFileSync(path.join(log,`start-${id}`),'utf8'));assert.ok(seen.held,'the test runs with the slot it is in');assert.equal(seen.concurrency,null);}
 const first=started()[0];fs.writeFileSync(`${release}-${first}`,'');
 await until(()=>started().includes(waiting),'the third test starts once a slot is freed');
 assert.ok(fs.existsSync(path.join(log,`end-${first}`)));
 for(const id of ids)fs.writeFileSync(`${release}-${id}`,'');
 for(const c of children)assert.equal(await c.done,0,c.err);
 const results=children.map(c=>JSON.parse(c.out));
 for(const r of results){assert.equal(r.ok,true,r.message);assert.match(r.shown,/試験の枠の待ち\d+分\d+秒（同時に流す数2/);}
 assert.ok(results[ids.indexOf(waiting)].timing.slotWaitMs>0,'the wait of the third is recorded');
 assert.deepEqual(files(path.join(dir,'slots','held')),[]);
});

// A run whose lock was broken (it held it past the stale bound) does not remove the lock the breaker took, and a
// breaker that judged one lock stale does not remove a newer one that took its place.
test('the lock: only the judged lock is removed, by its owner or by a breaker',t=>{
 const dir=scratch(t),lock=path.join(dir,'lock.json'),a=slotLock(dir,{pid:process.pid}),b=slotLock(dir,{pid:process.pid});
 assert.equal(a.tryLock(),true);assert.equal(b.tryLock(),false,'held by a (its owner runs and it is fresh)');
 // b breaks a's lock (as after LOCK_STALE_MS) and takes its own; a's unlock then leaves b's.
 fs.unlinkSync(lock);assert.equal(b.tryLock(),true);const taken=fs.readFileSync(lock,'utf8');
 a.unlock();assert.equal(fs.readFileSync(lock,'utf8'),taken,"a's unlock leaves b's lock");
 b.unlock();assert.equal(fs.existsSync(lock),false);
 // A lock of an ended owner is broken by the next try, and taken by the one after.
 fs.writeFileSync(lock,JSON.stringify({pid:2147483646,token:'dead'}));
 assert.equal(a.tryLock(),false);assert.equal(fs.existsSync(lock),false,'broken');assert.equal(a.tryLock(),true);a.unlock();
 // A lock whose owner runs is never broken, however old (the owner may only be paused).
 const late=slotLock(dir,{pid:process.pid,now:()=>Date.now()+120000});
 fs.writeFileSync(lock,JSON.stringify({pid:process.pid,token:'live'}));
 assert.equal(late.tryLock(),false);assert.equal(JSON.parse(fs.readFileSync(lock,'utf8')).token,'live','an old lock of a running owner stays');
 // An old lock whose owner's pid now names another process (another start) is broken; a new one is not read for it.
 fs.writeFileSync(lock,JSON.stringify({pid:process.pid,start:'not this process',token:'reused'}));
 const fresh=slotLock(dir,{pid:process.pid,identity:()=>assert.fail('a fresh lock is not probed')});
 assert.equal(fresh.tryLock(),false);assert.equal(JSON.parse(fs.readFileSync(lock,'utf8')).token,'reused','a fresh lock of a running pid stays');
 const lateRead=slotLock(dir,{pid:process.pid,now:()=>Date.now()+120000,identity:()=>'this process'});
 assert.equal(lateRead.tryLock(),false);assert.equal(fs.existsSync(lock),false,'an old lock of a reused pid is broken');
 // A breaker whose judged lock (of an ended owner) was replaced by a newer one before it moved it leaves the newer one.
 fs.writeFileSync(lock,JSON.stringify({pid:2147483646,token:'new'}));
 const real=fs.renameSync;let swapped=false;
 fs.renameSync=(from,to)=>{if(!swapped&&from===lock){swapped=true;real(from,to);/* between its read and its move, the judged lock was replaced by a newer one */fs.writeFileSync(to,JSON.stringify({pid:process.pid,token:'newer'}));return;}return real(from,to);};
 try{assert.equal(late.tryLock(),false);}finally{fs.renameSync=real;}
 assert.equal(JSON.parse(fs.readFileSync(lock,'utf8')).token,'newer','the lock that was not judged is put back');
});

// The repo whose base declares the test command (local-check and the re-check gate read light-path.json).
function declaredRepo(t,argv){
 const dir=scratch(t),g=(...a)=>{const p=spawnSync('git',['-C',dir,...a],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 g('init','-q');fs.mkdirSync(path.join(dir,'.agent-skill-chain'));
 fs.writeFileSync(path.join(dir,'.agent-skill-chain','light-path.json'),JSON.stringify({enabled:false,testCommand:argv}));
 g('add','-A');g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-q','-m','x');
 return {dir,head:g('rev-parse','HEAD')};
}
const probeScript=(t,out)=>{const file=path.join(scratch(t),'probe.mjs');fs.writeFileSync(file,`import fs from 'node:fs';fs.writeFileSync(${JSON.stringify(out)},JSON.stringify({held:process.env.ASC_TEST_SLOT_HELD??null,concurrency:process.env.ASC_TEST_CONCURRENCY??null}));console.log('ℹ tests 1');`);return file;};
// A lease that waits past its limit: one live holder (this process) of the only slot, and a clock the test moves.
function pastWait(t){
 const dir=scratch(t),held=path.join(dir,'slots','held');fs.mkdirSync(held,{recursive:true,mode:0o700});fs.chmodSync(path.join(dir,'slots'),0o700);
 fs.writeFileSync(path.join(held,'live.json'),JSON.stringify({pid:process.pid,start:processIdentity(process.pid)}));
 let clock=0;return testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{}});
}

test('local-check runs its test inside a slot (the test gets it; the record has the wait and the test time) and does not start past the wait',t=>{
 const out=path.join(scratch(t),'seen.json'),r=declaredRepo(t,[process.execPath,probeScript(t,out)]),slots=scratch(t);
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'2'}),cpus:8});
 const result=localCheck(r.dir,{head:r.head,base:r.head,decide:()=>null,slot:lease});
 assert.equal(result.passed,true,JSON.stringify(result));
 const seen=JSON.parse(fs.readFileSync(out,'utf8'));assert.ok(seen.held);assert.equal(seen.concurrency,null);
 assert.ok(Number.isInteger(result.slotWaitMs)&&result.slotWaitMs>=0);assert.ok(Number.isInteger(result.testMs)&&result.testMs>=0);
 const record=JSON.parse(fs.readFileSync(result.evidence,'utf8'));assert.equal(record.slotWaitMs,result.slotWaitMs);assert.equal(record.testMs,result.testMs);
 assert.deepEqual(files(path.join(slots,'slots','held')),[],'the slot is freed');
 fs.rmSync(out);
 assert.throws(()=>localCheck(r.dir,{head:r.head,base:r.head,decide:()=>null,slot:pastWait(t)}),/^Error: local-check: 試験の枠を0分1秒待っても取れなかった.*試験は実行していない。/);
 assert.equal(fs.existsSync(out),false,'the test did not run');
});

// local-check runs its test in a process group of its own (src/test-process-group.mjs): a process the test leaves behind
// does not go on beside the next run's test once local-check has ended and its slot is free.
test('local-check ends the processes its test leaves behind',{skip:process.platform==='win32'&&'no process groups'},t=>{
 const work=scratch(t),pidFile=path.join(work,'left.pid'),script=path.join(work,'leaves.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';import {spawn} from 'node:child_process';
const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});c.unref();fs.writeFileSync(${JSON.stringify(pidFile)},String(c.pid));console.log('ℹ tests 1');`);
 const r=declaredRepo(t,[process.execPath,script]);
 const result=localCheck(r.dir,{head:r.head,base:r.head,decide:()=>null,slot:testSlotLease({env:machine(scratch(t),{ASC_TEST_SLOTS:'0'})})});
 const left=Number(fs.readFileSync(pidFile,'utf8'));t.after(()=>{try{process.kill(left,'SIGKILL');}catch{/* ended */}});
 assert.equal(result.passed,true,JSON.stringify(result));
 // Ended: ESRCH, or on Linux a zombie not yet reaped (an orphan under a PID 1 or a subreaper that does not reap).
 const ended=()=>{try{process.kill(left,0);}catch(error){return error.code==='ESRCH';}return process.platform==='linux'&&endedState(readStat(`/proc/${left}/stat`)?.state);};
 const until=Date.now()+5000;while(!ended()&&Date.now()<until)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
 assert.equal(ended(),true,`the process the test left (${left}) must have ended with local-check's test`);
});

test("host-session's re-check gate runs the declared test inside a slot, and past the wait stops before it without using the re-check",async t=>{
 const out=path.join(scratch(t),'seen.json'),r=declaredRepo(t,[process.execPath,probeScript(t,out)]),slots=scratch(t);
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'2'}),cpus:8});
 const ran=await recheckTestGate({targetDirectory:r.dir,targetHead:r.head,decide:()=>null,slot:lease});
 assert.equal(ran.ran,true);assert.ok(Number.isInteger(ran.timing.testMs)&&Number.isInteger(ran.timing.slotWaitMs));assert.equal(ran.timing.slots,2);assert.equal(ran.timing.activeAtStart,1);const seen=JSON.parse(fs.readFileSync(out,'utf8'));assert.ok(seen.held);assert.equal(seen.concurrency,null);
 assert.deepEqual(files(path.join(slots,'slots','held')),[],'the slot is freed');
 fs.rmSync(out);
 await assert.rejects(recheckTestGate({targetDirectory:r.dir,targetHead:r.head,decide:()=>null,slot:pastWait(t)}),/再確認を起動していない。宣言されたtest（.*）を始めていない。試験の枠を0分1秒待っても取れなかった.*再確認の回数は消費していない。/);
 assert.equal(fs.existsSync(out),false,'the test did not run');
});

// A holder that ended and is not yet reaped (a zombie: kill(pid,0) still answers) holds no slot (Linux reads its state).
test('the slot of a holder that ended but is not reaped yet is taken by the next run',{skip:process.platform!=='linux'&&'the state of an unreaped process is read from /proc'},async t=>{
 const dir=scratch(t),holder=path.join(dir,'holder.mjs'),pidFile=path.join(dir,'pid');
 fs.writeFileSync(holder,`import fs from 'node:fs';import {testSlotLease} from ${JSON.stringify(MODULE)};
testSlotLease({env:{ASC_TEST_SLOT_DIR:process.env.ASC_TEST_SLOT_DIR,ASC_TEST_SLOTS:'1'}}).hold();
fs.writeFileSync(${JSON.stringify(pidFile)},String(process.pid));process.kill(process.pid,'SIGKILL');
`);
 // The holder's parent is a sleep (exec replaces the shell), which never reaps it.
 const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('NODE_TEST')&&k!==HELD_ENV)),...machine(dir)};
 const parent=spawn('sh',['-c',`${JSON.stringify(process.execPath)} ${JSON.stringify(holder)} & exec sleep 60`],{env,stdio:'ignore'});
 t.after(()=>parent.kill('SIGKILL'));
 await until(()=>fs.existsSync(pidFile)&&fs.readFileSync(pidFile,'utf8')!=='','the holder taking the slot');
 const pid=Number(fs.readFileSync(pidFile,'utf8'));
 await until(()=>{try{return /\)\s+[ZX]\s/.test(fs.readFileSync(`/proc/${pid}/stat`,'utf8'));}catch{return false;}},'the holder ended and unreaped');
 assert.doesNotThrow(()=>process.kill(pid,0),'kill(pid,0) still answers for it');
 const lines=[],lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'60000'}),pollMs:50,report:l=>lines.push(l)});
 const info=lease.hold();t.after(()=>lease.release());
 assert.equal(info.active,1);assert.deepEqual(lines,[],'it did not wait');
});

// A slot that comes free only after the limit is not taken: the test does not start past the wait it was given.
test('a slot freed after the wait limit is not taken; the run stops instead',t=>{
 const dir=scratch(t),held=path.join(dir,'slots','held');fs.mkdirSync(held,{recursive:true,mode:0o700});fs.chmodSync(path.join(dir,'slots'),0o700);
 const live=path.join(held,'live.json');fs.writeFileSync(live,JSON.stringify({pid:process.pid,start:processIdentity(process.pid)}));
 let clock=0;
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:()=>{clock+=1100;fs.rmSync(live,{force:true});},pollMs:1100,report:()=>{}});
 assert.throws(()=>lease.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT');
 assert.deepEqual(files(held),[],'no slot was taken');
});

// The limit is checked again under the lock: a run whose lock and count take it past the limit takes no slot.
test('a run past the limit while it held the lock takes no slot',t=>{
 const dir=scratch(t),lock=path.join(dir,'slots','lock.json');let past=false;
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>{if(fs.existsSync(lock))past=true;return past?5000:0;},sleep:()=>{},pollMs:1,report:()=>{}});
 assert.throws(()=>lease.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT');
 assert.deepEqual(files(path.join(dir,'slots','held')),[],'no slot was taken');
});

// A slot directory that cannot be listed stops the run (it is not read as empty, which would wait past any limit).
test('a queue that cannot be listed stops the run',{skip:(process.platform==='win32'||process.getuid?.()===0)&&'no mode bits that refuse the owner'},t=>{
 const dir=scratch(t),queue=path.join(dir,'slots','queue');slotDirectory(machine(dir));fs.chmodSync(queue,0o300);
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),pollMs:1,report:()=>{}});
 // The mode is put back before the scratch directory is removed.
 try{assert.throws(()=>lease.hold(),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/読めない（EACCES）/.test(e.message));}finally{fs.chmodSync(queue,0o700);}
});
