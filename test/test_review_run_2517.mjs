// The time limit of the test review-run runs: 30 minutes by default, or the base's light-path.json testTimeoutMs, so a
// correct suite slower than the default on a loaded machine completes instead of being cut every time. The value is
// read at the base only (the change under review cannot lengthen its own limit) and a value out of range is refused.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
import {runVerification,preCommitStep,testTimeout,TEST_TIMEOUT_MS} from '../src/review-run.mjs';

directGit();
const git=(cwd,...args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const CONFIG=path.join('.agent-skill-chain','light-path.json');
/** A repository whose base `main` holds `base` as light-path.json (none when undefined), and a branch `feature` with a commit. */
function repo(t,base){
 const root=tempDir('asc-review-run-2517-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 git(root,'init','-q','-b','main');git(root,'config','user.email','t@example.com');git(root,'config','user.name','t');git(root,'config','commit.gpgsign','false');
 fs.writeFileSync(path.join(root,'README.md'),'# r\n');
 if(base!==undefined){fs.mkdirSync(path.join(root,'.agent-skill-chain'));fs.writeFileSync(path.join(root,CONFIG),JSON.stringify(base));}
 git(root,'add','.');git(root,'commit','-qm','base');git(root,'checkout','-qb','feature');
 fs.mkdirSync(path.join(root,'lib'));fs.writeFileSync(path.join(root,'lib','a.mjs'),'export const a=1;\n');git(root,'add','.');git(root,'commit','-qm','change');
 return root;
}
const PASSED='✔ a (1ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\n';
/** A runner that runs nothing: it records the time limit it was given and passes, or is cut at it. */
function runner({cut=false}={}){
 const limits=[];
 const run=(command,args,options=args)=>{limits.push(options.timeout);fs.writeSync(options.stdio[1],cut?'✔ a (1ms)\n':PASSED);
  return cut?{error:Object.assign(Error('spawnSync node ETIMEDOUT'),{code:'ETIMEDOUT'}),status:null,signal:'SIGTERM'}:{status:0,signal:null};};
 return {run,limits};
}
const o={testCommand:'node --test test/test_a.mjs'};
const verify=(root,run)=>runVerification({worktree:root,base:'main',head:git(root,'rev-parse','HEAD'),o,run});

test('testTimeout: the default without a declaration, the declared value in range, a stop for any other value',()=>{
 assert.deepEqual(testTimeout(null),{ms:TEST_TIMEOUT_MS});
 assert.equal(TEST_TIMEOUT_MS,30*60*1000);
 assert.deepEqual(testTimeout({enabled:false}),{ms:TEST_TIMEOUT_MS});
 assert.deepEqual(testTimeout({invalid:true}),{ms:TEST_TIMEOUT_MS},'an unreadable file keeps the shorter default');
 assert.deepEqual(testTimeout({testTimeoutMs:3600000}),{ms:3600000});
 assert.deepEqual(testTimeout({testTimeoutMs:60000}),{ms:60000});
 assert.deepEqual(testTimeout({testTimeoutMs:14400000}),{ms:14400000});
 for(const bad of [59999,14400001,0,-1,1.5,'3600000',null,true,[3600000]]){
  const r=testTimeout({testTimeoutMs:bad});
  assert.equal(r.ms,undefined,JSON.stringify(bad));
  assert.match(r.stop,/baseの\.agent-skill-chain\/light-path\.jsonのtestTimeoutMs（.+）が、60000以上14400000以下の整数（testの上限のミリ秒。1分から4時間）でない。testしていない。Reviewerを起動していない。/,r.stop);
 }
});

test('review-run runs the test with the 30-minute default when the base declares no testTimeoutMs',t=>{
 for(const base of [undefined,{enabled:false}]){
  const root=repo(t,base),{run,limits}=runner();
  const v=verify(root,run);
  assert.equal(v.ok,true,v.message);assert.deepEqual(limits,[TEST_TIMEOUT_MS]);
 }
});

test('review-run uses the base testTimeoutMs, and names it in the time-out with the limit in use',t=>{
 const root=repo(t,{enabled:false,testTimeoutMs:3600000});
 const ok=runner();assert.equal(verify(root,ok.run).ok,true);assert.deepEqual(ok.limits,[3600000]);
 const cut=runner({cut:true}),v=verify(root,cut.run);
 assert.equal(v.ok,false);assert.deepEqual(cut.limits,[3600000]);
 assert.match(v.message,/が時間切れで打ち切られた（上限60分0秒、経過\d+分\d+秒）。/,v.message);
 assert.match(v.message,/testが正しく、この上限より長くかかるだけなら、baseの\.agent-skill-chain\/light-path\.jsonにtestTimeoutMs（ミリ秒。60000〜14400000）を宣言して上限を延ばせる（作業のbranchで足しても効かない）。/,v.message);
 // The default limit is shown as such in the same message.
 const plain=repo(t,undefined),d=runner({cut:true}),m=verify(plain,d.run).message;
 assert.match(m,/（上限30分0秒、経過\d+分\d+秒）。[\s\S]*testTimeoutMs/,m);
});

test('a testTimeoutMs the change under review declares is not used (the base value or the default is)',t=>{
 for(const [base,expected] of [[undefined,TEST_TIMEOUT_MS],[{enabled:false},TEST_TIMEOUT_MS],[{enabled:false,testTimeoutMs:120000},120000]]){
  const root=repo(t,base);
  fs.mkdirSync(path.join(root,'.agent-skill-chain'),{recursive:true});fs.writeFileSync(path.join(root,CONFIG),JSON.stringify({enabled:false,testTimeoutMs:14400000}));
  git(root,'add','.');git(root,'commit','-qm','lengthen my own limit');
  const {run,limits}=runner();
  assert.equal(verify(root,run).ok,true);assert.deepEqual(limits,[expected],JSON.stringify(base));
 }
 // An invalid value only in the change does not stop the review either: it is not read.
 const root=repo(t,undefined);fs.mkdirSync(path.join(root,'.agent-skill-chain'));fs.writeFileSync(path.join(root,CONFIG),JSON.stringify({testTimeoutMs:'forever'}));
 git(root,'add','.');git(root,'commit','-qm','bad value in the change');
 const {run,limits}=runner();assert.equal(verify(root,run).ok,true);assert.deepEqual(limits,[TEST_TIMEOUT_MS]);
});

test('an invalid base testTimeoutMs is refused before any test runs, in the review and before the commit',async t=>{
 for(const bad of [0,59999,14400001,1.5,'3600000',null]){
  const root=repo(t,{enabled:false,testTimeoutMs:bad}),{run,limits}=runner();
  const v=verify(root,run);
  assert.equal(v.ok,false,JSON.stringify(bad));assert.deepEqual(limits,[],'no test started');
  assert.match(v.message,/testTimeoutMs（.+）が、60000以上14400000以下の整数/,v.message);
  fs.writeFileSync(path.join(root,'lib','a.mjs'),'export const a=2;\n');
  const step=await preCommitStep({worktree:root,base:'main',o,recheck:false,bound:null,last:null,run,cmd:()=>'review-run',warn:()=>[]});
  assert.equal(step.stop,true);assert.deepEqual(limits,[],'no test started before the commit');
  assert.match(step.lines.at(-1),/testTimeoutMs（.+）が、60000以上14400000以下の整数[\s\S]*commitしていない。Reviewerを起動していない。/,step.lines.at(-1));
 }
});

test('--pre-commit runs the test (and the convention test) with the base testTimeoutMs',async t=>{
 const root=repo(t,{enabled:false,testTimeoutMs:5400000,testConventionCommand:[process.execPath,'-e','0']});
 fs.mkdirSync(path.join(root,'test'));fs.writeFileSync(path.join(root,'test','test_a.mjs'),"import {test} from 'node:test';test('a',()=>{});\n");
 const {run,limits}=runner();
 const step=await preCommitStep({worktree:root,base:'main',o,recheck:false,bound:null,last:null,run,cmd:()=>'review-run',warn:()=>[]});
 assert.notEqual(step.stop,true,step.lines.join('\n'));
 assert.deepEqual(limits,[5400000,5400000],'the convention test, then the test');
});

test('a re-check verified with the chain\'s recorded command (config:null) also takes the base testTimeoutMs and names it when cut',t=>{
 // A re-check cannot change its command (the recorded one runs), so the base's testTimeoutMs is a way forward it accepts.
 const root=repo(t,{enabled:false,testTimeoutMs:3600000}),ok=runner();
 const head=git(root,'rev-parse','HEAD');
 assert.equal(runVerification({worktree:root,base:'main',head,o,config:null,run:ok.run}).ok,true);assert.deepEqual(ok.limits,[3600000]);
 const plain=repo(t,undefined),cut=runner({cut:true});
 const v=runVerification({worktree:plain,base:'main',head:git(plain,'rev-parse','HEAD'),o,config:null,run:cut.run});
 assert.deepEqual(cut.limits,[TEST_TIMEOUT_MS]);
 assert.match(v.message,/（上限30分0秒、経過\d+分\d+秒）。[\s\S]*baseの\.agent-skill-chain\/light-path\.jsonにtestTimeoutMs（ミリ秒。60000〜14400000）を宣言して上限を延ばせる/,v.message);
});
