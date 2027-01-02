import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {relatedReviewBranches,reviewWorktreeLocations} from '../src/review-ledger.mjs';
import {verifyRetainedSplitSnapshots} from '../src/review-evidence.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

// #2462: Git writes a branch rename only into the reflog of the new local branch (and HEAD's, when it was checked out).
// The aliases are read from the local branch reflogs and the HEAD reflogs of the main and linked worktrees, not from
// remote-tracking refs or tags.
function fixture(t){
 const root=tempDir('asc-branch-aliases-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const env={...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,'-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',...args],{encoding:'utf8',env});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','core.logAllRefUpdates','true');
 git('commit','--allow-empty','-qm','base');
 return {root,repo,git};
}
const sorted=values=>[...values].sort();
// Count the Git children of the product code: a `git` on PATH that logs its arguments, then runs the real Git.
function countGit(t,root){
 const real=spawnSync(process.platform==='win32'?'where':'which',['git'],{encoding:'utf8'}).stdout.split(/\r?\n/)[0];
 const bin=path.join(root,'bin'),log=path.join(root,'git.log');fs.mkdirSync(bin);
 fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
 const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;t.after(()=>{process.env.PATH=before;});
 // The alias reads only: where the common directory is (rev-parse) is answered once per checkout (source-limits).
 return ()=>{const lines=fs.existsSync(log)?fs.readFileSync(log,'utf8').split('\n').filter(line=>/ (reflog show|for-each-ref) /.test(` ${line} `)):[];fs.rmSync(log,{force:true});return lines;};
}

test('#2462 a chained rename A→B→C is followed from the current name and from each earlier name',t=>{
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','b');f.git('branch','-m','b','c');
 for(const seed of ['a','b','c'])assert.deepEqual(sorted(relatedReviewBranches(f.repo,[seed])),['a','b','c'],seed);
 assert.deepEqual(relatedReviewBranches(f.repo,['main']),['main']);
});

test('#2462 reusing an earlier name of a renamed branch stops, from either name',t=>{
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','b');f.git('branch','-m','b','c');f.git('branch','a');
 for(const seed of ['a','b','c'])assert.throws(()=>relatedReviewBranches(f.repo,[seed]),/previously renamed branch name has been reused/,seed);
 // A rename made while the branch was checked out is found as well.
 const g=fixture(t);g.git('switch','-qc','x');g.git('branch','-m','x','y');g.git('switch','-q','main');g.git('branch','x');
 assert.throws(()=>relatedReviewBranches(g.repo,['x']),/previously renamed branch name has been reused/);
});

test('#2462 after a renamed branch is deleted, a branch made again under either name has no earlier aliases from the branch reflogs',t=>{
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','b');f.git('branch','-D','b');
 f.git('branch','a');assert.deepEqual(relatedReviewBranches(f.repo,['a']),['a']);
 f.git('branch','b');assert.deepEqual(relatedReviewBranches(f.repo,['b']),['b']);
 // Renamed again after it was made again: the new rename is the only alias.
 f.git('branch','-D','a');f.git('branch','-m','b','d');
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['d'])),['b','d']);
 assert.deepEqual(relatedReviewBranches(f.repo,['a']),['a']);
 // A rename made while checked out also stays in HEAD's reflog, which is read as before #2462 (a branch without a
 // reflog of its own has the rename only there). After the renamed branch is deleted, that record still names the alias.
 const g=fixture(t);g.git('switch','-qc','x');g.git('branch','-m','x','y');g.git('switch','-q','main');g.git('branch','-D','y');g.git('branch','x');
 assert.deepEqual(sorted(relatedReviewBranches(g.repo,['x'])),['x','y']);
});

test('#2462 the alias reads do not grow with remote-tracking refs and tags, and one judgement reads them once',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','c');
 const head=f.git('rev-parse','HEAD');
 const read=countGit(t,f.root);
 const once=()=>{
  const snapshots=new Map();
  for(let i=0;i<5;i++)for(const seed of ['c','a'])assert.deepEqual(sorted(relatedReviewBranches(f.repo,[seed],snapshots)),['a','c']);
  assert.deepEqual(relatedReviewBranches(f.repo,['main'],snapshots),['main']);
  // Another place of the same repository (its common directory, as the ledger readers pass it) shares the read.
  assert.deepEqual(sorted(relatedReviewBranches(path.join(f.repo,'.git'),['c'],snapshots)),['a','c']);
  return {calls:read(),snapshots};
 };
 const few=once();
 assert.equal(few.calls.length,2,few.calls.join('\n'));
 assert(few.calls.every(line=>!/(^| )--all( |$)/.test(line)),few.calls.join('\n'));
 const refs=[];for(let i=0;i<300;i++)refs.push(`create refs/remotes/origin/r${i} ${head}`,`create refs/tags/t${i} ${head}`);
 const r=spawnSync('git',['-C',f.repo,'update-ref','--create-reflog','--stdin'],{input:refs.join('\n')+'\n',encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 read();
 const many=once();
 assert.deepEqual(many.calls,few.calls);
 // #2727: a boundary asks Git again only when a file the aliases depend on changed (the answer is kept with their mark).
 for(let i=0;i<2;i++){verifyRetainedSplitSnapshots(many.snapshots);assert.deepEqual(read(),[]);}
 f.git('commit','--allow-empty','-qm','later');
 verifyRetainedSplitSnapshots(many.snapshots);assert.deepEqual(read(),few.calls);
});

// #2727: the answer is kept with a mark of the files it depends on (the reflogs, refs/heads and packed-refs, the
// worktrees with a HEAD, the configuration); each kind of change to them makes the next read ask Git again and gives
// Git's answer, and nothing changed asks Git nothing.
test('#2727 each kind of change the aliases depend on is read again from Git; no change reads nothing',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','c');
 const read=countGit(t,f.root),aliases=seed=>sorted(relatedReviewBranches(f.repo,[seed],new Map()));
 assert.deepEqual(aliases('c'),['a','c']);assert(read().length>0);
 assert.deepEqual(aliases('c'),['a','c']);assert.deepEqual(read(),[],'nothing changed');
 const changes=[
  ['a commit on a branch',()=>f.git('commit','--allow-empty','-qm','x'),'c',['a','c']],
  ['a new branch',()=>f.git('branch','z'),'c',['a','c']],
  ['the earlier name made again',()=>f.git('branch','a'),null,/previously renamed branch name has been reused/],
  ['a deleted branch',()=>f.git('branch','-D','a'),'c',['a','c']],
  ['packed refs',()=>f.git('pack-refs','--all'),'c',['a','c']],
  ['a rename',()=>f.git('branch','-m','c','d'),'d',['a','c','d']],
  ['a linked worktree',()=>f.git('worktree','add','-q','-b','w',path.join(f.root,'linked')),'d',['a','c','d']],
  ['a rename in the linked worktree',()=>{const r=spawnSync('git',['-C',path.join(f.root,'linked'),'branch','-m','w','w2'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);},'w2',['w','w2']],
  ['the configuration',()=>f.git('config','asc.test','1'),'d',['a','c','d']],
 ];
 for(const [name,change,seed,expected] of changes){
  change();read();
  if(seed===null)assert.throws(()=>relatedReviewBranches(f.repo,['c'],new Map()),expected,name);
  else assert.deepEqual(aliases(seed),expected,name);
  assert(read().some(line=>/for-each-ref/.test(line)),`${name}: asked Git again`);
  if(seed!==null){assert.deepEqual(aliases(seed),expected,name);assert.deepEqual(read(),[],`${name}: nothing changed after it`);}
 }
});

test('#2727 where no reflog holds a rename record, the reflog is not read with Git, and the answer is the same',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const f=fixture(t);
 f.git('branch','x');f.git('branch','y');f.git('switch','-qc','z');f.git('commit','--allow-empty','-qm','z');f.git('switch','-q','main');
 const read=countGit(t,f.root);
 assert.deepEqual(relatedReviewBranches(f.repo,['x'],new Map()),['x']);
 const calls=read();
 assert(calls.some(line=>/for-each-ref/.test(line)),calls.join('\n'));
 assert(!calls.some(line=>/reflog show/.test(line)),calls.join('\n'));
 // The first rename record makes Git read the reflog again, and its alias is found.
 f.git('branch','-m','x','x2');read();
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['x2'],new Map())),['x','x2']);
 assert(read().some(line=>/reflog show/.test(line)));
});

test('#2727 (CodeRabbit) the pattern type of a worktree or an include does not change the aliases, so one answer serves every worktree',t=>{
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','b');
 f.git('config','extensions.worktreeConfig','true');
 const linked=path.join(f.root,'linked');f.git('worktree','add','-q','-b','w',linked);
 f.git('-C',linked,'config','--worktree','grep.patternType','fixed');
 const inc=path.join(f.root,'inc.cfg');fs.writeFileSync(inc,'[grep]\n\textendedRegexp = true\n');
 for(const [place,name] of [[linked,'linked, fixed'],[f.repo,'main'],[linked,'linked again']])assert.deepEqual(sorted(relatedReviewBranches(place,['b'],new Map())),['a','b'],name);
 // A setting only in an include file, changed with no file of the mark changed: the same answer, as Git reads it now.
 f.git('config','include.path',inc);fs.writeFileSync(inc,'[grep]\n\tpatternType = perl\n');
 const snapshots=new Map();
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['b'],snapshots)),['a','b']);
 fs.writeFileSync(inc,'[grep]\n\tpatternType = fixed\n');
 verifyRetainedSplitSnapshots(snapshots);
 assert.deepEqual(sorted(relatedReviewBranches(linked,['b'],new Map())),['a','b']);
});

test('#2462 a judgement that reused its alias read still sees a reuse made before its boundary',t=>{
 const f=fixture(t);
 f.git('branch','a');f.git('branch','-m','a','c');
 const snapshots=new Map();
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['c'],snapshots)),['a','c']);
 f.git('branch','a');
 // Reused within the same judgement: the stored read answers, and the boundary reads Git again.
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['c'],snapshots)),['a','c']);
 assert.throws(()=>verifyRetainedSplitSnapshots(snapshots),/changed during validation|previously renamed branch name has been reused/);
 assert.throws(()=>relatedReviewBranches(f.repo,['c'],new Map()),/previously renamed branch name has been reused/);
});

test('#2462 the retained worktree identity names the worktrees of the judged branches and detached ones only',()=>{
 const list=(...records)=>records.map(([name,branch])=>[`worktree ${name}`,'HEAD '+'a'.repeat(40),branch===null?'detached':`branch refs/heads/${branch}`].join('\0')).join('\0\0')+'\0\0';
 const base=list(['/r','main'],['/r/w1','topic'],['/r/w2',null]);
 const same=reviewWorktreeLocations(base,['topic']);
 // Another session adds, removes or switches a worktree of another branch: the identity does not change.
 for(const other of [list(['/r','main'],['/r/w1','topic'],['/r/w2',null],['/r/w3','other']),list(['/r/w1','topic'],['/r/w2',null]),list(['/r','next'],['/r/w1','topic'],['/r/w2',null])])
  assert.equal(reviewWorktreeLocations(other,['topic']),same);
 // A worktree of the judged branch or a detached one added, removed or switched changes it.
 for(const own of [list(['/r','main'],['/r/w2',null]),list(['/r','main'],['/r/w1','topic'],['/r/w2',null],['/r/w4','topic']),list(['/r','main'],['/r/w1','topic'],['/r/w2',null],['/r/w5',null]),list(['/r','topic'],['/r/w1','topic'],['/r/w2',null])])
  assert.notEqual(reviewWorktreeLocations(own,['topic']),same);
 // Branches not known: every worktree.
 assert.notEqual(reviewWorktreeLocations(list(['/r','main'],['/r/w1','topic'],['/r/w2',null],['/r/w3','other'])),reviewWorktreeLocations(base));
});

test('#2462 (CodeRabbit) a branch without its own reflog, renamed while checked out, keeps its earlier name',t=>{
 const f=fixture(t);
 f.git('config','core.logAllRefUpdates','false');f.git('switch','-qc','x');f.git('branch','-m','x','y');
 assert.equal(spawnSync('git',['-C',f.repo,'reflog','exists','refs/heads/y']).status,1,'the branch has no reflog of its own');
 // From either name (review M1: the earlier name is not a live branch).
 for(const seed of ['y','x']){assert.deepEqual(sorted(relatedReviewBranches(f.repo,[seed],new Map())),['x','y'],seed);assert.deepEqual(sorted(relatedReviewBranches(f.repo,[seed])),['x','y'],seed);}
 // A branch without a reflog that was never renamed has no aliases and does not stop.
 f.git('branch','z');assert.deepEqual(relatedReviewBranches(f.repo,['z'],new Map()),['z']);
 // The earlier name made again, now with a reflog of its own: a reuse, from either name.
 f.git('-c','core.logAllRefUpdates=true','branch','x');
 assert.equal(spawnSync('git',['-C',f.repo,'reflog','exists','refs/heads/x']).status,0);
 for(const seed of ['x','y'])assert.throws(()=>relatedReviewBranches(f.repo,[seed],new Map()),/previously renamed branch name has been reused/,seed);
 // (review Q1) The renamed branch gets a reflog of its own only after the rename: the record is still in HEAD's.
 const g=fixture(t);
 g.git('config','core.logAllRefUpdates','false');g.git('switch','-qc','x');g.git('branch','-m','x','y');
 g.git('-c','core.logAllRefUpdates=true','commit','--allow-empty','-qm','later');
 assert.equal(spawnSync('git',['-C',g.repo,'reflog','exists','refs/heads/y']).status,0);
 for(const seed of ['x','y'])assert.deepEqual(sorted(relatedReviewBranches(g.repo,[seed],new Map())),['x','y'],seed);
 // A rename recorded in a linked worktree's HEAD only.
 const h=fixture(t),linked=path.join(h.root,'linked');
 h.git('worktree','add','-q','-b','p',linked);h.git('config','core.logAllRefUpdates','false');
 const lg=(...args)=>{const r=spawnSync('git',['-C',linked,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
 lg('switch','-qc','r');lg('branch','-m','r','s');
 for(const seed of ['r','s'])assert.deepEqual(sorted(relatedReviewBranches(h.repo,[seed],new Map())),['r','s'],seed);
});
