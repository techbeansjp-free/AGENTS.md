// Moved 1:1 from test/test_test_shard.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_test_shard.feature.
const __origUrl=new URL('../../test_test_shard.mjs',import.meta.url).href;
// #2488: the CI shards of `npm test` (scripts/test-shard.mjs) together run each test file once, as `npm test` does.
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {TEST_COMMAND,testFiles,parseShard,assign,readSeconds} from '../../../scripts/test-shard.mjs';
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
