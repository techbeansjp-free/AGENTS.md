import {tempDir} from './helpers/temp-dir.mjs';
import {writeNodeExecutable} from './helpers/node-executable.mjs';
import {additionalSkills,registrations,skillFiles,assertAdditionalSkills,assertAdditionalEntries} from './helpers/distributed-skills.mjs';
import {foundationHashes,assertFoundation,assertFoundationEntry} from './helpers/foundation-skill.mjs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import path from 'node:path';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {settlesWithin,spawnBounded,CHILD_BOUND_MS,TEST_BOUND_MS} from './helpers/load-bounds.mjs';
import {projectAssets,uninstallProjectAssets,SETTINGS_HOOKS,REVIEW_AGENT_PATH,reviewAgentBytes,reviewAgentPreimages,embeddedAscEntry,embeddedAscEntryV1,embeddedAscEntryV2,embeddedAscEntryV3} from '../src/project-assets.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
function fixture(t){
 const root=tempDir('asc-assets-test-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',stdio:'pipe'});
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(repo,'app.txt'),'base');git('add','.');git('commit','-qm','base');
 const work=path.join(root,'work');git('worktree','add','-qb','task',work);
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 const write=(name,value)=>{const file=path.join(work,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,value);};
 return {root,repo,work,pkg,write,git};
}
const asset='.agent-skill-chain/templates/specs/01_要求定義.md';
test('registered hook identities are immutable for distribution retirement comparisons',()=>{
 assert.ok(Object.isFrozen(SETTINGS_HOOKS));
 for(const hook of Object.values(SETTINGS_HOOKS))assert.ok(Object.isFrozen(hook));
});
test('project asset install/update preserves owner files, dirty siblings and index without agents',t=>{
 const f=fixture(t),options={packageRoot:f.pkg};
 f.write('.agent-skill-chain/project/rules.md','Owner rule');f.write('docs/specs/API.md','Owner specification');f.write('.agent-skill-chain/templates/custom.md','Custom template');f.write('app.txt','Uncommitted app');
 fs.writeFileSync(path.join(f.repo,'app.txt'),'Dirty sibling');
 const beforeIndex=fs.readFileSync(path.join(f.repo,'.git/worktrees/work/index'));
 const preview=projectAssets(f.work,options);assert(preview.changes.length>50);assert.equal(preview.applied,false);assert.equal(fs.existsSync(path.join(f.work,asset)),false);
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assert.equal(projectAssets(f.work,options).changes.length,0);
 assert.equal(projectAssets(f.work,options).recordChanged,false);
 const shipped=path.join(f.pkg,'v05/templates/specs/01_要求定義.md');fs.appendFileSync(shipped,'\nUpdated template\n');
 const update=projectAssets(f.work,options);assert.deepEqual(update.changes.map(c=>[c.path,c.action]),[[asset,'update'],['.agent-skill-chain/managed-runtime/v05/templates/specs/01_要求定義.md','update']]);
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);assert.equal(fs.readFileSync(path.join(f.work,asset),'utf8'),fs.readFileSync(shipped,'utf8'));
 for(const [name,value] of [['.agent-skill-chain/project/rules.md','Owner rule'],['docs/specs/API.md','Owner specification'],['.agent-skill-chain/templates/custom.md','Custom template'],['app.txt','Uncommitted app']])assert.equal(fs.readFileSync(path.join(f.work,name),'utf8'),value);
 assert.equal(fs.readFileSync(path.join(f.repo,'app.txt'),'utf8'),'Dirty sibling');assert.deepEqual(fs.readFileSync(path.join(f.repo,'.git/worktrees/work/index')),beforeIndex);
 assert(!fs.readFileSync(path.join(f.work,'.agent-skill-chain/skills/asc/SKILL.md'),'utf8').includes(f.pkg));
});
test('one edited or pre-existing asset blocks the entire update without overwriting it',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};f.write(asset,'Existing owner text');
 let result=projectAssets(f.work,options);assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[asset]);assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
 fs.unlinkSync(path.join(f.work,asset));projectAssets(f.work,options);
 const record=fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'));
 f.write(asset,'Edited after installation');fs.appendFileSync(path.join(f.pkg,'v05/templates/specs/02_要件定義.md'),'\nNew version\n');
 const untouched=fs.readFileSync(path.join(f.work,'.agent-skill-chain/templates/specs/02_要件定義.md'));
 result=projectAssets(f.work,options);assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[asset]);assert.equal(fs.readFileSync(path.join(f.work,asset),'utf8'),'Edited after installation');assert.deepEqual(fs.readFileSync(path.join(f.work,'.agent-skill-chain/templates/specs/02_要件定義.md')),untouched);assert.deepEqual(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')),record);
});
test('removed distribution assets are retained, and malformed records cannot target owner paths',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};projectAssets(f.work,options);
 fs.unlinkSync(path.join(f.pkg,'v05/templates/specs/01_要求定義.md'));
 const manifestPath=path.join(f.pkg,'src/runtime-files.json'),manifest=JSON.parse(fs.readFileSync(manifestPath));fs.writeFileSync(manifestPath,JSON.stringify(manifest.filter(p=>p!=='v05/templates/specs/01_要求定義.md')));
 const result=projectAssets(f.work,options);assert.equal(result.applied,true);assert.deepEqual(result.retained,['.agent-skill-chain/managed-runtime/v05/templates/specs/01_要求定義.md',asset]);assert(fs.existsSync(path.join(f.work,asset)));
 f.write('.agent-skill-chain/distribution.json',JSON.stringify({schema:'asc-project-assets/v1',files:{'../outside':'a'.repeat(64)}}));assert.throws(()=>projectAssets(f.work,options),/Unsafe source path/);
});
test('retired Host entries disappear while canonical preimages survive rename and reintroduction',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true,registerSkill:true,registerClaudeSkill:true};
 projectAssets(f.work,options);
 const record=path.join(f.work,'.agent-skill-chain/distribution.json'),before=JSON.parse(fs.readFileSync(record)).files;
 const oldPrefix='skills/execution-recovery/',renamedPrefix='skills/recovery-next/';
 const retained=Object.keys(before).filter(name=>name.startsWith('.agent-skill-chain/')&&name.includes('/'+oldPrefix));
 const entries=['.agents','.claude'].map(host=>`${host}/skills/execution-recovery/SKILL.md`);
 const manifestPath=path.join(f.pkg,'src/runtime-files.json'),inventory=JSON.parse(fs.readFileSync(manifestPath));
 fs.cpSync(path.join(f.pkg,oldPrefix),path.join(f.pkg,renamedPrefix),{recursive:true});
 const source=path.join(f.pkg,renamedPrefix,'SKILL.md');fs.writeFileSync(source,fs.readFileSync(source,'utf8').replace('name: execution-recovery','name: recovery-next'));
 fs.writeFileSync(manifestPath,JSON.stringify(inventory.map(name=>name.startsWith(oldPrefix)?renamedPrefix+name.slice(oldPrefix.length):name)));
 f.write('.agents/skills/execution-recovery/owner.txt','Owner sibling');
 const retirement=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(retirement.applied,true);
 const after=JSON.parse(fs.readFileSync(record));
 for(const name of retained){assert(retirement.retained.includes(name));assert.equal(after.files[name],before[name]);}
 for(const name of entries){assert(!fs.existsSync(path.join(f.work,name)));assert(!Object.hasOwn(after.files,name));assert(!after.hostEntries.includes(name));}
 assert.equal(fs.readFileSync(path.join(f.work,'.agents/skills/execution-recovery/owner.txt'),'utf8'),'Owner sibling');
 const deletion=retirement.changes.filter(c=>c.action==='delete');assert.deepEqual(deletion.map(c=>c.path).sort(),entries);assert(deletion.every(c=>c.kind==='host-entry'&&c.afterSha256===null));
 fs.writeFileSync(manifestPath,JSON.stringify(inventory));
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 for(const name of entries)assert(fs.existsSync(path.join(f.work,name)));
 // Canonical assets retained by either version still reject owner edits later.
 f.write(retained[0],'Owner canonical edit');
 const saved=fs.readFileSync(record);const blocked=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(blocked.applied,false);assert(blocked.conflicts.includes(retained[0]));assert.deepEqual(fs.readFileSync(record),saved);
});
test('asset paths cannot traverse symlinks or overwrite hardlinked host files',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};
 const outside=path.join(f.root,'outside');fs.mkdirSync(outside);fs.symlinkSync(outside,path.join(f.work,'.agent-skill-chain'));assert.throws(()=>projectAssets(f.work,options),/symlink/);assert.deepEqual(fs.readdirSync(outside),[]);
 fs.unlinkSync(path.join(f.work,'.agent-skill-chain'));f.write(asset,'test');const link=path.join(outside,'secret');fs.linkSync(path.join(f.work,asset),link);assert.throws(()=>projectAssets(f.work,options),/Unsafe asset/);assert.equal(fs.readFileSync(link,'utf8'),'test');
});

test('locally deleted managed assets are conflicts rather than silently recreated',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};projectAssets(f.work,options);
 fs.unlinkSync(path.join(f.work,asset));const result=projectAssets(f.work,options);
 assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[asset]);assert.equal(fs.existsSync(path.join(f.work,asset)),false);
});

test('project asset installation does not execute repository clean filters',t=>{
 const f=fixture(t);const marker=path.join(f.root,'filter-ran');
 f.git('config','filter.asset-probe.clean',`touch '${marker}'; cat`);
 f.git('config','filter.asset-probe.smudge',`touch '${marker}'; cat`);
 f.write('.gitattributes','*.md filter=asset-probe\n');
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 assert.equal(fs.existsSync(marker),false);
});

// Synchronize starts over IPC: no session reservation or shared lock is needed.
async function simultaneous(t,worktrees,pkg){
 const jobs=worktrees.map(repo=>{
  const script=`import {projectAssets} from ${JSON.stringify(new URL('../src/project-assets.mjs',import.meta.url).href)};process.once('message',()=>{try{console.log(JSON.stringify(projectAssets(process.argv[1],{packageRoot:process.argv[2],apply:true})));process.disconnect();}catch(e){console.error(e.message);process.exitCode=1;process.disconnect();}});process.send('ready');`;
  const child=spawn(process.execPath,['--input-type=module','-e',script,repo,pkg],{stdio:['ignore','pipe','pipe','ipc']});
  t.after(()=>{if(child.exitCode===null)child.kill();});
  let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const ready=new Promise((resolve,reject)=>{child.once('message',resolve);child.once('error',reject);});
  const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>{try{assert.equal(code,0,stderr);resolve(JSON.parse(stdout));}catch(e){reject(e);}});});
  return {child,ready,done};
 });
 // #2438: the children are stopped only at the bound for a stuck run, which says so apart from a failed result.
 await settlesWithin(Promise.all(jobs.map(j=>j.ready)),'the projectAssets children getting ready',CHILD_BOUND_MS);for(const job of jobs)job.child.send('start');
 return settlesWithin(Promise.all(jobs.map(j=>j.done)),'the simultaneous projectAssets children',CHILD_BOUND_MS);
}
test('concurrent worktrees update independently and one conflict does not block another',{timeout:TEST_BOUND_MS},async t=>{
 const f=fixture(t),other=path.join(f.root,'other');f.git('worktree','add','-qb','other-task',other);
 f.write('.agent-skill-chain/project/rules.md','First owner');
 fs.mkdirSync(path.join(other,'.agent-skill-chain/project'),{recursive:true});fs.writeFileSync(path.join(other,'.agent-skill-chain/project/rules.md'),'Second owner');
 const indexPaths=['work','other'].map(name=>path.join(f.repo,'.git/worktrees',name,'index'));
 const indexes=indexPaths.map(p=>fs.readFileSync(p));
 assert((await simultaneous(t,[f.work,other],f.pkg)).every(r=>r.applied));
 fs.appendFileSync(path.join(f.pkg,'v05/templates/specs/01_要求定義.md'),'\nNext distribution\n');
 f.write(asset,'First owner custom edit');
 const [first,second]=await simultaneous(t,[f.work,other],f.pkg);
 assert.equal(first.applied,false);assert.deepEqual(first.conflicts,[asset]);assert.equal(second.applied,true);
 assert.equal(fs.readFileSync(path.join(f.work,asset),'utf8'),'First owner custom edit');
 assert.match(fs.readFileSync(path.join(other,asset),'utf8'),/Next distribution/);
 for(const [work,value] of [[f.work,'First owner'],[other,'Second owner']])assert.equal(fs.readFileSync(path.join(work,'.agent-skill-chain/project/rules.md'),'utf8'),value);
 indexPaths.forEach((p,i)=>assert.deepEqual(fs.readFileSync(p),indexes[i]));
 assert.equal(projectAssets(other,{packageRoot:f.pkg}).recordChanged,false);
});
test('moving the package prefix leaves shared assets byte-identical',t=>{
 const f=fixture(t);projectAssets(f.work,{packageRoot:f.pkg,apply:true});
 f.write('docs/specs/API.md','Authored specification');
 const moved=path.join(f.root,'別の prefix');fs.cpSync(f.pkg,moved,{recursive:true});
 const result=projectAssets(f.work,{packageRoot:moved,apply:true});assert.equal(result.applied,true);
 assert.deepEqual(result.changes,[]);assert.equal(result.recordChanged,false);
 const skill=fs.readFileSync(path.join(f.work,'.agent-skill-chain/skills/asc/SKILL.md'),'utf8');
 assert(!skill.includes(moved));assert(!skill.includes(f.pkg));
 assert.equal(fs.readFileSync(path.join(f.work,'docs/specs/API.md'),'utf8'),'Authored specification');
});

test('explicit Skill registration preserves existing entries and remains linked across package updates',t=>{
 const f=fixture(t),registration='.agents/skills/asc/SKILL.md';
 f.write('.agents/skills/custom/SKILL.md','Custom skill');f.write('.codex/config.toml','Owner configuration');
 projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(fs.existsSync(path.join(f.work,registration)),false);
 const preview=projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true});assert.deepEqual(preview.changes.map(c=>c.path).sort(),registrations);assert.equal(preview.applied,false);
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}).applied,true);
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg}).recordChanged,false);
 const entry=fs.readFileSync(path.join(f.work,registration),'utf8');const ref=/\]\(([^)]+)\)/.exec(entry)[1];
 assert.equal(path.resolve(path.dirname(path.join(f.work,registration)),ref),path.join(f.work,'.agent-skill-chain/skills/asc/SKILL.md'));
 // #2092 stage 2: the entry carries the body of the project copy, so a package update reaches both.
 assert.equal(entry,embeddedAscEntry(fs.readFileSync(path.join(f.work,'.agent-skill-chain/skills/asc/SKILL.md'))).toString());
 fs.appendFileSync(path.join(f.pkg,'skills/asc/SKILL.md'),'\nUpdated packaged guidance\n');projectAssets(f.work,{packageRoot:f.pkg,apply:true});
 assert.match(fs.readFileSync(path.join(f.work,registration),'utf8'),/Updated packaged guidance/);
 assert.match(fs.readFileSync(path.resolve(path.dirname(path.join(f.work,registration)),ref),'utf8'),/Updated packaged guidance/);
 assert.equal(fs.readFileSync(path.join(f.work,'.agents/skills/custom/SKILL.md'),'utf8'),'Custom skill');assert.equal(fs.readFileSync(path.join(f.work,'.codex/config.toml'),'utf8'),'Owner configuration');
 f.write(registration,'Owner customized registration');const conflict=projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true});assert.equal(conflict.applied,false);assert.deepEqual(conflict.conflicts,[registration]);
});

test('review Skill update reaches registered and project entries without altering another Issue',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true,registerSkill:true};
 projectAssets(f.work,options);
 const other=path.join(f.root,'review-other');f.git('worktree','add','-qb','review-other',other);projectAssets(other,options);
 const otherBefore=fs.readFileSync(path.join(other,'.agent-skill-chain/skills/asc/SKILL.md'));
 fs.appendFileSync(path.join(f.pkg,'skills/asc/SKILL.md'),'\nReview contract revision fixture\n');
 const changed=projectAssets(f.work,options);assert.equal(changed.applied,true);
 const registered=path.join(f.work,'.agents/skills/asc/SKILL.md');
 const relative=fs.readFileSync(registered,'utf8').match(/\]\(([^)]+)\)/)[1];
 const resolved=path.resolve(path.dirname(registered),relative);
 assert.equal(resolved,path.join(f.work,'.agent-skill-chain/skills/asc/SKILL.md'));
 assert(fs.readFileSync(resolved,'utf8').endsWith('Review contract revision fixture\n'));
 assert.deepEqual(fs.readFileSync(path.join(other,'.agent-skill-chain/skills/asc/SKILL.md')),otherBefore);
 assert.equal(projectAssets(f.work,options).changes.length,0);
});

 test('legacy absolute references migrate without adopting owner edits',t=>{
 const f=fixture(t),name='.agent-skill-chain/skills/asc/SKILL.md',record='.agent-skill-chain/distribution.json';
 const old='CLI: /old-user/tools/bin/asc-v05.mjs\n';f.write(name,old);
 f.write(record,JSON.stringify({schema:'asc-project-assets/v1',files:{[name]:createHash('sha256').update(old).digest('hex')}}));
 f.write('.agent-skill-chain/project/rules.md','owner');
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 assert(!fs.readFileSync(path.join(f.work,name),'utf8').includes('/old-user/'));
 assert.equal(fs.readFileSync(path.join(f.work,'.agent-skill-chain/project/rules.md'),'utf8'),'owner');
 f.write(name,old+'owner edit');f.write(record,JSON.stringify({schema:'asc-project-assets/v1',files:{[name]:createHash('sha256').update(old).digest('hex')}}));
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,false);
 assert.equal(fs.readFileSync(path.join(f.work,name),'utf8'),old+'owner edit');
 });

test('runtime inventory excludes unrelated local files and templates and preserves modified runtime on update',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};fs.writeFileSync(path.join(f.pkg,'src/private-token.txt'),'synthetic secret');
 fs.writeFileSync(path.join(f.pkg,'v05/templates/specs/local-notes.md'),'Synthetic unlisted template note');
 const preview=projectAssets(f.work,{...options,apply:false});assert(!preview.changes.some(change=>change.path.endsWith('/local-notes.md')));
 projectAssets(f.work,options);assert(!fs.existsSync(path.join(f.work,'.agent-skill-chain/managed-runtime/src/private-token.txt')));
 for(const name of ['.agent-skill-chain/templates/specs/local-notes.md','.agent-skill-chain/managed-runtime/v05/templates/specs/local-notes.md'])assert.equal(fs.existsSync(path.join(f.work,name)),false);
 const entry='.agent-skill-chain/managed-runtime/src/project-context.mjs';f.write(entry,'owner modified runtime');fs.appendFileSync(path.join(f.pkg,'src/project-context.mjs'),'\n// new version\n');
 const result=projectAssets(f.work,options);assert.equal(result.applied,false);assert(result.conflicts.includes(entry));assert.equal(fs.readFileSync(path.join(f.work,entry),'utf8'),'owner modified runtime');
});

test('legacy removal of runtime inventory fails closed and saved distribution restores future updates',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};f.write('.agent-skill-chain/project/rules.md','owner');projectAssets(f.work,options);
 const record='.agent-skill-chain/distribution.json',saved=fs.readFileSync(path.join(f.work,record));const inventory=JSON.parse(saved);
 const backup=new Map(Object.keys(inventory.files).map(p=>[p,fs.readFileSync(path.join(f.work,p))]));
 for(const p of Object.keys(inventory.files))if(p.startsWith('.agent-skill-chain/managed-runtime/'))delete inventory.files[p];
 f.write(record,JSON.stringify(inventory));
 const pkg=JSON.parse(fs.readFileSync(path.join(f.pkg,'package.json')));pkg.version='0.5.99';fs.writeFileSync(path.join(f.pkg,'package.json'),JSON.stringify(pkg));
 const rejected=projectAssets(f.work,options);assert.equal(rejected.applied,false);assert(rejected.conflicts.includes('.agent-skill-chain/managed-runtime/package.json'));
 // Restore only known distribution assets from the pre-downgrade backup.
 for(const [p,bytes] of backup)f.write(p,bytes);f.write(record,saved);
 assert.equal(projectAssets(f.work,options).applied,true);assert.equal(fs.readFileSync(path.join(f.work,'.agent-skill-chain/project/rules.md'),'utf8'),'owner');
});

test('both distributed usage documents resolve templates and match recorded content hashes',t=>{
 const f=fixture(t);assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 const manifest=JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')));
 for(const name of ['.agent-skill-chain/v05/USAGE.md','.agent-skill-chain/managed-runtime/v05/USAGE.md']){
  const file=path.join(f.work,name),bytes=fs.readFileSync(file),links=[...bytes.toString().matchAll(/\]\(([^)]*templates\/specs\/[^)]+)\)/g)];
  assert(links.length>0);
  for(const [,link] of links)assert(fs.existsSync(path.resolve(path.dirname(file),link)),link);
  assert.equal(manifest.files[name],createHash('sha256').update(bytes).digest('hex'));
  const migration=fs.readFileSync(path.join(path.dirname(file),'MIGRATION_PLAN.md'),'utf8');
  assert(bytes.toString().includes('MIGRATION_PLAN.md#migration-recovery'));
  assert(migration.includes('<a id="migration-recovery"></a>'));
 }
});

test('foundation canonical assets install, register and update without losing owner protection',t=>{
 const f=fixture(t),options={packageRoot:f.pkg},prefix='.agent-skill-chain/skills/project-foundation/';
 assertFoundation(path.join(f.pkg,'skills/project-foundation'));
 const preview=projectAssets(f.work,options);
 assert.deepEqual(preview.changes.filter(c=>c.path.startsWith(prefix)).map(c=>c.path).sort(),Object.keys(foundationHashes).map(name=>prefix+name).sort());
 assert.equal(fs.existsSync(path.join(f.work,prefix)),false);
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assertFoundation(path.join(f.work,prefix));
 const registration='.agents/skills/project-foundation/SKILL.md';
 assert.equal(fs.existsSync(path.join(f.work,registration)),false);
 const registered={...options,registerSkill:true,apply:true};
 assert.equal(projectAssets(f.work,registered).applied,true);assertFoundationEntry(f.work);
 const again=projectAssets(f.work,registered);assert.deepEqual(again.changes,[]);assert.equal(again.recordChanged,false);
 const record=path.join(f.work,'.agent-skill-chain/distribution.json'),before=fs.readFileSync(record);
 const originalEntry=fs.readFileSync(path.join(f.work,registration));
 f.write(registration,'Owner entry');
 const ordinary=projectAssets(f.work,{...options,apply:true});assert.equal(ordinary.applied,false);assert.deepEqual(ordinary.conflicts,[registration]);
 assert.equal(ordinary.recordChanged,false);
 assert.deepEqual(fs.readFileSync(record),before);
 assert.deepEqual(projectAssets(f.work,registered).conflicts,[registration]);
 // Even after an ordinary update, explicit registration must not adopt the edit.
 assert.equal(fs.readFileSync(path.join(f.work,registration),'utf8'),'Owner entry');
 f.write(registration,originalEntry);
 const source='skills/project-foundation/references/contracts-and-ui.md';
 fs.appendFileSync(path.join(f.pkg,source),'\nSynthetic distribution update\n');
 const updated=projectAssets(f.work,options);assert(updated.changes.some(c=>c.path===prefix+'references/contracts-and-ui.md'&&c.action==='update'));
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assert.deepEqual(fs.readFileSync(path.join(f.work,prefix+'references/contracts-and-ui.md')),fs.readFileSync(path.join(f.pkg,source)));
 for(const name of Object.keys(foundationHashes)){
  const target=prefix+name,original=fs.readFileSync(path.join(f.work,target)),saved=fs.readFileSync(record);
  f.write(target,'Owner customized asset');
  assert.deepEqual(projectAssets(f.work,options).conflicts,[target]);
  const blocked=projectAssets(f.work,{...options,apply:true});assert.equal(blocked.applied,false);assert.deepEqual(blocked.conflicts,[target]);
  assert.equal(fs.readFileSync(path.join(f.work,target),'utf8'),'Owner customized asset');assert.deepEqual(fs.readFileSync(record),saved);
  f.write(target,original);
 }
});

test('purpose Skills distribute only inventoried assets and opt-in entries with owner protection',t=>{
 const f=fixture(t),options={packageRoot:f.pkg},prefix='.agent-skill-chain/skills/';
 fs.writeFileSync(path.join(f.pkg,'skills/execution-recovery/private-notes.txt'),'Synthetic unlisted local note');
 const expected=additionalSkills.flatMap(name=>skillFiles(path.join('skills',name)).map(file=>prefix+name+'/'+file));
 const preview=projectAssets(f.work,options);
 for(const file of expected)assert(preview.changes.some(change=>change.path===file&&change.action==='create'),file);
 assert(!preview.changes.some(change=>change.path.endsWith('/private-notes.txt')));
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assertAdditionalSkills(path.join(f.work,prefix),path.resolve('skills'));
 for(const entry of registrations)assert.equal(fs.existsSync(path.join(f.work,entry)),false);
 const registered={...options,apply:true,registerSkill:true};
 assert.deepEqual(projectAssets(f.work,{...registered,apply:false}).changes.map(change=>change.path).sort(),registrations);
 assert.equal(projectAssets(f.work,registered).applied,true);assertAdditionalEntries(f.work);
 const again=projectAssets(f.work,registered);assert.deepEqual(again.changes,[]);assert.equal(again.recordChanged,false);
 const ordinary=projectAssets(f.work,{...options,apply:true});assert.deepEqual(ordinary.changes,[]);assert.equal(ordinary.recordChanged,false);assert.deepEqual(ordinary.retained,[]);
 const record=path.join(f.work,'.agent-skill-chain/distribution.json');
 // One release revises every purpose Skill: the plan names each update and one ordinary apply writes them all.
 const revisions=additionalSkills.map(name=>[prefix+name+'/SKILL.md',path.join(f.pkg,'skills',name,'SKILL.md')]);
 for(const [,source] of revisions)fs.appendFileSync(source,'\nSynthetic revised instructions\n');
 const revised=projectAssets(f.work,options);
 for(const [file] of revisions)assert(revised.changes.some(change=>change.path===file&&change.action==='update'),file);
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 for(const [file,source] of revisions)assert.deepEqual(fs.readFileSync(path.join(f.work,file)),fs.readFileSync(source),file);
 // Conflict detection is per path, so editing every owned path at once names each of them; one canonical
 // reference, one canonical SKILL.md and one entry edited alone show that a single edit still blocks the update and the record.
 const protect=files=>{
  const originals=files.map(file=>fs.readFileSync(path.join(f.work,file))),before=fs.readFileSync(record),sorted=[...files].sort();
  for(const file of files)f.write(file,'Synthetic owner edit');
  const ordinary=projectAssets(f.work,{...options,apply:true});assert.equal(ordinary.applied,false);assert.equal(ordinary.recordChanged,false);assert.deepEqual([...ordinary.conflicts].sort(),sorted);
  assert.deepEqual([...projectAssets(f.work,{...registered,apply:false}).conflicts].sort(),sorted);
  assert.equal(projectAssets(f.work,registered).applied,false);
  for(const file of files)assert.equal(fs.readFileSync(path.join(f.work,file),'utf8'),'Synthetic owner edit',file);
  assert.deepEqual(fs.readFileSync(record),before);
  files.forEach((file,i)=>f.write(file,originals[i]));
 };
 protect([prefix+'execution-recovery/references/owned-execution.md']);protect([prefix+'execution-recovery/SKILL.md']);protect(['.agents/skills/execution-recovery/SKILL.md']);
 protect([...expected,...additionalSkills.map(name=>`.agents/skills/${name}/SKILL.md`)]);
 assert.deepEqual(projectAssets(f.work,registered).conflicts,[]);
});

test('generic Skill registration rejects mismatched canonical identity before writing',t=>{
 const f=fixture(t),file=path.join(f.pkg,'skills/execution-recovery/SKILL.md');
 fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('name: execution-recovery','name: unrelated'));
 assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}),/frontmatter must match/);
 assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
});

test('Claude opt-in registers all distributed canonical Skills without copying Host-specific metadata',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerClaudeSkill:true};
 const claude=registrations.map(name=>name.replace('.agents/','.claude/'));
 projectAssets(f.work,{packageRoot:f.pkg,apply:true});
 const preview=projectAssets(f.work,options);
 assert.deepEqual(preview.changes.map(c=>c.path).sort(),[...claude,REVIEW_AGENT_PATH].sort());assert.equal(preview.applied,false);
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assert.equal(claude.length,17);
 for(const relative of claude){
  const file=path.join(f.work,relative),entry=fs.readFileSync(file,'utf8');
  const name=relative.split('/')[2];
  const links=[...entry.matchAll(/\]\(([^)]+)\)/g)];assert.equal(links.length===1,name!=='asc');
  const canonical=path.resolve(path.dirname(file),links[0][1]);
  assert.equal(canonical,path.join(f.work,'.agent-skill-chain/skills',name,'SKILL.md'));
  assert(fs.existsSync(canonical));assert.match(entry,name==='asc'?/正本を読み直さず/:/を読み/);
  // #2092 stage 2: every link of the embedded asc body resolves in the project.
  if(name==='asc')for(const [,link] of links)if(!/^(?:#|https?:)/.test(link))assert(fs.existsSync(path.resolve(path.dirname(file),link.split('#')[0])),link);
  if(name!=='asc')assert.match(entry,/必要なreferences/);
  assert.deepEqual(entry.match(/^---\n([\s\S]*?)\n---/)[1].split('\n').map(line=>line.split(':')[0]),['name','description']);
  assert.equal(fs.existsSync(path.join(path.dirname(file),'agents/openai.yaml')),false);
  assert.equal(fs.existsSync(path.join(f.work,relative.replace('.claude/','.agents/'))),false);
 }
 const again=projectAssets(f.work,options);assert.deepEqual(again.changes,[]);assert.equal(again.recordChanged,false);
});

// Every definition a release distributed stays a preimage; otherwise an update stops on an ownership conflict for its users.
test('a changed review agent definition keeps every released definition as an owned preimage',()=>{
 const released=['e5cc7e6fe3e263d64f5964fb60daaab1e96bcada35a84788f0474a7e3155d2e4','7f2ef1a439e219fb92dffa21c85d53950c55bbc043b8449e44bbdf2d73a0d5a5','475dde89bf4644097cb4092cf4d50434e41c5e76c864c3070431d841991595e4'];
 const current=createHash('sha256').update(reviewAgentBytes()).digest('hex');
 assert(released.includes(current),'The definition bytes changed: add the previous hash to REVIEW_AGENT_RELEASED_SHA256 in src/project-assets.mjs and the new one here');
 for(const sha of released)assert(reviewAgentPreimages().includes(sha),`Released definition ${sha} must stay a preimage`);
});

// The review subagent definition limits tools at launch, so its exact distributed bytes are what is checked before use.
test('the Claude review agent definition is distributed only with Claude registration and owned like a Host entry',t=>{
 const f=fixture(t),options={packageRoot:f.pkg},file=path.join(f.work,REVIEW_AGENT_PATH),recordPath=path.join(f.work,'.agent-skill-chain/distribution.json');
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),definition=reviewAgentBytes().toString();
 assert.deepEqual(definition.match(/^---\n([\s\S]*?)\n---/)[1].split('\n'),['name: asc-independent-reviewer',definition.match(/^description: .+$/m)[0],'tools: Read, Glob, Grep'],'Only identity and the read-only tools; no memory, mcpServers, hooks, permissionMode, isolation or skills');
 f.write(REVIEW_AGENT_PATH,reviewAgentBytes());
 let result=projectAssets(f.work,{...options,registerClaudeSkill:true,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[REVIEW_AGENT_PATH],'An unrecorded same-named file is the owner\'s, even with identical bytes');
 fs.unlinkSync(file);
 assert.equal(projectAssets(f.work,{...options,registerSkill:true,apply:true}).applied,true);assert.equal(fs.existsSync(file),false,'Codex registration does not place it');
 result=projectAssets(f.work,{...options,registerClaudeSkill:true,apply:true});assert.equal(result.applied,true);
 assert.deepEqual(result.changes.filter(c=>c.kind==='host-agent'),[{path:REVIEW_AGENT_PATH,kind:'host-agent',host:'.claude',action:'create',beforeSha256:null,afterSha256:sha(reviewAgentBytes())}]);
 assert.deepEqual(fs.readFileSync(file),reviewAgentBytes());
 const recordBytes=fs.readFileSync(recordPath),record=JSON.parse(recordBytes);
 assert.equal(record.files[REVIEW_AGENT_PATH],sha(reviewAgentBytes()));assert(!record.hostEntries.includes(REVIEW_AGENT_PATH),'hostEntries keeps only Skill entries, which earlier releases validate');
 // An edit (here, adding Bash) is a conflict that blocks the whole update until the distributed bytes return.
 fs.writeFileSync(file,definition.replace('tools: Read, Glob, Grep','tools: Read, Glob, Grep, Bash'));
 assert.deepEqual(projectAssets(f.work,options).conflicts,[REVIEW_AGENT_PATH]);assert.equal(projectAssets(f.work,{...options,apply:true}).applied,false);
 fs.writeFileSync(file,reviewAgentBytes());assert.deepEqual(projectAssets(f.work,options).conflicts,[]);
 // A record cannot make other bytes the definition.
 fs.writeFileSync(recordPath,JSON.stringify({...record,files:{...record.files,[REVIEW_AGENT_PATH]:'a'.repeat(64)}}));
 assert(projectAssets(f.work,options).conflicts.includes(REVIEW_AGENT_PATH));assert(uninstallProjectAssets(f.work,options).conflicts.includes(REVIEW_AGENT_PATH));
 fs.writeFileSync(recordPath,recordBytes);
 const removed=uninstallProjectAssets(f.work,{...options,apply:true});assert.equal(removed.applied,true);
 assert(removed.changes.some(c=>c.path===REVIEW_AGENT_PATH&&c.kind==='host-agent'));assert.equal(fs.existsSync(file),false);
});

test('registration refuses unsupported frontmatter instead of dropping invocation restrictions',t=>{
 const f=fixture(t),source=path.join(f.pkg,'skills/execution-recovery/SKILL.md'),original=fs.readFileSync(source,'utf8');
 for(const setting of ['custom-host-option: synthetic','disable-model-invocation: true','allowed-tools: Read','context: fork','description: duplicate']){
  fs.writeFileSync(source,original.replace('\n---\n',`\n${setting}\n---\n`));
  for(const host of [{registerSkill:true},{registerClaudeSkill:true},{registerSkill:true,registerClaudeSkill:true}]){
   assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,apply:true,...host}),/Unsupported Skill frontmatter/);
   assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
  }
 }
 // The special ASC wrapper cannot bypass the same policy boundary.
 fs.writeFileSync(source,original);
 const asc=path.join(f.pkg,'skills/asc/SKILL.md');fs.writeFileSync(asc,fs.readFileSync(asc,'utf8').replace('\n---\n','\ndisable-model-invocation: true\n---\n'));
 assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerClaudeSkill:true,apply:true}),/Unsupported Skill frontmatter/);
 assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
});

test('Codex registration accepts display metadata and rejects unsupported policy or dependencies before writes',t=>{
 const f=fixture(t),source=path.join(f.pkg,'skills/project-foundation/agents/openai.yaml'),original=fs.readFileSync(source,'utf8');
 for(const setting of ['policy:\n  allow_implicit_invocation: false\n','dependencies:\n  tools: []\n','unknown: synthetic\n','  unknown_display: "synthetic"\n']){
  fs.writeFileSync(source,original+'\n'+setting);
  assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}),/Unsupported Codex Skill metadata/);
  assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
 }
 fs.writeFileSync(source,original);
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}).applied,true);
 // A Codex-only policy is not reinterpreted as Claude configuration.
 fs.writeFileSync(source,original+'\npolicy:\n  allow_implicit_invocation: false\n');
 assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerClaudeSkill:true,apply:true}),/Unsupported Codex Skill metadata/);
 const claudeFixture=fixture(t);fs.writeFileSync(path.join(claudeFixture.pkg,'skills/project-foundation/agents/openai.yaml'),original+'\npolicy:\n  allow_implicit_invocation: false\n');
 const claude=projectAssets(claudeFixture.work,{packageRoot:claudeFixture.pkg,registerClaudeSkill:true,apply:true});assert.equal(claude.applied,true);
 assert.equal(fs.existsSync(path.join(claudeFixture.work,'.claude/skills/project-foundation/agents/openai.yaml')),false);
});

test('both Host registrations preserve preimages through ordinary updates and block all writes on edits',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true,registerSkill:true,registerClaudeSkill:true};
 assert.equal(projectAssets(f.work,options).applied,true);
 const record=path.join(f.work,'.agent-skill-chain/distribution.json');
 const manifest=JSON.parse(fs.readFileSync(record));
 const entries=registrations.flatMap(name=>[name,name.replace('.agents/','.claude/')]);
 assert.deepEqual(entries.filter(name=>manifest.files[name]),entries);
 const canonicalPath=path.join(f.work,'.agent-skill-chain/skills/execution-recovery/SKILL.md'),source=path.join(f.pkg,'skills/execution-recovery/SKILL.md');
 const canonical=fs.readFileSync(canonicalPath),beforeRecord=fs.readFileSync(record),beforeAsset=fs.readFileSync(path.join(f.work,asset));
 // Pending canonical and template updates stay unwritten while any owned entry is edited. Conflict detection is
 // per path, so editing all entries at once names each of them; one entry per Host edited alone shows that a
 // single edit still blocks the whole update. Restoring the bytes alone unblocks it.
 fs.appendFileSync(source,'\nSynthetic updated canonical guidance\n');fs.appendFileSync(path.join(f.pkg,'v05/templates/specs/01_要求定義.md'),'\nPending update\n');
 const originals=new Map(entries.map(entry=>[entry,fs.readFileSync(path.join(f.work,entry))]));
 for(const edited of [['.agents/skills/execution-recovery/SKILL.md'],['.claude/skills/asc/SKILL.md'],entries]){
  for(const entry of edited)f.write(entry,'Owner registration edit');
  const ordinary=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(ordinary.applied,false);assert.deepEqual([...ordinary.conflicts].sort(),[...edited].sort());
  const blocked=projectAssets(f.work,options);assert.equal(blocked.applied,false);assert.deepEqual([...blocked.conflicts].sort(),[...edited].sort());
  for(const entry of edited){assert.equal(JSON.parse(fs.readFileSync(record)).files[entry],manifest.files[entry]);assert.equal(fs.readFileSync(path.join(f.work,entry),'utf8'),'Owner registration edit',entry);}
  assert.deepEqual(fs.readFileSync(canonicalPath),canonical);assert.deepEqual(fs.readFileSync(record),beforeRecord);assert.deepEqual(fs.readFileSync(path.join(f.work,asset)),beforeAsset);
  for(const entry of edited)f.write(entry,originals.get(entry));
 }
 assert.equal(projectAssets(f.work,options).applied,true);assert.deepEqual(fs.readFileSync(canonicalPath),fs.readFileSync(source));
 const again=projectAssets(f.work,options);assert.deepEqual(again.changes,[]);assert.equal(again.recordChanged,false);
});

test('CLI accepts independent or combined Host registration and rejects duplicates',t=>{
 const f=fixture(t),cli=path.join(f.pkg,'bin/asc-v05.mjs');
 for(const flags of [['--register-claude-skill'],['--register-skill'],['--register-skill','--register-claude-skill']]){
  const plan=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',f.work,...flags,'--apply'],{encoding:'utf8'}));assert.equal(plan.applied,true);
 }
 assert.throws(()=>execFileSync(process.execPath,[cli,'project-assets',f.work,'--register-claude-skill','--register-claude-skill'],{stdio:'pipe'}));
});

test('distribution inventory remains bounded after adding a second Host',t=>{
 const f=fixture(t);
 f.write('.agent-skill-chain/distribution.json',JSON.stringify({schema:'asc-project-assets/v1',files:Object.fromEntries(Array.from({length:314},(_,i)=>[`entry-${i}`,'a'.repeat(64)]))}));
 assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true}),/Invalid asset inventory/);
 assert.equal(fs.existsSync(path.join(f.work,asset)),false);
});

test('the inventory bound includes retained preimages as well as all seventeen registered Skills',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true};
 // The active count follows the package inventory, so a new src/ file needs no change here (#1739); the bound does not.
 const bound=393,active=projectAssets(f.work,options).changes.length,reserve=bound-active;
 assert.ok(active>=304&&reserve>=1,`active ${active} leaves no preimage reserve under ${bound}`);
 const record='.agent-skill-chain/distribution.json';
 const retired=count=>JSON.stringify({schema:'asc-project-assets/v1',files:Object.fromEntries(Array.from({length:count},(_,i)=>[`retired-${i}`,'a'.repeat(64)]))});
 f.write(record,retired(reserve+1));
 assert.throws(()=>projectAssets(f.work,{...options,apply:true}),/Invalid asset inventory/);
 assert.equal(fs.existsSync(path.join(f.work,asset)),false);
 f.write(record,retired(reserve));assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(f.work,record))).files).length,bound);
});

test('a record from a release with a larger bound is read for rollback, keeping its unknown assets; broken records are still refused (#2166)',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true},record='.agent-skill-chain/distribution.json',bound=393;
 const sha=value=>createHash('sha256').update(value).digest('hex');
 projectAssets(f.work,{...options,apply:true});
 const written=JSON.parse(fs.readFileSync(path.join(f.work,record)));assert.equal(written.assetLimit,bound);
 // A newer release distributed assets this release does not know, beyond this release's bound.
 const known=Object.keys(written.files).length,extra=bound-known+5,newer=Array.from({length:extra},(_,i)=>`.agent-skill-chain/managed-runtime/src/future-${i}.mjs`);
 for(const name of newer)f.write(name,`export const future='${name}';\n`);
 f.write('docs/owner.md','Owner file');
 const newerRecord=limit=>JSON.stringify({...written,...(limit===undefined?{assetLimit:undefined}:{assetLimit:limit}),files:{...written.files,...Object.fromEntries(newer.map(name=>[name,sha(`export const future='${name}';\n`)]))}});
 const refused=(value,pattern)=>{
  f.write(record,value);assert.throws(()=>projectAssets(f.work,{...options,apply:true}),pattern);
  assert.throws(()=>uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}),pattern);
  assert.equal(fs.readFileSync(path.join(f.work,record),'utf8'),value);for(const name of newer)assert(fs.existsSync(path.join(f.work,name)));
 };
 // Records without the writer's bound (before #2166), or whose bound does not cover them, stay refused.
 refused(newerRecord(undefined),/Invalid asset inventory/);
 refused(newerRecord(bound),/Invalid asset inventory/);
 refused(newerRecord(known+extra-1),/Invalid asset inventory/);
 for(const limit of ['400',0,-1,1.5,null])refused(newerRecord(limit),/Invalid distribution record/);
 refused(JSON.stringify({schema:'asc-project-assets/v1',assetLimit:100000,files:Object.fromEntries(Array.from({length:4097},(_,i)=>[`retired-${i}`,'a'.repeat(64)]))}),/Invalid asset inventory/);
 // Host entries are bounded by the writer's bound, not this release's: over it the list is refused before any entry is read.
 const withEntries=count=>JSON.stringify({...JSON.parse(newerRecord(bound+400)),hostEntries:Array.from({length:count},(_,i)=>`.agents/skills/fake-${i}/SKILL.md`)});
 refused(withEntries(bound+401),/Invalid Host entry inventory/);
 refused(withEntries(bound+1),/Invalid Host entry ownership/);
 // Rollback where this release's own assets, added to the record, exceed the writer's bound: stops and changes nothing.
 const assetBytes=fs.readFileSync(path.join(f.work,asset));fs.rmSync(path.join(f.work,asset));
 const short=JSON.parse(newerRecord(undefined));delete short.files[asset];short.assetLimit=Object.keys(short.files).length;
 const shortValue=JSON.stringify(short);f.write(record,shortValue);
 assert.throws(()=>projectAssets(f.work,options),/Invalid asset inventory/);assert.throws(()=>projectAssets(f.work,{...options,apply:true}),/Invalid asset inventory/);
 assert.equal(fs.readFileSync(path.join(f.work,record),'utf8'),shortValue);assert.equal(fs.existsSync(path.join(f.work,asset)),false);
 for(const name of newer)assert(fs.existsSync(path.join(f.work,name)));
 fs.writeFileSync(path.join(f.work,asset),assetBytes);
 // Rollback: the plan reads the record, keeps every asset it does not know, and deletes no file.
 f.write(record,newerRecord(bound+20));
 const plan=projectAssets(f.work,options);assert.deepEqual(plan.conflicts,[]);assert.deepEqual([...plan.retained].sort(),[...newer].sort());
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 for(const name of newer)assert.equal(fs.readFileSync(path.join(f.work,name),'utf8'),`export const future='${name}';\n`);
 assert.equal(fs.readFileSync(path.join(f.work,'docs/owner.md'),'utf8'),'Owner file');
 const rolled=JSON.parse(fs.readFileSync(path.join(f.work,record)));assert.equal(rolled.assetLimit,bound+20);assert.equal(Object.keys(rolled.files).length,known+extra);
 const again=projectAssets(f.work,options);assert.deepEqual(again.changes,[]);assert.equal(again.recordChanged,false);
 // Uninstall reads it too, but stops on the assets it does not know instead of deleting them.
 const removal=uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(removal.applied,false);
 for(const name of newer){assert(removal.conflicts.includes(name));assert(fs.existsSync(path.join(f.work,name)));}
 // A writer's bound above the fixed ceiling is read only up to that ceiling, and the ceiling is what is written back.
 f.write(record,newerRecord(100000));assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.work,record))).assetLimit,4096);
 // (CodeRabbit on cc29f809f) A record within this release's bound from a release with a larger one: adding this
 // release's own asset back goes over this release's bound but not over the writer's, so it is applied and the larger
 // bound is kept.
 const within=JSON.parse(newerRecord(bound+20));delete within.files[asset];
 for(const name of newer.slice(bound-known+1))delete within.files[name];
 assert.equal(Object.keys(within.files).length,bound);fs.rmSync(path.join(f.work,asset));f.write(record,JSON.stringify(within));
 assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 const kept=JSON.parse(fs.readFileSync(path.join(f.work,record)));assert.equal(kept.assetLimit,bound+20);assert.equal(Object.keys(kept.files).length,bound+1);
});

test('the deliberation reference reaches both Hosts through engineering-judgment; the retired optional Skill is removed on update (#2065)',t=>{
 const f=fixture(t);
 projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true});
 const reference='.agent-skill-chain/skills/engineering-judgment/references/deliberation.md';
 assert.equal(fs.readFileSync(path.join(f.work,reference),'utf8'),fs.readFileSync(path.join(f.pkg,'skills/engineering-judgment/references/deliberation.md'),'utf8'));
 for(const host of ['.agents','.claude']){
  assert.equal(fs.existsSync(path.join(f.work,host,'skills/engineering-judgment/SKILL.md')),true);
  assert.equal(fs.existsSync(path.join(f.work,host,'skills/model-deliberation')),false);
 }
 // A project installed before #2065 records the two optional assets; a normal update removes them while unedited.
 const old='.agent-skill-chain/managed-runtime/v05/optional-skills/model-deliberation/';
 const record=path.join(f.work,'.agent-skill-chain/distribution.json'),m=JSON.parse(fs.readFileSync(record,'utf8'));
 for(const name of ['SKILL.md','agents/openai.yaml']){const file=path.join(f.work,old,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,name);m.files[old+name]=createHash('sha256').update(name).digest('hex');}
 fs.writeFileSync(record,JSON.stringify(m));
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true}).applied,true);
 for(const name of ['SKILL.md','agents/openai.yaml'])assert.equal(fs.existsSync(path.join(f.work,old,name)),false,name);
 assert.equal(Object.keys(JSON.parse(fs.readFileSync(record,'utf8')).files).some(name=>name.startsWith(old)),false);
});

function decomposeNames(directory){
 let changed=0;
 for(const name of fs.readdirSync(directory)){
  const file=path.join(directory,name);
  if(fs.lstatSync(file).isDirectory())changed+=decomposeNames(file);
  const decomposed=name.normalize('NFD');
  if(name!==decomposed){const temporary=file+'.unicode-rename';fs.renameSync(file,temporary);fs.renameSync(temporary,path.join(directory,decomposed));changed++;}
 }
 return changed;
}
const unicodeTemplate='v05/templates/specs/details/07_データ/00_データ一覧.md';
const unicodeAsset='.agent-skill-chain/templates/specs/details/07_データ/00_データ一覧.md';
test('NFD distribution sources install NFC records and update existing NFD destination names',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};
 assert(decomposeNames(path.join(f.pkg,'v05/templates/specs'))>0);
 f.write('.agent-skill-chain/project/rules.md','Owner rule');f.write('docs/specs/データ.md','Owner specification');
 assert.equal(projectAssets(f.work,options).applied,true);
 const record=path.join(f.work,'.agent-skill-chain/distribution.json');
 assert(Object.keys(JSON.parse(fs.readFileSync(record)).files).every(name=>name===name.normalize('NFC')));
 assert(decomposeNames(path.join(f.work,'.agent-skill-chain'))>0);
 const stable=fs.readFileSync(record),unchanged=projectAssets(f.work,options);assert.deepEqual(unchanged.changes,[]);assert.equal(unchanged.recordChanged,false);
 const decomposed=path.join(f.work,unicodeAsset.normalize('NFD'));
 fs.appendFileSync(path.join(f.pkg,unicodeTemplate.normalize('NFD')),'\nUpdated NFD source\n');
 assert.equal(projectAssets(f.work,options).applied,true);
 assert.match(fs.readFileSync(decomposed,'utf8'),/Updated NFD source/);
 if(process.platform==='linux')assert.equal(fs.existsSync(path.join(f.work,unicodeAsset)),false);
 fs.appendFileSync(decomposed,'\nOwner edit\n');
 const before=fs.readFileSync(record),blocked=projectAssets(f.work,options);assert.equal(blocked.applied,false);assert.deepEqual(blocked.conflicts,[unicodeAsset]);assert.deepEqual(fs.readFileSync(record),before);
 assert.notDeepEqual(before,stable);
 assert.equal(fs.readFileSync(path.join(f.work,'.agent-skill-chain/project/rules.md'),'utf8'),'Owner rule');assert.equal(fs.readFileSync(path.join(f.work,'docs/specs/データ.md'),'utf8'),'Owner specification');
});
test('NFC-equivalent source and destination aliases reject before writing even with an exact match',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};
 const source=path.join(f.pkg,unicodeTemplate),alias=source.normalize('NFD');fs.mkdirSync(path.dirname(alias),{recursive:true});fs.writeFileSync(alias,'Ambiguous source');
 if(fs.readdirSync(path.dirname(path.dirname(source))).filter(name=>name.normalize('NFC')==='07_データ').length!==2){t.skip('Filesystem does not preserve distinct canonical aliases');return;}
 assert.throws(()=>projectAssets(f.work,options),/Ambiguous Unicode asset path/);assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
 fs.rmSync(path.dirname(alias),{recursive:true});
 const target=path.join(f.work,unicodeAsset),targetAlias=target.normalize('NFD');f.write(unicodeAsset,'Owner NFC');f.write(unicodeAsset.normalize('NFD'),'Owner NFD');
 assert.throws(()=>projectAssets(f.work,options),/Ambiguous Unicode asset path/);
 assert.equal(fs.readFileSync(target,'utf8'),'Owner NFC');assert.equal(fs.readFileSync(targetAlias,'utf8'),'Owner NFD');assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
});
test('NFD path aliases retain symlink and hardlink protection',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};
 decomposeNames(path.join(f.pkg,'v05/templates/specs'));
 const alias=unicodeTemplate.normalize('NFD'),target=path.join(f.pkg,alias);fs.mkdirSync(path.dirname(target),{recursive:true});
 fs.unlinkSync(target);
 const outside=path.join(f.root,'outside');fs.writeFileSync(outside,'Owner secret');fs.symlinkSync(outside,target);
 assert.throws(()=>projectAssets(f.work,options),/symlink/);assert.equal(fs.readFileSync(outside,'utf8'),'Owner secret');assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
 fs.unlinkSync(target);fs.linkSync(outside,target);assert.throws(()=>projectAssets(f.work,options),/Unsafe asset/);
});
test('single NFD record keys migrate to NFC while canonical aliases in records reject before writing',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,apply:true};projectAssets(f.work,options);
 const record=path.join(f.work,'.agent-skill-chain/distribution.json'),original=JSON.parse(fs.readFileSync(record));
 const decomposed=structuredClone(original);decomposed.files[unicodeAsset.normalize('NFD')]=decomposed.files[unicodeAsset];delete decomposed.files[unicodeAsset];
 fs.writeFileSync(record,JSON.stringify(decomposed));assert.equal(projectAssets(f.work,options).applied,true);
 assert.deepEqual(JSON.parse(fs.readFileSync(record)),original);
 decomposed.files[unicodeAsset]=original.files[unicodeAsset];const ambiguous=JSON.stringify(decomposed);fs.writeFileSync(record,ambiguous);
 assert.throws(()=>projectAssets(f.work,options),/Ambiguous Unicode asset inventory/);assert.equal(fs.readFileSync(record,'utf8'),ambiguous);
});
test('noncanonical runtime inventory rejects before creating project assets',t=>{
 const f=fixture(t),file=path.join(f.pkg,'src/runtime-files.json'),inventory=JSON.parse(fs.readFileSync(file));
 fs.writeFileSync(file,JSON.stringify(inventory.map(name=>name.normalize('NFD'))));
 assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,apply:true}),/Runtime inventory paths must use NFC/);
 assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain')),false);
});

function nextSkillDistribution(f){
 const manifest=path.join(f.pkg,'src/runtime-files.json'),inventory=JSON.parse(fs.readFileSync(manifest));
 const from='skills/execution-recovery/',to='skills/recovery-next/';
 fs.cpSync(path.join(f.pkg,from),path.join(f.pkg,to),{recursive:true});
 const source=path.join(f.pkg,to,'SKILL.md');fs.writeFileSync(source,fs.readFileSync(source,'utf8').replace('name: execution-recovery','name: recovery-next'));
 fs.writeFileSync(manifest,JSON.stringify(inventory.map(name=>name.startsWith(from)?to+name.slice(from.length):name)));
 for(const skill of ['asc','verification-optimization']){
  const file=path.join(f.pkg,'skills',skill,'SKILL.md');fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('description: ','description: Revised description '));
 }
}
function savedAssets(work){
 const record=path.join(work,'.agent-skill-chain/distribution.json');
 return new Map([...Object.keys(JSON.parse(fs.readFileSync(record)).files),'.agent-skill-chain/distribution.json'].map(name=>[name,fs.readFileSync(path.join(work,name))]));
}
function assertSaved(work,saved){for(const [name,bytes] of saved)assert.deepEqual(fs.readFileSync(path.join(work,name)),bytes,name);}
function legacyRecord(f){
 const name='.agent-skill-chain/distribution.json',record=JSON.parse(fs.readFileSync(path.join(f.work,name)));
 delete record.registeredHosts;delete record.hostEntries;f.write(name,JSON.stringify(record));return record;
}

test('ordinary updates remember both, single, or no Host selection and preview entry additions, descriptions and deletes',t=>{
 for(const selection of [{registerSkill:true,registerClaudeSkill:true},{registerSkill:true},{registerClaudeSkill:true},{}]){
  const f=fixture(t),options={packageRoot:f.pkg};
  assert.equal(projectAssets(f.work,{...options,...selection,apply:true}).applied,true);
  const selected=[...(selection.registerSkill?['.agents']:[]),...(selection.registerClaudeSkill?['.claude']:[])];
  nextSkillDistribution(f);
  const saved=savedAssets(f.work),preview=projectAssets(f.work,options);assertSaved(f.work,saved);
  assert.deepEqual(preview.registeredHosts,selected);
  const entries=preview.changes.filter(c=>c.kind==='host-entry');
  assert.equal(entries.length,selected.length*4);
  for(const host of selected){
   assert.deepEqual(entries.filter(c=>c.host===host).map(c=>[c.path,c.action]).sort(),[
    [`${host}/skills/asc/SKILL.md`,'update'],[`${host}/skills/execution-recovery/SKILL.md`,'delete'],[`${host}/skills/recovery-next/SKILL.md`,'create'],[`${host}/skills/verification-optimization/SKILL.md`,'update']]);
  }
  assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
  for(const host of ['.agents','.claude']){
   assert.equal(fs.existsSync(path.join(f.work,host,'skills/recovery-next/SKILL.md')),selected.includes(host));
   assert.equal(fs.existsSync(path.join(f.work,host,'skills/execution-recovery/SKILL.md')),false);
   if(selected.includes(host))for(const skill of ['asc','verification-optimization'])assert.match(fs.readFileSync(path.join(f.work,host,'skills',skill,'SKILL.md'),'utf8'),/description: Revised description/);
  }
  const again=projectAssets(f.work,{...options,apply:true});assert.deepEqual(again.changes,[]);assert.equal(again.recordChanged,false);
 }
});

test('legacy records upgrade only proven entry ownership and retain each chosen Host through ordinary updates',t=>{
 for(const selection of [{registerSkill:true,registerClaudeSkill:true},{registerSkill:true},{registerClaudeSkill:true},{}]){
  const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,...selection,apply:true});legacyRecord(f);nextSkillDistribution(f);
  const selected=[...(selection.registerSkill?['.agents']:[]),...(selection.registerClaudeSkill?['.claude']:[])];
  const saved=savedAssets(f.work),preview=projectAssets(f.work,options);assertSaved(f.work,saved);assert.deepEqual(preview.registeredHosts,selected);
  assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
  const record=JSON.parse(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')));assert.deepEqual(record.registeredHosts,selected);assert.equal(record.hostEntries.length,selected.length*17);
  assert(record.hostEntries.every(name=>!name.includes('/execution-recovery/')));
  assert.equal(projectAssets(f.work,options).recordChanged,false);
 }
});

test('legacy ownership proof survives edited or missing entries, and ambiguous records cannot silently opt out or opt in',t=>{
 for(const mode of ['edited','missing','ambiguous','arbitrary']){
  const f=fixture(t),options={packageRoot:f.pkg},entry='.agents/skills/execution-recovery/SKILL.md';
  projectAssets(f.work,{...options,registerSkill:true,apply:true});const original=legacyRecord(f);
  if(mode==='missing')fs.unlinkSync(path.join(f.work,entry));else f.write(entry,'Owner entry');
  if(mode==='ambiguous')for(const prefix of ['.agent-skill-chain/skills/','.agent-skill-chain/managed-runtime/skills/'])f.write(prefix+'execution-recovery/SKILL.md','Owner canonical entry');
  if(mode==='arbitrary'){
   f.write('.agent-skill-chain/distribution.json',JSON.stringify({schema:'asc-project-assets/v1',files:{[entry]:createHash('sha256').update('Owner entry').digest('hex')}}));
  }
  nextSkillDistribution(f);const record=fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'));
  const result=projectAssets(f.work,{...options,apply:true});assert.equal(result.applied,false);assert(result.conflicts.includes(entry));assert.deepEqual(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')),record);
  assert.equal(fs.existsSync(path.join(f.work,'.agents/skills/recovery-next/SKILL.md')),false);
  if(mode==='arbitrary')assert.deepEqual(result.registeredHosts,[]);else assert.deepEqual(result.registeredHosts,['.agents']);
  if(mode!=='missing')assert.equal(fs.readFileSync(path.join(f.work,entry),'utf8'),'Owner entry');
  assert(original.files[entry]);
 }
});

test('legacy fixed ASC wrapper is recognized even when its entry is locally deleted',t=>{
 const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,registerSkill:true,apply:true});
 const entry='.agents/skills/asc/SKILL.md',old='---\nname: asc\ndescription: ASCで許可された開発・再開・独立レビューを実行するとき、プロジェクトのASC入口を使う。通常作業へASC導入を強制しない。\n---\n'+ASC_RELAY;
 const record=legacyRecord(f);record.files[entry]=createHash('sha256').update(old).digest('hex');f.write('.agent-skill-chain/distribution.json',JSON.stringify(record));
 fs.unlinkSync(path.join(f.work,entry));const result=projectAssets(f.work,{...options,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[entry]);assert.deepEqual(result.registeredHosts,['.agents']);
 f.write(entry,old);assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);
 const description=s=>s.match(/^description: .+$/m)[0],updated=fs.readFileSync(path.join(f.work,entry),'utf8');
 assert.equal(description(updated),description(fs.readFileSync(path.join(f.pkg,'skills','asc','SKILL.md'),'utf8')));assert.notEqual(description(updated),description(old));
 // #1820: the shipped asc description names change-bearing requests (the entry copies it; the nearby description-equality check covers both Hosts).
 assert.match(description(updated),/実装・修正・画面やfileの作成など変更を伴う依頼/);
});

test('edited or missing retired entries block additions, updates, deletions and record changes together',t=>{
 for(const mode of ['edited','missing']){
  const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,registerSkill:true,registerClaudeSkill:true,apply:true});nextSkillDistribution(f);
  const entry='.claude/skills/execution-recovery/SKILL.md';if(mode==='edited')f.write(entry,'Owner edit');else fs.unlinkSync(path.join(f.work,entry));
  const record=fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')),other=fs.readFileSync(path.join(f.work,'.agents/skills/execution-recovery/SKILL.md'));
  const result=projectAssets(f.work,{...options,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[entry]);assert.deepEqual(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')),record);assert.deepEqual(fs.readFileSync(path.join(f.work,'.agents/skills/execution-recovery/SKILL.md')),other);
  assert.equal(fs.existsSync(path.join(f.work,'.agents/skills/recovery-next/SKILL.md')),false);
 }
});

test('unowned identical current or newly added Host entries conflict without adopting them',t=>{
 for(const existing of [true,false]){
  const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,...(!existing?{registerSkill:true}:{}),apply:true});
  if(!existing)nextSkillDistribution(f);
  const plan=projectAssets(f.work,{...options,registerSkill:true}),entry=`.agents/skills/${existing?'asc':'recovery-next'}/SKILL.md`;
  const donor=path.join(f.root,'donor');f.git('worktree','add','-qb','donor',donor);projectAssets(donor,{...options,registerSkill:true,apply:true});
  f.write(entry,fs.readFileSync(path.join(donor,entry)));
  const before=fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'));const result=projectAssets(f.work,{...options,...(existing?{registerSkill:true}:{}),apply:true});
  assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[entry]);assert.deepEqual(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')),before);assert(plan.changes.some(c=>c.path===entry));
 }
});

test('retired entry deletion keeps symlink, hardlink and parent protections and rejects malformed ownership',t=>{
 const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,registerSkill:true,apply:true});nextSkillDistribution(f);
 const entry='.agents/skills/execution-recovery/SKILL.md',target=path.join(f.work,entry),original=fs.readFileSync(target),record=fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json'));
 const outside=path.join(f.root,'outside');fs.writeFileSync(outside,'Outside owner file');
 fs.unlinkSync(target);fs.symlinkSync(outside,target);assert.throws(()=>projectAssets(f.work,{...options,apply:true}),/symlink/);assert.deepEqual(fs.readFileSync(path.join(f.work,'.agent-skill-chain/distribution.json')),record);
 fs.unlinkSync(target);fs.linkSync(outside,target);assert.throws(()=>projectAssets(f.work,{...options,apply:true}),/Unsafe asset/);assert.equal(fs.readFileSync(outside,'utf8'),'Outside owner file');
 fs.unlinkSync(target);fs.writeFileSync(target,original);
 const parent=path.dirname(target),moved=path.join(f.root,'moved');fs.renameSync(parent,moved);fs.symlinkSync(moved,parent);assert.throws(()=>projectAssets(f.work,{...options,apply:true}),/symlink/);fs.unlinkSync(parent);fs.renameSync(moved,parent);
 for(const invalid of ['../owner','.agents/skills/execution-recovery/owner.txt','.claude/skills/execution-recovery/SKILL.md']){
  const changed=JSON.parse(record);changed.hostEntries.push(invalid);f.write('.agent-skill-chain/distribution.json',JSON.stringify(changed));
  assert.throws(()=>projectAssets(f.work,{...options,apply:true}),/Invalid Host entry ownership/);assert.deepEqual(fs.readFileSync(target),original);
 }
});

test('failed partial or complete apply restores deleted, added, updated entries and record before retry',t=>{
 // The complete mode runs first; its successful retry writes the postimage the partial mode injects, so no
 // separate donor worktree is installed.
 let postimage;
 for(const mode of ['complete','partial','owner-edit']){
  const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,registerSkill:true,registerClaudeSkill:true,apply:true});nextSkillDistribution(f);
  const saved=savedAssets(f.work),tools=path.join(f.root,'tools');fs.mkdirSync(tools);
  const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim(),originalPath=process.env.PATH;
  const deleted=path.join(f.work,'.agents/skills/execution-recovery/SKILL.md'),created=path.join(f.work,'.agents/skills/recovery-next/SKILL.md');
  if(mode==='partial')assert.equal(typeof postimage,'string');
  const injection=mode==='partial'?`fs.unlinkSync(${JSON.stringify(deleted)});fs.mkdirSync(${JSON.stringify(path.dirname(created))},{recursive:true});fs.writeFileSync(${JSON.stringify(created)},${JSON.stringify(postimage)});`:
   `const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});if(r.status!==0)process.exit(r.status??1);`+(mode==='owner-edit'?`fs.mkdirSync(${JSON.stringify(path.dirname(deleted))},{recursive:true});fs.writeFileSync(${JSON.stringify(deleted)},'Owner during failed apply');`:'');
  const script=`import fs from 'node:fs';import {spawnSync} from 'node:child_process';\nconst args=process.argv.slice(2);if(args.includes('apply')){${injection}process.exit(1);}const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`;
  writeNodeExecutable(path.join(tools,'git'),script,0o755);
  try{process.env.PATH=tools+path.delimiter+originalPath;assert.throws(()=>projectAssets(f.work,{...options,apply:true}),mode==='owner-edit'?/rollback incomplete for .agents\/skills\/execution-recovery\/SKILL.md/:/Asset Git operation failed/);}finally{process.env.PATH=originalPath;}
  if(mode==='owner-edit'){
   assert.equal(fs.readFileSync(deleted,'utf8'),'Owner during failed apply');saved.delete('.agents/skills/execution-recovery/SKILL.md');
  }
  assertSaved(f.work,saved);assert.equal(fs.existsSync(created),false);
  if(mode!=='owner-edit'){assert.equal(projectAssets(f.work,{...options,apply:true}).applied,true);assert.equal(fs.existsSync(deleted),false);assert.equal(fs.existsSync(created),true);postimage??=fs.readFileSync(created,'utf8');}
 }
});

let toolRuns=0;
test('Git failures name the exit status or signal and keep the worktree check',t=>{
 for(const [body,reason] of [['process.exit(3);','exit status 3'],["process.kill(process.pid,'SIGKILL');",'terminated by SIGKILL'],
  ["process.stderr.write('fatal: asset metadata init refused\\n');process.exit(128);",'exit status 128']]){
  const f=fixture(t),tools=path.join(f.root,`tools-${reason.split(' ').pop()}-${toolRuns++}`),originalPath=process.env.PATH;fs.mkdirSync(tools);
  // Fail only the asset metadata init, which only the asset Git helper runs, and pass every other call to the real Git.
  const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
  writeNodeExecutable(path.join(tools,'git'),`import {spawnSync} from 'node:child_process';\nconst args=process.argv.slice(2);if(args.includes('--bare')){${body}}const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`,0o755);
  try{process.env.PATH=tools+path.delimiter+originalPath;assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}),{message:`Asset Git operation failed (${reason}); inspect worktree before retry`});}finally{process.env.PATH=originalPath;}
  assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
 }
});

// #1702, #1734: two kinds of Git child run for the consumer. The location check (migration Git) reads the consumer's
// repo-local config, and real Git quotes a malformed value in its stderr; the message leaves stderr out. Asset Git uses
// an explicit --git-dir of private metadata and never reads that config.
const consumerConfig=f=>(key,value)=>execFileSync('git',['config','--file',path.join(f.repo,'.git','config'),key,value],{cwd:f.root,stdio:'pipe'});
test('a malformed consumer config value never reaches the project-assets message',t=>{
 for(const [key,value] of [['core.compression','S3CRETX https://u:S3CRETY@example.invalid/'],['core.compression',"S3CRETX\nerror: S3CRETY it's"],
  ['core.checkStat',"S3CRETX\nS3CRETY"],['include.path','~nouser/S3CRETX']]){
  const f=fixture(t);consumerConfig(f)(key,value);
  assert.match(spawnSync('git',['rev-parse','--show-toplevel'],{cwd:f.work,encoding:'utf8'}).stderr,/S3CRETX/,key);
  assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}),{message:'Migration Git operation failed (exit status 128)'});
  assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
 }
});

test('asset Git does not read the consumer repository config',t=>{
 // git apply in the consumer would reject these values; the location check does not read them.
 const f=fixture(t);for(const key of ['apply.whitespace','apply.ignoreWhitespace'])consumerConfig(f)(key,'S3CRETX');
 const probe=path.join(f.root,'probe.patch');fs.writeFileSync(probe,'diff --git a/x b/x\nnew file mode 100644\n--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+a\n');
 assert.match(spawnSync('git',['apply','--check',probe],{cwd:f.work,encoding:'utf8'}).stderr,/S3CRETX/);
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}).applied,true);
 assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),true);
});

test('a failed asset patch preparation names the exit status',t=>{
 const f=fixture(t),tools=path.join(f.root,'tools-no-index'),originalPath=process.env.PATH;fs.mkdirSync(tools);
 // Fail the whole asset patch diff, leaving the individual settings previews alone; exit status 1 is a difference.
 const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
 writeNodeExecutable(path.join(tools,'git'),`import {spawnSync} from 'node:child_process';\nconst args=process.argv.slice(2);if(args.includes('--no-index')&&args.at(-2)==='old'&&args.at(-1)==='new'){process.stderr.write('fatal: patch preparation refused\\n');process.exit(2);}const r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`,0o755);
 try{process.env.PATH=tools+path.delimiter+originalPath;assert.throws(()=>projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}),{message:'Cannot prepare asset patch (exit status 2)'});}finally{process.env.PATH=originalPath;}
 assert.equal(fs.existsSync(path.join(f.work,'.agent-skill-chain/distribution.json')),false);
});

test('asset Git children read the patch from a private file instead of a stdin pipe',t=>{
 // A large spawnSync input can stall on a loaded macOS and leave Git blocked in read() (#1669).
 const f=fixture(t),tools=path.join(f.root,'tools-observe'),log=path.join(f.root,'git-calls.jsonl'),originalPath=process.env.PATH;fs.mkdirSync(tools);
 const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
 writeNodeExecutable(path.join(tools,'git'),`import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';\nconst args=process.argv.slice(2),stdin=fs.fstatSync(0),patch=args.includes('apply')&&args.at(-1)!=='-'?args.at(-1):null;\nfs.appendFileSync(${JSON.stringify(log)},JSON.stringify({args,stdinStream:stdin.isFIFO()||stdin.isSocket(),patchMode:patch&&fs.statSync(patch).mode&0o777,patchDirMode:patch&&fs.statSync(path.dirname(patch)).mode&0o777})+'\\n');\nconst r=spawnSync(${JSON.stringify(realGit)},args,{stdio:'inherit'});process.exit(r.status??1);\n`,0o755);
 try{process.env.PATH=tools+path.delimiter+originalPath;assert.equal(projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,apply:true}).applied,true);}finally{process.env.PATH=originalPath;}
 const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 const diffs=calls.filter(call=>call.args.includes('--no-index'));
 const asset=calls.filter(call=>call.args.includes('apply')||call.args.includes('--bare')||call.args.includes('--no-index')&&call.args.at(-2)==='old'&&call.args.at(-1)==='new');
 assert.equal(asset.length,3);for(const call of [...asset,...diffs])assert.equal(call.stdinStream,false,call.args.join(' '));
 const [apply]=asset.filter(call=>call.args.includes('apply'));
 assert.ok(path.isAbsolute(apply.args.at(-1))&&apply.args.at(-2)==='--'&&!apply.args.includes('-'));assert.equal(apply.patchMode,0o600);assert.equal(apply.patchDirMode,0o700);
 assert.equal(fs.existsSync(apply.args.at(-1)),false);
});

test('owned Host entries edited to exactly the next release still conflict',t=>{
 const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,registerSkill:true,apply:true});
 const name='.agents/skills/verification-optimization/SKILL.md',source=path.join(f.pkg,'skills/verification-optimization/SKILL.md');
 fs.writeFileSync(source,fs.readFileSync(source,'utf8').replace('description: ','description: Next description '));
 const donor=path.join(f.root,'next-donor');f.git('worktree','add','-qb','next-donor',donor);projectAssets(donor,{...options,registerSkill:true,apply:true});
 f.write(name,fs.readFileSync(path.join(donor,name)));const saved=savedAssets(f.work);
 const result=projectAssets(f.work,{...options,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[name]);assertSaved(f.work,saved);
});

test('modern Host ownership claims cannot delete or overwrite unrelated plain or wrapper-like owner content',t=>{
 for(const [host,skill,bytes] of [
  ['.agents','user-private','Unrelated private owner Skill\n'],
  ['.claude','user-private','---\nname: user-private\ndescription: Owner metadata\n---\nOwner instructions, not an ASC wrapper\n'],
  ['.agents','verification-optimization','Owner replacement at a distributed Skill path\n']
 ]){
  const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,registerSkill:true,registerClaudeSkill:true,apply:true});
  const entry=`${host}/skills/${skill}/SKILL.md`,record='.agent-skill-chain/distribution.json';f.write(entry,bytes);
  const manifest=JSON.parse(fs.readFileSync(path.join(f.work,record)));if(!manifest.hostEntries.includes(entry))manifest.hostEntries.push(entry);manifest.files[entry]=createHash('sha256').update(bytes).digest('hex');f.write(record,JSON.stringify(manifest));
  nextSkillDistribution(f);const saved=savedAssets(f.work),preview=projectAssets(f.work,options);assert(preview.conflicts.includes(entry));assert(!preview.changes.some(c=>c.path===entry));assertSaved(f.work,saved);
  const result=projectAssets(f.work,{...options,apply:true});assert.equal(result.applied,false);assert(result.conflicts.includes(entry));assertSaved(f.work,saved);assert.equal(fs.existsSync(path.join(f.work,'.agents/skills/recovery-next/SKILL.md')),false);
 }
});

test('unrecorded identical canonical, runtime, template and generated assets never become managed',t=>{
 const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,apply:true});
 const names=['.agent-skill-chain/skills/verification-optimization/SKILL.md','.agent-skill-chain/managed-runtime/src/project-assets.mjs',asset,'.agent-skill-chain/bin/asc.mjs','.agent-skill-chain/runtime.json','.agent-skill-chain/v05/USAGE.md'];
 for(const [index,name] of names.entries()){
  const other=path.join(f.root,'unowned-'+index);f.git('worktree','add','-qb','unowned-'+index,other);
  const target=path.join(other,name),bytes=fs.readFileSync(path.join(f.work,name));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);
  for(const apply of [false,true]){
   const result=projectAssets(other,{...options,apply});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[name]);assert.deepEqual(fs.readFileSync(target),bytes);assert.equal(fs.existsSync(path.join(other,'.agent-skill-chain/distribution.json')),false);
  }
 }
});

test('recorded canonical and template edits equal to the next release remain whole-update conflicts',t=>{
 for(const source of ['skills/verification-optimization/SKILL.md','v05/templates/specs/01_要求定義.md']){
  const f=fixture(t),options={packageRoot:f.pkg};projectAssets(f.work,{...options,apply:true});
  const file=path.join(f.pkg,source);fs.appendFileSync(file,'\nNext release bytes already copied by owner\n');
  const target=source.startsWith('skills/')?'.agent-skill-chain/'+source:asset;f.write(target,fs.readFileSync(file));
  const saved=savedAssets(f.work),result=projectAssets(f.work,{...options,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[target]);assertSaved(f.work,saved);
 }
});

test('every relative link of the installed asc Skill and its managed-runtime copy resolves, including the spec writing rules',t=>{
 const f=fixture(t);projectAssets(f.work,{packageRoot:f.pkg,apply:true,registerClaudeSkill:true});
 for(const dir of ['.agent-skill-chain/skills/asc','.agent-skill-chain/managed-runtime/skills/asc']){
  const root=path.join(f.work,dir),text=fs.readFileSync(path.join(root,'SKILL.md'),'utf8');
  for(const match of text.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g))assert(fs.existsSync(path.resolve(root,match[1])),`${dir}: ${match[1]}`);
  const rules=[...text.matchAll(/\]\(([^)#]*templates\/specs\/00_利用案内\.md)#書き方\)/g)];assert.equal(rules.length,1,dir);
  assert.match(fs.readFileSync(path.resolve(root,rules[0][1]),'utf8'),/^## 書き方$/m,`${dir}: the 書き方 section of ${rules[0][1]}`);
 }
 const skill=fs.readFileSync(path.join(f.work,'.agent-skill-chain/skills/asc/SKILL.md'),'utf8');
 assert(skill.includes('](../../templates/specs/00_利用案内.md#書き方)'));assert(!skill.includes('../../v05/templates/specs/'));
});
// #2092: the embedded ASC entry. Stage 1 (#2095) proved it while writing the relay; stage 2 writes it (the relay stays
// proven, so an earlier release's relay is updated and this release can be rolled back to stage 1 by the ordinary procedure).
const ascEntries=['.claude/skills/asc/SKILL.md','.agents/skills/asc/SKILL.md'],ascCopy='.agent-skill-chain/skills/asc/SKILL.md';
// #2179 review L1: the number of references an extraction below must read, counted from the shipped skills/asc/SKILL.md by
// splitting on `](` and on backticks (not with the extraction's regex, so one misread cannot pass both). The tests compare
// it exactly: a misread fails on any count, with no fixed floor to lower when the body shrinks.
function shippedReferences(){
 const source=fs.readFileSync('skills/asc/SKILL.md','utf8'),body=source.slice(source.indexOf('\n---\n')+5);
 assert(!body.includes('``'),'the count reads single backtick code spans only');
 let links=0;
 for(const piece of body.split('](').slice(1)){
  const end=piece.indexOf(')'),target=end<0?'':piece.slice(0,end);
  if(target!==''&&!target.startsWith('#')&&!target.includes(':')&&!/\s/.test(target))links++;
 }
 const spans=body.split('`').filter((_,k)=>k%2===1).filter(s=>(s.startsWith('../')||s.startsWith('references/'))&&!/\s/.test(s)).length;
 assert(links>0&&spans>0,`links ${links}, spans ${spans}`);
 return links+spans;
}
// The relay body of the asc entry written before #2092 stage 2 (still proven as an owned preimage).
const ASC_RELAY='\n[プロジェクトのASC Skill](../../../.agent-skill-chain/skills/asc/SKILL.md)を読み、指定されたGoalと権限の範囲で実行する。入口が欠落していれば導入状態を確認し、旧WorkflowやPATH上の別版へ推測で切り替えない。Skillの登録は外部操作や権限拡張の承認ではない。\n';
function relayAscEntries(f){
 const recordFile=path.join(f.work,'.agent-skill-chain/distribution.json'),saved=JSON.parse(fs.readFileSync(recordFile,'utf8'));
 const copy=fs.readFileSync(path.join(f.work,ascCopy),'utf8'),bytes=Buffer.from(copy.slice(0,copy.indexOf('\n---\n')+5)+ASC_RELAY);
 for(const entry of ascEntries){f.write(entry,bytes);saved.files[entry]=createHash('sha256').update(bytes).digest('hex');}
 fs.writeFileSync(recordFile,JSON.stringify(saved));return bytes;
}
function embedAscEntries(f,generator=embeddedAscEntry){
 const recordFile=path.join(f.work,'.agent-skill-chain/distribution.json'),saved=JSON.parse(fs.readFileSync(recordFile,'utf8'));
 const bytes=generator(fs.readFileSync(path.join(f.work,ascCopy)));assert(bytes);
 for(const entry of ascEntries){f.write(entry,bytes);saved.files[entry]=createHash('sha256').update(bytes).digest('hex');}
 fs.writeFileSync(recordFile,JSON.stringify(saved));return {recordFile,saved,bytes};
}
test('the embedded ASC entry generator v1 rebases references, keeps fragments and refuses invocation-time syntax and unsupported reference forms',()=>{
 const input='---\nname: asc\ndescription: d\n---\n\n# T\n[r](references/a.md#x) [o](../x/SKILL.md) [s](#y) [u](https://e.x/a) `../../bin/asc.mjs` `references/b.md` `start`\n';
 assert.equal(embeddedAscEntry(Buffer.from(input)).toString(),'---\nname: asc\ndescription: d\n---\n\n[プロジェクトのASC Skill](../../../.agent-skill-chain/skills/asc/SKILL.md)の本文を、相対参照をこの入口の位置へ書き換えて下に埋め込んである。正本を読み直さず、この本文を指定されたGoalと権限の範囲で実行する。入口が欠落していれば導入状態を確認し、旧WorkflowやPATH上の別版へ推測で切り替えない。Skillの登録は外部操作や権限拡張の承認ではない。\n\n# T\n[r](../../../.agent-skill-chain/skills/asc/references/a.md#x) [o](../../../.agent-skill-chain/skills/x/SKILL.md) [s](#y) [u](https://e.x/a) `../../../.agent-skill-chain/bin/asc.mjs` `../../../.agent-skill-chain/skills/asc/references/b.md` `start`\n');
 for(const syntax of ['!`date`','$ARGUMENTS','$1','${CLAUDE_SKILL_DIR}'])assert.equal(embeddedAscEntry(Buffer.from(input+syntax+'\n')),null,syntax);
 for(const form of ['[id]: references/x.md','[t](<references/x y.md>)','[t](references/x.md "title")','<a href="references/x.md">x</a>'])assert.equal(embeddedAscEntry(Buffer.from(input+form+'\n')),null,form);
 assert.throws(()=>embeddedAscEntry(Buffer.from(input+'[e](../../../../outside.md)\n')),/leaves the distribution/);
});
test('the shipped ASC Skill embeds with every rebased reference resolving in an installed project',t=>{
 const f=fixture(t);projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true});
 const text=embeddedAscEntry(fs.readFileSync(path.join(f.work,ascCopy))).toString();
 const targets=[...text.matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g),...text.matchAll(/`(\.\.\/[^`\s]*)`/g)].map(m=>m[1]).filter(t=>!/^[a-z]+:/i.test(t));
 // Against a misread: every reference of the shipped body (rebased) and the heading's link to the project copy.
 assert.equal(targets.length,shippedReferences()+1,`${targets.length} references read`);
 // Independently of the generator's patterns: no link target, reference definition or code-span path stays project-copy relative.
 for(const [,target] of text.matchAll(/\]\(([^)]*)\)/g))assert.match(target,/^(?:#|https?:|\.\.\/\.\.\/\.\.\/\.agent-skill-chain\/)/,target);
 assert.doesNotMatch(text,/^ {0,3}\[[^\]]+\]:/m);assert.doesNotMatch(text,/`(?:\.\/|\.\.\/(?!\.\.\/\.\.\/\.agent-skill-chain\/)|references\/)/);
 for(const entry of ascEntries)for(const target of targets)assert(fs.existsSync(path.resolve(path.dirname(path.join(f.work,entry)),target)),`${entry}: ${target}`);
});
test('#2092 stage 2: the asc entries carry the body; an unedited relay entry of an earlier release is updated to it, and uninstall removes it',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
 const embedded=embeddedAscEntry(fs.readFileSync(path.join(f.work,ascCopy)));assert(embedded);
 for(const entry of ascEntries)assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),embedded);
 relayAscEntries(f);
 const preview=projectAssets(f.work,{packageRoot:f.pkg});assert.deepEqual(preview.conflicts,[]);
 assert.deepEqual(preview.changes.filter(c=>ascEntries.includes(c.path)).map(c=>[c.path,c.action]).sort(),ascEntries.map(e=>[e,'update']).sort());
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 for(const entry of ascEntries)assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),embedded);
 assert.deepEqual(projectAssets(f.work,{packageRoot:f.pkg}).changes,[]);
 const removal=uninstallProjectAssets(f.work,{packageRoot:f.pkg});
 for(const entry of ascEntries){assert(!removal.conflicts.includes(entry),entry);assert(removal.changes.some(c=>c.path===entry&&c.action==='delete'),entry);}
});
test('#2092 stage 2: a body the generator refuses keeps the relay; the embedded entry is updated to it, and uninstall removes it',t=>{
 // null (invocation-time syntax) and an exception (a reference that leaves the distribution) both keep the relay.
 for(const added of ['$ARGUMENTS','[e](../../../../outside.md)']){
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
 fs.appendFileSync(path.join(f.pkg,'skills/asc/SKILL.md'),`\n${added}\n`);
 const update=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(update.applied,true);assert.deepEqual(update.conflicts,[]);
 const copy=fs.readFileSync(path.join(f.work,ascCopy),'utf8');let generated;try{generated=embeddedAscEntry(Buffer.from(copy));}catch{generated=null;}assert.equal(generated,null,added);
 const relay=copy.slice(0,copy.indexOf('\n---\n')+5)+ASC_RELAY;
 for(const entry of ascEntries)assert.equal(fs.readFileSync(path.join(f.work,entry),'utf8'),relay,entry);
 const removal=uninstallProjectAssets(f.work,{packageRoot:f.pkg});
 for(const entry of ascEntries){assert(!removal.conflicts.includes(entry),entry);assert(removal.changes.some(c=>c.path===entry&&c.action==='delete'),entry);}
 }
});
test('an embedded ASC entry is proven from the runtime copy when the project copy is edited, and not without a recorded copy',t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
 const {recordFile,saved}=embedAscEntries(f);
 fs.appendFileSync(path.join(f.work,ascCopy),'\nOwner edit\n');
 assert.deepEqual(projectAssets(f.work,{packageRoot:f.pkg}).conflicts,[ascCopy]);
 const runtime='.agent-skill-chain/managed-runtime/skills/asc/SKILL.md';saved.files[runtime]='a'.repeat(64);fs.writeFileSync(recordFile,JSON.stringify(saved));
 const result=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(result.applied,false);
 for(const entry of ascEntries)assert(result.conflicts.includes(entry),entry);
});
// #2234 stage 1: this release writes generator v1 and also proves v2 (written by v0.5.384) and v3 (written by v0.5.388,
// then reverted), so a project updated by those releases can still be updated, or rolled back, by this one.
test('#2234 stage 1: this release writes generator v1',()=>{assert.equal(embeddedAscEntry,embeddedAscEntryV1);});
test('#2234 generator v2 embeds the project copy body unchanged, states the reference base once and refuses what v1 refuses',()=>{
 const input='---\nname: asc\ndescription: d\n---\n\n# T\n[r](references/a.md#x) [o](../x/SKILL.md) [s](#y) [u](https://e.x/a) `../../bin/asc.mjs` `references/b.md` `start`\n';
 // The exact text is fixed: a release that proves it can only prove these bytes (changing it needs another proving release).
 assert.equal(embeddedAscEntryV2(Buffer.from(input)).toString(),'---\nname: asc\ndescription: d\n---\n\n[プロジェクトのASC Skill](../../../.agent-skill-chain/skills/asc/SKILL.md)の本文をそのまま下に埋め込んである。本文の「この`SKILL.md`」と相対参照（link・`../`・`references/`）の基準は、この入口でなく正本のディレクトリ`.agent-skill-chain/skills/asc/`とする（例：`references/workspace.md`→`.agent-skill-chain/skills/asc/references/workspace.md`）。正本を読み直さず、この本文を指定されたGoalと権限の範囲で実行する。入口が欠落していれば導入状態を確認し、旧WorkflowやPATH上の別版へ推測で切り替えない。Skillの登録は外部操作や権限拡張の承認ではない。\n'+input.slice('---\nname: asc\ndescription: d\n---\n'.length));
 for(const syntax of ['!`date`','$ARGUMENTS','$1','${CLAUDE_SKILL_DIR}'])assert.equal(embeddedAscEntryV2(Buffer.from(input+syntax+'\n')),null,syntax);
 for(const form of ['[id]: references/x.md','[t](<references/x y.md>)','[t](references/x.md "title")','<a href="references/x.md">x</a>'])assert.equal(embeddedAscEntryV2(Buffer.from(input+form+'\n')),null,form);
 assert.throws(()=>embeddedAscEntryV2(Buffer.from(input+'[e](../../../../outside.md)\n')),/leaves the distribution/);
});
test('#2234 generator v2 on the shipped ASC Skill: shorter than v1, and every body reference resolves from the project copy',t=>{
 const f=fixture(t);projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true});
 const copy=fs.readFileSync(path.join(f.work,ascCopy)),v1=embeddedAscEntryV1(copy),v2=embeddedAscEntryV2(copy);assert(v1&&v2);
 assert(v2.length<v1.length,`${v2.length} < ${v1.length}`);
 const body=copy.toString().slice(copy.toString().indexOf('\n---\n')+5);assert(v2.toString().endsWith(body));
 const targets=[...body.matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g),...body.matchAll(/`((?:\.\.\/|references\/)[^`\s]*)`/g)].map(m=>m[1]).filter(t=>!/^[a-z]+:/i.test(t));
 assert.equal(targets.length,shippedReferences(),`${targets.length} references read`);
 for(const target of targets)assert(fs.existsSync(path.resolve(path.dirname(path.join(f.work,ascCopy)),target)),target);
 // The heading's fixed example must name a file the shipped Skill still has (renaming it needs another proving release).
 const example=/（例：`(references\/[^`]+)`→`(\.agent-skill-chain\/skills\/asc\/references\/[^`]+)`）/.exec(v2.toString());assert(example);
 assert(fs.existsSync(path.resolve(path.dirname(path.join(f.work,ascCopy)),example[1])),example[1]);assert(fs.existsSync(path.join(f.work,example[2])),example[2]);
});
test('#2234 generator v3 embeds the project copy body unchanged and states the reference base and the CLI once, without an example document',()=>{
 const input='---\nname: asc\ndescription: d\n---\n\n# T\n[r](references/a.md#x) [o](../x/SKILL.md) [s](#y) [u](https://e.x/a) `../../bin/asc.mjs` `references/b.md` `start`\n';
 // The exact text is fixed: a release that proves it can only prove these bytes (changing it needs another proving release).
 assert.equal(embeddedAscEntryV3(Buffer.from(input)).toString(),'---\nname: asc\ndescription: d\n---\n\n[プロジェクトのASC Skill](../../../.agent-skill-chain/skills/asc/SKILL.md)の本文をそのまま下に埋め込んである。本文の「この`SKILL.md`」と相対参照（link・`../`・`references/`）の基準は、この入口でなく正本のディレクトリ`.agent-skill-chain/skills/asc/`とする（CLIは`.agent-skill-chain/bin/asc.mjs`）。正本を読み直さず、この本文を指定されたGoalと権限の範囲で実行する。入口が欠落していれば導入状態を確認し、旧WorkflowやPATH上の別版へ推測で切り替えない。Skillの登録は外部操作や権限拡張の承認ではない。\n'+input.slice('---\nname: asc\ndescription: d\n---\n'.length));
 for(const syntax of ['!`date`','$ARGUMENTS','$1','${CLAUDE_SKILL_DIR}'])assert.equal(embeddedAscEntryV3(Buffer.from(input+syntax+'\n')),null,syntax);
 for(const form of ['[id]: references/x.md','[t](<references/x y.md>)','[t](references/x.md "title")','<a href="references/x.md">x</a>'])assert.equal(embeddedAscEntryV3(Buffer.from(input+form+'\n')),null,form);
 assert.throws(()=>embeddedAscEntryV3(Buffer.from(input+'[e](../../../../outside.md)\n')),/leaves the distribution/);
});
test('#2234 generator v3 on the shipped ASC Skill: shorter than v1, every body reference resolves from the project copy, and the stated CLI is the body\'s',t=>{
 const f=fixture(t);projectAssets(f.work,{packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true});
 const copy=fs.readFileSync(path.join(f.work,ascCopy)),v1=embeddedAscEntryV1(copy),v3=embeddedAscEntryV3(copy);assert(v1&&v3);
 assert(v3.length<v1.length,`${v3.length} < ${v1.length}`);
 const body=copy.toString().slice(copy.toString().indexOf('\n---\n')+5);assert(v3.toString().endsWith(body));
 const targets=[...body.matchAll(/\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g),...body.matchAll(/`((?:\.\.\/|references\/)[^`\s]*)`/g)].map(m=>m[1]).filter(t=>!/^[a-z]+:/i.test(t));
 assert.equal(targets.length,shippedReferences(),`${targets.length} references read`);
 for(const target of targets)assert(fs.existsSync(path.resolve(path.dirname(path.join(f.work,ascCopy)),target)),target);
 const text=v3.toString(),heading=text.slice(0,text.length-body.length);
 // The heading names no document of the Skill (v2's example went with reading it before worktree-create).
 assert.doesNotMatch(heading,/references\/[^`]*\.md/);
 const cli=/（CLIは`([^`]+)`）/.exec(heading)[1];assert(fs.existsSync(path.join(f.work,cli)),cli);
 const bodyCli=/`((?:\.\.\/)+bin\/asc\.mjs)`/.exec(body)[1];assert.equal(path.posix.join(path.posix.dirname(ascCopy),bodyCli),cli);
});
for(const [label,generator] of [['v2',embeddedAscEntryV2],['v3',embeddedAscEntryV3]])test(`#2234 stage 1: an unedited ${label} entry is owned, updated to v1 and removed by uninstall; a v1 install updates as before`,t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
 const v1=embeddedAscEntryV1(fs.readFileSync(path.join(f.work,ascCopy)));
 for(const entry of ascEntries)assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),v1);
 // A v1 install (the current form) updates with a changed package and no conflict.
 fs.appendFileSync(path.join(f.pkg,'skills/asc/SKILL.md'),'\nStage 1 package revision\n');
 const updated=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(updated.applied,true);assert.deepEqual(updated.conflicts,[]);
 const v1Updated=embeddedAscEntryV1(fs.readFileSync(path.join(f.work,ascCopy)));assert.match(v1Updated.toString(),/Stage 1 package revision/);
 for(const entry of ascEntries)assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),v1Updated);
 // A proven v2 or v3 entry (v2 written by v0.5.384, v3 by v0.5.388) is owned: no conflict, updated (rolled back) to v1.
 const {bytes}=embedAscEntries(f,generator);assert.notDeepEqual(bytes,v1Updated);
 const preview=projectAssets(f.work,{packageRoot:f.pkg});assert.deepEqual(preview.conflicts,[]);
 assert.deepEqual(preview.changes.filter(c=>ascEntries.includes(c.path)).map(c=>[c.path,c.action]).sort(),ascEntries.map(e=>[e,'update']).sort());
 assert.equal(projectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied,true);
 for(const entry of ascEntries)assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),v1Updated);
 assert.deepEqual(projectAssets(f.work,{packageRoot:f.pkg}).changes,[]);
 // Uninstall removes an unedited proven entry.
 embedAscEntries(f,generator);
 const removal=uninstallProjectAssets(f.work,{packageRoot:f.pkg});
 for(const entry of ascEntries){assert(!removal.conflicts.includes(entry),entry);assert(removal.changes.some(c=>c.path===entry&&c.action==='delete'),entry);}
});
for(const [label,generator] of [['v2',embeddedAscEntryV2],['v3',embeddedAscEntryV3]])test(`#2234 stage 1: a ${label} entry is proven from the runtime copy when the project copy is edited`,t=>{
 const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
 embedAscEntries(f,generator);
 fs.appendFileSync(path.join(f.work,ascCopy),'\nOwner edit\n');
 assert.deepEqual(projectAssets(f.work,{packageRoot:f.pkg}).conflicts,[ascCopy]);
});
for(const [label,generator] of [['v2',embeddedAscEntryV2],['v3',embeddedAscEntryV3]])test(`#2234 stage 1: a hand-edited ${label} entry conflicts and is not overwritten, whether or not the record names the edit`,t=>{
 for(const entry of ascEntries){
  const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
  const {recordFile,saved,bytes}=embedAscEntries(f,generator);const edited=Buffer.concat([bytes,Buffer.from('\nOwner note\n')]);
  f.write(entry,edited);
  let result=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[entry]);
  assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),edited);
  // A record that claims the edited bytes is not proof: no generator makes them from the recorded copy.
  saved.files[entry]=createHash('sha256').update(edited).digest('hex');fs.writeFileSync(recordFile,JSON.stringify(saved));
  result=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(result.applied,false);assert(result.conflicts.includes(entry));
  assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),edited);
 }
});
test('an edited embedded ASC entry conflicts and is not overwritten',t=>{
 for(const entry of ascEntries){
  const f=fixture(t),options={packageRoot:f.pkg,registerSkill:true,registerClaudeSkill:true,apply:true};projectAssets(f.work,options);
  const {bytes}=embedAscEntries(f);const edited=Buffer.concat([bytes,Buffer.from('\nOwner note\n')]);f.write(entry,edited);
  const result=projectAssets(f.work,{packageRoot:f.pkg,apply:true});assert.equal(result.applied,false);assert.deepEqual(result.conflicts,[entry]);
  assert.deepEqual(fs.readFileSync(path.join(f.work,entry)),edited);
 }
});

test('Codex hooks are previewed, registered, reused and removed without touching owner hooks', t=>{
 const f=fixture(t),opts={packageRoot:f.pkg,registerSkill:true};
 const file='.codex/hooks.json',owner={hooks:{Stop:[{hooks:[{type:'command',command:'owner-check'}]}]}};
 f.write(file,JSON.stringify(owner,null,2)+'\n');
 const preview=projectAssets(f.work,opts);
 assert(preview.codexEditHook.onApply);
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.work,file))).hooks.Stop.length,1);
 assert(projectAssets(f.work,{...opts,apply:true}).applied);
 const installed=JSON.parse(fs.readFileSync(path.join(f.work,file))),hooks=installed.hooks;
 // #2681: the Stop entry is retired; only the owner's stays.
 assert.equal(hooks.Stop.length,1);
 assert.equal(hooks.PreToolUse.length,1);
 assert.equal(hooks.UserPromptSubmit.length,2);
 assert.equal(projectAssets(f.work,{...opts,apply:true}).recordChanged,false);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.work,file))),installed);
 assert.equal(fs.existsSync(path.join(f.work,'.agents/skills/asc/SKILL.md')),true);
 assert.equal(fs.existsSync(path.join(f.work,'.claude/settings.json')),false);
 // the merge refusal shows the registered hook decides; it is on only with ASC_MERGE_GUARD=1
 const invoke=(command,input)=>spawnBounded(command,[],{shell:true,cwd:f.work,input:JSON.stringify(input),encoding:'utf8',env:{...process.env,ASC_MERGE_GUARD:'1'}});
 const hook=hooks.PreToolUse[0].hooks[0].command;
 for(const [tool,expected] of [['git status --short',undefined],['terraform apply',undefined],['gh pr merge 1','deny']]){
  const r=invoke(hook,{hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command:tool},cwd:f.work,session_id:'11111111-1111-1111-1111-111111111111'});
  assert.equal(r.status,0,r.stderr);assert.equal((r.stdout?JSON.parse(r.stdout):{}).hookSpecificOutput?.permissionDecision,expected,r.stdout);
 }
 assert(uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.work,file))),owner);
});
test('a declined Codex hook stays declined on later distribution updates',t=>{
 const f=fixture(t),opts={packageRoot:f.pkg,registerSkill:true,apply:true};
 assert(projectAssets(f.work,{...opts,noEditHook:true,noSecretHook:true}).applied);
 const file=path.join(f.work,'.codex/hooks.json');
 assert.equal(JSON.parse(fs.readFileSync(file)).hooks.PreToolUse,undefined);
 assert.equal(JSON.parse(fs.readFileSync(file)).hooks.UserPromptSubmit.length,1);
 assert(projectAssets(f.work,opts).applied);
 assert.equal(JSON.parse(fs.readFileSync(file)).hooks.PreToolUse,undefined);
});

test('Claude-only registration leaves Codex project settings untouched',t=>{
 const f=fixture(t),file='.codex/hooks.json',owner='{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"owner-check"}]}]}}';
 f.write(file,owner);
 const opts={packageRoot:f.pkg,registerClaudeSkill:true,apply:true};
 const applied=projectAssets(f.work,opts);
 assert(applied.applied);assert.equal(applied.codexEditHook,undefined);
 assert.equal(fs.readFileSync(path.join(f.work,file),'utf8'),owner);
 assert(uninstallProjectAssets(f.work,{packageRoot:f.pkg,apply:true}).applied);
 assert.equal(fs.readFileSync(path.join(f.work,file),'utf8'),owner);
});
test('Codex registration preserves an existing inline hook configuration',t=>{
 const f=fixture(t),file='.codex/config.toml',owner='[[hooks.PreToolUse]]\nmatcher = "Bash"\n[[hooks.PreToolUse.hooks]]\ntype = "command"\ncommand = "owner-check"\n';
 f.write(file,owner);
 const opts={packageRoot:f.pkg,registerSkill:true,apply:true};
 const result=projectAssets(f.work,opts);
 assert(result.applied);assert(result.codexEditHook.manual);
 assert.equal(fs.readFileSync(path.join(f.work,file),'utf8'),owner);
 assert.equal(fs.existsSync(path.join(f.work,'.codex/hooks.json')),false);
});


test('Codex registration preserves the same owner command with a different timeout and key order',t=>{
 const f=fixture(t),file='.codex/hooks.json',options={packageRoot:f.pkg,registerSkill:true,apply:true};
 assert(projectAssets(f.work,options).applied);
 const installed=JSON.parse(fs.readFileSync(path.join(f.work,file)));
 const entry=installed.hooks.PreToolUse[0];
 const command=entry.hooks[0].command;
 // Simulate a manually installed registration: another clean fixture, no ASC ownership record.
 const manual=fixture(t);
 const existing={hooks:{PreToolUse:[{hooks:[{timeout:20,command,type:'command'}],matcher:entry.matcher}]}};
 manual.write(file,JSON.stringify(existing,null,2)+'\n');
 assert(projectAssets(manual.work,{packageRoot:manual.pkg,registerSkill:true,apply:true}).applied);
 const result=JSON.parse(fs.readFileSync(path.join(manual.work,file)));
 assert.deepEqual(result.hooks.PreToolUse,existing.hooks.PreToolUse);
});
