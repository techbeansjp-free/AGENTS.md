/** The PreToolUse hook at the moment of a merge (`gh pr merge` in a Bash command). Decided from the command text only
 * (src/bash-writes.mjs lexing; `&&` chains, wrappers such as env and sudo, sh -c and eval are read): no Git, no network.
 * - Without `--match-head-commit <full commit ID>` it refuses (deny): the reason says how to re-run it bound to the
 *   checked HEAD, so the Agent goes on at once.
 * - A value that reads the remote at run time (`$(gh pr view … headRefOid)`) is refused like a missing one; a plain
 *   variable is accepted (an empty one binds nothing, which the reason says). `--disable-auto` is not a merge.
 * - With `--admin` it asks (the owner confirms the bypass of branch protection; the ASC procedure never adds it).
 * - Every other `gh pr merge` (and the asked one) gets the merge sections of skills/asc/references/review.md as
 *   additionalContext, each time: the rules arrive when they are needed. A refused call gets only the reason (it does
 *   not run; its corrected command gets the sections).
 * ASC_MERGE_GUARD=0 (or off, false, no) turns all of it off. Not read: an alias or shell function, a script file, a
 * command built at run time (`$(…)` naming gh itself) and `gh api` calls to the merge route. Errors are the caller's: it
 * fails open (src/edit-context.mjs).
 * The same reading gives two more moments their rules, as additionalContext only (never a refusal), each time:
 * - submitting a PR (`gh pr create|new`, `gh pr ready`; not `ready --undo`): the record of a submission; one that writes
 *   the PR (create) also the check of the completion criteria (closing keywords), and one that makes the PR ready for
 *   merge (ready, or create without --draft) also the rule on undrafting where that starts a merge. ASC_SUBMIT_GUIDANCE=0 turns it off.
 * - starting a separate session with the ASC CLI's `host-session`: what a review request holds and the order of the
 *   review routes. ASC_REVIEW_GUIDANCE=0 turns it off. */
import {lex} from './bash-writes.mjs';
import {commands,commandWords,innerCode,switchedOff} from './external-change-guard.mjs';
import {guidanceOf} from './guidance-section.mjs';

export const REVIEW='skills/asc/references/review.md';
// Both sections are given whole (each under GUIDANCE_MAX_BYTES, held by a test).
export const MERGE_SECTIONS=[
 {id:'merge-precheck',heading:'許可されたmergeの直前',file:REVIEW},
 {id:'merge-run',heading:'許可されたmergeの実行',file:REVIEW},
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
const SECTION_NOTE=`（${REVIEW}の「許可されたmergeの直前」「許可されたmergeの実行」）`;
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
export const SKILL='skills/asc/SKILL.md';
// Each section is given whole (under GUIDANCE_MAX_BYTES, held by a test); a lead names one block of a SKILL.md section.
export const SUBMIT_SECTIONS=[
 {id:'submit-draft',heading:'進め方の原則',lead:'**変更の依頼は提出まで含む**',file:SKILL,ready:true},
 {id:'submit-record',heading:'独立レビューと提出',lead:'許可されたDraft PR提出とCI確認を行い',file:SKILL},
 {id:'submit-criteria',heading:'完了の基準の照合',file:REVIEW,create:true},
];
export const REVIEW_LAUNCH_SECTIONS=[
 {id:'review-request',heading:'独立レビューと提出',lead:'依頼文には次を含める。',file:SKILL},
 {id:'review-route',heading:'独立レビューの経路を選ぶ',file:REVIEW},
];
const SUBMIT_HINT=/\bgh\b[\s\S]*\b(?:create|new|ready)\b/,LAUNCH_HINT=/\bhost-session\b/;
const HELP=v=>v==='-h'||v==='--help';
const on=(v,name)=>v===name||new RegExp(`^${name}=(?!false$)`).test(v);
// {create, ready} of a `gh pr create|new|ready` (after wrappers), or null: create when it writes the PR (and its body),
// ready when it can make the PR ready for merge (ready, or create without --draft/-d).
export function submitCall(cw){
 if(!cw.length||base(cw[0])!=='gh')return null;
 const pos=[],flags=[];
 for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])||/^(?:-B|--base|-H|--head|-T|--template|-a|--assignee|-l|--label|-m|--milestone|-p|--project|-r|--reviewer)$/.test(cw[i])){i++;continue;}(cw[i].startsWith('-')?flags:pos).push(cw[i]);}
 if(pos[0]!=='pr'||!['create','new','ready'].includes(pos[1])||flags.some(HELP))return null;
 if(pos[1]==='ready')return flags.some(v=>on(v,'--undo'))?null:{create:false,ready:true};
 return {create:true,ready:!flags.some(v=>v==='-d'||on(v,'--draft'))};
}
// Whether one command (after wrappers) starts the ASC CLI's host-session: node …/asc.mjs|asc-v05.mjs host-session, or
// the installed bin (asc-v05, agent-skill-chain, also through npx); not its help.
export function hostSessionCall(cw){
 if(!cw.length)return false;
 let k;const n=base(cw[0]);
 if(/^node(?:js)?$/.test(n)){k=1;while(cw[k]?.startsWith('-'))k++;if(!/^(?:asc|asc-v05)\.mjs$/.test(base(cw[k]??'')))return false;k++;}
 else if(/^(?:pnpm|yarn)$/.test(n)){k=1;if(cw[k]==='exec'||cw[k]==='dlx')k++;while(cw[k]?.startsWith('-'))k++;if(!/^(?:agent-skill-chain|asc-v05)$/.test(cw[k]??''))return false;k++;}
 else if(/^(?:asc-v05|agent-skill-chain)$/.test(n))k=1;
 else return false;
 return cw[k]==='host-session'&&!cw.slice(k+1).some(HELP);
}
// The results of pick over every simple command of a Bash command (also inside sh -c, eval and substitutions, below
// depth 3), in order.
function picked(command,pick,depth=0){
 const out=[];
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  const words=cmd.words.map(w=>w.v);
  const cw=commandWords(words[0]==='do'?words.slice(1):words);
  for(const code of innerCode(cmd,cw,depth))out.push(...picked(code,pick,depth+1));
  const r=pick(cw);if(r)out.push(r);
 }
 return out;
}
const bash=input=>input?.tool_name==='Bash'&&typeof input.tool_input?.command==='string'?input.tool_input.command:null;
const give=(sections,moment,options)=>sections.map(s=>guidanceOf(s,...(options.packageRoot?[options.packageRoot]:[]))).filter(Boolean)
 .map(g=>`ASCの案内（${g.source}。${moment}の直前に毎回示す）\n${g.text}`).join('\n\n');

/** The submission sections for a Bash command holding `gh pr create|new|ready`, or ''. options as for mergeGuidance;
 * ASC_SUBMIT_GUIDANCE=0 (or off, false, no) turns it off. */
export function submitGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!SUBMIT_HINT.test(command)||switchedOff((options.env??process.env).ASC_SUBMIT_GUIDANCE))return '';
 const calls=picked(command,submitCall);
 if(!calls.length)return '';
 const has=key=>calls.some(c=>c[key]);
 return give(SUBMIT_SECTIONS.filter(s=>(!s.ready||has('ready'))&&(!s.create||has('create'))),'PRの提出（`gh pr create`・`gh pr ready`）',options);
}

/** The review-launch sections for a Bash command starting `host-session`, or ''. ASC_REVIEW_GUIDANCE=0 turns it off. */
export function reviewLaunchGuidance(input,options={}){
 const command=bash(input);
 if(command===null||!LAUNCH_HINT.test(command)||switchedOff((options.env??process.env).ASC_REVIEW_GUIDANCE))return '';
 if(!picked(command,hostSessionCall).length)return '';
 return give(REVIEW_LAUNCH_SECTIONS,'`host-session`の起動',options);
}
