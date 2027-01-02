// #2885: merge-check of a PR reads only the review records of the PR's chain and those its judgement needs; a review of
// another branch writing its record in another worktree meanwhile neither stops nor slows it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
import {openChain,reviewStateDir} from '../src/review-run.mjs';
import {gitPath,linkedReviewStateDir,otherBranchRun} from '../src/review-record.mjs';
import {concurrentRetry,loadReviewStatus,SPLIT_INDEX_FILE,SPLIT_PLAN_FILE} from '../src/review-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {openRecord} from '../src/merge-check.mjs';
import {git,setup,splitSetup,INITIAL,CLEAN,SPLIT_LINES,hostReview,stateOf} from './helpers/review-run-fixtures.mjs';

const countWaits=t=>{const waits=[];t.mock.method(concurrentRetry,'sleep',ms=>{waits.push(ms);});return waits;};

/** feature owes a Medium; worktree `other` (branch other) holds a split review that is still running (no split.json yet). */
async function runningSplitElsewhere(t){
 const f=splitSetup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const own=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,own)).status,'completed');
 const other=path.join(f.root,'other');git(f.repo,'worktree','add','-q','-b','other',other,'feature');
 const first=path.join(reviewStateDir(other),'001','review');
 assert.equal((await hostReview(f,other,first,'other 初回')).status,'completed');
 // A re-check of it, split as well, whose parts are still being written: its split.json is not there yet.
 for(const name of ['p','q','r','s','u'])fs.writeFileSync(path.join(other,'lib',`${name}.mjs`),SPLIT_LINES(name,60));
 git(other,'add','.');git(other,'commit','-qm','fix');
 f.review(CLEAN);const root=path.join(reviewStateDir(other),'002','review');
 const done=await hostReview(f,other,root,'other 再確認',['--previous-review',first]);assert.equal(done.status,'completed',done.stopped);assert(done.split?.count>=2,'the other re-check was split');
 fs.unlinkSync(path.join(root,SPLIT_INDEX_FILE));
 return {f,own,other,root};
}

/** A read of a part's status.json of the other review (the `at`-th one on, at most `times` times) rewrites it first, as a
 * running part publishes its progress (same content, other bytes). */
function rewritingParts(t,root,{part=/part-\d{2}/,at=1,times=Infinity}={}){
 const read=fs.readFileSync;let reads=0,writes=0;
 t.mock.method(fs,'readFileSync',(file,...rest)=>{
  const name=String(file);
  if(name.startsWith(root+path.sep)&&name.endsWith(`${path.sep}status.json`)&&part.test(name)&&++reads>=at&&writes<times){
   const record=JSON.parse(read.call(fs,file,'utf8'));
   fs.writeFileSync(file,writes++%2?JSON.stringify(record,null,2)+'\n':JSON.stringify(record)+'\n');
  }
  return read.call(fs,file,...rest);
 });
 return ()=>writes;
}

// Before #2885 the first case stopped with the message of PR #2873 ("…/part-02/status.json: the retained review evidence
// changed during validation"), the others with "has a record that cannot be trusted": the running re-check of another
// branch (its parts not yet joined by split.json) was judged in full and read as a record whose owner cannot be told. Now
// its part-02 is read too few times for the first writer to reach its 6th read: that case only shows the old stop is gone.
test('#2885: given a split re-check of another branch writing its parts in another worktree, when merge-check reads the open findings of the PR branch, then it neither stops nor reads again',async t=>{
 const {f,own,root}=await runningSplitElsewhere(t);
 const statuses=loadReviewStatus([own]).map(entry=>entry.status),owed=openRecord([f.repo],statuses,[],{prBranch:'feature'})?.medium;
 assert(owed>=1,'feature owes its Medium findings');
 for(const writer of [{part:/part-02/,at:6,times:1},{part:/part-02/,at:2,times:1},{}]){
  const waits=countWaits(t),writes=rewritingParts(t,root,writer);
  const open=openRecord([f.repo],statuses,[],{prBranch:'feature'});
  assert.equal(open?.medium,owed,'what feature owes is still found');
  assert.deepEqual(waits,[],'an unrelated record is not a reason to read again');
  if(writer.at!==6)assert(writes()>0,'the other review wrote its record during the judgement');
  t.mock.restoreAll();
 }
});

test('#2885: otherBranchRun skips a run only when every record file there names one valid branch none of the PR\'s; any other run is judged in full',t=>{
 const dir=tempDir('asc-other-branch-run-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let n=0;
 const run=files=>{
  const root=path.join(dir,String(++n).padStart(3,'0'));fs.mkdirSync(path.join(root,'review'),{recursive:true});
  for(const [name,text] of Object.entries(files)){const file=path.join(root,'review',name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,typeof text==='string'?text:JSON.stringify(text));}
  return root;
 };
 const skip=(files,branches=['feature'])=>otherBranchRun(run(files),branches);
 assert.equal(skip({'status.json':{branch:'other'}}),true,'a review of another branch');
 assert.equal(skip({[SPLIT_PLAN_FILE]:{branch:'other'},'part-01/status.json':{branch:'other'},'part-02/result.txt':'x'}),true,'a split of another branch still being written');
 assert.equal(skip({[SPLIT_PLAN_FILE]:{branch:'other'},'part-01/status.json':{branch:'other'},[SPLIT_INDEX_FILE]:{status:'completed'}}),true,'an index that names no branch adds no claim');
 assert.equal(skip({'status.json':{branch:'feature'}}),false,'a review of the PR branch');
 assert.equal(skip({'status.json':{branch:'other'}},['feature','other']),false,'a branch merged into the PR branch');
 assert.equal(skip({'status.json':{schema:'old'}}),false,'an old record without a branch');
 assert.equal(skip({'status.json':{branch:null,detachedBranches:[]}}),false,'a detached review');
 assert.equal(skip({'status.json':{branch:'a..b'}}),false,'an invalid branch name');assert.equal(skip({'status.json':{branch:''}}),false,'an empty branch name');
 assert.equal(skip({'status.json':'{"branch":"oth'}),false,'a record read cut off');
 assert.equal(skip({[SPLIT_PLAN_FILE]:{branch:'other'},'part-01/status.json':{branch:'feature'}}),false,'records that name two branches');
 assert.equal(skip({[SPLIT_PLAN_FILE]:{branch:'other'},'part-01/status.json':{schema:'old'}}),false,'a part that names no branch');
 assert.equal(skip({'result.txt':'x'}),false,'no record file');
 assert.equal(otherBranchRun(path.join(dir,'missing'),['feature']),false,'no review directory');
 // A read refused (EACCES) is made by a mock, so it holds on every platform and user (chmod does not refuse a read on
 // Windows, nor for root).
 const unreadable=path.join(run({'status.json':{branch:'other'}}),'review','status.json'),read=fs.readFileSync;
 t.mock.method(fs,'readFileSync',(file,...rest)=>{if(String(file)===unreadable)throw Object.assign(Error(`EACCES: permission denied, open '${unreadable}'`),{code:'EACCES'});return read.call(fs,file,...rest);});
 assert.equal(otherBranchRun(path.dirname(path.dirname(unreadable)),['feature']),false,'a record that cannot be read');
 t.mock.restoreAll();
});

test('#2885: linkedReviewStateDir finds a linked worktree\'s record as Git does, and answers null where the pointers do not say it so',t=>{
 const dir=tempDir('asc-linked-state-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const repo=path.join(dir,'repo'),other=path.join(dir,'other'),second=path.join(dir,'second');
 fs.mkdirSync(repo);git(repo,'init','-q','-b','main');git(repo,'-c','user.email=t@example.com','-c','user.name=t','commit','-q','--allow-empty','-m','base');
 git(repo,'worktree','add','-q','-b','other',other);
 const common=gitPath(repo,['rev-parse','--path-format=absolute','--git-common-dir']);
 assert.equal(linkedReviewStateDir(other,common),reviewStateDir(other),'the same directory Git names');
 assert.equal(linkedReviewStateDir(repo,common),null,'a main worktree (.git is a directory)');
 fs.mkdirSync(second);git(second,'init','-q','-b','main');
 assert.equal(linkedReviewStateDir(other,gitPath(second,['rev-parse','--path-format=absolute','--git-common-dir'])),null,'another repository');
 assert.equal(linkedReviewStateDir(other,null),null,'no common directory');
 const admin=path.dirname(reviewStateDir(other)),back=path.join(admin,'gitdir'),text=fs.readFileSync(back,'utf8');
 fs.writeFileSync(back,path.join(dir,'elsewhere','.git')+'\n');
 assert.equal(linkedReviewStateDir(other,common),null,'a pointer that does not lead back');
 fs.writeFileSync(back,text);fs.writeFileSync(path.join(other,'.git'),'not a pointer\n');
 assert.equal(linkedReviewStateDir(other,common),null,'a .git file that is not a pointer');
});

/** The Git children `run()` starts, counted by a `git` first on PATH that records each call and runs the real one. */
function gitChildren(t,run){
 const dir=tempDir('asc-git-count-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const count=path.join(dir,'count');
 const git=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
 fs.writeFileSync(path.join(dir,'git'),`#!/bin/sh\necho x >> '${count}'\nexec '${git}' "$@"\n`,{mode:0o755});fs.writeFileSync(count,'');
 const before=process.env.PATH;process.env.PATH=`${dir}${path.delimiter}${before}`;
 try{const result=run();return {result,children:fs.readFileSync(count,'utf8').split('\n').filter(Boolean).length};}
 finally{process.env.PATH=before;}
}

/** `others` worktrees of branches of their own, each holding a completed review (a real one, made in the first and copied
 * with its branch) and a split review still running (its plan and a running part, no split.json). */
async function otherWorktrees(t,others){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 const own=path.join(stateOf(f),'001','review');assert.equal((await hostReview(f,f.repo,own)).status,'completed');
 git(f.repo,'branch','after-review');
 let completed=null;
 for(let i=0;i<others;i++){
  const dir=path.join(f.root,`w${i}`),branch=`w${i}`;git(f.repo,'worktree','add','-q','-b',branch,dir,'main');
  const state=reviewStateDir(dir),review=path.join(state,'001','review');
  if(!completed){assert.equal((await hostReview(f,dir,review,'w0 初回')).status,'completed');completed=review;}
  else{
   fs.cpSync(completed,review,{recursive:true});
   const file=path.join(review,'status.json');fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file,'utf8')),branch,targetDirectory:dir,outputDir:review})+'\n');
  }
  const running=path.join(state,'002','review');fs.mkdirSync(path.join(running,'part-01'),{recursive:true});
  fs.writeFileSync(path.join(running,SPLIT_PLAN_FILE),JSON.stringify({schema:'asc-review-split-plan/v1',branch,outputDir:running})+'\n');
  fs.writeFileSync(path.join(running,'part-01','status.json'),JSON.stringify({schema:'asc-host-session/v1',status:'running',branch})+'\n');
 }
 return {f,statuses:loadReviewStatus([own]).map(entry=>entry.status),states:Array.from({length:others},(_,i)=>reviewStateDir(path.join(f.root,`w${i}`)))};
}

test('#2885: with 15 worktrees of other branches (each a completed review and a running split), merge-check\'s read of the PR branch\'s open findings starts no more Git children and judges none of their runs',{skip:process.platform==='win32'},async t=>{
 const measured={};
 for(const others of [0,15]){
  const {f,statuses,states}=await otherWorktrees(t,others),read=fs.readFileSync,judged=[];
  // A run judged in full has its result.txt read; one skipped has only its record files' branch read.
  t.mock.method(fs,'readFileSync',(file,...rest)=>{if(path.basename(String(file))==='result.txt'&&states.some(state=>String(file).startsWith(state+path.sep)))judged.push(String(file));return read.call(fs,file,...rest);});
  const started=performance.now(),{result,children}=gitChildren(t,()=>openRecord([f.repo],statuses,[],{prBranch:'feature'}));
  measured[others]={ms:Math.round(performance.now()-started),children};
  t.mock.restoreAll();
  assert.equal(result?.medium,1,'what feature owes is found');assert.deepEqual(judged,[],'no run of another branch is judged');
 }
 t.diagnostic(`openRecord: ${JSON.stringify(measured)}`);
 assert.equal(measured[15].children,measured[0].children,'no Git child for each worktree of another branch');
});

test('#2885: a run in another worktree that names a branch of this chain is still judged in full, so its record rewritten during the judgement is read again (and one that keeps changing still stops)',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 const other=path.join(f.root,'other');git(f.repo,'worktree','add','-q','-b','other',other,'main');
 fs.mkdirSync(path.join(other,'lib'),{recursive:true});fs.writeFileSync(path.join(other,'lib','other.mjs'),'export const other=1;\n');
 git(other,'add','.');git(other,'commit','-qm','other');
 const otherState=reviewStateDir(other),status=path.join(otherState,'001','review','status.json');
 assert.equal((await hostReview(f,other,path.dirname(status),'other 初回')).status,'completed');
 // `other` is one of this chain's branches (a branch merged into it): its worktree's runs are what the chain owes.
 const rewrite=times=>{
  const read=fs.readdirSync;let reads=0,writes=0;
  t.mock.method(fs,'readdirSync',(dir,...rest)=>{
   if(String(dir)===otherState&&reads++>0&&writes<times){
    // The same record in other bytes than it has now (a writer publishing it again).
    const text=fs.readFileSync(status,'utf8'),record=JSON.parse(text),compact=JSON.stringify(record)+'\n';
    fs.writeFileSync(status,text===compact?JSON.stringify(record,null,2)+'\n':compact);writes++;
   }
   return read(dir,...rest);
  });
  return ()=>writes;
 };
 let waits=countWaits(t),writes=rewrite(1);
 assert(openChain(f.repo,{required:true,branches:['feature','other']})?.medium>=2,'what feature and other owe');
 assert.equal(writes(),1);assert(waits.length>=1,'the change to a record of this chain is read again');
 t.mock.restoreAll();waits=countWaits(t);rewrite(Infinity);
 assert.throws(()=>openChain(f.repo,{required:true,branches:['feature','other']}),/changed during validation/);
 assert.equal(waits.length,3,'each bounded wait once, then the stop');
});
