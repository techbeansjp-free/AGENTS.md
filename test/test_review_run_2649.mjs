// #2649, #2866: the --test-command given to `review-run --pre-commit` of a re-check (the tests the fix reaches) is that
// re-check's verification in place of the chain's command; the call after the commit (the printed chain, which does not
// repeat it) takes the record: neither command runs again, and the Reviewer reads both commands and the result.
// The record is taken when HEAD's tree is the tested one (matched by the tree hash); a changed tree, another command, or a
// failed test passes nothing.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runReviewRun} from '../src/review-run.mjs';
import {setup,git,INITIAL,RESOLVED_ALL,stateOf} from './helpers/review-run-fixtures.mjs';

/** A test command that prints a count line (none when `quiet`), exits `code` and counts its runs. */
function added(f,name,code=0,{quiet=false}={}){
 const counter=path.join(f.root,`${name}-runs`),script=path.join(f.root,`${name}.mjs`);
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');${quiet?"console.log('done');":`console.log('ℹ tests 1');console.log('ℹ pass ${code?0:1}');console.log('ℹ fail ${code?1:0}');`}process.exit(${code});\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}
/** A first review, a fix in the working tree, and `--pre-commit` of the re-check with the added command (then the commit). */
async function preCommitted(t,{setupOptions,file='lib/calc.mjs',code=0,quiet=false}={}){
 const f=setup(t,setupOptions);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.testRuns(),1);
 fs.mkdirSync(path.dirname(path.join(f.repo,file)),{recursive:true});
 fs.writeFileSync(path.join(f.repo,file),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 const q=added(f,'question',code,{quiet});
 const pre=await runReviewRun([f.repo,'--pre-commit','--test-command',q.command],{...f.deps,cwd:f.repo});
 if(pre.exitCode===0){git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix');}
 return {f,q,pre};
}
const REPLACED=/検証の命令の差し替え：親がこの再確認の検証の命令を--test-commandに渡したので[^\n]*question\.mjs/;
const BEFORE_COMMIT=command=>new RegExp(`${command.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}[^\\n]*commitの前に作業treeで実行（commitしたHEAD [0-9a-f]{40}と同じ内容）`);

test('#2866: the re-check after the commit, without the --test-command given before it, gives the Reviewer that command and its result, and runs no test again',async t=>{
 const {f,q,pre}=await preCommitted(t);
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.testRuns(),1,'the chain\'s command is not run before the commit');assert.equal(q.runs(),1);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),1,'the chain\'s command is not run at HEAD');assert.equal(q.runs(),1,'nor the given one');
 const input=f.launches()[1].input;
 assert.match(input,REPLACED);
 assert.match(input,BEFORE_COMMIT(q.command),'the given command and its result');
});

test('#2649: the tree changed after the test (a new commit): its result is not passed; the chain\'s command runs at HEAD',async t=>{
 const {f,q}=await preCommitted(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','after');
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),2,'run at HEAD');assert.equal(q.runs(),1,'the given command is not run, and its result is not passed');
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/検証の命令の差し替え/);assert.doesNotMatch(input,/commitの前に作業treeで実行/);
});

test('#2649: the same tree under another HEAD (the message amended) is matched by the tree hash: the result is passed',async t=>{
 const {f,q}=await preCommitted(t);
 git(f.repo,'commit','--amend','-qm','fix (amended)');
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),1);assert.equal(q.runs(),1);
 const head=git(f.repo,'rev-parse','HEAD'),input=f.launches()[1].input;
 assert.match(input,REPLACED);assert(input.includes(`commitしたHEAD ${head}と同じ内容`),'the HEAD reviewed now');
});

test('#2649: the given test failed before the commit: nothing is committed and no result is passed as passed',async t=>{
 const {f,q,pre}=await preCommitted(t,{code:1});
 assert.equal(pre.exitCode,2,pre.stdout);assert.equal(q.runs(),1);
 assert.notEqual(git(f.repo,'status','--porcelain'),'','not committed');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','committed anyway');
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,2,'the re-check runs');
 assert.equal(f.testRuns(),2,'the chain\'s command runs at HEAD');assert.equal(q.runs(),1);
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/commitの前に作業treeで実行/,'the failed record is never a pass');
 assert.doesNotMatch(r.stdout,/question\.mjs[^\n]*成功/);
});

test('#2649: another --test-command after the commit is another plan: the record is not used, and that command runs at HEAD',async t=>{
 const {f,q}=await preCommitted(t),other=added(f,'other');
 const r=await runReviewRun([f.repo,'--test-command',other.command],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),1,'the chain\'s command is not run');assert.equal(other.runs(),1,'the new command runs');assert.equal(q.runs(),1);
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/commitの前に作業treeで実行/);assert.doesNotMatch(input,/question\.mjs/);
 assert.match(input,/other\.mjs/);
});

test('#2649: with the test conventions in the plan (a change to the test area), the record is still matched',async t=>{
 const {f,q,pre}=await preCommitted(t,{setupOptions:{conventions:true},file:'test/calc.test.mjs'});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.conventionRuns(),1);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),1);assert.equal(q.runs(),1);
 assert.match(f.launches()[1].input,REPLACED);
});

test('#2649 (CodeRabbit on 1ca54b5d5): the chain\'s command given again after the commit is no omission: the record is not used, and it runs at HEAD',async t=>{
 const {f,q}=await preCommitted(t);
 const r=await runReviewRun([f.repo,'--test-command',f.given],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),2,'run at HEAD');assert.equal(q.runs(),1);
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/検証の命令の差し替え/);assert.doesNotMatch(input,/commitの前に作業treeで実行/);
});

/** The state the re-check (002) kept of its verification. */
const kept=f=>{const {verification,test}=JSON.parse(fs.readFileSync(path.join(stateOf(f),'002','verification.json'),'utf8'));return {verification,...(test===undefined?{}:{test})};};

test('#2866: a given command whose output showed no count before the commit is the re-check\'s state (unconfirmed), not a pass',async t=>{
 const {f,q,pre}=await preCommitted(t,{quiet:true});
 assert.equal(pre.exitCode,0,pre.stdout);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),1);assert.equal(q.runs(),1);
 assert.match(f.launches()[1].input,/question\.mjs[^\n]*exit 0だが、出力にtestの件数の行が無く/);
 assert.deepEqual(kept(f),{verification:'no-evidence'},'unconfirmed, and not the chain\'s command');
});

test('#2866: a passing given command is a run, and does not become the chain\'s command',async t=>{
 const {f}=await preCommitted(t);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.deepEqual(kept(f),{verification:'run'});
});
