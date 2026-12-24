// A renamed branch's earlier name made again (a reuse). The stop of the judged branch's own chain is kept, and says
// which names, which Git records and which command; another branch's reused chain does not stop this PR when that
// branch's findings do not reach it (its aliases are then taken whole, so their exclusion only becomes harder).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {prReviewBranches,recordReview,relatedReviewBranches} from '../src/review-ledger.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';

function fixture(t){
 const repo=tempDir('asc-branch-reuse-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');git('config','core.logAllRefUpdates','true');git('remote','add','origin','https://github.com/o/r.git');
 const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 const common=path.join(repo,'.git');let serial=0;
 const findings=(branch,targetHead)=>{const key=(++serial).toString(16).padStart(64,'0');
  return recordReview({commonDir:common,branch,review:{dir:`/reviews/${key}`,targetHead,files:[`/reviews/${key}/status.json`],statusSha256:[key],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true}});};
 const base=commit('base');
 git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','published-topic',base);const head=commit('this PR');
 const map=()=>prReviewBranches(repo,'o/r','published-topic',{head,base,baseTip:tip});
 return {repo,git,findings,base,merged,tip,head,map};
}
const sorted=values=>[...values].sort();
const REUSED=/previously renamed branch name has been reused/;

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

test('the PR branch\'s own chain with a reused name still stops, from either name, and says what to do',t=>{
 const f=fixture(t);
 f.git('branch','feature/x');f.git('branch','-m','feature/x','feature/y');f.git('branch','feature/x');
 for(const seed of ['feature/y','feature/x']){
  const error=(()=>{try{relatedReviewBranches(f.repo,[seed]);}catch(e){return e;}})();
  assert.equal(error?.code,'ASC_CHAIN_UNREADABLE',seed);
  assert.match(error.message,REUSED);
  assert.match(error.message,/rename chain: feature\/x, feature\/y/);
  assert.match(error.message,/existing now: feature\/x, feature\/y/);
  assert.match(error.message,/feature\/y@\{0\}: Branch: renamed refs\/heads\/feature\/x to refs\/heads\/feature\/y/);
  // The name made again (feature/x) is the one to move out of the chain, whichever name was judged.
  assert.match(error.message,/git branch <new-name> feature\/x && git branch -D feature\/x/);
  assert.match(error.message,/move feature\/x out of it/);assert.doesNotMatch(error.message,/git branch -D feature\/y/);
 }
 // A PR of the renamed branch stops as before.
 assert.throws(()=>prReviewBranches(f.repo,'o/r','feature/y',{head:f.head,base:f.base,baseTip:f.tip}),REUSED);
});

test('the printed command resolves the stop and keeps the reused branch\'s work under a name outside the chain',t=>{
 const f=fixture(t);
 f.git('branch','feature/x');f.git('branch','-m','feature/x','feature/y');f.git('switch','-q','-c','feature/x');const work=f.git('rev-parse','HEAD');f.git('switch','-q','main');
 f.git('branch','feature/x-2','feature/x');f.git('branch','-D','feature/x');
 assert.deepEqual(sorted(relatedReviewBranches(f.repo,['feature/y'])),['feature/x','feature/y']);
 assert.deepEqual(relatedReviewBranches(f.repo,['feature/x-2']),['feature/x-2']);
 assert.equal(f.git('rev-parse','feature/x-2'),work);
 // Renaming the reused branch instead joins the new name to the chain, so it does not resolve the stop.
 const g=fixture(t);
 g.git('branch','feature/x');g.git('branch','-m','feature/x','feature/y');g.git('branch','feature/x');g.git('branch','-m','feature/x','feature/x-2');
 assert.throws(()=>relatedReviewBranches(g.repo,['feature/y']),REUSED);
});
