// A chain whose recorded test command the guard of a later ASC stops: its re-check takes the --test-command the stop
// names in its place, and the Reviewer reads both commands and the reason. A chain whose recorded command the guard lets
// run keeps it. The stop names only the ways that pass.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {runReviewRun} from '../src/review-run.mjs';
import {setup,git,INITIAL,RESOLVED_ALL,shellWords} from './helpers/review-run-fixtures.mjs';

const RECHECK_OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\nASC-REVIEW high=0 medium=1 low=0\n';
/** The guard of the ASC the first review ran under (lets every command run) and of the updated one (stops `stopped`). */
const STOP_REASON='ASCの外部変更の確認：このcommandは中身を読み切れないため実行しない（試験の再現）';
const updatedGuard=stopped=>input=>input?.tool_input?.command===stopped?{decision:'deny',reason:STOP_REASON}:null;

test('a re-check whose recorded command the updated guard stops: the command the stop prints runs, and the Reviewer reads the old and new commands and the reason',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const recorded=`${f.given} --recorded`;
 const first=await f.run(['--request-file',f.requestFile,'--test-command',recorded]);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.testRuns(),1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RECHECK_OPEN);
 const deps={...f.deps,toolDecision:updatedGuard(recorded)};
 // Without a --test-command: stopped before the test, and the stop names the --test-command that the re-check takes.
 const stopped=await runReviewRun([f.repo],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.testRuns(),1);
 assert.match(stopped.stdout,/再確認は--test-commandに渡した命令に差し替えて検証し、新旧の命令と差し替えの理由をReviewerへの依頼に書く/);
 const printed=/実行する: (node .*--test-command '<testの命令>')/.exec(stopped.stdout)?.[1];
 assert(printed,stopped.stdout);
 // The command printed, as printed, with the placeholder filled: the re-check runs and the request carries both commands.
 const words=shellWords(printed.replace("'<testの命令>'",`'${f.given.replaceAll("'","'\\''")}'`));
 const replaced=await runReviewRun(words.slice(words.indexOf('review-run')+1),deps);
 assert.equal(replaced.exitCode,0,replaced.stdout);assert.equal(f.testRuns(),2,'the new command ran');
 assert.match(replaced.stdout,/今のASCのguardが止めるので、再確認の検証の命令を差し替えた/);
 assert.doesNotMatch(replaced.stdout,/渡した--test-command.*は実行しない/);
 const input=f.launches()[1].input;
 assert.match(input,/検証の命令の差し替え：この鎖が記録した検証の命令は、今のASCのguardが止める命令/);
 assert(input.includes(`旧: \`${recorded}\``)&&input.includes(`新: \`${f.given}\``),input);
 // The next re-check verifies with the new command, which the guard lets run.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 2');f.review(RESOLVED_ALL);
 const next=await runReviewRun([f.repo],deps);
 assert.equal(next.exitCode,0,next.stdout);assert.equal(f.testRuns(),3);
});

test('a re-check whose recorded command the guard lets run is still the chain\'s: a --test-command verifies this re-check in its place (#2866), not as a guard replacement',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const recorded=`${f.given} --recorded`;
 assert.equal((await f.run(['--request-file',f.requestFile,'--test-command',recorded])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const recheck=await runReviewRun([f.repo,'--test-command',f.given],{...f.deps,toolDecision:updatedGuard('something else')});
 assert.equal(recheck.exitCode,0,recheck.stdout);
 assert.match(recheck.stdout,/この再確認は--test-commandの命令で検証した[^\n]*鎖の命令は変えない/);assert.doesNotMatch(recheck.stdout,/guardが止める/);
 assert.match(f.launches()[1].input,/検証の命令の差し替え：親がこの再確認の検証の命令を--test-commandに渡したので/);
 assert(f.launches()[1].input.includes(`旧: \`${recorded}\``),'the Reviewer reads the chain\'s command');
});

test('--pre-commit of a re-check whose recorded command the guard stops: the stop names the --test-command for both calls of the chain, and with it the chain reaches the re-check',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const recorded=`${f.given} --recorded`;
 assert.equal((await f.run(['--request-file',f.requestFile,'--test-command',recorded])).exitCode,0);
 fs.writeFileSync(`${f.repo}/lib/calc.mjs`,'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 const deps={...f.deps,toolDecision:updatedGuard(recorded),cwd:f.repo};
 const stopped=await runReviewRun([f.repo,'--pre-commit'],deps);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.match(stopped.stdout,/commitしていない/);
 assert.match(stopped.stdout,/再確認は--test-commandに渡した命令に差し替えて検証し/);assert.equal(f.testRuns(),1);
 assert.match(stopped.stdout,/--pre-commitと、commitの後のreview-runの両方に、同じ--test-command '<testの命令>'を付ける/);
 const pre=await runReviewRun([f.repo,'--pre-commit','--test-command',f.given],deps);
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(f.testRuns(),2);
 // The chain as the stop names it: the call after the commit with the same --test-command takes the test --pre-commit ran.
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix');
 const recheck=await runReviewRun([f.repo,'--test-command',f.given],{...f.deps,toolDecision:updatedGuard(recorded)});
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.testRuns(),2,'the --pre-commit result is used');
 assert.match(f.launches()[1].input,/検証の命令の差し替え：この鎖が記録した検証の命令は、今のASCのguardが止める命令/);
});
