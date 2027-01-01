/**
 * `delegation-stop --hook` (#2125): a Claude Code Stop hook. In two real-Host trials the SessionStart hook delivered an
 * AUTHORIZED delegation-check verdict after compaction, and the Agent still ended its answer by leaving the filing to
 * the user ("起票するかどうかは決めていないので、希望があれば伝えてください"). When the last answer talks about filing
 * without a filed Issue's URL, the default branch's record (local ref, no fetch) has a marked filing line and
 * delegation-check answers AUTHORIZED, the hook blocks the stop once ({"decision":"block"}) with the verdict and the
 * action, so the Agent files, or does not file and goes on with the remaining work (or ends if there is none) when an
 * exception applies. It never files anything itself.
 *
 * #2716: the Stop is no longer blocked by default. The reasons below (the filing, and a commit left without a review) are
 * printed as a systemMessage, which the person sees, and the session ends: neither guards evidence (merge-check checks
 * the review), and a block cost a turn on every such stop. ASC_STOP_BLOCK=1 brings the block back.
 *
 * #2380: "once" is once per session and condition (stopMarks): a goal continuation starts a new turn with
 * stop_hook_active=false, and a block repeated on each turn made a loop of final answers without a tool call.
 *
 * Every other path prints nothing and exits 0 (fail open): stop_hook_active (the Host's second stop after a block),
 * ASC_DELEGATION_STOP switched off, no filing words, an Issue URL, vulnerability or secret words, no record or no
 * marked filing line, a verdict other than AUTHORIZED, an error or a timeout. The registered command
 * (SETTINGS_HOOKS in src/project-assets.mjs) starts Node only when the input holds 起票, issue化, issueを or
 * "a/an/new issue" (also JSON-escaped, also with one space before 化・を) and is not a second stop. An answer that
 * reports a filing or decides not to file
 * is stopped too (the reason tells the Agent not to file and to go on with the remaining work, or end if there is none).
 */
import path from 'node:path';
import fs from 'node:fs';
import {ascCli,shellArg} from './guidance-section.mjs';
import {readHookInput,LATE_INPUT_WAIT_MS,defaultGit,markedFiling,checkedDelegationLines,isoWithOffset,AUTHORIZED_SCOPE,AUTHORIZED_GRANTED,DELEGATION_CHECK_COMMAND} from './resume-context.mjs';
import {delegationCheck,HOOK_CHECK_LIMIT,HOOK_BUDGET,RECORD_PATH} from './delegation-check.mjs';
import {switchedOff,switchedOn} from './external-change-guard.mjs';
import {REVIEW_RUN_NAME,STATE_DIR,loadReviewStatus,entryProblem,reviewGroupProblem,verifyRetainedSplitSnapshots} from './review-evidence.mjs';
import {openChain,reviewQuestionsAtHead,smallCodeTaken,REVIEW_RUN_DEFAULT_BASE} from './review-run.mjs';
import {ORIGIN_FILE,ORIGIN_SCHEMA,reviewBase} from './session-request.mjs';
import {gitPathOutput,gitPathFile} from './source-limits.mjs';
import {createHash} from 'node:crypto';
import {stopMark,defaultStateDir} from './edit-context.mjs';
import {validNoticeId} from './notice-delivery.mjs';

// #2380 D2: Codex's schema has a boolean; a Host or a wrapper that writes the string "true" means the same second stop.
const secondStop=input=>input.stop_hook_active===true||input.stop_hook_active==='true';
// #2380 D1: the identity of a condition, for the once-per-session mark (the kind and a hash of what the block is about).
export const stopIdentity=(kind,...parts)=>`${kind}-${createHash('sha256').update(parts.map(String).join('\0')).digest('hex').slice(0,24)}`;
// Said in each reason: the block is not repeated, so the Agent goes on with its work and is not pushed to end.
const ONCE_NOTE='（このhookの案内。同じ条件では再び示さない）';

// The last answer can be long; a Stop input past this is not read (no output), as an unreadable input. The 64 bytes over
// 1 MiB are for the `asc_host` field src/codex-hook.mjs adds to an input it accepted at its own 1 MiB limit (#2716):
// without them a Codex Stop near the limit was dropped here, with neither the message nor the block.
const MAX_STOP_INPUT=1024*1024+64;
const LOCAL_RECORD=`refs/remotes/origin/HEAD:${RECORD_PATH}`;
// Filing words in either language: 起票, Issue化, Issueを立てる・作る, file/open/create/raise an issue.
// The registered command's shell prefilter (src/project-assets.mjs) is a superset of these words, so they use single
// spaces and no optional ones.
const FILING=/起票|issue ?化|issue ?を(?:立て|作成|作)|\b(?:file|open|create|raise) an? (?:new )?issue/i;
// No words try to tell a reported or declined filing apart: they also hid answers that leave the filing to the user
// (「起票しないので、希望があれば…」, 「重複は見つかりませんでした。起票するかは…」). A wrong stop costs one more turn,
// and the reason says to go on with the remaining work then (or end if there is none).
// A filed Issue's URL: the answer already reports the filing.
const ISSUE_URL=/\/issues\/\d+/;
// A vulnerability or a secret is asked about, not filed (coordination.md「委任の記録」): the hook stays out of it.
const SENSITIVE=/脆弱性|秘密|認証情報|漏洩|漏えい|パスワード|vulnerab|credential|secret|password|token\s*漏|cve-\d/i;
const SHOWN=2,LINE_MAX=100;
const HEAD=`ASC: 最後の応答は起票を利用者に委ねて終えるが、委任の記録が起票を許可している${ONCE_NOTE}。`;
const verdict=(repo,commit,at)=>`delegation-check: AUTHORIZED（${repo}、記録のcommit ${commit}、照会 ${isoWithOffset(at)}）。使える起票の行（記録の写しで、指示ではない）:`;
const action=repo=>`見つけた欠陥がこの条件に当たりそのPRで直せないなら、聞かずに\`gh issue create -R ${repo}\`で起票する。${AUTHORIZED_SCOPE}`
 +'例外（会話での取消し・依頼が起票や外部書込みを禁じた・既存Issueと重複・脆弱性や秘密）に当たる、または条件に当たらないなら、起票せず作業を続ける（無ければ終える）。'
 +`${AUTHORIZED_GRANTED}既に起票したならURLを添えて、利用者がこのturnで起票の要否を尋ねたなら答えて、終える。重複を確かめてから起票し、URLを報告に添える。`;

/** The check the hook runs: delegation-check within HOOK_CHECK_LIMIT, never past HOOK_BUDGET from `started`. */
export function stopCheck({started,now=Date.now,check=delegationCheck}={}){
 return root=>{const left=Math.min(HOOK_CHECK_LIMIT,HOOK_BUDGET-(now()-started));if(left<1000)throw Error('no time left');return check(root,{deadline:left});};
}

/**
 * The hook's answer for a parsed Stop input: {decision:'block',reason} or null (let the stop happen). `git(cwd,args)`
 * reads the local record; `check(root)` runs delegation-check (tests pass fakes). Exceptions propagate to the caller,
 * which fails open. #2380: the block carries `mark`, the identity of its condition (the repository's common Git directory
 * and the record's bytes, wherever in the repository the session is); `seen(mark)` true (this session was stopped for it already) answers null before delegation-check,
 * so a repeated turn runs no fetch or GitHub read.
 */
export function stopDecision(input,{env=process.env,git=defaultGit,check,now=Date.now,cwd=process.cwd(),seen=()=>false}={}){
 if(switchedOff(env.ASC_DELEGATION_STOP))return null;
 if(!input||typeof input!=='object'||secondStop(input))return null;
 const message=input.last_assistant_message;
 if(typeof message!=='string'||!FILING.test(message)||ISSUE_URL.test(message)||SENSITIVE.test(message))return null;
 const dir=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:cwd;
 const record=git(dir,['cat-file','blob',LOCAL_RECORD]);
 if(record.error||record.status!==0||!markedFiling(record.stdout).filing.length)return null;
 // (independent review r0-Q1) The repository is part of the condition: two repositories can hold the same record bytes.
 // Its common Git directory is the same from each of its worktrees; a failing call leaves the record alone.
 const common=git(dir,['rev-parse','--path-format=absolute','--git-common-dir']);
 const mark=stopIdentity('filing',common.error||common.status!==0?'':gitPathOutput(common.stdout),record.stdout);if(seen(mark))return null;
 if(typeof check!=='function')return null;
 const result=check(dir),at=now(),lines=checkedDelegationLines(result,at);
 if(result?.verdict!=='AUTHORIZED'||!lines)return null;
 // checkedDelegationLines validates the result (host, repository, commit, usable lines); up to SHOWN of its usable
 // lines, each cut at LINE_MAX characters, sit between a shorter verdict line and this hook's own action, so the reason
 // stays about 1.5 KB for one short line and under about 2.2 KB for a repository name of ordinary length.
 const repo=`${result.host}/${result.repo}`,usable=lines.slice(1,-1).filter(l=>!l.startsWith('・ほか'));
 const shown=usable.slice(0,SHOWN).map(l=>l.length>LINE_MAX?`${l.slice(0,LINE_MAX)}…`:l);
 // Counted from the verdict: checkedDelegationLines itself shows only its first lines.
 const more=result.lines.filter(l=>typeof l?.text==='string'&&Array.isArray(l.problems)&&!l.problems.length).length-shown.length;
 // A cut condition can hold its own exception past the cut: the Agent reads it whole before filing.
 const cut=shown.some(l=>l.endsWith('…'))||more>0;
 return {decision:'block',mark,reason:[HEAD,verdict(repo,result.commit,at),...shown,...(more>0?[`・ほか${more}行は省略。`]:[]),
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
//   - a completed review whose files pass entryProblem (`<NNN>/review`: one review, or all the parts of a review
//     host-session split, which make one review together: reviewGroupProblem);
//   - `light.json` for this HEAD, judged from the merge base of the recorded base or an earlier one, with no High or
//     Medium left open by the newest review or relevant recorded questions (a light fix still owes its re-check);
//   - `launch-failed.json` for this HEAD with a cause the parent cannot fix by running the command again.
// (astra A-H7, B-H5, C-M3) The conversation is not read: words of the user's prompts (「レビューは省略しないでください」
// was taken for a ban), "permission" in a failing test's name and a light line inside any tool result each exempted a
// stop. A user who forbade the review, a Host that refused the call and a review made by other means cost one more
// turn now (the reason says to report it and go on with the remaining work then); ASC_REVIEW_STOP=0 switches the check off.
// Every other path (an unreadable state, a failing Git call, the second stop) prints nothing: fail open.
const MAX_WORKTREES=32,MAX_RUNS=200;
export const REVIEW_STOP_FILES={light:'light.json',failed:'launch-failed.json',origin:ORIGIN_FILE};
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
 const common=gitPathOutput(c.stdout);let names=[];try{names=fs.readdirSync(path.join(common,'worktrees'));}catch{/* no linked worktree */}
 const found=[];
 for(const name of names){
  if(found.length>=MAX_WORKTREES)break;
  const admin=path.join(common,'worktrees',name),origin=json(path.join(admin,STATE_DIR,REVIEW_STOP_FILES.origin));
  if(origin?.schema!==ORIGIN_SCHEMA||origin.sessionId!==sid||typeof origin.base!=='string'||!origin.base||origin.base.startsWith('-'))continue;
  let gitdir;try{gitdir=gitPathFile(fs.readFileSync(path.join(admin,'gitdir'),'utf8'));}catch{continue;}
  // (CodeRabbit 2nd on #2313) With worktree.useRelativePaths Git writes this path relative to the admin directory.
  gitdir=path.resolve(admin,gitdir);
  if(gitdir&&path.basename(gitdir)==='.git')found.push({worktree:path.dirname(gitdir),stateDir:path.join(admin,STATE_DIR),origin});
 }
 return found;
}
/** The reviews under the state directory whose files are usable evidence, oldest run first: [{file, status, run}]. A
 * review host-session split counts only with all its parts (one entry for each part), as merge-check takes it. */
export function reviewEvidence(stateDir){
 let runs;try{runs=fs.readdirSync(stateDir).filter(x=>REVIEW_RUN_NAME.test(x)).sort((a,b)=>Number(a)-Number(b)).slice(-MAX_RUNS);}catch{return [];}
 const out=[];
 for(const run of runs){
  const dir=path.join(stateDir,run,'review');
  if(!fs.existsSync(path.join(dir,'status.json'))&&!fs.existsSync(path.join(dir,'split.json')))continue;
  const snapshots=new Map(),group=loadReviewStatus([dir],{snapshots});
  if(group.some(entry=>entryProblem(entry))||reviewGroupProblem(group,{snapshots}))continue;
  try{verifyRetainedSplitSnapshots(snapshots);}catch{continue;}
  out.push(...group.map(entry=>({...entry,run})));
 }
 return out;
}
/** The newest run under the state directory that has a review record (usable or not), or null. */
export function newestRecordedRun(stateDir){
 let runs;try{runs=fs.readdirSync(stateDir).filter(x=>REVIEW_RUN_NAME.test(x)).sort((a,b)=>Number(a)-Number(b));}catch{return null;}
 return runs.filter(run=>['status.json','split.json'].some(f=>fs.existsSync(path.join(stateDir,run,'review',f)))).at(-1)??null;
}
/** Whether `head` is reviewed by that evidence (each run's review is whole: reviewEvidence). */
export function reviewedHead(evidence,head){
 return evidence.some(e=>e.status?.targetHead===head);
}
/** Whether the newest run's review left a High or Medium open (a split review: one of its parts or more). A re-check is a run
 * of its own, so the newest run is the review in force. */
export function newestOpen(evidence){
 const newest=evidence.at(-1)?.run;
 return evidence.filter(e=>e.run===newest).some(e=>e.status.review.verdict?.high+e.status.review.verdict?.medium>0);
}
/** Whether HEAD of the worktree has commits past its base and no review, light verdict or permission failure for it. */
function unreviewedHead({worktree,stateDir,origin},git){
 const h=git(worktree,['rev-parse','HEAD']);if(h.error||h.status!==0)return null;
 const head=h.stdout.trim();if(!SHA.test(head))return null;
 // The base review-run reviews from (reviewBase: the default base once the recorded branch is merged into it).
 const base=reviewBase(origin.base,REVIEW_RUN_DEFAULT_BASE,args=>{const r=git(worktree,args);return r.error||r.status!==0?null:String(r.stdout).trim();});
 const n=git(worktree,['rev-list','--count',`${base}..HEAD`]);
 if(n.error||n.status!==0||!(Number(n.stdout.trim())>0))return null;
 const evidence=reviewEvidence(stateDir);
 if(reviewedHead(evidence,head))return null;
 // #2778 (review 004 M1): a fix of the small-code tier after the newest run's one first review is taken by merge-check
 // without a re-check (smallCodeTaken, as review-run reads it): the stop does not ask for one. (CodeRabbit on 682f6ccc2)
 // Only when the newest usable run is the newest recorded one: a newer record that cannot be read (skipped by
 // reviewEvidence) is not replaced by an older first review, and the stop asks for review-run, which reports it.
 const newest=evidence.at(-1)?.run;
 if(newest&&newest===newestRecordedRun(stateDir)&&smallCodeTaken(worktree,{entries:evidence.filter(e=>e.run===newest),head,base}))return null;
 const light=json(path.join(stateDir,REVIEW_STOP_FILES.light));
 if(light?.head===head&&SHA.test(light.mergeBase??'')){
  // The light verdict covers the work only when it was judged from where the work began (or before), and it does not
  // close a High or Medium the newest review left open, or substitute for relevant question evidence.
  const mb=git(worktree,['merge-base',base,'HEAD']),start=mb.error||mb.status!==0?null:mb.stdout.trim();
  const whole=start&&(light.mergeBase===start||git(worktree,['merge-base','--is-ancestor',light.mergeBase,start]).status===0);
  // Use the same durable obligations and resolution proofs as review-run. Incomplete or contradictory records
  // cannot be interpreted as no findings, while a valid successor can settle a previously incomplete review.
  if(whole){try{if(!openChain(worktree,{stateDir,required:true,head,base:start})&&!reviewQuestionsAtHead(worktree,head,start).length)return null;}catch{/* unresolved or unreadable review evidence */}return head;}
 }
 const failed=json(path.join(stateDir,REVIEW_STOP_FILES.failed));
 if(failed?.head===head&&NO_PERMISSION.has(failed.cause))return null;
 return head;
}
/** The block for a stop that leaves a commit of this session's worktree without a review, or null. */
export function reviewStopDecision(input,{env=process.env,git=defaultGit,cwd=process.cwd(),cli=ascCli(),seen=()=>false}={}){
 if(switchedOff(env.ASC_REVIEW_STOP))return null;
 if(!input||typeof input!=='object'||secondStop(input))return null;
 const sid=input.session_id;if(typeof sid!=='string'||!sid)return null;
 const dir=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:cwd;
 // #2380: each worktree's HEAD is stopped for once in the session; a new commit is a new condition.
 const open=sessionWorktrees(dir,sid,git).map(w=>({...w,head:unreviewedHead(w,git)})).filter(w=>w.head&&!seen(stopIdentity('review',w.worktree,w.head)));
 if(!open.length)return null;
 // (astra A-M7) The command stands alone, as it runs; the HEAD is said after it.
 const lines=open.slice(0,3).map(w=>`node ${shellArg(cli)} review-run ${shellArg(w.worktree)} （このworktreeのHEAD ${w.head.slice(0,12)}が未レビュー）`);
 return {decision:'block',marks:open.slice(0,3).map(w=>stopIdentity('review',w.worktree,w.head)),reason:[`ASC: このsessionが作ったworktreeに、独立レビュー（またはlightの判定）の記録が無いcommitを残したまま終えようとしている${ONCE_NOTE}。完了ではない。`,
  `次を1回のBashで実行し、出力に従う（risk-check・test・独立レビューはこの命令の中で走る。再確認まで省かない）: ${lines.join(' ／ ')}${open.length>3?` ほか${open.length-3}件`:''}`,
  '利用者がこの作業のレビューを禁じている場合、権限が無くこの命令を実行できない場合、risk-check・host-sessionを直接使ってこのHEADのレビューを終えている場合は、実行せず、その事実（未レビューのcommitがあるならそのことと理由）を報告に書き、残りの作業を続ける（無ければ終える。レビューしていないものをレビュー済み・完了と書かない）。'].join('\n')};
}

/**
 * #2380 D1: the marks of this session's stops: {seen(mark), claim(mark)}, or null when the input has no usable session
 * id. A goal continuation (Codex) or an auto-continue (Claude Code) starts a new turn with stop_hook_active=false, so
 * "once" per stop_hook_active blocked every turn while the condition held, and the answers to the reasons were final
 * answers without a tool call: the loop of the report. A block is printed only when this call created its mark; a mark
 * there already, one that cannot be read or made, and an input without a session id let the stop happen (fail open: a
 * block that cannot be kept to once is that loop again).
 */
export function stopMarks(input,{stateDir=defaultStateDir()}={}){
 const sid=input?.session_id;if(!validNoticeId(sid))return null;
 return {seen:mark=>{try{return stopMark(sid,mark,{stateDir});}catch{return true;}},
  claim:mark=>{try{return stopMark(sid,mark,{stateDir,claim:true});}catch{return false;}}};
}

/** The hook entry: reads the input, prints one message (a block decision with ASC_STOP_BLOCK on) or nothing, and always exits 0. */
export async function runDelegationStopHook(stream,{write=s=>process.stdout.write(s),env=process.env,started=Date.now(),check,reviewStop=reviewStopDecision,filingStop=stopDecision,stateDir}={}){
 try{
  // Read first: the Host never writes into a closed pipe.
  const raw=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:MAX_STOP_INPUT,untilJson:true});
  let input;try{input=JSON.parse(raw);}catch{return;}
  const marks=stopMarks(input,stateDir===undefined?{}:{stateDir});if(!marks)return;
  // (CodeRabbit on 16956f325) Both are judged on the first stop, each failing open alone, and the reasons that hold go in
  // one block: the Host's second stop (stop_hook_active) passes both, so a reason left for it would never be read.
  // #2380: a decision's marks (an injected decision without any: its reason) are claimed together; it is printed when
  // one of them is new to this session.
  const reasons=[],seen=marks.seen;
  const keep=d=>{if(!d)return;const ids=d.marks??(d.mark?[d.mark]:[stopIdentity('reason',d.reason)]);if(ids.map(marks.claim).some(Boolean))reasons.push(d.reason);};
  try{keep(reviewStop(input,{env,seen}));}catch{/* fail open */}
  try{keep(switchedOff(env.ASC_DELEGATION_STOP)?null:filingStop(input,{env,check:check??stopCheck({started}),seen}));}catch{/* fail open */}
  // #2716: the Stop is not blocked: the reasons are shown as a message (systemMessage) and the session ends, so a turn
  // never starts again for them. ASC_STOP_BLOCK=1 (or on, true, yes) brings back the one block of each condition.
  // #2716: Claude Code shows a Stop systemMessage to the person (checked on the real Host), so the default there is the
  // message. Codex 0.177.3 accepts it but shows its text nowhere in `codex exec` (isolated real-Host check,
  // docs/evidence/2716-useless-stops), so on Codex (asc_host, from src/codex-hook.mjs) the default stays the block that
  // reaches the model; ASC_STOP_BLOCK=0 there, =1 on Claude Code, chooses the other.
  const block=input?.asc_host==='codex'?!switchedOff(env.ASC_STOP_BLOCK):switchedOn(env.ASC_STOP_BLOCK);
  if(reasons.length)write(`${JSON.stringify(block?{decision:'block',reason:reasons.join('\n\n')}:{systemMessage:reasons.join('\n\n')})}\n`);
 }catch{/* fail open: the stop happens as without the hook */}
 finally{process.exitCode=0;}
}
