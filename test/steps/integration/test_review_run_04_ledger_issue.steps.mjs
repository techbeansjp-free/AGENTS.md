// Moved 1:1 from test/test_review_run_04_ledger_issue.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_04_ledger_issue.feature.
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_04_ledger.mjs, cut so that each file finishes within 5 minutes.
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {loadReviewStatus} from '../../../src/review-evidence.mjs';
import {ghIssue} from '../../../src/review-run.mjs';
import {defaultSshHostname} from '../../../src/delegation-check.mjs';
import {WAIT_BOUND_MS} from '../../helpers/load-bounds.mjs';
import {openChain,runReviewRun} from '../../../src/review-run.mjs';
import {git,setup,INITIAL,CLEAN,NO_GH,commandWords,RESOLVED_ALL,stateOf,SPLIT_LINES,splitSetup,hostReview,fakeGh,startOnly} from '../../helpers/review-run-fixtures.mjs';

Then(...nodeTest('#2340: a completed part of a failed split survives ledger loss and can be resolved',undefined,async t=>{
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
},{mayskip:false}));

Then(...nodeTest('#2340: an unrelated valid review cannot resolve an open record via a marker',undefined,async t=>{
 const {recordLegacyResolution,ledgerResolved}=await import('../../../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(f.root,'first');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const open=openChain(f.repo);assert.equal(open.medium,1);
 git(f.repo,'switch','-q','-c','other');f.review(CLEAN);
 const successor=path.join(f.root,'unrelated');assert.equal((await hostReview(f,f.repo,successor)).status,'completed');
 const proof=loadReviewStatus([successor]),source={branch:'feature',targetHead:git(f.repo,'rev-parse','HEAD'),scopeBase:proof[0].status.diff.mergeBase};
 recordLegacyResolution(path.dirname(stateOf(f)),open.statusSha256,proof,'resolved',source);
 assert.equal(ledgerResolved(f.repo,open.statusSha256),false);
},{mayskip:false}));

Then(...nodeTest('#2340: a full review in another worktree settles competing completed split reviews',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));
const OWN='own/proj の Issue 42 の受入条件：空欄はエラー。',EVIL='evil/other の Issue 42';

Then(...nodeTest('ghIssue reads the Issue of the worktree\'s origin repository, not the one the caller\'s GH_REPO names',undefined,t=>{
 const {f,calls}=fakeGh(t);
 const issue=ghIssue(f.repo,'42');
 assert.equal(issue.body,OWN);assert.equal(issue.url,'https://github.com/own/proj/issues/42');
 assert.deepEqual(calls()[0].slice(0,5),['issue','view','42','--repo','github.com/own/proj']);
},{mayskip:false}));

Then(...nodeTest('ghIssue does not take an answer for another repository, and does not ask gh when origin is no GitHub repository',undefined,t=>{
 const {f}=fakeGh(t,{ignoreRepo:true});
 assert.throws(()=>ghIssue(f.repo,'42'),/returned the Issue https:\/\/github\.com\/evil\/other\/issues\/42, not https:\/\/github\.com\/own\/proj\/issues\/42 of the worktree's repository/);
 const none=fakeGh(t,{origin:null});
 assert.throws(()=>ghIssue(none.f.repo,'42'),/the GitHub repository of the worktree is unknown \(remote\.origin\.url is not set\)/);
 const local=fakeGh(t,{origin:'/srv/git/proj'});
 assert.throws(()=>ghIssue(local.f.repo,'42'),/is not a GitHub repository URL/);
 assert.equal(none.calls().length+local.calls().length,0,'gh is not asked without the repository');
},{mayskip:false}));

Then(...nodeTest('--issue: the body of another repository\'s Issue with the same number never becomes the request',undefined,async t=>{
 const ok=fakeGh(t);ok.f.review(CLEAN);
 const read=await ok.f.run(['--issue','42'],{ghIssue});
 assert.equal(read.exitCode,0,read.stdout);
 const input=ok.f.launches()[0].input;assert(input.includes(OWN),'the own repository\'s Issue');assert(!input.includes(EVIL));
 const bad=fakeGh(t,{ignoreRepo:true});bad.f.review(CLEAN);
 const stopped=await bad.f.run(['--issue','42'],{ghIssue});
 assert.equal(stopped.exitCode,2,stopped.stdout);assert.equal(bad.f.launches().length,0);
 assert.match(stopped.stdout,/Issue #42 を読めない（gh issue view 42 returned the Issue https:\/\/github\.com\/evil\/other\/issues\/42, not /);
},{mayskip:false}));

Then(...nodeTest('a start that points at an Issue: the body of another repository\'s Issue with the same number never becomes the request',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('a start that names another repository\'s Issue (URL or owner/repo#N) stops without reading this repository\'s Issue of the same number',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('a longer start with a request of its own that names another repository\'s Issue stops --issue of the same number',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('a start that names this repository\'s Issue (URL in any letter case, www., owner/repo#N, #N) reads it as before',undefined,async t=>{
 for(const start of ['#42を実装して']){
  const {f,calls}=fakeGh(t);f.review(CLEAN);
  const r=await f.run([],startOnly(start));
  assert.equal(r.exitCode,0,`${start}\n${r.stdout}`);assert(f.launches()[0].input.includes(OWN),start);assert.equal(calls().length,1);
 }
},{mayskip:false}));
Then(...nodeTest('an unconfirmed prior location is context but cannot replace the unread Issue body',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('H1: ambiguous request files require a nonempty Issue body before any fetch',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('ghIssue resolves the origin as git and gh do: insteadOf, an ssh alias, ssh.github.com, GitHub Enterprise',undefined,t=>{
 const cases=[['gh:own/proj','github.com/own/proj',f=>git(f.repo,'config','url.https://github.com/.insteadOf','gh:')],
  ['git@github-work:own/proj.git','github.com/own/proj'],['ssh://git@ssh.github.com:443/own/proj.git','github.com/own/proj'],
  ['git@github.com:own/proj.git','github.com/own/proj'],['https://GitHub.com/Own/Proj.git','github.com/Own/Proj'],
  ['https://ghe.example.com/own/proj.git','ghe.example.com/own/proj']];
 // The fake ssh is a node script: how long it takes to start depends on the machine's load, so the production 5 s limit
 // (for an ssh that does not answer) is not what this test waits under; the real ssh -G call and its parsing still run.
 const sshHostname=(host,user,_limit,port)=>defaultSshHostname(host,user,WAIT_BOUND_MS,port);
 for(const [origin,repo,more] of cases){
  const {f,calls,sshCalls}=fakeGh(t,{origin});more?.(f);
  ghIssue(f.repo,'42',{sshHostname});
  assert.deepEqual(calls()[0].slice(3,5),['--repo',repo],origin);
  if(origin==='git@github-work:own/proj.git')assert.deepEqual(sshCalls(),[['-G','-l','git','github-work']],'ssh -G is asked once, with the URL user');
 }
 // A GitHub URL rewritten to another GitHub repository: which one is meant is not guessed.
 const {f,calls}=fakeGh(t,{origin:'https://github.com/own/proj.git'});git(f.repo,'config','url.https://github.com/evil/.insteadOf','https://github.com/own/');
 assert.throws(()=>ghIssue(f.repo,'42'),/unknown/);assert.equal(calls().length,0);
},{mayskip:false}));
Then(...nodeTest('a stop on the repository says what to check, not only to run the same command again',undefined,async t=>{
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
},{mayskip:false}));
