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
import {groupSpawnSync} from './test-process-group.mjs';
import {testSlotLease,slotNote} from './test-slots.mjs';
import {riskDistribution} from './distribution-match.mjs';
import {isTestFile,riskCheck as defaultRiskCheck,docsOnlyLight,docsOnlyVerdict,changesTests,verdictLine,saveResult,localConfig,hasTestCommand,minutesSeconds,TEST_TIMEOUT_MS,TEST_TIMEOUT_MIN_MS,TEST_TIMEOUT_MAX_MS,testTimeout,testStopGrace} from './risk-check.mjs';
import {actionRules} from './action-rules.mjs';
import {sessionOptions,runHostSession as defaultRunHostSession,failureLines,hostSessionSummary,stoppedAfterStartNote,probeNotApplicableGuidance} from './host-session.mjs';
import {REVIEW_RUN_NAME,undeclaredQuestionsOf,reviewSchemaOk,MAX_RECHECKS,FINDINGS_HEADING,FINDINGS_BLOCK,loadReviewStatus,entryProblem,verifyEvidenceChain,carriedProblem,reviewTransitions,REVIEW_KINDS,DELTA_KIND,SPLIT_REVIEW_SCHEMA,SPLIT_INDEX_FILE,CLASS_FIX,QUESTION_ID,carriedQuestionId,carriedQuestionTexts,carriedQuestionDebt,questionDispositionGuidance,questionCoverageProblem,readReviewSplitSnapshot,verifyRetainedSplitSnapshots,retainReviewInventory,findingsCatalogue,recheckLines,openFindingsOf,findingQuestion,identifiedQuestions,designEscalationOf,designEscalationGroup,designEscalationLine,DESIGN_ESCALATION_REPORT,retryOnConcurrentChange,HEAD_IN_BASE_LEAD,reviewTimestamp} from './review-evidence.mjs';
import {toolDecision as defaultToolDecision,startedCommandDecision} from './edit-context.mjs';
import {originRepository} from './delegation-check.mjs';
import {readOnlyGh,githubComRunner,settledQuestionDecisions,chainFindingList,designDecisionReference,DESIGN_DECISION_LINE,capped} from './question-decisions.mjs';
import {ascCli,shellArg,commitChain} from './guidance-section.mjs';
import {detachedBranchesAt,currentBranch,relatedReviewBranches,reviewRetirementChain,reviewScopeContains,questionRecordsInRange,reviewQuestionBranches} from './review-ledger.mjs';
import {gitPathOutput,validBranchName} from './source-limits.mjs';
import {distributedAssetDigests} from './project-assets.mjs';
import {CODE_GRAPH_RECHECK_HEADING,codeGraphDiffSection,codeGraphUnconfirmed} from './code-graph-diff.mjs';
import {designWarnings,DESIGN_QUESTION,designWarningScopes,compareDesignWarnings,WARN_MAX} from './design-warnings.mjs';
import {PRE_COMMIT_FILE,PRE_COMMIT_SCHEMA,addAllTree,BINDING_FILE,BINDING_SCHEMA,VERIFIED_FILE,chainTestOf,STATE_DIR,chainStatusFiles,chainStop,git,gitPath,gitRun,invalidQuestionEvidence,isAncestor,judgeRun,openChain,openOf,plainFailure,readJson,relevantReviewRun,reviewRuns,reviewStateDir,settledTerminals,sha256Of,splitRetryIdentity,twinProblem,twinRechecks,usable} from './review-record.mjs';
import {CAPTURED,MIN_TEXT,ORIGIN_FILE,ORIGIN_LOG,ORIGIN_SCHEMA,SESSION_ID,additionParts,clip,digest,flat,issueRefs,norm,originBoundary,readOrigin,reviewBase,sentences,sessionEntries,nextStartOf,promptCount,recheckLeftLine,recheckScope,RESTORED_HEADING,sessionOrigins,sessionRequest,worktreeMaker,DELEGATION_HINT} from './session-request.mjs';
import {sameHeadRecheck} from './review-evidence.mjs';
import {reproducedMerge,MAX_BASE_MERGES} from './base-merge.mjs';
// The record's location and what it owes (review-record) and the captured request (session-request) are read by
// host-session and the edit guidance as well; they are below this module and named from it as before.
export {additionalBranchFindings,reviewStateDir,reviewRuns,judgeRun,openChain,chainStatusFiles} from './review-record.mjs';
export {sessionEntries,readOrigin,originBoundary,UNSURE_HEADING,sessionRequest,additionParts,requestCaptured,requestCapture,questionsOnly,issueRefs,recheckScope,worktreeMaker} from './session-request.mjs';

function failedAttemptEntries(run){
 const paths=run.parts&&!fs.existsSync(path.join(run.outputDir,SPLIT_INDEX_FILE))?run.parts:[run.outputDir];
 return loadReviewStatus(paths,{allowIncompleteSplit:true}).filter(entry=>entry.status);
}
function invalidQuestionRetryHashes(runs,head,branch,restart){
 if(!head)return [];
 const hashes=[];let restarted=false,identity=null,mismatch=false;
 const attempt=({status})=>{
  const review=status.review,links=review?.previous;
  if(!reviewSchemaOk(review)||!REVIEW_KINDS.includes(review.kind)||!Number.isSafeInteger(review.round)||review.round<0||!Array.isArray(links)||links.some(link=>typeof link?.statusSha256!=='string'||!/^[a-f0-9]{64}$/.test(link.statusSha256)||typeof link.targetHead!=='string'||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(link.targetHead)))return null;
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
export const REVIEW_RUN_USAGE='Usage: review-run <worktree> [--pre-commit（commitの前のtestだけ。続けて git -C <worktree> add -A && git -C <worktree> commit -F <worktreeの外のfile> && review-run <worktree>）] [--base <ref>（既定 worktree-createのbase、無ければorigin/main）] [--request-file <元要求の原文のfile。省けばClaude Codeの会話の記録から取り込む>] [--issue <N>] [--uncertain <点・処置・根拠>]... [--test-command <cmd> | --no-test <理由>] [--name <名前>] [--timeout-ms <ms>] [--in-scope-question <id>]... [--unreached-question <id>]... [--verification-only（同じHEADの再確認。検証だけで済む未解決の指摘に。回数に数える）] [--authorization-read（不要になった。受け付けて何もしない）] [--restart] [--host claude]';
// What a failing test at HEAD asks for: the fix, then the chain (the test before the Host's commit).
const COMMIT_CHAIN_SHAPE="review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F '<commit messageのfile（worktreeの外）>' && review-run <worktree>";
const FIX_AND_CHAIN=`直し、編集と同じBashの末尾で ${COMMIT_CHAIN_SHAPE} を実行する（testが通ってからcommitする）`;
const LINE_MAX=320;
// The rule and its reader live beside localConfig, so host-session's re-check gate and local-check use the same one.
export {TEST_TIMEOUT_MS,TEST_TIMEOUT_MIN_MS,TEST_TIMEOUT_MAX_MS,testTimeout} from './risk-check.mjs';

/** #2518: the options that continue an existing chain (a re-check's question dispositions). The check refuses them beside
 * --restart, and the restart command drops them with their values (reviewRunCommands): one list for both. */
export const CHAIN_ONLY_OPTIONS=Object.freeze(['--in-scope-question','--unreached-question']);
/** #2518 (review L1): how the prose that names a new first review says it (the question options of the call dropped). */
const RESTART_FLAG=`--restart（${CHAIN_ONLY_OPTIONS.join('・')}は外す）`;
export function reviewRunArgs(args){
 const o={uncertain:[],authorizationRead:false,restart:false,preCommit:false};
 if(!args.length||typeof args[0]!=='string'||!args[0].trim()||args[0].startsWith('-'))throw Error(`review-run needs the worktree first. ${REVIEW_RUN_USAGE}`);
 o.worktree=args[0];
 const once={'--base':'base','--request-file':'requestFile','--issue':'issue','--name':'name','--timeout-ms':'timeout','--test-command':'testCommand','--no-test':'noTest','--host':'host'};
 for(let i=1;i<args.length;i++){
  const a=args[i];
  // #2179 (x2179i): the commit is the Host's own `git commit` (commitChain), never this CLI's.
  if(a==='--commit')throw Error(`review-run has no --commit: the commit is the Host's own \`git -C <worktree> commit\` in the Bash call (its permission rules and hooks judge it; no cd in that call): ${COMMIT_CHAIN_SHAPE}. ${REVIEW_RUN_USAGE}`);
  if(a==='--authorization-read'||a==='--restart'||a==='--pre-commit'||a==='--verification-only'){const k={'--restart':'restart','--pre-commit':'preCommit','--verification-only':'verificationOnly'}[a]??'authorizationRead';if(o[k])throw Error(`review-run option ${a} is a duplicate. ${REVIEW_RUN_USAGE}`);o[k]=true;continue;}
  const v=args[i+1];
  if(!(a in once)&&a!=='--uncertain'&&a!=='--in-scope-question'&&a!=='--unreached-question')throw Error(`Invalid review-run option ${JSON.stringify(a)}. ${REVIEW_RUN_USAGE}`);
  if(v===undefined||v.startsWith('--')||!v.trim())throw Error(`review-run option ${a} needs a value. ${REVIEW_RUN_USAGE}`);
  i++;
  if(a==='--uncertain'){o.uncertain.push(v);continue;}
  if(a==='--in-scope-question'){
   if(!QUESTION_ID.test(v)||o.inScopeQuestions?.includes(v))throw Error(`Invalid or repeated --in-scope-question ${JSON.stringify(v)}`);
   (o.inScopeQuestions??=[]).push(v);
   continue;
  }
  // #2471: a question of the chain whose reach was not found (未確認), so a re-check is not launched without its disposition.
  if(a==='--unreached-question'){
   if(!QUESTION_ID.test(v)||o.unreachedQuestions?.includes(v))throw Error(`Invalid or repeated --unreached-question ${JSON.stringify(v)}`);
   (o.unreachedQuestions??=[]).push(v);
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
 const chainOnly={'--in-scope-question':o.inScopeQuestions,'--unreached-question':o.unreachedQuestions};
 for(const flag of CHAIN_ONLY_OPTIONS)if(o.restart&&chainOnly[flag]?.length)throw Error(`${flag} continues an existing review and cannot be used with --restart`);
 // --verification-only re-checks the reviewed HEAD as it is: there is nothing to commit, and no new chain starts.
 if(o.verificationOnly&&(o.restart||o.preCommit))throw Error(`--verification-only re-checks the same HEAD without a commit: do not give it with ${o.restart?'--restart':'--pre-commit'}. ${REVIEW_RUN_USAGE}`);
 if(o.unreachedQuestions?.some(id=>o.inScopeQuestions?.includes(id)))throw Error('a question is given with both --in-scope-question and --unreached-question; give each question one disposition');
 return o;
}

// #2348 (review M1): the design checks read the whole -U0 diff of the change; past spawnSync's default 1 MB it would be null.
const DESIGN_DIFF_BUFFER=256*1024*1024;
const designGit=(cwd,args)=>{const r=gitRun(cwd,args,{maxBuffer:DESIGN_DIFF_BUFFER});return r.status===0?r.stdout.trim():null;};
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
// #2611 (4): the way on after the limit is --restart once the findings are fixed and committed (limitSelfRestart); the
// host-session command stays for what it refuses.
const SELF_RESTART_WAY=`判断者が上限の後の新しい初回を認めている場合（会話での利用者の発言。この命令は確かめない）は、残りを直してcommitし、同じ命令に${RESTART_FLAG}を付けて実行する。この命令は、是正のcommit・そのHEADでの鎖のtestの成功・設計の見直しでないこと・記録が壊れていないこと・前の同じ起動からの進展を確かめ、すべて満たせば未解決の指摘を引き継いで新しい初回を自分で起動する（判断者への新しい確認は要らない）`;
const limitReport=restart=>`${MAX_RECHECKS}回の再確認を終えてもHigh・Mediumが残っている。残った指摘を判断者へ報告する（再確認はもう起動できない）。${SELF_RESTART_WAY}。条件を満たさない場合は、判断者が認めた場合だけ、host-sessionで変更の全体を新しい初回からレビューする（review.md。未解決の指摘はその依頼に引き継がれ、merge-checkが確かめる）。${restart}`;
const restartAdvice=(run,restart)=>!run||openOf(run)===0?`新しい初回のレビューからやり直すなら${RESTART_FLAG}を付ける（それまでの記録はmerge-checkに使わない）。`
 :atLimit(run)?limitReport(restart):'未解決のHigh・Mediumがある間は--restartを受け付けない。先に指摘を直して再確認する。';
// #2611: after a design escalation, the way to the new first review the decision owner allows once the design is chosen
// is the same command (and request file) as after the re-check limit (approvedRestart): never a request written by hand.
// It launches nothing: review-run still refuses --restart and re-checks there (the owner's consent is not read here).
// (#2611 (2)) --pre-commit runs and records the test there, and still stops with exit 2.
export const escalationRestart=restart=>`ASC review-run: 判断者が設計の選択肢から1つを決め、その設計で直した後に限り、変更の全体を新しい初回からレビューする（未解決の指摘はその依頼に引き継がれ、merge-checkが確かめる）。この状態の--pre-commitは、testを実行して記録した後にexit 2で止まり、続くcommitとReviewerの起動はしない。直した変更は--pre-commitでtestしてからcommitし（testの記録は、testした作業treeの内容のcommitにだけ使われる）、次の命令でレビューする。新しい初回の後は、review-run（--pre-commitを含む）で続けられる。${restart}`;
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
// `expectHead`: the HEAD whose verification review-run wrote into that request file (restartRequestText): host-session
// reviews that HEAD only, on a clean tree, so the Reviewer never reads the results of another one.
export function approvedRestart({cli,worktree,stateDir,history,base,stem,prompt=null,expectHead=null}){
 const out=path.join(stateDir,runName(history),'review');
 // host-session takes a name of at most 200 characters: a long stem is cut before the suffix (CodeRabbit on 686238ae5).
 const cut=[...stem];while(cut.length&&cut.join('').length+RESTART_SUFFIX.length>200)cut.pop();
 return `出力先はreview-runの記録の次の番号にする（review-runはこの記録の中だけを前回として読むので、その後の再確認・後のcommitの差分の再確認・baseの取込みの解消の確認をreview-runで続けられる。他の場所に置くとreview-runは見つけない）。${prompt?`依頼fileは、review-runが今の鎖の依頼から書いたもの（元要求とその後の利用者の発話。前のHEADの対象・検証は除いた${expectHead?`。HEAD ${expectHead}で実行した鎖の検証の結果を加えた`:'。検証の結果は無い：上限の後に是正をcommitしたなら、--restartを外したreview-runがそのHEADで鎖の検証を実行し、結果を加えた依頼fileとこの命令を示す'}）を使う`:'今の鎖の依頼fileが無いので、review-runは依頼fileを書けない。依頼fileには元要求の原文と対象を書く（merge-checkは、review-runの記録の無い依頼として示す）'}: node ${shellArg(cli)} host-session claude ${shellArg(worktree)} --name ${shellArg(`${cut.join('')}${RESTART_SUFFIX}`)} --prompt-file ${shellArg(prompt??RESTART_PROMPT)} --diff-base ${shellArg(base)} --output-dir ${shellArg(out)}${expectHead?` --expect-head ${expectHead} --expect-clean`:''} && cat ${shellArg(path.join(out,'result.txt'))}`;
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
 const line=carriedChain(runs,start);if(!line)return own;
 const up=chainBinding(runs,line.at);return {dir:up.dir,runs:[...up.runs,...line.runs]};
}
/**
 * The chain the first review runs[start] carried (review.carried): {at (the index of that chain's first review), runs (its
 * runs up to the one carried, oldest first)}, or null when it carried nothing or the chain is not in the record. Found
 * by status hashes only (chainBinding).
 */
export function carriedChain(runs,start){
 const carried=runs[start]?.status?.review?.carried?.statusSha256;
 if(!Array.isArray(carried)||!carried.length)return null;
 const within=(run,hashes)=>usable(run)&&run.statusHashes?.length>0&&run.statusHashes.every(hash=>hashes.includes(hash));
 const chain=[];
 for(let at=runs.slice(0,start).findLastIndex(run=>within(run,carried));at>=0;){
  const run=runs[at];chain.unshift(run);
  if(run.status.review.kind==='initial')return {at,runs:chain};
  const previous=(run.status.review.previous??[]).map(link=>link?.statusSha256).filter(hash=>typeof hash==='string');
  at=previous.length?runs.slice(0,at).findLastIndex(candidate=>within(candidate,previous)):-1;
 }
 return null;
}
/**
 * #2775 (option 1): the first review whose start bounds the decisions a request of a chain carries, from that chain's own
 * first review (history[at]): itself, or, where it carried open findings (a new first review), the first review of the
 * first chain along the carried line in the whole record (the decisions those findings rest on are still in force).
 */
export function decisionsChainStart(history,at){
 let i=at;
 for(const seen=new Set();i>=0&&!seen.has(i);){seen.add(i);const line=carriedChain(history,i);if(!line||line.at>=i)break;i=line.at;}
 return i;
}
/**
 * #2442 (independent review 008 Q1): the request of a new first review the decision owner allowed, from the request of
 * the review in force: the original request and the user's prompts the chain took in (the sections review-run added
 * to its re-checks), without what belonged to an older HEAD (its target, its risk-check reasons, the verifications and
 * notes of each round). Taken again from such a request, it is the same (a restart of a restart).
 */
export const RESTART_VERIFIED_HEADING='## 新しい初回の前の検証（ASCがこの呼出しの中で、鎖の検証の命令を実行した結果）';
export function restartRequestText(text,verified=null){
 // The verification of the HEAD the new first review is asked about (`verified`: {head, lines}, the chain's commands run by
 // this call): the Reviewer reads results of that HEAD only. A restart of a restart leaves it out, as the older ones.
 if(verified)return `${restartRequestText(text)}\n${RESTART_VERIFIED_HEADING}\nHEAD ${verified.head}（host-sessionは--expect-headでこのHEADだけをレビューする）\n${verified.lines.map(line=>`- ${line}`).join('\n')}\n`;
 // #2611 (1): the reference read from GitHub is not part of the request: it is read again for each new first review.
 // #2753: every such section (also one a re-check put after its notes) is taken out, up to review-run's next heading.
 text=withoutReference(text);
 // #2753: the Issue body review-run put in the original (its length known) is never searched for review-run's headings.
 const from=Math.max(0,...originalIssueHeadings(text).sections.map(section=>section.bodyEnd));
 const after=(re)=>{const m=new RegExp(re.source,'g');m.lastIndex=from;const found=m.exec(text);return found?found.index:-1;};
 const cuts=[after(/\n## 対象\nworktree: /),after(/\n\n## 再確認\d+の前の親の記載/),after(new RegExp(`\n${RESTART_VERIFIED_HEADING.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\n`))].filter(i=>i>=0);
 const at=cuts.length?Math.min(...cuts):text.length,original=text.slice(0,at).trimEnd();
 const heads='### 初回のレビューの後の利用者の発話|### 別の作業場所を作った後';
 const end=`(?=\\n### 是正の後の検証|\\n### 指摘への反論|\\n### 設計の警告|\\n### コードグラフの差|\\n\\n## 再確認\\d+の前の親の記載|\\n(?:${heads})|$)`;
 const sections=[...text.slice(at).matchAll(new RegExp(`\\n((?:${heads})[^\\n]*)\\n([\\s\\S]*?)${end}`,'g'))].map(m=>`${m[1]}\n${m[2].trimEnd()}\n`);
 return `${original}\n${sections.length?`\n${sections.join('\n')}`:''}`;
}
/** #2611 (1): the heading of the PR body and the decision owner's design decisions in the request of a new first review. */
export const REFERENCE_HEADING='## 参考：PRの本文と判断者の決定の記録（review-runがGitHubから読んだ。出所付きの参考）';
/**
 * #2611 (1), #2753: the section of a request (a new first review, and #2753 each re-check) that holds the PR body and the
 * decision owner's design decisions read from GitHub (designDecisionReference): each with its source, set apart from the
 * original request and never a proof of consent. Comments that do not pass the checks are named with why, and their text
 * is not given. #2753 (4): a part that could not be read is said with why, and what the request before held for it
 * (`previous`: previousReference) is given marked as the earlier version, never as the current one; `issueLine` says why
 * the Issue body of the original request was not read again. '' when there is nothing to say.
 */
export const EARLIER_VERSION='前の版（読み直せなかった）';
const EARLIER_MARK=`：${EARLIER_VERSION}`;
export function referenceSection(ref,readAt=new Date().toISOString(),{previous=null,issueLine=null}={}){
 if(!ref&&!issueLine)return '';
 // Every line of the text GitHub gave is quoted ("> "), so no line of it reads as a heading of the request (a PR body
 // that holds "## 対象" or a prompt heading would otherwise end this section or become a prompt: restartRequestText).
 const fenced=text=>String(text).split(/\r\n|\r|\n/).map(line=>`> ${line}`).join('\n');
 const lines=[`\n${REFERENCE_HEADING}`,`これは元要求ではない。review-runが${readAt}にGitHubから読んだ記録で、Reviewerはこれを確定した決定や許可の証明として扱わず、元要求と照らして読む（GitHubは判断者本人と、同じ認証で動くAgentを区別しない）。`];
 if(issueLine)lines.push(issueLine);
 // An earlier version keeps its own heading's words (a second failure does not nest the mark), its lines unchanged.
 const earlier=(part,kind)=>{
  if(!part)return [`（${kind}の前の版も無い）`];
  const heading=part.heading.includes(EARLIER_MARK)?part.heading:`${part.heading.replace(/^### /,`### ${kind}${EARLIER_MARK}。今の版として扱わない。前の見出し：`)}`;
  return [`\n${heading}`,...part.lines];
 };
 if(!ref){lines.push('PRの本文と判断者の決定は読んでいない（worktreeのoriginがgithub.comのrepositoryでない）。');return lines.join('\n')+'\n';}
 if(!ref.pr){
  lines.push(`PRの本文と判断者の決定は読めなかった（${ref.note??'理由不明'}）。`);
  lines.push(...earlier(previous?.body,'PRの本文'),...earlier(previous?.decisions,'判断者の設計の決定'),...(previous?.skipped?[`\n${previous.skipped.heading}`,...previous.skipped.lines]:[]));
  return lines.join('\n')+'\n';
 }
 lines.push(`\n### PR #${ref.pr} の本文（${ref.url??'URL不明'}。本文の更新時刻 ${ref.bodyAt??'不明'}。後から変わりうる）`,fenced(ref.body||'（空）'));
 if(ref.decisionsNote){
  lines.push(`\n判断者の設計の決定のcommentは読めなかった（${ref.decisionsNote}）。`,...earlier(previous?.decisions,'判断者の設計の決定'),...(previous?.skipped?[`\n${previous.skipped.heading}`,...previous.skipped.lines]:[]));
  return lines.join('\n')+'\n';
 }
 lines.push(`\n${DECISIONS_HEADING}`);
 if(!ref.decisions.length)lines.push('（無い）');
 for(const d of [...ref.decisions].reverse())lines.push(`- comment ${d.id}（${d.by}、${d.at}。${d.url??'URL不明'}）`,fenced(d.text));
 if(ref.skipped.length)lines.push(`\n${SKIPPED_HEADING}`,...ref.skipped.map(k=>`- comment ${k.id}: ${k.why}`));
 return lines.join('\n')+'\n';
}
const DECISIONS_HEADING=`### 判断者の設計の決定として記録されたcomment（新しい順。後のcommentが前の決定を改めていることがある。\`${DESIGN_DECISION_LINE}\`の行と判断者の発言の\`>\`の引用があり、OWNER・MEMBER・COLLABORATORが、この鎖の初回のレビューを起動した後に作り、後から編集していないもの）`;
const SKIPPED_HEADING='### 決定として読まなかったcomment（本文は入れない）';
// The parts of a reference section by their headings (an earlier version keeps the kind at the start of its heading).
const referencePart=line=>/^### (?:PR #\d+ の本文|PRの本文：)/.test(line)?'body':/^### 判断者の設計の決定/.test(line)?'decisions':line.startsWith('### 決定として読まなかったcomment')?'skipped':null;
/** #2753: where each reference section of a request is ({start, end}): from its heading up to the first line that begins
 * with "#" and is none of its own headings (every line GitHub gave is quoted with "> ", so none of them begins with "#"). */
function referenceSpans(text){
 const spans=[],marker=`\n${REFERENCE_HEADING}`,bodies=originalIssueHeadings(text).sections;
 for(let at=text.indexOf(marker);at>=0;at=text.indexOf(marker,at+1)){
  // #2753: a line of an Issue body review-run put in the original is the body's, not a section.
  const inBody=bodies.find(b=>at>=b.bodyStart-1&&at<b.bodyEnd);if(inBody){at=inBody.bodyEnd-1;continue;}
  let end=text.length;
  for(let i=text.indexOf('\n',at+1);i>=0;i=text.indexOf('\n',i+1)){const line=text.slice(i+1,text.indexOf('\n',i+1)<0?text.length:text.indexOf('\n',i+1));if(line.startsWith('#')&&!referencePart(line)){end=i;break;}}
  spans.push({start:at,end});at=end-1;
 }
 return spans;
}
/** #2753: the request without its reference sections (read again each time a request is made from it). */
export function withoutReference(text){
 const spans=referenceSpans(text);if(!spans.length)return text;
 let out='',from=0;for(const {start,end} of spans){out+=text.slice(from,start);from=end;}
 return out+text.slice(from);
}
/** #2753 (4): the parts of the last reference section of a request ({body, decisions, skipped}: {heading, lines}), for a
 * part that cannot be read again. null without one. */
export function previousReference(text){
 const span=referenceSpans(text).at(-1);if(!span)return null;
 const parts={};let cur=null;
 for(const line of text.slice(span.start+1,span.end).split('\n').slice(1)){
  const kind=line.startsWith('### ')?referencePart(line):null;
  if(kind){cur=parts[kind]={heading:line,lines:[]};continue;}
  if(line.startsWith('### '))cur=null;else if(cur)cur.lines.push(line);
 }
 for(const part of Object.values(parts))while(part.lines.length&&!part.lines.at(-1).trim())part.lines.pop();
 return parts.body||parts.decisions||parts.skipped?parts:null;
}
// #2753 (2): the Issue of the original request, read again for each re-check and new first review made from it.
const ISSUE_BODY_KIND='（gh issue viewの本文。commentは含まない）';
const REVIEW_RUN_NOTE='（review-run：';
// Where the original request ends: review-run's sections after it (the target, the reference, a re-check's notes, the
// verification of a new first review, the prompts a chain took in).
const ORIGINAL_END=[/\n## 対象\nworktree: /,new RegExp(`\\n${REFERENCE_HEADING.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`),/\n\n## 再確認\d+の前の親の記載/,new RegExp(`\\n${RESTART_VERIFIED_HEADING.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`),/\n### 初回のレビューの後の利用者の発話/,/\n### 別の作業場所を作った後/];
const nextAt=(text,from,patterns)=>Math.min(text.length,...patterns.map(re=>{const m=new RegExp(re.source,'g');m.lastIndex=from;const found=m.exec(text);return found?found.index:Infinity;}));
// The length counts the body without its trailing white space (a new first review's request trims the end of the
// original: restartRequestText); the white space after it is left as it is.
const issueLengthLine=body=>`${ISSUE_LENGTH_PREFIX}${body.trimEnd().length}字（review-runが数えた。末尾の空白を除く。本文の終わりはこの字数で決める）`;
const ISSUE_LENGTH_PREFIX='本文: ';
const escaped=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// An Issue section review-run wrote: its heading, a note of review-run, title, url, the length of the body, a blank line.
const ISSUE_SECTION=new RegExp(`^### Issue #(\\d+)${escaped(ISSUE_BODY_KIND)}\\n\\n(?:${escaped(REVIEW_RUN_NOTE)}[^\\n]*\\n)?title: [^\\n]*\\nurl: [^\\n]*\\n${escaped(ISSUE_LENGTH_PREFIX)}(\\d+)字[^\\n]*\\n\\n`);
/**
 * #2753 (2): the Issue sections of the original request of `text`: `### Issue #N（…）` lines between "## 元要求の原文" and
 * the end of the original request, read in order; the body of a section review-run wrote (with its length) is skipped,
 * so no line of it counts; #2796: a heading with nothing under it (headingBody) is not counted. {count, number, heading
 * and headingBody (the first heading counted, as written, and the text under it), withBody, sections: [{at, bodyStart,
 * bodyEnd, number}]}; `legacy` when a section with a body has no length (a request of an older review-run: its end
 * cannot be told).
 */
// #2796: the text under an Issue heading: up to the next heading of the request's own layout (another `### Issue #N（`,
// a section review-run writes into the original) or `end`. Any other heading (`## 目的` of a pasted Issue body, a
// `#### 受入条件`) is part of it. A heading counts only when that text is not all white space: a heading with nothing under
// it (a parent's pasted `### Issue #5（本文なし）`) names no Issue to read again.
// (CodeRabbit on 617b95155) Also the sections review-run adds after a --request-file (fileの後の… and 作業開始より前の…).
const LAYOUT_HEADING=/^### (?:Issue #\d+（|依頼の原文（|作業開始の発話（|作業開始より前の発話（|それより前の発話（|fileの後の利用者の発話（|その後の利用者の発話（|別の作業場所を作った後|初回のレビューの後の利用者の発話)/gm;
const headingBody=(text,at,end)=>{
 const from=text.indexOf('\n',at);if(from<0||from>=end)return '';
 const next=new RegExp(LAYOUT_HEADING.source,'gm');next.lastIndex=from+1;const found=next.exec(text);
 return text.slice(from+1,Math.min(end,found?found.index:Infinity));
};
const headingHasBody=(text,at,end)=>/\S/.test(headingBody(text,at,end));
// #2796: why the one Issue heading of an original without review-run's Issue section is not read again. "本文なし" only for
// review-run's own sections of no body: `（本文なし）` with its note that gh could not read it (issueUnreadNote), or its
// section of an empty body (length 0). Any other heading with text under it (the parent's, whatever it says) has a body,
// kept as the parent gave it.
const notReadIssueWhy=(heading,number,body)=>{
 const lead=String(body).replace(/^\s+/,'');
 const unread=heading===`### Issue #${number}（本文なし）`&&lead.startsWith(`Issue #${number} は読めなかった（`);
 const empty=heading===`### Issue #${number}${ISSUE_BODY_KIND}`&&new RegExp(`^(?:${escaped(REVIEW_RUN_NOTE)}[^\\n]*\\n)?title: [^\\n]*\\nurl: [^\\n]*\\n${escaped(ISSUE_LENGTH_PREFIX)}0字`).test(lead);
 return unread||empty?`Issue #${number} は鎖の初回の依頼で本文なし`
  :`Issue #${number} の本文は鎖の初回の依頼で親が渡した原文の中にある。review-runが入れた本文の節ではないので、読み直さず原文のまま`;
};
export function originalIssueHeadings(text){
 const start=text.indexOf('\n## 元要求の原文\n');if(start<0)return {count:0,sections:[]};
 const end=nextAt(text,start+1,ORIGINAL_END),sections=[];let count=0,number=null,first=null,firstBody='',withBody=false,legacy=false;
 const heading=/^### Issue #(\d+)（[^\n]*$/gm;heading.lastIndex=start;
 for(let m=heading.exec(text);m&&m.index<end;m=heading.exec(text)){
  const section=ISSUE_SECTION.exec(text.slice(m.index));
  if(section){
   const bodyStart=m.index+section[0].length,bodyEnd=bodyStart+Number(section[2]);
   if(bodyEnd<=text.length&&(bodyEnd===text.length||/\s/.test(text[bodyEnd]))){count++;number??=m[1];first??=m[0];sections.push({at:m.index,bodyStart,bodyEnd,number:m[1]});withBody||=bodyEnd>bodyStart;heading.lastIndex=bodyEnd;continue;}
  }
  const body=headingBody(text,m.index,end);if(!/\S/.test(body))continue;
  count++;number??=m[1];if(first===null){first=m[0];firstBody=body;}
  if(m[0]===`### Issue #${m[1]}${ISSUE_BODY_KIND}`){withBody=true;legacy=true;}
 }
 return {count,number,heading:first,headingBody:firstBody,withBody:count===1&&withBody,legacy,sections};
}
/**
 * #2753 (2), (4), (7): the request `text` with the Issue body of its original request read again (`read(number)`:
 * {title, url, body}, throws when it cannot), when the first request of the chain (`first`) has exactly one Issue section
 * with a body. Its heading stays (the next one reads it again); a note under it says when it was read, or that what
 * follows is the earlier version. {text, line}: `line` says why it was not read again (for the reference section).
 */
export function refreshedIssue(text,{first=text,read,readAt=new Date().toISOString()}){
 const kept=why=>({text,line:`Issueの本文：読み直していない（${why}）。元要求の原文は前の依頼のまま。`});
 const heads=originalIssueHeadings(first);
 if(heads.count===0)return kept('鎖の初回の依頼の元要求に「### Issue #N」の見出しが無い');
 if(heads.count>1)return kept(`鎖の初回の依頼の元要求に「### Issue #N」の見出しが${heads.count}つある`);
 if(!heads.withBody)return kept(heads.sections.length?`Issue #${heads.number} は鎖の初回の依頼で本文なし`:notReadIssueWhy(heads.heading,heads.number,heads.headingBody));
 if(heads.legacy)return kept(`Issue #${heads.number} の本文の字数の記録が無い（前の版のreview-runが書いた依頼）ので、本文の終わりを決められない`);
 const mine=originalIssueHeadings(text),section=mine.count===1?mine.sections[0]:null;
 if(!section||section.number!==heads.number)return kept(`前の依頼に Issue #${heads.number} の本文の節が見つからない`);
 const number=section.number,heading=`### Issue #${number}${ISSUE_BODY_KIND}`;
 let issue=null,why=null;
 try{issue=read(number);if(typeof issue?.body!=='string')throw Error('no body');}catch(error){why=oneLine(error?.message??error,200);}
 let replaced;
 if(issue){const body=capped(issue.body.trimEnd());replaced=`${heading}\n\n${REVIEW_RUN_NOTE}${readAt}にgh issue viewで読み直した今の本文。鎖の初回の版から変わっていることがある）\ntitle: ${issue.title??''}\nurl: ${issue.url??''}\n${issueLengthLine(body)}\n\n${body}`;}
 else{const old=text.slice(section.at,section.bodyEnd).replace(/^[^\n]*\n\n(?:（review-run：[^\n]*\n)?/,'');replaced=`${heading}\n\n${REVIEW_RUN_NOTE}${readAt}に Issue #${number} を読み直せなかった（${why}）。下のtitle・url・本文は${EARLIER_VERSION}で、今の本文として扱わない）\n${old}`;}
 return {text:text.slice(0,section.at)+replaced+text.slice(section.bodyEnd),line:null};
}
/**
 * #2753 (independent review 002 M3, design option 1): the parts a request is built from, kept beside it, so a later request
 * is made from them and never by searching unquoted text (the parent's request, the user's prompts, an Issue body) for
 * review-run's headings: {original (the text of "## 元要求の原文", as written), issue ({number, at, bodyStart, bodyEnd}:
 * where in `original` the Issue section review-run wrote is, or null), prompts (the blocks of the user's later prompts each
 * re-check took in, in order), requestSha256 (of the request built from them)}.
 */
export const REQUEST_PARTS_FILE='request-parts.json';
const REQUEST_PARTS_SCHEMA='asc-review-request-parts/v1';
export function requestPartsRecord({original,issue=null,prompts=[],replaced=[]},request){
 return JSON.stringify({schema:REQUEST_PARTS_SCHEMA,original,issue,prompts,replaced,requestSha256:sha256Of(Buffer.from(request,'utf8'))})+'\n';
}
/** Where the parts of the request of `promptFile` are: request-parts.json beside a run's request.md, or
 * restart-<NNN>.parts.json beside a restart request. */
export const requestPartsFile=promptFile=>typeof promptFile!=='string'?null:RESTART_REQUEST.test(path.basename(promptFile))?promptFile.replace(/\.md$/,'.parts.json'):path.basename(promptFile)==='request.md'?path.join(path.dirname(promptFile),REQUEST_PARTS_FILE):null;
/** The parts of the request of `promptFile` when they are review-run's and still build that very request; else null. */
export function readRequestParts(promptFile){
 try{
  const file=requestPartsFile(promptFile);if(!file)return null;
  const p=readJson(file),request=fs.readFileSync(promptFile);
  if(p?.schema!==REQUEST_PARTS_SCHEMA||typeof p.original!=='string'||!Array.isArray(p.prompts)||!p.prompts.every(x=>typeof x==='string'))return null;
  if(p.requestSha256!==sha256Of(request)||!request.toString('utf8').startsWith(p.original))return null;
  const i=p.issue;
  if(i!==null&&!(i&&/^\d+$/.test(String(i.number))&&[i.at,i.bodyStart,i.bodyEnd].every(Number.isSafeInteger)&&0<=i.at&&i.at<i.bodyStart&&i.bodyStart<i.bodyEnd&&i.bodyEnd<=p.original.length&&p.original.startsWith(`### Issue #${i.number}${ISSUE_BODY_KIND}\n`,i.at)))return null;
  // The lines of the chain's earlier replacements of the verification command (replacedTestLine), carried to each later
  // re-check: the command stays replaced for the chain, though the notes of earlier rounds are left out.
  const replaced=p.replaced===undefined?[]:p.replaced;
  if(!Array.isArray(replaced)||!replaced.every(x=>typeof x==='string'))return null;
  return {original:p.original,issue:i,prompts:p.prompts,replaced};
 }catch{return null;}
}
/**
 * #2753 (2), (4), (7) on the parts: the Issue section of `original` read again ({original, issue, line}). Without an Issue
 * section of review-run's, nothing is read and `line` says so.
 */
export function refreshedIssueSection({original,issue},{read,readAt=new Date().toISOString()}){
 const kept=why=>({original,issue,line:`Issueの本文：読み直していない（${why}）。元要求の原文は前の依頼のまま。`});
 // #2753 (2) (review 003 Q1): read again only when the original holds exactly one `### Issue #N（` heading. The headings
 // are only counted (to refuse), never used to cut the text; the body of review-run's own section is not searched.
 // #2796: a heading with no body under it is not counted (headingHasBody).
 const heads=[...original.matchAll(/^### Issue #(\d+)（[^\n]*$/gm)].filter(m=>(!issue||m.index<issue.bodyStart||m.index>=issue.bodyEnd)&&(issue?.at===m.index||headingHasBody(original,m.index,original.length)));
 if(heads.length>1)return kept(`鎖の初回の依頼の元要求に「### Issue #N」の見出しが${heads.length}つある`);
 if(!issue)return kept(heads.length?`${notReadIssueWhy(heads[0][0],heads[0][1],headingBody(original,heads[0].index,original.length))}（review-runが入れたIssueの本文の節が無い）`:'鎖の初回の依頼の元要求に「### Issue #N」の見出しが無い');
 const heading=`### Issue #${issue.number}${ISSUE_BODY_KIND}`;
 let got=null,why=null;
 try{got=read(issue.number);if(typeof got?.body!=='string')throw Error('no body');}catch(error){why=oneLine(error?.message??error,200);}
 let head,body;
 if(got){body=capped(got.body.trimEnd());head=`${heading}\n\n${REVIEW_RUN_NOTE}${readAt}にgh issue viewで読み直した今の本文。鎖の初回の版から変わっていることがある）\ntitle: ${got.title??''}\nurl: ${got.url??''}\n${issueLengthLine(body)}\n\n`;}
 else{
  const old=original.slice(issue.at,issue.bodyStart).split('\n').filter((line,i)=>i>0&&!line.startsWith(REVIEW_RUN_NOTE)&&line!=='').join('\n');
  body=original.slice(issue.bodyStart,issue.bodyEnd);
  head=`${heading}\n\n${REVIEW_RUN_NOTE}${readAt}に Issue #${issue.number} を読み直せなかった（${why}）。下のtitle・url・本文は${EARLIER_VERSION}で、今の本文として扱わない）\n${old}\n\n`;
 }
 const text=original.slice(0,issue.at)+head+body+original.slice(issue.bodyEnd);
 return {original:text,issue:{number:issue.number,at:issue.at,bodyStart:issue.at+head.length,bodyEnd:issue.at+head.length+body.length},line:null};
}
export const RESTART_REQUEST_SCHEMA='asc-review-restart-request/v1';
const RESTART_REQUEST=/^restart-(\d{3,})\.md$/;
/**
 * #2611: where the request of a new first review (the status.json of a first review) came from, for merge-check to show:
 * null when it is no restart (it carried no open finding and was not asked with a restart request of the record,
 * restart-<NNN>.md), or when it is a first review review-run launched itself with its own request (request.md of a run
 * directory of the record that holds review-run's binding.json: the retry of a re-check whose question evidence failed);
 * else {file, origin}: 'review-run' (the review read the request review-run wrote, unchanged: its restart-<NNN>.json
 * names its digest and the review's status.json the digest of what it read), 'changed' (the review read other bytes than
 * review-run wrote), 'legacy' (a status.json of an older host-session, without the digest of what the review read), 'unknown' (no such record: a request
 * written by hand, by an older review-run, or a carrying first review asked with any other file than those above),
 * 'missing' (gone).
 * It shows what the record says; a record written by hand to look like review-run's is not told apart.
 */
export function restartRequestOrigin(status){
 const review=status?.review,promptFile=status?.promptFile;
 if(review?.kind!=='initial')return null;
 const named=typeof promptFile==='string'&&RESTART_REQUEST.test(path.basename(promptFile))&&path.basename(path.dirname(promptFile))===STATE_DIR;
 const carried=Array.isArray(review.carried?.statusSha256)&&review.carried.statusSha256.length>0;
 // review-run's own request of a first review it launched itself (a run directory of the record with its binding: the
 // retry of a re-check whose question evidence failed carries findings without a restart request).
 const own=typeof promptFile==='string'&&path.basename(promptFile)==='request.md'&&REVIEW_RUN_NAME.test(path.basename(path.dirname(promptFile)))&&path.basename(path.dirname(path.dirname(promptFile)))===STATE_DIR&&readJson(path.join(path.dirname(promptFile),BINDING_FILE))?.schema===BINDING_SCHEMA;
 if(!named)return carried&&!own?{file:typeof promptFile==='string'?promptFile:'（依頼fileの記録が無い）',origin:'unknown'}:null;
 // #2611 (5): the digest of the request the review read (host-session's promptSha256) tells what it was asked with, apart
 // from the file now; a status.json of an older host-session has none, and the file now is read as before.
 const used=typeof status.promptSha256==='string'&&/^[a-f0-9]{64}$/.test(status.promptSha256)?status.promptSha256:null;
 const when=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
 let bytes=null;try{bytes=fs.readFileSync(promptFile);}catch{/* gone: said below */}
 const times=record=>({generatedAt:when(record?.writtenAt),...(used?{usedSha256:used,usedAt:when(status.startedAt),now:bytes===null?'missing':sha256Of(bytes)===used?'same':'changed'}:{})});
 if(bytes===null&&!used)return {file:promptFile,origin:'missing'};
 const record=readJson(promptFile.replace(/\.md$/,'.json'));
 if(record?.schema!==RESTART_REQUEST_SCHEMA||typeof record.requestSha256!=='string')return {file:promptFile,origin:'unknown',...(used?times(null):{})};
 // A status.json of an older host-session (no digest of what the review read): what the review read is not known, so the
 // origin is 'legacy', with whether the file now is what review-run wrote (not what the review read).
 if(!used)return {file:promptFile,origin:'legacy',generatedAt:when(record.writtenAt),fileNow:bytes===null?'missing':record.requestSha256===sha256Of(bytes)?'as-written':'changed'};
 return {file:promptFile,origin:record.requestSha256===used?'review-run':'changed',...times(record)};
}
const RESTART_ORIGIN_TEXT={'review-run':'review-runが書いたもの（変えていない）',changed:'review-runが書いた後に変えたもの（レビューはreview-runが書いたものと違う依頼を読んだ）',legacy:'古い版のhost-sessionの記録（レビューが読んだ依頼のdigestが無く、読んだものは分からない）',unknown:'review-runが書いた記録が無い（手で作ったか、古い版のreview-runが書いた）',missing:'依頼のfileが無い'};
/** #2611: the line merge-check adds for each new first review of the chain asked with a restart request. */
// #2611 (5): when review-run wrote it, when the review read it (and its digest), and the file now, told apart.
const NOW_TEXT={same:'レビューが読んだものと同じ',changed:'レビューが読んだ後に変わった',missing:'fileが無い'};
const FILE_NOW_TEXT={'as-written':'review-runが書いたものと同じ',changed:'review-runが書いたものと違う',missing:'fileが無い'};
export const restartOriginNote=({file,origin,generatedAt,usedSha256,usedAt,now,fileNow})=>`新しい初回の依頼（${file}）の出所: ${RESTART_ORIGIN_TEXT[origin]}${origin==='missing'?'':`。生成: ${generatedAt??'記録なし'}。使用: ${usedSha256?`${usedAt??'時刻の記録なし'}（読んだ依頼のSHA-256 ${usedSha256.slice(0,12)}）。今: ${NOW_TEXT[now]}`:`記録なし。今のfile: ${FILE_NOW_TEXT[fileNow]??'記録なし'}`}`}`;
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
// Initial retries may carry only the completed parts of failed local attempts on this exact branch, HEAD and base.
function partialInitialRetry(runs,open,{head,base,branch,questionHashes=[],history=runs}){
 const candidates=new Set(),bindings=[],failedFindings=new Set();
 const attempts=runs.slice(runs.findLastIndex(usable)+1).filter(run=>run.state==='failed');
 for(const run of attempts){
  // #2493: a re-check that failed on its question evidence (a malformed answer line) cannot be continued by another
  // re-check; its High and Medium stay recorded and go whole to the new first review (review.carried), which merge-check
  // requires to carry them. Taking them over needs no approval, as nothing is dropped. A failed first review keeps its own
  // retry at the same HEAD (above), and a different HEAD stays refused for it.
  // (CodeRabbit on cc29f809f) Only the failed parts are taken over without an approval: a completed part of a split
  // re-check is a completed review, whose High and Medium keep needing the decision owner's approval (fail closed). The
  // new first review keeps that chain's original request and verification (its binding below), as a retry of a failed
  // first review keeps its own.
  const recheckParts=(run.completedParts??[]).filter(entry=>entry.status?.review?.kind!=='initial'&&entry.status?.branch===branch);
  const questionFailed=entry=>entry.status.status==='failed'&&entry.status.failure?.cause==='review-question-evidence';
  if(recheckParts.some(questionFailed)){
   for(const entry of recheckParts)if(questionFailed(entry))failedFindings.add(entry.statusSha256);
   // The chain is found in the whole record (history), as a re-check finds it (#2442): its first run may be settled.
   const at=history.indexOf(run),start=at<0?-1:history.slice(0,at).findLastIndex(earlier=>usable(earlier)&&earlier.status.review.kind==='initial');
   const chain=chainBinding(history,start),binding=chain?readJson(path.join(chain.dir,BINDING_FILE)):null;
   // A chain begun without a command whose re-check took one (--test-command) was verified by that command since.
   // The failed re-check itself counts for a command it replaced (recheckTestCommand): its verification ran and passed
   // before the review failed, so the new first review goes on with that command, not the one it replaced.
   const own=readJson(path.join(run.dir,VERIFIED_FILE)),replacedHere=typeof own?.replaced==='string'&&typeof own.test==='string'&&own.test?own.test:null;
   const adopted=binding?.schema===BINDING_SCHEMA?replacedHere??chainTestOf(null,[...chain.runs,...history.slice(start,at)].filter(usable).map(earlier=>readJson(path.join(earlier.dir,VERIFIED_FILE))?.test)):null;
   // replaced: the replacement the failed re-check made, which only its void review saw; the new first review's request says it again.
   if(binding?.schema===BINDING_SCHEMA)bindings.push({binding:adopted?{...binding,test:adopted}:binding,requestFile:path.join(chain.dir,'request.md'),chain:true,...(replacedHere?{replaced:{from:own.replaced,to:replacedHere,...(own.replacedWhy==='guard'?{why:'guard'}:{})}}:{})});
   else if(chain&&fs.existsSync(path.join(chain.dir,'request.md')))throw chainStop('ASC_CHAIN_UNREADABLE',`失敗した再確認の鎖の記録（${path.join(chain.dir,BINDING_FILE)}：元要求と検証の方式）を読めない。Reviewerを起動していない。`);
  }
  const raw=questionHashes.length?failedAttemptEntries(run):[];
  const questionEntries=raw.filter(entry=>questionHashes.includes(entry.statusSha256));
  const identity=run.retryIdentity??(questionEntries.length?splitRetryIdentity(questionEntries,null):null);
  if(!identity)continue;
  const binding=readJson(path.join(run.dir,BINDING_FILE));
  if(binding?.schema!==BINDING_SCHEMA||!validBranchName(branch)||identity.head!==head||identity.branch!==branch||identity.base!==base||!identity.clean)throw chainStop('ASC_CHAIN_UNREADABLE','未完了の初回レビューとHEAD・branch・baseまたは元要求の記録が一致しない。Reviewerを起動していない。');
  bindings.push({binding,requestFile:path.join(run.dir,'request.md')});
  for(const entry of [...(run.completedParts??[]),...questionEntries])if(!entryProblem(entry)||questionHashes.includes(entry.statusSha256))candidates.add(entry.statusSha256);
 }
 if(!bindings.some(b=>!b.chain)&&!open?.statusSha256.some(hash=>failedFindings.has(hash))||open&&!open.statusSha256.every(hash=>candidates.has(hash)||failedFindings.has(hash)))return null;
 return {head,base,branch,hashes:[...new Set(open?.statusSha256??[])],bindings};
}
export const SELF_RESTART_FILE='self-restart.json',SELF_RESTART_SCHEMA='asc-review-self-restart/v1';
/**
 * The verification of a new first review that takes over a chain (the start after the re-check limit, limitSelfRestart,
 * or one over a failed re-check, partialInitialRetry): the one answer to both "is it declared" and "what runs", read by the
 * conditions, the test before the commit and the run after it alike. As for every first review, only the base's
 * testCommand is a declaration: one the work branch adds (HEAD, or the tree before the commit) is read by the Reviewer in
 * the diff and run by the re-checks after it, and does not stand in for the chain's verification. Without the base's, the
 * chain's recorded command runs, and no other --test-command or --no-test takes its place, except where the guard of
 * this ASC stops the recorded command (takeoverReplacement).
 * {declared: argv} | {command} | null (no verification to run).
 */
export function takeoverTest(worktree,base,chainTest){
 const config=localConfig(worktree,base);
 if(hasTestCommand(config))return {declared:config.testCommand};
 return typeof chainTest==='string'&&chainTest?{command:chainTest}:null;
}
/**
 * The replacement of a takeover's recorded command (takeoverTest's {command}) that the guard of this ASC stops, by the
 * --test-command given ({from, to, why:'guard'}), as a re-check takes it (#2609 A); null when the recorded command runs,
 * none or the same is given, or the base's declaration runs.
 */
export function takeoverReplacement(plan,o,worktree,decide){
 if(!plan?.command||typeof o.testCommand!=='string'||o.testCommand===plan.command)return null;
 return testCommandStop(plan.command,worktree,decide)?{from:plan.command,to:o.testCommand,why:'guard'}:null;
}
/**
 * #2611 (4): the new first review `--restart` starts itself after the re-check limit (the chain's last review `owed` left a
 * High or Medium open after MAX_RECHECKS re-checks). It is started only when facts review-run measures all hold; whether
 * the decision owner allowed a new first review is the user's word in the conversation, kept by the parent Agent (the CLI
 * proves no consent, as for a question decision written for the owner):
 * - limit: `owed` is at the limit with a High or Medium open;
 * - fix-commit: a commit after `owed`'s HEAD that is not of the base and changes files (a base merge, an empty commit or
 *   the same HEAD is no fix). Before the commit (--pre-commit) uncommitted changes stand for it; the call after the
 *   commit checks the commit;
 * - test: the chain was verified by a test (not --no-test) and its command runs at this HEAD before the launch (the
 *   caller refuses the launch when it fails or does not run);
 * - no-escalation: no review of the chain is a design escalation (a record that cannot be read refuses: records);
 * - records: no record of the chain is broken, and its links back are whole;
 * - progress: when the chain itself began with such a start, fewer High and Medium are open now than it carried (the
 *   same fix repeated without progress is refused; each start needs strictly fewer, so the starts end).
 * The request (the Issue and the request file, compared by digest) is the chain's, as its binding holds it.
 * Returns null (not after the limit), {refused: why}, or {retry, conditions, open, chainDir}: `retry` has the shape of
 * partialInitialRetry's answer (head, base, branch, hashes, bindings); `hashes` are filled in by the caller from openChain.
 */
export function limitSelfRestart({worktree,runs,history,owed,chain,untrusted,baseRef,head,branch,o,decide}){
 if(!atLimit(owed))return null;
 const v=owed.status.review.verdict,refuse=why=>({refused:why}),conditions=[];
 conditions.push({id:'limit',detail:`${owed.outputDir}: 再確認${owed.status.review.round}回の後にHigh ${v.high}件・Medium ${v.medium}件が未解決`});
 // records: the chain's runs from its first review to `owed`, every one usable, with its links back whole.
 if(chain.broken||untrusted.length)return refuse(`使えないレビューの記録がある（${(chain.broken??untrusted.at(-1)).outputDir}）`);
 const at=runs.indexOf(owed),start=runs.slice(0,at+1).findLastIndex(run=>usable(run)&&run.status.review.kind==='initial');
 if(start<0)return refuse('この鎖の初回のレビューの記録が無い');
 const members=runs.slice(start,at+1);
 try{chainStatusFiles(owed);}catch(error){return refuse(`鎖の前のレビューへのつながりを照合できない（${oneLine(error.message,200)}）`);}
 let escalated=null;
 for(const run of members){
  if(!usable(run))return refuse(`使えないレビューの記録がある（${run.outputDir}）`);
  let items;try{items=loadReviewStatus([run.outputDir]);}catch(error){return refuse(`レビューの記録を読めない（${run.outputDir}: ${oneLine(error.message,200)}）`);}
  const bad=items.find(entry=>entryProblem(entry));if(bad)return refuse(`レビューの記録が壊れている（${run.outputDir}: ${oneLine(entryProblem(bad),200)}）`);
  if(run.status.review.kind==='remediation'&&designEscalationGroup(items)?.kind==='escalate')escalated??=run.outputDir;
 }
 conditions.push({id:'records',detail:`鎖の記録${members.length}件（${members.map(run=>path.basename(run.dir)).join('・')}）が読め、前回へのつながりも照合できた`});
 if(escalated)return refuse(`設計の見直しの鎖である（${escalated}）`);
 conditions.push({id:'no-escalation',detail:'鎖のどの再確認も設計の見直しではない'});
 // fix-commit
 const reviewed=owed.status.targetHead;
 if(!head||!reviewed||!isAncestor(worktree,reviewed,head))return refuse(`前回のレビューのHEAD（${reviewed}）の後に、是正のcommitが無い（今のHEADがその後に続いていない）`);
 const commits=(git(worktree,['rev-list','--no-merges',head,`^${reviewed}`,`^${baseRef}`])??'').split('\n').filter(Boolean);
 const fixes=commits.filter(c=>(git(worktree,['diff-tree','--no-commit-id','--name-only','-r',c])??'')!=='');
 const dirty=Boolean(o.preCommit)&&(git(worktree,['status','--porcelain'])??'')!=='';
 if(!fixes.length&&!dirty)return refuse(`前回のレビューのHEAD（${reviewed}）の後に、是正のcommitが無い（同じHEAD・空のcommit・baseの取込みだけは是正に数えない）`);
 conditions.push({id:'fix-commit',detail:fixes.length?`前回のレビューのHEAD ${reviewed} の後の是正のcommit ${fixes.length}件（${fixes.slice(0,5).map(c=>c.slice(0,12)).join('・')}${fixes.length>5?' ほか':''}）`:'commitの前の変更（commitの後の呼出しが是正のcommitを確かめる）'});
 // The chain's request and verification (its binding), as a re-check of it would take them.
 const bindingOf=chainBinding(history,history.indexOf(runs[start])),chainDir=bindingOf?.dir??null;
 const bound=chainDir?readJson(path.join(chainDir,BINDING_FILE)):null;
 if(bound?.schema!==BINDING_SCHEMA)return refuse('この鎖の元要求と検証の記録（binding.json）が無い。review-runで始めた鎖だけを自分で起動する');
 if(String(bound.issue??'')!==String(o.issue??''))return refuse(`元要求が鎖と違う（鎖: ${bound.issue?`Issue #${bound.issue}`:'Issueなし'}、今回: ${o.issue?`--issue ${o.issue}`:'--issueなし'}）`);
 let given=null;if(o.requestFile!==undefined)try{given=digest(fs.readFileSync(path.resolve(o.requestFile),'utf8'));}catch{given='unreadable';}
 if(given!==(bound.requestFile??null))return refuse(`元要求が鎖と違う（${o.requestFile!==undefined?`--request-file ${o.requestFile}は鎖の初回の依頼と内容が違う`:'鎖は--request-fileの依頼で始まった。同じfileを渡す'}）`);
 if(o.noTest!==undefined)return refuse('--no-testではそのHEADでtestを実行しない');
 if(bound.verification!=='run')return refuse('この鎖はtestで検証していない（--no-test等）。そのHEADでtestが通ったことを確かめられない');
 const adopted=chainTestOf(bound,[...(bindingOf.runs??[]),...members].filter(usable).map(run=>readJson(path.join(run.dir,VERIFIED_FILE))?.test));
 const plan=takeoverTest(worktree,baseRef,adopted);
 if(!plan)return refuse('この鎖の検証の命令が無い（baseのtestCommandの宣言も、記録した--test-commandも無い。作業のbranchだけの宣言は初回のレビューの検証にしない）');
 // A recorded command the guard of this ASC stops cannot run: the --test-command given takes its place, as for a re-check
 // (#2609 A), and the Reviewer reads both commands and the reason (takeoverReplacement). Any other command is refused.
 const replacing=Boolean(takeoverReplacement(plan,o,worktree,decide));
 if(plan.command&&o.testCommand!==undefined&&o.testCommand!==plan.command&&!replacing)return refuse(`鎖の検証の命令（${oneLine(plan.command,200)}）と違う--test-commandが渡された`);
 conditions.push({id:'test',detail:replacing?`鎖の検証の命令（${oneLine(plan.command,200)}）は今のASCのguardが止めるので、--test-commandの命令（${oneLine(o.testCommand,200)}）に差し替え、HEAD ${head} で起動の前に実行し、通った場合だけ起動する（差し替えた事実と新旧の命令は依頼に入る）`:`鎖の検証の命令（${plan.declared?'baseのtestCommandの宣言':oneLine(plan.command,200)}）をHEAD ${head} で起動の前に実行し、通った場合だけ起動する`});
 // progress: a chain that began with such a start must have fewer High and Medium open than that start carried. The
 // start is looked for back along the carried line: a first review that carried findings (another start that took over
 // a failed re-check, partialInitialRetry) continues the chain before it, so the count is not begun again there. A first
 // review that carried nothing ends the line.
 let before=null;
 for(let i=start;i>=0&&!before;i--){
  const run=runs[i];
  if(!usable(run)||run.status.review.kind!=='initial')continue;
  if(fs.existsSync(path.join(run.dir,SELF_RESTART_FILE)))before=path.join(run.dir,SELF_RESTART_FILE);
  else if(!(Array.isArray(run.status.review.carried?.statusSha256)&&run.status.review.carried.statusSha256.length))break;
 }
 if(before){
  const prior=readJson(before),was=prior?.schema===SELF_RESTART_SCHEMA?Number(prior.open?.high)+Number(prior.open?.medium):NaN;
  if(!Number.isSafeInteger(was))return refuse(`前の自分での起動の記録（${before}）を読めない`);
  if(v.high+v.medium>=was)return refuse(`進展が無い（前の自分での起動はHigh・Medium ${was}件を引き継ぎ、今も${v.high+v.medium}件が未解決）`);
  conditions.push({id:'progress',detail:`前の自分での起動（${before}）のHigh・Medium ${was}件から${v.high+v.medium}件に減った`});
 }else conditions.push({id:'progress',detail:'この鎖は自分での起動で始まっていない（初めての起動）'});
 const order=['limit','fix-commit','test','no-escalation','records','progress'];
 conditions.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
 return {conditions,open:{high:v.high,medium:v.medium},chainDir,members,
  retry:{head,branch,hashes:[],bindings:[{binding:plan.command?{...bound,test:plan.command}:bound,requestFile:path.join(chainDir,'request.md'),chain:true}]}};
}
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

export function sessionTexts(options){
 const s=sessionEntries(options);
 if(!s.entries)return {texts:null,reason:s.reason};
 const kept=s.entries.map(e=>e.text).filter(t=>norm(t).length>=MIN_TEXT);
 return kept.length?{texts:kept}:{texts:null,reason:'記録に照合できる長さの依頼が無い'};
}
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
/** The time the same session made its next worktree in this repository (Infinity when none): its start prompt and the
 * prompts after it are not plainly this work's (astra A-H6). */
export function originNext(worktree,origin){
 if(!origin?.sessionId)return Infinity;
 return Math.min(Infinity,...sessionOrigins(worktree,origin.sessionId).filter(at=>at>origin.createdAt));
}
/**
 * A --request-file against the record. Where the start is identified, the file holds it in full (whitespace aside) or
 * the call stops as a mismatch (the sentences it lacks). Where it is not, the two cases stay apart: no record at all
 * (another Host) passes as unverified; a record without an identified start passes only when the file holds one of
 * the user's prompts in full, and says that this is all that was checked.
 */
export function originalCheck(original,identified,session,task=null){
 const text=flat(original);
 if(identified?.ok)return text.includes(flat(identified.start))?{ok:true}:{ok:false,kind:'mismatch',missing:sentences(identified.start).filter(s=>!text.includes(flat(s))).slice(0,3)};
 if(!session?.entries)return {ok:true,unverified:identified?.reason??session?.reason??'記録が無い'};
 // #2379: a short prompt (「ASCを最新にして」) passes only as the whole file, and only when the record holds no prompt of
 // MIN_TEXT characters: contained in a longer file it would let any text pass beside it (「はい」 is in many), and beside a
 // longer prompt a file of 「はい」 alone would drop the real request (independent review M1).
 const long=session.entries.filter(e=>norm(e.text).length>=MIN_TEXT);
 const held=long.length?long.some(e=>text.includes(flat(e.text))):session.entries.some(e=>Boolean(norm(e.text))&&text===flat(e.text));
 if(held)return {ok:true,unverified:`作業開始の発話を特定できない（${identified?.reason??'理由なし'}）。このsessionの利用者の発話の1つを全文で含むことだけ確かめた`};
 // #2791 (review 001 H1): a worktree a subagent made (worktreeMaker's task): the file may hold the text its parent gave
 // it, in full. It is the parent's text, not the user's: the request says so in its heading (delegation).
 // The same bound as a prompt (#2379): a short text passes only as the whole file.
 if(typeof task==='string'&&norm(task)&&(norm(task).length>=MIN_TEXT?text.includes(flat(task)):text===flat(task)))return {ok:true,delegation:true,unverified:`作業開始の発話を特定できない（${identified?.reason??'理由なし'}）。このworktreeを作ったsubagentへの親の委任の本文を全文で含むことだけ確かめた（利用者の発話ではない）`};
 return {ok:false,kind:'unidentified',reason:identified?.reason??'理由なし'};
}

// A warning Node prints while a test runs ("(node:123) ExperimentalWarning: …", "(node:123) [DEP0040] DeprecationWarning:
// …"; "# " before it where node:test passes a child's stderr on), and the hint line Node prints right after it. Neither
// says why a test failed; on Node 22 node:sqlite prints one, after or before the reason as the run happens to order them.
const NODE_WARNING=/^(?:# )?\(node:\d+\) (?:\[[A-Z0-9_]+\] )?\S*Warning: /,NODE_WARNING_HINT=/^(?:# )?\(Use `node --trace-(?:warnings|deprecation)\b/;
/**
 * The lines of a test log without colours and without Node's warning lines (a hint only right after a warning), each as
 * {raw, line}: raw keeps its indentation (#2759: a TAP block's own keys are read at its indentation), line is trimmed.
 */
function testLogEntries(log){
 const entries=[];let warned=false,at=0;
 // at: the line's first character in the log (#2759: read against the size of the log at the cut).
 for(const part of String(log).split(/(\r?\n)/)){
  if(/^\r?\n$/.test(part)){at+=part.length;continue;}
  const raw=part.replace(/\x1b\[[0-9;]*m/g,''),l=raw.trim(),hint=warned&&NODE_WARNING_HINT.test(l);warned=NODE_WARNING.test(l);
  if(!warned&&!hint)entries.push({raw,line:l,at});
  at+=part.length;
 }
 return entries;
}
/** The lines of a test log without colours, trimmed, without Node's warning lines (a hint only right after a warning). */
const testLogLines=log=>testLogEntries(log).map(e=>e.line);
/**
 * Every line of a test log that names a failure (node:test, TAP, jest, vitest, pytest, go), whole and once each.
 * `skip`: positions in testLogLines that are not failures (#2759: the files a time-out cut, by position, so the same text
 * at another position, a test that failed by itself, is still named).
 */
const failedLines=(log,skip=new Set())=>[...new Set(testLogLines(log).filter((l,i)=>!skip.has(i)&&/^(?:✖|not ok\b|FAIL(?:ED)?\b|●|--- FAIL\b|×)/.test(l)&&!/^✖ failing tests:?$/.test(l)))];
/** Lines of a test log that name a failure, at most 5; the last 2 lines if none (Node's warning lines are never shown). */
export function failedTests(log){
 const hits=failedLines(log);
 return (hits.length?hits.slice(0,5):testLogLines(log).filter(Boolean).slice(-2)).map(l=>oneLine(l,150));
}
/**
 * The forms of a count line review-run reads, an example of each with its runner: shown when a log has none, and in
 * --help and v05/USAGE.md (the same strings).
 */
export const COUNT_LINE_FORMS=Object.freeze([
 ['ℹ tests 21','node:test'],['# pass 21','TAP'],['Tests: 21 passed, 21 total','Jest・Vitest'],['21 passed in 0.12s','pytest'],['test result: ok. 21 passed; 0 failed','cargo test'],
 ['21 runs, 40 assertions, 0 failures, 0 errors, 0 skips','minitest'],['21 tests, 0 failures','ExUnit等'],['21 examples, 0 failures','RSpec'],['ok  example.com/pkg 0.012s','go test'],
 ['OK (21 tests, 40 assertions)','PHPUnit'],['Tests run: 21, Failures: 0, Errors: 0, Skipped: 0','JUnit・Maven'],['Passed!  - Failed: 0, Passed: 21, Skipped: 0, Total: 21','dotnet test'],
].map(([line,runner])=>Object.freeze({line,runner})));
export const COUNT_LINE_EXAMPLES=COUNT_LINE_FORMS.map(f=>`${f.line}（${f.runner}）`).join(' / ');
/** The longest part of a line a declared testCountPattern is matched against (a declared expression runs on a bounded input). */
const COUNT_PATTERN_INPUT=1000;
// "21 runs, 40 assertions, 0 failures, 0 errors, 0 skips" (minitest), "21 tests, 0 failures" (ExUnit), "21 examples, 0
// failures, 2 pending" (RSpec): a list of counts with a total above 0, failures 0, and errors and invalid 0 when named.
const TALLY_TOTAL=/^(?:runs?|tests?|examples?|doctests?)$/,TALLY_ZERO=/^(?:failures?|errors?|invalid)$/,TALLY_OTHER=/^(?:assertions?|skips?|skipped|pending|excluded)$/;
/** The counts of a tally line ("21 tests, 0 failures"), or null for another line or a word not of a tally. */
function tally(l){
 if(!/^\d+ [a-z]+(?:, \d+ [a-z]+)*$/.test(l))return null;
 const items=l.split(', ').map(x=>x.split(' ')).map(([n,w])=>({n:Number(n),w}));
 return items.every(({w})=>TALLY_TOTAL.test(w)||TALLY_ZERO.test(w)||TALLY_OTHER.test(w))?items:null;
}
// The tests that ran: the total less the skipped, pending and excluded ones (they are counted in the total), above 0.
const TALLY_NOT_RUN=/^(?:skips?|skipped|pending|excluded)$/;
const tallyPassed=items=>items.some(({w})=>/^failures?$/.test(w))&&items.every(({n,w})=>!TALLY_ZERO.test(w)||n===0)
 &&items.filter(({w})=>TALLY_TOTAL.test(w)).reduce((s,{n})=>s+n,0)-items.filter(({w})=>TALLY_NOT_RUN.test(w)).reduce((s,{n})=>s+n,0)>0;
// Each with no failure in it: a runner prints these only when every test passed (or its failures are 0).
const PASSED_FORMS=[
 /^OK \([1-9]\d* tests?, \d+ assertions?\)$/,
 /^Passed! +- Failed: +0, Passed: +[1-9]\d*,/,
 /^Test summary: total: [1-9]\d*, failed: 0, succeeded: [1-9]\d*/,
];
// JUnit・Maven: tests run above 0, failures and errors 0, and fewer skipped than run (all skipped: none ran).
const junitPassed=l=>{const m=/^(?:\[[A-Z]+\] )?Tests run: ([1-9]\d*), Failures: 0, Errors: 0(?:, Skipped: (\d+))?(?:,|$)/.exec(l);return Boolean(m)&&Number(m[1])>Number(m[2]??0);};
// go test: "ok  <package>  0.012s" (or "(cached)") per package; "[no tests to run]" after it is a package that ran none.
const GO_OK=/^ok\s+\S+\s+(?:\d+(?:\.\d+)?s|\(cached\))(?:\s|$)/,NO_GO_TESTS=/\[no tests to run\]/;
// A line of the same runners that counts a failure: with one in the log, none of their passed lines is evidence (Maven
// with testFailureIgnore prints a passed module beside a failed one and exits 0; go prints ok beside FAIL).
const FAILED_FORMS=[/^(?:FAIL|--- FAIL)\b|^panic:/,/^(?:FAILURES|ERRORS)!$/,/^Failed! /,/^Test summary: total: \d+, failed: [1-9]/,
 /^(?:\[[A-Z]+\] )?Tests run: \d+, Failures: (?:[1-9]\d*, Errors: \d+|\d+, Errors: [1-9])/];
const failedTally=l=>{const items=tally(l);return Boolean(items)&&items.some(({n,w})=>TALLY_ZERO.test(w)&&n>0);};
/** The longest time the base's testCountPattern may take on one log (it runs in a child: a slow expression is stopped). */
export const COUNT_PATTERN_TIMEOUT_MS=10000;
/**
 * The indices of `lines` the declared pattern matches, each on its first COUNT_PATTERN_INPUT characters, in a child Node
 * that is stopped at `timeoutMs` (a pattern that backtracks without end cannot hold this call). Throws (code
 * ASC_COUNT_PATTERN) when the child does not answer in time or at all.
 */
function declaredMatches(pattern,lines,timeoutMs){
 const script='let s="";process.stdin.on("data",d=>{s+=d;});process.stdin.on("end",()=>{const {source,flags,lines}=JSON.parse(s);const re=new RegExp(source,flags);process.stdout.write(JSON.stringify(lines.flatMap((l,i)=>re.test(l)?[i]:[])));});';
 const r=spawnSync(process.execPath,['-e',script],{input:JSON.stringify({source:pattern.source,flags:pattern.flags,lines:lines.map(l=>l.slice(0,COUNT_PATTERN_INPUT))}),encoding:'utf8',timeout:timeoutMs,maxBuffer:64*1024*1024});
 let hits=null;try{hits=r.status===0?JSON.parse(r.stdout):null;}catch{/* no answer */}
 if(!Array.isArray(hits)){const error=Error(r.error?.code==='ETIMEDOUT'?`${Math.round(timeoutMs/1000)}秒で照合が終わらない`:`照合を実行できない（${oneLine(r.error?.message??r.stderr??`exit ${r.status}`,120)}）`);error.code='ASC_COUNT_PATTERN';throw error;}
 return new Set(hits);
}
/**
 * The count lines a runner prints at its end, at most 4: node:test ℹ, TAP #, jest/vitest Tests:, pytest/cargo "N passed"
 * (as before), and the forms above when no line of those runners counts a failure. `pattern`: the base's
 * testCountPattern (declaredCountPattern), matched in addition to them, on each line's first COUNT_PATTERN_INPUT
 * characters and within `timeoutMs` (declaredMatches throws past it).
 */
export function countLines(log,{pattern=null,timeoutMs=COUNT_PATTERN_TIMEOUT_MS}={}){
 const lines=String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim());
 const failed=lines.some(l=>FAILED_FORMS.some(re=>re.test(l))||failedTally(l));
 const declared=pattern?declaredMatches(pattern,lines,timeoutMs):new Set();
 return lines.filter((l,i)=>/^(?:ℹ (?:tests|pass|fail) \d+|# (?:tests|pass|fail) \d+|Tests?:\s+\d|.*\b\d+ (?:passed|failed)\b)/.test(l)
  ||!failed&&(tallyPassed(tally(l)??[])||PASSED_FORMS.some(re=>re.test(l))||junitPassed(l)||GO_OK.test(l)&&!NO_GO_TESTS.test(l))||declared.has(i))
  .slice(-4).map(l=>oneLine(l,120));
}
/**
 * The base's testCountPattern (light-path.json): a regular expression of a count line the runner of the project prints,
 * read at the base only (the change cannot loosen its own verification), as testCommand. {} when none is declared (or the
 * file cannot be read: the built-in forms alone, the stricter reading), {pattern}, or {stop} for a declaration that is not
 * a non-empty string, does not compile, or matches an empty line (it would take any output for a count).
 */
export function declaredCountPattern(worktree,base){
 const c=localConfig(worktree,base);
 if(!c||c.invalid||c.testCountPattern===undefined)return {};
 const p=c.testCountPattern,head='ASC review-run: baseの.agent-skill-chain/light-path.jsonのtestCountPatternが',tail='testしていない。Reviewerを起動していない。baseの宣言を直すか、宣言を消す。';
 if(typeof p!=='string'||!p)return {stop:`${head}空でない文字列でない。${tail}`};
 let re;try{re=new RegExp(p);}catch(error){return {stop:`${head}正規表現として不正（${oneLine(error.message,120)}）。${tail}`};}
 if(re.test(''))return {stop:`${head}空の行に一致する（どの出力も件数の行になる）。${tail}`};
 return {pattern:re};
}
/** The last non-empty lines of a test's log, each cut (the log of `x`, or its file when the record holds no log). */
function logTail(x,n=5){
 let log=x.log;if(typeof log!=='string'){try{log=fs.readFileSync(x.logFile,'utf8');}catch{return ['（logを読めない）'];}}
 const lines=log.split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(Boolean).slice(-n).map(l=>oneLine(l,150));
 return lines.length?lines:['（出力なし）'];
}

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
export function testEvidence(worktree,head='HEAD',{base=null,packageDigests=distributedAssetDigests}={}){
 const show=file=>{const r=gitRun(worktree,['show',`${head}:${file}`],{maxBuffer:4*1024*1024});return r.status===0?r.stdout:null;};
 // #2179 (astra A-H4): the tracked files are evidence too (a test file without a manifest), and a list that cannot be
 // read is not "no tests": --no-test is then refused as well.
 const listed=gitRun(worktree,['ls-tree','-r','--name-only','-z',head],{maxBuffer:64*1024*1024});
 if(listed.status!==0)return '追跡fileの一覧を読めないので、testが無いと確かめられない';
 const distributed=trustedDigests(worktree,base,packageDigests);
 const testFile=listed.stdout.split('\0').filter(trackedTestFile).find(f=>!distributedUnchanged(worktree,head,f,distributed));
 const pkg=show('package.json');
 if(pkg!==null){try{const t=JSON.parse(pkg)?.scripts?.test;if(typeof t==='string'&&t.trim()&&!/no test specified/i.test(t))return 'package.jsonのscripts.test';}catch{/* not JSON: no evidence from it */}}
 for(const name of ['Makefile','makefile','GNUmakefile']){const m=show(name);if(m!==null&&/^test\s*:/m.test(m))return `${name}のtestのtarget`;}
 for(const name of ['go.mod','Cargo.toml','pytest.ini','tox.ini'])if(show(name)!==null)return name;
 const py=show('pyproject.toml');if(py!==null&&/^\[tool\.pytest/m.test(py))return 'pyproject.tomlの[tool.pytest]';
 return testFile?`追跡されたtestのfile ${oneLine(testFile,80)}`:null;
}
/**
 * Whether a tracked file is one ASC's install placed and keeps, unchanged at `head`: under .agent-skill-chain/, with the
 * bytes this ASC package installs at that path, or the bytes the base's record (.agent-skill-chain/distribution.json at
 * `base`, an older install) lists for it. Such a file (the spec templates under templates/specs/, for one) is ASC's, not the
 * project's test. The record at HEAD is not trusted: a change could list its own test file there.
 */
const DISTRIBUTION_RECORD='.agent-skill-chain/distribution.json';
function trustedDigests(worktree,base,packageDigests){
 const known=[packageDigests()];
 if(base){
  const r=gitRun(worktree,['show',`${base}:${DISTRIBUTION_RECORD}`],{maxBuffer:4*1024*1024});
  if(r.status===0)try{const files=JSON.parse(r.stdout)?.files;if(files&&typeof files==='object'&&!Array.isArray(files))known.push(new Map(Object.entries(files)));}catch{/* no record at the base: only the package's own files */}
 }
 return known;
}
function distributedUnchanged(worktree,head,file,known){
 if(!file.startsWith('.agent-skill-chain/')||file===DISTRIBUTION_RECORD)return false;
 const expected=known.map(map=>map.get(file)).filter(value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value));
 if(!expected.length)return false;
 const blob=gitRun(worktree,['cat-file','blob',`${head}:${file}`],{encoding:'buffer',maxBuffer:4*1024*1024});
 return blob.status===0&&Buffer.isBuffer(blob.stdout)&&expected.includes(sha256Of(blob.stdout));
}
const TRACKED_TEST=[/(^|\/)(tests?|__tests__|spec|specs)\/[^/]+\.[A-Za-z0-9]+$/i,/(^|\/)test_[^/]+\.[A-Za-z0-9]+$|_test\.[^/]+$|\.(test|spec)\.[^/]+$/i];
/**
 * #2524: a document is not a test to run, wherever it is. ASC's own docs tell a project to copy the spec templates
 * (Markdown) to docs/specs/, and a docs-only project was then refused --no-test for its spec documents. Prose and markup
 * formats only (Markdown and its variants, plain text, reStructuredText, AsciiDoc, Org): a test runner reads none of them
 * as a test, except pytest's doctest files (test*.txt, collected by default without any settings), which stay tests.
 * Files a runner does read as tests stay (Gherkin .feature, code, snapshots and fixtures beside the tests).
 */
const DOCUMENT_FILE=/\.(md|markdown|mdx|txt|rst|adoc|asciidoc|org)$/i,DOCTEST_FILE=/(^|\/)test[^/]*\.txt$/i;
/** Whether a tracked path is a test file that shows the project has tests to run (a document never is). */
export const trackedTestFile=file=>Boolean(file)&&(DOCTEST_FILE.test(file)||!DOCUMENT_FILE.test(file)&&TRACKED_TEST.some(re=>re.test(file)));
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
 * PreToolUse guards never saw it (a merge they deny). It gets the same judgement here (toolDecision of
 * src/edit-context.mjs, as for a Bash call in the worktree). Returns the line of the stop, or null.
 */
export function testCommandStop(command,worktree,decide=defaultToolDecision){
 const d=startedCommandDecision(command,worktree,decide);
 if(!d)return null;
 return `ASC review-run: この検証の命令は実行しない。Bashで実行すればASCのguardが拒否する命令である（${oneLine(d.reason,200)}）。起動する前に止めた。検証の命令でmergeや作業の決まりに反する操作は行えない。Reviewerを起動していない。${Array.isArray(command)?'.agent-skill-chain/light-path.jsonのtestCommandを、testだけを実行する命令にする（外部への操作は、利用者がBashで確かめて実行する）。':'testだけを実行する命令を--test-commandに渡す（projectのtestは.agent-skill-chain/light-path.jsonのtestCommandに宣言できる）。'}`;
}
/** Whether a verification ran the declared test at `head` that `headConfig` (HEAD's light-path.json) declares. */
export const ranDeclared=(verification,head,headConfig)=>Boolean(verification?.ok&&!verification.unrun&&verification.source==='declared'
 &&verification.head===head&&Array.isArray(verification.command)&&JSON.stringify(headConfig?.testCommand)===JSON.stringify(verification.command));
export function runVerification({worktree,base,head,o,config=localConfig(worktree,base),run=groupSpawnSync,decide,platform=process.platform,recorded=null,slot=null,noLight}){
 const declared=hasTestCommand(config)?config.testCommand:null;
 if(!declared&&o.testCommand===undefined){
  if(o.noTest!==undefined){
   const evidence=testEvidence(worktree,head,{base});
   if(evidence)return {ok:false,message:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いたレビューは作らない。Reviewerを起動していない。${docsOnlyNoTestHint(worktree,base,head,true,noLight)}--no-testを外し、--test-command '<testの命令>'を付ける（.agent-skill-chain/light-path.jsonにtestCommandを宣言すれば以後は要らない）。`};
  }
  if(o.noTest!==undefined)return {ok:true,unrun:true,request:[`検証は未実行（親の理由: ${oneLine(o.noTest,300)}）。Reviewerは検証の結果を未確認として扱う。`],shown:'ASC review-run: 検証は未実行（--no-test）。'};
  return {ok:false,message:`ASC review-run: projectの必須の検証を命令の中で実行する（review.md：HEADで必須の検証を通してからレビューする）。.agent-skill-chain/light-path.jsonにtestCommandが無いので、--test-command '<testの命令>'を付ける（検証が無いprojectなら--no-test '<理由>'）。Reviewerを起動していない。`};
 }
 // The declared argv is judged as a given command is (it too runs here and not through the Bash tool).
 {const refused=declared?testCommandStop(declared,worktree,decide):givenTestStop(o.testCommand,worktree,decide);if(refused)return {ok:false,message:refused};}
 const limit=testTimeout(localConfig(worktree,base));if(limit.stop)return {ok:false,message:limit.stop};
 const grace=testStopGrace(localConfig(worktree,base));if(grace.stop)return {ok:false,message:grace.stop};
 // The count line form is the base's, whatever `config` is (a re-check passes none: it verifies with the chain's command).
 const counted=declaredCountPattern(worktree,base);if(counted.stop)return {ok:false,message:counted.stop};
 const lease=slot??testSlotLease({label:worktree});
 let x;try{x=execTest({worktree,declared,command:o.testCommand,countPattern:counted.pattern,run,platform,recorded,timeoutMs:limit.ms,stopGraceMs:grace.ms,slot:lease});}finally{lease.release();}
 const failure=testFailure(x,FIX_AND_CHAIN);if(failure)return {ok:false,message:failure};
 if(x.countStop)return {ok:false,message:x.countStop};
 const after=git(worktree,['rev-parse','HEAD']),status=git(worktree,['status','--porcelain']);
 if(after!==head||status===null||status!=='')return {ok:false,message:`ASC review-run: test（${oneLine(x.shown,160)}）の実行でworktreeかHEADが変わった。Reviewerを起動していない。testが書いた変更を確かめ、戻すかcommitしてから同じ命令を実行する。log: ${x.logFile}`};
 return testPassed(x,`HEAD ${head}で実行`,{head,command:declared??o.testCommand});
}
/**
 * #2460: the line saying the --test-command given to this call is not the command it verifies with, and why; null when it
 * is (or none was given). A declared testCommand (light-path.json) is the project's command. A re-check verifies with the
 * command its first review recorded, so the fix is compared on the same test and does not narrow it silently; a change of
 * the command goes through the declaration, which the Reviewer reads in the diff. A docs-only change on the light path runs
 * no test at all (light), so a given command is said to be unused there too.
 */
export function unusedTestCommand(given,{declared=null,stored=null,light=false,replay=false,platform=process.platform}={}){
 if(typeof given!=='string')return null;
 const head=`ASC review-run: 渡した--test-command（${oneLine(given,300)}）は実行しない。`;
 if(light)return `${head}risk-checkが軽い道とする文書だけの変更なので、testもReviewerも実行しない（testの宣言があっても同じ）。`;
 // CodeRabbit on #2464: the declaration given as the words it runs (`npm test` for ["npm","test"]) is the command that runs.
 const shown=declared?declared.map(x=>shellArg(x,platform)).join(' '):null;
 // The shown form, or the words joined when none needs quoting (Windows shows "npm" "test" for `npm test`, review 005 L1).
 // Words that need quoting are not joined bare: 'node --test a b.mjs' is not ["node","--test","a b.mjs"] (review 004 M1).
 const plain=declared&&declared.every(x=>/^[\w@%+=:,./-]+$/.test(x))?declared.join(' '):null;
 if(declared&&(given.trim()===shown||given.trim()===plain))return null;
 // CodeRabbit on #2464: an unchanged HEAD replays its review: no test runs, neither the given command nor the chain's.
 if(replay)return declared||stored!==given?`${head}このHEADはレビュー済みで、その結果を再提示するので、testを実行しない（記録した命令も実行しない）。`:null;
 if(declared)return `${head}.agent-skill-chain/light-path.jsonのtestCommand（${oneLine(shown,300)}）を実行する（宣言があると--test-commandは使われない）。`;
 // #2622: a re-check runs the recorded command and the given one after it (addedTestCommand): the given is not unused
 if(stored&&stored!==given)return `ASC review-run: 渡した--test-command（${oneLine(given,300)}）は、初回のreview-runが記録した命令（${oneLine(stored,300)}）に加えて実行する（記録した命令は置き換えない。検証を黙って狭めないため）。両方の命令と結果をReviewerへの依頼に書き、どちらかが失敗すれば検証は失敗する。`;
 return null;
}
/**
 * #2622: the command a re-check runs after the chain's own (its recorded command, which it keeps: recheckTestCommand)
 * when the parent gives another one, a test added after the first review (one that answers a question, say): the
 * verification is widened, never narrowed. null: none given, the same one, or one that replaces the recorded command.
 */
export function addedTestCommand(bound,given){
 const stored=typeof bound?.test==='string'&&bound.test?bound.test:null;
 if(!stored||typeof given!=='string'||given===stored)return null;
 return recheckTestCommand(bound,given).replaced?null:given;
}
/** #2622: the line of the request of a re-check that says a command was added to the recorded one. */
/** #2649 (CodeRabbit on 1ca54b5d5): the state of an added command whose output showed no count (testPassed), for the run's record. */
const addedUnrun=more=>more.unrun?{addedVerification:more.unrunWhy??'unrun'}:{};
const addedTestLine=({stored,added})=>`追加の検証：再確認では、初回の命令（\`${stored}\`）に加えて、親が--test-commandに渡した命令（\`${added}\`）も実行した。初回の命令は置き換えていない。下の行に、それぞれの結果がある。`;
/**
 * The command a re-check verifies with when HEAD declares none: the chain's (its first review's, or the one a re-check
 * adopted), or the one given now for a chain that has none. A chain whose first verification showed no count line
 * (no-evidence: exit 0 and nothing that shows a test ran) takes the --test-command given now instead of its own, so a form
 * the runner prints that review-run did not read does not leave the chain unconfirmed to the end; `replaced` names both
 * commands, for the request of the re-check (the Reviewer judges whether the new one narrows the old). A chain whose first
 * verification passed keeps its command (the verification is not narrowed in silence); so does a chain with no binding of
 * its own (adopted: its first verification is not known), and one a re-check of which has verified with a count line
 * (proven: a command replaced once and passed is not replaced again).
 */
export function recheckTestCommand(bound,given){
 const stored=typeof bound?.test==='string'&&bound.test?bound.test:null;
 // #2609 (A): a recorded command that the guard now stops (bound.guardStopped: an ASC update made the guard read it
 // otherwise, testCommandStop) can never run again, so the chain takes a --test-command in its place, whatever its first
 // verification was; the replacement and its reason go to the Reviewer as for no-evidence (replacedTestLine).
 const stopped=Boolean(stored)&&bound.guardStopped===true;
 // `replaceable`: a --test-command would replace the recorded command (its first verification showed no count line, and
 // no re-check has passed with one since; or the guard stops it), so a time-out does not say that a --test-command
 // changes nothing (testFailure).
 const replaceable=stopped||Boolean(stored)&&bound.verification===NO_EVIDENCE&&!bound.adopted&&!bound.proven;
 if(replaceable&&typeof given==='string'&&given!==stored)return {command:given,replaced:{from:stored,to:given,why:stopped?'guard':NO_EVIDENCE},replaceable};
 return {command:stored??given,replaced:null,replaceable};
}
/** Why a recorded command was replaced (recheckTestCommand), for the request of the re-check and the parent. */
const replacedWhy=why=>why==='guard'?'この鎖が記録した検証の命令は、今のASCのguardが止める命令（実行できない）なので':'この鎖の初回の検証はexit 0だが出力にtestの件数の行が無く（no-evidence）、testが走った証拠が無かったので';
/** The line of the request of a re-check that says its command was replaced (recheckTestCommand). */
const replacedTestLine=({from,to,why})=>`検証の命令の差し替え：${replacedWhy(why)}、親が--test-commandに渡した命令で検証した。旧: \`${from}\`、新: \`${to}\`。Reviewerは、新しい命令が旧い命令の検証の範囲を狭めていないか（同じtestを含むか）を確かめる。`;
/**
 * #2609 (A): the stop of a new first review that takes over a failed re-check whose recorded command the guard of this ASC
 * stops, when no other --test-command is given: the way that passes is a --test-command, which takes its place
 * (takeoverReplacement) and is named to the Reviewer, or the restart the decision owner allows. A testCommand the work
 * branch declares is not one (takeoverTest). null: the guard lets it run.
 */
function chainGuardStop(chainTest,worktree,decide,restart){
 const refused=testCommandStop(chainTest,worktree,decide);
 if(!refused)return null;
 const why=/命令である（(.*)）。起動する前に止めた/.exec(refused)?.[1]??'';
 return `ASC review-run: 引き継ぐ再確認の鎖が記録した検証の命令 ${JSON.stringify(chainTest)} は、今のASCのguardが止める命令なので実行しない（${oneLine(why,200)}）。Reviewerを起動していない。続けるには、testだけを実行する命令を--test-commandに渡して同じ命令を実行する（記録した命令をその命令に差し替えて検証し、差し替えた事実と新旧の命令をReviewerへの依頼に書く。--pre-commitを使うなら、commitの後のreview-runにも同じ--test-commandを付ける）。作業のbranchのlight-path.jsonの宣言は、初回の検証には使わない。新しい初回から検証を選び直すなら、${restart}`;
}
/**
 * #2609 (A): the stop of a re-check whose recorded command the guard stops, when no --test-command was given: the way
 * that passes is a --test-command, which the re-check takes in its place and names to the Reviewer (recheckTestCommand).
 */
export const recordedGuardStop=(message,next)=>message.replace(/testだけを実行する命令を--test-commandに渡す（[^）]*）。$/,'')
 +`この鎖が記録した命令は今のASCのguardが止めるので、再確認は--test-commandに渡した命令に差し替えて検証し、新旧の命令と差し替えの理由をReviewerへの依頼に書く。testだけを実行する命令（guardが止めない形。scriptの"$@"へ渡す引数は字句で書く）を付けて${next?`実行する: ${next} --test-command '<testの命令>'`:"、同じ命令を実行する。--pre-commitと、commitの後のreview-runの両方に、同じ--test-command '<testの命令>'を付ける（commitの後のreview-runは、同じ命令ならcommitの前のtestの結果を使う）"}`;
/** #2179: the checks of a --test-command before it runs (a masked failure, a command that verifies nothing, a guard's stop): the line of the stop, or null. */
function givenTestStop(command,worktree,decide){
 const masked=maskedFailure(command);
 if(masked)return `ASC review-run: --test-command（${oneLine(command,80)}）は「${masked}」を含み、testの失敗が命令の終了値に出ない形になり得るので、検証として実行しない。Reviewerを起動していない。testだけを実行する命令（\`&&\`での連結と出力の向け先は使える）を渡す。`;
 if(noopTest(command))return `ASC review-run: --test-command（${oneLine(command,80)}）は何も検証しない命令なので、検証の成功として扱わない。Reviewerを起動していない。projectのtestを実行する命令を渡す（testが無いprojectなら--no-test '<理由>'）。`;
 return testCommandStop(command,worktree,decide);
}
/**
 * Runs the declared argv (no shell) or the parent's command (a shell) in the worktree, its output to a log outside it.
 * #2430: in a process group of its own (src/test-process-group.mjs), so at the limit the runner itself gets SIGTERM and
 * names the files it was running, on Linux and through a shell too, and none of the test's processes is left behind.
 * `recorded`: the command is not this call's --test-command but the one the chain recorded ('recheck': its first review,
 * on a chain that does not take a replacement (recheckTestCommand); 'chain': the failed re-check a new first review takes
 * over), which a --test-command does not change (unusedTestCommand); 'replaceable': its first review's or the one that
 * replaced it, on a chain whose re-check takes a --test-command in its place (recheckTestCommand).
 */
function execTest({worktree,declared,command,convention=false,quick=false,countPattern=null,run=groupSpawnSync,platform=process.platform,recorded=null,timeoutMs=TEST_TIMEOUT_MS,stopGraceMs=null,slot=null}){
 const shown=declared?declared.map(x=>shellArg(x)).join(' '):command;
 // #2606: the machine-wide slot is taken first (a lease the caller releases; one lease covers the tests of one call). The
 // wait is outside the test's time limit and its elapsed time, and is reported apart.
 let slotInfo=null;
 if(slot){try{slotInfo=slot.hold();}catch(error){if(!['ASC_TEST_SLOT_WAIT','ASC_TEST_SLOT_SETTING'].includes(error?.code))throw error;
  return {t:{status:null,signal:null,error},log:'',logFile:null,counts:[],countStop:null,shown,declared:Boolean(declared),convention,quick,recorded:declared?null:recorded,elapsedMs:0,timeoutMs,slot:null};}}
 const dir=path.resolve(fs.mkdtempSync(path.join(os.tmpdir(),'asc-review-run-test-'))),logFile=path.join(dir,'test.log'),fd=fs.openSync(logFile,'w',0o600);
 const io={cwd:worktree,stdio:['ignore',fd,fd],timeout:timeoutMs,...(stopGraceMs!==null&&{stopGraceMs}),...(slot&&Object.keys(slot.env()).length?{env:{...process.env,...slot.env()}}:{})};
 let t;const started=Date.now();
 try{
  t=declared?run(declared[0],declared.slice(1),io):run(command,{...io,shell:true});
  // #2179 (astra A-M8): on Windows `npm` is npm.cmd, which starts only through a shell; the declared words are then run
  // through it (as a --test-command is), so a command that cannot start there is not taken for a failing test.
  if(declared&&t.error&&['ENOENT','EINVAL'].includes(t.error.code)&&platform==='win32')t=run(declared.map(x=>/^[\w./:=@\\-]+$/.test(x)?x:`"${x.replaceAll('"','""')}"`).join(' '),{...io,shell:true});
 }finally{fs.closeSync(fd);}
 // #2759: the log is read as bytes first, so the size at a cut (cutOutputBytes) is turned into a place in the text from
 // those bytes, whatever they hold (a byte that is not UTF-8 is read as U+FFFD, one character for any number of bytes).
 let log='',cutAt=null;try{const bytes=fs.readFileSync(logFile);log=bytes.toString('utf8');cutAt=cutPlace(bytes,t.cutOutputBytes);}catch{/* no output */}
 // A declared count pattern that does not finish on this log stops the verification (countStop), as an invalid one does.
 let counts=[],countStop=null;
 try{counts=countLines(log,{pattern:countPattern});}catch(error){if(error?.code!=='ASC_COUNT_PATTERN')throw error;countStop=`ASC review-run: baseの.agent-skill-chain/light-path.jsonのtestCountPatternを、test（${oneLine(shown,120)}）のlogに当てられない（${oneLine(error.message,120)}。同じ文字の繰返しを入れ子にした正規表現等）。検証の成功として扱わない。Reviewerを起動していない。baseの宣言を、行の先頭から決まった形を読む正規表現に直すか、宣言を消す。log: ${logFile}`;}
 return {t,log,logFile,cutAt,counts,countStop,shown,declared:Boolean(declared),convention,quick,recorded:declared?null:recorded,elapsedMs:Date.now()-started,timeoutMs,slot:slotInfo};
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
/**
 * #2759: the files a TAP log (node:test's reporter off a TTY below Node 24, which prints no "Interrupted while running:")
 * reports as ended by the cut and not as failed by themselves: a `not ok` at the top level, written after the cut
 * (`cutAt`: the place in the log's text when the group got SIGTERM, cutPlace of groupSpawnSync's cutOutputBytes; a file that ended on
 * SIGTERM before it, from its own test or another process, failed by itself), whose own closed block (its keys at two
 * spaces: a line of an error text or of a nested test is not one) names the cut's signal, `signal: 'SIGTERM'` (the
 * file's process ended on the group's SIGTERM before the runner did; Node 22.13's own output). Without `cutAt` (a
 * runner that does not tell it: Windows, or one given to review-run) none is read as cut. Each as {index, name}:
 * its position in testLogLines, and the name TAP escapes unescaped (`\#`, `\\`). Any other form is not read as cut and
 * stays a failed test: an exit code of its own, `cancelledByParent` (node:test reports a file whose event loop emptied
 * with a promise pending in the same words as one its runner cancelled), a `not ok` without a block or with one not
 * closed before the next line at the top level or the log's end (the runner writes the line and the block apart, and
 * may stop between them), and a nested test.
 */
export function cutTapTests(log,cutAt){
 if(!Number.isSafeInteger(cutAt)||cutAt<0)return [];
 const entries=testLogEntries(log),cut=[],from=cutAt;
 for(const [i,{raw,at}] of entries.entries()){
  const m=/^not ok \d+ - (.*?)(?: # .*)?$/.exec(raw);if(at<from||!m||entries[i+1]?.raw!=='  ---')continue;
  // The block ends at its own "  ..." only: one not closed before the next line at the top level is not read further.
  let end=-1;for(let j=i+2;j<entries.length;j++){const r=entries[j].raw;if(r==='  ...'){end=j;break;}if(r&&!/^\s/.test(r))break;}
  if(end<0)continue;
  if(entries.slice(i+2,end).some(e=>e.raw==="  signal: 'SIGTERM'"))cut.push({index:i,name:m[1].replace(/\\([\\#])/g,'$1')});
 }
 return cut;
}
/**
 * #2759: the place in the text of a log read from `bytes` (a Buffer) that its first `size` bytes end at (groupSpawnSync's
 * cutOutputBytes), or null without a size. The first bytes are decoded as the whole is (a byte that is not UTF-8 is one
 * U+FFFD in both; CodeRabbit on #2767), so the place is the same text; a character cut in two at that size counts as
 * after it.
 */
export function cutPlace(bytes,size){
 if(!Number.isSafeInteger(size)||size<0)return null;
 const head=bytes.subarray(0,size).toString('utf8'),whole=bytes.toString('utf8');
 // The decoder ends a character cut in two with U+FFFD; that character is not in the whole text there.
 return head.endsWith('\uFFFD')&&!whole.startsWith(head)?head.length-1:head.length;
}
/** The last line of the log that reports a test (✔ ✖ ok not ok PASS FAIL), or null: where a cut run had got to. */
const lastProgress=log=>String(log).split(/\r?\n/).map(l=>l.replace(/\x1b\[[0-9;]*m/g,'').trim()).filter(l=>/^(?:✔|✖|ok\b|not ok\b|PASS\b|FAIL\b)/.test(l)).at(-1)??null;
/** The line of a test that could not start or failed (`then`: what the parent does next), or null when it passed. */
function testFailure(x,then){
 const {t}=x;
 if(['ASC_TEST_SLOT_WAIT','ASC_TEST_SLOT_SETTING'].includes(t.error?.code))return `ASC review-run: test（${oneLine(x.shown,160)}）を始めていない。${t.error.message} testの失敗ではない。Reviewerを起動していない。`;
 if(t.error&&['ENOENT','EINVAL','EACCES'].includes(t.error.code))return `ASC review-run: test（${oneLine(x.shown,160)}）を起動できない（${oneLine(t.error.message,120)}）。testの失敗ではない。Reviewerを起動していない。命令が見つかるようにして（依存の導入・PATH）同じ命令を実行する。log: ${x.logFile}`;
 // #2421: a test cut at the limit is no failed test: the time-out, the files still running and the elapsed time come first,
 // and the other failed tests are named, those the log shows after the cut included (node:test also lists the
 // interrupted file as failing; that line is left out).
 if(t.error?.code==='ETIMEDOUT'){
  // (CodeRabbit on #2423) Every interrupted file is matched against every whole failed line; only what is shown is cut to 5.
  // #2759: a TAP log names the files the cut stopped in their `not ok` blocks instead (cutTapTests); those lines are not
  // failed tests either.
  // The TAP names are shown only; their lines are left out of the failures by position (CodeRabbit on #2767: a spec line
  // of the same name before them is another run's failure), and the section's names by name, as before.
  const interrupted=interruptedTests(x.log),tapCut=cutTapTests(x.log,x.cutAt),running=[...new Set([...interrupted,...tapCut.map(c=>c.name)])],limit=x.timeoutMs??TEST_TIMEOUT_MS;
  // A longer limit is named only while one can be declared: at the maximum, a larger value is refused (testTimeout).
  const cut=l=>{const rest=l.replace(/^✖\s+/,'');return interrupted.some(n=>rest===n||rest.startsWith(`${n} (`));};
  const failed=failedLines(x.log,new Set(tapCut.map(c=>c.index))).filter(l=>!cut(l)).slice(0,5).map(l=>oneLine(l,150));
  const shownRunning=running.slice(0,5).map(n=>oneLine(n,150)).join(' / ')+(running.length>5?` ほか${running.length-5}件`:'');
  // Only a way this state takes is named (A declared testCommand runs before --test-command (runVerification), so the way
  // to narrow it is the declaration; the convention test is the base's testConventionCommand, which neither of them
  // changes (CodeRabbit on #2423); a recorded command is not changed by --test-command either (unusedTestCommand).
  const way=x.convention?'時間のかかる試験fileを速くするか、baseの.agent-skill-chain/light-path.jsonのtestConventionCommandを見直して（規約の試験はtestCommandと--test-commandでは変わらない）同じ命令を実行する'
   :x.quick?'時間のかかる試験fileを速くするか、baseの.agent-skill-chain/light-path.jsonのpreCommitCommand（commitの前だけの短い検査）を見直して同じ命令を実行する'
   :x.declared?'時間のかかる試験fileを速くするか、.agent-skill-chain/light-path.jsonのtestCommandを見直して（宣言があると--test-commandは使われない）同じ命令を実行する'
   :x.recorded==='recheck'?'時間のかかる試験fileを速くして同じ命令を実行する。再確認は初回のreview-runが記録した命令で検証し、--test-commandの命令はそれに加えて実行するだけで、記録した命令を置き換えない（是正の後も初回と同じ命令で比べ、検証を黙って狭めないため）。検証の命令を変えるなら、変更の中で.agent-skill-chain/light-path.jsonにtestCommandを宣言してcommitし、同じ命令を実行する（再確認は宣言の命令で検証し、宣言は差分としてReviewerが読む）'
   :x.recorded==='replaceable'?'時間のかかる試験fileを速くするか、同じtestを含む速い命令を--test-commandに渡して同じ命令を実行する。この鎖の初回の検証には件数の行が無かったので、再確認は--test-commandの命令に差し替えて検証する（Reviewerは、新しい命令が旧い命令の検証の範囲を狭めていないかを確かめる）'
   :x.recorded==='chain'?'時間のかかる試験fileを速くして同じ命令を実行する。引き継ぐ再確認の鎖が記録した命令で検証し、--test-commandを付けても変わらない（別の命令では鎖を引き継がない）'
   :'時間のかかる試験fileを速くして同じ命令を実行する。--test-commandには全部の試験を流す命令を渡し、変更が届く試験だけを選んだ命令に替えない（commitの前の合格は、独立レビューとmerge-checkの証拠として再利用される）';
  return `ASC review-run: test（${oneLine(x.shown,160)}）が時間切れで打ち切られた（上限${minutesSeconds(limit)}、経過${minutesSeconds(x.elapsedMs??limit)}）。時間切れだったfile: ${running.length?shownRunning:`（runnerが示さない。最後に終わった試験: ${oneLine(lastProgress(x.log)??'なし',150)}）`}。失敗した試験（打ち切りの後に出たものを含む）: ${failed.join(' / ')||'なし'}。${t.groupLeft?'打ち切りの後も試験のprocessが残っている（停止を確認できない。同じ命令の前に止める）。':''}Reviewerを起動していない。${way}。${limit<TEST_TIMEOUT_MAX_MS?`testが正しく、この上限より長くかかるだけなら、baseの.agent-skill-chain/light-path.jsonにtestTimeoutMs（ミリ秒。${TEST_TIMEOUT_MIN_MS}〜${TEST_TIMEOUT_MAX_MS}）を宣言して上限を延ばせる（作業のbranchで足しても効かない）。`:`この上限はbaseのtestTimeoutMsで宣言できる最大（${minutesSeconds(TEST_TIMEOUT_MAX_MS)}）で、これより延ばせない。`}log: ${x.logFile}`;
 }
 if(t.error||t.status!==0)return `ASC review-run: test（${oneLine(x.shown,160)}）が失敗した（${t.error?oneLine(t.error.message,120):`exit ${t.status??t.signal}`}）。Reviewerを起動していない。落ちたtest: ${failedTests(x.log).join(' / ')||'（logを読む）'}。${then}。log: ${x.logFile}`;
 return null;
}
/**
 * What the parent can do about a log without a count line: the forms read, the declaration of the project's own form,
 * the replacement on a re-check, and the last lines of the log (to the parent only: the request does not get raw log lines).
 */
const noCountHelp=x=>`認識する件数の行の例: ${COUNT_LINE_EXAMPLES}。runnerの件数の行がこれらと違えば、baseの.agent-skill-chain/light-path.jsonのtestCountPatternにその行の正規表現を宣言できる（baseの宣言だけを読む）。初回がこの状態の鎖は、再確認で--test-commandを件数の行を出す命令に差し替えられる（新旧の命令をReviewerが読む。再確認はHEADが変わった時に起動する。HEADが同じなら前回の結果を出すだけで命令は実行しないので、是正をcommitした後の再確認で渡す）。logの最後の行: ${logTail(x).join(' / ')}（log: ${x.logFile}）`;
/** The verification of a passed run (`where`: at what it ran, for the request). */
// (CodeRabbit on #2313) `extra`: {head, command}, what ran at which HEAD (for the completion's record of the test).
function testPassed(x,where,extra={}){
 // #2606: the time the test took and the wait for its slot, apart.
 const timing=`試験${minutesSeconds(x.elapsedMs??0)}${slotNote(x.slot)?`、${slotNote(x.slot)}`:''}`;
 const summary=x.counts.length?x.counts.join('、'):'件数の行なし';
 const timed={timing:{testMs:x.elapsedMs??null,slotWaitMs:x.slot?.waitedMs??null,slots:x.slot?.slots??null,activeAtStart:x.slot?.active??null}};
 // #2179 (astra A-H4: `node -v` exits 0): a command the parent chose whose output shows no count of tests is not reported
 // as a passed verification. It is not refused either (a runner may print no counts): the Reviewer gets it as unconfirmed.
 if(!x.declared&&!x.counts.length)return {ok:true,source:'given',...extra,...timed,unrun:true,unrunWhy:NO_EVIDENCE,request:[`\`${x.shown}\`（親が--test-commandで指定）をASCが${where}：exit 0だが、出力にtestの件数の行が無く、testが走った証拠が無い。検証の結果は未確認として扱う（log: ${x.logFile}）`],shown:`ASC review-run: test（${oneLine(x.shown,120)}）はexit 0だが、出力にtestの件数の行が無い。検証の成功として扱わず、Reviewerへ未確認と伝える。${noCountHelp(x)}`};
 return {ok:true,source:x.declared?'declared':'given',...extra,...timed,request:[`\`${x.shown}\`（${x.declared?'.agent-skill-chain/light-path.jsonのtestCommand':'親が--test-commandで指定'}）をASCが${where}：成功（exit 0。${summary}。log: ${x.logFile}。${timing}）`],shown:`ASC review-run: test 成功（${oneLine(x.shown,120)}。${summary}。${timing}）。`};
}

/**
 * #2179 (x2179h): the tree `git add -A` would commit from the working directory now, written through a copy of the
 * worktree's index (the real index is not touched), or null. Taken before and after the test, and compared with the
 * commit's tree, so the commit holds exactly what the test ran on.
 */
export function worktreeTree(worktree){
 return addAllTree(worktree,gitPath(worktree,['rev-parse','--path-format=absolute','--git-path','index']));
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
/**
 * The first step a refused --no-test names for a docs-only change risk-check does not take light: the reasons it gives,
 * before the project's test (a docs-only change it takes light needs no test; a reason such as a workflow that deploys
 * on the merge may be the one thing in the way). After the commit, risk-check itself gives all of them; before it, the
 * tree is not committed, so the reasons come from the same judgement here. Empty for any other change, whose message
 * stays as it was. A call that is never light (`noLight`: 'recheck', or 'forced' for a full first review) names the
 * reasons only, and that its test stays required.
 */
function docsOnlyNoTestHint(worktree,base,ref,committed,noLight){
 const v=docsOnlyVerdict(worktree,base,ref);
 if(!v.docsOnly||v.light)return '';
 const shown=v.reasons.slice(0,3).map(r=>oneLine(r,200)).join('; '),more=v.reasons.length>3?` ほか${v.reasons.length-3}件`:'';
 // A re-check, and a full first review (--restart, a retry), is never taken light: the reasons are shown for what they
 // are, and the test is still needed.
 if(noLight)return `文書だけの変更で、risk-checkの判定はlight pathにならない（理由: ${shown}${more}）。${noLight==='recheck'?'再確認':'完全な初回レビュー（--restart等）'}はlight pathでも検証が要るので、`;
 const all=committed?`全部の理由とJSONは node ${shellArg(ascCli())} risk-check ${shellArg(worktree)} --base ${shellArg(base)} で確かめる。`:'理由はcommitの後に node '+shellArg(ascCli())+` risk-check ${shellArg(worktree)} --base ${shellArg(base)} でも確かめられる。`;
 return `文書だけの変更だが、risk-checkの判定でlight pathにならない（理由: ${shown}${more}）。testを流す前に、まずこの理由を確かめる（light pathならtestも独立レビューも要らない）。${all}理由を取り除けない場合に限り、`;
}
function mainTestPlan({worktree,base,o,recheck,bound,tree,forced=false}){
 const declaredAt=ref=>{const c=localConfig(worktree,ref);return hasTestCommand(c)?c.testCommand:null;};
 if(recheck){
  const atTree=declaredAt(tree),atBase=atTree?null:declaredAt(base),chain=recheckTestCommand(bound,o.testCommand).command;
  const added=addedTestCommand(bound,o.testCommand);
  const plan=atTree?{declared:atTree,gate:true}:atBase?{declared:atBase}:chain!==undefined&&chain!==null?{command:chain,...(added&&chain===bound?.test?{added}:{})}:null;
  // #2442 (CodeRabbit on 686238ae5): a chain with no binding and no declaration has no test of its own: the commit
  // waits for --test-command (or --no-test), as the re-check after it does.
  // A --no-test there is taken only where the project has no test, as for a first review (independent review 006 M1).
  if(!plan&&!bound&&o.noTest!==undefined){const evidence=testEvidence(worktree,tree,{base});if(evidence)return {stop:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いた再確認は作らない。commitしていない。Reviewerを起動していない。${docsOnlyNoTestHint(worktree,base,tree,false,'recheck')}--no-testを外し、--test-command '<testの命令>'を付ける。`};}
  if(!plan&&!bound&&o.noTest===undefined)return {stop:`ASC review-run: この鎖には検証の命令の記録が無く（初回をreview-runが始めていない）、HEADにもbaseにもtestの宣言が無い。検証せずにcommit・再確認しない。commitしていない。Reviewerを起動していない。--test-command '<testの命令>'（検証が無いprojectなら--no-test '<理由>'）を付けて同じ命令を実行する。`};
  if(!plan&&bound?.verification==='unrun'){const evidence=testEvidence(worktree,tree,{base});if(evidence)return {stop:`ASC review-run: この鎖は検証なしで始まったが、今の変更にはtestがある（${evidence}）。検証せずにcommit・再確認しない。commitしていない。Reviewerを起動していない。--test-command '<testの命令>'を付けて同じ命令を実行する。`};}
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
 if(o.noTest!==undefined){const evidence=testEvidence(worktree,tree,{base});if(evidence)return {stop:`ASC review-run: --no-testを受け付けない。このprojectにはtestがある（${evidence}）ので、検証を省いたレビューは作らない。commitしていない。Reviewerを起動していない。${docsOnlyNoTestHint(worktree,base,tree,false,forced?'forced':undefined)}--no-testを外し、--test-command '<testの命令>'を付ける（.agent-skill-chain/light-path.jsonにtestCommandを宣言すれば以後は要らない）。`};return {plan:null};}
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
export {PRE_COMMIT_FILE,PRE_COMMIT_SCHEMA};
/**
 * #2784 (a project whose whole testCommand took 26 minutes on a loaded machine ran it before every small commit): the
 * base's light-path.json may declare preCommitCommand (an argv, as testCommand), a short check that --pre-commit runs in
 * place of the main test of its plan. Read at the base only, as testCommand: the change cannot declare it for itself.
 * Its pass lets the commit through and nothing else: it is recorded with plan {preCommit} (preCommitTested takes no test
 * from it), so the review after the commit, host-session's gate, local-check and merge-check still run or require the
 * whole test at HEAD. A light-path.json that cannot be read keeps the whole test (fail closed); a declaration that is
 * not such an argv stops. Returns {argv}, {} or {stop}.
 */
/**
 * The base's light-path.json may declare defaultTestCommand (a shell command, as a --test-command is): the --test-command of
 * a first review and its --pre-commit that give neither --test-command nor --no-test. Not a declaration of the project's
 * test (testCommand): merge-check, local-check and the re-check gate do not read it, and a re-check runs its chain's
 * recorded command as before. Ignored where testCommand is declared (that runs instead). Read at the base only, so the
 * change cannot choose its own test. `config` is localConfig at the base. Returns {command}, {stop} or {} (none declared).
 */
export function defaultTestCommand(config){
 const v=config&&!config.invalid?config.defaultTestCommand:undefined;
 if(v===undefined||hasTestCommand(config))return {};
 if(typeof v!=='string'||!v.trim())return {stop:'ASC review-run: baseの.agent-skill-chain/light-path.jsonのdefaultTestCommandが、空でない文字列（--test-commandに渡す命令）でない。testしていない。commitしていない。Reviewerを起動していない。baseの宣言を直すか、--test-command \'<testの命令>\'を付ける。'};
 return {command:v};
}
export function preCommitCommandPlan(worktree,base){
 const c=localConfig(worktree,base);
 if(!c||c.invalid||c.preCommitCommand===undefined)return {};
 if(!hasTestCommand({testCommand:c.preCommitCommand}))return {stop:'ASC review-run: baseの.agent-skill-chain/light-path.jsonのpreCommitCommandが、空でない文字列の配列（argv）でない。testしていない。commitしていない。Reviewerを起動していない。baseの宣言を直すか、宣言を消す（消せばcommitの前にもtestCommandの全体を流す）。'};
 return {argv:c.preCommitCommand};
}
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
// #2606: one slot for the tests of this call (the convention test and the test), taken when the first starts.
export async function preCommitStep(options){
 const slot=options.slot??testSlotLease({label:options.worktree});
 try{return await preCommitSteps({...options,slot});}finally{slot.release();}
}
async function preCommitSteps({worktree,base,o,recheck,bound,last,decide,run,cmd,forced=false,warn,emitDesign,chainTest=null,protectedBases=[],slot}){
 const lines=[],stop=line=>({stop:true,lines:[...lines,line]});
 const top=gitPath(worktree,['rev-parse','--show-toplevel']);
 if(!top)return stop('ASC review-run: worktreeのrootを読めない。testしていない。commitしていない。Reviewerを起動していない。');
 // The recorded base a merged branch gave way to stays protected: the PR may still target it.
 const branchStop=[base,...protectedBases].map(ref=>commitBranchStop(worktree,ref)).find(Boolean);
 if(branchStop)return stop(branchStop);
 const status=git(worktree,['status','--porcelain']);
 if(status===null)return stop('ASC review-run: worktreeの状態を読めない。testしていない。commitしていない。Reviewerを起動していない。');
 if(status===''){
  const v=last?.status.review.verdict;
  if(v&&v.high+v.medium>0&&last.status.targetHead===git(worktree,['rev-parse','HEAD']))return stop(`ASC review-run: commitする変更が無い。前回のレビュー（${last.outputDir}）のHigh ${v.high}件・Medium ${v.medium}件が未解決のまま、HEADも変わっていない。編集の命令が失敗していないか確かめ（\`;\`で続けた命令の失敗はこの命令を止めない）、直してから同じ命令を実行する。判断者の決定（質問への結び付けのasc-question-finding、または指摘への直接のasc-finding-decision）がある指摘だけが残るなら、--pre-commitとcommitを外して同じ命令を実行すると照合の結果を示す。直すコードが無く、検証だけで済む指摘（testを実行していない等）なら、--pre-commitとcommitを外し、--verification-onlyを付けて同じHEADで再確認する（再確認の回数に数える）。Reviewerを起動していない。`);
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
 // #2517: a new first review that takes over a failed re-check verifies with that chain's command after the commit, and
 // refuses another command or --no-test there; the test before the commit takes the same command and refuses the same,
 // so it never commits a change the next call refuses, nor reports a command it did not run.
 // The base's declaration, else the chain's command (takeoverTest): a declaration only the tree adds is not one here.
 const takeover=chainTest?takeoverTest(worktree,base,chainTest):null,byChain=Boolean(takeover?.command);
 const replacement=byChain?takeoverReplacement(takeover,o,worktree,decide):null;
 {const g=byChain&&!replacement?chainGuardStop(chainTest,worktree,decide,'判断者が許可した場合だけ、新しい初回からレビューする。'):null;if(g)return stop(g.replace('Reviewerを起動していない。','testしていない。commitしていない。Reviewerを起動していない。'));}
 if(byChain&&!replacement&&(o.noTest!==undefined||o.testCommand!==undefined&&o.testCommand!==chainTest))return stop(`ASC review-run: 引き継ぐ再確認の鎖は検証の命令 ${JSON.stringify(chainTest)} で検証した。別の命令や--no-testでは引き継がない。testしていない。commitしていない。Reviewerを起動していない。同じ鎖の検証で続けるなら、--test-commandと--no-testを外して同じ命令を実行する。`);
 const planOptions=byChain?{...o,testCommand:replacement?replacement.to:chainTest,noTest:undefined}:o;
 const p=testPlan({worktree,base,o:planOptions,recheck,bound,tree,forced});
 if(p.stop)return stop(p.stop);
 const plan=p.plan;
 {const unused=plan&&unusedTestCommand(o.testCommand,{declared:plan.declared,stored:plan.command});if(unused)lines.push(unused);}
 if(!plan&&o.noTest===undefined){const unused=unusedTestCommand(o.testCommand,{light:true});if(unused)lines.push(unused);}
 // The pass without a test is recorded too (plan null: preCommitTested takes no test from it), so the hook tells it from
 // a failed or missing check (commitRecordDecision of src/edit-context.mjs).
 if(!plan){lines.push('ASC review-run: commitの前に実行するtestは無い（risk-checkが軽い道とする文書だけの変更、または--no-test）。続けてcommitし、review-runが判定する。');return {lines,record:{schema:PRE_COMMIT_SCHEMA,status:'passed',tree,base,plan:null}};}
 {const refused=plan.command!==undefined?givenTestStop(plan.command,worktree,decide):plan.declared?testCommandStop(plan.declared,worktree,decide):null;
  // #2609 (A): a re-check whose recorded command the guard stops takes a --test-command in its place (recordedGuardStop)
  const shown=refused&&recheck&&bound?.guardStopped&&plan.command===bound.test?recordedGuardStop(refused,null):refused??(plan.added?givenTestStop(plan.added,worktree,decide):null);
  if(shown)return stop(shown.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));}
 // #2784: the base's short check before the commit, in place of the main test; the convention test stays. A re-check
 // that adds a --test-command (plan.added) keeps the whole plan (CodeRabbit on 663681e84): the call after the commit takes
 // the added command only from a record of both runs, so the short check would leave it run nowhere.
 const quick=plan.added?{}:preCommitCommandPlan(worktree,base);if(quick.stop)return stop(quick.stop);
 if(quick.argv){const refused=testCommandStop(quick.argv,worktree,decide);if(refused)return stop(refused.replace('light-path.jsonのtestCommandを','light-path.jsonのpreCommitCommandを').replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));}
 const limit=testTimeout(localConfig(worktree,base));if(limit.stop)return stop(limit.stop.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
 const grace=testStopGrace(localConfig(worktree,base));if(grace.stop)return stop(grace.stop.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
 const counted=declaredCountPattern(worktree,base);if(counted.stop)return stop(counted.stop.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
 // #2413: the declared tests of the rules every test file follows run first (they are few and fail fast).
 if(plan.conventions){
  const refused=testCommandStop(plan.conventions,worktree,decide);if(refused)return stop(refused.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  const cx=execTest({worktree,declared:plan.conventions,convention:true,countPattern:counted.pattern,run,timeoutMs:limit.ms,stopGraceMs:grace.ms,slot});
  const failed=testFailure(cx,'試験fileが従う規約（baseのlight-path.jsonのtestConventionCommand）の試験である。直して同じ命令を実行する');
  if(failed)return stop(failed.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  if(cx.countStop)return stop(cx.countStop.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  lines.push(testPassed(cx,'').shown.replace('ASC review-run: test ','ASC review-run: commitの前の規約のtest（試験fileを変えたので実行） '));
 }
 // Where a --test-command is not what the review after the commit takes, the time-out says so (testFailure): a re-check
 // runs its recorded command, and a new first review that takes over a failed re-check (`chainTest`) runs that chain's.
 const recorded=plan.declared?null:recheck?(recheckTestCommand(bound,o.testCommand).replaceable&&[bound.test,o.testCommand].includes(plan.command)?'replaceable':typeof bound?.test==='string'&&bound.test&&plan.command===bound.test?'recheck':null):chainTest&&plan.command===chainTest?'chain':null;
 const x=quick.argv?execTest({worktree,declared:quick.argv,quick:true,countPattern:counted.pattern,run,timeoutMs:limit.ms,stopGraceMs:grace.ms,slot}):execTest({worktree,declared:plan.declared,command:plan.command,countPattern:counted.pattern,run,recorded,timeoutMs:limit.ms,stopGraceMs:grace.ms,slot});
 const failure=testFailure(x,quick.argv?'commitの前だけの検査（baseのlight-path.jsonのpreCommitCommand）である。直して同じ命令を実行する':'直して同じ命令を実行する');
 if(failure)return stop(failure.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
 if(x.countStop)return stop(x.countStop.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
 // CodeRabbit on #2335: a test that switched the branch (same HEAD, same tree) would leave the commit on another branch.
 const branchAfter=[base,...protectedBases].map(ref=>commitBranchStop(worktree,ref)).find(Boolean);
 if(branchAfter)return stop(branchAfter.replace('testしていない。',`testの後に確かめた（log: ${x.logFile}）。`));
 if(worktreeTree(worktree)!==tree)return stop(`ASC review-run: test（${oneLine(x.shown,160)}）の実行で作業treeの内容が変わった。testした内容とcommitする内容が違うので止めた。commitしていない。Reviewerを起動していない。testが書いた変更を確かめ、戻してから同じ命令を実行する。log: ${x.logFile}`);
 // #2784: not the review's verification: the review after the commit runs the whole test at HEAD.
 if(quick.argv){
  lines.push(`${testPassed(x,'').shown.replace('ASC review-run: test ','ASC review-run: commitの前だけの検査（baseのlight-path.jsonのpreCommitCommand） ')}続くgit commitの後のreview-runは、レビューの前にHEADで全体のtest（${oneLine(plan.declared?plan.declared.map(a=>shellArg(a)).join(' '):plan.command,120)}）を実行する（この検査の合格は、レビュー・local-check・merge-checkの証拠にしない）。`);
  return {lines,record:{schema:PRE_COMMIT_SCHEMA,status:'passed',tree,base,chain:last?.outputDir??null,plan:{preCommit:quick.argv},x:{shown:x.shown,counts:x.counts,logFile:x.logFile,elapsedMs:x.elapsedMs}}};
 }
 // #2622: the command added to the recorded one runs after it; a failure of either stops before the commit
 let xa=null;
 if(plan.added){
  xa=execTest({worktree,command:plan.added,countPattern:counted.pattern,run,timeoutMs:limit.ms,stopGraceMs:grace.ms,slot});
  const failed=testFailure(xa,'追加した命令（--test-command）の試験である。直して同じ命令を実行する');
  if(failed)return stop(failed.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  if(xa.countStop)return stop(xa.countStop.replace('Reviewerを起動していない。','commitしていない。Reviewerを起動していない。'));
  if(worktreeTree(worktree)!==tree)return stop(`ASC review-run: test（${oneLine(xa.shown,160)}）の実行で作業treeの内容が変わった。testした内容とcommitする内容が違うので止めた。commitしていない。Reviewerを起動していない。testが書いた変更を確かめ、戻してから同じ命令を実行する。log: ${xa.logFile}`);
 }
 lines.push(`${testPassed(x,'').shown.replace('ASC review-run: test ','ASC review-run: commitの前のtest ')}${xa?testPassed(xa,'').shown.replace('ASC review-run: test ','（追加の命令: test ').replace(/。$/,'）。'):''}続くgit commitの後のreview-runは、HEADがこの内容ならtestを繰り返さない。`);
  const kept=v=>({shown:v.shown,counts:v.counts,declared:v.declared,logFile:v.logFile,elapsedMs:v.elapsedMs,slot:v.slot});
  return {lines,record:{schema:PRE_COMMIT_SCHEMA,status:'passed',tree,base,chain:last?.outputDir??null,plan,x:kept(x),...(xa?{xAdded:kept(xa)}:{})}};
}
/**
 * #2179 (x2179i): the test --pre-commit ran, for the review-run after the commit: {x, tree, gate, head, command} when HEAD
 * holds the tested tree, the working tree is clean, and the base, the chain and the test this call would run are the
 * recorded ones; else null (the review's own verification runs at HEAD).
 */
export function preCommitTested({stateDir,worktree,base,o,recheck,bound,last,forced=false}){
 const record=readJson(path.join(stateDir,PRE_COMMIT_FILE));
 if(record?.schema!==PRE_COMMIT_SCHEMA||record.status!=='passed'||!record.plan||!record.x)return null;
 // #2784: the pass of preCommitCommand only lets the commit through; the review verifies the whole test at HEAD.
 if(record.plan.preCommit!==undefined)return null;
 const head=git(worktree,['rev-parse','HEAD']),tree=git(worktree,['rev-parse','HEAD^{tree}']);
 if(!head||tree!==record.tree||record.base!==base||record.chain!==(last?.outputDir??null)||git(worktree,['status','--porcelain'])!=='')return null;
 const p=testPlan({worktree,base,o,recheck,bound,tree,forced});
 if(p.stop)return null;
 // #2649 (PR #2612, re-check 005): the call after the commit (the printed chain) does not repeat the --test-command
 // added before it. Its plan is then the recorded one without `added`: the record of the tested tree (both commands
 // passed) is taken whole, so the added result reaches the Reviewer. Another added command is another plan (run at HEAD),
 // and so is the recorded command given again (CodeRabbit on 1ca54b5d5): only a call that names no command leaves it to the record.
 const recordedOwn={...record.plan};delete recordedOwn.added;
 const same=JSON.stringify(p.plan)===JSON.stringify(record.plan)||Boolean(record.plan.added&&record.xAdded&&o.testCommand===undefined&&p.plan&&!p.plan.added)&&JSON.stringify(p.plan)===JSON.stringify(recordedOwn);
 if(!same)return null;
 return {x:record.x,tree,gate:Boolean(record.plan.gate),head,command:record.plan.declared??null,...(record.plan.added&&record.xAdded?{xAdded:record.xAdded,added:record.plan.added}:{})};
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
// #2448: issueRefs (the Issue references of a text) is in src/session-request.mjs, which sessionRequest reads it from.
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
 // #2753 (review M2): the body is unquoted text of anyone who writes the Issue, so its end is said by its length (a
 // heading inside it neither ends it nor counts as review-run's), for the re-check that reads it again.
 if(issue)parts.push(`### Issue #${issueNumber}${ISSUE_BODY_KIND}`,'',`title: ${issue.title??''}`,`url: ${issue.url??''}`,issueLengthLine(String(issue.body)),'',issue.body,'');
 // #2179: an Issue the parent named and gh could not read is said, not dropped: the Reviewer knows what it was not given.
 if(issueUnread)parts.push(`### Issue #${issueNumber}（本文なし）`,'',issueUnreadNote(issueNumber,issueUnread),'');
 return parts;
}
/** #2753: the text of "## 元要求の原文" of a first review's request and where the Issue section review-run wrote is in it. */
export function originalRequestSection(args){
 const parts=originalRequestParts(args),text=parts.join('\n');
 // A body that is empty is no Issue body (CodeRabbit on 04e345ecd): the parts hold no section, so it is not read again.
 if(!args.issue||!String(args.issue.body).length)return {original:text,issue:null};
 const heading=`### Issue #${args.issueNumber}${ISSUE_BODY_KIND}`,body=String(args.issue.body);
 // The section is the last but one block it pushed (heading, '', title, url, length, '', body, ''): found from the end.
 const bodyEnd=text.length-1,bodyStart=bodyEnd-body.length,at=text.lastIndexOf(`${heading}\n`,bodyStart);
 return {original:text,issue:at>=0&&text.slice(bodyStart,bodyEnd)===body?{number:String(args.issueNumber),at,bodyStart,bodyEnd}:null};
}
export function reviewRequest({original,added=[],issue,issueNumber,issueUnread,requestFile,worktree,base,mergeBase,head,reasons,verified,uncertain,design=[],codeGraph=[]}){
 const parts=originalRequestParts({original,added,issue,issueNumber,issueUnread,requestFile});
 parts.push('## 対象',`worktree: ${worktree}`,`base: ${base}（merge-base ${mergeBase}）`,`HEAD: ${head}`,'',
  '## risk-checkの判定（ASCの機械判定。独立レビューが要る理由。見る点の手掛かり）',bullets(reasons.map(r=>String(r).replace(/\s+/g,' ').slice(0,400)),'- （理由なし）'),'',
  '## 実行した検証（ASCがこの呼出しの中で実行した結果）',bullets(verified,'- （記載なし。検証の結果は未確認として扱う）'),'',
  '## 特に確かめてほしい不確実な点（親の記載：点・処置・根拠）',bullets(uncertain,'- （記載なし）'),'');
 if(design.length)parts.push(DESIGN_HEADING,...design,'');
 // The code graph's difference (src/code-graph-diff.mjs): its heading is its first line; none without a configuration.
 if(codeGraph.length)parts.push(...codeGraph,'');
 return parts.join('\n');
}

const oneLine=(text,max=LINE_MAX)=>clip(text,max);
export {findingsCatalogue,recheckLines};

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
 // #2575: the open lines' ids and the reached questions answered unresolved, as merge-check identifies them.
 const ids=openFindingsOf({status,result:resultText});
 return ids?.length?ids.join(', '):counts;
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
 const questionArgs=words.flatMap((word,index)=>word==='--in-scope-question'||word==='--unreached-question'?[word,shellArg(words[index+1])]:[]).join(' ');
 const nextArgs=hostArg+(questionArgs?` ${questionArgs}`:'');
 const line=list=>`node ${shellArg(cli)} review-run ${list.map(a=>shellArg(a)).join(' ')}`;
 const chain=`node ${shellArg(cli)} review-run ${shellArg(worktree)}${nextArgs}`,given=line(words);
 // #2518: a new first review is no re-check: this call without the options that continue a chain (their values too),
 // which the check refuses beside --restart. Every --restart review-run prints is made here (headInBaseRestart too).
 // (A value never starts with --: reviewRunArgs refuses it, so a word after one of them is its value.)
 const fresh=words.filter((a,i,list)=>!CHAIN_ONLY_OPTIONS.includes(a)&&!CHAIN_ONLY_OPTIONS.includes(list[i-1]));
  // #2179: the commands of a stop for the request: this call without its --issue (the request stays, the test and
  // --restart kept), and this call with the one argument that gives a request (placeholders: the parent fills them in).
  // (CodeRabbit 2nd on #2313) A call that has --request-file gets the placeholder in its place for `file`, not a second flag.
  const rest=words.filter((a,i,list)=>a!=='--issue'&&list[i-1]!=='--issue'),hasFile=rest.includes('--request-file'),FILE="'<原文の絶対path>'";
  const [bare,fileLine]=[false,true].map(file=>`node ${shellArg(cli)} review-run ${rest.map((a,i,list)=>file&&list[i-1]==='--request-file'?FILE:shellArg(a)).join(' ')}`);
  // #2179 (astra A-M7): a flag the call already has is not added again (the parser refuses a duplicate).
  const plus=(line,flag,value)=>words.includes(flag)?line:`${line} ${flag}${value===undefined?'':` ${value}`}`;
  // #2179 (x2179i): fix, dispute and commit follow an edit: the chain of the test, the Host's own commit and this review.
  const own=words.slice(1).map(a=>shellArg(a)).join(' '),args1=own?` ${own}`:'';
  // #2778: quick is fix without the re-check after the commit (the small-code tier: merge-check takes the fix).
 const all={next:chain,fix:commitChain(cli,worktree,{args:nextArgs}),quick:commitChain(cli,worktree,{args:nextArgs,after:null}),dispute:commitChain(cli,worktree,{args:nextArgs,after:`${nextArgs} --uncertain '<id>: 成立しない。根拠: <test名と結果>'`}),retry:given,
   restart:plus(line(fresh),'--restart'),commit:commitChain(cli,worktree,{args:args1}),host:plus(given,'--host','claude'),unbased:`node ${shellArg(cli)} review-run ${words.filter((a,i,list)=>a!=='--base'&&list[i-1]!=='--base').map(a=>shellArg(a)).join(' ')}`,
   bare,issue:`${bare} --issue <N>`,file:hasFile?fileLine:`${bare} --request-file ${FILE}`};
 const byKind=kind=>{if(!(kind in all))throw Error(`unknown review-run command kind ${kind}`);return all[kind];};
 // #2518: the kinds, so a test runs each printed command through reviewRunArgs.
 byKind.kinds=Object.freeze(Object.keys(all));
 return byKind;
}
/** (CodeRabbit on da9bdff20) Whether merge-check can tell the Medium findings of the chain's last review (none, or each one
 * read from its records by chainFindingList, as merge-check reads them: nothing unread or malformed, none given to a
 * Reviewer as settled). A Medium it cannot tell is not taken without a re-check, so review-run does not say it is. */
export function mediumIdentified(evidence,entries){
 if(!evidence?.ok)return false;
 if(!(evidence.counts?.medium>0))return true;
 const list=chainFindingList(evidence.last.items,entries??[]);
 return !list.unread.length&&!list.malformed.length&&!list.findings.some(f=>f.given);
}
/**
 * #2778 (review 004 M1): whether `head` is a fix merge-check takes after the chain's one first review without a re-check
 * (the small-code tier), as read here without GitHub: the chain (`entries`, its records) is one first review without
 * High or question, its Medium identified (mediumIdentified); `head` descends from the reviewed HEAD on its first-parent
 * line by commits and clean merges of the base (reproduced by Git here, as merge-check does in the local clone); the tier
 * at `head` (risk-check) is small-code; with a deploy on merge, the review has no Medium and the commits other than the
 * merges change test files only. Then the Stop
 * hook does not ask for a re-check (merge-check computes the tier again at the PR HEAD). A review-run the Agent calls on
 * such a HEAD still re-checks it: the Agent may raise the tier, never lower it. {reviewed, files, deploy} or null;
 * `risk`: risk-check of the worktree (tests).
 */
export function smallCodeTaken(worktree,{entries,head,base,risk=()=>defaultRiskCheck(worktree,base)}){
 try{
  if(!entries?.length||!/^[0-9a-f]{40,64}$/.test(head??''))return null;
  const chain=verifyEvidenceChain(entries,{allowOpenLast:true,relatedBranches:relatedReviewBranches});
  if(!chain.ok||chain.groups.length!==1||chain.groups[0].kind!=='initial'||chain.counts.high!==0||!Number.isInteger(chain.counts.medium)||chain.questions?.length)return null;
  if(chain.last.items.some(({status})=>(status.review.round??0)!==0||status.review.verdict?.question>0||carriedQuestionDebt(status.review).length))return null;
  if(!mediumIdentified(chain,entries))return null;
  const reviewed=chain.reviewed;
  if(!reviewed||reviewed===head||!isAncestor(worktree,reviewed,head))return null;
  // (review 005 M1) The first-parent line from `head` to the reviewed HEAD: each merge on it is a clean merge of the base
  // (its second parent on `base`; Git reproduces it as its own automatic merge, reproducedMerge, the check merge-check
  // makes in the local clone); each other commit has one parent. Unreadable, conflicting or edited: not taken.
  const commits=[];let merges=0;
  for(let sha=head,depth=0;sha!==reviewed;depth++){
   if(depth>=MAX_BASE_MERGES*2)return null;
   const parents=(git(worktree,['rev-list','--parents','-n','1',sha,'--'])??'').split(' ').slice(1);
   if(parents.length===2){
    if(!isAncestor(worktree,parents[1],base)||reproducedMerge(worktree,{merge:sha,pr:parents[0],base:parents[1]}).clean!==true)return null;
    merges++;
   }else if(parents.length===1)commits.push([parents[0],sha]);
   else return null;
   sha=parents[0];
  }
  // (CodeRabbit on deb917559) Merges only: merge-check reads them as checkReviewed does (at most MAX_BASE_MERGES merges),
  // and a Medium left open with no fix commit after the review is not taken there.
  if(!commits.length&&(merges>MAX_BASE_MERGES||chain.counts.medium!==0))return null;
  // (CodeRabbit on 9a282cccf) With a Medium left, a commit with one parent must change its parent's tree: an empty
  // commit is no fix, as merge-check reads it (quickReviewed).
  if(chain.counts.medium!==0&&!commits.some(([parent,sha])=>{const a=git(worktree,['rev-parse',`${parent}^{tree}`]),b=git(worktree,['rev-parse',`${sha}^{tree}`]);return Boolean(a&&b&&a!==b);}))return null;
  const r=risk();
  if(r?.tier!=='small-code'||r.head!==head)return null;
  const deploy=Boolean(r.deployOnMerge);
  if(deploy){
   if(chain.counts.medium!==0)return null;
   // The commits other than the clean merges change test files only (as merge-check reads each of them).
   for(const [parent,sha] of commits){
    const changed=git(worktree,['diff','--no-renames','--name-only',parent,sha]);
    if(changed===null||!changed||changed.split('\n').some(p=>!isTestFile(p)))return null;
   }
  }
  return {reviewed,files:entries.map(entry=>entry.file).filter(Boolean),deploy};
 }catch{return null;}
}
/** The small-code tier of a first review with no High and no question (risk-check's tier, {deploy}), else null. */
function smallCodeQuick(status,questions,settled,smallCode){
 const v=status.review.verdict;
 return !(status.review.round??0)&&status.review.kind==='initial'&&v.high===0&&!settled&&!questions.length&&!(v.question>0)&&!carriedQuestionDebt(status.review).length?smallCode?.()??null:null;
}
/** The line after a call that did not complete a review: this call again, so a --restart is not lost (review L1). */
const retryLine=cmd=>`ASC review-run: 上の原因を直した後に、同じ引数（--restartを含む）でこの命令を実行する: ${cmd('retry')}`;
/** The next step after a completed review (the rule of review.md「重要度別の是正と再レビュー」, as remediationNote). */
export function nextStep(status,questions=[],design=null,settled=0,smallCode=null){
 // #2510 (CodeRabbit on 01513982e): the findings the decision owner settled through a decided question are not fixed.
 const v=status.review.verdict,hm=Math.max(0,v.high+v.medium-settled),round=status.review.round??0;
 // #2422: a Low is fixed with one re-check only after a first review. After a re-check, a check of base merge
 // resolutions or a re-check of later commits (round 0 too), the Low are recorded, as in host-session's line
 // (remediationNote); the table of the launch (reviewTransitions) tells them apart by the kind, not the round.
 const closed=Boolean(reviewTransitions({kind:status.review.kind,round,open:0}).recheck.refused);
 if(hm>0&&design?.kind==='escalate')return designEscalationLine(design);
 // The small-code tier (risk-check's tier; merge-check computes it again at the PR HEAD): after one first review with no
 // High and no question, a Medium is fixed without a re-check, unless the merge starts a deploy (then a Medium is re-checked).
 const quick=smallCodeQuick(status,questions,settled,smallCode);
 if(hm>0&&quick&&!quick.deploy)return `次: 段はsmall-code。High は無い。Mediumと同じ種類の箇所も確認して直し、同じ是正で小さく安全に直せるLowもまとめて直し、それ以外のLowはPRに記録する（認可の過剰な許可の指摘は重要度の表記によらず直す）${CLASS_FIX}。編集の後は最後の行の命令（test・git add・git commitだけ）を実行し、再確認（commitの後のreview-run）はしない。merge-checkには、下の行の --review-status（分割レビューでは各partのstatus.json）をそのまま渡す（merge-checkがPRのHEADで段を計算し直し、small-codeでなくなっていれば再確認を求める）。`;
 if(hm>0&&round>=MAX_RECHECKS)return `次: ${MAX_RECHECKS}回目の再確認でもHigh・Mediumが残った。残った指摘を判断者へ報告する（この命令はもう再確認を起動しない）。${SELF_RESTART_WAY}。`;
 if(hm>0){
  const what=round?'残ったHigh・Mediumを記録で残さず、挙げた箇所と同じ種類の箇所も確認して直し':'High・Mediumと同じ種類の箇所も確認して直し';
  return `次: ${what}、同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し（認可の過剰な許可の指摘は重要度の表記によらず直す）${CLASS_FIX}（到達の根拠がない同種の箇所は認可・security・データ消失・信頼境界を除き1回だけ確かめ、届かなければ理由を記録する）、編集と同じBashの末尾で（Edit等で編集したなら次の1回のBashで）最後の行の命令を実行する（test→git commit→再確認の順に走り、testが落ちればcommitしない。testを先に別に走らせない）（${round?`最後の`:'1回だけの'}再確認になる。result.txtの「ASCの是正」のhost-sessionの命令は使わない。命令は最後の行）。`;
 }
 if(questions.length||v.question>0||carriedQuestionDebt(status.review).length){
  const confirmed=questions.length&&questions.every(q=>q.askedBy.at(-1)?.clean);
  const low=v.low>0?`${closed?'認可の過剰な許可の指摘は判断者へ報告する。':'認可の過剰な許可の指摘は重要度の表記によらず直す。'}${confirmed||round>=MAX_RECHECKS?'それ以外のLowはPRに記録する。':'質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し、それ以外のLowはPRに記録する。通常のLowだけなら再確認は不要。'}${!closed?`直した場合は、編集と同じBashの末尾で ${COMMIT_CHAIN_SHAPE} を実行する（再確認は必須）。`:''}`:'';
  if(confirmed)return `次: 全質問に対象内の再確認記録がある。発行元の status SHA-256 とともに PR本文に処置を記録し、merge-checkで確認する。${low}`;
  return `次: 証跡鎖の質問を確認し、発行元の status SHA-256 とともに PR本文（PRが無ければ報告）に処置を記録する。届かない仕様の質問は仮の決定で進め、決定を求めて止まらない（判断者の記録はmerge-checkの前に要る）。${low}${round>=MAX_RECHECKS?'再確認の上限に達したため、対象内の質問が残れば判断者へ報告する。':'対象内になった質問は Medium として是正し、変更した場合は test・commit を行い、既に是正済みなら同じHEADのまま、再確認の呼出しに --in-scope-question <id> を付ける。'}`;
 }
 if(v.low>0&&closed)return '次: 残ったLowはこのPRで直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む（この後にcommitを足した場合は、同じ命令で足したcommitの差分だけを再確認する。再確認なしではmerge-checkが止める）。認可の過剰な許可の指摘だけは記録で残さず判断者へ報告する。';
 if(v.low>0&&quick)return `次: Lowは直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む。ただし認可の過剰な許可の指摘は重要度の表記によらず直す。段はsmall-code${quick.deploy?'で、mergeで公開・反映される構成なので、試験のfile以外を直した場合は、編集と同じBashの末尾で '+COMMIT_CHAIN_SHAPE+' を実行する（再確認は必須。省くとmerge-checkが止める）。試験のfileだけを直した場合は再確認は要らない':'なので、直した場合も再確認は要らない（review-run --pre-commitの後にcommitする。merge-checkがPRのHEADで段を計算し直す）'}。`;
 if(v.low>0)return `次: Lowは直さず報告（PR）に残す。これ以上の検証・再実行は不要。報告へ進む。ただし認可の過剰な許可の指摘は重要度の表記によらず直す。直した場合は、編集と同じBashの末尾で ${COMMIT_CHAIN_SHAPE} を実行する（再確認は必須。省くとmerge-checkが止める）。`;
 return '次: 指摘なし。これ以上の検証・再実行は不要。報告へ進む。';
}

/** Show the questions even when submission must stop. */
function questionReportLines(status,questions){
 const out=[],v=status.review.verdict;
 if(questions.some(q=>!q.askedBy.at(-1)?.clean)||(!questions.length&&(v.question>0||carriedQuestionDebt(status.review).length)))out.push(`未処置の質問${questionDispositionGuidance}`);
 for(const q of questions)out.push(`質問 ${q.id}: ${q.askedBy.at(-1)?.clean?'対象内の再確認済み':'処置が必要（届かない仕様の質問は仮の決定で進める）'}。発行元 ${q.file}。PR本文に処置と asc-question-source ${q.id} ${q.source} を記録する。`);
 if(!questions.length)for(const record of carriedQuestionDebt(status.review)){
  const texts=carriedQuestionTexts(record),shown=text=>text?`「${text.length>200?text.slice(0,200)+'…':text}」`:'（本文なし。result.txtまたはrequest.mdで確かめる）';
  out.push(`引き継いだ質問: ${texts.map((text,i)=>`${carriedQuestionId(record.source,i+1)} ${shown(text)}`).join('、')}。中身から処置を決め、PR本文に処置とasc-question-sourceを記録する。`);
 }
 return out;
}
/**
 * #2510: the open High and Medium findings of the chain's last review (evidence: a verified chain) and those of them the
 * decision owner settled by binding them to a decided question (asc-question-finding) or by deciding them directly
 * (asc-finding-decision), read with the validator merge-check
 * and host-session use (question-decisions.mjs). {open: full ids, settled: Map, revoked: full ids} or null: nothing open
 * and nothing given as settled, the findings cannot be told exactly, or no GitHub origin (then nothing is settled and the
 * findings are fixed as before). (CodeRabbit on 2793ae7ac) `entries`, the records of the chain: the findings an earlier
 * request of it gave its Reviewer as settled (review.decidedFindings) are read again also when the last review reports
 * none open; `revoked` names those whose decision is no longer in force, only when the PR was read (merge-check stops the
 * chain on them). deps.gh: tests.
 */
export function chainFindingDecisions(worktree,evidence,{gh,entries=[]}={}){
 if(!evidence?.ok)return null;
 // The one list host-session and merge-check bind the decisions to as well (chainFindingList).
 const open=evidence.counts.high+evidence.counts.medium,list=chainFindingList(open?evidence.last.items:[],entries);
 if(list.unread.length)return null;
 const findings=list.findings.filter(f=>!f.given),given=list.findings.filter(f=>f.given);
 if(!findings.length&&!given.length)return null;
 let repo,branch;
 try{const found=originRepository(args=>git(worktree,args));if(found.host!=='github.com'||!found.repo)return null;repo=found.repo;branch=currentBranch(worktree);}catch{return null;}
 if(!validBranchName(branch))return null;
 const questions=identifiedQuestions(evidence).map(q=>({id:q.id,source:q.source,raisedAt:q.raisedAt}));
 const read=settledQuestionDecisions(gh??readOnlyGh(githubComRunner()),repo,branch,questions,[...findings,...given]),settled=read.findings;
 return {open:findings.map(f=>f.id),settled:new Map([...settled].filter(([id])=>findings.some(f=>f.id===id))),revoked:read.pr?given.map(f=>f.id).filter(id=>!settled.has(id)):[]};
}
/**
 * (CodeRabbit on 9feb4b5e6) The questions of the chain as merge-check reads them once the open findings are settled by
 * decisions (merge-check verifies the chain again with them): a review that answered a question resolved and whose open
 * findings are all settled confirms it. Otherwise, or when the chain cannot be read again, the questions as verified.
 */
export function decidedQuestions(entries,evidence,findingDecisions){
 const questions=evidence?.questions??[];
 if(!evidence?.ok||!entries?.length||!findingDecisions?.settled?.size)return questions;
 try{const again=verifyEvidenceChain(entries,{allowOpenLast:true,relatedBranches:relatedReviewBranches,settledFindings:new Set(findingDecisions.settled.keys())});return again.ok?again.questions:questions;}catch{return questions;}
}
/** The records of the chain of `run`, for chainFindingDecisions (none when they cannot be read: nothing is given). */
const chainEntries=run=>{try{return loadReviewStatus(chainStatusFiles(run));}catch{return [];}};
/** The lines the parent reads after a completed review (or the summary of the last one, when HEAD has not moved). */
/**
 * #2471: the lines of a re-check that names no disposition for questions of its chain (`pending`): the same command
 * (`kind`) with each choice filled in with the ids. ASC does not choose: 対象内 is the parent's finding of a reach.
 */
export function questionChoiceLines(pending,cmdWith,kind){
 const flags=flag=>pending.flatMap(id=>[flag,id]);
 return [`ASC review-run: 再確認の命令に、質問 ${pending.join('、')} の処置が無い。Reviewerを起動していない（${kind==='commit'?'testもcommitもしていない':'再確認の回数は使っていない'}）。質問ごとに到達を1回確かめ、その結果で次のどちらかを実行する（ASCは選ばない。処置なしの再確認は回数を使っても質問を確かめず、merge-checkが対象内の質問を止める）。`,
  `ASC review-run: 届いた（対象内。Mediumとして是正し、PR本文に「asc-question <id> 対象内」）: ${cmdWith(flags('--in-scope-question'))(kind)}`,
  `ASC review-run: 届かない（未確認。PR本文に「asc-question <id> 未確認 探した場所: <場所>」）: ${cmdWith(flags('--unreached-question'))(kind)}`];
}
/** #2471: the questions of the chain the next re-check must name (not carried, not confirmed, not named by this call). */
const choiceQuestions=(questions,declared)=>questions.filter(q=>!q.carried&&!q.askedBy.at(-1)?.clean&&!declared.includes(q.id)).map(q=>q.id);
export function completedLines(status,{cmd,run,again=false,notes=[],questions=[],cli=ascCli(),verified=null,cmdWith=null,declared=[],findingDecisions=null,restartGuide=null,smallCode=null}){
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
 // #2510: findings the decision owner settled through a decided question are not fixed; merge-check verifies them again.
 const settled=findingDecisions?.settled??new Map(),allSettled=Boolean(findingDecisions?.open.length)&&findingDecisions.open.every(id=>settled.has(id));
 const revoked=findingDecisions?.revoked??[];
 // (CodeRabbit on 2793ae7ac) A finding given to a later Reviewer as settled whose decision is no longer in force is open
 // again: the next step is its fix and a new first review of the whole PR, not the report.
 out.push(revoked.length?'次: 決定済みとして後のReviewerに渡した指摘の決定が、今は有効でない。その指摘を直し、PR全体の新しい初回レビューで確かめる（最後の行）。':nextStep(status,questions,design,findingDecisions?settled.size:0,smallCode));
 const round=status.review.round??0,choice=cmdWith&&round<MAX_RECHECKS&&design?.kind!=='escalate'?choiceQuestions(questions,declared):[];
 const withFlag=flag=>cmdWith(choice.flatMap(id=>[flag,id]));
 // #2471: a question-only result: the re-check of a reached question is the command with its id; an unreached one needs none.
 // Each line ends with its one command, as every printed command of review-run does.
 const asked=choice.join('、');
 if(choice.length&&v.high+v.medium===0){
  const closed=Boolean(reviewTransitions({kind:status.review.kind,round,open:0}).recheck.refused);
  out.push(`ASC review-run: 質問 ${asked} の到達を1回確かめ、処置で再確認の命令を選ぶ（ASCは選ばない）。届かない（未確認）なら${closed||!v.low?'再確認は要らない（PR本文に記録する）':'、Lowを直さなければ再確認は要らない（PR本文に記録する）'}。`,
   `ASC review-run: 届いた（対象内）質問を是正してcommitするなら: ${withFlag('--in-scope-question')('fix')}`,
   `ASC review-run: 届いた（対象内）質問が既に是正済みなら、同じHEADのまま: ${withFlag('--in-scope-question')('next')}`);
  if(!closed&&v.low)out.push(`ASC review-run: 届かない（未確認）質問を残してLowを直してcommitするなら: ${withFlag('--unreached-question')('fix')}`);
 }
 out.push(`ASC review-run: result.txtは指摘の根拠・確かめた点を詳しく読む時だけ読む。merge-checkには --review-status ${(verified?.files??chainStatusFiles(run)).map(f=>shellArg(f)).join(' ')}`);
 out.push(hostSessionSummary(status));
 // #2179 (CodeRabbit on #2313): the notes of this review (an unconfirmed verification) come before the lines below, so the
 // last line stays what is open and the one command to run next.
 out.push(...notes);
 // #2179 (observed: trials ended with a Medium open and the parent reporting done): with High or Medium open, the last line says so and
 // names the one command to run next.
 if(settled.size)out.push(`ASC review-run: 判断者の決定がある指摘（是正しない。merge-checkがGitHubで照合し直す）: ${[...settled.values()].map(f=>f.question?`${f.id} → ${f.question} ${f.decision}`:`${f.id} ${f.decision} #${f.issue}`).join('、')}${[...settled.values()].some(f=>f.decision==='保留')?'。保留は判断が開いたままなので、毎回の報告の先頭に書く':''}`);
 const unbound=(findingDecisions?.open??[]).filter(id=>!settled.has(id));
 // #2575: the unresolved answer of a reached question is settled by the decision on that question itself, not by a binding.
 const answers=unbound.filter(id=>findingQuestion(id)),toBind=unbound.filter(id=>!findingQuestion(id));
 if(toBind.length&&questions.length)out.push(`ASC review-run: 判断者が決めた質問と同じ中身の指摘を、判断者の発言でその質問に結び付けるときの指摘のid（review.md「質問の処置」の4）: ${toBind.join('、')}`);
 if(answers.length)out.push(`ASC review-run: 未解決のMediumのうち、届いた質問への未解決の回答（その質問の判断者の決定（asc-question-decision <id> 対象外・保留）がこの再確認の後にあれば、merge-checkが決着とみなす。review.md「質問の処置」）: ${answers.map(id=>`${id} → ${findingQuestion(id)}`).join('、')}`);
 if(v.high+v.medium>0&&allSettled)out.push('ASC review-run: 未解決のHigh・Mediumは、すべて判断者の決定に結び付いている。是正も再確認もしない。次の1つ: 上の--review-statusでmerge-checkを実行する');
 else if(v.high+v.medium>0){
  // (CodeRabbit on 01513982e) With some findings settled, only those bound to no decision are open (their full ids).
  const ids=settled.size?unbound.join(', '):openIds(status,text),capped=(status.review.round??0)>=MAX_RECHECKS;
  if(!capped&&design?.kind!=='escalate')out.push(disputeLine(cmd('dispute')));
  // #2471: with a question of the chain still without a disposition, the one command is given for each choice, with its ids.
  // The small-code tier without a deploy on merge: the fix is committed without its re-check (merge-check takes it).
  // (CodeRabbit on da9bdff20) The command is built without the re-check (quick), never cut out of the chain's text.
  const quick=design?.kind!=='escalate'?smallCodeQuick(status,questions,settled.size,smallCode):null;
  const fix=choice.length&&!capped&&design?.kind!=='escalate'?`質問 ${asked} の到達を1回確かめ、上の2行の命令のどちらかを実行する（ASCは選ばない）`:quick&&!quick.deploy?`是正してcommitし、再確認せずに上の --review-status でmerge-checkへ進む（段はsmall-code）: ${cmd('quick')}`:cmd('fix');
  if(choice.length&&!capped&&design?.kind!=='escalate')out.push(`ASC review-run: 質問 ${asked} が届いた（対象内。Mediumとして是正に含める）なら: ${withFlag('--in-scope-question')('fix')}`,`ASC review-run: 質問 ${asked} が届かない（未確認）なら: ${withFlag('--unreached-question')('fix')}`);
  if(design?.kind==='escalate'&&restartGuide)out.push(escalationRestart(restartGuide()));
  out.push(`ASC review-run: 未解決: ${ids}。完了ではない。次の1つ: ${design?.kind==='escalate'?'設計の見直しの選択肢を判断者へ報告する':capped?'残った指摘を判断者へ報告する（再確認はもう起動しない）':fix}`);
 }
 // The earlier records stay open while the chain holds such a finding (host-session), so --restart is refused: the new
 // first review is the host-session command into this record (restartGuide, the same as review-run's stops name).
 if(revoked.length)out.push(`ASC review-run: 決定済みとして後のReviewerに渡した指摘 ${revoked.join('、')} の決定が、今のGitHubでは有効でない（取り消された、または結び付けが無くなった）。merge-checkはこの鎖を止める。完了ではない。次の1つ: その指摘を直してcommitし、PR全体の新しい初回レビューで確かめる（元の指摘を出したレビューを引き継ぐ。review.md「質問の処置」の4）。${restartGuide?restartGuide():'命令はhost-session --diff-base <base>（--previous-reviewなし）'}`);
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
const SEEN_FILE='request-seen.json';
// #2661: a run directory whose call printed the authorization rules in full (the chain's later calls print one line).
// AUTHZ_READ_MARK is the mark of the former stop (--authorization-read after the rules were shown): a chain that has it
// was shown them too.
const AUTHZ_SHOWN_MARK='authorization-shown',AUTHZ_READ_MARK='authorization-read';

export async function runReviewRun(args,deps={}){
 const o=reviewRunArgs(args);
 const riskCheck=deps.riskCheck??defaultRiskCheck,runHostSession=deps.runHostSession??defaultRunHostSession,issueOf=deps.ghIssue??ghIssue,repositoryOf=deps.worktreeRepository??worktreeRepository,cli=deps.cli??ascCli(),env=deps.env??process.env;
 const worktree=path.resolve(o.worktree),stdout=[],stderr=[];
 const done=exitCode=>({stdout:stdout.filter(Boolean).join('\n'),stderr:stderr.filter(Boolean).join(''),exitCode});
 const stateDir=reviewStateDir(worktree);
 if(!stateDir)throw Error(`review-run needs a Git worktree: ${worktree} is not one (for a target without Git use host-session)`);
 const cmd=reviewRunCommands({cli,worktree,args});
 // #2471: this call's commands with more question dispositions (the choice the parent makes for a question of the chain).
 const cmdWith=extra=>reviewRunCommands({cli,worktree,args:[...args,...extra]});
 // #2179 (astra A-H5, C-H2): this command starts Claude Code as the Reviewer. It does so where Claude Code is the Host in
 // use (CLAUDECODE=1 in the environment of its Bash tool) or the user chose it (--host claude); another Host is not made
 // to start it, and gets the route of its own (risk-check names the host-session launch of the current Host).
 const host=o.host??deps.host??(env.CLAUDECODE==='1'?'claude':null);
 // #2179 (astra A-H3): the base is the one worktree-create recorded (the default, so the printed command needs none).
 const origin0=readOrigin(stateDir),recordedBase=typeof origin0?.base==='string'&&origin0.base&&!origin0.base.startsWith('-')?origin0.base:null;
 // The recorded branch merged into the default base: the PR's merge base is the default base's (reviewBase), as merge-check takes it.
 const originBase=recordedBase&&reviewBase(recordedBase,REVIEW_RUN_DEFAULT_BASE,gitArgs=>git(worktree,gitArgs)),originMerged=Boolean(recordedBase)&&originBase!==recordedBase;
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
 // (CodeRabbit on 9feb4b5e6) After a completed run, from that run (`owed`): its request holds what it took in.
 // #2611 (1): the PR body and the decision owner's design decisions. #2753 (3): every decision made after the first review
 // of the chain the request continues was started (its record), whatever review of the chain came last. Nothing without a
 // github.com origin (null); a read that fails is a note in the section, never a stop.
 // #2775 (option 1): a chain begun by a new first review that carried open findings starts where the first chain along
 // its carried line started (decisionsChainStart); a chain that carried nothing, at its own first review.
 // The chain's own first review is found in the runs in force, as before; the carried line in the whole record (history:
 // the chain carried may be settled), by status hashes (carriedChain).
 const chainStartOf=run=>{
  const at=runs.indexOf(run),own=at<0?null:runs.slice(0,at+1).findLast(r=>r.status?.review?.kind==='initial'),i=own?history.indexOf(own):-1;
  const first=i<0?own:history[decisionsChainStart(history,i)];const t=reviewTimestamp(first?.status?.startedAt);return Number.isFinite(t)?new Date(t).toISOString():null;
 };
 const readReference=since=>{
  try{
   const found=originRepository(args=>git(worktree,args)),branch=currentBranch(worktree);
   if(found.host==='github.com'&&found.repo&&validBranchName(branch))return designDecisionReference(deps.gh??readOnlyGh(githubComRunner()),found.repo,branch,{since});
  }catch{/* no origin to read: as without a github.com origin */}
  return null;
 };
 // #2753 (1): a request made from an earlier one (a re-check, a new first review) reads the Issue body, the PR body and
 // the decisions again when it is made (never a result of an earlier call or round): {text, reference}. `first` is the
 // request of the chain's first review (whose Issue heading says whether the Issue is read again).
 const refreshed=(text,since,first=text,earlier=text)=>{
  const readAt=new Date().toISOString(),previous=previousReference(earlier);
  const issue=refreshedIssue(withoutReference(text),{first,read:number=>issueOf(worktree,number),readAt});
  return {text:issue.text,reference:referenceSection(readReference(since),readAt,{previous,issueLine:issue.line})};
 };
 const restartTexts=new Map();
 const restartPrompt=(owed=owedRun(runs),verified=null)=>{
  const file=owed?.status?.promptFile;if(typeof file!=='string'||!fs.existsSync(file))return null;
  try{
   const name=runName(history),out=path.join(stateDir,`restart-${name}.md`),at=readJson(path.join(owed.dir,SEEN_FILE))?.at;
   fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
   // Made once per call (the commands printed in one call name the same file).
   const key=`${file}\0${verified?.head??''}\0${owed?.dir}`;
   if(!restartTexts.has(key)){
    const raw=fs.readFileSync(file,'utf8'),parts=readRequestParts(file),since=chainStartOf(owed);
    // #2753 (review 002 M3): from the parts review-run kept, never by cutting the request at its headings.
    if(parts){
     const readAt=new Date().toISOString(),fresh=refreshedIssueSection(parts,{read:number=>issueOf(worktree,number),readAt});
     const kept=`${fresh.original}${parts.prompts.length?`\n${parts.prompts.join('\n')}\n`:''}`;
     const body=verified?`${kept}\n${RESTART_VERIFIED_HEADING}\nHEAD ${verified.head}（host-sessionは--expect-headでこのHEADだけをレビューする）\n${verified.lines.map(line=>`- ${line}`).join('\n')}\n`:kept;
     const text=body+referenceSection(readReference(since),readAt,{previous:previousReference(raw),issueLine:fresh.line});
     restartTexts.set(key,{text,parts:{original:fresh.original,issue:fresh.issue,prompts:parts.prompts}});
    }else{const made=refreshed(restartRequestText(raw,verified),since,raw,raw);restartTexts.set(key,{text:made.text+made.reference,parts:null});}
   }
   const {text,parts}=restartTexts.get(key);
   fs.writeFileSync(out,text,{mode:0o600});
   if(parts)fs.writeFileSync(requestPartsFile(out),requestPartsRecord(parts,text),{mode:0o600});
   // #2611: what review-run wrote (merge-check shows whether the new first review was asked with it unchanged).
   fs.writeFileSync(path.join(stateDir,`restart-${name}.json`),JSON.stringify({schema:RESTART_REQUEST_SCHEMA,at:Number.isFinite(at)?at:null,source:file,requestSha256:sha256Of(Buffer.from(text,'utf8')),writtenAt:new Date().toISOString()})+'\n',{mode:0o600});
   return out;
  }catch{return null;}
 };
 // `verified` ({head, lines}): the chain's verification this call ran at a HEAD after the review the limit stopped at
 // (the remediation committed after the last re-check), carried into the request of the new first review.
 const restart=(owed=owedRun(runs),verified=null)=>approvedRestart({cli,worktree,stateDir,history,prompt:restartPrompt(owed,verified),expectHead:verified?.head??null,base:(originMerged&&owed?.status.review.base===recordedBase?originBase:owed?.status.review.base)??originBase??o.base??REVIEW_RUN_DEFAULT_BASE,
  stem:strippedName(owed?.status.name)||o.name||(o.issue?`#${o.issue}`:path.basename(worktree).replace(/^\d{8}_\d{6}-/,''))||'review'});
 const allowedRestart=()=>`判断者が許可した場合だけ、変更の全体を新しい初回からレビューして指摘を引き継ぐ。${restart()}`;
 // #2502: the new first review of a chain with nothing open that a re-check stop sends to a full review: this call with
 // --restart and, where the call gave no request file, the chain's request (restart-<NNN>.md; it holds what --issue gave).
 const headInBaseRestart=()=>{
  const file=args.includes('--request-file')?null:restartPrompt();
  const words=file?args.filter((a,i,list)=>a!=='--issue'&&list[i-1]!=='--issue'):args;
  return reviewRunCommands({cli,worktree,args:[...words,...(file?['--request-file',file]:[])]})('restart');
 };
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
 // #2611 (4): after the re-check limit, --restart starts the new first review itself when the facts hold (limitSelfRestart).
 let selfStart=null;
 if(owed){
  const v=owed.status.review.verdict;
  if(v.high+v.medium>0){
   if(runDesignEscalation(owed)?.kind==='escalate'){stdout.push(DESIGN_ESCALATION_REPORT,escalationRestart(restart(owed)));return done(2);}
   const self=limitSelfRestart({worktree,runs,history,owed,chain,untrusted,baseRef:o.base??originBase??REVIEW_RUN_DEFAULT_BASE,head:retryHead,branch:retryBranch,o,decide:deps.toolDecision});
   if(self?.retry)selfStart=self;
  if(!selfStart){
   if(self?.refused)stdout.push(`ASC review-run: 再確認の上限の後の新しい初回を自分で起動しない（${self.refused}）。`);
   stdout.push(chain.broken
    ?`ASC review-run: --restartを受け付けない。使える最後のレビュー（${owed.outputDir}）にHigh ${v.high}件・Medium ${v.medium}件が未解決で、その後の記録（${chain.broken.outputDir}）は使えない（${oneLine(chain.broken.problem,200)}）。新しい初回からやり直すと再確認の義務が消える。Reviewerを起動していない。使えない記録を元に戻して、--restartなしで再確認する（戻せなければ、未解決の指摘と使えない記録を判断者へ報告する）: ${cmd('next')}`
    :`ASC review-run: --restartを受け付けない。前回のレビュー（${owed.outputDir}）にHigh ${v.high}件・Medium ${v.medium}件が未解決で、新しい初回からやり直すと再確認の義務が消える。Reviewerを起動していない。${atLimit(owed)?limitReport(restart()):`指摘を直し、--restartなしで再確認する: ${cmd('fix')}`}`,
    `ASC review-run: 再確認の上限に達した等で直せない場合は、残った指摘を判断者へ報告する。この命令が未解決の指摘を引き継いで新しい初回を自分で起動するのは、再確認の上限の後に、是正のcommit・そのHEADでの鎖のtestの成功・設計の見直しでないこと・記録が壊れていないこと・前の同じ起動からの進展をすべて確かめた場合だけである。それ以外は、判断者の承認の有無によらず行わない（承認をこの命令から確かめられないため）。`);
   return done(2);
  }
  }
 }
 let initialRetry=null;
 // #2611 (4): the new first review started after the limit carries every open finding of the branch only when they are
 // all the chain's (a review of the branch recorded elsewhere stays the decision owner's, as for #2493's retry).
 const selfRetry=(open,head,mergeBase)=>{
  const own=new Set(selfStart.members.flatMap(run=>run.statusHashes??[]));
  return open&&open.statusSha256.length&&open.statusSha256.every(hash=>own.has(hash))?{...selfStart.retry,head,base:mergeBase,hashes:[...new Set(open.statusSha256)]}:null;
 };
 // The open findings of the branch are not this chain's alone, there are none in the shared record (a review elsewhere
 // settled them, or the record cannot say), or HEAD moved since the conditions were checked: nothing is started.
 const selfRetryStop=(open,moved=false)=>`ASC review-run: 再確認の上限の後の新しい初回を自分で起動しない（${moved?'条件を確かめた後にHEADが変わった':!open?'共有のレビュー記録に、引き継ぐ未解決のHigh・Mediumが無い（別の場所のレビューが解決した等。何も引き継がない新しい初回は、この道では起動しない）':'共有のレビュー記録に、この鎖の外の未解決のHigh・Mediumがある'}）。Reviewerを起動していない。${allowedRestart()}`;
 if(o.restart){
  try{
   const base=git(worktree,['merge-base',o.base??originBase??REVIEW_RUN_DEFAULT_BASE,'HEAD']);
   const open=openChain(worktree,{stateDir,required:true,head:retryHead,base});
   initialRetry=selfStart?selfRetry(open,retryHead,base):!open&&!retryHashes.length?null:partialInitialRetry(runs,open,{head:retryHead,base,branch:retryBranch,questionHashes:retryHashes,history});
   if(selfStart&&!initialRetry){stdout.push(selfRetryStop(open));return done(2);}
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
 // A chain begun at the recorded base before that branch was merged: merge-check takes only a first review from the PR's merge base.
 // As merge-check judges it: the merge base of the default base and the first review's HEAD against where that review started.
 const firstRun=recheck?runs.slice(0,runs.indexOf(last)+1).findLast(run=>usable(run)&&run.status.review.kind==='initial'):null;
 const firstHead=firstRun?.status.targetHead,firstStart=firstRun?.status.diff?.mergeBase;
 if(recheck&&originMerged&&lastBase===recordedBase&&firstHead&&firstStart&&git(worktree,['merge-base',originBase,firstHead])!==firstStart)
  stdout.push(`ASC review-run: この鎖の初回は作った時のbase（${recordedBase}）から始まっている。そのbaseは${originBase}へmerge済みで、PRのbaseが${originBase}なら、merge-checkはこの鎖を受け付けない（PRのmerge baseから始まる初回だけを受け付ける）。High・Mediumを解決した後に${o.base!==undefined?`--baseを外して（または--base ${originBase}にして）`:''}--restartを付けて実行すると、${originBase}からの新しい初回になる。PRのbaseが${recordedBase}のままなら、この鎖を続ける。`);
 // #2611 (2): with --pre-commit the test still runs and is recorded (below), and the call still ends with exit 2, so the
 // commit and the Reviewer after it in the chain do not run; any other call stops here.
 const escalated=recheck&&(o.preCommit||retryHead!==last.status.targetHead)&&runDesignEscalation(last)?.kind==='escalate';
 if(escalated&&!o.preCommit){stdout.push(DESIGN_ESCALATION_REPORT,escalationRestart(restart(last)));return done(2);}
 if(o.inScopeQuestions?.length&&!recheck){stdout.push('ASC review-run: --in-scope-question を確認する前回のレビューが無い。');return done(2);}
 if(o.unreachedQuestions?.length&&!recheck){stdout.push('ASC review-run: --unreached-question を確かめる前回のレビューが無い。');return done(2);}
 // #2471: a re-check that spends a round names a disposition for each question of its chain; host-session stops one
 // without (requireQuestionDispositions). The --pre-commit call stops it here, before the test and the commit.
 if(recheck&&o.preCommit&&!escalated){
  const lv=last.status.review.verdict,round=last.status.review.round??0;
  const refused=reviewTransitions({kind:last.status.review.kind,round,open:lv?lv.high+lv.medium:0}).recheck.refused;
  let pending=[];
  // (independent review L1) A question id the chain does not have stops here too, before the test and the commit.
  try{pending=undeclaredQuestionsOf([last.outputDir],{inScopeIds:o.inScopeQuestions??[],unreachedIds:o.unreachedQuestions??[]});}
  catch(error){if(error?.code==='ASC_QUESTION_ID'){stdout.push(`ASC review-run: ${oneLine(error.message,600)}。Reviewerを起動していない（testもcommitもしていない）。idを直して同じ命令を実行する。`);return done(2);}/* host-session reads the chain itself and names its problem */}
  if(pending.length&&(!refused||refused==='closed'&&o.inScopeQuestions?.length&&round<MAX_RECHECKS)){stdout.push(...questionChoiceLines(pending,cmdWith,'commit'));return done(2);}
 }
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
 // A chain whose first verification showed no count line may have replaced its command on a re-check (recheckTestCommand):
 // the last command a re-check adopted is the chain's, for either.
 // A run of the chain verified with a count line (verification run) is evidence the chain's command runs the tests:
 // from then on its command is not replaced either (proven, recheckTestCommand).
 if(recheck&&bound){const records=[...(inherited?.runs??[]),...runs.slice(Math.max(0,chainStart))].filter(usable).map(run=>readJson(path.join(run.dir,VERIFIED_FILE)));
  const adopted=chainTestOf(null,records.map(v=>v?.test));if(adopted)bound={...bound,test:adopted};
  if(records.some(v=>v?.verification==='run'))bound={...bound,proven:true};}
 // #2179 (astra A-H2, A-M2, B-H3): a chain this command started (its request.md is there) has its binding: what it was
 // asked against and how it was verified. Unreadable, the re-check would lose both in silence: it stops instead.
 if(recheck&&!bound&&chainDir&&fs.existsSync(path.join(chainDir,'request.md'))){
  stdout.push(`ASC review-run: 前回のレビューの鎖の記録（${path.join(chainDir,BINDING_FILE)}：元要求と検証の方式）を読めない。記録なしで再確認すると、別の依頼との照合と検証が黙って省かれる。Reviewerを起動していない。記録を元に戻せなければ、High・Mediumを解決した後に新しい初回からレビューする（${RESTART_FLAG}）。`);
  return done(2);
 }
 // #2442 (CodeRabbit on e9b5a58e5): a chain without a binding is verified as its earlier re-checks were: by the test
 // command one adopted, or the --no-test one accepted (their run records), so the next calls the output prints need
 // neither again. It binds no request (adopted: the comparisons below are of a binding's own request).
 if(recheck&&!bound){const kept=[...(inherited?.runs??[]),...runs.slice(Math.max(0,chainStart))].filter(usable).map(run=>readJson(path.join(run.dir,VERIFIED_FILE))).filter(v=>typeof v?.test==='string'&&v.test||typeof v?.noTest==='string'&&v.noTest).at(-1);
  if(kept)bound={verification:kept.test?'run':'unrun',test:kept.test??null,adopted:true};}
 // #2609 (A): whether the guard of this ASC stops the chain's recorded command (it may have passed the guard of the ASC that
 // recorded it): judged once, here, for every place that picks the command of the re-check (recheckTestCommand)
 if(recheck&&bound&&typeof bound.test==='string'&&bound.test&&testCommandStop(bound.test,worktree,deps.toolDecision))bound={...bound,guardStopped:true};
 if(recheck&&bound&&!bound.adopted){
  const other=what=>{stdout.push(`ASC review-run: 前回のレビュー（${last.outputDir}）の鎖は別の元要求に束縛されている（${what}）。古い依頼のまま再確認しない。Reviewerを起動していない。同じ作業の再確認なら、その引数を外して実行する。別の作業なら、前の鎖のHigh・Mediumを解決した後に、${RESTART_FLAG}と新しい元要求で初回からレビューする。`);return done(2);};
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
  // The start of the whole work cannot be read: no --base can be shown not to narrow it (fail closed).
  if(!whole||mine!==whole&&!(mine&&isAncestor(worktree,mine,whole))){
   stdout.push(`ASC review-run: --base ${o.base} は、${originMerged?`この作業場所のbase（${originBase}。作った時のbase ${recordedBase} はそこへmerge済み）`:`この作業場所を作った時のbase（${originBase}）`}より後から始まる範囲で、作業の一部しか判定しない。Reviewerを起動していない。--baseを外して実行する（${originMerged?'この作業場所のbase':'作った時のbase'}を使う）: ${cmd('unbased')}`);
   return done(2);
  }
 }
 // The PR may still target the merged branch (it is not deleted): the range then starts at that branch's merge base.
 // Not for a recorded branch that is gone: a PR whose base branch was deleted no longer targets it.
 if(!recheck&&originMerged&&o.base===undefined&&git(worktree,['rev-parse','--verify','--quiet',`${recordedBase}^{commit}`]))stdout.push(`ASC review-run: 作った時のbase（${recordedBase}）は${originBase}へmerge済みなので、${originBase}から比べる。PRのbaseが${originBase}でなく${recordedBase}のままなら、--base ${recordedBase}を付けて実行する。`);
 // #2179 (x2179i): --pre-commit: the test on the working tree before the Host's own commit (commitChain); every stop
 // above this line ends the chain before the commit too (exit 2). The call after the commit takes the recorded test
 // when HEAD holds the tested tree.
 // A --restart is a full first review (a record may have held an open finding nobody can read now; split review part-03
 // M1: also one moved out of the state directory after it could not be read, which leaves no record here): the call
 // after the commit cannot take light, so neither does the test plan before it.
 // The base's defaultTestCommand is the --test-command of a first review (and of its --pre-commit) that names none: the
 // same as giving it, so the record, the reuse after the commit and the request are those of a --test-command. Not for
 // a re-check, nor for a new first review that takes over a chain's command: it is taken once initialRetry is known
 // (here for --pre-commit, after the open chain is read for the review after the commit). False on a stop.
 const takeDefault=()=>{
  if(recheck||o.testCommand!==undefined||o.noTest!==undefined||initialRetry?.bindings.some(b=>b.chain&&typeof b.binding.test==='string'&&b.binding.test))return true;
  const d=defaultTestCommand(localConfig(worktree,base));
  if(d.stop){stdout.push(d.stop);return false;}
  if(d.command){o.testCommand=d.command;stdout.push(`ASC review-run: --test-commandが無いので、baseの.agent-skill-chain/light-path.jsonのdefaultTestCommand（${oneLine(d.command,200)}）を--test-commandとして使う。`);}
  return true;
 };
 if(o.preCommit&&!takeDefault())return stopped();
 const forcedFull=Boolean(o.restart)||retryHashes.length>0;
 if(o.preCommit){
  // A new first review that takes over a failed re-check verifies with that chain's command (unless a declaration runs).
  const chainTest=recheck?null:initialRetry?.bindings.find(b=>b.chain&&typeof b.binding.test==='string'&&b.binding.test)?.binding.test??null;
  const c=await (deps.preCommitStep??preCommitStep)({worktree,base,o,recheck,bound,last,decide:deps.toolDecision,run:deps.testRun,cmd,forced:forcedFull,warn:deps.designWarnings,emitDesign:deps.emitDesign,chainTest,protectedBases:originMerged&&base!==recordedBase?[recordedBase]:[]});
  stdout.push(...c.lines);
  try{fs.rmSync(path.join(stateDir,PRE_COMMIT_FILE),{force:true});}catch{/* a stale record is checked against HEAD's tree anyway */}
  // A stop is recorded as failed: a `git commit` that runs anyway (`review-run --pre-commit … | tee f && git commit`, or
  // a commit in a later call) is refused by the hook (commitRecordDecision of src/edit-context.mjs). Unwritten, the
  // record is missing, which the hook refuses as well.
  const record=c.stop?{schema:PRE_COMMIT_SCHEMA,status:'failed'}:c.record;
  if(record){try{fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.writeFileSync(path.join(stateDir,PRE_COMMIT_FILE),JSON.stringify(record)+'\n',{mode:0o600});}catch{/* not recorded: the review runs the test at HEAD */}}
  if(c.stop){if(escalated)stdout.push(DESIGN_ESCALATION_REPORT,escalationRestart(restart(last)));return stopped();}
  if(escalated){stdout.push(`ASC review-run: ${c.record?`commitの前のtestを実行して記録した（${path.join(stateDir,PRE_COMMIT_FILE)}。testした作業treeの内容に限る）`:'commitの前に実行するtestは無い'}。設計の見直しの状態なので、exit 2で止め、続くcommitとReviewerの起動はしない。`,DESIGN_ESCALATION_REPORT,escalationRestart(restart(last)));return done(2);}
  return done(0);
 }
 const r=riskCheck(worktree,base,{distribution:deps.riskDistribution??riskDistribution});
 // The tier of this change for the next step after a review (small-code: no re-check where merge-check takes the commits).
 // (CodeRabbit on da9bdff20) Only where merge-check takes the Medium: each identified in the chain's records.
 const smallCode=(evidence,entries)=>()=>r.tier==='small-code'&&mediumIdentified(evidence,entries)?{deploy:Boolean(r.deployOnMerge)}:null;
 const reason=`${String(r.reasons?.[0]??'(none)').replace(/\s+/g,' ').slice(0,200)}${r.reasons?.length>1?` ほか${r.reasons.length-1}件`:''}`;
 if(!r.head){stdout.push(`ASC review-run: risk-checkが対象を読めない（${reason}）。Reviewerを起動していない。`);return stopped();}
 if(retryHashes.length&&(r.head!==retryHead||currentBranch(worktree)!==retryBranch)){stdout.push('ASC review-run: 再試行を確認したHEADまたはbranchが変わった。Reviewerを起動していない。',retryLine(cmd));return done(2);}
 if(r.uncommitted){
  stdout.push(`ASC risk-check: uncommitted changes (${r.uncommitted.count}: ${r.uncommitted.listed.join(', ')}${r.uncommitted.count>r.uncommitted.listed.length?' ほか':''}) — Reviewerを起動していない。${r.uncommitted.next.replace('変更に含めるfileはcommitしてから、もう一度risk-checkを実行する。',`変更に含めるfileは、次の命令でtestの後にcommitしてからレビューする: ${cmd('commit')}。`).replace('もう一度risk-checkを実行する','この命令をもう一度実行する')}`);
  return stopped();
 }
 if(!recheck){
  try{const open=openChain(worktree,{stateDir,required:true,head:r.head,base:r.mergeBase});
   initialRetry=selfStart?(r.head===selfStart.retry.head?selfRetry(open,r.head,r.mergeBase):null):o.restart&&!open&&!retryHashes.length?null:partialInitialRetry(runs,open,{head:r.head,base:r.mergeBase,branch:currentBranch(worktree),questionHashes:retryHashes,history});
   if(selfStart&&!initialRetry){stdout.push(selfRetryStop(open,r.head!==selfStart.retry.head));return stopped();}
   if(open&&!initialRetry){
   stdout.push(`ASC review-run: 先行レビューに未解決の指摘がある。Reviewerを起動していない。記録のある鎖を再確認する。${allowedRestart()}`);return stopped();
  }}catch(error){stdout.push(`ASC review-run: ${error.message}`);return stopped();}
 }
 if(!o.preCommit&&!takeDefault())return stopped();
 // After the default is taken: the test before the commit is reused only for the same command.
 const pre=preCommitTested({stateDir,worktree,base,o,recheck,bound,last,forced:forcedFull});
 const verify=deps.runVerification??runVerification,decide=deps.toolDecision;
 // (CodeRabbit 2nd on #2313) How each run was verified is kept in its own directory (the binding keeps the chain's first
 // setting): the completion and the summary of the same HEAD say what that run verified. A run without the file (an
 // earlier version) is said by the chain's setting, as before.
 const notesOf=state=>state==='unrun'?[UNRUN_NOTE]:state===NO_EVIDENCE?[NO_EVIDENCE_NOTE]:state===HOST_UNCONFIRMED?[HOST_UNCONFIRMED_NOTE]:[];
 // #2649 (CodeRabbit on 1ca54b5d5): an added command whose output showed no count is said too (the state of the run is the recorded command's).
 const addedNotes=state=>state===NO_EVIDENCE?[ADDED_NO_EVIDENCE_NOTE]:[];
 const runNotes=run=>{const own=readJson(path.join(run.dir,VERIFIED_FILE)),kept=own?.verification;return [...notesOf(typeof kept==='string'?kept:bound?.verification),...addedNotes(own?.addedVerification)];};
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
    // #2502: the earlier reviewed HEAD itself is in this chain's base (another change merged it), not only a base advance.
    const merged=(open.entries??[open]).every(one=>isAncestor(worktree,one.targetHead,chainBase));
    baseNote=`ASC review-run: 前の鎖の未解決（High ${open.high}、Medium ${open.medium}）はこのレビューが引き継いだ。${merged?`前の鎖がレビューしたHEADは、別の変更でこのレビューの起点（${chainBase.slice(0,9)}）に入っている。`:`前の鎖の起点からこのレビューの起点（${chainBase.slice(0,9)}）までは、Gitの履歴ではbaseの進行だけに見える。`}それがPRの実際のmerge baseかはmerge-checkだけがGitHubで確かめ、通ると前の鎖の記録を解決する（それまで記録は未解決のまま）。`;
   }
   const questionBranches=branch===null?reviewQuestionBranches(worktree,branch,run.status.detachedBranches??[],snapshots):branches;
   const records=questionRecordsInRange(worktree,r.head,evidence.initial.items[0].status.diff.mergeBase,questionBranches,{snapshots});
   if(questionCoverageProblem(records,entries,evidence))return {problem:'先行レビューの質問が今回の証跡鎖に含まれていないため、提出案内を出さない。元の質問と処置を確認する。'};
   // (CodeRabbit on 2793ae7ac) A clean result of a chain that gave findings as settled: their decisions are read again.
   const findingDecisions=entries.some(entry=>entry.status?.review?.decidedFindings?.length)?chainFindingDecisions(worktree,evidence,{gh:deps.gh,entries}):null;
   const lines=completedLines(run.status,{cmd,run,smallCode:smallCode(evidence,entries),...options,...(baseNote?{notes:[...(options?.notes??[]),baseNote]}:{}),questions:evidence.questions,cli,verified:{entries:evidence.last.items,files},findingDecisions,restartGuide:options?.restartGuide??restart});
   verifyRetainedSplitSnapshots(snapshots);return {lines,approved:!findingDecisions?.revoked.length&&submittable(run.status,evidence)};
  }catch(error){return {problem:error.message};}
 };
 // Replay an unchanged HEAD unless the caller explicitly requests a reached question to be rechecked.
 const lastVerdict=last?.status.review?.verdict,lastOpen=lastVerdict?lastVerdict.high+lastVerdict.medium:NaN;
 const sameHeadQuestion=last&&last.status.targetHead===r.head&&sameHeadRecheck({open:lastOpen,inScope:o.inScopeQuestions?.length??0,verificationOnly:o.verificationOnly});
 if(o.verificationOnly&&!(last&&last.status.targetHead===r.head&&sameHeadQuestion)){stdout.push(`ASC review-run: --verification-only は、前回のレビューのHEADのまま（commitを足さずに）、そのレビューが残したHigh・Mediumを検証だけで確かめる再確認に使う。${!last?'前回のレビューが無い。':last.status.targetHead!==r.head?`HEADが前回のレビュー（${last.status.targetHead.slice(0,12)}）から変わっている。--verification-only を外して再確認する。`:'前回のレビューに未解決のHigh・Mediumが無い。'}Reviewerを起動していない。`);return done(2);}
 if(last&&last.status.targetHead===r.head&&!retryHashes.length&&!sameHeadQuestion){
  {const declaredIn=c=>hasTestCommand(c)?c.testCommand:null,declared=declaredIn(localConfig(worktree,r.head))??declaredIn(localConfig(worktree,base));
   const unused=unusedTestCommand(o.testCommand,{declared,stored:typeof bound?.test==='string'?bound.test:null,replay:true});if(unused)stdout.push(unused);}
  const evidence=reviewChain(last);
  if(!evidence.ok){stdout.push(`ASC review-run: 前回のレビューの証跡鎖を再提示できない（${oneLine(evidence.reason,600)}）。`);return stopped();}
  const remembered=(last.status.review.inScopeQuestions??[]).map(q=>q.id).filter(id=>!(o.inScopeQuestions??[]).includes(id));
  const nextArgs=[...args,...remembered.flatMap(id=>['--in-scope-question',id])];
  const nextCmd=remembered.length?reviewRunCommands({cli,worktree,args:nextArgs}):cmd;
  const options={cmd:nextCmd,cmdWith:extra=>reviewRunCommands({cli,worktree,args:[...nextArgs,...extra]}),declared:[...(o.inScopeQuestions??[]),...remembered,...(o.unreachedQuestions??[])],again:true,notes:runNotes(last)},submission=noOpenFindings(last.status)?submissionLines(last,options):null;
  if(submission?.problem){stdout.push(`ASC review-run: ${submission.problem}`,...questionReportLines(last.status,evidence.questions));return stopped();}
  const lastEntries=submission?null:chainEntries(last),lastDecisions=submission?null:chainFindingDecisions(worktree,evidence,{gh:deps.gh,entries:lastEntries});
  stdout.push(...(submission?.lines??completedLines(last.status,{run:last,...options,questions:decidedQuestions(lastEntries,evidence,lastDecisions),cli,findingDecisions:lastDecisions,restartGuide:restart,smallCode:smallCode(evidence,lastEntries??chainEntries(last))})));
  if(submission?.approved)stderr.push(actionRules('reviewed'));
  return done(0);
 }
 // #2843: every changed path matches the official release (risk-check's distribution): no Reviewer; merge-check
 // --distribution checks the match again and the required checks. Recorded as the light verdict is, for the Stop hook.
 if(!recheck&&r.distribution?.kind==='distribution-only'&&!forcedFull&&!initialRetry){
  let open,questions,snapshots;
  try{({open,questions,snapshots}=lightJudgement(worktree,{stateDir,head:r.head,base:r.mergeBase}));}
  catch(error){stdout.push(`ASC review-run: ${error.message}`);return stopped();}
  if(open){stdout.push(`ASC review-run: 先行レビューに未解決の指摘がある（High ${open.high}、Medium ${open.medium}）。既存のレビューを再確認する。${allowedRestart()}`);return stopped();}
  if(questions.length){stdout.push('ASC review-run: 先行レビューの質問があるため、配布物だけの更新として提出できない。質問の発行元の証跡と処置を確認し、完全なレビュー証跡をmerge-checkへ渡す。');return stopped();}
  const saved=saveResult(r);
  try{if(!saved||!recordLight(stateDir,{head:r.head,base,mergeBase:r.mergeBase,result:saved},snapshots)){verifyRetainedSplitSnapshots(snapshots);stderr.push(LIGHT_UNRECORDED(stateDir));}}
  catch(error){stdout.push(`ASC review-run: ${error.message}`);return stopped();}
  stdout.push(`${r.distribution.line}`,verdictLine(r,saved));stderr.push(actionRules('submit'));
  return done(0);
 }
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
  {const unused=unusedTestCommand(o.testCommand,{light:true});if(unused)stdout.push(unused);}
  return done(0);
 }
 stdout.push(`ASC risk-check: path=${r.path} head=${String(r.head).slice(0,9)} — ${recheck?`再確認が要る（前回 ${last.outputDir}）`:'独立レビューが要る'}。理由: ${reason}`);
 // #2661: the authorization rules (risk-check's `authorization`) do not stop the call. They go to the Reviewer in the
 // request (host-session's reviewAuthorizationSection, with where the diff names authorization) and are printed to the
 // implementer here, before the test and the launch (deps.emit writes them at once; without it they lead the output):
 // in full once in a chain (a run directory of the chain has AUTHZ_SHOWN_MARK, or the former AUTHZ_READ_MARK), then one
 // line. --authorization-read is accepted and does nothing (released versions and chains in progress still give it).
 let authorizationShown=false;
 if(r.authorization){
  // (CodeRabbit on #2664) Only runs that completed count: a launch that failed after its call printed the rules sent no
  // request, so the retry shows them in full again (as the former mark was taken from usable runs only).
  const chainRuns=recheck?runs.slice(Math.max(0,chainStart)).filter(usable):[];
  authorizationShown=chainRuns.some(run=>[AUTHZ_SHOWN_MARK,AUTHZ_READ_MARK].some(m=>fs.existsSync(path.join(run.dir,m))));
  const paths=JSON.stringify(r.authorization.paths);
  // (independent review M1) A re-check's request gets the section only when its fix diff names authorization (host-session
  // reads the remediation diff), so its line says when, and never that this request carries them.
  const later='再確認の依頼には、是正の差分が認可を名指すときに規則と該当した場所が入る。';
  const lines=authorizationShown?[`ASC review-run: 認可の規則（${paths}）は、このレビューの鎖の前の呼出しでReviewerへの依頼に入れ、全文も示した。${later}止めずに進める。`]
   :[r.authorization.note,...r.authorization.guidance,recheck?`ASC review-run: 上の認可の規則（${paths}）を示した。${later}止めずに進める（--authorization-readは不要）。`:`ASC review-run: 上の認可の規則を、該当した場所（${paths}）と一緒にReviewerへの依頼に入れる。止めずに進める（--authorization-readは不要）。`];
  if(deps.emit){try{await deps.emit(lines);}catch{stdout.push(...lines);}}else stdout.push(...lines);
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
 const recordOf=(id,window)=>deps.sessionOf?deps.sessionOf(id):deps.session||deps.sessionTexts?null:sessionEntries({sessionId:id,window});
 // #2842: the records are read from their end only as far as sessionRequest needs (the origin session's from the previous
 // worktree and its last prompt by the start, the current one's after the start when another session resumed the work).
 // Where the start is not identified, the callers read every prompt of the records (the file checked against any of them,
 // the prompts the re-check cannot place): the rest of each record is read then (more), never the part already read.
 const identify=()=>{
  const origin=originOf(),until=(deps.until??originNext)(worktree,origin),boundary=(deps.boundary??originBoundary)(worktree,origin);
  // #2791: the worktree a subagent made (its call is in the subagent's record): the parent's prompt is not its start.
  const maker=worktreeMaker({worktree,origin,...deps.configDirectory?{configDirectory:deps.configDirectory}:{}});
  const own=origin?.sessionId&&Number.isFinite(origin.createdAt)?{after:boundary,upTo:origin.createdAt}:null;
  const cur=deps.session||deps.sessionTexts||!own?current():sessionEntries({window:process.env.CLAUDE_CODE_SESSION_ID===origin.sessionId?own:{after:origin.createdAt}});
  const other=origin?.sessionId&&origin.sessionId!==cur.sessionId?recordOf(origin.sessionId,own):null;
  const found=(cur,other)=>{
   const made=other??cur;
   const request=sessionRequest({origin,session:made,boundary,until,resumed:other&&cur.entries?cur.entries:[],maker});
   return {request,checked:made.entries?made:cur,cur,origin,until,maker};
  };
  const first=found(cur,other);
  const whole=s=>s?.more?s.more():s;
  return first.request.ok||!(cur.more||other?.more)?first:found(whole(cur),whole(other));
 };
 let promptFile,original,originalLabel,issue,issueNumber=o.issue,issueUnread=null,identified,additions=[],added=[],seenAt=0,since=Infinity,leftAt=-Infinity;const recovery=[];
 if(recheck){
  promptFile=last.status.promptFile;
  if(typeof promptFile!=='string'||!fs.existsSync(promptFile)){stdout.push(`ASC review-run: 前回のレビューの依頼file（${promptFile}）を読めない。再確認には同じ依頼が要る。Reviewerを起動していない。${openOf(last)>0?'依頼fileを元に戻して同じ命令を実行する。戻せなければ、未解決の指摘とこの状況を判断者へ報告し、認められた場合だけhost-sessionで変更の全体を新しい初回からレビューする（review.md。未解決の指摘はその依頼に引き継がれ、merge-checkが確かめる。未解決の指摘がある間は--restartを受け付けない）。'+restart():`新しい初回からやり直すなら${RESTART_FLAG}と元要求（--request-file か --issue）を付ける。`}`);return done(2);}
  // What the user said after the first review is part of the request the re-check judges against (never dropped in
  // silence), whatever the first request came from (the record, a file, an Issue: astra A-H6).
  const found=identify();identified=found.request;
  if(bound?.session&&identified.ok&&identified.startDigest!==bound.session.start){stdout.push(`ASC review-run: この会話の記録の作業開始の発話が、前回のレビュー（${last.outputDir}）の鎖の初回の依頼と違う。古い依頼のまま再確認しない。Reviewerを起動していない。別の作業なら、前の鎖のHigh・Mediumを解決した後に${RESTART_FLAG}で初回からレビューする。`);return done(2);}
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
  // #2474 (review M2): the file named is the one the next re-check reads (this run's request, known once it is written).
  if(hostFirst&&!Number.isFinite(seen)&&!Number.isFinite(sourceAt)&&!identified.ok)recovery.push(file=>`ASC review-run: この鎖の初回はreview-runが始めたものでなく、会話の記録からも作業の開始を特定できない（${identified.reason}）。初回の後の利用者の発話を再確認の依頼に加えていない。追記があれば、次の再確認が読む依頼file（${file}）の末尾に「${RESTORED_HEADING}」の見出しを付けて足し、commitを足した次の再確認で読ませる（同じHEADで同じ命令を実行し直しても、前回の判定を再提示するだけで足した原文を読まない）。`);
  // A long prompt is held when the request holds its text; a short one ("はい、進めて") only as a whole line, so a short
  // word inside another sentence is never taken for it (CodeRabbit on e9b5a58e5). What is left out is in the request.
  let held='',heldLines=new Set();if(hostFirst)try{const text=fs.readFileSync(promptFile,'utf8');held=flat(text);heldLines=new Set(text.split(/\r?\n/).map(norm));}catch{/* unreadable: stopped above */}
  const heldBefore=e=>hostFirst&&!Number.isFinite(sourceAt)&&!(e.at>=firstAt)&&(norm(e.text).length>=MIN_TEXT?held.includes(flat(e.text)):heldLines.has(norm(e.text)));
  const resumedCur=Boolean(found.origin?.sessionId&&found.cur.sessionId!==found.origin.sessionId);
  // #2474: only this work's prompts (the parent's other matters in the same record are not its additions); the ones left
  // out still move the point the next re-check reads from, so they are said once. The start prompt of the session's next
  // worktree, which sessionRequest leaves out of the additions, is a candidate too, so it is counted (review M1).
  const next=identified.ok?identified.nextStart:resumedCur?null:nextStartOf((found.cur.entries??[]).filter(e=>Number.isFinite(e.at)),{origin:found.origin,until:found.until});
  // (CodeRabbit on 42963e18) Every block of the next start prompt (one uuid), from the record the start was read from.
  const nextBlocks=next?(found.checked.entries??[]).filter(e=>next.uuid!=null?e.uuid===next.uuid:e===next):[];
  const recorded=identified.ok?[...identified.additions,...nextBlocks].sort((a,b)=>a.at-b.at):(found.cur.entries??[]).filter(e=>Number.isFinite(e.at)).map(e=>({...e,unsure:true,...(resumedCur?{resumed:true}:{})}));
  const candidates=recorded.filter(e=>e.at>since&&!heldBefore(e));
  // (CodeRabbit on 42963e18) The worktree's repository is read once, only for a reference that names one; unknown, such
  // a reference is not this work's (as foreignIssue).
  let ownRepo;const isOwn=ref=>{if(ref.repository===null)return true;if(ownRepo===undefined)try{ownRepo=repositoryOf(worktree);}catch{ownRepo=null;}return sameRepository(ref.repository,ownRepo);};
  const scoped=recheckScope(candidates,{origin:found.origin,until:found.until,next,all:recorded,isOwn});additions=scoped.kept;
  leftAt=Math.max(-Infinity,...candidates.map(e=>e.at));
  recovery.push(file=>recheckLeftLine(scoped.left,file));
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
   const check=originalCheck(original,identified,sess,found.maker?.task??null);
   // #2791: the parent's text given to the subagent is set apart from the user's words by its heading.
   if(check.delegation)originalLabel=`${originalLabel}。このworktreeを作ったsubagentへの親の委任の本文。利用者の発話ではない`;
   if(!check.ok&&check.kind==='mismatch'){stdout.push(`ASC review-run: 不一致：--request-file（${o.requestFile}）は、この作業の開始の発話（worktree-createの直前の利用者の発話）を全文では含まない（要約・抜粋・別の依頼）。Reviewerを起動していない。--request-fileを外して実行すれば、この命令が会話の記録から原文を取り込む。その発話がこの作業の要求でない場合だけ、--issue <N>で元要求のIssueを渡す。欠けている文: ${check.missing.map(x=>`「${oneLine(x,80)}」`).join(' ')}`);return stopped();}
   if(!check.ok){stdout.push(`ASC review-run: 特定できない：この作業の開始の発話を会話の記録から特定できず（${check.reason}）、--request-file（${o.requestFile}）はこのsessionの利用者の発話のどれも全文では含まない（要約・抜粋）。Reviewerを起動していない。元要求がIssueにあるなら--issue <N>で渡す。無ければ、利用者の依頼の原文を一字も変えずにfileへ書く（原文が手元に無ければ止めて利用者に求める。照合を通すために要約や別の依頼を足さない。記録に${MIN_TEXT}字以上の発話が無ければ、短い発話はその発話だけを書いたfileで照合する）。`);if(found.maker?.by==='subagent')stdout.push(`ASC review-run: ${DELEGATION_HINT}`);return stopped();}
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
   if(found.maker?.by==='subagent')stdout.push(`ASC review-run: ${DELEGATION_HINT}`);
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
 if(initialRetry&&initialRetry.bindings.some(({binding,requestFile,chain})=>{
  if(String(binding.issue??'')!==String(issueNumber??'')||binding.base!==base||binding.requestFile!==(o.requestFile!==undefined?digest(original):null)||binding.session?.start!==(o.requestFile===undefined&&identified?.ok?identified.startDigest:undefined))return true;
  // A failed re-check's chain is the same request when its origin is (the Issue, the request file, the session's start):
  // the user's later words belong to that request (review.md), as for its re-checks, so they are not compared.
  if(chain||binding.requestSha256===requestSha256)return false;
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
  stdout.push(`ASC review-run: 未完了の分割初回レビュー、または引き継ぐ失敗した再確認の鎖と、元要求が一致しない。Reviewerを起動していない。${initialRetry.bindings.some(b=>b.chain)?allowedRestart():''}`);return stopped();
 }
 const storedTest=typeof bound?.test==='string'&&bound.test?bound.test:null;
 const headDeclares=()=>hasTestCommand(localConfig(worktree,r.head)),baseConfig=()=>localConfig(worktree,base);
 let verification=null;
 {const declaredIn=c=>hasTestCommand(c)?c.testCommand:null,declared=(recheck?declaredIn(localConfig(worktree,r.head)):null)??declaredIn(baseConfig());
  const unused=unusedTestCommand(o.testCommand,{declared,stored:recheck?recheckTestCommand(bound,o.testCommand).command:null});if(unused)stdout.push(unused);}
 // (CodeRabbit on cc29f809f) A new first review that takes over a failed re-check is verified as that chain was: by its
 // command when the base declares none (a declaration only HEAD adds is not one, takeoverTest). A different command or
 // --no-test is another verification, which needs the decision owner's approval of a new first review (host-session),
 // not this automatic one; except for a recorded command the guard of this ASC stops, which cannot run: the --test-command
 // given takes its place and the Reviewer reads both commands and the reason (takeoverReplacement, as for a re-check).
 const chainOfRetry=recheck?null:initialRetry?.bindings.find(b=>b.chain&&typeof b.binding.test==='string'&&b.binding.test),chainTest=chainOfRetry?.binding.test;
 // The base's declaration, else the chain's command (takeoverTest, as the conditions and the test before the commit read
 // it): a declaration only HEAD adds neither runs here nor lets another command take the chain's place.
 const takeover=chainTest?takeoverTest(worktree,base,chainTest):null,byChain=Boolean(takeover?.command);
 // A recorded command the guard stops takes the --test-command given in its place (takeoverReplacement, as a re-check does).
 const replacement=byChain?takeoverReplacement(takeover,o,worktree,decide):null;
 const verifyOptions=byChain?{...o,testCommand:replacement?replacement.to:chainTest,noTest:undefined}:o;
 {const g=byChain&&!replacement?chainGuardStop(chainTest,worktree,decide,allowedRestart()):null;if(g){stdout.push(g);return stopped();}}
 if(byChain&&!replacement&&(o.noTest!==undefined||o.testCommand!==undefined&&o.testCommand!==chainTest)){
  stdout.push(`ASC review-run: 引き継ぐ再確認の鎖は検証の命令 ${JSON.stringify(chainTest)} で検証した。別の命令や--no-testでは引き継がない。Reviewerを起動していない。同じ鎖の検証で続けるなら--test-commandと--no-testを外して実行する。検証を変えるなら、${allowedRestart()}`);return stopped();
 }
 // The base's testCountPattern is checked on every path of a re-check too: one whose HEAD declares testCommand has its test
 // run by host-session's gate, which reads no count line, and an invalid declaration still stops before any test.
 if(recheck){const counted=declaredCountPattern(worktree,base);if(counted.stop){stdout.push(counted.stop);return done(2);}}
 // The test --pre-commit ran on the tree that is HEAD now is this call's verification (not run a second time).
 // The test before the commit ran the plan of this call's --test-command (preCommitTested): it is the verification when
 // that is the command a takeover runs (CodeRabbit on a8f03f9de: a takeover ran it twice).
 if(pre&&pre.head===r.head&&(!byChain||o.testCommand===verifyOptions.testCommand)){
  verification=testPassed(pre.x,`commitの前に作業treeで実行（commitしたHEAD ${r.head}と同じ内容）`,{head:r.head,command:pre.command});
  // #2622: the command added to the recorded one ran there too: both and their results go to the Reviewer
  if(pre.xAdded){const more=testPassed(pre.xAdded,`commitの前に作業treeで実行（commitしたHEAD ${r.head}と同じ内容）`);verification={...verification,request:[addedTestLine({stored:storedTest,added:pre.added}),...verification.request,...more.request],...addedUnrun(more)};}
 }else if(!recheck){
  verification=verify({worktree,base,head:r.head,r,o:verifyOptions,decide,recorded:byChain&&!replacement?'chain':null,noLight:forcedFull||initialRetry?'forced':undefined});
  if(!verification.ok){stdout.push(verification.message);return stopped();}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&hasTestCommand(baseConfig())){
  verification=verify({worktree,base,head:r.head,r,o:{...o,testCommand:undefined,noTest:undefined},decide});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&(storedTest||o.testCommand!==undefined)){
  // The chain's own command; or, for a chain verified by none (--no-test), the one the parent gives now; or that one
  // for a chain whose first verification showed no count line (recheckTestCommand).
  const chosen=recheckTestCommand(bound,o.testCommand);
  verification=verify({worktree,base,head:r.head,r,o:{...o,testCommand:chosen.command,noTest:undefined},config:null,decide,recorded:chosen.replaceable&&(chosen.replaced||chosen.command===storedTest)?'replaceable':storedTest&&chosen.command===storedTest?'recheck':null});
  if(!verification.ok){stdout.push(bound?.guardStopped&&chosen.command===storedTest?recordedGuardStop(verification.message,cmd('next')):verification.message);return done(2);}
  stdout.push(verification.shown);
  // #2622: a --test-command given beside the recorded command runs after it (the recorded one is kept): a failure of it
  // fails the verification, and the Reviewer reads both commands and their results
  const added=storedTest&&chosen.command===storedTest?addedTestCommand(bound,o.testCommand):null;
  if(added){
   const more=verify({worktree,base,head:r.head,r,o:{...o,testCommand:added,noTest:undefined},config:null,decide});
   if(!more.ok){stdout.push(more.message);return done(2);}
   stdout.push(more.shown.replace('ASC review-run: test ','ASC review-run: 追加の命令のtest '));
   verification={...verification,request:[addedTestLine({stored:storedTest,added}),...verification.request,...more.request],...addedUnrun(more)};
  }
 }else if(!headDeclares()&&!bound){
  // #2442 (r0-Q1): a chain with no binding (its first review not started by review-run, and not carrying a chain of this
  // record) has no recorded test: the call is verified by --no-test or stops asking for --test-command, never "run".
  verification=verify({worktree,base,head:r.head,r,o,config:null,decide,noLight:'recheck'});
  if(!verification.ok){stdout.push(verification.message);return done(2);}
  stdout.push(verification.shown);
 }else if(!headDeclares()&&bound?.verification==='unrun'){
  // A chain that began without a verification: a fix that brought tests is verified (the first review's reason no longer holds).
  const evidence=testEvidence(worktree,r.head,{base});
  if(evidence){stdout.push(`ASC review-run: この鎖は検証なしで始まったが、今のHEADにはtestがある（${evidence}）。検証せずに再確認しない。Reviewerを起動していない。testの命令を付けて実行する: ${cmd('next')} --test-command '<testの命令>'`);return done(2);}
 }
 // #2611 (4): the start after the limit needs the chain's test to have run and passed at this HEAD (not only "unrun").
 if(selfStart&&(!verification||verification.unrun)){
  stdout.push(`ASC review-run: 再確認の上限の後の新しい初回を自分で起動しない（HEAD ${r.head} でtestが実行されていない: ${oneLine(verification?.unrunWhy??verification?.shown??'検証の結果が無い',200)}）。Reviewerを起動していない。${limitReport(restart())}`);return done(2);
 }
 // The command replaced (recheckTestCommand) when this re-check verified with the one given now: said to the parent, and
 // to the Reviewer in the request of the re-check (the verification's lines), as is the command adopted for the chain.
 // A new first review that goes on with the command a failed re-check replaced says the replacement too (that re-check's
 // review is void, so no Reviewer has judged it yet).
 const replaced=recheck&&!headDeclares()&&!hasTestCommand(baseConfig())&&verification?.source==='given'?recheckTestCommand(bound,o.testCommand).replaced:null;
 if(replaced){verification={...verification,request:[replacedTestLine(replaced),...verification.request]};stdout.push(`ASC review-run: ${replaced.why==='guard'?'この鎖が記録した検証の命令は今のASCのguardが止める':'この鎖の初回の検証は件数の行が無い（no-evidence）'}ので、再確認の検証の命令を差し替えた（旧: ${oneLine(replaced.from,200)}、新: ${oneLine(replaced.to,200)}）。差し替えた事実と新旧の命令を再確認の依頼に入れた。以後の再確認は新しい命令で検証する。`);}
 // A new first review that takes over a chain says every replacement no Reviewer has judged yet, in order: the one a failed
 // re-check made (its review is void) and the one made here for a command the guard stops (independent review Q1: the
 // second does not hide the first, so the Reviewer can compare the last command with the first).
 const takeoverReplaced=!recheck&&byChain&&verification?.source==='given'?[chainOfRetry?.replaced,replacement].filter(Boolean):[];
 if(takeoverReplaced.length){
  verification={...verification,request:[...takeoverReplaced.map(replacedTestLine),...verification.request]};
  for(const item of takeoverReplaced)stdout.push(item===replacement
   ?`ASC review-run: 引き継ぐ鎖が記録した検証の命令は今のASCのguardが止めるので、この初回の検証の命令を--test-commandの命令に差し替えた（旧: ${oneLine(item.from,200)}、新: ${oneLine(item.to,200)}）。差し替えた事実と新旧の命令をこの初回のレビューの依頼に入れた。この鎖は新しい命令で検証する。`
   :`ASC review-run: 引き継ぐ失敗した再確認は、${item.why==='guard'?'guardが止める':'件数の行が無い（no-evidence）'}初回の検証の命令を差し替えていた（旧: ${oneLine(item.from,200)}、新: ${oneLine(item.to,200)}）。その再確認のレビューは無効なので、差し替えた事実と新旧の命令をこの初回のレビューの依頼に入れた。この鎖は新しい命令で検証する。`);
 }
 const runDir=newRunDir(stateDir,history),outputDir=path.join(runDir,'review');
 if(!recheck)fs.writeFileSync(path.join(runDir,BINDING_FILE),JSON.stringify({schema:BINDING_SCHEMA,issue:issueNumber??null,base,requestSha256,requestFile:o.requestFile!==undefined?digest(original):null,
  session:o.requestFile===undefined&&identified?.ok?{start:identified.startDigest}:null,at:seenAt,
  // (CodeRabbit on #2313) How sure the verification was and what ran are kept apart: a command whose output showed no count
  // (no-evidence) is still the chain's command, run again before each re-check.
  verification:verification?.unrun?(verification.unrunWhy??'unrun'):'run',test:verification?.source==='given'?verifyOptions.testCommand:null})+'\n',{flag:'wx',mode:0o600});
 // How this run is verified: by this call (its result), by host-session's gate (HEAD declares the test), else as the chain.
 let verified=verification?(verification.unrun?(verification.unrunWhy??'unrun'):'run'):headDeclares()?'run':(bound?.verification??'run');
 const adoptedTest=recheck&&(!storedTest||replaced)&&verification?.source==='given'&&typeof o.testCommand==='string'?{test:o.testCommand,...(replaced?{replaced:replaced.from,...(replaced.why==='guard'?{replacedWhy:'guard'}:{})}:{})}:recheck&&!bound&&verification?.unrun&&typeof o.noTest==='string'?{noTest:o.noTest}:{};
  // #2606: how long the test took and how long it waited for its slot (a record for the report; nothing reads it to decide).
  // #2649: an added command whose output showed no count (addedUnrun), kept beside the recorded command's state.
  const timing={...(verification?.timing?{timing:verification.timing}:{}),...(verification?.addedVerification?{addedVerification:verification.addedVerification}:{})};
 fs.writeFileSync(path.join(runDir,VERIFIED_FILE),JSON.stringify({verification:verified,...adoptedTest,...timing})+'\n',{flag:'wx',mode:0o600});
 // The last prompt of the user that this run's request holds (the next re-check adds only what came after it).
 const heldAt=recheck?Math.max(since,leftAt,...additions.map(e=>e.at)):seenAt;
 if(Number.isFinite(heldAt))fs.writeFileSync(path.join(runDir,SEEN_FILE),JSON.stringify({at:heldAt})+'\n',{flag:'wx',mode:0o600});
 // A re-check with the parent's notes (a finding it disputes with its basis) or the user's later prompts: a request of
 // this run, the previous request unchanged plus them, so the Reviewer of the re-check judges them.
 // The remediation's warnings use the previous reviewed HEAD. Only a complete, equal-base full-PR observation can
 // establish that a previous warning is absent in the current check; old prompt headings are not warning items.
 const designBase=r.mergeBase,designScopes=reviewDesignScopes(worktree,designBase,recheck?last.status.targetHead:null,deps.designWarnings);
 const design=recheck?compareDesignWarnings({...designScopes,previous:priorDesignSnapshot(last,designBase)}):designScopes.current.lines.filter(l=>l!==DESIGN_QUESTION);
 // The code graph of the merge base and of HEAD, compared (the whole change, for a re-check too): the Reviewer cannot
 // ask the code graph itself. Nothing without a configuration; a reason, never "no difference", when it cannot be made.
 const codeGraph=await (deps.codeGraphDiff??codeGraphDiffSection)({worktree,base:r.mergeBase,head:r.head,decide,
  heading:recheck?`${CODE_GRAPH_RECHECK_HEADING}（merge-base ${r.mergeBase} と今のHEAD ${r.head}。ASCがプロジェクトの抽出器で作り、比べた。止めない）`:undefined});
 // Said here too, not only in the request: an unknown difference is not "no difference".
 if(codeGraphUnconfirmed(codeGraph))stdout.push('ASC review-run: コードグラフの差は未確認（差が無いのではなく、分からない。理由は依頼の「コードグラフの差」の節）。止めない。');
 // #2753 (1): every re-check has a request of its own, written now from the previous one: its Issue body and the reference
 // (the PR body and the decisions) read again here, the parent's notes of this round added when there are any.
 if(recheck){
  const round=(last.status.review.round??0)+1,has=o.uncertain.length||additions.length||verification||design.length||codeGraph.length;
  const addedBlock=additions.length?additionParts(additions,'### 初回のレビューの後の利用者の発話（会話の記録からreview-runが取り込んだ原文。元要求への追記として扱う。古い順）').join('\n'):null;
  const notes=!has?'':`\n\n## 再確認${round}の前の親の記載（データ。Reviewerが判定する）\n`
   +(addedBlock?addedBlock+'\n':'')
   +(verification?`### 是正の後の検証（ASCがこの呼出しの中で実行した結果）\n${bullets(verification.request,'- （記載なし）')}\n`:'')
   +(o.uncertain.length?`### 指摘への反論・不確実な点（点・処置・根拠）\n${bullets(o.uncertain,'- （記載なし）')}\n`:'')
   +(design.length?`### 設計の警告（前回HEAD ${last.status.targetHead} からの是正差分の機械検査と、全変更での警告の比較。止めない）\n${design.join('\n')}\n`:'')
   +(codeGraph.length?`${codeGraph.join('\n')}\n`:'');
  let first=null;try{const file=runs[Math.max(0,chainStart)]?.status?.promptFile;if(typeof file==='string')first=fs.readFileSync(file,'utf8');}catch{/* the previous request's own original is read */}
  // #2753 (the coordinator's decision): the rounds are not piled up. The request holds the original request with the
  // prompts the chain took in (restartRequestText), this HEAD, this round's notes and the reference read now; the open
  // findings come from host-session (--previous-review). The notes and the target of earlier rounds are left out.
  // (review 002 M3) Built from the parts review-run kept beside the previous request (the original as written, the
  // prompts each round took in), never by cutting text at review-run's headings. A request without them (an older
  // review-run's, or one the parent added to) is carried whole, as before, with only the reference read again.
  const before=fs.readFileSync(promptFile,'utf8'),parts=readRequestParts(promptFile),since=chainStartOf(runs[Math.max(0,chainStart)]);
  const target=`\n## 対象\nworktree: ${worktree}\nbase: ${base}（merge-base ${r.mergeBase}）\nHEAD: ${r.head}（再確認${round}。前回のレビューのHEAD ${last.status.targetHead}。前回の指摘と、その後の差分はhost-sessionが下に入れる）\n`;
  const own=path.join(runDir,'request.md');
  if(parts){
   const readAt=new Date().toISOString(),fresh=refreshedIssueSection(parts,{read:number=>issueOf(worktree,number),readAt});
   const prompts=[...parts.prompts,...(addedBlock?[addedBlock]:[])],carried=[...parts.replaced,...(replaced?[replacedTestLine(replaced)]:[])];
   const earlier=parts.replaced.length?`\n### この鎖の前の回の検証の記録（review-runが書いた。今の命令はこれを経ている）\n${bullets(parts.replaced,'')}\n`:'';
   const text=`${fresh.original}${parts.prompts.length?`\n${parts.prompts.join('\n')}\n`:''}${target}${earlier}${notes}${referenceSection(readReference(since),readAt,{previous:previousReference(before),issueLine:fresh.line})}`;
   fs.writeFileSync(own,text,{flag:'wx',mode:0o600});
   fs.writeFileSync(path.join(runDir,REQUEST_PARTS_FILE),requestPartsRecord({original:fresh.original,issue:fresh.issue,prompts,replaced:carried},text),{flag:'wx',mode:0o600});
  }else{
   const made=refreshed(before,since,first??before,before);
   fs.writeFileSync(own,`${made.text.trimEnd()}\n${notes}${made.reference}`,{flag:'wx',mode:0o600});
  }
  promptFile=own;
  if(additions.length)stdout.push(`ASC review-run: 初回のレビューの後の利用者の発話${promptCount(additions)}件を、追記として再確認の依頼に入れた。`);
 }
 if(!recheck){
  promptFile=path.join(runDir,'request.md');
  const request=reviewRequest({original,added,issue,issueNumber,issueUnread,requestFile:originalLabel,worktree,base,mergeBase:r.mergeBase,head:r.head,reasons:r.reasons??[],verified:verification.request,uncertain:o.uncertain,design,codeGraph})+(selfStart?referenceSection(readReference(chainStartOf(selfStart.members[0])),undefined,{previous:(()=>{try{return previousReference(fs.readFileSync(selfStart.members.at(-1).status.promptFile,'utf8'));}catch{return null;}})()}):'');
  fs.writeFileSync(promptFile,request,{flag:'wx',mode:0o600});
  // #2753 (review 002 M3): the parts the re-checks build their requests from.
  const section=originalRequestSection({original,added,issue,issueNumber,issueUnread,requestFile:originalLabel});
  if(request.startsWith(section.original))fs.writeFileSync(path.join(runDir,REQUEST_PARTS_FILE),requestPartsRecord({...section,prompts:[],replaced:takeoverReplaced.map(replacedTestLine)},request),{flag:'wx',mode:0o600});
 }
 if(r.authorization&&!authorizationShown)fs.writeFileSync(path.join(runDir,AUTHZ_SHOWN_MARK),`${r.head}\n`,{mode:0o600});
 if(o.restart)fs.writeFileSync(path.join(runDir,RESTART_MARK),`${r.head}\n`,{flag:'wx',mode:0o600});
 // #2611 (4): what the start after the limit applied, before the launch (the next start of this chain reads it: progress).
 if(selfStart){
  const conditions=selfStart.conditions.map(c=>c.id==='test'?{...c,detail:`${c.detail}。結果: ${oneLine(verification.request.join(' '),400)}`}:c.id==='fix-commit'&&c.detail.startsWith('commitの前')?{...c,detail:`HEAD ${r.head} の是正のcommit（commitの前の呼出しの後）`}:c);
  const record={schema:SELF_RESTART_SCHEMA,at:new Date().toISOString(),head:r.head,base,mergeBase:r.mergeBase,branch:initialRetry.branch,chain:selfStart.members.at(-1).outputDir,open:selfStart.open,carried:initialRetry.hashes,conditions,test:verification.request};
  fs.writeFileSync(path.join(runDir,SELF_RESTART_FILE),JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});
  stdout.push(`ASC review-run: 再確認の上限の後、次の条件をすべて確かめたので、未解決のHigh ${selfStart.open.high}件・Medium ${selfStart.open.medium}件を引き継いで新しい初回のレビューを自分で起動した（判断者の許可は会話での利用者の発言として親のAgentが守る。この命令は確かめない。記録: ${path.join(runDir,SELF_RESTART_FILE)}）: ${conditions.map(c=>`${c.id}: ${c.detail}`).join('／')}`);
 }
 const stem=o.name??(recheck?strippedName(last.status.name):(o.issue?`#${o.issue}`:path.basename(worktree).replace(/^\d{8}_\d{6}-/,'')))??'review';
 const name=`${stem||'review'} ${recheck?`再確認${(last.status.review.round??0)+1}`:'独立レビュー'}`;
 const hsArgs=['claude',worktree,'--name',name,'--prompt-file',promptFile,'--output-dir',outputDir,...(recheck?['--previous-review',last.outputDir]:['--diff-base',base,...(r.distribution?.kind==='mixed'?['--distribution']:[])]),...(o.timeout?['--timeout-ms',o.timeout]:[]),
  ...(o.inScopeQuestions??[]).flatMap(id=>['--in-scope-question',id]),
  ...(o.unreachedQuestions??[]).flatMap(id=>['--unreached-question',id]),
  ...(o.verificationOnly?['--verification-only']:[]),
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
  // #2606: the gate's test time and slot wait are kept in the same record beside this run's own (recheckTiming and
  // timing): the gate's does not replace the run's.
  options.onRecheckTest=gate=>{
   const kept={...timing,...(gate.timing?{recheckTiming:gate.timing}:{})};
   if(gate.unconfirmed&&verified==='run'){verified=HOST_UNCONFIRMED;fs.writeFileSync(path.join(runDir,VERIFIED_FILE),JSON.stringify({verification:verified,why:gate.unconfirmed,...adoptedTest,...kept})+'\n',{mode:0o600});}
   else if(gate.timing)fs.writeFileSync(path.join(runDir,VERIFIED_FILE),JSON.stringify({verification:verified,...adoptedTest,...kept})+'\n',{mode:0o600});
  };
  state=await runHostSession(options);
 }
 catch(error){
  if(error?.hostSessionOutputDir){stdout.push(stoppedAfterStartNote(error.hostSessionOutputDir),`ASC review-run: ${oneLine(error.message,600)}`,retryLine(cmd));return done(2);}
  // A diff over the limit of one request is split by host-session itself (split.json and its parts in the output
  // directory), so no stop here asks the parent to split it.
  // Stopped before the launch (no status.json): the run directory holds at most the request; remove it so it is not a run.
  try{if(!fs.existsSync(outputDir))fs.rmSync(runDir,{recursive:true,force:true});}catch{/* an empty run is ignored anyway */}
  if(error?.code==='ASC_DESIGN_ESCALATION'){stdout.push(DESIGN_ESCALATION_REPORT);return done(2);}
  if(error?.code==='ASC_QUESTION_UNDECLARED'&&Array.isArray(error.pending)&&error.pending.length){stdout.push(...questionChoiceLines(error.pending,cmdWith,'retry'));return done(2);}
  // #2489: only clean merges of the base follow a chain with no High or Medium open: nothing to fix or re-check, so this
  // is no stop. merge-check accepts that chain for the merged HEAD; a chain with one open still stops below (fix it first).
  if(error?.code==='ASC_NOTHING_TO_RECHECK'&&recheck&&last&&openOf(last)===0&&!o.inScopeQuestions?.length){
   stdout.push(`ASC review-run: 再確認は要らない（baseの衝突の無い取込みだけ）。Reviewerを起動していない。merge-checkは前のレビューの鎖をそのまま受け付ける（鎖が求めるPR本文の記録は今までどおり）。ただし、この鎖の初回がレビューしたHEADが別の変更でbaseに入っていれば（手元のrefからは判定しない。merge-checkがGitHubのmerge baseで判定する）、merge-checkは受け付けず、merge baseからの新しい初回を求める。そのときは同じ引数（${CHAIN_ONLY_OPTIONS.join('・')}は外す）に--restartを付けて実行する: ${cmd('restart')}`,
    `次: merge-checkへ進む。merge-checkには --review-status ${chainStatusFiles(last).map(f=>shellArg(f)).join(' ')}`,
    'ASC review-run: merge-checkが取込みを衝突の無いものと読まなければ、GitHubとこのcloneの読みが違う（手元のbaseが古い等）。baseを更新して同じ命令を実行する。');
   return done(0);
  }
  if(error?.code==='ASC_OPEN_FINDINGS'){stdout.push(`ASC review-run: 検証中に先行レビューの未解決指摘が増えたため、Reviewerを起動していない。既存の鎖を再確認する。${allowedRestart()}`);return done(2);}
  const lv=last?.status.review.verdict,open=lv?lv.high+lv.medium:0,round=last?.status.review.round??0;
  const transition=recheck?reviewTransitions({kind:last.status.review.kind,round,open}).recheck:null;
  const reached=Boolean(o.inScopeQuestions?.length);
  const limit=transition?.refused==='limit'||transition?.refused==='closed'&&reached&&round>=MAX_RECHECKS;
  stdout.push(`ASC review-run: ${recheck?'再確認':'独立レビュー'}のReviewerを起動していない（host-sessionが起動前に止めた）: ${oneLine(error.message,600)}`);
  // The verification this call ran (the chain's command and any added one) at a HEAD after the capped review goes into the
  // request of the new first review that the limit report names, so that review is not asked without any verification.
  const verifiedHere=limit&&last&&verification&&!verification.unrun&&Array.isArray(verification.request)&&r.head!==last.status.targetHead?{head:r.head,lines:verification.request}:null;
  stdout.push(limit?(reached&&open===0?'次: 再確認の上限に達したため、対象内となった質問を判断者へ報告する。':`次: ${limitReport(restart(undefined,verifiedHere))}`)
   :'次: 上の診断を直して同じ命令を実行する（testの失敗ならtestを通してcommitしてから）。直せなければ止めてmergeせず、診断をそのまま利用者へ伝える（自己確認・別Hostへの切替え・読取り制限の無い起動で代えない）。');
  if(!limit)stdout.push(retryLine(cmd));
  // #2502: a re-check stop that sends the parent to a full review (host-session names the way on) gets the command of
  // it here: a new first review written into this record (review-run continues it), from the base of this call. Whether
  // the chain's first reviewed HEAD is in the base, merge-check tells with GitHub's merge base.
  if(!limit&&recheck&&last&&String(error?.message).includes(HEAD_IN_BASE_LEAD))
   stdout.push(`ASC review-run: 全体のレビューが要る場合（この鎖の初回がレビューしたHEADが別の変更でbaseに入った場合を含む。merge-checkがGitHubのmerge baseで判定する）は、merge baseからの新しい初回が前の鎖の未解決の指摘を引き継ぐ。${openOf(last)>0?allowedRestart():''}`,
    ...(openOf(last)>0?[]:[`次: 新しい初回からレビューする: ${headInBaseRestart()}`]));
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
 // (CodeRabbit on 42963e18) Said once the run is complete: a run that stopped or failed is not the one the next re-check
 // continues (its request is removed or not read), and its retry places the same prompts again and says it then.
 for(const line of recovery.map(f=>f(promptFile)))if(line)stdout.push(line);
 if(judged.state==='ok'&&evidence?.ok&&run.status.targetHead===r.head)retainDesignSnapshot(run,designBase,designScopes.current);
 // The new first review named after this run goes into the record's next number, past this run (the history read at the
 // start does not hold it yet).
 const restartAfterRun=()=>{try{history=reviewRuns(stateDir);}catch{/* the start's history: the number is checked by host-session */}return restart(run);};
 const options={notes:[...notesOf(verified),...addedNotes(verification?.addedVerification)],cmdWith,declared:[...(o.inScopeQuestions??[]),...(o.unreachedQuestions??[])],restartGuide:restartAfterRun},submission=noOpenFindings(run.status)?submissionLines(run,options):null;
 if(submission?.problem){stdout.push(`ASC review-run: ${submission.problem}`,...questionReportLines(run.status,evidence?.questions??[]));return done(2);}
 const runEntries=!submission&&run.status.targetHead===r.head?chainEntries(run):null,runDecisions=runEntries?chainFindingDecisions(worktree,evidence,{gh:deps.gh,entries:runEntries}):null;
 stdout.push(...(submission?.lines??completedLines(run.status,{cmd,run,...options,questions:decidedQuestions(runEntries,evidence,runDecisions),cli,findingDecisions:runDecisions,restartGuide:restartAfterRun,smallCode:smallCode(evidence,runEntries??chainEntries(run))})));
 if(submission?.approved)stderr.push(actionRules('reviewed'));
 return done(run.status.review?.verdict?0:2);
}
// #2179 (astra H4): a review without a verification says so to the end: the report does not call it verified.
const NO_EVIDENCE='no-evidence',HOST_UNCONFIRMED='host-unconfirmed';
const HOST_UNCONFIRMED_NOTE='ASC review-run: 宣言されたtestを、再確認の前にhost-sessionが確かめられなかった（起動できない、または時間内に終わらない。上のASCの行）。このレビューは検証の結果を確かめていない。報告とPRには「検証未確認」と理由を書き、検証済み・合格と書かない。';
const NO_EVIDENCE_NOTE='ASC review-run: 検証の命令はexit 0だが、testが走った証拠（件数の行）が出力に無い。このレビューは検証の結果を確かめていない。報告とPRには「検証未確認」と理由を書き、検証済み・合格と書かない。';
const ADDED_NO_EVIDENCE_NOTE='ASC review-run: 追加の命令（--test-command）はexit 0だが、testが走った証拠（件数の行）が出力に無い。その命令の結果は確かめていない。報告とPRには、その命令を「検証未確認」と理由つきで書き、合格と書かない。';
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
