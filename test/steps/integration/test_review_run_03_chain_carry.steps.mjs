// Moved 1:1 from test/test_review_run_03_chain_carry.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_03_chain_carry.feature.
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_03_chain.mjs, cut so that each file finishes within 5 minutes.
import {tempDir} from '../../helpers/temp-dir.mjs';
import {writeNodeExecutable} from '../../helpers/node-executable.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {runHostSession} from '../../../src/host-session.mjs';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256} from '../../../src/review-evidence.mjs';
import {openChain,runReviewRun,reviewStateDir,reviewRuns,chainStatusFiles,commitBranchStop,LIGHT_FILE} from '../../../src/review-run.mjs';
import {CLI,git,setup,INITIAL,CLEAN,shellWords,chainOf,runChain,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,CARRY_SECTION,hostReview,unreadableSkip} from '../../helpers/review-run-fixtures.mjs';

// --- CodeRabbit 5th on cddaf73c3 (continued) ---
Then(...nodeTest('CodeRabbit 5th (review-run:593): --restart --pre-commit after a record runs the test of the full review before the commit, also for a docs-only change',undefined,async t=>{
 const f=setup(t,{testCommand:true});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 git(f.repo,'reset','-q','--hard','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n'+'line\n'.repeat(60));git(f.repo,'commit','-qam','docs: long');
 const first=await f.run(['--request-file',f.requestFile]);assert.equal(first.exitCode,0,first.stdout);assert.equal(f.launches().length,1);
 // Back to a small docs change (light by itself), with the base's declared test failing now.
 git(f.repo,'reset','-q','--hard','main');fs.writeFileSync(path.join(f.repo,'README.md'),'# r\n\nmore\n');f.failTests(true);
 const head=git(f.repo,'rev-parse','HEAD'),runs=f.testRuns();
 const pre=await runReviewRun([f.repo,'--base','main','--restart','--request-file',f.requestFile,'--pre-commit'],{...f.deps,cwd:f.repo});
 assert.equal(pre.exitCode,2,pre.stdout);assert.match(pre.stdout,/失敗した/,pre.stdout);assert.equal(f.testRuns(),runs+1,'the test ran before the commit');
 assert.match(pre.stdout,/commitしていない。Reviewerを起動していない。落ちたtest/);assert.equal(git(f.repo,'rev-parse','HEAD'),head,'no commit');
 // (A docs-only change without a record still skips it: the light docs-only case of the --pre-commit chain test in test/steps/e2e/test_review_run_03_chain_precommit.steps.mjs.)
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 5th (asc-v05:289): a light verdict whose record cannot be written stays light and says so on stderr',{skip:unreadableSkip&&'permissions are not enforced here'},async t=>{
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
},{mayskip:true}));

Then(...nodeTest('CodeRabbit 5th (host-session:877): a review started with --host claude keeps it in every command of the chain',undefined,async t=>{
 // #2778: pinned to the normal tier (smallCode:false), whose fix is the chain with its re-check; the small-code fix below.
 const f=setup(t,{light:{smallCode:false}});fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=await f.run(['--request-file',f.requestFile,'--host','claude']);assert.equal(first.exitCode,0,first.stdout);
 const lines=first.stdout.split('\n'),fix=lines.at(-1),dispute=lines.find(l=>l.includes('成立しない'));
 for(const line of [fix,dispute]){const calls=chainOf(line).filter(p=>p.startsWith('node '));assert.equal(calls.length,2,line);for(const call of calls)assert(shellWords(call).includes('--host'),line);}
 const result=fs.readFileSync(path.join(stateOf(f),'001','review','result.txt'),'utf8'),note=result.split('\n').find(l=>l.startsWith('ASCの是正'));
 const calls=chainOf(note).filter(p=>p.startsWith('node '));assert.equal(calls.length,2,note);for(const call of calls)assert(call.includes(' --host claude'),note);
 // #2778: the small-code fix (the commit without its re-check) keeps --host in its one review-run call too.
 const q=setup(t);fs.writeFileSync(q.requestFile,'原文');q.review(INITIAL);
 const quick=(await q.run(['--request-file',q.requestFile,'--host','claude'])).stdout.split('\n').at(-1);
 assert.match(quick,/段はsmall-code/,quick);
 const quickCalls=chainOf(quick).filter(p=>p.startsWith('node '));assert.equal(quickCalls.length,1,quick);assert(shellWords(quickCalls[0]).includes('--host'),quick);
 // Without --host the commands have none (inside Claude Code it is not needed).
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 assert(!(await g.run(['--request-file',g.requestFile])).stdout.includes('--host'));
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 5th (review-run:1173): a --test-command a re-check adopted runs before the next re-check, the first binding unchanged',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 5th (merge-check:266): the record of earlier reviews is read only from the worktree the first review ran in',undefined,async t=>{
 const {openRecord}=await import('../../../src/merge-check.mjs');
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
},{mayskip:false}));

Then(...nodeTest('CodeRabbit 5th (host-session:1142): review-run asks host-session for a clean tree at the HEAD it verified',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const seen=[];
 const r=await f.run(['--request-file',f.requestFile],{runHostSession:options=>{seen.push(options);return f.deps.runHostSession(options);}});
 assert.equal(r.exitCode,0,r.stdout);assert.equal(seen.length,1);
 assert.equal(seen[0].expectClean,true);assert.equal(seen[0].expectHead,git(f.repo,'rev-parse','HEAD'));
},{mayskip:false}));

// #2313 (CodeRabbit 4th on 4098d42f9, review-run:177, in the shape of the record since 89b165340): two re-checks of the
// same review in one worktree's record. The newer one is clean, the older one left a Medium: the chain is not read from
// the newer one alone ("nothing open"); openChain, the launch of a new first review and merge-check stop on it.
Then(...nodeTest('#2313 (CR4 review-run:177): two re-checks of the same review, the older leaving a Medium and the newer clean: openChain, the launch and merge-check stop',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
 const {openRecord}=await import('../../../src/merge-check.mjs');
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
},{mayskip:false}));

Then(...nodeTest('#2326 (review L3): commitBranchStop names a base other than main, master and the remote\'s default branch',undefined,()=>{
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
},{mayskip:false}));
const claimArgs=hashes=>hashes.flatMap(hash=>['--claim-legacy-review',hash]);
const withoutCarried=entries=>entries.map(entry=>({...entry,status:{...entry.status,review:{...entry.status.review,carried:undefined}}}));
for(const [high,medium,text,marker] of [[0,1,INITIAL,'M1 add ignores strings'],[1,0,'## ASC findings\n- H1 required correction\nASC-REVIEW high=1 medium=0 low=0\n','H1 required correction']])Then(...nodeTest(`#2324: findings High ${high} Medium ${medium} carry from a different worktree and evidence without them is refused`,undefined,async t=>{
 const {openRecord}=await import('../../../src/merge-check.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340: surviving worktree review remains owed when the shared ledger is lost',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 git(f.repo,'checkout','-q','--detach');const w2=path.join(f.root,'w2');git(f.repo,'worktree','add','-q',w2,'feature');
 fs.rmSync(path.join(f.repo,'.git','asc-review-open'),{recursive:true,force:true});
 fs.rmSync(path.join(f.repo,'.git','asc-review-expected'),{recursive:true,force:true});
 assert.equal(openChain(w2)?.medium,1);
},{mayskip:false}));
Then(...nodeTest('#2324: given a Medium left in an output directory outside the record, when that directory is gone, then it is still owed and carried, not resolved',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340: a path-limited review preserves previous findings until a review covers the whole change',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340 H6 and H12: all local split parts must agree before branch filtering or resolving a predecessor',undefined,async t=>{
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
 const {ledgerBranchDir}=await import('../../../src/review-ledger.mjs'),retiredIndex=path.join(output,'split.json'),retiredBytes=fs.readFileSync(retiredIndex),list=fs.readdirSync;let removed=false;
 const duringAggregation=t.mock.method(fs,'readdirSync',(dir,...args)=>{
  if(!removed&&String(dir)===ledgerBranchDir(common,'feature')){removed=true;fs.unlinkSync(retiredIndex);}
  return list(dir,...args);
 });
 // #2389: the change is read again (the whole judgement) and answered from the record as it is now: the parts still owe.
 try{assert(openChain(f.repo)?.entries?.length,'a split index lost during the judgement is not read as resolved');assert.equal(removed,true);}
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
},{mayskip:false}));
Then(...nodeTest('#2340: a review resolved in another worktree stays resolved when the branch returns',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340: a valid older linked chain resolves its predecessor without inferring branch ownership',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340 H6/H12: adjacent local retirement requires actual repository ownership and a clean tree',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340 H11: a verified legacy chain with an external intermediate resolves every earlier review',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340 H15: explicitly claimed legacy status retains its original bytes and branch debt',undefined,async t=>{
 const {ledgerBranchDir}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340 H15: explicitly claiming a valid branchless recheck preserves the entire legacy chain',undefined,async t=>{
 const {legacyReviewClaim,ledgerBranchDir}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340 H15: a branchless recheck of manual initial parts can be assigned through all exact links',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340 H15: explicitly claimed partial legacy recheck keeps its valid predecessor and open part hashes',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340: legacy findings carried into a full review stay resolved when reopening the worktree record',undefined,async t=>{
 const {ledgerBranchDir}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2324: given a split review outside the record with a Medium in each part, then a new first review carries every part, and its clean result resolves it',undefined,async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const ext=path.join(f.root,'outside','split');
 const first=await hostReview(f,f.repo,ext);assert.equal(first.status,'completed');const count=first.parts.length;assert(count>1);
 const open=openChain(f.repo);assert.equal(open?.medium,count);assert.equal(open.files.length,count);
 f.review(CLEAN);const out=path.join(f.root,'outside','again');const launched=f.launches().length;
 assert.equal((await hostReview(f,f.repo,out)).status,'completed');
 for(const call of f.launches().slice(launched))assert.match(call.input,CARRY_SECTION,'every part carries them');
 for(const entry of loadReviewStatus([out]))assert.deepEqual([...entry.status.review.carried.statusSha256].sort(),[...open.statusSha256].sort());
 assert.equal(openChain(f.repo),null);
},{mayskip:false}));
Then(...nodeTest('#2324: a Medium of another branch is not carried, and a review of another branch resolves nothing',undefined,async t=>{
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
},{mayskip:false}));
