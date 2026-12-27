// A reached question whose answer two re-checks left unresolved, decided 対象外 by the decision owner, then a new first
// review of the whole PR (the limit's restart) that carries that answer: host-session, review-run and merge-check read
// the same chain through their own entry points and settle the same finding (question-decisions.mjs chainFindingList is
// the one list of the chain's findings all three bind decisions to). Before it, review-run built its own list without the
// carried question's source and called the decision no longer in force while merge-check passed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionOptions} from '../src/host-session.mjs';
import {runReviewRun,reviewRuns} from '../src/review-run.mjs';
import {mergeCheck} from '../src/merge-check.mjs';
import {loadReviewStatus,findingFullId,carriedQuestionId} from '../src/review-evidence.mjs';
import {git,setup,CLEAN,stateOf,shellWords,splitChain} from './helpers/review-run-fixtures.mjs';

const ASKED='## ASC questions\nQ1 whether the input reaches add\n\n## ASC findings\nNone.\nASC-REVIEW high=0 medium=0 low=0 question=1\n';
const UNRESOLVED='## ASC findings\n- r0-Q1: unresolved (lib/calc.mjs:1, a string still reaches add)\nASC-REVIEW high=0 medium=1 low=0 question=0\n';
const at='2099-01-01T00:00:00Z';
const comment=(id,body)=>({id,body,author_association:'OWNER',user:{id:5,login:'owner'},created_at:at,updated_at:at});
// One GitHub for the three readers: the branch's one open PR (7) and its comments; merge-check's PR and compare reads too.
const github=(f,comments)=>{
 const ok=data=>({status:0,stdout:JSON.stringify(data),stderr:''});
 const answer=args=>{
  const route=args[1]??'';
  if(route.startsWith('repos/o/r/pulls?'))return [{number:7,head:{ref:'feature',repo:{full_name:'o/r'}}}];
  if(route==='repos/o/r/issues/7')return {comments:comments().length};
  if(route.startsWith('repos/o/r/issues/7/comments?'))return comments();
  return undefined;
 };
 const gh=args=>{const data=answer(args);if(data===undefined)throw Error(`unexpected ${args[1]}`);return data;};
 const runner=asked=>{
  const args=asked[0]==='api'&&asked[1]==='--hostname'?[asked[0],...asked.slice(3)]:asked;
  const data=answer(args);if(data!==undefined)return ok(data);
  const head=git(f.repo,'rev-parse','HEAD'),start=git(f.repo,'merge-base','main','HEAD');
  const pr={number:7,state:'OPEN',isDraft:false,merged:false,headRefOid:head,headRefName:'feature',headRepository:{nameWithOwner:'o/r'},baseRefName:'main',baseRefOid:start,mergeStateStatus:'CLEAN',isMergeQueueEnabled:false,isInMergeQueue:false,body:'Relates to #1',closingIssuesReferences:{totalCount:0,nodes:[]}};
  if(args[1]==='graphql'&&/pullRequest\(/.test(args[3]??'')&&!/commits\(first|reviews\(first/.test(args[3]))return ok({data:{repository:{pullRequest:{...pr,reviewThreads:{totalCount:0,pageInfo:{hasNextPage:false,endCursor:null},nodes:[]}}}}});
  if(/^repos\/o\/r\/compare\/main\.\.\./.test(args[1]??''))return ok({status:'ahead',ahead_by:1,behind_by:0,files:[],merge_base_commit:{sha:start}});
  return {status:1,stdout:'',stderr:'HTTP 404'};
 };
 return {gh,runner};
};
const restartLine=out=>out.split('\n').find(l=>l.includes(' host-session claude '));
const launchArgs=line=>shellWords(splitChain(line.slice(line.lastIndexOf(': node ')+2))[0]).slice(3);
const reviewStatusFiles=out=>{const line=out.split('\n').find(l=>l.includes('merge-checkには --review-status '));assert(line,out);return line.slice(line.indexOf('--review-status ')+16).trim().split(/\s+/);};

// The first review asks Q1; two re-checks are told it is reached and answer it unresolved; the limit stops the chain.
async function capped(t){
 const f=setup(t);assert.equal(git(f.repo,'branch','--show-current'),'feature');git(f.repo,'config','remote.origin.url','https://github.com/o/r.git');
 let comments=[];const {gh,runner}=github(f,()=>comments);
 const launch=f.deps.runHostSession;f.deps.runHostSession=o=>launch({...o,gh});
 const run=(args=[])=>runReviewRun([f.repo,'--base','main',...args,'--test-command',f.given],{...f.deps,gh});
 fs.writeFileSync(f.requestFile,'addが文字列の数も数として足すようにする。\n');f.review(ASKED);
 assert.equal((await run(['--request-file',f.requestFile])).exitCode,0);
 const first=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir])[0];
 f.review(UNRESOLVED);
 for(const n of [1,2]){
  f.commit('lib/calc.mjs',`export const add=(a,b)=>Number(a)+Number(b)+${n}*0;\n`,`fix ${n}`);
  const r=await run(['--in-scope-question','r0-Q1']);assert.equal(r.exitCode,0,r.stdout);
 }
 const last=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir])[0];
 assert.equal(last.status.review.round,2);
 const answer=findingFullId(last.statusSha256,'r0-Q1');
 f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0;\n','fix 3');
 return {f,run,runner,setComments:list=>{comments=list;},source:first.statusSha256,answer};
}

for(const spelling of ['original','carried']){
 test(`after the limit's restart, host-session, review-run and merge-check settle the carried answer by one decision (${spelling} id)`,async t=>{
  const {f,run,runner,setComments,source,answer}=await capped(t),carried=carriedQuestionId(source,1);
  const named=spelling==='original'?'r0-Q1':carried;
  setComments([comment(1,`asc-question-decision ${named} 対象外\nasc-question-source ${named} ${source}\n\n> 対象外でよい`)]);
  const stop=await run();assert.notEqual(stop.exitCode,0,stop.stdout);
  const line=restartLine(stop.stdout);assert(line,stop.stdout);
  // host-session: the new first review is given the carried answer as settled, bound to the carried question.
  f.review(CLEAN);
  const state=await f.deps.runHostSession(sessionOptions(launchArgs(line)));
  assert.equal(state.status,'completed',state.error);assert.equal(state.review.kind,'initial');
  assert.deepEqual(state.review.decidedFindings.map(x=>[x.id,x.question,x.decision]),[[answer,carried,'対象外']],'host-session');
  assert(f.launches().at(-1).input.includes(`(${answer}): bound to ${carried}, decided 対象外`),'the Reviewer is told so');
  // review-run: the same finding is settled, not a decision "no longer in force", and the review can be submitted.
  const report=await run();
  assert.equal(report.exitCode,0,report.stdout);
  assert.doesNotMatch(report.stdout,/今のGitHubでは有効でない/,'review-run');
  // merge-check: the review evidence of the same chain passes with the same decision.
  const files=reviewStatusFiles(report.stdout),head=git(f.repo,'rev-parse','HEAD');
  const r=mergeCheck({repo:'o/r',pr:7,head,base:'main',reviewStatus:loadReviewStatus(files)},{runner,sleep:()=>{}});
  const evidence=r.items.find(i=>i.name==='reviewEvidence');
  assert.equal(evidence?.status,'pass',`merge-check: ${evidence?.detail}`);
  // The next re-check is given the finding again from the record, bound to the same question.
  f.commit('lib/calc.mjs','export const add=(a,b)=>Number(a)+Number(b)||0||0;\n','later');f.review(CLEAN);
  const next=await run();assert.equal(next.exitCode,0,next.stdout);
  assert(f.launches().at(-1).input.includes(`(${answer}): bound to ${carried}, decided 対象外`),'host-session, from the record');
  const [later]=loadReviewStatus([reviewRuns(stateOf(f)).at(-1).outputDir]);
  assert.deepEqual(later.status.review.decidedFindings.map(x=>[x.id,x.question]),[[answer,carried]]);
  // Counterexample: the decision withdrawn, all three leave the answer open.
  setComments([]);
  const withdrawn=await run();assert.match(withdrawn.stdout,/今のGitHubでは有効でない/,withdrawn.stdout);
  const again=mergeCheck({repo:'o/r',pr:7,head:git(f.repo,'rev-parse','HEAD'),base:'main',reviewStatus:loadReviewStatus(reviewStatusFiles(next.stdout))},{runner,sleep:()=>{}});
  assert.equal(again.items.find(i=>i.name==='reviewEvidence')?.status,'fail');
 });
}
