// Moved 1:1 from test/test_review_run_2502.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2502.feature.
// #2502: another change merged the reviewed HEAD of an earlier chain into the base. That chain can no longer be merge
// evidence (its first review does not start at the PR's merge base); merge-check tells it with GitHub's merge base (not
// guessed here from local refs) and names the new first review. That review carries the open findings, and review-run's
// guidance names merge-check. Every re-check stop that sends the parent to a full review names that review too.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openChain} from '../../../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,hostReview} from '../../helpers/review-run-fixtures.mjs';

const shape=async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const owed=openChain(f.repo);assert(owed?.medium>0,'the earlier chain left a Medium open');
 const reviewed=git(f.repo,'rev-parse','HEAD');
 // Another PR merges the reviewed HEAD into main; this branch merges main back.
 git(f.repo,'checkout','-q','main');fs.writeFileSync(path.join(f.repo,'side.txt'),'side\n');git(f.repo,'add','side.txt');git(f.repo,'commit','-qm','base advance');
 git(f.repo,'merge','-q','--no-ff','-m','another PR merged the reviewed HEAD',reviewed);
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','merge base','main');
 return {f,owed};
};

Then(...nodeTest('#2502: a new first review from the merge base after it carries the findings, and review-run names merge-check',undefined,async t=>{
 const {f,owed}=await shape(t);
 f.review(CLEAN);
 const out=path.join(stateOf(f),'002','review');
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 const replay=await f.run([]),text=String(replay.stdout);
 assert.equal(replay.exitCode,0,text);
 assert.doesNotMatch(text,/先行レビューに未解決の指摘があるため、提出案内を出さない/);
 assert.match(text,/別の変更でこのレビューの起点/);
 assert.match(text,/merge-check/);
 assert.deepEqual(openChain(f.repo)?.statusSha256,owed.statusSha256,'only merge-check\'s receipt settles the earlier record');
},{mayskip:false}));

Then(...nodeTest('#2502: a re-check stop that sends the parent to a full review names the new first review with its required arguments',undefined,async t=>{
 const {f}=await shape(t);
 const {remediationScope}=await import('../../../src/host-session.mjs');
 const reviewed=JSON.parse(fs.readFileSync(path.join(stateOf(f),'001','review','status.json'),'utf8')).targetHead,fixed=git(f.repo,'rev-parse','main~1');
 f.commit('lib/fix.mjs','export const fix=1;\n');
 const first=path.join(stateOf(f),'001','review'),before=f.launches().length;
 // A re-check too large to split.
 await assert.rejects(hostReview(f,f.repo,path.join(f.root,'split'),'repo 再確認',['--previous-review',first],{diffMaxBytes:120,diffMaxParts:1}),error=>/too large/.test(error.message)&&/host-session <host> <worktree> --name <name> .*--diff-base main /.test(error.message));
 assert.equal(f.launches().length,before);
 // A rewritten branch; a base that is not a branch (Git tells it, not the form) is not shown as the base to start from.
 assert.throws(()=>remediationScope({targetDirectory:f.repo,targetHead:fixed,previousHead:reviewed,base:'main'}),error=>/branch was rewritten/.test(error.message)&&/--name <name> .*--diff-base main /.test(error.message)&&/decision owner's approval/.test(error.message));
 git(f.repo,'tag','base-tag','main');
 assert.throws(()=>remediationScope({targetDirectory:f.repo,targetHead:fixed,previousHead:reviewed,base:'base-tag'}),error=>/--diff-base <base branch> /.test(error.message)&&!/--diff-base base-tag/.test(error.message));
},{mayskip:false}));

// #2502 (decision 3): merge-check's stop names only commands it can state itself, and each way on from it runs as written.
// With a Medium open: the fix and its re-check (review-run with the same arguments), then --restart once nothing is open.
// (The approved host-session way into the record's next number is the first test of this file; nothing open is the fast-forward test
// of test/steps/integration/test_review_run_2489.steps.mjs.)
Then(...nodeTest('#2502: every way on that the stop of a chain whose reviewed HEAD is in the base names runs as written',undefined,async t=>{
 const {headInBaseWay}=await import('../../../src/review-evidence.mjs');
 const way=headInBaseWay('main');
 assert.match(way,/host-session <host> <worktree> --name <name> .*--diff-base main --prompt-file <request file> --output-dir <dir>/);
 assert.match(way,/with nothing open, run review-run with the same arguments without --in-scope-question and --unreached-question, and with --restart/);
 assert.match(way,/with High or Medium open, fix them and re-check with review-run with the same arguments \(without --restart\), then, once nothing is open, run it without those question arguments and with --restart/);
 assert.doesNotMatch(way,/prints/,'no promise of what another command prints');
 const {f}=await shape(t);
 f.commit('lib/fix.mjs','export const fix=1;\n');
 f.review(['## ASC findings','- M1 [source x]: resolved','ASC-REVIEW high=0 medium=0 low=0',''].join('\n'));
 const before=f.launches().length,recheck=await f.run([]);
 assert.equal(f.launches().length,before+1,'the re-check (one that merge-check will not accept) runs');
 assert.equal(openChain(f.repo),null,recheck.stdout);
 f.review(CLEAN);
 const restarted=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(restarted.exitCode,0,restarted.stdout);assert.equal(f.launches().length,before+2,'--restart starts the new first review');
 assert.match(restarted.stdout,/merge-check/);
},{mayskip:false}));
