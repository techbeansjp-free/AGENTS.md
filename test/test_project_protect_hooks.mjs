import {tempDir} from './helpers/temp-dir.mjs';
/**
 * The protection hooks in the default install: with the Claude Code host, project-assets proposes the secret guard
 * (UserPromptSubmit, secret-guard --hook) and the stop notification (Notification, notify --hook) like the other
 * settings hooks: shown first, added by --apply, declined for good by --no-secret-guard-hook / --no-notify-hook, not
 * doubled over a hand registration, recorded once and taken out by uninstall. The registered commands are run from a
 * shell in a disposable project: the secret guard starts Node only for a candidate (every detected case is one), a
 * secret-like prompt is blocked, the notification calls the notifier, and with no notifier, a missing launcher or the
 * personal opt-out (ASC_SECRET_GUARD=0, ASC_NOTIFY=0) the commands print nothing and exit 0.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {spawnBounded} from './helpers/load-bounds.mjs';
import {Readable} from 'node:stream';
import {setTimeout as pause} from 'node:timers/promises';
import {projectAssets,uninstallProjectAssets,secretHookEntry,notifyHookEntry,delegationStopHookEntry,legacyDelegationStopHookEntry,SECRET_HOOK_COMMAND,EDIT_HOOK_PATH,CODEX_HOOK_PATH,CODEX_HOOK_COMMAND,codexSecretHookEntry,codexPromptHookEntry,PROMPT_CANDIDATES} from '../src/project-assets.mjs';
import {detectSecrets,runSecretGuardHook,secretGuardOff} from '../src/secret-guard.mjs';
import {notifyOff,runNotifyHook} from '../src/notify.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const GIT_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_'))),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};
function fixture(t){
 const root=tempDir('asc-protect-hook-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',['-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],{cwd:repo,encoding:'utf8',stdio:'pipe',env:GIT_ENV});
 git('init','-q');fs.writeFileSync(path.join(repo,'app.txt'),'base');git('add','.');git('commit','-qm','base');
 const work=path.join(root,'work');git('worktree','add','-qb','task',work);
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 return {root,work,pkg,settings:path.join(work,EDIT_HOOK_PATH),local:path.join(work,'.claude/settings.local.json')};
}
// Only the two protection hooks: the other settings hooks have their own tests (the delegation stop hook below). The
// notification is opt-in (--notify-hook); these tests opt in, and the default is tested on its own below.
const opts=(f,extra={})=>({packageRoot:f.pkg,registerClaudeSkill:true,noEditHook:true,noSpecHook:true,noResumeHook:true,noDelegationStopHook:true,noPromptHook:true,notifyHook:!extra.noNotifyHook,...extra});
const record=f=>JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),'utf8'));
const canonical=v=>JSON.stringify(v,null,2)+'\n';
const put=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
const sh=(command,input,env)=>spawnBounded('/bin/sh',['-c',command],{input,encoding:'utf8',env});
// Secret-shaped test values are assembled at run time so the repository holds no such literal.
const aws=['AK','IA',''.padEnd(16,'Q7')].join('');
const gh=['ghp','_',''.padEnd(36,'a1B2')].join('');
const pass='Tr0ub4dor-3';

test('both hooks (the notification opted in) are proposed with their own diffs, added in one write, recorded once and removed by uninstall',t=>{
 const f=fixture(t);
 const plan=projectAssets(f.work,opts(f));
 assert.deepEqual([plan.secretHook.onApply,plan.notifyHook.onApply],['claude-settings-secret-guard','claude-settings-notify']);
 const [s,n]=[plan.secretHook.options[0],plan.notifyHook.options[0]];
 assert.deepEqual([s.action,s.beforeSha256,n.action,n.beforeSha256],['create','absent','update',s.afterSha256]);
 assert(s.diff.includes('"UserPromptSubmit"')&&s.diff.includes('secret-guard --hook'));
 assert(n.diff.includes('"Notification"')&&n.diff.includes('"matcher": "permission_prompt|idle_prompt|elicitation_dialog"')&&!n.diff.includes('"Stop"'));
 assert(!fs.existsSync(f.settings),'the plan writes nothing');
 const applied=projectAssets(f.work,opts(f,{apply:true}));
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{UserPromptSubmit:[secretHookEntry()],Notification:[notifyHookEntry()]}}));
 assert.equal(applied.notifyHookAdopted.afterSha256,n.afterSha256);
 assert(applied.notices.some(x=>x.includes('ASC_SECRET_GUARD=0'))&&applied.notices.some(x=>x.includes('ASC_NOTIFY=0')&&x.includes('elsewhere it does nothing')));
 assert.deepEqual([record(f).secretHook,record(f).notifyHook],[{state:'adopted',path:EDIT_HOOK_PATH,created:true},{state:'adopted',path:EDIT_HOOK_PATH,created:false}]);
 const again=projectAssets(f.work,opts(f));
 assert.deepEqual([again.secretHook.adopted,again.secretHook.options.length,again.notifyHook.adopted,again.notifyHook.options.length],[true,0,true,0]);
 uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});
 assert(!fs.existsSync(f.settings),'the file ASC created is removed when only its entries were in it');
});

test('an earlier install (edit, spec and resume hooks adopted or declined) gets both on the next apply; the flags decline each for good',t=>{
 for(const earlier of [{},{noEditHook:false,noSpecHook:false,noResumeHook:false}]){
  const f=fixture(t);
  projectAssets(f.work,opts(f,{apply:true,...earlier,noSecretHook:true,noNotifyHook:true}));
  const r=record(f);delete r.secretHook;delete r.notifyHook;fs.writeFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'),JSON.stringify(r,null,2)+'\n');
  const later=projectAssets(f.work,opts(f,earlier));
  assert.deepEqual([later.secretHook.onApply,later.notifyHook.onApply],['claude-settings-secret-guard','claude-settings-notify'],JSON.stringify(earlier));
 }
 const d=fixture(t);
 projectAssets(d.work,opts(d,{apply:true,noSecretHook:true}));
 assert.deepEqual([record(d).secretHook,record(d).notifyHook.state],[{state:'declined'},'adopted']);
 assert.equal(projectAssets(d.work,opts(d,{apply:true})).secretHook.declined,true);
 assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(d.settings,'utf8')).hooks),['Notification']);
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',d.work,...a],{encoding:'utf8'});
 assert.notEqual(run('--register-claude-skill','--no-notify-hook','--no-notify-hook').status,0);
 assert.notEqual(run('--register-claude-skill','--no-secret-guard-hook','--no-secret-guard-hook').status,0);
 const e=fixture(t);
 const plan=JSON.parse(spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',e.work,'--register-claude-skill','--no-secret-guard-hook','--no-notify-hook'],{encoding:'utf8'}).stdout);
 assert.deepEqual([plan.secretHook.onApply,plan.notifyHook.onApply],[null,null]);
});

test('a hand registration from the usage text (settings.json or settings.local.json) is present and not doubled',t=>{
 const launcher='node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs"';
 const secret={hooks:[{type:'command',command:`${launcher} secret-guard --hook`,timeout:10}]};
 const notify={matcher:'permission_prompt|idle_prompt|elicitation_dialog',hooks:[{type:'command',command:`${launcher} notify --hook`,timeout:10}]};
 const stop={hooks:[{type:'command',command:`${launcher} notify --hook`,timeout:10}]};
 const f=fixture(t);put(f.local,canonical({hooks:{UserPromptSubmit:[secret],Notification:[notify],Stop:[stop]}}));
 projectAssets(f.work,opts(f,{apply:true}));
 assert.deepEqual([record(f).secretHook,record(f).notifyHook],[{state:'present'},{state:'present'}]);
 assert(!fs.existsSync(f.settings));
 // A Stop registration alone does not count; a Notification one counts whatever its matcher (a second entry would
 // show the same wait twice).
 const g=fixture(t);put(g.settings,canonical({hooks:{Stop:[stop]}}));
 assert.equal(projectAssets(g.work,opts(g)).notifyHook.options.length,1);
 for(const matcher of ['idle_prompt','']){
  const m=fixture(t);put(m.settings,canonical({hooks:{Notification:[{...notify,matcher}]}}));
  assert.equal(projectAssets(m.work,opts(m)).notifyHook.options.length,0,matcher);
 }
});

// #2681: the delegation stop hook (Stop, delegation-stop --hook; its behaviour is in test_delegation_stop) is retired for
// both Hosts: never proposed, and an adopted entry that is still ASC's byte for byte is removed by an update.
const putRecord=(f,key,state)=>{const file=path.join(f.work,'.agent-skill-chain/distribution.json'),r=JSON.parse(fs.readFileSync(file,'utf8'));r[key]=state;fs.writeFileSync(file,JSON.stringify(r,null,2)+'\n');};
const notifyEntry={matcher:'x',hooks:[{type:'command',command:'echo kept',timeout:5}]};
test('the retired delegation stop hook is not proposed, and an update removes the adopted entry it left only while unedited',t=>{
 const stopOpts=(f,extra)=>opts(f,{noSecretHook:true,noNotifyHook:true,noDelegationStopHook:false,...extra});
 // A new install: no Stop entry, no record.
 const f=fixture(t);
 const plan=projectAssets(f.work,stopOpts(f));
 assert.deepEqual([plan.delegationStopHook.retired,plan.delegationStopHook.options.length,plan.delegationStopHook.onApply],[true,0,null]);
 projectAssets(f.work,stopOpts(f,{apply:true}));
 assert(!fs.existsSync(f.settings));assert.equal(record(f).delegationStopHook,undefined);
 // An earlier release adopted it (the last entry and each earlier form): the update takes it out, keeps the other
 // entries and bytes, drops the record and says so; --no-delegation-stop-hook does not keep it.
 for(const [label,entry,extra] of [['current',delegationStopHookEntry(),{}],['legacy',legacyDelegationStopHookEntry(),{}],['flag',delegationStopHookEntry(),{noDelegationStopHook:true}]]){
  const a=fixture(t);projectAssets(a.work,stopOpts(a,{apply:true}));
  put(a.settings,canonical({hooks:{Stop:[notifyEntry,entry],PreToolUse:[notifyEntry]},env:{A:'1'}}));
  putRecord(a,'delegationStopHook',{state:'adopted',path:EDIT_HOOK_PATH,created:false});
  const p=projectAssets(a.work,stopOpts(a,extra)),o=p.delegationStopHook.options[0];
  assert.deepEqual([o.retire,o.action,p.delegationStopHook.onApply],[true,'update','claude-settings-delegation-stop'],label);
  assert(o.diff.includes('delegation-stop --hook'),label);
  const applied=projectAssets(a.work,stopOpts(a,{...extra,apply:true}));
  assert.equal(fs.readFileSync(a.settings,'utf8'),canonical({hooks:{Stop:[notifyEntry],PreToolUse:[notifyEntry]},env:{A:'1'}}),label);
  assert.equal(record(a).delegationStopHook,undefined,label);
  assert(applied.notices.some(x=>x.startsWith('Removed the retired ASC delegation stop')),label);
  // Nothing more on the next run.
  assert.deepEqual(projectAssets(a.work,stopOpts(a)).delegationStopHook.options,[],label);
 }
 // The only entry of the event (and of hooks) goes with its key; the file stays.
 const only=fixture(t);projectAssets(only.work,stopOpts(only,{apply:true}));
 put(only.settings,canonical({hooks:{Stop:[delegationStopHookEntry()]}}));putRecord(only,'delegationStopHook',{state:'adopted',path:EDIT_HOOK_PATH,created:true});
 projectAssets(only.work,stopOpts(only,{apply:true}));
 assert.equal(fs.readFileSync(only.settings,'utf8'),canonical({}));
 // An edited entry is left as it is, and its record stays for uninstall to name.
 const edited=fixture(t);projectAssets(edited.work,stopOpts(edited,{apply:true}));
 const changed={...delegationStopHookEntry(),hooks:[{...delegationStopHookEntry().hooks[0],timeout:31}]};
 put(edited.settings,canonical({hooks:{Stop:[changed]}}));putRecord(edited,'delegationStopHook',{state:'adopted',path:EDIT_HOOK_PATH,created:false});
 const kept=projectAssets(edited.work,stopOpts(edited,{apply:true}));
 assert.deepEqual([kept.delegationStopHook.options.length,kept.delegationStopHook.adopted],[0,true]);
 assert.equal(fs.readFileSync(edited.settings,'utf8'),canonical({hooks:{Stop:[changed]}}));
 assert.deepEqual(record(edited).delegationStopHook,{state:'adopted',path:EDIT_HOOK_PATH,created:false});
 assert(uninstallProjectAssets(edited.work,{packageRoot:edited.pkg}).retained.some(r=>r.path===EDIT_HOOK_PATH&&r.reason.includes('delegation-stop')));
 // Registered by hand (no adoption record): left as it is, and no record is added.
 const launcher='node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs"';
 const h=fixture(t),hand=canonical({hooks:{Stop:[{hooks:[{type:'command',command:`${launcher} delegation-stop --hook`,timeout:30}]}]}});put(h.settings,hand);
 projectAssets(h.work,stopOpts(h,{apply:true}));
 assert.equal(fs.readFileSync(h.settings,'utf8'),hand);assert.equal(record(h).delegationStopHook,undefined);
 // The flag is still accepted by the CLI (once), and changes nothing.
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',...a],{encoding:'utf8'});
 const e=fixture(t);
 assert.notEqual(run(e.work,'--register-claude-skill','--no-delegation-stop-hook','--no-delegation-stop-hook').status,0);
 const viaCli=run(e.work,'--register-claude-skill','--no-delegation-stop-hook');
 assert.equal(viaCli.status,0,viaCli.stderr);assert.equal(JSON.parse(viaCli.stdout).delegationStopHook.onApply,null);
});

// Codex (.codex/hooks.json): the retired Stop entry goes on an update, and the prompt hooks' entries of the releases
// before the shell pre-filter are replaced by the current ones, each only while unedited.
test('a Codex update removes the retired Stop entry and replaces the unfiltered prompt entries, leaving edited ones',t=>{
 const f=fixture(t),codex=extra=>({packageRoot:f.pkg,registerSkill:true,...extra});
 const file=path.join(f.work,CODEX_HOOK_PATH);
 const first=projectAssets(f.work,codex({apply:true}));
 assert.equal(first.codexStopHook.options.length,0);
 const fresh=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(fresh.hooks.Stop,undefined);
 assert.deepEqual(fresh.hooks.UserPromptSubmit,[codexSecretHookEntry(),codexPromptHookEntry()]);
 // The entries an earlier release wrote, recorded as adopted.
 const old=kind=>({hooks:[{type:'command',command:`${CODEX_HOOK_COMMAND} ${kind}`,timeout:10}]});
 const stop={hooks:[{type:'command',command:`${CODEX_HOOK_COMMAND} delegation-stop`,timeout:30}]};
 put(file,canonical({...fresh,hooks:{...fresh.hooks,UserPromptSubmit:[old('secret-guard'),old('prompt-context')],Stop:[stop]}}));
 putRecord(f,'codexStopHook',{state:'adopted',path:CODEX_HOOK_PATH,created:false});
 const plan=projectAssets(f.work,codex());
 assert.deepEqual([plan.codexStopHook.options[0].retire,plan.codexSecretHook.options[0].upgrade,plan.codexPromptHook.options[0].upgrade],[true,true,true]);
 projectAssets(f.work,codex({apply:true}));
 assert.equal(fs.readFileSync(file,'utf8'),canonical(fresh));
 assert.equal(record(f).codexStopHook,undefined);
 // An edited old entry is kept, and no second entry is added beside it.
 const edited={hooks:[{type:'command',command:`${CODEX_HOOK_COMMAND} secret-guard`,timeout:11}]};
 put(file,canonical({...fresh,hooks:{...fresh.hooks,UserPromptSubmit:[edited,codexPromptHookEntry()]}}));
 projectAssets(f.work,codex({apply:true}));
 assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')).hooks.UserPromptSubmit,[edited,codexPromptHookEntry()]);
 // Registered by hand in its old form: present, not doubled.
 const g=fixture(t),gFile=path.join(g.work,CODEX_HOOK_PATH);
 put(gFile,canonical({hooks:{UserPromptSubmit:[old('secret-guard')]}}));
 const present=projectAssets(g.work,{packageRoot:g.pkg,registerSkill:true,apply:true});
 assert.equal(present.codexSecretHook.present,CODEX_HOOK_PATH);
 assert.deepEqual(JSON.parse(fs.readFileSync(gFile,'utf8')).hooks.UserPromptSubmit.filter(e=>e.hooks[0].command.includes('secret-guard')),[old('secret-guard')]);
});

// A stand-in launcher shows whether the shell started Node and passed the input through unchanged.
function standIn(t){
 const dir=tempDir('asc-protect-cmd-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 put(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write('RAN '+JSON.parse(s).prompt.length));\n");
 return dir;
}
const prompt=p=>JSON.stringify({session_id:'s',transcript_path:'/h/t.jsonl',cwd:'/w/app',permission_mode:'default',hook_event_name:'UserPromptSubmit',prompt:p});

const detected=[gh,`export AWS_ACCESS_KEY_ID=${aws}`,`${['-----BEGIN ','OPENSSH',' PRIVATE KEY-----'].join('')}\nb3Bl`,['xo','xb-','1234567890-abcdef'].join(''),
  `https://admin:${pass}@staging.corp.internal/`,'Authorization: Basic dXNlcjpwYXNzd29yZA==','authorization : bearer abcdefghij',`DB_PASSWORD=${pass}`,`{"api_key": "${pass}"}`,
  `password\n  =\t"${pass}"`,`token\u3000=\u3000${pass}`,`client_secret: '${pass}'`,`ApiKey=${pass}`,`passwd : "${pass}"`,`pwd="${pass}"`,`access-token = ${pass}`,`これ sk-${'a1'.repeat(16)}`,`sk-proj-${'Z9_-'.repeat(8)}`,
  `x ${['AS','IA'].join('')}${'Q7'.repeat(8)}`,`github_pat_${'a'.repeat(22)}`];
const ordinary=['テストを直して','tokenを減らす。費用も報告して','READMEのpasswordの節を直す','secretの扱いを決める','C:\\work\\token\\a.txt を開いて','https://example.test/a@b を見て','task-runner を足す'];
test('the secret guard command starts Node for every detected case and not for ordinary prompts, also without grep',t=>{
 const dir=standIn(t);
 const envs=[{label:'grep',PATH:process.env.PATH},{label:'system grep',PATH:`${path.dirname(process.execPath)}:/usr/bin:/bin`}];
 for(const {label,PATH} of envs){
  for(const text of detected){
   assert.ok(detectSecrets(text).length,`the case is detected: ${text}`);
   const r=sh(SECRET_HOOK_COMMAND,prompt(text),{PATH,CLAUDE_PROJECT_DIR:dir});
   assert.deepEqual([r.status,r.stdout,r.stderr],[0,`RAN ${text.length}`,''],`${label}: ${text}`);
   // JSON may also write a slash as \/ (Claude Code does not); the candidates still hold.
   const escaped=sh(SECRET_HOOK_COMMAND,prompt(text).replaceAll('/','\\/'),{PATH,CLAUDE_PROJECT_DIR:dir});
   assert.equal(escaped.stdout,`RAN ${text.length}`,`${label} with \\/: ${text}`);
  }
  for(const text of ordinary){
   assert.deepEqual(detectSecrets(text),[],text);
   const r=sh(SECRET_HOOK_COMMAND,prompt(text),{PATH,CLAUDE_PROJECT_DIR:dir});
   assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],`${label}: ${text}`);
  }
 }
 // Without grep the guard errs on checking: Node starts.
 const noGrep=tempDir('asc-protect-nogrep-');t.after(()=>fs.rmSync(noGrep,{recursive:true,force:true}));
 for(const name of ['node','cat'])fs.symlinkSync(name==='node'?process.execPath:'/bin/cat',path.join(noGrep,name));
 assert.equal(sh(SECRET_HOOK_COMMAND,prompt('テスト'),{PATH:noGrep,CLAUDE_PROJECT_DIR:dir}).stdout,'RAN 3');
 // The personal opt-out stops before grep and Node, whatever the prompt.
 for(const v of ['0','off','FALSE','no']){
  const r=sh(SECRET_HOOK_COMMAND,prompt(aws),{PATH:process.env.PATH,CLAUDE_PROJECT_DIR:dir,ASC_SECRET_GUARD:v});
  assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],v);
 }
 assert.equal(sh(SECRET_HOOK_COMMAND,prompt(aws),{PATH:process.env.PATH,CLAUDE_PROJECT_DIR:dir,ASC_SECRET_GUARD:'1'}).stdout,`RAN ${aws.length}`);
});

// #2681: the Codex prompt hooks have the same pre-filter, in the runner's Node process. A stand-in adapter (found by the
// runner from the cwd, as in a consumer project) shows whether it started and what it got.
test('the Codex secret guard and prompt context commands start the adapter on the same candidates as Claude Code, with no shell syntax',t=>{
 const dir=tempDir('asc-codex-prefilter-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 put(path.join(dir,'.agent-skill-chain/managed-runtime/src/codex-hook.mjs'),"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write('RAN '+process.argv[2]+' '+JSON.parse(s).prompt.length));\n");
 put(path.join(dir,'.agent-skill-chain/managed-runtime/src/runtime-files.json'),JSON.stringify(['src/codex-hook.mjs']));
 const secret=codexSecretHookEntry().hooks[0].command,promptCommand=codexPromptHookEntry().hooks[0].command;
 const run=(command,text,env={})=>spawnBounded('/bin/sh',['-c',command],{input:JSON.stringify({session_id:'s',turn_id:'t',transcript_path:null,cwd:dir,hook_event_name:'UserPromptSubmit',model:'m',prompt:text}),encoding:'utf8',cwd:dir,env:{PATH:process.env.PATH,...env}});
 for(const text of detected){const r=run(secret,text);assert.deepEqual([r.status,r.stdout],[0,`RAN secret-guard ${text.length}`],text);}
 for(const text of ordinary){const r=run(secret,text);assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],text);}
 // Every word of the Claude Code pre-filter (raw and as a JSON escape) starts Node for the prompt context.
 const words=PROMPT_CANDIDATES.split('|').filter(w=>!w.includes('\\')).map(w=>w.replace('-?','-'));
 assert.ok(words.length>=20);
 for(const w of words){const r=run(promptCommand,`これを${w}して`);assert.equal(r.stdout,`RAN prompt-context ${w.length+5}`,w);}
 assert.equal(run(promptCommand,'gcdを追加して').stdout,'');
 // The personal switches end it before the adapter.
 assert.equal(run(secret,aws,{ASC_SECRET_GUARD:'off'}).stdout,'');
 assert.equal(run(promptCommand,'マージ',{ASC_PROMPT_CONTEXT:'0'}).stdout,'');
 // Review M1: the command is a plain `node -e "…" <kind>` as before (no shell syntax, no quote, dollar or backslash
 // pair inside), so it runs where the earlier one ran; it needs only node, not grep or cat.
 for(const [command,kind] of [[secret,'secret-guard'],[promptCommand,'prompt-context']]){
  assert.ok(command.startsWith('node -e "')&&command.endsWith(`" ${kind}`),command.slice(0,40));
  const inner=command.slice('node -e "'.length,-`" ${kind}`.length);
  assert.doesNotMatch(inner,/["$`!]|\\[^x]/);
 }
 const onlyNode=tempDir('asc-codex-onlynode-');t.after(()=>fs.rmSync(onlyNode,{recursive:true,force:true}));
 fs.symlinkSync(process.execPath,path.join(onlyNode,'node'));
 assert.equal(run(secret,aws,{PATH:onlyNode}).stdout,`RAN secret-guard ${aws.length}`);
 assert.equal(run(promptCommand,'マージして',{PATH:onlyNode}).stdout,'RAN prompt-context 5');
 assert.equal(run(secret,'テスト',{PATH:onlyNode}).stdout,'');
 // Review 002 M3: an input the runner cannot read (here a directory as stdin, which ends empty) still starts the adapter,
 // so the guard errs on checking.
 const started=tempDir('asc-codex-unread-');t.after(()=>fs.rmSync(started,{recursive:true,force:true}));
 put(path.join(started,'.agent-skill-chain/managed-runtime/src/codex-hook.mjs'),"process.stdout.write('STARTED '+process.argv[2]);\n");
 put(path.join(started,'.agent-skill-chain/managed-runtime/src/runtime-files.json'),JSON.stringify(['src/codex-hook.mjs']));
 for(const [command,kind] of [[secret,'secret-guard'],[promptCommand,'prompt-context']]){
  const r=spawnBounded('/bin/sh',['-c',`${command} < ${shellWord(started)}`],{encoding:'utf8',cwd:started,env:{PATH:process.env.PATH}});
  assert.deepEqual([r.status,r.stdout],[0,`STARTED ${kind}`],r.stderr);
 }
});
const shellWord=s=>`'${s.replaceAll("'","'\\''")}'`;

// Review 003 M3: the runner reads stdin as the adapter does, so a pipe the writer holds open (the prompt written in parts,
// with pauses, before the close) still reaches the adapter whole, and a secret-bearing prompt is checked.
test('the Codex secret guard runner waits for a pipe that stays open and passes the whole prompt on',async t=>{
 const dir=tempDir('asc-codex-delayed-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 put(path.join(dir,'.agent-skill-chain/managed-runtime/src/codex-hook.mjs'),"let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write('RAN '+process.argv[2]+' '+JSON.parse(s).prompt.length));\n");
 put(path.join(dir,'.agent-skill-chain/managed-runtime/src/runtime-files.json'),JSON.stringify(['src/codex-hook.mjs']));
 const payload=JSON.stringify({session_id:'s',turn_id:'t',transcript_path:null,cwd:dir,hook_event_name:'UserPromptSubmit',model:'m',prompt:`token ${gh} here`});
 const child=spawn('/bin/sh',['-c',codexSecretHookEntry().hooks[0].command],{cwd:dir,env:{PATH:process.env.PATH},stdio:['pipe','pipe','pipe']});
 let out='';child.stdout.on('data',d=>out+=d);
 const closed=new Promise(r=>child.on('close',r));
 const cut=payload.indexOf('ghp_')+6;
 await pause(200);child.stdin.write(payload.slice(0,cut));
 await pause(300);child.stdin.write(payload.slice(cut));
 await pause(300);child.stdin.end();
 assert.equal(await closed,0);
 assert.equal(out,`RAN secret-guard ${`token ${gh} here`.length}`);
});

test('the notification is opt-in: shown with optIn, a plain --apply neither adds nor records it, --notify-hook adds it, --no-notify-hook declines it',t=>{
 const f=fixture(t),plain=extra=>opts(f,{notifyHook:false,...extra});
 const plan=projectAssets(f.work,plain());
 assert.deepEqual([plan.secretHook.onApply,plan.notifyHook.onApply,plan.notifyHook.optIn,plan.notifyHook.options.length],['claude-settings-secret-guard',null,'--notify-hook',1]);
 const applied=projectAssets(f.work,plain({apply:true}));
 assert.equal(fs.readFileSync(f.settings,'utf8'),canonical({hooks:{UserPromptSubmit:[secretHookEntry()]}}));
 assert.equal(applied.notifyHookAdopted,undefined);assert(!applied.notices.some(x=>x.includes('ASC_NOTIFY=0')));
 assert.equal(record(f).notifyHook,undefined,'not recorded: still on offer');
 assert.equal(projectAssets(f.work,plain()).notifyHook.options.length,1);
 projectAssets(f.work,plain({apply:true,notifyHook:true}));
 assert.deepEqual(JSON.parse(fs.readFileSync(f.settings,'utf8')).hooks.Notification,[notifyHookEntry()]);
 assert.equal(record(f).notifyHook.state,'adopted');
 // An entry adopted earlier (by a release that added it by default) stays on a plain apply.
 projectAssets(f.work,plain({apply:true}));
 assert.deepEqual(JSON.parse(fs.readFileSync(f.settings,'utf8')).hooks.Notification,[notifyHookEntry()]);
 const d=fixture(t);projectAssets(d.work,opts(d,{apply:true,notifyHook:false,noNotifyHook:true}));
 assert.deepEqual(record(d).notifyHook,{state:'declined'});
 assert.equal(projectAssets(d.work,opts(d,{notifyHook:true})).notifyHook.onApply,null,'a decline holds against a later opt-in');
 const run=(...a)=>spawnSync(process.execPath,[path.resolve('bin/asc-v05.mjs'),'project-assets',...a],{encoding:'utf8'});
 const e=fixture(t);
 assert.equal(JSON.parse(run(e.work,'--register-claude-skill').stdout).notifyHook.onApply,null);
 assert.equal(JSON.parse(run(e.work,'--register-claude-skill','--notify-hook').stdout).notifyHook.onApply,'claude-settings-notify');
 assert.notEqual(run(e.work,'--register-claude-skill','--notify-hook','--notify-hook').status,0);
 assert.notEqual(run(e.work,'--register-claude-skill','--notify-hook','--no-notify-hook').status,0,'both flags');
 assert.throws(()=>projectAssets(e.work,opts(e,{notifyHook:true,noNotifyHook:true})),/exclude each other/);
 assert.match(projectAssets(d.work,opts(d,{notifyHook:true})).notifyHook.optInIgnored,/recorded as declined/);
});

test('the registered commands in a disposable project: a secret-like prompt is blocked, the notifier is called, opt-outs and missing notifiers stay silent',t=>{
 const f=fixture(t);projectAssets(f.work,opts(f,{apply:true}));
 const settings=JSON.parse(fs.readFileSync(f.settings,'utf8'));
 const [secretCmd,notifyCmd]=[settings.hooks.UserPromptSubmit[0].hooks[0].command,settings.hooks.Notification[0].hooks[0].command];
 const base={PATH:`${path.dirname(process.execPath)}:/usr/bin:/bin`,CLAUDE_PROJECT_DIR:f.work,HOME:f.root};
 const blocked=sh(secretCmd,prompt(`DB_PASSWORD=${pass} を使って`),base);
 assert.equal(blocked.status,0);assert.equal(blocked.stderr,'');
 const out=JSON.parse(blocked.stdout);
 assert.equal(out.decision,'block');assert.match(out.reason,/パスワード等の代入/);assert(!blocked.stdout.includes(pass),'the value is never printed');
 for(const extra of [{},{ASC_SECRET_GUARD:'0'}]){
  const r=sh(secretCmd,prompt(extra.ASC_SECRET_GUARD?`DB_PASSWORD=${pass}`:'テストを直して'),{...base,...extra});
  assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],JSON.stringify(extra));
 }
 // Stand-in notifiers record each call; PATH holds them first, so no real notification is shown.
 const bin=path.join(f.root,'bin'),calls=path.join(f.root,'calls');fs.mkdirSync(bin);
 for(const name of ['osascript','notify-send']){fs.writeFileSync(path.join(bin,name),`#!/bin/sh\necho ${name} >> "${calls}"\n`);fs.chmodSync(path.join(bin,name),0o755);}
 // macOS checks a new executable on its first run (seen at about 2 s under load), which can pass notify's 3 s bound for
 // the notifier: run each once before the measured call.
 for(const name of ['osascript','notify-send'])execFileSync(path.join(bin,name));
 fs.rmSync(calls,{force:true});
 const waiting=JSON.stringify({session_id:'s',cwd:f.work,hook_event_name:'Notification',notification_type:'permission_prompt',message:'Claude needs your permission'});
 const notified=sh(notifyCmd,waiting,{...base,PATH:`${bin}:${base.PATH}`});
 assert.deepEqual([notified.status,notified.stdout,notified.stderr],[0,'','']);
 assert.equal(fs.readFileSync(calls,'utf8').trim(),{darwin:'osascript',linux:'notify-send'}[process.platform]??'',`called on ${process.platform}`);
 fs.rmSync(calls,{force:true});
 const off=sh(notifyCmd,waiting,{...base,PATH:`${bin}:${base.PATH}`,ASC_NOTIFY:'off'});
 assert.deepEqual([off.status,off.stdout,off.stderr,fs.existsSync(calls)],[0,'','',false]);
 // No notifier and no Slack webhook (Windows, Linux without notify-send): no Node, no output, exit 0.
 const bare=tempDir('asc-protect-bare-');t.after(()=>fs.rmSync(bare,{recursive:true,force:true}));
 fs.symlinkSync('/bin/cat',path.join(bare,'cat'));
 const silent=sh(notifyCmd,waiting,{PATH:bare,CLAUDE_PROJECT_DIR:f.work});
 assert.deepEqual([silent.status,silent.stdout,silent.stderr],[0,'','']);
 // A missing launcher (after a manual removal) never fails or prints either.
 for(const cmd of [secretCmd,notifyCmd]){
  const r=sh(cmd,prompt(`DB_PASSWORD=${pass}`),{...base,PATH:`${bin}:${base.PATH}`,CLAUDE_PROJECT_DIR:path.join(f.root,'missing')});
  assert.deepEqual([r.status,r.stdout,r.stderr],[0,'',''],cmd.slice(0,40));
 }
});

test('Node honours the same opt-outs for a hand registration: the input is read and nothing is printed or sent',async()=>{
 for(const v of ['0','off','False','NO'])assert.equal(secretGuardOff({ASC_SECRET_GUARD:v})&&notifyOff({ASC_NOTIFY:v}),true,v);
 for(const v of ['','1','on','yes'])assert.equal(secretGuardOff({ASC_SECRET_GUARD:v})||notifyOff({ASC_NOTIFY:v}),false,v);
 let out='';
 await runSecretGuardHook(Readable.from([Buffer.from(prompt(aws))]),{write:s=>{out+=s;},env:{ASC_SECRET_GUARD:'0'}});
 assert.equal(out,'');
 const sent=[];
 await runNotifyHook(Readable.from([Buffer.from(JSON.stringify({hook_event_name:'Notification',notification_type:'permission_prompt',cwd:'/w/a'}))]),{env:{ASC_NOTIFY:'0'},os:{runner:(...a)=>{sent.push(a);return Promise.resolve(true);}},slack:{webhook:'https://hooks.slack.com/services/X',fetcher:async()=>{sent.push('slack');return {ok:true};}}});
 assert.deepEqual(sent,[]);
});

test('an opt-in after a hand registration was recorded points to the existing entry first (no second notification)',t=>{
 const f=fixture(t),launcher='node "$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs"';
 put(f.settings,canonical({hooks:{Notification:[{matcher:'permission_prompt',hooks:[{type:'command',command:`${launcher} notify --hook`}]}]}}));
 projectAssets(f.work,opts(f,{apply:true,notifyHook:false}));
 assert.deepEqual(record(f).notifyHook,{state:'present'});
 const ignored=projectAssets(f.work,opts(f,{notifyHook:true})).notifyHook.optInIgnored;
 assert.match(ignored,/recorded as present/);assert.match(ignored,/check the settings first/);assert.match(ignored,/notify twice/);
});
