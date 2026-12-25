// #2502: another change merged the reviewed HEAD of an earlier chain into the base. That chain can no longer be merge
// evidence (its first review does not start at the PR's merge base), so review-run does not spend a re-check on it and
// names the new first review; that review carries the open findings, and review-run's guidance names merge-check.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openChain} from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,hostReview} from './helpers/review-run-fixtures.mjs';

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

test('#2502: a re-check of a chain whose reviewed HEAD is in the base is not launched, and the new first review is named',async t=>{
 const {f,owed}=await shape(t);
 f.commit('lib/fix.mjs','export const fix=1;\n');
 const before=f.launches().length,result=await f.run([]),text=String(result.stdout);
 assert.equal(result.exitCode,2,text);
 assert.equal(f.launches().length,before,'no Reviewer is launched for a chain merge-check cannot accept');
 assert.match(text,/別の変更でbaseに入った/);
 assert.match(text,/host-session claude .*--diff-base/,'the command of the new first review');
 assert.match(text,/判断者が許可した場合だけ/,'open findings: the new first review needs the decision owner');
 assert.deepEqual(openChain(f.repo)?.statusSha256,owed.statusSha256,'the stop settles nothing');
});

// (CodeRabbit on 952fb63b2) The base the new first review starts from is the one host-session found, not the stale local
// branch the chain recorded: a review from it would not start at the PR's merge base either.
test('#2502: with a local base branch not updated since, the new first review named starts from its remote branch',async t=>{
 const {f}=await shape(t);
 const stale=git(f.repo,'rev-parse','main~1');
 git(f.repo,'update-ref','refs/remotes/origin/main',git(f.repo,'rev-parse','main'));git(f.repo,'branch','-f','main',stale);
 f.commit('lib/fix.mjs','export const fix=1;\n');
 const before=f.launches().length,result=await f.run([]),text=String(result.stdout);
 assert.equal(result.exitCode,2,text);assert.equal(f.launches().length,before);
 assert.match(text,/別の変更でbaseに入った/);
 assert.match(text,/host-session claude .*--diff-base origin\/main /,'the base host-session found');
 assert.doesNotMatch(text,/--diff-base main /);
});

test('#2502: a new first review from the merge base after it carries the findings, and review-run names merge-check',async t=>{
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
});

test('#2502: host-session refuses a re-check of that chain before launching, and names the new first review',async t=>{
 const {f}=await shape(t);
 f.commit('lib/fix.mjs','export const fix=1;\n');
 const before=f.launches().length,previous=path.join(stateOf(f),'001','review');
 assert(fs.existsSync(path.join(previous,'status.json')),'the earlier chain is the first run of the record');
 await assert.rejects(hostReview(f,f.repo,path.join(f.root,'recheck'),'repo 再確認',['--previous-review',previous]),error=>error.code==='ASC_HEAD_IN_BASE'&&/main now contains/.test(error.message)&&/--diff-base main/.test(error.message));
 assert.equal(f.launches().length,before);
});

// A first review run with host-session --diff-base <commit> (a SHA, a tag) recorded a base that never moves. The base it
// was taken from is read too: the remote's default branch that contains that commit, whatever form the revision has.
test('#2502: host-session also refuses the re-check when the first review recorded its base as a commit (a SHA of any length, a tag)',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const {sessionOptions,headInBaseStop,remediationScope}=await import('../src/host-session.mjs');
 const fixed=git(f.repo,'merge-base','main','HEAD'),first=path.join(f.root,'first');
 f.review(INITIAL);
 const launched=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base',fixed,'--output-dir',first]));
 assert.equal(launched.status,'completed');
 const reviewed=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'checkout','-q','main');fs.writeFileSync(path.join(f.repo,'side.txt'),'side\n');git(f.repo,'add','side.txt');git(f.repo,'commit','-qm','base advance');
 git(f.repo,'merge','-q','--no-ff','-m','another PR merged the reviewed HEAD',reviewed);
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','merge base','main');
 f.commit('lib/fix.mjs','export const fix=1;\n');
 const recheck=()=>hostReview(f,f.repo,path.join(f.root,`recheck-${Date.now()}`),'repo 再確認',['--previous-review',first]);
 // Without a remote default branch, nothing shows where the commit came from: no stop of this kind.
 assert.doesNotThrow(()=>headInBaseStop(f.repo,reviewed,fixed));
 git(f.repo,'update-ref','refs/remotes/origin/main',git(f.repo,'rev-parse','main'));git(f.repo,'symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main');
 const before=f.launches().length;
 await assert.rejects(recheck(),error=>error.code==='ASC_HEAD_IN_BASE'&&/origin\/main now contains/.test(error.message)&&new RegExp(`as ${fixed} \\(${fixed}\\)`).test(error.message)&&/--diff-base origin\/main/.test(error.message));
 assert.equal(f.launches().length,before);
 // The form of a revision that does not move is not read: a short SHA and a tag recorded as the base stop alike.
 git(f.repo,'tag','reviewed-base',fixed);
 for(const recorded of [fixed.slice(0,9),'reviewed-base'])assert.throws(()=>headInBaseStop(f.repo,reviewed,recorded),error=>error.code==='ASC_HEAD_IN_BASE'&&/--diff-base origin\/main/.test(error.message),recorded);
 // A default branch that does not contain the reviewed HEAD is no such base.
 git(f.repo,'update-ref','refs/remotes/origin/main',fixed);
 assert.doesNotThrow(()=>headInBaseStop(f.repo,reviewed,fixed),'the default branch does not contain the reviewed HEAD');
 // A recorded branch is read as it is now only: a default branch holding both its tip and the reviewed HEAD (a PR into a
 // release branch that main merged back) does not stop it, since merge-check may accept that chain.
 git(f.repo,'branch','-f','release',fixed);git(f.repo,'update-ref','refs/remotes/origin/main',git(f.repo,'rev-parse','main'));
 assert.doesNotThrow(()=>headInBaseStop(f.repo,reviewed,'release'),'a branch base that does not contain the reviewed HEAD');
 assert.throws(()=>headInBaseStop(f.repo,reviewed,'main'),error=>error.code==='ASC_HEAD_IN_BASE','a branch base that contains it');
 // A local branch base not updated since is read as its remote branch of the same name.
 git(f.repo,'branch','-f','stale',fixed);git(f.repo,'update-ref','refs/remotes/origin/stale',git(f.repo,'rev-parse','main'));
 assert.throws(()=>headInBaseStop(f.repo,reviewed,'stale'),error=>error.code==='ASC_HEAD_IN_BASE'&&/origin\/stale now contains/.test(error.message)&&error.base==='origin/stale','a stale local branch');
 // (CodeRabbit on 952fb63b2) A tag that holds the reviewed HEAD stops too, and is not shown as the base to start from.
 git(f.repo,'tag','merged-tag',git(f.repo,'rev-parse','main'));
 assert.throws(()=>headInBaseStop(f.repo,reviewed,'merged-tag'),error=>error.code==='ASC_HEAD_IN_BASE'&&error.base===null&&/--diff-base <base branch>/.test(error.message)&&!/--diff-base merged-tag/.test(error.message),'a tag');
 git(f.repo,'update-ref','-d','refs/remotes/origin/stale');
 // Without a default branch, a re-check too large to split names the new first review (not the recorded commit as base).
 git(f.repo,'symbolic-ref','--delete','refs/remotes/origin/HEAD');
 await assert.rejects(hostReview(f,f.repo,path.join(f.root,'split'),'repo 再確認',['--previous-review',first],{diffMaxBytes:120,diffMaxParts:1}),error=>error.code!=='ASC_HEAD_IN_BASE'&&/too large/.test(error.message)&&/host-session <host> <worktree> --name <name> .*--diff-base <base branch>/.test(error.message));
 assert.equal(f.launches().length,before);
 // Where the base cannot be told here, a re-check stop that sends the parent to a full review names the same way on.
 assert.throws(()=>remediationScope({targetDirectory:f.repo,targetHead:fixed,previousHead:reviewed,base:'main'}),error=>/branch was rewritten/.test(error.message)&&/host-session <host> <worktree> --name <name> .*--diff-base main/.test(error.message)&&/decision owner's approval/.test(error.message));
});
