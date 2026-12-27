// Moved 1:1 from test/test_review_run_03_chain_replay.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_03_chain_replay.feature.
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_03_chain.mjs, cut so that each file finishes within 5 minutes.
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {shellArg} from '../../../src/guidance-section.mjs';
import {riskCheck,changesTests} from '../../../src/risk-check.mjs';
import {loadReviewStatus,sha256} from '../../../src/review-evidence.mjs';
import {openChain,reviewStateDir,runVerification,LIGHT_FILE} from '../../../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,runChain,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,hostReview,chainFor} from '../../helpers/review-run-fixtures.mjs';

// #2340 review M1: a first review taken on a detached HEAD records no branch (status.branch=null) and carries nothing, so
// only the PR's head branch (merge-check's prBranch, from headRefName) reads what a review of that branch left open.
Then(...nodeTest('#2340: a renamed branch keeps the open findings of its former name',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'branch','-m','renamed');
 assert.equal(openChain(f.repo)?.medium,1);
 f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'new-name'))).status,'completed');
 assert.equal(openChain(f.repo),null);
},{mayskip:false}));
Then(...nodeTest('#2301 M2: review-run continues and replays a Git-verified renamed branch, never an ambiguous reused name',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);const first=loadReviewStatus([statusFile(f,'001')])[0];
 git(f.repo,'branch','-m','renamed');const replayOpen=await f.run([]);assert.equal(replayOpen.exitCode,0,replayOpen.stdout);assert.match(replayOpen.stdout,/前回レビュー済み/);assert.equal(f.launches().length,1);
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b);\n');f.review(RESOLVED_ALL);const fixed=await f.run([]);assert.equal(fixed.exitCode,0,fixed.stdout);assert.equal(f.launches().length,2);
 const last=loadReviewStatus([statusFile(f,'002')])[0].status;assert.equal(last.review.kind,'remediation');assert.equal(openChain(f.repo),null);assert.equal(last.branch,'renamed');assert.equal(last.review.previous[0].statusSha256,first.statusSha256);
 git(f.repo,'branch','-m','renamed-again');const replay=await f.run([]);assert.equal(replay.exitCode,0,replay.stdout);assert.match(replay.stdout,/前回レビュー済み/);assert.equal(f.launches().length,2);
 git(f.repo,'switch','-qc','unrelated');const other=await f.run([]);assert.equal(other.exitCode,2,other.stdout);assert.doesNotMatch(other.stdout,/前回レビュー済み/);assert.equal(f.launches().length,2);git(f.repo,'switch','-q','renamed-again');
 git(f.repo,'branch','feature');const reused=await f.run([]);assert.equal(reused.exitCode,2,reused.stdout);assert.match(reused.stdout,/previously renamed branch name has been reused/);assert.match(reused.stdout,/existing now: feature, renamed-again/);assert.match(reused.stdout,/feature at [0-9a-f]{40} \(upstream: /);assert.doesNotMatch(reused.stdout,/branch-move/);assert.equal(f.launches().length,2);
},{mayskip:false}));
Then(...nodeTest('#2340: a finding published during verification stops an unapproved fresh review',undefined,async t=>{
 const {recordReview}=await import('../../../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const result=await f.run(['--request-file',f.requestFile],{runVerification:args=>{
  const verified=runVerification(args);
  recordReview({commonDir:path.dirname(reviewStateDir(f.repo)),branch:'feature',review:{dir:'/concurrent',targetHead:git(f.repo,'rev-parse','HEAD'),files:['/concurrent/status.json'],statusSha256:['a'.repeat(64)],high:0,medium:1,results:[INITIAL]}});
  return verified;
 }});
 assert.equal(result.exitCode,2,result.stdout);assert.equal(f.launches().length,0);
 assert.equal(openChain(f.repo)?.medium,1);
},{mayskip:false}));
Then(...nodeTest('host-session retains an open finding without a verified scope if a predecessor branch alias changes during publication',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs'),{ledgerBranchDir}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340 M2: completion and same-HEAD replay both refuse submission when another review records open findings',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const result=await f.run(['--request-file',f.requestFile],{runHostSession:async options=>{
  const clean=await f.deps.runHostSession(options);assert.equal(clean.status,'completed');
  f.review(INITIAL);const concurrent=await hostReview(f,f.repo,path.join(f.root,'concurrent'));assert.equal(concurrent.status,'completed');return clean;
 }});
 assert.equal(result.exitCode,2,result.stdout);assert.match(result.stdout,/先行レビューに未解決の指摘/);assert.equal(result.stderr,'');assert.equal(openChain(f.repo)?.medium,1);
 const launches=f.launches().length,replay=await f.run([]);assert.equal(replay.exitCode,2,replay.stdout);assert.match(replay.stdout,/先行レビューに未解決の指摘/);assert.equal(replay.stderr,'');assert.equal(f.launches().length,launches);
},{mayskip:false}));
Then(...nodeTest('#2301 M20: review-run refuses light guidance when external review questions are relevant',undefined,async t=>{
 const {rememberQuestionHead}=await import('../../../src/review-ledger.mjs');const f=setup(t,{file:'docs/guide.md',text:'Guide\n'});fs.writeFileSync(f.requestFile,'原文');
 const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD'),common=path.dirname(stateOf(f));git(f.repo,'branch','other');
 rememberQuestionHead(common,base,'b'.repeat(64),'feature',{count:1,result:'Base question',committedOnly:true});rememberQuestionHead(common,head,'c'.repeat(64),'other',{count:1,result:'Unrelated question',committedOnly:true});
 const light=await f.run([]);assert.equal(light.exitCode,0,light.stdout);assert.match(light.stdout,/path=light/);fs.rmSync(path.join(stateOf(f),LIGHT_FILE),{force:true});
 f.review('## ASC questions\nQ1 Relevant question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');assert.equal((await hostReview(f,f.repo,path.join(f.root,'outside-question'))).status,'completed');const launched=f.launches().length;
 const stopped=await f.run([]);assert.equal(stopped.exitCode,2,stopped.stdout);assert.match(stopped.stdout,/先行レビューの質問があるためlightで提出できない/);assert.equal(stopped.stderr,'');assert.equal(f.launches().length,launched);assert(!fs.existsSync(path.join(stateOf(f),LIGHT_FILE)));
},{mayskip:false}));
Then(...nodeTest('#2301 M20: single and split rechecks carry questions from the full PR scope, excluding its base',undefined,async t=>{
 const {rememberQuestionHead}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('completed question reporting remains visible when concurrent findings prevent submission',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const result=await f.run(['--request-file',f.requestFile],{runHostSession:async options=>{const own=await f.deps.runHostSession(options);f.review(INITIAL);assert.equal((await hostReview(f,f.repo,path.join(f.root,'concurrent-findings'))).status,'completed');return own;}});
 const source=loadReviewStatus([statusFile(f,'001')])[0].statusSha256;
 for(const checked of [result,await f.run([])]){assert.equal(checked.exitCode,2);assert(checked.stdout.includes(`asc-question-source r0-Q1 ${source}`));assert.equal(checked.stderr,'');}
},{mayskip:false}));

Then(...nodeTest('#2301 M18: completion and replay stop on a concurrent question until its exact evidence is carried',undefined,async t=>{
 const {questionRecordsInRange}=await import('../../../src/review-ledger.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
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
},{mayskip:false}));
Then(...nodeTest('same-HEAD replay refuses a changed terminal review even if the chain itself remains valid',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('same-HEAD submission refuses a changed but valid split index and accepts its restoration',undefined,async t=>{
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
},{mayskip:false}));

// #2413 (PR #2409: a new test called mkdtemp directly, passed the test chosen before the commit, and failed first in CI
// on test/test_temp_dir.mjs): the base declares testConventionCommand, the test of a rule every test file follows, and
// --pre-commit runs it when the change touches the test area, on the first review and on a re-check alike.
const direct=`import fs from 'node:fs';import os from 'node:os';export const dir=fs.${'mkdtemp'}Sync(os.tmpdir()+'/x-');\n`;
Then(...nodeTest('#2413: a change that adds a test breaking the declared convention stops before the commit; fixed, it is committed and its test is not run again',undefined,async t=>{
 const f=setup(t,{testCommand:true,conventions:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const head=git(f.repo,'rev-parse','HEAD');fs.mkdirSync(path.join(f.repo,'test'));fs.writeFileSync(path.join(f.repo,'test/new.test.mjs'),direct);
 const failed=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(failed.exitCode,2,failed.stdout);assert.deepEqual(failed.ran,['review-run --pre-commit']);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 assert.match(failed.stdout,/が失敗した（exit 1）。commitしていない。Reviewerを起動していない。落ちたtest: ✖ tests create temporary directories only through tempDir。試験fileが従う規約（baseのlight-path.jsonのtestConventionCommand）の試験である。/);
 assert.equal(f.conventionRuns(),1);assert.equal(f.testRuns(),0,'the convention test runs first');assert.equal(f.launches().length,0);
 fs.writeFileSync(path.join(f.repo,'test/new.test.mjs'),"export const dir='made by tempDir';\n");
 const passed=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(passed.exitCode,0,passed.stdout);assert.notEqual(git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.launches().length,1);
 assert.match(passed.stdout,/commitの前の規約のtest（試験fileを変えたので実行） 成功/);
 assert.equal(f.conventionRuns(),2);assert.equal(f.testRuns(),1,'the pre-commit run is taken after the commit (the plan is the same)');
},{mayskip:false}));
Then(...nodeTest('#2413: the convention test is not run for a change outside the test area, nor without a declaration; a declaration that is not an argv stops',undefined,async t=>{
 const f=setup(t,{testCommand:true,conventions:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const code=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(code.exitCode,0,code.stdout);assert.equal(f.conventionRuns(),0);assert.equal(f.testRuns(),1);assert.doesNotMatch(code.stdout,/規約のtest/);
 const g=setup(t,{testCommand:true});fs.writeFileSync(g.requestFile,'原文');g.review(CLEAN);
 fs.mkdirSync(path.join(g.repo,'test'));fs.writeFileSync(path.join(g.repo,'test/new.test.mjs'),direct);
 const undeclared=await runChain(chainFor(g,{args:` --base main --request-file ${shellArg(g.requestFile)}`}),g.deps);
 assert.equal(undeclared.exitCode,0,undeclared.stdout);assert.equal(g.conventionRuns(),0,'no declaration: as before');assert.equal(g.testRuns(),1);
 const h=setup(t,{testCommand:true,conventions:'node --test'});fs.writeFileSync(h.requestFile,'原文');h.review(CLEAN);
 const head=git(h.repo,'rev-parse','HEAD');fs.mkdirSync(path.join(h.repo,'test'));fs.writeFileSync(path.join(h.repo,'test/new.test.mjs'),'export const n=1;\n');
 const bad=await runChain(chainFor(h,{args:` --base main --request-file ${shellArg(h.requestFile)}`}),h.deps);
 assert.equal(bad.exitCode,2,bad.stdout);assert.equal(git(h.repo,'rev-parse','HEAD'),head);assert.match(bad.stdout,/testConventionCommandが、空でない文字列の配列（argv）でない/);assert.equal(h.testRuns(),0);
 // Review r0-Q1: a light-path.json the base cannot parse hides any declaration: a change to a test stops, one to code does not.
 const u=setup(t,{conventions:'unreadable'});fs.writeFileSync(u.requestFile,'原文');u.review(CLEAN);
 fs.mkdirSync(path.join(u.repo,'test'));fs.writeFileSync(path.join(u.repo,'test/new.test.mjs'),'export const n=1;\n');
 const unreadable=await runChain(chainFor(u,{args:` --base main --request-file ${shellArg(u.requestFile)} --test-command ${shellArg(u.given)}`}),u.deps);
 assert.equal(unreadable.exitCode,2,unreadable.stdout);assert.match(unreadable.stdout,/light-path.jsonを読めない（JSONのobjectでない等）ので、試験fileを変えた変更に要る規約の試験/);assert.equal(u.testRuns(),0);
 fs.rmSync(path.join(u.repo,'test'),{recursive:true});fs.writeFileSync(path.join(u.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const code2=await runChain(chainFor(u,{args:` --base main --request-file ${shellArg(u.requestFile)} --test-command ${shellArg(u.given)}`}),u.deps);
 assert.equal(code2.exitCode,0,code2.stdout);assert.equal(u.testRuns(),1);
},{mayskip:false}));
// Review M1: Git detects renames by default; a test-area file renamed out of the test area still touches it.
Then(...nodeTest('#2413: changesTests counts both paths of a rename, and a change outside the test area as none',undefined,t=>{
 const dir=tempDir('asc-2413-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 git(dir,'init','-q','-b','main');git(dir,'config','user.email','t@example.com');git(dir,'config','user.name','t');git(dir,'config','commit.gpgsign','false');
 const body='export const helper=()=>"a fairly long body so that the rename is detected as similar content";\n';
 fs.mkdirSync(path.join(dir,'test/helpers'),{recursive:true});fs.writeFileSync(path.join(dir,'test/helpers/h.mjs'),body);fs.mkdirSync(path.join(dir,'src'));fs.writeFileSync(path.join(dir,'src/a.mjs'),'export const a=1;\n');
 git(dir,'add','-A');git(dir,'commit','-qm','base');git(dir,'checkout','-qb','feature');
 fs.writeFileSync(path.join(dir,'src/a.mjs'),'export const a=2;\n');git(dir,'commit','-qam','code');
 assert.equal(changesTests(dir,'main','HEAD'),false);
 git(dir,'mv','test/helpers/h.mjs','src/h.mjs');git(dir,'commit','-qm','move');
 assert.match(git(dir,'diff','--name-status','-M','main','HEAD'),/^R/m,'Git sees a rename');
 assert.equal(changesTests(dir,'main','HEAD'),true);
},{mayskip:false}));
Then(...nodeTest('#2413: on a re-check, a remediation that adds a test breaking the convention stops before its commit',undefined,async t=>{
 const f=setup(t,{testCommand:true,conventions:true});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 const first=await runChain(chainFor(f,{args:` --base main --request-file ${shellArg(f.requestFile)}`}),f.deps);
 assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);assert.equal(f.conventionRuns(),0);
 const head=git(f.repo,'rev-parse','HEAD');fs.mkdirSync(path.join(f.repo,'test'));fs.writeFileSync(path.join(f.repo,'test/new.test.mjs'),direct);
 const again=await runChain(first.stdout.split('\n').at(-1),f.deps);
 assert.equal(again.exitCode,2,again.stdout);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');assert.equal(f.conventionRuns(),1);
 assert.match(again.stdout,/落ちたtest: ✖ tests create temporary directories only through tempDir/);assert.equal(f.launches().length,1,'no re-check launched');
},{mayskip:false}));
