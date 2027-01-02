// The command lines of scripts/bdd-codemod.mjs and scripts/bdd-proof.mjs, run in a scratch copy of the project (the
// scripts resolve their root from their own place, and a conversion deletes the node:test file it moves).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Given,When,Then,After} from '@cucumber/cucumber';
import {tempDir} from '../../helpers/temp-dir.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
After(function(){if(this.scratch)fs.rmSync(this.scratch,{recursive:true,force:true});this.scratch=null;});

Given('a scratch project with the BDD scripts and the node:test file {string}',function(file){
 if(this.scratch)fs.rmSync(this.scratch,{recursive:true,force:true});
 const root=this.scratch=tempDir('asc-bdd-cli-');
 const copy=(rel,to=rel)=>{fs.mkdirSync(path.dirname(path.join(root,to)),{recursive:true});fs.cpSync(path.join(ROOT,rel),path.join(root,to),{recursive:true});};
 for(const f of fs.readdirSync(path.join(ROOT,'scripts')).filter(f=>/^bdd-.*\.mjs$/.test(f)))copy(`scripts/${f}`);
 // #2908: bdd-run.mjs puts the git of direct-git.mjs in each feature process's PATH.
 copy('test/support');copy('test/helpers/direct-git.mjs');copy('package.json');copy('.agent-skill-chain/project/choices/development.json');
 fs.symlinkSync(path.join(ROOT,'node_modules'),path.join(root,'node_modules'),'dir');
 fs.mkdirSync(path.join(root,'test/bdd-migration'),{recursive:true});
 fs.writeFileSync(path.join(root,'test/bdd-migration/G1.json'),`${JSON.stringify({nodeTestRemaining:[file]})}\n`);
 fs.writeFileSync(path.join(root,'test/bdd-migration/later.json'),`${JSON.stringify({nodeTestRemaining:[],unlistedNodeTest:'later'})}\n`);
 fs.writeFileSync(path.join(root,file),"import {test} from 'node:test';import assert from 'node:assert/strict';\ntest('tiny adds',()=>{assert.equal(1+1,2);});\n");
});
const run=(world,script,line)=>{
 const env={...process.env};delete env.NODE_TEST_CONTEXT;delete env.NODE_V8_COVERAGE;
 world.result=spawnSync(process.execPath,[path.join(world.scratch,'scripts',script),...line.split(' ')],{cwd:world.scratch,env,encoding:'utf8',maxBuffer:64*1024*1024});
};
When('the codemod runs {string}',function(line){run(this,'bdd-codemod.mjs',line);});
When('the proof runs {string}',function(line){run(this,'bdd-proof.mjs',line);});
Then('it exits 0 and moved {string} to the layer {string} with the ID {string}',function(stem,layer,id){
 const {status,stdout,stderr}=this.result;
 assert.equal(status,0,`${stdout}\n${stderr}`);
 const feature=fs.readFileSync(path.join(this.scratch,'test/features',layer,`${stem}.feature`),'utf8');
 assert.match(feature,new RegExp(`^@${layer}$`,'m'));
 assert.ok(feature.includes(`Scenario: ${id} tiny adds`),feature);
 assert.ok(fs.existsSync(path.join(this.scratch,'test/steps',layer,`${stem}.steps.mjs`)));
 assert.equal(fs.existsSync(path.join(this.scratch,'test',`${stem}.mjs`)),false);
 // Neither the flag nor its value was taken for a file (it was ENOENT on "--layer" after the real move).
 assert.doesNotMatch(`${stdout}${stderr}`,/ENOENT/);
});
Then('it exits {int} saying {string} and the node:test file {string} is still there',function(code,text,file){
 assert.equal(this.result.status,code,`${this.result.stdout}\n${this.result.stderr}`);
 assert.ok(this.result.stderr.includes(text),this.result.stderr);
 assert.ok(fs.existsSync(path.join(this.scratch,file)));
});
