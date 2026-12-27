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
import {git,setup,INITIAL,CLEAN,stateOf} from './helpers/review-run-fixtures.mjs';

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
