// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {riskCheck} from '../src/risk-check.mjs';
import {openChain,runReviewRun,reviewRuns} from '../src/review-run.mjs';
import {setup,INITIAL,CLEAN,commandWords,RESOLVED_ALL,stateOf,statusFile,hostReview} from './helpers/review-run-fixtures.mjs';
// ---- #2179: the pre-review of the integrated branch (astra A, B, C). Each test is a counterexample of a finding. ----
test('A-H2, B-M1, A-M9: a record that is there and cannot be trusted is neither "no review" nor a pass; the printed way on runs',async t=>{
 const f=setup(t,{testCommand:true,file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const file=statusFile(f),kept=fs.readFileSync(file,'utf8');
 // B-M1: the verdict in status.json set to none open, result.txt and its hash untouched, at the same HEAD.
 const edited=JSON.parse(kept);edited.review.verdict={high:0,medium:0,low:0};fs.writeFileSync(file,JSON.stringify(edited));
 const same=await f.run([]);
 assert.equal(same.exitCode,2,same.stdout);assert(!/指摘なし|ASC-REVIEW/.test(same.stdout),same.stdout);assert.match(same.stdout,/の記録（.*）を使えない（.*the verdict in status\.json does not match result\.txt）/);assert.equal(same.stderr,'');
 // A-H2: the status.json of a review that left a Medium is broken, and the fix alone would be light.
 fs.writeFileSync(file,'{broken');
 f.commit('docs/note.md','# note\n','fix');
 const light=(w,b)=>({...riskCheck(w,b),path:'light',reasons:[]});
 const stopped=await f.run([],{riskCheck:light});
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,1);assert(!stopped.stdout.includes('path=light'),'not ended as light');
 const printed=/: (node \S+ review-run .*--restart)$/m.exec(stopped.stdout);assert(printed,stopped.stdout);
 // (split review part-03 M1) The printed command, as printed, while the broken record is there: refused (it may hold the
 // Medium), with no run directory and no --restart mark. Moving a broken local record does not erase the shared findings.
 const words=commandWords(`: ${printed[1]}`);
 f.review(CLEAN);
 const kept2=await runReviewRun([...words,'--request-file',f.requestFile],{...f.deps,riskCheck:light});
 assert.equal(kept2.exitCode,2,kept2.stdout);assert.equal(f.launches().length,1,'not launched');assert.equal(reviewRuns(stateOf(f)).length,1,'no new run');
 assert.match(kept2.stdout,/そのままでは新しい初回からのやり直し（--restart）も受け付けない/);
 fs.renameSync(path.join(stateOf(f),'001'),path.join(f.root,'moved-001'));
 const again=await runReviewRun([...words,'--request-file',f.requestFile],{...f.deps,riskCheck:light});
 assert.equal(again.exitCode,2,again.stdout);assert.equal(f.launches().length,1);assert.match(again.stdout,/共有のレビュー記録に未解決/);
 const repaired=await hostReview(f,f.repo,path.join(f.root,'new-full-review'));assert.equal(repaired.status,'completed');assert.equal(openChain(f.repo),null);
 // A-H2 (same kind): the binding of a chain this command made cannot be read: the re-check does not go on without it.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);
 fs.rmSync(path.join(stateOf(g),'001','binding.json'));g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const unbound=await runReviewRun([g.repo,'--issue','7'],g.deps);
 assert.equal(unbound.exitCode,2,unbound.stdout);assert.equal(g.launches().length,1);assert.match(unbound.stdout,/鎖の記録（.*binding\.json：元要求と検証の方式）を読めない/);
 // A-M9: a directory name past the safe integers is not a run and does not loop.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 fs.mkdirSync(path.join(stateOf(h),'9007199254740992'),{recursive:true});
 assert.equal((await h.run(['--request-file',h.requestFile])).exitCode,0);assert(fs.existsSync(statusFile(h)));
 // A state directory that cannot be listed is an error, not "no review yet".
 const k=setup(t);fs.writeFileSync(stateOf(k),'not a directory');
 await assert.rejects(()=>k.run(['--no-test','x']),/状態のdirectory .* を読めない/);
});

test('independent review M1: a broken newer record does not let --restart drop the Medium an older usable review left open',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 // The re-check's record (002) cannot be trusted: nothing shows that it closed 001's Medium.
 fs.mkdirSync(path.join(stateOf(f),'002','review'),{recursive:true});fs.writeFileSync(statusFile(f,'002'),'{broken');
 const refused=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(refused.exitCode,2,refused.stdout);assert.equal(f.launches().length,1,'nothing launched');
 assert.match(refused.stdout,/^ASC review-run: --restartを受け付けない。使える最後のレビュー（.*001.*）にHigh 0件・Medium 1件が未解決で、その後の記録（.*002.*）は使えない/m);
 assert.equal(reviewRuns(stateOf(f)).length,2,'no new run directory');
 const printedNext=/戻せなければ、未解決の指摘と使えない記録を判断者へ報告する）(: node \S+ review-run .*)$/m.exec(refused.stdout);assert(printedNext,refused.stdout);
 // Without --restart the broken record still stops the call, as before.
 // ... and does not print the --restart it would refuse: the way on is the restored record or the decision maker.
 const plain=await f.run([]);assert.equal(plain.exitCode,2);assert.match(plain.stdout,/を使えない/);assert.equal(f.launches().length,1);
 assert(!plain.stdout.includes('--restart\n')&&!/review-run \S+.*--restart$/m.test(plain.stdout),plain.stdout);
 assert.match(plain.stdout,/新しい初回からのやり直し（--restart）は受け付けない。使えない記録を元に戻して同じ命令を実行する。戻せなければ、未解決の指摘と使えない記録を判断者へ報告する。/);
 // The record put back (here: the broken run taken away), the command printed by the refusal runs as printed: the re-check.
 fs.rmSync(path.join(stateOf(f),'002'),{recursive:true,force:true});f.review(RESOLVED_ALL);
 const again=await runReviewRun(commandWords(printedNext[1]),f.deps);
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,2);
 assert.equal(reviewRuns(stateOf(f)).at(-1).status.review.kind,'remediation');
});
