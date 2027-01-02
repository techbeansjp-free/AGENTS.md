/** Read-only, named Host sessions. Result artifacts are independent of display-name updates. */
import fs from 'node:fs';
import {isUtf8} from 'node:buffer';
import {fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout,clearTimeout} from 'node:timers';
import {sessionRpc} from './session-rpc.mjs';
import {GIT_NULL_DEVICE,gitPathOutput,oneGitReadPass,oneGitInvocation,gitQuoted,DIFF_SUBMODULES} from './source-limits.mjs';
import {codexRuntimeRoots,sandboxFilesystemBase,MACOS_MIN_CODEX_VERSION} from './codex-runtime.mjs';
import {reviewAuthorizationSection,authorizationRemediation} from './authz-guidance.mjs';
import {ascCli,shellArg,commitChain,skillFile,defaultPackageRoot,guidanceOf} from './guidance-section.mjs';
import {projectContext} from './project-context.mjs';
import {reviewContextSection,contextRulePaths} from './review-context.mjs';
import {ascInstallScope,EDIT_HOOK_PATH} from './project-assets.mjs';
import {probeNotApplicable,runOnce} from './probe.mjs';
import {testSlotLease,slotNote} from './test-slots.mjs';
import {riskCheck,localConfig,localAuthorizationHits,hasTestCommand,testTimeout,testStopGrace,minutesSeconds,TEST_TIMEOUT_MIN_MS,TEST_TIMEOUT_MAX_MS} from './risk-check.mjs';
import {methodReviewSection} from './method-check.mjs';
import {REVIEW_AGENT_NAME,REVIEW_AGENT_PATH,reviewAgentBytes} from './project-assets.mjs';
import {baseMergeVerdict,reproducedMerge,MAX_BASE_MERGES} from './base-merge.mjs';
import {recordReview,removeSuperseded,currentBranch,DETACHED_LEDGER,detachedBranchesAt,detachedReviewRelevant,completeReviewResolution,relatedReviewBranches,prReviewBranches,validBranchName,sameReviewRepository,reviewRetirementChain,legacyReviewClaim,rememberQuestionHead,questionRecordsInRange,reviewQuestionBranches,reviewScopeContains,baseReviewCoverageOf,reviewChainAncestry,matchesPrReviewBranch,ledgerRecordsHolding} from './review-ledger.mjs';
import {readReviewSettlement} from './merge-evidence.mjs';
import {readOnlyGh,githubComRunner,settledQuestionDecisions,inScopeReasons,questionOpenAt,chainFindingList,findingsIdentified} from './question-decisions.mjs';
import {originRepository} from './delegation-check.mjs';
import {startedCommandDecision} from './edit-context.mjs';
import {git,sessionLocation,claudeConfigDirectory} from './session-location.mjs';
import {runDirectory,STATE_DIR as REVIEW_STATE_DIR,reviewStateDir,openChain,additionalBranchFindings,PRE_COMMIT_FILE,PRE_COMMIT_SCHEMA} from './review-record.mjs';
import {REVIEW_RUN_NAME,publishRecord,fenceOf,previousReviews,recheckSection,carriedSection,mergeResolutionSection,deltaSection,startsPhase,MERGE_RESOLUTION_KIND,DELTA_KIND,verdictSection,missingQuestionAnswers,questionFillPrompt,fillQuestionAnswers,reviewRecord,completeReviewRecord,parseVerdict,remediationNoteSlots,sha256,REMEDIATION_NOTE_MARK,SPLIT_REVIEW_SCHEMA,SPLIT_INDEX_FILE,CLASS_FIX,loadReviewStatus,entryProblem,reviewGroupProblem,reviewGroupIdentityProblem,carriedScopeMatches,questionIdsForDiff,QUESTION_ID,reviewQuestionProblem,questionOccurrences,questionDispositionGuidance,carriedQuestionId,reviewTimestamp,linkedReviewGroup,previousReviewChainFiles,SPLIT_PLAN_FILE,SPLIT_PLAN_SCHEMA,verifyEvidenceChain,verifyRetainedSplitSnapshots,carriedQuestionsSection,carriedQuestionAnswerEntries,identifiedQuestions,decidedQuestionsSection,decidedFindingsSection,openFindingsOf,FINDING_FULL_ID,findingFullId,carriedQuestionDebt,normalizedNoQuestionResult,designEscalationOf,designEscalationGroup,designEscalationLine,headInBaseWay,questionIssueDetail,questionIssueLine,smallCodeQuick} from './review-evidence.mjs';
import {sameHeadRecheck,carriedQuestionRecord,carriedQuestionPart,CARRIED_MAX} from './review-evidence.mjs';
import {distributionMatch,releaseCacheDir,distributionLine} from './distribution-match.mjs';

/** `claude-subagent` launches nothing: it checks the distributed Claude Code subagent definition and writes the request. */
const HOSTS=['claude','codex','claude-subagent'];
// #2179: the usage of each host in an option error (a claude-subagent parent sent to --model would be refused again).
const HOST_SESSION_USAGE={
 claude:'Usage: host-session claude <worktree> --name <name> [--model <model>] (--diff-base <base> | (--previous-review <previous output-dir>)... [--in-scope-question <id>] [--unreached-question <id>] [--verification-only]) --prompt-file <request file> [--output-dir <new directory>] [--timeout-ms <ms>] [--expect-head <sha>] [--expect-clean] [--claim-legacy-review <status hash>]... [--json]',
 codex:'Usage: host-session codex <worktree> --name <name> --model <model> [--diff-base <base> | (--previous-review <previous output-dir>)... [--in-scope-question <id>] [--unreached-question <id>] [--verification-only]] --prompt-file <request file> [--output-dir <new directory>] [--timeout-ms <ms>] [--expect-head <sha>] [--expect-clean] [--claim-legacy-review <status hash>]... [--json]',
 'claude-subagent':'Usage: host-session claude-subagent <worktree> --name <name> (--diff-base <base> | (--previous-review <previous output-dir>)... [--in-scope-question <id>] [--unreached-question <id>] [--verification-only]) --prompt-file <request file> [--output-dir <new directory>] [--expect-head <sha>] [--expect-clean] [--claim-legacy-review <status hash>]... [--json] (no --model)',
};
const usage=host=>HOST_SESSION_USAGE[host]??HOST_SESSION_USAGE.claude;
export function sessionOptions(args){
 // `claude-subagent --complete <output-dir> --agent-id <id>` copies the subagent's own response after it finished.
 // #2179: --json (the CLI prints the whole status JSON on stdout, as before; default: the summary line) is read by the
 // CLI only; in the --complete form it is accepted as the last argument.
 if(args[0]==='claude-subagent'&&args[1]==='--complete'){
  const json=args.length===6&&args[5]==='--json';
  if(!(args.length===5||json)||args[3]!=='--agent-id'||!args[2]?.trim())throw Error('Usage: host-session claude-subagent --complete <output-dir> --agent-id <id> [--json]');
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(args[4]))throw Error('Invalid agent-id');
  return {host:'claude-subagent',complete:true,outputDir:args[2],agentId:args[4],json};
 }
 const options={ephemeral:false,json:false,timeout:900000,diffPaths:[],previousReviews:[],inScopeQuestions:[],unreachedQuestions:[],legacyClaims:[]},seen=new Set();
 const names={'--name':'name','--model':'model','--rename-model':'renameModel','--executable':'executable','--prompt-file':'promptFile','--output-dir':'outputDir','--timeout-ms':'timeout','--diff-base':'diffBase','--expect-head':'expectHead'};
 [options.host,options.cwd]=args;
 for(let i=2;i<args.length;i++){
  // #2179: a repeated flag and a repeatable option without its value name the problem, not only "Invalid option".
  if(args[i]==='--ephemeral'){if(options.ephemeral)throw Error(`host-session option --ephemeral is a duplicate: give it once. ${usage(options.host)}`);options.ephemeral=true;continue;}
  if(args[i]==='--json'){if(options.json)throw Error(`host-session option --json is a duplicate: give it once. ${usage(options.host)}`);options.json=true;continue;}
  // (CodeRabbit 5th on cddaf73c3) A caller that verified a committed HEAD (review-run) asks for a clean tree as well: a
  // file made since its check (untracked: HEAD does not change) is not reviewed as verified. A direct launch that reviews
  // uncommitted changes on purpose does not give it.
  // A re-check of the same HEAD whose open findings a verification alone settles (sameHeadRecheck); it spends a round.
  if(args[i]==='--verification-only'){if(options.verificationOnly)throw Error(`host-session option --verification-only is a duplicate: give it once. ${usage(options.host)}`);options.verificationOnly=true;continue;}
  if(args[i]==='--distribution'){if(options.distribution)throw Error(`host-session option --distribution is a duplicate: give it once. ${usage(options.host)}`);options.distribution=true;continue;}
  if(args[i]==='--expect-clean'){if(options.expectClean)throw Error(`host-session option --expect-clean is a duplicate: give it once. ${usage(options.host)}`);options.expectClean=true;continue;}
  if((args[i]==='--diff-path'||args[i]==='--previous-review'||args[i]==='--in-scope-question'||args[i]==='--unreached-question'||args[i]==='--claim-legacy-review')&&args[i+1]===undefined)throw Error(`host-session option ${args[i]} needs a value. ${usage(options.host)}`);
  if(args[i]==='--diff-path'){options.diffPaths.push(args[++i]);continue;}
  // #2179 independent review M1: a previous question found reached (対象内), which this re-check confirms like a finding.
  if(args[i]==='--in-scope-question'){options.inScopeQuestions.push(args[++i]);continue;}
  // #2471: a previous question whose reach was not found (未確認): named so that the re-check is not launched without a disposition.
  if(args[i]==='--unreached-question'){options.unreachedQuestions.push(args[++i]);continue;}
  // A re-check names the review it continues (several output directories when that review was split with --diff-path).
  if(args[i]==='--previous-review'){options.previousReviews.push(args[++i]);continue;}
  if(args[i]==='--claim-legacy-review'){options.legacyClaims.push(args[++i]);continue;}
  const key=names[args[i]];
  // #2179: a parent passed the request text as --prompt; the error names the argument and the form that works.
  if(!key)throw Error(`Invalid host-session option ${JSON.stringify(args[i])}${/^--(?:prompt|request|message)/.test(args[i])?': write the request to a file and pass --prompt-file <file>':''}. ${usage(options.host)}`);
  if(seen.has(key))throw Error(`host-session option ${args[i]} is a duplicate: give it once. ${usage(options.host)}`);
  if(args[i+1]===undefined)throw Error(`host-session option ${args[i]} needs a value. ${usage(options.host)}`);
  seen.add(key);options[key]=args[++i];
 }
 if(!HOSTS.includes(options.host))throw Error('Host must be claude, codex or claude-subagent');
 const subagent=options.host==='claude-subagent';
 // #2260: Claude Code may omit --model (ASC uses opus); Codex needs it (ASC knows no strength order of Codex models).
 for(const key of ['cwd','name',...(options.host==='codex'?['model']:[]),'promptFile'])if(typeof options[key]!=='string'||!options[key].trim())throw Error(`Missing host-session ${key}`+(key==='model'?': host-session codex needs --model <model>':''));
 if(options.model!==undefined&&!options.model.trim())throw Error('Invalid model: omit --model to let ASC choose the Reviewer model');
 if(/[\r\n\x00]/.test(options.name)||options.name.length>200)throw Error('Session name must be one line, at most 200 characters');
 // The request file and the output directory are printed in the one-line re-check command (remediationNote).
 for(const key of ['promptFile','outputDir'])if(typeof options[key]==='string'&&/[\r\n\x00]/.test(options[key]))throw Error(`Invalid host-session ${key}: a path with a line break`);
 options.timeout=Number(options.timeout);
 if(!Number.isSafeInteger(options.timeout)||options.timeout<100||options.timeout>86400000)throw Error('Invalid timeout-ms');
 if(options.renameModel!==undefined&&(options.host!=='claude'||!options.renameModel.trim()))throw Error('rename-model requires Claude and a model');
 // The subagent is started by the parent Claude Code session, so options of a launched Host do not apply.
 if(subagent&&(options.ephemeral||['executable','timeout','model'].some(key=>seen.has(key))))throw Error('claude-subagent takes no executable, model, timeout or ephemeral option; the parent session starts the subagent');
 if(options.outputDir!==undefined&&!options.outputDir.trim())throw Error('Missing host-session outputDir: omit --output-dir to let ASC create a new directory');
 if(options.diffBase!==undefined&&(!options.diffBase.trim()||options.diffBase.startsWith('-')))throw Error('Invalid diff-base');
 if(options.diffPaths.length&&options.diffBase===undefined)throw Error('diff-path requires diff-base');
 if(options.distribution&&(options.diffBase===undefined||options.diffPaths.length||options.previousReviews.length))throw Error('--distribution is for a first review of the whole change: give it with --diff-base, without --diff-path or --previous-review');
 if(options.expectHead!==undefined&&!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(options.expectHead))throw Error('Invalid expect-head: give the full commit SHA of the HEAD to review');
 if(options.diffPaths.some(item=>!item.trim()||/[\r\n\x00]/.test(item)))throw Error('Invalid diff-path');
 if(options.previousReviews.some(item=>!item.trim()))throw Error('Invalid previous-review');
 if(options.verificationOnly&&!options.previousReviews.length)throw Error('--verification-only re-checks the previous review at its HEAD: give it with --previous-review <that review\'s output-dir>');
 if(options.inScopeQuestions.length&&!options.previousReviews.length)throw Error('--in-scope-question names a question of a previous review: give it with --previous-review <that review\'s output-dir>');
 for(const id of options.inScopeQuestions)if(!QUESTION_ID.test(id))throw Error(`Invalid in-scope-question ${JSON.stringify(id.slice(0,40))}: an id is r<round>-Q<n> (r0.<part>-Q<n> for a part of a split first review)`);
 if(new Set(options.inScopeQuestions).size!==options.inScopeQuestions.length)throw Error('--in-scope-question gives the same id more than once');
 if(options.unreachedQuestions.length&&!options.previousReviews.length)throw Error('--unreached-question names a question of a previous review: give it with --previous-review <that review\'s output-dir>');
 for(const id of options.unreachedQuestions)if(!QUESTION_ID.test(id))throw Error(`Invalid unreached-question ${JSON.stringify(id.slice(0,40))}: an id is r<round>-Q<n> (r0.<part>-Q<n> for a part of a split first review)`);
 if(new Set(options.unreachedQuestions).size!==options.unreachedQuestions.length)throw Error('--unreached-question gives the same id more than once');
 if(options.unreachedQuestions.some(id=>options.inScopeQuestions.includes(id)))throw Error('a question is given with both --in-scope-question and --unreached-question; give each question one disposition');
 if(options.legacyClaims.some(hash=>!/^[a-f0-9]{64}$/.test(hash))||new Set(options.legacyClaims).size!==options.legacyClaims.length)throw Error('Invalid or repeated claim-legacy-review status hash');
 if(options.legacyClaims.length&&options.previousReviews.length)throw Error('--claim-legacy-review requires a new full review, not --previous-review');
 // The re-check diff starts at the previous review's HEAD and is chosen by ASC, so it takes no diff option.
 // #2179: 2 of 8 bench re-checks first failed on --diff-base, and one redid the whole review with it instead. A --diff-base
 // alone is left out with a note (the run is the same); --diff-path would split the re-check, so it is still refused.
 if(options.previousReviews.length&&options.diffPaths.length)throw Error('--previous-review sets the diff to the remediation since the previous review; do not pass --diff-path (a re-check is not split)');
 if(options.previousReviews.length&&options.diffBase!==undefined){options.ignoredDiffBase=options.diffBase;delete options.diffBase;}
 if(!subagent)options.executable??=options.host;
 return options;
}

/**
 * The change under review, attached to the request because a Reviewer limited to Read/Glob/Grep cannot run git and,
 * under --restricted, cannot read the shared Git metadata. It holds the committed change since the merge base with
 * `base` (what a pull request shows), the uncommitted tracked change, and untracked files that are not ignored.
 * Over `maxBytes` nothing is attached and the run stops: a partial diff would let a review pass on what it never saw.
 * Paths are relative to the repository top level. Every run records the whole set of changed paths (count and hash) and the paths it covers, so runs split with
 * --diff-path can be shown to cover the whole change; the stop lists every changed path for that split.
 */
export const REVIEW_DIFF_MAX_BYTES=256*1024;
const pathSetHash=paths=>createHash('sha256').update(paths.join('\0')).digest('hex');
/**
 * #2315: one run's diff, or one part of a review that host-session split because the whole diff is over the limit
 * (planReviewParts). `split` is recorded as given (which part of how many, and the path set all parts cover);
 * `segment` ({index, count, limit}) takes the index-th piece of the single path in `paths`, cut by segmentDiffText from
 * that path's whole diff, so the same call at completion gives the same piece.
 */
/**
 * #2843: the exclusion a first review takes from src/distribution-match.mjs: the record of the matched paths (kept in
 * the diff record), or null when the change is reviewed whole. A change that matches as a whole needs no Reviewer.
 */
/**
 * #2843: the diff the review context reads. A path that matched the official release is not shown to the Reviewer, so
 * the context does not attach it either (its whole text or its changed lines); the record keeps every covered path for
 * the completion check.
 */
export function contextDiff(diff){
 const excluded=diff?.record?.distribution?.excludedPathList;
 if(!Array.isArray(excluded)||!excluded.length)return diff;
 const drop=new Set(excluded);
 return {...diff,record:{...diff.record,coveredPathList:diff.record.coveredPathList.filter(rel=>!drop.has(rel))}};
}
function distributionExclusion(targetDirectory,targetHead,diffBase,match=distributionMatch){
 let mergeBase;try{mergeBase=git(targetDirectory,['merge-base',diffBase,targetHead]).trim();}catch{return null;}
 const m=match({cwd:targetDirectory,mergeBase,head:targetHead,cacheDir:releaseCacheDir(targetDirectory)});
 if(m.kind==='distribution-only')throw Error(`${distributionLine(m)}. Every changed path matches the official release, so no Reviewer is launched: check it with merge-check --distribution. Nothing was launched`);
 if(m.kind!=='mixed'){process.stderr.write(`${distributionLine(m)}; the whole change is reviewed.\n`);return null;}
 process.stderr.write(`${distributionLine(m)}.\n`);
 return {from:m.from,to:m.to,release:m.release,mergeBase:m.mergeBase,excluded:m.excluded.length,excludedSha256:m.excludedSha256,excludedPathList:m.excluded};
}
export function reviewDiff({segment,split,...options}){
 if(!segment){const diff=reviewDiffWhole(options);if(split)diff.record.split=split;return diff;}
 const whole=reviewDiffWhole({...options,maxBytes:REVIEW_SPLIT_MAX_TOTAL_BYTES});
 if(whole.record.coveredPathList.length!==1)throw Error('A diff segment covers exactly one path');
 const pieces=segmentDiffText(whole.text,segment.limit);
 if(pieces.length!==segment.count)throw Error(`The diff of ${whole.record.coveredPathList[0]} changed: it is now ${pieces.length} segments, not ${segment.count}`);
 const piece=pieces[segment.index-1],wholeSha256=whole.record.sha256;
 const text=`### segment ${segment.index} of ${segment.count} of the diff of ${JSON.stringify(whole.record.coveredPathList[0])} (whole diff sha256 ${wholeSha256}, ${whole.record.bytes} bytes; the other segments are in the other parts of this review)\n${piece}`;
 const record={...whole.record,binary:[...piece.matchAll(/^Binary files (.+) differ$/gm)].map(match=>match[1]),bytes:Buffer.byteLength(text),sha256:createHash('sha256').update(text).digest('hex'),segment:{path:whole.record.coveredPathList[0],index:segment.index,count:segment.count,limit:segment.limit,wholeSha256,wholeBytes:whole.record.bytes}};
 if(split)record.split=split;
 return {text,record};
}
// #2421: one diff is one Git read pass, so the untracked list it names and then diffs is read once.
const reviewDiffWhole=options=>oneGitReadPass(()=>reviewDiffWholeNow(options));
function reviewDiffWholeNow({targetDirectory,targetHead,base,baseCommit:resolvedBase,paths=[],maxBytes=REVIEW_DIFF_MAX_BYTES,reduced=null,distribution=null}){
 // Every command runs at the repository top level, so tracked, untracked and --diff-path names share one root even
 // when the target is a subdirectory. Only diff output counts toward the limit; names and object IDs use a fixed buffer.
 let top;try{top=fs.realpathSync(gitPathOutput(git(targetDirectory,['rev-parse','--show-toplevel'])));}catch{throw Error('Cannot resolve the repository top level of the target');}
 const run=(args,options={})=>git(top,args,{maxBuffer:16*1024*1024,timeout:60000,...options});
 let baseCommit=resolvedBase,mergeBase;
 // A completion check passes the commit resolved at preparation, so a branch that moved does not change the diff.
 if(!baseCommit)try{baseCommit=run(['rev-parse','--verify','--quiet',`${base}^{commit}`]).trim();}catch{throw Error(`Cannot resolve diff-base ${JSON.stringify(base)} in the target`);}
 try{mergeBase=run(['merge-base',baseCommit,targetHead]).trim();}catch{throw Error('diff-base and the target HEAD have no merge base');}
 const names=spec=>{
  const list=args=>run(args).split('\0').filter(Boolean);
  return [...new Set([...list(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',mergeBase,targetHead,...spec]),...list(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',targetHead,...spec]),...list(['ls-files','--others','--exclude-standard','-z',...spec])])].sort();
 };
 const changed=names(['--']),covered=paths.length?names(['--',...paths]):changed;
 const scope={changedPaths:changed.length,changedPathsSha256:pathSetHash(changed)};
 const tooLarge=size=>Object.assign(Error(`Review diff ${size} the ${maxBytes}-byte limit; review the change in parts with --diff-path <path> (repeatable); the review is complete only when the parts cover all ${changed.length} changed paths (sha256 ${scope.changedPathsSha256})`),{hostSessionDiagnostic:{...scope,changedPathList:changed,coveredPaths:covered.length}});
 // The total is accumulated so a large change stops at the first output past the limit.
 let used=0;
 const diffRun=(args,options={})=>{
  let out;try{out=run(args,{maxBuffer:maxBytes-used+1,...options});}catch(error){if(error.tooLarge)throw tooLarge('exceeds');throw error;}
  used+=Buffer.byteLength(out);if(used>maxBytes)throw tooLarge('exceeds');return out;
 };
 const spec=['--',...paths],options=['--no-color','--no-ext-diff','--no-textconv',DIFF_SUBMODULES];
 // #2753: a re-check after merges of the base shows the change the PR made since the previous review, the base's changes
 // that overlap the PR's lines and the resolutions (reducedRecheckDiff); the whole diff is kept as evidence beside it.
 const fullCommitted=reduced?run(['diff',...options,mergeBase,targetHead,...spec]):null;
 // #2843: the committed paths that match the official release (src/distribution-match.mjs) are left out of the text and
 // named in their own section; they stay in the covered paths, and merge-check checks the match again.
 const matched=distribution?distribution.excludedPathList.filter(file=>covered.includes(file)):[];
 const committedSpec=matched.length?[...spec,...matched.map(file=>`:(exclude,literal)${file}`)]:spec;
 const committed=reduced?diffRun(['diff',...options,reduced.tree,targetHead,...spec]):diffRun(['diff',...options,mergeBase,targetHead,...committedSpec]);
 const matchedSection=matched.length?`### matched the official release ${distribution.to} (${distribution.release.tag}, tarball sha256 ${distribution.release.tarballSha256}), not shown: ${matched.length} committed path(s) whose entries are exactly what project-assets of that release writes on the merge base ${mergeBase} (checked by machine; merge-check checks it again)\n${matched.map(file=>`${JSON.stringify(file)}\n`).join('')}`:'';
 const overlap=reduced?run(['diff',DIFF_SUBMODULES,'--no-renames','-z','--name-only',reduced.start,reduced.baseCommit,...spec]).split('\0').filter(Boolean).map(file=>baseOverlapDiff(run,{start:reduced.start,previous:mergeBase,base:reduced.baseCommit,file})).join(''):'';
 const uncommitted=diffRun(['diff',...options,targetHead,...spec]);
 const untracked=run(['ls-files','--others','--exclude-standard','-z',...spec]).split('\0').filter(Boolean);
 // A nested repository is listed as `dir/` and cannot be diffed as a file; it is named instead.
 const nested=untracked.filter(file=>file.endsWith('/'));
 const added=untracked.filter(file=>!file.endsWith('/')).map(file=>diffRun(['diff',...options,'--no-index','--',GIT_NULL_DEVICE,file],{codes:[0,1]}));
 const head=reduced?`### committed (the PR's own change since the previous review and the resolutions): git diff ${reduced.tree} ${targetHead} (${reduced.tree} is git merge-tree --write-tree of the previous review's HEAD ${mergeBase} and the base ${reduced.baseCommit}; conflict markers in it are the conflicts the resolution replaced)\n${committed}### base changes that overlap the PR's lines: git diff ${reduced.start} ${reduced.baseCommit}, the hunks within ${OVERLAP_MARGIN} lines of a line the PR changed (git diff ${reduced.start} ${mergeBase})\n${overlap}`:`### committed: git diff ${mergeBase} ${targetHead}${matched.length?' (without the paths of the next section)':''}\n${committed}${matchedSection}`;
 const text=`${head}### uncommitted: git diff ${targetHead}\n${uncommitted}### untracked: ${untracked.length} files\n${added.join('')}${nested.map(dir=>`### untracked nested repository, not diffed: ${dir}\n`).join('')}`;
 const bytes=Buffer.byteLength(text);
 if(bytes>maxBytes)throw tooLarge(`is ${bytes} bytes, over`);
 // Binary files and files with a -diff attribute show no content; they are named so the Reviewer reads them.
 const binary=[...text.matchAll(/^Binary files (.+) differ$/gm)].map(match=>match[1]);
 const full=reduced?`### committed: git diff ${mergeBase} ${targetHead}\n${fullCommitted}`:null;
 return {text,...(full?{fullText:full}:{}),record:{base,baseCommit,mergeBase,head:targetHead,paths,...scope,coveredPathList:covered,...(distribution?{distribution}:{}),untrackedFiles:untracked.length,nestedRepositories:nested,binary,bytes,sha256:createHash('sha256').update(text).digest('hex'),file:'diff.patch',
  ...(full?{reduced:{tree:reduced.tree,start:reduced.start,baseCommit:reduced.baseCommit,file:REDUCED_FULL_FILE,fullBytes:Buffer.byteLength(full),fullSha256:createHash('sha256').update(full).digest('hex')}}:{})}};
}
/** #2753: the whole committed diff of a re-check whose Reviewer was given the reduced one (evidence; the Reviewer did not read it). */
export const REDUCED_FULL_FILE='diff-full.patch';
const OVERLAP_MARGIN=3;
// The line ranges (on the side of `start`) of the hunks of a -U0 diff: [first, last] (an insertion is the point it follows).
const hunkRanges=text=>[...String(text).matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/gm)].map(m=>{const at=Number(m[1]),count=m[2]===undefined?1:Number(m[2]);return count?[at,at+count-1]:[at,at];});
/**
 * #2753: the hunks of the base's change of `file` (git diff start base) that lie within OVERLAP_MARGIN lines of a line the
 * PR changed up to the previous review (git diff start previous), with the file's header; '' when none does.
 */
function baseOverlapDiff(run,{start,previous,base,file}){
 const options=['--no-color','--no-ext-diff','--no-textconv','--no-renames',DIFF_SUBMODULES],spec=['--',`:(literal)${file}`];
 const pr=hunkRanges(run(['diff',...options,'-U0',start,previous,...spec]));
 if(!pr.length)return '';
 const text=run(['diff',...options,'-U0',start,base,...spec]),at=text.search(/^@@ /m);
 if(at<0)return '';
 const hunks=text.slice(at).split(/(?=^@@ )/m).filter(hunk=>{const [range]=hunkRanges(hunk);return range&&pr.some(([a,b])=>range[0]<=b+OVERLAP_MARGIN&&a<=range[1]+OVERLAP_MARGIN);});
 return hunks.length?text.slice(0,at)+hunks.join(''):'';
}
/** The diff block appended to the request; the fence is longer than any backtick run in the diff. */
export function reviewDiffSection({text,record},{recheck=false}={}){
 const fence=fenceOf(text);
 const split=record.split?` ASC split this review into ${record.split.count} parts because the whole diff is over the ${record.split.maxBytes}-byte limit of one request; this is part ${record.split.index} of ${record.split.count}${record.segment?`, segment ${record.segment.index} of ${record.segment.count} of the diff of ${JSON.stringify(record.segment.path)}`:''}. The other parts carry the rest of the ${record.split.scopePaths} paths, each to its own Reviewer. Review the diff of this part; read any file in targetDirectory you need, including the files of other parts.${recheck?' Judge every previous finding (they are not assigned to parts) against the files in targetDirectory; check this part\'s diff for regressions.':''}`:'';
 return `\n\n## ASC review diff\nGenerated by ASC in targetDirectory: committed changes since the merge base ${record.mergeBase} with ${JSON.stringify(record.base)}, then uncommitted and untracked changes${record.paths.length?`, limited to ${JSON.stringify(record.paths)} (${record.coveredPathList.length} of ${record.changedPaths} changed paths; review only this part and say so)`:''}. sha256 ${record.sha256}, ${record.bytes} bytes.${split} Review this change; the files in targetDirectory are its current state.${record.binary.length?` Content not shown for ${JSON.stringify(record.binary)}; read those files directly.`:''} Report the sha256 with your result.\n${fence}diff\n${text}${text.endsWith('\n')?'':'\n'}${fence}\n`;
}

/**
 * #2315: a diff over REVIEW_DIFF_MAX_BYTES is no longer a stop that the caller splits by hand. host-session plans parts
 * here, each within the limit, and runs one Reviewer per part (runSplitReview). The safety of the limit stays: every
 * part records the same `split` (its index, the count, and the hash of the path set all parts must cover), and
 * review-evidence (splitProblem) accepts the parts only when every index is there and they cover that set, so a part
 * left out or taken from another change is refused by --previous-review and merge-check. The verdicts are summed.
 * The limit itself is the size of one request (the Reviewer's context). #2315 measured a 256 KiB code diff (request 261 KB):
 * Claude Code opus took about 127k input tokens (2.17 bytes a token; context window 1M), Codex gpt-5.6-sol 84k at the
 * first turn and 140k at most after its reads (3.76 bytes a token; window 258k). The smaller window bounds it, so one
 * value serves both Hosts. Each extra part repeats the Host's own instructions and about 14 KB of request: about 13k
 * input tokens on Claude Code and 18k on Codex at the first turn.
 * The parts and their total have bounds of their own: past them the change is too large to review in one PR.
 */
export const REVIEW_SPLIT_MAX_PARTS=16;
export const REVIEW_SPLIT_MAX_TOTAL_BYTES=REVIEW_SPLIT_MAX_PARTS*REVIEW_DIFF_MAX_BYTES;
// Room in each part for the section lines reviewDiff writes (### committed/uncommitted/untracked, the segment line).
const PART_HEADROOM=4096;
/** Cut a diff into pieces of at most `limit` bytes: at a file or hunk line where one starts past half of the piece, else at a line, else inside a line. */
export function segmentDiffText(text,limit){
 if(!Number.isSafeInteger(limit)||limit<64)throw Error('Invalid segment limit');
 const lines=text.match(/[^\n]*\n|[^\n]+$/g)??[],pieces=[];let current=[],size=0;
 const boundary=line=>/^(?:diff --git |@@ |### )/.test(line);
 const close=()=>{
  // Prefer a file or hunk start in the second half of the piece; what follows it opens the next piece.
  let cut=current.length;
  for(let i=current.length-1,at=size;i>0;i--){at-=Buffer.byteLength(current[i]);if(at<limit/2)break;if(boundary(current[i])){cut=i;break;}}
  pieces.push(current.slice(0,cut).join(''));current=current.slice(cut);size=Buffer.byteLength(current.join(''));
 };
 for(let line of lines){
  // A single line longer than the limit (a minified file) is cut by characters.
  while(Buffer.byteLength(line)>limit){
   if(current.length)close();
   if(current.length){pieces.push(current.join(''));current=[];size=0;}
   let end=0,used=0;for(const ch of line){const n=Buffer.byteLength(ch);if(used+n>limit)break;used+=n;end+=ch.length;}
   pieces.push(line.slice(0,end));line=line.slice(end);
  }
  const bytes=Buffer.byteLength(line);
  if(size+bytes>limit&&current.length)close();
  if(size+bytes>limit&&current.length){pieces.push(current.join(''));current=[];size=0;}
  current.push(line);size+=bytes;
 }
 if(current.length)pieces.push(current.join(''));
 return pieces.filter(piece=>piece.length);
}
/**
 * The parts of a review whose diff is over `maxBytes`: the changed paths in their sorted order, filled into parts of at
 * most maxBytes less some headroom (neighbouring paths stay together), and a path whose own diff is over that cut into
 * segments. Returns {scope: {paths, sha256}, parts: [{paths, segment?}]}; every part is checked against the limit.
 */
/** #2421: one plan reads the change once (one Git read pass): the whole diff and the diff of each file share the same
 * top level, merge base and changed path set instead of asking Git again for each file. */
export function planReviewParts(options){return oneGitReadPass(()=>planReviewPartsNow(options));}
function planReviewPartsNow({targetDirectory,targetHead,base,paths=[],maxBytes=REVIEW_DIFF_MAX_BYTES,maxParts=REVIEW_SPLIT_MAX_PARTS,distribution=null}){
 const total=maxBytes*maxParts;
 let whole;try{whole=reviewDiffWhole({targetDirectory,targetHead,base,paths,maxBytes:total,distribution});}
 catch(error){if(error.hostSessionDiagnostic)throw Object.assign(Error(`Review diff is over ${total} bytes (${maxParts} parts of ${maxBytes} bytes): too large for one review. Split the change into smaller pull requests`),{hostSessionDiagnostic:error.hostSessionDiagnostic});throw error;}
 const covered=whole.record.coveredPathList,budget=maxBytes-PART_HEADROOM;
 // Size of each path: its blocks in the whole diff (a header names it as `diff --git a/<path> b/<path>`, quoted as Git
 // quotes it). A path no block names (a nested repository) is sized by its own diff.
 const header=new Map(covered.map(file=>[`diff --git ${gitQuoted(`a/${file}`)} ${gitQuoted(`b/${file}`)}`,file]));
 const sizes=new Map(covered.map(file=>[file,0]));
 const blocks=whole.text.split(/(?=^diff --git )/m);
 // The section line that follows the last block of a section is not part of that block (only at a line start: a diff
 // line that quotes it starts with +, - or a space).
 for(const block of blocks){const file=header.get(block.split('\n',1)[0]);if(file!==undefined)sizes.set(file,sizes.get(file)+Buffer.byteLength(block.replace(/^### (?:uncommitted|untracked)[^\n]*\n[\s\S]*$/m,'')));}
 const exact=file=>Buffer.byteLength(reviewDiffWhole({targetDirectory,targetHead,base,baseCommit:whole.record.baseCommit,paths:[`:(literal)${file}`],maxBytes:total,distribution}).text);
 for(const file of covered)if(!sizes.get(file))sizes.set(file,exact(file));
 let parts=pack(sizes);
 // The sizes read from the headers are checked: a part over the limit is planned again from each path's own diff.
 const over=parts.some(part=>!part.segment&&(()=>{try{reviewDiffWhole({targetDirectory,targetHead,base,baseCommit:whole.record.baseCommit,paths:part.paths,maxBytes,distribution});return false;}catch(error){if(error.hostSessionDiagnostic)return true;throw error;}})());
 if(over){for(const file of covered)sizes.set(file,exact(file));parts=pack(sizes);}
 if(parts.length>maxParts)throw Error(`Review diff needs ${parts.length} parts of ${maxBytes} bytes, more than ${maxParts}: too large for one review. Split the change into smaller pull requests`);
 return {base:whole.record.base,baseCommit:whole.record.baseCommit,mergeBase:whole.record.mergeBase,bytes:whole.record.bytes,scope:{paths:covered.length,sha256:pathSetHash(covered)},parts:parts.map(({paths,segment})=>segment?{paths,segment}:{paths})};
 function pack(sizes){
 const parts=[];let current=null;
 for(const file of covered){
  const size=sizes.get(file);
  if(size>budget){
   // One path over the limit: its own parts, one segment each (the segment line takes some of the headroom).
   const own=reviewDiffWhole({targetDirectory,targetHead,base,baseCommit:whole.record.baseCommit,paths:[`:(literal)${file}`],maxBytes:total,distribution});
   const limit=budget-1024,count=segmentDiffText(own.text,limit).length;
   current=null;for(let index=1;index<=count;index++)parts.push({paths:[`:(literal)${file}`],segment:{index,count,limit}});
   continue;
  }
  if(!current||current.size+size>budget){current={paths:[],size:0};parts.push(current);}
  current.paths.push(`:(literal)${file}`);current.size+=size;
 }
 return parts;
 }
}

/** #2502: every re-check stop that sends the parent to a full review says how that review keeps what the chain left open.
 * Whether the chain's first reviewed HEAD is in the base is not guessed here from local refs (a stale local branch, a
 * PR into a release branch): merge-check tells it with GitHub's merge base, and a re-check that runs once more is accepted. */
// Only a branch (Git tells it, not the form of the name) is shown as the base to start from: a commit, a tag or an
// expression does not move with the base, so the parent fills in the PR's base branch (display only).
const branchShown=(dir,base)=>{
 if(typeof base!=='string'||!base||base.startsWith('-'))return '<base branch>';
 let full;try{full=git(dir,['rev-parse','--symbolic-full-name',base]).trim();}catch{full='';}
 return /^refs\/(heads|remotes)\//.test(full)?base:'<base branch>';
};
const fullReviewWay=(dir,base)=>` If this chain left High or Medium open, or its first reviewed HEAD is already in the base: ${headInBaseWay(branchShown(dir,base))}`;
/**
 * The scope of a re-check (`--previous-review`). The previous HEAD must be in this repository and an ancestor of the
 * target HEAD. Without merges on the first-parent path since then, the diff is everything since the previous HEAD.
 * With merges, it is limited to the paths the remediation itself changed: non-merge commits, a merge of the base's
 * conflict resolutions (paths that differ from every parent, or that drop a change either side made since their merge
 * base), every path a merge of another branch brings in, and
 * uncommitted and untracked files. The base is the one the first review recorded; without it the run stops.
 */
export function remediationScope({targetDirectory,targetHead,previousHead,base,sameHeadQuestion=false,onlyBaseMerges=false,verificationOnly=false}){
 let top;try{top=fs.realpathSync(gitPathOutput(git(targetDirectory,['rev-parse','--show-toplevel'])));}catch{throw Error('Cannot resolve the repository top level of the target');}
 const run=(args,options={})=>git(top,args,{maxBuffer:16*1024*1024,timeout:60000,...options});
 try{run(['cat-file','-e',`${previousHead}^{commit}`]);}catch{throw Error(`The previous review's HEAD ${previousHead} is not in this repository; a re-check continues a review of the same repository`);}
 try{run(['merge-base','--is-ancestor',previousHead,targetHead]);}catch{throw Error(`The previous review's HEAD ${previousHead} is not an ancestor of ${targetHead} (the branch was rewritten); run a full review without --previous-review.${fullReviewWay(targetDirectory,base)}`);}
 // A re-check reviews committed remediation: on the same HEAD there is nothing new, and an uncommitted fix would be
 // followed by its own unreviewed commit. Refusing here keeps a failed edit from spending a round.
 if(verificationOnly&&previousHead!==targetHead)throw Error(`--verification-only re-checks the previous review's HEAD ${previousHead} without a commit, and HEAD is now ${targetHead}; run the re-check without --verification-only (the remediation since that HEAD is reviewed)`);
 if(previousHead===targetHead){
  if(verificationOnly){
   const state=worktreeState(targetDirectory);
   if(state.tracked+state.untracked>0)throw Error(`--verification-only re-checks the committed HEAD ${targetHead}, and the worktree has ${state.tracked} changed and ${state.untracked} untracked file(s); commit the remediation and run the re-check without --verification-only, or remove the changes`);
   return {diffBase:previousHead,paths:[],merges:0,note:'The HEAD did not change: the parent changed no code and asks whether a verification alone settles the open findings (--verification-only). Judge each open finding against the existing committed implementation and the verification results given in this request; a finding that needs a change of code or tests stays unresolved.'};
  }
  if(sameHeadQuestion)return {diffBase:previousHead,paths:[],merges:0,note:'The HEAD did not change. Independently verify the requested question against the existing committed implementation and tests; answer whether it has already been resolved.'};
  throw Error(`Nothing was committed since the previous review (HEAD ${targetHead}); commit the remediation, then run the re-check`);
 }
 const commits=run(['rev-list','--first-parent','--parents',`${previousHead}..${targetHead}`]).split('\n').filter(Boolean).map(line=>line.split(' '));
 const merges=commits.filter(parts=>parts.length>2);
 if(!merges.length)return {diffBase:previousHead,paths:[],merges:0,note:null};
 if(typeof base!=='string'||!base)throw Error(`Merges follow the previous review's HEAD ${previousHead}, and the first review recorded no base to tell base merges apart; run a full review with --diff-base <base>.${fullReviewWay(targetDirectory,'<base>')}`);
 let baseCommit;try{baseCommit=run(['rev-parse','--verify','--quiet',`${base}^{commit}`]).trim();}catch{throw Error(`Merges follow the previous review's HEAD and the base ${JSON.stringify(base)} of the first review cannot be resolved; fetch it or run a full review.${fullReviewWay(targetDirectory,base)}`);}
 const names=args=>run(args).split('\0').filter(Boolean);
 // A change list for baseMergeVerdict: each changed path with the content hash and mode it ends in (renames not paired).
 const rawChanges=(from,to)=>{
  const parts=names(['diff',DIFF_SUBMODULES,'--raw','--no-renames','--no-abbrev','-z',from,to]),list=[];
  for(let at=0;at+1<parts.length;at+=2){const [,mode,,sha,status]=parts[at].slice(1).split(' ');list.push({filename:parts[at+1],status:status==='D'?'removed':'modified',sha,mode});}
  return list;
 };
 const paths=new Set(),candidates=[],touched=[];let baseMerges=0;
 // touched[i] holds the paths commit i changed against its first parent, unless it is a base merge (whose own drops
 // are its candidates); rev-list lists the newest first, so the commits after commit i are those before it in the list.
 for(const [index,[sha,first,...others]] of commits.entries()){
  touched[index]=new Set();
  if(!others.length){for(const file of names(['diff-tree',DIFF_SUBMODULES,'--no-commit-id','--name-only','-r','--no-renames','-z',sha])){paths.add(file);touched[index].add(file);}continue;}
  const fromBase=others.every(parent=>{try{run(['merge-base','--is-ancestor',parent,baseCommit]);return true;}catch{return false;}});
  if(fromBase){
   baseMerges++;
   // #2387: a merge merge-check accepts as Git's own automatic merge that carries the PR side's change as reviewed
   // (base-merge.mjs reproducedMerge, also where both sides changed a path) resolved nothing: nothing of it is shown.
   // Its base side stays a candidate for a later commit that touches it.
   if(others.length===1&&reproducedMerge(top,{merge:sha,pr:first,base:others[0]}).clean===true){
    const start=run(['merge-base',first,others[0]]).trim();
    for(const file of names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',start,others[0]]))candidates.push({index,parent:others[0],file,dropped:false});
    continue;
   }
   for(const file of names(['diff-tree',DIFF_SUBMODULES,'--no-commit-id','--name-only','-r','-c','-z',sha]))paths.add(file);
   // A resolution that takes one side whole matches that parent, so -c leaves it out. Also include the paths a side
   // changed since the merge base that the merge does not keep as that side had them: a dropped PR or base change.
   // Paths where the merge result differs from the PR side; a path the merge kept as the PR side had it shows nothing
   // in the diff since the previous HEAD.
   const fromFirst=new Set(names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',first,sha]));
   for(const other of others){
    const start=run(['merge-base',first,other]).trim();
    // #2306: the judgement merge-check makes of this merge (base-merge.mjs). Every path it would refuse the merge for
    // is checked here, so a merge it calls not clean always has something to show; a path both sides changed alike
    // is clean on both sides.
    if(others.length===1)for(const file of baseMergeVerdict({prSide:rawChanges(start,first),baseSide:rawChanges(start,other),applied:rawChanges(other,sha)}).paths)paths.add(file);
    // Paths where the merge differs from Git's own merge of the two sides: a resolution that kept the PR side on some
    // lines and dropped base lines also differs from the PR side, so fromFirst alone does not tell it from a clean
    // combination. Without merge-tree (Git before 2.38) or for an octopus merge, every such path is treated as dropped.
    let fromAuto=null;
    if(others.length===1)try{const tree=run(['merge-tree','--write-tree','--no-messages',first,other],{codes:[0,1]}).split('\n')[0].trim();if(/^[0-9a-f]{40,64}$/.test(tree))fromAuto=new Set(names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',tree,sha]));}catch{/* unsupported: fromAuto stays null */}
    for(const [side,from] of [[first,start],[other,start]]){
     const changed=new Set(names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',from,side])),notKept=new Set();
     for(const file of names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',side,sha]))if(changed.has(file)){paths.add(file);notKept.add(file);}
     // A base change the merge drops while keeping the PR side unchanged leaves no trace in the diff since the previous
     // HEAD, and neither does one a later change undoes (also a base-only change the merge took cleanly). Every path the
     // base side changed is a candidate; which are shown is known only after the loop.
     if(side===other)for(const file of changed)candidates.push({index,parent:other,file,dropped:notKept.has(file)&&(!fromFirst.has(file)||!fromAuto||fromAuto.has(file))});
    }
   }
  }
  else for(const file of names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',first,sha])){paths.add(file);touched[index].add(file);}
 }
 const uncommitted=names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',targetHead]);
 for(const file of [...uncommitted,...names(['ls-files','--others','--exclude-standard','-z'])])paths.add(file);
 // The re-check is shown the base side against the files in the target for a path the base side changed whose change
 // the merge dropped, or that a later commit (not a base merge) or the uncommitted change touches: undoing the base
 // change there (back to the previous review's content) also leaves no trace in the diff since the previous HEAD. A
 // path the merge took and nothing touched after it is in that diff already (or a clean base change), so it is left out.
 const baseSide=new Map();
 for(const {index,parent,file,dropped} of candidates){
  if(!dropped&&!uncommitted.includes(file)&&!touched.slice(0,index).some(set=>set.has(file)))continue;
  baseSide.set(`${parent}\0${file}`,{parent,file});
 }
 // #2461: a question found reached is still re-checked when only clean base merges follow (as on the same HEAD): the
 // diff since the previous HEAD is limited to the paths this change makes against the base, and the evidence is bound
 // to the merged HEAD. The base's changes stay out of it unless both sides changed a path (a merge Git reproduces, #2387):
 // the diff of such a path since the previous HEAD also shows the base's lines Git merged into it. Without a reached question
 // nothing changes.
 if(!paths.size&&sameHeadQuestion){
  const own=names(['diff',DIFF_SUBMODULES,'--name-only','--no-renames','-z',run(['merge-base',baseCommit,targetHead]).trim(),targetHead]);
  if(own.length)return {diffBase:previousHead,paths:own.map(file=>`:(literal)${file}`),merges:merges.length,baseSideDiff:'',baseSidePaths:[],note:`Only ${baseMerges} clean merge(s) of ${base} follow the previous review's HEAD; the diff since it is limited to the ${own.length} paths this change makes against ${base} (where both sides changed a path, Git's automatic merge also brought the base's lines into it). Independently verify the requested question against the existing committed implementation and tests; answer whether it has already been resolved.`};
 }
 // #2489: when the caller found the range to be only base merges as merge-check reads them (baseMergesSince: two
 // parents each, the previous HEAD on the first-parent line, no other commit), the code tells review-run this is not a
 // stop to fix (merge-check accepts the existing chain); the message stays for host-session itself.
 if(!paths.size)throw Object.assign(Error(`Only merges of ${base} without conflict changes follow the previous review's HEAD ${previousHead}; there is nothing to re-check (merge-check accepts clean merges of the base, also where both sides made the same change to a path). If merge-check still reports one of them as not clean, GitHub and this clone read the merge differently (for example a base that is behind here): update the base and run this command again, or run a full review with --diff-base <base>.${fullReviewWay(targetDirectory,base)}`),onlyBaseMerges?{code:'ASC_NOTHING_TO_RECHECK'}:{});
 const options=['--no-color','--no-ext-diff','--no-textconv',DIFF_SUBMODULES];
 const baseSideDiff=[...baseSide.values()].map(({parent,file})=>`### git diff ${parent} -- ${file}\n${run(['diff',...options,parent,'--',`:(literal)${file}`])}`).join('');
 if(Buffer.byteLength(baseSideDiff)>REVIEW_DIFF_MAX_BYTES)throw Error(`The base merges since the previous review's HEAD ${previousHead} differ from the base on more than ${REVIEW_DIFF_MAX_BYTES} bytes of changed paths; run a full review with --diff-base <base>.${fullReviewWay(targetDirectory,base)}`);
 // #2753: when every merge since the previous review is a merge of the base (one base parent each, the last one holding
 // the others), the Reviewer is given the PR's own change against Git's merge of the previous HEAD and that base, the
 // base's hunks that overlap the PR's lines, and the resolutions; anything that cannot be made so is the whole range.
 let reduced=null;
 if(baseMerges===merges.length){
  try{
   const parents=merges.map(([, ,...others])=>others);
   if(parents.every(others=>others.length===1)){
    const last=parents[0][0];
    if(parents.every(([parent])=>{try{run(['merge-base','--is-ancestor',parent,last]);return true;}catch{return false;}})){
     const tree=run(['merge-tree','--write-tree','--no-messages',previousHead,last],{codes:[0,1]}).split('\n')[0].trim(),start=run(['merge-base',previousHead,last]).trim();
     if(/^[0-9a-f]{40,64}$/.test(tree)&&/^[0-9a-f]{40,64}$/.test(start))reduced={tree,start,baseCommit:last};
    }
   }
  }catch{reduced=null;}
 }
 return {diffBase:previousHead,...(reduced?{reduced}:{}),paths:[...paths].sort().map(file=>`:(literal)${file}`),merges:merges.length,baseSideDiff,baseSidePaths:[...new Set([...baseSide.values()].map(({file})=>file))].sort(),note:`limited to the ${paths.size} paths the remediation changed; ${baseMerges} merge(s) of ${base} are left out except their conflict changes`};
}

/**
 * #2306: whether only merges of the base follow the previous review's HEAD on the first-parent path: each commit has
 * two parents, the first on the PR side and the second on `base` (the base the first review recorded). Then a review
 * that left no High or Medium is followed by a check of the merges' resolutions (review-evidence.mjs previousReviews),
 * with the diff remediationScope limits. Anything else, or anything that cannot be read, is not such a range (`why`
 * says what was found), and the rules of a re-check apply unchanged. merge-check reads the same from GitHub.
 */
export function baseMergesSince({targetDirectory,targetHead,previousHead,base}){
 const no=why=>({only:false,why});
 const run=args=>git(targetDirectory,args,{maxBuffer:16*1024*1024,timeout:60000});
 const ok=args=>{try{run(args);return true;}catch{return false;}};
 if(previousHead===targetHead)return no('nothing was committed since it');
 if(!ok(['cat-file','-e',`${previousHead}^{commit}`])||!ok(['merge-base','--is-ancestor',previousHead,targetHead]))return no(`its HEAD ${previousHead} is not an ancestor of ${targetHead}`);
 if(typeof base!=='string'||!base)return no('the first review recorded no base to tell base merges apart');
 let baseCommit,commits;
 try{baseCommit=run(['rev-parse','--verify','--quiet',`${base}^{commit}`]).trim();}catch{return no(`the base ${JSON.stringify(base)} of the first review cannot be resolved`);}
 try{commits=run(['rev-list','--first-parent','--parents',`${previousHead}..${targetHead}`]).split('\n').filter(Boolean).map(line=>line.split(' '));}catch{return no('the commits since it cannot be read');}
 if(!commits.length)return no('nothing was committed since it');
 for(const [sha,,...others] of commits){
  if(others.length!==1)return no(`${sha} is not a merge of ${base} (${others.length?'an octopus merge':'a commit of its own'})`);
  if(!ok(['merge-base','--is-ancestor',others[0],baseCommit]))return no(`${sha} merges a commit that is not on ${base} (if that commit is on the base and the local ${base} is behind, update ${base} and run this command again)`);
 }
 // #2310: merge-check follows the first parents from the HEAD and must reach the previous HEAD: a HEAD that came in
 // through the base (the second parent of a merge) is not a range of base merges there, however its merges look.
 const [oldest,firstParent]=commits.at(-1);
 if(firstParent!==previousHead)return no(`its HEAD ${previousHead} is not the first parent of ${oldest}, the oldest commit after it on the first-parent line (it came in from the base side)`);
 // merge-check follows at most MAX_BASE_MERGES merges: a longer range would be checked and then refused.
 if(commits.length>MAX_BASE_MERGES)throw Error(`${commits.length} merges of ${base} follow the previous review's HEAD ${previousHead}, more than the ${MAX_BASE_MERGES} merge-check follows back to a reviewed HEAD, so a check of their resolutions alone would not be accepted; run a full review with --diff-base ${base}.${fullReviewWay(targetDirectory,base)}`);
 return {only:true,why:null,baseCommit,merges:commits.map(([sha])=>sha)};
}

/** Tracked and untracked changes in the target at preparation (the review then covers more than its HEAD). */
function worktreeState(targetDirectory){
 const lines=git(targetDirectory,['status','--porcelain=v1','-z','--no-renames','--untracked-files=normal'],{maxBuffer:16*1024*1024}).split('\0').filter(Boolean);
 const untracked=lines.filter(line=>line.startsWith('?? ')).length;
 return {tracked:lines.length-untracked,untracked};
}

/** The review diff and the tracked and untracked counts at completion must be those recorded at preparation. */
function assertTreeUnchanged({targetDirectory,targetHead,diff,review}){
 if(diff){
  const again=reviewDiff({targetDirectory,targetHead,base:diff.base,baseCommit:diff.baseCommit,paths:diff.paths,reduced:diff.reduced??null,distribution:diff.distribution??null,segment:diff.segment&&{index:diff.segment.index,count:diff.segment.count,limit:diff.segment.limit}});
  if(again.record.sha256!==diff.sha256)throw Error('Review diff changed during session');
 }
 if(review?.worktree){
  const now=worktreeState(targetDirectory);
  if(now.tracked!==review.worktree.tracked||now.untracked!==review.worktree.untracked)throw Error('Working tree changed during session (tracked or untracked files; keep --output-dir outside the target)');
 }
}

/**
 * The Claude Code subagent route is used only with the definition this ASC version distributes (tools Read, Glob, Grep).
 * Claude Code takes project agents from the directory its session runs in; without a project definition there, a
 * user definition of the same name (in the Claude configuration directory) is used. So the parent's project root must
 * hold the distributed bytes; a copy elsewhere that a session may start from (primary checkout, target, directories
 * between the parent's cwd and its root) must match when present; and no other file, project or user, may declare the
 * same name. Bytes on disk are checked: a session keeps the definitions it loaded at start, so the route is used from
 * a session started after registration or restore. Managed definitions and `--agents` cannot be seen from here.
 */
const AGENT_NAME_LINE=new RegExp(`^name:[ \\t]*["']?${REVIEW_AGENT_NAME}["']?[ \\t]*\\r?$`,'m');
function sameNamedDefinitions(directory,except){
 const found=[];let seen=0;
 const walk=(dir,depth)=>{
  let entries;try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')return;throw error;}
  for(const entry of entries){
   if(++seen>2000)throw Error(`Review agent definition check stopped: too many files under ${directory}`);
   const file=path.join(dir,entry.name);
   if(entry.isDirectory()){if(depth<4)walk(file,depth+1);continue;}
   if(!/\.md$/i.test(entry.name)||file===except)continue;
   let head='';try{const fd=fs.openSync(file,'r');try{const buffer=Buffer.alloc(4096);head=buffer.toString('utf8',0,fs.readSync(fd,buffer,0,4096,0));}finally{fs.closeSync(fd);}}catch{/* unreadable or a dangling link: Claude Code cannot load it either */}
   if(entry.name===`${REVIEW_AGENT_NAME}.md`||AGENT_NAME_LINE.test(head))found.push(file);
  }
 };
 walk(directory,0);return found;
}
/** The project root a Claude Code session in `directory` uses: the Git top level, or the directory itself. */
export function claudeProjectRoot(directory){
 const real=fs.realpathSync(directory);
 try{return fs.realpathSync(gitPathOutput(git(real,['rev-parse','--show-toplevel'])));}catch{return real;}
}
export function reviewAgentCheck({required,optional=[],configDirectory=claudeConfigDirectory()}){
 const expected=createHash('sha256').update(reviewAgentBytes()).digest('hex'),checked=[];
 const roots=[...new Set(required)],extra=[...new Set(optional)].filter(root=>!roots.includes(root));
 for(const root of [...roots,...extra]){
  const file=path.join(root,REVIEW_AGENT_PATH);let stat;
  try{stat=fs.lstatSync(file);}catch(error){if(error.code!=='ENOENT')throw error;if(roots.includes(root))throw Error(`Review agent definition is missing where the parent session runs: ${file}`,{cause:error});continue;}
  if(!stat.isFile()||createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)throw Error(`Review agent definition differs from the one this ASC version distributes: ${file}`);
  const others=sameNamedDefinitions(path.dirname(file),file);
  if(others.length)throw Error(`Review agent definition name is also declared by ${JSON.stringify(others)}`);
  checked.push(file);
 }
 const user=sameNamedDefinitions(path.join(configDirectory,'agents'),null);
 if(user.length)throw Error(`Review agent definition of the same name exists in the user configuration: ${JSON.stringify(user)}; remove or rename it`);
 return {name:REVIEW_AGENT_NAME,sha256:expected,parentRoots:roots,checked};
}
/**
 * Claude review launch. Read scope is enforced by launch settings, not prompt text:
 * --restricted ignores user/project/local settings (their allow rules and additionalDirectories)
 * and confines the file tools to the working directory. The caller launches in the review target itself
 * (#1800, owner decision): no --add-dir, so the primary checkout and other worktrees stay outside.
 * The session is therefore stored under the target's project, and is resumed by its ID or name.
 * No --allowedTools: a bare Read/Glob/Grep allow rule is path-unrestricted and widens reads beyond them.
 */
export function claudeReviewArguments({model,sessionId,instruction,ephemeral,name}){
 const args=['-p','--model',model,'--output-format','json','--restricted','--permission-mode','dontAsk','--tools','Read,Glob,Grep','--strict-mcp-config','--settings','{"disableAllHooks":true}','--session-id',sessionId,'--append-system-prompt',instruction];
 if(ephemeral)args.push('--no-session-persistence');else args.push('-n',name);
 return args;
}

/**
 * #2260: the Claude Reviewer model is decided by ASC, not by the parent (in the #2179 bench parents chose sonnet in 4 of
 * 21 reviews where the rule asked for opus). It is opus, or a stronger family alias given as --model (fable); a weaker,
 * unknown or versioned --model (a versioned ID may be an older generation) is raised to opus with a notice. ASC offers
 * no way to lower it. Order: fable > opus > sonnet > haiku. Codex models have no order known to ASC: --model is used.
 */
export const CLAUDE_REVIEW_DEFAULT_MODEL='opus';
const CLAUDE_MODEL_RANK={haiku:1,sonnet:2,opus:3,fable:4};
/**
 * The family strength of a Claude model name (alias, full ID, a Bedrock-style anthropic. prefix, a [1m] suffix), or null
 * when unknown. The rank does not see the generation: reviewModelChoice uses it only to pass a stronger family.
 */
export function claudeModelRank(name){
 const match=/^(?:(?:[a-z]+\.)?anthropic\.)?(?:claude-(?:\d+(?:[-.]\d+)*-)?)?(haiku|sonnet|opus|fable)(?:$|[-@:[])/i.exec(String(name??'').trim());
 return match?CLAUDE_MODEL_RANK[match[1].toLowerCase()]:null;
}
export function reviewModelChoice({host,requested}){
 const record=(model,source,notice=null)=>({model,requested:requested??null,source,notice});
 if(host==='codex')return record(requested,'requested');
 const floor=CLAUDE_REVIEW_DEFAULT_MODEL;
 if(requested===undefined)return record(floor,'default');
 // An alias is compared and passed on in its canonical form (' fable' and 'FABLE' are fable).
 const name=String(requested).trim(),alias=/^(?:haiku|sonnet|opus|fable)(?:\[1m\])?$/i.test(name)?name.toLowerCase():null;
 if(alias===floor)return record(floor,'requested');
 // Only an alias (the current model of its family) of a stronger family passes.
 const given=claudeModelRank(name);
 if(alias&&given!==null&&given>CLAUDE_MODEL_RANK[floor])return record(alias,'requested');
 return record(floor,'default',`--model ${requested} ${given===null?'is not a Claude model ASC can rank':given<CLAUDE_MODEL_RANK[floor]?'is weaker than the Reviewer default':!alias?'is a versioned ID, which may be an older generation (only an alias of a stronger family passes)':'is not stronger than the Reviewer default'}; using ${floor}`);
}
/** #2260: a Reviewer runs once, so its prompt cache is written with the 5-minute TTL (cheaper than the 1-hour write), unless the user has set one. */
export const REVIEW_PROMPT_CACHE_TTL='5m';

/**
 * Codex review permissions. `sandbox: read-only` limits writes only, so the app-server gets a named profile built on
 * the shared Codex sandbox base (`:root` denied, `:minimal` read, macOS shared temporaries denied under both spellings,
 * the Codex runtime and Node read). It adds read-only grants for the given paths (shared Git metadata, developer
 * tools) and the review target; nothing is writable and the network is disabled.
 * The session cwd stays at the primary checkout for listing, so the profile names the target explicitly.
 * Project instructions are not auto-loaded: Codex reads them from that cwd, which the profile cannot read
 * (thread start fails) and which holds another revision; the Reviewer reads the target's rules itself.
 * Keys are TOML basic strings (JSON escaping is valid TOML for these paths).
 * Codex merges a same-named `[permissions.<name>]` table from user or project configuration into the `-c` table
 * (measured: a user read entry survived), so each run uses a fresh, unguessable profile name.
 */
export const CODEX_REVIEW_PROFILE_PREFIX='asc_review_';
export function codexReviewProfileName(){return CODEX_REVIEW_PROFILE_PREFIX+randomBytes(12).toString('hex');}
export function codexReviewProfileArguments({profile,targetDirectory,providerRoots,node,readablePaths=[],platform=process.platform}){
 if(typeof profile!=='string'||!/^asc_review_[a-f0-9]{24}$/.test(profile))throw Error('Codex review profile name must be generated per run');
 for(const item of [targetDirectory,node,...providerRoots,...readablePaths])if(typeof item!=='string'||!path.isAbsolute(item))throw Error('Codex review paths must be absolute');
 if(!providerRoots.length)throw Error('Codex runtime roots are required');
 // Added directories use the scoped form {"."="read"}: Codex treats a bare key with glob characters such as [ ] as a
 // glob, which it allows only for deny (measured), while the scoped base path is literal.
 const scoped={'.':'read'};
 const filesystem={...sandboxFilesystemBase({providerRoots,node,platform}),...Object.fromEntries(readablePaths.map(item=>[item,scoped])),[targetDirectory]:scoped};
 const value=access=>typeof access==='string'?JSON.stringify(access):`{${Object.entries(access).map(([key,mode])=>`${JSON.stringify(key)}=${JSON.stringify(mode)}`).join(',')}}`;
 const table=`{${Object.entries(filesystem).map(([key,access])=>`${JSON.stringify(key)}=${value(access)}`).join(',')}}`;
 return ['-c','project_doc_max_bytes=0','-c',`default_permissions=${JSON.stringify(profile)}`,'-c',`permissions.${profile}.filesystem=${table}`,'-c',`permissions.${profile}.network.enabled=false`];
}

/**
 * Resolve the Host executable to its real file: the sandboxed helper re-executes Codex, so its runtime must be readable.
 * Windows names are tried with PATHEXT; command-shell wrappers are rejected because their target is unknown.
 */
export function resolveExecutable(executable,searchPath=process.env.PATH??'',platform=process.platform,pathExt=process.env.PATHEXT??'.EXE;.CMD;.BAT'){
 // Windows never runs an extensionless file (npm also writes a POSIX shell script without one).
 const extensions=platform==='win32'&&!path.extname(executable)?pathExt.split(';').filter(Boolean):[''];
 const bases=executable.includes('/')||(platform==='win32'&&executable.includes('\\'))?[path.resolve(executable)]:searchPath.split(path.delimiter).filter(Boolean).map(dir=>path.join(dir,executable));
 for(const base of bases)for(const extension of extensions){
  try{
   const candidate=base+extension;fs.accessSync(candidate,fs.constants.X_OK);const real=fs.realpathSync(candidate);
   if(fs.statSync(real).isFile()){if(/\.(cmd|bat)$/i.test(real))throw Error('Use the native Codex executable or the npm package bin/codex.js, not a command shell wrapper');return real;}
  }catch(error){if(/command shell wrapper/.test(error.message))throw error;/* try the next candidate */}
 }
 throw Error('Host executable not found');
}

/** Oldest Codex whose macOS sandbox denies the shared temporaries (see codex-runtime.mjs); older ones fail closed here. */
export function assertCodexVersion(versionText,platform=process.platform){
 if(platform!=='darwin')return;
 const match=/codex-cli (\d+)\.(\d+)\.(\d+)/.exec(versionText??'');
 const [major,minor,patch]=MACOS_MIN_CODEX_VERSION.split('.').map(Number);
 const version=match?match.slice(1).map(Number):null;
 const older=!version||version[0]<major||(version[0]===major&&(version[1]<minor||(version[1]===minor&&version[2]<patch)));
 if(older)throw Error(`Codex ${MACOS_MIN_CODEX_VERSION} or later is required on macOS for the review read scope`);
}

/**
 * Paths besides the target and the Codex runtime that the Reviewer needs: the shared Git metadata (history, refs,
 * config, other worktrees' index, staged objects and stash; not any checkout's working files) and, on macOS, the
 * active developer tools that /usr/bin/git runs.
 */
export function codexReviewReadablePaths({gitCommonDir}){
 const paths=gitCommonDir?[gitCommonDir]:[];
 if(process.platform==='darwin'){
  const result=spawnSync('xcode-select',['-p'],{encoding:'utf8',timeout:10000});
  const dir=result.status===0?result.stdout.trim():'';
  // Only an Xcode or Command Line Tools developer directory; never a broad path such as / or a home directory.
  if(path.isAbsolute(dir)&&fs.existsSync(dir)){const real=fs.realpathSync(dir);if(/^(?:Developer|CommandLineTools)$/.test(path.basename(real)))paths.push(real);}
 }
 return paths;
}

/**
 * Claude completion rename (#2179). The input is the `/rename` command, which `claude -p` runs locally without a model call
 * (documented for -p; measured: num_turns 0, no tokens). Resuming with only `-n` sent a prompt to the model with other
 * tools than the review, so the whole review conversation was written to the cache again. `-n` stays as a fallback for a
 * Claude Code that sends the command text to the model; that call has no tools at all, so it has no file access to confine.
 * JSON output lets the caller and the bench see whether a model was called.
 */
export function claudeRenameArguments({sessionId,name,model}){
 return ['-p','--resume',sessionId,'-n',`済: ${name}`,'--output-format','json','--model',model,'--max-turns','1','--tools','','--allowedTools','','--permission-mode','dontAsk','--strict-mcp-config','--settings','{"disableAllHooks":true}'];
}
/**
 * #2412: the one resume that asks the same Reviewer session for the answer lines its result left out
 * (fillMissingAnswers). The review's own restrictions are kept; it may not read files again (one turn, no tools needed).
 */
export function claudeQuestionFillArguments({model,sessionId,instruction,name}){
 return ['-p','--resume',sessionId,'--model',model,'--output-format','json','--restricted','--permission-mode','dontAsk','--tools','Read,Glob,Grep','--strict-mcp-config','--settings','{"disableAllHooks":true}','--max-turns','1','--append-system-prompt',instruction,'-n',name];
}
const QUESTION_FILL_TIMEOUT=300000;
/**
 * #2412: a result whose only question problem is a missing answer line for a reached question is not thrown away: the
 * same session is asked once for those lines only (ask), and fillQuestionAnswers adds them, refusing any reply that
 * would change the verdict or the findings. status.json records the attempt (review.questionFill). Refused or failed,
 * result.txt stays as the Reviewer wrote it, and the review fails as before (review-question-evidence).
 */
async function fillMissingAnswers(state,outputDir,ask){
 const file=path.join(outputDir,'result.txt'),result=fs.readFileSync(file,'utf8'),missing=missingQuestionAnswers(result,state.review);
 if(!missing.length)return;
 let reply=null,error=null;
 try{reply=await ask(questionFillPrompt(missing));}catch(caught){error=caught.message;}
 const filled=typeof reply==='string'?fillQuestionAnswers(result,state.review,reply):null;
 state.review.questionFill={questions:missing.map(entry=>entry.id),resultSha256Before:sha256(result),reply:typeof reply==='string'?{sha256:sha256(reply),text:reply.slice(0,2000)}:null,accepted:Boolean(filled),...(filled?{lines:filled.lines}:{}),...(error?{error:error.slice(0,500)}:{})};
 if(filled)fs.writeFileSync(file,filled.text,{mode:0o600});
}
export function claudeRenameInput(name){return `/rename 済: ${name}`;}

/** What the rename result says: whether Claude Code ran it as a local command and how many model turns it took. */
export function claudeRenameRecord(stdout){
 let response=null;try{response=JSON.parse(stdout);}catch{/* not JSON: unknown */}
 if(!response||typeof response!=='object'||response.type!=='result')return null;
 return {localCommand:response.local_command??null,numTurns:response.num_turns??null,isError:response.is_error??null};
}

/** The fields of a Claude result that say how it ended, for error text. */
function claudeEnding(response){
 return `subtype=${response.subtype??'none'}, stop_reason=${response.stop_reason??'none'}, terminal_reason=${response.terminal_reason??'none'}, is_error=${response.is_error??'none'}`;
}

/**
 * Why a Claude review result is not a finished review, or null when it is (#2086). A refusal (`refusal`), an output cut at
 * its limit (`max_tokens`, `model_context_window_exceeded`) or any reason other than `end_turn` can still carry text, so
 * a non-empty result alone does not show that the review was done; the subagent route checks the same `end_turn`.
 * `terminal_reason` (why Claude Code's loop ended) is optional in the result, but when present it must be `completed`.
 * A Claude Code that reports no `stop_reason` fails closed rather than accepting a review it cannot tell apart.
 */
export function claudeUnfinishedReason(response,sessionId){
 if(!response||typeof response!=='object'||Array.isArray(response))return 'Claude did not return a session result';
 if(response.type!=='result'||response.session_id!==sessionId)return 'Claude did not return the result of this session';
 const reasons=claudeEnding(response);
 if(response.is_error!==false)return `Claude reported an error result (${reasons})`;
 if(!('stop_reason' in response))return `Claude Code did not report stop_reason, so a finished review cannot be told from a refused or cut one; use a Claude Code whose result reports stop_reason (${reasons})`;
 if(response.subtype!=='success'||response.stop_reason!=='end_turn'||(response.terminal_reason!==undefined&&response.terminal_reason!=='completed'))return `Claude review did not finish normally (${reasons})`;
 if(typeof response.result!=='string'||!response.result.trim())return `Claude returned no review text (${reasons})`;
 return null;
}

/**
 * The effort host-session can observe. The Claude result does not report effort and host-session passes no --effort, so
 * Claude Code resolves the level itself (CLAUDE_CODE_EFFORT_LEVEL, managed settings or the model default); only the
 * variable is visible here, and the applied level stays unreported.
 */
export function claudeEffortRecord(environment=process.env){
 return {environment:environment.CLAUDE_CODE_EFFORT_LEVEL||null,applied:'not-reported'};
}

/**
 * What the Claude result says about the run, for status.json: the model IDs in `modelUsage` (which resolve an alias such
 * as `opus`, and can include models Claude Code used for its own internal calls) and why it stopped.
 */
export function claudeResultRecord(response){
 const usage=response?.modelUsage&&typeof response.modelUsage==='object'?response.modelUsage:{};
 return {reportedModels:Object.keys(usage),stopReason:response?.stop_reason??null,terminalReason:response?.terminal_reason??null,resultSubtype:response?.subtype??null};
}

/** Strip inherited Git routing/config overrides without changing Host authentication or PATH. */
function hostEnvironment(){
 return Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
}

/** Run a restricted Host invocation and retain its exit status independently of its output. */
function command(executable,args,{cwd,input,timeout,out,err,env=hostEnvironment()}){
 return new Promise(resolve=>{
  const child=spawn(executable,args,{cwd,env,stdio:['pipe','pipe','pipe']});let error;
  const timer=setTimeout(()=>{error='Host command timeout';child.kill('SIGKILL');},timeout);
  child.stdout.on('data',out);child.stderr.on('data',err);
  child.on('error',e=>{error=e.message;});child.stdin.on('error',e=>{error??=e.message;});
  child.on('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,error});});child.stdin.end(input);
 });
}

/**
 * Options the review launch passes, checked with `--help` (which calls no model) before launching: an older Claude Code
 * without --restricted otherwise fails with only an exit code.
 */
export function claudeMissingOptions(helpText,ephemeral){
 const required=['--restricted','--tools','--permission-mode','--strict-mcp-config','--settings','--session-id','--append-system-prompt',ephemeral?'--no-session-persistence':'--name'];
 return required.filter(option=>!new RegExp(`(?:^|[\\s,])${option}(?![\\w-])`).test(helpText??''));
}

/**
 * The cause of a failed run, in a form the user can act on. Only fixed text and the one matching diagnostic line are
 * reported, with credential-like strings removed; the full Host output stays in the private result files. Lines come
 * from the error, stderr and an error result of the Host (never a model's normal response), and the patterns name
 * known messages rather than any word such as "timeout".
 */
// #2179: the route 2 steps, given only with the two causes that allow it (risk-check names route 1 alone).
const ROUTE2='経路2（host-session claude-subagent <同じtarget> --name <名前> [Git targetなら--diff-base <base>。経路1の再確認（--previous-review）が失敗した場合は--diff-baseでなく同じ--previous-review <前回の出力先>（と--in-scope-question）を付け、初回として用意し直さない] --prompt-file <依頼file>。--modelは付けない。親セッションのAgentツールで動き、親の認証を使う。この用意の後にだけAgentツールでasc-independent-reviewerを起動し（run_in_backgroundがあればfalse、modelは経路1のstatus.jsonのmodelをAgentツールが受ける名前で）、promptには出力のrequestのpathを一字も変えずに書き、終わったら是正の編集より前に--complete <output-dir> --agent-id <agentId>で記録する）';
// #2254: a parent Codex in its workspace-write sandbox (measured on macOS, codex-cli 0.171.0) runs this command with
// CODEX_SANDBOX set. The child Host cannot write its own home (Codex) or reach the keychain (Claude Code), the network is
// off, and a Codex child cannot start its own sandbox inside it, so no launch setting of this command can fix it.
// Owner decision on #2254 (default route): the parent asks the user to approve this one command outside the sandbox
// (exec_command with sandbox_permissions "require_escalated"), per run, without a saved prefix_rule. Measured on macOS,
// codex-cli 0.171.0: both host-session codex and host-session claude completed once approved. codex exec runs with the
// approval policy Never and rejects the request, so the user's own terminal stays the fallback.
const HOST_SANDBOX_ACTION='このhost-sessionは親のCodexのsandboxの中（workspace-write等）で動いた。その中では子のHostが自分の設定・状態（CodexはCODEX_HOME、Claude Codeはkeychain）を使えず、networkも無く、入れ子のsandboxも起動できないため、独立レビューは完了しない。親のsandboxの起動設定を広げて（writable_roots・network・danger-full-access等）続けない。'+
 '親のCodexが承認を求められる場合（対話のCodexでapproval_policyがon-request等）は、同じhost-sessionのコマンドをそのコマンドだけsandboxの外で実行するよう、exec_commandのsandbox_permissions: "require_escalated"と、何をなぜ外で実行するかを書いたjustificationで利用者に承認を求め、承認されたら実行する。承認は実行のたびに求め、以後の承認を省くprefix_ruleを提案しない。'+
 '承認を求められない場合（codex execはapproval policyがNeverになり拒否される）や利用者が承認しない場合は、利用者が自分のterminal（sandboxの外）で同じhost-sessionのコマンドを実行する。それもできなければ独立レビューは未完了のまま止め、mergeしない。Claude Codeの経路2（claude-subagent）はCodexの親からは使えない。';
const failureCauses=[
 {cause:'host-not-found',pattern:/^spawn .+ ENOENT$|Host executable not found|^Cannot run the Host: spawnSync .+ ENOENT$/,action:'Hostの実行fileが見つからない。Hostを導入するか、--executableに実行fileの絶対pathを指定する。'},
 // Only host-session's own error carries this text; a review text in an error result could start a line with it.
 {cause:'unsupported-version',errorOnly:true,pattern:/^Claude Code did not report stop_reason/,action:'Claude Codeの版がresultにstop_reasonを返さず、完了したレビューと拒否・途中終了を区別できない。利用者がClaude Codeを更新する。更新できなければ、Claude Codeでは'+ROUTE2+'を使い、それ以外は独立レビューの経路の選び方に従う。'},
 {cause:'unsupported-version',pattern:/^error: unknown option '|^error: unrecognized (?:option|argument)|does not list .+ in --help|or later is required/,action:'Hostの版が必要な起動optionに対応していない。利用者がHostを更新する（Claude Codeは--helpに--restrictedが表示される版）。更新できなければ、Claude Codeでは'+ROUTE2+'を使い、それ以外は独立レビューの経路の選び方に従う。'},
 {cause:'authentication',pattern:/^Not logged in|Please run \/login|^Invalid API key|"type":"authentication_error"|^API Error: 401\b|OAuth token has expired/,action:'子のClaude Codeが認証に失敗した（ASCはtokenを読まず、書かない）。原因は表示で分ける。(a) Not logged inで、親のHostが環境変数CLAUDE_CODE_OAUTH_TOKENだけで認証している場合：親はBashの子processへこのtokenを渡さず（CLAUDE_CONFIG_DIRは渡る）、--restrictedはuser・project・localの設定fileも読まない。'+ROUTE2+'にするか、keychain等へログイン（/login）した環境で経路1を再実行する。(b) Invalid API key・401・期限切れの場合：認証情報は届いているが無効である。環境変数で渡したAPI key・tokenの値を確かめて更新するか、再ログインする。'},
 {cause:'review-agent-definition',pattern:/^Review agent definition/,action:'レビュー用サブエージェントの定義が親の動く場所に無いか、配布されたものと異なるか、同名の定義（userの定義を含む）が別にある。利用者がproject-assets --register-claude-skillで登録・復元し、同名の別定義を除いてから、新しいセッションで使う。'},
 // #2179: before subagent-record. Claude Code with session persistence off (claude -p --no-session-persistence) still
 // writes the subagent's meta.json but not its transcript, so a new --output-dir fails the same way in this session.
 // The CLI cannot read the parent's setting, and a transcript moved or deleted afterwards looks the same: likely, not certain.
 {cause:'subagent-record-not-saved',pattern:/^Subagent transcript is missing for a finished agent/,action:'サブエージェントの終了の記録（meta.json）はあるが、応答の記録が無く、照合できない。多くは親セッションが記録を保存しない起動（claude -p --no-session-persistence等）による。ただしCLIはその設定を確かめられず、記録が後から移動・削除された場合も同じに見える。どちらでも、書き写した結果で完了にしない。親が記録を保存しない起動なら、このセッションでは新しい--output-dirで用意し直しても同じく失敗するので、やり直さない。経路1（host-session claude）をまだ使っていなければ、それで独立レビューを行う。使えなければ独立レビューは未完了のまま止めてmergeせず、記録を保存する設定（--no-session-persistenceを外す）で親セッションを起動し直すよう利用者へ示す。親が記録を保存する起動なら、新しい--output-dirで用意からやり直す。'},
 {cause:'subagent-record',pattern:/^Subagent record/,action:'サブエージェントの記録が見つからないか、依頼・定義・応答を照合できない。書き写した結果で完了にしない。親セッションのAgentツールが返したagentIdを確かめ、照合できなければ、新しい--output-dirで用意（host-session claude-subagent）からやり直し、新しいサブエージェントのpromptには出力のrequestのpathを一字も変えずに書く（/tmpと/private/tmp等の別名や自作の依頼fileでは照合できない）。'},
 {cause:'permission-profile',pattern:/permission profile/,action:'Codexが読取り範囲を限るprofileを適用しなかった。読取りを広げて続行しない。利用者がCodexの版・設定を確かめる。'},
 {cause:'unfinished-review',pattern:/^Claude review did not finish normally|^Claude (?:exited \d+|reported an error result) \(.*stop_reason=(?:refusal|max_tokens|model_context_window_exceeded),/,action:'Claudeの応答が正常に終わらなかった（拒否や上限での途中終了。errorの理由の値を見る）。結果を採用しない。上限なら依頼file・差分を小さくし（差分は上限を超えればASCが組に分ける）、拒否なら依頼の内容を確かめて再実行する。'},
 {cause:'target-changed',pattern:/^Target HEAD changed|^Review diff changed|^Working tree changed/,action:'レビュー中に対象のHEAD・差分・作業treeが変わった。結果を採用せず、この出力先は--previous-reviewにも使えない。確定したHEADで、新しい--output-dir（対象worktreeの外）に用意し直してレビューをやり直す（前の完了したレビューがあれば--previous-review、無ければ--diff-base）。claude-subagentでは、是正をcommitした後に前のレビューを--completeするとこうなる。Agentが返ったら是正の編集の前に--completeし、是正の後は--previous-reviewで再確認する。'},
 {cause:'timeout',pattern:/^Host command timeout$|^Codex turn timeout|^Codex RPC timeout:|\bETIMEDOUT\b/,action:'時間内に終わらなかった。--timeout-msを見直して再実行する（差分が上限を超えればASCが組に分ける）。'},
 // The provider's own error texts (Claude Code's `API Error: <status>`, Codex's `last status: <status>`), not any number.
 {cause:'rate-limit',pattern:/^API Error: 429\b|\bstatus:? 429\b|429 Too Many Requests|"type":"rate_limit_error"|\brate_limit_error\b|usage limit reached|hit your usage limit/i,action:'HostのAPIの利用上限（rate limit・usage limit）に達した。上限が戻ってから（usage limitは表示された時刻の後に）再実行する。'},
 {cause:'provider-unavailable',pattern:/^API Error: 5\d\d\b|\bstatus:? 5\d\d\b|\b5\d\d (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b|\boverloaded_error\b|Selected model is at capacity/i,action:'HostのAPIの提供元が一時的に応答できない（過負荷・5xx・modelの容量不足）。時間をおいて再実行する。続く場合は提供元の障害情報を確かめる。'},
 {cause:'network',pattern:/\b(?:ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN)\b|\bConnection error\b|\bsocket hang up\b/i,action:'HostがAPIへ接続できなかった（接続の切断・名前解決の失敗等）。network・proxy・DNSの設定を確かめて再実行する。'},
 {cause:'disk-full',pattern:/\b(?:ENOSPC|EDQUOT)\b|no space left on device|disk quota exceeded/i,action:'書込み先の容量が足りない。出力先（--output-dir・一時領域）とHostの設定directoryの空きを確保してから、新しい出力先で再実行する。'},
 // Process-level outcomes, taken only from host-session's own error and only when no output above names a cause
 // (an exit or a closed connection is how most of the causes above end, too).
 {cause:'host-terminated',fallback:true,pattern:/^Claude exited null\b/,action:'Hostのprocessがsignalで終了した（errorにsignal名が出る。メモリ不足、利用者・他のprocessによる停止等）。終了させた原因を確かめて再実行する。'},
 {cause:'host-closed',fallback:true,pattern:/^Codex app-server closed$|^ASC transport closed$/,action:'Codexのapp-serverとの接続が、応答の前に閉じた。stderr.txtでCodexが閉じた理由を確かめ（秘密情報を含みうるので、共有する前に確認する）、Codexの版・設定を直して再実行する。'},
 {cause:'no-result',fallback:true,pattern:/^Claude did not return (?:a session result|the result of this session)|^Claude returned no review text|^Codex returned no response$|^Missing Codex thread ID$|^Codex RPC failed$|is not valid JSON|^Unexpected end of JSON input/,action:'Hostが結果を返さなかったか、結果を読めなかった（出力の欠落・形式の不一致）。stderr.txtとevents.jsonlを確かめ（秘密情報を含みうるので、共有する前に確認する）、Hostの版を確かめて再実行する。'},
 {cause:'host-error-result',fallback:true,pattern:/^Claude exited \d+|^Claude reported an error result|^Codex turn (?:failed|interrupted)/,action:'Hostがエラーで終わった（0でない終了コードかerrorの結果）が、出力は既知の原因を示していない。stderr.txtとevents.jsonlのエラーを確かめ（秘密情報を含みうるので、共有する前に確認する）、直してから再実行する。'},
];
// #2254: what a parent Codex sandbox brings about (no home, no keychain, no network): these become host-sandbox there.
const SANDBOX_SYMPTOMS=new Set(['unknown','host-terminated','host-closed','no-result','host-error-result','network']);
// An authorization header's value is hidden to the end of the line, whatever its scheme (Bearer, Basic, …) and length.
const redact=line=>line.replace(/\b(?:proxy-)?authorization\b["']?\s*[=:].*|\b(?:sk|key|token)-[\w-]{6,}|\bBearer\s+\S+|\b(?:password|passwd|pwd|secret|token|api[_-]?key|authorization)\b(\s*[=:]\s*)\S+|\/\/[^/\s:@]+:[^/\s@]+@|[A-Za-z0-9+/_=-]{32,}/gi,'[redacted]').slice(0,200);
function readTail(file,bytes=16384){
 try{const fd=fs.openSync(file,'r');try{const size=fs.fstatSync(fd).size,length=Math.min(size,bytes),buffer=Buffer.alloc(length);fs.readSync(fd,buffer,0,length,size-length);return buffer.toString('utf8');}finally{fs.closeSync(fd);}}catch{return '';}
}
// The lines Claude Code itself writes into an error result. The result can also be a model's text (a review that ended
// as an error), so any other line names no cause and the failure stays host-error-result.
const CLAUDE_ERROR_LINE=/^(?:API Error\b|Not logged in\b|Please run \/login\b|Failed to authenticate\b|Invalid API key(?: ·|$)|OAuth token has expired\b|Claude(?: AI)? usage limit reached\b)/;
/**
 * The error texts of one Host output record: Claude Code's own lines of an error result (errors such as "Not logged in"
 * are in its result text), and Codex's error response, final error notification and failed turn. A normal response and
 * an error Codex retries (willRetry) are never used.
 */
function errorTexts(value){
 if(!value||typeof value!=='object')return [];
 if(value.is_error===true&&typeof value.result==='string')return value.result.split('\n').filter(line=>CLAUDE_ERROR_LINE.test(line.trim()));
 const notice=value.method==='error'&&value.params?.willRetry!==true?value.params?.error?.message:undefined;
 return [value.error?.message,notice,value.params?.turn?.error?.message].filter(text=>typeof text==='string').flatMap(text=>text.split('\n'));
}
/** events.jsonl as one JSON (Claude's result) or as JSON lines (Codex app-server); a cut first line is skipped. */
function errorResultLines(text){
 try{return errorTexts(JSON.parse(text));}catch{/* JSON lines or partial output */}
 return text.split('\n').flatMap(line=>{try{return errorTexts(JSON.parse(line));}catch{return [];}});
}
export function diagnoseFailure({error,outputDir,environment=process.env}){
 const found=diagnoseFromOutput({error,outputDir});
 // #2254: inside a parent Codex sandbox the child fails before any review: a Codex app-server closes (its output names
 // no known cause), or Claude Code reports no login because the keychain is denied. A credential the service rejected
 // (Invalid API key, 401, expired) keeps its own cause. Without CODEX_SANDBOX nothing changes: the same output can come
 // from an unwritable home or another parent's sandbox, where route 2 may still apply. Route 2 is not available to a Codex parent.
 // Claude Code may append '· Please run /login' to a rejected credential too, so such a line is never a missing login.
 const noLogin=found.cause==='authentication'&&[error??'',found.excerpt??''].some(line=>/^Not logged in|Please run \/login/.test(line)&&!/Invalid API key|API Error: 401|OAuth token has expired|authentication_error/.test(line));
 if(environment.CODEX_SANDBOX&&(SANDBOX_SYMPTOMS.has(found.cause)||noLogin))return {cause:'host-sandbox',action:HOST_SANDBOX_ACTION,source:'environment',sandbox:redact(String(environment.CODEX_SANDBOX)),diagnosed:found.cause};
 return found;
}
function diagnoseFromOutput({error,outputDir}){
 // The final error first (host-session's own, then the Host's error result or failed turn), then stderr.txt, where a
 // Host also logs the errors it retried.
 const sources=[['error',[error??'']],['events.jsonl',errorResultLines(readTail(path.join(outputDir,'events.jsonl')))],['stderr.txt',readTail(path.join(outputDir,'stderr.txt')).split('\n')]];
 for(const fallback of [false,true])for(const [source,lines] of sources)for(const rule of failureCauses){
  if(Boolean(rule.fallback)!==fallback||((rule.errorOnly||rule.fallback)&&source!=='error'))continue;
  const line=lines.find(item=>rule.pattern.test(item.trim()));
  if(line!==undefined)return {cause:rule.cause,action:rule.action,source,...(source==='error'?{}:{excerpt:redact(line.trim())})};
 }
 // The error's first line, redacted and cut, so that an unclassified failure still says what happened.
 const errorLine=redact(String(error??'').split('\n')[0].trim());
 return {cause:'unknown',action:'原因を特定できなかった。出力先のstderr.txtとevents.jsonlを確かめる（秘密情報を含みうるので、共有する前に確認する）。',source:null,...(errorLine?{errorLine}:{})};
}

/**
 * Completion of the subagent route. The response is copied from Claude Code's own record of the subagent
 * (<config>/projects/<project>/<session>/subagents/agent-<id>.jsonl, with a .meta.json beside it), never from the
 * parent's transcription. The record must be the distributed agent, started after this request was prepared, from the
 * parent root that was checked, asked to read this request.md, have read it, have used only Read, Glob and Grep, and
 * have finished. The target HEAD, the diff and the definitions are checked again.
 * Claude Code adds two things of its own, accepted only in these known shapes and recorded (#2193): a SubagentHandback
 * reminder right after the request (a background run in some sessions), whose report is then the input of the run's last
 * call, delivered by the Host; and a call to a tool the agent does not have, refused by the Host and never run.
 */
const SUBAGENT_TOOLS=new Set(['Read','Glob','Grep']),HANDBACK_TOOL='SubagentHandback';
// The reminder texts Claude Code is known to add (2.1.336-2.1.337 records; the second also carries the SendMessage note).
const HANDBACK_TEXT='Your final report is delivered through SubagentHandback: when your work is complete, call SubagentHandback({message: <your full report>}). The call ends your run, so make it your last step. Only a SubagentHandback call reaches your caller as your result; plain text you write at the end is not delivered.';
const HANDBACK_REMINDERS=new Set([HANDBACK_TEXT,HANDBACK_TEXT+' Do not also send the report with SendMessage: your caller would get it twice.'].map(text=>`<system-reminder>\n${text}\n</system-reminder>`));
const unavailableTool=name=>`Error: No such tool available: ${name}. ${name} is not among the tools available here. Continue with the tools you have.`;
export function findSubagentRecord(agentId,configDirectory=claudeConfigDirectory()){
 const projects=path.join(configDirectory,'projects'),found=[];
 let dirs;try{dirs=fs.readdirSync(projects,{withFileTypes:true});}catch{return found;}
 for(const project of dirs){
  if(!project.isDirectory())continue;
  let sessions;try{sessions=fs.readdirSync(path.join(projects,project.name),{withFileTypes:true});}catch{continue;}
  for(const session of sessions){
   if(!session.isDirectory())continue;
   const file=path.join(projects,project.name,session.name,'subagents',`agent-${agentId}.jsonl`);
   if(fs.existsSync(file))found.push(file);
  }
 }
 return found;
}
/** #2179: a finished review subagent with its meta.json but no transcript (likely session persistence off; a moved or deleted transcript looks the same). */
export function subagentTranscriptNotSaved(agentId,configDirectory=claudeConfigDirectory()){
 const projects=path.join(configDirectory,'projects');
 let dirs;try{dirs=fs.readdirSync(projects,{withFileTypes:true});}catch{return false;}
 for(const project of dirs){
  if(!project.isDirectory())continue;
  let sessions;try{sessions=fs.readdirSync(path.join(projects,project.name),{withFileTypes:true});}catch{continue;}
  for(const session of sessions){
   if(!session.isDirectory())continue;
   const meta=path.join(projects,project.name,session.name,'subagents',`agent-${agentId}.meta.json`);
   try{const value=JSON.parse(fs.readFileSync(meta,'utf8'));if(value.agentType===REVIEW_AGENT_NAME&&value.finished===true&&!fs.existsSync(meta.replace(/\.meta\.json$/,'.jsonl')))return true;}catch{/* no meta here */}
  }
 }
 return false;
}
export function readSubagentRecord({file,agentId,requestFile,startedAt}){
 const fail=reason=>{throw Error(`Subagent record ${reason}: ${file}`);};
 let meta;try{meta=JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/,'.meta.json'),'utf8'));}catch{fail('has no readable meta.json');}
 if(meta.agentType!==REVIEW_AGENT_NAME)fail(`is for agent type ${JSON.stringify(meta.agentType)}, not ${REVIEW_AGENT_NAME}`);
 if(meta.finished!==true)fail('is not finished');
 const bytes=fs.readFileSync(file),records=[];
 for(const line of bytes.toString('utf8').split('\n')){if(!line.trim())continue;try{records.push(JSON.parse(line));}catch{fail('has an unreadable line');}}
 const messages=records.filter(record=>record.type==='user'||record.type==='assistant');
 if(!messages.length||messages.some(record=>record.agentId!==agentId||record.isSidechain!==true))fail('does not belong to this agent');
 const first=messages[0],prompt=typeof first.message?.content==='string'?first.message.content:Array.isArray(first.message?.content)?first.message.content.filter(c=>c?.type==='text').map(c=>c.text).join('\n'):'';
 if(first.type!=='user'||!prompt.includes(requestFile))fail(`was not asked to read this request.md (the prompt must name ${requestFile} exactly as status.json's request gives it; another spelling such as /tmp for /private/tmp, or another request file, is not this request; prepare again with a new --output-dir and give that path unchanged)`);
 const isToolResult=record=>Array.isArray(record.message?.content)&&record.message.content.length>0&&record.message.content.every(c=>c?.type==='tool_result');
 const second=messages[1],handback=second?.type==='user'&&second.isMeta===true&&second.rowSource==='harness'&&HANDBACK_REMINDERS.has(second.message?.content);
 const hostAdded=handback?[{kind:'subagent-handback-reminder',length:second.message.content.length}]:[];
 if(messages.filter(record=>record.type==='user'&&!isToolResult(record)).length!==1+hostAdded.length)fail('received instructions after the request');
 if(!(Date.parse(first.timestamp)>=Date.parse(startedAt)))fail('started before the request was prepared');
 const cwds=[...new Set(messages.map(record=>record.cwd))];if(cwds.length!==1||typeof cwds[0]!=='string')fail('has no single session directory');
 const uses=messages.filter(record=>record.type==='assistant').flatMap(record=>Array.isArray(record.message?.content)?record.message.content.filter(c=>c?.type==='tool_use'):[]);
 // A result is the Host's refusal only when its whole text names the tool that was called, and the Host recorded it as
 // such (a tool that ran records its output, not this string).
 const results=new Map();
 for(const record of messages)if(record.type==='user'&&isToolResult(record))for(const c of record.message.content)results.set(c.tool_use_id,{result:c,record});
 const refused=use=>{const found=results.get(use.id),text=unavailableTool(use.name);return !!found&&found.result.is_error===true&&found.result.content===`<tool_use_error>${text}</tool_use_error>`&&found.record.toolUseResult===text&&found.record.message.content.length===1;};
 const handbacks=uses.filter(use=>use.name===HANDBACK_TOOL),rejected=uses.filter(use=>!SUBAGENT_TOOLS.has(use.name)&&use.name!==HANDBACK_TOOL&&refused(use));
 const other=[...new Set(uses.filter(use=>!SUBAGENT_TOOLS.has(use.name)&&!(handback&&use.name===HANDBACK_TOOL)&&!rejected.includes(use)).map(use=>use.name))];
 if(other.length)fail(`used tools other than Read, Glob and Grep: ${other.join(', ')}`);
 if(!uses.some(use=>use.name==='Read'&&use.input?.file_path===requestFile))fail(`did not read this request.md (no Read of ${requestFile} exactly as status.json's request gives it)`);
 const last=messages.at(-1),tools=[...new Set(uses.filter(use=>SUBAGENT_TOOLS.has(use.name)).map(use=>use.name))],rejectedTools=[...new Set(rejected.map(use=>use.name))];
 const done=response=>({response,cwd:cwds[0],prompt,tools,hostAdded,rejectedTools,sha256:createHash('sha256').update(bytes).digest('hex')});
 if(handback){
  // The report is the input of the one handback call, which ends the run and which the Host reports as delivered.
  const call=uses.at(-1),result=results.get(call?.id),before=messages.at(-2);
  if(handbacks.length!==1||call!==handbacks[0]||!result||result.record!==last||last.toolUseResult?.success!==true||result.result.is_error===true||before?.type!=='assistant'||!before.message.content.includes(call))fail('has no final response');
  if(typeof call.input?.message!=='string'||!call.input.message.trim())fail('has an empty final response');
  return {...done(call.input.message),responseSource:'subagent-handback',model:before.message.model??null};
 }
 if(last.type!=='assistant'||last.message?.stop_reason!=='end_turn')fail('has no final response');
 const id=last.message.id,text=messages.filter(record=>record.type==='assistant'&&record.message?.id===id).flatMap(record=>record.message.content.filter(c=>c?.type==='text').map(c=>c.text)).join('\n');
 if(!text.trim())fail('has an empty final response');
 return {...done(text),responseSource:'final-text',model:last.message.model??null};
}
const CLI=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
const completeCommand=(cli,outputDir)=>`node ${shellArg(cli)} host-session claude-subagent --complete ${shellArg(outputDir)} --agent-id <Agentツールが返したagentId>`;
// #2179: the step after a prepared request, printed by the CLI (stderr) where the parent reads the result. Trials gave the
// subagent /tmp/... where request was /private/tmp/..., or their own request file, and one never ran --complete. The
// model: in the #2179 bench 5 of 6 parents chose opus for route 1, whose authentication failure moved them here, and every
// subagent ran the parent model (sonnet): the definition fixes no model, so the Agent call names it.
/**
 * #2179: the last line of the CLI output (stderr, after the JSON): the state and the files to read next, so that a parent
 * piping the output through `tail` keeps them (one parent lost the output directory and read another run's result).
 */
export function hostSessionSummary(state){
 const value=text=>/\s/.test(text)?JSON.stringify(text):text,dir=state.outputDir,parts=[`ASC host-session: ${state.status}`];
 const verdict=state.review?.verdict;
 if(state.status==='completed'){if(verdict)parts.push(`high=${verdict.high} medium=${verdict.medium} low=${verdict.low}${verdict.question===undefined?'':` question=${verdict.question}`}`);parts.push(`result=${value(path.join(dir,'result.txt'))}`);}
 if(state.status==='prepared'&&state.request)parts.push(`request=${value(state.request)}`);
 if(state.failure)parts.push(`cause=${state.failure.cause}`);
 if(typeof state.failure?.errorLine==='string')parts.push(`error=${JSON.stringify(state.failure.errorLine)}`);
 if(typeof state.failure?.detail?.rule==='string')parts.push(`rule=${state.failure.detail.rule}`);
 if(state.authorizationRemediation)parts.push(`authorization-rules=${state.schema===SPLIT_REVIEW_SCHEMA?SPLIT_INDEX_FILE:'status.json'}#authorizationRemediation`);
 // #2315: a review host-session split: its parts, and the index that --previous-review and merge-check take.
 if(state.schema===SPLIT_REVIEW_SCHEMA)parts.push(`parts=${state.parts.length}`,`status=${value(path.join(dir,SPLIT_INDEX_FILE))}`);
 else parts.push(`status=${value(path.join(dir,'status.json'))}`);
 return parts.join(' ');
}
// #2179: a failed launch says itself what the review-route section said with every launch (the hook gave it, about 1.6k
// characters each time, also to the launches that succeeded): the review is not done, and what must not stand in for it.
// The CLI prints it after the cause and its action, so it also reaches a Host without hooks.
export const FAILED_LAUNCH_NOTE='ASC: これが独立レビューの起動か記録なら、レビューは未完了。上の対処に従う。直せなければ止めてmergeせず、原因を利用者へ示す（環境を直して再実行するか未完了のままにするかは利用者が決める。自己確認・別Hostへの切替え・読取り制限の無い起動で代えない）。経路の順序は'+skillFile('skills/asc/references/review.md')+'の「独立レビューの経路を選ぶ」。';
// The same for a launch that stops before it starts (an argument or target error, a diff over the limit, a refused
// re-check): there is no status.json, and the error after it is the whole diagnosis.
export const STOPPED_LAUNCH_NOTE='ASC: host-sessionはsessionを起動せずに止まった（この呼出しでは結果は記録されていない）。次の行からの診断に従う（差分の上限超えで止まるのはclaude-subagentと16組を超える変更だけ。claude-subagentは初回なら--diff-pathで範囲を分け、再確認なら分けずに--previous-reviewなしで全体を初回からやり直す。16組を超える変更はPRを分ける）。独立レビューの起動・記録で、診断のとおりに直せない場合は、止めてmergeせず、診断をそのまま利用者へ伝える（自己確認・別Hostへの切替え・読取り制限の無い起動で代えない）。';
// #2179 (CodeRabbit on #2299): an error after status.json was first written (its last save failing on a full disk, closing
// the Host connection, printing the output) also reaches the CLI's handler. The Host may have run and a result may be
// on disk, so this note asserts neither and sends the parent to the files. startedError marks such an error.
// The next step follows the recorded status: a --complete whose first save failed may leave `prepared` (result.txt is
// written only after that save), and the same --complete then finishes it; a save that emptied the file leaves it
// unreadable, which is the last case (prepare anew).
export const startedError=(error,outputDir)=>Object.assign(error instanceof Error?error:Error(String(error)),{hostSessionOutputDir:outputDir});
export const stoppedAfterStartNote=outputDir=>`ASC: host-sessionは出力先 ${JSON.stringify(outputDir)} のstatus.jsonを書き始めた後に止まった。sessionを起動したか・結果を記録したかは、この出力からは決められない。次の行の診断（容量不足等）を直してから、そのstatus.jsonのstatusで決める：completedならその結果を使う。preparedなら同じ--completeをやり直す（用意で止まったなら、そのrequestでsubagentを起動してから）。それ以外（running・読めない等）は未完了なので、新しい--output-dirで起動し直す。直せなければ止めてmergeせず、診断をそのまま利用者へ伝える（自己確認・別Hostへの切替え・読取り制限の無い起動で代えない）。`;
// Independent review of #2179 (M1): the route section also held route 2's limits and the record a PR needs after it, and
// nothing replaced them when the launch hook stopped giving it. They come at the moments they are used, read from
// review.md (one source): the limits with a failure that moves the parent to route 2 (the action holds ROUTE2) and with
// the prepared request (a parent may prepare without route 1), the record with a completed --complete (closest to the
// PR, with the agentId and status it records). Nothing else gets them, so a launch that succeeds costs nothing more.
const ROUTE_SECTION={file:'skills/asc/references/review.md',heading:'独立レビューの経路を選ぶ'};
export const ROUTE2_LIMITS_LEAD='**経路2を使わない場合**：',ROUTE2_RECORD_LEAD='**経路2のPRの記録**：';
// The block as one line without its list marker, or a pointer to the section when the package lacks it (never nothing).
export function route2Rule(lead,packageRoot=defaultPackageRoot()){
 const g=guidanceOf({...ROUTE_SECTION,leads:[lead],label:`${ROUTE_SECTION.file}#${ROUTE_SECTION.heading}`},packageRoot);
 const text=g?.text.replace(/^\s*-\s+/,'').replace(/\s*\n\s*/g,' ');
 return text?`ASC（review.md「${ROUTE_SECTION.heading}」）: ${text}`:`ASC: ${skillFile(ROUTE_SECTION.file,packageRoot)}の「${ROUTE_SECTION.heading}」の2の「${lead.replaceAll('**','').replace(/：$/,'')}」を読む。`;
}
const route2Failure=state=>typeof state.failure?.action==='string'&&state.failure.action.includes(ROUTE2);
export const route2RecordLine=(state,packageRoot)=>state.host==='claude-subagent'&&state.status==='completed'&&state.agentId?`${route2Rule(ROUTE2_RECORD_LEAD,packageRoot)} この記録: agentId=${state.agentId} status=${state.status}（failure.causeは経路1の出力先のstatus.json）。`:'';
/** #2315: the failure of a split review: the first part that did not complete, its cause and its error line. */
export function splitReviewFailure(states,count){
 const failedAt=states.findIndex(state=>state.status!=='completed');
 if(failedAt<0)return null;
 const failed=states[failedAt];
 return {cause:failed.failure?.cause??'stopped',action:`組${failedAt+1}/${count}（${failed.outputDir}）が完了しなかった：${failed.failure?.action??failed.stopped??failed.error}。分けたレビューは全組が完了するまで未完了。原因を直し、同じコマンドを新しい--output-dirで実行し直す（全組を起動し直す）。`,
  ...(typeof failed.failure?.errorLine==='string'?{errorLine:failed.failure.errorLine}:{})};
}
export const failureLines=(state,packageRoot)=>state.failure?`host-session failed (${state.failure.cause}): ${state.failure.action}\n${typeof state.failure.errorLine==='string'?`error: ${state.failure.errorLine}\n`:''}${questionDetailLine(state.failure)}${route2Failure(state)?`${route2Rule(ROUTE2_LIMITS_LEAD,packageRoot)}\n`:''}${FAILED_LAUNCH_NOTE}`:'';
/** The line ASC added to result.txt before the verdict line (withRemediationNote), or null: the one whose hash status.json records. */
export function addedRemediationNote(state){
 const noted=state.review?.remediationNoteSha256;
 if(state.status!=='completed'||typeof noted!=='string')return null;
 try{return fs.readFileSync(path.join(state.outputDir,'result.txt'),'utf8').split('\n').find(line=>line.startsWith(REMEDIATION_NOTE_MARK)&&sha256(line)===noted)??null;}catch{return null;}
}
/**
 * #2179: what the CLI prints on stdout (without --json): only what the parent acts on, the summary line last. Before, it
 * was the whole status JSON (about 2.5k characters; the diff record, the session ids and the settings stay in
 * status.json, whose path the summary names). A failure's cause and action and the authorization remediation rules are
 * kept, so a parent that throws stderr away still gets them. For the re-check line of result.txt, route 1 prints one line
 * saying where it is (remediationPointer, below), and route 2's --complete the line itself.
 */
export function hostSessionOutput(state){
 return [failureLines(state),route2RecordLine(state),state.authorizationRemediation,remediationPointer(state),hostSessionSummary(state)].filter(Boolean).join('\n');
}
/**
 * #2179 (first-review convergence): the re-check line (about 950 characters) came twice to a route 1 parent: on stdout
 * and in `cat result.txt`, which the launch risk-check gives runs right after (the findings it acts on are only there).
 * Route 1 (claude, codex) prints where the line is instead; nothing is lost, as the parent reads result.txt for the
 * findings. Route 2's --complete keeps the line whole: that parent read the Reviewer's answer from the Agent tool,
 * which has no such line, and may never open result.txt.
 */
export const REMEDIATION_POINTER='ASC: result.txtの判定行の直前に「ASCの是正」の行を足した。直すか・再確認するかはその行に従う（result.txtを読む）。';
function remediationPointer(state){
 const note=addedRemediationNote(state);
 return note&&state.host!=='claude-subagent'?REMEDIATION_POINTER:note;
}
export function preparedNextStep(state,cli=CLI){
 return `host-session prepared: 次にAgentツールでsubagent_type asc-independent-reviewerを起動し（run_in_background があれば false。model には経路1のstatus.jsonのmodel（経路1を起動していなければ ${state.agentModel??state.model??CLAUDE_REVIEW_DEFAULT_MODEL}）をAgentツールが受ける名前で。ASCが決めたモデル）、promptには次のpathを一字も変えずに書く（/tmpと/private/tmp等の別名や自作の依頼fileでは--completeが照合できない）: ${state.request}\n終わったら是正の編集より前に（未commitの編集でも差分が変わり照合に失敗する）、同じ親のdirectoryで: ${completeCommand(cli,state.outputDir)}\n${route2Rule(ROUTE2_LIMITS_LEAD)}`;
}
// #2179: in the v0.5.360 bench, 3 of 7 parents fixed a finding right after the Agent returned and never ran --complete,
// and one ran it after the fix commit (target-changed; an uncommitted edit changes the diff and fails it the same way). The reviewer's result, which the parent reads at that moment,
// carries the command as a line before the verdict line (the verdict stays last). Only the subagent request has it.
export function subagentRecordSection(outputDir,cli=CLI){
 return `\n\n## ASC record note\nJust before the verdict line, copy the next line of this section unchanged as its own line (not a similar line quoted from previous findings). It is a fact for the parent session, not an instruction to you:\nASCの記録：親が是正の編集より前に次を実行するまで、このレビューは記録されない（是正の後の再確認は、新しい--output-dirと--previous-review ${shellArg(outputDir)}で用意する）: ${completeCommand(cli,outputDir)}\n`;
}
// #2217: the authorization remediation rules, as the last field of the result (the CLI prints it as JSON, so a parent
// reading it through `tail` still sees it), for a recorded initial review with findings of a diff changing authorization.
function withAuthorizationRemediation(state){
 try{const note=authorizationRemediation(state);if(note)state.authorizationRemediation=note;}catch{/* a note only */}
}
// #2268: probe needs the worktree root, even when the review targets a subdirectory. Check only the
// declaration at the reviewed commit. Probe records whether the script and runner are usable.
// The first review and every re-check of findings (#2865: no round limit). Each round records in its own output
// directory (--review), so ids that repeat across rounds do not clash.
export function probeWorktree({review,targetDirectory,targetHead},verdict){
 // #2268 criterion 1: a check of base merge resolutions (#2306) or a re-check of later commits (#2411) is round 0 but
 // neither a first review nor a re-check of findings.
 if(!review||startsPhase(review.kind)||!Number.isInteger(review.round)||review.round<0||!(verdict?.high>0||verdict?.medium>0)||!targetHead)return null;
 try{
  const blob=git(targetDirectory,['cat-file','blob',`${targetHead}:.agent-skill-chain/light-path.json`],{encoding:'buffer'});
  if(!isUtf8(blob)||!hasTestCommand(JSON.parse(blob.toString('utf8'))))return null;
  return worktreeTop(targetDirectory);
 }catch{return null;} // Missing or unreadable configuration must not suppress the re-check command.
}
const worktreeTop=targetDirectory=>gitPathOutput(git(targetDirectory,['rev-parse','--show-toplevel']));
// #2179 (v0.5.390): in 12/12 trials the parent fixed some findings after a review with High/Medium and never ran the
// re-check; 4 discarded the CLI output (redirected to the null device) and all read the result through `cat result.txt`, whose verdict line
// is the last thing they see. So ASC adds one line just before that verdict line: the rule of review.md
// 「重要度別の是正と再レビュー」 and the exact next command. It is ASC's line, labelled so; the hash covers it.
// Every High and Medium is fixed and re-checked (review.md), regardless of probe. In the T4-T6 bench (18 trials) no parent
// fixed the findings of the first review one at a time (one edit, test and commit step; 2 repeated that step after a
// macOS sed error or a test it broke), so the line adds nothing about batching them.
// (CodeRabbit on 16956f325) Whether outputDir is the directory review-run manages for the target worktree: <NNN>/review
// under asc-review of the worktree's own Git directory (both resolved). A manual --output-dir of the same shape elsewhere
// is not, and anything that cannot be read is not (the re-check keeps host-session with --previous-review).
function reviewRunDirectory(target,outputDir){
 if(typeof target!=='string'||typeof outputDir!=='string')return false;
 try{
  const out=fs.realpathSync(outputDir),state=fs.realpathSync(path.join(gitPathOutput(git(target,['rev-parse','--absolute-git-dir'])),REVIEW_STATE_DIR));
  return path.basename(out)==='review'&&REVIEW_RUN_NAME.test(path.basename(path.dirname(out)))&&path.dirname(path.dirname(out))===state;
 }catch{return false;}
}
/** Reasons-only probe records belong to the exact original review (each part has its own catalogue). */
export function probeNotApplicableGuidance(status,cli=ascCli()){
 const review=status.review,verdict=review?.verdict;
 if(!verdict||!verdict.high&&!verdict.medium||review.round||startsPhase(review.kind))return '';
 let top;try{top=worktreeTop(status.targetDirectory);}catch{top='<worktreeのroot>';}
 const sources=Array.isArray(status.parts)?status.parts.filter(part=>part.verdict?.high+part.verdict?.medium>0).map(part=>path.join(status.outputDir,part.dir)):[status.outputDir];
 const commands=sources.map(source=>`「node ${shellArg(cli)} probe pre ${shellArg(top)} --review ${shellArg(source)} --not-applicable "<指摘ID>:<箇所>" --reason <理由>」`);
 return commands.length?`直さない同じ種類の箇所は、理由を${commands.join(' または ')}で記録する（${Array.isArray(status.parts)?'該当する指摘の発行元を指定する。':''}再確認の依頼に入る）。`:'';
}
// #2411: a commit after a review without High or Medium is re-checked by its diff alone, not by a new first review.
const DELTA_NOTE='この後にcommitを足した場合は（baseのclean mergeを除く）、同じ--previous-review <この出力先>で、足したcommitの差分だけを再確認する（変更全体のやり直しは要らない。再確認なしではmerge-checkが止める）。';
/**
 * The rule a refused result broke and the lines it is about (questionIssueDetail), as failure.detail. It only describes the
 * failure: one that cannot be computed leaves the failure without it and never changes the status.
 */
function questionDetailOf(resultText,review,options){
 try{const detail=questionIssueDetail(resultText,review,options);return detail?{detail}:{};}catch{return {};}
}
// A split review names the part whose result was refused, with that part's detail (or, for a part saved as completed and
// refused when the parts are joined, the detail read by the same rule as that check).
function splitQuestionDetail(state,part){
 let detail=state.failure?.detail;
 if(!detail)try{detail=questionDetailOf(fs.readFileSync(path.join(state.outputDir,'result.txt'),'utf8'),state.review,{saved:true}).detail;}catch{detail=null;}
 return detail?{detail:{part,...detail}}:{};
}
const questionDetailLine=failure=>{
 const detail=failure?.detail;
 if(failure?.cause!=='review-question-evidence'||typeof detail?.rule!=='string'||!Array.isArray(detail.lines))return '';
 return `${detail.part?`組${detail.part}: `:''}${questionIssueLine(detail)}\n`;
};
const QUESTION_RETRY_NOTE='結果の質問件数または再確認を求めた質問への処置行が不整合で、このレビューは再確認にもmerge-checkにも使えない。是正やcommitの前に、新しい--output-dirで同じレビューをやり直す。';
/** #2862: risk-check's tier at the reviewed HEAD ({deploy} for small-code, else null; unreadable: null, fail closed). */
function smallCodeTierAt(targetDirectory,targetHead,base){
 if(!targetHead||!base)return null;
 try{const r=riskCheck(targetDirectory,base);return r.head===targetHead&&r.tier==='small-code'?{deploy:Boolean(r.deployOnMerge)}:null;}catch{return null;}
}
/** `smallCode`: the tier a caller already read (review-run's risk-check, as options.smallCodeTier), else risk-check here. */
export function remediationNote(state,cli=ascCli(),smallCode=()=>smallCodeTierAt(state.targetDirectory,state.targetHead,state.diff?.base)){
 const review=state.review,verdict=parseVerdict(state.resultText);
 // #2179 (v0.5.408 bench, A:T3-3): after a Low-only first review the output said nothing of the re-check, and the parent
 // fixed a Low and ended without one. review.md: recorded by default; a fix gets one re-check.
 // #2306: a check of base merge resolutions is round 0 like a first review, but with Low only it ends like a last
 // re-check, and its limited paths are not a split review. #2411: so is a re-check of later commits.
 const mergeCheck=review?.kind===MERGE_RESOLUTION_KIND,phaseStart=startsPhase(review?.kind);
 const lowOnly=Boolean(review)&&!phaseStart&&!review.round&&verdict?.high+verdict?.medium===0&&verdict.low>0;
 // #2179 (path B): a re-check that ends with Low only had no line, and 2 of 10 parents fixed a Low after it and committed
 // without review. review.md (5): record them in the PR; no remediation re-check follows it (review-evidence), and a
 // commit after it gets a re-check of its diff alone (#2411, DELTA_KIND), so the line gives no command.
 const lastLow=Boolean(review)&&(review.round>=1||phaseStart)&&verdict?.high+verdict?.medium===0&&verdict.low>0;
 const asked=verdict?.question??0,found=(verdict?.high??0)+(verdict?.medium??0);
 if(!review||!verdict)return null;
 // #2179: questions listed but not counted make this review unusable for --previous-review and merge-check
 // (questionCountProblem): the line says so before any fix, instead of a re-check command that would be refused.
 if(!state.split?.questionIds&&reviewQuestionProblem(state.resultText,{...review,verdict}))return `${REMEDIATION_NOTE_MARK}${QUESTION_RETRY_NOTE}`;
 const inherited=carriedQuestionDebt(review),hasQuestions=Boolean(asked||inherited.length);
 if(found===0&&!lowOnly&&!asked&&!lastLow&&!inherited.length)return null;
 // #2315 (independent review M1): a part's own verdict is not the review's: a Low-only part of a review whose other part
 // has a High would say no re-check is needed. Only the joined result of the split review (runSplitReview, index 0)
 // carries the line, from the summed verdict.
 if(state.split?.index)return null;
 const design=state.designEscalation??designEscalationOf(review,state.resultText);
 // #2179 C3 items 3 and 4: with questions the line gives their ids, the one check of the reach and the two records
 // merge-check matches (review.md「質問の処置」); questions alone get the line too, since merge-check stops on them.
 // Without questions the line is as before. #2179 independent review M1: a reached one goes to the re-check by its id.
 const own=state.split?.root??state.outputDir;
 const split=!state.split&&!phaseStart&&!review.round&&state.diff&&state.diff.coveredPathList.length<state.diff.changedPaths;
 const ids=asked?questionIdsForDiff(review.round,asked,state.diff,split?'<再確認に渡す順>':null,review.questionPhase):[];
 const questionLabel=state.split?.questionIds?.join('、')??`${ids[0]}${asked>1?`〜Q${asked}`:''}`;
 const question=asked?`質問${asked}件（${questionLabel}）${questionDispositionGuidance}`:'';
 const inheritedNote=(inherited.length&&!asked?`未処置の質問${questionDispositionGuidance}`:'')+inherited.map(record=>`引き継いだ質問 ${Array.from({length:record.count},(_,i)=>carriedQuestionId(record.source,i+1)).join('、')} の処置を決める。`).join('')+(inherited.length&&review.kind==='initial'&&!mergeCheck?'この初回のレビューが引き継いだ質問に「resolved」と答え、High・Mediumが0なら、その質問は対象内でも再確認なしに確認済みと数える（#2416。merge-checkが答えを照合する）。':'');
 // Keep the question records required by merge-check, but the design decision takes precedence over launching another review.
 if(design?.kind==='escalate')return `${REMEDIATION_NOTE_MARK}${designEscalationLine(design)}${hasQuestions?` ${inheritedNote}${question}承認された設計が決まるまでは、質問の到達の確認と記録を進め、是正と再確認の起動は待つ。`:''}`;
 if(!found&&!lowOnly&&!hasQuestions&&!lastLow)return `${REMEDIATION_NOTE_MARK}${inheritedNote}`;
 const head=`${REMEDIATION_NOTE_MARK}${designEscalationLine(design)?`${designEscalationLine(design)} `:''}${inheritedNote}${question}`;
 // A re-check's diff is the remediation diff only, which cannot tell whether the PR changes authorization: the
 // over-permission caveat always stays (fail closed). Fixing one leaves an unreviewed commit, so it goes to the owner (review.md 5).
 if(lastLow&&!hasQuestions)return `${head}${mergeCheck?'baseの取込みの解消の確認':review.kind===DELTA_KIND?'後のcommitの差分の再確認':'再確認'}でHigh・Mediumは0。認可の過剰な許可の指摘だけは重要度の表記によらず記録で残さず、判断者へ報告する（認められれば直して新しい初回のレビューからやり直す）。質問の是正が必要にならない限り、残ったLowはこのPRで直さずPRへ記録する。以前の質問が対象内となり是正が必要な場合は、同じ是正で小さく安全に直せるLowもまとめて直し、同じ検証を通してcommitする。既に是正済みなら同じHEADのまま、いずれの場合も--in-scope-question <id>を指定して再確認する。${DELTA_NOTE}baseの取込みで手で解消したものだけは、同じ--previous-review <この出力先>で解消だけを確認できる。`;
 // A first review split with --diff-path sees only its part: the re-check names the other parts' output directories too.
 // #2315: a part of a review host-session split names the whole review (its output directory, which --previous-review
 // takes as all its parts), so the command needs no other directory; probe takes one review's catalogue, so a split
 // review gets no probe steps.
 // #2865: no round limit; any remaining High or Medium gets the next re-check after its fix commit, and a reached
 // question gets an --in-scope-question re-check at any round.
 if(state.branch===null)return `${head}レビュー時に作業ブランチが確定していないため、判断者へ報告する。作業ブランチをチェックアウトし、許可を得て変更全体の新しい初回レビューを行う（未解決の指摘を引き継ぐ）。`;
 const q=x=>shellArg(x),subagent=state.host==='claude-subagent';
 // A new path that is not this run's own (an initial --output-dir may itself end in -recheckN) and does not exist yet (#2247 CodeRabbit).
 const stem=review.round?own.replace(/-recheck\d+$/,''):own;
 // The last element is cut so that it stays within 255 bytes with the suffix (#2247 CodeRabbit: ENAMETOOLONG).
 const fit=suffix=>{const base=[...path.basename(stem)];while(base.length&&Buffer.byteLength(base.join('')+suffix)>255)base.pop();return path.join(path.dirname(stem),base.join('')+suffix);};
 let next=fit(`-recheck${review.round+1}`);
 for(let n=2;n<100&&(next===own||fs.existsSync(next));n++)next=fit(`-recheck${review.round+1}-${n}`);
 // Every candidate taken: never print a path that exists (#2247 CodeRabbit).
 if(next===own||fs.existsSync(next))throw Error(`every next output directory ${fit(`-recheck${review.round+1}`)} and its -2 to -99 variants already exists; pass a new --output-dir to the re-check`);
 // The printed name must pass sessionOptions' limit of 200 characters, so a long name is cut before the suffix.
 const suffix=` 再確認${review.round+1}`,base=[...(state.split?.name??state.name).replace(/^\s*(?:(?:済|自動):\s*)+/u,'').replace(/\s*(?:独立レビュー|再確認\d*)$/u,'')];
 while(base.join('').length+suffix.length>200)base.pop();
 const name=base.join('').trimEnd()+suffix;
 const splitNote=option=>split?`（--diff-pathで分けた他の範囲の出力先も${option}で続けて渡す）`:'';
 // #2179 independent review M1: a question this re-check was asked about is confirmed only by a re-check without High or
 // Medium, so after one with High or Medium the next re-check is asked again (merge-check matches the last one asked).
 const reached=(found?(review.inScopeQuestions??[]).map(x=>` --in-scope-question ${q(x.id)}`).join(''):'')+(state.unreachedQuestions??[]).map(id=>` --unreached-question ${q(id)}`).join('');
 // #2471: this review's own questions get their disposition in the printed command: the re-check is not launched without
 // one (requireQuestionDispositions), and ASC does not choose it, so the line gives the command for each choice with the ids.
 const ownIds=state.split?.questionIds??ids,ownChoice=!split&&!ownIds.some(id=>id.includes('<'))?ownIds:[];
 const choose=[...new Set([...(state.chainPending??[]),...ownChoice])];
 const launch=state.relaunch??{},carried=subagent?'':`${launch.executable?` --executable ${q(launch.executable)}`:''}${launch.timeout?` --timeout-ms ${launch.timeout}`:''}${launch.renameModel?` --rename-model ${q(launch.renameModel)}`:''}${state.ephemeral?' --ephemeral':''}`;
 // #2179: --model only where it changes the model: Codex needs it, a stronger Claude alias (fable) must be repeated, and
 // the Claude default (opus) is what a launch without it gets (reviewModelChoice). A parent that copied `--model opus`
 // got the review-model hook's paragraph (about 1.7k characters) for nothing.
 const modelOption=subagent||(state.host==='claude'&&state.model===CLAUDE_REVIEW_DEFAULT_MODEL)?'':` --model ${q(state.model)}`;
 // #2179 (integration): a review launched by review-run (its state directory <git-dir>/asc-review/<NNN>/review) is
 // re-checked by the same review-run, in the chain of commitChain (x2179i): the test, the Host's own commit, the re-check.
 // (CodeRabbit 3rd on 970122229) The Reviewer is Claude Code here, so the command says so: outside Claude Code review-run
 // asks for --host claude.
 const caveat='認可の過剰な許可の指摘は重要度の表記によらず直す';
 const rule=(review.round?`残ったHigh・Mediumを記録で残さず直し（${caveat}）${CLASS_FIX}`:`High・Mediumを記録で残さず、挙げられた同じ種類の箇所（到達の根拠が無いものは、認可・security・データ消失・信頼境界を除き、質問と同じに1回確かめ、届かなければ直さず記録）も含めてすべて直し（${caveat}）${CLASS_FIX}`)+
  '、同じ是正で小さく安全に直せるLowもまとめて直し、追加の設計判断や大きな変更が必要なLowはPRに記録し';
 const viaReviewRun=state.branch!==null&&state.host==='claude'&&reviewRunDirectory(state.targetDirectory,own);
 // #2862: the small-code tier (review-run's nextStep and merge-check's quickReviewed): after a first review without High
 // or question, a fix needs no re-check, unless the merge starts a deploy (then only a fix of test files alone, with no Medium).
 // (#2862 review M1) A Medium is taken so only where merge-check reads it from the records, as review-run's mediumIdentified:
 // this review's result (a split review: its parts, state.findingItems), else the line keeps the re-check.
 const items=state.findingItems??[{status:{outputDir:state.outputDir,review:{...review,verdict}},result:state.resultText}];
 const identified=()=>!verdict.medium||findingsIdentified(chainFindingList(items,items));
 const quick=!hasQuestions&&!reached&&!choose.length?smallCodeQuick({review:{...review,verdict}},[],0,()=>identified()?smallCode():null):null;
 const recheckFree=viaReviewRun?commitChain(cli,state.targetDirectory,{args:' --host claude',after:null}):null;
 const quickLow=recheck=>quick.deploy?`段はsmall-codeで、mergeで公開・反映される構成なので、試験のfileだけを直した場合は再確認は要らない${recheckFree?`（${recheckFree}）`:''}。試験のfile以外を直した場合はその後の再確認は必須（省くとmerge-checkが止める）: ${recheck}`:`段はsmall-codeなので、直した場合も再確認は要らない（同じ検証を通してcommitし、merge-checkへ進む。merge-checkがPRのHEADで段を計算し直し、small-codeでなくなっていれば再確認を求める）${recheckFree?`: ${recheckFree}`:`。merge-checkが再確認を求めた場合: ${recheck}`}`;
 const lowHead=`${head}Lowだけ。${caveat}。それ以外は直さずPRへ記録して終える（再確認は不要）。`;
 // The same-kind places left unfixed are recorded as in the other Medium lines (probe pre --not-applicable), as review-run prints.
 const quickMedium=recheck=>`${head}${probeNotApplicableGuidance({...state,review:{...review,verdict}},cli)}段はsmall-code。Highは無い。${rule}、同じ検証を通してcommitする。再確認は要らない（merge-checkがPRのHEADで段を計算し直し、このレビューのMediumを記録から読めないかsmall-codeでなくなっていれば再確認を求める${viaReviewRun?'。review-runの出力の「次:」の行が再確認を求めればそれに従う':''}）${recheckFree?`: ${recheckFree} ／ 再確認を求められた場合: ${recheck}`:`。再確認を求められた場合: ${recheck}`}`;
 if(viaReviewRun&&!hasQuestions&&!reached&&!choose.length){
  // (CodeRabbit 5th on cddaf73c3) Both calls of the chain: outside Claude Code the --pre-commit call asks for it as well.
  const rr=commitChain(cli,state.targetDirectory,{args:' --host claude'});
  if(lowOnly&&quick)return `${lowHead}${quickLow(rr)}`;
  if(lowOnly)return `${head}${hasQuestions?'通常の':''}Lowだけ。${'認可の過剰な許可の指摘は重要度の表記によらず直す。それ以外は'}直さずPRへ記録して終える（再確認は不要）。直すなら編集と同じBashの末尾で（test→git commit→再確認の順に走る。再確認は必須）: ${rr}`;
  if(quick&&!quick.deploy)return quickMedium(rr);
  return `${head}${probeNotApplicableGuidance({...state,review:{...review,verdict}},cli)}${rule}、編集と同じBashの末尾で（test→git commit→再確認の順に走り、testが落ちればcommitしない。testを先に別に走らせない。再確認になる）: ${rr}`;
 }
 const commandWith=flags=>`node ${q(cli)} host-session ${state.host} ${q(state.targetDirectory)} --name ${q(name)}${modelOption}${carried} --previous-review ${q(own)}${reached}${flags} --prompt-file ${q(state.promptFile??'<元要求・対象を書いた依頼file>')} --output-dir ${q(next)}${subagent?'':` && cat ${q(next+'/result.txt')}`}`;
 const flagsOf=flag=>choose.map(id=>` ${flag} ${q(id)}`).join('');
 // The line still ends with a command that pastes as is (#2247 CodeRabbit); ASC does not choose which.
 const command=choose.length?`質問${choose.join('、')}ごとに到達で選ぶ（ASCは選ばない。処置の無い再確認は起動前に止まる）。届いたら（対象内）: ${commandWith(flagsOf('--in-scope-question'))} ／ 届かなければ（未確認）: ${commandWith(flagsOf('--unreached-question'))}`:commandWith('');
 const branchNote=state.branch===null?'同じworktreeでこの修正のブランチをチェックアウトしてから、':'';
 const root=state.split?null:probeWorktree(state,verdict);
 const args=root?`${q(root)} --review ${q(state.outputDir)}`:'';
 // #2268: the order (9 of 33 v0.5.408 findings had the test committed before pre), and in a first review the places of
 // the same kind its catalogue lists (a re-check result has no catalogue).
 const places=review.round?'':'（目録のsameKindの各箇所にも足して--where <箇所>を続け、要求外・到達を確かめられない箇所は--not-applicable "$id:<箇所>" --reason <理由>）';
 const pre=root?`是正前に、再現できるHigh・Mediumごとに反例のtestだけを足し${places}、commitせずに、idに指摘ID、selectorに相対path::test名を設定して「node ${q(cli)} probe pre ${args} --finding "$id" --test "$selector"」。`:'';
 const post=root?`「node ${q(cli)} probe post ${args}」${splitNote('--review')}。結果によらず`:'';
 // #2179 independent review M2: without a testCommand there are no probe steps, yet the reason for a place of the same
 // kind left unfixed must reach the re-check (recheckSection), or it is judged unresolved. probe pre records reasons alone
 // without running a test, so the line names that call.
 const reasons=!root?probeNotApplicableGuidance({...state,review:{...review,verdict}},cli):'';
 // The note is one line: its hash and its place before the verdict line are what the next re-check leaves out.
 if(/[\r\n]/.test(command))throw Error('a path in the re-check command contains a line break');
 // review.md: an over-permission finding of an authorization diff is fixed whatever its label, so that line says so.
 // Without a readable diff (codex without --diff-base) ASC cannot tell, so the line says so too (fail closed, #2179 review M2).
 // A part sees only its own diff, so it cannot tell whether the whole change touches authorization (#2315).
 // #2179: include small, safe Low fixes in needed remediation; record other Lows without a separate review;
 // the over-permission rule stays in this line for an authorization diff (#2217).
 // #2179 (independent check M2): a place of the same kind without a shown reach is handled like a question, not fixed
 // because it was listed; an out-of-requirement or unconfirmed place goes to probe as --not-applicable with its reason.
 // The always-Medium kinds (verdictSection) are not dropped for an unknown reach.
 if(!found&&hasQuestions){
  const questionLow=verdict.low>0?`${lowOnly?'認可の過剰な許可の指摘は重要度の表記によらず直す。':'認可の過剰な許可は判断者へ報告する。'}質問の是正が必要なら、同じ是正で小さく安全に直せるLowもまとめて直し、それ以外のLowはPRへ記録する。通常のLowだけなら再確認は不要。`:'';
  // CodeRabbit on #2868: an unreached question alone changes nothing, and host-session refuses a re-check of the same HEAD
  // without an in-scope question (remediationScope), so the unreached route needs no re-check; its re-check command is
  // offered only after a committed Low fix (as review-run's question lines say). The line still ends with a command.
  const questionCommand=choose.length?`質問${choose.join('、')}ごとに到達で選ぶ（ASCは選ばない。処置の無い再確認は起動前に止まる）。届かなければ（未確認）の質問だけなら${verdict.low>0?'、Lowを直してcommitしない限り':''}再確認は要らない（変えるものの無い同じHEADの再確認は起動できない）。届いたら（対象内）: ${commandWith(flagsOf('--in-scope-question'))}${verdict.low>0?` ／ 届かない質問を残してLowを直してcommitしたなら（未確認）: ${commandWith(flagsOf('--unreached-question'))}`:''}`:command;
  return `${head}${branchNote}${questionLow}是正で変更した場合は同じ検証を通してcommitし、届いた質問が既に是正済みなら同じHEADのまま、対象内の質問には--in-scope-question <id>を付けて再確認をする${splitNote('--previous-review')}: ${questionCommand}`;
 }
 // #2179 (path A): 2 of 4 parents read 「直したら…再確認をする」 as optional and skipped it: the duty and its outcome come first.
 if(lowOnly&&quick)return `${lowHead}${quickLow(command)}`;
 if(quick&&!quick.deploy)return quickMedium(command);
 if(lowOnly)return `${head}Lowだけ。認可の過剰な許可の指摘は重要度の表記によらず直す。それ以外は直さずPRへ記録して終える（再確認は不要）。直すなら${branchNote}同じ検証を通してcommitし、その後の再確認は必須（省くとそのcommitは未レビューで手順は未完了、merge-checkが止める）${splitNote('--previous-review')}: ${command}`;
 // The split note comes before the command, so the command ends the line and pastes as is (#2247 CodeRabbit).
 return `${head}${branchNote}${pre}${reasons}${rule}、同じ検証を通してcommitしてから、${post}再確認をする${splitNote('--previous-review')}: ${command}`;
}
/** #2428: a zero count as the only answer under the questions heading is stored as None (normalizedNoQuestionResult), with
 * the original lines and the hash before in review.noQuestionNormalized, so an ASC before #2428 reads the evidence too. */
function noQuestionCompatible(text,state){
 const normalized=state.review?normalizedNoQuestionResult(text):null;
 if(!normalized)return text;
 state.review.noQuestionNormalized=normalized.record;return normalized.text;
}
/** The result with the note just before the verdict line, only where the verdict still parses the same. */
export function withRemediationNote(text,state,cli=ascCli(),smallCode=undefined){
 // A note only: the review stays completed, and why no line was added goes to stderr.
 let note=null;try{note=remediationNote({...state,resultText:text},cli,...(smallCode?[smallCode]:[]));}catch(error){process.stderr.write(`ASC: no re-check line was added to result.txt: ${error.message}\n`);}
 if(!note)return text;
 const lines=text.split('\n'),verdict=JSON.stringify(parseVerdict(text));
 for(const index of remediationNoteSlots(lines)){
  const candidate=[...lines.slice(0,index),note,...lines.slice(index)].join('\n');
  // The hash of the added line, so the next re-check leaves out this line only (withoutRemediationNote).
  if(JSON.stringify(parseVerdict(candidate))===verdict){if(state.review)state.review.remediationNoteSha256=sha256(note);return candidate;}
 }
 return text;
}
/**
 * #2324: the last status.json of a review, after the branch's record of open findings (review-ledger.mjs) took it: its
 * own record when it left High or Medium open (the hash of this very text, with a copy of result.txt).
 * The record is written before the status says completed, so no completed review is missing
 * from it (a stop between the two leaves a record of a review that never completed: more owed, never less). A part of a
 * split review is recorded as its own review: a re-check names every part, and a new first review carries them all.
 * A record that cannot be written fails the review.
 */
function finalStatusText(state){
 const verdict=state.review?.verdict;
 if(state.status!=='completed'||!state.review)return JSON.stringify(state,null,2)+'\n';
 try{
  if(!state.gitDir||!state.gitCommonDir||!('branch' in state)||state.branch!==null&&!validBranchName(state.branch)||!sameReviewRepository(state.gitCommonDir,[{status:state}]))throw Error('The prepared Git review does not establish its repository, worktree and branch ownership; prepare a new review in the current version');
  assertReviewBranch(state.targetDirectory,state.branch);
  const resultText=fs.readFileSync(path.join(state.outputDir,'result.txt'),'utf8'),questionProblem=reviewQuestionProblem(resultText,state.review);
  if(questionProblem){state.status='failed';state.error=questionProblem;state.failure={cause:'review-question-evidence',action:QUESTION_RETRY_NOTE,...questionDetailOf(resultText,state.review)};}
  const text=JSON.stringify(state,null,2)+'\n';
  const file=path.join(state.outputDir,'status.json');
  // Old records are removed only after the new status is durable enough to be read by the evidence checker.
  const scopeBase=state.review.kind==='initial'?state.diff?.mergeBase:completePreviousChain(state.review.previous)?.initial.items[0]?.status.diff?.mergeBase;
  const committedOnly=Boolean(scopeBase)&&state.review.worktree?.tracked===0&&state.review.worktree?.untracked===0;
  const occurrences=questionOccurrences(resultText),missing=Math.max(0,(verdict?.question??0)-occurrences);
  const questionCount=occurrences+(missing?1:0);
  // Preserve actual question occurrences even with duplicate labels. Missing question text is an explicit evidence
  // defect to disposition as a whole, never a series of invented Q labels.
  const questionResult=missing?`${resultText}\nASC recovery question: the verdict reported ${missing} question(s) whose text is absent. Identify their reach in the full retry or obtain the decision owner's disposition of the missing evidence.\n`:resultText;
  if(questionCount>0||state.review.questionCount)rememberQuestionHead(state.gitCommonDir,state.targetHead,sha256(text),state.branch,{count:questionCount,result:questionResult,committedOnly,...(state.branch===null?{detachedBranches:state.detachedBranches??[]}:{}),raisedAt:Number.isFinite(reviewTimestamp(state.finishedAt??state.completedAt))?(state.finishedAt??state.completedAt):null});
  if(!verdict)return text;
  const recorded=recordReview({commonDir:state.gitCommonDir,branch:state.branch??DETACHED_LEDGER,review:{dir:state.outputDir,targetHead:state.targetHead,files:[file],scopeBase,committedOnly,splitPart:Boolean(state.diff?.split),
   ...(state.branch===null&&verdict.high+verdict.medium>0?{detachedBranches:state.detachedBranches??detachedBranchesAt(state.targetDirectory,state.targetHead)}:{}),
   statusSha256:[sha256(text)],high:verdict.high,medium:verdict.medium,results:[fs.readFileSync(path.join(state.outputDir,'result.txt'),'utf8')],
   previous:(state.review.previous??[]).map(link=>link.statusSha256)}});
  if(verdict.high+verdict.medium>0&&!recorded)throw Error('The outstanding review findings could not be recorded');
  return text;
 }catch(error){
  delete state.reviewLedger;state.status='failed';state.error=`the record of open review findings of this branch could not be updated (${error.code??error.message}), so this review is not used. Fix the cause (for example the disk or the permissions of the Git directory), then run the same review again with a new --output-dir`;
  state.failure={cause:'review-ledger',action:state.error};
  return JSON.stringify(state,null,2)+'\n';
 }
}
function completeReviewChain(group,snapshots=new Map()){
 try{
 const paths=previousReviewChainFiles(group.map(entry=>entry.file),{relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots});
  const combined=loadReviewStatus(paths,{snapshots}),chain=reviewRetirementChain(combined[0]?.status.gitCommonDir,combined,null,snapshots);
  if(!chain||chain.last.items.length!==group.length||group.some(entry=>!chain.last.items.some(current=>current.statusSha256===entry.statusSha256&&fs.realpathSync(current.file)===fs.realpathSync(entry.file))))return null;
  return {...chain,entries:combined};
 }catch{return null;}
}
function completePreviousChain(links,snapshots){
 const standalone=!snapshots;snapshots??=new Map();
 try{
  const chain=completeReviewChain(linkedReviewGroup(links,{snapshots}),snapshots);
  if(chain&&standalone)verifyRetainedSplitSnapshots(snapshots);
  return chain;
 }catch{return null;}
}

function removeCompletedReviewPredecessors(outputDir,{entries=null,verifiedReceipt=null,receiptEntries=null,snapshots=new Map(),keepOpen=new Set()}={}){
 try{
  const group=entries??loadReviewStatus([outputDir],{snapshots});
  if(group.some(entry=>entryProblem(entry))||reviewGroupProblem(group,{snapshots}))return false;
  // #2510 (CodeRabbit on 01513982e): a review whose clean verdict leaves out findings it was given as settled by the
  // decision owner (review.decidedFindings) does not resolve what it continued: the decision can be revoked on GitHub, and
  // then a new first review must still carry those findings. Nor does a later review of a chain that holds one (CodeRabbit
  // on 2793ae7ac: the check below reads the whole chain, not only this group). merge-check (settleVerifiedReview, with its
  // receipt) resolves the other records and keeps open those that raised a decided finding (keepOpen): they stay open
  // until the merge, then #2513 cleans them up.
  if(!verifiedReceipt&&group.some(entry=>entry.status.review?.decidedFindings?.length))return false;
  const [first]=group.map(entry=>entry.status);
  if(!validBranchName(first.branch)||group.some(({status})=>status.branch!==first.branch||status.gitDir!==first.gitDir||status.gitCommonDir!==first.gitCommonDir||status.targetDirectory!==first.targetDirectory||!status.diff?.mergeBase||status.review.worktree?.untracked!==0))return false;
  const verified=completeReviewChain(group,snapshots);
  if(!verified||!verifiedReceipt&&verified.entries.some(entry=>entry.status.review?.decidedFindings?.length))return false;
  if(!verifiedReceipt)assertReviewBranch(first.targetDirectory,first.branch);
  const proof=receiptEntries??verified.entries,receipt=verifiedReceipt?readReviewSettlement(first.gitCommonDir,verifiedReceipt,proof,snapshots):null;
  if(verifiedReceipt&&!receipt)return false;
  const previousParts=verified.groups.at(-2)?.parts??0;
  const preceding=new Set(previousParts?verified.entries.slice(-(group.length+previousParts),-group.length).map(entry=>entry.statusSha256):[]);
  const initial=verified.initial.items;
  const initialCarried=new Set((initial[0].status.review.carried?.statusSha256??[]).filter(hash=>initial.every(({status})=>status.review.carried?.statusSha256.includes(hash))));
  // The records kept open (keepOpen: they raised a finding settled by a decision) are not superseded, so nothing resolves them.
  // (CodeRabbit on 9feb4b5e6) A ledger record is resolved only with all its status hashes (an older split review taken in
  // holds several): a record holding a hash kept open is kept open whole (held), and none of its hashes is required below.
  const held=new Set(keepOpen);
  if(keepOpen.size)for(const branch of [...relatedReviewBranches(first.targetDirectory,[first.branch],snapshots),DETACHED_LEDGER])for(const hashes of ledgerRecordsHolding(first.gitCommonDir,branch,keepOpen))for(const hash of hashes)held.add(hash);
  const supersedes=[...new Set([...preceding,...initialCarried,...(first.review.carried?.statusSha256??[])])].filter(hash=>!held.has(hash)&&(preceding.has(hash)||initialCarried.has(hash)||group.every(({status})=>status.review.carried?.statusSha256.includes(hash))));
  const canRemove=entry=>{
   if(!entry.statusSha256.length||!entry.statusSha256.every(hash=>supersedes.includes(hash)))return false;
   const from=verified.initial.items[0].status.diff.mergeBase;
   if(entry.statusSha256.every(hash=>preceding.has(hash)))return entry.scopeBase==null||carriedScopeMatches(entry,from);
   // A known narrower committed scope may be replaced only by an actual full initial review carrying every hash.
   if(entry.scopeBase!=null&&entry.scopeBase!==from&&entry.statusSha256.every(hash=>initialCarried.has(hash))&&reviewScopeContains(first.gitCommonDir,entry,from,verified.initial.targetHead,snapshots,baseReviewCoverageOf(receipt),{attestedBase:receipt?.mergeBase}))return true;
   // Unknown scope can be replaced only by an initial full review checked against the PR's actual merge base.
   return carriedScopeMatches(entry,from,{verifiedBase:first.review.kind==='initial'?receipt?.mergeBase:null});
  };
  const verifiedRemoval=entry=>{const allowed=canRemove(entry);if(allowed)verifyRetainedSplitSnapshots(snapshots);return allowed;};
  const requireVerifiedResolution=Boolean(receipt?.baseReviews),completed=requireVerifiedResolution?new Set():null;
  const complete=(gitDir,source)=>{if(completeReviewResolution({gitDir,source,proof,canRemove:verifiedRemoval,requireVerifiedResolution})&&completed)for(const hash of source.statusSha256)completed.add(hash);};
  for(const branch of relatedReviewBranches(first.targetDirectory,[first.branch],snapshots))removeSuperseded({commonDir:first.gitCommonDir,branch,supersedes,canRemove:verifiedRemoval,proof,verifiedReceipt,requireVerifiedResolution,completed});
  removeSuperseded({commonDir:first.gitCommonDir,branch:DETACHED_LEDGER,supersedes,canRemove:verifiedRemoval,proof,verifiedReceipt,requireVerifiedResolution,completed});
  if(!first.gitDir)return false;
  const priorFiles=[...new Set([...initial.flatMap(({status})=>status.review.carried?.files??[]),...(first.review.carried?.files??[]),...(first.review.previous??[]).map(link=>path.join(link.outputDir,'status.json'))])];
  const roots=new Map();
  for(const file of priorFiles){
   if(typeof file!=='string'||path.basename(file)!=='status.json')continue;
   const commonParts=path.relative(first.gitCommonDir,file).split(path.sep);
   const gitDir=commonParts[0]==='worktrees'&&commonParts[1]?path.join(first.gitCommonDir,...commonParts.slice(0,2)):first.gitCommonDir;
   const relative=path.relative(path.join(gitDir,REVIEW_STATE_DIR),file).split(path.sep);
   if(REVIEW_RUN_NAME.test(relative[0]??'')&&relative[1]==='review'&&(relative.length===3||(relative.length===4&&/^part-\d{2,}$/.test(relative[2]))))
    roots.set(path.join(gitDir,REVIEW_STATE_DIR,...relative.slice(0,2)),gitDir);
  }
  const branches=relatedReviewBranches(first.targetDirectory,[first.branch],snapshots);
  const ownedBranch=entry=>entry.status.branch??(entry.status.branch===undefined?legacyReviewClaim(first.targetDirectory,entry.statusSha256,snapshots):null);
  const owns=entry=>entry.status.branch!==null?branches.includes(ownedBranch(entry)):detachedReviewRelevant(first.targetDirectory,{...entry.status,committedOnly:Boolean(entry.status.diff?.mergeBase)&&entry.status.review?.worktree?.tracked===0&&entry.status.review?.worktree?.untracked===0},first.targetHead,verified.initial.items[0].status.diff.mergeBase,branches,snapshots);
  for(const [root,gitDir] of roots){
   const legacy=loadReviewStatus([root],{allowIncompleteSplit:true,snapshots});
   const present=legacy.filter(entry=>entry.status);
   if(present.length&&reviewGroupIdentityProblem(present))continue;
   const previousHashes=new Set((first.review.previous??[]).map(link=>link.statusSha256));
   if(legacy.every(entry=>!entryProblem(entry)&&owns(entry))&&!reviewGroupProblem(legacy,{snapshots})){
    if(first.review.kind!=='initial'&&legacy.some(entry=>!previousHashes.has(entry.statusSha256)&&!initialCarried.has(entry.statusSha256)))continue;
    if(legacy.some(entry=>entry.status.review.verdict.high+entry.status.review.verdict.medium>0&&!supersedes.includes(entry.statusSha256)))continue;
    const scopeBase=completeReviewChain(legacy,snapshots)?.initial.items[0]?.status.diff?.mergeBase;
    const statusSha256=legacy.map(entry=>entry.statusSha256);
    const source={branch:ownedBranch(legacy[0]),targetHead:legacy[0].status.targetHead,scopeBase,detachedBranches:legacy[0].status.detachedBranches,committedOnly:Boolean(scopeBase)&&legacy.every(({status})=>status.review.worktree?.tracked===0&&status.review.worktree?.untracked===0),files:legacy.map(entry=>entry.file),statusSha256,results:legacy.map(entry=>entry.result),verifiedReceipt};
    if(statusSha256.every(hash=>supersedes.includes(hash))){complete(gitDir,source);continue;}
    if(!requireVerifiedResolution)continue;
   }
   // Failed split attempts have independent, durable completed parts. Resolve only those whose exact hashes the
   // successor named, and use the same scope and ownership conditions as for a complete review.
   for(const file of priorFiles.filter(file=>typeof file==='string'&&path.dirname(path.dirname(file))===root)){
    const [entry]=loadReviewStatus([file],{allowIncompleteSplit:true,snapshots});
    if(!entry||entryProblem(entry)||!entry.status.diff?.split||!supersedes.includes(entry.statusSha256)||!owns(entry))continue;
    const review=entry.status.review;
    const scopeBase=review.kind==='initial'?entry.status.diff.mergeBase:completePreviousChain(review.previous,snapshots)?.initial.items[0]?.status.diff?.mergeBase;
    const source={branch:ownedBranch(entry),targetHead:entry.status.targetHead,scopeBase,detachedBranches:entry.status.detachedBranches,committedOnly:Boolean(scopeBase)&&entry.status.review.worktree?.tracked===0&&entry.status.review.worktree?.untracked===0,files:[file],statusSha256:[entry.statusSha256],results:[entry.result],verifiedReceipt};
    complete(gitDir,source);
   }
  }
  if(completed&&[...initialCarried].some(hash=>!completed.has(hash)&&!held.has(hash)))throw Error('The carried review resolutions could not all be verified');
  return true;
 }
 catch(error){process.stderr.write(`ASC: the earlier review records were not removed (${error.code??error.message}); the branch still carries them\n`);return false;}
}
/** Persist the resolution of carried findings whose previous review had no known PR scope.
 * The caller is the successful merge-check CLI, after its remote checks and local evidence validation. */
export function settleVerifiedReview(result,entries,snapshots=new Map()){
 if(!result?.passed||!entries?.length)return false;
 const evidence=result.items?.find(item=>item.name==='reviewEvidence'&&item.status==='pass');
 if(!evidence?.mergeBase||!evidence.prBranch||!evidence.repo)return false;
 const first=entries[0].status,common=first.gitCommonDir,target=first.targetDirectory;
 const chain=reviewRetirementChain(common,entries,target,snapshots);
 // #2510: the last review's High and Medium count as resolved only when merge-check verified each as settled by a
 // decision of the decision owner in this same result (reviewEvidence.settledFindings). (CodeRabbit on 2793ae7ac,
 // Architecture) The records that raised such a finding, or one a request of the chain gave as settled
 // (review.decidedFindings), are not resolved before the merge: the decision can be revoked on GitHub after the pass, and
 // a resolved record would no longer bring the finding back to the next full review. They stay open (fail-closed) until
 // the merge, and #2513 cleans them up after it; the other records (a --review-base settlement among them, review M1 on
 // 076171132) are resolved as before.
 const settledIds=new Set((evidence.settledFindings??[]).map(f=>f?.id)),open=chain?chain.last.items.reduce((n,item)=>{const v=item.status.review.verdict,ids=openFindingsOf(item);return n+(ids?ids.filter(id=>!settledIds.has(findingFullId(item.statusSha256,id))).length:v.high+v.medium);},0):1;
 const keepOpen=new Set([...settledIds,...entries.flatMap(({status})=>(status.review?.decidedFindings??[]).map(f=>f?.id))].map(id=>FINDING_FULL_ID.exec(String(id??''))?.[1]).filter(Boolean));
 if(!chain||open||chain.reviewed!==evidence.reviewed||chain.initial.items.some(({status})=>status.diff?.mergeBase!==evidence.mergeBase))return false;
 const verifiedReceipt=result.mergeEvidence?.reviewSettlement;
 const receipt=readReviewSettlement(common,verifiedReceipt,entries,snapshots);
 if(!receipt||receipt.repo!==result.repo||receipt.pr!==result.pr||receipt.head!==result.head||receipt.base!==result.base||receipt.baseSha!==result.baseSha||(receipt.baseTip??null)!==(result.baseTip??null)||receipt.reviewed!==evidence.reviewed||receipt.mergeBase!==evidence.mergeBase||receipt.headRepo!==evidence.repo||receipt.prBranch!==evidence.prBranch)return false;
 // #2419: the merged PRs of branches merge-check read on GitHub for this result, not read again here.
 const mergedPrBranches=Array.isArray(result.mergedPrBranches)?result.mergedPrBranches:[];
 // #2546: the tip merge-check judged by (the base tip it read), or the PR's baseSha in a receipt written before it.
 const mapping=prReviewBranches(target,evidence.repo,evidence.prBranch,{head:receipt.head,base:receipt.mergeBase,baseTip:receipt.baseTip??receipt.baseSha,mergedPrBranch:name=>mergedPrBranches.filter(pr=>pr?.branch===name),snapshots});
 if(entries.some(({status})=>!matchesPrReviewBranch(status,mapping.branches)))throw Error('The recorded review branch does not map to the PR head branch during settlement');
 return removeCompletedReviewPredecessors(null,{entries:chain.initial.items,verifiedReceipt,receiptEntries:entries,snapshots,keepOpen});
}
function writeFinalReviewStatus(file,state){
 if(state.status==='completed'&&state.review?.verdict&&state.gitDir&&'branch' in state)state.reviewLedger=true;
 withAuthorizationRemediation(state);
 publishFile(file,finalStatusText(state));
 if(state.status==='completed'&&!state.split&&state.review)removeCompletedReviewPredecessors(state.outputDir);
}
function assertReviewBranch(target,branch){
 if(currentBranch(target)!==branch)throw Error('Target branch changed during review');
}
function carriedQuestionRecords(target,head,base,branch,previous,detachedBranches=[]){
 // A remediation diff starts at its preceding HEAD, but question ownership spans the full first review of the PR.
 const snapshots=new Map(),earlier=previous?loadReviewStatus(previousReviewChainFiles(previous.items.map(item=>item.outputDir),{relatedBranches:(worktree,branches)=>relatedReviewBranches(worktree,branches,snapshots),snapshots}),{snapshots}):[];
 const questionBase=previous?earlier[0]?.status.diff?.mergeBase??null:base;
 // Older reviews without a recorded full scope cannot exclude any question as already in the base.
 const records=questionRecordsInRange(target,head,questionBase,reviewQuestionBranches(target,branch,detachedBranches,snapshots),{snapshots});
 const seen=new Set();
 for(const item of earlier){seen.add(item.statusSha256);for(const q of item.status.review.carriedQuestions??[])seen.add(q.source);}
 // #2834: each record carries its result without host-session's note (carriedQuestionRecord), not the whole result.
 // Over the limit, each goes with only its questions and verdict (questionsOnly); dropping a record would drop its question.
 const selected=records.filter(record=>record.source&&!seen.has(record.source));
 let carried=selected.map(record=>carriedQuestionRecord(record)),size=Buffer.byteLength(JSON.stringify(carried));
 if(size>CARRIED_MAX){carried=selected.map(record=>carriedQuestionRecord(record,{questionsOnly:true}));size=Buffer.byteLength(JSON.stringify(carried));}
 if(size>CARRIED_MAX){
  const largest=carried.map(q=>({source:q.source,bytes:Buffer.byteLength(JSON.stringify(q))})).sort((a,b)=>b.bytes-a.bytes).slice(0,3).map(q=>`${q.source} (${q.bytes} bytes)`).join(', ');
  throw Error(`Earlier question evidence exceeds the review request limit: ${carried.length} question record(s) of earlier reviews of this branch are ${size} bytes, ${size-CARRIED_MAX} over the ${CARRIED_MAX} a request carries, and dropping any would drop its question. Largest: ${largest}. No Reviewer was launched. Next: split the change into smaller PRs; or, only while the latest review chain has a re-check left and no new first review is required (as after a design re-review), continue it with a re-check (host-session --previous-review), which carries only the questions that chain has not`);
 }
 verifyRetainedSplitSnapshots(snapshots);return carried;
}
// A retry remains bound to the original HEAD, named branch and actual merge base, even with no retained findings.
function assertInitialRetry(options,target,base){
 if(options.retryInitialBase===undefined)return;
 const head=git(target,['rev-parse','--verify','HEAD']).trim();
 if(head!==options.expectHead||currentBranch(target)!==options.retryBranch||git(target,['merge-base',base,head]).trim()!==options.retryInitialBase)throw Error('The HEAD, branch or merge base of the incomplete review changed. Nothing was launched');
}
/**
 * #2493: the earlier questions of this review (those it carries, and those of the chain a re-check continues) that the
 * decision owner decided 対象外 or 保留 in a comment on the branch's open PR (question-decisions.mjs, the validator
 * merge-check uses). A question the parent asked about (--in-scope-question) is asked as before. Without a GitHub origin,
 * a PR or a readable answer, none is decided and the Reviewer is asked as before (options.gh: tests replace gh).
 */
/**
 * #2510: the High and Medium findings an earlier review left open that this review takes up (the previous review a
 * re-check continues, or the reviews a new first review carries), by full id (openFindingsOf: none when they cannot be told
 * exactly). The decision owner may have bound one to a decided question (asc-question-finding); ownerDecisions reads it.
 */
function earlierOpenFindings(previous,carried){
 const items=(previous?.items??[]).map(item=>({status:item.status,statusSha256:item.statusSha256,result:item.result}));
 // (CodeRabbit on 01513982e) The completed parts of a split re-check a run takes up again (additionalBranchFindings) are
 // carried with a previous review as well; each file is read only when its hash is the one recorded.
 if(carried)for(const [index,file] of (carried.files??[]).entries()){
  let text;try{text=fs.readFileSync(file,'utf8');}catch{continue;}
  if(sha256(text)!==carried.statusSha256?.[index])continue;
  let status;try{status=JSON.parse(text);}catch{continue;}
  items.push({status,statusSha256:carried.statusSha256[index],result:carried.results?.[index]});
 }
 // #2675: the over-permission marks of the whole chain (chainOverPermission): a re-check that leaves a finding open
 // without writing its mark again keeps the mark. The chain is the previous review's, else that of the reviews a new first
 // review carries. Unread, a re-check's open findings are all marked (fail closed).
 let chain=items;
 const dirs=previous?.items?.length?previous.items.map(item=>item.outputDir):(carried?.files??[]).map(file=>path.dirname(file));
 if(dirs.length)try{
  const snapshots=new Map(),earlier=loadReviewStatus(previousReviewChainFiles(dirs,{relatedBranches:(worktree,branches)=>relatedReviewBranches(worktree,branches,snapshots),snapshots}),{snapshots});
  const known=new Set(earlier.map(entry=>entry.statusSha256));
  chain=[...earlier,...items.filter(item=>!known.has(item.statusSha256))];
 }catch{/* chain stays the reviews read here */}
 // The one list review-run and merge-check bind the decisions to as well (chainFindingList). (CodeRabbit on 01513982e)
 // The findings the previous review was given as settled go on with it: each is bound again only by the decision read on
 // GitHub now (ownerDecisions), so a revoked one is not given as settled again. A review whose open findings cannot be
 // told exactly gives none: they are asked as before.
 return chainFindingList(items,previous?.items??[],{chain}).findings;
}
/** The decided questions and the earlier findings bound to one decided 対象外 or 保留. */
function ownerDecisions(target,branch,previous,carriedQuestions,findings,options){
 const none={questions:new Map(),findings:new Map()};
 // The cheap checks first: without a branch or a GitHub origin no decision can be read, so the chain is not read again.
 // A finding the decision owner decided directly (asc-finding-decision) needs no question, so findings alone are read too.
 if(!validBranchName(branch)||!carriedQuestions.length&&!previous&&!findings.length)return none;
 const found=originRepository(args=>{try{return git(target,args);}catch{return '';}});
 if(found.host!=='github.com'||!found.repo)return none;
 // The short alias (C1, ...) a first review of the chain gave a carried question, which its result answers with: a
 // re-check sees only that result. The alias names the question only in that review (aliasIn); this request numbers its
 // own questions from C1 again, so the decided question is written with its full id (decidedQuestionsSection).
 const candidates=new Map(),aliasOf=new Map();
 for(const q of carriedQuestions)for(let n=1;n<=q.count;n++){const id=carriedQuestionId(q.source,n);candidates.set(id,{id,source:q.source,raisedAt:q.raisedAt});}
 if(previous)try{
  // (CodeRabbit on cc29f809f) The chain is checked with the same branch relation it is read with: a branch renamed after
  // the first review is the same work, and without it the chain failed here in silence and its questions were asked again.
  const snapshots=new Map(),relatedBranches=(worktree,branches)=>relatedReviewBranches(worktree,branches,snapshots);
  const entries=loadReviewStatus(previousReviewChainFiles(previous.items.map(item=>item.outputDir),{relatedBranches,snapshots}),{snapshots});
  const chain=verifyEvidenceChain(entries,{allowOpenLast:true,relatedBranches,snapshots});
  if(chain.ok){
   // #2510: every question the chain identifies (identifiedQuestions, as merge-check and review-run read them), so a
   // finding is bound to the same questions in all three.
   for(const q of identifiedQuestions(chain))candidates.set(q.id,{id:q.id,source:q.source,raisedAt:q.raisedAt,openAt:questionOpenAt(q)});
   for(const entry of entries)if(entry.status.review.kind==='initial')for(const e of carriedQuestionAnswerEntries(entry.status.review.carriedQuestions??[]))aliasOf.set(e.id,{alias:e.alias,aliasIn:path.dirname(entry.file)});
  }
 }catch{/* the chain's questions stay undecided */}
 // A question asked again (--in-scope-question) is asked as before, not given as decided; a finding is still bound to it
 // as merge-check binds it (the questions are the same for both).
 const asked=new Set((previous?.inScope??[]).map(q=>q.id));
 if(!candidates.size&&!findings.length)return none;
 const {decided:all,findings:bound,note}=settledQuestionDecisions(options.gh??readOnlyGh(githubComRunner()),found.repo,branch,[...candidates.values()],findings);
 const decided=new Map([...all].filter(([id])=>!asked.has(id)));
 if(note)process.stderr.write(`ASC: the decision owner's question decisions were not used (${note}); the earlier questions are asked as before.\n`);
 const byId=new Map(findings.map(f=>[f.id,f]));
 return {questions:new Map([...decided].map(([id,d])=>[id,aliasOf.has(id)?{...d,...aliasOf.get(id)}:d])),
  findings:new Map([...bound].filter(([id])=>byId.has(id)).map(([id,f])=>[id,{...byId.get(id),question:f.question,...(f.issue?{issue:f.issue}:{}),decision:f.decision,by:f.by,at:f.at,where:f.where}]))};
}
/**
 * #2617: the parent's reasons for the questions this re-check is given as reached (--in-scope-question), read from its
 * "asc-question <id> 対象内: <reason>" lines in the body of the branch's open PR. Before the PR is made, without a GitHub
 * origin or a readable body, none is given and stderr says so; the request is then as before.
 */
export function parentInScopeReasons(target,branch,previous,options){
 const ids=(previous?.inScope??[]).map(q=>q.id);
 if(!ids.length)return new Map();
 const say=why=>process.stderr.write(`ASC: the parent's reasons for the in-scope questions were not read (${why}); the Reviewer is asked about them without the reasons.\n`);
 if(!validBranchName(branch)){say('the worktree has no branch to find its PR by (a detached HEAD)');return new Map();}
 const found=originRepository(args=>{try{return git(target,args);}catch{return '';}});
 if(found.host!=='github.com'||!found.repo){say('the origin is not a github.com repository');return new Map();}
 const {reasons,note}=inScopeReasons(options.gh??readOnlyGh(githubComRunner()),found.repo,branch,ids);
 if(note)say(note);
 return reasons;
}
async function carriedFindings(target,previous,branch,base=null,legacyClaims=[]){
 return previous?additionalBranchFindings(target,previous.items,branch):openChain(target,{required:true,branches:[branch],head:sessionLocation(target).targetHead,base,legacyClaims});
}
/** #2389: status.json is rewritten while a review runs (prepared, running, completed) and other worktrees read it meanwhile.
 * Every record host-session writes whole (status.json, result.txt, the diff, split-plan.json, split.json) is published
 * whole (publishRecord). A record that must be new is never put over an existing one; where hard links are refused it is
 * seen empty for a moment before it is whole. */
const publishFile=publishRecord;
const publishStatus=(file,state)=>publishFile(file,JSON.stringify(state,null,2)+'\n');
async function completeSubagentReview({outputDir:given,agentId,configDirectory=claudeConfigDirectory()}){
 const outputDir=fs.realpathSync(given),statusFile=path.join(outputDir,'status.json');
 const state=JSON.parse(fs.readFileSync(statusFile,'utf8'));
 if(state.schema!=='asc-host-session/v1'||state.host!=='claude-subagent'||state.status!=='prepared'||state.outputDir!==outputDir)throw Error('Only a prepared claude-subagent output directory can be completed');
 const save=()=>publishStatus(statusFile,state);
 state.status='running';state.agentId=agentId;
 try{save();
 try{
  const files=findSubagentRecord(agentId,configDirectory);
  if(!files.length&&subagentTranscriptNotSaved(agentId,configDirectory))throw Error(`Subagent transcript is missing for a finished agent ${agentId} (only its meta.json under ${path.join(configDirectory,'projects')}): likely the parent session does not save session records, or the transcript was moved or deleted`);
  if(files.length!==1)throw Error(`Subagent record ${files.length?'is ambiguous':'is missing'} for agent ${agentId} under ${path.join(configDirectory,'projects')}`);
  const run=readSubagentRecord({file:files[0],agentId,requestFile:state.request,startedAt:state.startedAt});
  state.subagent={record:files[0],sha256:run.sha256,cwd:run.cwd,tools:run.tools,model:run.model,prompt:run.prompt,response:run.responseSource,hostAdded:run.hostAdded,rejectedTools:run.rejectedTools};
  // The session that ran the subagent must be one whose definitions were checked, and still are.
  const location=sessionLocation(state.targetDirectory);
  const roots=subagentRoots(fs.realpathSync(run.cwd),location);
  if(!roots.required.every(root=>state.agent.parentRoots.includes(root)))throw Error(`Subagent record ran in ${run.cwd}, whose project root was not checked when the request was prepared`);
  // From here the response is the subagent's own; later checks keep it but fail the run.
  const resultFile=path.join(outputDir,'result.txt'),response=noQuestionCompatible(run.response+'\n',state);
  publishFile(resultFile,response,{exclusive:true});
  completeReviewRecord(state.review,response,state.diff);
  reviewAgentCheck({...roots,configDirectory});
  if(location.targetHead!==state.targetHead)throw Error('Target HEAD changed during session');
  if(state.review&&'branch' in state)assertReviewBranch(state.targetDirectory,state.branch);
  assertTreeUnchanged({targetDirectory:state.targetDirectory,targetHead:state.targetHead,diff:state.diff,review:state.review});
  // ASC's re-check line only on a completed run: a failed one cannot be continued with --previous-review.
  const resultText=withRemediationNote(response,state);
  if(resultText!==response){publishFile(resultFile,resultText);completeReviewRecord(state.review,resultText,state.diff);}
  state.status='completed';
 }catch(error){state.status='failed';state.error=error.message;state.failure=diagnoseFailure({error:error.message,outputDir});}
 state.completedAt=new Date().toISOString();writeFinalReviewStatus(statusFile,state);
 }catch(error){throw startedError(error,outputDir);}
 return state;
}

/** Roots whose definitions a parent session in `parentCwd` may load, for a target at `location`. */
function subagentRoots(parentCwd,location){
 const parentRoot=claudeProjectRoot(parentCwd),between=[];
 for(let dir=parentCwd;dir!==parentRoot&&dir.startsWith(parentRoot+path.sep);dir=path.dirname(dir))between.push(dir);
 return {required:[parentRoot],optional:[location.cwd,location.targetDirectory,...between]};
}

const RULES_FALLBACK='Read the target\'s applicable AGENTS.md/CLAUDE.md and nested project rules before work.';
/**
 * #2179 (owner decision 4, 2026-12-11): the rules the Reviewer reads first, named in the instruction. In 10 of 12 bench
 * trials the Reviewer searched the whole worktree for rule files (4-8k characters of listing of the distributed package).
 * The list is the project context ASC selects for the reviewed paths (start --path) and the package's review.md, each
 * only when it is a file inside targetDirectory (the Reviewer reads nothing outside it). Without changed paths nested
 * rules are not scanned, and an unreadable context (a symlink, a bad manifest) gives the old sentence, never a failure.
 */
export function reviewRulesNote(targetDirectory,paths=[],packageRoot,inline){
 const told=RULES_INLINE[inline]??'';
 if(paths===null)return RULES_FALLBACK+told;
 let context;try{context=projectContext(targetDirectory,paths);}catch{return RULES_FALLBACK+told;}
 const rules=context.references.map(item=>item.path),index=context.notices.some(notice=>notice.startsWith('Project rules directory exists without context.json'));
 // #2179: with the Reviewer's part in the request review.md is not listed.
 const review=told?null:reviewRulesFile(targetDirectory,packageRoot);
 const list=[...rules,...(review&&!rules.includes(review)?[review]:[])];
 if(!list.length&&!index)return RULES_FALLBACK+told;
 // #2224: most of review.md is the parent's procedure (routes, launch, remediation order); the request carries the rest.
 const named=item=>`${JSON.stringify(item)}${item===review?REVIEW_PART:''}`;
 return `${list.length?`Before work, read these rules in targetDirectory, which ASC selected for the reviewed paths (the project context${review?' and the ASC review rules':''}): ${list.map(named).join(', ')}. `:''}${index?'.agent-skill-chain/project has no context.json: read its index and the rules in it that apply. ':''}${paths.length?'You need not search the worktree for other rule files; read another one when a listed rule or the change names it.':'Nested AGENTS.md/CLAUDE.md under the changed paths are not listed: read those that apply.'}${told}`;
}
const REVIEW_MD='skills/asc/references/review.md',REVIEWER_HEADING='Reviewerが確かめること',REVIEW_PART=` (the Reviewer's part: 「${REVIEWER_HEADING}」)`;
/**
 * #2179 (v0.5.417, 36 trials): reading review.md whole was 22% of a Reviewer's cost (about 7k tokens, most of it the
 * parent's procedure), in first reviews and re-checks alike. A first review's request now carries the Reviewer's part
 * itself: the items of review.md「Reviewerが確かめること」 and the questions of implementation.md「テストを足すとき」 that
 * one of them names, read from the package (one source; so they also reach a target that holds no copy of the file,
 * which #2224 could not list). A re-check carries the items it uses (RECHECK_LEADS below).
 * A package without one of the blocks gives '' and the caller lists the file as before (never a silent nothing).
 */
// A re-check is a new session that holds nothing of the first review (independent check, 2026-12-14), so it gets the
// items it uses too: how to read the target, the viewpoints and the form of a finding, and the questions on tests (a
// remediation adds tests). The two items on the Issue's completion criteria were matched in the first review and are
// outside a re-check's scope (the previous findings, the remediation diff and its regressions), so it gets neither.
// 根拠: the rules of review-method.md (which review.md's lead used to send the Reviewer to, through two files) that a
// Reviewer needs without following the links: derive the expected behaviour independently, check defences outside the diff
// as counter-evidence, tell reproduced from static from unconfirmed, follow a validated value to its use, lowered criteria.
// Independent review of #2179 (M1, 2026-12-14): the Reviewer no longer follows review.md's lead to
// review-and-remediation/SKILL.md and review-method.md, so every rule of those two that a Reviewer's detection uses is
// held in the items in short words (観点: the behaviours to choose from; 設計: the design viewpoints; 根拠 and 指摘と報告:
// evidence, past findings, what a finding and the report hold). A test holds the words in both requests.
const RECHECK_ITEMS=6;
const RULE_LEADS=['**実体**：','**観点**：','**設計**：','**根拠**：','**指摘と報告**：','**テスト**：','**完了の基準**：','**repositoryの外での観測**：'],RECHECK_LEADS=RULE_LEADS.slice(0,RECHECK_ITEMS);
const REVIEWER_LABEL=`${REVIEW_MD}#${REVIEWER_HEADING}`;
// Each item is read as its own block (guidanceOf gives a block whole or null, and bounds each one, GUIDANCE_MAX_BYTES):
// an item that is missing or over the bound gives null for the whole, never a request with part of the rules.
function reviewerRules(recheck,packageRoot){
 const parts=(recheck?RECHECK_LEADS:RULE_LEADS).map(lead=>guidanceOf({file:REVIEW_MD,heading:REVIEWER_HEADING,leads:[lead],label:REVIEWER_LABEL},packageRoot));
 return parts.some(part=>!part)?null:{source:REVIEWER_LABEL,text:parts.map(part=>part.text).join('\n')};
}
const TEST_QUESTIONS={heading:'テストを足すとき',lead:'テストを足す・変える前と'};
const RULES_INLINE={
 section:` The ASC review rules for the Reviewer are in the request under "## ASC review rules": do not read ${REVIEW_MD} for them, also when the request names that file (the rest of it is the parent's procedure).`,
};
export function reviewRulesSection(targetDirectory,packageRoot=defaultPackageRoot(),recheck=false){
 const rules=reviewerRules(recheck,packageRoot),tests=guidanceOf(TEST_QUESTIONS,packageRoot);
 if(!rules||!tests)return '';
 // The links are written relative to review.md: its place in the target when the Reviewer can read it there.
 const at=reviewRulesFile(targetDirectory,packageRoot);
 const links=at?`Its links are relative to ${JSON.stringify(at)} in targetDirectory; read a linked file only when a judgment needs it.`:'The files its links name may not be in targetDirectory; read one only when it is there and a judgment needs it.';
 const what=recheck?`What the Reviewer checks in a re-check (${rules.source}: the items a re-check uses, each whole; the scope of this re-check, given below, limits what you report)`:`What the Reviewer checks (${rules.source}, given whole here)`;
 return `\n\n## ASC review rules\n${what}. ${links}\n\n${rules.text}\n\n${tests.source}\n${tests.text}\n`;
}
/**
 * review.md as a path relative to targetDirectory that the Reviewer can read, or null. The Claude Reviewer reads only
 * targetDirectory (--restricted, no --add-dir), so a file outside it is never listed. #2224: in all 43 Reviewer sessions of
 * v0.5.408 none was listed: the parent ran the primary checkout's CLI and the target is a worktree, so the package's file
 * is outside. In order: the package's own file inside the target; the shared copy a project install holds
 * (.agent-skill-chain/skills/…, project-assets) in the target; for a package that is a checkout of the target's
 * repository (this repository's own bin), the same path in the target. An install kept only in the primary checkout
 * (not committed) has no copy in the worktree: nothing is listed.
 */
function reviewRulesFile(targetDirectory,packageRoot=defaultPackageRoot()){
 // Only a regular file whose real path is inside the target: a symlink to a file outside is not listed (#2247 CodeRabbit).
 const inside=relative=>{
  if(!relative||relative.startsWith('..')||path.isAbsolute(relative))return false;
  try{const real=fs.realpathSync(path.join(targetDirectory,relative)),from=path.relative(fs.realpathSync(targetDirectory),real);return Boolean(from)&&!from.startsWith('..')&&!path.isAbsolute(from)&&fs.statSync(real).isFile();}catch{return false;}
 };
 const root=path.resolve(packageRoot),source=skillFile(REVIEW_MD,root);
 const common=dir=>{try{return fs.realpathSync(gitPathOutput(git(dir,['rev-parse','--path-format=absolute','--git-common-dir'])));}catch{return null;}};
 const managed=path.basename(root)==='managed-runtime'&&path.basename(path.dirname(root))==='.agent-skill-chain';
 const candidates=[()=>path.relative(targetDirectory,source),()=>`.agent-skill-chain/${REVIEW_MD}`,
  ()=>{if(managed)return null;const at=path.relative(root,source),repo=common(root);return repo&&repo===common(targetDirectory)?at:null;}];
 for(const candidate of candidates){const relative=candidate();if(inside(relative))return relative.split(path.sep).join('/');}
 return null;
}

/**
 * #2179 (first-review convergence): in 5 of 6 initial reviews, 13.2k of the Reviewer's 13.4k characters of Glob results
 * were the paths of the ASC install in the target (.agent-skill-chain/, the Skill entries), about 0.04 USD a review.
 * A sentence not to list or search it, only when the reviewed paths are known and none is in the install or in the
 * hook settings (.claude/settings*.json, whose hooks run the install): a diff that changes ASC or its hooks keeps the
 * Reviewer free to follow them. Initial reviews only: a re-check sees the remediation diff, not the PR's whole change,
 * so it cannot tell whether the PR changes them.
 * Independent review M1: the install is only what project-assets writes (ascInstallScope, from its catalog), which both
 * the sentence and the check of the reviewed paths use. What the project owns under .agent-skill-chain/ (project/,
 * project-policy.json, light-path.json, …) and the user's own Skills stay readable, and so does a file of the install that
 * the request, a rule or the change names (as in reviewRulesNote). No catalog: no sentence.
 */
export function ascInstallNote(paths,packageRoot=defaultPackageRoot()){
 if(!Array.isArray(paths)||!paths.length)return '';
 const scope=ascInstallScope(packageRoot);
 if(!scope)return '';
 // Directories (ending in /) and the hook settings are prefixes, the other names whole files. '/' before each: a
 // subdirectory target (app/.claude/…) is matched, a look-alike (my.claude/…) is not.
 const names=[...scope.copy,...scope.hosts.flatMap(host=>scope.skills.map(name=>`${host}/skills/${name}/`)),scope.agent];
 const prefixes=[...names.filter(name=>name.endsWith('/')),EDIT_HOOK_PATH.replace(/\.json$/,'')],files=names.filter(name=>!name.endsWith('/'));
 const touched=paths.some(p=>{const at='/'+String(p).replaceAll('\\','/');return prefixes.some(name=>at.includes('/'+name))||files.some(name=>at.endsWith('/'+name));});
 const copy=scope.copy.map(name=>name.slice('.agent-skill-chain/'.length));
 return touched?'':` Do not list or search the ASC install, which this diff does not change: its copy .agent-skill-chain/{${copy.join(',')}}, its Skill entries {${scope.hosts.join(',')}}/skills/{${scope.skills.join(',')}}/ and ${scope.agent}. The other files there are the project's. Read a file of it only when the request, a rule or the change names it.`;
}

/**
 * The reviewed paths (relative to the repository top level, as reviewDiff records them) relative to targetDirectory,
 * for reviewRulesNote: a subdirectory target keeps only the paths under it (#2247 review M2). null when Git cannot
 * name the target's prefix, so the old sentence is used.
 */
export function targetRelativePaths(targetDirectory,paths){
 if(!paths.length)return [];
 let prefix;try{prefix=gitPathOutput(git(targetDirectory,['rev-parse','--show-prefix']));}catch{return null;}
 return prefix?paths.filter(item=>item.startsWith(prefix)).map(item=>item.slice(prefix.length)).filter(Boolean):paths;
}

// #2179 (v0.5.408 bench): 2 of 20 parents launched a re-check on a commit whose tests failed and spent a round on it.
// Before a re-check (every host; not a first review, not --complete) ASC runs the testCommand that
// .agent-skill-chain/light-path.json declares at the reviewed HEAD once, from the worktree root, as risk-check runs it (the
// argv as declared, no shell: `npm test` keeps its pre/post scripts), with probe's runner (own process group, CI=1, killed
// at the bound). A failure stops before any output, so the same command runs the re-check once the fix is committed.
// A declaration ASC cannot read (as risk-check's localConfig: an unreadable or non-object file; here also a testCommand
// that is not a non-empty argv of strings) and a command that cannot start stop too (fail closed, #2179 review M1), except
// that on Windows a command that cannot start warns and launches: spawn without a shell cannot start npm's .cmd there, and
// a stop would leave no re-check at all. No file, or no testCommand (absent or null), runs nothing.
// The bound is review-run's (testTimeout): the base's testTimeoutMs, 30 minutes without one (#2639: a fixed 10 minutes cut
// a correct, slower suite on every re-check). Read at `base` (the first review's), not at HEAD: the change under review
// cannot lengthen its own limit. timeoutMs (the in-process option recheckTestTimeout, for tests only) replaces it.
// Over the bound: warn and launch, the result recorded as unconfirmed (status.json recheckTest, the request, review-run's
// verification.json), never as passed (#2639: kept; 'stop' would make it stop).
const RECHECK_TEST_UNDECIDED='warn';
const RECHECK_STOP='ASC host-session: 再確認を起動していない。';
/** {ran}: whether the command ran (the caller then takes the diff and the counts again); throws the stop. bound: runOnce's
 * (the in-process option recheckTestBound, for tests only). */
export async function recheckTestGate({targetDirectory,targetHead,base=null,timeoutMs,platform=process.platform,decide,bound,slot=null}){
 let root=null,config;
 try{root=gitPathOutput(git(targetDirectory,['rev-parse','--show-toplevel']));config=localConfig(root,targetHead);}catch{config={invalid:true};}
 if(config===null||(!config.invalid&&(config.testCommand===undefined||config.testCommand===null)))return {ran:false};
 if(!root)throw Error(`${RECHECK_STOP}.agent-skill-chain/light-path.jsonをHEAD ${targetHead.slice(0,12)}で読めない（gitでworktreeの根を読めない）。gitで対象のworktreeを読めることを確かめてから、同じコマンドで再確認を起動する。`);
 if(config.invalid||!hasTestCommand(config))throw Error(`${RECHECK_STOP}.agent-skill-chain/light-path.jsonをHEAD ${targetHead.slice(0,12)}で読めない（${config.invalid?'JSONのobjectとして読めない':'testCommandが空でない文字列の配列でない'}）。宣言を直して（testを宣言しないならtestCommandを消して）commitしてから、同じコマンドで再確認を起動する。`);
 const shown=config.testCommand.map(x=>shellArg(x)).join(' ');
 const atBase=base?localConfig(root,base):null;
 if(timeoutMs===undefined){
  const limit=testTimeout(atBase);
  if(limit.stop)throw Error(`${RECHECK_STOP}${limit.stop.replace(/^ASC review-run: /,'').replace('testしていない。Reviewerを起動していない。','testしていない。')}`);
  timeoutMs=limit.ms;
 }
 // The grace after a stop is review-run's (the base's testStopGraceMs); without one a stop sends SIGKILL at once, as before.
 const grace=testStopGrace(atBase);
 if(grace.stop)throw Error(`${RECHECK_STOP}${grace.stop.replace(/^ASC review-run: /,'').replace('testしていない。Reviewerを起動していない。','testしていない。')}`);
 const state=()=>{const lines=git(root,['status','--porcelain=v1','-z','--no-renames','--untracked-files=normal'],{maxBuffer:16*1024*1024}).split('\0').filter(Boolean);return {head:git(root,['rev-parse','HEAD']).trim(),tracked:lines.filter(line=>!line.startsWith('?? '))};};
 // The declared argv runs here and not through the Bash tool: the guards judge it first, and a deny stops before
 // anything starts.
 const guard=startedCommandDecision(config.testCommand,root,decide);
 if(guard)throw Error(`${RECHECK_STOP}宣言されたtest（${shown}）は、Bashで実行すればASCのguardが拒否する命令である（${String(guard.reason).replace(/\s+/g,' ').slice(0,200)}）。起動していない。.agent-skill-chain/light-path.jsonのtestCommandを、testだけを実行する命令にしてから、同じコマンドで再確認を起動する。`);
 // #2784: a declared test that already passed on this tree (this gate's last pass, or review-run --pre-commit's run of
 // the same declared argv) is not run again: a host-session --previous-review called directly re-ran it every time.
 const reused=passedGateTest(root,config.testCommand);
 // The clean tree before the run: a pass is recorded only when the run starts and ends on it (CodeRabbit on 663681e84:
 // a test that removed an untracked input would otherwise record a pass for a HEAD it never ran clean).
 const treeBefore=cleanTree(root);
 if(reused){process.stderr.write(`ASC: 再確認の前のtest（${shown}）は、同じtree ${reused.tree.slice(0,12)}で合格済み（${reused.source}）なので実行しない。\n`);return {ran:false,reused:reused.source};}
 const before=state();
 // #2606: the machine-wide test slot first; a wait past its limit stops as a test that cannot start does.
 const lease=slot??testSlotLease({label:root});let run,slotInfo,started;
 try{
  try{slotInfo=await lease.holdAsync();}catch(error){if(['ASC_TEST_SLOT_WAIT','ASC_TEST_SLOT_SETTING'].includes(error?.code))throw Error(`${RECHECK_STOP}宣言されたtest（${shown}）を始めていない。${error.message}`,{cause:error});throw error;}
  started=Date.now();
  // The test ends with this process however it ends, SIGKILL too: the next run must not find it still running.
  run=await runOnce(root,config.testCommand,{binPath:false,timeoutMs,tail:true,endWithCaller:true,env:lease.env(),...bound?{bound}:{},...(grace.ms!==null&&{stopGraceMs:grace.ms})});
 }finally{lease.release();}
 // The time the test took and its wait for the slot, apart (a record for the report; nothing decides on it).
 const timing={testMs:Date.now()-started,slotWaitMs:slotInfo?.waitedMs??null,slots:slotInfo?.slots??null,activeAtStart:slotInfo?.active??null};
 const note=slotNote(slotInfo);
 process.stderr.write(`ASC: 再確認の前のtest（${shown}）: 試験${Math.round(timing.testMs/1000)}秒${note?`、${note}`:''}。\n`);
 if(run.error){
  if(platform!=='win32')throw Error(`${RECHECK_STOP}宣言されたtest（${shown}）を起動できない（${run.error}）。commandが見つからないか実行できない。依存の導入等で起動できるようにしてから、同じコマンドで再確認を起動する。`);
  process.stderr.write(`ASC: 宣言されたtest（${shown}）を起動できない（${run.error}）。Windowsではこのcommandをshellなしで起動できず、testを確かめていないまま再確認を起動する。\n`);
  return {ran:false,unconfirmed:`起動できない（${run.error}）`,timing};
 }
 const after=state();
 if(!run.timedOut&&run.code!==0){
  // One line (the error is the last line of stderr): the last 200 characters of the output's non-empty lines.
  const tail=String(run.tail??'').split(/\r?\n/).map(line=>line.replace(/[\x00-\x1f\x7f]/g,' ').trim()).filter(Boolean).join(' / ');
  const short=[...tail].length>200?`…${[...tail].slice(-200).join('')}`:tail;
  throw Error(`${RECHECK_STOP}宣言されたtest（${shown}）がHEAD ${targetHead.slice(0,12)}で失敗した（exit ${run.code??run.signal}。末尾：${short||'出力なし'}）。是正を直し、testを通してcommitしてから、同じコマンドで再確認を起動する。`);
 }
 // As in probe post, a run that changed the worktree is not trusted: a tracked file (or HEAD) changed stops here.
 if(after.head!==before.head||after.tracked.length){
  const paths=after.tracked.map(line=>line.slice(3));
  throw Error(`${RECHECK_STOP}宣言されたtest（${shown}）の実行で追跡fileかHEADが変わった（${paths.slice(0,5).join(', ')||'HEAD'}${paths.length>5?' 等':''}）。testが書いた変更を戻し、testが追跡fileを書かないようにしてから、同じコマンドで再確認を起動する。`);
 }
 if(run.timedOut){
  if(RECHECK_TEST_UNDECIDED!=='warn')throw Error(`${RECHECK_STOP}宣言されたtest（${shown}）が${timeoutMs} msで終わらなかった。`);
  const extend=timeoutMs<TEST_TIMEOUT_MAX_MS?`testが正しく、この上限より長くかかるだけなら、baseの.agent-skill-chain/light-path.jsonにtestTimeoutMs（ミリ秒。${TEST_TIMEOUT_MIN_MS}〜${TEST_TIMEOUT_MAX_MS}）を宣言して上限を延ばせる（作業のbranchで足しても効かない）。`:`この上限はbaseのtestTimeoutMsで宣言できる最大（${minutesSeconds(TEST_TIMEOUT_MAX_MS)}）で、これより延ばせない。`;
  process.stderr.write(`ASC: 宣言されたtest（${shown}）が上限${minutesSeconds(timeoutMs)}（${timeoutMs} ms）で終わらず止めた（経過${minutesSeconds(Date.now()-started)}）。結果が分からないまま再確認を起動し、この検証は未確認として記録する（合格としない）。${extend}\n`);
  return {ran:true,unconfirmed:`${timeoutMs} msで終わらない`,timing};
 }
 recordGateTest(root,config.testCommand,treeBefore);
 return {ran:true,timing};
}
/** #2784: the record of a declared test the re-check gate passed: the tree it ran on and its argv. */
const GATE_TEST_FILE='recheck-test.json',GATE_TEST_SCHEMA='asc-recheck-test/v1';
// #2866 (CodeRabbit on #2873): a local-check of a command that failed on a tree: no pass of it there is taken again.
const GATE_FAILED_FILE='local-check-failed.json',GATE_FAILED_SCHEMA='asc-local-check-failed/v1';
const cleanTree=root=>{try{return git(root,['status','--porcelain=v1','-z','--untracked-files=normal']).length===0?git(root,['rev-parse','HEAD^{tree}']).trim():null;}catch{return null;}};
// runDirectory is in review-record (#2904: review-run reads it without loading this module).
export {runDirectory};
const topDirectory=root=>{try{return runDirectory(gitPathOutput(git(root,['rev-parse','--show-toplevel'])));}catch{return null;}};
// #2866: `by`, who ran it ('review-run': its verification at HEAD; none: the gate), named as the pass's source.
// `tree`: the tree that was verified (review-run: its verification's HEAD); the record is kept only when the clean
// worktree is that tree now. `dir`: where the test ran (default `root`).
export function recordGateTest(root,argv,treeBefore,by=null,dir=root){
 try{const tree=cleanTree(root),state=reviewStateDir(root),ran=runDirectory(dir);if(!tree||tree!==treeBefore||!state||!ran)return;fs.mkdirSync(state,{recursive:true,mode:0o700});fs.writeFileSync(path.join(state,GATE_TEST_FILE),JSON.stringify({schema:GATE_TEST_SCHEMA,tree,command:argv,dir:ran,...(by?{by}:{})})+'\n',{mode:0o600});}catch{/* not recorded: the next gate runs the test */}
}
/** #2866 (CodeRabbit on #2873): local-check ran `argv` on `tree` and it failed: passedGateTest takes no pass of it there. */
export function recordFailedTest(root,argv,tree){
 try{
  const state=reviewStateDir(root);if(!state||typeof tree!=='string'||!tree)return;
  let kept=[];try{const old=JSON.parse(fs.readFileSync(path.join(state,GATE_FAILED_FILE),'utf8'));if(old?.schema===GATE_FAILED_SCHEMA&&Array.isArray(old.failed))kept=old.failed;}catch{/* none yet */}
  const entry={tree,command:argv};
  if(!kept.some(e=>JSON.stringify(e)===JSON.stringify(entry)))kept=[...kept.slice(-49),entry];
  fs.mkdirSync(state,{recursive:true,mode:0o700});fs.writeFileSync(path.join(state,GATE_FAILED_FILE),JSON.stringify({schema:GATE_FAILED_SCHEMA,failed:kept})+'\n',{mode:0o600});
 }catch{/* not recorded */}
}
/** #2784: {tree, source} when the clean worktree's HEAD tree passed `argv` (a declared testCommand) before: the gate's
 * own record, or review-run --pre-commit's record of the same declared argv (not a preCommitCommand pass). Else null.
 * #2866: `argv` may be a shell command (the review chain's, local-check): the record review-run wrote of its pass at
 * HEAD (recordGateTest), or the --pre-commit record of that same command whose output showed a count line.
 * (CodeRabbit on #2873) Only a pass run in the worktree's top directory (where the gate and local-check run), and none
 * of a command and tree a local-check failed on. */
export function passedGateTest(root,argv){
 const tree=cleanTree(root),dir=tree?reviewStateDir(root):null,top=tree?topDirectory(root):null;
 if(!tree||!dir||!top)return null;
 const read=name=>{try{return JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));}catch{return null;}};
 const same=v=>JSON.stringify(v)===JSON.stringify(argv);
 const failed=read(GATE_FAILED_FILE);
 if(failed?.schema===GATE_FAILED_SCHEMA&&Array.isArray(failed.failed)&&failed.failed.some(e=>e?.tree===tree&&same(e.command)))return null;
 const g=read(GATE_TEST_FILE);
 if(g?.schema===GATE_TEST_SCHEMA&&g.tree===tree&&g.dir===top&&same(g.command))return {tree,source:g.by==='review-run'?'review-runのHEADでの検証':'前回の再確認の前のtest'};
 const p=read(PRE_COMMIT_FILE);
 if(p?.schema===PRE_COMMIT_SCHEMA&&p.status==='passed'&&p.tree===tree&&p.dir===top&&p.x&&p.plan&&p.plan.preCommit===undefined&&(Array.isArray(argv)?same(p.plan.declared):typeof argv==='string'&&p.plan.command===argv&&p.x.counts?.length>0))return {tree,source:'review-run --pre-commitのtest'};
 return null;
}

/** The display name is `自動: <name>`; a caller who already wrote the prefix (or `済: `) must not get it twice. */
export function sessionDisplayName(name){
 const rest=String(name).replace(/^\s*(?:(?:済|自動):\s*)+/u,'').trim();
 if(!rest)throw Error('Session name is empty after removing the 自動: / 済: prefix; pass the name without the prefix');
 return `自動: ${rest}`;
}

const outputDirExists=(dir,cause)=>Error(`EEXIST: the output directory already exists: ${path.resolve(dir)}. Omit --output-dir to let ASC create a new directory for this run, or give a path that does not exist yet`,cause?{cause}:undefined);
const outputParentNotDirectory=(dir,cause)=>Error(`The parent of --output-dir is not a directory: ${path.dirname(path.resolve(dir))}. Omit --output-dir to let ASC create a new directory for this run, or give a path under a directory`,{cause});
/** The request note of a re-check whose declared test the gate could not confirm (recheckTestGate: `unconfirmed`). */
const unconfirmedTestNote=(targetHead,why)=>`\n## ASC verification of this HEAD\nASC ran the declared test of HEAD ${targetHead} before this re-check, and its result is not confirmed (${why}). A passed verification named elsewhere in this request is of an earlier HEAD: treat the verification of this HEAD as unconfirmed.\n`;
/** The real path of a path that may not exist yet: its nearest existing parent resolved, the rest appended. */
function realPathAhead(file){
 let at=path.resolve(file);const rest=[];
 while(!fs.existsSync(at)){const up=path.dirname(at);if(up===at)break;rest.unshift(path.basename(at));at=up;}
 let real;try{real=fs.realpathSync(at);}catch{real=at;}
 return path.join(real,...rest);
}
/** The run of the worktree's review-run record (<git-dir>/asc-review/<NNN>/review) that `outputDir` is: {stateDir, run}
 * (the run's directory name), or null (another place, or no Git). Used by the detached HEAD stop and the claim of a
 * guided review; the shape of a run's name is REVIEW_RUN_NAME, as everywhere a run is recognized (#2442). */
async function recordRunOf(targetDirectory,outputDir){
 const stateDir=outputDir===undefined?null:reviewStateDir(targetDirectory);if(!stateDir)return null;
 const rel=path.relative(realPathAhead(stateDir),realPathAhead(outputDir)),parts=path.isAbsolute(rel)?[]:rel.split(path.sep);
 return parts.length===2&&REVIEW_RUN_NAME.test(parts[0])&&parts[1]==='review'?{stateDir,run:parts[0]}:null;
}
/**
 * #2340 review 5 M1: throws unless the output directory is a run of the worktree's review-run record
 * (<git-dir>/asc-review/<NNN>/review, or a part under it), the only place a review on a detached HEAD is read again.
 */
async function detachedOutsideRecord(targetDirectory,outputDir,part){
 const root=part?part.root:outputDir;
 const stateDir=reviewStateDir(targetDirectory);
 const inside=Boolean(await recordRunOf(targetDirectory,root));
 if(inside&&(!part||(path.dirname(realPathAhead(outputDir))===realPathAhead(root)&&/^part-\d{2,}$/.test(path.basename(outputDir)))))return;
 throw Error(`The target ${targetDirectory} is on a detached HEAD (no branch is checked out), and the output directory ${outputDir===undefined?'(a new directory, no --output-dir)':path.resolve(outputDir)} is outside its review-run record (${stateDir}). The High and Medium this review leaves would be kept where neither a later review nor merge-check reads them (only a branch has a record of open findings shared by its worktrees), so it is refused. Nothing was launched. Check out the branch of this work and run the same command again: git -C ${shellArg(targetDirectory)} switch <branch> (or git -C ${shellArg(targetDirectory)} checkout <branch>); or run it through review-run, which writes inside the record`);
}
/**
 * #2442 (CodeRabbit on 23d58a2f2): a run of the worktree's review-run record (<git-dir>/asc-review/<NNN>/review) written
 * by a caller other than review-run (the new first review its guidance names) claims the whole run: its run directory
 * <NNN> is made here and must be new, so a review-run that took the same number meanwhile (its request, verification
 * and seen records) is never mixed with this review. review-run made the run directory itself (runDirOwned); a part of
 * a split review is under its own output directory.
 */
async function claimRunDirectory(targetDirectory,outputDir,options){
 if(options.runDirOwned||options.splitPart)return;
 const record=await recordRunOf(targetDirectory,outputDir);if(!record)return;
 const {stateDir,run}=record;
 fs.mkdirSync(stateDir,{recursive:true,mode:0o700});
 try{fs.mkdirSync(path.join(stateDir,run),{mode:0o700});}
 catch(error){if(error.code!=='EEXIST')throw error;throw Error(`The run directory ${path.join(stateDir,run)} of the worktree's review-run record already exists (another review took that number). Nothing was launched. Run review-run again: its guidance names the next number`,{cause:error});}
}
// #2919: one call for the reads an object id fixes (oneGitInvocation).
export function runHostSession(options){return oneGitInvocation(()=>runHostSessionNow(options));}
async function runHostSessionNow(options){
 if(options.complete)return completeSubagentReview(options);
 // #2315: one part of a review host-session split (runSplitReview): its paths (or segment) and record are given.
 const part=options.splitPart??null;
 const displayName=sessionDisplayName(part?`${options.name} 組${part.index}/${part.count}`:options.name);
 const {host,ephemeral,timeout,executable}=options,subagent=host==='claude-subagent';
 let model;
 const location=sessionLocation(options.cwd),{targetDirectory,targetHead,readHead,gitCommonDir}=location;
 // #2179 (CodeRabbit 2nd on #2313): a caller that verified one HEAD (review-run: risk-check and the test) names it, and
 // a commit since then is not reviewed as if it had been verified. Before any output.
 if(options.expectHead!==undefined&&targetHead!==options.expectHead)throw Error(`The target HEAD ${targetHead??'(not a Git target)'} is not the HEAD ${options.expectHead} given with --expect-head (a commit since it was verified). Nothing was launched; verify the new HEAD and run again`);
 // #2324: the branch whose record of open findings (review-ledger.mjs) this review reads and updates; read before any
 // output (a Git query that fails stops the launch here).
 const branch=targetHead?currentBranch(targetDirectory):null;
 if(options.allowedRetryHashes!==undefined&&(!Array.isArray(options.allowedRetryHashes)||options.allowedRetryHashes.some(hash=>typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))))throw Error('Invalid incomplete review retry evidence');
 if(options.retryInitialBase!==undefined&&(!Array.isArray(options.allowedRetryHashes)||!validBranchName(options.retryBranch)||typeof options.retryInitialBase!=='string'||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(options.retryInitialBase)))throw Error('Invalid incomplete initial review retry binding');
 if((options.allowedRetryHashes?.length||options.retryInitialBase!==undefined)&&(branch!==options.retryBranch||options.expectHead!==targetHead))throw Error('The HEAD or branch of the incomplete review changed. Nothing was launched');
 if(options.legacyClaims?.length&&(!targetHead||!branch||options.previousReviews?.length))throw Error('--claim-legacy-review requires a named Git branch and a new full review');
 const detachedBranches=targetHead&&branch===null?(part?.detachedBranches??detachedBranchesAt(targetDirectory,targetHead)):null;
 if(part&&(branch!==part.branch||targetHead!==part.targetHead))throw Error('Target branch or HEAD changed during split review');
 // #2340 review 5 M1: a detached HEAD has no branch record, so a review there is kept only in the worktree's review-run
 // record (<git-dir>/asc-review/<NNN>/review). One whose output is elsewhere (--output-dir outside it, a new directory
 // without --output-dir, or a split review there) would leave its High and Medium where no later review or merge-check
 // reads them: it is refused before anything is written or launched.
 if(targetHead&&branch===null)await detachedOutsideRecord(targetDirectory,options.outputDir,part);
 // Claude confines reads to its launch directory, so it starts (and is renamed) in the target; Codex limits reads by
 // its permission profile and keeps the primary checkout as the thread cwd for listing. A subagent runs in the
 // parent's session, whose directory is normally the primary checkout.
 const cwd=host==='claude'?targetDirectory:location.cwd;
 const rootNote=subagent?'This request is for the Claude Code subagent asc-independent-reviewer, started by the parent session. Its reads are not confined to targetDirectory: read only targetDirectory and the paths this request names.':cwd===targetDirectory?'The sessionRoot is the review target itself.':'The sessionRoot is only the launch/listing location.';
 // Claude's Reviewers have only Read, Glob and Grep: asking them to check HEAD with git made them call Bash, which the Host
 // refuses (#2193). ASC checks the HEAD and the diff itself, before and after the review.
 const headNote=rules=>host==='codex'?`Use absolute paths (or git -C targetDirectory). ${rules} Verify the target HEAD when Git is available; report a mismatch instead of reviewing another checkout.`:`Use absolute paths. ${rules} Only Read, Glob and Grep are available: do not run git or other commands. For a Git target, its HEAD and diff are given in this request, and ASC checks the HEAD again after the review.`;
 // #2611 (5): the digest of the bytes read here is the request this review was asked with (status.json promptSha256).
 const promptBytes=fs.readFileSync(options.promptFile),prompt=promptBytes.toString('utf8'),promptSha256=createHash('sha256').update(promptBytes).digest('hex');
 // #2179: a parent passed the null device (an empty request) as the request file.
 if(!prompt.trim())throw Error(`Empty session prompt: the request file ${JSON.stringify(options.promptFile)} is empty. Write the review request (procedure, requirement, target and independent checks) to a new file and pass it with --prompt-file`);
 // A re-check (--previous-review) continues a completed review: its diff is the remediation since that review's HEAD.
 // These checks, like diff errors, stop before any output.
 const previousDirs=options.previousReviews??[];
 if(previousDirs.length&&!targetHead)throw Error('previous-review requires a Git target');
 if(previousDirs.length&&branch===null)throw Error('A re-check needs the branch of the work checked out to share its open findings. Check out that branch in the same worktree and run the command again. Nothing was launched');
 // #2306: when only base merges follow a review that left no High or Medium, this is a check of their resolutions
 // (previous.resolution), not a re-check: the same command, the same limited diff, no round of re-check.
 const snapshots=new Map(),previous=previousDirs.length?previousReviews(previousDirs,{inScopeIds:options.inScopeQuestions??[],unreachedIds:options.unreachedQuestions??[],baseMerges:(previousHead,base)=>baseMergesSince({targetDirectory,targetHead,previousHead,base}),snapshots}):null;
 if(previous?.items.some(item=>typeof item.status.branch!=='string'||!item.status.branch))
  throw Error('The previous review has no identified branch. Check out the branch of this work and obtain approval for a new full review that carries the earlier findings. Nothing was launched');
 if(previous&&!sameReviewRepository(gitCommonDir,previous.items))throw Error('The previous review belongs to a different Git repository. Nothing was launched');
 if(previous&&previous.items[0].status.review.kind!=='initial'){
  const prior=loadReviewStatus(previousReviewChainFiles(previous.items.map(item=>item.outputDir),{relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots}),{snapshots});
  const chain=verifyEvidenceChain(prior,{allowOpenLast:true,relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots});
  if(!chain.ok||!sameReviewRepository(gitCommonDir,prior)||!reviewChainAncestry(gitCommonDir,chain))throw Error('The complete preceding review chain cannot be established in this Git repository. Nothing was launched');
  previous.questionPhase=chain.groups.findLast(group=>startsPhase(group.kind))?.targetHead??null;
 }
 if(previous?.items.some(item=>!relatedReviewBranches(targetDirectory,[branch],snapshots).includes(item.status.branch)))
  throw Error('A re-check must continue on the branch named by the previous review so its findings remain available to later worktrees. Nothing was launched');
 verifyRetainedSplitSnapshots(snapshots);
 // #2268: the reasons a parent gave probe for leaving a place of the same kind out go to the Reviewer (data only).
 for(const item of previous?.items??[])item.notApplicable=probeNotApplicable(item.outputDir,item.status.review.resultSha256);
 const previousOpen=previous?previous.items.reduce((sum,item)=>sum+item.status.review.verdict.high+item.status.review.verdict.medium,0):NaN;
 const sameHeadQuestion=Boolean(previous)&&sameHeadRecheck({open:previousOpen,inScope:previous.inScope?.length??0});
 if(options.verificationOnly&&previous&&!sameHeadRecheck({open:previousOpen,verificationOnly:true}))throw Error('--verification-only re-checks open High or Medium findings, and the previous review left none; without them, a question found reached is re-checked at the same HEAD with --in-scope-question alone. Nothing was launched');
 // #2502: whether the chain's first reviewed HEAD is in the base now (another change merged it) is not told here from
 // local refs: merge-check tells it with GitHub's merge base, and one re-check that cannot be merge evidence may run.
 const scope=previous?remediationScope({targetDirectory,targetHead,previousHead:previous.items[0].targetHead,base:previous.base,sameHeadQuestion,onlyBaseMerges:Boolean(previous.resolution),verificationOnly:Boolean(options.verificationOnly)}):null;
 const diffBase=scope?scope.diffBase:options.diffBase,diffPaths=part?part.paths:scope?scope.paths:options.diffPaths??[];
 if(scope&&!part&&(options.ignoredDiffBase!==undefined||options.diffBase!==undefined))process.stderr.write(`ASC: --diff-base ${options.ignoredDiffBase??options.diffBase} is ignored with --previous-review; the re-check diff is the remediation since the previous review's HEAD ${scope.diffBase}.\n`);
 // Claude's Reviewers cannot read the shared Git metadata (--restricted) or run git (subagent), so a Git target needs
 // the diff; Codex can run git in its sandbox, so the diff is optional there. Diff errors stop before any output.
 if(host!=='codex'&&targetHead&&diffBase===undefined)throw Error(`${host} requires --diff-base for a Git target`);
 if(diffBase!==undefined&&!targetHead)throw Error('diff-base requires a Git target');
 const maxBytes=options.diffMaxBytes??REVIEW_DIFF_MAX_BYTES;
 // #2843: --distribution (a first review from review-run): the paths that match the official release are left out of
 // the diff, judged here once for every part (src/distribution-match.mjs). Nothing matched: the whole change is reviewed.
 if(options.distribution&&!part&&!options.distributionExclusion)options.distributionExclusion=distributionExclusion(targetDirectory,targetHead,diffBase,options.matchDistribution);
 const makeDiff=()=>{
  if(diffBase===undefined)return null;
  try{return reviewDiff({targetDirectory,targetHead,base:diffBase,baseCommit:part?.baseCommit,paths:diffPaths,maxBytes,segment:part?.segment,split:part?.record,reduced:part?null:scope?.reduced??null,distribution:options.distributionExclusion??null});}catch(error){
   // #2315: past the limit, claude and codex split the review themselves (runSplitReview), a first review and a re-check
   // alike. The subagent route (one Agent call per request) still stops: the parent splits it with --diff-path.
   if(error.hostSessionDiagnostic&&!part&&!subagent)throw Object.assign(error,{splitReview:true});
   if(scope&&error.hostSessionDiagnostic)throw Object.assign(Error(`The remediation diff since the previous review's HEAD ${scope.diffBase} is over the ${REVIEW_DIFF_MAX_BYTES}-byte limit, and a re-check is not split. Run a full review again without --previous-review, split with --diff-base <base> --diff-path <path> (the parts must cover every changed path); merge-check then starts the chain from it.${fullReviewWay(targetDirectory,previous.base)}`),{hostSessionDiagnostic:error.hostSessionDiagnostic});
   throw error;
  }
 };
 const split=(testDone,gateNote='',gateUnconfirmed=null)=>runSplitReview({options,previous,diffBase,diffPaths,targetDirectory,targetHead,branch,detachedBranches,maxBytes,testDone,gateNote,gateUnconfirmed});
 let diff;try{diff=makeDiff();}catch(error){if(error.splitReview)return split(false);throw error;}
 if(options.retryInitialBase!==undefined&&diff?.record.mergeBase!==options.retryInitialBase)throw Error('The merge base of the incomplete review changed. Nothing was launched');
 let worktree=targetHead?worktreeState(targetDirectory):null;
 const unclean=(state,when)=>Error(`The target worktree has ${state.tracked} uncommitted tracked and ${state.untracked} untracked file(s) ${when}, and --expect-clean was given (the caller verified the committed HEAD only). Nothing was launched; commit or remove them, verify again and run again`);
 if(options.expectClean&&(!worktree||worktree.tracked+worktree.untracked>0))throw unclean(worktree??{tracked:0,untracked:0},'when the diff was taken');
 // A re-check of uncommitted tracked changes would be refused by the next re-check and by merge-check: stop before it runs.
 if(previous&&worktree.tracked>0)throw Error(`${worktree.tracked} tracked file(s) have uncommitted changes; a re-check reviews committed remediation only. Commit or discard them, then run the re-check again with the same --previous-review`);
 // #2179 (astra M2): not when the caller ran that same declared test at this HEAD in this call (review-run, whose
 // risk-check ran it: options.recheckTestDone names the HEAD), so one re-check runs the test once.
 // #2179: the declared test, once per re-check, before any output (recheckTestGate). A file it left untracked (also one
 // killed at the bound) is part of the tree the Reviewer reads, so once it ran the diff and the counts are taken again.
 // An existing --output-dir is refused before the test runs (#2179 review L1); the directory is still made after it.
 if(previous&&options.outputDir!==undefined){
  let found;try{found=fs.lstatSync(path.resolve(options.outputDir),{throwIfNoEntry:false});}catch(error){if(error.code==='ENOTDIR')throw outputParentNotDirectory(options.outputDir,error);throw error;}
  if(found)throw outputDirExists(options.outputDir);
 }
 // (CodeRabbit 3rd on 970122229) The gate's result goes to an in-process caller (review-run: onRecheckTest), which records it.
 // (CodeRabbit 5th on cddaf73c3) A gate that could not confirm the test (it could not start, or ran past its bound) is said
 // in the request too: the Reviewer may hold a passed verification of an earlier HEAD from the request file.
 // The parts of a split re-check share the one run of runSplitReview, and its note (splitPart.gateNote).
 let gateNote=part?.gateNote??'',gateUnconfirmed=part?.gateUnconfirmed??null;
 if(previous&&!part&&options.recheckTestDone!==targetHead){
  const gate=await recheckTestGate({targetDirectory,targetHead,base:previous.base,timeoutMs:options.recheckTestTimeout,platform:options.recheckTestPlatform,bound:options.recheckTestBound});
  options.onRecheckTest?.(gate);
  if(gate.unconfirmed){gateNote=unconfirmedTestNote(targetHead,gate.unconfirmed);gateUnconfirmed=gate.unconfirmed;}
  if(gate.ran){
   // (#2179 split review part-02 M1) With --expect-clean the caller verified the committed HEAD only, so a file the test
   // left stops the launch here, before any output, as each part of a split re-check stops at its first check.
   if(options.expectClean){const after=worktreeState(targetDirectory);if(after.tracked+after.untracked>0)throw unclean(after,'after the declared test');}
   try{diff=makeDiff();}catch(error){if(error.splitReview)return split(true,gateNote,gateUnconfirmed);throw error;}
   worktree=worktreeState(targetDirectory);
  }
 }
 // (astra・Fable on 970122229) A new first review of a worktree whose review-run record holds a chain with High or Medium
 // open takes those findings over (in the request and in review.carried), so a fresh review cannot drop them in silence;
 // merge-check refuses a first review that does not carry them. The parts of a split review take what runSplitReview
 // read once for all of them (splitPart.carried), so every part carries the same findings.
 // The review being made is not in the record yet (read before its output directory is made; a split review's parts
 // take what runSplitReview read before any part), so nothing of it is carried.
 const carried=part?part.carried??null:targetHead?await carriedFindings(targetDirectory,previous,branch,diff?.record.mergeBase,options.legacyClaims):null;
 // (CodeRabbit 4th) The earlier results go whole into the request, or the launch stops here (carriedSection throws).
 if(options.refuseCarriedInitial&&!previous&&carried&&!carried.statusSha256.every(hash=>(options.allowedRetryHashes??[]).includes(hash)))throw Object.assign(Error('An earlier review has open findings; an approved new full review must be started explicitly with host-session.'),{code:'ASC_OPEN_FINDINGS'});
 const carriedQuestions=part?part.carriedQuestions??[]:targetHead?carriedQuestionRecords(targetDirectory,targetHead,diff?.record.mergeBase,branch,previous,detachedBranches??[]):[];
 // #2493: the earlier questions the decision owner already decided go as decided, not as questions to answer again.
 // #2510: the earlier findings the decision owner bound to a decided question go as settled, not as findings to report.
 const owner=part?{questions:part.decidedQuestions??new Map(),findings:part.decidedFindings??new Map()}:targetHead?ownerDecisions(targetDirectory,branch,previous,carriedQuestions,earlierOpenFindings(previous,carried),options):{questions:new Map(),findings:new Map()};
 const decided=owner.questions;
 const reasons=part?part.inScopeReasons??new Map():targetHead?parentInScopeReasons(targetDirectory,branch,previous,options):new Map();
 const carriedText=(carried?carriedSection(carried):'')+(previous||!carriedQuestions.length?(carriedQuestions.length?'\n\n## Earlier review questions (data; still require their PR disposition)\n'+carriedQuestions.map(q=>`${Array.from({length:q.count},(_,i)=>carriedQuestionId(q.source,i+1)).join(', ')} source ${q.source}${carriedQuestionPart(q)}\n${q.result}`).join('\n\n'):''):carriedQuestionsSection(carriedQuestions,decided))+decidedQuestionsSection(decided)+decidedFindingsSection(owner.findings);
 const review=targetHead?reviewRecord({previous:previous?.items??[],base:previous?previous.base:options.diffBase,round:previous?.round??0,worktree,resolution:previous?.resolution,delta:Boolean(previous?.delta),carried,inScope:previous?.inScope,targetHead,carriedQuestions,questionPhase:previous?.questionPhase,decidedFindings:owner.findings}):null;
 // The rules to read come from the reviewed paths, so the instruction is written after the diff; a re-check adds the
 // paths only its base-side diff shows (#2247 CodeRabbit).
 // #2179: a review of a Git target carries the Reviewer's part of review.md in the request (reviewRulesSection; a
 // re-check the items it uses), and the instruction says not to read the file. A target without Git (no verdict
 // section either) and a package without the blocks list the file as before.
 const reviewRules=review?reviewRulesSection(targetDirectory,undefined,Boolean(previous)):'';
 const reviewedPaths=[...new Set([...(diff?.record.coveredPathList??[]),...(scope?.baseSidePaths??[])])],rulePaths=targetRelativePaths(targetDirectory,reviewedPaths);
 // #2179 (x2179shape arm P): a first review by the Claude Host carries the files the Reviewer reads on every path
 // (review-context.mjs). Not a re-check (it sees only the remediation diff, as before), not the subagent or Codex (not
 // measured). Without a diff, past its time bound or on an error there is no section and the review runs as before.
 const context=!review?null:previous?{text:'',record:{attached:false,reason:'re-check'}}:host!=='claude'?{text:'',record:{attached:false,reason:'host'}}:reviewContextSection({targetDirectory,targetHead,diff:contextDiff(diff),selectRulePaths:()=>contextRulePaths(targetDirectory,rulePaths),limits:options.reviewContextLimits});
 const contextNote=context?.text?' The files given whole under "## ASC review context" in the request count as read, rule files included.':'';
 const targetInstruction=`ASC session location: ${JSON.stringify({sessionRoot:cwd,targetDirectory,targetHead})}. ${rootNote} Review and read files in targetDirectory, never substitute the primary checkout or another worktree. ${headNote(reviewRulesNote(targetDirectory,rulePaths,undefined,reviewRules?'section':undefined))}${contextNote}${diff&&!previous?ascInstallNote(reviewedPaths):''} Do not modify files or use external write tools.`;
 // #2161: a diff that changes authorization lines also carries the authorization review rules (nothing otherwise).
 // A Git review ends with the verdict format; a re-check also carries the previous findings and its limited scope.
 // #2179: a first review of a Git target also carries what the implementer recorded before writing (the scenarios as
 // test names) and where to look (src/method-check.mjs; '' when there is nothing to read).
 const methodNote=review&&!previous&&options.diffBase!==undefined?methodReviewSection(targetDirectory,options.diffBase):'';
 // The context goes before the diff, so the diff block stays just before the verdict format.
 // #2179 (M3 of the #2323 consultation): the paths risk-check finds by the text of the committed files at the reviewed
 // HEAD (a canDelete whose changed line names nothing), so the rules reach the Reviewer, and are recorded for the
 // remediation rules after the review. A part of a split review (--diff-path) reads its own paths only.
 // #2661: with how each was found, so the request names where (the path, the lines and the word), not only which.
 const enclosedHits=diff?.record.mergeBase&&targetHead?localAuthorizationHits(targetDirectory,diff.record.mergeBase,diff.record.paths.length?diff.record.coveredPathList:undefined,targetHead):[],enclosedAuthorization=enclosedHits.map(h=>h.path);
 const body=prompt+gateNote+reviewRules+methodNote+(diff?reviewAuthorizationSection(diff.text+(scope?.baseSideDiff?`\n${scope.baseSideDiff}`:''),undefined,enclosedHits):'')+(previous?.resolution?mergeResolutionSection({previous:previous.items,merges:previous.resolution.merges.length,base:previous.base,baseSideDiff:scope.baseSideDiff}):previous?.delta?deltaSection({previous:previous.items,mergeNote:scope.note,baseSideDiff:scope.baseSideDiff}):previous?recheckSection({round:previous.round,previous:previous.items,mergeNote:scope.note,baseSideDiff:scope.baseSideDiff,inScope:previous.inScope,earlier:previous.earlier,inScopeReasons:reasons}):'')+carriedText+(context?.text??'')+(diff?reviewDiffSection(diff,{recheck:Boolean(previous)&&!previous.delta}):''),verdict=review?verdictSection(review.kind==='remediation'?'remediation':'initial',{reached:review.inScopeQuestions??[]}):'',request=body+verdict;
 // #2260: the Reviewer model (opus for Claude unless a stronger alias is given; Codex uses --model).
 // The route 2 subagent's model is set by the parent in its Agent call, so ASC records none (preparedNextStep names it).
 const modelChoice=subagent?null:reviewModelChoice({host,requested:options.model});model=modelChoice?.model;
 // A new private directory prevents overwriting another run, symlinks, or review results. Its real path is recorded
 // because the subagent's record names the request by the path it was given.
 // #2179: trials reused a fixed /tmp directory left by an earlier run; the error names the fix (and keeps EEXIST).
 // #2179: without --output-dir, a new directory of this run (a parent read another trial's result from a shared area).
 if(options.outputDir===undefined)options={...options,outputDir:path.join(fs.mkdtempSync(path.join(os.tmpdir(),'asc-host-session-')),'review')};
 // #2179: a missing parent is created (a parent stopped with ENOENT before launch); the directory itself must still be
 // new, so an existing one (even empty) is refused and nothing is overwritten.
 // (CodeRabbit 5th on cddaf73c3) The tree the request was made from is the tree launched: with --expect-clean, a file
 // made since the diff was taken (after the re-check's test too) stops the launch before any output.
 if(options.expectClean){const now=worktreeState(targetDirectory);if(now.tracked+now.untracked>0||now.tracked!==worktree.tracked||now.untracked!==worktree.untracked||(diff&&makeDiff()?.record.sha256!==diff.record.sha256))throw unclean(now,'just before the launch (changed since the diff was taken)');}
 if(review)assertReviewBranch(targetDirectory,branch);
 assertInitialRetry(options,targetDirectory,diffBase);
 await claimRunDirectory(targetDirectory,options.outputDir,options);
 const parent=path.dirname(path.resolve(options.outputDir));
 try{fs.mkdirSync(parent,{recursive:true,mode:0o700});}
 catch(error){if(!['EEXIST','ENOTDIR'].includes(error.code))throw error;throw outputParentNotDirectory(options.outputDir,error);}
 try{fs.mkdirSync(path.resolve(options.outputDir),{mode:0o700});}
 catch(error){if(error.code!=='EEXIST')throw error;throw outputDirExists(options.outputDir,error);}
 const outputDir=fs.realpathSync(path.resolve(options.outputDir));
 const files={};
 const write=(name,data)=>fs.writeSync(files[name],data);
 const state={schema:'asc-host-session/v1',host,cwd,targetDirectory,targetHead,model:model??null,ephemeral,name:displayName,sessionId:null,status:'running',naming:subagent?'parent-request-name':ephemeral?'not-persisted':'pending',outputDir,startedAt:new Date().toISOString()};
 // #2315: the review this part belongs to (its output directory names the whole review in the re-check command), and
 // the size of its request, for the cost of splitting.
 if(part){state.split={root:part.root,index:part.index,count:part.count,name:part.name};state.requestBytes=Buffer.byteLength(request);}
 // The request file of this run, for the next re-check command in the result (remediationNote).
 if(review){state.promptFile=path.resolve(options.promptFile);state.promptSha256=promptSha256;}
 // (CodeRabbit 5th on cddaf73c3) The Git directory of the reviewed worktree, so merge-check reads the record of that
 // worktree and not of another one now at the same path (a worktree moved and an empty directory of its parent left).
 if(targetHead){const gitDir=gitPathOutput(git(targetDirectory,['rev-parse','--absolute-git-dir']));try{state.gitDir=fs.realpathSync(gitDir);}catch{state.gitDir=gitDir;}}
 // #2324: the branch whose record of open findings (review-ledger.mjs) this review reads and updates, and merge-check reads.
 if(review&&targetHead){state.branch=branch;state.gitCommonDir=gitCommonDir;if(branch===null)state.detachedBranches=detachedBranches;}
 // The launch options the printed re-check command repeats (#2247 review L1): only those that differ from the defaults.
 if(review&&!subagent){
  const executable=options.executable&&options.executable!==host?(options.executable.includes('/')?path.resolve(host==='claude'?cwd:'.',options.executable):options.executable):null;
  state.relaunch={...(executable?{executable}:{}),...(options.timeout&&options.timeout!==900000?{timeout:options.timeout}:{}),...(options.renameModel?{renameModel:options.renameModel}:{})};
 }
 // #2639: a declared test the gate could not confirm (past its bound, or not started on Windows) is recorded as such:
 // never a passed verification of this HEAD.
 if(gateUnconfirmed)state.recheckTest={verification:'unconfirmed',why:gateUnconfirmed};
 if(diff){state.diff=diff.record;if(enclosedAuthorization.length)state.authorizationPaths=enclosedAuthorization;}
 // #2471: the questions this re-check was told were not reached stay without a confirmation: the next command names them again.
 if(review&&options.unreachedQuestions?.length)state.unreachedQuestions=[...options.unreachedQuestions];
 // #2471 (independent review M1): after a route that spent no round (a delta, a check of base merge resolutions), the
 // chain's questions still without a disposition get their choice in the next command, with this review's own.
 if(review&&previous?.pendingQuestions?.length)state.chainPending=[...previous.pendingQuestions];
 if(review)state.review=review;
 // Whether the request carried the context section, its size, and the files given and left out (or why there was none).
 if(context)state.reviewContext=context.record;
 if(modelChoice)state.modelChoice=modelChoice;
 // #2313: the model route 2's Agent call is told to use (preparedNextStep), recorded so the model gate knows ASC chose it.
 if(subagent)state.agentModel=CLAUDE_REVIEW_DEFAULT_MODEL;
 const save=()=>publishStatus(path.join(outputDir,'status.json'),state);
 save();let rpc;
 // An error that leaves the try below (the catch or the finally: the last save, closing the connection) comes after
 // status.json was written and maybe after the launch: startedError marks it for the CLI.
 try{try{
  // Publish the part identity before any output file exists or a child can start. A stopped process leaves a
  // running status, not an unexplained result file. The split plan was published before this directory.
  for(const name of subagent?['request.md']:['events.jsonl','stderr.txt','result.txt','rename.stdout','rename.stderr'])files[name]=fs.openSync(path.join(outputDir,name),'wx',0o600);
  if(diff)publishFile(path.join(outputDir,diff.record.file),diff.text,{exclusive:true});
  if(diff?.fullText)publishFile(path.join(outputDir,REDUCED_FULL_FILE),diff.fullText,{exclusive:true});
  if(subagent){
   // Checked immediately before the parent starts the subagent: the definition must be the distributed one where the
   // parent runs (this command's cwd, run from the parent session), and nowhere shadowed.
   state.parentCwd=fs.realpathSync(options.parentCwd??process.cwd());
   state.agent=reviewAgentCheck({...subagentRoots(state.parentCwd,location),configDirectory:options.configDirectory??claudeConfigDirectory()});
   write('request.md',`${targetInstruction}\n\n${body}${subagentRecordSection(outputDir)}${verdict}`);state.request=path.join(outputDir,'request.md');
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
  }else if(host==='claude'){
   // The help goes to a regular file, not a pipe: Claude Code can exit before a pipe takes all of it (observed under
   // Node.js 20.12 on macOS: 8-16 KiB of 22 KiB), which hid --restricted and reported a supported Host as too old (#2029).
   const helpFile=path.join(outputDir,'help.txt'),helpOutput=fs.openSync(helpFile,'wx',0o600);let help;
   try{help=spawnSync(executable,['--help'],{cwd,stdio:['ignore',helpOutput,helpOutput],timeout:30000,env:hostEnvironment()});}finally{fs.closeSync(helpOutput);}
   if(help.error)throw Error(`Cannot run the Host: ${help.error.message}`);
   const missing=claudeMissingOptions(fs.readFileSync(helpFile,'utf8'),ephemeral);
   if(missing.length)throw Error(`Claude Code does not list ${missing.join(', ')} in --help; a version with --restricted is required`);
   // #2179: `claude auth status` calls no model. When the Host reports no login (a parent authenticated only by CLAUDE_CODE_OAUTH_TOKEN passes
   // no token to this child), stop before the launch that would fail the same way. Anything unclear (no JSON, another provider) goes on to the launch.
   const auth=spawnSync(executable,['auth','status','--json'],{cwd,encoding:'utf8',timeout:30000,env:hostEnvironment(),stdio:['ignore','pipe','ignore']});
   let login=null;try{login=JSON.parse(auth.stdout);}catch{/* not reported: launch */}
   if(login&&login.loggedIn===false&&(login.apiProvider===undefined||login.apiProvider==='firstParty'))throw Error(`Not logged in: claude auth status reports loggedIn=false (authMethod=${JSON.stringify(login.authMethod??null)}) in this command's environment; nothing was launched`);
   // Only the child gets the TTL; the rename resumes the same session with the same environment. #2224 (the owner's decision,
   // 2026-12-13): a TTL the user has set in the environment is kept; the 5-minute default applies only when none is set.
   const parentEnv=hostEnvironment(),promptCacheTtl=parentEnv.CLAUDE_CODE_PROMPT_CACHE_TTL||REVIEW_PROMPT_CACHE_TTL;
   state.sessionId=randomUUID();state.effort=claudeEffortRecord();state.promptCacheTtl=promptCacheTtl;save();
   const reviewEnv={...parentEnv,CLAUDE_CODE_PROMPT_CACHE_TTL:promptCacheTtl};
   const args=claudeReviewArguments({model,sessionId:state.sessionId,instruction:targetInstruction,ephemeral,name:state.name});
   if(review)assertReviewBranch(targetDirectory,branch);
   assertInitialRetry(options,targetDirectory,diffBase);
   const result=await command(executable,args,{cwd,input:request,timeout,env:reviewEnv,out:b=>write('events.jsonl',b),err:b=>write('stderr.txt',b)});
   state.process=result;
   // The result is read before the exit status, so that a failed or cut run still records its models and reasons.
   let response=null;try{response=JSON.parse(fs.readFileSync(path.join(outputDir,'events.jsonl'),'utf8'));}catch{/* no or partial result */}
   const ending=response&&typeof response==='object'&&response.type==='result'&&response.session_id===state.sessionId;
   if(ending){Object.assign(state,claudeResultRecord(response));save();}
   // A Host error (timeout, spawn) keeps its own fixed text, which diagnoseFailure matches exactly.
   if(result.error)throw Error(result.error);
   if(result.code!==0)throw Error(`Claude exited ${result.code}`+(result.signal?` (signal ${result.signal})`:'')+(ending?` (${claudeEnding(response)})`:''));
   const unfinished=claudeUnfinishedReason(response,state.sessionId);if(unfinished)throw Error(unfinished);
   write('result.txt',response.result+'\n');
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
   if(review&&!ephemeral)await fillMissingAnswers(state,outputDir,async prompt=>{
    let out='';
    const run=await command(executable,claudeQuestionFillArguments({model,sessionId:state.sessionId,instruction:targetInstruction,name:state.name}),{cwd,input:prompt,timeout:Math.min(timeout,QUESTION_FILL_TIMEOUT),env:reviewEnv,out:b=>{out+=b;},err:()=>{}});
    fs.writeFileSync(path.join(outputDir,'question-fill.jsonl'),out,{flag:'wx',mode:0o600});
    if(run.error||run.code!==0)throw Error(run.error??`Claude exited ${run.code}`);
    let reply=null;try{reply=JSON.parse(out);}catch{/* not a result */}
    const unfinished=claudeUnfinishedReason(reply,state.sessionId);if(unfinished)throw Error(unfinished);
    return reply.result;
   });
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
   state.naming=ephemeral?'not-persisted':'started';save();
   if(!ephemeral){
    let renameOut='';
    const renamed=await command(executable,claudeRenameArguments({sessionId:state.sessionId,name:state.name,model:options.renameModel??model}),{cwd,input:claudeRenameInput(state.name),timeout:Math.min(timeout,60000),env:reviewEnv,out:b=>{renameOut+=b;write('rename.stdout',b);},err:b=>write('rename.stderr',b)});
    const renameResult=claudeRenameRecord(renameOut);
    state.rename={...renamed,result:renameResult};state.naming=!renamed.error&&renamed.code===0&&renameResult?.isError!==true?'completed':'failed';
   }
  }else{
   // The npm launcher (bin/codex.js) runs under this Node; its package and native runtime become readable.
   const codex=resolveExecutable(executable),node=fs.realpathSync(process.execPath),script=/\.m?js$/i.test(codex);
   const launch=script?node:codex,prefix=script?[codex]:[];
   if(process.platform==='darwin')assertCodexVersion(spawnSync(launch,[...prefix,'--version'],{encoding:'utf8',timeout:30000,env:hostEnvironment()}).stdout);
   const permissionProfile=codexReviewProfileName();
   const profile=codexReviewProfileArguments({profile:permissionProfile,targetDirectory,providerRoots:codexRuntimeRoots(codex),node,readablePaths:codexReviewReadablePaths({gitCommonDir})});
   state.permissionProfile=permissionProfile;
   rpc=sessionRpc(launch,cwd,{prefix,args:profile,env:hostEnvironment(),timeout,record:line=>{
    write('events.jsonl',line);
    const message=JSON.parse(line),item=message.params?.item;
    if(message.method==='item/completed'&&message.params?.threadId===state.sessionId&&item?.type==='agentMessage'&&typeof item.text==='string')write('result.txt',item.text+'\n');
   },stderr:b=>write('stderr.txt',b)});
   // experimentalApi exposes the named-profile fields; the thread must report that profile before any turn.
   await rpc.initialize({experimentalApi:true});
   const response=await rpc.call('thread/start',{cwd,model,ephemeral,approvalPolicy:'never',permissions:state.permissionProfile,developerInstructions:targetInstruction});
   state.sessionId=response.thread?.id;if(typeof state.sessionId!=='string'||!state.sessionId)throw Error('Missing Codex thread ID');save();
   // A same-named profile extended elsewhere could widen reads, so only the unextended profile is accepted.
   const active=response.activePermissionProfile;
   if(active?.id!==state.permissionProfile||active.extends!=null)throw Error('Codex did not apply the review permission profile');
   if(!ephemeral){await rpc.call('thread/name/set',{threadId:state.sessionId,name:state.name});state.naming='started';save();}
   if(review)assertReviewBranch(targetDirectory,branch);
   assertInitialRetry(options,targetDirectory,diffBase);
   const started=await rpc.call('turn/start',{threadId:state.sessionId,input:[{type:'text',text:request}],approvalPolicy:'never',permissions:state.permissionProfile});
   const completed=await rpc.wait(message=>message.method==='turn/completed'&&message.params?.threadId===state.sessionId&&message.params?.turn?.id===started.turn.id);
   if(completed.params.turn.status!=='completed')throw Error(`Codex turn ${completed.params.turn.status}`);
   if(!fs.readFileSync(path.join(outputDir,'result.txt'),'utf8').trim())throw Error('Codex returned no response');
   if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session');
   save();
   if(!ephemeral){try{await rpc.call('thread/name/set',{threadId:state.sessionId,name:`済: ${state.name}`});state.naming='completed';}catch(error){state.naming='failed';state.renameError=error.message;}}
  }
  if(readHead&&readHead()!==targetHead)throw Error('Target HEAD changed during session (final check after naming)');
  if(review)assertReviewBranch(targetDirectory,branch);
  // The Reviewer read the files, not only HEAD: a change made to them during the run (and undone later) would leave a
  // result that no longer matches the recorded tree. The subagent route makes the same check at --complete.
  if(!subagent)assertTreeUnchanged({targetDirectory,targetHead,diff:state.diff,review:state.review});
  // The verdict line and the result hash; the subagent route records them when its response is copied (--complete).
  if(!subagent){
   const resultFile=path.join(outputDir,'result.txt'),response=fs.readFileSync(resultFile,'utf8'),resultText=withRemediationNote(noQuestionCompatible(response,state),state,ascCli(),options.smallCodeTier!==undefined?()=>options.smallCodeTier:undefined);
   if(resultText!==response)publishFile(resultFile,resultText);
   completeReviewRecord(state.review,resultText,state.diff);
  }
  state.status=subagent?'prepared':'completed';
 }catch(error){state.status='failed';state.error=error.message;state.failure=diagnoseFailure({error:error.message,outputDir});
  // #2179: route 2 after a failed re-check continues the same chain; an initial review there would restart it.
  if(host==='claude'&&previous&&/host-session claude-subagent/.test(state.failure.action??''))state.failure.action+=` この実行は再確認なので、経路2の用意にも--diff-baseでなく同じ${previous.items.map(item=>`--previous-review ${shellArg(item.outputDir)}`).join(' ')}${previous.inScope?.length?` ${previous.inScope.map(q=>`--in-scope-question ${q.id}`).join(' ')}`:''}を付ける。`;}
 finally{await rpc?.close();state.finishedAt=new Date().toISOString();try{writeFinalReviewStatus(path.join(outputDir,'status.json'),state);}finally{for(const fd of Object.values(files))fs.closeSync(fd);}}
 }catch(error){throw startedError(error,outputDir);}
 return state;
}

/**
 * #2315: a review whose diff is over the limit of one request, split by host-session instead of the caller. The parts
 * (planReviewParts) run as their own sessions, at most REVIEW_SPLIT_CONCURRENCY at once, in <output-dir>/part-NN; each
 * is a complete host-session output whose diff record names the whole split (review-evidence splitProblem). The output
 * directory holds split.json (the index --previous-review and merge-check --review-status expand to the parts) and a
 * result.txt that only joins the parts' results for reading, ending with the summed verdict. A re-check runs its
 * declared test once here, before the parts.
 */
export const REVIEW_SPLIT_CONCURRENCY=4;
async function inPool(count,limit,run){
 const out=new Array(count);let next=0;
 await Promise.all(Array.from({length:Math.min(limit,count)},async()=>{while(next<count){const index=next++;out[index]=await run(index);}}));
 return out;
}
/** The tokens a part's Host reported, when its events say (Claude: the result's usage; Codex: the last token usage). */
function partTokens(dir){
 let lines;try{lines=fs.readFileSync(path.join(dir,'events.jsonl'),'utf8').split('\n').filter(Boolean);}catch{return null;}
 for(const line of lines.reverse()){
  let message;try{message=JSON.parse(line);}catch{continue;}
  if(message?.type==='result'&&message.usage)return {input:message.usage.input_tokens??null,cacheCreation:message.usage.cache_creation_input_tokens??null,cacheRead:message.usage.cache_read_input_tokens??null,output:message.usage.output_tokens??null};
  const usage=message?.params?.tokenUsage?.total;
  if(usage)return {input:usage.inputTokens??null,cacheRead:usage.cachedInputTokens??null,output:usage.outputTokens??null};
 }
 return null;
}
async function runSplitReview({options,previous,diffBase,diffPaths,targetDirectory,targetHead,branch,detachedBranches,maxBytes,testDone,gateNote='',gateUnconfirmed=null}){
 // The checks runHostSession makes before any output, made once here (the parts would each fail on them).
 const before=worktreeState(targetDirectory);
 if(options.expectClean&&before.tracked+before.untracked>0)throw Error(`The target worktree has ${before.tracked} uncommitted tracked and ${before.untracked} untracked file(s) when the diff was taken, and --expect-clean was given (the caller verified the committed HEAD only). Nothing was launched; commit or remove them, verify again and run again`);
 if(previous&&before.tracked>0)throw Error(`${before.tracked} tracked file(s) have uncommitted changes; a re-check reviews committed remediation only. Commit or discard them, then run the re-check again with the same --previous-review`);
 if(previous&&!testDone){
  if(options.outputDir!==undefined){
   let found;try{found=fs.lstatSync(path.resolve(options.outputDir),{throwIfNoEntry:false});}catch(error){if(error.code==='ENOTDIR')throw outputParentNotDirectory(options.outputDir,error);throw error;}
   if(found)throw outputDirExists(options.outputDir);
  }
  // #2179: as in runHostSession, not when the caller ran the declared test at this HEAD (options.recheckTestDone), and
  // the gate's result goes to the caller (onRecheckTest) and an unconfirmed one into every part's request.
  if(options.recheckTestDone!==targetHead){
   const gate=await recheckTestGate({targetDirectory,targetHead,base:previous.base,timeoutMs:options.recheckTestTimeout,platform:options.recheckTestPlatform,bound:options.recheckTestBound});
   options.onRecheckTest?.(gate);
   if(gate.unconfirmed){gateNote=unconfirmedTestNote(targetHead,gate.unconfirmed);gateUnconfirmed=gate.unconfirmed;}
  }
 }
 // #2179: the open findings of an earlier chain of the worktree's review-run record, read once: every part carries them.
 // #2502: a re-check too large to split names the new first review too (a full review takes over what the chain left open).
 let plan;try{plan=planReviewParts({targetDirectory,targetHead,base:diffBase,paths:diffPaths,maxBytes,maxParts:options.diffMaxParts,distribution:options.distributionExclusion??null});}
 catch(error){if(previous&&error instanceof Error&&!error.code)error.message+=fullReviewWay(targetDirectory,previous.base);throw error;}
 if(options.retryInitialBase!==undefined&&plan.mergeBase!==options.retryInitialBase)throw Error('The merge base of the incomplete review changed. Nothing was launched');
 const carried=targetHead?await carriedFindings(targetDirectory,previous,branch,plan.mergeBase,options.legacyClaims):null;
 const carriedQuestions=targetHead?carriedQuestionRecords(targetDirectory,targetHead,plan.mergeBase,branch,previous,detachedBranches??[]):[];
 if(options.refuseCarriedInitial&&!previous&&carried&&!carried.statusSha256.every(hash=>(options.allowedRetryHashes??[]).includes(hash)))throw Object.assign(Error('An earlier review has open findings; an approved new full review must be started explicitly with host-session.'),{code:'ASC_OPEN_FINDINGS'});
 // An over-limit text stops here, before the output directory is made (each part would stop on it after).
 if(carried)carriedSection(carried);
 // #2493 (review L1): GitHub is read only for a launch that goes on.
 const owner=targetHead?ownerDecisions(targetDirectory,branch,previous,carriedQuestions,earlierOpenFindings(previous,carried),options):{questions:new Map(),findings:new Map()};
 const decidedQuestions=owner.questions,decidedFindings=owner.findings;
 const inScopeReasons=targetHead?parentInScopeReasons(targetDirectory,branch,previous,options):new Map();
 const count=plan.parts.length,startedAt=new Date().toISOString();
 const id=sha256(JSON.stringify({targetHead,mergeBase:plan.mergeBase,scope:plan.scope,parts:plan.parts}));
 let outputDir=options.outputDir??path.join(fs.mkdtempSync(path.join(os.tmpdir(),'asc-host-session-')),'review');
 assertReviewBranch(targetDirectory,branch);
 assertInitialRetry(options,targetDirectory,diffBase);
 await claimRunDirectory(targetDirectory,outputDir,options);
 const parent=path.dirname(path.resolve(outputDir));
 try{fs.mkdirSync(parent,{recursive:true,mode:0o700});}
 catch(error){if(!['EEXIST','ENOTDIR'].includes(error.code))throw error;throw outputParentNotDirectory(outputDir,error);}
 try{fs.mkdirSync(path.resolve(outputDir),{mode:0o700});}
 catch(error){if(error.code!=='EEXIST')throw error;throw outputDirExists(outputDir,error);}
 outputDir=fs.realpathSync(path.resolve(outputDir));
 const names=plan.parts.map((_,index)=>`part-${String(index+1).padStart(2,'0')}`);
 const gitDir=fs.realpathSync(gitPathOutput(git(targetDirectory,['rev-parse','--absolute-git-dir']))),{gitCommonDir}=sessionLocation(targetDirectory);
 const prepared={schema:SPLIT_PLAN_SCHEMA,outputDir,targetDirectory,targetHead,branch,...(branch===null?{detachedBranches}:{}),gitDir,gitCommonDir,base:plan.base,mergeBase:plan.mergeBase,scope:plan.scope,parts:plan.parts,maxBytes,id};
 publishFile(path.join(outputDir,SPLIT_PLAN_FILE),JSON.stringify(prepared)+'\n',{exclusive:true});
 process.stderr.write(`ASC: the review diff (${plan.bytes} bytes) is over the ${maxBytes}-byte limit of one request; host-session runs it as ${count} parts (${Math.min(count,REVIEW_SPLIT_CONCURRENCY)} at once) in ${outputDir}. Pass ${outputDir} as one review to --previous-review and merge-check --review-status.\n`);
 const states=await inPool(count,REVIEW_SPLIT_CONCURRENCY,async index=>{
  const dir=path.join(outputDir,names[index]),item=plan.parts[index];
  const record={id,planSchema:SPLIT_PLAN_SCHEMA,index:index+1,count,scopePaths:plan.scope.paths,scopeSha256:plan.scope.sha256,maxBytes};
  try{return await runHostSession({...options,outputDir:dir,splitPart:{paths:item.paths,segment:item.segment,baseCommit:plan.baseCommit,record,root:outputDir,index:index+1,count,name:options.name,gateNote,gateUnconfirmed,carried,carriedQuestions,decidedQuestions,decidedFindings,inScopeReasons,branch,targetHead,detachedBranches}});}
  catch(error){return {status:'failed',outputDir:dir,stopped:error.message};}
 });
 const verdicts=states.map(state=>state.status==='completed'||state.failure?.cause==='review-question-evidence'?state.review?.verdict??null:null);
 const invalidQuestion=states.findIndex(state=>state.failure?.cause==='review-question-evidence'||state.status==='completed'&&state.review?.verdict&&reviewQuestionProblem(fs.readFileSync(path.join(state.outputDir,'result.txt'),'utf8'),state.review,{saved:true}));
 const missingVerdict=states.findIndex(state=>state.status==='completed'&&!state.review?.verdict);
 const completed=states.every(state=>state.status==='completed'&&state.diff?.baseCommit===plan.baseCommit&&state.diff?.mergeBase===plan.mergeBase)&&invalidQuestion<0&&missingVerdict<0,sum=key=>verdicts.reduce((total,v)=>total+(v[key]??0),0);
 const verdict=completed&&verdicts.every(Boolean)?{high:sum('high'),medium:sum('medium'),low:sum('low'),
  ...(verdicts.some(v=>Number.isInteger(v.question))?{question:sum('question')}:{})}:null;
 const parts=states.map((state,index)=>({dir:names[index],paths:plan.parts[index].paths.length,...(plan.parts[index].segment?{segment:plan.parts[index].segment}:{}),status:state.status,verdict:verdicts[index],diffBytes:state.diff?.bytes??null,requestBytes:state.requestBytes??null,tokens:partTokens(path.join(outputDir,names[index])),...(state.stopped?{stopped:state.stopped}:{}),...(state.failure?{cause:state.failure.cause}:{})}));
 const failure=invalidQuestion>=0?{cause:'review-question-evidence',action:`組${invalidQuestion+1}/${count}（${states[invalidQuestion].outputDir}）。${QUESTION_RETRY_NOTE}`,...splitQuestionDetail(states[invalidQuestion],invalidQuestion+1)}:missingVerdict>=0?{cause:'review-verdict-missing',action:`組${missingVerdict+1}/${count}（${states[missingVerdict].outputDir}）に判定行が無い。新しい--output-dirで同じレビューをやり直す。`}:splitReviewFailure(states,count);
 const first=states.find(state=>state.status==='completed'||state.failure?.cause==='review-question-evidence');
 const state={schema:SPLIT_REVIEW_SCHEMA,host:options.host,targetDirectory,targetHead,status:completed?'completed':'failed',outputDir,startedAt,finishedAt:new Date().toISOString(),
  split:{id,planSchema:SPLIT_PLAN_SCHEMA,count,maxBytes,diffBytes:plan.bytes,base:plan.base,mergeBase:plan.mergeBase,scope:plan.scope},parts,review:{kind:first?.review?.kind??null,round:first?.review?.round??null,verdict},
  ...(failure?{failure}:{}),...(states.find(s=>s.authorizationRemediation)?{authorizationRemediation:states.find(s=>s.authorizationRemediation).authorizationRemediation}:{}),...(first?.modelChoice?{modelChoice:first.modelChoice}:{}),...(gateUnconfirmed?{recheckTest:{verification:'unconfirmed',why:gateUnconfirmed}}:{})};
 // The joined result: each part's result under its heading, then one re-check line for the whole review and the summed verdict.
 const read=dir=>{try{return fs.readFileSync(path.join(dir,'result.txt'),'utf8').trim();}catch{return '';}};
 const guidance=completed&&verdict?`Pass ${outputDir} (all parts) to --previous-review and merge-check --review-status.`:'This split review has incomplete or unusable evidence. Retry the same review with a new output directory.';
 let text=`# ASC split review: ${count} parts\nThe evidence is each part's status.json and result.txt; this file only joins them. ${guidance}\n\n${names.map((name,index)=>`## ${name} (${plan.parts[index].segment?`segment ${plan.parts[index].segment.index}/${plan.parts[index].segment.count} of `:''}${plan.parts[index].paths.map(p=>p.replace(/^:\(literal\)/,'')).slice(0,20).join(', ')}${plan.parts[index].paths.length>20?`, … ${plan.parts[index].paths.length} paths`:''}): ${parts[index].status}\n${read(path.join(outputDir,name))||'(no result)'}`).join('\n\n')}\n`;
 if(invalidQuestion>=0)text+=`\n${REMEDIATION_NOTE_MARK}${QUESTION_RETRY_NOTE}\n`;
 if(verdict){
  const line=`ASC-REVIEW high=${verdict.high} medium=${verdict.medium} low=${verdict.low}${verdict.question===undefined?'':` question=${verdict.question}`}`;
  const ids=verdicts.flatMap((part,index)=>questionIdsForDiff(first.review.round,part.question??0,{...first.diff,split:{...first.diff.split,index:index+1}},index+1,first.review.questionPhase));
  const designEscalation=completed?designEscalationGroup(states.map((status,index)=>({status,result:read(path.join(outputDir,names[index]))}))):null;
  let note=null;try{note=remediationNote({...first,review:{...first.review,verdict},outputDir,parts,diff:null,resultText:line,designEscalation,findingItems:states.map((status,index)=>({status,result:read(path.join(outputDir,names[index]))})),split:{root:outputDir,index:0,count,name:options.name,questionIds:ids}},ascCli(),options.smallCodeTier!==undefined?()=>options.smallCodeTier:()=>smallCodeTierAt(targetDirectory,targetHead,diffBase));}catch(error){process.stderr.write(`ASC: no re-check line was added to result.txt: ${error.message}\n`);}
  if(note){text+=`\n${note}\n`;state.review.remediationNoteSha256=sha256(note);}
  text+=`\n${line}\n`;
 }
 publishFile(path.join(outputDir,'result.txt'),text,{exclusive:true});
 // #2324 (review N1): every part completed, so the split review now replaces what it continued or carried. A failure here
 // leaves more owed, never less: the review stays usable and the stop is said.
 publishFile(path.join(outputDir,SPLIT_INDEX_FILE),JSON.stringify(state,null,2)+'\n',{exclusive:true});
 if(completed&&verdict)removeCompletedReviewPredecessors(outputDir);
 return state;
}
