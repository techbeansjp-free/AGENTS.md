import {tempDir} from './helpers/temp-dir.mjs';
import {REVIEW_EXIT} from '../src/write-guidance.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {mergeCheck,kindOf,UNMET,UNDETERMINED,readOnlyGh,revocationLines,closingReferences,bodyReferences,stopArea,openRecord,AUTO_MERGE_GRACE_MS} from '../src/merge-check.mjs';
import {loadReviewStatus,parseVerdict,sha256,verifyEvidenceChain,previousReviews,linkedReviewGroup,readReviewSplitSnapshot,verifyRetainedSplitSnapshots} from '../src/review-evidence.mjs';
import {readReviewSettlement,writeEvidence} from '../src/merge-evidence.mjs';
import {UNFILTERED} from '../src/action-rules.mjs';
import {toolDecision} from '../src/edit-context.mjs';
import {shellArg} from '../src/guidance-section.mjs';
import {MAX_BASE_MERGES} from '../src/base-merge.mjs';
import {localCheck as runLocalCheck} from '../src/local-check.mjs';
import {prReviewBranches,recordReview,readLedger,rememberQuestionHead,recordLegacyResolution,ledgerResolved,legacyResolved,detachedReviewRelevant,recordedReviewBranch,reviewRetirementChain,sameReviewRepository} from '../src/review-ledger.mjs';
import {CASES,hunk} from './helpers/light-cases.mjs';
import {WORKFLOW_CASES} from './helpers/workflow-forms.mjs';
// #2179: stdout is one JSON line, so in `2>&1 | tail -n 1` it is the last line, and it says to rerun merge-check unfiltered.
const lastRead=r=>{assert.equal(r.stdout.trim().split('\n').length,1,r.stdout);
 const read=JSON.parse(`${r.stderr}${r.stdout}`.trim().split('\n').at(-1)).rules.read;assert.equal(read,UNFILTERED);assert.match(read,/merge-checkを絞らずに実行し直して全部読む/);};
// #2179: run with stdout and stderr on one file as `2>&1` does, so the order the CLI wrote them in is kept; the last line is the JSON.
function mergedLast(args,env){
 const dir=tempDir('asc-mc-');
 try{
  const file=path.join(dir,'out.txt'),fd=fs.openSync(file,'w');
  let r;try{r=spawnSync(process.execPath,[cli,'merge-check',...args],{stdio:['ignore',fd,fd],env,cwd:dir});}finally{fs.closeSync(fd);}
  const lines=fs.readFileSync(file,'utf8').trim().split('\n');
  return {status:r.status,lines,last:JSON.parse(lines.at(-1))};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const REPO='o/r',HEAD='a'.repeat(40),REVIEWED='b'.repeat(40),MAIN='c'.repeat(40),MERGE='d'.repeat(40),MB='e'.repeat(40);
const GRANT='2026-11-27T10:00:00+09:00';

// A GitHub of one PR, answered by route. Tests change one field to make one item fail.
function world(){
 return {
  pr:{number:7,state:'OPEN',isDraft:false,merged:false,mergedAt:null,headRefOid:HEAD,headRefName:'feature',headRepository:{nameWithOwner:REPO},baseRefName:'main',baseRefOid:MAIN,mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,isInMergeQueue:false,mergeQueueEntry:null,autoMergeRequest:null,mergeCommit:null,body:'Relates to #1',
   closingIssuesReferences:{totalCount:0,nodes:[]}},
  threads:[{id:'t1',isResolved:true}],threadPage:100,
  rules:[{type:'pull_request'},{type:'required_status_checks',parameters:{strict_required_status_checks_policy:true,required_status_checks:[{context:'linux',integration_id:15368},{context:'mac',integration_id:15368}]}}],
  protection:{required_status_checks:{checks:[],contexts:[]}},
  runs:[{id:1,name:'linux',status:'completed',conclusion:'success',app:{id:15368},details_url:'https://github.com/o/r/actions/runs/11/job/1'},
   {id:2,name:'mac',status:'completed',conclusion:'success',app:{id:15368},details_url:'https://github.com/o/r/actions/runs/12/job/2'}],
  statuses:[],commits:[{sha:HEAD,commit:{message:'feat: x'}}],
  search:[],issues:{7:{body:'Relates to #1',created_at:'2026-11-28T00:00:00Z',updated_at:'2026-11-28T00:00:00Z',comments:0,pull_request:{}}},comments:{},
  commitInfo:{},compare:{[`main...${HEAD}`]:'ahead'},autoMergeAllowed:true
 };
}
// The route is read without merge-check's `--hostname github.com` (the CLI adds it, an injected runner does not), so the
// same fake answers both; the CLI tests that check the host read it from what was asked.
function runner(w,log=[]){
 return asked=>{
  const args=asked[0]==='api'&&asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked;
  log.push(args);
  const ok=data=>({status:0,stdout:JSON.stringify(data),stderr:''});
  if(w.fail?.(args))return {status:1,stdout:'',stderr:'HTTP 502'};
  if(args[1]==='graphql'&&args[3].includes('commits(first')){const nodes=w.prCommits??[{commit:{author:{user:{login:'a'}},committer:{user:{login:'a'}}}}];return ok({data:{repository:{pullRequest:{commits:{totalCount:w.prCommitsTotal??nodes.length,nodes}}}}});}
  if(args[1]==='graphql'&&args[3].includes('reviews(first')){const nodes=w.reviews??[];return ok({data:{repository:{pullRequest:{reviews:{totalCount:nodes.length,pageInfo:{hasNextPage:false,endCursor:null},nodes}}}}});}
  // The closer of a closed Issue (a finding decision's 対象外 #N): w.closedEvents[N] is its last closed event.
  if(args[1]==='graphql'&&args[3].includes('CLOSED_EVENT')){const n=/issue\(number:(\d+)\)/.exec(args[3])[1],i=w.issues[n]??{};return ok({data:{repository:{issue:{state:String(i.state).toUpperCase(),stateReason:i.state_reason?String(i.state_reason).toUpperCase():null,timelineItems:{nodes:w.closedEvents?.[n]?[w.closedEvents[n]]:[]}}}}});}
  if(args[1]==='graphql'){
   const after=/after:"(\d+)"/.exec(args[3])?.[1],start=after?Number(after):0;
   const nodes=w.threads.slice(start,start+w.threadPage),next=start+nodes.length<w.threads.length;
   // Only a query that selects autoMergeAllowed is answered with it, as GitHub does.
   return ok({data:{repository:{...(/\bautoMergeAllowed\b/.test(args[3])?{autoMergeAllowed:w.autoMergeAllowed}:{}),pullRequest:w.pr===null?null:{...w.pr,reviewThreads:{totalCount:w.threadsTotal??w.threads.length,pageInfo:{hasNextPage:next,endCursor:next?String(start+nodes.length):null},nodes}}}}});
  }
  const [route,query='']=args[1].split('?'),page=Number(/(?:^|&)page=(\d+)/.exec(query)?.[1]??1);
  const slice=list=>list.slice((page-1)*100,page*100);
  let m;
  // w.rulesError answers the rulesets route from page w.rulesErrorPage (default 1) on, as gh's stderr.
  if(route===`repos/${REPO}/rules/branches/main`)return w.rulesError&&page>=(w.rulesErrorPage??1)?{status:1,stdout:'',stderr:w.rulesError}:ok(slice(w.rules));
  // w.branchLater answers the branch route from its second read on (a base tip that moved during the check).
  if(route===`repos/${REPO}/branches/main`){w.branchReads=(w.branchReads??0)+1;return ok(w.branchReads>1&&w.branchLater?w.branchLater:w.branch??{protected:true,protection:w.protection});}
  if(route===`repos/${REPO}/branches/main/protection/required_status_checks`)return w.classicStrict===undefined?{status:1,stdout:'',stderr:w.protectionError??'HTTP 404'}:ok({strict:w.classicStrict});
  // w.runsAt answers other runs at the SHAs it names (a check read at another HEAD reads that commit's runs).
  if((m=/^repos\/o\/r\/commits\/(\w+)\/check-runs$/.exec(route))){const runs=w.runsAt?.[m[1]]??w.runs;return ok({total_count:runs.length,check_runs:slice(runs)});}
  // #2799: the check suites of a commit (none unless the world defines them).
  if(/^repos\/o\/r\/commits\/(\w+)\/check-suites$/.test(route)){const rows=w.suites??[];return ok({total_count:rows.length,check_suites:slice(rows)});}
  if(/^repos\/o\/r\/commits\/(\w+)\/status$/.test(route))return ok({total_count:w.statuses.length,statuses:slice(w.statuses)});
  // The list of a commit's statuses (every status, with its creator; the combined status above names none), and one GitHub App by slug
  // (w.apps[slug] is its id; an unknown slug is a 404, as for a private app read without access).
  if((m=/^repos\/o\/r\/commits\/(\w+)\/statuses$/.exec(route)))return ok(slice(w.statusList?.[m[1]]??w.statusList??[]));
  if((m=/^apps\/([\w-]+)$/.exec(route)))return w.apps?.[m[1]]===undefined?{status:1,stdout:'',stderr:'Not Found (HTTP 404)'}:ok({id:w.apps[m[1]],slug:m[1]});
  if((m=/^repos\/o\/r\/commits\/(\w+)$/.exec(route)))return ok(w.commitInfo[m[1]]??{});
  // A function answers a compare page by page (the commits of a PR with 250 or more of them).
  if((m=/^repos\/o\/r\/compare\/(.+)$/.exec(route))){const c=w.compare[decodeURIComponent(m[1])]??'diverged';return ok(typeof c==='string'?{status:c,files:[]}:typeof c==='function'?c(page):c);}
  // GitHub lists at most 250 commits of a PR here.
  if(route===`repos/${REPO}/pulls/7/commits`)return ok(slice(w.commits.slice(0,250)));
  // #2419: closed PRs of a head branch (query head=<owner>:<branch>), answered only when the world defines them.
  if(route===`repos/${REPO}/pulls`&&w.pulls)return ok(w.pulls[decodeURIComponent(/(?:^|&)head=([^&]*)/.exec(query)?.[1]??'')]??[]);
  // Git trees of the light world: sha `T<H|B>x<hex dir>` lists the files of that rev (head, or the base minus added files) one level down.
  if((m=/^repos\/o\/r\/git\/trees\/T([HB])x([0-9a-f]*)$/.exec(route))){
   const rev=m[1]==='H'?'head':'base',dir=Buffer.from(m[2],'hex').toString(),seen=new Map();
   for(const f of w.prFiles??[]){
    if(rev==='head'?f.status==='removed':f.status==='added')continue;
    const rest=dir?(f.filename.startsWith(dir+'/')?f.filename.slice(dir.length+1):null):f.filename;
    if(rest===null)continue;
    const [seg,...more]=rest.split('/');
    seen.set(seg,more.length?{path:seg,type:'tree',mode:'040000',sha:`T${m[1]}x${Buffer.from(dir?`${dir}/${seg}`:seg).toString('hex')}`}:{path:seg,type:'blob',mode:w.modes?.[rev]?.[f.filename]??'100644',sha:'e'.repeat(40)});
   }
   const tree=[...seen.values()];
   return ok({truncated:w.truncatedTrees??false,tree:w.truncatedTrees?tree.slice(0,0):tree});
  }
  if((m=/^repos\/o\/r\/git\/trees\/(\w+)$/.exec(route)))return ok(w.trees?.[m[1]]??{truncated:false,tree:[]});
  if(route==='search/issues'){const items=w.search;return ok({total_count:w.searchTotal??items.length,incomplete_results:w.incomplete??false,items:slice(items)});}
  if((m=/^repos\/(\w+\/\w+)\/issues\/(\d+)$/.exec(route)))return ok(w.issues[m[2]]);
  if((m=/^repos\/(\w+\/\w+)\/issues\/(\d+)\/comments$/.exec(route)))return ok(slice(w.comments[m[2]]??[]));
  if(route===`repos/${REPO}/pulls/7/files`)return ok(slice(w.prFiles??[]));
  // Contents routes answer only for ?ref=main (the base): reading the default branch must find nothing.
  const onBase=query==='ref=main';
  if(route===`repos/${REPO}/contents/.agent-skill-chain/light-path.json`)return w.lightConfigError?{status:1,stdout:'',stderr:w.lightConfigError}:![w.configRef??'main',...(w.configAlso??[])].map(r=>`ref=${r}`).includes(query)||w.lightConfig===undefined?{status:1,stdout:'',stderr:'HTTP 404'}:ok({content:Buffer.from(JSON.stringify(w.lightConfig)).toString('base64')});
  // The review evidence setting answers on the base like light-path.json (404 when unset).
  if(route===`repos/${REPO}/contents/.agent-skill-chain/review-evidence.json`)return w.evidenceConfigError?{status:1,stdout:'',stderr:w.evidenceConfigError}:(!onBase&&query!==`ref=${w.branch.commit?.sha}`)||w.evidenceConfig===undefined?{status:1,stdout:'',stderr:'HTTP 404'}:ok({content:Buffer.from(typeof w.evidenceConfig==='string'?w.evidenceConfig:JSON.stringify(w.evidenceConfig)).toString('base64')});
  if(route===`repos/${REPO}/contents/.github/workflows`)return onBase&&w.workflows?ok(Object.keys(w.workflows).map(n=>({type:'file',path:`.github/workflows/${n}`}))):{status:1,stdout:'',stderr:'HTTP 404'};
  // A changed file's text at ?ref=<head> or ?ref=<merge base> (never the base tip; absent at the base for an added file: 404; w.big gives an unreadable >1MB answer).
  const onOld=query===`ref=${MB}`;
  if((query===`ref=${HEAD}`||onOld)&&(m=/^repos\/o\/r\/contents\/(.+)$/.exec(route))&&!/^\.(github|agent-skill-chain)\//.test(decodeURIComponent(m[1]))){
   const p=decodeURIComponent(m[1]),rev=onOld?'base':'head',f=(w.prFiles??[]).find(f=>f.filename===p);
   const text=w.texts?.[rev]?.[p]??(!f||(onOld?f.status==='added':f.status==='removed')?null:rev==='head'?'x\n':'y\n');
   if(text===null||w.gone?.includes(`${rev}:${p}`))return {status:1,stdout:'',stderr:'HTTP 404'};
   return ok(w.big===p?{type:'file',content:'',size:5,encoding:'none'}:{type:'file',content:Buffer.from(text).toString('base64'),size:text.length});
  }
  if((m=/^repos\/o\/r\/contents\/\.github\/workflows\/(.+)$/.exec(route)))return !onBase?{status:1,stdout:'',stderr:'HTTP 404'}:ok({content:Buffer.from(w.workflows[m[1]]).toString('base64')});
  // The workflow runs on one commit of any event (no event= query), answered only when the world defines them: mergeCommitChecks
  // binds each check run to its run's event by the check suite.
  if(route===`repos/${REPO}/actions/runs`&&w.commitRuns&&!/(?:^|&)event=/.test(query)){const sha=/(?:^|&)head_sha=([0-9a-f]+)/.exec(query)?.[1],rows=w.commitRuns.filter(r=>r.head_sha===sha);return ok({total_count:rows.length,workflow_runs:slice(rows)});}
  // #2488: the workflow runs of merge groups (event=merge_group), answered only when the world defines them.
  if(route===`repos/${REPO}/actions/runs`&&w.groupRuns){const sha=/(?:^|&)head_sha=([0-9a-f]+)/.exec(query)?.[1],rows=w.groupRuns.filter(r=>!sha||r.head_sha===sha);return ok({total_count:rows.length,workflow_runs:rows});}
  if(/^repos\/(\w+\/\w+)\/pulls\/(\d+)$/.test(route))return ok({review_comments:0});
  if(/^repos\/(\w+\/\w+)\/pulls\/(\d+)\/comments$/.test(route))return ok([]);
  return {status:1,stdout:'',stderr:`unknown route ${args[1]}`};
 };
}
const base={repo:REPO,pr:7,head:HEAD,base:'main',reviewed:HEAD};
const run=(w,options={},log)=>mergeCheck({...base,...options},{runner:runner(w,log),sleep:()=>{}});
const status=(result,name)=>result.items.find(i=>i.name===name)?.status;

test('a ready PR passes every item and only read-only gh calls are made',()=>{
 const log=[],result=run(world(),{},log);
 assert.equal(result.passed,true,JSON.stringify(result.items));
 assert.deepEqual(result.items.map(i=>[i.name,i.status]),[['head','pass'],['base','pass'],['state','pass'],['mergeState','pass'],['reviewEvidence','info'],['reviewedHead','pass'],['requiredChecks','pass'],['upToDate','pass'],['mergeQueue','info'],['threads','pass'],['revocation','not-applicable'],['closing','info']]);
 assert.equal(result.ghCalls,log.length);
 // Written independently of the implementation: no write flag or write subcommand reaches gh.
 for(const args of log){assert.equal(args[0],'api');assert(!args.some(a=>['-X','--method','-F','--field','--input'].includes(a)));if(args[1]==='graphql')assert.doesNotMatch(args[3],/mutation/);}
});

// #2831: a long check makes every GitHub read again, and its read begins at that second read only when every answer is
// the same; the expiry itself stays the same.
test('#2831: a long check binds its pass to a second read of the same content, and keeps the first start on any change',()=>{
 const timed=(w,{confirmAfterMs,change=()=>{}}={},options={})=>{
  const calls=[];let prReads=0;const inner=runner(w);
  const result=mergeCheck({...base,...options},{runner:args=>{
   const isPr=args[1]==='graphql'&&args[3].includes('reviewThreads');
   if(isPr&&++prReads===2)change(w);
   // Each read takes a moment, so a later read starts at a later millisecond.
   const until=Date.now()+2;while(Date.now()<until);
   calls.push(Date.now());return inner(args);
  },sleep:()=>{},...(confirmAfterMs===undefined?{}:{confirmAfterMs})});
  return {result,calls,prReads};
 };
 const usual=timed(world());
 assert.equal(usual.result.passed,true);assert.equal(usual.prReads,1,'a quick check reads the PR once');
 assert(Date.parse(usual.result.read.startedAt)<usual.calls[0],'the read counts from before its first read');
 const long=timed(world(),{confirmAfterMs:0});
 assert.equal(long.result.passed,true);assert.equal(long.prReads,2,'a long check reads the PR again');
 const lastFirstRead=long.calls[usual.calls.length-1];
 assert(Date.parse(long.result.read.startedAt)>=lastFirstRead,'the read counts from the second read, after every read of the judgement');
 assert(Date.parse(long.result.read.startedAt)<=Date.parse(long.result.read.finishedAt));
 assert.deepEqual(long.result.read.content,usual.result.read.content,'the content bound is the one both reads gave');
 // Anything bound that changed between the reads, or a revocation answer that changed, keeps the first start.
 for(const [why,change,options] of [
  ['a thread reopened',w=>{w.threads=[{id:'t1',isResolved:false}];}],
  ['the body changed',w=>{w.pr.body='Relates to #2';}],
  ['the HEAD moved',w=>{w.pr.headRefOid=MAIN;}],
  ['a required check reran',w=>{w.runs=w.runs.map(r=>({...r,id:r.id+10,details_url:r.details_url.replace('/runs/1','/runs/2')}));}],
  ['the base moved',w=>{w.pr.baseRefOid='9'.repeat(40);}],
  ['the review decision changed',w=>{w.pr.reviewDecision='CHANGES_REQUESTED';}],
  ['the PR entered the merge queue',w=>{w.pr.isInMergeQueue=true;}],
  ['the base became strict',w=>{w.rules=w.rules.map(r=>r.type==='required_status_checks'?{...r,parameters:{...r.parameters,strict_required_status_checks_policy:false}}:r);}],
  ['the grant was revoked',w=>{w.search=[{number:7,repository_url:`https://api.github.com/repos/${REPO}`,user:{login:'u'},body:'x',created_at:'2026-11-28T00:00:00Z',updated_at:'2026-11-28T00:00:00Z'}];w.comments[7]=[{id:1,body:'asc-merge-grant-revoked',author_association:'OWNER',user:{id:41,login:'u'},created_at:'2026-11-28T00:00:00Z',updated_at:'2026-11-28T00:00:00Z'}];w.issues[7].comments=1;},{grantAt:GRANT,scopes:[{kind:'repo',value:REPO}]}],
 ]){
  const changed=timed(world(),{confirmAfterMs:0,change},options);
  assert.equal(changed.result.passed,true,`${why}: the verdict is the first read's`);
  assert.equal(changed.prReads,2,why);
  assert(Date.parse(changed.result.read.startedAt)<changed.calls[0],`${why}: the first start stays`);
 }
});

// (CodeRabbit) A read answered in two ways within the check, or a read that failed and answers on the second read, keeps
// the first start (an item may have used the earlier answer or the failure).
test('#2831 (CodeRabbit): a long check keeps the first start when a read was answered otherwise within the check, or failed',()=>{
 const timed=(w,flip)=>{
  const calls=[];const inner=runner(w);let seen=0;
  const result=mergeCheck({...base},{runner:args=>{
   const until=Date.now()+2;while(Date.now()<until);
   calls.push(Date.now());const answer=flip(args,++seen);return answer??inner(args);
  },sleep:()=>{},confirmAfterMs:0});
  return {result,calls};
 };
 const isPr=args=>args[1]==='graphql'&&args[3].includes('reviewThreads');
 // The PR's merge state UNKNOWN at the first read, CLEAN at the next ones (the check reads it again after a wait).
 let prReads=0;
 const twice=timed(world(),args=>{if(!isPr(args)||++prReads>1)return null;const w=world();w.pr.mergeStateStatus='UNKNOWN';return runner(w)(args);});
 assert.equal(twice.result.passed,true,JSON.stringify(twice.result.items));assert(prReads>=2,`read, and read after the wait: ${prReads}`);
 assert(Date.parse(twice.result.read.startedAt)<twice.calls[0],'two answers within the check: the first start stays');
 // A read that failed (the review evidence setting: absent at first) and answers on the second read.
 const w=world();w.evidenceConfig={required:false};let failed=0;
 const once=timed(w,args=>String(args[1]).includes('review-evidence.json')&&!failed++?{status:1,stdout:'',stderr:'HTTP 404'}:null);
 assert.equal(failed>1,true,'the setting was read again');
 assert.equal(once.result.passed,true,JSON.stringify(once.result.items));
 assert(Date.parse(once.result.read.startedAt)<once.calls[0],'a read that failed, then answered: the first start stays');
 // The same failure again is the same answer: the start moves to the second read.
 const same=timed(world(),()=>null);
 assert(Date.parse(same.result.read.startedAt)>same.calls[0],'reads that failed alike both times (absent settings) do not keep the first start');
});

test('#2437: a before-merge check binds what it read of the PR and when, not its verdict',()=>{
 const passed=run(world()),failed=run(world(),{reviewed:MAIN});
 assert.equal(passed.passed,true);assert.equal(failed.passed,false);
 const {startedAt,finishedAt,content}=passed.read;
 assert(Date.parse(startedAt)<=Date.parse(finishedAt));assert.equal(finishedAt,passed.observedAt);
 assert.equal(content.head,HEAD);assert.equal(content.base,'main');assert.equal(content.baseSha,passed.baseSha);assert.equal(content.repo,REPO);assert.equal(content.pr,7);
 // Lists are bound by count and digest, so the record stays within the hook's 64 KiB (#2441 CodeRabbit).
 assert(content.checks.count>0&&/^[0-9a-f]{64}$/.test(content.checks.sha256),'the required checks read');assert(content.threads.count>0&&/^[0-9a-f]{64}$/.test(content.threads.sha256),'the review threads read');assert.match(content.bodySha256,/^[0-9a-f]{64}$/);
 // The same reads judged against another reviewed HEAD fail, and read the same content: the content is the PR, not the verdict.
 assert.deepEqual(failed.read.content,content);
 // (#2441 CodeRabbit) A check whose expected HEAD is not the PR's reads the checks of another commit: the content names
 // the PR's HEAD, so it leaves those checks out, and does not equal a read at the PR's HEAD.
 const elsewhere=world();elsewhere.runsAt={[MAIN]:elsewhere.runs.map(r=>({...r,conclusion:'failure'}))};
 const other=run(elsewhere,{head:MAIN});assert.equal(other.passed,false);assert.equal(other.read.content.head,HEAD);assert.equal(other.read.content.checks,null);
 assert.notDeepEqual(other.read.content,content);
 // 2000 resolved threads (20 pages): the read stays small enough for the pass record the hook reads (64 KiB).
 const many=world();many.threads=Array.from({length:2000},(_,i)=>({id:`thread-${i}`,isResolved:true}));
 const large=run(many);assert.equal(large.passed,true,JSON.stringify(large.items));assert.equal(large.read.content.threads.count,2000);
 assert(Buffer.byteLength(JSON.stringify(large.read))<2048);
 // Another read (a check that failed, then passed on the rerun) is other content.
 const w=world();w.runs[1].conclusion='failure';assert.notDeepEqual(run(w).read.content,content);
 const v=world();v.threads[0].isResolved=false;assert.notDeepEqual(run(v).read.content,content);
 // After a merge nothing is bound (no merge evidence is written then).
 assert.equal(run(world(),{afterMerge:true,reviewed:null}).read,undefined);
});

test('each violation fails its item and the whole check',()=>{
 const cases=[
  ['head',w=>{w.pr.headRefOid=MAIN;}],
  ['base',w=>{w.pr.baseRefName='develop';}],
  ['state',w=>{w.pr.isDraft=true;}],
  ['mergeState',w=>{w.pr.mergeStateStatus='BEHIND';}],
  ['mergeState',w=>{w.pr.mergeStateStatus='DIRTY';}],
  ['threads',w=>{w.threads.push({id:'t2',isResolved:false});}],
  ['requiredChecks',w=>{w.runs[1].conclusion='failure';}],
  ['requiredChecks',w=>{w.runs.pop();}],
  ['requiredChecks',w=>{w.runs[1].app.id=1;}]
 ];
 for(const [name,change] of cases){const w=world();change(w);const result=run(w);assert.equal(result.passed,false,name);assert.notEqual(status(result,name),'pass',name);}
});

test('BEHIND names update-branch and a cancelled required check names the rerun, without running them',()=>{
 const w=world();w.pr.mergeStateStatus='BEHIND';w.runs[1].conclusion='cancelled';
 const log=[],result=run(w,{},log);
 assert.match(result.items.find(i=>i.name==='mergeState').next[0],/^gh pr update-branch 7 --repo o\/r$/);
 const checks=result.items.find(i=>i.name==='requiredChecks');
 assert.equal(checks.status,'fail');assert.deepEqual(checks.next,['gh run rerun 12 --failed --repo o/r']);
 assert(log.every(a=>a[0]==='api'));
});

test('a pending required check is pending, not success; the latest run of a name decides',()=>{
 const w=world();w.runs.push({id:3,name:'mac',status:'in_progress',conclusion:null,app:{id:15368}});
 assert.equal(status(run(w),'requiredChecks'),'pending');
 const again=world();again.runs[1].conclusion='cancelled';again.runs.push({id:5,name:'mac',status:'completed',conclusion:'success',app:{id:15368}});
 assert.equal(status(run(again),'requiredChecks'),'pass');
});

test('missing required check settings fail unless the project names the checks',()=>{
 const w=world();w.rules=[{type:'pull_request'}];
 const missing=run(w);
 assert.equal(status(missing,'requiredChecks'),'missing');assert.equal(missing.passed,false);
 assert.match(missing.items.find(i=>i.name==='requiredChecks').detail,/local-check <worktree>.*--local-check <evidence>/);
 // A local command name alone has no corresponding GitHub check run or status.
 assert.equal(status(run(w,{requireChecks:['npm test']}),'requiredChecks'),'fail');
 w.statuses=[{context:'ci',state:'success'}];
 assert.equal(status(run(w,{requireChecks:['ci']}),'requiredChecks'),'pass');
 w.protection={required_status_checks:{checks:[],contexts:['ci']}};w.statuses=[{context:'ci',state:'pending'}];
 assert.equal(status(run(w),'requiredChecks'),'pending');
});

test('unreadable or short reads fail instead of reading as empty',()=>{
 const threads=world();threads.threadsTotal=5;assert.equal(run(threads).items[0].status,'unreadable');
 const nullPr=world();nullPr.pr=null;assert.equal(run(nullPr).passed,false);
 const rules=world();rules.fail=a=>a[1].startsWith('repos/o/r/rules/');assert.equal(status(run(rules),'requiredChecks'),'unreadable');
 const runs=world();runs.fail=a=>a[1].includes('/check-runs');assert.equal(status(run(runs),'requiredChecks'),'unreadable');
 const unknown=world();unknown.pr.mergeStateStatus='UNKNOWN';assert.equal(status(run(unknown),'mergeState'),'unreadable');
});

test('review threads are read across pages and checked against totalCount',()=>{
 const w=world();w.threadPage=2;w.threads=[1,2,3,4,5].map(i=>({id:`t${i}`,isResolved:i!==5}));
 const result=run(w);assert.equal(status(result,'threads'),'fail');assert.deepEqual(result.items.find(i=>i.name==='threads').unresolved,['t5']);
});

test('the reviewed HEAD accepts only a chain of clean merges of the base on it',()=>{
 // HEAD = merge(M1, MAIN), M1 = merge(REVIEWED, B1). Each merge brings exactly the PR side's files onto its base parent.
 const M1='e'.repeat(40),B1='f'.repeat(40),file=(filename,sha,status='modified')=>({filename,sha,status});
 const make=(change=()=>{})=>{
  const w=world();
  w.commitInfo[HEAD]={parents:[{sha:M1},{sha:MAIN}],commit:{tree:{sha:'th'}}};w.commitInfo[M1]={parents:[{sha:REVIEWED},{sha:B1}],commit:{tree:{sha:'tm'}}};w.commitInfo[REVIEWED]={commit:{tree:{sha:'tr'}}};
  Object.assign(w.compare,{
   [`${MAIN}...main`]:'identical',[`${B1}...main`]:'ahead',
   [`${MAIN}...${M1}`]:{status:'diverged',files:[file('src/a.mjs','1'),file('docs/new.md','2','added')]},
   [`${M1}...${MAIN}`]:{status:'diverged',files:[file('README.md','3')]},
   [`${MAIN}...${HEAD}`]:{status:'ahead',merge_base_commit:{sha:MAIN},files:[file('src/a.mjs','1'),file('docs/new.md','2','added')]},
   [`${B1}...${REVIEWED}`]:{status:'diverged',files:[file('src/a.mjs','1')]},
   [`${REVIEWED}...${B1}`]:{status:'diverged',files:[file('test/b.mjs','4')]},
   [`${B1}...${M1}`]:{status:'ahead',merge_base_commit:{sha:B1},files:[file('src/a.mjs','1')]}
  });
  change(w);return w;
 };
 const check=w=>run(w,{reviewed:REVIEWED}).items.find(i=>i.name==='reviewedHead');
 const ok=check(make());assert.equal(ok.status,'pass',ok.detail);assert.equal(ok.chain.length,2);
 const cases=[
  w=>{w.commitInfo[M1]={parents:[{sha:REVIEWED}]};},                                  // a plain commit after the review
  w=>{w.commitInfo[HEAD]={parents:[{sha:MAIN},{sha:M1}]};},                           // the PR side is not the first parent
  w=>{w.compare[`${B1}...main`]='diverged';},                                       // the merged parent is not on the base
  w=>{w.compare[`${M1}...${MAIN}`].files.push(file('src/a.mjs','9'));},              // both sides changed a path
  w=>{w.compare[`${MAIN}...${HEAD}`].files.push(file('src/extra.mjs','5','added'));},// the merge added its own change
  w=>{w.compare[`${MAIN}...${HEAD}`].files[0].sha='8';},                             // the merge edited the PR change
  w=>{w.compare[`${MAIN}...${HEAD}`].files.pop();},                                  // the merge dropped a PR change
  w=>{w.compare[`${MAIN}...${HEAD}`].merge_base_commit={sha:B1};},                   // the base parent is not an ancestor
  w=>{w.compare[`${B1}...${REVIEWED}`].files=Array.from({length:300},(_,i)=>file(`f${i}`,'1'));}, // the file list is truncated
  w=>{w.trees={th:{truncated:false,tree:[{path:'src/a.mjs',mode:'100755'}]},tm:{truncated:false,tree:[{path:'src/a.mjs',mode:'100644'}]}};}, // the merge changed a mode
  w=>{w.trees={th:{truncated:true,tree:[]}};}                                         // the tree is truncated
 ];
 for(const [n,change] of cases.entries()){const r=check(make(change));assert.notEqual(r.status,'pass',`case ${n}: ${r.detail}`);}
 // #2306 (astra M1): both sides made the same change to src/a.mjs, so the merge brings nothing for it onto the base.
 // That resolves nothing by hand and is a clean merge (host-session has nothing to show for it either: base-merge.mjs).
 const modes=(merge,pr,onBase)=>({th:{truncated:false,tree:[{path:'src/a.mjs',mode:merge},{path:'docs/new.md',mode:'100644'}]},tm:{truncated:false,tree:[{path:'src/a.mjs',mode:pr},{path:'docs/new.md',mode:'100644'}]},tb:{truncated:false,tree:[{path:'src/a.mjs',mode:onBase}]},tr:{truncated:false,tree:[{path:'src/a.mjs',mode:pr}]}});
 const alike=(change=()=>{})=>make(w=>{
  w.commitInfo[MAIN]={commit:{tree:{sha:'tb'}}};w.compare[`${M1}...${MAIN}`].files.push(file('src/a.mjs','1'));
  w.compare[`${MAIN}...${HEAD}`].files=[file('docs/new.md','2','added')];w.trees=modes('100644','100644','100644');change(w);});
 const same=check(alike());assert.equal(same.status,'pass',same.detail);
 assert.match(check(alike(w=>{w.trees=modes('100644','100644','100755');})).detail,/the merge changed the file mode of src\/a\.mjs/,'One content, two modes: the merge chose one');
 assert.match(check(alike(w=>{w.compare[`${MAIN}...${HEAD}`].files.push(file('src/a.mjs','8'));})).detail,/the merge differs from the PR side's changes at src\/a\.mjs/,'The merge edited the path both sides changed alike');
 assert.match(check(alike(w=>{w.compare[`${M1}...${MAIN}`].files.at(-1).status='removed';})).detail,/both sides changed src\/a\.mjs/,'Changed on one side, removed on the other');
 // A rename GitHub pairs on one list and not on the other is the same change.
 const renamed=check(make(w=>{
  w.compare[`${MAIN}...${M1}`].files[1]={filename:'docs/new.md',previous_filename:'docs/old.md',sha:'2',status:'renamed'};
  w.compare[`${MAIN}...${HEAD}`].files[1]=file('docs/old.md','7','removed');w.compare[`${MAIN}...${HEAD}`].files.push(file('docs/new.md','2','added'));}));
 assert.equal(renamed.status,'pass',renamed.detail);
});

test('under a strict base the PR HEAD must contain the base; otherwise it is reported only',()=>{
 const behind=world();behind.compare[`main...${HEAD}`]='diverged';
 assert.equal(status(run(behind),'upToDate'),'fail');assert.equal(run(behind).passed,false);
 behind.rules[1].parameters.strict_required_status_checks_policy=false;
 assert.equal(status(run(behind),'upToDate'),'info');assert.equal(run(behind).passed,true);
 // Branch protection: the summary has no strict flag, so it is read from the protection endpoint.
 Object.assign(behind.protection,{enabled:true,required_status_checks:{checks:[],contexts:['linux']}});
 behind.classicStrict=true;assert.equal(status(run(behind),'upToDate'),'fail');
 behind.classicStrict=false;assert.equal(status(run(behind),'upToDate'),'info');
 // Without admin rights the endpoint answers 403 or 404: strict is unknown and GitHub's mergeStateStatus decides.
 delete behind.classicStrict;
 for(const error of ['HTTP 404','HTTP 403']){
  behind.protectionError=error;
  behind.pr.mergeStateStatus='CLEAN';
  const clean=run(behind),up=clean.items.find(i=>i.name==='upToDate');
  assert.equal(up.status,'info',error);assert.equal(clean.passed,true,error);
  assert.match(up.detail,/strict setting could not be read, so mergeStateStatus CLEAN decided this/);
  behind.pr.mergeStateStatus='BEHIND';
  const late=run(behind),lateUp=late.items.find(i=>i.name==='upToDate');
  assert.equal(lateUp.status,'fail',error);assert.equal(late.passed,false,error);
  assert.match(lateUp.detail,/mergeStateStatus BEHIND decided this: GitHub requires/);
 }
 // A strict ruleset still requires the base, whatever the unreadable protection and mergeStateStatus say.
 behind.pr.mergeStateStatus='CLEAN';behind.rules[1].parameters.strict_required_status_checks_policy=true;
 assert.equal(status(run(behind),'upToDate'),'fail');
 const hidden=world();hidden.branch={protected:true};assert.equal(status(run(hidden),'requiredChecks'),'unreadable');
});

test('#2281: base settings of the wrong type fail on the GitHub check path too, not only on the local-check path',()=>{
 // The issue's reproduction: a ruleset of the wrong type, an unprotected branch and a successful --require-check.
 const make=change=>{const w=world();w.rules=[];w.branch={protected:false};w.statuses=[{context:'ci',state:'success'}];change(w);return w;};
 assert.equal(run(make(()=>{}),{requireChecks:['ci']}).passed,true,'the well-formed base passes');
 for(const [why,change] of [
  ['a ruleset type that is not a string',w=>{w.rules=[{type:7}];}],
  ['a ruleset that is not an object',w=>{w.rules=[null];}],
  ['required checks that are not a list',w=>{w.rules=[{type:'required_status_checks',parameters:{strict_required_status_checks_policy:false,required_status_checks:'ci'}}];}],
  ['a strict policy that is not a boolean',w=>{w.rules=[{type:'required_status_checks',parameters:{strict_required_status_checks_policy:'true',required_status_checks:[{context:'ci'}]}}];}],
  ['a protected flag that is not a boolean',w=>{w.branch={protected:'false'};}],
  ['a missing protected flag',w=>{w.branch={};}]
 ]){
  const r=run(make(change),{requireChecks:['ci']});
  assert.equal(r.passed,false,why);assert.equal(status(r,'requiredChecks'),'unreadable',why);
  assert.match(r.items.find(i=>i.name==='requiredChecks').detail,/cannot confirm/,why);
 }
 // A required check of the ruleset (or the default branch rules) is not dropped either: the default world still checks it.
 const behind=world();behind.compare[`main...${HEAD}`]='diverged';behind.rules[1].parameters.strict_required_status_checks_policy='false';
 assert.equal(run(behind).passed,false,'a strict policy of the wrong type never reads as "not required"');
 // A classic protection whose enabled flag is not false is read for its strict setting (unknown: mergeStateStatus decides).
 const classic=world();classic.compare[`main...${HEAD}`]='diverged';classic.rules=[{type:'pull_request'}];classic.pr.mergeStateStatus='BEHIND';
 classic.branch={protected:true,protection:{enabled:'true',required_status_checks:{contexts:['ci'],checks:[]}}};classic.statuses=[{context:'ci',state:'success'}];
 assert.equal(status(run(classic),'upToDate'),'fail');
 // Check runs whose ids are not integers cannot be ordered, so the latest run is unknown.
 const ids=world();ids.runs=[{id:'x',name:'linux',status:'completed',conclusion:'failure',app:{id:15368}},{id:1,name:'linux',status:'completed',conclusion:'success',app:{id:15368}},ids.runs[1]];
 assert.equal(status(run(ids),'requiredChecks'),'unreadable');
});

test('revocation lines count only at line start outside fenced code',()=>{
 // A broken line at line start is a revocation clue (SKILL.md): list, heading, emphasis marks and spelling breaks.
 for(const line of ['- asc-merge-grant-revoked scope=o/r','1. asc-merge-grant-revoked','**asc-merge-grant-revoked**','# asc-merge-grant-revoked','asc_merge_grant_revoked scope=o/r','asc-merge-grant-revoke at=x'])assert.equal(revocationLines(line).length,1,line);
 assert.equal(revocationLines('text then asc-merge-grant-revoked').length,0);
 assert.deepEqual(revocationLines('x\nasc-merge-grant-revoked scope=o/r at=2026-12-01T00:00:00+09:00'),['asc-merge-grant-revoked scope=o/r at=2026-12-01T00:00:00+09:00']);
 assert.equal(revocationLines('> ASC-merge-grant-revoked broken').length,1);
 assert.equal(revocationLines('> ```\n> asc-merge-grant-revoked scope=o/r\n> ```').length,1);
 assert.equal(revocationLines('see `asc-merge-grant-revoked` here\n```\nasc-merge-grant-revoked scope=x\n```\n~~~~\nasc-merge-grant-revoked\n~~~~').length,0);
 assert.equal(revocationLines('```\nunclosed\nasc-merge-grant-revoked').length,0);
});

test('a recorded grant is checked against the search hits and the target PR, by time',()=>{
 const line='asc-merge-grant-revoked scope=o/r at=2026-11-30T00:00:00+09:00';
 const w=world();w.search=[{number:9,repository_url:'https://api.github.com/repos/o/r'}];
 w.issues[9]={body:'note',created_at:'2026-11-20T00:00:00Z',updated_at:'2026-11-29T00:00:00Z',comments:1};
 w.comments[9]=[{id:1,body:line,created_at:'2026-11-29T00:00:00Z',updated_at:'2026-11-29T00:00:00Z'}];
 const scopes=[{kind:'repo',value:REPO}];
 const hit=run(w,{grantAt:GRANT,scopes});
 assert.equal(status(hit,'revocation'),'fail');assert.equal(hit.passed,false);assert.match(hit.items.find(i=>i.name==='revocation').hits[0].where,/#9 comment 1/);
 // A revocation older than the grant (a later re-grant) does not block.
 w.comments[9][0].created_at=w.comments[9][0].updated_at='2026-11-26T00:00:00Z';
 assert.equal(status(run(w,{grantAt:GRANT,scopes}),'revocation'),'pass');
 // The target PR is read directly even when the search misses it.
 const direct=world();direct.issues[7].comments=1;direct.comments[7]=[{id:2,body:line,created_at:'2026-11-29T00:00:00Z',updated_at:'2026-11-29T00:00:00Z'}];
 assert.equal(status(run(direct,{grantAt:GRANT,scopes}),'revocation'),'fail');
 direct.comments[7][0].body='``` bad`\n'+line;assert.equal(status(run(direct,{grantAt:GRANT,scopes}),'revocation'),'fail');
 direct.comments[7][0].body='``` good\n'+line+'\n```';assert.equal(status(run(direct,{grantAt:GRANT,scopes}),'revocation'),'pass');
});

test('a revocation without a time, at the grant time or in a review edited after the grant counts',()=>{
 const line='asc-merge-grant-revoked scope=o/r';const scopes=[{kind:'repo',value:REPO}];
 const at=t=>{const w=world();w.issues[7].comments=1;w.comments[7]=[{id:2,body:line,created_at:t,updated_at:t}];return w;};
 assert.equal(status(run(at(null),{grantAt:GRANT,scopes}),'revocation'),'fail');
 assert.equal(status(run(at('2026-11-27T01:00:00Z'),{grantAt:GRANT,scopes}),'revocation'),'fail');
 assert.equal(status(run(at('2026-11-27T00:59:59Z'),{grantAt:GRANT,scopes}),'revocation'),'pass');
 const review=world();review.reviews=[{id:'r1',body:line,createdAt:'2026-11-20T00:00:00Z',submittedAt:'2026-11-20T00:00:00Z',updatedAt:'2026-11-29T00:00:00Z',lastEditedAt:'2026-11-29T00:00:00Z'}];
 assert.equal(status(run(review,{grantAt:GRANT,scopes}),'revocation'),'fail');
 review.reviews[0].updatedAt=review.reviews[0].lastEditedAt=null;
 assert.equal(status(run(review,{grantAt:GRANT,scopes}),'revocation'),'pass');
});

test('a search at the limit, incomplete or failing is not read as no revocation',()=>{
 const scopes=[{kind:'owner',value:'o'}];
 const limit=world();limit.searchTotal=1000;assert.equal(status(run(limit,{grantAt:GRANT,scopes}),'revocation'),'unreadable');
 const incomplete=world();incomplete.incomplete=true;assert.equal(status(run(incomplete,{grantAt:GRANT,scopes}),'revocation'),'unreadable');
 const broken=world();broken.fail=a=>a[1].startsWith('search/');assert.equal(status(run(broken,{grantAt:GRANT,scopes}),'revocation'),'unreadable');
 const comments=world();comments.issues[7].comments=3;assert.equal(status(run(comments,{grantAt:GRANT,scopes}),'revocation'),'unreadable');
 const log=[];run(world(),{grantAt:GRANT,scopes},log);
 assert(log.some(a=>a[1].startsWith('search/issues?q=')&&decodeURIComponent(a[1]).includes('"asc-merge-grant-revoked" user:o updated:>=2026-11-26')));
});

test('closing keywords and linked Issues are listed, not judged',()=>{
 const w=world();w.pr.body='Fixes #3\nRelates to #4';w.commits.push({sha:MAIN,commit:{message:'fix: y\n\ncloses o/r#5'}});
 w.pr.closingIssuesReferences={totalCount:1,nodes:[{number:3,repository:{nameWithOwner:REPO}}]};
 const result=run(w),closing=result.items.find(i=>i.name==='closing');
 assert.equal(result.passed,true);assert.equal(closing.status,'info');
 assert.deepEqual([closing.body,closing.commits.map(c=>c.ref),closing.linked],[['Fixes #3'],['closes o/r#5'],['o/r#3']]);
 assert.deepEqual(closingReferences('resolved: #8, fixed #9, prefix#1, closes https://github.com/o/r/issues/10'),['resolved: #8','fixed #9','closes https://github.com/o/r/issues/10']);
});

test('after merge the state, merge commit, HEAD and base are read back',()=>{
 const w=world();Object.assign(w.pr,{state:'MERGED',merged:true,mergedAt:'2026-12-01T00:00:00Z',mergeCommit:{oid:MERGE}});w.compare[`${MERGE}...main`]='ahead';w.commitInfo[MERGE]={commit:{tree:{sha:'t1'}},parents:[{sha:MAIN},{sha:HEAD}]};w.commitInfo[HEAD]={commit:{tree:{sha:'t1'}}};
 const result=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)});
 assert.equal(result.passed,true);assert.deepEqual(result.items.map(i=>[i.name,i.status]),[['head','pass'],['base','pass'],['merged','pass'],['mergeParent','pass'],['mergeTree','pass'],['mergeCommitOnBase','pass'],['issues','info']]);
 w.commitInfo[HEAD]={commit:{tree:{sha:'t2'}}};assert.equal(status(mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)}),'mergeTree'),'info');
 w.compare={};assert.equal(status(mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)}),'mergeCommitOnBase'),'fail');
 const open=world();assert.equal(status(mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(open)}),'merged'),'fail');
});

// #2488: the base's merge queue decides how the checked HEAD is merged (Issue #2488 のシナリオ表の番号).
const QUEUE_RULE={type:'merge_queue',parameters:{check_response_timeout_minutes:60,grouping_strategy:'ALLGREEN',max_entries_to_build:5,max_entries_to_merge:5,merge_method:'MERGE',min_entries_to_merge:1,min_entries_to_merge_wait_minutes:0}};
// Like this repo's main: rulesets only (classic protection off), no required review, and mergeable.
const queued=()=>{const w=world();Object.assign(w.pr,{id:'PR_kwDOtest7',isMergeQueueEnabled:true,mergeable:'MERGEABLE',reviewDecision:null});w.protection.enabled=false;w.rules.unshift({type:'deletion'},{type:'non_fast_forward'});w.rules.find(r=>r.type==='pull_request').parameters={required_approving_review_count:0,require_code_owner_review:false};w.rules.push(QUEUE_RULE);return w;};
test('#2488 1・14: without a merge queue the check is as before and says the HEAD is merged directly',()=>{
 const result=run(world()),q=result.items.find(i=>i.name==='mergeQueue');
 assert.equal(result.passed,true);assert.equal(q.status,'info');assert.equal(q.queue,false);assert.match(q.detail,/does not require a merge queue: gh pr merge 7 --merge --match-head-commit a{40} --repo o\/r merges this HEAD directly/);
 // A BLOCKED PR still fails without a queue.
 const blocked=world();blocked.pr.mergeStateStatus='BLOCKED';assert.equal(status(run(blocked),'mergeState'),'fail');
});
test('#2488 2: on a merge-queue base the same bound command queues the HEAD and merge-check says to wait with --after-merge',()=>{
 const result=run(queued()),q=result.items.find(i=>i.name==='mergeQueue');
 assert.equal(result.passed,true,JSON.stringify(result.items));
 assert.equal(q.status,'info');assert.equal(q.queue,true);assert.equal(q.mergeMethod,'MERGE');assert.equal(q.checkTimeoutMinutes,60);
 assert.match(q.detail,/adds this HEAD to the queue[\s\S]*not merged when the command returns/);
 assert.deepEqual(q.next[0],`gh pr merge 7 --merge --match-head-commit ${HEAD} --repo o/r`);
 assert.match(q.next[1],/--after-merge \(again every minute or two while it reports pending, for at most 70 minutes/);
 // Without the queue's settings (a queue set in classic branch protection) the bound is named without a number.
 const classic=queued();classic.rules.pop();assert.match(run(classic).items.find(i=>i.name==='mergeQueue').next[1],/the queue's check timeout plus 10 minutes/);
});
test('#2488 16: on a merge-queue base BLOCKED is not a failure by itself, BEHIND under strict still is, and an unreadable queue setting fails',()=>{
 const blocked=queued();blocked.pr.mergeStateStatus='BLOCKED';
 const r=run(blocked);assert.equal(r.passed,true,JSON.stringify(r.items));assert.equal(status(r,'mergeState'),'info');
 const behind=queued();behind.pr.mergeStateStatus='BEHIND';behind.compare[`main...${HEAD}`]='diverged';
 const b=run(behind);assert.equal(status(b,'mergeState'),'fail');assert.equal(status(b,'upToDate'),'fail');
 // Not strict: the queue tests the PR on the latest base, so a PR behind it is not taken in.
 const loose=queued();loose.rules.find(r=>r.type==='required_status_checks').parameters.strict_required_status_checks_policy=false;loose.compare[`main...${HEAD}`]='diverged';
 const l=run(loose),u=l.items.find(i=>i.name==='upToDate');assert.equal(l.passed,true);assert.equal(u.status,'info');assert.match(u.detail,/the merge queue tests it merged with the latest base/);
 // M1: BLOCKED is info only when nothing but the queue is read to block it. A missing approval, a conflict, a rule
 // merge-check does not read, classic protection on, or a field not read leaves it a failure (gh would leave auto-merge on).
 const blockedBy=(change,pattern)=>{const w=queued();w.pr.mergeStateStatus='BLOCKED';change(w);const m=run(w).items.find(i=>i.name==='mergeState');assert.equal(m.status,'fail',pattern.source);assert.match(m.detail,pattern);};
 blockedBy(w=>{w.pr.reviewDecision='REVIEW_REQUIRED';},/reviewDecision REVIEW_REQUIRED/);
 blockedBy(w=>{w.pr.reviewDecision='CHANGES_REQUESTED';},/reviewDecision CHANGES_REQUESTED/);
 blockedBy(w=>{delete w.pr.reviewDecision;},/reviewDecision unread/);
 blockedBy(w=>{w.pr.mergeable='CONFLICTING';},/mergeable CONFLICTING/);
 blockedBy(w=>{delete w.pr.mergeable;},/mergeable unread/);
 for(const type of ['required_signatures','required_deployments','required_linear_history','update','code_scanning','a_rule_added_later'])blockedBy(w=>{w.rules.push({type});},new RegExp(`does not read: ${type}`));
 blockedBy(w=>{delete w.protection.enabled;},/classic branch protection is on/);
 // N1: a pull_request rule parameter that reviewDecision may not reflect is a requirement not read, whatever its name.
 const prRule=w=>w.rules.find(r=>r.type==='pull_request');
 blockedBy(w=>{prRule(w).parameters={require_last_push_approval:true};w.pr.reviewDecision='APPROVED';},/require_last_push_approval true is not read/);
 blockedBy(w=>{prRule(w).parameters={required_reviewers:[{reviewer:{id:1,type:'Team'},file_patterns:['src/**'],minimum_approvals:1}]};},/required_reviewers/);
 blockedBy(w=>{prRule(w).parameters={a_parameter_added_later:'on'};},/a_parameter_added_later "on" is not read/);
 // The extra approval for unattributed changes: met only when every PR commit is attributed (read, all of them).
 const unattributed=w=>{prRule(w).parameters={require_extra_approval_for_unattributed_changes:true};};
 blockedBy(w=>{unattributed(w);w.prCommits=[{commit:{author:{user:null},committer:{user:{login:'a'}}}}];},/unattributed_changes is on/);
 blockedBy(w=>{unattributed(w);w.prCommitsTotal=101;},/unattributed_changes is on/);
 blockedBy(w=>{unattributed(w);w.fail=a=>a[1]==='graphql'&&a[3].includes('commits(first');},/unattributed_changes is on/);
 // A null review decision passes only when no pull_request rule asks for an approval; a rule without parameters is not read.
 blockedBy(w=>{prRule(w).parameters.required_approving_review_count=1;},/reviewDecision null while a pull_request rule asks/);
 blockedBy(w=>{prRule(w).parameters.require_code_owner_review=true;},/reviewDecision null while a pull_request rule asks/);
 blockedBy(w=>{delete prRule(w).parameters;},/a pull_request rule without readable parameters/);
 const counted=queued();counted.pr.mergeStateStatus='BLOCKED';counted.pr.reviewDecision='APPROVED';prRule(counted).parameters.required_approving_review_count=1;assert.equal(status(run(counted),'mergeState'),'info');
 // This repo's pull_request rule, with attributed commits: nothing else read blocks it.
 const live=queued();live.pr.mergeStateStatus='BLOCKED';prRule(live).parameters={allowed_merge_methods:['merge','squash','rebase'],dismiss_stale_reviews_on_push:true,dismissal_restriction:{allowed_actors:[],enabled:false},require_code_owner_review:false,require_extra_approval_for_unattributed_changes:true,require_last_push_approval:false,required_approving_review_count:0,required_review_thread_resolution:true,required_reviewers:[]};
 assert.equal(status(run(live),'mergeState'),'info');
 blockedBy(w=>{w.rulesError='HTTP 502';},/base rules could not be read/);
 const approved=queued();approved.pr.mergeStateStatus='BLOCKED';approved.pr.reviewDecision='APPROVED';assert.equal(status(run(approved),'mergeState'),'info');
 // Without a queue BLOCKED fails as before.
 const direct=world();direct.pr.mergeStateStatus='BLOCKED';Object.assign(direct.pr,{mergeable:'MERGEABLE',reviewDecision:null});assert.equal(status(run(direct),'mergeState'),'fail');
 const unknown=world();delete unknown.pr.isMergeQueueEnabled;
 const x=run(unknown);assert.equal(x.passed,false);assert.equal(status(x,'mergeQueue'),'unreadable');
});
// #2536: the contract between merge-check's mergeQueue.next and the merge hook.
test('the enqueuePullRequest that merge-check prints passes the merge hook only with the pass of that check',()=>{
 const repo=tempDir('asc-merge-check-enqueue-');
 try{
  const git=(...args)=>{const p=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
  const off=queued();off.autoMergeAllowed=false;
  const result=run(off),q=result.items.find(i=>i.name==='mergeQueue'),command=q.next[0];
  assert.equal(result.passed,true,JSON.stringify(result.items));assert.match(command,/enqueuePullRequest/);
  const decide=c=>toolDecision({session_id:'s',cwd:repo,tool_name:'Bash',tool_input:{command:c}},{env:{ASC_MERGE_GUARD:'1'}});
  // Before the pass is written the hook refuses the printed command; after, it lets the same bytes through.
  assert.equal(decide(command)?.decision,'deny');
  assert.equal(writeEvidence(result,{cwd:repo}).written,true);
  assert.equal(decide(command),null);
  // The same command for another HEAD or another PR's node id is refused by that pass.
  assert.equal(decide(command.replace(`h=${HEAD}`,`h=${'f'.repeat(40)}`))?.decision,'deny');
  assert.equal(decide(command.replace('id=PR_kwDOtest7','id=PR_kwDOother'))?.decision,'deny');
  // What the item tells the user agrees: the hook checks it.
  assert.match(q.detail,/The merge hook checks this command against this check's pass/);
 }finally{fs.rmSync(repo,{recursive:true,force:true});}
});

test('#2534: on a merge-queue base of a repository that does not allow auto-merge, the HEAD is queued by enqueuePullRequest bound to it',()=>{
 const enqueue=`gh api graphql -f query='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){mergeQueueEntry{state position enqueuedAt}}}' -f id=PR_kwDOtest7 -f h=${HEAD}`;
 const off=queued();off.autoMergeAllowed=false;
 const result=run(off),q=result.items.find(i=>i.name==='mergeQueue');
 assert.equal(result.passed,true,JSON.stringify(result.items));assert.equal(q.status,'info');assert.equal(q.queue,true);assert.equal(q.autoMergeAllowed,false);
 assert.equal(q.next[0],enqueue);assert.match(q.next[1],/--after-merge \(again every minute or two while it reports pending, for at most 70 minutes/);
 assert.match(q.detail,/does not allow auto-merge, so gh pr merge 7 --merge --match-head-commit a{40} --repo o\/r fails there[\s\S]*expectedHeadOid[\s\S]*not merged when the command returns/);
 assert.doesNotMatch(q.detail,/#\d/,'no Issue number in what users read');
 // Allowed: the guidance is the same as before (gh pr merge enables auto-merge, which queues it).
 const on=run(queued()).items.find(i=>i.name==='mergeQueue');
 assert.equal(on.next[0],`gh pr merge 7 --merge --match-head-commit ${HEAD} --repo o/r`);assert.equal(on.autoMergeAllowed,undefined);assert.match(on.detail,/gh enables auto-merge bound to it/);
 // Unreadable: said so, no command chosen, and the check does not pass.
 const unread=queued();delete unread.autoMergeAllowed;
 const u=run(unread),uq=u.items.find(i=>i.name==='mergeQueue');
 assert.equal(u.passed,false);assert.equal(uq.status,'unreadable');assert.equal(uq.next,undefined);assert.match(uq.detail,/whether o\/r allows auto-merge \(autoMergeAllowed\) could not be read/);
 // A node id that is not one is never put in a command.
 const odd=queued();odd.autoMergeAllowed=false;odd.pr.id="x' ; rm -rf /";
 const o=run(odd).items.find(i=>i.name==='mergeQueue');assert.equal(o.status,'unreadable');assert.equal(o.next,undefined);
 // Without a queue the setting is not needed: unreadable or off, the direct merge is as before.
 for(const value of [undefined,false]){const w=world();if(value===undefined)delete w.autoMergeAllowed;else w.autoMergeAllowed=value;const r=run(w);assert.equal(r.passed,true);assert.equal(r.items.find(i=>i.name==='mergeQueue').queue,false);}
 // After the enqueue, the stop of a queued PR has no auto-merge to disable.
 const queuedOff=queued();queuedOff.autoMergeAllowed=false;Object.assign(queuedOff.pr,{isInMergeQueue:true,mergeQueueEntry:{state:'AWAITING_CHECKS',position:1,enqueuedAt:'2026-12-24T01:00:00Z'}});
 const merged=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(queuedOff)}).items.find(i=>i.name==='merged');
 assert.equal(merged.status,'pending');assert.deepEqual(merged.stop,[`gh api graphql -f query='mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}' -f id=PR_kwDOtest7`]);
 // An auto-merge request enabled before the setting was turned off is still disabled by stop.
 const kept=queued();kept.autoMergeAllowed=false;Object.assign(kept.pr,{isInMergeQueue:true,autoMergeRequest:{enabledAt:'2026-12-24T01:00:00Z'},mergeQueueEntry:{state:'AWAITING_CHECKS',position:1,enqueuedAt:'2026-12-24T01:00:00Z'}});
 assert.deepEqual(mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(kept)}).items.find(i=>i.name==='merged').stop.at(-1),'gh pr merge 7 --disable-auto --repo o/r');
 // Not (yet) seen in the queue after an enqueue: a failure that says to read once more when the enqueue was just now.
 const gone=queued();gone.autoMergeAllowed=false;gone.groupRuns=[];
 const g=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(gone)}).items.find(i=>i.name==='merged');
 assert.equal(g.status,'fail');assert.match(g.detail,/enqueuePullRequest, which has no grace time here: when its answer named a queue entry less than a minute ago, read this once more/);
 // A permission revoked before GitHub shows the entry: stop (the dequeue) is given, bound to the enqueuedAt of the answer.
 assert.deepEqual(g.stop,[`gh api graphql -f query='mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}' -f id=PR_kwDOtest7`]);
 assert.match(g.detail,/run stop only while no other queueing of this PR was checked and permitted after that answer[\s\S]*enqueuedAt of that answer[\s\S]*cannot be stopped/);
 const goneAllowed=queued();goneAllowed.groupRuns=[];const ga=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(goneAllowed)}).items.find(i=>i.name==='merged');
 assert.doesNotMatch(ga.detail,/enqueuePullRequest/);assert.equal(ga.stop,undefined);
});
test('#2488 15: a PR already in the merge queue fails before merge and points to --after-merge',()=>{
 const w=queued();w.pr.isInMergeQueue=true;w.pr.mergeQueueEntry={state:'AWAITING_CHECKS',position:1};
 const r=run(w),state=r.items.find(i=>i.name==='state');
 assert.equal(r.passed,false);assert.equal(state.status,'fail');assert.match(state.detail,/already in the merge queue of main \(AWAITING_CHECKS\)[\s\S]*--after-merge/);
});
test('#2488 3・5・12: after the merge command, a PR in the queue is pending, auto-merge alone fails with the way to disable it, and a removed PR fails with its merge group runs',()=>{
 const after=w=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)});
 const inQueue=queued();Object.assign(inQueue.pr,{isInMergeQueue:true,mergeQueueEntry:{state:'AWAITING_CHECKS',position:2,enqueuedAt:'2026-12-24T01:00:00Z'}});
 const p=after(inQueue),merged=p.items.find(i=>i.name==='merged');
 assert.equal(p.passed,false);assert.equal(p.pending,true,'waiting, not failed (#2488 25)');assert.equal(merged.status,'pending');assert.match(merged.detail,/AWAITING_CHECKS, position 2[\s\S]*only after it is merged/);
 // M3: a revoked grant while queued: the way to take it out of the queue and disable auto-merge is given.
 assert.match(merged.detail,/merge permission is revoked[\s\S]*same enqueuedAt \(2026-12-24T01:00:00Z\)/);assert.equal(merged.enqueuedAt,'2026-12-24T01:00:00Z');assert.deepEqual(merged.stop,[`gh api graphql -f query='mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}' -f id=PR_kwDOtest7`,'gh pr merge 7 --disable-auto --repo o/r']);
 const oddId=queued();Object.assign(oddId.pr,{isInMergeQueue:true,id:"x' ; rm -rf /"});assert.deepEqual(after(oddId).items.find(i=>i.name==='merged').stop,['gh pr merge 7 --disable-auto --repo o/r'],'an id that is not a node id is not put in a command');
 // Q1: auto-merge enabled just now (GitHub may not show the queue entry yet) waits for at most AUTO_MERGE_GRACE_MS.
 const fresh=queued();fresh.pr.autoMergeRequest={enabledAt:new Date(Date.now()-30_000).toISOString()};
 const f=after(fresh),fm=f.items.find(i=>i.name==='merged');assert.equal(f.pending,true);assert.equal(fm.status,'pending');assert.match(fm.detail,/has not shown the PR in the merge queue of main yet/);assert.equal(fm.stop.at(-1),'gh pr merge 7 --disable-auto --repo o/r');
 const stale=queued();stale.pr.autoMergeRequest={enabledAt:new Date(Date.now()-AUTO_MERGE_GRACE_MS-1000).toISOString()};assert.equal(status(after(stale),'merged'),'fail');
 const plainAuto=world();plainAuto.pr.autoMergeRequest={enabledAt:new Date().toISOString()};assert.equal(status(after(plainAuto),'merged'),'fail','without a queue auto-merge alone fails at once');
 const auto=queued();auto.pr.autoMergeRequest={enabledAt:'2026-12-24T00:00:00Z'};
 assert.equal(after(auto).pending,false,'a failure is not waiting');const a=after(auto).items.find(i=>i.name==='merged');assert.equal(a.status,'fail');assert.deepEqual(a.next,['gh pr merge 7 --disable-auto --repo o/r']);
 const removed=queued();removed.groupRuns=[
  // The SHA in a queue branch is the merge group's parent (github/docs run 49843229104), not the PR HEAD.
  {name:'macOS verification',status:'completed',conclusion:'failure',html_url:'https://github.com/o/r/actions/runs/90',head_branch:`gh-readonly-queue/main/pr-7-${MAIN}`},
  {name:'macOS verification',status:'completed',conclusion:'success',html_url:'https://github.com/o/r/actions/runs/91',head_branch:`gh-readonly-queue/main/pr-8-${MAIN}`},
  {name:'macOS verification',status:'completed',conclusion:'success',html_url:'https://github.com/o/r/actions/runs/92',head_branch:`gh-readonly-queue/main/pr-70-${MAIN}`}];
 const d=after(removed).items.find(i=>i.name==='merged');
 assert.equal(d.status,'fail');assert.match(d.detail,/not in the merge queue of main: it was removed/);
 assert.deepEqual(d.mergeGroupRuns.map(r=>r.url),['https://github.com/o/r/actions/runs/90'],'only this PR\'s merge groups (not pr-8 or pr-70)');
 // A failed read of the runs is listed as unreadable, not as no runs.
 const unread=queued();unread.fail=args=>args[1].startsWith(`repos/${REPO}/actions/runs`);
 assert.match(after(unread).items.find(i=>i.name==='merged').mergeGroupRuns[0].unreadable,/HTTP 502/);
 // A merge group run that ended in startup_failure (an Actions policy excluding merge_group) never reports: in the queue it fails
 // with the cause and stop instead of waiting. Only the runs of the current group (the entry's head commit) count; when removed,
 // the cause is added only for the last merge group.
 const G1='1'.repeat(40),G2='2'.repeat(40);
 const startup=(sha=G1,branch=`gh-readonly-queue/main/pr-7-${MAIN}`)=>({name:'trusted-quality',status:'completed',conclusion:'startup_failure',html_url:'https://github.com/o/r/actions/runs/95',head_branch:branch,head_sha:sha});
 const inGroup=(w,oid)=>Object.assign(w.pr,{isInMergeQueue:true,mergeQueueEntry:{state:'AWAITING_CHECKS',position:1,enqueuedAt:'2026-12-24T01:00:00Z',...(oid?{headCommit:{oid}}:{})}});
 const stalled=queued();inGroup(stalled,G1);stalled.groupRuns=[startup()];
 const qlog=[],sr=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(stalled,qlog)}),sm=sr.items.find(i=>i.name==='merged');
 assert.equal(sr.pending,false,'a stalled entry is not waiting');assert.equal(sm.status,'fail');
 assert.match(sm.detail,/startup_failure[\s\S]*Actions policy[\s\S]*merge_group[\s\S]*on: triggers[\s\S]*same enqueuedAt, 2026-12-24T01:00:00Z/);
 assert.equal(sm.stop.at(-1),'gh pr merge 7 --disable-auto --repo o/r');assert.equal(sm.mergeGroupRuns[0].conclusion,'startup_failure');
 // r0-Q1: every page of the group's runs is read, so newer runs of a busy repository do not hide them.
 assert(qlog.some(args=>args[1]===`repos/${REPO}/actions/runs?event=merge_group&head_sha=${G1}&per_page=100&page=1`),'the runs are read by the group commit, by page');
 // M1・r1-Q2: a group rebuilt when a PR ahead left the queue (or an earlier queueing) does not stop the current group, even before
 // the current group has runs.
 const replaced=queued();inGroup(replaced,G2);replaced.groupRuns=[startup(G1)];
 assert.equal(status(after(replaced),'merged'),'pending','only the current merge group counts');
 replaced.groupRuns=[{...startup(G2,'gh-readonly-queue/main/pr-7-'+'f'.repeat(40)),status:'in_progress',conclusion:null},startup(G1)];
 assert.equal(status(after(replaced),'merged'),'pending');
 const noGroup=queued();inGroup(noGroup,null);noGroup.groupRuns=[startup()];
 assert.equal(status(after(noGroup),'merged'),'pending','without the group commit its runs are not known');
 const gone=queued();gone.groupRuns=[startup()];
 assert.match(after(gone).items.find(i=>i.name==='merged').detail,/removed[\s\S]*startup_failure[\s\S]*Actions policy/);
 const fixed=queued();fixed.groupRuns=[{...removed.groupRuns[0],head_branch:'gh-readonly-queue/main/pr-7-'+'f'.repeat(40)},startup()];
 assert.doesNotMatch(after(fixed).items.find(i=>i.name==='merged').detail,/startup_failure/,'a startup_failure of an earlier merge group is not given as the cause');
 // Without a queue a PR not merged fails as before, without queue reads.
 const log=[],plain=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(world(),log)});
 assert.equal(status(plain,'merged'),'fail');assert(!log.some(args=>args[1].includes('actions/runs')));
});
test('#2488 6・7・8: after merge the merge commit must merge the checked HEAD, and on a queue base its checks are listed',()=>{
 const merged=()=>{const w=queued();Object.assign(w.pr,{state:'MERGED',merged:true,mergedAt:'2026-12-24T00:00:00Z',mergeCommit:{oid:MERGE}});w.compare[`${MERGE}...main`]='ahead';
  w.commitInfo[MERGE]={commit:{tree:{sha:'t-group'}},parents:[{sha:MAIN},{sha:HEAD}]};w.commitInfo[HEAD]={commit:{tree:{sha:'t-head'}}};
  w.runsAt={[MERGE]:[{id:5,name:'linux',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:50}},{id:6,name:'mac',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:60}}]};
  w.commitRuns=[{id:500,event:'merge_group',check_suite_id:50,head_sha:MERGE},{id:600,event:'merge_group',check_suite_id:60,head_sha:MERGE}];return w;};
 const after=w=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)});
 const r=after(merged());assert.equal(r.passed,true,JSON.stringify(r.items));assert.equal(r.pending,false);
 assert.equal(status(r,'mergeParent'),'pass');assert.equal(status(r,'mergeTree'),'info');assert.match(r.items.find(i=>i.name==='mergeTree').detail,/a merge queue tests the merge commit itself/);
 const c=r.items.find(i=>i.name==='mergeCommitChecks');assert.equal(c.status,'info');assert.match(c.detail,/^2 of 2 required checks succeeded in the merge queue \(merge_group runs\) on the merge commit d{40}$/);
 // Another HEAD merged (a push after it was queued): the second parent is not the checked HEAD.
 const pushed=merged();pushed.commitInfo[MERGE].parents=[{sha:MAIN},{sha:REVIEWED}];
 const f=after(pushed);assert.equal(f.passed,false);assert.match(f.items.find(i=>i.name==='mergeParent').detail,/merges b{40}, not the checked HEAD a{40}/);
 // A squash or rebase queue has one parent: said, not judged; unreadable parents fail.
 const squash=merged();squash.commitInfo[MERGE].parents=[{sha:MAIN}];assert.equal(status(after(squash),'mergeParent'),'info');
 const none=merged();delete none.commitInfo[MERGE].parents;assert.equal(status(after(none),'mergeParent'),'unreadable');
 // The merge commit's checks are information: a missing one does not fail the after-merge check.
 const missing=merged();missing.runsAt[MERGE]=[];const m=after(missing);assert.equal(m.passed,true);assert.match(m.items.find(i=>i.name==='mergeCommitChecks').detail,/^0 of 2/);
 // A direct merge (no queue) reads no checks on the merge commit.
 const direct=merged();direct.pr.isMergeQueueEnabled=false;assert(!after(direct).items.some(i=>i.name==='mergeCommitChecks'));
 // #2558: a check the queue skipped (a job-level if: on merge_group) and a push run on main later passed is not a queue check: the
 // checks are split by the event of their workflow run (bound by the check suite), the push runs are listed as post-merge
 // verification, and a run bound to neither event is listed apart, never counted.
 const split=merged();split.runsAt[MERGE]=[{id:5,name:'linux',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:50}},
  {id:6,name:'mac',app:{id:15368},status:'completed',conclusion:'skipped',check_suite:{id:60}},{id:9,name:'mac',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:90}},
  {id:10,name:'linux',app:{id:15368},status:'in_progress',conclusion:null,check_suite:{id:91}}];
 split.commitRuns.push({id:900,event:'push',check_suite_id:90,head_sha:MERGE},{id:910,event:'workflow_dispatch',check_suite_id:91,head_sha:MERGE});
 const s=after(split),sc=s.items.find(i=>i.name==='mergeCommitChecks');
 assert.equal(s.passed,true);assert.equal(sc.status,'info');
 assert.deepEqual(sc.checks,[{context:'linux',state:'success'},{context:'mac',state:'skipped'}],'the queue checks are the merge_group runs only');
 assert.deepEqual(sc.postMerge,[{context:'mac',state:'success'}]);assert.deepEqual(sc.unattributed,[{context:'linux',state:'pending',event:'workflow_dispatch'}]);
 assert.match(sc.detail,/^1 of 2 required checks succeeded in the merge queue \(merge_group runs\) on the merge commit d{40}; not successful in the queue: mac skipped; after the merge, push runs on the same commit \(post-merge verification, not queue checks\): mac success; runs bound to neither event \(not counted\): linux pending \(workflow_dispatch\)$/);
 // A check run of another app (no Actions run for its suite) is not a queue check either; the runs list is read by page.
 const app=merged();app.runsAt[MERGE].push({id:11,name:'linux',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:77}});app.runsAt[MERGE][0].conclusion='failure';
 const alog=[],a=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(app,alog)}).items.find(i=>i.name==='mergeCommitChecks');
 assert.deepEqual(a.checks,[{context:'linux',state:'failure'},{context:'mac',state:'success'}]);assert.deepEqual(a.unattributed,[{context:'linux',state:'success',event:null}]);
 assert(alog.some(args=>args[1]===`repos/${REPO}/actions/runs?head_sha=${MERGE}&per_page=100&page=1`));
 // Fail-closed binding: a check run without a suite id is not bound to a workflow run without one (undefined to undefined), nor is
 // a run with an invalid id or no event: none of them is counted as a queue check.
 const loose=merged();loose.runsAt[MERGE]=[{id:5,name:'linux',app:{id:15368},status:'completed',conclusion:'success'},{id:6,name:'mac',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:Number.NaN}},
  {id:7,name:'mac',app:{id:15368},status:'completed',conclusion:'success',check_suite:{id:70}}];
 loose.commitRuns=[{id:1,event:'merge_group',head_sha:MERGE},{id:2,event:'merge_group',check_suite_id:Number.NaN,head_sha:MERGE},{id:3,check_suite_id:70,head_sha:MERGE}];
 const l=after(loose).items.find(i=>i.name==='mergeCommitChecks');
 assert.deepEqual(l.checks,[{context:'linux',state:'missing'},{context:'mac',state:'missing'}]);assert.match(l.detail,/^0 of 2 /);
 assert.deepEqual(l.unattributed,[{context:'linux',state:'success',event:null},{context:'mac',state:'success',event:null}]);
 // A rule that names an app is matched by that app too (as checkRequired does): a same-named run of another app is not that check.
 const other=merged();other.rules.find(r=>r.type==='required_status_checks').parameters.required_status_checks[1].integration_id=999;
 const o=after(other).items.find(i=>i.name==='mergeCommitChecks');
 assert.deepEqual(o.checks,[{context:'linux',state:'success'},{context:'mac',state:'missing'}]);assert.deepEqual(o.unattributed,[]);
 other.runsAt[MERGE].push({id:8,name:'mac',app:{id:999},status:'completed',conclusion:'failure',check_suite:{id:80}});
 assert.deepEqual(after(other).items.find(i=>i.name==='mergeCommitChecks').unattributed,[{context:'mac',state:'failure',event:null}]);
 // Without the runs the checks are not split, so none is counted: the item says it was not read.
 const unread=merged();unread.fail=args=>args[1].startsWith(`repos/${REPO}/actions/runs?head_sha=`);
 const u=after(unread).items.find(i=>i.name==='mergeCommitChecks');assert.equal(u.status,'info');assert.match(u.detail,/^unreadable: /);assert.equal(u.checks,undefined);
 // A required check that an app reports as a commit status has no check suite, so no event: it is listed apart, taken by its
 // issuing app as checkRequired takes it, and not counted. Another issuer's status of the name is not listed as that check.
 const byStatus=merged();byStatus.rules.find(r=>r.type==='required_status_checks').parameters.required_status_checks.push({context:'CodeRabbit',integration_id:347564});
 byStatus.apps={coderabbitai:347564};byStatus.statuses=[{context:'CodeRabbit',state:'success',creator:null}];
 byStatus.statusList=[{id:1,context:'CodeRabbit',state:'success',creator:RABBIT}];
 const st=after(byStatus).items.find(i=>i.name==='mergeCommitChecks');
 assert.deepEqual(st.statuses,[{context:'CodeRabbit',state:'success'}]);assert.match(st.detail,/^2 of 3 .*; commit statuses, bound to no event \(not counted\): CodeRabbit success$/);
 byStatus.statusList[0].creator={login:'someone',id:2,type:'User'};assert.equal(after(byStatus).items.find(i=>i.name==='mergeCommitChecks').statuses,undefined);
 byStatus.statusList[0].creator=RABBIT;byStatus.apps={};assert.deepEqual(after(byStatus).items.find(i=>i.name==='mergeCommitChecks').statuses,[{context:'CodeRabbit',state:'unverified'}]);
 // Statuses that cannot be read (the combined status) leave the check runs listed and say so; the item stays information.
 // A list of statuses that cannot be read names no issuer: the check is listed as unverified.
 const listFail=merged();listFail.rules.find(r=>r.type==='required_status_checks').parameters.required_status_checks.push({context:'CodeRabbit',integration_id:347564});
 Object.assign(listFail,{apps:{coderabbitai:347564},statuses:[{context:'CodeRabbit',state:'success',creator:null}],fail:args=>/\/statuses(\?|$)/.test(args[1])});
 assert.deepEqual(after(listFail).items.find(i=>i.name==='mergeCommitChecks').statuses,[{context:'CodeRabbit',state:'unverified'}]);
 byStatus.apps={coderabbitai:347564};byStatus.fail=args=>new RegExp(`commits/${MERGE}/status(\\?|$)`).test(args[1]);
 const sf=after(byStatus).items.find(i=>i.name==='mergeCommitChecks');
 assert.equal(sf.status,'info');assert.deepEqual(sf.checks.slice(0,2),[{context:'linux',state:'success'},{context:'mac',state:'success'}]);
 assert.match(sf.detail,/^2 of 3 .*; the commit statuses were not read \(.*HTTP 502.*\)$/);assert.match(sf.statusesUnreadable,/HTTP 502/);
});

// #2173: after merge, list whether the Issues a keyword or a link binds actually closed, and the body's other open Issues.
test('after merge the bound Issues\' states and the open related Issues are listed, never failing the check',()=>{
 const merged=()=>{const w=world();Object.assign(w.pr,{state:'MERGED',merged:true,mergedAt:'2026-12-01T00:00:00Z',mergeCommit:{oid:MERGE}});w.compare[`${MERGE}...main`]='ahead';
  w.commitInfo[MERGE]={commit:{tree:{sha:'t1'}},parents:[{sha:MAIN},{sha:HEAD}]};w.commitInfo[HEAD]={commit:{tree:{sha:'t1'}}};return w;};
 const after=w=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)});
 const w=merged();w.pr.body='Closes #3\nRelates to #4, #5 and #6 (`#8`)\n```\nRelates to #9\n```';w.commits.push({sha:MAIN,commit:{message:'fix: y\n\nfixes #10'}});
 w.pr.closingIssuesReferences={totalCount:2,nodes:[{number:3,repository:{nameWithOwner:REPO}},{number:11,repository:{nameWithOwner:REPO}}]};
 Object.assign(w.issues,{3:{state:'closed',state_reason:'completed'},10:{state:'open'},4:{state:'open'},5:{state:'closed'},6:{state:'open',pull_request:{}}});
 const result=after(w),issues=result.items.find(i=>i.name==='issues');
 assert.equal(result.passed,true);assert.equal(issues.status,'info');
 assert.deepEqual(issues.closing.map(e=>[e.issue,e.via,e.state]),[['o/r#3',['body','linked'],'closed'],['o/r#10',['commit'],'open'],['o/r#11',['linked'],'unreadable']]);
 assert.deepEqual(issues.related.map(e=>[e.issue,e.state]),[['o/r#4','open']]);
 assert.match(issues.detail,/still open \[o\/r#10\], unreadable \[o\/r#11\]/);assert.match(issues.detail,/完了の基準の照合/);
 // A failed read of the commits or the links is unreadable, not absent, and still does not fail the check.
 const u=merged();u.pr.body='';u.pr.closingIssuesReferences={totalCount:2,nodes:[]};u.fail=args=>args[1].startsWith(`repos/${REPO}/pulls/7/commits`);
 const r2=after(u),i2=r2.items.find(i=>i.name==='issues');
 assert.equal(r2.passed,true);assert.equal(i2.unreadable.length,2);assert.match(i2.detail,/unreadable/);
 const none=merged();none.pr.body='';assert.match(after(none).items.find(i=>i.name==='issues').detail,/^no Issue/);
 assert.deepEqual(bodyReferences('see a/b#2, https://github.com/q/w/issues/10 and x&#3; `#4`','o/r'),['a/b#2','q/w#10']);
});

// #2173 review: one limit over the bound Issues and the body's references, PRs counted apart, comments and indented code skipped.
test('after merge the Issue reads are capped at 30, PRs are counted apart and not_planned is named',()=>{
 const merged=()=>{const w=world();Object.assign(w.pr,{state:'MERGED',merged:true,mergedAt:'2026-12-01T00:00:00Z',mergeCommit:{oid:MERGE}});w.compare[`${MERGE}...main`]='ahead';
  w.commitInfo[MERGE]={commit:{tree:{sha:'t1'}},parents:[{sha:MAIN},{sha:HEAD}]};w.commitInfo[HEAD]={commit:{tree:{sha:'t1'}}};return w;};
 const issueReads=log=>log.filter(a=>/^repos\/[^/]+\/[^/]+\/issues\/\d+$/.test(a[1])).length;
 const run=(w,log=[])=>({log,issues:mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w,log)}).items.find(i=>i.name==='issues')});
 // 35 Issues bound by links and 3 body references: 30 bound ones are read, the other 5 and the body's 3 are notRead.
 const many=merged();many.pr.body='Relates to #300, #301 and #302';
 many.pr.closingIssuesReferences={totalCount:35,nodes:Array.from({length:35},(_,i)=>({number:200+i,repository:{nameWithOwner:REPO}}))};
 for(let i=0;i<35;i++)many.issues[200+i]={state:'closed',state_reason:'completed'};
 const capped=run(many);
 assert.equal(issueReads(capped.log),30);assert.equal(capped.issues.closing.length,30);
 assert.deepEqual(capped.issues.notRead,['o/r#230','o/r#231','o/r#232','o/r#233','o/r#234','o/r#300','o/r#301','o/r#302']);
 assert.match(capped.issues.detail,/8 more reference\(s\) not read \(limit 30\)/);assert.match(capped.issues.detail,/完了の基準の照合/);
 // A keyword that names a PR, the PR itself, another repository's Issue, not_planned, and a body PR that is open.
 const w=merged();w.pr.body='Closes #7\nCloses #6\nFixes a/b#2\nFixes #3\nRelates to #8 and #9';
 Object.assign(w.issues,{6:{state:'closed',pull_request:{}},2:{state:'closed',state_reason:'completed'},3:{state:'closed',state_reason:'not_planned'},8:{state:'open',pull_request:{}},9:{state:'closed',state_reason:'not_planned'}});
 const mixed=run(w);
 assert.deepEqual(mixed.issues.closing.map(e=>[e.issue,e.state]),[['o/r#6','pull-request'],['a/b#2','closed'],['o/r#3','closed']]);
 assert(mixed.log.some(a=>a[1]==='repos/a/b/issues/2'));assert(!mixed.log.some(a=>a[1]==='repos/o/r/issues/7'));
 assert.match(mixed.issues.detail,/closed 2 \(not planned \[o\/r#3\]\), still open \[\], unreadable \[\], pull requests \(a keyword does not close them\) \[o\/r#6\]/);
 assert.match(mixed.issues.detail,/1 \(not planned \[o\/r#9\]\) other reference\(s\) in the body are closed Issues/);
 assert.match(mixed.issues.detail,/pull requests referred to in the body \[o\/r#8\]/);assert.deepEqual(mixed.issues.pullRequests.map(e=>e.issue),['o/r#8']);
 assert.deepEqual(mixed.issues.related,[]);
 // An open PR in the body is not counted as closed.
 const pw=merged();pw.pr.body='Relates to #8';pw.issues[8]={state:'open',pull_request:{}};assert.doesNotMatch(run(pw).issues.detail,/closed/);
 // A body reference whose read fails is related and unreadable, never closed.
 const f=merged();f.pr.body='Relates to #4';f.fail=args=>args[1]==='repos/o/r/issues/4';
 // A bound Issue that alone is unreadable still gets the instruction to check it by hand.
 const u=merged();u.pr.body='Closes #3';u.fail=args=>args[1]==='repos/o/r/issues/3';
 const lone=run(u);assert.deepEqual(lone.issues.closing.map(e=>e.state),['unreadable']);assert.match(lone.issues.detail,/unreadable \[o\/r#3\]/);assert.match(lone.issues.detail,/完了の基準の照合/);
 const failed=run(f);assert.deepEqual(failed.issues.related.map(e=>[e.issue,e.state]),[['o/r#4','unreadable']]);assert.doesNotMatch(failed.issues.detail,/closed Issues/);
 // CodeRabbit on #2175: a `<!--` inside inline code starts no comment; fences close only on the same character and length; multi-backtick spans.
 assert.deepEqual(bodyReferences('`<!--`\nRelates to #43','o/r'),['o/r#43']);
 assert.deepEqual(bodyReferences('~~~\nexample\n~~~`\nRelates to #42\n~~~\nRelates to #43','o/r'),['o/r#43']);
 assert.deepEqual(bodyReferences('````\n```\n#5\n```\n#6\n````\n#7','o/r'),['o/r#7']);
 assert.deepEqual(bodyReferences('例: ``#4`` and `#5` and ``a ` #6`` then #7','o/r'),['o/r#7']);
 assert.deepEqual(bodyReferences('```js\n#8\n','o/r'),[]);
 assert.deepEqual(bodyReferences('<!-- a ` b -->\n#5 `x`','o/r'),['o/r#5']);
 // A keyword only in the merge (squash) commit message is bound too.
 const sq=merged();sq.pr.body='no keyword';sq.commitInfo[MERGE]={commit:{tree:{sha:'t1'},message:'Squash (#7)\n\nFixes #42'}};sq.issues[42]={state:'closed',state_reason:'completed'};
 assert.deepEqual(run(sq).issues.closing.map(e=>[e.issue,e.via.join(),e.state]),[['o/r#42','merge-commit','closed']]);
 const mf=merged();mf.pr.body='Relates to #4';mf.issues[4]={state:'open'};mf.fail=args=>args[1]===`repos/o/r/commits/${MERGE}`;
 const mfi=run(mf).issues;assert.equal(mfi.status,'info');assert(mfi.unreadable.some(u=>u.startsWith('merge commit message:')));assert.match(mfi.detail,/unreadable: merge commit message/);
 assert.deepEqual(bodyReferences('see #1\n<!-- e.g. #2 -->\n<!--\n#3\n-->\n\n    #4\n\n    #5\ntext #6\n    #7\n<!-- #8','o/r'),['o/r#1','o/r#6','o/r#7']);
});

test('the CLI keeps exit 0 after merge when the Issue reads fail',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-merge-check-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const pr={state:'MERGED',merged:true,mergedAt:'2026-12-01T00:00:00Z',mergeCommit:{oid:MERGE},isDraft:false,headRefOid:HEAD,baseRefName:'main',mergeStateStatus:'UNKNOWN',body:'Closes #3\nRelates to #4',
  closingIssuesReferences:{totalCount:0,nodes:[]},reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false},nodes:[]}};
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}
const asked=process.argv.slice(2),route=(asked[1]==='--hostname'?asked[3]:asked[1])??'';
const out=d=>process.stdout.write(JSON.stringify(d));
if(route==='graphql')out({data:{repository:{pullRequest:${JSON.stringify(pr)}}}});
else if(/^repos\\/o\\/r\\/commits\\/\\w+$/.test(route))out({commit:{tree:{sha:'t1'}},parents:[{sha:'${MAIN}'},{sha:'${HEAD}'}]});
else if(route.startsWith('repos/o/r/compare/'))out({status:'ahead'});
else{process.stderr.write('HTTP 502');process.exit(1);}
`,{mode:0o755});
 const env={...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`};
 const exec=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--after-merge'],{encoding:'utf8',env,cwd:root});
 assert.equal(exec.status,0,exec.stdout+exec.stderr);
 // #2179: after the merge, the sync and cleanup rules of the packaged post-merge.md go to stderr.
 assert.match(exec.stderr,/^ASCの規則（skills\/asc\/references\/post-merge\.md#マージ後の同期と整理。[\s\S]*許可された提出PRのmergeが完了したら[\s\S]*対象remoteをfetchし/);assert.doesNotMatch(exec.stderr,/読めなかった/);
 assert.equal(JSON.parse(exec.stdout).rules.sources[0],'skills/asc/references/post-merge.md#マージ後の同期と整理');
 // #2179: the JSON is the last line (kept by a `| tail`), and it says to read the rules whole when they were cut.
 lastRead(exec);
 {const m=mergedLast([REPO,'7','--head',HEAD,'--base','main','--after-merge'],env);assert.equal(m.status,0);assert.match(m.lines[0],/^ASCの規則/,'The rules come first');assert.equal(m.last.rules.read,UNFILTERED,'Merged 2>&1, the last line is the JSON');}
 const issues=JSON.parse(exec.stdout).items.find(i=>i.name==='issues');
 assert.equal(issues.status,'info');assert.deepEqual(issues.closing.map(e=>e.state),['unreadable']);assert.deepEqual(issues.related.map(e=>e.state),['unreadable']);
});

test('invalid input is rejected before any gh call',()=>{
 const log=[],r=runner(world(),log);
 for(const options of [{repo:'../..'},{repo:'o/..'},{head:'abc'},{reviewed:undefined},{grantAt:GRANT},{scopes:[{kind:'repo',value:REPO}]},{grantAt:'2026-11-27',scopes:[{kind:'repo',value:REPO}]},{base:'a..b'},{afterMerge:true}])
  assert.throws(()=>mergeCheck({...base,...options},{runner:r}));
 assert.equal(log.length,0);
 assert.throws(()=>readOnlyGh(r)(['pr','merge','7']));assert.throws(()=>readOnlyGh(r)(['api','-X','PUT','repos/o/r/pulls/7/merge']));
 assert.throws(()=>readOnlyGh(r)(['api','graphql','-f','query=mutation{x}']));assert.equal(log.length,0);
 // One GitHub App by slug is a read (it names the app of a commit status); no other route under apps/, and no write to it.
 for(const bad of [['api','apps/x/installations'],['api','apps/x?y'],['api','-X','POST','apps/x'],['api','apps/x','-f','a=b'],['api','app'],['api','apps/']])assert.throws(()=>readOnlyGh(r)(bad),JSON.stringify(bad));
 assert.equal(log.length,0);const read=[];readOnlyGh(runner({apps:{coderabbitai:347564}},read))(['api','apps/coderabbitai']);assert.deepEqual(read,[['api','apps/coderabbitai']]);
});

// GH_HOST naming another host does not move merge-check's reads: every gh call it starts names github.com, as
// --hostname for `gh api` and as GH_HOST in the child's environment.
test('the CLI reads github.com whatever GH_HOST names',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-merge-check-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const log=path.join(root,'gh.log');
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(log)},JSON.stringify({argv:process.argv.slice(2),host:process.env.GH_HOST})+'\\n');process.stdout.write(JSON.stringify({data:{repository:{pullRequest:{state:'OPEN',isDraft:false,headRefOid:'${MAIN}',baseRefName:'main',mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,body:'',closingIssuesReferences:{totalCount:0,nodes:[]},reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false},nodes:[]}}}}}));\n`,{mode:0o755});
 const env={...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`,GH_HOST:'ghe.example.com'};
 const exec=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--reviewed',HEAD],{encoding:'utf8',env,cwd:root});
 assert.equal(exec.status,2,exec.stderr);assert.equal(JSON.parse(exec.stdout).items[0].name,'head');
 const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 assert.ok(calls.length>0);
 for(const call of calls){assert.deepEqual(call.argv.slice(0,3),['api','--hostname','github.com']);assert.equal(call.host,'github.com');}
});

test('the CLI exits 2 on a failed item and 1 on bad arguments',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-merge-check-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nprocess.stdout.write(JSON.stringify({data:{repository:{pullRequest:{state:'OPEN',isDraft:false,headRefOid:'${MAIN}',baseRefName:'main',mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,body:'',closingIssuesReferences:{totalCount:0,nodes:[]},reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false},nodes:[]}}}}}));\n`,{mode:0o755});
 const env={...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`};
 const exec=args=>spawnSync(process.execPath,[cli,'merge-check',...args],{encoding:'utf8',env,cwd:root});
 const failed=exec([REPO,'7','--head',HEAD,'--base','main','--reviewed',HEAD]);
 assert.equal(failed.status,2,failed.stderr);assert.equal(JSON.parse(failed.stdout).items[0].status,'fail');
 // #2179: before a merge, on a failure too, the stages, scope and the check of grants go to stderr (stdout stays JSON).
 assert.match(failed.stderr,/^ASCの規則（skills\/asc\/references\/merge-grant\.md#許可の段階と範囲。[\s\S]*\| 段階 \| 利用者の明示 \| 範囲 \|[\s\S]*「Issueごと」「常に許可」のどちらの許可も[\s\S]*同じ会話の中では、merge前に毎回/);
 assert.doesNotMatch(failed.stderr,/ASC: 次の段落を読めなかった/);assert.deepEqual(JSON.parse(failed.stdout).rules,{stream:'stderr',sources:['skills/asc/references/merge-grant.md#許可の段階と範囲'],read:UNFILTERED});
 lastRead(failed);
 {const m=mergedLast([REPO,'7','--head',HEAD,'--base','main','--reviewed',HEAD],env);assert.equal(m.status,2);assert.equal(m.last.rules.read,UNFILTERED,'Merged 2>&1, the last line is the JSON');}
 assert.equal(exec([REPO,'7','--head',HEAD,'--head',HEAD,'--base','main']).status,1);
 assert.equal(exec([REPO,'x','--head',HEAD]).status,1);
});

// #1930・#1947 fixed the hand-run search and GraphQL forms; #2003 replaced them with merge-check. The procedure must point
// to the CLI, keep its fail-closed rule, and name only flags the CLI accepts.
test('the merge procedure uses merge-check instead of the hand-run reads',()=>{
 const read=p=>fs.readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
 const skill=read('skills/asc/SKILL.md'),grant=read('skills/asc/references/merge-grant.md'),review=read('skills/asc/references/review.md'),post=read('skills/asc/references/post-merge.md');
 const help=spawnSync(process.execPath,[cli,'merge-check','--help'],{encoding:'utf8'}).stdout;
 for(const text of [skill,grant,review,post]){
  assert.doesNotMatch(text,/gh search issues|gh api graphql/);
  for(const flag of text.match(/--(?:head|base|reviewed|grant-at|revocation-repo|revocation-owner|after-merge|require-check|local-check)\b/g)??[])assert(help.includes(flag),flag);
 }
 assert(grant.includes('exit 0以外は、読めない・未完了・必須checkの未設定を含めてmergeしない'));
 assert(grant.includes('出力はmergeの許可ではない'));
 assert(grant.includes('`revocation`が成功でなければ、それより後の日時の再許可の記録がない限り記録を使わず既定の段階とし'));
 assert(post.includes('merge-check --after-merge'));
 assert(post.includes('`merge-check --after-merge`の`issues`項目'));
 // #2173 review: the 30-read limit, rereading unreadable/notRead by hand, and not_planned are stated in the procedure and the help.
 assert(post.includes('`unreadable`・`notRead`は閉じた・無いと扱わず手で読み直す'));assert(post.includes('`not_planned`は完了を意味しない'));
 assert.match(help,/本文の参照と合わせて30件まで読み、超過分はnotReadに示す/);assert.match(help,/pull requestsとして別に示す/);
});

// CodeRabbit on PR #2015: each case below must stay fail-closed or accept a valid input.
test('a check run and a commit status of the same required name must both succeed',()=>{
 const w=world();w.rules[1].parameters.required_status_checks=[{context:'linux'}];w.statuses=[{context:'linux',state:'failure'}];
 assert.equal(status(run(w),'requiredChecks'),'fail');
 w.statuses[0].state='success';assert.equal(status(run(w),'requiredChecks'),'pass');
});

// A required check whose rule names an app (integration_id) and that the app reports as a commit status. The shapes are
// GitHub's (2026-12-28, this repository's PR HEAD 187b257): the combined status names no creator, the list of statuses
// names coderabbitai[bot] (type Bot), and apps/coderabbitai has the id 347564 that the ruleset names.
const RABBIT={login:'coderabbitai[bot]',id:136622811,type:'Bot'};
function rabbit(list,{apps={coderabbitai:347564},runs=[]}={}){
 const w=world();w.rules[1].parameters.required_status_checks=[{context:'CodeRabbit',integration_id:347564}];w.runs=runs;w.apps=apps;
 w.statusList=list.map((s,i)=>({id:i+1,context:'CodeRabbit',target_url:'https://coderabbit.ai',...s}));
 // The combined status keeps the latest of each name, with creator null.
 const latest=w.statusList.slice().sort((a,b)=>b.id-a.id)[0];w.statuses=latest?[{context:latest.context,state:latest.state,creator:null}]:[];
 return w;
}
const checkOf=w=>run(w).items.find(i=>i.name==='requiredChecks');
// #2799: a required job that waits for others (`needs:`) has no check run until they end. While a run on the HEAD that may
// produce it has not finished, the check is waiting (pending, not passed); with nothing left running it stays missing (fail).
test('a required check with no check run yet is pending while a run on the HEAD may still produce it, and missing once none can',()=>{
 const ACTIONS={id:15368,slug:'github-actions'},checkOn=(suites,commitRuns)=>{const w=world();w.runs=w.runs.filter(r=>r.name!=='linux');w.suites=suites;if(commitRuns)w.commitRuns=commitRuns;return run(w).items.find(i=>i.name==='requiredChecks');};
 const shards={id:31,status:'in_progress',app:ACTIONS,head_sha:HEAD,latest_check_runs_count:6};
 const flow={id:51,name:'v0.5 Linux品質検証',status:'in_progress',head_sha:HEAD,check_suite_id:31};
 // Given the shards of linux running in a workflow run on the HEAD, When merge-check reads it, Then linux is pending and names the run.
 const waiting=checkOn([shards],[flow]);
 assert.equal(waiting.status,'pending',waiting.detail);assert.equal(waiting.checks.find(c=>c.context==='linux').state,'pending');
 assert.match(waiting.detail,/^linux: pending \(no check run yet; the workflow run "v0\.5 Linux品質検証" \(in_progress\) on this HEAD has not finished\)$/);
 // A queued workflow run whose suite has no check run yet (the jobs not created) is waited for too.
 assert.equal(checkOn([{...shards,status:'queued',latest_check_runs_count:0}],[{...flow,status:'queued'}]).status,'pending');
 // A suite with check runs that is not a workflow run (another CI app) is waited for, named by the suite.
 assert.match(checkOn([shards],[]).detail,/the check suite 31 of github-actions \(in_progress\)/);
 // Given every run on the HEAD completed, Then linux is missing and fails, as before.
 const done=checkOn([{...shards,status:'completed'}],[{...flow,status:'completed'}]);
 assert.equal(done.status,'fail');assert.equal(done.detail,'linux: missing');
 // Given no suite at all, Then missing; the workflow runs are not read.
 const log=[];const w=world();w.runs=w.runs.filter(r=>r.name!=='linux');assert.equal(mergeCheck({...base},{runner:runner(w,log),sleep:()=>{}}).items.find(i=>i.name==='requiredChecks').detail,'linux: missing');
 assert(!log.some(a=>a[1].startsWith(`repos/${REPO}/actions/runs`)));
 // A suite GitHub leaves queued with no run and no workflow run (an installed app that never runs) does not count.
 assert.equal(checkOn([{id:32,status:'queued',app:{id:1236702,slug:'claude'},head_sha:HEAD,latest_check_runs_count:0}],[]).detail,'linux: missing');
 // A running suite of another app than the rule names does not produce the check.
 assert.equal(checkOn([{...shards,app:{id:999,slug:'other'}}],[]).detail,'linux: missing');
 // Runs of another HEAD do not count.
 assert.equal(checkOn([{...shards,head_sha:MAIN}],[]).detail,'linux: missing');
 // When the suites cannot be read, the check stays missing (fail) and says so; it is never passed.
 const unread=world();unread.runs=unread.runs.filter(r=>r.name!=='linux');unread.fail=a=>a[1].includes('/check-suites');
 const u=run(unread).items.find(i=>i.name==='requiredChecks');assert.equal(u.status,'fail');
 assert.match(u.detail,/^linux: missing \(whether a run on this HEAD may still produce it could not be read: /);
 // The merge is not passed while it waits; waiting alone is not held (as a running check run), and kindOf says unmet.
 const pw=world();pw.runs=pw.runs.filter(r=>r.name!=='linux');pw.suites=[shards];pw.commitRuns=[flow];const pr=run(pw);assert.equal(pr.passed,false);
 assert.equal(kindOf(pr.items.find(i=>i.name==='requiredChecks')),UNMET);
 // Beside a check ASC cannot find (mac missing, no run of its own), the item fails and is held (undetermined) as it was before
 // the fix, when both were missing: waiting does not turn the missing one into a fault of the PR (review r0-Q1).
 const mixed=kindOf({name:'requiredChecks',status:'fail',checks:[{context:'linux',state:'pending',waiting:true},{context:'mac',state:'missing'}]});
 assert.equal(mixed,UNDETERMINED);
 assert.equal(kindOf({name:'requiredChecks',status:'fail',checks:[{context:'linux',state:'pending'},{context:'mac',state:'missing'}]}),UNMET);
});
test('a required check that names an app passes on a commit status only that app issued',()=>{
 // Before the fix this was `CodeRabbit: missing`: a rule that names an app read no commit status.
 const ok=checkOf(rabbit([{state:'success',creator:RABBIT}]));
 assert.equal(ok.status,'pass',ok.detail);assert.deepEqual(ok.checks.map(c=>[c.context,c.state,c.conclusion]),[['CodeRabbit','pass','success']]);
 // failure, error and pending do not pass; nor does no status at all.
 for(const [state,expected] of [['failure','fail'],['error','fail'],['pending','pending']])
  assert.equal(checkOf(rabbit([{state,creator:RABBIT}])).status,expected,state);
 const none=checkOf(rabbit([]));assert.equal(none.status,'fail');assert.equal(none.detail,'CodeRabbit: missing');
 // The latest status of the app decides: a newer pending or failure is not covered by an older success.
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT},{state:'pending',creator:RABBIT}])).status,'pending');
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT},{state:'failure',creator:RABBIT}])).status,'fail');
 assert.equal(checkOf(rabbit([{state:'failure',creator:RABBIT},{state:'success',creator:RABBIT}])).status,'pass');
 // A status id that is not an integer leaves the latest unknown.
 const loose=rabbit([{state:'success',creator:RABBIT}]);loose.statusList[0].id='x';assert.equal(checkOf(loose).status,'unreadable');
});
test('a commit status of the same name by a user, an organization or another app does not pass a rule that names an app',()=>{
 const spoofers=[{login:'coderabbitai[bot]',id:1,type:'User'},{login:'coderabbitai',id:132028505,type:'Organization'},{login:'someone',id:2,type:'User'},{login:'other-app[bot]',id:3,type:'Bot'}];
 for(const creator of spoofers){
  const c=checkOf(rabbit([{state:'success',creator}],{apps:{coderabbitai:347564,'other-app':999}}));
  assert.equal(c.status,'fail',creator.login);assert.match(c.detail,/^CodeRabbit: missing \(a commit status of this name is not from the app 347564 the rule names: /,creator.login);
  assert.equal(c.checks[0].ignored[0].login,creator.login);
 }
 // Beside the app's own status, another issuer's later status changes nothing either way.
 const spoof={login:'someone',id:2,type:'User'};
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT},{state:'failure',creator:spoof}])).status,'pass');
 assert.equal(checkOf(rabbit([{state:'failure',creator:RABBIT},{state:'success',creator:spoof}])).status,'fail');
});
test('a commit status whose issuer cannot be bound to the app fails with the reason and the next step',()=>{
 // The app cannot be read (a private app without access, or a failed read): unverified, not passed, and the lookup to run is given.
 const hidden=checkOf(rabbit([{state:'success',creator:RABBIT}],{apps:{}}));
 assert.equal(hidden.status,'fail');assert.equal(hidden.checks[0].state,'unverified');
 assert.match(hidden.detail,/^CodeRabbit: unverified \(a commit status of this name, issued by coderabbitai\[bot\]: the app coderabbitai could not be read \(.*HTTP 404.*\), cannot be bound to the app 347564 the rule names, so it is not taken as passed\)$/);
 assert.match(hidden.next[0],/^gh api apps\/coderabbitai --jq \.id /);assert.match(hidden.next.at(-1),/run merge-check again after the issuer can be read/);
 // No creator, or a bot account that names no app slug: unverified too, with the step to run again.
 for(const creator of [null,{login:'weird',id:4,type:'Bot'},{login:'a b[bot]',id:5,type:'Bot'}]){
  const c=checkOf(rabbit([{state:'success',creator}]));assert.equal(c.status,'fail',JSON.stringify(creator));assert.equal(c.checks[0].state,'unverified');assert(c.next.length>=1);
 }
 // A rule whose app id is not an app's (branch protection may answer -1, any source): no status is bound to it, and the step says so.
 const any=rabbit([{state:'success',creator:RABBIT}]);any.rules[1].parameters.required_status_checks[0].integration_id=-1;
 const a=checkOf(any);assert.equal(a.status,'fail');assert.equal(a.checks[0].state,'unverified');
 assert.match(a.detail,/the rule names the app id -1, which is not the id of an app/);assert.match(a.next[0],/^name the app of the required check by its app id/);
 // Once the app's own status is found, an issuer that cannot be bound is not that app (it has another login), so it changes nothing.
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT},{state:'failure',creator:null}])).status,'pass');
});
test('a required check that names an app and reports a check run is judged as before, and reads no commit status issuer',()=>{
 const log=[],w=world();run(w,{},log);
 assert(!log.some(a=>/\/statuses$|^apps\//.test(a[1].split('?')[0])),'no list of statuses nor app read without a status of the name');
 // A check run of the app with a same-named status of another issuer: the run decides, as before (that status is not the check).
 const runs=[{id:1,name:'CodeRabbit',status:'completed',conclusion:'success',app:{id:347564},details_url:'https://example.test'}];
 assert.equal(checkOf(rabbit([{state:'failure',creator:{login:'someone',id:2,type:'User'}}],{runs})).status,'pass');
 // Every run and status of the app must succeed (GitHub requires each of them): a success run with the app's failing or pending
 // status, or a success status with the app's failing run, does not pass.
 assert.equal(checkOf(rabbit([{state:'failure',creator:RABBIT}],{runs})).status,'fail');
 assert.equal(checkOf(rabbit([{state:'pending',creator:RABBIT}],{runs})).status,'pending');
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT}],{runs:[{...runs[0],conclusion:'failure'}]})).status,'fail');
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT}],{runs:[{...runs[0],status:'in_progress',conclusion:null}]})).status,'pending');
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT}],{runs})).status,'pass');
 // A status whose issuer cannot be bound may be the app's: one that is not success keeps a success run from passing; a success one does not.
 const doubt=checkOf(rabbit([{state:'failure',creator:RABBIT}],{runs,apps:{}}));
 assert.equal(doubt.status,'fail');assert.equal(doubt.checks[0].state,'unverified');assert.match(doubt.detail,/cannot be bound to the app 347564/);assert.match(doubt.next[0],/^gh api apps\/coderabbitai --jq \.id /);
 assert.equal(checkOf(rabbit([{state:'pending',creator:null}],{runs})).status,'fail');
 assert.equal(checkOf(rabbit([{state:'success',creator:RABBIT}],{runs,apps:{}})).status,'pass');
 // Another app's status alone is missing; no run and no status is missing.
 assert.equal(checkOf(rabbit([{state:'success',creator:{login:'other-app[bot]',id:3,type:'Bot'}}],{apps:{coderabbitai:347564,'other-app':999}})).detail.split(' (')[0],'CodeRabbit: missing');
 assert.equal(checkOf(rabbit([])).detail,'CodeRabbit: missing');
 assert.equal(checkOf(rabbit([],{runs:[{...runs[0],conclusion:'failure'}]})).status,'fail');
 // The list of statuses that cannot be read names no issuer: the app's run decides as before; without a run it is unverified, not passed.
 const unread=rabbit([{state:'success',creator:RABBIT}],{runs});unread.fail=args=>/\/statuses(\?|$)/.test(args[1]);
 // The combined status shows only the latest status of the name by anyone: a user's later success can hide the app's failure.
 // Without the list neither is known, so the app's success run does not pass it either; the step is to run the check again.
 const hiding=rabbit([{state:'failure',creator:RABBIT},{state:'success',creator:{login:'someone',id:2,type:'User'}}],{runs});hiding.fail=unread.fail;
 assert.equal(hiding.statuses[0].state,'success');const h=checkOf(hiding);assert.equal(h.status,'fail');assert.equal(h.checks[0].state,'unverified');assert.match(h.next.at(-1),/run merge-check again/);
 assert.equal(checkOf(unread).status,'fail');
 hiding.fail=undefined;assert.equal(checkOf(hiding).status,'fail','with the list read, the app\'s failure is found');
 const alone=rabbit([{state:'success',creator:RABBIT}]);alone.fail=unread.fail;const al=checkOf(alone);
 assert.equal(al.status,'fail');assert.equal(al.checks[0].state,'unverified');assert.match(al.detail,/the list of statuses with their creators could not be read \(.*HTTP 502.*\)/);assert.match(al.next.at(-1),/run merge-check again/);

});
// The merge hook lets `gh pr merge` through only with a passed merge-check: each state of the required check above that does not
// pass leaves no pass to write, so the hook refuses the merge; the app's own success lets it through.
test('the merge hook refuses gh pr merge while the required check that names an app fails, waits, is missing or was issued by another',()=>{
 const repo=tempDir('asc-merge-check-status-app-');
 try{
  const git=(...args)=>{const p=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
  const merge=`gh pr merge 7 --repo o/r --merge --match-head-commit ${HEAD}`;
  const decide=()=>toolDecision({session_id:'s',cwd:repo,tool_name:'Bash',tool_input:{command:merge}},{env:{ASC_MERGE_GUARD:'1'}});
  const cases={failure:rabbit([{state:'failure',creator:RABBIT}]),pending:rabbit([{state:'pending',creator:RABBIT}]),missing:rabbit([]),
   'another issuer':rabbit([{state:'success',creator:{login:'coderabbitai[bot]',id:1,type:'User'}}]),unverified:rabbit([{state:'success',creator:RABBIT}],{apps:{}})};
  for(const [name,w] of Object.entries(cases)){
   const result=run(w);assert.equal(result.passed,false,name);assert.notEqual(status(result,'requiredChecks'),'pass',name);
   assert.equal(writeEvidence(result,{cwd:repo}).written,false,name);assert.equal(decide()?.decision,'deny',name);
  }
  const result=run(rabbit([{state:'success',creator:RABBIT}]));assert.equal(result.passed,true,JSON.stringify(result.items));
  assert.equal(writeEvidence(result,{cwd:repo}).written,true);assert.equal(decide(),null);
 }finally{fs.rmSync(repo,{recursive:true,force:true});}
});

test('a later search page that changes or is incomplete fails the revocation check',()=>{
 const scopes=[{kind:'repo',value:REPO}];
 const make=()=>{const w=world();w.search=Array.from({length:150},(_,i)=>({number:100+i,url:`u${i}`,repository_url:'https://api.github.com/repos/o/r'}));
  for(let i=0;i<150;i++)w.issues[100+i]={body:'',created_at:'2026-11-20T00:00:00Z',updated_at:'2026-11-20T00:00:00Z',comments:0};return w;};
 assert.equal(status(run(make(),{grantAt:GRANT,scopes}),'revocation'),'pass');
 // Page 2 carries the full remaining items, so only the incomplete flag, the changed count or the changed set can fail it.
 const page2=(change)=>{const w=make(),r=runner(w);let calls=0;
  return args=>{const out=r(args);if(!args[1].startsWith('search/'))return out;calls++;const data=JSON.parse(out.stdout);change(data,calls);return {...out,stdout:JSON.stringify(data)};};};
 const check=runner=>mergeCheck({...base,grantAt:GRANT,scopes},{runner,sleep:()=>{}}).items.find(i=>i.name==='revocation').status;
 assert.equal(check(page2((d,n)=>{if(n===2)d.incomplete_results=true;})),'unreadable');
 assert.equal(check(page2((d,n)=>{if(n===2)d.total_count=151;})),'unreadable');
 assert.equal(check(page2((d,n)=>{if(n===4)d.items[0]={...d.items[0],url:'other'};})),'unreadable');
});

test('an unreadable tree after merge is unreadable, not a mismatch',()=>{
 const w=world();Object.assign(w.pr,{state:'MERGED',merged:true,mergedAt:'2026-12-01T00:00:00Z',mergeCommit:{oid:MERGE}});w.compare[`${MERGE}...main`]='ahead';w.commitInfo[MERGE]={commit:{tree:{sha:'t1'}}};
 assert.equal(status(mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)}),'mergeTree'),'unreadable');
});

test('valid branch names, GraphQL string values and flag values are handled',()=>{
 const w=world();w.pr.baseRefName='release/v1+hotfix';
 assert.throws(()=>mergeCheck({...base,base:'-x'},{runner:runner(w)}));
 for(const bad of ['a b','a~1','a:b','a/.b','a.lock','a/','a//b','/foo'])assert.throws(()=>mergeCheck({...base,base:bad},{runner:runner(w)}),bad);
 assert.equal(status(run(w,{base:'release/v1+hotfix'}),'base'),'pass');
 const log=[];readOnlyGh(runner(world(),log))(['api','graphql','-f','query={repository(owner:"mutation",name:"r"){pullRequest(number:7){number}}}']);assert.equal(log.length,1);
 assert.throws(()=>readOnlyGh(runner(world()))(['api','graphql','-f','query={a} mutation{b}']));
 const exec=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--reviewed',HEAD,'--require-check','--grant-at'],{encoding:'utf8',cwd:os.tmpdir()});
 assert.equal(exec.status,1);
});

const lightWorld=(files,config={enabled:true,testCommand:['npm','test']})=>{const w=world();w.prFiles=files.map(([filename,patch='+x',status='modified'])=>({filename,status,additions:1,deletions:0,changes:1,patch}));w.compare[`main...${HEAD}`]={status:'ahead',merge_base_commit:{sha:MB},total_commits:1,files:w.prFiles};w.lightConfig=config;w.commitInfo[HEAD]={commit:{tree:{sha:'THx'}}};w.commitInfo[MB]={commit:{tree:{sha:'TBx'}}};w.commitInfo.main={commit:{tree:{sha:'TBx'}}};return w;};
const light=(w,options={})=>mergeCheck({...base,reviewed:null,light:true,...options},{runner:runner(w),sleep:()=>{}});

test('--light passes for a small plain document when the base enables it, and reads only GET routes',()=>{
 const log=[],result=mergeCheck({...base,reviewed:null,light:true},{runner:runner(lightWorld([['docs/util.md']]),log),sleep:()=>{}});
 assert.equal(result.passed,true,JSON.stringify(result.items));
 assert.equal(status(result,'lightPath'),'pass');assert.equal(status(result,'reviewedHead'),undefined);
 for(const args of log)assert(!args.some(a=>['-X','--method','-F','--field','--input'].includes(a)));
});

// A base with no required check and no testCommand (a docs-only repository): a docs-only PR that passed --light has
// nothing that runs a test, so requiredChecks passes on the light judgement, bound to the PR HEAD and base. Before this,
// it was told to pass --review-status, which --light excludes, so no way in the session led to a pass.
test('--light: a docs-only PR on a base with no required check and no testCommand passes requiredChecks',()=>{
 const baseSha='f'.repeat(40),make=(files,config={enabled:true})=>{const w=lightWorld(files,config);w.rules=[];w.runs=[];w.branch={protected:false,commit:{sha:baseSha}};w.configAlso=[baseSha];return w;};
 const r=light(make([['docs/util.md']])),checks=r.items.find(i=>i.name==='requiredChecks');
 assert.equal(checks.status,'pass',JSON.stringify(checks));assert.equal(checks.source,'light-docs-only');assert.equal(r.passed,true,JSON.stringify(r.items));
 // Not docs only: the light judgement is not a verification of code, so the ways named are a testCommand and local-check, a
 // GitHub check, or the normal path (--review-status in place of --light, never beside it).
 const code=light(make([['src/a.mjs']])).items.find(i=>i.name==='requiredChecks');
 assert.notEqual(code.status,'pass');assert.match(code.detail,/declare testCommand[\s\S]*--review-status <status\.json>\.\.\. instead of --light/);
 // A declared testCommand still needs its local-check evidence; another HEAD does not pass.
 assert.notEqual(status(light(make([['docs/util.md']],{enabled:true,testCommand:['npm','test']})),'requiredChecks'),'pass');
 const moved=make([['docs/util.md']]);moved.pr.headRefOid=MAIN;assert.notEqual(status(light(moved),'requiredChecks'),'pass');
 // A failed light judgement does not pass requiredChecks.
 assert.notEqual(status(light(make([['src/auth.mjs']])),'requiredChecks'),'pass');
});

// A light judgement that cannot be read (GitHub's compare fails past its retries) is not one that judged the change: the
// PR is held and the same check runs again, not sent to a testCommand or the normal path.
test('--light: a light judgement that cannot be read holds requiredChecks on a base with no required check and no testCommand',()=>{
 const w=lightWorld([['docs/util.md']],{enabled:true});w.rules=[];w.runs=[];w.branch={protected:false,commit:{sha:'f'.repeat(40)}};w.configAlso=['f'.repeat(40)];
 w.fail=args=>/\/compare\//.test(args[1]??'');
 const r=light(w),checks=r.items.find(i=>i.name==='requiredChecks');
 assert.equal(r.items.find(i=>i.name==='lightPath').kind,'undetermined');
 assert.equal(checks.kind,'undetermined',JSON.stringify(checks));assert.match(checks.detail,/run the same merge-check again/);
 assert.deepEqual(r.blocking.unmet,[],JSON.stringify(r.items.filter(i=>i.kind==='unmet')));assert(r.hold);
});

test('--light fails for a protected path, a missing config, a deploy workflow and a missing patch',()=>{
 for(const w of [lightWorld([['src/auth.mjs']]),lightWorld([['src/a.mjs']],null),lightWorld([['src/a.mjs']],{enabled:false}),lightWorld([['img/a.png',undefined]])]){
  if(w.lightConfig===undefined||w.lightConfig===null)delete w.lightConfig;
  if(w.prFiles[0].filename==='img/a.png')delete w.prFiles[0].patch;
  const result=light(w);assert.equal(result.passed,false);assert.equal(status(result,'lightPath'),'fail');
 }
 const w=lightWorld([['src/a.mjs']]);w.workflows={'deploy.yml':'on:\n  push:\njobs:\n  d:\n    steps:\n      - run: npm publish'};
 assert.match(light(w).items.find(i=>i.name==='lightPath').detail,/deploy\.yml/);
 // #2179 (re-check M3): code is not light with or without a testCommand; a document needs none.
 const k=lightWorld([['src/a.mjs']]);k.lightConfig={enabled:true};
 assert.match(light(k).items.find(i=>i.name==='lightPath').detail,/src\/a\.mjs: not a plain document/);
 assert.match(light(lightWorld([['src/a.mjs']])).items.find(i=>i.name==='lightPath').detail,/src\/a\.mjs: not a plain document/);
 const kd=lightWorld([['docs/a.md']]);kd.lightConfig={enabled:true};assert.equal(status(light(kd),'lightPath'),'pass');
});

test('--light: without a config file the light path is on by default (#2116), only for docs',()=>{
 const docs=lightWorld([['docs/guide.md']]);delete docs.lightConfig;
 assert.equal(status(light(docs),'lightPath'),'pass');
 const code=lightWorld([['src/a.mjs']]);delete code.lightConfig;
 assert.match(light(code).items.find(i=>i.name==='lightPath').detail,/src\/a\.mjs: not a plain document/);
 // Only a 404 is absence: another error reading the config fails closed, never the on-by-default absence.
 const err=lightWorld([['docs/guide.md']]);delete err.lightConfig;err.lightConfigError='HTTP 500';
 const e=light(err);assert.equal(e.passed,false);assert.equal(status(e,'lightPath'),'unreadable');
 // A repository name containing 404 must not turn a 500 into absence (only gh's HTTP 404 after the route counts).
 const named=lightWorld([['docs/guide.md']]);delete named.lightConfig;named.lightConfigError='HTTP 500';
 const r404=mergeCheck({...base,repo:'o/r',reviewed:null,light:true},{runner:args=>{if(/contents\/\.agent-skill-chain\/light-path\.json/.test(args[1]??''))return {status:1,stdout:'',stderr:'gh: Server Error (HTTP 500) repos/o404/r'};return runner(named)(args);},sleep:()=>{}});
 assert.equal(r404.passed,false);assert.equal(status(r404,'lightPath'),'unreadable');
 for(const enabled of ['true',0])assert.match(light(lightWorld([['docs/guide.md']],{enabled})).items.find(i=>i.name==='lightPath').detail,/invalid light-path\.json/);
 const off=lightWorld([['docs/guide.md']],{enabled:false});
 assert.match(light(off).items.find(i=>i.name==='lightPath').detail,/disabled/);
});

test('--light fails for a submodule patch, removed and renamed files, 4 files, and reads the config at ?ref=<base>',()=>{
 const detail=w=>{const r=light(w);assert.equal(status(r,'lightPath'),'fail');return r.items.find(i=>i.name==='lightPath').detail;};
 assert.match(detail(lightWorld([['vendor/lib','-Subproject commit '+'1'.repeat(40)+'\n+Subproject commit '+'2'.repeat(40)]])),/submodule/);
 assert.match(detail(lightWorld([['src/a.mjs','+x','removed']])),/status removed/);
 assert.match(detail(lightWorld([['src/a.mjs','+x','renamed']])),/status renamed/);
 assert.match(detail(lightWorld(['a','b','c','d'].map(n=>[`src/${n}.mjs`]))),/4 non-test files/);
 assert.match(detail(lightWorld([['test/a.test.mjs','-it("x",()=>{})\n+y']])),/removes a test declaration/);
 assert.match(detail(lightWorld([['src/a.mjs','+it.skip(1)']])),/skip or disable/);
 const ok=light(lightWorld([['docs/a.md']]));assert.equal(status(ok,'lightPath'),'pass');
 assert.deepEqual(ok.items.find(i=>i.name==='lightPath').fileStats.map(f=>f.path),['docs/a.md']);
 // The config answers only at ?ref=main: a regression reading the default branch finds none and is normal.
 const log=[],w=lightWorld([['src/a.mjs']]);mergeCheck({...base,reviewed:null,light:true},{runner:runner(w,log),sleep:()=>{}});
 assert(log.some(a=>a[1]==='repos/o/r/contents/.agent-skill-chain/light-path.json?ref=main'));
 assert(!log.some(a=>/contents\/\.(agent-skill-chain|github)/.test(a[1])&&!/\?ref=main$/.test(a[1])));
 // An unreadable (empty) workflow is a deploy.
 const e=lightWorld([['src/a.mjs']]);e.workflows={'big.yml':''};assert.match(detail(e),/big\.yml.*unreadable/);
});

test('--light and --reviewed are mutually exclusive, and --light is a CLI flag',()=>{
 assert.throws(()=>mergeCheck({...base,light:true},{runner:runner(world())}),/mutually exclusive/);
 assert.throws(()=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main'},{runner:runner(world())}),/--reviewed/);
 const exec=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--light','--reviewed',HEAD],{encoding:'utf8',cwd:os.tmpdir()});
 assert.notEqual(exec.status,0);assert.match(exec.stderr,/mutually exclusive/);
 assert.match(spawnSync(process.execPath,[cli,'merge-check','--help'],{encoding:'utf8'}).stdout,/--light/);
});

// #2179 (design C): the same table as risk-check (test_light_path_allowlist), through the compare and contents of GitHub.
for(const c of CASES){
 test(`--light: ${c.name} is ${c.expect==='light'?'eligible':'not eligible'} (the same decision as risk-check)`,()=>{
  const w=lightWorld(Object.entries(c.files).map(([p,[was,now]])=>[p,hunk(was,now).patch,was===''?'added':'modified']));
  for(const f of w.prFiles){const [was,now]=c.files[f.filename],h=hunk(was,now);Object.assign(f,{additions:h.additions,deletions:h.deletions,changes:h.additions+h.deletions});}
  w.texts={base:{},head:{}};for(const [p,[was,now]] of Object.entries(c.files)){if(was!=='')w.texts.base[p]=was;w.texts.head[p]=now;}
  const r=light(w);
  assert.equal(status(r,'lightPath'),c.expect==='light'?'pass':'fail',r.items.find(i=>i.name==='lightPath')?.detail);
 });
}

// The same workflow table as risk-check (test_risk_check): the base's workflows read against the PR's base branch and files.
for(const c of WORKFLOW_CASES){
 const file=c.file??'w.yml';
 test(`--light: ${c.name} is ${c.expect} (the same decision as risk-check)`,()=>{
  const w=lightWorld(c.paths.map(p=>[p]));w.workflows={[file]:c.workflow};
  const r=light(w),item=r.items.find(i=>i.name==='lightPath');
  // A change with code is normal for itself too; the workflow must still be named.
  assert.equal(status(r,'lightPath'),c.expect==='light'?'pass':'fail',item?.detail);
  if(c.expect==='normal')assert.match(item.detail,new RegExp(`${file.replace('.','\\.')}: can run on a merge into main .*deploy on merge`));
 });
}
test('--light: path filters are not trusted when the merge may change other paths (1,000 commits, or the base tip lost the file)',()=>{
 const deploy=`on:\n  push:\n    branches: [main]\n    paths-ignore: ['docs/**']\njobs:\n  d:\n    steps:\n      - run: ./deploy.sh\n`;
 const ok=lightWorld([['docs/a.md']]);ok.workflows={'w.yml':deploy};assert.equal(status(light(ok),'lightPath'),'pass');
 const many=lightWorld([['docs/a.md']]);many.workflows={'w.yml':deploy};many.compare[`main...${HEAD}`].total_commits=1000;
 assert.match(light(many).items.find(i=>i.name==='lightPath').detail,/w\.yml: can run on a merge into main/);
 const moved=lightWorld([['docs/a.md']]);moved.workflows={'w.yml':deploy};moved.commitInfo.main={commit:{tree:{sha:'TBx'+Buffer.from('src').toString('hex')}}};
 assert.match(light(moved).items.find(i=>i.name==='lightPath').detail,/w\.yml: can run on a merge into main/);
});

const lightDetail=w=>{const r=light(w);assert.equal(status(r,'lightPath'),'fail');return r.items.find(i=>i.name==='lightPath').detail;};
test('--light fails for a symlink or a submodule by Git tree mode (also a symlink to a repo file) and for a mode change',()=>{
 for(const [mode,re] of [['120000',/symlink/],['160000',/submodule/]]){
  const w=lightWorld([['src/a.mjs']]);w.modes={head:{'src/a.mjs':mode}};
  assert.match(lightDetail(w),re);
 }
 // nested path, walked through sub trees by sha
 const n=lightWorld([['src/deep/a.mjs']]);n.modes={head:{'src/deep/a.mjs':'120000'}};assert.match(lightDetail(n),/symlink/);
 assert.equal(status(light(lightWorld([['docs/deep/a.md']])),'lightPath'),'pass');
 // a mode change together with a content change is seen through the base mode
 const m=lightWorld([['bin/run.sh']]);m.modes={head:{'bin/run.sh':'100755'}};assert.match(lightDetail(m),/mode change/);
 // a truncated tree that lacks the entry fails closed
 const t=lightWorld([['src/a.mjs']]);t.truncatedTrees=true;assert.match(lightDetail(t),/truncated/);
 const w=lightWorld([['bin/run.sh','']]);w.prFiles[0].changes=0;w.prFiles[0].additions=0;delete w.prFiles[0].patch;
 assert.match(lightDetail(w),/mode/);
});

test('--light checks every file up to the configured maxFiles and reads the config first',()=>{
 const w=lightWorld(['a','b','c','d'].map(n=>[`docs/${n}.md`]),{enabled:true,testCommand:['npm','test'],maxFiles:4});
 w.modes={head:{'docs/d.md':'120000'}};assert.match(lightDetail(w),/docs\/d\.md: symlink/);
 const v=lightWorld(['a','b','c','d'].map(n=>[`docs/${n}.md`]),{enabled:true,testCommand:['npm','test'],maxFiles:4});assert.equal(status(light(v),'lightPath'),'pass');
});

test('#2265: --light checks every file, test files included, when only the non-test files are within maxFiles',()=>{
 // #2179 (design C): every test file is normal by itself; every file is still read and named.
 const many=[['src/a.mjs'],['src/b.mjs'],...['a','b','c','d','e'].map(n=>[`test/${n}.test.mjs`,'+x','added'])];
 assert.equal(status(light(lightWorld(many)),'lightPath'),'fail');
 for(const n of ['a','b','c','d','e'])assert.match(lightDetail(lightWorld(many)),new RegExp(`test/${n}\\.test\\.mjs: changes the test area`));
 assert.doesNotMatch(lightDetail(lightWorld(many)),/non-test files changed/);
 // The 5th test file is a symlink, or turns a skip on in a value line: still read through the tree and the contents.
 const w=lightWorld(many);w.modes={head:{'test/e.test.mjs':'120000'}};assert.match(lightDetail(w),/test\/e\.test\.mjs: symlink/);
 const s=lightWorld([...many.slice(0,6),['test/e.test.mjs','-  false\n+  true']]);
 s.texts={base:{'test/e.test.mjs':"test('a',{skip:\n  false},()=>{});\n"},head:{'test/e.test.mjs':"test('a',{skip:\n  true},()=>{});\n"}};
 assert.match(lightDetail(s),/test\/e\.test\.mjs: adds a test skip/);
 // 4 non-test files are over the default maxFiles whatever the tests.
 assert.match(lightDetail(lightWorld([...['a','b','c','d'].map(n=>[`src/${n}.mjs`]),['test/a.test.mjs']])),/4 non-test files changed/);
});

test('--light sees a multi-line skip change of only the value line, and a removed declaration with no net lines',()=>{
 const w=lightWorld([['src/a.mjs','-  false\n+  true']]);w.texts={base:{'src/a.mjs':'x({\n skip:\n  false\n})\n'},head:{'src/a.mjs':'x({\n skip:\n  true\n})\n'}};
 assert.match(lightDetail(w),/skip or disable/);
 const ok=lightWorld([['src/a.mjs','-  true\n+  false']]);ok.texts={base:{'src/a.mjs':'x({\n skip:\n  true\n})\n'},head:{'src/a.mjs':'x({\n skip:\n  false\n})\n'}};
 assert.doesNotMatch(light(ok).items.find(i=>i.name==='lightPath').detail,/skip or disable/);
 const d=lightWorld([['test/a.test.mjs','+// c']]);d.texts={base:{'test/a.test.mjs':"it('a',()=>{});\nit('b',()=>{});\n"},head:{'test/a.test.mjs':"it('a',()=>{});\n// c\n"}};
 assert.match(lightDetail(d),/removes a test declaration/);
 const big=lightWorld([['src/a.mjs']]);big.big='src/a.mjs';assert.match(lightDetail(big),/unreadable/);
});

test('--light reads the old side at the merge base, not the base tip; no merge base or a 404 of an existing file is not light',()=>{
 const lp=r=>r.items.find(i=>i.name==='lightPath');
 // The base tip gained a skip after the branch point: reading it would hide the skip this PR adds.
 const w=lightWorld([['test/a.test.mjs','+x']]);w.texts={base:{'test/a.test.mjs':"test('a',()=>{});\n"},head:{'test/a.test.mjs':"test('a',{skip:\n true},()=>{});\n"}};
 w.commitInfo.main={commit:{tree:{sha:'TBx'}}};
 assert.equal(lp(mergeCheck({...base,reviewed:null,light:true},{runner:runner(w,[]),sleep:()=>{}})).status,'fail');
 const n=lightWorld([['src/a.mjs']]);delete n.compare[`main...${HEAD}`].merge_base_commit;
 assert.notEqual(lp(mergeCheck({...base,reviewed:null,light:true},{runner:runner(n,[]),sleep:()=>{}})).status,'pass');
 const g=lightWorld([['src/a.mjs']]);g.gone=['base:src/a.mjs'];
 assert.notEqual(lp(mergeCheck({...base,reviewed:null,light:true},{runner:runner(g,[]),sleep:()=>{}})).status,'pass');
});

// --review-status (review.md「重要度別の是正と再レビュー」): the chain of host-session reviews from the first full review to
// the last re-check. Entries are built as host-session writes them; each re-check names the previous status.json by hash.
// (CodeRabbit 4th on 4098d42f9) The worktree the reviews ran in: merge-check reads its record of earlier reviews and fails
// when it cannot, so the evidence names a Git worktree that is there (an empty record: nothing left open).
const TARGET=(()=>{const dir=tempDir('asc-mc-target-');spawnSync('git',['init','-q',dir]);spawnSync('git',['-C',dir,'remote','add','origin',`https://github.com/${REPO}.git`]);process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;})();
const REVIEW_FIXTURES=tempDir('asc-review-fixtures-');process.on('exit',()=>fs.rmSync(REVIEW_FIXTURES,{recursive:true,force:true}));
// runs: lay the entries out as review-run does (<root>/asc-review/<NNN>/review/status.json), one run directory per entry.
function reviewChain(specs,{runs=false}={}){
 const entries=[],root=tempDir('chain-',REVIEW_FIXTURES);
 for(const [index,spec] of specs.entries()){
  const defaults=`findings\nASC-REVIEW high=${spec.high??0} medium=${spec.medium??0} low=${spec.low??0}\n`;
  const accepted=spec.answers===false?[]:Array.isArray(spec.inScope)?spec.inScope.map(([, , id])=>id):Array.isArray(spec.inScopeRaw)?spec.inScopeRaw.map(q=>q?.id).filter(Boolean):[];
  let result=`${accepted.map(id=>`- ${id}: resolved\n`).join('')}${spec.result??defaults}`;
  const question=Number(parseVerdict(result)?.question??0);
  if(question&&!result.includes('## ASC questions')&&!spec.missingQuestions)result=result.replace(/(^ASC-REVIEW)/m,`## ASC questions\n${Array.from({length:question},(_,i)=>`Q${i+1} fixture question`).join('\n')}\n$1`);
  // spec.follow: the entry names the entry just before it (a check of base merge resolutions, and the re-check after one).
  const before=spec.follow?entries.slice(-1):entries.filter(e=>e.round===(spec.round??index)-1);
  const covered=[...new Set(specs.filter((part,offset)=>(part.round??offset)===(spec.round??index)&&(part.head??HEAD)===(spec.head??HEAD)).flatMap(part=>part.covered??['a','b']))].sort();
  const status={schema:'asc-host-session/v1',status:spec.status??'completed',targetHead:spec.head??HEAD,targetDirectory:spec.target??TARGET,finishedAt:Object.hasOwn(spec,'finishedAt')?spec.finishedAt:'2026-12-08T00:00:00Z',...('branch' in spec?{branch:spec.branch}:{}),...('gitCommonDir' in spec?{gitCommonDir:spec.gitCommonDir}:{}),...('gitDir' in spec?{gitDir:spec.gitDir}:{}),...('promptFile' in spec?{promptFile:spec.promptFile}:{}),...('promptSha256' in spec?{promptSha256:spec.promptSha256}:{}),
   diff:{mergeBase:spec.mergeBase??(index?REVIEWED:MB),paths:spec.paths??[],changedPaths:spec.changedPaths??2,changedPathsSha256:spec.changedHash??sha256(covered.join('\0')),coveredPathList:spec.covered??['a','b'],...(spec.split?{split:spec.split}:{})},
   review:{schema:'asc-review-evidence/v1',kind:spec.kind??(index?'remediation':'initial'),round:spec.round??index,base:'main',
    previous:spec.previous??before.map(e=>({outputDir:path.dirname(e.file),statusSha256:e.statusSha256,targetHead:e.status.targetHead})),
    ...(spec.merges?{resolution:{baseCommit:MAIN,merges:spec.merges}}:{}),
    // #2179 independent review M1: inScope [[entry index, question number, id]] as host-session --in-scope-question records
    // it; inScopeRaw any value as is (the fail-closed cases).
    ...(Array.isArray(spec.inScope)?{inScopeQuestions:spec.inScope.map(([at,question,id])=>({id,statusSha256:entries[at].statusSha256,question}))}:{}),
    ...('inScopeRaw' in spec?{inScopeQuestions:spec.inScopeRaw}:{}),
    worktreeClean:!spec.tracked,worktree:{tracked:spec.tracked??0,untracked:spec.untracked??0},verdict:parseVerdict(result),resultSha256:sha256(result),...(spec.review??{})}};

  const bytes=JSON.stringify(status);
  const dir=runs?path.join(root,'asc-review',String(index+1).padStart(3,'0'),'review'):path.join(root,String(index));fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,'status.json');fs.writeFileSync(file,bytes);fs.writeFileSync(path.join(dir,'result.txt'),result);
  entries.push({file,status,statusSha256:sha256(bytes),result:spec.tamper?result+'x':result,round:status.review.round});
 }
 return entries;
}
function evidenceWorld(){
 const w=world();w.compare[`main...${REVIEWED}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};
 w.compare[`${REVIEWED}...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:REVIEWED}};w.compare[`${REVIEWED}...${REVIEWED}`]={status:'identical',files:[],merge_base_commit:{sha:REVIEWED}};
 return w;
}
const withEvidence=(w,entries)=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:entries},{runner:runner(w),sleep:()=>{}});
const detail=(result,name)=>result.items.find(i=>i.name===name)?.detail??'';

// A review chain whose evidence cannot be read because GitHub does not answer (a compare that fails for a moment past its
// retries) holds the PR: the reviewed HEAD is not known, which is not a condition the PR leaves unmet, so the result
// names the same check again (hold), not a fix of the PR.
test('a review chain that cannot be read for a GitHub read holds the PR, on a base with and without required checks',()=>{
 const chain=reviewChain([{head:REVIEWED,medium:1},{}]);
 for(const [why,change] of [['required checks',()=>{}],['no required check and no testCommand',w=>{w.rules=[];w.runs=[];w.branch={protected:false,commit:{sha:'f'.repeat(40)}};}]]){
  const w=evidenceWorld();change(w);if(why==='required checks')assert.equal(withEvidence(w,chain).passed,true,`${why}: control`);
  w.fail=args=>/\/compare\//.test(args[1]??'');
  const r=withEvidence(w,chain),kinds=Object.fromEntries(r.items.filter(i=>i.kind).map(i=>[i.name,i.kind]));
  assert.equal(r.passed,false,why);
  assert.equal(kinds.reviewEvidence,'undetermined',`${why}: ${JSON.stringify(r.items.find(i=>i.name==='reviewEvidence'))}`);
  assert.equal(kinds.reviewedHead,'undetermined',why);
  // On the base with no required check, requiredChecks reads the chain: it cannot be read either, so it is held too.
  if(why!=='required checks')assert.equal(kinds.requiredChecks,'undetermined',`${why}: ${JSON.stringify(r.items.find(i=>i.name==='requiredChecks'))}`);
  assert.deepEqual(r.blocking.unmet,[],`${why}: ${JSON.stringify(r.items.filter(i=>i.kind==='unmet'))}`);
  assert(r.hold,why);
 }
});

test('#2340 H12: merge-check rejects an otherwise intact previous link to another output directory',()=>{
 const proof=reviewChain([{head:REVIEWED,medium:1},{}]);
 assert.equal(withEvidence(evidenceWorld(),proof).passed,true);
 const previous=proof[1].status.review.previous[0],dir=previous.outputDir;fs.mkdirSync(path.join(dir,'existing'));
 previous.outputDir=dir+'/existing/..';assert.equal(withEvidence(evidenceWorld(),proof).passed,true);
 for(const outputDir of ['/missing/other-review',dir+'/missing/..']){
  previous.outputDir=outputDir;const denied=withEvidence(evidenceWorld(),proof);assert.equal(denied.passed,false);assert.match(detail(denied,'reviewEvidence'),/output directory differs/);
 }
});

test('--review-status: a full review then one re-check with high=0 medium=0 on the PR HEAD passes and derives the reviewed HEAD',()=>{
 const result=withEvidence(evidenceWorld(),reviewChain([{head:REVIEWED,high:1,low:1},{low:2}]));
 assert.equal(result.passed,true,JSON.stringify(result.items));
 const evidence=result.items.find(i=>i.name==='reviewEvidence');
 assert.equal(evidence.status,'pass');assert.equal(evidence.reviewed,HEAD);assert.match(evidence.detail,/initial at b{12} -> remediation 1 at a{12}; the last reports high=0 medium=0 low=2 \(record the Low/);
 assert.equal(status(result,'reviewedHead'),'pass');
 // #2179 C3: a chain without questions (question=0, the old verdict form of an older Reviewer, or both mixed) gives the
 // same items, texts and gh calls as before the questions were checked: no item is added and nothing more is read.
 const calls=specs=>{
  const log=[],entries=reviewChain(specs),r=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:entries},{runner:runner(evidenceWorld(),log),sleep:()=>{}});
  // Receipt identity must change with the actual status bytes, even if the optional zero question has no effect on the gate.
  assert.deepEqual(r.items.find(item=>item.name==='reviewEvidence').statusSha256,entries.map(entry=>entry.statusSha256));
  const items=r.items.map(item=>{const copy={...item};delete copy.statusSha256;return copy;});return {items,ghCalls:r.ghCalls,log};
 };
 const old=calls([{head:REVIEWED,result:'M1\nASC-REVIEW high=0 medium=1 low=0\n'},{result:'ok\nASC-REVIEW high=0 medium=0 low=1\n'}]);
 assert.deepEqual(old.items.map(i=>[i.name,i.status]),[['head','pass'],['base','pass'],['state','pass'],['mergeState','pass'],['reviewEvidence','pass'],['reviewedHead','pass'],['requiredChecks','pass'],['upToDate','pass'],['mergeQueue','info'],['threads','pass'],['revocation','not-applicable'],['closing','info']]);
 for(const [first,last] of [[' question=0',' question=0'],['',' question=0'],[' question=0','']]){
  const zero=calls([{head:REVIEWED,result:`M1\nASC-REVIEW high=0 medium=1 low=0${first}\n`},{result:`ok\nASC-REVIEW high=0 medium=0 low=1${last}\n`}]);
  assert.deepEqual(zero,old,`${first}|${last}`);
 }
 // High or Medium in the last review still fails first, with or without questions.
 assert.match(detail(withEvidence(evidenceWorld(),reviewChain([{head:REVIEWED,medium:1},{result:'M2\nASC-REVIEW high=0 medium=1 low=0 question=1\n'}])),'reviewEvidence'),/reports high=0 medium=1/);
 // A first review with no High or Medium is evidence on its own.
 // The first review must start at the merge base of its own HEAD: here GitHub reports another merge base for HEAD.
 const moved=evidenceWorld();moved.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MAIN}};
 assert.match(detail(withEvidence(moved,reviewChain([{mergeBase:MB,head:HEAD,low:1}])),'reviewEvidence'),new RegExp(`started at ${MB}, not at the merge base ${MAIN} `));
 const w=evidenceWorld();w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};
 assert.equal(withEvidence(w,reviewChain([{low:1}])).passed,true);
 // A re-check after a base merge has its paths limited by ASC to the remediation: it is not a partial first review.
 const limited=withEvidence(evidenceWorld(),reviewChain([{head:REVIEWED,medium:1},{paths:[':(literal)a'],changedPaths:5,covered:['a']}]));
 assert.equal(limited.passed,true,JSON.stringify(limited.items));
 // A re-check is one run: two entries of one round are refused.
 const twice=reviewChain([{head:REVIEWED,medium:1},{},{round:1,result:'distinct recheck\nASC-REVIEW high=0 medium=0 low=0\n'}]);
 assert.match(detail(withEvidence(evidenceWorld(),twice),'reviewEvidence'),/a re-check is one host-session run/);
});
// #2179 C3 items 3 and 4: the questions of the reviews (question=<n> in the verdict lines) against the PR body's records
// and the decision owner's PR comments. The first review asks `first` questions and the re-check `second`; the re-check
// was asked to confirm r0-Q1 (--in-scope-question), the 対象内 of BOTH below, unless spec says otherwise.
const asking=(first,second=0,spec={})=>reviewChain([{head:REVIEWED,result:`M1\nASC-REVIEW high=0 medium=1 low=0 question=${first}\n`},{result:`ok\nASC-REVIEW high=0 medium=0 low=0 question=${second}\n`,finishedAt:'2026-12-10T00:00:00Z',...(first?{inScope:[[0,1,'r0-Q1']]}:{}),...spec}]);
function questions(body,entries=asking(2),change=()=>{},{bind=true}={}){
 const w=evidenceWorld(),log=[];w.pr.body=body;w.branch={protected:false,commit:{sha:MAIN}};w.compare[`${MAIN}...${HEAD}`]={status:'ahead',merge_base_commit:{sha:MAIN},files:[{filename:'a',status:'modified'},{filename:'b',status:'modified'}]};change(w);
 w.pr.comments={totalCount:w.issues[7].comments};
 if(bind){
  const records=verifyEvidenceChain(entries).questions??[];
  const sourceLines=records.map(q=>`asc-question-source ${q.id} ${q.source}`).join('\n');
  w.pr.body+=`\n${sourceLines}\n`;
  for(const entry of w.comments[7]??[])if(typeof entry.body==='string')entry.body+=`\n${sourceLines}\n`;
 }
 const result=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:entries},{runner:runner(w,log),sleep:()=>{}});
 return {result,log,found:result.items.find(i=>i.name==='questions'),read:route=>log.some(args=>args[1].split('?')[0]===route)};
}
const comment=(id,body,author_association='OWNER',at='2026-12-09T00:00:00Z')=>({id,body,author_association,user:{id:41,login:'u'},created_at:at,updated_at:at});
const withComments=(...list)=>w=>{w.comments[7]=list;w.issues[7].comments=list.length;};
const BOTH='Relates to #1\n\n- asc-question r0-Q1 対象内\n- asc-question r0-Q2 未確認 探した場所: 要求の文、Issue #1、src/a.mjsの呼出し元\n';
test('questions: only ordinary prose can declare a disposition, source, decision, question or answer',()=>{
 const wraps=[
  marker=>`[ref]: https://example.org "Example\n${marker}\nend"`,
  marker=>`[text](https://example.org "Example\n${marker}\nend")`,
  marker=>`[text\n${marker}\nend](https://example.org)`,
  marker=>`![text](https://example.org "Example\n${marker}\nend")`,
  marker=>`![text\n${marker}\nend](https://example.org)`,
  marker=>`[text\n${marker}\nend][ref]\n\n[ref]: https://example.org`
 ];
 const entries=asking(2),sources=verifyEvidenceChain(entries).questions.map(q=>`asc-question-source ${q.id} ${q.source}`);
 const body=BOTH+'\n'+sources.join('\n'),decision='asc-question-decision r0-Q2 対象外',explicit=decision+'\n'+sources[1];
 const checked=(text,owner)=>questions(text,entries,withComments(comment(1,owner)),{bind:false});
 assert.equal(checked(body,explicit).result.passed,true);
 for(const wrap of wraps){
  const hidden=wrap(decision),denied=checked(body,hidden+'\n\n'+sources[1]);assert.equal(denied.result.passed,false,hidden);assert.match(denied.found.detail,/without a decision/);
  assert.equal(checked(body,hidden+'\n\n'+explicit).result.passed,true,hidden);
 }
 for(const wrap of wraps.slice(0,2)){
  const disposition=checked('asc-question r0-Q1 対象内\n\n'+wrap('asc-question r0-Q2 未確認 探した場所: src/a.mjs')+'\n\n'+sources.join('\n'),explicit);
  assert.equal(disposition.result.passed,false);assert.match(disposition.found.detail,/no record of r0-Q2/);
  const source=checked(BOTH+'\n'+sources[0]+'\n\n'+wrap(sources[1]),explicit);
  assert.equal(source.result.passed,false);assert.match(source.found.detail,/line \d+ "asc-question-source r0-Q2 [0-9a-f]+" is not read as a record because it is not read as plain text \(it is inside a link, image or other markup\)/);
  const ownerSource=checked(body,decision+'\n\n'+wrap(sources[1]));assert.equal(ownerSource.result.passed,false);assert.match(ownerSource.found.detail,/without a decision/);
  const hiddenQuestion=reviewChain([{result:'## ASC questions\n\n'+wrap('Q1 reach')+'\n\nASC-REVIEW high=0 medium=0 low=0 question=1'}]);
  assert.match(detail(questions('',hiddenQuestion).result,'reviewEvidence'),/must list Q1 through Q1/);
  const hiddenAnswer=asking(1,0,{answers:false,result:wrap('    - r0-Q1: resolved')+'\n\nASC-REVIEW high=0 medium=0 low=0'});
  assert.match(detail(questions('asc-question r0-Q1 対象内',hiddenAnswer).result,'reviewEvidence'),/exactly one visible answer/);
  const actualAnswer=asking(1,0,{answers:false,result:wrap('    - r0-Q1: resolved')+'\n\n- r0-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0'});
  assert.equal(questions('asc-question r0-Q1 対象内',actualAnswer).result.passed,true);
 }
 const marked='Relates to #1\n\n- **asc-question r0-Q1 対象内**\n1. __asc-question r0-Q2 未確認 探した場所: src/a.mjs__\n\n'+sources.map(s=>`- **${s}**`).join('\n');
 assert.equal(checked(marked,explicit).result.passed,true);
});
test('questions: the PR body must record every question id of the reviews as 対象内 or 未確認 with the places searched',()=>{
 const none=questions('Relates to #1');
 assert.equal(none.result.passed,false);assert.equal(none.found.status,'fail');
 assert.match(none.found.detail,/question=2 \(r0-Q1, r0-Q2\).*no record of r0-Q1, r0-Q2.*Check once whether each input is reached.*asc-question <id> 対象内.*asc-question <id> 未確認 探した場所: /);
 // The records failed, so no comment and no project setting is read.
 assert(!none.read(`repos/${REPO}/issues/7`)&&!none.read(`repos/${REPO}/contents/.agent-skill-chain/review-evidence.json`));
 const problem=(body,pattern,entries)=>{const r=questions(body,entries);assert.equal(r.found.status,'fail',body);assert.match(r.found.detail,pattern,body);};
 problem('asc-question r0-Q1 対象内\nasc-question r1-Q1 対象内\n',/r1-Q1 is not a question of these reviews; no record of r0-Q2/);
 problem('asc-question r0-Q1 対象内\nasc-question r0-Q1 対象内\nasc-question r0-Q2 対象内\n',/r0-Q1 is recorded more than once/);
 problem('asc-question r0-Q1 対象内\nasc-question r0-Q2 未確認\n',/r0-Q2: 未確認 needs 探した場所: /);
 problem('asc-question r0-Q1 対象内\nasc-question r0-Q2 未確認 探した場所:  \n',/r0-Q2: 未確認 needs 探した場所: /);
 // The parent does not decide 対象外; any other value fails too.
 for(const value of ['対象外','保留','done'])problem(`asc-question r0-Q1 対象内\nasc-question r0-Q2 ${value}\n`,/r0-Q2: the disposition is .*, not 対象内 or 未確認/);
 problem('asc-question r0-Q1\nasc-question r0-Q2 対象内\n',/is not in the form "<id> 対象内" \(a note after a colon: "<id> 対象内: <note>"\) or "<id> 未確認 探した場所: <places>"; no record of r0-Q1/);
 // A record inside a code block, in a line's middle, or a decision line in the body is no record.
 problem('```\nasc-question r0-Q1 対象内\n```\nsee asc-question r0-Q2 対象内\nasc-question-decision r0-Q2 対象外\n',/no record of r0-Q1, r0-Q2/);
 problem('Example\n2. item\n   ```text\n    ```\nasc-question r0-Q1 対象内\nasc-question r0-Q2 対象内\n```\n',/no record of r0-Q1, r0-Q2/);
 // Each review's ids start at Q1 and carry the round; the parts of a first review split with --diff-path carry their order.
 problem('asc-question r0-Q1 対象内\n',/question=2 \(r0-Q1, r1-Q1\).*no record of r1-Q1/,asking(1,1));
 const parts=reviewChain([{head:REVIEWED,paths:['a'],covered:['a'],result:'Q\nASC-REVIEW high=0 medium=1 low=0 question=1\n'},{head:REVIEWED,round:0,kind:'initial',previous:[],mergeBase:MB,paths:['b'],covered:['b'],result:'Q\nASC-REVIEW high=0 medium=0 low=0 question=1\n'},{round:1,result:'- r0.1-Q1: resolved\n- r0.2-Q1: resolved\nASC-REVIEW high=0 medium=0 low=0\n'}]);
 const link=e=>({outputDir:path.dirname(e.file),statusSha256:e.statusSha256,targetHead:REVIEWED}),asked=(...list)=>list.map(([e,id])=>({id,statusSha256:e.statusSha256,question:1}));
 parts[2].status.review.previous=parts.slice(0,2).map(link);
 parts[1].status.review.carriedQuestions=[{source:parts[0].statusSha256,count:1,result:parts[0].result,raisedAt:null}];
 assert.equal(verifyEvidenceChain(parts,{allowOpenLast:true}).ok,true);
 problem('asc-question r0-Q1 対象内\n',/question=2 \(r0\.1-Q1, r0\.2-Q1\)/,parts);
 // 対象内 passes only through the re-check asked about each (#2179 independent review M1).
 assert.equal(questions('asc-question r0.1-Q1 対象内\n**asc-question r0.2-Q1 対象内**\n',parts).result.passed,false);
 parts[2].status.review.inScopeQuestions=asked([parts[0],'r0.1-Q1'],[parts[1],'r0.2-Q1']);
 assert.equal(questions('asc-question r0.1-Q1 対象内\n**asc-question r0.2-Q1 対象内**\n',parts).result.passed,true);
 // M3: the parts are numbered in the order the first re-check named them (its --previous-review), whatever order
 // merge-check is given, so host-session's id and merge-check's agree; an id recorded for another number fails the chain.
 const swapped=[parts[1],parts[0],parts[2]];
 assert.equal(questions('asc-question r0.1-Q1 対象内\nasc-question r0.2-Q1 対象内\n',swapped).result.passed,true);
 parts[2].status.review.previous=[link(parts[1]),link(parts[0])];
 assert.match(detail(questions('',parts).result,'reviewEvidence'),/records r0\.1-Q1 for the question this chain numbers r0\.2-Q1/);
 parts[2].status.review.inScopeQuestions=asked([parts[1],'r0.1-Q1'],[parts[0],'r0.2-Q1']);
 assert.equal(questions('asc-question r0.1-Q1 対象内\nasc-question r0.2-Q1 対象内\n',parts).result.passed,true);
 // --reviewed has no status.json to match: a PR that records questions does not pass round the check that way.
 const malformed=world();malformed.pr.body=[BOTH];assert.equal(run(malformed).passed,false);
 const legacy=world();legacy.pr.body=BOTH;
 const bypass=run(legacy);assert.equal(bypass.passed,false);assert.match(detail(bypass,'questions'),/--reviewed has no review record to match them with: pass every host-session review in order with --review-status/);
 assert.equal(run(world()).items.some(i=>i.name==='questions'),false);
});
test('questions: a record line that the body hides as HTML is named with the cause and is still not counted (#2401)',()=>{
 const both=asking(2,0,{inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']]}),records='asc-question r0-Q1 対象内\nasc-question r0-Q2 対象内\n';
 const quote=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 // #2390: an unknown tag with attribute-like words, or a <placeholder> alone on its line, opens an element never closed.
 for(const lead of ['<placeholder>','- <placeholder>','"- <previousId> [source <previous status SHA-256>]: resolved"']){
  const hidden=questions(`Relates to #1\n\n${lead}\n\n${records}`,both);
  assert.equal(hidden.result.passed,false,lead);
  assert.match(hidden.found.detail,new RegExp(`line 5 "asc-question r0-Q1 対象内" is not read as a record because it is read as HTML: line 3 \\(${quote(lead.trim())}\\) opens an HTML tag or comment that is not closed before it; line 6 "asc-question r0-Q2 対象内" is not read`),lead);
  // The hidden lines are reasons only: they do not count as records, and the guidance names the backticks.
  assert.match(hidden.found.detail,/no record of r0-Q1, r0-Q2\..*put any <…> in the body in backticks/,lead);
  assert.equal(questions(`Relates to #1\n\n\`${lead}\`\n\n${records}`,both).result.passed,true,lead);
 }
 // A placeholder pasted into the record line itself hides that line only.
 const own=questions('asc-question r0-Q1 対象内\nasc-question r0-Q2 未確認 探した場所: <where you looked>\n',both);
 assert.match(own.found.detail,/line 2 "asc-question r0-Q2 未確認 探した場所: <where you looked>" is not read as a record because it is read as HTML \(the line has an HTML tag\); line 4 "asc-question-source r0-Q1 .*no record of r0-Q2\./);
 // The cause named is the construct still open, not one already closed (CodeRabbit on #2404).
 assert.match(questions('Relates to #1\n\n<div>\n</div><span x>\n\n'+records,both).found.detail,/line 6 "asc-question r0-Q1 対象内" is not read as a record because it is read as HTML: line 4 \(<\/div><span x>\)/);
 assert.match(questions('Relates to #1\n\n<!--\n--> <!--\n\n'+records,both).found.detail,/line 6 "asc-question r0-Q1 対象内" is not read as a record because it is read as HTML: line 4 \(--> <!--\)/);
 // An HTML block that closes its tag still hides the rest of the block; an unclosed backtick keeps the line unread.
 assert.match(questions('<div></div>\nasc-question r0-Q1 対象内\n\nasc-question r0-Q2 対象内\n',both).found.detail,/line 2 "asc-question r0-Q1 対象内" is not read as a record because it is read as an HTML block; no record of r0-Q1\./);
 assert.match(questions('a ` b\nasc-question r0-Q1 対象内\n\nasc-question r0-Q2 対象内\n',both).found.detail,/line 2 "asc-question r0-Q1 対象内" is not read as a record because it follows an unclosed backtick \(`\) on an earlier line; no record of r0-Q1\./);
 // Code (fenced, indented, inline) and block quotes are visible examples: beside complete records they pass. Alone,
 // fenced code and quotes are only "no record"; #2471: indented and inline code are named as examples with the reason.
 for(const example of ['```\nasc-question r0-Q1 対象内\n```','    asc-question r0-Q1 対象内','> asc-question r0-Q1 対象内','``x\nasc-question r0-Q1 対象内\n``','``x\nasc-question r0-Q1 対象内`` <span x></span>']){
  assert.equal(questions(`${records}\n${example}\n`,both).result.passed,true,example);
  const alone=questions(`${example}\n\nasc-question r0-Q2 対象内\n`,both).found.detail;
  assert.match(alone,/no record of r0-Q1[.;]/,example);
  if(/^ {4}|^``x/.test(example))assert.match(alone,/line \d+ "asc-question r0-Q1 対象内[^"]*" is not read as a record because it is (?:an indented code block|in inline code)/,example);
  else assert.doesNotMatch(alone,/is not read as a record/,example);
 }
});
// #2471: the record forms parents write (list items at any depth, blanks before, a note after 対象内:) are read; a
// record in code (inline or indented) is an example, named only when the records are incomplete, so a body showing the
// form does not fail for it. A disposition that is not exactly 対象内 or 未確認 is never read as one.
test('questions: list, indent and a note after 対象内 are read; a record in code is named as an example only when a record is missing (#2471)',()=>{
 const entries=asking(1),source=verifyEvidenceChain(entries).questions[0].source,src=`asc-question-source r0-Q1 ${source}`;
 const check=body=>questions(`Relates to #1\n\n${body}\n`,entries,()=>{},{bind:false});
 for(const body of [`- asc-question r0-Q1 対象内\n- ${src}`,`* asc-question r0-Q1 対象内\n* ${src}`,`  asc-question r0-Q1 対象内\n  ${src}`,`1. asc-question r0-Q1 対象内\n2. ${src}`,
  `- 質問\n    - asc-question r0-Q1 対象内\n    - ${src}`,`- 質問\n\t- asc-question r0-Q1 対象内\n\t- ${src}`,
  `  - asc-question r0-Q1 対象内: main threadだけが終わったprocessはstatがZでも生存（#2444）\n  - ${src}`,`asc-question r0-Q1 対象内：注記\n${src}`,
  `asc-question r0-Q1 対象内\n${src}\n\n書き方の例: \n\`asc-question <id> 対象内\``])assert.equal(check(body).result.passed,true,body);
 // #2456 before the fix: the source line in backticks was dropped without a reason.
 const pr2456=check(`- asc-question r0-Q1 対象内\n- \`${src}\``);assert.equal(pr2456.result.passed,false);
 assert.match(pr2456.found.detail,/line 4 "- `asc-question-source r0-Q1 [0-9a-f]+" is not read as a record because it is in inline code \(backticks\): an example, not a record; write the record as plain text/);
 const indented=check(`段落\n\n    asc-question r0-Q1 対象内\n\n${src}`);assert.equal(indented.result.passed,false);
 assert.match(indented.found.detail,/line 5 "asc-question r0-Q1 対象内" is not read as a record because it is an indented code block/);assert.match(indented.found.detail,/no record of r0-Q1/);
 for(const [rest,why] of [['対象内 ではない',/is not in the form "<id> 対象内" \(a note after a colon: "<id> 対象内: <note>"\) or "<id> 未確認 探した場所: <places>"/],['対象内です',/the disposition is 対象内です, not 対象内 or 未確認/],['未確認: 探した場所: x',/the disposition is 未確認:/]]){
  const refused=check(`asc-question r0-Q1 ${rest}\n${src}`);assert.equal(refused.result.passed,false,rest);assert.match(refused.found.detail,why,rest);
 }
});
// #2540: the base tip advanced past the PR's baseRefOid; the compare answers at the new tip only.
const ADVANCED='f'.repeat(40),advanceBase=w=>{w.branch.commit.sha=ADVANCED;w.compare[`${ADVANCED}...${HEAD}`]=w.compare[`${MAIN}...${HEAD}`];delete w.compare[`${MAIN}...${HEAD}`];};
test('questions: 対象内 needs a later review, and an unconfirmed one stops the merge until the decision owner records a decision',()=>{
 // Both found reachable and the re-check was asked to confirm both: passes with no read beyond the usual ones.
 const both=asking(2,0,{inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']]});
 const fixed=questions('asc-question r0-Q1 対象内\nasc-question r0-Q2 対象内\n',both),plain=questions('Relates to #1',asking(0));
 assert.equal(fixed.result.passed,true,JSON.stringify(fixed.found));assert.equal(fixed.found.status,'pass');assert.equal(fixed.result.ghCalls,plain.result.ghCalls);assert.equal(plain.found,undefined);
 // #2179 independent review M1: a later re-check that was not asked about r0-Q2 confirms nothing of it.
 const unaskedEntries=asking(2),unasked=questions('asc-question r0-Q1 対象内\nasc-question r0-Q2 対象内\n',unaskedEntries);
 assert.equal(unasked.result.passed,false);assert.match(unasked.found.detail,/^r0-Q2 is 対象内, a Medium, and no re-check that was asked about it \(--in-scope-question\) ended without High or Medium; fix it with its test, commit, and run the re-check that confirms it:/);
 assert(unasked.found.detail.includes(`host-session ... --previous-review ${shellArg(path.dirname(unaskedEntries[1].file))} --in-scope-question r0-Q2 `));
 // A question the last review raised and the parent found reachable: the next re-check is asked about it.
 const lateEntries=asking(0,1),late=questions('asc-question r1-Q1 対象内\n',lateEntries);
 assert.equal(late.result.passed,false);assert.match(late.found.detail,/r1-Q1 is 対象内, a Medium, and no re-check that was asked about it /);
 assert(late.found.detail.includes(`--previous-review ${shellArg(path.dirname(lateEntries[1].file))} --in-scope-question r1-Q1`));
 // One unconfirmed question without a decision: the count leads the reason, which says what the decision owner records.
 const open=questions(BOTH);
 assert.equal(open.result.passed,false);assert.equal(open.found.status,'fail');
 assert.match(open.found.detail,/^1 unconfirmed question\(s\) without a decision \(r0-Q2\); the decision owner records, for each, one line in a PR comment: "asc-question-decision <id> 対象内".*"asc-question-decision <id> 対象外".*"asc-question-decision <id> 保留".*A merge grant, also a standing one, is not consent.*"allowUnconfirmedQuestions": true/);
 assert.deepEqual(open.found.undecided,['r0-Q2']);assert(!open.read(`repos/${REPO}/issues/7/comments`)); // the PR reports zero comments
 // The decision owner's line in a PR comment: 対象外 and 保留 let the merge pass; 保留 stays counted.
 for(const decisions of [['対象外','対象内'],['対象内','対象外']]){const conflict=questions(BOTH,asking(2),withComments(...decisions.map((d,i)=>comment(i+1,`asc-question-decision r0-Q2 ${d}`))));assert.equal(conflict.result.passed,false);assert.match(conflict.found.detail,/Conflicting decisions at the same update time/);}
 const out=questions(BOTH,asking(2),withComments(comment(1,'確認した。\nasc-question-decision r0-Q2 対象外')));
 assert.equal(out.result.passed,true,JSON.stringify(out.found));assert.deepEqual(out.found.decisions,[{id:'r0-Q2',decision:'対象外',by:'u',at:'2026-12-09T00:00:00.000Z',where:'comment 1'}]);
 assert(!out.read(`repos/${REPO}/contents/.agent-skill-chain/review-evidence.json`),'a decided question reads no project setting');
 const deferred=questions(BOTH,asking(2),withComments(comment(1,'asc-question-decision r0-Q2 保留')));
 assert.equal(deferred.result.passed,true);assert.deepEqual(deferred.found.deferred,['r0-Q2']);assert.match(deferred.found.detail,/1 保留: the decision is still open/);
 // 対象内 by the decision owner is a Medium: it needs a re-check asked about it that ended after the decision.
 const sameHead=reviewChain([{head:HEAD,result:'## ASC questions\nQ1 First reach\nQ2 Second reach\nASC-REVIEW high=0 medium=0 low=0 question=2'},{head:HEAD,mergeBase:HEAD,finishedAt:'2026-12-10T00:00:00Z',inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']]}]);
 const same=questions(BOTH,sameHead,w=>{withComments(comment(1,'asc-question-decision r0-Q2 対象内'))(w);w.compare[`${HEAD}...${HEAD}`]={status:'identical',files:[],merge_base_commit:{sha:HEAD}};w.compare[`main...${HEAD}`]={status:'ahead',merge_base_commit:{sha:MB},files:[{filename:'a',status:'modified'},{filename:'b',status:'modified'}]};});assert.equal(same.result.passed,true,detail(same.result,'reviewEvidence')+' '+JSON.stringify(same.found));
 const before=questions(BOTH,both,withComments(comment(1,'asc-question-decision r0-Q2 対象内')));
 assert.equal(before.result.passed,true,'the re-check asked about r0-Q2 ended on 12-10, after the decision of 12-09');
 const notAsked=questions(BOTH,asking(2),withComments(comment(1,'asc-question-decision r0-Q2 対象内')));
 assert.equal(notAsked.result.passed,false);assert.match(notAsked.found.detail,/r0-Q2 is 対象内, a Medium, and no re-check that was asked about it \(--in-scope-question\) ended without High or Medium after the decision/);
 for(const hidden of ['記載例: '+String.fromCharCode(92,92,96)+'\nasc-question-decision r0-Q2 対象外\n`','記載例: `\nasc-question-decision r0-Q2 対象外\n`','- > quoted\nasc-question-decision r0-Q2 対象外','<pre\n>\nasc-question-decision r0-Q2 対象外\n</pre>','> quoted\nasc-question-decision r0-Q2 対象外','<!--\nasc-question-decision r0-Q2 対象外\n-->','<pre>\nasc-question-decision r0-Q2 対象外\n</pre>','asc-question-decision r0-Q2 対象外\nasc-question-decision r0-Q2 対象内','Example\n2. item\n   ```text\n    ```\nasc-question-decision r0-Q2 対象外\n```','> Example\n>     continued\nasc-question-decision r0-Q2 対象外','<!DOCTYPE html\nasc-question-decision r0-Q2 対象外\n>']){
  assert.equal(questions(BOTH,both,withComments(comment(8,hidden))).result.passed,false);
 }
 assert.equal(questions(BOTH,both,withComments({...comment(9,'asc-question-decision r0-Q2 対象外'),created_at:['2026-12-09T00:00:00Z']})).result.passed,false);
 assert.equal(questions(BOTH,both,withComments({...comment(9,'asc-question-decision r0-Q2 対象外'),updated_at:null})).result.passed,false);
 for(const prefix of ['> # quoted heading\n','> quoted paragraph\n>\n','> quoted paragraph\n> ===\n'])assert.equal(questions(BOTH,both,withComments(comment(9,prefix+'asc-question-decision r0-Q2 対象外'))).result.passed,true,prefix);
 const allIn='asc-question r0-Q1 対象内\nasc-question r0-Q2 対象内';
 assert.equal(questions(allIn,both).result.passed,true);
 const invalidTime=questions(allIn,asking(2,0,{finishedAt:['2026-12-10T00:00:00Z'],inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']]}));
 assert.equal(invalidTime.result.passed,false);assert.match(invalidTime.found.detail,/no re-check that was asked about it/);
 // #2540: the PR's baseRefOid is the base at its last update; with the base tip advanced since (no merge of it, as on a
 // merge queue base) the questions are judged against the tip this run read, not failed as a base that moved.
 const staleBase=questions(allIn,both,advanceBase);
 assert.equal(staleBase.found.status,'pass',staleBase.found.detail);assert.equal(staleBase.result.passed,true,JSON.stringify(staleBase.result.items.filter(i=>i.status!=='pass'&&i.status!=='info')));
 // A stale baseRefOid does not hide a question that is not settled: it still fails for its own reason.
 const staleOpen=questions(BOTH,both,advanceBase);
 assert.equal(staleOpen.result.passed,false);assert.doesNotMatch(staleOpen.found.detail,/base SHA changed/);assert.match(staleOpen.found.detail,/r0-Q2/);
 const hiddenAnswer=asking(2,0,{inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']],answers:false,result:'例: `\n- r0-Q1: resolved\n- r0-Q2: resolved\n`\nASC-REVIEW high=0 medium=0 low=0'});
 assert.equal(questions(allIn,hiddenAnswer).result.passed,false);
 const hiddenListAnswer=asking(2,0,{inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']],answers:false,result:'Example\n2. item\n   ```text\n    ```\n- r0-Q1: resolved\n- r0-Q2: resolved\n```\nASC-REVIEW high=0 medium=0 low=0'});
 assert.equal(questions(allIn,hiddenListAnswer).result.passed,false);
 const after=questions(BOTH,both,withComments(comment(1,'asc-question-decision r0-Q2 対象内','OWNER','2026-12-11T00:00:00Z')));
 assert.equal(after.result.passed,false);assert.match(after.found.detail,/r0-Q2 is 対象内, a Medium, and no re-check that was asked about it .* after the decision/);
 assert.equal(questions(BOTH,asking(2,0,{finishedAt:undefined,inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']]}),withComments(comment(1,'asc-question-decision r0-Q2 対象内'))).result.passed,false,'a re-check without an end time is not taken as later');
 // The newest comment decides, whatever its place; an edit counts as its time.
 const newest=withComments(comment(1,'asc-question-decision r0-Q2 対象内','OWNER','2026-12-12T00:00:00Z'),comment(2,'asc-question-decision r0-Q2 対象外','MEMBER','2026-12-11T00:00:00Z'));
 assert.equal(questions(BOTH,asking(2),newest).result.passed,false);
 // A comment by someone outside the repository, a line in code, an unknown value or another id decides nothing.
 for(const [text,association,why] of [['asc-question-decision r0-Q2 対象外','NONE',/author association NONE/],['asc-question-decision r0-Q2 対象外','CONTRIBUTOR',/author association/],['asc-question-decision r0-Q2 ok','OWNER',/not "asc-question-decision <id> /]]){
  const r=questions(BOTH,asking(2),withComments(comment(1,text,association)));
  assert.equal(r.result.passed,false,text);assert.deepEqual(r.found.undecided,['r0-Q2']);assert.match(r.found.ignored[0].why,why);
 }
 assert.equal(questions(BOTH,asking(2),withComments(comment(1,'```\nasc-question-decision r0-Q2 対象外\n```'))).result.passed,false);
 // A malformed newer comment or a duplicated page must not leave an earlier decision in force.
 const earlier=comment(41,'asc-question-decision r0-Q2 対象外','OWNER','2026-12-10T00:00:00Z');
 const later=comment(42,'asc-question-decision r0-Q2 対象内','OWNER','2026-12-11T00:00:00Z');
 assert.equal(questions(BOTH,both,withComments(earlier,later)).result.passed,false);
 for(const body of [null,[],{}])assert.equal(questions(BOTH,both,withComments(earlier,{...later,body})).found.status,'unreadable');
 assert.equal(questions(BOTH,both,withComments(earlier,{...later,id:earlier.id})).found.status,'unreadable');
 // Comments that cannot be read are not read as no decision made: unreadable, not a pass.
 const unreadable=questions(BOTH,asking(2),w=>{w.issues[7].comments=1;w.fail=args=>args[1].startsWith(`repos/${REPO}/issues/7`);});
 assert.equal(unreadable.found.status,'unreadable');assert.equal(unreadable.result.passed,false);
});
test('questions: a project may choose to merge with unconfirmed ones on the base, with a decision still required for protected paths',()=>{
 const allow=config=>w=>{w.evidenceConfig=config;};
 const allowed=questions(BOTH,asking(2),allow({required:false,allowUnconfirmedQuestions:true}));
 assert.equal(allowed.result.passed,true,JSON.stringify(allowed.found));assert.equal(allowed.found.allowed,true);assert.deepEqual(allowed.found.undecided,['r0-Q2']);
 assert.match(allowed.found.detail,/^1 unconfirmed question\(s\) without a decision \(r0-Q2\); main allows merging with them .*Keep the count at the head of every report/);
 // Off, absent, or not a boolean: the default stops; an unreadable setting is unreadable.
 for(const config of [{required:true},{required:false,allowUnconfirmedQuestions:false}])assert.equal(questions(BOTH,asking(2),allow(config)).result.passed,false,JSON.stringify(config));
 for(const config of ['{','[]','{"allowUnconfirmedQuestions":"yes"}'])assert.match(questions(BOTH,asking(2),allow(config)).found.detail,/is not an object with "allowUnconfirmedQuestions": true\|false/,config);
 const unreadable=questions(BOTH,asking(2),w=>{w.evidenceConfigError='HTTP 502';});
 assert.equal(unreadable.found.status,'unreadable');assert.equal(unreadable.result.passed,false);
 // The setting is read on the base only: the runner answers 404 for any other ref, so a PR cannot allow itself.
 assert(allowed.log.some(args=>args[1]===`repos/${REPO}/contents/.agent-skill-chain/review-evidence.json?ref=${MAIN}`));
 // #2540: with the base tip advanced past the PR's stale baseRefOid, the setting and the diff are read at the tip this
 // run read (the runner answers the setting at ref=main or the tip only, and the diff from the tip only).
 const atTip=questions(BOTH,asking(2),w=>{allow({required:false,allowUnconfirmedQuestions:true})(w);advanceBase(w);});
 assert.equal(atTip.result.passed,true,JSON.stringify(atTip.found));assert.equal(atTip.found.allowed,true);
 assert(atTip.log.some(args=>args[1]===`repos/${REPO}/contents/.agent-skill-chain/review-evidence.json?ref=${ADVANCED}`));
 assert(atTip.read(`repos/${REPO}/compare/${ADVANCED}...${HEAD}`)&&!atTip.read(`repos/${REPO}/compare/${MAIN}...${HEAD}`));
 // The tip is read again after the reads at it; only a tip that moved during the check asks for a re-run.
 const moved=questions(BOTH,asking(2),w=>{allow({required:false,allowUnconfirmedQuestions:true})(w);advanceBase(w);w.branchLater={protected:false,commit:{sha:'9'.repeat(40)}};});
 assert.equal(moved.found.status,'fail');assert.match(moved.found.detail,/the tip of main moved during the check \(f{40} to 9{40}\); run merge-check again/);assert.equal(moved.result.passed,false);
 // A base tip this run could not read leaves a question that needs the base setting unreadable, not judged.
 const unreadTip=questions(BOTH,asking(2),w=>{allow({required:false,allowUnconfirmedQuestions:true})(w);w.branch.commit={};});
 assert.equal(unreadTip.found.status,'unreadable',unreadTip.found.detail);assert.equal(unreadTip.result.passed,false);
 // Money and migration: a covered path of that area stops the merge in spite of the choice; so does a review without its path list.
 const on={required:false,allowUnconfirmedQuestions:true};
 for(const file of ['src/billing/plan.mjs','app/models/Invoice.ts','src/calcTax.mjs','lib/checkout.py','db/migrate/001_add.sql','prisma/schema.prisma','src/料金.mjs','src/authz.mjs','src/acl.mjs','src/security/sanitize.mjs','src/trustBoundary.ts','src/dataDeletion.mjs']){
  const stopped=questions(BOTH,asking(2,0,{covered:['a',file]}),allow(on));
  assert.equal(stopped.result.passed,false,file);assert.match(stopped.found.detail,/allows merging with unconfirmed questions .*but not here: the change touches protected paths \(/,file);assert.deepEqual(stopped.found.stopArea,[file]);
 }
 for(const file of ['src/syntax.mjs','src/feedback.mjs','src/payload.mjs','src/reorder.mjs','docs/guide.md'])assert.equal(stopArea(file),false,file);
 // The actual PR can contain a base-side change not present in the recorded re-check paths.
 const actualOnly='src/billing/base-side.mjs';
 for(const file of [{filename:actualOnly,status:'removed'},{filename:'src/guide.mjs',previous_filename:actualOnly,status:'renamed'}]){
  const checked=questions(BOTH,asking(2),w=>{allow(on)(w);w.compare[`${MAIN}...${HEAD}`].files=[file];});
  assert.equal(checked.result.passed,false);assert.deepEqual(checked.found.stopArea,[actualOnly]);
 }
 const incomplete=questions(BOTH,asking(2),w=>{allow(on)(w);w.compare[`${MAIN}...${HEAD}`].files=Array.from({length:100},(_,i)=>({filename:`docs/guide-${i}.md`,status:'modified'}));});
 assert.equal(incomplete.result.passed,false);assert.match(incomplete.found.detail,/area is unknown/);
 for(const change of [c=>{c.files=[{filename:'docs/guide.md',status:['renamed']}];},c=>{c.files=[{filename:'docs/guide.md',status:'renamed'}];},c=>{c.merge_base_commit.sha=[MAIN];}]){
  const malformed=questions(BOTH,asking(2),w=>{allow(on)(w);change(w.compare[`${MAIN}...${HEAD}`]);});
  assert.equal(malformed.result.passed,false);assert.match(malformed.found.detail,/area is unknown/);
 }
 const unknown=asking(2);delete unknown[1].status.diff.coveredPathList;
 for(const entries of [unknown,asking(2,0,{covered:[]})])assert.match(questions(BOTH,entries,allow(on)).found.detail,/a review has no list of the paths it covered, so the area is unknown/);
 // The decision owner's own record passes in that area too: the choice is what the area limits, not the decision.
 const decided=questions(BOTH,asking(2,0,{covered:['src/billing/plan.mjs']}),w=>{allow(on)(w);withComments(comment(1,'asc-question-decision r0-Q2 保留'))(w);});
 assert.equal(decided.result.passed,true,JSON.stringify(decided.found));
});
test('questions: a base merge resolution gives its questions identifiers distinct from earlier questions',()=>{
 const question='## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n';
 const entries=reviewChain([{head:REVIEWED,result:question},{kind:'merge-resolution',round:0,follow:true,merges:1,result:question}]);
 const chain=verifyEvidenceChain(entries);
 assert.equal(chain.ok,true,chain.reason);
 assert.deepEqual(chain.questions.map(q=>q.id),['r0-Q1',`r0-${HEAD}-Q1`]);
 const phased=reviewChain([{head:REVIEWED,medium:1},{head:REVIEWED,medium:1},{head:REVIEWED},{kind:'merge-resolution',round:0,follow:true,merges:1,result:question},{head:HEAD,mergeBase:HEAD,round:1,follow:true,inScope:[[3,1,`r0-${HEAD}-Q1`]]}]);
 const rechecked=verifyEvidenceChain(phased);assert.equal(rechecked.ok,true,rechecked.reason);assert.equal(rechecked.questions[0].askedBy.at(-1).clean,true);
 const legacy=reviewChain([{head:REVIEWED},{kind:'merge-resolution',round:0,follow:true,merges:1,medium:1},{head:HEAD,mergeBase:HEAD,round:1,follow:true,result:question}]);
 const previous=previousReviews([path.dirname(legacy.at(-1).file)],{inScopeIds:[`r1-${HEAD}-Q1`]});assert.equal(previous.inScope[0].id,`r1-${HEAD}-Q1`);
});
test('questions: nested automatic and manual parts retain distinct identifiers',()=>{
 const id='f'.repeat(64),question='## ASC questions\nQ1 Check reach\nASC-REVIEW high=0 medium=0 low=0 question=1\n';
 const parts=reviewChain(['a','b','c'].map((file,index)=>({head:HEAD,kind:'initial',round:0,previous:[],mergeBase:MB,changedPaths:3,paths:[index<2?`:(literal)${file}`:file],covered:[file],result:question,...(index<2?{split:{id,index:index+1,count:2,scopePaths:2,scopeSha256:sha256('a\0b')}}:{})})));
 const chain=verifyEvidenceChain(parts);assert.equal(chain.ok,true,chain.reason);
 assert.deepEqual(chain.questions.map(q=>q.id),[`r0.1-${id}-Q1`,`r0.2-${id}-Q1`,'r0.3-Q1']);
});
test('questions: a decision and its PR record must identify the review that raised the question',()=>{
 const reviews=asking(2);
 const sources=verifyEvidenceChain(reviews).questions.map(q=>`asc-question-source ${q.id} ${q.source}`).join('\n');
 const missing=questions(BOTH,reviews,()=>{},{bind:false});
 assert.match(missing.found.detail,/needs "asc-question-source r0-Q2 /);
 const decisions=[
  comment(1,'asc-question-decision r0-Q2 対象外'),
  {...comment(1,`asc-question-decision r0-Q2 対象外\n${sources}`),user:null},
  comment(1,`asc-question-decision r0-Q2 対象外\n${sources}`,'OWNER','2026-12-07T00:00:00Z'),
  comment(1,`> asc-question-decision r0-Q2 対象外\n${sources}`)
 ];
 for(const candidate of decisions){
  const result=questions(`${BOTH}\n${sources}`,reviews,withComments(candidate),{bind:false});
  assert.equal(result.result.passed,false);
  assert.deepEqual(result.found.undecided,['r0-Q2']);
 }
});
// #2179 independent review M1: how a question is held × what follows the review that raised it. 対象内 (the parent's or
// the decision owner's) passes only through a re-check that was asked about it (--in-scope-question) and ended without
// High or Medium; a later review that was not asked about it confirms nothing.
test('questions: the table of a question\'s state and the re-check that follows decides the merge',()=>{
 const Q='Q1 x\nASC-REVIEW high=0 medium=0 low=0 question=1\n',raised={head:REVIEWED,result:`M1\n${Q.replace('medium=0','medium=1')}`};
 const later={
  none:()=>reviewChain([{head:HEAD,mergeBase:MB,result:Q}]),
  notAsked:()=>reviewChain([raised,{finishedAt:'2026-12-10T00:00:00Z'}]),
  askedFixed:()=>reviewChain([raised,{finishedAt:'2026-12-10T00:00:00Z',inScope:[[0,1,'r0-Q1']]}]),
  askedUnfixed:()=>reviewChain([raised,{finishedAt:'2026-12-10T00:00:00Z',medium:1,inScope:[[0,1,'r0-Q1']]}]),
 };
 const held={
  unconfirmed:['asc-question r0-Q1 未確認 探した場所: 要求の文',null],
  parentOut:['asc-question r0-Q1 対象外',null],
  parentIn:['asc-question r0-Q1 対象内',null],
  ownerOut:['asc-question r0-Q1 未確認 探した場所: 要求の文','対象外'],
  ownerIn:['asc-question r0-Q1 未確認 探した場所: 要求の文','対象内'],
 };
 // 'pass', or the item that stops the merge: questions, or reviewEvidence when the asked re-check left a Medium.
 const Q_='questions',E='reviewEvidence';
 const want={
  unconfirmed:{none:Q_,notAsked:Q_,askedFixed:Q_,askedUnfixed:E},
  parentOut:{none:Q_,notAsked:Q_,askedFixed:Q_,askedUnfixed:E},
  parentIn:{none:Q_,notAsked:Q_,askedFixed:'pass',askedUnfixed:E},
  ownerOut:{none:'pass',notAsked:'pass',askedFixed:'pass',askedUnfixed:E},
  ownerIn:{none:Q_,notAsked:Q_,askedFixed:'pass',askedUnfixed:E},
 };
 const outcome=result=>{const failed=result.items.filter(i=>!['pass','info','not-applicable'].includes(i.status)).map(i=>i.name);return result.passed?'pass':failed.includes(E)?E:failed.join(',');};
 const got={};
 for(const [state,[body,decision]] of Object.entries(held)){
  got[state]={};
  // The first review alone reviewed the PR HEAD, from the merge base.
  for(const [after,chain] of Object.entries(later))got[state][after]=questions(body,chain(),w=>{w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};if(decision)withComments(comment(1,`asc-question-decision r0-Q1 ${decision}`))(w);}).result;
  for(const after of Object.keys(later))got[state][after]=outcome(got[state][after]);
 }
 assert.deepEqual(got,want);
 // Two re-checks: the one asked about it leaves a Medium, so the next is asked again; one not asked again confirms nothing.
 const three=inScope=>reviewChain([raised,{head:REVIEWED,medium:1,inScope:[[0,1,'r0-Q1']]},{round:2,finishedAt:'2026-12-10T00:00:00Z',...(inScope?{inScope}:{})}]);
 assert.equal(questions('asc-question r0-Q1 対象内',three([[0,1,'r0-Q1']])).result.passed,true);
 const dropped=questions('asc-question r0-Q1 対象内',three(null));
 assert.equal(dropped.result.passed,false);assert.match(dropped.found.detail,/r0-Q1 is 対象内.*fix it with its test, commit, and run the re-check that confirms it/);assert.doesNotMatch(dropped.found.detail,/decision owner|remaining rounds/);
});
test('questions: a re-check\'s record of the questions it was asked about is matched fail-closed',()=>{
 const Q='M1\nASC-REVIEW high=0 medium=1 low=0 question=1\n';
 const chain=raw=>reviewChain([{head:REVIEWED,result:Q},{inScopeRaw:raw}]);
 const first=reviewChain([{head:REVIEWED,result:Q}])[0].statusSha256,entry=(over={})=>({id:'r0-Q1',statusSha256:first,question:1,...over});
 assert.equal(questions('asc-question r0-Q1 対象内',chain([entry()])).result.passed,true);
 for(const [raw,why] of [[null,/not a non-empty list/],['r0-Q1',/not a non-empty list/],[[],/not a non-empty list/],[{},/not a non-empty list/],
  [[null],/not \{id, statusSha256, question\}/],[['r0-Q1'],/not \{id, statusSha256, question\}/],[[entry({id:undefined})],/not \{id, statusSha256, question\}/],
  [[entry({question:0})],/not \{id, statusSha256, question\}/],[[entry({question:'1'})],/not \{id, statusSha256, question\}/],[[entry({statusSha256:1})],/not \{id, statusSha256, question\}/],
  [[entry(),entry()],/names r0-Q1 more than once/],[[entry({statusSha256:'f'.repeat(64)})],/not a question of a review before it/],
  [[entry({question:2,id:'r0-Q2'})],/not a question of a review before it/],[[entry({id:'r0-Q9'})],/not \{id, statusSha256, question\}/]]){
  const r=questions('asc-question r0-Q1 対象内',chain(raw));
  assert.equal(r.result.passed,false,JSON.stringify(raw));assert.match(detail(r.result,'reviewEvidence'),why,JSON.stringify(raw));
 }
 // A first review cannot have been asked about a question; nor can a re-check about its own.
 const own=reviewChain([{head:REVIEWED,result:Q},{result:'Q1\nASC-REVIEW high=0 medium=0 low=0 question=1\n'}]);
 own[1].status.review.inScopeQuestions=[{id:'r1-Q1',statusSha256:own[1].statusSha256,question:1}];
 assert.match(detail(questions('',own).result,'reviewEvidence'),/not a question of a review before it/);
 assert.match(detail(questions('',reviewChain([{result:'ok\nASC-REVIEW high=0 medium=0 low=0\n',inScopeRaw:[]}])).result,'reviewEvidence'),/not a non-empty list in a re-check/);
 // Questions a Reviewer listed but did not count (no question= in the verdict line) do not escape the check.
 const uncounted=reviewChain([{head:REVIEWED,result:'## ASC questions\nQ1 x\n## ASC findings\n- M1 y\nASC-REVIEW high=0 medium=1 low=0\n'},{}]);
 const escaped=questions('Relates to #1',uncounted);
 assert.equal(escaped.result.passed,false);assert(detail(escaped.result,'reviewEvidence').includes(`${uncounted[0].file}: result.txt lists 1 question(s) (Q<n>) under ## ASC questions, and its verdict line counts none`));
});
test('questions: every part of a split re-check must have been asked',()=>{
 const answer=[[0,1,'r0-Q1']];
 const build=second=>reviewChain([
  {head:REVIEWED,result:'ASC-REVIEW high=0 medium=1 low=0 question=1\n'},
  ...['a','b'].map((p,i)=>({round:1,paths:[`:(literal)${p}`],covered:[p],inScope:i===0||second?answer:undefined,
   split:{id:'split',index:i+1,count:2,scopePaths:2,scopeSha256:sha256('a\0b')}})),
 ]);
 const body='asc-question r0-Q1 対象内';
 assert.equal(questions(body,build(true)).result.passed,true);
 assert.equal(questions(body,build(false)).result.passed,false);
});
// #2416 (the shape of PR #2409): after --restart the new first review carries a question an earlier chain settled, and only a
// clean merge of the base follows it. The first review's answer confirms the question; without one, or unresolved, it stops.
test('#2416: a first review that answered a carried question resolved lets 対象内 pass with only a base merge after it',()=>{
 const source=sha256('earlier chain question'),id=`r0-${source}-Q1`,body=`Relates to #1\n\n- asc-question ${id} 対象内\n`;
 const restart=answer=>{const [entry]=reviewChain([{head:REVIEWED,result:`${answer}ASC-REVIEW high=0 medium=0 low=0 question=0\n`}]);
  entry.status.review.carriedQuestions=[{source,count:1,result:'## ASC questions\nQ1 does another caller reach this?\nASC-REVIEW high=0 medium=1 low=0 question=1\n',raisedAt:'2026-12-01T00:00:00Z'}];
  const bytes=JSON.stringify(entry.status);fs.writeFileSync(entry.file,bytes);return [{...entry,statusSha256:sha256(bytes)}];};
 const baseMerge=w=>{
  w.commitInfo[HEAD]={parents:[{sha:REVIEWED},{sha:MAIN}],commit:{tree:{sha:'th'}}};w.commitInfo[REVIEWED]={commit:{tree:{sha:'tr'}}};
  Object.assign(w.compare,{[`${MAIN}...main`]:'identical',
   [`${MAIN}...${REVIEWED}`]:{status:'diverged',files:[{filename:'a',sha:'1',status:'modified'},{filename:'b',sha:'2',status:'modified'}]},
   [`${REVIEWED}...${MAIN}`]:{status:'diverged',files:[{filename:'README.md',sha:'3',status:'modified'}]},
   [`${MAIN}...${HEAD}`]:{status:'ahead',merge_base_commit:{sha:MAIN},files:[{filename:'a',sha:'1',status:'modified'},{filename:'b',sha:'2',status:'modified'}]}});
 };
 const passed=questions(body,restart('- C1: resolved\n'),baseMerge);
 assert.equal(passed.found.status,'pass',passed.found.detail);
 assert.equal(passed.result.items.find(i=>i.name==='reviewedHead').status,'pass',JSON.stringify(passed.result.items.find(i=>i.name==='reviewedHead')));
 for(const answer of ['','- C1: unresolved (a:1, still reached)\n']){
  const stopped=questions(body,restart(answer),baseMerge);
  assert.equal(stopped.result.passed,false,answer);assert.equal(stopped.found.status,'fail',answer);
  assert.match(stopped.found.detail,new RegExp(`${id} is 対象内, a Medium, and no re-check that was asked about it`),answer);
 }
});
// #2461: the chain of PR #2455. Re-check 1 was run again at the same HEAD after ASC invalidated it and carries its
// question; a fix and a re-check of later commits follow, then only a clean merge of the base. The carried question is
// still counted; its 対象内 passes only with the re-check asked about it on the merged HEAD (host-session runs it there).
test('#2461: a carried question of an invalidated re-check passes 対象内 with its re-check after a re-check of later commits and a clean base merge',()=>{
 const H0='1'.repeat(40),H1='2'.repeat(40),source=sha256('invalidated re-check'),id=`r0-${source}-Q1`;
 const rewrite=entry=>{const bytes=JSON.stringify(entry.status);fs.writeFileSync(entry.file,bytes);entry.statusSha256=sha256(bytes);return entry;};
 const link=entry=>[{outputDir:path.dirname(entry.file),statusSha256:entry.statusSha256,targetHead:entry.status.targetHead}];
 const chain=answer=>{
  const [first,redo]=reviewChain([{head:H0,mergeBase:MB,result:'M1\nASC-REVIEW high=0 medium=1 low=0 question=1\n'},{head:H1,mergeBase:H0,inScope:[[0,1,'r0-Q1']],result:'ASC-REVIEW high=0 medium=0 low=0 question=0\n'}]);
  redo.status.review.carriedQuestions=[{source,count:1,result:'## ASC questions\nQ1 can a slow caller still reach this?\nASC-REVIEW high=0 medium=2 low=1 question=1\n',raisedAt:'2026-12-08T00:00:00Z'}];rewrite(redo);
  const [delta]=reviewChain([{head:REVIEWED,mergeBase:H1,kind:'delta',round:0,previous:link(redo)}]);
  const later=answer===null?[]:reviewChain([{head:HEAD,mergeBase:REVIEWED,kind:'remediation',round:1,previous:link(delta),inScopeRaw:[{id,statusSha256:source,question:1}],answers:false,result:`${answer}ASC-REVIEW high=0 medium=0 low=0 question=0\n`,covered:[],changedPaths:0}]);
  return [first,redo,delta,...later];
 };
 const baseMerge=w=>{
  Object.assign(w.compare,{[`main...${H0}`]:{status:'ahead',files:[],merge_base_commit:{sha:MB}},[`${H0}...${H1}`]:{status:'ahead',files:[],merge_base_commit:{sha:H0}},[`${H1}...${REVIEWED}`]:{status:'ahead',files:[],merge_base_commit:{sha:H1}}});
  w.commitInfo[HEAD]={parents:[{sha:REVIEWED},{sha:MAIN}],commit:{tree:{sha:'th'}}};w.commitInfo[REVIEWED]={commit:{tree:{sha:'tr'}}};
  Object.assign(w.compare,{[`${MAIN}...main`]:'identical',
   [`${MAIN}...${REVIEWED}`]:{status:'diverged',files:[{filename:'a',sha:'1',status:'modified'},{filename:'b',sha:'2',status:'modified'}]},
   [`${REVIEWED}...${MAIN}`]:{status:'diverged',files:[{filename:'README.md',sha:'3',status:'modified'}]},
   [`${MAIN}...${HEAD}`]:{status:'ahead',merge_base_commit:{sha:MAIN},files:[{filename:'a',sha:'1',status:'modified'},{filename:'b',sha:'2',status:'modified'}]}});
 };
 const body=`Relates to #1\n\n- asc-question r0-Q1 対象内\n- asc-question ${id} 対象内\n`;
 // The question of the invalidated review is counted: the chain ends in the re-check of later commits, and 対象内 has no
 // re-check that was asked about it (the record of PR #2455 before host-session could run one on the merged HEAD).
 const stopped=questions(body,chain(null),baseMerge);
 assert.equal(stopped.result.passed,false);assert.equal(stopped.found.status,'fail');
 assert.equal(stopped.result.items.find(i=>i.name==='reviewEvidence').status,'pass',detail(stopped.result,'reviewEvidence'));
 assert.match(stopped.found.detail,new RegExp(`${id} is 対象内, a Medium, and no re-check that was asked about it`));
 assert.match(stopped.found.detail,/also after clean merges of the base/,'the way out after a clean base merge is shown');
 // The re-check asked about it on the merged HEAD confirms it, and merge-check passes.
 const passed=questions(body,chain(`- ${id}: resolved\n`),baseMerge);
 assert.equal(passed.found.status,'pass',passed.found.detail);
 assert.equal(passed.result.items.find(i=>i.name==='reviewEvidence').status,'pass',detail(passed.result,'reviewEvidence'));
 assert.equal(passed.result.items.find(i=>i.name==='reviewedHead').status,'pass',JSON.stringify(passed.result.items.find(i=>i.name==='reviewedHead')));
 assert.equal(passed.result.passed,true,JSON.stringify(passed.result.items.filter(i=>i.status!=='pass')));
 // A re-check that leaves it unresolved, or answers nothing, does not.
 for(const answer of ['',`- ${id}: unresolved (a:1)\n`]){
  const open=questions(body,chain(answer),baseMerge);
  assert.equal(open.result.passed,false,answer);assert.equal(open.found.status,'fail',answer);
 }
});
// #2428 (CodeRabbit): a first review that carried a failure whose only question line was 0 件。 (taken for a question
// before #2428) owes nothing for it: the chain reads it with the current rule. A real carried question still owes.
test('#2428: a carried question that holds none under the current rule is no question debt; a real one still is',()=>{
 const zeroResult='## ASC questions\n0 件。\n\n## ASC findings\nNone\n\nASC-REVIEW high=0 medium=0 low=0 question=0\n';
 const realResult='## ASC questions\nDoes another caller reach this?\nASC-REVIEW high=0 medium=0 low=0 question=0\n';
 const zero=sha256('zero count carried'),real=sha256('real question carried');
 const carry=(records,answer='')=>{const [entry]=reviewChain([{head:REVIEWED,result:`${answer}ASC-REVIEW high=0 medium=0 low=0 question=0\n`}]);
  entry.status.review.carriedQuestions=records.map(([source,result])=>({source,count:1,result,raisedAt:'2026-12-01T00:00:00Z'}));
  const bytes=JSON.stringify(entry.status);fs.writeFileSync(entry.file,bytes);return [{...entry,statusSha256:sha256(bytes)}];};
 const zid=`r0-${zero}-Q1`,rid=`r0-${real}-Q1`;
 // Alone: no question, with or without an earlier record of it in the PR body or a resolved answer.
 for(const [body,answer] of [['Relates to #1\n',''],[`Relates to #1\n\n- asc-question ${zid} 未確認 探した場所: src/a.mjs\n- asc-question-source ${zid} ${zero}\n`,''],['Relates to #1\n','- C1: resolved\n']]){
  const chain=verifyEvidenceChain(carry([[zero,zeroResult]],answer));
  assert.equal(chain.ok,true,chain.reason);assert.deepEqual(chain.questions,[]);assert.deepEqual(chain.settledQuestions.map(q=>[q.id,q.source]),[[zid,zero]]);
  const got=questions(body,carry([[zero,zeroResult]],answer),()=>{},{bind:false});
  assert.equal(got.found.status,'pass',body);assert.equal(got.result.items.find(i=>i.name==='reviewEvidence').status,'pass');
 }
 // Beside a real carried question, the real one keeps its id, its alias (C2) and its debt.
 const both=carry([[zero,zeroResult],[real,realResult]]);
 assert.deepEqual(verifyEvidenceChain(both).questions.map(q=>q.id),[rid]);
 const owed=questions('Relates to #1\n',both);
 assert.equal(owed.result.passed,false);assert.match(owed.found.detail,new RegExp(`no record of ${rid}`));
 // The real one is still answered by its alias C2 (the empty one keeps C1), and its 対象内 then passes.
 const answered=carry([[zero,zeroResult],[real,realResult]],'- C1: resolved\n- C2: resolved\n');
 assert.equal(verifyEvidenceChain(answered).questions[0].askedBy.at(-1)?.clean,true);
 const settled=questions(`Relates to #1\n\n- asc-question ${rid} 対象内\n`,answered);
 assert.equal(settled.found.status,'pass',settled.found.detail);
 // A real carried question alone still owes its record.
 const alone=questions('Relates to #1\n',carry([[real,realResult]]));
 assert.equal(alone.result.passed,false);assert.match(alone.found.detail,new RegExp(`no record of ${rid}`));
 // A record of an id outside the evidence still fails.
 const stray=questions(`Relates to #1\n\n- asc-question r0-${'e'.repeat(64)}-Q1 未確認 探した場所: x\n`,carry([[zero,zeroResult]]),()=>{},{bind:false});
 assert.equal(stray.found.status,'fail');assert.match(stray.found.detail,/is not a question of these reviews/);
 // A review completed under #2378 whose note asks something is read as it was accepted then (host-session refuses such a
 // note before it saves a new review as completed), so evidence an earlier ASC completed is not refused after the update.
 const asks=reviewChain([{head:REVIEWED,result:'## ASC questions\nなし（別の呼出し元は届くか？）\n\nASC-REVIEW high=0 medium=0 low=0 question=0\n'}]);
 assert.equal(verifyEvidenceChain(asks).ok,true,verifyEvidenceChain(asks).reason);
});
// #2428 (CodeRabbit on #2431): a decision the decision owner recorded for a carried id before the update stays in force when
// it holds the merge (対象内 needs a re-check after it; 保留 keeps the question open and reported; a conflict stops). 対象外, or no decision,
// owes nothing. A decision without the matching source, or by someone who cannot decide, is not one.
test('#2428: an owner decision recorded for a settled carried id keeps holding the merge',()=>{
 const zeroResult='## ASC questions\n0 件。\n\n## ASC findings\nNone\n\nASC-REVIEW high=0 medium=0 low=0 question=0\n';
 const zero=sha256('zero count carried'),zid=`r0-${zero}-Q1`,source=`asc-question-source ${zid} ${zero}`;
 const carry=()=>{const [entry]=reviewChain([{head:REVIEWED,result:'ASC-REVIEW high=0 medium=0 low=0 question=0\n'}]);
  entry.status.review.carriedQuestions=[{source:zero,count:1,result:zeroResult,raisedAt:'2026-12-01T00:00:00Z'}];
  const bytes=JSON.stringify(entry.status);fs.writeFileSync(entry.file,bytes);return [{...entry,statusSha256:sha256(bytes)}];};
 const body=`Relates to #1\n\n- asc-question ${zid} 未確認 探した場所: src/a.mjs\n- ${source}\n`;
 const decided=(decision,{text=`asc-question-decision ${zid} ${decision}\n${source}`,who='OWNER'}={})=>questions(body,carry(),withComments(comment(1,text,who)),{bind:false});
 const inScope=decided('対象内');
 assert.equal(inScope.result.passed,false);assert.match(inScope.found.detail,new RegExp(`${zid} is 対象内, a Medium, and no re-check that was asked about it.*after the decision`));
 // 保留 merges with the decision kept open and reported, as for any question (it is not dropped as owing nothing).
 const deferred=decided('保留');
 assert.equal(deferred.found.status,'pass');assert.deepEqual(deferred.found.deferred,[zid]);assert.match(deferred.found.detail,/1 保留: the decision is still open/);
 const conflict=questions(body,carry(),withComments(comment(1,`asc-question-decision ${zid} 対象外\n${source}`),comment(2,`asc-question-decision ${zid} 対象内\n${source}`)),{bind:false});
 assert.equal(conflict.found.status,'fail');assert.match(conflict.found.detail,/Conflicting decisions/);
 for(const [name,got] of [['対象外',decided('対象外')],['no source',decided('対象内',{text:`asc-question-decision ${zid} 対象内`})],['not a decider',decided('対象内',{who:'NONE'})],['none',questions(body,carry(),()=>{},{bind:false})]]){
  assert.equal(got.found.status,'pass',`${name}: ${got.found.detail}`);
 }
});
test('questions: a clean verdict alone does not confirm a question that was never answered',()=>{
 const result=questions('asc-question r0-Q1 対象内',asking(1,0,{answers:false}));
 assert.equal(result.result.passed,false);
 assert.match(detail(result.result,'reviewEvidence'),/the reached question r0-Q1 needs exactly one visible answer line/);
});
// The four cases of Issue criterion 2 where merge-check must not pass.
test('--review-status fails an unfinished review, a review of another HEAD, missing evidence where required, and a commit after the last review',()=>{
 for(const unfinished of ['prepared','running','failed']){
  const result=withEvidence(evidenceWorld(),reviewChain([{head:REVIEWED,high:1},{status:unfinished}]));
  assert.equal(result.passed,false);assert.match(detail(result,'reviewEvidence'),/not completed/);assert.equal(status(result,'reviewedHead'),'fail');
 }
 // The last review covered REVIEWED, and the PR HEAD adds a non-merge commit after it: an unreviewed remediation.
 const after=evidenceWorld();after.commitInfo[HEAD]={parents:[{sha:REVIEWED}]};
 const late=withEvidence(after,reviewChain([{head:REVIEWED,high:1},{head:REVIEWED}]));
 assert.equal(late.passed,false);assert.equal(status(late,'reviewEvidence'),'pass');
 // #2411: after a re-check without High or Medium, the commits after it get a re-check of their diff alone.
 assert.match(detail(late,'reviewedHead'),/is not a merge; review the new commits; the last review is a re-check without High or Medium, so the commits after it get a re-check of their diff alone, not a new first review/);
 assert.doesNotMatch(detail(late,'reviewedHead'),/needs one re-check/);
 const questionAfter=evidenceWorld();questionAfter.commitInfo[HEAD]={parents:[{sha:REVIEWED}]};
 const reached=withEvidence(questionAfter,reviewChain([{head:REVIEWED,result:'M1\nASC-REVIEW high=0 medium=1 low=0 question=1\n'},{head:REVIEWED}]));
 assert.equal(reached.passed,false);assert.equal(status(reached,'reviewEvidence'),'pass');
 assert.match(detail(reached,'reviewedHead'),/--in-scope-question <id>/);assert.doesNotMatch(detail(reached,'reviewedHead'),/runs no further re-check/);
 const decidedLater=evidenceWorld();decidedLater.commitInfo[HEAD]={parents:[{sha:REVIEWED}]};
 const previouslyClean=withEvidence(decidedLater,reviewChain([{head:REVIEWED,result:'M1\nASC-REVIEW high=0 medium=1 low=0 question=1\n'},{head:REVIEWED,inScope:[[0,1,'r0-Q1']]}]));
 assert.equal(status(previouslyClean,'reviewEvidence'),'pass');assert.match(detail(previouslyClean,'reviewedHead'),/--in-scope-question <id>/);
 // #2310: the advice names the way a hand-resolved base merge is still checked; and a check of base merge resolutions
 // that left none is called that, not a re-check.
 assert.match(detail(late,'reviewedHead'),/then merge-check with every status\.json again \(record a Low in the PR instead of fixing it\)$/);
 const afterCheck=evidenceWorld();afterCheck.commitInfo[HEAD]={parents:[{sha:MERGE}]};
 afterCheck.commitInfo[MERGE]={parents:[{sha:REVIEWED},{sha:MAIN}]};afterCheck.compare[`${MAIN}...main`]='identical';
 afterCheck.compare[`${REVIEWED}...${MERGE}`]={status:'ahead',files:[],merge_base_commit:{sha:REVIEWED}};
 const closedCheck=withEvidence(afterCheck,reviewChain([{head:REVIEWED,low:1},{kind:'merge-resolution',round:0,follow:true,head:MERGE,mergeBase:REVIEWED,merges:[MERGE]}]));
 assert.equal(status(closedCheck,'reviewEvidence'),'pass',detail(closedCheck,'reviewEvidence'));
 assert.match(detail(closedCheck,'reviewedHead'),/is not a merge; review the new commits; the last review is a check of base merge resolutions without High or Medium, so the commits after it get a re-check of their diff alone/);
 // After a first review with Low only, one re-check can still run.
 const lowOnly=withEvidence(after,reviewChain([{head:REVIEWED,low:1}]));
 assert.match(detail(lowOnly,'reviewedHead'),/a commit after the last review needs one re-check with host-session --previous-review/);
 // A review of another HEAD that the PR HEAD does not contain.
 const other=evidenceWorld();other.compare[`main...${MAIN}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};other.commitInfo[HEAD]={parents:[{sha:MERGE}]};other.commitInfo[MERGE]={parents:[{sha:MB}]};
 const elsewhere=withEvidence(other,reviewChain([{head:MAIN,mergeBase:MB}]));
 assert.equal(elsewhere.passed,false);assert.equal(status(elsewhere,'reviewedHead'),'fail');
 // No evidence: --reviewed alone is legacy-unverified, an info item, unless the base requires the evidence.
 const legacy=run(world());assert.equal(legacy.passed,true);assert.equal(status(legacy,'reviewEvidence'),'info');assert.match(detail(legacy,'reviewEvidence'),/^legacy-unverified: .*--review-status/);
 const required=world();required.evidenceConfig={required:true};
 const blocked=run(required);assert.equal(blocked.passed,false);assert.equal(status(blocked,'reviewEvidence'),'fail');assert.match(detail(blocked,'reviewEvidence'),/^legacy-unverified: main requires review evidence/);
 const off=world();off.evidenceConfig={required:false};assert.equal(status(run(off),'reviewEvidence'),'info');
 for(const bad of ['{','[]','{"required":"yes"}']){const w=world();w.evidenceConfig=bad;assert.equal(status(run(w),'reviewEvidence'),'fail',bad);}
 const unreadable=world();unreadable.evidenceConfigError='HTTP 502';assert.equal(status(run(unreadable),'reviewEvidence'),'unreadable');assert.equal(run(unreadable).passed,false);
 // The failure still names the migration path (--review-status), not only the read error.
 assert.match(detail(run(unreadable),'reviewEvidence'),/legacy-unverified: .*cannot be read \(.*HTTP 502.*--review-status/s);
 // --light keeps its own gate and reads no review evidence setting.
 const light=world();light.evidenceConfig={required:true};
 assert.equal(mergeCheck({...base,reviewed:null,light:true},{runner:runner(light),sleep:()=>{}}).items.some(i=>i.name==='reviewEvidence'),false);
});
test('--review-status fails remaining High or Medium with the next step, a broken or partial chain and tampered evidence',()=>{
 const remainingChain=reviewChain([{head:REVIEWED,high:1},{medium:1}]),remaining=withEvidence(evidenceWorld(),remainingChain);
 assert.equal(remaining.passed,false);assert(detail(remaining,'reviewEvidence').includes(`medium=1; fix all findings together, then run one re-check: host-session ... --previous-review ${shellArg(path.dirname(remainingChain[1].file))}`));
 const second=withEvidence(evidenceWorld(),reviewChain([{head:REVIEWED,high:1},{head:REVIEWED,high:1},{high:1}]));
 // #2865: no round limit: after two re-checks the next step is still the fix and one more re-check.
 assert.match(detail(second,'reviewEvidence'),/fix all findings together, then run one re-check: host-session/);assert.doesNotMatch(detail(second,'reviewEvidence'),/re-checks are done|stop and report/);
 const chain=reviewChain([{head:REVIEWED,high:1},{low:1}]);
 assert.match(detail(withEvidence(evidenceWorld(),chain.slice(1)),'reviewEvidence'),/must start with the first full review/,'A re-check alone is not evidence');
 assert.match(detail(withEvidence(evidenceWorld(),[...chain].reverse()),'reviewEvidence'),/must start with the first full review/);
 const broken=reviewChain([{head:REVIEWED,high:1},{low:1,previous:[{outputDir:'/o',statusSha256:'0'.repeat(64),targetHead:REVIEWED}]}]);
 assert.match(detail(withEvidence(evidenceWorld(),broken),'reviewEvidence'),/does not name the review given before it/);
 const tampered=reviewChain([{head:REVIEWED,high:1},{low:0,tamper:true}]);
 assert.match(detail(withEvidence(evidenceWorld(),tampered),'reviewEvidence'),/does not match the hash/);
 const silent=reviewChain([{head:REVIEWED,high:1},{result:'all fixed, no verdict line\n'}]);
 assert.match(detail(withEvidence(evidenceWorld(),silent),'reviewEvidence'),/no verdict line/);
 const partial=reviewChain([{head:REVIEWED,high:1,mergeBase:'f'.repeat(40)},{low:0}]);
 assert.match(detail(withEvidence(evidenceWorld(),partial),'reviewEvidence'),/did not review the whole PR/,'A first review of the last commit only is not a full review');
 const dirty=reviewChain([{head:REVIEWED,high:1},{tracked:1}]);
 assert.match(detail(withEvidence(evidenceWorld(),dirty),'reviewEvidence'),/uncommitted changes to tracked files/);
 // Every review in the chain needs its verdict line and a clean tracked tree, not only the last one.
 const silentFirst=reviewChain([{head:REVIEWED,result:'findings without a verdict\n'},{low:0}]);
 assert(detail(withEvidence(evidenceWorld(),silentFirst),'reviewEvidence').includes(`${silentFirst[0].file}: no verdict line`));
 const dirtyFirst=reviewChain([{head:REVIEWED,high:1,tracked:1},{low:0}]);
 assert(detail(withEvidence(evidenceWorld(),dirtyFirst),'reviewEvidence').includes(`${dirtyFirst[0].file}: the review included uncommitted changes`));
 // A record without the working tree state (or with a malformed one) is not taken as clean.
 for(const worktree of [undefined,{},{tracked:'0'}]){
  const blank=reviewChain([{head:REVIEWED,high:1},{low:0}]);blank[1].status.review.worktree=worktree;
  assert(detail(withEvidence(evidenceWorld(),blank),'reviewEvidence').includes(`${blank[1].file}: the review record has no working tree state`),JSON.stringify(worktree));
 }
 // A hand-written chain: a re-check of a HEAD that does not descend from the review before it, a third re-check (taken:
 // #2865 removed the round limit), and a re-check whose diff does not start at the previous review's HEAD.
 const apart=evidenceWorld();apart.compare[`${REVIEWED}...${HEAD}`]={status:'diverged',files:[],merge_base_commit:{sha:MB}};
 assert.match(detail(withEvidence(apart,reviewChain([{head:REVIEWED,high:1},{low:0}])),'reviewEvidence'),/does not descend from the review before it/);
 const third=reviewChain([{head:REVIEWED,high:1},{head:REVIEWED,high:1},{head:REVIEWED,high:1},{low:0}]);
 {const r=withEvidence(evidenceWorld(),third);assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));}
 const skipped=reviewChain([{head:REVIEWED,high:1},{low:0,mergeBase:MB}]);
 assert.match(detail(withEvidence(evidenceWorld(),skipped),'reviewEvidence'),/does not start at the previous review's HEAD/);
 const legacyStatus=reviewChain([{head:REVIEWED}]);delete legacyStatus[0].status.review;
 assert.match(detail(withEvidence(evidenceWorld(),legacyStatus),'reviewEvidence'),/no review record/);
 assert.throws(()=>mergeCheck({...base,reviewStatus:chain},{runner:runner(world())}),/mutually exclusive/);
 assert.throws(()=>mergeCheck({...base,reviewed:null,reviewStatus:[]},{runner:runner(world())}),/at least one/);
});
// #2306: a check of base merge resolutions (kind merge-resolution) is the review of the hand-resolved merge commit. It may
// follow any review that left no High or Medium; merge-check reads from GitHub that only base merges lie between the two HEADs.
test('#2306: --review-status accepts a check of base merge resolutions after a clean review, and refuses one whose range, target or predecessor differs',()=>{
 // HEAD = merge(REVIEWED, MAIN), resolved by hand: both sides changed src/a.mjs, so it is not a clean merge.
 const resolved=(change=()=>{})=>{
  const w=evidenceWorld();
  w.commitInfo[HEAD]={parents:[{sha:REVIEWED},{sha:MAIN}],commit:{tree:{sha:'th'}}};
  Object.assign(w.compare,{[`${MAIN}...main`]:'identical',
   [`${MAIN}...${REVIEWED}`]:{status:'diverged',files:[{filename:'src/a.mjs',sha:'1',status:'modified'}]},
   [`${REVIEWED}...${MAIN}`]:{status:'diverged',files:[{filename:'src/a.mjs',sha:'3',status:'modified'}]},
   [`${MAIN}...${HEAD}`]:{status:'ahead',merge_base_commit:{sha:MAIN},files:[{filename:'src/a.mjs',sha:'5',status:'modified'}]}});
  change(w);return w;
 };
 const check={kind:'merge-resolution',round:0,follow:true,head:HEAD,mergeBase:REVIEWED,merges:[HEAD]};
 // Without the check the merge commit is unreviewed, and the failure names the command that checks it (also after a closed chain).
 for(const before of [[{head:REVIEWED,low:1}],[{head:REVIEWED,medium:1},{head:REVIEWED,low:1}]]){
  const unreviewed=withEvidence(resolved(),reviewChain(before));
  assert.equal(unreviewed.passed,false);
  assert.match(detail(unreviewed,'reviewedHead'),/is not a clean merge of main: both sides changed src\/a\.mjs; review it; when only merges of main follow the last review, host-session \.\.\. --previous-review <the last review output-dir> checks their resolutions alone/);
  assert.doesNotMatch(detail(unreviewed,'reviewedHead'),/runs no further re-check/);
 }
 // After a first review, after a closed re-check and after two re-checks.
 for(const before of [[{head:REVIEWED,low:1}],[{head:REVIEWED,medium:1},{head:REVIEWED,low:1}],[{head:REVIEWED,high:1},{head:REVIEWED,high:1},{head:REVIEWED}]]){
  const result=withEvidence(resolved(),reviewChain([...before,check]));
  assert.equal(result.passed,true,JSON.stringify(result.items.filter(i=>i.status==='fail')));
  assert.equal(result.items.find(i=>i.name==='reviewEvidence').reviewed,HEAD);
  assert.match(detail(result,'reviewEvidence'),/-> merge-resolution at a{12}; the last reports high=0 medium=0/);
  assert.equal(detail(result,'reviewedHead'),'the PR HEAD is the reviewed HEAD');
 }
 const evidence=(w,specs)=>detail(withEvidence(w,reviewChain(specs)),'reviewEvidence');
 const first={head:REVIEWED,low:1};
 // A commit that is not a merge lies in the range, the merged parent is not on the base, or the PR side is not the first parent.
 assert.match(evidence(resolved(w=>{w.commitInfo[HEAD]={parents:[{sha:REVIEWED}]};}),[first,check]),/is not a merge of main .*covers base merges only/);
 assert.match(evidence(resolved(w=>{w.compare[`${MAIN}...main`]='diverged';}),[first,check]),/merges .* which is not on main \(diverged\)/);
 assert.match(evidence(resolved(w=>{w.commitInfo[HEAD]={parents:[{sha:MAIN},{sha:REVIEWED}]};w.compare[`${REVIEWED}...main`]='diverged';}),[first,check]),/which is not on main/);
 // The merges the evidence records are not those between the two HEADs.
 assert.match(evidence(resolved(),[first,{...check,merges:[MERGE]}]),/records other merges than the ones between/);
 assert.match(evidence(resolved(),[first,{...check,merges:undefined}]),/records other merges than the ones between/);
 // Open findings before it, a diff that does not start at the reviewed HEAD, another predecessor, two runs, a round.
 assert.match(evidence(resolved(),[{head:REVIEWED,high:1},check]),/follows only a review without High or Medium/);
 assert.match(evidence(resolved(),[first,{...check,mergeBase:MB}]),/does not start at the previous review's HEAD/);
 assert.match(evidence(resolved(),[first,{...check,previous:[{outputDir:'/o',statusSha256:'0'.repeat(64),targetHead:REVIEWED}]}]),/does not name the review given before it/);
 assert.match(evidence(resolved(),[first,{...check,round:1}]),/expected re-check 1 after|is not round 0/);
 assert.match(evidence(resolved(),[check]),/must start with the first full review/);
 // Evidence of another merge commit: the PR HEAD is not the one it checked.
 const elsewhere=resolved(w=>{w.commitInfo[MERGE]={parents:[{sha:REVIEWED},{sha:MAIN}]};w.compare[`${REVIEWED}...${MERGE}`]={status:'ahead',files:[],merge_base_commit:{sha:REVIEWED}};});
 const wrong=withEvidence(elsewhere,reviewChain([first,{...check,head:MERGE,merges:[MERGE]}]));
 assert.equal(wrong.passed,false);assert.equal(status(wrong,'reviewedHead'),'fail');
 // A High or Medium from the check: not passed until fixed and re-checked; the re-check after it is round 1 of that check.
 const found=resolved(w=>{w.commitInfo[MERGE]={parents:[{sha:REVIEWED},{sha:MAIN}]};
  w.compare[`${REVIEWED}...${MERGE}`]={status:'ahead',files:[],merge_base_commit:{sha:REVIEWED}};w.compare[`${MERGE}...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MERGE}};});
 const open={...check,head:MERGE,merges:[MERGE],medium:1};
 assert.match(evidence(found,[first,open]),/merge-resolution round 0\) reports high=0 medium=1; fix all findings together, then run one re-check/);
 const fixed=withEvidence(found,reviewChain([first,open,{follow:true,round:1,head:HEAD,mergeBase:MERGE}]));
 assert.equal(status(fixed,'reviewEvidence'),'pass',detail(fixed,'reviewEvidence'));assert.equal(fixed.items.find(i=>i.name==='reviewEvidence').reviewed,HEAD);
 found.compare[`${MERGE}...${MERGE}`]={status:'identical',files:[],merge_base_commit:{sha:MERGE}};
 {const r=withEvidence(found,reviewChain([first,open,{follow:true,round:1,head:MERGE,mergeBase:MERGE,high:1},{follow:true,round:2,head:MERGE,mergeBase:MERGE,high:1},{follow:true,round:3,head:HEAD,mergeBase:MERGE}]));assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));} // #2865: re-check 3 is taken
 // A re-check after a check (or a re-check) that left no High or Medium is not one host-session runs.
 assert.match(evidence(found,[first,{...open,medium:0},{follow:true,round:1,head:HEAD,mergeBase:MERGE}]),/left no High or Medium, so no re-check of findings follows it/);
 assert.match(evidence(evidenceWorld(),[{head:REVIEWED,medium:1},{head:REVIEWED},{round:2}]),/left no High or Medium, so no re-check of findings follows it/);
});
// #2411: a commit after a review without High or Medium (a fix of a CI failure, an outside review) gets a re-check of
// its diff alone (kind delta, round 0), not a new first review. merge-check passes the chain up to the PR HEAD and
// stops where a link of it is missing or does not follow.
test('#2411: --review-status accepts a re-check of later commits after a clean review, and fails a broken chain',()=>{
 const later=()=>{const w=evidenceWorld();w.commitInfo[HEAD]={parents:[{sha:REVIEWED}]};return w;};
 const delta={kind:'delta',round:0,follow:true,head:HEAD,mergeBase:REVIEWED};
 // After a closed re-check, after two re-checks, and after a first review.
 for(const before of [[{head:REVIEWED,medium:1},{head:REVIEWED,low:1}],[{head:REVIEWED,high:1},{head:REVIEWED,high:1},{head:REVIEWED}],[{head:REVIEWED}]]){
  const result=withEvidence(later(),reviewChain([...before,delta]));
  assert.equal(result.passed,true,JSON.stringify(result.items.filter(i=>i.status==='fail')));
  assert.match(detail(result,'reviewEvidence'),/-> delta at a{12}; the last reports high=0 medium=0/);
  assert.equal(detail(result,'reviewedHead'),'the PR HEAD is the reviewed HEAD');
 }
 const evidence=specs=>detail(withEvidence(later(),reviewChain(specs)),'reviewEvidence');
 const closed=[{head:REVIEWED,medium:1},{head:REVIEWED}];
 // Without it the commit is unreviewed, and the advice is the re-check of its diff, not a new first review.
 const missing=withEvidence(later(),reviewChain(closed));
 assert.equal(missing.passed,false);
 assert.match(detail(missing,'reviewedHead'),/the commits after it get a re-check of their diff alone, not a new first review: host-session \.\.\. --previous-review <the last review output-dir>/);
 assert.doesNotMatch(detail(missing,'reviewedHead'),/new first review \(host-session --diff-base/);
 // A broken chain: open findings before it, a diff that does not start at the reviewed HEAD, another predecessor, a round.
 assert.match(evidence([{head:REVIEWED,high:1},delta]),/a re-check of later commits follows only a review without High or Medium/);
 assert.match(evidence([...closed,{...delta,mergeBase:MB}]),/does not start at the previous review's HEAD/);
 assert.match(evidence([...closed,{...delta,previous:[{outputDir:'/o',statusSha256:'0'.repeat(64),targetHead:REVIEWED}]}]),/does not name the review given before it/);
 assert.match(evidence([...closed,{...delta,round:1}]),/is not round 0/);
 assert.match(evidence([{...delta,follow:false}]),/must start with the first full review/);
 // A High or Medium it finds goes through the re-check of its fix (no round limit, #2865).
 const found=later();found.commitInfo[MERGE]={parents:[{sha:REVIEWED}]};
 found.compare[`${REVIEWED}...${MERGE}`]={status:'ahead',files:[],merge_base_commit:{sha:REVIEWED}};found.compare[`${MERGE}...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MERGE}};
 const open={...delta,head:MERGE,medium:1};
 assert.match(detail(withEvidence(found,reviewChain([...closed,open])),'reviewEvidence'),/delta round 0\) reports high=0 medium=1; fix all findings together, then run one re-check/);
 const fixed=withEvidence(found,reviewChain([...closed,open,{follow:true,round:1,head:HEAD,mergeBase:MERGE}]));
 assert.equal(fixed.passed,true,JSON.stringify(fixed.items.filter(i=>i.status==='fail')));
 found.compare[`${MERGE}...${MERGE}`]={status:'identical',files:[],merge_base_commit:{sha:MERGE}};
 {const r=withEvidence(found,reviewChain([...closed,open,{follow:true,round:1,head:MERGE,mergeBase:MERGE,high:1},{follow:true,round:2,head:MERGE,mergeBase:MERGE,high:1},{follow:true,round:3,head:HEAD,mergeBase:MERGE}]));assert.equal(r.passed,true,JSON.stringify(r.items.filter(i=>i.status==='fail')));} // #2865: re-check 3 is taken
 // After two re-checks that left a High, no re-check of later commits passes over it.
 assert.match(detail(withEvidence(found,reviewChain([...closed,open,{follow:true,round:1,head:MERGE,mergeBase:MERGE,high:1},{follow:true,round:2,head:MERGE,mergeBase:MERGE,high:1},{...delta}])),'reviewEvidence'),/a re-check of later commits follows only a review without High or Medium/);
});
// #2310: a check of base merge resolutions covers at most MAX_BASE_MERGES merges from the previous review's HEAD, the
// limit host-session refuses past (test_host_session "#2310"): the same bound on both sides.
test('#2310: --review-status accepts a check of base merge resolutions over MAX_BASE_MERGES merges and refuses one more',()=>{
 const range=n=>{
  const w=evidenceWorld(),shas=Array.from({length:n},(_,i)=>i?`${(i+1).toString(16).padStart(4,'0')}${'f'.repeat(36)}`:HEAD);
  for(const [i,sha] of shas.entries()){const side=`${(i+1).toString(16).padStart(4,'0')}${'9'.repeat(36)}`;w.commitInfo[sha]={parents:[{sha:shas[i+1]??REVIEWED},{sha:side}]};w.compare[`${side}...main`]='identical';}
  return withEvidence(w,reviewChain([{head:REVIEWED,low:1},{kind:'merge-resolution',round:0,follow:true,head:HEAD,mergeBase:REVIEWED,merges:shas}]));
 };
 const most=range(MAX_BASE_MERGES);
 assert.equal(status(most,'reviewEvidence'),'pass',detail(most,'reviewEvidence'));
 assert.match(detail(range(MAX_BASE_MERGES+1),'reviewEvidence'),new RegExp(`is not reached within ${MAX_BASE_MERGES} merges from`));
});
test('--review-status accepts a first review in parts only when the parts cover every changed path',()=>{
 const parts=reviewChain([{head:REVIEWED,paths:['a'],covered:['a'],high:1},{head:REVIEWED,round:0,kind:'initial',previous:[],mergeBase:MB,paths:['b'],covered:['b']},{low:0,round:1}]);
 // The re-check names both parts.
 parts[2].status.review.previous=parts.slice(0,2).map(e=>({outputDir:path.dirname(e.file),statusSha256:e.statusSha256,targetHead:REVIEWED}));
 assert.equal(withEvidence(evidenceWorld(),parts).passed,true,JSON.stringify(withEvidence(evidenceWorld(),parts).items));
 // Naming one part twice ([A, A]) does not stand for both parts ({A, B}): B's findings were not carried over.
 const twice=reviewChain([{head:REVIEWED,paths:['a'],covered:['a'],high:1},{head:REVIEWED,round:0,kind:'initial',previous:[],mergeBase:MB,paths:['b'],covered:['b']},{low:0,round:1}]);
 twice[2].status.review.previous=[twice[0],twice[0]].map(e=>({outputDir:path.dirname(e.file),statusSha256:e.statusSha256,targetHead:REVIEWED}));
 assert.match(detail(withEvidence(evidenceWorld(),twice),'reviewEvidence'),/does not name the review given before it/);
 const missing=reviewChain([{head:REVIEWED,paths:['a'],covered:['a'],low:0}]);
 assert.match(detail(withEvidence(evidenceWorld(),missing),'reviewEvidence'),/cover 1 of 2 changed paths/);
});
// CodeRabbit 4th on 4098d42f9 (merge-check:274): a record of earlier reviews that cannot be checked does not pass.
test('CodeRabbit 4th (merge-check:274): no worktree, not a Git worktree, no or differing targetDirectory, a record that says two things: reviewEvidence fails with the way on',t=>{
 const w=()=>{const x=evidenceWorld();x.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};return x;};
 assert.equal(withEvidence(w(),reviewChain([{low:1}])).passed,true,'the worktree is there: checked and passed');
 const plain=tempDir('asc-mc-plain-');t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 const gone=path.join(plain,'moved-away');
 const fails=(entries,pattern)=>{const r=withEvidence(w(),entries);assert.equal(r.passed,false,JSON.stringify(r.items));assert.equal(status(r,'reviewEvidence'),'fail');assert.match(detail(r,'reviewEvidence'),pattern);};
 fails(reviewChain([{low:1,target:gone}]),/is not there, so whether an earlier review there left High or Medium open cannot be checked\. Run merge-check before that worktree is removed or moved/);
 fails(reviewChain([{low:1,target:plain}]),/is not a Git worktree now/);
 const none=reviewChain([{low:1}]);delete none[0].status.targetDirectory;fails(none,/does not name one worktree/);
 const parts=reviewChain([{head:HEAD,paths:['a'],covered:['a'],low:0},{head:HEAD,round:0,kind:'initial',previous:[],mergeBase:MB,paths:['b'],covered:['b'],target:plain}]);
 fails(parts,/does not name one worktree/);
 // The record's own stop (openChain: two re-checks of one step) is given as it is, not as "cannot be read".
 const said=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:reviewChain([{low:1}])},{runner:runner(w()),sleep:()=>{},readOpen:()=>{throw Error('the review record of /w has 2 re-checks of the same step');}});
 assert.equal(said.passed,false);assert.match(detail(said,'reviewEvidence'),/^the review record of \/w has 2 re-checks of the same step$/);
});
test('#2340 H6: a detached association must consist entirely of valid named branches',t=>{
 const repo=tempDir('asc-detached-ownership-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-q','-b','feature');git('-c','user.name=t','-c','user.email=t@example.com','commit','--allow-empty','-qm','first');
 const head=git('rev-parse','HEAD');
 for(const targetHead of [[head],{toString:()=>head},42,null])assert.throws(()=>detachedReviewRelevant(repo,{targetHead,detachedBranches:['feature']},head,null,['feature']),error=>error.code==='ASC_CHAIN_BROKEN');
 const review={dir:'/old',targetHead:head,files:['/old/status.json'],statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0']};
 const commonDir=path.join(repo,'.git');
 assert.throws(()=>recordReview({commonDir,branch:'feature',review:{...review,targetHead:[head]}}),error=>error.code==='ASC_CHAIN_BROKEN');
 const ledger=recordReview({commonDir,branch:'feature',review});
 const validText=fs.readFileSync(ledger,'utf8');fs.writeFileSync(ledger,JSON.stringify({...JSON.parse(validText),targetHead:[head]}));
 assert.throws(()=>readLedger(repo,['feature']),error=>error.code==='ASC_CHAIN_BROKEN');fs.writeFileSync(ledger,validText);
 assert.equal(readLedger(repo,['feature']).length,1);
 const relevant=(detachedBranches,branches)=>detachedReviewRelevant(repo,{targetHead:head,detachedBranches},head,null,branches);
 for(const associations of [['feature',null],[null],['feature',7],['feature',''],['feature','bad name'],null,'feature']){
  for(const branches of [['feature'],[null]]){
   assert.throws(()=>relevant(associations,branches),error=>error.code==='ASC_CHAIN_BROKEN');
   assert.throws(()=>recordedReviewBranch({branch:null,detachedBranches:associations},branches),error=>error.code==='ASC_CHAIN_BROKEN');
  }
 }
 assert.equal(relevant(['feature'],['feature']),true);
 assert.equal(relevant(['feature'],['other']),false);
 assert.equal(relevant(['feature'],[null]),true);
 assert.equal(recordedReviewBranch({branch:null,detachedBranches:['feature']},[null]),false);
 git('switch','-qc','other');git('-c','user.name=t','-c','user.email=t@example.com','commit','--allow-empty','-qm','second');
 const otherHead=git('rev-parse','HEAD');git('checkout','-q','--detach');
 assert.equal(detachedReviewRelevant(repo,{targetHead:head,detachedBranches:['feature']},otherHead,null,[null]),false,'an unrelated branch does not acquire a detached ancestor review');
});

test('#2340 H12: resolution markers require every part to match ownership and scope, or a verified direct predecessor',t=>{
 const root=tempDir('asc-marker-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 assert.equal(spawnSync('git',['init','-q','-b','feature',repo]).status,0);
 assert.equal(spawnSync('git',['-C',repo,'remote','add','origin',`https://github.com/${REPO}.git`]).status,0);
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('config','user.email','t@example.com');git('config','user.name','t');
 const commit=name=>{git('commit','--allow-empty','-qm',name);return git('rev-parse','HEAD');};
 const MB=commit('base'),REVIEWED=commit('initial'),HEAD=commit('remediation');
 git('switch','-qc','other',MB);const diverged=commit('unrelated');git('switch','-q','feature');
 const linked=path.join(root,'linked');git('worktree','add','-q','--detach',linked,HEAD);
 const common=path.join(repo,'.git'),make=specs=>reviewChain(specs.map((spec,index)=>({head:HEAD,mergeBase:index?REVIEWED:MB,target:repo,gitCommonDir:common,...spec}))),owed='f'.repeat(64),source={branch:'feature',targetHead:REVIEWED,scopeBase:MB};
 let sequence=0;
 const save=entries=>{
  const hashes=new Map(),dirs=[];
  for(const [index,entry] of entries.entries()){
   const {status,result}=entry,dir=path.join(root,`proof-${sequence}-${index}`),stored=structuredClone(status);
   stored.review.previous=stored.review.previous.map(link=>{
    const prior=hashes.get(link.statusSha256);
    return prior?{...link,statusSha256:prior.hash,outputDir:link.outputDir===prior.original?prior.dir:link.outputDir}:link;
   });
   fs.mkdirSync(dir);const content=JSON.stringify(stored);fs.writeFileSync(path.join(dir,'status.json'),content);fs.writeFileSync(path.join(dir,'result.txt'),result);
   hashes.set(entry.statusSha256,{hash:sha256(content),original:path.dirname(entry.file),dir});dirs.push(dir);
  }
  return {proof:loadReviewStatus(dirs),hashes};
 };
 const resolved=(entries,old,hash=owed,metadata=old,receiptMode=null)=>{
  sequence++;const {proof,hashes}=save(entries);hash=hashes.get(hash)?.hash??hash;
  if(receiptMode){
   const result={mode:'before-merge',passed:true,repo:REPO,pr:7,head:HEAD,base:'main',baseSha:MB,items:[{name:'reviewEvidence',status:'pass',repo:REPO,prBranch:'feature',reviewed:HEAD,mergeBase:MB,statusSha256:proof.map(entry=>entry.statusSha256)}]};
   // #2437: the read of the PR the pass is bound to (src/merge-check.mjs).
   result.read={startedAt:new Date(Date.now()-2000).toISOString(),finishedAt:new Date(Date.now()-1000).toISOString(),content:{repo:REPO,pr:7,head:HEAD,base:'main',baseSha:MB}};
   const receipt=writeEvidence(result,{cwd:repo,reviewStatus:proof}).reviewSettlement;
   assert(receipt,'a verified review receipt must be persisted');metadata={...metadata,verifiedReceipt:receipt};
   if(receiptMode==='tampered')fs.appendFileSync(path.join(common,'asc-merge-check','review-settlements',`${receipt}.json`),'changed');
  }
  recordLegacyResolution(common,[hash],proof,'resolved',metadata);
  const result=ledgerResolved(repo,[hash],old);
  recordLegacyResolution(common,[hash],proof,undefined,metadata);
  assert.equal(legacyResolved(common,[hash],old,repo),result,'legacy and shared markers must use identical validation');
  fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});return result;
 };
 const parts=(branch='feature',base=MB)=>{
  const entries=make([{branch:'feature',paths:['a'],covered:['a']},{branch,round:0,kind:'initial',previous:[],mergeBase:base,paths:['b'],covered:['b']}]);
  for(const entry of entries)entry.status.review.carried={statusSha256:[owed],high:0,medium:1};
  return entries;
 };
 assert.equal(resolved(parts('other'),source),false);
 assert.equal(resolved(parts('feature','9'.repeat(40)),source),false);
 assert.equal(resolved(parts(),source),true);
 const unknown={branch:'feature',targetHead:REVIEWED};
 const forged=make([{branch:'feature',previous:[{outputDir:'/missing',statusSha256:owed,targetHead:REVIEWED}]}]);
 assert.equal(resolved(forged,unknown),false,'initial previous is never a verified direct predecessor');
 assert.equal(resolved(forged,source),false,'known scope does not legitimize an initial previous link');
 assert.equal(resolved(forged,unknown,owed,{...unknown,verifiedBase:MB}),false,'a verified scope does not legitimize fabricated predecessor links');
 const recheck=make([{branch:'feature',head:REVIEWED,medium:1},{branch:'feature'}]);
 recheck[1].status.review.carried={statusSha256:[owed],high:0,medium:1};
 assert.equal(resolved(recheck,unknown),false,'unknown scope cannot be removed through carry on a re-check');
 assert.equal(resolved(recheck,source),true,'same known scope allows a carried finding on a valid re-check');
 assert.equal(resolved(recheck,unknown,recheck[0].statusSha256),true,'an actual direct predecessor does not require stored scope');
 const absentLink=make([{branch:'feature',head:REVIEWED,medium:1},{branch:'feature'}]);
 absentLink[1].status.review.previous[0].outputDir=path.join(root,'gone');
 assert.equal(resolved(absentLink,unknown,absentLink[0].statusSha256),false,'a matching hash and HEAD cannot authenticate a missing output location');
 for(const [before,after] of [[HEAD,REVIEWED],[REVIEWED,diverged],[REVIEWED,'9'.repeat(40)]]){
  const invalid=make([{branch:'feature',head:before,medium:1},{branch:'feature',head:after,mergeBase:before}]);
  assert.equal(resolved(invalid,{...source,targetHead:before},invalid[0].statusSha256),false,'reversed, diverged or missing Git commit cannot settle the predecessor');
 }
 // Native filesystem traversal must agree for direct proof, chain validation and both marker readers.
 sequence++;let real=save(make([{branch:'feature',head:REVIEWED,medium:1},{branch:'feature'}])).proof;
 const prior=real[0],successor=real[1],dir=path.dirname(prior.file);fs.mkdirSync(path.join(dir,'existing'));
 for(const [suffix,accepted] of [['existing',true],['missing',false]]){
  const status=structuredClone(successor.status),previous=status.review.previous[0];previous.outputDir=dir+'/'+suffix+'/..';fs.writeFileSync(successor.file,JSON.stringify(status));
  real=loadReviewStatus([prior.file,successor.file]);
  assert.equal(verifyEvidenceChain(real).ok,accepted);assert.equal(Boolean(reviewRetirementChain(common,real,repo)),accepted);
  if(accepted)assert.equal(linkedReviewGroup([previous])[0].statusSha256,prior.statusSha256);else assert.throws(()=>linkedReviewGroup([previous]));
  recordLegacyResolution(common,[prior.statusSha256],real,'resolved',source);recordLegacyResolution(common,[prior.statusSha256],real,undefined,source);
  assert.equal(ledgerResolved(repo,[prior.statusSha256],source),accepted);assert.equal(legacyResolved(common,[prior.statusSha256],source,repo),accepted);
  fs.rmSync(path.join(common,'asc-review-open'),{recursive:true,force:true});
 }
 const same=make([{branch:'feature',head:REVIEWED,medium:1},{branch:'feature',head:REVIEWED,mergeBase:REVIEWED}]);
 assert.equal(resolved(same,unknown,same[0].statusSha256),true,'same actual HEAD remains valid');
 const linkedGit=spawnSync('git',['-C',linked,'rev-parse','--absolute-git-dir'],{encoding:'utf8'}).stdout.trim();
 const linkedChain=make([{branch:'feature',head:REVIEWED,medium:1},{branch:'feature',target:linked,gitDir:linkedGit}]);
 assert.equal(resolved(linkedChain,unknown,linkedChain[0].statusSha256),true,'descendant reviewed in another linked worktree remains valid');
 assert.equal(resolved(parts(),unknown),false,'unknown scope needs a verified full replacement');
 assert.equal(resolved(parts(),unknown,owed,{...unknown,verifiedBase:MB}),false,'a marker cannot verify its own unknown scope');
 assert.equal(resolved(parts(),unknown,owed,unknown,'verified'),true);
 assert.equal(resolved(parts(),unknown,owed,unknown,'tampered'),false);
 const dirty=parts();dirty[1].status.review.worktree.untracked=1;assert.equal(resolved(dirty,source),false);
 const foreign=parts();for(const entry of foreign){entry.status.targetDirectory=TARGET;delete entry.status.gitCommonDir;}
 assert.equal(resolved(foreign,source),false,'same branch in a different repository cannot settle the record');
});

test('#2340 H6: merge-check checks later worktree and repository identity, allowing linked worktrees and actual renames',t=>{
 const root=tempDir('asc-chain-owner-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),linked=path.join(root,'linked'),foreign=path.join(root,'foreign');fs.mkdirSync(repo);fs.mkdirSync(foreign);
 const git=(cwd,...args)=>{const result=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git(repo,'init','-q','-b','feature');git(repo,'-c','user.name=t','-c','user.email=t@example.com','commit','--allow-empty','-qm','first');git(repo,'remote','add','origin',`https://github.com/${REPO}.git`);
 git(repo,'worktree','add','-q','--detach',linked,'HEAD');git(repo,'checkout','-q','--detach');git(linked,'switch','-q','feature');
 const common=path.join(repo,'.git'),linkedGit=git(linked,'rev-parse','--absolute-git-dir');
 const chain=(branch='feature',more={})=>reviewChain([{head:REVIEWED,medium:1,target:repo,gitDir:common,gitCommonDir:common,branch:'feature'},{branch,target:linked,gitDir:linkedGit,gitCommonDir:common,...more}]);
 const w=evidenceWorld();w.pr.headRefName='feature';
 const linkedResult=withEvidence(w,chain());assert.equal(linkedResult.passed,true,detail(linkedResult,'reviewEvidence'));
 fs.mkdirSync(path.join(repo,'existing'));
 const recorded=targetDirectory=>[{status:{targetDirectory,gitCommonDir:common}}];
 assert.equal(sameReviewRepository(common,recorded(repo+'/existing/..')),true);
 assert.equal(sameReviewRepository(common,recorded(repo+'/absent/..')),false);
 assert.equal(sameReviewRepository(common,recorded(root+'/removed-worktree')),true,'a genuinely removed worktree can retain its recorded repository');
 assert.equal(sameReviewRepository(common,[{status:{targetDirectory:root+'/removed-worktree',gitCommonDir:common,gitDir:common+'/worktrees/removed'}}]),true);
 assert.equal(sameReviewRepository(common,[{status:{targetDirectory:root+'/removed-worktree',gitCommonDir:common,gitDir:repo+'/absent/../.git'}}]),false,'absent worktree does not excuse an untraversable recorded Git directory');
 assert.equal(sameReviewRepository(common,[{status:{targetDirectory:repo,gitCommonDir:repo+'/absent/../.git'}}]),false);
 assert.equal(withEvidence(w,chain('feature',{gitCommonDir:repo+'/existing/../.git'})).passed,true,'an actual alias names the same repository');
 for(const fields of [{gitCommonDir:repo+'/absent/../.git'},{gitDir:linkedGit+'/absent/..'},{target:linked+'/absent/..'}])assert.equal(withEvidence(w,chain('feature',fields)).passed,false,'an untraversable alias does not establish a review location');
 assert.match(detail(withEvidence(w,chain('other')),'reviewEvidence'),/different branches/);
 git(linked,'branch','-m','renamed');const renamed=evidenceWorld();renamed.pr.headRefName='renamed';
 const renamedResult=withEvidence(renamed,chain('renamed'));assert.equal(renamedResult.passed,true,detail(renamedResult,'reviewEvidence'));
 git(foreign,'init','-q','-b','renamed');git(foreign,'remote','add','origin',`https://github.com/${REPO}.git`);
 const mismatched=withEvidence(renamed,chain('renamed',{target:foreign,gitDir:path.join(foreign,'.git')}));assert.equal(mismatched.passed,false);assert.match(detail(mismatched,'reviewEvidence'),/different branches|recorded Git repository|different repositories/);
});

test('#2340 H6: merge-check rejects manual parts covering a different path set with the same count',()=>{
 const w=evidenceWorld();w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};
 const parts=(second)=>reviewChain([{head:HEAD,paths:['a'],covered:['a'],changedHash:sha256('a\0b')},{head:HEAD,round:0,kind:'initial',previous:[],mergeBase:MB,paths:[second],covered:[second],changedHash:sha256('a\0b')}]);
 assert.equal(withEvidence(w,parts('b')).passed,true);
 const wrong=withEvidence(w,parts('c'));assert.equal(wrong.passed,false);assert.match(detail(wrong,'reviewEvidence'),/path-set hash/);
 for(const second of ['b','c']){
  const missing=parts(second);for(const entry of missing)delete entry.status.diff.changedPathsSha256;
  const denied=withEvidence(w,missing);assert.equal(denied.passed,false);assert.match(detail(denied,'reviewEvidence'),/no recorded changed path-set hash/);
 }
 const full=reviewChain([{head:HEAD}]);for(const key of ['changedPaths','changedPathsSha256','coveredPathList'])delete full[0].status.diff[key];
 assert.equal(withEvidence(w,full).passed,true,'unpartitioned legacy evidence has no partial path claim to establish');
 Object.assign(full[0].status,{reviewLedger:true,branch:'feature',gitDir:path.join(TARGET,'.git'),gitCommonDir:path.join(TARGET,'.git')});const modern=withEvidence(w,full);assert.equal(modern.passed,false);assert.match(detail(modern,'reviewEvidence'),/path hash or count differs/);
 for(const field of ['targetDirectory','gitDir','gitCommonDir']){
  const complete=reviewChain([{branch:'feature',gitDir:path.join(TARGET,'.git'),gitCommonDir:path.join(TARGET,'.git')}]);complete[0].status.reviewLedger=true;delete complete[0].status[field];
  const denied=withEvidence(w,complete);assert.equal(denied.passed,false);assert.match(detail(denied,'reviewEvidence'),new RegExp(`${field} is missing or invalid`));
 }
});

test('#2340 H13: merge-check accepts a carried review only within the verified initial scope',()=>{
 const owed='f'.repeat(64),entry={dir:'/old',statusSha256:[owed],high:0,medium:1,scopeBase:MB};
 const carried=(scope=MB)=>{
  const entries=reviewChain([{branch:'feature',mergeBase:scope}]);entries[0].status.review.carried={statusSha256:[owed],high:0,medium:1};return entries;
 };
 const checked=(entries,open)=>{const w=evidenceWorld();w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};return mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:entries},{runner:runner(w),sleep:()=>{},readOpen:()=>({...open,entries:[open]})});};
 assert.equal(checked(carried(),entry).passed,true);
 const mismatch=checked(carried(),{...entry,scopeBase:'9'.repeat(40)});assert.equal(mismatch.passed,false);assert.match(detail(mismatch,'reviewEvidence'),/recorded merge base/);
 assert.equal(checked(carried(),{...entry,scopeBase:undefined}).passed,true,'merge-check independently verifies the missing scope');
 const parts=reviewChain([{branch:'feature',head:HEAD,paths:['a'],covered:['a']},{branch:'feature',round:0,kind:'initial',previous:[],head:HEAD,mergeBase:MB,paths:['b'],covered:['b']}]);
 parts[0].status.review.carried={statusSha256:[owed],high:0,medium:1};
 assert.equal(checked(parts,entry).passed,false,'every part must carry the prior finding');
 parts[1].status.review.carried={statusSha256:[owed],high:0,medium:1};assert.equal(checked(parts,entry).passed,true);
 const recheck=reviewChain([{branch:'feature',head:REVIEWED,medium:1},{branch:'feature'}]);recheck[1].status.review.carried={statusSha256:[owed],high:0,medium:1};
 assert.equal(checked(recheck,entry).passed,true);assert.equal(checked(recheck,{...entry,scopeBase:undefined}).passed,false,'unknown scope must be verified on a full initial review');
});

test('merge-check retains the snapshots from open-finding checks until its final judgement',t=>{
 const root=tempDir('asc-merge-snapshot-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const index=path.join(root,'split.json'),bytes=JSON.stringify({schema:'asc-host-session-split/v1',targetHead:HEAD});
 const execute=change=>{
  fs.writeFileSync(index,bytes);const w=evidenceWorld(),run=runner(w),entries=reviewChain([{head:REVIEWED,medium:1},{}]);let checked=false,changed=false;
  const result=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:entries},{sleep:()=>{},runner:args=>{
   if(checked&&change&&!changed){fs.unlinkSync(index);changed=true;}return run(args);
  },readOpen:(_targets,_statuses,_notes,{snapshots})=>{readReviewSplitSnapshot(root,snapshots);checked=true;return null;}});
  assert(checked);if(change)assert(changed);return result;
 };
 assert.equal(execute(false).passed,true);
 const denied=execute(true);assert.equal(denied.passed,false);assert.match(detail(denied,'reviewEvidence'),/index changed during validation/);
});

test('single review evidence retains the exact status and result used by the decision',()=>{
 const [entry]=reviewChain([{}]),dir=path.dirname(entry.file),resultFile=path.join(dir,'result.txt');
 const snapshots=new Map();assert.equal(loadReviewStatus([dir],{snapshots})[0].error,undefined);
 assert.doesNotThrow(()=>verifyRetainedSplitSnapshots(snapshots));
 fs.appendFileSync(entry.file,' ');assert.throws(()=>verifyRetainedSplitSnapshots(snapshots),/changed during validation/);
 fs.writeFileSync(entry.file,JSON.stringify(entry.status));assert.doesNotThrow(()=>verifyRetainedSplitSnapshots(snapshots));
 fs.unlinkSync(resultFile);assert.throws(()=>verifyRetainedSplitSnapshots(snapshots),/changed during validation/);
});

test('#2324: merge-check reads every outstanding record across worktrees and external review outputs',t=>{
 const root=tempDir('asc-open-records-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),next=path.join(root,'next');fs.mkdirSync(repo);
 const git=(cwd,...args)=>{const p=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git(repo,'init','-q','-b','feature');git(repo,'config','user.name','test');git(repo,'config','user.email','test@example.invalid');git(repo,'remote','add','origin',`https://github.com/${REPO}.git`);
 git(repo,'commit','--allow-empty','-qm','base');const baseSha=git(repo,'rev-parse','HEAD');
 git(repo,'commit','--allow-empty','-qm','old');const oldHead=git(repo,'rev-parse','HEAD');
 git(repo,'commit','--allow-empty','-qm','new');const head=git(repo,'rev-parse','HEAD'),common=path.join(repo,'.git');
 const spec={head:oldHead,mergeBase:baseSha,branch:'feature',target:repo,gitDir:common,gitCommonDir:common,medium:1};
 const first=reviewChain([spec]),second=reviewChain([{...spec,result:'external\nASC-REVIEW high=0 medium=1 low=0\n'}]);
 const split=reviewChain([{...spec,paths:['a'],covered:['a'],changedHash:sha256('a\0b')},{...spec,kind:'initial',round:0,previous:[],paths:['b'],covered:['b'],changedHash:sha256('a\0b')}]);
 const record=(entries,branch='feature')=>{
  const source={dir:path.dirname(entries[0].file),files:entries.map(entry=>entry.file),statusSha256:entries.map(entry=>entry.statusSha256),high:0,medium:entries.length,results:entries.map(entry=>entry.result),scopeBase:baseSha,targetHead:oldHead,branch,committedOnly:true};
  recordReview({commonDir:common,branch,review:source});return source;
 };
 const owed=[record(first),record(second),record(split)];
 fs.rmSync(path.dirname(second[0].file),{recursive:true});
 git(repo,'checkout','-q','--detach');git(repo,'worktree','add','-q',next,'feature');
 const gitDir=git(next,'rev-parse','--absolute-git-dir');
 const w=evidenceWorld();w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:baseSha}};
 const checked=(hashes,afterRead)=>{
  const proof=reviewChain([{head,mergeBase:baseSha,branch:'feature',target:next,gitDir,gitCommonDir:common}]);
  if(hashes.length)proof[0].status.review.carried={statusSha256:hashes,high:0,medium:hashes.length};
  const result=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:proof},{runner:runner(w),sleep:()=>{},...(afterRead?{readOpen:(...args)=>{const open=openRecord(...args);afterRead();return open;}}:{})});
  return result;
 };
 const hashes=owed.flatMap(source=>source.statusSha256);
 for(const missing of hashes){
  const denied=checked(hashes.filter(hash=>hash!==missing));assert.equal(denied.passed,false,detail(denied,'reviewEvidence'));assert.match(detail(denied,'reviewEvidence'),/neither continues that chain nor took those findings over/);
 }
 const passed=checked(hashes);assert.equal(passed.passed,true,detail(passed,'reviewEvidence'));
 const late=reviewChain([{...spec,result:'late record\nASC-REVIEW high=0 medium=1 low=0\n'}]);
 const changed=checked(hashes,()=>record(late));assert.equal(changed.passed,false);assert.match(detail(changed,'reviewEvidence'),/inventory changed during validation/);
 assert.equal(checked([...hashes,late[0].statusSha256]).passed,true);
});

test('#2340: merge-check permits only a fully carried committed scope contained in the initial review',t=>{
 const repo=tempDir('asc-mc-contained-scope-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','t');git('config','user.email','t@example.com');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=name=>{git('commit','--allow-empty','-qm',name);return git('rev-parse','HEAD');};
 const base=commit('base'),scope=commit('old scope'),oldHead=commit('old review'),head=commit('new review'),later=commit('later');
 git('switch','-qc','other',scope);const diverged=commit('diverged');git('switch','-q','feature');
 const common=path.join(repo,'.git'),oldDir=path.join(repo,'old-review');fs.mkdirSync(oldDir);
 const [original]=reviewChain([{head:oldHead,mergeBase:scope,branch:'feature',target:repo,gitCommonDir:common,medium:1}]);
 const oldStatus=path.join(oldDir,'status.json');fs.writeFileSync(oldStatus,JSON.stringify(original.status));fs.writeFileSync(path.join(oldDir,'result.txt'),original.result);
 const owed=sha256(fs.readFileSync(oldStatus)),old={dir:oldDir,files:[oldStatus],statusSha256:[owed],high:0,medium:1,branch:'feature',scopeBase:scope,targetHead:oldHead,committedOnly:true};
 const checked=(open,{start=base,all=true,recheckOnly=false,withRecheck=false,dirtySuccessor=false}={})=>{
  const specs=(recheckOnly||withRecheck)?[{head:oldHead,medium:1},{head,mergeBase:oldHead}]:[{head,paths:['a'],covered:['a']},{head,kind:'initial',round:0,previous:[],paths:['b'],covered:['b']}];
  const entries=reviewChain(specs.map(spec=>({branch:'feature',target:repo,gitCommonDir:common,mergeBase:start,untracked:dirtySuccessor?1:0,...spec})));
  if(recheckOnly)entries[1].status.review.carried={statusSha256:[owed],high:0,medium:1};
  else for(const entry of withRecheck?entries.slice(0,1):all?entries:entries.slice(0,1))entry.status.review.carried={statusSha256:[owed],high:0,medium:1};
  const w=world();w.pr.headRefOid=head;w.pr.baseRefOid=start;w.commits=[{sha:head,commit:{message:'feat: x'}}];w.compare[`main...${recheckOnly||withRecheck?oldHead:head}`]={status:'ahead',files:[],merge_base_commit:{sha:start}};w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:start}};w.compare[`${oldHead}...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:oldHead}};
  const result=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:entries},{runner:runner(w),sleep:()=>{},readOpen:()=>({...open,entries:[open]})});
  return result.items.find(item=>item.name==='reviewEvidence');
 };
 const widened=checked(old);assert.equal(widened.status,'pass',widened.detail);
 const rechecked=checked(old,{withRecheck:true});assert.equal(rechecked.status,'pass',rechecked.detail);
 const retained=fs.readFileSync(oldStatus);fs.writeFileSync(oldStatus,JSON.stringify({...original.status,branch:'other'}));const altered=checked(old);assert.equal(altered.status,'fail');fs.writeFileSync(oldStatus,retained);
 // #2502: GitHub's merge base is the earlier reviewed HEAD, so the base took that HEAD in: the whole earlier scope is the
 // base's, and the carried first review from that merge base resolves it (it was refused before #2502).
 const inBase=checked(old,{start:oldHead});assert.equal(inBase.status,'pass',inBase.detail);
 for(const [open,options] of [[{...old,committedOnly:false},{}],[{...old,targetHead:diverged},{}],[{...old,targetHead:later},{}],[old,{all:false}],[old,{recheckOnly:true}],[old,{dirtySuccessor:true}]]){
  const refused=checked(open,options);assert.equal(refused.status,'fail',refused.detail);assert.match(refused.detail,/recorded merge base/);
 }
});

// #2432: a new first review the decision owner allowed, after the PR branch took a base merge in, starts at the PR's
// actual merge base. merge-check attests that base from GitHub, so it may step over the base's own progress since the
// earlier chain's scope base, but not over a base that took the branch's work in.
test('#2432: merge-check accepts a carried earlier chain across a base advance, and refuses branch work in the base',t=>{
 const repo=tempDir('asc-mc-base-advance-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','t');git('config','user.email','t@example.com');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const change=(file,...parents)=>{fs.writeFileSync(path.join(repo,file),file);git('add',file);const tree=git('write-tree');return git('commit-tree',tree,...parents.flatMap(parent=>['-p',parent]),'-m',file);};
 const scope=change('scope.txt');git('reset','-q','--hard',scope);
 const work=change('work.txt',scope),oldHead=change('old.txt',work);
 git('reset','-q','--hard',scope);const side=change('side.txt',scope),advanced=git('commit-tree',git('rev-parse',`${side}^{tree}`),'-p',scope,'-p',side,'-m','base merge');
 const leaked=git('commit-tree',git('rev-parse',`${side}^{tree}`),'-p',advanced,'-p',work,'-m','base took branch work');
 git('reset','-q','--hard',oldHead);fs.writeFileSync(path.join(repo,'side.txt'),'side.txt');git('add','side.txt');const merged=git('write-tree');
 const head=git('commit-tree',merged,'-p',oldHead,'-p',advanced,'-m','merge base'),leakedHead=git('commit-tree',merged,'-p',oldHead,'-p',leaked,'-m','merge base');
 const common=path.join(repo,'.git'),oldDir=path.join(repo,'old-review');fs.mkdirSync(oldDir);git('reset','-q','--hard',head);
 const [original]=reviewChain([{head:oldHead,mergeBase:scope,branch:'feature',target:repo,gitCommonDir:common,medium:1}]);
 const oldStatus=path.join(oldDir,'status.json');fs.writeFileSync(oldStatus,JSON.stringify(original.status));fs.writeFileSync(path.join(oldDir,'result.txt'),original.result);
 const owed=sha256(fs.readFileSync(oldStatus)),old={dir:oldDir,files:[oldStatus],statusSha256:[owed],high:0,medium:1,branch:'feature',scopeBase:scope,targetHead:oldHead,committedOnly:true};
 const checked=(start,reviewed)=>{
  const entries=reviewChain([{head:reviewed,branch:'feature',target:repo,gitCommonDir:common,mergeBase:start,paths:['old.txt','work.txt'],covered:['old.txt','work.txt']}]);
  entries[0].status.review.carried={statusSha256:[owed],high:0,medium:1};
  const w=world();w.pr.headRefOid=reviewed;w.pr.baseRefOid=start;w.commits=[{sha:reviewed,commit:{message:'feat: x'}}];w.compare[`main...${reviewed}`]={status:'ahead',files:[],merge_base_commit:{sha:start}};
  const result=mergeCheck({repo:REPO,pr:7,head:reviewed,base:'main',reviewStatus:entries},{runner:runner(w),sleep:()=>{},readOpen:()=>({...old,entries:[old]})});
  return result.items.find(item=>item.name==='reviewEvidence');
 };
 const advance=checked(advanced,head);assert.equal(advance.status,'pass',advance.detail);
 const leak=checked(leaked,leakedHead);assert.equal(leak.status,'fail',leak.detail);assert.match(leak.detail,/recorded merge base/);
});

// A PR branch merged another PR's branch tip as a side parent, and the base later merged a descendant of it, so the
// earlier reviewed HEAD and the PR's merge base share two merge bases. The carried new first review from that merge base
// passes; the same graph with the branch's own commit in the base is refused.
// #2754: the shape of PR #2745 (earlier chain 008: scope base 34edf65fa, reviewed HEAD ad9f1cd48; new first review 009
// from 7d95b3cce; merge bases 34edf65fa and 1fd58901b). Checked read-only on that PR's records with the fixed code:
// 008's scope is contained and carriedProblem finds nothing (it reported "left High 1 and Medium 0 open" before). The
// record of that check is in PR #2755's body.
test('merge-check accepts a carried earlier chain when another branch the PR took in also reached the base (two merge bases)',t=>{
 const repo=tempDir('asc-mc-two-merge-bases-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','t');git('config','user.email','t@example.com');git('remote','add','origin',`https://github.com/${REPO}.git`);
 let n=0;const change=(...parents)=>{const file=`f${++n}.txt`;fs.writeFileSync(path.join(repo,file),file);git('add',file);const tree=git('write-tree');return git('commit-tree',tree,...parents.flatMap(parent=>['-p',parent]),'-m',file);};
 const root=change();git('reset','-q','--hard',root);
 const other=change(root),otherLater=change(other);git('reset','-q','--hard',root);
 const scope=change(root),work=change(scope),own=change(work),oldHead=change(own,other);
 const advanced=change(scope),start=change(advanced,otherLater),leaked=change(change(advanced,own),otherLater);
 const head=change(oldHead,start),leakedHead=change(oldHead,leaked);
 assert.equal(git('merge-base','--all',oldHead,start).split('\n').length,2,'two merge bases');
 const common=path.join(repo,'.git'),oldDir=path.join(repo,'old-review');fs.mkdirSync(oldDir);git('reset','-q','--hard',head);
 const [original]=reviewChain([{head:oldHead,mergeBase:scope,branch:'feature',target:repo,gitCommonDir:common,high:1}]);
 const oldStatus=path.join(oldDir,'status.json');fs.writeFileSync(oldStatus,JSON.stringify(original.status));fs.writeFileSync(path.join(oldDir,'result.txt'),original.result);
 const owed=sha256(fs.readFileSync(oldStatus)),old={dir:oldDir,files:[oldStatus],statusSha256:[owed],high:1,medium:0,branch:'feature',scopeBase:scope,targetHead:oldHead,committedOnly:true};
 const checked=(base,reviewed)=>{
  const changed=git('diff','--name-only',base,reviewed).split('\n').filter(Boolean);
  const entries=reviewChain([{head:reviewed,branch:'feature',target:repo,gitCommonDir:common,mergeBase:base,paths:changed,covered:changed,changedPaths:changed.length}]);
  entries[0].status.review.carried={statusSha256:[owed],high:1,medium:0};
  const w=world();w.pr.headRefOid=reviewed;w.pr.baseRefOid=base;w.commits=[{sha:reviewed,commit:{message:'feat: x'}}];w.compare[`main...${reviewed}`]={status:'ahead',files:[],merge_base_commit:{sha:base}};
  const result=mergeCheck({repo:REPO,pr:7,head:reviewed,base:'main',reviewStatus:entries},{runner:runner(w),sleep:()=>{},readOpen:()=>({...old,entries:[old]})});
  return result.items.find(item=>item.name==='reviewEvidence');
 };
 const passed=checked(start,head);assert.equal(passed.status,'pass',passed.detail);
 const leak=checked(leaked,leakedHead);assert.equal(leak.status,'fail',leak.detail);assert.match(leak.detail,/left High 1 and Medium 0 open/);
});

// #2432 review M1: the receipt of that pass attests the merge base, so settlement retires the earlier open record, and a
// later read keeps it retired only while the receipt is there.
test('#2432: settlement after a base-advance pass retires the earlier record only with the merge-check receipt',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');
 const repo=tempDir('asc-mc-base-advance-settle-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','t');git('config','user.email','t@example.com');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const change=(file,...parents)=>{fs.writeFileSync(path.join(repo,file),file);git('add',file);return git('commit-tree',git('write-tree'),...parents.flatMap(parent=>['-p',parent]),'-m',file);};
 const scope=change('scope.txt');git('reset','-q','--hard',scope);const oldHead=change('work.txt',scope);
 git('reset','-q','--hard',scope);const side=change('side.txt',scope),advanced=git('commit-tree',git('rev-parse',`${side}^{tree}`),'-p',scope,'-p',side,'-m','base merge');
 git('reset','-q','--hard',oldHead);fs.writeFileSync(path.join(repo,'side.txt'),'side.txt');git('add','side.txt');
 const head=git('commit-tree',git('write-tree'),'-p',oldHead,'-p',advanced,'-m','merge base');git('reset','-q','--hard',head);
 const common=path.join(repo,'.git'),[original]=reviewChain([{head:oldHead,mergeBase:scope,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,medium:1,changedPaths:1,covered:['work.txt']}]);
 const old={dir:path.dirname(original.file),files:[original.file],statusSha256:[original.statusSha256],high:0,medium:1,results:[original.result],branch:'feature',scopeBase:scope,targetHead:oldHead,committedOnly:true};
 recordReview({commonDir:common,branch:'feature',review:old});
 const current=reviewChain([{head,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,mergeBase:advanced,changedPaths:1,covered:['work.txt']}]);
 current[0].status.review.carried={statusSha256:old.statusSha256,high:0,medium:1};const bytes=JSON.stringify(current[0].status);fs.writeFileSync(current[0].file,bytes);current[0].statusSha256=sha256(bytes);
 const w=evidenceWorld();Object.assign(w.pr,{headRefOid:head,headRefName:'feature',baseRefOid:advanced});w.commits=[{sha:head,commit:{message:'feat: x'}}];w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:advanced}};
 const result=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:current},{runner:runner(w),sleep:()=>{}});
 assert.equal(status(result,'reviewEvidence'),'pass',detail(result,'reviewEvidence'));
 assert.equal(readLedger(repo,['feature']).length,1,'checking alone never settles the earlier record');
 result.mergeEvidence=writeEvidence(result,{cwd:repo,reviewStatus:current});assert.equal(typeof result.mergeEvidence.reviewSettlement,'string');
 settleVerifiedReview(result,current);assert.equal(readLedger(repo,['feature']).length,0,'the attested receipt retires the earlier record');
 const receipt=path.join(common,'asc-merge-check','review-settlements',result.mergeEvidence.reviewSettlement+'.json');
 fs.renameSync(receipt,receipt+'.missing');assert.equal(readLedger(repo,['feature']).length,1,'without the receipt the earlier record is open again');
 fs.renameSync(receipt+'.missing',receipt);assert.equal(readLedger(repo,['feature']).length,0);
 // #2475 (CodeRabbit, review M1): another PR's check excludes feature, whose record the receipt retires. The retirement
 // depends on the receipt's PR branch mapping (feature ↔ the PR branch feature), compared at the final boundary from the
 // boundary's reads: a change of that mapping alone reopens the record, which this PR contains, and stops the boundary.
 git('branch','-q','other-pr',head);
 const scanned=()=>{const snapshots=new Map();assert.deepEqual(prReviewBranches(repo,REPO,'other-pr',{head,base:advanced,baseTip:advanced,snapshots}).branches,['other-pr']);return snapshots;};
 const unrelated=scanned();git('branch','-q','unrelated',scope);verifyRetainedSplitSnapshots(unrelated);
 if(process.platform!=='win32'){
  // The boundary's Git children: the mapping's and the aliases' reads only, each once, with the receipt's mapping compared.
  const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.split('\n')[0],bin=path.join(common,'count-bin'),log=path.join(common,'git.log');
  fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
  const snapshots=scanned(),before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
  try{verifyRetainedSplitSnapshots(snapshots);}finally{process.env.PATH=before;}
  const calls=fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>line.split(repo).join('<repo>'));
  assert(calls.every(line=>/^-C <repo> (remote|config --get-all|for-each-ref|reflog show) /.test(`${line} `)),calls.join('\n'));
  assert.equal(new Set(calls).size,calls.length,calls.join('\n'));
 }
 const reopened=scanned();
 git('branch','-q','receipt-owner',head);git('config','branch.receipt-owner.remote','origin');git('config','branch.receipt-owner.merge','refs/heads/feature');
 assert.equal(readLedger(repo,['feature']).length,1,'the receipt no longer maps to feature');
 assert.throws(()=>verifyRetainedSplitSnapshots(reopened),/changed during validation/);
});

// #2502: another PR merged the earlier reviewed HEAD into the base. The earlier chain can no longer be evidence (its first
// review does not start at the PR's merge base), and a new first review that carried its findings from that merge base
// resolves them: merge-check passes, its receipt retires the earlier record, and nothing is owed afterwards.
test('#2502: an earlier chain whose HEAD another PR merged into the base is resolved by a carried new first review',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');
 const repo=tempDir('asc-mc-head-in-base-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','t');git('config','user.email','t@example.com');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const change=(file,...parents)=>{fs.writeFileSync(path.join(repo,file),file);git('add',file);return git('commit-tree',git('write-tree'),...parents.flatMap(parent=>['-p',parent]),'-m',file);};
 const scope=change('scope.txt');git('reset','-q','--hard',scope);const oldHead=change('work.txt',scope);
 git('reset','-q','--hard',scope);const side=change('side.txt',scope),advanced=git('commit-tree',git('rev-parse',`${side}^{tree}`),'-p',scope,'-p',side,'-m','base merge');
 // Another PR merges the earlier reviewed HEAD into main; this branch merges main back and adds a fix.
 git('reset','-q','--hard',advanced);fs.writeFileSync(path.join(repo,'work.txt'),'work.txt');git('add','work.txt');
 const tookIn=git('commit-tree',git('write-tree'),'-p',advanced,'-p',oldHead,'-m','another PR merged the reviewed HEAD');
 const merged=git('commit-tree',git('write-tree'),'-p',oldHead,'-p',tookIn,'-m','merge base');
 git('reset','-q','--hard',merged);const head=change('fix.txt',merged);git('reset','-q','--hard',head);
 const common=path.join(repo,'.git'),[original]=reviewChain([{head:oldHead,mergeBase:scope,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,medium:1,changedPaths:1,covered:['work.txt']}]);
 const old={dir:path.dirname(original.file),files:[original.file],statusSha256:[original.statusSha256],high:0,medium:1,results:[original.result],branch:'feature',scopeBase:scope,targetHead:oldHead,committedOnly:true};
 recordReview({commonDir:common,branch:'feature',review:old});
 const world2502=()=>{const w=evidenceWorld();Object.assign(w.pr,{headRefOid:head,headRefName:'feature',baseRefOid:tookIn});w.commits=[{sha:head,commit:{message:'feat: x'}}];
  w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:tookIn}};w.compare[`main...${oldHead}`]={status:'behind',files:[],merge_base_commit:{sha:oldHead}};
  w.compare[`${oldHead}...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:oldHead}};return w;};
 // The earlier chain, continued by a re-check at the new HEAD, is refused, and the refusal names the way on.
 const continued=reviewChain([{head:oldHead,mergeBase:scope,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,medium:1,changedPaths:1,covered:['work.txt']},{head,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,mergeBase:oldHead,changedPaths:1,covered:['fix.txt']}]);
 const refused=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:continued},{runner:runner(world2502()),sleep:()=>{},readOpen:()=>null});
 assert.equal(status(refused,'reviewEvidence'),'fail');
 assert.match(detail(refused,'reviewEvidence'),/already in main/);assert.match(detail(refused,'reviewEvidence'),/host-session .*--diff-base main/);assert.match(detail(refused,'reviewEvidence'),/review-run with the same arguments without --in-scope-question and --unreached-question, and with --restart/);
 // A new first review from the PR's merge base that carried the earlier findings passes.
 const current=reviewChain([{head,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,mergeBase:tookIn,changedPaths:1,covered:['fix.txt']}]);
 current[0].status.review.carried={statusSha256:old.statusSha256,high:0,medium:1};const bytes=JSON.stringify(current[0].status);fs.writeFileSync(current[0].file,bytes);current[0].statusSha256=sha256(bytes);
 const result=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:current},{runner:runner(world2502()),sleep:()=>{}});
 assert.equal(status(result,'reviewEvidence'),'pass',detail(result,'reviewEvidence'));
 assert.equal(readLedger(repo,['feature']).length,1,'checking alone never settles the earlier record');
 result.mergeEvidence=writeEvidence(result,{cwd:repo,reviewStatus:current});
 settleVerifiedReview(result,current);assert.equal(readLedger(repo,['feature']).length,0,'the attested receipt retires the earlier record');
 const again=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:current},{runner:runner(world2502()),sleep:()=>{}});
 assert.equal(status(again,'reviewEvidence'),'pass',detail(again,'reviewEvidence'));
 // Without the carried findings, the same first review does not resolve the earlier record.
 const uncarried=reviewChain([{head,branch:'feature',target:repo,gitCommonDir:common,gitDir:common,mergeBase:tookIn,changedPaths:1,covered:['fix.txt']}]);
 const unrecorded=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:uncarried},{runner:runner(world2502()),sleep:()=>{},readOpen:()=>({...old,entries:[old]})});
 assert.equal(status(unrecorded,'reviewEvidence'),'fail');assert.match(detail(unrecorded,'reviewEvidence'),/neither continues that chain nor took those findings over/);
});

// #2340 review M1: the PR's head branch (headRefName) is what reads the branch's record for evidence that names no branch
// (a first review on a detached HEAD); the open record it returns refuses, and none passes.
test('#2340 review M1: merge-check reads the record of the PR head branch (headRefName -> prBranch); its open Medium fails reviewEvidence',()=>{
 const w=headRefName=>{const x=evidenceWorld();x.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};if(headRefName===undefined)delete x.pr.headRefName;else x.pr.headRefName=headRefName;return x;};
 const owed={dir:'/outside/a',high:0,medium:1,statusSha256:['f'.repeat(64)]};
 const run=(headRefName,spec={})=>{const seen=[],log=[];
  const result=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:reviewChain([{low:1,...spec}])},{runner:runner(w(headRefName),log),sleep:()=>{},
   readOpen:(targets,statuses,notes,options)=>{seen.push(options?.prBranch);return options?.prBranch==='feature'?{...owed,entries:[owed]}:null;}});
  return {result,seen,log};};
 const refused=run('feature');
 assert.deepEqual(refused.seen,['feature'],'readOpen receives the PR head branch');
 assert(refused.log.some(args=>args[1]==='graphql'&&/headRefName/.test(args[3])),'the PR query asks for headRefName');
 assert.equal(refused.result.passed,false);assert.equal(status(refused.result,'reviewEvidence'),'fail');
 assert.match(detail(refused.result,'reviewEvidence'),/\(\/outside\/a\) left High 0 and Medium 1 open, and the evidence neither continues that chain nor took those findings over/);
 // The PR branch owes nothing: passes.
 const other=run('other');assert.deepEqual(other.seen,['other']);assert.equal(status(other.result,'reviewEvidence'),'pass',detail(other.result,'reviewEvidence'));
 // #2340 review 5 M2: no branch from the evidence (status.branch) nor a non-empty headRefName: the branch's record cannot
 // be checked, so reviewEvidence fails (fail closed) without reading the record, whatever form the missing name takes.
 for(const [label,headRefName,spec] of [['no headRefName',undefined,{}],['an empty headRefName','',{}],['a headRefName that is not a string',7,{}],
  ['branch null and no headRefName',undefined,{branch:null}],['branch empty and an empty headRefName','',{branch:''}],
  ['invalid PR branch','feature name',{}],['invalid recorded branch',undefined,{branch:'feature name'}]]){
  const missing=run(headRefName,spec);
  assert.equal(missing.result.passed,false,label);assert.equal(status(missing.result,'reviewEvidence'),'fail',label);
  const reason=typeof spec.branch==='string'?/branch identifier is missing or invalid/:/the branch whose record of open review findings is checked is not known/;
  assert.match(detail(missing.result,'reviewEvidence'),reason,label);
  assert.deepEqual(missing.seen,[],label);
 }
 for(const branch of [undefined,'',123,{},'feature name']){
  const entries=reviewChain([{branch}]);entries[0].status.reviewLedger=true;
  const result=withEvidence(evidenceWorld(),entries);
  assert.equal(status(result,'reviewEvidence'),'fail');assert.match(detail(result,'reviewEvidence'),/branch identifier is missing or invalid/);
 }
 // A branch the evidence names is enough without headRefName: the record is read (readOpen takes it from the statuses).
 const named=run(undefined,{branch:'feature'});assert.deepEqual(named.seen,[]);
 assert.equal(status(named.result,'reviewEvidence'),'fail',detail(named.result,'reviewEvidence'));
});
test('CLI: --review-status reads status.json and result.txt beside it, and --reviewed with it is refused',()=>{
 const chain=reviewChain([{head:REVIEWED,high:1},{low:1}]),files=chain.map(entry=>entry.file),dir=path.dirname(path.dirname(files[0]));
 const loaded=loadReviewStatus([files[0],path.dirname(files[1]),path.join(dir,'missing','status.json')]);
 assert.deepEqual(loaded.slice(0,2).map(e=>e.statusSha256),chain.map(e=>e.statusSha256));
 assert.match(loaded[2].error,/Cannot read review status/);
 // Another file name is refused rather than judged by the status.json beside it.
 const copy=path.join(path.dirname(files[1]),'copy.json');fs.copyFileSync(files[0],copy);
 assert.match(loadReviewStatus([copy])[0].error,/pass a host-session output directory or its status\.json/);
 const both=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--reviewed',HEAD,'--review-status',files[0]],{encoding:'utf8',cwd:os.tmpdir()});
 assert.notEqual(both.status,0);assert.match(both.stderr,/mutually exclusive/);
 // #2179: the rules come first, so a check that ends in an error still gives them.
 assert.match(both.stderr,/^ASCの規則（skills\/asc\/references\/merge-grant\.md#許可の段階と範囲。/);
 const dangling=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--review-status','--light'],{encoding:'utf8',cwd:os.tmpdir()});
 assert.notEqual(dangling.status,0);assert.match(dangling.stderr,/Usage/);
 // Both forms reach the check (it then fails on gh, which this test does not fake): repeated flags and one flag with a list.
 for(const form of [['--review-status',files[0],'--review-status',files[1]],['--review-status',files[0],files[1]]]){
  const exec=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main',...form],{encoding:'utf8',env:{...process.env,PATH:dir},cwd:dir});
  assert.equal(exec.status,2,exec.stderr);assert.equal(JSON.parse(exec.stdout).items[0].name,'pullRequest');
 }
});

// #2272: build loose fixture objects without changing any branch or index. The source has a dirty file,
// the PR changes the declaration, and only the command from the base should run.
function localFixture(t,exit=0){
 const root=tempDir('asc-local-fixture-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(args,input)=>{
  const p=spawnSync('git',args,{cwd:root,input,encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);return p.stdout.trim();
 };
 git(['init','-q','--template=','--object-format=sha1']);
 git(['remote','add','origin',`https://github.com/${REPO}.git`]);
 const object=(type,data)=>git(['hash-object','-w','-t',type,'--stdin'],data);
 const tree=entries=>git(['mktree'],entries.join('\n')+'\n');
 const blob=(name,body)=>`100644 blob ${object('blob',body)}\t${name}`;
 // The check is a file of the tree, not node -e code: local-check runs no command the guards would refuse
 // (src/edit-context.mjs startedCommandDecision).
 const script=`
  const fs=require('node:fs'),git=(...args)=>require('node:child_process').execFileSync('git',args,{encoding:'utf8'}).trim();
  if(fs.readFileSync('value','utf8')!=='PR'||fs.existsSync('untracked')||git('status','--porcelain'))process.exit(77);
  fs.writeFileSync('untracked','build output');
  console.log(git('rev-parse','HEAD'));console.error('checked');process.exitCode=${exit};`;
 const revision=(config,value)=>{
  const files=[blob('check.cjs',script),blob('value',value)];
  if(config)files.push(`040000 tree ${tree([blob('light-path.json',JSON.stringify(config))])}\t.agent-skill-chain`);
  const who='test <test@example.invalid> 1700000000 +0000';
  return object('commit',`tree ${tree(files)}\nauthor ${who}\ncommitter ${who}\n\nfixture\n`);
 };
 const testCommand=[process.execPath,'check.cjs'];
 const config={enabled:false,testCommand},baseSha=revision(config,'base'),head=revision({testCommand:[process.execPath,'-e','process.exit(99)']},'PR');
 fs.writeFileSync(path.join(root,'value'),'dirty');fs.writeFileSync(path.join(root,'untracked'),'local');
 const execute=(base=baseSha,nodeArgs=[])=>spawnSync(process.execPath,[...nodeArgs,cli,'local-check',root,'--head',head,'--base',base],{encoding:'utf8',env:{...process.env,TMPDIR:root,TEMP:root,TMP:root}});
 const p=execute();assert.equal(p.status,exit?2:0,p.stderr+p.stdout);
 const result=JSON.parse(p.stdout),w=world();
 w.pr.headRefOid=head;w.rules=[];w.runs=[];w.branch={protected:false,commit:{sha:baseSha}};
 w.configRef=baseSha;w.lightConfig=config;w.compare[`main...${head}`]='ahead';
 const check=(opts={},log)=>run(w,{head,reviewed:head,localCheck:result.evidence,...opts},log);
 return {root,baseSha,head,config,result,w,check,execute,revision};
}

test('local-check executes only the base argv on a clean PR HEAD and merge-check reads its evidence',t=>{
 const {root,head,baseSha,config,result,check,w}=localFixture(t);
 assert.equal(result.passed,true);assert.equal(result.exitCode,0);
 const record=JSON.parse(fs.readFileSync(result.evidence));
 assert.deepEqual(record.command,config.testCommand);assert.equal(record.head,head);assert.equal(record.base,baseSha);
 assert(Number.isFinite(Date.parse(record.finishedAt)));
 assert.equal(fs.readFileSync(result.log,'utf8'),`${head}\nchecked\n`);
 assert.equal(record.outputSha256,sha256(fs.readFileSync(result.log)));
 assert.equal(fs.readFileSync(path.join(root,'value'),'utf8'),'dirty');
 assert(!fs.existsSync(path.join(path.dirname(result.log),'checkout')));
 const log=[],r=check({},log);
 assert.equal(r.passed,true,JSON.stringify(r.items));assert.equal(status(r,'requiredChecks'),'pass');
 assert(log.some(a=>a[1].endsWith(`light-path.json?ref=${baseSha}`)));
 assert(!log.some(a=>a[1].includes('check-runs')));
 assert.equal(check({localCheck:null}).passed,false);
 w.branch.protected=true;w.branch.protection=w.protection;
 assert.equal(check().passed,true,'protection without required checks');
 w.evidenceConfig={required:true};assert.equal(check().passed,false,'local-check never replaces a required review');
 w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:MB},files:[]};
 assert.equal(check({reviewed:null,reviewStatus:reviewChain([{head}])}).passed,true);
 delete w.evidenceConfig;
 // A configured GitHub requirement still wins over valid local evidence.
 w.rules=world().rules;assert.equal(status(check(),'requiredChecks'),'fail');
 w.runs=world().runs;assert.equal(status(check({localCheck:'absent'}),'requiredChecks'),'pass');
 w.rules=[];w.branch.protected=true;w.branch.protection={required_status_checks:{contexts:['ci']}};
 assert.equal(status(check(),'requiredChecks'),'fail');
 w.statuses=[{context:'ci',state:'pending'}];assert.equal(status(check(),'requiredChecks'),'pending');
 delete w.branch.protection;assert.equal(status(check(),'requiredChecks'),'unreadable');
});

test('local evidence rejects another HEAD, stale base, different or missing argv and unreadable GitHub settings',t=>{
 const {root,w,check,head,baseSha,execute,revision}=localFixture(t);
 const reject=(pattern,opts)=>{
  const r=check(opts),item=r.items.find(i=>i.name==='requiredChecks');
  assert.equal(r.passed,false);assert.notEqual(item.status,'pass');assert.match(item.detail,pattern);
 };
 w.pr.headRefOid=HEAD;reject(/HEAD/);reject(/HEAD/,{head:HEAD,reviewed:HEAD});
 w.pr.headRefOid=head;
 w.rules=[{type:'required_status_checks'}];reject(/cannot confirm/);w.rules=[];
 delete w.branch.commit;reject(/cannot confirm/);w.branch.commit={sha:baseSha};
 w.branch.commit.sha=MAIN;w.configRef=MAIN;reject(/base has changed/);
 w.branch.commit.sha=baseSha;w.configRef=baseSha;
 w.lightConfig={testCommand:['npm','test']};reject(/command differs/);
 const roots=()=>fs.readdirSync(root).filter(name=>name.startsWith('asc-local-check-'));
 const before=roots();
 for(const cfg of [undefined,{}, {testCommand:'npm test'},{testCommand:[]}]){
  w.lightConfig=cfg;reject(/testCommand/);
  const p=execute(revision(cfg,'base'));assert.equal(p.status,1);assert.match(p.stderr,/testCommand/);
  assert.deepEqual(roots(),before);
 }
 w.lightConfigError='HTTP 502';reject(/502/);
 w.fail=a=>a[1].includes('/rules/');reject(/502/);
});

// Given a base with no required check and no light-path.json (a docs-only repository, or one that has just installed ASC),
// When merge-check runs with only the GitHub or the base-declaration way,
// Then requiredChecks is missing, --require-check finds no check and local-check has no testCommand to run.
test('no required check and no light-path.json on the base: without the review chain neither way passes requiredChecks',t=>{
 const {w,check,execute,revision}=localFixture(t);
 const bare=revision(undefined,'base');w.branch.commit.sha=w.configRef=bare;w.lightConfig=undefined;w.runs=[];w.statuses=[];
 const missing=check({localCheck:null});
 assert.equal(status(missing,'requiredChecks'),'missing');assert.equal(missing.passed,false);
 assert.equal(status(check({localCheck:null,requireChecks:['ci']}),'requiredChecks'),'fail','no GitHub check reports on the PR');
 const p=execute(bare);assert.equal(p.status,1);assert.match(p.stderr,/testCommand/);
 assert.equal(status(check(),'requiredChecks'),'fail','evidence of a base that declared a command is not of this base');
});

/** A base with no required check and no light-path.json, and a review-run chain of the PR HEAD whose run directories hold
 * what review-run writes: `binding` (the first review's), `verification` (each run's) and the request that names `test`. */
function noCiFixture(t,{test:command=null,unrun=!command,specs}={}){
 const fixture=localFixture(t),{w,head,revision}=fixture;
 const bare=revision(undefined,'base');w.branch.commit.sha=w.configRef=bare;w.lightConfig=undefined;w.runs=[];w.statuses=[];
 w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:MB},files:[]};
 const entries=reviewChain(specs??[{head}],{runs:true});
 for(const [index,entry] of entries.entries()){
  const dir=path.dirname(path.dirname(entry.file));
  if(!index)fs.writeFileSync(path.join(dir,'binding.json'),JSON.stringify({schema:'asc-review-binding/v1',issue:null,base:'main',verification:unrun?'unrun':'run',test:command})+'\n');
  fs.writeFileSync(path.join(dir,'verification.json'),JSON.stringify({verification:unrun?'unrun':'run'})+'\n');
  fs.writeFileSync(path.join(dir,'request.md'),command?`- \`${command}\`（親が--test-commandで指定）をASCが実行：成功\n`:'検証は未実行\n');
 }
 const checkWith=(opts={},deps={})=>mergeCheck({...base,head,reviewed:null,reviewStatus:entries,...opts},{runner:runner(w),sleep:()=>{},...deps});
 return {...fixture,bare,entries,checkWith};
}
const checksOf=r=>r.items.find(i=>i.name==='requiredChecks');

// Given no required check and no testCommand on the base, When the review chain recorded a command and local-check ran it
// with that chain on the PR HEAD, Then requiredChecks passes and names the route; another HEAD, a failed command, a chain
// that did not pass and a record changed afterwards fail, and a base that declares testCommand keeps its own route.
test('no required check and no testCommand: local-check of the command the review chain recorded passes requiredChecks',t=>{
 const command=`${shellArg(process.execPath)} check.cjs`;
 const {root,w,head,bare,entries,checkWith,config}=noCiFixture(t,{test:command});
 const missing=checksOf(checkWith());
 assert.equal(missing.status,'missing');assert.match(missing.detail,/verified with .*check\.cjs.*--review-status <the same status\.json\.\.\.> and pass --local-check <evidence>/);
 assert.doesNotMatch(missing.detail,/--require-check/,'no GitHub check reports on the PR, so --require-check is not offered');
 w.runs=[{id:1,name:'lint',status:'completed',conclusion:'success',app:{id:1}}];
 assert.match(checksOf(checkWith()).detail,/--require-check lint/,'a check that reports on the PR is offered');w.runs=[];
 const result=runLocalCheck(root,{head,base:bare,reviewStatus:entries});
 assert.equal(result.passed,true,JSON.stringify(result));
 const passed=checkWith({localCheck:result.evidence});
 assert.equal(passed.passed,true,JSON.stringify(passed.items));
 assert.equal(checksOf(passed).status,'pass');assert.equal(checksOf(passed).source,'local-check-review-chain');assert.match(checksOf(passed).detail,/command the review chain recorded/);
 // Another PR HEAD.
 w.pr.headRefOid=HEAD;assert.equal(checksOf(checkWith({localCheck:result.evidence})).status,'fail');w.pr.headRefOid=head;
 // A chain that did not pass does not count.
 const open=reviewChain([{head,medium:1}],{runs:true});
 assert.match(checksOf(checkWith({localCheck:result.evidence,reviewStatus:open})).detail,/no passing review chain/);
 // The evidence of a base declaration on a base that has none; and on a base that declares one, the base's command decides.
 assert.match(checksOf(checkWith({localCheck:result.evidence,reviewStatus:null,reviewed:head})).detail,/no passing review chain/);
 w.lightConfig=config;w.configRef=bare;assert.match(checksOf(checkWith({localCheck:result.evidence})).detail,/command differs from testCommand on the base/);
 w.lightConfig=undefined;
 // A record of the chain changed after local-check.
 const verification=path.join(path.dirname(path.dirname(entries[0].file)),'verification.json'),kept=fs.readFileSync(verification);
 fs.writeFileSync(verification,JSON.stringify({verification:'run',x:1})+'\n');
 assert.match(checksOf(checkWith({localCheck:result.evidence})).detail,/changed after local-check/);fs.writeFileSync(verification,kept);
 // A failed command.
 const failing=noCiFixture(t,{test:`${shellArg(process.execPath)} -e "process.exit(3)"`});
 const failed=runLocalCheck(failing.root,{head:failing.head,base:failing.bare,reviewStatus:failing.entries});
 assert.equal(failed.passed,false);assert.match(checksOf(failing.checkWith({localCheck:failed.evidence})).detail,/local-check failed \(exit 3/);
});

// Given no required check and no testCommand on the base, When the review chain ran no test (--no-test), Then merge-check
// reads the PR HEAD again: no test there passes requiredChecks (route no-test-chain); a test there, another HEAD, no local
// clone, a chain that did not pass or a run verified another way fail.
test('no required check and no testCommand: a --no-test chain passes requiredChecks only while the PR HEAD has no test',t=>{
 const {w,head,checkWith,entries}=noCiFixture(t);
 const seen=[];const none=(local,at)=>{seen.push([local,at]);return null;};
 const passed=checkWith({},{testEvidence:none,localWorktree:null});
 assert.equal(passed.passed,true,JSON.stringify(passed.items));
 assert.equal(checksOf(passed).source,'no-test-chain');assert.match(checksOf(passed).detail,/ran no test \(--no-test\) and [0-9a-f]{40} has no test/);
 assert.deepEqual(seen,[[TARGET,head]],'read at the PR HEAD in the clone the review ran in');
 assert.deepEqual(passed.read.content.checks,{noTestChain:{count:1,sha256:sha256(JSON.stringify(entries.map(e=>e.statusSha256)))}});
 assert.match(checksOf(checkWith({},{testEvidence:()=>'package.jsonのscripts.test'})).detail,/has tests \(package\.jsonのscripts\.test\): re-check with review-run --test-command/);
 assert.equal(checksOf(checkWith({},{testEvidence:()=>'追跡fileの一覧を読めないので、testが無いと確かめられない'})).status,'fail','an unreadable HEAD is not "no test"');
 w.pr.headRefOid=HEAD;assert.equal(checksOf(checkWith({},{testEvidence:none})).status,'fail');w.pr.headRefOid=head;
 const open=reviewChain([{head,medium:1}],{runs:true});
 assert.match(checksOf(checkWith({reviewStatus:open},{testEvidence:none})).detail,/review chain did not pass/);
 const away=reviewChain([{head,target:path.join(TARGET,'missing')}],{runs:true});
 assert.notEqual(checksOf(checkWith({reviewStatus:away},{testEvidence:none})).status,'pass');
 const verification=path.join(path.dirname(path.dirname(entries[0].file)),'verification.json');
 fs.writeFileSync(verification,JSON.stringify({verification:'run'})+'\n');
 assert.match(checksOf(checkWith({},{testEvidence:none})).detail,/no test command of its own/);
 // A chain whose first review review-run did not start (no binding) has no recorded verification.
 assert.match(checksOf(checkWith({reviewStatus:reviewChain([{head}],{runs:true})},{testEvidence:none})).detail,/binding\.json/);
 // No chain at all: the ways this state has.
 const plain=checksOf(checkWith({reviewStatus:null,reviewed:head},{testEvidence:none}));
 assert.equal(plain.status,'missing');assert.match(plain.detail,/declares no testCommand .*--review-status/);
});

test('a real non-zero exit is recorded but never counts as a successful local check',t=>{
 const {result,check}=localFixture(t,9);
 assert.equal(result.passed,false);assert.equal(JSON.parse(fs.readFileSync(result.evidence)).exitCode,9);
 const r=check();assert.equal(r.passed,false);assert.match(r.items.find(i=>i.name==='requiredChecks').detail,/exit 9/);
});

test('local-check and merge-check reject tracked edits, a moved HEAD, timeout and missing executable',t=>{
 const {root,w,check,execute,revision,baseSha}=localFixture(t);
 // Shorten only testCommand's timeout in the CLI process, keeping the real spawn and Git calls.
 const preload=path.join(root,'timeout.cjs');
 fs.writeFileSync(preload,`
  const cp=require('node:child_process'),spawn=cp.spawnSync;
  cp.spawnSync=(file,args,opts)=>spawn(file,args,file===process.execPath?{...opts,timeout:100}:opts);
  require('node:module').syncBuiltinESMExports();`);
 for(const [testCommand,expected,nodeArgs] of [
  [[process.execPath,'-e',"require('node:fs').writeFileSync('value','changed')"],{exitCode:0,unchanged:false}],
  [['git','checkout','--quiet','--detach',baseSha],{exitCode:0,unchanged:false}],
  [[process.execPath,'-e','setTimeout(()=>{},5000)'],{error:'ETIMEDOUT'},['--require',preload]],
  [[path.join(root,'missing-command')],{error:'ENOENT'}]
 ]){
  w.lightConfig={testCommand};
  w.configRef=w.branch.commit.sha=revision(w.lightConfig,'base');
  const p=execute(w.configRef,nodeArgs);assert.equal(p.status,2,p.stderr+p.stdout);
  const result=JSON.parse(p.stdout);assert.equal(result.passed,false);
  for(const [key,value] of Object.entries(expected))assert.equal(result[key],value,p.stdout);
  if(expected.error==='ETIMEDOUT'&&process.platform!=='win32')assert.equal(result.signal,'SIGTERM');
  const r=check({localCheck:result.evidence});
  assert.equal(r.passed,false);assert.equal(status(r,'requiredChecks'),'fail');
  assert.match(r.items.find(i=>i.name==='requiredChecks').detail,/local-check failed/);
 }
});

test('changing either the local evidence or its output after recording fails closed',t=>{
 const {result,check}=localFixture(t);
 const original=fs.readFileSync(result.evidence);
 // Exercise each guard separately: actual spawn failures also have a non-zero or null exit code.
 for(const failure of [{signal:'SIGTERM'},{error:'ENOENT'}]){
  const bytes=JSON.stringify({...JSON.parse(original),...failure})+'\n';
  const localCheck=path.join(path.dirname(result.evidence),sha256(bytes)+'.json');
  fs.writeFileSync(localCheck,bytes);
  assert.equal(status(check({localCheck}),'requiredChecks'),'fail');
 }
 fs.appendFileSync(result.evidence,' ');
 assert.match(check().items.find(i=>i.name==='requiredChecks').detail,/evidence hash mismatch/);
 fs.writeFileSync(result.evidence,original);fs.appendFileSync(result.log,'changed');
 assert.match(check().items.find(i=>i.name==='requiredChecks').detail,/output hash mismatch/);
 fs.unlinkSync(result.log);assert.equal(status(check(),'requiredChecks'),'unreadable');
 fs.unlinkSync(result.evidence);assert.equal(status(check(),'requiredChecks'),'unreadable');
});

test('CLI: --local-check works before merge only, with a single evidence path',{skip:process.platform==='win32'},t=>{
 const {root,w,result,head}=localFixture(t);
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}
 const REPO='o/r',MB='${MB}',HEAD='${head}';
 const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));
 process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 const exec=(...args)=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main',...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 const opt=['--local-check',result.evidence],ok=exec('--reviewed',head,...opt);
 assert.equal(ok.status,0,ok.stderr+ok.stdout);assert.equal(JSON.parse(ok.stdout).passed,true);
 for(const args of [['--after-merge',...opt],['--reviewed',head,...opt,...opt],['--reviewed',head,'--local-check'],['--reviewed',head,...opt,'--require-check','ci']])
  assert.equal(exec(...args).status,1);
});

test('CLI: reviewed and light paths revoke a merge record when retained review evidence changes during publication',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-cli-snapshot-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','test');git('config','user.email','test@example.invalid');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
 const baseSha=commit('base'),oldHead=commit('old review'),head=commit('new review'),common=path.join(root,'.git');
 const [old]=reviewChain([{head:oldHead,mergeBase:baseSha,branch:'feature',target:root,gitDir:common,gitCommonDir:common,medium:1}]);
 const source={dir:path.dirname(old.file),files:[old.file],statusSha256:[old.statusSha256],high:0,medium:1,results:[old.result],scopeBase:baseSha,targetHead:oldHead,branch:'feature',committedOnly:true};
 const ledgerFile=recordReview({commonDir:common,branch:'feature',review:source});
 git('branch','other',oldHead);git('update-ref','refs/remotes/origin/other',oldHead);git('branch','--set-upstream-to=origin/other','other');
 const [other]=reviewChain([{head:oldHead,mergeBase:baseSha,branch:'other',target:root,gitDir:common,gitCommonDir:common,medium:1}]);
 recordReview({commonDir:common,branch:'other',review:{...source,branch:'other',dir:path.dirname(other.file),files:[other.file],statusSha256:[other.statusSha256],results:[other.result]}});
 const splitRoot=path.join(root,'split-evidence');fs.mkdirSync(splitRoot);
 const names=['a','b'],scope={paths:2,sha256:sha256(names.join('\0'))},plan=names.map(name=>({paths:[`:(literal)${name}`]})),id=sha256(JSON.stringify({targetHead:head,mergeBase:baseSha,scope,parts:plan}));
 const dirs=names.map((name,index)=>{
  const [entry]=reviewChain([{head,mergeBase:baseSha,branch:'feature',target:root,gitDir:common,gitCommonDir:common,paths:plan[index].paths,covered:[name],changedHash:scope.sha256}]);
  const dir=path.join(splitRoot,`part-0${index+1}`);fs.mkdirSync(dir);
  entry.status.diff.split={id,index:index+1,count:2,scopePaths:2,scopeSha256:scope.sha256};entry.status.review.carried={statusSha256:source.statusSha256,high:0,medium:1};
  fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(entry.status));fs.writeFileSync(path.join(dir,'result.txt'),entry.result);return dir;
 });
 const verdict={high:0,medium:0,low:0},index={schema:'asc-host-session-split/v1',status:'completed',targetDirectory:root,targetHead:head,split:{id,count:2,mergeBase:baseSha,scope},parts:dirs.map(dir=>({dir:path.basename(dir),paths:1,status:'completed',verdict})),review:{kind:'initial',round:0,verdict}};
 const indexFile=path.join(splitRoot,'split.json');fs.writeFileSync(indexFile,JSON.stringify(index));
 const proof=loadReviewStatus([splitRoot]);assert(proof.every(entry=>!entry.error));recordLegacyResolution(common,source.statusSha256,proof,'resolved',source);assert.deepEqual(readLedger(root,['feature']),[]);
 const markerDir=path.join(common,'asc-review-open','resolved',sha256(source.statusSha256.join(' '))),markerFile=path.join(markerDir,fs.readdirSync(markerDir).find(name=>name.endsWith('.json')));
 const configFile=path.join(common,'config'),questionFile=path.join(common,'asc-review-open','question-heads',head),files=[indexFile,ledgerFile,markerFile,configFile,...dirs.flatMap(dir=>['status.json','result.txt'].map(name=>path.join(dir,name)))];
 const original=new Map(files.map(file=>[file,fs.readFileSync(file)]));
 const save=()=>{for(const [file,bytes] of original)fs.writeFileSync(file,bytes);fs.rmSync(questionFile,{force:true});};
 const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:baseSha},files:w.prFiles};w.commitInfo[head]={commit:{tree:{sha:'THx'}}};w.commitInfo[baseSha]={commit:{tree:{sha:'TBx'}}};
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nconst REPO='o/r',MB='${baseSha}',HEAD='${head}';const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 const preload=path.join(root,'publication.cjs'),evidenceDir=path.join(common,'asc-merge-check'),flag=path.join(root,'published');
 fs.writeFileSync(preload,`const fs=require('node:fs'),path=require('node:path'),rename=fs.renameSync;fs.renameSync=(from,to)=>{const result=rename(from,to);if(path.dirname(to)===${JSON.stringify(evidenceDir)}){const file=process.env.ASC_TEST_EVIDENCE;if(process.env.ASC_TEST_CHANGE==='replace')fs.appendFileSync(file,' ');else if(process.env.ASC_TEST_CHANGE==='mapping')fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('refs/heads/other','refs/heads/feature'));else if(process.env.ASC_TEST_CHANGE==='question'){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,path.basename(file)+'\\n');}else fs.unlinkSync(file);fs.writeFileSync(${JSON.stringify(flag)},'published');}return result;};require('node:module').syncBuiltinESMExports();`);
 const execute=(args,file=null,change='remove')=>spawnSync(process.execPath,[...(file?['--require',preload]:[]),cli,'merge-check',REPO,'7','--head',head,'--base','main',...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`,ASC_TEST_EVIDENCE:file??'',ASC_TEST_CHANGE:change},cwd:root});
 const hook=()=>toolDecision({session_id:'s',cwd:root,tool_name:'Bash',tool_input:{command:`gh pr merge 7 --repo o/r --merge --match-head-commit ${head}`}},{env:{ASC_MERGE_GUARD:'1'}});
 for(const args of [['--reviewed',head],['--light'],['--review-status',splitRoot]]){
  save();const stable=execute(args);assert.equal(stable.status,0,stable.stderr+stable.stdout);assert.equal(hook(),null);
  for(const [file,change] of [[indexFile,'remove'],[path.join(dirs[0],'status.json'),'replace'],[path.join(dirs[1],'result.txt'),'remove'],[ledgerFile,'remove'],[markerFile,'remove'],[configFile,'mapping'],[questionFile,'question']]){
   save();fs.rmSync(flag,{force:true});
   const receipts=()=>{const dir=path.join(evidenceDir,'review-settlements');return fs.existsSync(dir)?fs.readdirSync(dir).filter(name=>name.endsWith('.json')).sort():[];};const before=receipts();
   const changed=execute(args,file,change);assert.notEqual(changed.status,0,changed.stdout);assert(fs.existsSync(flag),'the receipt was published before the simulated evidence change');assert.match(changed.stderr,/changed during validation/);assert.equal(hook()?.decision,'deny');
   assert.deepEqual(receipts(),before,'a failed publication cannot leave a historical settlement receipt');
  }
  save();const restored=execute(args);assert.equal(restored.status,0,restored.stderr+restored.stdout);assert.equal(hook(),null);
 }
 // #2389: a record the check depends on (this worktree's review record) that changes during the judgement is read again
 // with the whole check: once, the check passes from the record as it is now; on every read, it fails after the bound
 // of reads (3 waits) and its merge record is revoked, as before.
 const state=path.join(common,'asc-review'),racing=path.join(root,'racing.cjs');
 fs.writeFileSync(racing,`const fs=require('node:fs'),path=require('node:path'),list=fs.readdirSync;let reads=0,made=0;fs.readdirSync=(dir,...rest)=>{if(String(dir)===${JSON.stringify(state)}&&reads++>0&&(process.env.ASC_TEST_RACE==='always'||!made))fs.mkdirSync(path.join(${JSON.stringify(state)},String(900+made++)),{recursive:true});return list(dir,...rest);};`);
 const race=mode=>spawnSync(process.execPath,['--require',racing,cli,'merge-check',REPO,'7','--head',head,'--base','main','--review-status',splitRoot],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`,ASC_TEST_RACE:mode},cwd:root});
 for(const mode of ['once','always']){
  save();fs.rmSync(state,{recursive:true,force:true});
  const raced=race(mode);fs.rmSync(state,{recursive:true,force:true});
  if(mode==='once'){assert.equal(raced.status,0,raced.stderr+raced.stdout);assert.equal(hook(),null);continue;}
  assert.notEqual(raced.status,0,raced.stdout);assert.match(raced.stdout+raced.stderr,/review inventory changed during validation/);assert.equal(hook()?.decision,'deny');
 }
 save();git('checkout','-q','--detach');
 const [detached]=reviewChain([{head,mergeBase:baseSha,branch:null,target:root,gitDir:common,gitCommonDir:common}]);
 detached.status.detachedBranches=['feature'];fs.writeFileSync(detached.file,JSON.stringify(detached.status));
 const args=['--review-status',path.dirname(detached.file)],stable=execute(args);assert.equal(stable.status,0,stable.stderr+stable.stdout);assert.equal(hook(),null);
 fs.rmSync(flag,{force:true});const changed=execute(args,configFile,'mapping');assert.notEqual(changed.status,0,changed.stdout);assert(fs.existsSync(flag));assert.match(changed.stderr,/changed during validation/);assert.equal(hook()?.decision,'deny');
});

// #2398: findings left by a branch that was merged and deleted do not stop an unrelated PR when the PR's merge target
// tip (the base branch this run reads, #2546) contains their reviewed HEAD; a tip that does not contain it, or that Git lacks, keeps the stop.
test('CLI: a deleted branch\'s findings in the merge target tip do not stop an unrelated PR',{skip:process.platform==='win32'},t=>{
 const {root,w,result,head,baseSha}=localFixture(t);
 const git=(...args)=>{const r=spawnSync('git',['-C',root,...args],{encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'}});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const tree=git('rev-parse',`${baseSha}^{tree}`);
 const merged=git('commit-tree',tree,'-p',baseSha,'-m','merged work'),tip=git('commit-tree',tree,'-p',baseSha,'-p',merged,'-m','merge');
 const shim=world=>fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}
 const REPO='o/r',MB='${MB}',HEAD='${head}';
 const r=(${runner.toString()})(${JSON.stringify(world)})(process.argv.slice(2));
 process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 const run=()=>JSON.parse(spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main','--light','--local-check',result.evidence],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root}).stdout);
 recordReview({commonDir:path.join(root,'.git'),branch:'merged-topic',review:{dir:'/reviews/merged',targetHead:merged,files:['/reviews/merged/status.json'],
  statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true}});
 shim({...w,pr:{...w.pr,baseRefOid:tip},branch:{...w.branch,commit:{sha:tip}}});
 assert.equal(status(run(),'openFindings'),'pass','the deleted branch\'s reviewed HEAD is in the merge target tip');
 // #2434: with the old base as the tip the reviewed HEAD is in neither the tip nor the PR, so it is not the PR's.
 shim({...w,pr:{...w.pr,baseRefOid:baseSha},branch:{...w.branch,commit:{sha:baseSha}}});
 assert.equal(status(run(),'openFindings'),'pass','the reviewed HEAD is in neither the merge target nor the PR');
 for(const baseRefOid of [MAIN]){
  shim({...w,pr:{...w.pr,baseRefOid},branch:{...w.branch,commit:{sha:baseRefOid}}});
  const r=run();assert.equal(status(r,'openFindings'),'fail');assert.match(detail(r,'openFindings'),/open findings and its mapping is unknown/);
 }
});

// #2610: merge-check without --review-status reads the record of every worktree (checkOpenWithoutReview). A worktree of
// another branch that another session removes meanwhile (`git worktree remove` after its merge) is absent, not a stop.
test('CLI: a worktree of another branch removed while openFindings reads the worktrees does not stop the check',{skip:process.platform==='win32'},t=>{
 const {root,w,result,head,baseSha}=localFixture(t);
 const outside=tempDir('asc-foreign-worktrees-');t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
 const git=(...args)=>{const r=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const states=[];
 for(const name of ['a','b']){
  const dir=path.join(outside,name);git('worktree','add','-q','-b',name,dir,baseSha);
  const state=path.join(git('rev-parse','--path-format=absolute','--git-common-dir'),'worktrees',name,'asc-review');fs.mkdirSync(state,{recursive:true});
  states.push([state,dir]);
 }
 // On the first read of either worktree's record, the other one is removed (the one not read yet).
 const racing=path.join(outside,'racing.cjs');
 fs.writeFileSync(racing,`const fs=require('node:fs'),{execFileSync}=require('node:child_process'),list=fs.readdirSync,states=new Map(${JSON.stringify(states.map(([state],i)=>[state,states[1-i][1]]))});let done=false;fs.readdirSync=(dir,...rest)=>{const other=states.get(String(dir));if(other&&!done){done=true;execFileSync('git',['-C',${JSON.stringify(root)},'worktree','remove','--force',other]);fs.writeFileSync(${JSON.stringify(path.join(outside,'removed'))},other);}return list(dir,...rest);};`);
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}
 const REPO='o/r',MB='${MB}',HEAD='${head}';
 const r=(${runner.toString()})(${JSON.stringify({...w,pr:{...w.pr,baseRefOid:baseSha},branch:{...w.branch,commit:{sha:baseSha}}})})(process.argv.slice(2));
 process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 const run=spawnSync(process.execPath,['--require',racing,cli,'merge-check',REPO,'7','--head',head,'--base','main','--light','--local-check',result.evidence],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 const checked=JSON.parse(run.stdout);
 assert(fs.existsSync(path.join(outside,'removed')),'a worktree was removed during the check');
 assert.equal(status(checked,'openFindings'),'pass',detail(checked,'openFindings'));
});

// #2398 review M1: the --review-status path (openRecordContext) and the settlement after a pass read the same tip.
test('CLI --review-status: a deleted branch\'s findings in the merge target tip neither stop the PR nor its settlement',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-cli-merged-branch-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.name','test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
 const baseSha=commit('base');git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','feature',baseSha);const head=commit('this PR'),common=path.join(root,'.git');
 const [review]=reviewChain([{head,mergeBase:baseSha,branch:'feature',target:root,gitDir:common,gitCommonDir:common}]);
 recordReview({commonDir:common,branch:'merged-topic',review:{dir:'/reviews/merged',targetHead:merged,files:['/reviews/merged/status.json'],
  statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true}});
 git('branch','-q','-D','merged-topic');
 const shim=baseRefOid=>{const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=baseRefOid;w.branch={protected:true,protection:w.protection,commit:{sha:baseRefOid}};w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:baseSha},files:w.prFiles};
  fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nconst REPO='o/r',MB='${baseSha}',HEAD='${head}';const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});};
 const run=()=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main','--review-status',path.dirname(review.file)],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 shim(tip);
 const passed=run();assert.equal(passed.status,0,passed.stderr+passed.stdout);
 assert.equal(status(JSON.parse(passed.stdout),'reviewEvidence'),'pass');
 // #2434: with the old base as the tip the reviewed HEAD is in neither the tip nor the PR, so it is not the PR's.
 shim(baseSha);const outside=run();assert.equal(outside.status,0,outside.stderr+outside.stdout);
 for(const baseRefOid of [MAIN]){
  shim(baseRefOid);const refused=run();assert.equal(refused.status,2,refused.stderr+refused.stdout);
  const r=JSON.parse(refused.stdout);assert.equal(status(r,'reviewEvidence'),'fail');assert.match(detail(r,'reviewEvidence'),/open findings and its mapping is unknown/);
 }
});

// #2419: a merged PR's branch (local branch gone) left findings on uncommitted content: with the PR merge confirmed on
// GitHub neither merge-check path nor the settlement stops on it; unconfirmed, both stop and name the branch.
test('CLI: uncommitted findings of a merged PR\'s deleted branch stop neither path once GitHub confirms the merge',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-cli-merged-pr-branch-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.name','test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
 const baseSha=commit('base');git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','feature',baseSha);const head=commit('this PR'),common=path.join(root,'.git');
 const [review]=reviewChain([{head,mergeBase:baseSha,branch:'feature',target:root,gitDir:common,gitCommonDir:common}]);
 recordReview({commonDir:common,branch:'merged-topic',review:{dir:'/reviews/merged',targetHead:merged,files:['/reviews/merged/status.json'],
  statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:false}});
 git('branch','-q','-D','merged-topic');
 const log=path.join(root,'gh.log');
 const shim=pulls=>{const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=tip;w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:baseSha},files:w.prFiles};w.pulls=pulls;
  fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nconst REPO='o/r',MB='${baseSha}',HEAD='${head}';require('node:fs').appendFileSync(${JSON.stringify(log)},process.argv.slice(2).join(' ')+'\\n');const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});};
 const run=args=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main',...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`,GH_HOST:'ghe.example.com'},cwd:root});
 const mergedPr={number:1,merged_at:'2999-01-01T00:00:00Z',head:{ref:'merged-topic',sha:merged,repo:{full_name:REPO}}};
 for(const [args,name] of [[['--review-status',path.dirname(review.file)],'reviewEvidence'],[['--light'],'openFindings']]){
  for(const pulls of [{},{'o:merged-topic':[{...mergedPr,merged_at:null}]}]){
   shim(pulls);const refused=run(args);assert.equal(refused.status,2,refused.stderr+refused.stdout);
   const r=JSON.parse(refused.stdout);assert.equal(status(r,name),'fail');assert.match(detail(r,name),/\(merged-topic\) has open findings and its mapping is unknown/);
  }
  fs.rmSync(log,{force:true});shim({'o:merged-topic':[mergedPr]});
  // --review-status passes as a whole, settlement included; the --light fixture lacks base trees, so only its item is read.
  const passed=run(args);if(name==='reviewEvidence')assert.equal(passed.status,0,passed.stderr+passed.stdout);
  const r=JSON.parse(passed.stdout);assert.equal(status(r,name),'pass',passed.stdout);assert.deepEqual(r.mergedPrBranches,[{branch:'merged-topic',headSha:merged,mergedAt:'2999-01-01T00:00:00Z'}]);
  assert.match(fs.readFileSync(log,'utf8'),/repos\/o\/r\/pulls\?state=closed&per_page=100&head=o%3Amerged-topic/);
  // GH_HOST names another host here: every read of a passing check, of each route, still names github.com.
  for(const line of fs.readFileSync(log,'utf8').trim().split('\n'))assert.match(line,/^api --hostname github\.com /);
 }
});

// #2546: on a merge-queue base the PR takes no merge of the base, so its baseRefOid stays at the base of its last update.
// The tip this run reads (the branch's commit) decides whether a record is merged work: a merged PR's record on
// uncommitted content stops neither path once that tip contains it, although the stale baseRefOid does not. A tip local
// Git lacks falls back to the baseRefOid (judged as before) and the failure names the fetch.
test('CLI: records merged into the base tip this run reads count as merged with a stale baseRefOid',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-cli-stale-base-ref-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.name','test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
 const baseSha=commit('base');git('switch','-q','-c','merged-topic');const merged=commit('merged work');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge merged-topic','merged-topic');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','feature',baseSha);const head=commit('this PR'),common=path.join(root,'.git');
 const [review]=reviewChain([{head,mergeBase:baseSha,branch:'feature',target:root,gitDir:common,gitCommonDir:common}]);
 recordReview({commonDir:common,branch:'merged-topic',review:{dir:'/reviews/merged',targetHead:merged,files:['/reviews/merged/status.json'],
  statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:false}});
 git('branch','-q','-D','merged-topic');
 const mergedPr={number:1,merged_at:'2999-01-01T00:00:00Z',head:{ref:'merged-topic',sha:merged,repo:{full_name:REPO}}};
 const shim=readTip=>{const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.branch={protected:true,protection:w.protection,commit:{sha:readTip}};
  w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:baseSha},files:w.prFiles};w.pulls={'o:merged-topic':[mergedPr]};
  fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nconst REPO='o/r',MB='${baseSha}',HEAD='${head}';const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});};
 const run=args=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main',...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 for(const [args,name] of [[['--review-status',path.dirname(review.file)],'reviewEvidence'],[['--light'],'openFindings']]){
  shim(tip);const passed=run(args);if(name==='reviewEvidence')assert.equal(passed.status,0,passed.stderr+passed.stdout);
  const r=JSON.parse(passed.stdout);assert.equal(status(r,name),'pass',passed.stdout);assert.equal(r.baseSha,baseSha);assert.equal(r.baseTip,tip);
  // The settlement after the pass reads the same tip: its receipt carries it.
  if(name==='reviewEvidence'){const dir=path.join(common,'asc-merge-check','review-settlements');const receipts=fs.readdirSync(dir).filter(file=>file.endsWith('.json')).map(file=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8')));
   assert(receipts.length>0&&receipts.every(receipt=>receipt.baseSha===baseSha&&receipt.baseTip===tip),JSON.stringify(receipts));}
  // A tip local Git lacks: judged at the stale baseRefOid, which does not contain the record, and the fetch is named.
  shim('e'.repeat(40));const refused=run(args);assert.equal(refused.status,2,refused.stderr+refused.stdout);
  const f=JSON.parse(refused.stdout);assert.equal(status(f,name),'fail');assert.equal(f.baseTip,baseSha);
  assert.match(detail(f,name),/\(merged-topic\) has open findings and its mapping is unknown/);
  assert.match(detail(f,name),new RegExp(`the current tip ${'e'.repeat(40)} of main is not in local Git.*git fetch <remote> main`));
 }
 // (review L1) A judgement left unreadable with the tip missing locally names the fetch too.
 const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.branch={protected:true,protection:w.protection,commit:{sha:'e'.repeat(40)}};
 w.fail=args=>args[1]===`repos/${REPO}/compare/main...${head}`;
 const unread=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewed:head},{runner:runner(w),sleep:()=>{},localWorktree:root});
 assert.equal(status(unread,'openFindings'),'unreadable');assert.match(detail(unread,'openFindings'),/HTTP 502; the current tip e{40} of main is not in local Git.*git fetch <remote> main/);
});

// #2434: an unpushed local branch (no upstream) with open findings outside this PR and its merge target stops neither
// merge-check path nor the settlement; once its commits are in this PR, both stop and name the branch.
test('CLI: an unpushed branch\'s open findings outside the PR stop neither path; in the PR both stop by name',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-cli-unpushed-branch-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.name','test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const change=file=>{fs.writeFileSync(path.join(root,file),`${file}\n`);git('add',file);git('commit','-qm',file);return git('rev-parse','HEAD');};
 const baseSha=change('base.txt');git('switch','-q','-c','wip-topic');const wip=change('wip.txt');
 git('switch','-q','-c','feature',baseSha);const head=change('feature.txt'),common=path.join(root,'.git');
 const [review]=reviewChain([{head,mergeBase:baseSha,branch:'feature',target:root,gitDir:common,gitCommonDir:common}]);
 recordReview({commonDir:common,branch:'wip-topic',review:{dir:'/reviews/wip',targetHead:wip,files:['/reviews/wip/status.json'],
  statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0'],committedOnly:true}});
 const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:baseSha},files:w.prFiles};
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nconst REPO='o/r',MB='${baseSha}',HEAD='${head}';const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 const run=args=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main',...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 const paths=[[['--review-status',path.dirname(review.file)],'reviewEvidence'],[['--light'],'openFindings']];
 for(const [args,name] of paths){
  // --review-status passes as a whole, settlement included; the --light fixture lacks base trees, so only its item is read.
  const passed=run(args);if(name==='reviewEvidence')assert.equal(passed.status,0,passed.stderr+passed.stdout);
  assert.equal(status(JSON.parse(passed.stdout),name),'pass',passed.stdout);
 }
 // The branch now continues on top of this PR's commit: its findings may be this PR's.
 git('branch','-q','-f','wip-topic',head);
 for(const [args,name] of paths){
  const refused=run(args);assert.equal(refused.status,2,refused.stderr+refused.stdout);
  const r=JSON.parse(refused.stdout);assert.equal(status(r,name),'fail');assert.match(detail(r,name),/\(wip-topic\) has open findings and its mapping is unknown \(this PR contains its commits\)/);
 }
});

// #2399: a question another branch left on a commit now in the merge target does not stop a PR that merged that target,
// although the PR's review chain began at an older merge base (the --review-status path); a tip without it keeps the stop.
test('CLI --review-status: another branch\'s question on a merge target commit does not stop a PR whose chain base is older',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-cli-base-question-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.name','test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
 const chainBase=commit('chain base');git('switch','-q','-c','other-pr');commit('other PR');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge other PR','other-pr');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','feature',chainBase);commit('this PR');git('merge','-q','--no-ff','-m','update from main','main');
 const head=git('rev-parse','HEAD'),common=path.join(root,'.git');
 const [review]=reviewChain([{head,mergeBase:chainBase,branch:'feature',target:root,gitDir:common,gitCommonDir:common}]);
 // The proof branch reviewed main's commit, left a question and was deleted (as 93b5adf on chore/2348-base-suffix-proof).
 rememberQuestionHead(common,tip,sha256('proof question'),'proof-topic',{count:1,result:'Q1 reach?',committedOnly:true});
 const shim=baseRefOid=>{const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.baseRefOid=baseRefOid;w.branch={protected:true,protection:w.protection,commit:{sha:baseRefOid}};w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:chainBase},files:w.prFiles};
  fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}\nconst REPO='o/r',MB='${chainBase}',HEAD='${head}';const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});};
 const run=()=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main','--review-status',path.dirname(review.file)],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 shim(tip);
 const passed=run();assert.equal(passed.status,0,passed.stderr+passed.stdout);
 assert.equal(status(JSON.parse(passed.stdout),'reviewEvidence'),'pass');
 for(const baseRefOid of [chainBase,MAIN]){
  shim(baseRefOid);const refused=run();assert.equal(refused.status,2,refused.stderr+refused.stdout);
  const r=JSON.parse(refused.stdout);assert.equal(status(r,'reviewEvidence'),'fail');assert.match(detail(r,'reviewEvidence'),/review questions and its mapping is unknown/);
 }
 // The questions this PR's records select (questionRecordsInRange) read the same tip: a detached review and one under
 // this PR's own name, both of main's commit, pass with the tip and stop with the chain base.
 rememberQuestionHead(common,tip,sha256('detached question'),null,{count:1,result:'Q1 detached?',committedOnly:true});
 rememberQuestionHead(common,tip,sha256('own question'),'feature',{count:1,result:'Q1 own?',committedOnly:true});
 shim(tip);const selected=run();assert.equal(selected.status,0,selected.stderr+selected.stdout);
 shim(chainBase);assert.equal(run().status,2);
 // A question of another name on this PR's own commit keeps stopping it even with the tip (criterion 2).
 rememberQuestionHead(common,head,sha256('in-range question'),'side-topic',{count:1,result:'Q1 here?',committedOnly:true});
 shim(tip);const kept=run();assert.equal(kept.status,2,kept.stderr+kept.stdout);
 assert.match(detail(JSON.parse(kept.stdout),'reviewEvidence'),/review questions and its mapping is unknown/);
});

// #2399 review M1: the merge-check run without --review-status (openFindings) reads the same tip for the questions this
// PR's records select: a detached review and one under this PR's own name, both of main's commit, do not stop it.
test('openFindings: questions of a merge target commit do not stop a PR whose merge base is older than the tip',{skip:process.platform==='win32'},t=>{
 const root=tempDir('asc-open-base-question-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>{const p=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','main');git('config','user.name','test');git('config','user.email','test@example.invalid');git('config','commit.gpgsign','false');git('remote','add','origin',`https://github.com/${REPO}.git`);
 const commit=message=>{git('commit','--allow-empty','-qm',message);return git('rev-parse','HEAD');};
 const chainBase=commit('chain base');git('switch','-q','-c','other-pr');commit('other PR');
 git('switch','-q','main');git('merge','-q','--no-ff','-m','merge other PR','other-pr');const tip=git('rev-parse','HEAD');
 git('switch','-q','-c','feature',chainBase);commit('this PR');git('merge','-q','--no-ff','-m','update from main','main');
 const head=git('rev-parse','HEAD'),common=path.join(root,'.git');
 rememberQuestionHead(common,tip,sha256('detached question'),null,{count:1,result:'Q1 detached?',committedOnly:true});
 rememberQuestionHead(common,tip,sha256('own question'),'feature',{count:1,result:'Q1 own?',committedOnly:true});
 const check=baseRefOid=>{const w=lightWorld([['docs/guide.md']],{enabled:true});w.pr.headRefOid=head;w.pr.headRefName='feature';w.pr.baseRefOid=baseRefOid;
  w.compare[`main...${head}`]={status:'ahead',merge_base_commit:{sha:chainBase},files:w.prFiles};
  return mergeCheck({repo:REPO,pr:7,head,base:'main',light:true},{runner:runner(w),sleep:()=>{},localWorktree:root});};
 const passed=check(tip);assert.equal(status(passed,'openFindings'),'pass',detail(passed,'openFindings'));
 // Without a tip containing them, both stop it (the detached one as an unestablished relationship, as before).
 for(const baseRefOid of [chainBase,MAIN]){const r=check(baseRefOid);assert.notEqual(status(r,'openFindings'),'pass',detail(r,'openFindings'));assert.match(detail(r,'openFindings'),/recorded review questions|branch relationship cannot be established/);}
 // A question of this PR's own commit keeps stopping it even with the tip (criterion 2).
 rememberQuestionHead(common,head,sha256('in-range question'),'feature',{count:1,result:'Q1 here?',committedOnly:true});
 assert.match(detail(check(tip),'openFindings'),/recorded review questions/);
});

// #2314: a pass writes the evidence the merge hook compares; a later failure (exit 2) or argument error (exit 1) of the
// same PR removes it, and then the hook refuses `gh pr merge` bound to the same HEAD.
test('CLI: only a passed merge-check leaves the evidence that lets the merge hook through',{skip:process.platform==='win32'},t=>{
 const {root,w,result,head}=localFixture(t);
 const shim=world=>fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}
 const REPO='o/r',MB='${MB}',HEAD='${head}';
 const r=(${runner.toString()})(${JSON.stringify(world)})(process.argv.slice(2));
 process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 shim(w);
 const run=(...args)=>spawnSync(process.execPath,[cli,'merge-check',...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 const full=['--head',head,'--base','main','--reviewed',head,'--local-check',result.evidence];
 const merge=`gh pr merge 7 --repo o/r --merge --match-head-commit ${head}`;
 const hook=()=>toolDecision({session_id:'s',cwd:root,tool_name:'Bash',tool_input:{command:merge}},{env:{ASC_MERGE_GUARD:'1'}});
 assert.equal(hook()?.decision,'deny','no merge-check yet');
 const ok=run(REPO,'7',...full);
 assert.equal(ok.status,0,ok.stderr+ok.stdout);assert.equal(JSON.parse(ok.stdout).mergeEvidence.written,true);
 const written=JSON.parse(fs.readFileSync(JSON.parse(ok.stdout).mergeEvidence.path,'utf8'));
 assert.deepEqual([written.repo,written.pr,written.head,written.base,written.baseSha],[REPO,7,head,'main',MAIN]);
 assert.equal(hook(),null);
 // The repository name left out (the case seen on a real Host): an argument error, and the evidence of PR 7 is gone.
 assert.equal(run('7',...full).status,1);
 assert.match(hook()?.reason??'',/合格したmerge-checkの記録が無い[\s\S]*merge-check <owner\/repo> <PR>/);
 assert.equal(run(REPO,'7',...full).status,0);assert.equal(hook(),null);
 // review L2: an argument error that names --after-merge removes it too.
 assert.equal(run(REPO,'7','--head',head,'--base','main','--review-status','--after-merge').status,1);
 assert.equal(hook()?.decision,'deny');
 assert.equal(run(REPO,'7',...full).status,0);assert.equal(hook(),null);
 shim({...w,pr:{...w.pr,isDraft:true}});
 const failed=run(REPO,'7',...full);
 assert.equal(failed.status,2,failed.stdout);assert.equal(JSON.parse(failed.stdout).mergeEvidence.written,false);
 assert.equal(hook()?.decision,'deny');
 shim(w);
 rememberQuestionHead(path.join(root,'.git'),head);
 const question=JSON.parse(run(REPO,'7',...full).stdout);
 assert.equal(question.mergeEvidence.written,false);
 assert.match(detail(question,'openFindings'),/recorded review questions/);
 fs.rmSync(path.join(root,'.git','asc-review-open','question-heads',head));
 const other=spawnSync('git',['-C',root,'worktree','add','-q','-b','other',path.join(root,'other-worktree'),head],{encoding:'utf8'});
 assert.equal(other.status,0,other.stderr);
 const prRef=spawnSync('git',['-C',root,'update-ref',`refs/heads/${w.pr.headRefName}`,head],{encoding:'utf8'});assert.equal(prRef.status,0,prRef.stderr);
 const questionSource='a'.repeat(64),questionArgs=['--head',head,'--base','main','--light','--local-check',result.evidence];
 rememberQuestionHead(path.join(root,'.git'),head,questionSource,'other',{count:1,result:'Q1 reached?',committedOnly:true});
 for(const args of [full,questionArgs])assert.equal(status(JSON.parse(run(REPO,'7',...args).stdout),'openFindings'),'fail','an unmapped question-only branch cannot bypass the gate');
 const independentQuestion=spawnSync('git',['-C',root,'update-ref','refs/remotes/origin/other',head],{encoding:'utf8'});assert.equal(independentQuestion.status,0,independentQuestion.stderr);
 const questionUpstream=spawnSync('git',['-C',root,'branch','--set-upstream-to=origin/other','other'],{encoding:'utf8'});assert.equal(questionUpstream.status,0,questionUpstream.stderr);
 for(const args of [full,questionArgs])assert.equal(status(JSON.parse(run(REPO,'7',...args).stdout),'openFindings'),'pass','an explicitly independent question stays out of this PR');
 const forgetMapping=spawnSync('git',['-C',root,'branch','--unset-upstream','other'],{encoding:'utf8'});assert.equal(forgetMapping.status,0,forgetMapping.stderr);
 const removeRemote=spawnSync('git',['-C',root,'update-ref','-d','refs/remotes/origin/other'],{encoding:'utf8'});assert.equal(removeRemote.status,0,removeRemote.stderr);
 fs.rmSync(path.join(root,'.git','asc-review-open','question-evidence',head,`${questionSource}.json`));
 recordReview({commonDir:path.join(root,'.git'),branch:'other',review:{dir:'/reviews/other',targetHead:head,files:['/reviews/other/status.json'],
  statusSha256:['b'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 assert.equal(run(REPO,'7',...full).status,2,'a branch with unknown mapping cannot hide findings');
 const independent=spawnSync('git',['-C',root,'update-ref','refs/remotes/origin/other',head],{encoding:'utf8'});assert.equal(independent.status,0,independent.stderr);
 const otherUpstream=spawnSync('git',['-C',root,'branch','--set-upstream-to=origin/other','other'],{encoding:'utf8'});assert.equal(otherUpstream.status,0,otherUpstream.stderr);
 assert.equal(run(REPO,'7',...full).status,0,'findings on an explicitly independent branch at the same commit are independent');
 const lightArgs=['--head',head,'--base','main','--light','--local-check',result.evidence];
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 // Explicit tracking of the PR ref makes the differently named local branch relevant.
 const tracking=spawnSync('git',['-C',root,'update-ref',`refs/remotes/origin/${w.pr.headRefName}`,head],{encoding:'utf8'});assert.equal(tracking.status,0,tracking.stderr);
 const upstream=spawnSync('git',['-C',root,'branch',`--set-upstream-to=origin/${w.pr.headRefName}`,'other'],{encoding:'utf8'});assert.equal(upstream.status,0,upstream.stderr);
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'fail');
 const clear=spawnSync('git',['-C',root,'branch','--unset-upstream','other'],{encoding:'utf8'});assert.equal(clear.status,0,clear.stderr);
 const gitRef=(...args)=>{const r=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
 gitRef('branch','--set-upstream-to=origin/other','other');
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('remote','set-url','origin',`gh:${REPO}`);
 gitRef('config','url.https://github.com/.insteadOf','gh:');
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('config','--unset','url.https://github.com/.insteadOf');
 gitRef('remote','set-url','origin','https://github.com/x/r.git');
 gitRef('config',`url.https://github.com/${REPO}.git.insteadOf`,'https://github.com/x/r.git');
 assert.notEqual(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('config','--unset',`url.https://github.com/${REPO}.git.insteadOf`);
 gitRef('remote','set-url','origin',`https://github.com/${REPO}.git`);
 gitRef('remote','add','foreign','https://github.com/x/r.git');
 gitRef('update-ref',`refs/remotes/foreign/${w.pr.headRefName}`,head);
 gitRef('branch',`--set-upstream-to=foreign/${w.pr.headRefName}`,w.pr.headRefName);
 assert.notEqual(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('branch','--unset-upstream',w.pr.headRefName);
 gitRef('config',`branch.${w.pr.headRefName}.pushRemote`,'foreign');
 assert.notEqual(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('config','--unset',`branch.${w.pr.headRefName}.pushRemote`);
 gitRef('remote','set-url','--push','origin','https://github.com/x/r.git');
 assert.notEqual(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('config','--unset','remote.origin.pushurl');
 gitRef('config','--add','remote.origin.pushurl',`https://github.com/${REPO}.git`);
 gitRef('config','--add','remote.origin.pushurl','https://github.com/x/r.git');
 assert.notEqual(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('config','--unset-all','remote.origin.pushurl');
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'pass');
 gitRef('branch','--unset-upstream','other');
 gitRef('update-ref','-d',`refs/heads/${w.pr.headRefName}`);
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'fail','unknown branch names cannot drop outstanding findings');
 gitRef('update-ref',`refs/heads/${w.pr.headRefName}`,head);
 recordReview({commonDir:path.join(root,'.git'),branch:w.pr.headRefName,review:{dir:'/reviews/first',targetHead:head,files:['/reviews/first/status.json'],
  statusSha256:['a'.repeat(64)],high:0,medium:1,results:['ASC-REVIEW high=0 medium=1 low=0']}});
 const outstanding=run(REPO,'7',...full);
 assert.equal(outstanding.status,2,outstanding.stdout);
 const verdict=JSON.parse(outstanding.stdout);
 assert.equal(status(verdict,'openFindings'),'fail');
 assert.equal(verdict.mergeEvidence.written,false);
 assert.equal(status(JSON.parse(run(REPO,'7',...lightArgs).stdout),'openFindings'),'fail');
});

// #2273: GitHub's free plan answers the rulesets API of a private repository with this 403 (gh prints it with or
// without its "gh: " prefix). Such a base can have no required check, so it is read as one without any.
const PLAN_403='Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)';
const checksItem=r=>r.items.find(i=>i.name==='requiredChecks');
test('a plan-limited rulesets API counts as no required check: local evidence is still required and matched',t=>{
 const {w,check,head}=localFixture(t);
 for(const error of [PLAN_403,`gh: ${PLAN_403}`]){
  w.rulesError=error;
  const none=check({localCheck:null});
  assert.equal(checksItem(none).status,'missing',checksItem(none).detail);assert.equal(none.passed,false);
  assert.match(checksItem(none).detail,/plan/);assert.equal(status(none,'upToDate'),'pass');
  const ok=check();
  assert.equal(ok.passed,true,JSON.stringify(ok.items));assert.equal(checksItem(ok).status,'pass');assert.match(checksItem(ok).detail,/plan/);
  // Evidence of another HEAD fails.
  w.pr.headRefOid=HEAD;const other=check({head:HEAD,reviewed:HEAD});
  assert.equal(other.passed,false);assert.equal(checksItem(other).status,'fail');assert.match(checksItem(other).detail,/HEAD/);
  w.pr.headRefOid=head;
  // Not up to date: strict cannot be configured, so mergeStateStatus decides and the detail names the plan limit.
  w.compare[`main...${head}`]='diverged';
  const behind=check(),up=behind.items.find(i=>i.name==='upToDate');
  assert.equal(up.status,'info');assert.match(up.detail,/plan/);assert.equal(behind.passed,true);
  w.pr.mergeStateStatus='BEHIND';assert.equal(check().items.find(i=>i.name==='upToDate').status,'fail');
  w.pr.mergeStateStatus='CLEAN';w.compare[`main...${head}`]='ahead';
 }
});

test('a plan-limited rulesets API still requires what the branch summary shows, and other failures stay unreadable',t=>{
 const {w,check,baseSha,head}=localFixture(t);
 w.rulesError=PLAN_403;
 // Classic protection readable in the branch summary: its required checks still count.
 w.branch={protected:true,commit:{sha:baseSha},protection:{enabled:true,required_status_checks:{contexts:['ci'],checks:[]}}};
 assert.equal(checksItem(check()).status,'fail');
 w.statuses=[{context:'ci',state:'success'}];assert.equal(checksItem(check({localCheck:null})).status,'pass');
 // A strict classic setting stays required under the plan limit, even when mergeStateStatus does not say BEHIND;
 // without one, mergeStateStatus decides.
 w.compare[`main...${head}`]='diverged';w.pr.mergeStateStatus='CLEAN';
 w.classicStrict=true;assert.equal(status(check({localCheck:null}),'upToDate'),'fail');
 w.classicStrict=false;assert.equal(status(check({localCheck:null}),'upToDate'),'info');
 // A strict setting read as false does not decide either: BEHIND still fails.
 w.pr.mergeStateStatus='BEHIND';assert.equal(status(check({localCheck:null}),'upToDate'),'fail');w.pr.mergeStateStatus='CLEAN';
 delete w.classicStrict;w.compare[`main...${head}`]='ahead';
 w.statuses=[];
 w.branch={protected:true,commit:{sha:baseSha}};assert.equal(checksItem(check()).status,'unreadable');
 w.branch={protected:false,commit:{sha:baseSha}};
 w.fail=a=>a[1]==='repos/o/r/branches/main';assert.equal(checksItem(check()).status,'unreadable');delete w.fail;
 // Any other error of the rulesets API is unreadable, with or without evidence.
 for(const error of ['Resource not accessible by integration (HTTP 403)','Must have admin rights to Repository. (HTTP 403)','HTTP 404','HTTP 502',
  `${PLAN_403}\nextra`,`other: ${PLAN_403}`,'Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 404)']){
  w.rulesError=error;
  for(const opts of [{},{localCheck:null}]){
   const r=check(opts);
   assert.equal(checksItem(r).status,'unreadable',error);assert.equal(status(r,'upToDate'),'unreadable',error);assert.equal(r.passed,false);
  }
 }
 // The plan answer on a later page, after rules were read, is not a plan-limited API.
 w.rules=Array.from({length:100},()=>({type:'pull_request'}));w.rulesError=PLAN_403;w.rulesErrorPage=2;
 assert.equal(checksItem(check()).status,'unreadable');
});

test('CLI: a plan-limited base exits 0 only with matching local evidence',{skip:process.platform==='win32'},t=>{
 const {root,w,result,head}=localFixture(t);
 w.rulesError=`gh: ${PLAN_403}`;
 fs.writeFileSync(path.join(root,'gh'),`#!${process.execPath}
 const REPO='o/r',MB='${MB}',HEAD='${head}';
 const r=(${runner.toString()})(${JSON.stringify(w)})(process.argv.slice(2));
 process.stdout.write(r.stdout);process.stderr.write(r.stderr);process.exitCode=r.status;`,{mode:0o755});
 const exec=(...args)=>spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',head,'--base','main','--reviewed',head,...args],{encoding:'utf8',env:{...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`},cwd:root});
 const ok=exec('--local-check',result.evidence);
 assert.equal(ok.status,0,ok.stderr+ok.stdout);
 const none=exec();assert.equal(none.status,2,none.stderr);
 assert.equal(JSON.parse(none.stdout).items.find(i=>i.name==='requiredChecks').status,'missing');
});

// #2313: a first review recorded before status.gitDir (and not under <git-dir>/asc-review/) names no Git directory: the
// evidence still passes, and its detail says the worktree's identity was not checked; a record with gitDir says nothing.
test('#2313 (merge-check:266): an older first review without gitDir passes with the note that the worktree identity is unchecked',()=>{
 const old=withEvidence(evidenceWorld(),reviewChain([{head:REVIEWED,high:1,low:1},{low:2}]));
 assert.equal(status(old,'reviewEvidence'),'pass',detail(old,'reviewEvidence'));
 assert.match(detail(old,'reviewEvidence'),/\n古い記録のため、worktreeの同一性は未照合（初回のstatus\.jsonにgitDirが無い）$/);
 const entries=reviewChain([{head:REVIEWED,high:1,low:1},{low:2}]);
 entries[0].status.gitDir=fs.realpathSync(spawnSync('git',['-C',TARGET,'rev-parse','--absolute-git-dir'],{encoding:'utf8'}).stdout.trim());
 const fresh=withEvidence(evidenceWorld(),entries);
 assert.equal(status(fresh,'reviewEvidence'),'pass',detail(fresh,'reviewEvidence'));
 assert.doesNotMatch(detail(fresh,'reviewEvidence'),/古い記録/);
});

// Local Git and normal synthetic review/merge-check records only; no remote is contacted.
// #2466: the pass files of PR 8 (each pass has a file of its own; one per PR before #2437).
const passesOf8=common=>{try{return fs.readdirSync(path.join(common,'asc-merge-check')).filter(name=>/^o__r__8(?:__.+)?\.json$/.test(name));}catch{return [];}};
function reviewedBaseFixture(t,{recheck=false,legacy=null,twoHashes=false}={}){
 const root=tempDir('asc-reviewed-base-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull,GIT_AUTHOR_NAME:'fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid'};
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,'-c','core.hooksPath='+os.devNull,'-c','commit.gpgsign=false',...args],{encoding:'utf8',env});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-q','-b','main');git('remote','add','origin',`https://github.com/${REPO}.git`);fs.writeFileSync(path.join(repo,'base.txt'),'base\n');git('add','.');git('commit','-qm','base');const before=git('rev-parse','HEAD'),common=path.join(repo,'.git');
 git('checkout','-qb','base-change');fs.appendFileSync(path.join(repo,'base.txt'),'reviewed base change\n');git('commit','-qam','base change');const firstHead=git('rev-parse','HEAD');
 if(recheck){fs.appendFileSync(path.join(repo,'base.txt'),'remediation\n');git('commit','-qam','base remediation');}
 const baseHead=git('rev-parse','HEAD');git('checkout','-q','main');git('merge','--no-ff','-qm','reviewed base merge','base-change');const advanced=git('rev-parse','HEAD');
 git('checkout','-qb','feature',before);fs.writeFileSync(path.join(repo,'work.txt'),'work\n');git('add','.');git('commit','-qm','work');const oldHead=git('rev-parse','HEAD');git('merge','--no-ff','-qm','take reviewed base','main');const head=git('rev-parse','HEAD');
 const metadata={target:repo,gitDir:common,gitCommonDir:common,changedPaths:1};
 const auxSpec={...metadata,branch:'base-change',head:firstHead,mergeBase:before,covered:['base.txt'],...(recheck?{medium:1}:{})};
 const auxiliary=reviewChain(recheck?[auxSpec,{...auxSpec,head:baseHead,mergeBase:firstHead,medium:0}]:[auxSpec]);
 const old=reviewChain([{...metadata,branch:'feature',head:oldHead,mergeBase:before,covered:['work.txt'],medium:1,...(legacy==='part'?{paths:['work.txt'],split:{id:'a'.repeat(64),index:1,count:2,scopePaths:1,scopeSha256:sha256('work.txt'),maxBytes:12000}}:{})},...(twoHashes?[{...metadata,branch:'feature',head:oldHead,mergeBase:before,covered:['work.txt'],medium:0,round:0,kind:'initial',previous:[]}]:[])]);
 if(legacy){const dir=path.join(common,'asc-review','001','review',...(legacy==='part'?['part-01']:[]));fs.mkdirSync(dir,{recursive:true});for(const name of ['status.json','result.txt'])fs.copyFileSync(path.join(path.dirname(old[0].file),name),path.join(dir,name));old[0].file=path.join(dir,'status.json');}
 const owed={dir:path.dirname(old[0].file),files:old.map(entry=>entry.file),statusSha256:old.map(entry=>entry.statusSha256),high:0,medium:1,results:old.map(entry=>entry.result),scopeBase:before,targetHead:oldHead,branch:'feature',committedOnly:true};
 const current=reviewChain([{...metadata,branch:'feature',head,mergeBase:advanced,covered:['work.txt']}]);
 current[0].status.review.carried={statusSha256:owed.statusSha256,high:0,medium:1,...(legacy?{files:owed.files,results:owed.results}:{})};const currentBytes=JSON.stringify(current[0].status);fs.writeFileSync(current[0].file,currentBytes);current[0].statusSha256=sha256(currentBytes);
 const w=evidenceWorld();Object.assign(w.pr,{headRefOid:baseHead,headRefName:'base-change',baseRefOid:before});w.compare[`main...${auxiliary[0].status.targetHead}`]={status:'ahead',files:[],merge_base_commit:{sha:before}};
 w.compare[`main...${baseHead}`]={status:'ahead',files:[],merge_base_commit:{sha:before}};
 if(recheck)w.compare[`${firstHead}...${baseHead}`]={status:'ahead',files:[],merge_base_commit:{sha:firstHead}};
 const auxiliaryCheck=mergeCheck({repo:REPO,pr:7,head:baseHead,base:'main',reviewStatus:auxiliary},{runner:runner(w),readOpen:()=>null,sleep:()=>{}});assert.equal(auxiliaryCheck.passed,true,JSON.stringify(auxiliaryCheck));
 const saved=writeEvidence(auxiliaryCheck,{cwd:repo,reviewStatus:auxiliary});assert.equal(typeof saved.reviewSettlement,'string');
 const baseReviews=[{receipt:saved.reviewSettlement,reviewStatus:auxiliary.map(entry=>entry.file)}];
 if(!legacy)recordReview({commonDir:common,branch:'feature',review:owed});
 Object.assign(w.pr,{number:8,headRefOid:head,headRefName:'feature',baseRefOid:advanced});w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:advanced}};
 const merged={number:7,state:'closed',merged:true,merged_at:'2026-12-20T00:00:00Z',merge_commit_sha:advanced,base:{ref:'main',repo:{full_name:REPO}},head:{ref:'base-change',sha:baseHead,repo:{full_name:REPO}}};
 const owedReviews=[owed],mergedPRs={7:merged},normal=runner(w),run=(paths,overrides={})=>mergeCheck({repo:REPO,pr:8,head,base:'main',reviewStatus:current,...overrides,...(paths?{baseReviews:paths}:{})},{runner:args=>{const number=/^repos\/o\/r\/pulls\/(\d+)$/.exec(args[1])?.[1];return number&&mergedPRs[number]?{status:0,stdout:JSON.stringify(mergedPRs[number]),stderr:''}:normal(args[1].startsWith(`repos/${REPO}/pulls/8/commits`)?[args[0],args[1].replace('/pulls/8/','/pulls/7/')]:args);},readOpen:()=>({...owed,entries:owedReviews}),sleep:()=>{}});
 return {root,repo,git,common,before,advanced,baseHead,head,oldHead,auxiliary,current,owed,owedReviews,merged,mergedPRs,w,baseReviews,auxiliaryCheck,run};
}

// A suffix has an independent initial review of real synthetic Git objects, with its original output outside the worktree.
async function reviewedBaseSuffixFixture(t,{binary=false,gitlink=false,split=false,offFirstParent=false}={}){
 const f=reviewedBaseFixture(t),{reviewDiff}=await import('../src/host-session.mjs');
 f.git('checkout','-q','main');fs.appendFileSync(path.join(f.repo,'base.txt'),'additional base change\n');
 if(binary){fs.writeFileSync(path.join(f.repo,'binary.dat'),Buffer.from([0,1,2]));f.git('add','binary.dat');}
 if(gitlink)f.git('update-index','--add','--cacheinfo',`160000,${f.advanced},module`);
 if(split){fs.writeFileSync(path.join(f.repo,'other.txt'),'another base change\n');f.git('add','other.txt');}
 f.git('add','base.txt');f.git('commit','-qm','additional base change');
 if(offFirstParent){
  f.git('checkout','-qb','side',f.before);fs.writeFileSync(path.join(f.repo,'side.txt'),'additional side change\n');f.git('add','side.txt');f.git('commit','-qm','side');f.git('merge','--no-ff','-qm','merge earlier base as second parent',f.advanced);
  f.git('branch','-f','main','HEAD');f.git('checkout','-q','main');
 }
 const head=f.git('rev-parse','HEAD');if(gitlink)assert.match(f.git('ls-tree',head,'module'),/^160000 commit /);
 const proof=path.join(f.root,'proof');f.git('worktree','add','-qb','base-proof',proof,head);
 const gitDir=fs.realpathSync(spawnSync('git',['-C',proof,'rev-parse','--absolute-git-dir'],{encoding:'utf8'}).stdout.trim());
 const slices=split?['base.txt','other.txt']:[null];
 const suffixEntries=reviewChain(slices.map(file=>({target:proof,gitDir,gitCommonDir:f.common,branch:'base-proof',head,mergeBase:f.advanced,covered:file?[file]:['base.txt'],changedPaths:slices.length,kind:'initial',round:0,result:'No findings\nASC-REVIEW high=0 medium=0 low=0 question=0\n'})));
 const writeEntry=entry=>{const bytes=JSON.stringify(entry.status);fs.writeFileSync(entry.file,bytes);entry.statusSha256=sha256(bytes);};
 for(const [index,entry] of suffixEntries.entries()){
  entry.status.reviewLedger=true;
  const diff=reviewDiff({targetDirectory:proof,targetHead:head,base:f.advanced,paths:slices[index]?[`:(literal)${slices[index]}`]:[]});entry.status.diff=diff.record;
  writeEntry(entry);fs.writeFileSync(path.join(path.dirname(entry.file),'diff.patch'),diff.text);
 }
 const suffix=suffixEntries[0],write=()=>writeEntry(suffix),patch=path.join(path.dirname(suffix.file),'diff.patch');
 f.git('checkout','-q','feature');f.git('merge','--no-ff','-qm','take additional base','main');const primaryHead=f.git('rev-parse','HEAD');
 Object.assign(f.current[0].status,{targetHead:primaryHead});f.current[0].status.diff.mergeBase=head;
 const primaryBytes=JSON.stringify(f.current[0].status);fs.writeFileSync(f.current[0].file,primaryBytes);f.current[0].statusSha256=sha256(primaryBytes);
 Object.assign(f.w.pr,{headRefOid:primaryHead,baseRefOid:head});f.w.compare[`main...${primaryHead}`]={status:'ahead',files:[],merge_base_commit:{sha:head}};
 const check=(paths=suffixEntries.map(entry=>entry.file))=>f.run(f.baseReviews,{head:primaryHead,baseReviewSuffix:paths});
 return {...f,proof,suffix,suffixEntries,patch,write,head,primaryHead,check};
}

test('reviewed base suffix verifies one exact gap and survives removal of its dedicated worktree',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs'),f=await reviewedBaseSuffixFixture(t);
 // #2432: the gap is a first-parent advance of the base without the branch's work, so Git history alone now covers it.
 assert.equal(f.check(null).passed,true,'the formal prefix plus a first-parent base advance covers the gap');
 const result=f.check();assert.equal(result.passed,true,JSON.stringify(result));
 assert.equal(result.items.find(item=>item.name==='reviewEvidence').baseReviewSuffix.head,f.head);
 assert.equal(readLedger(f.repo,['feature']).length,1,'a check does not retire the earlier finding');
 result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:f.current});assert(result.mergeEvidence.reviewSettlement);
 // #2510 (CodeRabbit on 2793ae7ac, Architecture): a pass that depends on a finding settled by a decision of the decision
 // owner does not resolve the record that raised it before the merge (the decision can be revoked after it). The
 // settlement still succeeds (review M1 on 076171132: --review-base requires it), and the record stays open.
 const evidence=result.items.find(item=>item.name==='reviewEvidence');evidence.settledFindings=[{id:`f-${f.owed.statusSha256[0]}-M1`,question:'r0-Q1',decision:'対象外'}];
 assert.equal(settleVerifiedReview(result,f.current),true);assert.equal(readLedger(f.repo,['feature']).length,1,'the record that raised the decided finding stays open');
 // A settled finding of another review keeps nothing of this one open.
 evidence.settledFindings=[{id:`f-${'0'.repeat(64)}-M1`,question:'r0-Q1',decision:'対象外'}];
 assert.equal(settleVerifiedReview(result,f.current),true);
 assert.equal(readLedger(f.repo,['feature']).length,0);
 f.git('worktree','remove',f.proof);assert.equal(readLedger(f.repo,['feature']).length,0,'removed review checkout leaves genuine retained scope evidence');
 assert.equal(f.check().passed,false,'new suffix submission requires its original live checkout');
 for(const file of [f.suffix.file,path.join(path.dirname(f.suffix.file),'result.txt'),f.patch]){
  const original=fs.readFileSync(file);fs.rmSync(file);assert.equal(readLedger(f.repo,['feature']).length,1,'lost suffix evidence must retain the prior finding');
  fs.writeFileSync(file,Buffer.concat([original,Buffer.from('changed')]));assert.equal(readLedger(f.repo,['feature']).length,1,'altered suffix evidence must retain the prior finding');
  fs.writeFileSync(file,original);assert.equal(readLedger(f.repo,['feature']).length,0);
 }
});

test('reviewed base suffix refuses incomplete, changed, unrelated, or shorter evidence',async t=>{
 const f=await reviewedBaseSuffixFixture(t),original=JSON.stringify(f.suffix.status);
 const reject=()=>{f.write();assert.equal(f.check().passed,false);assert.equal(readLedger(f.repo,['feature']).length,1);f.suffix.status=JSON.parse(original);f.write();};
 f.suffix.status.status='running';reject();
 f.suffix.status.reviewLedger=false;reject();
 f.suffix.status.branch='wrong-branch';reject();
 f.suffix.status.branch=null;reject();
 fs.writeFileSync(path.join(f.proof,'unreviewed.txt'),'unreviewed');assert.equal(f.check().passed,false,'initial admission requires a clean checkout');fs.rmSync(path.join(f.proof,'unreviewed.txt'));
 f.suffix.status.gitCommonDir=path.dirname(f.common);reject();
 f.suffix.status.diff.baseCommit=f.before;reject();
 f.suffix.status.diff.mergeBase=f.before;reject();
 f.suffix.status.targetHead=f.advanced;reject();
 f.suffix.status.review.worktree.untracked=1;reject();
 f.suffix.status.diff.coveredPathList=[];f.suffix.status.diff.changedPaths=0;f.suffix.status.diff.changedPathsSha256=sha256('');reject();
 const patch=fs.readFileSync(f.patch);fs.writeFileSync(f.patch,'changed');f.suffix.status.diff.sha256=sha256('changed');f.suffix.status.diff.bytes=7;reject();fs.writeFileSync(f.patch,patch);
 assert.equal(f.check().passed,true,'restored original evidence is valid');
 f.git('replace',f.head,f.advanced);assert.equal(f.check().passed,true,'replacement objects cannot change the immutable evidence');f.git('replace','-d',f.head);
});

test('reviewed base suffix rejects a range that reaches the prefix only through a second parent',async t=>{
 const f=await reviewedBaseSuffixFixture(t,{offFirstParent:true});
 const result=f.check();assert.equal(result.passed,false);assert.match(detail(result,'reviewEvidence'),/first-parent/);assert.equal(readLedger(f.repo,['feature']).length,1);
});

test('reviewed base suffix refuses a valid review result with outstanding findings or questions',async t=>{
 const f=await reviewedBaseSuffixFixture(t),resultFile=path.join(path.dirname(f.suffix.file),'result.txt');
 for(const result of ['M1 fixture finding\nASC-REVIEW high=0 medium=1 low=0 question=0\n','## ASC questions\nQ1 Fixture question\nASC-REVIEW high=0 medium=0 low=0 question=1\n']){
  fs.writeFileSync(resultFile,result);f.suffix.status.review.resultSha256=sha256(result);f.suffix.status.review.verdict=parseVerdict(result);f.write();
  assert.equal(f.check().passed,false);assert.equal(readLedger(f.repo,['feature']).length,1);
 }
});

test('reviewed base suffix requires the complete path coverage of every review part',async t=>{
 const f=await reviewedBaseSuffixFixture(t,{split:true});
 assert.equal(f.check([f.suffix.file]).passed,false,'one part omits a real changed path');
 assert.equal(f.check().passed,true,'the complete independent initial group covers both actual paths');
 assert.equal(f.check([f.suffix.file,f.suffix.file]).passed,false,'duplicating one part cannot fill the missing scope');
});

test('reviewed base suffix accepts a fully reviewed remediation and explicitly resolved prior question only',async t=>{
 const f=await reviewedBaseSuffixFixture(t),{reviewDiff}=await import('../src/host-session.mjs');
 const initialResult='M1 fixture finding\n## ASC questions\nQ1 Fixture question\nASC-REVIEW high=0 medium=1 low=0 question=1\n';
 fs.writeFileSync(path.join(path.dirname(f.suffix.file),'result.txt'),initialResult);f.suffix.status.review.resultSha256=sha256(initialResult);f.suffix.status.review.verdict=parseVerdict(initialResult);f.suffix.result=initialResult;f.write();
 suffixQuestion(f,f.suffix);recordReview({commonDir:f.common,branch:'base-proof',review:{dir:path.dirname(f.suffix.file),files:[f.suffix.file],statusSha256:[f.suffix.statusSha256],targetHead:f.head,scopeBase:f.advanced,committedOnly:true,high:0,medium:1,results:[initialResult]}});
 assert.equal(f.check().passed,false,'initial findings remain open');
 f.git('checkout','-q','main');fs.appendFileSync(path.join(f.repo,'base.txt'),'remediation\n');fs.writeFileSync(path.join(f.repo,'another.txt'),'related change\n');f.git('add','.');f.git('commit','-qm','base remediation');const next=f.git('rev-parse','HEAD');
 const advanced=spawnSync('git',['-C',f.proof,'merge','--ff-only',next],{encoding:'utf8'});assert.equal(advanced.status,0,advanced.stderr);
 const result='## ASC findings\n- M1: resolved\nASC-REVIEW high=0 medium=0 low=0 question=0\n',previous=[{statusSha256:f.suffix.statusSha256,targetHead:f.head,outputDir:path.dirname(f.suffix.file)}],questions=[{id:'r0-Q1',statusSha256:f.suffix.statusSha256,question:1}];
 const recheck=reviewChain([{target:f.proof,gitDir:f.suffix.status.gitDir,gitCommonDir:f.common,branch:'base-proof',head:next,mergeBase:f.head,kind:'remediation',round:1,previous,inScopeRaw:questions,result}])[0];
 recheck.status.reviewLedger=true;
 const diff=reviewDiff({targetDirectory:f.proof,targetHead:next,base:f.head});recheck.status.diff=diff.record;
 const patch=path.join(path.dirname(recheck.file),'diff.patch'),resultFile=path.join(path.dirname(recheck.file),'result.txt');
 fs.writeFileSync(patch,diff.text);
 const write=()=>{const bytes=JSON.stringify(recheck.status);fs.writeFileSync(recheck.file,bytes);recheck.statusSha256=sha256(bytes);};write();const original=JSON.stringify(recheck.status),originalResult=fs.readFileSync(resultFile);
 f.git('checkout','-q','feature');f.git('merge','--no-ff','-qm','take remediated base','main');const primaryHead=f.git('rev-parse','HEAD');
 Object.assign(f.current[0].status,{targetHead:primaryHead});f.current[0].status.diff.mergeBase=next;
 const primaryBytes=JSON.stringify(f.current[0].status);fs.writeFileSync(f.current[0].file,primaryBytes);f.current[0].statusSha256=sha256(primaryBytes);
 Object.assign(f.w.pr,{headRefOid:primaryHead,baseRefOid:next});f.w.compare[`main...${primaryHead}`]={status:'ahead',files:[],merge_base_commit:{sha:next}};
 const check=()=>f.run(f.baseReviews,{head:primaryHead,baseReviewSuffix:[f.suffix.file,recheck.file]});
 const good=check();assert.equal(good.passed,true,JSON.stringify(good));
 delete recheck.status.review.inScopeQuestions;fs.writeFileSync(resultFile,result);recheck.status.review.resultSha256=sha256(result);write();assert.equal(check().passed,false,'a silent question is still unresolved');
 recheck.status=JSON.parse(original);fs.writeFileSync(resultFile,originalResult);write();
 const partial=reviewDiff({targetDirectory:f.proof,targetHead:next,base:f.head,paths:[':(literal)base.txt']});recheck.status.diff=partial.record;fs.writeFileSync(patch,partial.text);write();assert.equal(check().passed,false,'a normal scoped re-check cannot establish an unreviewed base path');
 recheck.status=JSON.parse(original);fs.writeFileSync(patch,diff.text);write();const restored=check();assert.equal(restored.passed,true,'the full restored chain remains usable');
 assert.equal(readLedger(f.repo,['base-proof']).length,1,'checking the primary scope never retires the proof branch finding itself');
 // As in host-session, record the suffix's own genuine re-check before the primary's branch mapping accepts it.
 const {removeSuperseded}=await import('../src/review-ledger.mjs');removeSuperseded({commonDir:f.common,branch:'base-proof',supersedes:[f.suffix.statusSha256],proof:loadReviewStatus([f.suffix.file,recheck.file])});assert.equal(readLedger(f.repo,['base-proof']).length,0);
 const {settleVerifiedReview}=await import('../src/host-session.mjs');restored.mergeEvidence=writeEvidence(restored,{cwd:f.repo,reviewStatus:f.current});assert(restored.mergeEvidence.reviewSettlement);assert.equal(settleVerifiedReview(restored,f.current),true);
 f.git('worktree','remove',f.proof);assert.equal(readLedger(f.repo,['feature']).length,0,'the full retained re-check chain survives cleanup');
 const bytes=fs.readFileSync(f.patch);fs.rmSync(f.patch);assert.equal(readLedger(f.repo,['feature']).length,1,'the first review must remain verifiable too');fs.writeFileSync(f.patch,bytes);assert.equal(readLedger(f.repo,['feature']).length,0);
});

function suffixQuestion(f,entry){
 rememberQuestionHead(f.common,entry.status.targetHead,entry.statusSha256,'base-proof',{count:entry.status.review.verdict.question,result:fs.readFileSync(path.join(path.dirname(entry.file),'result.txt'),'utf8'),committedOnly:true,raisedAt:entry.status.finishedAt});
}
function anotherSuffixReview(f,result){
 const entry=reviewChain([{target:f.proof,gitDir:f.suffix.status.gitDir,gitCommonDir:f.common,branch:'base-proof',head:f.head,mergeBase:f.advanced,covered:['base.txt'],changedPaths:1,result}])[0];
 entry.status.reviewLedger=true;entry.status.diff=f.suffix.status.diff;
 const bytes=JSON.stringify(entry.status);fs.writeFileSync(entry.file,bytes);entry.statusSha256=sha256(bytes);fs.copyFileSync(f.patch,path.join(path.dirname(entry.file),'diff.patch'));return entry;
}

test('reviewed base suffix requires every saved question of its proof branch, including on retained reads',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs'),f=await reviewedBaseSuffixFixture(t);
 rememberQuestionHead(f.common,f.head,sha256('different branch fixture'),'unrelated-proof',{count:1,result:'Q1 Unrelated question',committedOnly:true});
 const result=f.check();assert.equal(result.passed,true,'a different named branch is not part of the proof branch');result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:f.current});assert(settleVerifiedReview(result,f.current));
 const later=anotherSuffixReview(f,'## ASC questions\nQ1 Later independent question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');suffixQuestion(f,later);
 assert.equal(f.check().passed,false,'an otherwise complete clean chain omits the later saved question');
 f.git('worktree','remove',f.proof);assert.equal(readLedger(f.repo,['feature']).length,1,'the retained settlement cannot hide the later question');
 fs.rmSync(later.file);assert.equal(readLedger(f.repo,['feature']).length,1,'the missing original question evidence cannot establish resolution');
});

test('reviewed base suffix requires every open High or Medium of its proof branch',async t=>{
 const f=await reviewedBaseSuffixFixture(t),later=anotherSuffixReview(f,'M1 Independent finding\nASC-REVIEW high=0 medium=1 low=0 question=0\n');
 recordReview({commonDir:f.common,branch:'base-proof',review:{dir:path.dirname(later.file),files:[later.file],statusSha256:[later.statusSha256],targetHead:f.head,scopeBase:f.advanced,committedOnly:true,high:0,medium:1,results:[later.result]}});
 assert.equal(f.check().passed,false,'the submitted clean chain does not cover this open finding');
});

async function suffixQuestionRecheck(t,{child=false,medium=0}={}){
 const f=await reviewedBaseSuffixFixture(t),{reviewDiff}=await import('../src/host-session.mjs');
 const initialResult=`${medium?'M1 Fixture finding\n':''}## ASC questions\nQ1 Fixture question\nASC-REVIEW high=0 medium=${medium} low=0 question=1\n`;
 fs.writeFileSync(path.join(path.dirname(f.suffix.file),'result.txt'),initialResult);f.suffix.status.review.resultSha256=sha256(initialResult);f.suffix.status.review.verdict=parseVerdict(initialResult);f.suffix.result=initialResult;f.write();suffixQuestion(f,f.suffix);
 let next=f.head,primaryHead=f.primaryHead;
 if(child){
  f.git('checkout','-q','main');f.git('commit','--allow-empty','-qm','empty base documentation marker');next=f.git('rev-parse','HEAD');
  const advanced=spawnSync('git',['-C',f.proof,'merge','--ff-only',next],{encoding:'utf8'});assert.equal(advanced.status,0,advanced.stderr);
  f.git('checkout','-q','feature');f.git('merge','--no-ff','-qm','take empty base marker','main');primaryHead=f.git('rev-parse','HEAD');
  f.current[0].status.targetHead=primaryHead;f.current[0].status.diff.mergeBase=next;
  const bytes=JSON.stringify(f.current[0].status);fs.writeFileSync(f.current[0].file,bytes);f.current[0].statusSha256=sha256(bytes);
  Object.assign(f.w.pr,{headRefOid:primaryHead,baseRefOid:next});f.w.compare[`main...${primaryHead}`]={status:'ahead',files:[],merge_base_commit:{sha:next}};
 }
 const previous=[{statusSha256:f.suffix.statusSha256,targetHead:f.head,outputDir:path.dirname(f.suffix.file)}],questions=[{id:'r0-Q1',statusSha256:f.suffix.statusSha256,question:1}],result='ASC-REVIEW high=0 medium=0 low=0 question=0\n';
 const recheck=reviewChain([{target:f.proof,gitDir:f.suffix.status.gitDir,gitCommonDir:f.common,branch:'base-proof',head:next,mergeBase:f.head,kind:'remediation',round:1,previous,inScopeRaw:questions,result}])[0];
 recheck.status.reviewLedger=true;const diff=reviewDiff({targetDirectory:f.proof,targetHead:next,base:f.head});assert.equal(diff.record.changedPaths,0);recheck.status.diff=diff.record;
 const patch=path.join(path.dirname(recheck.file),'diff.patch'),resultFile=path.join(path.dirname(recheck.file),'result.txt');fs.writeFileSync(patch,diff.text);
 const write=()=>{const bytes=JSON.stringify(recheck.status);fs.writeFileSync(recheck.file,bytes);recheck.statusSha256=sha256(bytes);};write();
 const check=()=>f.run(f.baseReviews,{head:primaryHead,baseReviewSuffix:[f.suffix.file,recheck.file]});
 return {...f,recheck,patch,resultFile,write,check};
}

test('reviewed base suffix accepts only verified question resolution with an exact empty diff',async t=>{
 for(const child of [false,true]){
  const f=await suffixQuestionRecheck(t,{child}),original=JSON.stringify(f.recheck.status),originalResult=fs.readFileSync(f.resultFile);
  const result=f.check();assert.equal(result.passed,true,JSON.stringify(result));
  delete f.recheck.status.review.inScopeQuestions;const silent='ASC-REVIEW high=0 medium=0 low=0 question=0\n';fs.writeFileSync(f.resultFile,silent);f.recheck.status.review.resultSha256=sha256(silent);f.write();assert.equal(f.check().passed,false,'an empty diff may not silently close the earlier question');
  f.recheck.status=JSON.parse(original);fs.writeFileSync(f.resultFile,originalResult);f.write();const bytes=fs.readFileSync(f.patch);fs.writeFileSync(f.patch,'invalid');assert.equal(f.check().passed,false,'an empty diff still requires authentic patch bytes');fs.writeFileSync(f.patch,bytes);assert.equal(f.check().passed,true);
 }
});

test('reviewed base suffix cannot close a High or Medium through a question-only empty review',async t=>{
 const f=await suffixQuestionRecheck(t,{medium:1});assert.equal(f.check().passed,false);
});

test('reviewed base suffix rejects a question ledger publication during proof validation',async t=>{
 const f=await suffixQuestionRecheck(t),later=anotherSuffixReview(f,'## ASC questions\nQ1 Concurrent question\nASC-REVIEW high=0 medium=0 low=0 question=1\n');
 const originalFile=path.join(f.common,'asc-review-open','question-evidence',f.head,f.suffix.statusSha256+'.json');
 assert.equal(f.check().passed,true);
 const read=fs.readFileSync;let published=false;
 fs.readFileSync=(file,...args)=>{
  const result=read(file,...args);
  if(!published&&typeof file==='string'&&path.resolve(file)===path.resolve(originalFile)){published=true;suffixQuestion(f,later);}
  return result;
 };
 try{assert.equal(f.check().passed,false);assert.equal(published,true);}finally{fs.readFileSync=read;}
});

test('reviewed base suffix never substitutes a text review for binary or gitlink content',async t=>{
 for(const options of [{binary:true},{gitlink:true}]){
  const f=await reviewedBaseSuffixFixture(t,options);
  const result=f.check();assert.equal(result.passed,false,JSON.stringify(options));assert.match(detail(result,'reviewEvidence'),/binary or submodule changes/);assert.equal(readLedger(f.repo,['feature']).length,1);
 }
});

// #2675 (4): GitHub names the PR's head repository in its own letter case; the same repository named in another case
// is the same repository for the reviewed base coverage, and another repository is still refused.
test('#2675: reviewed base coverage takes the head repository named in another letter case as the same repository',t=>{
 const f=reviewedBaseFixture(t),same=/reviewed base coverage requires the same PR repository/;
 for(const name of [REPO.toUpperCase(),REPO.replace(/^./,c=>c.toUpperCase())]){
  // (review r0-Q1) The merged PR of the base review is read with GitHub's spelling too (review-ledger.mjs).
  f.w.pr.headRepository={nameWithOwner:name};f.merged.base.repo.full_name=name;f.merged.head.repo.full_name=name;
  const result=f.run(f.baseReviews);
  assert.doesNotMatch(String(result.items.find(item=>item.name==='reviewEvidence')?.detail),same,name);
  assert.equal(result.passed,true,`${name}: ${JSON.stringify(result.items.filter(item=>item.status!=='pass'))}`);
 }
 f.w.pr.headRepository={nameWithOwner:REPO};f.merged.base.repo.full_name='o/other';
 assert.equal(f.run(f.baseReviews).passed,false,'a merged PR of another repository');
 f.w.pr.headRepository={nameWithOwner:'o/other'};f.merged.base.repo.full_name=REPO;
 assert.equal(f.run(f.baseReviews).passed,false,'another repository');
});
test('reviewed base coverage preserves old debt and accepts the two adjacent formal review shapes',t=>{
 for(const recheck of [false,true]){
  // #2432: a first-parent base advance is proved from Git history, so the proof is no longer required for this shape.
  const f=reviewedBaseFixture(t,{recheck}),unproved=f.run();assert.equal(unproved.passed,true,JSON.stringify(unproved));
  assert.equal(unproved.items.find(item=>item.name==='reviewEvidence').baseReviews,undefined,'no proof is reported when none was given');
  assert.equal(readLedger(f.repo,['feature']).length,1,'the unattested ledger readers still keep the earlier open record');
  const result=f.run(f.baseReviews);assert.equal(result.passed,true,JSON.stringify(result));
  assert.equal(result.items.find(item=>item.name==='reviewEvidence').baseReviews.length,1);
  assert.equal(readLedger(f.repo,['feature'])[0].high,0);assert.equal(readLedger(f.repo,['feature'])[0].medium,1,'checking never deletes or settles old debt');
 }
});

test('reviewed base coverage refuses unknown, altered, nonmerged and discontinuous evidence',t=>{
 const f=reviewedBaseFixture(t),reject=label=>{const result=f.run(f.baseReviews);assert.equal(result.passed,false,label);assert.notEqual(status(result,'reviewEvidence'),'pass',label);};
 for(const [label,change] of [
  ['not merged',m=>m.merged=false],['still open',m=>m.state='open'],['another PR',m=>m.number=99],
  ['another head',m=>m.head.sha=f.oldHead],['another head repository',m=>m.head.repo.full_name='other/r'],
  ['another base repository',m=>m.base.repo.full_name='other/r'],['another base branch',m=>m.base.ref='other'],
  ['another head branch',m=>m.head.ref='feature'],['unknown merge',m=>m.merge_commit_sha='1'.repeat(40)],
  ['single-parent commit',m=>m.merge_commit_sha=f.baseHead],['missing merge time',m=>m.merged_at=null],
 ]){
  const before=structuredClone(f.merged);change(f.merged);reject(label);Object.assign(f.merged,before);
 }
 const tree=f.git('rev-parse',`${f.baseHead}^{tree}`),badTree=f.git('rev-parse',`${f.before}^{tree}`),merge=f.merged.merge_commit_sha;
 for(const [label,commit] of [
  ['different tree',f.git('commit-tree',badTree,'-p',f.before,'-p',f.baseHead,'-m','different tree')],
  ['reversed parents',f.git('commit-tree',tree,'-p',f.baseHead,'-p',f.before,'-m','reversed parents')],
 ]){f.merged.merge_commit_sha=commit;reject(label);}f.merged.merge_commit_sha=merge;
 const files=[f.auxiliary[0].file,path.join(path.dirname(f.auxiliary[0].file),'result.txt'),path.join(f.common,'asc-merge-check','review-settlements',f.baseReviews[0].receipt+'.json')];
 for(const file of files){
  const bytes=fs.readFileSync(file);fs.writeFileSync(file,Buffer.concat([bytes,Buffer.from('\nchanged')]));reject('altered '+path.basename(file));fs.writeFileSync(file,bytes);
  fs.renameSync(file,file+'.missing');reject('missing '+path.basename(file));fs.renameSync(file+'.missing',file);
 }
 const currentBytes=fs.readFileSync(f.current[0].file),carried=f.current[0].status.review.carried;
 delete f.current[0].status.review.carried;fs.writeFileSync(f.current[0].file,JSON.stringify(f.current[0].status));f.current[0].statusSha256=sha256(fs.readFileSync(f.current[0].file));reject('old findings were not carried');
 f.current[0].status.review.carried=carried;fs.writeFileSync(f.current[0].file,currentBytes);f.current[0].statusSha256=sha256(currentBytes);
 f.git('remote','set-url','origin','https://github.com/other/r.git');reject('different local repository identity');f.git('remote','set-url','origin',`https://github.com/${REPO}.git`);
 assert.equal(f.run([...f.baseReviews,...f.baseReviews]).passed,false,'duplicate intervals');
 const extra=writeEvidence(f.auxiliaryCheck,{cwd:f.repo,reviewStatus:f.auxiliary,now:Date.now()+1});
 assert.equal(f.run([...f.baseReviews,{receipt:extra.reviewSettlement,reviewStatus:f.auxiliary.map(entry=>entry.file)}]).passed,false,'individually valid intervals do not form a continuous range');
 assert.equal(f.run(f.baseReviews).passed,true,'restored exact evidence remains valid');assert.equal(readLedger(f.repo,['feature']).length,1,'failed checks retain the old findings');
});

// #2510 (CodeRabbit on 9feb4b5e6): one ledger record can hold more than one status hash (an older split review taken in).
// When a decided finding was raised by one of them, the whole record stays open: the other hash is neither resolved nor
// required to be, and the required --review-base settlement still succeeds.
test('#2510: a decided finding keeps its whole multi-hash ledger record open and the required settlement still succeeds',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');const f=reviewedBaseFixture(t,{recheck:true,twoHashes:true});
 assert.equal(f.owed.statusSha256.length,2);assert.equal(readLedger(f.repo,['feature']).length,1);
 const result=f.run(f.baseReviews);assert.equal(result.passed,true,JSON.stringify(result));result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:f.current});assert.equal(typeof result.mergeEvidence.reviewSettlement,'string');
 const reviewEvidence=result.items.find(item=>item.name==='reviewEvidence');reviewEvidence.settledFindings=[{id:`f-${f.owed.statusSha256[0]}-M1`,question:'r0-Q1',decision:'対象外'}];
 assert.equal(settleVerifiedReview(result,f.current),true,'the settlement is persisted with the whole record kept open');assert.equal(readLedger(f.repo,['feature']).length,1,'the record stays open');
 delete reviewEvidence.settledFindings;
 assert.equal(settleVerifiedReview(result,f.current),true);assert.equal(readLedger(f.repo,['feature']).length,0,'without the decided finding the record is resolved');
});

test('reviewed base settlement retains old records and revalidates every historical file on later reads',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');const f=reviewedBaseFixture(t,{recheck:true});
 const before=readLedger(f.repo,['feature'])[0],original=fs.readFileSync(before.ledgerFile);
 const result=f.run(f.baseReviews);assert.equal(result.passed,true);result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:f.current});assert.equal(typeof result.mergeEvidence.reviewSettlement,'string');
 // #2510 (review M1 on 076171132): with --review-base and a decided finding raised by the record it would resolve, the
 // required settlement succeeds and keeps that record open (no 'required review settlement could not be persisted').
 const reviewEvidence=result.items.find(item=>item.name==='reviewEvidence');reviewEvidence.settledFindings=[{id:`f-${f.owed.statusSha256[0]}-M1`,question:'r0-Q1',decision:'対象外'}];
 assert.equal(settleVerifiedReview(result,f.current),true);assert.equal(readLedger(f.repo,['feature']).length,1,'the decided finding\'s record stays open');
 delete reviewEvidence.settledFindings;
 settleVerifiedReview(result,f.current);assert.equal(readLedger(f.repo,['feature']).length,0,'a verified receipt resolves the debt');assert.deepEqual(fs.readFileSync(before.ledgerFile),original,'the original unresolved record is immutable');
 const historical=[...f.auxiliary.map(entry=>entry.file),...f.auxiliary.map(entry=>path.join(path.dirname(entry.file),'result.txt')),path.join(f.common,'asc-merge-check','review-settlements',f.baseReviews[0].receipt+'.json')];
 for(const file of historical){
  const bytes=fs.readFileSync(file);fs.writeFileSync(file,Buffer.concat([bytes,Buffer.from('\nchanged')]));assert.equal(readLedger(f.repo,['feature']).length,1,'altered historical proof cannot settle');fs.writeFileSync(file,bytes);
  fs.renameSync(file,file+'.missing');assert.equal(readLedger(f.repo,['feature']).length,1,'missing historical proof cannot settle');fs.renameSync(file+'.missing',file);
  assert.equal(readLedger(f.repo,['feature']).length,0,'only exact restored historical evidence settles');
 }
 assert.deepEqual(fs.readFileSync(before.ledgerFile),original);
});

test('reviewed base coverage requires each old scope boundary across two formal merges',async t=>{
 const f=reviewedBaseFixture(t);f.git('checkout','-qb','next-base',f.advanced);fs.appendFileSync(path.join(f.repo,'base.txt'),'second reviewed change\n');f.git('commit','-qam','second base');const reviewed=f.git('rev-parse','HEAD');
 f.git('checkout','-q','main');f.git('merge','--no-ff','-qm','second formal merge','next-base');const advanced=f.git('rev-parse','HEAD');f.git('checkout','-q','feature');f.git('merge','--no-ff','-qm','take second base','main');const head=f.git('rev-parse','HEAD');
 const auxiliary=reviewChain([{head:reviewed,mergeBase:f.advanced,branch:'next-base',target:f.repo,gitDir:f.common,gitCommonDir:f.common,changedPaths:1,covered:['base.txt']}]);
 const w=evidenceWorld();Object.assign(w.pr,{number:9,headRefOid:reviewed,headRefName:'next-base',baseRefOid:f.advanced});w.compare[`main...${reviewed}`]={status:'ahead',files:[],merge_base_commit:{sha:f.advanced}};const normal=runner(w);
 const check=mergeCheck({repo:REPO,pr:9,head:reviewed,base:'main',reviewStatus:auxiliary},{runner:args=>normal(args[1].startsWith(`repos/${REPO}/pulls/9/commits`)?[args[0],args[1].replace('/pulls/9/','/pulls/7/')]:args),readOpen:()=>null,sleep:()=>{}});assert.equal(check.passed,true,JSON.stringify(check));
 const saved=writeEvidence(check,{cwd:f.repo,reviewStatus:auxiliary}),second={receipt:saved.reviewSettlement,reviewStatus:auxiliary.map(entry=>entry.file)};
 f.mergedPRs[9]={number:9,state:'closed',merged:true,merged_at:'2026-12-20T01:00:00Z',merge_commit_sha:advanced,base:{ref:'main',repo:{full_name:REPO}},head:{ref:'next-base',sha:reviewed,repo:{full_name:REPO}}};
 Object.assign(f.w.pr,{headRefOid:head,baseRefOid:advanced});f.w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:advanced}};
 const current=reviewChain([{head,mergeBase:advanced,branch:'feature',target:f.repo,gitDir:f.common,gitCommonDir:f.common,changedPaths:1,covered:['work.txt']}]);current[0].status.review.carried={statusSha256:f.owed.statusSha256,high:0,medium:1};const bytes=JSON.stringify(current[0].status);fs.writeFileSync(current[0].file,bytes);current[0].statusSha256=sha256(bytes);
 const more=[0,1].flatMap(low=>reviewChain([{head:f.head,mergeBase:f.advanced,branch:'feature',target:f.repo,gitDir:f.common,gitCommonDir:f.common,changedPaths:1,covered:['work.txt'],medium:1,low,round:0} ]));
 for(const entry of more){const owed={dir:path.dirname(entry.file),files:[entry.file],statusSha256:[entry.statusSha256],high:0,medium:1,results:[entry.result],scopeBase:f.advanced,targetHead:f.head,branch:'feature',committedOnly:true};f.owedReviews.push(owed);recordReview({commonDir:f.common,branch:'feature',review:owed});}
 const setCarried=hashes=>{current[0].status.review.carried={statusSha256:hashes,high:0,medium:hashes.length};const text=JSON.stringify(current[0].status);fs.writeFileSync(current[0].file,text);current[0].statusSha256=sha256(text);};
 const hashes=f.owedReviews.flatMap(entry=>entry.statusSha256);setCarried(hashes);
 const options={head,reviewStatus:current};
 // #2432: every old scope base here is on the base's first-parent line, so Git history proves the scope even when the
 // supplied intervals miss or reverse it; a proof that does not chain is still refused.
 for(const segments of [f.baseReviews,[second]])assert.equal(f.run(segments,options).passed,true,'Git history proves the first-parent base advance');
 assert.equal(f.run([second,...f.baseReviews],options).passed,false,'reversed intervals are not continuous');
 const segments=[...f.baseReviews,second];assert.equal(f.run(segments,options).passed,true,'different and repeated exact old boundaries each reach the current base');
 setCarried(hashes.slice(1));assert.equal(f.run(segments,options).passed,false,'every old source hash is required');setCarried(hashes);
 const [interior]=reviewChain([{head:f.head,mergeBase:f.baseHead,branch:'feature',target:f.repo,gitDir:f.common,gitCommonDir:f.common,changedPaths:1,covered:['work.txt'],medium:1}]);
 f.owedReviews.push({dir:path.dirname(interior.file),files:[interior.file],statusSha256:[interior.statusSha256],high:0,medium:1,results:[interior.result],scopeBase:f.baseHead,targetHead:f.head,branch:'feature',committedOnly:true});setCarried([...hashes,interior.statusSha256]);
 assert.equal(f.run(segments,options).passed,false,'a valid old scope starting inside a formal interval has no boundary proof');f.owedReviews.pop();setCarried(hashes);
 const before=readLedger(f.repo,['feature']);assert.equal(before.length,3);const originals=before.map(entry=>fs.readFileSync(entry.ledgerFile));
 const result=f.run(segments,options);result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:current});const {settleVerifiedReview}=await import('../src/host-session.mjs');settleVerifiedReview(result,current);assert.equal(readLedger(f.repo,['feature']).length,0);
 const file=auxiliary[0].file,original=fs.readFileSync(file);fs.renameSync(file,file+'.missing');assert.equal(readLedger(f.repo,['feature']).length,3,'every old boundary reopens when the continuous proof is missing');fs.renameSync(file+'.missing',file);assert.deepEqual(fs.readFileSync(file),original);assert.equal(readLedger(f.repo,['feature']).length,0);
 before.forEach((entry,index)=>assert.deepEqual(fs.readFileSync(entry.ledgerFile),originals[index],'all original debt records remain immutable'));
});

test('ordinary merge-check needs no new input or historical receipt reads',()=>{
 const entries=reviewChain([{head:REVIEWED},{}]),w=evidenceWorld(),logs=[],lstat=fs.lstatSync;let historicalReads=0;
 fs.lstatSync=(file,...args)=>{if(String(file).includes(path.sep+'review-settlements'+path.sep))historicalReads++;return lstat(file,...args);};
 try{
  const invoke=extra=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:entries,...extra},{runner:runner(w,logs),sleep:()=>{}});
  const ordinary=invoke({}),explicitEmpty=invoke({baseReviews:[]});assert.equal(ordinary.passed,true,JSON.stringify(ordinary));assert.deepEqual(ordinary.items,explicitEmpty.items);assert.equal(ordinary.ghCalls,explicitEmpty.ghCalls);
  assert.equal(logs.some(args=>args[1]===`repos/${REPO}/pulls/7`),false);assert.equal(historicalReads,0);
 }finally{fs.lstatSync=lstat;}
});

test('reviewed base evidence changed during the official observation remains unverified',t=>{
 const f=reviewedBaseFixture(t),file=f.auxiliary[0].file,bytes=fs.readFileSync(file),when=f.merged.merged_at;
 Object.defineProperty(f.merged,'merged_at',{enumerable:true,configurable:true,get(){fs.appendFileSync(file,'\nchanged');return when;}});
 try{assert.equal(f.run(f.baseReviews).passed,false);}finally{fs.writeFileSync(file,bytes);Object.defineProperty(f.merged,'merged_at',{enumerable:true,configurable:true,writable:true,value:when});}
 assert.equal(f.run(f.baseReviews).passed,true);assert.equal(readLedger(f.repo,['feature']).length,1);
});

test('review-base CLI input is optional, bounded to receipt/status references and never substitutes for a primary review',t=>{
 const dir=tempDir('asc-base-cli-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const missing=path.join(dir,'status.json');
 for(const rest of [['--review-base','not-a-hash',missing],['--review-base','f'.repeat(64)],['--light','--review-base','f'.repeat(64),missing],['--review-base-suffix'],['--review-base-suffix',missing],['--review-base-suffix',missing,'--review-base-suffix',missing]]){
  const r=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main',...rest],{cwd:dir,encoding:'utf8'});assert.equal(r.status,1);assert.match(r.stderr,/Usage:|requires the full --review-status|requires a nonempty reviewed base prefix/);
 }
});

test('review-base CLI input accepts valid receipt and status references with a POSIX fake gh',{skip:process.platform==='win32'},t=>{
 const dir=tempDir('asc-base-cli-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const missing=path.join(dir,'status.json');
 const fakeGh=path.join(dir,'gh');fs.writeFileSync(fakeGh,'#!/bin/sh\nprintf \'synthetic-gh-unavailable\' >&2\nexit 1\n',{mode:0o700});
 const parsed=spawnSync(process.execPath,[cli,'merge-check',REPO,'7','--head',HEAD,'--base','main','--review-status',missing,'--review-base','f'.repeat(64),missing],{cwd:dir,encoding:'utf8',env:{...process.env,PATH:dir}});
 assert.equal(parsed.status,2);assert.doesNotMatch(parsed.stderr,/Usage:/);assert.equal(JSON.parse(parsed.stdout).passed,false);assert.match(parsed.stdout,/synthetic-gh-unavailable/);
});

test('#2437 review M1: a slower passing check with base reviews writes its own pass beside that of a check that began reading later, settles its own reviews, and exits 0',{skip:process.platform==='win32'},t=>{
 const f=reviewedBaseFixture(t),bin=path.join(f.root,'bin');fs.mkdirSync(bin);
 const code=`#!${process.execPath}\nconst REPO=${JSON.stringify(REPO)},HEAD=${JSON.stringify(HEAD)},MB=${JSON.stringify(MB)};const runner=${runner.toString()};const w=${JSON.stringify(f.w)},merged=${JSON.stringify(f.mergedPRs)};const asked=process.argv.slice(2),args=asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked,number=/^repos\\/o\\/r\\/pulls\\/(\\d+)$/.exec(args[1])?.[1];const out=number&&merged[number]?{status:0,stdout:JSON.stringify(merged[number]),stderr:''}:runner(w)(args[1]?.startsWith('repos/o/r/pulls/8/commits')?[args[0],args[1].replace('/pulls/8/','/pulls/7/')]:args);process.stdout.write(out.stdout);process.stderr.write(out.stderr);process.exitCode=out.status;\n`;
 fs.writeFileSync(path.join(bin,'gh'),code,{mode:0o700});
 const env={...process.env,PATH:bin+path.delimiter+process.env.PATH,GIT_CONFIG_GLOBAL:os.devNull,GIT_CONFIG_NOSYSTEM:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'};delete env.NODE_OPTIONS;
 const args=[cli,'merge-check',REPO,'8','--head',f.head,'--base','main','--review-status',f.current[0].file,'--review-base',f.baseReviews[0].receipt,...f.baseReviews[0].reviewStatus];
 // B began reading after this check (A) did and wrote its pass while A was reading: put in place just before A writes
 // (#2466: each pass has a file of its own, so A writes its pass beside B's).
 const later=Date.now()+60000,baseSha='c'.repeat(40),newer=path.join(f.root,'newer.json');
 const pass={mode:'before-merge',passed:true,repo:REPO,pr:8,head:f.head,base:'main',baseSha,read:{startedAt:new Date(later).toISOString(),finishedAt:new Date(later+1000).toISOString(),content:{repo:REPO,pr:8,head:f.head,base:'main',baseSha}}};
 const written=writeEvidence(pass,{cwd:f.repo,now:later+2000});assert.equal(written.written,true);const evidence=written.path;fs.renameSync(evidence,newer);
 const preload=path.join(f.root,'newer-pass.mjs');fs.writeFileSync(preload,`import fs from 'node:fs';const rename=fs.renameSync;let done=false;fs.renameSync=(from,...rest)=>{if(!done&&/__8__.+\\.json\\.tmp$/.test(String(from))){done=true;fs.copyFileSync(${JSON.stringify(newer)},${JSON.stringify(evidence)});}return rename(from,...rest);};\n`);
 const slower=spawnSync(process.execPath,['--import',preload,...args],{cwd:f.repo,env,encoding:'utf8'});
 assert.equal(slower.status,0,slower.stderr);assert.match(slower.stdout,/"passed":true/);assert.doesNotMatch(slower.stderr,/合格の記録を書けなかった/);
 assert.deepEqual(fs.readFileSync(evidence),fs.readFileSync(newer),'B\'s pass stays');
 // (review r2-Q1) A saves and verifies its own review settlement, whatever review inputs B had.
 const result=JSON.parse(slower.stdout.trim().split('\n').at(-1));assert.equal(result.mergeEvidence.written,true);assert.notEqual(result.mergeEvidence.path,evidence);assert(fs.existsSync(result.mergeEvidence.path),'A\'s own pass is written');
 assert(readReviewSettlement(f.common,result.mergeEvidence.reviewSettlement,f.current),'A\'s own settlement is saved');
 const failures=path.join(f.common,'asc-merge-check','failures');assert.equal(fs.existsSync(failures)?fs.readdirSync(failures).filter(name=>name.endsWith('.json')).length:0,0,'no failure is recorded');
 assert.equal(toolDecision({session_id:'s',cwd:f.repo,tool_name:'Bash',tool_input:{command:`gh pr merge 8 --match-head-commit ${f.head}`}},{env:{},now:later+3000}),null,'the hook uses the passes');
});

test('reviewed base CLI refuses unavailable required settlement before reporting success and then recovers',{skip:process.platform==='win32'},t=>{
 const f=reviewedBaseFixture(t),bin=path.join(f.root,'bin');fs.mkdirSync(bin);
 const code=`#!${process.execPath}\nconst REPO=${JSON.stringify(REPO)},HEAD=${JSON.stringify(HEAD)},MB=${JSON.stringify(MB)};const runner=${runner.toString()};const w=${JSON.stringify(f.w)},merged=${JSON.stringify(f.mergedPRs)};const asked=process.argv.slice(2),args=asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked,number=/^repos\\/o\\/r\\/pulls\\/(\\d+)$/.exec(args[1])?.[1];const out=number&&merged[number]?{status:0,stdout:JSON.stringify(merged[number]),stderr:''}:runner(w)(args[1]?.startsWith('repos/o/r/pulls/8/commits')?[args[0],args[1].replace('/pulls/8/','/pulls/7/')]:args);process.stdout.write(out.stdout);process.stderr.write(out.stderr);process.exitCode=out.status;\n`;
 fs.writeFileSync(path.join(bin,'gh'),code,{mode:0o700});
 const preload=path.join(f.root,'publication-failure.mjs');fs.writeFileSync(preload,"import fs from 'node:fs';import path from 'node:path';const link=fs.linkSync;fs.linkSync=(from,to)=>{if(String(to).includes(path.sep+'review-settlements'+path.sep))throw Object.assign(Error('synthetic receipt EIO'),{code:'EIO'});return link(from,to);};\n");
 const env={...process.env,PATH:bin+path.delimiter+process.env.PATH,GIT_CONFIG_GLOBAL:os.devNull,GIT_CONFIG_NOSYSTEM:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'};delete env.NODE_OPTIONS;
 const args=[cli,'merge-check',REPO,'8','--head',f.head,'--base','main','--review-status',f.current[0].file,'--review-base',f.baseReviews[0].receipt,...f.baseReviews[0].reviewStatus];
 const failed=spawnSync(process.execPath,['--import',preload,...args],{cwd:f.repo,env,encoding:'utf8'});assert.notEqual(failed.status,0);assert.doesNotMatch(failed.stdout,/"passed":true/);assert.match(failed.stderr,/settlement|receipt|永続/);assert.deepEqual(passesOf8(f.common),[]);assert.equal(readLedger(f.repo,['feature']).length,1);
 const original=fs.readFileSync(f.current[0].file);
 for(const field of ['gitCommonDir','gitDir','branch']){
  const status=JSON.parse(original);delete status[field];fs.writeFileSync(f.current[0].file,JSON.stringify(status));
  try{const missing=spawnSync(process.execPath,args,{cwd:f.repo,env,encoding:'utf8'});assert.notEqual(missing.status,0,field+' must be verified before supplemental settlement');assert.doesNotMatch(missing.stdout,/"passed":true/);assert.deepEqual(passesOf8(f.common),[]);assert.equal(readLedger(f.repo,['feature']).length,1);}finally{fs.writeFileSync(f.current[0].file,original);}
 }
 // #2437: the pass is bound to its read, which a receipt written at a fixed time has to precede. The failures above ran
 // at the real time, after that read, and would stop it (src/merge-evidence.mjs); this part is about the receipt alone.
 fs.rmSync(path.join(f.common,'asc-merge-check','failures'),{recursive:true,force:true});
 const when=Date.parse('2026-12-20T00:00:00Z'),bindAt=(result,ms)=>{result.read={...result.read,startedAt:new Date(ms-2000).toISOString(),finishedAt:new Date(ms-1000).toISOString()};return result;},priorResult=bindAt(f.run(f.baseReviews),when),priorReceipt=writeEvidence(priorResult,{cwd:f.repo,now:when,reviewStatus:f.current});assert(priorReceipt.reviewSettlement);const receiptFile=path.join(f.common,'asc-merge-check','review-settlements',priorReceipt.reviewSettlement+'.json'),receiptBytes=fs.readFileSync(receiptFile);
 const retirementFailure=path.join(f.root,'retirement-failure.mjs'),reuseObserved=path.join(f.root,'reuse-observed');fs.writeFileSync(retirementFailure,`import fs from 'node:fs';import path from 'node:path';Date.now=()=>Number(process.env.ASC_TEST_RECEIPT_TIME);const link=fs.linkSync;fs.linkSync=(from,to)=>{if(String(to).includes(path.sep+'review-settlements'+path.sep))fs.writeFileSync(${JSON.stringify(reuseObserved)},path.basename(to,'.json'));if(String(to).includes(path.sep+'asc-review-open'+path.sep))throw Object.assign(Error('synthetic retirement EIO'),{code:'EIO'});return link(from,to);};const rename=fs.renameSync;fs.renameSync=(from,to)=>{if(String(to).includes(path.sep+'asc-review-open'+path.sep))throw Object.assign(Error('synthetic retirement EIO'),{code:'EIO'});return rename(from,to);};\n`);
 for(const time of [when,when+1]){
  const failedRetirement=spawnSync(process.execPath,['--import',retirementFailure,...args],{cwd:f.repo,env:{...env,ASC_TEST_RECEIPT_TIME:String(time)},encoding:'utf8'});assert.notEqual(failedRetirement.status,0);assert.doesNotMatch(failedRetirement.stdout,/"passed":true/);assert.deepEqual(passesOf8(f.common),[]);
  const id=fs.readFileSync(reuseObserved,'utf8');if(time===when)assert.equal(id,priorReceipt.reviewSettlement);else assert.notEqual(id,priorReceipt.reviewSettlement);
  assert(readReviewSettlement(f.common,id,f.current),'even the creator must retain a published supplemental receipt');assert.deepEqual(fs.readFileSync(receiptFile),receiptBytes,'a reused genuine historical receipt must not be revoked');assert.equal(readLedger(f.repo,['feature']).length,1,'receipt alone does not resolve the findings');
 }
 // Controlled interleaving: a peer accepts the creator's exact receipt and settles the review before the creator fails.
 const peerFailure=path.join(f.root,'peer-failure.mjs'),peerObserved=path.join(f.root,'peer-observed');
 fs.writeFileSync(peerFailure,`import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {writeEvidence} from ${JSON.stringify(new URL('../src/merge-evidence.mjs',import.meta.url).href)};import {loadReviewStatus} from ${JSON.stringify(new URL('../src/review-evidence.mjs',import.meta.url).href)};import {settleVerifiedReview} from ${JSON.stringify(new URL('../src/host-session.mjs',import.meta.url).href)};
 Date.now=()=>${when+2};const link=fs.linkSync;let creator=null,peerDone=false;
 fs.linkSync=(from,to)=>{if(!creator&&String(to).includes(path.sep+'review-settlements'+path.sep)){const result=link(from,to);creator=path.basename(to,'.json');return result;}
 if(!peerDone&&String(to).includes(path.sep+'asc-review-open'+path.sep)){peerDone=true;const entries=loadReviewStatus(${JSON.stringify(f.current.map(entry=>entry.file))}),result=${JSON.stringify(priorResult)};result.read={...result.read,startedAt:new Date(${when+2}).toISOString(),finishedAt:new Date(${when+2}).toISOString()};result.mergeEvidence=writeEvidence(result,{reviewStatus:entries});assert.equal(result.mergeEvidence.reviewSettlement,creator);assert(settleVerifiedReview(result,entries));fs.writeFileSync(${JSON.stringify(peerObserved)},creator);throw Object.assign(Error('synthetic creator failure after peer completion'),{code:'EIO'});}return link(from,to);};\n`);
 const oldOriginal=fs.readFileSync(f.owed.files[0]),peerFailed=spawnSync(process.execPath,['--import',peerFailure,...args],{cwd:f.repo,env,encoding:'utf8'});assert.notEqual(peerFailed.status,0);assert.doesNotMatch(peerFailed.stdout,/"passed":true/);assert.deepEqual(passesOf8(f.common),[]);const peerId=fs.readFileSync(peerObserved,'utf8');assert(readReviewSettlement(f.common,peerId,f.current),'the creator failure preserves the peer receipt');assert.equal(readLedger(f.repo,['feature']).length,0,'the peer resolution stays valid');assert.deepEqual(fs.readFileSync(f.owed.files[0]),oldOriginal);
 const restored=spawnSync(process.execPath,args,{cwd:f.repo,env,encoding:'utf8'});assert.equal(restored.status,0,restored.stdout+'\n'+restored.stderr);const result=JSON.parse(restored.stdout);assert.equal(result.passed,true);assert(result.mergeEvidence.reviewSettlement);assert.equal(readLedger(f.repo,['feature']).length,0);
});

test('reviewed base retirement refuses transient old-record and marker verification I/O failures',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');
 for(const failure of ['old-record','old-proof','marker']){
  const f=reviewedBaseFixture(t),before=readLedger(f.repo,['feature'])[0],original=fs.readFileSync(before.ledgerFile),result=f.run(f.baseReviews);assert.equal(result.passed,true);result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:f.current});assert(result.mergeEvidence.reviewSettlement);
  const read=fs.readFileSync;let observed=false;
  fs.readFileSync=(file,...args)=>{const stack=new Error().stack,target=String(file),hit=failure==='old-record'?target===before.ledgerFile&&stack.includes('removeSuperseded'):failure==='old-proof'?target===f.owed.files[0]&&stack.includes('cleanReviewScope'):target.includes(path.sep+path.join('asc-review-open','resolved')+path.sep)&&stack.includes('resolvedMarker');if(!observed&&hit){observed=true;throw Object.assign(Error('synthetic transient EIO'),{code:'EIO'});}return read(file,...args);};
  try{assert.equal(settleVerifiedReview(result,f.current),false,failure+' cannot be reported as persisted');assert.equal(observed,true);}finally{fs.readFileSync=read;}
  assert.deepEqual(fs.readFileSync(before.ledgerFile),original,'the authentic old record is preserved');if(failure!=='marker')assert.equal(readLedger(f.repo,['feature']).length,1);
  assert.equal(settleVerifiedReview(result,f.current),true,'the same valid proof can recover after the I/O fault');assert.equal(readLedger(f.repo,['feature']).length,0);assert.deepEqual(fs.readFileSync(before.ledgerFile),original);
 }
});

test('reviewed base legacy groups and retained parts require every carried resolution before success',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');
 for(const legacy of ['group','part'])for(const failure of ['existing-marker','read','scope','publication','marker']){
  const f=reviewedBaseFixture(t,{legacy}),first=f.owed.files[0],second=first.replace(path.sep+'001'+path.sep,path.sep+'002'+path.sep),status=JSON.parse(fs.readFileSync(first)),text=f.owed.results[0].replace('low=0','low=1');status.review.resultSha256=sha256(text);status.review.verdict=parseVerdict(text);if(status.diff.split)status.diff.split.id='b'.repeat(64);
  fs.mkdirSync(path.dirname(second),{recursive:true});fs.writeFileSync(second,JSON.stringify(status));fs.writeFileSync(path.join(path.dirname(second),'result.txt'),text);const hash=sha256(fs.readFileSync(second)),source={...f.owed,dir:path.dirname(second),files:[second],statusSha256:[hash],results:[text]};f.owedReviews.push(source);
  f.current[0].status.review.carried={statusSha256:[...f.owed.statusSha256,hash],files:[first,second],results:[...f.owed.results,text],high:0,medium:2};const bytes=JSON.stringify(f.current[0].status);fs.writeFileSync(f.current[0].file,bytes);f.current[0].statusSha256=sha256(bytes);
  assert.equal(readLedger(f.repo,['feature']).length,0,'only the supported legacy storage is present');const originals=[first,second].map(file=>fs.readFileSync(file));const result=f.run(f.baseReviews);assert.equal(result.passed,true,JSON.stringify(result));result.mergeEvidence=writeEvidence(result,{cwd:f.repo,reviewStatus:f.current});assert(result.mergeEvidence.reviewSettlement);
  const read=fs.readFileSync,rename=fs.renameSync,link=fs.linkSync,key=sha256(hash),marker=path.join(f.common,'asc-review-open','legacy-resolved-v2',key,sha256(f.current.map(entry=>entry.statusSha256).sort().join(' '))+'.json');let observed=false,markerBytes,markerStat;
  if(failure==='existing-marker'){assert.equal(settleVerifiedReview(result,f.current),true);markerBytes=fs.readFileSync(marker);markerStat=fs.statSync(marker);}
  fs.readFileSync=(file,...args)=>{const stack=new Error().stack,target=String(file),hit=failure==='read'?target===second&&stack.includes('removeCompletedReviewPredecessors')&&!stack.includes('cleanReviewScope'):failure==='scope'?target===second&&stack.includes('cleanReviewScope'):['marker','existing-marker'].includes(failure)&&target.includes(path.sep+'legacy-resolved-v2'+path.sep+key+path.sep)&&stack.includes('resolvedMarker');if(!observed&&hit){observed=true;throw Object.assign(Error('synthetic legacy EIO'),{code:'EIO'});}return read(file,...args);};
  fs.renameSync=(from,to)=>{if(failure==='publication'&&String(to).includes(path.sep+'legacy-resolved-v2'+path.sep+key+path.sep)){observed=true;throw Object.assign(Error('synthetic publication EIO'),{code:'EIO'});}return rename(from,to);};
  fs.linkSync=(from,to)=>{if(failure==='publication'&&String(to).includes(path.sep+'legacy-resolved-v2'+path.sep+key+path.sep)){observed=true;throw Object.assign(Error('synthetic publication EIO'),{code:'EIO'});}return link(from,to);};
  try{assert.equal(settleVerifiedReview(result,f.current),false,legacy+'/'+failure+' must not hide an unconfirmed second target');assert.equal(observed,true);}finally{fs.readFileSync=read;fs.renameSync=rename;fs.linkSync=link;}
  [first,second].forEach((file,index)=>assert.deepEqual(fs.readFileSync(file),originals[index]));
  if(markerBytes){assert.deepEqual(fs.readFileSync(marker),markerBytes);const stat=fs.statSync(marker);assert.equal(stat.ino,markerStat.ino,'a genuine marker must not be replaced after an unreadable probe');assert.equal(stat.mtimeMs,markerStat.mtimeMs);}
  assert.equal(settleVerifiedReview(result,f.current),true,'same genuine evidence recovers');
  for(const old of f.owedReviews)assert.equal(legacyResolved(f.common,old.statusSha256,old,f.repo),true);[first,second].forEach((file,index)=>assert.deepEqual(fs.readFileSync(file),originals[index]));
 }
});

test('strict shared and legacy marker publication preserves a peer that appears at the publication boundary',async t=>{
 const {settleVerifiedReview}=await import('../src/host-session.mjs');
 for(const legacy of [null,'group'])for(const readable of [true,false]){
  const f=reviewedBaseFixture(t,{legacy}),result=f.run(f.baseReviews);assert.equal(result.passed,true);const before=fs.readFileSync(f.owed.files[0]);
  // #2437: the pass is bound to its read, which precedes the fixed times the receipts are written at.
  result.read={...result.read,startedAt:'2026-12-19T23:59:58.000Z',finishedAt:'2026-12-19T23:59:59.000Z'};
  const first=writeEvidence(result,{cwd:f.repo,now:Date.parse('2026-12-20T00:00:00Z'),reviewStatus:f.current});result.mergeEvidence=writeEvidence(result,{cwd:f.repo,now:Date.parse('2026-12-20T00:00:01Z'),reviewStatus:f.current});
  const source={...f.owed,verifiedReceipt:first.reviewSettlement},peerKind=legacy?'resolved':'legacy-resolved-v2',kind=legacy?'legacy-resolved-v2':'resolved';
  const staged=recordLegacyResolution(f.common,f.owed.statusSha256,f.current,peerKind,source);assert(legacy?ledgerResolved(f.repo,source.statusSha256,source):legacyResolved(f.common,source.statusSha256,source,f.repo),'the peer is genuine before the controlled interleaving');
  const receiptFiles=[first.reviewSettlement,result.mergeEvidence.reviewSettlement].map(id=>path.join(f.common,'asc-merge-check','review-settlements',id+'.json')),receiptBytes=receiptFiles.map(file=>fs.readFileSync(file));
  const peerBytes=fs.readFileSync(staged),target=path.join(f.common,'asc-review-open',kind,sha256([...source.statusSha256].sort().join(' ')),sha256(f.current.map(entry=>entry.statusSha256).sort().join(' '))+'.json');assert.equal(fs.existsSync(target),false);
  const rename=fs.renameSync,link=fs.linkSync,read=fs.readFileSync;let injected=false,peerStat;
  const publish=(operation,from,to)=>{if(to===target&&!injected){fs.writeFileSync(target,peerBytes,{flag:'wx',mode:0o600});peerStat=fs.statSync(target);injected=true;}return operation(from,to);};
  fs.renameSync=(from,to)=>publish(rename,from,to);fs.linkSync=(from,to)=>publish(link,from,to);fs.readFileSync=(file,...args)=>{if(injected&&!readable&&file===target)throw Object.assign(Error('synthetic peer marker EIO'),{code:'EIO'});return read(file,...args);};
  try{assert.equal(settleVerifiedReview(result,f.current),readable);assert.equal(injected,true);}finally{fs.renameSync=rename;fs.linkSync=link;fs.readFileSync=read;}
  assert.deepEqual(fs.readFileSync(target),peerBytes,'the competing genuine marker is never replaced');const after=fs.statSync(target);assert.equal(after.ino,peerStat.ino);assert.equal(after.mtimeMs,peerStat.mtimeMs);assert.deepEqual(fs.readFileSync(f.owed.files[0]),before);receiptFiles.forEach((file,index)=>assert.deepEqual(fs.readFileSync(file),receiptBytes[index]));
  assert.equal(settleVerifiedReview(result,f.current),true,'the same marker is reusable after a transient read fault');assert.deepEqual(fs.readFileSync(target),peerBytes);assert.equal(fs.statSync(target).ino,peerStat.ino);
 }
});

// #2510 (the shape of a PR whose new first review kept, as Medium, two findings with the same content as questions the
// decision owner had decided 対象外): a finding is settled only by binding it to a decided question in a PR comment
// (asc-question-finding, with the owner's words quoted), and only while that question is decided 対象外 or 保留.
const FINDING_RESULT=(medium,catalogue=medium)=>`## ASC questions\nQ1 an input the Reviewer could not show reached\n\n## ASC findings\n${Array.from({length:medium},(_,i)=>`- M${i+1}: the same content as Q1`).join('\n')}\n\n\`\`\`asc-findings\n${JSON.stringify(Array.from({length:catalogue},(_,i)=>({id:`M${i+1}`,severity:'Medium',where:'a:1',counterexample:'x -> y'})))}\n\`\`\`\nASC-REVIEW high=0 medium=${medium} low=0 question=1\n`;
function settledFindingCase({medium=1,catalogue=medium,decision='対象外',bind=['M1'],quote='> 3件とも対象外でよい',as='OWNER',at='2026-12-09T00:00:00Z',question='r0-Q1'}={}){
 const entries=reviewChain([{result:FINDING_RESULT(medium,catalogue)}]),sha=entries[0].statusSha256;
 const lines=bind.map(id=>`asc-question-finding f-${sha}-${id} ${question}`).join('\n');
 // The question's source is the review that raised it (merge-check names it in questions.sources).
 const source=`asc-question-source r0-Q1 ${sha}`;
 const comments=[comment(1,`asc-question-decision r0-Q1 ${decision}\n${source}`),...(bind.length?[comment(2,`${quote}\n\n${lines}`,as,at)]:[])];
 const result=questions(`Relates to #1\n\n- asc-question r0-Q1 未確認 探した場所: 要求の文、Issue #1\n- ${source}\n`,entries,w=>{withComments(...comments)(w);w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};},{bind:false});
 return {...result,evidence:result.result.items.find(i=>i.name==='reviewEvidence'),sha};
}
test('#2510: a Medium bound to a question decided 対象外 or 保留 passes; without the binding it stops the merge as before',()=>{
 const settled=settledFindingCase();
 assert.equal(settled.evidence.status,'pass',settled.evidence.detail);assert.equal(settled.result.passed,true,JSON.stringify(settled.result.items.filter(i=>i.status!=='pass')));
 assert.match(settled.evidence.detail,new RegExp(`the last reports high=0 medium=1 .*\\n1 High or Medium finding\\(s\\) settled by the decision owner's decisions: f-${settled.sha}-M1 -> r0-Q1 対象外`));
 assert.deepEqual(settled.evidence.settledFindings.map(f=>[f.id,f.question,f.decision]),[[`f-${settled.sha}-M1`,'r0-Q1','対象外']]);
 // The comments are read once for the questions and the findings.
 assert.equal(settled.log.filter(args=>args[1].startsWith('repos/o/r/issues/7/comments')).length,1);
 const held=settledFindingCase({decision:'保留'});assert.equal(held.evidence.status,'pass');assert.match(held.evidence.detail,/1 of them 保留: the decision is still open/);
 const none=settledFindingCase({bind:[]});
 assert.equal(none.evidence.status,'fail');assert.match(none.evidence.detail,new RegExp(`^the last review \\(initial round 0\\) reports high=0 medium=1; fix all findings together.*1 High or Medium finding\\(s\\) are not settled by a decision of the decision owner \\(f-${none.sha}-M1\\)\\. Otherwise .*"asc-question-finding <finding id> <question id>", with the decision owner's words quoted on a ">" line`));
});
test('#2510: a binding settles nothing when the question is 対象内, the owner is not quoted, the author is not a decider, it predates the review, or another Medium is unbound',()=>{
 for(const [why,spec] of [['対象内',{decision:'対象内'}],['no quote',{quote:'3件とも対象外でよい'}],['quoted record only',{quote:'> asc-question-finding x y'}],['contributor',{as:'CONTRIBUTOR'}],['before the review',{at:'2026-12-07T00:00:00Z'}],
  ['a second Medium',{medium:2,bind:['M1']}],['an unknown question',{question:'r0-Q9'}],['an unknown finding',{bind:['M7']}]]){
  const r=settledFindingCase(spec);assert.equal(r.evidence.status,'fail',why);assert.match(r.evidence.detail,/not settled by a decision of the decision owner/,why);
 }
 // Both Mediums bound: settled.
 assert.equal(settledFindingCase({medium:2,bind:['M1','M2']}).evidence.status,'pass');
 // A catalogue that does not match the verdict identifies nothing, so nothing can be bound.
 const unknown=settledFindingCase({medium:1,catalogue:2});assert.equal(unknown.evidence.status,'fail');assert.match(unknown.evidence.detail,/cannot be identified/);
});
// #2646 (the shape of a PR whose first review left two Mediums, M1 and M2, that no question names, and the decision owner
// decided both 対象外 to be fixed in another Issue): one PR comment records each with asc-finding-decision, quoting the
// decision owner's words; merge-check settles them, and stops again when the record is revoked or does not hold.
const DIRECT_RESULT=(medium,over=[])=>`## ASC questions\nNone\n\n## ASC findings\n${Array.from({length:medium},(_,i)=>`- M${i+1}: a loop is not read`).join('\n')}\n\n\`\`\`asc-findings\n${JSON.stringify(Array.from({length:medium},(_,i)=>({id:`M${i+1}`,severity:'Medium',where:'a:1',counterexample:'x -> y',...(over.includes(`M${i+1}`)?{overPermission:true}:{})})))}\n\`\`\`\nASC-REVIEW high=0 medium=${medium} low=0 question=0\n`;
function directDecisionCase({medium=2,decide=['M1','M2'],rest='対象外 #9',quote='> はい、#9で直す扱いで承認します',as='OWNER',at='2026-12-09T00:00:00Z',more=[],issueState='open',over=[],issueReason,closer}={}){
 const entries=reviewChain([{result:DIRECT_RESULT(medium,over)}]),sha=entries[0].statusSha256;
 const lines=decide.map(id=>`asc-finding-decision f-${sha}-${id} ${rest}`).join('\n');
 const comments=[...(decide.length?[comment(1,`${quote}\n\n${lines}`,as,at)]:[]),...more.map((m,i)=>comment(2+i,m(sha),'OWNER',`2026-12-1${i}T00:00:00Z`))];
 const result=questions('Relates to #1\n',entries,w=>{withComments(...comments)(w);w.issues[9]={number:9,state:issueState,...(issueReason?{state_reason:issueReason}:{})};if(closer)w.closedEvents={9:closer};w.issues[7].number=7;w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};},{bind:false});
 return {...result,evidence:result.result.items.find(i=>i.name==='reviewEvidence'),sha};
}
test('#2646: two Mediums no question names, decided 対象外 with an Issue in one comment, pass; revoked or not held, they stop the merge',()=>{
 const settled=directDecisionCase();
 assert.equal(settled.evidence.status,'pass',settled.evidence.detail);assert.equal(settled.result.passed,true,JSON.stringify(settled.result.items.filter(i=>i.status!=='pass')));
 assert.match(settled.evidence.detail,new RegExp(`2 High or Medium finding\\(s\\) settled by the decision owner's decisions: f-${settled.sha}-M1 対象外 #9 \\(asc-finding-decision\\); f-${settled.sha}-M2 対象外 #9`));
 assert.deepEqual(settled.evidence.settledFindings.map(f=>[f.id,f.question,f.issue,f.decision]),[[`f-${settled.sha}-M1`,null,9,'対象外'],[`f-${settled.sha}-M2`,null,9,'対象外']]);
 assert.equal(settled.result.items.some(i=>i.name==='questions'),false,'no question, no questions item');
 const held=directDecisionCase({rest:'保留 #9'});
 // A closed Issue that a merged PR of this repository closed as completed is the proof of the fix: 対象外 settles. Closed
 // as not planned, closed by hand, or by a PR not merged, is refused with the three ways on.
 const prCloser={createdAt:'2026-12-20T00:00:00Z',stateReason:'COMPLETED',closer:{__typename:'PullRequest',number:5,merged:true,repository:{nameWithOwner:REPO}}};
 const fixed=directDecisionCase({issueState:'closed',issueReason:'completed',closer:prCloser});assert.equal(fixed.evidence.status,'pass',fixed.evidence.detail);
 for(const [why,spec,reason] of [['not planned',{issueState:'closed',issueReason:'not_planned',closer:{...prCloser,stateReason:'NOT_PLANNED'}},/#9 is closed as not_planned: 対象外 needs an open Issue/],
  ['closed by hand',{issueState:'closed',issueReason:'completed',closer:{stateReason:'COMPLETED',closer:null}},/#9 is closed, closed as completed, but not by a merged pull request of this repository: 対象外 needs/],
  ['a PR not merged',{issueState:'closed',issueReason:'completed',closer:{...prCloser,closer:{...prCloser.closer,merged:false}}},/not by a merged pull request of this repository/],
  ['no closed event read',{issueState:'closed',issueReason:'completed'},/#9 is closed, no closed event of it names its closer: 対象外 needs/],
  ['closed before the review raised it',{issueState:'closed',issueReason:'completed',closer:{...prCloser,createdAt:'2020-01-01T00:00:00Z'}},/#9 is closed by merged pull request #5, but before the review raised this finding, so the close is no evidence of its fix/]]){
  const r=directDecisionCase(spec);assert.equal(r.evidence.status,'fail',why);assert.match(r.evidence.detail,reason,why);assert.match(r.evidence.detail,/Reopen #9, name a new open Issue in a new record, or fix the finding in this PR/,why);
 }
 // (CodeRabbit, decided A) A finding the review marks as authorization over-permission is not settled by 対象外 (fix it in
 // this PR), nor by 保留 (re-check r0-Q1: such a finding is not left by a record).
 const over=directDecisionCase({over:['M1']});
 assert.equal(over.evidence.status,'fail');
 // The Agent may not merge past it; the result names the owner's way out (the owner merges on GitHub, a finding in the
 // distributed files goes to the distributor), as the hook's refusal does.
 assert.ok(over.result.blocking.unmet.includes('reviewEvidence'));assert.equal(over.result.blocking.ownerExit,REVIEW_EXIT);assert.match(over.evidence.detail,/marked by its review as an authorization over-permission[^\n]*Fix it in this PR/);
 assert.match(over.evidence.detail,new RegExp(`not settled by a decision of the decision owner \\(f-${over.sha}-M1\\)`));
 const heldOver=directDecisionCase({over:['M1'],rest:'保留 #9'});
 assert.equal(heldOver.evidence.status,'fail');assert.match(heldOver.evidence.detail,/an authorization over-permission, which is fixed in this PR whatever its severity and not left by a record: 保留 does not settle it\. Fix it in this PR/);
 // The unmarked M2 of the same comment still settles with 保留 (only the marked finding stops).
 assert.match(heldOver.evidence.detail,new RegExp(`not settled by a decision of the decision owner \\(f-${heldOver.sha}-M1\\)`));
 assert.deepEqual(heldOver.evidence.settledFindings?.map(f=>[f.id,f.decision])??null,null,'the evidence fails, so nothing is reported settled');
 assert.match(heldOver.evidence.detail,new RegExp(`1 High or Medium finding\\(s\\) are not settled`));
 // (r0-Q1, decided B) 保留 is no promise to fix: a closed Issue still holds it.
 const heldClosed=directDecisionCase({rest:'保留 #9',issueState:'closed'});assert.equal(heldClosed.evidence.status,'pass',heldClosed.evidence.detail);assert.equal(held.evidence.status,'pass',held.evidence.detail);assert.match(held.evidence.detail,/2 of them 保留: the decision is still open/);
 const none=directDecisionCase({decide:[]});
 assert.equal(none.evidence.status,'fail');assert.match(none.evidence.detail,new RegExp(`2 High or Medium finding\\(s\\) are not settled by a decision of the decision owner \\(f-${none.sha}-M1, f-${none.sha}-M2\\)\\. Otherwise the decision owner decides a finding bound to no question with one line in a new PR comment: "asc-finding-decision <finding id> 対象外 #<Issue>"`));
 assert.match(none.evidence.detail,/never a decision the decision owner did not state/);
 for(const [why,spec,reason] of [['one of two',{decide:['M1']}],['no Issue',{rest:'対象外'},/names no Issue that takes it/],['the PR as the Issue',{rest:'対象外 #7'},/#7 is a pull request/],['an unknown Issue',{rest:'対象外 #8'},/#8 cannot be read as an Issue/],
  ['no quote',{quote:'はい'},/quotes no words/],['contributor',{as:'CONTRIBUTOR'},/author association CONTRIBUTOR/],['before the review',{at:'2026-12-07T00:00:00Z'},/could not be dated after the review/],
  ['a closed Issue as 対象外 (r0-Q1, decided B)',{issueState:'closed'},/#9 is closed as unknown: 対象外 needs an open Issue that takes the fix, or one a merged pull request closed as completed\. Reopen #9, name a new open Issue in a new record, or fix the finding in this PR/],
  ['revoked by a newer 対象内',{more:[sha=>`> やはり直す\n\nasc-finding-decision f-${sha}-M1 対象内`]}]]){
  const r=directDecisionCase(spec);assert.equal(r.evidence.status,'fail',why);assert.match(r.evidence.detail,/not settled by a decision of the decision owner/,why);
  if(reason)assert.match(r.evidence.detail,reason,why);
 }
});
// #2675 (3): the first review marks M1 as an authorization over-permission; its re-check leaves M1 open without writing
// the mark again. The mark stays with the finding: neither 対象外 nor 保留 settles it, and the same chain without the mark
// in the first review settles as before.
function droppedMarkCase({over=['M1'],rest='対象外 #9'}={}){
 const entries=reviewChain([{head:REVIEWED,result:DIRECT_RESULT(1,over)},{result:'## ASC findings\n- M1: a loop is not read: unresolved (a:1, still not read)\nASC-REVIEW high=0 medium=1 low=0 question=0\n',finishedAt:'2026-12-10T00:00:00Z'}]),sha=entries[1].statusSha256;
 const comments=[comment(1,`> はい、#9で直す扱いで承認します\n\nasc-finding-decision f-${sha}-M1 ${rest}`,'OWNER','2026-12-11T00:00:00Z')];
 const result=questions('Relates to #1\n',entries,w=>{withComments(...comments)(w);w.issues[9]={number:9,state:'open'};w.issues[7].number=7;w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};},{bind:false});
 return {...result,evidence:result.result.items.find(i=>i.name==='reviewEvidence'),sha};
}
test('#2675: a mark of the first review that the re-check does not write again still stops 対象外 and 保留 at merge-check',()=>{
 for(const rest of ['対象外 #9','保留 #9']){
  const r=droppedMarkCase({rest});
  assert.equal(r.evidence.status,'fail',rest);
  assert.match(r.evidence.detail,new RegExp(`f-${r.sha}-M1 is marked by its review as an authorization over-permission`),rest);
 }
 const plain=droppedMarkCase({over:[]});
 assert.equal(plain.evidence.status,'pass',plain.evidence.detail);
});
// #2575 (the shape of a second re-check that stopped a PR, in neutral words): the result mixes resolved lines, the
// unresolved answer to a reached question (the one Medium of the verdict), a new Low with nested bullets and a list of
// notes. The open Medium is that answer, so it is the question's: the decision owner's decision on the question settles it.
const MIXED_FIRST=`## ASC questions\nQ1 whether the PR body keeps the parent Issue open\nQ2 whether the unsure rule needs the prepares edge\n\n## ASC findings\n- M1: a large output stops the run\n- M2: a path in another letter case is accepted\n\n\`\`\`asc-findings\n${JSON.stringify([{id:'M1',severity:'Medium',where:'a:1',counterexample:'x -> y'},{id:'M2',severity:'Medium',where:'a:2',counterexample:'x -> y'}])}\n\`\`\`\nASC-REVIEW high=0 medium=2 low=0 question=2\n`;
const mixedRecheck=({question='- r0-Q1: unresolved (a:1, the Reviewer cannot read the PR body: unverified, not refuted; the decision owner can settle it)',extra=''}={})=>['## ASC questions','None','','## ASC findings',
 '- M1 (Medium, reviewer judgment): a large but allowed output stops the run with an unclear error: resolved',`- M2 [source ${'b'.repeat(64)}]: resolved`,
 '- L1 (Low, reviewer judgment): the error message can name the wrong part: resolved','- N1 (Medium, same kind as M2, existing contract): a path in another letter case still points inside: resolved',
 '- L2 (Low, reviewer judgment): an empty directory is left behind: resolved',question,'- r0-Q2: resolved',
 ...(extra?[extra]:[]),'- L3 (Low, reviewer judgment): the comparison at `a:2` loses precision above 2^53.','  - **Where it matters:** one platform only.','  - **Fix:** compare as bigint.',
 '','Notes on what I checked:','- **N1 / M2:** the check no longer depends on how the path is spelled.','- **r0-Q2:** the condition still follows the specification.','- **Tests:** I did not run them.','',
 `Target: base ${REVIEWED}, HEAD ${HEAD}.`,'',`ASC-REVIEW high=0 medium=${extra?2:1} low=1 question=0`,''].join('\n');
function mixedCase({result=mixedRecheck(),decision='対象外',at='2026-12-11T00:00:00Z',body=null}={}){
 const entries=reviewChain([{head:REVIEWED,result:MIXED_FIRST},{result,finishedAt:'2026-12-10T00:00:00Z',inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']],answers:false}]),first=entries[0].statusSha256;
 const sources=['r0-Q1','r0-Q2'].map(id=>`asc-question-source ${id} ${first}`);
 const comments=decision?[comment(1,`asc-question-decision r0-Q1 ${decision}\n${sources[0]}\n\n> 片付けてよい`,'OWNER',at)]:[];
 const result2=questions(body??`Relates to #1\n\nasc-question r0-Q1 未確認 探した場所: PR本文\n${sources[0]}\nasc-question r0-Q2 対象内\n${sources[1]}\n`,entries,w=>{withComments(...comments)(w);w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};},{bind:false});
 return {...result2,evidence:result2.result.items.find(i=>i.name==='reviewEvidence'),entries,recheck:entries[1].statusSha256};
}
test('#2575: a re-check mixing resolved lines, a new Low and notes leaves one Medium, the unresolved question, settled by its decision',()=>{
 const settled=mixedCase();
 assert.equal(settled.evidence.status,'pass',settled.evidence.detail);
 assert.equal(settled.result.passed,true,JSON.stringify(settled.result.items.filter(i=>i.status!=='pass')));
 assert.deepEqual(settled.evidence.settledFindings.map(f=>[f.id,f.question,f.decision]),[[`f-${settled.recheck}-r0-Q1`,'r0-Q1','対象外']]);
 assert.equal(mixedCase({decision:'保留'}).evidence.status,'pass');
 // Not settled: no decision, a decision 対象内, or one made before the re-check that left the answer unresolved.
 for(const [why,spec] of [['no decision',{decision:null}],['対象内',{decision:'対象内'}],['before the re-check',{at:'2026-12-09T00:00:00Z'}]]){
  const r=mixedCase(spec);assert.equal(r.evidence.status,'fail',why);
  assert.match(r.evidence.detail,new RegExp(`not settled by a decision of the decision owner \\(f-${r.recheck}-r0-Q1\\)`),why);
  assert.match(r.evidence.detail,/"asc-question-decision r0-Q1 対象外" or "asc-question-decision r0-Q1 保留"/,why);
 }
});
test('#2575: open findings that cannot be identified name the line that does not match and both ways on',()=>{
 // A new Medium written without an M id (the shape of the first re-check): the line is quoted.
 const r=mixedCase({result:mixedRecheck({extra:'- N2 (Medium, same kind as M2): a link into the repository is accepted.'})});
 assert.equal(r.evidence.status,'fail');
 assert.match(r.evidence.detail,/cannot be identified: the verdict line counts high=0 medium=2, and the open lines name 1 \(r0-Q1, the unresolved answer of a reached question\)/);
 assert.match(r.evidence.detail,/"N2 \(Medium, same kind as M2\): a link into the repository is accepted\." has no High or Medium id/);
 assert.match(r.evidence.detail,/run that review again so that each open High or Medium starts with its id \("- H<n>: \.\.\." or "- M<n>: \.\.\."/);
 assert.match(r.evidence.detail,/to the unresolved answer of a reached question by the decision owner's asc-question-decision on that question/);
 assert.match(r.evidence.detail,/review\.md「質問の処置」/);
});
// The shape of a PR whose body recorded a reached question 対象内, whose re-checks were used up with its answer still
// unresolved, and whose decision owner then decided it 対象外: questions and reviewEvidence judge the same decision by one
// rule (question-decisions.mjs settles), so they pass or fail together.
test('a decision owner\'s 対象外 or 保留 settles a question recorded 対象内 in questions as in reviewEvidence, by one rule',()=>{
 const inScopeBody=first=>`Relates to #1\n\nasc-question r0-Q1 対象内\nasc-question-source r0-Q1 ${first}\nasc-question r0-Q2 対象内\nasc-question-source r0-Q2 ${first}\n`;
 const judge=list=>{
  const entries=reviewChain([{head:REVIEWED,result:MIXED_FIRST},{result:mixedRecheck(),finishedAt:'2026-12-10T00:00:00Z',inScope:[[0,1,'r0-Q1'],[0,2,'r0-Q2']],answers:false}]),first=entries[0].statusSha256;
  const r=questions(inScopeBody(first),entries,w=>{withComments(...list(`asc-question-source r0-Q1 ${first}`))(w);w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};},{bind:false});
  return {questions:r.found,evidence:r.result.items.find(i=>i.name==='reviewEvidence'),passed:r.result.passed};
 };
 const one=(decision,{at='2026-12-11T00:00:00Z',who='OWNER'}={})=>source=>[comment(1,`asc-question-decision r0-Q1 ${decision}\n${source}\n\n> 片付けてよい`,who,at)];
 const table=[
  ['対象外 after the last re-check','pass',one('対象外')],
  ['保留 after the last re-check','pass',one('保留')],
  ['対象内','fail',one('対象内')],
  ['対象外 before the re-check that left it unresolved','fail',one('対象外',{at:'2026-12-09T00:00:00Z'})],
  ['対象外 by someone who decides nothing','fail',one('対象外',{who:'CONTRIBUTOR'})],
  ['conflicting decisions at the same time','fail',source=>[comment(1,`asc-question-decision r0-Q1 対象外\n${source}`,'OWNER','2026-12-11T00:00:00Z'),comment(2,`asc-question-decision r0-Q1 保留\n${source}`,'OWNER','2026-12-11T00:00:00Z')]],
  ['no decision','fail',()=>[]],
 ];
 for(const [why,want,list] of table){
  const r=judge(list);
  assert.equal(r.questions.status,want,`questions, ${why}: ${r.questions.detail}`);
  assert.equal(r.evidence.status,want,`reviewEvidence, ${why}: ${r.evidence.detail}`);
  assert.equal(r.passed,want==='pass',why);
 }
 const out=judge(one('対象外'));
 assert.match(out.questions.detail,/1 対象内 and re-checked, 1 対象内 settled by the decision owner \(r0-Q1 対象外\)/);
 const held=judge(one('保留'));assert.deepEqual(held.questions.deferred,['r0-Q1']);assert.match(held.questions.detail,/1 保留: the decision is still open/);
});

test('#2510: a finding a later request gave as settled is verified again: a decision no longer in force stops the merge',()=>{
 const chain=reviewChain([{head:REVIEWED,result:FINDING_RESULT(1)},{result:'ok\nASC-REVIEW high=0 medium=0 low=0 question=0\n',finishedAt:'2026-12-10T00:00:00Z'}]);
 const first=chain[0].statusSha256;
 // The re-check's status records the finding it was given as settled (host-session writes review.decidedFindings).
 const given=(decision,{rebind=true}={})=>{
  const status=JSON.parse(fs.readFileSync(chain[1].file,'utf8'));status.review.schema='asc-review-evidence/v2';status.review.decidedFindings=[{id:`f-${first}-M1`,question:'r0-Q1',decision:'対象外',raisedAt:'2026-12-08T00:00:00Z'}];
  const bytes=JSON.stringify(status);fs.writeFileSync(chain[1].file,bytes);
  const entries=[chain[0],{...chain[1],status,statusSha256:sha256(bytes)}];
  const source=`asc-question-source r0-Q1 ${first}`;
  const comments=[comment(1,`asc-question-decision r0-Q1 ${decision}\n${source}`),...(rebind?[comment(2,`> 対象外でよい\n\nasc-question-finding f-${first}-M1 r0-Q1`)]:[])];
  return questions(`Relates to #1\n\n- asc-question r0-Q1 未確認 探した場所: 要求の文\n- ${source}\n`,entries,withComments(...comments),{bind:false}).result.items.find(i=>i.name==='reviewEvidence');
 };
 assert.equal(given('対象外').status,'pass',given('対象外').detail);
 const revoked=given('対象内');assert.equal(revoked.status,'fail');assert.match(revoked.detail,new RegExp(`f-${first}-M1 went to a later Reviewer as settled, and the decision is no longer in force`));
 assert.equal(given('対象外',{rebind:false}).status,'fail');
 // A recorded id whose review is neither in the chain nor carried by it is refused.
 const status=JSON.parse(fs.readFileSync(chain[1].file,'utf8'));status.review.schema='asc-review-evidence/v2';status.review.decidedFindings=[{id:`f-${'9'.repeat(64)}-M1`,question:'r0-Q1',decision:'対象外'}];
 const bytes=JSON.stringify(status);fs.writeFileSync(chain[1].file,bytes);
 const unknown=withEvidence(evidenceWorld(),[chain[0],{...chain[1],status,statusSha256:sha256(bytes)}]);
 assert.match(detail(unknown,'reviewEvidence'),/review\.decidedFindings names f-9{64}-M1, which is not a finding of a review this chain continues or carries/);
 // (CodeRabbit on 01513982e) The record that leaves findings out has its own schema: an older ASC, which reads only
 // asc-review-evidence/v1, refuses it, and the old schema with decidedFindings is refused here.
 const old=JSON.parse(fs.readFileSync(chain[1].file,'utf8'));old.review.schema='asc-review-evidence/v1';old.review.decidedFindings=[{id:`f-${first}-M1`,question:'r0-Q1',decision:'対象外'}];
 const oldBytes=JSON.stringify(old);fs.writeFileSync(chain[1].file,oldBytes);
 const refused=withEvidence(evidenceWorld(),[chain[0],{...chain[1],status:old,statusSha256:sha256(oldBytes)}]);
 assert.match(detail(refused,'reviewEvidence'),/no review record \(written by an older ASC\)/);
 assert.match(revoked.detail,/run a new first review of the whole PR/);
});

// #2510 (the shape of the new first review that stopped the PR, minimized): it carries an earlier review's questions; the
// decision owner decided Q2 対象外, the review answers C1 (Q1) resolved and Q2 decided, and keeps two Mediums with Q2's
// content. Bound to Q2, both are settled, and C1's resolved answer then confirms the 対象内 Q1 as a review without High or
// Medium does, so the PR passes by the regular steps; without the bindings it stops on the two Mediums.
test('#2510: a carried first review keeping two Mediums of a decided question passes once both are bound to it',async()=>{
 const source='1'.repeat(64),q=n=>`r0-${source}-Q${n}`;
 const result=['## ASC questions','None','','## ASC findings','- C1: resolved',`- ${q(2)}: resolved (decided: 対象外)`,'- M1 (the earlier C2, still holds. Medium)','- M2 (the earlier C3, still holds. Medium)','',
  '```asc-findings',JSON.stringify([{id:'M1',severity:'Medium',where:'a:1',counterexample:'x -> y'},{id:'M2',severity:'Medium',where:'b:1',counterexample:'x -> y'}]),'```','ASC-REVIEW high=0 medium=2 low=0 question=0',''].join('\n');
 const entries=reviewChain([{result,review:{carriedQuestions:[{source,count:2,result:'## ASC questions\nQ1 the checks\nQ2 the workflow contents\nASC-REVIEW high=0 medium=0 low=0 question=2\n',raisedAt:'2026-12-07T00:00:00Z'}]}}]),sha=entries[0].statusSha256;
 const sources=[1,2].map(n=>`asc-question-source ${q(n)} ${source}`);
 const body=`Relates to #1\n\n- asc-question ${q(1)} 対象内: resolved by the review\n- ${sources[0]}\n- asc-question ${q(2)} 未確認 探した場所: the apply PR\n- ${sources[1]}\n`;
 const decided=comment(1,`> 3件とも対象外でよい\n\nasc-question-decision ${q(2)} 対象外\n${sources[1]}`);
 const check=(...more)=>questions(body,entries,w=>{withComments(decided,...more)(w);w.compare[`main...${HEAD}`]={status:'ahead',files:[],merge_base_commit:{sha:MB}};},{bind:false});
 const bound=check(comment(2,`asc-question-finding f-${sha}-M1 ${q(2)}\nasc-question-finding f-${sha}-M2 ${q(2)}\n\n> 同じ中身なので対象外でよい`));
 assert.equal(bound.result.passed,true,JSON.stringify(bound.result.items.filter(i=>i.status!=='pass'&&i.status!=='info'&&i.status!=='not-applicable')));
 assert.equal(bound.found.status,'pass');assert.match(bound.found.detail,/2 question\(s\) recorded: 1 対象内 and re-checked, 1 未確認 \(decided 1\)/);
 const unbound=check();assert.equal(unbound.result.passed,false);
 assert.match(detail(unbound.result,'reviewEvidence'),new RegExp(`not settled by a decision of the decision owner \\(f-${sha}-M1, f-${sha}-M2\\)`));
 // (CodeRabbit on 9feb4b5e6) review-run reads the questions as merge-check does: with both Mediums settled, Q1 is
 // re-checked (askedBy clean), not one to handle or re-check again; with one settled or none, as verified.
 const {decidedQuestions}=await import('../src/review-run.mjs');
 const verified=verifyEvidenceChain(entries,{allowOpenLast:true});assert.equal(verified.ok,true,verified.reason);
 const cleanOf=list=>list.find(x=>x.id===q(1))?.askedBy.at(-1)?.clean;
 assert.equal(cleanOf(verified.questions),false);
 assert.equal(cleanOf(decidedQuestions(entries,verified,{settled:new Map([[`f-${sha}-M1`,{}],[`f-${sha}-M2`,{}]])})),true);
 assert.equal(cleanOf(decidedQuestions(entries,verified,{settled:new Map([[`f-${sha}-M1`,{}]])})),false);
 assert.equal(decidedQuestions(entries,verified,null),verified.questions);
 // A binding line right after the quote is part of the quote: not read, and the reason is named.
 const lazy=check(comment(2,`> 同じ中身なので対象外でよい\nasc-question-finding f-${sha}-M1 ${q(2)}\nasc-question-finding f-${sha}-M2 ${q(2)}`));
 assert.equal(lazy.result.passed,false);assert.match(detail(lazy.result,'reviewEvidence'),/lines not taken: comment 2: no "asc-question-finding" line is read as a record: write it at the start of its own line \(no list mark\), outside code and quotes/);
});
// #2504: merge-check reads the Git inventories its judgement keeps (the PR branch mapping, the aliases, the worktrees)
// once for the judgement and once at its final boundary, not again at the end of each part. The boundary still reads
// later than the judgement: a change made after the record was judged, while GitHub is still read, fails the check.
test('#2504: a branch mapping changed after the record was judged fails at the final boundary, with or without --review-status',t=>{
 const root=tempDir('asc-late-mapping-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>{const p=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','test');git('config','user.email','test@example.invalid');git('remote','add','origin',`https://github.com/${REPO}.git`);
 git('commit','--allow-empty','-qm','base');const baseSha=git('rev-parse','HEAD');
 git('commit','--allow-empty','-qm','head');const head=git('rev-parse','HEAD'),common=path.join(repo,'.git');
 const w=evidenceWorld();w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:baseSha}};
 // The change is made when the PR HEAD's check runs are read: after the review record and the open findings were judged
 // (#2546 reads the base rules before them).
 let change=null;
 w.fail=args=>{if(change&&String(args[1]).startsWith(`repos/${REPO}/commits/${head}/check-runs`)){const c=change;change=null;c();}return false;};
 const upstream=()=>{git('config','branch.feature.remote','origin');git('config','branch.feature.merge','refs/heads/feature');};
 const reset=()=>{spawnSync('git',['-C',repo,'config','--unset','branch.feature.remote']);spawnSync('git',['-C',repo,'config','--unset','branch.feature.merge']);};
 const withStatus=()=>mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:reviewChain([{head,mergeBase:baseSha,branch:'feature',target:repo,gitDir:common,gitCommonDir:common}])},{runner:runner(w),sleep:()=>{}});
 const withoutStatus=()=>mergeCheck({repo:REPO,pr:7,head,base:'main',reviewed:head},{runner:runner(w),sleep:()=>{},localWorktree:repo});
 for(const [check,name] of [[withStatus,'reviewEvidence'],[withoutStatus,'openFindings']]){
  reset();
  const same=check();assert.equal(status(same,name),'pass',detail(same,name));
  change=upstream;
  const changed=check();assert.equal(change,null,'the change was not made');
  assert.equal(changed.passed,false);assert.equal(status(changed,name),'fail');assert.match(detail(changed,name),/PR branch mapping:.*changed during validation/);
 }
});

// #2611: merge-check shows where the request of a new first review asked with a restart request of the record came from.
test('#2611: the request of a new first review is shown as review-run\'s, changed after, or without review-run\'s record',t=>{
 const root=tempDir('asc-restart-origin-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>{const p=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.name','test');git('config','user.email','test@example.invalid');git('remote','add','origin',`https://github.com/${REPO}.git`);
 git('commit','--allow-empty','-qm','base');const baseSha=git('rev-parse','HEAD');
 git('commit','--allow-empty','-qm','head');const head=git('rev-parse','HEAD'),common=path.join(repo,'.git');
 const w=evidenceWorld();w.pr.headRefOid=head;w.pr.baseRefOid=baseSha;w.compare[`main...${head}`]={status:'ahead',files:[],merge_base_commit:{sha:baseSha}};
 const state=path.join(common,'asc-review');fs.mkdirSync(state,{recursive:true});
 const prompt=path.join(state,'restart-002.md'),text='元要求\n';fs.writeFileSync(prompt,text);
 fs.writeFileSync(path.join(state,'restart-002.json'),JSON.stringify({schema:'asc-review-restart-request/v1',at:null,source:'/x/request.md',requestSha256:sha256(Buffer.from(text))}));
 // The review's status.json names the digest of the bytes it read (host-session's promptSha256); `read` overrides it.
 const check=(read=sha256(Buffer.from(text)))=>mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:reviewChain([{head,mergeBase:baseSha,branch:'feature',target:repo,gitDir:common,gitCommonDir:common,promptFile:prompt,...(read?{promptSha256:read}:{})}])},{runner:runner(w),sleep:()=>{}});
 let r=check();assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));
 assert.match(detail(r,'reviewEvidence'),/新しい初回の依頼（.*restart-002\.md）の出所: review-runが書いたもの（変えていない）/);
 fs.appendFileSync(prompt,'手で足した行\n');
 // The review read what review-run wrote; the file changed after it.
 r=check();assert.match(detail(r,'reviewEvidence'),/出所: review-runが書いたもの（変えていない）.*今: レビューが読んだ後に変わった/);
 // The review read other bytes (the file changed before the review and was restored after): changed at use.
 fs.writeFileSync(prompt,text);
 r=check(sha256(Buffer.from('別の依頼\n')));assert.match(detail(r,'reviewEvidence'),/出所: review-runが書いた後に変えたもの/);
 // A status.json of an older host-session (no digest): its own origin.
 r=check(null);assert.match(detail(r,'reviewEvidence'),/出所: 古い版のhost-sessionの記録/);
 assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));
 fs.rmSync(path.join(state,'restart-002.json'));
 r=check();assert.match(detail(r,'reviewEvidence'),/出所: review-runが書いた記録が無い（手で作ったか、古い版のreview-runが書いた）/);
 // #2611 (3): the origin is shown, never judged: a request without review-run's record still passes (the original request,
 // the scope and the carried findings decide).
 assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));
 // A first review that carried open findings, asked with a request written by hand outside the record.
 const byHand=path.join(root,'req.md');fs.writeFileSync(byHand,'手で書いた依頼\n');
 r=mergeCheck({repo:REPO,pr:7,head,base:'main',reviewStatus:reviewChain([{head,mergeBase:baseSha,branch:'feature',target:repo,gitDir:common,gitCommonDir:common,promptFile:byHand,review:{carried:{statusSha256:['a'.repeat(64)],high:0,medium:1}}}])},{runner:runner(w),sleep:()=>{}});
 assert.match(detail(r,'reviewEvidence'),/req\.md）の出所: review-runが書いた記録が無い/,detail(r,'reviewEvidence'));
 assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));
});

// CodeRabbit on #2507: one judgement shares the reads of a branch mapping only within one worktree. With
// extensions.worktreeConfig two worktrees of one repository track differently, so each is read on its own.
test('#2504: worktrees with their own configuration are not mapped from another worktree\'s reads',t=>{
 const root=tempDir('asc-worktree-config-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),a=path.join(root,'a'),b=path.join(root,'b');fs.mkdirSync(repo);
 const git=(cwd,...args)=>{const p=spawnSync('git',['-C',cwd,...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 git(repo,'init','-q','-b','main');git(repo,'config','user.name','test');git(repo,'config','user.email','test@example.invalid');git(repo,'remote','add','origin',`https://github.com/${REPO}.git`);
 git(repo,'commit','--allow-empty','-qm','base');git(repo,'config','extensions.worktreeConfig','true');
 git(repo,'worktree','add','-q','-b','feature',a);git(repo,'worktree','add','-q','--detach',b);
 git(a,'config','--worktree','branch.feature.remote','origin');git(a,'config','--worktree','branch.feature.merge','refs/heads/feature');
 git(b,'config','--worktree','branch.feature.remote','origin');git(b,'config','--worktree','branch.feature.merge','refs/heads/not-feature');
 const snapshots=new Map();
 assert.deepEqual(prReviewBranches(a,REPO,'feature',{snapshots,deferBoundary:true}).branches,['feature']);
 assert.throws(()=>prReviewBranches(b,REPO,'feature',{snapshots,deferBoundary:true}),/mapped to a different remote ref/,'b is read with its own tracking');
 assert.throws(()=>prReviewBranches(b,REPO,'feature',{snapshots:new Map()}),/mapped to a different remote ref/);
 // The final boundary reads each worktree on its own too: c does not track the PR branch, so its mapping differs from a's,
 // and the boundary that reads both again finds each unchanged (CodeRabbit on #2507).
 const c=path.join(root,'c');git(repo,'worktree','add','-q','--detach',c);
 const both=new Map();
 assert.equal(prReviewBranches(a,REPO,'feature',{snapshots:both,deferBoundary:true}).explicit,true);
 assert.equal(prReviewBranches(c,REPO,'feature',{snapshots:both,deferBoundary:true}).explicit,false);
 verifyRetainedSplitSnapshots(both);
});
// The provisional decision of a question about the target's spec (review.md「質問の処置」) rides on the 未確認 line;
// it is not the decision owner's record, so merge-check still stops until the owner decides.
test('questions: a provisional decision on an 未確認 line does not settle the question',()=>{
 const entries=asking(1),sources=verifyEvidenceChain(entries).questions.map(q=>`asc-question-source ${q.id} ${q.source}`);
 const body='Relates to #1\n\nasc-question r0-Q1 未確認 探した場所: 要求の文、scripts/の呼出し元。仮の決定: 先頭の--quietだけを読む（依頼の文言どおり）\n'+sources.join('\n');
 const open=questions(body,entries,()=>{},{bind:false});assert.equal(open.result.passed,false);assert.match(open.found.detail,/without a decision/);
 const decided=questions(body,entries,withComments(comment(1,'asc-question-decision r0-Q1 対象外\n'+sources[0])),{bind:false});
 assert.equal(decided.result.passed,true,decided.found.detail);
});

// A PR of 250 or more commits: the pull request commits route stops at 250, so the commits are read from the compare route
// between full SHAs, and the distinct SHAs read must match both compare's total_commits and the PR's commit count.
test('a PR of 250 or more commits is read in full from compare and its closing keywords are listed',()=>{
 const P1='f'.repeat(40),sha=i=>i.toString(16).padStart(40,'0');
 const list=(n,keywordAt)=>Array.from({length:n},(_,i)=>({sha:i===n-1?HEAD:sha(i),commit:{message:i===keywordAt?'fix: z\n\nCloses #9':'feat: x'}}));
 const answer=(rows,total=rows.length)=>p=>({status:'ahead',total_commits:typeof total==='function'?total(p):total,commits:rows.slice((p-1)*100,p*100),files:[]});
 const many=(n,keywordAt=-1,count=n)=>{const w=world();w.commits=list(n,keywordAt);w.pr.commits={totalCount:count};w.compare[`${MAIN}...${HEAD}`]=answer(w.commits);return w;};
 const compareReads=log=>log.filter(a=>a[1]?.startsWith(`repos/${REPO}/compare/${MAIN}...${HEAD}`)).map(a=>a[1].split('?')[1]);
 for(const [n,at] of [[249,200],[250,249],[251,250],[281,270]]){
  const log=[],result=run(many(n,at),{},log),closing=result.items.find(i=>i.name==='closing');
assert.equal(result.passed,true,`${n} commits`);assert.equal(closing.status,'info');
  assert.deepEqual(closing.commits,[{sha:at===n-1?HEAD:sha(at),ref:'Closes #9'}],`${n} commits`);
  assert.deepEqual(compareReads(log),n<250?[]:Array.from({length:Math.ceil(n/100)},(_,i)=>`per_page=100&page=${i+1}`),`${n} commits`);
 }
 // Below 250 the result is the same as before (the count of the PR is not needed there).
 const small=many(3,1);delete small.pr.commits;assert.equal(run(small).passed,true);
 const closingOf=w=>{const result=run(w);return {passed:result.passed,closing:result.items.find(i=>i.name==='closing')};};
 const refused=(w,why)=>{const r=closingOf(w);assert.equal(r.passed,false);assert.equal(r.closing.status,'unreadable');assert.match(r.closing.detail,why);};
 // 250 listed and no PR count: not read in full.
 const noCount=many(281);delete noCount.pr.commits;refused(noCount,/commit count could not be read/);
 // A page that fails in the middle.
 const broken=many(281);broken.fail=args=>args[1].startsWith(`repos/${REPO}/compare/${MAIN}...${HEAD}`)&&args[1].endsWith('page=2');refused(broken,/HTTP 502/);
 // The PR counts another number than compare.
 refused(many(281,-1,282),/read 281 distinct commits; compare .* counts 281 and the PR 282/);
 // A PR from a fork: compare between full SHAs reads it the same way.
 const fork=many(281,270);fork.pr.headRepository={nameWithOwner:'f/r'};const forked=closingOf(fork).closing;
 assert.equal(forked.status,'info');assert.deepEqual(forked.commits.map(c=>c.ref),['Closes #9']);
 // A page repeated (the list moved while it was read): the distinct count is short.
 const repeated=many(281);repeated.compare[`${MAIN}...${HEAD}`]=p=>answer(repeated.commits)(p===2?1:p);refused(repeated,/read \d+ of 281 items|distinct commits/);
 // The head moved while it was read: compare's total changes between pages, or the commits read do not include the head.
 const moved=many(281);moved.compare[`${MAIN}...${HEAD}`]=answer(moved.commits,p=>p===1?281:282);refused(moved,/total_commits changed/);
 const other=many(281);other.commits[280]={sha:sha(999),commit:{message:'x'}};other.compare[`${MAIN}...${HEAD}`]=answer(other.commits);refused(other,/do not include the PR head/);
 // No full base SHA to compare from.
 const noBase=many(281);noBase.pr.baseRefOid='main';refused(noBase,/not a full SHA/);
 const shortSha=many(281);shortSha.commits[5]={...shortSha.commits[5],sha:'123'};shortSha.compare[`${MAIN}...${HEAD}`]=answer(shortSha.commits);refused(shortSha,/no full SHA/);
 const noSha=many(281);noSha.commits[5]={commit:noSha.commits[5].commit};noSha.compare[`${MAIN}...${HEAD}`]=answer(noSha.commits);refused(noSha,/no full SHA/);
 const noMsg=many(281);noMsg.commits[5]={sha:noMsg.commits[5].sha};noMsg.compare[`${MAIN}...${HEAD}`]=answer(noMsg.commits);refused(noMsg,/no readable message/);
 // After merge: the merge commit's first parent (not the base tip or baseRefOid) is compared with the PR head.
 const merged=(parents)=>{const w=many(281,270);Object.assign(w.pr,{state:'MERGED',merged:true,mergedAt:'2026-12-01T00:00:00Z',mergeCommit:{oid:MERGE}});w.compare[`${MERGE}...main`]='ahead';
  w.commitInfo[MERGE]={commit:{tree:{sha:'t1'}},parents};w.commitInfo[HEAD]={commit:{tree:{sha:'t1'}}};w.compare[`${P1}...${HEAD}`]=w.compare[`${MAIN}...${HEAD}`];delete w.compare[`${MAIN}...${HEAD}`];w.issues[9]={state:'closed',state_reason:'completed'};w.pr.body='';return w;};
 const after=w=>mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',afterMerge:true},{runner:runner(w)}).items.find(i=>i.name==='issues');
 // Merge (two parents) and squash (one parent: the base tip before the merge).
 for(const parents of [[{sha:P1},{sha:HEAD}],[{sha:P1}]]){
  const issues=after(merged(parents));
  assert.deepEqual(issues.closing.map(e=>[e.issue,e.via,e.state]),[['o/r#9',['commit'],'closed']]);assert.equal(issues.unreadable,undefined);
 }
 // Rebase: the merge commit is the last rewritten commit and its first parent the one before it; that parent's merge base
 // with the PR head is still the PR's fork point, so compare from it lists the PR's own commits.
 const R1='9'.repeat(40),rebased=merged([{sha:R1}]);rebased.compare[`${R1}...${HEAD}`]=rebased.compare[`${P1}...${HEAD}`];delete rebased.compare[`${P1}...${HEAD}`];
 assert.deepEqual(after(rebased).closing.map(e=>[e.issue,e.via,e.state]),[['o/r#9',['commit'],'closed']]);
 // A pass of a 281-commit PR is written and the merge hook lets its gh pr merge through (only after the pass).
 const repo=tempDir('asc-mc-2854-');try{
  const git=(...args)=>{const p=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  git('init','-q','--template=');git('-c','user.name=t','-c','user.email=t@e','commit','-q','--allow-empty','-m','init');
  const decide=c=>toolDecision({session_id:'s',cwd:repo,tool_name:'Bash',tool_input:{command:c}},{env:{ASC_MERGE_GUARD:'1'}}),command=`gh pr merge 7 --repo ${REPO} --merge --match-head-commit ${HEAD}`;
  assert.equal(decide(command)?.decision,'deny');
  const result=run(many(281,270));assert.equal(result.passed,true);assert.equal(writeEvidence(result,{cwd:repo}).written,true,JSON.stringify(writeEvidence(result,{cwd:repo})));assert.equal(decide(command),null);
 }finally{fs.rmSync(repo,{recursive:true,force:true});}
 // After merge a count that does not match stays unreadable, never absent.
 const short=merged([{sha:P1},{sha:HEAD}]);short.pr.commits={totalCount:300};
 const issues=after(short);assert.deepEqual(issues.closing,[]);assert(issues.unreadable.some(u=>u.startsWith('commit messages: read 281 distinct commits')));
});

// The small-code tier: one first review without High, then remediation commits, merges without a re-check when the tier
// merge-check computes at the PR HEAD (from the base's config, or the distributed default without one) is small-code.
const SMALL_MEDIUM='## ASC findings\n- M1: x\n\n```asc-findings\n[{"id":"M1","severity":"Medium","where":"a:1","counterexample":"x -> y"}]\n```\nASC-REVIEW high=0 medium=1 low=0\n';
const smallWorld=(files,{config,after=true}={})=>{
 const w=evidenceWorld();
 w.prFiles=files.map(([filename,patch='+x',status='modified'])=>({filename,status,additions:1,deletions:0,changes:1,patch}));
 w.compare[`main...${HEAD}`]={status:'ahead',merge_base_commit:{sha:MB},total_commits:2,files:w.prFiles};
 if(config!==undefined)w.lightConfig=config;
 w.commitInfo[HEAD]={...(after?{parents:[{sha:REVIEWED}]}:{}),commit:{tree:{sha:'THx'}}};w.commitInfo[MB]={commit:{tree:{sha:'TBx'}}};w.commitInfo.main={commit:{tree:{sha:'TBx'}}};
 w.commitInfo[REVIEWED]={...w.commitInfo[REVIEWED],commit:{tree:{sha:'TRx'}}};
 return w;
};
test('small-code: one first review with Medium and a remediation commit passes without a re-check (distributed default, no config)',()=>{
 const code=[['src/util.mjs'],['test/util.test.mjs','+test("a",()=>{})','added']];
 const r=withEvidence(smallWorld(code),reviewChain([{head:REVIEWED,result:SMALL_MEDIUM}]));
 assert.equal(status(r,'reviewEvidence'),'pass',detail(r,'reviewEvidence'));assert.match(detail(r,'reviewEvidence'),/1 Medium finding\(s\) of the one first review without High need no re-check: the tier at .* is small-code/);
 assert.equal(status(r,'reviewedHead'),'pass',detail(r,'reviewedHead'));assert.match(detail(r,'reviewedHead'),/after one first review without High/);
 assert.equal(r.passed,true,JSON.stringify(r.items.filter(i=>!['pass','info','not-applicable'].includes(i.status))));
 // A Medium that cannot be identified (no catalogue) is not taken: the problem of before stands.
 assert.match(detail(withEvidence(smallWorld(code),reviewChain([{head:REVIEWED,medium:1}])),'reviewEvidence'),/cannot be identified/);
 // A base that enables the light path with its limits: the same.
 assert.equal(withEvidence(smallWorld(code,{config:{enabled:true}}),reviewChain([{head:REVIEWED,result:SMALL_MEDIUM}])).passed,true);
});
test('small-code: High, a normal tier at the PR HEAD, a re-check chain and an unreadable tier keep the re-check',()=>{
 const code=[['src/util.mjs']];
 // Any High: the re-check stays (the Medium path is not taken, and the commit after needs its re-check).
 const high=withEvidence(smallWorld(code),reviewChain([{head:REVIEWED,high:1}]));
 assert.equal(high.passed,false);assert.equal(status(high,'reviewEvidence'),'fail');assert.doesNotMatch(detail(high,'reviewEvidence')+detail(high,'reviewedHead'),/small-code/);
 for(const [name,files,config] of [['6 files',['a','b','c','d','e','f'].map(n=>[`src/${n}.mjs`])],['a protected path',[['src/auth.mjs']]],['merging',[['src/merge-util.mjs']]],['a removed file',[['src/util.mjs','-x','removed']]],['a renamed file',[['src/util.mjs','+x','renamed']]],['enabled:false at the base',code,{enabled:false}],['smallCode:false at the base',code,{smallCode:false}]]){
  const medium=withEvidence(smallWorld(files,{config,after:false}),reviewChain([{head:REVIEWED,result:SMALL_MEDIUM}]));
  assert.equal(status(medium,'reviewEvidence'),'fail',name);assert.match(detail(medium,'reviewEvidence'),/not the small-code tier at the PR HEAD \(the tier at .* is normal/,name);
  const later=withEvidence(smallWorld(files,{config}),reviewChain([{head:REVIEWED}]));
  assert.equal(status(later,'reviewedHead'),'fail',name);assert.match(detail(later,'reviewedHead'),/is not a merge; review the new commits; not the small-code tier at the PR HEAD/,name);
 }
 // A deploy on merge at the base (a workflow the merge's push starts, or deployOnMerge): the tier stays, but a Medium needs
 // its re-check, and after the review only commits that change test files alone pass.
 const publish='on:\n  push:\njobs:\n  j:\n    steps:\n      - run: npm publish\n';
 for(const [name,make] of [['a workflow',()=>{const w=smallWorld(code);w.workflows={'d.yml':publish};return w;}],['deployOnMerge',()=>smallWorld(code,{config:{deployOnMerge:true}})]]){
  const medium=withEvidence(make(),reviewChain([{head:REVIEWED,result:SMALL_MEDIUM}]));
  assert.equal(status(medium,'reviewEvidence'),'fail',name);assert.match(detail(medium,'reviewEvidence'),/is small-code .*, but the merge starts a deploy .*, so a Medium needs its re-check/,name);
  const fix=withEvidence(make(),reviewChain([{head:REVIEWED}]));
  assert.equal(status(fix,'reviewedHead'),'fail',name);assert.match(detail(fix,'reviewedHead'),/after the review changes no file, not test files only: it needs its re-check/,name);
  const code2=make();code2.compare[`${REVIEWED}...${HEAD}`]={status:'ahead',files:[{filename:'src/util.mjs'}],merge_base_commit:{sha:REVIEWED}};
  assert.match(detail(withEvidence(code2,reviewChain([{head:REVIEWED}])),'reviewedHead'),/changes src\/util\.mjs, not test files only/,name);
  const tests=make();tests.compare[`${REVIEWED}...${HEAD}`]={status:'ahead',files:[{filename:'test/util.test.mjs'}],merge_base_commit:{sha:REVIEWED}};
  const ok=withEvidence(tests,reviewChain([{head:REVIEWED}]));
  assert.equal(status(ok,'reviewedHead'),'pass',`${name}: ${detail(ok,'reviewedHead')}`);assert.match(detail(ok,'reviewedHead'),/without High or Medium \(the merge starts a deploy/,name);
 }
 // A chain with a re-check is read as before (the quick path is for one first review only).
 const rechecked=withEvidence(smallWorld(code),reviewChain([{head:REVIEWED,result:SMALL_MEDIUM},{head:REVIEWED}]));
 assert.equal(rechecked.passed,false);assert.doesNotMatch(detail(rechecked,'reviewedHead'),/small-code/);
 // The tier cannot be read: the result of before stands (fail), with the reason.
 const broken=smallWorld(code);broken.lightConfigError='HTTP 502';
 const unread=withEvidence(broken,reviewChain([{head:REVIEWED}]));
 assert.equal(status(unread,'reviewedHead'),'fail');assert.match(detail(unread,'reviewedHead'),/could not be read/);
 // A PR HEAD that does not descend from the reviewed HEAD.
 const apart=smallWorld(code);apart.compare[`${REVIEWED}...${HEAD}`]={status:'diverged',files:[],merge_base_commit:{sha:MB}};
 assert.match(detail(withEvidence(apart,reviewChain([{head:REVIEWED}])),'reviewedHead'),/does not descend from the reviewed HEAD/);
});
// (CodeRabbit on 9a282cccf) An empty commit (git commit --allow-empty: the tree of its parent) is no fix of an open Medium;
// a commit that changes the tree is, and the tree that cannot be read is no change.
test('small-code: an empty commit after a review with an open Medium does not pass, and a real change does',()=>{
 const code=[['src/util.mjs']];
 const real=withEvidence(smallWorld(code),reviewChain([{head:REVIEWED,result:SMALL_MEDIUM}]));
 assert.equal(status(real,'reviewedHead'),'pass',detail(real,'reviewedHead'));
 for(const [name,edit] of [['an empty commit',w=>{w.commitInfo[REVIEWED].commit.tree.sha='THx';}],['an unreadable tree',w=>{delete w.commitInfo[REVIEWED].commit;}]]){
  const w=smallWorld(code);edit(w);
  const r=withEvidence(w,reviewChain([{head:REVIEWED,result:SMALL_MEDIUM}]));
  assert.equal(r.passed,false,name);assert.equal(status(r,'reviewedHead'),'fail',name);
  assert.match(detail(r,'reviewedHead'),/Medium finding\(s\) are open and no commit after the reviewed HEAD .* changes a file \(an empty commit is no fix\)/,name);
 }
 // No Medium: an empty commit after the review passes as before (nothing to fix).
 const w=smallWorld(code);w.commitInfo[REVIEWED].commit.tree.sha='THx';
 assert.equal(status(withEvidence(w,reviewChain([{head:REVIEWED}])),'reviewedHead'),'pass');
});
test('small-code: a Medium with no fix commit after the review does not pass',()=>{
 const open=withEvidence(smallWorld([['src/util.mjs']],{after:false}),reviewChain([{head:HEAD,result:SMALL_MEDIUM}]));
 assert.equal(open.passed,false);assert.equal(status(open,'reviewEvidence'),'pass');
 assert.match(detail(open,'reviewedHead'),/Medium finding\(s\) are open and no commit after the reviewed HEAD .* fixes them/);
});
test('small-code: a PR that passes today passes the same way (the reviewed HEAD is the PR HEAD, no Medium), with no tier read',()=>{
 const log=[],w=smallWorld([['src/util.mjs']],{after:false});
 const r=mergeCheck({repo:REPO,pr:7,head:HEAD,base:'main',reviewStatus:reviewChain([{head:HEAD}])},{runner:runner(w,log),sleep:()=>{}});
 assert.equal(status(r,'reviewedHead'),'pass');assert.match(detail(r,'reviewedHead'),/the PR HEAD is the reviewed HEAD/);
 assert(!log.some(args=>/light-path\.json/.test(args[1]??'')),'no tier read where nothing would stop');
});
test('small-code: a Medium with a finding record given to a Reviewer as settled, or a malformed one, keeps the re-check',()=>{
 const code=[['src/util.mjs'],['test/util.test.mjs','+test("a",()=>{})','added']];
 const carried='a'.repeat(64);
 for(const [name,decided,pattern] of [
  ['a finding given as settled',[{id:`f-${carried}-M1`,question:'r0-Q1',decision:'対象外',raisedAt:'2026-12-07T00:00:00Z'}],/f-a{64}-M1 went to a later Reviewer as settled/],
  ['a malformed record',[{id:'not-a-finding-id',decision:'対象外'}],/review\.decidedFindings names not-a-finding-id/],
  ['a record without an id',[{decision:'対象外'}],/review\.decidedFindings names undefined/]]){
  const chain=reviewChain([{head:REVIEWED,result:SMALL_MEDIUM,review:{schema:'asc-review-evidence/v2',carried:{statusSha256:[carried],high:0,medium:1},decidedFindings:decided}}]);
  const r=withEvidence(smallWorld(code),chain);
  assert.equal(r.passed,false,name);assert.equal(status(r,'reviewEvidence'),'fail',name);
  assert.match(detail(r,'reviewEvidence'),pattern,`${name}: ${detail(r,'reviewEvidence')}`);
  assert.doesNotMatch(detail(r,'reviewEvidence'),/need no re-check/,name);
 }
});
// (CodeRabbit on da9bdff20, Major) Without a deploy on merge too, a merge among the commits after the review is a clean
// merge of the base: a fix after an unclean merge does not hide it (checkReviewed stops at the fix, quickReviewed walks on).
test('small-code: an unclean merge followed by a fix commit keeps the re-check, also without a deploy on merge',()=>{
 const code=[['src/util.mjs']],MERGE='9'.repeat(40),ON='8'.repeat(40);
 const w=smallWorld(code);w.commitInfo[HEAD]={parents:[{sha:MERGE}],commit:{tree:{sha:'THx'}}};w.commitInfo[MERGE]={parents:[{sha:REVIEWED},{sha:ON}]};
 const r=withEvidence(w,reviewChain([{head:REVIEWED}]));
 assert.equal(r.passed,false);assert.equal(status(r,'reviewedHead'),'fail');
 assert.match(detail(r,'reviewedHead'),new RegExp(`${MERGE} after the review is not a clean merge of main: its merged parent ${ON} is not on main; it needs its re-check`),detail(r,'reviewedHead'));
 // The fix alone (no merge between): it passes without a re-check (control).
 assert.equal(withEvidence(smallWorld(code),reviewChain([{head:REVIEWED}])).passed,true);
});
// (CodeRabbit on da9bdff20) compare lists at most 300 files without saying it cut the list: a commit after the review with
// 300 files listed is unreadable where only test files may follow (a deploy on merge).
test('small-code: with a deploy on merge, a commit after the review that lists 300 files is unreadable, not test files only',()=>{
 const w=smallWorld([['src/util.mjs']],{config:{deployOnMerge:true}});
 const many=Array.from({length:300},(_,i)=>({filename:`test/t${i}.test.mjs`}));
 w.compare[`${REVIEWED}...${HEAD}`]={status:'ahead',files:many,merge_base_commit:{sha:REVIEWED}};
 const r=withEvidence(w,reviewChain([{head:REVIEWED}]));
 assert.equal(status(r,'reviewedHead'),'fail');assert.match(detail(r,'reviewedHead'),/reach the 300-file limit of compare/);
 w.compare[`${REVIEWED}...${HEAD}`]={status:'ahead',files:many.slice(1),merge_base_commit:{sha:REVIEWED}};
 assert.equal(status(withEvidence(w,reviewChain([{head:REVIEWED}])),'reviewedHead'),'pass','299 test files (control)');
});
// (CodeRabbit on da9bdff20) A docs change is small-code only without a reason against the tier: smallCode:false or the
// small-code limits at the base make it normal (its commits after the review then need their re-check).
test('small-code: a docs change with smallCode:false or over the small-code limits at the base is not small-code',()=>{
 const docs=[['docs/a.md'],['docs/b.md']];
 for(const [name,config] of [['smallCode:false',{smallCode:false}],['smallCodeMaxFiles:1',{smallCodeMaxFiles:1}]]){
  const r=withEvidence(smallWorld(docs,{config}),reviewChain([{head:REVIEWED}]));
  assert.equal(status(r,'reviewedHead'),'fail',name);assert.match(detail(r,'reviewedHead'),/not the small-code tier at the PR HEAD \(the tier at .* is normal/,`${name}: ${detail(r,'reviewedHead')}`);
 }
 assert.equal(status(withEvidence(smallWorld(docs),reviewChain([{head:REVIEWED}])),'reviewedHead'),'pass','the default (control)');
});
