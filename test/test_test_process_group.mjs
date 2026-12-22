// #2430: review-run's test command leads its own process group; at the limit the group gets SIGTERM and then SIGKILL,
// and none of its processes is left behind. Real processes: the boundary under test is the process group itself.
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {groupSpawnSync} from '../src/test-process-group.mjs';
const posix={skip:process.platform==='win32'};
const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}};
const node=JSON.stringify(process.execPath);
// A process that ignores SIGTERM and writes its pid: only SIGKILL ends it.
const STUBBORN="process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(process.argv[2],String(process.pid));setInterval(()=>{},1000);";
function setup(t){
 const dir=tempDir('asc-test-group-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'stubborn.cjs'),STUBBORN);
 const log=path.join(dir,'log'),fd=fs.openSync(log,'w');t.after(()=>{try{fs.closeSync(fd);}catch{/* closed */}});
 const pids=[];t.after(()=>{for(const pid of pids)try{process.kill(pid,'SIGKILL');}catch{/* gone */}});
 const pid=name=>{const p=Number(fs.readFileSync(path.join(dir,name),'utf8'));pids.push(p);return p;};
 return {dir,fd,log:()=>fs.readFileSync(log,'utf8'),pid};
}

test('a command within its limit: its status and output, as spawnSync gives them',posix,t=>{
 const g=setup(t);
 const argv=groupSpawnSync(process.execPath,['-e','console.log("out");process.exit(3)'],{cwd:g.dir,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(argv.status,3);assert.equal(argv.error,undefined);
 const shell=groupSpawnSync('echo shell; exit 4',{cwd:g.dir,stdio:['ignore',g.fd,g.fd],shell:true,timeout:60000});
 assert.equal(shell.status,4);assert.equal(g.log(),'out\nshell\n');
 const missing=groupSpawnSync('asc-no-such-runner-2430',['x'],{cwd:g.dir,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(missing.error?.code,'ENOENT',JSON.stringify(missing));
});

test('at the limit the whole group gets SIGTERM, then SIGKILL after the grace period; nothing is left',posix,t=>{
 const g=setup(t);
 // The shell starts a process that ignores SIGTERM, waits until it has written its pid, and then waits on it.
 const command=`${node} stubborn.cjs pid & while [ ! -s pid ]; do sleep 0.05; done; echo ready; wait`;
 const started=Date.now();
 const r=groupSpawnSync(command,{cwd:g.dir,stdio:['ignore',g.fd,g.fd],shell:true,timeout:3000,graceMs:500});
 const elapsed=Date.now()-started;
 assert.equal(r.error?.code,'ETIMEDOUT',JSON.stringify(r));assert.equal(r.status,null);
 assert.match(g.log(),/ready/);
 const stubborn=g.pid('pid');
 assert.equal(alive(stubborn),false,`the process that ignored SIGTERM (${stubborn}) must be killed`);
 assert(elapsed>=3500,`SIGKILL comes only after the grace period (${elapsed} ms)`);
});

test('members left in the group after the command ended within its limit are killed',posix,t=>{
 const g=setup(t);
 const r=groupSpawnSync(`${node} stubborn.cjs pid & while [ ! -s pid ]; do sleep 0.05; done`,{cwd:g.dir,stdio:['ignore',g.fd,g.fd],shell:true,timeout:60000});
 assert.equal(r.status,0,JSON.stringify(r));
 const left=g.pid('pid');
 assert.equal(alive(left),false,`the background process (${left}) must not outlive the command`);
});
