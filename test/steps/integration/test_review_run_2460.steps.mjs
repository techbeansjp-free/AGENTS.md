// Moved 1:1 from test/test_review_run_2460.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_2460.feature.
// #2460: a --test-command that review-run does not run is said, with the reason, never dropped silently. A re-check runs
// the command its first review recorded (the fix is compared on the same test), and a --test-command after it (#2622:
// added, never in its place). #2866: a --test-command runs in place of the recorded command and of a declared testCommand
// (which local-check runs once before the merge); a declaration at HEAD runs in a re-check given no command.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runReviewRun,unusedTestCommand} from '../../../src/review-run.mjs';
import {setup,INITIAL,CLEAN} from '../../helpers/review-run-fixtures.mjs';

/** Another test command: it writes a marker outside the repository (so whether it ran is seen) and prints a count. */
function other(f,name='other'){
 const marker=path.join(f.root,`${name}-ran`),script=path.join(f.root,`${name}.mjs`);
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(marker)},'x');console.log('✔ ${name} (1ms)');console.log('ℹ tests 1');console.log('ℹ pass 1');console.log('ℹ fail 0');\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,script,ran:()=>fs.existsSync(marker)};
}
const REPLACED=/この再確認は--test-commandの命令で検証した（鎖の命令: [^\n]*project-test\.mjs[^\n]*、この回: [^\n]*other\.mjs[^\n]*）/;
async function firstReview(t,options){
 const f=setup(t,options);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);
 f.review(CLEAN);
 return f;
}

Then(...nodeTest('#2460: unusedTestCommand names the command that runs instead and why, and nothing when the given one runs',undefined,()=>{
 assert.equal(unusedTestCommand(undefined,{stored:'npm test'}),null,'none given');
 assert.equal(unusedTestCommand('npm test',{stored:'npm test'}),null,'the recorded command given again');
 assert.equal(unusedTestCommand('npm test',{}),null,'nothing recorded or declared: the given one runs');
 assert.equal(unusedTestCommand('node --test a.mjs',{stored:'npm test'}),null,'#2866: a re-check runs the given command in place of the recorded one');
 // #2866: a given command runs in place of a declared testCommand too (local-check runs the declaration before the merge).
 assert.equal(unusedTestCommand('npm test',{declared:['node','--test'],stored:'npm test'}),null,'a declaration does not stop a given command');
 assert.equal(unusedTestCommand('npm test',{declared:['npm','test']}),null);
 // CodeRabbit on #2464: an unchanged HEAD replays its review and runs no test.
 assert.match(unusedTestCommand('node --test a.mjs',{stored:'npm test',replay:true}),/このHEADはレビュー済みで、その結果を再提示するので、testを実行しない（記録した命令も実行しない）/);
 assert.match(unusedTestCommand('node --test a.mjs',{declared:['npm','test'],replay:true}),/再提示するので/);
 assert.equal(unusedTestCommand('npm test',{stored:'npm test',replay:true}),null,'the reviewed command given again');
},{mayskip:false}));

Then(...nodeTest('#2460, #2866: a re-check given another --test-command runs it in place of the recorded one, and says so; the same command given again says nothing',undefined,async t=>{
 const f=await firstReview(t),o=other(f);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const tested=f.testRuns(),r=await f.run(['--test-command',o.command]);
 assert.equal(r.exitCode,0,r.stdout);
 assert.match(r.stdout,REPLACED);
 assert.equal(f.testRuns(),tested,'the recorded command did not run');
 assert.equal(o.ran(),true,'the given command ran');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');
 const same=await f.run([]);
 assert.equal(same.exitCode,0,same.stdout);
 assert.doesNotMatch(same.stdout,/は実行しない/,'the recorded command given again (the fixture adds it) is no notice');
 assert.doesNotMatch(same.stdout,/この再確認は--test-commandの命令で検証した/,'the chain\'s command is unchanged');
},{mayskip:false}));

Then(...nodeTest('#2460, #2866: the replacement is said by the review-run after the commit, which runs no test again; a failure of the given command stops before the commit',undefined,async t=>{
 const f=await firstReview(t),o=other(f);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const tested0=f.testRuns(),pre=await runReviewRun([f.repo,'--base','main','--pre-commit','--test-command',o.command],f.deps);
 assert.equal(pre.exitCode,0,pre.stdout);
 assert.equal(o.ran(),true,'--pre-commit runs the given command');assert.equal(f.testRuns(),tested0,'and not the recorded one');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const tested=f.testRuns(),after=await runReviewRun([f.repo],f.deps);
 assert.equal(after.exitCode,0,after.stdout);
 assert.match(after.stdout,REPLACED);
 assert.equal(f.testRuns(),tested,'the test --pre-commit ran is not run again');
 assert.match(f.launches().at(-1).input,/検証の命令の差し替え：/,'the Reviewer reads the given command from the --pre-commit record');
 // The given command fails: nothing is committed.
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)||0;\n');
 fs.writeFileSync(o.script,"console.log('ℹ tests 1');console.log('ℹ pass 0');console.log('ℹ fail 1');process.exit(1);\n");
 const failed=await runReviewRun([f.repo,'--base','main','--pre-commit','--test-command',o.command],f.deps);
 assert.equal(failed.exitCode,2,failed.stdout);
 assert.match(failed.stdout,/commitしていない/);
},{mayskip:false}));

Then(...nodeTest('#2866: where the base declares testCommand, a given --test-command runs in its place in the first review, the commit before a re-check and the re-check; the Reviewer reads both; the declaration is not run and stays the check before the merge',undefined,async t=>{
 const f=setup(t,{testCommand:true}),o=other(f);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const DECLARED=/baseのtestCommand（[^）]*project-test\.mjs[^）]*）の代わりに--test-commandの命令（[^）]*other\.mjs[^）]*）で検証した/;
 const r=await f.run(['--request-file',f.requestFile,'--test-command',o.command]);
 assert.equal(r.exitCode,0,r.stdout);
 assert.doesNotMatch(r.stdout,/は実行しない/);
 assert.match(r.stdout,/この初回は、/);assert.match(r.stdout,DECLARED);
 assert.equal(o.ran(),true,'the given command ran');assert.equal(f.testRuns(),0,'the declared test did not');
 assert.match(f.launches().at(-1).input,/検証の命令の差し替え：baseの\.agent-skill-chain\/light-path\.jsonがtestCommandを宣言し/);
 // The commit before a re-check and the re-check after it: the given command once, no declared test (nor host-session's gate).
 f.review(CLEAN);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit','--test-command',o.command],f.deps);
 assert.equal(pre.exitCode,0,pre.stdout);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const after=await runReviewRun([f.repo,'--base','main'],f.deps);
 assert.equal(after.exitCode,0,after.stdout);
 assert.match(after.stdout,/この再確認は、/);assert.match(after.stdout,DECLARED);
 assert.equal(f.testRuns(),0,'neither the re-check nor its gate ran the declared test');
 assert.match(f.launches().at(-1).input,/検証の命令の差し替え：baseの/);
 // The given command is this call's only: it does not become the chain's, so local-check runs the declared testCommand.
 const runs=fs.readdirSync(path.join(f.repo,'.git','asc-review')).filter(n=>/^\d{3}$/.test(n)).sort();
 const verified=JSON.parse(fs.readFileSync(path.join(f.repo,'.git','asc-review',runs.at(-1),'verification.json'),'utf8'));
 assert.equal(verified.test,undefined,JSON.stringify(verified));
 // With no --test-command, the re-check runs the declaration again.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');
 const plain=await runReviewRun([f.repo,'--base','main'],f.deps);
 assert.equal(plain.exitCode,0,plain.stdout);
 assert.ok(f.testRuns()>=1,'the declared test ran');
 assert.doesNotMatch(plain.stdout,DECLARED);
},{mayskip:false}));

Then(...nodeTest('#2460, #2866: a testCommand declared at HEAD is run by a re-check given no --test-command',undefined,async t=>{
 const f=await firstReview(t),o=other(f,'declared');
 f.commit('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:[process.execPath,o.script]}),'declare the test');
 // The declaration holds absolute paths. Where a path reads as an authorization word (a macOS home under /Users), review-run
 // shows the rules and goes on in the same call (#2661); elsewhere there are no rules.
 const r=await runReviewRun([f.repo,'--base','main'],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(o.ran(),true,'the declaration at HEAD ran in the re-check');
 assert.doesNotMatch(r.stdout,/は実行しない/);
},{mayskip:false}));

Then(...nodeTest('#2460 (r0-Q2): a docs-only change on the light path runs no test, and a given --test-command is said to be unused, in --pre-commit and after the commit',undefined,async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'}),o=other(f);
 fs.writeFileSync(path.join(f.repo,'docs','guide.md'),'# guide\n\nmore\n');
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit','--test-command',o.command],f.deps);
 assert.equal(pre.exitCode,0,pre.stdout);
 assert.match(pre.stdout,/渡した--test-command（[^）]*other\.mjs[^）]*）は実行しない。risk-checkが軽い道とする文書だけの変更なので、testもReviewerも実行しない/);
 f.commit('docs/guide.md','# guide\n\nmore\n','docs');
 const launched=f.launches().length,r=await f.run(['--test-command',o.command]);
 assert.equal(r.exitCode,0,r.stdout);
 assert.match(r.stdout,/path=light/,'the light path');
 assert.match(r.stdout,/渡した--test-command（[^）]*other\.mjs[^）]*）は実行しない。risk-checkが軽い道とする文書だけの変更なので/);
 assert.equal(f.launches().length,launched,'no Reviewer');
 assert.equal(o.ran(),false);
 // --no-test there says only that no test runs (no --test-command was given).
 fs.writeFileSync(path.join(f.repo,'docs','guide.md'),'# guide\n\nmore again\n');
 const none=await runReviewRun([f.repo,'--base','main','--pre-commit','--no-test','文書だけ'],f.deps);
 assert.equal(none.exitCode,0,none.stdout);
 assert.doesNotMatch(none.stdout,/は実行しない/);
},{mayskip:false}));

Then(...nodeTest('#2460 (CodeRabbit on #2464): an unchanged HEAD replays its review; another --test-command is said to be unused there, and nothing runs',undefined,async t=>{
 const f=await firstReview(t),o=other(f);
 const tested=f.testRuns(),launched=f.launches().length,r=await f.run(['--test-command',o.command]);
 assert.equal(r.exitCode,0,r.stdout);
 assert.match(r.stdout,/渡した--test-command（[^）]*other\.mjs[^）]*）は実行しない。このHEADはレビュー済みで、その結果を再提示するので、testを実行しない/);
 assert.equal(f.launches().length,launched,'a replay');
 assert.equal(f.testRuns(),tested,'no test ran');
 assert.equal(o.ran(),false);
 const same=await f.run([]);
 assert.equal(same.exitCode,0,same.stdout);
 assert.doesNotMatch(same.stdout,/は実行しない/,'the recorded command given again');
},{mayskip:false}));
