/**
 * #2324: the High and Medium a review of a branch left open, kept where every worktree of the repository reads them
 * (`<git-common-dir>/asc-review-open/<branch key>/<key>.json`), so that a new first review in another worktree, or one
 * whose host-session output went to a directory outside the worktree's review-run record, or a split review, carries
 * them, and merge-check refuses evidence that neither continues nor carried them (openChain in review-record.mjs).
 *
 * One file per review that left High or Medium open (its key: the hashes of its status.json files), with a copy of its
 * results, so a lost output directory does not drop the findings. A completed review adds its own file when it leaves
 * High or Medium open, and marks resolved only the reviews it continued (review.previous) or carried
 * (review.carried), retaining their results and the hashes of the successor evidence: two reviews completing at once each add their own file and never write over another's. A file that
 * cannot be read is not removed and stops the reader: a record that is gone or unreadable is never "resolved".
 * Named branches have separate records. A detached review also records its findings in the common directory, with its
 * reviewed commit and whether it reviewed committed files alone. The reader uses the PR's range to select related
 * detached reviews. A re-check needs the recorded branch; branchless findings continue through a full named review.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {gitPathOutput,gitPathFile,validBranchName,ISOLATED_GIT_ARGS,isolatedGitEnv,readGitOnce} from './source-limits.mjs';
import {REVIEW_RUN_NAME,STATE_DIR,reviewSchemaOk,loadReviewStatus,verifyEvidenceChain,identifiedQuestions,validDetachedBranches,entryProblem as reviewEntryProblem,reviewGroupIdentityProblem,reviewLocationProblem,validRetainedReviewReference,linkedReviewGroup,previousReviewChainFiles,reviewTransitions,transitionOf,MERGE_RESOLUTION_KIND,DELTA_KIND,carriedScopeMatches,carriedProblem,questionCoverageProblem,readSplitPlan,resolveReviewLocation,readRetainedSplitIndex,readReviewSplitSnapshot,verifyRetainedSplitSnapshots,readReviewEvidenceFile,retainReviewInventory,noteConcurrentChange,publishRecord,parseVerdict,verifiedQuestionFailure,emptyQuestionRecord} from './review-evidence.mjs';
import {originRepository} from './delegation-check.mjs';
import {sameRepositoryName} from './question-decisions.mjs';
import {readReviewSettlement} from './merge-evidence.mjs';

export const LEDGER_DIR='asc-review-open',LEDGER_SCHEMA='asc-review-open/v1';
export const DETACHED_LEDGER=':detached';
const HEADS_PREFIX='refs/heads/';
const ENTRY_NAME=/^[0-9a-f]{64}\.json$/,HEX=/^[0-9a-f]{64}$/;
const validHead=value=>typeof value==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const sha256=text=>createHash('sha256').update(text).digest('hex');
const gitEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
const gitRun=(cwd,args,options={})=>readGitOnce(cwd,args,{ledger:true,...options},()=>spawnSync('git',['-C',cwd,...args],{encoding:'utf8',timeout:30000,env:gitEnv(),...options}));
// The patch logs compared for merge copies (#2434). A larger log fails closed: the stop asks for the mapping.
const PATCH_LOG_BYTES=256*1024*1024;
/** (CodeRabbit) The patch log of several merges and parents joined for one patch-id read. Each read is bounded by its
 * maxBuffer, the joined input is not: add() refuses a part that takes the whole past `limit` bytes (the caller stops). */
export function patchLog(limit=PATCH_LOG_BYTES){
 let text='',bytes=0;
 return {add(part){bytes+=Buffer.byteLength(part);if(bytes>limit)return false;text+=part;return true;},get text(){return text;}};
}
const stop=(code,message)=>Object.assign(Error(message),{code});
// #2389: a record read for this judgement changed while it was read; retryOnConcurrentChange repeats the whole judgement.
const changedStop=message=>{noteConcurrentChange();return stop('ASC_CHAIN_UNREADABLE',message);};

export {validBranchName} from './source-limits.mjs';
export {validDetachedBranches} from './review-evidence.mjs';

/** The branch the worktree has checked out, or null on a detached HEAD. A Git query that fails otherwise throws. */
export function currentBranch(worktree,snapshots){
 const r=gitRun(worktree,['symbolic-ref','-q','HEAD']);
 const ref=gitPathOutput(r.stdout??'');
 const branch=ref.startsWith(HEADS_PREFIX)?ref.slice(HEADS_PREFIX.length):null;
 if(r.status===0&&validBranchName(branch)||r.status===1){
  const owner=r.status===1?null:branch;
  if(snapshots)retainReviewInventory(snapshots,`checkout branch:${worktree}`,()=>JSON.stringify(currentBranch(worktree)),JSON.stringify(owner),{deferred:true});
  return owner;
 }
 throw stop('ASC_CHAIN_UNREADABLE',`the branch of ${worktree} cannot be read (git symbolic-ref: ${String(r.stderr??r.error?.message??'').trim().split('\n')[0]||`exit ${r.status}`}), so whether an earlier review of it left High or Medium open is unknown. Run the same command again; if it fails again, report it to the decision maker`);
}
export function commonDirOf(worktree){
 const r=gitRun(worktree,['rev-parse','--path-format=absolute','--git-common-dir']);
 const dir=gitPathOutput(r.stdout??'');
 if(r.status!==0||!dir)throw stop('ASC_CHAIN_UNREADABLE',`the Git common directory of ${worktree} cannot be read, so whether an earlier review of its branch left High or Medium open is unknown. Run the same command again; if it fails again, report it to the decision maker`);
 return dir;
}
/** Validate every review against the Git common directory owning the relevant ledger. A removed worktree is
 * acceptable only if its evidence recorded that common directory while the worktree existed. */
export function sameReviewRepository(commonDir,entries){
 try{
  const common=resolveReviewLocation(commonDir);
  return entries.length>0&&entries.every(({status})=>{
   if(typeof status?.targetDirectory!=='string'||!status.targetDirectory||reviewLocationProblem(status,'review'))return false;
   if(status.gitCommonDir!==undefined&&(typeof status.gitCommonDir!=='string'||resolveReviewLocation(status.gitCommonDir)!==common))return false;
   if(resolveReviewLocation(status.targetDirectory,{allowMissing:true})!==null){
    if(resolveReviewLocation(commonDirOf(status.targetDirectory))!==common)return false;
    if(status.gitDir!==undefined){const git=gitRun(status.targetDirectory,['rev-parse','--absolute-git-dir']);if(git.status!==0||typeof status.gitDir!=='string'||resolveReviewLocation(status.gitDir)!==resolveReviewLocation(gitPathOutput(git.stdout)))return false;}
    return true;
   }
   if(status.gitDir!==undefined){
    const directory=resolveReviewLocation(status.gitDir,{allowMissing:true});
    if(directory!==null&&commonOfGitDir(directory)!==common)return false;
   }
   return status.gitCommonDir!==undefined;
  });
 }catch{return false;}
}
function commonOfGitDir(gitDir){
 const directory=resolveReviewLocation(gitDir),file=path.join(directory,'commondir');
 let common;try{common=gitPathFile(fs.readFileSync(file,'utf8'));}
 catch(error){if(error.code!=='ENOENT')throw error;return directory;}
 return resolveReviewLocation(path.isAbsolute(common)?common:directory+path.sep+common);
}
/** Check ancestry inside the actual shared Git directory, even if a linked review worktree has been removed.
 * Full recorded hashes avoid ref lookup, and replacement objects cannot change the proof's ancestry. */
function reviewAncestor(commonDir,before,after){
 return validHead(before)&&validHead(after)&&gitRun(commonDir,['--no-replace-objects','merge-base','--is-ancestor',before,after]).status===0;
}
/** Confirm the actual initial scope and every adjacent HEAD in an already structurally verified chain. */
export function reviewChainAncestry(commonDir,chain){
 if(!chain?.ok)return false;
 const base=chain.initial.items[0].status.diff?.mergeBase;
 return base!==chain.initial.targetHead&&reviewAncestor(commonDir,base,chain.initial.targetHead)&&chain.groups.every((group,index)=>index===0||reviewAncestor(commonDir,chain.groups[index-1].targetHead,group.targetHead));
}
/** The same proof is required before publishing and while reading a retirement marker. */
export function reviewRetirementChain(commonDir,entries,worktree=null,snapshots){
 const standalone=!snapshots;snapshots??=new Map();
 try{commonDir??=commonDirOf(entries[0]?.status.targetDirectory);}catch{return null;}
 if(!sameReviewRepository(commonDir,entries)||entries.some(({status})=>status.review?.worktree?.tracked!==0||status.review?.worktree?.untracked!==0))return null;
 const chain=verifyEvidenceChain(entries,{allowOpenLast:true,relatedBranches:(target,branches)=>relatedReviewBranches(worktree??target,branches,snapshots),snapshots});
 if(!reviewChainAncestry(commonDir,chain))return null;
 try{verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});return chain;}catch{return null;}
}
/** Read an original status without requiring its result.txt to still exist. Only an absent file counts as lost;
 * an existing but altered, nonregular or unreadable status is contradictory evidence. */
function retainedStatus(file,expectedHash,expectedResultHash,{allowIncomplete=false,snapshots}={}){
 const directory=resolveReviewLocation(path.dirname(file),{allowMissing:true});
 if(directory!==null)file=path.join(directory,path.basename(file));
 const statusBytes=readReviewEvidenceFile(file,snapshots,{allowMissing:true});
 const resultFile=path.join(path.dirname(file),'result.txt');
 let status=null,statusSha256,result;
 if(statusBytes){
  statusSha256=sha256(statusBytes);
  if(expectedHash!==undefined&&statusSha256!==expectedHash)throw Error('The retained status hash disagrees with the ledger');
  status=JSON.parse(statusBytes.toString('utf8'));
  if(expectedResultHash!==undefined&&status.review?.resultSha256!==expectedResultHash)throw Error('The retained status disagrees with the ledger result');
 }
 const resultBytes=!allowIncomplete||expectedResultHash!==undefined||status?.status==='completed'||status?.failure?.cause==='review-question-evidence'?readReviewEvidenceFile(resultFile,snapshots,{allowMissing:true}):null;
 if(resultBytes){
  const resultHash=status?.review?.resultSha256??expectedResultHash;
  if(typeof resultHash!=='string'||!HEX.test(resultHash))throw Error('The retained result has no valid recorded hash');
  if(sha256(resultBytes)!==resultHash)throw Error('The retained result disagrees with its recorded hash');
  result=resultBytes.toString('utf8');
 }
 return status?{file:fs.realpathSync.native(file),status,statusSha256,result}:null;
}
/** Read the recorded result hash for a missing status from the durable records of the established branch.
 * This does not read resolution markers or infer a branch from commit equality. */
function retainedResultEvidence(commonDir,branches,file,targetHead,statusSha256){
 const results=new Map();
 for(const branch of branches){
  const dir=ledgerBranchDir(commonDir,branch);
  let names;try{names=fs.readdirSync(dir).filter(name=>ENTRY_NAME.test(name));}catch(error){if(error.code==='ENOENT')continue;throw error;}
  for(const name of names){
   const entry=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
   if(entryProblem(entry,branch,name))throw Error('The retained review record is invalid');
   if(entry.targetHead!==targetHead)continue;
   for(const [index,recordedFile] of entry.files.entries()){
    if(statusSha256!==undefined&&entry.statusSha256[index]!==statusSha256)continue;
    if(file!==null){
     const directory=path.dirname(recordedFile),parent=resolveReviewLocation(directory,{allowMissing:true});
     const recorded=parent!==null?path.join(parent,path.basename(recordedFile)):retainedPartLocation(directory)?.file??recordedFile;
     if(recorded!==file&&recordedFile!==file)continue;
    }
    const record={hash:entry.resultSha256[index],result:entry.results[index],association:associationSet(entry.detachedBranches)};
    results.set(JSON.stringify([record.hash,record.association]),record);
   }
  }
 }
 if(results.size>1)throw Error('The retained review records disagree on the result or detached associations');
 return results.values().next().value??null;
}
const partRetainsVerdict=part=>part?.status==='completed'||part?.status==='failed'&&part.cause==='review-question-evidence';
/** An automatic part may itself have disappeared while its parent index remains. */
function checkRetainedIndexResult(part,result){
 if(part&&result!==undefined&&(!partRetainsVerdict(part)||JSON.stringify(parseVerdict(result))!==JSON.stringify(part.verdict??null)))throw Error('The retained split index disagrees with the durable part result');
}
function retainedPartLocation(directory){
 const physical=resolveReviewLocation(directory,{allowMissing:true}),given=physical??directory,name=path.basename(given);
 if(!/^part-\d{2,3}$/.test(name))return null;
 const root=resolveReviewLocation(path.dirname(given),{allowMissing:true});
 return root===null?null:{root,name,file:path.join(root,name,'status.json')};
}
/** Even without part statuses, retained split metadata must belong to the recorded repository, branch and HEAD. */
const associationSet=branches=>branches===undefined?null:JSON.stringify([...new Set(branches)].sort());
function retainedSplitOptions(commonDir,branches,head,{requireCompleted=false,names=[],association,retainedAssociations=new Set(),snapshots,requiredEntries=[]}={}){
 return {requireCompleted,snapshots,requiredEntries,validateIdentity:({plan,index})=>{
  if(association!==undefined&&[...retainedAssociations].some(value=>value!==association))throw Error('The retained predecessor disagrees with the recorded detached review associations');
  if(plan){
   const owner=plan.branch===null?DETACHED_LEDGER:plan.branch;
   const actualAssociation=associationSet(plan.detachedBranches);
   if(plan.targetHead!==head||!branches.includes(owner)||association!==undefined&&actualAssociation!==association||[...retainedAssociations].some(value=>value!==actualAssociation)||!sameReviewRepository(commonDir,[{status:plan}])||names.some(name=>!plan.parts.some((_,offset)=>name===`part-${String(offset+1).padStart(2,'0')}`)))throw Error('The retained split plan disagrees with the recorded review identity');
  }
  if(index){
   const target=resolveReviewLocation(index.targetDirectory,{allowMissing:true});
   if(index.targetHead!==head||target!==null&&resolveReviewLocation(commonDirOf(target))!==resolveReviewLocation(commonDir)||names.some(name=>!index.parts.some(part=>part.dir===name)))throw Error('The retained split index disagrees with the recorded review identity');
  }
 }};
}
function retainedLink(link,commonDir,branches,association,snapshots){
 if(!link||typeof link.outputDir!=='string'||!link.outputDir||typeof link.statusSha256!=='string'||!HEX.test(link.statusSha256)||!validHead(link.targetHead))throw Error('Malformed preceding review link');
 const unresolved={entry:null,identity:link.outputDir};
 const identified=(entry,file)=>({entry,identity:entry?.file??file});
 const output=resolveReviewLocation(link.outputDir,{allowMissing:true});
 if(output!==null&&!fs.statSync(output).isDirectory())throw Error('The preceding review output is not a directory');
 const retainedAssociations=new Set();
 if(association!==undefined){
  const record=retainedResultEvidence(commonDir,branches,null,link.targetHead,link.statusSha256);
  if(record){if(record.association!==association)throw Error('The retained predecessor disagrees with the recorded detached review associations');retainedAssociations.add(record.association);}
 }
 const readPart=(file,expectedHash,part)=>{
  const statusExists=fs.lstatSync(file,{throwIfNoEntry:false}),record=statusExists?null:retainedResultEvidence(commonDir,branches,file,link.targetHead,expectedHash);
  if(record){if(association!==undefined&&record.association!==association)throw Error('The retained predecessor disagrees with the recorded detached review associations');retainedAssociations.add(record.association);}
  checkRetainedIndexResult(part,record?.result);
  return retainedStatus(file,expectedHash,record?.hash,{snapshots});
 };
 const part=retainedPartLocation(link.outputDir);
 if(part){
  const split=readRetainedSplitIndex(part.root,(file,row)=>readPart(file,file===part.file?link.statusSha256:undefined,row),retainedSplitOptions(commonDir,branches,link.targetHead,{requireCompleted:true,names:[part.name],association,retainedAssociations,snapshots}));
  if(split){
   const offset=split.index.parts.findIndex(item=>item.dir===part.name);
   if(offset<0||split.index.targetHead!==link.targetHead)throw Error('The preceding review part is not identified by its retained split index');
   return identified(split.entries[offset],part.file);
  }
 }
 if(output===null)return unresolved;
 const statusFile=path.join(output,'status.json');
 if(fs.lstatSync(statusFile,{throwIfNoEntry:false})){
  const direct=readPart(statusFile,link.statusSha256);
  if(!direct||direct.status.targetHead!==link.targetHead)throw Error('The preceding review link has a different HEAD');
  return identified(direct,statusFile);
 }
 const split=readRetainedSplitIndex(output,(file,row)=>readPart(file,undefined,row),retainedSplitOptions(commonDir,branches,link.targetHead,{requireCompleted:true,association,retainedAssociations,snapshots}));
 if(!split)return identified(readPart(statusFile,link.statusSha256),statusFile);
 if(split.index.targetHead!==link.targetHead)throw Error('The preceding split link has a different HEAD');
 const candidates=split.entries.map((entry,index)=>{
  const file=path.join(output,split.index.parts[index].dir,'status.json');
  const matches=entry?entry.statusSha256===link.statusSha256:Boolean(retainedResultEvidence(commonDir,branches,file,link.targetHead,link.statusSha256));
  return matches?identified(entry,file):null;
 }).filter(Boolean);
 if(candidates.length===1)return candidates[0];
 if(candidates.length||split.entries.every(Boolean))throw Error('The preceding split link does not identify its retained status');
 return unresolved;
}
/** An explicitly claimed branchless source keeps its recorded owner if an original predecessor later disappears. */
function retainedClaimOwner(commonDir,entry,branch,snapshots){
 try{
  const claim=readLegacyClaim(commonDir,entry.statusSha256,snapshots),index=claim.statusSha256.indexOf(entry.statusSha256);
  const gitDir=entry.status.gitDir??gitPathOutput(gitRun(entry.status.targetDirectory,['rev-parse','--absolute-git-dir']).stdout);
  return claim.branch===branch&&claim.targetHead===entry.status.targetHead&&index>=0&&resolveReviewLocation(claim.files[index])===entry.file&&resolveReviewLocation(claim.targetDirectory)===resolveReviewLocation(entry.status.targetDirectory)&&typeof gitDir==='string'&&resolveReviewLocation(claim.gitDir)===resolveReviewLocation(gitDir);
 }catch{return false;}
}
/** Validate retained metadata even for known-clean durable records. Missing original outputs can be tolerated
 * only for a record that already established committedOnly; a present contradiction always prevents widening. */
function cleanReviewScope(commonDir,open,snapshots){
 const knownClean=open.committedOnly===true;
 if(open.committedOnly===false||!Array.isArray(open.files)||!Array.isArray(open.statusSha256)||!open.statusSha256.length||open.files.length!==open.statusSha256.length||new Set(open.statusSha256).size!==open.statusSha256.length||open.files.some(file=>typeof file!=='string'||path.basename(file)!=='status.json')||open.statusSha256.some(hash=>typeof hash!=='string'||!HEX.test(hash)))return false;
 if(open.results!==undefined&&(!Array.isArray(open.results)||open.results.length!==open.statusSha256.length||open.results.some(result=>typeof result!=='string')))return false;
 if(!validDetachedBranches(open.detachedBranches))return false;
 const branch=open.branch===DETACHED_LEDGER?null:open.branch,roots=new Map(),recorded=new Map();
 for(const [offset,file] of open.files.entries()){
  const part=retainedPartLocation(path.dirname(file));if(!part)continue;
  if(!roots.has(part.root))roots.set(part.root,[]);roots.get(part.root).push(part.name);recorded.set(part.file,offset);
 }
 for(const root of roots.keys())readReviewSplitSnapshot(root,snapshots);
 let group=open.files.map((file,index)=>{
  const durableResult=open.results?.[index],entry=retainedStatus(file,open.statusSha256[index],durableResult===undefined?undefined:sha256(durableResult),{snapshots});
  if(entry?.status.status==='failed'&&entry.result===undefined&&durableResult!==undefined)entry.result=durableResult;
  return entry;
 }),missing=group.some(entry=>entry===null);
 if(group.some(entry=>entry&&(
  !validDetachedBranches(entry.status.detachedBranches)||associationSet(entry.status.detachedBranches)!==associationSet(open.detachedBranches)
 )))return false;
 const sourceBranches=validBranchName(branch)?relatedReviewBranches(commonDir,[branch],snapshots):[DETACHED_LEDGER];
 for(const [root,names] of roots){
  const retainedAssociations=new Set();
  readRetainedSplitIndex(root,(file,part)=>{
   const offset=recorded.get(file);
   if(offset!==undefined){checkRetainedIndexResult(part,open.results?.[offset]);return group[offset];}
   const result=partRetainsVerdict(part)&&!fs.lstatSync(file,{throwIfNoEntry:false})?retainedResultEvidence(commonDir,sourceBranches,file,open.targetHead):null;
   if(result)retainedAssociations.add(result.association);
   checkRetainedIndexResult(part,result?.result);
   return retainedStatus(file,undefined,result?.hash,{allowIncomplete:!partRetainsVerdict(part),snapshots});
  },retainedSplitOptions(commonDir,sourceBranches,open.targetHead,{names,association:associationSet(open.detachedBranches),retainedAssociations,snapshots}));
 }
 group=group.filter(Boolean);
 if(!group.length)return knownClean;
 const terminal=group;
 const sameOwner=entry=>entry.status.branch===branch||entry.status.branch===undefined&&validBranchName(branch)&&retainedClaimOwner(commonDir,entry,branch,snapshots);
 if(terminal.some(entry=>entry.status.targetHead!==open.targetHead||!sameOwner(entry)))return false;
 // Old clean metadata is sufficient when a predecessor has been removed, but every extant predecessor is
 // independently checked. In particular an actual initial scope may never disagree with the durable scope.
 const seen=new Set();
 for(let depth=0;group.length;depth++){
  if(depth>=64||!sameReviewRepository(commonDir,group)||reviewGroupIdentityProblem(group))return false;
  // Only a terminal debt record with a previously established committed scope may use verified failed-question evidence.
  // All preceding groups and the successor used by merge-check still need completed evidence.
  if(group.some(entry=>{
   const {status,statusSha256}=entry,diagnostic=depth===0&&knownClean&&verifiedQuestionFailure(entry);
   return status?.schema!=='asc-host-session/v1'||status.status!=='completed'&&!diagnostic||!reviewSchemaOk(status.review)||status.review.worktree?.tracked!==0||status.review.worktree?.untracked!==0||seen.has(statusSha256);
  }))return false;
  for(const entry of group)seen.add(entry.statusSha256);
  const first=group[0].status;
  // Recheck records from a legitimate rename may have the earlier name; a claimed legacy prefix may be branchless.
  const names=validBranchName(branch)?relatedReviewBranches(commonDir,[branch],snapshots):[branch];
  if(first.diff?.split){
   const root=path.dirname(path.dirname(group[0].file));
   const sourceBranches=validBranchName(branch)?names:[DETACHED_LEDGER];
   const retainedAssociations=new Set();
   readRetainedSplitIndex(root,(file,part)=>{
    const known=group.find(entry=>entry.file===file);if(known)return known;
    const result=partRetainsVerdict(part)&&!fs.lstatSync(file,{throwIfNoEntry:false})?retainedResultEvidence(commonDir,sourceBranches,file,first.targetHead):null;
    if(result)retainedAssociations.add(result.association);
    checkRetainedIndexResult(part,result?.result);
    return retainedStatus(file,undefined,result?.hash,{allowIncomplete:!partRetainsVerdict(part),snapshots});
   },retainedSplitOptions(commonDir,sourceBranches,first.targetHead,{association:associationSet(first.detachedBranches),retainedAssociations,snapshots,requiredEntries:group,names:group.map(entry=>path.basename(path.dirname(entry.file)))}));
  }
  if(group.some(entry=>!names.includes(entry.status.branch)&&!(entry.status.branch===undefined&&terminal.every(item=>item.status.branch===undefined))))return false;
  if(first.review.kind==='initial'){
   if(first.review.round!==0||first.diff?.mergeBase!==open.scopeBase||group.some(({status})=>status.review.previous?.length))return false;
   if(knownClean)return true;
   if(missing)return false;
   // The old status hashes and all actual clean metadata are available; no torn chain can establish the missing fact.
   if(!terminal.every(({file})=>fs.lstatSync(path.join(path.dirname(file),'result.txt'),{throwIfNoEntry:false})?.isFile()))return false;
   if(terminal[0].status.review.kind==='initial')return true;
   const prior=linkedReviewGroup(terminal[0].status.review.previous,{snapshots});
   const prefix=loadReviewStatus(previousReviewChainFiles(prior.map(entry=>entry.file),{relatedBranches:relatedReviewBranches,snapshots}),{snapshots});
   const chain=reviewRetirementChain(commonDir,prefix,null,snapshots);
   if(!chain||chain.initial.items[0].status.diff?.mergeBase!==open.scopeBase)return false;
   const review=terminal[0].status.review,next=reviewTransitions({kind:chain.last.kind,round:chain.last.round,open:chain.counts.high+chain.counts.medium});
   const transition=transitionOf(next,review.kind);
   return !transition.refused&&transition.kind===review.kind&&transition.round===review.round;
  }
  if(!['remediation',MERGE_RESOLUTION_KIND,DELTA_KIND].includes(first.review.kind))return false;
  const links=first.review.previous;
  if(!Array.isArray(links)||!links.length||new Set(links.map(link=>link.statusSha256)).size!==links.length)return false;
  const sourceBranches=validBranchName(branch)?relatedReviewBranches(commonDir,[branch],snapshots):[DETACHED_LEDGER];
  const resolveLinks=items=>items.map(link=>({link,...retainedLink(link,commonDir,sourceBranches,branch===null?associationSet(first.detachedBranches):undefined,snapshots)}));
  const identity=items=>items.map(({link,identity})=>JSON.stringify([link.statusSha256,link.targetHead,identity])).sort().join('\n');
  const resolved=resolveLinks(links),expectedIdentity=identity(resolved);
  if(group.slice(1).some(({status})=>!Array.isArray(status.review.previous)||identity(resolveLinks(status.review.previous))!==expectedIdentity))return false;
  const previous=resolved.map(({entry})=>entry);
  if(links.some(link=>link.targetHead!==first.diff?.mergeBase||!reviewAncestor(commonDir,link.targetHead,first.targetHead)))return false;
  if(previous.some(entry=>entry===null))missing=true;
  group=previous.filter(Boolean);
 }
 return knownClean&&missing;
}
// This optional proof fills only a continuous, formally merged first-parent base interval.
// Inputs locate existing immutable receipts and status files; they do not assert a verdict or a merge.
const baseReviewError=message=>Error(`Reviewed base coverage: ${message}`);
function baseReviewSegment(common,repo,segment,snapshots){
 if(!segment||typeof segment.receipt!=='string'||!HEX.test(segment.receipt)||!Array.isArray(segment.status)||!segment.status.length||segment.status.length>1024||segment.status.some(item=>typeof item?.file!=='string'||!path.isAbsolute(item.file)||typeof item.statusSha256!=='string'||!HEX.test(item.statusSha256)))throw baseReviewError('invalid retained evidence identity');
 const entries=loadReviewStatus(segment.status.map(item=>item.file),{snapshots});
 if(entries.length!==segment.status.length||entries.some((entry,index)=>entry.statusSha256!==segment.status[index].statusSha256))throw baseReviewError('review evidence changed');
 const receipt=readReviewSettlement(common,segment.receipt,entries,snapshots),chain=reviewRetirementChain(common,entries,null,snapshots),merged=segment.merged;
 if(!receipt||!chain||chain.counts.high||chain.counts.medium||(receipt.baseReviews!==undefined||receipt.baseReviewSuffix!==undefined)||!sameRepositoryName(receipt.repo,repo)||!sameRepositoryName(receipt.headRepo,repo)||receipt.reviewed!==receipt.head||chain.reviewed!==receipt.head||chain.initial.items.some(({status})=>status.diff?.mergeBase!==receipt.baseSha)||receipt.mergeBase!==receipt.baseSha)throw baseReviewError('a complete clean independent review and its matching settlement are required');
 if(!merged||!sameRepositoryName(merged.repo,repo)||!sameRepositoryName(merged.headRepo,repo)||merged.pr!==receipt.pr||merged.base!==receipt.base||merged.branch!==receipt.prBranch||merged.head!==receipt.head||!validHead(merged.commit)||typeof merged.mergedAt!=='string'||!Number.isFinite(Date.parse(merged.mergedAt)))throw baseReviewError('merged PR identity does not match the settlement');
 const ownership=prReviewBranchMapping(common,repo,receipt.prBranch,snapshots);
 if(!ownership.matching.size)throw baseReviewError('repository origin does not map to the merged PR');
 if(entries.some(({status})=>status.branch!==receipt.prBranch||!matchesPrReviewBranch(status,ownership.selected)))throw baseReviewError('review branch does not map to the merged PR');
 const commit=gitRun(common,['--no-replace-objects','show','-s','--format=%P%n%T',merged.commit]),headTree=gitRun(common,['--no-replace-objects','rev-parse','--verify',`${receipt.head}^{tree}`]);
 const [parents,tree]=commit.stdout.trim().split('\n');
 if(commit.status!==0||headTree.status!==0||parents!==`${receipt.baseSha} ${receipt.head}`||!validHead(tree)||tree!==headTree.stdout.trim())throw baseReviewError('the exact two-parent merge and reviewed tree are not available');
 return {base:receipt.baseSha,commit:merged.commit};
}
// A suffix is a separate full review chain of committed base changes. It supplies no PR verdict or permission.
function baseReviewSuffixRange(common,suffix,from,snapshots,requireLive=false){
 if(!suffix||!validHead(suffix.base)||suffix.base!==from||!validHead(suffix.head)||suffix.head===from||!validBranchName(suffix.branch)||
  !Array.isArray(suffix.status)||!suffix.status.length||suffix.status.length>1024||
  suffix.status.some(item=>typeof item?.file!=='string'||!path.isAbsolute(item.file)||typeof item.statusSha256!=='string'||!HEX.test(item.statusSha256)))throw baseReviewError('invalid suffix evidence identity or interval');
 const entries=loadReviewStatus(suffix.status.map(item=>item.file),{snapshots});
 if(entries.length!==suffix.status.length||entries.some((entry,index)=>entry.statusSha256!==suffix.status[index].statusSha256))throw baseReviewError('suffix review evidence changed');
 const chain=reviewRetirementChain(common,entries,null,snapshots),first=entries[0]?.status;
 if(!chain||chain.initial.kind!=='initial'||chain.groups.slice(1).some(group=>group.kind!=='remediation')||chain.reviewed!==suffix.head||chain.counts.high||chain.counts.medium||identifiedQuestions(chain).some(q=>!q.askedBy.at(-1)?.clean)||chain.last.items.some(({status})=>status.review.verdict.question!==0))throw baseReviewError('suffix needs a complete independent review chain without unresolved High, Medium or Questions');
 for(const {status} of entries){
  const {diff,review}=status;
  if(status.branch!==suffix.branch||status.reviewLedger!==true||!status.gitDir||!status.gitCommonDir||
   ['targetDirectory','gitDir','gitCommonDir'].some(field=>status[field]!==first[field])||
   review.worktreeClean!==true||!Number.isSafeInteger(review.verdict.question)||review.verdict.question<0||review.carried||review.carriedQuestions?.length||
   diff?.head!==status.targetHead||diff.untrackedFiles!==0||!Array.isArray(diff.nestedRepositories)||diff.nestedRepositories.length)throw baseReviewError('suffix review must use the same clean worktree and only committed base changes');
 }
 const live=resolveReviewLocation(first.targetDirectory,{allowMissing:true});
 if(requireLive&&live===null)throw baseReviewError('the original suffix review worktree must exist at first submission');
 if(live!==null){
  if(currentBranch(live,snapshots)!==suffix.branch)throw baseReviewError('suffix review worktree branch changed');
  const readHead=()=>{
   const result=gitRun(live,['--no-replace-objects','rev-parse','--verify','HEAD']);
   if(result.status!==0)throw baseReviewError('suffix review worktree HEAD is unreadable');
   return result.stdout.trim();
  };
  if(readHead()!==suffix.head)throw baseReviewError('suffix review worktree HEAD changed');
  if(snapshots)retainReviewInventory(snapshots,`suffix review worktree HEAD:${live}`,readHead,suffix.head,{deferred:true});
  if(requireLive){
   const status=gitRun(live,[...ISOLATED_GIT_ARGS,'--no-replace-objects','status','--porcelain','-z','--untracked-files=all'],{env:{...isolatedGitEnv(),GIT_OPTIONAL_LOCKS:'0'}});
   if(status.status!==0||status.stdout)throw baseReviewError('the original suffix review worktree must be clean at first submission');
  }
 }
 let previous=from,offset=0,previousEntries=[];
 for(const [index,group] of chain.groups.entries()){
  const items=entries.slice(offset,offset+group.parts);
  const emptyQuestions=verifiedEmptyQuestionReview(chain,index,previousEntries,items);
  verifySuffixGroup(common,items,previous,group.targetHead,snapshots,emptyQuestions);
  previous=group.targetHead;offset+=group.parts;previousEntries=items;
 }
 verifySuffixObligations(common,suffix,from,entries,chain,snapshots);
 return {base:from,commit:suffix.head};
}
// Use the same question identities and explicit answers that verifyEvidenceChain already authenticated. A no-change
// re-check can confirm questions only when the preceding review had no remaining High or Medium findings.
function verifiedEmptyQuestionReview(chain,index,previous,items){
 const noFindings=({status})=>status.review.verdict.high===0&&status.review.verdict.medium===0;
 if(index===0||chain.groups[index].kind!=='remediation'||!previous.every(noFindings))return false;
 const confirmed=new Set(identifiedQuestions(chain).filter(q=>q.askedBy.some(answer=>answer.group===index&&answer.clean)).map(q=>`${q.source}\0${q.id}`));
 return items.every(item=>{
  const {review}=item.status;
  return noFindings(item)&&review.verdict.question===0&&review.inScopeQuestions?.length>0&&review.inScopeQuestions.every(request=>confirmed.has(`${request.statusSha256}\0${request.id}`));
 });
}
// Checking a retained settlement can itself read the branch's ledger. Refuse a recursive evidence dependency instead of
// treating the record as resolved. The set exists only during a synchronous suffix judgement, never in ordinary reviews.
const suffixObligationsInProgress=new Set();
function verifySuffixObligations(common,suffix,from,entries,chain,snapshots){
 const key=JSON.stringify([common,suffix.branch,from,suffix.head]);
 if(suffixObligationsInProgress.has(key))throw baseReviewError('recursive suffix review evidence');
 suffixObligationsInProgress.add(key);
 try{
  // The recorded common directory is still present after the dedicated worktree is removed. Limit named findings to
  // the proof branch and its genuine aliases, and use the existing scope/ownership rules for detached evidence.
  const branches=relatedReviewBranches(common,[suffix.branch],snapshots);
  const open=[...readDetachedLedger(common,suffix.head,from,branches,snapshots),...readLedger(common,branches,{commonDir:common,snapshots})];
  if(carriedProblem(chain.initial.items,entries,open.length?{entries:open}:null,chain.groups,{verifiedBase:from}))throw baseReviewError('an earlier open finding of the suffix review branch is not covered by this chain');
  const questions=questionRecordsInRange(common,suffix.head,from,branches,{snapshots});
  if(questionCoverageProblem(questions,entries,chain))throw baseReviewError('an earlier question of the suffix review branch is not covered by this chain');
  verifyRetainedSplitSnapshots(snapshots,{includeDeferred:false});
 }finally{suffixObligationsInProgress.delete(key);}
}
function verifySuffixGroup(common,entries,from,to,snapshots,emptyQuestions=false){
 // Reconstruct the committed diff from immutable Git objects, with the same isolated Git options as host-session.
 // This also works after the proof worktree is removed. Ref names and replacement objects do not provide evidence.
 if(!validHead(to)||from===to&&!emptyQuestions)throw baseReviewError('suffix review group needs a nonempty committed interval or a verified question-only re-check');
 const run=args=>{
  const result=gitRun(common,[...ISOLATED_GIT_ARGS,'--no-replace-objects',...args],{env:isolatedGitEnv(),maxBuffer:16*1024*1024});
  if(result.status!==0)throw baseReviewError('suffix Git objects or complete diff are unavailable');
  return result.stdout;
 };
 if(run(['rev-parse','--verify',`${from}^{commit}`]).trim()!==from||run(['rev-parse','--verify',`${to}^{commit}`]).trim()!==to)throw baseReviewError('suffix endpoints must be exact commits');
 if(from!==to){
  const history=run(['rev-list','--first-parent','--ancestry-path',`${from}..${to}`]).trim().split('\n');
  if(!history.length||!validHead(history.at(-1))||history[0]!==to||run(['show','-s','--format=%P',history.at(-1)]).trim().split(' ')[0]!==from)throw baseReviewError('suffix is not a continuous first-parent base interval');
 }
 const diffArgs=['diff','--no-color','--no-ext-diff','--no-textconv'];
 const names=paths=>run([...diffArgs,'--name-only','--no-renames','-z',from,to,'--',...paths]).split('\0').filter(Boolean).sort();
 const changed=names([]),changedHash=sha256(changed.join('\0')),coveredPaths=new Set();
 const raw=run([...diffArgs,'--raw','--no-renames','-z',from,to,'--']).split('\0');
 const numstat=run([...diffArgs,'--numstat','--no-renames','-z',from,to,'--']).split('\0');
 if(raw.some((field,index)=>index%2===0&&/^:(?:160000 |[0-7]{6} 160000 )/.test(field))||numstat.some(field=>field.startsWith('-\t-\t')))throw baseReviewError('suffix contains binary or submodule changes; a complete text review cannot establish this interval');
 for(const {status,file} of entries){
  const diff=status.diff,covered=names(diff.paths);
  if(diff.baseCommit!==from||diff.mergeBase!==from||diff.head!==to)throw baseReviewError('suffix review group does not match the complete committed interval');
  for(const filePath of covered)coveredPaths.add(filePath);
  if(!Array.isArray(diff.binary)||diff.binary.length||!changed.length&&!emptyQuestions||diff.changedPaths!==changed.length||diff.changedPathsSha256!==changedHash||JSON.stringify(diff.coveredPathList)!==JSON.stringify(covered))throw baseReviewError('suffix review does not cover the actual committed paths');
  const committed=run([...diffArgs,from,to,'--',...diff.paths]);
  const text=`### committed: git diff ${from} ${to}\n${committed}### uncommitted: git diff ${to}\n### untracked: 0 files\n`;
  const patch=readReviewEvidenceFile(path.join(path.dirname(file),'diff.patch'),snapshots);
  if(diff.file!=='diff.patch'||diff.bytes!==patch.length||diff.sha256!==sha256(patch))throw baseReviewError('suffix review patch changed');
  if(diff.segment){
   if(diff.segment.wholeSha256!==sha256(text)||diff.segment.wholeBytes!==Buffer.byteLength(text))throw baseReviewError('suffix segmented diff does not match the committed change');
  }else if(!patch.equals(Buffer.from(text)))throw baseReviewError('suffix reviewed diff does not match the committed change');
 }
 if(JSON.stringify([...coveredPaths].sort())!==JSON.stringify(changed))throw baseReviewError('suffix review group leaves committed paths unreviewed');
}
/** Recheck retained proof locally. Only merge-check supplies the observed GitHub merge identities. */
function verifiedBaseReviewRange(common,coverage,snapshots,requireLiveSuffix=false){
 if(!coverage||typeof coverage.repo!=='string'||!Array.isArray(coverage.segments)||!coverage.segments.length||coverage.segments.length+(coverage.suffix===undefined?0:1)>20)throw baseReviewError('invalid retained coverage');
 const seen=new Set(),starts=[];let first,last;
 for(const segment of coverage.segments){
  if(seen.has(segment.receipt))throw baseReviewError('duplicate settlement');seen.add(segment.receipt);
  const range=baseReviewSegment(common,coverage.repo,segment,snapshots);
  if(last!==undefined&&range.base!==last)throw baseReviewError('base intervals are not continuous');
  first??=range.base;starts.push(range.base);last=range.commit;
 }
 if(coverage.suffix!==undefined){const suffix=baseReviewSuffixRange(common,coverage.suffix,last,snapshots,requireLiveSuffix);starts.push(suffix.base);last=suffix.commit;}
 return {first,last,starts};
}
/** Load proof locators and bind each segment to an official read-only PR observation. */
export function loadBaseReviewCoverage(common,repo,locators,observe,snapshots=new Map(),suffixPaths=null,expectedBase=null){
 if(!Array.isArray(locators)||!locators.length||locators.length>20||typeof observe!=='function')throw baseReviewError('invalid proof input');
 const segments=[];
 for(const locator of locators){
  if(!locator||Object.keys(locator).some(key=>!['receipt','reviewStatus'].includes(key))||!HEX.test(locator.receipt??'')||!Array.isArray(locator.reviewStatus)||!locator.reviewStatus.length||locator.reviewStatus.length>1024||locator.reviewStatus.some(file=>typeof file!=='string'||!path.isAbsolute(file)))throw baseReviewError('only a receipt and ordered status paths may be supplied');
  const entries=loadReviewStatus(locator.reviewStatus,{snapshots}),receipt=readReviewSettlement(common,locator.receipt,entries,snapshots);
  if(!receipt||!sameRepositoryName(receipt.repo,repo)||!sameRepositoryName(receipt.headRepo,repo))throw baseReviewError('settlement belongs to a different or unknown repository');
  const pr=observe(receipt.pr);
  if(pr?.merged!==true||pr.state!=='closed'||pr.number!==receipt.pr||!sameRepositoryName(pr.base?.repo?.full_name,repo)||!sameRepositoryName(pr.head?.repo?.full_name,repo)||pr.head?.sha!==receipt.head||pr.base?.ref!==receipt.base||pr.head?.ref!==receipt.prBranch)throw baseReviewError('the official PR is not the expected merged change');
  segments.push({receipt:locator.receipt,status:entries.map(({file,statusSha256})=>({file,statusSha256})),merged:{repo,headRepo:pr.head.repo.full_name,pr:pr.number,base:pr.base.ref,branch:pr.head.ref,head:pr.head.sha,commit:pr.merge_commit_sha,mergedAt:pr.merged_at}});
 }
 const coverage={repo,segments};
 if(suffixPaths!==null){
  if(!validHead(expectedBase)||!Array.isArray(suffixPaths)||!suffixPaths.length||suffixPaths.length>1024||suffixPaths.some(file=>typeof file!=='string'||!path.isAbsolute(file)))throw baseReviewError('invalid suffix review paths');
  const entries=loadReviewStatus(suffixPaths,{snapshots}),first=entries[0]?.status;
  coverage.suffix={base:segments.at(-1).merged.commit,head:expectedBase,branch:first?.branch,status:entries.map(({file,statusSha256})=>({file,statusSha256}))};
 }
 verifiedBaseReviewRange(common,coverage,snapshots,suffixPaths!==null);return coverage;
}
export function baseReviewCoverageOf(receipt){
 if(!receipt?.baseReviews)return null;
 if(receipt.baseReviewSuffix!==undefined&&receipt.baseReviewSuffix?.head!==receipt.mergeBase)return null;
 return {repo:receipt.repo,segments:receipt.baseReviews,...(receipt.baseReviewSuffix!==undefined?{suffix:receipt.baseReviewSuffix}:{})};
}
/** A shallow or grafted history hides commits: Git's negative answers about ancestry or shared commits are no evidence. */
function partialHistory(dir,commonDir){
 const answer=gitRun(dir,['--no-replace-objects','rev-parse','--is-shallow-repository']);
 return answer.status!==0||answer.stdout.trim()!=='false'||fs.existsSync(path.join(commonDir,'info','grafts'));
}
/** #2432: whether chainBase only advanced the base past an earlier scope base, so a full review from chainBase still
 * reviews every commit of the branch that the earlier chain reviewed (scopeBase..targetHead). Proven from Git history only:
 * - the base reached chainBase from scopeBase along its first-parent line (a rewritten base, or scopeBase reached only
 *   through a side parent, does not);
 * - no commit on the earlier reviewed HEAD's own first-parent line after scopeBase is in chainBase (branch work that
 *   reached the base, or a branch commit used as the base).
 * The earlier reviewed HEAD and chainBase may share more than one merge base: the branch took in history from another
 * branch through a side parent, and the base took that history in too (#2754). The attested chainBase holds the base's
 * content, so that history is the base's; the earlier scope's commits that chainBase lacks are in the new review, which
 * contains the earlier reviewed HEAD. Only the branch's own first-parent commits must never be stepped over (the last rule).
 * The graph cannot tell the base from a sibling branch forked at scopeBase, so the caller must attest that chainBase is
 * the base's actual merge base (merge-check: GitHub's merge base). A shallow or grafted history cannot prove it. */
function baseAdvanceOnly(commonDir,scopeBase,chainBase,targetHead){
 const git=args=>{const result=gitRun(commonDir,['--no-replace-objects',...args]);return result.status===0?result.stdout.trim():null;};
 if(scopeBase===chainBase||partialHistory(commonDir,commonDir))return false;
 const line=git(['rev-list','--first-parent',chainBase,`^${scopeBase}`])?.split('\n').filter(Boolean)??[];
 if(!line.length||!line.every(validHead)||git(['rev-parse','--verify','--end-of-options',`${line.at(-1)}^1`])!==scopeBase)return false;
 const own=git(['rev-list','--first-parent','--count',targetHead,`^${scopeBase}`]),kept=git(['rev-list','--first-parent','--count',targetHead,`^${scopeBase}`,`^${chainBase}`]);
 return own!==null&&/^\d+$/.test(own)&&own===kept;
}
/** Whether a full initial review from chainBase through initialHead contains an earlier committed review scope.
 * Callers must independently establish branch ownership, complete clean successor evidence, and every carried hash.
 * attestedBase: the PR's merge base that merge-check verified from GitHub, given directly by merge-check or read from its
 * receipt (host-session settlement, resolvedMarker). review-run's submission guidance passes its own local merge base only
 * to name merge-check in the guidance; that settles nothing. When it is chainBase, a
 * base advance after the earlier scope base may be stepped over (baseAdvanceOnly). */
export function reviewScopeContains(commonDir,open,chainBase,initialHead,snapshots,baseCoverage=null,{attestedBase=null}={}){
 const standalone=!snapshots;snapshots??=new Map();
 try{
  if(!open||!validHead(chainBase)||!validHead(open.scopeBase)||!validHead(open.targetHead)||!validHead(initialHead)||chainBase===initialHead)return false;
  let baseCovered=reviewAncestor(commonDir,chainBase,open.scopeBase);
  // A base can acquire the reviewed base through a merge with exactly the same tree. Whether that merge
  // precedes the earlier reviewed HEAD or is on a sibling branch, the two tree snapshots cover the same diff.
  // A base at or beyond the earlier reviewed HEAD cannot establish this broader review scope.
  if(!baseCovered&&reviewAncestor(commonDir,open.scopeBase,chainBase)&&reviewAncestor(commonDir,chainBase,initialHead)&&!reviewAncestor(commonDir,open.targetHead,chainBase)){
   const oldTree=gitRun(commonDir,['--no-replace-objects','rev-parse','--verify',`${open.scopeBase}^{tree}`]),newTree=gitRun(commonDir,['--no-replace-objects','rev-parse','--verify',`${chainBase}^{tree}`]);
   baseCovered=oldTree.status===0&&newTree.status===0&&validHead(oldTree.stdout.trim())&&oldTree.stdout.trim()===newTree.stdout.trim();
  }
  if(!baseCovered&&baseCoverage&&!reviewAncestor(commonDir,open.targetHead,chainBase)){
   const range=verifiedBaseReviewRange(commonDir,baseCoverage,snapshots);
   baseCovered=range.starts.includes(open.scopeBase)&&range.last===chainBase&&reviewAncestor(commonDir,chainBase,initialHead);
  }
  if(!baseCovered&&validHead(attestedBase)&&attestedBase===chainBase&&reviewAncestor(commonDir,open.scopeBase,chainBase)&&reviewAncestor(commonDir,chainBase,initialHead)&&!reviewAncestor(commonDir,open.targetHead,chainBase))
   baseCovered=baseAdvanceOnly(commonDir,open.scopeBase,chainBase,open.targetHead);
  // #2502: another change took the earlier reviewed HEAD itself into the base. The whole earlier committed scope is then
  // the base's, so no part of it is left for a diff of this PR to review again, and a re-check of the earlier chain can
  // never be evidence (its first review no longer starts at the PR's merge base). The carried findings were judged at a
  // HEAD that contains that scope. Only the PR's merge base that merge-check verified on GitHub tells the base from a
  // sibling branch; a base holding only part of the earlier scope is not this case (the rules above decide it).
  if(!baseCovered&&validHead(attestedBase)&&attestedBase===chainBase&&reviewAncestor(commonDir,open.targetHead,chainBase)&&reviewAncestor(commonDir,chainBase,initialHead))
   baseCovered=true;
  const contains=baseCovered&&reviewAncestor(commonDir,open.scopeBase,open.targetHead)&&reviewAncestor(commonDir,open.targetHead,initialHead)&&cleanReviewScope(commonDir,open,snapshots);
  if(contains)verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});
  return contains;
 }catch{return false;}
}
export const ledgerBranchDir=(commonDir,branch)=>path.join(commonDir,LEDGER_DIR,sha256(`branch\0${branch}`).slice(0,32));
const keyOf=hashes=>sha256([...hashes].sort().join(' '));
const expectedDir=(common,branch)=>path.join(common,'asc-review-expected',path.basename(ledgerBranchDir(common,branch)));
const settlement=(gitDir,hashes,kind='legacy-resolved-v2')=>path.join(gitDir,LEDGER_DIR,kind,keyOf(hashes));
const questionFile=(gitDir,head)=>{
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head??''))throw Error('Review questions require a full Git commit SHA');
 return path.join(gitDir,LEDGER_DIR,'question-heads',head);
};

export function rememberQuestionHead(commonDir,head,source=null,branch=null,details={}){
 const original=questionFile(commonDir,head);
 if(source!==null&&(typeof source!=='string'||!HEX.test(source)||branch!==null&&!validBranchName(branch)))throw stop('ASC_CHAIN_BROKEN','Invalid review question identity');
 const file=source?path.join(commonDir,LEDGER_DIR,'question-evidence',head,`${source}.json`):original;
 publishQuestionRecord(commonDir,file,source?JSON.stringify({...details,head,source,branch})+'\n':head+'\n');
}
function publishQuestionRecord(commonDir,file,text){
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 // Publish the complete immutable record in one operation; a stopped writer leaves only an ignored staging directory.
 const staging=fs.mkdtempSync(path.join(commonDir,LEDGER_DIR,'.question-write-'));
 try{
  const pending=path.join(staging,'record');fs.writeFileSync(pending,text,{flag:'wx',mode:0o600});
  try{fs.linkSync(pending,file);}catch(error){if(error.code!=='EEXIST')throw error;if(fs.readFileSync(file,'utf8')!==text)throw stop('ASC_CHAIN_BROKEN','The existing review question record differs from its immutable identity');}
 }finally{fs.rmSync(staging,{recursive:true,force:true});}
}
export function hasReviewQuestions(worktree,heads){
 const common=commonDirOf(worktree);
 return heads.filter(Boolean).some(head=>{
  const file=questionFile(common,head);
  try{if(!fs.lstatSync(file).isFile())throw stop('ASC_CHAIN_BROKEN',`the review question record for ${head} is not a regular file`);return true;}
  catch(error){if(error.code!=='ENOENT')throw error;}
  try{return fs.readdirSync(path.join(common,LEDGER_DIR,'question-evidence',head)).length>0;}
  catch(error){if(error.code==='ENOENT')return false;throw error;}
 });
}
function questionInventory(common){
 const root=path.join(common,LEDGER_DIR),names=directory=>{try{return fs.readdirSync(directory).sort();}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const legacy=names(path.join(root,'question-heads')),targets=names(path.join(root,'question-evidence')).map(head=>[head,names(path.join(root,'question-evidence',head))]),claims=names(path.join(root,'question-claims'));
 return {legacy,targets,claims,identity:JSON.stringify([legacy,targets,claims])};
}
function questionLedger(common,expected=null,snapshots){
 const root=path.join(common,LEDGER_DIR),inventory=questionInventory(common),{legacy,targets,claims,identity}=inventory,records=[],seen=new Set();
 if(expected!==null&&identity!==expected)throw changedStop('The review question ledger changed while its branch ownership was being checked. Run the same command again');
 if(snapshots)retainReviewInventory(snapshots,`review questions:${common}`,()=>questionInventory(common).identity,identity);
 for(const head of legacy){const file=questionFile(common,head);if(!fs.lstatSync(file).isFile())throw stop('ASC_CHAIN_BROKEN','A legacy review question record is not a regular file');if(snapshots)readReviewEvidenceFile(file,snapshots);}
 for(const [target,names] of targets)for(const name of names){
  const file=path.join(root,'question-evidence',target,name),stat=fs.lstatSync(file);
  if(!stat.isFile())throw stop('ASC_CHAIN_BROKEN','A review question record is not a regular file');
  const bytes=readReviewEvidenceFile(file,snapshots).toString('utf8'),record=JSON.parse(bytes);
  if(record.raisedAt==null){
   record.raisedAt=stat.mtime.toISOString();
   if(snapshots)retainReviewInventory(snapshots,`question record time:${file}`,()=>fs.lstatSync(file).mtime.toISOString(),record.raisedAt);
  }
  if(!validHead(target)||record.head!==target||typeof record.source!=='string'||!HEX.test(record.source)||name!==`${record.source}.json`||seen.has(record.source)||Object.hasOwn(record,'claimedBranch')||(record.branch!==null&&!validBranchName(record.branch))||!validDetachedBranches(record.detachedBranches)||(record.committedOnly!==undefined&&typeof record.committedOnly!=='boolean'))throw stop('ASC_CHAIN_BROKEN','A review question record cannot be trusted');
  seen.add(record.source);
  const claimName=`${record.source}.json`,claimIndex=claims.indexOf(claimName);
  if(claimIndex>=0){
   const claimFile=path.join(root,'question-claims',claimName),claimStat=fs.lstatSync(claimFile);
   if(!claimStat.isFile())throw stop('ASC_CHAIN_BROKEN','A review question ownership record is not a regular file');
   const claim=JSON.parse(readReviewEvidenceFile(claimFile,snapshots).toString('utf8'));
   if(record.branch!==null||record.detachedBranches?.length||claim.head!==record.head||claim.source!==record.source||claim.recordSha256!==sha256(bytes)||!validBranchName(claim.branch))throw stop('ASC_CHAIN_BROKEN','The detached question ownership record cannot be trusted');
   record.claimedBranch=claim.branch;claims.splice(claimIndex,1);
  }
  records.push(record);
 }
 if(claims.length)throw stop('ASC_CHAIN_BROKEN','An original review question ownership record is missing');
 if(questionInventory(common).identity!==identity)throw changedStop('The review question ledger changed while being read. Run the same command again');
 return {legacy,records,identity};
}
/** An unassociated detached question can be assigned only by an explicit exact status claim in its original worktree. */
export function prepareDetachedReviewQuestionClaim(worktree,entry,branch){
 const common=commonDirOf(worktree),status=entry?.status,source=entry?.statusSha256;
 const actualHead=gitPathOutput(gitRun(worktree,['rev-parse','--verify','HEAD']).stdout);
 if(!validBranchName(branch)||currentBranch(worktree)!==branch||status?.branch!==null||!status.gitDir||!status.gitCommonDir||status.detachedBranches?.length||!validDetachedBranches(status.detachedBranches)||reviewEntryProblem(entry)||!sameReviewRepository(common,[entry])||resolveReviewLocation(status.targetDirectory)!==resolveReviewLocation(worktree)||!reviewAncestor(common,status.targetHead,actualHead)||!(status.review.verdict?.question>0))return null;
 const original=path.join(common,LEDGER_DIR,'question-evidence',status.targetHead,`${source}.json`),record=questionLedger(common).records.find(record=>record.source===source&&record.head===status.targetHead);
 if(!record||record.branch!==null||record.detachedBranches?.length||record.count!==status.review.verdict.question||record.result!==entry.result||record.claimedBranch&&record.claimedBranch!==branch)return null;
 const proof={head:record.head,source,branch,recordSha256:sha256(fs.readFileSync(original,'utf8'))},file=path.join(common,LEDGER_DIR,'question-claims',`${source}.json`);
 return {common,file,proof,original};
}
export function publishDetachedReviewQuestionClaim({common,file,proof,original}){
 if(sha256(fs.readFileSync(original,'utf8'))!==proof.recordSha256)throw stop('ASC_CHAIN_UNREADABLE','The original question record changed before its ownership could be published');
 publishQuestionRecord(common,file,JSON.stringify(proof)+'\n');
 if(!questionLedger(common).records.some(record=>record.source===proof.source&&record.claimedBranch===proof.branch))throw stop('ASC_CHAIN_UNREADABLE','The detached review question was already claimed by another branch');
}
function questionAncestor(worktree,target,head){
 if(!validHead(target)||!validHead(head))throw stop('ASC_CHAIN_BROKEN','Invalid review question HEAD');
 if(target===head)return true;
 const answer=gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',target,head]);
 if(answer.status!==0&&answer.status!==1)throw stop('ASC_CHAIN_UNREADABLE','The review question HEAD cannot be compared');
 return answer.status===0;
}
function questionInBase(worktree,target,head,base,committedOnly=true){
 // Keep a known owner's question whenever Git cannot establish that its committed scope is in the base.
 return committedOnly&&validHead(base)&&target!==head&&gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',target,base]).status===0;
}
/** Preserve the exact detached HEAD identity alongside any named associations and their verified aliases. */
export function reviewQuestionBranches(worktree,branch,detachedBranches=[],snapshots){
 return branch===null?[...relatedReviewBranches(worktree,detachedBranches,snapshots),null]:relatedReviewBranches(worktree,[branch],snapshots);
}
/** Questions issued at any relevant PR commit remain subject to the gate, even after another review.
 * (#2399) baseTip is the current tip of the PR's merge target, which may be newer than the chain's merge base `base`
 * after the PR merged its target. A question whose record states it reviewed committed content only and whose HEAD that
 * tip contains is about the merged target, not this change. A legacy record, one without the committed scope, or a tip
 * Git does not have establishes nothing, and the question stays. */
export function questionRecordsInRange(worktree,head,base,branches=[],{expectedInventory=null,baseTip=null,snapshots}={}){
 const standalone=!snapshots;snapshots??=new Map();
 const {legacy,records}=questionLedger(commonDirOf(worktree),expectedInventory,snapshots);
 const inside=(target,committedOnly=true)=>questionAncestor(worktree,target,head)&&!questionInBase(worktree,target,head,base,committedOnly);
 const inTip=record=>validHead(baseTip)&&questionInBase(worktree,record.head,head,baseTip,record.committedOnly===true);
 const selected=legacy.filter(target=>inside(target)).map(head=>({head,source:null}));
 for(const record of records){
  if(emptyQuestionRecord(record))continue;
  if(inTip(record))continue;
  const owner=record.claimedBranch??record.branch;
  if(owner!==null&&branches.includes(owner)){
   // A named branch retains its questions across rebases, except reviews already contained by the base.
   if(questionInBase(worktree,record.head,head,base,record.committedOnly!==false))continue;
   selected.push(record);
  }else if(record.branch===null&&(!record.claimedBranch||branches.includes(null)&&record.head===head)){
   if(detachedReviewRelevant(worktree,{targetHead:record.head,detachedBranches:record.detachedBranches,committedOnly:record.committedOnly!==false},head,base,branches,snapshots))selected.push(record);
  }else if(!branches.length&&inside(record.head,record.committedOnly!==false))selected.push(record);
 }
 verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});return selected;
}

export function recordLegacyResolution(gitDir,hashes,proof,kind,source=null,requireVerifiedResolution=false){
 if(!proof?.length)return;
 const dir=settlement(gitDir,hashes,kind),evidence=proof.map(({file,statusSha256})=>({file,statusSha256}));
 const file=path.join(dir,`${keyOf(evidence.map(item=>item.statusSha256))}.json`);
 // A valid marker for the same proof is immutable; a subsequent merge-check must not replace its own accepted input.
 if(fs.existsSync(file)){
  if(resolvedMarker(dir,keyOf(hashes),source,proof[0].status?.targetDirectory,commonOfGitDir(gitDir),null,path.basename(file)))return file;
  if(requireVerifiedResolution)throw stop('ASC_CHAIN_BROKEN','The existing review resolution could not be verified and was preserved');
 }
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const temp=fs.mkdtempSync(path.join(dir,'.write-'));
 try{
  const pending=path.join(temp,'resolution.json');
  fs.writeFileSync(pending,JSON.stringify({hashes:[...hashes].sort(),evidence,...(source?{source}: {})})+'\n',{flag:'wx',mode:0o600});
  // The common completion reader verifies an EEXIST winner without replacing it.
  if(requireVerifiedResolution){try{fs.linkSync(pending,file);}catch(error){if(error.code!=='EEXIST')throw error;}}
  else fs.renameSync(pending,file);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
 return file;
}
/** Publish one normalised old review resolution; strict callers verify this exact marker. */
export function completeReviewResolution({gitDir,source,proof,kind,canRemove=()=>true,requireVerifiedResolution=false}){
 if(!canRemove(source)){if(requireVerifiedResolution)throw stop('ASC_CHAIN_BROKEN','The old review scope could not be verified before retirement');return false;}
 const file=recordLegacyResolution(gitDir,source.statusSha256,proof,kind,source,requireVerifiedResolution);
 if(requireVerifiedResolution&&(!file||!resolvedMarker(path.dirname(file),keyOf(source.statusSha256),source,proof[0].status?.targetDirectory,commonOfGitDir(gitDir),null,path.basename(file))))throw stop('ASC_CHAIN_BROKEN','The old review resolution could not be verified after publication');
 return true;
}
function resolvedMarker(dir,key,expected=null,worktree=null,commonDir,acceptedSnapshots=null,only=null){
 try{
  return (only?[only]:fs.readdirSync(dir).filter(name=>ENTRY_NAME.test(name))).some(name=>{
   try{
    const snapshots=new Map(acceptedSnapshots??[]),marker=JSON.parse(readReviewEvidenceFile(path.join(dir,name),snapshots).toString('utf8'));
    if(!Array.isArray(marker.hashes)||!marker.hashes.length||!marker.hashes.every(hash=>typeof hash==='string'&&HEX.test(hash))||keyOf(marker.hashes)!==key||!Array.isArray(marker.evidence)||!marker.evidence.length)return false;
    const entries=loadReviewStatus(marker.evidence.map(item=>item.file),{snapshots});
    if(entries.length!==marker.evidence.length||!entries.every((entry,index)=>entry.statusSha256===marker.evidence[index].statusSha256))return false;
    const chain=reviewRetirementChain(commonDir,entries,worktree,snapshots);
    if(!chain)return false;
    // A valid successor alone proves nothing about the earlier findings. Every part of its covering review
    // must explicitly name the exact hashes in the marker (either the previous review or carried findings).
    let offset=0;
    const groups=chain.groups.map(({parts})=>{const group=entries.slice(offset,offset+parts);offset+=parts;return group;});
    const source=expected??marker.source;
    if(!source||!validHead(source.targetHead)||source.scopeBase!=null&&!validHead(source.scopeBase)||!validDetachedBranches(source.detachedBranches))return false;
    const branch=source.branch===DETACHED_LEDGER?null:source.branch;
    const from=chain.initial.items[0].status.diff?.mergeBase;
    if(!validHead(from)||from===chain.initial.targetHead)return false;
    const owner=entries.at(-1).status.branch;
    if(!validBranchName(owner))return false;
    const target=worktree??entries.at(-1).status.targetDirectory;
    const branches=branch===owner&&entries.every(({status})=>status.branch===owner)?[owner]:relatedReviewBranches(target,[owner],snapshots);
    if(entries.some(({status})=>!branches.includes(status.branch)))return false;
    const resolved=groups.some((group,index)=>{
     const previous=new Set((groups[index-1]??[]).map(item=>item.statusSha256));
     const direct=marker.hashes.every(hash=>previous.has(hash));
     // Only an actual adjacent group of the verified chain supplies direct predecessor hashes.
     if(!group.every(item=>marker.hashes.every(hash=>previous.has(hash)||item.status.review.carried?.statusSha256.includes(hash))))return false;
     if(source.scopeBase!=null&&!carriedScopeMatches(source,from)){
      // Only a complete first review can enlarge the earlier range. A marker's own metadata does not prove a
      // clean historical review: when the original record lacks that fact, re-read its exact status evidence.
      const original=Array.isArray(source.files)&&Array.isArray(source.statusSha256)?source:marker.source;
      if(!original||!Array.isArray(original.statusSha256)||!sameHashSet(original.statusSha256,marker.hashes))return false;
      const coverageSource={...source,files:original.files,statusSha256:original.statusSha256,results:original.results,...(!expected?{committedOnly:undefined}:{})};
      if(index!==0)return false;
      if(!reviewScopeContains(commonDir,coverageSource,from,chain.initial.targetHead,snapshots)){
       const receipt=readReviewSettlement(commonDir,marker.source?.verifiedReceipt,entries,snapshots);
       const coverage=baseReviewCoverageOf(receipt);
       // #2432: a receipt without base proof still attests the PR's actual merge base (merge-check read it from GitHub),
       // so a first-parent base advance is proved from Git history; a receipt whose base proof is inconsistent is not used.
       if(!receipt||receipt.baseReviews&&!coverage||!sameRepositoryName(receipt.repo,receipt.headRepo)||coverage&&!sameRepositoryName(receipt.repo,coverage.repo)||receipt.mergeBase!==from||receipt.reviewed!==chain.reviewed||chain.counts.high||chain.counts.medium||!prReviewBranchMapping(target,receipt.headRepo,receipt.prBranch,snapshots).selected.includes(owner))return false;
       if(!reviewScopeContains(commonDir,coverageSource,from,chain.initial.targetHead,snapshots,coverage,{attestedBase:receipt.mergeBase}))return false;
      }
     }
     if(source.scopeBase==null&&!direct){
      const receipt=readReviewSettlement(commonDir,marker.source?.verifiedReceipt,entries,snapshots);
      if(group[0].status.review.kind!=='initial'||!receipt||!carriedScopeMatches(source,from,{verifiedBase:receipt.mergeBase})||receipt.reviewed!==chain.reviewed||chain.counts.high||chain.counts.medium||!prReviewBranchMapping(target,receipt.headRepo,receipt.prBranch,snapshots).selected.includes(owner))return false;
     }
     if(branch===null)return group.every(({status})=>detachedReviewRelevant(target,source,status.targetHead,from,branches,snapshots));
     return validBranchName(branch)&&branches.includes(branch);
    });
    if(resolved){
     verifyRetainedSplitSnapshots(snapshots,{includeDeferred:!acceptedSnapshots});
     if(acceptedSnapshots)for(const [root,snapshot] of snapshots)acceptedSnapshots.set(root,snapshot);
    }
    return resolved;
   }catch{return false;}
  });
 }catch{return false;}
}

export function legacyResolved(gitDir,hashes,source=null,worktree=null,snapshots=null){
 try{return hashes.length>0&&resolvedMarker(settlement(gitDir,hashes),keyOf(hashes),source,worktree,commonOfGitDir(gitDir),snapshots);}catch{return false;}
}
export function ledgerResolved(worktree,hashes,source=null,snapshots=null){
 const common=commonDirOf(worktree),root=path.join(common,LEDGER_DIR,'resolved'),accepted=new Map(snapshots??[]);
 const covered=values=>{const key=keyOf(values);return resolvedMarker(path.join(root,key),key,source,worktree,common,accepted);};
 const resolved=hashes.length>0&&(covered(hashes)||hashes.every(hash=>covered([hash])));
 if(!resolved)return false;
 try{verifyRetainedSplitSnapshots(accepted,{includeDeferred:!snapshots});if(snapshots)for(const [root,snapshot] of accepted)snapshots.set(root,snapshot);return true;}catch{return false;}
}

function ledgerReferenceProblem(entry){
 if(!Array.isArray(entry.files)||entry.files.length!==entry.statusSha256?.length||!entry.files.every(file=>validRetainedReviewReference(file,'file')))return 'its files are malformed or cannot be resolved';
 if(!validRetainedReviewReference(entry.dir,'directory'))return 'its dir is malformed or cannot be resolved';
 return null;
}
function entryProblem(entry,branch,name){
 if(entry?.schema!==LEDGER_SCHEMA)return 'not an asc-review-open/v1 record';
 if(entry.branch!==branch)return `it is of the branch ${JSON.stringify(entry.branch)}, not ${JSON.stringify(branch)}`;
 const {statusSha256:hashes,results,resultSha256}=entry;
 if(!validHead(entry.targetHead))return 'its target HEAD is malformed';
 if(entry.scopeBase!=null&&!validHead(entry.scopeBase))return 'its scope base is malformed';
 if(!Array.isArray(hashes)||!hashes.length||!hashes.every(h=>typeof h==='string'&&HEX.test(h)))return 'its statusSha256 is malformed';
 if(`${keyOf(hashes)}.json`!==name)return 'its name is not the key of its statusSha256';
 const references=ledgerReferenceProblem(entry);if(references)return references;
 if(!Array.isArray(results)||results.length!==hashes.length||!results.every(r=>typeof r==='string'))return 'its results are malformed';
 if(!Array.isArray(resultSha256)||resultSha256.length!==results.length||results.some((r,i)=>sha256(r)!==resultSha256[i]))return 'its results do not match their hashes';
 if(!Number.isSafeInteger(entry.high)||!Number.isSafeInteger(entry.medium)||entry.high<0||entry.medium<0||entry.high+entry.medium===0)return 'its counts are malformed';
 if(!validDetachedBranches(entry.detachedBranches))return 'its detached branch associations are malformed';
 if(entry.splitPart!==undefined&&typeof entry.splitPart!=='boolean')return 'its split part identifier is malformed';
 if(entry.previous!==undefined&&(!Array.isArray(entry.previous)||!entry.previous.every(hash=>typeof hash==='string'&&HEX.test(hash))))return 'its previous status hashes are malformed';
 return null;
}

/** The rename records and the local branch names, asked of Git once per judgement (#2462), and again only where the
 * mark of their files changed (#2727). Git writes a rename into the reflog
 * of the new local branch and, while it is checked out, of that worktree's HEAD (the only place when the branch has no
 * reflog of its own: core.logAllRefUpdates=false). Those reflogs are read: the remote-tracking refs and tags, which
 * never hold a rename, are not, so their count does not change the read. */
const branchAliasReads=new WeakMap();
const RENAME_RECORD=/^Branch: renamed (refs\/heads\/.+) to (refs\/heads\/.+)$/s;
// Each line is the reflog entry (%gD; a ref name has no tab) and its subject. A group is [old, new], with the line as its
// evidence (`record`), shown when a reuse stops.
const renameGroup=line=>{
 const tab=line.indexOf('\t'),subject=line.slice(tab+1),match=RENAME_RECORD.exec(subject);
 if(tab<0||!match)return null;
 const group=[match[1].slice(HEADS_PREFIX.length),match[2].slice(HEADS_PREFIX.length)],selector=line.slice(0,tab);
 group.record=`${selector}: ${subject}`;return group;
};
/* #2727: the answer of readBranchAliases depends only on files of the common directory (the files backend of refs):
   the reflogs (logs/ and worktrees/<id>/logs/), the local branches (refs/heads/ and packed-refs), which worktrees have a
   HEAD, and the configuration. One process keeps the answer with a mark of those files (each path with its identity,
   change times and size) and gives it again while the mark is the same, so a boundary that reads the aliases again
   (verifyRetainedSplitSnapshots) still sees any change: a changed, added or removed file gives another mark and Git is
   asked again. Nothing is kept where the mark cannot be made: a reftable repository, an unreadable file, or more than
   ALIAS_MARK_ENTRIES entries. The same files tell whether any reflog holds a rename record at all; where none does, the
   reflog is not read with Git (which walks every entry of every branch, so its time grew with the work's history), as
   Git could print no record from them. Where one does, Git reads it as before. */
export const ALIAS_MARK_ENTRIES=20000;
const RENAME_TEXT=Buffer.from('\tBranch: renamed ');
const aliasAnswers=new Map();
const statMark=stat=>`${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}`;
/** {mark, reflogs} of the files readBranchAliases depends on in `common`, or null when they cannot all be read. */
export function branchAliasFiles(common){
 try{
  if(fs.existsSync(path.join(common,'reftable')))return null;
  const marks=[],reflogs=[];
  const mark=(label,file)=>{try{marks.push(`${label}\0${statMark(fs.statSync(file,{bigint:true}))}`);}catch(error){if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')throw error;marks.push(`${label}\0-`);}};
  const walk=(dir,reflog)=>{
   let entries;try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch(error){if(error.code==='ENOENT'){marks.push(`${dir}/\0-`);return;}throw error;}
   marks.push(`${dir}/\0${statMark(fs.statSync(dir,{bigint:true}))}`);
   for(const entry of entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
    if(marks.length>ALIAS_MARK_ENTRIES)throw Error('too many entries');
    const file=path.join(dir,entry.name);
    if(entry.isDirectory()){walk(file,reflog);continue;}
    if(!entry.isFile())throw Error('not a regular file');
    marks.push(`${file}\0${statMark(fs.statSync(file,{bigint:true}))}`);
    if(reflog)reflogs.push(file);
   }
  };
  for(const file of ['config','packed-refs','HEAD'])mark(file,path.join(common,file));
  walk(path.join(common,'logs'),true);walk(path.join(common,'refs','heads'),false);
  let ids=[];try{ids=fs.readdirSync(path.join(common,'worktrees')).sort();}catch(error){if(error.code!=='ENOENT')throw error;}
  mark('worktrees/',path.join(common,'worktrees'));
  for(const id of ids){
   const dir=path.join(common,'worktrees',id);
   for(const file of ['HEAD','config.worktree'])mark(`${dir}/${file}`,path.join(dir,file));
   walk(path.join(dir,'logs'),true);
  }
  return {mark:marks.join('\n'),reflogs};
 }catch{return null;}
}
/** Whether a reflog of `files` (branchAliasFiles) may hold a rename record; true when one cannot be read. */
function anyRenameRecord(files){
 for(const file of files.reflogs){try{if(fs.readFileSync(file).includes(RENAME_TEXT))return true;}catch{return true;}}
 return false;
}
const copyAliases=({groups,liveNames})=>({groups:groups.map(group=>Object.assign([...group],{record:group.record})),liveNames:new Set(liveNames)});
function readBranchAliases(worktree,common=commonDirOf(worktree)){
 const files=branchAliasFiles(common),known=files&&aliasAnswers.get(common);
 if(known&&known.mark===files.mark)return copyAliases(known.answer);
 const answer=readBranchAliasesNow(worktree,common,files);
 const after=files&&branchAliasFiles(common);
 if(after&&after.mark===files.mark)aliasAnswers.set(common,{mark:files.mark,answer:copyAliases(answer)});
 return answer;
}
function readBranchAliasesNow(worktree,common,files){
 let ids;try{ids=fs.readdirSync(path.join(common,'worktrees')).filter(id=>fs.existsSync(path.join(common,'worktrees',id,'HEAD'))).sort();}catch(error){if(error.code!=='ENOENT')throw stop('ASC_CHAIN_UNREADABLE','The worktrees whose HEAD records renames cannot be listed');ids=[];}
 // Match the exact ref names, preserving significant whitespace. #2727 (CodeRabbit): the pattern is read as a basic
 // regular expression whatever grep.patternType or grep.extendedRegexp say (a worktree's config.worktree, an include),
 // so the answer depends on the files of the mark alone and is the same from every worktree of the common directory;
 // before, a fixed-string pattern type read no rename at all.
 const read=refs=>gitRun(worktree,['reflog','show','--basic-regexp','--no-show-signature','--format=%gD%x09%gs','--grep-reflog=^Branch: renamed ',...refs,'--'],{maxBuffer:PATCH_LOG_BYTES});
 let groups=[];
 if(!files||anyRenameRecord(files)){
  let log=read(['--branches','main-worktree/HEAD',...ids.map(id=>`worktrees/${id}/HEAD`)]);
  // A HEAD Git cannot name (unborn, or a worktree removed meanwhile): every reflog, as before #2462.
  if(log.status!==0||log.error)log=read(['--all']);
  if(log.status!==0||log.error)throw stop('ASC_CHAIN_UNREADABLE','Git could not read the branch rename records');
  groups=log.stdout.split('\n').map(renameGroup).filter(Boolean);
 }
 const live=gitRun(worktree,['for-each-ref','--format=%(refname:strip=2)','refs/heads']);
 if(live.status!==0)throw stop('ASC_CHAIN_UNREADABLE','The local branch aliases cannot be checked');
 return {groups,liveNames:new Set(live.stdout.split('\n'))};
}
/** #2610 (CodeRabbit on #2619): a part of a judgement read in its own captures (`own`, readForeignWorktree) shares the
 * judgement's repository reads (branch aliases, PR branch mappings) instead of reading them again for each part. */
export function shareJudgementReads(snapshots,own){
 for(const cache of [branchAliasReads,mappingReads]){let reads=cache.get(snapshots);if(!reads)cache.set(snapshots,reads=new Map());cache.set(own,reads);}
}
/** One read for a judgement (its snapshots), and one fresh read for each boundary that compares the retained
 * inventories (its pass, see verifyRetainedSplitSnapshots). The boundary asks Git again where the mark of the files
 * the aliases depend on changed since the judgement's read (#2727); with the same mark, Git would print the same. */
function branchAliases(worktree,snapshots,pass){
 let reads=pass;
 if(!reads){
  if(!snapshots)return readBranchAliases(worktree);
  reads=branchAliasReads.get(snapshots);if(!reads)branchAliasReads.set(snapshots,reads=new Map());
 }
 // The records are the repository's: every worktree of one common directory shares one read.
 const place=`branch aliases place:${worktree}`;if(!reads.has(place))reads.set(place,commonDirOf(worktree));
 const common=reads.get(place),key=`branch aliases:${common}`;if(!reads.has(key))reads.set(key,readBranchAliases(worktree,common));
 return reads.get(key);
}

/** The stop when a chain of renames has more than one existing name. It states facts only: the chain's names, the
 * existing ones, the Git records (reflog lines) and, for each existing name, its tip, upstream, push destination and the
 * worktree that has it checked out. Which existing branch was made again is not stated: a rename record may be only in
 * a HEAD's reflog, the name made again may itself have been renamed since, and a rebase can leave the reviewed commits
 * on the other side only, so neither the records nor the history tell it (CodeRabbit on 54a7baa and 3fdd3de). The
 * owner's decision on #2499 keeps ASC from changing branches here: the plain Git steps are in v05/USAGE.md. */
function reusedNameStop(worktree,aliases,groups,liveNames){
 const chain=[...aliases].sort(),live=chain.filter(name=>liveNames.has(name)),own=groups.filter(group=>group.some(name=>aliases.has(name)));
 const all=[...new Set(own.map(group=>group.record))],records=all.slice(0,6);
 if(all.length>records.length)records.push(`and ${all.length-records.length} more (git reflog show)`);
 // A Git without %(worktreepath) (before 2.23) still gives the tips; what it did not read is said to be unknown.
 let heads=gitRun(worktree,['for-each-ref','--format=%(refname)%00%(objectname)%00%(upstream)%00%(push)%00%(worktreepath)','refs/heads']);
 const partial=heads.status!==0;
 if(partial)heads=gitRun(worktree,['for-each-ref','--format=%(refname)%00%(objectname)','refs/heads']);
 const facts=new Map(heads.status===0?heads.stdout.split('\n').filter(Boolean).map(line=>{const [ref,...rest]=line.split('\0');return [ref,rest];}):[]);
 const fact=name=>{
  const [tip,upstream,push,checkout]=facts.get(`${HEADS_PREFIX}${name}`)??[];
  if(!validHead(tip))return `${name}: its tip cannot be read`;
  if(partial)return `${name} at ${tip} (upstream, push and checkout: not read)`;
  return `${name} at ${tip} (upstream: ${upstream||'none'}; push: ${push||'none'}; checked out: ${checkout||'no'})`;
 };
 return stop('ASC_CHAIN_UNREADABLE',`A previously renamed branch name has been reused; establish the review branch identity (rename chain: ${chain.join(', ')}; existing now: ${live.join(', ')}; Git records: ${records.join('; ')}; branches: ${live.map(fact).join('; ')}). Git's records and the commits do not tell which existing branch was made again. See "改名したbranchの旧名を作り直した場合" in v05/USAGE.md`);
}
/** Resolve local aliases recorded by Git, without using commit equality as branch identity. With reuse 'include', a chain
 * with more than one existing name does not stop and is taken whole: only for a caller to which more aliases can only add
 * a reason to stop (another branch's findings, prReviewBranches). */
export function relatedReviewBranches(worktree,branches,snapshots,pass,{reuse='stop'}={}){
 const selected=new Set(branches.filter(validBranchName));
 if(!selected.size)return [...branches];
 const {groups,liveNames}=branchAliases(worktree,snapshots,pass);
 // Renames may be chained. Follow the entire known alias group, including currently absent old names.
 let size;
 do{size=selected.size;for(const group of groups)if(group.some(branch=>selected.has(branch)))for(const branch of group)if(validBranchName(branch))selected.add(branch);}while(size!==selected.size);
 for(const seed of branches.filter(validBranchName)){
  const aliases=new Set([seed]);let old;do{old=aliases.size;for(const group of groups)if(group.some(name=>aliases.has(name)))for(const name of group)aliases.add(name);}while(old!==aliases.size);
  if(reuse!=='include'&&[...aliases].filter(name=>liveNames.has(name)).length>1)throw reusedNameStop(worktree,aliases,groups,liveNames);
 }
 const result=[...selected];
 if(snapshots){
  const identity=values=>JSON.stringify([...values].sort());
  retainReviewInventory(snapshots,`review aliases${reuse==='include'?' including reuse':''}:${worktree}:${identity(branches)}`,pass=>identity(relatedReviewBranches(worktree,branches,undefined,pass,{reuse})),identity(result),{deferred:true});
 }
 return result;
}

/** The identity of the worktrees (`git worktree list --porcelain -z`) whose records a judgement for `branches` depends
 * on: those on one of the branches, and detached ones (#2462). A worktree of another branch made or removed meanwhile is
 * another session's. Without `branches` (unknown), every worktree. */
export function reviewWorktreeLocations(output,branches=null){
 return JSON.stringify(output.split('\0\0').map(record=>record.split('\0')).filter(([name])=>name.startsWith('worktree '))
  .map(([name,...details])=>[name,details.find(value=>value.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length)??null])
  .filter(([,branch])=>!branches||branch===null||branches.includes(branch)).sort());
}
// #2504: one judgement (its captures, `snapshots`) reads a mapping and the repository's reads under it once; a later part
// of the same judgement uses that read. Its boundary still reads them again (its own pass).
const mappingReads=new WeakMap();
const mappingReadsOf=snapshots=>{let reads=mappingReads.get(snapshots);if(!reads)mappingReads.set(snapshots,reads=new Map());return reads;};
/** Resolve the PR's remote ref to local work branches using explicit Git tracking/push configuration. */
function prReviewBranchMapping(worktree,repo,prBranch,snapshots,pass){
 if(snapshots){
  const reads=mappingReadsOf(snapshots),key=`PR branch mapping:${worktree}:${repo}:${prBranch}`;
  if(!reads.has(key))reads.set(key,readPrReviewBranchMapping(worktree,repo,prBranch,snapshots,pass));
  return reads.get(key);
 }
 // #2475: one boundary (its pass) reads the mapping once, for every retained key that compares it.
 if(!pass)return readPrReviewBranchMapping(worktree,repo,prBranch,snapshots,pass);
 const key=`PR branch mapping:${worktree}:${repo}:${prBranch}`;
 if(!pass.has(key))pass.set(key,readPrReviewBranchMapping(worktree,repo,prBranch,undefined,pass));
 return pass.get(key);
}
function readPrReviewBranchMapping(worktree,repo,prBranch,snapshots,pass){
 // #2475: in a boundary, the mappings of every PR branch (this PR's, and a receipt's that a resolution depends on) share
 // the reads of one worktree (remotes, their URLs, the local branch rows). #2504: a judgement's reads are shared the same
 // way, under its captures. The key is the worktree, not the common directory: with extensions.worktreeConfig each
 // worktree has its own remotes and tracking (CodeRabbit on #2507).
 const shared=pass??(snapshots&&mappingReadsOf(snapshots)),place=path.resolve(worktree);
 const read=args=>{
  const key=shared&&`mapping read:${place}:${JSON.stringify(args)}`;
  if(key&&shared.has(key))return shared.get(key);
  const r=gitRun(worktree,args),out=r.status===0?gitPathOutput(r.stdout):null;
  if(key)shared.set(key,out);
  return out;
 };
 const remotes=read(['remote']);
 if(remotes===null)throw stop('ASC_CHAIN_UNREADABLE','Git could not read the repository remotes');
 const matching=new Set(),independent=new Set();
 for(const remote of remotes.split('\n').filter(Boolean)){
  const fetch=read(['remote','get-url','--all',remote]),push=read(['remote','get-url','--all','--push',remote]);
  if(!fetch||!push)continue;
  const configured=read(['config','--get-all',`remote.${remote}.url`]),configuredPush=read(['config','--get-all',`remote.${remote}.pushurl`]);
  // Git preserves the order of configured URLs when it resolves insteadOf/pushInsteadOf.
  // Evaluate each configured/effective pair using the same repository identity rules as delegation-check.
  const fetchUrls=fetch.split('\n'),pushUrls=push.split('\n');
  const fetchConfig=configured?.split('\n')??[],pushConfig=configuredPush?.split('\n')??fetchConfig;
  if(fetchUrls.length!==fetchConfig.length||pushUrls.length!==pushConfig.length)continue;
  const pairs=[...fetchUrls.map((url,index)=>[fetchConfig[index],url]),...pushUrls.map((url,index)=>[pushConfig[index],url])];
  const destinations=pairs.map(([raw,url])=>originRepository(args=>args[0]==='remote'&&args[1]==='get-url'?url:args[0]==='config'&&args[2]===`remote.${remote}.url`?raw:read(args)?.trim()??null,{remote}));
  if(destinations.some(target=>!target.host||!target.repo))continue;
  const identities=new Set(destinations.map(target=>`${target.host}/${target.repo.toLowerCase()}`));
  if(identities.size!==1)continue;
  if(identities.has(`github.com/${repo.toLowerCase()}`))matching.add(remote);else independent.add(remote);
 }
 if(!matching.size)throw stop('ASC_CHAIN_UNREADABLE','The PR repository does not match a Git remote in this worktree');
 const refs=read(['for-each-ref','--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(push:remotename)%00%(push:remoteref)%00%(objectname)','refs/heads']);
 if(refs===null)throw stop('ASC_CHAIN_UNREADABLE','Git could not read the local branch mapping');
 const branches=refs.split('\n').filter(Boolean).map(line=>line.split('\0'));
 const target=`refs/heads/${prBranch}`;
 const explicit=branches.filter(([,up,upRef,push,pushRef])=>(matching.has(up)&&upRef===target)||(matching.has(push)&&pushRef===target)).map(([ref])=>ref.slice(HEADS_PREFIX.length));
 const same=branches.find(([ref])=>ref===target);
 const destinations=row=>[[row[1],row[2]],[row[3],row[4]||(row[3]===row[1]?row[2]:null)]].filter(([remote,ref])=>remote||ref);
 if(same&&destinations(same).some(([remote,ref])=>!matching.has(remote)||ref!==target))
  throw stop('ASC_CHAIN_UNREADABLE','The same-named local branch is mapped to a different remote ref; establish its relationship to the PR branch');
 if(branches.some(row=>explicit.includes(row[0].slice(HEADS_PREFIX.length))&&destinations(row).some(([remote,ref])=>!matching.has(remote)||ref!==target)))throw stop('ASC_CHAIN_UNREADABLE','The local branch has conflicting remote destinations; establish its relationship to the PR branch');
 const selected=relatedReviewBranches(worktree,explicit.length?explicit:[prBranch],snapshots,pass);
 const localBranches=branches.map(([ref])=>ref.slice(HEADS_PREFIX.length));
 const result={selected,localBranches,branches,explicit,matching,independent,target,destinations,read};
 if(snapshots){
  // #2462: the rows of this PR's branches only; another local branch made, moved or removed meanwhile is not this PR's.
  const identity=mapping=>JSON.stringify({selected:[...mapping.selected].sort(),branches:mapping.branches.filter(([ref])=>ref===mapping.target||mapping.selected.includes(ref.slice(HEADS_PREFIX.length))).map(row=>row.slice(0,5)),explicit:mapping.explicit,matching:[...mapping.matching].sort(),independent:[...mapping.independent].sort(),target:mapping.target});
  retainReviewInventory(snapshots,`PR branch mapping:${worktree}:${repo}:${prBranch}`,pass=>identity(prReviewBranchMapping(worktree,repo,prBranch,undefined,pass)),identity(result),{deferred:true});
 }
 return result;
}
/** The durable entry and publication inventories are monotonic during normal publication. A change while
 * reading means the resolution markers could belong to a different snapshot. Requiring another read prevents
 * an older entry from being omitted together with a newer one. */
function ledgerNames(directory){
 try{return fs.readdirSync(directory).sort();}catch(error){if(error.code==='ENOENT')return [];throw stop('ASC_CHAIN_UNREADABLE','The review ledger inventory could not be read');}
}
function ledgerInventory(common,branches=null){
 const root=path.join(common,LEDGER_DIR),expected=path.join(common,'asc-review-expected');
 const keys=(branches?branches.map(branch=>path.basename(ledgerBranchDir(common,branch))):[...new Set([...ledgerNames(root),...ledgerNames(expected)])].filter(key=>/^[a-f0-9]{32}$/.test(key))).sort();
 return JSON.stringify(keys.map(key=>[key,ledgerNames(path.join(root,key)).filter(name=>ENTRY_NAME.test(name)),ledgerNames(path.join(expected,key)).filter(name=>ENTRY_NAME.test(name))]));
}
// The patch options of every patch-id compared for copies (#2434), for the judgement and the commit index alike (#2831).
const DIFF=['--no-color','--no-ext-diff','--no-textconv','--no-renames'];
/* #2831 (review N1・r0-Q1): one definition of "the same change", used by the judgement (a copy of a commit or of a merge's
 * change) and by the commit index (its keys and patch sizes) alike: the patch-id (`git patch-id --stable`) of the patch the
 * plumbing `diff-tree -p` gives in Git's default settings. The user's and the system configuration are not read, the
 * repository's own settings that plumbing reads are given their defaults, and attributes are read from an empty tree (no
 * .gitattributes of a worktree, a branch or the index applies). Full object names, so the abbreviation (which grows with
 * the repository) does not change a binary change's id. A repository's info/attributes still applies to Git: there the
 * judgement compares as it reads, and the index clears no record (repositoryAttributes). */
const EMPTY_TREE={40:'4b825dc642cb6eb9a060e54bf8d69288fbee4904',64:'6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321'};
const PATCH_GIT=[...ISOLATED_GIT_ARGS,'-c','core.quotePath=true','-c','core.bigFileThreshold=512m','-c','patchid.verbatim=false','--no-replace-objects'];
const PATCH=[...DIFF,'--full-index','--ignore-submodules=none'];
const patchGit=(cwd,args,sha,options={})=>gitRun(cwd,[...PATCH_GIT,...args],{env:{...isolatedGitEnv(),GIT_ATTR_SOURCE:EMPTY_TREE[sha.length]},maxBuffer:PATCH_LOG_BYTES,...options});
/* #2831 (review N2): a Git that does not know GIT_ATTR_SOURCE ignores it, and a worktree's .gitattributes then applies to
 * one side of the index only. Whether it applies is asked of this Git once per PATH (the git it runs): in a new scratch
 * repository (no template), a path whose worktree .gitattributes says -diff must give its text patch with the attributes
 * read from an empty tree. Any other answer, or a failure, is false: the index then clears no record and keeps no entry,
 * and every record is compared as before. */
const attrSourceAnswers=new Map();
export function attrSourceIsolates(){
 const key=`${process.env.PATH??''}\0${process.env.GIT_EXEC_PATH??''}`;
 if(attrSourceAnswers.has(key))return attrSourceAnswers.get(key);
 let answer=false,dir=null;
 try{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'asc-attr-source-'));
  const env=isolatedGitEnv(),git=(args,input)=>spawnSync('git',['-C',dir,...args],{encoding:'utf8',timeout:30000,env,input});
  if(git(['init','-q','--template=']).status===0){
   fs.writeFileSync(path.join(dir,'.gitattributes'),'f -diff\n');
   fs.writeFileSync(path.join(dir,'a'),'a\n');fs.writeFileSync(path.join(dir,'b'),'b\n');
   const blobs=git(['hash-object','-w','--','a','b']),[one,two]=blobs.status===0?blobs.stdout.split('\n'):[];
   const trees=one&&two?git(['mktree','--batch'],`100644 blob ${one}\tf\n\n100644 blob ${two}\tf\n`):null;
   const [from='',to='']=trees?.status===0?trees.stdout.split('\n'):[];
   if(EMPTY_TREE[from.length]&&to.length===from.length){
    const diff=spawnSync('git',['-C',dir,...PATCH_GIT,'diff-tree','-p',...PATCH,from,to],{encoding:'utf8',timeout:30000,env:{...env,GIT_ATTR_SOURCE:EMPTY_TREE[from.length]}});
    answer=diff.status===0&&!diff.error&&/^-a$/m.test(diff.stdout)&&/^\+b$/m.test(diff.stdout);
   }
  }
 }catch{answer=false;}finally{if(dir)fs.rmSync(dir,{recursive:true,force:true});}
 attrSourceAnswers.set(key,answer);
 return answer;
}
/** (review r0-Q1) The Git an entry's ids are computed with (`git version`), when its attribute source isolates; null
 * otherwise or when unreadable. An entry is used only by the same Git, so both sides of a lookup are computed alike; with
 * null, the index keeps no entry and clears no record. */
const gitVersionAnswers=new Map();
export function patchGitVersion(){
 const key=`${process.env.PATH??''}\0${process.env.GIT_EXEC_PATH??''}`;
 if(gitVersionAnswers.has(key))return gitVersionAnswers.get(key);
 let version=null;
 if(attrSourceIsolates()){
  const answer=spawnSync('git',['version'],{encoding:'utf8',timeout:30000,env:isolatedGitEnv()});
  version=answer.status===0&&!answer.error&&answer.stdout.trim()?answer.stdout.trim():null;
 }
 gitVersionAnswers.set(key,version);
 return version;
}
/** The patch-id of each commit of a `commit <sha>`-led patch log (a commit with an empty patch has none). null: unreadable. */
function patchIdsIn(cwd,log,sha){
 if(!log)return new Map();
 const ids=patchGit(cwd,['patch-id','--stable'],sha,{input:log});
 return ids.status!==0||ids.error?null:new Map(ids.stdout.split('\n').filter(Boolean).map(line=>line.split(' ')).map(([id,commit])=>[commit,id]));
}
/** Each commit (not a merge) of shas: {id, bytes} (id null for an empty change; bytes, the size of its part of the patch
 * log), or null when Git does not give it. Read in bounded parts; a part that fails is read one commit at a time. */
export function commitPatchFacts(cwd,shas){
 const out=new Map();
 const read=chunk=>{
  const log=patchGit(cwd,['diff-tree','--stdin','-r','-p',...PATCH,'--pretty=medium','--root'],chunk[0],{input:`${chunk.join('\n')}\n`});
  const ids=log.status===0&&!log.error?patchIdsIn(cwd,log.stdout,chunk[0]):null;
  if(!ids){if(chunk.length>1)for(const sha of chunk)read([sha]);else out.set(chunk[0],null);return;}
  // A part's size does not depend on its place in the log (the last part has no separating line).
  const sizes=new Map(logParts(log.stdout).map(([sha,part])=>[sha,Buffer.byteLength(part.replace(/\n*$/,'\n'))]));
  for(const sha of chunk)out.set(sha,{id:ids.get(sha)??null,bytes:sizes.get(sha)??0});
 };
 for(let at=0;at<shas.length;at+=INDEX_CHUNK)read(shas.slice(at,at+INDEX_CHUNK));
 return out;
}
/** The change of merge M against one parent: {id, bytes} (no id when empty or past the bound), or null when unreadable. */
export function mergePatchFacts(cwd,merge,parent){
 const diff=patchGit(cwd,['diff-tree','-p',...PATCH,parent,merge],merge);
 if(diff.status!==0||diff.error)return null;
 const part=diff.stdout?`commit ${merge}\n${diff.stdout}`:'',bytes=Buffer.byteLength(part);
 if(!part||bytes>PATCH_LOG_BYTES)return {id:null,bytes};
 const ids=patchIdsIn(cwd,part,merge);
 return ids===null?null:{id:ids.get(merge)??null,bytes};
}
/** Whether the repository has an info/attributes file, which Git applies whatever the attribute source (true when it
 * cannot be told): the index then clears no record and its entries are coarse. */
function repositoryAttributes(cwd){
 const common=gitRun(cwd,['rev-parse','--path-format=absolute','--git-common-dir']),dir=gitPathOutput(common.stdout??'');
 if(common.status!==0||!dir)return true;
 try{return fs.statSync(path.join(dir,'info','attributes')).size>0;}catch(error){return error.code!=='ENOENT';}
}
/** Whether merge M (of exactly two parents) is the merge Git makes of them: its tree is merge-tree's. null: unreadable. */
function cleanMergeIn(cwd,merge,parents){
 if(parents.length!==2)return false;
 // (CodeRabbit) Isolated like host-session's recomputation: no merge driver of the user or system configuration runs.
 const merged=gitRun(cwd,[...ISOLATED_GIT_ARGS,'--no-replace-objects','merge-tree','--write-tree','--no-messages',...parents],{env:isolatedGitEnv()});
 if(merged.status===1)return false;
 const tree=gitRun(cwd,['--no-replace-objects','rev-parse','--verify','--end-of-options',`${merge}^{tree}`]);
 if(merged.status!==0||tree.status!==0)return null;
 return merged.stdout.split('\n')[0].trim()===tree.stdout.trim();
}
/* #2831: the commit index. An entry is what the SHAs of a reviewed commit (point) and of a commit of the merge target
 * (base) alone decide: the commits of point outside base; the patch-id of each that is not a merge; for each merge, the
 * patch-ids of its changes against every parent (a clean merge of base's history included: whether a merge is clean
 * depends on the repository's merge settings, which an entry does not keep; more ids only send more records to the
 * comparison, which leaves out a clean merge as before); and the size of their patches. They are computed by the same functions (commitPatchFacts, mergePatchFacts) the
 * judgement compares with, so a change the judgement takes as a copy has the same id in the index, wherever and whenever
 * either is computed. The facts never change, so an entry is kept in the common directory
 * (asc-review-index/v2/<point>/<base>.json; v1 kept other keys and is not read), outside the review ledger, and read by
 * later checks. merge-check looks up a deleted branch's record against this PR's own commits: a record whose entry shares
 * no commit and no patch-id with them cannot reach this PR, so the history is not compared again, and the cost does not
 * grow with the number of past branches. An entry Git does not give whole is coarse: its record is always compared. A
 * file that is broken, of another form, or does not match its own digest is not used and is computed again. */
export const COMMIT_INDEX_DIR='asc-review-index',COMMIT_INDEX_SCHEMA='asc-review-commit-index/v2';
const INDEX_NAME=/^([a-f0-9]{40}|[a-f0-9]{64})\.json$/,INDEX_FILE_BYTES=64*1024*1024,INDEX_CHUNK=256;
const indexDir=(common,point)=>path.join(common,COMMIT_INDEX_DIR,'v2',point);
const indexBody=entry=>JSON.stringify([entry.schema,entry.point,entry.base,entry.commits,entry.commitIds,entry.mergeIds,entry.patchBytes,entry.coarse,entry.git]);
const sortedShas=list=>Array.isArray(list)&&list.every((value,index)=>validHead(value)&&(!index||list[index-1]<value));
/** The usable entries of a point: an entry that cannot be read or trusted, or that another Git computed, is left out. */
export function readCommitIndex(common,point){
 const git=patchGitVersion();
 if(!validHead(point)||!git)return [];
 let names;try{names=fs.readdirSync(indexDir(common,point));}catch{return [];}
 const out=[];
 for(const name of names){
  const base=INDEX_NAME.exec(name)?.[1];if(!base)continue;
  try{
   const file=path.join(indexDir(common,point),name),stat=fs.lstatSync(file);
   if(!stat.isFile()||stat.size>INDEX_FILE_BYTES)continue;
   const entry=JSON.parse(fs.readFileSync(file,'utf8'));
   if(entry?.schema!==COMMIT_INDEX_SCHEMA||entry.point!==point||entry.base!==base||!sortedShas(entry.commits)||!sortedShas(entry.commitIds)||!sortedShas(entry.mergeIds)||!Number.isSafeInteger(entry.patchBytes)||entry.patchBytes<0||typeof entry.coarse!=='boolean'||entry.git!==git||entry.sha256!==sha256(indexBody(entry)))continue;
   out.push(entry);
  }catch{/* not usable: computed again */}
 }
 return out;
}
/** Publishes an entry whole (a temporary file renamed into place): a reader sees the old file, the new one or none, and
 * two writers of one entry write the same bytes. A write that fails leaves the record to be computed again. */
function writeCommitIndex(common,entry){
 let tmp=null;
 try{
  const dir=indexDir(common,entry.point);fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,`${entry.base}.json`);tmp=`${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp,JSON.stringify({...entry,sha256:sha256(indexBody(entry))})+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file);tmp=null;
 }catch{/* best effort */}finally{if(tmp)try{fs.rmSync(tmp,{force:true});}catch{/* best effort: a check does not stop on it */}}
}
/** Each `commit <sha>` part of a patch log. */
const logParts=text=>text.split(/^(?=commit [0-9a-f]{40,64}$)/m).map(part=>[/^commit ([0-9a-f]{40,64})$/m.exec(part)?.[1],part]).filter(([sha])=>sha);
/** The entries of these points against base, computed together: one history read, and the changes in bounded parts.
 * A point is left out when its history cannot be read; a change whose patch cannot be read makes the entries that
 * contain it coarse, and so does a repository's info/attributes. */
export function computeCommitIndex(cwd,points,base){
 const out=new Map(),wanted=[...new Set(points.filter(validHead))],git=patchGitVersion();
 if(!wanted.length||!validHead(base)||!git)return out;
 const list=gitRun(cwd,[...ISOLATED_GIT_ARGS,'--no-replace-objects','rev-list','--parents','--stdin'],{env:isolatedGitEnv(),input:`${wanted.join('\n')}\n^${base}\n`,maxBuffer:PATCH_LOG_BYTES});
 if(list.status!==0||list.error)return out;
 // Every commit of the points outside base: a parent not listed is in base.
 const parents=new Map(list.stdout.split('\n').filter(Boolean).map(line=>{const [sha,...rest]=line.split(' ');return [sha,rest];}));
 const ids=new Map(),mergeIds=new Map(),bytes=new Map(),coarse=new Set();
 const attributes=repositoryAttributes(cwd);
 for(const [sha,fact] of commitPatchFacts(cwd,[...parents].filter(([,of])=>of.length<2).map(([sha])=>sha))){
  if(!fact){coarse.add(sha);continue;}
  if(fact.id)ids.set(sha,fact.id);
  bytes.set(sha,fact.bytes);
 }
 for(const [merge,of] of parents){
  if(of.length<2)continue;
  mergeIds.set(merge,new Set());
  for(const parent of of){
   const fact=mergePatchFacts(cwd,merge,parent);
   if(!fact){coarse.add(merge);break;}
   if(fact.id)mergeIds.get(merge).add(fact.id);
   bytes.set(merge,(bytes.get(merge)??0)+fact.bytes);
  }
 }
 const sorted=values=>[...new Set(values)].sort();
 for(const point of wanted){
  const commits=[],stack=parents.has(point)?[point]:[],seen=new Set(stack);
  while(stack.length){const sha=stack.pop();commits.push(sha);for(const parent of parents.get(sha))if(parents.has(parent)&&!seen.has(parent)){seen.add(parent);stack.push(parent);}}
  out.set(point,{schema:COMMIT_INDEX_SCHEMA,point,base,commits:sorted(commits),commitIds:sorted(commits.filter(sha=>ids.has(sha)).map(sha=>ids.get(sha))),mergeIds:sorted(commits.flatMap(sha=>[...(mergeIds.get(sha)??[])])),
   patchBytes:commits.reduce((sum,sha)=>sum+(bytes.get(sha)??0),0),coarse:attributes||commits.some(sha=>coarse.has(sha)),git});
 }
 return out;
}
/** #2831: at the time a review is recorded, the entry of its reviewed commit against its scope base (best effort: a later
 * merge-check computes what is missing). A shallow or grafted history hides commits, so it records none. */
function indexReviewedCommit(common,point,base){
 try{
  if(!validHead(point)||!validHead(base)||partialHistory(common,common))return;
  const entry=computeCommitIndex(common,[point],base).get(point);
  if(entry)writeCommitIndex(common,entry);
 }catch{/* best effort */}
}
/** Whether the comparison of prReviewBranches can tie a record's entry to this PR's (pr: its commits, ids and size as
 * sets): a shared commit; a commit's change in this PR as a commit or a merge's change; a merge's change of the record
 * carried by a commit of this PR (each by the same patch-id). Where a merge is compared, prReviewBranches stops on patches
 * past PATCH_LOG_BYTES: a record or a PR that may reach that bound (half of it, as the index sums every commit outside
 * its base, and the message part of a size may be read in another encoding) is compared, so it stops as before. (review
 * N3) Whether or not either has a merge with an id: a merge past the bound has none. */
export function indexReaches(entry,pr,bound=PATCH_LOG_BYTES){
 const nearBound=bytes=>bytes>bound/2;
 return entry.coarse||entry.commits.some(sha=>pr.commits.has(sha))||entry.commitIds.some(id=>pr.commitIds.has(id)||pr.mergeIds.has(id))||entry.mergeIds.some(id=>pr.commitIds.has(id))
  ||nearBound(entry.patchBytes)||nearBound(pr.patchBytes);
}
/** The lookup of one judgement (this PR's HEAD against the merge target's tip). clears(points) is true only when every
 * point is a commit Git has, has a usable entry (its base in the tip; missing ones are computed and kept), and shares no
 * commit and no patch-id with this PR's commits outside the tip; then no comparison of prReviewBranches can tie it to this
 * PR. Anything else (a repository with info/attributes, or a Git whose attribute source does not isolate, included) is
 * false, and the caller compares as before. */
function commitIndexLookup(worktree,common,head,baseTip){
 const cache=new Map();let pr;
 const present=shas=>{
  if(!shas.length)return new Set();
  const answer=gitRun(worktree,['--no-replace-objects','cat-file','--batch-check=%(objectname) %(objecttype)'],{input:`${shas.join('\n')}\n`,maxBuffer:PATCH_LOG_BYTES});
  if(answer.status!==0||answer.error)return null;
  return new Set(answer.stdout.split('\n').map(line=>line.split(' ')).filter(([sha,type])=>type==='commit'&&validHead(sha)).map(([sha])=>sha));
 };
 const load=points=>{
  const need=[...new Set(points)].filter(point=>validHead(point)&&!cache.has(point));
  if(!need.length)return;
  const stored=new Map(need.map(point=>[point,readCommitIndex(common,point)]));
  const bases=[...new Set([...stored.values()].flat().map(entry=>entry.base).filter(base=>base!==baseTip))];
  const have=present([...need,...bases]);
  if(!have){for(const point of need)cache.set(point,null);return;}
  // A base of an entry counts only when it is in the tip now: its commits outside that base include those outside the tip.
  const live=bases.filter(base=>have.has(base));let outside=new Set();
  if(live.length){
   const answer=gitRun(worktree,['--no-replace-objects','rev-list','--stdin'],{input:`^${baseTip}\n${live.join('\n')}\n`,maxBuffer:PATCH_LOG_BYTES});
   outside=answer.status===0&&!answer.error?new Set(answer.stdout.split('\n').filter(Boolean)):null;
  }
  const inTip=base=>base===baseTip||(outside!==null&&have.has(base)&&!outside.has(base));
  const compute=[];
  for(const point of need){
   if(!have.has(point)){cache.set(point,null);continue;}
   const entry=stored.get(point).find(item=>item.base===baseTip)??stored.get(point).find(item=>inTip(item.base));
   if(entry)cache.set(point,entry);else compute.push(point);
  }
  const made=computeCommitIndex(worktree,compute,baseTip);
  for(const point of compute){const entry=made.get(point)??null;cache.set(point,entry);if(entry)writeCommitIndex(common,entry);}
 };
 const prSide=()=>{
  if(pr!==undefined)return pr;
  if(!patchGitVersion())return pr=null;
  const have=present([head,baseTip]);
  if(!have?.has(head)||!have.has(baseTip)||repositoryAttributes(worktree))return pr=null;
  load([head]);const entry=cache.get(head);
  return pr=entry&&!entry.coarse?{commits:new Set(entry.commits),commitIds:new Set(entry.commitIds),mergeIds:new Set(entry.mergeIds),patchBytes:entry.patchBytes}:null;
 };
 const reaches=entry=>indexReaches(entry,pr);
 return {
  prefetch(points){if(prSide())load(points);},
  clears(points){if(!points.length||!prSide())return false;load(points);return points.every(point=>{const entry=cache.get(point);return Boolean(entry)&&!reaches(entry);});},
 };
}
/** (#2398) baseTip is the current tip of the PR's merge target (not the chain's older merge base). A record of a branch
 * whose mapping is unknown is no longer this PR's when every reviewed HEAD it owes is committed content contained by
 * that tip, and no local branch of its owner reaches into this PR's range. A tip Git does not have, or a review of
 * uncommitted content, establishes nothing, and the record keeps stopping the PR. */
// #2419: mergedPrBranch(name) is the caller's read (merge-check reads GitHub) of the merged PRs of that branch, each
// {headSha, mergedAt}. A record (findings or question) of uncommitted content (or without committedOnly) whose HEAD is in the merge
// target's tip no longer stops an unrelated PR after its local branch is gone when it belongs to such a PR: its HEAD is
// in that PR's head and it was recorded before that PR merged (a later reuse of the name keeps stopping). No PR, a throw,
// or a record without its time keeps the stop (fail closed). A review question uses its raisedAt (its record time).
// #2783: `mapped(branches)` sees this PR's branches before the other branches are judged, so a caller's refusal that
// depends on them alone (a review branch that does not map to this PR) comes first, not after the long comparison.
export function prReviewBranches(worktree,repo,prBranch,{head=null,base=null,baseTip=null,snapshots=new Map(),mergedPrBranch=null,deferBoundary=false,mapped=null,commitIndex=true}={}){
 const mapping=prReviewBranchMapping(worktree,repo,prBranch,snapshots);
 const {selected,localBranches,branches,explicit,matching,independent,target,destinations}=mapping;
 if(typeof mapped==='function')mapped([...selected]);
 // #2462: only the records of this PR's branch and its aliases decide it, so only they are retained. The other branches'
 // records are read to stop on one that reaches this PR, as they are at the time of the scan; their later change is
 // another session's and does not stop this check (scan holds their snapshots apart from the judgement's).
 const common=commonDirOf(worktree),root=path.join(common,LEDGER_DIR),own=[...selected],before=ledgerInventory(common,own),scan=new Map();
 retainReviewInventory(snapshots,`ledger branches:${common}:${JSON.stringify([...own].sort())}`,()=>ledgerInventory(common,own),before);
 const names=dir=>{try{return fs.readdirSync(dir);}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const aliases=new Map();
 // #2499: another branch's aliases are taken whole even when a name of its chain was made again. Every use below only
 // excludes its findings when all of its aliases' refs allow it, or stops when any of them reaches this PR, so more names
 // can only keep the stop; the PR branch's own chain (selected) still stops on a reuse.
 const aliasesOf=name=>{if(!aliases.has(name))aliases.set(name,relatedReviewBranches(worktree,[name],scan,undefined,{reuse:'include'}));return aliases.get(name);};
 // #2475: a view is what one read of the branches says (the scan's, or a boundary's fresh one): its rows, its local
 // branch names, the aliases and tips of a name. The judgement of another branch takes the view it is made from.
 const independentBranch=(name,v=view)=>{const refs=v.branches.filter(([ref])=>v.aliasesOf(name).includes(ref.slice(HEADS_PREFIX.length)));return Boolean(refs.length&&refs.every(ref=>destinations(ref).length&&destinations(ref).every(([remote,destination])=>remote&&destination&&(independent.has(remote)||(matching.has(remote)&&destination!==target)))));};
 // (CodeRabbit) The tip is the one of the read's rows (for-each-ref %(objectname)), so the basis kept for a branch and the
 // tip its judgement used are the same.
 const tipOf=rows=>alias=>{
  const tip=rows.find(([ref])=>ref===`${HEADS_PREFIX}${alias}`)?.[5];
  if(!validHead(tip))throw stop('ASC_CHAIN_UNREADABLE','A local branch with review records cannot be read');
  return tip;
 };
 const branchTip=tipOf(branches);
 const inTip=(target,committedOnly)=>{
  if(committedOnly!==true||!validHead(baseTip)||!validHead(target))return false;
  const answer=gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',target,baseTip]);
  return answer.status===0;
 };
 // (CodeRabbit) Read once, when a negative answer would be used: in a shallow or grafted history it shows nothing.
 let partial;const shallow=()=>partial??=partialHistory(worktree,common);
 const view={branches,localBranches,aliasesOf,branchTip,shallow};
 // #2831: a record of a branch with no local name left (its aliases included), of committed content, in a complete history,
 // is first looked up in the commit index by this PR's commits. When none of its reviewed commits can be tied to them, no
 // comparison below can tie it either, so it is not compared; otherwise (or with any doubt) it is compared as before.
 const lookup=commitIndex&&validHead(head)&&validHead(baseTip)?commitIndexLookup(worktree,common,head,baseTip):null;
 const indexClears=(owners,points,v)=>Boolean(lookup)&&owners.every(name=>!v.aliasesOf(name).some(alias=>v.localBranches.includes(alias)))&&points.every(validHead)&&!v.shallow()&&lookup.clears(points);
 const indexPoints=records=>records.filter(record=>record.committedOnly===true).map(record=>record.targetHead??record.head).filter(validHead);
 const SHALLOW='the history is shallow or grafted, so Git cannot show that this PR does not contain its commits; fetch the full history (git fetch --unshallow)';
 const tipInPr=(name,v=view)=>v.aliasesOf(name).filter(alias=>v.localBranches.includes(alias)).some(alias=>{const tip=v.branchTip(alias);return !inTip(tip,true)&&(questionAncestor(worktree,tip,head)||v.shallow());});
 const prMerged=new Map(),prReadErrors=new Map(),time=value=>typeof value==='string'?Date.parse(value):NaN;
 const mergedPrs=name=>{
  if(typeof mergedPrBranch!=='function')return [];
  if(!prMerged.has(name)){let prs;try{prs=mergedPrBranch(name);}catch(error){prs=[];prReadErrors.set(name,String(error?.message??error).split('\n')[0].slice(0,200));}prMerged.set(name,Array.isArray(prs)?prs.filter(pr=>validHead(pr?.headSha)&&Number.isFinite(time(pr.mergedAt))):[]);}
  return prMerged.get(name);
 };
 const inPrHead=(target,sha)=>target===sha||gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',target,sha]).status===0;
 const ofMergedPr=([target,,recordedAt],owners)=>Number.isFinite(time(recordedAt))&&owners.length>0&&owners.every(name=>mergedPrs(name).some(pr=>time(recordedAt)<=time(pr.mergedAt)&&inPrHead(target,pr.headSha)));
 // Git containment first, so a record outside the tip costs no GitHub read.
 const mergedIntoTarget=(targets,owners,v=view)=>validHead(head)&&validHead(baseTip)&&targets.length>0&&targets.every(([target])=>inTip(target,true))&&targets.every(record=>record[1]===true||ofMergedPr(record,owners))&&!owners.some(name=>tipInPr(name,v));
 // #2434: a branch whose mapping is unknown owes this PR its open findings only when Git history ties them to the merge:
 // a reviewed commit or a local tip of the branch outside the merge target that shares a commit of this PR (a merge,
 // a fast-forward, or a branch started from this PR), or whose patch an equivalent commit of this PR carries (a
 // cherry-pick or rebase; their patch-ids are compared, as `git rev-list --cherry-mark` does, in Git's default settings
 // (commitPatchFacts); a merge commit of the branch copied with
 // `cherry-pick -m` is compared by its change against each parent). A review of uncommitted content, or history Git cannot
 // compare or that is shallow, keeps the stop. Limit: a squash, or a copy edited while applied, changes the patch, so Git cannot tie it to
 // the branch and it is not seen (the same holds for review questions, which use the same patch comparison).
 const contains=(sha,tip)=>{const answer=gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',sha,tip]).status;return answer===0?true:answer===1?false:null;};
 const UNREADABLE='Git cannot establish that this PR and its merge target do not contain its reviewed commits';
 // Only the commits outside the merge target are compared, on both sides: a copy that reached this PR through the target
 // is the target's (review M1), and an old fork point costs no patch-ids of the target's history (review Q1).
 // #2783: what a commit's id alone decides (its patch-id, a merge's change against a parent, whether a merge is the one
 // Git makes) is computed once per judgement, not again for each record of a branch that is gone. A failed read is not
 // kept, so it is asked again (and fails closed as before).
 const commitPatchIds=new Map(),mergePatches=new Map(),cleanMerges=new Map();
 // #2831 (review N1・r0-Q1): the patch-ids are those of commitPatchFacts and mergePatchFacts, as in the commit index.
 const commitFacts=shas=>{
  const missing=shas.filter(sha=>!commitPatchIds.has(sha));
  if(missing.length)for(const [sha,fact] of commitPatchFacts(worktree,missing))if(fact)commitPatchIds.set(sha,fact);
  return shas.every(sha=>commitPatchIds.has(sha))?shas.map(sha=>commitPatchIds.get(sha)):null;
 };
 const equivalentIn=(point,other,targets)=>{
  // The commits (not merges) of one side outside the other side and the targets.
  const commitsOf=(from,into)=>{
   const list=gitRun(worktree,['--no-replace-objects','rev-list','--no-merges',into,'--not',from,...targets]);
   return list.status!==0||list.error?null:list.stdout.split('\n').filter(Boolean);
  };
  // A commit of the branch whose patch-id a commit of this PR has (what `rev-list --cherry-mark` marks). An empty commit has
  // no patch-id: it carries no change of the branch.
  const mine=commitsOf(other,point),theirs=commitsOf(point,other);
  if(!mine||!theirs)return null;
  if(mine.length&&theirs.length){
   const a=commitFacts(mine),b=commitFacts(theirs);
   if(!a||!b)return null;
   const ids=new Set(b.map(({id})=>id).filter(Boolean));
   if(a.some(({id})=>id&&ids.has(id)))return true;
  }
  // (CodeRabbit) `cherry-pick -m <parent> M` copies the change of a merge M against that parent, which no single commit
  // carries and `--no-merges` leaves out. Each side's merges are compared with the other side's commits (a merge of the
  // branch copied into this PR, or one of this PR copied onto the branch). The change a clean merge brings from the merge
  // target (its other parents are in the target, and its tree is the one Git's merge makes) is the target's, like a copy in
  // the target (review M1); a conflict resolution or another change of the merge's own is compared. A merge whose change
  // is empty yields no patch-id.
  const inTargets=sha=>{let unknown=false;for(const target of targets){const answer=contains(sha,target);if(answer)return true;if(answer===null)unknown=true;}return unknown?null:false;};
  const cleanMerge=(merge,parents)=>{
   const key=[merge,...parents].join(' ');
   if(!cleanMerges.has(key)){const clean=cleanMergeIn(worktree,merge,parents);if(clean===null)return null;cleanMerges.set(key,clean);}
   return cleanMerges.get(key);
  };
  const mergeChanges=(from,into)=>{
   const list=gitRun(worktree,['--no-replace-objects','rev-list','--merges','--parents',from,'--not',into,...targets]);
   if(list.status!==0)return null;
   // The joined size stays bounded as one patch log was (patchLog); each part's patch-id is kept with its size.
   let bytes=0;const ids=new Set();
   for(const [merge,...parents] of list.stdout.split('\n').filter(Boolean).map(line=>line.split(' '))){
    for(const parent of parents){
     const others=parents.filter(sha=>sha!==parent).map(inTargets);
     if(others.includes(null))return null;
     if(others.every(Boolean)){const clean=cleanMerge(merge,parents);if(clean===null)return null;if(clean)continue;}
     const key=`${merge} ${parent}`;
     if(!mergePatches.has(key)){const fact=mergePatchFacts(worktree,merge,parent);if(!fact)return null;mergePatches.set(key,fact);}
     const known=mergePatches.get(key);
     if(known.bytes&&(bytes+=known.bytes)>PATCH_LOG_BYTES)return null;
     if(known.id)ids.add(known.id);
    }
   }
   return ids;
  };
  // The patch-ids of the commits (not merges) of `into` outside `from` and the targets; only a commit not seen before in
  // this judgement is read. (review L1) Each commit's part of the patch log is kept with its size, so the range's whole
  // log is bounded as before.
  const commitCopies=(from,into)=>{
   const shas=commitsOf(from,into),known=shas&&commitFacts(shas);
   if(!known||known.reduce((sum,{bytes})=>sum+bytes,0)>PATCH_LOG_BYTES)return null;
   return new Set(known.map(({id})=>id).filter(Boolean));
  };
  const copied=(from,into)=>{
   const merges=mergeChanges(from,into);
   if(merges===null||!merges.size)return merges&&false;
   const copies=commitCopies(from,into);
   return copies===null?null:[...merges].some(id=>copies.has(id));
  };
  const branchMerge=copied(point,other);
  return branchMerge===false?copied(other,point):branchMerge;
 };
 const findingsReach=(name,open,v=view)=>{
  if(!validHead(head)||!validHead(baseTip)||contains(baseTip,baseTip)!==true||contains(head,head)!==true)return UNREADABLE;
  if(open.some(record=>record.committedOnly!==true))return 'a review of uncommitted content cannot be compared with this PR';
  const points=[...new Set([...open.map(record=>record.targetHead),...v.aliasesOf(name).filter(alias=>v.localBranches.includes(alias)).map(v.branchTip)])];
  for(const point of points){
   if(!validHead(point))return UNREADABLE;
   // A committed review in the merge target is the target's (#2398), whether its branch merged or a copy of it.
   const inTarget=contains(point,baseTip);
   if(inTarget===null)return UNREADABLE;
   if(inTarget)continue;
   if(v.shallow())return SHALLOW;
   const bases=gitRun(worktree,['--no-replace-objects','merge-base','--all',point,head]);
   if(bases.status!==0&&bases.status!==1)return UNREADABLE;
   for(const shared of bases.status===0?bases.stdout.split('\n').filter(Boolean):[]){
    const common=contains(shared,baseTip);
    if(common===null)return UNREADABLE;
    if(!common)return 'this PR contains its commits';
   }
   const equivalent=equivalentIn(point,head,[baseTip]);
   if(equivalent===null)return UNREADABLE;
   if(equivalent)return 'an equivalent change (cherry-pick or rebase) of its commits is in this PR';
  }
  return null;
 };
 // The other branches with records, each [key, name]: the scan's and a boundary's are read alike.
 const others=(v,ownBranches,evidence)=>{
  const known=new Map([...v.localBranches,...ownBranches,DETACHED_LEDGER].map(name=>[path.basename(ledgerBranchDir(common,name)),name])),out=[];
  for(const key of new Set([...names(root),...names(path.join(common,'asc-review-expected'))])){
   if(!/^[a-f0-9]{32}$/.test(key))continue;
   const files=names(path.join(root,key)).filter(name=>ENTRY_NAME.test(name));
   let name=known.get(key);
   if(!name&&files.length){
    const entry=JSON.parse(readReviewEvidenceFile(path.join(root,key,files[0]),evidence).toString('utf8'));
    if(!validBranchName(entry.branch)||path.basename(ledgerBranchDir(common,entry.branch))!==key)throw stop('ASC_CHAIN_BROKEN','An earlier review branch cannot be identified');
    name=entry.branch;
   }
   if(!name){if(names(path.join(common,'asc-review-expected',key)).some(file=>ENTRY_NAME.test(file)))throw stop('ASC_CHAIN_BROKEN','An earlier review branch record is missing');continue;}
   if(name===DETACHED_LEDGER||ownBranches.includes(name))continue;
   out.push([key,name]);
  }
  return out;
 };
 // What the judgement of one other branch depends on in a read: its open findings (a resolution that is lost reopens
 // one), its aliases and their rows (upstream, push destination, tip). The merge target tip and this PR's HEAD are the
 // judgement's own.
 const ownerBasisOf=(name,v)=>{const aliases=[...v.aliasesOf(name)].sort();return JSON.stringify([name,aliases,v.branches.filter(([ref])=>aliases.includes(ref.slice(HEADS_PREFIX.length))).sort()]);};
 const openIdentity=open=>JSON.stringify(open.map(record=>[record.statusSha256,record.targetHead,record.committedOnly,record.recordedAt]));
 // Throws when the branch's open findings reach this PR.
 const judgeOther=(name,open,v)=>{
  if(!open.length||open.every(record=>record.committedOnly===true)&&indexClears([name],open.map(record=>record.targetHead),v))return;
  if(mergedIntoTarget(open.map(record=>[record.targetHead,record.committedOnly,record.recordedAt]),[name],v))return;
  const reach=findingsReach(name,open,v);
  if(reach)throw stop('ASC_CHAIN_UNREADABLE',`A differently named local branch (${name}) has open findings and its mapping is unknown (${reach}); establish the Git branch mapping${prReadErrors.has(name)?` (its merged PRs could not be read: ${prReadErrors.get(name)})`:''}`);
 };
 const basis=new Map();
 // (CodeRabbit) An independent branch's records are not read. The records of another are read with captures of their own
 // (sharing the scan's alias read), so a boundary can tell from the files alone whether they changed.
 const evidenceOf=()=>{const evidence=new Map();if(!branchAliasReads.has(scan))branchAliasReads.set(scan,new Map());branchAliasReads.set(evidence,branchAliasReads.get(scan));return evidence;};
 // #2831: the records are read first and judged afterwards in the same order, so the index is read for all of them at
 // once. A read that stops is raised after the branches read before it are judged, as when each was judged in turn.
 const scanned=[];let scanStop=null;
 try{
  for(const [key,name] of others(view,selected,scan)){
   const owner=ownerBasisOf(name,view);
   if(independentBranch(name,view)){basis.set(key,{owner,independent:true});continue;}
   const evidence=evidenceOf(),open=readLedger(worktree,[name],{snapshots:evidence});
   basis.set(key,{owner,open:openIdentity(open),evidence});
   scanned.push([name,open]);
  }
 }catch(error){scanStop=error;}
 if(lookup&&scanned.length&&!view.shallow())lookup.prefetch(scanned.flatMap(([,open])=>indexPoints(open)));
 for(const [name,open] of scanned)judgeOther(name,open,view);
 if(scanStop)throw scanStop;
 // The captures of a branch's records as the scan read them: files (records, resolution evidence, split plans and indexes,
 // ledger inventories) and what their resolutions depend on in Git (aliases, a receipt's PR branch mapping), compared
 // through the boundary's pass, so the reads it shares are not made again (CodeRabbit).
 // The owner's own aliases (a resolution's `review aliases` key of the owner) are its basis already, and are not read again.
 // The facts the boundary's reads cannot answer (the branch checked out in a review's worktree, a suffix review worktree's
 // HEAD, the detached branches at a HEAD: one Git read each) are not read again for an unchanged branch (#2475 仮置き); any
 // other key, a future one included, is compared.
 const UNSHARED=['checkout branch:','suffix review worktree HEAD:','detached branches:'];
 const evidenceUnchanged=(evidence,pass,name)=>{
  const own=`:${JSON.stringify([name])}`,compared=new Map([...evidence].filter(([key])=>!(key.startsWith('review aliases:')&&key.endsWith(own))&&!UNSHARED.some(prefix=>key.startsWith(prefix))));
  try{verifyRetainedSplitSnapshots(compared,{pass});return true;}catch{return false;}
 };
 // A question-only review may leave no High/Medium ledger entry. Apply the same remote branch mapping to its
 // owner, and retain ambiguous questions on this PR's commits or its current local branch after a rewrite.
 const questions=questionLedger(common,null,snapshots);
 // A merge target tip Git does not have is left out (the question is compared with more commits, never fewer).
 const questionTargets=[base,baseTip].filter(sha=>validHead(sha)&&contains(sha,sha)===true);
 // Throws when the question of these owners (none of them this PR's) reaches this PR.
 const judgeQuestion=(record,owners,v)=>{
  const unknown=owners.filter(name=>!independentBranch(name,v));
  if(!unknown.length)return;
  if(head&&record.committedOnly===true&&indexClears(unknown,[record.head],v))return;
  if(head&&questionInBase(worktree,record.head,head,base,record.committedOnly!==false))return;
  // Only a record that states its committed scope, or that belongs to a merged PR of its branch (#2419), can be shown to be
  // merged; an older record without either keeps stopping.
  if(mergedIntoTarget([[record.head,record.committedOnly===true,record.raisedAt]],unknown,v))return;
  const relevant=!head||questionAncestor(worktree,record.head,head)||equivalentIn(record.head,head,questionTargets)!==false||unknown.some(name=>v.aliasesOf(name).filter(alias=>v.localBranches.includes(alias)).some(alias=>{
   const tip=v.branchTip(alias);
   return questionAncestor(worktree,tip,head)&&!questionInBase(worktree,tip,head,base);
  }))||v.shallow();
  if(relevant)throw stop('ASC_CHAIN_UNREADABLE',`A differently named local branch (${unknown.join(', ')}) has review questions and its mapping is unknown${head&&v.shallow()?` (${SHALLOW})`:''}; establish the Git branch mapping${unknown.filter(name=>prReadErrors.has(name)).map(name=>` (merged PRs of ${name} could not be read: ${prReadErrors.get(name)})`).join('')}`);
 };
 // The question records themselves are retained (their inventory, repository-wide); what excluded their owners is not.
 const questionOwners=record=>emptyQuestionRecord(record)?null:record.claimedBranch?[record.claimedBranch]:record.branch===null?record.detachedBranches??[]:[record.branch];
 const ownerBasis=new Map();
 if(lookup&&head&&questions.records.length&&!view.shallow())lookup.prefetch(indexPoints(questions.records));
 for(const record of questions.records){
  // (CodeRabbit) A record with no question under the current rule is no question debt (#2378), as questionRecordsInRange skips it.
  const owners=questionOwners(record);
  if(!owners||owners.some(name=>selected.includes(name)))continue;
  for(const name of owners)ownerBasis.set(name,ownerBasisOf(name,view));
  judgeQuestion(record,owners,view);
 }
 // #2475: the final boundary asks again, from its own read of the branches (the same Git reads as the mapping's and the
 // aliases' keys, shared through its pass), whether another branch now reaches this PR, by its findings or its questions.
 // A branch whose basis is as the scan read it is still excluded, at no Git read; only one whose records, aliases or rows
 // (upstream, push destination, tip) changed is judged again, as the scan judges it. A change that does not make it reach
 // this PR (another session's work) passes.
 const REACHING=`other branches reaching this PR:${worktree}:${repo}:${prBranch}`;
 retainReviewInventory(snapshots,REACHING,pass=>{
  const fresh=prReviewBranchMapping(worktree,repo,prBranch,undefined,pass),known=new Map();
  const aliasesNow=name=>{if(!known.has(name))known.set(name,relatedReviewBranches(worktree,[name],undefined,pass,{reuse:'include'}));return known.get(name);};
  // (CodeRabbit) The history may have become shallow or grafted meanwhile: a judgement here reads it again, once.
  let partialNow;
  const now={branches:fresh.branches,localBranches:fresh.localBranches,aliasesOf:aliasesNow,branchTip:tipOf(fresh.branches),shallow:()=>partialNow??=partialHistory(worktree,common)},reaching=[];
  const judged=(name,judge)=>{try{judge();}catch(error){if(error?.code!=='ASC_CHAIN_UNREADABLE'&&error?.code!=='ASC_CHAIN_BROKEN')throw error;reaching.push([name,error.message]);}};
  for(const [key,name] of others(now,fresh.selected,undefined)){
   const stored=basis.get(key),owner=ownerBasisOf(name,now),same=stored?.owner===owner;
   if(same&&(stored.independent||evidenceUnchanged(stored.evidence,pass,name)))continue;
   judged(name,()=>{
    if(independentBranch(name,now))return;
    const open=readLedger(worktree,[name]);
    if(same&&openIdentity(open)===stored.open)return;
    judgeOther(name,open,now);
   });
  }
  for(const record of questions.records){
   const owners=questionOwners(record);
   if(owners&&!owners.some(name=>fresh.selected.includes(name))&&owners.some(name=>ownerBasis.get(name)!==ownerBasisOf(name,now)))judged(owners.join(', '),()=>judgeQuestion(record,owners,now));
  }
  return JSON.stringify(reaching);
 },'[]',{deferred:true});
 if(ledgerInventory(common,own)!==before||questionInventory(common).identity!==questions.identity)throw changedStop('The review ledger changed while branch ownership was being checked. Run the same command again');
 // A caller that compares the retained inventories at its own final boundary (deferBoundary: merge-check) reads the
 // deferred Git inventories once there, later than every read of this judgement; the files are compared here as before.
 try{verifyRetainedSplitSnapshots(snapshots,{includeDeferred:!deferBoundary});}catch(error){throw stop('ASC_CHAIN_UNREADABLE',error.message);}
 return {branches:selected,localBranches,explicit:explicit.length>0,questionInventory:questions.identity};
}

/**
 * The reviews of these branches that left High or Medium open, each {dir, files, statusSha256, high, medium, results,
 * branch, ledgerFile}, in the order of their files. A directory or file that cannot be read, or a file that is not a
 * record, throws (fail closed); a branch with no directory has none.
 */
export function readLedger(worktree,branches,{commonDir,snapshots}={}){
 const wanted=[...new Set(branches.filter(b=>typeof b==='string'&&b))];
 if(!wanted.length)return [];
 if(wanted.some(branch=>branch!==DETACHED_LEDGER&&!validBranchName(branch)))throw stop('ASC_CHAIN_UNREADABLE','an invalid branch name cannot identify an open review record');
 const common=commonDir??commonDirOf(worktree),out=[],observed=new Map(snapshots??[]);
 const before=ledgerInventory(common,wanted);
 retainReviewInventory(observed,`ledger records:${common}:${JSON.stringify([...wanted].sort())}`,()=>ledgerInventory(common,wanted),before);
 for(const branch of wanted){
  const dir=ledgerBranchDir(common,branch);let names,allNames,expected=[];
  try{expected=fs.readdirSync(expectedDir(common,branch)).filter(name=>ENTRY_NAME.test(name));}
  catch(error){if(error.code!=='ENOENT')throw stop('ASC_CHAIN_UNREADABLE',`The expected review records of ${branch} cannot be read`);}
  try{allNames=fs.readdirSync(dir);names=allNames.filter(n=>ENTRY_NAME.test(n)).sort();}
  catch(error){if(error.code==='ENOENT'&&!expected.length)continue;throw stop('ASC_CHAIN_UNREADABLE',`the record of open review findings of the branch ${branch} (${dir}) cannot be read (${error.code??error.message}), so whether an earlier review left High or Medium open is unknown. Make it readable, then run the same command again`);}
  for(const name of expected.filter(name=>!names.includes(name))){
   if(allNames.some(pending=>pending.startsWith(`.${name}.`)&&pending.endsWith('.tmp')))throw changedStop(`A review record of ${branch} is being published or was interrupted. Run the same command again`);
   throw stop('ASC_CHAIN_BROKEN',`An expected review record of ${branch} is missing; restore it before relying on review evidence`);
  }
  for(const name of names){
   const file=path.join(dir,name);let entry;
   try{entry=JSON.parse(readReviewEvidenceFile(file,observed).toString('utf8'));}
   catch(error){
    // (CodeRabbit on #2409) Listed above and gone now, whichever reader saw it go (lstat or read): a change, read again.
    if(error.code==='ENOENT'||!fs.existsSync(file))throw changedStop(`the record ${file} changed while the open findings were being checked. Run the same command again; if it fails again, report it to the decision maker`);
    throw stop('ASC_CHAIN_BROKEN',`${file}, a record of open findings of the branch ${branch}, cannot be read (${error.code??error.message}), so what it left open is not known. Restore it, or remove it after checking that its review left no High or Medium open (report to the decision maker if you cannot tell), then run the same command again`);
   }
   const problem=entryProblem(entry,branch,name);
   if(problem)throw stop('ASC_CHAIN_BROKEN',`${file}, a record of open findings of the branch ${branch}, cannot be trusted (${problem}), so what it left open is not known. Restore it, or remove it after checking that its review left no High or Medium open (report to the decision maker if you cannot tell), then run the same command again`);
   out.push({entry,record:{dir:entry.dir,files:entry.files,statusSha256:entry.statusSha256,high:entry.high,medium:entry.medium,results:entry.results,branch,ledgerFile:file,previous:entry.previous,targetHead:entry.targetHead,scopeBase:entry.scopeBase,committedOnly:entry.committedOnly===true,detachedBranches:entry.detachedBranches,splitPart:entry.splitPart,recordedAt:entry.recordedAt}});
  }
 }
 const accepted=new Map(observed);
 for(const item of out)item.resolved=resolvedMarker(settlement(common,item.entry.statusSha256,'resolved'),keyOf(item.entry.statusSha256),item.entry,worktree,common,accepted);
 if(ledgerInventory(common,wanted)!==before)throw changedStop('The review ledger changed while open findings were being checked. Run the same command again');
 try{verifyRetainedSplitSnapshots(observed,{includeDeferred:false});}catch(error){throw stop('ASC_CHAIN_UNREADABLE',error.message);}
 if(snapshots)for(const [key,snapshot] of observed)snapshots.set(key,snapshot);
 // All accepted resolutions share their captures. The final evidence comparison follows the last inventory read;
 // an observed change invalidates the exclusions for this read, and an outer judgement can keep checking the captures.
 try{verifyRetainedSplitSnapshots(accepted,{includeDeferred:!snapshots});}catch{return out.map(({record})=>record);}
 if(snapshots)for(const [root,snapshot] of accepted)snapshots.set(root,snapshot);
 return out.filter(({resolved})=>!resolved).map(({record})=>record);
}

export function detachedBranchesAt(worktree,target){
 const refs=gitRun(worktree,['for-each-ref','--format=%(refname:strip=2)','--points-at',target,'refs/heads']);
 if(refs.status!==0)throw stop('ASC_CHAIN_UNREADABLE','The branches of a detached review cannot be identified');
 return refs.stdout.split('\n').filter(validBranchName);
}

export function detachedInBranchHistory(worktree,target,branches){
 for(const branch of branches.filter(validBranchName)){
  const history=gitRun(worktree,['reflog','show','--format=%H',`refs/heads/${branch}`]);
  if(history.status===0&&history.stdout.split('\n').includes(target))return true;
 }
 return false;
}

/** An old record cannot acquire an owner from a branch created or moved after the review. */
function recordedDetachedBranches(entry){
 if(!validDetachedBranches(entry.detachedBranches))throw stop('ASC_CHAIN_BROKEN','A detached review has malformed branch associations');
 return entry.detachedBranches??[];
}
export function recordedReviewBranch(status,branches){
 if(validBranchName(status?.branch))return branches.includes(status.branch);
 return status?.branch===null&&recordedDetachedBranches(status).some(branch=>branches.includes(branch));
}
/** A review with explicit ownership must map to the PR; legacy records without it are checked by openChain. */
export function matchesPrReviewBranch(status,branches){
 if(validBranchName(status?.branch))return branches.includes(status.branch);
 if(status?.branch===null&&Array.isArray(status.detachedBranches))return status.detachedBranches.some(branch=>branches.includes(branch));
 return true;
}

const claimFile=(common,hash)=>path.join(common,LEDGER_DIR,'legacy-claims',`${hash}.json`);
/** #2410: a claim that is not JSON may be one an older ASC is writing in place (flag 'wx' on the final path): it counts as
 * a change (as unparsedRecord in review-evidence), so the whole judgement is read again within the bound; a claim that
 * stays unreadable still fails (the caller's null or false) past it. A missing claim is no change. */
function readLegacyClaim(common,hash,snapshots){
 const bytes=readReviewEvidenceFile(claimFile(common,hash),snapshots);
 try{return JSON.parse(bytes.toString('utf8'));}catch(error){noteConcurrentChange();throw error;}
}
const sameHashSet=(left,right)=>left.length===right.length&&new Set(left).size===left.length&&new Set(right).size===right.length&&left.every(hash=>right.includes(hash));
/** Every older link must be a complete, authentic review group in the same physical repository/worktree. A
 * partially completed terminal split cannot be evidence for a completed review, but its valid parts owe findings. */
function claimEvidence(common,record,snapshots=new Map()){
 if(!record||!validBranchName(record.branch)||!validHead(record.targetHead)||!Array.isArray(record.statusSha256)||!record.statusSha256.length||!record.statusSha256.every(hash=>typeof hash==='string'&&HEX.test(hash))||new Set(record.statusSha256).size!==record.statusSha256.length||!Array.isArray(record.files)||record.files.length!==record.statusSha256.length)return null;
 const terminal=loadReviewStatus(record.files,{allowIncompleteSplit:true,snapshots});
 if(terminal.length!==record.files.length||terminal.some((entry,index)=>entry.statusSha256!==record.statusSha256[index]||reviewEntryProblem(entry)||entry.status.targetHead!==record.targetHead)||reviewGroupIdentityProblem(terminal))return null;
 const gitDir=resolveReviewLocation(gitPathOutput(gitRun(record.targetDirectory,['rev-parse','--absolute-git-dir']).stdout));
 const own=({status})=>status.branch===undefined&&typeof status.targetDirectory==='string'&&resolveReviewLocation(status.targetDirectory)===record.targetDirectory&&(status.gitDir===undefined||resolveReviewLocation(status.gitDir)===gitDir);
 if(gitDir!==record.gitDir||terminal.some(entry=>{
  const relative=path.relative(path.join(gitDir,STATE_DIR),resolveReviewLocation(entry.file));
  const [run,review,...rest]=relative.split(path.sep);
  return !(REVIEW_RUN_NAME.test(run??'')&&review==='review'&&(rest.length===1||rest.length===2&&/^part-\d{2,3}$/.test(rest[0]))&&rest.at(-1)==='status.json')||!own(entry);
 }))return null;
 const split=terminal[0].status.diff?.split;
 if(split){
  if(typeof split.id!=='string'||!HEX.test(split.id)||!Number.isSafeInteger(split.count)||split.count<2||!Number.isSafeInteger(split.scopePaths)||split.scopePaths<1||typeof split.scopeSha256!=='string'||!HEX.test(split.scopeSha256)||!Number.isSafeInteger(split.maxBytes)||split.maxBytes<1)return null;
  const root=path.dirname(path.dirname(terminal[0].file));
  readSplitPlan(root,terminal,{snapshots});
  const partNames=fs.readdirSync(root).filter(name=>/^part-\d{2,3}$/.test(name));
  const files=partNames.map(name=>path.join(root,name,'status.json')).filter(file=>fs.existsSync(file));
  for(const name of partNames){
   const dir=path.join(root,name),result=fs.lstatSync(path.join(dir,'result.txt'),{throwIfNoEntry:false});
   if(!fs.existsSync(path.join(dir,'status.json'))&&result&&(!result.isFile()||result.size!==0))return null;
  }
  const present=loadReviewStatus(files,{allowIncompleteSplit:true,snapshots}),completed=present.filter(entry=>entry.status?.status==='completed');
  if(completed.some(reviewEntryProblem)||!sameHashSet(completed.map(entry=>entry.statusSha256),record.statusSha256)||terminal.some(({file,status})=>{
   const part=status.diff?.split;return path.dirname(path.dirname(file))!==root||!part||part.id!==split.id||part.count!==split.count||part.scopePaths!==split.scopePaths||part.scopeSha256!==split.scopeSha256||part.maxBytes!==split.maxBytes||!Number.isSafeInteger(part.index)||part.index<1||part.index>split.count||path.basename(path.dirname(file))!==`part-${String(part.index).padStart(2,'0')}`;
  }))return null;
 }

 let prefix=[],prefixChain=null;
 if(terminal[0].status.review.kind!=='initial'){
  const prior=linkedReviewGroup(terminal[0].status.review.previous,{snapshots}),previousHead=prior[0].status.targetHead;
  const identity=entries=>entries.map(entry=>JSON.stringify([entry.statusSha256,resolveReviewLocation(entry.file)])).sort().join('\n');
  if(terminal.some(({status})=>status.diff?.mergeBase!==previousHead||identity(linkedReviewGroup(status.review.previous,{snapshots}))!==identity(prior)))return null;
  prefix=loadReviewStatus(previousReviewChainFiles(prior.map(entry=>entry.file),{snapshots}),{snapshots});
  prefixChain=verifyEvidenceChain(prefix,{allowOpenLast:true,snapshots});
  if(!prefixChain.ok||identity(prefixChain.last.items)!==identity(prior)||prefixChain.groups.some((group,index)=>index>0&&!reviewAncestor(common,prefixChain.groups[index-1].targetHead,group.targetHead))||!reviewAncestor(common,previousHead,terminal[0].status.targetHead))return null;
 }
 const all=[...prefix,...terminal],initial=all[0].status;
 if(all.some(entry=>!own(entry))||!sameReviewRepository(common,all)||initial.diff?.mergeBase!==record.scopeBase||!reviewAncestor(common,initial.targetHead,initial.targetHead)||record.scopeBase!=null&&!reviewAncestor(common,record.scopeBase,initial.targetHead))return null;
 // A complete chain is checked normally. An incomplete terminal group has no full split coverage, so check the
 // complete prefix independently and require every retained terminal part to be a permitted linked successor.
 const incomplete=Boolean(split&&terminal.length<split.count);
 if(!incomplete){if(!verifyEvidenceChain(all,{allowOpenLast:true,snapshots}).ok)return null;}
 else if(prefixChain){
  const next=reviewTransitions({kind:prefixChain.last.kind,round:prefixChain.last.round,open:prefixChain.counts.high+prefixChain.counts.medium}),review=terminal[0].status.review;
  const transition=transitionOf(next,review.kind);
  if(transition.refused||transition.kind!==review.kind||transition.round!==review.round)return null;
 }
 verifyRetainedSplitSnapshots(snapshots);return terminal;
}
/** A branchless local review acquires an owner only after an explicitly requested, exact evidence claim. */
export function prepareLegacyReviewClaim(worktree,{branch,files,statusSha256,targetHead,scopeBase}){
 const common=commonDirOf(worktree),targetDirectory=resolveReviewLocation(worktree),gitDir=resolveReviewLocation(gitPathOutput(gitRun(worktree,['rev-parse','--absolute-git-dir']).stdout));
 const record={branch,files,statusSha256,targetHead,scopeBase,targetDirectory,gitDir};
 let entries;try{entries=claimEvidence(common,record);}catch{entries=null;}
 if(!entries||currentBranch(worktree)!==branch||!reviewAncestor(common,targetHead,gitPathOutput(gitRun(worktree,['rev-parse','--verify','HEAD']).stdout)))throw stop('ASC_CHAIN_UNREADABLE','The branchless review cannot be claimed with this exact evidence and worktree identity');
 for(const hash of statusSha256){
  const file=claimFile(common,hash);if(fs.existsSync(file)&&legacyReviewClaim(worktree,hash)!==branch)throw stop('ASC_CHAIN_UNREADABLE',`This legacy review already has another or unreadable branch claim (${file}). A claim a writer that stopped left cut off is not JSON: make sure no ASC command of this repository is running, remove it, and run the command again`);
 }
 const high=entries.reduce((sum,entry)=>sum+entry.status.review.verdict.high,0),medium=entries.reduce((sum,entry)=>sum+entry.status.review.verdict.medium,0);
 if(!high&&!medium)throw stop('ASC_CHAIN_UNREADABLE','The legacy review has no open findings to claim');
 const review={dir:path.dirname(files[0]),targetHead,scopeBase,files,statusSha256,high,medium,results:entries.map(entry=>entry.result),committedOnly:entries.every(({status})=>status.review.worktree?.tracked===0&&status.review.worktree?.untracked===0),splitPart:entries.length>1||Boolean(entries[0].status.diff?.split),previous:(entries[0].status.review.previous??[]).map(link=>link.statusSha256)};
 return {common,worktree,record,review};
}
export function publishLegacyReviewClaim({common,worktree,record,review}){
 const {branch,statusSha256}=record;
 recordReview({commonDir:common,branch,review});
 for(const hash of statusSha256){
  const file=claimFile(common,hash);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  // #2410: never put over an existing claim (publishRecord); seen empty or whole, never cut off.
  try{publishRecord(file,JSON.stringify(record)+'\n',{exclusive:true});}
  catch(error){if(error.code!=='EEXIST'||legacyReviewClaim(worktree,hash)!==branch)throw error;}
 }
 return branch;
}
export function legacyReviewClaim(worktree,hashes,snapshots){
 try{
  const wanted=Array.isArray(hashes)?hashes:[hashes],common=commonDirOf(worktree),accepted=new Map(snapshots??[]);let owner=null;
  if(!wanted.length)return null;
  for(const hash of wanted){
   if(typeof hash!=='string'||!HEX.test(hash))return null;
   const record=readLegacyClaim(common,hash,accepted);
   if(!record.statusSha256.includes(hash)||!claimEvidence(common,record,accepted)||owner!==null&&record.branch!==owner)return null;
   owner=record.branch;
  }
  verifyRetainedSplitSnapshots(accepted,{includeDeferred:!snapshots});
  if(snapshots)for(const [key,value] of accepted)snapshots.set(key,value);
  return owner;
 }catch{return null;}
}

export function readDetachedLedger(worktree,head=null,base=null,branches=[currentBranch(worktree)],snapshots){
 const standalone=!snapshots;snapshots??=new Map();
 const entries=readLedger(worktree,[DETACHED_LEDGER],{snapshots});
 if(!entries.length){verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});return [];}
 if(head===null){
  const current=gitRun(worktree,['rev-parse','--verify','HEAD']);
  if(current.status!==0)throw stop('ASC_CHAIN_UNREADABLE',`the HEAD of ${worktree} cannot be checked for detached review findings`);
  head=gitPathOutput(current.stdout);
 }
 const relevant=entries.filter(entry=>detachedReviewRelevant(worktree,entry,head,base,branches,snapshots));
 verifyRetainedSplitSnapshots(snapshots,{includeDeferred:standalone});return relevant;
}

/** Evaluate detached evidence from the recorded HEAD and launch-time associations only. */
export function detachedReviewRelevant(worktree,entry,head,base,branches,snapshots){
 const associations=recordedDetachedBranches(entry);
 if(!validHead(entry.targetHead))throw stop('ASC_CHAIN_BROKEN','A detached review record has no valid target HEAD');
 const missingTarget=()=>{if(!associations.length)return false;const object=gitRun(worktree,['--no-replace-objects','cat-file','--batch-check'],{input:entry.targetHead+'\n'});return object.status===0&&object.stdout.trim()===`${entry.targetHead} missing`;};
 const knownCommit=sha=>{const object=gitRun(worktree,['--no-replace-objects','cat-file','-t',sha]);return object.status===0&&object.stdout.trim()==='commit';};
 // A committed review entirely in the base is no longer an obligation of this change. Establish that before
 // evaluating launch-time branch relationships (older records may have no associations).
 if(base&&entry.committedOnly){
  const before=gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',entry.targetHead,base]);
  if(before.status!==0&&before.status!==1&&!(missingTarget()&&knownCommit(base)))throw stop('ASC_CHAIN_UNREADABLE','The detached review target cannot be compared with the base');
  if(before.status===0)return false;
 }
 const r=gitRun(worktree,['--no-replace-objects','merge-base','--is-ancestor',entry.targetHead,head]);
 if(r.status!==0&&r.status!==1&&!(missingTarget()&&knownCommit(head)))throw stop('ASC_CHAIN_UNREADABLE','The detached review target cannot be compared with HEAD');
 // The exact same detached HEAD has its own review obligation. For a different detached HEAD, use the
 // branches pointing at it; ancestry alone cannot establish ownership of another review.
 if(branches.includes(null)&&entry.targetHead===head)return true;
 let selected=branches;
 if(branches.includes(null)){
  const candidates=detachedBranchesAt(worktree,head),identity=names=>JSON.stringify([...names].sort());
  if(snapshots)retainReviewInventory(snapshots,`detached branches:${worktree}:${head}`,()=>identity(detachedBranchesAt(worktree,head)),identity(candidates),{deferred:true});
  selected=relatedReviewBranches(worktree,candidates,snapshots);
 }
 // #2499: the associated branches' chain is taken whole even when a name of it was made again. The judged branches
 // (selected) are a closed chain that stops on its own reuse, so a chain that meets them is theirs and has stopped
 // already; one that does not meet them stays apart however its reuse is resolved. Taking it whole gives that answer.
 const associated=relatedReviewBranches(worktree,associations,snapshots,undefined,{reuse:'include'});
 if(!associated.length||!selected.length)throw stop('ASC_CHAIN_UNREADABLE','A detached review has open findings and its branch relationship cannot be established');
 return associated.some(branch=>selected.includes(branch));
}

/**
 * Add the durable record of a review that left High or Medium open, before publishing any resolution markers.
 */
export function recordReview({commonDir,branch,review}){
 if(!commonDir||!branch)return null;
 if(!validHead(review.targetHead))throw stop('ASC_CHAIN_BROKEN','A review record has no valid target HEAD');
 if(review.scopeBase!=null&&!validHead(review.scopeBase))throw stop('ASC_CHAIN_BROKEN','A review record has no valid scope base');
 if(!validDetachedBranches(review.detachedBranches))throw stop('ASC_CHAIN_BROKEN','A detached review has malformed branch associations');
 if(branch!==DETACHED_LEDGER&&!validBranchName(branch))throw stop('ASC_CHAIN_UNREADABLE','an invalid branch name cannot identify an open review record');
 const dir=ledgerBranchDir(commonDir,branch),key=keyOf(review.statusSha256),own=`${key}.json`;
 let file=null;
 if(review.high+review.medium>0){
  const references=ledgerReferenceProblem(review);if(references)throw stop('ASC_CHAIN_BROKEN',`A review record cannot be published: ${references}`);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  file=path.join(dir,own);
  const entry={schema:LEDGER_SCHEMA,branch,targetHead:review.targetHead,dir:review.dir,files:review.files,statusSha256:review.statusSha256,high:review.high,medium:review.medium,
   ...(review.splitPart!==undefined?{splitPart:review.splitPart}:{}),...(review.detachedBranches?{detachedBranches:review.detachedBranches}:{}),...(review.scopeBase?{scopeBase:review.scopeBase}:{}),...(review.committedOnly===true?{committedOnly:true}:{}),
   results:review.results,resultSha256:review.results.map(sha256),recordedAt:new Date().toISOString(),previous:review.previous??[]};
  const tmp=path.join(dir,`.${own}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp,JSON.stringify(entry,null,2)+'\n',{flag:'wx',mode:0o600});
  const expected=expectedDir(commonDir,branch);fs.mkdirSync(expected,{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(expected,own),'',{flag:'a',mode:0o600});
  fs.renameSync(tmp,file);
  // #2831: the commit index of the reviewed commit, for merge-check to look it up without comparing its history again.
  if(review.committedOnly===true)indexReviewedCommit(commonDir,review.targetHead,review.scopeBase);
 }
 return file;
}
/** The status hashes of each record of `branch` that holds any of `hashes` (#2510: a record holding a hash kept open is
 * kept open whole, since a record is resolved only with all its hashes). A record that cannot be read is left out:
 * removeSuperseded does not resolve it either. */
export function ledgerRecordsHolding(commonDir,branch,hashes){
 if(!commonDir||!branch||!hashes?.size)return [];
 const dir=ledgerBranchDir(commonDir,branch);let names;
 try{names=fs.readdirSync(dir).filter(n=>ENTRY_NAME.test(n));}catch(error){if(error.code==='ENOENT')return [];throw error;}
 const out=[];
 for(const name of names){
  let entry;try{entry=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));}catch{continue;}
  if(!entryProblem(entry,branch,name)&&entry.statusSha256.some(h=>hashes.has(h)))out.push([...entry.statusSha256]);
 }
 return out;
}
/** Record the successor evidence for each fully covered earlier review. Original findings remain durable. */
export function removeSuperseded({commonDir,branch,supersedes=[],canRemove=()=>true,proof,verifiedReceipt=null,requireVerifiedResolution=false,completed=null}){
 const covered=new Set(supersedes.filter(h=>HEX.test(String(h))));
 if(!commonDir||!branch||!covered.size||!proof?.length)return;
 const dir=ledgerBranchDir(commonDir,branch);let names;
 try{names=fs.readdirSync(dir).filter(n=>ENTRY_NAME.test(n));}catch(error){if(error.code==='ENOENT')return;throw error;}
 for(const name of names){
  let entry;try{entry=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));}catch(error){if(!requireVerifiedResolution&&error instanceof SyntaxError)continue;throw error;}
  if(entryProblem(entry,branch,name)){if(requireVerifiedResolution)throw stop('ASC_CHAIN_BROKEN','The old review record cannot be verified before retirement');continue;}
  if(entry.statusSha256.every(h=>covered.has(h))){
   const source={branch:entry.branch,targetHead:entry.targetHead,scopeBase:entry.scopeBase,detachedBranches:entry.detachedBranches,committedOnly:entry.committedOnly,files:entry.files,statusSha256:entry.statusSha256,results:entry.results,verifiedReceipt:verifiedReceipt??null};
   if(completeReviewResolution({gitDir:commonDir,source,proof,kind:'resolved',canRemove,requireVerifiedResolution})&&completed)for(const hash of entry.statusSha256)completed.add(hash);
  }
 }
}
/** The status hashes a review continued or carried (review.previous and review.carried of its record). */
export const supersededBy=review=>[...(review?.previous??[]).map(link=>link?.statusSha256),...(review?.carried?.statusSha256??[])].filter(Boolean);
