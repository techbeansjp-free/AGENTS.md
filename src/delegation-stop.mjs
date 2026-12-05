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

/** The hook entry: reads the input, prints one block decision or nothing, and always exits 0. */
export async function runDelegationStopHook(stream,{write=s=>process.stdout.write(s),env=process.env,started=Date.now(),check}={}){
 try{
  // Read first: the Host never writes into a closed pipe.
  const raw=await readHookInput(stream,{timeoutMs:LATE_INPUT_WAIT_MS,maxBytes:MAX_STOP_INPUT,untilJson:true});
  if(switchedOff(env.ASC_DELEGATION_STOP))return;
  let input;try{input=JSON.parse(raw);}catch{return;}
  const decision=stopDecision(input,{env,check:check??stopCheck({started})});
  if(decision)write(`${JSON.stringify(decision)}\n`);
 }catch{/* fail open: the stop happens as without the hook */}
 finally{process.exitCode=0;}
}
