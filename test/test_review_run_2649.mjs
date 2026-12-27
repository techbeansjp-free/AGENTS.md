// #2649 (PR #2612, re-check 005): a test added with --test-command to `review-run --pre-commit` of a re-check passed on the
// working tree, but the call after the commit (the printed chain, which does not repeat that --test-command) dropped the
// whole record: the Reviewer never read the added result, and the finding it answered stayed unresolved one more re-check.
// The record is taken when HEAD's tree is the tested one (matched by the tree hash); a changed tree, another added
// command, or a failed test passes nothing.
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
const ADDED_LINE=/追加の検証：再確認では、初回の命令（`[^`]*`）に加えて、親が--test-commandに渡した命令（`[^`]*question\.mjs[^`]*`）も実行した/;
const BEFORE_COMMIT=command=>new RegExp(`${command.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}[^\\n]*commitの前に作業treeで実行（commitしたHEAD [0-9a-f]{40}と同じ内容）`);

test('#2649: the re-check after the commit, without the --test-command added before it, gives the Reviewer the added command and its result, and runs neither again',async t=>{
 const {f,q,pre}=await preCommitted(t);
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.testRuns(),2);assert.equal(q.runs(),1);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),2,'the recorded command is not run again at HEAD');assert.equal(q.runs(),1,'nor the added one');
 const input=f.launches()[1].input;
 assert.match(input,ADDED_LINE);
 assert.match(input,BEFORE_COMMIT(f.given),'the recorded command and its result');
 assert.match(input,BEFORE_COMMIT(q.command),'the added command and its result');
});

test('#2649: the tree changed after the added test (a new commit): its result is not passed; the recorded command runs at HEAD',async t=>{
 const {f,q}=await preCommitted(t);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','after');
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),3,'run again at HEAD');assert.equal(q.runs(),1,'the added command is not run, and its result is not passed');
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/追加の検証/);assert.doesNotMatch(input,/commitの前に作業treeで実行/);
});

test('#2649: the same tree under another HEAD (the message amended) is matched by the tree hash: the result is passed',async t=>{
 const {f,q}=await preCommitted(t);
 git(f.repo,'commit','--amend','-qm','fix (amended)');
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),2);assert.equal(q.runs(),1);
 const head=git(f.repo,'rev-parse','HEAD'),input=f.launches()[1].input;
 assert.match(input,ADDED_LINE);assert(input.includes(`commitしたHEAD ${head}と同じ内容`),'the HEAD reviewed now');
});

test('#2649: the added test failed before the commit: nothing is committed and no result is passed as passed',async t=>{
 const {f,q,pre}=await preCommitted(t,{code:1});
 assert.equal(pre.exitCode,2,pre.stdout);assert.equal(q.runs(),1);
 assert.notEqual(git(f.repo,'status','--porcelain'),'','not committed');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','committed anyway');
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,2,'the re-check runs');
 assert.equal(f.testRuns(),3,'the recorded command runs again at HEAD');assert.equal(q.runs(),1);
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/commitの前に作業treeで実行/,'the failed record is never a pass');
 assert.doesNotMatch(r.stdout,/question\.mjs[^\n]*成功/);
});

test('#2649: another --test-command after the commit is another plan: the record is not used, and both commands run at HEAD',async t=>{
 const {f,q}=await preCommitted(t),other=added(f,'other');
 const r=await runReviewRun([f.repo,'--test-command',other.command],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),3,'the recorded command runs at HEAD');assert.equal(other.runs(),1,'the new added command runs');assert.equal(q.runs(),1);
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/commitの前に作業treeで実行/);assert.doesNotMatch(input,/question\.mjs/);
 assert.match(input,/other\.mjs/);
});

test('#2649: with the test conventions in the plan (a change to the test area), the record is still matched',async t=>{
 const {f,q,pre}=await preCommitted(t,{setupOptions:{conventions:true},file:'test/calc.test.mjs'});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.conventionRuns(),1);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),2);assert.equal(q.runs(),1);
 assert.match(f.launches()[1].input,ADDED_LINE);
});

test('#2649 (CodeRabbit on 1ca54b5d5): the recorded command given again after the commit is no omission: the record is not used, and it runs at HEAD',async t=>{
 const {f,q}=await preCommitted(t);
 const r=await runReviewRun([f.repo,'--test-command',f.given],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),3,'run at HEAD');assert.equal(q.runs(),1);
 const input=f.launches()[1].input;
 assert.doesNotMatch(input,/追加の検証/);assert.doesNotMatch(input,/commitの前に作業treeで実行/);
});

/** The state the re-check (002) kept of its verification. */
const kept=f=>{const {verification,addedVerification}=JSON.parse(fs.readFileSync(path.join(stateOf(f),'002','verification.json'),'utf8'));return {verification,...(addedVerification===undefined?{}:{addedVerification})};};
const ADDED_UNCONFIRMED=/追加の命令（--test-command）はexit 0だが、testが走った証拠（件数の行）が出力に無い/;

test('#2649 (CodeRabbit on 1ca54b5d5): an added command whose output showed no count before the commit is kept and said as unconfirmed, not as a pass',async t=>{
 const {f,q,pre}=await preCommitted(t,{quiet:true});
 assert.equal(pre.exitCode,0,pre.stdout);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(f.testRuns(),2);assert.equal(q.runs(),1);
 assert.match(f.launches()[1].input,/question\.mjs[^\n]*exit 0だが、出力にtestの件数の行が無く/);
 assert.deepEqual(kept(f),{verification:'run',addedVerification:'no-evidence'},'the recorded command passed; the added one is unconfirmed');
 assert.match(r.stdout,ADDED_UNCONFIRMED);
});

test('#2649 (CodeRabbit on 1ca54b5d5): the same for an added command run at HEAD by the re-check',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const q=added(f,'question',0,{quiet:true});
 const r=await runReviewRun([f.repo,'--test-command',q.command],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.equal(q.runs(),1);
 assert.deepEqual(kept(f),{verification:'run',addedVerification:'no-evidence'});
 assert.match(r.stdout,ADDED_UNCONFIRMED);
});

test('#2649: a passing added command leaves no unconfirmed note',async t=>{
 const {f}=await preCommitted(t);
 const r=await runReviewRun([f.repo],f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.deepEqual(kept(f),{verification:'run'});assert.doesNotMatch(r.stdout,ADDED_UNCONFIRMED);
});
