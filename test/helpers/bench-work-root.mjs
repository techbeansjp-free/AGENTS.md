// #2438: bench/run.mjs names its work area on stderr when it starts ("作業領域: <path>") and leaves it to the caller,
// which reads that line after the run and removes the area. One definition of the reading and of the checks that keep
// any other path from being removed: the name is the one mkdtemp gives (asc-bench- and 6 characters).
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {benchRootParent,darwinUserTempDir} from '../../bench/lib.mjs';
// The path is the whole rest of the line, up to the newline run.mjs writes: a path that holds a character the pattern
// takes as a line end (CR, U+2028, U+2029) is not read at all, rather than read cut short (CodeRabbit on #2440).
export const workRootOf=stderr=>/作業領域: (.+)\n/.exec(String(stderr??''))?.[1]??null;
export function removeWorkRoot(root){
 if(root&&/^asc-bench-[A-Za-z0-9]{6}$/.test(path.basename(root)))fs.rmSync(root,{recursive:true,force:true});
}
const LINE_END=/[\r\n\u2028\u2029]/;
// os.tmpdir() as the child computes it from its environment (TMPDIR, TMP, TEMP, ...), read with that environment set.
function childTmpdir(env){
 const names=['TMPDIR','TMP','TEMP'],saved=names.map(n=>process.env[n]);
 try{for(const n of names){if(env[n]===undefined)delete process.env[n];else process.env[n]=env[n];}return os.tmpdir();}
 finally{names.forEach((n,i)=>{if(saved[i]===undefined)delete process.env[n];else process.env[n]=saved[i];});}
}
/** The work area a run of bench/run.mjs with these spawn options named on `stderr`, or null when the line may not name
 * it whole. The line ends at a newline, so a path holding one would be read cut short and name another directory:
 * the area is taken only when it lies directly in the directory run.mjs puts it in (benchRootParent of the child's
 * temporary directory, also when it is moved out of the Claude Code one) and that directory holds no line end. */
export function runWorkRootOf(child,options={}){
 const root=workRootOf(child?.stderr);
 if(!root)return null;
 let parent;
 try{parent=benchRootParent(childTmpdir(options.env??process.env),[darwinUserTempDir(),'/tmp']).dir;}catch{return null;}
 if(!parent||LINE_END.test(parent)||path.resolve(path.dirname(root))!==path.resolve(parent))return null;
 return root;
}
/** For spawnBounded's stopped(): a run stopped at the bound for a stuck run fails before the caller reads the line. */
export function removeStoppedWorkRoot(child,options={}){
 removeWorkRoot(runWorkRootOf(child,options));
}
