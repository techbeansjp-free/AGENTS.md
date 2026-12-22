/** #2314: the evidence that `merge-check` (before a merge) passed, and its check at the moment of `gh pr merge`.
 * - The CLI's merge-check first removes the evidence of the PRs and HEADs named in its arguments (also when they do not
 *   parse: an argument error, exit 1), then writes one only when the check passed (exit 0). A failure (exit 2) or an
 *   error leaves none.
 * - The evidence lives in the Git directory the worktrees share (git-common-dir: asc-merge-check/), so a check run in a
 *   linked worktree covers a merge run from the main checkout. It binds the repository, the PR, the HEAD, the base name and
 *   SHA, and an expiry (EVIDENCE_TTL_MS).
 * - The PreToolUse hook (mergeEvidenceDecision, after mergeDecision in src/edit-context.mjs DECISIONS) refuses a
 *   `gh pr merge` whose --match-head-commit has no evidence: missing, expired, another HEAD, or another repository or PR
 *   where the command names them (-R/--repo, a PR URL or number). The HEAD must be written as a full SHA to be compared.
 *   Only `gh pr merge` is checked (#2186); ASC_MERGE_GUARD=0 turns it off with the rest of the merge guard.
 * - Limits: an Agent with the same rights can write the file itself. This stops a mistaken merge or a rule not read, not a
 *   forgery: that needs a check the server requires. A Host without the hook keeps only the written rule (merge-grant.md).
 *   The hook reads files only (no process, no network), so a base that moved within the expiry is not seen. */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {mergeCalls,VALUE_OPTION} from './merge-guard.mjs';
import {validBranchName,gitPathFile} from './source-limits.mjs';
import {readReviewEvidenceFile} from './review-evidence.mjs';

export const EVIDENCE_SCHEMA='asc-merge-evidence/v1';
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

/** Removes the evidence of every PR number and full SHA among the raw merge-check arguments (whatever their order or
 * validity), before the check runs. Returns the removed files.
 * #2410: at the end of a check that failed, `checkedFrom` (ms) is when its last judgement started reading: a pass whose
 * own judgement started later (its `checkedFrom`) saw a newer state than this failure and is left. A pass that started
 * at the same time or earlier, or that does not say when (an older ASC), is removed as before (#2314). */
export function revokeEvidence(args,{cwd=process.cwd(),checkedFrom}={}){
 const dir=dirOf(cwd);if(!dir)return [];
 const prs=new Set(args.filter(a=>/^\d+$/.test(a)).map(Number)),heads=new Set(args.filter(a=>SHA.test(a)).map(a=>a.toLowerCase()));
 const newer=e=>Number.isFinite(checkedFrom)&&Number.isFinite(Date.parse(e.checkedFrom))&&Date.parse(e.checkedFrom)>checkedFrom;
 const removed=[];
 for(const {file,e} of entries(dir)){
  if((prs.has(e.pr)||heads.has(String(e.head).toLowerCase()))&&!newer(e)){try{fs.rmSync(file,{force:true});removed.push(file);}catch{/* left: the hook still compares HEAD and expiry */}}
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
 // A supplemental receipt is immutable once published: another check may already have reused it.
 if(review&&review.baseReviews===undefined&&evidence?.written&&typeof evidence.reviewSettlement==='string'&&HASH.test(evidence.reviewSettlement))
  fs.rmSync(settlementFile(path.dirname(path.dirname(evidence.path)),evidence.reviewSettlement),{force:true});
}

/** Writes the evidence of a passed before-merge result; returns {written, path?|reason}. */
export function writeEvidence(result,{cwd=process.cwd(),now=Date.now(),reviewStatus=null,checkedFrom=null}={}){
 if(result?.passed!==true||result.mode!=='before-merge')return {written:false,reason:'merge-check did not pass'};
 if(!SHA.test(result.baseSha??''))return {written:false,reason:'the base SHA of the PR was not read'};
 try{
  const dir=dirOf(cwd);
  if(!dir)return {written:false,reason:`${cwd} is not in a Git checkout: run merge-check from a checkout of the repository the merge runs in`};
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=fileOf(dir,result.repo,result.pr),tmp=`${file}.${process.pid}.tmp`;
  const e={schema:EVIDENCE_SCHEMA,repo:result.repo,pr:result.pr,head:result.head,base:result.base,baseSha:result.baseSha??null,
   passedAt:new Date(now).toISOString(),expiresAt:new Date(now+EVIDENCE_TTL_MS).toISOString(),
   // #2410: when the judgement that passed started reading (revokeEvidence leaves a pass newer than a failure).
   ...(Number.isFinite(checkedFrom)?{checkedFrom:new Date(checkedFrom).toISOString()}:{}),
   note:'Written by merge-check when it passed. Not a merge permission; the merge hook compares it with gh pr merge.'};
  const required=result.items?.some(item=>item.name==='reviewEvidence'&&item.status==='pass'&&item.baseReviews!==undefined);
  let reviewSettlement=null,settlementError=null;
  try{reviewSettlement=writeReviewSettlement(path.dirname(dir),result,reviewStatus,e.passedAt);}catch(error){settlementError=error.message;}
  if(required&&!reviewSettlement){fs.rmSync(file,{force:true});return {written:false,reason:settlementError??'required review settlement could not be saved and verified'};}
  fs.writeFileSync(tmp,JSON.stringify(e,null,1)+'\n',{mode:0o600});
  fs.renameSync(tmp,file);
  return {written:true,path:file,expiresAt:e.expiresAt,...(reviewSettlement?{reviewSettlement}:{})};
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
 for(const c of calls){
  if(c.head!=='ok')continue; // mergeDecision refuses it
  if(!c.sha)return {decision:'deny',reason:REASON('`--match-head-commit`が変数のため、merge-checkが合格したHEADと照合できない。確認済みの完全なSHAを直接書く')};
  const {repos,pr}=target(c.cw,command,options.env??process.env);
  const same=found.filter(({e})=>String(e.head).toLowerCase()===c.sha.toLowerCase());
  const bound=same.filter(({e})=>(pr===null||e.pr===pr)&&repos.every(r=>String(e.repo).toLowerCase()===r));
  const live=bound.filter(({e})=>{const t=Date.parse(e.expiresAt),p=Date.parse(e.passedAt);return Number.isFinite(t)&&Number.isFinite(p)&&p<=now+60000&&now<t;});
  if(live.length)continue;
  const detail=!dir?'作業directory（hookが読むのはsessionの作業directoryで、命令の中のcdは見ない）がGitのcheckoutの中に無く、merge-checkの合格の記録を読めない。mergeするrepositoryのcheckoutへcdしてから、merge-checkとmergeを別の命令で実行する'
   :bound.length?`HEAD ${c.sha}のmerge-checkの合格は期限（${bound.map(({e})=>e.expiresAt).join('、')}）を過ぎている`
   :same.length?`HEAD ${c.sha}のmerge-checkの合格は別のrepository・PR（${same.map(({e})=>`${e.repo}#${e.pr}`).join('、')}）のものである`
   :`HEAD ${c.sha}${pr!==null?`（PR ${repos[0]??''}#${pr}）`:''}について、合格したmerge-checkの記録が無い（未実行・不合格・引数の誤り、またはその後の失敗で失効した）`;
  return {decision:'deny',reason:REASON(detail)};
 }
 return null;
}
