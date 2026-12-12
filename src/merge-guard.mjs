/** The PreToolUse hook at the moment of a merge (`gh pr merge` in a Bash command). Decided from the command text only
 * (src/bash-writes.mjs lexing; `&&` chains, wrappers such as env and sudo, sh -c and eval are read): no Git, no network.
 * - Without `--match-head-commit <full commit ID>` it refuses (deny): the reason says how to re-run it bound to the
 *   checked HEAD, so the Agent goes on at once.
 * - A value that reads the remote at run time (`$(gh pr view … headRefOid)`) is refused like a missing one; a plain
 *   variable is accepted (an empty one binds nothing, which the reason says). `--disable-auto` is not a merge.
 * - With `--admin` it asks (the owner confirms the bypass of branch protection; the ASC procedure never adds it).
 * - Every other `gh pr merge` (and the asked one) gets the merge sections of skills/asc/references/merge-grant.md as
 *   additionalContext, each time: the rules arrive when they are needed. A refused call gets only the reason (it does
 *   not run; its corrected command gets the sections).
 * ASC_MERGE_GUARD=0 (or off, false, no) turns all of it off. Not read: an alias or shell function, a script file, a
 * command built at run time (`$(…)` naming gh itself) and `gh api` calls to the merge route. Errors are the caller's: it
 * fails open (src/edit-context.mjs).
 * The same reading gives two more moments their rules, as additionalContext only (never a refusal). Without a decision,
 * a PreToolUse hook's context reaches the model with the result of the call, so these serve what follows the call (the
 * PR body, the review's result and a re-launch), not a check before it:
 * - writing a PR (`gh pr create|new`, not --dry-run), each time: the record of a submission and the check of the
 *   completion criteria (closing keywords). `gh pr ready` gets nothing (the record came with create; the rule on
 *   undrafting stays in the entry). ASC_SUBMIT_GUIDANCE=0 turns it off.
 * - starting a separate session with the ASC CLI's `host-session`: what a review request holds, the order of the review
 *   routes and the Reviewer model, each once per session. ASC_REVIEW_GUIDANCE=0 turns it off.
 * - recording a subagent's review (`host-session claude-subagent --complete <dir>`) of an initial review whose diff
 *   changes authorization, each time: the authorization remediation rules (#2217; also off with ASC_REVIEW_GUIDANCE=0). */
import {lex,ascCommandAt} from './bash-writes.mjs';
import {commands,commandWords,innerCode,switchedOff} from './external-change-guard.mjs';
import {guidanceOf,IMPLEMENTATION} from './guidance-section.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {reviewChangesAuthorization,authorizationRemediationText} from './authz-guidance.mjs';
import {ruleText} from './rule-delivery.mjs';

export const REVIEW='skills/asc/references/review.md';
export const GRANT='skills/asc/references/merge-grant.md';
// Both sections are given whole (each under GUIDANCE_MAX_BYTES, held by a test).
export const MERGE_SECTIONS=[
 {id:'merge-precheck',heading:'許可されたmergeの直前',file:GRANT},
 {id:'merge-run',heading:'許可されたmergeの実行',file:GRANT},
];
// A Bash command without both words cannot hold `gh pr merge` (checked before lexing).
const HINT=/\bgh\b[\s\S]*\bmerge\b/;
const OFF=/^(?:0|off|false|no)$/i;
const FULL_ID=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
// gh options that take the next word before or after the subcommands.
const VALUE_OPTION=/^(?:-R|--repo|-b|--body|-F|--body-file|-t|--subject|-A|--author-email|--match-head-commit)$/;
const base=v=>v.split('/').at(-1);
const ASSIGNERS=new Set(['export','declare','local','readonly','typeset']);

// A command substitution in the value that reads the remote (gh, git ls-remote, curl, wget): it gives the PR's HEAD at
// merge time, not the HEAD that was checked, so it binds nothing (#2116 review M1).
const LIVE=/(?:^|[\s;&|(`])(?:gh|curl|wget)(?=\s|$)|\bls-remote\b/;
const liveToken=t=>(t?.subs??[]).some(c=>LIVE.test(c));
// The variable a value reads ($NAME or ${NAME…}), or null.
const VAR=/^\$\{?([A-Za-z_]\w*)/;
const headOf=(value,token,live)=>{
 if(value===undefined||value==='')return 'missing';
 if(token?.expand)return liveToken(token)||live.has(VAR.exec(value)?.[1])?'live':'ok';
 return FULL_ID.test(value)?'ok':'invalid';
};

// {admin, head: 'missing'|'invalid'|'live'|'ok'} of one command's words (after wrappers), or null when it is not a
// merge: not gh pr merge, its help, or `--disable-auto` (it only turns auto-merge off).
// live: the names assigned from such a substitution earlier in the same command (`H=$(gh pr view …) && gh pr merge …
// --match-head-commit "$H"`).
export function mergeCall(cw,tokens,live=new Set()){
 if(!cw.length||base(cw[0])!=='gh')return null;
 const pos=[],flags=[];
 // The value of a value-taking option is skipped, so `-t -h` is a subject, not help.
 for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])){i++;continue;}(cw[i].startsWith('-')?flags:pos).push(cw[i]);}
 if(pos[0]!=='pr'||pos[1]!=='merge')return null;
 if(flags.some(v=>v==='-h'||v==='--help'||v==='--disable-auto'||/^--disable-auto=(?!false$)/.test(v)))return null;
 let head='missing';
 for(let i=1;i<cw.length;i++){
  const eq=/^--match-head-commit=(.*)$/.exec(cw[i]);
  if(cw[i]!=='--match-head-commit'&&!eq){if(VALUE_OPTION.test(cw[i]))i++;continue;}
  // A plain variable is the Agent's checked HEAD (it cannot be read here; an empty one binds nothing: see the reason).
  head=eq?headOf(eq[1],tokens[i],live):headOf(cw[i+1],tokens[i+1],live);
  if(!eq)i++;
 }
 return {admin:flags.some(v=>v==='--admin'||/^--admin=(?!false$)/.test(v)),head};
}

/** Every `gh pr merge` in a Bash command, in order (also inside sh -c, eval and substitutions, below depth 3). */
export function mergeCalls(command,depth=0){
 if(typeof command!=='string'||!HINT.test(command))return [];
 const out=[],live=new Set();
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  const words=cmd.words.map(w=>w.v);
  const cw=commandWords(words[0]==='do'?words.slice(1):words);
  for(const code of innerCode(cmd,cw,depth))out.push(...mergeCalls(code,depth+1));
  // Assignments: before the command, or the arguments of export and the like.
  const assigns=cmd.words.slice(0,words.length-cw.length);
  if(cw.length&&ASSIGNERS.has(cw[0]))assigns.push(...cmd.words.slice(words.length-cw.length+1));
  for(const t of assigns){const name=/^([A-Za-z_]\w*)=/.exec(t.v)?.[1];if(name){if(liveToken(t))live.add(name);else live.delete(name);}}
  const call=mergeCall(cw,cmd.words.slice(words.length-cw.length),live);
  if(call)out.push(call);
 }
 return out;
}

const enabled=(input,options)=>input?.tool_name==='Bash'&&typeof input.tool_input?.command==='string'&&HINT.test(input.tool_input.command)&&!OFF.test((options.env??process.env).ASC_MERGE_GUARD??'');
const SECTION_NOTE=`（${GRANT}の「許可されたmergeの直前」「許可されたmergeの実行」）`;
const DENY_REASON={
 missing:`ASCのmergeの期待HEAD拘束：\`gh pr merge\`に\`--match-head-commit <確認済みの完全HEAD>\`が無い。確認の後に別のpushが入ったHEADをmergeし得るため、このままでは実行しない。\`merge-check\`で照合した完全HEAD（40桁）を付けて実行し直す${SECTION_NOTE}。mergeの許可が無ければmergeしない。`,
 invalid:`ASCのmergeの期待HEAD拘束：\`--match-head-commit\`の値が完全なcommit ID（40桁または64桁の16進）ではない。\`merge-check\`で照合した完全HEADを付けて実行し直す${SECTION_NOTE}。`,
 live:`ASCのmergeの期待HEAD拘束：\`--match-head-commit\`の値を、実行時にremoteから取り直している（\`$(gh …)\`等）。それはmerge時点のPRのHEADで、確認したHEADではないため拘束にならない。\`merge-check\`で照合した完全HEAD（40桁）を直接書くか、確認時に代入した変数を使う。同じ命令の中でremoteから取った値を\`merge-check\`に通した場合も区別しないので、照合済みの完全HEADを直接書く${SECTION_NOTE}。`,
};
// Every deny names the empty-variable case: an unset variable gives gh no expected HEAD.
const VARIABLE_NOTE='変数で渡す場合、別のBash呼出しで代入した変数は空になり得て、空なら拘束されない。`"${HEAD:?}"`のように空で止まる形にする。';
const ADMIN_REASON=`ASCのmergeの確認：\`gh pr merge --admin\`は、branch保護・必須checkを迂回してmergeする。ASCの手順はこの迂回を使わない${SECTION_NOTE}。利用者が迂回を求めた場合だけ実行する（確かめられない実行では行わない）。`;

/** The hook decision on a tool call: a deny for a `gh pr merge` without a full --match-head-commit, an ask for one with
 * --admin, else null. options.env: the environment (default process.env). */
export function mergeDecision(input,options={}){
 if(!enabled(input,options))return null;
 const calls=mergeCalls(input.tool_input.command);
 const unbound=calls.find(c=>c.head!=='ok');
 if(unbound)return {decision:'deny',reason:`${DENY_REASON[unbound.head]}${VARIABLE_NOTE}`};
 return calls.some(c=>c.admin)?{decision:'ask',reason:ADMIN_REASON}:null;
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
export const REVIEW_LAUNCH_SECTIONS=[
 {id:'review-request',heading:'依頼文と提出',lead:'依頼文には次を含める。',file:REQUEST,once:true,note:'依頼に欠けがあれば結果を使わず、依頼を直して起動し直す'},
 // #2264: once per session too: in v0.5.399 it came again with 21 re-check launches. A launch that fails names its route
 // in status.json's failure.action (src/host-session.mjs failureCauses and ROUTE2), and compaction gives it again.
 {id:'review-route',heading:'独立レビューの経路を選ぶ',file:REVIEW,once:true},
 // #2260: the reviewer model paragraph: ASC decides the model (opus for Claude Code; Codex needs --model), and route 2
 // uses the model in route 1's status.json. Given once per session at the first host-session launch.
 {id:'review-model',heading:'一括実行',lead:'独立レビューのモデルは',file:'skills/asc/references/host-session.md',once:true},
];
const SUBMIT_HINT=/\bgh\b[\s\S]*\b(?:create|new)\b/,LAUNCH_HINT=/\bhost-session\b/;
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
// Whether pick holds for a simple command of a Bash command (also inside sh -c, eval and substitutions, below depth 3).
function anyCommand(command,pick,depth=0){
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  const words=cmd.words.map(w=>w.v);
  const cw=commandWords(words[0]==='do'?words.slice(1):words);
  if(pick(cw)||innerCode(cmd,cw,depth).some(code=>anyCommand(code,pick,depth+1)))return true;
 }
 return false;
}
const bash=input=>input?.tool_name==='Bash'&&typeof input.tool_input?.command==='string'?input.tool_input.command:null;
// The sections as additionalContext text. PreToolUse context reaches the model with the result of the call, so it
// serves the steps after it (the PR body, the review's result), not a check before the call.
const give=(sections,moment,options)=>sections.map(s=>({s,g:guidanceOf(s,...(options.packageRoot?[options.packageRoot]:[]))}))
 .filter(({s,g})=>g&&(!s.once||(options.once?.(s.id)??true)))
 .map(({s,g})=>`ASCの案内（${g.source}。${moment}に${s.once?'このsessionで1回だけ':'毎回'}示す${s.note?`。${s.note}`:''}）\n${g.text}`).join('\n\n');

/** The submission sections for a Bash command holding `gh pr create|new`, or ''. options as for mergeGuidance;
 * ASC_SUBMIT_GUIDANCE=0 (or off, false, no) turns it off. */
export function submitGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!SUBMIT_HINT.test(command)||switchedOff((options.env??process.env).ASC_SUBMIT_GUIDANCE))return '';
 return anyCommand(command,submitCall)?give(SUBMIT_SECTIONS,'PRの作成（`gh pr create`）',options):'';
}

/** The review-launch sections for a Bash command starting `host-session`, or ''. options.once(id): whether a section
 * given once per session is still to be given (it marks it given; default: always). ASC_REVIEW_GUIDANCE=0 turns it off. */
export function reviewLaunchGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!LAUNCH_HINT.test(command)||switchedOff((options.env??process.env).ASC_REVIEW_GUIDANCE))return '';
 return anyCommand(command,hostSessionCall)?give(REVIEW_LAUNCH_SECTIONS,'`host-session`の起動',options):'';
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
export const STEP_SECTIONS=[
 {id:'step-verify',heading:'実装と検証の実行',lead:'任意の `worktree-verify',file:IMPLEMENTATION,once:true,call:ascCall('worktree-verify'),hint:/\bworktree-verify\b/,moment:'`worktree-verify`'},
 {id:'step-ci',heading:'テストを足すとき',lead:'CIの遅さや費用が',file:IMPLEMENTATION,once:true,call:ciCall,hint:/\bgh\b[\s\S]*\b(?:checks|run|statusCheckRollup)\b|\bmerge-check\b/,moment:'CIの確認（`gh pr checks`・`gh run`・`merge-check`等）'},
];
/** The step blocks for a Bash command holding their command, or ''. A block already given in this session (options.once)
 * is not given again; checked only after the cheap text hint. */
export function stepGuidance(input,options={}){
 const command=bash(input);
 if(command===null||switchedOff((options.env??process.env).ASC_STEP_GUIDANCE))return '';
 const hit=STEP_SECTIONS.filter(s=>s.hint.test(command)&&anyCommand(command,s.call));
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
// model-selection: with the result of the first subagent launch (Agent or Task, any type; `host-session`). Later launches
// follow it; a prompt that speaks of delegation gets it before any launch (src/prompt-context.mjs).
// options.once(id) marks the rule given (given(id) only reads); options.read(text): the block is already in the Context.
function ghPrCall(cw){
 if(!cw.length||base(cw[0])!=='gh'||cw.some(HELP))return false;
 const pos=[];for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])){i++;continue;}if(!cw[i].startsWith('-'))pos.push(cw[i]);}
 return pos[0]==='pr'&&pos.length>1;
}
const GH_PR_HINT=/\bgh\b[\s\S]*\bpr\b|\bmerge-check\b/;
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
 return (options.once?.(id)??true)?text:'';
};
export function grantGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!GH_PR_HINT.test(command))return '';
 if(!STDERR_MAYBE_LOST.test(command)&&!MAY_NOT_RUN.test(command)&&input?.tool_input?.run_in_background!==true&&anyCommand(command,cw=>mergeCheckBefore(cw)&&cliPresent(cw,input?.cwd))){if(!options.once?.given?.('merge-grant'))options.once?.('merge-grant');return '';}
 return anyCommand(command,cw=>ghPrCall(cw)||ascCall('merge-check')(cw))?giveRule('merge-grant','最初の`gh pr`の操作の結果と一緒に、このsessionで1回だけ示す。mergeの許可を求める・mergeする前に従う',options):'';
}
export function modelGuidance(input,options={}){
 const agent=input?.tool_name==='Agent'||input?.tool_name==='Task',command=bash(input);
 if(!agent&&!(command!==null&&LAUNCH_HINT.test(command)&&anyCommand(command,hostSessionCall)))return '';
 return giveRule('model-selection','サブエージェントの最初の起動（Agent・`host-session`）の結果と一緒に、このsessionで1回だけ示す。以後の起動はこれに従い、この起動が沿っていなければ利用者へ報告する',options);
}
