/**
 * #2839: the record of what each test file read (scripts/test-reads-hook.mjs, scripts/test-reads.mjs): the preload in
 * a real node --test run, the record of path → Git id, the rule that a measurement is used only while every read is
 * the same at the base, and the fetch of the record of the nearest ancestor (one, at most ANCESTOR_LIMIT back).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import module from 'node:module';
import {fileURLToPath} from 'node:url';
import {ANCESTOR_LIMIT,READS_SCHEMA,cacheDir,collect,fetchRecord,idIn,mergeRecords,readChanged,recordEnv,treeAt,usable} from '../scripts/test-reads.mjs';
import {BDD_SUITE,bddKey} from '../scripts/test-reads-hook.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const write=(root,file,text,mode)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);if(mode)fs.chmodSync(path.join(root,file),mode);};
function repo(t,files){
 const root=tempDir('asc-test-reads-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const [file,text] of Object.entries(files))write(root,file,text);
 const g=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 g('init','-q');g('add','-A');g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm','base');
 return {root,g,head:g('rev-parse','HEAD')};
}
const commit=(g,message)=>{g('add','-A');g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm',message);return g('rev-parse','HEAD');};

// The record is made on Node.js 24 in CI; an older Node (the engines floor) has no module.registerHooks to see the loads.
const NO_HOOKS=typeof module.registerHooks!=='function'?'no module.registerHooks in this Node':false;
test('the preload records, per test file, the modules it loaded and what fs read, listed or looked at, and what it could not see',{skip:NO_HOOKS},t=>{
 const {root}=repo(t,{
  'src/a.mjs':"export const a=1;\n",
  'src/data.json':'{"x":1}\n',
  'src/cli.mjs':"import {a} from './a.mjs';\nconsole.log(a);\n",
  'docs/x.md':'# x\n',
  'test/test_one.mjs':"import test from 'node:test';import fs from 'node:fs';import {a} from '../src/a.mjs';\ntest('one',()=>{fs.readFileSync('docs/x.md');fs.readdirSync('src');fs.existsSync('src/none.mjs');});\n",
  // A child node with the same environment records into the same test; one without it is not seen.
  'test/test_child.mjs':"import test from 'node:test';import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';\ntest('child',()=>{createRequire(import.meta.url)('../src/data.json');spawnSync(process.execPath,['src/cli.mjs']);spawnSync(process.execPath,['-e','0'],{env:{PATH:process.env.PATH}});});\n",
  // git in the repository reads it unseen.
  'test/test_git.mjs':"import test from 'node:test';import {execFileSync} from 'node:child_process';\ntest('git',()=>{execFileSync('git',['status','--short']);});\n",
  // A program outside the repository given a path of it inside an argument (a shell's script) reads it unseen.
  'test/test_sh.mjs':"import test from 'node:test';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';\ntest('sh',()=>{spawnSync('sh',['-c',`cat ${path.resolve('docs/x.md')} >/dev/null`],{cwd:os.tmpdir()});});\n",
  // A program that reads no file, run in the repository: nothing unseen.
  'test/test_sleep.mjs':"import test from 'node:test';import {spawnSync} from 'node:child_process';\ntest('sleep',()=>{spawnSync('sleep',['0']);});\n",
  // A node child with the preload that never ran it (--version exits first) leaves no record: not measured whole.
  'test/test_version.mjs':"import test from 'node:test';import {spawnSync} from 'node:child_process';\ntest('version',()=>{spawnSync(process.execPath,['--version']);});\n",
 });
 const dir=tempDir('asc-test-reads-dir-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const env=recordEnv(process.env,root,dir);delete env.NODE_TEST_CONTEXT;
 const p=spawnSync(process.execPath,['--test','test/test_one.mjs','test/test_child.mjs','test/test_git.mjs','test/test_sh.mjs','test/test_version.mjs','test/test_sleep.mjs'],{cwd:root,env,encoding:'utf8'});
 assert.equal(p.status,0,p.stdout+p.stderr);
 const record=collect(root,dir);
 assert.equal(record.schema,READS_SCHEMA);
 const tree=treeAt(root,record.commit);
 const one=record.tests['test/test_one.mjs'];
 assert.equal(one.unmeasured,undefined);
 assert.equal(one.reads['read:test/test_one.mjs'],idIn(tree,'read','test/test_one.mjs'));
 assert.equal(one.reads['read:src/a.mjs'],idIn(tree,'read','src/a.mjs'));
 assert.equal(one.reads['read:docs/x.md'],idIn(tree,'read','docs/x.md'));
 assert.match(one.reads['list:src'],/^list:[0-9a-f]{40}$/);
 assert.equal(one.reads['stat:src/none.mjs'],null);
 assert.equal(one.reads['read:src/cli.mjs'],undefined,'it did not load the CLI');
 const child=record.tests['test/test_child.mjs'];
 assert.equal(child.reads['read:src/data.json'],idIn(tree,'read','src/data.json'),'a JSON loaded by require');
 assert.equal(child.reads['read:src/cli.mjs'],idIn(tree,'read','src/cli.mjs'),'the child process recorded under the test');
 assert.equal(child.reads['read:src/a.mjs'],idIn(tree,'read','src/a.mjs'));
 assert.match(child.unmeasured.join(),/実測の env なしで node を起動した/);
 assert.match(record.tests['test/test_git.mjs'].unmeasured.join(),/node でない program が repo を読み得る（git）/);
 assert.match(record.tests['test/test_sh.mjs'].unmeasured.join(),/node でない program が repo を読み得る（sh）/);
 assert.match(record.tests['test/test_version.mjs'].unmeasured.join(),/起動した node（pid \d+）が記録を残さなかった/);
 assert.equal(record.tests['test/test_child.mjs'].unmeasured.some(u=>u.includes('記録を残さなかった')),false,'the CLI child left its record');
 assert.equal(record.tests['test/test_sleep.mjs'].unmeasured,undefined,'sleep reads no file');
 assert.deepEqual(Object.keys(record.tests).sort(),['test/test_child.mjs','test/test_git.mjs','test/test_one.mjs','test/test_sh.mjs','test/test_sleep.mjs','test/test_version.mjs'],'the node --test runner itself records nothing');
 // Nothing but path → id is kept (no coverage).
 for(const t2 of Object.values(record.tests))for(const [entry,id] of Object.entries(t2.reads)){assert.match(entry,/^(read|list|stat):/);assert.ok(id===null||typeof id==='string');}
});

test('a cucumber process of the BDD suite records under the feature it runs',{skip:NO_HOOKS},t=>{
 const {root}=repo(t,{
  'test/features/unit/f.feature':'Feature: f\n',
  'test/steps/unit/f.steps.mjs':"export const s=1;\n",
  'runner.mjs':"await import('./test/steps/unit/f.steps.mjs');\n",
  [BDD_SUITE]:"import test from 'node:test';import {spawnSync} from 'node:child_process';\ntest('suite',()=>{spawnSync(process.execPath,['runner.mjs','test/features/unit/f.feature']);});\n",
 });
 const dir=tempDir('asc-test-reads-dir-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const env=recordEnv(process.env,root,dir);delete env.NODE_TEST_CONTEXT;
 assert.equal(spawnSync(process.execPath,['--test',BDD_SUITE],{cwd:root,env}).status,0);
 const record=collect(root,dir);
 const feature=record.tests[bddKey('test/features/unit/f.feature')];
 assert.ok(feature.reads['read:test/steps/unit/f.steps.mjs'],'the feature process loaded its steps');
 assert.equal(record.tests[BDD_SUITE].reads['read:test/steps/unit/f.steps.mjs'],undefined,'the suite itself did not');
});

test('a measurement holds only while every read has the same id at the base; a changed file it read chooses the test',t=>{
 const {root,g,head}=repo(t,{'src/a.mjs':'a\n','src/b.mjs':'b\n','src/d/x.mjs':'x\n'});
 const tree=treeAt(root,head);
 const record={schema:READS_SCHEMA,commit:head,tests:{
  a:{reads:{'read:src/a.mjs':idIn(tree,'read','src/a.mjs')}},
  list:{reads:{'list:src/d':idIn(tree,'list','src/d')}},
  part:{reads:{},unmeasured:['x']},
 }};
 let u=usable(record,tree);
 assert.deepEqual([[...u.valid.keys()],[...u.stale.keys()]],[['a','list'],['part']]);
 write(root,'src/b.mjs','b2\n');
 const moved=treeAt(root,commit(g,'b'));
 u=usable(record,moved);
 assert.deepEqual([...u.valid.keys()],['a','list'],'a file no test read changed: both still hold');
 write(root,'src/d/y.mjs','y\n');
 u=usable(record,treeAt(root,commit(g,'y')));
 assert.deepEqual([...u.stale],[['list','src/d が測った時と違う'],['part','測り切れなかった（x）']]);
 // Changed against the base: a read file, a file under a read tree, a file directly in a listed directory.
 assert.deepEqual(readChanged({'read:src/a.mjs':'1'},['src/a.mjs','src/b.mjs'],tree),['src/a.mjs']);
 assert.deepEqual(readChanged({'read:src':'t'},['src/d/x.mjs'],tree),['src/d/x.mjs']);
 assert.deepEqual(readChanged({'list:src':'l'},['src/z.mjs','src/d/x.mjs'],tree,root),['src/z.mjs']);
 // A listed directory also changes with a new subdirectory, with a subdirectory now gone, and counts any name under it
 // when the work tree is not given.
 assert.deepEqual(readChanged({'list:src':'l'},['src/newlayer/x.steps.mjs'],tree,root),['src/newlayer/x.steps.mjs']);
 fs.rmSync(path.join(root,'src/d'),{recursive:true});
 assert.deepEqual(readChanged({'list:src':'l'},['src/d/x.mjs'],tree,root),['src/d/x.mjs']);
 assert.deepEqual(readChanged({'list:src':'l'},['src/e/x.mjs'],{entries:new Map([['src/e',{type:'tree',id:'e'}]])}),['src/e/x.mjs']);
 assert.deepEqual(readChanged({'stat:src/none.mjs':null},['src/none.mjs'],tree),['src/none.mjs']);
 assert.deepEqual(mergeRecords([{...record,shard:'1/2',tests:{a:record.tests.a}},{...record,shard:'2/2',tests:{part:record.tests.part}}]).tests,{a:record.tests.a,part:record.tests.part});
 assert.throws(()=>mergeRecords([record,{...record,commit:'f'.repeat(40)}]),/commit が揃わない/);
});

test('the record of the nearest ancestor with one, at most the limit back, fetched once with gh and then kept; none without gh',{skip:process.platform==='win32'?'a stand-in gh written as a POSIX script':false},t=>{
 const {root,g}=repo(t,{'f.txt':'0\n'});
 const shas=[g('rev-parse','HEAD')];
 for(let i=1;i<=ANCESTOR_LIMIT+2;i++){write(root,'f.txt',`${i}\n`);shas.push(commit(g,`c${i}`));}
 const newest=shas.at(-1);
 const bin=tempDir('asc-test-reads-gh-');t.after(()=>fs.rmSync(bin,{recursive:true,force:true}));
 const calls=path.join(bin,'calls.txt');
 const stand=(artifacts)=>write(bin,'gh',`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');const a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},a[0]+'\\n');
const artifacts=${JSON.stringify(artifacts)};
if(a[0]==='api'){if(!a[1].includes('name=affected-tests-reads-main-1&'))process.exit(3);process.stdout.write(JSON.stringify({artifacts:artifacts.map(x=>({name:'affected-tests-reads-main-1',expired:false,workflow_run:{id:x.run,head_sha:x.sha}}))}));process.exit(0);}
if(a[0]==='run'&&a[1]==='download'){const x=artifacts.find(x=>String(x.run)===a[2]);const d=a[a.indexOf('--dir')+1];if(a[a.indexOf('--pattern')+1]!=='affected-tests-reads-main-*')process.exit(4);for(const k of [1,2]){fs.mkdirSync(path.join(d,'affected-tests-reads-main-'+k),{recursive:true});fs.writeFileSync(path.join(d,'affected-tests-reads-main-'+k,'r.json'),JSON.stringify({schema:'${READS_SCHEMA}',commit:x.sha,shard:k+'/2',tests:{['t'+k]:{reads:{}}}}));}process.exit(0);}
process.exit(1);
`,0o755);
 const env={...process.env,PATH:`${bin}${path.delimiter}${process.env.PATH}`};
 // Two ancestors have a record: the nearer one (3 back) is taken, both shards merged.
 stand([{sha:shas.at(-11),run:11},{sha:shas.at(-4),run:4}]);
 const r=fetchRecord(root,newest,{env});
 assert.deepEqual([r.commit,r.distance],[shas.at(-4),3]);
 assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(r.file,'utf8')).tests),['t1','t2']);
 // Kept: the same base asks gh only for the list, the download is not repeated; at the ancestor itself, nothing.
 fs.writeFileSync(calls,'');
 assert.equal(fetchRecord(root,newest,{env}).commit,shas.at(-4));
 assert.deepEqual(fs.readFileSync(calls,'utf8').trim().split('\n'),['api']);
 fs.writeFileSync(calls,'');
 assert.equal(fetchRecord(root,shas.at(-4),{env}).distance,0);
 assert.equal(fs.readFileSync(calls,'utf8'),'');
 // The limit: a record ANCESTOR_LIMIT - 1 back is found, one ANCESTOR_LIMIT back is not (never a longer walk).
 const lim=repo(t,{'f.txt':'0\n'});
 const line=[lim.head];
 for(let i=1;i<=ANCESTOR_LIMIT;i++){write(lim.root,'f.txt',`${i}\n`);line.push(commit(lim.g,`c${i}`));}
 stand([{sha:line[0],run:7}]);
 assert.equal(fetchRecord(lim.root,line[ANCESTOR_LIMIT-1],{env}).distance,ANCESTOR_LIMIT-1);
 const far=repo(t,{'f.txt':'0\n'});
 const farLine=[far.head];
 for(let i=1;i<=ANCESTOR_LIMIT;i++){write(far.root,'f.txt',`${i}\n`);farLine.push(commit(far.g,`c${i}`));}
 stand([{sha:farLine[0],run:8}]);
 const beyond=fetchRecord(far.root,farLine[ANCESTOR_LIMIT],{env});
 assert.equal(beyond.file,null);
 assert.match(beyond.notes.join(),new RegExp(`base から ${ANCESTOR_LIMIT} commit の祖先に、CI の記録が無い`));
 // No gh (or no network): none, with why.
 const other=repo(t,{'f.txt':'x\n'});
 fs.rmSync(path.join(bin,'gh'));
 const without=fetchRecord(other.root,other.head,{env:{...process.env,PATH:bin}});
 assert.equal(without.file,null);
 assert.match(without.notes.join(),/gh で記録を探せない/);
 // The cache is in the Git directory; outside Git there is none (never a shared temp directory).
 assert.equal(cacheDir(root),path.join(fs.realpathSync(path.join(root,'.git')),'asc-affected-tests'));
 const plain=tempDir('asc-test-reads-plain-');t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 assert.equal(cacheDir(plain),null);
});

test('test-shard --record-reads writes the record of its shard when the tests pass, and none when one fails',{skip:NO_HOOKS},t=>{
 const here=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const copy=Object.fromEntries(['scripts/test-shard.mjs','scripts/test-reads.mjs','scripts/test-reads-hook.mjs'].map(f=>[f,fs.readFileSync(path.join(here,f),'utf8')]));
 const {root}=repo(t,{...copy,
  'package.json':JSON.stringify({type:'module',scripts:{test:'node --test test/test_*.mjs'}}),
  'src/a.mjs':'export const a=1;\n',
  'test/test_a.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {a} from '../src/a.mjs';\ntest('a',()=>{assert.equal(a,1);});\n",
 });
 const out=path.join(tempDir('asc-test-reads-out-'),'r.json');t.after(()=>fs.rmSync(path.dirname(out),{recursive:true,force:true}));
 const env={...process.env};delete env.NODE_TEST_CONTEXT;delete env.NODE_OPTIONS;
 const run=()=>spawnSync(process.execPath,['scripts/test-shard.mjs','1/1','--record-reads',out],{cwd:root,encoding:'utf8',env});
 const ok=run();
 assert.equal(ok.status,0,ok.stdout+ok.stderr);
 const record=JSON.parse(fs.readFileSync(out,'utf8'));
 assert.deepEqual([record.schema,record.shard],[READS_SCHEMA,'1/1']);
 assert.deepEqual(Object.keys(record.tests),['test/test_a.mjs']);
 assert(record.tests['test/test_a.mjs'].reads['read:src/a.mjs'],JSON.stringify(record.tests));
 fs.rmSync(out);
 write(root,'src/a.mjs','export const a=2;\n');
 const failed=run();
 assert.equal(failed.status,1,failed.stdout+failed.stderr);
 assert.equal(fs.existsSync(out),false,'a failed shard leaves no record');
});
