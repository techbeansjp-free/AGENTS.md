// #2866 (was #2622: a given command ran beside the recorded one): a re-check given a --test-command verifies with that
// command in place of the chain's recorded one (the tests the fix reaches, say), so the whole test is not run again for
// every fix. The Reviewer reads both commands; the chain's command stays as it was (local-check runs it before the merge).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {runReviewRun,recheckTestCommand} from '../src/review-run.mjs';
import {setup,INITIAL,RESOLVED_ALL,stateOf} from './helpers/review-run-fixtures.mjs';

/** A test command that prints a count line, exits `code` and counts its runs. */
function narrow(f,name,code=0){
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

test('#2866: a re-check given a --test-command verifies with it only; the Reviewer reads both commands; the chain keeps its command',async t=>{
 const f=await chain(t),q=narrow(f,'narrow');
 const r=await runReviewRun([f.repo,'--test-command',q.command],f.deps);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(f.testRuns(),1,'the recorded (whole) command is not run again');assert.equal(q.runs(),1,'the given command ran');
 assert.match(r.stdout,/この再確認は--test-commandの命令で検証した[^\n]*鎖の命令は変えない/);
 const input=f.launches()[1].input;
 assert.match(input,/検証の命令の差し替え：親がこの再確認の検証の命令を--test-commandに渡したので/);
 assert(input.includes(`旧: \`${f.given}\`、新: \`${q.command}\``),'both commands');
 assert(input.includes(`\`${q.command}\`（親が--test-commandで指定）をASCがHEAD`),'the given command and its result');
 const kept=JSON.parse(fs.readFileSync(path.join(stateOf(f),'002','verification.json'),'utf8'));
 assert.equal(kept.test,undefined,'not adopted as the chain\'s command');
});

test('#2866: the given command fails: the verification fails, and no Reviewer starts',async t=>{
 const f=await chain(t),bad=narrow(f,'bad',1);
 const r=await runReviewRun([f.repo,'--test-command',bad.command],f.deps);
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,1,'no Reviewer');
 assert.equal(f.testRuns(),1,'the recorded command is not run');assert.equal(bad.runs(),1);
});

test('#2866: recheckTestCommand takes a given command in place of any recorded one; only no-evidence and guard replacements are the chain\'s',()=>{
 assert.deepEqual(recheckTestCommand({test:'npm test',verification:'run'},'node --test q.mjs').replaced,{from:'npm test',to:'node --test q.mjs',why:'given'});
 assert.equal(recheckTestCommand({test:'npm test',verification:'run'},'npm test').replaced,null,'the same command');
 assert.equal(recheckTestCommand({test:'npm test',verification:'run'},undefined).command,'npm test','none given: the chain\'s');
 assert.equal(recheckTestCommand({test:null,verification:'unrun'},'node --test q.mjs').command,'node --test q.mjs');
 assert.equal(recheckTestCommand({test:'npm test',verification:'no-evidence'},'node --test q.mjs').replaced.why,'no-evidence');
 assert.equal(recheckTestCommand({test:'npm test',verification:'no-evidence',proven:true},'node --test q.mjs').replaced.why,'given');
 assert.equal(recheckTestCommand({test:'npm test',verification:'run',guardStopped:true},'node --test q.mjs').replaced.why,'guard');
});
