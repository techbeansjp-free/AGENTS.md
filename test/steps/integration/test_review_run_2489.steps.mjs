// Moved 1:1 from test/test_review_run_2489.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2489.feature.
// #2489: after the last review, a clean merge of the base alone leaves nothing to re-check. host-session refuses the
// launch (merge-check accepts the existing chain), and review-run used to exit 1 with the guidance of a real stop (fix
// the diagnosis and run again, do not merge). Now that case exits 0 and names merge-check with the existing chain; a
// real stop before the launch keeps its non-zero exit and its diagnosis.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {git,setup,CLEAN,reviewStatusLists,stateOf,commandWords} from '../../helpers/review-run-fixtures.mjs';
import {runReviewRun} from '../../../src/review-run.mjs';

const mergeBase=f=>{
 git(f.repo,'checkout','-q','main');f.commit('docs/other.md','other\n','base advances');
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','Merge main','main');
};

Then(...nodeTest('#2489: a clean merge of the base after the last review exits 0, launches nothing and names merge-check with the existing chain',undefined,async t=>{
 const f=setup(t);f.review(CLEAN);
 fs.writeFileSync(f.requestFile,'原文');const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 mergeBase(f);
 const launches=f.launches().length;
 const merged=await f.run([]);
 assert.equal(merged.exitCode,0,merged.stdout);assert.equal(f.launches().length,launches,'no Reviewer launched');
 assert.match(merged.stdout,/再確認は要らない（baseの衝突の無い取込みだけ）。Reviewerを起動していない。merge-checkは前のレビューの鎖をそのまま受け付ける/);
 assert.match(merged.stdout,/^次: merge-checkへ進む。merge-checkには --review-status \S+\/001\/review\/status\.json$/m);
 // #2502: merge-check may still refuse the chain (its first reviewed HEAD in the base, told with GitHub's merge base): the
 // new first review is named, as this call with --restart.
 assert.match(merged.stdout,/merge-checkがGitHubのmerge baseで判定する.*同じ引数（--in-scope-question・--unreached-questionは外す）に--restartを付けて実行する: node \S+ review-run .* --restart。?$/m);
 assert(reviewStatusLists(merged.stdout).some(w=>w.length===1&&w[0].endsWith('/001/review/status.json')),merged.stdout);
 assert.doesNotMatch(merged.stdout,/上の診断を直して|上の原因を直した後に|mergeせず/,'no guidance of a real stop');
 assert.equal(fs.existsSync(path.join(stateOf(f),'002')),false,'no run directory is left');
},{mayskip:false}));

Then(...nodeTest('#2489: a real stop before the launch keeps exit 1 and its diagnosis',undefined,async t=>{
 const f=setup(t);f.review(CLEAN);
 fs.writeFileSync(f.requestFile,'原文');const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','change');
 const launches=f.launches().length;
 const stopped=await f.run([],{runHostSession:async()=>{throw Error('launch failed');}});
 assert.equal(stopped.exitCode,1,stopped.stdout);assert.equal(f.launches().length,launches);
 assert.match(stopped.stdout,/Reviewerを起動していない（host-sessionが起動前に止めた）: launch failed/);
 assert.match(stopped.stdout,/次: 上の診断を直して同じ命令を実行する/);assert.match(stopped.stdout,/上の原因を直した後に、同じ引数/);
},{mayskip:false}));

Then(...nodeTest('#2489: a clean merge after a review that left a Medium open still stops: the Medium is to be fixed first',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC findings\n- M1 add ignores strings\nASC-REVIEW high=0 medium=1 low=0\n');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 mergeBase(f);
 const merged=await f.run([]);
 assert.notEqual(merged.exitCode,0,merged.stdout);assert.doesNotMatch(merged.stdout,/再確認は要らない（baseの衝突の無い取込みだけ）/);
},{mayskip:false}));

Then(...nodeTest('#2489: an empty commit next to the clean merge is not only clean base merges: no exit 0 for it',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 git(f.repo,'commit','-q','--allow-empty','-m','empty');mergeBase(f);
 const merged=await f.run([]);
 assert.equal(merged.exitCode,1,merged.stdout);assert.match(merged.stdout,/次: 上の診断を直して同じ命令を実行する/);
 assert.doesNotMatch(merged.stdout,/再確認は要らない（baseの衝突の無い取込みだけ）/);
},{mayskip:false}));

// (review M1) Only the range merge-check reads as base merges (baseMergesSince) is no stop: an octopus merge of base
// commits, or a previous HEAD that came in through the base side (a fast-forward to a base merge of it), is refused there.
const notAccepted=async(t,change)=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 change(f);
 const merged=await f.run([]);
 assert.equal(merged.exitCode,1,merged.stdout);assert.doesNotMatch(merged.stdout,/再確認は要らない（baseの衝突の無い取込みだけ）|次: merge-checkへ進む/);
 // (review L1) It stopped where the bug was: host-session's refusal, with the guidance of a real stop.
 assert.match(merged.stdout,/起動前に止めた）: .*there is nothing to re-check/);assert.match(merged.stdout,/次: 上の診断を直して同じ命令を実行する/);
};

Then(...nodeTest('#2489: an octopus merge of two base commits is not a range merge-check accepts: no exit 0',undefined,t=>notAccepted(t,f=>{
 for(const name of ['b1','b2']){git(f.repo,'checkout','-q','-b',name,'main');f.commit(`docs/${name}.md`,`${name}\n`,name);}
 git(f.repo,'checkout','-q','main');git(f.repo,'merge','-q','--no-ff','-m','base merges','b1','b2');
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-ff','-m','octopus','b1','b2');
 assert.equal(git(f.repo,'rev-list','--parents','-n','1','HEAD').split(' ').length,4,'an octopus merge');
}),{mayskip:false}));

// #2502: the base took the reviewed HEAD in, so the chain no longer starts at the PR's merge base (merge-check tells it with
// GitHub's merge base). The re-check stops (nothing to re-check), and review-run names a new first review (--restart:
// nothing is open), which runs as printed.
Then(...nodeTest('#2489: a fast-forward to a base merge of the reviewed HEAD (it is the second parent) is not a range merge-check accepts: no exit 0',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 git(f.repo,'checkout','-q','main');git(f.repo,'merge','-q','--no-ff','-m','merge feature into main','feature');
 git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--ff-only','main');
 const merged=await f.run([]);
 assert.equal(merged.exitCode,1,merged.stdout);assert.doesNotMatch(merged.stdout,/再確認は要らない（baseの衝突の無い取込みだけ）|次: merge-checkへ進む/);
 assert.match(merged.stdout,/起動前に止めた）: .*there is nothing to re-check/);
 assert.match(merged.stdout,/^次: 新しい初回からレビューする: .*review-run .* --request-file \S+restart-\d{3}\.md --restart$/m);
 // The printed command runs as printed (CodeRabbit on 952fb63b2) once the branch has a change of its own against the
 // base (here the fast-forward left none, so a first review would have nothing to review): a new first review from the
 // merge base, which passes.
 const line=merged.stdout.split('\n').find(one=>/^次: 新しい初回からレビューする: /.test(one));
 const printed=commandWords(line);assert.ok(printed.includes('--restart'),line);
 f.commit('lib/after.mjs','export const after=1;\n');
 const restarted=await runReviewRun(printed,f.deps);
 assert.equal(restarted.exitCode,0,restarted.stdout);assert.match(restarted.stdout,/merge-check/);
},{mayskip:false}));
