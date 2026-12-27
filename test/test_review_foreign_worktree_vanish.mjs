// #2610: review-run (openChain) reads the records of every worktree of the repository, as each may hold what this chain
// owes. Another session's `git worktree remove` after merging its PR can remove one of them while it is read; a worktree of
// another branch removed meanwhile is absent, not a reason to stop. A worktree whose owner cannot be told (detached), one
// still listed but unreadable, or this chain's own record still stops as before.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {openChain,reviewStateDir} from '../src/review-run.mjs';
import {foreignBranchWorktree,readForeignWorktree,vanishedWorktree} from '../src/review-record.mjs';
import {concurrentRetry,readReviewEvidenceFile,retainReviewInventory,retryOnConcurrentChange,verifyRetainedSplitSnapshots} from '../src/review-evidence.mjs';
import {git,setup,INITIAL,hostReview,stateOf} from './helpers/review-run-fixtures.mjs';

/** feature (f.repo) owes a Medium; worktrees `a` and `b` are on branches of their own (or detached). */
async function worktrees(t,{detached=false}={}){
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 const made={};
 for(const name of ['a','b']){
  const dir=path.join(f.root,name);
  if(detached)git(f.repo,'worktree','add','-q','--detach',dir,'main');else git(f.repo,'worktree','add','-q','-b',name,dir,'main');
  made[name]=dir;
 }
 return {f,...made};
}
/** On the first read of the record of either other worktree, remove the one not read yet (another session cleaning up). */
function removeOtherOnFirstRead(t,f,a,b){
 const read=fs.readdirSync,states=new Map([[reviewStateDir(a),b],[reviewStateDir(b),a]]);let removed=null;
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  const other=states.get(String(dir));
  if(other&&removed===null){removed=other;git(f.repo,'worktree','remove','--force',other);}
  return read(dir,...rest);
 });
 return ()=>removed;
}
const noWaits=t=>t.mock.method(concurrentRetry,'sleep',()=>{});

test('#2610: given another branch\'s worktree removed while openChain reads the worktrees, when this branch is judged, then it is treated as absent and what this branch owes is still found',async t=>{
 const {f,a,b}=await worktrees(t);noWaits(t);const removed=removeOtherOnFirstRead(t,f,a,b);
 const open=openChain(f.repo,{required:true});
 assert(removed(),'another worktree was removed during the judgement');
 assert(!fs.existsSync(removed()));
 assert.equal(open?.medium,1,'what feature owes is still found');
});

test('#2610: given another branch\'s worktree removed in the middle of reading its own record, when this branch is judged, then it is treated as absent',async t=>{
 const {f,b}=await worktrees(t);noWaits(t);
 fs.mkdirSync(path.join(reviewStateDir(b),'001','review'),{recursive:true});fs.writeFileSync(path.join(reviewStateDir(b),'001','review','status.json'),'{}');
 const read=fs.readdirSync,state=reviewStateDir(b);let removed=false;
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  const names=read(dir,...rest);
  if(String(dir)===state&&!removed){removed=true;git(f.repo,'worktree','remove','--force',b);}
  return names;
 });
 const open=openChain(f.repo,{required:true});
 assert(removed);assert.equal(open?.medium,1);
});

test('#2610: given another branch\'s worktree moved (git worktree move) while openChain reads the worktrees, when this branch is judged, then it is not skipped: the judgement is read again and reads it at its new path',async t=>{
 const {f,a,b}=await worktrees(t);
 const waits=[];t.mock.method(concurrentRetry,'sleep',ms=>{waits.push(ms);});
 const read=fs.readdirSync,states=new Map([[reviewStateDir(a),b],[reviewStateDir(b),a]]),after=new Map();let moved=null;
 t.mock.method(fs,'readdirSync',(dir,...rest)=>{
  const other=states.get(String(dir));
  if(moved!==null&&other!==undefined)after.set(String(dir),(after.get(String(dir))??0)+1);
  if(other&&moved===null){moved=other;git(f.repo,'worktree','move',other,`${other}-moved`);}
  return read(dir,...rest);
 });
 const open=openChain(f.repo,{required:true});
 assert(moved);assert.equal(open?.medium,1);
 assert.equal(waits.length,1,'the move is a change: the judgement is read again once');
 assert(after.get(reviewStateDir(`${moved}-moved`))>=1,'the moved worktree is read at its new path');
});

test('#2610: given a detached worktree removed during the judgement, when this branch is judged, then it still stops (whose records it held cannot be told)',async t=>{
 const {f,a,b}=await worktrees(t,{detached:true});noWaits(t);const removed=removeOtherOnFirstRead(t,f,a,b);
 assert.throws(()=>openChain(f.repo,{required:true}),/the review record of .*cannot be found/);
 assert(removed());
});

test('#2610: given another branch\'s worktree still listed whose record cannot be found (its .git broken), when this branch is judged, then it still stops',async t=>{
 const {f,b}=await worktrees(t);noWaits(t);
 fs.writeFileSync(path.join(b,'.git'),'gitdir: /nowhere\n');
 assert.throws(()=>openChain(f.repo,{required:true}),/the review record of .*cannot be found/);
});

test('#2610: given this worktree\'s own record cannot be found, when this branch is judged, then it still stops',async t=>{
 const {a}=await worktrees(t);noWaits(t);
 fs.writeFileSync(path.join(a,'.git'),'gitdir: /nowhere\n');
 assert.throws(()=>openChain(a,{required:true}),/cannot be found/);
});

test('#2610: vanishedWorktree tells removed (gone), moved (its branch at another path), being removed (its .git gone, still listed) and still there; foreignBranchWorktree only names another named branch',async t=>{
 const {f,a,b}=await worktrees(t);
 const entry=dir=>git(f.repo,'worktree','list','--porcelain','-z').split('\0\0').find(record=>record.startsWith('worktree ')&&fs.realpathSync(record.split('\0')[0].slice(9))===fs.realpathSync(dir));
 const entryA=entry(a),entryB=entry(b);
 assert.equal(vanishedWorktree(f.repo,a,entryA),null,'a worktree still there');
 fs.rmSync(path.join(a,'.git'));
 assert.equal(vanishedWorktree(f.repo,a,entryA),'removing','listed, its .git gone');
 git(f.repo,'worktree','remove','--force',b);
 assert.equal(vanishedWorktree(f.repo,b,entryB),'gone');
 const c=path.join(f.root,'c');git(f.repo,'worktree','add','-q','-b','c',c,'main');const entryC=entry(c);
 git(f.repo,'worktree','move',c,path.join(f.root,'c-moved'));
 assert.equal(vanishedWorktree(f.repo,c,entryC),'moved','its branch is listed under another path');
 assert.equal(foreignBranchWorktree('worktree /x\0HEAD 1\0branch refs/heads/other',['feature']),true);
 assert.equal(foreignBranchWorktree('worktree /x\0HEAD 1\0branch refs/heads/feature',['feature']),false);
 assert.equal(foreignBranchWorktree('worktree /x\0HEAD 1\0detached',['feature']),false);
 assert.equal(foreignBranchWorktree('worktree /x\0HEAD 1\0branch refs/heads/other',null),false);
});

test('#2610: readForeignWorktree (merge-check reads each worktree with it too): a read that fails because the worktree is gone is absent; one that fails while it is there stops; captures of a worktree removed before the boundary are a change read again',async t=>{
 const {f,a,b}=await worktrees(t);
 const entry=dir=>git(f.repo,'worktree','list','--porcelain','-z').split('\0\0').find(record=>record.startsWith('worktree ')&&fs.realpathSync(record.split('\0')[0].slice(9))===fs.realpathSync(dir));
 const entryA=entry(a),entryB=entry(b);
 assert.throws(()=>readForeignWorktree(f.repo,a,entryA,new Map(),()=>{throw Error('unreadable');}),/unreadable/,'still there: stops');
 const waits=[];t.mock.method(concurrentRetry,'sleep',ms=>{waits.push(ms);});
 let passes=0;
 const result=retryOnConcurrentChange(()=>{
  const snapshots=new Map();passes++;
  const read=readForeignWorktree(f.repo,b,entryB,snapshots,own=>{
   if(!fs.existsSync(b))throw Error('the record of b cannot be found');
   retainReviewInventory(own,`b:${b}`,()=>{if(!fs.existsSync(b))throw Error('b cannot be read');return 'same';},'same',{deferred:true});
   return 'read';
  });
  if(passes===1)git(f.repo,'worktree','remove','--force',b);
  verifyRetainedSplitSnapshots(snapshots);
  return read;
 });
 assert.equal(passes,2,'the removal before the boundary made the judgement read again');
 assert.equal(waits.length,1);
 assert.equal(result,null,'then the removed worktree is absent');
});

test('#2610 (CodeRabbit on #2619): the worktrees of other branches, each read in its own captures, share the judgement\'s read of the branch aliases: the reads do not grow with their number',async t=>{
 const f=setup(t);fs.writeFileSync(f.requestFile,'原文');f.review(INITIAL);
 assert.equal((await hostReview(f,f.repo,path.join(stateOf(f),'001','review'))).status,'completed');
 const admin=path.join(f.repo,'.git','worktrees');
 const reads=()=>{const read=fs.readdirSync;let n=0;t.mock.method(fs,'readdirSync',(dir,...rest)=>{if(String(dir)===admin)n++;return read(dir,...rest);});assert.equal(openChain(f.repo,{required:true})?.medium,1);t.mock.restoreAll();return n;};
 const counts=[];
 for(const name of ['a','b','c']){git(f.repo,'worktree','add','-q','-b',name,path.join(f.root,name),'main');counts.push(reads());}
 assert.deepEqual(counts,[counts[0],counts[0],counts[0]],JSON.stringify(counts));
});

test('#2610 (CodeRabbit on #2619): a retained evidence file removed between its lstat and its read at the boundary is a change (read again within the bound), not a stop',t=>{
 const f=setup(t),file=path.join(f.root,'evidence.json');fs.writeFileSync(file,'{}');
 const snapshots=new Map();readReviewEvidenceFile(file,snapshots,{allowMissing:true});
 const read=fs.readFileSync;
 t.mock.method(fs,'readFileSync',(target,...rest)=>{if(String(target)===file){fs.rmSync(file);throw Object.assign(Error(`ENOENT: no such file or directory, open '${file}'`),{code:'ENOENT'});}return read(target,...rest);});
 assert.throws(()=>verifyRetainedSplitSnapshots(snapshots),/changed during validation/);
});
