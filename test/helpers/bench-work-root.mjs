// #2438: bench/run.mjs names its work area on stderr when it starts ("作業領域: <path>") and leaves it to the caller,
// which reads that line after the run and removes the area. One definition of the reading and of the name check that
// keeps any other path from being removed.
import fs from 'node:fs';import path from 'node:path';
export const workRootOf=stderr=>/作業領域: (.+)/.exec(String(stderr??''))?.[1]?.trim()??null;
export function removeWorkRoot(root){
 if(root&&path.basename(root).startsWith('asc-bench-'))fs.rmSync(root,{recursive:true,force:true});
}
/** For spawnBounded's stopped(): a run stopped at the bound for a stuck run fails before the caller reads the line. */
export const removeStoppedWorkRoot=child=>removeWorkRoot(workRootOf(child.stderr));
