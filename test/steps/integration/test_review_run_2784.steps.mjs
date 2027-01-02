// The feature is test/features/integration/test_review_run_2784.feature.
// #2784 (a project whose whole testCommand took 26 minutes ran it before every small commit): the base's light-path.json
// may declare preCommitCommand, a short check --pre-commit runs in place of the whole test. Its pass lets the commit
// through and nothing else: the review after the commit, the re-check gate, local-check and merge-check still need the
// whole testCommand at HEAD. A declared test that passed on the same clean tree is not run again by the re-check gate.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {shellArg} from '../../../src/guidance-section.mjs';
import {reviewStateDir,preCommitStep} from '../../../src/review-run.mjs';
import {recheckTestGate,passedGateTest} from '../../../src/host-session.mjs';
import {localCheck,verifyLocalCheck} from '../../../src/local-check.mjs';
import {localConfig} from '../../../src/risk-check.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {git,setup,CLEAN,INITIAL,RESOLVED_ALL,runChain,chainFor} from '../../helpers/review-run-fixtures.mjs';

// A short check that counts its runs and prints a node:test count line.
function quick(t){
 const dir=tempDir('asc-2784-quick-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const counter=path.join(dir,'runs'),script=path.join(dir,'quick.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');console.log('✔ quick (1ms)');console.log('ℹ tests 1');console.log('ℹ pass 1');\n`);
 return {argv:[process.execPath,script],runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}
const edit=f=>fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
const chain=f=>chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`});

Then(...nodeTest('#2784: with preCommitCommand declared, --pre-commit runs only it, and the review after the commit runs the whole testCommand at HEAD',undefined,async t=>{
 const q=quick(t),f=setup(t,{testCommand:true,light:{preCommitCommand:q.argv}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const head=git(f.repo,'rev-parse','HEAD');edit(f);
 const r=await runChain(chain(f),f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.deepEqual(r.ran,['review-run --pre-commit','git add','git commit','review-run']);
 assert.notEqual(git(f.repo,'rev-parse','HEAD'),head,'committed');
 assert.equal(q.runs(),1,'the short check ran before the commit');
 assert.equal(f.testRuns(),1,'the whole test ran once, at HEAD after the commit, not before it');
 assert.match(r.stdout,/commitの前だけの検査（baseのlight-path.jsonのpreCommitCommand） 成功/);
 assert.match(r.stdout,/この検査の合格は、レビュー・local-check・merge-checkの証拠にしない/);
 assert.equal(f.launches().length,1);
 // The Reviewer reads the whole test's result at HEAD, never the short check's.
 const request=f.launches()[0].input,verified=request.slice(request.indexOf('## 実行した検証'),request.indexOf('## 特に確かめてほしい'));
 assert.match(verified,/light-path\.jsonのtestCommand）をASCがHEAD/);assert.doesNotMatch(verified,/quick\.mjs|commitの前に作業treeで実行/);
 const record=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'pre-commit.json'),'utf8'));
 assert.deepEqual(record.plan,{preCommit:q.argv});
},{mayskip:false}));

// Review 001 M1: the re-check after a first review with findings: the short check runs before the commit, and the whole
// testCommand at HEAD (host-session's gate) before the Reviewer; the re-check request names no result of the short check.
Then(...nodeTest('#2784: on a re-check, --pre-commit runs only preCommitCommand and the whole testCommand runs at HEAD before the Reviewer',undefined,async t=>{
 const q=quick(t),f=setup(t,{testCommand:true,light:{preCommitCommand:q.argv}});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 assert.equal(f.testRuns(),1);assert.equal(q.runs(),0);assert.equal(f.launches().length,1);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 const r=await runChain(chainFor(f,{args:' --base main'}),f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.deepEqual(r.ran,['review-run --pre-commit','git add','git commit','review-run']);
 assert.equal(q.runs(),1,'the short check ran before the commit');
 assert.equal(f.testRuns(),2,'the whole test ran once more, at the new HEAD');
 assert.equal(f.launches().length,2);
 const request=f.launches()[1].input;
 assert.doesNotMatch(request,/commitの前だけの検査|commitの前に作業treeで実行/);
 // #2792: the positive check. A re-check where HEAD declares testCommand has no section of verification results (host-session's gate runs the
 // whole testCommand at HEAD before the Reviewer and stops on a failure), so its result is read where the gate records
 // it: a pass of the base's testCommand on the clean tree of the new HEAD, and none of the short check.
 const head=git(f.repo,'rev-parse','HEAD'),argv=localConfig(f.repo,'main').testCommand;
 assert.match(request,new RegExp(`HEAD: ${head}（再確認1。`),'the request is of the new HEAD');
 // (review 001 L1) Whatever section a later version adds, no line names the short check or its result.
 assert.doesNotMatch(request,/quick\.mjs|preCommitCommand|commitの前だけの検査|commitの前に作業tree/,'no result of the short check is named');
 assert.doesNotMatch(request,/## 実行した検証/,'a re-check request carries no verification section (the gate stands for it)');
 assert.deepEqual(passedGateTest(f.repo,argv),{tree:git(f.repo,'rev-parse','HEAD^{tree}'),source:'前回の再確認の前のtest'},'the whole testCommand passed at HEAD');
 assert.equal(passedGateTest(f.repo,q.argv),null,'the short check is no pass of it');
},{mayskip:false}));

Then(...nodeTest('#2784: without preCommitCommand, --pre-commit runs the whole test and the review after the commit takes it, as before',undefined,async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);edit(f);
 const r=await runChain(chain(f),f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),1,'run before the commit and taken after it');
 assert.match(r.stdout,/commitの前のtest 成功/);assert.doesNotMatch(r.stdout,/preCommitCommand/);
},{mayskip:false}));

Then(...nodeTest('#2784: a preCommitCommand that is not an argv stops, and one the guard denies is not run',undefined,async t=>{
 const bad=setup(t,{testCommand:true,light:{preCommitCommand:'npm test'}});fs.writeFileSync(bad.requestFile,'原文');bad.review(CLEAN);
 const head=git(bad.repo,'rev-parse','HEAD');edit(bad);
 const r=await runChain(chain(bad),bad.deps);
 assert.equal(r.exitCode,2,r.stdout);assert.deepEqual(r.ran,['review-run --pre-commit']);assert.equal(git(bad.repo,'rev-parse','HEAD'),head);
 assert.match(r.stdout,/preCommitCommandが、空でない文字列の配列（argv）でない。testしていない。commitしていない。/);assert.equal(bad.testRuns(),0);
 // Never run: the guard stops it before it starts (#2829: the guards only deny). #2681: a gh pr merge without the HEAD,
 // refused because the commands ASC starts run with the merge guard on (startedEnv); in the fixture gh is not a real call.
 for(const argv of [['sh','-c','gh pr merge 1 --merge']]){
  const f=setup(t,{testCommand:true,light:{preCommitCommand:argv}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);edit(f);
  const before=git(f.repo,'rev-parse','HEAD');
  const s=await runChain(chain(f),f.deps);
  assert.equal(s.exitCode,2,s.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before,'no commit');
  assert.match(s.stdout,/この検証の命令は実行しない。Bashで実行すればASCのguardが拒否する命令/,s.stdout);
  assert.match(s.stdout,/light-path\.jsonのpreCommitCommandを、testだけを実行する命令にする/);
  assert.equal(f.testRuns(),0);assert.equal(f.launches().length,0);
 }
},{mayskip:false}));

Then(...nodeTest('#2784: a preCommitCommand declared only on the work branch has no effect',undefined,async t=>{
 const q=quick(t),f=setup(t,{testCommand:true});
 const file=path.join(f.repo,'.agent-skill-chain','light-path.json');
 fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file,'utf8')),preCommitCommand:q.argv}));
 const step=await preCommitStep({worktree:f.repo,base:'main',o:{uncertain:[]},recheck:false,bound:null,last:null,cmd:()=>'review-run',warn:()=>[]});
 assert.notEqual(step.stop,true,step.lines.join('\n'));assert.equal(q.runs(),0);assert.equal(f.testRuns(),1,'the whole test, as before');
},{mayskip:false}));

Then(...nodeTest('#2784: local-check runs the whole testCommand, and evidence of the preCommitCommand does not count',undefined,t=>{
 const q=quick(t),f=setup(t,{testCommand:true,light:{preCommitCommand:q.argv}});
 const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'rev-parse','main');
 const r=localCheck(f.repo,{head,base});t.after(()=>fs.rmSync(path.dirname(r.evidence),{recursive:true,force:true}));
 assert.equal(r.passed,true);assert.equal(q.runs(),0);assert.equal(f.testRuns(),1);
 const config=localConfig(f.repo,base);
 assert.equal(verifyLocalCheck(r.evidence,{head,base,config}),null);
 // Evidence is bound to the base's testCommand: the short check's command is not it.
 assert.equal(verifyLocalCheck(r.evidence,{head,base,config:{...config,testCommand:q.argv}}),'local-check command differs from testCommand on the base');
},{mayskip:false}));

Then(...nodeTest('#2784: the re-check gate takes a pass of the same declared test on the same clean tree, never a preCommitCommand pass',undefined,async t=>{
 const f=setup(t,{testCommand:true});
 const head=git(f.repo,'rev-parse','HEAD'),argv=localConfig(f.repo,head).testCommand,dir=reviewStateDir(f.repo),tree=git(f.repo,'rev-parse','HEAD^{tree}');
 assert.equal(passedGateTest(f.repo,argv),null,'nothing passed yet');
 const first=await recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'});
 assert.equal(first.ran,true);assert.equal(f.testRuns(),1);
 const again=await recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'});
 assert.equal(again.ran,false);assert.equal(again.reused,'前回の再確認の前のtest');assert.equal(f.testRuns(),1,'not run again on the same tree');
 // Another argv, or a dirty tree, is not the same pass.
 assert.equal(passedGateTest(f.repo,[...argv,'--other']),null);
 fs.writeFileSync(path.join(f.repo,'untracked.txt'),'x');assert.equal(passedGateTest(f.repo,argv),null);fs.rmSync(path.join(f.repo,'untracked.txt'));
 // review-run --pre-commit's pass: of the same declared argv it counts; of a preCommitCommand it never does.
 fs.rmSync(path.join(dir,'recheck-test.json'));
 const pre=plan=>fs.writeFileSync(path.join(dir,'pre-commit.json'),JSON.stringify({schema:'asc-review-pre-commit/v1',status:'passed',tree,base:'main',chain:null,dir:fs.realpathSync(f.repo),plan,x:{shown:'x',counts:[]}}));
 pre({declared:argv});assert.equal(passedGateTest(f.repo,argv)?.source,'review-run --pre-commitのtest');
 pre({preCommit:argv});assert.equal(passedGateTest(f.repo,argv),null);
 const third=await recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'});
 assert.equal(third.ran,true);assert.equal(f.testRuns(),2,'a preCommitCommand pass does not stand for the declared test');
},{mayskip:false}));

// CodeRabbit on 663681e84: a run that removed an untracked input ended clean on HEAD but did not start clean: no pass is recorded.
Then(...nodeTest('#2784: the re-check gate records no pass for a run that did not start on the clean tree it ended on',undefined,async t=>{
 const dir=tempDir('asc-2784-input-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const script=path.join(dir,'needs-input.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';const had=fs.existsSync('input.tmp');if(had)fs.rmSync('input.tmp');console.log('ℹ tests 1');console.log('ℹ pass '+(had?1:0));process.exit(had?0:1);\n`);
 const f=setup(t,{light:{testCommand:[process.execPath,script]}});
 const head=git(f.repo,'rev-parse','HEAD'),argv=localConfig(f.repo,head).testCommand;
 fs.writeFileSync(path.join(f.repo,'input.tmp'),'x');
 const first=await recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'});
 assert.equal(first.ran,true);assert.equal(fs.existsSync(path.join(f.repo,'input.tmp')),false);
 assert.equal(passedGateTest(f.repo,argv),null,'not recorded: the run started with an untracked input');
 await assert.rejects(recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'}),/失敗した/,'run again, and it fails without the input');
},{mayskip:false}));

// CodeRabbit on 663681e84, #2866: a re-check given a --test-command before the commit runs that command, not the short
// check, so its result is the re-check's verification after the commit.
Then(...nodeTest('#2784: a re-check that adds a --test-command before the commit runs the whole plan, not preCommitCommand',undefined,async t=>{
 const q=quick(t),extra=quick(t),f=setup(t,{light:{preCommitCommand:q.argv}});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.testRuns(),1);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 const added=extra.argv.map(a=>shellArg(a)).join(' ');
 const r=await runChain(chainFor(f,{args:` --base main --test-command ${shellArg(added)}`,after:' --base main'}),f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(q.runs(),0,'the short check is not used with an added command');
 assert.equal(extra.runs(),1,'the given command ran once');assert.equal(f.testRuns(),1,'#2866: in place of the recorded command');
 assert.equal(f.launches().length,2);assert.match(f.launches()[1].input,/quick\.mjs/,'the added command reaches the re-check request');
},{mayskip:false}));

