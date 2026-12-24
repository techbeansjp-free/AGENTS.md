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
