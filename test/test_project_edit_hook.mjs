import {tempDir} from './helpers/temp-dir.mjs';
/**
 * Edit-time hook in the default install: with the Claude Code host, project-assets shows adding one PreToolUse entry
 * (edit-context --hook) to .claude/settings.json and `--apply` adds it unless --no-edit-hook declines it. Counterexamples:
 * the plan writes nothing, a non-canonical/commented/CRLF/BOM settings file or disableAllHooks gets manual text and no
 * write (the rest of the install still applies), an existing registration (also in settings.local.json) is not doubled,
 * existing entries and keys are kept, the outcome is recorded once and never re-added, Codex-only registration gets no
 * proposal, uninstall removes only the exact entry ASC added, and the registered command never fails or prints when
 * Node's launcher is missing.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {projectAssets,uninstallProjectAssets,editHookEntry,legacyEditHookEntry,previousEditHookEntry,legacyContinueEditHookEntry,specHookEntry,resumeHookEntry,legacyResumeHookEntry,EDIT_HOOK_COMMAND,SPEC_HOOK_COMMAND,RESUME_HOOK_COMMAND,EDIT_HOOK_PATH} from '../src/project-assets.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const sha=b=>createHash('sha256').update(b).digest('hex');
// Same isolation as test_post_merge_check and test_edit_context: no inherited GIT_* (a hook running npm test sets them,
// and GIT_DIR/GIT_WORK_TREE would send the fixture's writes to the caller's repository), no global or system config or hooks.
const GIT_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
function fixture(t){
 const root=tempDir('asc-edit-hook-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd:repo,encoding:'utf8',stdio:'pipe',env:GIT_ENV});
 git('init','-q');
 fs.writeFileSync(path.join(repo,'app.txt'),'base');git('add','.');git('commit','-qm','base');
 const work=path.join(root,'work');git('worktree','add','-qb','task',work);
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 return {work,pkg,settings:path.join(work,EDIT_HOOK_PATH),local:path.join(work,'.claude/settings.local.json')};
}
// The edit-hook tests decline the spec hook (its own tests below add it), so their settings hold the edit hook alone.
const opts=(f,extra={})=>({packageRoot:f.pkg,registerClaudeSkill:true,noSpecHook:true,noResumeHook:true,noSecretHook:true,noNotifyHook:true,noDelegationStopHook:true,noPromptHook:true,...extra});
const record=f=>JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8'));
const canonical=v=>JSON.stringify(v,null,2)+'\n';
const put=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};

test('the plan shows creating .claude/settings.json with the entry and writes nothing; --apply creates it and records it once',t=>{
 const f=fixture(t);
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.editHook.onApply,'claude-settings');
 const o=plan.editHook.options[0];
 assert.deepEqual([o.id,o.path,o.action,o.beforeSha256],['claude-settings',EDIT_HOOK_PATH,'create','absent']);
 assert.match(o.diff,/^--- \/dev\/null\n\+\+\+ b\/\.claude\/settings\.json\n@@ -0,0 \+1,17 @@\n/);
 assert(o.diff.includes('edit-context --hook 2>/dev/null || :'));
 assert(!fs.existsSync(f.settings),'the plan writes nothing');
 const applied=projectAssets(f.work,opts(f,{apply:true}));
 const bytes=fs.readFileSync(f.settings);
 assert.equal(bytes.toString(),canonical({hooks:{PreToolUse:[editHookEntry()]}}));
 assert.equal(sha(bytes),o.afterSha256);
 assert.deepEqual(applied.editHookAdopted,{id:'claude-settings',path:EDIT_HOOK_PATH,action:'create',beforeSha256:'absent',afterSha256:o.afterSha256});
 assert(applied.notices.some(n=>n.includes(EDIT_HOOK_PATH)&&n.includes('remove that PreToolUse entry')),'the user is told what was added and how to take it back');
 assert.deepEqual(record(f).editHook,{state:'adopted',path:EDIT_HOOK_PATH,created:true});
 const again=projectAssets(f.work,opts(f));
 assert.deepEqual([again.editHook.adopted,again.editHook.options.length,again.editHook.onApply],[true,0,null]);
 // Removing the entry later is the owner's choice: it is not added again.
 fs.writeFileSync(f.settings,canonical({}));
 projectAssets(f.work,opts(f,{apply:true}));
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({}));
});

test('an existing settings file in the exact 2-space form keeps every key and entry; the hook is appended as its own item',t=>{
 const f=fixture(t);
 const mine={matcher:'Bash',hooks:[{type:'command',command:'echo mine'}]};
 const before=canonical({permissions:{allow:['Bash(npm test)']},hooks:{PreToolUse:[mine],Stop:[{hooks:[{type:'command',command:'true'}]}]}});
 put(f.settings,before);
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.editHook.options[0].action,'update');
 assert.equal(plan.editHook.options[0].beforeSha256,sha(before));
 projectAssets(f.work,opts(f,{apply:true}));
 const after=JSON.parse(fs.readFileSync(f.settings,'utf8'));
 assert.deepEqual(after,{permissions:{allow:['Bash(npm test)']},hooks:{PreToolUse:[mine,editHookEntry()],Stop:[{hooks:[{type:'command',command:'true'}]}]}});
 assert.equal(record(f).editHook.created,false);
 // uninstall takes out only the entry ASC added and keeps the owner's file.
 // The rewrite keeps the file's mode also under a restrictive umask (the create mode alone is masked).
 if(process.platform!=='win32')fs.chmodSync(f.settings,0o644);
 const mask=process.platform!=='win32'?process.umask(0o077):null;
 let removal;try{removal=uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});}finally{if(mask!==null)process.umask(mask);}
 assert(removal.changes.some(c=>c.kind==='edit-hook'&&c.action==='update'));
 assert.equal(fs.readFileSync(f.settings,'utf8'),before);
 if(process.platform!=='win32')assert.equal(fs.statSync(f.settings).mode&0o777,0o644);
});

test('settings ASC cannot extend byte-exactly, or with hooks disabled, get manual text and no write; the install still applies',t=>{
 const cases=[
  ['four spaces',JSON.stringify({a:1},null,4)+'\n'],
  ['comment','{\n  // mine\n  "a": 1\n}\n'],
  ['CRLF',canonical({a:1}).replaceAll('\n','\r\n')],
  ['BOM','﻿'+canonical({a:1})],
  ['duplicate key','{\n  "a": 1,\n  "a": 2\n}\n'],
  ['no final newline',JSON.stringify({a:1},null,2)],
  ['array',canonical([1])],
  ['hooks shape',canonical({hooks:{PreToolUse:{}}})],
  ['disableAllHooks',canonical({disableAllHooks:true})],
 ];
 for(const [name,text] of cases){
  const f=fixture(t);put(f.settings,text);
  const plan=projectAssets(f.work,opts(f));
  assert.equal(plan.editHook.options.length,0,name);assert.equal(plan.editHook.onApply,null,name);
  assert.equal(typeof plan.editHook.manual.reason,'string',name);
  assert(plan.editHook.manual.text.includes('edit-context --hook'),name);
  const applied=projectAssets(f.work,opts(f,{apply:true}));
  assert.equal(applied.applied,true,name);
  assert.equal(fs.readFileSync(f.settings,'utf8'),text,name);
  assert.equal(record(f).editHook,undefined,`${name}: manual is not recorded`);
 }
});

test('an existing registration (settings.json or settings.local.json) is not doubled and is recorded as present',t=>{
 const own={hooks:{PreToolUse:[{matcher:'Edit|Write|MultiEdit|Bash',hooks:[{type:'command',command:'node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" edit-context --hook',timeout:10}]}]}};
 for(const where of ['settings','local']){
  const f=fixture(t);put(f[where],canonical(own));
  const plan=projectAssets(f.work,opts(f));
  assert.equal(plan.editHook.options.length,0,where);
  projectAssets(f.work,opts(f,{apply:true}));
  assert.equal(fs.readFileSync(f[where],'utf8'),canonical(own),where);
  if(where==='local')assert(!fs.existsSync(f.settings));
  assert.deepEqual(record(f).editHook,{state:'present'},where);
 }
 {
  // A mention outside a PreToolUse command hook is not a registration.
  const f=fixture(t);put(f.settings,canonical({hooks:{Stop:[{hooks:[{type:'command',command:'echo edit-context --hook'}]}]}}));
  assert.equal(projectAssets(f.work,opts(f)).editHook.options.length,1,'a Stop hook that only mentions it');
 }
 // Hand-written forms without a space after the words are registrations too (no second hook process).
 for(const command of ['node .agent-skill-chain/bin/asc.mjs edit-context --hook>>/tmp/hook.log',"sh -c 'node x/asc.mjs edit-context --hook'",'asc edit-context --hook;true','asc edit-context --hook|tee -a log']){
  const f=fixture(t);put(f.settings,canonical({hooks:{PreToolUse:[{matcher:'Edit',hooks:[{type:'command',command}]}]}}));
  assert.equal(projectAssets(f.work,opts(f)).editHook.options.length,0,command);
 }
 const f=fixture(t);put(f.local,canonical({disableAllHooks:true}));
 assert.equal(projectAssets(f.work,opts(f)).editHook.options.length,0,'local disableAllHooks');
});

test('--no-edit-hook declines (recorded, never proposed again); Codex-only registration gets no proposal; a bad record stops',t=>{
 const f=fixture(t);
 assert.equal(projectAssets(f.work,opts(f,{noEditHook:true})).editHook.onApply,null);
 projectAssets(f.work,opts(f,{apply:true,noEditHook:true}));
 assert(!fs.existsSync(f.settings));
 assert.deepEqual(record(f).editHook,{state:'declined'});
 const later=projectAssets(f.work,opts(f,{apply:true}));
 assert.deepEqual([later.editHook.declined,later.editHook.options.length],[true,0]);
 assert(!fs.existsSync(f.settings));
 const g=fixture(t);
 const codex=projectAssets(g.work,{packageRoot:g.pkg,registerSkill:true,apply:true});
 assert.equal(codex.editHook,undefined);assert(!fs.existsSync(g.settings));
 const r=record(g);r.editHook={state:'adopted',path:'elsewhere.json',created:true};
 fs.writeFileSync(path.join(g.work,'.agent-skill-chain/distribution.json'),JSON.stringify(r));
 assert.throws(()=>projectAssets(g.work,{packageRoot:g.pkg}),/Invalid edit hook record/);
});

test('uninstall deletes the settings file ASC created when only its entry is left, and lists an edited one instead',t=>{
 const f=fixture(t);
 projectAssets(f.work,opts(f,{apply:true}));
 const plan=uninstallProjectAssets(f.work,{packageRoot:f.pkg});
 assert(plan.changes.some(c=>c.path===EDIT_HOOK_PATH&&c.action==='delete'));
 assert(fs.existsSync(f.settings),'the plan removes nothing');
 uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});
 assert(!fs.existsSync(f.settings));
 const g=fixture(t);
 projectAssets(g.work,opts(g,{apply:true}));
 fs.writeFileSync(g.settings,'{"hooks":{}}');
 const kept=uninstallProjectAssets(g.work,{packageRoot:g.pkg,apply:true});
 assert(kept.retained.some(r=>r.kind==='edit-hook'));
 assert.equal(fs.readFileSync(g.settings,'utf8'),'{"hooks":{}}');
});

test('the registered command prints nothing and exits 0 when the launcher or the input is missing (never stops a tool)',t=>{
 const dir=tempDir('asc-edit-hook-cmd-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const input of ['{}','not json','']){
  const r=spawnSync('sh',['-c',EDIT_HOOK_COMMAND],{input,encoding:'utf8',env:{...process.env,CLAUDE_PROJECT_DIR:dir}});
  assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],input);
 }
 const r=spawnSync('/bin/sh',['-c',EDIT_HOOK_COMMAND],{input:'{}',encoding:'utf8',env:{PATH:'/nonexistent',CLAUDE_PROJECT_DIR:dir}});
 assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],'no node on PATH');
});

test('CLI: --no-edit-hook and --no-read-trigger parse once; --no-read-trigger excludes --adopt-read-trigger',t=>{
 const f=fixture(t);
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',f.work,...a],{encoding:'utf8'});
 assert.notEqual(run('--register-claude-skill','--no-edit-hook','--no-edit-hook').status,0);
 const none=['--no-edit-hook','--no-spec-hook','--no-resume-hook','--no-secret-guard-hook','--no-notify-hook','--no-delegation-stop-hook','--no-prompt-context-hook','--no-read-trigger'];
 assert.notEqual(run('--register-claude-skill','--apply','--no-read-trigger','--adopt-read-trigger',`claude-md@absent:${'0'.repeat(64)}`).status,0);
 const plan=JSON.parse(run('--register-claude-skill',...none).stdout);
 assert.deepEqual([plan.editHook.onApply,plan.readTrigger.onApply],[null,null]);
 assert.equal(run('--register-claude-skill','--apply',...none).status,0);
 assert(!fs.existsSync(f.settings));assert(!fs.existsSync(path.join(f.work,'CLAUDE.md')));
});

test('--no-edit-hook is recorded also when the plan was manual, so fixing the file later never adds the hook',t=>{
 const f=fixture(t);put(f.settings,'{"a":1}');
 projectAssets(f.work,opts(f,{apply:true,noEditHook:true}));
 assert.deepEqual(record(f).editHook,{state:'declined'});
 fs.writeFileSync(f.settings,canonical({a:1}));
 const later=projectAssets(f.work,opts(f,{apply:true}));
 assert.equal(later.editHook.declined,true);
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({a:1}));
});

test('symlinked or hardlinked settings, unreadable local settings and differently cased names get manual text; the install still applies',t=>{
 const setups={
  symlink:f=>{const target=path.join(f.work,'mine.json');fs.writeFileSync(target,canonical({a:1}));fs.mkdirSync(path.dirname(f.settings),{recursive:true});fs.symlinkSync(target,f.settings);},
  hardlink:f=>{const target=path.join(f.work,'mine.json');fs.writeFileSync(target,canonical({a:1}));fs.mkdirSync(path.dirname(f.settings),{recursive:true});fs.linkSync(target,f.settings);},
  'broken local':f=>put(f.local,'{ not json'),
  'cased settings':f=>put(path.join(f.work,'.claude/Settings.json'),canonical({a:1})),
  'cased local':f=>put(path.join(f.work,'.claude/SETTINGS.local.json'),canonical({a:1})),
  'cased directory':f=>put(path.join(f.work,'.Claude/notes.txt'),'x'),
 };
 for(const [name,setup] of Object.entries(setups)){
  const f=fixture(t);setup(f);
  const plan=projectAssets(f.work,opts(f));
  assert.equal(plan.editHook.options.length,0,name);assert.equal(typeof plan.editHook.manual.reason,'string',name);
  // A differently cased .claude directory also stops the Host entries on a case-insensitive file system (an earlier,
  // separate behaviour): only the hook plan is checked there.
  if(name==='cased directory')continue;
  assert.equal(projectAssets(f.work,opts(f,{apply:true})).applied,true,name);
  assert.equal(record(f).editHook,undefined,name);
  if(name==='symlink'||name==='hardlink')assert.equal(fs.readFileSync(path.join(f.work,'mine.json'),'utf8'),canonical({a:1}),name);
 }
});

test('uninstall removes its own temp file when the settings write stops part way, and never touches an existing one',t=>{
 const f=fixture(t);const before=canonical({a:1});put(f.settings,before);
 projectAssets(f.work,opts(f,{apply:true}));
 const installed=fs.readFileSync(f.settings,'utf8'),temp=path.join(path.dirname(f.settings),`.settings.json.asc-${process.pid}`);
 // The write to the created temp file fails after some bytes (as with ENOSPC): the partial temp file is removed.
 const original=fs.writeFileSync;
 fs.writeFileSync=function(file,data,...rest){
  if(typeof file==='number'){original.call(fs,file,String(data).slice(0,5));throw Object.assign(Error('no space left on device'),{code:'ENOSPC'});}
  return original.call(fs,file,data,...rest);
 };
 try{assert.throws(()=>uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}),/no space left/);}finally{fs.writeFileSync=original;}
 assert(!fs.existsSync(temp),'the partial temp file is removed');
 assert.equal(fs.readFileSync(f.settings,'utf8'),installed);
 // A file already at the temp name is not this call's: the exclusive create fails and the file is kept as it was.
 fs.writeFileSync(temp,'not mine');
 assert.throws(()=>uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}),e=>e.code==='EEXIST'||e.cause?.code==='EEXIST');
 assert.equal(fs.readFileSync(temp,'utf8'),'not mine');
 assert.equal(fs.readFileSync(f.settings,'utf8'),installed);
 fs.unlinkSync(temp);
 assert.equal(uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 assert.equal(fs.readFileSync(f.settings,'utf8'),before);
});
test('a failed apply restores .claude/settings.json; uninstall plans from the current settings and keeps an owner edit made after an earlier plan',t=>{
 const f=fixture(t);const before=canonical({a:1});put(f.settings,before);
 const tools=path.join(path.dirname(f.work),'tools');fs.mkdirSync(tools);
 const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim(),originalPath=process.env.PATH;
 fs.writeFileSync(path.join(tools,'git'),`#!${process.execPath}\nconst {spawnSync}=require('node:child_process');const args=process.argv.slice(2);const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});if(args.includes('apply'))process.exit(1);process.exit(r.status??1);\n`,{mode:0o755});
 try{process.env.PATH=tools+path.delimiter+originalPath;assert.throws(()=>projectAssets(f.work,opts(f,{apply:true})),/Asset Git operation failed/);}finally{process.env.PATH=originalPath;}
 assert.equal(fs.readFileSync(f.settings,'utf8'),before);
 const g=fixture(t);projectAssets(g.work,opts(g,{apply:true}));
 const installed=fs.readFileSync(g.settings);
 const plan=uninstallProjectAssets(g.work,{packageRoot:g.pkg});
 assert(plan.changes.some(c=>c.kind==='edit-hook'));
 // The owner edits the file after the plan: the apply re-plans from the current bytes.
 const edited=canonical({...JSON.parse(installed),model:'x'});fs.writeFileSync(g.settings,edited);
 const r=uninstallProjectAssets(g.work,{packageRoot:g.pkg,apply:true});
 // A fresh uninstall plans from the edited file: the entry is taken out and the owner's key stays.
 assert.equal(r.applied,true);
 assert.deepEqual(JSON.parse(fs.readFileSync(g.settings,'utf8')),{model:'x'});
});

// Post-edit spec check (spec-check --hook): the same treatment as the edit-time hook, as a PostToolUse entry in the same file.
test('the spec hook is proposed with its own diff, added with the edit hook in one write, and recorded; uninstall takes both out',t=>{
 const f=fixture(t);
 const plan=projectAssets(f.work,opts(f,{noSpecHook:false}));
 assert.equal(plan.specHook.onApply,'claude-settings-spec-check');
 const o=plan.specHook.options[0];
 // Planned on the bytes the edit hook leaves: the diff shows only the added PostToolUse entry.
 assert.deepEqual([o.action,o.beforeSha256],['update',plan.editHook.options[0].afterSha256]);
 assert(o.diff.includes('spec-check --hook 2>/dev/null;; esac; :')&&!o.diff.includes('+        "matcher": "Edit|Write|MultiEdit|NotebookEdit|Bash"'));
 const applied=projectAssets(f.work,opts(f,{apply:true,noSpecHook:false}));
 const bytes=fs.readFileSync(f.settings);
 assert.equal(bytes.toString(),canonical({hooks:{PreToolUse:[editHookEntry()],PostToolUse:[specHookEntry()]}}));
 assert.equal(sha(bytes),o.afterSha256);
 assert.equal(applied.specHookAdopted.afterSha256,o.afterSha256);
 assert(applied.notices.some(n=>n.includes('remove that PostToolUse entry')));
 assert.deepEqual(record(f).specHook,{state:'adopted',path:EDIT_HOOK_PATH,created:false});
 assert.equal(projectAssets(f.work,opts(f)).specHook.adopted,true);
 uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});
 assert(!fs.existsSync(f.settings),'the file ASC created is removed when only its entries were in it');
});

test('an earlier install with only the edit hook gets the spec hook as an update; --no-spec-hook declines it for good',t=>{
 const f=fixture(t);
 projectAssets(f.work,opts(f,{apply:true,noSpecHook:true}));
 assert.deepEqual(record(f).specHook,{state:'declined'});
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{PreToolUse:[editHookEntry()]}}));
 assert.equal(projectAssets(f.work,opts(f,{apply:true})).specHook.declined,true);
 const g=fixture(t);
 projectAssets(g.work,opts(g,{apply:true,noSpecHook:true}));
 const r=record(g);delete r.specHook;fs.writeFileSync(path.join(g.work,'.agent-skill-chain/distribution.json'),JSON.stringify(r,null,2)+'\n');
 const later=projectAssets(g.work,opts(g,{noSpecHook:false}));
 assert.deepEqual([later.editHook.adopted,later.specHook.options[0].action],[true,'update']);
 projectAssets(g.work,opts(g,{apply:true,noSpecHook:false}));
 assert.equal(fs.readFileSync(g.settings,'utf8'),canonical({hooks:{PreToolUse:[editHookEntry()],PostToolUse:[specHookEntry()]}}));
 // The owner removes the spec entry by hand: uninstall lists the file instead of guessing.
 fs.writeFileSync(g.settings,canonical({hooks:{PreToolUse:[editHookEntry()]}}));
 const kept=uninstallProjectAssets(g.work,{packageRoot:g.pkg,apply:true});
 assert(kept.retained.some(x=>x.kind==='edit-hook'&&x.reason.includes('spec-check')));
 const bad=fixture(t);projectAssets(bad.work,opts(bad,{apply:true}));
 const rb=record(bad);rb.specHook={state:'adopted',path:'elsewhere.json',created:false};
 fs.writeFileSync(path.join(bad.work,'.agent-skill-chain/distribution.json'),JSON.stringify(rb));
 assert.throws(()=>projectAssets(bad.work,{packageRoot:bad.pkg}),/Invalid spec hook record/);
});

test('an existing spec-check registration is present (not doubled); a PreToolUse one is not; the command fails open',t=>{
 const own={matcher:'Edit|MultiEdit|Write',hooks:[{type:'command',command:'node .agent-skill-chain/bin/asc.mjs spec-check --hook'}]};
 const f=fixture(t);put(f.local,canonical({hooks:{PostToolUse:[own]}}));
 projectAssets(f.work,opts(f,{apply:true,noEditHook:true,noSpecHook:false}));
 assert.deepEqual(record(f).specHook,{state:'present'});assert(!fs.existsSync(f.settings));
 const g=fixture(t);put(g.settings,canonical({hooks:{PreToolUse:[own]}}));
 assert.equal(projectAssets(g.work,opts(g)).specHook.options.length,1);
 // A registration whose matcher misses an edit tool (only Bash or only Write) does not count; * covers every tool.
 for(const matcher of ['Bash','Write']){const m=fixture(t);put(m.settings,canonical({hooks:{PostToolUse:[{...own,matcher}]}}));assert.equal(projectAssets(m.work,opts(m)).specHook.options.length,1,matcher);}
 const all=fixture(t);put(all.settings,canonical({hooks:{PostToolUse:[{...own,matcher:'*'}]}}));assert.equal(projectAssets(all.work,opts(all)).specHook.options.length,0);
 const h=fixture(t);put(h.settings,canonical({hooks:{PostToolUse:{}}}));
 assert.equal(typeof projectAssets(h.work,opts(h)).specHook.manual.reason,'string');
 const dir=tempDir('asc-spec-hook-cmd-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const input of ['{}','not json','',JSON.stringify({tool_name:'Edit',tool_input:{file_path:path.join(dir,'specs/details/a.md')}})]){
  const r=spawnSync('sh',['-c',SPEC_HOOK_COMMAND],{input,encoding:'utf8',env:{...process.env,CLAUDE_PROJECT_DIR:dir}});
  assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],input);
 }
 // Node starts only for an input that may name a spec file; a stand-in launcher shows whether it ran and got the input.
 fs.mkdirSync(path.join(dir,'.agent-skill-chain/bin'),{recursive:true});
 fs.writeFileSync(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write('RAN '+JSON.parse(s).tool_input.file_path));\n");
 const ran=file=>spawnSync('sh',['-c',SPEC_HOOK_COMMAND],{input:JSON.stringify({tool_name:'Edit',tool_input:{file_path:file}}),encoding:'utf8',env:{...process.env,CLAUDE_PROJECT_DIR:dir}});
 for(const file of ['/p/docs/specs/details/02_要件/00_要件一覧.md','/p/docs/specs/00_利用案内.md','C:\\p\\specs\\details\\a.md'])assert.deepEqual([ran(file).status,ran(file).stdout],[0,`RAN ${file}`],file);
 for(const file of ['/p/src/app.ts','/p/README.md','/p/docs/notes.md','/p/details/app.ts'])assert.deepEqual([ran(file).status,ran(file).stdout],[0,''],file);
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',f.work,...a],{encoding:'utf8'});
 assert.notEqual(run('--register-claude-skill','--no-spec-hook','--no-spec-hook').status,0);
 assert.equal(JSON.parse(run('--register-claude-skill','--no-spec-hook').stdout).specHook.onApply,null);
});

// "Where am I" after compaction or /clear (resume-context --hook): the same treatment, as a SessionStart entry whose
// matcher is the session source.
test('the resume hook is proposed by default with its own diff, added in the same write, recorded and taken out by uninstall',t=>{
 const f=fixture(t);
 const plan=projectAssets(f.work,opts(f,{noSpecHook:false,noResumeHook:false}));
 assert.equal(plan.resumeHook.onApply,'claude-settings-resume-context');
 const o=plan.resumeHook.options[0];
 // Planned on the bytes the two earlier hooks leave: the diff shows only the added SessionStart entry.
 assert.deepEqual([o.action,o.beforeSha256],['update',plan.specHook.options[0].afterSha256]);
 assert(o.diff.includes('+    "SessionStart": [')&&o.diff.includes('resume-context --hook 2>/dev/null || :')&&o.diff.includes('"matcher": "startup|compact|clear"'));
 // At startup resume-context prints only the delegation lines (or nothing), so the new session's cost stays small.
 assert.equal(resumeHookEntry().matcher,'startup|compact|clear');
 // The usage text shows the entry project-assets adds, byte for byte, for those who register it by hand.
 assert(fs.readFileSync(path.resolve('v05/USAGE.md'),'utf8').includes(JSON.stringify({hooks:{SessionStart:[resumeHookEntry()]}})));
 const applied=projectAssets(f.work,opts(f,{apply:true,noSpecHook:false,noResumeHook:false}));
 const bytes=fs.readFileSync(f.settings);
 assert.equal(bytes.toString(),canonical({hooks:{PreToolUse:[editHookEntry()],PostToolUse:[specHookEntry()],SessionStart:[resumeHookEntry()]}}));
 assert.equal(sha(bytes),o.afterSha256);
 assert.equal(applied.resumeHookAdopted.afterSha256,o.afterSha256);
 assert(applied.notices.some(n=>n.includes('remove that SessionStart entry')));
 assert.deepEqual(record(f).resumeHook,{state:'adopted',path:EDIT_HOOK_PATH,created:false});
 assert.equal(projectAssets(f.work,opts(f)).resumeHook.adopted,true);
 uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});
 assert(!fs.existsSync(f.settings),'the file ASC created is removed when only its entries were in it');
 // Only the resume hook: --apply adds it unless declined, and the decline is kept for good.
 const g=fixture(t);
 projectAssets(g.work,opts(g,{apply:true,noEditHook:true,noResumeHook:false}));
 assert.equal(fs.readFileSync(g.settings,'utf8'),canonical({hooks:{SessionStart:[resumeHookEntry()]}}));
 const d=fixture(t);
 projectAssets(d.work,opts(d,{apply:true,noResumeHook:true}));
 assert.deepEqual(record(d).resumeHook,{state:'declined'});
 assert.equal(projectAssets(d.work,opts(d,{apply:true,noResumeHook:false})).resumeHook.declined,true);
 assert(!JSON.stringify(JSON.parse(fs.readFileSync(d.settings,'utf8'))).includes('resume-context'));
 const bad=fixture(t);projectAssets(bad.work,opts(bad,{apply:true}));
 const rb=record(bad);rb.resumeHook={state:'adopted',path:'elsewhere.json',created:false};
 fs.writeFileSync(path.join(bad.work,'.agent-skill-chain/distribution.json'),JSON.stringify(rb));
 assert.throws(()=>projectAssets(bad.work,{packageRoot:bad.pkg}),/Invalid resume hook record/);
 for(const value of [{state:'declined',upgradeDeclined:true},{state:'adopted',path:EDIT_HOOK_PATH,created:false,upgradeDeclined:false}]){
  rb.resumeHook=value;fs.writeFileSync(path.join(bad.work,'.agent-skill-chain/distribution.json'),JSON.stringify(rb));
  assert.throws(()=>projectAssets(bad.work,{packageRoot:bad.pkg}),/Invalid resume hook record/,JSON.stringify(value));
 }
});

test('an adopted resume hook still holding the earlier compact|clear entry is offered the startup entry in place; uninstall removes either',t=>{
 const f=fixture(t);
 projectAssets(f.work,opts(f,{apply:true,noResumeHook:false}));
 const other={matcher:'resume',hooks:[{type:'command',command:'echo mine'}]};
 // The state an earlier release left: the entry it added, after a hand-written one.
 const earlier=canonical({hooks:{PreToolUse:[editHookEntry()],SessionStart:[other,legacyResumeHookEntry()]}});
 fs.writeFileSync(f.settings,earlier);
 const plan=projectAssets(f.work,opts(f,{noResumeHook:false}));
 assert.equal(plan.resumeHook.adopted,true);assert.equal(plan.resumeHook.onApply,'claude-settings-resume-context');
 const o=plan.resumeHook.options[0];
 assert.deepEqual([o.action,o.upgrade,o.beforeSha256],['update',true,sha(Buffer.from(earlier))]);
 assert(o.diff.includes('-        "matcher": "compact|clear",')&&o.diff.includes('+        "matcher": "startup|compact|clear",'),o.diff);
 // --no-resume-hook leaves it as it is, keeps the adoption and records the decline: later ordinary applies do not
 // replace it, and uninstall still removes it.
 {
  const d=fixture(t);projectAssets(d.work,opts(d,{apply:true,noResumeHook:false}));fs.writeFileSync(d.settings,earlier);
  projectAssets(d.work,opts(d,{apply:true,noResumeHook:true}));
  assert.equal(fs.readFileSync(d.settings,'utf8'),earlier);
  assert.deepEqual(record(d).resumeHook,{state:'adopted',path:EDIT_HOOK_PATH,created:false,upgradeDeclined:true});
  const later=projectAssets(d.work,opts(d,{noResumeHook:false}));
  assert.deepEqual([later.resumeHook.options,later.resumeHook.onApply,later.resumeHook.upgradeDeclined],[[],null,true]);
  projectAssets(d.work,opts(d,{apply:true,noResumeHook:false}));
  assert.equal(fs.readFileSync(d.settings,'utf8'),earlier,'not re-proposed');assert.equal(record(d).resumeHook.upgradeDeclined,true);
  uninstallProjectAssets(d.work,{packageRoot:d.pkg,apply:true});
  assert.equal(fs.readFileSync(d.settings,'utf8'),canonical({hooks:{SessionStart:[other]}}));
 }
 // Uninstall before the update removes the earlier entry and keeps the hand-written one.
 const u=fixture(t);projectAssets(u.work,opts(u,{apply:true,noResumeHook:false}));
 fs.writeFileSync(u.settings,earlier);
 uninstallProjectAssets(u.work,{packageRoot:u.pkg,apply:true});
 assert.equal(fs.readFileSync(u.settings,'utf8'),canonical({hooks:{SessionStart:[other]}}));
 const applied=projectAssets(f.work,opts(f,{apply:true,noResumeHook:false}));
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{PreToolUse:[editHookEntry()],SessionStart:[other,resumeHookEntry()]}}));
 assert.equal(applied.resumeHookAdopted.afterSha256,o.afterSha256);
 assert(applied.notices.some(n=>n.startsWith('Updated the ASC resume-context hook')));
 assert.deepEqual(record(f).resumeHook,{state:'adopted',path:EDIT_HOOK_PATH,created:false},'created is kept from the first adoption');
 const again=projectAssets(f.work,opts(f,{noResumeHook:false}));assert.deepEqual(again.resumeHook.options,[]);
 // An edited entry, or two earlier entries, is not touched.
 for(const entries of [[{...legacyResumeHookEntry(),matcher:'compact|clear|resume'}],[legacyResumeHookEntry(),legacyResumeHookEntry()]]){
  fs.writeFileSync(f.settings,canonical({hooks:{SessionStart:entries}}));
  assert.deepEqual(projectAssets(f.work,opts(f,{noResumeHook:false})).resumeHook.options,[],JSON.stringify(entries));
 }
 uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});
});

test('hand-written resume-context registrations from earlier usage text are present; other sources or events are not; the command fails open',t=>{
 const claude={matcher:'compact|clear',hooks:[{type:'command',command:'node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" resume-context --hook',timeout:30}]};
 const anchored={matcher:'^(compact|clear)$',hooks:[{type:'command',command:'node "$(git rev-parse --show-toplevel)/.agent-skill-chain/bin/asc.mjs" resume-context --hook',timeout:30}]};
 for(const [name,file,entry] of [['usage text','settings',claude],['anchored','settings',anchored],['local','local',claude],['every source','settings',{...claude,matcher:''}]]){
  const f=fixture(t);put(f[file],canonical({hooks:{SessionStart:[entry]}}));
  const before=fs.readFileSync(f[file]);
  projectAssets(f.work,opts(f,{apply:true,noEditHook:true,noResumeHook:false}));
  assert.deepEqual(record(f).resumeHook,{state:'present'},name);
  assert(fs.readFileSync(f[file]).equals(before),name);
 }
 // Separate compact and clear entries cover both sources together; the proposal would run the hook twice per compaction.
 {
  const f=fixture(t);put(f.settings,canonical({hooks:{SessionStart:[{...claude,matcher:'compact'},{...anchored,matcher:'clear'}]}}));
  const before=fs.readFileSync(f.settings);
  projectAssets(f.work,opts(f,{apply:true,noEditHook:true,noResumeHook:false}));
  assert.deepEqual(record(f).resumeHook,{state:'present'});assert(fs.readFileSync(f.settings).equals(before));
 }
 // Only one of the two sources (also with another command for the other), or the command under another event, does not count.
 const other={matcher:'clear',hooks:[{type:'command',command:'echo resume-context'}]};
 for(const settings of [{SessionStart:[{...claude,matcher:'compact'}]},{SessionStart:[{...claude,matcher:'compact'},other]},{SessionStart:[{...claude,matcher:'startup'}]},{PreToolUse:[claude]}]){
  const f=fixture(t);put(f.settings,canonical({hooks:settings}));
  assert.equal(projectAssets(f.work,opts(f,{noResumeHook:false})).resumeHook.options.length,1,JSON.stringify(settings));
 }
 const dir=tempDir('asc-resume-hook-cmd-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const env of [{PATH:'/nonexistent',CLAUDE_PROJECT_DIR:dir},{...process.env,CLAUDE_PROJECT_DIR:dir}]){
  const r=spawnSync('/bin/sh',['-c',RESUME_HOOK_COMMAND],{input:'{}',encoding:'utf8',env});
  assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],'no node, or no launcher');
 }
 // At startup Node starts only when the default branch holds a record; compaction and /clear always start it.
 if(process.platform!=='win32'){
  const bin=path.join(dir,'bin'),marker=path.join(dir,'node-started');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin,'node'),`#!/bin/sh\ncat >/dev/null; : > "${marker}"\n`,{mode:0o755});
  const repo=path.join(dir,'repo');fs.mkdirSync(repo);
  const git=(...a)=>execFileSync('git',['-C',repo,...a],{encoding:'utf8',env:GIT_ENV}).trim();
  git('init','-q');fs.writeFileSync(path.join(repo,'f'),'x');git('add','f');git('commit','-qm','b');
  const started=source=>{fs.rmSync(marker,{force:true});const r=spawnSync('/bin/sh',['-c',RESUME_HOOK_COMMAND],{input:JSON.stringify({hook_event_name:'SessionStart',source,cwd:repo}),encoding:'utf8',env:{...process.env,PATH:`${bin}${path.delimiter}${process.env.PATH}`,CLAUDE_PROJECT_DIR:repo}});assert.deepEqual([r.status,r.stderr],[0,''],source);return fs.existsSync(marker);};
  assert.equal(started('startup'),false,'no record: one Git read, no Node');
  // "startup" elsewhere in the input (a path, a prompt) is not the source: compaction still starts Node.
  {fs.rmSync(marker,{force:true});spawnSync('/bin/sh',['-c',RESUME_HOOK_COMMAND],{input:JSON.stringify({hook_event_name:'SessionStart',source:'compact',cwd:repo,note:'startup'}),encoding:'utf8',env:{...process.env,PATH:`${bin}${path.delimiter}${process.env.PATH}`,CLAUDE_PROJECT_DIR:repo}});assert.equal(fs.existsSync(marker),true,'compaction with "startup" in another value');}
  // The member with a space after the colon is matched too.
  {fs.rmSync(marker,{force:true});spawnSync('/bin/sh',['-c',RESUME_HOOK_COMMAND],{input:'{"source": "startup"}',encoding:'utf8',env:{...process.env,PATH:`${bin}${path.delimiter}${process.env.PATH}`,CLAUDE_PROJECT_DIR:repo}});assert.equal(fs.existsSync(marker),false,'spaced member');}
  assert.equal(started('compact'),true);assert.equal(started('clear'),true);
  fs.mkdirSync(path.join(repo,'.agent-skill-chain/project'),{recursive:true});fs.writeFileSync(path.join(repo,'.agent-skill-chain/project/delegation.md'),'# r\n');
  git('add','-A');git('commit','-qm','r');git('update-ref','refs/remotes/origin/main','HEAD');git('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main');
  assert.equal(started('startup'),true,'a record on origin/HEAD');
 }
 const f=fixture(t);
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',f.work,...a],{encoding:'utf8'});
 assert.notEqual(run('--register-claude-skill','--no-resume-hook','--no-resume-hook').status,0);
 assert.equal(JSON.parse(run('--register-claude-skill','--no-resume-hook').stdout).resumeHook.onApply,null);
 assert.equal(JSON.parse(run('--register-claude-skill').stdout).resumeHook.onApply,'claude-settings-resume-context');
});

test('the edit hook matches Agent and Task; an adopted earlier entry is offered the new matcher, a decline is recorded, and uninstall removes either',t=>{
 assert(/\|Agent\|Task$/.test(editHookEntry().matcher));assert.equal(legacyEditHookEntry().matcher,'Edit|Write|MultiEdit|NotebookEdit|Bash');
 const f=fixture(t);projectAssets(f.work,opts(f,{apply:true}));
 assert.deepEqual(JSON.parse(fs.readFileSync(f.settings,'utf8')).hooks.PreToolUse,[editHookEntry()]);
 const other={matcher:'Bash',hooks:[{type:'command',command:'echo mine'}]};
 const earlier=canonical({hooks:{PreToolUse:[other,legacyEditHookEntry()]}});
 fs.writeFileSync(f.settings,earlier);
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.editHook.adopted,true);assert.equal(plan.editHook.onApply,'claude-settings');
 const o=plan.editHook.options[0];
 assert.deepEqual([o.action,o.upgrade,o.beforeSha256],['update',true,sha(Buffer.from(earlier))]);
 assert(o.diff.includes('-        "matcher": "Edit|Write|MultiEdit|NotebookEdit|Bash",')&&o.diff.includes('+        "matcher": "Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task",'),o.diff);
 assert.equal(fs.readFileSync(f.settings,'utf8'),earlier,'the plan writes nothing');
 // --no-edit-hook while adopted keeps the entry and records the decline; uninstall still removes it.
 {
  const d=fixture(t);projectAssets(d.work,opts(d,{apply:true}));fs.writeFileSync(d.settings,earlier);
  projectAssets(d.work,opts(d,{apply:true,noEditHook:true}));
  assert.equal(fs.readFileSync(d.settings,'utf8'),earlier);
  assert.deepEqual(record(d).editHook,{state:'adopted',path:EDIT_HOOK_PATH,created:true,upgradeDeclined:true});
  // #2186 (review M1): the decline covers the matcher only; onFailure is still offered on the matcher kept.
  const p=projectAssets(d.work,opts(d)),o2=p.editHook.options[0];
  assert.deepEqual([p.editHook.onApply,o2?.upgrade],['claude-settings',true]);
  assert(o2.diff.includes('+            "onFailure": "continue"')&&!o2.diff.includes('Agent|Task'),o2.diff);
  // Declining that too is recorded apart and nothing is offered again.
  {
   const e=fixture(t);projectAssets(e.work,opts(e,{apply:true}));fs.writeFileSync(e.settings,earlier);
   projectAssets(e.work,opts(e,{apply:true,noEditHook:true}));projectAssets(e.work,opts(e,{apply:true,noEditHook:true}));
   assert.equal(fs.readFileSync(e.settings,'utf8'),earlier);
   assert.deepEqual(record(e).editHook,{state:'adopted',path:EDIT_HOOK_PATH,created:true,upgradeDeclined:true,continueDeclined:true});
   assert.deepEqual(projectAssets(e.work,opts(e)).editHook.options,[]);
  }
  projectAssets(d.work,opts(d,{apply:true}));
  assert.equal(fs.readFileSync(d.settings,'utf8'),canonical({hooks:{PreToolUse:[other,legacyContinueEditHookEntry()]}}));
  assert.deepEqual(record(d).editHook,{state:'adopted',path:EDIT_HOOK_PATH,created:true,upgradeDeclined:true});
  assert.deepEqual(projectAssets(d.work,opts(d)).editHook.options,[],'the matcher is not offered again');
  uninstallProjectAssets(d.work,{packageRoot:d.pkg,apply:true});
  assert.equal(fs.readFileSync(d.settings,'utf8'),canonical({hooks:{PreToolUse:[other]}}));
 }
 // Uninstall before the update removes the earlier entry too.
 const u=fixture(t);projectAssets(u.work,opts(u,{apply:true}));fs.writeFileSync(u.settings,earlier);
 uninstallProjectAssets(u.work,{packageRoot:u.pkg,apply:true});
 assert.equal(fs.readFileSync(u.settings,'utf8'),canonical({hooks:{PreToolUse:[other]}}));
 const applied=projectAssets(f.work,opts(f,{apply:true}));
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{PreToolUse:[other,editHookEntry()]}}));
 assert.equal(applied.editHookAdopted.afterSha256,o.afterSha256);
 assert.deepEqual(projectAssets(f.work,opts(f)).editHook.options,[]);
 uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{PreToolUse:[other]}}));
});

// #2186: on Windows without Git Bash, Claude Code runs the hook in PowerShell, where the command fails and a PreToolUse hook
// without onFailure blocks the call; "continue" lets it go ahead there as everywhere else.
test('the edit hook goes ahead on failure; an adopted entry without onFailure is offered it in place, and uninstall removes either',t=>{
 assert.deepEqual({...editHookEntry(),hooks:editHookEntry().hooks.map(h=>{const c={...h};delete c.onFailure;return c;})},previousEditHookEntry());
 const other={matcher:'Bash',hooks:[{type:'command',command:'echo mine'}]};
 const earlier=canonical({hooks:{PreToolUse:[other,previousEditHookEntry()]}});
 const f=fixture(t);projectAssets(f.work,opts(f,{apply:true}));fs.writeFileSync(f.settings,earlier);
 const plan=projectAssets(f.work,opts(f)),o=plan.editHook.options[0];
 assert.deepEqual([plan.editHook.onApply,o.action,o.upgrade],['claude-settings','update',true]);
 assert(o.diff.includes('+            "onFailure": "continue"'),o.diff);
 projectAssets(f.work,opts(f,{apply:true}));
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{PreToolUse:[other,editHookEntry()]}}));
 assert.deepEqual(projectAssets(f.work,opts(f)).editHook.options,[]);
 const u=fixture(t);projectAssets(u.work,opts(u,{apply:true}));fs.writeFileSync(u.settings,earlier);
 uninstallProjectAssets(u.work,{packageRoot:u.pkg,apply:true});
 assert.equal(fs.readFileSync(u.settings,'utf8'),canonical({hooks:{PreToolUse:[other]}}));
});

test('a hand-registered edit-context entry counts as present with any matcher (never a second ASC entry beside it)',t=>{
 const hand=matcher=>({matcher,hooks:[{type:'command',command:'node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs" edit-context --hook',timeout:10}]});
 for(const [matcher,present] of [['Edit|Write|MultiEdit|NotebookEdit|Bash',true],['Edit',true],['Agent',true],['',true],['Edit|Bash|Agent|Task',true]]){
  const f=fixture(t);put(f.settings,canonical({hooks:{PreToolUse:[hand(matcher)]}}));
  const plan=projectAssets(f.work,opts(f));
  assert.equal(plan.editHook.present===EDIT_HOOK_PATH,present,matcher);
 }
});
