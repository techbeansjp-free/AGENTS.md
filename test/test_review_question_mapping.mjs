import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {prReviewBranches,questionRecordsInRange,rememberQuestionHead} from '../src/review-ledger.mjs';

function fixture(t){
 const repo=tempDir('asc-question-mapping-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const git=(...args)=>{const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim();};
 git('init','-q','-b','main');git('config','user.email','t@example.com');git('config','user.name','t');git('remote','add','origin','https://github.com/o/r.git');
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

test('H2: legacy question markers are scoped to the PR range and must remain regular files',t=>{
 const f=fixture(t),common=path.join(f.repo,'.git');
 rememberQuestionHead(common,f.base);
 f.git('switch','-c','local-topic');const asked=f.commit('question');rememberQuestionHead(common,asked);
 const head=f.commit('later');f.git('switch','-c','other',f.base);const unrelated=f.commit('other');rememberQuestionHead(common,unrelated);
 assert.deepEqual(questionRecordsInRange(f.repo,head,f.base,['local-topic']),[{head:asked,source:null}]);
 const marker=path.join(common,'asc-review-open','question-heads',asked);fs.rmSync(marker);fs.mkdirSync(marker);
 assert.throws(()=>questionRecordsInRange(f.repo,head,f.base,['local-topic']),error=>error.code==='ASC_CHAIN_BROKEN');
});
