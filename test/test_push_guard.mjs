// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/**
 * git push in the hook (#2829: the hook asks for nothing, so the asks before a force push, a push to a default branch and
 * the deletion of one are gone; the exec-time shim, src/exec-shim.mjs, still refuses them: test_exec_shim.mjs). What
 * stays: a push to a work branch gets no deny; the shim's reading of a push's context (gitContext); the refusals of an irreversible deletion and an unbound merge are not hidden by a push; and the
 * replay's stub of git.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {toolDecision} from '../src/edit-context.mjs';
import {gitContext} from '../src/exec-shim.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const git=(dir,...args)=>{const r=spawnSync('git',['-C',dir,...args],{encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});assert.equal(r.status,0,`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();};
// A bare remote whose HEAD is `head`, a clone on fix/x (upstream origin/fix/x) and a clone on main.
function repos(t,{head='main'}={}){
 const root=tempDir('asc-push-guard-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const remote=path.join(root,'remote.git'),seed=path.join(root,'seed'),work=path.join(root,'work'),onMain=path.join(root,'main');
 spawnSync('git',['init','-q','--bare','-b',head,remote]);
 spawnSync('git',['init','-q','-b',head,seed]);
 for(const [k,v] of [['user.email','t@example.invalid'],['user.name','t'],['commit.gpgsign','false']])git(seed,'config',k,v);
 fs.writeFileSync(path.join(seed,'a'),'a\n');git(seed,'add','a');git(seed,'commit','-q','-m','a');
 if(head!=='main')git(seed,'branch','main');
 git(seed,'remote','add','origin',remote);git(seed,'push','-q','origin','--all');
 for(const dir of [work,onMain]){spawnSync('git',['clone','-q',remote,dir]);git(dir,'config','push.default','simple');}
 git(work,'switch','-q','-c','fix/x');git(work,'push','-q','-u','origin','fix/x');
 git(onMain,'switch','-q','main');
 return {root,remote,work,onMain};
}
const decide=(command,cwd,input={})=>toolDecision({tool_name:'Bash',cwd,tool_input:{command},...input},{env:{ASC_MERGE_GUARD:'1'}});

test('a push to a work branch, and deleting one, pass: no deny',t=>{
 const {work}=repos(t);
 for(const c of ['git push','git push -u origin fix/x','git push origin fix/x','git push origin HEAD','git push -u origin HEAD','git push --set-upstream origin fix/x',
  'git push origin fix/x:fix/y','git push --delete origin fix/old','git push origin :fix/old','git push --tags origin','git push -q origin fix/x 2>&1 | tail -1',
  'git push --no-force origin fix/x','git push origin fix/x && gh pr create --fill'])
  assert.equal(decide(c,work),null,c);
});

test('the exec-time shim reads the default branches and the current branch of a push from git',t=>{
 const {work,onMain}=repos(t,{head:'develop'});
 const ctx=(dir,words)=>gitContext(words,(globals,args)=>{const r=spawnSync('git',[...globals,...args],{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','ignore']});return {status:r.status,stdout:r.stdout};});
 assert.deepEqual([...ctx(work,['push']).defaultBranches].sort(),['develop','main','master']);
 assert.equal(ctx(work,['push']).current,'fix/x');
 assert.equal(ctx(onMain,['push']).current,'main');
 assert.throws(()=>gitContext(['push'],()=>({status:1,stdout:''})),/config --list failed/);
});

test('an irreversible deletion and an unbound merge are still denied, also after a push',t=>{
 const {work}=repos(t);
 assert.equal(decide('rm -rf /',work)?.decision,'deny');
 assert.equal(decide('gh pr merge 1 --merge',work)?.decision,'deny');
 // a push in the same command does not hide them
 assert.equal(decide('git push -u origin fix/x; rm -rf /',work)?.decision,'deny');
});

test('guard-replay stub: git config --list gives the command\'s own -c values, as git does with no configuration file',async()=>{
 const {replayGit}=await import('../scripts/guard-replay.mjs');
 const stub=replayGit(false);
 assert.deepEqual(stub('/x',['-c','remote.origin.push=HEAD:main','-cpush.default=current','-c','a.flag'],['config','-z','--list']),
  {status:0,stdout:'remote.origin.push\nHEAD:main\0push.default\ncurrent\0a.flag\0'});
 assert.equal(stub('/x',[],['symbolic-ref','HEAD']).status,1);
});
