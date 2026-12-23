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
 *   that stops it. The HEAD must be written as a full SHA to be compared.
 *   Only `gh pr merge` is checked (#2186); ASC_MERGE_GUARD=0 turns it off with the rest of the merge guard.
 * - Limits: an Agent with the same rights can write the file itself. This stops a mistaken merge or a rule not read, not a
 *   forgery: that needs a check the server requires. A Host without the hook keeps only the written rule (merge-grant.md).
 *   The hook reads files only (no process, no network), so a base that moved within the expiry is not seen. A hook
 *   before #2437 does not read the failure records: it refuses the passes this writes (OLD_HOOK_EXPIRY below). */
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {mergeCalls,VALUE_OPTION} from './merge-guard.mjs';
import {validBranchName,gitPathFile} from './source-limits.mjs';
import {readReviewEvidenceFile} from './review-evidence.mjs';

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
export function commonGitDir(dir){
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
  const up=path.dirname(at);
  if(up===at)return null;
  at=up;
 }
}
const fileOf=(dir,repo,pr)=>path.join(dir,`${repo.toLowerCase().replace('/','__')}__${pr}.json`);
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
 * before #2437 (#2441 CodeRabbit). A pass is written, and a failure removes one, under the lock of its file, so a failure
 * removes only the pass it judged and a slower check does not replace the pass of a check that began reading later. */
export const FAILURE_DIR='failures';
const FAILURE_SCHEMA='asc-merge-failure/v1';
const time=value=>typeof value==='string'?Date.parse(value):NaN;
const contentDigest=content=>digest(JSON.stringify(content));
/** The binding of a merge-check result's read, or null when it has none whole. */
function bindingOf(read){
 const start=time(read?.startedAt),end=time(read?.finishedAt),content=read?.content;
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>end||!content||typeof content!=='object'||Array.isArray(content))return null;
 return {readStartedAt:read.startedAt,readFinishedAt:read.finishedAt,content,contentSha256:contentDigest(content)};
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
const LOCK_WAIT_MS=5000,LOCK_STALE_MS=30000;
const pause=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
/** Runs fn under the short lock (`<lock>.reclaim`, a directory) that every change of an evidence file and every removal
 * of its lock takes. Within it the evidence file and the lock change only by fn: a new lock is made only where none is,
 * and the writer's rename, a failure's removal, a release and a take-over of a stale lock each run in it, so what fn
 * judged is what it changes (#2441 CodeRabbit). It is held for a few file reads and a rename, and holds its holder's
 * process id; one left by a process that died in that moment is reported with its path, not taken over. */
function underGuard(lock,fn,{wait=LOCK_WAIT_MS}={}){
 const guard=`${lock}.reclaim`,until=Date.now()+wait;
 for(;;){
  try{fs.mkdirSync(guard,{mode:0o700});break;}catch(error){
   if(error.code!=='EEXIST')throw error;
   // The holder's process id (written just after the directory): a holder known to have died is reported at once. An
   // unknown one (no id yet) is waited for as live.
   let pid=NaN;try{pid=Number(fs.readFileSync(path.join(guard,'pid'),'utf8'));}catch{/* not written yet */}
   let dead=false;if(Number.isSafeInteger(pid)&&pid>0){try{process.kill(pid,0);}catch(probe){dead=probe.code==='ESRCH';}}
   if(dead)throw Object.assign(Error(`${guard} is left by a merge-check that stopped while changing the merge evidence: remove it if no merge-check is running`,{cause:error}),{guardDead:true});
   if(Date.now()>until)throw Error(`${guard} is held by another merge-check (or left by one that stopped before writing its id): remove it if no merge-check is running`,{cause:error});
   pause(5);
  }
 }
 try{fs.writeFileSync(path.join(guard,'pid'),String(process.pid),{mode:0o600});}catch{/* waited for as live */}
 try{return fn();}finally{fs.rmSync(guard,{recursive:true,force:true});}
}
const ownerOf=lock=>{try{return fs.readFileSync(path.join(lock,'owner'),'utf8');}catch{return null;}}; // null: being made, or left without one
/** Removes the lock when decide(its stat, its owner's token) says so. */
function removeLock(lock,decide){
 return underGuard(lock,()=>{
  let st;try{st=fs.statSync(lock);}catch{return false;}
  if(!decide(st,ownerOf(lock)))return false;
  const away=`${lock}.${randomBytes(6).toString('hex')}.gone`;fs.renameSync(lock,away);fs.rmSync(away,{recursive:true,force:true});return true;
 });
}
/** Runs fn(owned) holding the lock of an evidence file (a directory, made by mkdir, which is atomic, holding its owner's
 * token). A lock older than LOCK_STALE_MS (its holder died or stopped) is taken over. owned(action) runs action under the
 * short lock only while the lock is still this holder's, so a holder that lost it changes nothing. Throws when the lock
 * is not had in time. Only the owner releases it. */
function withLock(file,fn){
 const lock=`${file}.lock`,token=randomBytes(12).toString('hex'),until=Date.now()+LOCK_WAIT_MS;
 for(;;){
  // Made with its owner under the short lock, so no take-over comes between (#2441 CodeRabbit); a lock this made whose
  // owner cannot be written is removed there, while it is still this one's.
  const got=underGuard(lock,()=>{
   try{fs.mkdirSync(lock,{mode:0o700});}catch(error){if(error.code==='EEXIST')return false;throw error;}
   try{fs.writeFileSync(path.join(lock,'owner'),token,{flag:'wx',mode:0o600});}catch(error){fs.rmSync(lock,{recursive:true,force:true});throw error;}
   return true;
  });
  if(got)break;
  if(removeLock(lock,st=>Date.now()-st.mtimeMs>LOCK_STALE_MS))continue; // taken over: try at once
  if(Date.now()>until)throw Error(`the merge evidence ${file} is locked by another merge-check`);
  pause(20);
 }
 const owned=action=>underGuard(lock,()=>{
  if(ownerOf(lock)!==token)throw Error(`the lock of ${file} was held past ${LOCK_STALE_MS/1000}s and taken over: nothing is changed`);
  return action();
 });
 try{return fn(owned);}finally{try{removeLock(lock,(st,owner)=>owner===token);}catch{/* left: taken over once stale */}}
}
/** The evidence in file, or null when there is none whole. */
function evidenceAt(file){
 try{const e=JSON.parse(readSmall(file));return e?.schema===EVIDENCE_SCHEMA?e:null;}catch{return null;}
}
/** Whether file holds a usable pass (bound, not stopped by a failure in found) whose read began after e's. */
function newerPass(file,e,found){
 const old=evidenceAt(file);
 return !!old&&!bindingProblem(old)&&!stoppingFailure(old,found)&&time(old.readStartedAt)>time(e.readStartedAt);
}
/** The failure record that stops a bound pass, or null. The same content stops only a pass whose read began by the time
 * the failure was recorded: a later check that read it again (after a transient failure of a read outside the content)
 * is a new read. A record whose times cannot be read stops every pass it names. */
function stoppingFailure(e,found){
 const start=time(e.readStartedAt);
 return found.find(({m})=>{
  if(!names(m,e))return false;
  const end=time(m.readFinishedAt),recorded=time(m.recordedAt);
  return !Number.isFinite(end)||!Number.isFinite(recorded)||start<=end||(m.contentSha256!==null&&m.contentSha256===e.contentSha256&&start<=recorded);
 })?.m??null;
}
/** Records a failed (or erroring) merge-check of the PRs and HEADs among its raw arguments, then removes the passes it
 * stops. read: the failed result's read (src/merge-check.mjs), or null when the content is unknown. Returns the removed
 * files. Without a written record every pass they name is removed, as before #2437. */
export function revokeFailed(args,{read=null,cwd=process.cwd(),now=Date.now(),wait=LOCK_STALE_MS}={}){
 const dir=dirOf(cwd);if(!dir)return [];
 const binding=bindingOf(read),targets=targetsOf(args);let found;
 try{
  const at=path.join(dir,FAILURE_DIR);fs.mkdirSync(at,{recursive:true,mode:0o700});
  const m={schema:FAILURE_SCHEMA,...targets,readFinishedAt:binding?.readFinishedAt??new Date(now).toISOString(),contentSha256:binding?.contentSha256??null,recordedAt:new Date(now).toISOString(),
   note:'Written by merge-check when it failed. A pass whose read began at or before readFinishedAt, or by recordedAt with the same content, is not used.'};
  const file=path.join(at,`${now}-${process.pid}-${randomBytes(6).toString('hex')}.json`),tmp=`${file}.tmp`;
  fs.writeFileSync(tmp,JSON.stringify(m,null,1)+'\n',{flag:'wx',mode:0o600});fs.renameSync(tmp,file);
  // A record matters only to a pass still live; those read at most EVIDENCE_TTL_MS before passing (bindingProblem). A
  // record whose time cannot be read (not one this writes) goes too, so it does not stop the passes for ever.
  for(const {name,m:old} of failures(dir)){const recorded=time(old.recordedAt);if(!Number.isFinite(recorded)||recorded<now-3*EVIDENCE_TTL_MS)fs.rmSync(path.join(at,name),{force:true});}
  // The record stops passes only if the writer and the hook can read it back.
  found=failures(dir);if(!found.some(({name})=>name===path.basename(file)))throw Error('the failure record was not read back');
 }catch{return revokeEvidence(args,{cwd});}
 const removed=[];
 for(const {file,e} of entries(dir)){
  if(!names(targets,e))continue;
  const stopped=pass=>!!pass&&names(targets,pass)&&(!!bindingProblem(pass)||!!stoppingFailure(pass,found));
  let gone=false;
  // Judged again under the short lock: the file may hold another check's pass by now, which is removed only if it is
  // stopped too. A live holder is waited for up to `wait` (LOCK_STALE_MS; a test passes less). When the short lock is
  // not had (its holder died, or a live one held it past the wait, or it cannot be made), the pass is judged and removed
  // without it, since an older hook does not read the failure records and would use it (#2441 CodeRabbit). Then a pass
  // another check renames in between the judgement and the removal may be removed too: that only asks for merge-check
  // again (r0-Q1: safety first), and no stopped pass is left.
  const judge=()=>{if(!stopped(evidenceAt(file)))return false;fs.rmSync(file,{force:true});return true;};
  try{gone=underGuard(`${file}.lock`,judge,{wait});}catch{try{gone=judge();}catch{/* left: the hook judges by the failure record */}}
  if(gone)removed.push(file);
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
 if(record?.schema!==SETTLEMENT_SCHEMA||record.mode!=='before-merge'||record.passed!==true||!validRepo(record.repo)||!validRepo(record.headRepo)||!Number.isSafeInteger(record.pr)||record.pr<1||!fullSha(record.head)||!fullSha(record.baseSha)||!fullSha(record.reviewed)||!fullSha(record.mergeBase)||!validBranchName(record.base)||!validBranchName(record.prBranch)||typeof record.passedAt!=='string'||!Number.isFinite(Date.parse(record.passedAt)))return true;
 if(record.baseReviewSuffix!==undefined&&(!Array.isArray(record.baseReviews)||!record.baseReviews.length||record.baseReviewSuffix?.head!==record.mergeBase))return true;
 return !Array.isArray(record.statusSha256)||!record.statusSha256.length||!record.statusSha256.every(hash=>typeof hash==='string'&&HASH.test(hash))||record.statusSha256.length!==entries.length||entries.some((entry,index)=>entry.statusSha256!==record.statusSha256[index]);
}
function writeReviewSettlement(common,result,entries,passedAt){
 const review=result.items?.find(item=>item.name==='reviewEvidence'&&item.status==='pass');
 if(!entries?.length||!review)return null;
 const record={schema:SETTLEMENT_SCHEMA,mode:result.mode,passed:result.passed,repo:result.repo,pr:result.pr,head:result.head,base:result.base,baseSha:result.baseSha,headRepo:review.repo,prBranch:review.prBranch,reviewed:review.reviewed,mergeBase:review.mergeBase,statusSha256:review.statusSha256,passedAt,...(review.baseReviews?{baseReviews:review.baseReviews,...(review.baseReviewSuffix!==undefined?{baseReviewSuffix:review.baseReviewSuffix}:{})}:{})};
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
 // A supplemental receipt is immutable once published: another check may already have reused it. A superseded or
 // stopped pass saved its own receipt too, and loses it on a later error as a written one does (#2441 review).
 if(review&&review.baseReviews===undefined&&(evidence?.written||evidence?.superseded||evidence?.stopped)&&typeof evidence.reviewSettlement==='string'&&HASH.test(evidence.reviewSettlement))
  fs.rmSync(settlementFile(path.dirname(path.dirname(evidence.path)),evidence.reviewSettlement),{force:true});
}

/** Writes the evidence of a passed before-merge result; returns {written, path?|reason, reviewSettlement?}. superseded:
 * true when a check that began reading later has written its pass already (that pass is the one the hook uses);
 * stopped: true when a failure record stops it. Either way the review settlement of this check is saved. */
export function writeEvidence(result,{cwd=process.cwd(),now=Date.now(),reviewStatus=null}={}){
 if(result?.passed!==true||result.mode!=='before-merge')return {written:false,reason:'merge-check did not pass'};
 if(!SHA.test(result.baseSha??''))return {written:false,reason:'the base SHA of the PR was not read'};
 try{
  const dir=dirOf(cwd);
  if(!dir)return {written:false,reason:`${cwd} is not in a Git checkout: run merge-check from a checkout of the repository the merge runs in`};
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=fileOf(dir,result.repo,result.pr),tmp=`${file}.${process.pid}.tmp`;
  const binding=bindingOf(result.read);
  if(!binding)return {written:false,reason:'the pass does not record what merge-check read of the PR'};
  const e={schema:EVIDENCE_SCHEMA,repo:result.repo,pr:result.pr,head:result.head,base:result.base,baseSha:result.baseSha??null,
   format:FORMAT,passedAt:new Date(now).toISOString(),expiresAt:OLD_HOOK_EXPIRY,validUntil:new Date(now+EVIDENCE_TTL_MS).toISOString(),...binding,
   note:'Written by merge-check when it passed. Not a merge permission; the merge hook compares it with gh pr merge.'};
  if(bindingProblem(e))return {written:false,reason:'the read of the pass does not match its PR, HEAD and base, or began more than the expiry before it passed'};
  // The hook reads at most FILE_LIMIT bytes: a larger pass would be written and never used.
  const bytes=JSON.stringify(e,null,1)+'\n';
  if(Buffer.byteLength(bytes)>FILE_LIMIT)return {written:false,reason:`the pass record exceeds the ${FILE_LIMIT/1024} KiB the merge hook reads`};
  return withLock(file,owned=>{
   // This check passed: its review settlement is saved whether or not its pass is the one used (#2441 CodeRabbit).
   const required=result.items?.some(item=>item.name==='reviewEvidence'&&item.status==='pass'&&item.baseReviews!==undefined);
   let reviewSettlement=null,settlementError=null;
   try{reviewSettlement=writeReviewSettlement(path.dirname(dir),result,reviewStatus,e.passedAt);}catch(error){settlementError=error.message;}
   const own=reviewSettlement?{reviewSettlement}:{};
   if(required&&!reviewSettlement){owned(()=>{if(!newerPass(file,e,failures(dir)))fs.rmSync(file,{force:true});});return {written:false,reason:settlementError??'required review settlement could not be saved and verified'};}
   // Judged and written under the short lock, so a failure recorded meanwhile is seen, or removes this pass after.
   return owned(()=>{
    const found=failures(dir),stop=stoppingFailure(e,found);
    if(stop)return {written:false,stopped:true,path:file,reason:`a merge-check of this PR or HEAD failed after or while this one read it (its read ended ${stop.readFinishedAt}), or read the same content`,...own};
    // A check that began reading later has passed: its pass, of the later read, is the one used. Not a failure: the
    // caller neither fails nor revokes (that would stop the later pass too, #2441 review M1).
    if(newerPass(file,e,found))return {written:false,superseded:true,path:file,reason:'a merge-check of this PR that began reading later has already recorded its pass',...own};
    fs.writeFileSync(tmp,bytes,{mode:0o600});fs.renameSync(tmp,file);
    // Judged again after the rename: a failure that did not get the short lock in its wait removes without it
    // (revokeFailed), maybe before this rename. Its record is written before that removal, so it is seen here and the
    // pass is taken back; an older hook, which does not read the failure records, then finds none (#2441 CodeRabbit).
    let late;try{late=stoppingFailure(e,failures(dir));}catch(error){fs.rmSync(file,{force:true});throw error;}
    if(late){fs.rmSync(file,{force:true});return {written:false,stopped:true,path:file,reason:`a merge-check of this PR or HEAD failed while this one wrote its pass (its read ended ${late.readFinishedAt})`,...own};}
    return {written:true,path:file,expiresAt:e.validUntil,...own};
   });
  });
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
const COMMAND='`merge-check <owner/repo> <PR> --head <完全HEAD> --base <マージ先> --review-status <status.json>...`（軽い道は`--light`）';
const ADVICE=`このrepositoryのcheckout（worktreeでもよい）で${COMMAND}を実行し、exit 0を確かめてから、${EVIDENCE_TTL_MS/60000}分以内に同じHEADの完全なSHAを\`--match-head-commit\`に直接書いてmergeする。exit 0以外ならmergeしない（skills/asc/references/merge-grant.mdの「許可されたmergeの直前」）。mergeの許可が無ければmergeしない。`;
const REASON=detail=>`ASCのmergeの合格証拠：${detail}。${ADVICE}`;

/** The hook decision: a deny for a `gh pr merge` without passed merge-check evidence, else null. options.env, options.now
 * (ms), options.evidenceDir (tests: the directory read instead of the one under the cwd's git-common-dir; the hook entry
 * never sets it). Called after mergeDecision, which refuses an unbound HEAD first. */
export function mergeEvidenceDecision(input,options={}){
 if(input?.tool_name!=='Bash'||typeof input.tool_input?.command!=='string')return null;
 if(OFF.test((options.env??process.env).ASC_MERGE_GUARD??''))return null;
 const command=input.tool_input.command;
 const calls=mergeCalls(command,0,{detail:true});
 if(!calls.length)return null;
 const dir=options.evidenceDir??dirOf(typeof input.cwd==='string'?input.cwd:process.cwd());
 const now=options.now??Date.now();
 const found=dir?entries(dir):[];
 let failed=null;
 for(const c of calls){
  if(c.head!=='ok')continue; // mergeDecision refuses it
  if(!c.sha)return {decision:'deny',reason:REASON('`--match-head-commit`が変数のため、merge-checkが合格したHEADと照合できない。確認済みの完全なSHAを直接書く')};
  const {repos,pr}=target(c.cw,command,options.env??process.env);
  const same=found.filter(({e})=>String(e.head).toLowerCase()===c.sha.toLowerCase());
  const bound=same.filter(({e})=>(pr===null||e.pr===pr)&&repos.every(r=>String(e.repo).toLowerCase()===r));
  const live=bound.filter(({e})=>{const t=Date.parse(expiryOf(e)),p=Date.parse(e.passedAt);return Number.isFinite(t)&&Number.isFinite(p)&&p<=now+60000&&now<t;});
  if(failed===null){
   try{failed=dir?failures(dir):[];}
   catch(error){return {decision:'deny',reason:REASON(`merge-checkの失敗の記録（${path.join(dir,FAILURE_DIR)}）を読めず、合格がその後の失敗で失効したかを確かめられない（${error.message}）。読めない記録を直すか消してから、merge-checkを実行し直す`)};}
  }
  const usable=live.filter(({e})=>!bindingProblem(e)&&!stoppingFailure(e,failed));
  if(usable.length)continue;
  const stop=live.map(({e})=>bindingProblem(e)?null:stoppingFailure(e,failed)).find(Boolean);
  const detail=!dir?'作業directory（hookが読むのはsessionの作業directoryで、命令の中のcdは見ない）がGitのcheckoutの中に無く、merge-checkの合格の記録を読めない。mergeするrepositoryのcheckoutへcdしてから、merge-checkとmergeを別の命令で実行する'
   :stop?`HEAD ${c.sha}のmerge-checkの合格は、その後かその読取りと重なって読んだmerge-check、または同じ内容を読んだmerge-checkの失敗（読取りの終わり ${stop.readFinishedAt}）で失効した`
   :live.length?`HEAD ${c.sha}のmerge-checkの合格の記録に、merge-checkが読んだPRの内容の束縛が無いか、記録の内容と一致しない（古い版のASCが書いた、または書き換えられた記録）`
   :bound.length?`HEAD ${c.sha}のmerge-checkの合格は期限（${bound.map(({e})=>expiryOf(e)).join('、')}）を過ぎている`
   :same.length?`HEAD ${c.sha}のmerge-checkの合格は別のrepository・PR（${same.map(({e})=>`${e.repo}#${e.pr}`).join('、')}）のものである`
   :`HEAD ${c.sha}${pr!==null?`（PR ${repos[0]??''}#${pr}）`:''}について、合格したmerge-checkの記録が無い（未実行・不合格・引数の誤り、またはその後の失敗で失効した）`;
  return {decision:'deny',reason:REASON(detail)};
 }
 return null;
}
