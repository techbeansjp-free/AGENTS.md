// #2843: which part of a change is exactly what project-assets writes for a checked official release.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,makeProject,makeRelease,update,REPO_ROOT} from './helpers/distribution-fixture.mjs';
import {distributionMatch,compareVersions,checkedRelease,replayOptions,pathSetSha256,riskDistribution} from '../src/distribution-match.mjs';

const dir=tempDir('asc-dm-');
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const usage=fs.readFileSync(path.join(REPO_ROOT,'v05/USAGE.md'),'utf8');
// The newer release changes a distributed document, so the update has content changes and not only the version files.
const newer={extra:{'v05/USAGE.md':`${usage}\n<!-- 0.5.2 -->\n`}};
const project=makeProject('0.5.1',dir);
const release=makeRelease('0.5.2',dir,newer);
let cases=0;
/** A branch from the base with the update to `to` and `change` committed; the judgement of its change. */
function judge({to='0.5.2',change,fetch=()=>release,version=to,from=project.base}={}){
 git(project.wt,'checkout','-q','-B',`case-${++cases}`,from);
 const head=update(project,to,dir,{options:to==='0.5.2'?newer:{},change});
 return distributionMatch({cwd:project.wt,mergeBase:from,head,fetch,version});
}
const MANAGED_USAGE='.agent-skill-chain/managed-runtime/v05/USAGE.md';

test('a change that is only the update of the distributed assets is distribution-only',()=>{
 const m=judge();
 assert.equal(m.kind,'distribution-only',m.reason);
 assert.deepEqual(m.residual,[]);
 for(const file of ['.agent-skill-chain/runtime.json','.agent-skill-chain/distribution.json',MANAGED_USAGE])assert.ok(m.excluded.includes(file),file);
 assert.equal(m.excludedSha256,pathSetSha256(m.excluded));
 assert.equal(m.release.tag,'v0.5.2');
});
test('a mixed change leaves the project\'s own changes (code, docs, light-path.json, CLAUDE.md additions) for review',()=>{
 const m=judge({change:wt=>{
  fs.writeFileSync(path.join(wt,'src.js'),'export const x=1;\n');
  fs.writeFileSync(path.join(wt,'.agent-skill-chain/light-path.json'),'{"enabled":false}\n');
  fs.appendFileSync(path.join(wt,'CLAUDE.md'),'\nproject rule\n');
 }});
 assert.equal(m.kind,'mixed',m.reason);
 assert.deepEqual(m.residual,['.agent-skill-chain/light-path.json','CLAUDE.md','src.js']);
 assert.ok(m.excluded.includes(MANAGED_USAGE));
});
// Criterion 3 of #2843: none of these is excluded from review.
test('a submodule changed with the update is reviewed whatever diff.ignoreSubmodules the repository sets',()=>{
 git(project.wt,'config','diff.ignoreSubmodules','all');
 try{
  // An empty directory keeps the gitlink through the fixture's `git add -A` (a missing one would be staged as deleted).
  const m=judge({change:wt=>{fs.mkdirSync(path.join(wt,'vendor/lib'),{recursive:true});git(wt,'update-index','--add','--cacheinfo',`160000,${'1'.repeat(40)},vendor/lib`);}});
  assert.equal(m.kind,'mixed',m.reason);assert.deepEqual(m.residual,['vendor/lib']);
 }finally{git(project.wt,'config','--unset','diff.ignoreSubmodules');}
});
test('a distributed file changed by one byte is reviewed, not excluded',()=>{
 const m=judge({change:wt=>fs.appendFileSync(path.join(wt,MANAGED_USAGE),'x')});
 assert.equal(m.kind,'mixed',m.reason);assert.deepEqual(m.residual,[MANAGED_USAGE]);assert.ok(!m.excluded.includes(MANAGED_USAGE));
});
test('a file the release does not have is reviewed, even under the distributed directory',()=>{
 const extra='.agent-skill-chain/managed-runtime/src/extra.mjs';
 const m=judge({change:wt=>{fs.mkdirSync(path.dirname(path.join(wt,extra)),{recursive:true});fs.writeFileSync(path.join(wt,extra),'1\n');}});
 assert.equal(m.kind,'mixed',m.reason);assert.deepEqual(m.residual,[extra]);
});
test('a change of the release the HEAD lacks cancels the exclusion as a whole',()=>{
 const m=judge({change:wt=>git(wt,'checkout',project.base,'--',MANAGED_USAGE)});
 assert.equal(m.kind,'none');assert.match(m.reason,/lacks a change of the release/);assert.deepEqual(m.excluded,[]);
});
test('a mode change of a distributed file is reviewed',()=>{
 const m=judge({change:wt=>fs.chmodSync(path.join(wt,MANAGED_USAGE),0o755)});
 assert.equal(m.kind,'mixed',m.reason);assert.deepEqual(m.residual,[MANAGED_USAGE]);
});
test('a forged distribution.json is reviewed (the record is compared with the replay, not believed)',()=>{
 const record='.agent-skill-chain/distribution.json';
 const m=judge({change:wt=>{const r=JSON.parse(fs.readFileSync(path.join(wt,record),'utf8'));r.files['.agent-skill-chain/extra']='0'.repeat(64);fs.writeFileSync(path.join(wt,record),JSON.stringify(r,null,2)+'\n');}});
 assert.notEqual(m.kind,'distribution-only');assert.ok(m.residual.includes(record)||m.kind==='none');assert.ok(!m.excluded.includes(record));
});
test('a runtime.json that names another release than the assets gives no exclusion',()=>{
 // The assets are 0.5.2's, the version file says 0.5.3: the 0.5.3 release replays to other bytes.
 const other=makeRelease('0.5.3',dir);
 const m=judge({change:wt=>fs.writeFileSync(path.join(wt,'.agent-skill-chain/runtime.json'),JSON.stringify({schema:'asc-runtime/v1',version:'0.5.3'},null,2)+'\n'),fetch:()=>other,version:'0.5.3'});
 assert.notEqual(m.kind,'distribution-only');assert.ok(!m.excluded.includes(MANAGED_USAGE),m.reason);
});
test('a checksum that does not match gives no exclusion (fail closed)',()=>{
 const m=judge({fetch:()=>({tarball:release.tarball,sums:`${'0'.repeat(64)}  agent-skill-chain-0.5.2.tgz\n`})});
 assert.equal(m.kind,'none');assert.match(m.reason,/checksum mismatch/);
});
test('a release that cannot be fetched gives no exclusion (fail closed)',()=>{
 const m=judge({fetch:()=>{throw Error('offline');}});
 assert.equal(m.kind,'none');assert.match(m.reason,/cannot be used: offline/);
});
test('a downgrade is not treated as a distribution update',()=>{
 git(project.wt,'checkout','-q','-B',`case-${++cases}`,project.base);
 const newerBase=update(project,'0.5.2',dir,{options:newer});
 const m=judge({to:'0.5.1',from:newerBase,fetch:()=>makeRelease('0.5.1',dir),version:'0.5.1'});
 assert.equal(m.kind,'none');assert.match(m.reason,/downgrade/);
});
test('a CLI of another version than the target does not judge (its project-assets writes other bytes)',()=>{
 const m=judge({version:'0.5.9'});
 assert.equal(m.kind,'none');assert.match(m.reason,/running ASC CLI is 0\.5\.9, not 0\.5\.2/);
});
test('a version that cannot be identified gives no exclusion',()=>{
 const m=judge({change:wt=>fs.writeFileSync(path.join(wt,'.agent-skill-chain/runtime.json'),'{}\n')});
 assert.equal(m.kind,'none');assert.match(m.reason,/cannot be identified/);
});
test('riskDistribution reads nothing of a release for a change that keeps the version',()=>{
 git(project.wt,'checkout','-q','-B',`case-${++cases}`,project.base);
 fs.writeFileSync(path.join(project.wt,'a.md'),'a\n');git(project.wt,'add','-A');git(project.wt,'commit','-qm','doc');
 let fetched=0;
 assert.equal(riskDistribution(project.wt,project.base,git(project.wt,'rev-parse','HEAD'),{fetch:()=>{fetched++;return release;}}),null);
 assert.equal(fetched,0);
});
test('compareVersions orders release versions and refuses other forms',()=>{
 assert.ok(compareVersions('0.5.655','0.5.557')>0);assert.ok(compareVersions('0.5.9','0.5.10')<0);assert.equal(compareVersions('0.5.1','0.5.1'),0);
 for(const bad of ['0.5','v0.5.1','0.5.1-rc.1','',null])assert.equal(compareVersions(bad,'0.5.1'),null);
});
test('checkedRelease takes a tarball only when SHA256SUMS lists its name once with its hash, and the package names the version',()=>{
 const listedTwice={tarball:release.tarball,sums:release.sums+release.sums};
 assert.throws(()=>checkedRelease('0.5.2',{fetch:()=>listedTwice}),/exactly once/);
 assert.throws(()=>checkedRelease('0.5.3',{fetch:()=>({tarball:release.tarball,sums:release.sums.replace('0.5.2','0.5.3')})}),/not agent-skill-chain@0\.5\.3/);
 // SHA256SUMS is read from the release every time; a cached tarball saves only the tarball's download.
 const cache=tempDir('asc-dm-cache-',dir),calls=[];const fetch=(v,o={})=>{calls.push(o.sumsOnly?'sums':'all');return o.sumsOnly?{sums:release.sums}:release;};
 checkedRelease('0.5.2',{fetch,cacheDir:cache}).cleanup();checkedRelease('0.5.2',{fetch,cacheDir:cache}).cleanup();
 assert.deepEqual(calls,['all','sums']);
 // A cached tarball that does not match the fetched SHA256SUMS is fetched again.
 fs.appendFileSync(path.join(cache,'0.5.2','agent-skill-chain-0.5.2.tgz'),'x');
 checkedRelease('0.5.2',{fetch,cacheDir:cache}).cleanup();assert.deepEqual(calls,['all','sums','sums','all']);
 // With a cached tarball, a release that cannot be read still fails (fail closed).
 assert.throws(()=>checkedRelease('0.5.2',{fetch:()=>{throw Error('offline');},cacheDir:cache}),/offline/);
});
test('replayOptions repeats the choices the HEAD record adds, and nothing else',()=>{
 assert.deepEqual(replayOptions({registeredHosts:['.claude']},{registeredHosts:['.claude','.agents'],editHook:{state:'declined'},notifyHook:{state:'adopted',path:'x',created:true},readTrigger:{adopted:[],declined:true}}),{registerSkill:true,noEditHook:true,notifyHook:true,noReadTrigger:true});
 assert.deepEqual(replayOptions({registeredHosts:['.claude'],editHook:{state:'declined'}},{registeredHosts:['.claude'],editHook:{state:'declined'}}),{});
});
test('the review diff leaves the matched paths out of its text, names them, and still covers every changed path',async()=>{
 const {reviewDiff,sessionOptions}=await import('../src/host-session.mjs');
 const m=judge({change:wt=>fs.writeFileSync(path.join(wt,'src.js'),'export const x=1;\n')});
 assert.equal(m.kind,'mixed',m.reason);
 const head=git(project.wt,'rev-parse','HEAD'),record={from:m.from,to:m.to,release:m.release,mergeBase:m.mergeBase,excluded:m.excluded.length,excludedSha256:m.excludedSha256,excludedPathList:m.excluded};
 const whole=reviewDiff({targetDirectory:project.wt,targetHead:head,base:project.base});
 const left=reviewDiff({targetDirectory:project.wt,targetHead:head,base:project.base,distribution:record});
 assert.match(whole.text,/diff --git a\/\.agent-skill-chain\/managed-runtime\/v05\/USAGE\.md/);
 assert.doesNotMatch(left.text,/diff --git a\/\.agent-skill-chain\/managed-runtime\/v05\/USAGE\.md/);
 assert.match(left.text,/diff --git a\/src\.js/);
 assert.match(left.text,/### matched the official release 0\.5\.2 \(v0\.5\.2, tarball sha256 [0-9a-f]{64}\), not shown: \d+ committed path/);
 assert.ok(left.text.includes(JSON.stringify(MANAGED_USAGE)));
 assert.deepEqual(left.record.coveredPathList,whole.record.coveredPathList);
 assert.equal(left.record.changedPathsSha256,whole.record.changedPathsSha256);
 assert.deepEqual(left.record.distribution,record);
 assert.ok(left.record.bytes<whole.record.bytes);
 // The same record gives the same text again (the completion check of host-session).
 assert.equal(reviewDiff({targetDirectory:project.wt,targetHead:head,base:project.base,distribution:left.record.distribution}).record.sha256,left.record.sha256);
 assert.throws(()=>sessionOptions(['claude',project.wt,'--name','n','--prompt-file','p','--distribution']),/--distribution is for a first review/);
 assert.throws(()=>sessionOptions(['claude',project.wt,'--name','n','--prompt-file','p','--diff-base','main','--diff-path','a','--distribution']),/--distribution is for a first review/);
 assert.throws(()=>sessionOptions(['claude',project.wt,'--name','n','--prompt-file','p','--diff-base','main','--distribution','--distribution']),/duplicate/);
 assert.equal(sessionOptions(['claude',project.wt,'--name','n','--prompt-file','p','--diff-base','main','--distribution']).distribution,true);
});
