// The feature is test/features/integration/test_review_run_2836.feature.
// #2836: the base's light-path.json may declare defaultTestCommand, the --test-command of a first review and its
// --pre-commit that name none. It is a --test-command in every other way (the record, the reuse after the commit, the
// request), not a declaration of the project's test: testCommand and a --test-command given run in its place.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {shellArg} from '../../../src/guidance-section.mjs';
import {reviewStateDir,defaultTestCommand,runReviewRun} from '../../../src/review-run.mjs';
import {loadReviewStatus} from '../../../src/review-evidence.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
import {git,setup,CLEAN,INITIAL,RESOLVED_ALL,runChain,chainFor,statusFile} from '../../helpers/review-run-fixtures.mjs';

// A test that counts its runs and prints a node:test count line; `command` is its shell command (as a --test-command).
function counted(t){
 const dir=tempDir('asc-2836-default-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const counter=path.join(dir,'runs'),script=path.join(dir,'default-test.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');console.log('✔ default (1ms)');console.log('ℹ tests 1');console.log('ℹ pass 1');\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}
const edit=(f,text='export const add=(a,b)=>b+a;\n')=>fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),text);
const chain=(f,extra='')=>chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}${extra}`});
const USED=/baseの\.agent-skill-chain\/light-path\.jsonのdefaultTestCommand（.*）を--test-commandとして使う/;

Then(...nodeTest("#2836: the base's defaultTestCommand is the --test-command of --pre-commit and of the review after the commit, which reuses the pass",undefined,async t=>{
 const d=counted(t),f=setup(t,{light:{defaultTestCommand:d.command}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 edit(f);
 const r=await runChain(chain(f),f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.deepEqual(r.ran,['review-run --pre-commit','git add','git commit','review-run']);
 assert.match(r.stdout,USED);
 assert.equal(d.runs(),1,'ran once before the commit; the review after it reused the pass of the same tree and command');
 assert.equal(f.testRuns(),0,'nothing else ran');
 const record=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'pre-commit.json'),'utf8'));
 assert.equal(record.plan.command,d.command);
 assert.equal(f.launches().length,1);
 const request=f.launches()[0].input;
 assert.match(request,/親が--test-commandで指定/,'the request names it as a --test-command, not as the project\'s declared test');
 assert.ok(request.includes(d.command));
},{mayskip:false}));

Then(...nodeTest('#2836: a --test-command given and a declared testCommand run in place of defaultTestCommand',undefined,async t=>{
 {const d=counted(t),f=setup(t,{light:{defaultTestCommand:d.command}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);edit(f);
  const r=await runChain(chain(f,` --test-command ${shellArg(f.given)}`),f.deps);
  assert.equal(r.exitCode,0,r.stdout);assert.doesNotMatch(r.stdout,USED);
  assert.equal(d.runs(),0);assert.equal(f.testRuns(),1);}
 {const d=counted(t),f=setup(t,{testCommand:true,light:{defaultTestCommand:d.command}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);edit(f);
  const r=await runChain(chain(f),f.deps);
  assert.equal(r.exitCode,0,r.stdout);assert.doesNotMatch(r.stdout,USED);
  assert.equal(d.runs(),0,'the declared testCommand runs, not the default');assert.equal(f.testRuns(),1);}
 assert.deepEqual(defaultTestCommand(null),{});assert.deepEqual(defaultTestCommand({invalid:true}),{});
 assert.deepEqual(defaultTestCommand({defaultTestCommand:'npm test'}),{command:'npm test'});
},{mayskip:false}));

Then(...nodeTest('#2836: a defaultTestCommand that is not a non-empty string stops, and one only the work branch declares has no effect',undefined,async t=>{
 for(const bad of [['node','--test'],'  ',7]){
  assert.match(defaultTestCommand({defaultTestCommand:bad}).stop,/defaultTestCommandが、空でない文字列/);
  const f=setup(t,{light:{defaultTestCommand:bad}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);edit(f);
  const head=git(f.repo,'rev-parse','HEAD');
  const r=await runChain(chain(f),f.deps);
  assert.equal(r.exitCode,2,r.stdout);assert.deepEqual(r.ran,['review-run --pre-commit']);
  assert.match(r.stdout,/defaultTestCommandが、空でない文字列/);
  assert.equal(git(f.repo,'rev-parse','HEAD'),head,'not committed');assert.equal(f.launches().length,0);
 }
 // Declared only on the work branch: the base has none, so --pre-commit still asks for a --test-command.
 const d=counted(t),f=setup(t,{light:{}});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 fs.writeFileSync(path.join(f.repo,'.agent-skill-chain','light-path.json'),JSON.stringify({defaultTestCommand:d.command}));edit(f);
 const r=await runChain(chain(f),f.deps);
 assert.equal(r.exitCode,2,r.stdout);assert.doesNotMatch(r.stdout,USED);assert.match(r.stdout,/--test-command '<testの命令>'を付ける/);
 assert.equal(d.runs(),0);assert.equal(f.launches().length,0);
},{mayskip:false}));

Then(...nodeTest('#2836: a re-check runs the command its first review recorded from defaultTestCommand, and takes no new default',undefined,async t=>{
 const d=counted(t),f=setup(t,{light:{defaultTestCommand:d.command}});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 edit(f);
 const first=await runChain(chain(f),f.deps);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(d.runs(),1);assert.equal(f.launches().length,1);
 edit(f,'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 const r=await runChain(chainFor(f,{args:' --base main'}),f.deps);
 assert.equal(r.exitCode,0,r.stdout);assert.doesNotMatch(r.stdout,USED,'a re-check does not take the default; it runs the recorded command');
 assert.ok(d.runs()>=2,'the recorded command (the default) verified the fix');assert.equal(f.testRuns(),0);
 assert.equal(f.launches().length,2);
},{mayskip:false}));

// Review 001 r0-Q1: after a re-check failed on its question evidence, the next call verifies with that chain's command,
// with --restart (a new first review that takes the chain over) and without it (the re-check): the default is not taken
// there (it would be refused as another command). The default is taken only once initialRetry is known.
Then(...nodeTest('#2836: a new first review that takes over a failed re-check runs the chain\'s command, not defaultTestCommand, with or without --restart',undefined,async t=>{
 for(const restart of [[],['--restart']]){
  const d=counted(t),f=setup(t,{light:{defaultTestCommand:d.command}});fs.writeFileSync(f.requestFile,'原文');
  f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
  assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
  f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
  assert.equal((await f.run(['--in-scope-question','r0-Q1'])).exitCode,2);
  assert.equal(loadReviewStatus([statusFile(f,'002')])[0].status.failure?.cause,'review-question-evidence');
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n');f.review(CLEAN);
  const before=f.testRuns();
  const r=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,...restart],f.deps);
  assert.doesNotMatch(r.stdout,/別の命令や--no-testでは引き継がない/,r.stdout);
  assert.doesNotMatch(r.stdout,USED,r.stdout);
  assert.equal(d.runs(),0,'the default did not run');
  assert.ok(f.testRuns()>before||r.exitCode!==0,r.stdout);
 }
},{mayskip:false}));
