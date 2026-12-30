/** #2807: Node's module compile cache for the hooks that run in the project launcher's own process (the PreToolUse hook
 * runs on every Bash and edit call). The launcher calls it before it imports the hook's module, so the hook's modules are
 * read from V8's code cache instead of being compiled again on every call (about half of the import time on Node 24).
 * It changes no decision: Node checks each entry against the module's source and compiles again when it differs.
 * The cache is code Node loads, so it is kept where the hook's own state is (the OS temp directory, one directory per
 * user) and used only when that directory is this user's own, not a link and not writable by others; else nothing is
 * enabled. A Node without module.enableCompileCache (before 22.1), NODE_DISABLE_COMPILE_CACHE, or a cache the person
 * already chose (NODE_COMPILE_CACHE) is left as it is. It never throws: a failure only leaves the cache off. */
import fs from 'node:fs';
import module from 'node:module';
import os from 'node:os';
import path from 'node:path';

const uid=()=>typeof process.getuid==='function'?process.getuid():null;
export const defaultCompileCacheDir=()=>path.join(os.tmpdir(),`asc-compile-cache-${uid()??'user'}`);
// Whether dir may hold the cache: made 0700 when absent; a directory (not a link) of this user that others cannot write.
export function ownCacheDir(dir){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink())return false;
 if(process.platform==='win32')return true;
 return (uid()===null||st.uid===uid())&&(st.mode&0o022)===0;
}
/** 'enabled' | 'already' | 'unsupported' | 'skipped' (the environment chose) | 'unsafe' | 'failed' */
export function enableHookCompileCache({dir=defaultCompileCacheDir(),env=process.env,enable=module.enableCompileCache}={}){
 try{
  if(typeof enable!=='function')return 'unsupported';
  if(env.NODE_DISABLE_COMPILE_CACHE||env.NODE_COMPILE_CACHE)return 'skipped';
  if(!ownCacheDir(dir))return 'unsafe';
  const r=enable(dir),s=module.constants?.compileCacheStatus;
  return r?.status===s?.ENABLED?'enabled':r?.status===s?.ALREADY_ENABLED?'already':'failed';
 }catch{return 'failed';}
}
