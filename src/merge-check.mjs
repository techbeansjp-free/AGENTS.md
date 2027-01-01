import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {settles,questionOpenAt,chainFindingList,sameRepositoryName} from './question-decisions.mjs';
import {riskGate,deployReasons,isWorkflowFile,textFacts,countedFiles,CONFIG_FILE,parseLightConfig,PROTECTED,smallCodeLimits,isTestFile} from './risk-check.mjs';
import {verifyLocalCheck} from './local-check.mjs';
import {restartOriginNote,restartRequestOrigin,testEvidence as defaultTestEvidence} from './review-run.mjs';
import {chainVerification} from './review-record.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {REVIEW_RUN_NAME,STATE_DIR,hiddenQuestionRecords,exampleQuestionRecords,verifyEvidenceChain,carriedProblem,MERGE_RESOLUTION_KIND,DELTA_KIND,unfencedLines,MAX_RECHECKS,resolveReviewLocation,questionCoverageProblem,reviewLocationProblem,verifyRetainedSplitSnapshots,retainReviewInventory,findingQuestion,openLastProblem,identifiedQuestions,headInBaseWay} from './review-evidence.mjs';
import {foreignBranchWorktree,openChain,readForeignWorktree,reviewStateDir} from './review-record.mjs';
import {currentBranch,readLedger,readDetachedLedger,questionRecordsInRange,validBranchName,prReviewBranches,relatedReviewBranches,reviewWorktreeLocations,commonDirOf,loadBaseReviewCoverage,reviewScopeContains,reviewRetirementChain,matchesPrReviewBranch} from './review-ledger.mjs';
import {originRepository} from './delegation-check.mjs';
import {shellArg} from './guidance-section.mjs';
import {REVIEW_ITEMS,REVIEW_EXIT} from './write-guidance.mjs';
import {baseMergeVerdict,reproducedMerge,MAX_BASE_MERGES} from './base-merge.mjs';
import {gitPathOutput,readGitOnce} from './source-limits.mjs';
import {distributionMatch as defaultDistributionMatch,releaseCacheDir,distributionLine,pathSetSha256} from './distribution-match.mjs';
import {defaultGhRunner,githubComGh,readOnlyGh,pages,OWNER,QUESTION_LINE,markedLines,QUESTION_DECISION_LINE,QUESTION_SOURCE_LINE,FINDING_QUESTION_LINE,FINDING_DECISION_LINE,sourceMatches,questionDecisions,settledFindings} from './question-decisions.mjs';

export {defaultGhRunner,githubComGh,readOnlyGh};

/**
 * Read-only merge check (#2003 K1; skills/asc/references/merge-grant.md「許可されたmergeの直前」, post-merge.md).
 * It reads GitHub through `gh api` GET routes and read-only GraphQL queries only, never merges, updates a branch or
 * reruns CI, and is not a merge permission: the grant in the conversation stays the Agent's judgement (SKILL.md).
 * Every item that cannot be read, is pending or is missing fails; nothing unreadable is reported as absent. The one
 * exception is the rulesets API answering GitHub's exact "not on this plan" 403 (#2273): such a base can have no
 * ruleset, so it is read as none (requiredChecks then still needs a check or local evidence) and the detail says so.
 */
export const REVOKED='asc-merge-grant-revoked';
const PASSING_MERGE_STATES=new Set(['CLEAN','UNSTABLE','HAS_HOOKS']);
const SHA=/^[0-9a-f]{40}$/,REPO=/^(?!\.{1,2}\/)[A-Za-z0-9_.-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;

/** Lines that start (after blanks, quote, list, heading or emphasis marks) with the revocation phrase or a broken form of it, outside fenced code blocks. */
export function revocationLines(text){
 return unfencedLines(text).filter(line=>/^[\s>*_#+\-\d.)[\]]*asc[-_ ]?merge[-_ ]?grant[-_ ]?revok/i.test(line)).map(line=>line.trim().slice(0,300));
}

/** Closing keywords GitHub reads in a PR body or commit message (close/fix/resolve and their forms). */
export function closingReferences(text){
 return [...String(text??'').matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+((?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#\d+|https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/\d+)/gi)].map(m=>m[0]);
}

function ghq(value){return JSON.stringify(String(value));}
function item(name,status,detail,extra={}){return {name,status,detail,...extra};}
function attempt(name,run){try{return run();}catch(error){return item(name,'unreadable',error.message);}}

/** Read every page of a GraphQL connection; a short read against totalCount is an error, not an empty result. */
function connection(gh,build,select){
 const nodes=[],seen=new Set();let after=null,total=null;
 for(let page=0;page<100;page++){
  const conn=select(gh(['api','graphql','-f',`query=${build(after)}`]));
  if(!conn)throw Error('repository or pull request is null');
  total=conn.totalCount;nodes.push(...conn.nodes);
  if(!conn.pageInfo.hasNextPage)break;
  if(!conn.pageInfo.endCursor||seen.has(conn.pageInfo.endCursor))throw Error('next page has no new cursor');
  after=conn.pageInfo.endCursor;seen.add(after);
  if(page===99)throw Error('more than 100 pages');
 }
 if(!Number.isInteger(total)||nodes.length!==total)throw Error(`read ${nodes.length} of ${total} items`);
 return nodes;
}

function prQuery(owner,name,number,threadsAfter){
 const after=threadsAfter?`,after:${ghq(threadsAfter)}`:'';
 return `{repository(owner:${ghq(owner)},name:${ghq(name)}){autoMergeAllowed,pullRequest(number:${number}){id,number,state,isDraft,merged,mergedAt,headRefOid,headRefName,headRepository{nameWithOwner},baseRefName,baseRefOid,mergeStateStatus,mergeable,reviewDecision,isMergeQueueEnabled,isInMergeQueue,mergeQueueEntry{state,position,enqueuedAt,headCommit{oid}},autoMergeRequest{enabledAt},mergeCommit{oid},body,comments{totalCount},commits{totalCount},closingIssuesReferences(first:100){totalCount,nodes{number,repository{nameWithOwner}}},reviewThreads(first:100${after}){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}`;
}

function readPr(gh,repo,number){
 const [owner,name]=repo.split('/');
 let first=null;
 const threads=connection(gh,after=>prQuery(owner,name,number,after),data=>{const repository=data?.data?.repository,pr=repository?.pullRequest;if(pr&&!first)first={...pr,autoMergeAllowed:repository.autoMergeAllowed};return pr?.reviewThreads;});
 return {...first,threads};
}

/**
 * GitHub's answer when the plan has no branch protection or rulesets for a private repository (#2273). Only this exact
 * text (gh's stderr, with or without its "gh: " prefix) counts; any other 403, 404 or failure stays unreadable.
 */
const PLAN_UNAVAILABLE=/^(?:gh: )?Upgrade to GitHub Pro or make this repository public to enable this feature\. \(HTTP 403\)$/;
function planUnavailable(error){
 const at=error.message.indexOf(' failed: ');
 return at>=0&&PLAN_UNAVAILABLE.test(error.message.slice(at+' failed: '.length));
}
const PLAN_NOTE='the rulesets API is not available on this repository\'s GitHub plan (HTTP 403 "Upgrade to GitHub Pro or make this repository public"), so the base is taken to have no ruleset; required checks come only from the branch protection in the branch summary and --require-check, and the up-to-date requirement only from that protection\'s strict setting when it is true, otherwise from mergeStateStatus';

/** Required checks and the strict (up to date) setting of the base, from rulesets and branch protection. */
function baseRules(gh,repo,base,extra){
 // A plan that cannot have rulesets has none: read as an empty list, only when the first page already answers so
 // (a failure after rules were read is not a plan limit). The branch summary is still read and still required below.
 let allRules,planLimited=false,read=0;
 try{allRules=pages(args=>{const d=gh(args);read++;return d;},`repos/${repo}/rules/branches/${encodeURIComponent(base)}`,d=>d);}
 catch(error){if(read||!planUnavailable(error))throw error;allRules=[];planLimited=true;}
 const rules=allRules.filter(r=>r?.type==='required_status_checks');
 const fromRules=rules.flatMap(r=>r.parameters?.required_status_checks??[]).map(c=>({context:c.context,integrationId:c.integration_id??null,source:'ruleset'}));
 const branch=gh(['api',`repos/${repo}/branches/${encodeURIComponent(base)}`]);
 if(branch.protected===true&&!branch.protection)throw Error(`${base} is protected but its protection could not be read`);
 const classic=branch.protection?.required_status_checks??{};
 // The branch summary has no strict flag; read it from the protection endpoint. That endpoint needs admin rights,
 // so an unreadable one leaves strict unknown (null) and upToDate falls back to the PR's mergeStateStatus.
 let classicStrict=false;
 // #2281: an enabled flag that is not false (a wrong type included) is read as enabled, so strict is never assumed off.
 if(branch.protection&&branch.protection.enabled!==false&&((classic.contexts??[]).length||(classic.checks??[]).length)){
  try{classicStrict=gh(['api',`repos/${repo}/branches/${encodeURIComponent(base)}/protection/required_status_checks`]).strict!==false;}catch{classicStrict=null;}
 }
 const fromClassic=[...(classic.checks??[]).map(c=>({context:c.context,integrationId:c.app_id??null})),...(classic.contexts??[]).map(context=>({context,integrationId:null}))].map(c=>({...c,source:'branch-protection'}));
 const fromOption=extra.map(context=>({context,integrationId:null,source:'--require-check'}));
 const seen=new Set();
 const contexts=[...fromRules,...fromClassic,...fromOption].filter(c=>{const key=`${c.context}\0${c.integrationId}`;if(seen.has(key))return false;seen.add(key);return true;});
 // An incomplete response must not enable the local fallback, even if the extracted context list is empty.
 const settingsKnown=allRules.every(r=>typeof r?.type==='string'&&r.type)&&rules.every(r=>Array.isArray(r.parameters?.required_status_checks)&&typeof r.parameters.strict_required_status_checks_policy==='boolean')
  &&(branch.protected===false||branch.protected===true&&(branch.protection.enabled===false||Array.isArray(classic.contexts)||Array.isArray(classic.checks)));
 // #2281: the GitHub check path (--require-check, or checks found here) needs the settings read in full as well, not only
 // the local fallback: a ruleset of the wrong type may hide a required check or the strict setting.
 if(!settingsKnown)throw Error(`cannot confirm the required checks and the strict setting of ${base}: its rulesets or branch protection could not be read in full`);
 // Plan-limited and no strict classic setting: whether GitHub requires up to date is left to mergeStateStatus (null).
 const strict=rules.some(r=>r.parameters?.strict_required_status_checks_policy===true)||classicStrict;
 // #2488: the base's merge queue settings from its rulesets (a queue set in classic branch protection has none here).
 const queue=allRules.find(r=>r?.type==='merge_queue')?.parameters??null;
 // #2488 M1: the rule types and whether classic protection is on, to tell whether a BLOCKED PR waits only for the queue.
 return {contexts,settingsKnown,baseSha:branch.commit?.sha,strict:planLimited&&strict===false?null:strict,planLimited,queue,types:allRules.map(r=>r.type),pullRequest:allRules.filter(r=>r?.type==='pull_request').map(r=>r.parameters),classic:branch.protected===true&&branch.protection?.enabled!==false};
}

function runIdOf(url){return /\/actions\/runs\/(\d+)/.exec(String(url??''))?.[1]??null;}

/**
 * requiredChecks on a base with no required check. With a testCommand on the base: local-check's evidence of it. With none
 * (a docs-only repository, or one that has just installed ASC): the review chain's own verification, only when the chain
 * passed (reviewEvidence and reviewedHead): local-check's evidence of the command the chain recorded, or, for a chain begun
 * and kept without a test (--no-test), no test at the PR HEAD, read again here. Each pass names its route (source).
 * The failure says the ways that this state has, and only those.
 */
function checkNoRequired(gh,repo,head,base,rules,localCheck,prData,chain,lightItem=null,distributed=null){
 const known=rules.settingsKnown&&SHA.test(rules.baseSha??'');
 const config=known?lightConfig(gh,repo,`?ref=${rules.baseSha}`):null;
 const declared=Boolean(config&&(config.invalid||Object.hasOwn(config,'testCommand')));
 const at=`local-check <worktree> --head ${head} --base ${rules.baseSha??'<base SHA>'}`;
 const reported=()=>{try{return [...new Set([...pages(gh,`repos/${repo}/commits/${head}/check-runs`,d=>d.check_runs,d=>d.total_count).map(r=>r.name),...pages(gh,`repos/${repo}/commits/${head}/status`,d=>d.statuses,d=>d.total_count).map(s=>s.context)].filter(n=>typeof n==='string'&&n))];}catch{return [];}};
 const github=()=>{const names=reported();return names.length?`; or name a GitHub check that reports on ${head}: --require-check ${names.map(n=>shellArg(n)).join(' / ')}`:'';};
 const none=`no required status check is configured for ${base} (rulesets and branch protection)`;
 if(!localCheck){
  if(declared)return item('requiredChecks','missing',`${none}; the base declares testCommand in ${CONFIG_FILE}: run ${at} and pass --local-check <evidence> to merge-check${github()}`);
  // A light judgement (--light, which takes no review chain) of a docs-only change: nothing on this base runs a test (no
  // required check, no testCommand) and a docs-only change runs no code, so the light judgement is its verification, bound
  // to the PR HEAD and base. A light change that is not docs only is code that nothing verified: the ways are a testCommand
  // on the base, a GitHub check, or the normal path, which gives the review chain this item reads.
  if(lightItem){
   // A light judgement that could not be read (a read of GitHub that failed) is not one that judged the change: the same
   // check run again decides it.
   if(kindOf(lightItem)===UNDETERMINED)return item('requiredChecks','missing',`${none} and ${base} declares no testCommand in ${CONFIG_FILE}; the light judgement could not be read (lightPath: ${lightItem.detail}), so whether this change is docs only is not known: run the same merge-check again`,{kind:UNDETERMINED});
   if(lightItem.status!=='pass'||lightItem.stats?.docsOnly!==true)return item('requiredChecks','missing',`${none} and ${base} declares no testCommand in ${CONFIG_FILE}; ${lightItem.status==='pass'?'the light path judged this change, and it is not docs only':'the light path did not pass'}, so nothing verified it: declare testCommand on ${base} and run ${at} (pass --local-check <evidence>), or review it on the normal path (merge-check --review-status <status.json>... instead of --light)${github()}`);
   if(!known)throw Error('cannot confirm the base SHA and absence of required GitHub checks');
   if(prData.headRefOid!==head||prData.baseRefName!==base)return item('requiredChecks','fail','the light judgement is checked at the current PR HEAD and base only');
   return item('requiredChecks','pass',`no required check on ${base} and no testCommand on ${rules.baseSha}: --light judged ${head} a docs-only change, which runs no code`,{source:'light-docs-only'});
  }
  // #2843: a distribution-only update has no review chain. Its test is read as a chain without a test is: no test files or
  // test settings at the HEAD (the distributed files do not count), else a testCommand on the base or a GitHub check.
  if(distributed){
   if(distributed.item?.status!=='pass')return item('requiredChecks','missing',`${none} and ${base} declares no testCommand in ${CONFIG_FILE}; the distribution match did not pass, so nothing verified this change${github()}`);
   if(!known)throw Error('cannot confirm the base SHA and absence of required GitHub checks');
   if(prData.headRefOid!==head||prData.baseRefName!==base)return item('requiredChecks','fail','the distribution-only update is checked at the current PR HEAD and base only');
   if(!distributed.local)return item('requiredChecks','fail',`no local clone with ${head} was found to read that ${head} has no test`);
   const evidence=distributed.testEvidence(distributed.local,head,{base:rules.baseSha});
   if(evidence)return item('requiredChecks','missing',`${none} and ${base} declares no testCommand in ${CONFIG_FILE}, and ${head} has tests (${evidence}): declare testCommand in ${CONFIG_FILE} on ${base} and run ${at} (pass --local-check <evidence>)${github()}`);
   return item('requiredChecks','pass',`no required check on ${base} and no testCommand on ${rules.baseSha}: the distribution-only update ${head} has no test files or test settings outside the distributed files`,{source:'distribution-no-test'});
  }
  if(!chain)return item('requiredChecks','missing',`${none} and ${base} declares no testCommand in ${CONFIG_FILE}; pass the review chain with --review-status <status.json>... (review-run's): its recorded test is then run by ${at} --review-status <the same status.json...> (pass --local-check <evidence>), or a chain without a test (--no-test) is checked here${github()}`);
  if(!chain.passed)return item('requiredChecks','fail',`${none} and ${base} declares no testCommand; the review chain did not pass (reviewEvidence, reviewedHead), so its verification does not count${chain.undetermined?' (its evidence could not be read: run the same merge-check again)':''}`,chain.undetermined?{kind:UNDETERMINED}:{});
  const verified=chainVerification(chain.entries);
  if(verified.problem)return item('requiredChecks','fail',`${none} and ${base} declares no testCommand; ${verified.problem}${github()}`);
  if(verified.test)return item('requiredChecks','missing',`${none} and ${base} declares no testCommand; the review chain verified with ${JSON.stringify(verified.test)}: run ${at} --review-status <the same status.json...> and pass --local-check <evidence>${github()}`);
  if(!known)throw Error('cannot confirm the base SHA and absence of required GitHub checks');
  if(prData.headRefOid!==head||prData.baseRefName!==base)return item('requiredChecks','fail','the no-test review chain is checked at the current PR HEAD and base only');
  if(!chain.local)return item('requiredChecks','fail',`the review chain ran no test (--no-test), and no local clone with ${head} was found to read that ${head} has no test`);
  const evidence=chain.testEvidence(chain.local,head,{base:rules.baseSha});
  if(evidence)return item('requiredChecks','fail',`the review chain ran no test (--no-test), but ${head} has tests (${evidence}): re-check with review-run --test-command '<the test command>', then run ${at} --review-status <the status.json...>`);
  return item('requiredChecks','pass',`no required check on ${base} and no testCommand on ${rules.baseSha}: the review chain ran no test (--no-test) and ${head} has no test files or test settings`,{source:'no-test-chain',chain:chain.entries.map(entry=>entry.statusSha256)});
 }
 if(prData.headRefOid!==head||prData.baseRefName!==base)return item('requiredChecks','fail','local-check requires the current PR HEAD and base');
 if(!known)throw Error('cannot confirm the base SHA and absence of required GitHub checks');
 if(config?.invalid)return item('requiredChecks','fail',`no readable testCommand in ${CONFIG_FILE} on ${base}`);
 if(declared&&!config?.testCommand)return item('requiredChecks','fail',`no readable testCommand in ${CONFIG_FILE} on ${base}`);
 const reason=verifyLocalCheck(localCheck,{head,base:rules.baseSha,config,reviewStatus:chain?.passed?chain.entries:null});
 if(reason)return item('requiredChecks','fail',reason);
 return declared?item('requiredChecks','pass',`local-check succeeded on ${head} with testCommand from ${rules.baseSha}`,{source:'local-check',evidence:localCheck})
  :item('requiredChecks','pass',`local-check succeeded on ${head} with the command the review chain recorded (${base} ${rules.baseSha} declares no testCommand)`,{source:'local-check-review-chain',evidence:localCheck});
}

/**
 * The commit statuses of one commit, read for required checks. A rule without an app takes the latest status of its name from
 * the combined status, as before. A rule that names an app (integration_id) takes only a status that app issued: the combined
 * status names no issuer (creator is null there), so the list of statuses is read, and each creator is bound to the app by its
 * bot account. Only a GitHub App acts as a Bot whose login is <app slug>[bot] (a user or an organization cannot take that
 * suffix), so the slug is read from the login and apps/<slug> gives the app id to compare. A status by a user, an organization
 * or another app is not that check; a status whose issuer cannot be bound to an app is unverified, not passed.
 * Nothing more than the combined status is read unless a rule with an app has a status of its name.
 */
const APP_SLUG=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,98}[A-Za-z0-9])?$/;
function commitStatuses(gh,repo,sha){
 let combined,listed;const apps=new Map();
 const all=()=>combined??=pages(gh,`repos/${repo}/commits/${sha}/status`,d=>d.statuses,d=>d.total_count);
 const list=()=>listed??=pages(gh,`repos/${repo}/commits/${sha}/statuses`,d=>d);
 const appId=slug=>{
  if(!apps.has(slug)){let found;try{const id=gh(['api',`apps/${slug}`])?.id;found=Number.isSafeInteger(id)&&id>0?{id}:{error:'its answer has no app id'};}catch(error){found={error:error.message};}apps.set(slug,found);}
  return apps.get(slug);
 };
 // app: the status was issued by the app the rule names; other: by someone else; unverified: by no issuer that can be bound.
 const issuer=(creator,integrationId)=>{
  const login=typeof creator?.login==='string'?creator.login:null;
  // A rule whose app id is not an app's (branch protection may answer -1, "any source"): no issuer can be bound to it.
  if(!(Number.isSafeInteger(integrationId)&&integrationId>0))return {kind:'unverified',login,reason:`the rule names the app id ${JSON.stringify(integrationId)}, which is not the id of an app, so no issuer can be bound to it`,
   next:'name the app of the required check by its app id in the ruleset or branch protection (gh api apps/<slug> --jq .id gives it), then run merge-check again'};
  if(!login)return {kind:'unverified',login:null,reason:'GitHub names no creator for it'};
  if(creator.type!=='Bot')return {kind:'other',login,reason:`${login} is a ${typeof creator.type==='string'?creator.type:'account of unknown type'}, not an app`};
  const slug=/^(.+)\[bot\]$/.exec(login)?.[1];
  if(!slug||!APP_SLUG.test(slug))return {kind:'unverified',login,reason:`the bot account ${login} does not name an app slug (<slug>[bot])`};
  const app=appId(slug);
  if(app.error)return {kind:'unverified',login,slug,reason:`the app ${slug} could not be read (${app.error})`};
  return app.id===integrationId?{kind:'app',login}:{kind:'other',login,reason:`${login} is the app ${app.id}, not ${integrationId}`};
 };
 return req=>{
  const named=all().filter(s=>s?.context===req.context);
  if(req.integrationId===null)return {status:named[0],ignored:[],unverified:[]};
  if(!named.length)return {status:undefined,ignored:[],unverified:[]};
  // A list that cannot be read names no issuer, and the combined status shows only the latest status of the name by anyone
  // (another issuer's success can hide the app's failure): the state of the app's status is unknown, so it does not pass.
  let rows;try{rows=list().filter(s=>s?.context===req.context);}
  catch(error){return {status:undefined,ignored:[],unverified:[{login:null,state:null,reason:`the list of statuses with their creators could not be read (${error.message}), so neither the issuer nor the state of the app's status is known`}]};}
  if(rows.some(s=>!Number.isSafeInteger(s.id)))throw Error(`a commit status of ${req.context} has no integer id, so its latest status is unknown`);
  const byIssuer=new Map();
  for(const s of rows){const who=issuer(s.creator,req.integrationId),key=`${who.kind}\0${who.login}`;if(!byIssuer.has(key)||byIssuer.get(key).status.id<s.id)byIssuer.set(key,{...who,status:s});}
  const groups=[...byIssuer.values()],own=groups.filter(g=>g.kind==='app').sort((a,b)=>b.status.id-a.status.id)[0];
  const note=g=>({login:g.login,state:g.status.state,reason:g.reason,...(g.next?{next:g.next}:g.slug?{next:`gh api apps/${g.slug} --jq .id`}:{})});
  return {status:own?.status,ignored:groups.filter(g=>g.kind==='other').map(note),unverified:own?[]:groups.filter(g=>g.kind==='unverified').map(note)};
 };
}

/**
 * #2799: what on the HEAD may still produce a required check that has neither a check run nor a commit status yet. A job
 * that waits for others (`needs:`) gets its check run only when they end, so for minutes the check is absent while its
 * workflow runs. A check suite of the rule's app (any app when the rule names none) that is not completed counts when it
 * already has check runs, or is the suite of a workflow run on the HEAD that is not completed: a suite GitHub leaves
 * `queued` with no run at all (an installed app that never runs) does not. Only GET routes are read, once per check.
 * Returns the runs waited for (empty: none, the check stays missing), or {error} when they could not be read.
 */
function producersOf(gh,repo,head){
 let read;
 return integrationId=>{
  read??=(()=>{try{
   const suites=pages(gh,`repos/${repo}/commits/${head}/check-suites`,d=>d?.check_suites,d=>d?.total_count).filter(s=>s&&s.status!=='completed'&&(s.head_sha===undefined||s.head_sha===head));
   if(!suites.length)return {suites,runs:[]};
   const runs=pages(gh,`repos/${repo}/actions/runs?head_sha=${head}`,d=>d?.workflow_runs,d=>d?.total_count).filter(r=>r&&r.status!=='completed'&&r.head_sha===head);
   return {suites,runs};
  }catch(error){return {error:error.message};}})();
  if(read.error)return read;
  const out=[];
  for(const s of read.suites){
   if(integrationId!==null&&s.app?.id!==integrationId)continue;
   const run=read.runs.find(r=>r.check_suite_id===s.id);
   if(run)out.push(`the workflow run ${JSON.stringify(run.name??String(run.id))} (${run.status})`);
   else if(Number.isInteger(s.latest_check_runs_count)&&s.latest_check_runs_count>0)out.push(`the check suite ${s.id} of ${s.app?.slug??'an app'} (${s.status})`);
  }
  return out;
 };
}

function checkRequired(gh,repo,head,base,rules,localCheck,prData,chain=null,lightItem=null,distributed=null){
 const required=rules.contexts;
 if(!required.length)return checkNoRequired(gh,repo,head,base,rules,localCheck,prData,chain,lightItem,distributed);
 const runs=pages(gh,`repos/${repo}/commits/${head}/check-runs`,d=>d.check_runs,d=>d.total_count);
 const statusOf=commitStatuses(gh,repo,head),producers=producersOf(gh,repo,head);
 const results=required.map(req=>{
  const candidates=runs.filter(r=>r.name===req.context&&(r.head_sha===undefined||r.head_sha===head)&&(req.integrationId===null||r.app?.id===req.integrationId));
  // #2281: ids that are not integers cannot be ordered, so the latest run would be a guess.
  if(candidates.some(r=>!Number.isSafeInteger(r.id)))throw Error(`a check run of ${req.context} has no integer id, so its latest run is unknown`);
  candidates.sort((a,b)=>b.id-a.id);
  const run=candidates[0];
  const {status,ignored,unverified}=statusOf(req);
  const issuers={...(ignored.length?{ignored}:{}),...(unverified.length?{unverified}:{})};
  const why=!unverified.length?ignored.length?` (a commit status of this name is not from the app ${req.integrationId} the rule names: ${ignored.map(u=>u.reason).join('; ')})`:''
   :` (a commit status of this name, issued by ${unverified.map(u=>`${u.login??'an unnamed creator'}: ${u.reason}`).join('; ')}, cannot be bound to the app ${req.integrationId} the rule names, so it is not taken as passed)`;
  // Every check run and commit status of the name from the rule's issuer must succeed. A status whose issuer cannot be bound to
  // the app may be the app's: it never passes the check, and one that is not success keeps it from passing even beside the app's
  // own success. A status that is known to be from someone else (a user, an organization, another app) is not the check.
  const doubt=unverified.filter(u=>u.state!=='success');
  const found=[
   ...(doubt.length?[{state:'unverified',conclusion:doubt[0].state??null,runId:null,url:null}]:[]),
   ...(run?[{state:run.status!=='completed'?'pending':run.conclusion==='success'?'pass':run.conclusion==='cancelled'?'cancelled':'fail',conclusion:run.conclusion??run.status,runId:runIdOf(run.details_url),url:run.details_url??null}]:[]),
   ...(status?[{state:status.state==='success'?'pass':status.state==='pending'?'pending':'fail',conclusion:status.state,runId:null,url:status.target_url??null}]:[])
  ];
  if(!found.length&&unverified.length)return {context:req.context,source:req.source,state:'unverified',conclusion:unverified[0].state??null,runId:null,url:null,...issuers,why};
  if(!found.length){
   // #2799: absent while a run that may produce it has not finished is waiting, not missing; it still does not pass.
   const waiting=producers(req.integrationId);
   if(Array.isArray(waiting)&&waiting.length)return {context:req.context,source:req.source,state:'pending',waiting:true,conclusion:null,runId:null,url:null,...issuers,
    why:`${why} (no check run yet; ${waiting.join(', ')} on this HEAD has not finished)`};
   const unread=waiting.error?` (whether a run on this HEAD may still produce it could not be read: ${waiting.error})`:'';
   return {context:req.context,source:req.source,state:'missing',conclusion:null,runId:null,url:null,...issuers,...(why||unread?{why:`${why}${unread}`}:{})};
  }
  const rank=['fail','unverified','cancelled','pending','pass'],worst=found.sort((a,b)=>rank.indexOf(a.state)-rank.indexOf(b.state))[0];
  return {context:req.context,source:req.source,...worst,...issuers,...(worst.state==='unverified'?{why}:{})};
 });
 const notPassing=results.filter(r=>r.state!=='pass');
 const status=!notPassing.length?'pass':notPassing.some(r=>['fail','cancelled','missing','unverified'].includes(r.state))?'fail':'pending';
 const reruns=[...new Set(results.filter(r=>r.state==='cancelled'&&r.runId).map(r=>r.runId))].map(id=>`gh run rerun ${id} --failed --repo ${repo}`);
 const lookups=[...new Set(results.flatMap(r=>r.state==='unverified'?r.unverified.map(u=>u.next).filter(Boolean):[]))];
 const verify=results.some(r=>r.state==='unverified')?[...lookups.map(c=>!c.startsWith('gh api apps/')?c:`${c} (it must print the app id the rule names; a private app is read only with a token that can see it)`),
  'run merge-check again after the issuer can be read: until then the check is not passed and the merge is not checked']:[];
 const next=[...reruns,...verify];
 const detail=status==='pass'?`${results.length} required checks succeeded on ${head}`:notPassing.map(r=>`${r.context}: ${r.state}${r.why??''}`).join('; ');
 return item('requiredChecks',status,detail,{checks:results,...(next.length?{next}:{})});
}

/**
 * "Not met" and "cannot determine" (kind on a failing item). Not met: a condition the PR does not meet, as read (a check that
 * failed, was cancelled or is still running, an unresolved thread, another HEAD, a finding left open, a revoked grant): it
 * stays a failure, and the item says what to fix. Cannot determine: ASC could not read or bind what decides it (a read that
 * failed or timed out, a required check ASC did not find or whose issuer it cannot bind to the app the rule names): the PR
 * is held, not failed for a fault of the PR, and the check is run again from the session (result.hold). Neither kind is
 * turned into a pass by anyone's word: only a check that reads the condition met passes.
 */
export const UNMET='unmet',UNDETERMINED='undetermined';
// ASC's own records (review evidence, findings, questions): a read of them that fails is a fault of the record, to fix as
// the detail says, unless the failure is one of GitHub's reads.
const RECORD_ITEMS=new Set(['reviewEvidence','reviewedHead','openFindings','questions','lightPath','distribution']);
const GH_READ_ERROR=/(?:^|[\s(;:])(?:gh api \S+ failed|gh is unavailable|GraphQL errors|returned no JSON|read \d+ of \d+ items)/;
export function kindOf(entry){
 if(['pass','info','not-applicable'].includes(entry?.status))return null;
 if(entry.kind===UNMET||entry.kind===UNDETERMINED)return entry.kind;
 if(entry.status==='unreadable')return RECORD_ITEMS.has(entry.name)&&!GH_READ_ERROR.test(String(entry.detail??''))?UNMET:UNDETERMINED;
 if(entry.name==='requiredChecks'&&Array.isArray(entry.checks)){
  const off=entry.checks.filter(c=>c.state!=='pass');
  // #2799: a check still waiting for its run to create it (waiting) beside one ASC cannot find is held as before; waiting
  // alone is a pending check, as one whose check run is running.
  return off.length&&off.every(c=>['missing','unverified'].includes(c.state)||c.waiting===true)&&off.some(c=>c.waiting!==true)?UNDETERMINED:UNMET;
 }
 return UNMET;
}

/**
 * GitHub's own judgement of the required checks of this PR at this HEAD, read when ASC cannot determine them (a required
 * check it found missing or whose issuer it cannot bind): the status check rollup of the HEAD commit, each context with
 * isRequired(pullRequestNumber:) (GitHub's answer for this PR), and mergeStateStatus. mergeStateStatus alone is never
 * taken (UNSTABLE is mergeable with a failing check that is not required; BLOCKED may be anything). It confirms only when:
 * the PR HEAD is the HEAD checked and the rollup is of it; at least one context is required and every required context
 * completed with SUCCESS (NEUTRAL and SKIPPED are not taken); every check the base rules name (and --require-check) has a
 * context of its name that is required (or named by --require-check) and, for a rule that names an app, is that app's
 * check run (a commit status, whose issuer the rollup does not name, never meets such a rule here), and every context of
 * the name succeeded, whatever isRequired says of it (a check run of another app aside); and mergeStateStatus is CLEAN,
 * UNSTABLE or HAS_HOOKS, or BLOCKED on a base that requires a merge queue (decided by the mergeState item).
 * mergeStateStatus only ever refuses here: it may answer for the reader (one allowed to bypass the rules), so nothing is
 * passed on its word. Returns {confirmed, kind, why, required}.
 */
const ROLLUP_OK=n=>n?.__typename==='CheckRun'?n.status==='COMPLETED'&&n.conclusion==='SUCCESS':n?.__typename==='StatusContext'&&n.state==='SUCCESS';
const ROLLUP_WAIT=n=>n?.__typename==='CheckRun'?n.status!=='COMPLETED':n?.__typename==='StatusContext'&&['PENDING','EXPECTED'].includes(n.state);
const rollupName=n=>n?.__typename==='CheckRun'?n.name:n?.context;
function githubRequired(gh,repo,pr,head,rules,prData,queue,ascChecks=null){
 const [owner,name]=repo.split('/');
 const fields='__typename ... on CheckRun{name,status,conclusion,isRequired(pullRequestNumber:'+pr+'),checkSuite{app{databaseId}}} ... on StatusContext{context,state,isRequired(pullRequestNumber:'+pr+')}';
 let rolled=null;
 const nodes=connection(gh,after=>`{repository(owner:${ghq(owner)},name:${ghq(name)}){object(oid:${ghq(head)}){... on Commit{oid,statusCheckRollup{state,contexts(first:100${after?`,after:${ghq(after)}`:''}){totalCount,pageInfo{hasNextPage,endCursor},nodes{${fields}}}}}}}}`,
  data=>{const commit=data?.data?.repository?.object;if(!commit||commit.oid!==head)throw Error(`the commit ${head} could not be read`);rolled=commit.statusCheckRollup;return rolled?.contexts??{totalCount:0,nodes:[],pageInfo:{hasNextPage:false}};});
 const ms=prData.mergeStateStatus,gate=PASSING_MERGE_STATES.has(ms),required=nodes.filter(n=>n?.isRequired===true);
 const shown=required.map(n=>({name:rollupName(n),type:n.__typename,...(n.__typename==='CheckRun'?{app:n.checkSuite?.app?.databaseId??null,conclusion:n.conclusion??n.status}:{state:n.state})}));
 const result=(confirmed,kind,why)=>({confirmed,kind,why,mergeStateStatus:ms??null,required:shown});
 if(prData.headRefOid!==head)return result(false,UNMET,`the PR HEAD is ${prData.headRefOid}, not ${head}`);
 if(required.some(n=>!ROLLUP_OK(n)&&!ROLLUP_WAIT(n)))return result(false,UNMET,`GitHub reads a required check as not succeeded: ${required.filter(n=>!ROLLUP_OK(n)&&!ROLLUP_WAIT(n)).map(n=>`${rollupName(n)} ${n.conclusion??n.state}`).join(', ')}`);
 if(required.some(ROLLUP_WAIT))return result(false,UNMET,`GitHub reads a required check as still running: ${required.filter(ROLLUP_WAIT).map(rollupName).join(', ')}`);
 if(!required.length)return result(false,UNDETERMINED,'GitHub lists no required check for this PR at this HEAD, while the base rules name some');
 const why=[];
 for(const rule of rules.contexts){
  // Every context of the name, whatever GitHub's isRequired says of it: a check run of another app is not the rule's, and
  // a commit status may be anyone's (the rollup names no issuer), so one that did not succeed keeps it from passing, as
  // in ASC's own reading. isRequired (or --require-check) only says that the rule's check is there.
  const named=nodes.filter(n=>rollupName(n)===rule.context);
  const own=rule.integrationId===null?named:named.filter(n=>n.__typename!=='CheckRun'||n.checkSuite?.app?.databaseId===rule.integrationId);
  const counted=own.filter(n=>(rule.source==='--require-check'||n.isRequired===true)&&(rule.integrationId===null||n.__typename==='CheckRun'));
  if(!own.every(ROLLUP_OK)){why.push(`${rule.context}: not every context of this name succeeded`);continue;}
  // ASC found a commit status of the name whose issuer it cannot bind to the rule's app: the rollup names no issuer either
  // and shows only the latest status of a name, so whether the app's own status succeeded stays unknown.
  if(rule.integrationId!==null&&(ascChecks??[]).some(c=>c.context===rule.context&&c.state==='unverified')){why.push(`${rule.context}: a commit status of this name whose issuer neither ASC nor GitHub's rollup binds to the app ${rule.integrationId}`);continue;}
  // A rule that names an app is met only by that app's check run: a commit status alone cannot be bound to the app here,
  // and mergeStateStatus is not taken for it (it may answer for the reader, who may be allowed to bypass the rule).
  if(!counted.length)why.push(`${rule.context}: GitHub lists no ${rule.source==='--require-check'?'':'required '}${rule.integrationId!==null?`check run of this name from the app ${rule.integrationId}`:'context of this name'} at this HEAD`);
 }
 if(!gate&&!(queue===true&&ms==='BLOCKED'))why.push(`mergeStateStatus ${ms} does not say the PR can merge`);
 return why.length?result(false,UNDETERMINED,why.join('; ')):result(true,null,`GitHub reads every required check of PR ${pr} at ${head} as succeeded (${required.length} required, isRequired), with mergeStateStatus ${ms}`);
}

/** requiredChecks with GitHub's judgement when ASC cannot determine it (kindOf): confirmed, a pass with source
 * github-required and ASC's reading kept; otherwise ASC's item, with GitHub's reading and the kind it gives. */
function requiredChecksItem(gh,repo,pr,head,rules,prData,queue,read){
 let own;try{own=read();}catch(error){own=item('requiredChecks','unreadable',error.message);}
 if(kindOf(own)!==UNDETERMINED||!rules.contexts.length)return own;
 let github;try{github=githubRequired(gh,repo,pr,head,rules,prData,queue,own.checks??null);}catch(error){return {...own,kind:UNDETERMINED,github:{confirmed:false,why:`GitHub's judgement could not be read either (${error.message})`}};}
 if(github.confirmed)return item('requiredChecks','pass',`ASC could not determine the required checks (${own.detail}); ${github.why}`,{source:'github-required',checks:own.checks??null,asc:{status:own.status,detail:own.detail},github});
 return {...own,kind:github.kind,detail:`${own.detail}; GitHub's judgement does not confirm it: ${github.why}`,github};
}

function compare(gh,repo,from,to){
 const c=gh(['api',`repos/${repo}/compare/${from}...${encodeURIComponent(to)}`]);
 if(!Array.isArray(c.files)||c.files.length>=300)throw Error(`compare ${from}...${to} lists no files or reached the 300-file limit`);
 return c;
}

/**
 * A clean merge of the base into the PR: the merge brings onto its base parent exactly the PR side's own changes
 * (same content and mode), and no path was changed on both sides since their merge base unless both made the same
 * change. A merge that resolved or edited anything is not accepted here and needs review. The judgement is
 * baseMergeVerdict (base-merge.mjs), the one host-session uses when it launches the check of such a merge (#2306).
 */
function cleanMerge(gh,repo,merge,prParent,baseParent){
 const prSide=compare(gh,repo,baseParent,prParent).files,baseSide=compare(gh,repo,prParent,baseParent).files;
 const applied=compare(gh,repo,baseParent,merge);
 if(applied.merge_base_commit?.sha!==baseParent)return `${baseParent} is not an ancestor of ${merge}`;
 const commits={merge,pr:prParent,base:baseParent};
 return baseMergeVerdict({prSide,baseSide,applied:applied.files,modes:role=>treeModes(gh,repo,commits[role])}).reason;
}

function treeModes(gh,repo,sha){
 const tree=gh(['api',`repos/${repo}/commits/${sha}`]).commit?.tree?.sha;
 if(!tree)throw Error(`the tree of ${sha} could not be read`);
 const t=gh(['api',`repos/${repo}/git/trees/${tree}?recursive=1`]);
 if(t.truncated!==false||!Array.isArray(t.tree))throw Error(`the tree of ${sha} is truncated or unreadable`);
 return new Map(t.tree.map(e=>[e.path,e.mode]));
}

/**
 * The PR HEAD is the reviewed HEAD followed only by clean merges of the base (first parent chain). A merge the path
 * lists from GitHub do not accept (a path both sides changed) is accepted when Git, in the local clone, reproduces it
 * as its own automatic merge that carries the PR side's change as reviewed (reproducedMerge, base-merge.mjs; #2387).
 */
export function checkReviewed(gh,repo,head,reviewed,base,local=null){
 if(reviewed===head)return item('reviewedHead','pass','the PR HEAD is the reviewed HEAD');
 const chain=[];let sha=head;
 for(let depth=0;sha!==reviewed;depth++){
  if(depth>=MAX_BASE_MERGES)return item('reviewedHead','fail',`the reviewed HEAD ${reviewed} is not reached within ${MAX_BASE_MERGES} merges from ${head}`,{chain});
  const commit=gh(['api',`repos/${repo}/commits/${sha}`]);
  const parents=(commit.parents??[]).map(p=>p.sha);
  if(parents.length!==2)return item('reviewedHead','fail',`${sha} between the reviewed HEAD ${reviewed} and the PR HEAD is not a merge; review the new commits`,{chain});
  const onBase=gh(['api',`repos/${repo}/compare/${parents[1]}...${encodeURIComponent(base)}`]);
  if(!['identical','ahead'].includes(onBase.status))return item('reviewedHead','fail',`the merged parent ${parents[1]} of ${sha} is not on ${base} (${onBase.status})`,{chain});
  // (CodeRabbit) GitHub's lists that cannot be read (300 files or more, an API error) are asked of Git too; when Git
  // cannot accept the merge either, the original error stands.
  let unclean,listError=null;
  try{unclean=cleanMerge(gh,repo,sha,parents[0],parents[1]);}catch(error){if(!local)throw error;listError=error;unclean=error.message;}
  const git=unclean&&local?reproducedMerge(local,{merge:sha,pr:parents[0],base:parents[1]}):null;
  if(listError&&!git?.clean){listError.message+=` (${git.clean===null?'Git could not reproduce it in '+local:'Git reproduced it in '+local}: ${git.reason})`;throw listError;}
  if(unclean&&!git?.clean)return item('reviewedHead','fail',`${sha} is not a clean merge of ${base}: ${unclean}; review it`,{chain,unclean:true,gitNote:git?` (${git.clean===null?'Git could not reproduce it in '+local:'Git reproduced it in '+local}: ${git.reason})`:` (no local clone to reproduce it with Git)`});
  chain.push({merge:sha,pr:parents[0],base:parents[1]});sha=parents[0];
 }
 return item('reviewedHead','pass',`the PR HEAD is the reviewed HEAD ${reviewed} plus ${chain.length} clean merge(s) of ${base}; required checks are read on the PR HEAD; the semantic consistency of the merged base is still the Agent's check (merge-grant.md)`,{chain});
}

/** The small-code tier after one first review without High: commits after the reviewed HEAD need no re-check when the PR
 * HEAD descends from it and the tier computed at the PR HEAD is still small-code. Every merge among them is a clean merge
 * of the base (CodeRabbit on da9bdff20: also without a deploy on merge, as checkReviewed asks; a fix after a merge does not
 * hide it). When the merge starts a deploy, the review must also have no Medium (its recorded count), and the other
 * commits may only change test files. With the first review's Medium open (mediumOpen), at least one commit with one
 * parent must change the tree of its parent (CodeRabbit on 9a282cccf: an empty commit is no fix). */
export function quickReviewed(gh,repo,head,reviewed,smallTier,medium,base,local=null,mediumOpen=false){
 const c=gh(['api',`repos/${repo}/compare/${reviewed}...${head}`]);
 if(c.status!=='ahead'||c.merge_base_commit?.sha!==reviewed)return {pass:false,detail:`${head} does not descend from the reviewed HEAD ${reviewed} (compare ${c.status})`};
 const t=smallTier();
 if(t.tier!=='small-code')return {pass:false,detail:`not the small-code tier at the PR HEAD (${t.detail})`};
 const deploy=t.deploy?`the merge starts a deploy (${t.deploy}), and `:'';
 if(t.deploy&&medium!==0)return {pass:false,detail:`${t.detail}, and the merge starts a deploy (${t.deploy}): the first review must report medium=0 (it reports ${medium})`};
 let fixed=false;
 for(let sha=head,depth=0;sha!==reviewed;depth++){
  if(depth>=MAX_BASE_MERGES*2)return {pass:false,detail:`the reviewed HEAD ${reviewed} is not reached within ${MAX_BASE_MERGES*2} commits from ${head}`};
  const info=gh(['api',`repos/${repo}/commits/${sha}`]),parents=(info.parents??[]).map(p=>p.sha);
  if(parents.length===2){
   const onBase=gh(['api',`repos/${repo}/compare/${parents[1]}...${encodeURIComponent(base)}`]);
   if(!['identical','ahead'].includes(onBase.status))return {pass:false,detail:`${deploy}${sha} after the review is not a clean merge of ${base}: its merged parent ${parents[1]} is not on ${base}; it needs its re-check`};
   // (CodeRabbit on 682f6ccc2) As checkReviewed: a merge GitHub's path lists do not accept (or cannot list) is accepted
   // when Git reproduces it in the local clone (reproducedMerge).
   let unclean,listError=null;
   try{unclean=cleanMerge(gh,repo,sha,parents[0],parents[1]);}catch(error){if(!local)throw error;listError=error;unclean=error.message;}
   const git=unclean&&local?reproducedMerge(local,{merge:sha,pr:parents[0],base:parents[1]}):null;
   if(listError&&!git?.clean)throw listError;
   if(unclean&&!git?.clean)return {pass:false,detail:`${deploy}${sha} after the review is not a clean merge of ${base}: ${unclean}; it needs its re-check`};
  }else if(parents.length===1){
   // A tree that cannot be read is no change (the Medium keeps its fix asked for).
   if(mediumOpen&&!fixed){const tree=info.commit?.tree?.sha,before=gh(['api',`repos/${repo}/commits/${parents[0]}`]).commit?.tree?.sha;fixed=Boolean(tree&&before&&tree!==before);}
   if(t.deploy){
    // (CodeRabbit on da9bdff20) compare lists at most 300 files and does not say it cut the list: 300 is unreadable.
    const d=gh(['api',`repos/${repo}/compare/${parents[0]}...${sha}`]),files=Array.isArray(d.files)&&d.files.length<300?d.files:null;
    const other=files===null?'(its files cannot be read, or reach the 300-file limit of compare)':files.flatMap(f=>[f.filename,...(f.previous_filename?[f.previous_filename]:[])]).find(p=>!isTestFile(p));
    if(other||!files.length)return {pass:false,detail:`${deploy}${sha} after the review changes ${other??'no file'}, not test files only: it needs its re-check`};
   }
  }else return {pass:false,detail:`${sha} has ${parents.length} parents`};
  sha=parents[0];
 }
 if(mediumOpen&&!fixed)return {pass:false,detail:`the first review's Medium finding(s) are open and no commit after the reviewed HEAD ${reviewed} changes a file (an empty commit is no fix): fix them and commit`};
 return {pass:true,detail:`the PR HEAD ${head} adds commits to the reviewed HEAD ${reviewed} after one first review without High${t.deploy?' or Medium (the merge starts a deploy, and the commits change test files only or merge the base cleanly)':' (its merges are clean merges of the base)'}, and ${t.detail}: they need no re-check; required checks are read on the PR HEAD`};
}

/**
 * #2306: why the commits from the previous review's HEAD to the HEAD of a check of base merge resolutions are not only
 * merges of the base (first parent the PR side, second parent on the base), or not the merges its evidence records; else null.
 */
function baseMergesOnly(gh,repo,group,before,base){
 const merges=[];let sha=group.targetHead;
 for(let depth=0;sha!==before;depth++){
  if(depth>=MAX_BASE_MERGES)return `the previous review's HEAD ${before} is not reached within ${MAX_BASE_MERGES} merges from ${group.targetHead}`;
  const parents=(gh(['api',`repos/${repo}/commits/${sha}`]).parents??[]).map(p=>p.sha);
  if(parents.length!==2)return `${sha} after the previous review's HEAD ${before} is not a merge of ${base} (${parents.length} parent(s)); a check of base merge resolutions covers base merges only, so that commit is unreviewed`;
  const onBase=gh(['api',`repos/${repo}/compare/${parents[1]}...${encodeURIComponent(base)}`]);
  if(!['identical','ahead'].includes(onBase.status))return `${sha} merges ${parents[1]}, which is not on ${base} (${onBase.status}); a check of base merge resolutions covers base merges only`;
  merges.push(sha);sha=parents[0];
 }
 if(JSON.stringify(group.merges)!==JSON.stringify(merges))return `the evidence records other merges than the ones between ${before} and ${group.targetHead}; run the check again with host-session --previous-review`;
 return null;
}

/**
 * (CodeRabbit 4th on 4098d42f9) What the worktree's review-run record left open (openChain), read where the first review
 * says it ran (status.targetDirectory, the same on every part). Throws the reason and the way on: the check is not skipped.
 */
export function openRecord(targets,statuses=[],notes=[],options={}){
 return openRecordContext(targets,statuses,notes,options).open;
}
function openRecordContext(targets,statuses,notes,options){
 const distinct=[...new Set(targets)];
 if(!distinct.length||distinct.some(target=>typeof target!=='string'||!target)||distinct.length>1&&statuses.length!==targets.length)return failRecord(`the first review does not name one worktree (targetDirectory: ${JSON.stringify(distinct)}), so its record of earlier reviews cannot be checked`);
 const snapshots=options.snapshots??new Map();
 const locations=distinct.map(target=>checkedReviewLocation(target,distinct.length===1?statuses:statuses.filter((_,index)=>targets[index]===target),notes,{...options,snapshots}));
 if(locations.some(location=>location.common!==locations[0].common))return failRecord('The reviews name different Git repositories');
 // One common directory holds the shared ledger and all worktree records; do not count it once per reviewed worktree.
 const {target,stateDir}=locations[0],branches=[...new Set(locations.flatMap(location=>location.branches))];
 const deferBoundary=options.deferBoundary===true;
 const open=openChain(target,{stateDir,branches,head:options.prHead,base:options.prMergeBase,snapshots,deferBoundary});
 verifyRetainedSplitSnapshots(snapshots,{includeDeferred:!deferBoundary});return {open,target,branches,questionInventory:locations[0].questionInventory};
}
function checkedReviewLocation(target,statuses,notes,{prBranch=null,repo=null,prHead=null,prMergeBase=null,prBaseTip=null,mergedPrBranch=null,snapshots=new Map(),deferBoundary=false}={}){
 const location=resolveReviewLocation(target,{allowMissing:true});
 if(location===null)return failRecord(`the worktree ${target} the first review ran in is not there, so whether an earlier review there left High or Medium open cannot be checked. Run merge-check before that worktree is removed or moved (put it back at that path, for example with git worktree move, then run merge-check again)`);
 target=location;
 const missingLocation=statuses.map(status=>reviewLocationProblem(status,target)).find(Boolean);if(missingLocation)return failRecord(missingLocation);
 const stateDir=reviewStateDir(target);
 if(!stateDir)return failRecord(`${target}, where the first review ran, is not a Git worktree now, so its record of earlier reviews cannot be checked. Put the reviewed worktree back at that path, then run merge-check again`);
 // (CodeRabbit 5th on cddaf73c3) The worktree at that path now is the one reviewed: its Git directory is the one the first
 // review recorded (status.gitDir), or the one its review-run record is under (an output directory in <git-dir>/asc-review/).
 // A worktree moved away and an empty directory left in its parent gives the parent's Git directory and record.
 const now=resolveReviewLocation(path.dirname(stateDir));
 const gitEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
 // #2504: the answer the later reads of this repository ask for again (commonDirOf), so it is asked once (readGitOnce).
 const commonArgs=['rev-parse','--path-format=absolute','--git-common-dir'],commonResult=readGitOnce(target,commonArgs,{mergeCheck:true},()=>spawnSync('git',['-C',target,...commonArgs],{encoding:'utf8',env:gitEnv,timeout:10000}));
 if(commonResult.status!==0)return failRecord(`The Git common directory of ${target} could not be established`);
 const common=resolveReviewLocation(gitPathOutput(commonResult.stdout));
 if(statuses.some(status=>status?.gitCommonDir!==undefined&&resolveReviewLocation(status.gitCommonDir)!==common))return failRecord(`The recorded Git repository of ${target} does not match its current common directory`);
 const recorded=[...new Set(statuses.map(status=>status?.gitDir!==undefined?resolveReviewLocation(status.gitDir):recordGitDir(status?.outputDir)).filter(Boolean))];
 // (#2313) A record older than status.gitDir, not written under <git-dir>/asc-review/, names no Git directory: the path is
 // checked as above and its record read, but whether it is the worktree reviewed is not; the evidence says so.
 if(!recorded.length)notes.push(OLD_RECORD_NOTE);
 if(recorded.length&&recorded.some(dir=>dir!==now))return failRecord(`${target} is now the worktree of ${now}, not of ${recorded.join(', ')} where the first review ran (the reviewed worktree was moved or replaced), so its record of earlier reviews cannot be checked. Put the reviewed worktree back at that path (git worktree move), then run merge-check again`);
 // #2324: the branch's record of open findings is read for the branch the first review recorded (the worktree's branch
 // now when the record is older) and the PR's head branch: a review of the same work in another worktree or output
 // directory is owed too, another branch's is not.
 try{
  const recorded=statuses.some(status=>status&&typeof status==='object'&&'branch' in status)?statuses.map(status=>status?.branch):[currentBranch(target,snapshots)];
  // #2340 review 5 M2: only non-empty names are branches; with none, no branch's record can be read: refused, not passed.
  if(repo&&!branchName(prBranch))return failRecord(UNKNOWN_BRANCH);
  // #2783: an unmapped review branch is refused as soon as this PR's branches are known, before the other branches' records
  // are compared (the same refusal as after them).
  const unmapped=branches=>statuses.some(status=>!matchesPrReviewBranch(status,branches));
  const UNMAPPED='The recorded review branch does not map to the PR head branch; establish the Git tracking or push mapping and review again';
  const refuseUnmapped=branches=>{if(unmapped(branches))throw Object.assign(Error(UNMAPPED),{code:'ASC_CHAIN_UNMAPPED'});};
  const mapping=repo&&prBranch?prReviewBranches(target,repo,prBranch,{head:prHead,base:prMergeBase,baseTip:prBaseTip,mergedPrBranch,snapshots,deferBoundary,mapped:refuseUnmapped}):null;
  const mapped=mapping?.branches??[];
  if(repo&&prBranch&&unmapped(mapped))return failRecord(UNMAPPED);
  const branches=(mapped.length?mapped:[...recorded,prBranch]).filter(branchName);
  if(!branches.length)return failRecord(UNKNOWN_BRANCH);
  return {target,stateDir,common,branches,questionInventory:mapping?.questionInventory??null};
 }
 catch(error){return failRecord(error.code?.startsWith('ASC_CHAIN_')?error.message:`the review record of ${target} cannot be read (${error.message}), so whether an earlier review left High or Medium open is unknown`);}
}
const failRecord=message=>{throw Error(message);};
/** A branch name as the record is keyed by it: a non-empty string, or null (missing, empty or not a string). */
const branchName=value=>validBranchName(value)?value:null;
/** #2419: the merged PRs ({headSha, mergedAt}) of the branch name from headRepo into repo; a read failure throws (fail closed).
 * Each answer is kept in `confirmed` (branch → PRs), so the settlement after a pass uses the same answer without reading again. */
export function mergedPrBranchOf(gh,repo,headRepo,confirmed=new Map()){
 const owner=String(headRepo).split('/')[0];
 return name=>{
  // Fail closed before comparing: an invalid repository or branch name matches nothing (no '' === '' match).
  if(!REPO.test(String(repo))||!REPO.test(String(headRepo))||!validBranchName(name))return [];
  const pulls=gh(['api',`repos/${repo}/pulls?state=closed&per_page=100&head=${encodeURIComponent(`${owner}:${name}`)}`]);
  if(!Array.isArray(pulls))throw Error(`the PRs of ${name} cannot be read`);
  const merged=pulls.filter(pr=>typeof pr?.merged_at==='string'&&pr.merged_at!==''&&SHA.test(pr.head?.sha??'')&&pr.head?.ref===name&&String(pr.head?.repo?.full_name??'').toLowerCase()===String(headRepo).toLowerCase()).map(pr=>({headSha:pr.head.sha,mergedAt:pr.merged_at}));
  if(merged.length)confirmed.set(name,merged);
  return merged;
 };
}
function checkOpenWithoutReview(worktree,repo,head,prBranch,mergeBase,snapshots,baseTip=null,mergedPrBranch=null){
 const failed=detail=>item('openFindings','fail',detail);
 if(!prBranch)return failed(UNKNOWN_BRANCH);
 const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^GIT_/i.test(name)));
 const read=args=>{
  const r=spawnSync('git',['-C',worktree,...args],{encoding:'utf8',timeout:10000,env});
  return r.status===0?r.stdout:null;
 };
 const remotes=(read(['remote'])??'').split('\n').filter(Boolean);
 const matches=remotes.some(remote=>{
  const origin=originRepository(args=>read(args)?.trim()??null,{remote,env});
  return origin.host==='github.com'&&origin.repo.toLowerCase()===repo.toLowerCase();
 });
 if(!matches||read(['cat-file','-t',head])?.trim()!=='commit')
  return failed('Run merge-check from the PR repository after fetching the PR HEAD so ASC can check its open review findings');
 const list=read(['worktree','list','--porcelain','-z']);
 if(!list)return failed('Git could not list the worktrees that may hold open review findings');
 let mapping;try{mapping=prReviewBranches(worktree,repo,prBranch,{head,base:mergeBase,baseTip,mergedPrBranch,snapshots,deferBoundary:true});}catch(error){return failed(error.message);}
 const branches=mapping.branches;
 const locations=output=>reviewWorktreeLocations(output,branches);
 retainReviewInventory(snapshots,`review worktrees:${worktree}:${JSON.stringify([...branches].sort())}`,()=>{const output=read(['worktree','list','--porcelain','-z']);return output===null?null:locations(output);},locations(list),{deferred:true});
 if(questionRecordsInRange(worktree,head,mergeBase,branches,{expectedInventory:mapping.questionInventory,baseTip,snapshots}).length)return failed('Earlier commits of this change have recorded review questions; pass the complete review evidence');
 const open=[];
 for(const record of list.split('\0\0')){
  const [name,...details]=record.split('\0');
  if(!name.startsWith('worktree '))continue;
  const branch=details.find(value=>value.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length);
  // #2610: a worktree of another branch removed meanwhile is absent; this PR's branches and detached ones still stop.
  const other=name.slice('worktree '.length),read=own=>openChain(other,{required:true,branches,head,base:mergeBase,legacyOnly:!branches.includes(branch),snapshots:own,deferBoundary:true});
  const owes=foreignBranchWorktree(record,branches)&&path.resolve(other)!==path.resolve(worktree)?readForeignWorktree(worktree,other,record,snapshots,read):read(snapshots);
  if(owes)open.push(owes);
 }
 open.push(...readDetachedLedger(worktree,head,mergeBase,branches,snapshots),...readLedger(worktree,branches,{snapshots}));
 return open.length?failed('Earlier reviews left open High or Medium findings. Resolve them and supply the complete review chain with --review-status'):item('openFindings','pass','No open High or Medium findings were found in the PR branch record or its local review worktrees');
}
const UNKNOWN_BRANCH='the branch whose record of open review findings is checked is not known: the evidence names no branch (status.branch: the first review ran on a detached HEAD, or an old record) and the PR gives no head branch name (headRefName), so whether an earlier review of this branch left High or Medium open cannot be checked. Run the first review again with the PR branch checked out (git switch <branch> in the worktree), then run merge-check with its status.json files';
export const OLD_RECORD_NOTE='古い記録のため、worktreeの同一性は未照合（初回のstatus.jsonにgitDirが無い）';
// The Git directory an output directory of review-run is under (<git-dir>/asc-review/<run>/…), or null (another place).
function recordGitDir(outputDir){
 if(typeof outputDir!=='string')return null;
 const location=resolveReviewLocation(outputDir,{allowMissing:true}),parts=(location??outputDir).split(path.sep),index=parts.lastIndexOf(STATE_DIR);
 if(index<1||!REVIEW_RUN_NAME.test(parts[index+1]??''))return null;
 const dir=resolveReviewLocation(parts.slice(0,index).join(path.sep)||path.sep,{allowMissing:true});
 return dir&&fs.existsSync(path.join(dir,'HEAD'))?dir:null;
}

/** #2546: whether local Git at dir has the commit sha (no fetch; GIT_* of the caller left out, as the other reads here). */
function hasCommit(dir,sha){
 const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^GIT_/i.test(name)));
 return spawnSync('git',['-C',dir,'--no-replace-objects','cat-file','-e',`${sha}^{commit}`],{encoding:'utf8',timeout:10000,env}).status===0;
}
/** The worktree the first review ran in (status.targetDirectory), the local clone a base merge is reproduced in. */
function reviewLocal(entries){const dir=entries?.[0]?.status?.targetDirectory;return typeof dir==='string'&&dir&&fs.existsSync(dir)?dir:null;}

/**
 * The review evidence (--review-status): the chain of host-session reviews from the first full review to the last
 * re-check (review-evidence.mjs), the first review taken from the PR's merge base, and the PR HEAD at the last reviewed
 * HEAD plus only clean merges of the base. The reviewed HEAD is derived from the evidence, never given separately.
 */
/**
 * #2510: the High and Medium findings the chain leaves open (those of its last review) and those an earlier request of the
 * chain gave its Reviewer as settled (review.decidedFindings), each settled only by the decision owner's decision on a
 * question it is bound to (asc-question-finding in a PR comment) or on the finding itself (asc-finding-decision: 対象外 or
 * 保留 with the Issue that takes it), read in question-decisions.mjs as host-session and review-run read it. Returns {problem} when one is not settled, else {note, findings}; nothing to settle gives {}.
 */
const FINDING_ASK=`the decision owner decides a finding bound to no question with one line in a new PR comment: "${FINDING_DECISION_LINE} <finding id> 対象外 #<Issue>" (not fixed in this PR; the Issue of this repository fixes it) or "${FINDING_DECISION_LINE} <finding id> 保留 #<Issue>" (merge with the decision open in that Issue), with the decision owner's words quoted on a ">" line in the same comment (the record line first, or a blank line after the quote); "${FINDING_DECISION_LINE} <finding id> 対象内" in a newer comment revokes it. Or: a finding with the same content as a question the decision owner decided 対象外 or 保留 (or raised from it) is bound to that question by one line in a PR comment: "${FINDING_QUESTION_LINE} <finding id> <question id>", with the decision owner's words quoted on a ">" line in the same comment (the binding line first, or a blank line after the quote: a line right after a quote is part of it). An Agent writes either line only for a statement of the decision owner in this conversation, never a decision the decision owner did not state; a finding bound to a question decided 対象内, or to none, stays open (review.md「質問の処置」)`;
function findingSettlement(chain,entries,settle){
 const open=chain.counts.high+chain.counts.medium;
 // The one list host-session and review-run bind the decisions to as well (chainFindingList).
 const known=new Set(entries.flatMap(entry=>[entry.statusSha256,...(entry.status.review.carried?.statusSha256??[])]));
 const chainList=chainFindingList(open?chain.last.items:[],entries);
 if(chainList.unread.length)return {problem:`${openLastProblem(chain.last,chain.counts)}; the open findings of ${chainList.unread[0].file} cannot be identified: ${chainList.unread[0].why}`};
 const unknown=chainList.malformed[0]??chainList.findings.find(f=>f.given&&!known.has(f.statusSha256));
 if(unknown)return {problem:`${unknown.file}: review.decidedFindings names ${String(unknown.id).slice(0,80)}, which is not a finding of a review this chain continues or carries`};
 const findings=new Map(chainList.findings.map(f=>[f.id,f]));
 if(!findings.size)return {};
 const questions=new Map(identifiedQuestions(chain).map(q=>[q.id,q]));
 let bound,why;
 try{const read=settle?settle(questions,findings):null;bound=read?.findings??null;why=(read?.ignored??[]).filter(entry=>entry.kind==='finding');}catch(error){return {problem:`${open?`${openLastProblem(chain.last,chain.counts)}; `:''}the decisions bound to the findings cannot be read (${error.message})`};}
 const settled=bound?settledFindings(bound):new Map(),left=[...findings.keys()].filter(id=>!settled.has(id));
 if(left.length){
  const given=left.filter(id=>findings.get(id).given),answers=left.filter(id=>findingQuestion(id)&&!findings.get(id).given);
  // #2575: an unresolved answer of a reached question is settled by the decision on that question itself.
  const answerAsk=answers.length?`; ${answers.map(id=>{const q=findingQuestion(id);return `${id} is the unresolved answer of the reached question ${q}: the decision owner settles it with "${QUESTION_DECISION_LINE} ${q} 対象外" or "${QUESTION_DECISION_LINE} ${q} 保留"`;}).join('; ')}, in a PR comment made after that re-check, with "${QUESTION_SOURCE_LINE} <id> <status SHA-256>" of the review that raised the question (no ${FINDING_QUESTION_LINE} line; an Agent writes it only for a statement of the decision owner in this conversation)`:'';
  return {problem:`${open?`${openLastProblem(chain.last,chain.counts)}. `:''}${left.length} High or Medium finding(s) are not settled by a decision of the decision owner (${left.join(', ')})${given.length?`; ${given.join(', ')} went to a later Reviewer as settled, and the decision is no longer in force: a later review of this chain did not check it, so fix it and run a new first review of the whole PR (host-session --diff-base <base>, without --previous-review), which carries the reviews that left it open`:''}${answerAsk}${why.length?`; lines not taken: ${why.slice(0,5).map(entry=>`${entry.where}: ${entry.why}`).join('; ')}`:''}. Otherwise ${FINDING_ASK}`};
 }
 const list=[...settled.values()].map(f=>f.question?`${f.id} -> ${f.question} ${f.decision}`:`${f.id} ${f.decision} #${f.issue} (${FINDING_DECISION_LINE})`),held=[...settled.values()].filter(f=>f.decision==='保留');
 return {note:`${settled.size} High or Medium finding(s) settled by the decision owner's decisions: ${list.join('; ')}${held.length?`. ${held.length} of them 保留: the decision is still open, keep it in the PR and at the head of every report`:''}`,findings:[...settled.values()].map(({id,question,issue,decision,by,at,where})=>({id,question,...(issue?{issue}:{}),decision,by,at,where}))};
}
function checkEvidence(gh,repo,head,base,entries,readOpen=openRecord,prBranch=null,headRepo=repo,snapshots=new Map(),baseReviews=[],baseReviewSuffix=null,baseTip=null,mergedPrBranches=new Map(),settle=null,smallTier=null){
 const verify=settledFindings=>verifyEvidenceChain(entries,{allowOpenLast:true,relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots,settledFindings});
 let chain=verify(null);
 if(!chain.ok)return {evidence:item('reviewEvidence','fail',chain.reason),reviewed:null};
 // The small-code tier: one first review without High is the review (its Medium and Low are fixed without a re-check),
 // when the tier merge-check computes at the PR HEAD from the base's config is small-code. Only where the Medium would stop.
 // The counts are those the recorded status.json gives (its verdict line), never an Agent's statement.
 const quick=chain.groups.length===1&&chain.groups[0].kind==='initial'&&chain.counts.high===0&&Number.isInteger(chain.counts.medium);
 let settlement=findingSettlement(chain,entries,settle);
 // Only the Medium of the first review, each identified, none given to a Reviewer as settled (else the problem stands).
 const listed=quick&&chain.counts.medium>0?chainFindingList(chain.last.items,entries):null;
 const plain=Boolean(listed)&&!listed.unread.length&&!listed.malformed.length&&!listed.findings.some(f=>f.given);
 if(settlement.problem&&plain&&smallTier?.().tier==='small-code'&&!smallTier().deploy)settlement={quickMedium:true,note:`${chain.counts.medium} Medium finding(s) of the one first review without High need no re-check: ${smallTier().detail}`};
 if(settlement.problem)return {evidence:item('reviewEvidence','fail',settlement.problem+(quick&&chain.counts.medium>0&&smallTier?smallTier().tier==='small-code'?`; ${smallTier().detail}, but the merge starts a deploy (${smallTier().deploy}), so a Medium needs its re-check`:`; not the small-code tier at the PR HEAD (${smallTier().detail})`:'')),reviewed:null};
 // #2510: with the open findings settled, a review that answered a question resolved confirms it as a review without High
 // or Medium does (the questions are read from this chain).
 if(settlement.findings?.length){chain=verify(new Set(settlement.findings.map(f=>f.id)));if(!chain.ok)return {evidence:item('reviewEvidence','fail',chain.reason),reviewed:null};}
 // (astra・Fable on 970122229) The files given are not all the worktree recorded: a new first review given alone would
 // pass over a chain review-run left with High or Medium open. The worktree's record is read (readOpen).
 // (CodeRabbit 4th on 4098d42f9) Fail closed: a record that cannot be checked (no worktree there, not a Git worktree, the
 // parts naming different worktrees, a record that cannot be read or says two things) fails, with the reason and the way.
 // #2340 review 5 M2: a branch to check comes from the evidence (status.branch) or the PR (headRefName), as a non-empty
 // name; with neither, the branch's record cannot be read, so the evidence fails before it (fail closed).
 if(!branchName(prBranch))return {evidence:item('reviewEvidence','fail',UNKNOWN_BRANCH),reviewed:null};
 let open,openContext;const notes=[];
 // #2611: each new first review asked with a restart request of review-run's record says where that request came from.
 for(const entry of entries){const origin=restartRequestOrigin(entry.status);if(origin&&!notes.includes(restartOriginNote(origin)))notes.push(restartOriginNote(origin));}
 const initialHead=chain.initial.targetHead,mergeBase=gh(['api',`repos/${repo}/compare/${encodeURIComponent(base)}...${initialHead}`]).merge_base_commit?.sha;
 try{
  const args=[entries.map(entry=>entry.status.targetDirectory),entries.map(entry=>entry.status),notes,{prBranch,prHead:head,prMergeBase:mergeBase??null,prBaseTip:baseTip,repo:headRepo,mergedPrBranch:mergedPrBranchOf(gh,repo,headRepo,mergedPrBranches),snapshots,deferBoundary:true}];
  if(readOpen===openRecord){openContext=openRecordContext(...args);open=openContext.open;}
  else open=readOpen(...args);
 }
 catch(error){return {evidence:item('reviewEvidence','fail',error.message),reviewed:null};}

 const starts=chain.initial.items.map(entry=>entry.status.diff?.mergeBase);
 if(starts.some(start=>!start))return {evidence:item('reviewEvidence','fail',`${chain.initial.items[0].file}: the first review has no diff record, so its range is unknown; run it with host-session --diff-base <base>`),reviewed:null};
 // #2502: another change merged the first reviewed HEAD into the base, so this chain can never start at the PR's merge
 // base again. Name the one way on: a new first review from the merge base, which carries what this chain left open.
 if(SHA.test(mergeBase??'')&&mergeBase===initialHead&&starts.some(start=>start!==mergeBase))return {evidence:item('reviewEvidence','fail',`the first review's HEAD ${initialHead} is already in ${base} (another change merged it), so this chain no longer reviews this PR from its merge base and cannot be continued by re-checks. ${headInBaseWay(base)}`),reviewed:null};
 if(!SHA.test(mergeBase??'')||starts.some(start=>start!==mergeBase))return {evidence:item('reviewEvidence','fail',`the first review started at ${starts.join(', ')}, not at the merge base ${mergeBase} of ${base} and ${initialHead}; it did not review the whole PR. Run a full review with host-session --diff-base ${base}`),reviewed:null};
 const coverageCommon=baseReviews.length?commonDirOf(chain.initial.items[0].status.targetDirectory):null;
 if(baseReviews.length){
  const initial=chain.initial.items.map(entry=>entry.status),first=initial[0];
  if(!first.gitDir||!first.gitCommonDir||!validBranchName(first.branch)||initial.some(status=>['targetDirectory','gitDir','gitCommonDir'].some(field=>status[field]!==first[field]))||!reviewRetirementChain(coverageCommon,entries,null,snapshots))return {evidence:item('reviewEvidence','fail','reviewed base coverage requires complete initial worktree metadata and a persistable clean review chain'),reviewed:null};
 }
 const baseCoverage=baseReviews.length?loadBaseReviewCoverage(coverageCommon,repo,baseReviews,number=>gh(['api',`repos/${repo}/pulls/${number}`]),snapshots,baseReviewSuffix,mergeBase):null;
 if(baseCoverage&&!sameRepositoryName(headRepo,repo))return {evidence:item('reviewEvidence','fail','reviewed base coverage requires the same PR repository'),reviewed:null};
 const scopeContains=(owed,chainBase,reviewHead)=>{
  try{
   const common=commonDirOf(chain.initial.items[0].status.targetDirectory);
   return Boolean(reviewRetirementChain(common,entries,null,snapshots))&&reviewScopeContains(common,owed,chainBase,reviewHead,snapshots,baseCoverage,{attestedBase:mergeBase});
  }catch{return false;}
 };
 const why=carriedProblem(chain.initial.items,entries,open,chain.groups,{verifiedBase:mergeBase,scopeContains});
 if(why)return {evidence:item('reviewEvidence','fail',why),reviewed:null};
 if(openContext){
  try{
   const records=questionRecordsInRange(openContext.target,head,mergeBase,openContext.branches,{expectedInventory:openContext.questionInventory,baseTip,snapshots});
   const missing=questionCoverageProblem(records,entries,chain);
   if(missing)return {evidence:item('reviewEvidence','fail',missing),reviewed:null};
  }catch(error){return {evidence:item('reviewEvidence','fail',error.message),reviewed:null};}
 }
 // Each re-check reviewed a descendant of the review before it (host-session checks this when it runs; a status.json
 // written by hand is checked here against GitHub).
 for(const [index,group] of chain.groups.entries()){
  if(!index)continue;
  const before=chain.groups[index-1].targetHead,compared=gh(['api',`repos/${repo}/compare/${before}...${group.targetHead}`]);
  if(!['ahead','identical'].includes(compared.status)||compared.merge_base_commit?.sha!==before)return {evidence:item('reviewEvidence','fail',`re-check ${group.round} at ${group.targetHead} does not descend from the review before it at ${before} (compare ${compared.status}); pass the reviews of this PR in order`),reviewed:null};
  // #2306: a check of base merge resolutions saw only the resolved paths, so every commit between the two HEADs must be
  // a merge of the base (host-session checks this in Git when it runs; here it is read from GitHub).
  if(group.kind===MERGE_RESOLUTION_KIND){
   const why=baseMergesOnly(gh,repo,group,before,base);
   if(why)return {evidence:item('reviewEvidence','fail',`${group.file}: ${why}`),reviewed:null};
  }
 }
 const rounds=chain.groups.map(group=>`${group.kind}${group.round?` ${group.round}`:''} at ${group.targetHead.slice(0,12)}${group.parts>1?` (${group.parts} parts)`:''}`).join(' -> ');
 return {evidence:item('reviewEvidence','pass',`${chain.groups.length} review(s): ${rounds}; the last reports high=${chain.counts.high} medium=${chain.counts.medium} low=${chain.counts.low} (record the Low findings, do not fix them in this PR)${settlement.note?`\n${settlement.note}`:''}${notes.map(note=>`\n${note}`).join('')}`,{chain:chain.groups,...(settlement.findings?{settledFindings:settlement.findings}:{}),reviewed:chain.reviewed,mergeBase,prBranch,repo:headRepo,statusSha256:entries.map(entry=>entry.statusSha256),low:chain.counts.low,...(baseCoverage?{baseReviews:baseCoverage.segments,...(baseCoverage.suffix?{baseReviewSuffix:baseCoverage.suffix}:{})}:{})}),reviewed:chain.reviewed,questions:chain.questions,settled:chain.settledQuestions,lastReview:chain.lastReview,paths:chain.paths,quick,quickMedium:chain.counts.medium,mediumOpen:Boolean(settlement.quickMedium)};
}

/**
 * #2179 C3 items 3 and 4: the questions of the reviews (inputs whose reach the Reviewer could not show) against their
 * records. The parent writes one line per question in the PR body; the decision owner answers an unconfirmed one in a
 * PR comment. Both are read at a line start outside fenced code, like the revocation line.
 */
export {QUESTION_LINE,QUESTION_DECISION_LINE,markedLines};
const DISPOSITIONS=['対象内','未確認'];
// Identify protected areas by the reviewed paths as an extra check on the project's opt-in.
const STOP_AREA=/billing|payment|invoice|checkout|refund|pric(?:e|ing)|currenc|subscription|ledger|accounting|payout|wallet|(?:^|[^a-z])(?:tax(?:es)?|fees?|pay|charges?|amounts?|money|orders?|cart)(?:[^a-z]|$)|migrat|schema|\.sql$|prisma|(?:^|\/)db\/|database|金額|請求|決済|料金|課金|移行/i;
const PROTECTED_REVIEW_PATH=/(?:^|[^a-z])(?:auth|authn|authz|authentication|authorization|security|permissions?|credentials?|secrets?|access[_/-]control|trust[_/-]boundary|data[_/-](?:loss|deletion)|delete[_/-]guard)(?:[^a-z]|$)|認可|認証|権限|機密|削除/i;
export const stopArea=file=>{
 const words=String(file).replace(/([a-z0-9])([A-Z])/g,'$1_$2');
 return STOP_AREA.test(words)||PROTECTED_REVIEW_PATH.test(words)||PROTECTED.some(rule=>rule.pattern.test(file));
};

function checkQuestions(gh,repo,pr,base,baseSha,headSha,prData,given,paths,lastReview,settledQuestions=[]){
 // #2428 (CodeRabbit on #2431): a settled carried id (no question under the current rule) owes nothing, but a decision the
 // decision owner already recorded for it stays in force: 対象内 needs a re-check after it, 保留 stays open and reported, and
 // a conflict stops. 対象外, or no decision, leaves it settled.
 const held=settledQuestions.length?questionDecisions(gh,repo,pr,prData,new Map(settledQuestions.map(q=>[q.id,q]))):null;
 const reopened=settledQuestions.filter(q=>held&&(held.conflicts.has(q.id)||['対象内','保留'].includes(held.decisions.get(q.id)?.decision)));
 const questions=[...given,...reopened],settled=new Set(settledQuestions.filter(q=>!reopened.includes(q)).map(q=>q.id));
 const expected=questions.map(q=>q.id),byId=new Map(questions.map(q=>[q.id,q])),problems=[],records=new Map();
 const form=`write one line per question in the PR body, outside code blocks: "${QUESTION_LINE} <id> 対象内" (a reach was found: fix it as a Medium and re-check) or "${QUESTION_LINE} <id> 未確認 探した場所: <where you looked>", and put any <…> in the body in backticks (review.md「質問の処置」)`;
 // #2401: a record line hidden as HTML etc. is still not counted; name it so the cause is visible.
 for(const {line,text,reason} of hiddenQuestionRecords(prData.body))problems.push(`line ${line} "${text.trim().slice(0,80)}" is not read as a record because ${reason}`);
 for(const rest of markedLines(prData.body,QUESTION_LINE)){
  // #2471 (#2444): a note may follow 対象内 after a colon ("対象内: <note>"); 未確認 keeps its 探した場所.
  const match=/^(\S+)\s+(?:(対象内)(?:\s*[:：].*)?|(\S+)(?:\s+探した場所\s*[:：]\s*(.*))?)$/.exec(rest),id=match?.[1],disposition=match?.[2]??match?.[3],searched=match?.[4];
  if(!match){problems.push(`a line "${QUESTION_LINE} ${rest.slice(0,80)}" is not in the form "<id> 対象内" (a note after a colon: "<id> 対象内: <note>") or "<id> 未確認 探した場所: <places>"`);continue;}
  // #2428: a record of a carried question that holds none under the current rule is allowed and not required.
  if(settled.has(id))continue;
  if(!byId.has(id)){problems.push(`${id} is not a question of these reviews`);continue;}
  if(records.has(id)){problems.push(`${id} is recorded more than once`);continue;}
  records.set(id,{id,disposition,searched:(searched??'').trim()});
  if(!DISPOSITIONS.includes(disposition))problems.push(`${id}: the disposition is ${disposition.slice(0,40)}, not ${DISPOSITIONS.join(' or ')} (the parent does not decide 対象外; the decision owner does, in a PR comment)`);
  else if(disposition==='未確認'&&!records.get(id).searched)problems.push(`${id}: 未確認 needs 探した場所: <where you looked>`);
 }
 const missing=expected.filter(id=>!records.has(id));
 if(missing.length)problems.push(`no record of ${missing.join(', ')}`);
 const extra={expected,records:[...records.values()],sources:Object.fromEntries(questions.map(q=>[q.id,q.source]))};
 const sources=markedLines(prData.body,QUESTION_SOURCE_LINE);
 for(const source of sources)if(!byId.has(source.split(/\s+/)[0])&&!settled.has(source.split(/\s+/)[0]))problems.push('A question source refers to a question outside the submitted evidence');
 if(!problems.length)for(const {id,source} of questions){
  if(!sourceMatches(sources,id,source))problems.push(`${id} needs "${QUESTION_SOURCE_LINE} ${id} ${source}" to identify the review that raised it`);
 }
 // #2471: an example line (code) that looks like a record is named only here, where a record is missing or wrong.
 if(problems.length)for(const {line,text,reason} of exampleQuestionRecords(prData.body))problems.push(`line ${line} "${text.trim().slice(0,80)}" is not read as a record because ${reason}; write the record as plain text`);
 if(problems.length)return item('questions','fail',`the reviews report question=${expected.length} (${expected.join(', ')}) and the PR body does not record them: ${problems.join('; ')}. Check once whether each input is reached (the requirement, the Issue, callers the Reviewer did not see), then ${form}`,extra);
 const unconfirmed=expected.filter(id=>records.get(id).disposition==='未確認');
 const {decisions,conflicts,ignored}=expected.length?questionDecisions(gh,repo,pr,prData,byId):{decisions:new Map(),conflicts:new Set(),ignored:[]};
 if(conflicts.size)return item('questions','fail',`Conflicting decisions at the same update time (${[...conflicts].join(', ')}); the decision owner must record a newer unambiguous decision`,{...extra,conflicts:[...conflicts]});
 const decided=[...decisions.values()].map(d=>({id:d.id,decision:d.decision,by:d.by,at:d.at,where:d.where})),of=id=>decisions.get(id);
 // #2179 independent review M1: 対象内 is a Medium, so it is fixed only when a re-check that was asked about it
 // (host-session --in-scope-question, review.inScopeQuestions) ended without High or Medium; for the decision owner's
 // 対象内, one that ended after the decision. A later review that was not asked about it confirms nothing.
 const confirmed=(id,after)=>{const a=byId.get(id).askedBy.at(-1);return Boolean(a?.clean&&(after===undefined||Date.parse(a.endedAt)>after));};
 // The decision owner's 対象外 or 保留 settles a question the parent recorded 対象内 as well, by the rule reviewEvidence
 // binds the unresolved answer of the same question with (settles): made after the last re-check that left it open.
 const ownerSettled=id=>records.get(id).disposition==='対象内'&&settles(of(id),questionOpenAt(byId.get(id)));
 const unfixed=expected.filter(id=>{
  const decision=of(id);
  if(ownerSettled(id))return false;
  if(records.get(id).disposition==='対象内')return !confirmed(id,decision?.decision==='対象内'?decision.time:undefined);
  return decision?.decision==='対象内'&&!confirmed(id,decision.time);
 });
 const settledInScope=expected.filter(ownerSettled);
 const undecided=unconfirmed.filter(id=>!of(id)),deferred=[...unconfirmed,...settledInScope].filter(id=>of(id)?.decision==='保留');
 Object.assign(extra,{decisions:decided,undecided,deferred,...(ignored.length?{ignored}:{})});
 const head=undecided.length?`${undecided.length} unconfirmed question(s) without a decision (${undecided.join(', ')}); `:'';
 if(unfixed.length){
  const dirs=lastReview?.dirs??[],ids=unfixed.map(id=>`--in-scope-question ${id}`).join(' ');
  const next=lastReview&&lastReview.round<MAX_RECHECKS?`fix it with its test, commit, and run the re-check that confirms it: host-session ... ${dirs.map(dir=>`--previous-review ${shellArg(dir)}`).join(' ')} ${ids} (with nothing left to commit, an explicit reached-question re-check may confirm the same HEAD within the remaining rounds, also after clean merges of the base)`:`${MAX_RECHECKS} re-checks are done: report to the decision owner and start again with a new first review`;
  return item('questions','fail',`${head}${unfixed.join(', ')} is 対象内, a Medium, and no re-check that was asked about it (--in-scope-question) ended without High or Medium${unfixed.some(id=>records.get(id).disposition!=='対象内')?' after the decision':''}; ${next} (review.md「質問の処置」)`,extra);
 }
 const summary=`${expected.length} question(s) recorded: ${expected.length-unconfirmed.length-settledInScope.length} 対象内 and re-checked, ${settledInScope.length?`${settledInScope.length} 対象内 settled by the decision owner (${settledInScope.map(id=>`${id} ${of(id).decision}`).join(', ')}), `:''}${unconfirmed.length} 未確認 (decided ${unconfirmed.length-undecided.length}${deferred.length?`, of which ${deferred.length} 保留: the decision is still open, keep it in the PR and at the head of every report`:''})`;
 if(!undecided.length)return item('questions','pass',summary,extra);
 const ask=`the decision owner records, for each, one line in a PR comment: "${QUESTION_DECISION_LINE} <id> 対象内" (fix it as a Medium), "${QUESTION_DECISION_LINE} <id> 対象外" or "${QUESTION_DECISION_LINE} <id> 保留" (merge, the decision stays open). Include "${QUESTION_SOURCE_LINE} <id> <status SHA-256>" in the same comment using the hash in questions.sources. An Agent writes that line only for a decision the owner stated in this conversation. A merge grant, also a standing one, is not consent to merging with unconfirmed questions; report the count at the head of every report until it is decided (review.md「質問の処置」)`;
 let found;
 if(!SHA.test(baseSha??''))return item('questions','unreadable',`${head}the checked base commit is unknown; ${ask}`,extra);
 try{found=contents(gh,`repos/${repo}/contents/${REVIEW_EVIDENCE_CONFIG}?ref=${encodeURIComponent(baseSha)}`);}
 catch(error){return item('questions','unreadable',`${head}${REVIEW_EVIDENCE_CONFIG} on ${base} cannot be read (${error.message}), so whether this project merges with unconfirmed questions is unknown; retry, or ${ask}`,extra);}
 let config=null;
 if(found){try{config=JSON.parse(decode(found));}catch{config=undefined;}
  if(!config||typeof config!=='object'||Array.isArray(config)||(config.allowUnconfirmedQuestions!==undefined&&typeof config.allowUnconfirmedQuestions!=='boolean'))return item('questions','fail',`${head}${REVIEW_EVIDENCE_CONFIG} on ${base} is not an object with "allowUnconfirmedQuestions": true|false; ${ask}`,extra);}
 if(config?.allowUnconfirmedQuestions!==true)return item('questions','fail',`${head}${ask}. A project that accepts merging them sets "allowUnconfirmedQuestions": true in ${REVIEW_EVIDENCE_CONFIG} on ${base} (protected paths still require a decision)`,extra);
 // A base-side conflict resolution can change a file outside the re-check's covered paths. Bind the actual
 // submission paths to the verified base and HEAD, including both names of a rename. An incomplete list cannot qualify.
 const comparison=gh(['api',`repos/${repo}/compare/${encodeURIComponent(baseSha)}...${headSha}?per_page=100`]);
 const validPath=p=>typeof p==='string'&&p.trim()&&!p.includes('\0');
 const files=comparison.files,mergeBase=comparison.merge_base_commit?.sha,actual=Array.isArray(files)&&files.length<100&&typeof mergeBase==='string'&&SHA.test(mergeBase)&&['ahead','identical','behind','diverged'].includes(comparison.status)&&files.every(file=>validPath(file?.filename)&&typeof file.status==='string'&&Object.hasOwn(GH_STATUS,file.status)&&(file.status!=='renamed'||validPath(file.previous_filename))&&(file.previous_filename===undefined||validPath(file.previous_filename)))?files.flatMap(file=>[file.filename,...(file.previous_filename?[file.previous_filename]:[])]):null;
 const listed=actual!==null&&paths.every(list=>Array.isArray(list)&&list.length&&list.every(validPath)),area=listed?[...new Set([...paths.flat(),...actual])].filter(stopArea):[];
 if(!listed||area.length)return item('questions','fail',`${head}${base} allows merging with unconfirmed questions (${REVIEW_EVIDENCE_CONFIG}), but not here: ${listed?`the change touches protected paths (${area.slice(0,5).join(', ')}${area.length>5?', ...':''})`:actual===null?'the submitted path list is unavailable or incomplete, so the area is unknown':'a review has no list of the paths it covered, so the area is unknown'}; ${ask}`,{...extra,allowed:true,stopArea:area});
 // #2540: this pass rests on the base read at baseSha; the tip is read again after those reads, and a tip that moved
 // during the check asks for a re-run (only then: a PR whose baseRefOid is behind the tip is judged at the tip).
 const after=gh(['api',`repos/${repo}/branches/${encodeURIComponent(base)}`]).commit?.sha;
 if(after!==baseSha)return item('questions','fail',`${head}the tip of ${base} moved during the check (${baseSha} to ${SHA.test(after??'')?after:'unreadable'}); run merge-check again`,extra);
 return item('questions','pass',`${head}${base} allows merging with them (${REVIEW_EVIDENCE_CONFIG}) and every covered path is outside the protected path patterns. Keep the count at the head of every report until the decision owner decides; ${summary}`,{...extra,allowed:true});

}

/**
 * Without --review-status the reviewed HEAD is only claimed (--reviewed). A base whose
 * .agent-skill-chain/review-evidence.json has "required": true fails that; otherwise it is reported as legacy-unverified.
 * The setting is read from the base branch (a PR cannot turn it off for itself); unreadable or invalid fails closed.
 */
export const REVIEW_EVIDENCE_CONFIG='.agent-skill-chain/review-evidence.json';
function legacyEvidence(gh,repo,base){
 const how='pass every host-session review of this PR in order with --review-status <output-dir>/status.json (first review, then each re-check) instead of --reviewed (merge-grant.md)';
 let found;
 try{found=contents(gh,`repos/${repo}/contents/${REVIEW_EVIDENCE_CONFIG}?ref=${encodeURIComponent(base)}`);}
 // Whether the base requires evidence is unknown, so --reviewed alone fails closed; the migration path is given.
 catch(error){return item('reviewEvidence','unreadable',`legacy-unverified: ${REVIEW_EVIDENCE_CONFIG} on ${base} cannot be read (${error.message}), so whether ${base} requires review evidence is unknown and --reviewed alone is not accepted; retry, or ${how}`,{legacy:true});}
 let required=false;
 if(found){
  let config;try{config=JSON.parse(decode(found));}catch{config=null;}
  if(!config||typeof config!=='object'||Array.isArray(config)||typeof config.required!=='boolean')return item('reviewEvidence','fail',`${REVIEW_EVIDENCE_CONFIG} on ${base} is not {"required": true|false}`);
  required=config.required;
 }
 return required?item('reviewEvidence','fail',`legacy-unverified: ${base} requires review evidence (${REVIEW_EVIDENCE_CONFIG}); --reviewed alone does not show that the review completed or covered the PR; ${how}`,{legacy:true})
  :item('reviewEvidence','info',`legacy-unverified: --reviewed is taken as given; whether that review completed, covered the whole PR and left no High or Medium is not checked. To verify it, ${how}`,{legacy:true});
}

const GH_STATUS={added:'added',modified:'modified',removed:'removed',renamed:'renamed',copied:'copied'};
// Only gh's own HTTP 404 (after the route, which may itself contain 404) is absence; any other error is thrown (fail closed).
function contents(gh,route){try{return gh(['api',route]);}catch(error){if(/ failed: [\s\S]*\bHTTP 404\b/.test(error.message.slice(error.message.indexOf(' failed: '))))return null;throw error;}}
const enc=p=>p.split('/').map(encodeURIComponent).join('/');
/** The Git mode of a path in a commit's tree, walked one level at a time; a missing entry or a truncated tree is unreadable. */
function treeMode(gh,repo,root,path){
 let sha=root;
 if(!sha)return {why:'the commit tree is unreadable'};
 const segs=path.split('/');
 for(const [i,seg] of segs.entries()){
  const t=gh(['api',`repos/${repo}/git/trees/${sha}`]),e=Array.isArray(t.tree)?t.tree.find(e=>e.path===seg):null;
  if(!e)return {why:t.truncated?'its tree is truncated':'no tree entry (treated as unreadable)'};
  if(i===segs.length-1)return typeof e.mode==='string'&&e.mode?{mode:e.mode}:{why:'tree entry has no mode'};
  if(e.type!=='tree'||!e.sha)return {why:'a path segment is not a directory'};
  sha=e.sha;
 }
}
/** A file's text at a ref where its tree entry exists: null when it cannot be read (404, or empty content for a
 * non-empty file); a 404 here is an inconsistency, never an empty file (fail closed). */
function fileText(gh,repo,path,ref){
 const r=contents(gh,`repos/${repo}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`);
 if(!r)return null;
 if(Array.isArray(r)||typeof r.content!=='string'||(!r.content&&r.size!==0))return null;
 return decode(r);
}
const decode=f=>Buffer.from(String(f.content??''),'base64').toString('utf8');

function lightConfig(gh,repo,ref){
 const c=contents(gh,`repos/${repo}/contents/${CONFIG_FILE}${ref}`);
 return c?parseLightConfig(decode(c)):null;
}

/**
 * The paths the push of the PR's merge changes, as risk-check's mergePushPaths reads them locally: both sides of a rename.
 * None (a path filter then counts as matching) when that cannot be confirmed: no file, 1,000 commits or more (GitHub then
 * runs the workflow whatever the paths), or a path that may land elsewhere because the base tip no longer has a changed
 * file, or the directory of an added one (Git's rename detection can carry the change there). Read only for a change the
 * gate takes light otherwise, so a large change costs no tree reads.
 */
function mergePushPaths(gh,repo,base,cmp){
 const paths=cmp.files.flatMap(f=>[f.filename,...(f.previous_filename?[f.previous_filename]:[])]);
 if(!paths.length||!Number.isInteger(cmp.total_commits)||cmp.total_commits>=1000)return [];
 const tip=gh(['api',`repos/${repo}/commits/${encodeURIComponent(base)}`]).commit?.tree?.sha??null;
 const has=(p,dir)=>{const m=treeMode(gh,repo,tip,p).mode;return dir?m==='040000':Boolean(m)&&m!=='040000';};
 const lands=(p,added)=>added?(p.lastIndexOf('/')<0||has(p.slice(0,p.lastIndexOf('/')),true)):has(p,false);
 for(const f of cmp.files){
  if(!lands(f.filename,f.status==='added'||f.status==='renamed'||f.status==='copied'))return [];
  if(f.previous_filename&&!lands(f.previous_filename,false))return [];
 }
 return paths;
}
/**
 * #2843: --distribution, a PR that only updates the distributed ASC assets. Passes when every changed path is what
 * project-assets of the checked official release writes on the PR's merge base (src/distribution-match.mjs), read in the
 * local clone merge-check runs in; the merge base is GitHub's. The required checks are read as on the normal path.
 */
function checkDistribution(gh,repo,head,base,local,match){
 if(!local)return item('distribution','fail','--distribution compares the change in a local clone: run merge-check in a checkout of the repository that has the PR HEAD');
 const mb=gh(['api',`repos/${repo}/compare/${encodeURIComponent(base)}...${head}?per_page=1`]).merge_base_commit?.sha;
 if(!SHA.test(mb??''))throw Error(`compare ${base}...${head} gives no merge base`);
 for(const sha of [head,mb])if(!hasCommit(local,sha))return item('distribution','fail',`${sha} is not in the local Git of ${local}: fetch the PR branch and ${base} (git fetch <remote> ${base} <PR branch>), then run merge-check again`);
 const m=match({cwd:local,mergeBase:mb,head,cacheDir:releaseCacheDir(local)});
 const extra={match:m.kind,from:m.from,to:m.to,release:m.release,mergeBase:mb,excluded:m.excluded.length,excludedSha256:m.excludedSha256,residual:m.residual};
 if(m.kind==='distribution-only')return item('distribution','pass',`${distributionLine(m)}; no independent review is needed for it, and the required checks must still pass on the PR HEAD`,extra);
 return item('distribution','fail',`${distributionLine(m)}; not a distribution-only update, so review it on the normal path (review-run, then merge-check --review-status <status.json>...)${m.kind==='mixed'?': review-run gives the Reviewer only the paths that do not match':''}`,extra);
}
/**
 * #2843: a first review that left paths matching the official release out of its diff (host-session records them in
 * diff.distribution). merge-check does not take the record's word: it replays the judgement in the review's worktree and
 * requires the same excluded path set. The problem, or null.
 */
export function distributionEvidenceProblem(entries,match=defaultDistributionMatch){
 for(const {file,status} of entries??[]){
  const d=status?.diff?.distribution;if(d===undefined)continue;
  if(status.review?.kind!=='initial')return `${file}: only a first review can leave paths to the distribution match`;
  const dir=status.targetDirectory;
  if(typeof dir!=='string'||!fs.existsSync(dir))return `${file}: the review's worktree ${dir} is not here, so the paths it left to the distribution match cannot be checked`;
  // The paths the diff left out (excludedPathList) are the ones the hash names.
  if(!d||!Number.isSafeInteger(d.excluded)||!/^[0-9a-f]{64}$/.test(d.excludedSha256??'')||!Array.isArray(d.excludedPathList)||d.excludedPathList.length!==d.excluded||d.excludedPathList.some(p=>typeof p!=='string')||pathSetSha256(d.excludedPathList)!==d.excludedSha256)return `${file}: invalid distribution record`;
  const m=match({cwd:dir,mergeBase:status.diff.mergeBase,head:status.targetHead,cacheDir:releaseCacheDir(dir)});
  if(m.kind!=='mixed'||m.excluded.length!==d.excluded||m.excludedSha256!==d.excludedSha256)return `${file}: the paths this review left out as matching the official release are not the ones the release matches now (${distributionLine(m)}); run a full review without the distribution match`;
 }
 return null;
}
/** The PR's changed files between its merge base and `head` as riskGate reads them (compare, Git tree modes, both texts),
 * the texts read only when at most `readUpTo` files count against the limits. */
function prFiles(gh,repo,head,base,readUpTo){
 // compare binds the file list to the --head SHA (pulls/{pr}/files could move under us). It lists at most 300 files;
 // per_page=100 and 100 or more files fail here, so a truncated list cannot make a change light.
 const cmp=gh(['api',`repos/${repo}/compare/${encodeURIComponent(base)}...${head}?per_page=100`]);
 if(!Array.isArray(cmp.files)||cmp.files.length>=100)throw Error(`compare ${base}...${head} lists no files or reached the page limit`);
 // The old side of the PR's diff is the merge base, not the base tip (a later base change must not hide or add a delta).
 const mb=cmp.merge_base_commit?.sha;if(!/^[0-9a-f]{40}$/.test(mb??''))throw Error(`compare ${base}...${head} gives no merge base`);
 // The compare API has no file mode. A change without changed lines is a mode-only change (not light); a small change
 // is read through Git tree modes at the HEAD and at the base (a Contents API type follows symlinks, so it cannot be used).
 const files=cmp.files.map(f=>{const patch=String(f.patch??''),ls=patch.split('\n');return {path:f.filename,status:GH_STATUS[f.status]??'other',additions:f.additions??0,deletions:f.deletions??0,binary:!f.patch&&(f.changes??0)>0,submodule:/^[+-]Subproject commit /m.test(patch),modeChange:(f.changes??0)===0,addedLines:ls.filter(l=>l.startsWith('+')).map(l=>l.slice(1)),removedLines:ls.filter(l=>l.startsWith('-')).map(l=>l.slice(1))};});
 // Beyond the effective maxFiles riskGate rejects anyway; up to it every file is checked, test files included (#2265:
 // they are not counted against maxFiles, so the count here is the one riskGate uses, never files.length).
 if(countedFiles(files).length<=readUpTo){
  const trees=new Map(),treeOf=rev=>{if(!trees.has(rev))trees.set(rev,gh(['api',`repos/${repo}/commits/${encodeURIComponent(rev)}`]).commit?.tree?.sha??null);return trees.get(rev);};
  for(const f of files.filter(f=>f.status!=='removed')){
   const at=treeMode(gh,repo,treeOf(head),f.path);
   if(!at.mode)f.unreadable=`unreadable at the HEAD (${at.why})`;
   else if(at.mode==='160000')f.submodule=true;else if(at.mode==='120000')f.symlink=true;
   if(f.status==='modified'){
    const was=treeMode(gh,repo,treeOf(mb),f.path);
    if(!was.mode)f.unreadable=`unreadable at the base (${was.why})`;else if(at.mode&&was.mode!==at.mode)f.modeChange=true;
   }
   if(f.binary||f.submodule||f.symlink||f.unreadable)continue;
   const now=fileText(gh,repo,f.path,head),was=f.status==='added'?'':fileText(gh,repo,f.path,mb);
   if(now===null||was===null)f.unreadable='file content is unreadable (over 1MB or empty response)';else Object.assign(f,textFacts(was,now)); // #2179: both texts (the authorization rules read them), as risk-check's localFiles gives them
  }
 }
 return {cmp,files};
}
/** The tier of the PR at `head` (riskGate's tier, with the config read from the BASE branch: a PR cannot change its own
 * tier). Any read that fails leaves the tier normal. */
export function checkTier(gh,repo,head,base){
 try{
  const config=lightConfig(gh,repo,`?ref=${encodeURIComponent(base)}`),{cmp,files}=prFiles(gh,repo,head,base,smallCodeLimits(config).maxFiles);
  // (CodeRabbit on da9bdff20) A docs change is taken as small-code only without a reason against the tier (smallCode:false,
  // its limits): riskGate gives docs whatever tierReasons holds.
  const gate=riskGate(files,config),tier=gate.tier==='docs'?gate.tierReasons.length?'normal':'small-code':gate.tier;
  if(tier!=='small-code')return {tier,deploy:null,detail:`the tier at ${head} is normal: ${gate.tierReasons.slice(0,3).join('; ')}`};
  // A deploy on merge keeps the tier; what merge-check takes after the review is narrower then (quickReviewed).
  const deploy=gate.deployOnMerge?['deployOnMerge is true in light-path.json']:deployOnMergeReasons(gh,repo,base,cmp,false);
  return {tier,deploy:deploy.length?deploy.slice(0,2).join('; '):null,detail:`the tier at ${head} is small-code (${gate.stats.nonTestFiles} non-test file(s), ${gate.stats.nonTestLines} non-test line(s))`};
 }catch(error){return {tier:'normal',detail:`the tier at ${head} could not be read (${error.message.slice(0,200)})`};}
}
/** Why the merge of the PR may start a deploy: the base's workflows GitHub runs, read as risk-check reads them. `normalAnyway`: the
 * change is normal anyway, so the paths of the merge's push are not read (a path filter then counts as matching). */
function deployOnMergeReasons(gh,repo,base,cmp,normalAnyway){
 const ref=`?ref=${encodeURIComponent(base)}`,reasons=[];
 const dir=contents(gh,`repos/${repo}/contents/.github/workflows${ref}`);
 if(Array.isArray(dir)){
  const entries=[];
  for(const e of dir.filter(e=>e.type==='file'&&isWorkflowFile(e.path))){ // the workflows GitHub runs, as risk-check lists them
   const w=contents(gh,`repos/${repo}/contents/${e.path}${ref}`);
   // Empty content (a file over 1MB, or gone) cannot be read: treated as a deploy (fail closed).
   if(!w||typeof w.content!=='string'||!w.content)reasons.push(`${e.path}: unreadable at the base (treated as deploy on merge)`);else entries.push({name:e.path,text:decode(w)});
  }
  // The same judgement as risk-check (mergePushPaths there): the PR's base branch and the paths the merge's push changes.
  reasons.push(...deployReasons(entries,{branches:[String(base).replace(/^refs\/heads\//,'')],paths:normalAnyway?[]:mergePushPaths(gh,repo,base,cmp)}));
 }
 return reasons;
}
/** Light path: the risk gate over the PR files, with the config and workflows read from the BASE branch (a PR cannot enable itself). */
function checkLight(gh,repo,head,base){
 const ref=`?ref=${encodeURIComponent(base)}`;
 const config=lightConfig(gh,repo,ref);
 const {cmp,files}=prFiles(gh,repo,head,base,Number.isInteger(config?.maxFiles)&&config.maxFiles>0?config.maxFiles:3);
 const gate=riskGate(files,config),reasons=[...gate.reasons];
 reasons.push(...deployOnMergeReasons(gh,repo,base,cmp,gate.reasons.length>0));
 const list=files.map(f=>`${f.path} (+${f.additions}/-${f.deletions})`),extra={path:reasons.length?'normal':'light',reasons,stats:gate.stats,files:files.map(f=>f.path),fileStats:files.map(f=>({path:f.path,status:f.status,additions:f.additions,deletions:f.deletions}))};
 return reasons.length?item('lightPath','fail',`not eligible for the light path: ${reasons.join('; ')}`,extra):item('lightPath','pass',`light path: ${files.length} file(s) (${gate.stats.nonTestFiles} non-test) ${list.join(', ')}, ${gate.stats.nonTestLines} non-test line(s)${gate.stats.docsOnly?', docs only':''}; required checks must still pass on the PR HEAD`,extra);
}

function previousDay(iso){const d=new Date(iso);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);}

/** Read an Issue or PR body and every comment (issue comments; for a PR also review comments and review bodies). */
function readThread(gh,repo,number){
 const issue=gh(['api',`repos/${repo}/issues/${number}`]);
 const entries=[{where:`#${number} body`,text:issue.body,at:[issue.created_at,issue.updated_at]}];
 for(const c of pages(gh,`repos/${repo}/issues/${number}/comments`,d=>d,issue.comments))entries.push({where:`#${number} comment ${c.id}`,text:c.body,at:[c.created_at,c.updated_at]});
 if(issue.pull_request){
  const pull=gh(['api',`repos/${repo}/pulls/${number}`]);
  for(const c of pages(gh,`repos/${repo}/pulls/${number}/comments`,d=>d,pull.review_comments))entries.push({where:`#${number} review comment ${c.id}`,text:c.body,at:[c.created_at,c.updated_at]});
  // REST reviews carry no edit time; GraphQL gives updatedAt and lastEditedAt so an edit after the grant is seen.
  const [owner,name]=repo.split('/');
  const reviews=connection(gh,after=>`{repository(owner:${ghq(owner)},name:${ghq(name)}){pullRequest(number:${number}){reviews(first:100${after?`,after:${ghq(after)}`:''}){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,body,createdAt,submittedAt,updatedAt,lastEditedAt}}}}}`,d=>d?.data?.repository?.pullRequest?.reviews);
  for(const r of reviews)entries.push({where:`#${number} review ${r.id}`,text:r.body,at:[r.createdAt,r.submittedAt,r.updatedAt,r.lastEditedAt]});
 }
 return entries;
}

/**
 * Read every page of an issue search. Results over one page are read twice and must match: the set can change
 * between pages, which a count check alone does not see.
 */
function readSearch(gh,route,label){
 const readAll=()=>{
  const first=gh(['api',`${route}&per_page=100&page=1`]);
  if(first.incomplete_results!==false)throw Error(`search for ${label} returned incomplete results`);
  if(!Number.isInteger(first.total_count)||first.total_count>=1000)throw Error(`search for ${label} reached the 1000-result limit or has no count`);
  const items=[...first.items];
  for(let page=2;items.length<first.total_count&&page<=10;page++){
   const next=gh(['api',`${route}&per_page=100&page=${page}`]);
   if(next.incomplete_results!==false||next.total_count!==first.total_count)throw Error(`search for ${label} changed or was incomplete on page ${page}`);
   items.push(...next.items);
  }
  const ids=items.map(i=>i.url??`${i.repository_url}#${i.number}`);
  if(new Set(ids).size!==items.length)throw Error(`search for ${label} returned duplicates across pages`);
  if(items.length!==first.total_count)throw Error(`search for ${label} read ${items.length} of ${first.total_count}`);
  return {items,ids:ids.join('\n'),pages:Math.ceil(first.total_count/100)};
 };
 const once=readAll();
 if(once.pages>1&&readAll().ids!==once.ids)throw Error(`search for ${label} changed while it was read`);
 return once.items;
}

function checkRevocation(gh,repo,pr,grantAt,scopes){
 const since=previousDay(grantAt),grant=Date.parse(grantAt),targets=new Map([[`${repo}#${pr}`,{repo,number:pr}]]);
 for(const scope of scopes){
  const q=`"${REVOKED}" ${scope.kind==='repo'?`repo:${scope.value}`:`user:${scope.value}`} updated:>=${since}`;
  // Sorted by creation time so pages keep their order; readSearch also detects a set that changes while read.
  const route=`search/issues?q=${encodeURIComponent(q)}&sort=created&order=asc`;
  const items=readSearch(gh,route,`${scope.kind} ${scope.value}`);
  for(const found of items){
   const r=/repos\/([^/]+\/[^/]+)$/.exec(found.repository_url??'')?.[1];
   if(!r||!REPO.test(r))throw Error(`search result #${found.number} has no repository`);
   targets.set(`${r}#${found.number}`,{repo:r,number:found.number});
  }
 }
 const hits=[];
 for(const {repo:r,number} of targets.values()){
  for(const entry of readThread(gh,r,number)){
   const lines=revocationLines(entry.text);if(!lines.length)continue;
   // Unknown or equal times count as after the grant: when the order is unknown the revocation wins (skills/asc/references/merge-grant.md).
   const times=entry.at.filter(Boolean).map(Date.parse).filter(Number.isFinite),at=times.length?Math.max(...times):Number.NaN;
   if(!(at<grant))hits.push({where:`${r} ${entry.where}`,at:Number.isFinite(at)?new Date(at).toISOString():null,lines});
  }
 }
 const read=[...targets.keys()];
 if(hits.length)return item('revocation','fail',`${hits.length} line-start ${REVOKED} line(s) newer than the grant ${grantAt}; the recorded grant cannot be used unless a later re-grant is recorded (skills/asc/references/merge-grant.md)`,{hits,read});
 return item('revocation','pass',`no line-start ${REVOKED} after ${grantAt} in ${read.length} Issue/PR (search scope: ${scopes.map(s=>`${s.kind}:${s.value}`).join(', ')}; updated since ${since})`,{read});
}

/** The pull request commits route lists at most this many commits. */
const PR_COMMITS_LIMIT=250;
/**
 * Every commit of the PR. Below 250 the pull request's commits route (unchanged). From 250 on, that route cuts the list,
 * so the compare route is read page by page between full SHAs: before merge the PR's baseRefOid and headRefOid, after merge
 * the merge commit's first parent and headRefOid. The distinct SHAs read must equal both the compare total_commits and
 * the PR's commit count, and include the head; anything else (a failed page, a count that moved) throws.
 */
function prCommits(gh,repo,number,pr,afterMerge=false){
 // GraphQL commits.totalCount is the PR's true count above 250 (it equals REST pulls/{n} commits; checked on public PRs of 314 and 388 commits).
 const count=pr.commits?.totalCount;
 if(!(Number.isInteger(count)&&count>=PR_COMMITS_LIMIT)){
  const commits=pages(gh,`repos/${repo}/pulls/${number}/commits`,d=>d);
  if(commits.length<PR_COMMITS_LIMIT)return commits;
 }
 if(!Number.isInteger(count))throw Error(`the PR lists ${PR_COMMITS_LIMIT} or more commits and its commit count could not be read`);
 const head=pr.headRefOid;
 let base=pr.baseRefOid;
 if(afterMerge){const oid=pr.mergeCommit?.oid;base=SHA.test(oid??'')?gh(['api',`repos/${repo}/commits/${oid}`])?.parents?.[0]?.sha:null;}
 if(!SHA.test(base??'')||!SHA.test(head??''))throw Error(`the ${afterMerge?'merge commit\'s first parent':'PR base'} or head is not a full SHA, so the commits cannot be compared`);
 let total=null;
 const rows=pages(gh,`repos/${repo}/compare/${base}...${head}`,d=>{if(!Array.isArray(d?.commits))return null;if(total!==null&&d.total_commits!==total)throw Error('compare total_commits changed while it was read');total=d.total_commits;return d.commits;},d=>d?.total_commits);
 // Every row must carry a full SHA and a message string (an empty message is read): a row without them is unreadable, not "no reference".
 for(const c of rows){if(!SHA.test(c?.sha??""))throw Error(`a compare row has no full SHA (${String(c?.sha).slice(0,40)})`);if(typeof c?.commit?.message!=="string")throw Error(`commit ${c.sha} has no readable message`);}
 const shas=new Set(rows.map(c=>c?.sha));
 if(shas.size!==total||shas.size!==count)throw Error(`read ${shas.size} distinct commits; compare ${base}...${head} counts ${total} and the PR ${count}`);
 if(!shas.has(head))throw Error(`the commits read do not include the PR head ${head}`);
 return rows;
}

function closingInfo(gh,repo,number,pr){
 const commits=prCommits(gh,repo,number,pr);
 const body=closingReferences(pr.body);
 const messages=commits.flatMap(c=>closingReferences(c.commit?.message).map(ref=>({sha:c.sha,ref})));
 const refs=pr.closingIssuesReferences;
 if(!refs||refs.nodes.length!==refs.totalCount)throw Error('closingIssuesReferences could not be read in full');
 const linked=refs.nodes.map(n=>`${n.repository.nameWithOwner}#${n.number}`);
 return item('closing','info',body.length||messages.length||linked.length?'closing keyword or linked Issue candidates were found; compare them with the completion criteria (review.md「完了の基準の照合」)':'no closing keyword or linked Issue',{body,commits:messages,linked});
}

/** At most this many Issues are read per after-merge check: the bound ones first, then the body's references; the rest is notRead. */
const ISSUE_LIMIT=30;
/** `owner/repo#N` for a closing keyword's target or a body reference (`#N`, `owner/repo#N`, an issues/pull URL); null if not one. */
export function issueRef(text,repo){
 const m=/(?:https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/(?:issues|pull)\/|(?:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+))?#)(\d+)\s*$/.exec(String(text));
 if(!m)return null;
 const r=m[1]??m[2]??repo;return REPO.test(r)?`${r}#${m[3]}`:null;
}
/**
 * Markdown text without fenced code, inline code, HTML comments and indented code blocks (4 spaces or a tab after a blank line).
 * A fence closes only on the same character repeated at least as long as the opening, followed by blanks (GFM). Inline code
 * spans pair backtick runs of the same length; comments and spans are taken in one pass, so a `<!--` inside code starts nothing and a backtick inside a comment pairs with nothing.
 * A list item's indented continuation is also dropped: this is an approximation for an info-only list.
 */
function outsideCode(text){
 const kept=[];let fence=null,blank=true,code=false;
 for(const line of String(text??'').split('\n')){
  if(fence){if(new RegExp(`^ {0,3}${fence[0]==='`'?'`':'~'}{${fence.length},}\\s*$`).test(line))fence=null;continue;}
  const open=/^ {0,3}(`{3,}|~{3,})/.exec(line);
  if(open&&!(open[1][0]==='`'&&line.slice(open[0].length).includes('`'))){fence=open[1];continue;}
  if(!line.trim()){blank=true;kept.push(line);continue;}
  code=/^(?: {4}|\t)/.test(line)&&(code||blank);blank=false;
  if(!code)kept.push(line);
 }
 // One left-to-right pass: whichever of an HTML comment or a code span starts first wins, as in GFM.
 return kept.join('\n').replace(/<!--[\s\S]*?(?:-->|$)|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g,'');
}
/** Issue references in a PR body outside code and HTML comments (`Relates to #N` and any other `#N`, `owner/repo#N` or issues URL). */
export function bodyReferences(text,repo){
 const plain=outsideCode(text);
 const found=plain.matchAll(/(?<![\w/&#-])(?:https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(?:issues|pull)\/\d+|(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#\d+)(?![\w/])/g);
 return [...new Set([...found].map(m=>issueRef(m[0],repo)).filter(Boolean))];
}
/** The state of one Issue by REST GET; a pull request is reported as such, a failed read as unreadable (never absent). */
function issueState(gh,ref){
 const [r,n]=ref.split('#');
 try{const d=gh(['api',`repos/${r}/issues/${n}`]);
  if(!['open','closed'].includes(d?.state))return {state:'unreadable',why:'no state in the answer'};
  return {state:d.pull_request?'pull-request':d.state,...(d.state_reason?{stateReason:d.state_reason}:{})};
 }catch(error){return {state:'unreadable',why:error.message};}
}

/**
 * After merge (#2173; post-merge.md): did the Issues bound by a closing keyword (PR body, commits) or a link actually close,
 * and which Issues the body refers to otherwise (Relates to #N...) are still open. Information only: it never fails the
 * check (the merge already happened), and a read that fails is listed as unreadable, not as absent or closed.
 */
function issuesAfterMerge(gh,repo,number,pr){
 const key=r=>r.toLowerCase(),self=key(`${repo}#${number}`),closing=new Map(),unreadable=[];
 const add=(ref,via)=>{if(!ref||key(ref)===self)return;const e=closing.get(key(ref))??{issue:ref,via:[]};if(!e.via.includes(via))e.via.push(via);closing.set(key(ref),e);};
 for(const t of closingReferences(pr.body))add(issueRef(t,repo),'body');
 try{
  const commits=prCommits(gh,repo,number,pr,true);
  for(const c of commits)for(const t of closingReferences(c.commit?.message))add(issueRef(t,repo),'commit');
 }catch(error){unreadable.push(`commit messages: ${error.message}`);}
 // A keyword typed only into the merge (squash) commit message closes the Issue but is not a link (CodeRabbit on #2175).
 try{const oid=pr.mergeCommit?.oid;if(oid)for(const t of closingReferences(gh(['api',`repos/${repo}/commits/${oid}`])?.commit?.message))add(issueRef(t,repo),'merge-commit');}
 catch(error){unreadable.push(`merge commit message: ${error.message}`);}
 const refs=pr.closingIssuesReferences;
 if(!refs||!Array.isArray(refs.nodes)||refs.nodes.length!==refs.totalCount)unreadable.push('linked Issues: closingIssuesReferences could not be read in full');
 for(const n of refs?.nodes??[]){const r=n?.repository?.nameWithOwner;if(r&&Number.isSafeInteger(n.number))add(`${r}#${n.number}`,'linked');else unreadable.push('linked Issues: a node without its repository or number');}
 // One limit over both kinds (#2173 review): the bound Issues are read first, so the body's references cannot crowd them out; the rest is notRead, never absent.
 const all=[...closing.values()],candidates=bodyReferences(pr.body,repo).filter(r=>key(r)!==self&&!closing.has(key(r)));
 const bound=all.slice(0,ISSUE_LIMIT).map(e=>({...e,...issueState(gh,e.issue)})),room=ISSUE_LIMIT-bound.length;
 const referred=candidates.slice(0,room).map(issue=>({issue,...issueState(gh,issue)}));
 const related=referred.filter(e=>e.state==='open'||e.state==='unreadable'),pullRequests=referred.filter(e=>e.state==='pull-request');
 const referredClosed=referred.filter(e=>e.state==='closed');
 const notRead=[...all.slice(ISSUE_LIMIT).map(e=>e.issue),...candidates.slice(room)];
 const list=(xs,s)=>xs.filter(e=>e.state===s).map(e=>e.issue);
 // Closed as not planned is not done: name those apart from the count.
 const closedText=xs=>{const np=xs.filter(e=>e.state==='closed'&&e.stateReason==='not_planned').map(e=>e.issue);return `${list(xs,'closed').length}${np.length?` (not planned [${np.join(', ')}])`:''}`;};
 const parts=[];
 if(bound.length)parts.push(`${bound.length} Issue(s) bound by a closing keyword or a link: closed ${closedText(bound)}, still open [${list(bound,'open').join(', ')}], unreadable [${list(bound,'unreadable').join(', ')}], pull requests (a keyword does not close them) [${list(bound,'pull-request').join(', ')}]`);
 if(referredClosed.length)parts.push(`${closedText(referredClosed)} other reference(s) in the body are closed Issues, not checked further`);
 if(pullRequests.length)parts.push(`pull requests referred to in the body [${list(pullRequests,'pull-request').join(', ')}]`);
 if(related.length)parts.push(`Issue(s) referred to in the body and not closed: open [${list(related,'open').join(', ')}], unreadable [${list(related,'unreadable').join(', ')}]`);
 if(notRead.length)parts.push(`${notRead.length} more reference(s) not read (limit ${ISSUE_LIMIT}): [${notRead.join(', ')}]`);
 if(unreadable.length)parts.push(`unreadable: ${unreadable.join('; ')}`);
 const open=list(bound,'open').length+list(bound,'unreadable').length+related.length+notRead.length+unreadable.length;
 const detail=parts.length?`${parts.join('; ')}${open?'. Check each open or unreadable one against its completion criteria (review.md「完了の基準の照合」); close it only with a close permission, otherwise report the unmet items to the decision owner (post-merge.md)':''}`:'no Issue is bound by a closing keyword or a link, or referred to in the PR body';
 return item('issues','info',detail,{closing:bound,related,...(pullRequests.length?{pullRequests}:{}),...(notRead.length?{notRead}:{}),...(unreadable.length?{unreadable}:{})});
}

/**
 * options: {repo, pr, head, base, reviewed | reviewStatus (loaded entries, review-evidence.mjs loadReviewStatus) | light, requireChecks, grantAt, scopes, afterMerge}
 * Returns {passed, items}; an item with status other than pass/info/not-applicable fails the check.
 */
/** #2437: what a before-merge check read of the PR and its evidence (not its verdicts), from the reads it already made:
 * the merge evidence binds a pass to it, and a failure with the same content removes the pass (src/merge-evidence.mjs).
 * Lists of any length (threads, checks, review status) are bound by their digest and count, so the record stays within
 * the reader's 64 KiB limit (#2441 CodeRabbit). The checks are read at the expected HEAD: when it is not the PR's HEAD,
 * they are not of the commit the content names, and are left out (null). */
const sha256=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const listBinding=list=>Array.isArray(list)?{count:list.length,sha256:sha256(list)}:null;
function readContent(repo,pr,head,prData,items){
 const found=name=>items.find(entry=>entry.name===name),checks=found('requiredChecks'),review=found('reviewEvidence');
 const sameHead=typeof prData.headRefOid==='string'&&prData.headRefOid.toLowerCase()===String(head).toLowerCase();
 const checkList=!sameHead?null:checks?.source==='github-required'?{githubRequired:true}:checks?.source==='light-docs-only'?{lightDocsOnly:true}:checks?.checks?.map(({context,state,conclusion,runId})=>({context,state,conclusion,runId}))??(checks?.evidence!==undefined?{localCheck:checks.evidence}:checks?.source==='no-test-chain'?{noTestChain:checks.chain}:null);
 // #2536: the PR's node id, which the enqueuePullRequest of a merge queue names instead of the number (src/merge-evidence.mjs).
 return {repo,pr,prNodeId:typeof prData.id==='string'?prData.id:null,head:prData.headRefOid??null,base:prData.baseRefName??null,baseSha:prData.baseRefOid??null,state:prData.state??null,isDraft:prData.isDraft??null,
  mergeStateStatus:prData.mergeStateStatus??null,bodySha256:typeof prData.body==='string'?sha256(prData.body):null,comments:prData.comments?.totalCount??null,
  threads:listBinding((prData.threads??[]).map(thread=>[thread.id??null,thread.isResolved===true])),
  checks:checkList===null?null:Array.isArray(checkList)?listBinding(checkList):checkList.githubRequired?{asc:listBinding(checks.checks?.map(({context,state,conclusion,runId})=>({context,state,conclusion,runId}))??null),github:listBinding(checks.github.required)}:checkList.lightDocsOnly?{lightDocsOnly:true}:checkList.noTestChain?{noTestChain:listBinding(checkList.noTestChain)}:{localCheckSha256:sha256(checkList.localCheck??null)},
  reviewStatus:listBinding(review?.statusSha256),reviewed:review?.reviewed??null};
}

/** #2488: how a HEAD that passed is merged: directly, or added to the base's merge queue, which merges it. On a queue base
 * `gh pr merge` queues by enabling auto-merge, which fails where the repository does not allow auto-merge (#2534): there the
 * HEAD is queued by the GraphQL enqueuePullRequest bound to it (expectedHeadOid). Whether it allows it is read, never guessed. */
const NODE_ID=/^[A-Za-z0-9_=-]+$/;
function queueItem(repo,pr,head,base,queue,settings,prData){
 const merge=`gh pr merge ${pr} --merge --match-head-commit ${head} --repo ${repo}`,after=`merge-check ${repo} ${pr} --head ${head} --base ${base} --after-merge`;
 if(!queue)return item('mergeQueue','info',`${base} does not require a merge queue: ${merge} merges this HEAD directly`,{queue:false});
 const timeout=Number.isSafeInteger(settings?.check_response_timeout_minutes)?settings.check_response_timeout_minutes:null;
 const method=typeof settings?.merge_method==='string'?settings.merge_method:null;
 const extra={queue:true,...(method?{mergeMethod:method}:{}),...(timeout!==null?{checkTimeoutMinutes:timeout}:{})};
 const wait=`${after} (again every minute or two while it reports pending, for at most ${timeout!==null?`${timeout+10} minutes (the queue's check timeout ${timeout} plus 10)`:'the queue\'s check timeout plus 10 minutes'}; then follow what it reports)`;
 const allowed=prData?.autoMergeAllowed;
 if(allowed===true)return item('mergeQueue','info',`${base} requires a merge queue${method?` (merge method ${method})`:''}: ${merge} adds this HEAD to the queue (gh enables auto-merge bound to it, which queues it), and the queue merges it after its required checks pass on the merged result; it is not merged when the command returns`,
  {...extra,next:[merge,wait]});
 if(allowed!==false)return item('mergeQueue','unreadable',`${base} requires a merge queue, and whether ${repo} allows auto-merge (autoMergeAllowed) could not be read: ${merge} queues only where auto-merge is allowed, so the command that queues this HEAD is not chosen`,{...extra,autoMergeAllowed:null});
 if(!NODE_ID.test(prData?.id??''))return item('mergeQueue','unreadable',`${base} requires a merge queue and ${repo} does not allow auto-merge, so this HEAD is queued by enqueuePullRequest, but the PR node id could not be read as one`,{...extra,autoMergeAllowed:false});
 const enqueue=`gh api graphql -f query='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){mergeQueueEntry{state position enqueuedAt}}}' -f id=${prData.id} -f h=${head}`;
 return item('mergeQueue','info',`${base} requires a merge queue${method?` (merge method ${method})`:''} and ${repo} does not allow auto-merge, so ${merge} fails there: ${enqueue} adds this HEAD to the queue only while the PR HEAD is still it (expectedHeadOid), and the queue merges it with its own merge method after its required checks pass on the merged result; it is not merged when the command returns. The merge hook checks this command against this check's pass (the same HEAD and PR node id, within its expiry) as it checks gh pr merge, so run it right after this check passes`,
  {...extra,autoMergeAllowed:false,next:[enqueue,wait]});
}

// #2488 M1: rule types whose requirements the items here read (pull_request: its parameters by PULL_REQUEST_READ) or that
// do not block a merge. Any other type (signatures, deployments, linear history, update, code
// scanning, a type added later) may be what keeps a PR BLOCKED, so it is not read as waiting only for the queue.
const QUEUE_READ_RULES=new Set(['deletion','non_fast_forward','creation','pull_request','required_status_checks','merge_queue']);
// #2488 N1: pull_request rule parameters read here: by reviewDecision (approvals, code owners), by the threads item, or not
// a merge requirement. Any other parameter that is on (not false, 0, null or empty) is a requirement not read, except
// the extra approval for unattributed changes, which is read as met only when every PR commit is attributed to a user.
const PULL_REQUEST_READ=new Set(['allowed_merge_methods','dismiss_stale_reviews_on_push','dismissal_restriction','required_approving_review_count','require_code_owner_review','required_review_thread_resolution']);
const UNATTRIBUTED='require_extra_approval_for_unattributed_changes';
const off=v=>v===false||v===null||v===0||Array.isArray(v)&&!v.length;
/** Whether every commit of the PR has a GitHub user as author and committer (more than 100 commits are not read: false). */
function commitsAttributed(gh,repo,pr){
 const [owner,name]=repo.split('/');
 const c=gh(['api','graphql','-f',`query={repository(owner:${ghq(owner)},name:${ghq(name)}){pullRequest(number:${pr}){commits(first:100){totalCount,nodes{commit{author{user{login}},committer{user{login}}}}}}}}`])?.data?.repository?.pullRequest?.commits;
 return Number.isSafeInteger(c?.totalCount)&&Array.isArray(c.nodes)&&c.totalCount===c.nodes.length&&c.nodes.length>0&&c.nodes.every(n=>n?.commit?.author?.user?.login&&n.commit.committer?.user?.login);
}
/** #2488 M1: on a merge-queue base BLOCKED is info only when nothing but the queue is read to block it; otherwise gh pr merge
 * would leave auto-merge enabled, which merges the PR later on its own without a new merge-check. */
function queueBlocked(prData,rules,attributed){
 const reasons=[];
 if(prData.mergeable!=='MERGEABLE')reasons.push(`mergeable ${prData.mergeable??'unread'}`);
 if(!rules)reasons.push('the base rules could not be read');
 else{
  // A null review decision (no review required) is read as met only when no pull_request rule asks for an approval.
  const asks=rules.pullRequest.some(p=>!p||typeof p!=='object'||Array.isArray(p)||p.required_approving_review_count!==0||p.require_code_owner_review!==false);
  if(prData.reviewDecision!=='APPROVED'&&!(prData.reviewDecision===null&&!asks))reasons.push(`reviewDecision ${prData.reviewDecision===undefined?'unread':prData.reviewDecision}${prData.reviewDecision===null?' while a pull_request rule asks for an approval or is not read':''}`);
  const other=[...new Set(rules.types.filter(t=>!QUEUE_READ_RULES.has(t)))];
  if(other.length)reasons.push(`base rules merge-check does not read: ${other.join(', ')}`);
  if(rules.classic)reasons.push('classic branch protection is on and its other requirements are not read');
  if(rules.pullRequest.some(p=>!p||typeof p!=='object'||Array.isArray(p)))reasons.push('a pull_request rule without readable parameters');
  for(const params of rules.pullRequest.filter(p=>p&&typeof p==='object'&&!Array.isArray(p)))for(const [key,value] of Object.entries(params)){
   if(PULL_REQUEST_READ.has(key)||off(value))continue;
   if(key===UNATTRIBUTED&&value===true){let ok=false;try{ok=attributed();}catch{/* unread: not met */}if(!ok)reasons.push(`pull_request rule ${key} is on and not every PR commit was read as attributed to a user`);continue;}
   reasons.push(`pull_request rule parameter ${key} ${JSON.stringify(value)} is not read`);
  }
 }
 return reasons.length?item('mergeState','fail',`mergeStateStatus BLOCKED on a base that requires a merge queue, and it may wait for more than the queue (${reasons.join('; ')}): gh pr merge would leave auto-merge enabled, which merges it later on its own; meet or report the requirement first`)
  :item('mergeState','info','mergeStateStatus BLOCKED on a base that requires a merge queue; mergeable, the review decision and the base rules read show nothing else blocking it, and the required checks and threads are checked by the items here');
}

/** #2488 M3: stopping a queued merge (the grant was revoked, or it must not merge): leave the queue and disable auto-merge. */
// Where the repository does not allow auto-merge (#2534) and the PR has no auto-merge request (one enabled before the
// setting was turned off stays), there is none to disable, so only the dequeue is given.
const stopQueued=(repo,pr,prData)=>[...(NODE_ID.test(prData.id??'')?[`gh api graphql -f query='mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}' -f id=${prData.id}`]:[]),...(prData.autoMergeAllowed===false&&!prData.autoMergeRequest?[]:[`gh pr merge ${pr} --disable-auto --repo ${repo}`])];
// #2488 Q1: right after gh pr merge, GitHub may not show the PR in the queue yet; auto-merge enabled this recently waits.
export const AUTO_MERGE_GRACE_MS=2*60_000;

/** #2488: a merge commit merges the checked HEAD: with the merge method its second parent is that HEAD. */
function mergeParent(gh,repo,oid,head){
 const parents=(gh(['api',`repos/${repo}/commits/${oid}`]).parents??[]).map(p=>p?.sha);
 if(parents.length===2&&parents.every(sha=>SHA.test(sha??'')))return parents[1]===head?item('mergeParent','pass',`the merge commit ${oid} merges ${head} (its second parent)`,{parents})
  :item('mergeParent','fail',`the merge commit ${oid} merges ${parents[1]}, not the checked HEAD ${head}`,{parents});
 if(parents.length===1&&SHA.test(parents[0]??''))return item('mergeParent','info',`the merge commit ${oid} has one parent (a squash or rebase merge), so it is not related to ${head} by its parents; the PR HEAD and state items are what was read`,{parents});
 return item('mergeParent','unreadable',`the parents of the merge commit ${oid} could not be read`);
}

/** #2488: on a merge-queue base the required checks ran on the merge commit (the queue's merge group); listed, not judged.
 * #2558: the same commit also gets runs after the merge (a push to the base), so each check run is bound to the event of its workflow
 * run by the check suite: only merge_group runs are the queue's checks, push runs are listed as post-merge verification, and a run of
 * neither event (another event, or another app with no workflow run) is listed apart. None of the latter two is counted. */
function mergeCommitChecks(gh,repo,oid,base){
 try{
  const required=baseRules(gh,repo,base,[]).contexts;
  const runs=pages(gh,`repos/${repo}/commits/${oid}/check-runs`,d=>d.check_runs,d=>d.total_count);
  // Only a valid suite id binds: a run or a check run without one is bound to no event (never undefined to undefined).
  const suite=id=>Number.isSafeInteger(id)&&id>0,eventOf=new Map(pages(gh,`repos/${repo}/actions/runs?head_sha=${oid}`,d=>d?.workflow_runs,d=>d?.total_count)
   .filter(r=>suite(r?.check_suite_id)&&typeof r.event==='string'&&r.event).map(r=>[r.check_suite_id,r.event]));
  const event=run=>suite(run.check_suite?.id)?eventOf.get(run.check_suite.id)??null:null;
  const stateOf=run=>!run?'missing':run.status!=='completed'?'pending':run.conclusion;
  // A required check run is matched as checkRequired matches it: by name, and by its app when the rule names one.
  const matches=(run,req)=>run?.name===req.context&&(req.integrationId===null||run.app?.id===req.integrationId);
  const latest=(req,pick)=>typeof req?.context!=='string'||!req.context?undefined:runs.filter(r=>matches(r,req)&&pick(event(r))).sort((a,b)=>b.id-a.id)[0];
  const results=required.map(req=>({context:req.context,state:stateOf(latest(req,e=>e==='merge_group'))}));
  const postMerge=required.flatMap(req=>{const run=latest(req,e=>e==='push');return run?[{context:req.context,state:stateOf(run)}]:[];});
  const unattributed=required.flatMap(req=>{const run=latest(req,e=>e!=='merge_group'&&e!=='push');return run?[{context:req.context,state:stateOf(run),event:event(run)}]:[];});
  // A required check reported as a commit status has no check suite, so it is bound to no event: it is listed apart, taken as
  // checkRequired takes it (by name, and by its issuing app when the rule names one), and not counted.
  // Read apart: statuses that cannot be read leave the check runs listed, and say so.
  let statuses=[],statusError=null;
  try{const statusOf=commitStatuses(gh,repo,oid);
   statuses=required.flatMap(req=>{if(typeof req?.context!=='string'||!req.context)return [];const {status,unverified}=statusOf(req);
    return status?[{context:req.context,state:status.state}]:unverified.length?[{context:req.context,state:'unverified'}]:[];});
  }catch(error){statusError=error.message;}
  const ok=results.filter(r=>r.state==='success').length,failed=results.filter(r=>r.state!=='success');
  const list=rows=>rows.map(r=>`${r.context} ${r.state}${'event' in r?` (${r.event??'no workflow run'})`:''}`).join(', ');
  return item('mergeCommitChecks','info',`${ok} of ${results.length} required checks succeeded in the merge queue (merge_group runs) on the merge commit ${oid}`
   +(failed.length?`; not successful in the queue: ${list(failed)}`:'')
   +(postMerge.length?`; after the merge, push runs on the same commit (post-merge verification, not queue checks): ${list(postMerge)}`:'')
   +(unattributed.length?`; runs bound to neither event (not counted): ${list(unattributed)}`:'')
   +(statuses.length?`; commit statuses, bound to no event (not counted): ${list(statuses)}`:'')
   +(statusError?`; the commit statuses were not read (${statusError})`:''),{checks:results,postMerge,unattributed,...(statuses.length?{statuses}:{}),...(statusError?{statusesUnreadable:statusError}:{})});
 }catch(error){return item('mergeCommitChecks','info',`unreadable: ${error.message}; the checks on the merge commit were not read`);}
}

/** #2488: a PR that is not merged after the merge command: still in the queue, left with auto-merge only, or removed. */
function notMerged(gh,repo,pr,head,base,prData){
 const state=`PR state is ${prData.state} (merged ${prData.merged})`;
 if(prData.state!=='OPEN')return item('merged','fail',state);
 const recheck=`run merge-check ${repo} ${pr} --head <HEAD> --base ${base} with the review evidence again before queueing it again`;
 if(prData.isInMergeQueue===true){
  const enqueuedAt=prData.mergeQueueEntry?.enqueuedAt??null,group=prData.mergeQueueEntry?.headCommit?.oid;
  // Only the runs of the current merge group (its head commit) count: a run of an earlier queueing, before its cause was fixed,
  // or of a group rebuilt when a PR ahead left the queue does not stop this one. Without a readable group commit it waits.
  const runs=SHA.test(group??'')?mergeGroupRuns(gh,repo,pr,head,base,group):[];
  const stalled=startupFailures(runs);
  if(stalled.length)return item('merged','fail',`${state}; it is in the merge queue of ${base}, but ${stalled.length} merge group run(s) of it ended in startup_failure, so their checks never report and the queue does not merge it: ${STARTUP_FAILURE_CAUSE}. Take it out of the queue with stop (only when a new --after-merge read shows the same enqueuedAt, ${enqueuedAt??'unknown'}), fix the cause, then ${recheck}`,{queued:true,enqueuedAt,stop:stopQueued(repo,pr,prData),mergeGroupRuns:runs});
  return item('merged','pending',`${state}; it is in the merge queue of ${base} (entry ${prData.mergeQueueEntry?.state??'state unknown'}, position ${prData.mergeQueueEntry?.position??'unknown'}): the queue merges it after its checks pass; run this again later (bounded) and do the sync and cleanup only after it is merged. If the merge permission is revoked meanwhile, run stop to take it out of the queue, only when a new --after-merge read shows the same enqueuedAt (${enqueuedAt??'unknown'}): another queueing of it, checked and permitted anew, is not stopped`,{queued:true,enqueuedAt,stop:stopQueued(repo,pr,prData)});
 }
 const enabled=Date.parse(prData.autoMergeRequest?.enabledAt??'');
 if(prData.autoMergeRequest&&prData.isMergeQueueEnabled===true&&Number.isFinite(enabled)&&Math.abs(Date.now()-enabled)<AUTO_MERGE_GRACE_MS)
  return item('merged','pending',`${state}; auto-merge was enabled at ${prData.autoMergeRequest.enabledAt} and GitHub has not shown the PR in the merge queue of ${base} yet: run this again in a minute; after ${AUTO_MERGE_GRACE_MS/60_000} minutes without it this fails and asks to disable auto-merge. If the merge permission is revoked meanwhile, run stop`,{autoMerge:true,stop:stopQueued(repo,pr,prData)});
 if(prData.autoMergeRequest)return item('merged','fail',`${state}; auto-merge is enabled but the PR is not in a merge queue, so it waits for a requirement merge-check did not read and would merge later on its own: disable it and report the requirement`,{autoMerge:true,next:[`gh pr merge ${pr} --disable-auto --repo ${repo}`]});
 if(prData.isMergeQueueEnabled!==true)return item('merged','fail',state);
 // #2534: an enqueuePullRequest has no auto-merge request to wait on, and GitHub may not show its entry yet; its answer's
 // enqueuedAt is what a later read is matched against, and stop is given for a permission revoked in that time.
 const enqueued=prData.autoMergeAllowed===false&&!prData.autoMergeRequest;
 const removed=`; it is not in the merge queue of ${base}: it was removed (a required check failed or timed out on the merged result, a push, or a removal by hand) or never queued${enqueued?' (queued by enqueuePullRequest, which has no grace time here: when its answer named a queue entry less than a minute ago, read this once more before treating it as removed. If the merge permission is revoked in that time, run stop only while no other queueing of this PR was checked and permitted after that answer (a dequeue of a PR not in the queue only fails), then read this again (bounded) and, when it shows the PR in the queue with the enqueuedAt of that answer, run the stop it gives; a merge done before GitHub shows the entry cannot be stopped)':''}. Read the merge group runs below: when the merged result failed, take in ${base}, fix and re-check; when a runner was not acquired or a test is unstable, ${recheck}`;
 const runs=mergeGroupRuns(gh,repo,pr,head,base);
 const last=runs[0]?.branch;// newest first: only the last merge group of it, not one before a fix
 const cause=last&&startupFailures(runs.filter(r=>r.branch===last)).length?`. A merge group run of it ended in startup_failure: ${STARTUP_FAILURE_CAUSE}; fix it before queueing again`:'';
 return item('merged','fail',`${state}${removed}${cause}`,{mergeGroupRuns:runs,...(enqueued?{stop:stopQueued(repo,pr,prData)}:{})});
}

/** A merge group run that ended in startup_failure never reports its checks. Seen when an Actions policy limits the workflow to
 * other events ("Event 'merge_group' is not allowed to trigger Actions workflows"). */
const STARTUP_FAILURE_CAUSE='the workflow did not start for the merge_group event; open the run to read the reason: when it says the event is not allowed, an Actions policy of the repository or organization (allowed events or workflows) excludes merge_group, so allow it there; otherwise fix the workflow file. Every workflow that reports a required check needs merge_group in its on: triggers';
function startupFailures(runs){return runs.filter(r=>r?.conclusion==='startup_failure');}

/** The workflow runs of this PR's merge groups (branches gh-readonly-queue/<base>/pr-<N>-<SHA>, newest first); a read failure is
 * listed as such. The SHA in the branch name is the merge group's parent, not the PR HEAD, so runs are matched by PR number. */
function mergeGroupRuns(gh,repo,pr,head,base,group=null){
 try{
  const prefix=`gh-readonly-queue/${base}/pr-${pr}-`;
  // With group (the merge group's head commit) every page of its runs is read; without it, the newest 100 merge group runs.
  const all=group?pages(gh,`repos/${repo}/actions/runs?event=merge_group&head_sha=${group}`,d=>d?.workflow_runs,d=>d?.total_count)
   :gh(['api',`repos/${repo}/actions/runs?event=merge_group&per_page=100`])?.workflow_runs;
  if(!Array.isArray(all))throw Error('no run list');
  return all.filter(r=>String(r?.head_branch??'').startsWith(prefix)).map(r=>({name:r.name,status:r.status,conclusion:r.conclusion,url:r.html_url,branch:r.head_branch}));
 }catch(error){return [{unreadable:error.message}];}
}

/**
 * A read that failed for a reason of the moment (gh could not start or timed out, a connection failed, GitHub answered
 * 5xx or a secondary rate limit) is tried again, after a short wait, at most twice for one call and RETRY_BUDGET times in
 * one run (each call may wait up to its timeout). The last answer is returned as it came, so every reader of its error
 * text (the plan limit, a 404 read as absent) reads the same text. Each try is counted as a gh call.
 */
export const RETRY_BUDGET=4;
const TRANSIENT=/HTTP 5\d\d|\b(?:timed? ?out|timeout)\b|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|connection reset|unexpected EOF|TLS handshake|could not resolve host|i\/o timeout|secondary rate limit/i;
const RETRY_WAIT_MS=[1000,3000];
function retrying(runner,sleep,counter){
 let left=RETRY_BUDGET;
 return args=>{
  let p=runner(args);
  for(let attempt=0;attempt<RETRY_WAIT_MS.length&&left>0&&(p?.error||p?.status!==0&&TRANSIENT.test(String(p?.stderr??'')));attempt++){
   left--;sleep(RETRY_WAIT_MS[attempt]);counter.calls++;p=runner(args);
  }
  return p;
 };
}

/** The failing items by kind, and the hold of a check that failed only on what ASC cannot determine. */
function verdictOf(items,passed){
 if(passed)return {};
 const failing=items.map(entry=>({entry,kind:kindOf(entry)})).filter(f=>f.kind);
 for(const f of failing)f.entry.kind=f.kind;
 const names=kind=>failing.filter(f=>f.kind===kind).map(f=>f.entry.name);
 const unmet=names(UNMET),undetermined=names(UNDETERMINED);
 // The owner's way out of a review item unmet (REVIEW_EXIT, as the hook gives it): not a way for the Agent.
 return {blocking:{unmet,undetermined,...unmet.some(n=>REVIEW_ITEMS.includes(n))?{ownerExit:REVIEW_EXIT}:{}},...(!unmet.length&&undetermined.length?{hold:{items:undetermined,
  reason:`ASC could not determine ${undetermined.join(', ')} (each item's detail says what it read), and found no condition unmet: the PR is held, not failed. Run the same merge-check again (hold.rerun, when the CLI ran it); a person's approval does not make it pass. The person may turn off only the merge hook's check of a passed merge-check (ASC_MERGE_EVIDENCE=0 in the Host settings); the HEAD binding (--match-head-commit) and the --admin confirmation stay`}}:{})};
}

/** #2831: a check that ran this long before its verdict makes its GitHub reads again before its pass is bound (confirmRead). */
export const CONFIRM_AFTER_MS=5*60*1000;
export function mergeCheck(options,{runner=githubComGh,sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms),readOpen=openRecord,localWorktree=runner===githubComGh?process.cwd():null,testEvidence=defaultTestEvidence,confirmAfterMs=CONFIRM_AFTER_MS,matchDistribution=defaultDistributionMatch}={}){
 const {repo,pr,head,base,requireChecks=[],localCheck=null,grantAt=null,scopes=[],afterMerge=false,light=false,distribution=false,reviewStatus=null,baseReviews=[],baseReviewSuffix=null}=options;
 const snapshots=options.reviewSnapshots??new Map();
 let {reviewed=null}=options;
 if(!REPO.test(repo??''))throw Error('Expected <owner/repo>');
 if(!Number.isSafeInteger(pr)||pr<=0)throw Error('Expected a PR number');
 if(!SHA.test(head??''))throw Error('--head must be a full 40-character commit SHA');
 if(!validBranchName(base)||base.startsWith('-'))throw Error('--base must be a branch name');
 if(baseReviewSuffix!==null&&(!Array.isArray(baseReviewSuffix)||!baseReviewSuffix.length||baseReviewSuffix.length>1024||!Array.isArray(baseReviews)||!baseReviews.length||baseReviews.length>=20))throw Error('--review-base-suffix requires a nonempty reviewed base prefix and full status paths');
 if(!Array.isArray(baseReviews)||baseReviews.some(item=>!item||typeof item!=='object')||baseReviews.length>20||baseReviews.length&&(!reviewStatus||afterMerge||light))throw Error('--review-base requires the full --review-status chain');
 if(light&&(reviewed||reviewStatus))throw Error('--light, --reviewed and --review-status are mutually exclusive');
 if(distribution&&(light||reviewed||reviewStatus||afterMerge))throw Error('--distribution, --light, --reviewed, --review-status and --after-merge are mutually exclusive');
 if(reviewed&&reviewStatus)throw Error('--reviewed and --review-status are mutually exclusive: --review-status derives the reviewed HEAD from the evidence');
 if(afterMerge&&(light||reviewed||reviewStatus||requireChecks.length||localCheck!==null||grantAt||scopes.length))throw Error('--after-merge takes only <owner/repo> <PR> --head --base');
 if(localCheck!==null&&(typeof localCheck!=='string'||!localCheck.trim()||requireChecks.length))throw Error('use --local-check <evidence> or --require-check <name>, not both');
 if(reviewStatus&&(!Array.isArray(reviewStatus)||!reviewStatus.length))throw Error('--review-status needs at least one status.json');
 if(!afterMerge&&!light&&!distribution&&!reviewStatus&&!SHA.test(reviewed??''))throw Error('--review-status <status.json>... (or --reviewed <full SHA>, --light, or --distribution for an update that only matches the official release) is required: the evidence of the independent review and its re-checks');
 if(grantAt!==null&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(grantAt)||!Number.isFinite(Date.parse(grantAt))))throw Error('--grant-at must be an ISO 8601 date-time with an offset');
 if(grantAt!==null&&!scopes.length)throw Error('--grant-at needs the recorded scope: --revocation-repo <owner/repo> or --revocation-owner <owner>');
 if(grantAt===null&&scopes.length)throw Error('--revocation-repo/--revocation-owner need --grant-at');
 for(const s of scopes)if(!(s.kind==='repo'?REPO:OWNER).test(s.value))throw Error(`Invalid revocation scope ${s.value}`);
 const counter={calls:0},readGh=readOnlyGh(retrying(runner,sleep,counter),counter),items=[],mergedPrBranches=new Map();
 // #2831: every answer of every GitHub read of this check (a failed read too, by its message), so that a long check can
 // read all of them again before its pass is bound to that later read (confirmRead). (CodeRabbit) A read answered in two
 // ways within the check (an item may have used the earlier one), or answered otherwise again, keeps the first time.
 const ghReads=new Map(),answerOf=args=>{try{const data=readGh(args);return [JSON.stringify({ok:data}),null,data];}catch(error){return [JSON.stringify({error:String(error?.message??error)}),error];}};
 const gh=args=>{const key=JSON.stringify(args),[answer,error,data]=answerOf(args);if(!ghReads.has(key))ghReads.set(key,new Set());ghReads.get(key).add(answer);if(error)throw error;return data;};
 const confirmRead=()=>[...ghReads].every(([key,answers])=>answers.size===1&&answerOf(JSON.parse(key))[0]===[...answers][0]);
 // #2437: before the first read of this check, so a pass bound to it is ordered against a failure by when each read.
 // Date.now, the clock the merge evidence is written and judged by (src/merge-evidence.mjs).
 let readStartedAt=new Date(Date.now()).toISOString();
 let prData,judgedTip=null;
 try{
  prData=readPr(gh,repo,pr);
  if(prData.mergeStateStatus==='UNKNOWN'&&!afterMerge){sleep(3000);prData=readPr(gh,repo,pr);}
  if(!afterMerge&&typeof prData.body!=='string')throw Error('The PR body is missing or invalid');
 }catch(error){
  items.push(item('pullRequest','unreadable',error.message));
  return {schema:'asc-merge-check/v1',mode:afterMerge?'after-merge':'before-merge',repo,pr,head,base,passed:false,items,...(afterMerge?{}:verdictOf(items,false)),ghCalls:counter.calls,observedAt:new Date().toISOString(),authority:'Not a merge permission.'};
 }
 items.push(prData.headRefOid===head?item('head','pass',`PR HEAD is ${head}`):item('head','fail',`PR HEAD is ${prData.headRefOid}, expected ${head}`));
 items.push(prData.baseRefName===base?item('base','pass',`PR base is ${base}`):item('base','fail',`PR base is ${prData.baseRefName}, expected ${base}`));
 if(afterMerge){
  const oid=prData.mergeCommit?.oid??null,merged=prData.merged===true&&prData.state==='MERGED'&&oid;
  items.push(merged?item('merged','pass',`merged at ${prData.mergedAt} as ${oid}`,{mergeCommit:oid}):notMerged(gh,repo,pr,head,base,prData));
  if(oid)items.push(attempt('mergeParent',()=>mergeParent(gh,repo,oid,head)));
  if(oid)items.push(attempt('mergeTree',()=>{const tree=sha=>gh(['api',`repos/${repo}/commits/${sha}`]).commit?.tree?.sha;const a=tree(oid),b=tree(head);
   if(!a||!b)return item('mergeTree','unreadable',`the tree of ${a?head:oid} could not be read`);
   return a&&a===b?item('mergeTree','pass',`the merge commit tree is the PR HEAD tree ${a}`):item('mergeTree','info',`the merge commit tree ${a} differs from the PR HEAD tree ${b}; a result reused from the PR HEAD (for example a release) does not cover it${prData.isMergeQueueEnabled===true?' (a merge queue tests the merge commit itself: see mergeCommitChecks)':''}`);}));
  if(merged&&prData.isMergeQueueEnabled===true)items.push(mergeCommitChecks(gh,repo,oid,base));
  if(oid)items.push(attempt('mergeCommitOnBase',()=>{const c=gh(['api',`repos/${repo}/compare/${oid}...${encodeURIComponent(base)}`]);return ['identical','ahead'].includes(c.status)?item('mergeCommitOnBase','pass',`${base} contains ${oid}`):item('mergeCommitOnBase','fail',`${base} does not contain ${oid} (${c.status})`);}));
  // Information only, so a failure here never turns an after-merge check that passed before #2173 into a failure.
  try{items.push(issuesAfterMerge(gh,repo,pr,prData));}catch(error){items.push(item('issues','info',`unreadable: ${error.message}; do not treat the Issues as closed or absent`,{unreadable:[error.message]}));}
 }else{
  const open=prData.state==='OPEN'&&prData.isDraft===false;
  items.push(open&&prData.isInMergeQueue!==true?item('state','pass','PR is open and ready')
   :open?item('state','fail',`PR is already in the merge queue of ${base} (${prData.mergeQueueEntry?.state??'state unknown'}); it was queued before this check, so do not queue it again: run merge-check ${repo} ${pr} --head ${head} --base ${base} --after-merge until it is merged or removed`)
   :item('state','fail',`PR state is ${prData.state}${prData.isDraft?' (draft)':''}`));
  // #2488: whether the base requires a merge queue decides how the checked HEAD is merged; read on every check.
  const queue=prData.isMergeQueueEnabled;
  if(typeof queue!=='boolean')items.push(item('mergeQueue','unreadable','whether the base requires a merge queue (isMergeQueueEnabled) could not be read'));
  const headRepo=prData.headRepository?.nameWithOwner;
  // #2398: the merge target's current tip decides whether an unmapped branch's record is already merged work.
  // #2546: that tip is the one this run reads (baseRules' baseSha), read before the judgements that use it, not the PR's
  // baseRefOid (the base at the PR's last update, which stays behind on a merge-queue base the PR takes no merge of).
  // merge-check does not fetch: a tip local Git lacks is replaced by baseRefOid (what was judged before #2546, never
  // more records counted as merged), and a failure then names the fetch that lets the current tip decide.
  let rules=null,rulesError=null;
  try{rules=baseRules(gh,repo,base,requireChecks);}catch(error){rulesError=error;}
  const staleTip=SHA.test(prData.baseRefOid??'')?prData.baseRefOid:null,readTip=SHA.test(rules?.baseSha??'')?rules.baseSha:null;
  const tipGit=reviewLocal(reviewStatus)??localWorktree;
  const baseTip=readTip&&(!tipGit||readTip===staleTip||hasCommit(tipGit,readTip))?readTip:staleTip;
  judgedTip=baseTip;
  const tipNote=readTip&&baseTip!==readTip?`; the current tip ${readTip} of ${base} is not in local Git, so records merged into ${base} were judged against the PR's older base ${staleTip??'(none)'}: fetch ${base} (git fetch <remote> ${base}) and run merge-check again`:'';
  const withTipNote=entry=>['fail','unreadable'].includes(entry?.status)&&tipNote?{...entry,detail:`${entry.detail}${tipNote}`}:entry;
  if(typeof headRepo!=='string'||!/^[-\w.]+\/[-\w.]+$/.test(headRepo))items.push(item('headRepository','fail','The PR head repository cannot be identified'));
  const ms=prData.mergeStateStatus;
  const hint=ms==='BEHIND'?{next:[`gh pr update-branch ${pr} --repo ${repo}`,'update only the PR merged next, within the permitted scope; wait for the required checks on the new HEAD, then run merge-check again with the new --head and the same --review-status, --reviewed or --light (clean merges of the base on it are accepted)']}:{};
  // #2488: on a merge-queue base a direct merge is blocked, so BLOCKED cannot tell that from another requirement. The other
  // items are read here on their own, and a requirement they do not read keeps the PR out of the queue (after-merge reports it).
  items.push(PASSING_MERGE_STATES.has(ms)?item('mergeState','pass',`mergeStateStatus ${ms}`)
   :queue===true&&ms==='BLOCKED'?item('mergeState','unreadable','mergeStateStatus BLOCKED on a base that requires a merge queue; decided after the base rules are read')
   :item('mergeState',ms==='UNKNOWN'?'unreadable':'fail',`mergeStateStatus ${ms}`,hint));
  if(!reviewStatus&&localWorktree)items.push(withTipNote(attempt('openFindings',()=>{
   const mergeBase=gh(['api',`repos/${repo}/compare/${encodeURIComponent(base)}...${head}`]).merge_base_commit?.sha??null;
   return checkOpenWithoutReview(localWorktree,headRepo??repo,head,branchName(prData.headRefName),mergeBase,snapshots,baseTip,mergedPrBranchOf(gh,repo,headRepo??repo,mergedPrBranches));
  })));
  let questionCheck=null;
  let settled=[];
  if(light)items.push(attempt('lightPath',()=>checkLight(gh,repo,head,base)));
  else if(distribution)items.push(attempt('distribution',()=>checkDistribution(gh,repo,head,base,localWorktree,matchDistribution)));
  else{
   let evidence=null,questions=[],paths=[],chainEnd=null,quick=false,quickMedium=null,mediumOpen=false,tierRead=null;
   // The tier at the PR HEAD, read once and only where a small-code PR would otherwise stop (no reads for any other PR).
   const smallTier=()=>tierRead??=checkTier(gh,repo,head,base);
   if(reviewStatus){
    try{({evidence,reviewed,questions=[],settled=[],paths=[],lastReview:chainEnd=null,quick=false,quickMedium=null,mediumOpen=false}=checkEvidence(gh,repo,head,base,reviewStatus,readOpen,branchName(prData.headRefName),headRepo??repo,snapshots,baseReviews,baseReviewSuffix,baseTip,mergedPrBranches,(byId,findings)=>questionDecisions(gh,repo,pr,prData,byId,findings),smallTier));}catch(error){evidence=item('reviewEvidence','unreadable',error.message);reviewed=null;}
    // #2843: a first review that left the paths matching the official release out is taken only when they still match.
    if(evidence?.status==='pass'){const problem=distributionEvidenceProblem(reviewStatus,matchDistribution);if(problem){evidence=item('reviewEvidence','fail',problem);reviewed=null;}}
    items.push(withTipNote(evidence));
   }else{
    items.push(attempt('reviewEvidence',()=>legacyEvidence(gh,repo,base)));
    // --reviewed carries no status.json, so the questions cannot be matched: a PR body that records some must not pass
    // this way round the check (a PR without such a line is as before; the body is already read).
    if(markedLines(prData.body,QUESTION_LINE).length)items.push(item('questions','fail',`the PR body records review questions (${QUESTION_LINE} lines), and --reviewed has no review record to match them with: pass every host-session review in order with --review-status <output-dir>/status.json instead (review.md「質問の処置」)`));
   }
   // With evidence, a commit after the last review is a remediation nobody re-checked: name the next step.
   // A closed re-check can be followed by a reached question while a remediation round remains.
   const lastReview=evidence?.chain?.at?.(-1);
   const questionRecheck=Boolean(lastReview&&lastReview.round<MAX_RECHECKS&&questions.length>0);
   const nextQuestion='; if this commit resolves a reached question, run host-session --previous-review <the last review output-dir> --in-scope-question <id> and pass the full review chain again';
   const after=!reviewStatus||!lastReview?'':lastReview.kind==='initial'?'; a commit after the last review needs one re-check with host-session --previous-review <the last review output-dir>, then merge-check with every status.json again'
    :questionRecheck?nextQuestion:`; the last review is ${lastReview.kind===MERGE_RESOLUTION_KIND?'a check of base merge resolutions':lastReview.kind===DELTA_KIND?'a re-check of later commits':'a re-check'} without High or Medium, so the commits after it get a re-check of their diff alone, not a new first review: host-session ... --previous-review <the last review output-dir>, then merge-check with every status.json again (record a Low in the PR instead of fixing it)`;
   // #2306: a base merge resolved by hand is not remediation: its resolutions are checked alone, also after a closed chain.
   const resolve=`; when only merges of ${base} follow the last review, host-session ... --previous-review <the last review output-dir> checks their resolutions alone (also after a re-check without High or Medium, and without using a re-check round); then run merge-check with every status.json again. With any other commit after the last review ${questionRecheck?'the reached-question exception is available'+nextQuestion:'that command re-checks the diff of the commits after it'}`;
   if(reviewed)items.push(attempt('reviewedHead',()=>{const r=checkReviewed(gh,repo,prData.headRefOid,reviewed,base,reviewLocal(reviewStatus)??localWorktree);if(r.status==='pass'&&mediumOpen)return item('reviewedHead','fail',`the first review's Medium finding(s) are open and no commit after the reviewed HEAD ${reviewed} fixes them (${r.detail}): fix them and commit (the small-code tier takes the fix without a re-check)`);if(r.status==='fail'&&quick&&!r.unclean&&/ is not a merge; /.test(r.detail)){let q;try{q=quickReviewed(gh,repo,prData.headRefOid,reviewed,smallTier,quickMedium,base,reviewLocal(reviewStatus)??localWorktree,mediumOpen);}catch(error){q={pass:false,detail:`the small-code tier could not be read (${error.message.slice(0,200)})`};}if(q.pass)return item('reviewedHead','pass',q.detail,{chain:r.chain,smallCode:true});r.detail+=`; ${q.detail}`;}return r.status==='fail'?{...r,detail:r.detail+(r.unclean&&lastReview?resolve:after)+(r.gitNote??'')}:r;}));
   // The evidence could not be read (a read of GitHub that failed): the reviewed HEAD is not known, which is not a fault of the PR.
   else items.push(evidence&&kindOf(evidence)===UNDETERMINED?item('reviewedHead','fail',`no reviewed HEAD: the review evidence could not be read (${evidence.detail}); run the same merge-check again`,{kind:UNDETERMINED}):item('reviewedHead','fail','no reviewed HEAD: the review evidence did not pass'));
   // #2179 C3: only a chain with questions adds this item and its reads; without one nothing changes.
   // #2428: settled carried ids are read too, for a decision the decision owner already recorded for them.
   if(questions.length||settled.length)questionCheck=baseSha=>checkQuestions(gh,repo,pr,base,baseSha,head,prData,questions,paths,chainEnd,settled);
  }
  const unsettled=marker=>markedLines(prData.body,marker).filter(line=>!settled.some(q=>q.id===line.split(/\s+/)[0]));
  if(!questionCheck&&(unsettled(QUESTION_LINE).length||unsettled(QUESTION_SOURCE_LINE).length)&&!items.some(entry=>entry.name==='questions'))items.push(item('questions','fail','The PR body records review questions; submit the review evidence and dispositions before merging'));
  if(rulesError)items.push(item('requiredChecks','unreadable',rulesError.message),item('upToDate','unreadable',rulesError.message));
  // #2488 M1: BLOCKED on a queue base is decided with the base rules read (unreadable rules leave it a failure).
  const blockedAt=queue===true&&ms==='BLOCKED'?items.findIndex(i=>i.name==='mergeState'):-1;
  if(blockedAt>=0)items[blockedAt]=queueBlocked(prData,rules,()=>commitsAttributed(gh,repo,pr));
  // #2540: the questions are judged against the base tip this run read (rules.baseSha), not the PR's baseRefOid: that is
  // the base at the PR's last update and stays behind while the base moves (a merge queue base takes no merge of it). Both
  // reads of checkQuestions are pinned to that SHA, so a base moving during the run cannot mix two bases; an unread tip
  // leaves the item unreadable.
  if(questionCheck)items.push(attempt('questions',()=>questionCheck(rules?.baseSha)));
  if(rules){
   const noted=r=>rules.planLimited?{...r,detail:`${r.detail}; ${PLAN_NOTE}`,planLimited:true}:r;
   // The review chain counts for requiredChecks (a base with no required check and no testCommand) only when it passed.
   const passedItem=name=>items.find(entry=>entry.name===name)?.status==='pass';
   const chain=reviewStatus?{entries:reviewStatus,passed:passedItem('reviewEvidence')&&passedItem('reviewedHead'),undetermined:['reviewEvidence','reviewedHead'].some(name=>{const entry=items.find(e=>e.name===name);return entry&&kindOf(entry)===UNDETERMINED;}),local:reviewLocal(reviewStatus)??localWorktree,testEvidence}:null;
   const lightItem=light?items.find(entry=>entry.name==='lightPath')??null:null;
   const distributed=distribution?{item:items.find(entry=>entry.name==='distribution')??null,local:localWorktree,testEvidence}:null;
   items.push(noted(requiredChecksItem(gh,repo,pr,head,rules,prData,queue,()=>checkRequired(gh,repo,head,base,rules,localCheck,prData,chain,lightItem,distributed))));
   // Under a strict base the merged tree must be the tested PR HEAD tree (scripts/release.mjs reuses that result).
   items.push(attempt('upToDate',()=>{const c=gh(['api',`repos/${repo}/compare/${encodeURIComponent(base)}...${head}`]);const ok=['ahead','identical'].includes(c.status);
    if(ok)return item('upToDate','pass',`${head} contains ${base}`);
    // strict null: the branch protection's strict could not be read (it needs admin rights); GitHub's BEHIND says it is required.
    const required=rules.strict===null?ms==='BEHIND':rules.strict;
    const why=rules.strict===null?`; ${rules.planLimited?'the base can have no ruleset on this GitHub plan and no strict branch protection was read':'the branch protection\'s strict setting could not be read'}, so mergeStateStatus ${ms} decided this: ${required?'GitHub requires branches to be up to date':'GitHub does not report the branch as behind, and whether to take in the base stays the Agent\'s judgement (merge-grant.md)'}`
     :required?'; the base requires branches to be up to date':'; the base does not require it, and whether to take in the base stays the Agent\'s judgement (merge-grant.md)';
    return item('upToDate',required?'fail':'info',`${head} does not contain ${base} (${c.status})${required||queue!==true?why:'; the merge queue tests it merged with the latest base and the pull requests ahead of it'}`);}));
   if(typeof queue==='boolean')items.push(queueItem(repo,pr,head,base,queue,rules.queue,prData));
  }
  const unresolved=prData.threads.filter(t=>t.isResolved!==true);
  items.push(unresolved.length?item('threads','fail',`${unresolved.length} unresolved of ${prData.threads.length} review threads`,{unresolved:unresolved.map(t=>t.id)}):item('threads','pass',`0 unresolved of ${prData.threads.length} review threads`));
  items.push(grantAt===null?item('revocation','not-applicable','--grant-at was not given. A recorded "always" grant needs --grant-at before every merge, even when it was given in this conversation (skills/asc/references/merge-grant.md); an Issue-scoped grant in this conversation is the Agent\'s check'):attempt('revocation',()=>checkRevocation(gh,repo,pr,grantAt,scopes)));
  items.push(attempt('closing',()=>closingInfo(gh,repo,pr,prData)));
 }
 // The final boundary: the parts above leave the Git inventories they keep (deferBoundary) to it, so each is read
 // again once, after every read of the judgement and of GitHub; a change it sees fails the item that kept it.
 try{verifyRetainedSplitSnapshots(snapshots);}catch(error){
  const name=reviewStatus?'reviewEvidence':'openFindings',index=items.findIndex(entry=>entry.name===name),failure=item(name,'fail',error.message);
  if(index>=0)items[index]=failure;else items.push(failure);
 }
 const passed=items.every(i=>['pass','info','not-applicable'].includes(i.status));
 // #2831: a pass is not kept when its read began more than the expiry before it passed (src/merge-evidence.mjs; the
 // expiry of a kept pass counts from when it is written). A check whose judgement took longer than CONFIRM_AFTER_MS
 // makes every GitHub read of the check again and compares the review records it kept once more; when every answer is
 // the same, its read begins at that second read. The expiry is not longer, and a change, a failure or an error leaves
 // the first start (as before #2831).
 if(passed&&!afterMerge&&Date.now()-Date.parse(readStartedAt)>=confirmAfterMs){
  const at=new Date(Date.now()).toISOString();
  try{if(confirmRead()){verifyRetainedSplitSnapshots(snapshots);readStartedAt=at;}}catch{/* the first start stays */}
 }
 const observedAt=new Date(Date.now()).toISOString();
 // #2488: a script that merged through a merge queue tells waiting (pending: read again, bounded) from a failure (stop).
 const pending=!passed&&items.some(i=>i.status==='pending')&&items.every(i=>['pass','info','not-applicable','pending'].includes(i.status));
 return {schema:'asc-merge-check/v1',mode:afterMerge?'after-merge':'before-merge',repo,pr,head,base,...(afterMerge?{}:{baseSha:prData.baseRefOid??null,...(judgedTip?{baseTip:judgedTip}:{}),read:{startedAt:readStartedAt,finishedAt:observedAt,content:readContent(repo,pr,head,prData,items)}}),pending,...(afterMerge?{}:verdictOf(items,passed)),...(mergedPrBranches.size?{mergedPrBranches:[...mergedPrBranches].sort(([a],[b])=>a<b?-1:a>b?1:0).flatMap(([branch,prs])=>prs.map(pr=>({branch,...pr})))}:{}),passed,items,ghCalls:counter.calls,observedAt,
  authority:'Not a merge permission. The Agent still checks the grant and its scope in the conversation, the completion criteria and the findings, then merges with --match-head-commit.'};
}
