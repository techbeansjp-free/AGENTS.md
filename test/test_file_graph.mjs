/**
 * #2595: the roles of ASC's own files (.agent-skill-chain/file-roles.json) and the file graph
 * (scripts/file-graph-check.mjs).
 * - Each check fires on a small input made for it: a file no role matches, a file two roles match, shipped code that
 *   imports test code, an import of a file that is not tracked, a file that does not parse.
 * - A test that starts the CLI as a process reaches, through the entry, what the entry imports; a name that is no
 *   tracked file, and code written inside a string, link nothing.
 * - An import() whose argument is not a literal is listed and makes every test reaching it incomplete.
 * - This repository passes: every tracked file has exactly one role and every file `npm test` runs has the test role.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CheckError,ROLES,buildGraph,loadRoles,roleOfPath,extract,fileGraphCheck,importCycles,labelFiles,reachReport,readConfig,reverseDependencies,text} from '../scripts/file-graph-check.mjs';
import {testFiles} from '../scripts/test-shard.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const config=roles=>readConfig(JSON.stringify({schema:'file-roles/v1',roles}));
const ROLES_OF_TREE={source:['src/**'],entry:['bin/**'],test:['test/test_*.mjs'],'test-helper':['test/helpers/**'],fixture:['test/fixtures/**'],doc:['docs/**']};
/** A graph of files given as {path: text}, labeled by ROLES_OF_TREE. */
function graphOf(tree){
 const labels=labelFiles(Object.keys(tree).sort(),config(ROLES_OF_TREE));
 assert.deepEqual([labels.unlabeled,labels.overlaps],[[],[]]);
 return buildGraph(labels.roleOf,file=>tree[file]);
}
const edges=(graph,kind)=>graph.edges.filter(e=>e.kind===kind).map(e=>`${e.from.slice(5)} -> ${e.to.slice(5)}`);
const row=(report,file)=>report.rows.find(r=>r.file===file);

test('a file no role matches is unlabeled, and a file two roles match is an overlap without a role',()=>{
 const roles=config({source:['src/**'],doc:['src/*.md','docs/**']});
 const labels=labelFiles(['docs/a.md','notes/b.md','src/a.mjs','src/readme.md'],roles);
 assert.deepEqual(labels.unlabeled,['notes/b.md']);
 assert.deepEqual(labels.overlaps,[{file:'src/readme.md',roles:['doc','source']}]);
 // The order of the roles never decides an overlap.
 assert.equal(labels.roleOf.has('src/readme.md'),false);
 assert.deepEqual(Object.fromEntries(labels.roleOf),{'docs/a.md':'doc','src/a.mjs':'source'});
});

test('a path has one role from its path alone, or null when it is unlabeled or an overlap',()=>{
 const roles=config({source:['src/**'],doc:['src/*.md','docs/**']});
 assert.deepEqual(['src/a.mjs','docs/x.md','notes/b.md','src/readme.md'].map(f=>roleOfPath(f,roles)),['source','doc',null,null]);
 // The repository's own roles, as other checks read them.
 const roleOf=loadRoles(root);
 assert.deepEqual(['src/code-graph.mjs','bin/asc-v05.mjs','test/test_file_graph.mjs','test/helpers/temp-dir.mjs','scripts/file-graph-check.mjs','no/such/file'].map(roleOf),['source','entry','test','test-helper','script',null]);
 for(const role of ['source','entry','test','test-helper'])assert.ok(Object.hasOwn(ROLES,role));
});

test('the configuration accepts only the known roles, keys and repository-relative globs',()=>{
 assert.throws(()=>config({sauce:['src/**']}),/定義の無い役割 sauce/);
 assert.throws(()=>config({source:[]}),/空でない配列/);
 assert.throws(()=>config({source:['../src/**']}),/glob/);
 assert.throws(()=>config({source:['/src/**']}),/glob/);
 assert.throws(()=>readConfig(JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**']},order:[]})),/定義の無い order/);
 assert.throws(()=>readConfig(JSON.stringify({schema:'file-roles/v0',roles:{source:['src/**']}})),/schema/);
 assert.throws(()=>readConfig('{'),CheckError);
 assert.ok(Object.hasOwn(ROLES,'test-helper')&&Object.hasOwn(ROLES,'fixture'));
});

test('shipped code that imports test code is a reverse dependency; a test importing the code and a string are not',()=>{
 const graph=graphOf({
  'src/a.mjs':"import {h} from '../test/helpers/h.mjs';\nexport const a=h;\n",
  'src/b.mjs':"export const note='see ../test/helpers/h.mjs';\n",
  'bin/cli.mjs':"import '../test/fixtures/data.mjs';\n",
  'test/helpers/h.mjs':"export const h=1;\n",
  'test/fixtures/data.mjs':"export default 1;\n",
  'test/test_a.mjs':"import {a} from '../src/a.mjs';import {h} from './helpers/h.mjs';\n",
 });
 assert.deepEqual(reverseDependencies(graph),[
  {from:'bin/cli.mjs',fromRole:'entry',to:'test/fixtures/data.mjs',toRole:'fixture'},
  {from:'src/a.mjs',fromRole:'source',to:'test/helpers/h.mjs',toRole:'test-helper'},
 ]);
});

test('a test that starts the CLI reaches, through the entry, what the entry imports',()=>{
 const graph=graphOf({
  'bin/cli.mjs':"import {run} from '../src/run.mjs';\nconst commands={go:async()=>(await import('../src/go.mjs')).go};\nrun(commands);\n",
  'src/run.mjs':"import {deep} from './deep.mjs';export const run=deep;\n",
  'src/deep.mjs':"export const deep=1;\n",
  'src/go.mjs':"export const go=1;\n",
  'src/alone.mjs':"export const alone=1;\n",
  'test/helpers/cli.mjs':"import {spawnSync} from 'node:child_process';import path from 'node:path';\nexport const cli=(root,...a)=>spawnSync(process.execPath,[path.join(root,'bin','cli.mjs'),...a]);\n",
  'test/test_cli.mjs':"import {cli} from './helpers/cli.mjs';\ncli(process.cwd(),'go');\n",
  // A name that is no tracked file links nothing. Code written inside a string is no import, only a name (may_run).
  'test/test_other.mjs':"const fake='/pkg/bin/asc.mjs';\nconst source=`import {alone} from '../src/alone.mjs';`;\nexport {fake,source};\n",
 });
 assert.deepEqual(edges(graph,'may_run'),['test/helpers/cli.mjs -> bin/cli.mjs','test/test_other.mjs -> src/alone.mjs']);
 assert.deepEqual(edges(graph,'imports').filter(e=>e.startsWith('test/test_other')),[]);
 assert.deepEqual(edges(graph,'imports').filter(e=>e.startsWith('bin/')),['bin/cli.mjs -> src/go.mjs','bin/cli.mjs -> src/run.mjs']);
 const report=reachReport(graph,{lines:()=>10,seconds:{'test/test_cli.mjs':90}});
 for(const file of ['src/run.mjs','src/deep.mjs','src/go.mjs'])
  assert.deepEqual([row(report,file).tests_import,row(report,file).tests_run,row(report,file).seconds],[0,1,90],file);
 assert.deepEqual([row(report,'src/alone.mjs').tests_import,row(report,'src/alone.mjs').tests_run],[0,1]);
 assert.deepEqual(report.unmeasuredTests,['test/test_other.mjs']);
 assert.deepEqual(report.entryReach,[{file:'bin/cli.mjs',sources:3,tests:1}]);
});

test('a source file that names the entry links it only in the widest count',()=>{
 const graph=graphOf({
  'bin/cli.mjs':"import '../src/hook.mjs';import '../src/big.mjs';\n",
  'src/hook.mjs':"export const command='node bin/cli.mjs --hook';\n",
  'src/big.mjs':"export const big=1;\n",
  'test/test_hook.mjs':"import {command} from '../src/hook.mjs';\n",
 });
 const report=reachReport(graph);
 assert.deepEqual([row(report,'src/big.mjs').tests_import,row(report,'src/big.mjs').tests_run,row(report,'src/big.mjs').tests_all],[0,0,1]);
});

test('an import() whose argument is not a literal is unread, and every test reaching it is incomplete and counted in the upper bound',()=>{
 const graph=graphOf({
  'src/load.mjs':"export const load=name=>import(name);\n",
  'src/plain.mjs':"export const plain=1;\n",
  'test/test_load.mjs':"import {load} from '../src/load.mjs';\n",
  'test/test_plain.mjs':"import {plain} from '../src/plain.mjs';\n",
 });
 assert.deepEqual(graph.unread,[{argument:'Identifier',file:'src/load.mjs',how:'import()',line:1}]);
 const report=reachReport(graph,{seconds:{'test/test_load.mjs':60,'test/test_plain.mjs':30}});
 assert.deepEqual(report.incomplete,[{test:'test/test_load.mjs',unread:['src/load.mjs']}]);
 // test_load may reach src/plain.mjs through import(name): the read links miss it, the upper bound counts it.
 const plain=row(report,'src/plain.mjs');
 assert.deepEqual([plain.tests_run,plain.uncounted,plain.tests_all,plain.seconds,plain.seconds_all],[1,1,2,30,90]);
 assert.deepEqual([row(report,'src/load.mjs').tests_run,row(report,'src/load.mjs').uncounted,row(report,'src/load.mjs').tests_all],[1,0,1]);
 assert.match(text({problems:{},counts:{},unusedGlobs:[],graph,report:reachReport(graph),cycles:[]}),/src\/load\.mjs:1 import\(\) の引数が Identifier/);
});

test('an import of an untracked file is unresolved; TypeScript names the emitted .js of a tracked .ts',()=>{
 const labels=labelFiles(['scripts/a.ts','scripts/b.ts','scripts/c.mjs'],config({script:['scripts/**']}));
 const tree={'scripts/a.ts':"import {b} from './b.js';\nimport type {T} from './types.js';\nexport const a:number=b;\n",'scripts/b.ts':'export const b=1;\n','scripts/c.mjs':"import './b.js';\n"};
 const graph=buildGraph(labels.roleOf,file=>tree[file]);
 assert.deepEqual(edges(graph,'imports'),['scripts/a.ts -> scripts/b.ts']);
 assert.deepEqual(graph.unresolved.map(u=>`${u.file} ${u.specifier}`),['scripts/a.ts ./types.js','scripts/c.mjs ./b.js']);
});

test('a code file that does not parse fails the run instead of being skipped',()=>{
 assert.throws(()=>extract('src/bad.mjs','import {'),e=>e instanceof CheckError&&/src\/bad\.mjs を構文として読めない/.test(e.message));
 // Fixtures and docs are data: their code is not parsed.
 const labels=labelFiles(['test/fixtures/broken.mjs'],config(ROLES_OF_TREE));
 assert.equal(buildGraph(labels.roleOf,()=>'import {').edges.length,0);
});

test('import cycles are found',()=>{
 const graph=graphOf({'src/a.mjs':"import './b.mjs';\n",'src/b.mjs':"import './a.mjs';\n",'src/c.mjs':"import './a.mjs';\n"});
 assert.deepEqual(importCycles(graph),[['src/a.mjs','src/b.mjs']]);
});

test('the command exits 2 on a problem and 0 without, in a Git repository',()=>{
 const dir=tempDir('asc-file-graph-');
 const write=(file,body)=>{fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});fs.writeFileSync(path.join(dir,file),body);};
 const git=(...args)=>{const r=spawnSync('git',[...ISOLATED_GIT_ARGS,...args],{cwd:dir,env:isolatedGitEnv(),encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
 const run=()=>spawnSync(process.execPath,[path.join(root,'scripts','file-graph-check.mjs'),'--root',dir],{encoding:'utf8'});
 try{
  write('.agent-skill-chain/file-roles.json',JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],config:['.agent-skill-chain/*.json']}}));
  write('src/a.mjs','export const a=1;\n');write('notes.md','x\n');
  git('init','-q');git('add','-A');
  let r=run();
  assert.equal(r.status,2,r.stderr);
  assert.match(r.stdout,/役割の無い file（unlabeled）: 1\n {2}- notes\.md/);
  git('rm','-q','--cached','notes.md');
  r=run();
  assert.equal(r.status,0,r.stdout+r.stderr);
  fs.rmSync(path.join(dir,'.git'),{recursive:true,force:true});
  r=run();
  assert.equal(r.status,1);
  assert.match(r.stderr,/git ls-files が失敗した/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('this repository: every tracked file has exactly one role, and no reverse or unresolved import',()=>{
 const result=fileGraphCheck(root);
 assert.deepEqual(result.problems,{unlabeled:[],overlap:[],'reverse-dependency':[],unresolved:[],'npm-test-not-test':[]});
 const role=new Map(result.graph.nodes.map(n=>[n.id.slice(5),n.props.role]));
 for(const file of testFiles(root))assert.equal(role.get(file),'test',file);
 // The CLI is reached through the entry: a test that starts it reaches files it does not import.
 const cli=result.report.entryReach.find(e=>e.file==='bin/asc-v05.mjs');
 assert.ok(cli.sources>0&&cli.tests>0);
 assert.ok(result.report.rows.some(r=>r.tests_run>r.tests_import));
});
