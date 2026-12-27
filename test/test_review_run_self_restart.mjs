// #2611 (4): after two re-checks left a High or Medium open, `review-run --restart` starts the new first review itself when
// the facts it can measure hold: a fix commit after the last findings, the chain's test passed at that HEAD, no design
// escalation in the chain, no broken record, and progress since an earlier such start. It carries the open findings
// (review.carried) and records what it applied. Anything else is refused as before, and the decision owner's path
// (host-session) is still named. The decision owner's consent is kept by the parent Agent (review.md); the CLI does not
// prove it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus,carriedProblem,DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import {sessionOptions} from '../src/host-session.mjs';
import * as reviewRun from '../src/review-run.mjs';
const {reviewRuns,openChain}=reviewRun;
import {mergeCheck} from '../src/merge-check.mjs';
import {git,setup,INITIAL,CLEAN,stateOf,reviewStatusLists} from './helpers/review-run-fixtures.mjs';

const OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';

/** The first review and two re-checks leave a Medium open (the limit). */
async function capped(t,{testCommand}={}){
 const f=setup(t,testCommand?{testCommand:true}:{});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');
 const limit=await f.run([]);assert.equal(limit.exitCode,0,limit.stdout);assert.match(limit.stdout,/2回目の再確認でもHigh・Mediumが残った/);
 return f;
}
/** merge-check's reviewEvidence for the chain review-run names (its --review-status list), on a PR at HEAD from main. */
const mergeEvidence=(f,stdout)=>{
 if(!git(f.repo,'remote'))git(f.repo,'remote','add','origin','https://github.com/o/r.git');
 const files=reviewStatusLists(stdout).at(-1),head=git(f.repo,'rev-parse','HEAD'),start=git(f.repo,'merge-base','main','HEAD');
 assert(files?.length,stdout);
 const pr={number:7,state:'OPEN',isDraft:false,merged:false,headRefOid:head,headRefName:'feature',headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:start,mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,isInMergeQueue:false,body:'Relates to #1',closingIssuesReferences:{totalCount:0,nodes:[]}};
 const ok=data=>({status:0,stdout:JSON.stringify(data),stderr:''});
 const runner=asked=>{const args=asked[0]==='api'&&asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked;
  if(args[1]==='graphql'&&/pullRequest\(/.test(args[3]??'')&&!/commits\(first|reviews\(first/.test(args[3]))return ok({data:{repository:{pullRequest:{...pr,reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false,endCursor:null},nodes:[]}}}}});
  if(/^repos\/o\/r\/compare\/main\.\.\./.test(args[1]??''))return ok({status:'ahead',ahead_by:1,behind_by:0,files:[],merge_base_commit:{sha:start}});
  return {status:1,stdout:'',stderr:'HTTP 404'};};
 return {files,evidence:mergeCheck({repo:'o/r',pr:7,head,base:'main',reviewStatus:loadReviewStatus(files)},{runner,sleep:()=>{}}).items.find(i=>i.name==='reviewEvidence')};
};
const restart=(f,extra=[])=>f.run(['--request-file',f.requestFile,'--restart',...extra]);
const refusedWithout=async(f,extra,why)=>{
 const launches=f.launches().length,runs=reviewRuns(stateOf(f)).length,r=await restart(f,extra);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,launches,`nothing launched: ${r.stdout}`);
 assert.equal(reviewRuns(stateOf(f)).length,runs,'no run directory');
 assert.match(r.stdout,why);
 assert.match(r.stdout,/host-session claude /,'the decision owner\'s path is still named');
 return r;
};

test('#2611: given the re-check limit and a fix commit whose test passes, when --restart is given, then review-run starts the new first review itself, carries the open Medium and records the conditions, the HEAD, the test and the carried findings',async t=>{
 const f=await capped(t),before=openChain(f.repo);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 const launches=f.launches().length,tests=f.testRuns(),r=await restart(f);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.launches().length,launches+1,r.stdout);
 assert.equal(f.testRuns(),tests+1,'the chain\'s test ran at the HEAD');
 const run=reviewRuns(stateOf(f)).at(-1),[entry]=loadReviewStatus([run.outputDir]);
 assert.equal(entry.status.review.kind,'initial');
 assert.deepEqual(entry.status.review.carried?.statusSha256,before.statusSha256,'the open findings are carried');
 const record=JSON.parse(fs.readFileSync(path.join(run.dir,reviewRun.SELF_RESTART_FILE??'self-restart.json'),'utf8'));
 assert.equal(record.schema,'asc-review-self-restart/v1');
 assert.equal(record.head,git(f.repo,'rev-parse','HEAD'));
 assert.deepEqual(record.conditions.map(c=>c.id),['limit','fix-commit','test','no-escalation','records','progress']);
 assert(record.conditions.every(c=>typeof c.detail==='string'&&c.detail),JSON.stringify(record.conditions));
 assert.deepEqual(record.carried,before.statusSha256);
 assert.deepEqual(record.open,{high:0,medium:1});
 assert.match(record.test.join('\n'),/✔|pass/,'the test result at the HEAD');
 assert.match(r.stdout,/新しい初回のレビューを自分で起動した/);
 assert.match(fs.readFileSync(path.join(run.dir,'request.md'),'utf8'),/原文/,'the chain\'s original request');
 // The chain the CLI started is the one merge-check takes: the new first review carried every open finding and resolved them.
 assert.equal(carriedProblem([entry],[entry],before),null,'it took the open findings over');
 assert.equal(openChain(f.repo),null,'nothing is left open after the clean new first review');
 // (review M1) merge-check itself takes the chain review-run names: its groups, base, scope and carried findings.
 const {files,evidence}=mergeEvidence(f,r.stdout);
 assert(files.at(-1).startsWith(run.outputDir),JSON.stringify(files));
 assert.equal(evidence?.status,'pass',JSON.stringify(evidence));
});

test('#2611: given the re-check limit, when no fix commit follows the findings (same HEAD, an empty commit, or only a base merge), then --restart is refused',async t=>{
 const f=await capped(t);f.review(CLEAN);
 await refusedWithout(f,[],/是正のcommitが無い/);
 git(f.repo,'commit','-q','--allow-empty','-m','empty');
 await refusedWithout(f,[],/是正のcommitが無い/);
 git(f.repo,'checkout','-q','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# base moved\n');git(f.repo,'commit','-qam','base');git(f.repo,'checkout','-q','feature');
 git(f.repo,'merge','-q','--no-edit','main');
 await refusedWithout(f,[],/是正のcommitが無い/);
});

test('#2611: given the re-check limit and a fix commit, when the test fails or is not run at the HEAD, then --restart is refused',async t=>{
 const f=await capped(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 f.failTests(true);
 const launches=f.launches().length,failed=await restart(f);
 assert.equal(failed.exitCode,2,failed.stdout);assert.equal(f.launches().length,launches);
 f.failTests(false);
 await refusedWithout(f,['--no-test','急ぐ'],/testを実行しない/);
});

test('#2611: given the re-check limit, when a record of the chain is broken, then --restart is refused',async t=>{
 const f=await capped(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 const first=path.join(stateOf(f),'001','review','result.txt');fs.appendFileSync(first,'\nchanged after\n');
 const launches=f.launches().length,r=await restart(f);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,launches,r.stdout);
 assert.match(r.stdout,/使えない|壊れて|照合できない/);
});

test('#2611: given a chain started by such a restart that reached the limit again with as many findings open, when --restart is given again, then it is refused as no progress',async t=>{
 const f=await capped(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(OPEN.replace('unresolved (lib/calc.mjs:1, NaN for "x")','add ignores strings'));
 const started=await restart(f);assert.equal(started.exitCode,0,started.stdout);
 f.review(OPEN);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-1;\n','fix 4');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-2;\n','fix 5');
 const limit=await f.run([]);assert.equal(limit.exitCode,0,limit.stdout);assert.match(limit.stdout,/2回目の再確認でもHigh・Mediumが残った/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-3;\n','fix 6');f.review(CLEAN);
 await refusedWithout(f,[],/進展が無い/);
});

// (review Q1) A first review that takes over a failed re-check of the started chain (partialInitialRetry) carries its
// findings without a record of its own; the count goes on from the earlier start, not from the beginning.
test('#2611: given a started chain continued by a new first review over a failed re-check, when it reaches the limit again with as many findings open, then --restart is refused as no progress',async t=>{
 const f=await capped(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');
 // The started first review resolves the Medium and asks a question; its re-check then fails on the answer line.
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const started=await restart(f);assert.equal(started.exitCode,0,started.stdout);assert.match(started.stdout,/新しい初回のレビューを自分で起動した/);
 // The re-check fails on its question evidence (a malformed answer line), and the HEAD moves on.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-1;\n','fix 4');
 f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 add ignores strings: unresolved (lib/calc.mjs:1)\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 const failed=await f.run(['--in-scope-question','r0-Q1']);assert.equal(failed.exitCode,2,failed.stdout);
 {const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);assert.equal(entry.status.failure?.cause,'review-question-evidence',failed.stdout);}
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-2;\n','fix 5');f.review(OPEN);
 const retried=await restart(f);assert.equal(retried.exitCode,0,retried.stdout);
 const retry=reviewRuns(stateOf(f)).at(-1);
 assert.equal(retry.status.review.kind,'initial');assert(retry.status.review.carried?.statusSha256?.length,'it carried the failed re-check');
 assert.equal(fs.existsSync(path.join(retry.dir,reviewRun.SELF_RESTART_FILE)),false,'not a start after the limit');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-3;\n','fix 6');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-4;\n','fix 7');
 const limit=await f.run([]);assert.equal(limit.exitCode,0,limit.stdout);assert.match(limit.stdout,/2回目の再確認でもHigh・Mediumが残った/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||-5;\n','fix 8');f.review(CLEAN);
 await refusedWithout(f,[],/進展が無い/);
});

test('#2611: given the re-check limit, when --restart names another request than the chain\'s, then it is refused (the chain keeps its request)',async t=>{
 const f=await capped(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 fs.writeFileSync(f.requestFile,'別の依頼');
 await refusedWithout(f,[],/元要求/);
});

test('#2611: given open findings before the limit, when --restart is given after a fix commit, then it is still refused (re-check first)',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');f.review(CLEAN);
 const launches=f.launches().length,r=await restart(f);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,launches);
 assert.match(r.stdout,/--restartを受け付けない/);
});

test('#2611: given the re-check limit, when the fix goes through --restart --pre-commit and a commit, then the test runs before the commit and the call after it starts the new first review',async t=>{
 const f=await capped(t);f.review(CLEAN);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||NaN;\n');
 const tests=f.testRuns(),pre=await restart(f,['--pre-commit']);
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.testRuns(),tests+1,'the chain\'s test before the commit');
 git(f.repo,'commit','-qam','fix 3');
 const launches=f.launches().length,r=await restart(f);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,launches+1,r.stdout);
 assert.match(r.stdout,/新しい初回のレビューを自分で起動した/);
});

const ESCALATE=prior=>['## ASC findings',`- M1 [source ${prior}]: resolved`,'- M2 Another category raises the same question: unresolved (lib/calc.mjs:1, requirement)',
 DESIGN_ESCALATION_HEADING,JSON.stringify({source:prior,resolved:'M1',newFinding:'M2',reason:'Another category raises the same question.',alternatives:['Move the judgement to its owner.']}),'ASC-REVIEW high=0 medium=1 low=0'].join('\n');
test('#2611: given the second re-check escalated to a design review, when the fix is committed, tests pass and --restart is given, then nothing is started',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.review(OPEN);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 1');assert.equal((await f.run([])).exitCode,0);
 const [first]=loadReviewStatus([path.join(stateOf(f),'002','review')]);
 f.review(ESCALATE(first.statusSha256));f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');
 const escalated=await f.run([]);assert.equal(escalated.exitCode,0,escalated.stdout);assert.match(escalated.stdout,/設計の見直し/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 const launches=f.launches().length,r=await restart(f);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,launches,r.stdout);
 assert.match(r.stdout,/設計の見直しに切り替え/);
});

test('#2611: given the open findings were settled by a review outside the record, when --restart is given, then it is the ordinary restart of a settled chain (no self-start record, nothing carried)',async t=>{
 const f=await capped(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 const out=path.join(f.root,'outside');
 const state=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',out]));
 assert.equal(state.status,'completed',state.error);assert.equal(openChain(f.repo),null,'the review outside the record settled the Medium');
 const r=await restart(f);
 assert.equal(r.exitCode,0,r.stdout);assert.doesNotMatch(r.stdout,/自分で起動した/);
 const run=reviewRuns(stateOf(f)).at(-1),[entry]=loadReviewStatus([run.outputDir]);
 assert.equal(fs.existsSync(path.join(run.dir,reviewRun.SELF_RESTART_FILE)),false,'not the start after the limit');
 assert.equal(entry.status.review.carried,undefined,'nothing is left to carry');
});

test('#2611: given a github.com origin and GitHub that cannot be read, when --restart starts the new first review, then it still starts and its request says the reference was not read',async t=>{
 const f=await capped(t);git(f.repo,'remote','add','origin','https://github.com/example-owner/example-repo.git');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','fix 3');f.review(CLEAN);
 let reads=0;const gh=()=>{reads++;throw Error('gh is unavailable');};
 const launches=f.launches().length,r=await f.run(['--request-file',f.requestFile,'--restart'],{gh});
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,launches+1,r.stdout);
 assert(reads>0,'the PR was asked for');
 const run=reviewRuns(stateOf(f)).at(-1);
 assert.match(fs.readFileSync(path.join(run.dir,'request.md'),'utf8'),/参考：PRの本文と判断者の決定の記録[\s\S]*読めなかった（the PR was not read: gh is unavailable/);
});
