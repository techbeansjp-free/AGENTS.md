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
// leave under the Git directory of each worktree (no risk-check here: it would run the project's tests):
// - `asc-review/origin.json` (worktree-create): the session that made the worktree, and its base. Only the worktrees
//   this session made are looked at; a worktree without the record, or another session's, is never stopped.
// - commits on HEAD that the base does not have, and for that HEAD neither `light.json` (review-run's light verdict)
//   nor a completed review with a verdict (`<NNN>/review/status.json`).
// Not stopped, as told apart from a skipped review:
// - no permission: the launch failed for a cause the parent cannot fix by running it again (`launch-failed.json`: no
//   login, an unsupported version, no Host, a permission profile), or the Host refused the review-run call itself
//   (an error result of that Bash call that speaks of permission, in the transcript);
// - the user forbade it: ASC_REVIEW_STOP=0 (off, false, no), or one of the user's own prompts of this session says so in
//   plain words (REVIEW_FORBIDDEN; the prompts only, never the Agent's text or a tool result). A wording it misses costs
//   one more turn, and the reason says to end as it is then.
// - reviewed without review-run (a Host or a route that used `risk-check` and `host-session` directly): the transcript holds
//   risk-check's light line for that HEAD, or a host-session summary whose status.json is a completed review of it.
// Every other path (an unreadable state, a failing Git call, the second stop) prints nothing: fail open.
const REVIEW_STATE='asc-review',ORIGIN_SCHEMA='asc-review-origin/v1',MAX_WORKTREES=32,TRANSCRIPT_TAIL=4*1024*1024;
export const REVIEW_STOP_FILES={light:'light.json',failed:'launch-failed.json',origin:'origin.json'};
const NO_PERMISSION=new Set(['authentication','unsupported-version','host-not-found','permission-profile']);
const REVIEW_FORBIDDEN=/(?:独立)?レビュー(?:は|を|も)?(?:不要|しない|するな|しなくて|なし(?:で)?|いらない|要らない|省略|スキップ|行わない)|review-run(?:は|を|も)?(?:実行しない|使わない|不要|走らせない)|\b(?:no|skip(?: the)?|without(?: an?| the)?)(?: independent)? review\b|\bdo(?: not|n't) (?:run |start |do )?(?:an? |the )?(?:independent )?review\b/i;
const DENIED=/permission|not allowed|denied|requires approval|was blocked|許可されていない|拒否/i;
const json=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch{return null;}};
const SHA=/^[0-9a-f]{40,64}$/;
/** The worktrees this session made, from the origin records under the common Git directory: [{worktree, stateDir, origin}]. */
function sessionWorktrees(dir,sid,git){
 const c=git(dir,['rev-parse','--path-format=absolute','--git-common-dir']);
 if(c.error||c.status!==0)return [];
 const common=c.stdout.trim();let names=[];try{names=fs.readdirSync(path.join(common,'worktrees')).slice(0,MAX_WORKTREES);}catch{/* no linked worktree */}
 const found=[];
 for(const name of names){
  const admin=path.join(common,'worktrees',name),origin=json(path.join(admin,REVIEW_STATE,REVIEW_STOP_FILES.origin));
  if(origin?.schema!==ORIGIN_SCHEMA||origin.sessionId!==sid||typeof origin.base!=='string'||!origin.base||origin.base.startsWith('-'))continue;
  let gitdir;try{gitdir=fs.readFileSync(path.join(admin,'gitdir'),'utf8').trim();}catch{continue;}
  if(path.isAbsolute(gitdir)&&path.basename(gitdir)==='.git')found.push({worktree:path.dirname(gitdir),stateDir:path.join(admin,REVIEW_STATE),origin});
 }
 return found;
}
/** Whether HEAD of the worktree has commits past its base and no light verdict, completed review or permission failure for it. */
function unreviewedHead({worktree,stateDir,origin},git){
 const h=git(worktree,['rev-parse','HEAD']);if(h.error||h.status!==0)return null;
 const head=h.stdout.trim();if(!SHA.test(head))return null;
 const n=git(worktree,['rev-list','--count',`${origin.base}..HEAD`]);
 if(n.error||n.status!==0||!(Number(n.stdout.trim())>0))return null;
 if(json(path.join(stateDir,REVIEW_STOP_FILES.light))?.head===head)return null;
 const failed=json(path.join(stateDir,REVIEW_STOP_FILES.failed));
 if(failed?.head===head&&NO_PERMISSION.has(failed.cause))return null;
 let runs=[];try{runs=fs.readdirSync(stateDir).filter(x=>/^\d{3,}$/.test(x));}catch{/* no review yet */}
 for(const run of runs){
  const s=json(path.join(stateDir,run,'review','status.json'));
  if(s?.schema==='asc-host-session/v1'&&s.status==='completed'&&s.review?.verdict&&s.targetHead===head)return null;
 }
 return head;
}
/** What the session's transcript says against a stop: 'forbidden' (a prompt of the user), 'denied' (the Host refused the
 * review-run call), 'reviewed' (a review of `head` made without review-run: a `risk-check` line that says light for
 * it, or a host-session summary whose status.json is a completed review with a verdict for it), or null.
 * Reads at most the last TRANSCRIPT_TAIL bytes; any failure is null. */
export function transcriptExemption(file,head=null){
 if(typeof file!=='string'||!path.isAbsolute(file))return null;
 let text;
 try{
  const st=fs.statSync(file);if(!st.isFile())return null;
  const fd=fs.openSync(file,'r');
  try{const size=Math.min(st.size,TRANSCRIPT_TAIL),buffer=Buffer.alloc(size);fs.readSync(fd,buffer,0,size,st.size-size);text=buffer.toString('utf8');}finally{fs.closeSync(fd);}
 }catch{return null;}
 const calls=new Set();let denied=false,forbidden=false,reviewed=false;
 const elsewhere=shown=>{
  if(!head||reviewed)return;
  if(shown.includes(`ASC risk-check: path=light head=${head.slice(0,9)}`)){reviewed=true;return;}
  for(const m of shown.matchAll(/status=([^\s"\\]+status\.json)/g)){const st=json(m[1]);if(st?.schema==='asc-host-session/v1'&&st.status==='completed'&&st.review?.verdict&&st.targetHead===head){reviewed=true;return;}}
 };
 for(const line of text.split('\n')){
  if(!line)continue;let r;try{r=JSON.parse(line);}catch{continue;}
  const content=r?.message?.content;
  if(r?.type==='assistant'&&Array.isArray(content)){for(const c of content)if(c?.type==='tool_use'&&c.name==='Bash'&&/\breview-run\b/.test(String(c.input?.command??'')))calls.add(c.id);continue;}
  if(r?.type!=='user'||r.isSidechain)continue;
  if(Array.isArray(content)&&content.some(c=>c?.type==='tool_result')){
   for(const c of content){
    if(c?.type!=='tool_result')continue;
    const shown=typeof c.content==='string'?c.content:JSON.stringify(c.content??'');
    if(c.is_error===true){if(calls.has(c.tool_use_id)&&DENIED.test(shown))denied=true;}else elsewhere(shown);
   }
   continue;
  }
  if(r.isMeta||r.toolUseResult||r.isCompactSummary||r.isVisibleInTranscriptOnly||r.rowSource==='harness'||r.rowSource==='hook'||(r.origin&&r.origin.kind!=='human'))continue;
  const texts=typeof content==='string'?[content]:Array.isArray(content)?content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text):[];
  if(texts.some(t=>!t.trim().startsWith('<')&&REVIEW_FORBIDDEN.test(t)))forbidden=true;
 }
 return forbidden?'forbidden':denied?'denied':reviewed?'reviewed':null;
}
/** The block for a stop that leaves a commit of this session's worktree without a review, or null. */
export function reviewStopDecision(input,{env=process.env,git=defaultGit,cwd=process.cwd(),cli=ascCli()}={}){
 if(switchedOff(env.ASC_REVIEW_STOP))return null;
 if(!input||typeof input!=='object'||input.stop_hook_active===true)return null;
 const sid=input.session_id;if(typeof sid!=='string'||!sid)return null;
 const dir=typeof input.cwd==='string'&&path.isAbsolute(input.cwd)?input.cwd:cwd;
 const open=[];
 for(const w of sessionWorktrees(dir,sid,git).map(w=>({...w,head:unreviewedHead(w,git)})).filter(w=>w.head)){
  const exempt=transcriptExemption(input.transcript_path,w.head);
  if(exempt==='forbidden'||exempt==='denied')return null;
  if(exempt!=='reviewed')open.push(w);
 }
 if(!open.length)return null;
 const lines=open.slice(0,3).map(w=>`node ${shellArg(cli)} review-run ${shellArg(w.worktree)} --base ${shellArg(w.origin.base)}（HEAD ${w.head.slice(0,12)}）`);
 return {decision:'block',reason:['ASC: このsessionが作ったworktreeに、独立レビュー（またはlightの判定）の記録が無いcommitを残したまま終えようとしたので、このhookが一度だけ止めた。完了ではない。',
  `次を1回のBashで実行し、出力に従う（risk-check・test・独立レビューはこの命令の中で走る。再確認まで省かない）: ${lines.join(' ／ ')}${open.length>3?` ほか${open.length-3}件`:''}`,
  '利用者がこの作業のレビューを禁じている場合と、権限が無くこの命令を実行できない場合は、実行せず、未レビューのcommitがあることとその理由を報告に書いて、そのまま終える（レビュー済み・完了と書かない）。'].join('\n')};
}

/** The hook entry: reads the input, prints one block decision or nothing, and always exits 0. */
export async function runDelegationStopHook(stream,{write=s=>process.stdout.write(s),env=process.env,started=Date.now(),check,reviewStop=reviewStopDecision}={}){
 try{
  // Read first: the Host never writes into a closed pipe.
  const raw=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:MAX_STOP_INPUT,untilJson:true});
  let input;try{input=JSON.parse(raw);}catch{return;}
  // One block per stop: the unreviewed commit first (it reads local files only), then the filing left to the user.
  let decision=null;
  try{decision=reviewStop(input,{env});}catch{decision=null;}
  if(!decision&&!switchedOff(env.ASC_DELEGATION_STOP))decision=stopDecision(input,{env,check:check??stopCheck({started})});
  if(decision)write(`${JSON.stringify(decision)}\n`);
 }catch{/* fail open: the stop happens as without the hook */}
 finally{process.exitCode=0;}
}
