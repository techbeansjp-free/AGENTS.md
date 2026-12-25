// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {runToKillPoint} from './helpers/load-bounds.mjs';
import {waitSource} from './helpers/peer-file.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {shellArg} from '../src/guidance-section.mjs';
import {remediationNote} from '../src/host-session.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {loadReviewStatus,verifyEvidenceChain,designEscalationOf,previousReviews,DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import * as reviewRunModule from '../src/review-run.mjs';
import {openChain,runReviewRun,reviewStateDir,reviewRuns,findingLines,countLines} from '../src/review-run.mjs';
import {git,setup,catalogue,INITIAL,CLEAN,stdoutFindings,reviewStatusLists,commandWords,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup} from './helpers/review-run-fixtures.mjs';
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
 assert.match(next,/High・Mediumと同じ種類の箇所も確認して直し、同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し（認可の過剰な許可の指摘は重要度の表記によらず直す）（列挙で入力を読み分ける判定の抜けは、反例を列挙に足さず、認識しない形を要求の安全側へ倒す等、その種類の入力全体を扱う形で直す）（到達の根拠がない同種の箇所は認可・security・データ消失・信頼境界を除き1回だけ確かめ、届かなければ理由を記録する）、編集と同じBashの末尾で（Edit等で編集したなら次の1回のBashで）最後の行の命令を実行する（test→git commit→再確認の順に走り、testが落ちればcommitしない/);
 assert.equal(result.stdout.split('\n').at(-1),`ASC review-run: 未解決: M1。完了ではない。次の1つ: node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)} --pre-commit && git -C ${shellArg(f.repo)} add -A && git -C ${shellArg(f.repo)} commit -F '<commit messageのfile（worktreeの外）>' && node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}`,'the last line: what is open, not done, and the one command (the commit is the Host\'s git -C commit)');
 assert.match(result.stdout,/指摘が成立しないと判断したものは.*--uncertain '<id>: 成立しない。根拠: <test名と結果>'/,'the way to dispute a finding');
 assert(!result.stdout.includes('--previous-review'),'the parent never writes --previous-review');
 assert.match(result.stdout,/^ASC host-session: completed .*status=(?:"(?:[^"\\]|\\.)*?|\S+)\/001\/review\/status\.json"?$/m,'the summary line with status= (bench reads it)');
 assert(reviewStatusLists(result.stdout).some(w=>w[0]?.endsWith('/001/review/status.json')),result.stdout);
 assert.equal(result.stderr,'','the submission rules wait for the end of the chain');
});

test('HEAD unchanged: no launch, the last result again; a fix commit makes the next call a re-check of the previous output; the limit stops',async t=>{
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
 // (astra A-M2) the request of the re-check is the first request unchanged, plus the verification of the fixed HEAD.
 {const first=fs.readFileSync(path.join(stateDir,'001','request.md'),'utf8'),second=fs.readFileSync(status.promptFile,'utf8');assert(second.startsWith(first));assert.match(second.slice(first.length),/### 是正の後の検証（ASCがこの呼出しの中で実行した結果）\n- .*をASCがHEAD [0-9a-f]{40}で実行：成功/);}
 assert.match(f.launches()[1].args[f.launches()[1].args.indexOf('-n')+1],/^自動: repo 再確認1$/);
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=1 low=0（再確認1\/2）$/m);
 assert.deepEqual(stdoutFindings(recheck.stdout),['- 前回の指摘でresolved: 1件','- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")']);
 assert.match(recheck.stdout,/次: 残ったHigh・Mediumを記録で残さず.*最後の再確認になる/);
 assert(reviewStatusLists(recheck.stdout).some(w=>w[0]?.endsWith('/001/review/status.json')&&w[1]?.endsWith('/002/review/status.json')),'the chain in order for merge-check');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix M1 again');
 const second=await f.run([]);assert.equal(f.launches().length,3);assert.equal(second.exitCode,0);
 assert.match(second.stdout,/次: 2回目の再確認でもHigh・Mediumが残った。是正をやめ、残った指摘を判断者へ報告する/);
 assert(!second.stdout.split('\n').find(l=>l.startsWith('次: ')).includes('review-run'),'no command to run again');
 assert.equal(second.stdout.split('\n').at(-1),'ASC review-run: 未解決: M1。完了ではない。次の1つ: 残った指摘を判断者へ報告する（再確認はもう起動しない）');
 assert(!second.stdout.includes('成立しない'),'no dispute path after the last re-check');
 // #2179 review L2: with a Medium open at the limit nothing reads as "submit": no submission rules, also when HEAD is unchanged.
 assert.equal(second.stderr,'','no submission rules while a Medium is open at the limit');
 const repeat=await f.run([]);assert.equal(f.launches().length,3);assert.match(repeat.stdout,/前回レビュー済み/);
 assert.equal(repeat.stderr,'','the same HEAD again: still no submission rules');
 f.commit('lib/calc.mjs','export const add=(a,b)=>0;\n','one more');
 const capped=await f.run([]);
 assert.equal(f.launches().length,3,'host-session refuses a third re-check: nothing launched');assert.equal(capped.exitCode,1);
 assert.match(capped.stdout,/Reviewerを起動していない（host-sessionが起動前に止めた）: 2 re-checks have been run/);
 assert.match(capped.stdout,/次: 2回の再確認を終えてもHigh・Mediumが残っている。残った指摘を判断者へ報告する/);
 assert.equal(fs.existsSync(path.join(stateDir,'004')),false,'a run stopped before the launch leaves no run directory');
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
 for(const result of [second,replay]){assert.match(result.stdout,/各1回だけ到達を確かめる/);assert.match(result.stdout,/asc-question <id> 未確認 探した場所/);assert.match(result.stdout,/毎回の報告の先頭/);assert.match(result.stdout,/質問 r0-Q1: 処置または再確認が必要/);assert(result.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.doesNotMatch(result.stdout,/次: 指摘なし|これ以上の検証・再実行は不要/);assert(!result.stderr.includes('merge-check'));}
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
 const limit=await f.run(['--in-scope-question','r0-Q2']);assert.notEqual(limit.exitCode,0);assert.match(limit.stdout,/再確認の上限に達したため、対象内となった質問/);assert.equal(f.launches().length,before+1);
 // #2411: without a question, the commit after the closed last re-check gets a re-check of its diff alone, not a refusal.
 f.review('ok\nASC-REVIEW high=0 medium=0 low=0\n');const later=await f.run([]);assert.equal(later.exitCode,0,later.stdout);assert.doesNotMatch(later.stdout,/そのcommitを取り除く/);assert.equal(f.launches().length,before+2);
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
 assert.equal(f.testRuns(),beforeTests);assert.equal(f.launches().length,beforeLaunch);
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

test('question guidance combines safe Low fixes only with needed remediation and retains the completion limit',()=>{
 const status=round=>({review:{kind:round?'remediation':'initial',round,verdict:{high:0,medium:0,low:1,question:1}}});
 for(const round of [0,1]){
  const note=reviewRunModule.nextStep(status(round));
  assert.match(note,/質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し/);
  assert.match(note,/既に是正済みなら同じHEADのまま/);
  assert.match(note,round?/認可の過剰な許可の指摘は判断者へ報告する/:/認可の過剰な許可の指摘は重要度の表記によらず直す/);
 }
 const final=reviewRunModule.nextStep(status(2));
 assert.match(final,/再確認の上限に達したため/);assert.doesNotMatch(final,/Lowもまとめて直し/);
 const confirmed=reviewRunModule.nextStep(status(1),[{askedBy:[{clean:true}]}]);
 assert.match(confirmed,/全質問に対象内の再確認記録がある/);assert.doesNotMatch(confirmed,/Lowもまとめて直し/);
 // #2428: a carried record whose only question line is 0 件。 is no question; a real carried one still is.
 const carrying=records=>({review:{kind:'initial',round:0,verdict:{high:0,medium:0,low:0,question:0},carriedQuestions:records}});
 const zero={source:'b'.repeat(64),count:1,result:'## ASC questions\n0 件。\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:null};
 const real={source:'c'.repeat(64),count:1,result:'## ASC questions\nDoes another caller reach this?\nASC-REVIEW high=0 medium=0 low=0 question=0\n',raisedAt:null};
 assert.equal(reviewRunModule.nextStep(carrying([zero])),reviewRunModule.nextStep(carrying([])));
 assert.match(reviewRunModule.nextStep(carrying([zero,real])),/証跡鎖の質問を確認し/);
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
 const limited=await f.run(['--in-scope-question','r0-Q1']);assert.notEqual(limited.exitCode,0,limited.stdout);assert.match(limited.stdout,/再確認の上限に達したため/);assert.equal(f.launches().length,before+2);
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
