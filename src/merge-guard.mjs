/** The PreToolUse hook at the moment of a merge (`gh pr merge` in a Bash command). Reads the command text and checks
 * a leading literal cd directory for a conditional HEAD assignment (no Git, no network).
 * - Without `--match-head-commit <full commit ID>` it refuses (deny): the reason says how to re-run it bound to the
 *   checked HEAD, so the Agent goes on at once.
 * - Command substitutions can return an empty value. Only a 40- or 64-digit SHA or a checked variable is accepted (#2719: a
 *   variable the text fixes to a SHA, H=<sha>; … $H, is read as that SHA: src/literal-vars.mjs). The variable
 *   must stop the shell if unset or empty (`${HEAD:?}`) and requires a command without remote reads. `--disable-auto` is not a merge.
 * - #2314: a bound merge without the evidence of a passed merge-check is refused after this (src/merge-evidence.mjs),
 *   and so is a variable HEAD (`${HEAD:?}`), which that check cannot compare.
 * - With `--admin` it asks (the owner confirms the bypass of branch protection; the ASC procedure never adds it).
 * - Every other `gh pr merge` (and the asked one) gets the merge sections of skills/asc/references/merge-grant.md as
 *   additionalContext, each time: the rules arrive when they are needed. A refused call gets only the reason (it does
 *   not run; its corrected command gets the sections).
 * - #2536: the GraphQL enqueuePullRequest through `gh api` (merge queue) gets the same evidence check (queueCalls below);
 *   a graphql call whose query cannot be read from the text is refused.
 * ASC_MERGE_GUARD=0 (or off, false, no) turns all of it off. Not read: an alias or shell function, a script file and a
 * command built at run time (`$(…)` naming gh itself). A command, program or subcommand that the text fixes in a variable
 * (#2739, #2766: C="gh pr merge 12"; eval "$C" / $C; G=gh; S=pr; $G $S merge 12) is read with the value
 * (src/literal-vars.mjs); sh -c and eval code named by a value the text does not fix is code not read (valueText).
 * - #2663: `gh api` calls to the REST merge route, mergePullRequest and enablePullRequestAutoMerge, and the gh calls that
 *   force or write a default branch's ref or delete the repository, are refused by ghWriteDecision below (the table of
 *   src/gh-api-write.mjs, shared with the exec-time shim).
 * The same reading gives two more moments their rules, as additionalContext only (never a refusal). Without a decision,
 * a PreToolUse hook's context reaches the model with the result of the call, so these serve what follows the call (the
 * PR body, the review's result and a re-launch), not a check before it:
 * - writing a PR (`gh pr create|new`, not --dry-run), each time: the record of a submission and the check of the
 *   completion criteria (closing keywords). `gh pr ready` gets nothing (the record came with create; the rule on
 *   undrafting stays in the entry). ASC_SUBMIT_GUIDANCE=0 turns it off.
 * - starting a separate session with the ASC CLI's `host-session` and naming its model (`--model`): the reviewer model
 *   paragraph, once per session. A plain launch gets nothing (#2179: the request's points come with risk-check's
 *   `review`, the routes with a failed launch). ASC_REVIEW_GUIDANCE=0 turns it off.
 * - recording a subagent's review (`host-session claude-subagent --complete <dir>`) of an initial review whose diff
 *   changes authorization, each time: the authorization remediation rules (#2217; also off with ASC_REVIEW_GUIDANCE=0). */
import {lex,expansionsIn,ascCommandAt,QUOTED,printsOnly,printData,unquoted,dialectIn,dialectHolds} from './bash-writes.mjs';
import {commands,commandReadings,launchReadings,innerCode,ownCode,INNER_DEPTH,switchedOff,holds,ghMayMerge,ghOperationEnd,itemReadings,isXargs,envSplitCode,runnerCode} from './external-change-guard.mjs';
import {guidanceOf,IMPLEMENTATION} from './guidance-section.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {reviewChangesAuthorization,authorizationRemediationText} from './authz-guidance.mjs';
import {ruleText} from './rule-delivery.mjs';
import {entryOutput,actionRules} from './action-rules.mjs';
import {validNoticeContext} from './notice-delivery.mjs';
import {guided,howOf} from './write-guidance.mjs';
import {VALUE_OPTION,API_VALUE,ENQUEUE,GRAPHQL,apiWords,fieldOf,ghWriteShape,graphqlTokens,WRITE_ROWS,WRITE_KINDS as WRITE_KIND} from './gh-api-write.mjs';
// #2671: a query read from a file (-F query=@<path>) is read as gh will send it, and xargs in replace mode is read.
import {queryFromFiles,xargsFilled} from './gh-api-write.mjs';
import {queryFileReader} from './gh-query-file.mjs';
import {commandEnds,literalVariants,PARAMETERS,valueText} from './literal-vars.mjs';

export const REVIEW='skills/asc/references/review.md';
export const GRANT='skills/asc/references/merge-grant.md';
// Both sections are given whole (each under GUIDANCE_MAX_BYTES, held by a test).
export const MERGE_SECTIONS=[
 {id:'merge-precheck',heading:'許可されたmergeの直前',file:GRANT},
 {id:'merge-run',heading:'許可されたmergeの実行',file:GRANT},
];
// #2295: whether a text holds a word of first and, after its first one, a word of then (as /first[\s\S]*then/ finds, in time
// linear in the text: that form tries every start of first and took 17 s on 120 KB of `gh `). then needs the g flag.
const after=(first,then)=>s=>{const m=first.exec(s);if(!m)return false;then.lastIndex=m.index+m[0].length;return then.test(s);};
// A Bash command without both words cannot hold `gh pr merge` (checked before lexing). #2295: the lexed words decide; a
// quote or a backslash may join one (g'h', me\rge, "gh", $'gh', a line continuation), so such a text is lexed (mayHold, the
// same test as src/external-change-guard.mjs).
const GH_MERGE=after(/\bgh\b/,/\bmerge\b/g);
// #2640 (step 2): gh with xargs, find, fd, parallel, env or an expansion may be gh pr merge without the words in the text
// (cat f | xargs gh, gh pr $SUB 1, fd x -X gh)
// #2709: gh with a glob or a brace in the text may be a call whose operation the shell chooses (gh pr merg[e] 12): read
// by each gh guard (ghGlobbed)
const GLOB_HINT={test:s=>/\bgh\b/.test(s)&&/[*?[{]/.test(s)};
// #2709: a program name that the shell changes ({gh,} pr merge 12, g[h] …, $G …) with the words of the call in the text
const PROGRAM_HINT=clue=>({test:s=>/[*?[{$`~=]/.test(s)&&clue.test(s)}),MERGE_PROGRAM=PROGRAM_HINT(/\b(?:pr|merg)/);
const HINT={test:s=>GH_MERGE(s)||QUOTED.test(s)||GLOB_HINT.test(s)||MERGE_PROGRAM.test(s)||/\bgh\b/.test(s)&&/[$`]|\b(?:xargs|find|fd|fdfind|parallel|sem|env_parallel|env)\b/.test(s)};
const GH=/\bgh\b/,MERGE=/\bmerge\b/;
const OFF=/^(?:0|off|false|no)$/i;
const FULL_ID=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
// gh options that take the next word before or after the subcommands (written in src/gh-api-write.mjs).
export {VALUE_OPTION};
const base=v=>v.split('/').at(-1);
const headOf=(value,token,live,source)=>{
 if(value===undefined||value==='')return 'missing';
 if(token?.expand){
  if(live)return 'live';
  if(!/^\$\{[A-Za-z_]\w*:\?\}$/.test(value))return 'invalid';
  // Quote removal can make a literal (e.g. "\${HEAD:?}" or "$""{HEAD:?}") look like an expansion.
  if(source!==undefined){
   const end=source[token.adjacent-1]==='"'?token.adjacent-1:token.adjacent;
   const start=end-value.length;
   if(source.slice(start,end)!==value||source[start-1]==='\\')return 'invalid';
  }
  return 'ok';
 }
 return FULL_ID.test(value)?'ok':'invalid';
};

// Also identify help and --disable-auto as forms of gh pr merge, never as remote reads.
function mergeFlags(cw){
 if(!cw.length||base(cw[0])!=='gh')return null;
 const pos=[],flags=[];
 // The value of a value-taking option is skipped, so `-t -h` is a subject, not help.
 for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])){i++;continue;}(cw[i].startsWith('-')?flags:pos).push(cw[i]);}
 return pos[0]==='pr'&&pos[1]==='merge'?flags:null;
}

// {admin, head: 'missing'|'invalid'|'live'|'ok'} or null (mergeCalls adds 'deep': code not read that may merge, #2330; 'chosen': gh whose subcommand is filled at run time, #2640). A remote read anywhere in the same Bash input
// rules out variables, including values passed via loops, stdin, a file or a nested shell.
export function mergeCall(cw,tokens,live=false,source,flags=mergeFlags(cw)){
 if(!flags)return null;
 if(flags.some(v=>v==='-h'||v==='--help'||v==='--disable-auto'||/^--disable-auto=(?!false$)/.test(v)))return null;
 let head='missing';
 for(let i=1;i<cw.length;i++){
  const eq=/^--match-head-commit=(.*)$/s.exec(cw[i]);
  if(cw[i]!=='--match-head-commit'&&!eq){if(VALUE_OPTION.test(cw[i]))i++;continue;}
  head=headOf(eq?eq[1]:cw[i+1],tokens[eq?i:i+1],live,source);
  if(!eq)i++;
 }
 return {admin:flags.some(v=>v==='--admin'||/^--admin=(?!false$)/.test(v)),head};
}

// Called only for commands other than gh pr merge. A file or ref named ls-remote is data.
function readsRemote(cw){
 const n=base(cw[0]??'');
 if(n!=='git')return ['gh','curl','wget'].includes(n);
 let i=1;
 for(;cw[i]?.startsWith('-');i++){
  if(['-C','-c','--git-dir','--work-tree','--namespace','--config-env'].includes(cw[i]))i++;
 }
 const op=cw[i++];
 if(op==='remote'){
  while(['-v','--verbose'].includes(cw[i]))i++;
  if(cw[i]==='update')return true;
  if(cw[i++]!=='show')return false;
  // Without a name, show lists configured remotes. -n uses cached data.
  const args=cw.slice(i),end=args.indexOf('--');
  const opts=end<0?args:args.slice(0,end);
  return !opts.includes('-n')&&(opts.some(v=>!v.startsWith('-'))||end>=0&&end+1<args.length);
 }
 if(op==='submodule'){
  while(['-q','--quiet','--cached'].includes(cw[i]))i++;
  if(cw[i++]!=='update')return false;
  for(;i<cw.length&&cw[i]!=='--';i++)if(cw[i]==='--remote')return true;
 }
 return ['ls-remote','fetch','pull'].includes(op);
}

// #2295 (carried from PR #2304, 3): the texts of a Bash command that the command whose readings are cut may run or read,
// or null (the whole command, as before). The arguments of a bare echo or printf (printsOnly, src/bash-writes.mjs) at the
// top of the command are left out only when the Bash command has the permitted form of printData (src/bash-writes.mjs:
// echo and printf are the shell's own and set nothing) and what they print cannot reach another command (sealed: no pipe
// or redirection; the form has no substitution, parenthesis, $ or comment). Every other word and redirection target is
// kept, so are all the words of the cut command.
function liveParts(command){
 if(printData(command)?.sealed!==true)return null;
 const parts=[];
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  for(const w of printsOnly(cmd.words)?cmd.words.slice(0,1):cmd.words)parts.push(w.v);
  for(const r of cmd.redirs)parts.push(r.heredoc??r.target?.v??'');
 }
 return parts;
}

// #2314: the literal full SHA of the last --match-head-commit of a call whose head is 'ok', or null (a checked variable).
function literalHead(cw,tokens){
 let sha=null;
 for(let i=1;i<cw.length;i++){
  const eq=/^--match-head-commit=(.*)$/s.exec(cw[i]);
  if(cw[i]!=='--match-head-commit'&&!eq){if(VALUE_OPTION.test(cw[i]))i++;continue;}
  const k=eq?i:i+1;sha=tokens[k]?.expand?null:(eq?eq[1]:cw[k]);
  if(!eq)i++;
 }
 return sha;
}
/* The readings of one lexed command that every gh guard of this module reads (gh pr merge: mergeCalls; gh api writes and
 * the merge queue: ghVisit), so that a launcher, a wrapper or a find, fd or parallel before gh is read the same way for
 * each: {words, rds, reads, nested, itemsCut}.
 * - rds: each reading of the wrappers' options (#2186 review M1: env -iC /w gh pr merge 12, an option not known may take
 *   the next word or not), with the command that a launcher runs (setsid gh …, stdbuf -o0 gh …, mise exec -- gh …,
 *   flock f gh …) read as the external-change guard reads it (launchReadings, the one table of launchers); rds.cut: too
 *   many readings, or a launcher whose starts are too many to read.
 * - reads: per reading, its gh tokens, the words before it (lead), whether an xargs is among them (xa), and the commands
 *   that find -exec, fd -x and parallel run (items, itemReadings; #2640 step 2); itemsCut: such commands past the bound.
 * - nested: the code inside the command (sh -c, eval, substitutions, env -S, parallel's code, redirection targets, and
 *   the code that a program running a string runs: runnerCode below).
 * - runnerUnread (#2709): such a program runs code that is not read from the text (below); the caller refuses it where
 *   the command may hold the call, as readings that are cut. */
/* #2709 (the coordinator's decision on PR #2711): gh whose words that choose the operation (ghOperationEnd: command,
 * subcommand and the options before them) hold an unquoted glob or brace expansion (shellOf, from the word as written:
 * gh pr merg[e] 12 with a file merge, gh pr merg{e,} 12) runs an operation the text does not show: a call not read,
 * refused by the merge guard (chosen) and the guards of gh api and the merge queue (DEEP), whatever the words read. */
function ghGlobbed(cw,tokens,code){
 if(!cw.length||base(cw[0])!=='gh')return false;
 for(let i=1,end=ghOperationEnd(cw);i<=end;i++){const w=shellOf(tokens[i],code);if(w.brace||w.glob)return true;}
 return false;
}
/* #2709 (the coordinator's decision on PR #2711): a program name that the shell changes before it runs (shellOf: an
 * expansion, a brace expansion, a glob or a first character it may change: {gh,} pr merge 12, g[h] pr merge 12, $G pr
 * merge 12) may be gh, unless the last segment of its path is written literally and is not gh (scripts/$X/run.sh), or
 * its glob cannot match gh (merge-*.sh). Such a call is not read; the callers refuse it where its words, with the
 * program read as gh, are a call of theirs (gh pr merge for the merge guard, the write table and enqueuePullRequest for
 * the others), so that a program gh would not run as one passes ("$GIT" merge origin/main, $TOOL api x: the owner's
 * condition that the change adds no needless confirmation): programUnread lists the words of each such command. */
// The words that choose gh's operation (ghOperationEnd) written without an expansion: an unknown program whose words
// gh could not read either ("$CMD" "$@", "$PY" -m $MOD) is not judged as gh (gh's own refusal of such words is for gh).
// Only the words that choose the operation (command and subcommand) need be written so; an option, and the value of an
// option that takes one (-R "$REPO", repo -b "$BR" sync: review 015 N3), are not such words.
function literalOperation(cw,tokens,code){
 for(let i=1,end=ghOperationEnd(cw);i<=end&&i<cw.length;i++){
  if(SYNC_VALUE.has(cw[i])){i++;continue;}
  if(cw[i].startsWith('-'))continue;
  const w=shellOf(tokens[i],code);if(w.expand||w.lead)return false;
 }
 return true;
}
/* The readings of the words of a program that may be gh, as gh: each word that chooses gh's operation and that a glob
 * or a brace expansion changes is put as each word of the calls the guards read that it may become (merg[e]: merge;
 * {ap,}i: api), other words as written; a glob or a brace that can be none of them (*.mp4) is left as written. */
const CALL_WORDS=['pr','merge','api','graphql','repo','sync'];
// A brace expansion is taken apart to BRACE_LIMIT words at most (review: CodeRabbit, {,}{,}… doubles them); one with
// more, or nested, is read as one that may be any of CALL_WORDS (null), as one not taken apart is.
const BRACE_LIMIT=64;
function braceWords(v,budget={left:BRACE_LIMIT}){
 const m=/^([^{}]*)\{([^{}]*)\}(.*)$/.exec(v);
 if(!m)return null;
 const out=[];
 for(const a of m[2].split(',')){
  const r=braceWords(m[1]+a+m[3],budget);
  if(budget.left<0)return null;
  for(const x of r??[m[1]+a+m[3]]){if(--budget.left<0)return null;out.push(x);}
 }
 return out;
}
/* The forms are read one word at a time: after a word is put, the words that choose the operation are read again from
 * that form (gh p? merg[e]: p? put as pr makes pr a group, so merg[e] is one of its words; review: CodeRabbit), to
 * FORM_LIMIT forms. */
const FORM_LIMIT=64;
function ghForms(cw,tokens,code){
 // each put word is a token of its own, written literally after the code (so shellOf reads it as written)
 let more=typeof code==='string'?code:'';
 const put=n=>{const start=more.length+1;more+=' '+n;return {v:n,start,adjacent:start+n.length};};
 const out=[],work=[{cw,tokens,from:1}];
 while(work.length&&out.length+work.length<=FORM_LIMIT){
  const f=work.shift();
  let i=f.from,may=[];
  for(const end=ghOperationEnd(f.cw);i<=end&&i<f.cw.length;i++){
   const w=shellOf(f.tokens[i],code);
   if(!w.brace&&!w.glob)continue;
   const v=f.cw[i],alts=w.brace?braceWords(v):null;
   // a brace expansion this does not take apart (nested, or one of more words) may be any of them
   may=CALL_WORDS.filter(n=>w.brace&&!alts||(alts??[v]).some(x=>globMatches(x,n)));
   if(may.length)break;
  }
  if(!may.length){out.push(f);continue;}
  // the word as written (a file of another name) is read on, too
  const at=i;
  work.push({...f,from:at+1});
  for(const n of may){const t=put(n);work.push({cw:f.cw.map((x,k)=>k===at?n:x),tokens:f.tokens.map((x,k)=>k===at?t:x),from:at+1});}
 }
 return [...out,...work].slice(0,FORM_LIMIT).map(({cw,tokens})=>({cw,tokens,code:more}));
}
// The words that choose the operation, as gh's, are api or repo sync (review 012 and 013 N3).
// repo sync is read as the table's repoSync reads it: the values of -R, -b, -s and --hostname (and their long forms) and
// the other options are skipped, and the first two words left are repo and sync as written ($G repo -b main sync $B).
const SYNC_VALUE=new Set(['-R','--repo','-b','--branch','-s','--source','--hostname']);
function literalWrite(cw){
 if(cw[ghOperationEnd(cw)]==='api')return true;
 const pos=[];
 for(let i=1;i<cw.length&&pos.length<2;i++){if(SYNC_VALUE.has(cw[i])){i++;continue;}if(!cw[i].startsWith('-'))pos.push(cw[i]);}
 return pos[0]==='repo'&&pos[1]==='sync';
}
// pattern (*, ?, [set], [!set]) against name, without a regular expression (review: CodeRabbit, ** backtracks): the
// positions of the pattern that may have read each prefix of the name, a set per character.
function globMatches(pattern,name){
 const parts=[];
 for(let i=0;i<pattern.length;i++){
  const c=pattern[i];
  if(c==='*'){if(parts.at(-1)?.star!==true)parts.push({star:true});continue;}
  if(c==='?'){parts.push({any:true});continue;}
  if(c==='['){
   const e=pattern.indexOf(']',i+2);
   if(e>=0){
    let body=pattern.slice(i+1,e);const not=/^[!^]/.test(body);if(not)body=body.slice(1);
    const set=[];
    for(let k=0;k<body.length;k++){
     let a=body[k];if(a==='\\'&&k+1<body.length)a=body[++k];
     if(body[k+1]==='-'&&k+2<body.length){let b=body[k+2];k+=2;if(b==='\\'&&k+1<body.length)b=body[++k];set.push([a,b]);}
     else set.push([a,a]);
    }
    parts.push({set,not});i=e;continue;
   }
  }
  parts.push({ch:c==='\\'&&i+1<pattern.length?pattern[++i]:c});
 }
 const fits=(q,ch)=>q.any||q.ch===ch||q.set&&q.set.some(([a,b])=>ch>=a&&ch<=b)!==q.not;
 // close(s): the positions s holds, and those past a * (which may read no character)
 const close=s=>{for(let j=0;j<parts.length;j++)if(s.has(j)&&parts[j].star)s.add(j+1);return s;};
 let at=close(new Set([0]));
 for(const ch of name){
  const next=new Set();
  for(const j of at){const q=parts[j];if(!q)continue;if(q.star)next.add(j);else if(fits(q,ch))next.add(j+1);}
  at=close(next);
  if(!at.size)return false;
 }
 return at.has(parts.length);
}
function programMayBeGh(token,code){
 // the test builtin ([ $? -ne 0 ], [[ … ]]) is no program name the shell changes, nor a word whose value the text fixes
 // (#2719 literalVariants: G=gh; $G pr merge … is read as gh pr merge with its value)
 if(!token||token.v==='['||token.v==='[['||token.resolved)return false;
 const w=shellOf(token,code);
 if(!(w.expand||w.brace||w.glob||w.lead))return false;
 const raw=typeof code==='string'&&Number.isInteger(token.start)&&Number.isInteger(token.adjacent)?code.slice(token.start,token.adjacent):null;
 if(raw!==null&&!w.brace){
  const last=raw.split('/').at(-1),name=token.v.split('/').at(-1);
  // the last segment of the path, written without expansions, globs or braces (quotes aside), is the name itself
  if(raw.includes('/')&&!/[$`*?[{}\\]/.test(last))return name==='gh';
  if(!w.expand&&!w.lead&&w.glob&&!/['"\\]/.test(raw))return globMatches(last,'gh');
 }
 return true;
}
function callReadings(cmd,code,top=code){
 const words=cmd.words.map(w=>w.v);
 const rds=commandReadings(words[0]==='do'?words.slice(1):words);
 if(!rds.cut&&!launchReadings(rds))rds.cut=true;
 const reads=rds.map(rd=>{
  const pre=words.length-rd.cw.length,lead=words.slice(0,pre);
  return {rd,tokens:cmd.words.slice(pre),lead,xa:isXargs(lead),items:itemReadings(rd.cw,rd.reps)};
 });
 const runner={unread:false};
 // #2739 (decision A, made by the coordinator under the owner's delegation, PR #2770 comments 8200310591 and
 // 8200311291): the code of sh -c and eval whose command is named at run time (namedAtRun: sh
 // -c "$X", eval "$X" with a value the text does not fix) is code not read, as a runner's is. It is refused only where
 // the text that may reach it holds the words of a merge or a write (valueText of src/literal-vars.mjs: the values the
 // text gives the names the code refers to, in the ways listed there, else the whole text), not where the command holds them
 // elsewhere only (eval "$(mise activate bash)"; gh pr merge … bound to a HEAD passes as before).
 const flows=[];
 for(const {rd,items} of reads)for(const cw of [rd.cw,...items.cut?[]:items.map(x=>x.cw)])
  for(const own of ownCode(cmd,cw))if(namedAtRun(own))flows.push(valueText(own,code,cmd.words[0]?.start,top));
 // the same for a command named by an unquoted reference to a value the text does not fix ($C: bash splits its value
 // into the command and its words, X=$(echo gh pr merge 12); $X), so that $C is judged as sh -c "$C" is
 for(const {rd,tokens} of reads){
  const t=tokens[0],r=t&&!t.resolved&&typeof code==='string'&&Number.isInteger(t.start)&&Number.isInteger(t.adjacent)?code.slice(t.start,t.adjacent):null;
  if(rd.cw.length&&r&&/^\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*(?::\?)?\})$/.test(r))flows.push(valueText(r,code,cmd.words[0]?.start,top));
 }
 const nested=new Set(reads.flatMap(({rd,lead,items,tokens})=>[...innerCode(cmd,rd.cw),...envSplitCode(rd.cw,lead),...runnerCodes(cmd,rd.cw,runner,tokens,rd.reps,code),
  ...items.cut?[]:[...items.codes,...items.flatMap(x=>[...innerCode(cmd,x.cw),...envSplitCode(x.cw,x.lead),...runnerCodes(cmd,x.cw,runner,tokens.slice(x.at),[...rd.reps??[],...x.reps??[]],code)])]]));
 for(const r of cmd.redirs)for(const s of r.target?.subs??[])nested.add(s);
 // A reading that starts with gh ("$(which env)" gh api …, $RUN gh pr merge …: a launcher named by a variable) is judged
 // by its own words, so it reads only those words: of a program that may be gh, the words not read are those before the
 // first reading that starts with gh after it (the coordinator's decision on PR #2711, option 1: $G pr merge 12 --body gh
 // keeps pr merge unread), or all its words where none does.
 const ghRead=x=>x.cw.length&&base(x.cw[0])==='gh';
 const ghAt=reads.flatMap(({rd,items})=>{const pre=words.length-rd.cw.length;
  return [...ghRead(rd)?[pre]:[],...items.cut?[]:items.filter(ghRead).map(x=>pre+x.at)];});
 const unreadOf=(cw,at)=>{const q=Math.min(...ghAt.filter(k=>k>at&&k<at+cw.length));return Number.isFinite(q)?cw.slice(0,q-at):cw;};
 // Each is {cw (the words, the program as gh), tokens, lead}: the callers judge them with their own reading of gh, so a
 // program that gh would not run as a call of theirs passes ("$GIT" merge origin/main: gh merge is no gh pr merge).
 const asGh=(cw,tokens,lead)=>({cw:['gh',...cw.slice(1)],tokens,lead});
 const programUnread=reads.flatMap(({rd,tokens,lead,items})=>{const pre=words.length-rd.cw.length;
  return [...rd.cw.length&&programMayBeGh(tokens[0],code)?[asGh(unreadOf(rd.cw,pre),tokens,lead)]:[],
   ...items.cut?[]:items.filter(x=>x.cw.length&&programMayBeGh(tokens[x.at],code)).map(x=>asGh(unreadOf(x.cw,pre+x.at),tokens.slice(x.at),[...lead,...x.lead]))];});
 return {words,rds,reads,nested,itemsCut:reads.some(r=>r.items.cut),runnerUnread:runner.unread,programUnread,flows};
}
const flowHolds=(t,clue,first)=>first(t)||holds(GH,t,{left:1,text:4*t.length+1e5})&&holds(clue,t,{left:1,text:4*t.length+1e5});
/* #2709: the code that a program running a string runs (flock -c, script -c, su -c, runuser -c, watch, trap), read with
 * the external-change guard's reading of them (runnerCode, the one the commit guard takes too), so that gh pr merge, gh
 * api and the merge queue in it are read as sh -c code is. Where it starts a shell on its input ([null]: su u, script),
 * the here-documents and here-strings of the command are that code, as sh reads them (shellCode of src/bash-writes.mjs);
 * an input not written in the command (a pipe, a file) is not read. Code whose command is named at run time is not read
 * either: in any command of the code (also a here-document's), the word that starts a reading (after assignments,
 * wrappers and launchers: flock f -c "$C", su -c 'nice $C', su u <<< "$C") expands, or the readings are too many.
 * Both set runner.unread, as does an option of the program that the table of the external-change guard does not take
 * exactly (script --c, flock /tmp/l --command=…: runnerCode marks it unread). */
function namedAtRun(code){
 for(const c of commands(lex(code))){
  if(c.scope)continue;
  const words=c.words.map(w=>w.v),rds=commandReadings(words[0]==='do'?words.slice(1):words);
  if(rds.cut||!launchReadings(rds))return true;
  // [[ … ]] and (( … )) are the shell's tests, not a command (as the external-change guard reads them; CodeRabbit)
  if(rds.some(rd=>{const w=c.words[words.length-rd.cw.length];return rd.cw.length&&w?.expand&&!/^(?:\[\[|\(\()/.test(w.v);}))return true;
 }
 return false;
}
// CodeRabbit (PR #2711): code that the outer shell changes before the program gets it is not read either: a word of the
// code that expands there (su -c "echo $C": its text as written is not what runs), a word holding a replacement string
// that xargs fills (xargs -I@ flock f -c @), a here-string that expands, and a here-document whose delimiter is not
// quoted that holds $ or a backquote. Only the standard input (fd 0) is the shell's input (su u 3<<< x reads a pipe).
// Review 008: the outer shell changes a code word whenever shellOf (the word as written in the code read, src) finds
// an expansion, a brace expansion, a glob or a first character that it may change (a tilde, zsh's =): su u -c
// {"gh pr merge 12",} runs gh pr merge 12. Re-check 009 N1 (the coordinator's decision on PR #2711: the union of both
// dialects): bash reads the last redirection of fd 0 and zsh (MULTIOS) joins them all, so every here-document and
// here-string of fd 0 is read, and a redirection of fd 0 from a file or a dup (su u <<<x </tmp/m), or a pipe into the
// command, is input not read.
const FD0_INPUT=new Set(['<','<&','<>','<<','<<-','<<<']);
function runnerCodes(cmd,cw,runner,tokens=[],reps=[],src){
 const out=[],codes=runnerCode(cw);
 if(codes.unread){runner.unread=true;return out;}
 for(const code of codes){
  if(code===null){
   const fd0=cmd.redirs.filter(r=>r.fd===0||(r.fd===null||r.fd===undefined)&&FD0_INPUT.has(r.op));
   // zsh's MULTIOS joins a pipe into the command with its redirections of fd 0 (echo x | su u <<<y gives x and y): an
   // input not written in the command, as a pipe with none is
   if(!fd0.length||cmd.start==='|'||cmd.start==='|&')runner.unread=true;
   for(const r of fd0){
    const x=r.heredoc!==undefined?{v:r.heredoc,changes:!r.quoted&&/[$`]/.test(r.heredoc)}:r.op==='<<<'&&r.target?{v:r.target.v,changes:!!r.target.expand}:null;
    if(!x){runner.unread=true;continue;}
    out.push(x.v);
    if(x.changes||namedAtRun(x.v))runner.unread=true;
   }
   continue;
  }
  out.push(code);
  const changes=k=>{if(!tokens[k])return true;const w=shellOf(tokens[k],src);return w.expand||w.brace||w.glob||w.lead;};
  if(namedAtRun(code)||(codes.at??[]).some(k=>changes(k)||reps.some(r=>r&&cw[k]?.includes(r))))runner.unread=true;
 }
 return out;
}
// The merge HEAD and its evidence use the same literal destination. Allow a single
// pair of quotes around the entire path, with no expansion or escape inside.
// Like a -F query=@file read, this is a decision-time check. We accept later
// filesystem changes, but cd must be able to enter the directory now.
export function leadingCd(code,first){
 const dest=first?.words?.[1];
 if(!/^\s*cd[ \t]/.test(code)||!dest||first.words.length!==2||first.redirs.length||
    !path.isAbsolute(dest.v)||dest.expand||dest.open||/[~*?[\]{}]|(?:^|\/)\.\.(?:\/|$)/.test(dest.v))return null;
 const raw=code.slice(dest.start,dest.adjacent);
 if(raw!==dest.v&&!/^(?:"[^"$`\\]*"|'[^'$`\\]*')$/.test(raw))return null;
 try{
  if(!fs.statSync(dest.v).isDirectory())return null;
  fs.accessSync(dest.v,fs.constants.X_OK);
 }catch{return null;}
 return dest;
}

// Only when retrying a written merge HEAD: treat a first cd checked by leadingCd
// as successful. Preserve offsets so that tokens still refer to the original text.
function headPrefix(code,first){
 if(first?.end!=='&&')return code;
 const dest=leadingCd(code,first);
 if(!dest)return code;
 const tail=code.slice(dest.adjacent);
 if(!/^[ \t]*&&/.test(tail))return code;
 return code.slice(0,dest.adjacent)+tail.replace('&&','; ');
}

// #2826: retry only a written merge with a variable HEAD. A prefix must fix a full
// SHA in every variant. Leave all other commands (including commands named by
// variables) to the whole-text reading and keep the as-written check below.
function writtenHead(cmd){
 if(!cmd.words?.some(w=>w.v==='merge'))return null;
 const i=cmd.words.findIndex(w=>base(w.v)==='gh');
 if(i<0)return null;
 const tokens=cmd.words.slice(i);
 // With live=true even a checked variable is 'live', so only a literal full SHA is 'ok'.
 return mergeCall(tokens.map(w=>w.v),tokens,true)?.head;
}
/** Every `gh pr merge` in a Bash command, in order (also inside sh -c, eval and substitutions, to INNER_DEPTH levels; below
 * it, code that may hold one is one call {head:'deep'}, #2330).
 * options.detail (#2314): each call also carries its words (cw) and the literal HEAD (sha, null for a variable). */
export function mergeCalls(command,depth=0,{detail=false}={}){
 if(typeof command!=='string'||!HINT.test(command))return [];
 const merges=[];
 let live=false;
 // #2295: a command whose readings are cut is refused where the Bash command may merge: its text holds both words as
 // written (as before #2295), or holds finds both in its lexed words, here-documents and the code nested in them (b: the
 // bound of that lexing, a few times the command; past it holds is true). Decided once, at the first cut. (#2295: without
 // the arguments of echo and printf where what they print cannot reach the cut command: liveParts.)
 let cutMerges;
 const mayMerge=()=>{
  if(cutMerges===undefined){
   const b={left:1,text:4*command.length+1e5},parts=liveParts(command);
   cutMerges=parts?GH_MERGE(parts.join('\n'))||parts.some(p=>holds(GH,p,b))&&parts.some(p=>holds(MERGE,p,b))
    :GH_MERGE(command)||holds(GH,command,b)&&holds(MERGE,command,b);
  }
  return cutMerges;
 };
 // #2330: code below INNER_DEPTH is not read as commands. It passed as no merge (four levels of $(…), eval or sh -c around
 // gh pr merge gave null, also skipping the evidence check). If its text with quotes and backslashes removed (unquoted,
 // src/bash-writes.mjs, as the delete guard: #2186) holds gh … merge, the command is refused once (a shallower rewrite
 // always exists); deep code without it passes. A name made at run time is not read here, as at any depth.
 let deep=false,dialect=false;
 // CodeRabbit (PR #2679): a code at a level is read once (the codes that parallel runs overlap: parallel parallel … gh);
 // what a visit records (deep, dialect, live, the calls) does not change on a second visit
 const seen=new Set();
 function visit(code,level){
  const key=`${level}\0${code}`;
  if(seen.has(key))return;
  seen.add(key);
  const toks=lex(code);
  // #2640 (step 2, re-check N4): a word that ends elsewhere in bash than in zsh, dash and POSIX-mode bash: the commands
  // after it are not known. Refused once, whenever the entry check (HINT) matched: nothing is searched for after a word not
  // read (007 M1 and re-check 1 N5: a gh found by the bash reading misses xargs gh, g\h and "g"h; the coordinator's
  // decision on PR #2679). #2700: only where the code's text, with every quote and backslash removed (unquoted, as for the
  // deep code), holds gh (dialectHolds: also read from after each $'): with no gh there it holds no merge, and the hook refuses the form apart (the delete guard's
  // shell.dialect), so a merge's rules and refusal are not given for a command without one
  if(!dialect&&dialectIn(toks)&&dialectHolds(code,/\bgh\b/)){dialect=true;merges.push({dialect:true});}
  // #2719 (#2681 item 9): in the text the hook was given (not the code of another shell, which does not inherit them),
  // a reference to a variable the text fixes (H=<sha>; … $H) is read as its value, each value of a literal for list as
  // a variant of the command (src/literal-vars.mjs); the readings below then judge the value as if written
  const fixed=level===depth&&code===command?literalVariants(code):null;
  const list=commands(toks);
  // A second layer (#2719 PR #2732): a value only lets a merge be read (its HEAD, its PR); it never removes one. When the
  // command as written is a merge call (or may be one) and a variant with the values is not (F=--help; gh pr merge "$F"),
  // the command as written is judged too.
  // (a merge call is one the reading below keeps: gh pr merge --help is none)
  const isMerge=m=>m.chosen||Boolean(m.flags&&mergeCall(m.cw,m.tokens,live,m.code,m.flags));
  let ends,headCode;
  for(let i=0;i<list.length;i++){
   let variants=fixed?fixed.variantsOf(i):[list[i]];
   if(fixed&&list[i].words?.some(w=>w.expand)&&variants.every(v=>writtenHead(v)==='live')){
    ends??=commandEnds(code,list);
    headCode??=headPrefix(code,list[0]);
    // The prefix can be the entire command when the merge comes last.
    const prefix=literalVariants(headCode.slice(0,ends[i]),{tests:true}).variantsOf(i);
    if(prefix.length&&prefix.every(v=>writtenHead(v)==='ok'))variants=prefix;
   }
   const start=merges.length;
   const counts=variants.map(cmd=>{const at=merges.length;scan(cmd);return merges.slice(at).filter(isMerge).length;});
   if(variants.length===1&&variants[0]===list[i])continue;
   const saved={live,deep},at=merges.length;
   scan(list[i]);
   const written=merges.splice(at);
   if(written.filter(isMerge).length>Math.min(...counts))merges.splice(start,0,...written);
   else ({live,deep}=saved);
  }
  function scan(cmd){
   if(cmd.scope)return;
   const {words,rds,reads,nested,itemsCut,runnerUnread,programUnread,flows}=callReadings(cmd,code,command);
   // (code not read that the code of another shell repeats, X=… sh -c "$X", is one refusal, as on main)
   if((rds.cut||runnerUnread)&&mayMerge()||flows.some(t=>flowHolds(t,MERGE,GH_MERGE))&&!merges.some(m=>m.cut))merges.push({cut:true});
   // (not ghMayMerge: an option before merge that a variable fills, "$GIT" -C "$W" merge, would be refused with it)
   if(programUnread.some(({cw,tokens})=>ghForms(cw,tokens,code).some(f=>mergeFlags(f.cw))))merges.push({chosen:true});
   // CodeRabbit (PR #2679): the commands of find, fd or parallel past the bound of reading are not known: refused where
   // the Bash command may merge, or where a gh among their words may take its operation from the input (parallel … gh <
   // tasks)
   if(itemsCut&&(mayMerge()||words.some(w=>base(w)==='gh')))merges.push({cut:true});
   for(const inner of nested){
    if(level<INNER_DEPTH)visit(inner,level+1);
    else if(inner.trim()){
     live=true;
     if(!deep&&GH_MERGE(unquoted(inner))){deep=true;merges.push({deep:true});}
    }
   }
   const read=(cw,tokens,reading)=>{
    const flags=mergeFlags(cw);
    if(flags)merges.push({cw,tokens,code,flags});
    // #2640 (step 2): gh whose command, subcommand or an option before them the input of xargs, find or parallel, a
    // substitution or a variable fills may be gh pr merge (operationChosen, shared with the external-change guard):
    // refused as a merge whose words are not read
    else if(cw.length&&base(cw[0])==='gh'&&(ghMayMerge({cw,tok:k=>tokens[k],...reading})||ghGlobbed(cw,tokens,code)))merges.push({chosen:true});
    else if(readsRemote(cw))live=true;
   };
   for(const {rd,tokens,xa,items} of reads){
    read(rd.cw,tokens,{reps:rd.reps,xa});
    // an xargs before the item's command appends its input there (find . -exec xargs gh \;: itemReadings xa, xaReps)
    if(!items.cut)for(const x of items)read(x.cw,tokens.slice(x.at),{reps:x.reps,par:x.par,fd:x.fd,xa:xa||x.xa===true,xaReps:x.xa?x.xaReps:undefined});
   }
  }
 }
 visit(command,depth);
 return merges.map(({cut,deep,chosen,dialect,cw,tokens,code,flags})=>{
  const c=cut?{admin:false,head:'live'}:deep?{admin:false,head:'deep'}:chosen?{admin:false,head:'chosen'}:dialect?{admin:false,head:'dialect'}:mergeCall(cw,tokens,live,code,flags);
  return c&&detail&&cw?{...c,cw,at:code===command?tokens[0]?.start:undefined,sha:c.head==='ok'?literalHead(cw,tokens):null}:c;
 }).filter(Boolean);
}

/* #2536: the GraphQL enqueuePullRequest that merge-check prints for a merge-queue base of a repository without
 * auto-merge (`gh api graphql -f query='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,
 * expectedHeadOid:$h}){…}}' -f id=<node id> -f h=<HEAD>`) queues a HEAD the queue then merges, so it is checked as
 * `gh pr merge` is. Read from the command text with the same lexing and nesting as mergeCalls:
 * - a `gh api` call to the graphql endpoint (also a URL ending in /graphql), or to an endpoint written with a variable
 *   that may be POSTed (fields, --input, a method not literally GET): the query documents of its -f/-F query fields;
 * - a document holding the name enqueuePullRequest (a GraphQL alias, `q: enqueuePullRequest`, keeps the name, and a
 *   name has no escapes) is read only in one shape: one such field whose input is an object of exactly pullRequestId
 *   and expectedHeadOid, each a "string" or a $variable given by exactly one literal -f/-F field. It gives {id, sha};
 *   any other shape is refused (unbound);
 * - a graphql call whose query cannot be read from the text (--input, -F query=@file or @-, a variable or substitution
 *   in a query field, an option not known) is refused (unreadable): it may hold enqueuePullRequest. #2671: a query file
 *   that the hook can read as gh will (src/gh-query-file.mjs: a regular file the same command cannot write, a relative
 *   path only where the directory is known) is read as a query written in the command, so its enqueue is
 *   bound and compared as the guided shape is; the values that an xargs in replace mode fills are not read. Read-only REST
 *   calls and GraphQL queries written literally are untouched; so is a literal document without the name.
 * Not read, as for gh pr merge: an alias, a script file, a command built at run time and other clients (curl). The REST
 * merge route and the mutations mergePullRequest and enablePullRequestAutoMerge are refused by ghWriteDecision (#2663). */
const API_WORD=/\bapi\b|graphql|enqueuePullRequest|--input\b|(?:^|\s)-[fF]/,GH_API=after(GH,/\bapi\b/g),API_HINT={test:s=>QUOTED.test(s)||GLOB_HINT.test(s)||PROGRAM_HINT(/\bap/).test(s)||GH.test(s)&&API_WORD.test(s)};
const NODE_ID=/^[A-Za-z0-9_=-]+$/;
// What the shell may still do to a word, from its text as written (code.slice(start, adjacent)): expand (a $ or `
// outside single quotes and not escaped: lex marks a double-quoted escaped \$ as an expansion too, though its value is
// literal), brace (an unquoted , or .. inside an unquoted {…}: bash's brace expansion, which lex does not apply, may
// join a name such as '{enqueue,enqueue}'PullRequest; gh's own {owner} has neither) and glob (an unquoted *, ? or [, which may name files).
// split: an expansion outside double quotes, which may become no word or several (gh … --header $H with
// H='x --input=q.json'), and "$@", "${A[@]}" (an @ in a quoted expansion) that give one word each; a quoted "$H"
// stays one word. An ANSI-C quote $'…' without a backslash is a quote; with one it counts as an expansion (its escapes,
// \x65 or \145 for e, may spell a name, and the hook does not depend on reading them as bash does). globs: a glob that may name several files (not a class of one character, as in
// --jq=.data[0], which names at most one). A word without its text keeps lex's expand and counts as all of them.
export function shellOf(token,code){
 // #2720: a word whose references src/literal-vars.mjs replaced by the values the text fixes is read as written text
 if(token?.resolved===true)return {expand:false,split:false,brace:false,glob:false,globs:false,lead:false};
 const raw=typeof code==='string'&&Number.isInteger(token?.start)&&Number.isInteger(token?.adjacent)?code.slice(token.start,token.adjacent):null;
 if(raw===null)return {expand:!!token?.expand,split:true,brace:true,glob:true,globs:true,lead:true};
 // lead: the first character of the word, after quote removal, may come from an unquoted expansion, a glob, a tilde or
 // zsh's = (so the word may begin with -, an option, whatever the rest is). started: a character of the value was seen.
 let q=null,expand=false,split=false,open=0,brace=false,glob=false,globs=false,started=false,lead=false;
 const first=changes=>{if(!started){started=true;if(changes)lead=true;}};
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(q==="'"){if(c==="'")q=null;else first(false);continue;}
  if(q==="$'"){if(c==='\\'){expand=true;first(true);i++;}else if(c==="'")q=null;else first(false);continue;}
  if(c==='\\'){first(false);i++;continue;}
  if(c==='$'&&q===null&&raw[i+1]==="'"){q="$'";i++;continue;}
  if(c==='$'||c==='`'){expand=true;first(q!=='"');if(q===null||c==='$'&&/^\$(?:@|\{[^}]*@)/.test(raw.slice(i)))split=true;continue;}
  if(q==='"'){if(c==='"')q=null;else first(false);continue;}
  if(c==="'"||c==='"')q=c;
  else{
   first(!started&&(c==='~'||c==='='||'*?['.includes(c)));
   if(c==='{')open++;else if(c==='}'&&open)open--;else if(open&&(c===','||c==='.'&&raw[i+1]==='.'))brace=true;else if('*?['.includes(c)){glob=true;if(c!=='['||!/^\[[^\]]\]/.test(raw.slice(i)))globs=true;}
  }
 }
 return {expand,split,brace,glob,globs,lead};
}
// The binding of an enqueue in its document: {id, sha} or {problem}. The document is read by its tokens as the GraphQL
// spec splits it (graphqlTokens: commas and comments ignored, a comment ends at LF, CRLF or CR); the name appears once
// in the text, as one field whose arguments are exactly input: {pullRequestId: <v>, expectedHeadOid: <v>}, each a
// string without escapes or a $variable. Any other shape, and a document that cannot be split, is unbound.
function enqueueBinding(doc,fields){
 if(doc.split(ENQUEUE).length!==2)return {problem:'unbound'};
 const t=graphqlTokens(doc);
 const at=t?t.findIndex(x=>x.kind==='name'&&x.text===ENQUEUE):-1;
 if(at<0||t[at+1]?.text!=='('||t[at+2]?.text!=='input'||t[at+3]?.text!==':'||t[at+4]?.text!=='{')return {problem:'unbound'};
 const keys=new Map();
 let k=at+5;
 for(;k<t.length&&t[k].text!=='}';){
  const key=t[k],colon=t[k+1],v=t[k+2];
  if(key?.kind!=='name'||colon?.kind!=='punct'||colon.text!==':'||keys.has(key.text))return {problem:'unbound'};
  if(v?.kind==='string'&&!v.escaped){keys.set(key.text,v.text.slice(1,-1));k+=3;}
  else if(v?.kind==='punct'&&v.text==='$'&&t[k+3]?.kind==='name'){keys.set(key.text,{variable:t[k+3].text});k+=4;}
  else return {problem:'unbound'};
 }
 if(t[k]?.text!=='}'||t[k+1]?.text!==')'||keys.size!==2||!keys.has('pullRequestId')||!keys.has('expectedHeadOid'))return {problem:'unbound'};
 const read=fields.map(fieldOf);
 const value=v=>{
  if(typeof v==='string')return v;
  // A field whose key is not read may name the variable.
  if(read.some(f=>f===null))return null;
  const given=read.filter(f=>f.key===v.variable&&!f.missing);
  // Given twice (which one gh sends is not read) or not at all: not the guided shape.
  return given.length===1?given[0].value:undefined;
 };
 const id=value(keys.get('pullRequestId')),sha=value(keys.get('expectedHeadOid'));
 if(id===undefined||sha===undefined)return {problem:'unbound'};
 if(id===null||sha===null)return {problem:'unreadable'};
 return NODE_ID.test(id)&&FULL_ID.test(sha)?{id,sha:sha.toLowerCase()}:{problem:'unbound'};
}
// The enqueue judgement of one `gh api` call: null (not an enqueue), {problem}, or {id, sha}.
function queueCall(cw,tokens,code,lead,query){
 // #2671: a word that an xargs in replace mode fills is read as a quoted variable (its value not known).
 const call=apiWords(cw,xargsFilled(cw,tokens.map(t=>shellOf(t,code)),lead).shell);
 // A call that may be gh api without a body (gh "$S" -X DELETE …) holds no query: the write table judges it.
 if(call?.unreadable)return call.bodyless?null:{problem:'unreadable'};
 if(!call||call.endpoint===null)return null;
 // #2671: a query read from a file is judged as one written in the command (src/gh-query-file.mjs).
 call.fields=queryFromFiles(call.fields,query);
 const literalGet=call.method.length>0&&call.method.every(x=>!x.expand&&x.text.toUpperCase()==='GET');
 const graphql=call.endpoint.expand?!literalGet&&(call.method.length>0||call.fields.length>0||call.input):GRAPHQL.test(call.endpoint.text);
 if(!graphql)return null;
 if(call.input||call.unknown)return {problem:'unreadable'};
 const read=call.fields.map(fieldOf);
 // A field whose key is not read may be the query, and so may a query whose value is not read.
 if(read.some(f=>f===null||f.key==='query'&&f.value===null&&!f.missing))return {problem:'unreadable'};
 const docs=read.filter(f=>f.key==='query'&&!f.missing).map(f=>f.value);
 if(!docs.some(d=>d.includes(ENQUEUE)))return null;
 return docs.length===1?enqueueBinding(docs[0],call.fields.filter((f,k)=>read[k].key!=='query')):{problem:'unbound'};
}
/** Every enqueuePullRequest a Bash command may run through `gh api`, in order (also inside sh -c, eval and
 * substitutions, to INNER_DEPTH levels; below it, or where its readings are cut, code that may hold `gh … api` is one
 * {problem:'deep'}). Each is {problem: 'unreadable'|'unbound'|'deep'|'chosen'} or {id (the PR node id), sha (expectedHeadOid)}. */
export function queueCalls(command,depth=0,{cwd,count,detail=false}={}){
 if(typeof command!=='string'||!API_HINT.test(command))return [];
 // #2671: options.cwd: the directory the command runs in (the hook's cwd), where a relative query file is read.
 const query=queryFileReader(command,cwd);
 return ghVisit(command,depth,(cw,tokens,code,lead)=>{
  const q=queueCall(cw,tokens,code,lead,query);
  return detail&&q?.sha&&code===command?{...q,at:tokens[0]?.start}:q;
 },API_WORD,GH_API,count).map(q=>q===DEEP?{problem:'deep'}:q===CHOSEN?{problem:'chosen'}:q);
}
const DEEP=Symbol('deep');
// #2709: a gh call whose program name or operation words the shell changes (programUnread, ghGlobbed): not read.
const CHOSEN=Symbol('chosen');
/* The gh calls of a Bash command judged one by one (judge(cw, tokens, code): a value, or null), in order, also inside
 * sh -c, eval and substitutions, to INNER_DEPTH levels. Below it, or where its readings are cut, code whose words may
 * hold gh and a word of clue (or the words gh … word as written, first) is one DEEP: it may hold such a call. */
/* count (#2738, optional, only observed): count.visits gains one for each code read (lexed) and count.judged one for each
 * gh call judged, so a test bounds the work by them instead of by the time taken; the calls given back do not depend on it. */
function ghVisit(command,depth,judge,clue,first,count){
 const out=[];
 let cut,deep=false;
 const mayHold=()=>{
  if(cut===undefined){
   const b={left:1,text:4*command.length+1e5},parts=liveParts(command);
   // Not only api: a word cut may be the subcommand (gh $A --input q.json with A='api graphql').
   cut=parts?first(parts.join('\n'))||parts.some(p=>holds(GH,p,b))&&parts.some(p=>holds(clue,p,b)):first(command)||holds(GH,command,b)&&holds(clue,command,b);
  }
  return cut;
 };
 // A code at a level is read once, as in mergeCalls (CodeRabbit on PR #2705: the codes that nested parallel runs overlap,
 // parallel parallel … gh api, and were read again at each level); what a visit gives does not change on a second visit
 const seen=new Set(),judged=new Set();
 function visit(code,level){
  const key=`${level}\0${code}`;
  if(seen.has(key))return;
  seen.add(key);
  if(count)count.visits=(count.visits??0)+1;
  // #2720 (#2681 item 8): as in mergeCalls, a reference to a variable the text the hook was given fixes is read as its
  // value (each value of a literal for list as a variant of the command), so a read with a fixed id is a read
  const fixed=level===depth&&code===command?literalVariants(code):null;
  for(const [variant,cmd] of commands(lex(code)).flatMap((c,i)=>(fixed?fixed.variantsOf(i):[c]).map((v,n)=>[n,v]))){
   if(cmd.scope)continue;
   // The same readings as gh pr merge (callReadings): the command behind a launcher, and the commands that find, fd
   // and parallel run (each read as gh's own words; the find, fd or parallel around it is also judged as written).
   const {rds,reads,nested,itemsCut,runnerUnread,programUnread,flows}=callReadings(cmd,code,command);
   if((rds.cut||itemsCut||runnerUnread)&&mayHold()||flows.some(t=>flowHolds(t,clue,first))&&!out.includes(DEEP))out.push(DEEP);
   else if(programUnread.some(({cw,tokens,lead})=>literalOperation(cw,tokens,code)&&ghForms(cw,tokens,code).some(f=>{const r=judge(f.cw,f.tokens,f.code,lead);return r&&(r.row!=='unread'||literalWrite(f.cw));})))out.push(CHOSEN);
   // (a write the table cannot read counts where the operation is the words api or repo sync: $G api -X DELETE "$EP" and
   // $G repo sync $B are refused as gh's are; elsewhere, its refusal of words it cannot read is for gh: $F -i *.mp4 read
   // as gh repo sync's ANY passes)
   // The command as written first (a refusal of words it does not read, xargs … gh, env -S, comes before what its code
   // holds), then the code inside it.
   // A gh call that several readings reach (the commands that nested parallel or find run, read at each of them) is
   // judged once for the same words at the same place with the same words before it (#2720: in each variant of the command
   // with fixed values, src/literal-vars.mjs).
   const once=(cw,tokens,lead)=>{
    const key=`${level}\0${code}\0${variant}\0${tokens[0]?.start}\0${cw.length}\0${lead.join('\0')}`;
    if(judged.has(key))return;
    judged.add(key);
    if(count)count.judged=(count.judged??0)+1;
    const q=judge(cw,tokens,code,lead);if(q)out.push(q);
    else if(ghGlobbed(cw,tokens,code))out.push(CHOSEN);
   };
   for(const {rd,tokens,lead,items} of reads){
    once(rd.cw,tokens,lead);
    if(!items.cut)for(const x of items)once(x.cw,tokens.slice(x.at),[...lead,...x.lead]);
   }
   for(const inner of nested){
    if(level<INNER_DEPTH)visit(inner,level+1);
    // Below the depth, the words of gh api as clues, not only the word api: gh $A --input q.json with A='api graphql'.
    else if(!deep&&inner.trim()&&(first(unquoted(inner))||GH.test(inner)&&clue.test(inner))){deep=true;out.push(DEEP);}
   }
  }
 }
 visit(command,depth);
 return out;
}
/* #2663: the gh calls that write the refs or the repository of GitHub, or merge, through the API (the table of
 * src/gh-api-write.mjs, which the exec-time shim imports too), read with the same lexing, nesting and shell reading
 * (shellOf) as the enqueue above. Each is {row, what} (a key of WRITE_ROWS); code below the depth or whose readings are
 * cut, holding gh and a word of a call of the table, is {row:'unread', what:'deep'}. */
const WRITE_WORD=/\bapi\b|graphql|--input\b|(?:^|\s)-[fF]|(?:^|\s)-[^\s-]*X|--method\b|\bsync\b/,GH_WRITE=after(GH,/\b(?:api|sync)\b/g),WRITE_HINT={test:s=>QUOTED.test(s)||GLOB_HINT.test(s)||PROGRAM_HINT(/\bap|\brepo\b|\bsync\b/).test(s)||GH.test(s)&&(WRITE_WORD.test(s)||/\brepo\b/.test(s))};
// #2826: check the words of the call as well as the whole command text below.
// A field implies POST. A brace or glob may supply another option. Check quoting
// before treating a pattern as live (a quoted jq expression often starts with [).
const BODY_FLAG=/^--(?:field|raw-field|input)(?:[=\s]|$)|^-i*[fF]/;
const READ_METHOD=/^(?:GET|HEAD)$/i;
// A source word can also start after an assignment or shell punctuation.
// Inside an argv word only whitespace can introduce another option.
const markerPattern=end=>`-(?:[a-zA-Z]*[XfF]|-(?:method|field|raw-field|input)(?=${end}|$))`;
const BOUNDARY=/[\s=;|&(){},`<>]/.source;
const MARKER_TEXT=new RegExp(`(?:^|${BOUNDARY})${markerPattern(BOUNDARY)}`);
const EMBEDDED_MARKER=new RegExp(`\\s${markerPattern(/[=\s]/.source)}`);
function writeMarker(words,shell){
 for(let i=0;i<words.length;i++){
  const w=words[i],s=shell?.[i];
  if(BODY_FLAG.test(w)||s?.brace)return true;
  const m=/^(?:--method(?:=(.*))?|-i*X(.*))$/s.exec(w);
  if(m){
   const method=m[1]??(m[2]?m[2].replace(/^=/,''):words[i+1]);
   if(!READ_METHOD.test(method??''))return true;
   continue;
  }
  // -iq consumes the following word, -iq.foo consumes its suffix.
  if(API_VALUE.has(w)||VALUE_OPTION.test(w)||/^-i+[Hqpt]$/.test(w)){
   const value=shell?.[++i];
   if(value?.split||value?.brace||value?.globs&&value.lead)return true;
   continue;
  }
  if(/^-i*[Hqpt]/.test(w)||w.startsWith('--')&&w.includes('=')&&API_VALUE.has(w.split('=',1)[0]))continue;
  if(s?.glob&&(/^[*?[]/.test(w)||/^-[^=]*[*?[]/.test(w))||EMBEDDED_MARKER.test(w)||/^-[a-zA-Z]*[XfF]|^--method\s/.test(w))return true;
 }
 return false;
}
// Read names before removing quotes ($R"suffix" reads R). Only plain names
// qualify, never positional or special parameters. The shell can set names
// such as _ and OPTARG without an assignment, so they aren't environment
// inputs either. A split value can end in just a space or '-'.
function endpointNames(endpoint){
 const names=new Set(),pieces=[];
 let end=0;
 for(const e of expansionsIn(endpoint).exps){
  const m=/^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)(?::\?)?\})/.exec(endpoint.slice(e.at));
  if(!m||e.kind!=='var'||e.many)return null;
  const piece=unquoted(endpoint.slice(end,e.at));
  if(end&&!/^[/.?&=#,:]/.test(piece))return null;
  pieces.push(piece);
  const name=m[1]??m[2];
  if(PARAMETERS.has(name))return null;
  names.add(name);
  end=e.at+m[0].length;
 }
 const tail=unquoted(endpoint.slice(end));
 if(tail&&!/^[/.?&=#,:]/.test(tail))return null;
 pieces.push(tail);
 return names.size&&!MARKER_TEXT.test(pieces.join(''))?names:null;
}
// #2826: only these whole words can supply an endpoint variable. Check the
// substitution as written (including its delimiters), literals after quote removal.
function endpointValue(word,raw,offset=0){
 if(word.open||word.dialect)return false;
 const value=word.v.slice(offset);
 if(!word.expand)return !/^-|[\s$`*?[\]{}]/.test(value);
 const sub=word.exps?.length===1&&word.exps[0];
 if(sub?.kind!=='cmd')return false;
 const source=raw.slice(offset);
 // Only assignments may quote the substitution or use backquotes.
 if(!offset)return source==='$('+sub.code+')';
 return (source===value||source==='"'+value+'"')&&(value==='$('+sub.code+')'||value==='`'+sub.code+'`');
}
// A redirect on done, fi or } feeds reads inside that compound only. Walk
// backwards so the closing command's redirects are known at the read.
function* commandsWithInputs(code){
 const groups=[],list=commands(lex(code));
 for(let i=list.length-1;i>=0;i--){
  const cmd=list[i];
  if(cmd.scope){
   if(cmd.scope===')')groups.push({kind:'(',redirs:list[i+1]?.words?.length===0?list[i+1].redirs:[]});
   else if(groups.at(-1)?.kind==='(')groups.pop();
   continue;
  }
  const ws=cmd.words.map(w=>w.v),close=ws[0]==='}'?'{':CLOSES[ws[0]];
  if(close)groups.push({kind:close,redirs:cmd.redirs});
  yield {cmd,ws,groups};
  for(const v of ws){
   if(['do','then','else','elif','!'].includes(v))continue;
   const open=v==='{'?'{':OPENS[v];
   if(!open||groups.at(-1)?.kind!==open)break;
   groups.pop();
  }
 }
}
function runtimeInput(cmd,groups){
 let runtime=cmd.start==='|'||cmd.start==='|&'||groups.some(g=>g.kind==='loop');
 for(const r of cmd.redirs.concat(groups.flatMap(g=>g.redirs))){
  if(!r.op.startsWith('<'))continue;
  if(r.op!=='<'||r.fd>0||!r.target?.v.startsWith('<(')||!r.target.subs?.length)return false;
  runtime=true;
 }
 return runtime;
}
// A name in a path or an option (-R) is not a shell identifier. Consume
// plain references first, and include names attached to -v and -a.
function mentionsEndpoint(text,names){
 for(const m of text.matchAll(/\$(?:[A-Za-z_]\w*|\{[A-Za-z_]\w*(?::\?)?\})|(?<!\w)(?:-[va])?([A-Za-z_]\w*)/g)){
  if(!names.has(m[1]))continue;
  const prev=text[m.index-1],next=text[m.index+m[0].length]??'';
  if((prev==='/'||prev==='.')&&(!next||/[/.\s;|&]/.test(next)))continue;
  if(prev==='-'&&/\s/.test(text[m.index-2]??'')&&(!next||/[=\s]/.test(next)))continue;
  return true;
 }
 return false;
}
// Account for every identifier, irrespective of which builtin might use it.
// Blank only the name at an allowed definition, leaving its value and all
// other occurrences (including later commands) subject to the same check.
function endpointSources(code,names,depth=0){
 const text=unquoted(code);
 // A marker word anywhere in the command (including nested shell code)
 // keeps a split endpoint unread even if no assignment names it. Inspect
 // the code of substitutions, never the output they produce at run time.
 if(depth>INNER_DEPTH||MARKER_TEXT.test(text))return false;
 // IFS changes word boundaries, and an indirect expansion or an ANSI-C
 // escape can name a variable without spelling it.
 if(/\$\{!|\bIFS\b/.test(text)||/\bIFS\b|\$'/.test(code))return false;
 const rest=code.split(''),raw=w=>w.start===undefined?'':code.slice(w.start,w.adjacent);
 const blank=(at,length)=>rest.fill(' ',at,at+length);
 for(const {cmd,ws,groups} of commandsWithInputs(code)){
  let k=0;
  while(['do','then','else','elif','!','if','while','until','{'].includes(ws[k]))k++;
  const run=ws[k],args=cmd.words.slice(k+1);
  const declared=['export','local','declare','readonly'].includes(run);
  const assigns=declared?args:cmd.words.slice(k);
  if(assigns.every(w=>ASSIGNED.test(raw(w)))){
   for(const w of assigns){
    const [prefix,name]=ASSIGNED.exec(raw(w));
    if(!names.has(name))continue;
    if(code[w.adjacent]==='('||!endpointValue(w,raw(w),prefix.length))return false;
    blank(w.start,name.length);
   }
  }else if(run==='for'&&names.has(ws[k+1])&&ws[k+2]==='in'){
   const values=args.slice(2);
   if(!values.length||values.length>1&&values.some(w=>w.expand)||
      !values.every(w=>endpointValue(w,raw(w))))return false;
   blank(args[0].start,raw(args[0]).length);
  }else if(run==='read'&&names.has(ws.at(-1))&&(args.length===1||args.length===2&&args[0].v==='-r')){
   if(!runtimeInput(cmd,groups))return false;
   blank(args.at(-1).start,raw(args.at(-1)).length);
  }
  for(const {cw} of commandReadings(ws.slice(k))){
   // Source and eval can set names the caller cannot see.
   if(['eval','source','.'].includes(cw[0]))return false;
   for(const inner of ownCode(cmd,cw)){
    const w=cmd.words.find(w=>w.v===inner&&!w.expand);
    if(!w)continue;
    if(!endpointSources(inner,names,depth+1))return false;
    blank(w.start,raw(w).length);
   }
  }
  for(const w of cmd.words){
   if(!w.subs?.length)continue;
   const source=raw(w);
   for(const e of expansionsIn(source).exps){
    if(e.kind!=='cmd')continue;
    const sub=source[e.at]==='`'?'`'+e.code+'`':'$('+e.code+')';
    if(!source.startsWith(sub,e.at))continue;
    if(!endpointSources(e.code,names,depth+1))return false;
    blank(w.start+e.at,sub.length);
   }
  }
 }
 return !mentionsEndpoint(unquoted(rest.join('')),names);
}
// #2826: only the hook sees an unquoted variable in an endpoint. Keep the argv table, the
// readings of an unknown program as gh, and the refusals for words supplied by runners intact.
function hookWrite(cw,tokens,code,lead,query,sources){
 const shell=tokens.map(t=>shellOf(t,code)),hit=ghWriteShape(cw,{shell,lead,query});
 if(hit?.row!=='unread'||base(tokens[0]?.v??'')!=='gh'||isXargs(lead))return hit;
 const call=apiWords(cw,shell),ep=call?.endpoint;
 if(!ep?.split||call.extra||hit.what!==`gh api ${ep.text}`||writeMarker(cw,shell))return hit;
 // The endpoint is known to split. Any second such word can introduce options of its own.
 const at=shell.findIndex(s=>s.split);
 if(shell.some((s,i)=>i!==at&&s.split))return hit;
 const token=tokens[at];
 if(!token?.exps?.some(e=>e.split&&e.kind==='var')||
    token.exps.some(e=>e.many||e.kind!=='var'))return hit;
 const endpoint=code.slice(token.start,token.adjacent).replace(/\\\n/g,'');
 const names=endpointNames(endpoint);
 return names&&sources(code,names)?null:hit;
}
export function writeCalls(command,depth=0,{cwd,count}={}){
 if(typeof command!=='string'||!WRITE_HINT.test(command))return [];
 const query=queryFileReader(command,cwd),checked=new Map();
 // Repeated calls with the same endpoint names share the whole-script
 // check. Also check a runner's own reading of its nested shell code.
 const sources=(code,names)=>{
  const key=[...names].join(',');
  if(!checked.has(key))checked.set(key,endpointSources(command,names));
  return checked.get(key)&&(code===command||endpointSources(code,names));
 };
 return ghVisit(command,depth,(cw,tokens,code,lead)=>hookWrite(cw,tokens,code,lead,query,sources),WRITE_WORD,GH_WRITE,count).map(w=>w===DEEP?{row:'unread',what:'deep'}:w===CHOSEN?{row:'unread',what:'chosen'}:w);
}
/** The hook decision on a Bash command holding a gh call of the table of src/gh-api-write.mjs: a deny naming the first
 * one, or null. The merge kind follows ASC_MERGE_GUARD (with the rest of the merge guard); the others, like the shim's
 * rows, have no switch. enqueuePullRequest is left to mergeDecision and mergeEvidenceDecision. */
export function ghWriteDecision(input,options={}){
 const command=bash(input);
 if(command===null)return null;
 const off=OFF.test((options.env??process.env).ASC_MERGE_GUARD??'');
 const hits=writeCalls(command,0,{cwd:input.cwd}).filter(w=>!(off&&w.row==='merge'));
 // a script file's code (options.script): a call that is not read does not hide a write read after it
 const hit=(options.script?hits.find(w=>w.row!=='unread'):undefined)??hits[0];
 if(!hit)return null;
 const what=hit.what==='deep'?'入れ子（sh -c・eval・$(…)・`…`等）が深いか読み方が多すぎて読み切れない`gh`の呼出し':hit.what==='chosen'?'命令の名前、またはsubcommandなど操作を選ぶ語を、変数・引用していないglob・中括弧の展開でshellが実行時に変え、`gh`の書換えになり得る呼出し':`\`${hit.what}\``;
 return guided('deny',WRITE_KIND[hit.row],`ASCのGitHubの書換えの確認：${what}は止めた。${WRITE_ROWS[hit.row]}ため。${howOf(WRITE_KIND[hit.row])}`);
}
const QUEUE_NOTE=`merge queueに入れる\`gh api graphql\`の\`enqueuePullRequest\`は、\`gh pr merge\`と同じく合格したmerge-checkの記録と照合する（${GRANT}の「合格の記録の照合」）`;
const QUEUE_REASON={
 unreadable:`ASCのmergeの照合：\`gh api graphql\`のquery、またはその変数の値を命令の文字から読めない（\`--input\`、\`-F <名前>=@<file>\`・\`@-\`、値を命令の文字から決められない変数・command置換、引用しない変数（語が増え得る。同じBashの命令の前で字句の値を入れた変数は値として読む）、hookの知らないoption）。${QUEUE_NOTE}ため、照合できない形は実行しない。${howOf('merge.queue.unreadable')}`,
 unbound:`ASCのmergeの照合：\`enqueuePullRequest\`を、merge-checkの\`mergeQueue\`項目の\`next\`が示す形（入力が\`pullRequestId\`（PRのnode id）と\`expectedHeadOid\`（確認済みの完全なSHA）だけで、1回だけ呼ぶ）で読めない。${QUEUE_NOTE}ため、${howOf('merge.queue.unbound')}`,
 chosen:`ASCのmergeの照合：命令の名前、またはsubcommandなど操作を選ぶ語を、変数・引用していないglob・中括弧の展開でshellが実行時に変え、\`gh api graphql\`の\`enqueuePullRequest\`になり得るかを命令の文字から確かめられない。${QUEUE_NOTE}ため、${howOf('merge.queue.chosen')}`,
 deep:`ASCのmergeの照合：\`gh … api\`を含み得るコードが、入れ子（sh -c・eval・$(…)・\`…\`等）の読む深さ（3段）を超えるか読み方が多すぎて読み切れず、\`enqueuePullRequest\`を含むかを確かめられない。${QUEUE_NOTE}ため、${howOf('merge.queue.deep')}`,
};

const enabled=(input,options)=>input?.tool_name==='Bash'&&typeof input.tool_input?.command==='string'&&HINT.test(input.tool_input.command)&&!OFF.test((options.env??process.env).ASC_MERGE_GUARD??'');
const SECTION_NOTE=`（${GRANT}の「許可されたmergeの直前」「許可されたmergeの実行」）`;
const DENY_REASON={
 missing:`ASCのmergeの期待HEAD拘束：\`gh pr merge\`に\`--match-head-commit <確認済みの完全HEAD>\`が無い。確認の後に別のpushが入ったHEADをmergeし得るため、このままでは実行しない。mergeの許可が無ければmergeしない。`,
 invalid:`ASCのmergeの期待HEAD拘束：\`--match-head-commit\`には完全なcommit ID（40桁または64桁の16進）が必要である。command置換は空になり得るため使えない。`,
 live:`ASCのmergeの期待HEAD拘束：同じ命令にremoteを読む呼出しか、入れ子が深く解析できないコードがあり、確認済みのHEADと取り直した値を区別できない。`,
};
// #2330: a merge in code below the depth read; the variable note does not apply to it.
const DEEP_REASON=`ASCのmergeの期待HEAD拘束：\`gh pr merge\`を含み得るコードが、入れ子（sh -c・eval・$(…)・\`…\`等）の読む深さ（3段）を超えて読み切れず、期待HEADの拘束とmerge-checkの記録を確かめられない。${howOf('merge.deep')}${SECTION_NOTE}。`;
// #2640 (step 2): gh whose command or subcommand is filled at run time; the variable note does not apply to it.
const CHOSEN_REASON=`ASCのmergeの期待HEAD拘束：\`gh\`のcommand・subcommand・その前のoptionの語が、xargs・find・parallelの入力、コマンド置換か変数で実行時に決まり、\`gh pr merge\`になり得る（引用していないglob・中括弧の展開でshellが語を変える場合と、命令の名前の語をshellが変える場合も同じ）。期待HEADの拘束とmerge-checkの記録を確かめられないため、実行しない。${howOf('merge.chosen')}${SECTION_NOTE}。`;
// #2640 (step 2, re-check N4): a word whose end differs between shells; the variable note does not apply to it.
const DIALECT_REASON=`ASCのmergeの期待HEAD拘束：二重引用符の中の\`\${…}\`にある\`'\`・\`$'\`で、語の終わりがbashとzsh・dash・POSIX modeのbashとで違い、その後ろの命令を読めない。\`gh pr merge\`を含み得るので、期待HEADの拘束とmerge-checkの記録を確かめられず、実行しない。${howOf('merge.dialect')}${SECTION_NOTE}。`;
// #2314: the hook then compares the HEAD with the evidence of a passed merge-check, which a variable (${HEAD:?}) cannot give.
const VARIABLE_NOTE=`変数が空なら拘束されない。${howOf('merge.head')}。hookは合格したmerge-checkの記録とHEADを照合するため、変数（\${HEAD:?}の形を含む）では照合できず拒否する${SECTION_NOTE}。同じBashの命令でmergeの前に字句の完全なSHAを代入した変数（\`H=<SHA>; … --match-head-commit "$H"\`）は、そのSHAとして照合する。mergeを含む命令まで（loop内ならloop全体）が program・代入・字句の for・echo・cd・単純な文字列やfileの検査（\`[ … ]\`・\`test\`）等だけの時に限る。\`&&\`の後の代入は、mergeまで\`&&\`で続くか、先頭のcdの直後で移動先の絶対pathが字句で書かれ、判定時にそのdirectoryがある時に読む。pipe・\`( )\`・ifやloopの中の代入、ほかの builtin・算術・\`${'$'}{H:…}\` 等の形がある時は読まない。`;
const ADMIN_REASON=`ASCのmergeの確認：\`gh pr merge --admin\`は、branch保護・必須checkを迂回してmergeする。ASCの手順はこの迂回を使わない${SECTION_NOTE}。利用者が迂回を求めた場合だけ実行する（確かめられない実行では行わない）。`;

/** The hook decision on a tool call: a deny for a `gh pr merge` without a full --match-head-commit, an ask for one with
 * --admin, else null. options.env: the environment (default process.env). */
const UNREAD_HEADS=new Set(['deep','chosen','dialect']);
export function mergeDecision(input,options={}){
 if(input?.tool_name!=='Bash'||typeof input.tool_input?.command!=='string'||OFF.test((options.env??process.env).ASC_MERGE_GUARD??''))return null;
 let ask=null,unread=null;
 if(enabled(input,options)){
  const calls=mergeCalls(input.tool_input.command);
  // a script file's code (options.script): a call whose words are not read does not hide a merge read after it (it is
  // given only where nothing else is found; the caller drops it: code that only cannot be read is not refused)
  const unbound=(options.script?calls.find(c=>c.head!=='ok'&&!UNREAD_HEADS.has(c.head)):undefined)??calls.find(c=>c.head!=='ok');
  const refusal=unbound=>unbound.head==='deep'?guided('deny','merge.deep',DEEP_REASON):unbound.head==='chosen'?guided('deny','merge.chosen',CHOSEN_REASON):unbound.head==='dialect'?guided('deny','merge.dialect',DIALECT_REASON):guided('deny','merge.head',`${DENY_REASON[unbound.head]}${VARIABLE_NOTE}`);
  if(unbound&&!(options.script&&UNREAD_HEADS.has(unbound.head)))return refusal(unbound);
  if(unbound)unread=refusal(unbound);
  if(calls.some(c=>c.admin))ask=guided('ask','merge.admin',ADMIN_REASON);
 }
 // #2536: an enqueuePullRequest that cannot be read is refused; a bound one is compared by src/merge-evidence.mjs.
 // a script file's call whose program is named at run time (chosen) is not read, as merge.chosen is not (review:
 // CodeRabbit: the local script G=echo; "$G" api graphql --input q.json is not newly refused)
 const queues=queueCalls(input.tool_input.command,0,{cwd:input.cwd}).filter(q=>q.problem&&!(options.script&&q.problem==='chosen'));
 const queued=(options.script?queues.find(q=>q.problem==='unbound'):undefined)??queues[0];
 const q=queued?guided('deny',`merge.queue.${queued.problem}`,QUEUE_REASON[queued.problem]):null;
 // a script file's code: a query not read (unreadable, deep) does not hide a merge read in it (--admin asks)
 if(q&&!(options.script&&queued.problem!=='unbound'))return q;
 return ask??unread??q;
}

/** The merge sections as additionalContext text for a Bash command holding `gh pr merge`, or ''. options.packageRoot:
 * the package whose reference is read; options.env as for mergeDecision. */
export function mergeGuidance(input,options={}){
 if(!enabled(input,options)||!mergeCalls(input.tool_input.command).length)return '';
 const given=MERGE_SECTIONS.map(s=>guidanceOf(s,...(options.packageRoot?[options.packageRoot]:[]))).filter(Boolean);
 return given.map(g=>`ASCの案内（${g.source}。\`gh pr merge\`の直前に毎回示す）\n${g.text}`).join('\n\n');
}

// --- The moments of a PR submission and of a review launch (guidance only) ---
export const REQUEST='skills/asc/references/review-request.md';
// Each section is given whole (under GUIDANCE_MAX_BYTES, held by a test); a lead names one block of a section.
// once: given once per session (or subagent; options.once decides; again after compaction or /clear), else each time.
export const SUBMIT_SECTIONS=[
 {id:'submit-record',heading:'依頼文と提出',lead:'許可されたDraft PR提出とCI確認を行い',file:REQUEST},
 {id:'submit-criteria',heading:'完了の基準の照合',file:REVIEW,note:'PR本文の欠けは`gh pr edit`で直す'},
];
// #2179: a launch used to get three sections (what a request holds, the order of the routes, the model paragraph) and the
// model-selection rule: about 3.4k tokens that reached the model with the review's result, after the request was written
// and the route taken (no parent of 18 measured trials launched again after them). Now: the points of the request come
// with risk-check's `review`, before the launch (src/risk-check.mjs); a failed launch says itself what to do and where
// the routes are (the CLI's output, also on a Host without hooks), and route 2's limits and PR record come with the
// outputs where route 2 is chosen, prepared and recorded (host-session.mjs route2Rule; independent review M1); and only a launch that names a model gets the model
// paragraph (#2260: ASC decides the model, opus for Claude Code; Codex needs --model; route 2 uses the model in route 1's
// status.json), once per session.
export const REVIEW_LAUNCH_SECTIONS=[
 {id:'review-model',heading:'一括実行',lead:'独立レビューのモデルは',file:'skills/asc/references/host-session.md',once:true},
];
// #2295: the same words in the same order as /\bgh\b[\s\S]*\b(?:create|new)\b/, in linear time (after).
const SUBMIT_HINT={test:after(/\bgh\b/,/\b(?:create|new)\b/g)},LAUNCH_HINT=/\bhost-session\b/;
const HELP=v=>v==='-h'||v==='--help';
// gh pr create options that take the next word.
const CREATE_VALUE=/^(?:-B|--base|-H|--head|-T|--template|-a|--assignee|-l|--label|-m|--milestone|-p|--project|-r|--reviewer|-t|--title|--recover)$/;
/** Whether one command (after wrappers) writes a PR: `gh pr create|new`, not its help or --dry-run (nothing is written). */
export function submitCall(cw){
 if(!cw.length||base(cw[0])!=='gh')return false;
 const pos=[],flags=[];
 for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])||CREATE_VALUE.test(cw[i])){i++;continue;}(cw[i].startsWith('-')?flags:pos).push(cw[i]);}
 return pos[0]==='pr'&&['create','new'].includes(pos[1])&&!flags.some(v=>HELP(v)||v==='--dry-run'||/^--dry-run=(?!false$)/.test(v));
}
/** Whether one command (after wrappers) starts the ASC CLI's host-session (ascCommandAt of src/bash-writes.mjs), not its help. */
export function hostSessionCall(cw){
 const k=ascCommandAt(cw);
 return k>=0&&cw[k]==='host-session'&&!cw.slice(k+1).some(HELP);
}
/** Whether one command starts a host-session that names its model (`--model <m>` or `--model=<m>` among its own words;
 * not the recording of a subagent's review, `--complete`, which starts nothing). */
export function modelNamedLaunch(cw){
 if(!hostSessionCall(cw))return false;
 const args=cw.slice(ascCommandAt(cw)+1);
 return !args.includes('--complete')&&args.some(a=>a==='--model'||a.startsWith('--model='));
}
// #2224: a launch with the CLI path in a variable (`A=…/asc.mjs; node $A host-session …`, 1 of 20 v0.5.408 trials) got
// none of its sections. With resolve, a word that is only `$NAME` or `${NAME}` (bare or in double quotes, as written) takes
// the value of an earlier command of the same code that only assigns (also `export`) fixed text: no $ or ` in it, else the
// name is dropped, as by `unset`. Not resolved: a variable from outside or from a substitution, a prefix assignment of the
// same command (the shell expands the old value), one inside ( … ), and a bare reference whose value would split or glob.
// Used only for guidance (the launch, model, step and merge-grant rules); a decision (mergeCalls) never reads it: it reads
// the stricter resolution of src/literal-vars.mjs (#2719).
const ASSIGNED=/^([A-Za-z_]\w*)=/,REFERENCE=/^("?)\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})\1$/;
function assign(known,cmd){
 const v=cmd.words.map(w=>w.v);
 if(v[0]==='unset'){for(const name of v.slice(1))known.delete(name);return;}
 const list=v[0]==='export'?cmd.words.slice(1):cmd.words;
 if(v[0]!=='export'&&!list.every(w=>ASSIGNED.test(w.v)))return;
 for(const w of list){const m=ASSIGNED.exec(w.v);if(!m)continue;if(w.expand)known.delete(m[1]);else known.set(m[1],w.v.slice(m[0].length));}
}
function resolved(w,code,known){
 const m=w.expand&&w.start!==undefined?REFERENCE.exec(code.slice(w.start,w.adjacent)):null;
 const value=m?known.get(m[2]??m[3]):undefined;
 return value!==undefined&&(m[1]||/^[^\s*?[]+$/.test(value))?value:w.v;
}
// Whether pick holds for a simple command of a Bash command (also inside sh -c, eval and substitutions, below depth 3).
function anyCommand(command,pick,depth=0,resolve=false){
 let known=new Map();const scopes=[];
 for(const cmd of commands(lex(command))){
  if(cmd.scope){if(cmd.scope==='('){scopes.push(known);known=new Map(known);}else if(scopes.length)known=scopes.pop();continue;}
  const words=cmd.words.map(w=>resolve?resolved(w,command,known):w.v);
  const rds=commandReadings(words[0]==='do'?words.slice(1):words);
  if(rds.some(({cw})=>pick(cw))||[...new Set(rds.flatMap(({cw})=>innerCode(cmd,cw,depth)))].some(code=>anyCommand(code,pick,depth+1,resolve)))return true;
  if(resolve)assign(known,cmd);
 }
 return false;
}
const bash=input=>input?.tool_name==='Bash'&&typeof input.tool_input?.command==='string'?input.tool_input.command:null;
// The sections as additionalContext text. PreToolUse context reaches the model with the result of the call, so it
// serves the steps after it (the PR body, the review's result), not a check before the call.
const give=(sections,moment,options)=>sections.map(s=>({s,g:guidanceOf(s,...(options.packageRoot?[options.packageRoot]:[]))}))
 .filter(({s,g})=>g&&(!s.once||(options.once?.(s.id,g.text)??true)))
 .map(({s,g})=>`ASCの案内（${g.source}。${moment}に${s.once?'このsessionで1回だけ':'毎回'}示す${s.note?`。${s.note}`:''}）\n${g.text}`).join('\n\n');

/** The submission sections for a Bash command holding `gh pr create|new`, or ''. options as for mergeGuidance;
 * ASC_SUBMIT_GUIDANCE=0 (or off, false, no) turns it off. */
export function submitGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!SUBMIT_HINT.test(command)||switchedOff((options.env??process.env).ASC_SUBMIT_GUIDANCE))return '';
 return anyCommand(command,submitCall)?give(SUBMIT_SECTIONS,'PRの作成（`gh pr create`）',options):'';
}

/** The model paragraph for a Bash command starting a `host-session` that names a model, or '' (a plain launch gets
 * nothing: #2179). options.once(id): whether a section given once per session is still to be given (it marks it given;
 * default: always). ASC_REVIEW_GUIDANCE=0 turns it off. */
export function reviewLaunchGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!LAUNCH_HINT.test(command)||switchedOff((options.env??process.env).ASC_REVIEW_GUIDANCE))return '';
 return anyCommand(command,modelNamedLaunch,0,true)?give(REVIEW_LAUNCH_SECTIONS,'`host-session`の起動（`--model`を付けたとき）',options):'';
}

// #2217: the output directory of a `host-session claude-subagent --complete <dir>` call, or null. An absolute path; a
// relative one or one starting with $PWD only when the hook's cwd is the command's (no cd or pushd in the command). Any
// other variable or substitution is not resolved.
function completeDirectory(cw,cwd,moves){
 const k=ascCommandAt(cw);
 if(k<0||cw[k]!=='host-session'||cw[k+1]!=='claude-subagent'||cw[k+2]!=='--complete'||typeof cw[k+3]!=='string')return null;
 const given=cw[k+3],relative=!path.isAbsolute(given);
 if(relative&&(moves||typeof cwd!=='string'))return null;
 const dir=given.replace(/^\$(?:PWD|\{PWD\})(?=\/|$)/,()=>cwd);
 return dir.includes('$')||dir.includes('`')||!dir?null:path.resolve(cwd??'/',dir);
}
/** The authorization remediation rules for a Bash command recording a prepared initial subagent review whose diff
 * changes authorization, or ''. The context reaches the model with the command's result, which a pipe (`| tail`,
 * `| grep`) cannot cut. Read only: status.json and the diff in the output directory. */
export function reviewCompleteGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!/--complete\b/.test(command)||!LAUNCH_HINT.test(command)||switchedOff((options.env??process.env).ASC_REVIEW_GUIDANCE))return '';
 const dirs=[],moves=/(?:^|[\s;&|(])(?:cd|pushd|popd)(?=\s|$|;)/.test(command);
 anyCommand(command,cw=>{const d=completeDirectory(cw,input.cwd,moves);if(d)dirs.push(d);return false;});
 // Every `--complete` of the call is checked: one that qualifies is enough (`--complete A && --complete B`).
 for(const dir of dirs){
  let state,real;try{real=fs.realpathSync(dir);state=JSON.parse(fs.readFileSync(path.join(real,'status.json'),'utf8'));}catch{continue;}
  // The directory host-session recorded must be this one (a copied status.json names another, which --complete refuses).
  if(state?.schema!=='asc-host-session/v1'||state.host!=='claude-subagent'||state.status!=='prepared'||state.review?.kind!=='initial'||state.outputDir!==real)continue;
  if(reviewChangesAuthorization(state))return authorizationRemediationText(...(options.packageRoot?[options.packageRoot]:[]));
 }
 return '';
}

// --- #2179: the blocks of the change sections that only one kind of command needs (guidance only) ---
// The edit-context hook gives 実装と検証の実行 and テストを足すとき without these blocks (SECTIONS leads of
// src/guidance-section.mjs); each comes once per session (or subagent) with the result of the first such command:
// the ASC CLI's worktree-verify (the paragraph is about its result), and a look at CI: gh pr checks, gh run, gh pr view
// asking for statusCheckRollup, and the ASC CLI's merge-check (it reads the required checks).
// ASC_STEP_GUIDANCE=0 (or off, false, no) turns it off.
const ascCall=name=>cw=>{const k=ascCommandAt(cw);return k>=0&&cw[k]===name&&!cw.slice(k+1).some(HELP);};
function ciCall(cw){
 if(ascCall('merge-check')(cw))return true;
 if(!cw.length||base(cw[0])!=='gh'||cw.some(HELP))return false;
 const pos=[];for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])){i++;continue;}if(!cw[i].startsWith('-'))pos.push(cw[i]);}
 return pos[0]==='pr'&&(pos[1]==='checks'||pos[1]==='view'&&cw.some(a=>/statusCheckRollup/.test(a)))||pos[0]==='run'&&['watch','view','list','ls','rerun'].includes(pos[1]);
}
const GH_CI=after(/\bgh\b/,/\b(?:checks|run|statusCheckRollup)\b/g);
export const STEP_SECTIONS=[
 {id:'step-verify',heading:'実装と検証の実行',lead:'任意の `worktree-verify',file:IMPLEMENTATION,once:true,call:ascCall('worktree-verify'),hint:/\bworktree-verify\b/,moment:'`worktree-verify`'},
 // #2295: /\bgh\b[\s\S]*\b(?:checks|run|statusCheckRollup)\b|\bmerge-check\b/ in linear time (after)
 {id:'step-ci',heading:'テストを足すとき',lead:'CIの遅さや費用が',file:IMPLEMENTATION,once:true,call:ciCall,hint:{test:s=>/\bmerge-check\b/.test(s)||GH_CI(s)},moment:'CIの確認（`gh pr checks`・`gh run`・`merge-check`等）'},
];
/** The step blocks for a Bash command holding their command, or ''. A block already given in this session (options.once)
 * is not given again; checked only after the cheap text hint. */
export function stepGuidance(input,options={}){
 const command=bash(input);
 if(command===null||switchedOff((options.env??process.env).ASC_STEP_GUIDANCE))return '';
 const hit=STEP_SECTIONS.filter(s=>s.hint.test(command)&&anyCommand(command,s.call,0,true));
 return hit.map(s=>give([s],`${s.moment}の結果と一緒`,options)).filter(Boolean).join('\n\n');
}

// --- #2179: the two rules that left the entry (src/rule-delivery.mjs; guidance only, once per session or subagent) ---
// merge-grant: with the result of the first `gh pr` command (view, checks, create, merge...; not its help): the read of a
// PR comes before a decision to merge or to ask for a grant. A command running the ASC CLI's merge-check before a merge
// (no --after-merge, no help) whose stderr is not thrown away gives nothing here and marks the rule given: merge-check
// prints the same blocks itself (on stderr, also on a Host without hooks). Any other merge-check (--after-merge prints
// the post-merge rules only; a command with any redirection or capture, which may throw stderr away or keep it from the
// model: stderr to the null device or a file, stdout to the null device with `2>&1`, `|&`, `$(…)`) counts as a `gh pr` command and the hook gives the rule (review
// M1, N1), and so does one that may not run (MAY_NOT_RUN): a wrong guess gives the rule once more, never drops it.
// model-selection: with the result of the first subagent launch (Agent or Task, any type; a `host-session` with --model). Later launches
// follow it; a prompt that speaks of delegation gets it before any launch (src/prompt-context.mjs).
// options.once(id) marks the rule given (given(id) only reads); options.read(text): the block is already in the Context.
function ghPrCall(cw){
 if(!cw.length||base(cw[0])!=='gh'||cw.some(HELP))return false;
 const pos=[];for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])){i++;continue;}if(!cw[i].startsWith('-'))pos.push(cw[i]);}
 return pos[0]==='pr'&&pos.length>1;
}
// #2295: /\bgh\b[\s\S]*\bpr\b|\bmerge-check\b/ in linear time (after)
const GH_PR=after(/\bgh\b/,/\bpr\b/g),GH_PR_HINT={test:s=>/\bmerge-check\b/.test(s)||GH_PR(s)};
// Any redirection (>, >>, 2>, &>, >&, 2>&1...), a pipe of stderr (|&) or a command substitution anywhere in the command.
const STDERR_MAYBE_LOST=/>|\|&|\$\(|`/;
// A merge-check that may not run (review r4 M1): after && or || or ;, in a list or a compound command
// (`gh pr checks 1 --watch && merge-check …`, `if …; then merge-check …; fi`). Only a merge-check that is the whole
// command (a pipe of its stdout aside) marks the rule given. A lone & runs it in the background (review r5 L4).
const MAY_NOT_RUN=/&|\|\||;|\n|(?:^|\s)(?:if|then|else|elif|while|until|for|do|case)(?=\s)/;
const mergeCheckBefore=cw=>ascCall('merge-check')(cw)&&!cw.includes('--after-merge');
// Review (final HEAD) M1: a merge-check whose CLI path does not resolve prints nothing. A path word must name an existing
// file (relative to the hook's cwd; one with $, ~ or ` cannot be checked and does not mark); a bare name (on PATH, npx) is
// taken as it is. Argument errors are covered by the CLI, which prints the rules before it reports the usage.
const cliPresent=(cw,cwd)=>{const w=cw[ascCommandAt(cw)-1]??'';if(!w.includes('/'))return true;if(/[$~`]/.test(w))return false;try{return fs.statSync(path.resolve(typeof cwd==='string'?cwd:process.cwd(),w)).isFile();}catch{return false;}};
const giveRule=(id,moment,options)=>{
 if(options.once?.given?.(id))return '';
 const text=ruleText(id,{moment,read:options.read,packageRoot:options.packageRoot});
 // Marked also when every block was read already (text ''): nothing is left to give in this session.
 // #2325: an empty text reaches nobody and needs no delivery: marked delivered.
 return (options.once?.(id,text,{delivered:!text})??true)?text:'';
};
export function grantGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!GH_PR_HINT.test(command))return '';
 if(!STDERR_MAYBE_LOST.test(command)&&!MAY_NOT_RUN.test(command)&&input?.tool_input?.run_in_background!==true&&anyCommand(command,cw=>mergeCheckBefore(cw)&&cliPresent(cw,input?.cwd))){
  // This synchronous CLI emits the existing rule to stderr. Track that future text
  // as pending; only its actual result can establish delivery.
  if(!options.once?.given?.('merge-grant'))options.once?.('merge-grant',actionRules('merge',options.packageRoot));
  return '';
 }
 return anyCommand(command,cw=>ghPrCall(cw)||ascCall('merge-check')(cw),0,true)?giveRule('merge-grant','最初の`gh pr`の操作の結果と一緒に、このsessionで1回だけ示す。mergeの許可を求める・mergeする前に従う',options):'';
}
export function modelGuidance(input,options={}){
 const agent=input?.tool_name==='Agent'||input?.tool_name==='Task',command=bash(input);
 // #2179: a host-session launch without --model chooses nothing (ASC decides the reviewer's model), so it gets no rule
 // and leaves it for the first launch that does choose: an Agent or Task, or a host-session that names a model.
 if(!agent&&!(command!==null&&LAUNCH_HINT.test(command)&&anyCommand(command,modelNamedLaunch,0,true)))return '';
 return giveRule('model-selection','サブエージェントの最初の起動（Agent・モデルを指定した`host-session`）の結果と一緒に、このsessionで1回だけ示す。以後の起動はこれに従い、この起動が沿っていなければ利用者へ報告する',options);
}

// --- #2179 (owner decision 2026-12-15): the rule before the call ---
// The merge paragraph and the model-selection paragraph left the entry (SKILL.md keeps a pointer; worktree-create no
// longer prints them). The guidance above reaches the model with the call's result: a first subagent launch that names
// its model, in a session whose prompt held none of PROMPT_WORDS, ran before the model-selection rule arrived. So that
// call is refused once, and the reason (which the model reads before anything runs) holds the whole rule; the marker is
// the one the guidance and the prompt hook share, so the same call again runs and nothing is given twice. A session
// already shown the rule (a prompt, a launch) is not refused. Missing identifiers or unavailable marker storage require
// Host confirmation rather than repeated denial: the guidance with the result stays.
// #2716: a first `gh pr merge` is no longer refused to give the merge rule. The merge it would precede cannot run
// without merge-check unless the user turned that check off (ASC_MERGE_GUARD=0 or ASC_MERGE_EVIDENCE=0; then the entry
// names the Skill, hooksRegistered of src/action-rules.mjs) (mergeEvidenceDecision of src/merge-evidence.mjs refuses a merge without a passed merge-check for
// its HEAD, and mergeDecision one not bound to a HEAD), and merge-check prints the merge rule itself (src/action-rules.mjs
// on stderr), so the refusal only cost a retry. grantGuidance still gives it with the first `gh pr` command's result.
const GATE={
 'model-selection':{moment:'モデルを指定したサブエージェントの起動（Agent・Taskの`model`、`host-session`の`--model`）の前に、このsessionで1回だけ示す',
  lead:`ASC: このサブエージェントの起動は実行していない。モデル選択の規則をこのsessionでまだ示していないので、先に示す。次の${howOf('gate.model-selection')}（再実行はこの理由では止めない）。`},
};
/** The ids of the rules a call needs before it runs (#2716: only 'model-selection' is left; a list, so that a rule
 * shown earlier never lets a call past another one not shown yet: astra H1). */
export function gatedRules(input,options={}){
 const command=bash(input),ids=[];
 // An Agent or Task launch that names its model (the moment a model is chosen). One that names none is not refused
 // (#2186: ordinary subagent launches are never stopped); the rule comes with its result as before (modelGuidance).
 // #2313: the route-2 Reviewer (asc-independent-reviewer) launched with the model host-session recorded when it prepared
 // the request the prompt names (status.json agentModel; options.preparedModel reads it) chose nothing: ASC chose it.
 // Any other model, an older record without it, or a record that cannot be read is gated as before.
 if(input?.tool_name==='Agent'||input?.tool_name==='Task'){
  const t=input.tool_input,model=typeof t?.model==='string'?t.model.trim():'';
  if(model&&!(t.subagent_type==='asc-independent-reviewer'&&typeof options.preparedModel==='function'&&options.preparedModel(t.prompt)===model))ids.push('model-selection');
 }
 else if(command!==null&&LAUNCH_HINT.test(command)&&anyCommand(command,modelNamedLaunch,0,true))ids.push('model-selection');
 return ids;
}
/** The first of gatedRules, or null. */
export const gatedRule=(input,options={})=>gatedRules(input,options)[0]??null;
// A call of the same response as the call that showed the rule runs before the model reads that result (Claude Code
// runs the calls of one response one after another: x2179j, two Agent launches in one response, the second ran with
// fable). It is refused too, with this short reason; the call of a later response runs.
const SIBLING={
 'model-selection':`ASC: このサブエージェントの起動は実行していない。モデル選択の規則（skills/asc/references/coordination.md#サブエージェントのモデル選択）を、同じ応答の別の呼出しの結果で示したところで、まだ読まれていない。次の応答で、その結果の${howOf('gate.model-selection')}（再実行は止めない）。`,
};
/** A deny ({decision, reason}) for the first call of a session that needs a rule not shown yet, or for a call of the same
 * response as that one, or null. options.once: onceGiven of src/edit-context.mjs (marking; source(id) is the tool_use_id
 * that set the marker); options.read: the block is already in the Context; options.sameResponse(toolUseId): whether
 * that call is in the same response as this one. */
export function ruleGate(input,options={}){
 const once=options.once;
 const needed=gatedRules(input,options);
 if(!needed.length)return null;
 if(!validNoticeContext(input,{requireTool:true})||typeof once?.given!=='function')return guided('ask','gate.unconfirmed',needed.map(id=>ruleText(id,{moment:GATE[id].moment,packageRoot:options.packageRoot})).join('\n\n')+'\nASC：識別情報がなく規則の配達を確認できない。今回の操作を確認してHostの通常の確認で許可する。');
 // (astra H1) Each rule the call needs is judged on its own: a rule shown earlier does not let the call past another
 // that is not, and every rule not shown yet goes into the one refusal (the retry is then judged on what is left).
 const shown=[],siblings=[],unconfirmed=[];
 for(const id of needed){
  // #2325 (completion criterion 2): a marker alone does not let the call through. Delivered (the transcript shows the
  // rule reached the model): runs, unless it is of the same response. Pending (the call that gave the rule is not over,
  // or its records are not written yet): refused with the short reason, as a call of the same response. Lost (that
  // call's hook was cancelled, its output never arrived): 'none', so the rule is given again here.
  const st=typeof once.state==='function'?once.state(id):once.given(id)?'delivered':'none';
  if(st==='unknown'){unconfirmed.push(ruleText(id,{moment:GATE[id].moment,packageRoot:options.packageRoot}));continue;}
  if(st==='pending'){siblings.push(SIBLING[id]);continue;}
  if(st==='delivered'){
   const earlier=once.source?.(id);
   if(earlier===null){unconfirmed.push(ruleText(id,{moment:GATE[id].moment,packageRoot:options.packageRoot}));continue;}
   if(earlier&&options.sameResponse?.(earlier)===true)siblings.push(SIBLING[id]);
   continue;
  }
  const text=ruleText(id,{moment:GATE[id].moment,read:options.read,packageRoot:options.packageRoot});
  // An exclusive marker may have been created by another hook since the initial read.
  // The losing call must wait for the rule too, even if the marker is already readable as delivered.
  const claim=once(id,text,{delivered:!text});
  if(claim===null){unconfirmed.push(text);continue;}
  if(!claim){
   if(text){
    const current=typeof once.state==='function'?once.state(id):once.given(id)?'delivered':'none';
    if(current==='unknown')unconfirmed.push(ruleText(id,{moment:GATE[id].moment,packageRoot:options.packageRoot}));
    else if(current==='none')shown.push(`${GATE[id].lead}\n${text}`);
    else siblings.push(SIBLING[id]);
   }
   continue;
  }
  // Other marker failures preserve the existing recovery behavior.
  if(!text)continue;
  shown.push(`${GATE[id].lead}\n${text}`);
 }
 if(unconfirmed.length&&!shown.length&&!siblings.length)return guided('ask','gate.unconfirmed',`ASC：規則の配達を確認できない。次の規則と今回の操作を確認してからHostの通常の確認で許可する。確認できなければ操作せず、${howOf('gate.unconfirmed')}。\n${unconfirmed.join('\n\n')}`);
 return shown.length||siblings.length||unconfirmed.length?guided('deny',[...needed.map(id=>`gate.${id}`),...(unconfirmed.length?['gate.unconfirmed']:[])],[...shown,...siblings,...unconfirmed].join('\n\n')):null;
}

// --- #2179: the entry rules of a worktree-create whose output is cut (guidance only, once per session or subagent) ---
// worktree-create prints the entry rules on stderr after its JSON (entryOutput of src/action-rules.mjs). Real-host runs
// piped that call (`worktree-create … 2>&1 | tail -20`, `| head -60`): a tail keeps only the end of the rules and a
// `2>/dev/null` none. A Bash command whose worktree-create call is piped, redirected or captured gets what the CLI
// prints (the rules, or the note naming the Skill) whole from the hook, with the call's result. A call that shows its
// whole output gets nothing here, and neither does a project whose read trigger does not start with worktree-create.
// (CodeRabbit on 16956f325) The cut is read from the simple command that runs the call (lex and commands of
// src/bash-writes.mjs, as anyCommand reads it): a line continuation does not end it, and the word in another command
// (`echo worktree-create; …`) is not the call. A call's output is cut when its command, or a group ( … ) or { …; }
// around it (or a compound command: if … fi, a loop … done, case … esac), pipes its stdout on (| or |&) or redirects an
// output to a file; `2>&1` and `>&2` only join the two
// streams, which the model still gets. A call inside a command substitution is captured (cut); one inside sh -c or eval
// is cut as the command that runs it is.
const ENTRY_DELIVERED='entry-rules';
const OUTPUT_REDIRECT=new Set(['>','>>','>|','&>','&>>','>&']);
const joins=r=>r.op==='>&'&&r.target&&!r.target.expand&&/^[12]$/.test(r.target.v);
// (CodeRabbit 3rd on 970122229) Tables without a prototype: a word such as `constructor` is no keyword.
const OPENS=Object.assign(Object.create(null),{if:'if',for:'loop',while:'loop',until:'loop',select:'loop',case:'case'}),CLOSES=Object.assign(Object.create(null),{fi:'if',done:'loop',esac:'case'});
const cutBy=(end,redirs)=>end==='|'||end==='|&'||redirs.some(r=>OUTPUT_REDIRECT.has(r.op)&&!joins(r));
/** The worktree-create calls of a Bash command: [{cut}] (also inside sh -c, eval and substitutions, below depth 3). */
function createCalls(command,depth=0,captured=false){
 let known=new Map();const scopes=[],groups=[],found=[];
 const cmds=commands(lex(command));
 const close=(g,cut)=>{if(!g)return;if(cut)for(const c of g.calls)c.cut=true;groups.at(-1)?.calls.push(...g.calls);};
 for(let i=0;i<cmds.length;i++){
  const cmd=cmds[i];
  if(cmd.scope){
   if(cmd.scope==='('){scopes.push(known);known=new Map(known);groups.push({kind:'(',calls:[]});continue;}
   if(scopes.length)known=scopes.pop();
   // A redirect after `)` comes as the next command without words.
   const next=cmds[i+1],after=next&&!next.scope&&!next.words.length?next:null;
   close(groups.at(-1)?.kind==='('?groups.pop():null,cutBy(after?after.end:cmd.end,after?after.redirs:[]));
   continue;
  }
  let words=cmd.words.map(w=>resolved(w,command,known));
  if(words[0]==='}'&&groups.at(-1)?.kind==='{'){close(groups.pop(),cutBy(cmd.end,cmd.redirs));continue;}
  if(words[0]==='{'){groups.push({kind:'{',calls:[]});words=words.slice(1);}
  // (CodeRabbit 2nd on #2313) A compound command (if … fi, for/while/until/select … done, case … esac) is a group too:
  // the pipe or redirect after its closing word cuts the calls inside it. The header of for, select and case is no command.
  if(CLOSES[words[0]]&&groups.at(-1)?.kind===CLOSES[words[0]]){close(groups.pop(),cutBy(cmd.end,cmd.redirs));continue;}
  // (CodeRabbit 5th on cddaf73c3) An opening word also right after then, else, do (`if a; then if b; then …; fi; fi`) or
  // `{`: each opens its own group, so the inner fi closes the inner one and the outer redirect reaches the call.
  let header=false;
  for(;;){
   while(['do','then','else','elif','!'].includes(words[0]))words=words.slice(1);
   if(words[0]==='{'){groups.push({kind:'{',calls:[]});words=words.slice(1);continue;}
   if(!OPENS[words[0]])break;
   groups.push({kind:OPENS[words[0]],calls:[]});
   if(['for','select','case'].includes(words[0])){header=true;break;}
   words=words.slice(1);
  }
  if(header){assign(known,cmd);continue;}
  const rds=commandReadings(words),own=cutBy(cmd.end,cmd.redirs),add=c=>{found.push(c);groups.at(-1)?.calls.push(c);};
  if(rds.some(({cw})=>ascCall('worktree-create')(cw)))add({cut:captured||own});
  if(depth<INNER_DEPTH){
   const subs=new Set(cmd.words.flatMap(w=>w.subs??[]));
   for(const code of new Set(rds.flatMap(({cw})=>innerCode(cmd,cw,depth))))
    for(const c of createCalls(code,depth+1,captured||subs.has(code)||own))add(c);
  }
  assign(known,cmd);
 }
 return found;
}
export function entryGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!/\bworktree-create\b/.test(command))return '';
 if(!createCalls(command).some(c=>c.cut)||options.once?.given?.(ENTRY_DELIVERED))return '';
 const env=options.env??process.env,dir=typeof env.CLAUDE_PROJECT_DIR==='string'&&path.isAbsolute(env.CLAUDE_PROJECT_DIR)?env.CLAUDE_PROJECT_DIR:input?.cwd;
 // The hook runs inside Claude Code: the check of the Host is met by that, whatever the hook's own environment holds.
 const text=entryOutput([dir],{env:{...env,CLAUDECODE:'1'},...(options.packageRoot?{packageRoot:options.packageRoot}:{})});
 if(!text)return '';
 return (options.once?.(ENTRY_DELIVERED,text)??true)?`ASCの案内（この\`worktree-create\`の出力は絞られている（pipe・redirect等）ので、stderrに出る次の文をhookが全文で示す。このsessionで1回だけ）\n${text.trimEnd()}`:'';
}
