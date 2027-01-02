import {tempDir} from './helpers/temp-dir.mjs';
import {managedSettingsArgs,managedSettingsEnv} from './helpers/managed-settings.mjs';
/**
 * #2179: start and worktree-create print the short guidance (delivery and ifNotDelivered: "the edit-time hook gives the
 * sections; read these only if it did not") only when the project's settings register that hook. On a real host, a project
 * installed with --no-edit-hook got the short form, the hook gave nothing, and the parent never read ifNotDelivered (3 of
 * 3). Cases, through a real install (project-assets --apply) and the project's own launcher:
 * (a) the hook registered: the short form, with the absolute path of the project's reference;
 * (b) installed with --no-edit-hook: the path and headings to read before the change;
 * (c) settings that cannot be read (broken JSON, disableAllHooks, a directory in place of the file): the same long form;
 * (d) outside Claude Code (no CLAUDECODE=1): the long form also with the hook registered.
 * The decision itself (editHookRegistered) is checked over a table of settings shapes, including this repository's own
 * development settings (guard hooks only, no edit-context).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {projectAssets,editHookEntry,EDIT_HOOK_COMMAND,EDIT_HOOK_PATH} from '../src/project-assets.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

// Same isolation as test_project_edit_hook: no inherited GIT_*, no global or system config or hooks.
const GIT_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
// The user settings are read from CLAUDE_CONFIG_DIR: an empty directory of the test, never the real ~/.claude.
const USER_CONFIG=tempDir('asc-start-hook-user-');process.on('exit',()=>fs.rmSync(USER_CONFIG,{recursive:true,force:true}));
const BASE_ENV={...Object.fromEntries(Object.entries(GIT_ENV).filter(([k])=>k!=='CLAUDECODE'&&k!=='ASC_CLI')),CLAUDE_CONFIG_DIR:USER_CONFIG};
const canonical=v=>JSON.stringify(v,null,2)+'\n';
const put=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};

// A project (main checkout on its default branch) with ASC installed from this package and committed, as a user's
// install is: project-assets refuses the main checkout, so it is applied in a worktree, committed and fast-forwarded.
function installed(t,extra={}){
 const root=tempDir('asc-start-hook-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const managedDir=path.join(root,'managed');fs.mkdirSync(managedDir);
 const git=(cwd,...args)=>execFileSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',stdio:'pipe',env:GIT_ENV});
 git(repo,'init','-q');fs.writeFileSync(path.join(repo,'app.txt'),'base');git(repo,'add','.');git(repo,'commit','-qm','base');
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 const install=path.join(root,'install');git(repo,'worktree','add','-qb','asc',install);
 projectAssets(install,{packageRoot:pkg,registerClaudeSkill:true,apply:true,noSpecHook:true,noResumeHook:true,noSecretHook:true,noNotifyHook:true,noDelegationStopHook:true,noPromptHook:true,...extra});
 git(install,'add','-A');git(install,'commit','-qm','asc');
 git(repo,'worktree','remove',install);git(repo,'merge','-q','--ff-only','asc');
 const cli=path.join(repo,'.agent-skill-chain/bin/asc.mjs');
 assert(fs.existsSync(cli),'the project launcher');
 const run=(claude,...args)=>{
  const env=typeof claude==='object'?{...BASE_ENV,CLAUDECODE:'1',...claude}:claude?{...BASE_ENV,CLAUDECODE:'1'}:BASE_ENV;
  const r=spawnSync(process.execPath,[...managedSettingsArgs(managedDir),cli,...args],{cwd:repo,encoding:'utf8',env:managedSettingsEnv(env,managedDir)});
  assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
 };
 let n=0;
 const create=claude=>run(claude,'worktree-create',repo,String(100+n++),'fix','probe','HEAD','--path','src/a.mjs');
 return {repo,run,create,managedDir};
}
const short=g=>JSON.stringify(Object.keys(g))===JSON.stringify(['ifNotDelivered']);
const long=g=>typeof g?.path==='string'&&g.path.endsWith('implementation.md')&&Array.isArray(g.sections)&&g.sections.length>0&&!('ifNotDelivered' in g);

test('(a) the hook registered by the install: the short form in Claude Code, with the absolute path of the project reference; (c) unreadable settings and (d) outside Claude Code: the long form',t=>{
 const p=installed(t);
 const made=p.create(true);
 assert(short(made.start.guidance),JSON.stringify(made.start.guidance));
 const [file,headings]=made.start.guidance.ifNotDelivered.split('#');
 assert(path.isAbsolute(file)&&fs.existsSync(file),file);
 assert.equal(fs.realpathSync(file),fs.realpathSync(path.join(p.repo,'.agent-skill-chain/skills/asc/references/implementation.md')),'the project\'s shared copy');
 assert.match(headings,/^変更前の確認/);
 assert.match(made.notice,/届かなかった場合だけguidance\.ifNotDeliveredのfileの節を読む/);
 assert.doesNotMatch(made.notice,/binの親|package/,'the notice does not say the path is relative to the package');
 // start on the new worktree prints the same choice (delivery and ifNotDelivered).
 const started=p.run(true,'start',made.repo,'--path','src/a.mjs');
 assert.deepEqual(Object.keys(started.guidance),['delivery','ifNotDelivered']);
 // (d) outside Claude Code: the long form.
 const outside=p.create(false);
 assert(long(outside.start.guidance),JSON.stringify(outside.start.guidance));
 assert.match(outside.notice,/変更の前に、guidanceにあるguidance\.path/);
 // (c) settings of the main checkout that cannot be read or turn hooks off, on the same worktree (an install takes
 // seconds; the other shapes are in the table below).
 const settings=path.join(p.repo,EDIT_HOOK_PATH),local=path.join(p.repo,'.claude/settings.local.json');
 const good=fs.readFileSync(settings,'utf8');
 const start=()=>p.run(true,'start',made.repo,'--path','src/a.mjs').guidance;
 const cases=[
  ['broken settings.json',()=>fs.writeFileSync(settings,good.slice(0,-3))],
  ['broken settings.local.json',()=>put(local,'{"hooks":')],
  ['disableAllHooks in settings.local.json',()=>put(local,canonical({disableAllHooks:true}))],
  ['settings.json is a directory',()=>{fs.rmSync(settings);fs.mkdirSync(settings);}],
 ];
 for(const [label,breakIt] of cases){
  breakIt();
  const g=start();
  assert(long(g),`(c) ${label}: ${JSON.stringify(g)}`);
  fs.rmSync(settings,{recursive:true,force:true});fs.writeFileSync(settings,good);fs.rmSync(local,{force:true});
 }
 assert.deepEqual(Object.keys(start()),['delivery','ifNotDelivered'],'restored');
 // Review M2 (#2179): the user settings (CLAUDE_CONFIG_DIR) turning every hook off: the long form, with the project's
 // registration untouched.
 const off=tempDir('asc-start-hook-user-off-');t.after(()=>fs.rmSync(off,{recursive:true,force:true}));
 put(path.join(off,'settings.json'),canonical({disableAllHooks:true}));
 const userOff=p.run({CLAUDE_CONFIG_DIR:off},'start',made.repo,'--path','src/a.mjs').guidance;
 assert(long(userOff),`user disableAllHooks: ${JSON.stringify(userOff)}`);
 // The installed CLI sees only these synthetic managed settings, independently of the machine.
 for(const [file,value] of [
  ['managed-settings.json',{disableAllHooks:true}],
  ['managed-settings.json',{allowManagedHooksOnly:true}],
  ['managed-settings.d/20-hooks.json',{disableAllHooks:true}],
 ]){
  put(path.join(p.managedDir,file),canonical(value));
  assert(long(start()),`managed ${file}: disabled hooks use the long form`);
  fs.rmSync(path.join(p.managedDir,file));
  assert.deepEqual(Object.keys(start()),['delivery','ifNotDelivered'],'synthetic managed restriction removed');
 }
});

test('(b) installed with --no-edit-hook: the path and headings to read, also in Claude Code',t=>{
 const p=installed(t,{noEditHook:true});
 assert(!fs.existsSync(path.join(p.repo,EDIT_HOOK_PATH))||!fs.readFileSync(path.join(p.repo,EDIT_HOOK_PATH),'utf8').includes('edit-context'),'no edit-context entry');
 const made=p.create(true);
 assert(long(made.start.guidance),JSON.stringify(made.start.guidance));
 assert.match(made.notice,/変更の前に、guidanceにあるguidance\.path/);
 assert.doesNotMatch(made.notice,/届かなかった場合だけ/);
 const started=p.run(true,'start',made.repo,'--path','src/a.mjs');
 assert(long(started.guidance)&&!('delivery' in started.guidance),JSON.stringify(started.guidance));
});

test('editHookRegistered: the table of settings shapes and directories',async t=>{
 const {editHookRegistered}=await import('../src/project-assets.mjs');
 const root=tempDir('asc-hook-registered-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 let n=0;
 // A directory with the given settings files (objects are written as JSON, strings as they are) and the launcher or not.
 const dir=({settings,local,launcher=true})=>{
  const d=path.join(root,String(n++));fs.mkdirSync(d);
  if(settings!==undefined)put(path.join(d,EDIT_HOOK_PATH),typeof settings==='string'?settings:canonical(settings));
  if(local!==undefined)put(path.join(d,'.claude/settings.local.json'),typeof local==='string'?local:canonical(local));
  if(launcher)put(path.join(d,'.agent-skill-chain/bin/asc.mjs'),'');
  return d;
 };
 const entry=(matcher,command=EDIT_HOOK_COMMAND)=>({matcher,hooks:[{type:'command',command,timeout:10}]});
 const ok={hooks:{PreToolUse:[editHookEntry()]}};
 // This repository's own development settings: guard hooks of its own, no edit-context (the long form here is right).
 const development={hooks:{PreToolUse:[{matcher:'Agent|EnterWorktree|Bash',hooks:[{type:'command',command:'node "$CLAUDE_PROJECT_DIR/.claude/hooks/asc-guard.mjs" pre-tool',timeout:10}]}],Stop:[{hooks:[{type:'command',command:'node "$CLAUDE_PROJECT_DIR/.claude/hooks/stall-guard.mjs"',timeout:10}]}]}};
 const rows=[
  ['the install\'s entry',[dir({settings:ok})],true],
  ['the entry in settings.local.json',[dir({local:ok})],true],
  ['an empty matcher covers every tool',[dir({settings:{hooks:{PreToolUse:[entry('')]}}})],true],
  ['separate entries covering the tools together',[dir({settings:{hooks:{PreToolUse:[entry('Edit|Write|MultiEdit'),entry('Bash')]}}})],true],
  // (CodeRabbit on 16956f325) A hand-written command counts only where the launcher file it names is there.
  ['a hand-written development command with its launcher',[(d=>{put(path.join(d,'bin/asc-v05.mjs'),'');return d;})(dir({settings:{hooks:{PreToolUse:[entry('Edit|Write|MultiEdit|Bash','node bin/asc-v05.mjs edit-context --hook')]}},launcher:false}))],true],
  ['a hand-written development command whose launcher is missing',[dir({settings:{hooks:{PreToolUse:[entry('Edit|Write|MultiEdit|Bash','node bin/asc-v05.mjs edit-context --hook')]}},launcher:false})],false],
  ['main checkout and worktree both register',[dir({settings:ok,local:{permissions:{}}}),dir({settings:ok})],true],
  ['this repository\'s development settings',[dir({settings:development,local:{permissions:{allow:[]}}})],false],
  ['no settings file',[dir({})],false],
  ['declined (--no-edit-hook): other hooks only',[dir({settings:{hooks:{UserPromptSubmit:[{hooks:[{type:'command',command:'x prompt-context --hook'}]}]}}})],false],
  ['a matcher without Bash',[dir({settings:{hooks:{PreToolUse:[entry('Edit|Write|MultiEdit')]}}})],false],
  ['a matcher of Agent only',[dir({settings:{hooks:{PreToolUse:[entry('Agent')]}}})],false],
  ['under another event',[dir({settings:{hooks:{PostToolUse:[editHookEntry()]}}})],false],
  ['the launcher is missing',[dir({settings:ok,launcher:false})],false],
  ['broken settings.json',[dir({settings:'{"hooks":'})],false],
  ['broken settings.local.json beside a good settings.json',[dir({settings:ok,local:'{'})],false],
  ['settings.json an array',[dir({settings:'[]'})],false],
  ['disableAllHooks in settings.json',[dir({settings:{...ok,disableAllHooks:true}})],false],
  ['disableAllHooks in settings.local.json',[dir({settings:ok,local:{disableAllHooks:true}})],false],
  ['registered in the worktree only',[dir({}),dir({settings:ok})],false],
  ['registered in the main checkout only',[dir({settings:ok}),dir({})],false],
  ['a main checkout that could not be found',[null,dir({settings:ok})],false],
  ['a relative directory',['repo'],false],
  ['no directory',[],false],
 ];
 // The settings outside the project: an empty user directory (CLAUDE_CONFIG_DIR) and managed directory of the test,
 // never the real ~/.claude or system directory.
 const empty={env:{CLAUDE_CONFIG_DIR:dir({launcher:false})},managedDir:dir({launcher:false})};
 for(const [label,dirs,want] of rows)assert.equal(editHookRegistered(dirs,empty),want,label);
 assert.equal(editHookRegistered(undefined,empty),false);assert.equal(editHookRegistered('/',empty),false,'not a list');
 // Review M2 (#2179): user and managed settings that turn hooks off (or cannot be read) give the long form, beside a
 // project that registers the hook.
 const project=[dir({settings:ok})];
 const files=entries=>{const d=dir({launcher:false});for(const [name,v] of Object.entries(entries))put(path.join(d,name),typeof v==='string'?v:canonical(v));return d;};
 const user=entries=>({...empty,env:{CLAUDE_CONFIG_DIR:files(entries)}});
 const managed=entries=>({...empty,managedDir:files(entries)});
 const outside=[
  ['user disableAllHooks',user({'settings.json':{disableAllHooks:true}}),false],
  ['user settings broken',user({'settings.json':'{"hooks":'}),false],
  ['user settings an array',user({'settings.json':'[]'}),false],
  ['user settings.json a directory',user({'settings.json/x':''}),false],
  ['user disableAllHooks false',user({'settings.json':{disableAllHooks:false}}),true],
  ['user settings with other keys',user({'settings.json':{model:'opus',hooks:{Stop:[]}}}),true],
  ['user settings.local.json is not a user settings file',user({'settings.local.json':{disableAllHooks:true}}),true],
  ['no CLAUDE_CONFIG_DIR: home/.claude',{...empty,env:{},home:files({'.claude/settings.json':{disableAllHooks:true}})},false],
  ['no CLAUDE_CONFIG_DIR: home/.claude without the key',{...empty,env:{},home:files({'.claude/settings.json':{}})},true],
  ['managed disableAllHooks',managed({'managed-settings.json':{disableAllHooks:true}}),false],
  ['managed allowManagedHooksOnly',managed({'managed-settings.json':{allowManagedHooksOnly:true}}),false],
  ['managed drop-in allowManagedHooksOnly',managed({'managed-settings.d/20-hooks.json':{allowManagedHooksOnly:true}}),false],
  ['managed drop-in disableAllHooks',managed({'managed-settings.d/10-a.json':{},'managed-settings.d/20-b.json':{disableAllHooks:true}}),false],
  ['managed settings broken',managed({'managed-settings.json':'{'}),false],
  ['managed drop-in broken',managed({'managed-settings.d/10-a.json':'{'}),false],
  ['managed hidden and non-json drop-ins are not read',managed({'managed-settings.d/.x.json':'{','managed-settings.d/a.txt':'{'}),true],
  ['managed settings with other keys',managed({'managed-settings.json':{permissions:{deny:['Read(./.env)']}}}),true],
  ['no managed directory for the platform (null)',{...empty,managedDir:null},true],
 ];
 for(const [label,options,want] of outside)assert.equal(editHookRegistered(project,options),want,label);
 // The paths of the managed settings files, as Claude Code's documentation names them.
 const {MANAGED_SETTINGS_DIRS}=await import('../src/project-assets.mjs');
 assert.deepEqual(MANAGED_SETTINGS_DIRS,{darwin:'/Library/Application Support/ClaudeCode',linux:'/etc/claude-code',win32:'C:\\Program Files\\ClaudeCode'});
});
