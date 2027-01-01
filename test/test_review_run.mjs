// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {runToKillPoint} from './helpers/load-bounds.mjs';import {waitSource} from './helpers/peer-file.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {shellArg} from '../src/guidance-section.mjs';
import {runHostSession,remediationNote} from '../src/host-session.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {loadReviewStatus,verifyEvidenceChain,designEscalationOf,previousReviews,DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import * as reviewRunModule from '../src/review-run.mjs';
import {openChain,runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,findingLines,sessionTexts,sessionEntries,sessionRequest,originalCheck,countLines,recordOrigin,readOrigin,originBoundary,mentionsIssue,LIGHT_FILE,FAILED_FILE} from '../src/review-run.mjs';
import {mergeCheckEvidence,CLI,git,setup,catalogue,INITIAL,CLEAN,stdoutFindings,NO_GH,reviewStatusLists,chainOf,runChain,commandWords,OTHER,START,ADDED,recorded,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,CARRY_SECTION,hostReview,fakeGh,startOnly} from './helpers/review-run-fixtures.mjs';


test('the counts of a node:test run name the tests, passes and failures (also when none ran)',()=>{
 const tail=['✔ add (1ms)','ℹ tests 12','ℹ suites 0','ℹ pass 12','ℹ fail 0','ℹ cancelled 0','ℹ skipped 0','ℹ todo 0','ℹ duration_ms 81.2'].join('\n');
 assert.deepEqual(countLines(tail),['ℹ tests 12','ℹ pass 12','ℹ fail 0']);
 assert.deepEqual(countLines(tail.replaceAll('12','0')),['ℹ tests 0','ℹ pass 0','ℹ fail 0'],'a run without tests shows tests 0');
});

test('the first call runs risk-check and launches host-session claude with the same settings: opus, read-only tools, the diff from base',async t=>{
 const f=setup(t);f.review(INITIAL);
 const original='  利用者の依頼の原文\r\n\n  1. 文字列の数も足す  \n\n末尾の空行も残す\n\n';
 fs.writeFileSync(f.requestFile,original);
 const result=await f.run(['--request-file',f.requestFile,'--uncertain','空文字列の扱い：要求が定めないので既存のまま：Issueに記載なし']);
 assert.equal(result.exitCode,0,result.stdout);
 const [launch]=f.launches();assert.equal(f.launches().length,1);
 const at=k=>launch.args[launch.args.indexOf(k)+1];
 assert.equal(at('--model'),'opus','ASC chooses the Reviewer model, as host-session without --model');
 assert.equal(at('--tools'),'Read,Glob,Grep');assert(launch.args.includes('--restricted'));
 assert.equal(at('-n'),'自動: repo 独立レビュー','the session name follows host-session (自動: …)');
 // The original text is in the request exactly as given (no trim, CRLF and blank lines kept).
 assert(launch.input.includes(original),'the original text is inserted unchanged');
 assert.match(launch.input,/lib\/calc\.mjs: not a plain document/,'the risk-check reasons go to the request');
 assert.match(launch.input,/空文字列の扱い：要求が定めないので既存のまま/);
 assert.match(launch.input,/## 実行した検証（ASCがこの呼出しの中で実行した結果）\n- `.*project-test\.mjs.*`（親が--test-commandで指定）をASCがHEAD [0-9a-f]{40}で実行：成功（exit 0。ℹ tests 1、ℹ pass 1、ℹ fail 0。log: /,'the verification ran in the call and its result is in the request');
 assert.equal(f.testRuns(),1,'the test ran once');assert.match(result.stdout,/^ASC review-run: test 成功（.*ℹ pass 1/m);
 assert.match(launch.input,/## ASC review diff|diff --git a\/lib\/calc\.mjs/,'host-session adds the diff from base');
 // The state is in the Git directory, not in the worktree.
 assert.equal(git(f.repo,'status','--porcelain','--untracked-files=all'),'','nothing is written into the worktree');
 const stateDir=reviewStateDir(f.repo);assert(stateDir.startsWith(fs.realpathSync(path.join(f.repo,'.git'))));
 const status=JSON.parse(fs.readFileSync(path.join(stateDir,'001','review','status.json'),'utf8'));
 assert.equal(status.status,'completed');assert.equal(status.review.kind,'initial');assert.equal(status.diff.base,'main');assert.equal(status.naming,'completed');
 // stdout: the verdict, one line per finding, the next step, the paths; never the Reviewer's text.
 assert.match(result.stdout,/^ASC risk-check: path=normal head=[0-9a-f]{9} /m,'the risk-check line keeps its form (bench reads it)');
 assert.match(result.stdout,/^ASC-REVIEW high=0 medium=1 low=1（初回）$/m);
 assert(!result.stdout.includes('SENTINEL-REVIEWER-PROSE'),'the result text is not printed');
 assert(!result.stdout.includes('add ignores strings'),'the Reviewer\'s own finding lines are not printed, the catalogue is');
 const lines=stdoutFindings(result.stdout);assert.equal(lines.length,2,result.stdout);
 assert.match(lines[0],/^- M1 Medium lib\/calc\.mjs:1: add\('1',2\) -> 3 同じ種類: lib\/calc\.mjs:1（add\(1,'2'\) -> 3）$/);
 assert.match(lines[1],/^- L1 Low lib\/calc\.mjs:1: name add -> sum$/);
 const next=result.stdout.split('\n').find(l=>l.startsWith('次: '));
 // No light-path.json and a small code change: the distributed default gives the small-code tier, so the Medium is fixed
 // and committed without a re-check (the normal wording is checked with nextStep below).
 assert.match(next,/^次: 段はsmall-code。High は無い。Mediumと同じ種類の箇所も確認して直し/);assert.match(next,/再確認（commitの後のreview-run）はしない/);
 assert.equal(result.stdout.split('\n').at(-1),`ASC review-run: 未解決: M1。完了ではない。次の1つ: 是正してcommitし、再確認せずに上の --review-status でmerge-checkへ進む（段はsmall-code）: node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)} --pre-commit && git -C ${shellArg(f.repo)} add -A && git -C ${shellArg(f.repo)} commit -F '<commit messageのfile（worktreeの外）>'`,'the last line: what is open, not done, and the one command (the commit is the Host\'s git -C commit)');
 assert.match(result.stdout,/指摘が成立しないと判断したものは.*--uncertain '<id>: 成立しない。根拠: <test名と結果>'/,'the way to dispute a finding');
 assert(!result.stdout.includes('--previous-review'),'the parent never writes --previous-review');
 assert.match(result.stdout,/^ASC host-session: completed .*status=(?:"(?:[^"\\]|\\.)*?|\S+)\/001\/review\/status\.json"?$/m,'the summary line with status= (bench reads it)');
 assert(reviewStatusLists(result.stdout).some(w=>w[0]?.endsWith('/001/review/status.json')),result.stdout);
 assert.equal(result.stderr,'','the submission rules wait for the end of the chain');
});

test('HEAD unchanged: no launch, the last result again; a fix commit makes the next call a re-check of the previous output; no round limit (#2865)',async t=>{
 const f=setup(t);f.review(INITIAL);fs.writeFileSync(f.requestFile,'原文');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0);
 const again=await f.run([]);
 assert.equal(f.launches().length,1,'HEAD has not moved: nothing launched');assert.equal(again.exitCode,0);
 assert.match(again.stdout,/前回レビュー済み。Reviewerを起動していない/);assert.match(again.stdout,/^ASC-REVIEW high=0 medium=1 low=1（初回）$/m);
 const stateDir=reviewStateDir(f.repo),firstDir=fs.realpathSync(path.join(stateDir,'001','review'));
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix M1');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const status=JSON.parse(fs.readFileSync(path.join(stateDir,'002','review','status.json'),'utf8'));
 assert.equal(status.review.kind,'remediation');assert.equal(status.review.round,1);assert.equal(status.review.previous[0].outputDir,firstDir,'the previous output directory is passed');
 assert.match(f.launches()[1].input,/ASC re-check after remediation/);assert.equal(status.promptFile,fs.realpathSync(path.join(stateDir,'002','request.md')));
 // (astra A-M2) the request of the re-check holds the original request of the first unchanged, plus the verification of
 // the fixed HEAD. #2753: the first review's target and checks (an older HEAD's) are not carried.
 {const first=fs.readFileSync(path.join(stateDir,'001','request.md'),'utf8'),second=fs.readFileSync(status.promptFile,'utf8'),original=first.slice(0,first.indexOf('\n## 対象\nworktree: '));assert(second.startsWith(original));assert.doesNotMatch(second,/## risk-checkの判定/);assert.match(second.slice(original.length),/### 是正の後の検証（ASCがこの呼出しの中で実行した結果）\n- .*をASCがHEAD [0-9a-f]{40}で実行：成功/);}
 assert.match(f.launches()[1].args[f.launches()[1].args.indexOf('-n')+1],/^自動: repo 再確認1$/);
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=1 low=0（再確認1）$/m);
 assert.deepEqual(stdoutFindings(recheck.stdout),['- 前回の指摘でresolved: 1件','- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")']);
 assert.match(recheck.stdout,/次: 残ったHigh・Mediumを記録で残さず.*（再確認になる。/);assert.doesNotMatch(recheck.stdout,/最後の再確認|上限/);
 assert(reviewStatusLists(recheck.stdout).some(w=>w[0]?.endsWith('/001/review/status.json')&&w[1]?.endsWith('/002/review/status.json')),'the chain in order for merge-check');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix M1 again');
 const second=await f.run([]);assert.equal(f.launches().length,3);assert.equal(second.exitCode,0);
 // #2865: no round limit: after the second re-check the way on is the fix and the next re-check, never the decision owner.
 assert.match(second.stdout,/^ASC-REVIEW high=0 medium=1 low=0（再確認2）$/m);
 assert.match(second.stdout,/次: 残ったHigh・Mediumを記録で残さず/);assert.doesNotMatch(second.stdout,/判断者へ報告|上限|--restart/);
 assert.match(second.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。完了ではない。次の1つ: .*review-run/);
 // #2179 review L2: with a Medium open nothing reads as "submit": no submission rules, also when HEAD is unchanged.
 assert.equal(second.stderr,'','no submission rules while a Medium is open');
 const repeat=await f.run([]);assert.equal(f.launches().length,3);assert.match(repeat.stdout,/前回レビュー済み/);
 assert.equal(repeat.stderr,'','the same HEAD again: still no submission rules');
 // A third re-check follows the next fix commit, and a fourth after it closes the chain; merge-check takes round 4.
 f.commit('lib/calc.mjs','export const add=(a,b)=>0;\n','one more');
 const third=await f.run([]);
 assert.equal(third.exitCode,0,third.stdout);assert.equal(f.launches().length,4,'the third re-check is launched');
 const round3=JSON.parse(fs.readFileSync(path.join(stateDir,'004','review','status.json'),'utf8'));
 assert.equal(round3.review.kind,'remediation');assert.equal(round3.review.round,3);
 assert.match(f.launches()[3].input,/This is re-check 3\. /);assert.doesNotMatch(f.launches()[3].input,/at most/);
 assert.match(third.stdout,/^ASC-REVIEW high=0 medium=1 low=0（再確認3）$/m);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||NaN;\n','last fix');f.review(CLEAN);
 const fourth=await f.run([]);
 assert.equal(fourth.exitCode,0,fourth.stdout);assert.equal(f.launches().length,5);
 assert.equal(JSON.parse(fs.readFileSync(path.join(stateDir,'005','review','status.json'),'utf8')).review.round,4);
 const files=reviewStatusLists(fourth.stdout).at(-1);assert.equal(files?.length,5,fourth.stdout);
 const evidence=mergeCheckEvidence(f,{start:git(f.repo,'merge-base','main','HEAD'),files,headRefName:'feature'});
 assert.equal(evidence?.status,'pass',JSON.stringify(evidence));
});

test('Low only, or no findings: report without fixing; the submission rules come with the end of the chain',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(['## ASC findings',catalogue([{id:'L1',severity:'Low',basis:'reviewer-judgment',where:'lib/calc.mjs:1',counterexample:'name add -> sum',expressible:'ai-only',sameKind:[]}]),'ASC-REVIEW high=0 medium=0 low=1',''].join('\n'));
 const low=await f.run(['--request-file',f.requestFile]);
 assert.equal(low.exitCode,0);
 const next=low.stdout.split('\n').find(l=>l.startsWith('次: '));
 assert.match(next,/^次: Lowは直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む。/);
 assert(next.includes('認可の過剰な許可の指摘は重要度の表記によらず直す'),'the exception applies independently of the diff wording');
 assert.equal(stdoutFindings(low.stdout).length,1);
 assert.match(low.stderr,/許可されたDraft PR提出とCI確認を行い/,'the submission rules (as risk-check light/normal) before the report');
 // astra: a normal verdict must not be headed as the light path.
 assert.match(low.stderr,/独立レビューにHigh・Mediumが残らないときに示す/);assert(!low.stderr.includes('light のときに示す'),'a reviewed (normal) result is not headed light');
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review('## ASC findings\nNone.\nASC-REVIEW high=0 medium=0 low=0\n');
 const clean=await g.run(['--request-file',g.requestFile]);
 assert.match(clean.stdout,/^次: 指摘なし。これ以上の検証・再実行は不要。報告へ進む。$/m);assert.equal(stdoutFindings(clean.stdout).length,0);
});

test('a catalogue that does not match the verdict sends the parent to result.txt instead of a partial list',()=>{
 const dir=tempDir('asc-review-run-lines-');
 try{
  const status={outputDir:dir,review:{kind:'initial',round:0,verdict:{high:1,medium:0,low:0}}};
  assert.match(findingLines(status,'no block\nASC-REVIEW high=1 medium=0 low=0')[0],/作れない（asc-findingsの目録が無いか読めない）。指摘は.*result\.txtで読む/);
  assert.match(findingLines(status,catalogue([{id:'M1',severity:'Medium',where:'a:1',counterexample:'x -> y'}]))[0],/件数が判定行と合わない/);
  assert.match(findingLines({...status,review:{kind:'remediation',round:1,verdict:{high:0,medium:1,low:0}}},'## ASC findings\n- A: resolved\nASC-REVIEW high=0 medium=1 low=0')[0],/数が判定行と合わない/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
for(const [label,fixture] of [['single',setup],['split',splitSetup]])for(const medium of [0,1])test(`review-run rejects a question count mismatch (${label}, medium=${medium}) and retries without dropping the question`,async t=>{
 const f=fixture(t);fs.writeFileSync(f.requestFile,'原文');
 const invalid=(n)=>`## ASC questions\nQ1 Check reach ${n}\n## ASC findings\n${medium?`M${n} retained finding ${n}\n`:''}ASC-REVIEW high=0 medium=${medium} low=0 question=0\n`;
 const retry=result=>{const line=result.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(line,result.stdout);return commandWords(line);};
 f.review(invalid(1));
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,2,first.stdout);assert.doesNotMatch(first.stdout,/次: 指摘なし/);
 if(label==='split')fs.unlinkSync(path.join(stateOf(f),'001','review','split.json'));
 let retryFrom=first;
 if(medium){
  f.review('No usable verdict in this attempt.\n');retryFrom=await runReviewRun(retry(first),f.deps);assert.equal(retryFrom.exitCode,2,retryFrom.stdout);
  const interrupted=await runReviewRun(retry(retryFrom),{...f.deps,runHostSession:async options=>{throw Object.assign(Error('interrupted before writing status'),{hostSessionOutputDir:options.outputDir});}});assert.equal(interrupted.exitCode,2,interrupted.stdout);retryFrom=interrupted;
 }
 f.review(invalid(2));
 const second=await runReviewRun(retry(retryFrom),f.deps);assert.equal(second.exitCode,2,second.stdout);
 f.review('ASC-REVIEW high=0 medium=0 low=0\n');
 const again=await runReviewRun(retry(second),f.deps);
 assert.equal(again.exitCode,0,again.stdout);
 const input=f.launches().at(-1).input;for(const n of [1,2]){assert(input.includes(`Q1 Check reach ${n}`));if(medium)assert(input.includes(`M${n} retained finding ${n}`));}
});
for(const [label,fixture] of [['single',setup],['split',splitSetup]])test(`an invalid ${label} re-check retries the same predecessor and preserves consecutive newly found Medium`,async t=>{
 const f=fixture(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 if(label==='split')for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60).replaceAll('x'.repeat(40),'y'.repeat(40)),`fix ${name}`);
 const invalid=n=>`## ASC questions\nQ1 retry question ${n}\n## ASC findings\nM${n} new finding\nASC-REVIEW high=0 medium=1 low=0 question=0\n`;
 const retry=result=>{const line=result.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(line,result.stdout);return commandWords(line);};
 f.review(invalid(2));
 const failed=await f.run([]);assert.equal(failed.exitCode,2,failed.stdout);
 if(label==='split'){const index=path.join(stateOf(f),'002','review','split.json');assert(fs.existsSync(index),'the failed re-check is actually split');fs.unlinkSync(index);}
 f.review('No usable verdict in this attempt.\n');const noVerdict=await runReviewRun(retry(failed),f.deps);assert.equal(noVerdict.exitCode,2,noVerdict.stdout);
 f.review(invalid(3));
 const second=await runReviewRun(retry(noVerdict),f.deps);assert.equal(second.exitCode,2,second.stdout);
 f.review(RESOLVED_ALL);
 const done=await runReviewRun(retry(second),f.deps);assert.equal(done.exitCode,0,done.stdout);
 const input=f.launches().at(-1).input;
 for(const n of [2,3]){assert(input.includes(`M${n} new finding`));assert(input.includes(`Q1 retry question ${n}`));}
});
test('#2301 M11: a restarted invalid review can retry twice, but cannot authorize a different HEAD or unrelated hash',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const invalid='## ASC questions\nQ1 retry\n## ASC findings\nM1 finding\nASC-REVIEW high=0 medium=1 low=0 question=0\n';
 const args=['--request-file',f.requestFile,'--restart'];f.review(invalid);
 assert.equal((await f.run(args)).exitCode,2);
 const launches=f.launches().length;
 const {recordReview,readLedger,ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const common=path.dirname(stateOf(f)),head=git(f.repo,'rev-parse','HEAD');
 const foreign=recordReview({commonDir:common,branch:'feature',review:{dir:'/unrelated',targetHead:head,files:['/unrelated/status.json'],statusSha256:['f'.repeat(64)],high:0,medium:1,results:[INITIAL]}});
 const refused=await f.run(args);assert.equal(refused.exitCode,2);assert.equal(f.launches().length,launches);
 fs.rmSync(foreign);fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledgerBranchDir(common,'feature')),path.basename(foreign)));
 assert.equal(readLedger(f.repo,['feature']).length,1);
 f.review('No usable verdict in this attempt.\n');const noVerdict=await f.run(args);assert.equal(noVerdict.exitCode,2);assert.equal(f.launches().length,launches+1);
 const retryNoVerdict=noVerdict.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retryNoVerdict,noVerdict.stdout);
 f.review(invalid);assert.equal((await runReviewRun(commandWords(retryNoVerdict),f.deps)).exitCode,2);assert.equal(f.launches().length,launches+2);
 f.review(CLEAN);assert.equal((await f.run(args)).exitCode,0);assert.equal(f.launches().length,launches+3);
 f.review(invalid);assert.equal((await f.run(args)).exitCode,2);
 const before=f.launches().length;
 const race=await f.run(args,{riskCheck:(w,b)=>{f.commit('lib/race.mjs','export const race=1;\n');return riskCheck(w,b);}});
 assert.equal(race.exitCode,2,race.stdout);assert.equal(f.launches().length,before);assert.match(race.stdout,/再試行を確認したHEADまたはbranchが変わった/);
 const retry=race.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,race.stdout);
 const changed=await runReviewRun(commandWords(retry),f.deps);assert.equal(changed.exitCode,2);assert.equal(f.launches().length,before);
});
test('#2301 M11: restarted split with authentic invalid question statuses retries after the index is missing',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const invalid='## ASC questions\nQ1 Restarted reach\n## ASC findings\nM1 Retained debt\nASC-REVIEW high=0 medium=1 low=0 question=0\n';
 f.review(invalid);const bad=await f.run(['--request-file',f.requestFile,'--restart']);assert.equal(bad.exitCode,2,bad.stdout);
 fs.unlinkSync(path.join(stateOf(f),'002','review','split.json'));
 const retry=bad.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,bad.stdout);
 const before=f.launches().length;f.review(CLEAN);const good=await runReviewRun(commandWords(retry),f.deps);assert.equal(good.exitCode,0,good.stdout);
 assert(f.launches().slice(before).every(call=>call.input.includes('M1 Retained debt')&&call.input.includes('Q1 Restarted reach')));assert.equal(openChain(f.repo),null);
});
test('review-run passes an in-scope question to the next committed review',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);
 assert.match(first.stdout,/question=1/);
 assert.match(first.stdout,/--in-scope-question <id>/);
 assert.doesNotMatch(first.stdout,/次: 指摘なし/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','resolve the reached question');
 f.review('## ASC findings\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');
 const next=await f.run(['--in-scope-question','r0-Q1']);
 assert.equal(next.exitCode,0,next.stdout);
 assert.match(f.launches().at(-1).input,/r0-Q1/);
 const status=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'002','review','status.json'),'utf8'));
 assert.equal(status.review.inScopeQuestions[0].id,'r0-Q1');
});

test('#2301 M11: real split interruption after authentic invalid question status retries the same original request',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Interrupted reach\n## ASC findings\nM1 Interrupted debt\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 for(const name of ['f','g','h','i'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,110));
 const slow=path.join(f.root,'slow'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8').replace(JSON.stringify(path.join(f.root,'calls.jsonl')),JSON.stringify(path.join(f.root,'interrupted-calls.jsonl')));
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(path.join(stateOf(f),'001','review','part-01','status.json'))};${waitSource({until:"(()=>{try{return JSON.parse(fs.readFileSync(first,'utf8')).failure?.cause==='review-question-evidence';}catch{return false;}})()",what:'first split part was not saved',peer:'process.ppid'})};}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const mkdir=fs.mkdirSync;fs.mkdirSync=function(file,...args){if(typeof file==='string'&&file.endsWith(path.sep+'part-05'))process.kill(process.pid,'SIGKILL');return mkdir.call(fs,file,...args);};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 runToKillPoint(script);
 const root=path.join(stateOf(f),'001','review');assert(!fs.existsSync(path.join(root,'split.json')));
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert(run.completedParts.some(entry=>entry.status.status==='failed'&&entry.status.failure?.cause==='review-question-evidence'&&entry.status.review.verdict?.medium===1));assert(openChain(f.repo)?.medium>0);
 const count=f.launches().length;f.review(CLEAN);const recovered=await f.run(['--request-file',f.requestFile]);assert.equal(recovered.exitCode,0,recovered.stdout);
 assert(f.launches().slice(count).every(call=>call.input.includes('Interrupted debt')&&call.input.includes('Interrupted reach')));assert.equal(openChain(f.repo),null);
});
test('#2301 M12: earlier questions remain visible when a later review has zero new questions and on same-HEAD replay',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\n## ASC findings\nM1 fix calculation\nASC-REVIEW high=0 medium=1 low=0 question=1\n');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0);assert.match(first.stdout,/各1回だけ到達を確かめる/);
 const source=loadReviewStatus([statusFile(f,'001')])[0].statusSha256;
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 // #2471: the re-check names r0-Q1 未確認 (its reach not found); the same-HEAD replay below needs no flag.
 const second=await f.run(['--unreached-question','r0-Q1']);assert.equal(second.exitCode,0,second.stdout);
 const before=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert.equal(f.launches().length,before);
 for(const result of [second,replay]){assert.match(result.stdout,/各1回だけ到達を確かめる/);assert.match(result.stdout,/asc-question <id> 未確認 探した場所/);assert.match(result.stdout,/毎回の報告の先頭/);assert.match(result.stdout,/質問 r0-Q1: 処置が必要（届かない仕様の質問は仮の決定で進める）/);
  // The guidance does not end the work on a question to the user: a provisional decision, reported with how to change it.
  assert.match(result.stdout,/仮の決定: <内容>/);assert.match(result.stdout,/決定を求める問いで終えない/);assert.match(result.stdout,/commit・PRの提出・報告は待たない（完了の判断・Issueのclose・mergeは記録を待つ）/);assert(result.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.doesNotMatch(result.stdout,/次: 指摘なし|これ以上の検証・再実行は不要/);assert(!result.stderr.includes('merge-check'));}
});
test('#2301 M1: a failed prelaunch test preserves a second reached question and the exact retry command',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 First reach\nQ2 Second reach\nASC-REVIEW high=0 medium=0 low=0 question=2\n');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('src/api/route.mjs','export const route=2;\n');f.review('## ASC findings\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');assert.equal((await f.run(['--in-scope-question','r0-Q1','--unreached-question','r0-Q2'])).exitCode,0);
 f.commit('src/api/route.mjs','export const route=3;\n');const head=git(f.repo,'rev-parse','HEAD'),before=f.launches().length;f.failTests(true);
 const stopped=await f.run(['--in-scope-question','r0-Q2']);assert.notEqual(stopped.exitCode,0,stopped.stdout);assert.equal(f.launches().length,before);assert.doesNotMatch(stopped.stdout,/そのcommitを取り除く/);
 const retry=stopped.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,stopped.stdout);assert(commandWords(retry).includes('r0-Q2'));
 f.failTests(false);f.review('## ASC findings\n- r0-Q2: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');const good=await runReviewRun(commandWords(retry),f.deps);assert.equal(good.exitCode,0,good.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.launches().length,before+1);assert.match(good.stdout,/質問 r0-Q2: 対象内の再確認済み/);
 f.commit('src/api/route.mjs','export const route=4;\n');
 f.review('## ASC findings\n- r0-Q2: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');const more=await f.run(['--in-scope-question','r0-Q2']);assert.equal(more.exitCode,0,more.stdout);assert.doesNotMatch(more.stdout,/上限/);assert.equal(f.launches().length,before+2,'#2865: no round limit, the next re-check is launched');
 // #2411: without a question, the commit after the closed last re-check gets a re-check of its diff alone, not a refusal.
 f.commit('src/api/route.mjs','export const route=5;\n');
 f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n');const later=await f.run([]);assert.equal(later.exitCode,0,later.stdout);assert.doesNotMatch(later.stdout,/そのcommitを取り除く/);assert.equal(f.launches().length,before+3);
 assert.equal(loadReviewStatus([reviewRuns(reviewStateDir(f.repo)).at(-1).outputDir])[0].status.review.kind,'delta');
});
test('#2301 M1: adding a test to close a question retains its question ID in the recovery command',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile,'--no-test','testの無いproject'])).exitCode,0);
 f.commit('test/calc.test.mjs','// a test\n','fix with test');const stopped=await runReviewRun([f.repo,'--in-scope-question','r0-Q1'],f.deps);assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,1);
 const line=stopped.stdout.split('\n').find(row=>row.includes('testの命令を付けて実行する:'));assert(line,stopped.stdout);const words=commandWords(line.replace("'<testの命令>'",shellArg(f.given)));assert(words.includes('r0-Q1'));assert(words.includes('--test-command'));
 f.review('## ASC findings\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');const good=await runReviewRun(words,f.deps);assert.equal(good.exitCode,0,good.stdout);assert.match(good.stdout,/質問 r0-Q1: 対象内の再確認済み/);
});
test('#2348 convergence: a verified same-kind new finding routes host-session and review-run to a design decision',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const [prior]=loadReviewStatus([reviewRuns(reviewStateDir(f.repo)).at(-1).outputDir]);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
 const marker={source:prior.statusSha256,resolved:'M1',newFinding:'M2',reason:'Repeated input-class finding',alternatives:['Centralize input normalization']};
 const findings=`## ASC findings\n- M1 [source ${prior.statusSha256}]: resolved\n- L1 naming: resolved\n- M2 new calculation input class: unresolved (lib/calc.mjs:1, requirement)\n`;
 const verdict='ASC-REVIEW high=0 medium=1 low=0\n';
 f.review(`${findings}\n${DESIGN_ESCALATION_HEADING}\n${JSON.stringify(marker)}\n${verdict}`);
 const result=await f.run([]);assert.equal(result.exitCode,0,result.stdout);
 assert.match(result.stdout,/設計の見直しに切り替え/);assert.match(result.stdout,/未解決: M2。完了ではない。次の1つ: 設計の見直し/);
 assert.doesNotMatch(result.stdout.split('\n').at(-1),/node .*review-run|git .*commit/);
 const current=reviewRuns(reviewStateDir(f.repo)).at(-1),[entry]=loadReviewStatus([current.outputDir]);
 assert.match(entry.result,/設計の見直しに切り替え/,'direct host-session also emits the owner report');
 assert.equal(designEscalationOf(entry.status.review,entry.result).kind,'escalate');
 assert.throws(()=>previousReviews([current.outputDir]),/設計の見直しに切り替え/);
 assert.equal(verifyEvidenceChain([prior,entry],{allowOpenLast:true}).ok,true,'the escalation keeps valid open evidence');
 assert.equal(verifyEvidenceChain([prior,entry]).ok,false,'open Medium still blocks merge');
 for(const invalid of [{...marker,source:'0'.repeat(64)},{...marker,resolved:'M9'},{...marker,newFinding:'M9'},{...marker,alternatives:[]}]){
  assert.equal(designEscalationOf(entry.status.review,`${findings}${DESIGN_ESCALATION_HEADING}\n${JSON.stringify(invalid)}\n${verdict}`).kind,'invalid');
 }
 assert.equal(designEscalationOf(entry.status.review,findings+verdict),null,'legacy result has no escalation');
 assert.equal(designEscalationOf(entry.status.review,`${findings}\n\`\`\`text\n${DESIGN_ESCALATION_HEADING}\n${JSON.stringify(marker)}\n\`\`\`\n${verdict}`),null,'quoted code is not a marker');
 const beforeTests=f.testRuns(),beforeLaunch=f.launches().length;
 fs.appendFileSync(path.join(f.repo,'lib/calc.mjs'),'// design candidate\n');
 const pre=await runReviewRun([f.repo,'--pre-commit','--base','main'],f.deps);
 assert.equal(pre.exitCode,2,pre.stdout);assert.match(pre.stdout,/設計の見直しに切り替え/);
 // #2611 (2): --pre-commit runs and records the test there, and still stops before the commit and the Reviewer.
 assert.equal(f.testRuns(),beforeTests+1);assert.equal(f.launches().length,beforeLaunch);
 assert.equal((await f.run(['--restart'])).exitCode,2,'cannot erase the open chain by restarting');
});

test('#2348 convergence: legacy and invalid marker keep the ordinary re-check path',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
 f.review(`## ASC findings\n- M1: unresolved (lib/calc.mjs:1, requirement)\n- L1 naming: resolved\n${DESIGN_ESCALATION_HEADING}\n{}\nASC-REVIEW high=0 medium=1 low=0\n`);
 const result=await f.run([]);assert.equal(result.exitCode,0,result.stdout);
 assert.match(result.stdout,/設計の見直しの記録を確かめられない/);
 assert.match(result.stdout.split('\n').at(-1),/node .*review-run/);
 const current=reviewRuns(reviewStateDir(f.repo)).at(-1);
 assert.equal(previousReviews([current.outputDir]).round,2);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b); // verified change\n');
 f.review('## ASC findings\n- M1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const legacy=await f.run([]);assert.equal(legacy.exitCode,0,legacy.stdout);assert.match(legacy.stdout,/ASC-REVIEW high=0 medium=0/);
 assert.equal(f.launches().length,3);
});

test('question guidance combines safe Low fixes only with needed remediation at any round (#2865)',()=>{
 const status=round=>({review:{kind:round?'remediation':'initial',round,verdict:{high:0,medium:0,low:1,question:1}}});
 for(const round of [0,1]){
  const note=reviewRunModule.nextStep(status(round));
  assert.match(note,/質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し/);
  assert.match(note,/既に是正済みなら同じHEADのまま/);
  assert.match(note,round?/認可の過剰な許可の指摘は判断者へ報告する/:/認可の過剰な許可の指摘は重要度の表記によらず直す/);
 }
 // #2865: no round limit: the same guidance after the second re-check, and never a report for the limit.
 const later=reviewRunModule.nextStep(status(2));
 assert.match(later,/質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し/);assert.doesNotMatch(later,/上限/);
 const confirmed=reviewRunModule.nextStep(status(1),[{askedBy:[{clean:true}]}]);
 assert.match(confirmed,/全質問に対象内の再確認記録がある/);assert.doesNotMatch(confirmed,/Lowもまとめて直し/);
 // #2428: a carried record whose only question line is 0 件。 is no question; a real carried one still is.
 const carrying=records=>({review:{kind:'initial',round:0,verdict:{high:0,medium:0,low:0,question:0},carriedQuestions:records}});
 const zero={source:'b'.repeat(64),count:1,result:'## ASC questions\n0 件。\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:null};
 const real={source:'c'.repeat(64),count:1,result:'## ASC questions\nDoes another caller reach this?\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:null};
 assert.equal(reviewRunModule.nextStep(carrying([zero])),reviewRunModule.nextStep(carrying([])));
 assert.match(reviewRunModule.nextStep(carrying([zero,real])),/証跡鎖の質問を確認し/);assert.match(reviewRunModule.nextStep(carrying([zero,real])),/PRが無ければ報告.*届かない仕様の質問は仮の決定で進め、決定を求めて止まらない/);
});

// #2422: a review of round 0 that is not a first one (delta, merge-resolution) ends with Low only as a re-check does:
// review-run's next step agrees with host-session's line in result.txt (Low recorded, no fix or command, a later commit
// re-checked by its diff). Only a first review keeps the optional Low fix with its re-check.
test('#2422: the next step after Low only follows the kind of the review, as host-session\'s line does',()=>{
 const resultText='## ASC findings\n- L1 wording\nASC-REVIEW high=0 medium=0 low=1\n';
 const status=(kind,round,question=0)=>({review:{kind,round,verdict:{high:0,medium:0,low:1,question}}});
 for(const [kind,round] of [['delta',0],['merge-resolution',0],['remediation',1],['remediation',2]]){
  const cell=`${kind} ${round}`,step=reviewRunModule.nextStep(status(kind,round));
  const note=remediationNote({review:status(kind,round).review,resultText,outputDir:'/out'});
  for(const text of [step,note]){
   assert.match(text,/直さず/,cell);assert.match(text,/足したcommitの差分だけを再確認する/,cell);
   assert.match(text,/認可の過剰な許可の指摘だけは[^。]*判断者へ報告する/,cell);
   assert.doesNotMatch(text,/直した場合は|再確認は必須|node /,cell);
  }
  // With a question, the Low follow the same condition: no fix with a required re-check.
  const asked=reviewRunModule.nextStep(status(kind,round,1));
  assert.match(asked,/認可の過剰な許可の指摘は判断者へ報告する/,cell);assert.doesNotMatch(asked,/直した場合は|重要度の表記によらず直す/,cell);
 }
 const first=reviewRunModule.nextStep(status('initial',0));
 assert.match(first,/直した場合は、編集と同じBashの末尾で/);assert.match(first,/再確認は必須/);assert.doesNotMatch(first,/足したcommitの差分だけ/);
 const firstAsked=reviewRunModule.nextStep(status('initial',0,1));
 assert.match(firstAsked,/重要度の表記によらず直す/);assert.match(firstAsked,/直した場合は/);
});

test('an explicit reached question can be confirmed on the same HEAD without an artificial commit',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);const head=git(f.repo,'rev-parse','HEAD'),before=f.launches().length;assert.equal((await f.run([])).exitCode,0);assert.equal(f.launches().length,before);
 f.review('- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');const checked=await f.run(['--in-scope-question','r0-Q1']);assert.equal(checked.exitCode,0,checked.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head);assert.match(checked.stdout,/質問 r0-Q1: 対象内の再確認済み/);assert.equal(f.launches().length,before+1);
 const replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert.equal(f.launches().length,before+1);
 // A decision after the first answer requires a new review of the same question and unchanged HEAD.
 const again=await f.run(['--in-scope-question','r0-Q1']);assert.equal(again.exitCode,0,again.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head);assert.match(again.stdout,/質問 r0-Q1: 対象内の再確認済み/);assert.equal(f.launches().length,before+2);
 const lastReplay=await f.run([]);assert.equal(lastReplay.exitCode,0,lastReplay.stdout);assert.equal(f.launches().length,before+2);
 const third=await f.run(['--in-scope-question','r0-Q1']);assert.equal(third.exitCode,0,third.stdout);assert.doesNotMatch(third.stdout,/上限/);assert.equal(f.launches().length,before+3,'#2865: no round limit');
});

test('#2301 M11: a clean verdict without an asked question response retries the same predecessor without a new commit',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const source=loadReviewStatus([statusFile(f,'001')])[0].statusSha256;
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 const before=git(f.repo,'rev-parse','HEAD'),bad=await f.run(['--in-scope-question','r0-Q1']);assert.equal(bad.exitCode,2,bad.stdout);assert.doesNotMatch(bad.stdout,/指摘なし。これ以上の検証・再実行は不要/);
 const retry=bad.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,bad.stdout);
 const file=statusFile(f,'002'),original=fs.readFileSync(file,'utf8'),forged=JSON.parse(original);
 const wrongRound=JSON.parse(original);wrongRound.review.round=2;fs.writeFileSync(file,JSON.stringify(wrongRound));assert.equal(reviewRuns(stateOf(f))[1].state,'broken');fs.writeFileSync(file,original);
 forged.review.inScopeQuestions[0].statusSha256='f'.repeat(64);fs.writeFileSync(file,JSON.stringify(forged));
 const launched=f.launches().length;assert.equal((await runReviewRun(commandWords(retry),f.deps)).exitCode,2);assert.equal(f.launches().length,launched);fs.writeFileSync(file,original);
 f.review('## ASC findings\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');
 const good=await runReviewRun(commandWords(retry),f.deps);assert.equal(good.exitCode,0,good.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before);
 assert.match(good.stdout,/質問 r0-Q1: 対象内の再確認済み/);assert(good.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.doesNotMatch(good.stdout,/次: 指摘なし/);
});
test('#2301 M11: an automatic split predecessor with an unanswered reached question safely retries all exact links',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const prior=loadReviewStatus([path.join(stateOf(f),'001','review')]);assert(prior.length>1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 // #2471: each part asked the same question; the others are named 未確認 so the re-check is launched.
 const args=['--in-scope-question','r0.1-Q1',...prior.slice(1).flatMap((_,i)=>['--unreached-question',`r0.${i+2}-Q1`])],head=git(f.repo,'rev-parse','HEAD'),bad=await f.run(args);assert.equal(bad.exitCode,2,bad.stdout);
 const file=statusFile(f,'002'),original=fs.readFileSync(file,'utf8'),last=JSON.parse(original);assert.equal(last.review.previous.length,prior.length);assert.equal(reviewRuns(stateOf(f))[1].state,'failed');
 const retry=bad.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,bad.stdout);
 const count=f.launches().length;
 for(const invalid of [last.review.previous.slice(0,1),[...last.review.previous.slice(0,-1),{...last.review.previous.at(-1),outputDir:path.join(f.root,'missing')}],[...last.review.previous.slice(0,-1),last.review.previous[0]]]){
  fs.writeFileSync(file,JSON.stringify({...last,review:{...last.review,previous:invalid}}));assert.equal(reviewRuns(stateOf(f))[1].state,'broken');assert.equal((await runReviewRun(commandWords(retry),f.deps)).exitCode,2);assert.equal(f.launches().length,count);
 }
 fs.writeFileSync(file,original);f.review('## ASC findings\n- r0.1-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');
 const good=await runReviewRun(commandWords(retry),f.deps);assert.equal(good.exitCode,0,good.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.launches().length,count+1);
 assert.match(good.stdout,/質問 r0.1-Q1: 対象内の再確認済み/);
});
// #2428 (CodeRabbit on #2431): a first review that carried a record whose only question line is 0 件。 settles that id, but a
// re-check may still name it (--in-scope-question). Its missing answer is the same retryable failure as for any asked id;
// an id outside the chain, or one with another source, stays a broken record.
test('#2428: a missing answer for a settled carried id is a retryable failure, not a broken record',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs'),{createHash}=await import('node:crypto');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const first=path.join(f.root,'first');f.review(CLEAN);
 assert.equal((await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',first]))).status,'completed');
 const zero=createHash('sha256').update('zero count carried').digest('hex'),zid=`r0-${zero}-Q1`,firstStatus=path.join(first,'status.json');
 const carried=JSON.parse(fs.readFileSync(firstStatus,'utf8'));
 carried.review.carriedQuestions=[{source:zero,count:1,result:'## ASC questions\n0 件。\n\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:'2026-12-01T00:00:00Z'}];
 fs.writeFileSync(firstStatus,JSON.stringify(carried));
 assert.deepEqual(verifyEvidenceChain(loadReviewStatus([first])).settledQuestions.map(q=>q.id),[zid]);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 const output=path.join(stateOf(f),'001','review');
 await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--in-scope-question',zid,'--output-dir',output]));
 const file=path.join(output,'status.json'),original=fs.readFileSync(file,'utf8'),last=JSON.parse(original);
 assert.equal(last.status,'failed');assert.equal(last.failure?.cause,'review-question-evidence');assert.deepEqual(last.review.inScopeQuestions.map(q=>q.id),[zid]);
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed',reviewRuns(stateOf(f))[0].problem);
 const other=createHash('sha256').update('another source').digest('hex');
 for(const asked of [[{...last.review.inScopeQuestions[0],statusSha256:other}],[{...last.review.inScopeQuestions[0],id:`r0-${other}-Q1`}]]){
  fs.writeFileSync(file,JSON.stringify({...last,review:{...last.review,inScopeQuestions:asked}}));assert.equal(reviewRuns(stateOf(f))[0].state,'broken',JSON.stringify(asked));
 }
 fs.writeFileSync(file,original);
});
// #2428 (r0-890cae29-Q1 on #2431): a re-check that an ASC before #2428 completed with "なし（…か？）" (a question under the
// current rule, accepted by #2378) and left a Medium open is not linked by a later re-check of the same predecessor.
// additionalBranchFindings reads it by the rule it was saved under: it is a completed review, as one that says None,
// not a failed question attempt whose findings the later re-check would carry. The record is the one v0.5.494 wrote
// (checked against the src of 6f1096f7b): the Reviewer's None is replaced by the old form in result.txt, status.json
// and every ledger copy that names them, so the hashes agree as they did when that version saved it.
test('#2428: an unlinked re-check an earlier ASC completed with a note asking something is not carried as a failed attempt',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs'),{questionCountProblem,parseVerdict}=await import('../src/review-evidence.mjs'),{createHash}=await import('node:crypto');
 const sha=text=>createHash('sha256').update(text).digest('hex'),keyOf=hashes=>sha([...hashes].sort().join(' '));
 const walk=dir=>fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]):[];
 const recheck=(f,out)=>f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',path.join(f.root,'A'),'--output-dir',out]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 const OLD_FORM='なし（再現は不要か？）';
 const fixture=async(old)=>{
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  assert.equal((await hostReview(f,f.repo,path.join(f.root,'A'))).status,'completed');
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
  f.review(INITIAL.replace('ASC-REVIEW','## ASC questions\nNone\n\nASC-REVIEW').replace('low=1','low=1 question=0'));
  const B=path.join(f.root,'B');assert.equal((await recheck(f,B)).status,'completed');
  if(old){
   const resultFile=path.join(B,'result.txt'),statusPath=path.join(B,'status.json'),before=fs.readFileSync(resultFile,'utf8'),hash=sha(fs.readFileSync(statusPath));
   const after=before.replace('## ASC questions\nNone\n',`## ASC questions\n${OLD_FORM}\n`),status=JSON.parse(fs.readFileSync(statusPath,'utf8'));
   status.review.resultSha256=sha(after);const text=JSON.stringify(status,null,2)+'\n';fs.writeFileSync(resultFile,after);fs.writeFileSync(statusPath,text);
   const pairs=[[hash,sha(text)],[keyOf([hash]),keyOf([sha(text)])],[sha(before),sha(after)],[JSON.stringify(before).slice(1,-1),JSON.stringify(after).slice(1,-1)]];
   const swap=value=>pairs.reduce((out,[from,to])=>out.split(from).join(to),value);
   for(const file of ['asc-review-open','asc-review-expected'].flatMap(dir=>walk(path.join(f.repo,'.git',dir)))){
    fs.writeFileSync(file,swap(fs.readFileSync(file,'utf8')));
    if(swap(path.basename(file))!==path.basename(file))fs.renameSync(file,path.join(path.dirname(file),swap(path.basename(file))));
   }
   assert(Boolean(questionCountProblem(after,parseVerdict(after))),'the current rule reads the old form as a question');
  }
  return f;
 };
 for(const old of [false,true]){
  const f=await fixture(old),cell=old?OLD_FORM:'None';
  const entries=loadReviewStatus([path.join(f.root,'A'),path.join(f.root,'B')]);
  assert.equal(verifyEvidenceChain(entries,{allowOpenLast:true}).ok,true,cell);
  assert.equal(openChain(f.repo)?.medium,1,`${cell}: B's Medium is owed`);
  assert.equal(reviewRunModule.additionalBranchFindings(f.repo,loadReviewStatus([path.join(f.root,'A')])),null,`${cell}: B is no failed attempt of A's re-check`);
  f.review(CLEAN);assert.equal((await recheck(f,path.join(f.root,'C'))).status,'completed',cell);
  assert.doesNotMatch(f.launches().at(-1).input,CARRY_SECTION,`${cell}: B's Medium is not carried into another re-check of A`);
 }
});
test('#2301 M11: a manual split predecessor requires every actual link before treating a missing answer as retryable',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.commit('lib/extra.mjs','export const extra=1;\n');
 const dirs=['lib/calc.mjs','lib/extra.mjs'].map((_,i)=>path.join(f.root,`manual-${i}`));
 for(const [i,file] of ['lib/calc.mjs','lib/extra.mjs'].entries()){
  f.review(i===0?'## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n':CLEAN);
  assert.equal((await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--diff-path',file,'--output-dir',dirs[i]]))).status,'completed');
 }
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 const output=path.join(stateOf(f),'001','review'),args=['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',dirs[0],'--previous-review',dirs[1],'--in-scope-question','r0.1-Q1'];
 await f.deps.runHostSession(sessionOptions([...args,'--output-dir',output]));
 const file=path.join(output,'status.json'),original=fs.readFileSync(file,'utf8'),last=JSON.parse(original);assert.equal(last.review.previous.length,2);assert.equal(reviewRuns(stateOf(f))[0].state,'failed');
 fs.writeFileSync(file,JSON.stringify({...last,review:{...last.review,previous:[last.review.previous[0],{...last.review.previous[1],statusSha256:'f'.repeat(64)}]}}));assert.equal(reviewRuns(stateOf(f))[0].state,'broken');fs.writeFileSync(file,original);
 f.review('## ASC findings\n- r0.1-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');const final=await f.deps.runHostSession(sessionOptions([...args,'--output-dir',path.join(f.root,'retry')]));assert.equal(final.status,'completed',JSON.stringify(final.failure));assert.equal(verifyEvidenceChain(loadReviewStatus([...dirs,final.outputDir])).ok,true);
});
// (review L) A split review whose part has no readable catalogue points to that part's result.txt (the split review's
// own directory has none).
test('a split review: a part whose catalogue cannot be read sends the parent to that part\'s result.txt',()=>{
 const dir=tempDir('asc-review-run-split-lines-');
 try{
  const verdict={high:0,medium:1,low:0};
  for(const [name,text] of [['p1',catalogue([{id:'M1',severity:'Medium',where:'a:1',counterexample:'x -> y'}])+'\nASC-REVIEW high=0 medium=1 low=0\n'],['p2','no block\nASC-REVIEW high=0 medium=1 low=0\n']]){
   const d=path.join(dir,name);fs.mkdirSync(d);
   fs.writeFileSync(path.join(d,'result.txt'),text);
   fs.writeFileSync(path.join(d,'status.json'),JSON.stringify({outputDir:d,review:{kind:'initial',round:0,verdict}}));
  }
  const lines=findingLines({schema:'asc-host-session-split/v1',outputDir:dir,parts:[{dir:'p1'},{dir:'p2'}],review:{kind:'initial',round:0,verdict:{high:0,medium:2,low:0}}},'');
  assert.equal(lines.length,1);
  assert(lines[0].includes('組2/2の一覧を作れない')&&lines[0].includes(`指摘は${path.join(dir,'p2','result.txt')}で読む`),lines[0]);
  assert(!fs.existsSync(path.join(dir,'result.txt')));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('light: risk-check says light, nothing is launched',async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'});
 const result=await f.run([]);
 assert.equal(result.exitCode,0);assert.equal(f.launches().length,0);
 assert.match(result.stdout,/^ASC risk-check: path=light head=[0-9a-f]{9} /);
 // #2460: the --test-command the fixture gives is not run there, and the line after the verdict says so.
 assert.deepEqual(result.stdout.split('\n').slice(1).map(l=>/^ASC review-run: 渡した--test-command（.*）は実行しない。risk-checkが軽い道とする文書だけの変更なので/.test(l)),[true]);
 assert.match(result.stderr,/許可されたDraft PR提出とCI確認を行い/);
 // The light verdict of this HEAD is kept in the Git directory: the Stop hook reads it (src/delegation-stop.mjs, astra H2).
 const light=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),LIGHT_FILE),'utf8'));
 assert.deepEqual([light.head,light.base],[git(f.repo,'rev-parse','HEAD'),'main']);
});

// #2727 (with #2421's count of Git children): the light path's judgements read the branch aliases again at each of
// their boundaries; while no file they depend on changes, Git answers once for the whole call, and without a rename
// record in any reflog the reflog is not read with Git at all (it was 8 reflog and 8 for-each-ref children a call).
test('light (#2727): the branch aliases are asked of Git once for the whole call, the reflog not at all without a rename',{skip:process.platform==='win32'},async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'});
 const real=spawnSync('which',['git'],{encoding:'utf8',env:process.env}).stdout.trim(),root=tempDir('asc-2727-count-'),log=path.join(root,'git.log');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(root,'bin'));fs.writeFileSync(path.join(root,'bin','git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
 const before=process.env.PATH;process.env.PATH=`${path.join(root,'bin')}${path.delimiter}${before}`;
 let result;try{result=await f.run([]);}finally{process.env.PATH=before;}
 assert.equal(result.exitCode,0,result.stdout);assert.match(result.stdout,/^ASC risk-check: path=light /);
 const calls=fs.readFileSync(log,'utf8').split('\n');
 assert.equal(calls.filter(c=>/ reflog show /.test(` ${c} `)).length,0,calls.join('\n'));
 assert.equal(calls.filter(c=>/ for-each-ref --format=%\(refname:strip=2\) refs\/heads( |$)/.test(` ${c}`)).length,1,calls.join('\n'));
});

test('authorization (#2661): the rules are printed and go to the Reviewer in one call; the re-check of the chain says it in one line',async t=>{
 const f=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});
 fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
 assert.ok(riskCheck(f.repo,'main').authorization,'the fixture changes an authorization line');
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1,'launched at once, no stop');
 assert.match(first.stdout,/This change touches authorization/);assert.doesNotMatch(first.stdout,/Reviewerを起動していない/);
 assert.match(f.launches()[0].input,/## ASC authorization review\n.*\["lib\/edit\.mjs"\]/);
 f.commit('lib/edit.mjs','export const canEdit=(user,doc)=>Boolean(user?.id)&&doc?.ownerId===user.id;\n','fix');
 f.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 assert.doesNotMatch(recheck.stdout,/This change touches authorization/,'the rules in full come once in a chain');
 assert.match(recheck.stdout,/^ASC review-run: 認可の規則（\["lib\/edit\.mjs"\]）は、このレビューの鎖の前の呼出しでReviewerへの依頼に入れ、全文も示した。再確認の依頼には、是正の差分が認可を名指すときに規則と該当した場所が入る。/m);
});

test('without the original text, with uncommitted changes, or with bad arguments nothing is launched',async t=>{
 const f=setup(t);f.review(INITIAL);
 const none=await f.run([]);
 assert.equal(none.exitCode,2);assert.equal(f.launches().length,0);assert.equal(f.testRuns(),0,'stopped before the verification');
 assert.match(none.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（test）。原文なしではReviewerを起動しない。/m);
 assert.match(none.stdout,/ --issue <N>$/m);assert.match(none.stdout,/ --request-file '<原文の絶対path>'$/m);
 fs.writeFileSync(f.requestFile,'  \n');await assert.rejects(f.run(['--request-file',f.requestFile]),/is empty/);
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'changed\n');
 const dirty=await f.run(['--request-file',f.requestFile]);
 assert.equal(dirty.exitCode,2);assert.match(dirty.stdout,/^ASC risk-check: uncommitted changes \(1: M lib\/calc\.mjs\) — Reviewerを起動していない/);assert.match(dirty.stdout,/次の命令でtestの後にcommitしてからレビューする: node \/pkg\/bin\/asc-v05\.mjs review-run \S+ .*--pre-commit && git -C \S+ add -A && git -C \S+ commit -F '<commit messageのfile（worktreeの外）>' && node \/pkg\/bin\/asc-v05\.mjs review-run \S+ .*。/);
 assert.equal(f.launches().length,0);
 for(const args of [[],['--base'],['/w','--issue','x'],['/w','--bogus','1'],['/w','--restart','--restart'],['-x']])assert.throws(()=>reviewRunArgs(args),/review-run|Invalid/,JSON.stringify(args));
 assert.deepEqual(reviewRunArgs(['/w','--uncertain','a','--uncertain','b','--issue','12']).uncertain,['a','b']);
});

test('--issue: the Issue body from gh goes to the request unchanged',async t=>{
 const f=setup(t);f.review(INITIAL);
 const body='## 完了の基準\r\n- 文字列も足す\n\n  字下げも残す  \n';let asked;
 const result=await f.run(['--issue','42'],{ghIssue:(cwd,n)=>{asked=[cwd,n];return {title:'足し算',url:'https://example.test/42',body};}});
 assert.equal(result.exitCode,0,result.stdout);assert.deepEqual(asked,[f.repo,'42']);
 assert(f.launches()[0].input.includes(body));assert.match(f.launches()[0].input,/Issue #42/);
 assert.match(f.launches()[0].args[f.launches()[0].args.indexOf('-n')+1],/^自動: #42 独立レビュー$/);
});
test('--issue whose Issue cannot be read does not stop a review whose request is in the record; the request and the output say so',async t=>{
 const s=recorded(t),captured={session:s.session,origin:()=>s.origin};
 const f=setup(t);f.review(INITIAL);
 const went=await f.run(['--issue','42'],{...captured,...NO_GH});
 assert.equal(went.exitCode,0,went.stdout);assert.equal(f.launches().length,1);
 assert.match(went.stdout,/^ASC review-run: Issue #42 は読めなかった（gh issue view 42 failed \(spawnSync gh ENOENT\)）。会話の原文で依頼した。$/m);
 const input=f.launches()[0].input;
 assert(input.includes(`### 作業開始の発話（worktree-createの直前の利用者の発話）\n\n${START}\n`),'the request of the record, whole');
 assert(input.includes('Issue #42 は読めなかった（gh issue view 42 failed (spawnSync gh ENOENT)）。会話の原文で依頼した'),'the Reviewer is told what it was not given');
 // The chain stays bound to the Issue the parent named: the same command again is its re-check, not another request.
 assert.equal(JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'001','binding.json'),'utf8')).issue,'42');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const again=await f.run(['--issue','42'],{...captured,...NO_GH});
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,2);assert.match(again.stdout,/（再確認1）$/m);
 // An Issue without a body is not read either.
 const g=setup(t);g.review(INITIAL);
 const empty=await g.run(['--issue','42'],{...captured,ghIssue:()=>{throw Error('gh issue view 42 returned no body');}});
 assert.equal(empty.exitCode,0,empty.stdout);assert.match(empty.stdout,/Issue #42 は読めなかった（gh issue view 42 returned no body）。会話の原文で依頼した。/);
 // A file that holds the start of the work in full is the request of the record too.
 const h=setup(t);h.review(INITIAL);fs.writeFileSync(h.requestFile,`${START}\n補足\n`);
 const file=await h.run(['--request-file',h.requestFile,'--issue','42'],{...captured,...NO_GH});
 assert.equal(file.exitCode,0,file.stdout);assert.match(file.stdout,/Issue #42 は読めなかった/);assert(h.launches()[0].input.includes(`${START}\n補足\n`));
 // An Issue that is read goes in beside the request of the record, without the note.
 const k=setup(t);k.review(INITIAL);
 const both=await k.run(['--issue','42'],{...captured,ghIssue:()=>({title:'t',url:'u',body:'Issueの本文'})});
 assert.equal(both.exitCode,0,both.stdout);assert(!both.stdout.includes('読めなかった'));assert(k.launches()[0].input.includes('Issueの本文')&&k.launches()[0].input.includes(START));
});

test('an Issue that cannot be read stops the review that has nothing else; the stop names a command that runs, not a file to write by hand',async t=>{
 const s=recorded(t);
 const ok={ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:'u',body:'Issueの本文'})};
 // No record at all (another Host) and a record whose start cannot be told: the Issue was the only request.
 for(const [name,deps] of [['no record',{}],['unidentified start',{session:s.session,origin:()=>null}]]){
  const f=setup(t);f.review(INITIAL);
  const stopped=await f.run(['--issue','42'],{...deps,...NO_GH});
  assert.equal(stopped.exitCode,2,name);assert.equal(f.launches().length,0,name);assert.equal(f.testRuns(),0,name);
  assert.match(stopped.stdout,/^ASC review-run: Issue #42 を読めない（gh issue view 42 failed \(spawnSync gh ENOENT\)）。会話の記録からも元要求の原文を特定できない（.+）ので、Reviewerを起動していない。/m,name);
  assert(!/fileへ書/.test(stopped.stdout),`${name}: ${stopped.stdout}`);
  // The last line is the command to run once gh reads the Issue: it runs as printed.
  const last=stopped.stdout.split('\n').at(-1);assert.match(last,/^ASC review-run: ghでIssueを読める状態にして（.+）同じ命令を実行する: node /);
  const launched=await runReviewRun(commandWords(last),{...f.deps,...deps,...ok});
  assert.equal(launched.exitCode,0,launched.stdout);assert.equal(f.launches().length,1,name);
 }
 // A file that could not be checked against a record, with an Issue that cannot be read: the Issue is not dropped in
 // silence. The command without --issue is printed, and it runs.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 const unverified=await g.run(['--request-file',g.requestFile,'--issue','42'],NO_GH);
 assert.equal(unverified.exitCode,2);assert.equal(g.launches().length,0);
 assert.match(unverified.stdout,/^ASC review-run: Issue #42 を読めない（.+）。--request-fileの内容は会話の記録と照合できていない/m);
 const last=unverified.stdout.split('\n').at(-1);assert.match(last,/--issueを外した同じ命令を実行する: node /);
 const words=commandWords(last);assert(!words.includes('--issue')&&!words.includes('42')&&words.includes('--request-file'),last);
 const launched=await runReviewRun(words,g.deps);assert.equal(launched.exitCode,0,launched.stdout);assert.equal(g.launches().length,1);
});

test('neither the record nor an Issue: always stopped, with the two commands that give the request',async t=>{
 const s=recorded(t);
 for(const [name,deps] of [['no record',{}],['unidentified start',{session:s.session,origin:()=>({...s.origin,sessionId:'ffff0000-other'})}]]){
  const f=setup(t);f.review(INITIAL);
  const none=await f.run([],deps);
  assert.equal(none.exitCode,2,name);assert.equal(f.launches().length,0,name);assert.equal(f.testRuns(),0,name);
  assert.match(none.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（.+）。原文なしではReviewerを起動しない。/m,name);
  const lines=none.stdout.split('\n');
  assert.match(lines.at(-2),/^ASC review-run: 元要求がIssueの本文にあるなら: node .+ --issue <N>$/,name);
  assert.match(lines.at(-1),/^ASC review-run: 無ければ、利用者の依頼の原文を一字も変えずに書いたworktreeの外のfileを渡す（要約しない。原文が手元に無ければ止めて利用者に求める）: node .+ --request-file '<原文の絶対path>'$/,name);
  for(const line of lines.slice(-2))assert.equal(commandWords(line)[0],f.repo,line);
 }
});

test('a failed launch exits 2 with the cause and does not count as a review; the next call launches the first review again',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const failing={runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'no-such-claude')})};
 const failed=await f.run(['--request-file',f.requestFile],failing);
 assert.equal(failed.exitCode,2);assert.match(failed.stdout,/host-session failed \(/);assert.match(failed.stdout,/ASC host-session: failed/);
 // What stopped the launch is kept for the Stop hook (a Host that is not there is no review the parent skipped).
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),FAILED_FILE),'utf8')),{head:git(f.repo,'rev-parse','HEAD'),cause:'host-not-found'});
 const retried=await f.run(['--request-file',f.requestFile]);
 assert.equal(retried.exitCode,0,retried.stdout);
 const status=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'002','review','status.json'),'utf8'));assert.equal(status.review.kind,'initial');
});
test('every command the output prints is one review-run accepts, word for word; the dispute form re-checks with the parent\'s basis',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 const lines=first.stdout.split('\n'),last=lines.at(-1),dispute=lines.find(l=>l.includes('成立しない'));
 for(const line of [last,dispute]){for(const part of chainOf(line).filter(x=>x.startsWith('node '))){const words=commandWords(`: ${part}`);assert.equal(words[0],f.repo);assert.doesNotThrow(()=>reviewRunArgs(words),line);}}
 // The dispute, as printed: a test that shows the basis, then the printed chain (test, the Host's commit, the re-check).
 fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// add keeps numbers\n');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runChain(dispute,f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const input=f.launches()[1].input;
 assert.match(input,/再確認1の前の親の記載/);assert.match(input,/<id>: 成立しない。根拠: <test名と結果>/);assert.match(input,/ASC re-check after remediation/);
 assert(input.includes('原文'),'the first request is kept in the re-check request');
});

test('the start of the work is the prompt before worktree-create, not the longest; the prompts after it are additions (astra H7)',async t=>{
 const s=recorded(t),session=s.session();
 assert.deepEqual(session.entries.map(e=>e.text),[OTHER,START,ADDED],'the user\'s prompts only: no tool result, meta, notification, compact summary or subagent task');
 assert.deepEqual(sessionTexts({sessionId:s.sid,configDirectory:s.config}).texts,[OTHER],'sessionTexts keeps its length floor');
 assert.equal(sessionEntries({sessionId:undefined,configDirectory:s.config}).entries,null);
 assert.equal(sessionEntries({sessionId:'other-session',configDirectory:s.config}).entries,null);
 const got=sessionRequest({origin:s.origin,session});
 assert.equal(got.ok,true);assert.equal(got.start,START,'the shorter prompt of this work, not the longer unrelated one');
 assert.deepEqual(got.additions.map(e=>e.text),[ADDED]);assert.deepEqual(got.earlier,[OTHER],'kept as context, marked as possibly another matter');
 assert.equal(got.lastAt,3000);
 assert(got.text.indexOf(START)<got.text.indexOf(OTHER)&&got.text.indexOf(OTHER)<got.text.indexOf(ADDED));
 // The session made another worktree at 1500: the prompt before that belongs to that work.
 assert.deepEqual(sessionRequest({origin:s.origin,session,boundary:1500}).earlier,[]);
 // The file check follows the start: the unrelated longest prompt alone is a mismatch, this work's prompt passes.
 assert.deepEqual(originalCheck(OTHER,got,session),{ok:false,kind:'mismatch',missing:[START]});
 assert.equal(originalCheck(`依頼:\n足し算で文字列の数も\n足せるようにする。\n`,got,session).ok,true,'line breaks aside, the whole start is there');
 assert.equal(originalCheck(`${OTHER}\n文字列も足す（要約）`,got,session).ok,false,'the other prompt with a summary of this one');

 const f=setup(t);f.review(INITIAL);
 const deps={session:s.session,origin:()=>s.origin};
 const result=await f.run([],deps);
 assert.equal(result.exitCode,0,result.stdout);assert.equal(f.launches().length,1);
 assert.match(result.stdout,/^ASC review-run: 元要求の原文を会話の記録から取り込んだ（作業開始の発話「足し算で文字列の数も足せるようにする。」、その前の発話1件、追記1件）。$/m);
 const input=f.launches()[0].input;
 assert(input.includes(`### 作業開始の発話（worktree-createの直前の利用者の発話）\n\n${START}\n`));assert(input.includes(ADDED));
 assert(!input.includes('サブエージェントへの依頼')&&!input.includes('Summary:'));
 assert.match(input,/### 依頼の原文（この会話の記録からreview-runが取り込んだ。親は書いていない）/);
 // A file that is a summary: a mismatch, said as one, and nothing is launched.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'文字列も足せるようにする（要約）。');
 const mismatch=await g.run(['--request-file',g.requestFile],deps);
 assert.equal(mismatch.exitCode,2);assert.equal(g.launches().length,0);
 assert.match(mismatch.stdout,/^ASC review-run: 不一致：.*作業の開始の発話.*を全文では含まない.*--request-fileを外して実行すれば、この命令が会話の記録から原文を取り込む.*欠けている文: 「足し算で文字列の数も足せるようにする。」$/m);
 fs.writeFileSync(g.requestFile,`${START}\n補足\n`);
 const passed=await g.run(['--request-file',g.requestFile],deps);
 assert.equal(passed.exitCode,0,passed.stdout);assert(!passed.stdout.includes('照合できなかった'));assert(g.launches()[0].input.includes(`${START}\n補足\n`));
});

test('a start that cannot be identified stops, and is told apart from a mismatch and from no record at all',async t=>{
 const s=recorded(t),session=s.session();
 const cases={
  'no origin record':null,
  'a worktree made by another session':{...s.origin,sessionId:'ffff0000-other'},
  'a worktree made without a session':{...s.origin,sessionId:null},
  'no prompt before the worktree':{...s.origin,createdAt:500},
 };
 for(const [name,origin] of Object.entries(cases)){
  const got=sessionRequest({origin,session});
  assert.deepEqual([got.ok,got.kind],[false,'unidentified'],name);
  const f=setup(t);f.review(INITIAL);
  const stopped=await f.run([],{session:s.session,origin:()=>origin});
  assert.equal(stopped.exitCode,2,name);assert.equal(f.launches().length,0,name);
  assert.match(stopped.stdout,/^ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（/m,name);
  // A file that holds none of the user's prompts in full stops as unidentified (not as a mismatch)...
  fs.writeFileSync(f.requestFile,'文字列も足す（要約）');
  const summary=await f.run(['--request-file',f.requestFile],{session:s.session,origin:()=>origin});
  assert.equal(summary.exitCode,2,name);assert.match(summary.stdout,/^ASC review-run: 特定できない：.*どれも全文では含まない/m);assert(!summary.stdout.includes('不一致'));
  // ...one that holds a prompt in full passes, saying that this is all that was checked; the Issue passes alone.
  fs.writeFileSync(f.requestFile,OTHER);
  const held=await f.run(['--request-file',f.requestFile],{session:s.session,origin:()=>origin});
  assert.equal(held.exitCode,0,held.stdout);assert.match(held.stdout,/作業開始の発話を特定できない（.*）。このsessionの利用者の発話の1つを全文で含むことだけ確かめた/);
  const h=setup(t);h.review(INITIAL);
  const byIssue=await h.run(['--issue','42'],{session:s.session,origin:()=>origin,ghIssue:()=>({title:'足し算',url:'https://example.test/42',body:START})});
  assert.equal(byIssue.exitCode,0,byIssue.stdout);assert.equal(h.launches().length,1);
 }
 // No record at all (another Host): the file passes as unverified, and without a file the call stops.
 assert.deepEqual([sessionRequest({origin:s.origin,session:{sessionId:null,entries:null,reason:'x'}}).kind],['no-record']);
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 const unverified=await g.run(['--request-file',g.requestFile]);
 assert.match(unverified.stdout,/元要求の原文を会話の記録と照合できなかった（test）/);assert.equal(g.launches().length,1);
});

test('worktree-create\'s origin record: written once, read back, and the session\'s previous worktree bounds the earlier prompts',t=>{
 const f=setup(t);
 const first=recordOrigin(f.repo,{base:'main',issue:12,sessionId:'0123abcd-session',now:5000});
 assert.deepEqual(first,{schema:'asc-review-origin/v1',sessionId:'0123abcd-session',createdAt:5000,base:'main',issue:12});
 assert.equal(recordOrigin(f.repo,{base:'x',issue:1,sessionId:'0123abcd-session',now:9000}),null,'a later call never moves the start');
 assert.deepEqual(readOrigin(reviewStateDir(f.repo)),first);
 assert.equal(recordOrigin(f.repo+'-missing',{}),null,'not a Git directory: nothing, no throw');
 assert.equal(git(f.repo,'status','--porcelain','--untracked-files=all'),'','the record is in the Git directory');
 const wt=path.join(f.root,'wt2');git(f.repo,'worktree','add','-q','-b','w2',wt,'main');
 const second=recordOrigin(wt,{base:'main',issue:13,sessionId:'0123abcd-session',now:7000});
 assert.equal(originBoundary(wt,second),5000,'the same session\'s earlier worktree');
 assert.equal(originBoundary(f.repo,first),0);
 assert.equal(originBoundary(wt,{...second,sessionId:'ffff0000-other'}),0,'another session\'s worktrees do not bound it');
 assert.equal(recordOrigin(path.join(f.root,'wt2'),{sessionId:'bad id',now:1}),null);
});

test('the declared test runs once inside the call (risk-check runs none); a failure stops with the test name and the log',async t=>{
 // #2179 (design C): risk-check runs no test (only a docs-only change is light); review-run runs the declared test.
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const ok=await f.run(['--request-file',f.requestFile]);
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(f.testRuns(),1,'the declared test ran once');
 assert.match(f.launches()[0].input,/（\.agent-skill-chain\/light-path\.jsonのtestCommand）をASCがHEAD [0-9a-f]{40}で実行：成功/);
 // Code that names nothing (light under the earlier rule): review-run runs the declared test once; a failure stops.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);g.failTests(true);
 const failed=await g.run(['--request-file',g.requestFile]);
 assert.equal(failed.exitCode,2);assert.equal(g.launches().length,0,'no Reviewer while the test fails');
 assert.equal(g.testRuns(),1,'the declared test ran once');
 assert.match(failed.stdout,/test（.*project-test.*）が失敗した（exit 1）。Reviewerを起動していない。落ちたtest: ✖ add keeps strings \(1ms\)。直し、編集と同じBashの末尾で review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F '<commit messageのfile（worktreeの外）>' && review-run <worktree> を実行する（testが通ってからcommitする）。log: .+/);
 // A first review that ran: the re-check runs the declared test once, in host-session's gate, not in review-run.
 const h=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);
 await h.run(['--request-file',h.requestFile]);h.commit('src/api/route.mjs','export const route=2;\n','fix');
 h.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await h.run([]);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(h.testRuns(),2,'one run for the first review, one for the re-check');
});

test('without a declared test: --test-command runs (and runs again before each re-check), a failing one stops, none at all stops, --no-test says so',async t=>{
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 const missing=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile],g.deps);
 assert.equal(missing.exitCode,2);assert.equal(g.launches().length,0);
 assert.match(missing.stdout,/testCommandが無いので、--test-command '<testの命令>'を付ける（検証が無いprojectなら--no-test '<理由>'）。Reviewerを起動していない。/);
 const skipped=await g.run(['--request-file',g.requestFile,'--no-test','文書だけのproject']);
 assert.equal(skipped.exitCode,0,skipped.stdout);assert.match(g.launches()[0].input,/検証は未実行（親の理由: 文書だけのproject）/);
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);h.failTests(true);
 const failing=await h.run(['--request-file',h.requestFile]);
 assert.equal(failing.exitCode,2);assert.equal(h.launches().length,0);assert.equal(h.testRuns(),1);
 assert.match(failing.stdout,/test（.*project-test.*）が失敗した（exit 1）。Reviewerを起動していない。落ちたtest: ✖ add keeps strings \(1ms\)。/);
 h.failTests(false);
 const first=await h.run(['--request-file',h.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(h.testRuns(),2);
 h.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');h.failTests(true);
 const recheckFails=await runReviewRun([h.repo],h.deps);
 assert.equal(recheckFails.exitCode,2);assert.equal(h.launches().length,1,'the stored --test-command fails before the re-check: no launch');assert.equal(h.testRuns(),3);
 h.failTests(false);h.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runReviewRun([h.repo],h.deps);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(h.launches().length,2);assert.equal(h.testRuns(),4);
 assert.throws(()=>reviewRunArgs(['/w','--test-command','a','--no-test','b']),/not both/);
});

test('the CLI prints the short result and the help names review-run',t=>{
 const help=spawnSync(process.execPath,[CLI,'review-run','--help'],{encoding:'utf8'});
 assert.equal(help.status,0);assert.match(help.stdout,/review-run <worktree>/);
 const f=setup(t);
 // No request argument and no session to read (the test's own session id is not passed on): it stops, exit 2.
 // Inside Claude Code (CLAUDECODE=1) by the test's own setting, not by the environment the suite runs in (CI has none).
 const env={...process.env,CLAUDECODE:'1'};delete env.CLAUDE_CODE_SESSION_ID;
 const cli=spawnSync(process.execPath,[CLI,'review-run',f.repo,'--base','main'],{encoding:'utf8',env});
 assert.equal(cli.status,2,cli.stderr);assert.match(cli.stdout,/特定できない：元要求の原文を会話の記録から特定できない（CLAUDE_CODE_SESSION_ID が無い）/);
 const caps=JSON.parse(spawnSync(process.execPath,[CLI,'capabilities'],{encoding:'utf8'}).stdout);assert(caps.commands.includes('review-run'));
});

test('a re-check of code after the protected file is dropped: risk-check runs no test, the re-check runs the declared test, a failing one stops (#2179 review M1)',async t=>{
 // The first review is normal (a protected path); the fix drops that file, and HEAD's diff (code) is still normal by its
 // kind (#2179 re-check M3): risk-check runs no test, and the re-check verifies before its launch.
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 fs.rmSync(path.join(f.repo,'src'),{recursive:true});f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','drop the route, fix M1');
 const gate=riskCheck(f.repo,'main');
 assert.equal(gate.path,'normal');assert(gate.reasons.some(x=>/lib\/calc\.mjs: not a plain document/.test(x)),gate.reasons.join('; '));assert.equal(gate.testLog,undefined,'risk-check runs no test');
 f.failTests(true);
 const failing=await f.run([]);
 assert.notEqual(failing.exitCode,0,failing.stdout);assert.equal(f.launches().length,1,'a failing test stops the re-check');
 f.failTests(false);f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2,'the passing test does not stop the re-check');
 assert(!recheck.stdout.includes('通らない'));
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=0 low=0（再確認1）$/m);
});

test('CodeRabbit 2nd (review-run:871, 878): an earlier prompt stands in for an unreadable Issue only when it names that Issue, and then it is in the request',async t=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 // Another matter before the start (it does not name #42): not the Issue's request, so no Reviewer without the body.
 const other={session:()=>({sessionId:'s',entries:[e(OTHER,1000,'u0'),e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const f=setup(t);f.review(CLEAN);
 const stopped=await f.run([],{...other,...NO_GH});
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(f.launches().length,0);assert.match(stopped.stdout,/Issue #42 を指すだけで、その本文を読めない/);
 // A prompt before the start that names #42 and says what it needs: the review goes on, and that prompt reaches the
 // Reviewer also when the request comes from a file that holds the start alone.
 const req='#42 の要件：空欄はエラーにする。全角の数字も受け付ける。';
 const named={session:()=>({sessionId:'s',entries:[e(req,1000,'u0'),e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const g=setup(t);g.review(CLEAN);fs.writeFileSync(g.requestFile,'#42を実装して\n');
 const went=await g.run(['--request-file',g.requestFile],{...named,...NO_GH});
 assert.equal(went.exitCode,0,went.stdout);assert.match(went.stdout,/Issue #42 は読めなかった/);
 assert(g.launches()[0].input.includes(req),'the prompt that carries the request is in the request');
 const h=setup(t);h.review(CLEAN);
 const captured=await h.run([],{...named,...NO_GH});
 assert.equal(captured.exitCode,0,captured.stdout);assert(h.launches()[0].input.includes(req));
});
test('ambiguous prose requires an explicit origin Issue or a request file, without inferring repository identity',async t=>{
 for(const start of ['対象:https://github.com/acme/lib の #42','acme/lib の #42','src/form の #42']){
  const {f,calls}=fakeGh(t);f.review(CLEAN);
  const stopped=await f.run([],startOnly(start));
  assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(calls().length,0);
  assert.match(stopped.stdout,/github.com\/own\/proj Issue #42/);
  const originLine=stopped.stdout.split('\n').find(line=>line.includes('この候補が正しければ'));
  assert(originLine);
  const explicit=await runReviewRun(commandWords(originLine),{...f.deps,...startOnly(start)});
  assert.equal(explicit.exitCode,0,explicit.stdout);assert.equal(calls().length,1);
  assert.match(explicit.stdout,/--issueの取得先: github.com\/own\/proj Issue #42/);
 }
 const start='other/lib の #42';
 const {f,calls}=fakeGh(t);f.review(CLEAN);
 const stopped=await f.run([],startOnly(start));assert.equal(stopped.exitCode,2,stopped.stdout);
 const fileLine=stopped.stdout.split('\n').find(line=>line.includes('別repositoryの要求なら'));
 assert(fileLine?.includes("'<原文の絶対path>'"),fileLine);
 fs.writeFileSync(f.requestFile,start+'\n\n## Issue #42 の本文\n空欄を拒否する。');
 const supplied=await runReviewRun(commandWords(fileLine.replace("'<原文の絶対path>'",shellArg(f.requestFile))),{...f.deps,...startOnly(start)});
 assert.equal(supplied.exitCode,0,supplied.stdout);assert.equal(calls().length,0);
 assert(f.launches()[0].input.includes('空欄を拒否する。'));
});
test('issueRefs and mentionsIssue tell the repository a reference names',()=>{
 const own={host:'github.com',repo:'own/proj'};
 assert.deepEqual(reviewRunModule.issueRefs('acme/lib#42 と #43 と https://github.com/o/r/issues/44').map(r=>[r.number,r.repository]),[['42',{host:null,repo:'acme/lib'}],['43',null],['44',{host:'github.com',repo:'o/r'}]]);
 assert.equal(reviewRunModule.issueRefs('https://github.com:8443/own/proj/issues/42')[0].repository,false,'a URL with a port is no reference of this repository');
 for(const text of ['対象:https://github.com/acme/lib の #42','src/form の #42','acme/lib #42','git@github-work:acme/lib の #42'])assert.equal(reviewRunModule.repositoryAmbiguous(text),true,text);
 assert.equal(reviewRunModule.repositoryAmbiguous('#42 を実装して'),false);
 for(const ch of ['A','あ']){assertLinear(text=>reviewRunModule.issueRefs(text),n=>ch.repeat(n),`issueRefs ${ch}`);assertLinear(text=>reviewRunModule.issueReference(text),n=>`#42 ${ch.repeat(n)}`,`issueReference ${ch}`);}
 const ownRepo=()=>({host:'github.com',repo:'own/proj'});
 assert.equal(reviewRunModule.foreignIssue('src/form の #42','42',ownRepo),null,'a path is never inferred as a repository');
 assert.match(reviewRunModule.foreignIssue('acme/lib#42','42',ownRepo),/another repository/);
 assert.equal(reviewRunModule.issueRefs('https://a.example/?u=https://github.com/own/proj/issues/42')[0].repository,false,'a URL inside another URL is no reference of this repository');
 assert.equal(mentionsIssue('acme/lib#42 の件で、空欄をエラーにしてほしい。',42,own),false);
 assert.equal(mentionsIssue('https://github.com/acme/lib/issues/42 の件で',42,own),false);
 assert.equal(mentionsIssue('#42 の件で',42,own),true);
 assert.equal(mentionsIssue('Own/Proj#42 の件で',42,own),true);
 assert.equal(mentionsIssue('own/proj#42 の件で',42,null),false,'a repository that cannot be compared is not this one');
});

// The small-code tier: after one first review without High, the next step asks for no re-check where merge-check takes
// the commits (no deploy on merge: Medium and Low fixes; a deploy on merge: Low fixes of test files only).
// (CodeRabbit on da9bdff20) The small-code fix without its re-check is only printed where merge-check can tell the Medium
// (its asc-findings catalogue read): a Medium it cannot tell keeps the chain with the re-check.
test('small-code: a first review whose Medium merge-check cannot identify keeps the fix with its re-check',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('Checked the change.\n\n## ASC findings\n- M1 add ignores strings\nASC-REVIEW high=0 medium=1 low=0\n');
 const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,0,r.stdout);
 const last=r.stdout.split('\n').at(-1);
 assert.doesNotMatch(r.stdout,/段はsmall-code/,r.stdout);
 assert(last.endsWith(`commit -F '<commit messageのfile（worktreeの外）>' && node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}`),last);
 // The same review with its catalogue: the fix without the re-check (control).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert.match((await g.run(['--request-file',g.requestFile])).stdout.split('\n').at(-1),/段はsmall-code/);
});
// (CodeRabbit on da9bdff20) The fix without its re-check is built from the chain's parts (commitChain), never cut out of
// the chain's text: a worktree path with ` && ` in it stays quoted, and the command parses.
test('small-code: the fix without its re-check keeps the quoting of a worktree path that holds &&',{skip:process.platform==='win32'&&'bash -n is checked on POSIX'},()=>{
 const worktree='/tmp/a && b',cmd=reviewRunModule.reviewRunCommands({cli:'/pkg/bin/asc-v05.mjs',worktree,args:[worktree,'--host','claude']});
 const quick=cmd('quick');
 assert.equal(quick,`node /pkg/bin/asc-v05.mjs review-run '/tmp/a && b' --host claude --pre-commit && git -C '/tmp/a && b' add -A && git -C '/tmp/a && b' commit -F '<commit messageのfile（worktreeの外）>'`);
 assert.equal(cmd('fix'),`${quick} && node /pkg/bin/asc-v05.mjs review-run '/tmp/a && b' --host claude`,'fix is quick and its re-check');
 const parsed=spawnSync('bash',['-n','-c',quick],{encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
});
// #2778 (review 004 M1): after the small-code fix is committed, the Stop hook (smallCodeTaken over the newest run's
// records, as unreviewedHead reads them) asks for no re-check where merge-check takes the HEAD; elsewhere it stays. A
// review-run the Agent calls itself still re-checks (the Agent may raise the tier).
test('small-code: the Stop hook asks for no re-check of the committed fix after one first review, and an explicit review-run still re-checks',async t=>{
 const {reviewEvidence}=await import('../src/delegation-stop.mjs');
 const taken=f=>{const ev=reviewEvidence(reviewStateDir(f.repo)),newest=ev.at(-1)?.run;return reviewRunModule.smallCodeTaken(f.repo,{entries:ev.filter(e=>e.run===newest),head:git(f.repo,'rev-parse','HEAD'),base:'main'});};
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 assert.equal(taken(f),null,'the reviewed HEAD itself: nothing after the review');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix M1');
 assert(taken(f)?.reviewed,'the hook does not ask for a re-check');
 f.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const r=await f.run([]);assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,2,'an explicit review-run re-checks');
 // A merge of a branch not on the base after the review, the normal tier (smallCode:false) and a deploy on merge with a Medium keep the re-check.
 const m=setup(t);fs.writeFileSync(m.requestFile,'原文');m.review(INITIAL);await m.run(['--request-file',m.requestFile]);
 git(m.repo,'checkout','-q','-b','side','HEAD~1');m.commit('lib/side.mjs','export const s=1;\n','side');git(m.repo,'checkout','-q','feature');git(m.repo,'merge','-q','--no-edit','side');
 assert.equal(taken(m),null,'a merge of a branch not on the base after the review (a clean base merge: test_delegation_stop)');
 for(const light of [{smallCode:false},{deployOnMerge:true}]){
  const g=setup(t,{light});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);await g.run(['--request-file',g.requestFile]);
  g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix M1');
  assert.equal(taken(g),null,JSON.stringify(light));
  g.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
  const again=await g.run([]);assert.equal(again.exitCode,0,again.stdout);assert.equal(g.launches().length,2,`${JSON.stringify(light)}: the re-check is launched`);
 }
});
// (CodeRabbit nitpick on c8e7d918e) With a deploy on merge and a first review with no Medium (CLEAN), the commits after it
// are read one by one: test-only commits are taken; a code commit, and a code change undone later (a total diff of test
// files only), keep the re-check, as merge-check reads each commit.
test('small-code: with a deploy on merge and no Medium, the Stop hook takes test-only commits and not a code change, even one undone later',async t=>{
 const {reviewEvidence}=await import('../src/delegation-stop.mjs');
 const taken=f=>{const ev=reviewEvidence(reviewStateDir(f.repo)),newest=ev.at(-1)?.run;return reviewRunModule.smallCodeTaken(f.repo,{entries:ev.filter(e=>e.run===newest),head:git(f.repo,'rev-parse','HEAD'),base:'main'});};
 const fresh=async()=>{const g=setup(t,{light:{deployOnMerge:true}});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);return g;};
 const only=await fresh();only.commit('test/calc.test.mjs','import test from "node:test";\ntest("add",()=>{});\n','test');
 const ok=taken(only);assert(ok?.reviewed,'a test-only commit is taken');assert.equal(ok.deploy,true);
 const code=await fresh();code.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','code');
 assert.equal(taken(code),null,'a code commit keeps the re-check');
 const undone=await fresh(),before=fs.readFileSync(path.join(undone.repo,'lib/calc.mjs'),'utf8');
 undone.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','code');undone.commit('lib/calc.mjs',before,'undo');
 undone.commit('test/calc.test.mjs','import test from "node:test";\ntest("add",()=>{});\n','test');
 assert.equal(git(undone.repo,'diff','--name-only','HEAD~3','HEAD'),'test/calc.test.mjs','the total diff is test files only');
 assert.equal(taken(undone),null,'a code change undone later keeps the re-check');
});
// (CodeRabbit on deb917559) Base merges only after the review: merge-check reads them as checkReviewed does (at most
// MAX_BASE_MERGES merges), and a Medium with no fix commit is not taken there; the Stop hook takes no more.
test('small-code: base merges only after the review are taken as merge-check takes them (no open Medium, at most 20 merges)',async t=>{
 const {reviewEvidence}=await import('../src/delegation-stop.mjs');
 const taken=f=>{const ev=reviewEvidence(reviewStateDir(f.repo)),newest=ev.at(-1)?.run;return reviewRunModule.smallCodeTaken(f.repo,{entries:ev.filter(e=>e.run===newest),head:git(f.repo,'rev-parse','HEAD'),base:'main'});};
 let seq=0;const mergeBase=(f,n)=>{for(let k=0;k<n;k++){const i=seq++;git(f.repo,'checkout','-q','main');f.commit(`base/b${i}.txt`,`${i}\n`,`base ${i}`);git(f.repo,'checkout','-q','feature');git(f.repo,'merge','-q','--no-edit','main');}};
 const fresh=async review=>{const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(review);assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);return g;};
 const medium=await fresh(INITIAL);mergeBase(medium,1);
 assert.equal(taken(medium),null,'a Medium left open with base merges only keeps the re-check');
 const clean=await fresh(CLEAN);mergeBase(clean,1);
 assert(taken(clean)?.reviewed,'no Medium and one clean base merge: taken');
 mergeBase(clean,20);
 assert.equal(taken(clean),null,'21 base merges: past the merges merge-check walks');
});
// (CodeRabbit on 9a282cccf) With a Medium left, an empty commit (git commit --allow-empty) is no fix: the Stop hook keeps
// the re-check, as merge-check does; a commit that changes a file is taken.
test('small-code: with a Medium left, the Stop hook does not take an empty commit as the fix',async t=>{
 const {reviewEvidence}=await import('../src/delegation-stop.mjs');
 const taken=f=>{const ev=reviewEvidence(reviewStateDir(f.repo)),newest=ev.at(-1)?.run;return reviewRunModule.smallCodeTaken(f.repo,{entries:ev.filter(e=>e.run===newest),head:git(f.repo,'rev-parse','HEAD'),base:'main'});};
 const fresh=async review=>{const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(review);assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);return g;};
 const empty=await fresh(INITIAL);git(empty.repo,'commit','-q','--allow-empty','-m','empty');
 assert.equal(taken(empty),null,'an empty commit keeps the re-check');
 empty.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix M1');
 assert(taken(empty)?.reviewed,'a commit that changes a file is taken');
 const clean=await fresh(CLEAN);git(clean.repo,'commit','-q','--allow-empty','-m','empty');
 assert(taken(clean)?.reviewed,'no Medium: an empty commit is taken as before');
});
test('nextStep: the small-code tier asks for no re-check where merge-check takes the commits',()=>{
 const st=(verdict,kind='initial',round=0)=>({review:{kind,round,verdict:{high:0,medium:0,low:0,question:0,...verdict}}});
 const small=()=>({deploy:false}),deploy=()=>({deploy:true});
 const medium=reviewRunModule.nextStep(st({medium:1}),[],null,0,small);
 assert.match(medium,/段はsmall-code/);assert.match(medium,/再確認（commitの後のreview-run）はしない/);assert.match(medium,/下の行の --review-status（分割レビューでは各partのstatus\.json）をそのまま渡す/);assert.doesNotMatch(medium,/初回のstatus\.jsonだけ|git -C/,'(CodeRabbit on da9bdff20) the line names the printed --review-status and the last line\'s command, no chain of its own');
 // With a deploy on merge, a High, a question, or after a re-check, the guidance is that of before.
 const before=s=>reviewRunModule.nextStep(s);
 assert.match(before(st({medium:1})),/High・Mediumと同じ種類の箇所も確認して直し、同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し（認可の過剰な許可の指摘は重要度の表記によらず直す）（列挙で入力を読み分ける判定の抜けは、反例を列挙に足さず、認識しない形を要求の安全側へ倒す等、その種類の入力全体を扱う形で直す）（到達の根拠がない同種の箇所は認可・security・データ消失・信頼境界を除き1回だけ確かめ、届かなければ理由を記録する）、編集と同じBashの末尾で（Edit等で編集したなら次の1回のBashで）最後の行の命令を実行する（test→git commit→再確認の順に走り、testが落ちればcommitしない/);
 assert.equal(reviewRunModule.nextStep(st({medium:1}),[],null,0,deploy),before(st({medium:1})));
 assert.equal(reviewRunModule.nextStep(st({high:1}),[],null,0,small),before(st({high:1})));
 assert.equal(reviewRunModule.nextStep(st({medium:1,question:1}),[],null,0,small),before(st({medium:1,question:1})));
 assert.equal(reviewRunModule.nextStep(st({medium:1},'remediation',1),[],null,0,small),before(st({medium:1},'remediation',1)));
 assert.equal(reviewRunModule.nextStep(st({medium:1}),[],null,0,()=>null),before(st({medium:1})));
 const low=reviewRunModule.nextStep(st({low:1}),[],null,0,small);assert.match(low,/直した場合も再確認は要らない/);
 const lowDeploy=reviewRunModule.nextStep(st({low:1}),[],null,0,deploy);assert.match(lowDeploy,/試験のfileだけを直した場合は再確認は要らない/);assert.match(lowDeploy,/再確認は必須/);
});
