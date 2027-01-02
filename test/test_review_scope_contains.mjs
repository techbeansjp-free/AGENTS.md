import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {loadReviewStatus,parseVerdict,sha256,SPLIT_PLAN_SCHEMA,readRetainedSplitIndex,verifyRetainedSplitSnapshots,verifyEvidenceChain,carriedProblem} from '../src/review-evidence.mjs';
import {reviewScopeContains,recordReview,readLedger,readDetachedLedger,removeSuperseded,recordLegacyResolution,ledgerResolved,legacyResolved,sameReviewRepository,DETACHED_LEDGER,prReviewBranches} from '../src/review-ledger.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

function fixture(t){
 const root=tempDir('asc-review-coverage-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const git=(...args)=>{const r=spawnSync('git',['-C',repo,'-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',...args],{encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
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

test('a merged base snapshot with the identical tree covers a carried earlier review',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase),source={...f.source(old),committedOnly:true};
 const tree=f.git('rev-parse',`${f.oldBase}^{tree}`),equivalent=f.git('commit-tree',tree,'-p',f.oldBase,'-m','base merge with the same tree');
 const joined=f.git('commit-tree',tree,'-p',f.initialHead,'-p',equivalent,'-m','integrate the equivalent base');
 assert.equal(reviewScopeContains(f.common,source,equivalent,joined),true);
 assert.equal(reviewScopeContains(f.common,source,equivalent,f.initialHead),false,'the reviewed HEAD must contain the base');
 assert.equal(reviewScopeContains(f.common,source,f.oldHead,joined),false,'an earlier reviewed commit does not qualify as a sibling base');
 f.git('switch','-qc','changed-base',f.oldBase);fs.writeFileSync(path.join(f.repo,'base.txt'),'changed');f.git('add','base.txt');f.git('commit','-qm','change base');
 const different=f.git('rev-parse','HEAD'),differentJoined=f.git('commit-tree',tree,'-p',f.initialHead,'-p',different,'-m','integrate changed base');
 assert.equal(reviewScopeContains(f.common,source,different,differentJoined),false,'a different base tree is not equivalent');
});

test('an equivalent base strictly before the earlier reviewed commit covers its carried diff',t=>{
 const f=fixture(t),tree=f.git('rev-parse',`${f.oldBase}^{tree}`);
 const equivalent=f.git('commit-tree',tree,'-p',f.oldBase,'-m','integrate the unchanged base');
 f.git('switch','-qc','prospective-review',equivalent);
 fs.writeFileSync(path.join(f.repo,'reviewed.txt'),'earlier reviewed change');f.git('add','reviewed.txt');f.git('commit','-qm','earlier review');
 const oldHead=f.git('rev-parse','HEAD'),changedTree=f.git('rev-parse','HEAD^{tree}');
 const newHead=f.git('commit-tree',changedTree,'-p',oldHead,'-m','later full review');
 assert.equal(f.git('diff','--name-only',equivalent,oldHead),'reviewed.txt');
 assert.equal(f.git('diff','--name-only',f.oldBase,oldHead),'reviewed.txt');
 const old=f.write(oldHead,f.oldBase,{covered:['reviewed.txt']}),source={...f.source(old),targetHead:oldHead,committedOnly:true};
 const contains=(base,head=newHead,record=source)=>reviewScopeContains(f.common,record,base,head);
 assert.equal(contains(equivalent),true,'the same tree strictly before the earlier reviewed HEAD retains its diff');
 assert.equal(contains(oldHead),false,'the earlier reviewed HEAD itself is a narrower base');
 assert.equal(contains(newHead),false,'a descendant of the earlier reviewed HEAD is a narrower base');
 assert.equal(contains(equivalent,f.oldBase),false,'the new review must contain the earlier reviewed HEAD');
 assert.equal(contains(equivalent,newHead,{...source,committedOnly:false}),false);
 const reverse=f.git('commit-tree',tree,'-p',oldHead,'-m','restore the old base tree after the earlier review');
 assert.equal(contains(reverse,reverse),false,'restoring the same tree after the earlier review is not an equivalent base');
 const outsider=f.git('commit-tree',tree,'-m','unrelated base with the same tree'),joined=f.git('commit-tree',changedTree,'-p',oldHead,'-p',outsider,'-m','join unrelated history');
 assert.equal(contains(outsider,joined),false,'tree equality alone cannot establish the earlier base ancestry');
 const changedBase=f.git('commit-tree',changedTree,'-p',f.oldBase,'-m','base with a changed tree');
 const changedTarget=f.git('commit-tree',changedTree,'-p',changedBase,'-m','earlier review after a changed base');
 const changedSource={...f.source(f.write(changedTarget,f.oldBase)),targetHead:changedTarget,committedOnly:true};
 assert.equal(contains(changedBase,changedTarget,changedSource),false,'a base with a changed tree does not cover the earlier diff');
 const options={scopeContains:(record,base,head)=>reviewScopeContains(f.common,record,base,head)};
 const full=f.write(newHead,equivalent,{medium:0,carried:{statusSha256:source.statusSha256,high:0,medium:source.medium}});
 assert.equal(carriedProblem([full],[full],source,[],options),null);
 const missing=f.write(newHead,equivalent,{medium:0});
 assert(carriedProblem([missing],[missing],source,[],options),'the equivalent base does not excuse a missing carry');
});

test('a retained question failure keeps its committed scope without becoming completed review evidence',t=>{
 const f=fixture(t),tree=f.git('rev-parse',`${f.oldBase}^{tree}`),equivalent=f.git('commit-tree',tree,'-p',f.oldBase,'-m','base merge with the same tree');
 const joined=f.git('commit-tree',tree,'-p',f.initialHead,'-p',equivalent,'-m','integrate the equivalent base');
 const invalidQuestion='## ASC questions\nQ1 Missing from the count\nASC-REVIEW high=0 medium=1 low=0 question=0\n';
 const failed=(entry,dir,diff=entry.status.diff)=>{
  const status={...entry.status,outputDir:dir,status:'failed',failure:{cause:'review-question-evidence'},diff,review:{...entry.status.review,resultSha256:sha256(invalidQuestion),verdict:parseVerdict(invalidQuestion)}};
  fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(status));
  fs.writeFileSync(path.join(dir,'result.txt'),invalidQuestion);
  return status;
 };
 const single=f.write(f.oldHead,f.oldBase),singleDir=path.dirname(single.file);failed(single,singleDir);
 const singleEntry=loadReviewStatus([singleDir])[0],singleSource={...f.source(singleEntry),committedOnly:true};
 const contains=record=>reviewScopeContains(f.common,record,equivalent,joined);
 assert.equal(contains(singleSource),true);
 assert.equal(verifyEvidenceChain([singleEntry]).ok,false,'a failed question review cannot provide merge evidence');
 assert.equal(contains({...singleSource,committedOnly:false}),false);
 fs.writeFileSync(path.join(singleDir,'result.txt'),'Changed retained result');assert.equal(contains(singleSource),false);
 fs.writeFileSync(path.join(singleDir,'result.txt'),invalidQuestion);
 const singleResult=path.join(singleDir,'result.txt');
 fs.unlinkSync(singleResult);
 assert.equal(contains(singleSource),true,'the exact durable result recovers a missing failed result');
 assert.equal(contains({...singleSource,results:undefined}),false,'a missing failed result must have an exact durable copy');
 assert.equal(contains({...singleSource,results:['Changed durable result']}),false,'the durable copy must match the retained status hash');
 fs.writeFileSync(singleResult,invalidQuestion);

 const root=path.join(f.root,'failed-split');fs.mkdirSync(root);
 const paths=['a','b'],scope={paths:2,sha256:sha256(paths.join('\0'))},plan=paths.map(name=>({paths:[`:(literal)${name}`]}));
 const id=sha256(JSON.stringify({targetHead:f.oldHead,mergeBase:f.oldBase,scope,parts:plan})),maxBytes=12000;
 const rows=paths.map((name,offset)=>{
  const entry=f.write(f.oldHead,f.oldBase,{paths:plan[offset].paths,covered:[name],changedPaths:2,changedPathsSha256:scope.sha256}),dir=path.join(root,`part-0${offset+1}`);fs.mkdirSync(dir);
  const status=failed(entry,dir,{...entry.status.diff,split:{id,index:offset+1,count:2,scopePaths:2,scopeSha256:scope.sha256,maxBytes}});
  return {dir:path.basename(dir),paths:1,status:status.status,cause:status.failure.cause,verdict:status.review.verdict};
 });
 const index={schema:'asc-host-session-split/v1',status:'failed',failure:{cause:'review-question-evidence'},targetDirectory:f.repo,targetHead:f.oldHead,split:{id,count:2,maxBytes,mergeBase:f.oldBase,scope},parts:rows,review:{kind:'initial',round:0,verdict:null}};
 const indexFile=path.join(root,'split.json'),save=value=>fs.writeFileSync(indexFile,JSON.stringify(value));save(index);
 const entries=loadReviewStatus([root],{allowIncompleteSplit:true});assert.equal(entries.length,2);assert(entries.every(entry=>entry.status?.status==='failed'));
 const source={...f.source(entries[0]),dir:root,files:entries.map(entry=>entry.file),statusSha256:entries.map(entry=>entry.statusSha256),results:entries.map(entry=>entry.result),medium:2,committedOnly:true};
 assert.equal(contains(source),true);
 assert.equal(verifyEvidenceChain(loadReviewStatus([root])).ok,false,'a failed split cannot provide completed review evidence');
 const covered=(old,hashes)=>f.write(joined,equivalent,{medium:0,carried:{statusSha256:hashes,high:0,medium:old.medium}});
 for(const old of [singleSource,source]){
  const complete=covered(old,old.statusSha256);
  const options={scopeContains:(record,base,head)=>reviewScopeContains(f.common,record,base,head)};
  assert.equal(carriedProblem([complete],[complete],old,[],options),null);
  const incomplete=covered(old,old.statusSha256.slice(1));
  assert(carriedProblem([incomplete],[incomplete],old,[],options),'every carried status hash is required');
 }
 save({...index,parts:[rows[0],{...rows[1],verdict:{...rows[1].verdict,medium:2}}]});assert.equal(contains(source),false,'the failed part verdict must match its retained status');
 save({...index,parts:[rows[0],{...rows[1],cause:'review-verdict-missing'}]});assert.equal(contains(source),false,'the failed part cause must agree');
 save({...index,parts:[rows[0],{...rows[1],verdict:null}]});assert.equal(contains(source),false,'the retained question failure needs its diagnostic verdict');
 save({...index,parts:[rows[0],{...rows[1],cause:undefined,verdict:null}]});assert.equal(contains(source),false,'omitting the cause and verdict cannot hide a retained diagnostic');
 save(index);assert.equal(contains(source),true);

 // A completed sibling and a failed diagnostic sibling retain the same scope when the ledger records them separately.
 const completed=entries[0],completedText='ASC-REVIEW high=0 medium=1 low=0\n',completedStatus={...completed.status,status:'completed',review:{...completed.status.review,resultSha256:sha256(completedText),verdict:parseVerdict(completedText)}};
 delete completedStatus.failure;
 fs.writeFileSync(completed.file,JSON.stringify(completedStatus));fs.writeFileSync(path.join(path.dirname(completed.file),'result.txt'),completedText);
 save({...index,parts:[{dir:rows[0].dir,paths:1,status:'completed',verdict:completedStatus.review.verdict},rows[1]]});
 const mixedEntries=loadReviewStatus([root],{allowIncompleteSplit:true});
 const mixed={...source,statusSha256:mixedEntries.map(entry=>entry.statusSha256),results:mixedEntries.map(entry=>entry.result)};
 assert.equal(contains(mixed),true);
 const partial={...f.source(mixedEntries[0]),committedOnly:true},diagnostic={...f.source(mixedEntries[1]),committedOnly:true};
 recordReview({commonDir:f.common,branch:'feature',review:diagnostic});
 assert.equal(contains(partial),true);
 const siblingResult=path.join(path.dirname(mixedEntries[1].file),'result.txt');
 fs.unlinkSync(mixedEntries[1].file);
 assert.equal(contains(partial),true,'the missing sibling status is corroborated by its durable result');
 fs.writeFileSync(siblingResult,'Changed retained result');assert.equal(contains(partial),false,'a present sibling result cannot contradict its exact durable hash');
 fs.writeFileSync(siblingResult,invalidQuestion);
 assert.equal(contains(partial),true);
});

test('a standalone detached ledger read checks accepted ownership even when every finding was resolved',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase,{branch:null,detachedBranches:['feature']}),source={...f.source(old),branch:DETACHED_LEDGER,detachedBranches:['feature'],committedOnly:true};
 recordReview({commonDir:f.common,branch:DETACHED_LEDGER,review:source});f.git('branch','-m','renamed');
 const clean=f.write(f.initialHead,f.oldBase,{branch:'renamed',medium:0,carried:{statusSha256:source.statusSha256,high:0,medium:1}});
 recordLegacyResolution(f.common,source.statusSha256,[clean],'resolved',source);
 assert.deepEqual(readDetachedLedger(f.repo,f.future,f.broadBase,['renamed']),[]);
 const read=fs.readFileSync;let changed=false;const mock=t.mock.method(fs,'readFileSync',(file,...args)=>{
  if(!changed&&String(file)===clean.file){
   const stack=new Error().stack;
   if(stack.includes('verifyRetainedSplitSnapshots')&&stack.includes('resolvedMarker')&&!stack.includes('reviewRetirementChain')&&!stack.includes('loadReviewStatus')&&!stack.includes('verifyEvidenceChain')){changed=true;f.git('branch','feature');}
  }
  return read(file,...args);
 });
 try{assert.throws(()=>readDetachedLedger(f.repo,f.future,f.broadBase,['renamed']),/previously renamed branch name has been reused/);assert(changed);}
 finally{mock.mock.restore();if(changed)f.git('branch','-D','feature');}
 assert.deepEqual(readDetachedLedger(f.repo,f.future,f.broadBase,['renamed']),[]);
});

test('review repository identity accepts a removed worktree but refuses invalid or untraversable locations',t=>{
 const f=fixture(t),linked=path.join(f.root,'linked');f.git('worktree','add','-q','--detach',linked,f.oldHead);
 const directory=spawnSync('git',['-C',linked,'rev-parse','--absolute-git-dir'],{encoding:'utf8'});assert.equal(directory.status,0,directory.stderr);
 const status={reviewLedger:true,targetDirectory:linked,gitDir:directory.stdout.trim(),gitCommonDir:f.common};
 const owns=fields=>sameReviewRepository(f.common,[{status:{...status,...fields}}]);
 assert.equal(owns({}),true);
 f.git('worktree','remove',linked);assert.equal(owns({}),true);
 for(const field of ['targetDirectory','gitDir','gitCommonDir'])assert.equal(owns({[field]:status[field]+'\0'}),false);
 for(const field of ['targetDirectory','gitDir'])assert.equal(owns({[field]:linked+'/missing/..'}),false);
});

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
 const durable=f.write(f.oldHead,f.oldBase),durableSource={...f.source(durable),committedOnly:true};
 recordReview({commonDir:f.common,branch:'feature',review:durableSource});
 const durableNext=f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,previous:[{outputDir:path.dirname(durable.file),statusSha256:durable.statusSha256,targetHead:f.oldHead}]});
 const durableLater={...f.source(durableNext),targetHead:f.initialHead,committedOnly:true};
 fs.rmSync(durable.file);
 assert.equal(reviewScopeContains(f.common,durableLater,f.broadBase,f.laterHead),true,'matching earlier retained result is authenticated by the durable record');
 fs.writeFileSync(path.join(path.dirname(durable.file),'result.txt'),'Changed retained result');
 assert.equal(reviewScopeContains(f.common,durableLater,f.broadBase,f.laterHead),false,'earlier mismatched result cannot establish scope');
 const aliasBase=path.dirname(old.file);fs.mkdirSync(path.join(aliasBase,'existing'));
 const linkAlias=outputDir=>f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,previous:[{...previous,outputDir}]});
 const aliasSource=entry=>({...f.source(entry),targetHead:f.initialHead,committedOnly:true});
 assert.equal(reviewScopeContains(f.common,aliasSource(linkAlias(`${aliasBase}/existing/..`)),f.broadBase,f.laterHead),true,'actual equivalent directory is accepted');
 assert.equal(reviewScopeContains(f.common,aliasSource(linkAlias(`${aliasBase}/missing/..`)),f.broadBase,f.laterHead),false,'unresolvable directory is refused');
 const partiallyLost=f.write(f.oldHead,f.oldBase),lostSource={...f.source(partiallyLost),committedOnly:true};
 fs.rmSync(partiallyLost.file);
 assert.equal(reviewScopeContains(f.common,lostSource,f.broadBase,f.initialHead),true,'independently retained matching result is accepted');
 fs.writeFileSync(path.join(path.dirname(partiallyLost.file),'result.txt'),'Different recorded result');
 assert.equal(reviewScopeContains(f.common,lostSource,f.broadBase,f.initialHead),false,'independently retained inconsistent result is refused');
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

test('retained split indexes cannot contradict the completed preceding or terminal part evidence',t=>{
 const f=fixture(t),root=path.join(f.root,'retained-split');fs.mkdirSync(root);
 const paths=['a','b'],scope={paths:2,sha256:sha256(paths.join('\0'))},plan=paths.map(name=>({paths:[`:(literal)${name}`]}));
 const id=sha256(JSON.stringify({targetHead:f.oldHead,mergeBase:f.oldBase,scope,parts:plan})),maxBytes=12000;
 const dirs=paths.map((name,offset)=>{
  const prior=f.write(f.oldHead,f.oldBase,{paths:plan[offset].paths,covered:[name],changedPaths:2,changedPathsSha256:scope.sha256}),dir=path.join(root,`part-0${offset+1}`);fs.mkdirSync(dir);
  const status={...prior.status,outputDir:dir,diff:{...prior.status.diff,split:{id,index:offset+1,count:2,scopePaths:2,scopeSha256:scope.sha256,maxBytes}}};
  fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(status));fs.writeFileSync(path.join(dir,'result.txt'),prior.result);return dir;
 });
 const verdict={high:0,medium:1,low:0},index={schema:'asc-host-session-split/v1',status:'completed',targetDirectory:f.repo,targetHead:f.oldHead,split:{id,count:2,maxBytes,mergeBase:f.oldBase,scope},parts:dirs.map(dir=>({dir:path.basename(dir),paths:1,status:'completed',verdict})),review:{kind:'initial',round:0,verdict:{high:0,medium:2,low:0}}};
 const indexFile=path.join(root,'split.json'),save=value=>fs.writeFileSync(indexFile,JSON.stringify(value));save(index);
 const entries=loadReviewStatus([root]);assert.equal(entries.length,2);assert(entries.every(entry=>!entry.error));
 const old={...f.source(entries[0]),dir:root,files:entries.map(entry=>entry.file),statusSha256:entries.map(entry=>entry.statusSha256),results:entries.map(entry=>entry.result),medium:2,committedOnly:true};
 recordReview({commonDir:f.common,branch:'feature',review:old});
 const next=(outputDir)=>f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,previous:entries.map(entry=>({outputDir:outputDir??path.dirname(entry.file),statusSha256:entry.statusSha256,targetHead:f.oldHead}))});
 const later=next(),alias=next(dirs[0]+'/..'),inherited=entry=>({...f.source(entry),targetHead:f.initialHead,committedOnly:true});
 const contains=source=>reviewScopeContains(f.common,source,f.broadBase,f.laterHead);
 const mixedRoot=path.join(f.root,'mixed-recheck');fs.mkdirSync(mixedRoot);
 const mixedId=sha256(JSON.stringify({targetHead:f.initialHead,mergeBase:f.oldHead,scope,parts:plan}));
 const mixedParts=paths.map((name,offset)=>{
  const previous=entries.map(entry=>({outputDir:offset===0?path.dirname(entry.file):root,statusSha256:entry.statusSha256,targetHead:f.oldHead}));
  const review=f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,previous,paths:plan[offset].paths,covered:[name],changedPaths:2,changedPathsSha256:scope.sha256});
  const dir=path.join(mixedRoot,`part-0${offset+1}`);fs.mkdirSync(dir);
  const status={...review.status,outputDir:dir,diff:{...review.status.diff,split:{id:mixedId,index:offset+1,count:2,scopePaths:2,scopeSha256:scope.sha256,maxBytes}}};
  fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(status));fs.writeFileSync(path.join(dir,'result.txt'),review.result);return {...index.parts[offset],dir:path.basename(dir)};
 });
 fs.writeFileSync(path.join(mixedRoot,'split.json'),JSON.stringify({...index,targetHead:f.initialHead,split:{...index.split,id:mixedId,mergeBase:f.oldHead},parts:mixedParts,review:{...index.review,kind:'remediation',round:1}}));
 const mixedEntries=loadReviewStatus([mixedRoot]);assert.equal(mixedEntries.length,2);assert(mixedEntries.every(entry=>!entry.error));
 const mixed={...old,dir:mixedRoot,targetHead:f.initialHead,files:mixedEntries.map(entry=>entry.file),statusSha256:mixedEntries.map(entry=>entry.statusSha256),results:mixedEntries.map(entry=>entry.result)};
 for(const source of [old,inherited(later),inherited(alias),mixed])assert.equal(contains(source),true);
 const read=fs.readFileSync;let changed=false;const mock=t.mock.method(fs,'readFileSync',(file,...args)=>{
  if(!changed&&String(file)===entries[0].file){changed=true;save({...index,targetHead:f.other});}
  return read(file,...args);
 });
 try{assert.equal(contains(old),false,'terminal evidence and its index must be sampled as one validation');assert.equal(changed,true);}
 finally{mock.mock.restore();save(index);}
 const badVerdict={high:0,medium:2,low:0},altered={...index,parts:[{...index.parts[0],verdict:badVerdict},index.parts[1]],review:{...index.review,verdict:{high:0,medium:3,low:0}}};
 for(const invalid of [altered,{...index,review:{...index.review,verdict:{...badVerdict,medium:7}}},{...index,status:'failed',review:{...index.review,verdict:null}}]){
  save(invalid);assert.equal(contains(old),false);assert.equal(contains(inherited(later)),false);assert.equal(contains(inherited(alias)),false);
 }
 // A terminal split can retain an open part even when its sibling ran but produced an invalid question count.
 const partial={...old,files:[entries[0].file],statusSha256:[entries[0].statusSha256],results:[entries[0].result],medium:1};
 const siblingFile=entries[1].file,siblingResult=path.join(path.dirname(siblingFile),'result.txt'),siblingBytes=fs.readFileSync(siblingFile),invalidQuestion='## ASC questions\nQ1 Uncounted\n'+entries[1].result;
 fs.writeFileSync(siblingResult,invalidQuestion);fs.writeFileSync(siblingFile,JSON.stringify({...entries[1].status,review:{...entries[1].status.review,resultSha256:sha256(invalidQuestion)}}));
 const questionFailure={...index,status:'failed',failure:{cause:'review-question-evidence'},review:{...index.review,verdict:null}};
 save(questionFailure);assert.equal(contains(partial),true,'a genuine failed question response retains the earlier valid part scope');
 fs.writeFileSync(siblingResult,entries[1].result);fs.writeFileSync(siblingFile,siblingBytes);
 assert.equal(contains(partial),false,'valid completed responses cannot claim a failed question aggregate');
 save(index);fs.rmSync(entries[0].file);assert.equal(contains(inherited(later)),true,'genuinely missing status with authenticated result');
 assert.equal(contains(mixed),true,'root and part links remain equivalent through a durable exact part record');
 save(altered);assert.equal(contains(inherited(later)),false,'missing linked part cannot hide a contradictory parent index');
 save(index);fs.rmSync(dirs[0],{recursive:true});fs.rmSync(dirs[1],{recursive:true});
 assert.equal(contains(old),true);assert.equal(contains(inherited(later)),true,'genuine loss of all parts leaves the durable scope intact');assert.equal(contains(mixed),true);
 save({...index,targetDirectory:f.repo+'\0'});assert.equal(contains(old),false,'the retained index must name a valid location even without part statuses');
 const persisted={schema:SPLIT_PLAN_SCHEMA,outputDir:fs.realpathSync(root),targetDirectory:f.repo,gitDir:f.common,gitCommonDir:f.common,branch:'feature',targetHead:f.oldHead,mergeBase:f.oldBase,base:'main',scope,parts:plan,maxBytes,id};
 const planFile=path.join(root,'split-plan.json'),plannedIndex={...index,split:{...index.split,base:'main'}},savePlan=value=>fs.writeFileSync(planFile,JSON.stringify(value));save(plannedIndex);
 savePlan(persisted);assert.equal(contains(old),true,'valid retained plan survives genuine loss of parts');
 for(const field of ['targetDirectory','gitDir','gitCommonDir']){
  for(const value of [persisted[field]+'\0',persisted[field]+'/missing/..']){
   savePlan({...persisted,[field]:value});assert.equal(contains(old),false,'the retained plan needs valid and traversable locations even without part statuses');
  }
 }
 savePlan(persisted);save({...plannedIndex,targetDirectory:f.repo+'/missing/..'});assert.equal(contains(old),false);
 fs.mkdirSync(path.join(f.repo,'existing'));save({...plannedIndex,targetDirectory:f.repo+'/existing/..'});assert.equal(contains(old),true,'a genuinely traversable alias names the same worktree');
 const foreign=path.join(f.root,'foreign-split');f.git('clone','-q','--no-hardlinks',f.repo,foreign);
 const foreignPlan={...persisted,targetDirectory:foreign,gitDir:path.join(foreign,'.git'),gitCommonDir:path.join(foreign,'.git')};
 save({...plannedIndex,targetDirectory:foreign});savePlan(foreignPlan);assert.equal(contains(old),false,'retained split metadata cannot name another repository');
 const linked=path.join(f.root,'removed-linked');f.git('worktree','add','-q','--detach',linked,f.oldHead);const linkedGit=spawnSync('git',['-C',linked,'rev-parse','--absolute-git-dir'],{encoding:'utf8'}).stdout.trim();f.git('worktree','remove',linked);
 save({...plannedIndex,targetDirectory:linked});savePlan({...persisted,targetDirectory:linked,gitDir:linkedGit});assert.equal(contains(old),true,'genuinely removed linked worktree retains repository identity');
 const detachedSource={...old,branch:null,detachedBranches:['feature','other']},detachedPlan={...persisted,branch:null,detachedBranches:['other','feature']};
 save(plannedIndex);savePlan(detachedPlan);assert.equal(contains(detachedSource),true,'detached associations agree independent of order');
 savePlan({...detachedPlan,detachedBranches:['unrelated']});assert.equal(contains(detachedSource),false,'a retained plan cannot contradict the durable detached associations');
 savePlan({...persisted,targetDirectory:linked,gitDir:linkedGit});save({...plannedIndex,targetDirectory:linked});
 fs.rmSync(indexFile);assert.equal(contains(old),true,'a valid plan without the index remains consistent with the durable record');
 savePlan(detachedPlan);assert.equal(contains(detachedSource),true);
 savePlan({...detachedPlan,detachedBranches:['unrelated']});assert.equal(contains(detachedSource),false,'detached association validation also applies without the index');
 recordReview({commonDir:f.common,branch:DETACHED_LEDGER,review:{...old,detachedBranches:['feature','other']}});
 const detachedSuccessor=associations=>{
  const entry=f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,branch:null,detachedBranches:associations,previous:entries.map(item=>({outputDir:path.dirname(item.file),statusSha256:item.statusSha256,targetHead:f.oldHead}))});
  return {...inherited(entry),branch:null,detachedBranches:associations};
 };
 const correct=detachedSuccessor(['feature','other']),incorrect=detachedSuccessor(['unrelated']);
 for(const hasIndex of [true,false]){
  if(hasIndex)save(plannedIndex);else fs.rmSync(indexFile,{force:true});
  savePlan(detachedPlan);assert.equal(contains(correct),true,'retained predecessor agrees with its own durable association');
  savePlan({...detachedPlan,detachedBranches:['unrelated']});assert.equal(contains(incorrect),false,'predecessor plan must agree with the predecessor ledger even when the successor agrees with the plan');
  fs.rmSync(planFile,{force:true});assert.equal(contains(correct),true,'legacy predecessor without a plan retains the durable association');
  assert.equal(contains(incorrect),false,'missing plan does not hide a contradictory predecessor association');
 }
 for(const broken of [{...persisted,gitDir:persisted.gitDir+'/missing/..'},foreignPlan,{...persisted,branch:'unrelated'},{...persisted,targetHead:f.other}]){
  savePlan(broken);assert.equal(contains(old),false,'a retained plan alone must agree with the durable review identity');
 }
 savePlan(persisted);assert.throws(()=>readRetainedSplitIndex(root,()=>{savePlan({...persisted,branch:'unrelated'});return null;}),/plan changed during validation/);
 savePlan(persisted);assert.equal(readRetainedSplitIndex(root,()=>null),null,'a stable plan alone is accepted as retained metadata');
 save(plannedIndex);assert.throws(()=>readRetainedSplitIndex(root,()=>{save({...plannedIndex,targetHead:f.other});return null;}),/index changed during validation/);
 save(plannedIndex);const snapshots=new Map();readRetainedSplitIndex(root,()=>null,{snapshots});
 savePlan({...persisted,branch:'unrelated'});assert.throws(()=>readRetainedSplitIndex(root,()=>null,{snapshots}),/plan changed during validation/);
 fs.unlinkSync(planFile);
 save(altered);assert.equal(contains(old),false,'all missing statuses still leave an index that contradicts the durable result');assert.equal(contains(inherited(later)),false);
 save(index);fs.rmSync(indexFile);assert.equal(contains(old),true,'genuine loss of the entire split output retains known committed scope');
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
 const linked=path.join(f.root,'receipt-worktree');f.git('worktree','add','-q','--detach',linked,f.initialHead);
 const linkedGit=path.join(f.common,'worktrees','receipt-worktree'),commonFile=path.join(linkedGit,'commondir');
 fs.writeFileSync(commonFile,fs.readFileSync(commonFile,'utf8').replace(/\r?\n$/,'\r\n'));
 recordLegacyResolution(linkedGit,source.statusSha256,proof,undefined,source);
 assert.equal(legacyResolved(linkedGit,source.statusSha256,{branch:'feature',scopeBase:f.oldBase,targetHead:f.oldHead},f.repo),true,'legacy resolution uses the actual common directory named by its CRLF reference');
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
test('missing predecessor output retains its durable detached association without split metadata',t=>{
 const f=fixture(t),associations=['feature','other'],old=f.write(f.oldHead,f.oldBase,{branch:null,detachedBranches:associations});
 const source={...f.source(old),branch:null,detachedBranches:associations,committedOnly:true};
 recordReview({commonDir:f.common,branch:DETACHED_LEDGER,review:source});
 const successor=detachedBranches=>{
  const entry=f.write(f.initialHead,f.oldHead,{kind:'remediation',round:1,branch:null,detachedBranches,previous:[{outputDir:path.dirname(old.file),statusSha256:old.statusSha256,targetHead:f.oldHead}]});
  return {...f.source(entry),branch:null,targetHead:f.initialHead,detachedBranches,committedOnly:true};
 };
 const correct=successor(['other','feature']),incorrect=successor(['unrelated']);fs.rmSync(path.dirname(old.file),{recursive:true});
 assert.equal(reviewScopeContains(f.common,correct,f.broadBase,f.laterHead),true);
 assert.equal(reviewScopeContains(f.common,incorrect,f.broadBase,f.laterHead),false);
});
test('resolution markers keep findings open when split evidence changes during scope verification',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase),source={...f.source(old),committedOnly:true};
 recordReview({commonDir:f.common,branch:'feature',review:source});
 const root=path.join(f.root,'covering-split');fs.mkdirSync(root);
 const names=['a','b'],scope={paths:2,sha256:sha256(names.join('\0'))},plan=names.map(name=>({paths:[`:(literal)${name}`]})),maxBytes=12000;
 const id=sha256(JSON.stringify({targetHead:f.initialHead,mergeBase:f.broadBase,scope,parts:plan})),carried={statusSha256:source.statusSha256,high:0,medium:1};
 const dirs=names.map((name,index)=>{
  const entry=f.write(f.initialHead,f.broadBase,{carried,paths:plan[index].paths,covered:[name],changedPaths:2,changedPathsSha256:scope.sha256,medium:0});
  const dir=path.join(root,`part-0${index+1}`);fs.mkdirSync(dir);
  const status={...entry.status,outputDir:dir,diff:{...entry.status.diff,split:{id,index:index+1,count:2,scopePaths:2,scopeSha256:scope.sha256,maxBytes}}};
  fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify(status));fs.writeFileSync(path.join(dir,'result.txt'),entry.result);return dir;
 });
 const verdict={high:0,medium:0,low:0},index={schema:'asc-host-session-split/v1',status:'completed',targetDirectory:f.repo,targetHead:f.initialHead,split:{id,count:2,maxBytes,mergeBase:f.broadBase,scope},parts:dirs.map(dir=>({dir:path.basename(dir),paths:1,status:'completed',verdict})),review:{kind:'initial',round:0,verdict}};
 const indexFile=path.join(root,'split.json'),save=value=>fs.writeFileSync(indexFile,JSON.stringify(value));save(index);
 const proof=loadReviewStatus([root]);assert(proof.every(entry=>!entry.error));
 recordLegacyResolution(f.common,source.statusSha256,proof,'resolved',source);
 assert.equal(readLedger(f.repo,['feature']).length,0,'a stable covering split resolves the earlier record');
 const read=fs.readFileSync;
 for(const change of [()=>fs.unlinkSync(indexFile),()=>save({...index,name:'metadata changed'})]){
  let changed=false;const mock=t.mock.method(fs,'readFileSync',(file,...args)=>{
   if(!changed&&String(file)===old.file){changed=true;change();}
   return read(file,...args);
  });
  try{const open=readLedger(f.repo,['feature']);assert(changed);assert.equal(open.length,1);assert.deepEqual(open[0].statusSha256,source.statusSha256);}
  finally{mock.mock.restore();save(index);}
 }
 const expectedRoot=path.join(f.common,'asc-review-expected'),expected=path.join(expectedRoot,fs.readdirSync(expectedRoot)[0]),list=fs.readdirSync;let visits=0;
 const atEnd=t.mock.method(fs,'readdirSync',(directory,...args)=>{
  if(String(directory)===expected&&++visits===3)fs.unlinkSync(indexFile);
  return list(directory,...args);
 });
 try{assert.equal(readLedger(f.repo,['feature']).length,1,'a resolution that loses its index during ledger inventory verification remains open');assert(visits>=3);}
 finally{atEnd.mock.restore();save(index);}
 assert(ledgerResolved(f.repo,source.statusSha256,source));assert.deepEqual(readLedger(f.repo,['feature']),[]);
 f.git('remote','add','origin','https://github.com/o/r.git');f.git('branch','pr-target');
 let scans=0;const count=t.mock.method(fs,'readdirSync',(directory,...args)=>{if(String(directory)===expected)scans++;return list(directory,...args);});
 try{assert.deepEqual(prReviewBranches(f.repo,'o/r','pr-target').branches,['pr-target']);assert(scans>3);}
 finally{count.mock.restore();}
 let finalVisit=0;const mapping=t.mock.method(fs,'readdirSync',(directory,...args)=>{
  if(String(directory)===expected&&++finalVisit===scans)fs.unlinkSync(indexFile);
  return list(directory,...args);
 });
 try{assert.throws(()=>prReviewBranches(f.repo,'o/r','pr-target'),error=>error.code==='ASC_CHAIN_UNREADABLE');
  // #2475: the last visit of an undisturbed check is the final boundary's; a loss found there reads the branch again.
  assert(finalVisit>=scans,`${finalVisit} < ${scans}`);}
 finally{mapping.mock.restore();save(index);}
 const mappingSnapshots=new Map();assert.deepEqual(prReviewBranches(f.repo,'o/r','pr-target',{snapshots:mappingSnapshots}).branches,['pr-target']);
 // #2475 (CodeRabbit): the other branch's resolved records, unchanged, are compared by their files at the boundary: no Git
 // beyond the boundary's reads of the mapping and the aliases, each once.
 if(process.platform!=='win32'){
  const real=spawnSync('which',['git'],{encoding:'utf8'}).stdout.split('\n')[0],bin=path.join(f.root,'count-bin'),log=path.join(f.root,'git.log');
  fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`,{mode:0o755});
  const before=process.env.PATH;process.env.PATH=`${bin}${path.delimiter}${before}`;
  try{verifyRetainedSplitSnapshots(mappingSnapshots);}finally{process.env.PATH=before;}
  // (CodeRabbit) The repository path may hold spaces: it is replaced before the commands are compared.
  const calls=fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>line.split(f.repo).join('<repo>'));
  assert(calls.every(line=>/^-C <repo> (remote|config --get-all|for-each-ref|reflog show) /.test(`${line} `)),calls.join('\n'));
  assert.equal(new Set(calls).size,calls.length,calls.join('\n'));
 }
 // #2462: the other branch's evidence is not retained by this PR's judgement. #2475: a change after the scan that makes
 // the other branch's record reach this PR (its resolution is lost, so it is open again) stops the boundary, and the
 // next check stops at its scan.
 fs.unlinkSync(indexFile);assert.throws(()=>verifyRetainedSplitSnapshots(mappingSnapshots),/other branches reaching this PR.*changed during validation/);
 try{assert.throws(()=>prReviewBranches(f.repo,'o/r','pr-target'),error=>error.code==='ASC_CHAIN_UNREADABLE'&&/feature/.test(error.message));}finally{save(index);}
});

test('a consistent ledger read refuses a publication that changes its inventory',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase),source=f.source(old);
 const oldRecord=recordReview({commonDir:f.common,branch:'feature',review:source});
 const next=f.write(f.initialHead,f.oldBase),nextSource={...f.source(next),targetHead:f.initialHead};
 let published=false;
 const read=fs.readFileSync;
 t.mock.method(fs,'readFileSync',function(file,...args){
  if(file===oldRecord&&!published){
   published=true;
   recordReview({commonDir:f.common,branch:'feature',review:nextSource});
  }
  return read.call(fs,file,...args);
 });
 assert.throws(()=>readLedger(f.repo,['feature']),error=>error.code==='ASC_CHAIN_UNREADABLE');
 assert.equal(published,true);
 assert.equal(readLedger(f.repo,['feature']).length,2);
});

test('ordinary broader scope retirement does not read an unnecessary historical receipt',t=>{
 const f=fixture(t),old=f.write(f.oldHead,f.oldBase),source=f.source(old),carried={statusSha256:source.statusSha256,high:0,medium:1};recordReview({commonDir:f.common,branch:'feature',review:source});
 const proof=[f.write(f.initialHead,f.broadBase,{carried,medium:0})];
 removeSuperseded({commonDir:f.common,branch:'feature',supersedes:source.statusSha256,canRemove:entry=>reviewScopeContains(f.common,entry,f.broadBase,f.initialHead),proof,verifiedReceipt:'f'.repeat(64)});
 const lstat=fs.lstatSync;let reads=0;fs.lstatSync=(file,...args)=>{if(String(file).includes(path.sep+'review-settlements'+path.sep))reads++;return lstat(file,...args);};
 try{assert.deepEqual(readLedger(f.repo,['feature']),[]);assert.equal(reads,0,'ordinary scope already proves the complete carried review');}finally{fs.lstatSync=lstat;}
});

// #2432: a new first review the decision owner allowed, after the branch took base merges in, starts at a later merge base.
// Only an interval proven to be base progress (attested by merge-check) may be stepped over; branch work never leaks.
test('#2432: an attested base advance after the earlier chain is stepped over, but never branch work',t=>{
 const f=fixture(t),S=f.oldBase,T=f.oldHead,tree=f.git('rev-parse',`${S}^{tree}`);
 const make=(message,...parents)=>f.git('commit-tree',tree,...parents.flatMap(parent=>['-p',parent]),'-m',message);
 // Base commits change content, so the old and new bases are not tree-equivalent (that older rule must not decide here).
 const blob=spawnSync('git',['-C',f.repo,'hash-object','-w','--stdin'],{input:'base change\n',encoding:'utf8'}).stdout.trim();
 const baseTree=spawnSync('git',['-C',f.repo,'mktree'],{input:`100644 blob ${blob}\tbase.txt\n`,encoding:'utf8'}).stdout.trim();
 const based=(message,...parents)=>f.git('commit-tree',baseTree,...parents.flatMap(parent=>['-p',parent]),'-m',message);
 const sideA=based('base side a',S),m1=based('base merge a',S,sideA),sideB=based('base side b',S),C=based('base merge b',m1,sideB);
 const old=f.write(T,S,{covered:[]}),source={...f.source(old),committedOnly:true};
 const contains=(chainBase,initialHead,record=source,attestedBase=chainBase)=>reviewScopeContains(f.common,record,chainBase,initialHead,undefined,null,{attestedBase});
 // Given the earlier chain at T from S and main advanced S -> m1 -> C by first-parent merges,
 // when the new initial review starts at C after the branch merged C, then the earlier scope is contained.
 const merged=make('merge base into branch',T,C);
 assert.equal(contains(C,merged),true,'branch merges the advanced base after the earlier chain');
 assert.equal(contains(m1,make('merge older base into branch',T,m1)),true,'an intermediate first-parent base state');
 // The PR #2423 shape: the earlier chain's own HEAD already merged the base, and the new first review is at that HEAD.
 const oldMerged=make('merge base before the earlier re-check',T,C),fixedAfter=make('fix after the base merge',oldMerged);
 const realSource={...f.source(f.write(fixedAfter,S)),targetHead:fixedAfter,committedOnly:true};
 assert.equal(contains(C,fixedAfter,realSource),true,'the earlier chain merged the base itself; the new initial review is at the same HEAD');
 // Without merge-check's attestation of the base, the same graph is indistinguishable from a sibling branch.
 assert.equal(reviewScopeContains(f.common,source,C,merged),false,'no attestation');
 assert.equal(contains(C,merged,source,m1),false,'attested base differs from the chain base');
 assert.equal(contains(C,merged,source,'f'.repeat(40)),false,'attested base unknown');
 // Branch work is never stepped over. Branch commits change content too, so no tree-equivalence decides these.
 const branchBlob=spawnSync('git',['-C',f.repo,'hash-object','-w','--stdin'],{input:'branch change\n',encoding:'utf8'}).stdout.trim();
 const branchTree=spawnSync('git',['-C',f.repo,'mktree'],{input:`100644 blob ${branchBlob}\tbranch.txt\n`,encoding:'utf8'}).stdout.trim();
 const work=(message,...parents)=>f.git('commit-tree',branchTree,...parents.flatMap(parent=>['-p',parent]),'-m',message);
 const recorded=head=>({...f.source(f.write(head,S)),targetHead:head,committedOnly:true});
 const branchA=work('branch work after the earlier scope base',T),branchHead=work('branch head',branchA);
 assert.equal(contains(branchA,work('later',branchHead),recorded(branchHead)),false,'a commit of the branch itself as the new base');
 const ownMerge=based('branch merges base',branchA,C),afterOwnMerge=work('work after own merge',ownMerge);
 assert.equal(contains(ownMerge,work('later',afterOwnMerge),recorded(afterOwnMerge)),false,'the branch’s own base-merge commit as the new base');
 const baseTookBranch=based('base merged a branch commit',m1,branchA);
 assert.equal(contains(baseTookBranch,work('merge',branchHead,baseTookBranch),recorded(branchHead)),false,'base merged a reviewed branch commit');
 const fastForward=based('base fast-forwarded onto the branch and advanced',branchA);
 assert.equal(contains(fastForward,work('merge',branchHead,fastForward),recorded(branchHead)),false,'base fast-forwarded onto a reviewed branch commit');
 const feature=work('sub-branch work',S),branchWithFeature=work('branch merges sub-branch',T,feature),baseWithFeature=based('base merges the same sub-branch',S,feature);
 // The base took that history in through its own first-parent merge, and merge-check attests the base: it is the base's
 // content, not branch work (the branch's first-parent commits are checked apart).
 assert.equal(contains(baseWithFeature,work('merge',branchWithFeature,baseWithFeature),recorded(branchWithFeature)),true,'other history shared with the branch only through a side parent');
 const branchMergedBase=work('branch merges m1',branchA,m1);
 assert.equal(contains(C,work('merge',branchMergedBase,C),recorded(branchMergedBase)),true,'branch work with an earlier base merge is still contained');
 // The base history must contain S on its first-parent line.
 const rewritten=based('rewritten base',f.broadBase),rewrittenTip=based('rewritten merge',rewritten,based('side',f.broadBase));
 assert.equal(contains(rewrittenTip,make('merge',T,rewrittenTip)),false,'base rewritten (force-push) without S');
 const secondParentOnly=based('S only via a side parent',rewritten,S);
 assert.equal(contains(secondParentOnly,make('merge',T,secondParentOnly)),false,'S reachable only through a second parent');
 assert.equal(contains(C,make('merge',f.other,C)),false,'the new review does not contain the earlier reviewed HEAD');
 assert.equal(contains(C,merged,{...source,committedOnly:false}),false,'unclean earlier scope');
 // A shallow or grafted history cannot prove the interval.
 fs.writeFileSync(path.join(f.common,'shallow'),`${f.broadBase}\n`);
 assert.equal(contains(C,merged),false,'shallow repository');
 fs.rmSync(path.join(f.common,'shallow'));
 fs.mkdirSync(path.join(f.common,'info'),{recursive:true});fs.writeFileSync(path.join(f.common,'info','grafts'),`${sideB}\n`);
 assert.equal(contains(C,merged),false,'grafted history');
 fs.rmSync(path.join(f.common,'info','grafts'));
 assert.equal(contains(C,merged),true,'unchanged after the shallow and graft markers are gone');
});

// A branch merged another branch's tip as a side parent, and the base later merged a descendant of that tip, so the
// earlier reviewed HEAD and the attested base share two merge bases (the scope base and the other branch's tip).
// That history is the base's own content; only the branch's own first-parent commits may never be stepped over.
test('two merge bases: history the branch took in from another branch that later reached the base is stepped over, branch work is not',t=>{
 const f=fixture(t),S=f.oldBase,T=f.oldHead;
 const tree=text=>{const blob=spawnSync('git',['-C',f.repo,'hash-object','-w','--stdin'],{input:text,encoding:'utf8'}).stdout.trim();return spawnSync('git',['-C',f.repo,'mktree'],{input:`100644 blob ${blob}\tf.txt\n`,encoding:'utf8'}).stdout.trim();};
 const commit=(text,message,...parents)=>f.git('commit-tree',tree(text),...parents.flatMap(parent=>['-p',parent]),'-m',message);
 const recorded=head=>({...f.source(f.write(head,S)),targetHead:head,committedOnly:true});
 const contains=(chainBase,initialHead,record,attestedBase=chainBase)=>reviewScopeContains(f.common,record,chainBase,initialHead,undefined,null,{attestedBase});
 const mergeBases=(a,b)=>f.git('merge-base','--all',a,b).split('\n').filter(Boolean).sort();
 // Given another branch forked before the scope base S, the PR branch merged its tip X as a side parent (oldHead), and
 // the base advanced from S by a first-parent merge of X's descendant (C),
 const X=commit('other branch','other branch work',f.broadBase),X2=commit('other branch later','other branch later',X);
 const oldHead=commit('branch','branch merges the other branch',T,X);
 const advanced=commit('base','base merge',S,commit('base side','base side',S)),C=commit('base 2','base merges the other branch',advanced,X2);
 assert.deepEqual(mergeBases(oldHead,C),[S,X].sort(),'two merge bases, as on the real PR');
 const record=recorded(oldHead),initialHead=commit('branch 2','branch merges the base',oldHead,C);
 // when the new first review starts at the attested merge base C, then the earlier scope is contained.
 assert.equal(contains(C,initialHead,record),true,'the other branch history is in the attested base');
 assert.equal(contains(C,commit('fix','fix',initialHead),record),true,'a later first review HEAD');
 // Without merge-check's attestation, or with another attested base, the same graph is refused.
 assert.equal(reviewScopeContains(f.common,record,C,initialHead),false,'no attestation');
 assert.equal(contains(C,initialHead,record,advanced),false,'attested base differs from the chain base');
 // The new review must contain the earlier reviewed HEAD.
 assert.equal(contains(C,commit('unrelated','merge other',f.other,C),record),false,'the new review does not contain the earlier reviewed HEAD');
 // Branch work never leaks, also with two merge bases: the branch's own first-parent commit O reached the base too.
 const O=commit('own','branch own work',T),ownHead=commit('own merge','branch merges the other branch',O,X);
 const tookOwn=commit('base 3','base merges the other branch',commit('base own','base took branch work',advanced,O),X2);
 assert.deepEqual(mergeBases(ownHead,tookOwn),[O,X].sort(),'two merge bases, one of them branch work');
 assert.equal(contains(tookOwn,commit('branch 3','branch merges the base',ownHead,tookOwn),recorded(ownHead)),false,'a branch commit in the base');
 // The base must still have advanced from S along its first-parent line.
 const sideOnly=commit('base 4','S only via a side parent',commit('rewritten','rewritten base',f.broadBase),S),viaSide=commit('base 5','merge',sideOnly,X2);
 assert.equal(contains(viaSide,commit('branch 4','merge',oldHead,viaSide),record),false,'S reachable only through a side parent');
});

// #2502: another change took the earlier reviewed HEAD into the base, and the new first review starts at the PR's merge
// base after it. None of the earlier committed scope is in this PR's diff any more; the new first review judged every
// carried finding at its HEAD, which contains that scope. Only the attested merge base (merge-check) may establish this.
test('#2502: an earlier reviewed HEAD that the attested base took in is contained; part of it, or an unattested base, is not',t=>{
 const f=fixture(t),S=f.oldBase,T=f.oldHead;
 const blob=text=>spawnSync('git',['-C',f.repo,'hash-object','-w','--stdin'],{input:text,encoding:'utf8'}).stdout.trim();
 const tree=(...files)=>spawnSync('git',['-C',f.repo,'mktree'],{input:files.map(([name,text])=>`100644 blob ${blob(text)}\t${name}\n`).join(''),encoding:'utf8'}).stdout.trim();
 const make=(files,message,...parents)=>f.git('commit-tree',tree(...files),...parents.flatMap(parent=>['-p',parent]),'-m',message);
 // Given main advanced from S and another PR merged the earlier reviewed HEAD T into main (B),
 const side=make([['side.txt','base']],'base side',S),advanced=make([['side.txt','base']],'base merge',S,side);
 const B=make([['side.txt','base'],['old.txt','old']],'another PR merged T',advanced,T);
 // when this branch continues from B (a merge of B, then a fix), and the new first review starts at B,
 const merged=make([['side.txt','base'],['old.txt','old']],'merge base into branch',T,B),fixed=make([['side.txt','base'],['old.txt','old'],['fix.txt','fix']],'fix',merged);
 const source={...f.source(f.write(T,S)),committedOnly:true};
 const contains=(chainBase,initialHead,record=source,attestedBase=chainBase)=>reviewScopeContains(f.common,record,chainBase,initialHead,undefined,null,{attestedBase});
 // then the earlier scope is in the base, and the carried review covers it.
 assert.equal(contains(B,fixed),true,'the attested base took the earlier reviewed HEAD in');
 assert.equal(contains(B,merged),true,'the new first review at the merge of the base');
 assert.equal(contains(T,fixed),true,'the attested merge base is the earlier reviewed HEAD itself');
 // Without merge-check's attestation, a commit that contains T may be a sibling branch, not the base.
 assert.equal(reviewScopeContains(f.common,source,B,fixed),false,'no attestation');
 assert.equal(contains(B,fixed,source,advanced),false,'attested base differs from the chain base');
 // Only the whole earlier scope in the base counts: a base that took a commit before T keeps the earlier refusal.
 const work=make([['work.txt','work']],'branch work',S),head=make([['work.txt','work'],['head.txt','head']],'branch head',work);
 const partial=make([['side.txt','base'],['work.txt','work']],'base took part of the branch',advanced,work);
 const recorded={...f.source(f.write(head,S)),targetHead:head,committedOnly:true};
 assert.equal(contains(partial,make([['side.txt','base'],['work.txt','work'],['head.txt','head']],'merge',head,partial),recorded),false,'part of the earlier scope in the base');
 assert.equal(contains(B,fixed,{...source,committedOnly:false}),false,'an earlier review of uncommitted changes is not in the base');
 assert.equal(contains(B,B,source),false,'the new review must start before its own HEAD');
 assert.equal(contains(B,make([['other.txt','other']],'unrelated',S)),false,'the new review HEAD must contain the base');
});
