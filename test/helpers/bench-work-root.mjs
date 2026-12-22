// #2438: bench/run.mjs names its work area on stderr when it starts ("作業領域: <path>") and leaves it to the caller,
// which reads that line after the run. A run stopped at the bound for a stuck run fails before the caller reads it, so
// spawnBounded's stopped() removes it here; the name check keeps any other path from being removed.
import fs from 'node:fs';import path from 'node:path';
export const workRootOf=stderr=>/作業領域: (.+)/.exec(String(stderr??''))?.[1]?.trim()??null;
export function removeStoppedWorkRoot(child){
 const root=workRootOf(child.stderr);
 if(root&&path.basename(root).startsWith('asc-bench-'))fs.rmSync(root,{recursive:true,force:true});
}
