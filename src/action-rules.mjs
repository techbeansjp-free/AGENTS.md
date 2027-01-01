/** The rules a CLI gives at the moment of its action (#2179): blocks of the packaged references, read when the command
 * runs (one source; the ledger and a test hold that each block exists). The entry (skills/asc/SKILL.md) names the
 * command and keeps no copy. Written to stderr, so stdout stays the command's JSON (a `| jq` or `| head` keeps them).
 * A block that is missing gives a line saying so, never a silent nothing. */
import {guidanceOf,defaultPackageRoot,sectionText,blockText,skillFile} from './guidance-section.mjs';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';

export const MERGE_GRANT='skills/asc/references/merge-grant.md';
export const POST_MERGE='skills/asc/references/post-merge.md';
export const REVIEW='skills/asc/references/review.md';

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
 // risk-check path=normal: the submission record and the closing keyword (a Host without hooks gets them only here).
 // #2179: the paragraph on the review launch is no longer printed beside the JSON's `review`, which holds its rules
 // (REVIEW_REQUEST_BRIEF of src/risk-check.mjs): the same content came twice (about 0.6k tokens per review).
 review:{when:'risk-check が normal のときに示す',blocks:[
  {file:REVIEW,heading:'独立レビューと提出',lead:'許可されたDraft PR提出とCI確認を行い'},
 ]},
 // risk-check path=light: no independent review, but the submission record and the closing keyword still apply.
 submit:{when:'risk-check が light のときに示す',blocks:[
  {file:REVIEW,heading:'独立レビューと提出',lead:'許可されたDraft PR提出とCI確認を行い'},
 ]},
 // The same block after an independent review that leaves no High or Medium open (review-run): the heading names that
 // moment, not the light path (astra: a normal verdict printed "risk-check が light のときに示す").
 reviewed:{when:'独立レビューにHigh・Mediumが残らないときに示す',blocks:[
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

// --- #2179: the entry rules, printed by worktree-create instead of a `Skill(asc)` call ---
// Every measured session spent its first request on `Skill(asc)` alone (15 of 15), and the body (about 7.1k tokens) then
// stayed in every later request. The read trigger (v05/USAGE.md, the block project-assets appends to CLAUDE.md) now starts
// a change with worktree-create, and worktree-create prints, on stderr, the sections of the Skill body that no hook and no
// other CLI gives at the moment they are needed: the principles with the permission boundaries (every block the ledger
// marks mustStayInEntry; test/test_entry_rules.mjs holds this against docs/asc-rule-ledger.json), the pointer to the
// coordination reference, the risk-check step, and the short merge and model-selection paragraphs. The text is read from the
// Skill file when the command runs (the body stays the one source and is not shortened). The rest of the body is named
// by scene (ENTRY_SCENES): there the Skill is still called.
// Printed only where the other rules do arrive without the Skill: Claude Code (CLAUDECODE=1) with the edit-context and
// prompt-context hooks seen in the project's settings (hooksRegistered; the same idea as the check of the edit hook on
// the #2179 parent-overhead branch). A project whose CLAUDE.md starts with worktree-create but where that cannot be
// seen (another Host, an install without the hooks, hooks turned off) is told to call the Skill before going on. A
// project with the earlier read trigger (v1: "call the Skill first") or none gets nothing new: its sessions read the
// Skill as before.
export const ENTRY_SKILL='skills/asc/SKILL.md';
export const ENTRY_SECTIONS=[
 {heading:'進め方の原則'},
 {heading:'独立レビューと提出'},
 {heading:'許可されたmerge'},
 {heading:'サブエージェントのモデル選択'},
];
// #2179 (owner decision 2026-12-15, then astra・Fable on #2313): the merge and model-selection paragraphs are printed as
// short sentences that hold the permission boundaries (explicit grant, nothing inferred, no release; Fable and Astra,
// snapshot and the Controller only when the user chose them). Those boundaries are judged before any operation (a user
// may choose the snapshot or the Controller route without a subagent launch), so they stay in the entry. The whole
// rules still come right before the call: merge-check, which the merge guard requires before every merge
// (mergeEvidenceDecision of src/merge-evidence.mjs, which requires it only with ASC_MERGE_GUARD=1; with ASC_MERGE_GUARD=0
// or ASC_MERGE_EVIDENCE=0 hooksRegistered sends the entry to the Skill), prints the merge rule; the edit hook gives the model-selection rule
// with the first subagent launch's result (modelGuidance of src/merge-guard.mjs; #2681: no refusal); and the prompt hook gives
// them on a prompt that speaks of them.
// #2179 (C): the pointer paragraph of 複数IssueとContextの引継ぎ is not printed any more: its scenes are named in the
// line below (so they still come before any operation, and the Skill is called there), and the project's read trigger
// already sends a resumed work, several Issues and the work after a PR to the Skill.
// #2179 (astra M4): three rules of the body that no hook gives and the printed sections did not hold (a feature removed,
// an icon or text on a rounded part, start run again when the scope grows and before the last review) are named with the
// section to read or among the scenes; the link is relative to the Skill file, as the head line says.
export const ENTRY_SCENES='次の場面では、その操作の前に`asc` Skillを呼ぶ（本文の他の節が要る）：Issue番号が無い・独自の命名規約・Git未管理・複数repo・既存worktreeの再開・`worktree-create`の失敗、複数Issue・並列worktree・Context交代・PR後の修復・進捗報告・判断質問、秘密の値に触れる、仕様書を書く・直す、画面の部品・操作を新しく作る、角丸の部品にアイコン・文字を置く・直す、projectの構成・規約が未整備、ASC配布版の更新。';
export const ENTRY_READS='機能を消す前は[テストを足すとき](references/implementation.md#テストを足すとき)を読む。変更範囲が広がった時と最終レビューの前は`start`を実行し直す。';
/** The entry rules as text, or null when a section cannot be read (the caller then names the Skill). */
export function entryRules(packageRoot=defaultPackageRoot()){
 const file=skillFile(ENTRY_SKILL,packageRoot);
 let markdown;try{markdown=fs.readFileSync(file,'utf8');}catch{return null;}
 const parts=ENTRY_SECTIONS.map(s=>{const whole=sectionText(markdown,s.heading);const text=whole&&s.lead?blockText(whole,s.lead,{verbatim:true}):whole;return text?`## ${s.heading}\n${text}`:null;});
 if(parts.some(p=>!p))return null;
 return `ASCの入口の規則（${file}の次の節の原文。このsessionで\`asc\` Skillを呼んでいなければ、呼ぶ代わりにこれに従う。相対linkはそのfileのdirectory基準。他の案内はその操作の時にhookが届ける）\n`
  +parts.join('\n\n')+`\n\n${ENTRY_READS}\n${ENTRY_SCENES}\n`;
}
export const entrySkillNote=(packageRoot=defaultPackageRoot())=>`ASC: このprojectの入口（CLAUDE.md）は\`worktree-create\`から始めるが、案内を届けるhook（edit-context・prompt-context）がこのsessionで動くことを確かめられなかった（Claude Code以外のHost、hookを入れていない導入、hookを止める設定）。このsessionで\`asc\` Skillを呼んでいなければ、次の操作の前に呼んで本文に従う（Skillツールが無ければ${skillFile(ENTRY_SKILL,packageRoot)}を読む）。\n`;
// The read trigger block of CLAUDE.md, by version: v1 calls the Skill first, v2 and later start with worktree-create.
export const READ_TRIGGER_MARK=/<!-- asc:read-trigger v(\d+) -->/;
const TRIGGER_LIMIT=1<<20;
const startsWithCli=dirs=>dirs.some(dir=>['CLAUDE.md','AGENTS.md'].some(name=>{
 try{const file=path.join(dir,name),st=fs.statSync(file);if(!st.isFile()||st.size>TRIGGER_LIMIT)return false;const m=READ_TRIGGER_MARK.exec(fs.readFileSync(file,'utf8'));return !!m&&Number(m[1])>=2;}catch{return false;}
}));
// The hooks that give the rest of the rules, as project-assets registers and detects them (a command hook of the event
// that runs `<name> --hook`, under matchers that cover the tools).
export const ENTRY_HOOKS=[
// (CodeRabbit 5th on cddaf73c3) NotebookEdit too: the hook gives it the change sections (EDIT_TOOLS of edit-context) and
 // project-assets registers it, so a hand matcher without it would leave notebook edits without them.
 {event:'PreToolUse',name:'edit-context',tools:['Edit','Write','MultiEdit','NotebookEdit','Bash','Agent','Task']},
 {event:'UserPromptSubmit',name:'prompt-context',tools:[]},
];
export const MANAGED_SETTINGS_DIRS={darwin:'/Library/Application Support/ClaudeCode',linux:'/etc/claude-code',win32:'C:\\Program Files\\ClaudeCode'};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const covers=(matcher,tool)=>{
 if(matcher===undefined||matcher===''||matcher==='*')return true;
 if(typeof matcher!=='string')return false;
 try{return new RegExp(`^(?:${matcher})$`).test(tool);}catch{return false;}
};
// #2179 (astra B-M4): whether a hook command starts ASC's `<name> --hook`, not only names the words. The command is cut at
// the unquoted separators (; && || | & newline parentheses) with comments dropped, and counts when one part, run
// whatever came before it (at the start, or after ; | or a newline, and after no part that is a bare exit, return or
// exec; CodeRabbit on 16956f325: after && it runs only if the part before succeeds, as in `false && node …`) and not
// piped on, is exactly `node <path to asc.mjs or
// asc-v05.mjs>` (ASC's own commands and the development form) followed by `<name> --hook` and at most `2>/dev/null` (the
// hook's stdout must reach the Host). Any other form (echo, a comment, `:`, a quoted string, a here-document, sh -c, a
// redirected or piped stdout, a launcher on PATH whose presence and version cannot be seen) cannot be told to deliver
// the rules and does not count; the session then names the Skill. Not a shell parser: it only has to accept the
// forms ASC writes and the plain hand forms, and to refuse the rest. project-assets keeps its own wider test for whether
// a registration is already there (so it does not add a second one); editHookRegistered uses this one.
const LAUNCH=String.raw`node\s+("[^"]*?(?:^|[/\\])(?:asc|asc-v05)\.mjs"|'[^']*?(?:^|[/\\])(?:asc|asc-v05)\.mjs'|(?:\S*[/\\])?(?:asc|asc-v05)\.mjs)`;
// An exit, return or exec, also as the first command of a branch (then, else, do, a group).
const EXITS=/^(?:(?:then|else|elif|do|\{|!)\s+)*(?:exit|return|exec)(?:\s|$)/;
const CD=/^(?:cd|pushd|popd)(?:\s+(.*))?$/;
// The values that switch an ASC hook off (an environment variable the hook reads), and a single-quoted shell word.
export const OFF_VALUES='0|[Oo][Ff][Ff]|[Ff][Aa][Ll][Ss][Ee]|[Nn][Oo]';
export const shellQuote=s=>`'${s.replace(/'/g,"'\\''")}'`;
/** ASC's prompt hook for a candidate list (project-assets registers it with its own list). Made here so that the
 * registration test knows ASC's own form: its guards exit on purpose before the launch (CodeRabbit 2nd on 79e33eda1). */
export const promptHookCommand=candidates=>`i=$(cat 2>/dev/null); case "\${ASC_PROMPT_CONTEXT-}" in ${OFF_VALUES}) exit 0;; esac; if [ -n "$(command -v grep 2>/dev/null)" ]; then printf '%s' "$i" | LC_ALL=C grep -Eiq -e ${shellQuote(candidates)} 2>/dev/null; [ $? -eq 1 ] && exit 0; fi; printf '%s' "$i" | node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" prompt-context --hook 2>/dev/null; :`;
const OWN_FORMS=[(()=>{const marker='\u0000',[before,after]=promptHookCommand(marker).split(shellQuote(marker));const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return new RegExp(`^${esc(before)}'(?:[^']|'\\\\'')*'${esc(after)}$`);})()];
/**
 * The launches of a hook command that start ASC's `<name> --hook` (above): [{word (the launcher as written), cwd}],
 * where cwd is null (the directory the hook starts in), the word of the one `cd` before it, or false (a `cd` whose place
 * cannot be told: a cd that may not run, in a group, pushd/popd, or with no or several words).
 * (CodeRabbit 2nd on 79e33eda1) No reachability is judged: an exit, return or exec before the launch, joined in any way
 * (`true && exit 0` exits as `[ $? -eq 1 ] && exit 0` may), leaves the launch unknown and ends the scan. ASC's own
 * prompt hook, whose guards exit on purpose, is known by its form (any candidate list).
 */
export function hookLaunchers(command,name){
 if(typeof command!=='string'||!/^[a-z-]+$/.test(name))return [];
 const launch=new RegExp(`^${LAUNCH}\\s+${name}\\s+--hook(?:\\s+2>/dev/null)?$`);
 const own=OWN_FORMS.some(re=>re.test(command));
 const parts=[];let cur='',quote='',after='start',depth=0;
 const cut=sep=>{parts.push({text:cur.trim(),after,depth});cur='';after=sep;};
 for(let i=0;i<command.length;i++){
  const c=command[i];
  if(quote){cur+=c;if(c==='\\'&&quote==='"'&&i+1<command.length)cur+=command[++i];else if(c===quote)quote='';continue;}
  if(c==='\\'&&i+1<command.length){cur+=c+command[++i];continue;}
  if(c==='"'||c==="'"){quote=c;cur+=c;continue;}
  if(command.startsWith('<<',i))return [];
  if(c==='#'&&(i===0||/[\s;&|()]/.test(command[i-1]))){while(i+1<command.length&&command[i+1]!=='\n')i++;continue;}
  const two=command.slice(i,i+2);
  if(two==='&&'||two==='||'){cut(two);i++;continue;}
  if(c==='('){cut(c);depth++;continue;}
  if(c===')'){cut(c);depth=Math.max(0,depth-1);continue;}
  if(c===';'||c==='|'||c==='&'||c==='\n'){cut(c);continue;}
  cur+=c;
 }
 if(quote)return [];
 cut('end');
 const found=[];let cwd=null;
 for(const [k,p] of parts.entries()){
  const plain=['start',';','\n'].includes(p.after)&&p.depth===0;
  if(EXITS.test(p.text)&&(plain||!own))break;
  const d=CD.exec(p.text);
  if(d){cwd=plain&&/^cd$/.test(p.text.split(/\s/)[0])&&d[1]&&!d[1].startsWith('-')&&!/\s/.test(d[1].replace(/"[^"]*"|'[^']*'/g,'x'))?d[1]:false;continue;}
  const m=['start',';','|','\n'].includes(p.after)&&parts[k+1]?.after!=='|'?launch.exec(p.text):null;
  if(m)found.push({word:m[1],cwd});
 }
 return found;
}
export const launchesHook=(command,name)=>hookLaunchers(command,name).length>0;
// (CodeRabbit on 16956f325) The file a launcher word names, for the project directory the hook runs in: a quoted or plain
// path, relative to the directory or under $CLAUDE_PROJECT_DIR. Any other variable, ~ or a substitution cannot be
// resolved here (null).
const PROJECT_DIR=/^\$(?:CLAUDE_PROJECT_DIR|\{CLAUDE_PROJECT_DIR\})(?=[/\\]|$)/;
// (CodeRabbit 3rd on 970122229) $CLAUDE_PROJECT_DIR is the project's, wherever a cd moved the hook: `project` expands it,
// `dir` resolves a relative path.
function launcherFile(word,dir,project=dir){
 let p=word;
 if(p.startsWith("'"))p=p.slice(1,-1);
 else{
  if(p.startsWith('"'))p=p.slice(1,-1);
  p=p.replace(PROJECT_DIR,()=>project);
  if(/[$`~]/.test(p)||(path.sep==='/'&&p.includes('\\')))return null;
 }
 return path.resolve(dir,p);
}
/** Whether a hook command starts ASC's `<name> --hook` with a launcher file that exists for the project directory, as
 * the hook runs it (CodeRabbit 2nd on 79e33eda1: `cd /tmp; node bin/asc-v05.mjs` opens /tmp/bin/asc-v05.mjs): a relative
 * launcher from the place of the `cd` before it; after a `cd` whose place cannot be told, only a launcher that names
 * its own place (absolute, or under $CLAUDE_PROJECT_DIR). */
export function launchesHookIn(command,name,dir){
 return hookLaunchers(command,name).some(({word,cwd})=>{
  const at=cwd===null?dir:cwd===false?null:launcherFile(cwd,dir);
  const f=at!==null?launcherFile(word,at,dir):[launcherFile(word,dir),launcherFile(word,path.join(dir,'..'),dir)].reduce((a,b)=>(a===b?a:null));
  return f!==null&&!!fs.statSync(f,{throwIfNoEntry:false})?.isFile();
 });
}
const runsOf=(settings,hook,dir)=>{
 const list=settings?.hooks?.[hook.event];
 return Array.isArray(list)?list.filter(e=>Array.isArray(e?.hooks)&&e.hooks.some(h=>h?.type==='command'&&launchesHookIn(h.command,hook.name,dir))):[];
};
// A settings file as a JSON object; undefined when absent, null when it is there and cannot be read as one.
const settingsOf=file=>{
 let text;try{text=fs.readFileSync(file,'utf8');}catch(e){return e?.code==='ENOENT'?undefined:null;}
 try{const v=JSON.parse(text.replace(/^\uFEFF/,''));return plain(v)?v:null;}catch{return null;}
};
const turnsHooksOff=(file,keys)=>{const v=settingsOf(file);return v===null||(v!==undefined&&keys.some(k=>v[k]===true));};
function hooksOffOutside({env,home,managedDir}){
 const config=typeof env.CLAUDE_CONFIG_DIR==='string'&&env.CLAUDE_CONFIG_DIR?env.CLAUDE_CONFIG_DIR:path.join(home??os.homedir(),'.claude');
 if(turnsHooksOff(path.join(config,'settings.json'),['disableAllHooks']))return true;
 if(!managedDir)return false;
 const keys=['disableAllHooks','allowManagedHooksOnly'];
 if(turnsHooksOff(path.join(managedDir,'managed-settings.json'),keys))return true;
 let names;try{names=fs.readdirSync(path.join(managedDir,'managed-settings.d'));}catch(e){return e?.code!=='ENOENT';}
 return names.filter(n=>!n.startsWith('.')&&n.endsWith('.json')).some(n=>turnsHooksOff(path.join(managedDir,'managed-settings.d',n),keys));
}
/** Whether both hooks are registered for every directory (the main checkout and the worktree: Claude Code reads the
 * project settings of the directory it was started in). True only when, in each directory, settings.json and
 * settings.local.json (where present) are JSON objects, none sets disableAllHooks, each hook is registered by one of them
 * under matchers covering its tools, the launcher a registered command names exists, no user or managed settings turn
 * hooks off, and the person has not turned the prompt hook, the merge guard or its merge-check evidence check off
 * (ASC_PROMPT_CONTEXT, ASC_MERGE_GUARD, ASC_MERGE_EVIDENCE).
 * Anything else, and any error: false. */
export function hooksRegistered(dirs,{env=process.env,home,managedDir=MANAGED_SETTINGS_DIRS[process.platform]}={}){
 try{
  if(!Array.isArray(dirs)||!dirs.length||dirs.some(d=>typeof d!=='string'||!path.isAbsolute(d)))return false;
  if(/^(?:0|off|false|no)$/i.test(String(env.ASC_PROMPT_CONTEXT??'').trim()))return false;
  // #2716: the merge rule comes before a merge from merge-check, which the merge guard requires (mergeEvidenceDecision);
  // with the guard or its evidence check off (ASC_MERGE_GUARD=0, ASC_MERGE_EVIDENCE=0) a merge can run without
  // merge-check, and the rule does not come before it: the entry then names the Skill, whose text holds the rule.
  // The merge refusals are off by default (on only with ASC_MERGE_GUARD=1), but only the words 0, off, false, no send the
  // entry to the Skill: the entry rules already print the Skill's merge paragraph (ENTRY_SECTIONS 許可されたmerge), so
  // the Skill would add no merge rule, only its whole body to every session.
  if(/^(?:0|off|false|no)$/i.test(String(env.ASC_MERGE_GUARD??'').trim()))return false;
  if(/^(?:0|off|false|no)$/i.test(String(env.ASC_MERGE_EVIDENCE??'').trim()))return false;
  if(hooksOffOutside({env,home,managedDir}))return false;
  return [...new Set(dirs)].every(dir=>{
   const files=['.claude/settings.json','.claude/settings.local.json'].map(n=>settingsOf(path.join(dir,n)));
   if(files.some(v=>v===null||v?.disableAllHooks===true))return false;
   return ENTRY_HOOKS.every(hook=>{
    // Only the runs whose launcher file is there count, for the matchers too (a hand registration of a missing file
    // delivers nothing: CodeRabbit on 16956f325).
    const runs=files.flatMap(v=>v?runsOf(v,hook,dir):[]);
    return runs.length>0&&hook.tools.every(tool=>runs.some(e=>covers(e?.matcher,tool)));
   });
  });
 }catch{return false;}
}
/** What worktree-create writes to stderr after its JSON: the entry rules, the note naming the Skill, or '' (a project
 * whose read trigger does not start with worktree-create: nothing changes there). dirs: the main checkout and the worktree. */
export function entryOutput(dirs,{env=process.env,home,managedDir,packageRoot=defaultPackageRoot()}={}){
 try{
  if(!Array.isArray(dirs)||!startsWithCli(dirs.filter(d=>typeof d==='string'&&path.isAbsolute(d))))return '';
  const rules=env.CLAUDECODE==='1'&&hooksRegistered(dirs,{env,home,...(managedDir!==undefined?{managedDir}:{})})?entryRules(packageRoot):null;
  return rules??entrySkillNote(packageRoot);
 }catch{return '';}
}
