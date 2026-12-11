/** The rules a CLI gives at the moment of its action (#2179): blocks of the packaged references, read when the command
 * runs (one source; the ledger and a test hold that each block exists). The entry (skills/asc/SKILL.md) names the
 * command and keeps no copy. Written to stderr, so stdout stays the command's JSON (a `| jq` or `| head` keeps them).
 * A block that is missing gives a line saying so, never a silent nothing. */
import {guidanceOf,defaultPackageRoot} from './guidance-section.mjs';

export const MERGE_GRANT='skills/asc/references/merge-grant.md';
export const POST_MERGE='skills/asc/references/post-merge.md';
export const REVIEW='skills/asc/references/review.md';
export const LIGHT_PATH='skills/asc/references/light-path.md';

export const ACTION_RULES={
 // Before a merge: the whole section of the stages, their scope, the check of grants and revocations, the release and
 // auto-deploy paragraph and the steps around a merge (#2179: it left the entry; a Host without hooks gets it here, and
 // the hooks give the same blocks earlier, src/rule-delivery.mjs). Every block of the section, in the order of the file.
 merge:{when:'mergeの前に毎回示す',blocks:[
  {file:MERGE_GRANT,heading:'許可の段階と範囲',lead:'mergeの許可は利用者が明示して与える。'},
  {file:MERGE_GRANT,heading:'許可の段階と範囲',lead:'| 段階 | 利用者の明示 | 範囲 |'},
  {file:MERGE_GRANT,heading:'許可の段階と範囲',lead:'「Issueごと」「常に許可」のどちらの許可も'},
  {file:MERGE_GRANT,heading:'許可の段階と範囲',lead:'同じ会話の中では、merge前に毎回'},
  {file:MERGE_GRANT,heading:'許可の段階と範囲',lead:'どの段階のmerge許可も、release'},
  {file:MERGE_GRANT,heading:'許可の段階と範囲',lead:'mergeする前は毎回`merge-check`を実行し'},
 ]},
 // Right after a merge (merge-check --after-merge, the first step of the sync): the sync and cleanup.
 afterMerge:{when:'merge後に毎回示す',blocks:[
  {file:POST_MERGE,heading:'マージ後の同期と整理',lead:'許可された提出PRのmergeが完了したら'},
  {file:POST_MERGE,heading:'マージ後の同期と整理',lead:'mergeが本番への反映を起動した場合は'},
  {file:POST_MERGE,heading:'マージ後の同期と整理',lead:'対象remoteをfetchし'},
  {file:POST_MERGE,heading:'マージ後の同期と整理',lead:'PRに関係するIssueの状態も確かめる'},
 ]},
 // risk-check path=normal: how to launch the independent review and submit (the section's risk-check sentence is left
 // out: the reader is running it).
 review:{when:'risk-check が normal のときに示す',blocks:[
  {file:REVIEW,heading:'独立レビューと提出',lead:'進行役が現在のHostの新規Contextへ独立レビューを依頼する。'},
  {file:REVIEW,heading:'独立レビューと提出',lead:'許可されたDraft PR提出とCI確認を行い'},
 ]},
 // risk-check path=light: no independent review, but the submission record and the closing keyword still apply.
 // #2224: with them, the two sections of light-path.md the Agent acts on (when to go up to normal, what it does without a
 // review), so the light path needs no read of light-path.md (6.6 KB, mostly the gate the CLI itself runs) and the
 // conditions arrive right at the decision (5/5 light trials that wrote open owner questions did not go up, #2179).
 submit:{when:'risk-check が light のときに示す',blocks:[
  {file:LIGHT_PATH,heading:'Agentが通常の道へ上げる条件'},
  {file:LIGHT_PATH,heading:'省いたときの担保'},
  {file:REVIEW,heading:'独立レビューと提出',lead:'許可されたDraft PR提出とCI確認を行い'},
 ]},
};

/** The text of one action's rules, with a heading line naming the source; a missing block is named, not dropped. */
export function actionRules(kind,packageRoot=defaultPackageRoot()){
 const rule=ACTION_RULES[kind];
 const parts=rule.blocks.map(b=>guidanceOf(b,packageRoot)??{missing:`${b.file}#${b.heading}（「${b.lead}」の段落）`});
 const missing=parts.filter(p=>p.missing).map(p=>p.missing);
 const sources=[...new Set(rule.blocks.map(b=>`${b.file}#${b.heading}`))].join('、');
 return `ASCの規則（${sources}。${rule.when}。この段落はfileで読み直さない）\n`
  +parts.filter(p=>p.text).map(p=>p.text).join('\n\n')
  +(missing.length?`\n\nASC: 次の段落を読めなかった。fileで読む: ${missing.join('、')}`:'')+'\n';
}

// #2179: the JSON line is the last one of merge-check, so a `2>&1 | tail -n 3` keeps it while it cuts the rules before it
// (seen in trials on main and on this change): there the line says to read them whole before the next step.
export const UNFILTERED='stderrの規則を絞らずに読んだか確かめる。head・tail・grep・cut等で一部しか読んでいなければ、次の操作の前にmerge-checkを絞らずに実行し直して全部読む（merge-checkは読むだけで、mergeは再実行しない）';
/** Where the rules went, for the JSON (a run cut by `| head` still shows that they were printed). merge-check (merge,
 * afterMerge) adds UNFILTERED. */
export const rulesNote=kind=>({stream:'stderr',sources:[...new Set(ACTION_RULES[kind].blocks.map(b=>`${b.file}#${b.heading}`))],
 ...(kind==='merge'||kind==='afterMerge'?{read:UNFILTERED}:{})});
