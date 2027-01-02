// review-run reads the count line of the common test runners, a count line form the base declares, and lets a chain
// whose first verification showed no count line take another --test-command on its re-check.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runReviewRun,countLines,COUNT_LINE_FORMS,reviewRuns} from '../src/review-run.mjs';
import {git,setup,INITIAL,RESOLVED_ALL,CLEAN,stateOf} from './helpers/review-run-fixtures.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const RECHECK_OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
/** A --test-command that prints `lines`, exits 0 and counts its runs. */
function printer(f,name,lines){
 const counter=path.join(f.root,`${name}-runs`),script=path.join(f.root,`${name}.mjs`);
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');for(const l of ${JSON.stringify(lines)})console.log(l);\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}

test('the count line of each common runner is read; the current forms are unchanged',()=>{
 const read=[
  ['21 runs, 40 assertions, 0 failures, 0 errors, 0 skips','minitest'],
  ['21 tests, 0 failures','ExUnit, a hand-written check'],
  ['1 doctest, 21 tests, 0 failures, 2 excluded','ExUnit with doctests'],
  ['21 examples, 0 failures','RSpec'],
  ['21 examples, 0 failures, 2 pending','RSpec with pending'],
  ['ok  example.com/pkg 0.012s','go test'],
  ['ok  \texample.com/pkg\t(cached)','go test, cached, tab separated'],
  ['OK (21 tests, 40 assertions)','PHPUnit'],
  ['Tests run: 21, Failures: 0, Errors: 0, Skipped: 0','JUnit'],
  ['[INFO] Tests run: 21, Failures: 0, Errors: 0, Skipped: 0','Maven'],
  ['Passed!  - Failed:     0, Passed:    21, Skipped:     0, Total:    21, Duration: 1 s - a.dll (net8.0)','dotnet test'],
  ['Test summary: total: 21, failed: 0, succeeded: 21, skipped: 0, duration: 1.2s','dotnet test (summary)'],
  // The forms read before: unchanged.
  ['ℹ tests 12','node:test'],['# pass 12','TAP'],['Tests:       12 passed, 12 total','Jest'],['Tests  12 passed (12)','Vitest'],['12 passed in 0.12s','pytest'],['test result: ok. 12 passed; 0 failed; 0 ignored','cargo test'],
 ];
 for(const [line,runner] of read)assert.equal(countLines(`noise\n${line}\n`).length,1,runner);
 // A line that names a failure, no test, or another output is not a count line.
 for(const line of ['21 tests, 3 failures','21 runs, 40 assertions, 0 failures, 1 errors, 0 skips','0 tests, 0 failures','21 tests, 0 failures, 1 invalid','21 tests, 0 failures, 2 crashes',
  'Tests run: 21, Failures: 1, Errors: 0, Skipped: 0','Tests run: 21, Failures: 0, Errors: 2','Failed!  - Failed:     1, Passed:    20, Skipped:     0, Total:    21','Passed!  - Failed:     0, Passed:     0, Skipped:     0, Total:     0',
  'OK (0 tests, 0 assertions)','ok 1 - add keeps strings','v24.1.0','21 tests','tests, 0 failures'])
  assert.deepEqual(countLines(line),[],line);
 // A go `ok` line beside a failed package is no evidence of a passed run.
 assert.deepEqual(countLines('ok  \texample.com/a\t0.010s\n--- FAIL: TestB (0.00s)\nFAIL\texample.com/b\t0.011s'),[]);
 assert.deepEqual(countLines('ok  \texample.com/a\t0.010s\n?   \texample.com/c\t[no test files]'),['ok example.com/a 0.010s']);
 // A go package that ran no test is no evidence (go test -run that selects none exits 0).
 assert.deepEqual(countLines('ok  \texample.com/a\t0.005s [no tests to run]'),[]);
 assert.deepEqual(countLines('ok  \texample.com/a\t(cached) [no tests to run]'),[]);
 // A passed line of these runners beside a failed one of the same log (Maven testFailureIgnore exits 0) is no evidence.
 for(const log of ['Tests run: 5, Failures: 0, Errors: 0, Skipped: 0\nTests run: 3, Failures: 1, Errors: 0, Skipped: 0','Tests run: 5, Failures: 0, Errors: 0\nTests run: 3, Failures: 0, Errors: 2',
  '21 tests, 0 failures\n3 tests, 1 failure','OK (21 tests, 40 assertions)\nFAILURES!','Passed!  - Failed: 0, Passed: 21, Skipped: 0, Total: 21, Duration: 1 s\nFailed!  - Failed: 1, Passed: 2, Skipped: 0, Total: 3'])
  assert.deepEqual(countLines(log),[],log);
 // A count in which every test was skipped, pending or excluded ran none: no evidence.
 for(const line of ['Tests run: 21, Failures: 0, Errors: 0, Skipped: 21','[INFO] Tests run: 3, Failures: 0, Errors: 0, Skipped: 3','Test summary: total: 21, failed: 0, succeeded: 0, skipped: 21, duration: 1s',
  '21 runs, 0 assertions, 0 failures, 0 errors, 21 skips','3 tests, 0 failures, 3 excluded','2 examples, 0 failures, 2 pending'])
  assert.deepEqual(countLines(line),[],line);
 for(const line of ['Tests run: 21, Failures: 0, Errors: 0, Skipped: 20','3 tests, 0 failures, 2 excluded'])assert.equal(countLines(line).length,1,line);
 // The forms read before keep their reading beside such a line.
 assert.deepEqual(countLines('ℹ tests 2\nTests run: 3, Failures: 1, Errors: 0'),['ℹ tests 2']);
 // Every form the output and the help name as an example is read.
 for(const {line} of COUNT_LINE_FORMS)assert.notDeepEqual(countLines(line),[],line);
});

test('a count line form the base declares (testCountPattern) adds to the built-in forms; the line is cut before it is matched',()=>{
 assert.deepEqual(countLines('custom: 3 ok',{pattern:/^custom: [1-9]\d* ok$/}),['custom: 3 ok']);
 assert.deepEqual(countLines('ℹ tests 1\ncustom: 3 ok',{pattern:/^custom: [1-9]\d* ok$/}),['ℹ tests 1','custom: 3 ok']);
 assert.deepEqual(countLines('custom: 3 ok'),[]);
 assert.deepEqual(countLines(`${'x'.repeat(5000)}END`,{pattern:/END$/}),[],'a line longer than the cut is matched on its start only');
 // A declared pattern that backtracks without end is stopped in its child, not left to hold the call.
 const started=Date.now();
 assert.throws(()=>countLines(`${'a'.repeat(999)}!`,{pattern:/^(a+)+$/,timeoutMs:1000}),e=>e.code==='ASC_COUNT_PATTERN'&&/照合が終わらない/.test(e.message));
 assert(Date.now()-started<20000,'stopped near its limit');
});

test('the help and v05/USAGE.md name the same count line forms the output does',()=>{
 const usage=fs.readFileSync(fileURLToPath(new URL('../v05/USAGE.md',import.meta.url)),'utf8');
 const help=spawnSync(process.execPath,[fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url)),'review-run','--help'],{encoding:'utf8'});
 assert.equal(help.status,0,help.stderr);
 for(const {line} of COUNT_LINE_FORMS){assert(usage.includes(line),`USAGE.md: ${line}`);assert(help.stdout.includes(line),`--help: ${line}`);}
 assert.match(help.stdout,/testCountPattern/);
 assert(usage.includes('testCountPattern'));
});

test('a --test-command whose output has no count line: the output names the forms read, testCountPattern and the last lines of the log',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const p=printer(f,'quiet',['Running 21 checks','all 21 checks are fine']);
 const r=await f.run(['--request-file',f.requestFile,'--test-command',p.command]);
 assert.equal(r.exitCode,0,r.stdout);
 const line=r.stdout.split('\n').find(l=>l.includes('出力にtestの件数の行が無い。検証の成功として扱わず'));
 assert(line,r.stdout);
 for(const {line:form} of COUNT_LINE_FORMS)assert(line.includes(form),form);
 assert.match(line,/testCountPattern/);assert.match(line,/logの最後の行: Running 21 checks \/ all 21 checks are fine/);
 assert.match(line,/再確認で--test-commandを件数の行を出す命令に差し替えられる/);assert.match(line,/HEADが同じなら前回の結果を出すだけで命令は実行しない/);
 assert(!f.launches()[0].input.includes('all 21 checks are fine'),'the log lines go to the parent, not into the request');
});

test('the base declares testCountPattern: its lines are counts; one only in the change is not read; an invalid one stops before the test',async t=>{
 const declared=setup(t,{light:{testCountPattern:'^custom: [1-9]\\d* ok$'}});fs.writeFileSync(declared.requestFile,'原文');declared.review(INITIAL);
 const p=printer(declared,'custom',['custom: 3 ok']);
 const ok=await declared.run(['--request-file',declared.requestFile,'--test-command',p.command]);
 assert.equal(ok.exitCode,0,ok.stdout);assert.match(ok.stdout,/test 成功（.*custom: 3 ok。試験\d+分\d+秒(?:、試験の枠の待ち[^（]*（[^）]*）)?）/);assert.doesNotMatch(ok.stdout,/件数の行が無い/);
 // The same declaration made by the change itself is not read (the change cannot loosen its own verification).
 const change=setup(t);fs.writeFileSync(change.requestFile,'原文');change.review(INITIAL);
 change.commit('.agent-skill-chain/light-path.json','{"testCountPattern":"^custom: [1-9]\\\\d* ok$"}\n','declare');
 const q=printer(change,'custom',['custom: 3 ok']);
 const unread=await change.run(['--request-file',change.requestFile,'--test-command',q.command]);
 assert.equal(unread.exitCode,0,unread.stdout);assert.match(unread.stdout,/件数の行が無い/);
 for(const [pattern,why] of [['(','正規表現として不正'],['.*','空の行に一致'],[3,'空でない文字列でない'],['','空でない文字列でない']]){
  const bad=setup(t,{light:{testCountPattern:pattern}});fs.writeFileSync(bad.requestFile,'原文');bad.review(INITIAL);
  const b=printer(bad,'custom',['custom: 3 ok']);
  const stopped=await bad.run(['--request-file',bad.requestFile,'--test-command',b.command]);
  assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(bad.launches().length,0);assert.equal(b.runs(),0,'not run');
  assert.match(stopped.stdout,new RegExp(`baseの\\.agent-skill-chain/light-path\\.jsonのtestCountPattern.*${why}`),String(pattern));
  // --pre-commit stops on it too, before the test and the commit.
  fs.writeFileSync(path.join(bad.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
  const pre=await runReviewRun([bad.repo,'--base','main','--pre-commit','--test-command',b.command],{...bad.deps,cwd:bad.repo});
  assert.equal(pre.exitCode,2,pre.stdout);assert.equal(b.runs(),0);assert.match(pre.stdout,/testCountPattern/);
 }
});

test('a re-check stops before any test when the base now declares an invalid testCountPattern',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const quiet=printer(f,'quiet',['done']);
 assert.equal((await f.run(['--request-file',f.requestFile,'--test-command',quiet.command])).exitCode,0);
 // The base gets the declaration after the first review (a commit on main, the recorded base).
 git(f.repo,'checkout','-q','main');fs.mkdirSync(path.join(f.repo,'.agent-skill-chain'),{recursive:true});
 fs.writeFileSync(path.join(f.repo,'.agent-skill-chain','light-path.json'),'{"testCountPattern":"("}\n');git(f.repo,'add','-A');git(f.repo,'commit','-qm','declare');git(f.repo,'checkout','-q','feature');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const recheck=await runReviewRun([f.repo],f.deps);
 assert.equal(recheck.exitCode,2,recheck.stdout);assert.equal(quiet.runs(),1,'no test ran');assert.equal(f.launches().length,1,'no Reviewer');
 assert.match(recheck.stdout,/testCountPattern.*正規表現として不正/);
});

test('a chain whose first verification showed no count line takes another --test-command on its re-check; the Reviewer reads both; the next re-check keeps it',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const quiet=printer(f,'quiet',['done']);
 const first=await f.run(['--request-file',f.requestFile,'--test-command',quiet.command]);
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/件数の行が無い/);assert.equal(quiet.runs(),1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RECHECK_OPEN);
 const replaced=await runReviewRun([f.repo,'--test-command',f.given],f.deps);
 assert.equal(replaced.exitCode,0,replaced.stdout);assert.equal(quiet.runs(),1,'the old command is not run');assert.equal(f.testRuns(),1,'the new one is');
 assert.doesNotMatch(replaced.stdout,/渡した--test-command.*は実行しない/);
 assert.match(replaced.stdout,/検証の命令を差し替えた/);assert.match(replaced.stdout,/test 成功/);
 const input=f.launches()[1].input;
 assert.match(input,/### 是正の後の検証[\s\S]*検証の命令の差し替え/);
 assert(input.includes(`旧: \`${quiet.command}\``)&&input.includes(`新: \`${f.given}\``),input);
 // The next re-check, with no option, verifies with the new command.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');f.review(RESOLVED_ALL);
 const next=await runReviewRun([f.repo],f.deps);
 assert.equal(next.exitCode,0,next.stdout);assert.equal(quiet.runs(),1);assert.equal(f.testRuns(),2);
 assert.equal(f.launches()[2].input.split('検証の命令の差し替え').length-1,1,'the request carries the earlier note once; this re-check replaced nothing');
 // Once the replaced command has passed with a count line, it stays the chain's (a command given now verifies this
 // re-check only, #2866).
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||1;\n','fix 3');f.review(RESOLVED_ALL);
 const other=printer(f,'other',['ℹ tests 1','ℹ pass 1','ℹ fail 0']);
 const again=await runReviewRun([f.repo,'--test-command',other.command],f.deps);
 assert.equal(again.exitCode,0,again.stdout);assert.equal(other.runs(),1,'in its place for this re-check');assert.equal(f.testRuns(),2);
 assert.match(again.stdout,/この再確認は--test-commandの命令で検証した[^\n]*鎖の命令は変えない/);assert.doesNotMatch(again.stdout,/検証の命令を差し替えた/);
});

test('#2866: a chain whose first verification passed keeps its command; a re-check given another verifies with that one only',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.testRuns(),1);
 const other=printer(f,'other',['ℹ tests 1','ℹ pass 1','ℹ fail 0']);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const recheck=await runReviewRun([f.repo,'--test-command',other.command],f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(other.runs(),1,'the given command runs');assert.equal(f.testRuns(),1,'the first command does not');
 assert.match(recheck.stdout,/この再確認は--test-commandの命令で検証した[^\n]*鎖の命令は変えない/);assert.doesNotMatch(recheck.stdout,/検証の命令を差し替えた/);
});

test('--pre-commit of a re-check of a chain whose first verification showed no count line runs the new command once, and the Reviewer reads the replacement',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const quiet=printer(f,'quiet',['done']);
 assert.equal((await f.run(['--request-file',f.requestFile,'--test-command',quiet.command])).exitCode,0);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 const pre=await runReviewRun([f.repo,'--pre-commit','--test-command',f.given],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.testRuns(),1);assert.equal(quiet.runs(),1);
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix');
 const recheck=await runReviewRun([f.repo,'--test-command',f.given],f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.testRuns(),1,'the pre-commit result is used');assert.equal(quiet.runs(),1);
 assert.match(f.launches()[1].input,/検証の命令の差し替え/);
});

test('a declared testCountPattern that does not finish on the log stops the verification (no pass, no Reviewer)',async t=>{
 const f=setup(t,{light:{testCountPattern:'^(a+)+$'}});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const p=printer(f,'slow',[`${'a'.repeat(999)}!`]);
 const r=await f.run(['--request-file',f.requestFile,'--test-command',p.command]);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(p.runs(),1);assert.equal(f.launches().length,0);
 assert.match(r.stdout,/testCountPatternを、test（.*）のlogに当てられない（10秒で照合が終わらない/);assert.doesNotMatch(r.stdout,/test 成功/);
});

test('a re-check that replaced the command and then failed on its question evidence: the new first review goes on with the new command',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const quiet=printer(f,'quiet',['done']);
 assert.equal((await f.run(['--request-file',f.requestFile,'--test-command',quiet.command])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 f.review('## ASC findings\n- r0-Q1: unresolved\n- M1 the reach is not handled\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 const failed=await f.run(['--in-scope-question','r0-Q1','--test-command',f.given]);
 assert.equal(failed.exitCode,2,failed.stdout);assert.match(failed.stdout,/検証の命令を差し替えた/);assert.equal(f.testRuns(),1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','fix 2');f.review(CLEAN);
 const restarted=await f.run(['--restart','--request-file',f.requestFile,'--test-command',f.given]);
 assert.doesNotMatch(restarted.stdout,/引き継ぐ再確認の鎖は検証の命令/);assert.equal(f.launches().length,3,restarted.stdout);
 assert.equal(quiet.runs(),1,'the replaced command is not run again');assert.equal(f.testRuns(),2);
 const run=reviewRuns(stateOf(f)).at(-1),binding=JSON.parse(fs.readFileSync(path.join(path.dirname(run.outputDir),'binding.json'),'utf8'));
 assert.equal(binding.test,f.given);
 // The replacement only the void review saw is said again to the new first review's Reviewer, and to the parent.
 const input=f.launches()[2].input;
 assert.match(input,/検証の命令の差し替え/);assert(input.includes(`旧: \`${quiet.command}\``)&&input.includes(`新: \`${f.given}\``),input);
 assert.match(restarted.stdout,/差し替えた事実と新旧の命令をこの初回のレビューの依頼に入れた/);assert.doesNotMatch(restarted.stdout,/再確認の依頼に入れた/);
 // #2753 (review 005 Q1): the re-checks of the new chain still carry that replacement once (the command stays replaced).
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0||0;\n','fix 3');f.review(CLEAN);
 const next=await f.run([]);
 assert.equal(f.launches().length,4,next.stdout);
 assert.equal(f.launches()[3].input.split('検証の命令の差し替え').length-1,1,'carried once into the re-check');
});

test('the chain command merge-check and local-check run is the replaced one when a re-check replaced it (chainTestOf)',async()=>{
 const {chainTestOf}=await import('../src/review-record.mjs');
 assert.equal(chainTestOf({test:'A'},[null,'B']),'B','the command a re-check replaced it with');
 assert.equal(chainTestOf({test:'A'},[null,null]),'A','no re-check adopted one: the first review\'s');
 assert.equal(chainTestOf({test:null},['B',null]),'B');assert.equal(chainTestOf({},[]),null);
});
