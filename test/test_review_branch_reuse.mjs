// A renamed branch's earlier name made again (a reuse). The stop of the judged branch's own chain is kept, and states
// the names, the Git records and each existing branch's tip, upstream, push destination and checkout; another branch's
// reused chain does not stop this PR when that branch's findings do not reach it (its aliases are then taken whole, so
// their exclusion only becomes harder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {DETACHED_LEDGER,prReviewBranches,questionRecordsInRange,readDetachedLedger,recordReview,rememberQuestionHead,relatedReviewBranches} from '../src/review-ledger.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {openChain,reviewStateDir} from '../src/review-run.mjs';
import {git as runGit,setup,INITIAL,CLEAN,hostReview} from './helpers/review-run-fixtures.mjs';

function fixture(t){
 const repo=tempDir('asc-branch-reuse-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');git('config','core.logAllRefUpdates','true');git('remote','add','origin','https://github.com/o/r.git');
 const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 const common=path.join(repo,'.git');let serial=0;
 const findings=(branch,targetHead,extra={})=>{const key=(++serial).toString(16).padStart(64,'0');
  return recordReview({commonDir:common,branch,review:{dir:`/reviews/${key}`,targetHead,files:[`/reviews/${key}/status.json`],statusSha256:[key],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true,...extra}});};
 const question=(head,extra)=>rememberQuestionHead(common,head,(++serial).toString(16).padStart(64,'0'),null,{count:1,result:'Q1 reach',committedOnly:true,...extra});
 const base=commit('base');
 git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','published-topic',base);const head=commit('this PR');
 const map=()=>prReviewBranches(repo,'o/r','published-topic',{head,base,baseTip:tip});
 return {repo,git,commit,findings,question,base,merged,tip,head,map};
}
const sorted=values=>[...values].sort();
const REUSED=/previously renamed branch name has been reused/;
const reuseMessage=(repo,seed)=>{try{relatedReviewBranches(repo,[seed]);}catch(error){return error.message;}assert.fail(seed);};

test('another branch whose earlier name was made again does not stop an unrelated PR its findings do not reach',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged);
 f.git('branch','-m','merged-topic','renamed-topic');f.git('branch','merged-topic',f.merged);
 // That branch's own chain still stops (its records cannot be told apart).
 assert.throws(()=>relatedReviewBranches(f.repo,['renamed-topic']),REUSED);
 assert.deepEqual(f.map().branches,['published-topic']);
 assert.deepEqual(prReviewBranches(f.repo,'o/r','published-topic',{head:f.head,base:f.base,baseTip:f.tip,snapshots:new Map()}).branches,['published-topic']);
});

test('another branch with a reused name still stops the PR when either branch of its chain reaches it',t=>{
 const unknown=error=>error.code==='ASC_CHAIN_UNREADABLE'&&/open findings and its mapping is unknown/.test(error.message);
 // The name made again now points into this PR: its tip is taken with the chain's.
 const f=fixture(t);
 f.findings('merged-topic',f.merged);
 f.git('branch','-m','merged-topic','renamed-topic');f.git('branch','merged-topic',f.head);
 assert.throws(()=>f.map(),unknown);
 // The renamed branch continues on this PR's commits.
 const g=fixture(t);
 g.findings('merged-topic',g.merged);
 g.git('branch','-m','merged-topic','renamed-topic');g.git('branch','merged-topic',g.merged);g.git('branch','-f','renamed-topic',g.head);
 assert.throws(()=>g.map(),unknown);
});

test('the PR branch\'s own chain with a reused name still stops, from either name, and states the facts only',t=>{
 const f=fixture(t);
 f.git('branch','feature/x');f.git('branch','-m','feature/x','feature/y');f.git('branch','feature/x');
 f.git('config','branch.feature/x.remote','origin');f.git('config','branch.feature/x.merge','refs/heads/feature/x');
 f.git('update-ref','refs/remotes/origin/feature/x','feature/x');
 for(const seed of ['feature/y','feature/x']){
  const error=(()=>{try{relatedReviewBranches(f.repo,[seed]);}catch(e){return e;}})();
  assert.equal(error?.code,'ASC_CHAIN_UNREADABLE',seed);
  assert.match(error.message,REUSED);
  assert.match(error.message,/rename chain: feature\/x, feature\/y/);
  assert.match(error.message,/existing now: feature\/x, feature\/y/);
  assert.match(error.message,/feature\/y@\{0\}: Branch: renamed refs\/heads\/feature\/x to refs\/heads\/feature\/y/);
  // Each existing name: its tip, upstream, push destination and checkout. No command, and no side is named.
  const tip=f.git('rev-parse','feature/x');
  assert.ok(error.message.includes(`feature/x at ${tip} (upstream: refs/remotes/origin/feature/x; push: refs/remotes/origin/feature/x; checked out: no)`),error.message);
  assert.ok(error.message.includes(`feature/y at ${f.git('rev-parse','feature/y')} (upstream: none; push: none; checked out: no)`),error.message);
  assert.doesNotMatch(error.message,/branch-move|git branch|keep the|move (?:feature\/x|feature\/y)/);
  assert.match(error.message,/do not tell which existing branch was made again. See "改名したbranchの旧名を作り直した場合" in v05\/USAGE\.md/);
 }
 // A PR of the renamed branch stops as before.
 assert.throws(()=>prReviewBranches(f.repo,'o/r','feature/y',{head:f.head,base:f.base,baseTip:f.tip}),REUSED);
 // A Git that cannot read %(worktreepath) gives the tips, and says the rest was not read (not "none").
 const fake=tempDir('asc-old-git-');t.after(()=>fs.rmSync(fake,{recursive:true,force:true}));
 const realGit=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
 fs.writeFileSync(path.join(fake,'git'),`#!/bin/sh\ncase "$*" in *worktreepath*) exit 129;; esac\nexec '${realGit}' "$@"\n`,{mode:0o755});
 const savedPath=process.env.PATH;process.env.PATH=`${fake}${path.delimiter}${savedPath}`;
 let old;try{old=reuseMessage(f.repo,'feature/y');}finally{process.env.PATH=savedPath;}
 assert.ok(old.includes(`feature/x at ${f.git('rev-parse','feature/x')} (upstream, push and checkout: not read)`),old);
 // More than 6 records (renames done while checked out are in the branch's and HEAD's reflog): the rest are counted.
 const g=fixture(t);
 g.git('switch','-q','-c','r0');for(let i=0;i<4;i++)g.git('branch','-m',`r${i}`,`r${i+1}`);g.git('switch','-q','main');g.git('branch','r0');
 const text=reuseMessage(g.repo,'r4');
 assert.match(text,/; and [1-9]\d* more \(git reflog show\); branches: /,text);
});

test('the plain Git steps of USAGE.md move the reused name out with its settings, and a mistaken move can be undone',t=>{
 // Steps 2-4: copy (settings come too), switch the worktree that has it checked out, delete only at the shown tip.
 const f=fixture(t);
 f.git('branch','feature/x');f.git('branch','-m','feature/x','feature/y');f.git('switch','-q','-c','feature/x');const work=f.commit('made again');
 f.git('config','branch.feature/x.remote','origin');f.git('config','branch.feature/x.merge','refs/heads/feature/x');
 f.git('branch','--copy','feature/x','feature/x-2');f.git('switch','-q','feature/x-2');
 const stale=spawnSync('git',['-C',f.repo,...ISOLATED_GIT_ARGS,'update-ref','-d','refs/heads/feature/x',f.base],{encoding:'utf8',env:isolatedGitEnv()});
 assert.notEqual(stale.status,0,'a tip that is not the current one deletes nothing');assert.equal(f.git('rev-parse','feature/x'),work);
 f.git('update-ref','-d','refs/heads/feature/x',f.git('rev-parse','feature/x-2'));f.git('config','--remove-section','branch.feature/x');
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['feature/y'])),['feature/x','feature/y']);
 assert.deepEqual(relatedReviewBranches(f.repo,['feature/x-2']),['feature/x-2']);
 assert.equal(f.git('rev-parse','feature/x-2'),work);assert.equal(f.git('config','branch.feature/x-2.merge'),'refs/heads/feature/x');
 assert.equal(f.git('symbolic-ref','HEAD'),'refs/heads/feature/x-2');
 // Step 5: a name with no upstream (its PR matched by the name only) is matched to the PR by --set-upstream-to; without
 // it the PR's branch stays the old chain (CodeRabbit on 642ccfd).
 const u=fixture(t);
 u.git('branch','x');u.git('branch','-m','x','y');u.git('switch','-q','-c','x');const made=u.commit('made again');u.git('update-ref','refs/remotes/origin/x',made);
 u.git('branch','--copy','x','x-2');u.git('switch','-q','x-2');u.git('update-ref','-d','refs/heads/x',made);
 const prBranches=()=>sorted(prReviewBranches(u.repo,'o/r','x',{head:made,base:u.base,baseTip:u.tip}).branches);
 assert.deepEqual(prBranches(),['x','y']);
 u.git('branch','--set-upstream-to=origin/x','x-2');assert.deepEqual(prBranches(),['x-2']);
 // Renaming the reused branch instead joins the new name to the chain, so it does not resolve the stop.
 const g=fixture(t);
 g.git('branch','feature/x');g.git('branch','-m','feature/x','feature/y');g.git('branch','feature/x');g.git('branch','-m','feature/x','feature/x-2');
 assert.throws(()=>relatedReviewBranches(g.repo,['feature/y']),REUSED);
 // The renamed side moved by mistake: the name made again alone takes the old name's records. Copying it back brings
 // its reflog (and the rename record) back, so the stop returns; then the name made again is moved.
 const h=fixture(t);
 h.git('branch','x');h.git('branch','-m','x','y');h.git('branch','x');
 h.git('branch','--copy','y','y-2');h.git('update-ref','-d','refs/heads/y',h.git('rev-parse','y'));
 assert.deepEqual(sorted(relatedReviewBranches(h.repo,['x'])),['x','y'],'the name made again now takes the old name\'s records');
 assert.deepEqual(relatedReviewBranches(h.repo,['y-2']),['y-2'],'the moved renamed side takes none of them');
 h.git('branch','--copy','y-2','y');h.git('branch','-D','y-2');
 assert.throws(()=>relatedReviewBranches(h.repo,['y']),REUSED);
 h.git('branch','--copy','x','x-2');h.git('update-ref','-d','refs/heads/x',h.git('rev-parse','x'));
 assert.deepEqual(sorted(relatedReviewBranches(h.repo,['y'])),['x','y']);
 assert.deepEqual(relatedReviewBranches(h.repo,['x-2']),['x-2']);
});

test('a detached review associated with another branch\'s reused chain does not stop the reads of an unrelated branch (review-run, host-session and merge-check alike)',t=>{
 // A detached review whose associated branch was renamed and its name made again, outside this PR.
 const f=fixture(t);
 f.git('switch','-q','-c','side-topic',f.base);const side=f.git('rev-parse','HEAD');f.git('commit','--allow-empty','-m','side');const reviewed=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.question(reviewed,{detachedBranches:['side-topic']});f.findings(DETACHED_LEDGER,reviewed,{detachedBranches:['side-topic']});
 f.git('branch','-m','side-topic','renamed-side');f.git('branch','side-topic',side);
 const branches=['published-topic'];
 // The associated chain is taken whole: it does not meet the judged branch, so the records are not relevant.
 assert.deepEqual(questionRecordsInRange(f.repo,f.head,f.base,branches),[]);
 assert.deepEqual(readDetachedLedger(f.repo,f.head,f.base,branches),[]);
 // Resolved with the USAGE steps (copy the name made again out, delete it at its tip), the answer is the same.
 const g=fixture(t);
 g.git('switch','-q','-c','side-topic',g.base);const sideG=g.git('rev-parse','HEAD');g.git('commit','--allow-empty','-m','side');const reviewedG=g.git('rev-parse','HEAD');g.git('switch','-q','published-topic');
 g.question(reviewedG,{detachedBranches:['side-topic']});g.findings(DETACHED_LEDGER,reviewedG,{detachedBranches:['side-topic']});
 g.git('branch','-m','side-topic','renamed-side');g.git('branch','side-topic',sideG);g.git('branch','--copy','side-topic','side-made');g.git('update-ref','-d','refs/heads/side-topic',sideG);
 assert.deepEqual(questionRecordsInRange(g.repo,g.head,g.base,branches),[]);
 assert.deepEqual(readDetachedLedger(g.repo,g.head,g.base,branches),[]);
 // A detached HEAD on top of the review, pointed at by the name made again: the judged HEAD is on the reused chain
 // itself, so the reads stop (fail closed).
 f.git('switch','-q','--detach',reviewed);f.git('commit','--allow-empty','-m','later');const later=f.git('rev-parse','HEAD');f.git('branch','-f','side-topic',later);
 assert.throws(()=>readDetachedLedger(f.repo,later,f.base,[null]),REUSED);
 assert.throws(()=>questionRecordsInRange(f.repo,later,f.base,[null]),REUSED);
});

test('the stop names no side, even when only the name made again holds a rename record of its own',t=>{
 // CodeRabbit on 54a7baa: x → y with its record only in HEAD's reflog; x made again and renamed to w, whose own reflog
 // holds that later record. w is the one made again, y the renamed branch: both are stated, neither is named.
 const g=fixture(t);
 g.git('config','core.logAllRefUpdates','false');g.git('switch','-qc','x');g.git('branch','-m','x','y');g.git('switch','-q','main');
 g.git('config','core.logAllRefUpdates','true');g.git('branch','x');g.git('branch','-m','x','w');
 for(const seed of ['y','w']){
  const text=reuseMessage(g.repo,seed);
  assert.match(text,/rename chain: w, x, y; existing now: w, y/,seed);assert.match(text,/HEAD@\{\d+\}: Branch: renamed refs\/heads\/x to refs\/heads\/y/,seed);
  for(const name of ['w','y'])assert.match(text,new RegExp(`(?:: |; )${name} at [0-9a-f]{40}`),`${seed}: ${name}`);
  assert.doesNotMatch(text,/move (?:w|y) out|keep (?:w|y)/,seed);
 }
 // The main worktree has y checked out: the stop says where.
 g.git('switch','-q','y');assert.ok(reuseMessage(g.repo,'w').includes(`checked out: ${g.git('rev-parse','--show-toplevel')})`),reuseMessage(g.repo,'w'));
});

test('CodeRabbit on 3fdd3de: another branch\'s reused chain excluded by its destinations is excluded as the same chain without the reuse',t=>{
 // A review of another branch with an open Medium on a commit inside this PR's range; the branch renamed and pushed
 // elsewhere. Its findings are passed over by the destination rule with or without the name made again (the reuse
 // adds no exclusion).
 for(const reuse of [false,true]){
  const f=fixture(t);
  f.git('switch','-q','-c','other',f.base);const reviewed=f.commit('reviewed');f.findings('other',reviewed);
  f.git('switch','-q','-c','in-pr');const head=f.commit('pr');f.git('switch','-q','main');
  f.git('config','branch.in-pr.remote','origin');f.git('config','branch.in-pr.merge','refs/heads/in-pr');
  f.git('branch','-m','other','renamed');f.git('config','branch.renamed.remote','origin');f.git('config','branch.renamed.merge','refs/heads/elsewhere');
  if(reuse){f.git('branch','other',f.base);f.git('config','branch.other.remote','origin');f.git('config','branch.other.merge','refs/heads/elsewhere2');}
  assert.deepEqual(prReviewBranches(f.repo,'o/r','in-pr',{head,base:f.base,baseTip:f.tip}).branches,['in-pr'],String(reuse));
 }
});

test('the open-findings read (openChain) passes over a detached review of another branch\'s reused chain, in the shared ledger and in a worktree record',async t=>{
 // The shared ledger: a detached entry associated with a branch whose name was made again.
 const f=fixture(t);
 f.git('switch','-q','-c','side-topic',f.base);f.git('commit','--allow-empty','-m','side');const reviewed=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.findings(DETACHED_LEDGER,reviewed,{detachedBranches:['side-topic']});
 f.git('branch','-m','side-topic','renamed-side');f.git('branch','side-topic',f.base);
 const options={required:true,branches:['published-topic'],head:f.head,base:f.base};
 assert.equal(openChain(f.repo,options),null);
 // A worktree record: a review run on a detached HEAD of feature, then feature renamed and its name made again.
 const g=setup(t);fs.writeFileSync(g.requestFile,'原文');g.review(INITIAL);
 runGit(g.repo,'checkout','-q','--detach');
 assert.equal((await hostReview(g,g.repo,path.join(reviewStateDir(g.repo),'001','review'))).status,'completed');
 runGit(g.repo,'checkout','-qb','unrelated','main');runGit(g.repo,'commit','--allow-empty','-qm','unrelated');const head=runGit(g.repo,'rev-parse','HEAD');
 assert.equal(openChain(g.repo,{required:true,branches:['feature'],head})?.medium,1,'the detached review is owed by feature');
 runGit(g.repo,'branch','-m','feature','feature-renamed');runGit(g.repo,'branch','feature','main');
 assert.equal(openChain(g.repo,{required:true,branches:['unrelated'],head}),null);
 // The renamed branch's own judgement still stops on the reuse.
 assert.throws(()=>openChain(g.repo,{required:true,branches:['feature-renamed'],head}),REUSED);
 // review-run on the unrelated branch is not stopped by the other branch's reuse.
 // It goes on to the risk check, which needs a review of the change.
 g.review(CLEAN);const run=await g.run([]);assert.doesNotMatch(run.stdout,REUSED);assert.match(run.stdout,/ASC risk-check: path=normal/,run.stdout);
 // Another worktree's record (read as legacyOnly): the detached run is in a linked worktree, judged from the main one.
 const h=setup(t);fs.writeFileSync(h.requestFile,'原文');h.review(INITIAL);
 const linked=path.join(h.root,'linked');runGit(h.repo,'worktree','add','-q','--detach',linked,'feature');
 assert.equal((await hostReview(h,linked,path.join(reviewStateDir(linked),'001','review'))).status,'completed');
 runGit(h.repo,'checkout','-qb','unrelated','main');runGit(h.repo,'commit','--allow-empty','-qm','unrelated');const other=runGit(h.repo,'rev-parse','HEAD');
 assert.equal(openChain(h.repo,{required:true,branches:['feature'],head:other})?.medium,1,'the linked worktree\'s detached review is owed by feature');
 runGit(h.repo,'branch','-m','feature','feature-renamed');runGit(h.repo,'branch','feature','main');
 assert.equal(openChain(h.repo,{required:true,branches:['unrelated'],head:other}),null);
});
