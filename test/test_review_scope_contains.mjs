import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {loadReviewStatus,parseVerdict,sha256} from '../src/review-evidence.mjs';
import {reviewScopeContains,recordReview,readLedger,removeSuperseded,recordLegacyResolution,ledgerResolved,legacyResolved} from '../src/review-ledger.mjs';

function fixture(t){
 const root=tempDir('asc-review-coverage-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-q','-b','feature');git('config','user.email','t@example.com');git('config','user.name','t');
 const commit=name=>{git('commit','--allow-empty','-qm',name);return git('rev-parse','HEAD');};
 const broadBase=commit('broad base'),oldBase=commit('old base'),oldHead=commit('old review'),initialHead=commit('broad review'),laterHead=commit('fixed'),future=commit('later work');
 git('switch','-qc','diverged',oldBase);const other=commit('diverged');git('switch','-q','feature');
 const common=path.join(repo,'.git');let id=0;
 const write=(head,base,{directory=repo,gitDir=common,branch='feature',detachedBranches,tracked=0,untracked=0,kind='initial',round=0,previous=[],carried,paths=[],covered=[],medium=1,changedPaths=covered.length,changedPathsSha256=sha256(covered.join('\0'))}={})=>{
  const dir=path.join(root,`evidence-${++id}`);fs.mkdirSync(dir);
  const result=`ASC-REVIEW high=0 medium=${medium} low=0\n`;
  const status={schema:'asc-host-session/v1',status:'completed',outputDir:dir,targetDirectory:directory,gitDir,gitCommonDir:gitDir,branch,...(detachedBranches===undefined?{}:{detachedBranches}),targetHead:head,diff:{mergeBase:base,paths,coveredPathList:covered,changedPaths,changedPathsSha256},review:{schema:'asc-review-evidence/v1',kind,round,base:'main',previous,worktree:{tracked,untracked},verdict:parseVerdict(result),resultSha256:sha256(result),...(carried?{carried}:{})}};
  fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(status));fs.writeFileSync(path.join(dir,'result.txt'),result);
  return loadReviewStatus([dir])[0];
 };
 const source=entry=>({branch:'feature',targetHead:oldHead,scopeBase:oldBase,dir:path.dirname(entry.file),files:[entry.file],statusSha256:[entry.statusSha256],high:0,medium:1,results:[entry.result]});
 return {root,repo,common,git,broadBase,oldBase,oldHead,initialHead,laterHead,future,other,write,source};
}

test('a verified broader initial scope contains only committed ancestors in its actual repository',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase),source=f.source(old);
 assert.equal(reviewScopeContains(f.common,source,f.broadBase,f.initialHead),true,'exact old clean status recovers missing committed-only metadata');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true},f.broadBase,f.initialHead),true);
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:false},f.broadBase,f.initialHead),false);
 assert.equal(reviewScopeContains(f.common,{...source,results:['ASC-REVIEW high=0 medium=0 low=0\n'],committedOnly:true},f.broadBase,f.initialHead),false,'retained result must agree with the durable record');
 const detached=f.write(f.oldHead,f.oldBase,{branch:null,detachedBranches:['feature','other']});
 const detachedSource={...f.source(detached),branch:null,detachedBranches:['other','feature'],committedOnly:true};
 assert.equal(reviewScopeContains(f.common,detachedSource,f.broadBase,f.initialHead),true,'association order does not matter');
 assert.equal(reviewScopeContains(f.common,{...detachedSource,detachedBranches:['feature']},f.broadBase,f.initialHead),false,'retained associations must agree with the durable record');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true},f.oldHead,f.initialHead),false,'narrower scope');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true},f.broadBase,f.other),false,'divergent target');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true,targetHead:f.future},f.broadBase,f.initialHead),false,'newer findings cannot be retired by an older review');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true,targetHead:'f'.repeat(40)},f.broadBase,f.initialHead),false,'unknown Git commit');
 assert.equal(reviewScopeContains(f.common,{...source,scopeBase:undefined},f.broadBase,f.initialHead),false,'unknown scope needs merge-check proof instead');
 assert.equal(reviewScopeContains(f.common,{...source,scopeBase:f.oldHead,committedOnly:true},f.oldBase,f.initialHead),false,'retained initial status contradicts the durable scope');
 const otherBranch=f.write(f.oldHead,f.oldBase,{branch:'other'});
 assert.equal(reviewScopeContains(f.common,{...f.source(otherBranch),committedOnly:true},f.broadBase,f.initialHead),false,'retained exact status contradicts durable owner');
 const previous={outputDir:path.dirname(old.file),statusSha256:old.statusSha256,targetHead:f.oldHead};
 const later=f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,previous:[previous]});
 const inherited={...f.source(later),targetHead:f.initialHead,committedOnly:true};
 assert.equal(reviewScopeContains(f.common,inherited,f.broadBase,f.laterHead),true,'retained recheck inherits the actual full initial scope');
 assert.equal(reviewScopeContains(f.common,{...inherited,scopeBase:f.oldHead},f.oldBase,f.laterHead),false,'retained recheck cannot claim its own diff base as initial scope');
 const dirty=f.write(f.oldHead,f.oldBase,{untracked:1});assert.equal(reviewScopeContains(f.common,f.source(dirty),f.broadBase,f.initialHead),false);
 const foreign=path.join(f.root,'foreign');f.git('clone','-q','--no-hardlinks',f.repo,foreign);
 const foreignStatus=f.write(f.oldHead,f.oldBase,{directory:foreign,gitDir:path.join(foreign,'.git')});
 assert.equal(reviewScopeContains(f.common,f.source(foreignStatus),f.broadBase,f.initialHead),false,'same commits in another repository do not establish source ownership');
 assert.equal(reviewScopeContains(f.common,{...f.source(foreignStatus),committedOnly:true},f.broadBase,f.initialHead),false,'retained exact evidence cannot contradict durable repository metadata');
 const missing=path.join(f.root,'gone','status.json');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true,files:[missing]},f.broadBase,f.initialHead),true,'known clean metadata survives unavailable original outputs');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true,files:[old.file,missing],statusSha256:[old.statusSha256,'a'.repeat(64)],results:[old.result,old.result]},f.broadBase,f.initialHead),true,'known clean metadata survives partial output loss with consistent retained evidence');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true,files:[foreignStatus.file,missing],statusSha256:[foreignStatus.statusSha256,'a'.repeat(64)],results:[foreignStatus.result,old.result]},f.broadBase,f.initialHead),false,'partial output loss cannot hide a retained foreign source');
 fs.writeFileSync(old.file,JSON.stringify({...old.status,branch:'other'}));
 assert.equal(reviewScopeContains(f.common,source,f.broadBase,f.initialHead),false,'modified old status cannot establish clean scope');
 assert.equal(reviewScopeContains(f.common,{...source,committedOnly:true},f.broadBase,f.initialHead),false,'known clean does not bypass retained status hashes');
});

test('broader full initial carry is retired after a recheck and remains bound to the old status proof',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase),source=f.source(old),carried={statusSha256:source.statusSha256,high:0,medium:1};
 recordReview({commonDir:f.common,branch:'feature',review:source});
 const part=(name,withCarry=true)=>f.write(f.initialHead,f.broadBase,{paths:[name],covered:[name],changedPaths:2,changedPathsSha256:sha256('a\0b'),...(withCarry?{carried}:{})});
 const link=entry=>({outputDir:path.dirname(entry.file),statusSha256:entry.statusSha256,targetHead:entry.status.targetHead});
 const a=part('a'),b=part('b');
 const recheck=f.write(f.laterHead,f.initialHead,{kind:'remediation',round:1,previous:[link(a),link(b)],medium:0});
 const proof=[a,b,recheck];
 removeSuperseded({commonDir:f.common,branch:'feature',supersedes:source.statusSha256,canRemove:entry=>reviewScopeContains(f.common,entry,f.broadBase,f.initialHead),proof});
 assert.deepEqual(readLedger(f.repo,['feature']),[],'shared marker reuses the widened initial proof across a later recheck');
 recordLegacyResolution(f.common,source.statusSha256,proof,undefined,source);
 assert.equal(legacyResolved(f.common,source.statusSha256,{branch:'feature',scopeBase:f.oldBase,targetHead:f.oldHead},f.repo),true,'legacy marker can recover the retained exact clean source evidence');
 // A noncarrying part or a later carry without an initial carry must leave that earlier scope open.
 const second=f.write(f.oldHead,f.oldBase),other=f.source(second),otherCarry={statusSha256:other.statusSha256,high:0,medium:1};
 const one=f.write(f.initialHead,f.broadBase,{paths:['a'],covered:['a'],changedPaths:2,changedPathsSha256:sha256('a\0b'),carried:otherCarry}),two=part('b',false);
 recordLegacyResolution(f.common,other.statusSha256,[one,two],'resolved',other);
 assert.equal(ledgerResolved(f.repo,other.statusSha256,other),false,'every initial part must carry the old evidence');
 const plain=f.write(f.initialHead,f.broadBase),late=f.write(f.laterHead,f.initialHead,{kind:'remediation',round:1,previous:[link(plain)],medium:0,carried:otherCarry});
 recordLegacyResolution(f.common,other.statusSha256,[plain,late],'resolved',other);
 assert.equal(ledgerResolved(f.repo,other.statusSha256,other),false,'a later limited recheck alone cannot widen scope');
 fs.rmSync(old.file);
 assert.equal(legacyResolved(f.common,source.statusSha256,{branch:'feature',scopeBase:f.oldBase,targetHead:f.oldHead},f.repo),false);
 assert.deepEqual(readLedger(f.repo,['feature']).map(entry=>entry.statusSha256),[source.statusSha256],'missing historical clean evidence reopens the obligation');
});
