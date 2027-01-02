import {deliveredNotice} from './helpers/delivered-notice.mjs';
/**
 * #2179: the entry rules worktree-create prints instead of a `Skill(asc)` call (src/action-rules.mjs).
 * - The text holds, byte for byte, every block of skills/asc/SKILL.md that the rule ledger marks mustStayInEntry (the
 *   permission boundaries): a block that leaves the printed sections, or a new must-stay rule outside them, fails here.
 * - It is printed only where the project's read trigger starts with worktree-create (v2) and the hooks that give the
 *   other rules are seen in the settings; a v2 project where they are not seen is told to call the Skill; a project
 *   with the v1 trigger or none gets nothing new.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {tempDir} from './helpers/temp-dir.mjs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {entryRules,entryOutput,entrySkillNote,hooksRegistered,ENTRY_SECTIONS,ENTRY_SCENES,ENTRY_READS,READ_TRIGGER_MARK} from '../src/action-rules.mjs';
import {editHookEntry,promptHookEntry,readTriggerText,PROMPT_CANDIDATES} from '../src/project-assets.mjs';
import {entryGuidance} from '../src/merge-guard.mjs';
import {onceGiven,preToolUse as rawPreToolUse} from '../src/edit-context.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const preToolUse=deliveredNotice(rawPreToolUse);
const root=fileURLToPath(new URL('..',import.meta.url));
const skill=fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8');
const ledger=JSON.parse(fs.readFileSync(path.join(root,'docs/asc-rule-ledger.json'),'utf8'));
// The paragraphs and list items of SKILL.md, as test_rule_ledger.mjs reads them.
function skillBlocks(markdown){
 const lines=markdown.split('\n'),out=[];let fence=false,cur=null,i=0;
 if(lines[0]==='---')i=lines.indexOf('---',1)+1;
 for(;i<lines.length;i++){
  const line=lines[i];
  if(/^\s*(?:```|~~~)/.test(line)){fence=!fence;cur=null;continue;}
  if(fence)continue;
  if(!line.trim()||/^#{1,6} /.test(line)){cur=null;continue;}
  if(/^\s*(?:[-*+]|\d+\.) /.test(line)||!cur){cur={line:i+1,text:line};out.push(cur);continue;}
  cur.text+='\n'+line;
 }
 return out;
}

test('the entry rules hold every must-stay block of the Skill body, byte for byte',()=>{
 const text=entryRules(root);
 assert.equal(typeof text,'string');
 const blocks=skillBlocks(skill);
 const must=ledger.sections.flatMap(s=>s.rules).filter(r=>r.mustStayInEntry);
 // #2179 (owner decision 2026-12-15): the six merge and model boundaries left the entry (test/test_rule_gate.mjs).
 assert(must.length>=11,'the ledger lists the permission boundaries');
 for(const rule of must){
  const block=blocks.find(b=>b.text.includes(rule.entry));
  assert(block,`${rule.id}: its entry text is in a block of SKILL.md`);
  assert(text.includes(block.text),`${rule.id}: the whole block (SKILL.md line ${block.line}) is in the entry rules`);
 }
 for(const s of ENTRY_SECTIONS)assert(text.includes(`## ${s.heading}\n`),s.heading);
 // What is not there is named by scene, and the head says what the hooks give.
 assert(text.endsWith(`${ENTRY_READS}\n${ENTRY_SCENES}\n`));
 // #2179 (C): the pointer paragraph of 複数IssueとContextの引継ぎ left the printed rules. Its scenes reach the model before
 // any operation all the same: each is named in the scenes line (always printed with the rules), and the project's read
 // trigger, which is in CLAUDE.md before the first tool call, sends a resumed work, several Issues and the work after a
 // PR to the Skill. A scene dropped from either fails here.
 assert(!text.includes('## 複数IssueとContextの引継ぎ'),'the paragraph is not printed');
 assert(!ENTRY_SECTIONS.some(s=>s.heading==='複数IssueとContextの引継ぎ'));
 const moved=sectionOf(skill,'複数IssueとContextの引継ぎ').split('\n')[0];
 assert.match(moved,/^複数Issue、並列worktree、Context交代・compaction後・中断再開、PR後の修復、進捗報告・判断質問では/,'the scenes of the paragraph that moved');
 for(const scene of ['複数Issue','並列worktree','Context交代','PR後の修復','進捗報告','判断質問','既存worktreeの再開'])assert(ENTRY_SCENES.includes(scene),`the scenes line names ${scene}`);
 assert.match(ENTRY_SCENES,/^次の場面では、その操作の前に`asc` Skillを呼ぶ/);
 const trigger=readTriggerText(root);
 for(const scene of ['作業の再開','複数Issue','PR後の対応'])assert(trigger.includes(scene),`the read trigger names ${scene}`);
 assert.match(trigger,/の依頼だけ、先に`asc` Skillを呼ぶ/);
 // astra C-M5: the work-place exceptions of SKILL.md must reach the Skill before worktree-create makes a standard name.
 // A naming rule of the project cannot be seen by worktree-create, so the trigger names it among the scenes before the
 // first Bash; a folder outside Git and a parent of several repositories make `worktree-create .` fail with nothing
 // made, and the trigger sends that failure to the Skill.
 assert.match(trigger,/出力が示した時・失敗時と、[^。]*独自の命名規約[^。]*の依頼だけ、先に`asc` Skillを呼ぶ/,'the naming rule and the failure go to the Skill');
 for(const scene of ['独自の命名規約','Git未管理','複数repo','`worktree-create`の失敗'])assert(ENTRY_SCENES.includes(scene),`the entry scenes name ${scene}`);
 // astra M4: the three rules of the body that no hook gives are in the printed rules, with a link that resolves from the Skill file.
 assert.match(ENTRY_READS,/機能を消す前は\[テストを足すとき\]\(references\/implementation\.md#テストを足すとき\)を読む。変更範囲が広がった時と最終レビューの前は`start`を実行し直す。/);
 assert(ENTRY_SCENES.includes('角丸の部品にアイコン・文字を置く・直す'));
 assert(fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8').includes('\n## テストを足すとき')||fs.readFileSync(path.join(root,'skills/asc/references/implementation.md'),'utf8').includes('# テストを足すとき'),'the linked section exists');
 // The rules still say these in the Skill body (the rules line restates them, it does not replace the body).
 for(const phrase of ['機能を消す前は同じfileの「テストを足すとき」','最終レビュー前には`start`を更新'])assert(skill.includes(phrase),phrase);
 // (CodeRabbit 5th on cddaf73c3) skillFile gives a native path (\ on Windows): compared with / for every separator.
 assert.match(text.replaceAll(path.sep,'/'),/^ASCの入口の規則（.*skills\/asc\/SKILL\.mdの次の節の原文。このsessionで`asc` Skillを呼んでいなければ、呼ぶ代わりにこれに従う。/);
 // Smaller than the Skill body it stands in for (the body with its heading paragraph is what a Skill call sends).
 assert(text.length<skill.length*0.8,`${text.length} of ${skill.length}`);
});

function sectionOf(markdown,heading){const at=markdown.indexOf(`\n## ${heading}\n`);assert(at>=0,heading);const rest=markdown.slice(at+heading.length+5);const end=rest.search(/\n## /);return (end<0?rest:rest.slice(0,end)).trim();}

test('a missing section gives no partial rules: the Skill is named instead',t=>{
 const pkg=tempDir('asc-entry-pkg-');t.after(()=>fs.rmSync(pkg,{recursive:true,force:true}));
 fs.mkdirSync(path.join(pkg,'skills/asc'),{recursive:true});
 fs.writeFileSync(path.join(pkg,'skills/asc/SKILL.md'),skill.replace('## 独立レビューと提出','## 別の見出し'));
 assert.equal(entryRules(pkg),null);
 const f=project(t,{});
 assert.equal(entryOutput([f.dir],{...f.options,packageRoot:pkg}),entrySkillNote(pkg));
});

const V2=()=>`# P\n\n<!-- asc:read-trigger v2 -->\n${readTriggerText(root)}\n<!-- /asc:read-trigger -->\n`;
const V1='# P\n\n<!-- asc:read-trigger v1 -->\nfileを探す・読む前に`asc` Skillを呼ぶ\n<!-- /asc:read-trigger -->\n';
const HOOKS=()=>({hooks:{PreToolUse:[editHookEntry()],UserPromptSubmit:[promptHookEntry()]}});
// A project directory with CLAUDE.md, settings and the launcher; home and managedDir are empty directories of the test.
function project(t,{claude=V2(),settings=HOOKS(),local,launcher=true,user,managed}){
 const base=tempDir('asc-entry-');t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const dir=path.join(base,'p'),home=path.join(base,'home'),managedDir=path.join(base,'managed');
 fs.mkdirSync(path.join(dir,'.claude'),{recursive:true});fs.mkdirSync(path.join(home,'.claude'),{recursive:true});fs.mkdirSync(managedDir);
 if(claude!==null)fs.writeFileSync(path.join(dir,'CLAUDE.md'),claude);
 if(settings!==null)fs.writeFileSync(path.join(dir,'.claude/settings.json'),typeof settings==='string'?settings:JSON.stringify(settings));
 if(local)fs.writeFileSync(path.join(dir,'.claude/settings.local.json'),JSON.stringify(local));
 if(launcher){fs.mkdirSync(path.join(dir,'.agent-skill-chain/bin'),{recursive:true});fs.writeFileSync(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),'');}
 if(user)fs.writeFileSync(path.join(home,'.claude/settings.json'),JSON.stringify(user));
 if(managed)fs.writeFileSync(path.join(managedDir,'managed-settings.json'),JSON.stringify(managed));
 return {dir,options:{env:{CLAUDECODE:'1'},home,managedDir,packageRoot:root}};
}

test('the rules are printed where the read trigger starts with worktree-create and both hooks are registered',t=>{
 const f=project(t,{});
 assert.equal(hooksRegistered([f.dir],f.options),true);
 assert.equal(entryOutput([f.dir],f.options),entryRules(root));
 // The main checkout and the worktree: both must register the hooks; the trigger in either is enough.
 const g=project(t,{claude:null});
 assert.equal(entryOutput([f.dir,g.dir],f.options),entryRules(root));
 const h=project(t,{settings:null});
 assert.equal(entryOutput([f.dir,h.dir],f.options),entrySkillNote(root));
});

test('a v2 project where the hooks are not seen is told to call the Skill',async t=>{
 const note=entrySkillNote(root);
 assert.match(note,/このsessionで`asc` Skillを呼んでいなければ、次の操作の前に呼んで本文に従う/);
 const cases={
  'another Host (no CLAUDECODE)':[{},o=>({...o,env:{}})],
  'no settings file':[{settings:null}],
  'installed with --no-edit-hook':[{settings:{hooks:{UserPromptSubmit:[promptHookEntry()]}}}],
  'installed with --no-prompt-context-hook':[{settings:{hooks:{PreToolUse:[editHookEntry()]}}}],
  'the edit hook under a matcher without Bash':[{settings:{hooks:{PreToolUse:[{...editHookEntry(),matcher:'Edit|Write|MultiEdit'}],UserPromptSubmit:[promptHookEntry()]}}}],
  // (CodeRabbit 5th on cddaf73c3) Every tool but NotebookEdit: a notebook edit would get no section, so the Skill is named.
  'the edit hook under a matcher without NotebookEdit':[{settings:{hooks:{PreToolUse:[{...editHookEntry(),matcher:'Edit|Write|MultiEdit|Bash|Agent|Task'}],UserPromptSubmit:[promptHookEntry()]}}}],
  'disableAllHooks in the project settings':[{settings:{...HOOKS(),disableAllHooks:true}}],
  'disableAllHooks in settings.local.json':[{local:{disableAllHooks:true}}],
  'settings that are not JSON':[{settings:'{'}],
  'the launcher of the command is missing':[{launcher:false}],
  'disableAllHooks in the user settings':[{user:{disableAllHooks:true}}],
  'allowManagedHooksOnly in the managed settings':[{managed:{allowManagedHooksOnly:true}}],
  'the prompt hook turned off by the person':[{},o=>({...o,env:{CLAUDECODE:'1',ASC_PROMPT_CONTEXT:'0'}})],
  // #2716: without the merge guard or its evidence check a merge may run without merge-check, which gives the merge rule
  'the merge guard turned off by the person':[{},o=>({...o,env:{CLAUDECODE:'1',ASC_MERGE_GUARD:'0'}})],
  'the merge-check evidence check turned off by the person':[{},o=>({...o,env:{CLAUDECODE:'1',ASC_MERGE_EVIDENCE:'off'}})],
  'a relative directory':[{},o=>o,()=>['p']],
 };
 for(const [name,[shape,change=o=>o,dirs]] of Object.entries(cases)){
  await t.test(name,t2=>{
   const f=project(t2,shape);
   // A relative directory cannot be read at all: no trigger is seen either, so nothing is printed (as for v1).
   assert.equal(entryOutput(dirs?dirs():[f.dir],change(f.options)),dirs?'':note);
   // Another Host: the settings may register the hooks, but no Claude Code runs them.
   assert.equal(hooksRegistered(dirs?dirs():[f.dir],change(f.options)),name.startsWith('another Host'));
  });
 }
});

// A hand registration names its own launcher file, which must be there for the project directory (CodeRabbit on 16956f325:
// one whose file is missing delivers nothing, and the entry then skips the Skill for nothing).
const handLaunchers=(dir,files=['tools/asc-v05.mjs','bin/asc-v05.mjs'])=>{for(const f of files){fs.mkdirSync(path.dirname(path.join(dir,f)),{recursive:true});fs.writeFileSync(path.join(dir,f),'');}};
test('the hooks registered by hand or in settings.local.json count',t=>{
 const hand={hooks:{PreToolUse:[{matcher:'Edit|Write|MultiEdit|NotebookEdit',hooks:[{type:'command',command:"node 'tools/asc-v05.mjs' edit-context --hook"}]},{matcher:'Bash|Agent|Task',hooks:[{type:'command',command:'node bin/asc-v05.mjs edit-context --hook 2>/dev/null'}]}],UserPromptSubmit:[{hooks:[{type:'command',command:'node bin/asc-v05.mjs prompt-context --hook'}]}]}};
 const byHand=project(t,{settings:hand,launcher:false});handLaunchers(byHand.dir);
 assert.equal(hooksRegistered([byHand.dir],project(t,{}).options),true);
 // The same registration where a launcher file is missing: the Skill is named instead.
 for(const missing of ['tools/asc-v05.mjs','bin/asc-v05.mjs']){
  const g=project(t,{settings:hand,launcher:false});handLaunchers(g.dir,['tools/asc-v05.mjs','bin/asc-v05.mjs'].filter(x=>x!==missing));
  assert.equal(hooksRegistered([g.dir],g.options),false,missing);
  assert.equal(entryOutput([g.dir],g.options),entrySkillNote(root),missing);
 }
 // A launcher under $CLAUDE_PROJECT_DIR, or absolute, is resolved too; one under another variable or ~ cannot be.
 const at=(edit,prompt,files)=>{const h=project(t,{settings:{hooks:{PreToolUse:[{matcher:'Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task',hooks:[{type:'command',command:edit}]}],UserPromptSubmit:[{hooks:[{type:'command',command:prompt}]}]}},launcher:false});handLaunchers(h.dir,files);return hooksRegistered([h.dir],h.options);};
 assert.equal(at('node "$CLAUDE_PROJECT_DIR/bin/asc-v05.mjs" edit-context --hook','node "${CLAUDE_PROJECT_DIR}/bin/asc-v05.mjs" prompt-context --hook',['bin/asc-v05.mjs']),true);
 assert.equal(at('node "$CLAUDE_PROJECT_DIR/bin/asc-v05.mjs" edit-context --hook','node "$CLAUDE_PROJECT_DIR/bin/asc-v05.mjs" prompt-context --hook',[]),false,'missing under $CLAUDE_PROJECT_DIR');
 assert.equal(at('node "$HOME/bin/asc-v05.mjs" edit-context --hook','node bin/asc-v05.mjs prompt-context --hook',['bin/asc-v05.mjs']),false,'another variable');
 assert.equal(at('node ~/bin/asc-v05.mjs edit-context --hook','node bin/asc-v05.mjs prompt-context --hook',['bin/asc-v05.mjs']),false,'a home path');
 const f=project(t,{settings:{},local:HOOKS()});
 assert.equal(hooksRegistered([f.dir],f.options),true);
});

// #2179 (astra B-M4): only a command that starts ASC's hook counts as registered. A command that only names the words
// (echo, a comment, a quoted string, `:`), sends the hook's output elsewhere, or starts a launcher ASC does not ship
// cannot be told to deliver the rules: the session is sent to the Skill (the safe side). The same holds for the edit
// hook that start reads (editHookRegistered).
test('a command that only mentions the hook, or whose launch cannot be told, is not counted as registered',async t=>{
 const {editHookRegistered}=await import('../src/project-assets.mjs');
 const settingsWith=(edit,prompt)=>({hooks:{PreToolUse:[{matcher:'Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task',hooks:[{type:'command',command:edit}]}],UserPromptSubmit:[{hooks:[{type:'command',command:prompt}]}]}});
 const PROMPT=promptHookEntry().hooks[0].command,EDIT=editHookEntry().hooks[0].command;
 const rows=[
  // [label, edit command, prompt command, registered]
  ['ASC\'s own commands',EDIT,PROMPT,true],
  ['the development launcher by hand','node bin/asc-v05.mjs edit-context --hook','node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" prompt-context --hook 2>/dev/null || :',true],
  // (CodeRabbit on 16956f325) A launch that runs only on a condition the hook cannot see, or after an exit, does not count.
  ['after && (runs only if the part before succeeds)','false && node .agent-skill-chain/bin/asc.mjs edit-context --hook',PROMPT,false],
  ['after && in the prompt hook',EDIT,'true && node .agent-skill-chain/bin/asc.mjs prompt-context --hook',false],
  ['after an exit','exit 0; node .agent-skill-chain/bin/asc.mjs edit-context --hook',PROMPT,false],
  ['after an exit on its own line',EDIT,'exit\nnode .agent-skill-chain/bin/asc.mjs prompt-context --hook',false],
  ['after a command that may fail, with ;','cd "$CLAUDE_PROJECT_DIR"; node .agent-skill-chain/bin/asc.mjs edit-context --hook || :',PROMPT,true],
  ['echo of both words','echo edit-context --hook','echo prompt-context --hook',false],
  ['echo of the edit words only','echo edit-context --hook',PROMPT,false],
  ['echo of the prompt words only',EDIT,'echo prompt-context --hook',false],
  ['echo of the whole launch',`echo 'node .agent-skill-chain/bin/asc.mjs edit-context --hook'`,PROMPT,false],
  ['a comment','true # node .agent-skill-chain/bin/asc.mjs edit-context --hook',PROMPT,false],
  ['the no-op command',': node .agent-skill-chain/bin/asc.mjs edit-context --hook',PROMPT,false],
  ['a quoted argument of another command',EDIT,`printf '%s\\n' "node x/asc.mjs prompt-context --hook"`,false],
  ['the output sent to a log','node .agent-skill-chain/bin/asc.mjs edit-context --hook >>/tmp/hook.log',PROMPT,false],
  ['a launcher ASC does not ship','asc edit-context --hook',PROMPT,false],
  ['another script of the same name','node tools/other.mjs edit-context --hook',PROMPT,false],
  ['inside sh -c (cannot be told)',`sh -c 'node x/asc.mjs edit-context --hook'`,PROMPT,false],
  ['the body of a here-document','cat <<EOF\nnode .agent-skill-chain/bin/asc.mjs edit-context --hook\nEOF',PROMPT,false],
  ['the output piped away','node .agent-skill-chain/bin/asc.mjs edit-context --hook | cat >/dev/null',PROMPT,false],
  ['a launcher on PATH (presence and version not seen)','asc-v05 edit-context --hook',PROMPT,false],
  ['npx (presence and version not seen)',EDIT,'npx agent-skill-chain prompt-context --hook',false],
  // (CodeRabbit 2nd on 79e33eda1) An exit that may run before the launch, whatever joins it (&&, ||, a branch of if),
  // leaves the launch unknown: a hand form with one does not count. ASC's own prompt hook (its guards exit on purpose)
  // still counts, with any candidate list.
  ['an exit after && before the launch','true && exit 0; node .agent-skill-chain/bin/asc.mjs edit-context --hook',PROMPT,false],
  ['an exit after || before the prompt launch',EDIT,'false || exit 0; node .agent-skill-chain/bin/asc.mjs prompt-context --hook',false],
  ['an exit in a branch of if','if true; then exit 0; fi; node .agent-skill-chain/bin/asc.mjs edit-context --hook',PROMPT,false],
  ['an exec before the prompt launch',EDIT,'true && exec true; node .agent-skill-chain/bin/asc.mjs prompt-context --hook',false],
  ['ASC\'s prompt hook with another candidate list',EDIT,PROMPT.replace(`'${PROMPT_CANDIDATES}'`,"'merge|deploy'"),true],
  // (CodeRabbit 2nd on 79e33eda1) A relative launcher is resolved where the hook runs it: after a cd, from there; after a
  // cd whose place cannot be told, not at all.
  ['a cd elsewhere before a relative launcher','cd /; node bin/asc-v05.mjs edit-context --hook',PROMPT,false,false],
  ['a cd to an unknown place before a relative launcher','cd "$HOME"; node bin/asc-v05.mjs edit-context --hook',PROMPT,false,false],
  ['a cd that may not run before a relative launcher','true && cd /; node bin/asc-v05.mjs edit-context --hook',PROMPT,false,false],
  ['a cd into the project before a relative launcher','cd "$CLAUDE_PROJECT_DIR"; node bin/asc-v05.mjs edit-context --hook',PROMPT,true,true],
  ['a cd into a directory of the project','cd bin; node asc-v05.mjs edit-context --hook',PROMPT,true,true],
  // (CodeRabbit 3rd on 970122229) $CLAUDE_PROJECT_DIR names the project wherever the cd went.
  ['a cd into a directory, the launcher under $CLAUDE_PROJECT_DIR','cd bin; node "$CLAUDE_PROJECT_DIR/bin/asc-v05.mjs" edit-context --hook',PROMPT,true,true],
  ['a cd to an unknown place, the launcher under $CLAUDE_PROJECT_DIR','cd "$HOME"; node "$CLAUDE_PROJECT_DIR/bin/asc-v05.mjs" edit-context --hook',PROMPT,true,true],
 ];
 for(const [label,edit,prompt,want,start] of rows){
  const f=project(t,{settings:settingsWith(edit,prompt)});handLaunchers(f.dir,['bin/asc-v05.mjs']);
  assert.equal(hooksRegistered([f.dir],f.options),want,label);
  assert.equal(entryOutput([f.dir],f.options),want?entryRules(root):entrySkillNote(root),label);
  assert.equal(editHookRegistered([f.dir],{env:{},home:f.options.home,managedDir:f.options.managedDir}),start??(edit===EDIT||edit.startsWith('node bin/')||edit.startsWith('cd ')),`start: ${label}`);
 }
 // start reads the same launch: a hand registration whose launcher file is missing does not count there either.
 const g=project(t,{settings:settingsWith('node bin/asc-v05.mjs edit-context --hook',PROMPT)});
 assert.equal(editHookRegistered([g.dir],{env:{},home:g.options.home,managedDir:g.options.managedDir}),false,'start: the hand launcher is missing');
});

test('a project with the v1 trigger or none gets nothing new',t=>{
 for(const claude of [V1,null,'# P\n']){
  const f=project(t,{claude});
  assert.equal(entryOutput([f.dir],f.options),'');
 }
 assert.equal(entryOutput(null),'');
 // The block project-assets appends is v2, and the mark reads the version of any block.
 assert.equal(READ_TRIGGER_MARK.exec(V2())[1],'2');assert.equal(READ_TRIGGER_MARK.exec(V1)[1],'1');
 // A hand-adopted block in AGENTS.md counts too (the note then names the Skill for a Host without the hooks).
 const a=project(t,{claude:null});fs.writeFileSync(path.join(a.dir,'AGENTS.md'),V2());
 assert.equal(entryOutput([a.dir],{...a.options,env:{}}),entrySkillNote(root));
});

test('worktree-create prints the rules on stderr after its one JSON line, and nothing new without the v2 trigger',t=>{
 const base=tempDir('asc-entry-cli-');t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const home=path.join(base,'home');fs.mkdirSync(home);
 // (CodeRabbit on 3fc827db8) The user's Git configuration and hooks are not inherited.
 const gitEnv={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:os.devNull};
 const git=(dir,...a)=>{const r=spawnSync('git',['-C',dir,'-c','user.name=t','-c','user.email=t@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath='+os.devNull,...a],{encoding:'utf8',env:gitEnv});assert.equal(r.status,0,r.stderr);return r.stdout;};
 const make=(name,claude)=>{
  const dir=path.join(base,name);fs.mkdirSync(path.join(dir,'.claude'),{recursive:true});fs.mkdirSync(path.join(dir,'.agent-skill-chain/bin'),{recursive:true});
  git(dir,'init','-q','-b','main');
  fs.writeFileSync(path.join(dir,'CLAUDE.md'),claude);fs.writeFileSync(path.join(dir,'.claude/settings.json'),JSON.stringify(HOOKS()));fs.writeFileSync(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),'');
  git(dir,'add','-A');git(dir,'commit','-q','-m','init');
  return fs.realpathSync(dir);
 };
 const run=(dir,env)=>spawnSync(process.execPath,[path.join(root,'bin/asc-v05.mjs'),'worktree-create',dir,'7','feature','x','main'],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:home,CLAUDE_CONFIG_DIR:path.join(home,'.claude'),...env}});
 const v2=run(make('v2',V2()),{CLAUDECODE:'1'});
 assert.equal(v2.status,0,v2.stderr);
 assert.equal(v2.stdout.trim().split('\n').length,1);assert.equal(JSON.parse(v2.stdout).branch,'feature/7-x');
 // Managed settings of the machine that turn hooks off give the note instead: both are a complete answer.
 assert([entryRules(root),entrySkillNote(root)].includes(v2.stderr),v2.stderr.slice(0,200));
 const other=run(make('other',V2()),{});
 assert.equal(other.status,0,other.stderr);assert.equal(other.stderr,entrySkillNote(root));
 const v1=run(make('v1',V1),{CLAUDECODE:'1'});
 assert.equal(v1.status,0,v1.stderr);assert.equal(v1.stderr,'');
});

// A real-host run piped the call (`… worktree-create … 2>&1 | tail -20`): only the end of the rules reached the model.
test('a worktree-create whose output is cut gets the whole text from the hook, once per session',t=>{
 const f=project(t,{});
 const stateDir=path.join(path.dirname(f.dir),'state');
 const asc='node .agent-skill-chain/bin/asc.mjs worktree-create . 7 feature x main';
 const input=(command,session_id='s1')=>({hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command},cwd:f.dir,session_id});
 const deliverEntry=deliveredNotice((call,options)=>{const text=entryGuidance(call,{...options,once:onceGiven(call,options.stateDir)});return text?JSON.stringify({hookSpecificOutput:{additionalContext:text}}):'';});
 const give=(command,session)=>{const out=deliverEntry(input(command,session),{env:{},packageRoot:root,stateDir});return out?JSON.parse(out).hookSpecificOutput.additionalContext:'';};
 // The whole output is shown: the CLI's own stderr carries the rules, the hook adds nothing.
 for(const whole of [asc,`${asc} 2>&1`,`cat CLAUDE.md | head -5; ${asc}`,`${asc} && cat src/a.js | head -40`,`ls > /dev/null\n${asc}`,'echo worktree-create | cat','node .agent-skill-chain/bin/asc.mjs worktree-create --help | cat',`printf y | ${asc}`])
  assert.equal(give(whole,'whole'),'',whole);
 const body=[entryRules(root),entrySkillNote(root)];
 const cut=[`${asc} 2>&1 | tail -20`,`${asc} | head -60`,`${asc} 2>/dev/null`,`${asc} > /tmp/out.txt 2>&1`,`W=$(${asc})`,`cat CLAUDE.md; ${asc} 2>&1 | tail -5 && ls`,`printf y | 2>/dev/null ${asc}`,`printf y | ${asc} | tail -3`];
 cut.forEach((command,i)=>{
  const text=give(command,`cut-${i}`);
  assert.match(text,/^ASCの案内（この`worktree-create`の出力は絞られている/,command);
  // Managed settings of the machine that turn hooks off give the note instead: both are a complete answer.
  assert(body.some(b=>text.endsWith(b.trimEnd())),command);
  // Once per session: a second cut call in the same session repeats nothing.
  assert.equal(give(command,`cut-${i}`),'',command);
 });
 // A project whose trigger does not start with worktree-create gets nothing.
 const v1=project(t,{claude:V1});
 // (CodeRabbit on 16956f325) The cut is read from the command that holds the call (src/bash-writes.mjs lex and commands):
 // a line continuation does not end it, and the word in another command (echo) is not the call.
 const read=(command,i)=>give(command,`read-${i}`);
 [`${asc} \\\n  2>&1 | tail -20`,`echo worktree-create; ${asc} 2>&1 | tail -20`,`( ${asc} ) | tail -5`,`{ ${asc}; } 2>&1 | tail -5`,`sh -c '${asc}' | tail -3`,`echo "$(${asc})"`,`${asc} |& tail -3`,`${asc} &> out.txt`]
  .forEach((command,i)=>assert.match(read(command,i),/^ASCの案内（この`worktree-create`の出力は絞られている/,command));
 [`echo worktree-create | cat; ${asc}`,`echo worktree-create 2>&1 | tail -1\n${asc}`,`${asc} >&2`,`${asc} 2>&1 >&2`,`${asc} < in.txt`,`( ${asc} ); ls | tail -1`,`{ ${asc}; }; ls | tail -1`]
  .forEach((command,i)=>assert.equal(read(command,`w${i}`),'',command));
 // (CodeRabbit 2nd on 79e33eda1) The compound commands carry the cut of what follows them to the calls inside, as a group
 // does: if … fi, for/while/until … done, case … esac. Without a cut after them, nothing.
 [`if true; then ${asc}; fi 2>&1 | tail -1`,`for i in 1; do ${asc}; done 2>&1 | tail -1`,`while true; do ${asc}; break; done > out.txt`,`until false; do ${asc}; break; done | head -3`,
  `if false; then :; else ${asc}; fi | tail -1`,`if ${asc}; then :; fi 2>/dev/null`,`case x in x) ${asc};; esac | tail -1`,`{ if true; then ${asc}; fi; } | tail -1`]
  .forEach((command,i)=>assert.match(read(command,`c${i}`),/^ASCの案内（この`worktree-create`の出力は絞られている/,command));
 [`if true; then ${asc}; fi`,`for i in 1; do ${asc}; done 2>&1`,`if true; then ${asc}; fi; ls | tail -1`,`case x in x) ${asc};; esac`]
  .forEach((command,i)=>assert.equal(read(command,`cw${i}`),'',command));
 // (CodeRabbit 5th on cddaf73c3) A compound command right after then, else or do opens its own group: the inner fi
 // closes the inner one, and the cut after the outer fi reaches the call. Without a cut, still nothing.
 [`if true; then if true; then ${asc}; fi; fi 2>/dev/null`,`if false; then :; else if true; then ${asc}; fi; fi | tail -1`,`for i in 1; do if true; then ${asc}; fi; done > out.txt`,`if true; then for i in 1; do ${asc}; done; fi | head -3`,`if true; then { ${asc}; }; fi 2>&1 | tail -1`]
  .forEach((command,i)=>assert.match(read(command,`n${i}`),/^ASCの案内（この`worktree-create`の出力は絞られている/,command));
 [`if true; then if true; then ${asc}; fi; fi`,`for i in 1; do if true; then ${asc}; fi; done 2>&1`,`if true; then if true; then ${asc}; fi; fi; ls | tail -1`]
  .forEach((command,i)=>assert.equal(read(command,`nw${i}`),'',command));
 // (CodeRabbit 3rd on 970122229) A word that is a property of every object (constructor, toString) is no keyword.
 [`{ constructor || :; ${asc}; } 2>&1 | tail -1`,`{ toString || :; ${asc}; } | tail -1`]
  .forEach((command,i)=>assert.match(read(command,`p${i}`),/^ASCの案内（この`worktree-create`の出力は絞られている/,command));
 assert.equal(entryGuidance({...input(cut[0],'v1'),cwd:v1.dir},{env:{},packageRoot:root,once:onceGiven(input(cut[0],'v1'),stateDir)}),'');
 // The hook's whole output for the call carries it (src/edit-context.mjs OPERATION_GUIDANCE).
 const out=preToolUse(input(cut[0],'hook'),{stateDir,packageRoot:root});
 const shown=out?JSON.parse(out).hookSpecificOutput:{};
 assert.match(shown.additionalContext??'',/この`worktree-create`の出力は絞られている/);
 // Guidance only: the call is never refused or asked about by this.
 assert.equal(shown.permissionDecision,undefined);
});

// The work place of a new worktree is the absolute path in the `repo` field of worktree-create's one-line JSON. Its name
// carries the creation time, so a same-call `cd <repo-root>/.worktrees/*-<Issue>-<slug>` guessed it: 12 of 19 measured
// runs used such a glob and 7 failed (a `none` put into the name). No distributed text shows a glob into .worktrees,
// and the entry, the read trigger and the help name the field.
test('the guidance takes the work place from the repo field of worktree-create, never from a .worktrees glob',()=>{
 const shipped=[];
 const walk=dir=>{for(const e of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(p.endsWith('.md'))shipped.push(p);}};
 walk('skills');walk('v05');
 // v05/USAGE.md keeps one `cd /r/.worktrees/*-7-gcd` as the input edit-context reads, not as a way to reach the place.
 for(const p of shipped)assert.doesNotMatch(fs.readFileSync(path.join(root,p),'utf8'),p.startsWith('skills')?/\.worktrees\/\*/:/worktree-create[^\n]*&& cd [^\n`]*\.worktrees\/\*/,`${p} shows a glob into .worktrees`);
 assert.match(skill,/作業場所の絶対pathは出力のJSONの`repo`で、以後の`cd`・読取りに使う（globで推測しない）。/);
 assert.match(readTriggerText(root),/（fileは出力の`repo`の絶対pathで読む）/);
 assert.doesNotMatch(readTriggerText(root),/同じBashの後ろに続ける/);
 const help=spawnSync(process.execPath,[path.join(root,'bin/asc-v05.mjs'),'worktree-create','--help'],{encoding:'utf8'});
 assert.match(help.stdout+help.stderr,/`repo`が作ったworktreeの絶対path/);
});

// A Reviewer's question about the target's spec does not end the work on a question to the user: the entry and the
// rule of the question records say to proceed with the most conservative default and report it with how to change it.
test('the entry and the question rule proceed on a spec question with a provisional decision',()=>{
 assert.match(skill,/レビューの質問が依頼に無い対象の仕様を問うなら、依頼の文言どおりでほかの挙動を変えない既定を仮の決定として進め、報告では決めた内容と変え方を知らせ、決定を求めない（\[質問の処置\]\(references\/review\.md#質問の処置\)）。/);
 assert.match(skill,/判断を求め（レビューの質問は上の既定）/);
 const review=fs.readFileSync(path.join(root,'skills/asc/references/review.md'),'utf8');
 assert.match(review,/仮の決定を報告に書く/);
 assert.match(review,/決定を求める問いで終えない/);
 // #2550: a question blocks neither the PR nor merge-check; the owner's record is not awaited.
 assert.match(review,/commit・PRの提出・mergeは判断者の記録を待たない/);
 assert.match(skill,/回答のない仮置きに依存する採否の結論・完了の判断・Issueのclose・mergeは、判断者が答えるまで行わない/);
});
