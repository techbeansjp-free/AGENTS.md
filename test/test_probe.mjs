/**
 * `probe pre/post` (shadow): a review finding closed by the project's own declared tests. Two layers:
 * the report parsers on real reporter output of node:test (TAP), jest and vitest (JSON) and pytest (JUnit XML), run
 * everywhere; and live fixture projects per runner (assertion failure, error, pass, timeout, flaky, and a whole
 * pre -> fix -> post round trip). node:test always runs. jest and vitest run when ASC_PROBE_NODE_MODULES names a
 * node_modules directory holding them; pytest runs when ASC_PROBE_PYTEST names it or `pytest` is on PATH. A missing tool
 * skips its runner (reported as a skip, never as a pass). The pytest fixture's .py files are written at test time.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {setTimeout,clearTimeout} from 'node:timers';
import {parseTap,parseJestJson,parseJunit,selectOutcome,stackOrigin,runnerInvocation,declaredCommand,addedHunks,testFileMatch,parseSelector,reviewCatalog,probePre,probePost,probeNotApplicable,runOnce} from '../src/probe.mjs';
import {recheckSection} from '../src/review-evidence.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {WAIT_BOUND_MS} from './helpers/load-bounds.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const W='/w';
// Real reporter output (node 20 TAP, jest 29 and vitest 2 --json, pytest 9 --junitxml), with paths replaced by /w.
const TAP=`TAP version 13
# Subtest: assert fails
not ok 1 - assert fails
  ---
  duration_ms: 4.6
  location: 'file:///w/a.test.mjs:2:1'
  failureType: 'testCodeFailure'
  error: '1 == 2'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: 2
  actual: 1
  operator: '=='
  stack: |-
    TestContext.<anonymous> (file:///w/a.test.mjs:2:33)
  ...
# Subtest: throws
not ok 2 - throws
  ---
  duration_ms: 0.2
  location: 'file:///w/a.test.mjs:3:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of null (reading 'x')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (file:///w/a.test.mjs:3:25)
  ...
# Subtest: invariant
not ok 6 - invariant
  ---
  duration_ms: 1
  location: 'file:///w/a.test.mjs:12:1'
  failureType: 'testCodeFailure'
  error: 'positive'
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  stack: |-
    check (file:///w/lib.mjs:3:3)
    TestContext.<anonymous> (file:///w/a.test.mjs:12:30)
  ...
# Subtest: passes
ok 3 - passes
  ---
  duration_ms: 0.28
  ...
# Subtest: slow
ok 4 - slow # SKIP test name does not match pattern
  ---
  duration_ms: 0.19
  ...
# Subtest: suite
    # Subtest: inner
    not ok 1 - inner
      ---
      duration_ms: 5
      location: 'file:///w/a.test.mjs:9:3'
      failureType: 'testTimeoutFailure'
      error: 'test timed out after 5ms'
      code: 'ERR_TEST_FAILURE'
      ...
    1..1
not ok 5 - suite
  ---
  duration_ms: 6
  location: 'file:///w/a.test.mjs:8:1'
  failureType: 'subtestsFailed'
  error: '1 subtest failed'
  code: 'ERR_TEST_FAILURE'
  ...
1..5
`;
const JEST=JSON.stringify({testResults:[
 {name:'/w/b.test.js',status:'failed',message:'  ● Test suite failed to run\n\n    Cannot find module \'./nope\' from \'b.test.js\'',assertionResults:[]},
 {name:'/w/a.test.js',status:'failed',message:'',assertionResults:[
  {ancestorTitles:[],title:'assert fails',fullName:'assert fails',status:'failed',failureDetails:[{matcherResult:{actual:1,expected:2,name:'toBe',pass:false}}],failureMessages:['Error: expect(received).toBe(expected) // Object.is equality\n\nExpected: 2\nReceived: 1\n    at Object.toBe (/w/a.test.js:2:33)']},
  {ancestorTitles:[],title:'invariant',fullName:'invariant',status:'failed',failureDetails:[{message:'x'}],failureMessages:['AssertionError [ERR_ASSERTION]: positive\n    at check (/w/lib.js:3:3)\n    at Object.<anonymous> (/w/a.test.js:9:3)']},
  {ancestorTitles:[],title:'throws',fullName:'throws',status:'failed',failureDetails:[{}],failureMessages:['TypeError: Cannot read properties of null (reading \'x\')\n    at Object.x (/w/a.test.js:3:25)']},
  {ancestorTitles:[],title:'node assert',fullName:'node assert',status:'failed',failureDetails:[{message:'assert.equal(received, expected)'}],failureMessages:['assert.equal(received, expected)\n\nExpected value to be equal to:\n  2\nReceived:\n  1\n    at Object.equal (/w/a.test.js:4:48)\n    at Promise.then.completed (/w/node_modules/jest-circus/build/utils.js:298:28)']},
  {ancestorTitles:['group'],title:'slow',fullName:'group slow',status:'failed',failureDetails:[{}],failureMessages:['thrown: "Exceeded timeout of 100 ms for a test.\nAdd a timeout value to this test to increase the timeout"']},
  {ancestorTitles:[],title:'passes',fullName:'passes',status:'passed',failureDetails:[],failureMessages:[]},
  {ancestorTitles:[],title:'later',fullName:'later',status:'todo',failureDetails:[],failureMessages:[]}]}]});
const VITEST=JSON.stringify({testResults:[
 {name:'/w/b.test.mjs',status:'failed',message:'Failed to load url ./nope.mjs (resolved id: ./nope.mjs) in /w/b.test.mjs. Does the file exist?',assertionResults:[]},
 {name:'/w/a.test.mjs',status:'failed',message:'',assertionResults:[
  {ancestorTitles:[],title:'assert fails',fullName:'assert fails',status:'failed',failureMessages:['AssertionError: expected 1 to be 2 // Object.is equality\n    at /w/a.test.mjs:2:3'],meta:{}},
  {ancestorTitles:[],title:'throws',fullName:'throws',status:'failed',failureMessages:['TypeError: Cannot read properties of null (reading \'x\')\n    at /w/a.test.mjs:3:25'],meta:{}},
  {ancestorTitles:[],title:'node assert',fullName:'node assert',status:'failed',failureMessages:['AssertionError [ERR_ASSERTION]: 1 == 2\n    at /w/a.test.mjs:4:32'],meta:{}},
  {ancestorTitles:[],title:'slow',fullName:'slow',status:'failed',failureMessages:['Error: Test timed out in 100ms.\nIf this is a long-running test, pass a timeout value'],meta:{}},
  {ancestorTitles:[],title:'passes',fullName:'passes',status:'passed',failureMessages:[],meta:{}},
  {ancestorTitles:[],title:'odd',fullName:'odd',status:'failed',failureMessages:['something else'],meta:{}}]}]});
const JUNIT=`<?xml version="1.0" encoding="utf-8"?><testsuites name="pytest tests"><testsuite name="pytest" errors="1" failures="3" skipped="0" tests="5"><testcase classname="test_a" name="test_assert_fails" time="0.001"><failure message="assert 1 == 2">def test_assert_fails():
&gt;       assert 1 == 2
E       assert 1 == 2

test_a.py:3: AssertionError</failure></testcase><testcase classname="test_a" name="test_throws" time="0.001"><failure message="AttributeError: 'NoneType' object has no attribute 'x'">def test_throws():
&gt;       None.x
E       AttributeError: 'NoneType' object has no attribute 'x'

test_a.py:5: AttributeError</failure></testcase><testcase classname="test_a" name="test_passes" time="0.001" /><testcase classname="test_a" name="test_fixture_error" time="0.001"><error message="failed on setup with &quot;RuntimeError: fixture&quot;">@pytest.fixture
E       RuntimeError: fixture

test_a.py:10: RuntimeError</error></testcase><testcase classname="test_a.TestK" name="test_m" time="0.001"><failure message="AssertionError: msg&#10;assert False">E       AssertionError: msg
E       assert False

test_a.py:15: AssertionError</failure></testcase><testcase classname="test_a" name="test_invariant" time="0.001"><failure message="AssertionError">def test_invariant():
&gt;       total(-1, 1)

test_a.py:20:
lib.py:3: AssertionError</failure></testcase><testcase classname="test_a" name="test_skip" time="0.001"><skipped type="pytest.skip" message="later">later</skipped></testcase><testcase classname="" name="test_b" time="0.000"><error message="collection failure">ImportError while importing test module 'test_b.py'.
E   ModuleNotFoundError: No module named 'nope'</error></testcase></testsuite></testsuites>`;

const sel=(file,name)=>({file,name});
// #2509: runOnce's bound is a function the caller can give (in-process tests): it fires at an event of the run instead of
// a time. Fired, the run is killed as at the timer (timedOut, SIGKILL); a run that ends first cancels it.
test('runOnce: a given bound kills the run when it fires, and a run that ends first cancels it',{skip:process.platform==='win32'},async t=>{
 const dir=tempDir('asc-probe-bound-'),started=path.join(dir,'started');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const atStart=fire=>{let timer;const poll=()=>{if(fs.existsSync(started))fire();else timer=setTimeout(poll,20);};timer=setTimeout(poll,0);return ()=>clearTimeout(timer);};
 const killed=await runOnce(dir,[process.execPath,'-e',`require('fs').writeFileSync(${JSON.stringify(started)},'');setTimeout(()=>{},${WAIT_BOUND_MS})`],{binPath:false,timeoutMs:300,bound:atStart});
 assert.equal(killed.timedOut,true);assert.equal(killed.signal,'SIGKILL');
 let cancelled=false;
 const ended=await runOnce(dir,[process.execPath,'-e','process.exit(3)'],{binPath:false,timeoutMs:300,bound:()=>()=>{cancelled=true;}});
 assert.deepEqual([ended.code,ended.timedOut,cancelled],[3,false,true]);
});
test('reports: assertion failure, error, pass, timeout and skip are told apart for each runner',()=>{
 const tap=parseTap(TAP),o=(k,c,f,n)=>selectOutcome(k,c,sel(f,n),W);
 assert.deepEqual(['assert fails','throws','passes','slow','suite > inner','missing','invariant'].map(n=>o('node:test',tap,'a.test.mjs',n)),['assertion-failure','error','pass','skipped','timeout','not-found','unclassifiable']);
 const jest=parseJestJson(JEST);
 assert.deepEqual(['assert fails','throws','node assert','group > slow','passes','later','missing','invariant'].map(n=>o('jest',jest,'a.test.js',n)),['assertion-failure','error','assertion-failure','timeout','pass','skipped','not-found','unclassifiable']);
 assert.equal(o('jest',jest,'b.test.js','x'),'error','a suite that fails to load is an error, not an assertion');
 const vitest=parseJestJson(VITEST);
 assert.deepEqual(['assert fails','throws','node assert','slow','passes','odd'].map(n=>o('vitest',vitest,'a.test.mjs',n)),['assertion-failure','error','assertion-failure','timeout','pass','unclassifiable']);
 assert.equal(o('vitest',vitest,'b.test.mjs','x'),'error');
 const junit=parseJunit(JUNIT);
 assert.deepEqual(['test_assert_fails','test_throws','test_passes','test_fixture_error','TestK::test_m','test_skip','test_nothing','test_invariant'].map(n=>o('pytest',junit,'test_a.py',n)),['assertion-failure','error','pass','error','assertion-failure','skipped','not-found','unclassifiable']);
 assert.equal(o('pytest',junit,'test_b.py','test_x'),'error','a collection failure (the import fails) is an error');
 assert.equal(stackOrigin('x (node:internal/process/task_queues:95:5)\n    at y (file:///w/a.test.mjs:2:1)'),'/w/a.test.mjs','node: frames are not a place');
 // An assert in the product code (an invariant) is not the test's own check: the place is read from the stack.
 // Two cases of the same name with different results are not a verdict.
 const twice=parseTap('ok 1 - t\n  ---\n  location: \'file:///w/a.test.mjs:1:1\'\n  ...\nnot ok 2 - t\n  ---\n  location: \'file:///w/a.test.mjs:2:1\'\n  failureType: \'testCodeFailure\'\n  name: \'AssertionError\'\n  stack: |-\n    x (file:///w/a.test.mjs:2:1)\n  ...\n');
 assert.equal(selectOutcome('node:test',twice,sel('a.test.mjs','t'),W),'ambiguous');
});

test('runner detection: only node --test, jest, vitest and pytest; selection and report options are added',()=>{
 const t={file:'test/a.test.mjs',name:'g > a.b'};
 const node=runnerInvocation(['node','--test','--test-reporter','spec','--import','./setup.mjs','test/'],t,'/r');
 assert.deepEqual(node.argv,['node','--test','--import','./setup.mjs','--test-reporter=tap','--test-reporter-destination=/r','--test-name-pattern=a\\.b','test/a.test.mjs']);
 assert.equal(runnerInvocation(['npx','jest','--coverage'],t,'/r').kind,'jest');
 assert.deepEqual(runnerInvocation(['vitest'],t,'/r').argv.slice(0,2),['vitest','run']);
 assert.match(runnerInvocation(['vitest','watch'],t,'/r').reason,/not a single run/);
 assert.equal(runnerInvocation(['python3','-m','pytest','-q'],{file:'t/test_a.py',name:'K::test_m'},'/r').argv.at(-1),'t/test_a.py::K::test_m');
 assert.match(runnerInvocation(['make','test'],t,'/r').reason,/not supported/);
 assert.match(runnerInvocation(['node','test/run.mjs'],t,'/r').reason,/not supported/);
 assert.throws(()=>parseSelector('a.test.mjs'),/<file>::<test name>/);
 assert.throws(()=>parseSelector('../a.mjs::x'),/relative path/);
});

test('test file at post: only a later recorded pre file appending whole lines keeps it; any other change does not',()=>{
 const patch='diff --git a/t.mjs b/t.mjs\n--- a/t.mjs\n+++ b/t.mjs\n@@ -1,1 +1,4 @@\n x\n+test(\'a\',()=>{\n+ assert.equal(f(),1);\n+});\n';
 assert.deepEqual(addedHunks(patch),[["test('a',()=>{",' assert.equal(f(),1);','});']]);
 const pre="import {f} from './lib.mjs';\ntest('a',()=>{\n assert.equal(f(),1);\n});\n",rec=b=>({fileSha256:createHash('sha256').update(b).digest('hex'),fileBytes:Buffer.byteLength(b)});
 const m=(text,from=pre)=>testFileMatch(Buffer.from(text),rec(from),[rec(text)]);
 assert.equal(m(pre),'exact');
 assert.equal(m(pre.replace(/\n/g,'\r\n')),'exact','CRLF in the checkout is the LF blob');
 assert.equal(m(pre+"test('b',()=>{});\n"),'contained','a later test appended, recorded by its own pre');
 assert.equal(testFileMatch(Buffer.from(pre+'f=()=>1;\n'),rec(pre)),'changed','an appended line no pre recorded');
 assert.equal(m(pre.replace("import {f} from './lib.mjs';",'const f=()=>1;')),'changed','an existing line (the import) rewritten');
 assert.equal(m('const f=()=>1;\n'+pre),'changed','a line inserted before the pre file');
 assert.equal(m(pre.replace(' assert.equal(f(),1);',' return;\n assert.equal(f(),1);')),'changed','a line inserted into the recorded test');
 assert.equal(m(pre.replace('f(),1','f(),2')),'changed');
 // A pre file without a final newline: text glued onto its last line is a change, a new line is not.
 const open=pre.slice(0,-1);
 assert.equal(m(open+' && false',open),'changed');assert.equal(m(open+"\ntest('b',()=>{});",open),'contained');
 assert.equal(testFileMatch(Buffer.from(pre+'x\n'),rec(pre),[rec(pre+'y\n')]),'changed','another pre file is not this one');
 assert.equal(testFileMatch(Buffer.from(pre+'x\n'),{fileSha256:rec(pre).fileSha256}),'changed','a record without its size is never contained');
});

test('pytest: the selected file not loading, or one name matching several modules, does not take another test\'s result',()=>{
 const t=sel('tests/test_x.py','test_m');
 const other={file:null,classname:'b.tests.test_x',names:['test_m'],status:'pass'};
 assert.equal(selectOutcome('pytest',[other],t,W),'pass','a suffix match alone is taken');
 assert.equal(selectOutcome('pytest',[{file:null,module:'tests/test_x.py',names:[],status:'file-failure'},other],t,W),'error');
 assert.equal(selectOutcome('pytest',[other,{...other,classname:'a.tests.test_x'}],t,W),'ambiguous');
});

// ---- Live fixture projects ----

const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',env:{...process.env,GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'}});
function project(t,files,testCommand){
 const dir=tempDir('asc-probe-project-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const all={'.gitignore':'node_modules\n__pycache__\n',...files};
 if(testCommand)all['.agent-skill-chain/light-path.json']=JSON.stringify({enabled:false,testCommand});
 for(const [name,text] of Object.entries(all)){fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text);}
 git(dir,'init','-q','-b','main');git(dir,'add','-A');git(dir,'commit','-qm','base');
 const out=tempDir('asc-probe-out-');t.after(()=>fs.rmSync(out,{recursive:true,force:true}));
 return {dir,out};
}
const write=(dir,name,text)=>{fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true});fs.writeFileSync(path.join(dir,name),text);};

/** One runner: its fixture files and test sources. counter: a file outside the worktree that makes `flaky` alternate. */
function nodeModules(){const d=process.env.ASC_PROBE_NODE_MODULES;return d&&fs.existsSync(d)?path.resolve(d):null;}
function pytestBin(){
 const e=process.env.ASC_PROBE_PYTEST;if(e)return fs.existsSync(e)?e:null;
 const w=spawnSync('pytest',['--version'],{encoding:'utf8'});return w.status===0?'pytest':null;
}
const RUNNERS={
 'node:test':{
  available:()=>null,
  files:()=>({'lib.mjs':'export const sum=(a,b)=>a+b+1;\n'}),
  command:()=>[process.execPath,'--test','test/'],
  testFile:'test/sum.test.mjs',fixed:['lib.mjs','export const sum=(a,b)=>a+b;\n'],
  names:{sum:'sum',throws:'throws',passes:'passes',slow:'slow',flaky:'flaky'},
  source:counter=>`import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {sum} from '../lib.mjs';
test('sum',()=>{assert.equal(sum(2,2),4);});
test('throws',()=>{null.x;});
test('passes',()=>{assert.equal(1,1);});
test('slow',async()=>{fs.writeFileSync(${JSON.stringify(counter+'.pid.tmp')},String(process.pid));fs.renameSync(${JSON.stringify(counter+'.pid.tmp')},${JSON.stringify(counter+'.pid')});await new Promise(r=>setTimeout(r,60000));});
test('flaky',()=>{const n=Number(fs.readFileSync(${JSON.stringify(counter)},'utf8')||0);fs.writeFileSync(${JSON.stringify(counter)},String(n+1));assert.equal(n%2,0);});
`},
 jest:{
  available:()=>nodeModules()&&fs.existsSync(path.join(nodeModules(),'.bin','jest'))?null:'ASC_PROBE_NODE_MODULES with jest is not set',
  files:()=>({'package.json':JSON.stringify({scripts:{test:'jest'}}),'lib.js':'exports.sum=(a,b)=>a+b+1;\n'}),
  command:()=>['npm','test'],link:true,
  testFile:'sum.test.js',fixed:['lib.js','exports.sum=(a,b)=>a+b;\n'],
  names:{sum:'sum',throws:'throws',passes:'passes',slow:'slow',flaky:'flaky'},
  source:counter=>`const fs=require('fs');const {sum}=require('./lib.js');
test('sum',()=>{expect(sum(2,2)).toBe(4);});
test('throws',()=>{null.x;});
test('passes',()=>{expect(1).toBe(1);});
test('slow',async()=>{fs.writeFileSync(${JSON.stringify(counter+'.pid.tmp')},String(process.pid));fs.renameSync(${JSON.stringify(counter+'.pid.tmp')},${JSON.stringify(counter+'.pid')});await new Promise(r=>setTimeout(r,60000));},60000);
test('flaky',()=>{const n=Number(fs.readFileSync(${JSON.stringify(counter)},'utf8')||0);fs.writeFileSync(${JSON.stringify(counter)},String(n+1));expect(n%2).toBe(0);});
`},
 vitest:{
  available:()=>nodeModules()&&fs.existsSync(path.join(nodeModules(),'.bin','vitest'))?null:'ASC_PROBE_NODE_MODULES with vitest is not set',
  files:()=>({'package.json':JSON.stringify({scripts:{test:'vitest run'}}),'lib.mjs':'export const sum=(a,b)=>a+b+1;\n'}),
  command:()=>['npm','test'],link:true,
  testFile:'sum.test.mjs',fixed:['lib.mjs','export const sum=(a,b)=>a+b;\n'],
  names:{sum:'sum',throws:'throws',passes:'passes',slow:'slow',flaky:'flaky'},
  source:counter=>`import {test,expect} from 'vitest';import fs from 'node:fs';import {sum} from './lib.mjs';
test('sum',()=>{expect(sum(2,2)).toBe(4);});
test('throws',()=>{null.x;});
test('passes',()=>{expect(1).toBe(1);});
test('slow',async()=>{fs.writeFileSync(${JSON.stringify(counter+'.pid.tmp')},String(process.pid));fs.renameSync(${JSON.stringify(counter+'.pid.tmp')},${JSON.stringify(counter+'.pid')});await new Promise(r=>setTimeout(r,60000));},60000);
test('flaky',()=>{const n=Number(fs.readFileSync(${JSON.stringify(counter)},'utf8')||0);fs.writeFileSync(${JSON.stringify(counter)},String(n+1));expect(n%2).toBe(0);});
`},
 pytest:{
  available:()=>pytestBin()?null:'pytest is not installed (set ASC_PROBE_PYTEST or put pytest on PATH)',
  files:()=>({'lib.py':'def total(a, b):\n    return a + b + 1\n'}),
  command:()=>[pytestBin()],
  testFile:'test_total.py',fixed:['lib.py','def total(a, b):\n    return a + b\n'],
  names:{sum:'test_sum',throws:'test_throws',passes:'test_passes',slow:'test_slow',flaky:'test_flaky'},
  source:counter=>`import os, time
from lib import total
C = ${JSON.stringify(counter)}
def test_sum():
    assert total(2, 2) == 4
def test_throws():
    None.x
def test_passes():
    assert 1 == 1
def test_slow():
    with open(C + '.pid.tmp', 'w') as f:
        f.write(str(os.getpid()))
    os.replace(C + '.pid.tmp', C + '.pid')
    time.sleep(60)
def test_flaky():
    with open(C) as f:
        n = int(f.read() or 0)
    with open(C, 'w') as f:
        f.write(str(n + 1))
    assert n % 2 == 0
`},
};

for(const [kind,r] of Object.entries(RUNNERS)){
 test(`${kind}: pre tells assertion failure, error, pass, timeout and flaky apart; pre -> fix -> post closes the finding`,async t=>{
  const missing=r.available();if(missing){t.skip(`${kind} skipped: ${missing}`);return;}
  const {dir,out}=project(t,r.files(),r.command());
  if(r.link)fs.symlinkSync(nodeModules(),path.join(dir,'node_modules'));
  const counterDir=tempDir('asc-probe-counter-');t.after(()=>fs.rmSync(counterDir,{recursive:true,force:true}));
  const counter=path.join(counterDir,'n');fs.writeFileSync(counter,'0');
  write(dir,r.testFile,r.source(counter));
  const sel=key=>`${r.testFile}::${r.names[key]}`,status=git(dir,'status','--porcelain');
  const pre=await probePre(dir,['sum','throws','passes','flaky'].map(k=>({finding:k,test:sel(k)})),{output:out,timeoutMs:60000});
  const by=Object.fromEntries(pre.findings.map(f=>[f.finding,f]));
  assert.equal(by.sum.outcome,'assertion-failure',JSON.stringify(pre));assert.equal(by.sum.status,'pre-recorded');assert.equal(by.sum.route,null);
  assert.equal(by.throws.outcome,'error');assert.equal(by.throws.route,'ai-recheck');
  assert.equal(by.passes.outcome,'pass');assert.match(by.passes.reason,/passes before the fix/);
  assert.equal(by.flaky.outcome,'flaky');assert.equal(by.flaky.route,'ai-recheck');
  const slow=await probePre(dir,[{finding:'slow',test:sel('slow')}],{output:out,timeoutMs:kind==='node:test'?3000:8000});
  assert.equal(slow.findings[0].outcome,'timeout');assert.equal(slow.findings[0].route,'ai-recheck');
  // The process that ran the slow test is gone with its group (no leftover after a timeout). #2449: its pid file appears only complete (a
  // rename): the timeout may stop it while it writes, and an empty pid would read as 0, which kill(0,0) finds alive.
  const pid=Number(fs.readFileSync(`${counter}.pid`,'utf8'));
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'},`process ${pid} of the timed-out run is still alive`);
  assert.equal(git(dir,'status','--porcelain'),status,'probe writes nothing into the worktree');
  const record=JSON.parse(fs.readFileSync(path.join(out,'closures.json'),'utf8'));
  const entry=record.entries.find(e=>e.finding==='sum');
  assert.equal(record.shadow,true);assert.equal(entry.runner.kind,kind);assert.match(entry.pre.patchSha256,/^[0-9a-f]{64}$/);
  assert.equal(entry.pre.head,git(dir,'rev-parse','HEAD').trim());assert.equal(entry.env.node,process.version);
  // The fix and the test in one commit, then post at the new HEAD: only the recorded assertion failure closes.
  write(dir,...r.fixed);git(dir,'add','-A');git(dir,'commit','-qm','fix');
  const post=await probePost(dir,{outputs:[out],timeoutMs:60000});
  const closed=Object.fromEntries(post.findings.map(f=>[f.finding,f]));
  assert.equal(closed.sum.closed,true,JSON.stringify(post));assert.equal(closed.sum.testMatch,'exact');assert.equal(closed.sum.outcome,'pass');
  for(const k of ['throws','passes','flaky','slow'])assert.equal(closed[k].closed,false,k);
  const after=JSON.parse(fs.readFileSync(path.join(out,'closures.json'),'utf8')).entries.find(e=>e.finding==='sum');
  assert.equal(after.closedBy.kind,'probe');assert.equal(after.closedBy.postHead,git(dir,'rev-parse','HEAD').trim());assert.equal(after.closedBy.patchSha256,entry.pre.patchSha256);
 });
}

const nodeTest=(name,body)=>`test(${JSON.stringify(name)},()=>{${body}});\n`;
const NODE_HEAD="import test from 'node:test';import assert from 'node:assert/strict';import {f,g} from '../lib.mjs';\n";

test('node:test: shared test file, a later round appending to it, an edited test and a failing post',async t=>{
 const {dir,out}=project(t,{'lib.mjs':'export const f=()=>0;export const g=()=>0;\n','test/old.test.mjs':NODE_HEAD+nodeTest('old','assert.equal(1,1);')},[process.execPath,'--test','test/']);
 const round2=tempDir('asc-probe-round2-');t.after(()=>fs.rmSync(round2,{recursive:true,force:true}));
 // Round 1: two findings in one file, the second test written after pre of the first.
 write(dir,'test/f.test.mjs',NODE_HEAD+nodeTest('f is 1','assert.equal(f(),1);'));
 {const p=await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{output:out});assert.equal(p.findings[0].status,'pre-recorded',JSON.stringify(p));}
 fs.appendFileSync(path.join(dir,'test/f.test.mjs'),nodeTest('g is 2','assert.equal(g(),2);'));
 assert.equal((await probePre(dir,[{finding:'M2',test:'test/f.test.mjs::g is 2'}],{output:out})).findings[0].status,'pre-recorded');
 // Commit the tests only.
 git(dir,'add','test/f.test.mjs');git(dir,'commit','-qm','tests only');
 // The fix left uncommitted: post tests the working tree, so nothing is closed.
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>2;\n');
 let post=await probePost(dir,{outputs:[out]});
 assert.deepEqual(post.findings.map(f=>f.closed),[false,false]);assert.match(post.findings[0].reason,/differs from HEAD \(lib\.mjs\)/);
 git(dir,'add','-A');git(dir,'commit','-qm','fix 1');
 post=await probePost(dir,{outputs:[out]});
 assert.deepEqual(post.findings.map(f=>[f.finding,f.closed,f.testMatch]),[['M1',true,'contained'],['M2',true,'exact']]);
 // Round 2 appends to the same file; post over both rounds reruns round 1 too.
 fs.appendFileSync(path.join(dir,'test/f.test.mjs'),nodeTest('f of 2','assert.equal(f(2),3);'));
 // Another round's pre of a recorded id into the same file (the default output for every round) is refused, not a silent replacement.
 await assert.rejects(probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f of 2'}],{output:out}),/M1 already recorded .* by another round/);
 // An untracked file other than the new tests could change the result: refused.
 write(dir,'helper.mjs','1;\n');
 await assert.rejects(probePre(dir,[{finding:'L1',test:'test/f.test.mjs::f of 2'}],{output:round2}),/uncommitted or untracked.*helper\.mjs/);
 fs.renameSync(path.join(dir,'helper.mjs'),path.join(round2,'helper.mjs'));
 assert.equal((await probePre(dir,[{finding:'L1',test:'test/f.test.mjs::f of 2'}],{output:round2})).findings[0].status,'pre-recorded');
 write(dir,'lib.mjs','export const f=(x=0)=>x?x+1:1;export const g=()=>2;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix 2');
 post=await probePost(dir,{outputs:[out,round2]});
 assert.deepEqual(post.findings.map(f=>[f.finding,f.closed]),[['M1',true],['M2',true],['L1',true]]);
 // A regression fails post.
 write(dir,'lib.mjs','export const f=()=>5;export const g=()=>2;\n');git(dir,'add','-A');git(dir,'commit','-qm','regress');
 post=await probePost(dir,{outputs:[out,round2]});
 let by=Object.fromEntries(post.findings.map(f=>[f.finding,f]));
 assert.equal(by.M1.testMatch,'contained');assert.equal(by.M1.outcome,'assertion-failure');assert.equal(by.M1.closed,false);assert.equal(by.M1.route,'ai-recheck');
 // Only round 1's records passed: round 2's appended test is a change no pre passed here recorded.
 assert.equal((await probePost(dir,{outputs:[out]})).findings[0].testMatch,'changed');
 // Editing a recorded assertion is not the recorded test any more.
 const text=fs.readFileSync(path.join(dir,'test/f.test.mjs'),'utf8');
 write(dir,'test/f.test.mjs',text.replace('assert.equal(g(),2);','assert.equal(g(),0);'));write(dir,'lib.mjs','export const f=(x=0)=>x?x+1:1;export const g=()=>0;\n');
 git(dir,'add','-A');git(dir,'commit','-qm','edit');
 post=await probePost(dir,{outputs:[out,round2]});
 by=Object.fromEntries(post.findings.map(f=>[f.finding,f]));
 assert.equal(by.M2.testMatch,'changed');assert.equal(by.M2.closed,false);assert.match(by.M2.reason,/does not hold the patch/);
 assert.equal(by.M1.testMatch,'changed');assert.equal(by.M1.closed,false);
 // An uncommitted test at post is not the committed test.
 fs.appendFileSync(path.join(dir,'test/f.test.mjs'),'\n');
 assert.equal((await probePost(dir,{outputs:[round2]})).findings[0].testMatch,'uncommitted');
});

test('not closed by machine: no declared command, an unsupported runner, an npm script that is not one command',async t=>{
 const none=project(t,{'a.mjs':'1;\n'},null);write(none.dir,'a.test.mjs','x');
 let r=await probePre(none.dir,[{finding:'H1',test:'a.test.mjs::x'}],{output:none.out});
 assert.deepEqual([r.findings[0].status,r.findings[0].route],['not-machine','ai-recheck']);assert.match(r.findings[0].reason,/no testCommand is declared/);
 const make=project(t,{'a.mjs':'1;\n'},['make','test']);write(make.dir,'a.test.mjs','x');
 r=await probePre(make.dir,[{finding:'H1',test:'a.test.mjs::x'}],{output:make.out});
 assert.match(r.findings[0].reason,/not supported/);assert.equal(r.findings[0].route,'ai-recheck');
 const chained=project(t,{'package.json':JSON.stringify({scripts:{test:'node --test && echo ok'}})},['npm','test']);
 assert.match(declaredCommand(chained.dir).reason,/not one plain command/);
 const plain=project(t,{'package.json':JSON.stringify({scripts:{test:'node --test test/'}})},['npm','test']);
 assert.deepEqual(declaredCommand(plain.dir).argv,['node','--test','test/']);
 // pre refuses a fix that is already in the tree, and post without pre has nothing to run.
 const dirty=project(t,{'lib.mjs':'1;\n'},[process.execPath,'--test']);write(dirty.dir,'lib.mjs','2;\n');write(dirty.dir,'a.test.mjs','x');
 await assert.rejects(probePre(dirty.dir,[{finding:'H1',test:'a.test.mjs::x'}],{output:dirty.out}),/only the new tests may be uncommitted/);
 assert.match((await probePost(dirty.dir,{outputs:[dirty.out]})).findings[0].reason,/run probe pre first/);
 await assert.rejects(probePre(dirty.dir,[{finding:'H1',test:'a.test.mjs::x'}],{output:path.join(dirty.dir,'out')}),/outside the worktree/);
});

test('shadow: a review round is read, never written; finding ids are checked against its asc-findings block when there is one',async t=>{
 const {dir}=project(t,{'lib.mjs':'export const f=()=>0;export const g=()=>0;\n'},[process.execPath,'--test','test/']);
 const review=tempDir('asc-probe-review-');t.after(()=>fs.rmSync(review,{recursive:true,force:true}));
 const status=JSON.stringify({status:'completed',review:{kind:'initial',findings:{status:'ok',count:{high:0,medium:1,low:0}}}});
 const result='## ASC findings\nM1 f.\n```asc-findings\n[{"id":"M1","severity":"Medium","basis":"requirement","where":"lib.mjs:1","counterexample":"f() -> 1","expressible":"test"}]\n```\nASC-REVIEW high=0 medium=1 low=0\n';
 write(review,'status.json',status);write(review,'result.txt',result);
 assert.deepEqual(reviewCatalog(review).ids,['M1']);
 write(dir,'test/f.test.mjs',NODE_HEAD+nodeTest('f is 1','assert.equal(f(),1);'));
 await assert.rejects(probePre(dir,[{finding:'M9',test:'test/f.test.mjs::f is 1'}],{review}),/not in the review's asc-findings block/);
 const pre=await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{review});
 assert.equal(pre.findings[0].status,'pre-recorded');
 const rec=JSON.parse(fs.readFileSync(path.join(review,'closures.json'),'utf8'));
 assert.equal(rec.review.findingsCatalog,'ok');assert.match(rec.entries[0].findingKey,/^[0-9a-f]{64}:M1$/);assert.equal(rec.review.statusSha256.length,64);
 // No catalog (a result without the block): ids are taken as given.
 write(review,'result.txt','M2 g.\nASC-REVIEW high=0 medium=1 low=0\n');
 write(dir,'test/g.test.mjs',NODE_HEAD+nodeTest('g is 2','assert.equal(g(),2);'));
 assert.equal((await probePre(dir,[{finding:'M2',test:'test/g.test.mjs::g is 2'}],{review})).findings[0].status,'pre-recorded');
 write(review,'result.txt',result);
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>2;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix');
 const post=await probePost(dir,{reviews:[review]});
 assert.deepEqual(post.findings.map(f=>f.closed),[true,true]);
 assert.equal(fs.readFileSync(path.join(review,'status.json'),'utf8'),status,'status.json (and its hash in the review chain) is unchanged');
 assert.equal(fs.readFileSync(path.join(review,'result.txt'),'utf8'),result);
 // Default output: the worktree's own Git directory, outside the tree.
 write(dir,'test/h.test.mjs',NODE_HEAD+nodeTest('h','assert.equal(f(),9);'));
 const own=await probePre(dir,[{finding:'X1',test:'test/h.test.mjs::h'}]);
 assert.equal(own.file,path.join(git(dir,'rev-parse','--absolute-git-dir').trim(),'asc-probe','closures.json'));
});

test('pre again in the same round after post said so; another round\'s record (also one without a pre) is kept',async t=>{
 const {dir,out}=project(t,{'lib.mjs':'export const f=()=>0;export const g=()=>0;\n'},[process.execPath,'--test','test/']);
 const review=tempDir('asc-probe-redo-');t.after(()=>fs.rmSync(review,{recursive:true,force:true}));
 write(review,'result.txt','## ASC findings\n```asc-findings\n[{"id":"M1"}]\n```\nASC-REVIEW high=0 medium=1 low=0\n');
 const base=git(dir,'rev-parse','HEAD').trim();
 write(dir,'test/f.test.mjs',NODE_HEAD+nodeTest('f is 1','assert.equal(f(),1);'));
 assert.equal((await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{review})).findings[0].status,'pre-recorded');
 // The test was edited during the fix: post says to run pre again.
 write(dir,'test/f.test.mjs',NODE_HEAD+nodeTest('f is 1','assert.equal(f(),1);assert.equal(f()+1,2);'));write(dir,'lib.mjs','export const f=()=>1;export const g=()=>0;\n');
 git(dir,'add','-A');git(dir,'commit','-qm','fix with an edited test');
 let post=await probePost(dir,{reviews:[review]});assert.equal(post.findings[0].testMatch,'changed');
 // pre again at the unfixed code with the edited test, same --review: accepted, and post then closes it.
 const edited=fs.readFileSync(path.join(dir,'test/f.test.mjs'),'utf8'),fixed=git(dir,'rev-parse','HEAD').trim();
 git(dir,'checkout','-q','-b','redo',base);write(dir,'test/f.test.mjs',edited);
 assert.equal((await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{review})).findings[0].status,'pre-recorded');
 fs.rmSync(path.join(dir,'test/f.test.mjs'));git(dir,'merge','-q','--ff-only',fixed);
 post=await probePost(dir,{reviews:[review]});assert.deepEqual([post.findings[0].closed,post.findings[0].testMatch],[true,'exact']);
 // Without --review the round is the HEAD: a record with no pre (no test file then) is not replaced by a later round.
 assert.equal((await probePre(dir,[{finding:'L1',test:'test/missing.test.mjs::x'}],{output:out})).findings[0].reason,'test file not found: test/missing.test.mjs');
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>3;\n');git(dir,'add','-A');git(dir,'commit','-qm','later');
 write(dir,'test/g.test.mjs',NODE_HEAD+nodeTest('g','assert.equal(g(),2);'));
 await assert.rejects(probePre(dir,[{finding:'L1',test:'test/g.test.mjs::g'}],{output:out}),/L1 already recorded .* by another round/);
});

test('an existing line of a shared test file rewritten in the fix commit is not the recorded test; post runs at the root only',async t=>{
 const {dir,out}=project(t,{'lib.mjs':'export const f=()=>0;export const g=()=>0;\n','test/f.test.mjs':NODE_HEAD+nodeTest('old','assert.equal(1,1);')},[process.execPath,'--test','test/']);
 fs.appendFileSync(path.join(dir,'test/f.test.mjs'),nodeTest('f is 1','assert.equal(f(),1);'));
 assert.equal((await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{output:out})).findings[0].status,'pre-recorded');
 // The shortcut: the import replaced by a stub, lib.mjs left unfixed.
 const text=fs.readFileSync(path.join(dir,'test/f.test.mjs'),'utf8');
 write(dir,'test/f.test.mjs',text.replace("import {f,g} from '../lib.mjs';",'const f=()=>1;'));git(dir,'add','-A');git(dir,'commit','-qm','stub');
 let post=await probePost(dir,{outputs:[out]});
 assert.deepEqual([post.findings[0].testMatch,post.findings[0].closed],['changed',false]);
 // The same shortcut appended at the end (a stub registered after the test; node:test runs tests after the module loads).
 write(dir,'test/f.test.mjs',text+'globalThis.__stub=1;\n');git(dir,'add','-A');git(dir,'commit','-qm','append');
 post=await probePost(dir,{outputs:[out]});
 assert.deepEqual([post.findings[0].testMatch,post.findings[0].closed],['changed',false]);
 await assert.rejects(probePost(path.join(dir,'test'),{outputs:[out]}),/root of a worktree/);
});

test('a runner that ends normally leaves no process of its group behind',{skip:process.platform==='win32'&&'process groups are POSIX'},async t=>{
 const {dir,out}=project(t,{'lib.mjs':'export const f=()=>0;\n'},[process.execPath,'--test','test/']);
 const pidFile=path.join(out,'child.pid');
 write(dir,'test/f.test.mjs',`import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {spawn} from 'node:child_process';import {f} from '../lib.mjs';
test('f is 1',()=>{const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});c.unref();fs.appendFileSync(${JSON.stringify(pidFile)},c.pid+'\\n');assert.equal(f(),1);});\n`);
 // #2427: the children (one per run of the test) never end by themselves, so only the stop of the group ends them; they
 // are killed after the test either way.
 let pids=[];t.after(()=>{for(const pid of pids)try{process.kill(pid,'SIGKILL');}catch{ /* Already stopped with its group. */ }});
 try{assert.equal((await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{output:out})).findings[0].status,'pre-recorded');}
 finally{if(fs.existsSync(pidFile))pids=fs.readFileSync(pidFile,'utf8').split('\n').filter(Boolean).map(Number);}
 assert.ok(pids.length,'the test recorded its children');
 // #2427: a wait for a state with the bound for a stuck run (WAIT_BOUND_MS), not a fixed few seconds a loaded machine can pass
 const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
 for(const end=Date.now()+WAIT_BOUND_MS;pids.some(alive)&&Date.now()<end;)await delay(100);
 assert.deepEqual(pids.filter(alive),[],'processes started by the test are still alive');
});

// #2268 (v0.5.408: 3 of 12 findings closed by probe were unresolved at re-check 1, each because another place of the same
// kind was not fixed): a finding is closed only when every place its catalogue lists has a test or a reason.
const SAME_HEAD=NODE_HEAD.replace('{f,g}','{f,g,h}');
function sameKindReview(t){
 const review=tempDir('asc-probe-same-');t.after(()=>fs.rmSync(review,{recursive:true,force:true}));
 const catalog=[{id:'M1',severity:'Medium',basis:'requirement',where:'lib.mjs:1',counterexample:'f() -> 1',expressible:'test',sameKind:[{where:'lib.mjs:2',counterexample:'g() -> 1'},{where:'lib.mjs:3',counterexample:'h() -> 1'}]},{id:'M2',severity:'Medium',basis:'requirement',where:'lib.mjs:1',counterexample:'f() -> 1',expressible:'test'}];
 write(review,'result.txt',`## ASC findings\n\`\`\`asc-findings\n${JSON.stringify(catalog)}\n\`\`\`\nASC-REVIEW high=0 medium=2 low=0\n`);
 return review;
}
const LIB0='export const f=()=>0;export const g=()=>0;export const h=()=>0;\n';
test('sameKind: the main test alone is partial, and the summary names the places without a test or a reason',async t=>{
 const {dir}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 const review=sameKindReview(t);
 write(dir,'test/f.test.mjs',SAME_HEAD+nodeTest('f is 1','assert.equal(f(),1);')+nodeTest('f is 1 again','assert.equal(f()+0,1);'));
 const pre=await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'},{finding:'M2',test:'test/f.test.mjs::f is 1 again'}],{review});
 assert.deepEqual(pre.findings.map(f=>f.status),['pre-recorded','pre-recorded'],JSON.stringify(pre));
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>0;export const h=()=>0;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix f only');
 const post=await probePost(dir,{reviews:[review]});
 const m1=post.findings.find(f=>f.finding==='M1'),m2=post.findings.find(f=>f.finding==='M2');
 assert.deepEqual([m1.closed,m1.status,m1.route],[false,'partial','ai-recheck'],JSON.stringify(post));
 assert.deepEqual([m2.closed,m2.status],[true,'closed'],'a finding without sameKind closes as before');
 assert.deepEqual(post.summary,['M1: partial。同じ種類の箇所 lib.mjs:2, lib.mjs:3 にtestも要求外の理由も無い','M2: closed']);
 const entry=JSON.parse(fs.readFileSync(path.join(review,'closures.json'),'utf8')).entries.find(e=>e.finding==='M1');
 assert.deepEqual([entry.status,entry.closedBy,entry.route],['partial',null,'ai-recheck'],'partial is not closed in the record either');
});
test('sameKind: a test (failing before, passing after the fix) or a reason for every place closes the finding',async t=>{
 const {dir}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 const review=sameKindReview(t);
 write(dir,'test/f.test.mjs',SAME_HEAD+nodeTest('f is 1','assert.equal(f(),1);')+nodeTest('g is 1','assert.equal(g(),1);'));
 const excluded=[{finding:'M1',where:'lib.mjs:3',reason:'h is not in the request (only f and g are)'}];
 await assert.rejects(probePre(dir,[{finding:'M1',test:'test/f.test.mjs::g is 1',where:'lib.mjs:9'}],{review}),/lib\.mjs:9 is not a sameKind place of M1 .*lib\.mjs:2, lib\.mjs:3/);
 const pre=await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'},{finding:'M1',test:'test/f.test.mjs::g is 1',where:'lib.mjs:2'}],{review,notApplicable:excluded});
 assert.deepEqual(pre.findings.map(f=>[f.finding,f.where??null,f.status]),[['M1',null,'pre-recorded'],['M1','lib.mjs:2','pre-recorded']],JSON.stringify(pre));
 // The place's test still fails after a fix of the main place only: still partial.
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>0;export const h=()=>0;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix f');
 let post=await probePost(dir,{reviews:[review]});
 assert.deepEqual(post.summary,['M1: partial。同じ種類の箇所 lib.mjs:2 にtestも要求外の理由も無い'],JSON.stringify(post));
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>1;export const h=()=>0;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix g');
 post=await probePost(dir,{reviews:[review]});
 assert.deepEqual(post.summary,['M1: closed'],JSON.stringify(post));
 assert.equal(post.findings.find(f=>f.finding==='M1'&&!f.where).closed,true);
 const record=JSON.parse(fs.readFileSync(path.join(review,'closures.json'),'utf8'));
 assert.deepEqual(record.notApplicable.map(n=>[n.finding,n.where,n.reason]),[['M1','lib.mjs:3','h is not in the request (only f and g are)']]);
 assert.equal(record.entries.find(e=>e.finding==='M1'&&e.where===null).closedBy.kind,'probe');
});
test('sameKind: a malformed sameKind is no catalogue error, and a record written before sameKind still closes',async t=>{
 const review=tempDir('asc-probe-bad-');t.after(()=>fs.rmSync(review,{recursive:true,force:true}));
 write(review,'result.txt','```asc-findings\n[{"id":"M1","sameKind":"lib.mjs:2"},{"id":"M2","sameKind":[{"counterexample":"no where"}]}]\n```\nASC-REVIEW high=0 medium=2 low=0\n');
 const catalog=reviewCatalog(review);
 assert.deepEqual([catalog.catalog,catalog.ids],['ok',['M1','M2']]);
 assert.equal(catalog.sameKind?.M1,undefined);assert.equal(catalog.sameKind?.M2,undefined);
 // An older record: no where, no sameKind, no notApplicable.
 const {dir,out}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 write(dir,'test/f.test.mjs',SAME_HEAD+nodeTest('f is 1','assert.equal(f(),1);'));
 await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{output:out});
 const file=path.join(out,'closures.json'),old=JSON.parse(fs.readFileSync(file,'utf8'));
 delete old.sameKind;delete old.notApplicable;for(const e of old.entries)delete e.where;
 fs.writeFileSync(file,JSON.stringify(old));
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>0;export const h=()=>0;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix');
 const post=await probePost(dir,{outputs:[out]});
 assert.deepEqual([post.findings[0].closed,post.findings[0].status],[true,'closed'],JSON.stringify(post));
});
test('sameKind: malformed places beside well-formed ones are dropped, and the well-formed places are kept',async t=>{
 const review=tempDir('asc-probe-mixed-');t.after(()=>fs.rmSync(review,{recursive:true,force:true}));
 write(review,'result.txt','```asc-findings\n[{"id":"M1","sameKind":[{"where":"lib.mjs:2","counterexample":"g() -> 1"},{"counterexample":"no where"},"lib.mjs:4",null,{"where":7},{"where":"  "},{"where":"lib.mjs:3"}]}]\n```\nASC-REVIEW high=0 medium=1 low=0\n');
 const catalog=reviewCatalog(review);
 assert.equal(catalog.catalog,'ok');
 assert.deepEqual(catalog.sameKind.M1,[{where:'lib.mjs:2',counterexample:'g() -> 1'},{where:'lib.mjs:3',counterexample:null}]);
 // The kept places still hold the finding open until each has a test or a reason.
 const {dir}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 write(dir,'test/f.test.mjs',SAME_HEAD+nodeTest('f is 1','assert.equal(f(),1);'));
 await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],{review});
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>0;export const h=()=>0;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix f only');
 const post=await probePost(dir,{reviews:[review]});
 assert.deepEqual(post.summary,['M1: partial。同じ種類の箇所 lib.mjs:2, lib.mjs:3 にtestも要求外の理由も無い'],JSON.stringify(post));
});
test('CLI: --where follows a --test, --not-applicable needs --reason, and pre takes reasons alone',t=>{
 const bin=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
 const {dir}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 const review=sameKindReview(t);
 const run=(...args)=>spawnSync(process.execPath,[bin,'probe','pre',dir,'--review',review,...args],{encoding:'utf8'});
 for(const bad of [['--where','lib.mjs:2','--finding','M1','--test','a.mjs::x'],['--not-applicable','M1:lib.mjs:3'],['--not-applicable','M1','--reason','x'],['--reason','x']]){
  const r=run(...bad);assert.equal(r.status,1,`${bad.join(' ')}: ${r.stdout}`);assert.match(r.stderr,/probe pre/);
 }
 const r=run('--not-applicable','M1:lib.mjs:3','--reason','outside the request');
 assert.equal(r.status,0,r.stderr);
 assert.deepEqual(JSON.parse(r.stdout).notApplicable.map(n=>[n.finding,n.where]),[['M1','lib.mjs:3']]);
});
test('CLI: an empty or blank reason, an empty, blank or multi-line place and an over-long text are refused',t=>{
 const bin=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
 const {dir}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 const review=sameKindReview(t);
 const run=(...args)=>spawnSync(process.execPath,[bin,'probe','pre',dir,'--review',review,...args],{encoding:'utf8'});
 const pair=where=>['--finding','M1','--test','test/none.test.mjs::x','--where',where];
 const reason=text=>['--not-applicable','M1:lib.mjs:3','--reason',text];
 // Refused by the text check itself (not by the catalogue's places), so the message is the check's.
 const passed=[];
 for(const bad of [reason(''),reason('   '),reason('x'.repeat(1001)),pair(''),pair(' '),pair('lib.mjs:2\nx'),pair('x'.repeat(301)),['--not-applicable','M1: ','--reason','r'],['--not-applicable','M1:lib.mjs:2\nx','--reason','r']]){
  const r=run(...bad);
  if(r.status!==1||!/(where|reason) must be a non-empty string of at most (300|1000) characters/.test(r.stderr))passed.push(`${JSON.stringify(bad).slice(0,80)}: exit ${r.status} ${r.stderr.trim().slice(0,120)}`);
 }
 assert.deepEqual(passed,[]);
 for(const good of [reason('outside the request'),reason('x'.repeat(1000)),pair('lib.mjs:2')]){
  const r=run(...good);assert.equal(r.status,0,`${JSON.stringify(good)}: ${r.stderr}`);
 }
});
// The round of a record: a call with reasons only runs no test, so it may come after the fix in every kind of output.
test('reasons alone after the fix are recorded with --review or --output-dir; a test pre at another HEAD is still refused',async t=>{
 const {dir,out}=project(t,{'lib.mjs':LIB0},[process.execPath,'--test','test/']);
 const review=sameKindReview(t),bare=tempDir('asc-probe-bare-');t.after(()=>fs.rmSync(bare,{recursive:true,force:true}));
 write(dir,'test/f.test.mjs',SAME_HEAD+nodeTest('f is 1','assert.equal(f(),1);'));
 for(const o of [{review},{review:bare},{output:out}])assert.equal((await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],o)).findings[0].status,'pre-recorded');
 write(dir,'lib.mjs','export const f=()=>1;export const g=()=>0;export const h=()=>0;\n');git(dir,'add','-A');git(dir,'commit','-qm','fix f');
 const reason=[{finding:'M1',where:'lib.mjs:3',reason:'h is not in the request'}];
 for(const o of [{review},{review:bare},{output:out}]){
  const r=await probePre(dir,[],{...o,notApplicable:reason});
  assert.deepEqual(r.notApplicable,[{finding:'M1',where:'lib.mjs:3'}],JSON.stringify(o));
 }
 // The reason recorded at the fixed HEAD does not stop pre again at the unfixed HEAD (after a post that said so).
 const fixed=git(dir,'rev-parse','HEAD').trim(),edited=fs.readFileSync(path.join(dir,'test/f.test.mjs'),'utf8');
 git(dir,'checkout','-q','-b','redo','HEAD~1');write(dir,'test/f.test.mjs',edited);
 for(const o of [{review:bare},{output:out}])assert.equal((await probePre(dir,[{finding:'M1',test:'test/f.test.mjs::f is 1'}],o)).findings[0].status,'pre-recorded',JSON.stringify(o));
 fs.rmSync(path.join(dir,'test/f.test.mjs'));git(dir,'merge','-q','--ff-only',fixed);
 // A test pre after the fix (another HEAD) is still another round without --review's result.
 write(dir,'test/g.test.mjs',SAME_HEAD+nodeTest('g is 1','assert.equal(g(),1);'));
 await assert.rejects(probePre(dir,[{finding:'M1',test:'test/g.test.mjs::g is 1',where:'lib.mjs:2'}],{output:out}),/M1 already recorded .* by another round/);
 await assert.rejects(probePre(dir,[{finding:'M1',test:'test/g.test.mjs::g is 1',where:'lib.mjs:2'}],{output:out,notApplicable:reason}),/M1 already recorded .* by another round/);
 // With --review's result, the round is the result: a reason for another result's M1 is refused.
 fs.appendFileSync(path.join(review,'result.txt'),'another round\n');
 await assert.rejects(probePre(dir,[],{review,notApplicable:reason}),/M1 already recorded .* by another round/);
});
// #2179 independent review M2: a project without testCommand runs no probe test, yet the reason for a place of the same
// kind left unfixed is recorded (reasons alone run nothing) and reaches the re-check request, as with a testCommand.
test('reasons alone are recorded and reach the re-check with or without a testCommand',async t=>{
 for(const testCommand of [null,[process.execPath,'--test','test/']]){
  const {dir}=project(t,{'lib.mjs':LIB0},testCommand);
  const review=sameKindReview(t),reason=[{finding:'M1',where:'lib.mjs:3',reason:'h is not in the request'}];
  const r=await probePre(dir,[],{review,notApplicable:reason});
  assert.deepEqual(r.notApplicable,[{finding:'M1',where:'lib.mjs:3'}],String(testCommand));
  const resultSha256=createHash('sha256').update(fs.readFileSync(path.join(review,'result.txt'))).digest('hex');
  const notApplicable=probeNotApplicable(review,resultSha256);
  assert.deepEqual(notApplicable,reason,String(testCommand));
  const section=recheckSection({round:1,previous:[{outputDir:review,targetHead:'a'.repeat(40),result:fs.readFileSync(path.join(review,'result.txt'),'utf8'),status:{review:{}},notApplicable}]});
  assert(section.includes(`${review}: M1 lib.mjs:3: h is not in the request`),String(testCommand));
 }
});

test('CLI: --timeout-ms above the timer limit is refused',()=>{
 const bin=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[bin,'probe','post','.','--timeout-ms','2147483648'],{encoding:'utf8'});
 assert.equal(r.status,1,r.stderr);assert.match(r.stderr,/probe post/);
});
