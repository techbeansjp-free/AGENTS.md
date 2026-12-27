// Moved 1:1 from test/test_project_context.mjs by scripts/bdd-codemod.mjs; the feature is test/features/integration/test_project_context.feature.
import {tempDir} from '../../helpers/temp-dir.mjs';
import {Then,nodeTest} from '../../support/node-test.mjs';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';
import {projectContext} from '../../../src/project-context.mjs';
function fixture(t){const root=tempDir('asc-context-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const write=(p,v)=>{fs.mkdirSync(path.dirname(path.join(root,p)),{recursive:true});fs.writeFileSync(path.join(root,p),v);};const config=rules=>write('.agent-skill-chain/project/context.json',JSON.stringify({schema:'asc-project-context/v1',rules}));return {root,write,config};}
Then(...nodeTest('scoped rules avoid irrelevant bodies and bind selected content without exposing it',undefined,t=>{
 const f=fixture(t);f.write('AGENTS.md','owner contract');f.write('src/ui/AGENTS.md','nested');f.write('rules/ui.md','sensitive UI rule');
 f.config([{path:'rules/ui.md',appliesTo:['src/ui']},{path:'missing-api.md',appliesTo:['src/api']}]);
 const a=projectContext(f.root,['src/ui/view.ts']);assert.deepEqual(a.references.map(x=>x.path),['AGENTS.md','src/ui/AGENTS.md','rules/ui.md']);assert(!JSON.stringify(a).includes('sensitive'));assert.equal(projectContext(f.root,['src/ui/view.ts']).digest,a.digest);
 f.write('rules/ui.md','updated');assert.notEqual(projectContext(f.root,['src/ui/view.ts']).digest,a.digest);
 assert.throws(()=>projectContext(f.root),/ENOENT/);assert.throws(()=>projectContext(f.root,['src/api/view.ts']),/ENOENT/);
 assert.deepEqual(projectContext(f.root,['src/uix/view.ts']).references.map(x=>x.path),['AGENTS.md']);
},{mayskip:false}));
Then(...nodeTest('no settings needs no manifest, while legacy and unindexed rules are explicit',undefined,t=>{
 const f=fixture(t);assert.deepEqual(projectContext(f.root).references,[]);f.write('.agent-skill-chain/project/rules.md','owner');f.write('.agent-skill-chain/project-policy.json','{}');const r=projectContext(f.root);assert.equal(r.notices.length,3);assert.equal(r.references[0].path,'.agent-skill-chain/project-policy.json');
},{mayskip:false}));
Then(...nodeTest('malformed, missing and escaping selected references fail instead of silently waiving rules',undefined,t=>{
 const f=fixture(t);for(const p of ['../outside','/etc/passwd','C:/secret','x\\y']){f.config([{path:p}]);assert.throws(()=>projectContext(f.root),/relative/);}
 f.config([{path:'missing'}]);assert.throws(()=>projectContext(f.root),/ENOENT/);
 f.config([{path:'ok',unknown:true}]);assert.throws(()=>projectContext(f.root),/Invalid/);
 f.write('actual','data');fs.symlinkSync('actual',path.join(f.root,'link'));f.config([{path:'link'}]);assert.throws(()=>projectContext(f.root),/symlink/);
},{mayskip:false}));
Then(...nodeTest('separate project selections never reuse another project context',undefined,t=>{
 const a=fixture(t),b=fixture(t);a.write('AGENTS.md','first');b.write('AGENTS.md','second');assert.notEqual(projectContext(a.root).digest,projectContext(b.root).digest);fs.rmSync(path.join(a.root,'AGENTS.md'));assert.equal(projectContext(a.root).references.length,0);assert.equal(projectContext(b.root).references.length,1);
},{mayskip:false}));

Then(...nodeTest('optional ancestor discovery permits a planned file-to-directory change',undefined,t=>{
 const f=fixture(t);f.write('src','old file');assert.deepEqual(projectContext(f.root,['src/new/file.ts']).references,[]);
 f.config([{path:'src/required.md'}]);assert.throws(()=>projectContext(f.root,['src/new/file.ts']),/ENOTDIR/);
},{mayskip:false}));

Then(...nodeTest('shared ancestor rules are read once per selection and refreshed on the next call',undefined,t=>{
 const f=fixture(t);f.write('src/AGENTS.md','shared contract');
 f.config([{path:'src/AGENTS.md',appliesTo:['src']}]);
 const open=fs.openSync;let reads=0;
 t.mock.method(fs,'openSync',function(file,...args){if(file===path.join(f.root,'src/AGENTS.md'))reads++;return open.call(fs,file,...args);});
 const paths=Array.from({length:100},(_,i)=>`src/file${i}.ts`);
 const first=projectContext(f.root,paths);assert.equal(reads,1);
 f.write('src/AGENTS.md','changed contract');
 const second=projectContext(f.root,paths);assert.equal(reads,2);assert.notEqual(first.digest,second.digest);
},{mayskip:false}));
Then(...nodeTest('optional missing rule cache cannot waive a required manifest rule',undefined,t=>{
 const f=fixture(t);f.config([{path:'src/AGENTS.md',appliesTo:['src']}]);
 assert.throws(()=>projectContext(f.root,['src/a.ts','src/b.ts']),/ENOENT/);
},{mayskip:false}));

Then(...nodeTest('manifest and legacy discovery share one read without losing legacy notice or freshness',undefined,t=>{
 const f=fixture(t),legacy='.agent-skill-chain/project-policy.json';f.write(legacy,'{}');f.config([{path:legacy}]);
 const open=fs.openSync;let reads=0;
 t.mock.method(fs,'openSync',function(file,...args){if(file===path.join(f.root,legacy))reads++;return open.call(fs,file,...args);});
 const first=projectContext(f.root,['src/a.ts']);assert.equal(reads,1);assert.equal(first.references.filter(r=>r.path===legacy).length,1);assert(first.notices.some(n=>n.startsWith('Legacy')));
 f.write(legacy,'{"changed":true}');const next=projectContext(f.root,['src/a.ts']);assert.equal(reads,2);assert.notEqual(first.digest,next.digest);
 fs.rmSync(path.join(f.root,legacy));assert.throws(()=>projectContext(f.root,['src/a.ts']),/ENOENT/);
},{mayskip:false}));

Then(...nodeTest('one trailing slash on a changed path selects the same rules as the path without it (#1882)',undefined,t=>{
 const f=fixture(t);f.write('AGENTS.md','owner');f.write('src/AGENTS.md','src');f.write('src/billing/AGENTS.md','billing');f.write('docs/CLAUDE.md','docs');
 f.write('rules/billing.md','billing rule');f.write('rules/docs.md','docs rule');f.write('rules/other.md','other rule');
 f.config([{path:'rules/billing.md',appliesTo:['src/billing']},{path:'rules/docs.md',appliesTo:['docs']},{path:'rules/other.md',appliesTo:['src/billingx']}]);
 for(const [slashed,plain] of [[['src/billing/'],['src/billing']],[['docs/'],['docs']],[['src/billing/','docs/'],['src/billing','docs']]]){
  const a=projectContext(f.root,slashed),b=projectContext(f.root,plain);
  assert.deepEqual(a,b);assert.deepEqual(a.paths,plain);
 }
 assert.deepEqual(projectContext(f.root,['src/billing/']).references.map(x=>x.path),['AGENTS.md','src/AGENTS.md','rules/billing.md']);
 assert.deepEqual(projectContext(f.root,['docs/']).references.map(x=>x.path),['AGENTS.md','rules/docs.md']);
},{mayskip:false}));
Then(...nodeTest('only one trailing slash is accepted; other non project-relative changed paths stay rejected (#1882)',undefined,t=>{
 const f=fixture(t);f.write('AGENTS.md','owner');
 for(const p of ['/','//','src/billing//','src//billing','src//billing/','src/a//b','/src/billing/','/etc/passwd','../','./','src/../x/','src/./x/','..','.','x\\y/','x\0y/','C:/','C:/src/','','src/billing/\0'])
  assert.throws(()=>projectContext(f.root,[p]),{message:'Project context requires project-relative paths'},JSON.stringify(p));
 f.config([{path:'AGENTS.md',appliesTo:['src/']}]);assert.throws(()=>projectContext(f.root,['src/a.ts']),{message:'Project context requires project-relative paths'});
 f.config([{path:'rules/',appliesTo:['src']}]);assert.throws(()=>projectContext(f.root,['src/a.ts']),{message:'Project context requires project-relative paths'});
},{mayskip:false}));
