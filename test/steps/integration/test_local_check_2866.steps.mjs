// The feature is test/features/integration/test_local_check_2866.feature.
// #2866 (review 003 H1): the whole test runs at most once per HEAD. local-check takes a pass of the same command on the same
// clean HEAD tree (review-run's verification, its --pre-commit, or host-session's re-check gate: passedGateTest) as its
// evidence, and does not run the test again; --fresh (reuse:false) runs it. Another command or another tree is run.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runReviewRun,reviewStateDir,runVerification,preCommitTested} from '../../../src/review-run.mjs';
import {recheckTestGate,recordGateTest,passedGateTest} from '../../../src/host-session.mjs';
import {localCheck,verifyLocalCheck} from '../../../src/local-check.mjs';
import {loadReviewStatus} from '../../../src/review-evidence.mjs';
import {localConfig} from '../../../src/risk-check.mjs';
import {git,setup,CLEAN} from '../../helpers/review-run-fixtures.mjs';

const at=f=>({head:git(f.repo,'rev-parse','HEAD'),base:git(f.repo,'rev-parse','main')});

Then(...nodeTest('#2866: local-check takes the pass of the declared testCommand that the re-check gate or review-run ran on the same clean HEAD tree, and runs nothing',undefined,async t=>{
 const f=setup(t,{testCommand:true});
 const {head,base}=at(f),config=localConfig(f.repo,base);
 // The re-check gate ran the declared test at HEAD (counterexample 1 of H1).
 const gate=await recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'});
 assert.equal(gate.ran,true);assert.equal(f.testRuns(),1);
 const taken=localCheck(f.repo,{head,base});t.after(()=>fs.rmSync(path.dirname(taken.evidence),{recursive:true,force:true}));
 assert.equal(taken.passed,true,JSON.stringify(taken));assert.equal(f.testRuns(),1,'not run again');
 assert.match(taken.reused.source,/再確認の前のtest/);
 assert.equal(verifyLocalCheck(taken.evidence,{head,base,config}),null,'merge-check takes it');
 // --fresh runs it in a clean checkout.
 const fresh=localCheck(f.repo,{head,base,reuse:false});t.after(()=>fs.rmSync(path.dirname(fresh.evidence),{recursive:true,force:true}));
 assert.equal(fresh.passed,true);assert.equal(f.testRuns(),2);assert.equal(fresh.reused,undefined);
 // A review-run at a new HEAD runs the declared test; local-check there takes that pass.
 fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),3);
 const next=at(f),again=localCheck(f.repo,{head:next.head,base});t.after(()=>fs.rmSync(path.dirname(again.evidence),{recursive:true,force:true}));
 assert.equal(again.passed,true);assert.equal(f.testRuns(),3,'review-run\'s pass at this HEAD is taken');
 assert.equal(again.reused.source,'review-runのHEADでの検証','named by who ran it (review 004 L2)');
 // An untracked file (the worktree is not the tree that passed) runs the test.
 fs.writeFileSync(path.join(f.repo,'scratch.txt'),'x');
 const dirty=localCheck(f.repo,{head:next.head,base});t.after(()=>fs.rmSync(path.dirname(dirty.evidence),{recursive:true,force:true}));
 assert.equal(f.testRuns(),4);assert.equal(dirty.reused,undefined);
},{mayskip:false}));

Then(...nodeTest('#2866: local-check takes the pass of the review chain\'s command that --pre-commit ran on the same tree, not that of another command or tree',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 // Counterexample 2 of H1: the first review's whole command X, through --pre-commit, then the commit and the review.
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit','--test-command',f.given],f.deps);assert.equal(pre.exitCode,0,pre.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),1,'X ran once, before the commit');
 const {head,base}=at(f),status=path.join(reviewStateDir(f.repo),'001','review','status.json'),entries=()=>loadReviewStatus([status]);
 const taken=localCheck(f.repo,{head,base,reviewStatus:entries()});t.after(()=>fs.rmSync(path.dirname(taken.evidence),{recursive:true,force:true}));
 assert.equal(taken.passed,true,JSON.stringify(taken));assert.equal(f.testRuns(),1,'not run again');
 assert.equal(taken.source,'review-chain');assert.equal(taken.command,f.given);
 assert.equal(verifyLocalCheck(taken.evidence,{head,base,config:null,reviewStatus:entries()}),null);
 // A narrowed command that passed on that tree is not the chain's command: it is not taken for X.
 const record=path.join(reviewStateDir(f.repo),'pre-commit.json'),kept=JSON.parse(fs.readFileSync(record,'utf8'));
 fs.rmSync(path.join(reviewStateDir(f.repo),'recheck-test.json'),{force:true});
 fs.writeFileSync(record,JSON.stringify({...kept,plan:{...kept.plan,command:`${f.given} --narrow`}}));
 const other=localCheck(f.repo,{head,base,reviewStatus:entries()});t.after(()=>fs.rmSync(path.dirname(other.evidence),{recursive:true,force:true}));
 assert.equal(other.reused,undefined);assert.equal(f.testRuns(),2,'X runs');
},{mayskip:false}));

// CodeRabbit on #2873 (src/local-check.mjs): a failed local-check (--fresh too) leaves no pass of that command and tree to
// take: neither the gate's record nor the --pre-commit one; the next local-check runs the test.
Then(...nodeTest('#2866: a failed local-check of a command on a tree makes its earlier passes there not taken again',undefined,async t=>{
 const f=setup(t,{testCommand:true});
 const {head,base}=at(f),argv=localConfig(f.repo,base).testCommand,tree=git(f.repo,'rev-parse','HEAD^{tree}'),dir=reviewStateDir(f.repo);
 const gate=await recheckTestGate({targetDirectory:f.repo,targetHead:head,base:'main'});
 assert.equal(gate.ran,true);assert.equal(f.testRuns(),1);
 f.failTests(true);
 const fresh=localCheck(f.repo,{head,base,reuse:false});t.after(()=>fs.rmSync(path.dirname(fresh.evidence),{recursive:true,force:true}));
 assert.equal(fresh.passed,false);assert.equal(f.testRuns(),2);
 assert.equal(passedGateTest(f.repo,argv),null,'the gate\'s pass is not taken');
 fs.writeFileSync(path.join(dir,'pre-commit.json'),JSON.stringify({schema:'asc-review-pre-commit/v1',status:'passed',tree,base:'main',chain:null,dir:fs.realpathSync(f.repo),plan:{declared:argv},x:{shown:'x',counts:[]}}));
 assert.equal(passedGateTest(f.repo,argv),null,'nor the --pre-commit one');
 const again=localCheck(f.repo,{head,base});t.after(()=>fs.rmSync(path.dirname(again.evidence),{recursive:true,force:true}));
 assert.equal(again.reused,undefined);assert.equal(again.passed,false);assert.equal(f.testRuns(),3,'run again, not taken');
 // Another command on that tree is still taken.
 recordGateTest(f.repo,[...argv,'--other'],tree);
 assert.equal(passedGateTest(f.repo,[...argv,'--other'])?.tree,tree);
},{mayskip:false}));

// CodeRabbit on #2873 (src/host-session.mjs): a pass carries the directory it ran in; local-check (run at the top directory)
// takes only a pass run there, not one a review-run of a subdirectory ran (a relative command runs other tests there).
Then(...nodeTest('#2866: a pass run in a subdirectory of the worktree is not taken for the top directory',undefined,async t=>{
 const f=setup(t,{testCommand:true});
 const head=git(f.repo,'rev-parse','HEAD'),argv=localConfig(f.repo,head).testCommand,tree=git(f.repo,'rev-parse','HEAD^{tree}'),dir=reviewStateDir(f.repo);
 recordGateTest(f.repo,argv,tree,'review-run',path.join(f.repo,'lib'));
 assert.equal(passedGateTest(f.repo,argv),null,'run in lib/');
 const pre=ran=>fs.writeFileSync(path.join(dir,'pre-commit.json'),JSON.stringify({schema:'asc-review-pre-commit/v1',status:'passed',tree,base:'main',chain:null,...(ran?{dir:ran}:{}),plan:{declared:argv},x:{shown:'x',counts:[]}}));
 pre(fs.realpathSync(path.join(f.repo,'lib')));assert.equal(passedGateTest(f.repo,argv),null,'--pre-commit in lib/');
 pre(null);assert.equal(passedGateTest(f.repo,argv),null,'a record that names no directory');
 pre(fs.realpathSync(f.repo));assert.equal(passedGateTest(f.repo,argv)?.source,'review-run --pre-commitのtest');
 recordGateTest(f.repo,argv,tree,'review-run');
 assert.equal(passedGateTest(f.repo,argv)?.source,'review-runのHEADでの検証');
},{mayskip:false}));

// CodeRabbit on #2873 (src/review-run.mjs, Major): review-run records the tree of the HEAD it verified; a commit after the
// verification does not get that pass.
Then(...nodeTest('#2866: review-run records no pass for a HEAD committed after its verification',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 let later=null;
 const r=await f.run(['--request-file',f.requestFile],{runVerification:options=>{const v=runVerification(options);f.commit('lib/later.mjs','export const later=1;\n','later');later=git(f.repo,'rev-parse','HEAD');return v;}});
 assert.ok(later,r.stdout);assert.equal(f.testRuns(),1);
 assert.equal(passedGateTest(f.repo,f.given),null,'the verified pass is not bound to the later tree');
},{mayskip:false}));

// CodeRabbit on #2873 (252b288ce): the review-run after the commit takes the --pre-commit pass only when it ran in the same
// directory; one run in a subdirectory is verified again (and so never recorded as a pass of the top directory).
Then(...nodeTest('#2866: the review after the commit takes a --pre-commit pass only from the same directory',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit','--test-command',f.given],f.deps);assert.equal(pre.exitCode,0,pre.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const stateDir=reviewStateDir(f.repo),file=path.join(stateDir,'pre-commit.json'),record=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(record.dir,fs.realpathSync(f.repo),'the record names where the test ran');
 const tested=()=>preCommitTested({stateDir,worktree:f.repo,base:'main',o:{testCommand:f.given},recheck:false,bound:null,last:null});
 assert.ok(tested(),'the same directory');
 fs.writeFileSync(file,JSON.stringify({...record,dir:fs.realpathSync(path.join(f.repo,'lib'))}));
 assert.equal(tested(),null,'run in lib/');
 const old={...record};delete old.dir;fs.writeFileSync(file,JSON.stringify(old));
 assert.equal(tested(),null,'a record that names no directory');
},{mayskip:false}));
