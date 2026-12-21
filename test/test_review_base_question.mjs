// #2399: a review question left by another branch on a commit that is now in the merge target does not stop a PR that
// only merged that target, even when the PR's review chain started from an older merge base; a question whose HEAD is
// only in this PR's range keeps stopping it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {prReviewBranches,questionRecordsInRange,rememberQuestionHead} from '../src/review-ledger.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';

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
 const unknown=error=>error.code==='ASC_CHAIN_UNREADABLE'&&/review questions and its mapping is unknown/.test(error.message);
 const inRange=(baseTip=mainCommit,branches=['published-topic'])=>questionRecordsInRange(repo,head,chainBase,branches,{baseTip}).map(record=>record.head??record);
 return {repo,git,commit,question,map,inRange,unknown,chainBase,mainCommit,head};
}

test('#2399 table: a question of another branch on a merge target commit, with an older chain base',t=>{
 // Each row: where the question's owner branch is when merge-check runs. The question's HEAD is a main commit.
 const rows=[
  ['the owner branch was deleted after its review (the reported case)',f=>f.git('branch','-q','-D','proof-topic')],
  ['the owner branch still points at the main commit it reviewed',()=>{}],
  ['the owner branch went on with commits outside this PR',f=>{f.git('switch','-q','proof-topic');f.commit('later proof work');f.git('switch','-q','published-topic');}],
 ];
 for(const [name,arrange] of rows){
  const f=fixture(t);
  f.git('branch','-q','proof-topic',f.mainCommit);f.question('proof-topic',f.mainCommit);arrange(f);
  // Before #2403 (no merge target tip) the chain base alone made the question look like this PR's; criterion 1.
  assert.throws(()=>f.map(f.head,null),f.unknown,`${name}: without the tip`);
  assert.deepEqual(f.map().branches,['published-topic'],name);
 }
});

test('#2399: a question whose HEAD is only in this PR range keeps stopping it (criterion 2)',t=>{
 const rows=[
  ['a commit of this PR reviewed under another, deleted name',f=>{f.git('branch','-q','side-topic',f.head);return f.head;},f=>f.git('branch','-q','-D','side-topic')],
  ['the other name still points into this PR',f=>{f.git('branch','-q','side-topic',f.head);return f.head;},()=>{}],
  // The question HEAD is in main, but its owner went on into this PR's commits: it may be this PR under another name.
  ['an owner whose tip is in this PR range',f=>{f.git('branch','-q','side-topic',f.mainCommit);return f.mainCommit;},f=>f.git('branch','-q','-f','side-topic',f.head)],
 ];
 for(const [name,place,arrange] of rows){
  const f=fixture(t);
  f.question('side-topic',place(f));arrange(f);
  assert.throws(()=>f.map(),f.unknown,name);
 }
 // The tip of the merge target that does not contain the question's HEAD (the chain base, or a tip Git lacks) changes nothing.
 const f=fixture(t);f.question('gone-topic',f.mainCommit);
 assert.throws(()=>f.map(f.head,f.chainBase),f.unknown,'the chain base given as the tip');
 assert.throws(()=>f.map(f.head,'f'.repeat(40)),f.unknown,'a tip Git does not have');
});

// The PR's own questions and detached ones are selected by questionRecordsInRange (both merge-check paths pass it the tip).
test('#2399 table: questions this PR\'s records select, judged by the merge target tip as well as the chain base',t=>{
 const rows=[
  // [name, record, stops with the tip]
  ['this PR\'s branch reviewed a main commit it merged',f=>f.question('published-topic',f.mainCommit),false],
  ['a detached review of a main commit with no branch association',f=>f.question(null,f.mainCommit),false],
  ['a detached review of a main commit associated with this PR\'s branch',f=>f.question(null,f.mainCommit,{committedOnly:true,detachedBranches:['published-topic']}),false],
  ['this PR\'s branch reviewed its own commit (criterion 2)',f=>f.question('published-topic',f.head),true],
  ['a record without the committed scope is not shown to be merged',f=>f.question('published-topic',f.mainCommit,{}),true],
  ['a review of uncommitted content is not shown to be merged by its HEAD',f=>f.question('published-topic',f.mainCommit,{committedOnly:false}),true],
  ['a legacy record without owner or scope',f=>rememberQuestionHead(`${f.repo}/.git`,f.mainCommit),true],
 ];
 for(const [name,record,stops] of rows){
  const f=fixture(t);record(f);
  const selected=()=>{try{return f.inRange().length>0;}catch(error){if(error.code==='ASC_CHAIN_UNREADABLE')return true;throw error;}};
  assert.equal(selected(),stops,name);
  // Without the tip (or with a tip that does not contain the HEAD) the older chain base alone decides, as before.
  for(const tip of [null,f.chainBase,'f'.repeat(40)]){
   let kept;try{kept=f.inRange(tip).length>0;}catch(error){if(error.code!=='ASC_CHAIN_UNREADABLE')throw error;kept=true;}
   assert.equal(kept,true,`${name}: tip ${tip}`);
  }
 }
});
