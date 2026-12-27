// Moved 1:1 from test/test_review_run_2471.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2471.feature.
// #2471: a re-check of a chain with a question no clean re-check has confirmed names its disposition: --in-scope-question
// <id> (reached, fixed as a Medium) or --unreached-question <id> (未確認). Before, the printed command had neither, the
// parent ran it as printed, both re-checks were spent, and merge-check refused the 対象内 question only then (#2441,
// #2455, #2452). Now the printed commands carry the ids for each choice, and a re-check without one stops before its
// test, its commit and its Reviewer. ASC never chooses 対象内 for the parent.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runReviewRun} from '../../../src/review-run.mjs';
import {runHostSession,sessionOptions} from '../../../src/host-session.mjs';
import {git,setup,stateOf,runChain,chainFor,commandWords} from '../../helpers/review-run-fixtures.mjs';

// The first review of #2452: a Medium and a question (r0-Q1) in one result.
const MEDIUM_AND_QUESTION='## ASC questions\nQ1 Does a caller pass a string?\n## ASC findings\n- M1 add ignores strings\nASC-REVIEW high=0 medium=1 low=0 question=1\n';
// The first review of #2441 and #2455: a question alone.
const QUESTION_ONLY='## ASC questions\nQ1 Does a caller pass a string?\nASC-REVIEW high=0 medium=0 low=0 question=1\n';
const CONFIRMED='## ASC findings\n- M1 add ignores strings: resolved\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n';
const statusOf=(f,run)=>JSON.parse(fs.readFileSync(path.join(stateOf(f),run,'review','status.json'),'utf8'));
const lineOf=(out,pattern)=>{const found=out.split('\n').find(line=>pattern.test(line));assert(found,`${pattern} not in:\n${out}`);return found;};
const head=f=>git(f.repo,'rev-parse','HEAD');

Then(...nodeTest('#2471 (#2452): after a Medium and a question, the printed re-check names r0-Q1 for each choice and the old command stops before its test and commit',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(MEDIUM_AND_QUESTION);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 const reached=lineOf(first.stdout,/質問 r0-Q1 が届いた（対象内。Mediumとして是正に含める）なら: node /),unreached=lineOf(first.stdout,/質問 r0-Q1 が届かない（未確認）なら: node /);
 assert.match(reached,/--in-scope-question r0-Q1 --pre-commit && /);assert.match(reached,/ && node \S+ review-run \S+ --in-scope-question r0-Q1$/);
 assert.match(unreached,/ && node \S+ review-run \S+ --unreached-question r0-Q1$/);
 assert.match(first.stdout.split('\n').at(-1),/次の1つ: 質問 r0-Q1 の到達を1回確かめ、上の2行の命令のどちらかを実行する/);
 // The result.txt line of host-session (the route without review-run) carries the id too, for each choice.
 const result=fs.readFileSync(path.join(stateOf(f),'001','review','result.txt'),'utf8');
 assert.match(result,/届いたら（対象内）: node \S+ host-session claude .* --in-scope-question r0-Q1 --prompt-file /);
 assert.match(result,/届かなければ（未確認）: node \S+ host-session claude .* --unreached-question r0-Q1 --prompt-file /);
 // The command an earlier version printed (no question flag) is what the parents of #2441, #2455 and #2452 ran.
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const tests=f.testRuns(),launches=f.launches().length,before=head(f);
 const forgot=await runChain(chainFor(f),f.deps);
 assert.equal(forgot.exitCode,2,forgot.stdout);assert.deepEqual(forgot.ran,['review-run --pre-commit']);
 assert.equal(f.testRuns(),tests,'no test ran');assert.equal(head(f),before,'nothing was committed');assert.equal(f.launches().length,launches,'no Reviewer');
 assert.match(forgot.stdout,/質問 r0-Q1 の処置が無い。Reviewerを起動していない（testもcommitもしていない）/);
 // The stop names both choices; the reached one, run as printed, re-checks the question and records it for merge-check.
 const retry=lineOf(forgot.stdout,/届いた（対象内。.*: node /);f.review(CONFIRMED);
 const fixed=await runChain(retry,f.deps);assert.equal(fixed.exitCode,0,fixed.stdout);
 assert.deepEqual(statusOf(f,'002').review.inScopeQuestions.map(q=>q.id),['r0-Q1']);assert.match(fixed.stdout,/質問 r0-Q1: 対象内の再確認済み/);
},{mayskip:false}));

Then(...nodeTest('#2471 (#2441, #2455): a question alone gives the same-HEAD re-check with its id; a re-check without a disposition launches no Reviewer',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(QUESTION_ONLY);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 const same=lineOf(first.stdout,/届いた（対象内）質問が既に是正済みなら、同じHEADのまま: node /),commit=lineOf(first.stdout,/届いた（対象内）質問を是正してcommitするなら: node /);
 assert.match(same,/review-run \S+ --in-scope-question r0-Q1$/);assert.match(commit,/--in-scope-question r0-Q1$/);
 assert.match(first.stdout,/届かない（未確認）なら再確認は要らない/);
 // Forgotten after a commit (no --pre-commit): host-session stops before the launch and the line gives both choices.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','resolve the question');
 const launches=f.launches().length,forgot=await runReviewRun([f.repo],f.deps);
 assert.equal(forgot.exitCode,2,forgot.stdout);assert.equal(f.launches().length,launches);assert.match(forgot.stdout,/再確認の回数は使っていない/);
 const retry=lineOf(forgot.stdout,/届いた（対象内。.*: node /);assert.match(retry,/--in-scope-question r0-Q1$/);
 f.review('## ASC findings\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');
 const checked=await runReviewRun(commandWords(retry),f.deps);assert.equal(checked.exitCode,0,checked.stdout);assert.equal(f.launches().length,launches+1);
 assert.deepEqual(statusOf(f,'002').review.inScopeQuestions.map(q=>q.id),['r0-Q1']);
},{mayskip:false}));

Then(...nodeTest('#2471: --unreached-question lets the re-check run without asking about the question, is repeated in the next command, and does not stop a later delta',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(MEDIUM_AND_QUESTION);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+b;\n');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved (b stays a string)\nASC-REVIEW high=0 medium=1 low=0\n');
 const partial=await runChain(lineOf(first.stdout,/質問 r0-Q1 が届かない（未確認）なら: node /),f.deps);assert.equal(partial.exitCode,0,partial.stdout);
 assert.equal(statusOf(f,'002').review.inScopeQuestions,undefined,'the question is not made 対象内');
 // The Medium is still open: the next command repeats the disposition (no new choice for a question already named).
 const next=partial.stdout.split('\n').at(-1);assert.match(next,/次の1つ: .*--unreached-question r0-Q1/);assert.doesNotMatch(partial.stdout,/上の2行の命令のどちらか/);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review('## ASC findings\n- M1 add ignores strings: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const closed=await runChain(next,f.deps);assert.equal(closed.exitCode,0,closed.stdout);
 // After the last re-check closed the loop, a later commit gets the re-check of its diff alone (no round is spent).
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','later');f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n');
 const later=await runReviewRun([f.repo],f.deps);assert.equal(later.exitCode,0,later.stdout);assert.equal(statusOf(f,'004').review.kind,'delta');
},{mayskip:false}));

Then(...nodeTest('#2471: host-session refuses a re-check without a disposition before the launch, and refuses an unknown or doubled one',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(QUESTION_ONLY);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','resolve the question');
 const previous=path.join(stateOf(f),'001','review'),prompt=path.join(stateOf(f),'001','request.md'),launches=f.launches().length,executable=path.join(f.root,'claude');
 const launch=(extra,dir)=>runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認1','--prompt-file',prompt,'--previous-review',previous,...extra,'--output-dir',path.join(f.root,dir)]),executable});
 await assert.rejects(launch([],'a'),error=>error.code==='ASC_QUESTION_UNDECLARED'&&/no disposition for question\(s\) r0-Q1/.test(error.message)&&/Nothing was launched/.test(error.message));
 await assert.rejects(launch(['--unreached-question','r0-Q2'],'b'),/--unreached-question r0-Q2 is not a question of the previous reviews/);
 assert.throws(()=>sessionOptions(['claude',f.repo,'--name','n','--prompt-file',prompt,'--previous-review',previous,'--in-scope-question','r0-Q1','--unreached-question','r0-Q1']),/both --in-scope-question and --unreached-question/);
 assert.throws(()=>sessionOptions(['claude',f.repo,'--name','n','--prompt-file',prompt,'--diff-base','main','--unreached-question','r0-Q1']),/--unreached-question names a question of a previous review/);
 assert.equal(f.launches().length,launches);
 f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n');const state=await launch(['--unreached-question','r0-Q1'],'c');
 assert.equal(state.status,'completed');assert.equal(state.review.round,1);assert.equal(f.launches().length,launches+1);
},{mayskip:false}));

Then(...nodeTest('#2471 (independent review M1): after a delta that leaves a Medium, the printed re-check names the chain\'s question still without a disposition',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(MEDIUM_AND_QUESTION);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const closed=await runChain(lineOf(first.stdout,/質問 r0-Q1 が届かない（未確認）なら: node /),f.deps);assert.equal(closed.exitCode,0,closed.stdout);
 // A later commit gets the re-check of its diff alone (no round, no disposition needed); it finds a Medium.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n','later');f.review('## ASC findings\n- M1 b stays a string\nASC-REVIEW high=0 medium=1 low=0\n');
 const delta=await runReviewRun([f.repo],f.deps);assert.equal(delta.exitCode,0,delta.stdout);assert.equal(statusOf(f,'003').review.kind,'delta');
 const result=fs.readFileSync(path.join(stateOf(f),'003','review','result.txt'),'utf8');
 assert.match(result,/届いたら（対象内）: node \S+ host-session claude .* --in-scope-question r0-Q1 --prompt-file /);assert.match(result,/届かなければ（未確認）: node \S+ host-session claude .* --unreached-question r0-Q1 --prompt-file /);
 const unreached=lineOf(delta.stdout,/質問 r0-Q1 が届かない（未確認）なら: node /);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review('## ASC findings\n- M1 b stays a string: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const fixed=await runChain(unreached,f.deps);assert.equal(fixed.exitCode,0,fixed.stdout);assert.equal(statusOf(f,'004').review.round,1);
},{mayskip:false}));

Then(...nodeTest('#2471 (independent review L1, L2): an id the chain does not have stops a --pre-commit call before its test, and a delta of host-session before its launch',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(QUESTION_ONLY);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const tests=f.testRuns(),before=head(f),stopped=await runReviewRun([f.repo,'--pre-commit','--unreached-question','r0-Q2'],f.deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.testRuns(),tests);assert.equal(head(f),before);
 assert.match(stopped.stdout,/--unreached-question r0-Q2 is not a question of the previous reviews \(their questions: r0-Q1\).*testもcommitもしていない/);
 // A re-check that closes the loop (r0-Q1 未確認), then a later commit: the delta checks the ids it is given as well.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n');
 assert.equal((await runReviewRun([f.repo,'--unreached-question','r0-Q1'],f.deps)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','later');
 const previous=path.join(stateOf(f),'002','review'),prompt=path.join(stateOf(f),'001','request.md'),launches=f.launches().length;
 await assert.rejects(runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',prompt,'--previous-review',previous,'--unreached-question','r9-Q9','--output-dir',path.join(f.root,'d')]),executable:path.join(f.root,'claude')}),error=>error.code==='ASC_QUESTION_ID'&&/--unreached-question r9-Q9 is not a question of the previous reviews/.test(error.message));
 assert.equal(f.launches().length,launches);
},{mayskip:false}));
