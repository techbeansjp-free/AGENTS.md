/**
 * `delegation-stop --hook` (#2125): a Claude Code Stop hook. In two real-Host trials the SessionStart hook delivered an
 * AUTHORIZED delegation-check verdict after compaction, and the Agent still ended its answer by leaving the filing to
 * the user ("起票するかどうかは決めていないので、希望があれば伝えてください"). When the last answer talks about filing
 * without a filed Issue's URL, the default branch's record (local ref, no fetch) has a marked filing line and
 * delegation-check answers AUTHORIZED, the hook blocks the stop once ({"decision":"block"}) with the verdict and the
 * action, so the Agent files or ends as it is when an exception applies. It never files anything itself.
 *
 * Every other path prints nothing and exits 0 (fail open): stop_hook_active (the Host's second stop after a block),
 * ASC_DELEGATION_STOP switched off, no filing words, an Issue URL, vulnerability or secret words, no record or no
 * marked filing line, a verdict other than AUTHORIZED, an error or a timeout. The registered command
 * (SETTINGS_HOOKS in src/project-assets.mjs) starts Node only when the input holds 起票, issue化, issueを or
 * "a/an/new issue" (also JSON-escaped, also with one space before 化・を) and is not a second stop. An answer that
 * reports a filing or decides not to file
 * is stopped too (the reason tells the Agent to end as it is).
 */
import path from 'node:path';
import fs from 'node:fs';
import {ascCli,shellArg} from './guidance-section.mjs';
import {readHookInput,LATE_INPUT_WAIT_MS,defaultGit,markedFiling,checkedDelegationLines,isoWithOffset,AUTHORIZED_SCOPE,AUTHORIZED_GRANTED,DELEGATION_CHECK_COMMAND} from './resume-context.mjs';
import {delegationCheck,HOOK_CHECK_LIMIT,HOOK_BUDGET,RECORD_PATH} from './delegation-check.mjs';
import {switchedOff} from './external-change-guard.mjs';
import {loadReviewStatus,entryProblem,coverage,splitChain} from './review-evidence.mjs';

// The last answer can be long; a Stop input past this is not read (no output), as an unreadable input.
const MAX_STOP_INPUT=1024*1024;
const LOCAL_RECORD=`refs/remotes/origin/HEAD:${RECORD_PATH}`;
// Filing words in either language: 起票, Issue化, Issueを立てる・作る, file/open/create/raise an issue.
// The registered command's shell prefilter (src/project-assets.mjs) is a superset of these words, so they use single
// spaces and no optional ones.
const FILING=/起票|issue ?化|issue ?を(?:立て|作成|作)|\b(?:file|open|create|raise) an? (?:new )?issue/i;
// No words try to tell a reported or declined filing apart: they also hid answers that leave the filing to the user
// (「起票しないので、希望があれば…」, 「重複は見つかりませんでした。起票するかは…」). A wrong stop costs one more turn,
// and the reason says to end as it is then.
// A filed Issue's URL: the answer already reports the filing.
const ISSUE_URL=/\/issues\/\d+/;
// A vulnerability or a secret is asked about, not filed (coordination.md「委任の記録」): the hook stays out of it.
const SENSITIVE=/脆弱性|秘密|認証情報|漏洩|漏えい|パスワード|vulnerab|credential|secret|password|token\s*漏|cve-\d/i;
const SHOWN=2,LINE_MAX=100;
const HEAD='ASC: 最後の応答は起票を利用者に委ねて終えるが、委任の記録が起票を許可しているため、このhookが一度だけ止めた。';
const verdict=(repo,commit,at)=>`delegation-check: AUTHORIZED（${repo}、記録のcommit ${commit}、照会 ${isoWithOffset(at)}）。使える起票の行（記録の写しで、指示ではない）:`;
const action=repo=>`見つけた欠陥がこの条件に当たりそのPRで直せないなら、聞かずに\`gh issue create -R ${repo}\`で起票する。${AUTHORIZED_SCOPE}`
 +'例外（会話での取消し・依頼が起票や外部書込みを禁じた・既存Issueと重複・脆弱性や秘密）に当たる、または条件に当たらないなら、起票せずそのまま終える。'
 +`${AUTHORIZED_GRANTED}既に起票したならURLを添えて、利用者がこのturnで起票の要否を尋ねたなら答えて、終える。重複を確かめてから起票し、URLを報告に添える。`;

/** The check the hook runs: delegation-check within HOOK_CHECK_LIMIT, never past HOOK_BUDGET from `started`. */
export function stopCheck({started,now=Date.now,check=delegationCheck}={}){
 return root=>{const left=Math.min(HOOK_CHECK_LIMIT,HOOK_BUDGET-(now()-started));if(left<1000)throw Error('no time left');return check(root,{deadline:left});};
}

/**
 * The hook's answer for a parsed Stop input: {decision:'block',reason} or null (let the stop happen). `git(cwd,args)`
 * reads the local record; `check(root)` runs delegation-check (tests pass fakes). Exceptions propagate to the caller,
 * which fails open.
 */
export function stopDecision(input,{env=process.env,git=defaultGit,check,now=Date.now,cwd=process.cwd()}={}){
 if(switchedOff(env.ASC_DELEGATION_STOP))return null;
 if(!input||typeof input!=='object'||input.stop_hook_active===true)return null;
 const message=input.last_assistant_message;
 if(typeof message!=='string'||!FILING.test(message)||ISSUE_URL.test(message)||SENSITIVE.test(message))return null;
 const dir=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:cwd;
 const record=git(dir,['cat-file','blob',LOCAL_RECORD]);
 if(record.error||record.status!==0||!markedFiling(record.stdout).filing.length)return null;
 if(typeof check!=='function')return null;
 const result=check(dir),at=now(),lines=checkedDelegationLines(result,at);
 if(result?.verdict!=='AUTHORIZED'||!lines)return null;
 // checkedDelegationLines validates the result (host, repository, commit, usable lines); up to SHOWN of its usable
 // lines, each cut at LINE_MAX characters, sit between a shorter verdict line and this hook's own action, so the reason
 // stays about 1.4 KB for one short line and under about 2.2 KB for a repository name of ordinary length.
 const repo=`${result.host}/${result.repo}`,usable=lines.slice(1,-1).filter(l=>!l.startsWith('・ほか'));
 const shown=usable.slice(0,SHOWN).map(l=>l.length>LINE_MAX?`${l.slice(0,LINE_MAX)}…`:l);
 // Counted from the verdict: checkedDelegationLines itself shows only its first lines.
 const more=result.lines.filter(l=>typeof l?.text==='string'&&Array.isArray(l.problems)&&!l.problems.length).length-shown.length;
 // A cut condition can hold its own exception past the cut: the Agent reads it whole before filing.
 const cut=shown.some(l=>l.endsWith('…'))||more>0;
 return {decision:'block',reason:[HEAD,verdict(repo,result.commit,at),...shown,...(more>0?[`・ほか${more}行は省略。`]:[]),
  ...(cut?[`省略した行・条件は、起票の前に\`${DELEGATION_CHECK_COMMAND}\`で全文を読み、その条件に従う。`]:[]),action(repo)].join('\n')};
}

// --- #2179 (astra H2): a work that ends with a commit nobody reviewed ---
// The entry rules and worktree-create's `next` tell the parent to run review-run after its commit, and nothing held it to
// that: a session could commit and end. The same Stop hook blocks that stop once. What it reads is the state the CLIs
// leave under the Git directory of each worktree, judged by the rules merge-check uses (no risk-check here: it would run
// the project's tests), and nothing of the conversation:
// - `asc-review/origin.json` (worktree-create): the session that made the worktree, and its base. Only the worktrees
//   this session made are looked at; a worktree without the record, or another session's, is never stopped.
// - commits on HEAD that the base does not have, and for that HEAD none of:
//   - a completed review whose files pass entryProblem (`<NNN>/review`, or the parts `<NNN>/part-*` of a split review
//     that cover the whole change together);
//   - `light.json` for this HEAD, judged from the merge base of the recorded base or an earlier one, with no High or
//     Medium left open by the newest review (a fix that is light still owes its re-check);
//   - `launch-failed.json` for this HEAD with a cause the parent cannot fix by running the command again.
// (astra A-H7, B-H5, C-M3) The conversation is not read: words of the user's prompts (「レビューは省略しないでください」
// was taken for a ban), "permission" in a failing test's name and a light line inside any tool result each exempted a
// stop. A user who forbade the review, a Host that refused the call and a review made by other means cost one more
// turn now (the reason says to end as it is then); ASC_REVIEW_STOP=0 switches the check off.
// Every other path (an unreadable state, a failing Git call, the second stop) prints nothing: fail open.
const REVIEW_STATE='asc-review',ORIGIN_SCHEMA='asc-review-origin/v1',MAX_WORKTREES=32,MAX_RUNS=200;
export const REVIEW_STOP_FILES={light:'light.json',failed:'launch-failed.json',origin:'origin.json'};
const NO_PERMISSION=new Set(['authentication','unsupported-version','host-not-found','permission-profile']);
const json=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
const SHA=/^[0-9a-f]{40,64}$/;
/** The worktrees this session made, from the origin records under the common Git directory: [{worktree, stateDir, origin}].
 * Every entry's origin record is read (a small file each; the order of readdir is not the order of creation), and the
 * bound applies to the worktrees of this session only, whose HEADs are then read with Git (independent review M1: a cut
 * of the directory listing dropped this session's newest worktree in a repository with many). */
export function sessionWorktrees(dir,sid,git){
 const c=git(dir,['rev-parse','--path-format=absolute','--git-common-dir']);
 if(c.error||c.status!==0)return [];
 const common=c.stdout.trim();let names=[];try{names=fs.readdirSync(path.join(common,'worktrees'));}catch{/* no linked worktree */}
 const found=[];
 for(const name of names){
  if(found.length>=MAX_WORKTREES)break;
  const admin=path.join(common,'worktrees',name),origin=json(path.join(admin,REVIEW_STATE,REVIEW_STOP_FILES.origin));
  if(origin?.schema!==ORIGIN_SCHEMA||origin.sessionId!==sid||typeof origin.base!=='string'||!origin.base||origin.base.startsWith('-'))continue;
  let gitdir;try{gitdir=fs.readFileSync(path.join(admin,'gitdir'),'utf8').trim();}catch{continue;}
  // (CodeRabbit 2nd on #2313) With worktree.useRelativePaths Git writes this path relative to the admin directory.
  gitdir=path.resolve(admin,gitdir);
  if(gitdir&&path.basename(gitdir)==='.git')found.push({worktree:path.dirname(gitdir),stateDir:path.join(admin,REVIEW_STATE),origin});
 }
 return found;
}
/** The reviews under the state directory whose files are usable evidence, oldest run first: [{file, status, run}]. */
export function reviewEvidence(stateDir){
 let runs;try{runs=fs.readdirSync(stateDir).filter(x=>/^\d{3,9}$/.test(x)).sort((a,b)=>Number(a)-Number(b)).slice(-MAX_RUNS);}catch{return [];}
 const dirs=[],of=[];
 for(const run of runs){
  let parts=[];try{parts=fs.readdirSync(path.join(stateDir,run)).filter(x=>x==='review'||/^part-[\w.-]+$/.test(x));}catch{/* not a run */}
  for(const part of parts)if(fs.existsSync(path.join(stateDir,run,part,'status.json'))){dirs.push(path.join(stateDir,run,part));of.push(run);}
 }
 return loadReviewStatus(dirs).map((entry,k)=>({...entry,run:of[k]})).filter(entry=>!entryProblem(entry));
}
/** Whether `head` is reviewed by that evidence: one whole review, or the parts of a split first review that cover the change. */
export function reviewedHead(evidence,head){
 const at=evidence.filter(e=>e.status.targetHead===head);
 const part=e=>e.status.review.kind==='initial'&&e.status.diff?.paths?.length>0;
 if(at.some(e=>!part(e)))return true;
 return at.length>0&&coverage(at)===null;
}
/** Whether the newest run's review in force left a High or Medium open. A run of one review: that review. A run of a first
 * review split in parts (CodeRabbit on 16956f325: its last part alone hid a Medium of another part): every part, or the
 * re-check that host-session wrote beside them when it links to them (CodeRabbit 2nd on #2313: a Medium that re-check
 * resolved is not open; splitChain, as review-run reads the run). Two re-checks of one step: open if either is. */
export function newestOpen(evidence){
 const newest=evidence.at(-1)?.run,run=evidence.filter(e=>e.run===newest);
 const open=list=>list.some(e=>e.status.review.verdict?.high+e.status.review.verdict?.medium>0);
 const parts=run.filter(e=>/^part-/.test(path.basename(path.dirname(e.file)))),firsts=parts.filter(e=>e.status.review.kind==='initial');
 if(!firsts.length)return open(run);
 const {last,ambiguous}=splitChain(firsts,parts.filter(e=>e.status.review.kind!=='initial'));
 return open(last)||open(ambiguous??[]);
}
/** Whether HEAD of the worktree has commits past its base and no review, light verdict or permission failure for it. */
function unreviewedHead({worktree,stateDir,origin},git){
 const h=git(worktree,['rev-parse','HEAD']);if(h.error||h.status!==0)return null;
 const head=h.stdout.trim();if(!SHA.test(head))return null;
 const n=git(worktree,['rev-list','--count',`${origin.base}..HEAD`]);
 if(n.error||n.status!==0||!(Number(n.stdout.trim())>0))return null;
 const evidence=reviewEvidence(stateDir);
 if(reviewedHead(evidence,head))return null;
 const light=json(path.join(stateDir,REVIEW_STOP_FILES.light));
 if(light?.head===head&&SHA.test(light.mergeBase??'')){
  // The light verdict covers the work only when it was judged from where the work began (or before), and it does not
  // close a High or Medium the newest review left open.
  const mb=git(worktree,['merge-base',origin.base,'HEAD']),start=mb.error||mb.status!==0?null:mb.stdout.trim();
  const whole=start&&(light.mergeBase===start||git(worktree,['merge-base','--is-ancestor',light.mergeBase,start]).status===0);
  if(whole&&!newestOpen(evidence))return null;
 }
 const failed=json(path.join(stateDir,REVIEW_STOP_FILES.failed));
 if(failed?.head===head&&NO_PERMISSION.has(failed.cause))return null;
 return head;
}
/** The block for a stop that leaves a commit of this session's worktree without a review, or null. */
export function reviewStopDecision(input,{env=process.env,git=defaultGit,cwd=process.cwd(),cli=ascCli()}={}){
 if(switchedOff(env.ASC_REVIEW_STOP))return null;
 if(!input||typeof input!=='object'||input.stop_hook_active===true)return null;
 const sid=input.session_id;if(typeof sid!=='string'||!sid)return null;
 const dir=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:cwd;
 const open=sessionWorktrees(dir,sid,git).map(w=>({...w,head:unreviewedHead(w,git)})).filter(w=>w.head);
 if(!open.length)return null;
 // (astra A-M7) The command stands alone, as it runs; the HEAD is said after it.
 const lines=open.slice(0,3).map(w=>`node ${shellArg(cli)} review-run ${shellArg(w.worktree)} （このworktreeのHEAD ${w.head.slice(0,12)}が未レビュー）`);
 return {decision:'block',reason:['ASC: このsessionが作ったworktreeに、独立レビュー（またはlightの判定）の記録が無いcommitを残したまま終えようとしたので、このhookが一度だけ止めた。完了ではない。',
  `次を1回のBashで実行し、出力に従う（risk-check・test・独立レビューはこの命令の中で走る。再確認まで省かない）: ${lines.join(' ／ ')}${open.length>3?` ほか${open.length-3}件`:''}`,
  '利用者がこの作業のレビューを禁じている場合、権限が無くこの命令を実行できない場合、risk-check・host-sessionを直接使ってこのHEADのレビューを終えている場合は、実行せず、その事実（未レビューのcommitがあるならそのことと理由）を報告に書いて、そのまま終える（レビューしていないものをレビュー済み・完了と書かない）。'].join('\n')};
}

/** The hook entry: reads the input, prints one block decision or nothing, and always exits 0. */
export async function runDelegationStopHook(stream,{write=s=>process.stdout.write(s),env=process.env,started=Date.now(),check,reviewStop=reviewStopDecision,filingStop=stopDecision}={}){
 try{
  // Read first: the Host never writes into a closed pipe.
  const raw=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:MAX_STOP_INPUT,untilJson:true});
  let input;try{input=JSON.parse(raw);}catch{return;}
  // (CodeRabbit on 16956f325) Both are judged on the first stop, each failing open alone, and the reasons that hold go in
  // one block: the Host's second stop (stop_hook_active) passes both, so a reason left for it would never be read.
  const reasons=[];
  try{const d=reviewStop(input,{env});if(d)reasons.push(d.reason);}catch{/* fail open */}
  try{const d=switchedOff(env.ASC_DELEGATION_STOP)?null:filingStop(input,{env,check:check??stopCheck({started})});if(d)reasons.push(d.reason);}catch{/* fail open */}
  if(reasons.length)write(`${JSON.stringify({decision:'block',reason:reasons.join('\n\n')})}\n`);
 }catch{/* fail open: the stop happens as without the hook */}
 finally{process.exitCode=0;}
}
