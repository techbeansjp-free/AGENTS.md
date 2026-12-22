import {tempDir} from './helpers/temp-dir.mjs';
import {beforeBound,WAIT_BOUND_MS,CHILD_BOUND_MS} from './helpers/load-bounds.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';
import {spawn} from 'node:child_process';import {once} from 'node:events';import {setTimeout} from 'node:timers/promises';
import {runServiceProcess} from '../src/agent-lifecycle.mjs';
// #2438: a provider expected to end by itself gets the bound for a stuck run as its deadline (not 5 s a loaded machine
// can pass); the deadline error then fails as a timeout, apart from the result under test. 300 ms tests the deadline.
const service=(executable,argv,options)=>beforeBound(runServiceProcess(executable,argv,{...options,timeout:CHILD_BOUND_MS}),'ASC_AGENT_TIMEOUT','the service provider');
const linux=process.platform==='linux';
test('service lifecycle preserves prompt, output and network namespace preflight',{skip:!linux},async()=>{
 const result=await service('/bin/cat',[],{env:{},input:'private prompt\n'});assert.equal(result.stdout,'private prompt\n');
 const {networkPreflight}=await import('../src/agent-network-preflight.mjs');
 await assert.rejects(networkPreflight({executable:'/usr/bin/env',sandbox:[],env:{},run:runServiceProcess}),/not established/);
 const evidence=await networkPreflight({executable:'/usr/bin/bwrap',sandbox:['--unshare-all','--ro-bind','/','/','--'],env:{},run:runServiceProcess});
 assert.equal(evidence.negative.network,'denied');assert.equal(evidence.sandboxConnections,0);
});
test('service lifecycle rejects timeout, excess output and unavailable executable',{skip:!linux},async()=>{
 await assert.rejects(runServiceProcess('/bin/sleep',['30'],{env:{},input:'',timeout:300}),/deadline/);
 await assert.rejects(service(process.execPath,['-e','process.stdout.write("x".repeat(9*1024*1024))'],{env:{},input:''}),/output limit/);
 await assert.rejects(service('/nonexistent-asc-provider',[],{env:{},input:''}),/failed|cleanup/);
});
test('Controller SIGTERM and SIGKILL stop detached service descendants',{skip:!linux},async t=>{
 const root=tempDir('asc-service-lifetime-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const state=pid=>{try{const raw=fs.readFileSync(`/proc/${pid}/stat`,'utf8'),parts=raw.slice(raw.lastIndexOf(')')+2).split(' ');return {live:parts[0]!=='Z',start:parts[19]};}catch{return null;}};
 for(const signal of ['SIGTERM','SIGKILL']){
  const ready=path.join(root,signal+'.json'),driver=path.join(root,signal+'.mjs');
  // The readiness file appears only complete: a write then rename, so the wait never reads a file still empty
  const grandchild=`const fs=require('fs');fs.writeFileSync(${JSON.stringify(ready+'.tmp')},JSON.stringify({pid:process.pid,parent:process.ppid}));fs.renameSync(${JSON.stringify(ready+'.tmp')},${JSON.stringify(ready)});setInterval(()=>{},1000);`;
  const provider=`require('child_process').spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],{detached:true,stdio:'ignore'});setInterval(()=>{},1000);`;
  fs.writeFileSync(driver,`import {runServiceProcess} from ${JSON.stringify(new URL('../src/agent-lifecycle.mjs',import.meta.url).href)};await runServiceProcess(process.execPath,['-e',${JSON.stringify(provider)}],{env:{},input:'',timeout:${CHILD_BOUND_MS}});`);
  const controller=spawn(process.execPath,[driver],{stdio:'ignore'});
  try{
   // #2427: a wait for a state with the bound for a stuck run (WAIT_BOUND_MS), not a fixed few seconds a loaded machine can pass
   const deadline=Date.now()+WAIT_BOUND_MS;while(!fs.existsSync(ready)&&Date.now()<deadline)await setTimeout(10);
   assert(fs.existsSync(ready),'service grandchild must actually start');
   const ids=Object.values(JSON.parse(fs.readFileSync(ready))),owned=ids.map(pid=>({pid,...state(pid)}));assert(owned.every(p=>p.live));
   const exit=once(controller,'exit');controller.kill(signal);await exit;
   const end=Date.now()+WAIT_BOUND_MS,survivors=()=>owned.filter(p=>{const current=state(p.pid);return current?.live&&current.start===p.start;});
   while(survivors().length&&Date.now()<end)await setTimeout(20);
   assert.deepEqual(survivors(),[],'detached provider descendants survived Controller death');
  }finally{controller.kill('SIGKILL');}
 }
});

test('lifecycle failure diagnostics are fixed labels and preserve provider exit status',{skip:!linux},async()=>{
 const secret='private-request-diagnostic-sentinel';
 await assert.rejects(service('/nonexistent-asc-provider',[secret],{env:{PRIVATE:secret},input:secret}),error=>{
  assert.match(error.message,/ASC_LIFECYCLE:provider-spawn/);assert(!error.message.includes(secret));assert(!error.stderr.includes(secret));return true;
 });
 await assert.rejects(service('/bin/sh',['-c','exit 42'],{env:{},input:''}),error=>{
  assert.match(error.message,/ASC_LIFECYCLE:provider-exit code=42 signal=none/);return true;
 });
});
test('concurrent short-lived providers retain successful output and status',{skip:!linux},async()=>{
 for(let round=0;round<3;round++)await Promise.all(Array.from({length:4},async()=>{
  const result=await service('/bin/sh',['-c','printf complete'],{env:{},input:''});
  assert.equal(result.stdout,'complete');
 }));
});
