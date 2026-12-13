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
