// #2438: bench/run.mjs names its work area on stderr when it starts ("作業領域: <path>") and leaves it to the caller,
// which reads that line after the run and removes the area. One definition of the reading and of the checks that keep
// any other path from being removed: the name is the one mkdtemp gives (asc-bench- and 6 characters).
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
export const workRootOf=stderr=>/作業領域: (.+)/.exec(String(stderr??''))?.[1]?.trim()??null;
export function removeWorkRoot(root){
 if(root&&/^asc-bench-[A-Za-z0-9]{6}$/.test(path.basename(root)))fs.rmSync(root,{recursive:true,force:true});
}
/** For spawnBounded's stopped(): a run stopped at the bound for a stuck run fails before the caller reads the line. The
 * line ends at a newline, so a work area under a temporary directory whose path holds one would be read cut short and
 * name another directory: then nothing is removed. */
export function removeStoppedWorkRoot(child,options={}){
 if([options.env?.TMPDIR,os.tmpdir()].some(dir=>String(dir??'').includes('\n')))return;
 removeWorkRoot(workRootOf(child.stderr));
}
