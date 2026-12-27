// The time limit of the test run before a re-check (host-session's gate) and by local-check is review-run's: the base's
// light-path.json testTimeoutMs (1 minute to 4 hours), 30 minutes without one. A fixed 10 minutes cut a correct but slower
// suite on every re-check, and the project could not lengthen it. Times are scaled down: the bound is a fake clock that
// is reached only when the limit is shorter than the run "takes" (12 minutes), so no test waits for minutes.
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {spawnSync} from 'node:child_process';import {setImmediate} from 'node:timers';
import {tempDir} from './helpers/temp-dir.mjs';
import {recheckTestGate} from '../src/host-session.mjs';
import {TEST_TIMEOUT_MS} from '../src/review-run.mjs';
import {localCheck,verifyLocalCheck} from '../src/local-check.mjs';

const MIN=60*1000,TAKES=12*MIN;
/** A repository whose base (main) declares `config`, and a work branch with one more commit on it. */
function repo(t,config){
 const root=tempDir('asc-recheck-timeout-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const g=(...a)=>{const r=spawnSync('git',['-C',root,...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g('init','-q','-b','main');g('config','user.email','t@example.com');g('config','user.name','t');g('config','commit.gpgsign','false');
 fs.mkdirSync(path.join(root,'.agent-skill-chain'));
 fs.writeFileSync(path.join(root,'.agent-skill-chain','light-path.json'),JSON.stringify({enabled:false,testCommand:[process.execPath,'-e','setTimeout(()=>{},50)'],...config}));
 g('add','-A');g('commit','-qm','base');const base=g('rev-parse','HEAD');
 g('checkout','-qb','work');fs.writeFileSync(path.join(root,'change.txt'),'x\n');g('add','-A');g('commit','-qm','change');
 return {root,base,head:g('rev-parse','HEAD'),g};
}
/** A fake clock for runOnce: it records the limit and is reached at once when the limit is shorter than the run takes. */
function clock(){const seen=[];return {seen,bound:(fire,ms)=>{seen.push(ms);if(ms<TAKES)setImmediate(fire);return ()=>{};}};}
async function quiet(run){const write=process.stderr.write,errors=[];process.stderr.write=c=>{errors.push(String(c));return true;};try{return {value:await run(),errors:errors.join('')};}finally{process.stderr.write=write;}}

test('re-check gate: the base declares testTimeoutMs 20 minutes, and a test of 12 minutes runs to its end',async t=>{
 const {root,head}=repo(t,{testTimeoutMs:20*MIN});
 const c=clock();
 const {value}=await quiet(()=>recheckTestGate({targetDirectory:root,targetHead:head,base:'main',bound:c.bound}));
 assert.deepEqual(c.seen,[20*MIN],'the limit is the base\'s testTimeoutMs, not a fixed 10 minutes');
 // The gate also returns its own test time and slot wait (src/test-slots.mjs); the slots are off here.
 assert.deepEqual({...value,timing:{...value.timing,testMs:0}},{ran:true,timing:{testMs:0,slotWaitMs:0,slots:null,activeAtStart:null}});
});

test('re-check gate: without a declaration the limit is review-run\'s default (30 minutes)',async t=>{
 const {root,head}=repo(t,{});
 const c=clock();
 const {value}=await quiet(()=>recheckTestGate({targetDirectory:root,targetHead:head,base:'main',bound:c.bound}));
 assert.deepEqual(c.seen,[TEST_TIMEOUT_MS]);assert.equal(TEST_TIMEOUT_MS,30*MIN);
 // The gate also returns its own test time and slot wait (src/test-slots.mjs); the slots are off here.
 assert.deepEqual({...value,timing:{...value.timing,testMs:0}},{ran:true,timing:{testMs:0,slotWaitMs:0,slots:null,activeAtStart:null}});
});

test('re-check gate: a declaration on the work branch only does not lengthen the limit (read at the base)',async t=>{
 const {root,g}=repo(t,{testTimeoutMs:2*MIN});
 fs.writeFileSync(path.join(root,'.agent-skill-chain','light-path.json'),JSON.stringify({enabled:false,testCommand:[process.execPath,'-e','setTimeout(()=>{},50)'],testTimeoutMs:4*60*MIN}));
 g('add','-A');g('commit','-qm','lengthen on the branch');const head=g('rev-parse','HEAD');
 const c=clock();
 const {value,errors}=await quiet(()=>recheckTestGate({targetDirectory:root,targetHead:head,base:'main',bound:c.bound}));
 assert.deepEqual(c.seen,[2*MIN]);
 // Past the limit: still the warning and the launch, the result unconfirmed; the message names the limit, the time taken
 // and how to lengthen it.
 assert.equal(value.ran,true);assert.match(value.unconfirmed,/終わらない/);
 assert.match(errors,/上限2分0秒/);assert.match(errors,/経過\d+分\d+秒/);assert.match(errors,/baseの\.agent-skill-chain\/light-path\.jsonにtestTimeoutMs/);
});

test('re-check gate: a declared value out of range stops before the test, as review-run does',async t=>{
 const {root,head}=repo(t,{testTimeoutMs:5});
 const c=clock();
 await assert.rejects(()=>recheckTestGate({targetDirectory:root,targetHead:head,base:'main',bound:c.bound}),/^Error: ASC host-session: 再確認を起動していない。.*testTimeoutMs（5）.*再確認の回数は消費していない。$/s);
 assert.deepEqual(c.seen,[],'nothing ran');
});

test('local-check: the limit is the base\'s testTimeoutMs (30 minutes without one), and a run cut at it does not pass',t=>{
 for(const [config,want] of [[{testTimeoutMs:45*MIN},45*MIN],[{},TEST_TIMEOUT_MS]]){
  const {root,base,head}=repo(t,config);
  const seen=[];
  const passing=localCheck(root,{head,base,spawn:(command,args,options)=>{seen.push(options.timeout);return {status:0,signal:null};}});
  assert.deepEqual(seen,[want]);assert.equal(passing.passed,true,JSON.stringify(passing));assert.equal(passing.timeoutMs,want);
  // Cut at the limit (spawnSync's ETIMEDOUT): recorded with the limit, and never a pass for merge-check.
  const cut=localCheck(root,{head,base,spawn:()=>({status:null,signal:'SIGTERM',error:Object.assign(Error('spawnSync ETIMEDOUT'),{code:'ETIMEDOUT'})})});
  assert.equal(cut.passed,false);assert.equal(cut.error,'ETIMEDOUT');assert.equal(cut.timeoutMs,want);
  assert.match(cut.note,/limit of \d+分0秒/);assert.match(cut.note,/declare testTimeoutMs/);
  const config2=JSON.parse(fs.readFileSync(path.join(root,'.agent-skill-chain','light-path.json'),'utf8'));
  assert.match(verifyLocalCheck(cut.evidence,{head,base,config:config2}),/local-check failed/);
 }
 const {root,base,head}=repo(t,{testTimeoutMs:'long'});
 assert.throws(()=>localCheck(root,{head,base,spawn:()=>assert.fail('nothing runs')}),/testTimeoutMs/);
});
