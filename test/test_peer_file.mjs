import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {publishFile,publishSource,waitSource,waitForFile,waitUntil,spawnPeer,notReached,peerEnded} from './helpers/peer-file.mjs';

// #2449: the waits for a file another process publishes, and the check that keeps tests on them.
const here=path.dirname(fileURLToPath(import.meta.url));
const room=t=>{const dir=tempDir('asc-peer-file-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const node=(args,options={})=>spawnSync(process.execPath,args,{encoding:'utf8',...options});

test('publishFile and publishSource leave the whole file and no temporary one, also under a replaced renameSync',t=>{
 const dir=room(t),a=path.join(dir,'a.json');
 publishFile(a,'{"whole":true}');assert.equal(fs.readFileSync(a,'utf8'),'{"whole":true}');
 const b=path.join(dir,'b'),c=path.join(dir,'c'),d=path.join(dir,'d');
 assert.equal(node(['-e',`${publishSource(JSON.stringify(b),"'cjs'")}`]).status,0);
 assert.equal(node(['--input-type=module','-e',`${publishSource(JSON.stringify(c),"'esm'")}`]).status,0);
 // A fixture that replaces fs.renameSync passes the original it saved; the replacement would recurse into itself.
 const patched=`const fs=require('fs'),rename=fs.renameSync;fs.renameSync=()=>{${publishSource(JSON.stringify(d),"'patched'",{rename:'rename'})};};fs.renameSync();`;
 const r=node(['-e',patched]);assert.equal(r.status,0,r.stderr);
 const e=path.join(dir,'e');assert.equal(node(['-e',publishSource('process.argv[1]',"'argv'"),e]).status,0);
 assert.deepEqual([b,c,d,e].map(f=>fs.readFileSync(f,'utf8')),['cjs','esm','patched','argv']);
 assert.deepEqual(fs.readdirSync(dir).sort(),['a.json','b','c','d','e']);
});

test('waitForFile: found, a peer that ends first (by a code or a signal) at once with its output, and the bound apart',async t=>{
 const dir=room(t);
 const published=path.join(dir,'published');
 const writer=spawnPeer(process.execPath,['-e',`${publishSource(JSON.stringify(published),"'x'")}`],{},path.join(dir,'w.err'));
 await waitForFile(published,{what:'published then ended',peer:writer.child,output:writer.output});
 const failed=spawnPeer(process.execPath,['-e',"process.stderr.write('boom');process.exit(3)"],{},path.join(dir,'f.err'));
 await assert.rejects(waitForFile(path.join(dir,'never'),{what:'a code',peer:failed.child,output:failed.output}),error=>{
  assert.match(error.message,/^a code: the process that was to publish it ended first \(code=3 signal=null\)/);assert.match(error.message,/boom/);
  assert.doesNotMatch(error.message,/bound/);return true;
 });
 const killed=spawnPeer(process.execPath,['-e','setInterval(()=>{},1000)'],{},path.join(dir,'k.err'));killed.child.kill('SIGKILL');
 await assert.rejects(waitForFile(path.join(dir,'never'),{what:'a signal',peer:killed.child}),/a signal: the process that was to publish it ended first \(code=null signal=SIGKILL\)/);
 const alive=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});t.after(()=>alive.kill('SIGKILL'));
 await assert.rejects(waitForFile(path.join(dir,'never'),{what:'stuck',peer:alive,bound:50}),error=>error.message.startsWith(notReached('stuck',50)));
 assert.match(notReached('x',1),/bound for a stuck run \(a timeout, not the result under test\)/);
 assert.doesNotMatch(peerEnded('x','code=1'),/bound|timeout/);
 await waitUntil(()=>true,{what:'no peer',peer:null});
 await assert.rejects(waitUntil(()=>true,{what:'unset'}),/unset: no peer process to watch/);
});

test('waitSource: true once found, a gone peer pid at once, the bound as a timeout or as false',t=>{
 const dir=room(t),there=path.join(dir,'there');fs.writeFileSync(there,'');
 const run=source=>node(['-e',`const r=${source};process.stdout.write(String(r));`]);
 assert.equal(run(waitSource({file:JSON.stringify(there),what:'there'})).stdout,'true');
 const gone=spawnSync(process.execPath,['-e','process.stdout.write(String(process.pid))'],{encoding:'utf8'}).stdout;
 const ended=run(waitSource({file:JSON.stringify(path.join(dir,'never')),what:'gone',peer:gone}));
 assert.notEqual(ended.status,0);assert.match(ended.stderr,new RegExp(`gone: the process that was to publish it ended first \\(pid ${gone} is gone\\)`));
 const stuck=run(waitSource({file:JSON.stringify(path.join(dir,'never')),what:'stuck',bound:50}));
 assert.notEqual(stuck.status,0);assert.ok(stuck.stderr.includes(notReached('stuck',50)),stuck.stderr);
 assert.equal(run(waitSource({file:JSON.stringify(path.join(dir,'never')),what:'late',bound:50,failAtBound:false})).stdout,'false');
});

// The check against a wait written by hand (a loop on a file and the clock) and against a waited file written in place.
const escape=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function problems(name,text){
 const found=[];
 // A loop on a file whose clock is read on its line or the two after it (a body that checks a deadline).
 const lines=text.split('\n');
 for(const [index,line] of lines.entries()){
  if(/\b(?:while|for)\s*\(/.test(line)&&/\b(?:existsSync|readFileSync|statSync)\(/.test(line)&&/Date\.now\(\)/.test(lines.slice(index,index+3).join('\n')))
   found.push(`${name}:${index+1}: a wait for a file by hand; use waitForFile, waitUntil or waitSource of helpers/peer-file.mjs`);
 }
 // A fixture that writes a file in place and then stays alive (setInterval, Atomics.wait) is waited for by someone: the
 // wait may not name the file here (a path given by argv, a helper outside the test), so the write itself is found. A
 // write whose arguments hold a template (the test writing a script) or whose target is a temporary file is not one.
 for(const [index,line] of lines.entries())for(const m of line.matchAll(/(?:writeFileSync|appendFileSync)\(((?:[^()`;]|\([^()`]*\))*)\)\s*;[^`]*?(?:setInterval\(|Atomics\.wait\()/g)){
  if(!/tmp/.test(m[1].split(',')[0]))found.push(`${name}:${index+1}: a fixture writes ${m[1].split(',')[0]} in place and stays alive; publish it with publishSource`);
 }
 // Within each test (a name means the same file only there): a file it waits for must not be written in place.
 for(const block of text.split(/\n(?=test\()/)){
  const waited=new Set([...block.matchAll(/waitForFile\(\s*([A-Za-z_$][\w$.]*)/g)].map(m=>m[1]));
  for(const m of block.matchAll(/waitSource\(\{\s*file:\s*(?:'([A-Za-z_$][\w$.]*)'|JSON\.stringify\(([A-Za-z_$][\w$.]*)\))/g))waited.add(m[1]??m[2]);
  for(const file of waited){
   const direct=new RegExp(`\\b(?:writeFileSync|appendFileSync)\\(\\s*(?:\\$\\{\\s*JSON\\.stringify\\(\\s*)?${escape(file)}\\s*(?:\\)\\s*\\}\\s*)?,`);
   if(direct.test(block))found.push(`${name}: ${file} is waited for and written in place; publish it with publishFile or publishSource`);
  }
 }
 return found;
}

test('the check finds the waits fixed by #2440, #2449 and a waited file written in place, and passes the fixed forms',()=>{
 // The forms before #2440 (test_agent_lifecycle) and #2449 (test_review_run_04_ledger, the slow review fake).
 for(const old of [
  "const deadline=Date.now()+WAIT_BOUND_MS;while(!fs.existsSync(ready)&&Date.now()<deadline)await setTimeout(10);",
  "fs.renameSync=(from,to)=>{fs.writeFileSync(own,'ready');const deadline=Date.now()+1;while(!fs.existsSync(other)){if(Date.now()>deadline)throw Error('x');}};",
  "const first=1,deadline=Date.now()+1;while(true){try{if(JSON.parse(fs.readFileSync(first,'utf8')).status==='completed')break;}catch{}}",
  "const until=Date.now()+30000;\nwhile(!(fs.existsSync(file)&&fs.statSync(file).size>0)){\n assert(Date.now()<until,'x');await delay(50);\n}",
 ])assert.equal(problems('old',old).length,1,old);
 for(const direct of [
  "const g=`fs.writeFileSync(${JSON.stringify(ready)},JSON.stringify({pid:1}));`;await waitForFile(ready,{what:'x'});",
  "fs.writeFileSync(marker,'ready');await waitForFile(marker,{what:'x'});",
  "test('a',()=>{fs.writeFileSync(path.join(dir,'x'),'');\n const s=`fs.writeFileSync(${JSON.stringify(marker)},'r');`;await waitForFile(marker,{what:'x'});\n});",
  "const s=`fs.writeFileSync(other,'ready');${waitSource({file:'other',what:'x'})}`;",
  // The pid of #2444 (by argv) and the worker before #2444 (a pid and the saved work), both waited for elsewhere.
  "const STUBBORN=\"process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(process.argv[2],String(process.pid));setInterval(()=>{},1000);\";",
  "const w=`const fs=require('fs');fs.writeFileSync(process.argv[1],process.argv[2]);setInterval(()=>{},1000);`;",
  "const stop=()=>{fs.writeFileSync(${JSON.stringify(marker)},'ready');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);};",
 ])assert.equal(problems('direct',direct).length,1,direct);
 for(const fixed of [
  "const g=`${publishSource(JSON.stringify(ready),'1')}`;await waitForFile(ready,{what:'x'});",
  "fs.writeFileSync(ready+'.tmp','x');await waitForFile(ready,{what:'x'});",
  "for(const end=Date.now()+1;Object.values(pids).some(alive)&&Date.now()<end;)await pause();",
  "test('a',()=>{fs.writeFileSync(marker,'executed');});\ntest('b',async()=>{await waitForFile(marker,{what:'x'});});",
  // The test writes a script that stays alive (test_bench), and a fixture writes a temporary file before its rename.
  "fs.writeFileSync(real, `#!node\\nprocess.stdout.write(process.pid + '\\\\n');setInterval(() => {}, 1000);\\n`, {mode: 0o755});",
  "const w=`fs.writeFileSync(file+'.tmp',text);fs.renameSync(file+'.tmp',file);setInterval(()=>{},1000);`;",
 ])assert.deepEqual(problems('fixed',fixed),[],fixed);
});

test('no test waits for a file by hand or writes a waited file in place',()=>{
 const files=[...fs.readdirSync(here).filter(f=>f.endsWith('.mjs')&&f!=='test_peer_file.mjs'),...fs.readdirSync(path.join(here,'helpers')).filter(f=>f.endsWith('.mjs')&&f!=='peer-file.mjs').map(f=>`helpers/${f}`)];
 assert.ok(files.length>100,'the test files are found');
 assert.deepEqual(files.flatMap(f=>problems(f,fs.readFileSync(path.join(here,f),'utf8'))),[]);
});
