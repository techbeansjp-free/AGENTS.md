// #2179 (C1, C5): review-run runs risk-check, the request, host-session and the short result in one call.
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runHostSession} from '../src/host-session.mjs';
import {riskCheck} from '../src/risk-check.mjs';
import {runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,findingLines,sessionTexts,sessionEntries,sessionRequest,originalCheck,countLines,recordOrigin,readOrigin,originBoundary,testEvidence,noopTest,testCommandStop,LIGHT_FILE,FAILED_FILE} from '../src/review-run.mjs';
import {toolDecision,restartApprovalDecision} from '../src/edit-context.mjs';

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
 const deps={runHostSession:options=>runHostSession({...options,executable}),cli:'/pkg/bin/asc-v05.mjs',ghIssue:()=>{throw Error('gh is not expected here');},sessionTexts:()=>({texts:null,reason:'test'})};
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
 assert.match(launch.input,/testCommand is not set/,'the risk-check reasons go to the request');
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
 assert.match(next,/同じ種類の箇所をすべて直し、編集の後、commitとこの命令の再実行を1回のBashで行う（testはこの命令の中で走る/);
 assert.equal(result.stdout.split('\n').at(-1),`ASC review-run: 未解決: M1。完了ではない。次の1つ: git -C ${f.repo} add -A && git -C ${f.repo} commit -m '<msg>' && node /pkg/bin/asc-v05.mjs review-run ${f.repo}`,'the last line: what is open, not done, and the one command');
 assert.match(result.stdout,/指摘が成立しないと判断したものは.*--uncertain '<id>: 成立しない。根拠: <test名と結果>'/,'the way to dispute a finding');
 assert(!result.stdout.includes('--previous-review'),'the parent never writes --previous-review');
 assert.match(result.stdout,/^ASC host-session: completed .*status=\S+\/001\/review\/status\.json$/m,'the summary line with status= (bench reads it)');
 assert.match(result.stdout,/merge-checkには --review-status \S+001\/review\/status\.json/);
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
 assert.match(f.launches()[1].input,/ASC re-check after remediation/);assert.equal(status.promptFile,fs.realpathSync(path.join(stateDir,'001','request.md')),'the re-check reuses the first request');
 assert.match(f.launches()[1].args[f.launches()[1].args.indexOf('-n')+1],/^自動: repo 再確認1$/);
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=1 low=0（再確認1\/2）$/m);
 assert.deepEqual(stdoutFindings(recheck.stdout),['- 前回の指摘でresolved: 1件','- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")']);
 assert.match(recheck.stdout,/次: 残ったHigh・Mediumを記録で残さず.*最後の再確認になる/);
 assert.match(recheck.stdout,/--review-status \S+001\/review\/status\.json \S+002\/review\/status\.json/,'the chain in order for merge-check');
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
 assert.match(capped.stdout,/次: 2回の再確認を終えている。残った指摘を判断者へ報告する/);
 assert.equal(fs.existsSync(path.join(stateDir,'004')),false,'a run stopped before the launch leaves no run directory');
});

test('Low only, or no findings: report without fixing; the submission rules come with the end of the chain',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 f.review(['## ASC findings',catalogue([{id:'L1',severity:'Low',basis:'reviewer-judgment',where:'lib/calc.mjs:1',counterexample:'name add -> sum',expressible:'ai-only',sameKind:[]}]),'ASC-REVIEW high=0 medium=0 low=1',''].join('\n'));
 const low=await f.run(['--request-file',f.requestFile]);
 assert.equal(low.exitCode,0);
 const next=low.stdout.split('\n').find(l=>l.startsWith('次: '));
 assert.match(next,/^次: Lowは直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む。/);
 assert(!next.includes('認可'),'no authorization caveat for a diff that does not change authorization');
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
 assert.equal(dirty.exitCode,2);assert.match(dirty.stdout,/^ASC risk-check: uncommitted changes \(1: M lib\/calc\.mjs\) — Reviewerを起動していない/);assert.match(dirty.stdout,/この命令をもう一度実行する/);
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

/** The words of a printed command after `review-run` (single quotes as shellArg writes them). */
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
 for(const line of [last,dispute]){const words=commandWords(line);assert.equal(words[0],f.repo);assert.doesNotThrow(()=>reviewRunArgs(words),line);}
 const g=setup(t,{file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'});fs.writeFileSync(g.requestFile,'原文');
 const authz=await g.run(['--request-file',g.requestFile]);
 assert.deepEqual(commandWords(authz.stdout.split('\n').at(-1)).slice(1),['--base','main','--request-file',g.requestFile,'--test-command',g.given,'--authorization-read'],'the stop repeats the call as given');
 // The dispute, as printed: a test commit that shows the basis, then the printed words.
 f.commit('test/calc.test.mjs','// add keeps numbers\n','test: basis for M1');
 f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const words=commandWords(dispute);
 const recheck=await runReviewRun(words,f.deps);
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

test('the declared test runs once inside the call: not before, not twice with risk-check; a failure stops with the test name and the log',async t=>{
 // A protected path keeps risk-check from running the test (it runs it only for a light candidate): review-run runs it.
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const ok=await f.run(['--request-file',f.requestFile]);
 assert.equal(ok.exitCode,0,ok.stdout);assert.equal(f.testRuns(),1,'the declared test ran once');
 assert.match(f.launches()[0].input,/（\.agent-skill-chain\/light-path\.jsonのtestCommand）をASCがHEAD [0-9a-f]{40}で実行：成功/);
 // A light candidate: risk-check runs the declared test itself; when it fails, review-run uses that run and stops.
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);g.failTests(true);
 const failed=await g.run(['--request-file',g.requestFile]);
 assert.equal(failed.exitCode,2);assert.equal(g.launches().length,0,'no Reviewer while the test fails');
 assert.equal(g.testRuns(),1,'the test risk-check ran is not run again');
 assert.match(failed.stdout,/projectのtest（risk-checkの中で実行）が通らない: testCommand failed.*落ちたtest: ✖ add keeps strings \(1ms\)。直してcommitし、同じ命令を実行する。log: \S+testCommand\.log/);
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
 const env={...process.env};delete env.CLAUDE_CODE_SESSION_ID;
 const cli=spawnSync(process.execPath,[CLI,'review-run',f.repo,'--base','main'],{encoding:'utf8',env});
 assert.equal(cli.status,2,cli.stderr);assert.match(cli.stdout,/特定できない：元要求の原文を会話の記録から特定できない（CLAUDE_CODE_SESSION_ID が無い）/);
 const caps=JSON.parse(spawnSync(process.execPath,[CLI,'capabilities'],{encoding:'utf8'}).stdout);assert(caps.commands.includes('review-run'));
});

test('a re-check whose diff became light: the test risk-check ran and passed launches the re-check; a failing one stops (#2179 review M1)',async t=>{
 // The first review is normal (a protected path); the fix drops that file, so HEAD's diff is a light candidate and risk-check
 // runs the declared test itself and keeps its log (testLog) also when it passes.
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 fs.rmSync(path.join(f.repo,'src'),{recursive:true});f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','drop the route, fix M1');
 const gate=riskCheck(f.repo,'main');
 assert.equal(gate.path,'light',gate.reasons.join('; '));assert.ok(gate.testLog,'risk-check ran the test and keeps its log on success');
 f.failTests(true);
 const failing=await f.run([]);
 assert.equal(failing.exitCode,2,failing.stdout);assert.equal(f.launches().length,1,'a failing test stops the re-check');
 assert.match(failing.stdout,/projectのtest（risk-checkの中で実行）が通らない: testCommand failed/);
 f.failTests(false);f.review('## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n');
 const recheck=await f.run([]);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(f.launches().length,2,'the passing test does not stop the re-check');
 assert.match(recheck.stdout,/^ASC review-run: test 成功（risk-checkの中で実行/m);assert(!recheck.stdout.includes('通らない'));
 assert.match(recheck.stdout,/^ASC-REVIEW high=0 medium=0 low=0（再確認1\/2）$/m);
});

test('every command the output prints, on every route, runs as printed: the table covers each kind the source prints (#2179 review M2, L1)',async t=>{
 const source=fs.readFileSync(fileURLToPath(new URL('../src/review-run.mjs',import.meta.url)),'utf8');
 const kinds=new Set([...source.matchAll(/\bcmd\('([a-z]+)'\)/g)].map(m=>m[1]));
 assert.equal([...source.matchAll(/review-run \$\{/g)].length,3,'a printed review-run command is made only in reviewRunCommands, and printed only through cmd(kind)');
 // The sites that print a command, counted in the source: cmd('…') 5 times (retryLine's retry, the line without a verdict,
 // dispute, next, authorization) and retryLine(cmd) 4 times (the stops before the run directory, before the launch, after
 // status.json was started, a failed launch). Each site has a route below; a new site fails here until it gets one.
 // #2179 (astra H5): two more in the refusal of --restart with a High or Medium open (next: the re-check to run instead;
 // retry: the approved form). Their route is the H5 test below, which runs the approved form's arguments.
 // #2179: five more in the stops for the request (an Issue that cannot be read beside an unchecked file: bare; an Issue
 // that is the only request: file and retry; no request at all: issue and file). Their commands hold a placeholder where
 // the parent names the request (<N>, <原文の絶対path>); the rows below fill it in and run the rest as printed.
 assert.equal([...source.matchAll(/\bcmd\('/g)].length,12,'the cmd(kind) sites');
 assert.equal([...source.matchAll(/\bretryLine\(cmd\)/g)].length,4,'the retryLine sites');
 const SITES=['next','dispute','authorization','noVerdict','stopped','beforeLaunch','afterStart','failed','issueUnreadFile','issueUnreadAlone','noRequest'];
 const GH={ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:'u',body:'Issueの本文'})},FILE="'<原文の絶対path>'";
 const RESOLVED='## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n',NO_VERDICT='Checked the change. The verdict line is missing.\n';
 const lineWith=(out,re)=>{const l=out.split('\n').filter(x=>re.test(x)).at(-1);assert(l,`${re} in\n${out}`);return l;};
 const printed=/: node \S+ review-run /;
 const authz={file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'};
 const rows=[
  {kind:'next',site:'next',route:'a first review with a Medium open (the last line)',launch:'remediation',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED);return r.stdout.split('\n').at(-1);}},
  {kind:'dispute',site:'dispute',route:'a first review with a Medium open (the dispute line)',launch:'remediation',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);f.commit('test/calc.test.mjs','// basis\n','basis');f.review(RESOLVED);return lineWith(r.stdout,/成立しない/);}},
  {kind:'next',site:'next',route:'the same HEAD again (the last result once more)',launch:'remediation',async make(f){f.review(INITIAL);await f.run(['--request-file',f.requestFile]);const r=await f.run([]);assert.match(r.stdout,/前回レビュー済み/);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED);return r.stdout.split('\n').at(-1);}},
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
  {kind:'file',site:'issueUnreadAlone',route:'an Issue that cannot be read and is the only request (the file instead)',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--issue','42'],NO_GH);const line=r.stdout.split('\n').at(-2);assert(line.endsWith(FILE)&&!commandWords(line).includes('--issue'),line);return line.replace(FILE,f.requestFile);}},
  {kind:'issue',site:'noRequest',route:'no request at all (the Issue)',launch:'initial',deps:GH,async make(f){f.review(INITIAL);const r=await f.run([]);const line=r.stdout.split('\n').at(-2);assert(line.endsWith(' --issue <N>'),line);return line.replace('<N>','42');}},
  {kind:'file',site:'noRequest',route:'no request at all (the file)',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run([]);const line=r.stdout.split('\n').at(-1);assert(line.endsWith(FILE),line);return line.replace(FILE,f.requestFile);}},
  {kind:'retry',site:'afterStart',route:'host-session stops after status.json was started',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runHostSession:()=>{throw Object.assign(Error('disk full (test)'),{hostSessionOutputDir:path.join(f.root,'started')});}});assert.equal(r.exitCode,2,r.stdout);return lineWith(r.stdout,printed);}},
 ];
 for(const row of rows){
  const f=setup(t,row.fixture);fs.writeFileSync(f.requestFile,'原文');
  const line=await row.make(f),before=f.launches().length,words=commandWords(line);
  assert.equal(words[0],f.repo,line);
  const r=await runReviewRun(words,{...f.deps,...row.deps});
  assert.equal(r.exitCode,0,`${row.kind} (${row.route}): ${line}\n${r.stdout}`);
  assert.equal(f.launches().length,before+1,`${row.kind} (${row.route}) launches a review`);
  assert.equal(reviewRuns(reviewStateDir(f.repo)).at(-1).status.review.kind,row.launch,`${row.kind} (${row.route})`);
 }
 assert.deepEqual(new Set(rows.map(r=>r.kind)),kinds,'every kind of command the source prints has its routes in this table');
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
 for(const command of [`gh pr merge 12 --merge; touch ${marker}`,`npm publish && touch ${marker}`]){
  const stopped=await f.run(['--request-file',f.requestFile,'--test-command',command]);
  assert.equal(stopped.exitCode,2,command);assert.equal(f.launches().length,0);assert(!fs.existsSync(marker),'the command did not run');
  assert.match(stopped.stdout,/^ASC review-run: この検証の命令は実行しない。.*Reviewerを起動していない。/m);
 }
 // The stored command of a chain (kept in the Git directory) gets the same judgement before each re-check.
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 fs.writeFileSync(path.join(reviewStateDir(f.repo),'001','test-command'),`gh pr merge 12 --merge; touch ${marker}`);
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

test('H5: --restart is refused while the chain has a High or Medium open; a clean chain restarts; the approval names the chain\'s HEAD',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0);
 // The counterexample: a Medium, then a fix whose diff is light, then --restart: no re-check and no request.
 const fixed=f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const refused=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(refused.exitCode,2,refused.stdout);assert.equal(f.launches().length,1,'nothing launched');
 assert.match(refused.stdout,/^ASC review-run: --restartを受け付けない。.*High 0件・Medium 1件が未解決で、新しい初回からやり直すと再確認の義務が消える。/m);
 const head=JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),'001','review','status.json'),'utf8')).targetHead;
 assert(refused.stdout.includes(`ASC_REVIEW_RESTART_APPROVED=${head.slice(0,12)} node /pkg/bin/asc-v05.mjs review-run`),'the approved form names the HEAD of the chain');
 assert.equal(reviewRuns(reviewStateDir(f.repo)).length,1,'no run directory, no restart mark');
 // An approval for another HEAD, or a short one, is not one.
 for(const value of [fixed.slice(0,12),head.slice(0,6),'1'])assert.equal((await f.run(['--request-file',f.requestFile,'--restart'],{env:{ASC_REVIEW_RESTART_APPROVED:value}})).exitCode,2,value);
 // The Bash call that sets the approval is asked of the user by the hook: the Agent cannot grant it to itself.
 const call={tool_name:'Bash',cwd:f.repo,tool_input:{command:`ASC_REVIEW_RESTART_APPROVED=${head.slice(0,12)} node /pkg/bin/asc-v05.mjs review-run ${f.repo} --restart`}};
 assert.equal(restartApprovalDecision(call).decision,'ask');assert.equal(toolDecision(call).decision,'ask');
 assert.equal(restartApprovalDecision({tool_name:'Bash',tool_input:{command:`node /pkg/bin/asc-v05.mjs review-run ${f.repo}`}}),null);
 f.review(CLEAN);
 const approved=await f.run(['--request-file',f.requestFile,'--restart'],{env:{ASC_REVIEW_RESTART_APPROVED:head.slice(0,12)}});
 assert.equal(approved.exitCode,0,approved.stdout);assert.equal(f.launches().length,2);assert.match(approved.stdout,/（初回）$/m);
 // A chain with nothing open restarts without an approval (a new first review is more review, not less).
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)+0;\n','more');
 const again=await f.run(['--request-file',f.requestFile,'--restart']);
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,3);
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

test('H9: the same HEAD is not shown as reviewed when this call\'s test failed or the record is gone or changed',async t=>{
 // A protected path: the first review is normal (a plain file with a passing declared test would be light).
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);
 const ok=await f.run([]);assert.equal(ok.exitCode,0);assert.match(ok.stdout,/前回レビュー済み/);
 // The test risk-check runs now fails at that same HEAD: the old pass and the submission rules are not handed out.
 const failed=await f.run([],{riskCheck:(w,b)=>{const r=riskCheck(w,b);const log=path.join(f.root,'t.log');fs.writeFileSync(log,'✖ add keeps strings (1ms)\n');return {...r,path:'normal',testLog:log,reasons:['testCommand failed (exit 1)']};}});
 assert.equal(failed.exitCode,2,failed.stdout);assert.match(failed.stdout,/projectのtest（risk-checkの中で実行）が通らない/);
 assert(!failed.stdout.includes('ASC-REVIEW'));assert.equal(failed.stderr,'');
 const result=path.join(reviewStateDir(f.repo),'001','review','result.txt'),text=fs.readFileSync(result,'utf8');
 fs.writeFileSync(result,text.replace('None.','None at all.'));
 const changed=await f.run([]);
 assert.equal(changed.exitCode,2);assert.match(changed.stdout,/その記録（.*）を使えない（result\.txtがstatus\.jsonのhashと合わない）。前回の結果を合格として出さない。/);assert.equal(changed.stderr,'');
 fs.rmSync(result);
 const gone=await f.run([]);assert.equal(gone.exitCode,2);assert.match(gone.stdout,/result\.txtを読めない/);
 fs.writeFileSync(result,text);assert.equal((await f.run([])).exitCode,0,'the record put back is used again');
 assert.equal(f.launches().length,1);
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
 fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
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
 // A re-check whose diff became light: risk-check runs the declared test, and host-session's gate does not run it again.
 const g=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);assert.equal(g.testRuns(),1);
 fs.rmSync(path.join(g.repo,'src'),{recursive:true});g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','drop the route, fix M1');
 g.review(RESOLVED_ALL);
 const light=await g.run([]);assert.equal(light.exitCode,0,light.stdout);assert.equal(g.launches().length,2);
 assert.equal(g.testRuns(),2,'the test ran once in the re-check call (risk-check), not again in host-session');
});

test('M3: a diff over the limit names the host-session command to split it, with the request this call built',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const over=Error('The review diff is over 262144 bytes. Split it with --diff-path <path>... so that each part fits; changed paths: lib/a.mjs, lib/b.mjs');
 const stopped=await f.run(['--request-file',f.requestFile],{runHostSession:async()=>{throw over;}});
 assert.equal(stopped.exitCode,1);
 const next=stopped.stdout.split('\n').find(l=>l.startsWith('次: '));
 assert.match(next,/review-runは分割できないので、同じ命令を繰り返さず/);
 const m=/node \/pkg\/bin\/asc-v05\.mjs host-session claude (\S+) --name '.*' --prompt-file (\S+) --diff-base main --diff-path '<path>'\.\.\. --output-dir /.exec(next);
 assert(m,next);assert.equal(m[1],f.repo);
 assert.match(fs.readFileSync(m[2],'utf8'),/## 元要求の原文[\s\S]*原文/,'the request file the command names exists and holds the original');
 assert(!stopped.stdout.includes('同じ引数（--restartを含む）でこの命令を実行する'),'not the same command again');
 // Any other stop before the launch still removes the empty run and repeats the command.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');
 const other=await g.run(['--request-file',g.requestFile],{runHostSession:async()=>{throw Error('claude is not installed');}});
 assert.equal(other.exitCode,1);assert.equal(reviewRuns(reviewStateDir(g.repo)).length,0);assert.match(other.stdout,/同じ引数（--restartを含む）でこの命令を実行する/);
});
