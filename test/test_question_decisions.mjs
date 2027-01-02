// #2493: the decisions that settle a question for the Reviewer are read with merge-check's validator from the one open
// PR of the branch; anything not read, and every decision that is not a valid 対象外 or 保留, leaves the question undecided.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import {settledQuestionDecisions,githubComRunner,readOnlyGh} from '../src/question-decisions.mjs';

const source='a'.repeat(64),id=`r0-${source}-Q1`,questions=[{id,source,raisedAt:'2026-12-01T00:00:00Z'}];
const comment=(n,decision,{as='MEMBER',at='2026-12-02T00:00:00Z'}={})=>({id:n,user:{id:5,login:'owner'},created_at:at,updated_at:at,author_association:as,body:`asc-question-decision ${id} ${decision}\nasc-question-source ${id} ${source}\n`});
const gh=(comments,pulls=[{number:7,head:{ref:'fix/x',repo:{full_name:'o/r'}}}])=>args=>{
 const route=args[1];
 if(route.startsWith('repos/o/r/pulls?')){assert(route.includes(`head=${encodeURIComponent('o:fix/x')}`),route);return pulls;}
 if(route==='repos/o/r/issues/7')return {comments:comments.length};
 if(route.startsWith('repos/o/r/issues/7/comments?'))return comments;
 throw Error(`unexpected ${route}`);
};
const decided=(...args)=>[...settledQuestionDecisions(...args).decided.values()].map(d=>d.decision);

test('#2493: only a valid 対象外 or 保留 settles a question; the newest decision wins',()=>{
 assert.deepEqual(decided(gh([comment(1,'対象外')]),'o/r','fix/x',questions),['対象外']);
 assert.deepEqual(decided(gh([comment(1,'保留')]),'o/r','fix/x',questions),['保留']);
 assert.deepEqual(decided(gh([comment(1,'対象内')]),'o/r','fix/x',questions),[]);
 assert.deepEqual(decided(gh([comment(1,'対象外',{as:'CONTRIBUTOR'})]),'o/r','fix/x',questions),[]);
 assert.deepEqual(decided(gh([comment(1,'対象外',{at:'2026-11-30T00:00:00Z'})]),'o/r','fix/x',questions),[]);
 assert.deepEqual(decided(gh([comment(1,'対象外'),comment(2,'対象内',{at:'2026-12-03T00:00:00Z'})]),'o/r','fix/x',questions),[],'a later 対象内 replaces 対象外');
 assert.deepEqual(decided(gh([comment(1,'対象外'),comment(2,'保留')]),'o/r','fix/x',questions),[],'a conflict at the same time decides nothing');
});
test('#2493: no single open PR, or an error, decides nothing and does not throw',()=>{
 const other={number:8,head:{ref:'fix/x',repo:{full_name:'fork/r'}}};
 const own=n=>({number:n,head:{ref:"fix/x",repo:{full_name:"o/r"}}});
 // No PR yet is quiet (a review before the PR); two PRs of the branch are named.
 for(const [pulls,note] of [[[],false],[[other],false],[{},false],[[own(7),own(9)],true]]){
  const r=settledQuestionDecisions(gh([comment(1,"対象外")],pulls),"o/r","fix/x",questions);assert.equal(r.decided.size,0);assert.equal(Boolean(r.note),note,JSON.stringify(pulls));
 }
 const r=settledQuestionDecisions(()=>{throw Error('offline');},'o/r','fix/x',questions);assert.equal(r.decided.size,0);assert.match(r.note,/offline/);
 assert.deepEqual(settledQuestionDecisions(()=>{throw Error('not called');},'o/r','fix/x',[]),{decided:new Map(),findings:new Map(),note:null});
});
// (CodeRabbit on cc29f809f) The repository from origin and the API's full_name may differ in case only: still the same
// repository (GitHub names are case-insensitive); the branch is still matched exactly.
test('#2493: the PR of the branch is found whatever the case of the repository name',()=>{
 const pulls=(full,ref='fix/x')=>[{number:7,head:{ref,repo:{full_name:full}}}];
 assert.deepEqual(decided(gh([comment(1,'対象外')],pulls('O/R')),'o/r','fix/x',questions),['対象外']);
 assert.deepEqual(decided(gh([comment(1,'対象外')],pulls('o/r','FIX/x')),'o/r','fix/x',questions),[],'the branch stays exact');
 assert.deepEqual(decided(gh([comment(1,'対象外')],[{number:7,head:{ref:'fix/x',repo:{full_name:null}}}]),'o/r','fix/x',questions),[]);
});
// (CodeRabbit on cc29f809f) GH_HOST naming an Enterprise host does not move host-session's reads: every api call names
// github.com.
test('#2493: the gh reads always name github.com, and the read-only check is kept',()=>{
 const seen=[];const spawn=(cmd,args)=>{seen.push([cmd,...args]);return {status:0,stdout:'{}',stderr:''};};
 const gh=readOnlyGh(githubComRunner(spawn));
 gh(['api','repos/o/r/pulls?state=open']);gh(['api','graphql','-f','query={viewer{login}}']);
 assert.deepEqual(seen.map(a=>a.slice(0,4)),[['gh','api','--hostname','github.com'],['gh','api','--hostname','github.com']]);
 assert.deepEqual(seen.map(a=>a[4]),['repos/o/r/pulls?state=open','graphql']);
 assert.throws(()=>gh(['api','-X','POST','repos/o/r/issues']),/not read-only/);assert.equal(seen.length,2);
});
// A command without --hostname (not `gh api`) is pointed at github.com by GH_HOST in the child's environment, and the
// caller's environment is otherwise passed on.
test('the github.com runner gives GH_HOST=github.com to every gh it starts',()=>{
 const seen=[];const spawn=(cmd,args,options)=>{seen.push({args,env:options.env});return {status:0,stdout:'{}',stderr:''};};
 const run=githubComRunner(spawn,{GH_HOST:'ghe.example.com',KEEP:'1'});
 run(['pr','view','7']);run(['api','repos/o/r']);
 assert.deepEqual(seen.map(s=>s.args),[['pr','view','7'],['api','--hostname','github.com','repos/o/r']]);
 assert.deepEqual(seen.map(s=>[s.env.GH_HOST,s.env.KEEP]),[['github.com','1'],['github.com','1']]);
});

// #2910 (review M1): the batch of the github.com runner starts real gh processes (a fake gh on PATH here) with the same
// --hostname github.com and GH_HOST=github.com as one call, the caller's environment otherwise passed on, in order.
test('#2910: the github.com runner batch names github.com in every gh it starts, as one call does',{skip:process.platform==='win32'},t=>{
 const dir=tempDir('asc-gh-batch-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'gh'),`#!${process.execPath}\nprocess.stdout.write(JSON.stringify({argv:process.argv.slice(2),host:process.env.GH_HOST,keep:process.env.KEEP}));\n`,{mode:0o755});
 const run=githubComRunner(spawnSync,{...process.env,PATH:`${dir}${path.delimiter}${process.env.PATH}`,GH_HOST:'ghe.example.com',KEEP:'1'});
 assert.equal(typeof run.batch,'function');
 const answers=run.batch([['api','repos/o/r/pulls/7'],['api','graphql','-f','query={viewer{login}}']]);
 assert.deepEqual(answers.map(a=>[a.status,JSON.parse(a.stdout)]),[
  [0,{argv:['api','--hostname','github.com','repos/o/r/pulls/7'],host:'github.com',keep:'1'}],
  [0,{argv:['api','--hostname','github.com','graphql','-f','query={viewer{login}}'],host:'github.com',keep:'1'}]]);
 // A runner given another spawn (a test's) has no batch: every call goes through that spawn.
 assert.equal(githubComRunner(()=>({status:0,stdout:'{}',stderr:''})).batch,undefined);
});

// #2617: the parent's reasons for in-scope questions, read from the PR body (never from asc-question-decision lines).
test('#2617: inScopeReasons reads "asc-question <id> 対象内: <reason>" from the one open PR body of the branch',async()=>{
 const {inScopeReasons,IN_SCOPE_REASON_MAX}=await import('../src/question-decisions.mjs');
 const gh=(body,pulls)=>args=>{assert.match(args[1],/^repos\/o\/r\/pulls\?state=open&head=o%3Awork&/);return pulls??[{number:3,body,head:{ref:'work',repo:{full_name:'o/r'}}}];};
 const read=(body,ids=['r0-Q1','r0-Q2'],pulls)=>inScopeReasons(gh(body,pulls),'o/r','work',ids);
 const body=['asc-question r0-Q1 対象内: Issue が求めている','- asc-question r0-Q2 対象内','asc-question r0-Q3 対象内: 渡していない質問','`asc-question r0-Q4 対象内: 例の行`'].join('\n');
 assert.deepEqual([...read(body,['r0-Q1','r0-Q2','r0-Q4']).reasons],[['r0-Q1','Issue が求めている']]);
 assert.deepEqual([...read('asc-question r0-Q1 対象内： 全角のコロン').reasons],[['r0-Q1','全角のコロン']]);
 // Not a reason: a decision-owner line, 未確認's places, a record given twice.
 assert.equal(read('asc-question-decision r0-Q1 対象内: 判断者の行').reasons.size,0);
 assert.equal(read('asc-question r0-Q1 未確認 探した場所: Issue').reasons.size,0);
 const twice=read('asc-question r0-Q1 対象内: a\nasc-question r0-Q1 対象内: b');
 assert.equal(twice.reasons.size,0);assert.match(twice.note,/r0-Q1 is recorded more than once/);
 // Bounded length.
 const long=read(`asc-question r0-Q1 対象内: ${'x'.repeat(IN_SCOPE_REASON_MAX+10)}`).reasons.get('r0-Q1');
 assert(long.startsWith('x'.repeat(IN_SCOPE_REASON_MAX))&&long.endsWith(`(cut at ${IN_SCOPE_REASON_MAX} characters)`));
 // No PR yet, two PRs, a null body, an unreadable PR: no reason, never a throw.
 assert.match(read('',['r0-Q1'],[]).note,/no open PR of work in o\/r yet/);
 const two=[{number:3,body:'',head:{ref:'work',repo:{full_name:'o/r'}}},{number:4,body:'',head:{ref:'work',repo:{full_name:'o/r'}}}];
 assert.match(read('',['r0-Q1'],two).note,/2 open PRs/);
 assert.deepEqual(read(null).reasons.size,0);
 const fork=[{number:3,body:'asc-question r0-Q1 対象内: fork',head:{ref:'work',repo:{full_name:'x/r'}}}];
 assert.equal(read('',['r0-Q1'],fork).reasons.size,0);
 const failing=inScopeReasons(()=>{throw Error('offline');},'o/r','work',['r0-Q1']);
 assert.equal(failing.reasons.size,0);assert.match(failing.note,/offline/);
 assert.deepEqual(inScopeReasons(()=>{throw Error('not called');},'o/r','work',[]),{reasons:new Map(),note:null});
});
