/** #2314: the evidence that `merge-check` (before a merge) passed, and its check at the moment of `gh pr merge`.
 * - The CLI's merge-check first removes the evidence of the PRs and HEADs named in its arguments (also when they do not
 *   parse: an argument error, exit 1), then writes one only when the check passed (exit 0). A failure (exit 2) or an
 *   error leaves none, and a failure record that stops the passes of other checks that read the PR before it, or read
 *   the same content (#2437, revokeFailed below).
 * - The evidence lives in the Git directory the worktrees share (git-common-dir: asc-merge-check/), so a check run in a
 *   linked worktree covers a merge run from the main checkout. It binds the repository, the PR, the HEAD, the base name and
 *   SHA, an expiry (EVIDENCE_TTL_MS), and what the check read of the PR and when (#2437).
 * - The PreToolUse hook (mergeEvidenceDecision, after mergeDecision in src/edit-context.mjs DECISIONS) refuses a
 *   `gh pr merge` whose --match-head-commit has no evidence: missing, expired, another HEAD, or another repository or PR
 *   where the command names them (-R/--repo, a PR URL or number), no binding of what was read, or a later failure record
 *   that stops it. A HEAD written as a full SHA is compared; a value the shell fills (#2826) needs a usable pass of
 *   the PR and repository it names; one that names no PR is refused, and so is one after a possible directory move
 *   (evidencePlace). The shell's value is not compared: a push after the pass, merged within the TTL through a value
 *   read again from GitHub, is the accepted consequence.
 *   #2536: so is an enqueuePullRequest through `gh api graphql` (src/merge-guard.mjs queueCalls): its expectedHeadOid
 *   must be the HEAD of a usable pass whose read content names the same PR node id (prNodeId, src/merge-check.mjs); a
 *   pass without it (an older merge-check) is not used for it. Other commands are not checked (#2186);
 *   ASC_MERGE_GUARD=0 turns it off with the rest of the merge guard. ASC_MERGE_EVIDENCE=0 turns off this check alone: the
 *   binding to a full --match-head-commit and the refusals of src/merge-guard.mjs stay. It is
 *   the person's way past a merge-check that misjudges or cannot determine a PR; no word of anyone makes merge-check pass.
 * - A failure record names what failed and how (outcome: the failing items by kind, unmet or undetermined, and the command
 *   that runs the same check again), and a refusal of a HEAD that such a record names says it, so no refusal leaves the
 *   session without a command to go on with.
 * - Limits: an Agent with the same rights can write the file itself. This stops a mistaken merge or a rule not read, not a
 *   forgery: that needs a check the server requires. A Host without the hook keeps only the written rule (merge-grant.md).
 *   The hook reads files only (no process, no network), so a base that moved within the expiry is not seen, nor a change
 *   on GitHub that merge-check read: a revoked merge grant, a question decision (asc-question-decision) changed, or a
 *   finding's binding to it (asc-question-finding, #2510) or a decision on a finding (asc-finding-decision) removed, with
 *   the HEAD unchanged. A run of merge-check after
 *   the change removes the pass (it fails); the expiry bounds the rest. A hook
 *   before #2437 does not read the failure records: it refuses the passes this writes (OLD_HOOK_EXPIRY below). */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {lex} from './bash-writes.mjs';
import {commands,commandReadings,launchReadings} from './external-change-guard.mjs';
import {commandEnds} from './literal-vars.mjs';
import {leadingCd,mergeCalls,queueCalls,VALUE_OPTION} from './merge-guard.mjs';
import {validBranchName,gitPathFile} from './source-limits.mjs';
import {readReviewEvidenceFile} from './review-evidence.mjs';
import {guided,howOf,REVIEW_ITEMS,REVIEW_EXIT} from './write-guidance.mjs';
import {shellArg} from './guidance-section.mjs';

export const EVIDENCE_SCHEMA='asc-merge-evidence/v1';
/* #2437: a pass bound to its read has `format: FORMAT` and its expiry in `validUntil`. Its `expiresAt` is not a time, so a
 * hook before #2437, which takes `expiresAt` as the expiry and does not read the failure records, never uses it: a
 * failure may stop it while it is in place (#2441 CodeRabbit). The schema stays v1, so a merge-check before #2437 still
 * finds it by PR and HEAD and removes it when it runs or fails (#2441 review M1). A record without the format (written
 * before #2437) binds no read and is not used. */
const FORMAT=2;
const OLD_HOOK_EXPIRY='see validUntil: a merge hook before ASC #2437 does not read the failure records and does not use this pass';
const expiryOf=e=>e.format===FORMAT?e.validUntil:e.expiresAt;
export const EVIDENCE_DIR='asc-merge-check';
// Long enough to run the merge right after the check; short, since the base and the checks may change after it.
export const EVIDENCE_TTL_MS=15*60*1000;
const FILE_LIMIT=64*1024;
const SHA=/^[0-9a-f]{40}$/i;
const OFF=/^(?:0|off|false|no)$/i;

function readSmall(file){
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.size>FILE_LIMIT)throw Error(`not a small regular file: ${file}`);
 return fs.readFileSync(file,'utf8');
}
/** The Git directory shared by the worktrees of the checkout holding dir, found by reading files only (as
 * `git rev-parse --git-common-dir`: a .git directory, or a .git file naming a worktree's directory and its commondir), or
 * null outside a checkout. */
export function commonGitDir(dir,{rootOnly=false}={}){
 let at=path.resolve(dir);
 for(;;){
  const dot=path.join(at,'.git');
  let st=null;try{st=fs.statSync(dot);}catch{/* not here: go up */}
  if(st?.isDirectory())return fs.realpathSync(dot);
  if(st?.isFile()){
   const reference=gitPathFile(readSmall(dot));
   if(!reference.startsWith('gitdir: ')||reference.length===8)return null;
   const gitDir=path.resolve(at,reference.slice(8));
   let common=gitDir;
   try{common=path.resolve(gitDir,gitPathFile(readSmall(path.join(gitDir,'commondir'))));}catch(error){if(error.code!=='ENOENT')return null;}
   try{return fs.realpathSync(common);}catch{return null;}
  }
  if(rootOnly)return null;
  const up=path.dirname(at);
  if(up===at)return null;
  at=up;
 }
}
/* #2466: a pass's own file: the PR's name (as before #2437, whose merge-check wrote `<owner>__<repo>__<PR>.json`), the
 * start of its read, and a name no other check makes. */
const passFileOf=(dir,repo,pr,readStartedAt)=>path.join(dir,`${repo.toLowerCase().replace('/','__')}__${pr}__${Date.parse(readStartedAt)}-${process.pid}-${randomBytes(6).toString('hex')}.json`);
function entries(dir){
 let names;try{names=fs.readdirSync(dir);}catch{return [];}
 const out=[];
 for(const name of names){
  if(!name.endsWith('.json'))continue;
  const file=path.join(dir,name);
  try{const e=JSON.parse(readSmall(file));if(e?.schema===EVIDENCE_SCHEMA)out.push({file,e});}catch{/* unreadable or broken: no evidence */}
 }
 return out;
}
const dirOf=cwd=>{const c=commonGitDir(cwd);return c?path.join(c,EVIDENCE_DIR):null;};

const targetsOf=args=>({prs:[...new Set(args.filter(a=>/^\d+$/.test(a)).map(Number))],heads:[...new Set(args.filter(a=>SHA.test(a)).map(a=>a.toLowerCase()))]});
const names=(marker,e)=>marker.prs.includes(e.pr)||marker.heads.includes(String(e.head).toLowerCase());
/** Removes the evidence of every PR number and full SHA among the raw merge-check arguments (whatever their order or
 * validity), before the check runs. Returns the removed files. */
export function revokeEvidence(args,{cwd=process.cwd()}={}){
 const dir=dirOf(cwd);if(!dir)return [];
 const marker=targetsOf(args),removed=[];
 for(const {file,e} of entries(dir)){
  if(names(marker,e)){try{fs.rmSync(file,{force:true});removed.push(file);}catch{/* left: the hook still compares HEAD and expiry */}}
 }
 return removed;
}

/* #2437: a pass is bound to what its check read (src/merge-check.mjs readContent) and when: from before its first read
 * (readStartedAt) to its verdict (readFinishedAt). A failed check leaves a failure record (failures/) with the end of its
 * read and the digest of its content; an error, or a check that read nothing whole, leaves no digest and its end is the
 * moment it failed. A failure stops every pass of the PRs and HEADs among its arguments whose read began at or before the
 * failure's read ended (older or overlapping content: it may have read the PR before the failure did, #2410 review M1),
 * or by the time the failure was recorded with the same content; a pass whose read began after its read ended and read
 * other content stays, and so does one that began reading after it was recorded. The hook and the writer
 * judge by the failure records, so a pass written after the failure removed the files, or an old pass put back, is not
 * used either; the removal at the failure only tidies. A pass without the binding (an older ASC, a hand-written record)
 * or whose content does not give its digest is not used. Failure records that cannot be listed or read (other than a
 * directory not made yet, a record pruned meanwhile, or broken JSON) are not taken as none: the writer writes no pass,
 * the hook refuses the merge, and a failure whose record cannot be written or read back removes every pass it names, as
 * before #2437 (#2441 CodeRabbit).
 * Each pass has a file of its own (passFileOf), written once by a rename and never changed: two checks that passed keep
 * both passes, and the hook uses any that no failure stops. So a failure published after a check wrote stops only the
 * passes it stops, and no pass is left out for a later one that a failure may stop next (#2466). A failure removes only
 * the file it judged, which no other check writes, so no lock is needed between them. */
export const FAILURE_DIR='failures';
const FAILURE_SCHEMA='asc-merge-failure/v1';
const time=value=>typeof value==='string'?Date.parse(value):NaN;
const contentDigest=content=>digest(JSON.stringify(content));
// #2536: the content without prNodeId is what a merge-check before it read (readContent adds the field and keeps the
// order of the others), so a failure and a pass written by the two versions in one worktree still compare as the same
// content when they read the same PR. A version before this one compares only its own digest.
const withoutNodeId=content=>{if(!content||!Object.hasOwn(content,'prNodeId'))return content;const rest={...content};delete rest.prNodeId;return rest;};
const digestsOf=(sha,content)=>[sha,content&&typeof content==='object'?contentDigest(withoutNodeId(content)):null].filter(d=>typeof d==='string');
/** The binding of a merge-check result's read, or null when it has none whole. */
function bindingOf(read){
 const start=time(read?.startedAt),end=time(read?.finishedAt),content=read?.content;
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>end||!content||typeof content!=='object'||Array.isArray(content))return null;
 return {readStartedAt:read.startedAt,readFinishedAt:read.finishedAt,content,contentSha256:contentDigest(content),contentSha256WithoutNodeId:contentDigest(withoutNodeId(content))};
}
/** Why an evidence record's binding is unusable, or null: missing, not matching its own fields, or read too long before it passed. */
function bindingProblem(e){
 const start=time(e.readStartedAt),end=time(e.readFinishedAt),passed=time(e.passedAt),c=e.content;
 // Fail closed before comparing: a missing field on both sides (undefined===undefined) binds nothing.
 if(e.format!==FORMAT||!Number.isFinite(time(e.validUntil))||!validRepo(e.repo)||!Number.isSafeInteger(e.pr)||e.pr<1||!SHA.test(e.head??'')||!validBranchName(e.base)||!SHA.test(e.baseSha??''))return 'unbound';
 if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(passed)||start>end||end>passed||passed-start>EVIDENCE_TTL_MS||!c||typeof c!=='object'||Array.isArray(c)||typeof e.contentSha256!=='string')return 'unbound';
 if(contentDigest(c)!==e.contentSha256||c.repo!==e.repo||c.pr!==e.pr||String(c.head).toLowerCase()!==String(e.head).toLowerCase()||c.base!==e.base||c.baseSha!==e.baseSha)return 'unbound';
 return null;
}
/** The failure records. Throws when they cannot be listed or one cannot be read: that is not "no failure". */
function failures(dir){
 const at=path.join(dir,FAILURE_DIR);let list;
 try{list=fs.readdirSync(at);}catch(error){if(error.code==='ENOENT')return [];throw error;}
 const out=[];
 for(const name of list){
  if(!name.endsWith('.json'))continue;
  let text;try{text=readSmall(path.join(at,name));}catch(error){if(error.code==='ENOENT')continue;throw error;} // pruned meanwhile
  let m;try{m=JSON.parse(text);}catch{continue;} // broken: no record
  if(m?.schema===FAILURE_SCHEMA&&Array.isArray(m.prs)&&Array.isArray(m.heads))out.push({name,m});
 }
 return out;
}
/** The failure record that stops a bound pass, or null. The same content stops only a pass whose read began by the time
 * the failure was recorded: a later check that read it again (after a transient failure of a read outside the content)
 * is a new read. A record whose times cannot be read stops every pass it names. */
function stoppingFailure(e,found){
 const start=time(e.readStartedAt);
 return found.find(({m})=>{
  if(!names(m,e))return false;
  const end=time(m.readFinishedAt),recorded=time(m.recordedAt);
  const mine=digestsOf(e.contentSha256,e.content),theirs=[m.contentSha256,m.contentSha256WithoutNodeId].filter(d=>typeof d==='string');
  return !Number.isFinite(end)||!Number.isFinite(recorded)||start<=end||(theirs.some(d=>mine.includes(d))&&start<=recorded);
 })?.m??null;
}
/** What a failure record keeps of a failed check: the failing items by kind (src/merge-check.mjs kindOf) and the command
 * that runs it again (the directory it ran in and its argv), within the reader's limit. Null when there is none. */
const ITEM_NAME=/^[A-Za-z]{1,40}$/;
function outcomeOf(o){
 if(!o||typeof o!=='object')return null;
 const list=v=>Array.isArray(v)?v.filter(n=>typeof n==='string'&&ITEM_NAME.test(n)).slice(0,40):[];
 const rerun=rerunProblem(o.rerun)?null:{cwd:o.rerun.cwd,argv:o.rerun.argv};
 const unmet=list(o.unmet),undetermined=list(o.undetermined);
 // The error is shown as data: its first line, without the marks that would make it read as a command.
 const error=o.error?String(o.error).split('\n')[0].replace(/[`$\\「」『』]/g,'').slice(0,200):null;
 return {unmet,undetermined,...(error?{error}:{}),...(rerun?{rerun}:{})};
}
/** Why a recorded command is not a merge-check run of this ASC CLI (the hook shows only such a command), or null. The
 * records are files any process can write, so nothing that runs code is taken from them: the CLI must be this package's
 * own bin/asc-v05.mjs (the file the CLI records, resolved from this module), the subcommand merge-check, and the program
 * is never the recorded one (rerunCommand puts in the node that runs this module). The directory, when the hook names
 * the shared Git directory (common), must be a checkout of that same repository. */
const OWN_CLI=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
/** The PR and HEAD a recorded merge-check judges (its argv after merge-check: <owner/repo> <PR>, --head <SHA>), and whether it
 * is the after-merge form (which writes no pass, so running it again does not let a merge on). */
function rerunTarget(argv){
 const words=argv.slice(3),at=words.indexOf('--head');
 return {pr:/^\d+$/.test(words[1]??'')?Number(words[1]):null,head:at>=0&&SHA.test(words[at+1]??'')?words[at+1].toLowerCase():null,afterMerge:words.includes('--after-merge')};
}
const real=file=>{try{return fs.realpathSync(file);}catch{return null;}};
function rerunProblem(r,common=null){
 if(!r||typeof r!=='object'||typeof r.cwd!=='string'||!path.isAbsolute(r.cwd)||!Array.isArray(r.argv)||r.argv.length<4||r.argv.length>200||!r.argv.every(a=>typeof a==='string'&&a.length<=4096))return 'not a command';
 const [,cli,sub]=r.argv,own=real(OWN_CLI);
 if(!own||real(cli)!==own||sub!=='merge-check')return 'not a merge-check run of this ASC CLI';
 const target=rerunTarget(r.argv);
 if(target.afterMerge||target.pr===null||target.head===null)return 'not a merge-check before a merge of one PR and HEAD';
 // A directory that cannot be read (a .git that is a link or too large) is not this repository's: it never throws,
 // so a record cannot turn the refusal into the hook's failed check (an ask).
 if(common){let at=null;try{at=commonGitDir(r.cwd);}catch{/* unreadable: not this repository */}if(at!==common)return 'the directory is not a checkout of this repository';}
 return null;
}
/** The command of a failure record that runs its merge-check again, as one line for the session's shell: from the
 * directory it ran in, by the node that runs this module, with this CLI and the recorded arguments. The session's shell
 * is a POSIX shell on every platform (Claude Code's Bash, Git Bash on Windows), so the words are quoted for it, never
 * with the double quotes of a Windows command line (in which $ and ` still expand). */
export function rerunCommand(rerun,common=null){
 if(rerunProblem(rerun,common))return null;
 return `cd ${shellArg(rerun.cwd,'posix')} && ${[process.execPath,OWN_CLI,...rerun.argv.slice(2)].map(a=>shellArg(a,'posix')).join(' ')}`;
}
/** Records a failed (or erroring) merge-check of the PRs and HEADs among its raw arguments, then removes the passes it
 * stops. read: the failed result's read (src/merge-check.mjs), or null when the content is unknown. Returns the removed
 * files. Without a written record every pass they name is removed, as before #2437. */
export function revokeFailed(args,{read=null,cwd=process.cwd(),now=Date.now(),outcome=null}={}){
 const dir=dirOf(cwd);if(!dir)return [];
 const binding=bindingOf(read),targets=targetsOf(args);let found;
 try{
  const at=path.join(dir,FAILURE_DIR);fs.mkdirSync(at,{recursive:true,mode:0o700});
  const kept=outcomeOf(outcome);
  const recordOf=o=>({schema:FAILURE_SCHEMA,...targets,readFinishedAt:binding?.readFinishedAt??new Date(now).toISOString(),contentSha256:binding?.contentSha256??null,contentSha256WithoutNodeId:binding?.contentSha256WithoutNodeId??null,recordedAt:new Date(now).toISOString(),
   ...(o?{outcome:o}:{}),
   note:'Written by merge-check when it failed. A pass whose read began at or before readFinishedAt, or by recordedAt with the same content, is not used.'});
  // Every reader (this writer and the hook) reads at most FILE_LIMIT bytes, and a record it cannot read stops every pass:
  // the outcome gives way first (its command, then all of it); a record still too large is not written (the catch below
  // removes the passes it names, as before).
  let bytes=null;
  for(const o of [kept,kept&&kept.rerun?{...kept,rerun:undefined}:undefined,null].filter(o=>o!==undefined)){const b=JSON.stringify(recordOf(o),null,1)+'\n';if(Buffer.byteLength(b)<=FILE_LIMIT){bytes=b;break;}}
  if(bytes===null)throw Error(`the failure record exceeds the ${FILE_LIMIT/1024} KiB its readers read`);
  const file=path.join(at,`${now}-${process.pid}-${randomBytes(6).toString('hex')}.json`),tmp=`${file}.tmp`;
  fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});fs.renameSync(tmp,file);
  // A record matters only to a pass still live; those read at most EVIDENCE_TTL_MS before passing (bindingProblem). A
  // record whose time cannot be read (not one this writes) goes too, so it does not stop the passes for ever.
  for(const {name,m:old} of failures(dir)){const recorded=time(old.recordedAt);if(!Number.isFinite(recorded)||recorded<now-3*EVIDENCE_TTL_MS)fs.rmSync(path.join(at,name),{force:true});}
  // The record stops passes only if the writer and the hook can read it back.
  found=failures(dir);if(!found.some(({name})=>name===path.basename(file)))throw Error('the failure record was not read back');
 }catch{return revokeEvidence(args,{cwd});}
 // A pass's file is written once and not changed (passFileOf), so the pass judged here is the one removed. A file of a
 // merge-check before #2437 (one per PR) may be rewritten by it meanwhile: that pass binds no read, and removing it only
 // asks for merge-check again.
 const removed=[];
 for(const {file,e} of entries(dir)){
  if(!names(targets,e)||!bindingProblem(e)&&!stoppingFailure(e,found))continue;
  try{fs.rmSync(file,{force:true});removed.push(file);}catch{/* left: the hook judges by the failure record */}
 }
 return removed;
}
// Historical review settlement receipts survive replacement or expiry of the short-lived merge permission record.
const SETTLEMENT_SCHEMA='asc-review-settlement/v1';
const HASH=/^[0-9a-f]{64}$/;
const fullSha=value=>typeof value==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const validRepo=value=>typeof value==='string'&&/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value);
const digest=text=>createHash('sha256').update(text).digest('hex');
const settlementFile=(common,id)=>path.join(common,EVIDENCE_DIR,'review-settlements',`${id}.json`);
function settlementProblem(record,entries){
 if(record?.schema!==SETTLEMENT_SCHEMA||record.mode!=='before-merge'||record.passed!==true||!validRepo(record.repo)||!validRepo(record.headRepo)||!Number.isSafeInteger(record.pr)||record.pr<1||!fullSha(record.head)||!fullSha(record.baseSha)||record.baseTip!==undefined&&!fullSha(record.baseTip)||!fullSha(record.reviewed)||!fullSha(record.mergeBase)||!validBranchName(record.base)||!validBranchName(record.prBranch)||typeof record.passedAt!=='string'||!Number.isFinite(Date.parse(record.passedAt)))return true;
 if(record.baseReviewSuffix!==undefined&&(!Array.isArray(record.baseReviews)||!record.baseReviews.length||record.baseReviewSuffix?.head!==record.mergeBase))return true;
 return !Array.isArray(record.statusSha256)||!record.statusSha256.length||!record.statusSha256.every(hash=>typeof hash==='string'&&HASH.test(hash))||record.statusSha256.length!==entries.length||entries.some((entry,index)=>entry.statusSha256!==record.statusSha256[index]);
}
function writeReviewSettlement(common,result,entries,passedAt){
 const review=result.items?.find(item=>item.name==='reviewEvidence'&&item.status==='pass');
 if(!entries?.length||!review)return null;
 const record={schema:SETTLEMENT_SCHEMA,mode:result.mode,passed:result.passed,repo:result.repo,pr:result.pr,head:result.head,base:result.base,baseSha:result.baseSha,...(fullSha(result.baseTip)?{baseTip:result.baseTip}:{}),headRepo:review.repo,prBranch:review.prBranch,reviewed:review.reviewed,mergeBase:review.mergeBase,statusSha256:review.statusSha256,passedAt,...(review.baseReviews?{baseReviews:review.baseReviews,...(review.baseReviewSuffix!==undefined?{baseReviewSuffix:review.baseReviewSuffix}:{})}:{})};
 if(settlementProblem(record,entries))return null;
 // The merge check must have run from the same repository's checkout. Legacy evidence without a recorded common
 // directory can still be verified while its original target exists.
 if(entries.some(({status})=>commonGitDir(status.targetDirectory)!==common))return null;
 const bytes=JSON.stringify(record)+'\n';if(Buffer.byteLength(bytes)>FILE_LIMIT)throw Error('review settlement exceeds the 64 KiB reader limit');
 const id=digest(bytes),file=settlementFile(common,id);
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 const dir=fs.mkdtempSync(path.join(path.dirname(file),'.write-'));
 try{
  const tmp=path.join(dir,'receipt.json');fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});
  if(record.baseReviews){try{fs.linkSync(tmp,file);}catch(error){if(error.code!=='EEXIST')throw error;}}
  else fs.renameSync(tmp,file);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 if(record.baseReviews&&!readReviewSettlement(common,id,entries))throw Error('review settlement could not be read back');
 return id;
}
/** Read a historical merge-check receipt and compare the exact ordered review evidence it checked. */
export function readReviewSettlement(common,id,entries,snapshots){
 try{
  if(typeof id!=='string'||!HASH.test(id))return null;
  const file=settlementFile(common,id),st=fs.lstatSync(file);
  if(!st.isFile()||st.size>FILE_LIMIT)return null;
  const bytes=readReviewEvidenceFile(file,snapshots);if(digest(bytes)!==id)return null;
  const record=JSON.parse(bytes);return settlementProblem(record,entries)?null:record;
 }catch{return null;}
}
export function revokeReviewSettlement(result){
 const review=result?.items?.find(item=>item.name==='reviewEvidence'&&item.status==='pass'),evidence=result?.mergeEvidence;
 // A supplemental receipt is immutable once published: another check may already have reused it. A stopped pass
 // saved its own receipt too, and loses it on a later error as a written one does (#2441 review).
 if(review&&review.baseReviews===undefined&&(evidence?.written||evidence?.stopped)&&typeof evidence.reviewSettlement==='string'&&HASH.test(evidence.reviewSettlement))
  fs.rmSync(settlementFile(path.dirname(path.dirname(evidence.path)),evidence.reviewSettlement),{force:true});
}

/** Writes the evidence of a passed before-merge result in a file of its own; returns {written, path?|reason,
 * reviewSettlement?}. stopped: true when a failure record stops it; its review settlement is saved all the same. */
export function writeEvidence(result,{cwd=process.cwd(),now=Date.now(),reviewStatus=null}={}){
 if(result?.passed!==true||result.mode!=='before-merge')return {written:false,reason:'merge-check did not pass'};
 if(!SHA.test(result.baseSha??''))return {written:false,reason:'the base SHA of the PR was not read'};
 try{
  const dir=dirOf(cwd);
  if(!dir)return {written:false,reason:`${cwd} is not in a Git checkout: run merge-check from a checkout of the repository the merge runs in`};
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const binding=bindingOf(result.read);
  if(!binding)return {written:false,reason:'the pass does not record what merge-check read of the PR'};
  // The digest without the node id is a failure's: a pass's is derived from its content (stoppingFailure).
  const pass={...binding};delete pass.contentSha256WithoutNodeId;
  const file=passFileOf(dir,result.repo,result.pr,binding.readStartedAt),tmp=`${file}.tmp`;
  const e={schema:EVIDENCE_SCHEMA,repo:result.repo,pr:result.pr,head:result.head,base:result.base,baseSha:result.baseSha??null,
   format:FORMAT,passedAt:new Date(now).toISOString(),expiresAt:OLD_HOOK_EXPIRY,validUntil:new Date(now+EVIDENCE_TTL_MS).toISOString(),...pass,
   note:'Written by merge-check when it passed. Not a merge permission; the merge hook compares it with gh pr merge.'};
  if(bindingProblem(e))return {written:false,reason:'the read of the pass does not match its PR, HEAD and base, or began more than the expiry before it passed'};
  // The hook reads at most FILE_LIMIT bytes: a larger pass would be written and never used.
  const bytes=JSON.stringify(e,null,1)+'\n';
  if(Buffer.byteLength(bytes)>FILE_LIMIT)return {written:false,reason:`the pass record exceeds the ${FILE_LIMIT/1024} KiB the merge hook reads`};
  // Passes past their expiry are used by no hook: removed, so the files do not pile up.
  for(const {file:old,e:past} of entries(dir))if(!(Date.parse(expiryOf(past))>now))fs.rmSync(old,{force:true});
  // This check passed: its review settlement is saved whether or not its pass is used (#2441 CodeRabbit).
  const required=result.items?.some(item=>item.name==='reviewEvidence'&&item.status==='pass'&&item.baseReviews!==undefined);
  let reviewSettlement=null,settlementError=null;
  try{reviewSettlement=writeReviewSettlement(path.dirname(dir),result,reviewStatus,e.passedAt);}catch(error){settlementError=error.message;}
  const own=reviewSettlement?{reviewSettlement}:{};
  // A required settlement not saved: the passes of this PR read no later than this check go, as this check would have
  // taken their place (they read the PR before it).
  if(required&&!reviewSettlement){
   for(const {file:old,e:other} of entries(dir))if(other.repo===e.repo&&other.pr===e.pr&&!(time(other.readStartedAt)>time(e.readStartedAt)))fs.rmSync(old,{force:true});
   return {written:false,reason:settlementError??'required review settlement could not be saved and verified'};
  }
  const stop=stoppingFailure(e,failures(dir));
  if(stop)return {written:false,stopped:true,path:file,reason:`a merge-check of this PR or HEAD failed after or while this one read it (its read ended ${stop.readFinishedAt}), or read the same content`,...own};
  fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});fs.renameSync(tmp,file);
  // Judged again after the rename: a failure recorded meanwhile may have listed the passes before this one was there.
  // The hook refuses this pass by that record; this removes it, so a stopped pass is not left in place.
  let late;try{late=stoppingFailure(e,failures(dir));}catch(error){fs.rmSync(file,{force:true});throw error;}
  if(late){fs.rmSync(file,{force:true});return {written:false,stopped:true,path:file,reason:`a merge-check of this PR or HEAD failed while this one wrote its pass (its read ended ${late.readFinishedAt})`,...own};}
  return {written:true,path:file,expiresAt:e.validUntil,...own};
 }catch(error){return {written:false,reason:error.message};}
}

// The PR and repositories a `gh pr merge` names: -R/--repo (before or after the subcommand, also -R<value>, -R=<value>
// and --repo=<value>; [HOST/]OWNER/REPO or a URL), a PR URL or number, and GH_REPO (env): an assignment anywhere in the
// command or the hook's environment. Every repository named must match the evidence.
const repoName=v=>String(v).replace(/^https?:\/\/[^/]+\//,'').replace(/\/+$/,'').replace(/^[^/]+\/([^/]+\/[^/]+)$/,'$1').toLowerCase();
function target(cw,command,env){
 const repos=[],pos=[];let pr=null;
 for(let i=1;i<cw.length;i++){
  const w=cw[i],joined=/^(?:--repo=|-R=?)(.+)$/s.exec(w);
  if(w==='-R'||w==='--repo'){if(i+1<cw.length)repos.push(repoName(cw[++i]));continue;}
  if(joined){repos.push(repoName(joined[1]));continue;}
  if(VALUE_OPTION.test(w)){i++;continue;}
  if(!w.startsWith('-'))pos.push(w);
 }
 for(const m of command.matchAll(/(?:^|[\s;&|(`'"])GH_REPO=(?:"([^"]*)"|'([^']*)'|([^\s;&|)`]*))/g))repos.push(repoName(m[1]??m[2]??m[3]));
 if(typeof env.GH_REPO==='string'&&env.GH_REPO)repos.push(repoName(env.GH_REPO));
 const arg=pos[2]??'';
 const url=/^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(arg);
 if(url){repos.push(url[1].toLowerCase());pr=Number(url[2]);}
 else if(/^#?\d+$/.test(arg))pr=Number(arg.replace('#',''));
 return {repos,pr};
}
/** What the latest failure record of a HEAD says of its check: the conditions not met, or the items ASC could not determine
 * (the PR is held), and the command that runs the check again. '' when no record names the HEAD with an outcome. */
// The note only adds to a refusal: whatever a failure record holds, reading it never throws out of the hook (a throw is
// the hook's failed check, an ask, where this is a deny).
const noteOf=(sha,found,common,pr)=>{try{return failureNote(sha,found,common,pr);}catch{return '';}};
function failureNote(sha,found,common,pr=null){
 const head=String(sha).toLowerCase();
 // The latest record of this HEAD (and of this PR, when the merge names it): another PR with the same HEAD is not this one.
 const last=(found??[]).filter(({m})=>outcomeOf(m.outcome)&&m.heads.includes(head)&&(pr===null||m.prs.includes(pr))).sort((a,b)=>(time(b.m.recordedAt)||0)-(time(a.m.recordedAt)||0))[0]?.m;
 if(!last)return '';
 // The command is offered only when it judges this HEAD (its --head, not another SHA among its words) and this PR.
 const o=outcomeOf(last.outcome),target=o.rerun?rerunTarget(o.rerun.argv):null;
 const again=target&&target.head===head&&(pr===null||target.pr===pr)?rerunCommand(o.rerun,common):null,run=again?`\`${again}\``:'同じ引数のmerge-check';
 // The owner's way out (REVIEW_EXIT) is named only for a merge that names its PR, whose record it then is: another PR
 // with the same HEAD (an enqueue names a node id, a merge without a number the current branch) may have failed on its own
 // findings, which are not this PR's (CodeRabbit on PR #2705). merge-check gives it in blocking.ownerExit either way.
 if(o.unmet.length)return `。最後のmerge-check（${last.recordedAt}）では、満たされていない条件がある（${o.unmet.join('、')}${o.undetermined.length?`。確かめられない項目：${o.undetermined.join('、')}`:''}）。その出力の各項目の手順で直してから、${run}で判定し直す${pr!==null&&o.unmet.some(n=>REVIEW_ITEMS.includes(n))?`。${REVIEW_EXIT}`:''}`;
 if(o.undetermined.length)return `。最後のmerge-check（${last.recordedAt}）は、ASCが確かめられない項目（${o.undetermined.join('、')}）だけで不合格になり、PRは保留にしてある（満たされていない条件は見つかっていない）。${run}で判定し直す。人の承認では合格にならない。判定し直しても確かめられないときは、利用者だけが、Hostの設定の\`ASC_MERGE_EVIDENCE=0\`で合格の記録の照合だけを外せる（HEADの拘束は残る。Hostの確認とは別である）`;
 return o.error?`。最後のmerge-check（${last.recordedAt}）は実行時の誤りで終わった（記録された誤りの文：「${o.error}」）。${run}で判定し直す`:'';
}
const ADVICE=`${howOf('merge.evidence')}、${EVIDENCE_TTL_MS/60000}分以内に同じHEADの完全なSHAを\`--match-head-commit\`に直接書いてmergeする。exit 0以外ならmergeしない（skills/asc/references/merge-grant.mdの「許可されたmergeの直前」）。mergeの許可が無ければmergeしない。`;
const REASON=detail=>`ASCのmergeの合格証拠：${detail}。${ADVICE}`;

// #2826: only the first plain cd can supply a checkout (src/merge-guard.mjs leadingCd: written literally, an existing
// directory, the root of a checkout: never a directory above it). One place per command: that checkout for every call
// when nothing may move after it (a possible move, including a wrapper's directory and a later move in the same loop,
// refuses them); else the session's directory. Never another checkout's or a parent's evidence (a fork's checkout may
// hold a pass at the same SHA). {dir (the checkout's evidence, or null), until (the offset of the first possible move,
// else the command's length), moves (whether there is one)}.
const MOVES=new Set(['cd','chdir','pushd','popd','eval','source','.','alias','function','trap']);
// A move word anywhere after the leading cd, in nested code too (sh -c 'cd …', $(…)): the checkout then holds for no call.
const MOVE_WORD=/(?:^|[\s;&|(){}`'"])(?:cd|chdir|pushd|popd|eval|source|\.)(?=[\s;&|(){}`'"]|$)|(?:^|\s)(?:-C|--chdir|--cd|--cwd|--dir|--directory|--working-directory|--workdir|--prefix)(?=[\s=]|$)/;
function mayMove(cmd){
 if(cmd.scope)return false;
 const words=cmd.words.map(w=>w.v);
 const rds=commandReadings(words[0]==='do'?words.slice(1):words);
 if(rds.cut||!launchReadings(rds))return true;
 return rds.some(({cw,dirs})=>{
  const name=cw[0];
  if(dirs.length||MOVES.has(name))return true;
  if(!name||name==='['||name.startsWith('[[ '))return false;
  return cmd.words[words.length-cw.length]?.expand||/[*?[{}]/.test(name);
 });
}
function evidencePlace(command){
 const list=commands(lex(command));
 let dir=null;
 if(/^\s*cd[ \t]/.test(command)){
  const dest=leadingCd(command,list);
  if(dest&&['&&',';','\n'].includes(list[0].end)){
   try{const common=commonGitDir(dest.v,{rootOnly:true});if(common)dir=path.join(common,EVIDENCE_DIR);}catch{/* unreadable: no checkout, the session's directory is read */}
   if(dir&&MOVE_WORD.test(command.slice(dest.adjacent)))return {dir,until:0,moves:true};
  }
 }
 let move=list.findIndex((c,i)=>(dir?i>0:true)&&mayMove(c));
 let until=command.length;
 if(move>=0){
  const ends=commandEnds(command,list);
  while(move>(dir?1:0)&&ends[move-1]===ends[move])move--;
  until=list[move].words?.[0]?.start??0;
 }
 return {dir,until,moves:move>=0};
}

/** The hook decision: a deny for a `gh pr merge` without passed merge-check evidence, else null. options.env, options.now
 * (ms), options.evidenceDir (tests: the directory read instead of the one under the cwd's git-common-dir; the hook entry
 * never sets it). Called after mergeDecision, which refuses an unbound HEAD first. */
export function mergeEvidenceDecision(input,options={}){
 if(input?.tool_name!=='Bash'||typeof input.tool_input?.command!=='string')return null;
 const env=options.env??process.env;
 if(OFF.test(env.ASC_MERGE_GUARD??'')||OFF.test(env.ASC_MERGE_EVIDENCE??''))return null;
 const command=input.tool_input.command;
 // Each merge or enqueue to compare: its HEAD (null where the text does not fix it: the passes of its PR and repository are
 // then enough, #2826), which passes are of its PR and repository, and how to name it.
 const targets=[];
 for(const c of mergeCalls(command,0,{detail:true})){
  // a call refused by mergeDecision (no --match-head-commit, a literal value not a SHA) or not read (deep, chosen, cut)
  if(!c.cw||c.head==='missing'||c.head==='invalid'&&!c.variable)continue;
  if(c.head!=='ok'&&!c.variable)continue;
  const {repos,pr}=target(c.cw,command,options.env??process.env);
  const sha=c.sha??null;
  // a HEAD the shell fills binds nothing; without a PR number no pass is of this merge
  const unnamed=!sha&&pr===null?'`--match-head-commit`の値をshellが埋め、PR番号も書いていないため、どのPRのmerge-checkの合格かを確かめられない。PR番号と確認済みの完全なSHAを直接書く':null;
  targets.push({at:c.at,sha,pr,unnamed,of:e=>(pr===null||e.pr===pr)&&repos.every(r=>String(e.repo).toLowerCase()===r),
   name:pr!==null?`（PR ${repos[0]??''}#${pr}）`:'',
   other:same=>`HEAD ${sha}のmerge-checkの合格は別のrepository・PR（${same.map(({e})=>`${e.repo}#${e.pr}`).join('、')}）のものである`});
 }
 // #2536: the node id is in the read content, which the pass's digest binds (bindingProblem). #2826: an enqueue whose
 // values the text does not fix is compared by what is read, in the Bash command only: in a script's code and in the
 // command reread with literal values (options.script, options.guardsOnly) it stays unjudged, as it was not refused there
 const unfixed=!options.script&&options.guardsOnly!==true;
 for(const q of queueCalls(command,0,{cwd:input.cwd,detail:true}))if(q.sha&&!q.variable||q.variable&&unfixed)targets.push({at:q.at,sha:q.sha??null,unnamed:q.id===null&&!q.sha?'`enqueuePullRequest`の`pullRequestId`と`expectedHeadOid`の値を命令から読めず、どのPRのmerge-checkの合格かを確かめられない。PRのnode idか確認済みの完全なSHAを直接書く':null,of:e=>q.id===null||e.content?.prNodeId===q.id,name:q.id?`（PRのnode id ${q.id}）`:'',
  other:same=>`HEAD ${q.sha}のmerge-checkの合格は、\`enqueuePullRequest\`の\`pullRequestId\`（${q.id}）のPRのものと確かめられない（別のPR（${same.map(({e})=>`${e.repo}#${e.pr}`).join('、')}）の合格か、PRのnode idを記録しない版のmerge-checkが書いた合格）`});
 if(!targets.length)return null;
 const now=options.now??Date.now();
 const cwd=typeof input.cwd==='string'?input.cwd:process.cwd();
 const place=options.evidenceDir?{dir:null,until:Infinity,moves:false}:evidencePlace(command);
 const read=new Map();
 const load=dir=>{
  if(!read.has(dir)){
   try{read.set(dir,{found:entries(dir),failed:failures(dir)});}
   catch(error){read.set(dir,{error});}
  }
  return read.get(dir);
 };
 const cwdDir=options.evidenceDir??dirOf(cwd);
 for(const c of targets){
  // the leading cd's checkout up to the first possible move, else the session's (see evidencePlace); a HEAD the shell
  // fills binds nothing, so after a possible move it uses no pass (the merge may run in another repository's checkout)
  // #2826 (PR #2835 decision): a leading cd's checkout holds for every call of the command, nested ones too, when
  // nothing may move after it; with a possible move after it no pass is used. Without one, the session's directory
  // (a HEAD the shell fills uses none after a possible move; a nested call has no offset: as after a move).
  const cdMoved=place.dir!==null&&place.moves;
  const moved=place.dir===null&&!(c.at<place.until);
  const dirs=c.unnamed||cdMoved||moved&&!c.sha?[]:[place.dir??cwdDir].filter(Boolean);
  let refusal=null;
  for(const dir of dirs){
   const r=load(dir);
   if(r.error){refusal??=REASON(`merge-checkの失敗の記録（${path.join(dir,FAILURE_DIR)}）を読めず、合格がその後の失敗で失効したかを確かめられない（${r.error.message}）。読めない記録を直すか消してから、merge-checkを実行し直す`);continue;}
   const same=c.sha?r.found.filter(({e})=>String(e.head).toLowerCase()===c.sha.toLowerCase()):r.found;
   const bound=same.filter(({e})=>c.of(e));
   const live=bound.filter(({e})=>{const t=Date.parse(expiryOf(e)),p=Date.parse(e.passedAt);return Number.isFinite(t)&&Number.isFinite(p)&&p<=now+60000&&now<t;});
   if(live.some(({e})=>!bindingProblem(e)&&!stoppingFailure(e,r.failed))){refusal=null;break;}
   if(refusal)continue;
   const stop=live.map(({e})=>bindingProblem(e)?null:stoppingFailure(e,r.failed)).find(Boolean);
   const head=c.sha?`HEAD ${c.sha}`:'このmerge';
   const detail=stop?`${head}のmerge-checkの合格は、その後かその読取りと重なって読んだmerge-check、または同じ内容を読んだmerge-checkの失敗（読取りの終わり ${stop.readFinishedAt}）で失効した`
    :live.length?`${head}のmerge-checkの合格の記録に、merge-checkが読んだPRの内容の束縛が無いか、記録の内容と一致しない（古い版のASCが書いた、または書き換えられた記録）`
    :bound.length?`${head}のmerge-checkの合格は期限（${bound.map(({e})=>expiryOf(e)).join('、')}）を過ぎている`
    :c.sha&&same.length?c.other(same)
    :`${c.sha?`HEAD ${c.sha}`:'このmerge'}${c.name}について、合格したmerge-checkの記録が無い（未実行・不合格・引数の誤り、またはその後の失敗で失効した）`;
   refusal=REASON(detail+(c.sha?noteOf(c.sha,r.failed,path.dirname(dir),c.pr??null):''));
  }
  if(c.unnamed)refusal=REASON(c.unnamed);
  else if(cdMoved)refusal=REASON('命令の先頭のcdの後にdirectoryを変え得る書き方（cd・pushd・eval・env -C・変数の命令名等）があり、mergeがどのcheckoutで走るかを1つに決められないため、merge-checkの合格の記録を確かめられない。mergeするcheckoutへcdしてから、mergeを別の命令で実行する');
  else if(!dirs.length&&moved&&!c.sha)refusal=REASON('`--match-head-commit`の値をshellが埋め、mergeの前にdirectoryを変え得る命令（cd・pushd・eval等）があるため、mergeが走るcheckoutのPRのmerge-checkの合格かを確かめられない。確認済みの完全なSHAを直接書くか、mergeするcheckoutへcdしてからmergeを別の命令で実行する');
  else if(!dirs.length)refusal=REASON('作業directory（命令の先頭でcheckoutの絶対pathをそのまま書いてcdし、その後に移動が無ければそのcheckout、それ以外はsessionの作業directory）がGitのcheckoutの中に無く、merge-checkの合格の記録を読めない。mergeするrepositoryのcheckoutへcdしてから、merge-checkとmergeを別の命令で実行する');
  if(refusal)return guided('deny','merge.evidence',refusal);
 }
 return null;
}
