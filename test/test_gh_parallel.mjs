import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tempDir} from './helpers/temp-dir.mjs';
import {parallelGh} from '../src/gh-parallel.mjs';

// #2910: parallelGh starts the calls in one child Node process (the command here is Node itself, so the test runs on every
// OS) and answers each as defaultGhRunner does, in the order asked, with the calls running at the same time.
const node=process.execPath;
const script=code=>['-e',code];

// The calls meet at a barrier of files: each marks itself there and waits (up to 20 s) until all have, so they print
// "met" only when they ran at the same time (one after another, the first would wait alone). No wall-clock bound.
const barrier=(dir,n)=>script(`const fs=require('fs'),p=require('path');fs.writeFileSync(p.join(${JSON.stringify(dir)},String(process.pid)),'');const end=Date.now()+20000;(function wait(){if(fs.readdirSync(${JSON.stringify(dir)}).length>=${n})return process.stdout.write('met');if(Date.now()>end)return process.stdout.write('alone');setTimeout(wait,20);})();`);

test('#2910: parallelGh answers every call in order, with its status, stdout and stderr, and runs them at the same time',t=>{
 const dir=tempDir('asc-gh-parallel-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const calls=[script("process.stdout.write('one')"),script("process.stderr.write('HTTP 502');process.exit(1)"),barrier(dir,3),barrier(dir,3),barrier(dir,3)];
 const answers=parallelGh(calls,{command:node,concurrency:8});
 assert.deepEqual(answers.map(a=>[a.status,a.stdout,a.stderr,a.error]),[[0,'one','',undefined],[1,'','HTTP 502',undefined],[0,'met','',undefined],[0,'met','',undefined],[0,'met','',undefined]]);
});

test('#2910: parallelGh keeps at most `concurrency` calls running, and an empty list starts nothing',t=>{
 const dir=tempDir('asc-gh-parallel-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 // Each call marks itself running, waits, counts the calls running with it, then marks itself done.
 const call=script(`const fs=require('fs'),p=require('path'),d=${JSON.stringify(dir)},me=String(process.pid);fs.writeFileSync(p.join(d,'run-'+me),'');setTimeout(()=>{const names=fs.readdirSync(d);const running=names.filter(n=>n.startsWith('run-')&&!names.includes('done-'+n.slice(4))).length;process.stdout.write(String(running));fs.writeFileSync(p.join(d,'done-'+me),'');},150);`);
 const answers=parallelGh(Array.from({length:5},()=>call),{command:node,concurrency:2});
 assert.equal(answers.length,5);
 for(const a of answers){assert.equal(a.status,0,a.stderr);assert(Number(a.stdout)>=1&&Number(a.stdout)<=2,`at most 2 at a time: ${a.stdout}`);}
 assert.deepEqual(parallelGh([],{command:node}),[]);
});

test('#2910: a call that cannot start is an error of that call; a batch that fails as a whole answers null',()=>{
 const [missing]=parallelGh([['x']],{command:'asc-no-such-command-2910'});
 assert.equal(missing.status,null);assert(missing.error instanceof Error,'an error, as spawnSync gives for a command that is not there');
 // The child process itself fails (it cannot start, or prints no answers): null, so the caller reads the calls one by one.
 assert.equal(parallelGh([script('1')],{spawn:()=>({status:null,error:Error('spawn failed'),stdout:''})}),null);
 assert.equal(parallelGh([script('1')],{spawn:()=>({status:0,stdout:'not json'})}),null);
 assert.equal(parallelGh([script('1'),script('1')],{spawn:()=>({status:0,stdout:'[{"status":0}]'})}),null,'a wrong count');
 assert.equal(parallelGh([script('1')],{spawn:()=>({status:1,stdout:'[]'})}),null);
});

test('#2910 (review L1): an answer over its buffer is ENOBUFS and a call over its timeout is ETIMEDOUT, as spawnSync names them',()=>{
 const [big,slow]=parallelGh([script("process.stdout.write('x'.repeat(4096))"),script('setTimeout(()=>{},5000)')],{command:node,maxBuffer:1024,timeoutMs:300});
 assert.equal(big.status,null);assert.equal(big.error?.code,'ENOBUFS');assert.match(big.error.message,/ENOBUFS/);
 assert.equal(slow.status,null);assert.equal(slow.error?.code,'ETIMEDOUT');assert.match(slow.error.message,/ETIMEDOUT/);
});

test('#2910 (CodeRabbit): a call killed by its timeout is ETIMEDOUT even when it catches the signal and exits with a status',{skip:process.platform==='win32'},()=>{
 const [caught]=parallelGh([script("process.on('SIGTERM',()=>process.exit(0));setTimeout(()=>{},5000)")],{command:node,timeoutMs:300});
 assert.equal(caught.status,null);assert.equal(caught.error?.code,'ETIMEDOUT');
});
