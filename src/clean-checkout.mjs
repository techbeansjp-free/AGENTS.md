// A clean checkout of one commit in a new directory: a new repository that borrows the source's objects, with no linked
// worktree registration, shared index, inherited checkout hooks or local replacement refs. All refs and files created
// here belong to the disposable checkout. local-check runs the test in one; review-run makes the base's code graph in one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {GIT_NULL_DEVICE,LOCAL_GIT_TIMEOUT_MILLISECONDS,gitFailureMessage,gitPathOutput} from './source-limits.mjs';

/** Git with no system or global configuration, no hooks and no replacement objects. Throws `<label>: git <cmd> failed`. */
export function isolatedGit(label,cwd,...args){
 const env={PATH:process.env.PATH,TMPDIR:os.tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:GIT_NULL_DEVICE,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:''};
 if(process.platform==='win32')env.SystemRoot=process.env.SystemRoot;
 const p=spawnSync('git',['-c',`core.hooksPath=${GIT_NULL_DEVICE}`,...args],{cwd,env,encoding:'utf8',timeout:LOCAL_GIT_TIMEOUT_MILLISECONDS});
 if(p.error||p.status!==0)throw Error(gitFailureMessage(`${label}: git ${args[0]} failed`,p));
 return gitPathOutput(p.stdout);
}

/** Checks out `head` (a full SHA reachable in worktree's repository) cleanly into dir, an empty directory. Throws otherwise. */
export function cleanCheckout(worktree,dir,head,label='clean-checkout'){
 const git=(cwd,...args)=>isolatedGit(label,cwd,...args);
 const objects=git(worktree,'rev-parse','--path-format=absolute','--git-path','objects');
 if(!path.isAbsolute(objects)||/[\r\n]/.test(objects))throw Error('Invalid Git object directory');
 git(dir,'init','--quiet','--template=');
 fs.writeFileSync(path.join(dir,'.git/objects/info/alternates'),objects+'\n',{flag:'wx'});
 git(dir,'checkout','--quiet','--detach',head);
 if(git(dir,'rev-parse','HEAD')!==head||git(dir,'status','--porcelain','--ignored','--untracked-files=all'))
  throw Error('Could not check out a clean PR HEAD');
}
