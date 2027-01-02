/**
 * The function-level graph of tests and source (scripts/fn-test-graph.mjs, -extract, -measure).
 * - Static: every function is a node with its file:line, body hash and its file's role; a test reaches a source
 *   function by calls (certain) or by may_reach (a callback, a method by name, a CLI started as a process); a result
 *   given to an assert is covers. What cannot be read (a computed import(), a process started with computed arguments)
 *   is an unread place, and the test that reaches it is incomplete, never "reaches nothing".
 * - BDD: a scenario (.feature, SCN ID) → its steps → the step definitions → the source, in the same graph; a scenario
 *   without an ID and a step without a definition are reported.
 * - Measured: one run per test file under NODE_V8_COVERAGE (children included) maps V8's function ranges onto the
 *   nodes; a body changed or a node gone after measuring fails the build; the comparison with the coverage tool counts
 *   false positives, misses with their causes and silent misses, and fails over the limit.
 * - Requirements: the rows of the requirement list against the @REQ-… tags of the scenarios and the REQ IDs in test
 *   names; duplicate, malformed, dangling and retired IDs, an agreed requirement no scenario names and a scenario with no
 *   requirement are reported, only when the config names the list.
 * - The declaration of development.json against the repository; the SQLite of the code graph.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {adjacency,affectedTests,build,cellsOf,reach,readRequirements,changeBase,changedFiles,missedFunctionFindings,readConfig,coverageRates,driftFindings,expressionRegex,extractorOutput,parseFeature,reachedBy,roleSets,seams,staticGraph,testsOf,trackedFiles,unenteredFunctions,usableRun,write} from '../scripts/fn-test-graph.mjs';
import {CODE as FILE_CODE,PARSED as FILE_PARSED,RUNNABLE as FILE_RUNNABLE,TEST_SIDE as FILE_TEST_SIDE} from '../scripts/file-graph-check.mjs';
import {compareGraph,everyRunCheck,everyRunReport,measure,readLcov,updateRecord} from '../scripts/fn-test-graph-measure.mjs';
import {inspect,merge,outputErrors} from '../src/code-graph.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const FILES={
 'src/math.mjs':[
  'export function add(a,b){return a+b;}',
  'export const twice=x=>add(x,x);',
  'export function unused(){return 0;}',
  'export function viaCallback(xs){return xs.map(x=>inc(x));}',
  'function inc(x){return x+1;}',
  'class Box{get size(){return 1;}}',
  'export function boxSize(){return new Box().size;}',
  'export async function load(name){return import(`./plugins/${name}.mjs`);}',
  '',
 ].join('\n'),
 'src/index.mjs':"export {add as plus} from './math.mjs';\nexport * from './more.mjs';\n",
 'src/more.mjs':"export function more(){return 'more';}\n",
 'bin/cli.mjs':"import {twice} from '../src/math.mjs';\nconsole.log(twice(Number(process.argv[2])));\n",
 'test/test_math.mjs':[
  "import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';",
  "import * as m from '../src/math.mjs';import {plus,more} from '../src/index.mjs';",
  'const run=args=>spawnSync(process.execPath,args,{encoding:\'utf8\'});',
  "test('adds',()=>{assert.equal(plus(1,2),3);});",
  "test('twice through the CLI',()=>{const r=spawnSync(process.execPath,['bin/cli.mjs','2'],{encoding:'utf8'});assert.equal(r.stdout.trim(),'4');});",
  "test('callback',()=>{const out=m.viaCallback([1]);assert.deepEqual(out,[2]);});",
  "test('more',()=>{more();});",
  "test('getter',()=>{m.boxSize();});",
  "test('computed spawn',()=>{run(['-e','1']);});",
  '',
 ].join('\n'),
 'features/math.feature':[
  'Feature: math',
  '  Scenario: SCN-001 add numbers',
  '    Given the numbers 1 and 2',
  '    When they are added',
  '    Then the result is 3',
  '  Scenario: no id here',
  '    Given an undefined step',
  '',
 ].join('\n'),
 'test/helpers/steps.mjs':[
  "import {Given,When,Then} from '@cucumber/cucumber';import {add} from '../../src/math.mjs';",
  "Given('the numbers {int} and {int}',function(a,b){this.a=a;this.b=b;});",
  "When('they are added',function(){this.r=add(this.a,this.b);});",
  'Then(/^the result is (\\d+)$/,function(){});',
  '',
 ].join('\n'),
 'package.json':JSON.stringify({type:'module',scripts:{test:'node --test test/test_*.mjs'}}),
 '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],entry:['bin/**'],test:['test/test_*.mjs'],'test-helper':['test/helpers/**'],doc:['features/**'],config:['package.json','.agent-skill-chain/**/*.json']}}),
 '.agent-skill-chain/project/choices/development.json':JSON.stringify({testRunner:'cucumber-js',gherkinDialect:'en',testLayers:['unit']}),
};
function repo(t,files=FILES){
 const root=tempDir('asc-fn-graph-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const [file,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);}
 const p=spawnSync('git',['init','-q'],{cwd:root});assert.equal(p.status,0);
 return root;
}
/** The seams of a graph as the SQL check (untried-seam) of the code graph lists them: [from, to]. */
const sqlSeams=graph=>inspect(merge([extractorOutput(graph,{measured:true})]),[]).findings.filter(f=>f.check==='untried-seam')
 .map(f=>[f.node,/^→ (\S+)（/.exec(f.detail)[1]]).sort();
const jsSeams=graph=>seams(graph).map(s=>[s.from,s.to]).sort();
const ids=(graph,kind)=>graph.edges.filter(e=>e.kind===kind).map(e=>`${e.from} -> ${e.to}`);
const T=name=>`test:test/test_math.mjs#${name}`,F=name=>`function:src/math.mjs#${name}`;

test('functions are nodes with place, hash and role; links are named no stronger than read',t=>{
 const seen=[];
 const graph=staticGraph(repo(t),{onNode:(file,node,{unit})=>{if(node.type==='ReturnStatement')seen.push([file,unit]);}});
 // One parse gives the function nodes and every syntax node with the unit it stands in (for branches later).
 assert(seen.some(([file])=>file==='src/math.mjs'));
 assert(seen.every(([file,unit])=>graph.recs.get(file).units[unit]));
 const node=id=>graph.nodes.find(n=>n.id===id);
 assert.deepEqual({kind:node(F('add')).kind,line:node(F('add')).line,role:node(F('add')).props.role},{kind:'function',line:1,role:'source'});
 assert.match(node(F('add')).props.hash,/^sha256:[0-9a-f]{16}$/);
 assert.equal(node(T('adds')).props.level,'case');
 assert.equal(node('test:test/test_math.mjs').props.level,'file');
 assert.equal(node('helper:test/test_math.mjs#run').props.role,'test');
 assert.equal(node('function:bin/cli.mjs#<module>').props.role,'entry');
 const calls=ids(graph,'calls'),may=ids(graph,'may_reach'),covers=ids(graph,'covers');
 // A name re-exported under another name, a namespace member, a star re-export: all resolve to the one function.
 assert(calls.includes(`${T('adds')} -> ${F('add')}`));
 assert(calls.includes(`${T('callback')} -> ${F('viaCallback')}`));
 assert(calls.includes(`${T('more')} -> function:src/more.mjs#more`));
 // A callback may run once the function around it made it; a CLI named where node is started may be run.
 assert(may.includes(`${F('viaCallback')} -> ${F('viaCallback/map:arg')}`));
 assert(calls.includes(`${F('viaCallback/map:arg')} -> ${F('inc')}`));
 assert(may.includes(`${T('twice through the CLI')} -> function:bin/cli.mjs#<module>`));
 assert(calls.includes(`function:bin/cli.mjs#<module> -> ${F('twice')}`));
 // An assert on the call, or on the name that keeps its result, is covers; a call whose result is not looked at is not.
 assert(covers.includes(`${T('adds')} -> ${F('add')}`));
 assert(covers.includes(`${T('callback')} -> ${F('viaCallback')}`));
 assert(!covers.some(e=>e.startsWith(T('more'))));
 // What cannot be read is unread, with the unit it is in.
 const unread=graph.unread.map(u=>[u.cause,u.node]);
 assert.deepEqual(unread.filter(([c])=>c==='dynamic-import'),[['dynamic-import',F('load')]]);
 assert(unread.some(([c,n])=>c==='spawn'&&n==='helper:test/test_math.mjs#run'));
 assert(!unread.some(([,n])=>n===T('twice through the CLI')),'a spawn whose file is named is read');
});

test('reports: the tests of a function, the functions of a test, and the functions no test reaches',t=>{
 const {graph}=build(repo(t));
 const add=testsOf(graph,F('add'));
 assert(add.certain.includes(T('adds')));
 assert(add.possible.includes(T('twice through the CLI')),'reached only through the CLI is possible, not certain');
 assert(add.certain.includes('scenario:SCN-001'),'the scenario reaches the source through its step definition');
 assert.deepEqual(add.covers,[T('adds')]);
 const callback=reachedBy(graph,T('callback'));
 assert.deepEqual(callback.certain,[F('viaCallback')]);
 assert.deepEqual(callback.possible,[F('inc'),F('viaCallback/map:arg')]);
 assert.equal(callback.complete,true);
 const computed=reachedBy(graph,T('computed spawn'));
 assert.equal(computed.complete,false,'a computed spawn makes the answer incomplete');
 const rates=coverageRates(graph);
 const none=rates.functions.filter(f=>!f.possible&&!f.executed).map(f=>f.id).sort();
 // A getter read on a new object is not a call the graph reads: no test reaches it statically.
 assert.deepEqual(none,[F('Box.size'),F('load'),F('unused')]);
 assert.equal(rates.measured,false);
 // The file rate and the overall rate count the same functions.
 assert.equal(rates.files.reduce((n,f)=>n+f.total,0),rates.total);
});

test('BDD: scenario → step → step definition → source; a scenario without an ID and an undefined step are reported',t=>{
 const {graph,findings}=build(repo(t));
 const edges=ids(graph,'has_step').concat(ids(graph,'defined_by'));
 assert(edges.includes('scenario:SCN-001 -> step:SCN-001#2'));
 assert(edges.includes('step:SCN-001#2 -> helper:test/helpers/steps.mjs#When they are added'));
 assert(edges.includes('step:SCN-001#1 -> helper:test/helpers/steps.mjs#Given the numbers {int} and {int}'));
 assert(edges.includes('step:SCN-001#3 -> helper:test/helpers/steps.mjs#Then ^the result is (\\d+)$'));
 assert(ids(graph,'calls').includes(`helper:test/helpers/steps.mjs#When they are added -> ${F('add')}`));
 assert.deepEqual(graph.nodes.find(n=>n.id==='scenario:SCN-001').props,{name:'SCN-001 add numbers',scn_id:'SCN-001',requirements:[]});
 assert(findings.some(f=>f.check==='scenario-without-id'&&f.status==='problem'));
 assert(graph.unread.some(u=>u.cause==='undefined-step'&&u.what.includes('an undefined step')));
 assert.deepEqual(parseFeature('Feature: x\n  Background:\n    Given a\n  @SCN-9\n  Scenario: named\n    When b\n    And c\n').map(s=>[s.id,s.steps.map(x=>`${x.keyword} ${x.text}`)]),[['SCN-9',['Given a','When b','When c']]]);
 assert(expressionRegex('I have {int} cucumber(s) in my belly/stomach').test('I have 5 cucumbers in my stomach'));
 assert(!expressionRegex('I have {int} cucumber(s)').test('I have five cucumbers'));
});

const REQUIREMENT_CHECKS=new Set(['duplicate-requirement-id','requirement-id-format','requirement-state','dangling-requirement-ref','retired-requirement-ref','requirement-without-scenario','scenario-without-requirement']);
const REQ_LIST='docs/specs/details/02_要件/00_要件一覧.md';
const reqTable=(...rows)=>['# 要件一覧','','| 要件ID | 種別 | 要件 | 状態 |','|---|---|---|---|',...rows.map(([id,state])=>`| ${id} | 機能 | 要件の文 | ${state} |`),''].join('\n');
const REQ_ROWS=[['REQ-MATH-001','合意'],['REQ-MATH-002','廃止'],['REQ-MATH-003','保留']];
const TAGGED=FILES['features/math.feature'].replace('  Scenario: SCN-001','  @REQ-MATH-001\n  Scenario: SCN-001');
/** A repository that names its requirement list, with the files changed by `change`. */
function requirementRepo(t,change={}){
 const files={...FILES,'features/math.feature':TAGGED,[REQ_LIST]:reqTable(...REQ_ROWS),
  '.agent-skill-chain/fn-test-graph.json':JSON.stringify({schema:'fn-test-graph/v1',requirements:{file:REQ_LIST}}),...change};
 return repo(t,Object.fromEntries(Object.entries(files).filter(([,text])=>text!==undefined)));
}
const requirementFindings=root=>build(root).findings.filter(f=>REQUIREMENT_CHECKS.has(f.check)||f.check==='stale-known').map(f=>`${f.status} ${f.check} ${f.node}`).sort();

test('requirements: the list against the scenario tags and test names; counterexamples: a removed link, a removed row, a stale known gap',t=>{
 // Linked: the tagged scenario names an agreed requirement; the scenario without a tag is the only gap. A held (保留) or
 // retired (廃止) requirement needs no scenario.
 assert.deepEqual(requirementFindings(requirementRepo(t)),['problem scenario-without-requirement scenario:features/math.feature#no id here']);
 assert.deepEqual(readRequirements(reqTable(...REQ_ROWS)).map(r=>[r.id,r.state,r.line]),[['REQ-MATH-001','合意',5],['REQ-MATH-002','廃止',6],['REQ-MATH-003','保留',7]]);
 // Counterexample: the tag deleted. Both ends of the link fail.
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/math.feature':FILES['features/math.feature']})),[
  'problem requirement-without-scenario requirement:REQ-MATH-001',
  'problem scenario-without-requirement scenario:SCN-001',
  'problem scenario-without-requirement scenario:features/math.feature#no id here',
 ]);
 // Counterexample: the row deleted while the scenario still names it.
 assert.deepEqual(requirementFindings(requirementRepo(t,{[REQ_LIST]:reqTable(...REQ_ROWS.slice(1))})),[
  'problem dangling-requirement-ref scenario:SCN-001 REQ-MATH-001',
  'problem scenario-without-requirement scenario:features/math.feature#no id here',
 ]);
 // Retired, duplicate, malformed and unknown states; a test name that names a requirement links it like a tag does.
 const named=FILES['test/test_math.mjs'].replace("test('more',","test('REQ-MATH-004 more',").replace("test('getter',","test('getter REQ-MATH-009',");
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/math.feature':TAGGED.replace('@REQ-MATH-001','@REQ-MATH-002'),'test/test_math.mjs':named,
  [REQ_LIST]:reqTable(...REQ_ROWS,['REQ-MATH-001','合意'],['REQ-1','合意'],['REQ-MATH-005','済み'],['REQ-MATH-004','合意'])})),[
  'problem dangling-requirement-ref test:test/test_math.mjs#getter REQ-MATH-009 REQ-MATH-009',
  'problem duplicate-requirement-id requirement:REQ-MATH-001',
  'problem requirement-id-format requirement:REQ-1',
  'problem requirement-state requirement:REQ-MATH-005',
  'problem requirement-without-scenario requirement:REQ-1',
  'problem requirement-without-scenario requirement:REQ-MATH-001',
  'problem retired-requirement-ref scenario:SCN-001 REQ-MATH-002',
  'problem scenario-without-requirement scenario:features/math.feature#no id here',
 ]);
 // A Feature tag is every scenario's tag (as cucumber gives it); an Examples tag is its scenario's.
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/math.feature':'@REQ-MATH-001\n'+FILES['features/math.feature']})),[]);
 assert.deepEqual(parseFeature('@REQ-A-001\nFeature: x\n  Rule: r\n  @REQ-B-001\n  Scenario: SCN-1 a\n    Given a\n  Rule: s\n  Scenario Outline: SCN-2 b\n    Given <v>\n    @REQ-C-001\n    Examples:\n      | v |\n').map(s=>[s.id,s.requirements]),[['SCN-1',['REQ-A-001','REQ-B-001']],['SCN-2',['REQ-A-001','REQ-C-001']]]);
 // A REQ token in a test name counts whatever text is around it; a malformed one is dangling, as a malformed tag is.
 const around=FILES['test/test_math.mjs'].replace("test('more',","test('REQ-MATH-001の判定',").replace("test('getter',","test('「REQ-MATH-009」と see REQ-1.',").replace("test('callback',","test('REQ--MATH-001 と REQ-MATH-001- の判定',");
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/math.feature':FILES['features/math.feature'],'test/test_math.mjs':around})),[
  'problem dangling-requirement-ref test:test/test_math.mjs#REQ--MATH-001 と REQ-MATH-001- の判定 REQ--MATH-001',
  'problem dangling-requirement-ref test:test/test_math.mjs#REQ--MATH-001 と REQ-MATH-001- の判定 REQ-MATH-001-',
  'problem dangling-requirement-ref test:test/test_math.mjs#「REQ-MATH-009」と see REQ-1. REQ-1',
  'problem dangling-requirement-ref test:test/test_math.mjs#「REQ-MATH-009」と see REQ-1. REQ-MATH-009',
  'problem scenario-without-requirement scenario:SCN-001',
  'problem scenario-without-requirement scenario:features/math.feature#no id here',
 ]);
 // A | in a code span or escaped is text, so the state column stays in place; an unclosed backtick is text.
 assert.deepEqual(cellsOf('| REQ-A-001 | `a|b` と a\\|b | 合意 |'),['REQ-A-001','`a|b` と a|b','合意']);
 assert.deepEqual(cellsOf('| REQ-A-001 | `a | 合意 |'),['REQ-A-001','`a','合意']);
 assert.deepEqual(cellsOf('| REQ-A-001 | `a|b` と ` | 合意 |'),['REQ-A-001','`a|b` と `','合意'],'a closed span stays a span when a later backtick is unclosed');
 assert.deepEqual(cellsOf('| REQ-A-001 | ``a`|`b`` | 合意 |'),['REQ-A-001','``a`|`b``','合意']);
 // A table in a code fence is an example, not a row: a list whose only table is fenced has no row.
 assert.deepEqual(readRequirements('```\n| 要件ID | 状態 |\n|---|---|\n| REQ-A-001 | 合意 |\n```\n~~~~\n| 要件ID | 状態 |\n| REQ-A-002 | 合意 |\n~~~\n~~~~\n'),[]);
 assert.deepEqual(readRequirements('```md\n| 要件ID | 状態 |\n```\n| 要件ID | 状態 |\n|---|---|\n| REQ-123-001 | 合意 |\n').map(r=>r.id),['REQ-123-001']);
 assert.deepEqual(requirementFindings(requirementRepo(t,{[REQ_LIST]:reqTable(...REQ_ROWS).replace('| REQ-MATH-001 | 機能 | 要件の文 |','| REQ-MATH-001 | 機能 | `x|y` を返す |')})),['problem scenario-without-requirement scenario:features/math.feature#no id here']);
 // An Examples tag is only its own rows': an outline with an untagged Examples block is still a gap.
 const outline='Feature: o\n  Scenario Outline: SCN-OUT-001 o\n    Given the numbers <a> and 2\n    @REQ-MATH-001\n    Examples:\n      | a |\n      | 1 |\n    Examples:\n      | a |\n      | 3 |\n';
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/outline.feature':outline})),[
  'problem scenario-without-requirement scenario:SCN-OUT-001',
  'problem scenario-without-requirement scenario:features/math.feature#no id here',
 ]);
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/outline.feature':outline.replace('    Examples:\n      | a |\n      | 3 |\n','    @REQ-MATH-001\n    Examples:\n      | a |\n      | 3 |\n')})),['problem scenario-without-requirement scenario:features/math.feature#no id here']);
 // Counterexample: a known gap that no longer happens fails as stale-known.
 const knownGap=JSON.stringify({schema:'fn-test-graph/v1',requirements:{file:REQ_LIST},known:[{check:'scenario-without-requirement',node:'scenario:features/math.feature#no id here',reason:'要件を書くのは #1'}]});
 assert.deepEqual(requirementFindings(requirementRepo(t,{'.agent-skill-chain/fn-test-graph.json':knownGap})),['known scenario-without-requirement scenario:features/math.feature#no id here']);
 const allTagged=TAGGED.replace('  Scenario: no id here','  @REQ-MATH-001\n  Scenario: no id here');
 assert.deepEqual(requirementFindings(requirementRepo(t,{'.agent-skill-chain/fn-test-graph.json':knownGap,'features/math.feature':allTagged})),['problem stale-known scenario-without-requirement scenario:features/math.feature#no id here']);
 // A changed expectation (the scenario now expects 4) keeps every link: whether the expectation still matches the
 // requirement's text is the independent review's judgement, so the machine checks say nothing new here.
 assert.deepEqual(requirementFindings(requirementRepo(t,{'features/math.feature':TAGGED.replace('the result is 3','the result is 4')})),requirementFindings(requirementRepo(t)));
});

test('requirements: without requirements in the config nothing is reported; a named list that is gone or has no row is a problem, and the graph still builds',t=>{
 // The exempt case: a repository that does not name a list gets no new output, even with REQ tags and a list file.
 assert.deepEqual(requirementFindings(repo(t,{...FILES,'features/math.feature':TAGGED.replace('@REQ-MATH-001','@REQ-NOPE-001'),[REQ_LIST]:reqTable(['REQ-1','x'])})),[]);
 assert.deepEqual(requirementFindings(repo(t)),[]);
 // Named but deleted, or named with no table: a problem (the build exits 2), never a silent "no requirement, no gap";
 // the graph itself still builds, so extract and query keep working.
 const gone=build(requirementRepo(t,{[REQ_LIST]:undefined}));
 assert.deepEqual(gone.findings.filter(f=>f.check.startsWith('requirement')).map(f=>`${f.status} ${f.check}`),['problem requirement-list-missing']);
 assert(gone.graph.nodes.some(n=>n.id==='scenario:SCN-001'));
 const empty=build(requirementRepo(t,{[REQ_LIST]:'# 要件一覧\n\nまだ無い。\n'}));
 assert.deepEqual(empty.findings.filter(f=>f.check.startsWith('requirement')).map(f=>`${f.status} ${f.check} ${f.node}`),[`problem requirement-list-empty requirements:${REQ_LIST}`]);
 assert.throws(()=>build(requirementRepo(t,{'.agent-skill-chain/fn-test-graph.json':JSON.stringify({schema:'fn-test-graph/v1',requirements:'docs/x.md'})})),/requirements は/);
});

test('the declaration of development.json against the repository; a known gap is reported, not failed',t=>{
 const root=repo(t);
 const drift=driftFindings(root,trackedFiles(root));
 assert.deepEqual(drift.map(f=>[f.check,f.node.split('#')[1]]),[['runner-drift','testRunner'],['runner-drift-unsure','testLayers']],'one .feature file: Gherkin is there');
 assert.match(drift[0].detail,/宣言は cucumber-js、npm test が流すのは node:test/);
 assert.equal(build(root).findings.find(f=>f.check==='runner-drift').status,'problem');
 fs.writeFileSync(path.join(root,'.agent-skill-chain/fn-test-graph.json'),JSON.stringify({schema:'fn-test-graph/v1',known:[{check:'runner-drift',node:'declaration:.agent-skill-chain/project/choices/development.json#testRunner',reason:'owner が決める #1'}]}));
 assert.equal(build(root).findings.find(f=>f.check==='runner-drift').status,'known');
 // The same check on another node is not hidden, and an entry whose finding is gone fails.
 fs.writeFileSync(path.join(root,'.agent-skill-chain/fn-test-graph.json'),JSON.stringify({schema:'fn-test-graph/v1',known:[{check:'runner-drift',node:'declaration:x#gone',reason:'owner が決める #1'}]}));
 const findings=build(root).findings;
 assert.equal(findings.find(f=>f.check==='runner-drift').status,'problem');
 assert.equal(findings.find(f=>f.check==='stale-known').status,'problem');
 fs.writeFileSync(path.join(root,'.agent-skill-chain/fn-test-graph.json'),JSON.stringify({schema:'fn-test-graph/v1',known:[{check:'runner-drift',node:'declaration:x',reason:'番号が無い'}]}));
 assert.throws(()=>build(root),/Issue の番号/);
});

test('roles come from the file roles (.agent-skill-chain/file-roles.json); without them nothing is built',t=>{
 const root=repo(t,{...FILES,'lib/x.mjs':'export function x(){}\n','scripts/y.mjs':'export function y(){}\n','.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**','lib/**'],entry:['bin/**'],test:['test/test_*.mjs'],'test-helper':['test/helpers/**'],script:['scripts/**']}})});
 const graph=staticGraph(root);
 assert.equal(graph.nodes.find(n=>n.id==='function:lib/x.mjs#x').props.role,'source');
 assert.equal(graph.nodes.find(n=>n.id==='function:scripts/y.mjs#y').props.role,'script');
 const none={...FILES};delete none['.agent-skill-chain/file-roles.json'];
 assert.throws(()=>staticGraph(repo(t,none)),/file-roles\.json/);
});

test('the graph is one extractor output of the code graph, and its SQLite answers the reach in SQL',t=>{
 const root=repo(t);
 const result=build(root);
 const output=extractorOutput(result.graph);
 assert.deepEqual(outputErrors(output),[]);
 const inspected=inspect(merge([output]),[]);
 assert.deepEqual(inspected.findings.filter(f=>f.status==='problem'),[],'every kind and every end is in the ontology');
 const out=path.join(tempDir('asc-fn-out-'),'r');
 t.after(()=>fs.rmSync(path.dirname(out),{recursive:true,force:true}));
 const written=write(root,result,out);
 const db=new DatabaseSync(written.sqlite);
 try{
  assert.equal(db.prepare('SELECT count(*) AS n FROM fn_reach_certain WHERE test = ? AND function = ?').get(T('adds'),F('add')).n,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM fn_reach_possible WHERE test = ? AND function = ?').get(T('twice through the CLI'),F('add')).n,1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM fn_outside").get().n>=3,true);
  assert.equal(db.prepare("SELECT props ->> 'role' AS role FROM nodes WHERE id = ?").get(F('add')).role,'source');
 }finally{db.close();}
 assert.throws(()=>write(root,result,path.join(root,'out')),/repo の外/);
});

test('measured: V8 ranges of the test process and of the CLI it starts map onto the nodes; stale ones fail; the comparison finds silent misses',async t=>{
 const root=repo(t);
 const blocksDir=tempDir('asc-fn-blocks-');
 t.after(()=>fs.rmSync(blocksDir,{recursive:true,force:true}));
 const record=await measure(root,{files:['test/test_math.mjs'],jobs:1,timeoutSeconds:120,blocksDir});
 assert.equal(record.runs.length,1);
 const [run]=record.runs;
 assert.equal(run.exit,0);
 // Every V8 range is kept, not only the functions': the block of a branch that did not run is there with count 0.
 const blocks=JSON.parse(fs.readFileSync(run.blocks,'utf8'));
 assert.equal(blocks.schema,'fn-test-graph-blocks/v2');
 // Per process and per function, the function's own range first: not summed by range across processes.
 const ranges=file=>blocks.files[file].flat(2);
 assert(blocks.files['src/math.mjs'].every(p=>p.every(fn=>fn.length>=1)));
 assert(ranges('src/math.mjs').length>ranges('src/math.mjs').filter(([s])=>s===0).length);
 assert(ranges('bin/cli.mjs').some(([,,count])=>count>0),'the CLI the test started is kept too');
 const executed=new Map(run.executed);
 for(const id of [F('add'),F('twice'),F('viaCallback'),F('inc'),F('boxSize'),F('Box.size')])assert(executed.has(id),id);
 assert(!executed.has(F('unused')));
 assert(run.childOnly.includes(F('twice')),'twice ran only in the CLI the test started');
 assert(run.entered.includes(F('twice'))&&!run.entered.includes(F('viaCallback')));
 assert.equal(run.unmapped,0);
 assert(run.processes>=2);
 // The lcov of the same run agrees with the projection on where each executed function starts.
 assert(run.lcov.some(([key,hit])=>key.startsWith('src/math.mjs:1\t')&&hit));
 const file=path.join(tempDir('asc-fn-rec-'),'m.json');
 t.after(()=>fs.rmSync(path.dirname(file),{recursive:true,force:true}));
 fs.writeFileSync(file,JSON.stringify(record));
 const fresh=build(root,{measurement:file});
 assert.deepEqual(fresh.findings.filter(f=>f.check==='stale-measurement'),[]);
 assert.deepEqual(inspect(merge([extractorOutput(fresh.graph,{measured:true})]),[]).findings.filter(f=>f.status==='problem'),[],'executed ends are functions and helpers only');
 assert(!ids(fresh.graph,'executed').some(e=>e.includes('#<module>')||e.endsWith(T('adds'))));
 // A run killed at its limit measured part of the file: it is not measured, and not compared.
 const killed=structuredClone(record);killed.runs[0].signal='SIGKILL';killed.runs[0].exit=null;
 const killedFile=path.join(path.dirname(file),'k.json');fs.writeFileSync(killedFile,JSON.stringify(killed));
 assert.deepEqual(ids(build(root,{measurement:killedFile}).graph,'executed'),[]);
 assert(build(root,{measurement:killedFile}).findings.some(f=>f.check==='unmeasured-run'&&f.status==='unsure'));
 assert.equal(compareGraph(root,killed).totals.pairs_executed,0);
 assert(ids(fresh.graph,'executed').includes(`test:test/test_math.mjs -> ${F('twice')}`));
 // Measured by file only: one test's own answer has no executed function; the file run's are given apart.
 const adds=reachedBy(fresh.graph,T('adds'));
 assert.deepEqual(adds.executed,[]);
 assert(adds.executedByFile.includes(F('add')));
 assert.deepEqual(compareGraph(root,record).invalid,[]);
 const rates=coverageRates(fresh.graph);
 assert.equal(rates.measured,true);
 assert(rates.functions.find(f=>f.id===F('Box.size')).executed,'measured where the static graph could not read');
 // Seams: the CLI's call twice → add was run by the same test file, which may be two tests, one per end: it stays,
 // said to be measured by file. The SQL check of the code graph lists the same seams.
 assert.equal(seams(fresh.graph).find(s=>s.from===F('twice')&&s.to===F('add'))?.status,'file-only');
 assert.deepEqual(sqlSeams(fresh.graph),jsSeams(fresh.graph));
 assert(jsSeams(fresh.graph).length>0);
 assert(unenteredFunctions(fresh.graph,record).includes(F('viaCallback')));
 // The comparison: Box.size ran, its file is linked, no edge reaches it: a silent miss.
 const compared=compareGraph(root,record,{config:{silentMissLimit:{ratio:0,reason:'test'},known:[],sample:[]}});
 assert.equal(compared.totals.silent,1);
 assert.equal(compared.over,true);
 assert(Object.keys(compared.totals.misses).some(c=>c.includes('関数への線が無い')));
 assert.equal(compared.possible.recall<1,true);
 assert.equal(compareGraph(root,record,{config:{silentMissLimit:{ratio:0.5,reason:'test'},known:[],sample:[]}}).over,false);
 // All misses, whatever their cause, have a limit of their own: a miss an unread place explains still counts there.
 const misses=compareGraph(root,record,{config:{silentMissLimit:{ratio:0.5,reason:'test'},missLimit:{ratio:0,reason:'test'},known:[],sample:[]}});
 assert.equal(misses.miss_count,Object.values(misses.totals.misses).reduce((a,b)=>a+b,0));
 assert(misses.miss_count>=1);
 assert.deepEqual([misses.over,misses.over_miss,misses.over_silent],[true,true,false]);
 assert.equal(compareGraph(root,record,{config:{silentMissLimit:{ratio:0.5,reason:'test'},missLimit:{ratio:0.9,reason:'test'},known:[],sample:[]}}).over,false);
 // A body changed and a node gone after measuring: the build fails, naming each.
 const math=path.join(root,'src/math.mjs');
 fs.writeFileSync(math,fs.readFileSync(math,'utf8').replace('return a+b;','return b+a;').replace(/\binc\b/g,'step'));
 const stale=build(root,{measurement:file}).findings.filter(f=>f.check==='stale-measurement');
 // The comparison is not a pass either: a function changed since the run is not left out silently.
 assert(compareGraph(root,record).invalid.some(r=>/関数が \d+ 件/.test(r)));
 // A function whose body changed is not "entered" by the old run: it is a candidate again.
 assert(unenteredFunctions(build(root,{measurement:file}).graph,record).includes(F('add')));
 assert(stale.some(f=>f.node===F('add')&&f.status==='problem'&&/本文が変わった/.test(f.detail)));
 assert(stale.some(f=>f.node===F('inc')&&/点が無い/.test(f.detail)));
});

test('ASC: the static graph of this repository builds with no problem but the known gaps, and fits the code graph',()=>{
 const {graph,findings}=build(ROOT);
 assert.deepEqual(findings.filter(f=>f.status==='problem').map(f=>`${f.check} ${f.node}: ${f.detail}`),[]);
 const output=extractorOutput(graph);
 assert.deepEqual(outputErrors(output),[]);
 assert.deepEqual(inspect(merge([output]),[]).findings.filter(f=>f.status==='problem').map(f=>`${f.check} ${f.node}: ${f.detail}`),[]);
 const rates=coverageRates(graph);
 assert(rates.total>1000,`source functions: ${rates.total}`);
 assert(rates.overall.static_possible>=rates.overall.static_certain);
 assert(graph.nodes.some(n=>n.kind==='test'&&n.props.level==='case'));
 // The first requirement of this repository reaches its code: REQ-BDD-001 → its scenario → the steps → bdd-run's verdict.
 const scenario=graph.nodes.find(n=>n.id==='scenario:SCN-UNIT-BDD-FOUNDATION-001');
 assert.deepEqual(scenario.props.requirements,['REQ-BDD-001']);
 assert(reach([scenario.id],adjacency(graph.edges,new Set(['has_step','defined_by','calls']))).has('function:scripts/bdd-run.mjs#verdict'));
 assert(!findings.some(f=>f.node==='requirement:REQ-BDD-001'),'REQ-BDD-001 has its scenario');
});

test('measured one test at a time, on demand: each test has its own executed edges',async t=>{
 const root=repo(t);
 const record=await measure(root,{files:['test/test_math.mjs'],perTest:'test/test_math.mjs',jobs:2,timeoutSeconds:120});
 const runs=new Map(record.runs.map(r=>[r.test,r]));
 assert.equal(runs.size,6);
 const adds=new Set(runs.get(T('adds')).executed.map(([id])=>id));
 assert(adds.has(F('add'))&&!adds.has(F('twice'))&&!adds.has(F('viaCallback')));
 assert(new Set(runs.get(T('twice through the CLI')).executed.map(([id])=>id)).has(F('twice')));
 const file=path.join(tempDir('asc-fn-rec-'),'m.json');
 t.after(()=>fs.rmSync(path.dirname(file),{recursive:true,force:true}));
 fs.writeFileSync(file,JSON.stringify(record));
 const {graph}=build(root,{measurement:file});
 assert.deepEqual(testsOf(graph,F('viaCallback')).executed,[T('callback')]);
 // Measured test by test: a test's own run is its answer.
 const callback=reachedBy(graph,T('callback'));
 assert(callback.executed.includes(F('viaCallback'))&&!callback.executed.includes(F('twice')));
 // A record of single tests has no run of a whole file to compare: not a pass.
 assert(compareGraph(root,record).invalid.some(r=>/比べられた run が無い/.test(r)));
 // One test ran both ends of twice → add: measured test by test, the seam is tried. SQL and JS agree.
 assert(!seams(graph).some(s=>s.from===F('twice')&&s.to===F('add')));
 assert.deepEqual(sqlSeams(graph),jsSeams(graph));
});

const NAMES=[
 "import test,{describe} from 'node:test';import {add} from '../src/math.mjs';import '../bin/cli.mjs';",
 "const label='x';",
 "test(`fails on ${label}`,()=>{add(1,1);});",
 "describe('group',()=>{test('same',()=>{add(1,2);});});",
 "describe('other',()=>{test('same',()=>{add(2,2);});});",
 "test('alone',()=>{add(3,3);});",
 '',
].join('\n');
test('a test is run alone only when Node can match its name to it alone; a bin imported by a test is not an entry',async t=>{
 const root=repo(t,{...FILES,'test/test_names.mjs':NAMES});
 const N=name=>`test:test/test_names.mjs#${name}`;
 const record=await measure(root,{files:['test/test_names.mjs'],perTest:'test/test_names.mjs',jobs:2,timeoutSeconds:120});
 const runs=new Map(record.runs.map(r=>[r.test,r]));
 // A template title, and a title two tests have, are not measured: recorded with the reason, never as passing nothing.
 assert.match(runs.get(N('fails on ${label}')).reason,/template/);
 assert.match(runs.get(N('group > same')).reason,/同じ題/);
 assert.match(runs.get(N('other > same')).reason,/同じ題/);
 const alone=runs.get(N('alone'));
 assert.deepEqual([alone.matched,alone.expected,usableRun(alone)],[true,1,true]);
 const file=path.join(tempDir('asc-fn-rec-'),'m.json');
 t.after(()=>fs.rmSync(path.dirname(file),{recursive:true,force:true}));
 fs.writeFileSync(file,JSON.stringify(record));
 const built=build(root,{measurement:file});
 assert.deepEqual(built.findings.filter(f=>f.check==='unmeasured-run').map(f=>[f.node,f.status]).sort(),[[N('fails on ${label}'),'unsure'],[N('group > same'),'unsure'],[N('other > same'),'unsure']]);
 assert.deepEqual(testsOf(built.graph,F('add')).executed,[N('alone')]);
 // A pattern that matched no test still reports one test (the file): without the name in the TAP it is not measured.
 assert.equal(usableRun({...alone,matched:false}),false);
 assert.equal(usableRun({...alone,pass:0,fail:0,expected:null}),false,'a run that ran no test');
 assert.equal(usableRun({...alone,pass:2}),false,'more tests ran than the one asked for');
 // The test file imports bin/ in its own process: what it runs there is not entered from an entry.
 const whole=await measure(root,{files:['test/test_names.mjs'],jobs:1,timeoutSeconds:120});
 assert(new Map(whole.runs[0].executed).has(F('twice')),'the bin ran in the test process');
 assert.deepEqual(whole.runs[0].entered,[]);
});

const MORE={
 'src/scope.mjs':[
  "import {add} from './math.mjs';",
  'export function blocky(){ { const add=()=>0; add(); } return add(1,2); }',
  'export function looped(){ for(const add of [()=>1]){ add(); } }',
  '',
 ].join('\n'),
 'src/def.mjs':'export default function run(){ function inner(){ return 0; } return inner(); }\n',
 'src/old.cjs':'function helper(){ return 1; }\nmodule.exports={helper};\n',
 'src/statics.mjs':[
  'export class S{',
  '  static a(){ return 1; }',
  '  static async b(){ return 2; }',
  '  static #c(){ return 3; }',
  '  static d(){ return S.#c(); }',
  '}',
  '',
 ].join('\n'),
 'src/consts.mjs':'export const LIMIT=1;\n',
 'src/mutable.mjs':'export function m(){ return 1; }\n',
 'test/test_mutate.mjs':"import test from 'node:test';import fs from 'node:fs';import {m} from '../src/mutable.mjs';\ntest('changes its source',()=>{m();fs.appendFileSync('src/mutable.mjs','// changed\\n');});\n",
 'test/test_more.mjs':[
  "import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {createRequire} from 'node:module';",
  "import run from '../src/def.mjs';import {twice} from '../src/math.mjs';import {blocky} from '../src/scope.mjs';import {S} from '../src/statics.mjs';import {LIMIT} from '../src/consts.mjs';",
  'const require=createRequire(import.meta.url);',
  "test('default',()=>{assert.equal(run(),0);});",
  "test('overwritten',()=>{let r=twice(1);r=0;assert.equal(r,0);});",
  "test('kept',()=>{const r=twice(2);assert.equal(r,4);});",
  "test('member',()=>{const r=twice(3);assert.equal(r.toFixed(0),'6');});",
  "test('blocky',()=>{blocky();});",
  "test('cjs',()=>{const {helper}=require('../src/old.cjs');helper();});",
  "test('constant',()=>{assert.equal(LIMIT,1);});",
  "test('statics',async()=>{S.a();await S.b();S.d();});",
  "test('two spawns',()=>{spawnSync(process.execPath,['bin/cli.mjs','1']);spawnSync(process.execPath,[process.env.TARGET??'x']);});",
  '',
 ].join('\n'),
};
const M=name=>`test:test/test_more.mjs#${name}`;
test('names hold in their blocks; a default export is the function itself; an export not read is unread; an overwritten result is not asserted; each spawn is read alone',t=>{
 const graph=staticGraph(repo(t,{...FILES,...MORE}));
 const calls=ids(graph,'calls'),covers=ids(graph,'covers');
 // Inside the block, add is the block's own; after it, the import again.
 assert(calls.includes('function:src/scope.mjs#blocky -> function:src/scope.mjs#blocky/add'));
 assert(calls.includes(`function:src/scope.mjs#blocky -> ${F('add')}`));
 assert(!calls.includes(`function:src/scope.mjs#looped -> ${F('add')}`),'a for-of binding is the loop\'s');
 // export default function run(){ function inner(){} }: the default is run, not inner.
 assert(calls.includes(`${M('default')} -> function:src/def.mjs#run`));
 assert(covers.includes(`${M('default')} -> function:src/def.mjs#run`));
 // A file of the repository whose export is not read (module.exports): unread, not "reaches nothing".
 assert(graph.unread.some(u=>u.cause==='unresolved-export'&&u.node===M('cjs')));
 assert.equal(reachedBy(graph,M('cjs')).complete,false);
 // An export that is there but is a value is a value, not unread.
 assert(!graph.unread.some(u=>u.node===M('constant')));
 // A result overwritten before the assert is not asserted; one kept is.
 assert(!covers.includes(`${M('overwritten')} -> ${F('twice')}`));
 assert(covers.includes(`${M('kept')} -> ${F('twice')}`));
 assert(covers.includes(`${M('member')} -> ${F('twice')}`),'a part of the kept result given to an assert is asserted');
 // The first spawn names its file; the second does not, and stays unread though they are in one test.
 assert(ids(graph,'may_reach').includes(`${M('two spawns')} -> function:bin/cli.mjs#<module>`));
 assert(graph.unread.some(u=>u.cause==='spawn'&&u.node===M('two spawns')));
});

test('a destructuring pattern names bindings: declaring them reaches nothing; reading them does',t=>{
 const roles=FILES['.agent-skill-chain/file-roles.json'];
 const graph=staticGraph(repo(t,{'.agent-skill-chain/file-roles.json':roles,
  'src/m.mjs':'export function f(){return 1;}\nexport function g(){return 2;}\n',
  'src/use.mjs':"export async function only(){const {f}=await import('./m.mjs');return 0;}\nexport async function read(){const {g}=await import('./m.mjs');return g;}\nexport function bound({f}){return 0;}\n"}));
 // import() loads the module (the edge to its <module>); the names it binds are not reads of the functions.
 const reach=[...ids(graph,'may_reach'),...ids(graph,'calls')].filter(e=>!e.endsWith('#<module>'));
 assert(!reach.some(e=>e.startsWith('function:src/use.mjs#only ->')),reach.join('\n'));
 assert(!reach.some(e=>e.startsWith('function:src/use.mjs#bound ->')),reach.join('\n'));
 assert(reach.includes('function:src/use.mjs#read -> function:src/m.mjs#g'),reach.join('\n'));
});

test('measured from a directory with a space, static methods included',async t=>{
 const parent=tempDir('asc fn space ');
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const root=path.join(parent,'with space');
 for(const [file,text] of Object.entries({...FILES,...MORE})){fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),text);}
 assert.equal(spawnSync('git',['init','-q'],{cwd:root}).status,0);
 const record=await measure(root,{files:['test/test_more.mjs','test/test_mutate.mjs'],jobs:1,timeoutSeconds:120});
 const more=record.runs.find(r=>r.file==='test/test_more.mjs'),mutate=record.runs.find(r=>r.file==='test/test_mutate.mjs');
 // A run during which a file it loaded changed may have run another version than the one hashed: not used.
 assert.match(mutate.reason,/src\/mutable\.mjs/);
 assert.equal(usableRun(mutate),false);
 assert.equal(usableRun(more),true);
 const executed=new Map(more.executed);
 assert(executed.has('function:src/def.mjs#run'),'the URL of a root with a space is read');
 for(const name of ['S.a','S.b','S.#c','S.d'])assert(executed.has(`function:src/statics.mjs#${name}`),name);
 assert.equal(more.unmapped,0);
});

test('the role sets are the file graph\'s: a role changed there changes the function graph too',()=>{
 const sets=roleSets();
 // No file of the function graph writes one of the file graph's role sets out again: each takes it from there.
 const roles=new Set(['source','entry','vendor','test','test-helper','fixture','script','harness','doc','config']);
 const same=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x));
 const fileSets=[FILE_PARSED,FILE_RUNNABLE,FILE_TEST_SIDE,sets.PARSED,sets.TEST_SIDE];
 for(const file of ['scripts/fn-test-graph.mjs','scripts/fn-test-graph-measure.mjs','scripts/fn-test-graph-extract.mjs']){
  for(const [literal] of fs.readFileSync(path.join(ROOT,file),'utf8').matchAll(/\[\s*'[a-z-]+'(?:\s*,\s*'[a-z-]+')+\s*\]/g)){
   const names=new Set([...literal.matchAll(/'([a-z-]+)'/g)].map(m=>m[1]));
   if(![...names].every(n=>roles.has(n)))continue;
   assert(!fileSets.some(set=>same(set,names)),`${file} writes the role set ${literal} again`);
  }
 }
 assert.equal(sets.RUNNABLE,FILE_RUNNABLE);
 assert.equal(sets.CODE,FILE_CODE);
 assert.deepEqual([...sets.PARSED].sort(),[...FILE_PARSED].filter(r=>r!=='vendor').sort());
 assert.deepEqual([...sets.TEST_SIDE].sort(),[...FILE_TEST_SIDE].filter(r=>sets.PARSED.has(r)).sort());
});

test('a record is updated by the runs measured again; lcov pairs functions by order, not by their names',()=>{
 const old={started:'a',commit:'c1',runs:[{test:'test:a',x:1},{test:'test:b',x:1}]};
 const updated=updateRecord(old,{started:'b',commit:'c2',runs:[{test:'test:b',x:2}]});
 assert.deepEqual(updated.runs,[{test:'test:a',x:1},{test:'test:b',x:2}]);
 assert.deepEqual(updated.updated_from,{started:'a',commit:'c1',kept:1});
 // A failed retry does not replace a usable run: the old one is kept and the failure is listed.
 const usable={test:'test:a',exit:0,signal:null,processes:1,pass:1,fail:0};
 const retried=updateRecord({started:'a',commit:'c1',runs:[usable]},{started:'b',commit:'c2',runs:[{test:'test:a',exit:1,signal:null,processes:1,pass:0,fail:1}]});
 assert.deepEqual(retried.runs,[usable]);
 assert.deepEqual(retried.update_failed.map(f=>[f.test,f.exit]),[['test:a',1]]);
 const lcov=readLcov('SF:src/x.mjs\nFN:1,blocks\nFN:5,blocks\nFNDA:0,blocks\nFNDA:3,blocks\nend_of_record\n','/r');
 assert.deepEqual([...lcov],[['src/x.mjs:1\tblocks\t1',false],['src/x.mjs:5\tblocks\t1',true]]);
 assert.deepEqual([...readLcov('SF:src/x.mjs\nFN:2,f\nFN:2,f\nFNDA:1,f\nFNDA:0,f\n','/r')],[['src/x.mjs:2\tf\t1',true],['src/x.mjs:2\tf\t2',false]],'two functions on one line are two');
 assert.throws(()=>readLcov('SF:src/x.mjs\nFN:1,a\nFNDA:1,b\n','/r'),/並びが合わない/);
});

test('ASC: the sample and the test files the change affects are measured and compared on every run, each part under both limits',async t=>{
 const config=readConfig(ROOT);
 assert(config.sample.length>0&&config.silentMissLimit&&config.missLimit&&config.affected,'sample, silent_miss_limit, miss_limit and affected are set');
 assert(!config.sample.includes('test/test_fn_test_graph.mjs'),'the sample does not measure itself');
 const result=await everyRunCheck(ROOT,{config,exclude:['test/test_fn_test_graph.mjs']});
 for(const line of everyRunReport(result))t.diagnostic(line);
 assert(result.affected.selected.every(s=>s.file!=='test/test_fn_test_graph.mjs'),'the check does not measure itself');
 assert.equal(result.sample.compared.totals.compared_runs,config.sample.length,'every sample file is measured and compared, none skipped');
 assert(result.affected.selected.length<=config.affected.cap);
 assert.deepEqual(result.failures,[]);
});

// The fixture of the every-run check: a sample test of src/a.mjs, and a test of src/b.mjs outside the sample.
const CHECK_FILES={
 'src/a.mjs':'export function a1(x){return x+1;}\nexport function a2(x){return a1(x)*2;}\nexport function a3(x){return a2(x)-1;}\n',
 'src/b.mjs':'export function b1(x){return x-1;}\nexport function b2(x){return b1(x)*3;}\n',
 'test/test_a.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {a1,a2,a3} from '../src/a.mjs';\ntest('a',()=>{assert.equal(a1(1),2);assert.equal(a2(1),4);assert.equal(a3(1),3);});\n",
 'test/test_b.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {b1,b2} from '../src/b.mjs';\ntest('b',()=>{assert.equal(b1(1),0);assert.equal(b2(1),0);});\n",
 'package.json':JSON.stringify({type:'module'}),
 '.agent-skill-chain/file-roles.json':JSON.stringify({schema:'file-roles/v1',roles:{source:['src/**'],test:['test/test_*.mjs'],config:['package.json','.agent-skill-chain/**/*.json']}}),
};
const CHECK_CONFIG={known:[],sample:['test/test_a.mjs'],silentMissLimit:{ratio:0.01,reason:'test'},missLimit:{ratio:0.03,reason:'test'},affected:{cap:5,timeoutSeconds:120,reason:'test'}};
function committed(t,files){
 const root=repo(t,files);
 const g=(...args)=>{const p=spawnSync('git',['-c','user.name=t','-c','user.email=t@example.com','-c','commit.gpgsign=false',...args],{cwd:root,encoding:'utf8'});assert.equal(p.status,0,p.stderr);return p.stdout.trim();};
 g('add','-A');g('commit','-qm','base');
 return {root,g,base:g('rev-parse','HEAD')};
}

test('counterexample: a regression only in a test file outside the sample, but affected by the change, fails the every-run check',async t=>{
 const {root,g,base}=committed(t,CHECK_FILES);
 // The regression: src/b.mjs now runs a getter no edge of the graph reaches (a silent miss), seen only by test_b.
 fs.writeFileSync(path.join(root,'src/b.mjs'),CHECK_FILES['src/b.mjs']+'class Box{get size(){return 1;}}\nexport function b3(){return new Box().size;}\n');
 fs.writeFileSync(path.join(root,'test/test_b.mjs'),CHECK_FILES['test/test_b.mjs'].replace('{b1,b2}','{b1,b2,b3}').replace('assert.equal(b2(1),0);','assert.equal(b2(1),0);assert.equal(b3(),1);'));
 g('add','-A');g('commit','-qm','change');
 const env={ASC_FN_TEST_BASE:base};
 // The sample alone does not see it.
 const sampleOnly=compareGraph(root,await measure(root,{files:CHECK_CONFIG.sample,jobs:1}),{config:CHECK_CONFIG});
 assert.deepEqual([sampleOnly.over,sampleOnly.invalid],[false,[]]);
 const result=await everyRunCheck(root,{config:CHECK_CONFIG,env,jobs:1});
 assert.deepEqual(result.base.files,['src/b.mjs','test/test_b.mjs']);
 assert.deepEqual(result.affected.selected.map(s=>s.file),['test/test_b.mjs']);
 assert.equal(result.sample.compared.over,false);
 assert.equal(result.measured.compared.over_silent,true);
 assert(result.failures.some(f=>f.startsWith('affected: 黙った見落とし 1')),result.failures.join('\n'));
 assert(everyRunReport(result).some(l=>l.includes('test/test_b.mjs')));
 assert.deepEqual(result.changedFunctions,['function:src/b.mjs#Box.size','function:src/b.mjs#b3']);
 // The same miss already in the base, and a change elsewhere in the file: the change wrote no missed code, so it passes
 // (counting every function of the file would fail it on code it did not touch).
 const files={...CHECK_FILES,'src/b.mjs':fs.readFileSync(path.join(root,'src/b.mjs'),'utf8'),'test/test_b.mjs':fs.readFileSync(path.join(root,'test/test_b.mjs'),'utf8')};
 const clean=committed(t,files);
 fs.writeFileSync(path.join(clean.root,'src/b.mjs'),files['src/b.mjs'].replace('x-1','x-2+1'));
 const passed=await everyRunCheck(clean.root,{config:CHECK_CONFIG,env:{ASC_FN_TEST_BASE:clean.base},jobs:1});
 assert.deepEqual(passed.affected.selected.map(s=>s.file),['test/test_b.mjs'],'an uncommitted change is read too');
 assert.deepEqual(passed.changedFunctions,['function:src/b.mjs#b1']);
 assert.equal(passed.measured.notCompared,false);
 assert.deepEqual(passed.failures,[]);
 assert.equal(compareGraph(clean.root,passed.measured.record,{config:CHECK_CONFIG}).over,true,'the whole file would count the old miss');
 // A changed function no affected run reached: nothing to compare, said so, not failed.
 fs.writeFileSync(path.join(clean.root,'src/b.mjs'),files['src/b.mjs']+'export function b4(){return 4;}\n');
 const idle=await everyRunCheck(clean.root,{config:CHECK_CONFIG,env:{ASC_FN_TEST_BASE:clean.base},jobs:1});
 assert.deepEqual([idle.changedFunctions,idle.measured.notCompared,idle.failures],[['function:src/b.mjs#b4'],true,[]]);
 assert(everyRunReport(idle).some(l=>l.includes('比べられなかった')));
});

test('known misses: a listed changed function is reported and not counted, an unlisted one fails, a stale entry fails',async t=>{
 // The base already has the miss (a getter no edge reaches, run by test_b); the change rewrites the getter's body.
 const missing='class Box{get size(){return 1;}}\nexport function b3(){return new Box().size;}\n';
 const files={...CHECK_FILES,'src/b.mjs':CHECK_FILES['src/b.mjs']+missing,
  'test/test_b.mjs':CHECK_FILES['test/test_b.mjs'].replace('{b1,b2}','{b1,b2,b3}').replace('assert.equal(b2(1),0);','assert.equal(b2(1),0);assert.equal(b3(),1);')};
 const {root,base}=committed(t,files);
 fs.writeFileSync(path.join(root,'src/b.mjs'),files['src/b.mjs'].replace('return 1;}}','return 2-1;}}'));
 const env={ASC_FN_TEST_BASE:base};
 const entry=(node,tests=['test/test_b.mjs'])=>({check:'missed-function',node,tests,reason:'test #1'});
 const box='function:src/b.mjs#Box.size';
 // Not listed: the change wrote a function the graph misses, and it fails.
 const unlisted=await everyRunCheck(root,{config:CHECK_CONFIG,env,jobs:1});
 assert.deepEqual(unlisted.changedFunctions,[box]);
 assert(unlisted.failures.some(f=>f.startsWith('affected: 黙った見落とし 1')),unlisted.failures.join('\n'));
 // Listed: the pair is reported, not counted, no failure.
 const listed=await everyRunCheck(root,{config:{...CHECK_CONFIG,known:[entry(box)]},env,jobs:1});
 assert.deepEqual([listed.knownMissed,listed.failures,listed.measured.notCompared],[[`test/test_b.mjs → ${box}`],[],true]);
 assert(everyRunReport(listed).some(l=>l.includes(`数えなかった組（missed-function。試験の file → 関数）: test/test_b.mjs → ${box}`)));
 // Listed for another test file only: the pair test_b → Box.size is not listed, so it is counted and fails.
 const otherFile=await everyRunCheck(root,{config:{...CHECK_CONFIG,known:[entry(box,['test/test_a.mjs'])]},env,jobs:1});
 assert(otherFile.failures.some(f=>f.startsWith('affected: 黙った見落とし 1')),otherFile.failures.join('\n'));
 // A listed function the graph now reaches, and one that is gone: each is stale and fails, here and in the build.
 const stale=[entry('function:src/b.mjs#b1'),entry('function:src/b.mjs#gone'),entry('function:src/a.mjs#a1',['test/test_gone.mjs'])];
 const withStale=await everyRunCheck(root,{config:{...CHECK_CONFIG,known:[entry(box),...stale]},env,jobs:1});
 assert.deepEqual(withStale.failures.map(f=>f.split(':').slice(0,2).join(':')),['stale-known missed-function function:src/b.mjs#b1','stale-known missed-function function:src/b.mjs#gone','stale-known missed-function function:src/a.mjs#a1']);
 const graph=staticGraph(root);
 assert.deepEqual(missedFunctionFindings(graph,[entry(box),...stale]).map(f=>f.node),[box]);
 fs.mkdirSync(path.join(root,'.agent-skill-chain'),{recursive:true});
 fs.writeFileSync(path.join(root,'.agent-skill-chain/fn-test-graph.json'),JSON.stringify({schema:'fn-test-graph/v1',known:[entry(box),...stale]}));
 const findings=build(root).findings;
 assert.equal(findings.find(f=>f.node===box)?.status,'known');
 assert.deepEqual(findings.filter(f=>f.check==='stale-known').map(f=>f.node).sort(),['missed-function function:src/a.mjs#a1','missed-function function:src/b.mjs#b1','missed-function function:src/b.mjs#gone']);
 // An entry without the test files it is missed in is refused.
 fs.writeFileSync(path.join(root,'.agent-skill-chain/fn-test-graph.json'),JSON.stringify({schema:'fn-test-graph/v1',known:[{check:'missed-function',node:box,reason:'test #1'}]}));
 assert.throws(()=>readConfig(root),/tests/);
});

test('the affected test files: most functions first, at most the cap, the rest and the uncovered sources named',t=>{
 const files={...CHECK_FILES,
  'src/c.mjs':'export function c1(){return 1;}\n',
  'test/test_b2.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {b1} from '../src/b.mjs';\ntest('b2',()=>{assert.equal(b1(2),1);});\n",
  'test/test_ab.mjs':"import test from 'node:test';import assert from 'node:assert/strict';import {a1} from '../src/a.mjs';import {b1} from '../src/b.mjs';\ntest('ab',()=>{assert.equal(a1(b1(1)),1);});\n"};
 const graph=staticGraph(repo(t,files));
 const changed=['src/a.mjs','src/b.mjs','src/c.mjs','src/gone.mjs','test/test_b.mjs'];
 const all=affectedTests(graph,changed);
 assert.deepEqual(all.changedSource,['src/a.mjs','src/b.mjs','src/c.mjs']);
 assert.deepEqual(all.selected.map(s=>[s.file,s.functions.length]),[['test/test_a.mjs',3],['test/test_ab.mjs',2],['test/test_b.mjs',2],['test/test_b2.mjs',1]]);
 assert.deepEqual(all.uncovered,['src/c.mjs']);
 const capped=affectedTests(graph,changed,{exclude:['test/test_a.mjs'],cap:2});
 assert.deepEqual(capped.selected.map(s=>s.file),['test/test_ab.mjs','test/test_b.mjs']);
 assert.deepEqual(capped.leftOut.map(s=>s.file),['test/test_b2.mjs'],'over the cap: named, not dropped');
 assert.deepEqual(capped.excluded,['test/test_a.mjs']);
 // The files not compared come with the command that measures and compares them without the limit.
 const report=everyRunReport({base:{commit:'c',how:'h',files:changed},cap:2,affected:capped,changedFunctions:[],sample:null,measured:null,failures:[]});
 assert(report.some(l=>l.includes('measure --out <記録> --file test/test_b2.mjs の後に node scripts/fn-test-graph-measure.mjs compare --measurement <記録>')&&l.includes('既定の 900 秒')),report.join('\n'));
 assert.deepEqual(affectedTests(graph,[]).selected,[]);
});

test('the base of the change: given, from the CI event (fetched when missing), or the merge base with origin; none fails',t=>{
 const {root,g,base}=committed(t,CHECK_FILES);
 assert.throws(()=>changeBase(root,{env:{}}),/base が分からない/,'no base is not "nothing changed"');
 assert.throws(()=>changeBase(root,{env:{ASC_FN_TEST_BASE:'no-such-ref'}}),/commit でない/);
 assert.deepEqual(changeBase(root,{env:{ASC_FN_TEST_BASE:'HEAD'}}),{commit:base,how:'ASC_FN_TEST_BASE'});
 fs.writeFileSync(path.join(root,'src/a.mjs'),'export function a1(x){return x;}\n');g('commit','-qam','second');
 g('update-ref','refs/remotes/origin/main',base);
 assert.deepEqual(changeBase(root,{env:{}}),{commit:base,how:'origin/main との merge base'});
 assert.deepEqual(changedFiles(root,{env:{}}).files,['src/a.mjs']);
 const event=path.join(root,'..',`${path.basename(root)}-event.json`);
 t.after(()=>fs.rmSync(event,{force:true}));
 fs.writeFileSync(event,JSON.stringify({merge_group:{base_sha:base}}));
 assert.match(changeBase(root,{env:{GITHUB_EVENT_PATH:event}}).how,/merge base/);
 // A base the checkout does not have is fetched from origin; one that cannot be fetched fails.
 const remote=committed(t,CHECK_FILES);
 fs.writeFileSync(path.join(remote.root,'src/c.mjs'),'export const c=1;\n');remote.g('add','-A');remote.g('commit','-qm','ahead');
 const ahead=remote.g('rev-parse','HEAD');
 g('remote','add','origin',remote.root);
 fs.writeFileSync(event,JSON.stringify({pull_request:{base:{sha:ahead}}}));
 const fetched=changeBase(root,{env:{GITHUB_EVENT_PATH:event}});
 assert.equal(fetched.how.includes(ahead),true);
 fs.writeFileSync(event,JSON.stringify({pull_request:{base:{sha:'0'.repeat(40)}}}));
 assert.throws(()=>changeBase(root,{env:{GITHUB_EVENT_PATH:event}}),/取れない/);
});

test('a one-commit-deep CI checkout of a branch behind its base is deepened to the merge base, not read against the tip',t=>{
 // The remote: base B, the branch H on B, and the base moved on to M (a change of src/a.mjs the branch did not make).
 const remote=committed(t,CHECK_FILES);
 remote.g('config','uploadpack.allowReachableSHA1InWant','true');
 remote.g('checkout','-qb','feature');
 fs.writeFileSync(path.join(remote.root,'src/b.mjs'),CHECK_FILES['src/b.mjs'].replace('x-1','x-2+1'));remote.g('commit','-qam','branch');
 remote.g('checkout','-q','-');
 fs.writeFileSync(path.join(remote.root,'src/a.mjs'),CHECK_FILES['src/a.mjs'].replace('x+1','x+2-1'));remote.g('commit','-qam','base moved on');
 const tip=remote.g('rev-parse','HEAD');
 const clone=tempDir('asc-fn-graph-clone-');
 t.after(()=>fs.rmSync(clone,{recursive:true,force:true}));
 const p=spawnSync('git',['clone','-q','--depth=1','--branch','feature',pathToFileURL(remote.root).href,clone],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
 const event=path.join(clone,'..',`${path.basename(clone)}-event.json`);
 t.after(()=>fs.rmSync(event,{force:true}));
 fs.writeFileSync(event,JSON.stringify({pull_request:{base:{sha:tip}}}));
 const env={GITHUB_EVENT_PATH:event};
 const base=changeBase(clone,{env});
 assert.equal(base.commit,remote.base);
 assert.match(base.how,/merge base/);
 assert.deepEqual(changedFiles(clone,{env}).files,['src/b.mjs'],'what the base changed since is not read as the branch\'s');
});
