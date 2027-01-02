import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Given,When,Then,After} from '@cucumber/cucumber';
import {verdict,unusedStepDefinitions,stepUsageProblems,scenarioResults,scenarioLines,runUnits,mergeRuns,runAll} from '../../../scripts/bdd-run.mjs';
import {nodeTest} from '../../support/node-test.mjs';
import {plan,apply,layerOf,HELPER_DEPTH} from '../../../scripts/bdd-codemod.mjs';
import {staticReport} from '../../../scripts/bdd-check.mjs';
import {stepNames} from '../../../scripts/bdd-proof.mjs';
import {tempDir} from '../../helpers/temp-dir.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const temps=[];
After(()=>{for(const d of temps.splice(0))fs.rmSync(d,{recursive:true,force:true});});

Given('a scenario result {string} with tags {string}',function(status,tags){this.result={status,tags:tags?tags.split(' '):[]};});
Then('the result counts as passing',function(){assert.equal(verdict(this.result),undefined);});
Then('the result is rejected as {string}',function(why){assert.equal(verdict(this.result),why);});

const BODY_1="()=>{assert.equal(answer(),42);}";
const BODY_2="async t=>{t.after(()=>{});assert.ok(fs.existsSync(fileURLToPath(new URL('fixtures',import.meta.url))));}";
Given('a node:test file {string} with a relative import, import.meta.url and two tests',function(file){
 this.file=file;
 this.src=`import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {fileURLToPath} from 'node:url';import {answer} from '../src/answer.mjs';\ntest('first',${BODY_1});\ntest('second',{timeout:5},${BODY_2});\n`;
});
Given('a node:test file {string} that uses describe and test.only',function(file){
 this.file=file;
 this.src="import {test,describe} from 'node:test';describe('d',()=>{test.only('x',()=>{});});\n";
});
When('the codemod plans its move to {string}',function(dir){
 this.plan=plan(this.file,this.src,{newDir:path.join(ROOT,dir)});
 this.out=this.plan.manual.length?'':apply(this.src,this.plan.edits);
});
Then('the step file calls Then with nodeTest for each test',function(){
 assert.deepEqual(this.plan.manual,[]);
 assert.equal(this.plan.tests,2);
 assert.match(this.out,/Then\(\.\.\.nodeTest\('first',undefined,/);
 assert.match(this.out,/Then\(\.\.\.nodeTest\('second',\{timeout:5\},/);
 assert.match(this.out,/import \{Then,nodeTest\} from '\.\.\/\.\.\/support\/node-test\.mjs';/);
 assert.doesNotMatch(this.out,/from 'node:test'/);
});
Then('the test bodies are unchanged',function(){
 assert.ok(this.out.includes(`${BODY_1},{mayskip:false})`));
 assert.ok(this.out.includes(BODY_2.replace('import.meta.url','__origUrl')));
});
Then('the relative import points at the same file from {string}',function(dir){
 const spec=this.out.match(/import \{answer\} from '([^']+)'/)[1];
 assert.equal(path.resolve(ROOT,dir,spec),path.resolve(ROOT,'test','../src/answer.mjs'));
});
Then('import.meta.url is replaced by the URL of the old file',function(){
 assert.doesNotMatch(this.out,/import\.meta/);
 assert.ok(this.plan.header.join('\n').includes("new URL('../../test_sample.mjs',import.meta.url)"));
});
Then('the plan lists {string} as a manual reason',function(reason){assert.ok(this.plan.manual.includes(reason),JSON.stringify(this.plan.manual));});
Then('the plan lists a manual reason starting with {string}',function(prefix){assert.ok(this.plan.manual.some(r=>r.startsWith(prefix)),JSON.stringify(this.plan.manual));});

Given('a project whose unit feature uses {string} twice and {string} once',function(a,b){
 const root=tempDir('asc-bdd-check-');temps.push(root);this.root=root;
 fs.mkdirSync(path.join(root,'.agent-skill-chain/project/choices'),{recursive:true});
 fs.writeFileSync(path.join(root,'.agent-skill-chain/project/choices/development.json'),JSON.stringify({testRunner:'cucumber-js',gherkinDialect:'en',testLayers:['unit','integration','e2e'],forbiddenTestFileSuffixes:['.test.js']}));
 fs.mkdirSync(path.join(root,'test/features/unit'),{recursive:true});fs.mkdirSync(path.join(root,'test/steps/unit'),{recursive:true});
 fs.writeFileSync(path.join(root,'test/features/unit/x.feature'),`@unit\nFeature: x\n  Scenario: ${a} one\n    Then one\n  Scenario: ${a} two\n    Then two\n  Scenario: ${b} three\n    Then three\n`);
 fs.writeFileSync(path.join(root,'test/steps/unit/x.steps.mjs'),'');
 fs.mkdirSync(path.join(root,'test/bdd-migration'));fs.writeFileSync(path.join(root,'test/bdd-migration/G1.json'),JSON.stringify({nodeTestRemaining:[]}));
});
Given('a node:test file {string} that is not listed for migration',function(file){fs.writeFileSync(path.join(this.root,file),"import {test} from 'node:test';\n");});
Given('the later group says unlisted node:test files are {string}',function(mode){
 fs.writeFileSync(path.join(this.root,'test/bdd-migration/later.json'),JSON.stringify({unlistedNodeTest:mode,nodeTestRemaining:[]}));
});
Given('the later group has no unlistedNodeTest field',function(){
 fs.writeFileSync(path.join(this.root,'test/bdd-migration/later.json'),JSON.stringify({nodeTestRemaining:[]}));
});
Given('the group {string} lists {string}',function(group,file){
 const p=path.join(this.root,'test/bdd-migration',group);
 const data=fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):{nodeTestRemaining:[]};
 data.nodeTestRemaining.push(file);fs.writeFileSync(p,JSON.stringify(data));
});
Given('the group {string} also sets unlistedNodeTest to {string}',function(group,mode){
 const p=path.join(this.root,'test/bdd-migration',group);
 const data=JSON.parse(fs.readFileSync(p,'utf8'));data.unlistedNodeTest=mode;fs.writeFileSync(p,JSON.stringify(data));
});
When('the static check runs',function(){this.report=staticReport(this.root);this.problems=this.report.problems;});
Then('it reports {string}',function(text){assert.ok(this.problems.some(p=>p.includes(text)),JSON.stringify(this.problems));});
Then('no problem mentions {string}',function(text){assert.ok(!this.problems.some(p=>p.includes(text)),JSON.stringify(this.problems));});
Then('it warns that {string} is counted in the later group',function(file){
 assert.ok(this.report.warnings.some(w=>w.includes('counted in the later group')&&w.includes(file)),JSON.stringify(this.report.warnings));
 assert.ok(this.report.unlisted.includes(file),JSON.stringify(this.report.unlisted));
});
Then('it gives no warning',function(){assert.deepEqual(this.report.warnings,[]);});

Given('a node:test file {string} with one test under a platform condition and one without',function(file){
 this.file=file;
 this.src="import test from 'node:test';\nif(process.platform!=='win32')test('posix only',()=>{});\ntest('everywhere',()=>{});\n";
});
Given('a node:test file {string} whose condition is inside the test body',function(file){
 this.file=file;
 this.src="import test from 'node:test';\ntest('a',()=>{if(process.platform==='win32')return;});\n";
});
Then('the plan warns once that the test on line {int} is registered under a condition',function(line){
 assert.deepEqual(this.plan.warnings,[`test registered under a condition (line ${line})`]);
});
Then('the plan has no warning',function(){assert.deepEqual(this.plan.warnings,[]);});

Given('node:test reported the tests {string}, {string}, {string}, {string}',function(a,b,c,d){this.names=[a,b,c,d];});
Then('their step texts are {string}, {string}, {string}, {string}',function(a,b,c,d){assert.deepEqual(stepNames(this.names),[a,b,c,d]);});

Given('a node:test file {string} with a file-level test.after and process.argv[1] inside a string',function(file){
 this.file=file;
 this.src="import {test} from 'node:test';const dirs=[];test.after(()=>{dirs.length=0;});\ntest('x',()=>{const code=\"require('fs').writeFileSync(process.argv[1],'{}')\";dirs.push(code);});\n";
});
Then('the plan has no manual reason',function(){assert.deepEqual(this.plan.manual,[]);});
Then('the step file imports AfterAll and calls it in place of test.after',function(){
 assert.match(this.out,/import \{Then,nodeTest,AfterAll\} from '\.\.\/\.\.\/support\/node-test\.mjs';/);
 assert.match(this.out,/;AfterAll\(\(\)=>\{dirs\.length=0;\}\);/);
 assert.doesNotMatch(this.out,/test\.after/);
});

Given('a moved test whose subtest calls skip and whose own assertion passes',function(){
 this.moved=nodeTest('bdd foundation: subtest skip',undefined,async t=>{await t.test('sub',sub=>{sub.skip('not here');});assert.equal(1,1);});
});
Given('a moved test that calls skip in its own body',function(){
 this.moved=nodeTest('bdd foundation: own skip',undefined,t=>{t.skip('not here');});
});
When('its step runs',async function(){this.stepResult=await this.moved[2].call({log(){}});});
Then('the step result is passed, not skipped',function(){assert.equal(this.stepResult,undefined);});
Then('the step result is skipped',function(){assert.equal(this.stepResult,'skipped');});

Given('a message stream where {string} defines two steps and a scenario uses only the first',function(uri){
 const def=(id,source)=>({stepDefinition:{id,pattern:{source,type:'CUCUMBER_EXPRESSION'},sourceReference:{uri,location:{line:id==='d1'?3:4}}}});
 this.stream=[def('d1','first'),def('d2','second'),{stepDefinition:{id:'c1',pattern:{source:'shared'},sourceReference:{uri:'test/steps/common/shared.steps.mjs',location:{line:1}}}},{testCase:{id:'tc',pickleId:'p',testSteps:[{id:'s',stepDefinitionIds:['d1']}]}}].map(m=>JSON.stringify(m)).join('\n');
});
Then('the unused step definitions of {string} are the second step only',function(uri){assert.deepEqual(unusedStepDefinitions(this.stream,uri),[`${uri}:4: second`]);});
Then('a step file of another feature is not reported',function(){assert.deepEqual(unusedStepDefinitions(this.stream,'test/steps/unit/y.steps.mjs'),[]);});

Given('a run of {string} whose stream records step definitions only under another path',function(feature){
 this.runs=[{feature,own:'test/steps/unit/x.steps.mjs',usage:[{key:'C:\\\\w\\\\x.steps.mjs:3: first',uri:'C:/w/x.steps.mjs',used:true}]}];
});
Then('the step usage problems say no step definition of the own step file was recorded',function(){
 assert.ok(stepUsageProblems(this.runs,{wholeSuite:false}).some(p=>p.includes('no step definition of test/steps/unit/x.steps.mjs was recorded')));
});
Given('runs of two features that both load the shared step {string} and neither uses it',function(uri){
 const shared={key:`${uri}:1: shared`,uri,used:false};
 this.runs=['a','b'].map(n=>({feature:`test/features/unit/${n}.feature`,own:`test/steps/unit/${n}.steps.mjs`,usage:[{key:`test/steps/unit/${n}.steps.mjs:1: own`,uri:`test/steps/unit/${n}.steps.mjs`,used:true},shared]}));
});
Then('the whole suite reports the shared step as used by no feature',function(){
 assert.deepEqual(stepUsageProblems(this.runs,{wholeSuite:true}),['shared step definition used by no feature: test/steps/common/shared.steps.mjs:1: shared']);
});
Then('a run of only some features does not report it',function(){assert.deepEqual(stepUsageProblems(this.runs,{wholeSuite:false}),[]);});
Then('a stream that writes the step file path with backslashes reports the same unused step',function(){
 const windows=this.stream.replaceAll('test/steps/unit/x.steps.mjs','test\\\\steps\\\\unit\\\\x.steps.mjs');
 assert.notEqual(windows,this.stream);
 assert.deepEqual(unusedStepDefinitions(windows,'test/steps/unit/x.steps.mjs'),['test/steps/unit/x.steps.mjs:4: second']);
});

// The layer rule reads helper modules through an injected reader: the files below exist only in this map.
const HELPER_DIR=path.join(ROOT,'test/helpers');
const layerWorld=world=>{world.modules??=new Map();return world.modules;};
const layerOfTest=world=>layerOf(world.src,{file:'test/test_sample.mjs',read:f=>layerWorld(world).get(f)??null,helpersDir:HELPER_DIR});
const testFile=(world,src)=>{world.modules=new Map();world.src=`import {test} from 'node:test';${src}\ntest('x',()=>{});\n`;};
Given('a test file that imports only the test helper {string}',function(name){testFile(this,`import {x} from './helpers/${name}';`);});
Given('a test file that imports {string} outside the test helpers',function(spec){testFile(this,`import {x} from '${spec}';`);});
Given('the helper {string} imports the helper {string}',function(name,other){layerWorld(this).set(path.join(HELPER_DIR,name),`export {x} from './${other}';\n`);});
Given('the helper {string} creates a temp dir with mkdtemp',function(name){layerWorld(this).set(path.join(HELPER_DIR,name),"import fs from 'node:fs';const make=fs.mkdtempSync;export const x=()=>make('t');\n");});
Given('the module {string} creates a temp dir with mkdtemp',function(file){layerWorld(this).set(path.join(ROOT,file),"import fs from 'node:fs';const make=fs.mkdtempSync;export const x=()=>make('t');\n");});
Given('the helper {string} exports only a number',function(name){layerWorld(this).set(path.join(HELPER_DIR,name),'export const x=1;\n');});
Given('the helper {string} names bin\\/asc-v05.mjs and spawns git',function(name){
 // As review-run-fixtures.mjs: it exports the CLI path and runs git, and its users run review-run in process.
 layerWorld(this).set(path.join(HELPER_DIR,name),"import {spawnSync} from 'node:child_process';export const CLI='../../bin/asc-v05.mjs';export const x=()=>spawnSync('git',['status']);\n");
});
Given('a test file whose test helpers import each other in a chain deeper than the bound',function(){
 testFile(this,"import {x} from './helpers/h0.mjs';");
 for(let i=0;i<=HELPER_DEPTH;i++)layerWorld(this).set(path.join(HELPER_DIR,`h${i}.mjs`),`export {x} from './h${i+1}.mjs';\n`);
 layerWorld(this).set(path.join(HELPER_DIR,`h${HELPER_DEPTH+1}.mjs`),'export const x=1;\n');
});
Given('a test file that names {string} and calls RegExp exec on a string',function(cli){testFile(this,`const CLI='${cli}';const m=/x(y)/.exec(CLI)?.[1];`);});
Given('a test file that spawns {string} with spawnSync',function(cli){testFile(this,`import {spawnSync} from 'node:child_process';const r=spawnSync(process.execPath,['${cli}','start']);`);});
Given('a test file that runs ASC_BIN with execFileSync',function(){testFile(this,"import {execFileSync} from 'node:child_process';import {ASC_BIN} from '../src/x.mjs';execFileSync(process.execPath,[ASC_BIN]);");});
Given('a test file that runs {string} with exec from node:child_process',function(cli){testFile(this,`import {exec} from 'node:child_process';exec('node ${cli} start');`);});
Given('a test file that imports only {string} from the test helper {string}',function(name,helper){testFile(this,`import {${name}} from './helpers/${helper}';`);});
Given('the helper {string} exports the constant {string} and a function that spawns a child',function(helper,name){
 // As load-bounds.mjs: WAIT_BOUND_MS is a number, spawnBounded spawns; a user of the number only is not integration.
 layerWorld(this).set(path.join(HELPER_DIR,helper),`import {spawnSync} from 'node:child_process';\nexport const ${name}=5,OTHER=6;\nexport function run(){return spawnSync('git',['status']);}\n`);
});
Given('the helper {string} exports the constant {string} and spawns git when it is imported',function(helper,name){
 layerWorld(this).set(path.join(HELPER_DIR,helper),`import {spawnSync} from 'node:child_process';\nexport const ${name}=5;\nspawnSync('git',['--version']);\n`);
});
When('the codemod plans its move to {string} with the layer {string}',function(dir,layer){
 // A layer given (--layer) is not guessed, so a helper chain deeper than the bound does not stop the move.
 this.file='test/test_sample.mjs';
 this.plan=plan(this.file,this.src,{newDir:path.join(ROOT,dir),layer});
});
Then('the plan has the layer {string}',function(layer){assert.equal(this.plan.layer,layer);});
Then('the layer of the test file is {string}',function(layer){assert.equal(layerOfTest(this),layer);});
Then('the layer of the test file fails with {string}',function(text){assert.throws(()=>layerOfTest(this),e=>e.message.includes(text));});
Then('the layer of each moved step file under {string} is {string}: {string}',function(dir,layer,stems){
 for(const stem of stems.split(', ')){
  const file=`test/steps/${dir}/${stem}.steps.mjs`;
  assert.equal(layerOf(fs.readFileSync(path.join(ROOT,file),'utf8'),{file}),layer,file);
 }
});

Given('a message stream of one scenario whose first step passed and second step failed',function(){
 const step=(id,status)=>({testStepFinished:{testCaseStartedId:'s',testStepId:id,testStepResult:{status,message:status==='FAILED'?'boom':undefined}}});
 this.stream=[{pickle:{id:'p',name:'SCN-UNIT-A-001 two steps',uri:'test/features/unit/a.feature',tags:[]}},{testCase:{id:'tc',pickleId:'p'}},{testCaseStarted:{id:'s',testCaseId:'tc'}},step('1','PASSED'),step('2','FAILED'),step('3','SKIPPED')].map(m=>JSON.stringify(m)).join('\n');
});
Then('the scenario result is {string}',function(status){
 const [r]=scenarioResults(this.stream);
 assert.equal(r.status,status);
 assert.equal(r.message,'boom');
});

// #2908: scenarioLines, runUnits and mergeRuns.
const featureText=n=>['Feature: f','',...Array.from({length:n},(_,i)=>[`  Scenario: SCN-UNIT-F-${String(i+1).padStart(3,'0')} s${i+1}`,'    Then x','']).flat()].join('\n');
Given('features of 51, 6 and 3 scenarios',function(){this.texts={'a.feature':featureText(51),'b.feature':featureText(6),'c.feature':featureText(3)};});
Then('with 2 workers the feature of 51 runs as parts of 26 and 25 alternate scenarios in its order, and the others whole',function(){
 const units=runUnits(Object.keys(this.texts),2,f=>this.texts[f]);
 const lines=scenarioLines(this.texts['a.feature']);
 assert.equal(lines.length,51);assert.deepEqual(lines.slice(0,3),[3,6,9]);
 assert.deepEqual(units.map(u=>[u.feature,u.lines?.length??null]),[['a.feature',26],['a.feature',25],['b.feature',null],['c.feature',null]]);
 assert.deepEqual(units[0].lines,lines.filter((_,i)=>i%2===0));assert.deepEqual(units[1].lines,lines.filter((_,i)=>i%2===1));
 // With 8 workers the share is 8 (60 scenarios): the feature of 51 runs as 7 parts that cover each scenario once.
 const eight=runUnits(Object.keys(this.texts),8,f=>this.texts[f]).filter(u=>u.feature==='a.feature');
 assert.equal(eight.length,7);assert.deepEqual(eight.flatMap(u=>u.lines).sort((x,y)=>x-y),lines);
});
Then('with 3 workers a suite of 48 features of 11 scenarios and one of 51 runs one process each',function(){
 const texts=Object.fromEntries([...Array.from({length:48},(_,i)=>[`f${i}.feature`,featureText(11)]),['big.feature',featureText(51)]]);
 const units=runUnits(Object.keys(texts),3,f=>texts[f]);
 assert.deepEqual(units,Object.keys(texts).map(feature=>({feature,lines:null})));
});
Then('a feature with a Background, a Rule or a Scenario Outline runs whole, and its scenarios count in the share',function(){
 for(const head of ['  Background:\n    Given y\n','  Rule: r\n','  Scenario Outline: o <x>\n    Then <x>\n    Examples:\n      | x |\n      | 1 |\n']){
  const text=featureText(20).replace('Feature: f\n',`Feature: f\n${head}`);
  assert.equal(scenarioLines(text),null);
  assert.deepEqual(runUnits(['x.feature'],8,()=>text),[{feature:'x.feature',lines:null}]);
 }
 // Its scenarios still count in the share (CodeRabbit on 3be25ebee): 100 with a Background and 20 plain over 2 workers is
 // a share of 60, so the plain feature is not split either.
 const texts={'bg.feature':featureText(100).replace('Feature: f\n','Feature: f\n  Background:\n    Given y\n'),'plain.feature':featureText(20)};
 assert.deepEqual(runUnits(Object.keys(texts),2,f=>texts[f]),[{feature:'bg.feature',lines:null},{feature:'plain.feature',lines:null}]);
});
Given('two parts of one feature, each running its own half of three scenarios',function(){
 const s=(n,status)=>({id:`SCN-UNIT-F-00${n}`,name:`SCN-UNIT-F-00${n} s${n}`,uri:'test/features/unit/f.feature',tags:[],status});
 const d=(line,used)=>({key:`test/steps/unit/f.steps.mjs:${line}: s`,uri:'test/steps/unit/f.steps.mjs',used});
 this.parts=[
  {feature:'test/features/unit/f.feature',own:'test/steps/unit/f.steps.mjs',lines:[3,6],exitCode:0,ms:10,scenarios:[s(1,'PASSED'),s(2,'PASSED'),s(3,'NOT_RUN')],usage:[d(1,true),d(2,false)],log:'a'},
  {feature:'test/features/unit/f.feature',own:'test/steps/unit/f.steps.mjs',lines:[9],exitCode:1,ms:20,scenarios:[s(1,'NOT_RUN'),s(2,'NOT_RUN'),s(3,'FAILED')],usage:[d(1,false),d(2,false)],log:'b'},
 ];
});
Then('the merged run has every scenario in the feature\'s order with the result of the part that ran it',function(){
 const [m]=mergeRuns(this.parts);
 assert.deepEqual(m.scenarios.map(x=>[x.id,x.status]),[['SCN-UNIT-F-001','PASSED'],['SCN-UNIT-F-002','PASSED'],['SCN-UNIT-F-003','FAILED']]);
 assert.equal(m.processes,2);assert.equal(m.ms,30);
 assert.match(m.log,/f\.feature:3:6\]\na[\s\S]*f\.feature:9\]\nb/);
});
Then('a scenario no part ran is not executed, and a step definition used by any part is used',function(){
 const lost=this.parts.map(p=>({...p,scenarios:p.scenarios.map(x=>x.id==='SCN-UNIT-F-003'?{...x,status:'NOT_RUN'}:x)}));
 const [m]=mergeRuns(lost);
 assert.equal(verdict(m.scenarios[2]),'not executed');
 assert.deepEqual(m.usage.map(x=>x.used),[true,false]);
});
Then('the first non-zero exit of a part is the merged exit',function(){
 assert.equal(mergeRuns(this.parts)[0].exitCode,1);
 assert.equal(mergeRuns(this.parts.map(p=>({...p,exitCode:0})))[0].exitCode,0);
 assert.deepEqual(mergeRuns([this.parts[0]])[0],{...this.parts[0],processes:1});
 // Two whole runs of one feature (no lines) merge without failing (review 001 M2); runAll runs a feature named twice once.
 const whole=this.parts.map(p=>({...p,lines:null}));
 assert.match(mergeRuns(whole)[0].log,/^\[test\/features\/unit\/f\.feature\]\na/);
});
Then('a feature named twice runs once',async function(){
 const f=path.join(ROOT,'test/features/unit/test_docs_2866.feature');
 const r=await runAll([f,path.relative(process.cwd(),f)],{concurrency:1});
 assert.deepEqual(r.features.map(x=>[x.feature,x.processes]),[['test/features/unit/test_docs_2866.feature',1]]);
 assert.ok(r.total>0);assert.deepEqual(r.problems.filter(p=>p.startsWith('test/features/unit/test_docs_2866')),[]);
});
