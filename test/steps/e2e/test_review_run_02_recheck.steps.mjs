// Moved 1:1 from test/test_review_run_02_recheck.mjs by scripts/bdd-codemod.mjs; the feature is test/features/e2e/test_review_run_02_recheck.feature.
const __origUrl=new URL('../../test_review_run_02_recheck.mjs',import.meta.url).href;
// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {shellArg} from '../../../src/guidance-section.mjs';
import {fileURLToPath} from 'node:url';
import {runHostSession} from '../../../src/host-session.mjs';
import {riskCheck} from '../../../src/risk-check.mjs';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256} from '../../../src/review-evidence.mjs';
import {groupSpawnSync} from '../../../src/test-process-group.mjs';
import {spawnSync} from 'node:child_process';
import {reviewBase} from '../../../src/session-request.mjs';
import {openChain,runReviewRun,reviewRunArgs,reviewStateDir,reviewRuns,sessionRequest,originalCheck,recordOrigin,testEvidence,noopTest,testCommandStop,maskedFailure,issueReference,chainStatusFiles,runVerification,cutPlace,UNSURE_HEADING,LIGHT_FILE} from '../../../src/review-run.mjs';
import {nextCommand} from '../../../src/worktree-execution.mjs';
import {toolDecision} from '../../../src/edit-context.mjs';
import {git,setup,INITIAL,CLEAN,stdoutFindings,NO_GH,reviewStatusLists,shellWords,chainOf,runChain,commandWords,OTHER,START,ADDED,recorded,RESOLVED_ALL,stateOf,statusFile,splitSetup,hostReview,mergeCheckEvidence as sharedMergeEvidence} from '../../helpers/review-run-fixtures.mjs';


Then(...nodeTest('every command the output prints, on every route, runs as printed: the table covers each kind the source prints (#2179 review M2, L1)',undefined,async t=>{
 const source=fs.readFileSync(fileURLToPath(new URL('../src/review-run.mjs',__origUrl)),'utf8');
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
 // #2502: the restart of a chain whose first reviewed HEAD the base took in is built by headInBaseRestart (not a cmd
 // site): the fast-forward test of test/steps/integration/test_review_run_2489.steps.mjs runs the command it prints, as printed. One more restart
 // site: the clean base merges with nothing open name --restart for a merge-check refusal of that kind (the clean merge
 // test of test/steps/integration/test_review_run_2489.steps.mjs checks it).
 // #2609: one more next, the stop of a re-check whose recorded command the guard stops, which names the --test-command the
 // re-check takes in its place (test_review_run_2609.mjs runs it as printed, the placeholder filled in).
 // #2661: two fewer, the stop for authorization rules is gone (authorization, and the chain with --authorization-read:
 // authorized). The rules are printed and the call goes on.
 // #2778: one more, quick at the last line (the fix of the small-code tier, committed without its re-check).
 assert.equal([...source.matchAll(/\bcmd\('/g)].length,30,'the cmd(kind) sites');
 // #2179 (CodeRabbit on #2313): one more retryLine, a HEAD that moved after the verification (headMoved below).
 // #2179 (CodeRabbit 3rd on #2313): one more retryLine, a file made after the test, before the launch (dirtyAtLaunch).
 // Invalid question counts and a failed launch now share the final failure retryLine site. The single/split
 // question retry tests and the failed-launch rows below each execute their printed command.
 // M11: the retry snapshot's HEAD/branch race is covered by the restarted invalid-review test above.
 assert.equal([...source.matchAll(/\bretryLine\(cmd\)/g)].length,7,'the retryLine sites');
 const SITES=['next','dispute','uncommitted','noVerdict','stopped','beforeLaunch','afterStart','failed','issueUnreadFile','issueUnreadAlone','pointedFile','issueOther','noRequest','headMoved','dirtyAtLaunch'];
 const GH={ghIssue:(cwd,n)=>({title:`Issue ${n}`,url:'u',body:'Issueの本文'})},FILE="'<原文の絶対path>'";
 const POINTED={session:()=>({sessionId:'s',entries:[{text:'#42を実装して',at:2000,uuid:'u1'}]}),origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42})};
 const RESOLVED='## ASC findings\n- M1 add ignores strings: resolved\n- L1 naming: resolved\nASC-REVIEW high=0 medium=0 low=0\n',NO_VERDICT='Checked the change. The verdict line is missing.\n';
 const lineWith=(out,re)=>{const l=out.split('\n').filter(x=>re.test(x)).at(-1);assert(l,`${re} in\n${out}`);return l;};
 const printed=/: node \S+ review-run /;
 const rows=[
  // #2179 (x2179i): fix, dispute, commit and authorized are chains: the edit stays uncommitted and the chain commits it.
  // #2778: the fixture's one-file change is small-code by default; the fix rows pin it to normal (smallCode:false).
  {kind:'fix',site:'next',route:'a first review with a Medium open (the last line)',launch:'remediation',fixture:{light:{smallCode:false}},async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED);return r.stdout.split('\n').at(-1);}},
  // #2778: the small-code tier (the default fixture): the fix is the test and the commit, no re-check is launched.
  {kind:'quick',site:'next',route:'a small-code first review with a Medium open (the last line)',launch:null,async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);assert.match(r.stdout,/段はsmall-code/);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');return r.stdout.split('\n').at(-1);}},
  {kind:'dispute',site:'dispute',route:'a first review with a Medium open (the dispute line)',launch:'remediation',async make(f){f.review(INITIAL);const r=await f.run(['--request-file',f.requestFile]);fs.mkdirSync(path.join(f.repo,'test'),{recursive:true});fs.writeFileSync(path.join(f.repo,'test/calc.test.mjs'),'// basis\n');f.review(RESOLVED);return lineWith(r.stdout,/成立しない/);}},
  {kind:'commit',site:'uncommitted',route:'uncommitted changes (the chain of this call)',launch:'initial',async make(f){f.review(INITIAL);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');const r=await f.run(['--request-file',f.requestFile]);assert.equal(r.exitCode,2,r.stdout);const l=lineWith(r.stdout,/uncommitted changes/);assert.equal(f.launches().length,0);return l.slice(0,l.indexOf('。',l.indexOf(': node ')));}},
  {kind:'fix',site:'next',route:'the same HEAD again (the last result once more)',launch:'remediation',fixture:{light:{smallCode:false}},async make(f){f.review(INITIAL);await f.run(['--request-file',f.requestFile]);const r=await f.run([]);assert.match(r.stdout,/前回レビュー済み/);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED);return r.stdout.split('\n').at(-1);}},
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
 const CHAINS=new Set(['fix','dispute','commit','quick']);
 for(const row of rows){
  const f=setup(t,row.fixture);fs.writeFileSync(f.requestFile,'原文');
  const line=await row.make(f),before=f.launches().length,head=git(f.repo,'rev-parse','HEAD');
  let r;
  if(CHAINS.has(row.kind)){
   const first=shellWords(chainOf(line)[0]);assert.equal(first[first.indexOf('review-run')+1],f.repo,line);assert(!chainOf(line).some(p=>p.startsWith('cd ')),line);
   r=await runChain(line,{...f.deps,...row.deps});
   assert.deepEqual(r.ran,['review-run --pre-commit','git add','git commit',...(row.launch?['review-run']:[])],`${row.kind}: the test, the Host's commit${row.launch?', the review':''}`);
   assert.equal(git(f.repo,'rev-parse','HEAD~1'),head,`${row.kind}: one commit, made by the chain's git commit`);
  }else{
   const words=commandWords(line);assert.equal(words[0],f.repo,line);
   r=await runReviewRun(words,{...f.deps,...row.deps});
  }
  assert.equal(r.exitCode,0,`${row.kind} (${row.route}): ${line}\n${r.stdout}`);
  if(!row.launch){assert.equal(f.launches().length,before,`${row.kind} (${row.route}) launches no review`);continue;}
  assert.equal(f.launches().length,before+1,`${row.kind} (${row.route}) launches a review`);
  assert.equal(reviewRuns(reviewStateDir(f.repo)).at(-1).status.review.kind,row.launch,`${row.kind} (${row.route})`);
 }
 // restart, unbased and host are run as printed by the tests of the findings they answer (A-H2, A-H3, A-H5 below).
 // next (the plain review-run) is run as printed by the test of a chain that began unverified (A-H4 below).
 assert.deepEqual(new Set([...rows.map(r=>r.kind),'restart','unbased','host','next']),kinds,'every kind of command the source prints has its routes in this table');
 assert.deepEqual(new Set(rows.map(r=>r.site)),new Set(SITES),'every site that prints a command has a route in this table');
},{mayskip:false}));

Then(...nodeTest('H3: a --test-command the guards deny is not run, also when it is the stored command of a chain',undefined,async t=>{
 assert.match(testCommandStop('gh pr merge 12 --merge','/w'),/guardが拒否する命令/);
 assert.equal(testCommandStop('node --test','/w'),null,'an ordinary test command passes');
 // a judgement that fails stops the test command: ASC starts it itself, so no Host decides it (#2829: check.failed)
 assert.match(testCommandStop('x','/w',()=>{throw Error('boom');}),/guardの判定に失敗した/);
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const marker=path.join(f.root,'ran');
 for(const command of [`gh pr merge 12 --merge && touch ${marker}`]){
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
},{mayskip:false}));

Then(...nodeTest('H4: --no-test is refused where the project has tests, a command that verifies nothing is not a pass, and an unrun verification is said to the end',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('H5: --restart is refused while the chain has a High or Medium open, whatever the environment says; a clean chain restarts, never as light',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('H6: a chain is bound to its request: another Issue or another file is not re-checked against the old one, also at the same HEAD',undefined,async t=>{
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
 const same=await f.run(['--issue','42'],gh);assert.equal(same.exitCode,0,same.stdout);assert.equal(f.launches().length,2);assert.match(same.stdout,/（再確認1）$/m);
 // A file chain: the same content continues, a changed file stops.
 const g=setup(t);g.review(INITIAL);fs.writeFileSync(g.requestFile,'原文');
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);
 g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 fs.writeFileSync(g.requestFile,'原文を書き換えた');
 const changed=await g.run(['--request-file',g.requestFile]);assert.equal(changed.exitCode,2);assert.equal(g.launches().length,1);
 fs.writeFileSync(g.requestFile,'原文');g.review(RESOLVED_ALL);
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);assert.equal(g.launches().length,2);
},{mayskip:false}));

Then(...nodeTest('H6: a request taken from the session binds its start; what the user says after the first review goes to the re-check as an addition',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('H9: the same HEAD is not shown as reviewed when the record is gone or changed',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('#2340 H12: a clean same-HEAD result cannot replay with a reverse Git review scope',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n',testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);const head=git(f.repo,'rev-parse','HEAD');
 f.commit('src/api/route.mjs','export const route=2;\n');const descendant=git(f.repo,'rev-parse','HEAD');git(f.repo,'reset','--hard',head);
 const file=statusFile(f,'001'),original=fs.readFileSync(file,'utf8'),status=JSON.parse(original);status.diff.mergeBase=descendant;fs.writeFileSync(file,JSON.stringify(status)+'\n');
 const replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert(!replay.stdout.includes('ASC-REVIEW'));assert.equal(f.launches().length,1);
 fs.writeFileSync(file,original);assert.equal((await f.run([])).exitCode,0,'restoring actual ancestor scope permits replay');
},{mayskip:false}));

Then(...nodeTest('M1 (#2661): --authorization-read does nothing, and a chain the former flag marked re-checks with the rules in one line',undefined,async t=>{
 const fixture={file:'lib/edit.mjs',text:'export const canEdit=(user,doc)=>doc.ownerId===user.id;\n'};
 // The flag on the first call: the same as without it (launched at once, the rules in full, the same request).
 const runs=[];
 for(const extra of [[],['--authorization-read']]){
  const f=setup(t,fixture);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
  const r=await f.run(['--request-file',f.requestFile,...extra]);
  assert.equal(r.exitCode,0,r.stdout);assert.equal(f.launches().length,1);assert.match(r.stdout,/This change touches authorization/);
  const section=/## ASC authorization review[\s\S]*?\n## /.exec(f.launches()[0].input)?.[0];assert(section,'the request has the section');
  runs.push({lines:r.stdout.split('\n').filter(l=>/authorization|認可/.test(l)&&!l.includes(f.root)).join('\n'),section});
 }
 assert.equal(runs[1].lines,runs[0].lines,'the rules printed are the same with the flag');
 assert.equal(runs[1].section,runs[0].section,'the authorization section of the request is the same with the flag');
 // A chain whose first run has the former mark (authorization-read, written by the released version) and not the new
 // one: its re-check goes on and prints the rules in one line (the chain was shown them).
 const g=setup(t,fixture);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL.replaceAll('lib/calc.mjs','lib/edit.mjs'));
 assert.equal((await g.run(['--request-file',g.requestFile])).exitCode,0);
 const first=path.join(reviewStateDir(g.repo),'001');
 fs.renameSync(path.join(first,'authorization-shown'),path.join(first,'authorization-read'));
 g.commit('lib/edit.mjs','export const canEdit=(user,doc)=>Boolean(user?.id)&&doc?.ownerId===user.id;\n','fix');
 g.review(RESOLVED_ALL);
 const recheck=await g.run(['--authorization-read']);
 assert.equal(recheck.exitCode,0,recheck.stdout);assert.equal(g.launches().length,2,'the re-check is launched');
 assert.doesNotMatch(recheck.stdout,/This change touches authorization/);assert.match(recheck.stdout,/このレビューの鎖の前の呼出しでReviewerへの依頼に入れ、全文も示した/);
 assert.match(g.launches()[1].input,/## ASC authorization review/,'the re-check request still carries the rules');
},{mayskip:false}));

Then(...nodeTest('M2: a declaration the fix removed from HEAD still runs from the base; a light re-check runs the test once',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('a stop before the launch removes the empty run and repeats the command',undefined,async t=>{
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');
 const other=await g.run(['--request-file',g.requestFile],{runHostSession:async()=>{throw Error('claude is not installed');}});
 assert.equal(other.exitCode,1);assert.equal(reviewRuns(reviewStateDir(g.repo)).length,0);assert.match(other.stdout,/同じ引数（--restartを含む）でこの命令を実行する/);
},{mayskip:false}));

// ---- #2179: the pre-review of the integrated branch (astra A, B, C). Each test is a counterexample of a finding. ----
const runVerificationWith=(args,run,platform=process.platform)=>runVerification({...args,run,platform});

Then(...nodeTest('A-H2, B-M1, A-M9: a record that is there and cannot be trusted is neither "no review" nor a pass; the printed way on runs',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('independent review M1: a broken newer record does not let --restart drop the Medium an older usable review left open',undefined,async t=>{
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
},{mayskip:false}));

// Split review part-03 M1: --restart stops on a record that cannot be trusted, as openChain does, whatever way it broke;
// the mark of a --restart that did not complete clears nothing; with no broken record and nothing open it restarts.
Then(...nodeTest('split review part-03 M1: --restart refuses a chain with a broken record (not JSON, hash, EACCES) and after a failed --restart; a clean chain restarts',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('A-M3: the chain for merge-check holds every valid generation past the re-check limit and rejects a cycle',undefined,t=>{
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
},{mayskip:false}));

Then(...nodeTest('A-H3: the base is the one worktree-create recorded; a --base that starts later is refused, the same start in other words passes',undefined,async t=>{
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
},{mayskip:false}));

/** A worktree made from another change's branch (`feature`, a registration): `app` from it, then `feature` merged into
 * main with a merge commit, main moved on, and `app` took main in (the merge base with main is past the one with `feature`). */
const latestDiff=f=>{const runs=fs.readdirSync(stateOf(f)).filter(n=>/^\d+$/.test(n)&&fs.existsSync(path.join(stateOf(f),n,'review','status.json'))).sort();return JSON.parse(fs.readFileSync(path.join(stateOf(f),runs.at(-1),'review','status.json'),'utf8')).diff;};
/** merge-check's verdict on the review evidence of the newest review, with GitHub answering the PR to main whose merge
 * base with the reviewed HEAD is `start` (as GitHub's compare gives it); the other reads fail (not judged here). */
const mergeCheckEvidence=(f,start)=>sharedMergeEvidence(f,{start});
const mergedOriginRepo=f=>{
 const g=(...a)=>git(f.repo,...a);
 g('remote','add','origin','https://github.com/o/r.git');g('checkout','-qb','app');f.commit('src/api/route.mjs','export const route=2;\n','application');
 g('update-ref','refs/remotes/origin/main','main');g('update-ref','refs/remotes/origin/feature','feature');
 recordOrigin(f.repo,{base:'origin/feature',issue:1,sessionId:'0123abcd-session',now:1});
 return {g,merge:()=>{
  g('checkout','-q','main');g('merge','-q','--no-ff','-m','merge feature','feature');f.commit('docs/other.md','# other\n','another change');
  g('update-ref','refs/remotes/origin/main','main');g('checkout','-q','app');g('merge','-q','--no-ff','-m','take main in','origin/main');
  const start=g('merge-base','origin/main','HEAD');assert.notEqual(start,g('merge-base','origin/feature','HEAD'),'the two starts differ');
  return start;
 }};
};
Then(...nodeTest('a worktree made from a branch since merged into the default base reviews from the PR merge base, as merge-check takes it; a later --base stays refused',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const {g,merge}=mergedOriginRepo(f);
 const git1=a=>{const r=spawnSync('git',['-C',f.repo,...a],{encoding:'utf8'});return r.status===0?r.stdout.trim():null;};
 assert.equal(reviewBase('origin/feature','origin/main',git1),'origin/feature','not merged yet: the recorded base');
 const start=merge();
 assert.equal(reviewBase('origin/feature','origin/main',git1),'origin/main','merged: the default base');
 assert.equal(reviewBase('main','origin/main',git1),'origin/main','the local default branch behind origin/main: origin/main');
 g('checkout','-q','main');f.commit('docs/local.md','# local\n','a local commit on main');g('checkout','-q','app');
 assert.equal(reviewBase('main','origin/main',git1),'main','a local main with commits origin/main lacks: kept');
 g('update-ref','refs/heads/main','origin/main');
 assert.equal(reviewBase('origin/gone','origin/main',git1),'origin/main','a recorded branch that is gone (deleted after its merge): the default base');
 assert.equal(reviewBase('origin/feature','origin/none',git1),'origin/feature','no default base: the recorded one');
 const run=args=>runReviewRun([f.repo,...args,'--request-file',f.requestFile,'--test-command',f.given],f.deps);
 // Narrowing stays refused: a commit of the PR (the application commit, also as a branch) as the base.
 g('branch','side','HEAD~1');
 for(const base of ['HEAD~1','side']){
  const narrow=await run(['--base',base]);
  assert.equal(narrow.exitCode,2,narrow.stdout);assert.equal(f.launches().length,0,base);
  assert.match(narrow.stdout,new RegExp(`--base ${base} は、この作業場所のbase（origin/main。作った時のbase origin/feature はそこへmerge済み）より後から始まる範囲で`));
  assert(!fs.existsSync(path.join(stateOf(f),LIGHT_FILE)),'no light record for the part');
 }
 // The first review without --base starts at the merge base of main and HEAD: merge-check's start (GitHub's merge base).
 const whole=await run([]);
 assert.equal(whole.exitCode,0,whole.stdout);assert.equal(f.launches().length,1);
 assert.match(whole.stdout,/PRのbaseがorigin\/mainでなくorigin\/featureのままなら、--base origin\/featureを付けて実行する/);
 const diff=latestDiff(f);assert.equal(diff.base,'origin/main');assert.equal(diff.mergeBase,start);
 {const evidence=mergeCheckEvidence(f,start);assert.equal(evidence?.status,'pass',JSON.stringify(evidence));}
 // A new first review with a later --base is refused too; --base origin/main (the same start) passes.
 const later=await run(['--restart','--base','HEAD~1']);
 assert.equal(later.exitCode,2,later.stdout);assert.equal(f.launches().length,1);
 // A broader --base is taken, but its review does not start at the PR's merge base: merge-check refuses it (the review
 // the recorded base gave before this rule).
 const older=await run(['--restart','--base','origin/feature']);
 assert.equal(older.exitCode,0,older.stdout);assert.equal(f.launches().length,2);
 {const evidence=mergeCheckEvidence(f,start);assert.equal(evidence?.status,'fail');assert.match(evidence.detail,new RegExp(`not at the merge base ${start}`));}
 const same=await run(['--restart','--base','origin/main']);
 assert.equal(same.exitCode,0,same.stdout);assert.equal(f.launches().length,3);
 {const evidence=mergeCheckEvidence(f,start);assert.equal(evidence?.status,'pass',JSON.stringify(evidence));}
 // The recorded branch deleted after its merge: still the default base, and a later --base still refused.
 g('update-ref','-d','refs/remotes/origin/feature');
 const goneWhole=await run(['--restart']);
 assert.equal(goneWhole.exitCode,0,goneWhole.stdout);assert.equal(f.launches().length,4);assert.equal(latestDiff(f).base,'origin/main');
 assert.doesNotMatch(goneWhole.stdout,/--base origin\/featureを付けて/,'no hint naming a branch that is gone');
 const gone=await run(['--restart','--base','HEAD~1']);
 assert.equal(gone.exitCode,2,gone.stdout);assert.equal(f.launches().length,4);assert.match(gone.stdout,/この作業場所のbase（origin\/main。作った時のbase origin\/feature はそこへmerge済み）より後から/);
 // Neither the recorded branch nor the default base can be read: the start of the work is unknown, so no --base is taken.
 g('update-ref','-d','refs/remotes/origin/main');
 const unknown=await run(['--restart','--base','HEAD~1']);
 assert.equal(unknown.exitCode,2,unknown.stdout);assert.equal(f.launches().length,4);assert.match(unknown.stdout,/この作業場所を作った時のbase（origin\/feature）より後から始まる範囲で/);
},{mayskip:false}));
Then(...nodeTest('a chain begun at the recorded base before that branch merged: the output names the restart, and --restart reviews from the PR merge base',undefined,async t=>{
 const f=setup(t,{file:'src/api/route.mjs',text:'export const route=1;\n'});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const {g,merge}=mergedOriginRepo(f);
 const run=args=>runReviewRun([f.repo,...args,'--request-file',f.requestFile,'--test-command',f.given],f.deps);
 const before=await run([]);assert.equal(before.exitCode,0,before.stdout);
 assert.equal(latestDiff(f).base,'origin/feature','not merged yet: the recorded base');
 const start=merge();
 // The first review's HEAD has the same merge base with main as with feature: merge-check takes this chain, no restart named.
 const plain=await run([]);
 assert.doesNotMatch(plain.stdout,/この鎖の初回は作った時のbase/);
 // A first review taken at the recorded base after main came in (the case of the Issue): its start is not main's.
 const late=await run(['--restart','--base','origin/feature']);assert.equal(late.exitCode,0,late.stdout);
 {const evidence=mergeCheckEvidence(f,start);assert.equal(evidence?.status,'fail');}
 f.commit('src/api/route.mjs','export const route=3;\n','after the late first review');
 for(const extra of [[],['--base','origin/feature']]){
  const named=await run([...extra,'--pre-commit']);
  assert.match(named.stdout,/この鎖の初回は作った時のbase（origin\/feature）から始まっている。そのbaseはorigin\/mainへmerge済みで、PRのbaseがorigin\/mainなら、merge-checkはこの鎖を受け付けない/,extra.join(' '));
  assert.equal(extra.length>0,/--baseを外して（または--base origin\/mainにして）--restart/.test(named.stdout),'an explicit --base is named to drop');
 }
 const restarted=await run(['--restart']);
 assert.equal(restarted.exitCode,0,restarted.stdout);
 const diff=latestDiff(f);assert.equal(diff.base,'origin/main');assert.equal(diff.mergeBase,start);
 {const evidence=mergeCheckEvidence(f,start);assert.equal(evidence?.status,'pass',JSON.stringify(evidence));}
 // The recorded branch stays a merge target the PR may have: a commit on it is refused before the test, as on main.
 g('checkout','-q','feature');fs.writeFileSync(path.join(f.repo,'late.md'),'# late\n');
 const onRecorded=await run(['--pre-commit']);
 assert.equal(onRecorded.exitCode,2,onRecorded.stdout);assert.match(onRecorded.stdout,/このworktreeのbranch（feature）は既定のbranchかマージ先（base origin\/feature）なので、commitしない/);
},{mayskip:false}));

Then(...nodeTest('A-H4, B-M2: a --test-command whose failure cannot reach its exit status is not run; one that shows no test is not a pass; tracked tests refuse --no-test',undefined,async t=>{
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
},{mayskip:false}));

// #2421 (PR #2409: a commit stopped five times on a test command cut at its 30-minute limit, with no failed test, and the
// stop read as a failure): a time-out names the file still running and the elapsed time first, and only a test that
// failed before the cut is named as failed (node:test also prints the interrupted file under "failing tests").
Then(...nodeTest('#2421: a test command cut at its time limit is reported as a time-out with the running file, not as a failed test',undefined,async t=>{
 const f=setup(t,{testCommand:true});
 const head=git(f.repo,'rev-parse','HEAD');
 // bytes: the log's size at the cut, as groupSpawnSync returns it (cutOutputBytes; #2759), or null for a runner that does not tell it.
 const cut=(log,bytes=null)=>(command,args,options=args)=>{fs.writeSync(options.stdio[1],log);return {error:Object.assign(Error('spawnSync node ETIMEDOUT'),{code:'ETIMEDOUT'}),status:null,signal:'SIGTERM',...(bytes!==null&&{cutOutputBytes:bytes})};};
 const interrupted=['✔ fast a (1.3ms)','✔ fast s (0.9ms)','','Interrupted while running:','','⚠ test/test_slow.mjs (test/test_slow.mjs:1:1)','✖ test/test_slow.mjs (1800000.1ms)','ℹ tests 3','ℹ pass 2','ℹ fail 0','ℹ cancelled 1','','✖ failing tests:','','test at test/test_slow.mjs:1:1','✖ test/test_slow.mjs (1800000.1ms)',''].join('\n');
 const v=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(interrupted)});
 assert.equal(v.ok,false);
 assert.match(v.message,/が時間切れで打ち切られた（上限30分0秒、経過\d+分\d+秒）。時間切れだったfile: test\/test_slow\.mjs。失敗した試験（打ち切りの後に出たものを含む）: なし。/,v.message);
 assert.doesNotMatch(v.message,/が失敗した/,v.message);
 // CodeRabbit on #2444: processes of the test that could not be stopped are reported: after a cut, in its message; after
 // an exit within the limit, as a failure, never as a passed test.
 const left=runVerification({worktree:f.repo,base:'main',head,o:{},run:(command,args,options=args)=>({...cut(interrupted)(command,args,options),groupLeft:true})});
 assert.match(left.message,/打ち切りの後も試験のprocessが残っている（停止を確認できない。同じ命令の前に止める）。Reviewerを起動していない。/,left.message);
 assert.doesNotMatch(v.message,/打ち切りの後も/,v.message);
 const stuck=runVerification({worktree:f.repo,base:'main',head,o:{},run:(command,args,options=args)=>{fs.writeSync(options.stdio[1],'✔ fast a (1.3ms)\nℹ tests 1\nℹ pass 1\n');return {status:0,signal:null,groupLeft:true,error:Object.assign(Error('試験のprocess group（123）がSIGKILLの5秒後にも残っている（停止を確認できない）'),{code:'ASC_TEST_GROUP_LEFT'})};}});
 assert.equal(stuck.ok,false);assert.match(stuck.message,/が失敗した（試験のprocess group（123）がSIGKILLの5秒後にも残っている（停止を確認できない））/,stuck.message);
 // A test that failed before the cut is still named as failed; a runner with no such section names no file.
 const both=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(interrupted.replace('✔ fast s (0.9ms)','✖ broken s (0.9ms)'))});
 assert.match(both.message,/時間切れだったfile: test\/test_slow\.mjs。失敗した試験（打ち切りの後に出たものを含む）: ✖ broken s \(0\.9ms\)。/,both.message);
 // A shell that is stopped before its node:test runner can report leaves no such section: the last test that ended is shown.
 const other=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut('✔ fast a (1.6ms)\n✔ fast s (1.7ms)\n')});
 assert.match(other.message,/時間切れだったfile: （runnerが示さない。最後に終わった試験: ✔ fast s \(1\.7ms\)）。失敗した試験（打ち切りの後に出たものを含む）: なし。/,other.message);
 // #2759: TAP (node:test's reporter off a TTY below Node 24) has no such section. When the group's SIGTERM ends a file's
 // process before the runner itself stops, the runner reports that file as `not ok` with the signal in its block (this
 // block is Node 22.13's own output, the file's process stopped first): the file the time-out cut, and no failed test.
 // Every other form stays a failed test and is not named as cut: an exit code of its own; cancelledByParent (node:test
 // says the same when a file's event loop empties with a promise pending, cut or not); a `not ok` without its block or
 // with one the log ends in (the runner writes the line and the block apart); the signal in a nested test's block or in
 // an error text.
 const tap=(n,name,block)=>[`# Subtest: ${name}`,`not ok ${n} - ${name}`,...(block?['  ---','  duration_ms: 292.998968',`  location: '/tmp/x/${name}:1:1'`,...block,'  ...']:[])];
 // The log up to the cut: the cut comes after quick.test.mjs's result (the size of this part is the size at the cut).
 const before=['TAP version 13','# Subtest: quick','ok 1 - quick','  ---','  duration_ms: 1.449922','  ...',''].join('\n'),bytes=s=>Buffer.byteLength(s,'utf8');
 const tapLog=(...entries)=>before+[...entries.flat(),''].join('\n');
 const signalled=["  failureType: 'testCodeFailure'",'  exitCode: ~',"  signal: 'SIGTERM'","  error: 'test failed'","  code: 'ERR_TEST_FAILURE'"];
 const cancelled=["  failureType: 'cancelledByParent'","  error: 'Promise resolution is still pending but the event loop has already resolved'","  code: 'ERR_TEST_FAILURE'"];
 const exited=["  failureType: 'testCodeFailure'",'  exitCode: 1','  signal: ~',"  error: 'test failed'","  code: 'ERR_TEST_FAILURE'"];
 const report=(log,at=bytes(before))=>runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(log,at)}).message;
 const tapCut=report(tapLog(tap(2,'stuck.test.mjs',signalled)));
 assert.match(tapCut,/が時間切れで打ち切られた（上限30分0秒、経過\d+分\d+秒）。時間切れだったfile: stuck\.test\.mjs。失敗した試験（打ち切りの後に出たものを含む）: なし。/,tapCut);
 for(const [why,log] of [['an exit code',tapLog(tap(2,'broken.test.mjs',exited))],['cancelledByParent',tapLog(tap(2,'broken.test.mjs',cancelled))],
  ['no block',tapLog(tap(2,'broken.test.mjs',null))],['a block the log ends in',tapLog(tap(2,'broken.test.mjs',signalled)).replace(/ {2}\.\.\.\n$/,'')],
  ['an error text',tapLog(tap(2,'broken.test.mjs',["  error: |-","    signal: 'SIGTERM'",...exited.slice(0,3)]))]]){
  const m=report(log);
  assert.match(m,/時間切れだったfile: （runnerが示さない。最後に終わった試験: not ok 2 - broken\.test\.mjs）。失敗した試験（打ち切りの後に出たものを含む）: not ok 2 - broken\.test\.mjs。/,`${why}\n${m}`);
 }
 // A block not closed before the next file's line is not closed by that file's "  ...".
 const unclosed=report(tapLog(tap(2,'broken.test.mjs',signalled).slice(0,-1),tap(3,'later.test.mjs',exited)));
 assert.match(unclosed,/時間切れだったfile: （runnerが示さない。最後に終わった試験: not ok 3 - later\.test\.mjs）。失敗した試験（打ち切りの後に出たものを含む）: not ok 2 - broken\.test\.mjs \/ not ok 3 - later\.test\.mjs。/,unclosed);
 const nested=report(tapLog(['# Subtest: outer','    # Subtest: stuck','    not ok 1 - stuck','      ---',"      signal: 'SIGTERM'",'      ...','not ok 2 - outer','  ---',...exited,'  ...']));
 assert.match(nested,/時間切れだったfile: （runnerが示さない。最後に終わった試験: not ok 2 - outer）。失敗した試験（打ち切りの後に出たものを含む）: not ok 1 - stuck \/ not ok 2 - outer。/,nested);
 // The cut is read by position: the same line twice, once cut and once failed by itself, is still named as failed; a
 // name TAP escaped (# and \) is shown as it is.
 const twice=report(tapLog(tap(2,'same.test.mjs',exited),tap(2,'same.test.mjs',signalled),tap(3,'a\\#b\\\\c.test.mjs',signalled)));
 assert.match(twice,/時間切れだったfile: same\.test\.mjs \/ a#b\\c\.test\.mjs。失敗した試験（打ち切りの後に出たものを含む）: not ok 2 - same\.test\.mjs。/,twice);
 // CodeRabbit on #2767: the same block written before the cut (a file that ended on SIGTERM from its own test or another
 // process, before the group got it) is a failed test; without the size at the cut (Windows, or a runner given to
 // review-run) no block is read as cut; a spec failure of the same name earlier in the log stays failed (the TAP names
 // are shown, not matched against the failed lines).
 const early=tapLog(tap(2,'a.test.mjs',signalled)),late=tap(3,'b.test.mjs',signalled);
 const selfKilled=report(tapLog(tap(2,'a.test.mjs',signalled),late),bytes(early));
 assert.match(selfKilled,/時間切れだったfile: b\.test\.mjs。失敗した試験（打ち切りの後に出たものを含む）: not ok 2 - a\.test\.mjs。/,selfKilled);
 // CodeRabbit on #2767: the size at the cut is a place in the bytes the log was read from, whatever they hold: bytes that
 // are not UTF-8 (each read as U+FFFD, three bytes as text: 300 of them, more than the block before the cut) and a U+FFFD the log really holds, before the cut, leave the
 // block after it read as cut; a block before it stays failed.
 for(const head of [Buffer.alloc(300,0xff),Buffer.from('\uFFFD\n','utf8')]){
  const log=Buffer.concat([head,Buffer.from(before),Buffer.from(tapLog(tap(2,'early.test.mjs',signalled)).slice(before.length)),Buffer.from([tap(3,'stuck.test.mjs',signalled),''].flat().join('\n'))]);
  const m=report(log,head.length+bytes(tapLog(tap(2,'early.test.mjs',signalled))));
  assert.match(m,/時間切れだったfile: stuck\.test\.mjs。失敗した試験（打ち切りの後に出たものを含む）: not ok 2 - early\.test\.mjs。/,`${head.toString('hex')}\n${m}`);
 }
 // A character cut in two at that size counts as after it; a U+FFFD the bytes hold there is a whole character.
 assert.equal(cutPlace(Buffer.from('aé\n','utf8'),2),1);assert.equal(cutPlace(Buffer.from('a\uFFFDb','utf8'),4),2);
 assert.equal(cutPlace(Buffer.from([0x61,0xff,0x62]),2),2);assert.equal(cutPlace(Buffer.from('a'),undefined),null);
 const unknown=report(tapLog(tap(2,'stuck.test.mjs',signalled)),null);
 assert.match(unknown,/時間切れだったfile: （runnerが示さない。最後に終わった試験: not ok 2 - stuck\.test\.mjs）。失敗した試験（打ち切りの後に出たものを含む）: not ok 2 - stuck\.test\.mjs。/,unknown);
 const spec='✖ same.test.mjs (2ms)\n',sameName=report(spec+tapLog(tap(2,'same.test.mjs',signalled)),bytes(spec+before));
 assert.match(sameName,/時間切れだったfile: same\.test\.mjs。失敗した試験（打ち切りの後に出たものを含む）: ✖ same\.test\.mjs \(2ms\)。/,sameName);
 // CodeRabbit on #2423: a file name with brackets keeps them (only the trailing "(<file>:<line>:<col>)" is dropped), a long
 // name is matched whole before a line is shortened, every interrupted file is matched (only the shown list is cut to 5,
 // so a failure after five interrupted lines is still named), and a declared command is narrowed by a --test-command (#2866).
 const section=names=>['✔ fast a (1.3ms)','','Interrupted while running:','',...names.map(n=>`⚠ ${n} (${n}:1:1)`),...names.map(n=>`✖ ${n} (1800000.1ms)`),'✖ real failure (2ms)',''].join('\n');
 const bracket=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(section(['route(auth).test.mjs']))});
 assert.match(bracket.message,/時間切れだったfile: route\(auth\)\.test\.mjs。失敗した試験（打ち切りの後に出たものを含む）: ✖ real failure \(2ms\)。/,bracket.message);
 const longName=`${'a'.repeat(139)}.test.mjs`;
 const long=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(section([longName]))});
 assert.match(long.message,/失敗した試験（打ち切りの後に出たものを含む）: ✖ real failure \(2ms\)。/,long.message);
 const six=['t1','t2','t3','t4','t5','t6'].map(n=>`test/${n}.test.mjs`);
 const many=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(section(six))});
 assert.match(many.message,/時間切れだったfile: test\/t1\.test\.mjs \/ (?:test\/t\d\.test\.mjs \/ ){3}test\/t5\.test\.mjs ほか1件。失敗した試験（打ち切りの後に出たものを含む）: ✖ real failure \(2ms\)。/,many.message);
 assert.match(many.message,/変更の届く試験だけを流す命令を--test-commandに渡して同じ命令を実行する（testCommandの代わりにその命令で検証し/,many.message);
 const plain=setup(t);
 const given=runVerification({worktree:plain.repo,base:'main',head:git(plain.repo,'rev-parse','HEAD'),o:{testCommand:'npm test'},run:cut(section(six))});
 assert.match(given.message??JSON.stringify(given),/時間のかかる試験fileを速くして同じ命令を実行する。この命令は鎖の命令になり、testCommandの宣言も必須のCIも無いprojectではlocal-checkがmergeの前にこの命令を流すので、全体の試験を含む命令にする/,given.message);
 // --pre-commit stops the chain with the same time-out, before the commit.
 const {preCommitStep}=await import('../../../src/review-run.mjs');
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const step=await preCommitStep({worktree:f.repo,base:'main',o:{},recheck:false,bound:null,last:null,run:cut(interrupted),cmd:()=>'review-run',warn:()=>[]});
 assert.equal(step.stop,true);const stopLine=step.lines.at(-1);
 assert.match(stopLine,/が時間切れで打ち切られた（上限30分0秒、経過\d+分\d+秒）。時間切れだったfile: test\/test_slow\.mjs。失敗した試験（打ち切りの後に出たものを含む）: なし。commitしていない。Reviewerを起動していない。/,stopLine);
 assert.doesNotMatch(stopLine,/が失敗した/,stopLine);
 // CodeRabbit on #2423: a convention test (the base's testConventionCommand) cut at the limit is narrowed in that
 // declaration; testCommand and --test-command do not change it.
 const c=setup(t,{testCommand:true,conventions:true});
 fs.mkdirSync(path.join(c.repo,'test'),{recursive:true});fs.writeFileSync(path.join(c.repo,'test','new.test.mjs'),'export const n=1;\n');
 const conv=await preCommitStep({worktree:c.repo,base:'main',o:{},recheck:false,bound:null,last:null,run:cut(section(six)),cmd:()=>'review-run',warn:()=>[]});
 assert.equal(conv.stop,true);const convLine=conv.lines.at(-1);
 assert.match(convLine,/baseの\.agent-skill-chain\/light-path\.jsonのtestConventionCommandを見直して（規約の試験はtestCommandと--test-commandでは変わらない）同じ命令を実行する/,convLine);
 assert.doesNotMatch(convLine,/light-path\.jsonのtestCommandを見直して/,convLine);
 // r0-Q1, #2430: a real node:test run stopped at the limit (here after seconds and not 30 minutes) prints the section read
 // above, so the file still running is named from the runner's own output and not from a written log. The command runs
 // as the leader of its own process group and the whole group gets SIGTERM, so the runner gets it through a shell too,
 // on Linux and macOS. The cut is review-run's own (groupSpawnSync's limit), not a signal this test sends: that the
 // group's SIGTERM reaches the runner through the shell is what this part shows.
 // #2759: the result is decided by what the processes did, not by when the cut came. stuck.test.mjs (run only after
 // quick.test.mjs ended, --test-concurrency=1) waits until the runner's log shows quick.test.mjs's result, then writes the
 // marker of its start; when the cut's SIGTERM reaches it, it writes a second marker and ends only after the runner has
 // ended (its parent changed). So the runner always handles the SIGTERM before stuck.test.mjs's process ends (when that
 // process ended first, Node 22 printed `not ok 2 - stuck.test.mjs`, once in CI: run 52534975062; the cases above fix
 // that form), and the log the report reads is the same on every run. The time-outs only bound a run that has not got so
 // far (a loaded machine; #2421 review 002 L2, #2446): it is run again with a longer one and markers of its own, and one
 // that has not got so far at the last is stopped at the bound, in the words test/steps/e2e/test_delegation_check.steps.mjs
 // uses for its own longer time-outs (#2427).
 const real=tempDir('asc-review-run-cut-');t.after(()=>fs.rmSync(real,{recursive:true,force:true}));
 fs.writeFileSync(path.join(real,'quick.test.mjs'),"import {test} from 'node:test';test('quick',()=>{});\n");
 fs.writeFileSync(path.join(real,'stuck.test.mjs'),["import {test} from 'node:test';import fs from 'node:fs';","test('stuck',async()=>{",
  " while(!/^(?:ok 1 - quick|✔ quick)/m.test(fs.readFileSync(process.env.ASC_RUNNER_LOG,'utf8')))await new Promise(r=>setTimeout(r,20));",
  " const parent=process.ppid;",
  " process.on('SIGTERM',()=>{fs.writeFileSync(process.env.ASC_STUCK_CUT,'');setInterval(()=>{if(process.ppid!==parent)process.exit(0);},20);});",
  " fs.writeFileSync(process.env.ASC_STUCK_MARKER,'');return new Promise(r=>setTimeout(r,180000));","});",""].join('\n'));
 // NODE_TEST_CONTEXT is dropped: with it the inner runner reports to this test runner instead of to its log.
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='NODE_TEST_CONTEXT'));
 const g=setup(t),cuts=[5000,30000,120000];
 // Node 22.13 (the engines floor) prints no such section off a TTY (its default reporter is TAP; CodeRabbit on #2423), so
 // below 24 the explicit fallback is accepted. Either way the time-out is told apart and the finished quick.test.mjs is
 // never named as the file that ran out of time. Windows has no process group here (spawnSync, as before).
 const strict=Number(process.versions.node.split('.')[0])>=24&&process.platform!=='win32';
 const running=strict?'stuck\\.test\\.mjs':'(?:stuck\\.test\\.mjs|（runnerが示さない。最後に終わった試験: (?:✔ quick|ok 1 - quick)[^）]*）)';
 const runner=`${JSON.stringify(process.execPath)} --test --test-concurrency=1 quick.test.mjs stuck.test.mjs`;
 let stopped,started=false,reached=false,result=null;
 for(const [i,cut] of cuts.entries()){
  const marker=path.join(real,`stuck-started-${i}`),cutMarker=path.join(real,`stuck-cut-${i}`),log=path.join(real,`runner-${i}.log`);
  // The runner writes to a log stuck.test.mjs can read; the log is then passed on to review-run's own, which it reads.
  // CodeRabbit on #2454: the markers are read as soon as the cut returns, before the log is read.
  const short=(command,args,options)=>{
   const given=Array.isArray(args)?options:args,fd=fs.openSync(log,'w');
   const o={...given,stdio:['ignore',fd,fd],cwd:real,env:{...env,ASC_STUCK_MARKER:marker,ASC_STUCK_CUT:cutMarker,ASC_RUNNER_LOG:log},timeout:cut};
   let r;try{r=Array.isArray(args)?groupSpawnSync(command,args,o):groupSpawnSync(command,o);}finally{fs.closeSync(fd);}
   started=fs.existsSync(marker);reached=fs.existsSync(cutMarker);result=r;fs.writeSync(given.stdio[1],fs.readFileSync(log));return r;
  };
  // A compound command: the shell does not run the runner as itself, so only the group's SIGTERM reaches the runner.
  stopped=runVerification({worktree:g.repo,base:'main',head:git(g.repo,'rev-parse','HEAD'),o:{testCommand:`cd . && ${runner}`},run:short});
  if(reached||(process.platform==='win32'&&started))break;
 }
 // CodeRabbit on #2767: on Windows spawnSync's time-out ends the child without its SIGTERM handler, so the second marker is
 // never written there; the run is decided on the start, as before.
 if(process.platform==='win32')reached=started;
 assert.ok(reached,`the cut did not reach a started stuck.test.mjs within the longest time-out of ${cuts.at(-1)} ms (started: ${started}; a loaded machine, not the result under test)\n${stopped.message??JSON.stringify(stopped)}`);
 assert.match(stopped.message??JSON.stringify(stopped),new RegExp(`が時間切れで打ち切られた（上限30分0秒、経過[0-2]分\\d+秒）。時間切れだったfile: ${running}。失敗した試験（打ち切りの後に出たものを含む）: なし。`),stopped.message);
 // CodeRabbit on #2767: stuck.test.mjs stays until the runner ends; groupSpawnSync returns only once the group is empty
 // (or reports what is left), so its process is seen ended.
 assert.doesNotMatch(stopped.message??'',/打ち切りの後も試験のprocessが残っている/,stopped.message);
 // CodeRabbit on #2767: that holds only for the helper's own result (its pid, the time-out it reports, nothing left), off
 // Windows; there spawnSync runs the command directly and this is not shown.
 if(process.platform!=='win32'){assert.ok(Number.isSafeInteger(result?.pid),JSON.stringify(result));assert.equal(result.error?.code,'ETIMEDOUT',JSON.stringify(result));assert.equal(result.groupLeft,undefined,JSON.stringify(result));}
 // Any other error is still a failed test.
 const failed=runVerification({worktree:f.repo,base:'main',head,o:{},run:()=>({status:1})});
 assert.match(failed.message,/が失敗した（exit 1）/,failed.message);
},{mayskip:false}));

Then(...nodeTest('A-M8: a declared command that cannot start is told apart from a failing test',undefined,async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');
 const normal=(w,b)=>({...riskCheck(w,b),path:'normal',authorization:undefined,testLog:undefined,reasons:['x']});
 const missing=await f.run(['--request-file',f.requestFile],{riskCheck:normal,runVerification:args=>runVerificationWith(args,()=>({error:Object.assign(Error('spawnSync npm ENOENT'),{code:'ENOENT'}),status:null}))});
 assert.equal(missing.exitCode,2);assert.match(missing.stdout,/を起動できない（spawnSync npm ENOENT）。testの失敗ではない。/);
 // On Windows the declared words are started through the shell when they do not start without it (npm is npm.cmd).
 const calls=[];
 const win=await f.run(['--request-file',f.requestFile],{riskCheck:normal,runVerification:args=>runVerificationWith(args,(command,a,options)=>{calls.push([command,a,options]);return calls.length===1?{error:Object.assign(Error('ENOENT'),{code:'ENOENT'}),status:null}:{status:1};},'win32')});
 assert.equal(calls.length,2);assert.equal(calls[1][1].shell,true,'the second start is through the shell');assert.match(win.stdout,/が失敗した（exit 1）/);
},{mayskip:false}));

Then(...nodeTest('A-H5, C-H2: outside Claude Code the Reviewer is not started without the user\'s choice; the next command of worktree-create is the Host\'s own route',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('A-H6, B-H4, A-M1, C-M1: the request is told from the record of the session that made the worktree; nothing of another work is taken, nothing of this one dropped',undefined,()=>{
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
},{mayskip:false}));

Then(...nodeTest('B-H4, C-M1, A-H6: a resumed session gets the request from the origin session\'s record; a file with another matter is a mismatch; later prompts reach the re-check also after a file',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('C-H3: a start that only points at an Issue gets the Issue\'s body, or stops when it cannot be read; a start with its own text is not touched',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('A-M7: a flag the call already has is printed once in the command to run next',undefined,async()=>{
 // #2661: the stop that added --authorization-read is gone; the same helper adds --host claude and --restart.
 const {reviewRunCommands}=await import('../../../src/review-run.mjs');
 for(const [flag,kind,extra] of [['--host','host',['claude']],['--restart','restart',[]]]){
  const printed=reviewRunCommands({cli:'/pkg/bin/asc-v05.mjs',worktree:'/w',args:['/w','--base','main',flag,...extra]})(kind);
  assert.equal(printed.split(' ').filter(w=>w===flag).length,1,printed);
 }
},{mayskip:false}));

// ---- #2179 (CodeRabbit on PR #2313, 16956f325): each test is the counterexample of one finding on src/review-run.mjs ----
const RECHECK_OPEN='## ASC findings\n- M1 add ignores strings: unresolved (lib/calc.mjs:1, NaN for "x")\n- L1 naming: resolved\nASC-REVIEW high=0 medium=1 low=0\n';
/** A --test-command that exits 0 and prints no count line (its runs counted), failing while `<root>/fail` exists. */
function quietTest(f){
 const counter=path.join(f.root,'quiet-runs'),script=path.join(f.root,'quiet-test.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';fs.appendFileSync(${JSON.stringify(counter)},'x');process.exit(fs.existsSync(${JSON.stringify(path.join(f.root,'fail'))})?1:0);\n`);
 return {command:`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`,runs:()=>fs.existsSync(counter)?fs.readFileSync(counter,'utf8').length:0};
}

Then(...nodeTest('CodeRabbit 2: a --request-file that holds the start alone gets the user\'s later prompts in a section of their own; the re-check does not lose them',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 3: a start that only points at an Issue is judged as such also after earlier prompts and with --issue',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 4: a --test-command whose output shows no count is kept for the chain and runs again before the re-check',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 5: with a High or Medium open the last line is still the open findings and the command, after the verification note',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,'--no-test','文書だけのproject']);
 assert.equal(first.exitCode,0,first.stdout);assert.match(first.stdout,/検証は未実行（--no-test）。このレビュー/);
 assert.match(first.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。完了ではない。次の1つ: /);
 const again=await f.run([]);
 assert.match(again.stdout,/検証は未実行（--no-test）。このレビュー/);assert.match(again.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。完了ではない。/);
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 const quiet=await g.run(['--request-file',g.requestFile,'--test-command',quietTest(g).command]);
 assert.match(quiet.stdout,/testが走った証拠（件数の行）が出力に無い。このレビュー/);assert.match(quiet.stdout.split('\n').at(-1),/^ASC review-run: 未解決: M1。/);
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 6: a prompt the user added after the first review goes to the re-checks once, and is counted once',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 7, 10: a declared test that could not start is not reported as a failing test',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 8: the file for a start that only points at an unreadable Issue holds the start and the Issue body; the printed way passes the check',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 9: outside Claude Code the printed risk-check names the base worktree-create recorded',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 recordOrigin(f.repo,{base:'main',issue:1,sessionId:'0123abcd-session',now:1});
 const deps={...f.deps};delete deps.host;
 const other=await runReviewRun([f.repo,'--request-file',f.requestFile,'--test-command',f.given],{...deps,env:{}});
 assert.equal(other.exitCode,2,other.stdout);assert.match(other.stdout,/ risk-check (?:'(?:[^']|'\\'')*'|\S+) --base main$/m);
 const given=await runReviewRun([f.repo,'--base','develop','--request-file',f.requestFile],{...deps,env:{}});
 assert.match(given.stdout,/ risk-check (?:'(?:[^']|'\\'')*'|\S+) --base develop$/m,'an explicit --base first');
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 11: a HEAD that moved after the verification is not reviewed; the printed command runs',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const moving={runVerification:args=>{const v=runVerification(args);f.commit('lib/late.mjs','export const late=1;\n','late commit');return v;}};
 const moved=await f.run(['--request-file',f.requestFile],moving);
 assert.equal(moved.exitCode,2,moved.stdout);assert.equal(f.launches().length,0);
 assert.match(moved.stdout,/HEADが変わった/);assert.equal(reviewRuns(stateOf(f)).length,0,'no run directory is left');
 const line=moved.stdout.split('\n').filter(l=>/: node \S+ review-run /.test(l)).at(-1);
 const again=await runReviewRun(commandWords(line),f.deps);
 assert.equal(again.exitCode,0,again.stdout);assert.equal(f.launches().length,1);
},{mayskip:false}));

// ---- #2179 (CodeRabbit 2nd on PR #2313, 79e33eda1): each test is the counterexample of one finding on src/review-run.mjs ----
Then(...nodeTest('CodeRabbit 2nd (review-run:875): a stop that asks for the Issue body beside a given --request-file names that file once',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 2nd (review-run:834): a first review that took no prompt from the record does not mark them read; the re-check gets them',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 2nd (review-run:777): the completion and the summary of the same HEAD say what that run verified',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 2nd (review-run:434): a re-check runs the declared test once, in host-session\'s gate (review-run runs none, risk-check runs none)',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 2nd (review-run:975): host-session starts only at the HEAD review-run verified',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 // A commit lands after review-run compared HEAD and before host-session reads it.
 const late=await f.run(['--request-file',f.requestFile],{runHostSession:options=>{f.commit('lib/late.mjs','export const late=1;\n','late commit');return f.deps.runHostSession(options);}});
 assert.notEqual(late.exitCode,0,late.stdout);assert.equal(f.launches().length,0,'nothing launched');
 assert.match(late.stdout,/--expect-head/);assert.equal(reviewRuns(stateOf(f)).length,0,'no run directory is left');
},{mayskip:false}));

// ---- #2179 (CodeRabbit 3rd on PR #2313, 970122229): each test is the counterexample of one finding on src/review-run.mjs ----
const POINTED_ONLY={session:()=>({sessionId:'s',entries:[{text:'#42を実装して',at:2000,uuid:'u1'}]}),origin:()=>({schema:'asc-review-origin/v1',sessionId:'s',createdAt:2500,base:'main',issue:42})};
Then(...nodeTest('CodeRabbit 3rd (review-run:893): an Issue body the parent writes under its heading is taken whatever its length',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 3rd (review-run:908): --issue of another number than the start points at stops; the same number reads once',undefined,async t=>{
 const f=setup(t);f.review(CLEAN);let asked=[];
 const gh={ghIssue:(cwd,n)=>{asked.push(String(n));return {title:`Issue ${n}`,url:'u',body:`Issue ${n} の本文。受入条件を満たすこと。`};}};
 const other=await f.run(['--issue','43'],{...POINTED_ONLY,...gh});
 assert.equal(other.exitCode,2,other.stdout);assert.equal(f.launches().length,0);assert.deepEqual(asked,[]);
 assert.match(other.stdout,/不一致：作業開始の発話はIssue #42 を指すが、--issueは #43/);
 const same=await f.run(['--issue','42'],{...POINTED_ONLY,...gh});
 assert.equal(same.exitCode,0,same.stdout);assert.deepEqual(asked,['42']);
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 3rd (review-run:980): a declared test host-session could not confirm is this run\'s verification, at the end and shown again',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const unconfirmed={runHostSession:options=>{options.onRecheckTest?.({ran:false,unconfirmed:'起動できない（test）'});return f.deps.runHostSession(options);}};
 const r=await f.run([],unconfirmed);
 assert.equal(r.exitCode,0,r.stdout);assert.match(r.stdout,/host-sessionが確かめられなかった.*「検証未確認」/);
 const again=await f.run([]);assert.match(again.stdout,/host-sessionが確かめられなかった/,'the same HEAD again keeps the note');
},{mayskip:false}));

// #2606 (L1 of the review): the time of the gate's test is kept beside the time of this run's own test, not over it.
Then(...nodeTest('#2606: the record of a re-check keeps its own test time and the gate\'s apart',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');f.review(RESOLVED_ALL);
 const gateTiming={testMs:7,slotWaitMs:3,slots:2,activeAtStart:1};
 const gated={runHostSession:options=>{options.onRecheckTest?.({ran:true,timing:gateTiming});return f.deps.runHostSession(options);}};
 const r=await f.run([],gated);
 assert.equal(r.exitCode,0,r.stdout);
 const kept=JSON.parse(fs.readFileSync(path.join(reviewRuns(stateOf(f)).at(-1).dir,'verification.json'),'utf8'));
 assert.deepEqual(kept.recheckTiming,gateTiming);
 assert.ok(Number.isInteger(kept.timing?.testMs),`this run's own test time stays: ${JSON.stringify(kept)}`);
 assert.notDeepEqual(kept.timing,gateTiming);
},{mayskip:false}));

// ---- #2179 (astra・Fable on 970122229): M1, the way round the chain, and the tree at the launch ----
/** A chain of review-run whose second re-check still has a Medium. */
async function chainAfterTwoRechecks(f){
 fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);await f.run(['--request-file',f.requestFile]);
 for(let n=1;n<=2;n++){f.commit('lib/calc.mjs',`export const add=(a,b)=>a+b+${n}-${n};\n`,`fix ${n}`);f.review(INITIAL);const r=await f.run([]);assert.equal(r.exitCode,0,r.stdout);}
 assert.equal(reviewRuns(stateOf(f)).at(-1).status.review.round,2);
}
Then(...nodeTest('M1: after two re-checks a fix commit gets re-check 3 (#2865: no limit), and the stops of --restart with a Medium open and of a lost request name no route that is refused',undefined,async t=>{
 const f=setup(t);await chainAfterTwoRechecks(f);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 3');
 const third=await f.run([]);assert.equal(third.exitCode,0,third.stdout);
 assert.equal(reviewRuns(stateOf(f)).at(-1).status.review.round,3);
 assert.doesNotMatch(third.stdout,/再確認はもう起動できない|上限の後/);
 // --restart with the Medium open is refused: it names the re-check, not a new first review started by itself.
 const launches=f.launches().length,restart=await f.run(['--restart','--request-file',f.requestFile]);
 assert.equal(restart.exitCode,2,restart.stdout);assert.equal(f.launches().length,launches,restart.stdout);
 assert.match(restart.stdout,/--restartを受け付けない/);assert.match(restart.stdout,/--restartなしで再確認する: /);
 assert.doesNotMatch(restart.stdout,/自分で起動/);
 // The lost request of a chain with a Medium open: put it back, or the decision maker; not --restart (refused).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);await g.run(['--request-file',g.requestFile]);
 fs.rmSync(path.join(stateOf(g),'001','request.md'));g.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix');
 const lost=await g.run([]);assert.equal(lost.exitCode,2,lost.stdout);
 assert.match(lost.stdout,/依頼fileを元に戻して同じ命令を実行する/);assert.doesNotMatch(lost.stdout,/--restart(（[^）]*）)?と元要求/);
 assert.match((await g.run(['--restart','--request-file',g.requestFile])).stdout,/--restartを受け付けない/,'the refusal the text avoids');
},{mayskip:false}));

Then(...nodeTest('the way round the chain: a new first review in a worktree whose record has a Medium open takes it over, and merge-check takes only that or the chain',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
 const f=setup(t);await chainAfterTwoRechecks(f);f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n','fix 3');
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
},{mayskip:false}));

// CodeRabbit 4th on 4098d42f9 (host-session:1189): only the parts of the split review being made leave their run out.
Then(...nodeTest('CodeRabbit 4th (host-session:1189): a new first review beside a single review of a run carries its Medium; launch and merge-check agree',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));
Then(...nodeTest('given a diff over the limit, when review-run runs, then host-session splits it in the run and review-run reads it as one review (no --diff-path route)',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340 M7: split judgment refuses changes to the retained index or plan during one read',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('given a split review whose part no longer matches its record, or whose part did not complete, then the run is broken or failed, never a pass',undefined,async t=>{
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
},{mayskip:false}));

// Same kind: a record that cannot be trusted, newer than the review in force, and a result that cannot be read.
Then(...nodeTest('CodeRabbit 4th (same kind): a broken record newer than the review in force, and an unreadable result.txt, stop openChain instead of reading "nothing open"',undefined,async t=>{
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
},{mayskip:false}));
