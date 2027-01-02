/**
 * #2904: the Git runner of the migration and worktree commands (its isolated configuration and its bound), and the check of
 * a work location (assertWorkLocation). projectLocation reads the work location here, so the commands that only find the
 * project (start, the install, review-run) do not load the migration and the controller. src/migration.mjs exports
 * assertWorkLocation as before.
 */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
import {gitFailureMessage,withStdinFile,GIT_NULL_DEVICE,gitPathOutput} from './source-limits.mjs';
function demand(ok,message){if(!ok)throw Error(message);}
/* Bound of one Git child, longer than LOCAL_GIT_TIMEOUT_MILLISECONDS mainly for whole-repository clone --no-local and for
   streaming one blob larger than SOURCE_BATCH_BYTES through cat-file. The value predates the shared bound and is kept
   until a measurement justifies a change (#1688). */
export const MIGRATION_GIT_TIMEOUT_MILLISECONDS=120000;
export function git(root,...args){return gitOutput(root,args);}
export function gitPath(root,...args){return fs.realpathSync.native(gitPathOutput(git(root,...args)));}
export function gitOutput(root,args,output='pipe',input,config={}){
 const p=gitRun(root,args,output,input,config);
 if(p.error||p.status!==0)throw Error(gitFailureMessage('Migration Git operation failed',p,MIGRATION_GIT_TIMEOUT_MILLISECONDS));return p.stdout;
}
export function gitRun(root,args,output='pipe',input,config={}){
 // Config given through the environment, so that a key with any subsection (even one with '=') stays one key.
 const entries=Object.entries(config),configEnv=entries.length?Object.fromEntries([['GIT_CONFIG_COUNT',String(entries.length)],
  ...entries.flatMap(([key,value],i)=>[[`GIT_CONFIG_KEY_${i}`,key],[`GIT_CONFIG_VALUE_${i}`,value]])]):{};
 return withStdinFile(input,stdin=>spawnSync('git',['-c','core.fsmonitor=false','-c',`core.hooksPath=${GIT_NULL_DEVICE}`,'-c','uploadpack.packObjectsHook=',
 '-c','core.alternateRefsCommand=','-c','protocol.allow=never','-c','protocol.file.allow=always',...args],
 {cwd:root,stdio:[stdin,output,'pipe'],env:{PATH:process.env.PATH,HOME:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',...configEnv},timeout:MIGRATION_GIT_TIMEOUT_MILLISECONDS,maxBuffer:16*1024*1024}));
}
/** Git identifies the work location; no reservation or claim of exclusivity. */
export function assertWorkLocation(directory,mode='worktree'){
 demand(['worktree','isolated-clone'].includes(mode),'Unknown workspace mode');
 const root=fs.realpathSync.native(directory);
 demand(gitPath(root,'rev-parse','--show-toplevel')===root,'Repository root required');
 const metadata=gitPath(root,'rev-parse','--absolute-git-dir');
 const common=gitPath(root,'rev-parse','--path-format=absolute','--git-common-dir');
 if(mode==='worktree')demand(metadata!==common,'Use a dedicated Git worktree, or explicitly select isolated-clone');
 else demand(metadata===common&&metadata===fs.realpathSync.native(path.join(root,'.git'))&&fs.lstatSync(metadata).isDirectory(),'Independent clone required');
 return {repo:root,mode};
}
