/** The PreToolUse hook at the moment of a merge (`gh pr merge` in a Bash command). Decided from the command text only
 * (src/bash-writes.mjs lexing; `&&` chains, wrappers such as env and sudo, sh -c and eval are read): no Git, no network.
 * - Without `--match-head-commit <full commit ID>` it refuses (deny): the reason says how to re-run it bound to the
 *   checked HEAD, so the Agent goes on at once.
 * - With `--admin` it asks (the owner confirms the bypass of branch protection; the ASC procedure never adds it).
 * - Every other `gh pr merge` (and the asked one) gets the merge sections of skills/asc/references/review.md as
 *   additionalContext, each time: the rules arrive when they are needed. A refused call gets only the reason (it does
 *   not run; its corrected command gets the sections).
 * ASC_MERGE_GUARD=0 (or off, false, no) turns all of it off. Not read: an alias or shell function, a script file, a
 * command built at run time (`$(…)` naming gh itself) and `gh api` calls to the merge route. Errors are the caller's: it
 * fails open (src/edit-context.mjs). */
import {lex} from './bash-writes.mjs';
import {commands,commandWords,innerCode} from './external-change-guard.mjs';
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

// {admin, head: 'missing'|'invalid'|'ok'} of one command's words (after wrappers), or null when it is not gh pr merge.
export function mergeCall(cw,tokens){
 if(!cw.length||base(cw[0])!=='gh')return null;
 const pos=[];
 for(let i=1;i<cw.length;i++){if(VALUE_OPTION.test(cw[i])){i++;continue;}if(!cw[i].startsWith('-'))pos.push(cw[i]);}
 if(pos[0]!=='pr'||pos[1]!=='merge')return null;
 if(cw.some(v=>v==='-h'||v==='--help'))return null;
 let head='missing';
 for(let i=1;i<cw.length;i++){
  const eq=/^--match-head-commit=(.*)$/.exec(cw[i]);
  if(cw[i]!=='--match-head-commit'&&!eq)continue;
  const value=eq?eq[1]:cw[i+1],token=eq?tokens[i]:tokens[i+1];
  // A value from a variable or a substitution is the Agent's checked HEAD: it cannot be read here.
  head=value===undefined||value===''?'missing':token?.expand||FULL_ID.test(value)?'ok':'invalid';
 }
 return {admin:cw.some(v=>v==='--admin'||/^--admin=(?!false$)/.test(v)),head};
}

/** Every `gh pr merge` in a Bash command, in order (also inside sh -c, eval and substitutions, below depth 3). */
export function mergeCalls(command,depth=0){
 if(typeof command!=='string'||!HINT.test(command))return [];
 const out=[];
 for(const cmd of commands(lex(command))){
  if(cmd.scope)continue;
  const words=cmd.words.map(w=>w.v);
  const cw=commandWords(words[0]==='do'?words.slice(1):words);
  for(const code of innerCode(cmd,cw,depth))out.push(...mergeCalls(code,depth+1));
  const call=mergeCall(cw,cmd.words.slice(words.length-cw.length));
  if(call)out.push(call);
 }
 return out;
}

const enabled=(input,options)=>input?.tool_name==='Bash'&&typeof input.tool_input?.command==='string'&&HINT.test(input.tool_input.command)&&!OFF.test((options.env??process.env).ASC_MERGE_GUARD??'');
const SECTION_NOTE=`（${REVIEW}の「許可されたmergeの直前」「許可されたmergeの実行」）`;
const DENY_REASON={
 missing:`ASCのmergeの期待HEAD拘束：\`gh pr merge\`に\`--match-head-commit <確認済みの完全HEAD>\`が無い。確認の後に別のpushが入ったHEADをmergeし得るため、このままでは実行しない。\`merge-check\`で照合した完全HEAD（40桁）を付けて実行し直す${SECTION_NOTE}。mergeの許可が無ければmergeしない。`,
 invalid:`ASCのmergeの期待HEAD拘束：\`--match-head-commit\`の値が完全なcommit ID（40桁または64桁の16進）ではない。\`merge-check\`で照合した完全HEADを付けて実行し直す${SECTION_NOTE}。`,
};
const ADMIN_REASON=`ASCのmergeの確認：\`gh pr merge --admin\`は、branch保護・必須checkを迂回してmergeする。ASCの手順はこの迂回を使わない${SECTION_NOTE}。利用者が迂回を求めた場合だけ実行する（確かめられない実行では行わない）。`;

/** The hook decision on a tool call: a deny for a `gh pr merge` without a full --match-head-commit, an ask for one with
 * --admin, else null. options.env: the environment (default process.env). */
export function mergeDecision(input,options={}){
 if(!enabled(input,options))return null;
 const calls=mergeCalls(input.tool_input.command);
 const unbound=calls.find(c=>c.head!=='ok');
 if(unbound)return {decision:'deny',reason:DENY_REASON[unbound.head]};
 return calls.some(c=>c.admin)?{decision:'ask',reason:ADMIN_REASON}:null;
}

/** The merge sections as additionalContext text for a Bash command holding `gh pr merge`, or ''. options.packageRoot:
 * the package whose reference is read; options.env as for mergeDecision. */
export function mergeGuidance(input,options={}){
 if(!enabled(input,options)||!mergeCalls(input.tool_input.command).length)return '';
 const given=MERGE_SECTIONS.map(s=>guidanceOf(s,...(options.packageRoot?[options.packageRoot]:[]))).filter(Boolean);
 return given.map(g=>`ASCの案内（${g.source}。\`gh pr merge\`の直前に毎回示す）\n${g.text}`).join('\n\n');
}
