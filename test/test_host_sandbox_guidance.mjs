import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {hostSandboxGuidance} from '../src/host-sandbox-guidance.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
function fixture(t){
 const dir=tempDir('asc-host-sandbox-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const home=path.join(dir,'home'),repo=path.join(dir,'project');
 fs.mkdirSync(path.join(home,'.claude'),{recursive:true});fs.mkdirSync(path.join(repo,'.claude'),{recursive:true});
 const opts={env:{CLAUDECODE:'1',CLAUDE_CONFIG_DIR:path.join(home,'.claude')},home};
 const set=(name,value)=>fs.writeFileSync(path.join(repo,'.claude',name),JSON.stringify(value));
 return {repo,home,opts,set};
}

test('Claude設定の未登録・無効・有効・読み取れない状態の案内は実効制限を保証しない',t=>{
 const {repo,opts,set}=fixture(t),observe=()=>hostSandboxGuidance([repo],opts)[0];
 assert.equal(observe().status,'not-configured');
 set('settings.json',{sandbox:{enabled:true}});assert.equal(observe().status,'enabled-setting');
 set('settings.local.json',{sandbox:{enabled:false},env:{FAKE_TEST_SECRET:'synthetic-marker'}});
 const disabled=observe();assert.equal(disabled.status,'disabled-setting');assert.match(disabled.notice,/無効設定.*\/sandbox/);
 assert.ok(!JSON.stringify(disabled).includes('synthetic-marker'));
 fs.writeFileSync(path.join(repo,'.claude/settings.local.json'),'{ invalid');assert.equal(observe().status,'unknown');
 set('settings.local.json',{sandbox:{enabled:'true'}});assert.equal(observe().status,'unknown');
 fs.writeFileSync(path.join(repo,'.claude/settings.local.json'),Buffer.alloc(1024*1024+1));assert.equal(observe().status,'unknown');
});

test('Codexのmarkerは観測情報であり、未観測は有効とみなさない',()=>{
 const observe=env=>hostSandboxGuidance([],{env,hosts:['.agents']})[0];
 assert.equal(observe({CODEX_SANDBOX:'seatbelt'}).status,'sandbox-marker');
 const missing=observe({});assert.equal(missing.status,'unknown');assert.match(missing.notice,/確認できない.*\/permissions/);
 assert.equal(hostSandboxGuidance([],{env:{}})[0].status,'unknown');
});

test('start・project-assetsの導入preview・導入済みlauncherは設定を保って案内を返す',t=>{
 const {repo,home,opts,set}=fixture(t);
 set('settings.json',{sandbox:{enabled:false}});
 const settings=path.join(repo,'.claude/settings.json'),before=fs.readFileSync(settings);
 const env={...process.env,...opts.env,HOME:home,USERPROFILE:home};delete env.CODEX_SANDBOX;
 const launch=(file,...args)=>{
  const result=spawnSync(process.execPath,[file,...args],{cwd:repo,env,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
 };
 const run=(...args)=>launch(cli,...args);
 assert.equal(run('start',repo).hostSandbox[0].status,'disabled-setting');
 const plan=run('project-assets',repo,'--register-claude-skill','--register-skill');
 assert.deepEqual(plan.hostSandbox.map(x=>x.host),['claude','codex']);
 assert.equal(plan.hostSandbox[0].status,'disabled-setting');assert.equal(plan.hostSandbox[1].status,'unknown');
 assert.equal(plan.applied,false);assert.deepEqual(fs.readFileSync(settings),before);
 // Install the managed runtime and run the installed launcher. The observer module has to be in its inventory.
 assert.equal(run('project-assets',repo,'--apply').applied,true);
 const installed=path.join(repo,'.agent-skill-chain/bin/asc.mjs');
 assert.equal(launch(installed,'start',repo).hostSandbox[0].status,'disabled-setting');
 assert.deepEqual(fs.readFileSync(settings),before);
});
