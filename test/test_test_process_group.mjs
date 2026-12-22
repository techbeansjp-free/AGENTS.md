// #2430: review-run's test command leads its own process group; at the limit the group gets SIGTERM and then SIGKILL,
// and none of its processes is left behind. Real processes: the boundary under test is the process group itself.
import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';import {tempDir} from './helpers/temp-dir.mjs';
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

// CodeRabbit on #2444: a preload in NODE_OPTIONS runs in the helper too; what it prints must not break the helper's result,
// and the command's own output (with the preload's) is still in the log.
test('a preload that prints does not break the result, which does not travel on the helper stdout',posix,t=>{
 const g=setup(t);
 fs.writeFileSync(path.join(g.dir,'preload.cjs'),"console.log('preload says hi');");
 const env={...process.env,NODE_OPTIONS:`--require=${path.join(g.dir,'preload.cjs')}`};
 const r=groupSpawnSync(process.execPath,['-e','console.log("ran");process.exit(5)'],{cwd:g.dir,env,stdio:['ignore',g.fd,g.fd],timeout:60000});
 assert.equal(r.status,5,JSON.stringify(r));assert.equal(r.error,undefined);
 assert.match(g.log(),/preload says hi\nran\n/);
});

// CodeRabbit on #2444: a signal to the helper ends the test's group and waits for it to be empty before the helper ends.
test('a signal to the helper kills the group and the helper ends only once it is empty',{...posix,timeout:60000},async t=>{
 const g=setup(t);
 const {spawn}=await import('node:child_process');
 const moduleUrl=new URL('../src/test-process-group.mjs',import.meta.url).href;
 // The driver keeps SIGTERM from ending itself, so it reads what the helper returns and checks the member at once.
 const driver=`process.on('SIGTERM',()=>{});const {groupSpawnSync}=await import(${JSON.stringify(moduleUrl)});
const r=groupSpawnSync(${JSON.stringify(`${process.execPath} stubborn.cjs pid & wait`)},{cwd:${JSON.stringify(g.dir)},stdio:'ignore',shell:true,timeout:60000});
const pid=Number(require('node:fs').readFileSync(${JSON.stringify(path.join(g.dir,'pid'))},'utf8'));let alive=true;try{process.kill(pid,0);}catch(e){alive=e.code!=='ESRCH';}
console.log(JSON.stringify({code:r.error?.code??null,pid,alive}));`;
 const child=spawn(process.execPath,['--input-type=commonjs','-e',`(async()=>{${driver}})()`],{cwd:g.dir,detached:true,stdio:['ignore','pipe','inherit']});
 let out='';child.stdout.on('data',d=>{out+=d;});
 const closed=new Promise(resolve=>child.on('close',resolve));
 const until=Date.now()+30000;
 while(!(fs.existsSync(path.join(g.dir,'pid'))&&fs.statSync(path.join(g.dir,'pid')).size>0)){
  assert(Date.now()<until,'the stubborn member did not start');await delay(50);
 }
 // The driver and its helper share the driver's group; the test command leads a group of its own.
 process.kill(-child.pid,'SIGTERM');
 await closed;
 const result=JSON.parse(out.trim());g.pid('pid');
 assert.equal(result.code,'ASC_TEST_GROUP',out);
 assert.equal(result.alive,false,`the member (${result.pid}) must be gone when the helper ends`);
});
