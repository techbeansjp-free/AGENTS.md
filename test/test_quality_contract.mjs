import {tempDir} from './helpers/temp-dir.mjs';
/** Exercise the trusted checker against inert temporary configuration copies. */
import {test} from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
const source=fileURLToPath(new URL('../',import.meta.url)),checker=path.join(source,'scripts/check_project_quality.ts');
function fixture(t){
 const root=tempDir('asc-quality-contract-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const base=path.join(root,'base'),candidate=path.join(root,'candidate');
 const declaration=fs.readFileSync(checker,'utf8').match(/const V05_PROTECTED_FILES = \[([\s\S]*?)\] as const;/);assert.ok(declaration);
 const names=[...declaration[1].matchAll(/"([^"\n]+)"/g)].map(m=>m[1]);names.push('.github/trusted-quality-proposals.json','src/runtime-files.json','src/project-assets.mjs');
 for(const name of names){const dest=path.join(base,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(source,name),dest);}
 const reset=()=>{fs.rmSync(candidate,{recursive:true,force:true});fs.cpSync(base,candidate,{recursive:true});};reset();
 const check=(expected,pattern)=>{
  const p=spawnSync(process.execPath,['--import','tsx',checker,`--root=${candidate}`,`--trusted-root=${base}`],{cwd:source,encoding:'utf8'});
  assert.equal(p.error,undefined);assert.equal(p.status,expected?0:1,p.stdout+p.stderr);if(!p.stdout.trim()){assert.equal(expected,false);assert.match(p.stderr,/Error/);return;}const result=JSON.parse(p.stdout);assert.equal(result.valid,expected);if(pattern)assert.match(result.errors.join('\n'),pattern);return result;
 };
 const editPackage=fn=>{const file=path.join(candidate,'package.json'),data=JSON.parse(fs.readFileSync(file));fn(data);fs.writeFileSync(file,JSON.stringify(data));};
 return {root,base,candidate,reset,check,editPackage};
}
test('current v0.5 contract rejects candidate self-relaxation and retired configuration',t=>{
 const f=fixture(t);f.check(true);
 f.editPackage(p=>{p.scripts.test='node -e "process.exit(0)"';});f.check(false);f.reset();
 const marker=path.join(f.root,'executed');fs.writeFileSync(path.join(f.candidate,'scripts/check_project_quality.ts'),`import {createHash} from 'node:crypto';import fs from 'node:fs';fs.writeFileSync(${JSON.stringify(marker)},'ran');`);
 f.check(false);assert.equal(fs.existsSync(marker),false,'candidate checker must never execute');f.reset();
 fs.writeFileSync(path.join(f.candidate,'cucumber.mjs'),'export default {};');f.check(false,/retired/);f.reset();
 f.editPackage(p=>{p.version='0.4.99';});f.check(false,/legacy/);
});
test('retirement comparison rejects omitted and forgotten runtime retirement paths while allowing deliberate retirement and additions',t=>{
 const f=fixture(t),manifest=path.join(f.candidate,'src/runtime-files.json'),assets=path.join(f.candidate,'src/project-assets.mjs');
 const removed='skills/execution-recovery/SKILL.md',runtime=`.agent-skill-chain/managed-runtime/${removed}`;
 const inventory=JSON.parse(fs.readFileSync(manifest));
 fs.writeFileSync(manifest,JSON.stringify(inventory.filter(name=>name!==removed)));
 f.check(false,/廃止pathが退役一覧にありません: skills\/execution-recovery\/SKILL.md/);
 const original=fs.readFileSync(assets,'utf8');
 fs.writeFileSync(assets,original.replace('const retiredAssetPaths=Object.freeze([','const retiredAssetPaths=Object.freeze(['+JSON.stringify(runtime)+','));
 f.check(true);
 f.reset();
 const known='.agent-skill-chain/managed-runtime/src/merge-guard.mjs'; // Re-introduction does not erase prior retirement history.
 fs.writeFileSync(assets,original.replace(`'${known}',`,''));
 f.check(false,/既知の退役pathが退役一覧から削除/);
 f.reset();
 fs.writeFileSync(manifest,JSON.stringify([...inventory,'src/additional-fixture.mjs']));
 f.check(true);
});

test('retirement comparison resolves registered Hook keys and their IDs without running candidate code',t=>{
 const f=fixture(t),assets=path.join(f.candidate,'src/project-assets.mjs'),original=fs.readFileSync(assets,'utf8');
 const edit=(before,after)=>{assert(original.includes(before));fs.writeFileSync(assets,original.replace(before,after));};
 edit('editHook:Object.freeze({id:editHookId','renamedEditHook:Object.freeze({id:editHookId');
 f.check(false,/Hook登録keyまたはID.*Claude:editHook/);
 f.reset();
 edit("const editHookId='claude-settings'","const editHookId='changed-id' /* claude-settings */");
 f.check(false,/Hook登録keyまたはID.*Claude:editHook/);
 f.reset();
 fs.writeFileSync(assets,original.replace("codexEditHook:Object.freeze({","renamedCodexEditHook:Object.freeze({").replace("id:'codexEditHook',name:","id:'renamedCodexEditHook',name:"));
 f.check(false,/Hook登録keyまたはID.*Codex:codexEditHook/);
 f.reset();
 edit("id:'codexEditHook',name:","id:'wrong-id',name:");
 f.check(false,/退役定義を静的に確認できません/);
 f.reset();
 const sentinel=path.join(f.root,'candidate-executed');
 fs.writeFileSync(assets,original.replace('editHook:Object.freeze({id:editHookId', '"editHook": Object.freeze({ id: editHookId')+`\nimport {writeFileSync as sentinelWrite} from 'node:fs';sentinelWrite(${JSON.stringify(sentinel)},'ran');\n`);
 f.check(true);
 assert.equal(fs.existsSync(sentinel),false);
 f.reset();
 edit('const retiredAssetPaths=Object.freeze([','const retiredAssetPaths=Object.freeze([...[],' );
 f.check(false,/退役定義を静的に確認できません/);
 f.reset();
 fs.unlinkSync(assets);f.check(false,/退役定義を静的に確認できません/);
});

test('retirement comparison requires immutable registration declarations',t=>{
 const f=fixture(t),assets=path.join(f.candidate,'src/project-assets.mjs'),original=fs.readFileSync(assets,'utf8');
 const declarations=['retiredAssetPaths','SETTINGS_HOOKS','CODEX_SETTINGS_HOOKS','ALL_SETTINGS_HOOKS'];
 for(const name of declarations){
  const marker=`const ${name}=Object.freeze(`;
  assert(original.includes(marker));
  fs.writeFileSync(assets,original.replace(marker,`const ${name}=Object(`));
  f.check(false,/退役定義を静的に確認できません/);f.reset();
 }
 for(const name of ['editHook','codexEditHook']){
  const marker=` ${name}:Object.freeze(`;
  assert(original.includes(marker));
  fs.writeFileSync(assets,original.replace(marker,` ${name}:Object(`));
  f.check(false,/退役定義を静的に確認できません/);f.reset();
 }
 fs.writeFileSync(assets,original.replace('...SETTINGS_HOOKS,...CODEX_SETTINGS_HOOKS','...CODEX_SETTINGS_HOOKS'));
 f.check(false,/退役定義を静的に確認できません/);
});

test('current checker rejects missing base and malformed proposal registry',t=>{
 const f=fixture(t),p=spawnSync(process.execPath,['--import','tsx',checker,`--root=${f.candidate}`],{cwd:source,encoding:'utf8'});
 assert.equal(p.status,1);assert.match(p.stdout,/trusted base/);
 fs.writeFileSync(path.join(f.candidate,'.github/trusted-quality-proposals.json'),'{}');f.check(false);
});

test('maintenance requires a proposal registered in base before activating exact bytes',t=>{
 const f=fixture(t),name='scripts/check_project_quality.ts',old=fs.readFileSync(path.join(f.base,name)),after=Buffer.concat([old,Buffer.from('\n// synthetic maintenance\n')]);
 const hash=v=>createHash('sha256').update(v).digest('hex'),metadata=JSON.parse(fs.readFileSync(path.join(f.base,'package.json'))),version=metadata.qualityContractVersion;
 const registryPath='.github/trusted-quality-proposals.json',registry=JSON.parse(fs.readFileSync(path.join(f.base,registryPath)));
 registry.proposals.push({proposalId:'TQP-AUDIT-TEST',status:'staged',fromVersion:version,toVersion:version+1,owner:'synthetic owner',rationale:'Test base registration',rollback:'Register reverse bytes',targets:[{kind:'file',name,beforeSha256:hash(old),afterSha256:hash(after)},{kind:'packageField',name:'agentSkillChain.qualityContractVersion',beforeSha256:hash(String(version)),afterSha256:hash(String(version+1))}]});
 fs.writeFileSync(path.join(f.candidate,registryPath),JSON.stringify(registry));f.check(true);
 fs.writeFileSync(path.join(f.candidate,name),after);f.editPackage(p=>{p.qualityContractVersion=version+1;});f.check(false);
 fs.writeFileSync(path.join(f.base,registryPath),JSON.stringify(registry));f.check(true);
 fs.appendFileSync(path.join(f.candidate,name),'// unapproved extra change\n');f.check(false);
});
// #2554: a new package.json script (such as npm run rule-graph) is a protected change. It is rejected without a proposal registered in
// base, and registering the proposal in the same PR that adds the script is rejected too, so it takes two PRs.
test('a new package.json script needs a proposal registered in base by an earlier PR',t=>{
 const f=fixture(t),hash=v=>createHash('sha256').update(v).digest('hex'),file=path.join(f.candidate,'package.json');
 // The checker hashes package.json as stable JSON without version and qualityContractVersion (protectedFileContent).
 const stable=v=>Array.isArray(v)?`[${v.map(stable).join(',')}]`:v&&typeof v==='object'?`{${Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>`${JSON.stringify(k)}:${stable(x)}`).join(',')}}`:JSON.stringify(v)??'null';
 const manifest=bytes=>{const v=JSON.parse(bytes);delete v.version;delete v.qualityContractVersion;return stable(v);};
 const old=manifest(fs.readFileSync(file)),version=JSON.parse(fs.readFileSync(file)).qualityContractVersion;
 // A synthetic script that no real proposal registers, so the first rejection does not depend on the real registry.
 f.editPackage(p=>{assert.equal(p.scripts['synthetic-unregistered'],undefined);p.scripts['synthetic-unregistered']='node scripts/synthetic-unregistered.mjs';p.qualityContractVersion=version+1;});const after=manifest(fs.readFileSync(file));
 f.check(false,/事前登録済み/);
 const registryPath='.github/trusted-quality-proposals.json',registry=JSON.parse(fs.readFileSync(path.join(f.base,registryPath)));
 registry.proposals.push({proposalId:'TQP-SYNTHETIC-SCRIPT-TEST',status:'staged',fromVersion:version,toVersion:version+1,owner:'synthetic owner',rationale:'Synthetic proposal for a new script',rollback:'Register reverse bytes',targets:[{kind:'file',name:'package.json',beforeSha256:hash(old),afterSha256:hash(after)},{kind:'packageField',name:'agentSkillChain.qualityContractVersion',beforeSha256:hash(String(version)),afterSha256:hash(String(version+1))}]});
 fs.writeFileSync(path.join(f.candidate,registryPath),JSON.stringify(registry));f.check(false,/同時登録できません/);
 fs.writeFileSync(path.join(f.base,registryPath),JSON.stringify(registry));f.check(true);
});

test('protected helpers, CI files and indirect or missing configuration cannot bypass the checker',t=>{
 const f=fixture(t);
 for(const name of ['scripts/quality-support/lib/security.ts','.github/workflows/ci.yml','.github/workflows/trusted-quality.yml']){
  fs.appendFileSync(path.join(f.candidate,name),'\n# unauthorized change\n');f.check(false);f.reset();
 }
 fs.unlinkSync(path.join(f.candidate,'eslint.config.mjs'));f.check(false);f.reset();
 fs.rmSync(path.join(f.candidate,'.github'),{recursive:true});fs.symlinkSync(path.join(f.base,'.github'),path.join(f.candidate,'.github'),process.platform==='win32'?'junction':'dir');f.check(false);
});
// #2459: the macOS Host protocol check left the protected ci.yml for native-verification.yml (#2450), so that file is protected too.
test('a candidate that drops the macOS Host protocol check from native-verification.yml is rejected without a registered proposal',t=>{
 const f=fixture(t),file=path.join(f.candidate,'.github/workflows/native-verification.yml'),text=fs.readFileSync(file,'utf8');
 const dropped=text.replace(/^ {6}- name: "Host protocol: [^\n]*\n(?: {8}[^\n]*\n)+/gmu,'');
 assert.match(text,/- name: "Host protocol: /);assert.doesNotMatch(dropped,/- name: "Host protocol: /);
 // f.check returns nothing when the checker throws; require a JSON rejection that names the missing registration.
 fs.writeFileSync(file,dropped);const result=f.check(false,/事前登録済み/);assert.ok(result,'the checker must reject with a result, not throw');
});
// #2469: a registered proposal stays in the registry for good, so a target later dropped from protection (a registered
// rollback) is still named there. Only new proposals must target what is protected now; the removal itself needs registration.
test('registered proposals may name targets no longer protected, while new proposals and unregistered removals are rejected',t=>{
 const f=fixture(t),hash=v=>createHash('sha256').update(v).digest('hex'),registryPath='.github/trusted-quality-proposals.json';
 const version=JSON.parse(fs.readFileSync(path.join(f.base,'package.json'))).qualityContractVersion;assert.ok(Number.isInteger(version));
 const registry=JSON.parse(fs.readFileSync(path.join(f.base,registryPath)));
 const proposal=(proposalId,from,targets)=>({proposalId,status:'staged',fromVersion:from,toVersion:from+1,owner:'synthetic owner',rationale:'Synthetic proposal for #2469',rollback:'Register reverse bytes',targets:[...targets,{kind:'packageField',name:'agentSkillChain.qualityContractVersion',beforeSha256:hash(String(from)),afterSha256:hash(String(from+1))}]});
 const write=(side,value)=>fs.writeFileSync(path.join(side,registryPath),JSON.stringify(value));
 // Given a historical proposal (in base and candidate) whose file and package field are no longer protected.
 const historical={...registry,proposals:[...registry.proposals,proposal('TQP-RETIRED-TARGET-TEST',1,[{kind:'file',name:'scripts/retired-protected.ts',beforeSha256:hash('a'),afterSha256:hash('b')},{kind:'packageField',name:'retiredField',beforeSha256:hash('a'),afterSha256:hash('b')}])]};
 write(f.base,historical);write(f.candidate,historical);
 // Then the checker accepts it with a result instead of throwing.
 assert.ok(f.check(true),'the checker must return a result, not throw');
 // When a new proposal names an unprotected file, it is rejected with a result.
 const unprotected=hash(fs.readFileSync(path.join(f.base,'src/project-assets.mjs')));
 write(f.candidate,{...historical,proposals:[...historical.proposals,proposal('TQP-UNPROTECTED-TARGET-TEST',version,[{kind:'file',name:'src/project-assets.mjs',beforeSha256:unprotected,afterSha256:hash('b')}])]});
 assert.ok(f.check(false,/TQP-UNPROTECTED-TARGET-TEST\.file:src\/project-assets\.mjsは現在の保護対象ではありません/));write(f.candidate,historical);
 // When a candidate drops a file from protection without a registered proposal, it is rejected (guard, unchanged by #2469).
 const checkerFile=path.join(f.candidate,'scripts/check_project_quality.ts'),text=fs.readFileSync(checkerFile,'utf8');
 const dropped=text.replace('  "scripts/quality-support/lib/version.ts",\n','');assert.notEqual(dropped,text);
 fs.writeFileSync(checkerFile,dropped);assert.ok(f.check(false,/事前登録済み/));
 // A malformed historical target name still fails closed.
 f.reset();const malformed=structuredClone(historical);malformed.proposals.at(-1).targets[0].name='../outside.ts';write(f.base,malformed);write(f.candidate,malformed);f.check(false);
});
test('strict JSON parser preserves special keys and rejects duplicate authority keys',()=>{
 const script=`import assert from 'node:assert/strict';import {parseJsonStrict,stableJson} from './scripts/quality-support/lib/security.ts';
 for(const text of ['{"__proto__":{"polluted":true}}','{"__proto__":null}','{"constructor":1,"prototype":2}']){const parsed=parseJsonStrict(text);assert.deepEqual(parsed,JSON.parse(text));assert.equal(Object.getPrototypeOf(parsed),Object.prototype);assert.deepEqual(JSON.parse(stableJson(parsed)),JSON.parse(text));}
 assert.throws(()=>parseJsonStrict('{"__proto__":1,"__proto__":2}'),/重複/);`;
 const p=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',script],{cwd:source,encoding:'utf8'});assert.equal(p.error,undefined);assert.equal(p.status,0,p.stdout+p.stderr);
});
