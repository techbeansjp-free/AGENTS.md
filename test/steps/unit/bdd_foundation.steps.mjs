import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Given,When,Then,After} from '@cucumber/cucumber';
import {verdict} from '../../../scripts/bdd-run.mjs';
import {plan,apply} from '../../../scripts/bdd-codemod.mjs';
import {staticCheck} from '../../../scripts/bdd-check.mjs';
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
When('the static check runs',function(){this.problems=staticCheck(this.root);});
Then('it reports {string}',function(text){assert.ok(this.problems.some(p=>p.includes(text)),JSON.stringify(this.problems));});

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
