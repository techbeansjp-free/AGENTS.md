// #2179 (C1, C5): review-run runs risk-check, the request, host-session and the short result in one call.
import {tempDir} from './helpers/temp-dir.mjs';
import {assertLinear} from './helpers/linear-time.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {setTimeout} from 'node:timers';
import {shellArg} from '../src/guidance-section.mjs';
import {fileURLToPath} from 'node:url';
import {runHostSession} from '../src/host-session.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256,designEscalationOf,previousReviews,DESIGN_ESCALATION_HEADING} from '../src/review-evidence.mjs';
import {ghIssue} from '../src/review-run.mjs';
import * as reviewRunModule from '../src/review-run.mjs';
import {openChain,additionalBranchFindings,runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,findingLines,sessionTexts,sessionEntries,sessionRequest,originalCheck,countLines,recordOrigin,readOrigin,originBoundary,testEvidence,noopTest,testCommandStop,maskedFailure,issueReference,mentionsIssue,chainStatusFiles,runVerification,commitBranchStop,UNSURE_HEADING,LIGHT_FILE,FAILED_FILE} from '../src/review-run.mjs';
import {nextCommand} from '../src/worktree-execution.mjs';
import {toolDecision} from '../src/edit-context.mjs';

test('the counts of a node:test run name the tests, passes and failures (also when none ran)',()=>{
 const tail=['✔ add (1ms)','ℹ tests 12','ℹ suites 0','ℹ pass 12','ℹ fail 0','ℹ cancelled 0','ℹ skipped 0','ℹ todo 0','ℹ duration_ms 81.2'].join('\n');
 assert.deepEqual(countLines(tail),['ℹ tests 12','ℹ pass 12','ℹ fail 0']);
 assert.deepEqual(countLines(tail.replaceAll('12','0')),['ℹ tests 0','ℹ pass 0','ℹ fail 0'],'a run without tests shows tests 0');
});

const CLI=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const HELP=['-n, --name <name>','--no-session-persistence','--tools <tools>','--permission-mode <mode>','--strict-mcp-config','--settings <file-or-json>','--session-id <uuid>','--append-system-prompt <prompt>','--restricted'].map(l=>'  '+l).join('\n');
const git=(cwd,...args)=>{const r=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};

/** A repository with a base `main` and a feature commit, a fake Claude Code whose answer is `review.txt`, and the deps. */
function setup(t,{file='lib/calc.mjs',text='export const add=(a,b)=>a+b;\n',testCommand}={}){
 const root=tempDir('asc-review-run-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 git(repo,'init','-q','-b','main');git(repo,'config','user.email','t@example.com');git(repo,'config','user.name','t');git(repo,'config','commit.gpgsign','false');
 fs.writeFileSync(path.join(repo,'README.md'),'# r\n');
 // A test outside the repository that counts its runs and fails while `fail` exists (the project's declared test).
 const counter=path.join(root,'test-runs'),testScript=path.join(root,'project-test.mjs');
 fs.writeFileSync(testScript,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');const fail=fs.existsSync(${JSON.stringify(path.join(root,'fail'))});console.log(fail?'✖ add keeps strings (1ms)':'✔ add keeps strings (1ms)');console.log('ℹ tests 1');console.log('ℹ pass '+(fail?0:1));console.log('ℹ fail '+(fail?1:0));process.exit(fail?1:0);\n`);
 if(testCommand){fs.mkdirSync(path.join(repo,'.agent-skill-chain'));fs.writeFileSync(path.join(repo,'.agent-skill-chain','light-path.json'),JSON.stringify({testCommand:[process.execPath,testScript]}));}
 git(repo,'add','.');git(repo,'commit','-qm','base');
 git(repo,'checkout','-qb','feature');
 const commit=(f,content,message='change')=>{fs.mkdirSync(path.dirname(path.join(repo,f)),{recursive:true});fs.writeFileSync(path.join(repo,f),content);git(repo,'add','.');git(repo,'commit','-qm',message);return git(repo,'rev-parse','HEAD');};
 commit(file,text);
 const calls=path.join(root,'calls.jsonl'),review=path.join(root,'review.txt'),executable=path.join(root,'claude');
 writeNodeExecutable(executable,`import fs from 'node:fs';
const args=process.argv.slice(2);
if(args.includes('--help')){console.log(${JSON.stringify(HELP)});process.exit(0);}
if(args[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
const value=k=>args[args.indexOf(k)+1];
let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
 if(args.includes('--resume')){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}));process.exit(0);}
 fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({args,input})+'\\n');
 console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:false,result:fs.readFileSync(${JSON.stringify(review)},'utf8'),subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',modelUsage:{}}));
});`,0o700);
 const launches=()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\n').map(l=>JSON.parse(l)):[];
 const requestFile=path.join(root,'request.txt');
 // The session record is replaced: these tests run inside Claude Code sessions whose own record must not be read.
 const deps={host:'claude',runHostSession:options=>runHostSession({...options,executable}),cli:'/pkg/bin/asc-v05.mjs',ghIssue:()=>{throw Error('gh is not expected here');},sessionTexts:()=>({texts:null,reason:'test'})};
 // Without a declared testCommand a first review needs --test-command (or --no-test); the shared test is given here.
 const given=`${JSON.stringify(process.execPath)} ${JSON.stringify(testScript)}`;
 const run=(args,extra={})=>runReviewRun([repo,'--base','main',...args,...(testCommand||args.some(a=>a==='--test-command'||a==='--no-test')?[]:['--test-command',given])],{...deps,...extra});
 const testRuns=()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0,failTests=on=>on?fs.writeFileSync(path.join(root,'fail'),''):fs.rmSync(path.join(root,'fail'),{force:true});
 return {root,repo,commit,review:text=>fs.writeFileSync(review,text),launches,requestFile,deps,run,testRuns,failTests,given};
}
const catalogue=items=>'```asc-findings\n'+JSON.stringify(items)+'\n```';
const INITIAL=['Checked the calculation path. SENTINEL-REVIEWER-PROSE explains what was confirmed.','','## ASC findings','- M1 add ignores strings','- L1 naming',catalogue([
 {id:'M1',severity:'Medium',basis:'requirement',where:'lib/calc.mjs:1',counterexample:"add('1',2) -> 3",expressible:'test',sameKind:[{where:'lib/calc.mjs:1',counterexample:"add(1,'2') -> 3"}]},
 {id:'L1',severity:'Low',basis:'reviewer-judgment',where:'lib/calc.mjs:1',counterexample:'name add -> sum',expressible:'ai-only',sameKind:[]}]),'ASC-REVIEW high=0 medium=1 low=1',''].join('\n');
const CLEAN='## ASC findings\nNone.\nASC-REVIEW high=0 medium=0 low=0\n';
const stdoutFindings=out=>out.split('\n').filter(l=>l.startsWith('- '));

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
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(path.join(stateOf(f),'001','review','part-01','status.json'))},deadline=Date.now()+15000;while(true){try{if(JSON.parse(fs.readFileSync(first,'utf8')).failure?.cause==='review-question-evidence')break;}catch{}if(Date.now()>deadline)throw Error('first split part was not saved');await new Promise(resolve=>setTimeout(resolve,30));}}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const mkdir=fs.mkdirSync;fs.mkdirSync=function(file,...args){if(typeof file==='string'&&file.endsWith(path.sep+'part-05'))process.kill(process.pid,'SIGKILL');return mkdir.call(fs,file,...args);};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 const killed=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:30000});assert.equal(killed.signal,'SIGKILL',killed.stderr);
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
 const second=await f.run([]);assert.equal(second.exitCode,0,second.stdout);
 const before=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert.equal(f.launches().length,before);
 for(const result of [second,replay]){assert.match(result.stdout,/各1回だけ到達を確かめる/);assert.match(result.stdout,/asc-question <id> 未確認 探した場所/);assert.match(result.stdout,/毎回の報告の先頭/);assert.match(result.stdout,/質問 r0-Q1: 処置または再確認が必要/);assert(result.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.doesNotMatch(result.stdout,/次: 指摘なし|これ以上の検証・再実行は不要/);assert(!result.stderr.includes('merge-check'));}
});
test('#2301 M1: a failed prelaunch test preserves a second reached question and the exact retry command',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 First reach\nQ2 Second reach\nASC-REVIEW high=0 medium=0 low=0 question=2\n');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('src/api/route.mjs','export const route=2;\n');f.review('## ASC findings\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');assert.equal((await f.run(['--in-scope-question','r0-Q1'])).exitCode,0);
 f.commit('src/api/route.mjs','export const route=3;\n');const head=git(f.repo,'rev-parse','HEAD'),before=f.launches().length;f.failTests(true);
 const stopped=await f.run(['--in-scope-question','r0-Q2']);assert.notEqual(stopped.exitCode,0,stopped.stdout);assert.equal(f.launches().length,before);assert.doesNotMatch(stopped.stdout,/そのcommitを取り除く/);
 const retry=stopped.stdout.split('\n').find(line=>/: node \S+ review-run /.test(line));assert(retry,stopped.stdout);assert(commandWords(retry).includes('r0-Q2'));
 f.failTests(false);f.review('## ASC findings\n- r0-Q2: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n');const good=await runReviewRun(commandWords(retry),f.deps);assert.equal(good.exitCode,0,good.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.launches().length,before+1);assert.match(good.stdout,/質問 r0-Q2: 対象内の再確認済み/);
 f.commit('src/api/route.mjs','export const route=4;\n');const closed=await f.run([]);assert.notEqual(closed.exitCode,0);assert.match(closed.stdout,/そのcommitを取り除く/);
 const limit=await f.run(['--in-scope-question','r0-Q2']);assert.notEqual(limit.exitCode,0);assert.match(limit.stdout,/再確認の上限に達したため、対象内となった質問/);assert.equal(f.launches().length,before+1);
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
 const status=round=>({review:{round,verdict:{high:0,medium:0,low:1,question:1}}});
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
test('#2301 M11: an automatic split predecessor with an unanswered reached question safely retries all exact links',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const prior=loadReviewStatus([path.join(stateOf(f),'001','review')]);assert(prior.length>1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(CLEAN);
 const args=['--in-scope-question','r0.1-Q1'],head=git(f.repo,'rev-parse','HEAD'),bad=await f.run(args);assert.equal(bad.exitCode,2,bad.stdout);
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
 assert.match(result.stdout,/^ASC risk-check: path=light head=[0-9a-f]{9} /);assert.equal(result.stdout.split('\n').length,1);
 assert.match(result.stderr,/許可されたDraft PR提出とCI確認を行い/);
 // The light verdict of this HEAD is kept in the Git directory: the Stop hook reads it (src/delegation-stop.mjs, astra H2).
 const light=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),LIGHT_FILE),'utf8'));
 assert.deepEqual([light.head,light.base],[git(f.repo,'rev-parse','HEAD'),'main']);
});

test('authorization: the rules are printed and nothing is launched until --authorization-read; the chain keeps it',async t=>{
 const f=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});
 fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
 assert.ok(riskCheck(f.repo,'main').authorization,'the fixture changes an authorization line');
 const stopped=await f.run(['--request-file',f.requestFile]);
 assert.equal(stopped.exitCode,2);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/This change touches authorization/);assert.match(stopped.stdout,/Reviewerを起動していない。.*--authorization-read/);
 // The command the stop prints, word for word (it repeats this call's arguments, so the request and the test are kept).
 const launched=await runReviewRun(commandWords(stopped.stdout.split('\n').at(-1)),f.deps);
 assert.equal(launched.exitCode,0,launched.stdout);assert.equal(f.launches().length,1);
 f.commit('lib/edit.mjs','export const canEdit=(user,doc)=>Boolean(user?.id)&&doc?.ownerId===user.id;\n','fix');
 f.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run([]);
 assert.equal(f.launches().length,2,'the re-check of a chain whose rules were read does not stop again');assert.equal(recheck.exitCode,0,recheck.stdout);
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

// #2179 (x2179all, N=5): every parent added --issue, gh was not there, and the stop told it to write a file by hand, which
// then failed the check against the record (2 lost turns, about 65k tokens). The request was in the record all along.
const NO_GH={ghIssue:(cwd,n)=>{throw Error(`gh issue view ${n} failed (spawnSync gh ENOENT)`);}};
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
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,2);assert.match(again.stdout,/（再確認1\/2）$/m);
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

/** (CodeRabbit 3rd on 970122229) The words after --review-status on each line that has it, read as a shell reads the
 * single quotes shellArg writes (an apostrophe in a path is '\\''). */
const reviewStatusLists=text=>text.split('\n').filter(line=>line.includes('--review-status ')).map(line=>{
 const words=[...line.matchAll(/'((?:[^']|'\\'')*)'|(\S+)/g)].map(m=>m[1]!==undefined?m[1].replaceAll("'\\''","'"):m[2]);
 return words.slice(words.indexOf('--review-status')+1);
});
/** The words of a printed command after `review-run` (single quotes as shellArg writes them). */
const shellWords=text=>{const words=[];let rest=text;while((rest=rest.trimStart())){const m=/^'((?:[^']|'\\'')*)'|^(\S+)/.exec(rest);words.push(m[1]!==undefined?m[1].replaceAll("'\\''","'"):m[2]);rest=rest.slice(m[0].length);}return words;};
/** (CodeRabbit on 3fc827db8) The parts of a printed chain: split at ` && ` outside single quotes (a quoted path may hold
 * one; shellArg writes an apostrophe as '\\''). */
const splitChain=text=>{const parts=[];let cur='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];
 if(!quoted&&c==='\\'){cur+=c+(text[i+1]??'');i++;continue;}
 if(c==="'"){quoted=!quoted;cur+=c;continue;}
 if(!quoted&&text.startsWith(' && ',i)){parts.push(cur);cur='';i+=3;continue;}
 cur+=c;}parts.push(cur);return parts;};
/** #2179 (x2179i): the chain of commitChain as printed (from its first `node`, or the `cd` of another Host's form), its parts in order. */
const chainOf=line=>{const at=Math.max(line.lastIndexOf(': cd '),line.indexOf(': node '));assert(at>=0,line);return splitChain(line.slice(at+2));};
/**
 * Runs a printed chain as a shell would (each part only after the one before exited 0): review-run with the shell's
 * directory (deps.cwd), and git (the message file placeholder filled with a file outside the worktree holding `msg`).
 * Returns {exitCode, stdout, parts run}.
 */
// #2326: the chain names the worktree in each git (`git -C <wt>`), so it runs from any directory: by default one that is
// in no Git repository (a git add or commit without -C fails there instead of committing another checkout).
const MESSAGE_PLACEHOLDER='<commit messageのfile（worktreeの外）>';
async function runChain(line,deps,{msg='fix: as printed',cwd=null}={}){
 const out=[],ran=[];
 const away=tempDir('asc-chain-cwd-'),message=path.join(away,'msg.txt');fs.writeFileSync(message,`${msg}\n`);
 cwd??=away;
 try{
  for(const part of chainOf(line)){
   const words=shellWords(part);ran.push(words[0]==='node'?`review-run${words.includes('--pre-commit')?' --pre-commit':''}`:words[0]==='cd'?'cd':words[0]==='git'&&words[1]==='-C'?`git ${words[3]}`:words.slice(0,2).join(' '));
   if(words[0]==='cd'){cwd=words[1];continue;}
   if(words[0]==='git'){const r=spawnSync('git',words.slice(1).map(w=>w===MESSAGE_PLACEHOLDER?message:w==='<msg>'?msg:w),{cwd,encoding:'utf8'});out.push(`${r.stdout}${r.stderr}`.trim());if(r.status!==0)return {exitCode:r.status,stdout:out.join('\n'),ran};continue;}
   assert.equal(words[0],'node',part);
   const r=await runReviewRun(words.slice(words.indexOf('review-run')+1),{...deps,cwd});out.push(r.stdout);
   if(r.exitCode!==0)return {exitCode:r.exitCode,stdout:out.join('\n'),ran};
  }
  return {exitCode:0,stdout:out.join('\n'),ran};
 }finally{fs.rmSync(away,{recursive:true,force:true});}
}
function commandWords(line){
 const at=Math.max(line.lastIndexOf(' && node '),line.lastIndexOf(': node '));assert(at>=0,line);
 const words=[];let rest=line.slice(line.indexOf('node ',at));
 while((rest=rest.trimStart())){const m=/^'((?:[^']|'\\'')*)'|^(\S+)/.exec(rest);words.push(m[1]!==undefined?m[1].replaceAll("'\\''","'"):m[2]);rest=rest.slice(m[0].length);}
 return words.slice(words.indexOf('review-run')+1);
}
test('every command the output prints is one review-run accepts, word for word; the dispute form re-checks with the parent\'s basis',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 const lines=first.stdout.split('\n'),last=lines.at(-1),dispute=lines.find(l=>l.includes('成立しない'));
 for(const line of [last,dispute]){for(const part of chainOf(line).filter(x=>x.startsWith('node '))){const words=commandWords(`: ${part}`);assert.equal(words[0],f.repo);assert.doesNotThrow(()=>reviewRunArgs(words),line);}}
 const g=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});fs.writeFileSync(g.requestFile,'原文');
 const authz=await g.run(['--request-file',g.requestFile]);
 assert.deepEqual(commandWords(authz.stdout.split('\n').at(-1)).slice(1),['--base','main','--request-file',g.requestFile,'--test-command',g.given,'--authorization-read'],'the stop repeats the call as given');
 // The dispute, as printed: a test that shows the basis, then the printed chain (test, the Host's commit, the re-check).
 fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// add keeps numbers\n');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runChain(dispute,f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const input=f.launches()[1].input;
 assert.match(input,/再確認1の前の親の記載/);assert.match(input,/<id>: 成立しない。根拠: <test名と結果>/);assert.match(input,/ASC re-check after remediation/);
 assert(input.includes('原文'),'the first request is kept in the re-check request');
});

// --- #2179 (astra H7, H6): the request is taken from the session's record, from the prompt that started the work ---
// A synthetic record: an unrelated long prompt, this work's short prompt, worktree-create (the origin), then an addition.
const OTHER='別の件の長い依頼。帳票の出力をCSVからPDFへ変える。余白は上下20mmにし、頁番号を右下に入れ、表の見出しは頁ごとに繰り返す。印刷のpreviewも直す。';
const START='足し算で文字列の数も足せるようにする。',ADDED='空文字列はエラーにしてください。';
function recorded(t,{sid='0123abcd-session',extra=[]}={}){
 const config=tempDir('asc-review-run-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,sid,'subagents'),{recursive:true});
 const at=ms=>new Date(ms).toISOString();
 const records=[{type:'user',uuid:'u1',timestamp:at(1000),origin:{kind:'human'},message:{content:OTHER}},
  {type:'user',uuid:'u2',timestamp:at(2000),origin:{kind:'human'},message:{content:[{type:'text',text:'<ide_opened_file>x</ide_opened_file>'},{type:'text',text:START}]}},
  {type:'user',uuid:'r1',timestamp:at(2600),message:{content:[{type:'tool_result',content:'tool output that is long enough to count'}]},toolUseResult:{}},
  {type:'user',uuid:'m1',timestamp:at(2700),isMeta:true,message:{content:'meta text that is long enough to count'}},
  {type:'user',uuid:'n1',timestamp:at(2800),origin:{kind:'task-notification'},message:{content:'a notification that is long enough to count'}},
  {type:'user',uuid:'c1',timestamp:at(2900),isCompactSummary:true,isVisibleInTranscriptOnly:true,message:{content:'Summary: 文字列も足せるようにする。'}},
  {type:'user',uuid:'u3',timestamp:at(3000),origin:{kind:'human'},message:{content:ADDED}},...extra];
 fs.writeFileSync(path.join(project,`${sid}.jsonl`),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 fs.writeFileSync(path.join(project,sid,'subagents','agent-a1.jsonl'),JSON.stringify({type:'user',isSidechain:true,timestamp:at(2100),message:{content:'サブエージェントへの依頼の本文。親が書いた要約なので原文ではない。'}})+'\n');
 const session=()=>sessionEntries({sessionId:sid,configDirectory:config});
 return {sid,config,session,origin:{schema:'asc-review-origin/v1',sessionId:sid,createdAt:2500,base:'main',issue:null}};
}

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
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=0 low=0（再確認1\/2）$/m);
});

test('every command the output prints, on every route, runs as printed: the table covers each kind the source prints (#2179 review M2, L1)',async t=>{
 const source=fs.readFileSync(fileURLToPath(new URL('../src/review-run.mjs',import.meta.url)),'utf8');
 const kinds=new Set([...source.matchAll(/\bcmd\('([a-z]+)'\)/g)].map(m=>m[1]));
 assert.equal([...source.matchAll(/review-run \$\{/g)].length,4,'a printed review-run command is made only in reviewRunCommands, and printed only through cmd(kind)');
 // The sites that print a command, counted in the source: cmd('…') 5 times (retryLine's retry, the line without a verdict,
 // dispute, next, authorization) and retryLine(cmd) 4 times (the stops before the run directory, before the launch, after
 // status.json was started, a failed launch). Each site has a route below; a new site fails here until it gets one.
 // #2179 (astra H5): two more in the refusal of --restart with a High or Medium open (next: the re-check to run instead;
 // retry: the approved form). Their route is the H5 test below, which runs the approved form's arguments.
 // #2179: five more in the stops for the request (an Issue that cannot be read beside an unchecked file: bare; an Issue
 // that is the only request: file and retry; no request at all: issue and file). Their commands hold a placeholder where
 // the parent names the request (<N>, <原文の絶対path>); the rows below fill it in and run the rest as printed.
 // #2179 (astra pre-review of the integration): five more sites, each run as printed by its own test below: restart (a
 // record that cannot be trusted), unbased (a --base that starts later), host (outside Claude Code), next (a chain that
 // began unverified), and retry and file for a start that only points at an Issue. The approved form of --restart is gone.
 // #2179 (independent review M1): one more, next in the refusal of --restart behind a broken record; its route is the
 // test of that finding, which restores the record and runs the printed command.
 // #2179 (CodeRabbit 2nd on #2313): one more retry, a start that only points at an Issue, given as the file: the body is
 // appended to that file (pointedFile below; the test of review-run:875 checks the same line).
 // #2179 (CodeRabbit 3rd on #2313): one more bare, a start that points at one Issue beside --issue of another (issueOther).
 // #2179 (astra・Fable on 970122229, M1) added one restart for parts of a split review behind a commit; it went with the
 // parts outside the run (host-session splits a review in its own output directory, which review-run continues).
 // #2179 (x2179h): the next command after an edit is fix (next with --commit) at the last line and in the refusal of
 // --restart, dispute carries --commit, and the stop for uncommitted changes prints commit (this call with --commit).
 // #2179 (x2179i): three more: the chain with --authorization-read in the stop for authorization rules (authorized), the
 // chain of a --pre-commit call stopped with --restart (commit), and the plain call when --pre-commit finds nothing to
 // commit (retry, run as printed by the --pre-commit test below).
 // (split review part-03 M1) one more restart: a record that cannot be trusted, moved out after checking it (A-H2 below
 // runs it as printed: refused while the record is there, run once it is moved out).
 // Two more for the Issue's repository: file in the stop for a start that names another repository's Issue beside --issue,
 // and retry in the stop on the repository of a start that only points at an Issue (both run as printed by their tests
 // at the end of this file).
 // #2349: the two explicit choices from an ambiguous start run as printed in its regression test.
 assert.equal([...source.matchAll(/\bcmd\('/g)].length,29,'the cmd(kind) sites');
 // #2179 (CodeRabbit on #2313): one more retryLine, a HEAD that moved after the verification (headMoved below).
 // #2179 (CodeRabbit 3rd on #2313): one more retryLine, a file made after the test, before the launch (dirtyAtLaunch).
 // Invalid question counts and a failed launch now share the final failure retryLine site. The single/split
 // question retry tests and the failed-launch rows below each execute their printed command.
 // M11: the retry snapshot's HEAD/branch race is covered by the restarted invalid-review test above.
 assert.equal([...source.matchAll(/\bretryLine\(cmd\)/g)].length,7,'the retryLine sites');
 const SITES=['next','dispute','authorization','uncommitted','noVerdict','stopped','beforeLaunch','afterStart','failed','issueUnreadFile','issueUnreadAlone','pointedFile','issueOther','noRequest','headMoved','dirtyAtLaunch'];
 const GH={ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:'u',body:'Issueの本文'})},FILE="'<原文の絶対path>'";
 const POINTED={session:()=>({sessionId:'s',entries:[{text:'#42を実装して',at:2000,uuid:'u1'}]}),origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42})};
 const RESOLVED='## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n',NO_VERDICT='Checked the change. The verdict line is missing.\n';
 const lineWith=(out,re)=>{const l=out.split('\n').filter(x=>re.test(x)).at(-1);assert(l,`${re} in\n${out}`);return l;};
 const printed=/: node \S+ review-run /;
 const authz={file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'};
 const rows=[
  // #2179 (x2179i): fix, dispute, commit and authorized are chains: the edit stays uncommitted and the chain commits it.
  {kind:'fix',site:'next',route:'a first review with a Medium open (the last line)',launch:'remediation',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED);return r.stdout.split('\n').at(-1);}},
  {kind:'dispute',site:'dispute',route:'a first review with a Medium open (the dispute line)',launch:'remediation',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// basis\n');f.review(RESOLVED);return lineWith(r.stdout,/成立しない/);}},
  {kind:'commit',site:'uncommitted',route:'uncommitted changes (the chain of this call)',launch:'initial',async make(f){f.review(INITIAL);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,2,r.stdout);const l=lineWith(r.stdout,/uncommitted changes/);assert.equal(f.launches().length,0);return l.slice(0,l.indexOf('。',l.indexOf(': node ')));}},
  {kind:'fix',site:'next',route:'the same HEAD again (the last result once more)',launch:'remediation',async make(f){f.review(INITIAL);await f.run(['--request-file',f.requestFile]);const r=await f.run([]);assert.match(r.stdout,/前回レビュー済み/);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED);return r.stdout.split('\n').at(-1);}},
  {kind:'authorized',site:'authorization',route:'a diff that changes authorization lines, fixed after the rules (the chain with --authorization-read)',fixture:authz,launch:'initial',async make(f){f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,2);fs.writeFileSync(path.join(f.repo,'lib/edit.mjs'),'export const canEdit=(user,doc)=>Boolean(user)&&doc.ownerId===user.id;\n');const l=r.stdout.split('\n').at(-1);return l.slice(0,l.indexOf('）: node '));}},
  {kind:'authorization',site:'authorization',route:'a diff that changes authorization lines',fixture:authz,launch:'initial',async make(f){f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,2);return r.stdout.split('\n').at(-1);}},
  {kind:'retry',site:'noVerdict',route:'a first review without a verdict line',launch:'initial',async make(f){f.review(NO_VERDICT);const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,2,r.stdout);f.review(INITIAL);return lineWith(r.stdout,printed);}},
  {kind:'retry',site:'noVerdict',route:'a re-check without a verdict line, with the parent\'s notes',launch:'remediation',async make(f){f.review(INITIAL);await f.run(['--request-file',f.requestFile]);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(NO_VERDICT);const r=await f.run(['--uncertain','M1: 成立しない。根拠: test']);assert.equal(r.exitCode,2,r.stdout);f.review(RESOLVED);return lineWith(r.stdout,printed);}},
  {kind:'retry',site:'failed',route:'a launch that fails',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'no-such-claude')})});assert.equal(r.exitCode,2,r.stdout);return lineWith(r.stdout,printed);}},
  {kind:'retry',site:'failed',route:'--restart whose launch fails (L1: a bare call must not continue the abandoned chain)',launch:'initial',async make(f){
   f.review(CLEAN);await f.run(['--request-file',f.requestFile]);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(INITIAL);
   const r=await f.run(['--restart','--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'no-such-claude')})});assert.equal(r.exitCode,2,r.stdout);
   const line=lineWith(r.stdout,printed);assert(commandWords(line).includes('--restart'),line);
   const bare=await f.run([]);assert.equal(bare.exitCode,2);assert.match(bare.stdout,/特定できない：元要求の原文/,'without --restart the next call does not re-check the chain the parent left');
   assert.equal(f.launches().length,1);return line;}},
  {kind:'retry',site:'stopped',route:'--restart stopped by a failing test before its run directory (L1, the same kind)',launch:'initial',async make(f){
   f.review(CLEAN);await f.run(['--request-file',f.requestFile]);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(INITIAL);f.failTests(true);
   const r=await f.run(['--restart','--request-file',f.requestFile]);assert.equal(r.exitCode,2,r.stdout);f.failTests(false);
   const line=lineWith(r.stdout,printed);assert(commandWords(line).includes('--restart'),line);return line;}},
  {kind:'retry',site:'beforeLaunch',route:'host-session stops before the launch',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runHostSession:()=>{throw Error('stopped before the launch (test)');}});assert.equal(r.exitCode,1,r.stdout);return lineWith(r.stdout,printed);}},
  {kind:'bare',site:'issueUnreadFile',route:'an Issue that cannot be read beside a file nothing was checked against',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile,'--issue','42'],NO_GH);assert.equal(r.exitCode,2,r.stdout);return r.stdout.split('\n').at(-1);}},
  {kind:'retry',site:'issueUnreadAlone',route:'an Issue that cannot be read and is the only request (once gh reads it)',launch:'initial',deps:GH,async make(f){f.review(INITIAL);const r=await f.run(['--issue','42'],NO_GH);assert.equal(r.exitCode,2,r.stdout);return r.stdout.split('\n').at(-1);}},
  {kind:'file',site:'issueUnreadAlone',route:'an Issue that cannot be read and is the only request (the file instead)',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--issue','42'],NO_GH);const line=r.stdout.split('\n').at(-2);assert(line.endsWith(FILE)&&!commandWords(line).includes('--issue'),line);return line.replace(FILE,shellArg(f.requestFile));}},
  {kind:'retry',site:'pointedFile',route:'a start that only points at an Issue, given as the file, with gh unreadable (the body appended to it)',launch:'initial',deps:{...POINTED,...NO_GH},async make(f){f.review(INITIAL);fs.writeFileSync(f.requestFile,'#42を実装して\n');const r=await f.run(['--request-file',f.requestFile],{...POINTED,...NO_GH});assert.equal(r.exitCode,2,r.stdout);const line=r.stdout.split('\n').at(-1);assert(/追記/.test(line),line);fs.appendFileSync(f.requestFile,'\n## Issue #42 の本文\n空欄を拒否する。\n');return line;}},
  {kind:'bare',site:'issueOther',route:'a start that points at #42 beside --issue 43 (the start\'s Issue)',launch:'initial',deps:{...POINTED,...GH},async make(f){f.review(INITIAL);const r=await f.run(['--issue','43'],{...POINTED,...GH});assert.equal(r.exitCode,2,r.stdout);assert.match(r.stdout,/不一致：作業開始の発話はIssue #42 を指すが、--issueは #43/);const line=r.stdout.split('\n').at(-2);assert(!commandWords(line).includes('--issue'),line);return line;}},
  {kind:'retry',site:'dirtyAtLaunch',route:'a file made after the test, before the launch',launch:'initial',async make(f){f.review(INITIAL);const late=path.join(f.repo,'late.txt');const r=await f.run(['--request-file',f.requestFile],{runVerification:args=>{const v=runVerification(args);fs.writeFileSync(late,'x');return v;}});assert.equal(r.exitCode,2,r.stdout);assert.match(r.stdout,/起動の直前までにworktreeに未commitの変更か未追跡のfileができた/);assert.equal(f.launches().length,0);fs.rmSync(late);return lineWith(r.stdout,printed);}},
  {kind:'issue',site:'noRequest',route:'no request at all (the Issue)',launch:'initial',deps:GH,async make(f){f.review(INITIAL);const r=await f.run([]);const line=r.stdout.split('\n').at(-2);assert(line.endsWith(' --issue <N>'),line);return line.replace('<N>','42');}},
  {kind:'file',site:'noRequest',route:'no request at all (the file)',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run([]);const line=r.stdout.split('\n').at(-1);assert(line.endsWith(FILE),line);return line.replace(FILE,shellArg(f.requestFile));}},
  {kind:'retry',site:'headMoved',route:'a HEAD that moved after the verification, before the launch',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runVerification:args=>{const v=runVerification(args);f.commit('lib/late.mjs','export const late=1;\n','late');return v;}});assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,0);return lineWith(r.stdout,printed);}},
  {kind:'retry',site:'afterStart',route:'host-session stops after status.json was started',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runHostSession:()=>{throw Object.assign(Error('disk full (test)'),{hostSessionOutputDir:path.join(f.root,'started')});}});assert.equal(r.exitCode,2,r.stdout);return lineWith(r.stdout,printed);}},
 ];
 const CHAINS=new Set(['fix','dispute','commit','authorized']);
 for(const row of rows){
  const f=setup(t,row.fixture);fs.writeFileSync(f.requestFile,'原文');
  const line=await row.make(f),before=f.launches().length,head=git(f.repo,'rev-parse','HEAD');
  let r;
  if(CHAINS.has(row.kind)){
   const first=shellWords(chainOf(line)[0]);assert.equal(first[first.indexOf('review-run')+1],f.repo,line);assert(!chainOf(line).some(p=>p.startsWith('cd ')),line);
   r=await runChain(line,{...f.deps,...row.deps});
   assert.deepEqual(r.ran,['review-run --pre-commit','git add','git commit','review-run'],`${row.kind}: the test, the Host's commit, the review`);
   assert.equal(git(f.repo,'rev-parse','HEAD~1'),head,`${row.kind}: one commit, made by the chain's git commit`);
  }else{
   const words=commandWords(line);assert.equal(words[0],f.repo,line);
   r=await runReviewRun(words,{...f.deps,...row.deps});
  }
  assert.equal(r.exitCode,0,`${row.kind} (${row.route}): ${line}\n${r.stdout}`);
  assert.equal(f.launches().length,before+1,`${row.kind} (${row.route}) launches a review`);
  assert.equal(reviewRuns(reviewStateDir(f.repo)).at(-1).status.review.kind,row.launch,`${row.kind} (${row.route})`);
 }
 // restart, unbased and host are run as printed by the tests of the findings they answer (A-H2, A-H3, A-H5 below).
 // next (the plain review-run) is run as printed by the test of a chain that began unverified (A-H4 below).
 assert.deepEqual(new Set([...rows.map(r=>r.kind),'restart','unbased','host','next']),kinds,'every kind of command the source prints has its routes in this table');
 assert.deepEqual(new Set(rows.map(r=>r.site)),new Set(SITES),'every site that prints a command has a route in this table');
});

// --- #2179: the counterexamples of the pre-integration check (astra H3-H6, H9, M1-M3) ---
const RESOLVED_ALL='## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n';

test('H3: a --test-command the guards deny or ask about is not run, also when it is the stored command of a chain',async t=>{
 assert.match(testCommandStop('gh pr merge 12 --merge','/w'),/guardが拒否する命令/);
 assert.match(testCommandStop('npm publish','/w'),/guardが利用者の確認を求める命令/,'nobody can confirm inside the CLI: an ask is refused too');
 assert.equal(testCommandStop('node --test','/w'),null,'an ordinary test command passes');
 assert.match(testCommandStop('x','/w',()=>{throw Error('boom');}),/確認を求める/,'a failing judgement is not a pass');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const marker=path.join(f.root,'ran');
 for(const command of [`gh pr merge 12 --merge && touch ${marker}`,`npm publish && touch ${marker}`]){
  const stopped=await f.run(['--request-file',f.requestFile,'--test-command',command]);
  assert.equal(stopped.exitCode,2,command);assert.equal(f.launches().length,0);assert(!fs.existsSync(marker),'the command did not run');
  assert.match(stopped.stdout,/^ASC review-run: この検証の命令は実行しない。.*Reviewerを起動していない。/m);
 }
 // The stored command of a chain (kept in the Git directory) gets the same judgement before each re-check.
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 {const b=path.join(reviewStateDir(f.repo),'001','binding.json');fs.writeFileSync(b,JSON.stringify({...JSON.parse(fs.readFileSync(b,'utf8')),test:`gh pr merge 12 --merge && touch ${marker}`}));}
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const recheck=await runReviewRun([f.repo],f.deps);
 assert.equal(recheck.exitCode,2,recheck.stdout);assert.equal(f.launches().length,1);assert(!fs.existsSync(marker));
 assert.match(recheck.stdout,/この検証の命令は実行しない/);
});

test('H4: --no-test is refused where the project has tests, a command that verifies nothing is not a pass, and an unrun verification is said to the end',async t=>{
 assert.equal(noopTest('true'),true);assert.equal(noopTest(' : ; exit 0'),true);assert.equal(noopTest('echo ok && true'),true);
 assert.equal(noopTest('node --test'),false);assert.equal(noopTest('true && npm test'),false);
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal(testEvidence(f.repo),null);
 for(const noop of ['true',':','echo done']){
  const r=await f.run(['--request-file',f.requestFile,'--test-command',noop]);
  assert.equal(r.exitCode,2,noop);assert.equal(f.launches().length,0);assert.match(r.stdout,/何も検証しない命令なので、検証の成功として扱わない/);
 }
 // No tests anywhere: --no-test is taken, and the result says to the end that nothing was verified (also when shown again).
 const unrun=await f.run(['--request-file',f.requestFile,'--no-test','文書だけのproject']);
 assert.equal(unrun.exitCode,0,unrun.stdout);assert.match(unrun.stdout,/^ASC review-run: 検証は未実行（--no-test）。このレビューは検証の結果を確かめていない。.*検証済み・合格と書かない。$/m);
 assert.match((await f.run([])).stdout,/検証は未実行（--no-test）。このレビュー/,'the same HEAD again keeps the note');
 // A project with a test script: the omission is refused.
 const cases={'package.json':[JSON.stringify({scripts:{test:'node --test'}}),/package\.jsonのscripts\.test/],'Makefile':['build:\n\tcc x.c\ntest:\n\t./run\n',/Makefileのtestのtarget/],'go.mod':['module x\n',/go\.mod/]};
 for(const [file,[content,seen]] of Object.entries(cases)){
  const g=setup(t,{file,text:content});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
  assert.match(testEvidence(g.repo),seen);
  const refused=await g.run(['--request-file',g.requestFile,'--no-test','急ぐので省く']);
  assert.equal(refused.exitCode,2,file);assert.equal(g.launches().length,0,file);
  assert.match(refused.stdout,/^ASC review-run: --no-testを受け付けない。このprojectにはtestがある（/m);
 }
 // npm's placeholder script is not a test.
 const p=setup(t,{file:'package.json',text:JSON.stringify({scripts:{test:'echo "Error: no test specified" && exit 1'}})});
 assert.equal(testEvidence(p.repo),null);
});

test('H5: --restart is refused while the chain has a High or Medium open, whatever the environment says; a clean chain restarts, never as light',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0);
 // The counterexample: a Medium, then a fix whose diff is light, then --restart: no re-check and no request.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const refused=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(refused.exitCode,2,refused.stdout);assert.equal(f.launches().length,1,'nothing launched');
 assert.match(refused.stdout,/^ASC review-run: --restartを受け付けない。.*High 0件・Medium 1件が未解決で、新しい初回からやり直すと再確認の義務が消える。/m);
 assert.equal(reviewRuns(reviewStateDir(f.repo)).length,1,'no run directory, no restart mark');
 // (astra A-H1, B-H2) No variable the Agent can set is an approval: the HEAD of the chain in the environment changes nothing,
 // and the output names no such form.
 const head=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'001','review','status.json'),'utf8')).targetHead;
 assert(!refused.stdout.includes('ASC_REVIEW_RESTART_APPROVED'));
 for(const value of [head.slice(0,12),head]){const r=await f.run(['--request-file',f.requestFile,'--restart'],{env:{CLAUDECODE:'1',ASC_REVIEW_RESTART_APPROVED:value}});assert.equal(r.exitCode,2,value);}
 assert.equal(f.launches().length,1);
 assert.equal(toolDecision({tool_name:'Bash',cwd:f.repo,tool_input:{command:`node /pkg/bin/asc-v05.mjs review-run ${f.repo}`}}),null);
 // The re-check resolves the chain; a chain with nothing open restarts (a new first review is more review, not less).
 f.review(RESOLVED_ALL);assert.equal((await f.run([])).exitCode,0);
 const g=setup(t,{testCommand:true,file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);assert.equal(g.launches().length,1);
 // After a record, a --restart whose whole diff risk-check would call light is still reviewed.
 const light=await g.run(['--request-file',g.requestFile,'--restart'],{riskCheck:(w,b)=>({...riskCheck(w,b),path:'light',reasons:[]})});
 assert.equal(light.exitCode,0,light.stdout);assert.equal(g.launches().length,2,'a restart is a full first review');assert.match(light.stdout,/（初回）$/m);
});

test('H6: a chain is bound to its request: another Issue or another file is not re-checked against the old one, also at the same HEAD',async t=>{
 const f=setup(t);f.review(INITIAL);
 const gh={ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:`https://example.test/${n}`,body:`Issue ${n} の本文`})};
 const first=await f.run(['--issue','42'],gh);assert.equal(first.exitCode,0,first.stdout);
 const binding=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'001','binding.json'),'utf8'));
 assert.deepEqual([binding.schema,binding.issue,binding.base,binding.requestFile,binding.verification],['asc-review-binding/v1','42','main',null,'run']);
 // The same HEAD, another request: the old result is not handed out as its review.
 const sameHead=await f.run(['--issue','43'],gh);
 assert.equal(sameHead.exitCode,2);assert.match(sameHead.stdout,/別の元要求に束縛されている（鎖: Issue #42、今回: --issue 43）。古い依頼のまま再確認しない。/);
 assert(!sameHead.stdout.includes('ASC-REVIEW'),'no verdict of the other request');
 // A commit for the other Issue in the same worktree: not a re-check of the old request.
 f.commit('lib/other.mjs','export const other=1;\n','another issue');
 const other=await f.run(['--issue','43'],gh);
 assert.equal(other.exitCode,2);assert.equal(f.launches().length,1,'nothing launched');
 fs.writeFileSync(f.requestFile,'別の依頼');
 const file=await f.run(['--request-file',f.requestFile],gh);
 assert.equal(file.exitCode,2);assert.match(file.stdout,/今回の--request-file .*は、鎖の初回の依頼（会話の記録から取り込んだ）と内容が違う|内容が違う/);
 // The same Issue again, or no request argument, continues the chain.
 f.review(RESOLVED_ALL);
 const same=await f.run(['--issue','42'],gh);assert.equal(same.exitCode,0,same.stdout);assert.equal(f.launches().length,2);assert.match(same.stdout,/（再確認1\/2）$/m);
 // A file chain: the same content continues, a changed file stops.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);
 g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 fs.writeFileSync(g.requestFile,'原文を書き換えた');
 const changed=await g.run(['--request-file',g.requestFile]);assert.equal(changed.exitCode,2);assert.equal(g.launches().length,1);
 fs.writeFileSync(g.requestFile,'原文');g.review(RESOLVED_ALL);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);assert.equal(g.launches().length,2);
});

test('H6: a request taken from the session binds its start; what the user says after the first review goes to the re-check as an addition',async t=>{
 const later='負の数も扱ってください。初回のレビューの後に言った。';
 const s=recorded(t),deps={session:s.session,origin:()=>s.origin};
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const more=recorded(t,{extra:[{type:'user',uuid:'u4',timestamp:new Date(9000).toISOString(),origin:{kind:'human'},message:{content:later}}]});
 const recheck=await f.run([],{session:more.session,origin:()=>s.origin});
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 assert.match(recheck.stdout,/^ASC review-run: 初回のレビューの後の利用者の発話1件を、追記として再確認の依頼に入れた。$/m);
 const input=f.launches()[1].input;
 assert(input.includes(later)&&input.includes(START),'the re-check has the first request and the later prompt');
 assert.equal(input.split(ADDED).length,2,'an addition the first request already holds is not repeated');
 // Another start in the record for this worktree (the origin moved): not re-checked against the old request.
 const g=setup(t);g.review(INITIAL);
 assert.equal((await g.run([],deps)).exitCode,0);
 g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const moved=await g.run([],{session:s.session,origin:()=>({...s.origin,createdAt:1500})});
 assert.equal(moved.exitCode,2);assert.equal(g.launches().length,1);assert.match(moved.stdout,/作業開始の発話が、前回のレビュー.*の鎖の初回の依頼と違う/);
});

test('H9: the same HEAD is not shown as reviewed when the record is gone or changed',async t=>{
 // A protected path: the first review is normal (a plain file with a passing declared test would be light).
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 const ok=await f.run([]);assert.equal(ok.exitCode,0);assert.match(ok.stdout,/前回レビュー済み/);
 const result=path.join(reviewStateDir(f.repo),'001','review','result.txt'),text=fs.readFileSync(result,'utf8');
 fs.writeFileSync(result,text.replace('None.','None at all.'));
 const changed=await f.run([]);
 assert.equal(changed.exitCode,2);assert.match(changed.stdout,/前回のレビューの記録（.*）を使えない（.*result\.txt does not match the hash in status\.json）。記録が無いものとして扱わず、合格とも扱わない。Reviewerを起動していない。/);assert.equal(changed.stderr,'');assert(!changed.stdout.includes('ASC-REVIEW'));
 fs.rmSync(result);
 const gone=await f.run([]);assert.equal(gone.exitCode,2);assert.match(gone.stdout,/result\.txt beside it cannot be read/);
 fs.writeFileSync(result,text);assert.equal((await f.run([])).exitCode,0,'the record put back is used again');
 assert.equal(f.launches().length,1);
});

test('#2340 H12: a clean same-HEAD result cannot replay with a reverse Git review scope',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);const head=git(f.repo,'rev-parse','HEAD');
 f.commit('src/api/route.mjs','export const route=2;\n');const descendant=git(f.repo,'rev-parse','HEAD');git(f.repo,'reset','--hard',head);
 const file=statusFile(f,'001'),original=fs.readFileSync(file,'utf8'),status=JSON.parse(original);status.diff.mergeBase=descendant;fs.writeFileSync(file,JSON.stringify(status)+'\n');
 const replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert(!replay.stdout.includes('ASC-REVIEW'));assert.equal(f.launches().length,1);
 fs.writeFileSync(file,original);assert.equal((await f.run([])).exitCode,0,'restoring actual ancestor scope permits replay');
});

test('M1: --authorization-read counts only after this command showed the rules for this worktree, and a failed launch does not hand it on',async t=>{
 const f=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});
 fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
 // The flag on the very first call: the rules were never shown, so they are shown now and nothing is launched.
 const early=await f.run(['--request-file',f.requestFile,'--authorization-read']);
 assert.equal(early.exitCode,2,early.stdout);assert.equal(f.launches().length,0);
 assert.match(early.stdout,/This change touches authorization/);assert.match(early.stdout,/--authorization-readは、この命令が規則を示した後の呼出しでだけ数える。今示した/);
 // Shown for this HEAD: the flag counts. A fix commit keeps it (the rules were shown for an ancestor).
 f.commit('lib/edit.mjs','export const canEdit=(user,doc)=>Boolean(user?.id)&&doc?.ownerId===user.id;\n','fix');
 const launched=await f.run(['--request-file',f.requestFile,'--authorization-read']);
 assert.equal(launched.exitCode,0,launched.stdout);assert.equal(f.launches().length,1);
 // The mark of a run that did not complete is not taken for the chain.
 const g=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});
 fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,2);
 assert.equal((await g.run(['--request-file',g.requestFile,'--authorization-read'])).exitCode,0);
 const state=reviewStateDir(g.repo);fs.rmSync(path.join(state,'authorization-shown'));
 const status=path.join(state,'001','review','status.json'),s=JSON.parse(fs.readFileSync(status,'utf8'));
 g.commit('lib/edit.mjs','export const canEdit=(user,doc)=>Boolean(user?.id)&&doc?.ownerId===user.id;\n','fix');
 fs.writeFileSync(status,JSON.stringify({...s,status:'failed'}));
 const fresh=await g.run(['--request-file',g.requestFile]);
 assert.equal(fresh.exitCode,2,fresh.stdout);assert.match(fresh.stdout,/This change touches authorization/,'a failed run\'s mark does not count: the rules come again');
});

test('M2: a declaration the fix removed from HEAD still runs from the base; a light re-check runs the test once',async t=>{
 // The first review ran the declared test; the fix deletes the declaration at HEAD (host-session\'s gate reads HEAD).
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);assert.equal(f.testRuns(),1);
 fs.rmSync(path.join(f.repo,'.agent-skill-chain'),{recursive:true});f.commit('src/api/route.mjs','export const route=2;\n','fix and drop the declaration');
 // (The removal of the declaration file is itself read as a change of an authorization line; that stop is another test's.)
 const noAuthz={riskCheck:(w,b)=>({...riskCheck(w,b),authorization:undefined})};
 f.failTests(true);
 const failing=await f.run([],noAuthz);
 assert.equal(failing.exitCode,2,failing.stdout);assert.equal(f.launches().length,1,'the base\'s declared test fails: no re-check');assert.equal(f.testRuns(),2,failing.stdout);
 f.failTests(false);f.review(RESOLVED_ALL);
 const recheck=await f.run([],noAuthz);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);assert.equal(f.testRuns(),3,'once per call');
 // A re-check of code after the protected file is dropped (normal by its kind): the declared test runs once, in host-session's gate.
 const g=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);assert.equal(g.testRuns(),1);
 fs.rmSync(path.join(g.repo,'src'),{recursive:true});g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','drop the route, fix M1');
 g.review(RESOLVED_ALL);
 const light=await g.run([]);assert.equal(light.exitCode,0,light.stdout);assert.equal(g.launches().length,2);
 assert.equal(g.testRuns(),2,'the test ran once in the re-check call');
});

test('a stop before the launch removes the empty run and repeats the command',async t=>{
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');
 const other=await g.run(['--request-file',g.requestFile],{runHostSession:async()=>{throw Error('claude is not installed');}});
 assert.equal(other.exitCode,1);assert.equal(reviewRuns(reviewStateDir(g.repo)).length,0);assert.match(other.stdout,/同じ引数（--restartを含む）でこの命令を実行する/);
});

// ---- #2179: the pre-review of the integrated branch (astra A, B, C). Each test is a counterexample of a finding. ----
const runVerificationWith=(args,run,platform=process.platform)=>runVerification({...args,run,platform});
const stateOf=f=>reviewStateDir(f.repo),statusFile=(f,n='001')=>path.join(stateOf(f),n,'review','status.json');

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

// Split review part-03 M1: --restart stops on a record that cannot be trusted, as openChain does, whatever way it broke;
// the mark of a --restart that did not complete clears nothing; with no broken record and nothing open it restarts.
test('split review part-03 M1: --restart refuses a chain with a broken record (not JSON, hash, EACCES) and after a failed --restart; a clean chain restarts',async t=>{
 const unreadable=process.platform!=='win32'&&process.getuid?.()!==0;
 const breaks={missing:f=>fs.unlinkSync(statusFile(f)),json:f=>fs.writeFileSync(statusFile(f),'{broken'),hash:f=>fs.appendFileSync(path.join(stateOf(f),'001','review','result.txt'),'\nedited after the fact\n'),...(unreadable?{eacces:f=>fs.chmodSync(path.join(stateOf(f),'001','review'),0o000)}:{})};
 for(const [kind,breakIt] of Object.entries(breaks)){
  // The first review left a Medium; its record breaks; nothing older is usable.
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
  breakIt(f);
  try{
   assert.equal(reviewRuns(stateOf(f))[0].state,'broken',kind);
   assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN',kind);
   f.review(CLEAN);
   const restart=await f.run(['--request-file',f.requestFile,'--restart']);
   assert.equal(restart.exitCode,2,`${kind}: ${restart.stdout}`);assert.equal(f.launches().length,1,`${kind}: not launched`);
   assert.equal(reviewRuns(stateOf(f)).length,1,`${kind}: no run directory, no --restart mark`);
   assert.match(restart.stdout,/そのままでは新しい初回からのやり直し（--restart）も受け付けない/,kind);
   assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN',`${kind}: still stops merge-check`);
  }finally{if(kind==='eacces')fs.chmodSync(path.join(stateOf(f),'001','review'),0o700);}
 }
 // A --restart whose launch failed left its run directory and mark (002); the record before it breaks afterwards (it may
 // be the one that left a Medium open): the mark clears nothing, so openChain, the plain call and --restart all stop.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);
 g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const failed=await g.run(['--restart','--request-file',g.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(g.root,'no-such-claude')})});
 assert.equal(failed.exitCode,2,failed.stdout);
 assert(fs.existsSync(path.join(stateOf(g),'002','restart')),'the failed --restart left its mark');assert.equal(openChain(g.repo),null,'nothing broken yet');
 fs.writeFileSync(statusFile(g),'{broken');
 assert.throws(()=>openChain(g.repo),e=>e.code==='ASC_CHAIN_BROKEN'&&e.message.includes(path.join(stateOf(g),'001')));
 const plain=await g.run(['--request-file',g.requestFile]);assert.equal(plain.exitCode,2,plain.stdout);assert.match(plain.stdout,/001.*を使えない/);
 const again=await g.run(['--restart','--request-file',g.requestFile]);assert.equal(again.exitCode,2,again.stdout);
 assert.match(again.stdout,/そのままでは新しい初回からのやり直し（--restart）も受け付けない/);assert.equal(g.launches().length,1);
 // allow: no broken record and nothing open: --restart launches a new first review.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 assert.equal((await h.run(['--request-file',h.requestFile])).exitCode,0);
 const ok=await h.run(['--request-file',h.requestFile,'--restart']);
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(h.launches().length,2);assert.match(ok.stdout,/（初回）$/m);
});

test('A-M3: the chain for merge-check holds every valid generation past the re-check limit and rejects a cycle',t=>{
 const root=tempDir('asc-review-chain-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=n=>path.join(root,String(n)),head=n=>String(n).repeat(40),files=[];
 for(let n=1;n<=5;n++){
  fs.mkdirSync(dir(n));const medium=n<3?1:0,result=`ASC-REVIEW high=0 medium=${medium} low=0\n`,file=path.join(dir(n),'status.json');
  const previous=n>1?[{outputDir:dir(n-1),statusSha256:sha256(fs.readFileSync(files.at(-1),'utf8')),targetHead:head(n-1)}]:[];
  const status={schema:'asc-host-session/v1',status:'completed',targetDirectory:root,targetHead:head(n),branch:'feature',outputDir:dir(n),diff:{mergeBase:head(n-1)},review:{schema:'asc-review-evidence/v1',kind:n===1?'initial':n<=3?'remediation':'merge-resolution',round:n<=3?n-1:0,previous,worktree:{tracked:0,untracked:0},verdict:{high:0,medium,low:0},resultSha256:sha256(result)}};
  fs.writeFileSync(file,JSON.stringify(status));fs.writeFileSync(path.join(dir(n),'result.txt'),result);files.push(file);
 }
 assert.deepEqual(chainStatusFiles({outputDir:dir(5)}),files.map(file=>fs.realpathSync(file)),'first review, two re-checks, two checks of base merges');
 const first=JSON.parse(fs.readFileSync(files[0],'utf8'));first.review.previous=[{outputDir:dir(5),statusSha256:sha256(fs.readFileSync(files[4],'utf8')),targetHead:head(5)}];fs.writeFileSync(files[0],JSON.stringify(first));
 assert.throws(()=>chainStatusFiles({outputDir:dir(5)}),/first review must not name previous reviews|does not name .*as it is now/);
});

test('A-H3: the base is the one worktree-create recorded; a --base that starts later is refused, the same start in other words passes',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 recordOrigin(f.repo,{base:'main',issue:1,sessionId:'0123abcd-session',now:1});
 f.commit('docs/note.md','# note\n','docs only');
 const narrow=await runReviewRun([f.repo,'--base','HEAD~1','--request-file',f.requestFile,'--test-command',f.given],f.deps);
 assert.equal(narrow.exitCode,2,narrow.stdout);assert.equal(f.launches().length,0);
 assert.match(narrow.stdout,/--base HEAD~1 は、この作業場所を作った時のbase（main）より後から始まる範囲で、作業の一部しか判定しない/);
 assert(!fs.existsSync(path.join(stateOf(f),LIGHT_FILE)),'no light record for the part');
 const printed=/: node \S+ review-run (.*)$/m.exec(narrow.stdout)[1];assert(!printed.includes('--base'),printed);
 // Without --base the recorded base is used (not origin/main, which this repository does not have).
 const whole=await runReviewRun([f.repo,'--request-file',f.requestFile,'--test-command',f.given],f.deps);
 assert.equal(whole.exitCode,0,whole.stdout);assert.equal(JSON.parse(fs.readFileSync(statusFile(f),'utf8')).diff.base,'main');
 // The commit main points at, named by its hash: the same start.
 const g=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 recordOrigin(g.repo,{base:'main',issue:1,sessionId:'0123abcd-session',now:1});
 const byHash=await runReviewRun([g.repo,'--base',git(g.repo,'rev-parse','main'),'--request-file',g.requestFile,'--test-command',g.given],g.deps);
 assert.equal(byHash.exitCode,0,byHash.stdout);
});

test('A-H4, B-M2: a --test-command whose failure cannot reach its exit status is not run; one that shows no test is not a pass; tracked tests refuse --no-test',async t=>{
 for(const [command,op] of [['npm test || true','||'],['npm test; true',';'],['npm test | tee log','|'],['npm test &','&'],['! npm test','!'],['echo $(npm test)','$('],['npm test\ntrue','改行'],['echo `npm test`','`']])assert.equal(maskedFailure(command),op,command);
 for(const command of ['npm test','cd app && npm test','npm test 2>&1','node --test "a;b|c" \'x||y\'','npm test > log 2>&1','FORCE_COLOR=0 npm test'])assert.equal(maskedFailure(command),null,command);
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);f.failTests(true);
 const masked=await f.run(['--request-file',f.requestFile,'--test-command',`${f.given} || true`]);
 assert.equal(masked.exitCode,2,masked.stdout);assert.equal(f.launches().length,0);assert.equal(f.testRuns(),0,'not run');
 assert.match(masked.stdout,/は「\|\|」を含み、testの失敗が命令の終了値に出ない形になり得るので、検証として実行しない/);
 f.failTests(false);
 // `node -v` exits 0 and tests nothing: the Reviewer is told the verification is unconfirmed, and the output says so to the end.
 const version=await f.run(['--request-file',f.requestFile,'--test-command','node -v']);
 assert.equal(version.exitCode,0,version.stdout);
 assert.match(f.launches()[0].input,/`node -v`（親が--test-commandで指定）をASCがHEAD [0-9a-f]{40}で実行：exit 0だが、出力にtestの件数の行が無く、testが走った証拠が無い。検証の結果は未確認として扱う/);
 assert(!/test 成功/.test(version.stdout));assert.match(version.stdout,/^ASC review-run: 検証の命令はexit 0だが、testが走った証拠（件数の行）が出力に無い。.*検証済み・合格と書かない。$/m);
 assert.match((await f.run([])).stdout,/testが走った証拠（件数の行）が出力に無い/,'the same HEAD again keeps the note');
 // A tracked test file without any manifest is a test to run.
 const g=setup(t,{file:'test/calc.test.mjs',text:'// a test\n'});fs.writeFileSync(g.requestFile,'原文');
 assert.match(testEvidence(g.repo),/追跡されたtestのfile test\/calc\.test\.mjs/);
 const refused=await g.run(['--request-file',g.requestFile,'--no-test','急ぐ']);assert.equal(refused.exitCode,2);assert.match(refused.stdout,/--no-testを受け付けない/);
 assert.match(testEvidence(g.repo,'no-such-ref'),/一覧を読めない/,'an unreadable list is not "no tests"');
 // A-M2: a chain that began with --no-test, and a fix that brought a test: the re-check asks for the verification.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);
 assert.equal((await h.run(['--request-file',h.requestFile,'--no-test','testの無いproject'])).exitCode,0);
 h.commit('test/calc.test.mjs','// a test\n','fix with a test');
 const owed=await runReviewRun([h.repo],h.deps);
 assert.equal(owed.exitCode,2,owed.stdout);assert.equal(h.launches().length,1);assert.match(owed.stdout,/この鎖は検証なしで始まったが、今のHEADにはtestがある/);
 h.review(RESOLVED_ALL);
 const verified=await runReviewRun([h.repo,'--test-command',h.given],h.deps);
 assert.equal(verified.exitCode,0,verified.stdout);assert.equal(h.testRuns(),1);assert.match(h.launches()[1].input,/### 是正の後の検証/);
});

test('A-M8: a declared command that cannot start is told apart from a failing test',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');
 const normal=(w,b)=>({...riskCheck(w,b),path:'normal',authorization:undefined,testLog:undefined,reasons:['x']});
 const missing=await f.run(['--request-file',f.requestFile],{riskCheck:normal,runVerification:args=>runVerificationWith(args,()=>({error:Object.assign(Error('spawnSync npm ENOENT'),{code:'ENOENT'}),status:null}))});
 assert.equal(missing.exitCode,2);assert.match(missing.stdout,/を起動できない（spawnSync npm ENOENT）。testの失敗ではない。/);
 // On Windows the declared words are started through the shell when they do not start without it (npm is npm.cmd).
 const calls=[];
 const win=await f.run(['--request-file',f.requestFile],{riskCheck:normal,runVerification:args=>runVerificationWith(args,(command,a,options)=>{calls.push([command,a,options]);return calls.length===1?{error:Object.assign(Error('ENOENT'),{code:'ENOENT'}),status:null}:{status:1};},'win32')});
 assert.equal(calls.length,2);assert.equal(calls[1][1].shell,true,'the second start is through the shell');assert.match(win.stdout,/が失敗した（exit 1）/);
});

test('A-H5, C-H2: outside Claude Code the Reviewer is not started without the user\'s choice; the next command of worktree-create is the Host\'s own route',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const deps={...f.deps};delete deps.host;
 const other=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given],{...deps,env:{}});
 assert.equal(other.exitCode,2,other.stdout);assert.equal(f.launches().length,0);
 assert.match(other.stdout,/Claude Codeの中ではないので、Reviewer（Claude Code）を起動していない.*: node \/pkg\/bin\/asc-v05\.mjs risk-check (?:'(?:[^']|'\\'')*'|\S+) --base main$/m);
 const chosen=/--host claudeを付ける: node \S+ review-run (.*)$/m.exec(other.stdout)[1].split(' ').map(w=>w.replace(/^'|'$/g,''));
 assert.equal(chosen.filter(w=>w==='--host').length,1);
 // The printed choice runs as printed; inside Claude Code no flag is needed.
 assert.equal((await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given],{...deps,env:{CLAUDECODE:'1'}})).exitCode,0);
 assert.throws(()=>reviewRunArgs([f.repo,'--host','codex']),/--host takes claude/);
 const claude=nextCommand('/r/wt','main',{packageRoot:'/pkg',captured:true}),codex=nextCommand('/r/wt','main',{packageRoot:'/pkg',captured:true,claude:false});
 assert(claude.includes("必ず: node /pkg/bin/asc-v05.mjs review-run /r/wt --pre-commit && git -C /r/wt add -A && git -C /r/wt commit -F '<commit messageのfile（worktreeの外）>' && node /pkg/bin/asc-v05.mjs review-run /r/wt（"),claude);assert(!claude.includes('--base'),'the base is the recorded one');
 assert.match(codex,/: cd \/r\/wt && git add -A && git commit -m '<msg>' && node \S+ risk-check \/r\/wt --base main（/);assert(!codex.includes('review-run'));
 for(const line of [claude,codex])assert.match(line,/利用者がcommitを禁じていれば実行せず報告する/);
});

test('A-H6, B-H4, A-M1, C-M1: the request is told from the record of the session that made the worktree; nothing of another work is taken, nothing of this one dropped',()=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500};
 const base=[e(OTHER,1000,'u1'),e('<form>を修正する。送信を2回押しても1件だけ登録する。',2000,'u2')];
 // A prompt of the user that starts with a tag is the request.
 const tag=sessionRequest({origin,session:{sessionId:'s',entries:base}});
 assert.equal(tag.start,'<form>を修正する。送信を2回押しても1件だけ登録する。');
 // The same session made worktree B at 5000: B's start prompt is not an addition of A; what follows is given as unsure.
 const two=sessionRequest({origin,until:5000,session:{sessionId:'s',entries:[...base,e('A: 空欄はエラーにする。',3000,'u3'),e('B: 帳票の余白を直す。',4000,'u4'),e('どちらの件か分からない追記。',6000,'u5')]}});
 assert.deepEqual(two.additions.map(x=>[x.text,Boolean(x.unsure)]),[['A: 空欄はエラーにする。',false],['どちらの件か分からない追記。',true]]);
 assert(!two.text.includes('B: 帳票の余白を直す。'));assert(two.text.includes(UNSURE_HEADING));
 // A long request, then a short consent that starts the work: the request before it is kept whole, whatever its length.
 const long='長い本来の要求。'.repeat(1200);
 const consent=sessionRequest({origin,session:{sessionId:'s',entries:[e('さらに古い発話。',500,'u0'),e(long,1000,'u1'),e('はい、進めて',2000,'u2')]}});
 assert.equal(consent.start,'はい、進めて');assert(consent.text.includes(long),'not dropped for its length');assert.match(consent.text,/さらに古い1件は省いた/);
 // Another session runs the call (a resumed work): its prompts are given as unsure, the start is the origin session's.
 const resumed=sessionRequest({origin,session:{sessionId:'s',entries:base},resumed:[e('続きをお願いします',9000,'r1')]});
 assert.equal(resumed.ok,true);assert.deepEqual(resumed.additions.map(x=>[x.text,x.unsure]),[['続きをお願いします',true]]);
 // The file is compared with its whitespace kept as one space: 「a b」 is not 「ab」.
 const spaced={ok:true,start:'add a b を足す仕様にする。空白は区切りである。'};
 assert.equal(originalCheck('add a b を足す仕様にする。空白は区切りである。',spaced,null).ok,true);
 assert.equal(originalCheck('add  a\n b を足す仕様にする。空白は区切りである。',spaced,null).ok,true,'a line break is whitespace');
 assert.equal(originalCheck('add ab を足す仕様にする。空白は区切りである。',spaced,null).kind,'mismatch');
});

test('B-H4, C-M1, A-H6: a resumed session gets the request from the origin session\'s record; a file with another matter is a mismatch; later prompts reach the re-check also after a file',async t=>{
 const s=recorded(t),short={sessionId:'resumed-session-1',entries:[{text:'続きをお願いします',at:9000,uuid:'r1'}]};
 const resumedDeps={session:()=>short,sessionOf:id=>{assert.equal(id,s.sid);return s.session();},origin:()=>s.origin};
 // No file at all: the request is taken from the record of the session that made the worktree.
 const f=setup(t);f.review(INITIAL);
 const taken=await f.run([],resumedDeps);
 assert.equal(taken.exitCode,0,taken.stdout);assert(f.launches()[0].input.includes(`### 作業開始の発話（worktree-createの直前の利用者の発話）\n\n${START}\n`));
 assert(f.launches()[0].input.includes(`${UNSURE_HEADING}\n\n続きをお願いします`),'the resumed session\'s prompt is given, as unsure');
 // The full original in a file passes, although the resumed session holds no long prompt.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,`${START}\n`);
 assert.equal((await g.run(['--request-file',g.requestFile],resumedDeps)).exitCode,0);
 // A file that holds only another matter (a long prompt of the same record) does not start the Reviewer.
 const h=setup(t);h.review(INITIAL);fs.writeFileSync(h.requestFile,`${OTHER}\n`);
 const other=await h.run(['--request-file',h.requestFile],resumedDeps);
 assert.equal(other.exitCode,2,other.stdout);assert.equal(h.launches().length,0);assert.match(other.stdout,/^ASC review-run: 不一致：/m);
 // A first review from a file, then the user adds a requirement: the re-check carries it.
 const k=setup(t);k.review(INITIAL);fs.writeFileSync(k.requestFile,`${START}\n`);
 const before={session:()=>({sessionId:s.sid,entries:s.session().entries.filter(x=>x.at<=2500)}),origin:()=>s.origin};
 assert.equal((await k.run(['--request-file',k.requestFile],before)).exitCode,0);
 k.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');k.review(RESOLVED_ALL);
 assert.equal((await runReviewRun([k.repo],{...k.deps,session:s.session,origin:()=>s.origin})).exitCode,0);
 assert(k.launches()[1].input.includes(ADDED),'the prompt after the first review is in the re-check request');
});

test('C-H3: a start that only points at an Issue gets the Issue\'s body, or stops when it cannot be read; a start with its own text is not touched',async t=>{
 for(const [text,want] of [['#42を実装して','42'],['https://github.com/o/r/issues/42 をお願いします','42'],['Issue #42','42'],['#42と#43を実装して',null],['実装して',null],[`#42: ${'要求の本文がここにある。'.repeat(8)}`,null]])assert.equal(issueReference(text),want,text);
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 const only={session:()=>({sessionId:'s',entries:[e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const f=setup(t);f.review(CLEAN);
 const unread=await f.run([],{...only,...NO_GH});
 assert.equal(unread.exitCode,2,unread.stdout);assert.equal(f.launches().length,0);
 assert.match(unread.stdout,/作業開始の発話はIssue #42 を指すだけで、その本文を読めない（gh issue view 42 failed.*受入条件の無いままReviewerを起動しない/);
 assert.match(unread.stdout,/--request-file '<原文の絶対path>'$/m);
 const empty=await f.run([],{...only,ghIssue:()=>{throw Error('gh issue view 42 returned no body');}});assert.equal(empty.exitCode,2);
 const read=await f.run([],{...only,ghIssue:(cwd,n)=>({title:'t',url:'u',body:`Issue ${n} の受入条件：空欄はエラー。`})});
 assert.equal(read.exitCode,0,read.stdout);assert(f.launches()[0].input.includes('Issue 42 の受入条件：空欄はエラー。'));
 assert.equal(JSON.parse(fs.readFileSync(path.join(stateOf(f),'001','binding.json'),'utf8')).issue,'42');
 // A start that carries the request itself: gh is not asked, nothing is noted.
 const g=setup(t);g.review(CLEAN);
 const full=await g.run([],{session:()=>({sessionId:'s',entries:[e(`Issue #42: ${'請求の端数は切り捨てる。'.repeat(8)}`,2000,'u1')]}),origin:()=>origin});
 assert.equal(full.exitCode,0,full.stdout);assert(!/Issue #42/.test(full.stdout.replace(/作業開始の発話「[^」]*」/,'')),full.stdout);
});

test('A-M7: a flag the call already has is printed once in the command to run next',async t=>{
 const f=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});fs.writeFileSync(f.requestFile,'原文');
 const shown=await f.run(['--request-file',f.requestFile,'--authorization-read']);
 assert.equal(shown.exitCode,2,shown.stdout);
 const printed=/同じ命令に--authorization-readを足して実行する.*: node \S+ review-run (.*)$/m.exec(shown.stdout);assert(printed,shown.stdout);
 const words=printed[1].split(' ');assert.equal(words.filter(w=>w==='--authorization-read').length,1,printed[1]);
});

// ---- #2179 (CodeRabbit on PR #2313, 16956f325): each test is the counterexample of one finding on src/review-run.mjs ----
const RECHECK_OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n';
/** A --test-command that exits 0 and prints no count line (its runs counted), failing while `<root>/fail` exists. */
function quietTest(f){
 const counter=path.join(f.root,'quiet-runs'),script=path.join(f.root,'quiet-test.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');process.exit(fs.existsSync(${JSON.stringify(path.join(f.root,'fail'))})?1:0);\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}

test('CodeRabbit 2: a --request-file that holds the start alone gets the user\'s later prompts in a section of their own; the re-check does not lose them',async t=>{
 const s=recorded(t),deps={session:s.session,origin:()=>s.origin};
 const f=setup(t);f.review(INITIAL);fs.writeFileSync(f.requestFile,`${START}\n`);
 const first=await f.run(['--request-file',f.requestFile],deps);
 assert.equal(first.exitCode,0,first.stdout);
 const input=f.launches()[0].input;
 assert(input.includes(`${START}\n`),'the file unchanged');
 assert(input.includes(ADDED),'the prompt the user added before the first review is in its request');
 assert(input.indexOf(ADDED)>input.indexOf(START));
 // A file that already holds a long addition does not get it twice; a short one (fewer than 20 characters, which a file
 // may hold by chance) is never dropped for that.
 const long='負の数も扱ってください。小数点以下は二桁で丸めてください。';
 const l=recorded(t,{extra:[{type:'user',uuid:'u5',timestamp:new Date(3500).toISOString(),origin:{kind:'human'},message:{content:long}}]});
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,`${START}\n${ADDED}\n${long}\n`);
 assert.equal((await g.run(['--request-file',g.requestFile],{session:l.session,origin:()=>l.origin})).exitCode,0);
 const both=g.launches()[0].input;
 assert.equal(both.split(long).length,2,'the long addition once');assert.equal(both.split(ADDED).length,3,'the short one kept beside the file');
});

test('CodeRabbit 3: a start that only points at an Issue is judged as such also after earlier prompts and with --issue',async t=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 const withHello={session:()=>({sessionId:'s',entries:[e('こんにちは',1000,'u0'),e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const gh={ghIssue:(cwd,n)=>({title:'t',url:'u',body:`Issue ${n} の受入条件：空欄はエラー。`})};
 // An earlier short prompt does not make the reference a request: the Issue's body is read.
 const f=setup(t);f.review(CLEAN);
 const read=await f.run([],{...withHello,...gh});
 assert.equal(read.exitCode,0,read.stdout);assert(f.launches()[0].input.includes('Issue 42 の受入条件：空欄はエラー。'));
 // Unreadable, with nothing else in the conversation: no Reviewer (also with --issue for the same Issue).
 const g=setup(t);g.review(CLEAN);
 const unread=await g.run([],{...withHello,...NO_GH});
 assert.equal(unread.exitCode,2,unread.stdout);assert.equal(g.launches().length,0);
 const named=await g.run(['--issue','42'],{...withHello,...NO_GH});
 assert.equal(named.exitCode,2,named.stdout);assert.equal(g.launches().length,0);assert.match(named.stdout,/Issue #42 を指すだけで、その本文を読めない/);
 // Unreadable, with a request in the conversation that names the Issue: the review goes on and says what it was not
 // given. (CodeRabbit 2nd) A long prompt of another matter does not stand in for it (the test of review-run:871 below).
 const real={session:()=>({sessionId:'s',entries:[e(`#42 の要件：${OTHER}`,1000,'u0'),e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const h=setup(t);h.review(CLEAN);
 const went=await h.run([],{...real,...NO_GH});
 assert.equal(went.exitCode,0,went.stdout);assert.match(went.stdout,/Issue #42 は読めなかった/);
});

test('CodeRabbit 4: a --test-command whose output shows no count is kept for the chain and runs again before the re-check',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);const q=quietTest(f);
 const first=await f.run(['--request-file',f.requestFile,'--test-command',q.command]);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(q.runs(),1);assert.match(first.stdout,/件数の行が無い/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.failTests(true);
 const failing=await runReviewRun([f.repo],f.deps);
 assert.equal(failing.exitCode,2,failing.stdout);assert.equal(q.runs(),2,'the command ran again');assert.equal(f.launches().length,1,'its failure stops the re-check');
 f.failTests(false);f.review(RESOLVED_ALL);
 const recheck=await runReviewRun([f.repo],f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(q.runs(),3);assert.match(f.launches()[1].input,/### 是正の後の検証/);
 assert.match(recheck.stdout,/testが走った証拠（件数の行）が出力に無い/,'still unconfirmed');
});

test('CodeRabbit 5: with a High or Medium open the last line is still the open findings and the command, after the verification note',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,'--no-test','文書だけのproject']);
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/検証は未実行（--no-test）。このレビュー/);
 assert.match(first.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。完了ではない。次の1つ: /);
 const again=await f.run([]);
 assert.match(again.stdout,/検証は未実行（--no-test）。このレビュー/);assert.match(again.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。完了ではない。/);
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 const quiet=await g.run(['--request-file',g.requestFile,'--test-command',quietTest(g).command]);
 assert.match(quiet.stdout,/testが走った証拠（件数の行）が出力に無い。このレビュー/);assert.match(quiet.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。/);
});

test('CodeRabbit 6: a prompt the user added after the first review goes to the re-checks once, and is counted once',async t=>{
 const later='負の数も扱ってください。初回のレビューの後に言った。';
 const s=recorded(t),deps={session:s.session,origin:()=>s.origin};
 const more=recorded(t,{extra:[{type:'user',uuid:'u4',timestamp:new Date(9000).toISOString(),origin:{kind:'human'},message:{content:later}}]}),moreDeps={session:more.session,origin:()=>s.origin};
 const f=setup(t);f.review(INITIAL);
 assert.equal((await f.run([],deps)).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RECHECK_OPEN);
 const one=await f.run([],moreDeps);assert.equal(one.exitCode,0,one.stdout);assert.match(one.stdout,/初回のレビューの後の利用者の発話1件/);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix again');f.review(RESOLVED_ALL);
 const two=await f.run([],moreDeps);assert.equal(two.exitCode,0,two.stdout);assert.equal(f.launches().length,3);
 assert.equal(f.launches()[2].input.split(later).length,2,'the later prompt once in the second re-check');
 assert(!/利用者の発話\d+件を、追記として/.test(two.stdout),two.stdout);
});

test('CodeRabbit 7, 10: a declared test that could not start is not reported as a failing test',async t=>{
 // #2179 (design C): risk-check runs no test; review-run starts the declared command itself (through the shell on Windows).
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const normal=(w,b)=>({...riskCheck(w,b),path:'normal',authorization:undefined,reasons:['x']});
 // A start failure (npm.cmd on Windows): the declared command is started again through the shell there.
 const calls=[];
 const win=await f.run(['--request-file',f.requestFile],{riskCheck:normal,runVerification:args=>runVerificationWith(args,(command,a,options)=>{calls.push([command,a,options]);return calls.length===1?{error:Object.assign(Error('spawnSync npm.cmd EINVAL'),{code:'EINVAL'}),status:null}:{status:0};},'win32')});
 assert.equal(win.exitCode,0,win.stdout);assert.equal(calls.length,2);assert.equal(f.launches().length,1);assert(!/通らない/.test(win.stdout),win.stdout);
 // POSIX: a command that cannot start is said as such, not as a failing test.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 const posix=await g.run(['--request-file',g.requestFile],{riskCheck:normal,runVerification:args=>runVerificationWith(args,()=>({error:Object.assign(Error('spawnSync no-such-runner ENOENT'),{code:'ENOENT'}),status:null}),'linux')});
 assert.equal(posix.exitCode,2,posix.stdout);assert.match(posix.stdout,/を起動できない.*testの失敗ではない/);
});

test('CodeRabbit 8: the file for a start that only points at an unreadable Issue holds the start and the Issue body; the printed way passes the check',async t=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 const only={session:()=>({sessionId:'s',entries:[e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const f=setup(t);f.review(CLEAN);
 const unread=await f.run([],{...only,...NO_GH});
 assert.equal(unread.exitCode,2,unread.stdout);
 const line=unread.stdout.split('\n').at(-1);assert.match(line,/作業開始の発話の原文を一字も変えずに書き、その後に「## Issue #42 の本文」の行を置いて、その下にIssue #42 の本文を/,line);
 const body='## 受入条件\n- 空欄はエラーにする。全角の数字も受け付ける。\n';
 // The Issue body alone (the old guidance) is a mismatch: the check is not loosened.
 fs.writeFileSync(f.requestFile,body);
 const words=commandWords(line.replace("'<原文の絶対path>'",shellArg(f.requestFile)));
 assert.equal((await runReviewRun(words,{...f.deps,...only,...NO_GH})).exitCode,2);
 fs.writeFileSync(f.requestFile,`#42を実装して\n\n${body}`);
 const ran=await runReviewRun(words,{...f.deps,...only,...NO_GH});
 assert.equal(ran.exitCode,0,ran.stdout);assert(f.launches()[0].input.includes(body));
 // (CodeRabbit 5th on cddaf73c3) A short body written as the first guidance says (under the heading) passes too.
 const g=setup(t);g.review(CLEAN);
 const gline=(await g.run([],{...only,...NO_GH})).stdout.split('\n').at(-1),gwords=commandWords(gline.replace("'<原文の絶対path>'",shellArg(g.requestFile)));
 fs.writeFileSync(g.requestFile,'#42を実装して\n\n## Issue #42 の本文\n空欄を拒否する。\n');
 const short=await runReviewRun(gwords,{...g.deps,...only,...NO_GH});
 assert.equal(short.exitCode,0,short.stdout);assert(g.launches()[0].input.includes('空欄を拒否する。'));
});

test('CodeRabbit 9: outside Claude Code the printed risk-check names the base worktree-create recorded',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 recordOrigin(f.repo,{base:'main',issue:1,sessionId:'0123abcd-session',now:1});
 const deps={...f.deps};delete deps.host;
 const other=await runReviewRun([f.repo,'--request-file',f.requestFile,'--test-command',f.given],{...deps,env:{}});
 assert.equal(other.exitCode,2,other.stdout);assert.match(other.stdout,/ risk-check (?:'(?:[^']|'\\'')*'|\S+) --base main$/m);
 const given=await runReviewRun([f.repo,'--base','develop','--request-file',f.requestFile],{...deps,env:{}});
 assert.match(given.stdout,/ risk-check (?:'(?:[^']|'\\'')*'|\S+) --base develop$/m,'an explicit --base first');
});

test('CodeRabbit 11: a HEAD that moved after the verification is not reviewed; the printed command runs',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const moving={runVerification:args=>{const v=runVerification(args);f.commit('lib/late.mjs','export const late=1;\n','late commit');return v;}};
 const moved=await f.run(['--request-file',f.requestFile],moving);
 assert.equal(moved.exitCode,2,moved.stdout);assert.equal(f.launches().length,0);
 assert.match(moved.stdout,/HEADが変わった/);assert.equal(reviewRuns(stateOf(f)).length,0,'no run directory is left');
 const line=moved.stdout.split('\n').filter(l=>/: node \S+ review-run /.test(l)).at(-1);
 const again=await runReviewRun(commandWords(line),f.deps);
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,1);
});

// ---- #2179 (CodeRabbit 2nd on PR #2313, 79e33eda1): each test is the counterexample of one finding on src/review-run.mjs ----
test('CodeRabbit 2nd (review-run:875): a stop that asks for the Issue body beside a given --request-file names that file once',async t=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 const only={session:()=>({sessionId:'s',entries:[e('#42を実装して',2000,'u1')]}),origin:()=>origin};
 const f=setup(t);f.review(CLEAN);fs.writeFileSync(f.requestFile,'#42を実装して\n');
 const unread=await f.run(['--request-file',f.requestFile],{...only,...NO_GH});
 assert.equal(unread.exitCode,2,unread.stdout);assert.equal(f.launches().length,0);
 const line=unread.stdout.split('\n').at(-1),words=commandWords(line);
 assert.equal(words.filter(w=>w==='--request-file').length,1,line);assert.doesNotThrow(()=>reviewRunArgs(words),line);
 assert(line.includes(f.requestFile)&&/追記/.test(line),line);
 // The printed way, as printed: the body appended to the same file passes.
 fs.appendFileSync(f.requestFile,'\n## 受入条件\n- 空欄はエラーにする。全角の数字も受け付ける。\n');
 const ran=await runReviewRun(words,{...f.deps,...only,...NO_GH});
 assert.equal(ran.exitCode,0,ran.stdout);assert(f.launches()[0].input.includes('全角の数字も受け付ける。'));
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

test('CodeRabbit 2nd (review-run:834): a first review that took no prompt from the record does not mark them read; the re-check gets them',async t=>{
 const later='空欄は拒否してください。初回のレビューの前に言った追記。';
 const e=(text,at,uuid)=>({text,at,uuid});
 // No origin: the start cannot be told, so the request is the Issue alone and the prompt is not in it.
 const deps={session:()=>({sessionId:'s',entries:[e('#42を実装して',2000,'u1'),e(later,3000,'u2')]}),origin:()=>null,ghIssue:(cwd,n)=>({title:'t',url:'u',body:`Issue ${n} の本文。`})};
 const f=setup(t);f.review(INITIAL);
 const first=await f.run(['--issue','42'],deps);
 assert.equal(first.exitCode,0,first.stdout);assert(!f.launches()[0].input.includes(later));
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const recheck=await runReviewRun([f.repo],{...f.deps,...deps});
 assert.equal(recheck.exitCode,0,recheck.stdout);
 assert(f.launches()[1].input.includes(later),'the prompt the first request did not hold reaches the re-check');
});

test('CodeRabbit 2nd (review-run:777): the completion and the summary of the same HEAD say what that run verified',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,'--no-test','文書だけのproject']);
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/検証は未実行（--no-test）。このレビュー/);
 // The fix brings tests; the re-check runs them with counts: that run is verified.
 f.commit('test/calc.test.mjs','// add keeps numbers\n','fix with a test');f.review(RESOLVED_ALL);
 const recheck=await runReviewRun([f.repo,'--test-command',f.given],f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.match(recheck.stdout,/test 成功/);
 assert.doesNotMatch(recheck.stdout,/検証は未実行|検証の結果を確かめていない/);
 const again=await runReviewRun([f.repo],f.deps);
 assert.equal(again.exitCode,0,again.stdout);assert.match(again.stdout,/前回レビュー済み/);
 assert.doesNotMatch(again.stdout,/検証は未実行|検証の結果を確かめていない/);
});

test('CodeRabbit 2nd (review-run:434): a re-check runs the declared test once, in host-session\'s gate (review-run runs none, risk-check runs none)',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const normal={riskCheck:(w,b)=>({...riskCheck(w,b),path:'normal',authorization:undefined,testLog:undefined,reasons:['x']})};
 const firstf=await f.run(['--request-file',f.requestFile],normal);assert.equal(firstf.exitCode,0,firstf.stdout);assert.equal(f.launches().length,1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const seen=[],calls=[],runs=f.testRuns();
 // #2179 (design C): risk-check runs no test, so review-run has no run of its own at this HEAD to hand on (the start
 // failure through the shell is the first review's: CodeRabbit 7, 10); host-session's gate runs the declared test once.
 const rechecked=await f.run([],{riskCheck:normal.riskCheck,runHostSession:options=>{seen.push(options.recheckTestDone);return f.deps.runHostSession(options);},
  runVerification:args=>{calls.push(args);return runVerificationWith(args,()=>({status:0}),'linux');}});
 assert.equal(rechecked.exitCode,0,rechecked.stdout);assert.equal(calls.length,0,'review-run runs no test before a re-check');
 assert.deepEqual(seen,[undefined],'host-session runs its gate');assert.equal(f.testRuns(),runs+1,'the declared test ran once');
 // HEAD declares another command than the one run: host-session runs its own.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 const firstg=await g.run(['--request-file',g.requestFile],normal);assert.equal(firstg.exitCode,0,firstg.stdout);assert.equal(g.launches().length,1);
 g.commit('.agent-skill-chain/light-path.json',JSON.stringify({testCommand:[process.execPath,'-e','console.log("ℹ tests 1")']}),'another test command');
 const ok={riskCheck:(w,b)=>({...riskCheck(w,b),authorization:undefined})};g.review(RESOLVED_ALL);
 const seen2=[];
 const other=await g.run([],{...ok,runHostSession:options=>{seen2.push(options.recheckTestDone);return g.deps.runHostSession(options);}});
 assert.equal(other.exitCode,0,other.stdout);assert.deepEqual(seen2,[undefined]);
});

test('CodeRabbit 2nd (review-run:975): host-session starts only at the HEAD review-run verified',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 // A commit lands after review-run compared HEAD and before host-session reads it.
 const late=await f.run(['--request-file',f.requestFile],{runHostSession:options=>{f.commit('lib/late.mjs','export const late=1;\n','late commit');return f.deps.runHostSession(options);}});
 assert.notEqual(late.exitCode,0,late.stdout);assert.equal(f.launches().length,0,'nothing launched');
 assert.match(late.stdout,/--expect-head/);assert.equal(reviewRuns(stateOf(f)).length,0,'no run directory is left');
});

// ---- #2179 (CodeRabbit 3rd on PR #2313, 970122229): each test is the counterexample of one finding on src/review-run.mjs ----
const POINTED_ONLY={session:()=>({sessionId:'s',entries:[{text:'#42を実装して',at:2000,uuid:'u1'}]}),origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42})};
test('CodeRabbit 3rd (review-run:893): an Issue body the parent writes under its heading is taken whatever its length',async t=>{
 const f=setup(t);f.review(CLEAN);fs.writeFileSync(f.requestFile,'#42を実装して\n');
 const unread=await f.run(['--request-file',f.requestFile],{...POINTED_ONLY,...NO_GH});
 assert.equal(unread.exitCode,2,unread.stdout);const line=unread.stdout.split('\n').at(-1);
 assert(line.includes('「## Issue #42 の本文」の行を足し'),line);
 fs.appendFileSync(f.requestFile,'\n## Issue #42 の本文\n空欄を拒否する。\n');
 const ran=await runReviewRun(commandWords(line),{...f.deps,...POINTED_ONLY,...NO_GH});
 assert.equal(ran.exitCode,0,ran.stdout);assert(f.launches()[0].input.includes('空欄を拒否する。'));
 // Without the heading a short line is still no request (the start alone, or a word, does not stand in for the body).
 const g=setup(t);g.review(CLEAN);fs.writeFileSync(g.requestFile,'#42を実装して\n空欄を拒否する。\n');
 assert.equal((await g.run(['--request-file',g.requestFile],{...POINTED_ONLY,...NO_GH})).exitCode,2);
 // (astra・Fable on 970122229, M3) Only the heading line itself, with text below it: not a heading with more words on its
 // line, not a heading with nothing under it. CRLF and a one-character body are the edges that pass.
 for(const [text,want] of [['#42を実装して\n## Issue #42 の本文（未取得）\n',2],['#42を実装して\n## Issue #42 の本文\n\n',2],['#42を実装して\n## Issue #42 の本文（未取得）\n## Issue #42 の本文\n',2],
  ['#42を実装して\r\n## Issue #42 の本文\r\n可\r\n',0],['#42を実装して\n## Issue #42 の本文\n可\n',0]]){
  const h=setup(t);h.review(CLEAN);fs.writeFileSync(h.requestFile,text);
  assert.equal((await h.run(['--request-file',h.requestFile],{...POINTED_ONLY,...NO_GH})).exitCode,want,JSON.stringify(text));
 }
});

test('CodeRabbit 3rd (review-run:908): --issue of another number than the start points at stops; the same number reads once',async t=>{
 const f=setup(t);f.review(CLEAN);let asked=[];
 const gh={ghIssue:(cwd,n)=>{asked.push(String(n));return {title:`Issue ${n}`,url:'u',body:`Issue ${n} の本文。受入条件を満たすこと。`};}};
 const other=await f.run(['--issue','43'],{...POINTED_ONLY,...gh});
 assert.equal(other.exitCode,2,other.stdout);assert.equal(f.launches().length,0);assert.deepEqual(asked,[]);
 assert.match(other.stdout,/不一致：作業開始の発話はIssue #42 を指すが、--issueは #43/);
 const same=await f.run(['--issue','42'],{...POINTED_ONLY,...gh});
 assert.equal(same.exitCode,0,same.stdout);assert.deepEqual(asked,['42']);
});

test('CodeRabbit 3rd (review-run:980): a declared test host-session could not confirm is this run\'s verification, at the end and shown again',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const unconfirmed={runHostSession:options=>{options.onRecheckTest?.({ran:false,unconfirmed:'起動できない（test）'});return f.deps.runHostSession(options);}};
 const r=await f.run([],unconfirmed);
 assert.equal(r.exitCode,0,r.stdout);assert.match(r.stdout,/host-sessionが確かめられなかった.*「検証未確認」/);
 const again=await f.run([]);assert.match(again.stdout,/host-sessionが確かめられなかった/,'the same HEAD again keeps the note');
});


// ---- #2179 (astra・Fable on 970122229): M1, the way round the chain, and the tree at the launch ----
/** A chain of review-run whose second re-check still has a Medium (the limit). */
async function chainAtLimit(f){
 fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);await f.run(['--request-file',f.requestFile]);
 for(let n=1;n<=2;n++){f.commit('lib/calc.mjs',`export const add=(a,b)=>a+b+${n}-${n};\n`,`fix ${n}`);f.review(INITIAL);const r=await f.run([]);assert.equal(r.exitCode,0,r.stdout);}
 assert.equal(reviewRuns(stateOf(f)).at(-1).status.review.round,2);
}
test('M1: the stops at the limit, of --restart behind it and of a lost request name no route that is refused',async t=>{
 const f=setup(t);await chainAtLimit(f);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 3');
 const limit=await f.run([]);assert.equal(limit.exitCode,1,limit.stdout);
 const restart=await f.run(['--restart','--request-file',f.requestFile]);assert.equal(restart.exitCode,2,restart.stdout);
 for(const out of [limit.stdout,restart.stdout]){
  assert.match(out,/残った指摘を判断者へ報告する（再確認はもう起動できず、未解決の指摘がある間は--restartも受け付けない）/);
  assert.doesNotMatch(out,/--restartと元要求を付ける|--restartなしで再確認する: /,'no refused route');
 }
 // The lost request of a chain with a Medium open: put it back, or the decision maker; not --restart (refused).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);await g.run(['--request-file',g.requestFile]);
 fs.rmSync(path.join(stateOf(g),'001','request.md'));g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const lost=await g.run([]);assert.equal(lost.exitCode,2,lost.stdout);
 assert.match(lost.stdout,/依頼fileを元に戻して同じ命令を実行する/);assert.doesNotMatch(lost.stdout,/--restartと元要求/);
 assert.match((await g.run(['--restart','--request-file',g.requestFile])).stdout,/--restartを受け付けない/,'the refusal the text avoids');
});

test('the way round the chain: a new first review in a worktree whose record has a Medium open takes it over, and merge-check takes only that or the chain',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);await chainAtLimit(f);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 3');
 const open=openChain(f.repo);assert(open,'the record has a Medium open');assert.equal(open.medium,1);
 // The decision maker allowed a new first review: host-session in that worktree, outside the record.
 f.review(CLEAN);const out=path.join(f.root,'fresh');
 await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',out]));
 assert.match(f.launches().at(-1).input,/## ASC open findings of an earlier review of this work[\s\S]*M1 add ignores strings/);
 const entries=loadReviewStatus([out]),chain=verifyEvidenceChain(entries);assert.equal(chain.ok,true,chain.reason);
 assert.deepEqual(entries[0].status.review.carried.statusSha256,open.statusSha256);
 assert.equal(carriedProblem(chain.initial.items,entries,open),null,'it took them over');
 // The same review without the record of what it took over is the way round: refused.
 const bare=entries.map(entry=>({...entry,status:{...entry.status,review:{...entry.status.review,carried:undefined}}}));
 assert.match(carriedProblem(bare,bare,open),/left High 0 and Medium 1 open, and the evidence neither continues that chain nor took those findings over/);
});

// CodeRabbit 4th on 4098d42f9 (host-session:1189): only the parts of the split review being made leave their run out.
test('CodeRabbit 4th (host-session:1189): a new first review beside a single review of a run carries its Medium; launch and merge-check agree',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const SECTION=/## ASC open findings of an earlier review of this work[\s\S]*M1 add ignores strings/;
 // 1. <run>/review holds a Medium; the new first review goes to <run>/fresh (not a part): carried.
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);await f.run(['--request-file',f.requestFile]);
 const run1=path.join(stateOf(f),'001'),before=openChain(f.repo);f.review(CLEAN);
 await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',path.join(run1,'fresh')]));
 assert.match(f.launches().at(-1).input,SECTION,'the single review of the same run is carried');
 const fresh=loadReviewStatus([path.join(run1,'fresh')]);
 assert.deepEqual(fresh[0].status.review.carried?.statusSha256,before.statusSha256,'what merge-check read before the review is what the launch carried');
 assert.equal(openChain(f.repo),null,'the complete fresh review resolved the shared record');
 assert.equal(carriedProblem(fresh,fresh,before),null);
});

// ---- #2179 (one shape for a split review): a diff over the limit of one request is split by host-session in the run's
// output directory (<NNN>/review: split.json and part-NN), and review-run, openChain, merge-check, the Stop hook and the
// bench read that one shape. review-run prints no --diff-path route any more. ----
const SPLIT_LINES=(seed,n)=>Array.from({length:n},(_,i)=>`export const ${seed}${i}='${'x'.repeat(40)}';`).join('\n')+'\n';
/** setup whose host-session splits at 12000 bytes, with a change of five files over it (three parts). */
function splitSetup(t,options){
 const f=setup(t,options);const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,diffMaxBytes:12000});
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60),`add ${name}`);
 return f;
}
test('given a diff over the limit, when review-run runs, then host-session splits it in the run and review-run reads it as one review (no --diff-path route)',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);
 assert.equal(first.exitCode,0,first.stdout);
 const review=path.join(stateOf(f),'001','review'),index=JSON.parse(fs.readFileSync(path.join(review,'split.json'),'utf8')),count=index.parts.length;
 assert(count>1,'over the limit makes parts');assert.equal(f.launches().length,count,'one Reviewer per part');
 assert(!fs.existsSync(path.join(review,'status.json')),'the split review is its index and parts');
 assert.match(first.stdout,new RegExp(`ASC-REVIEW high=0 medium=${count} low=${count}`));
 assert.doesNotMatch(first.stdout,/--diff-path|part-'|分割できない/);
 // Each part's findings, marked with its part (the ids of the parts are the same).
 const lines=stdoutFindings(first.stdout);assert.equal(lines.length,2*count,first.stdout);
 assert(lines.some(l=>l.startsWith(`- 組1/${count} M1 Medium `))&&lines.some(l=>l.startsWith(`- 組${count}/${count} L1 Low `)),first.stdout);
 assert.match(first.stdout.trim().split('\n').at(-1),new RegExp(`未解決: 組1/${count}:M1, 組2/${count}:M1`));
 // The run is one usable review at the verified HEAD; merge-check is given its directory (all its parts).
 const [run]=reviewRuns(stateOf(f));assert.equal(run.state,'ok',run.problem);assert.equal(run.parts.length,count);
 assert.deepEqual(run.status.review.verdict,{high:0,medium:count,low:count});assert.equal(run.status.name,'自動: repo 独立レビュー','the name without the part');
 const head=git(f.repo,'rev-parse','HEAD');for(const entry of loadReviewStatus([review]))assert.equal(entry.status.targetHead,head);
 assert(reviewStatusLists(first.stdout).some(w=>w.length===1&&w[0]===review),first.stdout);
 // What the chain owes is every part's Medium: --restart is refused, and a new first review elsewhere carries all parts.
 const restart=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(restart.exitCode,2,restart.stdout);assert.match(restart.stdout,/--restartを受け付けない/);assert.equal(f.launches().length,count);
 const open=openChain(f.repo);assert.equal(open.files.length,count);assert.equal(open.medium,count);assert.equal(open.dir,review);
 // The same HEAD again: the result is shown again, not launched.
 const again=await f.run([]);assert.equal(again.exitCode,0,again.stdout);assert.match(again.stdout,/前回レビュー済み/);assert.equal(f.launches().length,count);
 // Fixed and committed: the same command re-checks the whole split review (every part as --previous-review).
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix: add');
 f.review(RESOLVED_ALL);
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,count+1,'the small fix diff is one Reviewer');
 const [second]=loadReviewStatus([path.join(stateOf(f),'002','review')]);
 assert.equal(second.status.review.kind,'remediation');assert.equal(second.status.review.previous.length,count,'the re-check names every part');
 const files=reviewStatusLists(recheck.stdout).find(w=>w.length===2);
 assert.deepEqual(files,[review,path.join(stateOf(f),'002','review','status.json')],recheck.stdout);
 const chain=verifyEvidenceChain(loadReviewStatus(files));assert(chain.ok,chain.reason);
 assert.equal(openChain(f.repo),null,'nothing open after the re-check');
});
test('#2340 M7: split judgment refuses changes to the retained index or plan during one read',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const root=path.join(stateOf(f),'001','review'),indexFile=path.join(root,'split.json'),planFile=path.join(root,'split-plan.json');
 const index=fs.readFileSync(indexFile),plan=fs.readFileSync(planFile),read=fs.readFileSync;
 function changedDuringRead(file,change){
  let changed=false;
  try{
   fs.readFileSync=function(target,...args){const result=read.call(fs,target,...args);if(!changed&&target===file){changed=true;change();}return result;};
   const [run]=reviewRuns(stateOf(f));assert(changed,'the evidence was read');assert.equal(run.state,'broken',run.problem);
  }finally{fs.readFileSync=read;}
 }
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok');
 changedDuringRead(indexFile,()=>fs.appendFileSync(indexFile,'\n'));
 fs.writeFileSync(indexFile,index);
 changedDuringRead(planFile,()=>fs.appendFileSync(planFile,'\n'));
 fs.writeFileSync(planFile,plan);
 changedDuringRead(indexFile,()=>fs.unlinkSync(indexFile));
 fs.writeFileSync(indexFile,index);
 changedDuringRead(planFile,()=>fs.unlinkSync(planFile));
 fs.writeFileSync(planFile,plan);
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok');
 fs.unlinkSync(indexFile);
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed');
 changedDuringRead(planFile,()=>fs.writeFileSync(indexFile,index));
 fs.unlinkSync(indexFile);
 changedDuringRead(planFile,()=>fs.appendFileSync(planFile,'\n'));
 fs.writeFileSync(planFile,plan);
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed');
 fs.writeFileSync(indexFile,index);
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok');
});
test('given a split review whose part no longer matches its record, or whose part did not complete, then the run is broken or failed, never a pass',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const review=path.join(stateOf(f),'001','review');
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok');
 // A part's result edited after the fact (a Medium may be in it): broken, and openChain stops (merge-check with it).
 const result=path.join(review,'part-02','result.txt'),kept=fs.readFileSync(result,'utf8');
 fs.appendFileSync(result,'- M1 edited in\n');
 const [broken]=reviewRuns(stateOf(f));assert.equal(broken.state,'broken');assert.match(broken.problem,/part-02/);
 assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN');
 fs.writeFileSync(result,kept);
 // A completed part claiming no verdict must have no verdict in the actual result.
 const indexFile=path.join(review,'split.json'),index=JSON.parse(fs.readFileSync(indexFile,'utf8'));
 const partFile=path.join(review,'part-02','status.json'),partText=fs.readFileSync(partFile,'utf8'),part=JSON.parse(partText);
 fs.writeFileSync(partFile,JSON.stringify({...part,branch:null,detachedBranches:['feature',null]}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken','malformed associations in later split parts cannot be hidden by the first');
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 fs.writeFileSync(partFile,partText);
 const noVerdictIndex={...index,status:'failed',parts:index.parts.map(item=>item.dir==='part-02'?{...item,verdict:null}:item)};
 fs.writeFileSync(indexFile,JSON.stringify(noVerdictIndex));
 for(const [text,expected] of [[INITIAL,'broken'],['Review ended without a verdict.','failed']]){
  fs.writeFileSync(result,text);fs.writeFileSync(partFile,JSON.stringify({...part,review:{...part.review,verdict:null,resultSha256:sha256(text)}}));
  assert.equal(reviewRuns(stateOf(f))[0].state,expected);
  if(expected==='broken')assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
  else assert.equal(openChain(f.repo),null);
 }
 fs.writeFileSync(result,kept);fs.writeFileSync(partFile,partText);fs.writeFileSync(indexFile,JSON.stringify(index));
 // A part left out of the index: not one review.
 fs.writeFileSync(indexFile,JSON.stringify({...index,parts:index.parts.slice(1)}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken');
 // A split review that did not complete (a part failed): a failed launch, so the next call reviews again. Provisional (仮置き).
 fs.writeFileSync(indexFile,JSON.stringify({...index,status:'failed',parts:index.parts.slice(1)}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken','a failed index must also name retained parts');
 fs.writeFileSync(indexFile,JSON.stringify({...index,status:'failed'}));
 const [failed]=reviewRuns(stateOf(f));assert.equal(failed.state,'failed');
 // The shape a stopped part leaves: no status.json in its directory (or no directory). Still a failed launch, not broken.
 const failedIndex={...index,status:'failed',parts:index.parts.map(part=>['part-02','part-03'].includes(part.dir)?{...part,status:'failed',verdict:null}:part)};
 fs.writeFileSync(indexFile,JSON.stringify(failedIndex));
 fs.rmSync(path.join(review,'part-02','status.json'));fs.rmSync(path.join(review,'part-03'),{recursive:true,force:true});
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken','a retained result without status cannot be ignored');
 fs.rmSync(path.join(review,'part-02','result.txt'));
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken','nonempty artifacts of a launched part without its status cannot be ignored');
 // A genuinely unstarted part has only empty artifacts allowed by the persisted plan.
 fs.rmSync(path.join(review,'part-02'),{recursive:true});fs.mkdirSync(path.join(review,'part-02'));
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed',reviewRuns(stateOf(f))[0].problem);
 assert.equal(openChain(f.repo),null,'a failed split review owes nothing and stops nothing');
 const next=await f.run(['--request-file',f.requestFile]);assert.equal(next.exitCode,0,next.stdout);
 assert.equal(JSON.parse(fs.readFileSync(path.join(stateOf(f),'002','review','split.json'),'utf8')).review.kind,'initial','a new first review');
});

// Same kind: a record that cannot be trusted, newer than the review in force, and a result that cannot be read.
test('CodeRabbit 4th (same kind): a broken record newer than the review in force, and an unreadable result.txt, stop openChain instead of reading "nothing open"',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);await f.run(['--request-file',f.requestFile]);
 assert.equal(openChain(f.repo),null,'a clean chain owes nothing');
 // A newer run whose result no longer matches its status.json (a Medium may be in it): not "nothing open".
 const run2=path.join(stateOf(f),'002','review');fs.cpSync(path.join(stateOf(f),'001','review'),run2,{recursive:true});
 fs.appendFileSync(path.join(run2,'result.txt'),'- M1 edited\n');
 assert.equal(reviewRuns(stateOf(f))[1].state,'broken');
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 fs.rmSync(path.join(stateOf(f),'002'),{recursive:true});
 // A chain with a Medium open whose result.txt went missing: the findings are not read as '' (nothing to carry).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);await g.run(['--request-file',g.requestFile]);
 assert.equal(openChain(g.repo).medium,1);fs.rmSync(path.join(stateOf(g),'001','review','result.txt'));
 assert.throws(()=>openChain(g.repo),error=>error.code==='ASC_CHAIN_BROKEN'&&/result\.txt beside it cannot be read/.test(error.message));
});

// CodeRabbit 4th on 4098d42f9 (review-evidence:122): the earlier results go in whole, or the launch stops.
test('CodeRabbit 4th (review-evidence:122): a long earlier result is carried whole (the Medium past 20000 characters too); over the bound the launch stops before any Reviewer',async t=>{
 const {carriedSection,CARRIED_MAX}=await import('../src/review-evidence.mjs');
 const long=`${'x'.repeat(25000)}\n- M2 the finding past the old cut\nASC-REVIEW high=0 medium=1 low=0`;
 const text=carriedSection({dir:'/r/001/review',high:0,medium:1,results:[long]});
 assert.match(text,/M2 the finding past the old cut/);assert.doesNotMatch(text,/cut at/);
 assert.throws(()=>carriedSection({dir:'/r/001/review',high:0,medium:1,results:['y'.repeat(CARRIED_MAX+1)]}),/over the 262144 a request carries whole[\s\S]*No Reviewer was launched/);
 // A result holding a fence of five backticks stays one block (the fence is longer than any run in it).
 assert.match(carriedSection({dir:'/d',high:1,medium:0,results:['a\n`````\nb']}),/``````text\na\n`````\nb\n``````/);
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replace('Checked the calculation path.','z'.repeat(CARRIED_MAX)));await f.run(['--request-file',f.requestFile]);
 const launched=f.launches().length;f.review(CLEAN);
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',path.join(f.root,'fresh')])),/No Reviewer was launched/);
 assert.equal(f.launches().length,launched);assert.equal(fs.existsSync(path.join(f.root,'fresh')),false,'no output left');
});

test('CodeRabbit 3rd (review-run:1005): a file made after the test, before the launch, stops it',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);const late=path.join(f.repo,'late.txt');
 const r=await f.run(['--request-file',f.requestFile],{runVerification:args=>{const v=runVerification(args);fs.writeFileSync(late,'x');return v;}});
 assert.equal(r.exitCode,2,r.stdout);assert.equal(f.launches().length,0);assert.match(r.stdout,/起動の直前までにworktreeに未commitの変更か未追跡のfileができた/);
});

// #2179 (x2179h, x2179i): after an edit the parent ends its Bash call with one chain: review-run --pre-commit (the test on
// the working tree), the Host's own `git -C <wt> add -A && git -C <wt> commit -F <file>` (#2326: from any shell directory),
// then review-run. The commit is never this CLI's: a commit inside it passed neither the Host's permission rules nor its
// PreToolUse hooks (#2326 M1: nor the start directory's settings or the default ask).
// (CodeRabbit 5th on cddaf73c3) The paths quoted as the product quotes them (TMPDIR=/tmp/asc space).
const chainFor=(f,{args='',after=args}={})=>`: node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}${args} --pre-commit && git -C ${shellArg(f.repo)} add -A && git -C ${shellArg(f.repo)} commit -F '${MESSAGE_PLACEHOLDER}' && node /pkg/bin/asc-v05.mjs review-run ${shellArg(f.repo)}${after}`;
const W="(?:'(?:[^']|'\\\\'')*'|\\S+)";
test('x2179i, #2326: the commit is not this CLI\'s: --commit and --commit-message-file are refused, --pre-commit commits nothing from any shell directory, and every printed commit is the Host\'s `git -C <wt>` with no `cd`',async t=>{
 assert.throws(()=>reviewRunArgs(['/w','--commit','fix']),/review-run has no --commit: the commit is the Host's own `git -C <worktree> commit`/);
 // #2326 (M1): no form of review-run commits; the commit in the Host's Bash is judged by the Host itself.
 assert.throws(()=>reviewRunArgs(['/w','--commit-message-file','/m']),/Invalid review-run option "--commit-message-file"/);
 assert.equal(reviewRunArgs(['/w','--pre-commit']).preCommit,true);assert.throws(()=>reviewRunArgs(['/w','--pre-commit','--pre-commit']),/duplicate/);
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const head=git(f.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a+0;\n');
 // #2326: the shell's directory does not matter (a subagent's shell is back in its start directory, here another checkout).
 for(const cwd of [f.repo,f.root]){
  const pre=await runReviewRun([f.repo,'--base','main','--pre-commit'],{...f.deps,cwd});
  assert.equal(pre.exitCode,0,pre.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');assert.equal(git(f.repo,'diff','--cached','--name-only'),'','nothing staged');assert.match(git(f.repo,'status','--porcelain'),/lib\/calc\.mjs/);
  assert.match(pre.stdout,/^ASC review-run: commitの前のtest 成功（.*）。続くgit commitの後のreview-runは、HEADがこの内容ならtestを繰り返さない。$/m);assert.equal(f.launches().length,0);
  assert.doesNotMatch(pre.stdout,/このshellの場所/);
 }
 // Every printed command that commits: the chain, its add and commit the Host's own `git -C <wt>` (no `cd`, no bare
 // `git add`/`git commit` that would act on the shell's checkout), the message from a file outside the worktree.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a+0;\n');
 const first=await g.run(['--request-file',g.requestFile]);
 assert.equal(first.exitCode,2,'uncommitted');const printed=[lineWith2(first.stdout,/uncommitted changes/)];
 git(g.repo,'checkout','--','lib/calc.mjs');const reviewed=await g.run(['--request-file',g.requestFile]);assert.equal(reviewed.exitCode,0,reviewed.stdout);
 printed.push(reviewed.stdout.split('\n').at(-1),lineWith2(reviewed.stdout,/成立しない/),nextCommand(g.repo,'main',{packageRoot:'/pkg',captured:true}),nextCommand(g.repo,'main',{packageRoot:'/pkg',captured:true,claude:false}));
 for(const [i,line] of printed.entries()){
  const other=i===printed.length-1,parts=splitChain(line.slice(other?line.lastIndexOf(': cd ')+2:line.search(/(?<=: )node /)));
  if(other){assert.equal(parts[0],`cd ${shellArg(g.repo)}`,line);continue;}
  assert(parts.every(p=>!p.startsWith('cd ')),line);
  assert.deepEqual(parts.filter(p=>p.startsWith('git')),[`git -C ${shellArg(g.repo)} add -A`,`git -C ${shellArg(g.repo)} commit -F '${MESSAGE_PLACEHOLDER}'`],line);
  assert(!line.includes('--commit'),line);
 }
});
const lineWith2=(out,re)=>{const l=out.split('\n').filter(x=>re.test(x)).at(-1);assert(l,`${re} in\n${out}`);return l;};

test('--pre-commit chain: the test runs once before the Host\'s commit, the commit holds the tested tree, then the review launches',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');fs.writeFileSync(path.join(f.repo,'src/api/new.mjs'),'export const n=1;\n');
 const result=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: route 2'});
 assert.equal(result.exitCode,0,result.stdout);
 assert.equal(git(f.repo,'rev-parse','HEAD~1'),before,'one commit on top of the old HEAD');
 assert.equal(git(f.repo,'log','-1','--format=%s'),'fix: route 2');
 assert.equal(git(f.repo,'status','--porcelain'),'','the worktree\'s changes, the untracked file too, are committed');
 assert.equal(f.testRuns(),1,'the declared test ran once (before the commit), not again for HEAD');
 const [launch]=f.launches();assert.equal(f.launches().length,1);
 assert.match(launch.input,/commitの前に作業treeで実行（commitしたHEAD [0-9a-f]{40}と同じ内容）：成功/,'the request says where the test ran');
 assert(!result.stdout.split('\n').some(l=>l.startsWith('ASC review-run: test 成功')),'the test line is not printed twice');
 // A commit that is not the tested tree (a file added after the test): the review runs the test at HEAD again.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await runReviewRun([g.repo,'--base','main','--pre-commit'],{...g.deps,cwd:g.repo})).exitCode,0);
 fs.writeFileSync(path.join(g.repo,'lib/more.mjs'),'export const more=1;\n');git(g.repo,'add','-A');git(g.repo,'commit','-qm','more than tested');
 const other=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile],g.deps);
 assert.equal(other.exitCode,0,other.stdout);assert.equal(g.testRuns(),2,'the untested tree is tested at HEAD');
});

// #2348: --pre-commit names the design warnings of the changed code (a regular expression of square time on an added
// line, a cycle of relative imports with its path) and asks for the answers to the design questions; it stops nothing.
// Review M1: a -U0 diff over spawnSync's default 1 MB still gives the warnings. Review M4: the review after the commit
// carries the same warnings and the parent's answers (--uncertain '設計: …') in its request.
test('#2348: --pre-commit warns of a square-time regular expression and an import cycle with their places, and still passes; the review request carries them',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 f.commit('lib/big.mjs','export const v=0;\n');
 fs.writeFileSync(path.join(f.repo,'lib/big.mjs'),Array.from({length:60000},(_,k)=>`export const v${k}=${k};`).join('\n')+'\n');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),"import {b} from './b.mjs';\nexport const add=(a,c)=>a+c;\nexport const trim=s=>s.replace(/\\s+$/,'');\nexport const a=b;\n");
 fs.writeFileSync(path.join(f.repo,'lib/b.mjs'),"import {add} from './calc.mjs';\nexport const b=add;\n");
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,0,pre.stdout);
 assert.match(pre.stdout,/ASC review-run: 設計の警告（止めない。/);
 const regex=/- lib\/calc\.mjs:3 正規表現 \/\\s\+\$\/：先頭の`\\s\+`を開始位置ごとに読み直し、入力長の二乗の時間になり得る/;
 const cycle=/- lib\/b\.mjs import の循環（この変更で足したimportが載る。直すか、残す理由を書く）：lib\/b\.mjs:1 → lib\/calc\.mjs:1 → lib\/b\.mjs/;
 assert.match(pre.stdout,regex);assert.match(pre.stdout,cycle);
 assert.equal(pre.stdout.split('\n').filter(l=>/import の/.test(l)).length,1,'one cycle, one line');
 assert.match(pre.stdout,/PR本文の「設計の確認」に書き、commitの後のreview-runに --uncertain '設計: <問い>: <答え>' で渡す/);
 assert.equal(f.testRuns(),1,'the test ran: a warning stops nothing');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','change');
 const review=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--uncertain','設計: 依存の向きと循環: calcとbの循環は残す。理由: 試験の例'],f.deps);
 assert.equal(review.exitCode,0,review.stdout);
 const input=f.launches()[0].input;
 assert.match(input,/## 設計の警告（ASCがHEADの変更に実行した機械検査。/);assert.match(input,regex);assert.match(input,cycle);
 assert.match(input,/- 設計: 依存の向きと循環: calcとbの循環は残す。理由: 試験の例/);
 // Review L1 of the second review: a re-check does not repeat the warnings its previous request holds.
 fs.writeFileSync(path.join(f.repo,'lib/b.mjs'),"import {add} from './calc.mjs';\nexport const b=add;\nexport const c=1;\n");
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','fix');f.review(CLEAN);
 const recheck=await runReviewRun([f.repo,'--base','main'],f.deps);
 assert.equal(recheck.exitCode,0,recheck.stdout);
 const again=f.launches()[1].input;
 assert.equal(again.split('\n').filter(l=>regex.test(l)).length,1,'the regex warning once, not once per round');
 assert.equal(again.split('\n').filter(l=>cycle.test(l)).length,1,'the cycle warning once');
 // A document only: no warning and no question.
 const d=setup(t,{file:'docs/a.md',text:'a\n',testCommand:true});fs.writeFileSync(path.join(d.repo,'README.md'),'x\n');
 const doc=(await runReviewRun([d.repo,'--base','main','--pre-commit'],{...d.deps,cwd:d.repo})).stdout;assert(!doc.includes('設計の'),doc);
});

// #2326 (M1 of the review of 70116c649): a commit made inside review-run (`--commit-message-file`) passed none of what the
// Host judges on its own Bash: the settings of the session's start directory, the user's PreToolUse hooks, the default
// ask where no allow rule names the command. The chain's commit is the Host's own `git -C <wt>` call, so each of those
// applies to it as to any command: review-run reads no Host setting and commits nothing. A commit on the default or
// merge-target branch is still refused, by --pre-commit before the test.
test('#2326: M1\'s counterexamples no longer hold: review-run never commits, the chain commits from any directory with the Host\'s own git',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 // A start directory whose settings deny git commit: review-run does not read them and does not commit; nothing in the
 // source reads Host settings or makes a commit (the Host runs the git of the chain and judges it).
 const start=path.join(f.root,'start');fs.mkdirSync(path.join(start,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(start,'.claude','settings.json'),JSON.stringify({permissions:{deny:['Bash(git commit:*)']},hooks:{PreToolUse:[{matcher:'Bash',hooks:[{type:'command',command:'exit 2'}]}]}}));
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const pre=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:start});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before,'review-run made no commit');assert.equal(git(f.repo,'diff','--cached','--name-only'),'');
 const src=fileURLToPath(new URL('../src/review-run.mjs',import.meta.url)),code=fs.readFileSync(src,'utf8').split('\n').filter(line=>!/^\s*(?:\/\/|\*|\/\*\*)/.test(line)).join('\n');
 assert.doesNotMatch(code,/git(?:Run)?\([^)]*\['(?:commit|add)'|settings\.json|managed-settings|PreToolUse/,'review-run neither commits nor reads the Host\'s settings');
 // The printed chain, run from that start directory: the commit is the git -C of the chain, the review follows.
 const result=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: route 2',cwd:start});
 assert.equal(result.exitCode,0,result.stdout);assert.deepEqual(result.ran,['review-run --pre-commit','git add','git commit','review-run']);
 assert.equal(git(f.repo,'rev-parse','HEAD~1'),before);assert.equal(git(f.repo,'log','-1','--format=%s'),'fix: route 2');assert.equal(git(f.repo,'status','--porcelain'),'');
 assert.equal(f.testRuns(),2,'--pre-commit ran it twice here (two calls); the review did not run it again');assert.equal(f.launches().length,1);
});

test('#2348 design warnings use the Git root from a subdirectory and reach stdout before a test',async t=>{
 const f=setup(t,{testCommand:true}),sub=path.join(f.repo,'lib'),seen=path.join(f.root,'design-warning-seen');
 fs.writeFileSync(path.join(sub,'calc.mjs'),"export const add=(a,b)=>a+b;\nexport const trim=s=>s.replace(/\\s+$/,'');\n");
 // The synthetic declared test succeeds only if the parent has already observed the warning on stdout.
 fs.writeFileSync(path.join(f.root,'project-test.mjs'),`import fs from 'node:fs';\nconst seen=${JSON.stringify(seen)};\nfor(let n=0;n<500&&!fs.existsSync(seen);n++)await new Promise(resolve=>setTimeout(resolve,10));\nconst ok=fs.existsSync(seen);console.log('ℹ tests 1');console.log('ℹ pass '+(ok?1:0));console.log('ℹ fail '+(ok?0:1));process.exit(ok?0:1);\n`);
 const child=spawn(process.execPath,[CLI,'review-run',sub,'--base','main','--host','claude','--pre-commit'],{cwd:f.repo,stdio:['ignore','pipe','pipe']});
 const output=await new Promise((resolve,reject)=>{
  let stdout='',stderr='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.includes('lib/calc.mjs:2 正規表現')&&!fs.existsSync(seen))fs.writeFileSync(seen,'seen');});
  child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(output.code,0,output.stdout+output.stderr);assert(fs.existsSync(seen));
 assert.equal(output.stdout.split('lib/calc.mjs:2 正規表現').length-1,1,'the streamed warning is not repeated with the test result');
 git(f.repo,'add','-A');git(f.repo,'commit','-qm','warning fixture');
 fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(CLEAN);
 const post=await runReviewRun([sub,'--base','main','--request-file',f.requestFile],f.deps);
 assert.equal(post.exitCode,0,post.stdout);assert.match(f.launches().at(-1).input,/lib\/calc\.mjs:2 正規表現/);
});

test('#2348 long cycle warning reaches the entire stdout pipe before the synchronous test',async t=>{
 const f=setup(t,{testCommand:true}),seen=path.join(f.root,'long-cycle-warning-seen');
 const directory=path.join(f.repo,'lib','cycle');fs.mkdirSync(directory);
 const names=Array.from({length:768},(_,n)=>`${String(n).padStart(4,'0')}-${'m'.repeat(190)}.mjs`);
 for(const [n,name] of names.entries())fs.writeFileSync(path.join(directory,name),`import './${names[(n+1)%names.length]}';\n`);
 const files=names.map(name=>`lib/cycle/${name}`);
 const line=`- ${files[0]} import の循環（この変更で足したimportが載る。直すか、残す理由を書く）：${[...files.map(file=>`${file}:1`),files[0]].join(' → ')}\n`;
 const expected=Buffer.from(line);assert(expected.length>128*1024,'exercise a pipe write larger than an ordinary pipe buffer');
 // The separate test process can pass only after the parent has received every byte of the warning, including its tail.
 fs.writeFileSync(path.join(f.root,'project-test.mjs'),`import fs from 'node:fs';\nconst seen=${JSON.stringify(seen)};\nfor(let n=0;n<600&&!fs.existsSync(seen);n++)await new Promise(resolve=>setTimeout(resolve,10));\nconst ok=fs.existsSync(seen);console.log('ℹ tests 1');console.log('ℹ pass '+(ok?1:0));console.log('ℹ fail '+(ok?0:1));process.exit(ok?0:1);\n`);
 const child=spawn(process.execPath,[CLI,'review-run',f.repo,'--base','main','--host','claude','--pre-commit'],{cwd:f.repo,stdio:['ignore','pipe','pipe']});
 const output=await new Promise((resolve,reject)=>{
  const chunks=[];let stdout=Buffer.alloc(0),stderr='',paused=false;child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   chunks.push(chunk);stdout=Buffer.concat(chunks);
   if(!paused){paused=true;child.stdout.pause();setTimeout(()=>child.stdout.resume(),50);}
   if(stdout.includes(expected)&&!fs.existsSync(seen))fs.writeFileSync(seen,'complete');
  });
  child.stderr.on('data',chunk=>stderr+=chunk);child.on('error',reject);child.on('close',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(output.code,0,output.stdout.toString().slice(-2000)+output.stderr);assert(fs.existsSync(seen));
 const at=output.stdout.indexOf(expected);assert(at>=0,'the exact full warning bytes reached the pipe');
 assert.equal(output.stdout.indexOf(expected,at+expected.length),-1,'the streamed warning is not repeated');
});

test('#2348 pre-commit awaits an asynchronous warning emitter and retains warnings on emitter failure',async t=>{
 const f=setup(t,{testCommand:true}),file=path.join(f.repo,'lib/calc.mjs');
 fs.appendFileSync(file,"export const trim=s=>s.replace(/\\s+$/,'');\n");
 const args=[f.repo,'--base','main','--pre-commit'];let completed=false;
 const emitted=await runReviewRun(args,{...f.deps,emitDesign:async lines=>{
  assert(lines.some(line=>line.includes('lib/calc.mjs:2 正規表現')));
  await new Promise(resolve=>setTimeout(resolve,10));completed=true;
 },testRun:(...params)=>{assert(completed,'the synchronous test follows the completed write');return spawnSync(...params);}});
 assert.equal(emitted.exitCode,0,emitted.stdout);assert.doesNotMatch(emitted.stdout,/lib\/calc\.mjs:2 正規表現/);
 const fallback=await runReviewRun(args,{...f.deps,emitDesign:async()=>{throw Error('synthetic stream failure');}});
 assert.equal(fallback.exitCode,0,fallback.stdout);assert.match(fallback.stdout,/lib\/calc\.mjs:2 正規表現/);
});

test('#2348 re-check warning snapshots bind the immediate review, compare only full complete observations, and use the correction HEAD',async t=>{
 const before="export const add=(a,b)=>a+b;\nexport const old=s=>s.replace(/a+$/,'');\nexport const keep=s=>s.replace(/b+$/,'');\n";
 const f=setup(t,{text:before,testCommand:true});fs.writeFileSync(f.requestFile,'Original synthetic calculation request');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 const lastRun=()=>reviewRuns(reviewStateDir(f.repo)).at(-1),firstRun=lastRun();
 const fileOf=run=>path.join(run.dir,reviewRunModule.DESIGN_SNAPSHOT_FILE);
 const initial=JSON.parse(fs.readFileSync(fileOf(firstRun),'utf8'));
 assert.equal(initial.complete,true);assert.equal(initial.items.length,2);assert.equal(initial.head,firstRun.status.targetHead);assert.deepEqual(initial.statusHashes,[...firstRun.statusHashes].sort());
 const changed="export const add=(a,b)=>a+b;\n// shifted lines\nexport const old=s=>s.replace(/^a+$/,'');\nexport const keep=s=>s.replace(/b+$/,'');\nexport const extra=s=>s.replace(/c+$/,'');\n";
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),changed);
 let warningBase;
 const pre=await runReviewRun([f.repo,'--base','main','--pre-commit'],{...f.deps,designWarnings:(_root,scope)=>{warningBase=scope;return [];}});
 assert.equal(pre.exitCode,0,pre.stdout);assert.equal(warningBase,firstRun.status.targetHead);
 f.commit('lib/calc.mjs',changed);
 f.review('## ASC findings\n- M1: unresolved (lib/calc.mjs:1, requirement)\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 const second=await f.run([]);assert.equal(second.exitCode,0,second.stdout);
 const secondRun=lastRun(),notes=f.launches()[1].input.split('## 再確認1の前の親の記載').at(-1).split('## ASC ')[0];
 assert(notes.includes(firstRun.status.targetHead),'the warning section names the reviewed correction base');
 assert.match(notes,/lib\/calc\.mjs:5 正規表現 \/c\+\$\//);assert.match(notes,/消失、解消の判断.*\/a\+\$\//);
 assert.doesNotMatch(notes,/lib\/calc\.mjs:4 正規表現 \/b\+\$\//, 'unchanged warning is not repeated in the correction scope');
 const current=JSON.parse(fs.readFileSync(fileOf(secondRun),'utf8'));assert.equal(current.complete,true);assert.equal(current.items.length,2);assert.equal(current.head,secondRun.status.targetHead);
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base).complete,true);
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,'a'.repeat(40)),null,'a different merge base cannot support absence');
 const {digest,...stored}=current;
 fs.writeFileSync(fileOf(secondRun),JSON.stringify({...stored,items:[],digest}));
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base),null,'the stored warning checksum detects a changed observation');
 const wrongReview={...stored,statusHashes:['0'.repeat(64)]};
 fs.writeFileSync(fileOf(secondRun),JSON.stringify({...wrongReview,digest:sha256(JSON.stringify(wrongReview))}));
 assert.equal(reviewRunModule.priorDesignSnapshot(secondRun,current.base),null,'even a consistent checksum cannot substitute a different review identity');
 // A missing advisory sidecar is the legacy case. Even though the new diff removes a warning, no absence is claimed.
 fs.rmSync(fileOf(secondRun));
 f.commit('lib/calc.mjs',changed.replace('/c+$/','/^c+$/'));
 f.review('## ASC findings\n- M1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const final=await f.run([]);assert.equal(final.exitCode,0,final.stdout);
 const finalNotes=f.launches()[2].input.split('## 再確認2の前の親の記載').at(-1).split('## ASC ')[0];
 assert.match(finalNotes,/比較は未確認/);assert.doesNotMatch(finalNotes,/消失、解消の判断/);
 assert.equal(f.launches().length,3,'one review per HEAD; the optional warning record never gates it');
});

test('#2326: --pre-commit refuses the default branch, the base\'s branch and a detached HEAD before the test',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const run=()=>runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.root});
 const head=()=>git(f.repo,'rev-parse','HEAD'),edit=()=>{fs.mkdirSync(path.join(f.repo,'lib'),{recursive:true});fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),`export const add=(a,b)=>b+a+${Math.random()};\n`);};
 git(f.repo,'checkout','-q','main');edit();let h=head();
 const onMain=await run();assert.equal(onMain.exitCode,2,onMain.stdout);assert.match(onMain.stdout,/branch（main）.*commitしない/);assert.equal(head(),h);
 fs.rmSync(path.join(f.repo,'lib'),{recursive:true,force:true});git(f.repo,'checkout','-q','--','.');git(f.repo,'checkout','-q','--detach','feature');edit();h=head();
 const detached=await run();assert.equal(detached.exitCode,2,detached.stdout);assert.match(detached.stdout,/branchでない/);assert.equal(head(),h);
 assert.equal(f.testRuns(),0,'stopped before the test');
 git(f.repo,'checkout','-q','--','.');git(f.repo,'checkout','-q','feature');edit();
 const ok=await run();assert.equal(ok.exitCode,0,ok.stdout);
});

test('#2326: after a review with a Medium open, the next command is the chain with git -C and a message file',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const r=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'fix: x'});
 assert.equal(r.exitCode,0,r.stdout);
 const q=shellArg(f.repo);
 assert.equal(r.stdout.split('\n').at(-1),`ASC review-run: 未解決: M1。完了ではない。次の1つ: node /pkg/bin/asc-v05.mjs review-run ${q} --pre-commit && git -C ${q} add -A && git -C ${q} commit -F '${MESSAGE_PLACEHOLDER}' && node /pkg/bin/asc-v05.mjs review-run ${q}`);
});

test('--pre-commit chain: a failing test or a test that changes the tree ends the chain before the commit',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const before=git(f.repo,'rev-parse','HEAD');
 fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');f.failTests(true);
 const failed=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(failed.exitCode,2,failed.stdout);assert.deepEqual(failed.ran,['review-run --pre-commit'],'the chain ended at the test');
 assert.equal(git(f.repo,'rev-parse','HEAD'),before,'no commit');
 assert.match(git(f.repo,'status','--porcelain'),/src\/api\/route\.mjs/,'the change stays uncommitted');
 assert.match(failed.stdout,/が失敗した（exit 1）。commitしていない。Reviewerを起動していない。落ちたtest: ✖ add keeps strings \(1ms\)。直して同じ命令を実行する。log: /);assert.equal(failed.stdout.split('commitしていない').length,2,'said once');
 assert.equal(f.launches().length,0);
 const g=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 const head=git(g.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(g.repo,'src/api/route.mjs'),'export const route=2;\n');
 const writer=`${JSON.stringify(process.execPath)} -e ${JSON.stringify("require('fs').writeFileSync('out.txt','x');console.log('ℹ tests 1')")}`;
 const changed=await runReviewRun([g.repo,'--base','main','--request-file',g.requestFile,'--test-command',writer,'--pre-commit'],{...g.deps,cwd:g.repo});
 assert.equal(changed.exitCode,2,changed.stdout);assert.equal(git(g.repo,'rev-parse','HEAD'),head,'no commit');
 assert.match(changed.stdout,/作業treeの内容が変わった。testした内容とcommitする内容が違うので止めた。commitしていない/);
 assert.equal(g.launches().length,0);
 // CodeRabbit on #2335: a test that switches to main at the same HEAD (the tree unchanged) ends the chain as well.
 const h=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 fs.writeFileSync(path.join(h.repo,'src/api/route.mjs'),'export const route=2;\n');
 const switcher=`${JSON.stringify(process.execPath)} -e ${JSON.stringify("require('child_process').execFileSync('git',['checkout','-q','-B','main']);console.log('ℹ tests 1')")}`;
 const switched=await runReviewRun([h.repo,'--base','main','--request-file',h.requestFile,'--test-command',switcher,'--pre-commit'],{...h.deps,cwd:h.repo});
 assert.equal(switched.exitCode,2,switched.stdout);assert.match(switched.stdout,/branch（main）/);assert.match(switched.stdout,/testの後に確かめた/);
});

// The test before the commit is the one the committed path runs: none for a docs-only change (light), and a change to
// code (normal since #2179 re-check M3) runs its declared test once (the review takes the run on the same tree).
test('--pre-commit chain: a light docs-only change needs and runs no test; a change to code runs its declared test once and is reviewed; a docs-only change that goes normal is tested before its commit',async t=>{
 for(const testCommand of [false,true]){
  const f=setup(t,{testCommand});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
  const head=git(f.repo,'rev-parse','HEAD');git(f.repo,'reset','-q','--hard','main');
  fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n\nmore\n');
  const docs=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps,{msg:'docs: readme'});
  assert.equal(docs.exitCode,0,docs.stdout);assert.notEqual(git(f.repo,'rev-parse','HEAD'),head);
  assert.equal(git(f.repo,'log','-1','--format=%s'),'docs: readme');assert.match(docs.stdout,/^ASC risk-check: path=light/m);
  assert.equal(f.testRuns(),0,`docs only, declared test ${testCommand}: no test run`);assert.equal(f.launches().length,0);
 }
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 fs.writeFileSync(path.join(g.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const code=await runChain(chainFor(g,{args:` --base main --request-file ${shellArg(g.requestFile)}`}),g.deps);
 assert.equal(code.exitCode,0,code.stdout);assert.doesNotMatch(code.stdout,/path=light/);assert.equal(g.launches().length,1,'code is reviewed');
 assert.equal(g.testRuns(),1,'the declared test ran once (before the commit), not again after it');
 const h=setup(t,{testCommand:true});fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);h.failTests(true);
 git(h.repo,'reset','-q','--hard','main');const head=git(h.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(h.repo,'README.md'),'# r\n'+'line\n'.repeat(60));
 const big=await runChain(chainFor(h,{args:` --base main --request-file ${shellArg(h.requestFile)}`}),h.deps);
 assert.equal(big.exitCode,2,big.stdout);assert.equal(git(h.repo,'rev-parse','HEAD'),head,'no commit');assert.equal(h.testRuns(),1);
 assert.match(big.stdout,/commitしていない。Reviewerを起動していない。落ちたtest/);assert.equal(h.launches().length,0);
});

test('--pre-commit: without a test to run it stops; with nothing to commit it stops too (an open Medium: the edit failed; else the review without a commit is named)',async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const head=git(f.repo,'rev-parse','HEAD');fs.writeFileSync(path.join(f.repo,'src/api/route.mjs'),'export const route=2;\n');
 const none=await runReviewRun([f.repo,'--base','main','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(none.exitCode,2,none.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 assert.match(none.stdout,/--test-command '<testの命令>'を付ける.*commitしていない/);
 // The chain (M1 open), then the printed chain again with nothing to commit: the fix did not reach the tree.
 const first=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)} --test-command ${shellArg(f.given)}`}),f.deps);assert.equal(first.exitCode,0,first.stdout);
 assert.equal(f.launches().length,1);
 const last=first.stdout.split('\n').at(-1);assert.equal(last,`ASC review-run: 未解決: M1。完了ではない。次の1つ${chainFor(f)}`);
 const again=await runChain(last,f.deps);
 assert.equal(again.exitCode,2,again.stdout);assert.match(again.stdout,/commitする変更が無い。.*Medium 1件が未解決のまま、HEADも変わっていない/);
 assert.equal(f.launches().length,1,'no launch');
 // A clean tree and no open finding: the chain stops before `git commit` (which would fail) and names the plain call.
 const c=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(c.requestFile,'原文');c.review(CLEAN);
 const clean=await runReviewRun([c.repo,'--base','main','--request-file',c.requestFile,'--test-command',c.given,'--pre-commit'],{...c.deps,cwd:c.repo});
 assert.equal(clean.exitCode,2,clean.stdout);assert.equal(c.launches().length,0);
 const plain=/commitせずに次を実行する: (node .*)$/m.exec(clean.stdout)?.[1];assert(plain&&!plain.includes('--pre-commit'),clean.stdout);
 const reviewed=await runReviewRun(commandWords(`: ${plain}`),c.deps);assert.equal(reviewed.exitCode,0,reviewed.stdout);assert.equal(c.launches().length,1);
});

// #2179 (merge of feature/2179-review-run-commit into #2313): the commit is printed in one form only (commitChain), and
// a route a later call refuses is never printed.
test('splitChain splits a printed chain at && outside quotes only (CodeRabbit on 3fc827db8)',()=>{
 assert.deepEqual(splitChain("node /c.mjs review-run '/t/a && b' --pre-commit && git add -A && git commit -m '<msg>'"),["node /c.mjs review-run '/t/a && b' --pre-commit",'git add -A',"git commit -m '<msg>'"]);
 assert.deepEqual(splitChain("node /c.mjs review-run '/t/it'\\''s && x' && git add -A"),["node /c.mjs review-run '/t/it'\\''s && x'",'git add -A']);
});

test('one form of the commit: every printed commit command is commitChain (or the risk-check route of another Host), its git bound to the worktree with -C (#2326)',async()=>{
 const {commitChain}=await import('../src/guidance-section.mjs');
 const dir=fileURLToPath(new URL('../src/',import.meta.url));
 const code=file=>fs.readFileSync(path.join(dir,file),'utf8').split('\n').filter(line=>!/^\s*(?:\/\/|\*|\/\*\*)/.test(line));
 const sites=[];
 for(const file of fs.readdirSync(dir).filter(n=>n.endsWith('.mjs')))for(const line of code(file)){
  // #2326: no chain prints a git add or commit without -C after --pre-commit (it would act on the shell's checkout).
  assert.doesNotMatch(line,/--pre-commit && git (?:add|commit)\b/,`${file}: a git add or commit without -C after --pre-commit`);
  if(/&& git -C \S+ commit -F/.test(line))sites.push(file);
 }
 assert.deepEqual(sites.sort(),['edit-context.mjs','review-run.mjs','review-run.mjs'],'the shape in review-run (usage, COMMIT_CHAIN_SHAPE) and the refusal of the hook (commitChainDecision); commitChain is checked below');
 const shape=/const COMMIT_CHAIN_SHAPE="([^"]+)"/.exec(fs.readFileSync(path.join(dir,'review-run.mjs'),'utf8'))[1];
 assert.equal(commitChain('/c.mjs','/w',{platform:'linux'}).replaceAll('node /c.mjs review-run /w','review-run <worktree>').replaceAll('git -C /w ','git -C <worktree> '),shape,'the shape printed in stops is commitChain\'s');
 // #2313 (real Host, headless, 4 of 4 refused): no `cd` in the chain; #2326: none is needed, each git names the worktree.
 assert.equal(commitChain('/c.mjs','/w',{platform:'linux'}),"node /c.mjs review-run /w --pre-commit && git -C /w add -A && git -C /w commit -F '<commit messageのfile（worktreeの外）>' && node /c.mjs review-run /w");
 for(const file of ['guidance-section.mjs','review-run.mjs','edit-context.mjs','host-session.mjs'])for(const line of code(file))assert.doesNotMatch(line,/cd \$\{[^}]*\} && [^`]*git commit|cd <w[a-z]*> && [^`]*git commit/,`${file}: a cd before the git commit in one call`);
 // The documents that give the Claude Code chain print it without a cd and with git -C after --pre-commit.
 const repo=path.dirname(dir),docs=['v05/USAGE.md',...fs.readdirSync(path.join(repo,'skills/asc'),{recursive:true}).filter(n=>n.endsWith('.md')).map(n=>path.join('skills/asc',n))];
 assert(docs.includes(path.join('skills/asc','SKILL.md'))&&docs.includes(path.join('skills/asc','references','host-session.md')),docs.join(','));
 for(const doc of docs)for(const span of fs.readFileSync(path.join(repo,doc),'utf8').match(/`[^`\n]+`/g)??[]){
  assert.doesNotMatch(span,/\bcd [^`]*&& [^`]*git commit/,`${doc}: a cd before the git commit in one call: ${span}`);
  assert.doesNotMatch(span,/--pre-commit && git (?:add|commit)\b/,`${doc}: a git add or commit without -C after --pre-commit: ${span}`);
 }
 // worktree-execution.mjs keeps `cd <wt> && git commit` for another Host only: the Claude Code branch uses commitChain.
 const we=code('worktree-execution.mjs'),from=we.findIndex(line=>/return `編集と同じBashの末尾に続けて/.test(line));
 assert(from>=0,'the Claude Code branch of nextCommand');
 const claudeBranch=we.slice(from,we.findIndex((line,i)=>i>from&&/^\}/.test(line))).join('\n');
 assert.doesNotMatch(claudeBranch,/\$\{commit\}|cd \$\{|git commit -m|&& git /,'no cd and no git commit of its own in the Claude Code branch (commitChain writes the chain)');
});

test('no refused route is printed: with a Medium open, no printed command carries --restart or --commit, and the fix is the chain',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const outs=[(await f.run(['--request-file',f.requestFile])).stdout];
 // Nothing to commit (--pre-commit), another --base, and --restart itself: each stop with the Medium open.
 outs.push((await runReviewRun([f.repo,'--pre-commit'],{...f.deps,cwd:f.repo})).stdout);
 outs.push((await runReviewRun([f.repo,'--base','feature','--test-command',f.given],f.deps)).stdout,(await f.run(['--restart','--request-file',f.requestFile])).stdout);
 const commands=outs.join('\n').split('\n').filter(line=>new RegExp(`node ${W} review-run `).test(line));
 assert(commands.length>=2,outs.join('\n'));
 for(const line of commands){
  const printed=line.slice(line.indexOf('node '));
  assert.doesNotMatch(printed,/--restart|--commit\b/,line);
  if(/git (?:-C \S+ )?commit/.test(printed))assert.match(printed,new RegExp(`^node ${W} review-run ${W}.* --pre-commit && git -C ${W} add -A && git -C ${W} commit -F '<commit messageのfile（worktreeの外）>' && node ${W} review-run `),line);
 }
 assert.match(outs[0].split('\n').at(-1),new RegExp(`次の1つ: node ${W} review-run ${W} --pre-commit && git -C ${W} add -A && git -C ${W} commit -F '<commit messageのfile（worktreeの外）>' && node ${W} review-run ${W}$`));
});

// --- CodeRabbit 5th on cddaf73c3 ---
const unreadableSkip=process.platform==='win32'||process.getuid?.()===0;
test('CodeRabbit 5th (review-run:108): a run that cannot be read is a broken record, not an empty run',{skip:unreadableSkip&&'permissions are not enforced here'},async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const review=path.join(stateOf(f),'001','review');
 try{
 fs.chmodSync(review,0o000);
 const [run]=reviewRuns(stateOf(f));
 assert.equal(run.state,'broken',JSON.stringify(run));assert.match(run.problem,/cannot be read \(EACCES\)/);
 // The Medium of 001 is not read as "nothing open": openChain stops (merge-check uses it too).
 assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN');
 }finally{fs.chmodSync(review,0o700);}
});

test('CodeRabbit 5th (review-run:165): a re-check whose earlier link was lost is not shown again as submittable',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await runReviewRun([f.repo],f.deps);assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2);
 const again=await runReviewRun([f.repo],f.deps);assert.equal(again.exitCode,0,again.stdout);
 // The first review's result is lost: the re-check alone is not evidence merge-check takes.
 fs.rmSync(path.join(stateOf(f),'001','review','result.txt'));
 const lost=await runReviewRun([f.repo],f.deps);
 assert.equal(lost.exitCode,2,lost.stdout);assert.equal(f.launches().length,2,'nothing launched');
 assert.match(lost.stdout,/前回のレビューの記録（.*002.*）を使えない（the chain of reviews it continues cannot be used: .*001.*）/);
 assert(!lost.stderr.includes('許可されたDraft PR提出'),'no submission rules');
});

test('CodeRabbit 5th (review-run:593): --restart --pre-commit after a record runs the test of the full review before the commit, also for a docs-only change',async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 git(f.repo,'reset','-q','--hard','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n'+'line\n'.repeat(60));git(f.repo,'commit','-qam','docs: long');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 // Back to a small docs change (light by itself), with the base's declared test failing now.
 git(f.repo,'reset','-q','--hard','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n\nmore\n');f.failTests(true);
 const head=git(f.repo,'rev-parse','HEAD'),runs=f.testRuns();
 const pre=await runReviewRun([f.repo,'--base','main','--restart','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,2,pre.stdout);assert.match(pre.stdout,/失敗した/,pre.stdout);assert.equal(f.testRuns(),runs+1,'the test ran before the commit');
 assert.match(pre.stdout,/commitしていない。Reviewerを起動していない。落ちたtest/);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 // (A docs-only change without a record still skips it: the light docs-only case of the --pre-commit chain test above.)
});

test('CodeRabbit 5th (asc-v05:289): a light verdict whose record cannot be written stays light and says so on stderr',{skip:unreadableSkip&&'permissions are not enforced here'},async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'});
 const state=stateOf(f);fs.mkdirSync(state,{recursive:true});fs.chmodSync(state,0o500);
 try{
 const result=await f.run([]);
 assert.equal(result.exitCode,0,result.stdout);assert.match(result.stdout,/^ASC risk-check: path=light/);
 assert.match(result.stderr,/判定はlight（独立レビュー不要）のまま。ただし終了時のhookが読む記録（.*light\.json）を書けなかった/);
 const cli=spawnSync(process.execPath,[CLI,'risk-check',f.repo,'--base','main'],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);assert.match(cli.stdout,/path=light/);assert.match(cli.stderr,/終了時のhookが読む記録（.*light\.json）を書けなかった/);
 }finally{fs.chmodSync(state,0o700);}
 const ok=spawnSync(process.execPath,[CLI,'risk-check',f.repo,'--base','main'],{encoding:'utf8'});
 assert.doesNotMatch(ok.stderr,/書けなかった/);assert(fs.existsSync(path.join(state,LIGHT_FILE)));
});

test('CodeRabbit 5th (host-session:877): a review started with --host claude keeps it in every command of the chain',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,'--host','claude']);assert.equal(first.exitCode,0,first.stdout);
 const lines=first.stdout.split('\n'),fix=lines.at(-1),dispute=lines.find(l=>l.includes('成立しない'));
 for(const line of [fix,dispute]){const calls=chainOf(line).filter(p=>p.startsWith('node '));assert.equal(calls.length,2,line);for(const call of calls)assert(shellWords(call).includes('--host'),line);}
 const result=fs.readFileSync(path.join(stateOf(f),'001','review','result.txt'),'utf8'),note=result.split('\n').find(l=>l.startsWith('ASCの是正'));
 const calls=chainOf(note).filter(p=>p.startsWith('node '));assert.equal(calls.length,2,note);for(const call of calls)assert(call.includes(' --host claude'),note);
 // Without --host the commands have none (inside Claude Code it is not needed).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert(!(await g.run(['--request-file',g.requestFile])).stdout.includes('--host'));
});

test('CodeRabbit 5th (review-run:1173): a --test-command a re-check adopted runs before the next re-check, the first binding unchanged',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile,'--no-test','testが無い'])).exitCode,0);
 fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// add keeps numbers\n');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix with a test');
 const r1=await runReviewRun([f.repo,'--test-command',f.given],f.deps);assert.equal(r1.exitCode,0,r1.stdout);assert.equal(f.launches().length,2);
 const runs=f.testRuns();
 // The printed fix (no --test-command): the adopted command runs before the commit, and the re-check launches.
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b)+0;\n');
 f.review('## ASC findings\n- M1: resolved\n- L1: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const r2=await runChain(r1.stdout.split('\n').at(-1),f.deps);
 assert.equal(r2.exitCode,0,r2.stdout);assert.equal(f.testRuns(),runs+1,'the adopted test ran once');assert.equal(f.launches().length,3);
 const binding=JSON.parse(fs.readFileSync(path.join(stateOf(f),'001','binding.json'),'utf8'));
 assert.equal(binding.test,null,'the first binding is not changed');
});

test('CodeRabbit 5th (merge-check:266): the record of earlier reviews is read only from the worktree the first review ran in',async t=>{
 const {openRecord}=await import('../src/merge-check.mjs');
 const f=setup(t),wt=path.join(f.repo,'.worktrees','x'),moved=path.join(f.root,'moved');
 git(f.repo,'worktree','add','-q','-b','x',wt);
 const gitDir=fs.realpathSync(git(wt,'rev-parse','--absolute-git-dir'));
 const statuses=[[{gitDir}],[{outputDir:path.join(gitDir,'asc-review','001','review')}]];
 for(const s of statuses)assert.equal(openRecord([wt],s),null,'the same worktree: its record is read (nothing open)');
 assert.equal(openRecord([wt],[{outputDir:path.join(f.root,'elsewhere','review')}]),null,'an output directory elsewhere names no Git directory: as before');
 // Moved away, and an empty directory left at its path inside the parent: Git gives the parent's Git directory.
 git(f.repo,'worktree','move',wt,moved);fs.mkdirSync(wt,{recursive:true});
 assert.notEqual(fs.realpathSync(git(wt,'rev-parse','--absolute-git-dir')),gitDir);
 for(const s of statuses)assert.throws(()=>openRecord([wt],s),/is now the worktree of .*, not of .* where the first review ran \(the reviewed worktree was moved or replaced\)/);
});

test('CodeRabbit 5th (host-session:1142): review-run asks host-session for a clean tree at the HEAD it verified',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const seen=[];
 const r=await f.run(['--request-file',f.requestFile],{runHostSession:options=>{seen.push(options);return f.deps.runHostSession(options);}});
 assert.equal(r.exitCode,0,r.stdout);assert.equal(seen.length,1);
 assert.equal(seen[0].expectClean,true);assert.equal(seen[0].expectHead,git(f.repo,'rev-parse','HEAD'));
});

// #2313 (CodeRabbit 4th on 4098d42f9, review-run:177, in the shape of the record since 89b165340): two re-checks of the
// same review in one worktree's record. The newer one is clean, the older one left a Medium: the chain is not read from
// the newer one alone ("nothing open"); openChain, the launch of a new first review and merge-check stop on it.
test('#2313 (CR4 review-run:177): two re-checks of the same review, the older leaving a Medium and the newer clean: openChain, the launch and merge-check stop',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(INITIAL);await f.run(['--request-file',f.requestFile]);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const first=path.join(stateOf(f),'001','review'),promptFile=path.join(stateOf(f),'001','request.md');
 const recheck=async(n,review)=>{f.review(review);await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name',`repo 再確認 ${n}`,'--previous-review',first,'--prompt-file',promptFile,'--output-dir',path.join(stateOf(f),n,'review')]));};
 await recheck('002','## ASC findings\n- M1 add ignores strings: resolved\n- M9 Number breaks callers\nASC-REVIEW high=0 medium=1 low=0\n');
 await recheck('003','## ASC findings\n- M1 add ignores strings: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 assert.deepEqual(reviewRuns(stateOf(f)).map(run=>run.state),['ok','ok','ok'],'both re-checks completed');
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_AMBIGUOUS'&&/2 re-checks of the same review/.test(error.message));
 // (CodeRabbit on 3fc827db8, merge-check:277) The state directory a caller found is the one read; a caller that knows
 // the target is in Git gets a stop, not "nothing open", when the Git query fails.
 const away=path.join(f.root,'not-git');fs.mkdirSync(away);
 assert.throws(()=>openChain(away,{stateDir:stateOf(f)}),error=>error.code==='ASC_CHAIN_UNREADABLE'&&/Git common directory/.test(error.message));
 assert.equal(openChain(away),null,'not in Git and not required: no record');
 assert.throws(()=>openChain(away,{required:true}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launched=f.launches().length;
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 新しい初回','--prompt-file',f.requestFile,'--diff-base','main','--output-dir',path.join(f.root,'fresh')])),/2 re-checks of the same review/);
 assert.equal(f.launches().length,launched,'no Reviewer launched');
 const {openRecord}=await import('../src/merge-check.mjs');
 assert.throws(()=>openRecord([f.repo]),/2 re-checks of the same review/);
 // The review-run chain itself does not continue from either one.
 const next=await f.run(['--request-file',f.requestFile]);
 assert.equal(next.exitCode,2,next.stdout);assert.match(next.stdout,/同じレビューへの再確認が2件/);assert.equal(f.launches().length,launched);
 // (PR #2313 initial review part-03 L1) The stop names the way on that the next call takes: move one re-check out, not
 // --restart (host-session's openChain refuses it with ASC_CHAIN_AMBIGUOUS). With --restart it stops the same way.
 for(const args of [['--request-file',f.requestFile],['--request-file',f.requestFile,'--restart']]){
  const r=await f.run(args);
  assert.equal(r.exitCode,2,r.stdout);assert.doesNotMatch(r.stdout,/--restart/,args.join(' '));
  assert.match(r.stdout,/同じレビューへの再確認が2件/);assert.match(r.stdout,/外へ移し/);assert.equal(f.launches().length,launched);
 }
});

test('#2326 (review L3): commitBranchStop names a base other than main, master and the remote\'s default branch',()=>{
 const root=tempDir('asc-2326-l3-'),repo=path.join(root,'r'),g=(...a)=>{const r=spawnSync('git',['-C',repo,...a],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 fs.mkdirSync(repo);g('init','-q','-b','trunk');g('config','user.email','t@example.invalid');g('config','user.name','t');
 fs.writeFileSync(path.join(repo,'a'),'1');g('add','a');g('commit','-q','-m','a');
 for(const b of ['develop','master','work','prod'])g('branch',b);
 g('update-ref','refs/remotes/origin/prod',g('rev-parse','HEAD'));g('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/prod');
 fs.writeFileSync(path.join(repo,'.git','config'),fs.readFileSync(path.join(repo,'.git','config'),'utf8')+'[remote "origin"]\n\turl = /nowhere\n');
 const at=(branch,base)=>{g('checkout','-q',branch);return commitBranchStop(repo,base);};
 assert.match(at('develop','origin/develop')??'',/branch（develop）/,'the base\'s branch');
 assert.match(at('master','origin/develop')??'',/branch（master）/,'master');
 assert.match(at('prod','origin/develop')??'',/branch（prod）/,'the remote\'s default branch');
 assert.equal(at('work','origin/develop'),null,'a work branch');
 // CodeRabbit on #2335: a tag named like the branch does not hide it (symbolic-ref --short would say heads/master).
 g('tag','master');
 assert.match(at('master','origin/develop')??'',/branch（master）/,'master with a tag of the same name');
 g('branch','origin/develop','refs/heads/master');
 g('update-ref','refs/remotes/origin/develop',g('rev-parse','HEAD'));
 g('symbolic-ref','HEAD','refs/heads/origin/develop');
 assert.match(commitBranchStop(repo,'origin/develop')??'',/branch（origin\/develop）/,'a local branch with a remote-shaped name');
 assert.equal(at('develop','refs/heads/origin/develop'),null);
 const remote='another\u00a0';g('remote','add',remote,'/nowhere');g('update-ref',`refs/remotes/${remote}/develop`,g('rev-parse','HEAD'));
 assert.match(at('develop',`refs/remotes/${remote}/develop`)??'',/branch（develop）/);
});

// ---- #2324: what a review of the branch left open is carried by a new first review also from another worktree, from
// an output directory outside the worktree's review-run record, and as a split review; merge-check refuses evidence that
// neither continues nor carried it. Another branch's findings are not mixed in, and a lost record is not "resolved". ----
const CARRY_SECTION=/## ASC open findings of an earlier review of this work[\s\S]*M1 add ignores strings/;
const hostReview=async(f,target,out,name='repo 初回',extra=[],overrides={})=>{const {sessionOptions}=await import('../src/host-session.mjs');return f.deps.runHostSession({...sessionOptions(['claude',target,'--name',name,'--prompt-file',f.requestFile,'--diff-base','main','--output-dir',out,...extra]),...overrides});};
const claimArgs=hashes=>hashes.flatMap(hash=>['--claim-legacy-review',hash]);
const withoutCarried=entries=>entries.map(entry=>({...entry,status:{...entry.status,review:{...entry.status.review,carried:undefined}}}));
for(const [high,medium,text,marker] of [[0,1,INITIAL,'M1 add ignores strings'],[1,0,'## ASC findings\n- H1 required correction\nASC-REVIEW high=1 medium=0 low=0\n','H1 required correction']])test(`#2324: findings High ${high} Medium ${medium} carry from a different worktree and evidence without them is refused`,async t=>{
 const {openRecord}=await import('../src/merge-check.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(text);
 const first=path.join(f.root,'w1-review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const original=loadReviewStatus([first]);
 // The first worktree leaves the branch; another worktree takes it (one branch is checked out in one worktree at a time).
 git(f.repo,'checkout','-q','--detach');const w2=path.join(f.root,'w2');git(f.repo,'worktree','add','-q',w2,'feature');
 const open=openRecord([w2],[{}],[]);
 assert(open,'the other worktree owes the findings');assert.equal(open.high,high);assert.equal(open.medium,medium);
 assert.deepEqual(open.statusSha256,original.map(entry=>entry.statusSha256));
 f.review(CLEAN);const out=path.join(f.root,'w2-review');
 assert.equal((await hostReview(f,w2,out)).status,'completed');
 assert(f.launches().at(-1).input.includes('## ASC open findings of an earlier review of this work')&&f.launches().at(-1).input.includes(marker));
 const entries=loadReviewStatus([out]),chain=verifyEvidenceChain(entries);assert(chain.ok,chain.reason);
 assert.equal(carriedProblem(chain.initial.items,entries,open),null,'it took them over');
 assert.deepEqual(entries[0].status.review.carried.statusSha256,open.statusSha256);
 assert.match(carriedProblem(withoutCarried(entries),entries,open),new RegExp(`left High ${high} and Medium ${medium} open, and the evidence neither continues that chain nor took those findings over`));
 assert.equal(openRecord([w2],entries.map(entry=>entry.status),[]),null,'the clean review that carried it resolved it');
});
test('#2340: surviving worktree review remains owed when the shared ledger is lost',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 git(f.repo,'checkout','-q','--detach');const w2=path.join(f.root,'w2');git(f.repo,'worktree','add','-q',w2,'feature');
 fs.rmSync(path.join(f.repo,'.git','asc-review-open'),{recursive:true,force:true});
 fs.rmSync(path.join(f.repo,'.git','asc-review-expected'),{recursive:true,force:true});
 assert.equal(openChain(w2)?.medium,1);
});
test('#2324: given a Medium left in an output directory outside the record, when that directory is gone, then it is still owed and carried, not resolved',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const prior=path.join(f.root,'prior-clean');assert.equal((await hostReview(f,f.repo,prior)).status,'completed');
 const oldPass=loadReviewStatus([prior]);f.review(INITIAL);
 const ext=path.join(f.root,'outside','first');
 assert.equal((await hostReview(f,f.repo,ext)).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1,'the review outside the record is owed');
 const stopped=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(stopped.exitCode,2);assert.match(stopped.stdout,/--restartを受け付けない/);
 fs.rmSync(ext,{recursive:true,force:true});
 const open=openChain(f.repo);assert.equal(open?.medium,1,'a lost output directory is not a resolution');assert.match(open.results.join('\n'),/M1 add ignores strings/);
 f.review(CLEAN);const out=path.join(f.root,'outside','second');
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 assert.match(f.launches().at(-1).input,CARRY_SECTION,'carried from the record of the branch');
 const entries=loadReviewStatus([out]);
 assert.deepEqual(entries[0].status.review.carried.statusSha256,open.statusSha256);
 assert.equal(carriedProblem(verifyEvidenceChain(entries).initial.items,entries,open),null);
 assert.equal(openChain(f.repo),null);
 // If the successor proof is lost, the prior record remains available and older evidence cannot bypass it.
 fs.rmSync(out,{recursive:true,force:true});
 assert.deepEqual(openChain(f.repo).statusSha256,open.statusSha256);
 assert.match(carriedProblem(oldPass,oldPass,openChain(f.repo)),/left High 0 and Medium 1 open/);
});
test('#2340: a path-limited review preserves previous findings until a review covers the whole change',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.commit('lib/other.mjs','export const other=1;\n');
 f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'first'))).status,'completed');
 const owed=openChain(f.repo).statusSha256;
 f.review(CLEAN);
 const limited=path.join(f.root,'limited');
 const options=sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--diff-path','lib/other.mjs','--output-dir',limited]);
 assert.equal((await f.deps.runHostSession(options)).status,'completed');
 assert.equal(verifyEvidenceChain(loadReviewStatus([limited])).ok,false);
 assert.deepEqual(openChain(f.repo).statusSha256,owed);
 const empty=path.join(f.root,'empty');
 const emptyOptions=sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','HEAD','--output-dir',empty]);
 assert.equal((await f.deps.runHostSession(emptyOptions)).status,'completed');
 assert.deepEqual(openChain(f.repo).statusSha256,owed);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'whole'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});
test('#2340 H6 and H12: all local split parts must agree before branch filtering or resolving a predecessor',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'original');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const output=path.join(stateOf(f),'001','review'),entries=loadReviewStatus([output]);assert(entries.length>1);
 const head=git(f.repo,'rev-parse','HEAD'),common=path.dirname(stateOf(f));
 const original=entries.map(entry=>fs.readFileSync(entry.file,'utf8'));
 // Complete a real re-check before altering old evidence, to exercise verifiedLinks as well as run selection.
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 assert.equal((await f.run([])).exitCode,0);
 const successor=statusFile(f,'002'),successorText=fs.readFileSync(successor,'utf8');
 fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});fs.rmSync(path.join(common,'asc-review-expected'),{recursive:true,force:true});
 assert.equal(openChain(f.repo),null,'consistent predecessor and recheck remain resolved');
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs'),retiredIndex=path.join(output,'split.json'),retiredBytes=fs.readFileSync(retiredIndex),list=fs.readdirSync;let removed=false;
 const duringAggregation=t.mock.method(fs,'readdirSync',(dir,...args)=>{
  if(!removed&&String(dir)===ledgerBranchDir(common,'feature')){removed=true;fs.unlinkSync(retiredIndex);}
  return list(dir,...args);
 });
 try{assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');assert.equal(removed,true);}
 finally{duringAggregation.mock.restore();fs.writeFileSync(retiredIndex,retiredBytes);}
 assert.equal(openChain(f.repo),null,'stable legacy chain remains resolved after restoring its split evidence');
 // A legacy split has no persisted plan recording the original named branch.
 // First part belongs elsewhere, while the remaining parts owe findings to feature.
 const planFile=path.join(output,'split-plan.json'),planText=fs.readFileSync(planFile,'utf8');fs.rmSync(planFile);
 const indexFile=path.join(output,'split.json'),indexText=fs.readFileSync(indexFile,'utf8'),legacyIndex=JSON.parse(indexText);delete legacyIndex.split.planSchema;fs.writeFileSync(indexFile,JSON.stringify(legacyIndex));
 const legacy=entries.map(entry=>{const status=structuredClone(entry.status);delete status.diff.split.planSchema;return status;});
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,JSON.stringify({...legacy[index],branch:null,detachedBranches:[index?'feature':'other']}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'broken');
 assert.throws(()=>openChain(f.repo,{head,branches:['feature']}),error=>error.code==='ASC_CHAIN_BROKEN');
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,JSON.stringify({...legacy[index],branch:null,detachedBranches:index?['feature','other']:['other','feature']}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok','association order does not matter in a legacy record');
 assert.equal(openChain(f.repo,{head,branches:['feature']})?.medium,entries.length,'consistent detached parts remain owed');
 fs.writeFileSync(planFile,JSON.stringify({...JSON.parse(planText),branch:null,detachedBranches:['feature','other']}));
 assert.equal(reviewRuns(stateOf(f))[0].state,'ok','association order does not matter against a consistent persisted plan');
 fs.writeFileSync(planFile,planText);assert.equal(reviewRuns(stateOf(f))[0].state,'broken','the original named-branch plan contradicts a detached record');
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,original[index]);fs.writeFileSync(indexFile,indexText);
 const wrong=JSON.parse(original.at(-1));wrong.diff.mergeBase='9'.repeat(40);fs.writeFileSync(entries.at(-1).file,JSON.stringify(wrong));
 // Even when a later re-check names the altered statuses by their exact actual hashes, its inconsistent
  // initial scope cannot prove that those earlier findings have been resolved.
 const altered=entries.map(entry=>({...entry,statusSha256:sha256(fs.readFileSync(entry.file,'utf8'))})),later=JSON.parse(successorText);
 later.review.previous=later.review.previous.map(link=>({...link,statusSha256:altered.find(entry=>path.dirname(entry.file)===link.outputDir).statusSha256}));
 fs.writeFileSync(successor,JSON.stringify(later));
 assert.equal(verifyEvidenceChain([...loadReviewStatus([output]),...loadReviewStatus([successor])]).ok,false);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 for(const [index,entry] of entries.entries())fs.writeFileSync(entry.file,original[index]);fs.writeFileSync(successor,successorText);
 assert.equal(openChain(f.repo),null,'restoring consistent scope restores verified chain resolution');
});
test('#2340: a review resolved in another worktree stays resolved when the branch returns',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(INITIAL);
 const first=path.join(reviewStateDir(f.repo),'001','review');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1);
 git(f.repo,'checkout','-q','--detach');
 const w2=path.join(f.root,'w2');
 git(f.repo,'worktree','add','-q',w2,'feature');
 f.review(CLEAN);
 assert.equal((await hostReview(f,w2,path.join(f.root,'clean'))).status,'completed');
 git(f.repo,'worktree','remove',w2);
 git(f.repo,'checkout','-q','feature');
 assert.equal(openChain(f.repo),null);
 const next=await f.run(['--request-file',f.requestFile]);
 assert.doesNotMatch(next.stdout,/前回レビュー済み/);
});
test('#2340: a valid older linked chain resolves its predecessor without inferring branch ownership',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const a=path.join(stateOf(f),'001','review','status.json'),b=path.join(stateOf(f),'002','review','status.json');
 const first=JSON.parse(fs.readFileSync(a,'utf8')),second=JSON.parse(fs.readFileSync(b,'utf8'));
 delete first.branch;delete first.reviewLedger;delete second.branch;delete second.reviewLedger;
 fs.writeFileSync(a,JSON.stringify(first)+'\n');
 second.review.previous[0].statusSha256=loadReviewStatus([a])[0].statusSha256;
 fs.writeFileSync(b,JSON.stringify(second)+'\n');
 const common=path.dirname(stateOf(f));fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});fs.rmSync(path.join(common,'asc-review-expected'),{recursive:true,force:true});
 assert.equal(verifyEvidenceChain(loadReviewStatus([a,b])).ok,true);
 assert.equal(openChain(f.repo),null);
});
test('#2340 H6/H12: adjacent local retirement requires actual repository ownership and a clean tree',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);
 assert.equal((await f.run([])).exitCode,0);
 const firstFile=statusFile(f,'001'),lastFile=statusFile(f,'002'),first=JSON.parse(fs.readFileSync(firstFile,'utf8')),last=JSON.parse(fs.readFileSync(lastFile,'utf8'));
 delete first.reviewLedger;delete last.reviewLedger;
 fs.writeFileSync(firstFile,JSON.stringify(first)+'\n');last.review.previous[0].statusSha256=loadReviewStatus([firstFile])[0].statusSha256;
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 fs.writeFileSync(lastFile,JSON.stringify(last)+'\n');assert.equal(openChain(f.repo),null);
 const unrelated=setup(t);
 for(const corrupted of [{...last,targetDirectory:unrelated.repo},{...last,review:{...last.review,worktree:{...last.review.worktree,untracked:1}}}]){
  fs.writeFileSync(lastFile,JSON.stringify(corrupted)+'\n');
  assert.equal(openChain(f.repo)?.medium,1,'invalid successor does not retire the earlier local findings');
 }
 fs.writeFileSync(lastFile,JSON.stringify(last)+'\n');assert.equal(openChain(f.repo),null);
});
test('#2340 H11: a verified legacy chain with an external intermediate resolves every earlier review',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n','partial fix');
 f.review('## ASC findings\n- M1 add ignores strings: unresolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n');
 assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 assert.equal((await f.run([])).exitCode,0);
 const first=statusFile(f,'001'),external=path.join(f.root,'external-recheck'),last=statusFile(f,'003');
 fs.renameSync(path.dirname(statusFile(f,'002')),external);
 const middle=path.join(external,'status.json'),legacy=file=>{const status=JSON.parse(fs.readFileSync(file,'utf8'));delete status.reviewLedger;return status;};
 const a=legacy(first),b=legacy(middle),c=legacy(last);
 fs.writeFileSync(first,JSON.stringify(a)+'\n');
 b.outputDir=external;b.review.previous[0].statusSha256=loadReviewStatus([first])[0].statusSha256;
 fs.writeFileSync(middle,JSON.stringify(b)+'\n');
 c.review.previous[0].outputDir=external;c.review.previous[0].statusSha256=loadReviewStatus([middle])[0].statusSha256;
 fs.writeFileSync(last,JSON.stringify(c)+'\n');
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.equal(verifyEvidenceChain(loadReviewStatus([first,middle,last])).ok,true);
 assert.equal(openChain(f.repo),null);
 const launches=f.launches().length;
 const ordinary=await f.run([]);assert.equal(ordinary.exitCode,0,ordinary.stdout);assert.equal(f.launches().length,launches);
 fs.writeFileSync(middle,JSON.stringify({...b,name:'altered evidence'})+'\n');
 assert.equal(openChain(f.repo)?.medium,1,'a broken intermediate does not settle the earlier review');
 const rejected=await f.run([]);assert.equal(rejected.exitCode,2,rejected.stdout);assert.equal(f.launches().length,launches);
 fs.writeFileSync(middle,JSON.stringify(b)+'\n');
 f.review(CLEAN);const restarted=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(restarted.exitCode,0,restarted.stdout);assert.equal(f.launches().length,launches+1);
});
test('#2340 H15: explicitly claimed legacy status retains its original bytes and branch debt',async t=>{
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const file=path.join(first,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 delete status.reviewLedger;delete status.branch;const original=JSON.stringify(status)+'\n';fs.writeFileSync(file,original);
 const common=path.dirname(stateOf(f)),ledger=ledgerBranchDir(common,'feature');
 fs.rmSync(ledger,{recursive:true});fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledger)),{recursive:true});
 const hash=sha256(original);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launches=f.launches().length;await assert.rejects(hostReview(f,f.repo,path.join(f.root,'invalid'),'repo 初回',claimArgs(['a'.repeat(64)])));assert.equal(f.launches().length,launches);
 await assert.rejects(hostReview(f,f.repo,path.join(f.root,'malformed'),'repo 初回',claimArgs(['bad'])));assert.equal(f.launches().length,launches);
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([hash]))).status,'completed');
 assert.deepEqual(loadReviewStatus([replacement])[0].status.review.carried.statusSha256,[hash]);assert.match(f.launches().at(-1).input,CARRY_SECTION);
 assert.equal(openChain(f.repo),null);assert.equal(fs.readFileSync(file,'utf8'),original);
});
test('#2340 H15: explicitly claiming a valid branchless recheck preserves the entire legacy chain',async t=>{
 const {legacyReviewClaim,ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n');assert.equal((await f.run([])).exitCode,0);
 const firstFile=statusFile(f,'001'),lastFile=statusFile(f,'002'),first=JSON.parse(fs.readFileSync(firstFile,'utf8')),last=JSON.parse(fs.readFileSync(lastFile,'utf8'));
 delete first.reviewLedger;delete first.branch;delete last.reviewLedger;delete last.branch;
 fs.writeFileSync(firstFile,JSON.stringify(first)+'\n');last.review.previous[0].statusSha256=loadReviewStatus([firstFile])[0].statusSha256;
 const bytes=JSON.stringify(last)+'\n';fs.writeFileSync(lastFile,bytes);
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const firstHash=sha256(fs.readFileSync(firstFile)),broken={...last,review:{...last.review,previous:[{...last.review.previous[0],outputDir:path.join(f.root,'lost-predecessor')}]}},brokenBytes=JSON.stringify(broken)+'\n';
 fs.writeFileSync(lastFile,brokenBytes);
 assert.throws(()=>openChain(f.repo,{legacyClaims:[firstHash,sha256(brokenBytes)]}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 assert.equal(legacyReviewClaim(f.repo,firstHash),null,'a rejected group must not publish its valid first claim');assert.equal(fs.existsSync(ledgerBranchDir(common,'feature')),false);
 fs.writeFileSync(lastFile,bytes);
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([sha256(bytes)]))).status,'completed');
 assert.deepEqual(loadReviewStatus([replacement])[0].status.review.carried.statusSha256,[sha256(bytes)]);assert.equal(fs.readFileSync(lastFile,'utf8'),bytes);assert.equal(openChain(f.repo),null);
});
test('#2340 H15: a branchless recheck of manual initial parts can be assigned through all exact links',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.commit('lib/extra.mjs','export const extra=1;\n');
 const firstDirs=['lib/calc.mjs','lib/extra.mjs'].map((_,i)=>path.join(f.root,`manual-${i}`));
 for(const [i,file] of ['lib/calc.mjs','lib/extra.mjs'].entries()){
  f.review(i===0?CLEAN:INITIAL);const state=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base','main','--diff-path',file,'--output-dir',firstDirs[i]]));assert.equal(state.status,'completed',JSON.stringify(state.failure));
 }
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n');f.review(INITIAL);
 const terminal=path.join(stateOf(f),'001','review');const state=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',firstDirs[0],'--previous-review',firstDirs[1],'--output-dir',terminal]));assert.equal(state.status,'completed',JSON.stringify(state.failure));
 const firstFiles=firstDirs.map(dir=>path.join(dir,'status.json')),lastFile=path.join(terminal,'status.json');
 for(const file of firstFiles){const status=JSON.parse(fs.readFileSync(file,'utf8'));delete status.branch;delete status.reviewLedger;fs.writeFileSync(file,JSON.stringify(status)+'\n');}
 const last=JSON.parse(fs.readFileSync(lastFile,'utf8'));delete last.branch;delete last.reviewLedger;
 for(const link of last.review.previous)link.statusSha256=sha256(fs.readFileSync(path.join(link.outputDir,'status.json'),'utf8'));
 const bytes=JSON.stringify(last)+'\n';fs.writeFileSync(lastFile,bytes);
 const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.deepEqual(chainStatusFiles({outputDir:terminal}),[...firstFiles,lastFile].map(file=>fs.realpathSync(file)));
 assert.equal(verifyEvidenceChain(loadReviewStatus([...firstFiles,lastFile]),{allowOpenLast:true}).ok,true);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([sha256(bytes)]))).status,'completed');
 assert.deepEqual(loadReviewStatus([replacement])[0].status.review.carried.statusSha256,[sha256(bytes)]);assert.equal(openChain(f.repo),null);assert.equal(fs.readFileSync(lastFile,'utf8'),bytes);
});
test('#2340 H15: explicitly claimed partial legacy recheck keeps its valid predecessor and open part hashes',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60));
 const flaky=path.join(f.root,'claude-flaky'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(flaky,source.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1);}\n fs.appendFileSync("),0o700);
 const result=await f.run([],{runHostSession:options=>runHostSession({...options,executable:flaky,diffMaxBytes:12000})});assert.equal(result.exitCode,2,result.stdout);
 const firstFile=statusFile(f,'001'),first=JSON.parse(fs.readFileSync(firstFile,'utf8'));delete first.branch;delete first.reviewLedger;fs.writeFileSync(firstFile,JSON.stringify(first)+'\n');
 const firstHash=loadReviewStatus([firstFile])[0].statusSha256,root=path.join(stateOf(f),'002','review'),parts=loadReviewStatus([root],{allowIncompleteSplit:true});
 const hashes=[firstHash];for(const entry of parts){if(!entry.status)continue;const status=entry.status;delete status.branch;delete status.reviewLedger;delete status.diff.split.planSchema;status.review.previous[0].statusSha256=firstHash;
  const bytes=JSON.stringify(status)+'\n';fs.writeFileSync(entry.file,bytes);if(status.status==='completed')hashes.push(sha256(bytes));}
 assert(hashes.length>1);const common=path.dirname(stateOf(f));for(const name of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(common,name),{recursive:true,force:true});
 assert.throws(()=>openChain(f.repo,{legacyClaims:hashes}),error=>error.code==='ASC_CHAIN_BROKEN');
 fs.unlinkSync(path.join(root,'split-plan.json'));const indexFile=path.join(root,'split.json'),index=JSON.parse(fs.readFileSync(indexFile,'utf8'));delete index.split.planSchema;fs.writeFileSync(indexFile,JSON.stringify(index)+'\n');
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launches=f.launches().length;await assert.rejects(hostReview(f,f.repo,path.join(f.root,'missing'),'repo 初回',claimArgs(hashes.slice(0,-1)),{diffMaxBytes:12000}));assert.equal(f.launches().length,launches);
 f.review(CLEAN);const replacement=path.join(f.root,'replacement');
 assert.equal((await hostReview(f,f.repo,replacement,'repo 初回',claimArgs([...hashes].reverse()),{diffMaxBytes:12000})).status,'completed');
 const proof=loadReviewStatus([replacement]);assert(proof.length>1);for(const entry of proof)assert.deepEqual([...entry.status.review.carried.statusSha256].sort(),[...hashes].sort());assert.equal(openChain(f.repo),null);
});
test('#2340: legacy findings carried into a full review stay resolved when reopening the worktree record',async t=>{
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(reviewStateDir(f.repo),'001','review');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const file=path.join(first,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 delete status.reviewLedger;
 fs.writeFileSync(file,JSON.stringify(status)+'\n');
 const common=path.dirname(reviewStateDir(f.repo)),ledger=ledgerBranchDir(common,'feature');
 fs.rmSync(ledger,{recursive:true});
 fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledger)),{recursive:true});
 for(const branch of [undefined,'',42]){
  fs.writeFileSync(file,JSON.stringify({...status,branch})+'\n');
  assert.throws(()=>openChain(f.repo),e=>e.code===(branch===undefined?'ASC_CHAIN_UNREADABLE':'ASC_CHAIN_BROKEN'));
 }
 fs.writeFileSync(file,JSON.stringify(status)+'\n');
 assert.equal(openChain(f.repo)?.medium,1);
 f.review(CLEAN);
 const successor=path.join(f.root,'new');
 const rename=fs.renameSync;let markerObserved=false;
 try{
  fs.renameSync=function(from,to){
   if(typeof to==='string'&&to.includes('legacy-resolved-v2')&&!markerObserved){
    markerObserved=true;assert.equal(openChain(f.repo)?.medium,1,'the old record remains owed until the marker is published');
   }
   return rename.call(fs,from,to);
  };
  assert.equal((await hostReview(f,f.repo,successor)).status,'completed');
 }finally{fs.renameSync=rename;}
 assert.equal(markerObserved,true);
 assert.equal(openChain(f.repo),null);
 assert.equal((await hostReview(f,f.repo,path.join(reviewStateDir(f.repo),'002','review'))).status,'completed');
 fs.rmSync(successor,{recursive:true,force:true});
 assert.equal(openChain(f.repo)?.medium,1,'a newer clean local review cannot hide a legacy finding whose resolution proof is gone');
 fs.unlinkSync(path.join(first,'result.txt'));
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN','an unreadable older legacy result cannot disappear behind a new pass');
});
test('#2324: given a split review outside the record with a Medium in each part, then a new first review carries every part, and its clean result resolves it',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const ext=path.join(f.root,'outside','split');
 const first=await hostReview(f,f.repo,ext);assert.equal(first.status,'completed');const count=first.parts.length;assert(count>1);
 const open=openChain(f.repo);assert.equal(open?.medium,count);assert.equal(open.files.length,count);
 f.review(CLEAN);const out=path.join(f.root,'outside','again');const launched=f.launches().length;
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 for(const call of f.launches().slice(launched))assert.match(call.input,CARRY_SECTION,'every part carries them');
 for(const entry of loadReviewStatus([out]))assert.deepEqual([...entry.status.review.carried.statusSha256].sort(),[...open.statusSha256].sort());
 assert.equal(openChain(f.repo),null);
});
test('#2324: a Medium of another branch is not carried, and a review of another branch resolves nothing',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 git(f.repo,'checkout','-qb','other','main');f.commit('lib/other.mjs','export const x=1;\n');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'other-review'))).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1,'owed on its own branch');
 git(f.repo,'checkout','-q','feature');
 git(f.repo,'remote','add','origin','https://github.com/o/r.git');
 git(f.repo,'update-ref','refs/remotes/origin/main',git(f.repo,'rev-parse','main'));
 git(f.repo,'branch','--set-upstream-to=origin/main','feature');git(f.repo,'branch','--set-upstream-to=origin/main','other');
 assert.equal(openChain(f.repo),null,'not on another branch');
 f.review(CLEAN);await hostReview(f,f.repo,path.join(f.root,'feature-review'));
 assert.doesNotMatch(f.launches().at(-1).input,/## ASC open findings of an earlier review/);
 git(f.repo,'checkout','-q','other');assert.equal(openChain(f.repo)?.medium,1,'a review of another branch resolves nothing here');
});
// #2340 review M1: a first review taken on a detached HEAD records no branch (status.branch=null) and carries nothing, so
// only the PR's head branch (merge-check's prBranch, from headRefName) reads what a review of that branch left open.
test('#2340: a renamed branch keeps the open findings of its former name',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'branch','-m','renamed');
 assert.equal(openChain(f.repo)?.medium,1);
 f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'new-name'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});
test('#2301 M2: review-run continues and replays a Git-verified renamed branch, never an ambiguous reused name',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);const first=loadReviewStatus([statusFile(f,'001')])[0];
 git(f.repo,'branch','-m','renamed');const replayOpen=await f.run([]);assert.equal(replayOpen.exitCode,0,replayOpen.stdout);assert.match(replayOpen.stdout,/前回レビュー済み/);assert.equal(f.launches().length,1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);const fixed=await f.run([]);assert.equal(fixed.exitCode,0,fixed.stdout);assert.equal(f.launches().length,2);
 const last=loadReviewStatus([statusFile(f,'002')])[0].status;assert.equal(last.review.kind,'remediation');assert.equal(openChain(f.repo),null);assert.equal(last.branch,'renamed');assert.equal(last.review.previous[0].statusSha256,first.statusSha256);
 git(f.repo,'branch','-m','renamed-again');const replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert.match(replay.stdout,/前回レビュー済み/);assert.equal(f.launches().length,2);
 git(f.repo,'switch','-qc','unrelated');const other=await f.run([]);assert.equal(other.exitCode,2,other.stdout);assert.doesNotMatch(other.stdout,/前回レビュー済み/);assert.equal(f.launches().length,2);git(f.repo,'switch','-q','renamed-again');
 git(f.repo,'branch','feature');const reused=await f.run([]);assert.equal(reused.exitCode,2,reused.stdout);assert.match(reused.stdout,/previously renamed branch name has been reused/);assert.equal(f.launches().length,2);
});
test('#2340: a finding published during verification stops an unapproved fresh review',async t=>{
 const {recordReview}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const result=await f.run(['--request-file',f.requestFile],{runVerification:args=>{
  const verified=runVerification(args);
  recordReview({commonDir:path.dirname(reviewStateDir(f.repo)),branch:'feature',review:{dir:'/concurrent',targetHead:git(f.repo,'rev-parse','HEAD'),files:['/concurrent/status.json'],statusSha256:['a'.repeat(64)],high:0,medium:1,results:[INITIAL]}});
  return verified;
 }});
 assert.equal(result.exitCode,2,result.stdout);assert.equal(f.launches().length,0);
 assert.equal(openChain(f.repo)?.medium,1);
});
test('host-session retains an open finding without a verified scope if a predecessor branch alias changes during publication',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs'),{ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 git(f.repo,'branch','-m','renamed');f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+b;\n');assert.equal((await f.run([])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');const head=git(f.repo,'rev-parse','HEAD'),read=fs.readFileSync,first=statusFile(f,'001');let changed=false;
 const mock=t.mock.method(fs,'readFileSync',(file,...args)=>{
  if(!changed&&String(file)===first){const stack=new Error().stack;if(stack.includes('finalStatusText')&&stack.includes('reviewRetirementChain')&&stack.includes('verifyRetainedSplitSnapshots')){changed=true;git(f.repo,'branch','feature');}}
  return read(file,...args);
 });
 try{
  const out=path.join(f.root,'third'),result=await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',path.dirname(statusFile(f,'002')),'--output-dir',out]));
  assert.equal(result.status,'completed',JSON.stringify(result.failure));assert(changed);
  const dir=ledgerBranchDir(path.dirname(stateOf(f)),'renamed'),record=fs.readdirSync(dir).filter(name=>name.endsWith('.json')).map(name=>JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'))).find(entry=>entry.targetHead===head);
  assert(record);assert.equal(record.scopeBase,undefined);assert.notEqual(record.committedOnly,true);
 }finally{mock.mock.restore();if(changed)git(f.repo,'branch','-D','feature');}
});
test('#2340 M2: completion and same-HEAD replay both refuse submission when another review records open findings',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const result=await f.run(['--request-file',f.requestFile],{runHostSession:async options=>{
  const clean=await f.deps.runHostSession(options);assert.equal(clean.status,'completed');
  f.review(INITIAL);const concurrent=await hostReview(f,f.repo,path.join(f.root,'concurrent'));assert.equal(concurrent.status,'completed');return clean;
 }});
 assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/先行レビューに未解決の指摘/);assert.equal(result.stderr,'');assert.equal(openChain(f.repo)?.medium,1);
 const launches=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert.match(replay.stdout,/先行レビューに未解決の指摘/);assert.equal(replay.stderr,'');assert.equal(f.launches().length,launches);
});
test('#2301 M20: review-run refuses light guidance when external review questions are relevant',async t=>{
 const {rememberQuestionHead}=await import('../src/review-ledger.mjs');const f=setup(t,{file:'docs/guide.md',text:'Guide\n'});fs.writeFileSync(f.requestFile,'原文');
 const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD'),common=path.dirname(stateOf(f));git(f.repo,'branch','other');
 rememberQuestionHead(common,base,'b'.repeat(64),'feature',{count:1,result:'Base question',committedOnly:true});rememberQuestionHead(common,head,'c'.repeat(64),'other',{count:1,result:'Unrelated question',committedOnly:true});
 const light=await f.run([]);assert.equal(light.exitCode,0,light.stdout);assert.match(light.stdout,/path=light/);fs.rmSync(path.join(stateOf(f),LIGHT_FILE),{force:true});
 f.review('## ASC questions\nQ1 Relevant question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');assert.equal((await hostReview(f,f.repo,path.join(f.root,'outside-question'))).status,'completed');const launched=f.launches().length;
 const stopped=await f.run([]);assert.equal(stopped.exitCode,2,stopped.stdout);assert.match(stopped.stdout,/先行レビューの質問があるためlightで提出できない/);assert.equal(stopped.stderr,'');assert.equal(f.launches().length,launched);assert(!fs.existsSync(path.join(stateOf(f),LIGHT_FILE)));
});
test('#2301 M20: single and split rechecks carry questions from the full PR scope, excluding its base',async t=>{
 const {rememberQuestionHead}=await import('../src/review-ledger.mjs');
 for(const split of [false,true]){
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');const base=git(f.repo,'merge-base','main','HEAD'),common=path.dirname(stateOf(f)),initialHead=git(f.repo,'rev-parse','HEAD');
  const baseSource='b'.repeat(64),otherSource='c'.repeat(64);git(f.repo,'branch','other');
  rememberQuestionHead(common,base,baseSource,'feature',{count:1,result:'Base question',committedOnly:true});
  rememberQuestionHead(common,initialHead,otherSource,'other',{count:1,result:'Unrelated question',committedOnly:true});
  f.review('## ASC findings\n- L1 naming\nASC-REVIEW high=0 medium=0 low=1 question=0\n');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
  f.review('## ASC questions\nQ1 Concurrent question at first HEAD\nASC-REVIEW high=0 medium=0 low=0 question=1\n');const concurrent=path.join(f.root,'concurrent-question');assert.equal((await hostReview(f,f.repo,concurrent)).status,'completed');const source=loadReviewStatus([concurrent])[0].statusSha256;
  if(split){const launch=f.deps.runHostSession;f.deps.runHostSession=options=>launch({...options,diffMaxBytes:12000});for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60));}
  else f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');
  f.review(CLEAN);const good=await f.run([]);assert.equal(good.exitCode,0,good.stdout);assert(good.stdout.includes(`asc-question-source r0-${source}-Q1 ${source}`));assert(!good.stdout.includes(baseSource));assert(!good.stdout.includes(otherSource));
  const entries=loadReviewStatus([path.join(stateOf(f),'002','review')]);assert.equal(entries.length>1,split);for(const {status} of entries){assert.equal(status.diff.mergeBase,initialHead);assert.deepEqual(status.review.carriedQuestions.map(q=>q.source),[source]);}
  const launched=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert(replay.stdout.includes(source));assert.equal(f.launches().length,launched);
 }
});
test('completed question reporting remains visible when concurrent findings prevent submission',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const result=await f.run(['--request-file',f.requestFile],{runHostSession:async options=>{const own=await f.deps.runHostSession(options);f.review(INITIAL);assert.equal((await hostReview(f,f.repo,path.join(f.root,'concurrent-findings'))).status,'completed');return own;}});
 const source=loadReviewStatus([statusFile(f,'001')])[0].statusSha256;
 for(const checked of [result,await f.run([])]){assert.equal(checked.exitCode,2);assert(checked.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.equal(checked.stderr,'');}
});

test('#2301 M18: completion and replay stop on a concurrent question until its exact evidence is carried',async t=>{
 const {questionRecordsInRange}=await import('../src/review-ledger.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const args=['--request-file',f.requestFile],head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD');
 const first=await f.run(args);assert.equal(first.exitCode,0,first.stdout);assert.match(first.stderr,/Draft PR提出/);
 const repeat=await f.run([]);assert.equal(repeat.exitCode,0,repeat.stdout);assert.match(repeat.stderr,/Draft PR提出/);
 let source;
 const result=await f.run([...args,'--restart'],{runHostSession:async options=>{
  const clean=await f.deps.runHostSession(options);assert.equal(clean.status,'completed');
  f.review('## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');const output=path.join(f.root,'concurrent-question');
  assert.equal((await hostReview(f,f.repo,output)).status,'completed');source=loadReviewStatus([output])[0].statusSha256;return clean;
 }});
 assert.equal(openChain(f.repo),null,'the concurrent review has a question but no High or Medium finding');
 assert(questionRecordsInRange(f.repo,head,base,['feature']).some(record=>record.source===source));
 assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/先行レビューの質問が今回の証跡鎖に含まれていない/);assert.equal(result.stderr,'');assert.doesNotMatch(result.stdout,/次: 指摘なし/);
 const launches=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert.match(replay.stdout,/先行レビューの質問が今回の証跡鎖に含まれていない/);assert.equal(replay.stderr,'');assert.equal(f.launches().length,launches);
 f.review(CLEAN);const carried=await f.run([...args,'--restart']);assert.equal(carried.exitCode,0,carried.stdout);assert(carried.stdout.includes(`asc-question-source r0-${source}-Q1 ${source}`));assert.equal(carried.stderr,'');assert.doesNotMatch(carried.stdout,/次: 指摘なし/);
 const after=f.launches().length,again=await f.run([]);assert.equal(again.exitCode,0,again.stdout);assert(again.stdout.includes(`asc-question-source r0-${source}-Q1 ${source}`));assert.equal(f.launches().length,after);
});
test('same-HEAD replay refuses a changed terminal review even if the chain itself remains valid',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const initial=await f.run(['--request-file',f.requestFile]);assert.equal(initial.exitCode,0,initial.stdout);
 const file=statusFile(f,'001'),resultFile=path.join(path.dirname(file),'result.txt'),original=fs.readFileSync(file),result=fs.readFileSync(resultFile),launches=f.launches().length;
 const alter=(evidence,verdict)=>({riskCheck:(worktree,base)=>{
  const checked=riskCheck(worktree,base),status=JSON.parse(original);status.review.resultSha256=sha256(evidence);status.review.verdict=verdict;
  fs.writeFileSync(file,JSON.stringify(status)+'\n');fs.writeFileSync(resultFile,evidence);return checked;
 }});
 for(const [evidence,verdict] of [[INITIAL,{high:0,medium:1,low:1}],[`changed\n${CLEAN}`,{high:0,medium:0,low:0}]]){
  const denied=await f.run([],alter(evidence,verdict));assert.equal(denied.exitCode,2,denied.stdout);assert.match(denied.stdout,/合格記録の判定または証跡の一致/);assert.equal(f.launches().length,launches);
  fs.writeFileSync(file,original);fs.writeFileSync(resultFile,result);
 }
 const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert.equal(f.launches().length,launches);
});
test('same-HEAD submission refuses a changed but valid split index and accepts its restoration',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const initial=await f.run(['--request-file',f.requestFile]);assert.equal(initial.exitCode,0,initial.stdout);assert.match(initial.stderr,/許可されたDraft PR提出/);
 const review=path.join(stateOf(f),'001','review'),file=path.join(review,'split.json'),original=fs.readFileSync(file),launches=f.launches().length;
 assert(loadReviewStatus([review]).length>1);
 const denied=await f.run([],{riskCheck:(worktree,base)=>{
  const checked=riskCheck(worktree,base);fs.writeFileSync(file,JSON.stringify({...JSON.parse(original),name:'changed split description'}));
  assert(loadReviewStatus([review]).every(entry=>!entry.error),'the changed index still describes a complete valid review');return checked;
 }});
 assert.equal(denied.exitCode,2,denied.stdout);assert.match(denied.stdout,/合格記録の判定または証跡の一致/);assert(!denied.stderr.includes('merge-check'));
 fs.writeFileSync(file,original);const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert.match(stable.stderr,/許可されたDraft PR提出/);assert.equal(f.launches().length,launches);
});
test('submission output is held until the exact verified evidence is still valid after rendering',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');const low=`## ASC findings\n${catalogue([{id:'L1',severity:'Low',basis:'requirement',where:'lib/calc.mjs:1',counterexample:'render-only-marker',expressible:'ai-only',sameKind:[]}])}\nASC-REVIEW high=0 medium=0 low=1\n`;f.review(low);
 const file=statusFile(f,'001'),resultFile=path.join(path.dirname(file),'result.txt'),read=fs.readFileSync,parse=JSON.parse;
 const rendering=value=>typeof value==='string'&&value.includes('render-only-marker')&&new Error().stack.includes('completedLines');
 const changedDuringOutput=async args=>{
  let original,changed=false;const mock=t.mock.method(JSON,'parse',(value,...rest)=>{
   if(!changed&&rendering(value)){changed=true;original=read(resultFile);fs.appendFileSync(resultFile,'changed during rendering');}
   return parse(value,...rest);
  });
  try{const denied=await f.run(args);assert(changed);assert.equal(denied.exitCode,2,denied.stdout);assert(!denied.stderr.includes('merge-check'));assert.match(denied.stdout,/changed during validation/);}
  finally{mock.mock.restore();if(original)fs.writeFileSync(resultFile,original);}
 };
 await changedDuringOutput(['--request-file',f.requestFile]);
 const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert.match(stable.stderr,/許可されたDraft PR提出/);
 await changedDuringOutput([]);assert.equal(f.launches().length,1);
 const {rememberQuestionHead}=await import('../src/review-ledger.mjs'),common=path.dirname(stateOf(f)),head=git(f.repo,'rev-parse','HEAD'),source='f'.repeat(64);let published=false;
 const duringOutput=t.mock.method(JSON,'parse',(value,...rest)=>{
  if(!published&&rendering(value)){published=true;rememberQuestionHead(common,head,source,'feature',{count:1,result:'Q1 reach',committedOnly:true});}
  return parse(value,...rest);
 });
 try{const denied=await f.run([]);assert(published);assert.equal(denied.exitCode,2,denied.stdout);assert(!denied.stderr.includes('merge-check'));assert.match(denied.stdout,/review inventory changed during validation/);}
 finally{duringOutput.mock.restore();fs.rmSync(path.join(common,'asc-review-open','question-evidence',head,`${source}.json`),{force:true});}
 const restored=await f.run([]);assert.equal(restored.exitCode,0,restored.stdout);assert.equal(f.launches().length,1);
});
test('light submission and risk-check revoke their light record if a question is published during recording',async t=>{
 const {rememberQuestionHead}=await import('../src/review-ledger.mjs'),f=setup(t,{file:'docs/guide.md',text:'Guide\n'}),state=stateOf(f),common=path.dirname(state),head=git(f.repo,'rev-parse','HEAD'),light=path.join(state,LIGHT_FILE),source='e'.repeat(64);
 const record=path.join(common,'asc-review-open','question-evidence',head,`${source}.json`),legacy=path.join(common,'asc-review-open','question-heads',head),write=fs.writeFileSync;let published=false;
 const mock=t.mock.method(fs,'writeFileSync',(file,...args)=>{const result=write(file,...args);if(!published&&String(file)===light){published=true;rememberQuestionHead(common,head,source,'feature',{count:1,result:'Q1 reach',committedOnly:true});}return result;});
 try{const denied=await f.run([]);assert(published);assert.equal(denied.exitCode,2,denied.stdout);assert.match(denied.stdout,/inventory changed during validation/);assert(!denied.stderr.includes('merge-check'));assert(!fs.existsSync(light));}
 finally{mock.mock.restore();fs.rmSync(record,{force:true});}
 const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert(fs.existsSync(light));
 const preload=path.join(f.root,'question-publication.cjs');fs.writeFileSync(preload,`const fs=require('node:fs'),path=require('node:path'),write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{const result=write(file,...args);if(String(file)===${JSON.stringify(light)}){fs.mkdirSync(path.dirname(${JSON.stringify(legacy)}),{recursive:true});write(${JSON.stringify(legacy)},${JSON.stringify(head+'\n')});}return result;};require('node:module').syncBuiltinESMExports();`);
 const execute=mutate=>spawnSync(process.execPath,[...(mutate?['--require',preload]:[]),CLI,'risk-check',f.repo,'--base','main'],{encoding:'utf8'});
 const denied=execute(true);assert.equal(denied.status,2,denied.stderr+denied.stdout);assert.match(denied.stdout,/inventory changed during validation/);assert(!fs.existsSync(light));
 fs.rmSync(legacy,{force:true});const passed=execute(false);assert.equal(passed.status,0,passed.stderr+passed.stdout);assert(fs.existsSync(light));
});
test('#2340: a detached review in the same worktree does not carry onto an unrelated branch',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const head=git(f.repo,'rev-parse','HEAD');git(f.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(f,f.repo,path.join(reviewStateDir(f.repo),'001','review'))).status,'completed');
 git(f.repo,'checkout','-qb','unrelated','main');f.commit('lib/other.mjs','export const other=1;\n');
 f.review(CLEAN);assert.equal((await hostReview(f,f.repo,path.join(f.root,'unrelated-review'))).status,'completed');
 assert.doesNotMatch(f.launches().at(-1).input,CARRY_SECTION);
 assert.equal(openChain(f.repo,{head}),null);
 assert.equal(openChain(f.repo,{head,branches:['feature']})?.medium,1);
 const restarted=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(restarted.exitCode,0,restarted.stdout);
});
test('#2340 review M1: given a Medium left open on branch feature, when a first review on a detached HEAD did not carry it, then merge-check refuses it through the PR branch (prBranch) and passes when that branch owes nothing or it was carried',async t=>{
 const {openRecord}=await import('../src/merge-check.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'outside','a'))).status,'completed');
 assert.equal(openChain(f.repo)?.medium,1,'review A is owed on feature');
 const detached=path.join(f.root,'detached');git(f.repo,'worktree','add','-q','--detach',detached,'feature');
 // #2340 review 5 M1: on a detached HEAD only a review inside the worktree's review-run record is launched.
 f.review(CLEAN);const out=path.join(reviewStateDir(detached),'001','review');
 assert.equal((await hostReview(f,detached,out)).status,'completed');
 assert.doesNotMatch(f.launches().at(-1).input,/## ASC open findings of an earlier review/,'E carried nothing');
 const entries=loadReviewStatus([out]),chain=verifyEvidenceChain(entries);assert(chain.ok,chain.reason);
 const statuses=entries.map(entry=>entry.status);
 assert.equal(statuses[0].branch,null);assert.equal(statuses[0].review.carried,undefined);
 // Refused: the PR branch's record holds A's Medium, which E neither continues nor carried.
 const open=openRecord([detached],statuses,[],{prBranch:'feature'});
 assert.equal(open?.medium,1);assert.match(open.results.join('\n'),/M1 add ignores strings/);
 assert.match(carriedProblem(chain.initial.items,entries,open),/left High 0 and Medium 1 open, and the evidence neither continues that chain nor took those findings over/);
 // The same evidence from an old record without the branch key (the detached worktree's branch now is null): refused the same way.
 const old=statuses.map(status=>{const rest={...status};delete rest.branch;return rest;});
 assert.equal(openRecord([detached],old,[],{prBranch:'feature'})?.medium,1);
 // #2340 review 5 M2: without the PR branch no branch's record can be checked: refused (fail closed), not passed.
 assert.throws(()=>openRecord([detached],statuses,[]),/the branch whose record of open review findings is checked is not known/);
 assert.throws(()=>openRecord([detached],statuses,[],{prBranch:''}),/the branch whose record of open review findings is checked is not known/);
 // Allowed: the PR branch owes nothing (another branch), or the first review carried A.
 assert.equal(openRecord([detached],statuses,[],{prBranch:'other'}),null);
 const carried=chain.initial.items.map(item=>({...item,status:{...item.status,review:{...item.status.review,carried:{statusSha256:open.statusSha256}}}}));
 assert.equal(carriedProblem(carried,entries,open),null);
});
// #2340 review 5 M1: a review on a detached HEAD whose output is outside the worktree's review-run record would be kept
// nowhere a later review or merge-check reads (no branch has its record), so it is refused before the launch, with the
// way on; inside that record, and on a branch, it runs as before. A split review is refused the same way.
test('#2340 review 5 M1: given a detached HEAD, when host-session writes outside the worktree record, then it is refused before the launch; inside the record or on a branch it runs',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const detached=path.join(f.root,'detached');git(f.repo,'worktree','add','-q','--detach',detached,'feature');
 const outside=path.join(f.root,'outside','d');
 await assert.rejects(hostReview(f,detached,outside),error=>{
  assert.match(error.message,/detached HEAD/);assert.match(error.message,/git -C .* (?:switch|checkout) <branch>/);assert.match(error.message,/Nothing was launched/);return true;});
 assert.equal(f.launches().length,0,'nothing launched');assert.equal(fs.existsSync(outside),false,'no output written');
 // Without --output-dir the directory is a new one outside the record: refused too.
 const {sessionOptions}=await import('../src/host-session.mjs');
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',detached,'--name','d','--prompt-file',f.requestFile,'--diff-base','main'])),/detached HEAD/);
 await assert.rejects(hostReview(f,detached,path.join(reviewStateDir(detached),'001','review','nested')),/detached HEAD/);
 assert.equal(f.launches().length,0);
 // Inside the worktree's review-run record: runs as before.
 assert.equal((await hostReview(f,detached,path.join(reviewStateDir(detached),'001','review'))).status,'completed');
 // On a branch, outside the record: runs as before (the branch's record keeps it).
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'outside','b'))).status,'completed');
});
test('#2340: a detached worktree refuses a re-check before launching any part',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(f.root,'first');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const detached=path.join(f.root,'detached');
 git(f.repo,'worktree','add','-q','--detach',detached,'feature');
 const output=path.join(reviewStateDir(detached),'001','review'),launched=f.launches().length;
 const options=sessionOptions(['claude',detached,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',output]);
 await assert.rejects(f.deps.runHostSession(options),/re-check needs the branch.*Nothing was launched/);
 assert.equal(f.launches().length,launched);
 assert.equal(fs.existsSync(output),false);
 git(detached,'switch','-q','-c','unrelated');
 await assert.rejects(f.deps.runHostSession(options),/must continue on the branch named by the previous review/);
 assert.equal(f.launches().length,launched);
});
test('#2301 M19: unassociated detached HEAD completes and replays its questions without adopting another branch',async t=>{
 const {questionRecordsInRange,reviewQuestionBranches}=await import('../src/review-ledger.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review('## ASC questions\nQ1 Named branch question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');const named=path.join(f.root,'named-review');
 assert.equal((await hostReview(f,f.repo,named)).status,'completed');const namedSource=loadReviewStatus([named])[0].statusSha256;
 git(f.repo,'checkout','-q','--detach');f.commit('lib/detached.mjs','export const detached=true;\n');const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD');
 assert.deepEqual(reviewQuestionBranches(f.repo,null,[]),[null]);assert.deepEqual(questionRecordsInRange(f.repo,head,base,[null]),[],'an unrelated named branch question is not adopted by detached ancestry');
 f.review('## ASC questions\nQ1 Detached question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');const args=['--request-file',f.requestFile];
 const first=await f.run(args);assert.equal(first.exitCode,0,first.stdout);const own=loadReviewStatus([statusFile(f,'001')])[0];assert.deepEqual(own.status.detachedBranches,[]);assert.equal(own.status.branch,null);
 assert(first.stdout.includes(`asc-question-source r0-Q1 ${own.statusSha256}`));assert(!first.stdout.includes(namedSource));assert.equal(first.stderr,'');
 const launches=f.launches().length,again=await f.run([]);assert.equal(again.exitCode,0,again.stdout);assert(again.stdout.includes(`asc-question-source r0-Q1 ${own.statusSha256}`));assert.equal(f.launches().length,launches);
 f.review(CLEAN);const carried=await f.run([...args,'--restart']);assert.equal(carried.exitCode,0,carried.stdout);assert(carried.stdout.includes(`asc-question-source r0-${own.statusSha256}-Q1 ${own.statusSha256}`));assert(!carried.stdout.includes(namedSource));assert.equal(carried.stderr,'');
 const after=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert(replay.stdout.includes(own.statusSha256));assert.equal(f.launches().length,after);
});
test('an explicitly claimed detached question carries to its named branch, not any other branch',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');const {questionRecordsInRange}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');git(f.repo,'checkout','-q','--detach');f.commit('lib/detached-question.mjs','export const value=1;\n');
 f.review('## ASC questions\nQ1 Retain reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);const source=loadReviewStatus([statusFile(f,'001')])[0].statusSha256;
 git(f.repo,'switch','-c','claimed-topic');const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD');
 assert.throws(()=>questionRecordsInRange(f.repo,head,base,['claimed-topic']),error=>error.code==='ASC_CHAIN_UNREADABLE');
 f.review(CLEAN);const output=path.join(f.root,'named-carry');const options=name=>sessionOptions(['claude',f.repo,'--name',name,'--prompt-file',f.requestFile,'--diff-base','main','--claim-legacy-review',source,'--output-dir',path.join(f.root,name)]);
 const bad=sessionOptions(['claude',f.repo,'--name','invalid-claim','--prompt-file',f.requestFile,'--diff-base','main','--claim-legacy-review',source,'--claim-legacy-review','f'.repeat(64),'--output-dir',path.join(f.root,'invalid-claim')]);
 await assert.rejects(f.deps.runHostSession(bad),/explicit legacy claim/);
 assert.throws(()=>questionRecordsInRange(f.repo,head,base,['claimed-topic']),error=>error.code==='ASC_CHAIN_UNREADABLE','the refused combination did not assign the valid question');
 const done=await f.deps.runHostSession(options('named-carry'));assert.equal(done.status,'completed',done.error);
 const carried=loadReviewStatus([output])[0].status.review.carriedQuestions;assert.deepEqual(carried.map(question=>question.source),[source]);
 git(f.repo,'switch','-c','other-topic');assert.deepEqual(questionRecordsInRange(f.repo,head,base,['other-topic']),[]);
 await assert.rejects(f.deps.runHostSession(options('other-carry')),/explicit legacy claim/);
});
test('questions recorded on a detached HEAD remain owed by its original branch after amend',async t=>{
 const {questionRecordsInRange}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Retain question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 git(f.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'switch','-q','feature');const old=git(f.repo,'rev-parse','HEAD');git(f.repo,'commit','--amend','-m','amended question');
 const head=git(f.repo,'rev-parse','HEAD');assert.notEqual(head,old);
 const records=questionRecordsInRange(f.repo,head,git(f.repo,'merge-base','main','HEAD'),['feature']);
 assert.equal(records.length,1);assert.match(records[0].result,/Retain question/);
});
test('questions from a committed detached base are excluded while dirty questions stay owed',async t=>{
 const {questionRecordsInRange,rememberQuestionHead}=await import('../src/review-ledger.mjs');
 const f=setup(t),base=git(f.repo,'rev-parse','HEAD');
 const common=git(f.repo,'rev-parse','--path-format=absolute','--git-common-dir');
 rememberQuestionHead(common,base,'a'.repeat(64),null,{count:1,result:'old committed question'});
 rememberQuestionHead(common,base,'b'.repeat(64),null,{count:1,result:'dirty question',committedOnly:false,detachedBranches:['feature']});
 f.commit('lib/next.mjs','export const next=1;\n');
 const head=git(f.repo,'rev-parse','HEAD');
 const records=questionRecordsInRange(f.repo,head,base,['feature']);
 assert.deepEqual(records.map(record=>record.result),['dirty question']);
});
test('#2340: a detached review remains owed after the same branch amends its HEAD',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 git(f.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'switch','-q','feature');
 const prior=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'commit','--amend','-m','amended');
 assert.notEqual(git(f.repo,'rev-parse','HEAD'),prior);
 assert.equal(openChain(f.repo)?.medium,1);
});
test('#2340: a clean detached historical review does not block a later branch',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const old=git(f.repo,'rev-parse','HEAD');f.commit('lib/next.mjs','export const next=1;\n');const head=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'checkout','-q','--detach',old);
 const reviewed=await hostReview(f,f.repo,path.join(stateOf(f),'001','review'));
 assert.equal(reviewed.status,'completed');assert.deepEqual(reviewed.detachedBranches,[]);
 git(f.repo,'switch','-q','feature');assert.equal(openChain(f.repo,{head,branches:['feature']}),null);
});
test('#2340: a committed detached review already in base may have legacy ownership',async t=>{
 const {recordReview,readDetachedLedger,DETACHED_LEDGER}=await import('../src/review-ledger.mjs');
 const f=setup(t),base=git(f.repo,'rev-parse','main'),head=git(f.repo,'rev-parse','HEAD');
 recordReview({commonDir:path.dirname(stateOf(f)),branch:DETACHED_LEDGER,review:{dir:'/old',targetHead:base,files:['/old/status.json'],statusSha256:['c'.repeat(64)],high:0,medium:1,committedOnly:true,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 assert.deepEqual(readDetachedLedger(f.repo,head,base,['feature']),[]);
});
test('#2340: a detached record without launch-time ownership cannot adopt a later branch',async t=>{
 const {recordReview,readDetachedLedger,DETACHED_LEDGER}=await import('../src/review-ledger.mjs');
 const f=setup(t),head=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'branch','other',head);
 git(f.repo,'commit','--amend','-m','replace original');
 const current=git(f.repo,'rev-parse','HEAD');assert.notEqual(current,head);
 recordReview({commonDir:path.dirname(stateOf(f)),branch:DETACHED_LEDGER,review:{dir:'/old',targetHead:head,files:['/old/status.json'],statusSha256:['c'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 assert.throws(()=>readDetachedLedger(f.repo,current,null,['feature']),e=>e.code==='ASC_CHAIN_UNREADABLE');
});
test('#2340: a detached review remains visible by reviewed HEAD after its worktree switches branches',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const detached=path.join(f.root,'detached');
 git(f.repo,'worktree','add','-q','--detach',detached,'feature');
 const output=path.join(reviewStateDir(detached),'001','review');
 assert.equal((await hostReview(f,detached,output)).status,'completed');
 git(detached,'switch','-q','-c','unrelated','main');
 assert.equal(openChain(f.repo)?.medium,1);
 f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'full'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});
test('#2340 H6: local detached review associations must all be valid even for a clean review',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const detached=path.join(f.root,'detached');git(f.repo,'worktree','add','-q','--detach',detached,'feature');
 const output=path.join(reviewStateDir(detached),'001','review');
 assert.equal((await hostReview(f,detached,output)).status,'completed');
 const file=path.join(output,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(openChain(f.repo),null);
 for(const detachedBranches of [['feature',null],[null],42]){
  fs.writeFileSync(file,JSON.stringify({...status,detachedBranches})+'\n');
  assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 }
});
test('#2340: detached findings from the base of a stacked change are independent of that change',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const base=git(f.repo,'rev-parse','HEAD'),detached=path.join(f.root,'detached');
 git(f.repo,'worktree','add','-q','--detach',detached,base);
 assert.equal((await hostReview(f,detached,path.join(reviewStateDir(detached),'001','review'))).status,'completed');
 git(f.repo,'checkout','-qb','stacked');
 f.commit('lib/next.mjs','export const next=1;\n');
 const head=git(f.repo,'rev-parse','HEAD');
 assert.equal(openChain(f.repo,{head,branches:['feature']})?.medium,1);
 assert.equal(openChain(f.repo,{head,base,branches:['feature']}),null);
 assert.equal(openChain(f.repo,{head}),null);
 assert.equal(openChain(f.repo,{head,base}),null);
});
test('#2340: an unknown earlier review scope is settled only by a verified full replacement',async t=>{
 const {recordReview,prReviewBranches}=await import('../src/review-ledger.mjs');
 const {settleVerifiedReview}=await import('../src/host-session.mjs');
 for(const prBranch of ['feature','remote-feature']){
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
  const head=git(f.repo,'rev-parse','HEAD'),old='a'.repeat(64);
  git(f.repo,'remote','add','origin','https://github.com/o/r.git');
  if(prBranch!=='feature'){git(f.repo,'update-ref',`refs/remotes/origin/${prBranch}`,head);git(f.repo,'branch',`--set-upstream-to=origin/${prBranch}`,'feature');}
  recordReview({commonDir:path.dirname(reviewStateDir(f.repo)),branch:'feature',review:{
   dir:path.join(f.root,'old'),targetHead:head,files:[path.join(f.root,'old','status.json')],
   statusSha256:[old],high:0,medium:1,results:[INITIAL]}});
  f.review(CLEAN);
  const output=path.join(f.root,'full');
  assert.equal((await hostReview(f,f.repo,output)).status,'completed');
  assert.deepEqual(openChain(f.repo).statusSha256,[old]);
  const entries=loadReviewStatus([output]);
  const mergeBase=entries[0].status.diff.mergeBase;
  settleVerifiedReview({passed:false,items:[]},entries);
  assert.deepEqual(openChain(f.repo).statusSha256,[old]);
  settleVerifiedReview({passed:true,items:[{name:'reviewEvidence',status:'pass',reviewed:head,mergeBase,prBranch:'other',repo:'o/r'}]},entries);
  assert.deepEqual(openChain(f.repo).statusSha256,[old]);
  const result={mode:'before-merge',repo:'o/r',pr:7,head,base:'main',baseSha:git(f.repo,'rev-parse','main'),passed:true,items:[{name:'reviewEvidence',status:'pass',reviewed:head,mergeBase,prBranch,repo:'o/r',statusSha256:entries.map(entry=>entry.statusSha256)}]};
  settleVerifiedReview(result,entries);
  assert.deepEqual(openChain(f.repo).statusSha256,[old]);
  const {writeEvidence}=await import('../src/merge-evidence.mjs');
  result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:entries});
  assert(result.mergeEvidence.reviewSettlement);
  settleVerifiedReview(result,entries);
  assert.equal(openChain(f.repo),null);
  assert(prReviewBranches(f.repo,'o/r',prBranch).branches.includes('feature'),'the valid receipt allows the actually mapped local branch');
  if(prBranch!=='feature'){
   git(f.repo,'branch','--unset-upstream','feature');
   const started=performance.now();
   assert.deepEqual(openChain(f.repo).statusSha256,[old],'losing the tracking relationship invalidates the prior resolution receipt');
   assert.throws(()=>prReviewBranches(f.repo,'o/r',prBranch),error=>error.code==='ASC_CHAIN_UNREADABLE'&&/mapping is unknown/.test(error.message),'the former mapped branch is refused without recursive resolution');
   const elapsed=performance.now()-started;
   assert(elapsed<15000,`the mapping recheck must finish without recursive Git calls (took ${Math.round(elapsed)}ms)`);
  }
 }
});
test('#2340: a re-check retains the scope of its initial review when findings remain',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(f.root,'first'),checked=git(f.repo,'rev-parse','HEAD');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 f.commit('lib/extra.mjs','export const extra=1;\n');
 const again=path.join(f.root,'again');
 const recheck=sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',again]);
 assert.equal((await f.deps.runHostSession(recheck)).status,'completed');
 const owed=openChain(f.repo).statusSha256;
 f.review(CLEAN);
 const limited=path.join(f.root,'limited');
 const review=sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base',checked,'--output-dir',limited]);
 assert.equal((await f.deps.runHostSession(review)).status,'completed');
 assert.deepEqual(openChain(f.repo).statusSha256,owed);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'full'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});
test('#2340 H13: overlapping split ledger counts must match every part result',async t=>{
 const {readLedger}=await import('../src/review-ledger.mjs');const {openRecord}=await import('../src/merge-check.mjs');
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const local=openChain(f.repo);assert(local.medium>1);const part=readLedger(f.repo,['feature'])[0],kept=fs.readFileSync(part.ledgerFile,'utf8');
 const broken={...JSON.parse(kept),high:1};fs.writeFileSync(part.ledgerFile,JSON.stringify(broken));
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN'&&/finding counts disagree/.test(error.message));
 assert.throws(()=>openRecord([f.repo],[],[],{prBranch:'feature'}),/finding counts disagree/);
 fs.writeFileSync(part.ledgerFile,kept);assert.equal(openChain(f.repo)?.medium,local.medium);
});
test('#2340 H13: durable scope survives a missing local predecessor and rejects a contradictory copy',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const {readLedger}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const before=path.join(f.root,'external'),originalBase=git(f.repo,'merge-base','main','HEAD');
 assert.equal((await hostReview(f,f.repo,before)).status,'completed');
 f.commit('lib/extra.mjs','export const extra=1;\n');const out=path.join(stateOf(f),'001','review');
 assert.equal((await f.deps.runHostSession(sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',before,'--output-dir',out]))).status,'completed');
 const hash=loadReviewStatus([out])[0].statusSha256,entry=readLedger(f.repo,['feature']).find(record=>record.statusSha256.includes(hash));assert(entry);
 const old=fs.readFileSync(entry.ledgerFile,'utf8'),file=path.join(before,'status.json'),bytes=fs.readFileSync(file,'utf8');
 fs.rmSync(file);const open=openChain(f.repo),carried=open.entries.find(record=>record.statusSha256.includes(hash));
 assert.equal(carried.scopeBase,originalBase);
 const wrongBase=git(f.repo,'rev-parse','HEAD~1'),items=[{status:{diff:{mergeBase:wrongBase},review:{carried:{statusSha256:open.statusSha256}}}}];
 assert(carriedProblem(items,[],open,[],{verifiedBase:wrongBase}),'verified different scope cannot retire durable debt');
 fs.writeFileSync(file,bytes);fs.writeFileSync(entry.ledgerFile,JSON.stringify({...JSON.parse(old),scopeBase:wrongBase}));
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 fs.writeFileSync(entry.ledgerFile,old);assert.equal(openChain(f.repo)?.medium,1);
});
test('#2340: a full replacement from an earlier ancestor may cover the exact carried review scope',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const {reviewScopeContains}=await import('../src/review-ledger.mjs');
 for(const split of [false,true]){
  const f=setup(t);fs.writeFileSync(f.requestFile,'原文');git(f.repo,'branch','release',git(f.repo,'rev-parse','HEAD'));
  for(const name of ['a','b','c'])f.commit(`lib/${name}.mjs`,split?SPLIT_LINES(name,60):`export const ${name}=1;\n`);
  const review=(base,name)=>f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base',base,'--output-dir',path.join(f.root,name)]),...(split?{diffMaxBytes:12000}:{})});
  f.review(INITIAL);
  assert.equal((await review('release','first')).status,'completed');
  const owed=openChain(f.repo),base=git(f.repo,'merge-base','main','HEAD'),head=git(f.repo,'rev-parse','HEAD'),common=path.dirname(stateOf(f));
  const scopeContains=(record,chainBase,initialHead)=>reviewScopeContains(common,record,chainBase,initialHead);
  for(const record of owed.entries){
   assert.equal(scopeContains(record,base,head),true,'earlier base, original scope, original HEAD and replacement HEAD are ancestors');
   assert.equal(scopeContains(record,head,head),false,'a narrower base cannot cover the old scope');
   assert.equal(scopeContains({...record,committedOnly:false},base,head),false,'an uncommitted old review is not identified by ancestry');
  }
  f.review(CLEAN);
  assert.equal((await review('main','earlier')).status,'completed');
  const entries=loadReviewStatus([path.join(f.root,'earlier')]),chain=verifyEvidenceChain(entries);assert(chain.ok,chain.reason);
  assert.equal(carriedProblem(chain.initial.items,entries,owed,chain.groups,{scopeContains}),null);
  const partial=chain.initial.items.map((item,index)=>index===0?{...item,status:{...item.status,review:{...item.status.review,carried:undefined}}}:item);
  assert(carriedProblem(partial,partial,owed,chain.groups,{scopeContains}),'one part omitting any carried hash cannot cover a wider scope');
  const noCarry=chain.initial.items.map(item=>({...item,status:{...item.status,review:{...item.status.review,carried:undefined}}}));
  const later=chain.initial.items[0];assert(carriedProblem(noCarry,[...noCarry,later],owed,[{parts:noCarry.length},{parts:1}],{scopeContains}),'a later re-check carrying those hashes cannot expand the initial scope');
  assert.equal(openChain(f.repo),null,'only the fully carried and verified wider initial review may retire the earlier open findings');
 }
});

test('#2340: a later re-check settles a wider full review that was recorded before scope retirement was supported',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const scope=git(f.repo,'rev-parse','HEAD');git(f.repo,'branch','release',scope);
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60));
 const review=(base,name)=>f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 初回','--prompt-file',f.requestFile,'--diff-base',base,'--output-dir',path.join(f.root,name)]),diffMaxBytes:12000});
 f.review(INITIAL);assert.equal((await review('release','old')).status,'completed');
 const owed=openChain(f.repo).statusSha256;
 const wider=await review('main','new');assert.equal(wider.status,'completed');
 const first=loadReviewStatus([wider.outputDir]);assert(first.length>1);assert(first.every(({status})=>owed.every(hash=>status.review.carried.statusSha256.includes(hash))));
 assert(openChain(f.repo).statusSha256.every(hash=>!owed.includes(hash)));
 // Simulate a complete earlier initial review created before widening retirement was available.
 const marker=path.join(path.dirname(reviewStateDir(f.repo)),'asc-review-open');
 fs.rmSync(path.join(marker,'resolved'),{recursive:true,force:true});fs.rmSync(path.join(marker,'legacy-resolved-v2'),{recursive:true,force:true});
 assert(owed.every(hash=>openChain(f.repo).statusSha256.includes(hash)));
 f.commit('lib/next.mjs','export const next=1;\n');f.review(CLEAN);
 const recheck=await f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',wider.outputDir,'--output-dir',path.join(f.root,'again')]),diffMaxBytes:12000});
 assert.equal(recheck.status,'completed');assert.equal(openChain(f.repo),null,'the verified initial group has already carried every older hash and reviewed the whole range');
});

test('#2340 review 5 M1: a split review on a detached HEAD with its output outside the worktree record is refused before any part',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 git(f.repo,'checkout','-q','--detach');
 const outside=path.join(f.root,'outside','split');
 await assert.rejects(hostReview(f,f.repo,outside),/detached HEAD/);
 assert.equal(f.launches().length,0);assert.equal(fs.existsSync(outside),false);
});
test('Git common directory ending in CR is preserved through review state and ledger publication',{skip:process.platform==='win32'},async t=>{
 const {commonDirOf}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 git(f.repo,'checkout','-q','--detach');const linked=path.join(f.root,'linked-cr');git(f.repo,'worktree','add','-q',linked,'feature');
 const common=path.join(f.root,'git admin\r'),old=path.join(f.repo,'.git');fs.renameSync(old,common);
 const checkout=path.join(linked,'.git'),line=fs.readFileSync(checkout,'utf8');assert(line.includes(old));fs.writeFileSync(checkout,line.replace(old,common));
 assert.equal(commonDirOf(linked),common);assert(reviewStateDir(linked).startsWith(common+path.sep));
 const previous={schema:'asc-review-origin/v1',sessionId:'0123abcd-session',createdAt:5000,base:'main',issue:1};fs.mkdirSync(path.join(common,'asc-review'),{recursive:true});fs.writeFileSync(path.join(common,'asc-review','origin.json'),JSON.stringify(previous));
 const current=recordOrigin(linked,{base:'main',issue:2,sessionId:previous.sessionId,now:7000});assert.equal(originBoundary(linked,current),5000,'the earlier worktree boundary survives the physical CR path');
 const result=await hostReview(f,linked,path.join(f.root,'review-cr'));assert.equal(result.status,'completed',result.error);
 assert.equal(result.gitCommonDir,common);assert.equal(openChain(linked).medium,1);
});

test('#2324: independent processes publish High-only and Medium-only findings together and the next worktree must carry both',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const common=path.join(f.repo,'.git'),targetHead=git(f.repo,'rev-parse','HEAD'),scopeBase=git(f.repo,'merge-base','main','HEAD');
 const module=new URL('../src/review-ledger.mjs',import.meta.url).href;
 const ready=[path.join(f.root,'publish-high'),path.join(f.root,'publish-medium')];
 const reviews=[{high:1,medium:0},{high:0,medium:1}].map(({high,medium},index)=>{
  const dir=path.join(f.root,`original-${index}`),result=`ASC-REVIEW high=${high} medium=${medium} low=0\n`;
  return {dir,scopeBase,targetHead,committedOnly:true,files:[path.join(dir,'status.json')],statusSha256:[sha256(dir)],high,medium,results:[result]};
 });
 // Both independent processes stop at the real publication boundary, after writing their expected record and pending file.
 const script=`import fs from 'node:fs';import {recordReview} from ${JSON.stringify(module)};
const [record,own,other]=process.argv.slice(1),rename=fs.renameSync;
fs.renameSync=(from,to)=>{fs.writeFileSync(own,'ready');const deadline=Date.now()+15000;while(!fs.existsSync(other)){if(Date.now()>deadline)throw Error('the other publisher did not reach the same boundary');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}return rename(from,to);};
recordReview(JSON.parse(record));`;
 await Promise.all(reviews.map((review,index)=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--input-type=module','-e',script,JSON.stringify({commonDir:common,branch:'feature',review}),ready[index],ready[1-index]],{stdio:['ignore','ignore','pipe']});
  let stderr='';child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{stderr+=chunk;});child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error(stderr||`publisher exited ${code}`)));
 })));
 assert(ready.every(name=>fs.existsSync(name)));
 const owed=openChain(f.repo);assert.equal(owed.high,1);assert.equal(owed.medium,1);assert.deepEqual([...owed.statusSha256].sort(),reviews.flatMap(review=>review.statusSha256).sort());
 git(f.repo,'checkout','-q','--detach');const next=path.join(f.root,'next-worktree');git(f.repo,'worktree','add','-q',next,'feature');
 f.review(CLEAN);const output=path.join(f.root,'complete-carry');assert.equal((await hostReview(f,next,output)).status,'completed');
 const entries=loadReviewStatus([output]),chain=verifyEvidenceChain(entries);assert(chain.ok,chain.reason);assert.equal(carriedProblem(chain.initial.items,entries,owed),null);
 for(const [index,pattern] of [[1,/High 1 and Medium 0/],[0,/High 0 and Medium 1/]]){
  const partial=chain.initial.items.map(item=>({...item,status:{...item.status,review:{...item.status.review,carried:{...item.status.review.carried,statusSha256:reviews[index].statusSha256}}}}));
  assert.match(carriedProblem(partial,entries,owed),pattern);
 }
 assert.equal(openChain(next),null);
});

test('#2324: reviews completing at once each keep their own record; a clean review with no proof resolves nothing; a missing record stops',async t=>{
 const {recordReview,readLedger,ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const f=setup(t),common=path.join(f.repo,'.git'),h=c=>c.repeat(64);
 const scopeBase=git(f.repo,'merge-base','main','HEAD');
 const review=(c,medium,dir=path.join(f.root,c))=>({dir,scopeBase,targetHead:git(f.repo,'rev-parse','HEAD'),files:[path.join(dir,'status.json')],statusSha256:[h(c)],high:0,medium,results:[`- M1 ${c}\nASC-REVIEW high=0 medium=${medium} low=0\n`]});
 const rename=fs.renameSync;let publishing=false;
 try{
  fs.renameSync=function(from,to){
   if(!publishing&&typeof to==='string'&&to.endsWith('.json')&&to.includes('asc-review-open')){
    publishing=true;
    assert.throws(()=>readLedger(f.repo,['feature']),error=>error.code==='ASC_CHAIN_UNREADABLE');
   }
   return rename.call(fs,from,to);
  };
  recordReview({commonDir:common,branch:'feature',review:review('a',1)});
 }finally{fs.renameSync=rename;}
 assert.equal(publishing,true);
 git(f.repo,'tag','feature');
 assert.deepEqual(openChain(f.repo).statusSha256,[h('a')],'the same-named tag does not change the ledger key');
 git(f.repo,'tag','-d','feature');
 recordReview({commonDir:common,branch:'feature',review:review('c',1)});
 recordReview({commonDir:common,branch:'feature',review:review('d',0)});
 assert.deepEqual(readLedger(f.repo,['feature']).map(e=>e.statusSha256[0][0]).sort(),['a','c']);
 // merge-check judges each open review: a first review that carried another one is refused, naming c.
 recordReview({commonDir:common,branch:'feature',review:review('f',1)});
 const both=openChain(f.repo);assert.equal(both.medium,3);assert.equal(both.entries.length,3);
 const items=[{status:{diff:{mergeBase:scopeBase},review:{carried:{statusSha256:[h('f')]}}}}];
 assert.match(carriedProblem(items,[],both),/left High 0 and Medium 2 open/);
 assert(carriedProblem(items,[],both).includes(path.join(f.root,'c')));
 assert.equal(carriedProblem([{status:{diff:{mergeBase:scopeBase},review:{carried:{statusSha256:[h('a'),h('c'),h('f')]}}}}],[],both),null);
 // Fail closed: no first review, or an open review that names no status, is not covered.
 assert.match(carriedProblem([],[],both),/left High 0 and Medium 3 open/);
 assert.match(carriedProblem(items,[{statusSha256:undefined}],{dir:'x',high:0,medium:1,statusSha256:[],entries:[{dir:'x',high:0,medium:1,statusSha256:[]}]}),/\(x\) left High 0 and Medium 1 open/);
 // Another branch's record is not read; a record that is not one stops (it is not "nothing open").
 assert.deepEqual(readLedger(f.repo,['other']),[]);
 const record=readLedger(f.repo,['feature']).find(entry=>entry.statusSha256[0]===h('c'));
 const read=fs.readFileSync,original=read(record.ledgerFile);
 let replaced=false;
 try{
  fs.readFileSync=function(file,...args){
   if(file===record.ledgerFile&&!replaced){
    replaced=true;
    recordReview({commonDir:common,branch:'feature',review:review('e',1)});
    fs.rmSync(record.ledgerFile);
   }
   return read.call(fs,file,...args);
  };
  assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_UNREADABLE'&&/Run the same command again/.test(error.message));
 }finally{fs.readFileSync=read;}
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
 fs.writeFileSync(record.ledgerFile,original);
 assert(openChain(f.repo).statusSha256.includes(h('e')));
 const dir=ledgerBranchDir(common,'feature'),[name]=fs.readdirSync(dir).filter(n=>n.endsWith('.json'));
 fs.writeFileSync(path.join(dir,name),'{');
 assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN');
});
test('#2340 M6: durable review paths accept real aliases and genuine absence, never malformed references',async t=>{
 const {recordReview,readLedger}=await import('../src/review-ledger.mjs'),{entryProblem}=await import('../src/review-evidence.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);const output=path.join(f.root,'original');assert.equal((await hostReview(f,f.repo,output)).status,'completed');
 const common=path.dirname(stateOf(f)),ledger=readLedger(f.repo,['feature'])[0],file=ledger.ledgerFile,original=fs.readFileSync(file,'utf8'),saved=JSON.parse(original),statusFile=ledger.files[0];
 const absent=path.join(f.root,'missing','status.json'),broken=`${path.join(f.root,'missing')}${path.sep}..${path.sep}original${path.sep}status.json`;
 const invalid=[{files:['relative/status.json']},{files:[`${statusFile}\0`]},{files:[broken]},{files:[output]},{dir:'relative'},{dir:`${output}\0`},{dir:broken},{dir:statusFile}];
 for(const change of invalid){
  const altered={...saved,...change};fs.writeFileSync(file,JSON.stringify(altered));assert.throws(()=>readLedger(f.repo,['feature']),error=>error.code==='ASC_CHAIN_BROKEN'&&/files|dir/.test(error.message));assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');
  fs.writeFileSync(file,original);assert.throws(()=>recordReview({commonDir:common,branch:'feature',review:altered}),error=>error.code==='ASC_CHAIN_BROKEN');assert.equal(fs.readFileSync(file,'utf8'),original,'invalid writer input cannot replace the durable record');
 }
 const bytes=fs.readFileSync(statusFile);fs.unlinkSync(statusFile);assert.equal(readLedger(f.repo,['feature']).length,1,'genuinely absent original status remains durable');fs.writeFileSync(statusFile,bytes);
 fs.writeFileSync(file,JSON.stringify({...saved,dir:path.dirname(absent),files:[absent]}));assert.equal(readLedger(f.repo,['feature']).length,1,'an ordinary absent suffix is permitted');fs.writeFileSync(file,original);
 if(process.platform!=='win32'){
  const alias=path.join(f.root,'alias');fs.symlinkSync(output,alias,'dir');const referred={...saved,dir:alias,files:[path.join(alias,'status.json')]};recordReview({commonDir:common,branch:'feature',review:referred});assert.equal(readLedger(f.repo,['feature'])[0].files[0],referred.files[0]);fs.writeFileSync(file,original);
  const dangling=path.join(f.root,'dangling');fs.symlinkSync(path.join(f.root,'missing'),dangling);assert.throws(()=>recordReview({commonDir:common,branch:'feature',review:{...saved,files:[path.join(dangling,'status.json')]}}),error=>error.code==='ASC_CHAIN_BROKEN');
 }
 f.review(CLEAN);const successor=path.join(f.root,'successor');assert.equal((await hostReview(f,f.repo,successor)).status,'completed');
 const entry=loadReviewStatus([successor])[0],carried=entry.status.review.carried;assert.deepEqual(carried.files,[statusFile]);assert.equal(entryProblem(entry),null);
 const withFiles=files=>({...entry,status:{...entry.status,review:{...entry.status.review,carried:{...carried,files}}}});
 for(const paths of [['relative/status.json'],[`${statusFile}\0`],[broken],[output],[]])assert.match(entryProblem(withFiles(paths)),/carried review evidence paths/);
 assert.equal(entryProblem(withFiles([absent])),null);assert.equal(entryProblem(withFiles(undefined)),null,'legacy evidence did not always retain carried files');
});
test('#2324: branch and common Git directory preserve significant trailing whitespace',{skip:process.platform==='win32'},async t=>{
 const {currentBranch,recordReview,readLedger,validBranchName}=await import('../src/review-ledger.mjs');
 const root=tempDir('asc-ledger-identity-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),common=path.join(root,'git admin '),branch='feature\u00a0';
 fs.mkdirSync(repo);
 git(repo,'init','--quiet','--separate-git-dir',common);
 git(repo,'symbolic-ref','HEAD',`refs/heads/${branch}`);
 assert.equal(currentBranch(repo),branch);
 const dir=path.join(root,'review'),hash='b'.repeat(64);
 recordReview({commonDir:common,branch,review:{dir,targetHead:'a'.repeat(40),files:[path.join(dir,'status.json')],
  statusSha256:[hash],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0\n']}});
 assert.deepEqual(readLedger(repo,[branch]).map(entry=>entry.statusSha256),[[hash]]);
 assert.deepEqual(readLedger(repo,['feature']),[]);
 for(const name of ['feature name','feature/.hidden','feature..next','feature/next.lock'])assert.equal(validBranchName(name),false);
 for(const name of [branch,'@','HEAD','-topic','feature\u2028','feature\u2029','nested/feature'])assert.equal(validBranchName(name),true);
});
// #2324 review M1: the record is written before the status says completed; a review whose record cannot be written is
// not completed (a single review and every part of a split review), so no usable evidence leaves its Medium unrecorded.
test('#2324 review M1: when the record of open findings cannot be written, the review (single, and each part of a split one) is failed, never completed',async t=>{
 // The branch's directory can be read (the launch reads it) and not written.
 const {ledgerBranchDir}=await import('../src/review-ledger.mjs');
 const blocked=f=>{
  const branch=git(f.repo,'branch','--show-current');
  const dir=ledgerBranchDir(path.join(f.repo,'.git'),branch);
  fs.mkdirSync(dir,{recursive:true});fs.chmodSync(dir,0o500);
  t.after(()=>{if(fs.existsSync(dir))fs.chmodSync(dir,0o700);});
  try{fs.accessSync(dir,fs.constants.W_OK);return false;}catch{return true;}
 };
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 if(!blocked(f)){t.skip('the account can write despite directory permissions');return;}
 const one=await hostReview(f,f.repo,path.join(f.root,'blocked'));
 assert.equal(one.status,'failed');assert.equal(one.failure.cause,'review-ledger');
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.root,'blocked','status.json'),'utf8')).status,'failed');
 const g=splitSetup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);blocked(g);
 const split=await hostReview(g,g.repo,path.join(g.root,'blocked-split'));
 assert.equal(split.status,'failed');
 for(const part of split.parts)assert.equal(JSON.parse(fs.readFileSync(path.join(g.root,'blocked-split',part.dir,'status.json'),'utf8')).status,'failed',part.dir);
 assert.notEqual(verifyEvidenceChain(loadReviewStatus([path.join(g.root,'blocked-split')])).ok,true,'not usable evidence');
});
// #2324 review N1: a part of a split review records only itself; what the split review continued or carried is removed
// once every part completed, so a split review with a failed part leaves the earlier record in place.
test('#2324 review N1: a split re-check whose part failed leaves the earlier record; one whose parts all completed replaces it',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(f.root,'outside','first');
 assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const before=openChain(f.repo);assert.equal(before.medium,1);
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60),`add ${name}`);
 // A Reviewer that fails for the part holding lib/b.mjs; the other parts complete.
 const flaky=path.join(f.root,'claude-flaky');
 writeNodeExecutable(flaky,`import fs from 'node:fs';
const args=process.argv.slice(2);
if(args.includes('--help')){console.log(${JSON.stringify(HELP)});process.exit(0);}
if(args[0]==='auth'){console.log(JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty'}));process.exit(0);}
const value=k=>args[args.indexOf(k)+1];
let input='';process.stdin.on('data',d=>{input+=d;});process.stdin.on('end',()=>{
 if(args.includes('--resume')){console.log(JSON.stringify({type:'result',is_error:false,num_turns:0,local_command:'rename',result:'Session renamed'}));process.exit(0);}
 const failing=input.includes("export const b0=");
 console.log(JSON.stringify({type:'result',session_id:value('--session-id'),is_error:failing,result:failing?'error':${JSON.stringify(INITIAL)},subtype:'success',stop_reason:'end_turn',terminal_reason:'completed',modelUsage:{}}));
});`,0o700);
 const recheck=(out,executable)=>runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',out]),executable,diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 const bad=await recheck(path.join(f.root,'outside','recheck-bad'),flaky);
 assert.equal(bad.status,'failed');assert(bad.parts.some(part=>part.status==='completed'),'a part completed');
 const afterFailure=openChain(f.repo);
 assert(before.statusSha256.every(hash=>afterFailure.statusSha256.includes(hash)),'the earlier record is still owed');
 const partialHashes=afterFailure.statusSha256.filter(hash=>!before.statusSha256.includes(hash));
 assert(partialHashes.length>0,'completed parts kept their own findings');
 // An older durable record does not carry predecessor hashes. Recover only from its unchanged status evidence.
 const {readLedger}=await import('../src/review-ledger.mjs');
 const oldEntry=readLedger(f.repo,['feature']).find(entry=>entry.statusSha256.some(hash=>partialHashes.includes(hash)));
 assert(oldEntry);
 const originalLedger=fs.readFileSync(oldEntry.ledgerFile,'utf8'),legacyLedger=JSON.parse(originalLedger);
 delete legacyLedger.previous;fs.writeFileSync(oldEntry.ledgerFile,JSON.stringify(legacyLedger)+'\n');
 const predecessor=loadReviewStatus([first]);
 assert.deepEqual(additionalBranchFindings(f.repo,predecessor).statusSha256.sort(),partialHashes.sort());
 const oldFile=oldEntry.files[0],originalStatus=fs.readFileSync(oldFile,'utf8'),altered=JSON.parse(originalStatus);
 altered.review.previous=[];fs.writeFileSync(oldFile,JSON.stringify(altered)+'\n');
 assert.throws(()=>additionalBranchFindings(f.repo,predecessor),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const launches=f.launches().length;
 await assert.rejects(()=>f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',path.join(f.root,'outside','recheck-rejected')]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 assert.equal(f.launches().length,launches,'altered predecessor evidence must stop before launch');
 fs.writeFileSync(oldFile,originalStatus);fs.writeFileSync(oldEntry.ledgerFile,originalLedger);
 // The process may have stopped before publishing the split index.
 fs.unlinkSync(path.join(bad.outputDir,'split.json'));
 for(const part of bad.parts.filter(part=>part.status==='completed'))fs.writeFileSync(path.join(bad.outputDir,part.dir,'status.json'),'{}');
 f.review(RESOLVED_ALL);
 const good=await f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',path.join(f.root,'outside','recheck-good')]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 assert.equal(good.status,'completed',JSON.stringify(good.failure));assert(good.parts.length>1,'split');
 for(const {status} of loadReviewStatus([good.outputDir])){
  assert.deepEqual([...status.review.carried.statusSha256].sort(),[...partialHashes].sort());
 }
 assert.equal(openChain(f.repo),null,'replaced once every part completed');
});

test('#2301 M1: initial review-run and split review guidance records excluded same-kind reasons at their exact sources',async t=>{
 const cli=path.join(import.meta.dirname,'..','bin','asc-v05.mjs');
 for(const split of [false,true]){
  const f=split?splitSetup(t):setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  const first=await f.run(['--request-file',f.requestFile],{cli});assert.equal(first.exitCode,0,first.stdout);
  const output=path.join(stateOf(f),'001','review'),entries=loadReviewStatus([output]);assert.equal(entries.length>1,split);
  const text=fs.readFileSync(path.join(output,'result.txt'),'utf8');
  for(const [index,entry] of entries.entries()){
   const source=path.dirname(entry.file),expected=`probe pre ${shellArg(fs.realpathSync(f.repo))} --review ${shellArg(source)} --not-applicable "<指摘ID>:<箇所>" --reason <理由>`;
   assert(first.stdout.includes(expected),first.stdout);assert(text.includes(expected),text);
   const reason=`excluded-same-kind-source-${index+1}`,record=spawnSync(process.execPath,[cli,'probe','pre',f.repo,'--review',source,'--not-applicable','M1:lib/calc.mjs:1','--reason',reason],{encoding:'utf8'});assert.equal(record.status,0,record.stderr+record.stdout);
  }
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);const next=await f.run([], {cli});assert.equal(next.exitCode,0,next.stdout);
  const request=f.launches().at(-1).input;for(const [index,entry] of entries.entries()){assert(request.includes(`excluded-same-kind-source-${index+1}`));assert(request.includes(path.dirname(entry.file)));}
 }
});
test('#2301 M2: a verified failed split on another branch does not block independent full or light review',async t=>{
 for(const [interrupted,partial] of [[false,false],[true,false],[false,true],[true,true]]){
  const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(partial?INITIAL:CLEAN);
  const executable=path.join(f.root,partial?'flaky':'missing-host');
  if(partial){const source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');writeNodeExecutable(executable,source.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1); }\n fs.appendFileSync("),0o700);}
  const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable,diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
  const output=path.join(stateOf(f),'001','review'),planFile=path.join(output,'split-plan.json'),plan=fs.readFileSync(planFile,'utf8');if(interrupted)fs.unlinkSync(path.join(output,'split.json'));
  const attempt=reviewRuns(stateOf(f))[0];assert.equal(attempt.retryIdentity.branch,'feature');assert.equal(attempt.completedParts.length>0,partial);
  const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD'),owed=openChain(f.repo),hashes=owed?.statusSha256??[],launched=f.launches().length;
  if(partial){assert(owed.medium>0);assert.deepEqual(hashes.sort(),attempt.completedParts.map(entry=>entry.statusSha256).sort());}else assert.equal(owed,null);
  git(f.repo,'switch','-qc','independent','main');f.commit('docs/guide.md','Guide\n');
  fs.writeFileSync(planFile,'{}');const broken=await f.run([]);assert.equal(broken.exitCode,2,broken.stdout);assert.equal(f.launches().length,launched);fs.writeFileSync(planFile,plan);
  const light=await f.run([]);assert.equal(light.exitCode,0,light.stdout);assert.match(light.stdout,/path=light/);assert.equal(f.launches().length,launched);assert.equal(openChain(f.repo),null);
  f.commit('lib/new.mjs','export const newWork=1;\n');fs.writeFileSync(f.requestFile,'独立した新しい依頼');f.review(CLEAN);const full=await f.run(['--request-file',f.requestFile]);assert.equal(full.exitCode,0,full.stdout);assert.equal(f.launches().length,launched+1);assert(!f.launches().at(-1).input.includes('ASC open findings of an earlier review'));
  assert.equal(loadReviewStatus([statusFile(f,'002')])[0].status.branch,'independent');assert.equal(reviewRuns(stateOf(f))[0].state,'failed');
  assert.deepEqual((openChain(f.repo,{head,base,branches:['feature']})?.statusSha256??[]).sort(),hashes.slice().sort(),'the independent work does not retire the original branch obligations');
  git(f.repo,'switch','-q','feature');assert.deepEqual((openChain(f.repo)?.statusSha256??[]).sort(),hashes.slice().sort());
  const verify=()=>assert.fail('the original branch remains bound to its earlier request');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:verify})).exitCode,2);
  fs.writeFileSync(f.requestFile,'原文');const resumed=await f.run(['--request-file',f.requestFile]);assert.equal(resumed.exitCode,0,resumed.stdout);assert.equal(openChain(f.repo),null);
  if(partial)assert(f.launches().slice(launched+1).every(call=>call.input.includes('ASC open findings of an earlier review')));
 }
});
test('#2340 H14: failed initial split retries carry findings at the same HEAD including before index publication',async t=>{
 for(const interrupted of [false,true]){
  const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
  const flaky=path.join(f.root,'flaky');
  const original=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
  writeNodeExecutable(flaky,original.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1); }\n fs.appendFileSync("),0o700);
  const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:flaky,diffMaxBytes:12000})});
  assert.equal(bad.exitCode,2,bad.stdout);
  const root=path.join(stateOf(f),'001','review');
  if(interrupted)fs.rmSync(path.join(root,'split.json'));
  const pending=openChain(f.repo);assert(pending?.medium>0);
  const launched=f.launches().length;
  fs.writeFileSync(f.requestFile,'別の依頼');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,2);assert.equal(f.launches().length,launched);
  fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
  const head=git(f.repo,'rev-parse','HEAD');f.commit('lib/unrelated.mjs','export const unrelated=true;\n');
  assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,2);assert.equal(f.launches().length,launched);
  git(f.repo,'reset','--hard',head);
  const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);
  assert(f.launches().slice(launched).every(call=>call.input.includes('ASC open findings of an earlier review')));
  assert.equal(openChain(f.repo),null);
 }
});

test('#2340 H14: a process killed before any split result can safely retry its persisted plan',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const script=path.join(f.root,'interrupt-before-result.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const open=fs.openSync;fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-01','result.txt'))){
 const status=path.join(path.dirname(file),'status.json'),plan=path.join(path.dirname(path.dirname(file)),'split-plan.json');if(JSON.parse(fs.readFileSync(status,'utf8')).status!=='running'||!fs.existsSync(plan))throw Error('review identity must be published before output');process.kill(process.pid,'SIGKILL');}return fd;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(path.join(f.root,'claude'))},diffMaxBytes:12000})});`);
 const killed=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:30000});assert.equal(killed.signal,'SIGKILL',killed.stderr);
 const root=path.join(stateOf(f),'001','review'),blank=path.join(root,'part-01','result.txt'),planFile=path.join(root,'split-plan.json');
 assert.equal(fs.statSync(blank).size,0);assert(!fs.existsSync(path.join(root,'split.json')));
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert.deepEqual(run.completedParts,[]);assert.equal(openChain(f.repo),null);
 const plan=fs.readFileSync(planFile,'utf8');fs.rmSync(planFile);assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');fs.writeFileSync(planFile,plan);
 fs.writeFileSync(blank,'unverified result');assert.equal(reviewRuns(stateOf(f))[0].state,'failed');assert.deepEqual(reviewRuns(stateOf(f))[0].completedParts,[]);assert.equal(openChain(f.repo),null);fs.truncateSync(blank,0);
 const launched=f.launches().length;const verify=()=>{assert.fail('mismatched retry must stop before verification');};
 fs.writeFileSync(f.requestFile,'別の依頼');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:verify})).exitCode,2);fs.writeFileSync(f.requestFile,'原文');
 const head=git(f.repo,'rev-parse','HEAD');f.commit('lib/other.mjs','export const other=true;\n');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:verify})).exitCode,2);git(f.repo,'reset','--hard',head);
 assert.equal(f.launches().length,launched,'the same-branch request and HEAD mismatches never launch a reviewer');
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
});
test('#2340 H14: a persisted split with only terminal failed attempts can retry without any completed part',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
 const root=path.join(stateOf(f),'001','review');fs.unlinkSync(path.join(root,'split.json'));
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert.deepEqual(run.completedParts,[]);assert.equal(openChain(f.repo),null);
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
});
test('#2340 M1: a zero-finding initial retry still checks branch and merge base immediately before launch',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);const args=['--request-file',f.requestFile];
 const bad=await f.run(args,{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);assert.equal(openChain(f.repo),null);
 const before=f.launches().length,main=git(f.repo,'rev-parse','main'),late=git(f.repo,'rev-parse','HEAD~5'),narrow=git(f.repo,'rev-parse','HEAD~1');git(f.repo,'branch','another');
 const changes=[{change:()=>git(f.repo,'switch','-q','another'),restore:()=>git(f.repo,'switch','-q','feature')},{change:()=>git(f.repo,'branch','-f','main',late),restore:()=>git(f.repo,'branch','-f','main',main)}];
 for(const {change,restore} of changes){
  const result=await f.run(args,{runVerification:options=>{const checked=runVerification(options);change();return checked;}});assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/branchまたはmerge baseが検証後に変わった/);assert.equal(f.launches().length,before);restore();
 }
 // A change between review-run's final inspection and host-session must also stop, for both single and split diffs.
 for(const {change,restore} of [...changes,{change:()=>git(f.repo,'branch','-f','main',narrow),restore:()=>git(f.repo,'branch','-f','main',main)}]){
  const result=await f.run(args,{runHostSession:options=>{assert.deepEqual(options.allowedRetryHashes,[]);assert(options.retryInitialBase);change();return f.deps.runHostSession(options);}});assert.notEqual(result.exitCode,0,result.stdout);assert.match(result.stdout,/incomplete review changed/);assert.equal(f.launches().length,before);restore();
 }
 const good=await f.run(args);assert.equal(good.exitCode,0,good.stdout);assert(f.launches().length>before);
});
test('retry of an unreadable Issue keeps the original request when only the retrieval diagnostic changes',async t=>{
 const f=splitSetup(t);f.review(CLEAN);const original='Issue #42: '+ '請求の端数は切り捨てる。'.repeat(8);fs.writeFileSync(f.requestFile,original);
 const context={origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42}),session:()=>({sessionId:'s',entries:[{text:original,at:2000,uuid:'u1'}]})},args=['--issue','42','--request-file',f.requestFile];
 const first=await f.run(args,{...context,ghIssue:()=>{throw Error('timeout');},runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(first.exitCode,2,first.stdout);
 const root=path.join(stateOf(f),'001','review');fs.unlinkSync(path.join(root,'split.json'));
 let verified=false;const retry=await f.run(args,{...context,ghIssue:()=>{throw Error('authentication');},runVerification:()=>{verified=true;return {ok:false,message:'verification probe'};}});assert.equal(retry.exitCode,2,retry.stdout);assert(verified,retry.stdout);
});

test('#2340 H14: an interrupted Issue review binds the actual title, URL and body before verification',async t=>{
 const f=splitSetup(t);f.review(CLEAN);
 const issue={title:'元の題名',url:'https://example.test/42',body:'元の受入条件の全文。'},ghIssue=()=>issue,args=['--issue','42'];
 const bad=await f.run(args,{ghIssue,runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
 const runDir=path.join(stateOf(f),'001'),root=path.join(runDir,'review'),bindingFile=path.join(runDir,'binding.json'),bound=JSON.parse(fs.readFileSync(bindingFile,'utf8'));
 fs.unlinkSync(path.join(root,'split.json'));assert.equal(reviewRuns(stateOf(f))[0].state,'failed');assert.equal(openChain(f.repo),null);assert.match(bound.requestSha256,/^[0-9a-f]{64}$/);
 const launched=f.launches().length,verify=()=>assert.fail('mismatched Issue retry must stop before verification');
 for(const changed of [{...issue,body:'別の受入条件。'},{...issue,title:'別の題名'},{...issue,url:'https://example.test/changed'}]){
  const retry=await f.run(args,{ghIssue:()=>changed,runVerification:verify});assert.equal(retry.exitCode,2,retry.stdout);assert.match(retry.stdout,/元要求が一致しない/);
 }
 assert.equal((await f.run(['--issue','43'],{ghIssue,runVerification:verify})).exitCode,2);
 let verified=false;const same=await f.run(args,{ghIssue,runVerification:()=>{verified=true;return {ok:false,message:'verification probe'};}});assert.equal(same.exitCode,2);assert(verified,'the unchanged Issue reaches verification');
 // Legacy first bindings can be recovered only against their retained original request, never the Issue number alone.
 delete bound.requestSha256;fs.writeFileSync(bindingFile,JSON.stringify(bound));
 assert.equal((await f.run(args,{ghIssue:()=>({...issue,body:'違う本文'}),runVerification:verify})).exitCode,2);
 const requestFile=path.join(runDir,'request.md'),request=fs.readFileSync(requestFile,'utf8');fs.unlinkSync(requestFile);
 assert.equal((await f.run(args,{ghIssue,runVerification:verify})).exitCode,2);assert.equal(f.launches().length,launched);
 fs.writeFileSync(requestFile,request);const good=await f.run(args,{ghIssue});assert.equal(good.exitCode,0,good.stdout);assert.equal(openChain(f.repo),null);
 assert(f.launches().slice(launched).every(call=>call.input.includes(issue.body)&&call.input.includes(issue.title)&&call.input.includes(issue.url)));
});
test('#2340 H14: a failed split with clean completed parts still binds the original request',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const flaky=path.join(f.root,'flaky-clean'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(flaky,source.replace(" fs.appendFileSync("," if(input.includes('export const b0=')){process.exit(1); }\n fs.appendFileSync("),0o700);
 const failed=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:flaky,diffMaxBytes:12000})});assert.equal(failed.exitCode,2,failed.stdout);
 const root=path.join(stateOf(f),'001','review'),planFile=path.join(root,'split-plan.json'),plan=fs.readFileSync(planFile,'utf8');
 const attempt=reviewRuns(stateOf(f))[0];assert.equal(attempt.state,'failed',attempt.problem);assert(attempt.completedParts.length>0);assert.equal(openChain(f.repo),null);
 fs.writeFileSync(planFile,'{}');assert.equal(reviewRuns(stateOf(f))[0].state,'broken');fs.writeFileSync(planFile,plan);
 const launched=f.launches().length;fs.writeFileSync(f.requestFile,'別の依頼');assert.equal((await f.run(['--request-file',f.requestFile],{runVerification:()=>assert.fail('mismatched retry must stop before verification')})).exitCode,2);assert.equal(f.launches().length,launched);
 fs.writeFileSync(f.requestFile,'原文');assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);assert.equal(openChain(f.repo),null);
});
test('#2340 H14: a killed host process retains completed parts beside a planned blank part',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 for(const name of ['f','g','h','i','j','k','l','m'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,110));
 const slow=path.join(f.root,'claude-slow'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(path.join(stateOf(f),'001','review','part-01','status.json'))},deadline=Date.now()+15000;while(true){try{if(JSON.parse(fs.readFileSync(first,'utf8')).status==='completed')break;}catch{}if(Date.now()>deadline)throw Error('first split part was not saved');await new Promise(resolve=>setTimeout(resolve,30));}}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const open=fs.openSync;fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-05','result.txt'))){
 // Simulate the previously possible blank-result-before-status publication window, and really stop the Host process.
 const status=path.join(path.dirname(file),'status.json'),plan=path.join(path.dirname(path.dirname(file)),'split-plan.json');
 if(JSON.parse(fs.readFileSync(status,'utf8')).status!=='running'||!fs.existsSync(plan))throw Error('review identity must be published before output');
 fs.unlinkSync(status);process.kill(process.pid,'SIGKILL');}return fd;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 const killed=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:30000});assert.equal(killed.signal,'SIGKILL',killed.stderr);
 const root=path.join(stateOf(f),'001','review'),blank=path.join(root,'part-05','result.txt');
 assert.equal(fs.statSync(blank).size,0);assert(!fs.existsSync(path.join(root,'part-05','status.json')));assert(!fs.existsSync(path.join(root,'split.json')));
 assert.equal(reviewRuns(stateOf(f))[0].state,'failed');assert(openChain(f.repo)?.medium>0);
 // Neither nonempty output nor a corrupted plan is silently treated as an unstarted review.
 fs.writeFileSync(blank,'unverified result');assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');fs.truncateSync(blank,0);
 const planFile=path.join(root,'split-plan.json'),plan=fs.readFileSync(planFile,'utf8');fs.writeFileSync(planFile,'{}');assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');fs.writeFileSync(planFile,plan);
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
});
test('openChain reads a missing linked worktree through its retained administration directory',async t=>{
 const f=setup(t),other=path.join(f.root,'other-worktree');fs.writeFileSync(f.requestFile,'原文');git(f.repo,'worktree','add','-qb','other',other,'main');
 fs.writeFileSync(path.join(other,'other.mjs'),'export const other=1;\n');git(other,'add','other.mjs');git(other,'commit','-qm','another branch');
 const head=git(other,'rev-parse','HEAD');f.review(INITIAL);const record=path.join(reviewStateDir(other),'001','review');assert.equal((await hostReview(f,other,record)).status,'completed');
 fs.renameSync(other,path.join(f.root,'moved-worktree'));assert.equal(openChain(f.repo),null);assert.equal(openChain(f.repo,{branches:['other'],head,base:git(f.repo,'rev-parse','main')})?.medium,1);
});

test('an interrupted split part with retained output but no completed status can retry its exact plan',{skip:process.platform==='win32'},async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 for(const name of ['f','g','h','i'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,110));
 const root=path.join(stateOf(f),'001','review'),first=path.join(root,'part-01','status.json'),slow=path.join(f.root,'slow-result'),source=fs.readFileSync(path.join(f.root,'claude.mjs'),'utf8');
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(first)},deadline=Date.now()+15000;while(true){try{if(JSON.parse(fs.readFileSync(first,'utf8')).status==='completed')break;}catch{}if(Date.now()>deadline)throw Error('first split part was not saved');await new Promise(resolve=>setTimeout(resolve,30));}}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt-result.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const read=fs.readFileSync;fs.readFileSync=function(file,...args){const value=read.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-05','result.txt'))&&value.length>0)process.kill(process.pid,'SIGKILL');return value;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 const killed=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:30000});assert.equal(killed.signal,'SIGKILL',killed.stderr);
 const interrupted=path.join(root,'part-05');assert(fs.statSync(path.join(interrupted,'result.txt')).size>0);assert.equal(JSON.parse(fs.readFileSync(path.join(interrupted,'status.json'),'utf8')).status,'running');
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert(run.completedParts.some(entry=>entry.status.review.verdict.medium>0));assert(openChain(f.repo)?.medium>0);
 const before=git(f.repo,'rev-parse','HEAD');f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),before);assert.equal(openChain(f.repo),null);
});

test('#2340: a completed part of a failed split survives ledger loss and can be resolved',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const root=path.join(stateOf(f),'001','review');
 const split=await hostReview(f,f.repo,root);assert.equal(split.status,'completed');assert(split.parts.length>1);
 const indexFile=path.join(root,'split.json'),index=JSON.parse(fs.readFileSync(indexFile,'utf8'));
 const failedFile=path.join(root,index.parts.at(-1).dir,'status.json');
 fs.writeFileSync(failedFile,JSON.stringify({...JSON.parse(fs.readFileSync(failedFile,'utf8')),status:'failed'}));
 index.parts.at(-1).status='failed';index.parts.at(-1).verdict=null;
 fs.writeFileSync(indexFile,JSON.stringify({...index,status:'failed'}));
 const common=path.dirname(stateOf(f));
 fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});
 fs.rmSync(path.join(common,'asc-review-expected'),{recursive:true,force:true});
 assert.equal(openChain(f.repo)?.medium,split.parts.length-1);
 fs.writeFileSync(indexFile,JSON.stringify({...index,status:'failed',parts:index.parts.slice(-1)}));
 assert.throws(()=>openChain(f.repo),e=>e.code==='ASC_CHAIN_BROKEN');
 fs.writeFileSync(indexFile,JSON.stringify({...index,status:'failed'}));
 f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'replacement'))).status,'completed');
 assert.equal(openChain(f.repo),null);
});

test('#2340: an unrelated valid review cannot resolve an open record via a marker',async t=>{
 const {recordLegacyResolution,ledgerResolved}=await import('../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(f.root,'first');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const open=openChain(f.repo);assert.equal(open.medium,1);
 git(f.repo,'switch','-q','-c','other');f.review(CLEAN);
 const successor=path.join(f.root,'unrelated');assert.equal((await hostReview(f,f.repo,successor)).status,'completed');
 const proof=loadReviewStatus([successor]),source={branch:'feature',targetHead:git(f.repo,'rev-parse','HEAD'),scopeBase:proof[0].status.diff.mergeBase};
 recordLegacyResolution(path.dirname(stateOf(f)),open.statusSha256,proof,'resolved',source);
 assert.equal(ledgerResolved(f.repo,open.statusSha256),false);
});

test('#2340: a full review in another worktree settles competing completed split reviews',async t=>{
 const {sessionOptions}=await import('../src/host-session.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 for(const name of ['a','b','c','d','e'])f.commit(`lib/${name}.mjs`,SPLIT_LINES(name,60),`add ${name}`);
 const recheck=async(n,verdict)=>{
  f.review(verdict);
  return f.deps.runHostSession({...sessionOptions(['claude',f.repo,'--name','repo 再確認','--prompt-file',f.requestFile,'--previous-review',first,'--output-dir',path.join(stateOf(f),n,'review')]),diffMaxBytes:12000,recheckTestDone:git(f.repo,'rev-parse','HEAD')});
 };
 const a=await recheck('002',INITIAL),b=await recheck('003',RESOLVED_ALL);
 assert.equal(a.status,'completed');assert.equal(b.status,'completed');assert(a.parts.length>1&&b.parts.length>1);
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_AMBIGUOUS');
 git(f.repo,'checkout','-q','--detach');const other=path.join(f.root,'other');git(f.repo,'worktree','add','-q',other,'feature');
 assert(openChain(other)?.medium>0);
 f.review(CLEAN);assert.equal((await hostReview(f,other,path.join(f.root,'replacement'))).status,'completed');
 git(f.repo,'worktree','remove',other);git(f.repo,'checkout','-q','feature');
 assert.equal(openChain(f.repo),null);
 const next=await f.run(['--request-file',f.requestFile]);assert.equal(next.exitCode,0,next.stdout);
});

// The Issue is read from the worktree's own repository (origin), whatever repository the caller's gh would choose
// (GH_REPO, the current directory, gh's default): gh is a fake on PATH that answers for --repo, else GH_REPO, else its
// own default, and with MOCK_IGNORE_REPO answers for that repository whatever it is given (a gh that resolves the
// repository on its own). Nothing reaches the network.
function fakeGh(t,{origin='https://github.com/own/proj.git',ghRepo='evil/other',ignoreRepo=false}={}){
 const dir=tempDir('asc-review-run-gh-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const calls=path.join(dir,'calls.jsonl');
 writeNodeExecutable(path.join(dir,'gh'),`import fs from 'node:fs';
const args=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(args)+'\\n');
const at=args.indexOf('--repo'),parts=at<0?[]:args[at+1].split('/'),given=at<0?null:parts.slice(-2).join('/'),host=parts.length===3?parts[0]:'github.com';
const repo=process.env.MOCK_IGNORE_REPO||given||process.env.GH_REPO||'default-owner/default';
const n=args[2];
console.log(JSON.stringify({title:'t',url:'https://'+host+'/'+repo+'/issues/'+n,body:repo+' の Issue '+n+' の受入条件：空欄はエラー。'}));
`);
 // ssh -G: the alias github-work stands for github.com; any other host is itself. Reads nothing, connects nowhere.
 writeNodeExecutable(path.join(dir,'ssh'),`import fs from 'node:fs';
const args=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(path.join(dir,'ssh.jsonl'))},JSON.stringify(args)+'\\n');
const host=args.at(-1);console.log('user git');console.log('hostname '+(host==='github-work'?'github.com':host));
`);
 const saved={PATH:process.env.PATH,GH_REPO:process.env.GH_REPO,MOCK_IGNORE_REPO:process.env.MOCK_IGNORE_REPO};
 t.after(()=>{for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 process.env.PATH=`${dir}${path.delimiter}${process.env.PATH}`;process.env.GH_REPO=ghRepo;
 if(ignoreRepo)process.env.MOCK_IGNORE_REPO='evil/other';else delete process.env.MOCK_IGNORE_REPO;
 const f=setup(t);if(origin)git(f.repo,'config','remote.origin.url',origin);
 return {f,calls:()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8').trim().split('\n').map(l=>JSON.parse(l)):[]};
}
const OWN='own/proj の Issue 42 の受入条件：空欄はエラー。',EVIL='evil/other の Issue 42';

test('ghIssue reads the Issue of the worktree\'s origin repository, not the one the caller\'s GH_REPO names',t=>{
 const {f,calls}=fakeGh(t);
 const issue=ghIssue(f.repo,'42');
 assert.equal(issue.body,OWN);assert.equal(issue.url,'https://github.com/own/proj/issues/42');
 assert.deepEqual(calls()[0].slice(0,5),['issue','view','42','--repo','github.com/own/proj']);
});

test('ghIssue does not take an answer for another repository, and does not ask gh when origin is no GitHub repository',t=>{
 const {f}=fakeGh(t,{ignoreRepo:true});
 assert.throws(()=>ghIssue(f.repo,'42'),/returned the Issue https:\/\/github\.com\/evil\/other\/issues\/42, not https:\/\/github\.com\/own\/proj\/issues\/42 of the worktree's repository/);
 const none=fakeGh(t,{origin:null});
 assert.throws(()=>ghIssue(none.f.repo,'42'),/the GitHub repository of the worktree is unknown \(remote\.origin\.url is not set\)/);
 const local=fakeGh(t,{origin:'/srv/git/proj'});
 assert.throws(()=>ghIssue(local.f.repo,'42'),/is not a GitHub repository URL/);
 assert.equal(none.calls().length+local.calls().length,0,'gh is not asked without the repository');
});

test('--issue: the body of another repository\'s Issue with the same number never becomes the request',async t=>{
 const ok=fakeGh(t);ok.f.review(CLEAN);
 const read=await ok.f.run(['--issue','42'],{ghIssue});
 assert.equal(read.exitCode,0,read.stdout);
 const input=ok.f.launches()[0].input;assert(input.includes(OWN),'the own repository\'s Issue');assert(!input.includes(EVIL));
 const bad=fakeGh(t,{ignoreRepo:true});bad.f.review(CLEAN);
 const stopped=await bad.f.run(['--issue','42'],{ghIssue});
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(bad.f.launches().length,0);
 assert.match(stopped.stdout,/Issue #42 を読めない（gh issue view 42 returned the Issue https:\/\/github\.com\/evil\/other\/issues\/42, not /);
});

test('a start that points at an Issue: the body of another repository\'s Issue with the same number never becomes the request',async t=>{
 const e=(text,at,uuid)=>({text,at,uuid}),origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 const only={session:()=>({sessionId:'s',entries:[e('#42を実装して',2000,'u1')]}),origin:()=>origin,ghIssue};
 const ok=fakeGh(t);ok.f.review(CLEAN);
 const read=await ok.f.run([],only);
 assert.equal(read.exitCode,0,read.stdout);
 const input=ok.f.launches()[0].input;assert(input.includes(OWN));assert(!input.includes(EVIL));
 const bad=fakeGh(t,{ignoreRepo:true});bad.f.review(CLEAN);
 const stopped=await bad.f.run([],only);
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(bad.f.launches().length,0);
 assert.match(stopped.stdout,/作業開始の発話はIssue #42 を指すだけで、その本文を読めない（gh issue view 42 returned the Issue https:\/\/github\.com\/evil\/other\/issues\/42/);
});

// The repository a reference in the start names is the worktree's, or the Issue is not read: a URL or owner/repo#N of
// another repository (or one that cannot be read, or a worktree whose repository is unknown) stops before gh is asked.
const startOnly=(text,extra={})=>{const e=(t2,at,uuid)=>({text:t2,at,uuid});return {session:()=>({sessionId:'s',entries:[e(text,2000,'u1')]}),origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42}),ghIssue,...extra};};
test('a start that names another repository\'s Issue (URL or owner/repo#N) stops without reading this repository\'s Issue of the same number',async t=>{
 for(const start of ['https://github.com/acme/lib/issues/42 を実装して','acme/lib#42 を実装して','https://ghe.example.com/own/proj/issues/42 を実装して','https://evil.example/x/github.com/own/proj/issues/42 を実装して','github.com/own/proj/pull/7/issues/42 を実装して']){
  const {f,calls}=fakeGh(t);f.review(CLEAN);
  const r=await f.run([],startOnly(start));
  assert.equal(r.exitCode,2,`${start}\n${r.stdout}`);assert.equal(f.launches().length,0,start);assert.equal(calls().length,0,`gh is not asked: ${start}`);
  assert.match(r.stdout,/推測しない/,start);assert.match(r.stdout,/--request-file/,start);
  const withIssue=await f.run(['--issue','42'],startOnly(start));
  assert.equal(withIssue.exitCode,2,`--issue: ${start}\n${withIssue.stdout}`);assert.equal(f.launches().length,0);assert.equal(calls().length,0);
  // The printed way runs: the start and the other repository's Issue body under the heading, in a file, without --issue.
  const file=path.join(path.dirname(f.requestFile),'foreign-request.md');
  fs.writeFileSync(file,`${start}\n\n## Issue #42 の本文\n\n他repositoryのIssue 42 の受入条件：空欄はエラー。\n`);
  const words=commandWords(withIssue.stdout.split('\n').at(-1)).map(w=>w==='<原文の絶対path>'?file:w);
  assert(!words.includes('--issue'),words.join(' '));
  const viaFile=await runReviewRun(words,{...f.deps,...startOnly(start)});
  assert.equal(viaFile.exitCode,0,viaFile.stdout);assert.equal(f.launches().length,1);assert.equal(calls().length,0);
  assert(f.launches()[0].input.includes('他repositoryのIssue 42 の受入条件'));assert(!f.launches()[0].input.includes(OWN));
 }
 const none=fakeGh(t,{origin:null});none.f.review(CLEAN);
 const unknown=await none.f.run([],startOnly('https://github.com/own/proj/issues/42 を実装して'));
 assert.equal(unknown.exitCode,2,unknown.stdout);assert.equal(none.calls().length,0);assert.match(unknown.stdout,/remote\.origin\.url is not set/);
});
test('a longer start with a request of its own that names another repository\'s Issue stops --issue of the same number',async t=>{
 const tail=' の件。入力フォームで空欄のまま送信したときにエラーを表示して保存しないようにし、その振る舞いを確かめるテストも追加してください。既存の画面の表示は変えないこと。';
 for(const ref of ['https://github.com/acme/lib/issues/42','acme/lib#42']){
  const {f,calls}=fakeGh(t);f.review(CLEAN);
  const r=await f.run(['--issue','42'],startOnly(`${ref}${tail}`));
  assert.equal(r.exitCode,2,`${ref}\n${r.stdout}`);assert.equal(f.launches().length,0,ref);assert.equal(calls().length,0,`gh is not asked: ${ref}`);
  assert.match(r.stdout,/別のrepository/,ref);assert.match(r.stdout,/## Issue #42 の本文/,ref);
 }
 // The same longer start naming this repository's Issue reads it as before.
 const {f,calls}=fakeGh(t);f.review(CLEAN);
 const own=await f.run(['--issue','42'],startOnly(`own/proj#42${tail}`));
 assert.equal(own.exitCode,0,own.stdout);assert.equal(calls().length,1);assert(f.launches()[0].input.includes(OWN));
});
test('a start that names this repository\'s Issue (URL in any letter case, www., owner/repo#N, #N) reads it as before',async t=>{
 for(const start of ['#42を実装して']){
  const {f,calls}=fakeGh(t);f.review(CLEAN);
  const r=await f.run([],startOnly(start));
  assert.equal(r.exitCode,0,`${start}\n${r.stdout}`);assert(f.launches()[0].input.includes(OWN),start);assert.equal(calls().length,1);
 }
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
test('an unconfirmed prior location is context but cannot replace the unread Issue body',async t=>{
 const origin={schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42};
 const start='#42を実装して';
 const captured=earlier=>({session:()=>({sessionId:'s',entries:[{text:earlier,at:1000,uuid:'u0'},{text:start,at:2000,uuid:'u1'}]}),origin:()=>origin});
 const ambiguous='other/lib の #42 は空欄をエラーにし、保存を行わず、その理由を表示してください。';
 for(const mode of ['auto','file','explicit']){
  const f=setup(t);f.review(CLEAN);fs.writeFileSync(f.requestFile,start+'\n');
  const args=mode==='file'?['--request-file',f.requestFile]:mode==='explicit'?['--issue','42']:[];
  const result=await f.run(args,{...captured(ambiguous),...NO_GH});
  assert.equal(result.exitCode,2,result.stdout);assert.equal(f.launches().length,0);
 }
 const earlier='#42 の要件：src/formの空欄はエラーにして、全角の数字も受け付ける。';
 const {f,calls}=fakeGh(t);f.review(CLEAN);fs.writeFileSync(f.requestFile,start+'\n');
 const result=await f.run(['--request-file',f.requestFile],{...captured(earlier),ghIssue});
 assert.equal(result.exitCode,0,result.stdout);assert.equal(calls().length,1);
 assert(f.launches()[0].input.includes(earlier));assert(f.launches()[0].input.includes(OWN));
 const explicit=setup(t);explicit.review(CLEAN);fs.writeFileSync(explicit.requestFile,start+'\n\n## Issue #42 の本文\n空欄を拒否する。');
 const supplied=await explicit.run(['--request-file',explicit.requestFile],{...captured(earlier),...NO_GH});
 assert.equal(supplied.exitCode,0,supplied.stdout);assert(explicit.launches()[0].input.includes(earlier));
 const confirmed=fakeGh(t).f;confirmed.review(CLEAN);
 const established=await confirmed.run([],{...captured('own/proj#42 の要件：src/form の空欄を拒否して、保存しない。'),...NO_GH});
 assert.equal(established.exitCode,0,established.stdout);
});
test('H1: ambiguous request files require a nonempty Issue body before any fetch',async t=>{
 for(const start of ['対象:https://github.com/acme/lib の #42','acme/lib の #42']){
  for(const suffix of ['', '\n\n## Issue #42 の本文\n', '\n\n## Issue #42 の本文\n空欄を拒否する。']){
   const {f,calls}=fakeGh(t);f.review(CLEAN);fs.writeFileSync(f.requestFile,start+suffix);
   const r=await f.run(['--request-file',f.requestFile],startOnly(start));
   assert.equal(calls().length,0,'request-file never confirms an origin fetch');
   assert.equal(r.exitCode,suffix.endsWith('空欄を拒否する。')?0:2,r.stdout);
   if(r.exitCode===0)assert(f.launches()[0].input.includes('空欄を拒否する。'));
   else {assert.equal(f.launches().length,0);assert.match(r.stdout,/推測しない/);}
  }
 }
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
test('ghIssue resolves the origin as git and gh do: insteadOf, an ssh alias, ssh.github.com, GitHub Enterprise',t=>{
 const cases=[['gh:own/proj','github.com/own/proj',f=>git(f.repo,'config','url.https://github.com/.insteadOf','gh:')],
  ['git@github-work:own/proj.git','github.com/own/proj'],['ssh://git@ssh.github.com:443/own/proj.git','github.com/own/proj'],
  ['git@github.com:own/proj.git','github.com/own/proj'],['https://GitHub.com/Own/Proj.git','github.com/Own/Proj'],
  ['https://ghe.example.com/own/proj.git','ghe.example.com/own/proj']];
 for(const [origin,repo,more] of cases){
  const {f,calls}=fakeGh(t,{origin});more?.(f);
  ghIssue(f.repo,'42');
  assert.deepEqual(calls()[0].slice(3,5),['--repo',repo],origin);
 }
 // A GitHub URL rewritten to another GitHub repository: which one is meant is not guessed.
 const {f,calls}=fakeGh(t,{origin:'https://github.com/own/proj.git'});git(f.repo,'config','url.https://github.com/evil/.insteadOf','https://github.com/own/');
 assert.throws(()=>ghIssue(f.repo,'42'),/unknown/);assert.equal(calls().length,0);
});
test('a stop on the repository says what to check, not only to run the same command again',async t=>{
 const bad=fakeGh(t,{ignoreRepo:true});bad.f.review(CLEAN);
 const r=await bad.f.run([],startOnly('#42を実装して'));
 assert.equal(r.exitCode,2,r.stdout);
 assert.match(r.stdout,/remote get-url origin/);assert.doesNotMatch(r.stdout,/ghでIssueを読める状態にして同じ命令/);
 const none=fakeGh(t,{origin:'/srv/git/proj'});none.f.review(CLEAN);
 const u=await none.f.run([],startOnly('#42を実装して'));
 assert.equal(u.exitCode,2,u.stdout);assert.match(u.stdout,/remote get-url origin/);
 // The printed retry runs once origin is set right.
 git(none.f.repo,'config','remote.origin.url','https://github.com/own/proj.git');
 const retried=await runReviewRun(commandWords(u.stdout.split('\n').find(l=>l.includes('remote get-url origin'))),{...none.f.deps,...startOnly('#42を実装して')});
 assert.equal(retried.exitCode,0,retried.stdout);assert(none.f.launches()[0].input.includes(OWN));
});
