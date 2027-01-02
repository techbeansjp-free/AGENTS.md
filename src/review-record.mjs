/**
 * The review-run record of a worktree and what it still owes: where the record is (`<git-dir>/asc-review`, reviewStateDir,
 * and the run directories `<NNN>/review` named by REVIEW_RUN_NAME), how each run is judged from its files (reviewRuns),
 * and the High and Medium earlier reviews left open (openChain, additionalBranchFindings).
 *
 * review-run (which writes the record) and host-session (which launches a review into it and reads what it owes) both
 * read it here. This module is below both and imports neither, so neither has to import the other to find the record.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {REVIEW_RUN_NAME,STATE_DIR,SPLIT_INDEX_FILE,SPLIT_PLAN_FILE,entryProblem,identifiedQuestions,linkedReviewGroup,loadReviewStatus,mergeRetainedSnapshots,parseVerdict,previousReviewChainFiles,questionCountProblem,questionEvidenceProblem,readReviewSplitSnapshot,readSplitPlan,noteConcurrentChange,retainReviewInventory,retryOnConcurrentChange,reviewGroupIdentityProblem,reviewGroupProblem,reviewTransitions,transitionOf,verifyEvidenceChain,verifyRetainedSplitSnapshots} from './review-evidence.mjs';
import {DETACHED_LEDGER,currentBranch,detachedReviewRelevant,reviewWorktreeLocations,ledgerResolved,legacyResolved,legacyReviewClaim,prepareDetachedReviewQuestionClaim,prepareLegacyReviewClaim,publishDetachedReviewQuestionClaim,publishLegacyReviewClaim,readDetachedLedger,readLedger,relatedReviewBranches,reviewRetirementChain,shareJudgementReads,validDetachedBranches} from './review-ledger.mjs';
import {gitPathFile,gitPathOutput,readGitOnce,validBranchName} from './source-limits.mjs';
import {git as sessionGit,sessionLocation} from './session-location.mjs';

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
export function invalidQuestionEvidence(entry){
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
  const reopened=kind==='remediation'&&next.refused==='closed'&&asked?.length>0;
  if((!reopened&&(next.refused||next.kind!==kind))||entry.status.review.round!==(reopened?last.round+1:next.round))return false;
  // #2428 (CodeRabbit on #2431): a settled carried id may still be named by --in-scope-question; match it with its source too.
  return (asked??[]).every(question=>identifiedQuestions(evidence).some(q=>q.id===question.id&&q.source===question.statusSha256));
 }catch{return false;}
}
export {STATE_DIR};
// #2179 (astra A-H3): Git is asked about the worktree named by the argument only: inherited GIT_DIR, GIT_WORK_TREE and the
// like (as host-session's own git leaves them out) would answer for another repository.
export const gitEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
export const gitRun=(cwd,args,options={})=>readGitOnce(cwd,args,{reviewRun:true,...options},()=>spawnSync('git',['-C',cwd,...args],{encoding:'utf8',timeout:30000,env:gitEnv(),...options}));
export const git=(cwd,args)=>{const r=gitRun(cwd,args);return r.status===0?r.stdout.trim():null;};
export const gitPath=(cwd,args)=>{const r=gitRun(cwd,args);return r.status===0?gitPathOutput(r.stdout):null;};
/**
 * #2603: the record of `review-run <wt> --pre-commit` (PRE_COMMIT_FILE in the state directory) and the tree it is
 * compared with. review-run writes it (a pass with its tree, or a failure); the review-run after the commit takes the
 * tested test from it (preCommitTested of src/review-run.mjs), and the PreToolUse hook refuses a `git commit` of a tree
 * the record did not pass (commitRecordDecision of src/edit-context.mjs), which reads it here without loading review-run.
 */
export const PRE_COMMIT_FILE='pre-commit.json',PRE_COMMIT_SCHEMA='asc-review-pre-commit/v1';
const OBJECT=/^[0-9a-f]{40,64}$/;
/**
 * The tree a commit from `worktree` would record now, written through a copy of its index `index` (the real index is
 * not touched), or null. `stage`: the `git add` arguments run on the copy first (['-A'] for the tree of `git add -A`,
 * ['-u'] for `git commit -a`, [] for the index as it is). `spawn` and `deadline` (a time of `clock`) for the hook.
 */
export function stagedTree(worktree,index,{stage=['-A'],timeout=120000,deadline=Infinity,clock=Date.now,spawn=spawnSync}={}){
 if(!index)return null;
 let dir=null;
 try{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-review-run-index-'));const copy=path.join(dir,'index');
  if(fs.existsSync(index))fs.copyFileSync(index,copy);
  const env={...gitEnv(),GIT_INDEX_FILE:copy};
  const run=args=>{const left=Math.min(timeout,deadline-clock());if(!(left>0))return null;return spawn('git',['-C',worktree,...args],{encoding:'utf8',timeout:left,env,maxBuffer:16*1024*1024});};
  if(stage.length){const added=run(['add',...stage]);if(added?.status!==0)return null;}
  const tree=run(['write-tree']);
  return tree?.status===0&&OBJECT.test(String(tree.stdout).trim())?String(tree.stdout).trim():null;
 }catch{return null;}finally{if(dir)try{fs.rmSync(dir,{recursive:true,force:true});}catch{/* left in the temporary directory */}}
}
export const addAllTree=(worktree,index,options={})=>stagedTree(worktree,index,{...options,stage:['-A']});
/** The trees of the commit forms (readCommitForm of src/edit-context.mjs): index, `-a`, `git add -A` before the commit. */
const STAGES={index:[],tracked:['-u'],all:['-A']};
/**
 * What the record says of the tree a commit in `worktree` would record now (`form`: 'index' for `git commit` and
 * `--amend`, 'tracked' for `git commit -a`, 'all' after a `git add -A` of the same worktree in the call, 'unknown'
 * for a form whose tree is not read: -p, --interactive, a pathspec, -i, -o, an option not listed; HEAD's tree only when
 * both the index and the whole working tree are HEAD's): 'passed' (the last check passed on this tree), 'unchanged' (the tree is HEAD's: a
 * message-only amend, or nothing to commit), or the reason it has no pass: 'failed' (the last check stopped), 'changed'
 * (it passed on another tree, or the form's tree cannot be told), 'missing' (no check recorded), or 'unreadable' (the
 * tree could not be read in time). `stateDir` is `<git-dir>/asc-review`, `index` the worktree's index file.
 * `budget` (ms): one deadline for every git call, so the hook ends inside its 10 s bound (editHookEntry of
 * src/project-assets.mjs: a hook over it lets the call run).
 */
export function preCommitState({worktree,stateDir,index,form='index',budget=7000,clock=Date.now,spawn=spawnSync}){
 const deadline=clock()+budget;
 let record=null;
 try{record=JSON.parse(fs.readFileSync(path.join(stateDir,PRE_COMMIT_FILE),'utf8'));}catch{/* none, or not readable: missing */}
 if(record?.schema!==PRE_COMMIT_SCHEMA)record=null;
 // A form whose tree is not computed here is compared through the whole worktree: its HEAD's tree only.
 const tree=stagedTree(worktree,index,{stage:STAGES[form]??STAGES.all,deadline,clock,spawn});
 if(!tree)return 'unreadable';
 const left=deadline-clock();
 const head=left>0?spawn('git',['-C',worktree,'rev-parse','--verify','--quiet','HEAD^{tree}'],{encoding:'utf8',timeout:left,env:gitEnv()}):null;
 if(!head)return 'unreadable';
 // #2693 (review M1): a form whose tree is not computed (-p, --interactive, -i, a pathspec) records the index with some
 // of the working tree: it records HEAD's tree only when the index and the whole working tree are both HEAD's.
 if(head.status===0&&String(head.stdout).trim()===tree){
  if(STAGES[form])return 'unchanged';
  const own=stagedTree(worktree,index,{stage:STAGES.index,deadline,clock,spawn});
  if(!own)return 'unreadable';
  if(own===tree)return 'unchanged';
 }
 if(!STAGES[form])return 'changed';
 if(!record)return 'missing';
 // A record without a status is the pass of an earlier version (it was written only on a pass, with its test).
 const passed=record.status==='passed'||record.status===undefined&&record.plan&&record.x;
 if(!passed)return 'failed';
 return typeof record.tree==='string'&&OBJECT.test(record.tree)&&record.tree===tree?'passed':'changed';
}
/** #2885: `<git-dir>/asc-review` of the linked worktree `other` of the repository whose common directory is `common`, read
 * from the pointers Git itself follows (`<other>/.git`: `gitdir: <admin>`; `<admin>/gitdir` back to that file;
 * `<admin>/commondir` to `common`) without a Git child. Null when they do not say it so (a main worktree, a pointer that
 * does not lead back, another repository, anything unreadable): the caller then asks Git (reviewStateDir). */
export function linkedReviewStateDir(other,common){
 if(typeof common!=='string'||!common)return null;
 try{
  const dotGit=path.join(other,'.git');
  if(!fs.lstatSync(dotGit).isFile())return null;
  const line=/^gitdir: (.+?)\r?\n?$/.exec(fs.readFileSync(dotGit,'utf8'));if(!line)return null;
  const admin=path.resolve(other,line[1]),read=name=>path.resolve(admin,gitPathFile(fs.readFileSync(path.join(admin,name),'utf8')));
  if(fs.realpathSync(read('gitdir'))!==fs.realpathSync(dotGit)||fs.realpathSync(read('commondir'))!==fs.realpathSync(common))return null;
  return path.join(admin,STATE_DIR);
 }catch{return null;}
}
/** `<git-dir>/asc-review` of the worktree (outside its tracked and untracked files), or null outside Git. */
export function reviewStateDir(worktree){
 const result=gitRun(worktree,['rev-parse','--absolute-git-dir']);
 const dir=gitPathOutput(result.stdout??'');
 return result.status===0&&dir?path.join(dir,STATE_DIR):null;
}

export const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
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
export function reviewRuns(stateDir,snapshots=new Map(),{relevant=null,context='',branches=null}={}){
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
 // #2885: a run whose own files all name one branch none of `branches` (another chain's review, also one still being
 // written) is not judged at all: its files are not captured, so its writer neither stops nor repeats this judgement, and
 // the judgement does not grow with the other work. One whose owner those files do not tell is judged as before.
 const judged=()=>namesOf().flatMap(name=>{
  const dir=path.join(stateDir,name);
  if(Array.isArray(branches)&&otherBranchRun(dir,branches))return [];
  const own=new Map(),run=judgeRun(dir,own);return run.state==='empty'||!relevant(run,own)?[]:[{name,run,own}];
 });
 const identity=list=>JSON.stringify(list.map(({name,run})=>[name,run.state,run.statusHashes??null,(run.completedParts??[]).map(entry=>entry.statusSha256),run.problem??null]));
 const kept=judged();
 for(const {own} of kept)mergeRetainedSnapshots(snapshots,own);
 retainReviewInventory(snapshots,`review runs (relevant to ${context}):${stateDir}`,()=>identity(judged()),identity(kept),{deferred:true});
 return kept.map(({run})=>run);
}
/** #2885: whether every record file of the run `dir` (its review's status.json, split-plan.json and split.json, and each
 * part's status.json) that is there names one and the same valid branch, and that branch is none of `branches`. A file
 * that cannot be read or is not JSON, one that names no branch (an old record, a detached review) or another branch than
 * the rest, or a run with no record file: false (the run is judged in full, as before). */
export function otherBranchRun(dir,branches){
 const root=path.join(dir,'review'),claims=new Set();
 const claim=(file,{required=true}={})=>{
  let text;try{text=fs.readFileSync(file,'utf8');}catch(error){return error?.code==='ENOENT'||error?.code==='ENOTDIR';}
  let record;try{record=JSON.parse(text);}catch{return false;}
  if(!record||typeof record!=='object')return false;
  if(!('branch' in record))return !required;
  if(!validBranchName(record.branch))return false;
  claims.add(record.branch);return true;
 };
 let names;try{names=fs.readdirSync(root);}catch{return false;}
 const files=[[path.join(root,'status.json')],[path.join(root,SPLIT_PLAN_FILE)],[path.join(root,SPLIT_INDEX_FILE),{required:false}],...names.filter(name=>PART_DIR.test(name)).map(name=>[path.join(root,name,'status.json')])];
 for(const [file,options] of files)if(!claim(file,options))return false;
 if(claims.size!==1)return false;
 const [branch]=claims;return !branches.includes(branch);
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
export const plainFailure=entry=>{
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
export function splitRetryIdentity(entries,plan){
 const status=entries[0]?.status;
 if(status&&entries.some(({status})=>status.review?.kind!=='initial'||status.review.round!==0||status.review.previous?.length!==0))return null;
 return status?{head:status.targetHead,base:status.diff?.mergeBase,branch:status.branch,clean:entries.every(({status})=>status.review?.worktree?.tracked===0&&status.review?.worktree?.untracked===0)}:plan?{head:plan.targetHead,base:plan.mergeBase,branch:plan.branch,clean:true}:null;
}
// The name of a split review without its part suffix (" 組N/M"): the suffix found from its fixed first character, then
// the white space before it removed once (a pattern starting with \s* would read the run again from each position).
const splitBaseName=name=>{const text=String(name??''),suffix=/組\d+\/\d+$/u.exec(text);return suffix?text.slice(0,suffix.index).trimEnd():text;};
/** The record of a split review that review-run reads: the first part's (request, base, links, name) for the whole. */
function splitStatus(first,index,outputDir,verdict){
 return {...first,schema:index.schema,status:index.status,outputDir,parts:index.parts,split:index.split,name:splitBaseName(first.name),diff:first.diff,
  review:{...first.review,verdict,remediationNoteSha256:index.review?.remediationNoteSha256??null},authorizationRemediation:index.authorizationRemediation??null};
}
export const sha256Of=text=>createHash('sha256').update(text).digest('hex');
export const usable=run=>run.state==='ok';
export const openOf=run=>{const v=run?.status?.review?.verdict;return v?v.high+v.medium:0;};
function verifiedLinks(runs,worktree,accepted=new Map()){
 const linked=new Set(),rechecks=runs.filter(run=>usable(run)&&run.status.review.kind!=='initial');
 // #2885: with no re-check there is no link to verify, so Git is not asked (a record of another work adds no Git child).
 if(!rechecks.length)return linked;
 const commonResult=gitRun(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
 if(commonResult.status!==0)throw chainStop('ASC_CHAIN_UNREADABLE','The Git common directory cannot be established for review retirement');
 const common=gitPathOutput(commonResult.stdout);
 for(const run of rechecks){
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
export function settledTerminals(runs,gitDir,worktree,snapshots=new Map()){
 const linked=verifiedLinks(runs,worktree,snapshots);
 return new Set(runs.filter(run=>usable(run)&&openOf(run)>0).filter(run=>{
  const hashes=(run.parts??[run.outputDir]).map(dir=>sha256Of(fs.readFileSync(path.join(dir,'status.json'))));
  const source=resolutionSource(run,snapshots);if(source.branch===undefined)source.branch=legacyReviewClaim(worktree,hashes,snapshots)??undefined;
  return !hashes.some(hash=>linked.has(hash))&&legacyResolved(gitDir,hashes,source,worktree,snapshots);
 }).map(run=>run.outputDir));
}
export function relevantReviewRun(worktree,run,selected,head,base,snapshots){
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
/** #2313 (CodeRabbit 4th on 4098d42f9, review-run:177; lost when the split reviews took one shape in 89b165340): two
 * completed re-checks of the same review (the same links back) since the newest first review, or null. Which one the
 * chain continues is not known, and the newer one being clean says nothing of what the older one left open: the chain
 * (chainState) and what it owes (openChain) are not read from either one. */
export function twinRechecks(runs){
 const done=runs.filter(usable),from=Math.max(0,done.map(run=>run.status?.review?.kind).lastIndexOf('initial')),seen=new Map();
 for(const run of done.slice(from)){
  const review=run.status?.review;if(!review||review.kind==='initial')continue;
  const key=(review.previous??[]).map(link=>link?.statusSha256).sort().join(',');
  if(seen.has(key))return [seen.get(key),run];
  seen.set(key,run);
 }
 return null;
}
export const twinProblem=([a,b])=>`2 re-checks of the same review (${a.outputDir}, ${b.outputDir}): which one the chain continues, and what the other left open, is not known`;
/**
 * (astra・Fable on 970122229: the way round the chain) The review in force of the newest chain in the worktree's record
 * (owedRun) when it left a High or Medium open: {dir, files, statusSha256, high, medium, results}, else null. A new first
 * review that host-session starts there carries these findings (its request and review.carried), and merge-check takes a
 * first review that does not carry them only with that chain. A split review counts as all its parts (their status.json
 * and result.txt). A record that cannot be read throws (reviewRuns): it is not "nothing open".
 */
// (CodeRabbit 4th on 4098d42f9) What the chain owes is not decided while the record says it two ways: the call stops
// (fail closed) instead of reading "nothing open". `code` lets merge-check name the reason, not "cannot be read".
export const chainStop=(code,message)=>Object.assign(Error(message),{code});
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
function openChainOnce(worktree,{stateDir=reviewStateDir(worktree),required=false,branches,head=null,base=null,legacyOnly=false,legacyClaims=[],snapshots,deferBoundary=false,related=false}){
 if(!stateDir){if(required)throw chainStop('ASC_CHAIN_UNREADABLE',`the review record of ${worktree} cannot be found (git rev-parse --absolute-git-dir failed), so whether an earlier review left High or Medium open is unknown. Run the same command again; if it fails again, report it to the decision maker`);return null;}
 let selected=branches,branchError;
 // #2885 `related`: `branches` are already the related branches of this repository, found by the same judgement (another
 // branch's worktree read for what it owes): they are not found again for each worktree.
 try{selected??=[currentBranch(worktree,snapshots)];if(!related||!Array.isArray(branches))selected=relatedReviewBranches(worktree,selected,snapshots);}catch(error){branchError=error;}
 // #2389: another worktree's record (legacyOnly) is read only for the runs this judgement depends on (reviewRuns).
 const allRuns=reviewRuns(stateDir,snapshots,legacyOnly?{relevant:(run,own)=>relevantReviewRun(worktree,run,selected,head,base,own),context:JSON.stringify([worktree,selected??null,head,base]),branches:branchError?null:selected}:undefined);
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
  const locations=output=>reviewWorktreeLocations(output,selected);
  retainReviewInventory(snapshots,`review worktrees:${worktree}:${JSON.stringify(selected?[...selected].sort():null)}`,()=>{const result=gitRun(worktree,['worktree','list','--porcelain','-z']);return result.status===0?locations(result.stdout):null;},locations(list.stdout),{deferred:true});
  const requestedHead=head??git(worktree,['rev-parse','--verify','HEAD']);
  const commonDir=gitPath(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
  for(const record of list.stdout.split('\0\0')){
   const location=record.split('\0')[0];
   if(!location.startsWith('worktree '))continue;
   // #2610: a worktree of another branch removed meanwhile (`git worktree remove` of another session) is absent, not a
   // stop; one still being removed or moved is a change read again (bounded). A detached one, or one of this chain's branches, stops.
   const other=location.slice('worktree '.length),foreign=foreignBranchWorktree(record,selected)&&path.resolve(other)!==path.resolve(worktree);
   // #2885: another branch's worktree is found from Git's own pointers (no Git child for each one); else Git is asked.
   let otherState=(foreign?linkedReviewStateDir(other,commonDir):null)??reviewStateDir(other),reader=other;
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
   if(!otherState){
    if(foreign&&vanishedWorktree(worktree,other,record)==='gone')continue;
    throw chainStop('ASC_CHAIN_UNREADABLE',`the review record of ${other} cannot be found`);
   }
   if(otherState===stateDir)continue;
   const legacy=foreign?readForeignWorktree(worktree,other,record,snapshots,own=>openChain(reader,{stateDir:otherState,required:true,branches:selected,head:requestedHead,base,legacyOnly:true,snapshots:own,related:true}))
    :openChain(reader,{stateDir:otherState,required:true,branches:selected,head:requestedHead,base,legacyOnly:true,snapshots});
   if(legacy)ledger.push(...legacy.entries);
  }
  ledger.push(...readDetachedLedger(worktree,head,base,selected,snapshots),...readLedger(worktree,selected,{snapshots}));
 }
 const result=joinOpen([...local,...ledger]);
 // deferBoundary: the caller (merge-check) compares the deferred Git inventories at its own final boundary, after this read.
 try{verifyRetainedSplitSnapshots(snapshots,{includeDeferred:!legacyOnly&&!deferBoundary});}catch(error){throw chainStop('ASC_CHAIN_UNREADABLE',error.message);}
 return result;
}
/** #2610: whether a `git worktree list --porcelain -z` record is a worktree of a named branch none of `branches` (another
 * chain's); a detached worktree's owner cannot be told. */
export function foreignBranchWorktree(record,branches){
 const branch=record.split('\0').find(value=>value.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length);
 return Array.isArray(branches)&&validBranchName(branch)&&!branches.includes(branch);
}
/** #2610: why a worktree listed before (`listed`: its `git worktree list --porcelain -z` record) cannot be read now, read
 * afresh (no shared Git read): 'gone' when Git lists neither its path nor its branch any more (removed meanwhile);
 * 'moved' when its branch is listed under another path (`git worktree move` meanwhile) and 'removing' when its path is
 * listed but its .git entry is gone (a removal in progress): both noted as a change, so a bounded caller reads the whole
 * judgement again; else null. */
export function vanishedWorktree(worktree,other,listed){
 const list=spawnSync('git',['-C',worktree,'worktree','list','--porcelain','-z'],{encoding:'utf8',timeout:30000,env:gitEnv()});
 if(list.error||list.status!==0)return null;
 const fields=String(listed).split('\0'),entry=fields[0],branch=fields.find(value=>value.startsWith('branch refs/heads/'));
 const records=list.stdout.split('\0\0').map(record=>record.split('\0'));
 if(!records.some(record=>record[0]===entry)){
  if(branch&&records.some(record=>record.includes(branch))){noteConcurrentChange();return 'moved';}
  return 'gone';
 }
 try{fs.lstatSync(path.join(other,'.git'));return null;}
 catch(error){if(error.code!=='ENOENT')return null;noteConcurrentChange();return 'removing';}
}
/** #2610: `read(own)` of the worktree `other` of another branch (`listed`: its `git worktree list` record), in its own captures
 * `own`, joined to `snapshots` after. Removed meanwhile (Git no longer lists it), it is absent (null) instead of a stop;
 * removed after it was read and before the outer boundary reads its captures again, that is a change (the whole
 * judgement is read again, bounded, and then finds it absent). Anything else stops as before. */
export function readForeignWorktree(worktree,other,listed,snapshots,read){
 const own=new Map();shareJudgementReads(snapshots,own);let result;
 try{result=read(own);}
 catch(error){if(vanishedWorktree(worktree,other,listed)==='gone')return null;throw error;}
 for(const snapshot of own.values())if('readInventory' in snapshot){
  const again=snapshot.readInventory;
  snapshot.readInventory=pass=>{
   try{return again(pass);}
   catch(error){if(vanishedWorktree(worktree,other,listed)!=='gone')throw error;noteConcurrentChange();throw Error(`${other} was removed during the judgement`,{cause:error});}
  };
 }
 mergeRetainedSnapshots(snapshots,own);
 return result;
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
 * to the first review (a check of base merge resolutions adds links too), each once. A review is its
 * status.json, or the output directory of a split review (merge-check takes it as all its parts); a link to one part of a
 * split review is the split review. */
export function chainStatusFiles(run,snapshots=new Map()){
 return previousReviewChainFiles([run.outputDir],{relatedBranches:(target,branches)=>relatedReviewBranches(target,branches,snapshots),snapshots});
}

const PART_DIR=/^part-\d{2,3}$/;

export const isAncestor=(worktree,older,head)=>/^[0-9a-f]{40,64}$/.test(older)&&gitRun(worktree,['merge-base','--is-ancestor',older,head]).status===0;
// The temporary file of an unpublished status.json (review-evidence publishingFile, of any process).
const UNPUBLISHED_STATUS=/^status\.json\.\d+\.tmp$/;
/** An interrupted plan may establish that a blank, status-less directory never started a review. It cannot
 * establish findings or authorize a complete review. The retained statuses must belong to exactly this plan. */
export function readInterruptedSplitPlan(root,entries,blankParts=[],snapshots){
 // #2429: given the caller's captures, the Git relationships among them (deferred) are checked again at the caller's outer
 // boundary, which comes after this read, as every other inner reader leaves them (splitReview); checking them here too
 // read the same branch, aliases and worktree list once more each time. Alone, it checks them itself.
 const standalone=!snapshots;snapshots??=new Map();
 try{
  root=fs.realpathSync(root);
  const record=readSplitPlan(root,entries,{required:true,snapshots});
  const {targetDirectory,gitDir,gitCommonDir,parts}=record;
  const location=sessionLocation(targetDirectory);
  if(location.targetDirectory!==targetDirectory||location.gitCommonDir!==gitCommonDir||fs.realpathSync(gitPathOutput(sessionGit(targetDirectory,['rev-parse','--absolute-git-dir'])))!==gitDir)return null;
  const names=parts.map((_,index)=>`part-${String(index+1).padStart(2,'0')}`),nameOf=value=>path.basename(path.basename(value)==='status.json'?path.dirname(value):value);
  const selected=new Set(entries.map(({file})=>nameOf(file)));
  for(const value of blankParts){
   const name=nameOf(value),dir=path.join(root,name);
   if(!names.includes(name)||selected.has(name)||fs.realpathSync(dir)!==dir||fs.lstatSync(path.join(dir,'status.json'),{throwIfNoEntry:false}))return null;
   for(const child of fs.readdirSync(dir)){
    const info=fs.lstatSync(path.join(dir,child));
    // #2410: the first status.json written to its temporary file (publishRecord) and not published (the Host stopped
    // in between) leaves the part as one that never started a review; the reader leaves the file where it is.
    if(UNPUBLISHED_STATUS.test(child)&&info.isFile())continue;
    if(!['events.jsonl','stderr.txt','result.txt','rename.stdout','rename.stderr','request.md'].includes(child))return null;
    if(!info.isFile()||info.size!==0)return null;
   }
   selected.add(name);
  }
  const actual=fs.readdirSync(root).filter(name=>/^part-\d{2,3}$/.test(name));
  if(actual.some(name=>!selected.has(name))||selected.size!==actual.length)return null;
  verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});
  return record;
 }catch{return null;}
}


/** The files review-run keeps in each run directory `<NNN>/`: the chain's binding (its first run) and how each run was verified. */
export const BINDING_FILE='binding.json',VERIFIED_FILE='verification.json',BINDING_SCHEMA='asc-review-binding/v1';
const nonEmpty=value=>typeof value==='string'&&value?value:null;
/**
 * The command a review-run chain verifies with: the last one a re-check adopted (verification.json test, in run order:
 * a chain begun without a command, or one whose first verification showed no count line and whose re-check replaced
 * it), else the one its first review recorded (binding test). null when none.
 * review-run (before each re-check) and local-check / merge-check (the command run on the PR HEAD) share it.
 */
export const chainTestOf=(binding,adopted=[])=>adopted.map(nonEmpty).filter(Boolean).at(-1)??nonEmpty(binding?.test)??null;
/** The run directory `<...>/asc-review/<NNN>` that holds a status.json of review-run (a part's too), or null. */
export function reviewRunDirOf(file){
 const parts=path.resolve(String(file)).split(path.sep),at=parts.lastIndexOf(STATE_DIR);
 return at>=1&&REVIEW_RUN_NAME.test(parts[at+1]??'')&&parts.length>at+2?parts.slice(0,at+2).join(path.sep)||path.sep:null;
}
/**
 * How the review chain given as status.json entries (in order, the first review first) was verified, read from the run
 * directories review-run left: {test} the command (and the request.md the Reviewer read it in), {unrun:true} a chain begun
 * and kept without any test (--no-test), or {problem}. `digests` binds every file the answer was read from, so a record
 * that changes afterwards no longer matches (the caller compares them).
 */
export function chainVerification(entries){
 if(!Array.isArray(entries)||!entries.length)return {problem:'no review chain was given'};
 const dirs=[];
 for(const entry of entries){
  const dir=reviewRunDirOf(entry?.file??'');
  if(!dir)return {problem:`${entry?.file} is not in a review-run record (<git-dir>/${STATE_DIR}/<number>/), so the verification of its chain cannot be read`};
  if(!dirs.includes(dir))dirs.push(dir);
 }
 const read=file=>{try{return fs.readFileSync(file);}catch{return null;}};
 const parse=bytes=>{try{return JSON.parse(bytes);}catch{return null;}};
 const bindingBytes=read(path.join(dirs[0],BINDING_FILE)),binding=bindingBytes&&parse(bindingBytes);
 if(binding?.schema!==BINDING_SCHEMA)return {problem:`the first review has no readable ${BINDING_FILE} (${path.join(dirs[0],BINDING_FILE)}): it was not started by review-run, so no verification of the chain is recorded`};
 const records=dirs.map(dir=>{const bytes=read(path.join(dir,VERIFIED_FILE));return {dir,bytes,value:bytes&&parse(bytes)};});
 const lost=records.find(record=>!record.value||typeof record.value.verification!=='string');
 if(lost)return {problem:`${path.join(lost.dir,VERIFIED_FILE)} is missing or unreadable, so how that review was verified is unknown`};
 const digests={binding:sha256Of(bindingBytes),verifications:records.map(record=>sha256Of(record.bytes))};
 const test=chainTestOf(binding,records.map(record=>record.value.test));
 if(test){
  // The run that recorded the command: the Reviewer of that run read it in its request.md.
  const from=nonEmpty(binding.test)===test?dirs[0]:records.findLast(record=>nonEmpty(record.value.test)===test).dir;
  const request=read(path.join(from,'request.md'));
  if(request===null||!request.toString('utf8').includes(`\`${test}\``))return {problem:`the request.md of ${from} does not name the command ${JSON.stringify(test)}, so the Reviewer did not read it`};
  return {test,from,digests:{...digests,request:sha256Of(request)}};
 }
 if(binding.verification==='unrun'&&records.every(record=>record.value.verification==='unrun'&&!nonEmpty(record.value.test)))return {unrun:true,digests};
 return {problem:'the chain recorded no test command of its own (the test came from a light-path.json declaration, or the verification is unknown)'};
}
