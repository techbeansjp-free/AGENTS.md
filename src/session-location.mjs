/**
 * Where a host session runs: the checkout under review and its primary checkout (sessionLocation, read with Git
 * isolated from inherited overrides), and the Claude Code configuration directory. host-session and the readers of
 * its records (review-record, session-request) share it, below all of them.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {gitPathOutput,ISOLATED_GIT_ARGS,isolatedGitEnv,readGitOnce} from './source-limits.mjs';

/**
 * Git without inherited routing/config overrides, hooks, global or system attributes, or the user's home (as in
 * project-assets). Repository-local configuration and .gitattributes still apply, so a clean filter of the target
 * repository can run when the working tree is diffed.
 */
export function git(cwd,args,{maxBuffer=1024*1024,codes=[0],timeout=10000,encoding='utf8'}={}){
 const result=readGitOnce(cwd,args,{isolated:true,encoding,maxBuffer},()=>spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd,env:isolatedGitEnv(),encoding,timeout,maxBuffer}));
 if(result.error?.code==='ENOBUFS')throw Object.assign(Error('Git output exceeds the buffer'),{tooLarge:true});
 if(result.error||!codes.includes(result.status))throw Error('Git command failed');
 return result.stdout;
}

/** Resolve the primary checkout (Codex listing directory) separately from the exact checkout being reviewed. */
export function sessionLocation(directory){
 const target=fs.realpathSync(directory);if(!fs.statSync(target).isDirectory())throw Error('Expected project directory');
 let gitManaged=false;
 for(let current=target;;current=path.dirname(current)){
  try{fs.lstatSync(path.join(current,'.git'));gitManaged=true;break;}catch(error){if(error.code!=='ENOENT')throw error;}
  if(fs.existsSync(path.join(current,'HEAD'))&&fs.existsSync(path.join(current,'objects')))throw Error('Bare Git repository is not a session workspace');
  if(path.dirname(current)===current)break;
 }
 if(!gitManaged)return {cwd:target,targetDirectory:target,targetHead:null,gitCommonDir:null};
 const resolve=(cwd,args)=>{try{return git(cwd,args);}catch{throw Error('Cannot resolve session repository; check the target and primary checkout');}};
 const first=resolve(target,['worktree','list','--porcelain','-z']).split('\0\0')[0].split('\0');
 if(!first[0]?.startsWith('worktree ')||first.includes('bare'))throw Error('A primary working checkout is required for session listing');
 const cwd=fs.realpathSync(first[0].slice('worktree '.length));
 const common=dir=>fs.realpathSync(gitPathOutput(resolve(dir,['rev-parse','--path-format=absolute','--git-common-dir'])));
 const gitCommonDir=common(target);
 if(common(cwd)!==gitCommonDir)throw Error('Session root and target must belong to the same repository');
 const readHead=()=>resolve(target,['rev-parse','--verify','HEAD']).trim();
 const targetHead=readHead();
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(targetHead))throw Error('Invalid target HEAD');
 return {cwd,targetDirectory:target,targetHead,readHead,gitCommonDir};
}

export function claudeConfigDirectory(){return process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude');}
