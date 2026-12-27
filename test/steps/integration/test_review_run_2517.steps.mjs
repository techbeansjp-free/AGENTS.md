// Moved 1:1 from test/test_review_run_2517.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2517.feature.
// The time limit of the test review-run runs: 30 minutes by default, or the base's light-path.json testTimeoutMs, so a
// correct suite slower than the default on a loaded machine completes instead of being cut every time. The value is
// read at the base only (the change under review cannot lengthen its own limit) and a value out of range is refused.
// A test cut at the time limit names only a way the state it ran in takes: a re-check runs the command its first review
// recorded, which a --test-command does not change, so the way there is the declaration and not --test-command.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runVerification,runReviewRun,preCommitStep,testTimeout,TEST_TIMEOUT_MS,TEST_TIMEOUT_MAX_MS} from '../../../src/review-run.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {changesAuthorization} from '../../../src/authz-line.mjs';
import {loadReviewStatus} from '../../../src/review-evidence.mjs';
import {git,setup,INITIAL,CLEAN,RESOLVED_ALL,statusFile} from '../../helpers/review-run-fixtures.mjs';

const CUT_LOG=['✔ fast a (1.3ms)','','Interrupted while running:','','⚠ test/test_slow.mjs (test/test_slow.mjs:1:1)','✖ test/test_slow.mjs (1800000.1ms)','ℹ tests 2','ℹ pass 1','ℹ cancelled 1',''].join('\n');
// A run of the test that stops at the limit, as groupSpawnSync reports it; `seen` collects what it was asked to run.
const cutRun=seen=>(command,args,options=args)=>{seen?.push(Array.isArray(args)?[command,...args]:command);fs.writeSync(options.stdio[1],CUT_LOG);return {error:Object.assign(Error('spawnSync ETIMEDOUT'),{code:'ETIMEDOUT'}),status:null,signal:'SIGTERM'};};
// The way of the plain first review: speed the slow files up; the command keeps running every test (never narrowed).
const NARROW=/--test-commandには全部の試験を流す命令を渡し、変更が届く試験だけを選んだ命令に替えない/;
const RECHECK_WAY=/時間のかかる試験fileを速くして同じ命令を実行する。再確認は初回のreview-runが記録した命令で検証し、--test-commandの命令はそれに加えて実行するだけで、記録した命令を置き換えない（是正の後も初回と同じ命令で比べ、検証を黙って狭めないため）。検証の命令を変えるなら、変更の中で\.agent-skill-chain\/light-path\.jsonにtestCommandを宣言してcommitし、同じ命令を実行する/;

Then(...nodeTest('a time-out names the way of the state it ran in: --test-command only where it is the command that runs',undefined,async t=>{
 const plain=setup(t),declared=setup(t,{testCommand:true});
 const at=f=>({worktree:f.repo,base:'main',head:git(f.repo,'rev-parse','HEAD')});
 // Each row: the state, the way the message must name, what it must not name.
 const rows=[
  ['a first review with --test-command',runVerification({...at(plain),o:{testCommand:'npm test'},run:cutRun()}),NARROW,null],
  ['a re-check with the recorded command',runVerification({...at(plain),o:{testCommand:'npm test'},recorded:'recheck',run:cutRun()}),RECHECK_WAY,NARROW],
  ['a new first review that takes over a failed re-check',runVerification({...at(plain),o:{testCommand:'npm test'},recorded:'chain',run:cutRun()}),/時間のかかる試験fileを速くして同じ命令を実行する。引き継ぐ再確認の鎖が記録した命令で検証し、--test-commandを付けても変わらない（別の命令では鎖を引き継がない）。testが正しく、この上限より長くかかるだけなら、baseの\.agent-skill-chain\/light-path\.jsonにtestTimeoutMs/,NARROW],
  // A declaration runs before any command (recorded or given), so its way is the declaration whatever was recorded.
  ['a declared testCommand',runVerification({...at(declared),o:{},recorded:'recheck',run:cutRun()}),/\.agent-skill-chain\/light-path\.jsonのtestCommandを見直して（宣言があると--test-commandは使われない）同じ命令を実行する/,/再確認は初回のreview-runが記録した命令/],
 ];
 for(const [name,v,way,not] of rows){
  assert.equal(v.ok,false,name);assert.match(v.message,/が時間切れで打ち切られた/,name);assert.match(v.message,way,`${name}\n${v.message}`);
  if(not)assert.doesNotMatch(v.message,not,`${name}\n${v.message}`);
 }
 // --pre-commit of a re-check: the recorded command runs (a given --test-command does not replace it), and the stop says so;
 // a chain that recorded none runs the given command, which is then the way to narrow it.
 fs.writeFileSync(path.join(plain.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const seen=[];
 const step=await preCommitStep({worktree:plain.repo,base:'main',o:{testCommand:'node --test test/one.mjs'},recheck:true,bound:{test:'npm test'},last:null,run:cutRun(seen),cmd:()=>'review-run',warn:()=>[]});
 assert.equal(step.stop,true);assert.deepEqual(seen,['npm test'],'the recorded command ran, not the given one');
 assert.match(step.lines.join('\n'),/渡した--test-command（node --test test\/one\.mjs）は、初回のreview-runが記録した命令（npm test）に加えて実行する/);
 assert.match(step.lines.at(-1),RECHECK_WAY,step.lines.at(-1));assert.doesNotMatch(step.lines.at(-1),NARROW);
 assert.match(step.lines.at(-1),/commitしていない。Reviewerを起動していない。/);
 const none=await preCommitStep({worktree:plain.repo,base:'main',o:{testCommand:'node --test test/one.mjs'},recheck:true,bound:{test:null},last:null,run:cutRun(),cmd:()=>'review-run',warn:()=>[]});
 assert.equal(none.stop,true);assert.match(none.lines.at(-1),NARROW,none.lines.at(-1));
},{mayskip:false}));

Then(...nodeTest('a re-check cut at the limit goes on by the way it names: the declaration in the change, not --test-command',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0,'the first review records the given command');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix M1');
 // The recorded command runs out of time before the re-check.
 const seen=[],cut={runVerification:a=>runVerification({...a,run:cutRun(seen)})};
 const stopped=await runReviewRun([f.repo,'--base','main'],{...f.deps,...cut});
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,1,'no re-check is launched');
 assert.match(stopped.stdout,RECHECK_WAY,stopped.stdout);assert.doesNotMatch(stopped.stdout,NARROW,stopped.stdout);
 // A narrower --test-command does not take the recorded command's place (#2622: it is only added after it); the recorded
 // one runs and is cut again, and the added one does not run after it.
 const narrowed=await runReviewRun([f.repo,'--base','main','--test-command','node --test test/one.mjs'],{...f.deps,...cut});
 assert.equal(narrowed.exitCode,2,narrowed.stdout);assert.equal(f.launches().length,1);
 assert.match(narrowed.stdout,/渡した--test-command（node --test test\/one\.mjs）は、初回のreview-runが記録した命令（[^）]*）に加えて実行する/);
 assert.deepEqual(seen,[f.given,f.given],'both calls ran the recorded command');
 // The way the line names: declare testCommand in the change and commit; the same command then re-checks with it.
 fs.mkdirSync(path.join(f.repo,'.agent-skill-chain'),{recursive:true});
 const declaration=JSON.stringify({testCommand:[process.execPath,path.join(f.root,'project-test.mjs')]});
 f.commit('.agent-skill-chain/light-path.json',declaration+'\n','declare the test');
 f.review(RESOLVED_ALL);
 const before=f.testRuns();
 // Where the declaration's paths name a word of authorization (the Node path under /Users on macOS, not on the Linux
 // runner), the same command first shows those rules and names --authorization-read; nothing is run or launched before.
 const authz=changesAuthorization({path:'.agent-skill-chain/light-path.json',addedLines:[declaration]});
 if(authz){
  const asked=await runReviewRun([f.repo,'--base','main'],{...f.deps,...cut});
  assert.equal(asked.exitCode,2,asked.stdout);assert.match(asked.stdout,/This change touches authorization/,asked.stdout);
  assert.match(asked.stdout,/--authorization-read/,asked.stdout);assert.equal(f.launches().length,1);
 }
 const next=await runReviewRun([f.repo,'--base','main',...(authz?['--authorization-read']:[])],{...f.deps,...cut});
 assert.equal(next.exitCode,0,next.stdout);assert.equal(f.launches().length,2,'the re-check is launched');
 assert.equal(seen.length,2,'the recorded command is not run again');assert.ok(f.testRuns()>before,'the declared test ran');
},{mayskip:false}));

// A new first review that takes over a failed re-check runs that chain's command (test/steps/integration/test_review_run_2493.steps.mjs): its time-out
// says so too, and not that --test-command narrows it (a different command is refused there).
Then(...nodeTest('a new first review that takes over a failed re-check names, at a time-out, the chain\'s command and not --test-command',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 // The re-check fails on its question evidence (as in test/steps/integration/test_review_run_2493.steps.mjs), so --restart takes its chain over.
 f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
 f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 assert.equal((await f.run(['--in-scope-question','r0-Q1'])).exitCode,2);
 assert.equal(loadReviewStatus([statusFile(f,'002')])[0].status.failure?.cause,'review-question-evidence');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n');f.review(CLEAN);
 const seen=[],launches=f.launches().length;
 const cut=await f.run(['--restart','--request-file',f.requestFile],{runVerification:a=>runVerification({...a,run:cutRun(seen)})});
 assert.equal(cut.exitCode,2,cut.stdout);assert.equal(f.launches().length,launches);assert.deepEqual(seen,[f.given]);
 assert.match(cut.stdout,/時間のかかる試験fileを速くして同じ命令を実行する。引き継ぐ再確認の鎖が記録した命令で検証し、--test-commandを付けても変わらない/,cut.stdout);
 assert.doesNotMatch(cut.stdout,NARROW,cut.stdout);
 // --pre-commit of the same --restart stops at the same time-out before the commit, with the same way (review M1).
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)+1;\n');
 const head=git(f.repo,'rev-parse','HEAD'),before=[];
 const pre=await f.run(['--restart','--pre-commit','--request-file',f.requestFile],{testRun:cutRun(before)});
 assert.equal(pre.exitCode,2,pre.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'nothing is committed');assert.deepEqual(before,[f.given]);
 assert.match(pre.stdout,/時間のかかる試験fileを速くして同じ命令を実行する。引き継ぐ再確認の鎖が記録した命令で検証し、--test-commandを付けても変わらない/,pre.stdout);
 assert.match(pre.stdout,/commitしていない。Reviewerを起動していない。/,pre.stdout);assert.doesNotMatch(pre.stdout,NARROW,pre.stdout);
 // Another command or --no-test is refused before any test runs, as the call after the commit refuses it (review M1/M2):
 // the test before the commit never runs a command the chain does not take, nor commits what the next call refuses.
 for(const other of [['--test-command','node --test test/one.mjs'],['--no-test','no test']]){
  const ran=[],refused=await f.run(['--restart','--pre-commit','--request-file',f.requestFile,...other],{testRun:cutRun(ran)});
  assert.equal(refused.exitCode,2,refused.stdout);assert.deepEqual(ran,[],'no test ran');
  assert.equal(git(f.repo,'rev-parse','HEAD'),head,'nothing is committed');assert.equal(f.launches().length,launches);
  assert.match(refused.stdout,/引き継ぐ再確認の鎖は検証の命令 .* で検証した。別の命令や--no-testでは引き継がない。testしていない。commitしていない。Reviewerを起動していない。/,refused.stdout);
  assert.doesNotMatch(refused.stdout,/時間のかかる試験file/,refused.stdout);
 }
},{mayskip:false}));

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

Then(...nodeTest('testTimeout: the default without a declaration, the declared value in range, a stop for any other value',undefined,()=>{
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
},{mayskip:false}));

Then(...nodeTest('review-run runs the test with the 30-minute default when the base declares no testTimeoutMs',undefined,t=>{
 for(const base of [undefined,{enabled:false}]){
  const root=repo(t,base),{run,limits}=runner();
  const v=verify(root,run);
  assert.equal(v.ok,true,v.message);assert.deepEqual(limits,[TEST_TIMEOUT_MS]);
 }
},{mayskip:false}));

Then(...nodeTest('review-run uses the base testTimeoutMs, and names it in the time-out with the limit in use',undefined,t=>{
 const root=repo(t,{enabled:false,testTimeoutMs:3600000});
 const ok=runner();assert.equal(verify(root,ok.run).ok,true);assert.deepEqual(ok.limits,[3600000]);
 const cut=runner({cut:true}),v=verify(root,cut.run);
 assert.equal(v.ok,false);assert.deepEqual(cut.limits,[3600000]);
 assert.match(v.message,/が時間切れで打ち切られた（上限60分0秒、経過\d+分\d+秒）。/,v.message);
 assert.match(v.message,/testが正しく、この上限より長くかかるだけなら、baseの\.agent-skill-chain\/light-path\.jsonにtestTimeoutMs（ミリ秒。60000〜14400000）を宣言して上限を延ばせる（作業のbranchで足しても効かない）。/,v.message);
 // The default limit is shown as such in the same message.
 const plain=repo(t,undefined),d=runner({cut:true}),m=verify(plain,d.run).message;
 assert.match(m,/（上限30分0秒、経過\d+分\d+秒）。[\s\S]*testTimeoutMs/,m);
},{mayskip:false}));

Then(...nodeTest('a time-out at the largest testTimeoutMs does not advise lengthening the limit (a larger value is refused)',undefined,t=>{
 const root=repo(t,{enabled:false,testTimeoutMs:TEST_TIMEOUT_MAX_MS}),cut=runner({cut:true}),v=verify(root,cut.run);
 assert.equal(v.ok,false);assert.deepEqual(cut.limits,[14400000]);
 assert.match(v.message,/が時間切れで打ち切られた（上限240分0秒、経過\d+分\d+秒）。/,v.message);
 assert.doesNotMatch(v.message,/上限を延ばせる/,v.message);
 assert.match(v.message,/この上限はbaseのtestTimeoutMsで宣言できる最大（240分0秒）で、これより延ばせない。log: /,v.message);
 // One below the maximum still names the declaration.
 const below=repo(t,{enabled:false,testTimeoutMs:TEST_TIMEOUT_MAX_MS-1}),c=runner({cut:true}),m=verify(below,c.run).message;
 assert.match(m,/testTimeoutMs（ミリ秒。60000〜14400000）を宣言して上限を延ばせる/,m);
},{mayskip:false}));

Then(...nodeTest('a testTimeoutMs the change under review declares is not used (the base value or the default is)',undefined,t=>{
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
},{mayskip:false}));

Then(...nodeTest('an invalid base testTimeoutMs is refused before any test runs, in the review and before the commit',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('--pre-commit runs the test (and the convention test) with the base testTimeoutMs',undefined,async t=>{
 const root=repo(t,{enabled:false,testTimeoutMs:5400000,testConventionCommand:[process.execPath,'-e','0']});
 fs.mkdirSync(path.join(root,'test'));fs.writeFileSync(path.join(root,'test','test_a.mjs'),"import {test} from 'node:test';test('a',()=>{});\n");
 const {run,limits}=runner();
 const step=await preCommitStep({worktree:root,base:'main',o,recheck:false,bound:null,last:null,run,cmd:()=>'review-run',warn:()=>[]});
 assert.notEqual(step.stop,true,step.lines.join('\n'));
 assert.deepEqual(limits,[5400000,5400000],'the convention test, then the test');
},{mayskip:false}));

Then(...nodeTest('a re-check verified with the chain\'s recorded command (config:null) also takes the base testTimeoutMs and names it when cut',undefined,t=>{
 // A re-check cannot change its command (the recorded one runs), so the base's testTimeoutMs is a way forward it accepts.
 const root=repo(t,{enabled:false,testTimeoutMs:3600000}),ok=runner();
 const head=git(root,'rev-parse','HEAD');
 assert.equal(runVerification({worktree:root,base:'main',head,o,config:null,run:ok.run}).ok,true);assert.deepEqual(ok.limits,[3600000]);
 const plain=repo(t,undefined),cut=runner({cut:true});
 const v=runVerification({worktree:plain,base:'main',head:git(plain,'rev-parse','HEAD'),o,config:null,recorded:'recheck',run:cut.run});
 assert.deepEqual(cut.limits,[TEST_TIMEOUT_MS]);
 assert.match(v.message,/（上限30分0秒、経過\d+分\d+秒）。[\s\S]*baseの\.agent-skill-chain\/light-path\.jsonにtestTimeoutMs（ミリ秒。60000〜14400000）を宣言して上限を延ばせる/,v.message);
 // Only ways the re-check takes are named: not narrowing by --test-command, which a re-check does not run.
 assert.match(v.message,RECHECK_WAY,v.message);assert.doesNotMatch(v.message,NARROW,v.message);
},{mayskip:false}));
