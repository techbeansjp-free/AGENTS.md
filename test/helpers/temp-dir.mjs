import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
// Create a new temporary directory and return its real path. On macOS os.tmpdir() is under /var, a symlink to
// /private/var, and product code compares canonical paths. Tests create temporary directories only through this
// helper; test_temp_dir.mjs rejects direct mkdtempSync calls. `parent` selects another base, such as a shared /var/tmp.
export function tempDir(prefix,parent=os.tmpdir()){return fs.realpathSync(fs.mkdtempSync(path.join(parent,prefix)));}
// Runs fn(dir) with os.tmpdir() set to dir, a new temporary directory (removed afterwards), and restores it. A test that
// asserts what the code under test leaves in the temporary directory looks only there: other tests on the machine, in
// parallel, have their own. Child processes started meanwhile inherit it.
const TMP_NAMES=['TMPDIR','TMP','TEMP'];
export async function withOwnTmp(fn){
 const dir=tempDir('asc-own-tmp-'),saved=TMP_NAMES.map(name=>[name,process.env[name]]);
 for(const name of TMP_NAMES)process.env[name]=dir;
 try{return await fn(dir);}
 finally{
  for(const [name,value] of saved)if(value===undefined)delete process.env[name];else process.env[name]=value;
  fs.rmSync(dir,{recursive:true,force:true});
 }
}
