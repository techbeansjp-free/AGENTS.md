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
import {projectAssets,uninstallProjectAssets,editHookEntry,EDIT_HOOK_COMMAND,EDIT_HOOK_PATH} from '../src/project-assets.mjs';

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
 for(const name of ['v05','skills','src','bin','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 return {work,pkg,settings:path.join(work,EDIT_HOOK_PATH),local:path.join(work,'.claude/settings.local.json')};
}
const opts=(f,extra={})=>({packageRoot:f.pkg,registerClaudeSkill:true,...extra});
const record=f=>JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8'));
const canonical=v=>JSON.stringify(v,null,2)+'\n';
const put=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};

test('the plan shows creating .claude/settings.json with the entry and writes nothing; --apply creates it and records it once',t=>{
 const f=fixture(t);
 const plan=projectAssets(f.work,opts(f));
 assert.equal(plan.editHook.onApply,'claude-settings');
 const o=plan.editHook.options[0];
 assert.deepEqual([o.id,o.path,o.action,o.beforeSha256],['claude-settings',EDIT_HOOK_PATH,'create','absent']);
 assert.match(o.diff,/^--- \/dev\/null\n\+\+\+ b\/\.claude\/settings\.json\n@@ -0,0 \+1,16 @@\n/);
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
 assert.notEqual(run('--register-claude-skill','--apply','--no-read-trigger','--adopt-read-trigger',`claude-md@absent:${'0'.repeat(64)}`).status,0);
 const plan=JSON.parse(run('--register-claude-skill','--no-edit-hook','--no-read-trigger').stdout);
 assert.deepEqual([plan.editHook.onApply,plan.readTrigger.onApply],[null,null]);
 assert.equal(run('--register-claude-skill','--apply','--no-edit-hook','--no-read-trigger').status,0);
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
