/** #2326: real ordinary Git commits in isolated synthetic repositories, without any AI Host. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const CLI=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
function fixture(t,branch='main'){
 const root=fs.realpathSync(tempDir('asc-git-commit-guard-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo'),home=path.join(root,'home');fs.mkdirSync(repo);fs.mkdirSync(home);
 const env={...Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('GIT_'))),HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:home,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(home,'gitconfig')};
 const run=(file,args,addEnv={})=>spawnSync(file,args,{cwd:root,env:{...env,...addEnv},encoding:'utf8'});
 const raw=(directory,...args)=>run('git',['-C',directory,...args]);
 const git=(directory,...args)=>{const r=raw(directory,...args);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const guard=(directory=repo,args=['--branch',branch],extraEnv={})=>run(process.execPath,[CLI,'git-commit-guard',directory,...args],extraEnv);
 git(repo,'init','-q','-b',branch);git(repo,'config','user.name','ASC test');git(repo,'config','user.email','asc@example.invalid');git(repo,'config','commit.gpgsign','false');
 const stage=(directory,text)=>{fs.writeFileSync(path.join(directory,'file.txt'),text);git(directory,'add','file.txt');};
 stage(repo,'initial');git(repo,'commit','-qm','initial');
 return {root,repo,branch,home,hook:path.join(repo,'.git','hooks','pre-commit'),raw,git,guard,stage};
}
const outcome=r=>JSON.parse(r.stdout);

test('git-commit-guard: explicit opt-in from a linked worktree protects the default branch and preserves normal worktree commits',t=>{
 const f=fixture(t,'release/default');const wt=path.join(f.root,'feature');
 f.git(f.repo,'worktree','add','-qb','fix/1-guard',wt);
 f.stage(f.repo,'before opt-in');f.git(f.repo,'commit','-qm','ordinary commit before opt-in');
 const preview=f.guard(wt);assert.equal(preview.status,0,preview.stderr);assert.equal(outcome(preview).status,'planned');assert(!fs.existsSync(f.hook));
 const installed=f.guard(wt,['--branch',f.branch,'--apply']);assert.equal(installed.status,0,installed.stderr);assert.equal(outcome(installed).status,'installed');
 assert.equal(outcome(installed).hook,f.hook);assert(fs.existsSync(f.hook));
 const repeated=f.guard(wt,['--branch',f.branch,'--apply']);assert.equal(repeated.status,0,repeated.stderr);assert.equal(outcome(repeated).status,'already-installed');
 const head=f.git(f.repo,'rev-parse','HEAD');f.stage(f.repo,'protected change');
 const blocked=f.raw(f.repo,'commit','-qm','direct commit');assert.notEqual(blocked.status,0);assert.match(blocked.stderr,/ASC:/);assert.equal(f.git(f.repo,'rev-parse','HEAD'),head);assert.equal(f.git(f.repo,'diff','--cached','--name-only'),'file.txt');
 const featureHead=f.git(wt,'rev-parse','HEAD');f.stage(wt,'feature change');f.git(wt,'commit','-qm','feature commit');assert.notEqual(f.git(wt,'rev-parse','HEAD'),featureHead);
 assert.equal(f.raw(f.repo,'config','--get','core.hooksPath').status,1,'no Git hook configuration changes');
});

test('git-commit-guard: preserves an existing hook including its contents and mode',t=>{
 const f=fixture(t),content='#!/bin/sh\nprintf "%s\\n" "existing user hook" >&2\nexit 1\n';
 fs.writeFileSync(f.hook,content,{mode:0o755});fs.chmodSync(f.hook,0o755);const mode=fs.statSync(f.hook).mode;
 for(const args of [['--branch',f.branch],['--branch',f.branch,'--apply']]){
  const r=f.guard(f.repo,args);assert.equal(r.status,2,r.stderr);assert.equal(outcome(r).status,'conflict');
  assert.equal(fs.readFileSync(f.hook,'utf8'),content);assert.equal(fs.statSync(f.hook).mode,mode);
 }
 f.stage(f.repo,'existing hook still works');const result=f.raw(f.repo,'commit','-qm','ordinary commit');assert.notEqual(result.status,0);assert.match(result.stderr,/existing user hook/);
});

test('git-commit-guard: preserves a custom hooksPath, including a configured path supplied by the caller',t=>{
 const f=fixture(t),custom=path.join(f.root,'custom-hooks');fs.mkdirSync(custom);const hook=path.join(custom,'pre-commit'),content='# existing managed hook\n';fs.writeFileSync(hook,content);
 const args=['--branch',f.branch,'--apply'];
 f.git(f.repo,'config','core.hooksPath',custom);
 const configured=f.guard(f.repo,args);assert.equal(configured.status,2,configured.stderr);assert.equal(outcome(configured).status,'conflict');
 assert.equal(f.git(f.repo,'config','--get','core.hooksPath'),custom);assert(!fs.existsSync(f.hook));assert.equal(fs.readFileSync(hook,'utf8'),content);
 f.git(f.repo,'config','--unset','core.hooksPath');
 const caller=f.guard(f.repo,args,{GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.hooksPath',GIT_CONFIG_VALUE_0:custom});assert.equal(caller.status,2,caller.stderr);assert.equal(outcome(caller).status,'conflict');assert(!fs.existsSync(f.hook));assert.equal(fs.readFileSync(hook,'utf8'),content);
});

test('git-commit-guard: detects a worktree-specific custom hook path on the protected branch',t=>{
 const f=fixture(t),wt=path.join(f.root,'feature'),custom=path.join(f.root,'primary-hooks');
 fs.mkdirSync(custom);f.git(f.repo,'config','extensions.worktreeConfig','true');f.git(f.repo,'worktree','add','-qb','fix/2-guard',wt);
 f.git(f.repo,'config','--worktree','core.hooksPath',custom);
 assert.equal(f.raw(wt,'config','--get','core.hooksPath').status,1);
 const r=f.guard(wt,['--branch',f.branch,'--apply']);assert.equal(r.status,2,r.stderr);assert.equal(outcome(r).status,'conflict');
 assert(!fs.existsSync(f.hook));assert.equal(f.git(f.repo,'config','--worktree','--get','core.hooksPath'),custom);
});

test('git-commit-guard: refuses to replace an existing link and leaves its target intact',{skip:process.platform==='win32'},t=>{
 const f=fixture(t),target=path.join(f.root,'existing-hook');fs.writeFileSync(target,'existing hook');fs.symlinkSync(target,f.hook);
 const r=f.guard(f.repo,['--branch',f.branch,'--apply']);assert.equal(r.status,2,r.stderr);assert.equal(outcome(r).status,'conflict');assert.equal(fs.readlinkSync(f.hook),target);assert.equal(fs.readFileSync(target,'utf8'),'existing hook');
});

test('git-commit-guard: validates the chosen branch, with a literal branch name in the installed hook',t=>{
 const f=fixture(t,"release/owner's");
 for(const branch of ['','not-present','bad branch','refs/heads/main']){
  const r=f.guard(f.repo,['--branch',branch,'--apply']);assert.notEqual(r.status,0);assert(!fs.existsSync(f.hook));
 }
 const installed=f.guard(f.repo,['--branch',f.branch,'--apply']);assert.equal(installed.status,0,installed.stderr);
 const head=f.git(f.repo,'rev-parse','HEAD');f.stage(f.repo,'ordinary change');const blocked=f.raw(f.repo,'commit','-qm','direct commit');assert.notEqual(blocked.status,0);assert.match(blocked.stderr,/ASC:/);assert.equal(f.git(f.repo,'rev-parse','HEAD'),head);
});
