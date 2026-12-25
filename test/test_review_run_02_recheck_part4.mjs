// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {riskCheck} from '../src/risk-check.mjs';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256} from '../src/review-evidence.mjs';
import {groupSpawnSync} from '../src/test-process-group.mjs';
import {openChain,runReviewRun,reviewRuns,runVerification} from '../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,stdoutFindings,NO_GH,reviewStatusLists,commandWords,RESOLVED_ALL,stateOf,splitSetup} from './helpers/review-run-fixtures.mjs';
import {runVerificationWith} from './helpers/review-run-recheck-fixtures.mjs';
// #2421 (PR #2409: a commit stopped five times on a test command cut at its 30-minute limit, with no failed test, and the
// stop read as a failure): a time-out names the file still running and the elapsed time first, and only a test that
// failed before the cut is named as failed (node:test also prints the interrupted file under "failing tests").
test('#2421: a test command cut at its time limit is reported as a time-out with the running file, not as a failed test',async t=>{
 const f=setup(t,{testCommand:true});
 const head=git(f.repo,'rev-parse','HEAD');
 const cut=(log)=>(command,args,options=args)=>{fs.writeSync(options.stdio[1],log);return {error:Object.assign(Error('spawnSync node ETIMEDOUT'),{code:'ETIMEDOUT'}),status:null,signal:'SIGTERM'};};
 const interrupted=['✔ fast a (1.3ms)','✔ fast s (0.9ms)','','Interrupted while running:','','⚠ test/test_slow.mjs (test/test_slow.mjs:1:1)','✖ test/test_slow.mjs (1800000.1ms)','ℹ tests 3','ℹ pass 2','ℹ fail 0','ℹ cancelled 1','','✖ failing tests:','','test at test/test_slow.mjs:1:1','✖ test/test_slow.mjs (1800000.1ms)',''].join('\n');
 const v=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(interrupted)});
 assert.equal(v.ok,false);
 assert.match(v.message,/が時間切れで打ち切られた（上限30分0秒、経過\d+分\d+秒）。時間切れだったfile: test\/test_slow\.mjs。打ち切りの前に失敗した試験: なし。/,v.message);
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
 assert.match(both.message,/時間切れだったfile: test\/test_slow\.mjs。打ち切りの前に失敗した試験: ✖ broken s \(0\.9ms\)。/,both.message);
 // A shell that is stopped before its node:test runner can report leaves no such section: the last test that ended is shown.
 const other=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut('✔ fast a (1.6ms)\n✔ fast s (1.7ms)\n')});
 assert.match(other.message,/時間切れだったfile: （runnerが示さない。最後に終わった試験: ✔ fast s \(1\.7ms\)）。打ち切りの前に失敗した試験: なし。/,other.message);
 // CodeRabbit on #2423: a file name with brackets keeps them (only the trailing "(<file>:<line>:<col>)" is dropped), a long
 // name is matched whole before a line is shortened, every interrupted file is matched (only the shown list is cut to 5,
 // so a failure after five interrupted lines is still named), and a declared command is narrowed in its declaration.
 const section=names=>['✔ fast a (1.3ms)','','Interrupted while running:','',...names.map(n=>`⚠ ${n} (${n}:1:1)`),...names.map(n=>`✖ ${n} (1800000.1ms)`),'✖ real failure (2ms)',''].join('\n');
 const bracket=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(section(['route(auth).test.mjs']))});
 assert.match(bracket.message,/時間切れだったfile: route\(auth\)\.test\.mjs。打ち切りの前に失敗した試験: ✖ real failure \(2ms\)。/,bracket.message);
 const longName=`${'a'.repeat(139)}.test.mjs`;
 const long=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(section([longName]))});
 assert.match(long.message,/打ち切りの前に失敗した試験: ✖ real failure \(2ms\)。/,long.message);
 const six=['t1','t2','t3','t4','t5','t6'].map(n=>`test/${n}.test.mjs`);
 const many=runVerification({worktree:f.repo,base:'main',head,o:{},run:cut(section(six))});
 assert.match(many.message,/時間切れだったfile: test\/t1\.test\.mjs \/ (?:test\/t\d\.test\.mjs \/ ){3}test\/t5\.test\.mjs ほか1件。打ち切りの前に失敗した試験: ✖ real failure \(2ms\)。/,many.message);
 assert.match(many.message,/\.agent-skill-chain\/light-path\.jsonのtestCommandを見直して（宣言があると--test-commandは使われない）同じ命令を実行する/,many.message);
 const plain=setup(t);
 const given=runVerification({worktree:plain.repo,base:'main',head:git(plain.repo,'rev-parse','HEAD'),o:{testCommand:'npm test'},run:cut(section(six))});
 assert.match(given.message??JSON.stringify(given),/--test-commandで対象を絞って同じ命令を実行する/,given.message);
 // --pre-commit stops the chain with the same time-out, before the commit.
 const {preCommitStep}=await import('../src/review-run.mjs');
 fs.writeFileSync(path.join(f.repo,'lib','calc.mjs'),'export const add=(a,b)=>Number(a)+Number(b);\n');
 const step=await preCommitStep({worktree:f.repo,base:'main',o:{},recheck:false,bound:null,last:null,run:cut(interrupted),cmd:()=>'review-run',warn:()=>[]});
 assert.equal(step.stop,true);const stopLine=step.lines.at(-1);
 assert.match(stopLine,/が時間切れで打ち切られた（上限30分0秒、経過\d+分\d+秒）。時間切れだったfile: test\/test_slow\.mjs。打ち切りの前に失敗した試験: なし。commitしていない。Reviewerを起動していない。/,stopLine);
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
 // on Linux and macOS.
 // #2446: the cut is read only after quick.test.mjs has finished. stuck.test.mjs writes the marker its environment names
 // as it starts (with --test-concurrency=1 the runner starts it only after quick.test.mjs ended); a run cut before that
 // (a loaded machine that had not got so far; #2421 review 002 L2) is run again with a longer time-out and its own
 // marker. A run that has not got so far even at the last time-out is stopped at the bound, apart from a failure of the
 // report under test, in the words test_delegation_check.mjs uses for its own longer time-outs (#2427). stuck.test.mjs
 // waits far past every time-out.
 const real=tempDir('asc-review-run-cut-');t.after(()=>fs.rmSync(real,{recursive:true,force:true}));
 fs.writeFileSync(path.join(real,'quick.test.mjs'),"import {test} from 'node:test';test('quick',()=>{});\n");
 fs.writeFileSync(path.join(real,'stuck.test.mjs'),"import {test} from 'node:test';import fs from 'node:fs';test('stuck',()=>{fs.writeFileSync(process.env.ASC_STUCK_MARKER,'');return new Promise(r=>setTimeout(r,180000));});\n");
 // NODE_TEST_CONTEXT is dropped: with it the inner runner reports to this test runner instead of to its log.
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k!=='NODE_TEST_CONTEXT'));
 const g=setup(t),cuts=[15000,45000,120000];
 // Node 22.13 (the engines floor) prints no such section off a TTY (its default reporter is TAP; CodeRabbit on #2423), so
 // below 24 the explicit fallback is accepted. Either way the time-out is told apart and the finished quick.test.mjs is
 // never named as the file that ran out of time. Windows has no process group here (spawnSync, as before).
 const strict=Number(process.versions.node.split('.')[0])>=24&&process.platform!=='win32';
 const running=strict?'stuck\\.test\\.mjs':'(?:stuck\\.test\\.mjs|（runnerが示さない。最後に終わった試験: (?:✔ quick|ok 1 - quick)[^）]*）)';
 const runner=`${JSON.stringify(process.execPath)} --test --test-concurrency=1 quick.test.mjs stuck.test.mjs`;
 let stopped,marker,started=false;
 for(const [i,cut] of cuts.entries()){
  marker=path.join(real,`stuck-started-${i}`);
  // CodeRabbit on #2454: the marker is read as soon as the cut returns, before the log is read.
  const short=(command,args,options)=>{
   const o={...(Array.isArray(args)?options:args),cwd:real,env:{...env,ASC_STUCK_MARKER:marker},timeout:cut};
   const r=Array.isArray(args)?groupSpawnSync(command,args,o):groupSpawnSync(command,o);started=fs.existsSync(marker);return r;
  };
  // A compound command: the shell does not run the runner as itself, so only the group's SIGTERM reaches the runner.
  stopped=runVerification({worktree:g.repo,base:'main',head:git(g.repo,'rev-parse','HEAD'),o:{testCommand:`cd . && ${runner}`},run:short});
  if(started)break;
 }
 assert.ok(started,`stuck.test.mjs did not start within the longest time-out of ${cuts.at(-1)} ms, so quick.test.mjs had not finished (a loaded machine, not the result under test)\n${stopped.message??JSON.stringify(stopped)}`);
 assert.match(stopped.message??JSON.stringify(stopped),new RegExp(`が時間切れで打ち切られた（上限30分0秒、経過[0-2]分\\d+秒）。時間切れだったfile: ${running}。打ち切りの前に失敗した試験: なし。`),stopped.message);
 // Any other error is still a failed test.
 const failed=runVerification({worktree:f.repo,base:'main',head,o:{},run:()=>({status:1})});
 assert.match(failed.message,/が失敗した（exit 1）/,failed.message);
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
