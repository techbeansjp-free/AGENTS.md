// #2622: a re-check given a --test-command beside the recorded one (a test added after the first review, one that
// answers a question) runs both: the recorded command first, never replaced, then the given one. The Reviewer reads both
// commands and both results; a failure of either fails the verification.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runReviewRun} from '../src/review-run.mjs';
import {setup,INITIAL,RESOLVED_ALL} from './helpers/review-run-fixtures.mjs';

/** A test command that prints a count line, exits `code` and counts its runs. */
function added(f,name,code=0){
 const counter=path.join(f.root,`${name}-runs`),script=path.join(f.root,`${name}.mjs`);
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');console.log('ℹ tests 1');console.log('ℹ pass ${code?0:1}');console.log('ℹ fail ${code?1:0}');process.exit(${code});\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}
async function chain(t){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.testRuns(),1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 return f;
}

test('#2622: the result of the added test is in the request of the re-check, beside the recorded command and its result',async t=>{
 const f=await chain(t),q=added(f,'question');
 const r=await runReviewRun([f.repo,'--test-command',q.command],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),2,'the recorded command ran');assert.equal(q.runs(),1,'the added command ran');
 assert.match(r.stdout,/追加の命令のtest 成功/);
 const input=f.launches()[1].input;
 assert.match(input,/追加の検証：再確認では、初回の命令（`[^`]*`）に加えて、親が--test-commandに渡した命令（`[^`]*question\.mjs[^`]*`）も実行した。初回の命令は置き換えていない/);
 assert(input.includes(`\`${f.given}\`（親が--test-commandで指定）をASCがHEAD`),'the recorded command and its result');
 assert(input.includes(`\`${q.command}\`（親が--test-commandで指定）をASCがHEAD`),'the added command and its result');
 assert.doesNotMatch(input,/検証の命令の差し替え/,'not a replacement');
});

test('#2622: the recorded command fails: the verification fails though the added test passes, and no Reviewer starts',async t=>{
 const f=await chain(t),q=added(f,'question');
 f.failTests(true);
 const r=await runReviewRun([f.repo,'--test-command',q.command],f.deps);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,1,'no Reviewer');
 assert.equal(q.runs(),0,'the added command does not run after a failed recorded one');
});

test('#2622: the added test fails: the verification fails, and no Reviewer starts',async t=>{
 const f=await chain(t),bad=added(f,'bad',1);
 const r=await runReviewRun([f.repo,'--test-command',bad.command],f.deps);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,1,'no Reviewer');
 assert.equal(f.testRuns(),2,'the recorded command ran first');assert.equal(bad.runs(),1);
});

test('#2622: a --test-command never replaces the recorded command of a chain that keeps it; it is added',async()=>{
 const {addedTestCommand}=await import('../src/review-run.mjs');
 assert.equal(addedTestCommand({test:'npm test',verification:'run'},'node --test q.mjs'),'node --test q.mjs');
 assert.equal(addedTestCommand({test:'npm test',verification:'run'},'npm test'),null,'the same command');
 assert.equal(addedTestCommand({test:'npm test',verification:'run'},undefined),null,'none given');
 assert.equal(addedTestCommand({test:null,verification:'unrun'},'node --test q.mjs'),null,'no recorded command: the given one is the chain\'s');
 // The replacements that stay (no-evidence, a recorded command the guard stops): not an addition.
 assert.equal(addedTestCommand({test:'npm test',verification:'no-evidence'},'node --test q.mjs'),null);
 assert.equal(addedTestCommand({test:'npm test',verification:'run',guardStopped:true},'node --test q.mjs'),null);
});
