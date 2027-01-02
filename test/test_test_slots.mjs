// #2606: the machine-wide slot a test run takes (src/test-slots.mjs), and review-run's test inside it.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';import {setTimeout} from 'node:timers';import {fileURLToPath,pathToFileURL} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {testSlotLease,slotSettings,slotDirectory,processIdentity,HELD_ENV} from '../src/test-slots.mjs';
import {runVerification,reviewStateDir} from '../src/review-run.mjs';
import {localCheck} from '../src/local-check.mjs';
import {recheckTestGate} from '../src/host-session.mjs';
import {endedState,readStat} from '../src/proc-stat.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const MODULE=pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','src','test-slots.mjs')).href;
const scratch=t=>{const dir=tempDir('asc-test-slots-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
// The environment of a run outside any slot and outside node:test, with its own slot directory.
const machine=(dir,extra={})=>({ASC_TEST_SLOT_DIR:path.join(dir,'slots'),...extra});
const files=dir=>{try{return fs.readdirSync(dir).filter(n=>n.endsWith('.json'));}catch{return [];}};
// The records of the slots held in the slot directory of scratch dir (slot-<n>/<token>.json), and of the runs waiting.
const holders=dir=>{const root=path.join(dir,'slots');let names;try{names=fs.readdirSync(root);}catch{return [];}return names.filter(n=>n.startsWith('slot-')).flatMap(n=>files(path.join(root,n)).map(f=>`${n}/${f}`));};
const waiters=dir=>files(path.join(dir,'slots','waiting'));
// A record put in the slot n as a holder would (slot-<n>/<name>.json), in a slot directory made as the runs make it.
const plant=(dir,n,name,record)=>{slotDirectory(machine(dir));const slot=path.join(dir,'slots',`slot-${n}`);fs.mkdirSync(slot,{recursive:true,mode:0o700});const file=path.join(slot,`${name}.json`);fs.writeFileSync(file,typeof record==='string'?record:JSON.stringify(record));return file;};
// Waits (bounded) until check() is true; the bound is a failure, not a pass.
async function until(check,what,ms=60000){const end=Date.now()+ms;while(!check()){if(Date.now()>end)assert.fail(`not seen within ${ms} ms: ${typeof what==='function'?what():what}`);await new Promise(r=>setTimeout(r,50));}}

// The slots are off unless the user turns them on (measured: no fewer failures, a longer total).
test('settings: the slots are off by default (in CI too); a number turns them on; a value set and not valid stops',t=>{
 assert.deepEqual(slotSettings({}),{slots:0,waitMs:2*60*60*1000});
 assert.equal(slotSettings({CI:'true'}).slots,0);assert.equal(slotSettings({CI:'1',ASC_TEST_SLOTS:'2'}).slots,2);
 assert.deepEqual(slotSettings({ASC_TEST_SLOTS:'3',ASC_TEST_SLOT_WAIT_MS:'5000'}),{slots:3,waitMs:5000});
 assert.equal(slotSettings({ASC_TEST_SLOTS:'0'}).slots,0);
 // Nothing set: the run takes no slot and makes no slot directory.
 const dir=scratch(t);assert.equal(testSlotLease({env:machine(dir)}).hold().skipped,'off');assert.equal(fs.existsSync(path.join(dir,'slots')),false);
 for(const bad of [{ASC_TEST_SLOTS:'-1'},{ASC_TEST_SLOTS:'two'},{ASC_TEST_SLOTS:'257'},{ASC_TEST_SLOT_WAIT_MS:'10'},{ASC_TEST_SLOT_WAIT_MS:'1.5'}])
  assert.throws(()=>slotSettings(bad),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/環境変数ASC_TEST_SLOT/.test(e.message),JSON.stringify(bad));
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

// A record that cannot be read (a permission error) or is not a record holds its slot and is never removed: its holder
// may be alive.
test('a slot record that cannot be read, or is not a record, counts as held and stays',{skip:(process.platform==='win32'||process.getuid?.()===0)&&'file modes do not stop reading here'},t=>{
 const dir=scratch(t),unreadable=plant(dir,1,'unreadable',{pid:2147483646});fs.chmodSync(unreadable,0);
 t.after(()=>{try{fs.chmodSync(unreadable,0o600);}catch{/* gone */}});
 const past=()=>{let clock=0;return testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{}});};
 assert.throws(()=>past().hold(),e=>e.code==='ASC_TEST_SLOT_WAIT','an unreadable record holds its slot');
 assert.ok(fs.existsSync(unreadable),'and it is not removed');
 fs.chmodSync(unreadable,0o600);fs.writeFileSync(unreadable,'{"pid":');
 assert.throws(()=>past().hold(),e=>e.code==='ASC_TEST_SLOT_WAIT','a file that is not a record holds its slot');
 assert.ok(fs.existsSync(unreadable));
 assert.deepEqual(waiters(dir),[],'the runs that waited leave no marker');
});

test('a held slot gives the test command the slot (and no parallelism: no runner reads one), and is freed on release',t=>{
 const dir=scratch(t),lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2'})});
 const info=lease.hold();
 assert.equal(info.skipped,null);assert.equal(info.slots,2);assert.equal(info.active,1);assert.equal(info.waiting,0);assert.equal('concurrency' in info,false);
 const env=lease.env();assert.ok(fs.existsSync(env[HELD_ENV]));assert.deepEqual(Object.keys(env),[HELD_ENV]);
 const second=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2'})}).hold();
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
const lease=testSlotLease({env:{ASC_TEST_SLOT_DIR:process.env.ASC_TEST_SLOT_DIR,ASC_TEST_SLOTS:'2'},pollMs:50});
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
 await until(()=>/ASC: 試験の枠を待っている（同じ機械で同時に試験を流す数2を、2本が使っている。ほかに待っているrun0本。空いた枠は先に見つけたrunが取る（順番は決めない）。/.test(child.err),()=>`the waiting line of the third (stderr: ${child.err})`);
 assert.deepEqual(started().sort(),['a','b','c'].filter(id=>id!==waiting).sort(),'the third has not started while two hold the slots');
 const first=started()[0];fs.writeFileSync(`${release}-${first}`,'');
 await until(()=>started().includes(waiting),'the third starts once a slot is freed');
 assert.ok(fs.existsSync(path.join(log,`end-${first}`)),'it started after the first ended');
 const info=JSON.parse(fs.readFileSync(path.join(log,`start-${waiting}`),'utf8'));
 assert.equal(info.active,2);assert.ok(info.waitedMs>0);
 // The start file can be seen before the child's stderr reaches this process (a pipe): wait for the line, do not race it.
 await until(()=>/ASC: 試験の枠を取った（/.test(child.err),()=>`the line of the third that it took a slot (stderr: ${child.err})`);
 for(const id of ['a','b','c'])fs.writeFileSync(`${release}-${id}`,'');
 for(const c of children)assert.equal(await c.done,0,c.err);
 assert.deepEqual(holders(dir),[]);assert.deepEqual(waiters(dir),[]);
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
 assert.equal(holders(dir).length,1);
 c.kill('SIGKILL');await exited;
 // SIGKILL runs no exit handler: the file stays, and is read as the slot of a process that ended.
 assert.equal(holders(dir).length,1);
 const lines=[],lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'60000'}),pollMs:50,report:l=>lines.push(l)});
 const info=lease.hold();t.after(()=>lease.release());
 assert.equal(info.skipped,null);assert.equal(info.active,1);assert.deepEqual(lines,[],'it did not wait');
});

test('a slot record whose pid now names another process (a different start) is not a held slot; the right start is',t=>{
 const dir=scratch(t),own=processIdentity(process.pid);
 if(own===null)return t.skip('the start of a process cannot be read here');
 const reused=plant(dir,1,'reused',{pid:process.pid,start:`not ${own}`,token:'reused'});
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1'}),pid:process.pid});
 assert.equal(lease.hold().active,1,'the record of an earlier process with this pid does not hold the slot');
 assert.equal(fs.existsSync(reused),false,'and it is removed');
 lease.release();assert.deepEqual(holders(dir),[]);
 // The same pid with its own start holds the slot: the next run waits, to its limit (a clock the test moves).
 plant(dir,1,'live',{pid:process.pid,start:own,token:'live'});
 let clock=0;const lines=[];
 const waiting=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:400,report:l=>lines.push(l)});
 assert.throws(()=>waiting.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT'&&/試験の枠を0分1秒待っても取れなかった（同時に流す数1、試験中1本、ほかに待っているrun0本。待つ上限0分1秒）。試験は実行していない。/.test(e.message));
 assert.match(lines[0],/試験の枠を待っている.*試験の中から起動したASCなら、外側のrunの枠を待っている。試験の環境にASC_TEST_SLOT_HELDを残すか、ASC_TEST_SLOTS=0を渡す。/,'the first line names the nested case');
 assert.deepEqual(waiters(dir),[],'the waiting run leaves no marker');
 assert.deepEqual(fs.readdirSync(path.join(dir,'slots')).filter(n=>n.startsWith('pending-')),[],'nor the directory it prepared');
});

function repo(t){
 const dir=scratch(t),g=(...a)=>{const p=spawnSync('git',['-C',dir,...a],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 g('init','-q');g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-q','--allow-empty','-m','x');
 return {dir,head:g('rev-parse','HEAD')};
}

test('review-run runs its test inside a slot: the test gets the slot, the report and record give the wait and the test time apart',t=>{
 const r=repo(t),seen=[],slots=scratch(t);
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'2'})});
 const run=(command,io)=>{seen.push(io.env);fs.writeSync(io.stdio[1],'ℹ tests 1\nℹ pass 1\nℹ fail 0\n');return {status:0,signal:null};};
 const v=runVerification({worktree:r.dir,base:'HEAD',head:r.head,o:{testCommand:'node --test'},config:null,run,decide:()=>null,slot:lease});
 assert.equal(v.ok,true,v.message);
 assert.equal(seen.length,1);assert.ok(seen[0][HELD_ENV]);assert.equal(seen[0].ASC_TEST_CONCURRENCY,undefined);
 assert.match(v.request[0],/成功（exit 0。ℹ tests 1、ℹ pass 1、ℹ fail 0。log: .*。試験\d+分\d+秒、試験の枠の待ち\d+分\d+秒（同時に流す数2、試験の開始時に1本）/);
 assert.match(v.shown,/^ASC review-run: test 成功（node --test。ℹ tests 1、ℹ pass 1、ℹ fail 0。試験\d+分\d+秒、試験の枠の待ち/);
 assert.ok(Number.isInteger(v.timing.slotWaitMs)&&v.timing.slotWaitMs>=0);assert.equal(v.timing.slots,2);assert.ok(Number.isInteger(v.timing.testMs));
 assert.deepEqual(holders(slots),[],'the slot is freed after the test');
});

test('review-run does not start its test past the wait for a slot, and says it is no test failure',t=>{
 const r=repo(t),slots=scratch(t);
 plant(slots,1,'live',{pid:process.pid,start:processIdentity(process.pid)});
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
 assert.deepEqual(holders(dir),[]);
});

// A run that judged a holder ended removes that holder's record only, by its name: when another run removed it and a
// third took the slot in between (the judgement and the removal are apart, by the start-time probe), the third's record
// stays and the slot is not held twice. Before, the slot was one name: the late removal took the third's slot away.
test('a late removal of an ended holder leaves the record of the run that took the slot since',t=>{
 const dir=scratch(t),dead=plant(dir,1,'dead',{pid:2147483646,token:'dead'});
 const third=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1'})});
 const real=fs.unlinkSync;let swapped=false;
 fs.unlinkSync=file=>{
  if(!swapped&&file===dead){
   swapped=true;
   // Between the judgement and this removal: another run removed the ended holder's record, and a third took the slot.
   real(file);fs.rmdirSync(path.dirname(file));third.hold();
  }
  return real(file);
 };
 let clock=0,waited;
 try{waited=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{}});
  assert.throws(()=>waited.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT','the late run does not take the slot the third holds');}
 finally{fs.unlinkSync=real;}
 assert.equal(swapped,true,'the removal of the ended holder was reached');
 const held=holders(dir);assert.equal(held.length,1,held.join());
 assert.equal(path.join(dir,'slots',held[0]),third.env()[HELD_ENV],"the third's record stays");
 third.release();assert.deepEqual(holders(dir),[]);
});

// Many runs at once for two slots, some killed while they hold one (the others then remove their records): never more
// than two hold a slot at once. Each run marks itself (a file named with its pid) after it takes a slot and unmarks
// before it frees it, and counts the marks of live runs: the last of three that held at once would count three.
test('runs racing for two slots, some killed holding one: never more than two hold at once',{skip:process.platform==='win32'&&'SIGKILL of a child'},async t=>{
 const dir=scratch(t),marks=path.join(dir,'marks'),over=path.join(dir,'over');fs.mkdirSync(marks);
 const racer=path.join(dir,'racer.mjs');
 fs.writeFileSync(racer,`import fs from 'node:fs';import path from 'node:path';import {testSlotLease} from ${JSON.stringify(MODULE)};
const [marks,over,rounds,victim]=process.argv.slice(2);
import {spawnSync} from 'node:child_process';
// A killed run is a zombie until the test reaps it, and kill(pid,0) still answers for it: read its state (here, not
// through the module under test) and do not count a zombie, whose slot the others may rightly take.
const state=pid=>{if(process.platform==='linux'){try{return fs.readFileSync('/proc/'+pid+'/stat','utf8').replace(/^.*\\) /s,'')[0];}catch{return '-';}}
 // Only ps's own answer that the process is gone (status 1) reads as gone; ps that could not run (status null) says
 // nothing, and the run counts as live, so a failed ps never hides an overlap.
 const ps=spawnSync('ps',['-o','stat=','-p',String(pid)],{encoding:'utf8'});return ps.status===1?'-':ps.status===0?ps.stdout.trim()[0]||'?':'?';};
const live=pid=>{try{process.kill(pid,0);}catch(e){if(e.code!=='EPERM')return false;}return !['Z','X','-'].includes(state(pid));};
const nap=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
for(let i=0;i<Number(rounds);i++){
 const lease=testSlotLease({env:{ASC_TEST_SLOT_DIR:process.env.ASC_TEST_SLOT_DIR,ASC_TEST_SLOTS:'2'},pollMs:5,report:()=>{}});
 lease.hold();
 const mine=path.join(marks,String(process.pid));fs.writeFileSync(mine,'');
 const holding=fs.readdirSync(marks).filter(n=>live(Number(n)));
 if(holding.length>2)fs.writeFileSync(over+'-'+process.pid,holding.map(n=>n+':'+state(Number(n))).join(' '));
 if(victim==='1'&&i===Number(rounds)-1)process.kill(process.pid,'SIGKILL');
 nap(5+Math.floor(Math.random()*20));
 fs.unlinkSync(mine);lease.release();
}
`);
 const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('NODE_TEST')&&!k.startsWith('ASC_TEST_'))),...machine(dir)};
 const children=Array.from({length:6},(_,i)=>{const c=spawn(process.execPath,[racer,marks,over,'4',i<2?'1':'0'],{env,stdio:['ignore','ignore','pipe']});c.err='';c.stderr.on('data',d=>{c.err+=d;});c.done=new Promise(r=>c.on('exit',(code,signal)=>r({code,signal})));return c;});
 t.after(()=>{for(const c of children)c.kill('SIGKILL');});
 const ends=await Promise.race([Promise.all(children.map(c=>c.done)),new Promise(r=>setTimeout(()=>r(null),90000))]);
 assert.ok(ends,'the racers ended within 90 s');
 ends.forEach((end,i)=>assert.deepEqual(end,i<2?{code:null,signal:'SIGKILL'}:{code:0,signal:null},children[i].err));
 const seen=fs.readdirSync(dir).filter(n=>n.startsWith('over-')).map(n=>fs.readFileSync(path.join(dir,n),'utf8'));
 assert.deepEqual(seen,[],'more than two held a slot at once');
 // The killed runs left their records; the next run removes them and takes a slot at once.
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2'}),report:()=>assert.fail('it waited')});
 assert.equal(lease.hold().active,1);lease.release();
 assert.deepEqual(holders(dir),[]);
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
 const dir=scratch(t);plant(dir,1,'live',{pid:process.pid,start:processIdentity(process.pid)});
 let clock=0;return testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{}});
}

test('local-check runs its test inside a slot (the test gets it; the record has the wait and the test time) and does not start past the wait',t=>{
 const out=path.join(scratch(t),'seen.json'),r=declaredRepo(t,[process.execPath,probeScript(t,out)]),slots=scratch(t);
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'2'})});
 const result=localCheck(r.dir,{head:r.head,base:r.head,decide:()=>null,slot:lease});
 assert.equal(result.passed,true,JSON.stringify(result));
 const seen=JSON.parse(fs.readFileSync(out,'utf8'));assert.ok(seen.held);assert.equal(seen.concurrency,null);
 assert.ok(Number.isInteger(result.slotWaitMs)&&result.slotWaitMs>=0);assert.ok(Number.isInteger(result.testMs)&&result.testMs>=0);
 const record=JSON.parse(fs.readFileSync(result.evidence,'utf8'));assert.equal(record.slotWaitMs,result.slotWaitMs);assert.equal(record.testMs,result.testMs);
 assert.deepEqual(holders(slots),[],'the slot is freed');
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
 const lease=testSlotLease({env:machine(slots,{ASC_TEST_SLOTS:'2'})});
 const ran=await recheckTestGate({targetDirectory:r.dir,targetHead:r.head,decide:()=>null,slot:lease});
 assert.equal(ran.ran,true);assert.ok(Number.isInteger(ran.timing.testMs)&&Number.isInteger(ran.timing.slotWaitMs));assert.equal(ran.timing.slots,2);assert.equal(ran.timing.activeAtStart,1);const seen=JSON.parse(fs.readFileSync(out,'utf8'));assert.ok(seen.held);assert.equal(seen.concurrency,null);
 assert.deepEqual(holders(slots),[],'the slot is freed');
 fs.rmSync(out);
 // #2784: the pass above is recorded for this tree and would be taken; without it the gate runs the test again.
 fs.rmSync(path.join(reviewStateDir(r.dir),'recheck-test.json'));
 await assert.rejects(recheckTestGate({targetDirectory:r.dir,targetHead:r.head,decide:()=>null,slot:pastWait(t)}),/再確認を起動していない。宣言されたtest（.*）を始めていない。試験の枠を0分1秒待っても取れなかった/);
 assert.equal(fs.existsSync(out),false,'the test did not run');
});

// A holder that ended and is not yet reaped (a zombie: kill(pid,0) still answers) holds no slot (Linux reads its state
// from /proc, macOS from ps).
const zombie=pid=>{
 if(process.platform==='linux'){try{return /\)\s+[ZX]\s/.test(fs.readFileSync(`/proc/${pid}/stat`,'utf8'));}catch{return false;}}
 const p=spawnSync('ps',['-o','stat=','-p',String(pid)],{encoding:'utf8'});return p.status===0&&/^Z/.test(p.stdout.trim());
};
test('the slot of a holder that ended but is not reaped yet is taken by the next run',{skip:!['linux','darwin'].includes(process.platform)&&'the state of an unreaped process is read from /proc or ps'},async t=>{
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
 await until(()=>zombie(pid),'the holder ended and unreaped');
 assert.doesNotThrow(()=>process.kill(pid,0),'kill(pid,0) still answers for it');
 const lines=[],lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'60000'}),pollMs:50,report:l=>lines.push(l)});
 const info=lease.hold();t.after(()=>lease.release());
 assert.equal(info.active,1);assert.deepEqual(lines,[],'it did not wait');
});

// The states of the processes (macOS: one ps for all) are read once per attempt for all its records, not once per record
// each poll; a pid they show as Z holds no slot, and when they cannot be read every record counts as running.
test('the process states are read once per attempt for all its records; a zombie among them holds no slot',t=>{
 const dir=scratch(t),other=process.ppid;
 plant(dir,1,'self',{pid:process.pid,start:processIdentity(process.pid)});
 plant(dir,2,'other',{pid:other,start:processIdentity(other)});
 fs.writeFileSync(path.join(dir,'slots','waiting',`${process.pid}-w.json`),JSON.stringify({pid:process.pid,start:processIdentity(process.pid)}));
 let reads=0,clock=0;
 // No answer: both holders count as running and the run waits; attempts at 0, 600 and 1200 ms read once each.
 const blind=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:ms=>{clock+=ms;},pollMs:600,report:()=>{},states:()=>{reads++;return null;}});
 assert.throws(()=>blind.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT');
 assert.equal(reads,3);
 assert.deepEqual(holders(dir).sort(),['slot-1/self.json','slot-2/other.json']);
 reads=0;
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'2'}),report:()=>assert.fail('it waited'),states:()=>{reads++;return new Map([[other,'Z+']]);}});
 const info=lease.hold();t.after(()=>lease.release());
 assert.equal(info.active,2);assert.equal(info.waiting,1);
 assert.equal(reads,1,'one read for the two holders and the waiting run');
 const held=holders(dir);assert.ok(held.includes('slot-1/self.json')&&!held.includes('slot-2/other.json'),held.join());
});

// A slot that comes free only after the limit is not taken: the test does not start past the wait it was given.
test('a slot freed after the wait limit is not taken; the run stops instead',t=>{
 const dir=scratch(t),live=plant(dir,1,'live',{pid:process.pid,start:processIdentity(process.pid)});
 let clock=0;
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),now:()=>clock,sleep:()=>{clock+=1100;fs.rmSync(live,{force:true});},pollMs:1100,report:()=>{}});
 assert.throws(()=>lease.hold(),e=>e.code==='ASC_TEST_SLOT_WAIT');
 assert.deepEqual(holders(dir),[],'no slot was taken');
});

// A slot directory that cannot be made or written stops the run as a setting does (review-run: no test, the guided stop),
// and what the run made before is removed.
test('a slot directory that cannot be made or written stops the run before its test',{skip:(process.platform==='win32'||process.getuid?.()===0)&&'no mode bits that refuse the owner'},t=>{
 const dir=scratch(t),missing={ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_DIR:path.join(dir,'no-parent','slots')};
 assert.throws(()=>testSlotLease({env:missing}).hold(),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/を作れないか、書けない（ENOENT）/.test(e.message));
 const r=repo(t);let ran=0;
 const v=runVerification({worktree:r.dir,base:'HEAD',head:r.head,o:{testCommand:'node --test'},config:null,run:()=>{ran++;return {status:0,signal:null};},decide:()=>null,slot:testSlotLease({env:missing})});
 assert.equal(ran,0);assert.equal(v.ok,false);assert.match(v.message,/を始めていない。試験の枠のdirectory.*testの失敗ではない。/);
 // The waiting marker cannot be written: the directory the run prepared is removed too.
 slotDirectory(machine(dir));const waiting=path.join(dir,'slots','waiting');fs.chmodSync(waiting,0o500);
 try{assert.throws(()=>testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1'})}).hold(),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/（EACCES）/.test(e.message));}
 finally{fs.chmodSync(waiting,0o700);}
 assert.deepEqual(fs.readdirSync(path.join(dir,'slots')).filter(n=>n.startsWith('pending-')),[],'nothing is left behind');
});

// A slot directory that cannot be listed stops the run (it is not read as empty, which would wait past any limit).
test('a slot directory that cannot be listed stops the run',{skip:(process.platform==='win32'||process.getuid?.()===0)&&'no mode bits that refuse the owner'},t=>{
 const dir=scratch(t),queue=path.join(dir,'slots','waiting');slotDirectory(machine(dir));fs.chmodSync(queue,0o300);
 const lease=testSlotLease({env:machine(dir,{ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000'}),pollMs:1,report:()=>{}});
 // The mode is put back before the scratch directory is removed.
 try{assert.throws(()=>lease.hold(),e=>e.code==='ASC_TEST_SLOT_SETTING'&&/読めない（EACCES）/.test(e.message));}finally{fs.chmodSync(queue,0o700);}
});
