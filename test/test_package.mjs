import {tempDir} from './helpers/temp-dir.mjs';
import {registrations,assertAdditionalSkills,assertAdditionalEntries} from './helpers/distributed-skills.mjs';
import {foundationHashes,assertFoundation,assertFoundationEntry} from './helpers/foundation-skill.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import path from 'node:path';
import zlib from 'node:zlib';
import {execFileSync,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {checkPackageInventory} from '../scripts/check-package-inventory.mjs';
// npm 10.5 (Node.js 20.12) prints the lifecycle banner ("> agent-skill-chain@… prepack") to stdout even with --json; newer npm does not.
// Silence it where the JSON is parsed, so the listing is read the same way on every supported Node.js (#2029). Failures still exit non-zero.
const QUIET='--loglevel=silent';

// package.json names the src directory; every other entry is one file (#1739). src/runtime-files.json is the inventory.
const runtimeInventory=()=>JSON.parse(fs.readFileSync('src/runtime-files.json'));
test('package file declarations, with src expanded to its inventory files, exactly match the runtime inventory',()=>{
 const manifest=JSON.parse(fs.readFileSync('package.json')),inventory=runtimeInventory();
 assert.equal(manifest.files.filter(file=>file.startsWith('src')).join(),'src');
 const expanded=manifest.files.flatMap(file=>file==='src'?inventory.filter(name=>name.startsWith('src/')):[file]);
 assert.deepEqual([...expanded].sort(),[...new Set(inventory)].sort());
 assert.equal(manifest.scripts.prepack,'node scripts/check-package-inventory.mjs');
 for(const file of manifest.files){
  assert(!/[?*\\]/.test(file)&&!file.endsWith('/'),file);
  assert.equal(file,file.normalize('NFC'));
  assert(file==='src'?fs.lstatSync(file).isDirectory():fs.lstatSync(file).isFile(),file);
 }
 // What npm actually packs under the declared src is exactly the inventory; npm's own exclusions decide what it skips.
 const listing=checkPackageInventory('.');
 assert.deepEqual(listing.files.map(file=>file.path).filter(name=>name.startsWith('src/')).sort(),inventory.filter(name=>name.startsWith('src/')).sort());
});

// The declaration check accepts the src directory only, once, with inventory files under it (#1739). That src is a
// real directory is checked in the declarations test above, and a symbolic link to one is refused by the npm pack match.
test('package declarations refuse another directory, a duplicate src file and a src without inventory files',t=>{
 const root=tempDir('asc-package-declarations-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const name of [...runtimeInventory(),'scripts/check-package-inventory.mjs']){const target=path.join(root,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(name,target);}
 const manifest=JSON.parse(fs.readFileSync('package.json')),write=files=>fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({...manifest,files}));
 for(const [files,message] of [
  [[...manifest.files,'bin'],/Package declarations file inventory mismatch; unexpected: bin/],
  [[...manifest.files,'src/adaptive-run.mjs'],/Invalid package declarations file inventory/],
 ]){write(files);assert.throws(()=>checkPackageInventory(root),message,JSON.stringify(files.slice(-1)));}
 write(manifest.files);fs.writeFileSync(path.join(root,'src/runtime-files.json'),JSON.stringify(runtimeInventory().filter(name=>!name.startsWith('src/'))));
 assert.throws(()=>checkPackageInventory(root),/Declared package directory has no inventory files: src/);
});

test('packing rejects decomposed source names and noncanonical declarations without emitting a candidate',t=>{
 const root=tempDir('asc-package-unicode-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source'),destination=path.join(root,'output');fs.mkdirSync(source);fs.mkdirSync(destination);
 const manifest=JSON.parse(fs.readFileSync('package.json'));
 for(const name of [...runtimeInventory(),'scripts/check-package-inventory.mjs']){const target=path.join(source,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(name,target);}
 const canonical='v05/templates/specs/details/07_データ/00_データ一覧.md',decomposed=canonical.normalize('NFD');
 const old=path.join(source,canonical),temporary=old+'.unicode-rename';fs.renameSync(old,temporary);fs.mkdirSync(path.dirname(path.join(source,decomposed)),{recursive:true});fs.renameSync(temporary,path.join(source,decomposed));
 const candidateScript=path.resolve('scripts/pack-candidate.mjs');
 // On a normalizing filesystem both spellings resolve; on Linux the source
 // inventory mismatch must fail closed rather than silently omit the template.
 if(!fs.existsSync(old)){
  const mismatch=spawnSync(process.execPath,[candidateScript,destination],{cwd:source,encoding:'utf8'});
  assert.equal(mismatch.status,1);assert.match(mismatch.stderr,/npm pack file inventory mismatch/);assert.deepEqual(fs.readdirSync(destination),[]);
 }
 manifest.files=manifest.files.map(name=>name===canonical?decomposed:name);fs.writeFileSync(path.join(source,'package.json'),JSON.stringify(manifest));
 fs.writeFileSync(path.join(source,'src/runtime-files.json'),JSON.stringify(runtimeInventory().map(name=>name===canonical?decomposed:name)));
 const invalid=spawnSync(process.execPath,[candidateScript,destination],{cwd:source,encoding:'utf8'});
 assert.equal(invalid.status,1);assert.match(invalid.stderr,/runtime file inventory paths must use NFC/);assert.deepEqual(fs.readdirSync(destination),[]);
});

test('root and canonical package generation exclude unlisted files in runtime directories',t=>{
 const root=tempDir('asc-package-inventory-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source');fs.mkdirSync(source);
 for(const name of [...runtimeInventory(),'scripts/check-package-inventory.mjs']){const target=path.join(source,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(name,target);}
 // Unlisted files outside src stay out of every pack; an unlisted file under src is covered by the next test.
 const unlisted=['skills/execution-recovery/notes.md','bin/private-helper.mjs','v05/templates/specs/local-notes.md'];
 for(const name of unlisted){const target=path.join(source,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'Synthetic unlisted package fixture\n');}
 const npm=process.env.npm_execpath||path.resolve(path.dirname(process.execPath),process.platform==='win32'?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');
 for(const flags of [[],['--ignore-scripts']]){
  const listing=JSON.parse(execFileSync(process.execPath,[npm,'pack','--dry-run','--json',QUIET,...flags],{cwd:source,encoding:'utf8'}))[0];
  assert.deepEqual(listing.files.map(file=>file.path).sort(),[...runtimeInventory()].sort());
  for(const name of unlisted)assert(!listing.files.some(file=>file.path===name),name);
 }
 // npm install only extracts the archive, so the archive entries are what a consumer receives. Installing the
 // candidate is covered by the canonical candidate tests.
 const candidate=JSON.parse(execFileSync(process.execPath,[path.resolve('scripts/pack-candidate.mjs'),root],{cwd:source,encoding:'utf8'}));
 const entries=tarEntries(fs.readFileSync(candidate.file)),identity=JSON.parse(entries.get('package/release-identity.json'));
 assert.deepEqual([...entries.keys()].sort(),[...runtimeInventory(),'release-identity.json'].map(name=>'package/'+name).sort());
 for(const name of unlisted){assert.equal(entries.has('package/'+name),false,name);assert.equal(Object.hasOwn(identity.sourceFiles,name),false,name);}
});

// #1739: npm packs everything under the declared src directory, so the inventory check is what stops an unlisted src
// file. The guarded entries (pack-candidate and prepack) refuse it; a direct pack with --ignore-scripts includes it,
// which v05/MIGRATION_PLAN.md states is outside the guarantee.
test('an unlisted file under src stops guarded packing, and only a script-free direct pack includes it',t=>{
 const root=tempDir('asc-package-src-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source'),destination=path.join(root,'output');fs.mkdirSync(source);fs.mkdirSync(destination);
 fs.copyFileSync('package.json',path.join(source,'package.json'));
 for(const name of [...runtimeInventory(),'scripts/check-package-inventory.mjs']){const target=path.join(source,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(name,target);}
 const npm=process.env.npm_execpath||path.resolve(path.dirname(process.execPath),process.platform==='win32'?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');
 fs.writeFileSync(path.join(source,'src/local-notes.mjs'),'Synthetic unlisted package fixture\n');
 const candidate=spawnSync(process.execPath,[path.resolve('scripts/pack-candidate.mjs'),destination],{cwd:source,encoding:'utf8'});
 assert.equal(candidate.status,1);assert.match(candidate.stderr,/npm pack file inventory mismatch; unexpected: src\/local-notes\.mjs/);
 const ordinary=spawnSync(process.execPath,[npm,'pack','--json','--pack-destination',destination],{cwd:source,encoding:'utf8'});
 assert.notEqual(ordinary.status,0);assert.match(ordinary.stderr,/npm pack file inventory mismatch/);assert.deepEqual(fs.readdirSync(destination),[]);
 const direct=JSON.parse(execFileSync(process.execPath,[npm,'pack','--dry-run','--json','--ignore-scripts'],{cwd:source,encoding:'utf8'}))[0];
 assert(direct.files.some(file=>file.path==='src/local-notes.mjs'));
 // Listing the file in the inventory is the whole change a new src file needs.
 fs.writeFileSync(path.join(source,'src/runtime-files.json'),JSON.stringify([...runtimeInventory(),'src/local-notes.mjs']));
 const listed=JSON.parse(execFileSync(process.execPath,[path.resolve('scripts/pack-candidate.mjs'),destination],{cwd:source,encoding:'utf8'}));
 assert(fs.existsSync(listed.file));
});

test('guarded root and canonical packing reject npm implicit files before creating an artifact',t=>{
 const root=tempDir('asc-package-implicit-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const source=path.join(root,'source'),destination=path.join(root,'output');fs.mkdirSync(source);fs.mkdirSync(destination);
 const manifest=JSON.parse(fs.readFileSync('package.json'));
 for(const name of [...runtimeInventory(),'scripts/check-package-inventory.mjs']){const target=path.join(source,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(name,target);}
 const npm=process.env.npm_execpath||path.resolve(path.dirname(process.execPath),process.platform==='win32'?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');
 const candidateScript=path.resolve('scripts/pack-candidate.mjs');
 // Each name is a separate npm implicit-inclusion rule. The guard reports every unexpected file, so one round with
 // all three still requires each name to be refused, without one npm pack pair per name.
 const implicit=['README.private.md','COPYING.private','LICENSE.private'],bytes=Buffer.from('Synthetic unapproved root document\n');
 for(const name of implicit)fs.writeFileSync(path.join(source,name),bytes);
 const candidate=spawnSync(process.execPath,[candidateScript,destination],{cwd:source,encoding:'utf8'});
 assert.equal(candidate.status,1);assert.match(candidate.stderr,/npm pack file inventory mismatch/);
 for(const name of implicit)assert(candidate.stderr.includes(name),name);
 const ordinary=spawnSync(process.execPath,[npm,'pack','--json','--pack-destination',destination],{cwd:source,encoding:'utf8'});
 assert.notEqual(ordinary.status,0);assert.match(ordinary.stderr,/npm pack file inventory mismatch/);
 for(const name of implicit)assert(ordinary.stderr.includes(name),name);
 assert.deepEqual(fs.readdirSync(destination),[]);
 for(const name of implicit){const target=path.join(source,name);assert.deepEqual(fs.readFileSync(target),bytes);fs.unlinkSync(target);}
 // The same guarded source still packs normally after the unapproved inputs are removed.
 const clean=JSON.parse(execFileSync(process.execPath,[npm,'pack','--json',QUIET,'--pack-destination',destination],{cwd:source,encoding:'utf8'}))[0];
 assert.deepEqual(clean.files.map(file=>file.path).sort(),[...runtimeInventory()].sort());
 assert(fs.existsSync(path.join(destination,clean.filename)));
 // Declarations cannot authorize additional files without changing runtime inventory.
 fs.writeFileSync(path.join(source,'package.json'),JSON.stringify({...manifest,files:[...manifest.files,'scripts/check-package-inventory.mjs']}));
 const mismatch=spawnSync(process.execPath,[candidateScript,destination,'--version=0.5.1-rc.0'],{cwd:source,encoding:'utf8'});
 assert.equal(mismatch.status,1);assert.match(mismatch.stderr,/Package declarations file inventory mismatch/);
 assert.equal(fs.existsSync(path.join(destination,'agent-skill-chain-0.5.1-rc.0.tgz')),false);
});

test('packed Node distribution runs without source checkout, Python or dependencies',t=>{
 const root=tempDir('asc-packed-');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // Use npm's real CLI module, without a shell or lifecycle scripts.
 const npm=process.env.npm_execpath || path.resolve(path.dirname(process.execPath),
   process.platform==='win32' ? 'node_modules/npm/bin/npm-cli.js' : '../lib/node_modules/npm/bin/npm-cli.js');
 const tarballs=JSON.parse(execFileSync(process.execPath,[npm,'pack','--ignore-scripts','--json','--pack-destination',root],{cwd:process.cwd(),encoding:'utf8'}));
 const install=path.join(root,'isolated 日本語 %');fs.mkdirSync(install);
 execFileSync(process.execPath,[npm,'install','--prefix',install,'--ignore-scripts','--no-audit','--no-fund','--offline',path.join(root,tarballs[0].filename)],{stdio:'pipe'});
 const packageRoot=path.join(install,'node_modules/agent-skill-chain');
 assertFoundation(path.join(packageRoot,'skills/project-foundation'));
 assertAdditionalSkills(path.join(packageRoot,'skills'),path.resolve('skills'));
 const cli=path.join(packageRoot,'bin/asc-v05.mjs');
 const help=execFileSync(process.execPath,[cli,'--help'],{encoding:'utf8'});
 assert(help.includes(path.join(packageRoot,'v05/USAGE.md')),'Help must display a decoded native filesystem path');
 const templates=path.join(packageRoot,'v05/templates/specs');
 const guide=fs.readFileSync(path.join(templates,'00_利用案内.md'),'utf8');
 for(const match of guide.matchAll(/\]\(([^)]+)\)/g)){
  const relative=match[1];assert(!path.isAbsolute(relative)&&!relative.split('/').includes('..'));
  const installedTemplate=fs.readFileSync(path.join(templates,relative),'utf8');
  assert.equal(installedTemplate,fs.readFileSync(path.join('v05/templates/specs',relative),'utf8'));
 }

 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({version:'99.0.0'}));
 assert.equal(execFileSync(process.execPath,[cli,'--version'],{cwd:root,encoding:'utf8'}).trim(),JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url))).version);
 for(const args of [[],['--help'],['-h']]){
  const help=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8'});
  assert.equal(help.status,0);assert.equal(help.stderr,'');assert.match(help.stdout,/run-adaptive/);assert.match(help.stdout,/USAGE\.md/);
 }
 const helpDirectory=path.join(root,'help-only');fs.mkdirSync(helpDirectory);
 for(const command of ['start','worktree-create','worktree-verify','project-assets'])for(const flag of ['--help','-h']){
  const result=spawnSync(process.execPath,[cli,command,flag],{cwd:helpDirectory,encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stderr,'');
  assert(result.stdout.includes('asc-v05 '+command+' '));assert(result.stdout.includes(path.join(packageRoot,'v05/USAGE.md')));
  assert(!result.stdout.includes('run-adaptive'),'Command help should not require the full command catalogue');
 }
 assert.deepEqual(fs.readdirSync(helpDirectory),[],'Help must not create project or Git assets');
 const extraHelp=spawnSync(process.execPath,[cli,'--help','ignored'],{cwd:root,encoding:'utf8'});assert.equal(extraHelp.status,1);
 const extraVersion=spawnSync(process.execPath,[cli,'--version','ignored'],{cwd:root,encoding:'utf8'});assert.equal(extraVersion.status,1);
 const result=JSON.parse(execFileSync(process.execPath,[cli,'capabilities'],{cwd:root,encoding:'utf8'}));
 assert(result.commands.includes('review'));assert.equal(result.publishAuthorized,false);assert.equal(result.legacyFallback,false);
 assert.equal(fs.existsSync(path.join(packageRoot,'harness.py')),false);
 const bad=spawnSync(process.execPath,[cli,'run'],{cwd:root,encoding:'utf8'});
 assert.equal(bad.status,1);
 const req=createRequire(path.join(packageRoot,'package.json'));
 assert.equal(Object.keys(req('./package.json').dependencies ?? {}).length,0);
 const malformed=spawnSync(process.execPath,[cli,'approval-verify'],{cwd:root,input:'{"approved":true}',encoding:'utf8'});
 assert.equal(malformed.status,1);
 const ordinary=path.join(root,'ordinary');fs.mkdirSync(ordinary);
 const ordinaryStart=JSON.parse(execFileSync(process.execPath,[cli,'start',ordinary],{encoding:'utf8'}));
 assert.equal(ordinaryStart.gitManaged,false);assert.equal(ordinaryStart.head,null);assert.equal(ordinaryStart.deliveryAuthorized,false);
 // Consumer-owned configuration is discovered by the installed artifact, not source imports.
 fs.mkdirSync(path.join(ordinary,'.agent-skill-chain/project'),{recursive:true});
 const ownerConfig=JSON.stringify({schema:'asc-project-context/v1',rules:[{path:'.agent-skill-chain/project/rules.md',appliesTo:['src/ui']},{path:'missing-api-rule.md',appliesTo:['src/api']}]});
 fs.writeFileSync(path.join(ordinary,'.agent-skill-chain/project/context.json'),ownerConfig);
 fs.writeFileSync(path.join(ordinary,'.agent-skill-chain/project/rules.md'),'Synthetic owner UI contract');
 const selected=JSON.parse(execFileSync(process.execPath,[cli,'start',ordinary,'--path','src/ui/view.ts'],{cwd:root,encoding:'utf8'}));
 assert.equal(selected.context.references.length,1);assert(!JSON.stringify(selected).includes('Synthetic owner UI contract'));
 // #1882: a directory with one trailing slash selects what the slash-free path selects; more slashes stay rejected.
 const startContext=p=>JSON.parse(execFileSync(process.execPath,[cli,'start',ordinary,'--path',p],{cwd:root,encoding:'utf8'})).context;
 assert.deepEqual(startContext('src/ui/'),startContext('src/ui'));assert.deepEqual(startContext('src/ui/').references.map(r=>r.path),['.agent-skill-chain/project/rules.md']);
 for(const p of ['src/ui//','src//ui','/']){const r=spawnSync(process.execPath,[cli,'start',ordinary,'--path',p],{cwd:root,encoding:'utf8'});assert.equal(r.status,1,p);assert.match(r.stderr,/Project context requires project-relative paths/,p);}
 const missingRule=spawnSync(process.execPath,[cli,'start',ordinary,'--path','src/api/server.ts'],{cwd:root,encoding:'utf8'});assert.equal(missingRule.status,1);
 fs.writeFileSync(path.join(ordinary,'missing-api-rule.md'),'Synthetic API contract');
 const ordinaryAssets=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',ordinary,'--apply','--register-skill'],{encoding:'utf8'}));
 assert.equal(fs.readFileSync(path.join(ordinary,'.agent-skill-chain/project/context.json'),'utf8'),ownerConfig);
 assert.equal(ordinaryAssets.applied,true);
 const assertRuntime=relative=>{for(const entry of fs.readdirSync(path.join(packageRoot,relative),{withFileTypes:true})){const name=relative+'/'+entry.name;if(entry.isDirectory())assertRuntime(name);else assert.deepEqual(fs.readFileSync(path.join(ordinary,'.agent-skill-chain/managed-runtime',name)),fs.readFileSync(path.join(packageRoot,name)),name);}};
 assertRuntime('src');assertRuntime('bin');
assert.equal(fs.existsSync(path.join(ordinary,'.git')),false);
 const inventory=JSON.parse(fs.readFileSync(path.join(ordinary,'.agent-skill-chain/distribution.json'))).files;
 for(const name of Object.keys(inventory)){
  const bytes=fs.readFileSync(path.join(ordinary,name),'utf8');assert(!bytes.includes(packageRoot));
  // #2234 stage 2: the asc Host entry ends with the project copy's body unchanged, so links in that body resolve from
  // .agent-skill-chain/skills/asc/; the heading paragraph's own link resolves from the entry.
  const ascEntry=/^\.(agents|claude)\/skills\/asc\/SKILL\.md$/.test(name);let body=bytes.length;
  if(ascEntry){
   const copy=fs.readFileSync(path.join(ordinary,'.agent-skill-chain/skills/asc/SKILL.md'),'utf8'),tail=copy.slice(/^---\n[\s\S]*?\n---\n/.exec(copy)[0].length);
   assert(bytes.endsWith(tail)&&bytes.length>tail.length,name);body=bytes.length-tail.length;
  }
  if(name.endsWith('.md')&&!name.includes('/managed-runtime/'))for(const match of bytes.matchAll(/\]\(([^)]+)\)/g)){
   const link=match[1].split('#')[0];if(!link||/^[a-z]+:/i.test(link))continue;
   const base=match.index>=body?path.join(ordinary,'.agent-skill-chain/skills/asc'):path.dirname(path.join(ordinary,name));
   assert(fs.existsSync(path.resolve(base,link)),`${name}: ${link}`);
  }
 }
 const moved=path.join(root,'moved project');fs.renameSync(ordinary,moved);
 const launcher=path.join(moved,'.agent-skill-chain/bin/asc.mjs');
 const sharedBefore=fs.readFileSync(path.join(moved,'.agent-skill-chain/distribution.json'));
 const portable=spawnSync(process.execPath,[launcher,'start',moved],{cwd:root,encoding:'utf8',env:{...process.env,ASC_CLI:cli}});
 assert.equal(portable.status,0,portable.stderr);assert.equal(JSON.parse(portable.stdout).repo,fs.realpathSync(moved));
 const absent=spawnSync(process.execPath,[launcher,'--version'],{cwd:root,encoding:'utf8',env:{...process.env,ASC_CLI:''}});assert.equal(absent.status,0,absent.stderr);
 const badPackage=path.join(root,'wrong-version');fs.mkdirSync(path.join(badPackage,'bin'),{recursive:true});
 fs.writeFileSync(path.join(badPackage,'package.json'),JSON.stringify({name:'agent-skill-chain',version:'99.0.0'}));
 const badCli=path.join(badPackage,'bin/asc-v05.mjs');fs.writeFileSync(badCli,"throw Error('must not execute')");
 const mismatch=spawnSync(process.execPath,[launcher,'--version'],{encoding:'utf8',env:{...process.env,ASC_CLI:badCli}});assert.equal(mismatch.status,1);assert.match(mismatch.stderr,/version mismatch/);assert.doesNotMatch(mismatch.stderr,/must not execute/);
 const localPrefix=path.join(moved,'.agent-skill-chain');
 const installLocal=()=>execFileSync(process.execPath,[npm,'install','--prefix',localPrefix,'--ignore-scripts','--no-audit','--no-fund','--offline','--no-save','--package-lock=false',path.join(root,tarballs[0].filename)],{stdio:'pipe'});
 installLocal();installLocal(); // reinstall/update using the documented standard prefix
 assert(!fs.existsSync(path.join(localPrefix,'package.json')));assert(!fs.existsSync(path.join(localPrefix,'package-lock.json')));
 const local=spawnSync(process.execPath,[launcher,'--version'],{cwd:root,encoding:'utf8',env:{...process.env,ASC_CLI:''}});assert.equal(local.status,0,local.stderr);
 assert.deepEqual(fs.readFileSync(path.join(moved,'.agent-skill-chain/distribution.json')),sharedBefore);
 execFileSync(process.execPath,[npm,'uninstall','--prefix',localPrefix,'--offline','--ignore-scripts','--no-audit','--no-fund','--no-save','--package-lock=false','agent-skill-chain'],{stdio:'pipe'});
 assert.equal(spawnSync(process.execPath,[launcher,'--version'],{env:{...process.env,ASC_CLI:''}}).status,0);
 assert.deepEqual(fs.readFileSync(path.join(localPrefix,'distribution.json')),sharedBefore);
 installLocal();assert.equal(spawnSync(process.execPath,[launcher,'--version'],{env:{...process.env,ASC_CLI:''}}).status,0);

 const repo=path.join(root,'project');fs.mkdirSync(repo);
 const git=(...a)=>execFileSync('git',a,{cwd:repo,encoding:'utf8',stdio:'pipe'});
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(repo,'file'),'base');git('add','.');git('commit','-qm','base');
 const owner=path.join(root,'owner-request.json');
 fs.writeFileSync(owner,JSON.stringify({repo}));
 const refused=spawnSync(process.execPath,[cli,'run','--snapshot',owner],{encoding:'utf8'});
 assert.equal(refused.status,1);assert.match(refused.stderr,/dedicated Git worktree/);
 fs.writeFileSync(owner,JSON.stringify({repo,workspaceMode:'isolated-clone'}));
 const explicit=spawnSync(process.execPath,[cli,'run','--snapshot',owner],{encoding:'utf8'});
 assert.equal(explicit.status,1);assert.match(explicit.stderr,/Host-pinned Codex|Execution isolation unsupported/);
 const work=path.join(root,'work');git('worktree','add','-b','task',work);
 fs.writeFileSync(owner,JSON.stringify({repo:work}));
 const started=JSON.parse(execFileSync(process.execPath,[cli,'start',work],{encoding:'utf8'}));assert.equal(started.execution,'current-host-worktree');assert.equal(started.providerLaunch,false);assert(fs.existsSync(started.skill));
 const workBase=execFileSync('git',['rev-parse','HEAD'],{cwd:work,encoding:'utf8'}).trim();
 const nativeOwner=path.join(root,'native-owner.json');fs.writeFileSync(nativeOwner,JSON.stringify({intent:'Verify existing project',allowedPaths:['file'],commands:[[process.execPath,'-e',"require('assert').equal(require('fs').readFileSync('file','utf8'),'base')"]]}));
 const checked=JSON.parse(execFileSync(process.execPath,[cli,'worktree-verify',work,workBase,nativeOwner],{encoding:'utf8'}));assert.equal(checked.passed,true);assert.equal(checked.deliveryAuthorized,false);
 const assetWork=path.join(root,'asset-work');git('worktree','add','-b','assets',assetWork);
 const assetPreview=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork],{encoding:'utf8'}));assert.equal(assetPreview.applied,false);assert(assetPreview.changes.length>50);
 for(const name of Object.keys(foundationHashes))assert(assetPreview.changes.some(c=>c.path==='.agent-skill-chain/skills/project-foundation/'+name));
 const assetApply=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork,'--apply'],{encoding:'utf8'}));assert.equal(assetApply.applied,true);
 assert.equal(fs.readFileSync(path.join(assetWork,'.agent-skill-chain/templates/specs/01_要求定義.md'),'utf8'),fs.readFileSync(path.join(templates,'01_要求定義.md'),'utf8'));
 assertFoundation(path.join(assetWork,'.agent-skill-chain/skills/project-foundation'));
 assertAdditionalSkills(path.join(assetWork,'.agent-skill-chain/skills'),path.join(packageRoot,'skills'));
 for(const entry of registrations)assert.equal(fs.existsSync(path.join(assetWork,entry)),false);
 assert.equal(fs.existsSync(path.join(assetWork,'.agents/skills/project-foundation/SKILL.md')),false);
 const projectSkill=fs.readFileSync(path.join(assetWork,'.agent-skill-chain/skills/asc/SKILL.md'),'utf8');assert(!projectSkill.includes(cli));assert(projectSkill.includes('../../bin/asc.mjs'));
 const sharedSkillRoot=path.join(assetWork,'.agent-skill-chain/skills/asc');
 for(const name of ['review.md','coordination.md','post-merge.md','controller.md']){
  const file=path.join(sharedSkillRoot,'references',name),content=fs.readFileSync(file,'utf8');
  assert.equal(content,fs.readFileSync(path.join(packageRoot,'skills/asc/references',name),'utf8'));
  for(const [,link] of content.matchAll(/\]\(([^)]+)\)/g)){
   if(/^https?:\/\//.test(link)){assert(new URL(link).hostname);continue;}
   assert(fs.existsSync(path.resolve(path.dirname(file),link.split('#')[0])),link);
  }
 }
 const registration=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork,'--register-skill','--apply'],{encoding:'utf8'}));assert.equal(registration.applied,true);
 assertFoundationEntry(assetWork);
 assertAdditionalEntries(assetWork);
 const registeredEntry=path.join(assetWork,'.agents/skills/asc/SKILL.md');const registeredText=fs.readFileSync(registeredEntry,'utf8');
 const projectReference=/\]\(([^)]+)\)/.exec(registeredText)[1];assert.equal(fs.realpathSync(path.resolve(path.dirname(registeredEntry),projectReference)),fs.realpathSync(path.join(assetWork,'.agent-skill-chain/skills/asc/SKILL.md')));
 const assetAgain=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork],{encoding:'utf8'}));assert.deepEqual(assetAgain.changes,[]);assert.equal(assetAgain.recordChanged,false);assert.deepEqual(assetAgain.retained,[]);
 const claudeRegistration=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork,'--register-claude-skill','--apply'],{encoding:'utf8'}));assert.equal(claudeRegistration.applied,true);
 const claudeEntries=registrations.map(name=>name.replace('.agents/','.claude/'));
 for(const relative of claudeEntries){
  const file=path.join(assetWork,relative),text=fs.readFileSync(file,'utf8');
  const canonical=path.resolve(path.dirname(file),text.match(/\]\(([^)]+)\)/)[1]);
  assert.equal(canonical,path.join(assetWork,'.agent-skill-chain/skills',relative.split('/')[2],'SKILL.md'));
  assert(fs.existsSync(canonical));assert.match(text,/を読み/);
  if(!relative.endsWith('/asc/SKILL.md'))assert.match(text,/必要なreferences/);
 }
 const bothAgain=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork,'--register-skill','--register-claude-skill','--apply'],{encoding:'utf8'}));assert.deepEqual(bothAgain.changes,[]);assert.equal(bothAgain.recordChanged,false);
 const retainedBoth=JSON.parse(execFileSync(process.execPath,[cli,'project-assets',assetWork],{encoding:'utf8'}));assert.equal(retainedBoth.recordChanged,false);assert.deepEqual(retainedBoth.retained,[]);
 const linked=spawnSync(process.execPath,[cli,'run-goal','--snapshot',owner],{encoding:'utf8'});
 assert.equal(linked.status,1);assert.doesNotMatch(linked.stderr,/dedicated Git worktree/);
 const reviewRefused=spawnSync(process.execPath,[cli,'review','--snapshot',owner],{encoding:'utf8'});assert.equal(reviewRefused.status,1);assert.match(reviewRefused.stderr,/Host-pinned Codex|Execution isolation unsupported/);
 const internalOwner=path.join(work,'request.json');fs.writeFileSync(internalOwner,JSON.stringify({repo:work}));const internalReview=spawnSync(process.execPath,[cli,'review','--snapshot',internalOwner],{encoding:'utf8'});assert.equal(internalReview.status,1);assert.match(internalReview.stderr,/outside candidate/);

 if(process.platform==='linux'&&process.env.ASC_TEST_ISOLATION!=='0'){
  fs.unlinkSync(internalOwner);const base=execFileSync('git',['rev-parse','HEAD'],{cwd:work,encoding:'utf8'}).trim();fs.writeFileSync(path.join(work,'file'),'candidate');execFileSync('git',['add','file'],{cwd:work});execFileSync('git',['commit','-qm','candidate'],{cwd:work});
  fs.writeFileSync(owner,JSON.stringify({repo:work,base,codexExecutable:process.execPath,model:'must-not-launch',contract:{intent:'Owner candidate review',criteria:['must pass'],allowedPaths:['file'],testArgv:['/bin/false'],riskTestArgv:[],requiredChecks:['test'],policyRevision:'fixture',risks:[],unresolved:[],requiresDesign:false,design:''}}));
  const failed=spawnSync(process.execPath,[cli,'review','--snapshot',owner],{encoding:'utf8'});assert.equal(failed.status,1);const diagnostic=JSON.parse(failed.stdout);assert.equal(diagnostic.status,'blocked');assert.deepEqual(diagnostic.calls,[]);assert.equal(diagnostic.controllerEvents.find(e=>e.operation==='verify').results[0].exit,1);assert.match(failed.stderr,/Verification/);
  t.after(()=>fs.rmSync(diagnostic.root,{recursive:true,force:true}));
 }


});

// Read stored entries (name to bytes) from the archive. External tar listings depend on the
// platform and locale (octal escapes, macOS NFD display), which would hide the NFC check.
// Supports the ustar and pax headers that npm pack writes; GNU long names fail instead of being misread.
function tarEntryNames(gzip){return [...tarEntries(gzip).keys()];}
function tarEntries(gzip){
 const bytes=zlib.gunzipSync(gzip),field=(start,end)=>{const raw=bytes.subarray(start,end),nul=raw.indexOf(0);return (nul<0?raw:raw.subarray(0,nul)).toString('utf8');};
 const names=new Map();let offset=0,paxPath=null;
 while(offset+512<=bytes.length&&bytes.subarray(offset,offset+512).some(b=>b!==0)){
  const size=parseInt(field(offset+124,offset+136).trim()||'0',8),type=String.fromCharCode(bytes[offset+156]||48),body=bytes.subarray(offset+512,offset+512+size);
  if(type==='L'||type==='K')throw Error('Unsupported GNU long-name tar entry');
  if(type==='x'){for(const record of body.toString('utf8').split('\n'))if(/^\d+ path=/.test(record))paxPath=record.slice(record.indexOf('=')+1);}
  else if(type!=='g'){const prefix=field(offset+345,offset+500),name=paxPath??(prefix?`${prefix}/${field(offset,offset+100)}`:field(offset,offset+100));assert(!names.has(name),`Duplicate tar entry ${name}`);names.set(name,Buffer.from(body));paxPath=null;}
  offset+=512+Math.ceil(size/512)*512;
 }
 return names;
}

// The 0.5.0 case is also the root release candidate: it stamps only the packed manifest and installs with npm's
// ordinary lifecycle handling, as a consumer would.
for(const version of [null,'0.5.0','0.5.1-rc.0'])test(`canonical ${version??'source-version'} candidate installs both CLI names without enabling legacy commands or publication`,t=>{
 const root=tempDir('asc-canonical-package-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const packArgs=['scripts/pack-candidate.mjs',root,...(version?[`--version=${version}`]:[])];
 const sourceManifest=fs.readFileSync('package.json');
 const output=JSON.parse(execFileSync(process.execPath,packArgs,{encoding:'utf8'}));
 assert.deepEqual(fs.readFileSync('package.json'),sourceManifest,'Packing must not modify the source manifest');
 assert.equal(output.name,'agent-skill-chain');assert.equal(output.publishAuthorized,false);
 const entries=tarEntryNames(fs.readFileSync(output.file));
 const inventory=JSON.parse(fs.readFileSync('src/runtime-files.json'));
 assert(entries.every(name=>name===name.normalize('NFC')));assert.deepEqual(entries.sort(),[...inventory,'release-identity.json'].map(name=>'package/'+name).sort());
 const npm=process.env.npm_execpath||path.resolve(path.dirname(process.execPath),process.platform==='win32'?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');
 const consumer=path.join(root,'consumer');fs.mkdirSync(consumer);
 execFileSync(process.execPath,[npm,'install','--prefix',consumer,'--offline',...(version==='0.5.0'?[]:['--ignore-scripts']),'--no-audit','--no-fund',output.file],{stdio:'pipe'});
 const installed=path.join(consumer,'node_modules/agent-skill-chain'),pkg=JSON.parse(fs.readFileSync(path.join(installed,'package.json')));
 assert.equal(pkg.scripts,undefined);
 // The distributed manifest carries no development-only fields and no ASC development records (#1984).
 assert.equal(pkg.devDependencies,undefined);assert.equal(pkg.qualityContractVersion,undefined);
 for(const name of ['v05/RELEASE_READINESS.json','v05/ARCHITECTURE_DECISION_0001.md','v05/ARCHITECTURE_DECISION_0002.md']){assert(!inventory.includes(name),name);assert(!fs.existsSync(path.join(installed,name)),name);}
 const skillRoot=path.join(installed,'skills/asc'),skill=fs.readFileSync(path.join(skillRoot,'SKILL.md'),'utf8');
 for(const match of skill.matchAll(/\]\(([^)]+)\)/g))assert(fs.existsSync(path.resolve(skillRoot,match[1].split('#')[0])),match[1]);
 assert.equal(path.resolve(skillRoot,'../../bin/asc-v05.mjs'),path.join(installed,'bin/asc-v05.mjs'));
 assert.equal(pkg.version,version??JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url))).version);assert.equal(pkg.private,true);assert.deepEqual(Object.keys(pkg.bin),['agent-skill-chain','asc-v05']);
 for(const [name,entry] of Object.entries(pkg.bin)){
  const link=path.join(consumer,'node_modules/.bin',name);assert(fs.existsSync(link+(process.platform==='win32'?'.cmd':'')));
  const capability=JSON.parse(process.platform==='win32'?execFileSync(process.execPath,[path.join(installed,entry),'capabilities'],{encoding:'utf8'}):execFileSync(link,['capabilities'],{encoding:'utf8'}));assert.equal(capability.publishAuthorized,false);assert.equal(capability.legacyFallback,false);
  const reported=process.platform==='win32'?execFileSync(process.execPath,[path.join(installed,entry),'--version'],{cwd:root,encoding:'utf8'}):execFileSync(link,['--version'],{cwd:root,encoding:'utf8'});assert.equal(reported.trim(),pkg.version);
  const legacy=spawnSync(process.execPath,[path.join(installed,entry),'workflow','advance'],{encoding:'utf8'});assert.equal(legacy.status,1);assert.match(legacy.stderr,/Usage:/);
 }
 const identity=JSON.parse(fs.readFileSync(path.join(installed,'release-identity.json')));assert.equal(identity.status,'unapproved-candidate');assert.equal(identity.published,false);assert.deepEqual(identity.transformedManifests,{});
 const {createHash}=createRequire(import.meta.url)('node:crypto');const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 assert.equal(hash(fs.readFileSync(path.join(installed,'package.json'))),identity.distributionManifestSha256);
 assert.equal(identity.schema,'asc-candidate-identity/v2');assert.equal(identity.sourceManifestSha256,hash(fs.readFileSync('package.json')));assert.equal(Object.hasOwn(identity.sourceFiles,'package.json'),false);
 for(const [name,digest] of Object.entries(identity.sourceFiles))assert.equal(hash(fs.readFileSync(path.join(installed,name))),digest,name);
 assert.throws(()=>execFileSync(process.execPath,packArgs,{stdio:'pipe'}),/Command failed/);
});

test('canonical version override rejects invalid or out-of-line versions before packaging',t=>{
 const root=tempDir('asc-invalid-version-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const version of ['../escape','0.4.9','0.5.01','0.6.0','0.5.0 --publish']){
  const result=spawnSync(process.execPath,['scripts/pack-candidate.mjs',root,`--version=${version}`],{encoding:'utf8'});assert.equal(result.status,1);assert.match(result.stderr,/Usage:/);assert.deepEqual(fs.readdirSync(root),[]);
 }
});

test('repository root package installs only the v0.5 runtime through the canonical CLI',t=>{
 const repository=process.cwd();
 const root=tempDir('asc-root-package-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const npm=process.env.npm_execpath||path.resolve(path.dirname(process.execPath),'../lib/node_modules/npm/bin/npm-cli.js');
 // Normal pack/install: lifecycle scripts must not build the legacy runtime.
 const packed=JSON.parse(execFileSync(process.execPath,[npm,'pack','--json',QUIET,'--pack-destination',root],{cwd:repository,encoding:'utf8'}))[0];
 assert(packed.files.every(f=>f.path==='package.json'||f.path==='README.md'||f.path==='LICENSE'||['v05/','src/','bin/','skills/'].some(prefix=>f.path.startsWith(prefix))||f.path==='migration_inspect.mjs'), 'legacy assets must not be distributed');
 assert(!packed.files.some(f=>/test_|\.agent-skill-chain\/|^dist\//.test(f.path)));
 const consumer=path.join(root,'consumer');fs.mkdirSync(consumer);
 execFileSync(process.execPath,[npm,'install','--prefix',consumer,'--offline','--no-audit','--no-fund',path.join(root,packed.filename)],{stdio:'pipe'});
 const installed=path.join(consumer,'node_modules/agent-skill-chain');const pkg=JSON.parse(fs.readFileSync(path.join(installed,'package.json')));
 assert.equal(pkg.version,JSON.parse(fs.readFileSync('package.json')).version);
 assert.equal(Object.hasOwn(pkg,'agentSkillChain'),false,'legacy quality-contract metadata must not claim v0.5 compatibility');
 // Public development commands must not silently execute the retired Step runtime.
 for(const [name,command] of Object.entries(pkg.scripts)){
  if(name.endsWith(':legacy'))continue;
  if(name==='prepack'){assert.equal(command,'node scripts/check-package-inventory.mjs');continue;}
  assert.doesNotMatch(command,/scripts\/|cucumber|compile|workflow:|audit:/,name);
 }
 for(const name of ['workflow:check','test:unit','test:integration','test:e2e','quality:legacy'])assert.equal(Object.hasOwn(pkg.scripts,name),false,name);
 assert.equal(pkg.scripts.lint,'eslint src bin test v05');
 for(const policyFormat of ['flat','manifest']){
  const roundtrip=JSON.parse(execFileSync(process.execPath,['v05/evaluation/configuration-roundtrip.mjs',installed,policyFormat],{encoding:'utf8'}));
  t.after(()=>fs.rmSync(roundtrip.root,{recursive:true,force:true}));
  assert.equal(roundtrip.status,'passed');
 }
 const project=path.join(root,'legacy-project');fs.mkdirSync(project);
 const git=(...args)=>execFileSync('git',args,{cwd:project,stdio:'pipe'});git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');fs.writeFileSync(path.join(project,'README.md'),'Synthetic migration inspection fixture\n');fs.mkdirSync(path.join(project,'.agent-skill-chain'));fs.writeFileSync(path.join(project,'.agent-skill-chain/project-policy.json'),JSON.stringify({schemaVersion:'agent-skill-chain/project-policy/v0.3.1'}));git('add','README.md','.agent-skill-chain/project-policy.json');git('commit','-qm','baseline');
 const migration=JSON.parse(execFileSync(process.execPath,[path.join(installed,pkg.bin['agent-skill-chain']),'migration-inspect',project],{encoding:'utf8'}));assert.equal(migration.readyToMigrate,false);assert.deepEqual(migration.dirty,[]);assert.deepEqual(migration.blockers,['migration-execution-not-performed']);
 for(const name of ['agent-skill-chain','asc-v05']){
  const cli=path.join(installed,pkg.bin[name]);
  assert.equal(execFileSync(process.execPath,[cli,'--version'],{encoding:'utf8'}).trim(),pkg.version);
  const capabilities=JSON.parse(execFileSync(process.execPath,[cli,'capabilities'],{encoding:'utf8'}));assert.equal(capabilities.legacyFallback,false);
  const old=spawnSync(process.execPath,[cli,'workflow','advance'],{encoding:'utf8'});assert.equal(old.status,1);
 }
 const skill=path.join(installed,'skills/asc/SKILL.md');assert(fs.existsSync(skill));assert(fs.existsSync(path.resolve(path.dirname(skill),'../../bin/asc-v05.mjs')));
});

test('distributed text carries no development records, and an injected record is reported',async()=>{
 const {findDevelopmentText,distributedText}=await import('../scripts/check-distribution-text.mjs');
 assert.deepEqual(findDevelopmentText(distributedText('.')),[],'distributed documents, Skills and templates must not carry development history or records');
 // Each line must be reported for the expected reason.
 const injected=[
  ['規則（#1781の評価）','Issue or PR number'],['PR#1994で直した','Issue or PR number'],['Issue 1984 の結論','Issue or PR number'],
  ['https://github.com/o/r/issues/1984','Issue or PR number'],['https://github.com/o/r/pull/1994/files','Issue or PR number'],
  ['詳細は受入記録を見る','acceptance record'],['v05/RELEASE_READINESS.json','acceptance record'],
  ['NODE_PACKAGE_EVIDENCE.json','private evaluation record'],['V05_COMPLEXITY_ACCEPTANCE.md','private evaluation record'],
  ['評価リポジトリにある','private evaluation record'],['IMPORT_PROVENANCE.json','private evaluation record'],
  ['docs/evidence/README.md','repository-only path'],['[ADR](ARCHITECTURE_DECISION_0002.md)','repository-only path'],
  ['.github/trusted-quality-proposals.json','repository-only path'],['node v05/report_workflow.mjs','repository-only path'],
 ];
 for(const [text,marker] of injected)assert.deepEqual(findDevelopmentText([['x.md',text]]).map(f=>f.marker),[marker],text);
 // Ordinary text is not reported: anchors to headings, colours and code are left alone.
 assert.deepEqual(findDevelopmentText([['a.md','[手順](USAGE.md#配布資産を撤去する) [節](#123) 色 #000 #333 #1a2b3c、値 #12'],['src/a.mjs','// #1984']]),[]);
});

test('CLI output a user\'s Agent reads carries no development records',async()=>{
 const {findDevelopmentText}=await import('../scripts/check-distribution-text.mjs');
 const outputs=[['--help'],['capabilities']].map(args=>[args.join(' ')+'.txt',spawnSync(process.execPath,['bin/asc-v05.mjs',...args],{encoding:'utf8'}).stdout]);
 for(const [name,text] of outputs)assert.ok(text.length>0,name);
 assert.deepEqual(findDevelopmentText(outputs),[]);
});
