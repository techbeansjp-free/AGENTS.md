// #2398: a review record left by a branch that was merged and then deleted (or never had an upstream) does not stop an
// unrelated PR when its HEAD is in the current tip of the PR's merge target; a record whose HEAD is in this PR's range
// still stops it, and so does one whose containment Git cannot establish.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {mergedPrBranchOf} from '../src/merge-check.mjs';
import {prReviewBranches,recordReview,rememberQuestionHead} from '../src/review-ledger.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';

function fixture(t){
 const repo=tempDir('asc-merged-branch-ledger-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');git('remote','add','origin','https://github.com/o/r.git');
 const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 const common=path.join(repo,'.git');let serial=0;
 const findings=(branch,targetHead,extra={})=>{const key=(++serial).toString(16).padStart(64,'0');
  return recordReview({commonDir:common,branch,review:{dir:`/reviews/${key}`,targetHead,files:[`/reviews/${key}/status.json`],statusSha256:[key],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true,...extra}});};
 const question=(branch,head,extra={committedOnly:true})=>rememberQuestionHead(common,head,(++serial).toString(16).padStart(64,'0'),branch,{count:1,result:'Q1 reach',...extra});
 const map=(head,base,baseTip,mergedPrBranch)=>prReviewBranches(repo,'o/r','published-topic',{head,base,baseTip,mergedPrBranch});
 const unknown=what=>error=>error.code==='ASC_CHAIN_UNREADABLE'&&error.message.includes(what)&&error.message.includes('mapping is unknown');
 // main: base ← (merge of merged-topic) = tip; the PR branch started at base, before merged-topic was merged.
 const base=commit('base');
 git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','published-topic',base);const head=commit('this PR');
 return {repo,git,commit,findings,question,map,unknown,base,merged,tip,head};
}

test('#2398 table: open findings of an unmapped branch are judged by the current merge target tip and this PR range',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged);f.git('branch','-q','-D','merged-topic');
 // Old behaviour, and still without the tip: a deleted branch's findings stop an unrelated PR.
 assert.throws(()=>f.map(f.head,f.base),f.unknown('open findings'),'no merge target tip: the ownership is unknown');
 assert.throws(()=>f.map(f.head,f.base,f.base),f.unknown('open findings'),'the old merge base does not contain the merged work');
 assert.throws(()=>f.map(f.head,f.base,'f'.repeat(40)),f.unknown('open findings'),'a tip Git does not have cannot establish containment');
 // Criterion 1: the deleted branch's reviewed HEAD is in the merge target's current tip.
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
 // A local branch without upstream at the merged HEAD is the same case.
 f.git('branch','-q','merged-topic',f.merged);
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
});

test('#2398: findings whose HEAD is in this PR range still stop it (criterion 2)',t=>{
 const f=fixture(t);
 f.git('switch','-q','-c','side-topic',f.head);const inRange=f.commit('reviewed under another name');
 f.git('switch','-q','published-topic');f.git('merge','-q','--ff-only','side-topic');const head=f.commit('later PR commit');
 f.findings('side-topic',inRange);f.git('branch','-q','-D','side-topic');
 assert.throws(()=>f.map(head,f.base,f.tip),f.unknown('open findings'),'a record on this PR\'s own commits keeps stopping it');
 // One record in the tip does not excuse another of the same branch in the PR range.
 f.findings('side-topic',f.merged);
 assert.throws(()=>f.map(head,f.base,f.tip),f.unknown('open findings'));
});

test('#2398: an unmapped local branch whose tip is in this PR range keeps its merged findings relevant',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged);
 // merged-topic now continues on top of this PR's commits: its owner may be this PR's work under another name.
 f.git('branch','-q','-f','merged-topic',f.head);
 assert.throws(()=>f.map(f.head,f.base,f.tip),f.unknown('open findings'));
 f.git('branch','-q','-f','merged-topic',f.merged);
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
});

test('#2398: a review of uncommitted content is not shown to be in the tip by its HEAD',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged,{committedOnly:false});f.git('branch','-q','-D','merged-topic');
 assert.throws(()=>f.map(f.head,f.base,f.tip),f.unknown('open findings'));
});

test('#2398: review questions of a deleted branch use the current tip, not the old merge base',t=>{
 const f=fixture(t);
 f.question('merged-topic',f.merged);f.git('branch','-q','-D','merged-topic');
 // The PR later merged its target, so the question's HEAD is an ancestor of the PR HEAD but not of the old merge base.
 f.git('merge','-q','--no-ff','-m','update from main','main');const head=f.git('rev-parse','HEAD');
 assert.throws(()=>f.map(head,f.base),f.unknown('review questions'),'without the tip the question looks like this PR\'s');
 assert.deepEqual(f.map(head,f.base,f.tip).branches,['published-topic']);
 assert.throws(()=>f.map('not-a-head',f.base,f.tip),error=>error.code?.startsWith('ASC_CHAIN_'),'an invalid PR HEAD establishes nothing');
 // A question record that does not state its committed scope is not shown to be merged by its HEAD.
 f.question('legacy-topic',f.merged,{});
 assert.throws(()=>f.map(head,f.base,f.tip),f.unknown('review questions'));
 fs.rmSync(path.join(f.repo,'.git','asc-review-open','question-evidence',f.merged),{recursive:true,force:true});
 assert.deepEqual(f.map(head,f.base,f.tip).branches,['published-topic']);
 // A question on this PR's own commit stays relevant.
 f.question('gone-topic',f.head);
 assert.throws(()=>f.map(head,f.base,f.tip),f.unknown('review questions'));
});

// #2419: a merged PR's branch whose local branch is gone left a record of uncommitted content; with the merge confirmed
// on GitHub it no longer stops an unrelated PR, but it still does when the merge is unconfirmed, the record is not that
// PR's (recorded after it merged, or its HEAD not in the PR head), or the record is in this PR's range.
const LATER='2999-01-01T00:00:00Z',EARLIER='2000-01-01T00:00:00Z';
test('#2419 table: a record of uncommitted content of a merged PR branch is judged with the confirmed merged PR',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged,{committedOnly:false});f.git('branch','-q','-D','merged-topic');
 const named=error=>f.unknown('open findings')(error)&&error.message.includes('(merged-topic)');
 const pr=(headSha=f.merged,mergedAt=LATER)=>()=>[{headSha,mergedAt}];
 assert.throws(()=>f.map(f.head,f.base,f.tip),named,'no merge confirmation: stops and names the branch');
 assert.throws(()=>f.map(f.head,f.base,f.tip,()=>[]),named,'no merged PR: stops');
 assert.throws(()=>f.map(f.head,f.base,f.tip,()=>{throw Error('gh failed');}),error=>named(error)&&error.message.includes('gh failed'),'the PRs cannot be read: stops and says why');
 assert.throws(()=>f.map(f.head,f.base,f.base,pr()),named,'the reviewed HEAD is not in the merge target: stops');
 assert.throws(()=>f.map(f.head,f.base,f.tip,pr(f.merged,EARLIER)),named,'recorded after the PR merged (the name was reused): stops');
 assert.throws(()=>f.map(f.head,f.base,f.tip,pr(f.base)),named,'the merged PR head does not contain the reviewed HEAD: stops');
 for(const bad of [[{headSha:'x',mergedAt:LATER}],[{headSha:f.merged,mergedAt:'not a time'}],[{headSha:f.merged}],[null],'merged',true])
  assert.throws(()=>f.map(f.head,f.base,f.tip,()=>bad),named,`an invalid answer ${JSON.stringify(bad)} establishes nothing`);
 const asked=[];
 assert.deepEqual(f.map(f.head,f.base,f.tip,name=>{asked.push(name);return pr()();}).branches,['published-topic']);
 assert.deepEqual(asked,['merged-topic']);
 assert.deepEqual(f.map(f.head,f.base,f.tip,pr(f.tip)).branches,['published-topic'],'a PR head that contains the reviewed HEAD');
});

test('#2419: a confirmed merged PR does not excuse uncommitted records in this PR range',t=>{
 const f=fixture(t);
 f.git('switch','-q','-c','side-topic',f.head);const inRange=f.commit('reviewed under another name');
 f.git('switch','-q','published-topic');f.git('merge','-q','--ff-only','side-topic');const head=f.commit('later PR commit');
 f.findings('side-topic',inRange,{committedOnly:false});f.git('branch','-q','-D','side-topic');
 assert.throws(()=>f.map(head,f.base,f.tip,()=>[{headSha:inRange,mergedAt:LATER}]),error=>f.unknown('open findings')(error)&&error.message.includes('(side-topic)'));
});

test('#2419: review questions of uncommitted content of a merged PR branch use the confirmed merged PR and their time',t=>{
 const f=fixture(t);
 f.question('merged-topic',f.merged,{committedOnly:false});f.git('branch','-q','-D','merged-topic');
 f.git('merge','-q','--no-ff','-m','update from main','main');const head=f.git('rev-parse','HEAD');
 for(const merged of [undefined,()=>[],()=>[{headSha:f.merged,mergedAt:EARLIER}],()=>[{headSha:f.base,mergedAt:LATER}]])
  assert.throws(()=>f.map(head,f.base,f.tip,merged),error=>f.unknown('review questions')(error)&&error.message.includes('(merged-topic)'));
 assert.throws(()=>f.map(head,f.base,f.tip,()=>{throw Error('gh failed');}),error=>f.unknown('review questions')(error)&&error.message.includes('(merged PRs of merged-topic could not be read: gh failed)'),'the PRs cannot be read: stops and says why');
 assert.deepEqual(f.map(head,f.base,f.tip,()=>[{headSha:f.merged,mergedAt:LATER}]).branches,['published-topic']);
});

test('#2419: mergedPrBranchOf reads only merged PRs of the same head branch and repository',()=>{
 const calls=[];
 const reply=pulls=>args=>{calls.push(args);return pulls;};
 const sha='a'.repeat(40),merged={merged_at:'2026-12-19T00:00:00Z',head:{ref:'topic',sha,repo:{full_name:'O/R'}}};
 assert.deepEqual(mergedPrBranchOf(reply([merged]),'o/r','o/r')('topic'),[{headSha:sha,mergedAt:'2026-12-19T00:00:00Z'}]);
 assert.deepEqual(calls[0],['api','repos/o/r/pulls?state=closed&per_page=100&head=o%3Atopic']);
 for(const [pr,why] of [[{...merged,merged_at:null},'closed without merge'],[{...merged,merged_at:''},'empty merge time'],[{...merged,head:{...merged.head,ref:'other'}},'another branch'],
  [{...merged,head:{...merged.head,repo:{full_name:'fork/r'}}},'a fork of the same name'],[{...merged,head:{...merged.head,repo:null}},'no head repository'],[{...merged,head:{...merged.head,sha:'x'}},'no head SHA']])
  assert.deepEqual(mergedPrBranchOf(reply([pr]),'o/r','o/r')('topic'),[],why);
 assert.deepEqual(mergedPrBranchOf(reply([]),'o/r','o/r')('topic'),[]);
 assert.throws(()=>mergedPrBranchOf(reply({message:'x'}),'o/r','o/r')('topic'),/cannot be read/);
 const confirmed=new Map();mergedPrBranchOf(reply([merged]),'o/r','o/r',confirmed)('topic');
 assert.deepEqual([...confirmed],[['topic',[{headSha:sha,mergedAt:'2026-12-19T00:00:00Z'}]]]);
 // Missing or invalid identifiers never match (no '' === '' or undefined comparison), and are rejected before any read.
 calls.length=0;
 for(const [headRepo,name] of [['','topic'],[undefined,'topic'],['o/r',''],['o/r',undefined],['o/r',null]])
  assert.deepEqual(mergedPrBranchOf(reply([{...merged,head:{ref:name,sha,repo:{full_name:headRepo}}}]),'o/r',headRepo)(name),[]);
 assert.equal(calls.length,0,'nothing is read for an invalid identifier');
});
