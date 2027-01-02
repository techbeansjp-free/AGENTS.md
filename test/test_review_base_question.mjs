// #2399, #2876: a review question left by another branch does not stop the PR's branch mapping (prReviewBranches), on a
// commit now in the merge target or in this PR's own range, whatever tip is given: only open High and Medium stop it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {prReviewBranches,rememberQuestionHead} from '../src/review-ledger.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

function fixture(t){
 const repo=tempDir('asc-base-question-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');git('remote','add','origin','https://github.com/o/r.git');
 const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 let serial=0;
 const question=(branch,head,extra={committedOnly:true})=>rememberQuestionHead(`${repo}/.git`,head,(++serial).toString(16).padStart(64,'0'),branch,{count:1,result:'Q1 reach',...extra});
 // main: chainBase ← other PR merged (mainCommit, as 93b5adf) = tip. The PR's review chain started at chainBase
 // (as aa1aae2); the PR then merged main, so mainCommit is an ancestor of the PR HEAD but not of the chain base.
 const chainBase=commit('chain base');
 git('switch','-q','-c','other-pr');commit('other PR work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge other PR','other-pr');const mainCommit=git('rev-parse','HEAD');
 git('switch','-q','-c','published-topic',chainBase);commit('this PR');
 git('merge','-q','--no-ff','-m','update from main','main');const head=git('rev-parse','HEAD');
 const map=(h=head,baseTip=mainCommit)=>prReviewBranches(repo,'o/r','published-topic',{head:h,base:chainBase,baseTip});
 return {repo,git,commit,question,map,chainBase,mainCommit,head};
}

test('#2876 table: another branch\'s question stops no branch mapping, on a merge target commit or in this PR range',t=>{
 const rows=[
  ['the owner branch was deleted after its review of a main commit',f=>{f.git('branch','-q','proof-topic',f.mainCommit);f.question('proof-topic',f.mainCommit);f.git('branch','-q','-D','proof-topic');}],
  ['the owner branch still points at the main commit it reviewed',f=>{f.git('branch','-q','proof-topic',f.mainCommit);f.question('proof-topic',f.mainCommit);}],
  ['a commit of this PR reviewed under another, deleted name',f=>{f.git('branch','-q','side-topic',f.head);f.question('side-topic',f.head);f.git('branch','-q','-D','side-topic');}],
  ['the other name still points into this PR',f=>{f.git('branch','-q','side-topic',f.head);f.question('side-topic',f.head);}],
  ['an owner whose tip is in this PR range',f=>{f.git('branch','-q','side-topic',f.mainCommit);f.question('side-topic',f.mainCommit);f.git('branch','-q','-f','side-topic',f.head);}],
  ['a review of uncommitted content',f=>f.question('gone-topic',f.head,{committedOnly:false})],
 ];
 for(const [name,arrange] of rows){
  const f=fixture(t);arrange(f);
  for(const tip of [f.mainCommit,null,f.chainBase,'f'.repeat(40)])assert.deepEqual(f.map(f.head,tip).branches,['published-topic'],`${name}: tip ${tip}`);
 }
});
