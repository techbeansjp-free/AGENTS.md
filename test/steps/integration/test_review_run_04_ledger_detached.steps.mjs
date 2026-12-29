// Moved 1:1 from test/test_review_run_04_ledger_detached.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_review_run_04_ledger_detached.feature.
const __origUrl=new URL('../../test_review_run_04_ledger_detached.mjs',import.meta.url).href;
// #2179: review-run tests, independently scheduled by the existing Node test runner.
// #2429: one of the parts of the former test_review_run_04_ledger.mjs, cut so that each file finishes within 5 minutes.
import {countGit} from '../../helpers/load-bounds.mjs';import {publishSource,waitSource} from '../../helpers/peer-file.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {loadReviewStatus,carriedProblem,verifyEvidenceChain,sha256} from '../../../src/review-evidence.mjs';
import {openChain,reviewStateDir,recordOrigin,originBoundary,LIGHT_FILE} from '../../../src/review-run.mjs';
import {CLI,git,setup,catalogue,INITIAL,CLEAN,stateOf,statusFile,SPLIT_LINES,splitSetup,CARRY_SECTION,hostReview} from '../../helpers/review-run-fixtures.mjs';

Then(...nodeTest('submission output is held until the exact verified evidence is still valid after rendering',undefined,async t=>{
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
 const {rememberQuestionHead}=await import('../../../src/review-ledger.mjs'),common=path.dirname(stateOf(f)),head=git(f.repo,'rev-parse','HEAD'),source='f'.repeat(64);let published=false;
 const duringOutput=t.mock.method(JSON,'parse',(value,...rest)=>{
  if(!published&&rendering(value)){published=true;rememberQuestionHead(common,head,source,'feature',{count:1,result:'Q1 reach',committedOnly:true});}
  return parse(value,...rest);
 });
 // #2389: the change is read again (the whole check) and the question published meanwhile still withholds the submission.
 try{const denied=await f.run([]);assert(published);assert.equal(denied.exitCode,2,denied.stdout);assert(!denied.stderr.includes('merge-check'));assert.match(denied.stdout,/review inventory changed during validation|先行レビューの質問が今回の証跡鎖に含まれていない/);}
 finally{duringOutput.mock.restore();fs.rmSync(path.join(common,'asc-review-open','question-evidence',head,`${source}.json`),{force:true});}
 const restored=await f.run([]);assert.equal(restored.exitCode,0,restored.stdout);assert.equal(f.launches().length,1);
},{mayskip:false}));
Then(...nodeTest('light submission and risk-check revoke their light record if a question is published during recording',undefined,async t=>{
 const {rememberQuestionHead}=await import('../../../src/review-ledger.mjs'),f=setup(t,{file:'docs/guide.md',text:'Guide\n'}),state=stateOf(f),common=path.dirname(state),head=git(f.repo,'rev-parse','HEAD'),light=path.join(state,LIGHT_FILE),source='e'.repeat(64);
 const record=path.join(common,'asc-review-open','question-evidence',head,`${source}.json`),legacy=path.join(common,'asc-review-open','question-heads',head),write=fs.writeFileSync;let published=false;
 const mock=t.mock.method(fs,'writeFileSync',(file,...args)=>{const result=write(file,...args);if(!published&&String(file)===light){published=true;rememberQuestionHead(common,head,source,'feature',{count:1,result:'Q1 reach',committedOnly:true});}return result;});
 try{const denied=await f.run([]);assert(published);assert.equal(denied.exitCode,2,denied.stdout);assert.match(denied.stdout,/inventory changed during validation/);assert(!denied.stderr.includes('merge-check'));assert(!fs.existsSync(light));}
 finally{mock.mock.restore();fs.rmSync(record,{force:true});}
 const stable=await f.run([]);assert.equal(stable.exitCode,0,stable.stdout);assert(fs.existsSync(light));
 const preload=path.join(f.root,'question-publication.cjs');fs.writeFileSync(preload,`const fs=require('node:fs'),path=require('node:path'),write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{const result=write(file,...args);if(String(file)===${JSON.stringify(light)}){fs.mkdirSync(path.dirname(${JSON.stringify(legacy)}),{recursive:true});write(${JSON.stringify(legacy)},${JSON.stringify(head+'\n')});}return result;};require('node:module').syncBuiltinESMExports();`);
 const execute=mutate=>spawnSync(process.execPath,[...(mutate?['--require',preload]:[]),CLI,'risk-check',f.repo,'--base','main'],{encoding:'utf8'});
 const denied=execute(true);assert.equal(denied.status,2,denied.stderr+denied.stdout);assert.match(denied.stdout,/inventory changed during validation/);assert(!fs.existsSync(light));
 fs.rmSync(legacy,{force:true});const passed=execute(false);assert.equal(passed.status,0,passed.stderr+passed.stdout);assert(fs.existsSync(light));
},{mayskip:false}));
Then(...nodeTest('#2340: a detached review in the same worktree does not carry onto an unrelated branch',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340 review M1: given a Medium left open on branch feature, when a first review on a detached HEAD did not carry it, then merge-check refuses it through the PR branch (prBranch) and passes when that branch owes nothing or it was carried',undefined,async t=>{
 const {openRecord}=await import('../../../src/merge-check.mjs');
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
},{mayskip:false}));
// #2340 review 5 M1: a review on a detached HEAD whose output is outside the worktree's review-run record would be kept
// nowhere a later review or merge-check reads (no branch has its record), so it is refused before the launch, with the
// way on; inside that record, and on a branch, it runs as before. A split review is refused the same way.
Then(...nodeTest('#2340 review 5 M1: given a detached HEAD, when host-session writes outside the worktree record, then it is refused before the launch; inside the record or on a branch it runs',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const detached=path.join(f.root,'detached');git(f.repo,'worktree','add','-q','--detach',detached,'feature');
 const outside=path.join(f.root,'outside','d');
 await assert.rejects(hostReview(f,detached,outside),error=>{
  assert.match(error.message,/detached HEAD/);assert.match(error.message,/git -C .* (?:switch|checkout) <branch>/);assert.match(error.message,/Nothing was launched/);return true;});
 assert.equal(f.launches().length,0,'nothing launched');assert.equal(fs.existsSync(outside),false,'no output written');
 // Without --output-dir the directory is a new one outside the record: refused too.
 const {sessionOptions}=await import('../../../src/host-session.mjs');
 await assert.rejects(f.deps.runHostSession(sessionOptions(['claude',detached,'--name','d','--prompt-file',f.requestFile,'--diff-base','main'])),/detached HEAD/);
 await assert.rejects(hostReview(f,detached,path.join(reviewStateDir(detached),'001','review','nested')),/detached HEAD/);
 assert.equal(f.launches().length,0);
 // Inside the worktree's review-run record: runs as before.
 assert.equal((await hostReview(f,detached,path.join(reviewStateDir(detached),'001','review'))).status,'completed');
 // On a branch, outside the record: runs as before (the branch's record keeps it).
 assert.equal((await hostReview(f,f.repo,path.join(f.root,'outside','b'))).status,'completed');
},{mayskip:false}));
Then(...nodeTest('#2340: a detached worktree refuses a re-check before launching any part',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2301 M19: unassociated detached HEAD completes and replays its questions without adopting another branch',undefined,async t=>{
 const {questionRecordsInRange,reviewQuestionBranches}=await import('../../../src/review-ledger.mjs');const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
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
},{mayskip:false}));
Then(...nodeTest('an explicitly claimed detached question carries to its named branch, not any other branch',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');const {questionRecordsInRange}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('questions recorded on a detached HEAD remain owed by its original branch after amend',undefined,async t=>{
 const {questionRecordsInRange}=await import('../../../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review('## ASC questions\nQ1 Retain question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 git(f.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'switch','-q','feature');const old=git(f.repo,'rev-parse','HEAD');git(f.repo,'commit','--amend','-m','amended question');
 const head=git(f.repo,'rev-parse','HEAD');assert.notEqual(head,old);
 const records=questionRecordsInRange(f.repo,head,git(f.repo,'merge-base','main','HEAD'),['feature']);
 assert.equal(records.length,1);assert.match(records[0].result,/Retain question/);
},{mayskip:false}));
Then(...nodeTest('questions from a committed detached base are excluded while dirty questions stay owed',undefined,async t=>{
 const {questionRecordsInRange,rememberQuestionHead}=await import('../../../src/review-ledger.mjs');
 const f=setup(t),base=git(f.repo,'rev-parse','HEAD');
 const common=git(f.repo,'rev-parse','--path-format=absolute','--git-common-dir');
 rememberQuestionHead(common,base,'a'.repeat(64),null,{count:1,result:'old committed question'});
 rememberQuestionHead(common,base,'b'.repeat(64),null,{count:1,result:'dirty question',committedOnly:false,detachedBranches:['feature']});
 f.commit('lib/next.mjs','export const next=1;\n');
 const head=git(f.repo,'rev-parse','HEAD');
 const records=questionRecordsInRange(f.repo,head,base,['feature']);
 assert.deepEqual(records.map(record=>record.result),['dirty question']);
},{mayskip:false}));
Then(...nodeTest('#2340: a detached review remains owed after the same branch amends its HEAD',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 git(f.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 git(f.repo,'switch','-q','feature');
 const prior=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'commit','--amend','-m','amended');
 assert.notEqual(git(f.repo,'rev-parse','HEAD'),prior);
 assert.equal(openChain(f.repo)?.medium,1);
},{mayskip:false}));
Then(...nodeTest('#2340: a clean detached historical review does not block a later branch',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const old=git(f.repo,'rev-parse','HEAD');f.commit('lib/next.mjs','export const next=1;\n');const head=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'checkout','-q','--detach',old);
 const reviewed=await hostReview(f,f.repo,path.join(stateOf(f),'001','review'));
 assert.equal(reviewed.status,'completed');assert.deepEqual(reviewed.detachedBranches,[]);
 git(f.repo,'switch','-q','feature');assert.equal(openChain(f.repo,{head,branches:['feature']}),null);
},{mayskip:false}));
Then(...nodeTest('#2340: a committed detached review already in base may have legacy ownership',undefined,async t=>{
 const {recordReview,readDetachedLedger,DETACHED_LEDGER}=await import('../../../src/review-ledger.mjs');
 const f=setup(t),base=git(f.repo,'rev-parse','main'),head=git(f.repo,'rev-parse','HEAD');
 recordReview({commonDir:path.dirname(stateOf(f)),branch:DETACHED_LEDGER,review:{dir:'/old',targetHead:base,files:['/old/status.json'],statusSha256:['c'.repeat(64)],high:0,medium:1,committedOnly:true,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 assert.deepEqual(readDetachedLedger(f.repo,head,base,['feature']),[]);
},{mayskip:false}));
Then(...nodeTest('#2340: a detached record without launch-time ownership cannot adopt a later branch',undefined,async t=>{
 const {recordReview,readDetachedLedger,DETACHED_LEDGER}=await import('../../../src/review-ledger.mjs');
 const f=setup(t),head=git(f.repo,'rev-parse','HEAD');
 git(f.repo,'branch','other',head);
 git(f.repo,'commit','--amend','-m','replace original');
 const current=git(f.repo,'rev-parse','HEAD');assert.notEqual(current,head);
 recordReview({commonDir:path.dirname(stateOf(f)),branch:DETACHED_LEDGER,review:{dir:'/old',targetHead:head,files:['/old/status.json'],statusSha256:['c'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 assert.throws(()=>readDetachedLedger(f.repo,current,null,['feature']),e=>e.code==='ASC_CHAIN_UNREADABLE');
},{mayskip:false}));
Then(...nodeTest('#2340: a detached review remains visible by reviewed HEAD after its worktree switches branches',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340 H6: local detached review associations must all be valid even for a clean review',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340: detached findings from the base of a stacked change are independent of that change',undefined,async t=>{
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
},{mayskip:false}));
Then(...nodeTest('#2340: an unknown earlier review scope is settled only by a verified full replacement',undefined,async t=>{
 const {recordReview,prReviewBranches}=await import('../../../src/review-ledger.mjs');
 const {settleVerifiedReview}=await import('../../../src/host-session.mjs');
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
  const {writeEvidence}=await import('../../../src/merge-evidence.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340: a re-check retains the scope of its initial review when findings remain',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340 H13: overlapping split ledger counts must match every part result',undefined,async t=>{
 const {readLedger}=await import('../../../src/review-ledger.mjs');const {openRecord}=await import('../../../src/merge-check.mjs');
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);assert.equal((await f.run(['--request-file',f.requestFile])).exitCode,0);
 const local=openChain(f.repo);assert(local.medium>1);const part=readLedger(f.repo,['feature'])[0],kept=fs.readFileSync(part.ledgerFile,'utf8');
 const broken={...JSON.parse(kept),high:1};fs.writeFileSync(part.ledgerFile,JSON.stringify(broken));
 assert.throws(()=>openChain(f.repo),error=>error.code==='ASC_CHAIN_BROKEN'&&/finding counts disagree/.test(error.message));
 assert.throws(()=>openRecord([f.repo],[],[],{prBranch:'feature'}),/finding counts disagree/);
 fs.writeFileSync(part.ledgerFile,kept);assert.equal(openChain(f.repo)?.medium,local.medium);
},{mayskip:false}));
Then(...nodeTest('#2340 H13: durable scope survives a missing local predecessor and rejects a contradictory copy',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
 const {readLedger}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
Then(...nodeTest('#2340: a full replacement from an earlier ancestor may cover the exact carried review scope',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
 const {reviewScopeContains}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));

Then(...nodeTest('#2340: a later re-check settles a wider full review that was recorded before scope retirement was supported',undefined,async t=>{
 const {sessionOptions}=await import('../../../src/host-session.mjs');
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
},{mayskip:false}));

Then(...nodeTest('#2340 review 5 M1: a split review on a detached HEAD with its output outside the worktree record is refused before any part',undefined,async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 git(f.repo,'checkout','-q','--detach');
 const outside=path.join(f.root,'outside','split');
 await assert.rejects(hostReview(f,f.repo,outside),/detached HEAD/);
 assert.equal(f.launches().length,0);assert.equal(fs.existsSync(outside),false);
},{mayskip:false}));
Then(...nodeTest('Git common directory ending in CR is preserved through review state and ledger publication',{skip:process.platform==='win32'},async t=>{
 const {commonDirOf}=await import('../../../src/review-ledger.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 git(f.repo,'checkout','-q','--detach');const linked=path.join(f.root,'linked-cr');git(f.repo,'worktree','add','-q',linked,'feature');
 const common=path.join(f.root,'git admin\r'),old=path.join(f.repo,'.git');fs.renameSync(old,common);
 const checkout=path.join(linked,'.git'),line=fs.readFileSync(checkout,'utf8');assert(line.includes(old));fs.writeFileSync(checkout,line.replace(old,common));
 assert.equal(commonDirOf(linked),common);assert(reviewStateDir(linked).startsWith(common+path.sep));
 const previous={schema:'asc-review-origin/v1',sessionId:'0123abcd-session',createdAt:5000,base:'main',issue:1};fs.mkdirSync(path.join(common,'asc-review'),{recursive:true});fs.writeFileSync(path.join(common,'asc-review','origin.json'),JSON.stringify(previous));
 const current=recordOrigin(linked,{base:'main',issue:2,sessionId:previous.sessionId,now:7000});assert.equal(originBoundary(linked,current),5000,'the earlier worktree boundary survives the physical CR path');
 const result=await hostReview(f,linked,path.join(f.root,'review-cr'));assert.equal(result.status,'completed',result.error);
 assert.equal(result.gitCommonDir,common);assert.equal(openChain(linked).medium,1);
},{mayskip:true}));

Then(...nodeTest('#2324: independent processes publish High-only and Medium-only findings together and the next worktree must carry both',undefined,async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');
 const common=path.join(f.repo,'.git'),targetHead=git(f.repo,'rev-parse','HEAD'),scopeBase=git(f.repo,'merge-base','main','HEAD');
 const module=new URL('../src/review-ledger.mjs',__origUrl).href;
 const ready=[path.join(f.root,'publish-high'),path.join(f.root,'publish-medium')];
 const reviews=[{high:1,medium:0},{high:0,medium:1}].map(({high,medium},index)=>{
  const dir=path.join(f.root,`original-${index}`),result=`ASC-REVIEW high=${high} medium=${medium} low=0\n`;
  return {dir,scopeBase,targetHead,committedOnly:true,files:[path.join(dir,'status.json')],statusSha256:[sha256(dir)],high,medium,results:[result]};
 });
 // Both independent processes stop at the real publication boundary, after writing their expected record and pending file.
 const script=`import fs from 'node:fs';import {recordReview} from ${JSON.stringify(module)};
const [record,own,other]=process.argv.slice(1),rename=fs.renameSync;
fs.renameSync=(from,to)=>{${publishSource('own',"'ready'",{rename:'rename'})};${waitSource({file:'other',what:'the other publisher did not reach the same boundary'})};return rename(from,to);};
recordReview(JSON.parse(record));`;
 // #2449: the other publisher's pid is not known inside a publisher; one that fails stops the other, which would
 // otherwise wait for it up to the bound.
 const started=[];
 await Promise.all(reviews.map((review,index)=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['--input-type=module','-e',script,JSON.stringify({commonDir:common,branch:'feature',review}),ready[index],ready[1-index]],{stdio:['ignore','ignore','pipe']});started.push(child);
  let stderr='';child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{stderr+=chunk;});child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error(stderr||`publisher exited ${code}`)));
 }).catch(error=>{for(const other of started)other.kill('SIGKILL');throw error;})));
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
},{mayskip:false}));

Then(...nodeTest('#2324: reviews completing at once each keep their own record; a clean review with no proof resolves nothing; a missing record stops',undefined,async t=>{
 const {recordReview,readLedger,ledgerBranchDir}=await import('../../../src/review-ledger.mjs');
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
},{mayskip:false}));
