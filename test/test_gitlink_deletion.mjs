// #2864 (review M4): a base that has a gitlink and a candidate that deletes it. The Controller reads only the candidate's
// tree (blobs()), which no longer has the gitlink, so the candidate passes that refusal and reaches the diffs. Under
// diff.ignoreSubmodules=all or .gitmodules submodule.<name>.ignore=all a plain git diff hides the deletion; each diff below
// shows it because it passes DIFF_SUBMODULES. The .gitmodules entry stays in the candidate, so that setting still holds
// where the diff runs (deleting it too would remove the setting and the test would prove nothing).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {Controller,hash} from '../src/controller.mjs';
import {reviewDiffBytes} from '../src/workflow.mjs';
import {runGoal} from '../src/goal-run.mjs';
import {verifyWorktree} from '../src/worktree-execution.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const MODULE='vendor/lib',OID='1'.repeat(40);
const GITMODULES=`[submodule "lib"]\n\tpath = ${MODULE}\n\turl = ./lib\n\tignore = all\n`;
const SETTINGS=['diff.ignoreSubmodules=all','submodule.<name>.ignore=all in .gitmodules'];
const gitIn=cwd=>(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe'}).trim();

// A repository whose base commit has code.txt ('before') and the gitlink, under `setting`. Returns its git and base.
function baseWithGitlink(t,setting,prefix){
 const root=tempDir(prefix);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=gitIn(root);
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(root,'code.txt'),'before');fs.mkdirSync(path.join(root,MODULE),{recursive:true});
 if(setting===SETTINGS[0])git('config','diff.ignoreSubmodules','all');
 else fs.writeFileSync(path.join(root,'.gitmodules'),GITMODULES);
 git('add','.');git('update-index','--add','--cacheinfo',`160000,${OID},${MODULE}`);git('commit','-qm','base with a submodule');
 return {root,git,base:git('rev-parse','HEAD')};
}
// In `cwd`: delete the gitlink from the index, change code.txt, and commit; then check that the setting hides the deletion.
function deleteGitlink(git,cwd,base,setting){
 git('rm','-q','--cached',MODULE);fs.writeFileSync(path.join(cwd,'code.txt'),'after');git('add','code.txt');git('commit','-qm','candidate deletes the submodule');
 assert.equal(git('diff','--name-only',base,'HEAD'),'code.txt',`${setting}: a plain git diff hides the deleted submodule`);
 assert.equal(git('status','--porcelain'),'',`${setting}: the candidate is committed and clean`);
}
const contract=allowedPaths=>({intent:'Change before to after',criteria:['Exact after'],allowedPaths,
 testArgv:['/bin/sh','-c','test "$(cat code.txt)" = after'],riskTestArgv:[],requiredChecks:['check'],
 policyRevision:'owner-v1',unresolved:[],risks:[],design:'',requiresDesign:false});

for(const setting of SETTINGS){
 test(`#2864 the Controller refuses a candidate that deletes a submodule outside allowedPaths under ${setting}`,t=>{
  const {root,git,base}=baseWithGitlink(t,setting,'asc-gitlink-controller-');
  deleteGitlink(git,root,base,setting);
  const c=new Controller({repo:root,base,contract:contract(['code.txt']),implementer:'implementation'});
  assert.throws(()=>c.target(),/Empty or unauthorized change/);
 });
 test(`#2864 the Controller's diff hash and .asc-review.diff show a submodule deleted within allowedPaths under ${setting}`,t=>{
  const {root,git,base}=baseWithGitlink(t,setting,'asc-gitlink-review-diff-');
  deleteGitlink(git,root,base,setting);
  const c=new Controller({repo:root,base,contract:contract(['code.txt',MODULE]),implementer:'implementation'});
  const target=c.target(),diff=reviewDiffBytes(c,target.head).toString('utf8');
  assert.match(diff,new RegExp(`diff --git a/${MODULE} b/${MODULE}\\ndeleted file mode 160000[\\s\\S]*-Subproject commit ${OID}`));
  assert.equal(target.empty,false);
  const plain=execFileSync('git',['diff','--no-ext-diff','--no-textconv','--binary',base,target.head],{cwd:root});
  assert.doesNotMatch(plain.toString('utf8'),/Subproject commit/,'the plain diff hides the deletion');
  const full=execFileSync('git',['diff','--no-ext-diff','--no-textconv','--ignore-submodules=untracked','--binary',base,target.head],{cwd:root});
  assert.equal(target.diff,hash(full));assert.notEqual(target.diff,hash(plain));
 });
 // goal-run's Unit diff (src/goal-run.mjs, `changed` of a Unit) starts from the integration HEAD, which the Controller
 // has read with blobs() and which therefore has no gitlink: a Unit cannot delete one. What keeps it so is the refusal
 // of a Goal whose base has a gitlink, before any Agent; this test holds that refusal under each setting.
 test(`#2864 a Goal whose base has a submodule is refused before any Agent under ${setting}, so no Unit can delete it`,async t=>{
  const {root,base}=baseWithGitlink(t,setting,'asc-gitlink-goal-');
  const goalContract=contract(['code.txt']);
  const request={repo:root,base,contract:goalContract,model:'test-double',codexExecutable:process.execPath,maxRepairs:0,
   goal:{schema:'asc-goal/v1',intent:goalContract.intent,units:[{id:'u',intent:goalContract.intent,criteria:goalContract.criteria,dependsOn:[],readPaths:[],writePaths:['code.txt'],contracts:{}}]},
   contractFiles:{},unitRequests:{u:{contract:goalContract}}};
  const provider={intent:()=>goalContract.intent,createDraft:()=>{throw Error('must not deliver');},observe:()=>{throw Error('must not observe');}};
  await assert.rejects(runGoal(request,{agent:()=>{throw Error('must not start an Agent');},provider}),/Unsupported source type at "vendor\/lib" \(mode 160000, commit\)/);
 });
 test(`#2864 worktree verification refuses a candidate that deletes a submodule outside allowedPaths under ${setting}`,t=>{
  const {root,git,base}=baseWithGitlink(t,setting,'asc-gitlink-worktree-');
  const work=path.join(path.dirname(root),`${path.basename(root)}-work`);t.after(()=>fs.rmSync(work,{recursive:true,force:true}));
  git('worktree','add','-qb','feature',work);
  const wgit=gitIn(work);deleteGitlink(wgit,work,base,setting);
  const owner=path.join(path.dirname(root),`${path.basename(root)}-owner.json`);t.after(()=>fs.rmSync(owner,{force:true}));
  fs.writeFileSync(owner,JSON.stringify({intent:'Change before to after',allowedPaths:['code.txt'],commands:[[process.execPath,'-e','']]}));
  assert.throws(()=>verifyWorktree(work,base,owner),/Changes exceed owner scope/);
 });
}
