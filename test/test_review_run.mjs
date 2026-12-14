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
import {runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,findingLines,sessionTexts,originalCheck,countLines} from '../src/review-run.mjs';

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
 await assert.rejects(f.run([]),/元要求の原文が要る（--request-file .* か --issue <N>）。原文なしではReviewerを起動しない/);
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

test('a failed launch exits 2 with the cause and does not count as a review; the next call launches the first review again',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const failing={runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'no-such-claude')})};
 const failed=await f.run(['--request-file',f.requestFile],failing);
 assert.equal(failed.exitCode,2);assert.match(failed.stdout,/host-session failed \(/);assert.match(failed.stdout,/ASC host-session: failed/);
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

test('the request file is checked against the conversation record: a summary stops, the original passes, no record is said',async t=>{
 const config=tempDir('asc-review-run-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const sid='0123abcd-session',project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,sid,'subagents'),{recursive:true});
 const prompt='足し算の関数で、文字列の数も数として足せるようにする。空文字列はエラーにする。既存のtestは変えない。';
 const records=[{type:'user',message:{content:prompt}},{type:'user',isMeta:true,message:{content:'meta text that is long enough to count'}},
  {type:'user',message:{content:[{type:'tool_result',content:'tool output that is long enough to count'}]},toolUseResult:{}},
  {type:'user',origin:{kind:'task-notification'},message:{content:'a notification that is long enough to count'}},{type:'user',message:{content:'<command-name>/clear</command-name> long enough to count'}}];
 fs.writeFileSync(path.join(project,`${sid}.jsonl`),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 fs.writeFileSync(path.join(project,sid,'subagents','agent-a1.jsonl'),JSON.stringify({type:'user',message:{content:'サブエージェントへの依頼の本文。親が書いた要約なので原文ではない。'}})+'\n');
 const session=sessionTexts({sessionId:sid,configDirectory:config});
 assert.deepEqual(session.texts,[prompt],'only the user\'s prompts: no subagent task (its caller cannot be told from the session id)');
 assert.equal(sessionTexts({sessionId:undefined,configDirectory:config}).texts,null);
 assert.equal(sessionTexts({sessionId:'other-session',configDirectory:config}).texts,null);
 const summary=originalCheck('文字列も足せるようにする。',session);
 assert.equal(summary.ok,false);assert.deepEqual(summary.missing,['足し算の関数で、文字列の数も数として足せるようにする。','空文字列はエラーにする。','既存のtestは変えない。']);
 assert.equal(originalCheck(`依頼:\n${prompt.replaceAll('。','。\n')}\n補足`,session).ok,true,'line breaks aside, the whole prompt is there');
 const f=setup(t);f.review(INITIAL);
 fs.writeFileSync(f.requestFile,'文字列も足せるようにする。');
 const stopped=await f.run(['--request-file',f.requestFile],{sessionTexts:()=>session});
 assert.equal(stopped.exitCode,2);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/会話の記録で最も長い利用者の依頼（要求を定めた依頼として照合する）を全文では含まない（要約・抜粋か、短い追記だけ）。Reviewerを起動していない。.*その依頼で欠けている文: 「足し算の関数で、文字列の数も数として足せるようにする。」/);
 fs.writeFileSync(f.requestFile,prompt+'\n');
 const passed=await f.run(['--request-file',f.requestFile],{sessionTexts:()=>session});
 assert.equal(passed.exitCode,0,passed.stdout);assert(!passed.stdout.includes('照合できなかった'));
 assert(f.launches()[0].input.includes(prompt+'\n'));
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 const unverified=await g.run(['--request-file',g.requestFile]);
 assert.match(unverified.stdout,/元要求の原文を会話の記録と照合できなかった（test）/);assert.equal(g.launches().length,1);
});

test('the request that defined the work must be in the file: a short follow-up, a short first prompt, a subagent task or a compact summary with a summary stop (#2179 review M3)',async t=>{
 const config=tempDir('asc-review-run-config-');t.after(()=>fs.rmSync(config,{recursive:true,force:true}));
 const sid='4567cdef-session',project=path.join(config,'projects','-repo');fs.mkdirSync(path.join(project,sid,'subagents'),{recursive:true});
 const first='まずこのrepositoryの構成を見てください。お願いします。',defining='足し算の関数で、文字列の数も数として足せるようにする。空文字列はエラーにする。既存のtestは変えない。負の数も扱う。';
 const followUp='テストが落ちているので直してから進めてください。',task='足し算の関数を直す。文字列も足せるようにする（要約）。親が書いたサブエージェントへの依頼。';
 const compact='This session is being continued from a previous conversation. Summary: 文字列も足せるようにする。テストは変えない。';
 // The defining request is pasted (the VS Code extension records a paste in tags): its content is the user's text.
 // A row Claude Code adds itself (rowSource harness) is not a prompt.
 const records=[{type:'user',message:{content:first}},{type:'user',origin:{kind:'human'},message:{content:[{type:'text',text:`<pasted_content id="p1">${defining}</pasted_content id="p1">`}]}},{type:'user',message:{content:followUp}},
  {type:'user',isCompactSummary:true,isVisibleInTranscriptOnly:true,message:{content:compact}},{type:'user',rowSource:'harness',message:{content:[{type:'text',text:'A row the harness added, long enough to be counted.'}]}}];
 fs.writeFileSync(path.join(project,`${sid}.jsonl`),records.map(r=>JSON.stringify(r)).join('\n')+'\n');
 fs.writeFileSync(path.join(project,sid,'subagents','agent-b2.jsonl'),JSON.stringify({type:'user',isSidechain:true,message:{content:task}})+'\n');
 const session=sessionTexts({sessionId:sid,configDirectory:config});
 assert.deepEqual(session.texts,[first,defining,followUp],'the user\'s prompts in order: not the compact summary, not the subagent task');
 // A headless `claude -p` session records its prompt with rowSource local (Claude Code 2.1.337): it is the user's request.
 const headless='89abcdef-headless';fs.writeFileSync(path.join(project,`${headless}.jsonl`),JSON.stringify({type:'user',rowSource:'local',promptSource:'sdk',message:{content:defining}})+'\n');
 assert.deepEqual(sessionTexts({sessionId:headless,configDirectory:config}).texts,[defining],'a headless prompt is kept (not taken for a local command row)');
 const summary='文字列も足せるようにする。';
 for(const [why,file] of [['a summary and the short follow-up (review counterexample 1)',`${summary}\n${followUp}`],['a summary and the short first prompt',`${first}\n${summary}`],
  ['the subagent task the parent wrote (review counterexample 2)',task],['the compact summary',compact]]){
  const check=originalCheck(file,session);
  assert.equal(check.ok,false,why);assert.deepEqual(check.missing,['足し算の関数で、文字列の数も数として足せるようにする。','空文字列はエラーにする。','既存のtestは変えない。'],why);
 }
 assert.equal(originalCheck(`${defining}\n${followUp}`,session).ok,true,'the defining request in full (the longest) passes');
 assert.equal(originalCheck(defining,session).ok,true,'the follow-ups are not required');
 // The reverse: after /clear or in a new session the record holds only a continuation; the right original from before stops,
 // and the stop names the way that does not loosen the check (--issue).
 const f=setup(t);f.review(INITIAL);fs.writeFileSync(f.requestFile,defining);
 const fresh={texts:['続きをお願いします。前のsessionの作業をそのまま進めてください。']};
 const stopped=await f.run(['--request-file',f.requestFile],{sessionTexts:()=>fresh});
 assert.equal(stopped.exitCode,2);assert.equal(f.launches().length,0);
 assert.match(stopped.stdout,/最も長い利用者の依頼.*を全文では含まない.*この作業の要求でない（複数の作業をした長いsession・\/clearの後・新しいsession・サブエージェントからの呼出し）なら、その依頼をfileに足さず、--request-fileに代えて--issue <N>/);
 const byIssue=await f.run(['--issue','42'],{sessionTexts:()=>fresh,ghIssue:()=>({title:'足し算',url:'https://example.test/42',body:defining})});
 assert.equal(byIssue.exitCode,0,byIssue.stdout);assert.equal(f.launches().length,1);assert(f.launches()[0].input.includes(defining));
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
 const cli=spawnSync(process.execPath,[CLI,'review-run',f.repo,'--base','main'],{encoding:'utf8'});
 assert.equal(cli.status,1);assert.match(cli.stderr,/元要求の原文が要る/);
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
 assert.equal([...source.matchAll(/review-run \$\{/g)].length,2,'a printed review-run command is made only in reviewRunCommands, and printed only through cmd(kind)');
 // The sites that print a command, counted in the source: cmd('…') 5 times (retryLine's retry, the line without a verdict,
 // dispute, next, authorization) and retryLine(cmd) 4 times (the stops before the run directory, before the launch, after
 // status.json was started, a failed launch). Each site has a route below; a new site fails here until it gets one.
 assert.equal([...source.matchAll(/\bcmd\('/g)].length,5,'the cmd(kind) sites');
 assert.equal([...source.matchAll(/\bretryLine\(cmd\)/g)].length,4,'the retryLine sites');
 const SITES=['next','dispute','authorization','noVerdict','stopped','beforeLaunch','afterStart','failed'];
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
   f.review(INITIAL);await f.run(['--request-file',f.requestFile]);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
   const r=await f.run(['--restart','--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'no-such-claude')})});assert.equal(r.exitCode,2,r.stdout);
   const line=lineWith(r.stdout,printed);assert(commandWords(line).includes('--restart'),line);
   await assert.rejects(f.run([]),/元要求の原文が要る/,'without --restart the next call does not re-check the chain the parent left');
   assert.equal(f.launches().length,1);return line;}},
  {kind:'retry',site:'stopped',route:'--restart stopped by a failing test before its run directory (L1, the same kind)',launch:'initial',async make(f){
   f.review(INITIAL);await f.run(['--request-file',f.requestFile]);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.failTests(true);
   const r=await f.run(['--restart','--request-file',f.requestFile]);assert.equal(r.exitCode,2,r.stdout);f.failTests(false);
   const line=lineWith(r.stdout,printed);assert(commandWords(line).includes('--restart'),line);return line;}},
  {kind:'retry',site:'beforeLaunch',route:'host-session stops before the launch',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runHostSession:()=>{throw Error('stopped before the launch (test)');}});assert.equal(r.exitCode,1,r.stdout);return lineWith(r.stdout,printed);}},
  {kind:'retry',site:'afterStart',route:'host-session stops after status.json was started',launch:'initial',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile],{runHostSession:()=>{throw Object.assign(Error('disk full (test)'),{hostSessionOutputDir:path.join(f.root,'started')});}});assert.equal(r.exitCode,2,r.stdout);return lineWith(r.stdout,printed);}},
 ];
 for(const row of rows){
  const f=setup(t,row.fixture);fs.writeFileSync(f.requestFile,'原文');
  const line=await row.make(f),before=f.launches().length,words=commandWords(line);
  assert.equal(words[0],f.repo,line);
  const r=await runReviewRun(words,f.deps);
  assert.equal(r.exitCode,0,`${row.kind} (${row.route}): ${line}\n${r.stdout}`);
  assert.equal(f.launches().length,before+1,`${row.kind} (${row.route}) launches a review`);
  assert.equal(reviewRuns(reviewStateDir(f.repo)).at(-1).status.review.kind,row.launch,`${row.kind} (${row.route})`);
 }
 assert.deepEqual(new Set(rows.map(r=>r.kind)),kinds,'every kind of command the source prints has its routes in this table');
 assert.deepEqual(new Set(rows.map(r=>r.site)),new Set(SITES),'every site that prints a command has a route in this table');
});
