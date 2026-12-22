// #2179: review-run tests, independently scheduled by the existing Node test runner.
import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {runToKillPoint,countGit,WAIT_BOUND_MS} from './helpers/load-bounds.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {shellArg} from '../src/guidance-section.mjs';
import {runHostSession} from '../src/host-session.mjs';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256} from '../src/review-evidence.mjs';
import {ghIssue} from '../src/review-run.mjs';
import {openChain,additionalBranchFindings,runReviewRun,reviewStateDir,reviewRuns,recordOrigin,originBoundary,runVerification,LIGHT_FILE} from '../src/review-run.mjs';
import {CLI,HELP,git,setup,catalogue,INITIAL,CLEAN,NO_GH,commandWords,RESOLVED_ALL,stateOf,statusFile,SPLIT_LINES,splitSetup,CARRY_SECTION,hostReview,fakeGh,startOnly} from './helpers/review-run-fixtures.mjs';

test('submission output is held until the exact verified evidence is still valid after rendering',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');const low=`## ASC findings\n${catalogue([{id:'L1',severity:'Low',basis:'requirement',where:'lib/calc.mjs:1',counterexample:'render-only-marker',expressible:'ai-only',sameKind:[]}])}\nASC-REVIEW high=0 medium=0 low=1\n`;f.review(low);
 const file=statusFile(f,'001'),resultFile=path.join(path.dirname(file),'result.txt'),read=fs.readFileSync,parse=JSON.parse;
 const rendering=value=>typeof value==='string'&&value.includes('render-only-marker')&&new Error().stack.includes('completedLines');
 const changedDuringOutput=async args=>{
  let original,changed=false;const mock=t.mock.method(JSON,'parse',(value,...rest)=>{
   if(!changed&&rendering(value)){changed=true;original=read(resultFile);fs.appendFileSync(resultFile,'changed during rendering');}
   return parse(value,...rest);
  });
  try{const denied=await f.run(args);assert(changed);assert.equal(denied.exitCode,2,denied.stdout);assert(!denied.stderr.includes('merge-check'));assert.match(denied.stdout,/changed during validation|a record that cannot be trusted/);}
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
 // #2389: the change is read again (the whole check) and the question published meanwhile still withholds the submission.
 try{const denied=await f.run([]);assert(published);assert.equal(denied.exitCode,2,denied.stdout);assert(!denied.stderr.includes('merge-check'));assert.match(denied.stdout,/review inventory changed during validation|先行レビューの質問が今回の証跡鎖に含まれていない/);}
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
  // #2437: the read of the PR the pass is bound to (src/merge-check.mjs).
  result.read={startedAt:new Date(Date.now()-2000).toISOString(),finishedAt:new Date(Date.now()-1000).toISOString(),content:{repo:'o/r',pr:7,head,base:'main',baseSha:result.baseSha}};
  result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:entries});
  assert(result.mergeEvidence.reviewSettlement);
  settleVerifiedReview(result,entries);
  assert.equal(openChain(f.repo),null);
  assert(prReviewBranches(f.repo,'o/r',prBranch).branches.includes('feature'),'the valid receipt allows the actually mapped local branch');
  if(prBranch!=='feature'){
   git(f.repo,'branch','--unset-upstream','feature');
   // #2425: the Git processes are counted, not the wall-clock time: a bound of 15 seconds failed on a loaded machine. The
   // recheck runs 49 (2026-12-22); recursive resolution re-reads the ledger and the mapping for every entry, and the 15
   // seconds it was bounded by allowed several hundred.
   const counted=countGit(f.root);
   try{
    assert.deepEqual(openChain(f.repo).statusSha256,[old],'losing the tracking relationship invalidates the prior resolution receipt');
    assert.throws(()=>prReviewBranches(f.repo,'o/r',prBranch),error=>error.code==='ASC_CHAIN_UNREADABLE'&&/mapping is unknown/.test(error.message),'the former mapped branch is refused without recursive resolution');
   }finally{counted.restore();}
   if(counted.calls()!==null)assert(counted.calls()<=150,`the mapping recheck must finish without recursive Git calls (ran ${counted.calls()} Git processes)`);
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
fs.renameSync=(from,to)=>{fs.writeFileSync(own,'ready');const deadline=Date.now()+${WAIT_BOUND_MS};while(!fs.existsSync(other)){if(Date.now()>deadline)throw Error('the other publisher did not reach the same boundary');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}return rename(from,to);};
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
  // #2389: the change is read again (the whole judgement): the record as it is now has lost the expected entry.
  assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN');assert(replaced);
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
 runToKillPoint(script);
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
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(path.join(stateOf(f),'001','review','part-01','status.json'))},deadline=Date.now()+${WAIT_BOUND_MS};while(true){try{if(JSON.parse(fs.readFileSync(first,'utf8')).status==='completed')break;}catch{}if(Date.now()>deadline)throw Error('first split part was not saved');await new Promise(resolve=>setTimeout(resolve,30));}}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const open=fs.openSync;fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-05','result.txt'))){
 // Simulate the previously possible blank-result-before-status publication window, and really stop the Host process.
 const status=path.join(path.dirname(file),'status.json'),plan=path.join(path.dirname(path.dirname(file)),'split-plan.json');
 if(JSON.parse(fs.readFileSync(status,'utf8')).status!=='running'||!fs.existsSync(plan))throw Error('review identity must be published before output');
 fs.unlinkSync(status);process.kill(process.pid,'SIGKILL');}return fd;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 runToKillPoint(script);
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
 writeNodeExecutable(slow,source.replace("process.stdin.on('end',()=>{","process.stdin.on('end',async()=>{").replace(" fs.appendFileSync(",` if(!input.includes('export const a0=')){const first=${JSON.stringify(first)},deadline=Date.now()+${WAIT_BOUND_MS};while(true){try{if(JSON.parse(fs.readFileSync(first,'utf8')).status==='completed')break;}catch{}if(Date.now()>deadline)throw Error('first split part was not saved');await new Promise(resolve=>setTimeout(resolve,30));}}\n fs.appendFileSync(`),0o700);
 const script=path.join(f.root,'interrupt-result.mjs'),reviewRun=new URL('../src/review-run.mjs',import.meta.url).href,hostSession=new URL('../src/host-session.mjs',import.meta.url).href;
 fs.writeFileSync(script,`import fs from 'node:fs';import path from 'node:path';import {runReviewRun} from ${JSON.stringify(reviewRun)};import {runHostSession} from ${JSON.stringify(hostSession)};
 const read=fs.readFileSync;fs.readFileSync=function(file,...args){const value=read.call(fs,file,...args);if(typeof file==='string'&&file.endsWith(path.join('part-05','result.txt'))&&value.length>0)process.kill(process.pid,'SIGKILL');return value;};
 await runReviewRun(${JSON.stringify([f.repo,'--base','main','--request-file',f.requestFile,'--test-command',f.given])},{host:'claude',cli:'/pkg/bin/asc-v05.mjs',sessionTexts:()=>({texts:null,reason:'test'}),runHostSession:options=>runHostSession({...options,executable:${JSON.stringify(slow)},diffMaxBytes:12000})});`);
 runToKillPoint(script);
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
