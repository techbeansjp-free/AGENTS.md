/** #2326: opt-in, repository-local Git pre-commit protection for the selected default branch. */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {shellArg} from './guidance-section.mjs';
import {parseWorktreeList} from './post-merge-check.mjs';
import {gitFailureMessage,gitPathOutput,LOCAL_GIT_TIMEOUT_MILLISECONDS} from './source-limits.mjs';

// The named repository is explicit. Drop inherited locator variables but retain user/system Git config settings.
const git=(repo,args)=>spawnSync('git',['-C',repo,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:LOCAL_GIT_TIMEOUT_MILLISECONDS,
 env:Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('GIT_')||/^GIT_CONFIG(?:_|$)/i.test(key)))});
function readGit(repo,args,label){
 const r=git(repo,args);
 if(r.error||r.status!==0)throw Error(gitFailureMessage(label,r));
 return gitPathOutput(r.stdout);
}

// Git invokes a native hook in the actual checkout with its Git environment. Use that context, with no package or
// Host dependency at commit time. The selected ref is one literal POSIX shell argument, also on Git for Windows.
function hookSource(ref){
 return `#!/bin/sh
# ASC git-commit-guard/v1
ref=$(git symbolic-ref -q HEAD)
status=$?
if [ "$status" -eq 1 ]; then exit 0; fi
if [ "$status" -ne 0 ]; then
  printf '%s\\n' 'ASC: Git branchを確認できないためcommitしません。' >&2
  exit 1
fi
if [ "$ref" = ${shellArg(ref,'linux')} ]; then
  printf '%s\\n' 'ASC: 保護した既定branchには直接commitしません。専用worktreeの作業branchで実行してください。' >&2
  exit 1
fi
exit 0
`;
}

/** Preview by default. Apply creates only a new native hook at the repository's default hooks path. */
export function gitCommitGuard(repo,{branch,apply=false}){
 const directory=fs.realpathSync(path.resolve(repo));
 if(readGit(directory,['rev-parse','--is-inside-work-tree'],'Git worktree could not be checked')!=='true')throw Error('Gitの作業treeを指定してください。');
 if(typeof branch!=='string'||!branch||branch.startsWith('refs/'))throw Error('保護する既定branchの短い名前を --branch で指定してください。');
 const ref=`refs/heads/${branch}`;
 readGit(directory,['check-ref-format',ref],'Invalid branch name');
 readGit(directory,['show-ref','--verify',ref],'Selected local branch could not be verified');
 const common=fs.realpathSync(readGit(directory,['rev-parse','--path-format=absolute','--git-common-dir'],'Git common directory could not be checked'));
 const hooks=path.join(common,'hooks'),file=path.join(hooks,'pre-commit'),base={schema:'asc-git-commit-guard/v1',branch,hook:file};
 const conflict=reason=>({...base,passed:false,status:'conflict',reason});
 // A linked worktree can have its own config, or conditional includes. Check the effective hook path in every
 // registered non-bare checkout before claiming coverage of the repository's ordinary commits.
 const worktrees=parseWorktreeList(readGit(directory,['worktree','list','--porcelain','-z'],'Git worktrees could not be checked')).filter(w=>!w.bare);
 if(!worktrees.length)return conflict('Gitの作業treeを確認できません。');
 for(const worktree of worktrees){
  const checkout=worktree.path;
  if(!path.isAbsolute(checkout))return conflict('worktreeの絶対pathを確認できません。');
  try{
   if(fs.realpathSync(readGit(checkout,['rev-parse','--path-format=absolute','--git-common-dir'],'Git common directory could not be checked'))!==common)return conflict('worktreeが同じGit管理directoryを指していません。');
   const config=git(checkout,['config','--get','core.hooksPath']);
   if(config.error||![0,1].includes(config.status))return conflict('worktreeのhook設定を確認できません。');
   if(config.status===0)return conflict('worktreeにcore.hooksPathが設定されています。既存の設定・hookは変更しません。');
   const gitHook=readGit(checkout,['rev-parse','--path-format=absolute','--git-path','hooks/pre-commit'],'Git hook path could not be checked');
   if(path.relative(file,path.resolve(gitHook))!=='')return conflict('Gitの標準hook pathと一致しません。既存設定を確認してください。');
  }catch{return conflict('登録済みworktreeのhook設定を確認できません。');}
 }
 const hooksStat=fs.lstatSync(hooks,{throwIfNoEntry:false});
 if(hooksStat&&(!hooksStat.isDirectory()||fs.realpathSync(hooks)!==hooks))return conflict('hooks directoryが標準のdirectoryではありません。');
 const source=hookSource(ref),bytes=Buffer.from(source),existing=fs.lstatSync(file,{throwIfNoEntry:false});
 if(existing){
  if(existing.isFile()&&existing.size===bytes.length&&(process.platform==='win32'||Boolean(existing.mode&0o100))&&fs.readFileSync(file).equals(bytes))return {...base,passed:true,status:'already-installed'};
  return conflict('既存のpre-commitがあるため変更しません。');
 }
 if(!apply)return {...base,passed:true,status:'planned'};
 if(!hooksStat){try{fs.mkdirSync(hooks);}catch(error){if(error.code!=='EEXIST')throw error;}}
 if(!fs.lstatSync(hooks).isDirectory()||fs.realpathSync(hooks)!==hooks)return conflict('hooks directoryが変更されたため設置しません。');
 // Write the full executable before atomically publishing the link. A racing install or user hook wins unchanged.
 const temp=fs.mkdtempSync(path.join(hooks,'.asc-commit-guard-')),candidate=path.join(temp,'pre-commit');
 try{
  fs.writeFileSync(candidate,bytes,{flag:'wx',mode:0o755});
  if(process.platform!=='win32'&&!(fs.statSync(candidate).mode&0o100))throw Error('hookに実行権限を付けられません。');
  if(fs.realpathSync(hooks)!==hooks)return conflict('hooks directoryが変更されたため設置しません。');
  try{fs.linkSync(candidate,file);}catch(error){if(error.code==='EEXIST')return conflict('既存のpre-commitがあるため変更しません。');throw error;}
  return {...base,passed:true,status:'installed'};
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
