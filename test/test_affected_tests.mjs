/**
 * The check of the tests a change reaches (scripts/affected-tests.mjs; while editing, and before a commit in this repository): only the test files the change reaches, by the union of
 * the static edges and, for a test whose reads are measured and hold at the base, what it read (#2839); every test file whenever it cannot narrow safely.
 * Its output always says how many of all it chose and whether the whole suite has run; a selection of none runs all (#2599).
 * A selection miss found in a CI run of everything (audit) is recorded, and from then on it stops narrowing.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CONFIG_FILE,LOCAL_SLOTS,LOCAL_WAIT_MS,audit,countLine,failedTestFiles,localJobs,localSlotEnv,main,shareJobs,BDD_SUITE,npmTestFiles,readConfig,report,select} from '../scripts/affected-tests.mjs';
import {testSlotLease} from '../src/test-slots.mjs';
import {defaultConcurrency} from '../scripts/bdd-run.mjs';
import {READS_SCHEMA,idIn,treeAt} from '../scripts/test-reads.mjs';
import {bddKey} from '../scripts/test-reads-hook.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const SCRIPT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../scripts/affected-tests.mjs');
const CONFIG={schema:'affected-tests/v1',always:[{glob:'test/test_e2e_*.mjs',reason:'配布版を動かす'}],misses:[]};
const FILES={
 'src/a.mjs':'export function add(a,b){return a+b;}\nexport function sub(a,b){return a-b;}\n',
 'src/b.mjs':"export const LIMIT=3;\nexport function over(x){return x>LIMIT;}\n",
 'src/cli.mjs':"import {sub} from './a.mjs';\nconsole.log(sub(Number(process.argv[2]),1));\n",
 'test/test_add.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {add} from '../src/a.mjs';\ntest('adds',()=>{assert.equal(add(1,2),3);});\n",
 'test/test_limit.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {LIMIT} from '../src/b.mjs';\ntest('limit',()=>{assert.equal(LIMIT,3);});\n",
 'test/test_over.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {over} from '../src/b.mjs';\ntest('over',()=>{assert.equal(over(4),true);});\n",
 // Starts the CLI by a computed path that no string names (a named path is read as data): its static reach is incomplete, only a measurement says what it runs.
 'test/test_spawn.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';\nconst cli=String.fromCharCode(115,114,99)+'/cli.mjs';\ntest('cli',()=>{assert.equal(spawnSync(process.execPath,[cli,'3'],{encoding:'utf8'}).stdout.trim(),'2');});\n",
 'test/test_e2e_pack.mjs':"import test from 'node:test';\ntest('pack',()=>{});\n",
 'test/helpers/h.mjs':'export const h=1;\n',
 'test/native/n.mjs':'export const n=1;\n',
 'docs/x.md':'# x\n',
 'package.json':JSON.stringify({type:'module',scripts:{test:'node --test test/test_*.mjs'}}),
 '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],test:['test/test_*.mjs','test/native/*.mjs'],'test-helper':['test/helpers/**'],doc:['docs/**'],config:['package.json','.agent-skill-chain/**/*.json']}}),
 [CONFIG_FILE]:JSON.stringify(CONFIG),
};
const ALL=['test/test_add.mjs','test/test_e2e_pack.mjs','test/test_limit.mjs','test/test_over.mjs','test/test_spawn.mjs'];
const write=(root,file,text)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);};
/** A repository with FILES committed as the base; the change is made in the working tree. */
function repo(t,files=FILES){
 const root=tempDir('asc-affected-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const [file,text] of Object.entries(files))write(root,file,text);
 const g=(...args)=>{const p=spawnSync('git',args,{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 g('init','-q');g('add','-A');g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm','base');
 const base=g('rev-parse','HEAD');
 return {root,base,g,env:{ASC_FN_TEST_BASE:base}};
}
const chosen=r=>r.selected.map(s=>s.file);
const whyOf=(r,file)=>r.selected.find(s=>s.file===file)?.why??[];

test('a function body changed: only the tests that reach it, the always list and the incomplete ones, counted against all',t=>{
 const {root,env}=repo(t);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const r=select(root,{env});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(r.all,ALL);
 assert.deepEqual(chosen(r),['test/test_add.mjs','test/test_e2e_pack.mjs','test/test_spawn.mjs']);
 assert.deepEqual(r.targets,['function:src/a.mjs#add']);
 assert.deepEqual(whyOf(r,'test/test_add.mjs'),['静的な線']);
 assert(whyOf(r,'test/test_e2e_pack.mjs')[0].startsWith('always'));
 assert(whyOf(r,'test/test_spawn.mjs')[0].startsWith('spawn・動的 import'),'without a measurement an incomplete test is always chosen');
 // The working tree is read, not HEAD: the change above is not committed.
 assert.equal(countLine(r),'選んだ 3 件 / 全 5 件、全部は未実行');
 const text=report(r);
 assert.match(text,/選んだ 3 件 \/ 全 5 件、全部は未実行/);
 assert.match(text,/全部の試験の合格ではない/);
 assert.match(text,/選んだ file の一覧でなく、この命令（node scripts\/affected-tests\.mjs --run）を渡す/);
});

test('a change outside the functions (a constant) makes the whole file changed: its importers are chosen too',t=>{
 const {root,env}=repo(t);
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('LIMIT=3','LIMIT=4'));
 const r=select(root,{env});
 assert.deepEqual(r.fallback,[]);
 assert(chosen(r).includes('test/test_limit.mjs'),'a test that imports only the constant');
 assert(chosen(r).includes('test/test_over.mjs'));
 assert(!chosen(r).includes('test/test_add.mjs'));
 assert(r.notes.some(n=>n.includes('関数の外が変わった')));
 // Only the body of over changed: the constant's test is not chosen.
 const only=repo(t);
 write(only.root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const narrow=select(only.root,{env:only.env});
 assert.deepEqual(chosen(narrow).filter(f=>!['test/test_e2e_pack.mjs','test/test_spawn.mjs'].includes(f)),['test/test_over.mjs']);
});

test('a function removed and a new file make every unit of the file changed',t=>{
 const {root,env}=repo(t);
 write(root,'src/a.mjs','export function add(a,b){return a+b;}\n');
 const r=select(root,{env});
 assert(r.notes.some(n=>n.includes('消えた関数がある')));
 assert(chosen(r).includes('test/test_add.mjs'),'the unchanged add is chosen too: the file is whole');
 const fresh=repo(t);
 write(fresh.root,'src/c.mjs','export function c(){return 1;}\n');
 write(fresh.root,'test/test_add.mjs',FILES['test/test_add.mjs']+"import {c} from '../src/c.mjs';\ntest('c',()=>{assert.equal(c(),1);});\n");
 const n=select(fresh.root,{env:fresh.env});
 assert.deepEqual(n.fallback,[]);
 assert(n.notes.some(x=>x.includes('base に無い file')));
 assert.deepEqual(whyOf(n,'test/test_add.mjs'),['変わった試験','静的な線']);
});

test('falls back to every test file, saying why, whenever it cannot narrow safely',t=>{
 const cases=[
  ['a document',root=>write(root,'docs/x.md','# y\n'),/JS 以外の file が変わった: docs\/x\.md/],
  ['package.json',root=>write(root,'package.json',FILES['package.json'].replace('}}',',"x":"y"}}')),/JS 以外の file が変わった: package\.json/],
  ['a test helper',root=>write(root,'test/helpers/h.mjs','export const h=2;\n'),/試験の helper・fixture が変わった/],
  ['the selection itself',root=>write(root,CONFIG_FILE,JSON.stringify({...CONFIG,always:[]})),/選び方の道具かグラフの設定が変わった/],
  ['a test file npm test does not run',root=>write(root,'test/native/n.mjs','export const n=2;\n'),/npm test が流さない試験の file/],
  ['a deleted file',root=>fs.rmSync(path.join(root,'src/b.mjs')),/グラフに無い path が変わった: src\/b\.mjs（消えた）/],
  ['a file without a role',root=>write(root,'lib/x.mjs','export const x=1;\n'),/グラフに無い path が変わった: lib\/x\.mjs（役割 無し）/],
 ];
 for(const [name,change,reason] of cases){
  const {root,env}=repo(t);
  write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
  change(root);
  const r=select(root,{env});
  assert.match(r.fallback.join('\n'),reason,name);
  assert.deepEqual(chosen(r),ALL,name);
  assert.equal(countLine(r),'選んだ 5 件 / 全 5 件（全部）',name);
  assert.match(report(r),/全部の試験に倒した/,name);
 }
 // A failure to judge: no base, an unreadable configuration.
 const {root}=repo(t);
 const nobase=select(root,{env:{}});
 assert.match(nobase.fallback.join(),/判定に失敗した（.*base が分からない/);
 assert.deepEqual(chosen(nobase),ALL);
 const broken=repo(t);
 fs.writeFileSync(path.join(broken.root,CONFIG_FILE),'{');
 const b=select(broken.root,{env:broken.env});
 assert.match(b.fallback.join(),/判定に失敗した（affected-tests: .*を読めない/);
 assert.deepEqual(chosen(b),ALL);
 // npm test not of the form node --test <glob>: the whole suite cannot be named, it says so.
 const other=repo(t,{...FILES,'package.json':JSON.stringify({type:'module',scripts:{test:'vitest'}})});
 const o=select(other.root,{env:other.env});
 assert.match(o.fallback.join(),/node --test <glob> の形でない/);
 assert.equal(countLine(o),'選んだ 0 件 / 全 ? 件、全部は未実行');
});

test('the known misses of the graph: a changed listed function chooses the test files listed with it',t=>{
 const graphConfig={schema:'fn-test-graph/v1',known:[{check:'missed-function',node:'function:src/b.mjs#over',tests:['test/test_add.mjs'],reason:'線が届かない #1'}]};
 const {root,env}=repo(t,{...FILES,'.agent-skill-chain/fn-test-graph.json':JSON.stringify(graphConfig)});
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const r=select(root,{env});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(whyOf(r,'test/test_add.mjs'),['known の見落とし（function:src/b.mjs#over）']);
});

/**
 * #2839: a record of what each test read (scripts/test-reads.mjs), by the Git ids at the commit it was measured:
 * `reads` is test file → the paths it read (a path, or [kind, path]), and their ids are taken from that commit.
 */
function record(root,commit,reads,{unmeasured={}}={}){
 const tree=treeAt(root,commit);
 const tests={};
 for(const [key,list] of Object.entries(reads)){
  const out={};
  for(const item of list){const [kind,rel]=Array.isArray(item)?item:['read',item];out[`${kind}:${rel}`]=idIn(tree,kind,rel);}
  tests[key]={reads:out,...(unmeasured[key]?{unmeasured:[unmeasured[key]]}:{})};
 }
 const file=path.join(tempDir('asc-affected-rec-'),'reads.json');
 fs.writeFileSync(file,JSON.stringify({schema:READS_SCHEMA,commit,tests}));
 return file;
}
const READS={
 'test/test_add.mjs':['test/test_add.mjs','src/a.mjs'],
 'test/test_limit.mjs':['test/test_limit.mjs','src/b.mjs'],
 'test/test_over.mjs':['test/test_over.mjs','src/b.mjs'],
 'test/test_spawn.mjs':['test/test_spawn.mjs','src/cli.mjs','src/a.mjs'],
 'test/test_e2e_pack.mjs':['test/test_e2e_pack.mjs'],
};

test('a record of what each test read: a test whose reads all hold at the base is chosen only when it read a changed file',t=>{
 const {root,base,env}=repo(t);
 const m=record(root,base,READS);
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const r=select(root,{env,measurement:m});
 assert.deepEqual(r.fallback,[]);
 // The spawn test is incomplete statically, but its reads are measured and it did not read src/b.mjs.
 assert.deepEqual(chosen(r),['test/test_e2e_pack.mjs','test/test_limit.mjs','test/test_over.mjs']);
 assert.deepEqual(whyOf(r,'test/test_over.mjs'),['実測で読んだ file が変わった（src/b.mjs）','静的な線'],'the static edges stay for a measured test');
 assert.deepEqual({valid:r.measurement.valid,stale:r.measurement.stale,keys:r.measurement.keys},{valid:5,stale:0,keys:5});
 assert.match(report(r),/実測: .*読んだ file が base と同じ試験 5 \/ 5/);
 // What only a run shows: the spawn test reads src/a.mjs through the CLI, with no static edge from it.
 write(root,'src/b.mjs',FILES['src/b.mjs']);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a-b','-b+a'));
 assert.deepEqual(chosen(select(root,{env,measurement:m})),['test/test_add.mjs','test/test_e2e_pack.mjs','test/test_spawn.mjs']);
 // A new file it reads (created by the change, missing at the measurement) chooses it too.
 const created=record(root,base,{...READS,'test/test_limit.mjs':[...READS['test/test_limit.mjs'],'src/new.mjs']});
 write(root,'src/a.mjs',FILES['src/a.mjs']);
 write(root,'src/new.mjs','export const n=1;\n');
 write(root,'test/test_limit.mjs',FILES['test/test_limit.mjs']);
 const n=select(root,{env,measurement:created});
 assert(chosen(n).includes('test/test_limit.mjs'),'a read of a missing path is chosen when the change creates it');
});

test('a test whose own side branches on where it runs is chosen as with no record: a skip or CI variable always, the platform on another one',t=>{
 const files={...FILES,
  'test/test_over.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {over} from '../src/b.mjs';\ntest('over',{skip:process.env.ASC_TEST_CGROUP?false:'no cgroup'},()=>{assert.equal(over(4),true);});\n",
  'test/helpers/os.mjs':"export const win=process.platform==='win32';\n",
  'test/test_limit.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {LIMIT} from '../src/b.mjs';import {win} from './helpers/os.mjs';\ntest('limit',()=>{assert.equal(LIMIT,win?3:3);});\n",
 };
 const {root,base,env}=repo(t,files);
 const m=record(root,base,READS);
 const rec=JSON.parse(fs.readFileSync(m,'utf8'));
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const other=path.join(path.dirname(m),'other.json');fs.writeFileSync(other,JSON.stringify({...rec,platform:'plan9-x64'}));
 const here=path.join(path.dirname(m),'here.json');fs.writeFileSync(here,JSON.stringify({...rec,platform:`${process.platform}-${process.arch}`}));
 const o=select(root,{env,measurement:other});
 assert.match(o.stale['test/test_over.mjs'],/試験の側（test\/test_over\.mjs）が動く場所で分かれる（skip/);
 assert.match(o.stale['test/test_limit.mjs'],/試験の側（test\/helpers\/os\.mjs）が動く場所で分かれる（process\.platform）/);
 const h=select(root,{env,measurement:here});
 assert.match(h.stale['test/test_over.mjs'],/skip/,'a skip decided at run time, on any machine');
 assert.equal(h.stale['test/test_limit.mjs'],undefined,'the same platform: the platform branch takes the same way');
 assert.equal(o.measurement.valid+o.measurement.stale,5);
});

test('a read that differs at the base, or a test measured only in part, is unmeasured: only that test is chosen as with no record',t=>{
 const {root,base,g,env}=repo(t);
 const m=record(root,base,READS,{unmeasured:{'test/test_over.mjs':'実測の env なしで node を起動した'}});
 // The base moves on: src/cli.mjs differs from the measurement, so the spawn test (which read it) is unmeasured.
 write(root,'src/cli.mjs',FILES['src/cli.mjs']+'// moved\n');
 g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qam','moved');
 const moved=g('rev-parse','HEAD');
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const r=select(root,{env:{ASC_FN_TEST_BASE:moved},measurement:m});
 assert.deepEqual(r.fallback,[],'an old record is never a reason to run everything');
 assert.deepEqual({valid:r.measurement.valid,stale:r.measurement.stale},{valid:3,stale:2});
 assert.equal(r.stale['test/test_spawn.mjs'],'src/cli.mjs が測った時と違う');
 assert.match(r.stale['test/test_over.mjs'],/測り切れなかった/);
 assert(whyOf(r,'test/test_spawn.mjs')[0].startsWith('spawn・動的 import（実測が無いか'),'unmeasured: incomplete, chosen always');
 assert(chosen(r).includes('test/test_over.mjs'),'unmeasured: chosen by its static edge');
 assert(!chosen(r).includes('test/test_add.mjs'),'still measured: not chosen');
 // A record that cannot be read is a failure to judge.
 const bad=path.join(path.dirname(m),'bad.json');fs.writeFileSync(bad,'{"schema":"other"}');
 assert.match(select(root,{env,measurement:bad}).fallback.join(),/判定に失敗した（.*schema/);
 void base;
});

/** A repository with a BDD suite: features under test/features/<layer>, their steps under test/steps/<layer>. */
const BDD_FILES={...FILES,
 'test/test_bdd_suite.mjs':"import test from 'node:test';\ntest('bdd',()=>{});\n",
 'test/features/unit/f_add.feature':'Feature: add\n',
 'test/features/unit/f_limit.feature':'Feature: limit\n',
 'test/features/unit/f_read.feature':'Feature: read\n',
 'test/steps/unit/f_add.steps.mjs':"import {add} from '../../../src/a.mjs';\nexport function step(){return add(1,2);}\n",
 'test/steps/unit/f_limit.steps.mjs':"import {LIMIT} from '../../../src/b.mjs';\nexport function step(){return LIMIT;}\n",
 // Names a file of the repository: read as data.
 'test/steps/unit/f_read.steps.mjs':"import fs from 'node:fs';\nexport function step(){return fs.readFileSync('docs/x.md','utf8')+fs.readFileSync('src/cli.mjs','utf8');}\n",
 'test/native/n.mjs':'export const n=1;\n',
 '.github/workflows/native.yml':'jobs: {n: {steps: [{run: node test/native/n.mjs}]}}\n',
 '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],test:['test/test_*.mjs','test/native/*.mjs','test/steps/**'],'test-helper':['test/helpers/**'],doc:['docs/**','test/features/**'],config:['package.json','.agent-skill-chain/**/*.json','.github/**']}}),
 [CONFIG_FILE]:JSON.stringify({...CONFIG,direct:[{glob:'test/native/*.mjs',workflow:'.github/workflows/native.yml',reason:'CI が直接流す'}]}),
};
const BDD_ALL=[...ALL,BDD_SUITE].sort();

test('a step definition the change reaches, or a changed step or feature, runs only its feature of the BDD suite (by the names)',t=>{
 const {root,env}=repo(t,BDD_FILES);
 write(root,'src/b.mjs',BDD_FILES['src/b.mjs'].replace('LIMIT=3','LIMIT=4'));
 const r=select(root,{env});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(r.bdd.features,['test/features/unit/f_limit.feature']);
 assert.deepEqual(r.bdd.why['test/features/unit/f_limit.feature'],['step に変更が届く（test/steps/unit/f_limit.steps.mjs）']);
 assert.deepEqual(whyOf(r,BDD_SUITE),['BDD の feature 1 / 3 件']);
 assert.match(countLine(r),/BDD の feature 1 \/ 3 件、全部は未実行/);
 assert.match(report(r),/ {2}- test\/features\/unit\/f_limit\.feature（step に変更が届く/);
 // A step that reads a file of the repository by name: its feature, when that file changes.
 write(root,'src/b.mjs',BDD_FILES['src/b.mjs']);
 write(root,'src/cli.mjs',BDD_FILES['src/cli.mjs'].replace('1)','2)'));
 assert.deepEqual(select(root,{env}).bdd.features,['test/features/unit/f_read.feature']);
 // A changed step file and a changed feature file: that feature alone.
 write(root,'src/cli.mjs',BDD_FILES['src/cli.mjs']);
 write(root,'test/steps/unit/f_add.steps.mjs',BDD_FILES['test/steps/unit/f_add.steps.mjs']+'\n');
 write(root,'test/features/unit/f_limit.feature','Feature: limit\n\n');
 const c=select(root,{env});
 assert.deepEqual(c.fallback,[]);
 assert.deepEqual(c.bdd.features,['test/features/unit/f_add.feature','test/features/unit/f_limit.feature']);
 assert.deepEqual(c.bdd.why['test/features/unit/f_limit.feature'],['変わった feature']);
 // A file CI runs itself (direct) that the change reaches, or that changed: left to CI, no fallback.
 write(root,'test/native/n.mjs','export const n=2;\n');
 const d=select(root,{env});
 assert.deepEqual(d.fallback,[]);
 assert(d.notes.some(n=>n.startsWith('test/native/n.mjs: npm test の外で CI が流す')));
 // The suite chosen for itself (a changed suite file) runs every feature: all of it.
 write(root,BDD_SUITE,BDD_FILES[BDD_SUITE]+'\n');
 const s=select(root,{env});
 assert.deepEqual(s.bdd.features.length,3);
 assert.equal(s.bdd.every,'変わった試験');
});

test('--run passes the chosen features to the BDD suite (the others do not run), and every feature when all are chosen',t=>{
 const seen=path.join(tempDir('asc-affected-bdd-'),'features.txt');t.after(()=>fs.rmSync(path.dirname(seen),{recursive:true,force:true}));
 // The suite of the fixture writes what it was given to run.
 const suite=`import test from 'node:test';import fs from 'node:fs';\ntest('bdd',()=>{fs.writeFileSync(${JSON.stringify(seen)},process.env.ASC_BDD_FEATURES??'every');});\n`;
 const {root,base}=repo(t,{...BDD_FILES,[BDD_SUITE]:suite});
 write(root,'src/a.mjs',BDD_FILES['src/a.mjs'].replace('a+b','b+a'));
 const env={...process.env,ASC_FN_TEST_BASE:base,ASC_TEST_SLOTS:'0'};delete env.NODE_TEST_CONTEXT;
 const run=()=>spawnSync(process.execPath,[SCRIPT,'--root',root,'--run','--jobs','1'],{encoding:'utf8',env});
 const one=run();
 assert.equal(one.status,0,one.stdout+one.stderr);
 assert.match(one.stdout,/BDD の feature 1 \/ 3 件/);
 assert.deepEqual(JSON.parse(fs.readFileSync(seen,'utf8')),['test/features/unit/f_add.feature']);
 // A changed suite file chooses every feature: no list is passed.
 write(root,BDD_SUITE,suite+'\n');
 const all=run();
 assert.equal(all.status,0,all.stdout+all.stderr);
 assert.equal(fs.readFileSync(seen,'utf8'),'every');
 // Nothing chosen (no always entry, no change, the spawn test measured): --run runs every file, and the suite every feature (no empty list).
 const empty=repo(t,{...BDD_FILES,[BDD_SUITE]:suite,[CONFIG_FILE]:JSON.stringify({...JSON.parse(BDD_FILES[CONFIG_FILE]),always:[]})});
 fs.rmSync(seen);
 const nothing=spawnSync(process.execPath,[SCRIPT,'--root',empty.root,'--run','--jobs','1','--measurement',record(empty.root,empty.base,READS)],{encoding:'utf8',env:{...env,ASC_FN_TEST_BASE:empty.base}});
 assert.equal(nothing.status,0,nothing.stdout+nothing.stderr);
 assert.match(nothing.stdout,/--run は全部の試験/);
 assert.equal(fs.readFileSync(seen,'utf8'),'every');
});

test('--fetch takes the record of the base with gh, uses it and says which one; with no record it selects as before',{skip:process.platform==='win32'?'a stand-in gh written as a POSIX script':false},t=>{
 const {root,base}=repo(t);
 const m=record(root,base,READS);
 const bin=tempDir('asc-affected-gh-');t.after(()=>fs.rmSync(bin,{recursive:true,force:true}));
 write(bin,'gh',`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path');const a=process.argv.slice(2);
if(a[0]==='api'){process.stdout.write(JSON.stringify({artifacts:[{name:'affected-tests-reads-main-1',expired:false,workflow_run:{id:9,head_sha:${JSON.stringify(base)}}}]}));process.exit(0);}
if(a[0]==='run'&&a[1]==='download'){const d=path.join(a[a.indexOf('--dir')+1],'affected-tests-reads-main-1');fs.mkdirSync(d,{recursive:true});fs.copyFileSync(${JSON.stringify(m)},path.join(d,'r.json'));process.exit(0);}
process.exit(1);
`);
 fs.chmodSync(path.join(bin,'gh'),0o755);
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const env={...process.env,ASC_FN_TEST_BASE:base,PATH:`${bin}${path.delimiter}${process.env.PATH}`};
 const got=JSON.parse(spawnSync(process.execPath,[SCRIPT,'--root',root,'--fetch','--json'],{encoding:'utf8',env}).stdout);
 assert.deepEqual(got.selected.map(s=>s.file),['test/test_e2e_pack.mjs','test/test_limit.mjs','test/test_over.mjs'],'measured: the spawn test is not chosen');
 assert(got.notes.includes(`実測: base の 0 代前の ${base} の記録を使う`),got.notes.join('\n'));
 // No gh: no record, the incomplete spawn test is chosen as before.
 fs.rmSync(path.join(bin,'gh'));
 fs.rmSync(path.join(root,'.git','asc-affected-tests'),{recursive:true,force:true});
 const none=JSON.parse(spawnSync(process.execPath,[SCRIPT,'--root',root,'--fetch','--json'],{encoding:'utf8',env:{...env,PATH:`${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`}}).stdout);
 assert(none.selected.some(s=>s.file==='test/test_spawn.mjs'));
 assert(none.notes.some(n=>n.startsWith('実測: gh で記録を探せない')),none.notes.join('\n'));
});

test('a direct entry the workflow does not name, or that names no file, falls back',t=>{
 const {root,env}=repo(t,{...BDD_FILES,'.github/workflows/native.yml':'jobs: {}\n'});
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 assert.match(select(root,{env}).fallback.join(),/direct の test\/native\/n\.mjs を \.github\/workflows\/native\.yml が流していない/);
 const none=repo(t,{...BDD_FILES,[CONFIG_FILE]:JSON.stringify({...CONFIG,direct:[{glob:'test/x/*.mjs',workflow:'.github/workflows/native.yml',reason:'r'}]})});
 write(none.root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 assert.match(select(none.root,{env:none.env}).fallback.join(),/direct の test\/x\/\*\.mjs に当たる file が無い/);
});

test('the features of the BDD suite by their measured reads; the suite\'s own reads run every feature, or only its check for its data',t=>{
 const {root,base,env}=repo(t,BDD_FILES);
 const feature=f=>bddKey(`test/features/unit/${f}.feature`);
 const reads={...READS,
  [BDD_SUITE]:[BDD_SUITE,['list','test/features/unit'],'test/steps/unit/f_add.steps.mjs','scripts-or-src-of-the-runner.mjs','src/cli.mjs'],
  [feature('f_add')]:['test/features/unit/f_add.feature','test/steps/unit/f_add.steps.mjs','src/a.mjs'],
  [feature('f_limit')]:['test/features/unit/f_limit.feature','test/steps/unit/f_limit.steps.mjs','src/b.mjs'],
  [feature('f_read')]:['test/features/unit/f_read.feature','test/steps/unit/f_read.steps.mjs','docs/x.md'],
 };
 const m=record(root,base,reads);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const r=select(root,{env,measurement:m});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(r.bdd.features,['test/features/unit/f_add.feature'],'the measured suite is not incomplete, and only f_add read src/a.mjs');
 // The suite read a step file for its check: the check alone for that, with the feature that read it.
 write(root,'src/a.mjs',FILES['src/a.mjs']);
 write(root,'test/steps/unit/f_add.steps.mjs',BDD_FILES['test/steps/unit/f_add.steps.mjs']+'\n');
 const s=select(root,{env,measurement:m});
 assert.deepEqual([s.bdd.every,s.bdd.features],[null,['test/features/unit/f_add.feature']]);
 // Only the suite's data changed (a new feature file it lists, no feature read it): its check alone, no feature.
 write(root,'test/steps/unit/f_add.steps.mjs',BDD_FILES['test/steps/unit/f_add.steps.mjs']);
 write(root,'test/features/unit/f_new.feature','Feature: new\n');
 const k=select(root,{env,measurement:m});
 assert.deepEqual([k.bdd.features,k.bdd.checkOnly],[['test/features/unit/f_new.feature'],false],'an unmeasured new feature runs by its own file');
 fs.rmSync(path.join(root,'test/features/unit/f_new.feature'));
 // A file the suite's runner read changed: every feature.
 write(root,'src/cli.mjs',FILES['src/cli.mjs'].replace('1)','2)'));
 const e=select(root,{env,measurement:m});
 assert.equal(e.bdd.features.length,3);
 assert.match(e.bdd.every,/suite の実測で読んだ file が変わった（src\/cli\.mjs）/);
 assert.equal(countLine(e),`選んだ ${chosen(e).length} 件 / 全 ${BDD_ALL.length} 件、BDD の feature 3 / 3 件、全部は未実行`);
});

test('audit: a feature CI failed that a selection of some features did not run is a miss',t=>{
 const {root,env}=repo(t,BDD_FILES);
 write(root,'src/b.mjs',BDD_FILES['src/b.mjs'].replace('LIMIT=3','LIMIT=4'));
 const fine=audit(root,{env,log:'✖ test/features/unit/f_limit.feature (12ms)\n'});
 assert.deepEqual(fine.misses,[]);
 const r=audit(root,{env,log:'  ✖ test/features/unit/f_add.feature (12ms)\nnot ok 1 - test/test_bdd_suite.mjs\n'});
 assert.deepEqual(r.misses,['test/features/unit/f_add.feature']);
 assert.equal(readConfig(root).misses[0].file,'test/features/unit/f_add.feature');
});

test('the failed test files of a node --test log: the place of a failed test, a file that failed whole, TAP',()=>{
 const log=[
  '2026-12-27T01:00:00.0000000Z ✖ failing tests:',
  '2026-12-27T01:00:00.0000000Z test at /home/runner/work/AGENTS.md/AGENTS.md/test/test_over.mjs:2:1',
  '2026-12-27T01:00:00.0000000Z ✖ over (1.2ms)',
  'test at file:///Users/x/repo/test/test_add.mjs:3:5',
  '✖ test/test_limit.mjs (120ms)',
  'not ok 4 - /tmp/r/test/test_spawn.mjs',
  '✔ test/test_e2e_pack.mjs (5ms)',
  'ok 5 - test/test_e2e_pack.mjs',
 ].join('\n');
 assert.deepEqual(failedTestFiles(log),{files:['test/test_add.mjs','test/test_limit.mjs','test/test_over.mjs','test/test_spawn.mjs'],features:[],failing:true});
 assert.deepEqual(failedTestFiles('✔ all passed\nℹ fail 0\n'),{files:[],features:[],failing:false});
 // A Windows job writes \ in its paths.
 assert.deepEqual(failedTestFiles('test at D:\\a\\AGENTS.md\\AGENTS.md\\test\\test_host_execution.mjs:10:3\n').files,['test/test_host_execution.mjs']);
 // Failures reported, no file named: failing, with no file (audit refuses it).
 assert.deepEqual(failedTestFiles('ℹ tests 9\nℹ fail 3\n'),{files:[],features:[],failing:true});
});

test('audit: a test file CI failed that the selection did not choose is recorded as a miss, and then it stops narrowing',t=>{
 const {root,env}=repo(t);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 // A failure of a chosen test is no miss.
 const fine=audit(root,{env,log:'test at /w/test/test_add.mjs:2:1\n'});
 assert.deepEqual([fine.failed,fine.misses],[['test/test_add.mjs'],[]]);
 assert.deepEqual(readConfig(root).misses,[]);
 // test_over was not chosen; CI failed it: a miss.
 const now=new Date('2026-12-27T00:00:00Z');
 const r=audit(root,{env,log:'test at /w/test/test_over.mjs:2:1\n',now});
 assert.deepEqual(r.misses,['test/test_over.mjs']);
 const misses=readConfig(root).misses;
 assert.equal(misses.length,1);
 assert.equal(misses[0].file,'test/test_over.mjs');
 assert.equal(misses[0].found,'2026-12-27 09:00:00 JST');
 // The record stops narrowing for every later change (the configuration itself changed here, and with it committed).
 const after=select(root,{env});
 assert.match(after.fallback.join(),/選び漏れの記録がある.*test\/test_over\.mjs/);
 assert.deepEqual(chosen(after),ALL);
 const committed=repo(t,{...FILES,[CONFIG_FILE]:fs.readFileSync(path.join(root,CONFIG_FILE),'utf8')});
 write(committed.root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const held=select(committed.root,{env:committed.env});
 assert.deepEqual(held.fallback.length,1);
 assert.match(held.fallback[0],/選び漏れの記録がある/);
 // A selection that fell back chose everything: nothing it missed.
 const all=audit(committed.root,{env:committed.env,log:'test at /w/test/test_over.mjs:2:1\n'});
 assert.deepEqual(all.misses,[]);
 // A log that reports failures but names no file cannot be audited: it is refused, never read as "no miss".
 assert.throws(()=>audit(root,{env,log:'ℹ tests 9\nℹ fail 3\n'}),/失敗を示すが、落ちた試験の file を読めない/);
});

test('the CLI: the count line always, --run runs only the chosen files and passes on their exit code, audit exits 2 on a miss',t=>{
 const {root,base}=repo(t);
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const env={...process.env,ASC_FN_TEST_BASE:base};
 const run=args=>spawnSync(process.execPath,[SCRIPT,'--root',root,...args],{encoding:'utf8',env});
 const list=run([]);
 assert.equal(list.status,0,list.stderr);
 assert.match(list.stdout,/選んだ 3 件 \/ 全 5 件、全部は未実行/);
 const ran=run(['--run','--jobs','1']);
 assert.equal(ran.status,0,ran.stdout+ran.stderr);
 assert.match(ran.stdout,/# tests 3\b|ℹ tests 3\b/);
 assert.match(ran.stdout,/選んだ 3 件 \/ 全 5 件、全部は未実行（流すのに/);
 write(root,'src/b.mjs',FILES['src/b.mjs'].replace('x>LIMIT','x<LIMIT'));
 const failing=run(['--run']);
 assert.equal(failing.status,1,'a chosen test failed');
 const json=JSON.parse(run(['--json']).stdout);
 assert.equal(json.count,'選んだ 3 件 / 全 5 件、全部は未実行');
 const log=path.join(tempDir('asc-affected-log-'),'ci.log');
 fs.writeFileSync(log,'test at /w/test/test_add.mjs:2:1\n');
 const a=spawnSync(process.execPath,[SCRIPT,'audit','--root',root,'--log',log],{encoding:'utf8',env});
 assert.equal(a.status,2,a.stdout+a.stderr);
 assert.match(a.stdout,/選び漏れ）: test\/test_add\.mjs/);
 const again=spawnSync(process.execPath,[SCRIPT,'audit','--root',root,'--log',log],{encoding:'utf8',env,input:''});
 fs.writeFileSync(log,'ℹ fail 2\n');
 const unread=spawnSync(process.execPath,[SCRIPT,'audit','--root',root,'--log',log],{encoding:'utf8',env});
 assert.equal(unread.status,1,unread.stdout+unread.stderr);
 assert.equal(again.status,0,'the miss is already recorded: the selection falls back, nothing more is missed');
 // No list of every test file (npm test not node --test <glob>): nothing chosen is no pass, with or without --run.
 const other=repo(t,{...FILES,'package.json':JSON.stringify({type:'module',scripts:{test:"node --test 'test/test_*.mjs'"}})});
 for(const args of [[],['--run']]){
  const r=spawnSync(process.execPath,[SCRIPT,'--root',other.root,...args],{encoding:'utf8',env:{...process.env,ASC_FN_TEST_BASE:other.base}});
  assert.equal(r.status,1,args.join(' ')+r.stdout+r.stderr);
  assert.match(r.stderr,/全部の試験を決められない/);
  assert.match(r.stdout,/選んだ 0 件 \/ 全 \? 件、全部は未実行/);
 }
 assert.equal(main(['--bogus'],{stdout:{write(){}},stderr:{write(){}}}),1);
 assert.equal(main(['audit'],{stdout:{write(){}},stderr:{write(){}}}),1,'audit needs a log');
});

test('the test files of npm test are the globs of node --test',t=>{
 const {root}=repo(t);
 assert.deepEqual(npmTestFiles(root,[...Object.keys(FILES)].sort()),ALL);
});

test('the code of the selection is the selector and all it imports: a change to a file it imports through others falls back',t=>{
 const files={...FILES,
  'scripts/affected-tests.mjs':"import {dep} from '../src/dep.mjs';\nexport const run=()=>dep();\n",
  'src/dep.mjs':"export {deep as dep} from './deep.mjs';\n",
  'src/deep.mjs':'export function deep(){return 1;}\n',
  '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],script:['scripts/**'],test:['test/test_*.mjs','test/native/*.mjs'],'test-helper':['test/helpers/**'],doc:['docs/**'],config:['package.json','.agent-skill-chain/**/*.json']}}),
 };
 const {root,env}=repo(t,files);
 write(root,'src/deep.mjs','export function deep(){return 2;}\n');
 assert.match(select(root,{env}).fallback.join(),/選び方の道具かグラフの設定が変わった: src\/deep\.mjs/);
 // A source the selection does not import narrows.
 const other=repo(t,files);
 write(other.root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 assert.deepEqual(select(other.root,{env:other.env}).fallback,[]);
});

test('an always entry that matches no test file of npm test falls back: a renamed e2e test is never dropped silently',t=>{
 const {root,env}=repo(t,{...FILES,[CONFIG_FILE]:JSON.stringify({...CONFIG,always:[...CONFIG.always,{glob:'test/test_package.mjs',reason:'改名された'}]})});
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const r=select(root,{env});
 assert.match(r.fallback.join(),/always の test\/test_package\.mjs に当たる試験の file が無い/);
 assert.deepEqual(chosen(r),ALL);
});

test('Git is read in the repository given, whatever GIT_DIR and GIT_INDEX_FILE say (a hook sets them)',t=>{
 const {root,env}=repo(t);
 const other=repo(t);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const saved={GIT_DIR:process.env.GIT_DIR,GIT_INDEX_FILE:process.env.GIT_INDEX_FILE};
 process.env.GIT_DIR=path.join(other.root,'.git');process.env.GIT_INDEX_FILE=path.join(other.root,'.git','index');
 try{
  const r=select(root,{env});
  assert.deepEqual(r.fallback,[]);
  assert.deepEqual(r.targets,['function:src/a.mjs#add'],'the base of this repository, not the other one');
 }finally{for(const [k,v] of Object.entries(saved))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('a test that reads the repository\'s own files as data, not by an edge of the graph, is chosen when they change',t=>{
 const files={...FILES,
  // Takes the repository's directory and reads every source file: chosen for any changed code file.
  'test/test_scan.mjs':"import test from 'node:test';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';\nconst root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');\ntest('scan',()=>{for(const f of fs.readdirSync(path.join(root,'s'+'rc')))fs.readFileSync(path.join(root,'s'+'rc',f));});\n",
  // The same through the current directory (npm test runs at the root) and through a call on '.'.
  'test/test_cwd.mjs':"import test from 'node:test';import fs from 'node:fs';\ntest('cwd',()=>{fs.readdirSync(process.cwd());});\n",
  'test/test_dot.mjs':"import test from 'node:test';const check=dir=>dir;\ntest('dot',()=>{check('.');'a.b'.split('.');});\n",
  // Names one file: chosen when that file changes, not for another.
  'test/test_names.mjs':"import test from 'node:test';import fs from 'node:fs';\nconst file='src/a.mjs';\ntest('names',()=>{fs.readFileSync(file,'utf8');});\n",
  // A URL from where it is, whatever it names (its own directory, a directory without '/', one file), may be walked
  // from with a string that names no path: the root.
  'test/test_url_dir.mjs':"import test from 'node:test';import path from 'node:path';import {fileURLToPath} from 'node:url';\nconst here=fileURLToPath(new URL('.',import.meta.url));\ntest('dir',()=>{void path.join(here,'..');});\n",
  'test/test_url_skills.mjs':"import test from 'node:test';import path from 'node:path';import {fileURLToPath} from 'node:url';\nconst skills=fileURLToPath(new URL('../skills',import.meta.url));\ntest('skills',()=>{void path.join(skills,'..');});\n",
  'test/test_url.mjs':"import test from 'node:test';import fs from 'node:fs';\ntest('url',()=>{fs.readFileSync(new URL('../src/a.mjs',import.meta.url),'utf8');});\n",
  // A helper that takes the directory: every test file that imports it.
  'test/helpers/root.mjs':"import path from 'node:path';\nexport const ROOT=path.resolve(import.meta.dirname,'..','..');\n",
  'test/test_via_helper.mjs':"import test from 'node:test';import {ROOT} from './helpers/root.mjs';\ntest('via',()=>{void ROOT;});\n",
 };
 const {root,env}=repo(t,files);
 write(root,'src/b.mjs',files['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 const r=select(root,{env});
 assert.deepEqual(r.fallback,[]);
 for(const f of ['test/test_scan.mjs','test/test_cwd.mjs','test/test_dot.mjs','test/test_via_helper.mjs','test/test_url_dir.mjs','test/test_url_skills.mjs','test/test_url.mjs'])assert(whyOf(r,f).some(w=>w.startsWith('リポジトリの file を読む')),f);
 assert(whyOf(r,'test/test_via_helper.mjs').some(w=>w.includes('test/helpers/root.mjs')));
 for(const f of ['test/test_names.mjs','test/test_add.mjs'])assert(!chosen(r).includes(f),`${f} reads only src/a.mjs`);
 write(root,'src/b.mjs',files['src/b.mjs']);
 write(root,'src/a.mjs',files['src/a.mjs'].replace('a-b','-b+a'));
 const a=select(root,{env});
 assert.deepEqual(whyOf(a,'test/test_names.mjs'),['リポジトリの file を読む（test/test_names.mjs が src/a.mjs を名指す）']);
 assert.deepEqual(whyOf(a,'test/test_url.mjs'),['リポジトリの file を読む（test/test_url.mjs が置き場所から読む）']);
});

// #2599 (#2681 item 10): this repository gives `node scripts/affected-tests.mjs --run` to review-run --pre-commit as
// --test-command, so a selection that chooses nothing never passes without running a test (it runs every test file),
// and a selection of every file says so (not 「全部は未実行」).
test('--run with an empty selection runs every test file; a selection of every file says it is all of them',t=>{
 const files={...FILES,[CONFIG_FILE]:JSON.stringify({...CONFIG,always:[]})};
 delete files['test/test_spawn.mjs'];
 const {root,base}=repo(t,files);
 write(root,'src/lonely.mjs','export function lonely(){return 1;}\n');
 const env={...process.env,ASC_FN_TEST_BASE:base};
 const run=args=>spawnSync(process.execPath,[SCRIPT,'--root',root,...args],{encoding:'utf8',env});
 const listed=run([]);
 assert.equal(listed.status,0,listed.stderr);
 assert.match(listed.stdout,/選んだ 0 件 \/ 全 4 件、全部は未実行/);
 const r=run(['--run','--jobs','1']);
 assert.equal(r.status,0,r.stdout+r.stderr);
 assert.match(r.stdout,/ℹ tests 4\b|# tests 4\b/,'every test file ran');
 assert.match(r.stdout,/選んだ試験が無いので、--run は全部の試験（4 件）を流す/);
 assert.match(r.stdout,/選んだ 4 件 \/ 全 4 件（全部）（流すのに/);
 assert.doesNotMatch(r.stdout,/全部は未実行/,'the output never says the whole suite has not run when it ran');
 assert.doesNotMatch(r.stdout,/全部の試験の合格ではない/,'nor that it is not the pass of every test');
 assert.doesNotMatch(r.stdout,/流す試験が無い/);
 // a fallback chooses every file: the count says it is all of them
 write(root,'docs/x.md','# y\n');
 const all=run([]);
 assert.match(all.stdout,/選んだ 4 件 \/ 全 4 件（全部）/);
 assert.doesNotMatch(all.stdout,/選んだ 4 件 \/ 全 4 件、全部は未実行/);
 assert.doesNotMatch(all.stdout,/全部の試験の合格ではない/);
 assert.match(all.stdout,/--test-command には、選んだ file の一覧でなく/);
});

// #2836: --run takes one of the machine's test slots (src/test-slots.mjs), on by default in this repository (2), and
// without --jobs runs the CPUs shared by the slots at once; a run that cannot take a slot waits, says why, and past its
// bound stops without running a test.
test('the slots are on by default here (2, bounded wait), ASC_TEST_SLOTS and the wait setting win, and --jobs shares the CPUs',()=>{
 assert.equal(LOCAL_SLOTS,2);assert.ok(LOCAL_WAIT_MS<60*60*1000,'below the one-hour testTimeoutMs of review-run');
 assert.deepEqual([localSlotEnv({}).ASC_TEST_SLOTS,localSlotEnv({}).ASC_TEST_SLOT_WAIT_MS],['2',String(LOCAL_WAIT_MS)]);
 assert.deepEqual([localSlotEnv({ASC_TEST_SLOTS:''}).ASC_TEST_SLOTS,localSlotEnv({ASC_TEST_SLOTS:'0'}).ASC_TEST_SLOTS,localSlotEnv({ASC_TEST_SLOT_WAIT_MS:'5000'}).ASC_TEST_SLOT_WAIT_MS],['2','0','5000']);
 assert.deepEqual([localJobs(2,8),localJobs(3,8),localJobs(2,1),localJobs(0,8)],[4,2,1,null]);
});

test('--run waits for a slot another run holds, stops past the bound with the reason and runs no test; with a free slot it says the wait',t=>{
 const {root,base}=repo(t);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const slots=tempDir('asc-affected-slots-');t.after(()=>fs.rmSync(slots,{recursive:true,force:true}));
 const env={...process.env,ASC_FN_TEST_BASE:base,ASC_TEST_SLOTS:'1',ASC_TEST_SLOT_WAIT_MS:'1000',ASC_TEST_SLOT_DIR:slots};
 delete env.NODE_TEST_CONTEXT;delete env.ASC_TEST_SLOT_HELD;
 const run=()=>spawnSync(process.execPath,[SCRIPT,'--root',root,'--run'],{encoding:'utf8',env});
 const holder=testSlotLease({env,report:()=>{}});holder.hold();
 let r;try{r=run();}finally{holder.release();}
 assert.equal(r.status,1,r.stdout+r.stderr);
 assert.match(r.stderr,/試験の枠を待っている（同じ機械で同時に試験を流す数1を、1本が使っている/,'the reason of the wait');
 assert.match(r.stderr,/試験の枠を0分1秒待っても取れなかった.*試験は実行していない/);
 assert.doesNotMatch(r.stdout,/ℹ tests|# tests/,'no test ran');
 const ok=run();
 assert.equal(ok.status,0,ok.stdout+ok.stderr);
 assert.match(ok.stdout,/試験の枠の待ち0分0秒（同時に流す数1、試験の開始時に1本）。同じ機械の試験の数を抑えるため/);
 assert.match(ok.stdout,/ℹ tests \d+|# tests \d+/,'the tests ran (node:test prints either form by version)');
 assert.deepEqual(fs.readdirSync(slots).filter(n=>n.startsWith('slot-')),[],'the slot is freed after the run');
});

// Review 001 M1: the BDD suite file starts its own cucumber processes; they count within the run's share of the CPUs.
test('with the BDD suite chosen, its cucumber processes and the other files share the jobs of the run',t=>{
 assert.equal(BDD_SUITE,'test/test_bdd_suite.mjs');
 for(const jobs of [1,2,3,4,7,8]){
  const s=shareJobs(jobs,true);
  assert.ok(s.files>=1&&s.bdd>=1);assert.equal((s.files-1)+s.bdd,jobs,`jobs ${jobs}: the other files and the cucumber processes are jobs`);
  assert.deepEqual(shareJobs(jobs,false),{files:jobs,bdd:null});
 }
 assert.equal(defaultConcurrency({ASC_BDD_CONCURRENCY:'3'}),3);
 for(const v of [undefined,'','0','-1','x','2.5'])assert.ok(defaultConcurrency({ASC_BDD_CONCURRENCY:v})>=1);
 assert.equal(defaultConcurrency({}),defaultConcurrency({ASC_BDD_CONCURRENCY:'0'}));
 const {root,base}=repo(t);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const seen=path.join(root,'..','bdd-env.txt');t.after(()=>fs.rmSync(seen,{force:true}));
 write(root,BDD_SUITE,`import test from 'node:test';import fs from 'node:fs';\ntest('bdd',()=>{fs.writeFileSync(${JSON.stringify(seen)},String(process.env.ASC_BDD_CONCURRENCY));});\n`);
 const slots=tempDir('asc-affected-slots-');t.after(()=>fs.rmSync(slots,{recursive:true,force:true}));
 const env={...process.env,ASC_FN_TEST_BASE:base,ASC_TEST_SLOT_DIR:slots};
 delete env.NODE_TEST_CONTEXT;delete env.ASC_TEST_SLOT_HELD;delete env.ASC_TEST_SLOTS;delete env.ASC_BDD_CONCURRENCY;
 const r=spawnSync(process.execPath,[SCRIPT,'--root',root,'--run','--jobs','4'],{encoding:'utf8',env});
 assert.equal(r.status,0,r.stdout+r.stderr);
 assert.equal(fs.readFileSync(seen,'utf8'),'3','the suite got its share (4 jobs: 2 files at once, 3 cucumber processes)');
 assert.match(r.stdout,/同時に流す試験の process 4（file 2、うち test\/test_bdd_suite\.mjs の cucumber 3）/);
});
