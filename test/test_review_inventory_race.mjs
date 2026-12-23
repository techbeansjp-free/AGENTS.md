// #2389: a review running in another worktree of the same repository writes its record (a new run directory, its
// status.json rewritten) while this worktree's review-run or merge-check judges its own chain. A record the judgement
// does not depend on (another branch's run) must not stop it; a record it depends on that changes is read again, a few
// times at bounded intervals, and only past that bound does the judgement stop as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openChain,reviewStateDir,reviewRuns,reviewQuestionsAtHead,lightJudgement} from '../src/review-run.mjs';
import {runHostSession} from '../src/host-session.mjs';
import {readInterruptedSplitPlan} from '../src/review-record.mjs';
import {concurrentRetry,retryOnConcurrentChange,retainReviewInventory,verifyRetainedSplitSnapshots,readReviewSplitSnapshot,publishRecord,expandReviewDirs,loadReviewStatus,SPLIT_INDEX_FILE,SPLIT_PLAN_FILE} from '../src/review-evidence.mjs';
import {git,setup,splitSetup,INITIAL,CLEAN,hostReview,stateOf} from './helpers/review-run-fixtures.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

/** The bounded waits fixed by #2389 (0.5s, 1.5s, 3s: at most 3 more reads, 5s in all), stated here, not read from the implementation. */
const DELAYS=[500,1500,3000];
/** Count the bounded waits instead of sleeping them. */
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
  // #2410: one a writer that stopped left empty is named with the way to remove it.
  assert.throws(()=>retryOnConcurrentChange(()=>readReviewSplitSnapshot(dir,new Map())),error=>error instanceof SyntaxError&&error.message.includes(`remove ${path.join(dir,name)}`),name);
  assert.deepEqual(stays,DELAYS,name);t.mock.restoreAll();
  if(name===SPLIT_INDEX_FILE)assert.throws(()=>expandReviewDirs([dir]),error=>error.message.includes(`remove ${path.join(dir,name)}`));
 }
});

// ---- #2410: the rest of #2389 ----

test('#2410 (1): given an output directory that does not allow hard links, when a record that must be new is published, then it is created in place, an existing record is refused (EEXIST) and left as it is, and a failed write leaves nothing that blocks the next writer',t=>{
 const dir=tempDir('asc-publish-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 t.mock.method(fs,'linkSync',()=>{throw Object.assign(Error('EPERM: operation not permitted, link (test)'),{code:'EPERM'});});
 const file=path.join(dir,'result.txt');
 publishRecord(file,'whole\n',{exclusive:true});
 assert.equal(fs.readFileSync(file,'utf8'),'whole\n');assert.deepEqual(fs.readdirSync(dir),['result.txt'],'no temporary file is left');
 assert.throws(()=>publishRecord(file,'second\n',{exclusive:true}),error=>error.code==='EEXIST');
 assert.equal(fs.readFileSync(file,'utf8'),'whole\n','an existing record is not replaced');assert.deepEqual(fs.readdirSync(dir),['result.txt']);
 // #2410 review M2: a publish that fails removes its own empty record, and nothing else blocks the next writer (a
 // reservation an earlier version of this change left is not read). A reader meanwhile sees it empty, never cut off.
 const other=path.join(dir,'split.json');fs.writeFileSync(`${other}.tmp`,'partly');
 const rename=fs.renameSync,seen=[];t.mock.method(fs,'renameSync',(from,to)=>{if(to===other){seen.push(fs.readFileSync(other,'utf8'));if(seen.length===1)throw Object.assign(Error('EIO: i/o error, rename (test)'),{code:'EIO'});}return rename(from,to);});
 assert.throws(()=>publishRecord(other,'{}\n',{exclusive:true}),error=>error.code==='EIO');
 assert.deepEqual(fs.readdirSync(dir).sort(),['result.txt','split.json.tmp'],'neither the empty record nor the temporary file is left');
 publishRecord(other,'{}\n',{exclusive:true});assert.equal(fs.readFileSync(other,'utf8'),'{}\n');assert.deepEqual(seen,['','']);
 fs.renameSync.mock.restore();
 // A rewritten record (status.json) replaces the earlier one whole.
 const status=path.join(dir,'status.json');publishRecord(status,'{"a":1}\n');publishRecord(status,'{"a":2}\n');
 assert.equal(fs.readFileSync(status,'utf8'),'{"a":2}\n');
});

test('#2410 review Q1, M2: where hard links work, a record that must be new is linked into place: one an older ASC creates in place meanwhile is never replaced, and a reservation a stopped writer left does not block it',t=>{
 const dir=tempDir('asc-publish-link-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const link=fs.linkSync,file=path.join(dir,'claim.json');
 t.mock.method(fs,'linkSync',(from,to)=>{if(to===file)fs.writeFileSync(file,'older\n',{flag:'wx'});return link(from,to);});
 assert.throws(()=>publishRecord(file,'newer\n',{exclusive:true}),error=>error.code==='EEXIST');
 assert.equal(fs.readFileSync(file,'utf8'),'older\n');assert.deepEqual(fs.readdirSync(dir),['claim.json']);
 t.mock.restoreAll();const stale=path.join(dir,'other.json');fs.writeFileSync(`${stale}.tmp`,'');
 publishRecord(stale,'{}\n',{exclusive:true});assert.equal(fs.readFileSync(stale,'utf8'),'{}\n');
});

/** In a directory that does not allow hard links (a link fails with EPERM), an older ASC creates `file` in place with 'wx'
 * just before this writer's first operation that would put a record at `file` (create or rename onto it): the moment
 * after any check of this writer that it is absent. */
function olderWriterAt(t,file,text){
 const original={openSync:fs.openSync,linkSync:fs.linkSync,renameSync:fs.renameSync,writeFileSync:fs.writeFileSync};let done=false;
 const older=target=>{if(!done&&target===file){done=true;original.writeFileSync.call(fs,file,text,{flag:'wx'});}};
 t.mock.method(fs,'openSync',(target,...rest)=>{older(target);return original.openSync.call(fs,target,...rest);});
 t.mock.method(fs,'renameSync',(from,to)=>{older(to);return original.renameSync.call(fs,from,to);});
 t.mock.method(fs,'writeFileSync',(target,...rest)=>{older(target);return original.writeFileSync.call(fs,target,...rest);});
 t.mock.method(fs,'linkSync',()=>{throw Object.assign(Error('EPERM: operation not permitted, link (test)'),{code:'EPERM'});});
}

test('#2410 review CodeRabbit: given a directory that does not allow hard links, when an older ASC creates a record that must be new (flag wx) while this one publishes it, then the older record is kept and this writer fails with EEXIST; the same for a claim an older ASC creates meanwhile',async t=>{
 const dir=tempDir('asc-publish-race-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'result.txt');olderWriterAt(t,file,'older\n');
 assert.throws(()=>publishRecord(file,'newer\n',{exclusive:true}),error=>error.code==='EEXIST');
 assert.equal(fs.readFileSync(file,'utf8'),'older\n','the record an older ASC created is not replaced');assert.deepEqual(fs.readdirSync(dir),['result.txt']);
 // This writer first, the older one second: the older one fails (EEXIST), as between two older writers.
 t.mock.restoreAll();t.mock.method(fs,'linkSync',()=>{throw Object.assign(Error('EPERM: operation not permitted, link (test)'),{code:'EPERM'});});
 const second=path.join(dir,'split.json');publishRecord(second,'first\n',{exclusive:true});
 assert.throws(()=>fs.writeFileSync(second,'older\n',{flag:'wx'}),error=>error.code==='EEXIST');assert.equal(fs.readFileSync(second,'utf8'),'first\n');
 // publishLegacyReviewClaim uses the same publication: a claim an older ASC creates meanwhile is kept, and the claim
 // of another branch makes this one fail.
 t.mock.restoreAll();
 const {f,claim}=await claimedLegacyReview(t),{prepareLegacyReviewClaim,publishLegacyReviewClaim}=await import('../src/review-ledger.mjs');
 const record=JSON.parse(fs.readFileSync(claim,'utf8')),older=JSON.stringify({...record,branch:'older'})+'\n';fs.rmSync(claim);
 const prepared=prepareLegacyReviewClaim(f.repo,record);olderWriterAt(t,claim,older);
 assert.throws(()=>publishLegacyReviewClaim(prepared),error=>error.code==='EEXIST');
 assert.equal(fs.readFileSync(claim,'utf8'),older);
});

test('#2410 (1): given hard links refused where the review is written, when host-session runs a review, then it completes',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 t.mock.method(fs,'linkSync',()=>{throw Object.assign(Error('EPERM: operation not permitted, link (test)'),{code:'EPERM'});});
 const state=await hostReview(f,f.repo,path.join(stateOf(f),'001','review'));
 assert.equal(state.status,'completed',state.stopped);assert.equal(fs.statSync(path.join(state.outputDir,state.diff.file)).size,state.diff.bytes);
});

/** A split review whose parts all failed (an unusable Host) and whose index is gone: an interrupted split with its plan. */
async function interruptedSplit(t){
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
 const root=path.join(stateOf(f),'001','review');fs.unlinkSync(path.join(root,'split.json'));
 return {f,root};
}

test('#2410 (2): given a split part whose first status.json was written to its temporary file and never published (the Host stopped), when the record is judged, then the part is one that never started and the plan is retried; other leftovers still stop it',async t=>{
 const {f,root}=await interruptedSplit(t),part=path.join(root,'part-01');
 const reset=leftover=>{fs.rmSync(part,{recursive:true});fs.mkdirSync(part,{mode:0o700});leftover();};
 reset(()=>fs.writeFileSync(path.join(part,'status.json.4242.tmp'),'{"schema":"asc-host-session/v1","status":"runn'));
 const run=reviewRuns(stateOf(f))[0];assert.equal(run.state,'failed',run.problem);assert(run.retryIdentity,'the plan is the way on');
 assert(fs.existsSync(path.join(part,'status.json.4242.tmp')),'the reader leaves the file');
 for(const leftover of [
  ()=>fs.writeFileSync(path.join(part,'result.txt.4242.tmp'),'x'),
  ()=>fs.writeFileSync(path.join(part,'status.json.tmp'),'x'),
  ()=>fs.symlinkSync(path.join(root,'split-plan.json'),path.join(part,'status.json.4242.tmp')),
  ()=>{fs.writeFileSync(path.join(part,'status.json.4242.tmp'),'x');fs.writeFileSync(path.join(part,'result.txt'),'unverified');},
 ]){reset(leftover);assert.notEqual(reviewRuns(stateOf(f))[0].state,'failed',String(leftover));}
 reset(()=>fs.writeFileSync(path.join(part,'status.json.4242.tmp'),''));
 f.review(CLEAN);const retry=await f.run(['--request-file',f.requestFile]);assert.equal(retry.exitCode,0,retry.stdout);assert.equal(openChain(f.repo),null);
});

/** An old review without a recorded branch, owed only through an explicit claim (as #2389 review r0-Q1). */
async function claimedLegacyReview(t){
 const {ledgerBranchDir,legacyReviewClaim}=await import('../src/review-ledger.mjs'),{sha256}=await import('../src/review-evidence.mjs');
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const first=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,first)).status,'completed');
 const file=path.join(first,'status.json'),status=JSON.parse(fs.readFileSync(file,'utf8'));
 delete status.reviewLedger;delete status.branch;const original=JSON.stringify(status)+'\n';fs.writeFileSync(file,original);
 const common=path.dirname(stateOf(f)),ledger=ledgerBranchDir(common,'feature');
 fs.rmSync(ledger,{recursive:true});fs.rmSync(path.join(common,'asc-review-expected',path.basename(ledger)),{recursive:true});
 const hash=sha256(original);assert.equal(openChain(f.repo,{required:true,legacyClaims:[hash]})?.medium,1);
 return {f,hash,legacyReviewClaim,claim:path.join(common,'asc-review-open','legacy-claims',`${hash}.json`)};
}

test('#2410 (3): given a legacy review claim read cut off (an older ASC writing it in place), when the judgement reads it, then it counts as a change and the whole judgement is read again; one that stays cut off still stops, and a missing claim is no change',async t=>{
 const {f,hash,legacyReviewClaim,claim}=await claimedLegacyReview(t),whole=fs.readFileSync(claim);
 fs.writeFileSync(claim,whole.subarray(0,10));
 const waits=[];t.mock.method(concurrentRetry,'sleep',ms=>{waits.push(ms);fs.writeFileSync(claim,whole);});
 const open=openChain(f.repo,{required:true,legacyClaims:[hash]});
 assert.equal(open?.medium,1);assert.deepEqual(open.statusSha256,[hash]);assert.deepEqual(waits,DELAYS.slice(0,1));
 t.mock.restoreAll();const stays=countWaits(t);fs.writeFileSync(claim,whole.subarray(0,10));
 assert.throws(()=>openChain(f.repo,{required:true,legacyClaims:[hash]}));assert.deepEqual(stays,DELAYS);
 // A claim a writer that stopped left cut off is named when it is claimed again; removing it publishes the claim again.
 const {prepareLegacyReviewClaim}=await import('../src/review-ledger.mjs');t.mock.restoreAll();countWaits(t);
 assert.throws(()=>prepareLegacyReviewClaim(f.repo,JSON.parse(whole)),error=>error.message.includes(claim));
 fs.rmSync(claim);assert.equal(openChain(f.repo,{required:true,legacyClaims:[hash]})?.medium,1);assert.deepEqual(fs.readFileSync(claim),whole);
 t.mock.restoreAll();const none=countWaits(t);
 assert.equal(retryOnConcurrentChange(()=>legacyReviewClaim(f.repo,'0'.repeat(64)),{failed:owner=>owner===null}),null);assert.deepEqual(none,[]);
});

test('#2410 (3): a legacy review claim is published whole (never written in place)',async t=>{
 const write=fs.writeFileSync,inPlace=[];
 t.mock.method(fs,'writeFileSync',(file,...rest)=>{if(typeof file==='string'&&file.includes(`${path.sep}legacy-claims${path.sep}`)&&file.endsWith('.json'))inPlace.push(file);return write(file,...rest);});
 const {claim}=await claimedLegacyReview(t);assert(fs.existsSync(claim));assert.deepEqual(inPlace,[]);
});

/** The status.json of this worktree's first review read cut off until the first bounded wait (an older ASC rewriting it). */
function tornOwnStatusUntilWait(t,f){
 const status=path.join(stateOf(f),'001','review','status.json'),whole=fs.readFileSync(status),waits=[];
 fs.writeFileSync(status,whole.subarray(0,Math.floor(whole.length/2)));
 t.mock.method(concurrentRetry,'sleep',ms=>{waits.push(ms);fs.writeFileSync(status,whole);});
 return {waits,restore:()=>fs.writeFileSync(status,whole)};
}

test('#2410 (4): given a record the light judgement depends on read cut off once, when the light path judges, then it is read again with new captures and answers (the reads with given captures alone stopped)',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 const head=git(f.repo,'rev-parse','HEAD'),base=git(f.repo,'merge-base','main','HEAD'),stateDir=reviewStateDir(f.repo);
 // Before #2410: openChain and reviewQuestionsAtHead with the caller's captures, no repeat.
 const before=tornOwnStatusUntilWait(t,f);
 assert.throws(()=>{const snapshots=new Map();openChain(f.repo,{stateDir,required:true,head,base,snapshots});reviewQuestionsAtHead(f.repo,head,base,snapshots);});
 before.restore();t.mock.restoreAll();
 const {waits}=tornOwnStatusUntilWait(t,f);
 const judged=lightJudgement(f.repo,{stateDir,head,base});
 assert.equal(judged.open,null);assert.deepEqual(judged.questions,[]);assert(judged.snapshots instanceof Map);assert.deepEqual(waits,DELAYS.slice(0,1));
});

test('#2410 (4): given the review history read cut off once, when review-run reads it (the same HEAD reviewed), then it is read again and the earlier result is given',async t=>{
 const f=setup(t,{file:'docs/guide.md',text:'# guide\n'});fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 const {waits}=tornOwnStatusUntilWait(t,f);
 const result=await f.run([]);
 assert.equal(result.exitCode,0,result.stdout);assert.match(result.stdout,/前回レビュー済み/);assert.equal(f.launches().length,1,'no new review');
 assert.deepEqual(waits,DELAYS.slice(0,1));
});

test('#2410 (5): a split review published by host-session writes no record in place (split.json, split-plan.json, each part)',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(CLEAN);
 const write=fs.writeFileSync,inPlace=[];
 const records=new Set(['status.json','result.txt',SPLIT_INDEX_FILE,SPLIT_PLAN_FILE]);
 t.mock.method(fs,'writeFileSync',(file,...rest)=>{if(typeof file==='string'&&(records.has(path.basename(file))||path.basename(file)==='diff.patch'))inPlace.push(file);return write(file,...rest);});
 const state=await hostReview(f,f.repo,path.join(stateOf(f),'001','review'));
 assert.equal(state.status,'completed');assert(state.split?.count>=2,'the review was split');
 for(const name of [SPLIT_INDEX_FILE,SPLIT_PLAN_FILE,'result.txt'])assert(fs.existsSync(path.join(state.outputDir,name)),name);
 assert.deepEqual(inPlace,[]);
});

// #2429: an interrupted split's plan read inside a judgement (openChain, review-run's runs) no longer reads the Git
// relationships of that judgement (branch, aliases, worktree list: deferred captures) again: the judgement's own outer
// boundary does, after it. Old-new and fault: a deferred capture that changed is no longer refused by the inner read,
// and the caller's outer check still stops on it; a record capture (not deferred) that changed is still refused inside;
// read alone, the plan read checks everything it captured.
test('#2429: given the captures of a judgement, when an interrupted split plan is read in it, then a changed Git relationship is left to the outer boundary, which still stops on it',async t=>{
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const bad=await f.run(['--request-file',f.requestFile],{runHostSession:options=>runHostSession({...options,executable:path.join(f.root,'missing-host'),diffMaxBytes:12000})});assert.equal(bad.exitCode,2,bad.stdout);
 const root=path.join(stateOf(f),'001','review');fs.unlinkSync(path.join(root,'split.json'));
 const parts=fs.readdirSync(root).filter(name=>/^part-\d{2}$/.test(name)).map(name=>path.join(root,name));
 const entries=loadReviewStatus(parts,{allowIncompleteSplit:true}).filter(entry=>entry.status);
 assert(readInterruptedSplitPlan(root,entries),'read alone: the plan of the interrupted split');
 let branch='feature';const changed=new Map();retainReviewInventory(changed,'checkout branch:test',()=>branch,'feature',{deferred:true});branch='other';
 assert(readInterruptedSplitPlan(root,entries,[],changed),'the deferred capture is not read again inside the judgement');
 assert.throws(()=>verifyRetainedSplitSnapshots(changed),/checkout branch:test: the review inventory changed during validation/,'the outer boundary stops on it');
 let names='["001"]';const records=new Map();retainReviewInventory(records,'review runs:test',()=>names,'["001"]');names='["001","002"]';
 assert.equal(readInterruptedSplitPlan(root,entries,[],records),null,'a changed record capture is still refused inside');
});
