/**
 * #2179 (C1, C5): the independent review in one CLI call, so that a parent writes `git add -A && git commit -m … && review-run <worktree> …`
 * in one Bash call. Measured: a parent's tokens grow with its turns times its context, and a review took several turns
 * (risk-check and its JSON, a request file, host-session and `cat result.txt`, then a long --previous-review command).
 *
 * The parts are the existing functions, unchanged: riskCheck (the gate, the uncommitted stop, the authorization rules),
 * then sessionOptions and runHostSession with the arguments the risk-check launch shows (`host-session claude <worktree>
 * --diff-base <base>`, no --model: ASC chooses opus), so the Reviewer is the same new read-only Context with the same
 * model, naming and records. A later call finds the previous review in its state directory and runs the re-check
 * (`--previous-review`), whose limits stay in host-session and review-evidence (previousReviews, remediationScope).
 *
 * The state is under the worktree's Git directory (as probe's asc-probe/): `<git-dir>/asc-review/<NNN>/` holds the request
 * of a first review and host-session's output directory `review/`. Nothing is written into the worktree.
 *
 * stdout is short: it stays in the parent's context. The verdict, one line per finding (from the asc-findings catalogue,
 * or a re-check's unresolved lines), the next step, and the paths; never the text of result.txt.
 *
 * #2179 (x2179h, x2179i): after an edit the parent ends its edit's own Bash call with one chain (commitChain of
 * src/guidance-section.mjs; no `cd` in that call, #2313): `review-run <wt> --pre-commit && git -C <wt> add -A &&
 * git -C <wt> commit -F <file> && review-run <wt>`. --pre-commit runs the test on the working tree and stops the chain
 * (exit 2) on a failure or a test that changed the tree; the commit is the Host's own Bash, so the Host judges it (its
 * permission rules, the start directory's settings, PreToolUse hooks, the default ask; a commit made inside this CLI
 * passed none of them, #2326 M1), from any shell directory (-C, #2326); the last call reuses the test when HEAD holds the
 * tested tree. Measured
 * before (x2179fix, 4 of 4): the parent ran "edit + test" in one turn and "commit + review-run" in the next when the
 * printed command put the commit before the test; and a `sed …; git commit` committed a failing test.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {riskCheck as defaultRiskCheck,docsOnlyLight,changesTests,verdictLine,saveResult,localConfig} from './risk-check.mjs';
import {hasTestCommand} from './probe.mjs';
import {actionRules} from './action-rules.mjs';
import {sessionOptions,claudeConfigDirectory,runHostSession as defaultRunHostSession,failureLines,hostSessionSummary,stoppedAfterStartNote,readInterruptedSplitPlan,probeNotApplicableGuidance} from './host-session.mjs';
import {REVIEW_RUN_NAME,MAX_RECHECKS,FINDINGS_HEADING,FINDINGS_BLOCK,loadReviewStatus,entryProblem,reviewGroupProblem,reviewGroupIdentityProblem,verifyEvidenceChain,linkedReviewGroup,previousReviewChainFiles,carriedProblem,reviewTransitions,transitionOf,REVIEW_KINDS,DELTA_KIND,SPLIT_REVIEW_SCHEMA,SPLIT_INDEX_FILE,CLASS_FIX,QUESTION_ID,carriedQuestionId,carriedQuestionTexts,carriedQuestionDebt,identifiedQuestions,questionCountProblem,questionEvidenceProblem,questionDispositionGuidance,questionCoverageProblem,parseVerdict,readReviewSplitSnapshot,verifyRetainedSplitSnapshots,retainReviewInventory,designEscalationOf,designEscalationGroup,designEscalationLine,DESIGN_ESCALATION_REPORT,retryOnConcurrentChange,mergeRetainedSnapshots} from './review-evidence.mjs';
import {toolDecision as defaultToolDecision,startedCommandDecision} from './edit-context.mjs';
import {originRepository} from './delegation-check.mjs';
import {ascCli,shellArg,commitChain} from './guidance-section.mjs';
import {readLedger,readDetachedLedger,detachedReviewRelevant,detachedBranchesAt,ledgerResolved,currentBranch,legacyResolved,relatedReviewBranches,validDetachedBranches,prepareLegacyReviewClaim,publishLegacyReviewClaim,prepareDetachedReviewQuestionClaim,publishDetachedReviewQuestionClaim,legacyReviewClaim,reviewRetirementChain,reviewScopeContains,questionRecordsInRange,reviewQuestionBranches,DETACHED_LEDGER} from './review-ledger.mjs';
import {gitPathOutput,validBranchName,readGitOnce} from './source-limits.mjs';
import {designWarnings,DESIGN_QUESTION,designWarningScopes,compareDesignWarnings,WARN_MAX} from './design-warnings.mjs';

// An incomplete split attempt may have left findings beyond the explicitly linked previous review.
export function additionalBranchFindings(worktree,previous,branch){
 return retryOnConcurrentChange(()=>additionalBranchFindingsOnce(worktree,previous,branch===undefined?currentBranch(worktree):branch),{failed:Boolean});
}
function additionalBranchFindingsOnce(worktree,previous,branch){
 const linked=new Set(previous.map(item=>item.statusSha256));
 const stateDir=reviewStateDir(worktree);
 if(!stateDir)throw chainStop('ASC_CHAIN_UNREADABLE',`the review record of ${worktree} cannot be found`);
 const snapshots=new Map(),branches=relatedReviewBranches(worktree,[branch],snapshots);
 const ledger=[...readDetachedLedger(worktree,null,null,branches,snapshots),...readLedger(worktree,branches,{snapshots})];
 const byHash=new Map(ledger.flatMap(entry=>entry.statusSha256.map(hash=>[hash,entry])));
 const open=openChain(worktree,{stateDir,required:true,branches,snapshots});
 const candidates=[];
 for(const entry of open?.entries??[]){
  if(entry.statusSha256.every(hash=>linked.has(hash)))continue;
  for(const [index,hash] of entry.statusSha256.entries()){
   if(linked.has(hash))continue;
   const durable=byHash.get(hash),file=entry.files[index],record=readJson(file);
   const isPart=durable?.splitPart??Boolean(record?.diff?.split||PART_DIR.test(path.basename(path.dirname(file))));
   const result=durable?.results?.[0]??entry.results[index];
   const [evidence]=loadReviewStatus([file],{allowIncompleteSplit:true,snapshots});
   // #2428: a completed review is read by the rule it was saved under, as entryProblem reads it (questionEntries saved).
   const invalidQuestions=Boolean(questionCountProblem(result,parseVerdict(result),{saved:evidence?.status?.status==='completed'}))||invalidQuestionEvidence(evidence);
   if(!isPart&&!invalidQuestions)continue;
   const trusted=evidence?.statusSha256===hash&&(!entryProblem(evidence)||invalidQuestionEvidence(evidence))&&validDetachedBranches(evidence.status.detachedBranches);
   if(!invalidQuestions&&trusted&&splitReview({outputDir:path.dirname(path.dirname(file)),state:'empty'},snapshots).state==='ok')continue;
   // Old ledger records did not store predecessor hashes. Only the exact persisted evidence can supply them.
   if(durable?.previous===undefined&&!trusted)throw chainStop('ASC_CHAIN_UNREADABLE','A partially completed review has no trustworthy predecessor evidence');
   const previousHashes=durable?.previous??evidence.status.review.previous?.map(link=>link.statusSha256);
   if(!Array.isArray(previousHashes))throw chainStop('ASC_CHAIN_UNREADABLE','A partially completed review has no recorded predecessor identity');
   if(previousHashes.length!==linked.size||new Set(previousHashes).size!==linked.size||!previousHashes.every(value=>linked.has(value)))continue;
   if(durable)candidates.push(durable);
   else candidates.push({...resolutionSource({status:evidence.status,outputDir:path.dirname(file)},snapshots),dir:path.dirname(file),files:[file],statusSha256:[hash],high:evidence.status.review.verdict.high,medium:evidence.status.review.verdict.medium,results:[evidence.result]});
  }
 }
 const result=joinOpen(candidates);verifyRetainedSplitSnapshots(snapshots);return result;
}

// A retry of an unusable question result at the identical HEAD may carry exactly the findings from that failed attempt.
// No approval to restart a different unresolved chain is inferred from a retry.
function invalidQuestionEvidence(entry){
 const mismatch=entry?.status?.review&&questionEvidenceProblem(entry.result,entry.status);
 if(!mismatch||entryProblem(entry,{allowQuestionFailure:true})!==`${entry.file}: ${mismatch}`||entry.status.review.worktree?.tracked!==0||entry.status.review.worktree?.untracked!==0||!validDetachedBranches(entry.status.detachedBranches))return false;
 const {inScopeQuestions:asked,previous,kind}=entry.status.review;
 if(kind==='initial')return !asked?.length&&!previous?.length;
 // Resolve every actual preceding part before walking its full chain. An unreadable, altered or duplicated link
 // is broken evidence, even when the result also lacks an explicit answer.
 try{
  const prior=linkedReviewGroup(previous),files=previousReviewChainFiles(prior.map(item=>item.file),{relatedBranches:relatedReviewBranches});
  const evidence=verifyEvidenceChain(loadReviewStatus(files),{allowOpenLast:true,relatedBranches:relatedReviewBranches});
  if(!evidence.ok||evidence.last.items.length!==prior.length||entry.status.diff?.mergeBase!==evidence.last.targetHead)return false;
  const last=evidence.last,transition=reviewTransitions({kind:last.kind,round:last.round,open:evidence.counts.high+evidence.counts.medium}),next=transitionOf(transition,kind);
  const reopened=kind==='remediation'&&next.refused==='closed'&&last.round<MAX_RECHECKS&&asked?.length>0;
  if((!reopened&&(next.refused||next.kind!==kind))||entry.status.review.round!==(reopened?last.round+1:next.round))return false;
  // #2428 (CodeRabbit on #2431): a settled carried id may still be named by --in-scope-question; match it with its source too.
  return (asked??[]).every(question=>identifiedQuestions(evidence).some(q=>q.id===question.id&&q.source===question.statusSha256));
 }catch{return false;}
}
function failedAttemptEntries(run){
 const paths=run.parts&&!fs.existsSync(path.join(run.outputDir,SPLIT_INDEX_FILE))?run.parts:[run.outputDir];
 return loadReviewStatus(paths,{allowIncompleteSplit:true}).filter(entry=>entry.status);
}
function invalidQuestionRetryHashes(runs,head,branch,restart){
 if(!head)return [];
 const hashes=[];let restarted=false,identity=null,mismatch=false;
 const attempt=({status})=>{
  const review=status.review,links=review?.previous;
  if(!review||review.schema!=='asc-review-evidence/v1'||!REVIEW_KINDS.includes(review.kind)||!Number.isSafeInteger(review.round)||review.round<0||!Array.isArray(links)||links.some(link=>typeof link?.statusSha256!=='string'||!/^[a-f0-9]{64}$/.test(link.statusSha256)||typeof link.targetHead!=='string'||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(link.targetHead)))return null;
  return JSON.stringify([review.kind,review.round,review.base,links.map(link=>[link.statusSha256,link.targetHead]).sort()]);
 };
 for(const run of [...runs].reverse()){
  if(run.state!=='failed'&&run.state!=='empty')break;
  const marked=fs.existsSync(path.join(run.dir,RESTART_MARK));
  if(marked&&fs.readFileSync(path.join(run.dir,RESTART_MARK),'utf8').trim()!==head)break;
  // An interruption before any evidence was written cannot replace an earlier failed attempt.
  if(run.state==='empty')continue;
  const entries=failedAttemptEntries(run);
  if(entries.some(entry=>entry.status.targetHead!==head||entry.status.branch!==branch||!attempt(entry)||entryProblem(entry)&&!invalidQuestionEvidence(entry)&&!plainFailure(entry)))break;
  if(!entries.length)continue;
  identity??=attempt(entries[0]);
  if(entries.some(entry=>attempt(entry)!==identity))break;
  const completed=entries.filter(entry=>entry.status.status==='completed'&&entry.status.review?.verdict||invalidQuestionEvidence(entry));
  mismatch||=completed.some(invalidQuestionEvidence);
  hashes.push(...completed.map(entry=>entry.statusSha256));
  if(marked)restarted=true;
 }
 return !mismatch||restart&&!restarted?[]:hashes;
}

export const REVIEW_RUN_DEFAULT_BASE='origin/main';
export const REVIEW_RUN_USAGE='Usage: review-run <worktree> [--pre-commit（commitの前のtestだけ。続けて git -C <worktree> add -A && git -C <worktree> commit -F <worktreeの外のfile> && review-run <worktree>）] [--base <ref>（既定 worktree-createのbase、無ければorigin/main）] [--request-file <元要求の原文のfile。省けばClaude Codeの会話の記録から取り込む>] [--issue <N>] [--uncertain <点・処置・根拠>]... [--test-command <cmd> | --no-test <理由>] [--name <名前>] [--timeout-ms <ms>] [--in-scope-question <id>]... [--authorization-read] [--restart] [--host claude]';
const STATE_DIR='asc-review';
// What a failing test at HEAD asks for: the fix, then the chain (the test before the Host's commit).
const COMMIT_CHAIN_SHAPE="review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F '<commit messageのfile（worktreeの外）>' && review-run <worktree>";
const FIX_AND_CHAIN=`直し、編集と同じBashの末尾で ${COMMIT_CHAIN_SHAPE} を実行する（testが通ってからcommitする）`;
const LINE_MAX=320;
const TEST_TIMEOUT_MS=30*60*1000;

export function reviewRunArgs(args){
 const o={uncertain:[],authorizationRead:false,restart:false,preCommit:false};
 if(!args.length||typeof args[0]!=='string'||!args[0].trim()||args[0].startsWith('-'))throw Error(`review-run needs the worktree first. ${REVIEW_RUN_USAGE}`);
 o.worktree=args[0];
 const once={'--base':'base','--request-file':'requestFile','--issue':'issue','--name':'name','--timeout-ms':'timeout','--test-command':'testCommand','--no-test':'noTest','--host':'host'};
 for(let i=1;i<args.length;i++){
  const a=args[i];
  // #2179 (x2179i): the commit is the Host's own `git commit` (commitChain), never this CLI's.
  if(a==='--commit')throw Error(`review-run has no --commit: the commit is the Host's own \`git -C <worktree> commit\` in the Bash call (its permission rules and hooks judge it; no cd in that call): ${COMMIT_CHAIN_SHAPE}. ${REVIEW_RUN_USAGE}`);
  if(a==='--authorization-read'||a==='--restart'||a==='--pre-commit'){const k={'--restart':'restart','--pre-commit':'preCommit'}[a]??'authorizationRead';if(o[k])throw Error(`review-run option ${a} is a duplicate. ${REVIEW_RUN_USAGE}`);o[k]=true;continue;}
  const v=args[i+1];
  if(!(a in once)&&a!=='--uncertain'&&a!=='--in-scope-question')throw Error(`Invalid review-run option ${JSON.stringify(a)}. ${REVIEW_RUN_USAGE}`);
  if(v===undefined||v.startsWith('--')||!v.trim())throw Error(`review-run option ${a} needs a value. ${REVIEW_RUN_USAGE}`);
  i++;
  if(a==='--uncertain'){o.uncertain.push(v);continue;}
  if(a==='--in-scope-question'){
   if(!QUESTION_ID.test(v)||o.inScopeQuestions?.includes(v))throw Error(`Invalid or repeated --in-scope-question ${JSON.stringify(v)}`);
   (o.inScopeQuestions??=[]).push(v);
   continue;
  }
  const k=once[a];if(o[k]!==undefined)throw Error(`review-run option ${a} is a duplicate. ${REVIEW_RUN_USAGE}`);
  o[k]=v;
 }
 if(o.issue!==undefined&&!/^[1-9]\d{0,9}$/.test(o.issue))throw Error(`review-run --issue takes an Issue number. ${REVIEW_RUN_USAGE}`);
 if(o.base!==undefined&&o.base.startsWith('-'))throw Error('Invalid review-run --base');
 if(o.name!==undefined&&(/[\r\n\x00]/.test(o.name)||o.name.length>150))throw Error('review-run --name must be one line, at most 150 characters');
 if(o.timeout!==undefined&&!/^\d+$/.test(o.timeout))throw Error('Invalid review-run --timeout-ms');
 if(o.host!==undefined&&o.host!=='claude')throw Error(`review-run --host takes claude (this command starts Claude Code as the Reviewer; for another Host use risk-check and host-session). ${REVIEW_RUN_USAGE}`);
 if(o.testCommand!==undefined&&o.noTest!==undefined)throw Error(`review-run takes --test-command or --no-test, not both. ${REVIEW_RUN_USAGE}`);
 if(o.restart&&o.inScopeQuestions?.length)throw Error('--in-scope-question continues an existing review and cannot be used with --restart');
 return o;
}

// #2179 (astra A-H3): Git is asked about the worktree named by the argument only: inherited GIT_DIR, GIT_WORK_TREE and the
// like (as host-session's own git leaves them out) would answer for another repository.
const gitEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
const gitRun=(cwd,args,options={})=>readGitOnce(cwd,args,{reviewRun:true,...options},()=>spawnSync('git',['-C',cwd,...args],{encoding:'utf8',timeout:30000,env:gitEnv(),...options}));
const git=(cwd,args)=>{const r=gitRun(cwd,args);return r.status===0?r.stdout.trim():null;};
const gitPath=(cwd,args)=>{const r=gitRun(cwd,args);return r.status===0?gitPathOutput(r.stdout):null;};
// #2348 (review M1): the design checks read the whole -U0 diff of the change; past spawnSync's default 1 MB it would be null.
const DESIGN_DIFF_BUFFER=256*1024*1024;
const designGit=(cwd,args)=>{const r=gitRun(cwd,args,{maxBuffer:DESIGN_DIFF_BUFFER});return r.status===0?r.stdout.trim():null;};
/** `<git-dir>/asc-review` of the worktree (outside its tracked and untracked files), or null outside Git. */
export function reviewStateDir(worktree){
 const result=gitRun(worktree,['rev-parse','--absolute-git-dir']);
 const dir=gitPathOutput(result.stdout??'');
 return result.status===0&&dir?path.join(dir,STATE_DIR):null;
}

const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
/**
 * #2179 (astra A-H2, A-M3, A-M9, B-M1): the runs of the state directory in order, each judged from its files by the rules
 * merge-check uses (entryProblem and reviewGroupProblem of review-evidence: the hashes and the verdict line recomputed),
 * never by status.json alone. The review of a run is `<NNN>/review`: one host-session output, or a review host-session
 * split because its diff is over the limit of one request (split.json and its parts `part-NN`, which --previous-review
 * and merge-check take as one review through that directory). `state`:
 * - 'empty': no review there (a directory left by a stop before the launch);
 * - 'failed': a launch that did not complete (a split review: a part that did not), or a completed review whose result
 *   has no verdict line (said by the files);
 * - 'ok': evidence a re-check can continue (a split review: every part usable and together the whole split);
 * - 'broken': a record that is there and cannot be trusted (unreadable, a hash or a verdict that differs from result.txt,
 *   a split whose parts do not make one review).
 * A split review's `status` is its first part's record with the review's own directory, the summed verdict and the
 * split (its index and parts), and `parts` its parts' output directories.
 * A directory that cannot be listed (other than a missing one) is an error, not "no review yet".
 */
const RUN_NAME=REVIEW_RUN_NAME;
export function reviewRuns(stateDir,snapshots=new Map(),{relevant=null,context=''}={}){
 const namesOf=()=>{
  try{return fs.readdirSync(stateDir).filter(n=>RUN_NAME.test(n)).sort((a,b)=>Number(a)-Number(b));}
  catch(error){if(error?.code==='ENOENT')return [];throw Error(`review-run: レビューの状態のdirectory ${stateDir} を読めない（${error?.code??error?.message}）。「レビューなし」とは扱わない。読めるようにしてから同じ命令を実行する`,{cause:error});}
 };
 if(!relevant){
  const names=namesOf();retainReviewInventory(snapshots,`review runs:${stateDir}`,()=>JSON.stringify(namesOf()),JSON.stringify(names));
  return names.map(n=>judgeRun(path.join(stateDir,n),snapshots));
 }
 // #2389: another worktree's record is read only for what this judgement owes (relevant: the runs of the selected
 // branches, and every run whose owner cannot be told: broken, without a branch, detached). Each run is judged in its own
 // captures and only the relevant ones join the judgement, so a review of another branch writing its record meanwhile
 // (a new run directory, its status.json rewritten) does not stop it. A run with no record yet (empty) owes nothing.
 // The inventory kept is the relevant runs' identity: a run that becomes relevant before the judgement is returned
 // (verifyRetainedSplitSnapshots at the outer boundary judges them again) still changes it. Its key is not the one of the
 // whole inventory, and names what decides relevance (context): one judgement may read the same record both ways
 // (merge-check reads every worktree of the PR branch whole, and each reads the others for what they owe).
 const judged=()=>namesOf().flatMap(name=>{const own=new Map(),run=judgeRun(path.join(stateDir,name),own);return run.state==='empty'||!relevant(run,own)?[]:[{name,run,own}];});
 const identity=list=>JSON.stringify(list.map(({name,run})=>[name,run.state,run.statusHashes??null,(run.completedParts??[]).map(entry=>entry.statusSha256),run.problem??null]));
 const kept=judged();
 for(const {own} of kept)mergeRetainedSnapshots(snapshots,own);
 retainReviewInventory(snapshots,`review runs (relevant to ${context}):${stateDir}`,()=>identity(judged()),identity(kept),{deferred:true});
 return kept.map(({run})=>run);
}
/** One run directory judged as reviewRuns judges it (also the run this call just completed). */
export function judgeRun(dir,snapshots=new Map()){
 const outputDir=path.join(dir,'review'),run={dir,outputDir,status:null,state:'empty',problem:null};
 // (CodeRabbit 5th on cddaf73c3) Only a missing file is "no review here": one that cannot be read (EACCES) may hold the
 // High or Medium the chain owes, so it is a broken record (its stop names the restore), not an empty run.
 const there=presence(path.join(outputDir,'status.json'));
 if(there instanceof Error)return {...run,state:'broken',problem:`${outputDir}: cannot be read (${there.code??there.message})`};
 if(!there)return splitReview(run,snapshots);
 const [entry]=loadReviewStatus([outputDir],{snapshots});
 run.status=entry.status??null;
 if(run.status?.status==='completed'){const identity=reviewGroupIdentityProblem([entry]);if(identity)return {...run,state:'broken',identityBroken:true,problem:identity};}
 if(!validDetachedBranches(run.status?.detachedBranches))return {...run,state:'broken',identityBroken:true,problem:`${entry.file}: malformed detached branch associations`};
 const problem=entryProblem(entry);
 if(!problem)return {...run,state:'ok',statusHashes:[entry.statusSha256]};
 return {...run,state:plainFailure(entry)?'failed':'broken',problem,...(invalidQuestionEvidence(entry)?{completedParts:[entry]}:{})};
}
// A launch that failed, and a result without a verdict line, are what the files themselves say: not a broken record.
const presence=file=>{try{fs.statSync(file);return true;}catch(error){return error?.code==='ENOENT'||error?.code==='ENOTDIR'?false:error;}};
const plainFailure=entry=>{
 const s=entry.status;
 if(s?.status==='failed'&&s.failure?.cause==='review-question-evidence')return invalidQuestionEvidence(entry);
 return s?.schema==='asc-host-session/v1'&&(['failed','running','prepared'].includes(s.status)||(s.status==='completed'&&s.review&&typeof entry.result==='string'&&sha256Of(entry.result)===s.review.resultSha256&&((s.review.verdict==null&&parseVerdict(entry.result)===null)||invalidQuestionEvidence(entry))));
};
/** A review host-session split (`<NNN>/review/split.json` and its parts), judged as merge-check judges its parts. No index: the run. */
function splitReview(run,snapshots=new Map()){
 try{
  const result=splitReviewFromSnapshot(run,snapshots);
  verifyRetainedSplitSnapshots(snapshots,{includeDeferred:false});
  return result;
 }catch(error){return {...run,state:'broken',problem:error.message};}
}
function splitReviewFromSnapshot(run,snapshots){
 const indexFile=path.join(run.outputDir,SPLIT_INDEX_FILE),there=presence(run.outputDir);
 if(there instanceof Error)throw there;
 if(!there)return run;
 const snapshot=readReviewSplitSnapshot(run.outputDir,snapshots);
 if(!snapshot.index){
  let names;try{names=fs.readdirSync(run.outputDir);}catch(error){if(error.code==='ENOENT')return run;throw error;}
  const parts=names.filter(name=>PART_DIR.test(name)).sort().map(name=>path.join(run.outputDir,name));
  const retained=parts.filter(dir=>presence(path.join(dir,'result.txt'))||presence(path.join(dir,'status.json')));
  if(snapshot.plan)return interruptedSplit(run,parts,indexFile,snapshot,snapshots);
  if(retained.length)return interruptedSplit(run,retained,indexFile,snapshot,snapshots);
  if(presence(path.join(run.outputDir,'result.txt')))return {...run,state:'broken',problem:`${run.outputDir}: result.txt exists but status.json or split.json is missing`};
  return run;
 }
 const index=snapshot.index.index,entries=loadReviewStatus([run.outputDir],{allowIncompleteSplit:true,snapshots});
 if(entries.length===1&&entries[0].error)return {...run,state:'broken',problem:entries[0].error};
 const parts=entries.map(entry=>path.basename(entry.file)==='status.json'?path.dirname(entry.file):entry.file);
 // Compare the index with the persisted directory inventory even on an unsuccessful split.
 const listed=new Set(index?.parts?.map(part=>part.dir)??[]);
 if(!['completed','failed'].includes(index?.status)||listed.size!==entries.length||index.split?.count!==entries.length)return {...run,parts,state:'broken',problem:`${indexFile}: inconsistent split inventory`};
 const omitted=fs.readdirSync(run.outputDir).filter(name=>PART_DIR.test(name)&&!listed.has(name));
 if(omitted.length)return {...run,parts,state:'broken',problem:`${indexFile}: retained parts missing from index: ${omitted.join(', ')}`};
 // (independent review of #2313, A-M2) A part that is there and cannot be trusted (a hash or a verdict that differs from
 // its result.txt) may be the one that left a High or Medium open: the run is broken, not a failed launch.
 // A split review that did not complete may have parts that never wrote a status.json (a part stopped before its output,
 // or not started): those are not records, as a launch stopped before its output is not one.
 const done=index?.status==='completed',unwritten=entry=>!done&&!entry.status&&presence(path.basename(entry.file)==='status.json'?entry.file:path.join(entry.file,'status.json'))===false&&presence(path.join(path.basename(entry.file)==='status.json'?path.dirname(entry.file):entry.file,'result.txt'))===false;
 for(const [offset,entry] of entries.entries()){
  const part=index.parts[offset];
  if(!validDetachedBranches(entry.status?.detachedBranches))return {...run,parts,state:'broken',identityBroken:true,problem:`${entry.file}: malformed detached branch associations`};
  if(!['completed','failed'].includes(part?.status)||entry.status&&entry.status.status!==part.status||part.status==='completed'&&(!entry.status||JSON.stringify(part.verdict??null)!==JSON.stringify(entry.status.review?.verdict??null)))
   return {...run,parts,state:'broken',problem:`${indexFile}: ${part?.dir??offset} status and verdict disagree with the index`};
 }
 const present=entries.filter(entry=>entry.status);
 if(present.some(({status,file})=>{const split=status.diff?.split;return !split||status.targetHead!==index.targetHead||status.targetDirectory!==index.targetDirectory||status.diff.mergeBase!==index.split.mergeBase||split.id!==index.split.id||split.count!==index.split.count||split.scopePaths!==index.split.scope?.paths||split.scopeSha256!==index.split.scope?.sha256||path.basename(path.dirname(file))!==`part-${String(split.index).padStart(2,'0')}`;}))return {...run,parts,state:'broken',identityBroken:true,problem:`${indexFile}: retained parts disagree with the split index`};
 // The raw loader has already checked a present plan against the index and all retained statuses.
 const needsPlan=Boolean(snapshot.plan)||index.split?.planSchema!==undefined||present.some(entry=>entry.status.diff?.split?.planSchema!==undefined);
 const plan=needsPlan&&!done?readInterruptedSplitPlan(run.outputDir,present,parts.filter((dir,i)=>!entries[i].status&&presence(dir)),snapshots):null;
 if(needsPlan&&!done&&!plan)return {...run,parts,state:'broken',problem:`${indexFile}: persisted split plan disagrees with retained parts`};
 const identityProblem=present.length?reviewGroupIdentityProblem(present):null;
 if(identityProblem)return {...run,parts,state:'broken',identityBroken:true,problem:identityProblem};
 const untrusted=entries.map(entry=>[entry,entryProblem(entry)]).filter(([entry,problem])=>problem&&!plainFailure(entry)&&!unwritten(entry));
 if(untrusted.length)return {...run,parts,state:'broken',problem:untrusted.map(([entry,problem])=>`${path.dirname(entry.file)}: ${problem}`).join('; ')};
 // A failed split is not a complete review. Individually verified completed parts still retain any open findings.
 const failed=entries.find(entry=>entryProblem(entry));
 if(index?.status!=='completed'||failed)return {...run,parts,completedParts:entries.filter(entry=>!entryProblem(entry)||invalidQuestionEvidence(entry)),retryIdentity:splitRetryIdentity(present,plan),state:'failed',problem:failed?`${path.dirname(failed.file)}: ${entryProblem(failed)}`:`${indexFile}: the split review did not complete (status ${index?.status})`};
 const full=loadReviewStatus([run.outputDir],{snapshots});
 if(full.some(entry=>entry.error))return {...run,parts,state:'broken',problem:full.map(entry=>entry.error).filter(Boolean).join('; ')};
 const problem=reviewGroupProblem(entries,{planSnapshot:snapshot.plan});
 if(problem)return {...run,parts,state:'broken',problem};
 const sum=k=>entries.reduce((total,entry)=>total+(entry.status.review.verdict[k]??0),0),verdict={high:sum('high'),medium:sum('medium'),low:sum('low'),...(entries.some(entry=>Number.isInteger(entry.status.review.verdict.question))?{question:sum('question')}:{})};
 if(JSON.stringify(verdict)!==JSON.stringify(index.review?.verdict))return {...run,parts,state:'broken',problem:`${indexFile}: its verdict does not match the parts' verdicts`};
 return {...run,parts,state:'ok',statusHashes:entries.map(entry=>entry.statusSha256),indexHash:sha256Of(snapshot.index.bytes),status:splitStatus(entries[0].status,index,run.outputDir,verdict)};
}
/** The index is published last. Preserve only individually authentic parts of a single interrupted plan. */
function interruptedSplit(run,parts,indexFile,snapshot,snapshots){
 const inventory=loadReviewStatus(parts,{allowIncompleteSplit:true,snapshots}),broken=problem=>({...run,parts,state:'broken',problem:`${indexFile}: ${problem}`});
 if(inventory.length!==parts.length)return broken('missing split evidence with retained part results');
 const entries=inventory.filter(entry=>entry.status),blankParts=parts.filter((_,i)=>!inventory[i].status);
 // A blank result published before a status is recoverable only when it belongs to a persisted, exact split plan.
 // A retained running part with an exact plan may be retried, but its unverified result never contributes to completed parts.
 const needsPlan=blankParts.length||Boolean(snapshot.plan)||entries.some(entry=>entry.status.diff?.split?.planSchema!==undefined);
 const plan=needsPlan?readInterruptedSplitPlan(run.outputDir,entries,blankParts,snapshots):null;
 if(needsPlan&&!plan)return broken('missing split evidence with retained part results');
 if(entries.some(entry=>entryProblem(entry)&&(!plainFailure(entry)||!plan&&['running','prepared'].includes(entry.status.status)&&Boolean(entry.result?.length))))return broken('untrustworthy retained part result');
 if(!entries.length)return {...run,parts,completedParts:[],retryIdentity:splitRetryIdentity([],plan),state:'failed',problem:`${indexFile}: interrupted split review before evidence`};
 const identity=reviewGroupIdentityProblem(entries);if(identity)return broken(identity);
 const split=entries[0].status.diff?.split;
 if(!split||typeof split.id!=='string'||!/^[0-9a-f]{64}$/.test(split.id)||!Number.isSafeInteger(split.count)||split.count<2||!Number.isSafeInteger(split.scopePaths)||split.scopePaths<1||!/^([0-9a-f]{64})$/.test(split.scopeSha256??''))return broken('invalid retained split plan');
 if(entries.some(({status,file})=>{const p=status.diff?.split;return !p||p.id!==split.id||p.count!==split.count||p.scopePaths!==split.scopePaths||p.scopeSha256!==split.scopeSha256||p.maxBytes!==split.maxBytes||!Number.isSafeInteger(p.index)||p.index<1||p.index>p.count||path.basename(path.dirname(file))!==`part-${String(p.index).padStart(2,'0')}`;}))return broken('retained parts do not belong to one split plan');
 const completedParts=entries.filter(entry=>!entryProblem(entry)||invalidQuestionEvidence(entry));
 if(!completedParts.length&&!plan)return broken('interrupted split has no trustworthy completed part');
 return {...run,parts,completedParts,retryIdentity:splitRetryIdentity(entries,plan),state:'failed',problem:`${indexFile}: interrupted split review`};
}
// The retry remains bound to the attempted initial review even if it produced no finding.
function splitRetryIdentity(entries,plan){
 const status=entries[0]?.status;
 if(status&&entries.some(({status})=>status.review?.kind!=='initial'||status.review.round!==0||status.review.previous?.length!==0))return null;
 return status?{head:status.targetHead,base:status.diff?.mergeBase,branch:status.branch,clean:entries.every(({status})=>status.review?.worktree?.tracked===0&&status.review?.worktree?.untracked===0)}:plan?{head:plan.targetHead,base:plan.mergeBase,branch:plan.branch,clean:true}:null;
}
/** The record of a split review that review-run reads: the first part's (request, base, links, name) for the whole. */
function splitStatus(first,index,outputDir,verdict){
 return {...first,schema:index.schema,status:index.status,outputDir,parts:index.parts,split:index.split,name:String(first.name??'').replace(/\s*組\d+\/\d+$/u,''),diff:first.diff,
  review:{...first.review,verdict,remediationNoteSha256:index.review?.remediationNoteSha256??null},authorizationRemediation:index.authorizationRemediation??null};
}
const sha256Of=text=>createHash('sha256').update(text).digest('hex');
const usable=run=>run.state==='ok';
const openOf=run=>{const v=run?.status?.review?.verdict;return v?v.high+v.medium:0;};
// The result files of a split are authoritative individually, never its concatenated rendering.
function runDesignEscalation(run){
 if(!run||run.status?.review?.kind!=='remediation'||!openOf(run))return null;
 try{
  const items=loadReviewStatus([run.outputDir]);
  if(items.some(entry=>entryProblem(entry)))return null;
  return designEscalationGroup(items);
 }catch{return null;}
}
// (astra・Fable on 970122229, M1) The way on that a stop names is one the next call takes: what follows a review is read
// from the same table as the launch and merge-check (reviewTransitions), so a stop never names a refused re-check or --restart.
const atLimit=run=>Boolean(run?.status?.review)&&reviewTransitions({kind:run.status.review.kind,round:run.status.review.round??0,open:openOf(run)}).recheck.refused==='limit'&&openOf(run)>0;
// #2442: the way to a new first review the decision owner allowed names its output directory: the next run of this
// worktree's record (approvedRestart), the only place review-run reads a chain from.
const limitReport=restart=>`${MAX_RECHECKS}回の再確認を終えてもHigh・Mediumが残っている。残った指摘を判断者へ報告する（再確認はもう起動できず、未解決の指摘がある間は--restartも受け付けない）。判断者が認めた場合だけ、host-sessionで変更の全体を新しい初回からレビューする（review.md。未解決の指摘はその依頼に引き継がれ、merge-checkが確かめる）。${restart}`;
const restartAdvice=(run,restart)=>!run||openOf(run)===0?'新しい初回のレビューからやり直すなら--restartを付ける（それまでの記録はmerge-checkに使わない）。'
 :atLimit(run)?limitReport(restart):'未解決のHigh・Mediumがある間は--restartを受け付けない。先に指摘を直して再確認する。';
const RESTART_PROMPT='<元要求と対象を書いた依頼file（worktreeの外。後の再確認も読むので消さない）>';
/**
 * #2442: the host-session command of a new first review the decision owner allowed, written to the next run of this
 * worktree's review-run record (<git-dir>/asc-review/<NNN>/review). review-run reads a chain only from that record, so
 * the re-checks, the re-check of later commits and the check of base merge resolutions after that review go on with
 * review-run (and its chain keeps the request and the test of the chain it carried: chainBinding). A record written
 * elsewhere is not searched for: one of another work, or one made to look like a review, would become the chain.
 */
const RESTART_SUFFIX=' 新しい初回 独立レビュー';
// (CodeRabbit on e9b5a58e5) The request file is the one the review in force was asked with, when it is there: it holds the
// original request and what the user said after it, as that review read them (the next re-check reads on from there).
export function approvedRestart({cli,worktree,stateDir,history,base,stem,prompt=null}){
 const out=path.join(stateDir,runName(history),'review');
 // host-session takes a name of at most 200 characters: a long stem is cut before the suffix (CodeRabbit on 686238ae5).
 const cut=[...stem];while(cut.length&&cut.join('').length+RESTART_SUFFIX.length>200)cut.pop();
 return `出力先はreview-runの記録の次の番号にする（review-runはこの記録の中だけを前回として読むので、その後の再確認・後のcommitの差分の再確認・baseの取込みの解消の確認をreview-runで続けられる。他の場所に置くとreview-runは見つけない）。${prompt?'依頼fileは、review-runが今の鎖の依頼から書いたもの（元要求とその後の利用者の発話。前のHEADの対象・検証は除いた）を使う':'依頼fileには元要求の原文と対象を書く'}: node ${shellArg(cli)} host-session claude ${shellArg(worktree)} --name ${shellArg(`${cut.join('')}${RESTART_SUFFIX}`)} --prompt-file ${shellArg(prompt??RESTART_PROMPT)} --diff-base ${shellArg(base)} --output-dir ${shellArg(out)} && cat ${shellArg(path.join(out,'result.txt'))}`;
}
/**
 * #2442: the binding (the request and the test a chain is bound to) of the chain starting at runs[start]: {dir, runs}.
 * `dir` holds the binding: its own first run; for a first review host-session wrote into the record (no binding or
 * request of review-run there) that carried what an earlier chain of the record left open, that chain's (the same work
 * goes on with its request and its test). The review carried is the newest usable run of the record whose every status
 * hash is in review.carried (a review may carry more than this record holds: another worktree of the branch, an output
 * directory elsewhere; r0-Q1), and its chain is followed back by the status hashes of its review.previous links to its
 * first review, never by a path or by the order of the record, which interleaves other branches (CodeRabbit on
 * 23d58a2f2). `runs` are the runs of the inherited chains, oldest first: a test command a re-check of them adopted goes
 * on too. A chain left without a binding is verified by what the call is given (the re-check stops without
 * --test-command or --no-test).
 */
export function chainBinding(runs,start){
 const first=start<0?null:runs[start];if(!first)return null;
 const own={dir:first.dir,runs:[]};
 if(fs.existsSync(path.join(first.dir,BINDING_FILE))||fs.existsSync(path.join(first.dir,'request.md')))return own;
 const carried=first.status?.review?.carried?.statusSha256;
 if(!Array.isArray(carried)||!carried.length)return own;
 const within=(run,hashes)=>usable(run)&&run.statusHashes?.length>0&&run.statusHashes.every(hash=>hashes.includes(hash));
 const chain=[];
 for(let at=runs.slice(0,start).findLastIndex(run=>within(run,carried));at>=0;){
  const run=runs[at];chain.unshift(run);
  if(run.status.review.kind==='initial'){const up=chainBinding(runs,at);return {dir:up.dir,runs:[...up.runs,...chain]};}
  const previous=(run.status.review.previous??[]).map(link=>link?.statusSha256).filter(hash=>typeof hash==='string');
  at=previous.length?runs.slice(0,at).findLastIndex(candidate=>within(candidate,previous)):-1;
 }
 return own;
}
/**
 * #2442 (independent review 008 Q1): the request of a new first review the decision owner allowed, from the request of
 * the review in force: the original request and the user's prompts the chain took in (the sections review-run added
 * to its re-checks), without what belonged to an older HEAD (its target, its risk-check reasons, the verifications and
 * notes of each round). Taken again from such a request, it is the same (a restart of a restart).
 */
export function restartRequestText(text){
 const cuts=[text.indexOf('\n## 対象\nworktree: '),text.search(/\n\n## 再確認\d+の前の親の記載/)].filter(i=>i>=0);
 const at=cuts.length?Math.min(...cuts):text.length,original=text.slice(0,at).trimEnd();
 const heads='### 初回のレビューの後の利用者の発話|### 別の作業場所を作った後';
 const end=`(?=\\n### 是正の後の検証|\\n### 指摘への反論|\\n### 設計の警告|\\n\\n## 再確認\\d+の前の親の記載|\\n(?:${heads})|$)`;
 const sections=[...text.slice(at).matchAll(new RegExp(`\\n((?:${heads})[^\\n]*)\\n([\\s\\S]*?)${end}`,'g'))].map(m=>`${m[1]}\n${m[2].trimEnd()}\n`);
 return `${original}\n${sections.length?`\n${sections.join('\n')}`:''}`;
}
/** The state of the chain: {last} (the run a re-check continues), {last:null} (none: a first review), or {last:null, broken}
 * (the newest record cannot be trusted: nothing is concluded from it). A --restart run that did not complete ends the
 * older chain (independent review L1). */
export function chainState(runs){
 const twins=twinRechecks(runs);
 if(twins)return {last:null,broken:{...twins[1],problem:twinProblem(twins),twins}};
 for(let i=runs.length-1;i>=0;i--){
  // (CodeRabbit 5th on cddaf73c3) A re-check is shown again and submitted with the reviews it links back to: the chain is
  // judged as merge-check judges it (verifyEvidenceChain). A link that is lost or altered (an earlier result.txt gone)
  // makes the record broken (its stop names the restore), not a submittable review merge-check would refuse.
  if(usable(runs[i])){const problem=linkProblem(runs[i]);return problem?{last:null,broken:{...runs[i],problem}}:{last:runs[i]};}
  if(runs[i].state==='broken')return {last:null,broken:runs[i]};
  // (split review part-03 M1) The mark of a --restart that did not complete clears nothing older: a broken record behind
  // it still holds what nobody can read (untrustedRuns), so the chain stops on it as openChain does.
  if(fs.existsSync(path.join(runs[i].dir,RESTART_MARK))){const older=untrustedRuns(runs.slice(0,i));return older.length?{last:null,broken:older.at(-1)}:{last:null};}
 }
 return {last:null};
}
export const lastUsableRun=runs=>chainState(runs).last;
function verifiedLinks(runs,worktree,accepted=new Map()){
 const linked=new Set(),commonResult=gitRun(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
 if(commonResult.status!==0)throw chainStop('ASC_CHAIN_UNREADABLE','The Git common directory cannot be established for review retirement');
 const common=gitPathOutput(commonResult.stdout);
 for(const run of runs.filter(run=>usable(run)&&run.status.review.kind!=='initial')){
  const snapshots=new Map(accepted);let entries;try{entries=loadReviewStatus(chainStatusFiles(run,snapshots),{snapshots});}catch{continue;}
  const chain=reviewRetirementChain(common,entries,worktree,snapshots);
  if(!chain)continue;
  for(const [root,snapshot] of snapshots)accepted.set(root,snapshot);
  for(const entry of entries.slice(0,-chain.last.items.length))linked.add(entry.statusSha256);
 }
 return linked;
}

function resolutionSource(run,accepted=new Map()){
 const status=run.status;
 if(!status)return null;
 let scopeBase=status.review?.kind==='initial'?status.diff?.mergeBase:undefined;
 const previous=status.review?.previous;
 if(!scopeBase&&Array.isArray(previous)&&previous.length){
  try{
   const snapshots=new Map(accepted),prior=linkedReviewGroup(previous,{snapshots}),files=previousReviewChainFiles(prior.map(entry=>entry.file),{relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots});
   const chain=verifyEvidenceChain(loadReviewStatus(files,{snapshots}),{allowOpenLast:true,relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots});
   if(chain.ok&&status.diff?.mergeBase===chain.last.targetHead){scopeBase=chain.initial.items[0].status.diff?.mergeBase;for(const [root,snapshot] of snapshots)accepted.set(root,snapshot);}
  }catch{/* An unreadable predecessor cannot establish scope. Durable evidence may still supply it. */}
 }
 const clean=status.review?.worktree?.tracked===0&&status.review?.worktree?.untracked===0;
 return {branch:status.branch,targetHead:status.targetHead,scopeBase,detachedBranches:status.detachedBranches,committedOnly:scopeBase?clean:clean?undefined:false};
}
function settledTerminals(runs,gitDir,worktree,snapshots=new Map()){
 const linked=verifiedLinks(runs,worktree,snapshots);
 return new Set(runs.filter(run=>usable(run)&&openOf(run)>0).filter(run=>{
  const hashes=(run.parts??[run.outputDir]).map(dir=>sha256Of(fs.readFileSync(path.join(dir,'status.json'))));
  const source=resolutionSource(run,snapshots);if(source.branch===undefined)source.branch=legacyReviewClaim(worktree,hashes,snapshots)??undefined;
  return !hashes.some(hash=>linked.has(hash))&&legacyResolved(gitDir,hashes,source,worktree,snapshots);
 }).map(run=>run.outputDir));
}
function relevantReviewRun(worktree,run,selected,head,base,snapshots){
  const status=run.status;
  // Broken or unowned records cannot be excluded on the basis of untrusted identity or current history.
  if(run.state==='broken')return true;
  if(run.state==='failed'&&validBranchName(run.retryIdentity?.branch))return selected?.includes(run.retryIdentity.branch)??true;
  if(validBranchName(status?.branch))return selected?.includes(status.branch)??true;
  if(!status||status.branch!==null)return true;
  if(!validDetachedBranches(status.detachedBranches))throw chainStop('ASC_CHAIN_BROKEN','A detached review has malformed branch associations');
  // A clean detached review is not an open obligation and does not become a named branch's review.
  if(run.state==='ok'&&openOf(run)===0)return selected?.includes(null)&&status.targetHead===head;
  if(!head)return true;
  return detachedReviewRelevant(worktree,{...status,committedOnly:Boolean(status.diff?.mergeBase)&&status.review?.worktree?.tracked===0&&status.review?.worktree?.untracked===0},head,base,selected??[],snapshots);
}
function activeReviewRuns(worktree,stateDir,allRuns,baseRef,snapshots=new Map()){
 const branch=currentBranch(worktree,snapshots);
 const gitDir=path.dirname(stateDir);
 const head=git(worktree,['rev-parse','--verify','HEAD']),base=git(worktree,['merge-base',baseRef,'HEAD']);
 const branches=relatedReviewBranches(worktree,[branch],snapshots);
 const runs=allRuns.filter(run=>relevantReviewRun(worktree,run,branches,head,base,snapshots));
 const settledRoots=settledTerminals(runs,gitDir,worktree,snapshots);
 const current=runs.filter(run=>!settledRoots.has(run.outputDir));
 verifyRetainedSplitSnapshots(snapshots);
 if(twinRechecks(current))return current;
 // Retired predecessors are still needed for the request binding and the chain.
 // Only a superseded terminal review ends the local chain.
 const last=owedRun(runs);
 if(!last||!openOf(last)||untrustedRuns(runs).length)return current;
 return settledRoots.has(last.outputDir)?runs.slice(runs.indexOf(last)+1):current;
}
/** #2313 (CodeRabbit 4th on 4098d42f9, review-run:177; lost when the split reviews took one shape in 89b165340): two
 * completed re-checks of the same review (the same links back) since the newest first review, or null. Which one the
 * chain continues is not known, and the newer one being clean says nothing of what the older one left open: the chain
 * (chainState) and what it owes (openChain) are not read from either one. */
function twinRechecks(runs){
 const done=runs.filter(usable),from=Math.max(0,done.map(run=>run.status?.review?.kind).lastIndexOf('initial')),seen=new Map();
 for(const run of done.slice(from)){
  const review=run.status?.review;if(!review||review.kind==='initial')continue;
  const key=(review.previous??[]).map(link=>link?.statusSha256).sort().join(',');
  if(seen.has(key))return [seen.get(key),run];
  seen.set(key,run);
 }
 return null;
}
const twinProblem=([a,b])=>`2 re-checks of the same review (${a.outputDir}, ${b.outputDir}): which one the chain continues, and what the other left open, is not known`;
// Each review the run links back to is there, unchanged (entryProblem and, for a split review, all its parts), and each
// link names every review (every part) of the step before by its status hash, back to the first review. What is open is
// not judged here.
function linkProblem(run){
 if(run.status?.review?.kind==='initial')return null;
 try{chainStatusFiles(run);return null;}
 catch(error){return `the chain of reviews it continues cannot be used: ${error.message}`;}
}

/** The newest usable run of the current chain, past broken and failed records (independent review M1): a broken newer
 * record shows nothing about what the older run left open, so --restart is judged by the older run, as when it is the
 * newest. A --restart ends the older chain once it completed (a usable run, returned here first); the mark of one that
 * did not complete is no review and ends nothing (split review part-03 M1). */
export function owedRun(runs){
 for(let i=runs.length-1;i>=0;i--)if(usable(runs[i]))return runs[i];
 return null;
}
/** The records newer than the review in force (owedRun) that are there and cannot be trusted; each of them may be the one
 * that left a High or Medium open. A --restart mark does not clear them; only a completed review after them (split
 * review part-03 M1: the mark is written before the launch, so a failed --restart left it with no review). */
export function untrustedRuns(runs){
 const owed=owedRun(runs);
 return (owed?runs.slice(runs.indexOf(owed)+1):runs).filter(run=>run.state==='broken');
}
const RESTART_MARK='restart';
/**
 * (astra・Fable on 970122229: the way round the chain) The review in force of the newest chain in the worktree's record
 * (owedRun) when it left a High or Medium open: {dir, files, statusSha256, high, medium, results}, else null. A new first
 * review that host-session starts there carries these findings (its request and review.carried), and merge-check takes a
 * first review that does not carry them only with that chain. A split review counts as all its parts (their status.json
 * and result.txt). A record that cannot be read throws (reviewRuns): it is not "nothing open".
 */
// (CodeRabbit 4th on 4098d42f9) What the chain owes is not decided while the record says it two ways: the call stops
// (fail closed) instead of reading "nothing open". `code` lets merge-check name the reason, not "cannot be read".
const chainStop=(code,message)=>Object.assign(Error(message),{code});
/** A light verdict cannot stand in for question evidence from the actual branch and full review range. */
export function reviewQuestionsAtHead(worktree,head,base,snapshots){
 const standalone=!snapshots;snapshots??=new Map();const branch=currentBranch(worktree,snapshots),associations=branch===null?detachedBranchesAt(worktree,head):[];
 if(branch===null)retainReviewInventory(snapshots,`question detached branches:${worktree}:${head}`,()=>JSON.stringify([...detachedBranchesAt(worktree,head)].sort()),JSON.stringify([...associations].sort()),{deferred:true});
 const records=questionRecordsInRange(worktree,head,base,reviewQuestionBranches(worktree,branch,associations,snapshots),{snapshots});
 verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});return records;
}
/** #2410: the light path's judgement (what the branch still owes, and its questions), with its own captures: a record it
 * depends on that changed while it was read repeats the whole judgement with new captures (bounded), also where the
 * answer turned more cautious (owed, questions). The captures of the answer go on to recordLight. */
export function lightJudgement(worktree,{stateDir,head,base}){
 return retryOnConcurrentChange(()=>{
  const snapshots=new Map(),open=openChain(worktree,{stateDir,required:true,head,base,snapshots});
  return {open,questions:reviewQuestionsAtHead(worktree,head,base,snapshots),snapshots};
 },{failed:({open,questions})=>Boolean(open)||questions.length>0});
}
// (CodeRabbit on 3fc827db8) A caller that knows the worktree is in Git (merge-check after its own check, host-session with
// a target HEAD) passes the state directory it found, or `required`: a Git query that fails here is not "no record".
// #2389: a caller that owns no captures gets the whole judgement repeated (new captures) when a record it depends on
// changed while it was read; a caller that passes its captures repeats its own judgement.
export function openChain(worktree,options={}){
 if(options.snapshots)return openChainOnce(worktree,options);
 // (CodeRabbit on #2409) A reader may turn a change into a more cautious answer (readLedger keeps resolved findings open):
 // an answer that owes something, given after a change was seen, is read again too.
 return retryOnConcurrentChange(()=>openChainOnce(worktree,{...options,snapshots:new Map()}),{failed:Boolean});
}
function openChainOnce(worktree,{stateDir=reviewStateDir(worktree),required=false,branches,head=null,base=null,legacyOnly=false,legacyClaims=[],snapshots}){
 if(!stateDir){if(required)throw chainStop('ASC_CHAIN_UNREADABLE',`the review record of ${worktree} cannot be found (git rev-parse --absolute-git-dir failed), so whether an earlier review left High or Medium open is unknown. Run the same command again; if it fails again, report it to the decision maker`);return null;}
 let selected=branches,branchError;
 try{selected??=[currentBranch(worktree,snapshots)];selected=relatedReviewBranches(worktree,selected,snapshots);}catch(error){branchError=error;}
 // #2389: another worktree's record (legacyOnly) is read only for the runs this judgement depends on (reviewRuns).
 const allRuns=reviewRuns(stateDir,snapshots,legacyOnly?{relevant:(run,own)=>relevantReviewRun(worktree,run,selected,head,base,own),context:JSON.stringify([worktree,selected??null,head,base])}:undefined);
 const runs=legacyOnly?allRuns:allRuns.filter(run=>relevantReviewRun(worktree,run,selected,head,base,snapshots));
 // A broken record newer than the review in force may be the one that left a High or Medium open: not "nothing open".
 const settledRoots=settledTerminals(runs,path.dirname(stateDir),worktree,snapshots);
 const twins=twinRechecks(runs.filter(run=>!settledRoots.has(run.outputDir)));
 if(twins&&!legacyOnly)throw chainStop('ASC_CHAIN_AMBIGUOUS',`the review record of ${worktree} has ${twinProblem(twins)}. Move the one that is not part of this work out of ${stateDir} after checking that it left no High or Medium open (report to the decision maker if you cannot tell), then run the same command again`);
 const broken=runs.filter(run=>run.state==='broken').filter(run=>{
  if(run.identityBroken)return true;
  // A broken record is retired only by the durable, verified marker for its exact status hashes.
  try{const hashes=(run.parts??[run.outputDir]).map(dir=>sha256Of(fs.readFileSync(path.join(dir,'status.json'))));return !legacyResolved(path.dirname(stateDir),hashes,resolutionSource(run,snapshots),worktree,snapshots);}catch{return true;}
 });
 if(broken.length)throw chainStop('ASC_CHAIN_BROKEN',`the review record of ${worktree} has a record that cannot be trusted (${broken.map(run=>`${run.dir}: ${run.problem}`).join('; ')}), so what it left open is not known. Restore it, or move it out of ${stateDir} after checking that it left no High or Medium open (report to the decision maker if you cannot tell), then run the same command again`);
 if(branchError)throw branchError;
 // #2324: the branch's record in the Git common directory (review-ledger.mjs) holds what reviews of the same branch left
 // open in another worktree, in an output directory outside this record, or as a split review: those are owed too.
 // A replacement is saved before the settlement marker. Read that marker before the ledger so a concurrent replacement
 // cannot hide both the older result and its successor.
 const local=[];
 const linked=verifiedLinks(runs,worktree,snapshots);
 const claimed=new Set(),pendingClaims=[],pendingQuestionClaims=[];
 const branchForLegacy=(record,status)=>{
  if(status.branch!==undefined)return status.branch;
  const existing=legacyReviewClaim(worktree,record.statusSha256,snapshots);
  if(existing){if(record.statusSha256.some(hash=>legacyClaims.includes(hash))&&existing!==currentBranch(worktree))throw chainStop('ASC_CHAIN_UNREADABLE','The old review is already claimed by another branch');for(const hash of record.statusSha256)if(legacyClaims.includes(hash))claimed.add(hash);return existing;}
  if(!legacyOnly&&record.statusSha256.every(hash=>legacyClaims.includes(hash))){
   const branch=currentBranch(worktree),actualHead=git(worktree,['rev-parse','--verify','HEAD']);
   if(!validBranchName(branch)||!selected.includes(branch)||!isAncestor(worktree,status.targetHead,actualHead))throw chainStop('ASC_CHAIN_UNREADABLE','The old review cannot be assigned to this worktree and branch');
   pendingClaims.push({...record,branch});
   for(const hash of record.statusSha256)claimed.add(hash);
   return branch;
  }
  throw chainStop('ASC_CHAIN_UNREADABLE','An earlier review left findings without a recorded branch identity; obtain the decision owner’s approval and explicitly claim every original status hash with --claim-legacy-review');
 };

 for(const run of runs.filter(run=>usable(run)&&openOf(run)>0)){
  const files=(run.parts??[run.outputDir]).map(dir=>path.join(dir,'status.json'));
  const hashes=files.map(file=>sha256Of(fs.readFileSync(file)));
  const source=resolutionSource(run,snapshots);if(source.branch===undefined)source.branch=legacyReviewClaim(worktree,hashes,snapshots)??undefined;
  if(legacyResolved(path.dirname(stateDir),hashes,source,worktree,snapshots)||ledgerResolved(worktree,hashes,source,snapshots)||hashes.every(hash=>linked.has(hash)))continue;
  const v=run.status.review.verdict;
  const record={...source,dir:run.outputDir,files,statusSha256:hashes,high:v.high,medium:v.medium,results:files.map(file=>fs.readFileSync(path.join(path.dirname(file),'result.txt'),'utf8'))};
  record.branch=branchForLegacy(record,run.status);
  if(record.branch===null||selected.includes(record.branch))local.push(record);
 }
 for(const run of runs){
  const parts=run.completedParts??[];
  if(parts.length&&parts.every(entry=>entry.status.branch===undefined)&&parts.some(entry=>entry.status.review.verdict.high+entry.status.review.verdict.medium>0)){
   const hashes=parts.map(entry=>entry.statusSha256),source=resolutionSource({status:parts[0].status,outputDir:path.dirname(parts[0].file)},snapshots);
   source.branch=legacyReviewClaim(worktree,hashes,snapshots)??undefined;
   if(!hashes.every(hash=>linked.has(hash))&&!legacyResolved(path.dirname(stateDir),hashes,source,worktree,snapshots)&&!ledgerResolved(worktree,hashes,source,snapshots)){
    const record={...source,dir:run.outputDir,files:parts.map(entry=>entry.file),statusSha256:hashes,high:parts.reduce((n,entry)=>n+entry.status.review.verdict.high,0),medium:parts.reduce((n,entry)=>n+entry.status.review.verdict.medium,0),results:parts.map(entry=>entry.result)};
    record.branch=branchForLegacy(record,parts[0].status);
    if(selected.includes(record.branch))local.push(record);
   }
   continue;
  }
  for(const entry of parts){
  const v=entry.status.review.verdict;
  if(!v.high&&!v.medium)continue;
  if(!relevantReviewRun(worktree,{status:entry.status,state:'ok',outputDir:path.dirname(entry.file)},selected,head,base,snapshots))continue;
  const source=resolutionSource({status:entry.status,outputDir:path.dirname(entry.file)},snapshots);
  if(legacyResolved(path.dirname(stateDir),[entry.statusSha256],source,worktree,snapshots)||ledgerResolved(worktree,[entry.statusSha256],source,snapshots)||linked.has(entry.statusSha256))continue;
  const record={...source,dir:path.dirname(entry.file),files:[entry.file],statusSha256:[entry.statusSha256],high:v.high,medium:v.medium,results:[entry.result]};
  if(entry.status.branch===undefined&&!legacyReviewClaim(worktree,record.statusSha256,snapshots))throw chainStop('ASC_CHAIN_UNREADABLE','An earlier partial review has no recorded branch identity; restore its original full review group before claiming');
  record.branch=branchForLegacy(record,entry.status);
  if(record.branch===null||selected.includes(record.branch))local.push(record);
  }
 }
 if(legacyClaims.some(hash=>!claimed.has(hash))&&!legacyOnly){
  const branch=currentBranch(worktree);
  for(const run of allRuns.filter(usable))for(const entry of loadReviewStatus(run.parts??[run.outputDir])){
   if(!legacyClaims.includes(entry.statusSha256)||claimed.has(entry.statusSha256))continue;
   const claim=prepareDetachedReviewQuestionClaim(worktree,entry,branch);
   if(claim){pendingQuestionClaims.push(claim);claimed.add(entry.statusSha256);}
  }
 }
 if(legacyClaims.some(hash=>!claimed.has(hash)))throw chainStop('ASC_CHAIN_UNREADABLE','An explicit legacy claim does not identify an open review in this worktree');
 const preparedClaims=pendingClaims.map(record=>prepareLegacyReviewClaim(worktree,record));
 for(const claim of preparedClaims)publishLegacyReviewClaim(claim);
 for(const claim of pendingQuestionClaims)publishDetachedReviewQuestionClaim(claim);
 // A named review saves its replacement before resolving detached findings, so read the detached records first.
 const ledger=[];
 if(!legacyOnly){
  const list=gitRun(worktree,['worktree','list','--porcelain','-z']);
  if(list.status!==0)throw chainStop('ASC_CHAIN_UNREADABLE',`the worktrees of ${worktree} cannot be listed`);
  const locations=output=>JSON.stringify(output.split('\0\0').map(record=>record.split('\0')[0]).filter(name=>name.startsWith('worktree ')).sort());
  retainReviewInventory(snapshots,`review worktrees:${worktree}`,()=>{const result=gitRun(worktree,['worktree','list','--porcelain','-z']);return result.status===0?locations(result.stdout):null;},locations(list.stdout),{deferred:true});
  const requestedHead=head??git(worktree,['rev-parse','--verify','HEAD']);
  for(const record of list.stdout.split('\0\0')){
   const location=record.split('\0')[0];
   if(!location.startsWith('worktree '))continue;
   const other=location.slice('worktree '.length);let otherState=reviewStateDir(other),reader=other;
   if(!otherState&&record.split('\0').some(line=>line.startsWith('prunable '))){
    const common=gitPath(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
    const locate=()=>{
     if(!common)return null;
     try{fs.lstatSync(other);return null;}catch(error){if(error.code!=='ENOENT')throw error;}
     const admin=path.join(common,'worktrees'),matches=fs.readdirSync(admin,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>path.join(admin,entry.name)).filter(dir=>{
      const pointer=gitPathOutput(fs.readFileSync(path.join(dir,'gitdir'),'utf8'));
      return pointer&&path.resolve(dir,pointer)===path.resolve(other,'.git');
     });
     return matches.length===1?path.join(matches[0],STATE_DIR):null;
    };
    try{otherState=locate();if(otherState){retainReviewInventory(snapshots,`removed worktree administration:${other}`,locate,otherState,{deferred:true});reader=worktree;}}catch{/* an unverified administration path must not stand in for review evidence */}
   }
   if(!otherState)throw chainStop('ASC_CHAIN_UNREADABLE',`the review record of ${other} cannot be found`);
   if(otherState===stateDir)continue;
   const legacy=openChain(reader,{stateDir:otherState,required:true,branches:selected,head:requestedHead,base,legacyOnly:true,snapshots});
   if(legacy)ledger.push(...legacy.entries);
  }
  ledger.push(...readDetachedLedger(worktree,head,base,selected,snapshots),...readLedger(worktree,selected,{snapshots}));
 }
 const result=joinOpen([...local,...ledger]);
 try{verifyRetainedSplitSnapshots(snapshots,{includeDeferred:!legacyOnly});}catch(error){throw chainStop('ASC_CHAIN_UNREADABLE',error.message);}
 return result;
}
// Initial retries may carry only the completed parts of failed local attempts on this exact branch, HEAD and base.
function partialInitialRetry(runs,open,{head,base,branch,questionHashes=[]}){
 const candidates=new Set(),bindings=[];
 const attempts=runs.slice(runs.findLastIndex(usable)+1).filter(run=>run.state==='failed');
 for(const run of attempts){
  const raw=questionHashes.length?failedAttemptEntries(run):[];
  const questionEntries=raw.filter(entry=>questionHashes.includes(entry.statusSha256));
  const identity=run.retryIdentity??(questionEntries.length?splitRetryIdentity(questionEntries,null):null);
  if(!identity)continue;
  const binding=readJson(path.join(run.dir,BINDING_FILE));
  if(binding?.schema!==BINDING_SCHEMA||!validBranchName(branch)||identity.head!==head||identity.branch!==branch||identity.base!==base||!identity.clean)throw chainStop('ASC_CHAIN_UNREADABLE','未完了の初回レビューとHEAD・branch・baseまたは元要求の記録が一致しない。Reviewerを起動していない。');
  bindings.push({binding,requestFile:path.join(run.dir,'request.md')});
  for(const entry of [...(run.completedParts??[]),...questionEntries])if(!entryProblem(entry)||questionHashes.includes(entry.statusSha256))candidates.add(entry.statusSha256);
 }
 if(!bindings.length||open&&!open.statusSha256.every(hash=>candidates.has(hash)))return null;
 return {head,base,branch,hashes:[...new Set(open?.statusSha256??[])],bindings};
}
/** #2324: aggregate each open review once, preserving its evidence identity and scope. */
function joinOpen(list){
 const entries=[];
 // Local and durable records can name the same evidence. Keep known identity/coverage from both, and never let
 // a narrower or more recent copy silently erase a conflicting scope or count.
 const equal=(key,a,b)=>key==='detachedBranches'||key==='previous'?JSON.stringify([...a].sort())===JSON.stringify([...b].sort()):a===b;
 const metadata=['scopeBase','targetHead','branch','committedOnly','detachedBranches','previous'];
 for(const original of list){
  const hashes=original.statusSha256,results=original.results;
  if(!Array.isArray(hashes)||!hashes.length||new Set(hashes).size!==hashes.length||!Array.isArray(results)||results.length!==hashes.length||!hashes.every(hash=>typeof hash==='string'&&/^[0-9a-f]{64}$/.test(hash)))throw chainStop('ASC_CHAIN_BROKEN','Open review record has no exact result per status hash');
  const verdicts=results.map(result=>typeof result==='string'?parseVerdict(result):null);
  if(verdicts.some(v=>!v||!Number.isSafeInteger(v.high)||!Number.isSafeInteger(v.medium)||v.high<0||v.medium<0))throw chainStop('ASC_CHAIN_BROKEN','Open review record contains an unusable result verdict');
  if(['high','medium'].some(key=>!Number.isSafeInteger(original[key])||original[key]!==verdicts.reduce((sum,v)=>sum+v[key],0)))throw chainStop('ASC_CHAIN_BROKEN','Open review record finding counts disagree with its original results');
  let record={...original,branch:original.branch===DETACHED_LEDGER?null:original.branch,scopeBase:original.scopeBase??undefined,committedOnly:original.ledgerFile&&original.committedOnly!==true?undefined:original.committedOnly};
  for(let i=entries.length-1;i>=0;i--){
   const prior=entries[i],overlap=prior.statusSha256.filter(hash=>record.statusSha256.includes(hash));
   if(!overlap.length)continue;
   const priorCovered=overlap.length===prior.statusSha256.length,recordCovered=overlap.length===record.statusSha256.length;
   if(!priorCovered&&!recordCovered)throw chainStop('ASC_CHAIN_BROKEN','Open review records overlap without identifying the same review group');
   if(priorCovered&&recordCovered&&(prior.high!==record.high||prior.medium!==record.medium))throw chainStop('ASC_CHAIN_BROKEN','Open review records disagree on their finding counts');
   if(overlap.some(hash=>prior.results[prior.statusSha256.indexOf(hash)]!==record.results[record.statusSha256.indexOf(hash)]))throw chainStop('ASC_CHAIN_BROKEN','Open review records disagree on their original results');
   const combined={...(recordCovered?prior:record)};
   for(const key of metadata){
    const old=prior[key],next=record[key];
    if(old!==undefined&&next!==undefined&&!equal(key,old,next))throw chainStop('ASC_CHAIN_BROKEN',`Open review records disagree on ${key}`);
    combined[key]=old===undefined?next:old;
   }
   entries.splice(i,1);record=combined;
  }
  entries.push(record);
 }
 if(!entries.length)return null;
 if(entries.length===1)return {...entries[0],entries};
 const sum=key=>entries.reduce((total,open)=>total+open[key],0);
 return {dir:entries.map(open=>open.dir).join(', '),files:entries.flatMap(open=>open.files),statusSha256:entries.flatMap(open=>open.statusSha256),high:sum('high'),medium:sum('medium'),results:entries.flatMap(open=>open.results),entries};
}

/** The reviews of the chain that ends at `run` (first review first), for merge-check --review-status: every link back
 * to the first review (a check of base merge resolutions adds links past the re-check limit), each once. A review is its
 * status.json, or the output directory of a split review (merge-check takes it as all its parts); a link to one part of a
 * split review is the split review. */
export function chainStatusFiles(run,snapshots=new Map()){
 return previousReviewChainFiles([run.outputDir],{relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots});
}

const PART_DIR=/^part-\d{2,3}$/;

const RUN_TRIES=100;
const nextRunNumber=runs=>runs.length?Number(path.basename(runs.at(-1).dir))+1:1;
/** The name of the run directory the next review takes (newRunDir creates it; approvedRestart names it). */
const runName=runs=>String(nextRunNumber(runs)).padStart(3,'0');
function newRunDir(stateDir,runs){
 fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
 const from=nextRunNumber(runs);
 for(let n=from;n<from+RUN_TRIES&&n<1e9;n++){const dir=path.join(stateDir,String(n).padStart(3,'0'));try{fs.mkdirSync(dir,{mode:0o700});return dir;}catch(error){if(error.code!=='EEXIST')throw error;}}
 throw Error(`review-run: レビューの状態のdirectory ${stateDir} に新しい番号のdirectoryを作れない（${from}から${RUN_TRIES}個が既にあるか、番号が上限）。不要なdirectoryを確かめてから同じ命令を実行する`);
}

/** The code of an error that says the Issue's repository is not the worktree's or cannot be told: running the same
 * command again changes nothing, so what to check is said instead. */
export const ISSUE_REPOSITORY='ASC_ISSUE_REPOSITORY';
const repositoryError=message=>Object.assign(Error(message),{code:ISSUE_REPOSITORY});
/** The GitHub repository of the worktree: host and owner/name of its origin as git reaches it (originRepository, as
 * delegation-check reads it: insteadOf, ssh aliases), or throws a one-line reason. No other remote is guessed (a fork's
 * upstream is not chosen for it). options: {sshHostname} (tests replace it). */
export function worktreeRepository(worktree,options={}){
 const found=originRepository(args=>git(worktree,args),options);
 if(!found.repo)throw repositoryError(`the GitHub repository of the worktree is unknown (${found.reason}); the Issue is not read from another repository`);
 return found;
}
/** The Issue as `gh issue view` gives it (title, url, body unchanged), or throws a one-line reason (the reason only:
 * what to do next depends on what else the call has, and is said by runReviewRun). The Issue is read from the
 * worktree's own repository (--repo, so GH_REPO, the current directory or gh's default repository of the caller do
 * not choose it), and an answer whose url is not that repository's Issue `number` is not taken.
 * options: {gh, env} (the gh executable and its environment; tests replace them). */
export function ghIssue(worktree,number,{gh='gh',env=process.env,sshHostname}={}){
 const {host,repo}=worktreeRepository(worktree,{env,...(sshHostname?{sshHostname}:{})});
 const r=spawnSync(gh,['issue','view',String(number),'--repo',`${host}/${repo}`,'--json','title,body,url'],{cwd:worktree,encoding:'utf8',timeout:60000,env:Object.fromEntries(Object.entries(env).filter(([key])=>key!=='GH_REPO'))});
 if(r.error||r.status!==0)throw Error(`gh issue view ${number} --repo ${host}/${repo} failed (${String(r.error?.message??r.stderr??'').trim().split('\n')[0].slice(0,200)||`exit ${r.status}`})`);
 let issue;try{issue=JSON.parse(r.stdout);}catch{throw Error(`gh issue view ${number} --repo ${host}/${repo} returned no JSON`);}
 const want=`https://${host}/${repo}/issues/${number}`.toLowerCase(),got=typeof issue?.url==='string'?issue.url.trim():'';
 if(got.toLowerCase()!==want)throw repositoryError(`gh issue view ${number} returned ${got?`the Issue ${oneLine(got,200)}`:'no url'}, not ${want} of the worktree's repository; its body is not taken as the request`);
 if(typeof issue?.body!=='string'||!issue.body.trim())throw Error(`gh issue view ${number} returned no body`);
 return issue;
}

/**
 * #2179: the user's prompts of this conversation as Claude Code recorded them, in order, to check a --request-file
 * against (CLAUDE_CODE_SESSION_ID, which Claude Code gives its Bash tool). Read only; nothing is copied or kept.
 * {texts} or {texts:null, reason} when there is no record to read (another Host, no session id, no file).
 * Not counted (independent review M3): the tasks a parent wrote for its subagents (a subagent's Bash gets the parent's
 * session id and no agent id, checked on Claude Code 2.1.337, so the caller cannot be told apart and a parent's own
 * summary would pass), the compaction summaries (records without an origin, written by the model) and the rows Claude
 * Code adds itself (rowSource harness or hook). Not `local`: a headless `claude -p` prompt is recorded as local (and the
 * local rows of an interactive session are slash commands and their output, which start with a tag).
 * A pasted block of a prompt (`<pasted_content id="…">…</pasted_content id="…">`, as the VS Code extension records a paste)
 * is the user's text: its content is kept, so a long pasted request is not taken for an injected tag and left out.
 */
// #2179 (astra A-H6, B-H4): a row Claude Code wrote itself starts with one of its own tags (a slash command and its output,
// a reminder, a notification). Only these are left out: a prompt of the user that starts with another tag
// (「<form>を修正する」) is the user's request. A text that is one element from its first to its last character
// (`<ide_opened_file>…</ide_opened_file>`) is a block a client attached, not a sentence of the user.
const WHOLE_ELEMENT=/^\s*<([A-Za-z][\w-]*)\b[^>]*>[\s\S]*<\/\1>\s*$/;
const HARNESS_TAG=/^\s*<(?:command-(?:name|message|args|contents)|local-command-(?:stdout|stderr|caveat)|bash-(?:input|stdout|stderr)|system-reminder|task-notification|user-prompt-submit-hook|agent-message|tools-used-before-summary)\b/;
const SESSION_ID=/^[A-Za-z0-9_-]{8,128}$/,MAX_TRANSCRIPT=256*1024*1024,MIN_TEXT=20;
const textsOf=content=>typeof content==='string'?[content]:Array.isArray(content)?content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text):[];
const unpasted=text=>text.replace(/<pasted_content(?:\s[^>]*)?>([\s\S]*?)<\/pasted_content(?:\s[^>]*)?>/g,'$1');
const humanTexts=record=>record?.type==='user'&&!record.isMeta&&!record.isSidechain&&!record.toolUseResult&&!record.isCompactSummary&&!record.isVisibleInTranscriptOnly
 &&record.rowSource!=='harness'&&record.rowSource!=='hook'&&(!record.origin||record.origin.kind==='human')
 ?textsOf(record.message?.content).map(unpasted).filter(t=>t.trim()&&!HARNESS_TAG.test(t)&&!WHOLE_ELEMENT.test(t)):[];
// #2379: a slash command the user typed (`/asc ASCを最新にして`) is recorded as one row of the command's own tags
// (`<command-message>`, `<command-name>`, `<command-args>`, in either order), which HARNESS_TAG leaves out. Its arguments
// are the user's text when the command sent a prompt to the model: the next row is then its companion, a meta row linked to
// it (parentUuid, or the same promptId) that no tool use made (no sourceToolUseID) and that is not a tag (the Skill's body).
// A local command (/rename, /model, /compact) has no such companion (its output is a <local-command-stdout> row) and is
// still left out. The arguments the model passes to the Skill tool are never taken: that is an assistant tool_use, then a
// tool result and a meta row with sourceToolUseID, and no command row (checked on Claude Code 2.1.336).
// The whole row is one or more <command-message|name|args> elements and whitespace. Scanned element by element (each
// closes at its first closing tag) in linear time: a regular expression with a repeated lazy body backtracks
// exponentially on a row that almost matches (CodeRabbit on #2381).
const COMMAND_OPEN=/<command-(message|name|args)>/y,COMMAND_ARGS=/<command-args>([\s\S]*?)<\/command-args>/;
const commandRow=text=>{
 let i=0,elements=0;
 for(;;){
  while(i<text.length&&/\s/.test(text[i]))i++;
  if(i===text.length)return elements>0;
  COMMAND_OPEN.lastIndex=i;const open=COMMAND_OPEN.exec(text);if(!open)return false;
  const close=text.indexOf(`</command-${open[1]}>`,COMMAND_OPEN.lastIndex);if(close<0)return false;
  i=close+`</command-${open[1]}>`.length;elements++;
 }
};
const plainRow=record=>record?.type==='user'&&!record.isMeta&&!record.isSidechain&&!record.toolUseResult&&!record.isCompactSummary&&!record.isVisibleInTranscriptOnly
 &&record.rowSource!=='harness'&&record.rowSource!=='hook'&&(!record.origin||record.origin.kind==='human');
// Only a non-empty id links two rows (fail-closed): a row without one, or '' on both, is no companion.
const idOf=v=>typeof v==='string'&&v.trim()!=='';
const promptCompanion=(row,next)=>next?.type==='user'&&next.isMeta===true&&!next.sourceToolUseID&&!next.toolUseResult&&!next.isSidechain
 &&((idOf(row.uuid)&&next.parentUuid===row.uuid)||(idOf(row.promptId)&&next.promptId===row.promptId))
 &&textsOf(next.message?.content).some(t=>t.trim()&&!/^\s*</.test(t));
const commandArgs=(record,next)=>{
 if(!plainRow(record))return [];
 const texts=textsOf(record.message?.content);
 if(texts.length!==1||!commandRow(texts[0])||!promptCompanion(record,next))return [];
 const args=unpasted(texts[0].match(COMMAND_ARGS)?.[1]??'').trim();
 return args&&!HARNESS_TAG.test(args)&&!WHOLE_ELEMENT.test(args)?[args]:[];
};
// A prompt the user sent while the model was working is recorded as an attachment row (`queued_command`), not a user
// row: origin.kind 'human' and commandMode 'prompt' mark it; a task notification queued the same way has another origin
// and mode and is never taken (checked on Claude Code 2.1.336).
const queuedTexts=record=>{
 const a=record?.type==='attachment'&&!record.isSidechain&&!record.isMeta?record.attachment:null;
 if(!a||a.type!=='queued_command'||a.commandMode!=='prompt'||a.origin?.kind!=='human')return [];
 return textsOf(a.prompt).map(unpasted).filter(t=>t.trim()&&!HARNESS_TAG.test(t)&&!WHOLE_ELEMENT.test(t));
};
const entriesOf=(record,next)=>[...humanTexts(record),...queuedTexts(record),...commandArgs(record,next)].map(text=>({text,at:Date.parse(record.timestamp??''),uuid:typeof record.uuid==='string'?record.uuid:null}));
/** The user's prompts of this session in order: {sessionId, entries:[{text, at (ms, NaN when the record has no time), uuid}]},
 * or {sessionId, entries:null, reason} when there is no record to read. */
export function sessionEntries({sessionId=process.env.CLAUDE_CODE_SESSION_ID,configDirectory=claudeConfigDirectory()}={}){
 const none=reason=>({sessionId:sessionId??null,entries:null,reason});
 if(!sessionId)return none('CLAUDE_CODE_SESSION_ID が無い');
 if(!SESSION_ID.test(sessionId))return none('session idの形が想定外');
 const projects=path.join(configDirectory,'projects');
 let dirs;try{dirs=fs.readdirSync(projects,{withFileTypes:true}).filter(d=>d.isDirectory());}catch{return none('Claude Codeの記録のdirectoryを読めない');}
 const entries=[];let found=false;
 for(const dir of dirs){
  const file=path.join(projects,dir.name,`${sessionId}.jsonl`);
  try{const st=fs.statSync(file);if(!st.isFile()||st.size>MAX_TRANSCRIPT)continue;
   found=true;const records=[];for(const line of fs.readFileSync(file,'utf8').split('\n')){if(!line)continue;try{records.push(JSON.parse(line));}catch{continue;}}
   // #2379: a command row's companion is the next user row; any number of attachment or system rows (hook output and
   // the like) may lie between, and an assistant row ends the search (r0-Q1).
   const companion=i=>{for(let j=i+1;j<records.length;j++){const x=records[j];if(x?.type==='user')return x;if(x?.type==='assistant')return undefined;}return undefined;};
   // A queued prompt may also be written again as a typed row: the attachment names that row by source_uuid. Only that
   // id link drops the row (CodeRabbit on #2381); two inputs of the same text without the link are both kept.
   const queuedSources=new Set(records.filter(r=>queuedTexts(r).length).map(r=>r.attachment.source_uuid).filter(idOf));
   records.forEach((r,i)=>{if(r?.type==='user'&&idOf(r.uuid)&&queuedSources.has(r.uuid))return;entries.push(...entriesOf(r,r?.type==='user'?companion(i):undefined));});
  }catch{continue;}
 }
 if(!found)return none('このsessionの記録fileが無い');
 return entries.length?{sessionId,entries}:none('記録に利用者の発話が無い');
}
export function sessionTexts(options){
 const s=sessionEntries(options);
 if(!s.entries)return {texts:null,reason:s.reason};
 const kept=s.entries.map(e=>e.text).filter(t=>norm(t).length>=MIN_TEXT);
 return kept.length?{texts:kept}:{texts:null,reason:'記録に照合できる長さの依頼が無い'};
}
// #2179 (astra A-M1): texts are compared with each run of whitespace as one space, never removed (「a b」 is not 「ab」).
// A line break between two non-ASCII characters is a wrapped line of Japanese text (no space belongs there) and is dropped.
const norm=s=>String(s).replace(/\s+/g,' ').trim(),flat=s=>norm(String(s).replace(/([^\x00-\x7f])[ \t]*\r?\n\s*(?=[^\x00-\x7f])/g,'$1')),bare=flat;
const sentences=s=>String(s).split(/(?<=[。．.!?！？])\s*|\n+/).map(norm).filter(x=>x.length>=4);
const digest=text=>createHash('sha256').update(bare(text)).digest('hex');

/**
 * #2179 (astra H7, H6): where the work of a worktree started. worktree-create writes `<git-dir>/asc-review/origin.json`
 * (the session that ran it, the time, the base and the Issue), so review-run takes the request from the conversation's
 * record itself: the user's prompt that was the last one when the worktree was made starts the work, the prompts after
 * it are additions. Not the longest prompt (a longer unrelated one was taken, and this task's own short one refused),
 * and not a file the parent writes (2 of 3 measured sessions lost a turn to a file that lacked a sentence).
 * Written once (wx): a later call never moves the start.
 */
const ORIGIN_FILE='origin.json',ORIGIN_SCHEMA='asc-review-origin/v1',ORIGIN_LOG='origins.jsonl';
export function recordOrigin(worktree,{base=null,issue=null,sessionId=process.env.CLAUDE_CODE_SESSION_ID,now=Date.now()}={}){
 try{
  const stateDir=reviewStateDir(worktree);if(!stateDir)return null;
  fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
  const record={schema:ORIGIN_SCHEMA,sessionId:typeof sessionId==='string'&&SESSION_ID.test(sessionId)?sessionId:null,createdAt:now,base,issue:Number.isSafeInteger(issue)?issue:null};
  fs.writeFileSync(path.join(stateDir,ORIGIN_FILE),JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
  // #2448: the session and time also go to the repository's common log, so a worktree removed after its merge still
  // bounds the start of the session's next work (originBoundary). A log not written leaves only the worktrees there.
  try{const common=gitPath(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
   if(common&&record.sessionId){const dir=path.join(common,STATE_DIR);fs.mkdirSync(dir,{recursive:true,mode:0o700});fs.appendFileSync(path.join(dir,ORIGIN_LOG),JSON.stringify({sessionId:record.sessionId,createdAt:record.createdAt})+'\n',{mode:0o600});}}
  catch{/* the origin itself is written */}
  return record;
 }catch{return null;}
}
export function readOrigin(stateDir){const o=readJson(path.join(stateDir,ORIGIN_FILE));return o?.schema===ORIGIN_SCHEMA&&Number.isFinite(o.createdAt)?o:null;}
/** The time the same session made its previous worktree in this repository (0 when none): prompts before it belong to that work. */
export function originBoundary(worktree,origin){
 if(!origin?.sessionId)return 0;
 return Math.max(0,...sessionOrigins(worktree,origin.sessionId).filter(at=>at<origin.createdAt));
}
/** The times the session made a worktree of this repository: the worktrees there (origin.json) and, #2448, the common
 * log recordOrigin appends to (worktrees removed since). [] when the repository cannot be read. */
function sessionOrigins(worktree,sessionId){
 const common=gitPath(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);if(!common)return [];
 let names;try{names=fs.readdirSync(path.join(common,'worktrees'));}catch{names=[];}
 const others=[readOrigin(path.join(common,STATE_DIR)),...names.map(n=>readOrigin(path.join(common,'worktrees',n,STATE_DIR)))];
 const logged=linesOf(path.join(common,STATE_DIR,ORIGIN_LOG)).map(l=>{try{return JSON.parse(l);}catch{return null;}});
 return [...others,...logged].filter(x=>x&&x.sessionId===sessionId&&Number.isFinite(x.createdAt)).map(x=>x.createdAt);
}
/** The time the same session made its next worktree in this repository (Infinity when none): its start prompt and the
 * prompts after it are not plainly this work's (astra A-H6). */
export function originNext(worktree,origin){
 if(!origin?.sessionId)return Infinity;
 return Math.min(Infinity,...sessionOrigins(worktree,origin.sessionId).filter(at=>at>origin.createdAt));
}
const EARLIER_MAX=8000,CAPTURED='この会話の記録からreview-runが取り込んだ。親は書いていない';
/**
 * The request of this work from the session's record: {ok:true, text, start, startDigest, additions, earlier, lastAt}, or
 * {ok:false, kind, reason}. kind 'no-record': there is no record to read (another Host); 'unidentified': the record is
 * there but the start cannot be told (no origin, a worktree made by another session, no prompt before it).
 * The prompts between the session's previous worktree (boundary) and the start are kept as context, the newest within
 * EARLIER_MAX characters: an answer such as 「はい、進めて」 starts a work whose requirement is the prompt before it.
 */
/** #2448: a prompt whose every sentence is a question (「あとどれくらいで終わりそう？」「進捗は？」). */
export const questionsOnly=text=>{const parts=String(text).split(/(?<=[。．.!?！？])\s*|\n+/).map(x=>x.trim()).filter(Boolean);return parts.length>0&&parts.every(x=>/[?？]$/.test(x));};
export const UNSURE_HEADING='### 別の作業場所を作った後・別のsessionでの利用者の発話（この作業への追記か別の件かを記録から決められない。古い順）';
export function sessionRequest({origin,session,boundary=0,until=Infinity,resumed=[]}){
 if(!session?.entries)return {ok:false,kind:'no-record',reason:session?.reason??'記録が無い'};
 const no=reason=>({ok:false,kind:'unidentified',reason});
 if(!origin)return no('このworktreeにworktree-createの記録が無い（worktree-create以外で作ったか、記録を残す前の版で作った）');
 if(!origin.sessionId||origin.sessionId!==session.sessionId)return no('このworktreeを作ったsessionの記録を読めていない（別のsessionの記録）');
 const timed=session.entries.filter(e=>Number.isFinite(e.at));
 const before=timed.filter(e=>e.at<=origin.createdAt);
 if(!before.length)return no('worktree-createより前の利用者の発話が記録に無い');
 const last=before.at(-1),same=e=>e.uuid!==null?e.uuid===last.uuid:e===last;
 const start=before.filter(same).map(e=>e.text).join('\n\n');
 if(!norm(start))return no('作業開始の発話が空');
 // #2448: the prompt before worktree-create is this work's start only where the record ties it to this work; where it
 // does not, the start is not identified (never another prompt in its place, never the text the parent gave a subagent:
 // that is the parent's, not the user's). Not tied: the session made another worktree after the prompt and the user said
 // nothing since (the agent began this work itself: a parent that delegates, an Issue it filed), unless the prompt names
 // this worktree's Issue; the prompt names Issues and not this one; the prompt is questions only (a progress question).
 // A request said as a question stops too: the parent passes --issue, or the prompt itself in --request-file.
 // A reference of the worktree's Issue number counts whatever repository it names: which repository is judged later
 // (foreignIssue, with the worktree's remote), not here.
 const named=Number.isSafeInteger(origin.issue)&&origin.issue>0?[...new Set(issueRefs(start).map(r=>r.number))]:[];
 const ownIssue=named.includes(String(origin.issue)),head=`「${oneLine(start,40)}」`;
 if(last.at<=boundary&&!ownIssue)return no(`worktree-createの直前の利用者の発話${head}は、同じsessionが前のworktreeを作るより前のもので、その後に利用者の発話が無い（この作業の依頼と決められない）`);
 if(named.length&&!ownIssue)return no(`worktree-createの直前の利用者の発話${head}は別のIssue（${named.map(n=>`#${n}`).join('、')}）を挙げ、このworktreeのIssue #${origin.issue} を挙げない（この作業の依頼と決められない）`);
 if(!ownIssue&&questionsOnly(start))return no(`worktree-createの直前の利用者の発話${head}は質問だけで、この作業の依頼と決められない`);
 // The prompt just before the start is always kept whole (a long request, then 「はい、進めて」: the request is that one);
 // older ones while they fit, and the number left out is said.
 let room=EARLIER_MAX;const earlier=[],older=before.filter(e=>!same(e)&&e.at>boundary).reverse();
 for(const e of older){if(earlier.length&&e.text.length>room)break;room-=e.text.length;earlier.unshift(e.text);}
 const dropped=older.length-earlier.length;
 // After the start: this work's additions up to the start prompt of the session's next worktree (that prompt is the other
 // work's request and is left out); what comes after it, and what another session said (a resumed work), cannot be told
 // apart from another matter and is given under its own heading, never dropped.
 const after=timed.filter(e=>e.at>origin.createdAt),nextStart=Number.isFinite(until)?after.filter(e=>e.at<=until).at(-1)??null:null;
 const sameAs=(e,x)=>x!==null&&(e.uuid!==null?e.uuid===x.uuid:e===x);
 const own=after.filter(e=>e.at<=until&&!sameAs(e,nextStart));
 const unsure=[...after.filter(e=>e.at>until),...resumed.filter(e=>Number.isFinite(e.at)&&e.at>origin.createdAt)].map(e=>({...e,unsure:true}));
 const additions=[...own,...unsure];
 const parts=['### 作業開始の発話（worktree-createの直前の利用者の発話）','',start,''];
 if(earlier.length)parts.push(`### それより前の発話（同じ会話で、この作業場所を作る前のもの。別の件を含み得る。古い順${dropped>0?`。さらに古い${dropped}件は省いた`:''}）`,'',earlier.join('\n\n---\n\n'),'');
 parts.push(...additionParts(additions,'### その後の利用者の発話（追記。古い順）'));
 return {ok:true,text:parts.join('\n'),start,startDigest:digest(start),additions,earlier,dropped,lastAt:Math.max(origin.createdAt,...additions.map(e=>e.at))};
}
/** The sections of the user's later prompts: this work's own under `heading`, the unsure ones under UNSURE_HEADING. */
export function additionParts(additions,heading){
 const own=additions.filter(e=>!e.unsure),unsure=additions.filter(e=>e.unsure),parts=[];
 if(own.length)parts.push(heading,'',own.map(e=>e.text).join('\n\n---\n\n'),'');
 if(unsure.length)parts.push(UNSURE_HEADING,'',unsure.map(e=>e.text).join('\n\n---\n\n'),'');
 return parts;
}
/**
 * #2179: whether review-run will take the request of this worktree from the conversation's record, asked by worktree-create
 * right after it wrote the origin, to print the next command with or without a request argument. The same reading and
 * the same rule as review-run's own (sessionRequest), so the line and the later call agree: a session id alone is not a
 * record (a Host that sets none, a record file that is not there, no prompt of the user before this call).
 */
export function requestCaptured(worktree,options){return requestCapture(worktree,options).ok;}
/** requestCaptured with the reason when not: {ok, reason} (#2448: the next line says which prompt was not taken). */
export function requestCapture(worktree,{session=sessionEntries}={}){
 try{
  const stateDir=reviewStateDir(worktree),origin=stateDir?readOrigin(stateDir):null;
  if(!origin?.sessionId)return {ok:false,reason:null};
  const r=sessionRequest({origin,session:session({sessionId:origin.sessionId}),boundary:originBoundary(worktree,origin)});
  return r.ok?{ok:true,reason:null}:{ok:false,reason:r.kind==='unidentified'?r.reason:null};
 }catch{return {ok:false,reason:null};}
}
/**
 * A --request-file against the record. Where the start is identified, the file holds it in full (whitespace aside) or
 * the call stops as a mismatch (the sentences it lacks). Where it is not, the two cases stay apart: no record at all
 * (another Host) passes as unverified; a record without an identified start passes only when the file holds one of
 * the user's prompts in full, and says that this is all that was checked.
 */
export function originalCheck(original,identified,session){
 const text=flat(original);
 if(identified?.ok)return text.includes(flat(identified.start))?{ok:true}:{ok:false,kind:'mismatch',missing:sentences(identified.start).filter(s=>!text.includes(flat(s))).slice(0,3)};
 if(!session?.entries)return {ok:true,unverified:identified?.reason??session?.reason??'記録が無い'};
 // #2379: a short prompt (「ASCを最新にして」) passes only as the whole file, and only when the record holds no prompt of
 // MIN_TEXT characters: contained in a longer file it would let any text pass beside it (「はい」 is in many), and beside a
 // longer prompt a file of 「はい」 alone would drop the real request (independent review M1).
 const long=session.entries.filter(e=>norm(e.text).length>=MIN_TEXT);
 const held=long.length?long.some(e=>text.includes(flat(e.text))):session.entries.some(e=>Boolean(norm(e.text))&&text===flat(e.text));
 return held?{ok:true,unverified:`作業開始の発話を特定できない（${identified?.reason??'理由なし'}）。このsessionの利用者の発話の1つを全文で含むことだけ確かめた`}:{ok:false,kind:'unidentified',reason:identified?.reason??'理由なし'};
}

/** Every line of a test log that names a failure (node:test, TAP, jest, vitest, pytest, go), whole and once each. */
const failedLines=log=>[...new Set(String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim())
 .filter(l=>/^(?:✖|not ok\b|FAIL(?:ED)?\b|●|--- FAIL\b|×)/.test(l)&&!/^✖ failing tests:?$/.test(l)))];
/** Lines of a test log that name a failure, at most 5; the last lines if none. */
export function failedTests(log){
 const hits=failedLines(log);
 return hits.length?hits.slice(0,5).map(l=>oneLine(l,150)):String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(Boolean).slice(-2).map(l=>oneLine(l,150));
}
/** The count lines a runner prints at its end (node:test ℹ pass/fail, jest/vitest Tests:, pytest "N passed"), at most 4. */
export const countLines=log=>String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(l=>/^(?:ℹ (?:tests|pass|fail) \d+|# (?:tests|pass|fail) \d+|Tests?:\s+\d|.*\b\d+ (?:passed|failed)\b)/.test(l)).slice(-4).map(l=>oneLine(l,120));

/**
 * #2179 (x2179split: every parent ran the tests, read the result, and only in the next turn wrote test, commit and review,
 * because the review asked for the test counts): the verification runs inside this call. The project's declared
 * testCommand (light-path.json at the base), or the parent's --test-command when none is declared (#2179 design C:
 * risk-check runs no test, since only a docs-only change is light). Returns {ok, request (the lines for the request),
 * shown (a short line for the parent)} or {ok:false, message}.
 */
/**
 * #2179 (astra H4): what shows that the project has tests to run, read at HEAD from the tracked files (never run):
 * a `test` script of package.json other than npm's placeholder, a `test` target of a Makefile, or the files a test
 * runner needs (go.mod, Cargo.toml, pytest/tox settings). With any of them --no-test is refused: "nothing declared" is
 * not "nothing to verify". null when none is seen.
 */
export function testEvidence(worktree,head='HEAD'){
 const show=file=>{const r=gitRun(worktree,['show',`${head}:${file}`],{maxBuffer:4*1024*1024});return r.status===0?r.stdout:null;};
 // #2179 (astra A-H4): the tracked files are evidence too (a test file without a manifest), and a list that cannot be
 // read is not "no tests": --no-test is then refused as well.
 const listed=gitRun(worktree,['ls-tree','-r','--name-only','-z',head],{maxBuffer:64*1024*1024});
 if(listed.status!==0)return '追跡fileの一覧を読めないので、testが無いと確かめられない';
 const testFile=listed.stdout.split('\0').find(f=>f&&TRACKED_TEST.some(re=>re.test(f)));
 const pkg=show('package.json');
 if(pkg!==null){try{const t=JSON.parse(pkg)?.scripts?.test;if(typeof t==='string'&&t.trim()&&!/no test specified/i.test(t))return 'package.jsonのscripts.test';}catch{/* not JSON: no evidence from it */}}
 for(const name of ['Makefile','makefile','GNUmakefile']){const m=show(name);if(m!==null&&/^test\s*:/m.test(m))return `${name}のtestのtarget`;}
 for(const name of ['go.mod','Cargo.toml','pytest.ini','tox.ini'])if(show(name)!==null)return name;
 const py=show('pyproject.toml');if(py!==null&&/^\[tool\.pytest/m.test(py))return 'pyproject.tomlの[tool.pytest]';
 return testFile?`追跡されたtestのfile ${oneLine(testFile,80)}`:null;
}
const TRACKED_TEST=[/(^|\/)(tests?|__tests__|spec|specs)\/[^/]+\.[A-Za-z0-9]+$/i,/(^|\/)test_[^/]+\.[A-Za-z0-9]+$|_test\.[^/]+$|\.(test|spec)\.[^/]+$/i];
/**
 * #2179 (astra A-H4, B-M2): a --test-command whose exit status is not the test's own: an operator outside quotes that
 * hides or replaces a failure (`||`, `;`, a pipe, `&`, a line break, a command substitution, `!`). `&&` and redirections
 * stay: with them a failure is still the command's exit status. Returns the operator, or null.
 */
export function maskedFailure(command){
 const s=String(command);let q=null;
 if(/^\s*!/.test(s))return '!';
 for(let i=0;i<s.length;i++){
  const c=s[i];
  if(q==="'"){if(c==="'")q=null;continue;}
  if(c==='\\'){i++;continue;}
  if(c==='`')return '`';
  if(c==='$'&&s[i+1]==='(')return '$(';
  if(q==='"'){if(c==='"')q=null;continue;}
  if(c==="'"||c==='"'){q=c;continue;}
  if(c==='\n'||c==='\r')return '改行';
  if(c===';')return ';';
  if(c==='|')return s[i+1]==='|'?'||':'|';
  if(c==='&'){if(s[i+1]==='&'){i++;continue;}if(s[i-1]==='>'||s[i+1]==='>')continue;return '&';}
 }
 return null;
}
/** A --test-command that verifies nothing (`true`, `:`, `exit 0`, an echo alone): its exit 0 is not a passed verification. */
export const noopTest=command=>String(command).split(/&&|\|\||;|\n/).map(x=>x.trim()).filter(Boolean).every(x=>/^(?:true|:|exit(?:\s+0)?|echo(?:\s.*)?|printf(?:\s.*)?)$/.test(x));
/**
 * #2179 (astra H3): a --test-command is a shell command the parent chose, run by this CLI and not by the Bash tool, so the
 * PreToolUse guards never saw it (a merge they deny, an external change they ask about). It gets the same judgement here
 * (toolDecision of src/edit-context.mjs, as for a Bash call in the worktree). Nobody can confirm inside the CLI, so an
 * ask is a refusal too. Returns the line of the stop, or null.
 */
export function testCommandStop(command,worktree,decide=defaultToolDecision){
 const d=startedCommandDecision(command,worktree,decide);
 if(!d)return null;
 return `ASC review-run: この検証の命令は実行しない。Bashで実行すればASCのguardが${d.decision==='deny'?'拒否する':'利用者の確認を求める'}命令である（${oneLine(d.reason,200)}）。ASCが起動する検証では利用者に確かめられないので、起動する前に止めた。検証の命令でmerge・外部への変更・削除等は行えない。Reviewerを起動していない。${Array.isArray(command)?'.agent-skill-chain/light-path.jsonのtestCommandを、testだけを実行する命令にする（外部への操作は、利用者がBashで確かめて実行する）。':'testだけを実行する命令を--test-commandに渡す（projectのtestは.agent-skill-chain/light-path.jsonのtestCommandに宣言できる）。'}`;
}
/** Whether a verification ran the declared test at `head` that `headConfig` (HEAD's light-path.json) declares. */
export const ranDeclared=(verification,head,headConfig)=>Boolean(verification?.ok&&!verification.unrun&&verification.source==='declared'
 &&verification.head===head&&Array.isArray(verification.command)&&JSON.stringify(headConfig?.testCommand)===JSON.stringify(verification.command));
export function runVerification({worktree,base,head,o,config=localConfig(worktree,base),run=spawnSync,decide,platform=process.platform}){
 const declared=hasTestCommand(config)?config.testCommand:null;
 if(!declared&&o.testCommand===undefined){
  if(o.noTest!==undefined){
   const evidence=testEvidence(worktree,head);
   if(evidence)return {ok:false,message:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いたレビューは作らない。Reviewerを起動していない。--no-testを外し、--test-command '<testの命令>'を付ける（.agent-skill-chain/light-path.jsonにtestCommandを宣言すれば以後は要らない）。`};
  }
  if(o.noTest!==undefined)return {ok:true,unrun:true,request:[`検証は未実行（親の理由: ${oneLine(o.noTest,300)}）。Reviewerは検証の結果を未確認として扱う。`],shown:'ASC review-run: 検証は未実行（--no-test）。'};
  return {ok:false,message:`ASC review-run: projectの必須の検証を命令の中で実行する（review.md：HEADで必須の検証を通してからレビューする）。.agent-skill-chain/light-path.jsonにtestCommandが無いので、--test-command '<testの命令>'を付ける（検証が無いprojectなら--no-test '<理由>'）。Reviewerを起動していない。`};
 }
 // The declared argv is judged as a given command is (it too runs here and not through the Bash tool).
 {const refused=declared?testCommandStop(declared,worktree,decide):givenTestStop(o.testCommand,worktree,decide);if(refused)return {ok:false,message:refused};}
 const x=execTest({worktree,declared,command:o.testCommand,run,platform});
 const failure=testFailure(x,FIX_AND_CHAIN);if(failure)return {ok:false,message:failure};
 const after=git(worktree,['rev-parse','HEAD']),status=git(worktree,['status','--porcelain']);
 if(after!==head||status===null||status!=='')return {ok:false,message:`ASC review-run: test（${oneLine(x.shown,160)}）の実行でworktreeかHEADが変わった。Reviewerを起動していない。testが書いた変更を確かめ、戻すかcommitしてから同じ命令を実行する。log: ${x.logFile}`};
 return testPassed(x,`HEAD ${head}で実行`,{head,command:declared??o.testCommand});
}
/** #2179: the checks of a --test-command before it runs (a masked failure, a command that verifies nothing, a guard's stop): the line of the stop, or null. */
function givenTestStop(command,worktree,decide){
 const masked=maskedFailure(command);
 if(masked)return `ASC review-run: --test-command（${oneLine(command,80)}）は「${masked}」を含み、testの失敗が命令の終了値に出ない形になり得るので、検証として実行しない。Reviewerを起動していない。testだけを実行する命令（\`&&\`での連結と出力の向け先は使える）を渡す。`;
 if(noopTest(command))return `ASC review-run: --test-command（${oneLine(command,80)}）は何も検証しない命令なので、検証の成功として扱わない。Reviewerを起動していない。projectのtestを実行する命令を渡す（testが無いprojectなら--no-test '<理由>'）。`;
 return testCommandStop(command,worktree,decide);
}
/** Runs the declared argv (no shell) or the parent's command (a shell) in the worktree, its output to a log outside it. */
function execTest({worktree,declared,command,convention=false,run=spawnSync,platform=process.platform}){
 const shown=declared?declared.map(x=>shellArg(x)).join(' '):command;
 const dir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-review-run-test-'))),logFile=path.join(dir,'test.log'),fd=fs.openSync(logFile,'w',0o600);
 const io={cwd:worktree,stdio:['ignore',fd,fd],timeout:TEST_TIMEOUT_MS};
 let t;const started=Date.now();
 try{
  t=declared?run(declared[0],declared.slice(1),io):run(command,{...io,shell:true});
  // #2179 (astra A-M8): on Windows `npm` is npm.cmd, which starts only through a shell; the declared words are then run
  // through it (as a --test-command is), so a command that cannot start there is not taken for a failing test.
  if(declared&&t.error&&['ENOENT','EINVAL'].includes(t.error.code)&&platform==='win32')t=run(declared.map(x=>/^[\w./:=@\\-]+$/.test(x)?x:`"${x.replaceAll('"','""')}"`).join(' '),{...io,shell:true});
 }finally{fs.closeSync(fd);}
 let log='';try{log=fs.readFileSync(logFile,'utf8');}catch{/* no output */}
 return {t,log,logFile,counts:countLines(log),shown,declared:Boolean(declared),convention,elapsedMs:Date.now()-started};
}
/**
 * #2421 (PR #2409: five commits in a row stopped on a test command cut at the time limit, with no failed test): the test
 * files node:test reports as running when it was stopped (the lines under "Interrupted while running:", the location
 * dropped: a trailing "(<path>:<line>:<col>)", so a name that has brackets of its own keeps them), all of them and whole
 * (CodeRabbit on #2423: the caller matches them against the failed lines and cuts only what it shows). A runner that
 * prints no such section gives none.
 */
export function interruptedTests(log){
 const lines=String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim());
 const at=lines.indexOf('Interrupted while running:');if(at<0)return [];
 const names=[];
 for(const line of lines.slice(at+1)){if(!line)continue;if(!/^⚠\s+/.test(line))break;const item=line.replace(/^⚠\s+/,'');
  // node:test prints the file and then its own location "(<file>:<line>:<col>)"; a location without brackets is the fallback.
  names.push((/^(.+?)\s+\(\1:\d+:\d+\)$/.exec(item)??/^(.+?)\s+\([^()]*:\d+:\d+\)$/.exec(item)??[item,item])[1]);}
 return [...new Set(names)];
}
const minutesSeconds=ms=>`${Math.floor(ms/60000)}分${Math.floor(ms%60000/1000)}秒`;
/** The last line of the log that reports a test (✔ ✖ ok not ok PASS FAIL), or null: where a cut run had got to. */
const lastProgress=log=>String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(l=>/^(?:✔|✖|ok\b|not ok\b|PASS\b|FAIL\b)/.test(l)).at(-1)??null;
/** The line of a test that could not start or failed (`then`: what the parent does next), or null when it passed. */
function testFailure(x,then){
 const {t}=x;
 if(t.error&&['ENOENT','EINVAL','EACCES'].includes(t.error.code))return `ASC review-run: test（${oneLine(x.shown,160)}）を起動できない（${oneLine(t.error.message,120)}）。testの失敗ではない。Reviewerを起動していない。命令が見つかるようにして（依存の導入・PATH）同じ命令を実行する。log: ${x.logFile}`;
 // #2421: a test cut at the limit is no failed test: the time-out, the files still running and the elapsed time come first,
 // and only the tests that failed before it are named as failed (node:test also lists the interrupted file as failing).
 if(t.error?.code==='ETIMEDOUT'){
  // (CodeRabbit on #2423) Every interrupted file is matched against every whole failed line; only what is shown is cut to 5.
  const running=interruptedTests(x.log);
  const cut=l=>{const rest=l.replace(/^✖\s+/,'');return running.some(n=>rest===n||rest.startsWith(`${n} (`));};
  const failed=failedLines(x.log).filter(l=>!cut(l)).slice(0,5).map(l=>oneLine(l,150));
  const shownRunning=running.slice(0,5).map(n=>oneLine(n,150)).join(' / ')+(running.length>5?` ほか${running.length-5}件`:'');
  // A declared testCommand runs before --test-command (runVerification), so the way to narrow it is the declaration; the
  // convention test is the base's testConventionCommand, which neither of them changes (CodeRabbit on #2423).
  const narrow=x.convention?'baseの.agent-skill-chain/light-path.jsonのtestConventionCommandを見直して（規約の試験はtestCommandと--test-commandでは変わらない）':x.declared?'.agent-skill-chain/light-path.jsonのtestCommandを見直して（宣言があると--test-commandは使われない）':'--test-commandで対象を絞って';
  return `ASC review-run: test（${oneLine(x.shown,160)}）が時間切れで打ち切られた（上限${minutesSeconds(TEST_TIMEOUT_MS)}、経過${minutesSeconds(x.elapsedMs??TEST_TIMEOUT_MS)}）。時間切れだったfile: ${running.length?shownRunning:`（runnerが示さない。最後に終わった試験: ${oneLine(lastProgress(x.log)??'なし',150)}）`}。打ち切りの前に失敗した試験: ${failed.join(' / ')||'なし'}。Reviewerを起動していない。時間のかかる試験fileを速くするか、${narrow}同じ命令を実行する。log: ${x.logFile}`;
 }
 if(t.error||t.status!==0)return `ASC review-run: test（${oneLine(x.shown,160)}）が失敗した（${t.error?oneLine(t.error.message,120):`exit ${t.status??t.signal}`}）。Reviewerを起動していない。落ちたtest: ${failedTests(x.log).join(' / ')||'（logを読む）'}。${then}。log: ${x.logFile}`;
 return null;
}
/** The verification of a passed run (`where`: at what it ran, for the request). */
// (CodeRabbit on #2313) `extra`: {head, command}, what ran at which HEAD (for the completion's record of the test).
function testPassed(x,where,extra={}){
 const summary=x.counts.length?x.counts.join('、'):'件数の行なし';
 // #2179 (astra A-H4: `node -v` exits 0): a command the parent chose whose output shows no count of tests is not reported
 // as a passed verification. It is not refused either (a runner may print no counts): the Reviewer gets it as unconfirmed.
 if(!x.declared&&!x.counts.length)return {ok:true,source:'given',...extra,unrun:true,unrunWhy:NO_EVIDENCE,request:[`\`${x.shown}\`（親が--test-commandで指定）をASCが${where}：exit 0だが、出力にtestの件数の行が無く、testが走った証拠が無い。検証の結果は未確認として扱う（log: ${x.logFile}）`],shown:`ASC review-run: test（${oneLine(x.shown,120)}）はexit 0だが、出力にtestの件数の行が無い。検証の成功として扱わず、Reviewerへ未確認と伝える。`};
 return {ok:true,source:x.declared?'declared':'given',...extra,request:[`\`${x.shown}\`（${x.declared?'.agent-skill-chain/light-path.jsonのtestCommand':'親が--test-commandで指定'}）をASCが${where}：成功（exit 0。${summary}。log: ${x.logFile}）`],shown:`ASC review-run: test 成功（${oneLine(x.shown,120)}。${summary}）。`};
}

/**
 * #2179 (x2179h): the tree `git add -A` would commit from the working directory now, written through a copy of the
 * worktree's index (the real index is not touched), or null. Taken before and after the test, and compared with the
 * commit's tree, so the commit holds exactly what the test ran on.
 */
export function worktreeTree(worktree){
 const index=gitPath(worktree,['rev-parse','--path-format=absolute','--git-path','index']);
 if(!index)return null;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-review-run-index-')),copy=path.join(dir,'index');
 try{
  if(fs.existsSync(index))fs.copyFileSync(index,copy);
  const env={...gitEnv(),GIT_INDEX_FILE:copy},run=args=>spawnSync('git',['-C',worktree,...args],{encoding:'utf8',timeout:120000,env,maxBuffer:16*1024*1024});
  if(run(['add','-A']).status!==0)return null;
  const tree=run(['write-tree']);
  return tree.status===0&&/^[0-9a-f]{40,64}$/.test(tree.stdout.trim())?tree.stdout.trim():null;
 }catch{return null;}finally{fs.rmSync(dir,{recursive:true,force:true});}
}
/**
 * #2179 (x2179h): the test the review of the next call would run on `tree` (runVerification for a first review; for a
 * re-check the one host-session's gate runs at the new HEAD, else the base's or the chain's), read from that tree.
 * Returns {plan} (null: no test to run before the commit, a light docs-only change or --no-test) or {stop: line}.
 */
export function testPlan(args){
 const p=mainTestPlan(args);
 if(p.stop||!p.plan)return p;
 const c=conventionPlan(args);
 return c.stop?c:c.argv?{plan:{...p.plan,conventions:c.argv}}:p;
}
/**
 * #2413 (PR #2409: a new test that broke a rule every test file follows, test/test_temp_dir.mjs, passed the test the
 * parent chose before the commit and failed first in CI): the base's light-path.json may declare testConventionCommand
 * (an argv, as testCommand), the tests of the rules every test file follows. It is added to the plan when the change
 * (merge-base(base, HEAD) to the tested tree, the same before and after the commit) touches the test area; a diff that
 * cannot be read counts as touching it. Read at the base only, as testCommand: the change cannot declare or drop it for
 * itself. When the change touches the test area, a declaration that is not such an argv, or a light-path.json that cannot
 * be read (a declaration that cannot be seen is not "none"; review r0-Q1), stops. Returns {argv}, {} or {stop}.
 */
function conventionPlan({worktree,base,tree}){
 const c=localConfig(worktree,base);
 if(!c||(!c.invalid&&c.testConventionCommand===undefined))return {};
 let touched=true;try{touched=changesTests(worktree,base,tree);}catch{/* unreadable: run the conventions */}
 if(!touched)return {};
 const fix='testしていない。commitしていない。Reviewerを起動していない。baseの宣言を直すか、宣言を消す。';
 if(c.invalid)return {stop:`ASC review-run: baseの.agent-skill-chain/light-path.jsonを読めない（JSONのobjectでない等）ので、試験fileを変えた変更に要る規約の試験（testConventionCommand）の宣言を確かめられない。${fix}`};
 if(!hasTestCommand({testCommand:c.testConventionCommand}))return {stop:`ASC review-run: baseの.agent-skill-chain/light-path.jsonのtestConventionCommandが、空でない文字列の配列（argv）でない。${fix}`};
 return {argv:c.testConventionCommand};
}
function mainTestPlan({worktree,base,o,recheck,bound,tree,forced=false}){
 const declaredAt=ref=>{const c=localConfig(worktree,ref);return hasTestCommand(c)?c.testCommand:null;};
 if(recheck){
  const atTree=declaredAt(tree),atBase=atTree?null:declaredAt(base),stored=typeof bound?.test==='string'&&bound.test?bound.test:null;
  const plan=atTree?{declared:atTree,gate:true}:atBase?{declared:atBase}:(stored??o.testCommand)!==undefined&&(stored??o.testCommand)!==null?{command:stored??o.testCommand}:null;
  // #2442 (CodeRabbit on 686238ae5): a chain with no binding and no declaration has no test of its own: the commit
  // waits for --test-command (or --no-test), as the re-check after it does.
  // A --no-test there is taken only where the project has no test, as for a first review (independent review 006 M1).
  if(!plan&&!bound&&o.noTest!==undefined){const evidence=testEvidence(worktree,tree);if(evidence)return {stop:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いた再確認は作らない。commitしていない。Reviewerを起動していない。--no-testを外し、--test-command '<testの命令>'を付ける。`};}
  if(!plan&&!bound&&o.noTest===undefined)return {stop:`ASC review-run: この鎖には検証の命令の記録が無く（初回をreview-runが始めていない）、HEADにもbaseにもtestの宣言が無い。検証せずにcommit・再確認しない。commitしていない。Reviewerを起動していない。--test-command '<testの命令>'（検証が無いprojectなら--no-test '<理由>'）を付けて同じ命令を実行する。`};
  if(!plan&&bound?.verification==='unrun'){const evidence=testEvidence(worktree,tree);if(evidence)return {stop:`ASC review-run: この鎖は検証なしで始まったが、今の変更にはtestがある（${evidence}）。検証せずにcommit・再確認しない。commitしていない。Reviewerを起動していない。--test-command '<testの命令>'を付けて同じ命令を実行する。`};}
  return {plan};
 }
 // A docs-only change risk-check takes light: it runs no test and no review, so none is required or run before its
 // commit either. A docs-only change that goes normal is verified at HEAD, so its test runs here, before the commit.
 // (CodeRabbit 5th on cddaf73c3) Not when the call after the commit cannot take light (forced: a --restart after a
 // record is a full first review): its test runs here, so a failure stops before the commit, not after it.
 if(!forced&&docsOnlyLight(worktree,base,tree))return {plan:null};
 const atBase=declaredAt(base);
 if(atBase)return {plan:{declared:atBase}};
 if(o.testCommand!==undefined)return {plan:{command:o.testCommand}};
 if(o.noTest!==undefined){const evidence=testEvidence(worktree,tree);if(evidence)return {stop:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いたレビューは作らない。commitしていない。Reviewerを起動していない。--no-testを外し、--test-command '<testの命令>'を付ける（.agent-skill-chain/light-path.jsonにtestCommandを宣言すれば以後は要らない）。`};return {plan:null};}
 return {stop:`ASC review-run: projectの必須の検証をcommitの前に実行する。.agent-skill-chain/light-path.jsonにtestCommandが無いので、--test-command '<testの命令>'を付ける（検証が無いprojectなら--no-test '<理由>'）。commitしていない。Reviewerを起動していない。`};
}
/**
 * #2326: a commit on the default or merge-target branch is refused (the chain's --pre-commit, before its test):
 * a detached HEAD, `main`, `master`, the base's branch, and each remote's default branch. Returns the stop line or null.
 */
export function commitBranchStop(worktree,base){
 let branch=null;try{branch=currentBranch(worktree);}catch{/* An unknown branch cannot be committed. */}
 if(!branch)return 'ASC review-run: このworktreeのHEADはbranchでない（detached）ので、commitしない。testしていない。commitしていない。Reviewerを起動していない。作業のbranchへ切り替えてから同じ命令を実行する（無ければworktree-createで専用のworktreeを作る）。';
 const remoteResult=gitRun(worktree,['remote']);
 if(remoteResult.status!==0)return 'ASC review-run: リモート名を確認できないためcommitしない。Gitの設定を確認する。';
 const remotes=gitPathOutput(remoteResult.stdout).split('\n').filter(Boolean).sort((a,b)=>b.length-a.length);
 const local=ref=>{
  const full=String(ref??'');
  if(full.startsWith('refs/heads/'))return [full.slice('refs/heads/'.length)];
  const remoteRef=full.replace(/^refs\/remotes\//,'');
  const matches=remotes.filter(name=>remoteRef.startsWith(`${name}/`));
  return matches.length?matches.map(remote=>remoteRef.slice(remote.length+1)):[remoteRef];
 };
 const resolved=gitRun(worktree,['rev-parse','--symbolic-full-name','--verify',base]);
 const resolvedRef=resolved.status===0?gitPathOutput(resolved.stdout):'';
 const named=new Set(['main','master',...local(resolvedRef||base)]);
 if(!resolvedRef&&!String(base).startsWith('refs/'))named.add(base);
 for(const m of remotes){
  const result=gitRun(worktree,['symbolic-ref',`refs/remotes/${m}/HEAD`]);
  if(result.status===0){const full=gitPathOutput(result.stdout),prefix=`refs/remotes/${m}/`;
   if(full.startsWith(prefix))named.add(full.slice(prefix.length));
   for(const candidate of local(full))named.add(candidate);
  }
  else if(result.status!==1){
   const exists=gitRun(worktree,['show-ref','--verify','--quiet',`refs/remotes/${m}/HEAD`]);
   if(result.status!==128||exists.status!==1||!String(result.stderr??'').includes('not a symbolic ref'))return 'ASC review-run: リモートの既定branchを確認できないためcommitしない。';
  }
 }
 if(!named.has(branch))return null;
 return `ASC review-run: このworktreeのbranch（${branch}）は既定のbranchかマージ先（base ${base}）なので、commitしない。testしていない。commitしていない。Reviewerを起動していない。worktree-createで専用のworktree（branch <type>/<Issue>-<slug>）を作り、変更をそこへ移してから実行する。`;
}
export const PRE_COMMIT_FILE='pre-commit.json',PRE_COMMIT_SCHEMA='asc-review-pre-commit/v1';
/**
 * #2179 (x2179i): the step of --pre-commit. It commits nothing: the Host's `git -C <wt> add -A && git -C <wt> commit` after
 * it in the same Bash call does (the Host judges that commit like every other command of its own). With changes: the test the next review-run
 * would run (testPlan), on the working tree; a failure or a test that changed the tree stops (exit 2, so the && chain
 * ends before the commit). A passed test is recorded (PRE_COMMIT_FILE: the tree, the plan, the chain it belongs to), so
 * the review-run after the commit does not run it again when HEAD holds that tree. Without changes: a stop as well (`git
 * commit` would fail with nothing to commit and end the chain): with a High or Medium open at the same HEAD the fix did
 * not reach the tree; else the command without the commit is named. The shell's directory does not matter (#2326: the
 * chain's git names the worktree with -C; the hook refuses a git add or commit after --pre-commit that does not,
 * commitChainDecision of src/edit-context.mjs). A commit on the default or merge-target branch is refused first (commitBranchStop).
 * With changes, the design warnings (src/design-warnings.mjs; warn replaces them in a test) come first and stop nothing.
 * Returns {stop, lines} or {lines, record}.
 */
export async function preCommitStep({worktree,base,o,recheck,bound,last,decide,run,cmd,forced=false,warn,emitDesign}){
 const lines=[],stop=line=>({stop:true,lines:[...lines,line]});
 const top=gitPath(worktree,['rev-parse','--show-toplevel']);
 if(!top)return stop('ASC review-run: worktreeのrootを読めない。testしていない。commitしていない。Reviewerを起動していない。');
 const branchStop=commitBranchStop(worktree,base);
 if(branchStop)return stop(branchStop);
 const status=git(worktree,['status','--porcelain']);
 if(status===null)return stop('ASC review-run: worktreeの状態を読めない。testしていない。commitしていない。Reviewerを起動していない。');
 if(status===''){
  const v=last?.status.review.verdict;
  if(v&&v.high+v.medium>0&&last.status.targetHead===git(worktree,['rev-parse','HEAD']))return stop(`ASC review-run: commitする変更が無い。前回のレビュー（${last.outputDir}）のHigh ${v.high}件・Medium ${v.medium}件が未解決のまま、HEADも変わっていない。編集の命令が失敗していないか確かめ（\`;\`で続けた命令の失敗はこの命令を止めない）、直してから同じ命令を実行する。Reviewerを起動していない。`);
  return stop(`ASC review-run: commitする変更が無い（続くgit commitは失敗する）ので、ここで止めた。HEADをそのままレビューするなら、commitせずに次を実行する: ${cmd('retry')}`);
 }
 const tree=worktreeTree(worktree);
 if(!tree)return stop('ASC review-run: 作業treeの内容を読めない（git add -Aを一時のindexで実行できない）。testしていない。commitしていない。Reviewerを起動していない。');
 // #2348: the machine checks of the design (a regular expression of square time, a cycle of relative imports) and the
 // line that asks for the answers to the design questions: warnings only, before the test, so a failed test shows them too.
 try{
  const warningBase=recheck&&last?.status?.targetHead?last.status.targetHead:base;
  const warnings=(warn??designWarnings)(top,warningBase,designGit);
  // The CLI emits them before the synchronous test; callers without a stream retain the same returned lines.
  if(emitDesign){try{await emitDesign(warnings);}catch{lines.push(...warnings);}}
  else lines.push(...warnings);
 }catch{/* a warning never stops the chain */}
 const p=testPlan({worktree,base,o,recheck,bound,tree,forced});
 if(p.stop)return stop(p.stop);
 const plan=p.plan;
 if(!plan){lines.push('ASC review-run: commitの前に実行するtestは無い（risk-checkが軽い道とする文書だけの変更、または--no-test）。続けてcommitし、review-runが判定する。');return {lines,record:null};}
 {const refused=plan.command!==undefined?givenTestStop(plan.command,worktree,decide):plan.declared?testCommandStop(plan.declared,worktree,decide):null;if(refused)return stop(refused.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));}
 // #2413: the declared tests of the rules every test file follows run first (they are few and fail fast).
 if(plan.conventions){
  const refused=testCommandStop(plan.conventions,worktree,decide);if(refused)return stop(refused.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  const cx=execTest({worktree,declared:plan.conventions,convention:true,run});
  const failed=testFailure(cx,'試験fileが従う規約（baseのlight-path.jsonのtestConventionCommand）の試験である。直して同じ命令を実行する');
  if(failed)return stop(failed.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  lines.push(testPassed(cx,'').shown.replace('ASC review-run: test ','ASC review-run: commitの前の規約のtest（試験fileを変えたので実行） '));
 }
 const x=execTest({worktree,declared:plan.declared,command:plan.command,run});
 const failure=testFailure(x,'直して同じ命令を実行する');
 if(failure)return stop(failure.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
 // CodeRabbit on #2335: a test that switched the branch (same HEAD, same tree) would leave the commit on another branch.
 const branchAfter=commitBranchStop(worktree,base);
 if(branchAfter)return stop(branchAfter.replace('testしていない。',`testの後に確かめた（log: ${x.logFile}）。`));
 if(worktreeTree(worktree)!==tree)return stop(`ASC review-run: test（${oneLine(x.shown,160)}）の実行で作業treeの内容が変わった。testした内容とcommitする内容が違うので止めた。commitしていない。Reviewerを起動していない。testが書いた変更を確かめ、戻してから同じ命令を実行する。log: ${x.logFile}`);
 lines.push(`${testPassed(x,'').shown.replace('ASC review-run: test ','ASC review-run: commitの前のtest ')}続くgit commitの後のreview-runは、HEADがこの内容ならtestを繰り返さない。`);
 return {lines,record:{schema:PRE_COMMIT_SCHEMA,tree,base,chain:last?.outputDir??null,plan,x:{shown:x.shown,counts:x.counts,declared:x.declared,logFile:x.logFile}}};
}
/**
 * #2179 (x2179i): the test --pre-commit ran, for the review-run after the commit: {x, tree, gate, head, command} when HEAD
 * holds the tested tree, the working tree is clean, and the base, the chain and the test this call would run are the
 * recorded ones; else null (the review's own verification runs at HEAD).
 */
export function preCommitTested({stateDir,worktree,base,o,recheck,bound,last,forced=false}){
 const record=readJson(path.join(stateDir,PRE_COMMIT_FILE));
 if(record?.schema!==PRE_COMMIT_SCHEMA||!record.plan||!record.x)return null;
 const head=git(worktree,['rev-parse','HEAD']),tree=git(worktree,['rev-parse','HEAD^{tree}']);
 if(!head||tree!==record.tree||record.base!==base||record.chain!==(last?.outputDir??null)||git(worktree,['status','--porcelain'])!=='')return null;
 const p=testPlan({worktree,base,o,recheck,bound,tree,forced});
 if(p.stop||JSON.stringify(p.plan)!==JSON.stringify(record.plan))return null;
 return {x:record.x,tree,gate:Boolean(record.plan.gate),head,command:record.plan.declared??null};
}

/** The Issue a start prompt points at when it says little else (the reference and fewer than REFERENCE_ONLY other
 * characters): its number, or null (no reference, several, or a prompt that carries a request of its own). */
const REFERENCE_ONLY=60;
const unreferenced=text=>norm(String(text).replace(/https?:\/\/\S+|[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}#[1-9]\d{0,9}\b|(?:#|\/issues\/)[1-9]\d{0,9}\b|\bissue\b/gi,''));
export function issueReference(start){
 const refs=[...String(start).matchAll(/(?:#|\/issues\/)([1-9]\d{0,9})\b/g)].map(m=>m[1]),numbers=[...new Set(refs)];
 if(numbers.length!==1)return null;
 return [...unreferenced(start)].length<REFERENCE_ONLY?numbers[0]:null;
}
/** #2179 (CodeRabbit on #2313): a text that carries a request of its own beside a start that only points at an Issue: at
 * least MIN_TEXT characters once the references are taken out (「こんにちは」「はい、進めて」 do not). */
export const ownRequest=text=>[...unreferenced(text)].length>=MIN_TEXT;
/** (CodeRabbit 3rd on 970122229) The heading under which a parent without gh writes the Issue's body into the file. */
export const BODY_HEADING=number=>`## Issue #${number} の本文`;
/**
 * The Issue references of a text, in order: {text, number, repository}. repository is null for #N (no repository named:
 * the worktree's), {host:null, repo} for owner/repo#N (the same host), {host, repo} for a URL …/owner/repo/issues/N, and
 * false where a repository is named in a form not read here (a URL inside another, a path before #N, …/issues/N with
 * no host): such a reference is never taken for the worktree's.
 */
// Every part has a bound (a name, a host, user information, what comes before #N): no run of characters with no space
// is read again from each position (linear time).
const ISSUE_REF=/(\S{0,256}?)(?:(#)|\/issues\/)([1-9]\d{0,9})\b/g,NAME='[A-Za-z0-9_.-]{1,100}';
const OWNER_REPO=new RegExp(`(?:^|[^A-Za-z0-9_./-])(${NAME})\\/(${NAME})$`),ISSUE_URL=new RegExp(`^(?:https?:\\/\\/)?(?:[^@\\s/]+@)?([A-Za-z0-9][A-Za-z0-9.-]*)(:\\d+)?\\/(${NAME})\\/(${NAME})$`,'i');
const namedRepository=(before,hash)=>{
 if(hash){if(!before.includes('/'))return null;const m=OWNER_REPO.exec(before);return m?{host:null,repo:`${m[1]}/${m[2]}`}:false;}
 const scheme=before.search(/https?:\/\//i),url=scheme>=0?before.slice(scheme):before.replace(/^[^A-Za-z0-9]+/,'');
 // A URL with a port names a service the worktree's host and repository cannot be matched against (false).
 const m=ISSUE_URL.exec(url);return m&&m[1].includes('.')&&!m[2]?{host:m[1].toLowerCase(),repo:`${m[3]}/${m[4]}`}:false;
};
export const issueRefs=text=>[...String(text).matchAll(ISSUE_REF)].map(m=>({text:m[0],number:m[3],repository:namedRepository(m[1],Boolean(m[2]))}));
const bareHost=host=>String(host).toLowerCase().replace(/^www\./,'');
/** Whether a repository a reference names (issueRefs) is `own` ({host, repo} of the worktree); null names none (#N). */
export const sameRepository=(named,own)=>named===null||Boolean(named&&own?.repo&&named.repo.toLowerCase()===String(own.repo).toLowerCase()&&(named.host===null||bareHost(named.host)===bareHost(own.host)));
/** Whether a text names Issue `number` of the worktree's repository `own` (#N, or owner/repo#N or a URL of `own`; with no
 * `own`, only #N): a reference to another repository's Issue of the same number is not this one. */
export const mentionsIssue=(text,number,own=null)=>issueRefs(text).some(r=>r.number===String(number)&&sameRepository(r.repository,own));
/** Why a start that points at Issue `number` cannot be read as the worktree's Issue: a reference that names another
 * repository, or a repository named where the worktree's cannot be told (repository() throws). null when every reference
 * to `number` is the worktree's. */
/** A location-like word is ambiguous prose, never a repository identity. */
export const repositoryAmbiguous=text=>String(text).includes('/')||String(text).includes('@');
// The text of a reference as shown in a reason: one with an @ (user information) is not shown.
const refShown=text=>/@/.test(String(text))?'（user情報を含み得るので省略）':oneLine(text,120);
export function foreignIssue(start,number,repository){
 const named=issueRefs(start).filter(r=>r.number===String(number)&&r.repository!==null);
 if(!named.length)return null;
 let own;try{own=repository();}catch(error){return `「${refShown(named[0].text)}」 names a repository, and ${oneLine(error?.message,200)}`;}
 const other=named.find(r=>!sameRepository(r.repository,own));
 return other?`「${refShown(other.text)}」 is an Issue of another repository, not of the worktree's repository ${own.host}/${own.repo}; Issue #${number} of the worktree's repository is not read in its place`:null;
}
/** #2179: the one sentence for an Issue that was named and not read, where the request of the record carries the review. */
export const issueUnreadNote=(number,reason)=>`Issue #${number} は読めなかった（${reason}）。会話の原文で依頼した。`;
const bullets=(items,none)=>items.length?items.map(x=>`- ${x}`).join('\n'):none;
/** #2348 (review M4): the design warnings of the change at HEAD (designWarnings; the same check --pre-commit printed),
 * for the Reviewer to judge against the parent's answers (--uncertain '設計: …'). */
export const DESIGN_HEADING='## 設計の警告（ASCがHEADの変更に実行した機械検査。止めない。設計の問いへの答えと警告を残す理由は、親が上の不確実な点に「設計:」で書く）';
const designLines=(worktree,base,warn)=>{try{return (warn??designWarnings)(worktree,base,designGit).filter(l=>l!==DESIGN_QUESTION);}catch{return [];}};
// #2348: the current full-PR observation accompanies the verified review record, separately from the cumulative prompt.
// A sidecar is advisory; it cannot change a verdict or supply merge evidence. Missing or nonmatching data is unknown.
export const DESIGN_SNAPSHOT_FILE='design-warnings.json';
// v2 uses the established source and regular expression parsers. v1 observations cannot establish disappearance.
const DESIGN_SNAPSHOT_SCHEMA='asc-design-warning-snapshot/v2',DESIGN_SNAPSHOT_MAX=128*1024;
const unknownDesign=lines=>({lines,items:[],complete:false});
function reviewDesignScopes(worktree,base,previousHead,warn){
 try{
  const top=gitPath(worktree,['rev-parse','--show-toplevel']);
  if(!top||typeof base!=='string'||!base)throw Error('root or base unavailable');
  if(warn){const current=unknownDesign(designLines(top,base,warn));return {current,correction:previousHead?unknownDesign(designLines(top,previousHead,warn)):current};}
  return designWarningScopes(top,base,previousHead,designGit);
 }catch{const unavailable=unknownDesign(['ASC review-run: 設計の警告の検査をしていない（worktreeと差分を確かめられない）。止めない。']);return {current:unavailable,correction:unavailable};}
}
const snapshotHashes=run=>Array.isArray(run?.statusHashes)&&run.statusHashes.length?[...run.statusHashes].sort():null;
function validWarningItems(items){return Array.isArray(items)&&items.length<=WARN_MAX&&items.every(item=>item&&typeof item.key==='string'&&/^[a-f0-9]{64}$/.test(item.key)&&typeof item.line==='string'&&item.line.startsWith('- ')&&!/[\r\n]/.test(item.line));}
export function priorDesignSnapshot(run,base){
 if(!run||!snapshotHashes(run))return null;
 try{
  const file=path.join(run.dir,DESIGN_SNAPSHOT_FILE),st=fs.lstatSync(file);
  if(!st.isFile()||st.size>DESIGN_SNAPSHOT_MAX)return null;
  const {digest,...record}=JSON.parse(fs.readFileSync(file,'utf8'));
  if(digest!==sha256Of(JSON.stringify(record))||record.schema!==DESIGN_SNAPSHOT_SCHEMA||record.head!==run.status.targetHead||record.base!==base||JSON.stringify(record.statusHashes)!==JSON.stringify(snapshotHashes(run))||typeof record.complete!=='boolean'||!validWarningItems(record.items))return null;
  return {items:record.items,complete:record.complete};
 }catch{return null;}
}
function retainDesignSnapshot(run,base,scope){
 const statusHashes=snapshotHashes(run);
 if(!statusHashes)return;
 const valid=validWarningItems(scope.items),record={schema:DESIGN_SNAPSHOT_SCHEMA,head:run.status.targetHead,base,statusHashes,complete:valid&&scope.complete,items:valid?scope.items:[]};
 if(Buffer.byteLength(JSON.stringify(record))+100>DESIGN_SNAPSHOT_MAX){record.complete=false;record.items=[];}
 try{fs.writeFileSync(path.join(run.dir,DESIGN_SNAPSHOT_FILE),JSON.stringify({...record,digest:sha256Of(JSON.stringify(record))})+'\n',{flag:'wx',mode:0o600});}catch{/* no observation record; a future comparison reports it as unknown */}
}

/** The first review's request. The original text is inserted as given (not trimmed or reflowed). */
function stableRequestSource(source,issueNumber){
 const start=`\n### Issue #${issueNumber}（本文なし）\n\nIssue #${issueNumber} は読めなかった（`,end='）。会話の原文で依頼した。\n';
 const at=source.lastIndexOf(start);
 return at>=0&&source.endsWith(end)?source.slice(0,at)+start+'取得不可'+end:source;
}
function originalRequestParts({original,added=[],issue,issueNumber,issueUnread,requestFile}){
 const parts=['# 独立レビューの依頼（ASCのreview-runが組み立てた）','','## 元要求の原文','親が渡した原文を一字も変えずに入れた。要約と原文が食い違えば原文に従う。受入条件・完了の基準は原文から読む。',''];
 if(original!==undefined)parts.push(`### 依頼の原文（${requestFile}）`,'',original,'');
 parts.push(...added);
 if(issue)parts.push(`### Issue #${issueNumber}（gh issue viewの本文。commentは含まない）`,'',`title: ${issue.title??''}`,`url: ${issue.url??''}`,'',issue.body,'');
 // #2179: an Issue the parent named and gh could not read is said, not dropped: the Reviewer knows what it was not given.
 if(issueUnread)parts.push(`### Issue #${issueNumber}（本文なし）`,'',issueUnreadNote(issueNumber,issueUnread),'');
 return parts;
}
export function reviewRequest({original,added=[],issue,issueNumber,issueUnread,requestFile,worktree,base,mergeBase,head,reasons,verified,uncertain,design=[]}){
 const parts=originalRequestParts({original,added,issue,issueNumber,issueUnread,requestFile});
 parts.push('## 対象',`worktree: ${worktree}`,`base: ${base}（merge-base ${mergeBase}）`,`HEAD: ${head}`,'',
  '## risk-checkの判定（ASCの機械判定。独立レビューが要る理由。見る点の手掛かり）',bullets(reasons.map(r=>String(r).replace(/\s+/g,' ').slice(0,400)),'- （理由なし）'),'',
  '## 実行した検証（ASCがこの呼出しの中で実行した結果）',bullets(verified,'- （記載なし。検証の結果は未確認として扱う）'),'',
  '## 特に確かめてほしい不確実な点（親の記載：点・処置・根拠）',bullets(uncertain,'- （記載なし）'),'');
 if(design.length)parts.push(DESIGN_HEADING,...design,'');
 return parts.join('\n');
}

const oneLine=(text,max=LINE_MAX)=>{const s=String(text??'').replace(/\s+/g,' ').trim();return [...s].length>max?[...s].slice(0,max-1).join('')+'…':s;};
/** The asc-findings catalogue of a first review (the last such fenced block), or null when it is absent or unreadable. */
export function findingsCatalogue(text){
 const re=new RegExp(`^(\`{3,}|~{3,})[ \\t]*${FINDINGS_BLOCK}[ \\t]*\\r?\\n([\\s\\S]*?)^\\1[ \\t]*$`,'gm');
 let last=null;for(const m of String(text).matchAll(re))last=m[2];
 if(last===null)return null;
 let list;try{list=JSON.parse(last);}catch{return null;}
 if(!Array.isArray(list)||!list.every(f=>f&&typeof f==='object'&&['High','Medium','Low'].includes(f.severity)))return null;
 return list;
}
/** The top-level `- ` lines under the findings heading of a re-check result: {resolved, open (the other lines)}. */
export function recheckLines(text){
 const lines=String(text).split('\n'),at=lines.findIndex(l=>l.trim()===FINDINGS_HEADING);
 if(at<0)return null;
 const items=[];for(const l of lines.slice(at+1)){if(/^#{1,2}\s/.test(l))break;if(/^- /.test(l))items.push(l.slice(2));}
 const resolved=items.filter(l=>/:\s*resolved\s*$/i.test(l));
 return {resolved,open:items.filter(l=>!resolved.includes(l))};
}

/** The parts of a split review ({status, text, label, result}: result is the path of the part's result.txt; a part that cannot be read has status null), or null. */
function splitParts(status,entries){
 if(status?.schema!==SPLIT_REVIEW_SCHEMA||!Array.isArray(status.parts))return null;
 if(entries)return entries.map((entry,i)=>({status:entry.status,text:entry.result,label:`組${i+1}/${entries.length}`,result:path.join(path.dirname(entry.file),'result.txt')}));
 return status.parts.map((part,i)=>{const dir=path.join(status.outputDir,String(part?.dir));let text='';try{text=fs.readFileSync(path.join(dir,'result.txt'),'utf8');}catch{/* the fallback names the file */}
  return {status:readJson(path.join(dir,'status.json')),text,label:`組${i+1}/${status.parts.length}`,result:path.join(dir,'result.txt')};});
}
/** One line per finding, or a pointer to result.txt when the lines cannot be matched with the verdict (fail safe).
 * A split review: each part's lines, marked with its part (the ids of different parts may be the same). Provisional (仮置き). */
export function findingLines(status,resultText,entries){
 const parts=splitParts(status,entries);
 if(parts){
  const v=status.review.verdict;if(!(v.high+v.medium+v.low))return [];
  const lines=[];
  for(const part of parts){
   const own=part.status?.review?.verdict?findingLines(part.status,part.text):null;
   if(!own||own.some(l=>!l.startsWith('- ')))return [`ASC review-run: 指摘の1行の一覧を作れない（${part.label}の一覧を作れない）。指摘は${part.result}で読む。`];
   lines.push(...own.map(l=>`- ${part.label} ${l.slice(2)}`));
  }
  return lines;
 }
 const v=status.review.verdict,total=v.high+v.medium+v.low,result=path.join(status.outputDir,'result.txt');
 if(!total)return [];
 const fallback=why=>[`ASC review-run: 指摘の1行の一覧を作れない（${why}）。指摘は${result}で読む。`];
 // #2411: a re-check of later commits is asked for the catalogue of a first review (verdictSection 'initial').
 if(status.review.kind==='initial'||status.review.kind===DELTA_KIND){
  const list=findingsCatalogue(resultText);
  if(!list)return fallback(`${FINDINGS_BLOCK}の目録が無いか読めない`);
  const count=s=>list.filter(f=>f.severity===s).length;
  if(count('High')!==v.high||count('Medium')!==v.medium||count('Low')!==v.low)return fallback(`目録の件数が判定行と合わない`);
  const order={High:0,Medium:1,Low:2};
  return [...list].sort((a,b)=>order[a.severity]-order[b.severity]).map(f=>{
   const same=Array.isArray(f.sameKind)&&f.sameKind.length?` ${oneLine(`同じ種類: ${f.sameKind.map(s=>`${s?.where??'?'}（${s?.counterexample??''}）`).join('; ')}`)}`:'';
   return `- ${oneLine(f.id,12)} ${f.severity} ${oneLine(f.where,120)}: ${oneLine(f.counterexample)}${same}`;
  }).map(l=>oneLine(l,LINE_MAX*2));
 }
 const r=recheckLines(resultText);
 if(!r)return fallback(`${FINDINGS_HEADING}の見出しが無い`);
 if(r.open.length!==total)return fallback('未解決・新規の行の数が判定行と合わない');
 return [`- 前回の指摘でresolved: ${r.resolved.length}件`,...r.open.map(l=>`- ${oneLine(l)}`)];
}

const roundLabel=review=>review.kind==='initial'?'初回':review.kind===DELTA_KIND?'後のcommitの差分の再確認':`再確認${review.round}/${MAX_RECHECKS}`;
/** The ids of the High and Medium findings left open (the catalogue's ids, a re-check line's leading id), or counts. */
export function openIds(status,resultText){
 const v=status.review.verdict,counts=`High ${v.high}件・Medium ${v.medium}件`;
 const parts=splitParts(status);
 if(parts){
  const ids=parts.flatMap(part=>{const pv=part.status?.review?.verdict;if(!pv)return [null];if(!(pv.high+pv.medium))return [];const own=openIds(part.status,part.text);return own.startsWith('High ')?[null]:own.split(', ').map(id=>`${part.label}:${id}`);});
  return ids.length===v.high+v.medium&&ids.every(Boolean)?ids.join(', '):counts;
 }
 if(status.review.kind==='initial'||status.review.kind===DELTA_KIND){
  const list=findingsCatalogue(resultText),ids=list?.filter(f=>f.severity!=='Low').map(f=>oneLine(f.id,12));
  return ids?.length===v.high+v.medium&&ids.every(Boolean)?ids.join(', '):counts;
 }
 const lines=recheckLines(resultText)?.open??[],ids=lines.map(l=>/^\**\s*([HM]\d+)\b/.exec(l)?.[1]).filter(Boolean);
 return ids.length===v.high+v.medium?ids.join(', '):counts;
}
/** The way to answer a finding the parent finds does not hold (review-and-remediation: return it with the basis): the
 * Reviewer of the re-check judges it; a High or Medium is never left as a record. The form is one review-run accepts. */
export const disputeLine=dispute=>`ASC review-run: 指摘が成立しないと判断したものは、直さずにその根拠を示すtestを足し、次の命令を<id>と根拠を埋めて実行する（testの後にcommitし、再確認のReviewerが判定する。High・Mediumを記録だけで残さない）: ${dispute}`;
/**
 * #2179 (independent review M2): every review-run command the output prints, by its kind, made here only and printed only
 * through `cmd(kind)` (the test reads the source for the kinds and runs each route's printed command as printed).
 * next and dispute continue a chain (its base, request and test come from the state); retry and authorization repeat
 * this call's own arguments (the request, the test and --restart kept; a relative --request-file made absolute).
 */
export function reviewRunCommands({cli,worktree,args}){
 // --pre-commit is the first call of a chain (commitChain), never an argument of a printed review-run of its own.
 const words=[worktree,...args.slice(1)].map((a,i,all)=>i>0&&all[i-1]==='--request-file'?path.resolve(a):a).filter((a,i,all)=>a!=='--pre-commit'||all[i-1]==='--request-file'||all[i-1]==='--uncertain');
 // (CodeRabbit 5th on cddaf73c3) The Host chosen with --host is kept in every command of the chain (next, fix, dispute):
 // outside Claude Code a call without it stops (exit 2), the --pre-commit call before the commit too.
 const hostArg=words.includes('--host')?' --host claude':'';
 const questionArgs=words.flatMap((word,index)=>word==='--in-scope-question'?[word,shellArg(words[index+1])]:[]).join(' ');
 const nextArgs=hostArg+(questionArgs?` ${questionArgs}`:'');
 const chain=`node ${shellArg(cli)} review-run ${shellArg(worktree)}${nextArgs}`,given=`node ${shellArg(cli)} review-run ${words.map(a=>shellArg(a)).join(' ')}`;
  // #2179: the commands of a stop for the request: this call without its --issue (the request stays, the test and
  // --restart kept), and this call with the one argument that gives a request (placeholders: the parent fills them in).
  // (CodeRabbit 2nd on #2313) A call that has --request-file gets the placeholder in its place for `file`, not a second flag.
  const rest=words.filter((a,i,list)=>a!=='--issue'&&list[i-1]!=='--issue'),hasFile=rest.includes('--request-file'),FILE="'<原文の絶対path>'";
  const [bare,fileLine]=[false,true].map(file=>`node ${shellArg(cli)} review-run ${rest.map((a,i,list)=>file&&list[i-1]==='--request-file'?FILE:shellArg(a)).join(' ')}`);
  // #2179 (astra A-M7): a flag the call already has is not added again (the parser refuses a duplicate).
  const plus=(line,flag,value)=>words.includes(flag)?line:`${line} ${flag}${value===undefined?'':` ${value}`}`;
  // #2179 (x2179i): fix, dispute and commit follow an edit: the chain of the test, the Host's own commit and this review.
  const own=words.slice(1).map(a=>shellArg(a)).join(' '),args1=own?` ${own}`:'';
  const all={next:chain,fix:commitChain(cli,worktree,{args:nextArgs}),dispute:commitChain(cli,worktree,{args:nextArgs,after:`${nextArgs} --uncertain '<id>: 成立しない。根拠: <test名と結果>'`}),retry:given,authorization:plus(given,'--authorization-read'),
   restart:plus(given,'--restart'),commit:commitChain(cli,worktree,{args:args1}),authorized:commitChain(cli,worktree,{args:words.includes('--authorization-read')?args1:`${args1} --authorization-read`}),host:plus(given,'--host','claude'),unbased:`node ${shellArg(cli)} review-run ${words.filter((a,i,list)=>a!=='--base'&&list[i-1]!=='--base').map(a=>shellArg(a)).join(' ')}`,
   bare,issue:`${bare} --issue <N>`,file:hasFile?fileLine:`${bare} --request-file ${FILE}`};
 return kind=>{if(!(kind in all))throw Error(`unknown review-run command kind ${kind}`);return all[kind];};
}
/** The line after a call that did not complete a review: this call again, so a --restart is not lost (review L1). */
const retryLine=cmd=>`ASC review-run: 上の原因を直した後に、同じ引数（--restartを含む）でこの命令を実行する: ${cmd('retry')}`;
/** The next step after a completed review (the rule of review.md「重要度別の是正と再レビュー」, as remediationNote). */
export function nextStep(status,questions=[],design=null){
 const v=status.review.verdict,hm=v.high+v.medium,round=status.review.round??0;
 // #2422: a Low is fixed with one re-check only after a first review. After a re-check, a check of base merge
 // resolutions or a re-check of later commits (round 0 too), the Low are recorded, as in host-session's line
 // (remediationNote); the table of the launch (reviewTransitions) tells them apart by the kind, not the round.
 const closed=Boolean(reviewTransitions({kind:status.review.kind,round,open:0}).recheck.refused);
 if(hm>0&&design?.kind==='escalate')return designEscalationLine(design);
 if(hm>0&&round>=MAX_RECHECKS)return `次: ${MAX_RECHECKS}回目の再確認でもHigh・Mediumが残った。是正をやめ、残った指摘を判断者へ報告する（この命令はもう再確認を起動しない）。`;
 if(hm>0){
  const what=round?'残ったHigh・Mediumを記録で残さず、挙げた箇所と同じ種類の箇所も確認して直し':'High・Mediumと同じ種類の箇所も確認して直し';
  return `次: ${what}、同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し（認可の過剰な許可の指摘は重要度の表記によらず直す）${CLASS_FIX}（到達の根拠がない同種の箇所は認可・security・データ消失・信頼境界を除き1回だけ確かめ、届かなければ理由を記録する）、編集と同じBashの末尾で（Edit等で編集したなら次の1回のBashで）最後の行の命令を実行する（test→git commit→再確認の順に走り、testが落ちればcommitしない。testを先に別に走らせない）（${round?`最後の`:'1回だけの'}再確認になる。result.txtの「ASCの是正」のhost-sessionの命令は使わない。命令は最後の行）。`;
 }
 if(questions.length||v.question>0||carriedQuestionDebt(status.review).length){
  const confirmed=questions.length&&questions.every(q=>q.askedBy.at(-1)?.clean);
  const low=v.low>0?`${closed?'認可の過剰な許可の指摘は判断者へ報告する。':'認可の過剰な許可の指摘は重要度の表記によらず直す。'}${confirmed||round>=MAX_RECHECKS?'それ以外のLowはPRに記録する。':'質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し、それ以外のLowはPRに記録する。通常のLowだけなら再確認は不要。'}${!closed?`直した場合は、編集と同じBashの末尾で ${COMMIT_CHAIN_SHAPE} を実行する（再確認は必須）。`:''}`:'';
  if(confirmed)return `次: 全質問に対象内の再確認記録がある。発行元の status SHA-256 とともに PR本文に処置を記録し、merge-checkで確認する。${low}`;
  return `次: 証跡鎖の質問を確認し、発行元の status SHA-256 とともに PR本文に処置を記録する。${low}${round>=MAX_RECHECKS?'再確認の上限に達したため、対象内の質問が残れば判断者へ報告する。':'対象内になった質問は Medium として是正し、変更した場合は test・commit を行い、既に是正済みなら同じHEADのまま、再確認の呼出しに --in-scope-question <id> を付ける。'}`;
 }
 if(v.low>0&&closed)return '次: 残ったLowはこのPRで直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む（この後にcommitを足した場合は、同じ命令で足したcommitの差分だけを再確認する。再確認なしではmerge-checkが止める）。認可の過剰な許可の指摘だけは記録で残さず判断者へ報告する。';
 if(v.low>0)return `次: Lowは直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む。ただし認可の過剰な許可の指摘は重要度の表記によらず直す。直した場合は、編集と同じBashの末尾で ${COMMIT_CHAIN_SHAPE} を実行する（再確認は必須。省くとmerge-checkが止める）。`;
 return '次: 指摘なし。これ以上の検証・再実行は不要。報告へ進む。';
}

/** Show the questions even when submission must stop. */
function questionReportLines(status,questions){
 const out=[],v=status.review.verdict;
 if(questions.some(q=>!q.askedBy.at(-1)?.clean)||(!questions.length&&(v.question>0||carriedQuestionDebt(status.review).length)))out.push(`未処置の質問${questionDispositionGuidance}`);
 for(const q of questions)out.push(`質問 ${q.id}: ${q.askedBy.at(-1)?.clean?'対象内の再確認済み':'処置または再確認が必要'}。発行元 ${q.file}。PR本文に処置と asc-question-source ${q.id} ${q.source} を記録する。`);
 if(!questions.length)for(const record of carriedQuestionDebt(status.review)){
  const texts=carriedQuestionTexts(record),shown=text=>text?`「${text.length>200?text.slice(0,200)+'…':text}」`:'（本文なし。result.txtまたはrequest.mdで確かめる）';
  out.push(`引き継いだ質問: ${texts.map((text,i)=>`${carriedQuestionId(record.source,i+1)} ${shown(text)}`).join('、')}。中身から処置を決め、PR本文に処置とasc-question-sourceを記録する。`);
 }
 return out;
}
/** The lines the parent reads after a completed review (or the summary of the last one, when HEAD has not moved). */
export function completedLines(status,{cmd,run,again=false,notes=[],questions=[],cli=ascCli(),verified=null}){
 const v=status.review?.verdict,out=[];
 if(again)out.push(`ASC review-run: HEAD ${String(status.targetHead).slice(0,12)}は前回レビュー済み。Reviewerを起動していない。前回の結果:`);
 if(!v){
  // The run is not usable, so the next call is this same call (a first review needs its request again: review M2).
  out.push(`ASC review-run: 結果に判定行（ASC-REVIEW high=<n> medium=<n> low=<n>）が無い。このレビューは記録に使えない。commitを足さずに同じ引数でこの命令をもう一度実行する: ${cmd('retry')}`);
  out.push(hostSessionSummary(status),...notes);
  return out;
 }
 out.push(`ASC-REVIEW high=${v.high} medium=${v.medium} low=${v.low}${v.question>0?` question=${v.question}`:''}（${roundLabel(status.review)}）`);
 out.push(...questionReportLines(status,questions));
 let text=verified?.entries[0]?.result??'';
 if(!verified)try{text=fs.readFileSync(path.join(status.outputDir,'result.txt'),'utf8');}catch{/* the fallback names the file */}
 out.push(...findingLines(status,text,verified?.entries));
 if(status.authorizationRemediation)out.push(status.authorizationRemediation);
 const reasons=probeNotApplicableGuidance(status,cli);if(reasons)out.push(reasons);
 const design=verified?designEscalationGroup(verified.entries):status.parts?runDesignEscalation(run):designEscalationOf(status.review,text);
 if(design?.kind==='invalid')out.push(designEscalationLine(design));
 out.push(nextStep(status,questions,design));
 out.push(`ASC review-run: result.txtは指摘の根拠・確かめた点を詳しく読む時だけ読む。merge-checkには --review-status ${(verified?.files??chainStatusFiles(run)).map(f=>shellArg(f)).join(' ')}`);
 out.push(hostSessionSummary(status));
 // #2179 (CodeRabbit on #2313): the notes of this review (an unconfirmed verification) come before the lines below, so the
 // last line stays what is open and the one command to run next.
 out.push(...notes);
 // #2179 (observed: trials ended with a Medium open and the parent reporting done): with High or Medium open, the last line says so and
 // names the one command to run next.
 if(v.high+v.medium>0){
  const ids=openIds(status,text),capped=(status.review.round??0)>=MAX_RECHECKS;
  if(!capped&&design?.kind!=='escalate')out.push(disputeLine(cmd('dispute')));
  out.push(`ASC review-run: 未解決: ${ids}。完了ではない。次の1つ: ${design?.kind==='escalate'?'設計の見直しの選択肢を判断者へ報告する':capped?'残った指摘を判断者へ報告する（再確認はもう起動しない）':cmd('fix')}`);
 }
 return out;
}
// The submission rules come only with a verdict that leaves no High or Medium open: a chain that reached the re-check limit
// with one open goes to the decision maker, not to a PR (independent review L2).
// #2410: a record of the chain that changed while it was read repeats the check (bounded).
const reviewChainOnce=run=>verifyEvidenceChain(loadReviewStatus(chainStatusFiles(run)),{allowOpenLast:true,relatedBranches:relatedReviewBranches});
const reviewChain=run=>retryOnConcurrentChange(()=>reviewChainOnce(run),{failed:evidence=>!evidence.ok});
const noOpenFindings=status=>{const v=status.review?.verdict;return Boolean(v)&&v.high+v.medium===0;};
// Even locally answered questions need the PR disposition and owner decisions checked by merge-check.
const submittable=(status,evidence)=>noOpenFindings(status)&&evidence?.ok===true&&evidence.questions.length===0;

const strippedName=name=>String(name??'').replace(/^\s*(?:(?:済|自動):\s*)+/u,'').replace(/\s*(?:独立レビュー|再確認\d*)$/u,'').trim();

/**
 * Runs one call. Returns {stdout, stderr, exitCode}; never prints. `deps` replaces the gate, the launch and gh in tests.
 * Exit codes: 0 = the review completed (with or without findings; the findings are in the verdict line), a light path,
 * or HEAD already reviewed; 2 = not reviewed and the parent has to act (uncommitted changes, authorization rules to read,
 * a failed launch, a result without a verdict, another base); 1 = stopped before the launch (arguments, the original text,
 * a re-check host-session refuses), from the CLI's error handler.
 */
const SEEN_FILE='request-seen.json',VERIFIED_FILE='verification.json',BINDING_FILE='binding.json',BINDING_SCHEMA='asc-review-binding/v1',AUTHZ_SHOWN='authorization-shown';
const isAncestor=(worktree,older,head)=>/^[0-9a-f]{40,64}$/.test(older)&&gitRun(worktree,['merge-base','--is-ancestor',older,head]).status===0;
const linesOf=file=>{try{return fs.readFileSync(file,'utf8').split('\n').map(l=>l.trim()).filter(Boolean);}catch{return [];}};

export async function runReviewRun(args,deps={}){
 const o=reviewRunArgs(args);
 const riskCheck=deps.riskCheck??defaultRiskCheck,runHostSession=deps.runHostSession??defaultRunHostSession,issueOf=deps.ghIssue??ghIssue,repositoryOf=deps.worktreeRepository??worktreeRepository,cli=deps.cli??ascCli(),env=deps.env??process.env;
 const worktree=path.resolve(o.worktree),stdout=[],stderr=[];
 const done=exitCode=>({stdout:stdout.filter(Boolean).join('\n'),stderr:stderr.filter(Boolean).join(''),exitCode});
 const stateDir=reviewStateDir(worktree);
 if(!stateDir)throw Error(`review-run needs a Git worktree: ${worktree} is not one (for a target without Git use host-session)`);
 const cmd=reviewRunCommands({cli,worktree,args});
 // #2179 (astra A-H5, C-H2): this command starts Claude Code as the Reviewer. It does so where Claude Code is the Host in
 // use (CLAUDECODE=1 in the environment of its Bash tool) or the user chose it (--host claude); another Host is not made
 // to start it, and gets the route of its own (risk-check names the host-session launch of the current Host).
 const host=o.host??deps.host??(env.CLAUDECODE==='1'?'claude':null);
 // #2179 (astra A-H3): the base is the one worktree-create recorded (the default, so the printed command needs none).
 const origin0=readOrigin(stateDir),originBase=typeof origin0?.base==='string'&&origin0.base&&!origin0.base.startsWith('-')?origin0.base:null;
 if(host!=='claude'){
  // (CodeRabbit on #2313) The printed risk-check judges the same range: the given --base, the recorded one, the default.
  stdout.push(`ASC review-run: Claude Codeの中ではないので、Reviewer（Claude Code）を起動していない（利用者の明示の選択なしに別のHostを起動しない）。今のHostでは、commitの後に次を実行し、出力の経路（host-session <今のHost>）に従う: node ${shellArg(cli)} risk-check ${shellArg(worktree)} --base ${shellArg(o.base??originBase??REVIEW_RUN_DEFAULT_BASE)}`,
   `ASC review-run: 利用者がReviewerにClaude Codeを選んでいる場合だけ、--host claudeを付ける: ${cmd('host')}`);
  return done(2);
 }
 // #2410: the history and the runs in force are one judgement with its own captures: a record it depends on that changed
 // while it was read repeats it with new captures (bounded), also where a changed record left a run untrusted.
 // A history that cannot be read (the state directory cannot be listed) throws out of the call as before; only the
 // runs in force that cannot be decided are said and stop (exit 2).
 let history,runs;
 try{({history,runs}=retryOnConcurrentChange(()=>{
  const snapshots=new Map();let all;
  try{all=reviewRuns(stateDir,snapshots);}catch(error){throw {unreadableHistory:error};}
  return {history:all,runs:activeReviewRuns(worktree,stateDir,all,o.base??originBase??REVIEW_RUN_DEFAULT_BASE,snapshots)};
 },{failed:({runs:active})=>untrustedRuns(active).length>0}));}
 catch(error){if(error?.unreadableHistory)throw error.unreadableHistory;stdout.push(`ASC review-run: ${error.message}`);return done(2);}
 const chain=chainState(runs),chainLast=chain.last;
 // #2442: the command of a new first review the decision owner allowed, in the next run of this record.
 // The base of the whole work: the chain's (which review-run accepted, also earlier than worktree-create's), else
 // worktree-create's; a --base a stop refused only without either (CodeRabbit on 23d58a2f2 and 686238ae5).
 // #2442 (independent review 008 Q1): the request file of the new first review is written here, beside the record
 // (restart-<NNN>.md, with the point of the conversation it holds in restart-<NNN>.json): the request of the review in
 // force without what belonged to its older HEADs. Not written (a request to write by hand) when that request is gone.
 const restartPrompt=()=>{
  const owed=owedRun(runs),file=owed?.status?.promptFile;if(typeof file!=='string'||!fs.existsSync(file))return null;
  try{
   const name=runName(history),out=path.join(stateDir,`restart-${name}.md`),at=readJson(path.join(owed.dir,SEEN_FILE))?.at;
   fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
   fs.writeFileSync(out,restartRequestText(fs.readFileSync(file,'utf8')),{mode:0o600});
   fs.writeFileSync(path.join(stateDir,`restart-${name}.json`),JSON.stringify({at:Number.isFinite(at)?at:null})+'\n',{mode:0o600});
   return out;
  }catch{return null;}
 };
 const restart=()=>approvedRestart({cli,worktree,stateDir,history,prompt:restartPrompt(),base:owedRun(runs)?.status.review.base??originBase??o.base??REVIEW_RUN_DEFAULT_BASE,
  stem:strippedName(owedRun(runs)?.status.name)||o.name||(o.issue?`#${o.issue}`:path.basename(worktree).replace(/^\d{8}_\d{6}-/,''))||'review'});
 const allowedRestart=()=>`判断者が許可した場合だけ、変更の全体を新しい初回からレビューして指摘を引き継ぐ。${restart()}`;
 // #2179 (astra A-H2): a record that is there and cannot be trusted is neither "no review yet" (a light fix would end the
 // work with a Medium open) nor a pass. Nothing is concluded from it; the way on is a new first review of the whole
 // change (--restart), which is never the light path after a record.
 // (split review part-03 M1) A record that is there and cannot be trusted (not JSON, EACCES, a hash that differs) may be
 // the one that left a High or Medium open: --restart stops on it too, as openChain does (merge-check, host-session), and
 // its mark clears nothing (the mark of a --restart that did not complete is no review). The way on is the restored
 // record, or the record moved out after checking that it left nothing open; then --restart runs as printed. A newest
 // review that is usable and only lost a link back (linkProblem) is read as it is: --restart is judged by its verdict.
 const untrusted=untrustedRuns(runs),owed0=owedRun(runs),v0=owed0?.status.review.verdict,open0=v0?v0.high+v0.medium>0:false;
 // (PR #2313 initial review part-03 L1) Two re-checks of the same review: --restart is refused by openChain in host-session
 // too, so the way on is one re-check moved out, never --restart (with or without it given).
 if(chain.broken?.twins){
  stdout.push(`ASC review-run: 同じレビューへの再確認が2件ある（${chain.broken.twins.map(run=>run.outputDir).join('、')}）。どちらが鎖を続けるか、もう一方が何を未解決に残したかが分からない。Reviewerを起動していない。この作業の一部でない方を、High・Mediumを残していないと確かめてから${stateDir}の外へ移し（確かめられなければ、両方の記録を判断者へ報告する）、同じ命令を実行する。`);
  return done(2);
 }
 if(chain.broken&&!o.restart||o.restart&&untrusted.length&&!open0){
  const broken=chain.broken??untrusted.at(-1);
  // (independent review M1) An older usable run with a High or Medium open makes --restart refused below: the way on
  // printed here is then not that command (it would only be refused), but the restored record or the decision maker.
  stdout.push(open0
   ?`ASC review-run: 前回のレビューの記録（${broken.outputDir}）を使えない（${oneLine(broken.problem,200)}）。記録が無いものとして扱わず、合格とも扱わない。Reviewerを起動していない。使える最後のレビュー（${owed0.outputDir}）にHigh ${v0.high}件・Medium ${v0.medium}件が未解決なので、新しい初回からのやり直し（--restart）は受け付けない。使えない記録を元に戻して同じ命令を実行する。戻せなければ、未解決の指摘と使えない記録を判断者へ報告する。`
   :untrusted.length
   ?`ASC review-run: 前回のレビューの記録（${broken.outputDir}）を使えない（${oneLine(broken.problem,200)}）。記録が無いものとして扱わず、合格とも扱わない。Reviewerを起動していない。使えない記録（${untrusted.map(run=>run.dir).join('、')}）がHigh・Mediumを残したかは分からないので、そのままでは新しい初回からのやり直し（--restart）も受け付けない。記録を元に戻して同じ命令を実行する。戻せなければ、High・Mediumを残していないと確かめてから使えない記録を${stateDir}の外へ移し（確かめられなければ、使えない記録を判断者へ報告する）、変更の全体を新しい初回からレビューする: ${cmd('restart')}`
   :`ASC review-run: 前回のレビューの記録（${broken.outputDir}）を使えない（${oneLine(broken.problem,200)}）。記録が無いものとして扱わず、合格とも扱わない。Reviewerを起動していない。記録を元に戻せなければ、変更の全体を新しい初回からレビューする（未解決の指摘があった場合はそれも直してから）: ${cmd('restart')}`);
  return done(2);
 }
 // #2179 (astra A-H1, B-H2): --restart drops the chain, and with it the re-check a High or Medium still owes. With one
 // open it is refused, always: nothing this command can read shows the decision maker's consent (an environment variable
 // is set by the Agent itself). A restart the decision maker allowed is a new first review started with host-session
 // (review.md), whose evidence merge-check judges. (astra・Fable on 970122229) That review takes the open findings over
 // (openChain; review.carried), and merge-check refuses a first review that does not. Provisional (仮置き).
 // (independent review M1) The run judged is the newest usable one, also behind a broken newer record.
 const retryHead=git(worktree,['rev-parse','--verify','HEAD']),retryBranch=currentBranch(worktree);
 const retryHashes=invalidQuestionRetryHashes(runs,retryHead,retryBranch,o.restart);
 const owed=o.restart?owedRun(runs):null;
 if(owed){
  const v=owed.status.review.verdict;
  if(v.high+v.medium>0){
   if(runDesignEscalation(owed)?.kind==='escalate'){stdout.push(DESIGN_ESCALATION_REPORT);return done(2);}
   stdout.push(chain.broken
    ?`ASC review-run: --restartを受け付けない。使える最後のレビュー（${owed.outputDir}）にHigh ${v.high}件・Medium ${v.medium}件が未解決で、その後の記録（${chain.broken.outputDir}）は使えない（${oneLine(chain.broken.problem,200)}）。新しい初回からやり直すと再確認の義務が消える。Reviewerを起動していない。使えない記録を元に戻して、--restartなしで再確認する（戻せなければ、未解決の指摘と使えない記録を判断者へ報告する）: ${cmd('next')}`
    :`ASC review-run: --restartを受け付けない。前回のレビュー（${owed.outputDir}）にHigh ${v.high}件・Medium ${v.medium}件が未解決で、新しい初回からやり直すと再確認の義務が消える。Reviewerを起動していない。${atLimit(owed)?limitReport(restart()):`指摘を直し、--restartなしで再確認する: ${cmd('fix')}`}`,
    `ASC review-run: 再確認の上限に達した等で直せない場合は、残った指摘を判断者へ報告する。この命令は、未解決の指摘を残したやり直しを判断者の承認の有無によらず行わない（承認をこの命令から確かめられないため）。`);
   return done(2);
  }
 }
 let initialRetry=null;
 if(o.restart){
  try{
   const base=git(worktree,['merge-base',o.base??originBase??REVIEW_RUN_DEFAULT_BASE,'HEAD']);
   const open=openChain(worktree,{stateDir,required:true,head:retryHead,base});
   initialRetry=!open&&!retryHashes.length?null:partialInitialRetry(runs,open,{head:retryHead,base,branch:retryBranch,questionHashes:retryHashes});
   if(open&&!initialRetry){
    stdout.push(`ASC review-run: --restartを受け付けない。共有のレビュー記録に未解決のHigh・Mediumがある。${allowedRestart()}`);return done(2);
   }
  }catch(error){stdout.push(`ASC review-run: ${error.message}`);return done(2);}
 }
 const last=o.restart?null:chainLast;
 // A stop before the run directory exists leaves no --restart mark: a --restart call names its own command, so the next
 // call keeps --restart rather than "the same command" without it (independent review L1, the same kind).
 const stopped=()=>{if(o.restart)stdout.push(o.preCommit?`ASC review-run: 上の原因を直した後に、同じ引数（--restartを含む）でこの命令を実行する: ${cmd('commit')}`:retryLine(cmd));return done(2);};
 const lastBase=last?.status.review.base;
 if(o.base!==undefined&&last&&lastBase!==o.base){
  stdout.push(`ASC review-run: 前回のレビュー（${last.outputDir}）のbaseは${lastBase}で、--base ${o.base}と違う。Reviewerを起動していない。同じ鎖を続けるなら--baseを外す。${restartAdvice(last,restart())}`);
  return done(2);
 }
 const recheck=Boolean(last);
 if(recheck&&(o.preCommit||retryHead!==last.status.targetHead)&&runDesignEscalation(last)?.kind==='escalate'){stdout.push(DESIGN_ESCALATION_REPORT);return done(2);}
 if(o.inScopeQuestions?.length&&!recheck){stdout.push('ASC review-run: --in-scope-question を確認する前回のレビューが無い。');return done(2);}
 const chainStart=recheck?runs.findLastIndex(run=>usable(run)&&run.status.review.kind==='initial'):runs.length;
 // #2442: read in the whole record (history): the chain a new first review carried may be settled by it (activeReviewRuns).
 const inherited=recheck?chainBinding(history,history.indexOf(runs[Math.max(0,chainStart)])):null;
 const chainDir=inherited?.dir??null;
 // #2179 (astra H6): a chain is the review of one request. Its first run keeps what it was bound to (the Issue, the digest
 // of the request file, the digest of the start taken from the session); a later call that names another Issue or
 // another file is another work in the same worktree and is not re-checked against the old request.
 const binding=chainDir?readJson(path.join(chainDir,BINDING_FILE)):null;let bound=binding?.schema===BINDING_SCHEMA?binding:null;
 // (CodeRabbit 5th on cddaf73c3) A chain begun without a command (--no-test) whose re-check took one (--test-command) runs
 // that command before each later re-check: it is kept in that run's record (VERIFIED_FILE test), not in the binding of
 // the first request, which stays as it was.
 if(recheck&&bound&&!(typeof bound.test==='string'&&bound.test)){const adopted=[...(inherited?.runs??[]),...runs.slice(Math.max(0,chainStart))].filter(usable).map(run=>readJson(path.join(run.dir,VERIFIED_FILE))?.test).filter(t=>typeof t==='string'&&t).at(-1);if(adopted)bound={...bound,test:adopted};}
 // #2179 (astra A-H2, A-M2, B-H3): a chain this command started (its request.md is there) has its binding: what it was
 // asked against and how it was verified. Unreadable, the re-check would lose both in silence: it stops instead.
 if(recheck&&!bound&&chainDir&&fs.existsSync(path.join(chainDir,'request.md'))){
  stdout.push(`ASC review-run: 前回のレビューの鎖の記録（${path.join(chainDir,BINDING_FILE)}：元要求と検証の方式）を読めない。記録なしで再確認すると、別の依頼との照合と検証が黙って省かれる。Reviewerを起動していない。記録を元に戻せなければ、High・Mediumを解決した後に新しい初回からレビューする（--restart）。`);
  return done(2);
 }
 // #2442 (CodeRabbit on e9b5a58e5): a chain without a binding is verified as its earlier re-checks were: by the test
 // command one adopted, or the --no-test one accepted (their run records), so the next calls the output prints need
 // neither again. It binds no request (adopted: the comparisons below are of a binding's own request).
 if(recheck&&!bound){const kept=[...(inherited?.runs??[]),...runs.slice(Math.max(0,chainStart))].filter(usable).map(run=>readJson(path.join(run.dir,VERIFIED_FILE))).filter(v=>typeof v?.test==='string'&&v.test||typeof v?.noTest==='string'&&v.noTest).at(-1);
  if(kept)bound={verification:kept.test?'run':'unrun',test:kept.test??null,adopted:true};}
 if(recheck&&bound&&!bound.adopted){
  const other=what=>{stdout.push(`ASC review-run: 前回のレビュー（${last.outputDir}）の鎖は別の元要求に束縛されている（${what}）。古い依頼のまま再確認しない。Reviewerを起動していない。同じ作業の再確認なら、その引数を外して実行する。別の作業なら、前の鎖のHigh・Mediumを解決した後に、--restartと新しい元要求で初回からレビューする。`);return done(2);};
  if(o.issue!==undefined&&String(bound.issue??'')!==o.issue)return other(`鎖: ${bound.issue?`Issue #${bound.issue}`:'Issueなし'}、今回: --issue ${o.issue}`);
  if(o.requestFile!==undefined){
   let given=null;try{given=digest(fs.readFileSync(path.resolve(o.requestFile),'utf8'));}catch{/* unreadable: not the bound file */}
   if(given!==bound.requestFile)return other(`今回の--request-file ${o.requestFile}は、鎖の初回の依頼${bound.requestFile?'のfile':'（会話の記録から取り込んだ）'}と内容が違う`);
  }
 }
 // #2179 (astra A-H3): a --base that starts later than it (a commit of this work as the base) would judge only the last commits, light
 // perhaps: it is refused. An earlier or equal start reviews at least the whole work and passes.
 const base=o.base??lastBase??originBase??REVIEW_RUN_DEFAULT_BASE;
 if(!recheck&&o.base!==undefined&&originBase&&o.base!==originBase){
  const start=ref=>git(worktree,['merge-base',ref,'HEAD']),mine=start(o.base),whole=start(originBase);
  if(whole&&mine!==whole&&!(mine&&isAncestor(worktree,mine,whole))){
   stdout.push(`ASC review-run: --base ${o.base} は、この作業場所を作った時のbase（${originBase}）より後から始まる範囲で、作業の一部しか判定しない。Reviewerを起動していない。--baseを外して実行する（作った時のbaseを使う）: ${cmd('unbased')}`);
   return done(2);
  }
 }
 // #2179 (x2179i): --pre-commit: the test on the working tree before the Host's own commit (commitChain); every stop
 // above this line ends the chain before the commit too (exit 2). The call after the commit takes the recorded test
 // when HEAD holds the tested tree.
 // A --restart is a full first review (a record may have held an open finding nobody can read now; split review part-03
 // M1: also one moved out of the state directory after it could not be read, which leaves no record here): the call
 // after the commit cannot take light, so neither does the test plan before it.
 const forcedFull=Boolean(o.restart)||retryHashes.length>0;
 if(o.preCommit){
  const c=await (deps.preCommitStep??preCommitStep)({worktree,base,o,recheck,bound,last,decide:deps.toolDecision,run:deps.testRun,cmd,forced:forcedFull,warn:deps.designWarnings,emitDesign:deps.emitDesign});
  stdout.push(...c.lines);
  try{fs.rmSync(path.join(stateDir,PRE_COMMIT_FILE),{force:true});}catch{/* a stale record is checked against HEAD's tree anyway */}
  if(c.stop)return stopped();
  if(c.record){try{fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(stateDir,PRE_COMMIT_FILE),JSON.stringify(c.record)+'\n',{mode:0o600});}catch{/* not recorded: the review runs the test at HEAD */}}
  return done(0);
 }
 const pre=preCommitTested({stateDir,worktree,base,o,recheck,bound,last,forced:forcedFull});
 const r=riskCheck(worktree,base);
 const reason=`${String(r.reasons?.[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons?.length>1?` ほか${r.reasons.length-1}件`:''}`;
 if(!r.head){stdout.push(`ASC review-run: risk-checkが対象を読めない（${reason}）。Reviewerを起動していない。`);return stopped();}
 if(retryHashes.length&&(r.head!==retryHead||currentBranch(worktree)!==retryBranch)){stdout.push('ASC review-run: 再試行を確認したHEADまたはbranchが変わった。Reviewerを起動していない。',retryLine(cmd));return done(2);}
 if(r.uncommitted){
  stdout.push(`ASC risk-check: uncommitted changes (${r.uncommitted.count}: ${r.uncommitted.listed.join(', ')}${r.uncommitted.count>r.uncommitted.listed.length?' ほか':''}) — Reviewerを起動していない。${r.uncommitted.next.replace('変更に含めるfileはcommitしてから、もう一度risk-checkを実行する。',`変更に含めるfileは、次の命令でtestの後にcommitしてからレビューする: ${cmd('commit')}。`).replace('もう一度risk-checkを実行する','この命令をもう一度実行する')}`);
  return stopped();
 }
 if(!recheck){
  try{const open=openChain(worktree,{stateDir,required:true,head:r.head,base:r.mergeBase});
   initialRetry=o.restart&&!open&&!retryHashes.length?null:partialInitialRetry(runs,open,{head:r.head,base:r.mergeBase,branch:currentBranch(worktree),questionHashes:retryHashes});
   if(open&&!initialRetry){
   stdout.push(`ASC review-run: 先行レビューに未解決の指摘がある。Reviewerを起動していない。記録のある鎖を再確認する。${allowedRestart()}`);return stopped();
  }}catch(error){stdout.push(`ASC review-run: ${error.message}`);return stopped();}
 }
 const verify=deps.runVerification??runVerification,decide=deps.toolDecision;
 // (CodeRabbit 2nd on #2313) How each run was verified is kept in its own directory (the binding keeps the chain's first
 // setting): the completion and the summary of the same HEAD say what that run verified. A run without the file (an
 // earlier version) is said by the chain's setting, as before.
 const notesOf=state=>state==='unrun'?[UNRUN_NOTE]:state===NO_EVIDENCE?[NO_EVIDENCE_NOTE]:state===HOST_UNCONFIRMED?[HOST_UNCONFIRMED_NOTE]:[];
 const runNotes=run=>{const kept=readJson(path.join(run.dir,VERIFIED_FILE))?.verification;return notesOf(typeof kept==='string'?kept:bound?.verification);};
 // Submittable results must still cover the actual branch's entire open-review record, both on completion and replay.
 // #2389: a record it depends on that changed while it was read repeats the whole check (new captures), bounded.
 const submissionLines=(run,options)=>retryOnConcurrentChange(()=>submissionLinesOnce(run,options),{failed:result=>Boolean(result.problem)});
 const submissionLinesOnce=(run,options)=>{
  try{
   const snapshots=new Map();
   const head=git(worktree,['rev-parse','HEAD']);
   retainReviewInventory(snapshots,`review HEAD:${worktree}`,()=>git(worktree,['rev-parse','HEAD']),head,{deferred:true});
   const branch=currentBranch(worktree,snapshots),branches=relatedReviewBranches(worktree,[branch],snapshots);
   if(!branches.includes(run.status.branch)||run.status.targetHead!==head)return {problem:'合格記録のbranchまたはHEADが今回の作業対象と一致しないため、提出案内を出さない。'};
   const open=openChain(worktree,{stateDir,required:true,head:r.head,base:r.mergeBase,snapshots});
   const files=chainStatusFiles(run,snapshots),entries=loadReviewStatus(files,{snapshots}),common=gitRun(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
   const commonDir=common.status===0?gitPathOutput(common.stdout):null,evidence=commonDir&&reviewRetirementChain(commonDir,entries,worktree,snapshots);
   const indexMatches=!run.parts||run.indexHash===sha256Of(readReviewSplitSnapshot(run.outputDir,snapshots).index.bytes);
   if(!evidence||evidence.counts.high||evidence.counts.medium||evidence.reviewed!==run.status.targetHead||JSON.stringify(evidence.last.items.map(item=>item.statusSha256))!==JSON.stringify(run.statusHashes)||!indexMatches)return {problem:'合格記録の判定または証跡の一致を確認できないため、提出案内を出さない。'};
   const scopeContains=(record,chainBase,initialHead)=>reviewScopeContains(commonDir,record,chainBase,initialHead,snapshots);
   // #2432 (r0-Q1): a new first review the decision owner allowed after a base merge starts at the PR's merge base, past
   // the earlier scope base by a base advance only merge-check can attest from GitHub. When the chain starts at this
   // worktree's merge base and the Git history shows that advance, the guidance names merge-check; it settles nothing
   // (the earlier record stays open until merge-check passes and its receipt settles it).
   const chainBase=evidence.initial.items[0]?.status.diff?.mergeBase,pendingBase=chainBase&&chainBase===r.mergeBase?(record,from,initialHead)=>reviewScopeContains(commonDir,record,from,initialHead,snapshots,null,{attestedBase:chainBase}):null;
   let baseNote=null;
   if(open&&carriedProblem(evidence.initial.items,entries,open,evidence.groups,{scopeContains})){
    if(!pendingBase||carriedProblem(evidence.initial.items,entries,open,evidence.groups,{scopeContains:pendingBase}))return {problem:'先行レビューに未解決の指摘があるため、提出案内を出さない。指摘を確認する。'};
    baseNote=`ASC review-run: 前の鎖の未解決（High ${open.high}、Medium ${open.medium}）はこのレビューが引き継いだ。前の鎖の起点からこのレビューの起点（${chainBase.slice(0,9)}）までは、Gitの履歴ではbaseの進行だけに見える。それがPRの実際のmerge baseかはmerge-checkだけがGitHubで確かめ、通ると前の鎖の記録を解決する（それまで記録は未解決のまま）。`;
   }
   const questionBranches=branch===null?reviewQuestionBranches(worktree,branch,run.status.detachedBranches??[],snapshots):branches;
   const records=questionRecordsInRange(worktree,r.head,evidence.initial.items[0].status.diff.mergeBase,questionBranches,{snapshots});
   if(questionCoverageProblem(records,entries,evidence))return {problem:'先行レビューの質問が今回の証跡鎖に含まれていないため、提出案内を出さない。元の質問と処置を確認する。'};
   const lines=completedLines(run.status,{cmd,run,...options,...(baseNote?{notes:[...(options?.notes??[]),baseNote]}:{}),questions:evidence.questions,cli,verified:{entries:evidence.last.items,files}});
   verifyRetainedSplitSnapshots(snapshots);return {lines,approved:submittable(run.status,evidence)};
  }catch(error){return {problem:error.message};}
 };
 // Replay an unchanged HEAD unless the caller explicitly requests a reached question to be rechecked.
 const sameHeadQuestion=last&&last.status.targetHead===r.head&&noOpenFindings(last.status)&&Boolean(o.inScopeQuestions?.length);
 if(last&&last.status.targetHead===r.head&&!retryHashes.length&&!sameHeadQuestion){
  const evidence=reviewChain(last);
  if(!evidence.ok){stdout.push(`ASC review-run: 前回のレビューの証跡鎖を再提示できない（${oneLine(evidence.reason,600)}）。`);return stopped();}
  const remembered=(last.status.review.inScopeQuestions??[]).map(q=>q.id).filter(id=>!(o.inScopeQuestions??[]).includes(id));
  const nextCmd=remembered.length?reviewRunCommands({cli,worktree,args:[...args,...remembered.flatMap(id=>['--in-scope-question',id])]}):cmd;
  const options={cmd:nextCmd,again:true,notes:runNotes(last)},submission=noOpenFindings(last.status)?submissionLines(last,options):null;
  if(submission?.problem){stdout.push(`ASC review-run: ${submission.problem}`,...questionReportLines(last.status,evidence.questions));return stopped();}
  stdout.push(...(submission?.lines??completedLines(last.status,{run:last,...options,questions:evidence.questions,cli})));
  if(submission?.approved)stderr.push(actionRules('reviewed'));
  return done(0);
 }
 // The authorization rules (risk-check's `authorization`) come before the Reviewer is started: the parent reads them and
 // checks the change first. --authorization-read says it did; the chain keeps that (a marker in the run directory).
 // #2179 (astra M1): the flag counts only after this command printed the rules for this worktree at HEAD or an ancestor
 // of it (AUTHZ_SHOWN: one HEAD per line); given before that, the rules are printed and the call stops as without it.
 // The chain's mark is taken from its completed runs only (a failed launch does not hand it on), for an ancestor of HEAD.
 const shown=linesOf(path.join(stateDir,AUTHZ_SHOWN)).some(h=>h===r.head||isAncestor(worktree,h,r.head));
 const kept=recheck&&runs.slice(Math.max(0,chainStart)).some(run=>usable(run)&&linesOf(path.join(run.dir,'authorization-read')).some(h=>h===r.head||isAncestor(worktree,h,r.head)));
 const authorizationRead=(o.authorizationRead&&shown)||kept;
 if(!recheck&&r.path==='light'&&!forcedFull&&!initialRetry){
  let open,questions,snapshots;
  try{({open,questions,snapshots}=lightJudgement(worktree,{stateDir,head:r.head,base:r.mergeBase}));}
  catch(error){stdout.push(`ASC review-run: ${error.message}`);return stopped();}
  if(open){
   stdout.push(`ASC review-run: 先行レビューに未解決の指摘がある（High ${open.high}、Medium ${open.medium}）。既存のレビューを再確認する。${allowedRestart()}`);
   return stopped();
  }
  if(questions.length){stdout.push('ASC review-run: 先行レビューの質問があるためlightで提出できない。質問の発行元の証跡と処置を確認し、完全なレビュー証跡をmerge-checkへ渡す。');return stopped();}
  const saved=saveResult(r);
  // (CodeRabbit 5th on cddaf73c3) The verdict stays light; a record the Stop hook cannot read is said, with the way on.
  try{if(!saved||!recordLight(stateDir,{head:r.head,base,mergeBase:r.mergeBase,result:saved},snapshots)){verifyRetainedSplitSnapshots(snapshots);stderr.push(LIGHT_UNRECORDED(stateDir));}}
  catch(error){stdout.push(`ASC review-run: ${error.message}`);return stopped();}
  stdout.push(verdictLine(r,saved));stderr.push(actionRules('submit'));
  return done(0);
 }
 stdout.push(`ASC risk-check: path=${r.path} head=${String(r.head).slice(0,9)} — ${recheck?`再確認が要る（前回 ${last.outputDir}）`:'独立レビューが要る'}。理由: ${reason}`);
 if(r.authorization&&!authorizationRead){
  try{fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.appendFileSync(path.join(stateDir,AUTHZ_SHOWN),`${r.head}\n`,{mode:0o600});}catch{/* not marked: the rules come once more */}
  stdout.push(r.authorization.note,...r.authorization.guidance,`ASC review-run: 認可の判断を書いた行を変える差分なので、Reviewerを起動していない${o.authorizationRead?'（--authorization-readは、この命令が規則を示した後の呼出しでだけ数える。今示した）':''}。上の規則で実装を確かめ、同じ命令に--authorization-readを足して実行する（直したなら、testの後にcommitする形で: ${cmd('authorized')}）: ${cmd('authorization')}`);
  return done(2);
 }
 // The request. A first review: the file the parent names, the Issue, or (#2179, astra H7) the request this command takes
 // from the session's record itself, so the parent writes no file. A re-check: the request of the chain.
 // deps.sessionTexts (texts without times) is the older test seam: such a record has no start to identify.
 const current=()=>deps.session?deps.session():deps.sessionTexts?(t=>({sessionId:null,entries:t.texts?t.texts.map(text=>({text,at:NaN,uuid:null})):null,reason:t.reason}))(deps.sessionTexts()):sessionEntries();
 const originOf=()=>deps.origin?deps.origin():readOrigin(stateDir);
 // #2179 (astra A-M1, C-M1, B-H4): the start of the work is read from the record of the session that made the worktree
 // (origin.sessionId), also when another session runs this call (a resumed or handed-over work): the request needs no
 // file there, and a file is checked against the real start. What the current session's user said is then given as
 // prompts that may belong to this work (never dropped).
 const recordOf=id=>deps.sessionOf?deps.sessionOf(id):deps.session||deps.sessionTexts?null:sessionEntries({sessionId:id});
 const identify=()=>{
  const origin=originOf(),cur=current(),other=origin?.sessionId&&origin.sessionId!==cur.sessionId?recordOf(origin.sessionId):null,made=other??cur;
  const request=sessionRequest({origin,session:made,boundary:(deps.boundary??originBoundary)(worktree,origin),until:(deps.until??originNext)(worktree,origin),resumed:other&&cur.entries?cur.entries:[]});
  return {request,checked:made.entries?made:cur,cur};
 };
 let promptFile,original,originalLabel,issue,issueNumber=o.issue,issueUnread=null,identified,additions=[],added=[],seenAt=0,since=Infinity;
 if(recheck){
  promptFile=last.status.promptFile;
  if(typeof promptFile!=='string'||!fs.existsSync(promptFile)){stdout.push(`ASC review-run: 前回のレビューの依頼file（${promptFile}）を読めない。再確認には同じ依頼が要る。Reviewerを起動していない。${openOf(last)>0?'依頼fileを元に戻して同じ命令を実行する。戻せなければ、未解決の指摘とこの状況を判断者へ報告し、認められた場合だけhost-sessionで変更の全体を新しい初回からレビューする（review.md。未解決の指摘はその依頼に引き継がれ、merge-checkが確かめる。未解決の指摘がある間は--restartを受け付けない）。'+restart():'新しい初回からやり直すなら--restartと元要求（--request-file か --issue）を付ける。'}`);return done(2);}
  // What the user said after the first review is part of the request the re-check judges against (never dropped in
  // silence), whatever the first request came from (the record, a file, an Issue: astra A-H6).
  const found=identify();identified=found.request;
  if(bound?.session&&identified.ok&&identified.startDigest!==bound.session.start){stdout.push(`ASC review-run: この会話の記録の作業開始の発話が、前回のレビュー（${last.outputDir}）の鎖の初回の依頼と違う。古い依頼のまま再確認しない。Reviewerを起動していない。別の作業なら、前の鎖のHigh・Mediumを解決した後に--restartで初回からレビューする。`);return done(2);}
  // (CodeRabbit on #2313) The re-check extends the request of `last` (its promptFile), so it adds the prompts after the
  // last one that request holds (kept beside it in that run directory), not after the first review's: each once.
  const seen=readJson(path.join(last.dir,SEEN_FILE))?.at;
  // #2442 (CodeRabbit on 23d58a2f2 and 686238ae5): a chain whose first review host-session wrote into the record (with
  // no binding, or the binding of the chain it carried) has no point its request file was read to: the time of that
  // binding belongs to the older request, which the new file need not hold. Every prompt of this work after its start
  // is a candidate; the ones from before that first review that its request holds in full are left out (it was written
  // then), and nothing after it is (a prompt repeated later is a new instruction). Without an identified start nothing
  // can be placed: said, not dropped.
  const firstRun=runs[Math.max(0,chainStart)],hostFirst=!(bound&&!bound.adopted&&chainDir===firstRun?.dir),firstAt=Date.parse(firstRun?.status?.startedAt??'');
  // A first review asked with the request file the guidance wrote for its run (restart-<NNN>.md) holds what the review
  // in force had read: the next prompts are the ones after that point (restart-<NNN>.json), as when that chain went on.
  const sameFile=(a,b)=>{try{return fs.realpathSync(a)===fs.realpathSync(b);}catch{return false;}};
  const restartFile=hostFirst&&firstRun?path.join(stateDir,`restart-${path.basename(firstRun.dir)}.md`):null;
  const sourceAt=restartFile&&sameFile(restartFile,firstRun.status?.promptFile)?readJson(restartFile.replace(/\.md$/,'.json'))?.at:undefined;
  since=Number.isFinite(seen)?seen:!hostFirst&&Number.isFinite(bound?.at)?bound.at:Number.isFinite(sourceAt)?sourceAt:hostFirst&&identified.ok?-Infinity:Infinity;
  if(hostFirst&&!Number.isFinite(seen)&&!Number.isFinite(sourceAt)&&!identified.ok)stdout.push(`ASC review-run: この鎖の初回はreview-runが始めたものでなく、会話の記録からも作業の開始を特定できない（${identified.reason}）。初回の後の利用者の発話を再確認の依頼に加えていない。追記があれば初回の依頼file（${promptFile}）に足してから同じ命令を実行する。`);
  // A long prompt is held when the request holds its text; a short one ("はい、進めて") only as a whole line, so a short
  // word inside another sentence is never taken for it (CodeRabbit on e9b5a58e5). What is left out is in the request.
  let held='',heldLines=new Set();if(hostFirst)try{const text=fs.readFileSync(promptFile,'utf8');held=flat(text);heldLines=new Set(text.split(/\r?\n/).map(norm));}catch{/* unreadable: stopped above */}
  const heldBefore=e=>hostFirst&&!Number.isFinite(sourceAt)&&!(e.at>=firstAt)&&(norm(e.text).length>=MIN_TEXT?held.includes(flat(e.text)):heldLines.has(norm(e.text)));
  additions=(identified.ok?identified.additions:(found.cur.entries??[]).filter(e=>Number.isFinite(e.at)).map(e=>({...e,unsure:true}))).filter(e=>e.at>since&&!heldBefore(e));
 }else{
  // (CodeRabbit on #2313) The next call reads the record from the last prompt this request holds: with an identified start,
  // every prompt after it is in the request (taken with the start, or beside a file), so that is lastAt. (CodeRabbit 2nd)
  // Without one, the request holds no prompt of the record (an Issue, a file): none is marked read, and the re-check
  // gives them all under the heading of prompts it cannot place.
  const found=identify(),sess=found.checked;identified=found.request;seenAt=identified.ok?identified.lastAt:0;
  let fileRest='';
  if(o.requestFile!==undefined){
   original=fs.readFileSync(path.resolve(o.requestFile),'utf8');if(!original.trim())throw Error(`review-run: --request-file ${o.requestFile} is empty; write the original text of the request to it`);
   originalLabel=path.resolve(o.requestFile);
   // The file is checked against the start of the work in the conversation's record. The two stops are different:
   // a mismatch (the start is known and the file lacks it), and a start that cannot be told with a file holding none
   // of the user's prompts in full.
   const check=originalCheck(original,identified,sess);
   if(!check.ok&&check.kind==='mismatch'){stdout.push(`ASC review-run: 不一致：--request-file（${o.requestFile}）は、この作業の開始の発話（worktree-createの直前の利用者の発話）を全文では含まない（要約・抜粋・別の依頼）。Reviewerを起動していない。--request-fileを外して実行すれば、この命令が会話の記録から原文を取り込む。その発話がこの作業の要求でない場合だけ、--issue <N>で元要求のIssueを渡す。欠けている文: ${check.missing.map(x=>`「${oneLine(x,80)}」`).join(' ')}`);return stopped();}
   if(!check.ok){stdout.push(`ASC review-run: 特定できない：この作業の開始の発話を会話の記録から特定できず（${check.reason}）、--request-file（${o.requestFile}）はこのsessionの利用者の発話のどれも全文では含まない（要約・抜粋）。Reviewerを起動していない。元要求がIssueにあるなら--issue <N>で渡す。無ければ、利用者の依頼の原文を一字も変えずにfileへ書く（原文が手元に無ければ止めて利用者に求める。照合を通すために要約や別の依頼を足さない。記録に${MIN_TEXT}字以上の発話が無ければ、短い発話はその発話だけを書いたfileで照合する）。`);return stopped();}
   if(check.unverified)stdout.push(`ASC review-run: 元要求の原文を会話の記録と照合できなかった（${check.unverified}）。fileの内容をそのまま依頼に入れた。`);
   if(identified.ok){
    // #2179 (CodeRabbit on #2313): what the user said after the start, before this first review, is part of the request
    // also beside a file. The file stays as given; the prompts it does not hold go in a section of their own.
    const held=flat(original);fileRest=held.replace(flat(identified.start),'');
    const extra=identified.additions.filter(e=>!(norm(e.text).length>=MIN_TEXT&&held.includes(flat(e.text))));
    if(extra.length){
     added=additionParts(extra,'### fileの後の利用者の発話（会話の記録からreview-runが取り込んだ原文。fileには無い。元要求への追記として扱う。古い順）');
     stdout.push(`ASC review-run: fileに無い、その後の利用者の発話${extra.length}件を、会話の記録から別の節で依頼に加えた（fileは変えていない）。`);
    }
   }
  }else if(identified.ok){
   original=identified.text;originalLabel=CAPTURED;
   stdout.push(`ASC review-run: 元要求の原文を会話の記録から取り込んだ（作業開始の発話「${oneLine(identified.start,40)}」${identified.earlier.length?`、その前の発話${identified.earlier.length}件`:''}${identified.additions.length?`、追記${identified.additions.length}件`:''}）。`);
  }else if(o.issue===undefined){
   // Neither the record nor an Issue nor a file: never launched (a review without the request cannot find what is missing).
   stdout.push(`ASC review-run: 特定できない：元要求の原文を会話の記録から特定できない（${identified.reason}）。原文なしではReviewerを起動しない。次のどちらかで元要求を渡す。`);
   // #2448: the Issue this worktree was made for (worktree-create recorded it) is filled in, so the parent copies the line.
   // Where a prompt was not taken (it names another Issue, or is a question), it may still be this work's request (「#2434で
   // 見つけた問題を起票して直して」): the line that gives it in a file beside the Issue comes before the file alone.
   const recorded=originOf()?.issue,known=Number.isSafeInteger(recorded)&&recorded>0,skipped=/直前の利用者の発話「/.test(identified.reason);
   const issueLine=(line=>known?line.replace(/<N>$/,String(recorded)):line)(cmd('issue'));
   stdout.push(`ASC review-run: 元要求がIssueの本文にあるなら: ${issueLine}`);
   if(skipped&&known)stdout.push(`ASC review-run: 取り込まなかった発話がこの作業の依頼なら（見つけた問題を起票して直す依頼等）、その発話を一字も変えずに書いたworktreeの外のfileをIssueと併せて渡す: ${issueLine} --request-file '<原文の絶対path>'`);
   stdout.push(`ASC review-run: 無ければ${skipped&&!known?'（取り込まなかった発話がこの作業の依頼なら、その発話を含めて）':''}、利用者の依頼の原文を一字も変えずに書いたworktreeの外のfileを渡す（要約しない。原文が手元に無ければ止めて利用者に求める）: ${cmd('file')}`);
   return done(2);
  }
  // #2179 (astra C-H3, CodeRabbit on #2313): a start that only points at an Issue (「#42を実装して」) is not the request: the
  // Issue's body is. Judged on the start itself, whatever else the call has (--issue, earlier prompts). Its body is read
  // (the parent adds no argument); where it cannot be read, the review goes on only when the request is somewhere else:
  // a prompt before the start that names the Issue, this work's own after it, or the file's text beside the start, that carries a request
  // of its own (ownRequest). Prompts that may belong to another matter (the unsure ones) do not count.
  const pointed=identified.ok?issueReference(identified.start):null;
  // A start that names the Issue's repository (a URL, owner/repo#N) is read only when that is the worktree's: the same
  // number of the worktree's repository is another Issue (foreign: why not). The worktree's repository, once.
  let own;const ownRepository=()=>{if(own===undefined){try{own={repository:repositoryOf(worktree)};}catch(error){own={error};}}if(own.error)throw own.error;return own.repository;};
  const named=pointed??(identified.ok&&o.issue!==undefined?o.issue:null);
  const foreign=named!==null?foreignIssue(identified.start,named,ownRepository):null;
  if(o.issue!==undefined){let r;try{r=ownRepository();}catch{r={host:"未確認",repo:"origin"};}stdout.push(`ASC review-run: --issueの取得先: ${r.host}/${r.repo} Issue #${o.issue}（worktreeのorigin）。開始の発話が別の参照先を意図する場合は--request-fileでその原文と本文を渡す。`);}
  if(foreign!==null&&o.issue!==undefined){
   stdout.push(`ASC review-run: 不一致：作業開始の発話は別のrepositoryのIssueを指すか、そのrepositoryをこのworktreeのrepositoryと照合できない（${oneLine(foreign,300)}）。--issue #${o.issue} はこのworktreeのrepositoryのIssueとして読むので、同じ番号の別のIssueを元要求にしない。Reviewerを起動していない。`,
    `ASC review-run: worktreeのorigin（git -C ${shellArg(worktree)} remote get-url originで確かめる）と発話のIssueのrepositoryを確かめる。発話のIssueが要求なら、worktreeの外のfileに、作業開始の発話の原文を一字も変えずに書き、その後に「${BODY_HEADING(named)}」の行を置いて、その下にそのIssueの本文を一字も変えずに書いて、--issueを外して--request-fileで渡す: ${cmd('file')}`);
   return done(2);
  }
  // (CodeRabbit 3rd on 970122229) The start names the Issue that is the request: another --issue is not put in its place.
  if(pointed!==null&&o.issue!==undefined&&o.issue!==pointed){
   stdout.push(`ASC review-run: 不一致：作業開始の発話はIssue #${pointed} を指すが、--issueは #${o.issue}。参照先を黙って置き換えない。Reviewerを起動していない。開始の発話のIssueが要求なら、--issueを外して実行する（その本文を読む）: ${cmd('bare')}`,
    `ASC review-run: Issue #${o.issue} が要求なら、開始の発話と食い違うので、どちらが要求かを利用者に確かめる。`);
   return done(2);
  }
  // (CodeRabbit 3rd on 970122229) A body the parent wrote into the file under the heading BODY_HEADING is the Issue's, given
  // as such: it stands in for the unread Issue whatever its length (a short body is a request too). Provisional (仮置き).
  // (astra・Fable on 970122229, M3) The heading is a line of its own (LF or CRLF), and the body is the text on the lines below it:
  // 「## Issue #42 の本文（未取得）」 is not the heading, and a heading with nothing under it is no body.
  const lines=pointed!==null&&o.requestFile!==undefined?original.split(/\r?\n/):[],bodyAt=lines.findIndex(line=>line.trimEnd()===BODY_HEADING(pointed));
  const givenBody=bodyAt>=0&&lines.slice(bodyAt+1).join('\n').trim().length>0;
  // Prose can contain a repository or a path; do not infer which. The parent explicitly chooses the source.
  if(pointed!==null&&o.issue===undefined&&!(o.requestFile!==undefined&&(givenBody||ownRequest(fileRest)))&&repositoryAmbiguous(identified.start)){
   let target;try{const r=ownRepository();target=`${r.host}/${r.repo} Issue #${pointed}`;}catch(error){target=`originを解決できない（${oneLine(error.message,200)}）`;}
   stdout.push(`ASC review-run: 開始の発話にrepositoryまたはpathらしい表記がある。自由な文からrepositoryを推測しない。自動取得の候補: ${target}。Reviewerを起動していない。`,
    `ASC review-run: originと元要求の参照先を確かめ、この候補が正しければ --issue ${pointed} を明示する: ${cmd('bare')} --issue ${pointed}`,
    `ASC review-run: 別repositoryの要求なら、開始の発話の原文と「${BODY_HEADING(pointed)}」の下にその本文をfileへ書き、--request-fileで渡す: ${cmd('file')}`);
   return done(2);
  }
  // (CodeRabbit 2nd on #2313) What stands in for the body is only text the Reviewer gets that is this work's: the file
  // beside the start, this work's own prompts after it (both in the request), and a prompt before the start that names
  // the same Issue (one that does not may be another matter). Such a prompt is put in the request when a file is given.
  // A prompt that names another repository's Issue of the same number is not about this one (nor one whose repository
  // cannot be told).
  const ownOrNull=()=>{try{return ownRepository();}catch{return null;}};
  const related=pointed!==null?identified.earlier.filter(text=>ownRequest(text)&&mentionsIssue(text,pointed,issueRefs(text).some(r=>r.repository)?ownOrNull():null)&&foreignIssue(text,pointed,ownRepository)===null):[];
  // Earlier location-like prose can supply useful context, but cannot alone substitute for an unread Issue.
  // An explicit Issue reference to the verified origin is evidence of identity; its number alone is ambiguous here.
  const earlierBody=related.filter(text=>!repositoryAmbiguous(text)||issueRefs(text).some(r=>r.number===String(pointed)&&r.repository&&sameRepository(r.repository,ownOrNull())));
  const elsewhere=pointed!==null&&(givenBody||[...earlierBody,...identified.additions.filter(e=>!e.unsure).map(e=>e.text),fileRest].some(ownRequest));
  if(pointed!==null&&original!==undefined&&originalLabel!==CAPTURED){
   const held=flat(original),missing=related.filter(text=>!held.includes(flat(text)));
   if(missing.length)added=[`### 作業開始より前の発話（Issue #${pointed} を挙げる。会話の記録からreview-runが取り込んだ原文。fileには無い。古い順）`,'',missing.join('\n\n---\n\n'),'',...added];
  }
  // A stop on the repository (the Issue is another repository's, or the worktree's repository cannot be told) is not
  // changed by running the same command: what to check is said, and the file is the way when the Issue is elsewhere.
  const pointedStop=(number,reason,repository=false)=>{
   stdout.push(`ASC review-run: 作業開始の発話はIssue #${pointed} を指すだけで、${number===pointed?'その':`--issueのIssue #${number} の`}本文を読めない（${reason}）。会話にもfileにも、ほかに要求の文が無い。受入条件の無いままReviewerを起動しない。${repository
     ?`同じ命令を繰り返しても変わらない。Issueが別のrepositoryにあるなら、次の行のとおりfileで渡す（--request-file）。worktreeのorigin（git -C ${shellArg(worktree)} remote get-url originで確かめる）と、IssueのあるrepositoryとをGitHubで確かめ、originが誤っていれば直して同じ命令を実行する: ${cmd('retry')}`
     :`ghでIssueを読める状態にして同じ命令を実行する: ${cmd('retry')}`}`,
    // (CodeRabbit on #2313) The file is checked against the start, so it holds both: the Issue's body alone is a mismatch.
    // (CodeRabbit 2nd on #2313) A call that gave a file (it holds the start: it passed the check) appends the body to it.
    o.requestFile!==undefined
     ?`ASC review-run: ghを使えないHostでは、渡したfile（${path.resolve(o.requestFile)}）の末尾に「${BODY_HEADING(number)}」の行を足し、その下にIssue #${number} の本文を一字も変えずに追記して（開始の発話はそのまま残す。要約しない）、同じ命令を実行する: ${cmd('retry')}`
     // (CodeRabbit 5th on cddaf73c3) The same heading as the branch above: a short body (「空欄を拒否する。」) is taken as
     // the Issue's only under it, so the first way back names it too.
     :`ASC review-run: ghを使えないHostでは、worktreeの外のfileに、作業開始の発話の原文を一字も変えずに書き、その後に「${BODY_HEADING(number)}」の行を置いて、その下にIssue #${number} の本文を一字も変えずに書いて渡す（開始の発話は照合に使う。要約しない）: ${cmd('file')}`);
   return done(2);
  };
  // The body is read unless the given file itself carries the request beside the start.
  if(pointed&&o.issue===undefined&&(originalLabel===CAPTURED||!(givenBody||ownRequest(fileRest)))){
   issueNumber=pointed;
   try{if(foreign!==null)throw repositoryError(foreign);issue=issueOf(worktree,pointed);stdout.push(`ASC review-run: 作業開始の発話はIssue #${pointed} を指すだけなので、その本文を取り込んだ。`);}
   catch(error){
    const reason=oneLine(error?.message,300);
    if(!elsewhere)return pointedStop(pointed,reason,error?.code===ISSUE_REPOSITORY);
    issueUnread=reason;stdout.push(`ASC review-run: ${issueUnreadNote(pointed,reason)}`);
   }
  }
  // #2179 (x2179all: 5 of 5 parents added --issue, gh was not there, the call threw and told them to write a file, and
  // that file failed the check: 2 lost turns each). An Issue that cannot be read stops the call only where the review
  // would go without the request it needs:
  // - the request is in the record (taken from it, or a file that holds its start in full): go on, and say in the
  //   request and the output that the Issue was not read; unless that start only points at an Issue and nothing else
  //   carries a request (above);
  // - the Issue is the only request: stop, with this call again as the command (gh has to read it);
  // - a file nothing was checked against: stop (the Issue may hold what the file lacks), with the call without --issue.
  if(o.issue!==undefined){
   try{issue=issueOf(worktree,o.issue);}
   catch(error){
    const reason=oneLine(error?.message,300);
    if(identified.ok){if(pointed&&!elsewhere)return pointedStop(o.issue,reason,error?.code===ISSUE_REPOSITORY);issueUnread=reason;stdout.push(`ASC review-run: ${issueUnreadNote(o.issue,reason)}`);}
    else if(original!==undefined){
     stdout.push(`ASC review-run: Issue #${o.issue} を読めない（${reason}）。--request-fileの内容は会話の記録と照合できていない（${identified.reason}）ので、Issueを黙って落とさない。Reviewerを起動していない。`,
      `ASC review-run: fileが元要求の全文（Issueの本文を含む）なら、--issueを外した同じ命令を実行する: ${cmd('bare')}`);
     return done(2);
    }else{
     stdout.push(`ASC review-run: Issue #${o.issue} を読めない（${reason}）。会話の記録からも元要求の原文を特定できない（${identified.reason}）ので、Reviewerを起動していない。ghを使えないHostでは、利用者の依頼の原文を一字も変えずに書いたworktreeの外のfileを--issueの代わりに渡す（要約しない。原文が手元に無ければ止めて利用者に求める）: ${cmd('file')}`,
      `ASC review-run: ghでIssueを読める状態にして（ghのinstall・\`gh auth login\`・Issue番号とrepositoryの確認）同じ命令を実行する: ${cmd('retry')}`);
     return done(2);
    }
   }
  }
 }
 // The verification runs here (a first review), so the parent does not run the tests a turn before to write their result.
 // A re-check runs the declared test in host-session (recheckTestGate) before its launch.
 // A --test-command given to the first review is kept in its run directory and run again before each re-check when HEAD
 // declares no testCommand (host-session's gate then runs nothing), so a re-check call needs no test in front of it.
 // #2179 (astra M2): a declaration that the fix removed from HEAD does not drop the verification: the base still declares
 // it, so it runs here (host-session's gate reads HEAD and would run nothing).
 // #2179 (astra A-M2, B-H3): how the chain was verified is in its binding (test: the parent's command, or null), read with
 // the binding itself (a binding that cannot be read stopped above), so a lost command is never "nothing to run".
 const requestSource=recheck?null:originalRequestParts({original,added,issue,issueNumber,issueUnread,requestFile:originalLabel}).join('\n');
 const requestSha256=requestSource===null?null:sha256Of(issueUnread?stableRequestSource(requestSource,issueNumber):requestSource);
 if(initialRetry&&initialRetry.bindings.some(({binding,requestFile})=>{
  if(String(binding.issue??'')!==String(issueNumber??'')||binding.base!==base||binding.requestFile!==(o.requestFile!==undefined?digest(original):null)||binding.session?.start!==(o.requestFile===undefined&&identified?.ok?identified.startDigest:undefined))return true;
  if(binding.requestSha256===requestSha256)return false;
  // Older initial bindings lack the exact source hash. Only the original persisted request itself can establish it.
  try{
   const old=fs.readFileSync(requestFile,'utf8'),boundary=`\n## 対象\nworktree: ${worktree}\nbase: ${base}（merge-base ${r.mergeBase}）\nHEAD: ${r.head}\n`;
   const offset=old.indexOf(boundary);
   if(offset<0||offset!==old.lastIndexOf(boundary))return true;
   const prior=old.slice(0,offset);
   if(binding.requestSha256!==undefined&&binding.requestSha256!==sha256Of(prior)&&binding.requestSha256!==sha256Of(stableRequestSource(prior,issueNumber)))return true;
   return issueUnread?stableRequestSource(prior,issueNumber)!==stableRequestSource(requestSource,issueNumber):prior!==requestSource;
  }catch{return true;}
 })){
  stdout.push('ASC review-run: 未完了の分割初回レビューと元要求が一致しない。Reviewerを起動していない。');return stopped();
 }
 const storedTest=typeof bound?.test==='string'&&bound.test?bound.test:null;
 const headDeclares=()=>hasTestCommand(localConfig(worktree,r.head)),baseConfig=()=>localConfig(worktree,base);
 let verification=null;
 // The test --pre-commit ran on the tree that is HEAD now is this call's verification (not run a second time).
 if(pre&&pre.head===r.head){
  verification=testPassed(pre.x,`commitの前に作業treeで実行（commitしたHEAD ${r.head}と同じ内容）`,{head:r.head,command:pre.command});
 }else if(!recheck){
  verification=verify({worktree,base,head:r.head,r,o,decide});
  if(!verification.ok){stdout.push(verification.message);return stopped();}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&hasTestCommand(baseConfig())){
  verification=verify({worktree,base,head:r.head,r,o:{...o,testCommand:undefined,noTest:undefined},decide});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&(storedTest||o.testCommand!==undefined)){
  // The chain's own command; or, for a chain verified by none (--no-test), the one the parent gives now.
  verification=verify({worktree,base,head:r.head,r,o:{...o,testCommand:storedTest??o.testCommand,noTest:undefined},config:null,decide});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&!bound){
  // #2442 (r0-Q1): a chain with no binding (its first review not started by review-run, and not carrying a chain of this
  // record) has no recorded test: the call is verified by --no-test or stops asking for --test-command, never "run".
  verification=verify({worktree,base,head:r.head,r,o,config:null,decide});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&bound?.verification==='unrun'){
  // A chain that began without a verification: a fix that brought tests is verified (the first review's reason no longer holds).
  const evidence=testEvidence(worktree,r.head);
  if(evidence){stdout.push(`ASC review-run: この鎖は検証なしで始まったが、今のHEADにはtestがある（${evidence}）。検証せずに再確認しない。Reviewerを起動していない。testの命令を付けて実行する: ${cmd('next')} --test-command '<testの命令>'`);return done(2);}
 }
 const runDir=newRunDir(stateDir,history),outputDir=path.join(runDir,'review');
 if(!recheck)fs.writeFileSync(path.join(runDir,BINDING_FILE),JSON.stringify({schema:BINDING_SCHEMA,issue:issueNumber??null,base,requestSha256,requestFile:o.requestFile!==undefined?digest(original):null,
  session:o.requestFile===undefined&&identified?.ok?{start:identified.startDigest}:null,at:seenAt,
  // (CodeRabbit on #2313) How sure the verification was and what ran are kept apart: a command whose output showed no count
  // (no-evidence) is still the chain's command, run again before each re-check.
  verification:verification?.unrun?(verification.unrunWhy??'unrun'):'run',test:verification?.source==='given'?o.testCommand:null})+'\n',{flag:'wx',mode:0o600});
 // How this run is verified: by this call (its result), by host-session's gate (HEAD declares the test), else as the chain.
 let verified=verification?(verification.unrun?(verification.unrunWhy??'unrun'):'run'):headDeclares()?'run':(bound?.verification??'run');
 const adoptedTest=recheck&&!storedTest&&verification?.source==='given'&&typeof o.testCommand==='string'?{test:o.testCommand}:recheck&&!bound&&verification?.unrun&&typeof o.noTest==='string'?{noTest:o.noTest}:{};
 fs.writeFileSync(path.join(runDir,VERIFIED_FILE),JSON.stringify({verification:verified,...adoptedTest})+'\n',{flag:'wx',mode:0o600});
 // The last prompt of the user that this run's request holds (the next re-check adds only what came after it).
 const heldAt=recheck?Math.max(since,...additions.map(e=>e.at)):seenAt;
 if(Number.isFinite(heldAt))fs.writeFileSync(path.join(runDir,SEEN_FILE),JSON.stringify({at:heldAt})+'\n',{flag:'wx',mode:0o600});
 // A re-check with the parent's notes (a finding it disputes with its basis) or the user's later prompts: a request of
 // this run, the previous request unchanged plus them, so the Reviewer of the re-check judges them.
 // The remediation's warnings use the previous reviewed HEAD. Only a complete, equal-base full-PR observation can
 // establish that a previous warning is absent in the current check; old prompt headings are not warning items.
 const designBase=r.mergeBase,designScopes=reviewDesignScopes(worktree,designBase,recheck?last.status.targetHead:null,deps.designWarnings);
 const design=recheck?compareDesignWarnings({...designScopes,previous:priorDesignSnapshot(last,designBase)}):designScopes.current.lines.filter(l=>l!==DESIGN_QUESTION);
 if(recheck&&(o.uncertain.length||additions.length||verification||design.length)){
  const round=(last.status.review.round??0)+1;
  const notes=`\n\n## 再確認${round}の前の親の記載（データ。Reviewerが判定する）\n`
   +(additions.length?additionParts(additions,'### 初回のレビューの後の利用者の発話（会話の記録からreview-runが取り込んだ原文。元要求への追記として扱う。古い順）').join('\n')+'\n':'')
   +(verification?`### 是正の後の検証（ASCがこの呼出しの中で実行した結果）\n${bullets(verification.request,'- （記載なし）')}\n`:'')
   +(o.uncertain.length?`### 指摘への反論・不確実な点（点・処置・根拠）\n${bullets(o.uncertain,'- （記載なし）')}\n`:'')
   +(design.length?`### 設計の警告（前回HEAD ${last.status.targetHead} からの是正差分の機械検査と、全変更での警告の比較。止めない）\n${design.join('\n')}\n`:'');
  const own=path.join(runDir,'request.md');fs.writeFileSync(own,fs.readFileSync(promptFile,'utf8')+notes,{flag:'wx',mode:0o600});promptFile=own;
  if(additions.length)stdout.push(`ASC review-run: 初回のレビューの後の利用者の発話${additions.length}件を、追記として再確認の依頼に入れた。`);
 }
 if(!recheck){
  promptFile=path.join(runDir,'request.md');
  fs.writeFileSync(promptFile,reviewRequest({original,added,issue,issueNumber,issueUnread,requestFile:originalLabel,worktree,base,mergeBase:r.mergeBase,head:r.head,reasons:r.reasons??[],verified:verification.request,uncertain:o.uncertain,design}),{flag:'wx',mode:0o600});
 }
 if(o.authorizationRead&&shown)fs.writeFileSync(path.join(runDir,'authorization-read'),`${r.head}\n`,{mode:0o600});
 if(o.restart)fs.writeFileSync(path.join(runDir,RESTART_MARK),`${r.head}\n`,{flag:'wx',mode:0o600});
 const stem=o.name??(recheck?strippedName(last.status.name):(o.issue?`#${o.issue}`:path.basename(worktree).replace(/^\d{8}_\d{6}-/,'')))??'review';
 const name=`${stem||'review'} ${recheck?`再確認${(last.status.review.round??0)+1}`:'独立レビュー'}`;
 const hsArgs=['claude',worktree,'--name',name,'--prompt-file',promptFile,'--output-dir',outputDir,...(recheck?['--previous-review',last.outputDir]:['--diff-base',base]),...(o.timeout?['--timeout-ms',o.timeout]:[]),
  ...(o.inScopeQuestions??[]).flatMap(id=>['--in-scope-question',id]),
  // (CodeRabbit 2nd on #2313) host-session starts only at the HEAD verified here (its own reading of HEAD is compared).
  // (CodeRabbit 5th on cddaf73c3) and only on a clean tree: an untracked file made after the check below is not reviewed.
  '--expect-head',r.head,'--expect-clean'];
 // #2179 (CodeRabbit on #2313): the HEAD launched is the HEAD verified. A commit made since risk-check and the test (by
 // another call, a hook, the parent) would be reviewed without them: no launch, the run removed (it is not a review), and
 // the same call again judges the new HEAD. Checked here and again by host-session where it reads HEAD (--expect-head).
 // (CodeRabbit 3rd on 970122229) The tree too: a file made since the test (tracked or not) would be in the diff unverified.
 const launchHead=git(worktree,['rev-parse','HEAD']),launchStatus=git(worktree,['status','--porcelain']);
 // The tree was clean when this call began (risk-check refuses any change, an untracked file too), so anything now is new.
 if(launchHead===r.head&&launchStatus!==''){
  try{fs.rmSync(runDir,{recursive:true,force:true});}catch{/* an empty run is ignored anyway */}
  stdout.push(`ASC review-run: testの後、起動の直前までにworktreeに未commitの変更か未追跡のfileができた（${oneLine(launchStatus??'git statusを読めない',200)}）。検証していない内容をレビューしない。Reviewerを起動していない。`,retryLine(cmd));
  return done(2);
 }
 let retryMoved=false;
 if(initialRetry)try{retryMoved=currentBranch(worktree)!==initialRetry.branch||git(worktree,['merge-base',base,'HEAD'])!==initialRetry.base;}catch{retryMoved=true;}
 if(launchHead!==r.head||retryMoved){
  try{fs.rmSync(runDir,{recursive:true,force:true});}catch{/* an empty run is ignored anyway */}
  stdout.push(launchHead!==r.head?`ASC review-run: 検証したHEAD ${String(r.head).slice(0,12)}と起動直前のHEAD ${launchHead?launchHead.slice(0,12):'（読めない）'}が違う（risk-checkとtestの後にHEADが変わった）。検証していないHEADをレビューしない。Reviewerを起動していない。`:'ASC review-run: 未完了レビューのbranchまたはmerge baseが検証後に変わった。Reviewerを起動していない。',retryLine(cmd));
  return done(2);
 }
 let state;
 try{
  const options=sessionOptions(hsArgs);
  // #2442: this call made the run directory (newRunDir); a guided host-session claims its own (claimRunDirectory).
  options.runDirOwned=true;
  options.refuseCarriedInitial=true;
  options.allowedRetryHashes=[...new Set([...retryHashes,...(initialRetry?.hashes??[])])];
  options.retryBranch=initialRetry?.branch??retryBranch;
  if(initialRetry)options.retryInitialBase=initialRetry.base;
  // (x2179i) The test --pre-commit ran is the gate's test at this HEAD when the tree declares it: not run again.
  if(recheck&&pre?.gate&&pre.head===r.head)options.recheckTestDone=r.head;
  // (CodeRabbit 2nd on #2313) Also when this call ran the declared test itself: what ran, at which HEAD, is in the
  // result, and only HEAD's own declaration of that command counts.
  if(recheck&&ranDeclared(verification,r.head,localConfig(worktree,r.head)))options.recheckTestDone=r.head;
  // (CodeRabbit 3rd on 970122229) What host-session's gate found is this run's verification: a declared test it could not
  // start (Windows) or that ran past its bound is not a passed one, in the completion and when the same HEAD is shown again.
  options.onRecheckTest=gate=>{if(gate.unconfirmed&&verified==='run'){verified=HOST_UNCONFIRMED;fs.writeFileSync(path.join(runDir,VERIFIED_FILE),JSON.stringify({verification:verified,why:gate.unconfirmed,...adoptedTest})+'\n',{mode:0o600});}};
  state=await runHostSession(options);
 }
 catch(error){
  if(error?.hostSessionOutputDir){stdout.push(stoppedAfterStartNote(error.hostSessionOutputDir),`ASC review-run: ${oneLine(error.message,600)}`,retryLine(cmd));return done(2);}
  // A diff over the limit of one request is split by host-session itself (split.json and its parts in the output
  // directory), so no stop here asks the parent to split it.
  // Stopped before the launch (no status.json): the run directory holds at most the request; remove it so it is not a run.
  try{if(!fs.existsSync(outputDir))fs.rmSync(runDir,{recursive:true,force:true});}catch{/* an empty run is ignored anyway */}
  if(error?.code==='ASC_DESIGN_ESCALATION'){stdout.push(DESIGN_ESCALATION_REPORT);return done(2);}
  if(error?.code==='ASC_OPEN_FINDINGS'){stdout.push(`ASC review-run: 検証中に先行レビューの未解決指摘が増えたため、Reviewerを起動していない。既存の鎖を再確認する。${allowedRestart()}`);return done(2);}
  const lv=last?.status.review.verdict,open=lv?lv.high+lv.medium:0,round=last?.status.review.round??0;
  const transition=recheck?reviewTransitions({kind:last.status.review.kind,round,open}).recheck:null;
  const reached=Boolean(o.inScopeQuestions?.length);
  const limit=transition?.refused==='limit'||transition?.refused==='closed'&&reached&&round>=MAX_RECHECKS;
  stdout.push(`ASC review-run: ${recheck?'再確認':'独立レビュー'}のReviewerを起動していない（host-sessionが起動前に止めた）: ${oneLine(error.message,600)}`);
  stdout.push(limit?(reached&&open===0?'次: 再確認の上限に達したため、対象内となった質問を判断者へ報告する。':`次: ${limitReport(restart())}`)
   :'次: 上の診断を直して同じ命令を実行する（testの失敗ならtestを通してcommitしてから）。直せなければ止めてmergeせず、診断をそのまま利用者へ伝える（自己確認・別Hostへの切替え・読取り制限の無い起動で代えない）。');
  if(!limit)stdout.push(retryLine(cmd));
  return done(1);
 }
 // #2410: the run just reviewed and its chain are read as one judgement; a record it depends on that changed while it was
 // read repeats the reading (bounded), never the test or the Reviewer.
 const {judged,chainProblem,evidence}=retryOnConcurrentChange(()=>{
  const judged=state.status==='completed'?judgeRun(runDir):null;
  let chainProblem=null,evidence=null;
  if(judged&&state.review?.verdict){
   if(judged.state!=='ok')chainProblem=judged.problem??judged.state;
   else try{evidence=reviewChainOnce(judged);if(!evidence.ok)chainProblem=evidence.reason;}catch(error){chainProblem=error.message;}
  }
  return {judged,chainProblem,evidence};
 },{failed:result=>Boolean(result.chainProblem)});
 if(state.status!=='completed'||chainProblem){
  // What stopped the launch, for the Stop hook (a missing login or version is not a review the parent skipped).
  try{fs.writeFileSync(path.join(stateDir,FAILED_FILE),JSON.stringify({head:r.head,cause:state.failure?.cause??null})+'\n',{mode:0o600});}catch{/* not recorded */}
  stdout.push(chainProblem?`ASC review-run: レビュー記録を合格に使えない（${oneLine(chainProblem,600)}）。commitを足さずに同じ命令で再レビューする。`:failureLines(state),retryLine(cmd),hostSessionSummary(state));
  return done(2);
 }
 // The run as the next call reads it (a split review: its parts' record with the summed verdict), for its chain.
 const run=judged.state==='ok'?judged:{dir:runDir,outputDir:state.outputDir,status:state};
 if(judged.state==='ok'&&evidence?.ok&&run.status.targetHead===r.head)retainDesignSnapshot(run,designBase,designScopes.current);
 const options={notes:notesOf(verified)},submission=noOpenFindings(run.status)?submissionLines(run,options):null;
 if(submission?.problem){stdout.push(`ASC review-run: ${submission.problem}`,...questionReportLines(run.status,evidence?.questions??[]));return done(2);}
 stdout.push(...(submission?.lines??completedLines(run.status,{cmd,run,...options,questions:evidence?.questions??[],cli})));
 if(submission?.approved)stderr.push(actionRules('reviewed'));
 return done(run.status.review?.verdict?0:2);
}
// #2179 (astra H4): a review without a verification says so to the end: the report does not call it verified.
const NO_EVIDENCE='no-evidence',HOST_UNCONFIRMED='host-unconfirmed';
const HOST_UNCONFIRMED_NOTE='ASC review-run: 宣言されたtestを、再確認の前にhost-sessionが確かめられなかった（起動できない、または時間内に終わらない。上のASCの行）。このレビューは検証の結果を確かめていない。報告とPRには「検証未確認」と理由を書き、検証済み・合格と書かない。';
const NO_EVIDENCE_NOTE='ASC review-run: 検証の命令はexit 0だが、testが走った証拠（件数の行）が出力に無い。このレビューは検証の結果を確かめていない。報告とPRには「検証未確認」と理由を書き、検証済み・合格と書かない。';
const UNRUN_NOTE='ASC review-run: 検証は未実行（--no-test）。このレビューは検証の結果を確かめていない。報告とPRには「検証未実行」と理由を書き、検証済み・合格と書かない。';
export const LIGHT_FILE='light.json',FAILED_FILE='launch-failed.json';
/** (CodeRabbit 5th on cddaf73c3) The light verdict holds; only the Stop hook's record of it was not written. */
export const LIGHT_UNRECORDED=stateDir=>`ASC: 判定はlight（独立レビュー不要）のまま。ただし終了時のhookが読む記録（${stateDir?path.join(stateDir,LIGHT_FILE):'Gitの管理directoryを読めない'}）を書けなかったので、hookが応答を一度止めることがある。その場所に書けるようにしてから、同じ命令をもう一度実行する。\n`;
/** The light verdict of a HEAD, for the Stop hook: bound to the merge base it was judged from (astra A-H3). */
export function recordLight(stateDir,{head,base,mergeBase,result=null},snapshots){
 const file=stateDir&&path.join(stateDir,LIGHT_FILE),verify=()=>{
  if(!snapshots)return;
  try{verifyRetainedSplitSnapshots(snapshots);}catch(error){if(file&&readJson(file)?.head===head)fs.rmSync(file,{force:true});throw error;}
 };
 verify();let written=false;
 try{fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.writeFileSync(file,JSON.stringify({head,base,mergeBase:mergeBase??null,result})+'\n',{mode:0o600});written=true;}catch{/* the Stop hook then asks once more */}
 verify();return written;
}
