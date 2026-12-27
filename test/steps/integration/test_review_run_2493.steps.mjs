// Moved 1:1 from test/test_review_run_2493.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2493.feature.
// #2493: a review that failed on its question evidence (here a malformed answer line of an asked question) cannot be
// continued with a re-check. Its Medium stays recorded, and --restart used to be refused for it ("共有のレビュー記録に
// 未解決のHigh・Mediumがある") until the decision owner approved a new first review. The new first review takes the
// failed review's findings over (review.carried), so nothing is dropped and no approval is needed for them.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus} from '../../../src/review-evidence.mjs';
import {reviewRuns} from '../../../src/review-run.mjs';
import {setup,git,CLEAN,INITIAL,stateOf,statusFile} from '../../helpers/review-run-fixtures.mjs';

const failedRecheck=async f=>{
 fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
 f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 assert.equal((await f.run(['--in-scope-question','r0-Q1'])).exitCode,2);
 const [failed]=loadReviewStatus([statusFile(f,'002')]);
 assert.equal(failed.status.status,'failed');assert.equal(failed.status.failure?.cause,'review-question-evidence');assert.equal(failed.status.review.verdict.medium,1);
 return failed;
};

Then(...nodeTest('#2493: --restart after a review that failed on its question evidence carries its Medium without an approval',undefined,async t=>{
 const f=setup(t),failed=await failedRecheck(f);
 // The HEAD moves on, so the failed attempt cannot be retried at its own HEAD.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n');f.review(CLEAN);
 const launches=f.launches().length,restarted=await f.run(['--restart','--request-file',f.requestFile]);
 assert.doesNotMatch(restarted.stdout,/共有のレビュー記録に未解決/);
 assert.equal(f.launches().length,launches+1,restarted.stdout);
 const run=reviewRuns(stateOf(f)).at(-1),[entry]=loadReviewStatus([run.outputDir]);
 assert.equal(entry.status.review.kind,'initial');
 assert.deepEqual(entry.status.review.carried?.statusSha256,[failed.statusSha256],'the failed review findings are carried, not dropped');
},{mayskip:false}));

Then(...nodeTest('#2493: a completed review with an open Medium still refuses --restart (the approval rule is unchanged)',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC findings\n- M1 fix the calculation\nASC-REVIEW high=0 medium=1 low=0\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.review(CLEAN);const launches=f.launches().length,restarted=await f.run(['--restart']);
 assert.equal(restarted.exitCode,2,restarted.stdout);assert.match(restarted.stdout,/--restartを受け付けない/);assert.equal(f.launches().length,launches);
},{mayskip:false}));

Then(...nodeTest('#2493: two failed attempts of the same re-check are both carried by --restart',undefined,async t=>{
 const f=setup(t),failed=await failedRecheck(f);
 const again=await f.run(['--in-scope-question','r0-Q1']);assert.equal(again.exitCode,2,again.stdout);
 const second=reviewRuns(stateOf(f)).at(-1),[retry]=loadReviewStatus([second.outputDir]);
 assert.notEqual(retry.statusSha256,failed.statusSha256);assert.equal(retry.status.failure?.cause,'review-question-evidence');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n');f.review(CLEAN);
 const launches=f.launches().length,restarted=await f.run(['--restart','--request-file',f.requestFile]);
 assert.equal(f.launches().length,launches+1,restarted.stdout);
 const [entry]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
 assert(entry.status.review.carried?.statusSha256.includes(retry.statusSha256),JSON.stringify(entry.status.review.carried?.statusSha256));
},{mayskip:false}));

// (review M1) Only the failed re-check's own findings are taken over: an open Medium of another review of the branch
// (here a completed review recorded from another worktree) beside it still refuses --restart without an approval.
Then(...nodeTest('#2493: a failed re-check beside another open Medium of the branch still refuses --restart',undefined,async t=>{
 const f=setup(t);await failedRecheck(f);
 const {recordReview}=await import('../../../src/review-ledger.mjs');
 const common=path.dirname(stateOf(f)),head=git(f.repo,'rev-parse','HEAD');
 recordReview({commonDir:common,branch:'feature',review:{dir:'/elsewhere',targetHead:head,files:['/elsewhere/status.json'],statusSha256:['e'.repeat(64)],high:0,medium:1,results:[INITIAL]}});
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n');f.review(CLEAN);
 const launches=f.launches().length,restarted=await f.run(['--restart','--request-file',f.requestFile]);
 assert.equal(restarted.exitCode,2,restarted.stdout);assert.match(restarted.stdout,/共有のレビュー記録に未解決/);assert.equal(f.launches().length,launches);
},{mayskip:false}));

// (CodeRabbit on cc29f809f) The new first review keeps the failed chain's original request and verification: the
// chain's command is the new review's, and another command, --no-test or another request is not taken over without an
// approval (nothing is launched).
Then(...nodeTest('#2493: --restart after a failed re-check keeps the chain request and test command',undefined,async t=>{
 const f=setup(t);await failedRecheck(f);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n');f.review(CLEAN);
 const launches=f.launches().length;
 for(const extra of [['--test-command',`${f.given} --other`],['--no-test','no tests here']]){
  const refused=await f.run(['--restart','--request-file',f.requestFile,...extra]);
  assert.equal(refused.exitCode,2,refused.stdout);assert.match(refused.stdout,/引き継ぐ再確認の鎖は検証の命令/);assert.equal(f.launches().length,launches);
 }
 fs.writeFileSync(f.requestFile,'別の依頼');
 const other=await f.run(['--restart','--request-file',f.requestFile]);
 assert.equal(other.exitCode,2,other.stdout);assert.match(other.stdout,/引き継ぐ失敗した再確認の鎖と、元要求が一致しない/);assert.equal(f.launches().length,launches);
 fs.writeFileSync(f.requestFile,'原文');
 const restarted=await f.run(['--restart','--request-file',f.requestFile]);
 assert.equal(f.launches().length,launches+1,restarted.stdout);
 const run=reviewRuns(stateOf(f)).at(-1),binding=JSON.parse(fs.readFileSync(path.join(path.dirname(run.outputDir),'binding.json'),'utf8'));
 assert.equal(binding.test,f.given,'the chain command stays the command of the new chain');
},{mayskip:false}));
