/** #2179: two sections that left the entry (skills/asc/SKILL.md「許可されたmerge」「サブエージェントのモデル選択」, about
 * 3.1 KB of the Skill body a `Skill(asc)` call sends) are given whole by the Claude Code hooks where they are needed, once per
 * session (or subagent):
 * - merge-grant: every block of skills/asc/references/merge-grant.md#許可の段階と範囲 (the blocks merge-check prints
 *   before a merge, ACTION_RULES.merge), with a prompt that speaks of a merge or a permission (UserPromptSubmit,
 *   src/prompt-context.mjs) and with the result of the first `gh pr` command (src/merge-guard.mjs grantGuidance).
 * - model-selection: the whole section skills/asc/references/coordination.md#サブエージェントのモデル選択, with a prompt
 *   that speaks of delegation and with the result of the first subagent launch (Agent/Task, a `host-session` that names a model).
 * Each section is given as blocks: a block the model already holds whole in this session (the transcript, alreadyRead of
 * src/edit-context.mjs; merge-check's own output, a full read of the file) is not given again, and the header says so.
 * A block that cannot be read is named with its file, never dropped in silence. */
import {guidanceOf} from './guidance-section.mjs';
import {ACTION_RULES,MERGE_GRANT} from './action-rules.mjs';

export const COORDINATION='skills/asc/references/coordination.md';
export const MODEL_SELECTION={file:COORDINATION,heading:'サブエージェントのモデル選択'};
export const RULES={
 'merge-grant':{source:`${MERGE_GRANT}#許可の段階と範囲`,blocks:()=>ACTION_RULES.merge.blocks},
 'model-selection':{source:`${COORDINATION}#サブエージェントのモデル選択`,blocks:()=>[MODEL_SELECTION]},
};
// Words of a prompt that make a rule needed before any command (UserPromptSubmit). Kept narrow: the light tasks of the
// bench (「push・PRの作成はしません」) hold none of them, so they do not pay for the rules.
export const PROMPT_WORDS={
 'merge-grant':/merge|マージ|release|リリース|deploy|デプロイ|本番反映|承認|許可|grant|approv/i,
 'model-selection':/サブエージェント|sub-?agents?|委譲|delegat|fable|astra|snapshot|スナップショット|controller|コントローラ/i,
};
// #2179: `merge` written as a part of a name in the prompt (a file, a path or an identifier: `mergeTags`, `merge_utils`,
// `merge-utils.js`, `src/merge.ts`, `merge()`) does not speak of merging: on a task that never merges, it gave the
// whole merge rule (about 2.9k characters). Only those plain name shapes are left out; any other `merge` still counts
// (merged, Merge, auto-merge, merge-check, `gh pr merge`, a code span of `merge` alone, mergeして), so a doubtful shape
// gives the rule. The rule also comes with the first `gh pr` command and merge-check prints it before every merge.
const NAME_CHAR=/[A-Za-z0-9_$./\\~-]/;
function nameAround(text,from,to){
 let a=from,b=to;
 while(a>0&&NAME_CHAR.test(text[a-1]))a--;
 while(b<text.length&&NAME_CHAR.test(text[b]))b++;
 return text.slice(a,b);
}
/** Whether the `(` at `at` of text opens a call: `merge()` (empty parentheses), or a `(` inside a closed code span that
 * the text goes on to treat as code: の・が・は, or を with a verb of working on code, right after the span
 * (`merge(x)`を直して, `merge(a, b)`の戻り値, `merge(x)`が落ちる). Anything else in parentheses is a word with a note and
 * gives the rule (review M1 of #2179, second review): ASCII arguments outside a code span (merge(squash, no-ff)して,
 * Please merge(squash, no-ff). and also merge(a, b)の戻り値), a code span used as the request (`merge(squash)`して,
 * `merge(squash)`を実行して, `merge(squash)`をお願いします, `merge(squash)`とpush, `merge(squash)`の実行, Please
 * `merge(squash)` the PR, a span at the end), an unclosed `(` or code span. */
const CODE_NAMED=/^(?:を(?:直|修正|読|呼|使|書き|変更|消|削除|追加|足|テスト|調)|[のがは](?!実行|お願い))/;
function callAt(text,at){
 if((text.slice(0,at).match(/`/g)??[]).length%2===1){
  const end=text.indexOf('`',at);
  return end>=0&&CODE_NAMED.test(text.slice(end+1));
 }
 const close=text.indexOf(')',at);
 return close>=0&&text.slice(at+1,close).trim()==='';
}
/** Whether the `merge` at [from, to) of text is only a part of a name (a file, a path, an identifier). */
export function mergeInName(text,from,to){
 const before=text[from-1]??'',after=text[to]??'',word=text.slice(from,to);
 // An identifier: merge_x, x_merge, $merge, merge$, mergeTags, xMerge (camelCase), merge(...) (a call), merge2( and
 // merge2_x. Each shape is narrow, and a doubtful one is a word that gives the rule:
 // - an upper-case letter after a lower-case `merge` is a name only when a lower-case letter follows it (mergeTags);
 //   mergeOK, mergePR, MERGED are words;
 // - `(` is a name only as a call (callAt); merge(squash)して is a word;
 // - a digit after it is a name only when the identifier goes on (merge2(, merge2_x, merge2.js by the file check below);
 //   merge2件目, merge1回目, merge2を足して are words; a digit before it is not a name either (#12mergeして).
 // Markdown emphasis (_merge_して, __merge__) is a word: `_` on both sides with no name character beyond them.
 const lead=/_+$/.exec(text.slice(0,from))?.[0].length??0,trail=/^_+/.exec(text.slice(to))?.[0].length??0;
 const emphasis=lead>0&&trail>0&&!/[A-Za-z0-9$]/.test(text[from-lead-1]??'')&&!/[A-Za-z0-9$]/.test(text[to+trail]??'');
 if(!emphasis&&(/[_$]/.test(before)||/[_$]/.test(after)))return true;
 // A number or version just before it (#12mergeして, v1.2mergeして) is not a name unless a file extension follows.
 if(/[0-9]/.test(before))return after==='.'&&/[A-Za-z0-9]/.test(text[to+1]??'');
 if(/[A-Z]/.test(after)&&/[a-z]/.test(text[to+1]??'')&&/e$/.test(word))return true;
 if(after==='('&&callAt(text,to))return true;
 const digits=/^[0-9]+/.exec(text.slice(to))?.[0];
 if(digits){
  const next=to+digits.length;
  if(/[_$]/.test(text[next]??'')||text[next]==='('&&callAt(text,next))return true;
 }
 if(/[a-z]/.test(before)&&/^M/.test(word))return true;
 // A sentence that goes on after a period with no space (merge.Then) and a list number before it (1.mergeして) are not
 // a file name.
 if(after==='.'&&/[A-Z]/.test(text[to+1]??''))return false;
 const name=nameAround(text,from,to).replace(/[.-]+$/,'').replace(/^[0-9]+\./,'');
 // A file (merge-utils.js, lodash.merge, src/merge/index.ts) or a path that says so by its start (./merge, /x/merge,
 // ~/merge, C:\x\merge) or by a backslash. A slash alone does not (commit/push/merge, src/merge, a /merge command): it
 // gives the rule.
 return /[A-Za-z0-9]\.[A-Za-z0-9]/.test(name)||/^(?:\.{1,2}\/|~\/|\/[^/]+\/|[A-Za-z]:\\)/.test(name)||name.includes('\\');
}
/** The prompt with each `merge` that is only a part of a name blanked out (same length). */
const withoutMergeNames=prompt=>prompt.replace(/merge/gi,(m,at)=>mergeInName(prompt,at,at+m.length)?' '.repeat(m.length):m);
/** Whether the prompt speaks of the rule (PROMPT_WORDS, with `merge` in names left out for merge-grant). */
export function promptWants(id,prompt){
 return PROMPT_WORDS[id].test(id==='merge-grant'?withoutMergeNames(prompt):prompt);
}

/** The text of a rule for one moment, or '' when every block is already read (read: text -> boolean). */
export function ruleText(id,{moment,read=()=>false,packageRoot}={}){
 const rule=RULES[id];
 const parts=rule.blocks().map(b=>({b,g:guidanceOf(b,...(packageRoot?[packageRoot]:[]))}));
 const missing=parts.filter(p=>!p.g).map(({b})=>`${b.file}#${b.heading}${b.lead?`（「${b.lead}」の段落）`:''}`);
 const fresh=parts.filter(p=>p.g&&!safe(read,p.g.text));
 if(!fresh.length&&!missing.length)return '';
 const some=fresh.length+missing.length<parts.length;
 return `ASCの規則（${rule.source}の${some?'段落のうち、このsessionでまだ示していないもの（他の段落は既に全文がある）':'全文'}。${moment}。この節はfileで読み直さない）\n`
  +fresh.map(p=>p.g.text).join('\n\n')
  +(missing.length?`${fresh.length?'\n\n':''}ASC: 次の段落を読めなかった。fileで読む: ${missing.join('、')}`:'');
}
const safe=(read,text)=>{try{return read(text)===true;}catch{return false;}};
