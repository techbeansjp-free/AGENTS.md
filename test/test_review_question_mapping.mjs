import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {WAIT_BOUND_MS} from './helpers/load-bounds.mjs';
import {publishSource,spawnPeer,waitForFile} from './helpers/peer-file.mjs';
import {prReviewBranches,questionRecordsInRange,rememberQuestionHead} from '../src/review-ledger.mjs';
import {verifyRetainedSplitSnapshots} from '../src/review-evidence.mjs';
import {ISOLATED_GIT_ARGS,isolatedGitEnv} from '../src/source-limits.mjs';

function fixture(t){
 const repo=tempDir('asc-question-mapping-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...ISOLATED_GIT_ARGS,...args],{encoding:'utf8',env:isolatedGitEnv()});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('config','commit.gpgsign','false');git('remote','add','origin','https://github.com/o/r.git');
 const commit=name=>{git('commit','--allow-empty','-m',name);return git('rev-parse','HEAD');};
 const base=commit('base');
 const record=(head,branch,source,extra={})=>rememberQuestionHead(path.join(repo,'.git'),head,source.repeat(64),branch,{count:1,result:'Q1 reach',committedOnly:true,...extra});
 const map=head=>prReviewBranches(repo,'o/r','published-topic',{head,base});
 const tracks=(name,head)=>{git('update-ref',`refs/remotes/origin/${name}`,head);git('config','branch.local-topic.remote','origin');git('config','branch.local-topic.merge',`refs/heads/${name}`);};
 return {repo,git,commit,record,map,tracks,base};
}

test('H2: question-only ancestor on an unmapped local topic cannot disappear when its PR branch has a different name',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');
 const asked=f.commit('question review'),head=f.commit('later commit');f.record(asked,'local-topic','a');
 assert.throws(()=>f.map(head),error=>error.code==='ASC_CHAIN_UNREADABLE'&&error.message.includes('review questions'));
 assert.equal(questionRecordsInRange(f.repo,head,f.base,['local-topic']).length,1);
 f.tracks('published-topic',head);
 assert.deepEqual(f.map(head).branches,['local-topic']);
 assert.equal(questionRecordsInRange(f.repo,head,f.base,f.map(head).branches).length,1);
 f.tracks('different-topic',head);
 assert.deepEqual(f.map(head).branches,['published-topic']);
 assert.equal(questionRecordsInRange(f.repo,head,f.base,f.map(head).branches).length,0,'explicitly independent remote mapping excludes the other topic');
});

test('H2: unknown question ownership after an amend is refused while base and unrelated branch questions stay independent',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');
 const previous=f.commit('old topic');f.record(previous,'local-topic','b');
 f.git('reset','--hard',f.base);const head=f.commit('rewritten topic');
 assert.throws(()=>f.map(head),error=>error.code==='ASC_CHAIN_UNREADABLE');
 f.tracks('published-topic',head);
 f.git('switch','-c','unrelated',f.base);f.record(f.commit('unrelated question'),'unrelated','c');
 f.git('branch','base-topic',f.base);f.record(f.base,'base-topic','d');
 assert.deepEqual(f.map(head).branches,['local-topic']);
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,f.map(head).branches).map(record=>record.source),['b'.repeat(64)]);
});

test('H2: detached questions associated with an unmapped relevant local branch also require its PR mapping',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');const target=f.commit('detached review');
 f.record(target,null,'e',{detachedBranches:['local-topic']});const head=f.commit('later commit');
 assert.throws(()=>f.map(head),error=>error.code==='ASC_CHAIN_UNREADABLE'&&error.message.includes('review questions'));
 f.tracks('published-topic',head);
 assert.equal(questionRecordsInRange(f.repo,head,f.base,f.map(head).branches).length,1);
});

test('#2428: a question record of an earlier review whose only question line is 0 件。 does not hold the merge-check questions gate; real ones still do',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');
 const zero=line=>`## ASC questions\n${line}\n\n## ASC findings\nNone\n\nASC-REVIEW high=0 medium=0 low=0 question=0\n`;
 f.record(f.commit('zero count'),'local-topic','a',{result:zero('0 件。')});
 const head=f.commit('later commit');
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']),[]);
 // The same zero count with a verdict counting a question, or a question that mentions 0件, stays.
 f.record(f.commit('mismatch'),'local-topic','b',{result:zero('0 件。').replace('question=0','question=1')});
 f.record(f.commit('real'),'local-topic','c',{result:zero('0件になる理由は？')});
 assert.deepEqual(questionRecordsInRange(f.repo,f.commit('tip'),f.base,['local-topic']).map(record=>record.source).sort(),['b'.repeat(64),'c'.repeat(64)]);
});

test('H2: legacy question markers are scoped to the PR range and must remain regular files',t=>{
 const f=fixture(t),common=path.join(f.repo,'.git');
 rememberQuestionHead(common,f.base);
 f.git('switch','-c','local-topic');const asked=f.commit('question');rememberQuestionHead(common,asked);
 const head=f.commit('later');f.git('switch','-c','other',f.base);const unrelated=f.commit('other');rememberQuestionHead(common,unrelated);
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']),[{head:asked,source:null}]);
 const marker=path.join(common,'asc-review-open','question-heads',asked);fs.rmSync(marker);fs.mkdirSync(marker);
 assert.throws(()=>questionRecordsInRange(f.repo,head,f.base,['local-topic']),error=>error.code==='ASC_CHAIN_BROKEN');
});


test('question publication is atomic and recoverable when its original write is interrupted',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');const head=f.commit('question');
 const link=fs.linkSync;t.mock.method(fs,'linkSync',()=>{throw Object.assign(Error('interrupted publication'),{code:'EIO'});});
 assert.throws(()=>f.record(head,'local-topic','a'),/interrupted publication/);
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']),[]);
 fs.linkSync=link;f.record(head,'local-topic','a');
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']).map(record=>record.source),['a'.repeat(64)]);
});

test('a detached question with a known owner remains owed after its old commit is collected',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');const old=f.commit('old review');f.record(old,null,'a',{detachedBranches:['local-topic']});
 f.git('commit','--amend','--allow-empty','-m','amended');const head=f.git('rev-parse','HEAD');
 f.git('reflog','expire','--expire=now','--expire-unreachable=now','--all');f.git('gc','--prune=now');
 const missing=spawnSync('git',['-C',f.repo,'cat-file','-e',`${old}^{commit}`],{encoding:'utf8'});assert.notEqual(missing.status,0);
 assert.equal(questionRecordsInRange(f.repo,head,f.base,['local-topic']).length,1);assert.equal(questionRecordsInRange(f.repo,head,f.base,['unrelated']).length,0);
});

test('a process interrupted at question publication leaves no partial record and a fresh writer can recover',async t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');const head=f.commit('review');f.record(head,'local-topic','a');
 const marker=path.join(f.repo,'publication-ready'),common=path.join(f.repo,'.git'),module=new URL('../src/review-ledger.mjs',import.meta.url).href;
 const script=`import fs from 'node:fs';import {rememberQuestionHead} from ${JSON.stringify(module)};
const [common,head,marker]=process.argv.slice(1);
fs.linkSync=()=>{${publishSource('marker',"'ready'")};Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,${WAIT_BOUND_MS});throw Error('publication was not interrupted');};
rememberQuestionHead(common,head,'b'.repeat(64),'local-topic',{count:1,result:'Q1 reach',committedOnly:true});`;
 const logs=tempDir('asc-question-writer-');t.after(()=>fs.rmSync(logs,{recursive:true,force:true}));
 const {child,output}=spawnPeer(process.execPath,['--input-type=module','-e',script,common,head,marker],{},path.join(logs,'writer.err'));
 const stopped=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}));});
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');await stopped;});
 // #2427: a wait for a state with the bound for a stuck run (WAIT_BOUND_MS), not a fixed few seconds a loaded machine can
 // pass; #2449: a writer that ends first fails the wait at once with its exit and stderr
 await waitForFile(marker,{what:'the independent writer reached the actual publication boundary',peer:child,output});
 // This reader runs in a different process from the blocked writer and sees only the already published question.
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']).map(record=>record.source),['a'.repeat(64)]);
 child.kill('SIGKILL');assert.equal((await stopped).signal,'SIGKILL');
 f.record(head,'local-topic','b');assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']).map(record=>record.source).sort(),['a'.repeat(64),'b'.repeat(64)]);
 assert.doesNotThrow(()=>f.record(head,'local-topic','b'));
 assert.throws(()=>f.record(head,'local-topic','b',{result:'Changed question'}),/immutable identity/);
 assert.equal(questionRecordsInRange(f.repo,head,f.base,['local-topic']).find(record=>record.source==='b'.repeat(64)).result,'Q1 reach');
});

test('a new question after branch mapping invalidates its earlier snapshot and a write during reading is detected',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');const head=f.commit('question');f.tracks('published-topic',head);f.record(head,'local-topic','a');
 const mapping=f.map(head);f.record(head,'local-topic','b');
 assert.throws(()=>questionRecordsInRange(f.repo,head,f.base,mapping.branches,{expectedInventory:mapping.questionInventory}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 const mapped=f.map(head);const read=fs.readFileSync;let published=false;
 t.mock.method(fs,'readFileSync',function(file,...args){if(!published&&String(file).endsWith(`${'a'.repeat(64)}.json`)){published=true;f.record(head,'local-topic','c');}return read.call(fs,file,...args);});
 assert.throws(()=>questionRecordsInRange(f.repo,head,f.base,mapped.branches,{expectedInventory:mapped.questionInventory}),error=>error.code==='ASC_CHAIN_UNREADABLE');
 assert.equal(published,true);assert.equal(questionRecordsInRange(f.repo,head,f.base,f.map(head).branches).length,3);
});
test('a completed question read retains the inventory and record bytes until final acceptance',t=>{
 const f=fixture(t);f.git('switch','-c','local-topic');const head=f.commit('question');f.tracks('published-topic',head);f.record(head,'local-topic','a');
 const capture=()=>{const snapshots=new Map(),mapped=prReviewBranches(f.repo,'o/r','published-topic',{head,base:f.base,snapshots});assert.equal(questionRecordsInRange(f.repo,head,f.base,mapped.branches,{expectedInventory:mapped.questionInventory,snapshots}).length,1);assert.doesNotThrow(()=>verifyRetainedSplitSnapshots(snapshots));return snapshots;};
 const snapshots=capture();f.record(head,'local-topic','b');assert.throws(()=>verifyRetainedSplitSnapshots(snapshots),/inventory changed during validation/);
 const common=path.join(f.repo,'.git','asc-review-open','question-evidence',head),newFile=path.join(common,`${'b'.repeat(64)}.json`);fs.unlinkSync(newFile);
 const stable=capture(),file=path.join(common,`${'a'.repeat(64)}.json`),original=fs.readFileSync(file);fs.appendFileSync(file,' ');
 assert.throws(()=>verifyRetainedSplitSnapshots(stable),/evidence changed during validation/);fs.writeFileSync(file,original);capture();
});
