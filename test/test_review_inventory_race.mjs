// #2389: a review running in another worktree of the same repository writes its record (a new run directory, its
// status.json rewritten) while this worktree's review-run or merge-check judges its own chain. A record the judgement
// does not depend on (another branch's run) must not stop it; a record it depends on that changes is read again, a few
// times at bounded intervals, and only past that bound does the judgement stop as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openChain,reviewStateDir} from '../src/review-run.mjs';
import {concurrentRetry,retryOnConcurrentChange,retainReviewInventory,verifyRetainedSplitSnapshots,readReviewSplitSnapshot,SPLIT_INDEX_FILE,SPLIT_PLAN_FILE} from '../src/review-evidence.mjs';
import {git,setup,INITIAL,hostReview,stateOf} from './helpers/review-run-fixtures.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

/** Count the bounded waits instead of sleeping them. */
/** The bounded waits fixed by #2389 (0.5s, 1.5s, 3s: at most 3 more reads, 5s in all), stated here, not read from the implementation. */
const DELAYS=[500,1500,3000];
const countWaits=t=>{const waits=[];t.mock.method(concurrentRetry,'sleep',ms=>{waits.push(ms);});return waits;};

/** feature (f.repo) owes a Medium; another worktree on branch `other` holds a completed review of its own. */
async function twoWorktrees(t){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 const other=path.join(f.root,'other');git(f.repo,'worktree','add','-q','-b','other',other,'main');
 fs.mkdirSync(path.join(other,'lib'),{recursive:true});fs.writeFileSync(path.join(other,'lib','other.mjs'),'export const other=1;\n');
 git(other,'add','.');git(other,'commit','-qm','other');
 const otherState=reviewStateDir(other);
 assert.equal((await hostReview(f,other,path.join(otherState,'001','review'),'other 初回')).status,'completed');
 return {f,other,otherState};
}

/**
 * Every read of the other worktree's record after the first writes to it as a running review of branch `other` does: a
 * new run directory published whole, and the status.json of its existing run rewritten (same content, other bytes).
 */
function otherBranchWriter(t,otherState){
 const read=fs.readdirSync,source=path.join(otherState,'001');let reads=0,writes=0,next=2;
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  if(String(dir)===otherState&&reads++>0){
   const staging=path.join(otherState,`.staging-${next}`);fs.cpSync(source,staging,{recursive:true});
   fs.renameSync(staging,path.join(otherState,String(next++).padStart(3,'0')));
   const status=path.join(source,'review','status.json'),record=JSON.parse(fs.readFileSync(status,'utf8'));
   fs.writeFileSync(status,writes++%2?JSON.stringify(record,null,2)+'\n':JSON.stringify(record)+'\n');
  }
  return read(dir,...rest);
 });
 return ()=>writes;
}

test('#2389: given a review of another branch writing its record in another worktree, when openChain judges this branch during it, then the judgement is not stopped and not repeated',async t=>{
 const {f,otherState}=await twoWorktrees(t),waits=countWaits(t),writes=otherBranchWriter(t,otherState);
 const open=openChain(f.repo,{required:true});
 assert(writes()>0,'the other worktree wrote its record during the judgement');
 assert.equal(open?.medium,1,'what feature owes is still found');
 assert.deepEqual(waits,[],'an unrelated record is not a reason to read again');
 t.mock.restoreAll();assert(openChain(path.join(f.root,'other'),{required:true})?.medium>=1,'the other branch still owes its own Medium');
});

/** Each read of this worktree's own record (one the judgement depends on) after the first adds a run directory, `times` times. */
function ownRecordWriter(t,state,times){
 const read=fs.readdirSync;let reads=0,writes=0;
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  if(String(dir)===state&&reads++>0&&writes<times)fs.mkdirSync(path.join(state,String(2+writes++).padStart(3,'0')));
  return read(dir,...rest);
 });
 return ()=>writes;
}

test('#2389: given a review of another branch writing its record in another worktree, when merge-check reads the open findings of the PR branch during it, then it is not stopped',async t=>{
 const {openRecord}=await import('../src/merge-check.mjs'),{loadReviewStatus}=await import('../src/review-evidence.mjs');
 const {f,otherState}=await twoWorktrees(t),statuses=loadReviewStatus([path.join(stateOf(f),'001','review')]).map(entry=>entry.status);
 const waits=countWaits(t),writes=otherBranchWriter(t,otherState);
 const open=openRecord([f.repo],statuses,[],{prBranch:'feature'});
 assert(writes()>0);assert.equal(open?.medium,1);assert.deepEqual(waits,[]);
});

test('#2389: given the own record of this branch, when it changes once during the judgement, then the whole judgement is read again and answers from the record as it is now',async t=>{
 const {f}=await twoWorktrees(t),waits=countWaits(t),writes=ownRecordWriter(t,stateOf(f),1);
 const open=openChain(f.repo,{required:true});
 assert.equal(writes(),1);assert.deepEqual(waits,DELAYS.slice(0,1),'read again once');assert.equal(open?.medium,1);
});

test('#2389: given a record this judgement depends on that keeps changing, when the bound of reads is reached, then it stops as before (never answers from changed captures)',async t=>{
 const {f}=await twoWorktrees(t),waits=countWaits(t);ownRecordWriter(t,stateOf(f),Infinity);
 assert.throws(()=>openChain(f.repo,{required:true}),/review inventory changed during validation/);
 assert.deepEqual(waits,DELAYS,'each bounded wait once, then the stop');
});

test('#2389 review M1: given one judgement that reads a worktree both whole (a worktree of the PR branch) and for what another owes, when nothing changes, then it is not read as a change',async t=>{
 const {f,other}=await twoWorktrees(t),waits=countWaits(t),snapshots=new Map();
 // merge-check reads every worktree mapped to the PR branch whole (openChain non-legacy) in one judgement: here f.repo,
 // which reads `other` for what it owes, and then `other` itself.
 assert.equal(openChain(f.repo,{required:true,branches:['feature'],snapshots})?.medium,1);
 openChain(other,{required:true,branches:['feature'],snapshots});
 verifyRetainedSplitSnapshots(snapshots);assert.deepEqual(waits,[]);
});

test('#2389 review r0-Q1: given a legacy review claimed in this judgement, when a change makes the whole judgement read again after the claim was published, then the second reading takes the published claim and answers',async t=>{
 const {ledgerBranchDir,legacyReviewClaim}=await import('../src/review-ledger.mjs'),{sha256}=await import('../src/review-evidence.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 // An old review without a recorded branch, and no ledger: it is owed only through an explicit claim.
 const file=path.join(first,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 delete status.reviewLedger;delete status.branch;const original=JSON.stringify(status)+'\n';fs.writeFileSync(file,original);
 const common=path.dirname(stateOf(f)),ledger=ledgerBranchDir(common,'feature');
 fs.rmSync(ledger,{recursive:true});fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledger)),{recursive:true});
 const hash=sha256(original),waits=countWaits(t),state=stateOf(f),list=fs.readdirSync;let made=false;
 // The ledger is read after the claim is published: a run directory added then changes the record the judgement holds.
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  if(!made&&String(dir).startsWith(path.join(common,'asc-review-open'))&&legacyReviewClaim(f.repo,hash)==='feature'){made=true;fs.mkdirSync(path.join(state,'002'));}
  return list(dir,...rest);
 });
 const open=openChain(f.repo,{required:true,legacyClaims:[hash]});
 assert(made,'the change came after the claim was published');assert.equal(waits.length,1,'read again once');
 assert.equal(open?.medium,1);assert.deepEqual(open.statusSha256,[hash]);assert.equal(legacyReviewClaim(f.repo,hash),'feature');
});

test('#2389: the bounded waits are the ones fixed by #2389',()=>{assert.deepEqual(concurrentRetry.delays,DELAYS);});

test('#2389: retryOnConcurrentChange repeats only after a change it saw, returns a refusal past the bound, and keeps other errors and answers as they are',t=>{
 const waits=countWaits(t);let calls=0;
 // No change seen: the answer (also a refusal) and an unrelated error are returned at once.
 assert.equal(retryOnConcurrentChange(()=>{calls++;return {passed:false};},{failed:r=>!r.passed}).passed,false);
 assert.throws(()=>retryOnConcurrentChange(()=>{calls++;throw Error('unrelated');}),/unrelated/);
 assert.equal(calls,2);assert.deepEqual(waits,[]);
 // A change seen and swallowed into a refusal: read again until it holds still.
 let value='a';const snapshots=()=>{const map=new Map();retainReviewInventory(map,'k',()=>value,value);return map;};
 let attempts=0;
 const answer=retryOnConcurrentChange(()=>{attempts++;const map=snapshots();if(attempts<3)value+='x';try{verifyRetainedSplitSnapshots(map);return {passed:true};}catch{return {passed:false};}},{failed:r=>!r.passed});
 assert.equal(answer.passed,true);assert.equal(attempts,3);assert.deepEqual(waits,DELAYS.slice(0,2));
});

/** The status.json of the other worktree's run is read cut off (a review of an older ASC rewriting it in place) `times` times. */
function tornOtherStatus(t,otherState,times){
 const read=fs.readdirSync,status=path.join(otherState,'001','review','status.json'),whole=fs.readFileSync(status);let torn=0;
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  if(String(dir)===otherState)fs.writeFileSync(status,torn++<times?whole.subarray(0,Math.floor(whole.length/2)):whole);
  return read(dir,...rest);
 });
 return ()=>torn;
}

test('#2389 review 003 M1: given the status.json of another branch read cut off mid-write, when openChain judges this branch, then the whole judgement is read again and answers',async t=>{
 const {f,otherState}=await twoWorktrees(t),waits=countWaits(t);tornOtherStatus(t,otherState,1);
 const open=openChain(f.repo,{required:true});
 assert.equal(open?.medium,1,'what feature owes is found once the record is whole');
 assert(waits.length>=1&&waits.length<DELAYS.length+1,'read again within the bound');
});

test('#2389 review 003 M1: given the status.json of another worktree that stays cut off, when the bound of reads is reached, then it still stops as a broken record',async t=>{
 const {f,otherState}=await twoWorktrees(t),waits=countWaits(t);tornOtherStatus(t,otherState,Infinity);
 assert.throws(()=>openChain(f.repo,{required:true}),/not JSON|cannot be trusted|broken/i);
 assert.deepEqual(waits,DELAYS,'each bounded wait once, then the stop');
});

test('#2389 review 003 M1: host-session publishes its records whole (never written in place), so a reader never sees it empty or cut off',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const write=fs.writeFileSync,inPlace=[];
 const records=new Set(['status.json','result.txt',SPLIT_INDEX_FILE,SPLIT_PLAN_FILE]);
 t.mock.method(fs,'writeFileSync',(file,...rest)=>{if(typeof file==='string'&&records.has(path.basename(file)))inPlace.push(file);return write(file,...rest);});
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 assert.deepEqual(inPlace,[]);
});

test('#2389 review 004 N1: given a split index or plan read empty (an older ASC writing it), when it is read, then it counts as a change and the read is repeated within the bound; one that stays empty still stops',t=>{
 const dir=tempDir('asc-split-torn-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const name of [SPLIT_INDEX_FILE,SPLIT_PLAN_FILE]){
  for(const other of [SPLIT_INDEX_FILE,SPLIT_PLAN_FILE])fs.rmSync(path.join(dir,other),{force:true});
  const waits=countWaits(t);let reads=0;fs.writeFileSync(path.join(dir,name),'');
  const answer=retryOnConcurrentChange(()=>{if(reads++===1)fs.writeFileSync(path.join(dir,name),'{}\n');return readReviewSplitSnapshot(dir,new Map());});
  assert(answer,name);assert.equal(reads,2,name);assert.deepEqual(waits,DELAYS.slice(0,1),name);
  t.mock.restoreAll();const stays=countWaits(t);fs.writeFileSync(path.join(dir,name),'');
  assert.throws(()=>retryOnConcurrentChange(()=>readReviewSplitSnapshot(dir,new Map())),SyntaxError,name);
  assert.deepEqual(stays,DELAYS,name);t.mock.restoreAll();
 }
});
