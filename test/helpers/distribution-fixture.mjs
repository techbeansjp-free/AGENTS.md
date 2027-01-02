// #2843: releases and projects for the distribution match, built from this repository. A release here is a tarball of a
// small package (a few distributed files, so project-assets stays quick) and its SHA256SUMS line; a project is a Git
// repository with a linked worktree (project-assets refuses a main checkout) where the base release is applied.
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {tempDir} from './temp-dir.mjs';
import {projectAssets} from '../../src/project-assets.mjs';
import {directGit} from './direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), for every test file that uses this fixture.
directGit();
export const REPO_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const SMALL=['package.json','skills/asc/SKILL.md','skills/README.md','v05/USAGE.md','v05/MIGRATION_PLAN.md','v05/GOAL_EXECUTION.md','v05/OWNER_APPROVAL.md','README.md'];
const IDENTITY={GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.com',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.com'};
export function git(cwd,...args){
 const r=spawnSync('git',args,{cwd,encoding:'utf8',env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/.test(k))),...IDENTITY}});
 if(r.status!==0)throw Error(`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();
}
/** A package directory of `version`; `extra` replaces the bytes of distributed files (a release that changes them). */
export function makePackage(version,dir,{extra={}}={}){
 const root=path.join(dir,'package');
 for(const f of [...SMALL,'src/project-launcher.mjs']){const t=path.join(root,f);fs.mkdirSync(path.dirname(t),{recursive:true});fs.copyFileSync(path.join(REPO_ROOT,f),t);}
 fs.writeFileSync(path.join(root,'src/runtime-files.json'),JSON.stringify(SMALL));
 for(const [f,text] of Object.entries(extra))fs.writeFileSync(path.join(root,f),text);
 const pkg=JSON.parse(fs.readFileSync(path.join(REPO_ROOT,'package.json'),'utf8'));pkg.version=version;
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify(pkg,null,2)+'\n');
 return root;
}
/** {tarball, sums} of an official-looking release of `version`, as the fetch of src/distribution-match.mjs returns them. */
export function makeRelease(version,dir,options){
 const work=tempDir('asc-dm-release-',dir);makePackage(version,work,options);
 const asset=`agent-skill-chain-${version}.tgz`,r=spawnSync('tar',['-czf',asset,'package'],{cwd:work});
 if(r.status!==0)throw Error('tar failed');
 const tarball=fs.readFileSync(path.join(work,asset));
 return {tarball,sums:`${createHash('sha256').update(tarball).digest('hex')}  ${asset}\n`};
}
/** A project whose branch `main` has `from` applied (Claude Code registered); returns {root, wt, base}. */
export function makeProject(from,dir,options={}){
 const root=path.join(dir,'repo');fs.mkdirSync(root);git(root,'init','-q','-b','main');
 fs.writeFileSync(path.join(root,'README.md'),'project\n');git(root,'add','-A');git(root,'commit','-qm','init');git(root,'remote','add','origin','https://github.com/o/r.git');
 const wt=path.join(dir,'wt');git(root,'worktree','add','-q','-b','work',wt);
 projectAssets(wt,{apply:true,registerClaudeSkill:true,packageRoot:makePackage(from,tempDir('asc-dm-pkg-',dir),options)});
 git(wt,'add','-A');git(wt,'commit','-qm','base');
 const base=git(wt,'rev-parse','HEAD');git(root,'update-ref','refs/heads/main',base);
 return {root,wt,base};
}
/** Apply `to` in the worktree, let `change` edit it, and commit; returns the HEAD. */
export function update(project,to,dir,{options={},change=()=>{}}={}){
 projectAssets(project.wt,{apply:true,packageRoot:makePackage(to,tempDir('asc-dm-pkg-',dir),options)});
 change(project.wt);git(project.wt,'add','-A');git(project.wt,'commit','-qm',`asc ${to}`,'--allow-empty');
 return git(project.wt,'rev-parse','HEAD');
}
