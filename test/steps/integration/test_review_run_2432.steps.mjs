// Moved 1:1 from test/test_review_run_2432.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2432.feature.
// #2432 (r0-Q1): review-run's submission guidance after a new first review the decision owner allowed, when the PR
// branch had taken a base merge in first (the shape of PR #2423). The carried scope is a first-parent base advance only
// merge-check can attest from GitHub; review-run must name that, not report open findings it cannot see.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openChain} from '../../../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,hostReview} from '../../helpers/review-run-fixtures.mjs';

const shape=async(t,{leak=false}={})=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 // The leak takes in a branch commit before the reviewed HEAD: part of the earlier scope, not all of it (when the base
 // takes the reviewed HEAD itself in, the whole scope is the base's: test/steps/integration/test_review_run_2502.steps.mjs).
 if(leak){f.commit('lib/early.mjs','export const early=1;\n');f.commit('lib/late.mjs','export const late=1;\n');}
 f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const owed=openChain(f.repo);assert(owed?.medium>0,'the earlier chain left a Medium open');
 const work=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'checkout','-q','main');fs.writeFileSync(path.join(f.repo,'side.txt'),'side\n');git(f.repo,'add','side.txt');git(f.repo,'commit','-qm','base advance');
 // A counterexample: the base took the branch's reviewed work in, so the gap is no base advance.
 if(leak)git(f.repo,'merge','-q','--no-ff','-m','base took branch work',`${work}~1`);
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','merge base','main');
 f.review(CLEAN);
 const out=path.join(stateOf(f),'002','review');
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 return {f,owed};
};

Then(...nodeTest('#2432 r0-Q1: after a base merge and an allowed new first review, review-run gives the submission guidance and names merge-check for the base advance',undefined,async t=>{
 const {f,owed}=await shape(t);
 assert.deepEqual(openChain(f.repo)?.statusSha256,owed.statusSha256,'the earlier record stays open until merge-check attests the base');
 const replay=await f.run([]),text=String(replay.stdout);
 assert.equal(replay.exitCode,0,text);
 assert.doesNotMatch(text,/先行レビューに未解決の指摘があるため、提出案内を出さない/);
 assert.match(text,/merge-check/);
 assert.match(text,/baseの進行/);
 assert.match(text,/status\.json/,'the evidence for merge-check is listed');
 assert.deepEqual(openChain(f.repo)?.statusSha256,owed.statusSha256,'the guidance settles nothing: only merge-check\'s receipt does');
 // A later commit is reviewed as the next step of the same chain and gets the same guidance, not the stop.
 f.commit('lib/more.mjs','export const more=1;\n');
 const next=await f.run([]),nextText=String(next.stdout);
 assert.equal(next.exitCode,0,nextText);
 assert.doesNotMatch(nextText,/先行レビューに未解決の指摘がある/);
 assert.match(nextText,/baseの進行/);
 assert.deepEqual(openChain(f.repo)?.statusSha256,owed.statusSha256);
},{mayskip:false}));

Then(...nodeTest('#2432 r0-Q1: the base taking the branch work in still stops the submission guidance',undefined,async t=>{
 const {f}=await shape(t,{leak:true});
 const replay=await f.run([]),text=String(replay.stdout);
 assert.notEqual(replay.exitCode,0,text);
 assert.match(text,/先行レビューに未解決の指摘があるため、提出案内を出さない/);
},{mayskip:false}));
