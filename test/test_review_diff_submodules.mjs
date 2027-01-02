// #2864: the diffs that give or decide the change under review show a submodule's change whatever the repository's
// diff.ignoreSubmodules or submodule.<name>.ignore (.gitmodules) says, as the official-release match of #2843 does.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {reviewDiff,remediationScope} from '../src/host-session.mjs';
import {localFiles,riskGate,mergePushPaths,changesTests} from '../src/risk-check.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const git=(cwd,...args)=>{const r=spawnSync('git',args,{cwd,encoding:'utf8'});assert.equal(r.status,0,`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();};
const MODULE='vendor/lib',OLD='1'.repeat(40),NEW='2'.repeat(40),THIRD='3'.repeat(40);
// Each setting that made Git drop the submodule from a diff before #2864 (both measured with Git 2.50).
const SETTINGS={
 'diff.ignoreSubmodules=all':repo=>git(repo,'config','diff.ignoreSubmodules','all'),
 'submodule.<name>.ignore=all in .gitmodules':repo=>{fs.writeFileSync(path.join(repo,'.gitmodules'),`[submodule "lib"]\n\tpath = ${MODULE}\n\turl = ./lib\n\tignore = all\n`);git(repo,'add','.gitmodules');git(repo,'commit','-qm','gitmodules');},
};
// A repository whose base has the gitlink at OLD and whose branch `feature` moves it to NEW. The gitlink is written into
// the index (no clone); an empty directory keeps it in the working tree as a submodule that is not checked out.
function fixture(setting){
 const repo=tempDir('asc-review-submodule-');
 git(repo,'init','-q','-b','main');git(repo,'config','user.email','t@example.com');git(repo,'config','user.name','t');
 fs.writeFileSync(path.join(repo,'a.txt'),'a\n');fs.mkdirSync(path.join(repo,MODULE),{recursive:true});
 git(repo,'add','a.txt');git(repo,'update-index','--add','--cacheinfo',`160000,${OLD},${MODULE}`);git(repo,'commit','-qm','base');
 SETTINGS[setting](repo);
 git(repo,'switch','-q','-c','feature');
 git(repo,'update-index','--cacheinfo',`160000,${NEW},${MODULE}`);git(repo,'commit','-qm','move the submodule');
 // Without the option on the command line the setting hides the change, so each test below fails without #2864.
 assert.equal(git(repo,'diff','--name-only','main','HEAD'),'',`${setting} hides the submodule from a plain git diff`);
 return {repo,head:git(repo,'rev-parse','HEAD')};
}

for(const setting of Object.keys(SETTINGS)){
 test(`#2864 the review diff, a --diff-path part and the uncommitted part include a submodule change under ${setting}`,()=>{
  const {repo,head}=fixture(setting);
  const whole=reviewDiff({targetDirectory:repo,targetHead:head,base:'main'});
  assert.deepEqual(whole.record.coveredPathList,[MODULE]);assert.equal(whole.record.changedPaths,1);
  assert.match(whole.text,new RegExp(`-Subproject commit ${OLD}\\n\\+Subproject commit ${NEW}`));
  const part=reviewDiff({targetDirectory:repo,targetHead:head,base:'main',paths:[MODULE]});
  assert.deepEqual(part.record.coveredPathList,[MODULE]);assert.match(part.text,new RegExp(`\\+Subproject commit ${NEW}`));
  // A gitlink staged and not committed is in the uncommitted part.
  git(repo,'update-index','--cacheinfo',`160000,${THIRD},${MODULE}`);
  const staged=reviewDiff({targetDirectory:repo,targetHead:head,base:'main'});
  assert.match(staged.text.slice(staged.text.indexOf('### uncommitted')),new RegExp(`\\+Subproject commit ${THIRD}`));
 });
 test(`#2864 risk-check reads a submodule change as one under ${setting}, so it is not a light change`,()=>{
  const {repo}=fixture(setting);
  const files=localFiles(repo,'main');
  assert.deepEqual(files.map(f=>[f.path,f.submodule]),[[MODULE,true]]);
  assert.match(riskGate(files,null).reasons.join('\n'),/submodule/);
  assert.deepEqual(mergePushPaths(repo,'main'),[MODULE]);
  assert.equal(changesTests(repo,'main','HEAD'),false);
 });
 test(`#2864 a re-check after a base merge keeps a submodule change in its paths under ${setting}`,()=>{
  const {repo,head:previous}=fixture(setting);
  git(repo,'update-index','--cacheinfo',`160000,${THIRD},${MODULE}`);git(repo,'commit','-qm','move it again');
  git(repo,'switch','-q','main');fs.writeFileSync(path.join(repo,'b.txt'),'b\n');git(repo,'add','b.txt');git(repo,'commit','-qm','base change');
  git(repo,'switch','-q','feature');git(repo,'merge','-q','--no-edit','main');
  const scope=remediationScope({targetDirectory:repo,targetHead:git(repo,'rev-parse','HEAD'),previousHead:previous,base:'main'});
  assert.ok(scope.merges>0,'the range has a merge');
  assert.deepEqual(scope.paths,[`:(literal)${MODULE}`]);
 });
}
