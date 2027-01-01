// #2398: a review record left by a branch that was merged and then deleted (or never had an upstream) does not stop an
// unrelated PR when its HEAD is in the current tip of the PR's merge target; a record whose HEAD is in this PR's range
// still stops it, and so does one whose containment Git cannot establish. (#2434: neither does one outside both.)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tempDir} from './helpers/temp-dir.mjs';
import {mergedPrBranchOf} from '../src/merge-check.mjs';
import {prReviewBranches,recordReview,rememberQuestionHead,patchLog,computeCommitIndex,readCommitIndex,commitPatchFacts,attrSourceIsolates,indexReaches,COMMIT_INDEX_DIR} from '../src/review-ledger.mjs';
import {emptyQuestionRecord,verifyRetainedSplitSnapshots} from '../src/review-evidence.mjs';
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
 const map=(head,base,baseTip,mergedPrBranch,snapshots)=>prReviewBranches(repo,'o/r','published-topic',{head,base,baseTip,mergedPrBranch,snapshots});
 const unknown=what=>error=>error.code==='ASC_CHAIN_UNREADABLE'&&error.message.includes(what)&&error.message.includes('mapping is unknown');
 // main: base ← (merge of merged-topic) = tip; the PR branch started at base, before merged-topic was merged.
 const base=commit('base');
 git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','published-topic',base);const head=commit('this PR');
 return {repo,common,git,commit,findings,question,map,unknown,base,merged,tip,head};
}

test('#2398 table: open findings of an unmapped branch are judged by the current merge target tip and this PR range',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged);f.git('branch','-q','-D','merged-topic');
 // Old behaviour, and still without the tip: a deleted branch's findings stop an unrelated PR.
 assert.throws(()=>f.map(f.head,f.base),f.unknown('open findings'),'no merge target tip: the ownership is unknown');
 // #2434: a reviewed HEAD in neither the given tip nor this PR is not this PR's, whatever the real target holds.
 assert.deepEqual(f.map(f.head,f.base,f.base).branches,['published-topic'],'the old merge base: the merged work is in neither');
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

// #2434: an unpushed local branch (no upstream) with open findings, whose commits neither this PR's HEAD nor its merge
// target contains, does not stop an unrelated PR. It is judged by Git history, not by its upstream. A branch whose
// commits (or an equivalent patch) reach this PR or its merge target, a review of uncommitted content, and history Git
// cannot compare keep stopping it, and the stop names the branch and why.
function unpushed(t){
 const f=fixture(t);
 const change=(file,text=file)=>{fs.writeFileSync(path.join(f.repo,file),`${text}\n`);f.git('add',file);f.git('commit','-q','-m',file);return f.git('rev-parse','HEAD');};
 f.git('switch','-q','-c','wip-topic',f.base);const wip=change('wip.txt');
 f.git('switch','-q','published-topic');
 const named=why=>error=>f.unknown('open findings')(error)&&error.message.includes('(wip-topic)')&&error.message.includes(why);
 return {...f,change,wip,named};
}

test('#2434 reproduction: open findings of an unpushed branch outside this PR and its merge target do not stop it',t=>{
 const f=unpushed(t);
 f.findings('wip-topic',f.wip);
 assert.equal(f.git('for-each-ref','--format=%(upstream)','refs/heads/wip-topic'),'','the branch has no upstream');
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
 // Like a merge into the target (#2398), a copy of the reviewed commit in the merge target is the target's, not this PR's.
 f.git('switch','-q','--detach',f.tip);f.git('cherry-pick',f.wip);const copied=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 assert.deepEqual(f.map(f.head,f.base,copied).branches,['published-topic']);
 // (review M1) It stays the target's after this PR merges that target: only this PR's own commits are compared.
 f.git('switch','-q','--detach',f.head);f.git('merge','-q','--no-ff','-m','update from main',copied);const updated=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 assert.deepEqual(f.map(updated,f.base,copied).branches,['published-topic']);
 // The branch continues after its review: its later commits are not in this PR either.
 f.git('switch','-q','wip-topic');f.change('wip2.txt');f.git('switch','-q','published-topic');
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
 // After its local branch is deleted, its reviewed commit still is in neither.
 f.git('branch','-q','-D','wip-topic');
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
});

test('#2434 counterexamples: open findings of a branch this PR contains keep stopping it, by name',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 const cases=[
  ['this PR merged the branch',()=>{at(f.head);f.git('merge','-q','--no-ff','-m','merge wip','wip-topic');return {head:now()};},'this PR contains its commits'],
  ['this PR continues from the branch',()=>{at(f.wip);f.git('merge','-q','--no-ff','-m','take pr',f.head);return {head:now()};},'this PR contains its commits'],
  ['this PR cherry-picked the reviewed commit',()=>{at(f.head);f.git('cherry-pick',f.wip);return {head:now()};},'equivalent change'],
  ['this PR merged a copy of the reviewed commit made on another base',()=>{at(f.tip);f.git('cherry-pick',f.wip);const copy=now();at(f.head);f.git('merge','-q','--no-ff','-m','merge copy',copy);return {head:now()};},'equivalent change'],
  ['the branch continues on top of this PR',()=>{f.git('branch','-q','-f','wip-topic',f.head);return {restore:()=>f.git('branch','-q','-f','wip-topic',f.wip)};},'this PR contains its commits'],
  ['this PR merged an earlier commit of the branch, not its reviewed HEAD',()=>{at(f.base);const earlier=f.change('early.txt');const later=f.change('late.txt');f.findings('wip-topic',later);at(f.head);f.git('merge','-q','--no-ff','-m','merge early',earlier);return {head:now()};},'this PR contains its commits'],
  ['this PR cherry-picked an earlier commit of the branch',()=>{at(f.base);const earlier=f.change('early.txt');const later=f.change('late.txt');f.findings('wip-topic',later);at(f.head);f.git('cherry-pick',earlier);return {head:now()};},'equivalent change'],
  ['the branch reviewed a commit stacked on this PR',()=>{at(f.head);const stacked=f.change('stacked.txt');at(f.head);const head=f.change('pr2.txt');f.findings('wip-topic',stacked);return {head};},'this PR contains its commits'],
  ['the merge target tip is not in Git',()=>({tip:'f'.repeat(40)}),'Git cannot establish'],
  ['no merge target tip is given',()=>({tip:null}),'Git cannot establish'],
  ['the reviewed commit is not in Git',()=>{f.findings('wip-topic','1'.repeat(40));return {};},'Git cannot establish'],
  ['the review included uncommitted content',()=>{f.findings('wip-topic',f.wip,{committedOnly:false});return {};},'uncommitted content'],
 ];
 const ledger=path.join(f.repo,'.git');
 for(const [why,arrange,reason] of cases){
  for(const dir of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(ledger,dir),{recursive:true,force:true});
  f.findings('wip-topic',f.wip);
  const {head=f.head,tip=f.tip,restore}=arrange();
  f.git('switch','-q','published-topic');
  assert.throws(()=>f.map(head,f.base,tip),f.named(reason),why);
  restore?.();
 }
 // Without the arrangements, the same record passes.
 for(const dir of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(ledger,dir),{recursive:true,force:true});
 f.findings('wip-topic',f.wip);
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
});

// The limit (recorded in the PR): a squash, or a copy edited while applied, carries another patch, and Git history
// cannot tie it to the branch. This pins that it passes, so a change of the limit is seen.
test('#2434 limit: a squashed or edited copy of the branch in this PR is not tied to it',t=>{
 const f=unpushed(t);f.findings('wip-topic',f.wip);
 f.git('switch','-q','--detach',f.head);
 fs.writeFileSync(path.join(f.repo,'wip.txt'),'wip edited\n');f.git('add','wip.txt');f.git('commit','-q','-m','squashed and edited');
 const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 assert.deepEqual(f.map(head,f.base,f.tip).branches,['published-topic']);
});

test('#2434: an empty commit does not tie a branch to this PR by its empty patch',t=>{
 const f=unpushed(t);
 f.git('switch','-q','wip-topic');const empty=f.commit('empty on the branch');f.git('switch','-q','--detach',f.head);f.commit('empty in this PR');
 const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.findings('wip-topic',empty);f.question('wip-topic',empty);
 assert.deepEqual(f.map(head,f.base,f.tip).branches,['published-topic']);
});

test('#2434: review questions of an unpushed branch whose commit this PR cherry-picked keep stopping it',t=>{
 const f=unpushed(t);
 f.question('wip-topic',f.wip);
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic'],'an unrelated question does not stop it');
 // (review M1) A copy this PR took in by merging its target is the target's.
 f.git('switch','-q','--detach',f.tip);f.git('cherry-pick',f.wip);const copied=f.git('rev-parse','HEAD');
 f.git('switch','-q','--detach',f.head);f.git('merge','-q','--no-ff','-m','update from main',copied);const updated=f.git('rev-parse','HEAD');
 f.git('switch','-q','published-topic');
 assert.deepEqual(f.map(updated,f.base,copied).branches,['published-topic']);
 f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');
 assert.throws(()=>f.map(head,f.base,f.tip),error=>f.unknown('review questions')(error)&&error.message.includes('(wip-topic)'));
});

// Findings live in per-branch directories of the ledger, questions beside them.
const clearAll=f=>{for(const dir of ['asc-review-open','asc-review-expected'])fs.rmSync(path.join(f.repo,'.git',dir),{recursive:true,force:true});};
const clearFindings=f=>{
 fs.rmSync(path.join(f.repo,'.git','asc-review-expected'),{recursive:true,force:true});
 const root=path.join(f.repo,'.git','asc-review-open');
 for(const name of fs.readdirSync(root))if(/^[a-f0-9]{32}$/.test(name))fs.rmSync(path.join(root,name),{recursive:true,force:true});
};

// (CodeRabbit) A shallow history hides the commits that tie a branch to this PR: merge-base finds no common commit and
// the patch comparison sees none. Its negative answer is no evidence, so the stop asks for the full history. A complete
// history keeps excluding an unrelated branch, and a record in the merge target stays the target's.
test('#2434: a shallow history does not show that an unpushed branch is unrelated to this PR',t=>{
 const f=unpushed(t);
 f.git('switch','-q','--detach',f.wip);const head=f.change('pr-on-wip.txt');f.git('switch','-q','published-topic');
 f.findings('wip-topic',f.wip);f.question('wip-topic',f.wip);
 assert.throws(()=>f.map(head,f.base,f.tip),f.named('this PR contains its commits'),'complete history: this PR contains the branch');
 const shallow=path.join(f.repo,'.git','shallow');
 fs.writeFileSync(shallow,`${head}\n`);
 assert.throws(()=>f.map(head,f.base,f.tip),f.named('shallow'),'findings: the shallow boundary hides the shared commit');
 clearFindings(f);
 assert.throws(()=>f.map(head,f.base,f.tip),error=>f.unknown('review questions')(error)&&error.message.includes('(wip-topic)')&&error.message.includes('shallow'),'questions: the same');
 fs.rmSync(shallow);
 assert.throws(()=>f.map(head,f.base,f.tip),error=>f.unknown('review questions')(error)&&error.message.includes('(wip-topic)'),'complete history: the question reaches this PR');
});

test('#2434: in a shallow history, a record in the merge target is still the target\'s, and a complete history still excludes an unrelated branch',t=>{
 const f=unpushed(t);
 f.findings('wip-topic',f.merged);f.question('wip-topic',f.merged);
 // A local tip of the branch outside the target could continue into this PR, which a shallow history cannot rule out.
 fs.writeFileSync(path.join(f.repo,'.git','shallow'),`${f.head}\n`);
 assert.throws(()=>f.map(f.head,f.base,f.tip),f.named('shallow'),'the local branch outside the target');
 fs.rmSync(path.join(f.repo,'.git','shallow'));
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic'],'complete history: the branch does not reach this PR');
 f.git('branch','-q','-D','wip-topic');
 fs.writeFileSync(path.join(f.repo,'.git','shallow'),`${f.head}\n`);
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic'],'the merge target contains the reviewed commit');
 f.findings('wip-topic',f.wip);
 assert.throws(()=>f.map(f.head,f.base,f.tip),f.named('shallow'),'outside the target: not shown to be unrelated');
 fs.rmSync(path.join(f.repo,'.git','shallow'));
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic'],'complete history: unrelated');
});

// (CodeRabbit) `git cherry-pick -m <parent> M` copies a merge commit of the branch as one commit carrying the change
// of several commits. No single commit of the branch has that patch, and `--no-merges` leaves M out, so M's change
// against each parent is compared with this PR's commits.
test('#2434: a cherry-pick copy of a merge commit of the branch keeps stopping this PR',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 at(f.base);f.change('side1.txt');f.change('side2.txt');const side=now();
 // (review L1) Each parent's side has two commits, so no single commit carries either copy (-m 1 or -m 2).
 f.git('switch','-q','wip-topic');f.change('wip-more.txt');f.git('merge','-q','--no-ff','-m','merge side',side);const merge=now();
 const after=f.change('after-merge.txt');
 for(const [why,reviewed,parent] of [['the reviewed HEAD is the merge',merge,1],['the merge is below the reviewed HEAD',after,1],['copied against the other parent',merge,2]]){
  clearAll(f);
  at(f.head);f.git('cherry-pick','-m',String(parent),merge);const head=now();f.git('switch','-q','published-topic');
  f.findings('wip-topic',reviewed);
  assert.throws(()=>f.map(head,f.base,f.tip),f.named('equivalent change'),`findings: ${why}`);
  clearFindings(f);
  f.question('wip-topic',reviewed);
  assert.throws(()=>f.map(head,f.base,f.tip),error=>f.unknown('review questions')(error)&&error.message.includes('(wip-topic)'),`questions: ${why}`);
 }
 // The other way: the branch copied a merge of this PR, and its review is of that copy.
 clearAll(f);
 at(f.base);f.change('pr-side1.txt');f.change('pr-side2.txt');const prSide=now();
 at(f.head);f.git('merge','-q','--no-ff','-m','merge into this PR',prSide);const prMerge=now();
 f.git('switch','-q','wip-topic');f.git('cherry-pick','-m','1',prMerge);const copy=now();f.git('switch','-q','published-topic');
 f.findings('wip-topic',copy);
 assert.throws(()=>f.map(prMerge,f.base,f.tip),f.named('equivalent change'),'findings: a merge of this PR copied onto the branch');
 // (CodeRabbit) A merge that takes in the target but resolves a conflict carries its own change: a copy of it stops.
 clearAll(f);
 at(f.tip);const conflicting=f.change('conflict.txt','target');
 f.git('switch','-q','wip-topic');f.change('conflict.txt','wip');
 assert.notEqual(spawnSync('git',['-C',f.repo,...ISOLATED_GIT_ARGS,'merge','-q','--no-ff','-m','resolve',conflicting],{encoding:'utf8',env:isolatedGitEnv()}).status,0,'the merge conflicts');
 fs.writeFileSync(path.join(f.repo,'conflict.txt'),'resolved\n');f.git('add','conflict.txt');f.git('commit','-q','--no-edit');const resolved=now();
 at(f.head);fs.writeFileSync(path.join(f.repo,'conflict.txt'),'wip\n');fs.writeFileSync(path.join(f.repo,'pr-other.txt'),'other\n');f.git('add','conflict.txt','pr-other.txt');f.git('commit','-q','-m','pr adds both');
 f.git('cherry-pick','-m','1',resolved);const resolvedCopy=now();f.git('switch','-q','published-topic');
 f.findings('wip-topic',resolved);
 assert.throws(()=>f.map(resolvedCopy,f.base,conflicting),f.named('equivalent change'),'a copy of the conflict resolution of a merge of the target');
 f.git('branch','-q','-f','wip-topic',copy);
 // (review M1) The change a clean merge takes in from the merge target is the target's, on either side.
 clearAll(f);
 at(f.tip);const mainChange=f.change('main-change.txt');
 f.git('switch','-q','wip-topic');f.git('merge','-q','--no-ff','-m','update the branch from main',mainChange);const branchUpdate=now();
 at(f.head);f.git('cherry-pick',mainChange);const picked=now();f.git('switch','-q','published-topic');
 f.findings('wip-topic',branchUpdate);
 assert.deepEqual(f.map(picked,f.base,mainChange).branches,['published-topic'],'the branch merged the target, this PR picked the same target commit');
 f.git('branch','-q','-f','wip-topic',copy);
 // Without the copy, the same records pass.
 clearAll(f);
 f.findings('wip-topic',after);f.question('wip-topic',merge);
 assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
});

// (CodeRabbit) The patch logs of several merges and parents are joined for one patch-id read: the whole is bounded, not
// only each read, and the bound counts bytes.
test('#2434: the joined patch log is bounded in bytes as a whole',()=>{
 const log=patchLog(10);
 assert.equal(log.add('12345'),true);assert.equal(log.add('12345'),true,'exactly the bound');
 assert.equal(log.add('1'),false,'one byte past the bound in all');
 assert.equal(log.text,'1234512345');
 const multibyte=patchLog(5);
 assert.equal(multibyte.add('あ'),true);assert.equal(multibyte.add('あ'),false,'two 3-byte characters are 6 bytes');
});

// (CodeRabbit) A question record that holds no question under the current rule (#2378) is no question debt: a copy of its
// commit in this PR does not stop it. A real question on the same commit keeps stopping it.
test('#2434: a question record with no question does not stop a PR that copied its commit',t=>{
 const f=unpushed(t);
 const none='ASC-REVIEW high=0 medium=0 low=0 question=0\n';
 assert.equal(emptyQuestionRecord({count:1,result:none}),true);
 f.git('switch','-q','--detach',f.head);f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.question('wip-topic',f.wip,{committedOnly:true,result:none});
 assert.deepEqual(f.map(head,f.base,f.tip).branches,['published-topic']);
 f.question('wip-topic',f.wip);
 assert.throws(()=>f.map(head,f.base,f.tip),error=>f.unknown('review questions')(error)&&error.message.includes('(wip-topic)'));
});

// (CodeRabbit) Recomputing a merge of the target reads no user or system configuration (like host-session), so a merge
// driver configured there does not run during merge-check.
test('#2434: recomputing a merge of the target runs no merge driver of the user configuration',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 at(f.tip);const conflicting=f.change('conflict.txt','target');
 f.git('switch','-q','wip-topic');f.change('conflict.txt','wip');
 assert.notEqual(spawnSync('git',['-C',f.repo,...ISOLATED_GIT_ARGS,'merge','-q','--no-ff','-m','resolve',conflicting],{encoding:'utf8',env:isolatedGitEnv()}).status,0,'the merge conflicts');
 fs.writeFileSync(path.join(f.repo,'conflict.txt'),'resolved\n');f.git('add','conflict.txt');f.git('commit','-q','--no-edit');const resolved=now();
 f.git('switch','-q','published-topic');
 const home=tempDir('asc-merge-driver-home-');t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const slash=file=>file.replaceAll('\\','/'),marker=path.join(home,'driver-ran');
 fs.writeFileSync(path.join(home,'attributes'),'* merge=probe\n');
 fs.writeFileSync(path.join(home,'.gitconfig'),`[core]\n\tattributesFile = ${slash(path.join(home,'attributes'))}\n[merge "probe"]\n\tdriver = touch '${slash(marker)}'; false\n`);
 const saved={HOME:process.env.HOME,XDG_CONFIG_HOME:process.env.XDG_CONFIG_HOME};
 t.after(()=>{for(const [key,value] of Object.entries(saved))if(value===undefined)delete process.env[key];else process.env[key]=value;});
 process.env.HOME=home;delete process.env.XDG_CONFIG_HOME;
 f.findings('wip-topic',resolved);
 assert.deepEqual(f.map(f.head,f.base,conflicting).branches,['published-topic']);
 assert.equal(fs.existsSync(marker),false,'the merge driver of the user configuration did not run');
});

// #2462: the check retains only what decides this PR: its branch and that branch's aliases. A change elsewhere while it
// runs (another session's review, a new or renamed local branch) does not stop it; a change of this PR's branch does.
test('#2462: changes outside the PR branch and its aliases during the check do not stop it; a change of the PR branch does',t=>{
 const f=fixture(t);
 f.findings('merged-topic',f.merged,{committedOnly:false});f.git('branch','-q','-D','merged-topic');
 // mergedPrBranch is read in the middle of the ledger scan: the change is made there, once.
 const during=change=>{let done=false;return ()=>{if(!done){done=true;change();}return [{headSha:f.merged,mergedAt:'2099-01-01T00:00:00Z'}];};};
 const elsewhere=()=>{f.findings('elsewhere',f.merged);f.question('elsewhere',f.merged);f.git('branch','-q','elsewhere',f.base);f.git('branch','-q','-m','elsewhere','elsewhere-renamed');f.git('branch','-q','unrelated',f.base);};
 assert.deepEqual(f.map(f.head,f.base,f.tip,during(elsewhere)).branches,['published-topic']);
 assert.deepEqual(f.map(f.head,f.base,f.tip,during(()=>{})).branches,['published-topic'],'the same check run again after the change passes');
 const own=[()=>f.findings('published-topic',f.head),()=>{f.git('branch','-q','old-name',f.base);f.git('branch','-q','-m','old-name','gone');f.git('branch','-q','-D','gone');f.git('branch','-q','-m','published-topic','renamed-topic');f.git('branch','-q','-m','renamed-topic','published-topic');}];
 assert.throws(()=>f.map(f.head,f.base,f.tip,during(own[0])),/changed/,'a record added to the PR branch during the check stops it');
 assert.throws(()=>f.map(f.head,f.base,f.tip,during(own[1])),/changed/,'a rename of the PR branch during the check stops it');
});

// #2475: the other branches' records are read once, by the scan. The final boundary (verifyRetainedSplitSnapshots of the
// judgement's snapshots) asks again whether any of them now reaches this PR, from the reads it already makes: a change
// that makes one reach this PR stops the check; a change that does not (another session's work) still passes.
test('#2475: after the scan, a change of another branch that reaches this PR stops the boundary; another change does not',t=>{
 // Each case: {setup} before the scan (it may give this PR another HEAD), {change} after it, before the boundary.
 const scanned=(setup=()=>{})=>{
  const f=fixture(t);f.findings('merged-topic',f.merged);const head=setup(f)??f.head,snapshots=new Map();
  assert.deepEqual(f.map(head,f.base,f.tip,undefined,snapshots).branches,['published-topic']);return {f,head,snapshots};
 };
 const reaches={
  'a new record of another branch on this PR HEAD':{change:({f,head})=>f.findings('later-topic',head)},
  'a new record of another branch on a commit this PR carries as a cherry-pick':{
   setup:f=>{fs.writeFileSync(path.join(f.repo,'pr.txt'),'pr\n');f.git('add','pr.txt');const head=f.commit('a change of this PR');
    f.git('switch','-q','-c','copy-topic',f.base);f.git('cherry-pick',head);f.copy=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');f.git('branch','-q','-D','copy-topic');return head;},
   change:({f})=>f.findings('copy-topic',f.copy)},
  'an excluded branch moved onto this PR':{change:({f,head})=>f.git('branch','-q','-f','merged-topic',head)},
  // Excluded at the scan: its only destination is another remote ref of the PR repository.
  'an excluded branch that loses its upstream elsewhere':{
   setup:f=>{f.findings('pushed-topic',f.head);f.git('branch','-q','pushed-topic',f.head);f.git('config','branch.pushed-topic.remote','origin');f.git('config','branch.pushed-topic.merge','refs/heads/pushed-topic');},
   change:({f})=>{f.git('config','--unset','branch.pushed-topic.remote');f.git('config','--unset','branch.pushed-topic.merge');}},
  // Review questions (review M1): their records are retained, the state that excluded their owner is checked again.
  'a question owner that loses its upstream elsewhere':{
   setup:f=>{f.question('asked-topic',f.head);f.git('branch','-q','asked-topic',f.head);f.git('config','branch.asked-topic.remote','origin');f.git('config','branch.asked-topic.merge','refs/heads/asked-topic');},
   change:({f})=>{f.git('config','--unset','branch.asked-topic.remote');f.git('config','--unset','branch.asked-topic.merge');},questions:true},
  'a question owner in the merge target moved onto this PR':{
   setup:f=>{f.question('asked-topic',f.merged);f.git('branch','-q','asked-topic',f.merged);},
   change:({f,head})=>f.git('branch','-q','-f','asked-topic',head),questions:true},
  // Already stopped before #2475: the PR branch's own aliases are retained (#2462).
  'this PR branch renamed through another name (an alias)':{change:({f})=>{f.git('branch','-q','-m','published-topic','renamed-topic');f.git('branch','-q','-m','renamed-topic','published-topic');}},
 };
 for(const [name,{setup,change}] of Object.entries(reaches)){
  const scan=scanned(setup);change(scan);
  assert.throws(()=>verifyRetainedSplitSnapshots(scan.snapshots),/changed during validation/,name);
  // The next run judges the same state at its scan (the alias of the PR branch, with no records, then passes there).
  if(!name.includes('alias'))assert.throws(()=>scan.f.map(scan.head,scan.f.base,scan.f.tip,undefined,new Map()),scan.f.unknown(reaches[name].questions?'review questions':'open findings'),`${name}: the next run stops at its scan`);
 }
 const unrelated={
  'another branch records findings in the merge target':({f})=>f.findings('elsewhere',f.merged),
  'another branch is made, moved and renamed outside this PR':({f})=>{f.git('branch','-q','elsewhere',f.base);f.git('branch','-q','-m','elsewhere','elsewhere-renamed');f.git('branch','-q','-f','elsewhere-renamed',f.tip);},
  'an excluded branch moves within the merge target':({f})=>f.git('branch','-q','-f','merged-topic',f.base),
  'an excluded branch records more findings in the merge target':({f})=>f.findings('merged-topic',f.tip),
 };
 unrelated['a question owner in the merge target moves within it']=({f})=>f.git('branch','-q','-f','asked-topic',f.base);
 for(const [name,change] of Object.entries(unrelated)){
  const scan=scanned(name.startsWith('a question owner')?f=>{f.question('asked-topic',f.merged);f.git('branch','-q','asked-topic',f.merged);}:undefined);change(scan);
  verifyRetainedSplitSnapshots(scan.snapshots);
  assert.deepEqual(scan.f.map(scan.head,scan.f.base,scan.f.tip,undefined,new Map()).branches,['published-topic'],`${name}: the next run passes as well`);
 }
});

test('#2475: a boundary starts the same Git commands, whatever the number of other branches with records',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.split('\n')[0];
 const count=(others,change=()=>{})=>{
  const f=fixture(t),bin=path.join(f.repo,'.git','count-bin'),log=path.join(f.repo,'.git','git.log');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
  // #2831: the first other branch keeps a local name (compared in full), so a Git answer kept for this process (readGitOnce)
  // is there in both counts; a deleted one the commit index clears asks Git nothing of its history.
  for(let i=0;i<others;i++){f.findings(`other-${i}`,f.merged);if(i%2===0)f.git('branch','-q',`other-${i}`,f.merged);}
  const snapshots=new Map();assert.deepEqual(f.map(f.head,f.base,f.tip,undefined,snapshots).branches,['published-topic']);
  change(f);
  const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
  try{verifyRetainedSplitSnapshots(snapshots);}finally{process.env.PATH=before;}
  // Every Git child of the boundary, with the temporary paths taken out.
  return fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>line.split(f.repo).join('<repo>'));
 };
 const one=count(1),many=count(40);
 assert.deepEqual(many,one);
 // Measured before #2475 on this fixture: 8 Git children per boundary (remote, its URLs and config, for-each-ref, and the
 // alias reads); the recheck adds none. Each read is made once. #2727: the alias reads (reflog show, for-each-ref of the
 // local branches) are not made again while their files keep the same mark, so 6 are left.
 assert.equal(one.length,6,one.join('\n'));
 assert(!one.some(line=>/^-C <repo> (reflog show|for-each-ref --format=%\(refname:strip=2\) refs\/heads$)/.test(line)),one.join('\n'));
 assert.equal(new Set(one).size,one.length,one.join('\n'));
 // (review Q1) Only a branch whose basis changed is judged again, with the Git commands of its judgement: their number
 // grows with the changed branches, not with the unchanged ones.
 const changed=f=>{f.findings('later-topic',f.merged);f.git('branch','-q','later-topic',f.merged);};
 const oneChanged=count(1,changed),manyChanged=count(40,changed);
 assert.deepEqual(manyChanged,oneChanged);
 // #2727: the new branch changes the mark of the alias files, so the boundary asks Git for the local branch names again
 // (no reflog holds a rename, so the reflog is not read); the other reads come first, as without a change.
 const aliasRead=line=>/^-C <repo> (reflog show|for-each-ref --format=%\(refname:strip=2\) refs\/heads$)/.test(line);
 assert(oneChanged.some(aliasRead),oneChanged.join('\n'));
 assert(!oneChanged.some(line=>/^-C <repo> reflog show/.test(line)),oneChanged.join('\n'));
 assert.deepEqual(oneChanged.filter(line=>!aliasRead(line)).slice(0,one.length),one,'the reads of the boundary come first, as without a change');
});

test('#2475 (CodeRabbit): the judgement uses the tip of the read its basis keeps, and a boundary reads the history shape again',t=>{
 // The tip: the other branch is on this PR when the branches are read, and moves into the merge target during the scan.
 const f=fixture(t);
 f.findings('moving-topic',f.merged,{committedOnly:false});f.git('branch','-q','moving-topic',f.head);
 let moved=false;const during=()=>{if(!moved){moved=true;f.git('branch','-q','-f','moving-topic',f.merged);}return [{headSha:f.merged,mergedAt:'2099-01-01T00:00:00Z'}];};
 assert.throws(()=>f.map(f.head,f.base,f.tip,during),f.unknown('open findings'),'judged by the tip the read saw (on this PR)');
 assert(moved);
 // The history shape: the scan finds the history complete; it is grafted before the boundary.
 const g=fixture(t);
 g.git('switch','-q','-c','side-topic',g.base);const side=g.commit('side work');g.git('switch','-q','published-topic');g.git('branch','-q','-D','side-topic');
 g.findings('side-topic',side);
 const snapshots=new Map();assert.deepEqual(g.map(g.head,g.base,g.tip,undefined,snapshots).branches,['published-topic'],'outside both, in a complete history');
 g.findings('later-side-topic',side);fs.writeFileSync(path.join(g.common,'info','grafts'),'');
 assert.throws(()=>verifyRetainedSplitSnapshots(snapshots),/changed during validation/,'the boundary judges the changed branch in the grafted history');
});

// #2783: records of branches that are gone are each compared with this PR, but what a commit's id alone decides (a merge's
// change against a parent, whether a merge is the one Git makes, a commit's patch-id) is computed once in the judgement:
// the number of those Git children does not grow with the records. The judgement is the same as before.
test('#2783: records of many deleted branches compare each merge and commit of this PR once',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.split('\n')[0];
 const run=(records,copy=false)=>{
  const f=unpushed(t),bin=path.join(f.repo,'.git','count-bin'),log=path.join(f.repo,'.git','git.log');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
  const at=sha=>f.git('switch','-q','--detach',sha);
  // This PR has commits of its own and merged the target twice (clean merges), as a long-lived PR does.
  at(f.tip);const later=f.change('main-later.txt');
  f.git('switch','-q','published-topic');f.change('pr1.txt');f.git('merge','-q','--no-ff','-m','update from main',f.tip);f.change('pr2.txt');
  f.git('merge','-q','--no-ff','-m','update from main again',later);f.change('pr3.txt');
  const reviewed=[];
  for(let i=0;i<records;i++){
   f.git('switch','-q','-c',`gone-${i}`,f.base);const sha=f.change(`gone-${i}.txt`);reviewed.push(sha);f.findings(`gone-${i}`,sha);
   if(i%2)f.question(`gone-${i}`,sha);
   f.git('switch','-q','published-topic');f.git('branch','-q','-D',`gone-${i}`);
  }
  f.git('branch','-q','-D','wip-topic');
  if(copy)f.git('cherry-pick',reviewed.at(-1));
  // Each comparison of a record also compares the merges' changes with the record's commits (the patch-id reads).
  const head=f.git('rev-parse','HEAD');
  const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
  let result;
  // #2831: the full comparison (without the commit index, which clears these records before it) is counted.
  try{result=prReviewBranches(f.repo,'o/r','published-topic',{head,base:f.base,baseTip:later,commitIndex:false});}catch(error){result=error;}finally{process.env.PATH=before;}
  const calls=fs.readFileSync(log,'utf8').split('\n').filter(Boolean);
  const of=what=>calls.filter(line=>line.includes(what));
  return {f,result,head,later,diffs:of(' diff-tree -p '),mergeTrees:of(' merge-tree '),patchIds:of(' patch-id ').length,logs:of(' diff-tree --stdin -r -p ').length};
 };
 const one=run(1),many=run(12);
 assert.deepEqual(one.result.branches,['published-topic']);assert.deepEqual(many.result.branches,['published-topic']);
 assert.ok(one.diffs.length>=2&&one.mergeTrees.length>=2&&one.patchIds>0&&one.logs>0,'the merges of this PR are compared');
 assert.equal(many.diffs.length,one.diffs.length,many.diffs.join('\n'));
 assert.equal(many.mergeTrees.length,one.mergeTrees.length,many.mergeTrees.join('\n'));
 assert.equal(new Set(many.diffs).size,many.diffs.length,'each merge and parent is read once');
 // Each record's own commit is read once (one log and one patch-id per record at most), not this PR's again.
 assert.ok(many.logs<=one.logs+11&&many.patchIds<=one.patchIds+11,`logs ${one.logs}→${many.logs}, patch-ids ${one.patchIds}→${many.patchIds}`);
 // The same comparison still stops a PR that carries a copy of one of the reviewed commits.
 const copied=run(12,true);
 assert.ok(copied.result instanceof Error&&copied.result.code==='ASC_CHAIN_UNREADABLE'&&copied.result.message.includes('(gone-11)')&&copied.result.message.includes('equivalent change'),String(copied.result?.message));
 // With the commit index, the same verdicts.
 assert.deepEqual(prReviewBranches(many.f.repo,'o/r','published-topic',{head:many.head,base:many.f.base,baseTip:many.later}).branches,['published-topic']);
 assert.throws(()=>prReviewBranches(copied.f.repo,'o/r','published-topic',{head:copied.head,base:copied.f.base,baseTip:copied.later}),error=>error.message===copied.result.message);
});

// #2783: a caller sees this PR's branches before the other branches' records are compared, so its own refusal (a review
// branch that does not map to this PR, in merge-check) comes first; without one, the judgement is as before.
test('#2783: this PR\'s branches are given to the caller before the other branches are judged',t=>{
 const f=unpushed(t);
 f.git('switch','-q','--detach',f.head);f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.findings('wip-topic',f.wip);
 const seen=[];
 assert.throws(()=>prReviewBranches(f.repo,'o/r','published-topic',{head,base:f.base,baseTip:f.tip,mapped:branches=>{seen.push(branches);throw Error('refused first');}}),/refused first/);
 assert.deepEqual(seen,[['published-topic']]);
 assert.throws(()=>prReviewBranches(f.repo,'o/r','published-topic',{head,base:f.base,baseTip:f.tip,mapped:branches=>seen.push(branches)}),f.named('equivalent change'));
});

// #2783 (review M2): a decision made from what an earlier record's comparison kept still stops: among many records of
// deleted branches, one whose commit copies a merge of this PR (`cherry-pick -m`), and one whose merge this PR copied.
test('#2783: with many records of deleted branches, a copy of a merge still stops this PR',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 f.git('branch','-q','-D','wip-topic');
 const gone=(name,make)=>{f.git('switch','-q','-c',name,f.base);make();const sha=now();f.findings(name,sha);f.question(name,sha);f.git('switch','-q','published-topic');f.git('branch','-q','-D',name);return sha;};
 // This PR merged a side branch of its own (two commits, so no single commit carries the merge's change).
 at(f.base);f.change('pr-side1.txt');f.change('pr-side2.txt');const prSide=now();
 f.git('switch','-q','published-topic');f.change('pr-own.txt');f.git('merge','-q','--no-ff','-m','merge into this PR',prSide);const prMerge=now();
 for(let i=0;i<6;i++)gone(`gone-${i}`,()=>f.change(`gone-${i}.txt`));
 // (review 002 M2) The copy is a question record only: questions are judged after every branch's findings, so its
 // judgement uses what those comparisons kept, whatever order the file system lists the ledger in.
 f.git('switch','-q','-c','gone-copy',f.base);f.git('cherry-pick','-m','1',prMerge);f.question('gone-copy',now());f.git('switch','-q','published-topic');f.git('branch','-q','-D','gone-copy');
 assert.throws(()=>f.map(now(),f.base,f.tip),error=>f.unknown('review questions')(error)&&error.message.includes('(gone-copy)'),'a branch that copied a merge of this PR');
 // The other way: a deleted branch's merge is copied into this PR, among records whose comparisons read this PR's commits.
 const f2=unpushed(t),at2=sha=>f2.git('switch','-q','--detach',sha),now2=()=>f2.git('rev-parse','HEAD');
 f2.git('branch','-q','-D','wip-topic');
 const gone2=(name,make)=>{f2.git('switch','-q','-c',name,f2.base);make();const sha=now2();f2.findings(name,sha);f2.git('switch','-q','published-topic');f2.git('branch','-q','-D',name);return sha;};
 at2(f2.base);f2.change('side1.txt');f2.change('side2.txt');const side=now2();
 for(let i=0;i<6;i++){at2(f2.base);const own=f2.change(`other-side-${i}.txt`);gone2(`other-${i}`,()=>{f2.change(`other-${i}.txt`);f2.git('merge','-q','--no-ff','-m',`merge side ${i}`,own);});}
 f2.git('switch','-q','-c','merged-copy',f2.base);f2.change('more.txt');f2.git('merge','-q','--no-ff','-m','merge side',side);const merge=now2();f2.question('merged-copy',merge);
 f2.git('switch','-q','published-topic');f2.git('branch','-q','-D','merged-copy');f2.change('pr-a.txt');f2.git('cherry-pick','-m','1',merge);
 assert.throws(()=>f2.map(now2(),f2.base,f2.tip),error=>f2.unknown('review questions')(error)&&error.message.includes('(merged-copy)'),'this PR copied a merge of a deleted branch');
});

// #2831: the commit index. A record of a deleted branch is looked up by this PR's commits; a record its index cannot tie
// to them is not compared again, and any other is compared as before. The verdict and its reason are the same with the
// index (first run: computed and kept; second run: read) as without it.
const outcome=run=>{try{return {branches:run().branches};}catch(error){return {code:error.code,message:error.message};}};
const judgedAlike=(f,head,tip,why,{base=f.base}={})=>{
 const judge=commitIndex=>outcome(()=>prReviewBranches(f.repo,'o/r','published-topic',{head,base,baseTip:tip,commitIndex}));
 const before=judge(false),first=judge(true),second=judge(true);
 assert.deepEqual(first,before,`${why}: the first run with the index`);
 assert.deepEqual(second,before,`${why}: a later run reading the index`);
 return before;
};
const indexRoot=f=>path.join(f.common,COMMIT_INDEX_DIR);

test('#2831 old-new table: records of a deleted branch get the same verdict and reason with the commit index',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 const cases=[
  ['unrelated to this PR',()=>({}),null],
  ['this PR merged the branch',()=>{at(f.head);f.git('merge','-q','--no-ff','-m','merge wip',f.wip);return {head:now()};},'this PR contains its commits'],
  ['this PR continues from the branch',()=>{at(f.wip);f.git('merge','-q','--no-ff','-m','take pr',f.head);return {head:now()};},'this PR contains its commits'],
  ['this PR cherry-picked the reviewed commit',()=>{at(f.head);f.git('cherry-pick',f.wip);return {head:now()};},'equivalent change'],
  ['this PR was rebased onto the reviewed commit and force-pushed',()=>{at(f.wip);f.git('cherry-pick','--allow-empty',f.head);return {head:now()};},'this PR contains its commits'],
  ['this PR merged a copy of the reviewed commit made on another base',()=>{at(f.tip);f.git('cherry-pick',f.wip);const copy=now();at(f.head);f.git('merge','-q','--no-ff','-m','merge copy',copy);return {head:now()};},'equivalent change'],
  ['this PR cherry-picked an earlier commit of the branch',()=>{at(f.base);const earlier=f.change('early.txt');const later=f.change('late.txt');f.findings('wip-topic',later);at(f.head);f.git('cherry-pick',earlier);return {head:now()};},'equivalent change'],
  ['the branch reviewed a commit stacked on this PR, recorded with its scope base in this PR',()=>{at(f.head);const stacked=f.change('stacked.txt');at(f.head);const head=f.change('pr2.txt');f.findings('wip-topic',stacked,{scopeBase:f.head});return {head};},'this PR contains its commits'],
  ['the reviewed commit is in the merge target',()=>{f.findings('wip-topic',f.merged);return {};},null],
  ['a copy of the reviewed commit is in the merge target',()=>{at(f.tip);f.git('cherry-pick',f.wip);return {tip:now()};},null],
  ['the reviewed commit is not in Git',()=>{f.findings('wip-topic','1'.repeat(40));return {};},'Git cannot establish'],
  ['the merge target tip is not in Git',()=>({tip:'f'.repeat(40)}),'Git cannot establish'],
  ['the review included uncommitted content',()=>{f.findings('wip-topic',f.wip,{committedOnly:false});return {};},'uncommitted content'],
 ];
 f.git('branch','-q','-D','wip-topic');
 for(const [why,arrange,reason] of cases){
  clearAll(f);
  f.findings('wip-topic',f.wip,{scopeBase:f.base});
  const {head=f.head,tip=f.tip}=arrange();
  f.git('switch','-q','published-topic');
  const verdict=judgedAlike(f,head,tip,why);
  if(reason)assert(f.named(reason)(Object.assign(Error(verdict.message),verdict)),`${why}: ${JSON.stringify(verdict)}`);
  else assert.deepEqual(verdict,{branches:['published-topic']},why);
 }
 // The questions of the deleted branch, judged with the same index.
 for(const [why,arrange,stops] of [['unrelated',()=>({}),false],['cherry-picked into this PR',()=>{at(f.head);f.git('cherry-pick',f.wip);return {head:now()};},true],['in this PR\'s history',()=>{at(f.wip);f.git('merge','-q','--no-ff','-m','take pr',f.head);return {head:now()};},true]]){
  clearAll(f);f.question('wip-topic',f.wip);
  const {head=f.head}=arrange();f.git('switch','-q','published-topic');
  const verdict=judgedAlike(f,head,f.tip,`question ${why}`);
  assert.equal(Boolean(verdict.message?.includes('review questions')),stops,`question ${why}: ${JSON.stringify(verdict)}`);
 }
});

test('#2831: a merge of the branch copied into this PR, and a merge of this PR copied onto the branch, stop with the index',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 at(f.base);f.change('side1.txt');f.change('side2.txt');const side=now();
 f.git('switch','-q','wip-topic');f.change('wip-more.txt');f.git('merge','-q','--no-ff','-m','merge side',side);const merge=now();
 at(f.head);f.git('cherry-pick','-m','1',merge);const head=now();
 at(f.base);f.change('pr-side1.txt');f.change('pr-side2.txt');const prSide=now();
 at(f.head);f.git('merge','-q','--no-ff','-m','merge into this PR',prSide);const prMerge=now();
 at(f.wip);f.git('cherry-pick','-m','1',prMerge);const copy=now();
 f.git('switch','-q','published-topic');f.git('branch','-q','-D','wip-topic');
 f.findings('wip-topic',merge);
 assert.match(judgedAlike(f,head,f.tip,'the branch merge copied').message,/equivalent change/);
 clearAll(f);f.findings('wip-topic',copy);
 assert.match(judgedAlike(f,prMerge,f.tip,'this PR merge copied').message,/equivalent change/);
 clearAll(f);f.findings('wip-topic',merge);
 assert.deepEqual(judgedAlike(f,f.head,f.tip,'neither copied'),{branches:['published-topic']});
});

test('#2831: an index entry that is broken, of another form or not matching its digest is not used, and is computed again',t=>{
 const f=unpushed(t);
 f.git('switch','-q','--detach',f.head);f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.git('branch','-q','-D','wip-topic');
 f.findings('wip-topic',f.wip,{scopeBase:f.base});
 const file=path.join(indexRoot(f),'v2',f.wip,`${f.base}.json`);
 assert(fs.existsSync(file),'recording the review kept the entry of its reviewed commit');
 const good=fs.readFileSync(file,'utf8'),entry=JSON.parse(good);
 assert.equal(entry.coarse,false);assert.deepEqual(entry.commits,[f.wip]);assert.equal(entry.commitIds.length,1);
 const stops=()=>assert.throws(()=>f.map(head,f.base,f.tip),f.named('equivalent change'));
 const clears=()=>assert.deepEqual(f.map(f.head,f.base,f.tip).branches,['published-topic']);
 // An entry that would clear the record (no changed paths), with its digest fixed or not, in other forms.
 const forged={...entry,commitIds:[]};delete forged.sha256;
 const otherGit={...forged,git:'git version 0.0.0'};otherGit.sha256=createHash('sha256').update(JSON.stringify([otherGit.schema,otherGit.point,otherGit.base,otherGit.commits,otherGit.commitIds,otherGit.mergeIds,otherGit.patchBytes,otherGit.coarse,otherGit.git])).digest('hex');
 for(const [why,text] of [['computed by another Git (review r0-Q1)',JSON.stringify(otherGit)],['truncated',good.slice(0,20)],['not JSON','\0\0'],['another schema',JSON.stringify({...entry,schema:'asc-review-commit-index/v1'})],['its digest does not match',JSON.stringify(forged)],['unsorted lists',JSON.stringify({...entry,commits:[f.wip,f.base]})]]){
  for(const name of fs.readdirSync(path.dirname(file)))fs.rmSync(path.join(path.dirname(file),name),{force:true});
  fs.writeFileSync(file,text);
  stops();
  const again=readCommitIndex(f.common,f.wip);
  assert(again.some(item=>item.commitIds.length===1),`${why}: a usable entry is computed again`);
 }
 // A directory where a file is expected, or an unreadable index directory, is no entry either.
 fs.rmSync(path.join(indexRoot(f),'v2',f.wip),{recursive:true,force:true});fs.mkdirSync(file,{recursive:true});
 stops();
 fs.rmSync(indexRoot(f),{recursive:true,force:true});fs.writeFileSync(indexRoot(f),'not a directory');
 stops();clears();
 fs.rmSync(indexRoot(f),{force:true});
 clears();stops();
});

test('#2831: the index of an old base is used only while that base is in the merge target tip (rewritten target)',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha);
 // The record's entry is against the PR's own commit (a stacked review): that base is not in the target tip.
 at(f.head);const stacked=f.change('stacked.txt');f.git('switch','-q','published-topic');f.git('branch','-q','-D','wip-topic');
 f.findings('wip-topic',stacked,{scopeBase:f.head});
 assert(readCommitIndex(f.common,stacked).some(entry=>entry.base===f.head&&entry.commits.length===1));
 at(f.head);const head=f.change('pr2.txt');f.git('switch','-q','published-topic');
 assert.match(judgedAlike(f,head,f.tip,'stacked on this PR').message,/this PR contains its commits/);
 // The target was rewritten (force-pushed): an entry against its old tip no longer counts, and is computed again.
 clearAll(f);
 f.findings('wip-topic',f.wip,{scopeBase:f.tip});
 at(f.base);const rewritten=f.change('rewritten-main.txt');f.git('switch','-q','published-topic');
 const verdict=judgedAlike(f,f.head,rewritten,'the target rewritten');
 assert.deepEqual(verdict,{branches:['published-topic']});
 assert(readCommitIndex(f.common,f.wip).some(entry=>entry.base===rewritten),'the entry against the new tip is kept');
});

test('#2831: a branch made again under the deleted name, and a local alias, are compared in full',t=>{
 const f=unpushed(t);
 f.git('switch','-q','--detach',f.head);f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.findings('wip-topic',f.wip,{scopeBase:f.base});f.git('branch','-q','-D','wip-topic');
 assert.match(judgedAlike(f,head,f.tip,'deleted').message,/equivalent change/);
 // Made again elsewhere (a new branch of the same name): its local tip is compared too, as before.
 f.git('branch','-q','wip-topic',head);
 assert.match(judgedAlike(f,f.head,f.tip,'made again on a commit of this PR').message,/this PR contains its commits/);
 f.git('branch','-q','-f','wip-topic',f.base);
 assert.deepEqual(judgedAlike(f,f.head,f.tip,'made again at the base'),{branches:['published-topic']});
 // Renamed: the old name's records follow its live new name, whose tip is compared.
 f.git('branch','-q','-f','wip-topic',head);f.git('branch','-q','-m','wip-topic','wip-renamed');
 assert.match(judgedAlike(f,f.head,f.tip,'a live alias on this PR').message??'',/this PR contains its commits/);
 f.git('branch','-q','-f','wip-renamed',f.base);
 assert.deepEqual(judgedAlike(f,f.head,f.tip,'a live alias at the base'),{branches:['published-topic']});
});

test('#2831: an index-less older record is computed once, and a later check asks Git the same few things whatever the number of records',t=>{
 if(process.platform==='win32')return t.skip('the Git counter is a POSIX shell script');
 const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.split('\n')[0];
 const count=others=>{
  const f=fixture(t),bin=path.join(f.repo,'.git','count-bin'),log=path.join(f.repo,'.git','git.log');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
  const change=file=>{fs.writeFileSync(path.join(f.repo,file),`${file}\n`);f.git('add',file);f.git('commit','-q','-m',file);return f.git('rev-parse','HEAD');};
  for(let i=0;i<others;i++){f.git('switch','-q','-c',`gone-${i}`,f.base);const reviewed=change(`gone-${i}.txt`);f.findings(`gone-${i}`,reviewed);if(i%2)f.question(`gone-${i}`,reviewed);f.git('switch','-q','published-topic');f.git('branch','-q','-D',`gone-${i}`);}
  // The records were written by an ASC before the index (no scope base given here either): none is indexed yet.
  fs.rmSync(path.join(f.common,COMMIT_INDEX_DIR),{recursive:true,force:true});
  const run=()=>{
   fs.rmSync(log,{force:true});
   const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
   try{assert.deepEqual(prReviewBranches(f.repo,'o/r','published-topic',{head:f.head,base:f.base,baseTip:f.tip}).branches,['published-topic']);}finally{process.env.PATH=before;}
   return fs.readFileSync(log,'utf8').split('\n').filter(Boolean);
  };
  const first=run(),second=run();
  return {first,second,entries:fs.readdirSync(path.join(f.common,COMMIT_INDEX_DIR,'v2')).length};
 };
 const few=count(2),many=count(24);
 assert.equal(many.entries,25,'each reviewed commit, and this PR, has its entry after the first check');
 // The migration reads the history of all records at once: its Git children do not grow with them.
 assert.equal(many.first.length,few.first.length,`${few.first.join('\n')}\n--\n${many.first.join('\n')}`);
 assert.equal(many.second.length,few.second.length,many.second.join('\n'));
 assert(many.second.length<many.first.length,'a later check computes nothing again');
 assert(!many.second.some(line=>/ (log|patch-id|merge-base|diff-tree) /.test(` ${line} `)),many.second.join('\n'));
});

test('#2831 property: the index keys are the same change as cherry-mark takes it, in Git\'s default settings',t=>{
 const repo=tempDir('asc-commit-index-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');
 const write=(file,bytes)=>{fs.mkdirSync(path.dirname(path.join(repo,file)),{recursive:true});fs.writeFileSync(path.join(repo,file),bytes);};
 write('t.txt','a\nb\n');write('b.bin',Buffer.from([0,1,2]));write('m.sh','x\n');write('r.txt','rename me\n'.repeat(20));write('crlf.txt','one\r\ntwo\r\n');write('.gitattributes','*.dat binary\n');write('x.dat','text\n');write('my file.txt','1\n2\n');
 git('add','-A');git('commit','-q','-m','base');const base=git('rev-parse','HEAD');
 const sides={
  whitespace:[()=>write('t.txt','a\nb  c\n'),()=>write('t.txt','a\nbc\n')],
  binary:[()=>write('b.bin',Buffer.from([0,9,9])),()=>write('b.bin',Buffer.from([0,9,9]))],
  binaryOther:[()=>write('b.bin',Buffer.from([0,9,9])),()=>write('b.bin',Buffer.from([0,8,8]))],
  mode:[()=>fs.chmodSync(path.join(repo,'m.sh'),0o755),()=>fs.chmodSync(path.join(repo,'m.sh'),0o755)],
  modeAndText:[()=>{fs.chmodSync(path.join(repo,'m.sh'),0o755);write('m.sh','x\ny\n');},()=>write('m.sh','x\ny\n')],
  rename:[()=>{fs.renameSync(path.join(repo,'r.txt'),path.join(repo,'r2.txt'));},()=>{fs.renameSync(path.join(repo,'r.txt'),path.join(repo,'r2.txt'));}],
  symlink:[()=>fs.symlinkSync('t.txt',path.join(repo,'l')),()=>fs.symlinkSync('t.txt',path.join(repo,'l'))],
  symlinkOrFile:[()=>fs.symlinkSync('t.txt',path.join(repo,'l')),()=>write('l','t.txt')],
  crlf:[()=>write('crlf.txt','one\r\ntwo\r\nthree\r\n'),()=>write('crlf.txt','one\r\ntwo\r\nthree\r\n')],
  attributeBinary:[()=>write('x.dat','other\n'),()=>write('x.dat','other\n')],
  deletion:[()=>fs.rmSync(path.join(repo,'b.bin')),()=>fs.rmSync(path.join(repo,'b.bin'))],
  // (review N1) A copy amended with a change of mode only, and the same change at a path that differs only by spaces.
  modeAmend:[()=>write('t.txt','a\nB\n'),()=>{write('t.txt','a\nB\n');fs.chmodSync(path.join(repo,'m.sh'),0o755);}],
  spacePath:[()=>write('my file.txt','1\nX\n'),()=>{fs.rmSync(path.join(repo,'my file.txt'));write('myfile.txt','1\nX\n');}],
 };
 const commitOn=(name,make)=>{git('switch','-q','-C',name,base);make();git('add','-A');git('commit','-q','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 // A gitlink (submodule entry) written directly into the index.
 const gitlink=(name,sha)=>{git('switch','-q','-C',name,base);git('update-index','--add','--cacheinfo',`160000,${sha},sub`);git('commit','-q','-m',name);return git('rev-parse','HEAD');};
 const pairs=Object.entries(sides).map(([name,[left,right]])=>[name,commitOn(`${name}-l`,left),commitOn(`${name}-r`,right)]);
 pairs.push(['gitlink',gitlink('gitlink-l',base),gitlink('gitlink-r',base)]);
 for(const [name,left,right] of pairs){
  const same=git('rev-list','--left-only','--cherry-mark','--no-merges',`${left}...${right}`).startsWith('=');
  const index=computeCommitIndex(repo,[left,right],base),[a,b]=[index.get(left),index.get(right)];
  assert.equal(a.coarse||b.coarse,false,name);
  // The index takes two changes as the same exactly when cherry-mark does (here, with no attribute of a worktree).
  assert.equal(a.commitIds[0]===b.commitIds[0],same,name);
  assert.equal(a.commitIds.length,1,`${name}: a change has its key`);
  assert(a.patchBytes>0,`${name}: its patch size is kept`);
 }
 // An empty commit has none, and is not coarse.
 const empty=computeCommitIndex(repo,[commitOn('empty',()=>{})],base);
 assert.deepEqual([...empty.values()].map(entry=>[entry.commitIds,entry.coarse]),[[[],false]]);
 // (review H1) The key does not depend on where or how it is computed: the common directory, a worktree whose attributes
 // or diff settings differ, give the same entry.
 const shas=pairs.flatMap(([,left,right])=>[left,right]);
 const inCommon=computeCommitIndex(path.join(repo,'.git'),shas,base);
 const facts=commitPatchFacts(repo,shas);
 write('.gitattributes','t.txt -diff\n*.bin diff\n');
 for(const [key,value] of [['diff.noprefix','true'],['diff.algorithm','histogram'],['diff.context','0'],['diff.interHunkContext','9'],['core.quotePath','false'],['core.abbrev','4'],['core.bigFileThreshold','1'],['patchid.verbatim','true'],['diff.ignoreSubmodules','all']])git('config',key,value);
 // (review N1・r0-Q1) The judgement reads the same ids and sizes, whatever the worktree's attributes or the settings say.
 assert.deepEqual(commitPatchFacts(repo,shas),facts);
 const again=computeCommitIndex(repo,shas,base);
 for(const sha of shas){assert.deepEqual(again.get(sha),inCommon.get(sha),sha);assert.deepEqual(inCommon.get(sha).commitIds,facts.get(sha).id?[facts.get(sha).id]:[]);assert.equal(inCommon.get(sha).patchBytes,facts.get(sha).bytes);}
 // A repository's info/attributes applies whatever the attribute source: the entries are coarse (always compared).
 fs.writeFileSync(path.join(repo,'.git','info','attributes'),'*.txt binary\n');
 assert([...computeCommitIndex(repo,shas,base).values()].every(entry=>entry.coarse));
});

// (review N1) A copy amended with a change of mode only, and a copy at a path that differs only by spaces, get the verdict
// cherry-mark gives them (the second stops, the first is not the same change for Git), with the index and without it.
test('#2831 (review N1): an amended copy and a copy at a path differing by spaces are judged as cherry-mark judges them',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 // The merge target gets the files; this PR takes them with a clean merge of the target.
 at(f.tip);fs.writeFileSync(path.join(f.repo,'run.sh'),'s\n');fs.writeFileSync(path.join(f.repo,'my file.txt'),'1\n2\n');f.git('add','-A');f.git('commit','-q','-m','files');const files=now(),tip=files;
 at(files);fs.writeFileSync(path.join(f.repo,'x.txt'),'x\n');f.git('add','-A');f.git('commit','-q','-m','x');const reviewed=now();
 at(files);fs.writeFileSync(path.join(f.repo,'my file.txt'),'1\nX\n');f.git('commit','-q','-am','space');const spaced=now();
 at(f.head);f.git('merge','-q','--no-ff','-m','files',files);const pr=now();
 f.git('cherry-pick',reviewed);fs.chmodSync(path.join(f.repo,'run.sh'),0o755);f.git('add','run.sh');f.git('commit','-q','--amend','-m','x and mode');const amended=now();
 at(pr);f.git('mv','my file.txt','myfile.txt');f.git('commit','-q','-m','rename');f.git('cherry-pick',spaced);const renamed=now();
 f.git('switch','-q','published-topic');f.git('branch','-q','-D','wip-topic');
 const cherry=(left,right)=>f.git('rev-list','--left-only','--cherry-mark','--no-merges',`${left}...${right}`,'--not',tip);
 assert.match(cherry(spaced,renamed),/^=/m,'Git takes the change at the other path as the same');
 assert.doesNotMatch(cherry(reviewed,amended),/^=/m,'Git does not take the amended change as the same');
 f.findings('wip-topic',spaced,{scopeBase:f.base});
 assert.match(judgedAlike(f,renamed,tip,'a path differing by spaces').message??'',/equivalent change/);
 clearAll(f);f.findings('wip-topic',reviewed,{scopeBase:f.base});
 assert.deepEqual(judgedAlike(f,amended,tip,'amended with a change of mode'),{branches:['published-topic']});
 f.git('switch','-q','--detach',pr);f.git('cherry-pick',reviewed);const copy=now();f.git('switch','-q','published-topic');
 assert.match(judgedAlike(f,copy,tip,'the unchanged copy').message??'',/equivalent change/);
});

// (r0-Q1) The user's global settings (diff.context and others porcelain reads) change neither the judgement's patch-ids and
// sizes nor the index's: a copy of a commit, and of a merge, stop as before.
test('#2831 (r0-Q1): a global diff.context changes neither the verdict nor the patch sizes',t=>{
 const f=unpushed(t);
 const at=sha=>f.git('switch','-q','--detach',sha),now=()=>f.git('rev-parse','HEAD');
 at(f.base);f.change('side1.txt');const side=now();
 f.git('switch','-q','wip-topic');f.change('wip-more.txt');f.git('merge','-q','--no-ff','-m','merge side',side);const merge=now();
 at(f.head);f.git('cherry-pick','-m','1',merge);const mergeCopy=now();
 at(f.head);f.git('cherry-pick',f.wip);const copy=now();
 f.git('switch','-q','published-topic');f.git('branch','-q','-D','wip-topic');
 const facts=commitPatchFacts(f.repo,[f.wip,copy]);
 const home=tempDir('asc-global-');t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 fs.writeFileSync(path.join(home,'.gitconfig'),'[diff]\n\tcontext = 100000\n\tinterHunkContext = 100000\n\tnoprefix = true\n\talgorithm = histogram\n[core]\n\tabbrev = 4\n');
 const before=process.env.HOME;process.env.HOME=home;
 try{
  assert.equal(spawnSync('git',['config','--global','--get','diff.context'],{encoding:'utf8',env:Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)))}).stdout.trim(),'100000','the global setting is read by Git');
  assert.deepEqual(commitPatchFacts(f.repo,[f.wip,copy]),facts,'the same ids and sizes');
  f.findings('wip-topic',f.wip,{scopeBase:f.base});
  assert.match(judgedAlike(f,copy,f.tip,'a copy, global diff.context').message??'',/equivalent change/);
  clearAll(f);f.findings('wip-topic',merge,{scopeBase:f.base});
  assert.match(judgedAlike(f,mergeCopy,f.tip,'a merge copy, global diff.context').message??'',/equivalent change/);
  assert.deepEqual(judgedAlike(f,f.head,f.tip,'neither, global diff.context'),{branches:['published-topic']});
 }finally{if(before===undefined)delete process.env.HOME;else process.env.HOME=before;}
});

test('#2831 (review H1): a copy stops as before when the PR worktree reads its files with other attributes or diff settings',t=>{
 const f=unpushed(t);
 f.git('switch','-q','--detach',f.head);f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.git('branch','-q','-D','wip-topic');
 // The entry of the reviewed commit is computed in the common directory when the review is recorded.
 f.findings('wip-topic',f.wip,{scopeBase:f.base});
 assert(readCommitIndex(f.common,f.wip).length>0);
 fs.writeFileSync(path.join(f.repo,'.gitattributes'),'wip.txt -diff\n*.txt binary\n');
 f.git('config','diff.noprefix','true');f.git('config','diff.algorithm','patience');f.git('config','diff.renames','copies');f.git('config','diff.context','0');f.git('config','core.abbrev','4');
 assert.match(judgedAlike(f,head,f.tip,'other attributes and settings in the PR worktree').message??'',/equivalent change/);
 assert.deepEqual(judgedAlike(f,f.head,f.tip,'without the copy'),{branches:['published-topic']});
});

test('#2831 (review N2): with a Git that ignores the attribute source, the index clears no record and keeps no entry',t=>{
 if(process.platform==='win32')return t.skip('the Git wrapper is a POSIX shell script');
 const f=unpushed(t);
 f.git('switch','-q','--detach',f.head);f.git('cherry-pick',f.wip);const head=f.git('rev-parse','HEAD');f.git('switch','-q','published-topic');
 f.git('branch','-q','-D','wip-topic');
 // The record's entry is computed in the common directory by a Git that isolates the attributes.
 f.findings('wip-topic',f.wip,{scopeBase:f.base});
 const [recorded]=readCommitIndex(f.common,f.wip);assert(recorded);
 fs.writeFileSync(path.join(f.repo,'.gitattributes'),'wip.txt -diff\n');
 // An older Git: GIT_ATTR_SOURCE does nothing, so the worktree's .gitattributes applies to the PR side only.
 const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.split('\n')[0],bin=path.join(f.repo,'.git','old-git-bin');fs.mkdirSync(bin);
 fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nunset GIT_ATTR_SOURCE\nexec '${real}' "$@"\n`,{mode:0o755});
 const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
 try{
  assert.equal(attrSourceIsolates(),false);
  // Without the check, this PR's copy would get another id than the record's, and the index would clear the record.
  assert(!recorded.commitIds.includes(commitPatchFacts(f.repo,[head]).get(head).id));
  const index=path.join(f.common,COMMIT_INDEX_DIR,'v2');
  const kept=fs.readdirSync(index).sort();
  assert.match(judgedAlike(f,head,f.tip,'an older Git, -diff in the PR worktree').message??'',/equivalent change/);
  assert.deepEqual(judgedAlike(f,f.head,f.tip,'an older Git, without the copy'),{branches:['published-topic']});
  assert.deepEqual(fs.readdirSync(index).sort(),kept,'no entry is computed or kept');
  assert.equal(computeCommitIndex(f.repo,[head],f.base).size,0);
 }finally{process.env.PATH=before;}
 assert.equal(attrSourceIsolates(),true);
});

test('#2831 (review N3): a record or a PR near the patch bound is compared whether or not a merge has an id',()=>{
 const none={commits:new Set(),commitIds:new Set(),mergeIds:new Set(),patchBytes:0};
 const entry=patchBytes=>({coarse:false,commits:['a'.repeat(40)],commitIds:['1'.repeat(40)],mergeIds:[],patchBytes});
 assert.equal(indexReaches(entry(50),none,100),false);
 assert.equal(indexReaches(entry(51),none,100),true,'the record near the bound, its merge without an id');
 assert.equal(indexReaches(entry(0),{...none,patchBytes:51},100),true,'this PR near the bound');
 assert.equal(indexReaches(entry(0),{...none,patchBytes:50},100),false);
});

test('#2831 (CodeRabbit): an index directory that cannot be written does not stop the check',t=>{
 if(process.platform==='win32'||process.getuid?.()===0)return t.skip('needs POSIX permissions that bind the user');
 const f=unpushed(t);
 f.git('branch','-q','-D','wip-topic');
 f.findings('wip-topic',f.wip,{scopeBase:f.base});
 const dir=path.join(indexRoot(f),'v2',f.head);fs.mkdirSync(dir,{recursive:true});fs.chmodSync(dir,0o000);
 try{assert.deepEqual(judgedAlike(f,f.head,f.tip,'an index directory without permissions'),{branches:['published-topic']});}
 finally{fs.chmodSync(dir,0o700);}
});
