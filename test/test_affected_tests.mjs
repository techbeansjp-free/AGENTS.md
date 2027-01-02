/**
 * The check of the tests a change reaches (scripts/affected-tests.mjs; while editing, and before a commit in this repository): only the test files the change reaches, by the union of
 * the static edges and a measurement of the function-level graph; every test file whenever it cannot narrow safely.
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
import {featuresByStep,suiteFeatures,FEATURES_BY,FEATURES_BY_ENV,FEATURES_ENV} from '../scripts/bdd-check.mjs';
import {measure} from '../scripts/fn-test-graph-measure.mjs';
import {staticGraph} from '../scripts/fn-test-graph.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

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

/** A measurement record of the base: every test file run once, with what it executed (by the graph's hashes). */
function record(root,base,executed,{commit=base,dirty=false}={}){
 const graph=staticGraph(root);
 const hash=id=>graph.nodes.find(n=>n.id===id).props.hash;
 const runs=ALL.map(file=>({test:`test:${file}`,file,hash:hash(`test:${file}`),exit:0,signal:null,processes:1,pass:1,fail:0,expected:null,
  executed:(executed[file]??[]).map(id=>[id,hash(id)])}));
 const file=path.join(tempDir('asc-affected-rec-'),'measurement.json');
 fs.writeFileSync(file,JSON.stringify({schema:'fn-test-graph-measurement/v1',commit,dirty,runs}));
 return file;
}

test('a measurement of the base: its executed edges choose what static edges miss, and a fresh run stops choosing an incomplete test always',t=>{
 const {root,base,env}=repo(t);
 const executed={'test/test_spawn.mjs':['function:src/a.mjs#sub','function:src/cli.mjs#<module>'],'test/test_add.mjs':['function:src/a.mjs#add']};
 const m=record(root,base,executed);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const r=select(root,{env,measurement:m});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(chosen(r),['test/test_add.mjs','test/test_e2e_pack.mjs'],'the spawn test ran at the base and did not execute add');
 assert.deepEqual(whyOf(r,'test/test_add.mjs'),['実測の線','静的な線']);
 // sub: no static edge reaches it from the spawn test (a computed path), the measurement does.
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a-b','-b+a'));
 const s=select(root,{env,measurement:m});
 assert.deepEqual(whyOf(s,'test/test_spawn.mjs'),['実測の線']);
 assert.match(report(s),/実測: .*commit /);
 // A changed test is no longer described by its run: an incomplete one is chosen again (and as changed).
 write(root,'test/test_spawn.mjs',FILES['test/test_spawn.mjs']+'\n');
 const changed=select(root,{env,measurement:m});
 assert(whyOf(changed,'test/test_spawn.mjs').includes('spawn・動的 import（実測の線が無いか古い）'));
 // A run that could not be used gives no measured edges: an incomplete test is chosen.
 const rec=JSON.parse(fs.readFileSync(m,'utf8'));
 rec.runs.find(x=>x.file==='test/test_spawn.mjs').exit=1;
 const failed=path.join(path.dirname(m),'failed.json');fs.writeFileSync(failed,JSON.stringify(rec));
 write(root,'test/test_spawn.mjs',FILES['test/test_spawn.mjs']);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 assert(whyOf(select(root,{env,measurement:failed}),'test/test_spawn.mjs')[0].startsWith('spawn・動的 import'));
});

test('a measurement that does not describe the base falls back: another commit, uncommitted changes, a body hash that differs',t=>{
 const {root,base,env}=repo(t);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const other=record(root,base,{},{commit:'f'.repeat(40)});
 assert.match(select(root,{env,measurement:other}).fallback.join(),/測定の commit f+ が変更の base/);
 const dirty=record(root,base,{},{dirty:true});
 assert.match(select(root,{env,measurement:dirty}).fallback.join(),/未 commit の変更があった/);
 const m=record(root,base,{'test/test_over.mjs':['function:src/b.mjs#over']});
 const rec=JSON.parse(fs.readFileSync(m,'utf8'));
 rec.runs.find(x=>x.file==='test/test_over.mjs').executed[0][1]='sha256:0000000000000000';
 fs.writeFileSync(m,JSON.stringify(rec));
 const r=select(root,{env,measurement:m});
 assert.match(r.fallback.join(),/本文の hash が測定と違う: function:src\/b\.mjs#over/);
 assert.deepEqual(chosen(r),ALL);
 // The changed file's recorded bodies differ, as the change made them: that is no mismatch.
 const ok=record(root,base,{'test/test_add.mjs':['function:src/a.mjs#add']});
 assert.deepEqual(select(root,{env,measurement:ok}).fallback,[]);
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
 assert.deepEqual(failedTestFiles(log),{files:['test/test_add.mjs','test/test_limit.mjs','test/test_over.mjs','test/test_spawn.mjs'],features:[],failing:true,wholeSuiteOnly:false});
 assert.deepEqual(failedTestFiles('✔ all passed\nℹ fail 0\n'),{files:[],features:[],failing:false,wholeSuiteOnly:false});
 // A Windows job writes \ in its paths.
 assert.deepEqual(failedTestFiles('test at D:\\a\\AGENTS.md\\AGENTS.md\\test\\test_host_execution.mjs:10:3\n').files,['test/test_host_execution.mjs']);
 // Failures reported, no file named: failing, with no file (audit refuses it).
 assert.deepEqual(failedTestFiles('ℹ tests 9\nℹ fail 3\n'),{files:[],features:[],failing:true,wholeSuiteOnly:false});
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

test('a test file npm test does not run itself (a step definition) that the change reaches: its runner comes from the measurement, or it falls back',t=>{
 const files={...FILES,
  'test/steps/s.mjs':"import {add} from '../../src/a.mjs';\nexport function step(){return add(1,2);}\n",
  'test/test_bdd.mjs':"import test from 'node:test';import {spawnSync} from 'node:child_process';\nconst bin=['node_modules','.bin','cucumber'].join('/');\ntest('suite',()=>{spawnSync(bin,[]);});\n",
  '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],test:['test/test_*.mjs','test/native/*.mjs','test/steps/**'],'test-helper':['test/helpers/**'],doc:['docs/**'],config:['package.json','.agent-skill-chain/**/*.json']}}),
 };
 const {root,base,env}=repo(t,files);
 const graph=staticGraph(root);
 const hash=id=>graph.nodes.find(n=>n.id===id).props.hash;
 const runs=[...ALL,'test/test_bdd.mjs'].sort().map(file=>({test:`test:${file}`,file,hash:hash(`test:${file}`),exit:0,signal:null,processes:1,pass:1,fail:0,expected:null,
  executed:file==='test/test_bdd.mjs'?[['helper:test/steps/s.mjs#step',hash('helper:test/steps/s.mjs#step')]]:[]}));
 const m=path.join(tempDir('asc-affected-rec-'),'measurement.json');
 fs.writeFileSync(m,JSON.stringify({schema:'fn-test-graph-measurement/v1',commit:base,dirty:false,runs}));
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const r=select(root,{env,measurement:m});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(whyOf(r,'test/test_bdd.mjs'),['実測で test/steps/s.mjs を流す']);
 // Without the run that executed it (or without a measurement), the runner is not known: every test file.
 const none=path.join(path.dirname(m),'none.json');
 fs.writeFileSync(none,JSON.stringify({schema:'fn-test-graph-measurement/v1',commit:base,dirty:false,runs:runs.map(x=>({...x,executed:[]}))}));
 assert.match(select(root,{env,measurement:none}).fallback.join(),/npm test が直接流さない試験の file（test\/steps\/s\.mjs）/);
 assert.match(select(root,{env}).fallback.join(),/npm test が直接流さない試験の file（test\/steps\/s\.mjs）/);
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

test('a step definition that reads the repository is run through its runner: from the measurement, or every test file',t=>{
 const files={...FILES,
  'test/steps/read.mjs':"import fs from 'node:fs';\nexport function step(){return fs.readdirSync(process.cwd());}\n",
  '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],test:['test/test_*.mjs','test/native/*.mjs','test/steps/**'],'test-helper':['test/helpers/**'],doc:['docs/**'],config:['package.json','.agent-skill-chain/**/*.json']}}),
 };
 const {root,env}=repo(t,files);
 write(root,'src/b.mjs',files['src/b.mjs'].replace('x>LIMIT','LIMIT<x'));
 assert.match(select(root,{env}).fallback.join(),/npm test が直接流さない試験の file（test\/steps\/read\.mjs）/);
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

// #2921: a change that reaches a step file of the BDD suite runs the features that load it (the inverse of stepsFor),
// not every test file; whatever cannot be placed on a feature runs the whole suite, and a step file of no feature still
// falls back as before.
const BDD_ROLES=JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],test:['test/test_*.mjs','test/native/*.mjs','test/features/**','test/steps/**'],'test-helper':['test/helpers/**'],doc:['docs/**'],config:['package.json','.agent-skill-chain/**/*.json']}});
const FEATURE=name=>`@unit\nFeature: ${name}\n  Scenario: SCN-UNIT-X-001 ${name}\n    Given it\n`;
const BDD_FILES={...FILES,
 '.agent-skill-chain/file-roles.json':BDD_ROLES,
 // A suite whose reach is complete (it starts nothing): the features are narrowed without a measurement.
 [BDD_SUITE]:"import test from 'node:test';import fs from 'node:fs';\ntest('bdd',()=>{if(process.env.BDD_SEEN)fs.writeFileSync(process.env.BDD_SEEN,String(process.env.ASC_BDD_FEATURES_BY?process.env.ASC_BDD_FEATURES??'unset':'unset'));});\n",
 'test/features/unit/f_add.feature':FEATURE('add'),
 'test/features/unit/f_sub.feature':FEATURE('sub'),
 'test/features/e2e/f_other.feature':FEATURE('other'),
 'test/steps/unit/f_add.steps.mjs':"import {add} from '../../../src/a.mjs';\nexport function given(){return add(1,2);}\n",
 'test/steps/unit/f_sub.steps.mjs':"import {sub} from '../../../src/a.mjs';\nexport function given(){return sub(2,1);}\n",
 // Imports another feature's step file: its definitions are registered in this feature's run too.
 'test/steps/e2e/f_other.steps.mjs':"import '../unit/f_add.steps.mjs';\nexport function given(){return 1;}\n",
};
const ALL_BDD=[...ALL,BDD_SUITE].sort();
const featuresOf=r=>r.features?.map(f=>f.feature)??null;

test('#2921: a step file the change reaches or a changed step file: only their features run, inside the BDD suite; a changed feature falls back as before',t=>{
 const {root,env}=repo(t,BDD_FILES);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const r=select(root,{env});
 assert.deepEqual(r.fallback,[]);
 assert.deepEqual(featuresOf(r),['test/features/e2e/f_other.feature','test/features/unit/f_add.feature']);
 assert.deepEqual(r.features.find(f=>f.feature==='test/features/unit/f_add.feature').why,['step に変更が届く（test/steps/unit/f_add.steps.mjs）']);
 assert.deepEqual(whyOf(r,BDD_SUITE),['選んだ feature 2 件だけを流す']);
 assert.equal(r.allFeatures,3);
 assert.equal(countLine(r),`選んだ ${r.selected.length} 件 / 全 ${ALL_BDD.length} 件、${BDD_SUITE} は feature 2 件 / 全 3 件、全部は未実行`);
 assert.match(report(r),/ {2}- test\/features\/unit\/f_add\.feature（step に変更が届く/);
 // A changed step file (before: 「npm test が流さない試験の file が変わった」, every test file).
 write(root,'src/a.mjs',FILES['src/a.mjs']);
 write(root,'test/steps/unit/f_sub.steps.mjs',BDD_FILES['test/steps/unit/f_sub.steps.mjs'].replace('sub(2,1)','sub(3,1)'));
 const s=select(root,{env});
 assert.deepEqual(s.fallback,[]);
 assert.deepEqual(s.features,[{feature:'test/features/unit/f_sub.feature',why:['変わった step（test/steps/unit/f_sub.steps.mjs）']}]);
 assert(!chosen(s).includes('test/test_add.mjs'),'a step change reaches no node:test file here');
 // A changed or removed feature is data other tests read (the graph of scenarios, the suite's lists): every test file, as before.
 write(root,'test/features/e2e/f_other.feature',FEATURE('other').replace('Given it','Given it\n    Then so'));
 assert.match(select(root,{env}).fallback.join(),/JS 以外の file が変わった: test\/features\/e2e\/f_other\.feature/);
 fs.rmSync(path.join(root,'test/features/e2e/f_other.feature'));
 assert.match(select(root,{env}).fallback.join(),/JS 以外の file が変わった: test\/features\/e2e\/f_other\.feature/);
});

test('#2921: what cannot be placed on some features runs the whole BDD suite, and a step file of no feature falls back as before',t=>{
 const whole=(r,reason)=>{assert.deepEqual(r.fallback,[]);assert.equal(r.features,null);assert(whyOf(r,BDD_SUITE).some(w=>reason.test(w)),whyOf(r,BDD_SUITE).join());};
 // A shared step file (test/steps/common) is loaded for every feature.
 {const {root,env}=repo(t,{...BDD_FILES,'test/steps/common/c.steps.mjs':"import {sub} from '../../../src/a.mjs';\nexport const c=()=>sub(1,1);\n"});
  write(root,'test/steps/common/c.steps.mjs',"import {sub} from '../../../src/a.mjs';\nexport const c=()=>sub(2,1);\n");
  whole(select(root,{env}),/変更が全部の feature に届く/);}
 // The suite reached by a static line of its own (its runner changed).
 {const files={...BDD_FILES,[BDD_SUITE]:"import test from 'node:test';import {add} from '../src/a.mjs';\ntest('bdd',()=>{add(1,1);});\n"};
  const {root,env}=repo(t,files);write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
  const r=select(root,{env});whole(r,/静的な線/);assert.match(r.notes.join(),/選んだ feature 2 件は、test\/test_bdd_suite\.mjs の全体を流すので分けない/);}
 // A step file that is not a feature's (no feature loads it, not shared): its runner is unknown, every test file as before.
 {const {root,env}=repo(t,{...BDD_FILES,'test/steps/loose.mjs':"import {add} from '../../src/a.mjs';\nexport function step(){return add(1,2);}\n"});
  write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
  assert.match(select(root,{env}).fallback.join(),/npm test が直接流さない試験の file（test\/steps\/loose\.mjs）/);
  write(root,'src/a.mjs',FILES['src/a.mjs']);write(root,'test/steps/loose.mjs','export function step(){return 0;}\n');
  assert.match(select(root,{env}).fallback.join(),/npm test が流さない試験の file が変わった: test\/steps\/loose\.mjs/);}
 // A .feature outside test/features/<layer>/ is no feature of the suite: not JavaScript, every test file.
 {const {root,env}=repo(t,BDD_FILES);write(root,'docs/x.feature',FEATURE('x'));assert.match(select(root,{env}).fallback.join(),/JS 以外の file が変わった: docs\/x\.feature/);}
});

test('#2921: a suite whose reach is incomplete runs whole without a fresh run of it; a measured line into a step file narrows, one into other code does not',t=>{
 const files={...BDD_FILES,[BDD_SUITE]:"import test from 'node:test';import {spawnSync} from 'node:child_process';\nconst bin=['node_modules','.bin','cucumber'].join('/');\ntest('suite',()=>{spawnSync(bin,[]);});\n"};
 const {root,base,env}=repo(t,files);
 write(root,'test/steps/unit/f_sub.steps.mjs',BDD_FILES['test/steps/unit/f_sub.steps.mjs'].replace('sub(2,1)','sub(3,1)'));
 const none=select(root,{env});
 assert.equal(none.features,null);
 assert.deepEqual(whyOf(none,BDD_SUITE),['spawn・動的 import（実測が無い）']);
 const graph=staticGraph(root);
 const hash=id=>graph.nodes.find(n=>n.id===id).props.hash;
 const record=executed=>{
  const m=path.join(tempDir('asc-affected-rec-'),'measurement.json');t.after(()=>fs.rmSync(path.dirname(m),{recursive:true,force:true}));
  const runs=ALL_BDD.map(file=>({test:`test:${file}`,file,hash:hash(`test:${file}`),exit:0,signal:null,processes:1,pass:1,fail:0,expected:null,executed:file===BDD_SUITE?executed.map(id=>[id,hash(id)]):[]}));
  fs.writeFileSync(m,JSON.stringify({schema:'fn-test-graph-measurement/v1',commit:base,dirty:false,runs}));
  return m;
 };
 const step=graph.nodes.find(n=>n.file==='test/steps/unit/f_sub.steps.mjs'&&n.id.endsWith('#given')).id;
 const narrowed=select(root,{env,measurement:record([step])});
 assert.deepEqual(narrowed.fallback,[]);
 assert.deepEqual(narrowed.features,[{feature:'test/features/unit/f_sub.feature',why:['変わった step（test/steps/unit/f_sub.steps.mjs）','実測の線（test/steps/unit/f_sub.steps.mjs）']}]);
 write(root,'test/steps/unit/f_sub.steps.mjs',BDD_FILES['test/steps/unit/f_sub.steps.mjs']);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a-b','-b+a'));
 const src=select(root,{env,measurement:record(['function:src/a.mjs#sub'])});
 assert.equal(src.features,null,'the suite run executed code of no step file: which feature did is not known');
 assert(whyOf(src,BDD_SUITE).includes('実測の線'));
});

test('#2921: a test file the configuration lists as outside (run by a CI workflow, never by npm test) that the change reaches is noted, not a fallback',t=>{
 const files={...FILES,'test/native/n.mjs':"import fs from 'node:fs';\nexport const n=fs.readdirSync(process.cwd());\n"};
 const {root,env}=repo(t,files);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 assert.match(select(root,{env}).fallback.join(),/npm test が直接流さない試験の file（test\/native\/n\.mjs）/,'without the entry, as before');
 const listed={...CONFIG,outside:[{glob:'test/native/n.mjs',reason:'CI の workflow が流す'}]};
 write(root,CONFIG_FILE,JSON.stringify(listed));
 // The configuration is a file of the selection: committed, so only the source change is the change.
 const g=(...args)=>spawnSync('git',args,{cwd:root,encoding:'utf8'});
 g('add',CONFIG_FILE);g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm','outside');
 const envAt={ASC_FN_TEST_BASE:g('rev-parse','HEAD').stdout.trim()};
 const r=select(root,{env:envAt});
 assert.deepEqual(r.fallback,[]);
 assert.match(r.notes.join(),/test\/native\/n\.mjs: npm test は流さない（CI の workflow が流す）。変更が届いても全部の試験に倒さない/);
 // The file itself changed: every test file, as before.
 write(root,'test/native/n.mjs','export const n=2;\n');
 assert.match(select(root,{env:envAt}).fallback.join(),/npm test が流さない試験の file が変わった: test\/native\/n\.mjs/);
 // An entry that matches no file (renamed, removed) stops narrowing.
 write(root,'test/native/n.mjs',files['test/native/n.mjs']);
 write(root,CONFIG_FILE,JSON.stringify({...listed,outside:[{glob:'test/native/gone.mjs',reason:'x'}]}));
 g('add',CONFIG_FILE);g('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm','gone');
 assert.match(select(root,{env:{ASC_FN_TEST_BASE:g('rev-parse','HEAD').stdout.trim()}}).fallback.join(),/outside の test\/native\/gone\.mjs に当たる file が無い/);
 for(const bad of [{outside:{}},{outside:[{glob:'',reason:'x'}]},{outside:[{glob:'a'}]}]){write(root,CONFIG_FILE,JSON.stringify({...CONFIG,...bad}));assert.throws(()=>readConfig(root),/outside は \{glob, reason\} の配列/);}
});

test('#2921: --run gives the suite only the chosen features (ASC_BDD_FEATURES), never a value the caller carries; the suite reads it strictly',t=>{
 const {root,base}=repo(t,BDD_FILES);
 const seen=path.join(root,'..',`bdd-features-${path.basename(root)}.txt`);t.after(()=>fs.rmSync(seen,{force:true}));
 const slots=tempDir('asc-affected-slots-');t.after(()=>fs.rmSync(slots,{recursive:true,force:true}));
 const env={...process.env,ASC_FN_TEST_BASE:base,ASC_TEST_SLOT_DIR:slots,BDD_SEEN:seen,[FEATURES_ENV]:'["test/features/unit/f_sub.feature"]',[FEATURES_BY_ENV]:FEATURES_BY};
 delete env.NODE_TEST_CONTEXT;delete env.ASC_TEST_SLOT_HELD;delete env.ASC_TEST_SLOTS;
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const run=()=>spawnSync(process.execPath,[SCRIPT,'--root',root,'--run','--jobs','1'],{encoding:'utf8',env});
 const r=run();
 assert.equal(r.status,0,r.stdout+r.stderr);
 assert.deepEqual(JSON.parse(fs.readFileSync(seen,'utf8')),['test/features/e2e/f_other.feature','test/features/unit/f_add.feature']);
 assert.match(r.stdout,/test\/test_bdd_suite\.mjs は feature 2 件 \/ 全 3 件、全部は未実行（流すのに/);
 // The whole suite chosen (its runner changed): the caller's value is removed.
 write(root,BDD_SUITE,BDD_FILES[BDD_SUITE]+'// changed\n');
 assert.equal(run().status,0);
 assert.equal(fs.readFileSync(seen,'utf8'),'unset');
 // The suite's reading: unset is every feature; a list is those, only with the marker --run sets (a list left exported in
 // a shell never narrows npm test); anything else throws, so a narrowed run never runs fewer.
 const {root:r2}=repo(t,BDD_FILES);
 const abs=f=>path.join(r2,f),every=['test/features/e2e/f_other.feature','test/features/unit/f_add.feature','test/features/unit/f_sub.feature'].map(abs);
 const by={[FEATURES_BY_ENV]:FEATURES_BY};
 assert.deepEqual(suiteFeatures({},r2),every);
 assert.deepEqual(suiteFeatures({[FEATURES_ENV]:'["test/features/unit/f_sub.feature"]'},r2),every,'a list without the marker');
 assert.deepEqual(suiteFeatures({[FEATURES_ENV]:'["test/features/unit/f_sub.feature"]',[FEATURES_BY_ENV]:'other'},r2),every,'another marker');
 assert.deepEqual(suiteFeatures({...by,[FEATURES_ENV]:'["test/features/unit/f_sub.feature","./test/features/unit/f_sub.feature"]'},r2),[abs('test/features/unit/f_sub.feature')]);
 for(const [v,m] of [['x',/is not JSON/],['[]',/non-empty JSON array/],['{"a":1}',/non-empty JSON array/],['[1]',/non-empty JSON array/],['["test/features/unit/gone.feature"]',/not a feature of test\/features: test\/features\/unit\/gone\.feature/],['["src/a.mjs"]',/not a feature/]])
  assert.throws(()=>suiteFeatures({...by,[FEATURES_ENV]:v},r2),m,v);
 assert.deepEqual(featuresByStep(r2).steps.get('test/steps/unit/f_add.steps.mjs'),['test/features/unit/f_add.feature']);
});

test('#2921: audit of a selection narrowed to features: a failed feature the selection chose is no miss; one it left out, or a failure of the suite the log does not place, is',t=>{
 const {root,env}=repo(t,BDD_FILES);
 write(root,'src/a.mjs',FILES['src/a.mjs'].replace('a+b','b+a'));
 const suiteFail=feature=>`✖ ${feature} (12ms)\n✖ test/test_bdd_suite.mjs (40ms)\ntest at /w/test/test_bdd_suite.mjs:20:1\nℹ fail 1\n`;
 assert.deepEqual(failedTestFiles(suiteFail('test/features/unit/f_add.feature')).features,['test/features/unit/f_add.feature']);
 assert.deepEqual(failedTestFiles('not ok 3 - test/features/unit/f_sub.feature\n').features,['test/features/unit/f_sub.feature']);
 assert.deepEqual(audit(root,{env,log:suiteFail('test/features/unit/f_add.feature')}).misses,[]);
 const config=()=>JSON.parse(fs.readFileSync(path.join(root,CONFIG_FILE),'utf8'));
 assert.deepEqual(config().misses,[]);
 assert.deepEqual(audit(root,{env,log:'test at /w/test/test_bdd_suite.mjs:20:1\nℹ fail 1\n'}).misses,[BDD_SUITE],'the failed feature is not placed');
 write(root,CONFIG_FILE,JSON.stringify(CONFIG));
 assert.deepEqual(audit(root,{env,log:suiteFail('test/features/unit/f_sub.feature')}).misses,[BDD_SUITE],'a feature left out failed');
 // A problem only a run of every feature reports, beside a chosen feature that failed: the narrowed run could not see it.
 write(root,CONFIG_FILE,JSON.stringify(CONFIG));
 const shared=suiteFail('test/features/unit/f_add.feature')+'  shared step definition used by no feature: test/steps/common/c.steps.mjs:1: x\n';
 assert.equal(failedTestFiles(shared).wholeSuiteOnly,true);
 assert.deepEqual(audit(root,{env,log:shared}).misses,[BDD_SUITE]);
});

test('#2921: a measurement runs every feature, whatever list of features the shell carries',async t=>{
 const seen=path.join(tempDir('asc-affected-measure-'),'seen.txt');t.after(()=>fs.rmSync(path.dirname(seen),{recursive:true,force:true}));
 const {root}=repo(t,{...FILES,'test/test_env.mjs':`import test from 'node:test';import fs from 'node:fs';\ntest('env',()=>{fs.writeFileSync(${JSON.stringify(seen)},String(process.env.ASC_BDD_FEATURES??'unset')+' '+String(process.env.ASC_BDD_FEATURES_BY??'unset'));});\n`});
 const saved=[process.env[FEATURES_ENV],process.env[FEATURES_BY_ENV]];
 process.env[FEATURES_ENV]='["test/features/unit/x.feature"]';process.env[FEATURES_BY_ENV]=FEATURES_BY;
 t.after(()=>{for(const [k,v] of [[FEATURES_ENV,saved[0]],[FEATURES_BY_ENV,saved[1]]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const record=await measure(root,{files:['test/test_env.mjs'],jobs:1,timeoutSeconds:120});
 assert.equal(record.runs[0].exit,0);
 assert.equal(fs.readFileSync(seen,'utf8'),'unset unset');
});
