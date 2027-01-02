// Moved 1:1 from test/test_test_shard.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_test_shard.feature.
const __origUrl=new URL('../../test_test_shard.mjs',import.meta.url).href;
// #2488: the CI shards of `npm test` (scripts/test-shard.mjs) together run each test file once, as `npm test` does.
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {TEST_COMMAND,testFiles,parseShard,assign,readSeconds,readWidths,cpuSeconds,shardConcurrency} from '../../../scripts/test-shard.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';
const root=path.resolve(path.dirname(fileURLToPath(__origUrl)),'..'),script=path.join(root,'scripts','test-shard.mjs');
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('NODE_TEST')));

Then(...nodeTest('package.json still runs the command whose files the shards split',undefined,()=>{
 assert.equal(JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts.test,TEST_COMMAND);
},{mayskip:false}));

Then(...nodeTest('every shard count splits the real test files into disjoint, non-empty shards that cover them all',undefined,()=>{
 const files=testFiles(root),seconds=readSeconds(root);
 assert.ok(files.length>100&&files.every(f=>/^test\/test_[^/]*\.mjs$/.test(f)));
 for(let total=1;total<=6;total++){
  const shards=assign(files,seconds,total),all=shards.flat();
  assert.equal(shards.length,total);assert.ok(shards.every(s=>s.length>0),`empty shard at ${total}`);
  assert.equal(new Set(all).size,all.length,`a file in two shards at ${total}`);
  assert.deepEqual([...all].sort(),files,`a file missing at ${total}`);
 }
},{mayskip:false}));

Then(...nodeTest('the split is the same whatever order the files are listed in, and stays within the greedy bound',undefined,()=>{
 const seconds={'test/test_a.mjs':50,'test/test_b.mjs':30,'test/test_c.mjs':30,'test/test_d.mjs':20,'test/test_e.mjs':10,'test/test_f.mjs':10};
 const files=Object.keys(seconds),shards=assign(files,seconds,3);
 assert.deepEqual(assign([...files].reverse(),seconds,3),shards);
 const loads=shards.map(s=>s.reduce((n,f)=>n+seconds[f],0)),sum=loads.reduce((a,b)=>a+b);
 assert.ok(Math.max(...loads)<=sum/3+50,String(loads));
 assert.deepEqual(shards,[['test/test_a.mjs'],['test/test_b.mjs','test/test_d.mjs'],['test/test_c.mjs','test/test_e.mjs','test/test_f.mjs']]);
},{mayskip:false}));

Then(...nodeTest('a file without a recorded time weighs the median and is still placed; times of removed files are ignored',undefined,()=>{
 const seconds={'test/test_a.mjs':100,'test/test_b.mjs':10,'test/test_c.mjs':20,'test/test_gone.mjs':1000};
 const files=['test/test_a.mjs','test/test_b.mjs','test/test_c.mjs','test/test_new.mjs'];
 const shards=assign(files,seconds,2);
 assert.deepEqual(shards,[['test/test_a.mjs'],['test/test_b.mjs','test/test_c.mjs','test/test_new.mjs']]);
 assert.deepEqual(assign(files,{},2).flat().sort(),files);
},{mayskip:false}));

Then(...nodeTest('more shards than files is refused, not split into empty shards',undefined,()=>{
 for(const total of [3,100000000,0,1.5])assert.throws(()=>assign(['test/test_a.mjs','test/test_b.mjs'],{},total),/shards for 2 test files/,String(total));
 assert.equal(assign(['test/test_a.mjs','test/test_b.mjs'],{},2).length,2);
},{mayskip:false}));

Then(...nodeTest('a link named like a test file is listed as the shell glob lists it',undefined,t=>{
 const dir=tempDir('asc-test-shard-glob-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'test'));fs.writeFileSync(path.join(dir,'shared.mjs'),'');
 for(const name of ['test_a.mjs','helper.mjs','.test_hidden.mjs','test_b.js'])fs.writeFileSync(path.join(dir,'test',name),'');
 fs.symlinkSync(path.join(dir,'shared.mjs'),path.join(dir,'test','test_link.mjs'));
 const glob=spawnSync('/bin/sh',['-c','printf "%s\\n" test/test_*.mjs'],{cwd:dir,encoding:'utf8'});
 assert.deepEqual(testFiles(dir),glob.stdout.trim().split('\n').sort());
 assert.deepEqual(testFiles(dir),['test/test_a.mjs','test/test_link.mjs']);
},{mayskip:false}));

Then(...nodeTest('the shard argument is <index>/<total> with the index within the total',undefined,()=>{
 assert.deepEqual(parseShard('2/3'),{index:2,total:3});
 for(const bad of ['0/3','4/3','3','1/0','a/b','1/3/1',' 1/3','',undefined])assert.throws(()=>parseShard(bad),/<index>\/<total>/,String(bad));
},{mayskip:false}));

// #2906: test_bdd_suite.mjs runs cucumber-js in a pool, so its elapsed seconds understate the CPU it takes from the
// other files of its shard. Weighed by seconds alone, its shard got as many other files as the others and ran longest.
Then(...nodeTest('a file that runs a pool of processes weighs its CPU time, seconds times its width',undefined,()=>{
 const seconds={'test/test_pool.mjs':30,'test/test_b.mjs':20,'test/test_c.mjs':20,'test/test_d.mjs':10,'test/test_e.mjs':10};
 const files=[...Object.keys(seconds),'test/test_new.mjs'];
 // By elapsed seconds the pool file gets a companion; by CPU time (30 × 3) it runs alone.
 assert.deepEqual(assign(files,seconds,2),[['test/test_e.mjs','test/test_new.mjs','test/test_pool.mjs'],['test/test_b.mjs','test/test_c.mjs','test/test_d.mjs']]);
 const cpu=cpuSeconds(seconds,{'test/test_pool.mjs':3});
 assert.deepEqual(cpu,{...seconds,'test/test_pool.mjs':90});
 assert.deepEqual(assign(files,cpu,2),[['test/test_pool.mjs'],['test/test_b.mjs','test/test_c.mjs','test/test_d.mjs','test/test_e.mjs','test/test_new.mjs']]);
 // A width without recorded seconds adds no weight: the file still weighs the median recorded one.
 assert.deepEqual(cpuSeconds({'test/test_a.mjs':0},{'test/test_a.mjs':4,'test/test_gone.mjs':2}),{'test/test_a.mjs':0});
 // The real record: the Gherkin suite is weighed as keeping about 1.7 CPUs busy (calibrated on the 4 vCPU runner,
 // #2906), and its shard, weighed by CPU time, holds fewer files than the others.
 const widths=readWidths(root);assert.deepEqual(widths,{'test/test_bdd_suite.mjs':1.7});
 const split=assign(testFiles(root),cpuSeconds(readSeconds(root),widths),3),bdd=split.find(s=>s.includes('test/test_bdd_suite.mjs'));
 assert.ok(split.every(s=>s===bdd||s.length>bdd.length),split.map(s=>s.length).join(' '));
},{mayskip:false}));

// The real process: a copy of the script in a project of its own runs only its shard and reports the shard's exit.
function project(t,{testCommand=TEST_COMMAND,files={}}={}){
 const dir=tempDir('asc-test-shard-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'scripts'));fs.mkdirSync(path.join(dir,'test'));fs.copyFileSync(script,path.join(dir,'scripts','test-shard.mjs'));
 fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({type:'module',scripts:{test:testCommand}}));
 for(const [name,body] of Object.entries(files))fs.writeFileSync(path.join(dir,'test',name),body);
 const run=arg=>spawnSync(process.execPath,[path.join(dir,'scripts','test-shard.mjs'),...[arg].flat()],{cwd:dir,encoding:'utf8',env,timeout:60000});
 return {dir,run};
}
const passing=name=>`import test from 'node:test';import fs from 'node:fs';test('${name}',()=>{fs.appendFileSync('ran.txt','${name}\\n');});\n`;

Then(...nodeTest('CLI: the shards together run every file once and a failing file fails only its shard',undefined,t=>{
 const {dir,run}=project(t,{files:{'test_a.mjs':passing('a'),'test_b.mjs':passing('b'),'test_c.mjs':passing('c'),'test_d.mjs':`import test from 'node:test';test('d',()=>{throw new Error('boom');});\n`,'helper.mjs':passing('helper')}});
 const results=['1/2','2/2'].map(arg=>run(arg));
 for(const r of results)assert.equal(r.error,undefined,String(r.error));
 assert.deepEqual(fs.readFileSync(path.join(dir,'ran.txt'),'utf8').trim().split('\n').sort(),['a','b','c']);
 const failed=results.filter(r=>r.status!==0);
 assert.equal(failed.length,1,results.map(r=>r.stdout+r.stderr).join('\n'));assert.match(failed[0].stdout,/shard \d\/2: \d files: .*test\/test_d\.mjs/);
 // #2906: each shard runs one file per CPU (node:test's default leaves one CPU to its waiting parent).
 for(const r of results)assert.match(r.stdout,new RegExp(`^shard \\d/2: node --test --test-concurrency=${os.availableParallelism()}$`,'m'));
 assert.equal(shardConcurrency(4),4);assert.equal(shardConcurrency(1),1);assert.equal(shardConcurrency(0),1);
},{mayskip:false}));

Then(...nodeTest('CLI: it stops before running anything when package.json runs other files, a shard is empty or the argument is wrong',undefined,t=>{
 const other=project(t,{testCommand:'node --test',files:{'test_a.mjs':passing('a')}});
 const changed=other.run('1/1');assert.equal(changed.status,2);assert.match(changed.stderr,/scripts\.test/);
 const one=project(t,{files:{'test_a.mjs':passing('a')}});
 const empty=one.run('2/2');assert.equal(empty.status,2);assert.match(empty.stderr,/2 shards for 1 test files/);
 // A huge total is refused before any shard is built, instead of running out of time and memory.
 const huge=one.run('1/100000000');assert.equal(huge.status,2);assert.match(huge.stderr,/100000000 shards for 1 test files/);
 for(const args of [[],['3/2'],['1/1','extra']]){const r=one.run(args);assert.equal(r.status,2,String(args));}
 for(const p of [other.dir,one.dir])assert.equal(fs.existsSync(path.join(p,'ran.txt')),false);
},{mayskip:false}));

Then(...nodeTest('CLI: a width that is not a finite number of at least 1 stops the split before running anything, and a valid one splits by CPU time',undefined,t=>{
 for(const width of [0,0.5,-1,'3',true,null,[2]]){
  const p=project(t,{files:{'test_a.mjs':passing('a'),'test_b.mjs':passing('b')}});
  fs.writeFileSync(path.join(p.dir,'scripts','test-shard-weights.json'),JSON.stringify({seconds:{'test/test_a.mjs':1},width:Array.isArray(width)||width===null?width:{'test/test_a.mjs':width}}));
  const r=p.run('1/2');assert.equal(r.status,2,JSON.stringify(width));assert.match(r.stderr,/width/,JSON.stringify(width));
  assert.equal(fs.existsSync(path.join(p.dir,'ran.txt')),false,JSON.stringify(width));
 }
 // The script splits by CPU time: by seconds alone shard 1 would hold test_a and test_d.
 const files={'test_a.mjs':passing('a'),'test_b.mjs':passing('b'),'test_c.mjs':passing('c'),'test_d.mjs':passing('d')};
 const seconds={'test/test_a.mjs':30,'test/test_b.mjs':20,'test/test_c.mjs':20,'test/test_d.mjs':10};
 assert.deepEqual(assign(Object.keys(seconds),seconds,2)[0],['test/test_a.mjs','test/test_d.mjs']);
 const pool=project(t,{files});
 fs.writeFileSync(path.join(pool.dir,'scripts','test-shard-weights.json'),JSON.stringify({seconds,width:{'test/test_a.mjs':3}}));
 const first=pool.run('1/2');assert.equal(first.status,0,first.stdout+first.stderr);
 assert.match(first.stdout,/^shard 1\/2: 1 files: test\/test_a\.mjs$/m);
 // No width at all is a width of 1 for every file.
 const plain=project(t,{files});
 fs.writeFileSync(path.join(plain.dir,'scripts','test-shard-weights.json'),JSON.stringify({seconds}));
 const r=plain.run('1/2');assert.equal(r.status,0,r.stdout+r.stderr);assert.match(r.stdout,/^shard 1\/2: 2 files: test\/test_a\.mjs test\/test_d\.mjs$/m);
},{mayskip:false}));

// #2568: .github/workflows/ci.yml runs the shards. The jobs are read from the text (the repository has no YAML parser).
const ci=fs.readFileSync(path.join(root,'.github','workflows','ci.yml'),'utf8');
const ciJobs=(()=>{
 const body=ci.slice(ci.indexOf('\njobs:\n')+'\njobs:\n'.length),jobs={};
 for(const part of body.split(/^(?= {2}[\w-]+:\n)/m)){const m=/^ {2}([\w-]+):\n/.exec(part);if(m)jobs[m[1]]=part;}
 return jobs;
})();

Then(...nodeTest('CI runs every shard of each Node.js version, as many as it passes to the script',undefined,()=>{
 for(const [id,node,name] of [['linux-shards','24','linux'],['floor-shards','22.13.0','linux (engines floor)']]){
  const job=ciJobs[id];assert.ok(job,id);
  const totals=[...job.matchAll(/node scripts\/test-shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)$/gm)].map(m=>Number(m[1]));
  assert.equal(totals.length,1,`${id} runs test-shard.mjs once`);const total=totals[0];
  // The matrix lists exactly the shards 1..total, so no shard of the split is left out of CI.
  const shards=JSON.parse(/^ {8}shard: (\[[\d, ]+\])$/m.exec(job)?.[1]??'null');
  assert.deepEqual(shards,Array.from({length:total},(_,i)=>i+1),id);
  assert.match(job,new RegExp(`^ {4}name: ${name.replace(/[()]/g,'\\$&')} shard \\$\\{\\{ matrix\\.shard \\}\\}/${total}$`,'m'));
  assert.match(job,new RegExp(`node-version: "${node.replace(/\./g,'\\.')}"`));
  assert.match(job,/^ {6}fail-fast: false$/m);
  // The real split of the real files gives every shard a file, and the shards hold each file once.
  const split=assign(testFiles(root),readSeconds(root),total);
  assert.ok(split.every(s=>s.length>0));assert.deepEqual(split.flat().sort(),testFiles(root));
 }
 assert.equal(ci.match(/node scripts\/test-shard\.mjs/g).length,2);
 // npm test is not run whole any more, and lint and npm pack run once, in one shard of Node.js 24.
 assert.doesNotMatch(ci,/run: npm (?:test|run quality)$/m);
 for(const command of ['npm run lint','npm pack --dry-run --json'])assert.equal(ci.split(`run: ${command}\n`).length-1,1,command);
 assert.doesNotMatch(ciJobs['floor-shards'],/npm run lint|npm pack/);
 // scripts/release.mjs checks this count of checkouts in ci.yml (the two shard jobs and host-protocol).
 assert.equal(ci.split(/\n(?=\s*- uses: actions\/checkout@)/).slice(1).length,3);
},{mayskip:false}));

Then(...nodeTest('the required checks linux and linux (engines floor) pass only when every shard of their version passed',undefined,t=>{
 const gate=ciJobs.linux;assert.ok(gate);
 // needs alone would make this job skipped when a shard fails, and a skipped required check counts as passed.
 assert.match(gate,/^ {4}if: always\(\)$/m);
 assert.match(gate,/^ {4}needs: \[reuse, linux-shards, floor-shards\]$/m);
 assert.match(gate,/^ {4}name: \$\{\{ matrix\.check \}\}$/m);
 assert.deepEqual([...gate.matchAll(/^ {10}- check: (.+)\n {12}floor: (true|false)$/gm)].map(m=>[m[1],m[2]]),[['linux','false'],['linux (engines floor)','true']]);
 assert.match(gate,/^ {10}RESULT: \$\{\{ matrix\.floor && needs\.floor-shards\.result \|\| needs\.linux-shards\.result \}\}$/m);
 assert.doesNotMatch(gate,/continue-on-error/);
 // The step itself: only the result success passes; a failed, cancelled (also a runner never acquired) or skipped shard fails it.
 const run=/^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(gate)?.[1].split('\n').map(l=>l.slice(10)).join('\n');assert.ok(run);
 if(process.platform==='win32')return t.skip('needs bash');
 for(const result of ['success','failure','cancelled','skipped',''])
  assert.equal(spawnSync('bash',['-e','-c',run],{env:{...env,CHECK:'linux',RESULT:result},encoding:'utf8'}).status===0,result==='success',result);
 // #2859: skipped shards pass only when the merge queue job reuse decided that the PR run tested the same tree.
 for(const [result,reuse] of [['skipped','true'],['success','true'],['failure','true'],['cancelled','true'],['skipped','false']])
  assert.equal(spawnSync('bash',['-e','-c',run],{env:{...env,CHECK:'linux',RESULT:result,REUSE:reuse},encoding:'utf8'}).status===0,result==='success'||result==='skipped'&&reuse==='true',`${result}/${reuse}`);
},{mayskip:true}));
