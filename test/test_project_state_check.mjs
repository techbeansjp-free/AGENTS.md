import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {projectStateCheck,bodyDependencies,parseArgs,render} from '../scripts/project-state-check.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();
const script=fileURLToPath(new URL('../scripts/project-state-check.mjs',import.meta.url));
// #2003 K2: the Project #8 state check, against a fake gh answering by query. Each test changes one fact.
const REPO='o/r',OPTIONS={owner:'o',project:8,repo:REPO,repoRoot:'/repo'};
const DEPS='## 依存と未決\n\n';

function issue(number,state,status,extra={}){
 return {number,state,status,body:extra.body??'## 目的\n\nx',blockedBy:extra.blockedBy??[],prs:extra.prs??[],branches:extra.branches??[],archived:extra.archived??false,pullRequest:extra.pullRequest??false};
}
// A consistent project: done work is closed, Ready has no open blocker, In progress has a worktree, Backlog waits on an open Issue.
function world(){
 return {
  options:['Backlog','Ready','In progress','In review','Done'],
  items:[issue(1,'CLOSED','Done'),issue(2,'OPEN','Ready'),issue(3,'OPEN','In progress'),issue(4,'OPEN','Backlog',{blockedBy:[[2,'OPEN']],body:`${DEPS}- #2 が先`}),issue(5,'OPEN','In review',{blockedBy:[[1,'CLOSED']],body:`${DEPS}#1`})],
  page:2,openPrs:[],worktrees:['main','feature/3-x'],refs:{}
 };
}
function node(w,i){
 if(i.redacted)return {id:`I${i.number}`,isArchived:false,type:'REDACTED',fieldValueByName:null,content:null};
 if(i.pullRequest)return {id:`P${i.number}`,isArchived:false,type:'PULL_REQUEST',fieldValueByName:null,content:{__typename:'PullRequest'}};
 const conn=(list,total=list.length)=>({totalCount:total,nodes:list});
 return {id:`I${i.number}`,isArchived:i.archived,type:'ISSUE',fieldValueByName:i.status===null?null:{__typename:'ProjectV2ItemFieldSingleSelectValue',name:i.status},
  content:{__typename:'Issue',number:i.number,title:`t${i.number}`,state:i.state,body:i.body,repository:{nameWithOwner:REPO},
   blockedBy:conn([...i.blockedBy.map(([n,s])=>({number:n,state:s,repository:{nameWithOwner:REPO}})),...(i.blockerNull?[null]:[])],i.blockedTotal),
   closedByPullRequestsReferences:conn(i.prs.map(p=>typeof p==='number'?{number:p,state:'OPEN'}:p),i.prsTotal),linkedBranches:conn(i.branches.map(name=>({ref:{name}})),i.branchesTotal)}};
}
function runner(w,log=[]){
 return args=>{
  log.push(args);
  const ok=data=>({status:0,stdout:typeof data==='string'?data:JSON.stringify(data),stderr:''});
  if(w.fail?.(args))return {status:1,stdout:'',stderr:'HTTP 502'};
  const q=args[3]??'';
  if(q.includes('projectV2(number:')){
   if(w.raw)return ok(w.raw);
   const after=/after:"(\d+)"/.exec(q)?.[1],start=after?Number(after):0,size=w.page;
   const nodes=w.items.slice(start,start+size).map(i=>node(w,i)),next=start+nodes.length<w.items.length;
   const cursor=w.cursor?w.cursor(start):next?String(start+nodes.length):null;
   return ok({data:{organization:{projectV2:{title:'P',field:w.options?{__typename:'ProjectV2SingleSelectField',options:w.options.map(name=>({name}))}:null,
    items:{totalCount:w.total?w.total(start):w.items.length,pageInfo:{hasNextPage:w.hasNext?.(start)??next,endCursor:cursor},nodes:w.drop?.(start,nodes)??nodes}}}}});
  }
  if(q.includes('pullRequests(states:OPEN'))return ok({data:{repository:{pullRequests:{totalCount:w.openPrsTotal??w.openPrs.length,pageInfo:{hasNextPage:false,endCursor:null},nodes:w.openPrs}}}});
  if(q.includes('issueOrPullRequest')){
   // Like GitHub: a missing number nulls its field and fails the whole query (gh exits 1).
   const repo=/repository\(owner:"([^"]+)",name:"([^"]+)"\)/.exec(q).slice(1).join('/'),repository={};let missing=false;
   for(const m of q.matchAll(/n(\d+):issueOrPullRequest/g)){const r=w.refs[repo===REPO?m[1]:`${repo}#${m[1]}`];if(r===undefined)missing=true;repository[`n${m[1]}`]=r===undefined?null:r==='PR'?{__typename:'PullRequest'}:{__typename:'Issue',state:r};}
   return missing?{status:1,stdout:JSON.stringify({data:{repository}}),stderr:'Could not resolve to an issue or pull request'}:ok({data:{repository}});
  }
  return {status:1,stdout:'',stderr:`unknown query ${q.slice(0,80)}`};
 };
}
const git=w=>args=>{
 assert.deepEqual(args,['-C','/repo','worktree','list','--porcelain']);
 if(w.gitFails)return {status:128,stdout:'',stderr:'not a git repository'};
 return {status:0,stdout:w.worktrees.map((b,i)=>`worktree /repo/${i}\nHEAD ${'a'.repeat(40)}\nbranch refs/heads/${b}\n`).join('\n'),stderr:''};
};
const run=(w,log)=>projectStateCheck(OPTIONS,{runner:runner(w,log),git:git(w)});
const kinds=list=>list.map(f=>`${f.kind} ${f.issue}`);

test('a consistent project passes over several pages with read-only gh calls only',()=>{
 const w=world(),log=[],result=run(w,log);
 assert.equal(result.passed,true,JSON.stringify(result));
 assert.deepEqual(result.errors,[]);
 assert.equal(result.counts.issues,5);assert.deepEqual(result.counts.byStatus,{Done:1,Ready:1,'In progress':1,Backlog:1,'In review':1});
 assert.equal(log.filter(a=>a[3].includes('projectV2(number:')).length,3,'5 items in pages of 2');
 assert.equal(result.ghCalls,log.length);
 // Written independently of the implementation: every call is a GraphQL query, never a mutation or a REST write.
 for(const args of log){assert.deepEqual(args.slice(0,3),['api','graphql','-f']);assert.match(args[3],/^query=\{/);assert.doesNotMatch(args[3],/mutation/);}
 assert.deepEqual(kinds(result.warnings),[]);
});

test('each observable contradiction is an error and fails the check',()=>{
 const cases=[
  ['closedNotDone o/r#3',w=>{w.items[2].state='CLOSED';}],// #1933: closed and still In progress
  ['closedNotDone o/r#2',w=>{w.items[1].state='CLOSED';w.items[1].status=null;}],
  ['openButDone o/r#1',w=>{w.items[0].state='OPEN';}],
  ['activeButBlocked o/r#2',w=>{w.items[1].blockedBy=[[4,'OPEN']];w.items[1].body=`${DEPS}#4`;}],
  ['activeButBlocked o/r#3',w=>{w.items[2].blockedBy=[[2,'OPEN']];w.items[2].body=`${DEPS}#2`;}]
 ];
 for(const [want,change] of cases){
  const w=world();change(w);const result=run(w);
  assert.equal(result.passed,false,want);assert.deepEqual(kinds(result.errors),[want],want);
 }
 // A closed blocker does not block; In review and Backlog with an open blocker are not errors.
 const w=world();w.items[1].blockedBy=[[1,'CLOSED']];w.items[1].body=`${DEPS}#1`;assert.equal(run(w).passed,true);
});

test('what needs judgement is a warning, not an error',()=>{
 const w=world();
 w.items.push(issue(6,'OPEN','Backlog',{blockedBy:[[1,'CLOSED']],body:`${DEPS}#1`}));// no open blocker: a Ready candidate only
 w.items.push(issue(7,'OPEN','In progress'));// no PR, branch or worktree
 w.items.push(issue(8,'OPEN','In progress',{prs:[20]}));
 w.items.push(issue(9,'OPEN','In progress',{branches:['feature/9-x']}));
 w.items.push(issue(10,'OPEN','In progress'));w.openPrs=[{number:21,headRefName:'fix/10-y'},{number:22,headRefName:'fix/100-z'}];
 w.items.push(issue(11,'OPEN',null));
 w.items.push(issue(12,'OPEN','Ready',{body:`${DEPS}- #30 が先\n- PR #31 で実装\n- \`#32\`\n\`\`\`js\n#33\n\`\`\`js\n#36\n\`\`\`\n- #34 (closed)\n- #37 (PRへの参照)\n- x/y#38\n## 背景\n#35`}));
 w.items.push(issue(13,'OPEN','In progress',{prs:[{number:23,state:'MERGED'}]}));// a merged closing PR is no clue
 w.items.push(issue(14,'OPEN','Done',{pullRequest:true}));// a pull request item is counted, not checked
 w.refs={30:'OPEN',34:'CLOSED',37:'PR','x/y#38':'OPEN'};
 const result=run(w);
 assert.equal(result.passed,true,JSON.stringify(result.errors));
 assert.deepEqual(kinds(result.warnings),['readyCandidate o/r#6','inProgressWithoutTrace o/r#7','noStatus o/r#11','dependencyTextDiffers o/r#12','inProgressWithoutTrace o/r#13']);
 assert.deepEqual(result.warnings[3].notRegistered,['o/r#30','x/y#38']);
 assert.equal(result.counts.other,1);
 // A registered blocker the section does not name is also listed.
 const v=world();v.items[3].body='## 目的\n\nx';const r=run(v);
 assert.deepEqual(kinds(r.warnings),['dependencyTextDiffers o/r#4']);assert.deepEqual(r.warnings[0].notWritten,['o/r#2']);
});

test('an unreadable or incomplete input fails instead of reporting nothing',()=>{
 const cases=[
  ['HTTP 502',w=>{w.fail=()=>true;}],
  ['returned no JSON',w=>{w.raw='<html>';}],
  ['GraphQL errors',w=>{w.raw={errors:[{message:'Could not resolve to a ProjectV2'}]};}],
  ['has no list',w=>{w.raw={data:{organization:{projectV2:null}}};}],
  ['cannot be read',w=>{w.items[1].redacted=true;}],
  ['read 1 of 2 blockedBy',w=>{w.items[3].blockedTotal=2;}],
  ['lacks Done',w=>{w.options=w.options.filter(o=>o!=='Done');}],
  ['no single-select Status field',w=>{w.options=null;}],
  ['no Issue item',w=>{w.items=[];}],
  ['no Issue item',w=>{w.items=[issue(1,'CLOSED','Done',{archived:true})];}],
  ['entry cannot be read',w=>{w.items[3].blockerNull=true;w.items[3].blockedTotal=2;}],
  ['read 1 of 2 closing pull requests',w=>{w.items[2].prs=[20];w.items[2].prsTotal=2;}],
  ['read 0 of 1 linked branches',w=>{w.items[2].branchesTotal=1;}],
  ['Status Doing is not an option',w=>{w.items[1].status='Doing';}],
  ['open pull requests of o/r: read 0 of 1',w=>{w.openPrsTotal=1;}],
  ['git worktree list failed',w=>{w.gitFails=true;}],
  ['HTTP 502',w=>{w.fail=args=>args[3].includes('pullRequests(states:OPEN');}]
 ];
 for(const [want,change] of cases){
  const w=world();change(w);const result=run(w);
  assert.equal(result.passed,false,want);assert.match(result.unreadable??'',new RegExp(want),want);assert.equal(result.errors,undefined,want);
 }
});

test('a missing or inconsistent page fails',()=>{
 const cases=[
  ['read 4 of 5',w=>{w.drop=(start,nodes)=>start===2?nodes.slice(1):nodes;}],// a page returned short
  ['read 2 of 5',w=>{w.hasNext=()=>false;}],// paging stopped early
  ['no new cursor',w=>{w.cursor=start=>start===0?'2':start===2?'2':null;}],
  ['no new cursor',w=>{w.cursor=()=>null;w.hasNext=start=>start===0;}],
  ['totalCount changed',w=>{w.total=start=>start===0?5:6;}],
  ['no totalCount',w=>{w.total=()=>null;}],
  ['read twice',w=>{w.drop=(start,nodes)=>start===2?[node(w,w.items[0]),nodes[1]]:nodes;}]// a reorder between pages
 ];
 for(const [want,change] of cases){const w=world();change(w);const result=run(w);assert.equal(result.passed,false,want);assert.match(result.unreadable??'',new RegExp(want),want);}
});

test('an unresolved reference fails the check but keeps the other findings, and --issue reads the target back',()=>{
 const w=world();w.items[0].status='In progress';w.items[1].body=`${DEPS}#99、#30`;w.refs={30:'OPEN'};
 const result=run(w);
 assert.equal(result.passed,false);assert.equal(result.unreadable,undefined);
 assert.deepEqual(kinds(result.errors),['closedNotDone o/r#1']);
 assert.deepEqual(result.unresolved.map(u=>[u.ref,u.from]),[['o/r#99',['o/r#2']]]);
 assert.deepEqual(kinds(result.warnings),['dependencyTextDiffers o/r#2']);// #30 resolved alone after the batch failed
 const v=world(),found=projectStateCheck({...OPTIONS,issue:'4'},{runner:runner(v),git:git(v)});
 assert.equal(found.passed,true);assert.deepEqual(found.target,{issue:'o/r#4',found:true,state:'OPEN',status:'Backlog',blockedBy:[{issue:'o/r#2',state:'OPEN'}],errors:[],warnings:[],unresolved:[]});
 const missing=projectStateCheck({...OPTIONS,issue:'o/r#40'},{runner:runner(v),git:git(v)});
 assert.equal(missing.passed,false);assert.deepEqual(missing.target,{issue:'o/r#40',found:false,archived:false});
 const a=world();a.items.push(issue(41,'CLOSED','Done',{archived:true}));
 assert.deepEqual(projectStateCheck({...OPTIONS,issue:'41'},{runner:runner(a),git:git(a)}).target,{issue:'o/r#41',found:false,archived:true});
 assert.match(render(projectStateCheck({...OPTIONS,issue:'41'},{runner:runner(a),git:git(a)})),/対象 o\/r#41はProjectにあるがarchive済み/);
 // The target's own findings are in target, even when they existed before an update: an update does not add one.
 const own=projectStateCheck({...OPTIONS,issue:'2'},{runner:runner(w),git:git(w)});
 assert.deepEqual(own.target.unresolved.map(u=>u.ref),['o/r#99']);
 assert.match(render(own),/対象のerror 0件・warning 1件・解決できない参照 1件/);assert.match(render(own),/\[unresolved\] o\/r#99（o\/r#2の本文）/);assert.deepEqual(kinds(own.target.warnings),['dependencyTextDiffers o/r#2']);assert.deepEqual(own.target.errors,[]);
 const b=world();b.items[1].blockedBy=[[4,'OPEN']];b.items[1].body=`${DEPS}#4`;
 assert.deepEqual(kinds(projectStateCheck({...OPTIONS,issue:'2'},{runner:runner(b),git:git(b)}).target.errors),['activeButBlocked o/r#2']);
 // A failure other than "not found" is unreadable, not an unresolved reference.
 const c=world();c.items[1].body=`${DEPS}#30`;c.refs={30:'OPEN'};c.fail=args=>args[3].includes('issueOrPullRequest');
 const failed=run(c);assert.equal(failed.passed,false);assert.match(failed.unreadable,/HTTP 502/);
 assert.match(render(found),/対象 o\/r#4: OPEN、Status Backlog、blocked by o\/r#2\(OPEN\)/);
 assert.throws(()=>projectStateCheck({...OPTIONS,issue:'#4'},{runner:()=>assert.fail('gh called')}),/--issue/);
});

test('dependency references are read only from the dependency section, outside code',()=>{
 const refs=bodyDependencies('## 目的\n#1\n## 依存と未決\n- #2、a/b#3、https://github.com/c/d/issues/4\n- PR #5、`#6`\n### 未決\n#7\n```\n#8\n```\n## 背景\n#9','o/r');
 assert.deepEqual([...refs],['o/r#2','a/b#3','c/d#4','o/r#7']);
 // A fence line with an info string does not close the block (the same rule as merge-check).
 assert.deepEqual([...bodyDependencies('## 依存\n```\n#1\n```js\n#2\n```\n#3','o/r')],['o/r#3']);
 assert.deepEqual([...bodyDependencies(null,'o/r')],[]);
});

test('invalid options are rejected before any call',()=>{
 for(const bad of [{owner:'a/b'},{project:0},{project:Number.NaN},{repo:'x'}])assert.throws(()=>projectStateCheck({...OPTIONS,...bad},{runner:()=>assert.fail('gh called')}));
 assert.throws(()=>parseArgs(['--project']),/needs a value/);assert.throws(()=>parseArgs(['--x','1']),/unknown argument/);
 assert.deepEqual(parseArgs(['--owner','a','--project','3','--repo','a/b','--repo-root','/tmp','--text']),{owner:'a',project:3,repo:'a/b',repoRoot:path.resolve('/tmp'),text:true});
 assert.equal(parseArgs(['--help']).help,true);
});

test('the command exits 0 on a pass, 2 on an error or an unreadable input, 1 on invalid arguments',t=>{
 const root=tempDir('asc-project-state-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 // A fake gh on PATH answers from a JSON file; the worktree list comes from a git repository made here.
 fs.writeFileSync(path.join(root,'answer.json'),'');
 fs.writeFileSync(path.join(root,'gh'),`#!/usr/bin/env node\nconst fs=require('fs');const a=process.argv.slice(2);const q=a[3]||'';const w=JSON.parse(fs.readFileSync(${JSON.stringify(path.join(root,'answer.json'))},'utf8'));\nif(w.fail){process.stderr.write('HTTP 500');process.exit(1);}\nif(q.includes('pullRequests(states:OPEN'))process.stdout.write(JSON.stringify({data:{repository:{pullRequests:{totalCount:0,pageInfo:{hasNextPage:false,endCursor:null},nodes:[]}}}}));else process.stdout.write(JSON.stringify(w.project));\n`,{mode:0o755});
 const repoRoot=path.join(root,'repo');fs.mkdirSync(repoRoot);
 assert.equal(spawnSync('git',['init','-q',repoRoot]).status,0);
 const env={...process.env,PATH:`${root}${path.delimiter}${process.env.PATH}`};
 const answer=items=>fs.writeFileSync(path.join(root,'answer.json'),JSON.stringify({project:{data:{organization:{projectV2:{title:'P',field:{__typename:'ProjectV2SingleSelectField',options:world().options.map(name=>({name}))},items:{totalCount:items.length,pageInfo:{hasNextPage:false,endCursor:null},nodes:items.map(i=>node(null,i))}}}}}}));
 const exec=(...args)=>spawnSync(process.execPath,[script,'--owner','o','--project','8','--repo',REPO,'--repo-root',repoRoot,...args],{encoding:'utf8',env});
 answer([issue(1,'CLOSED','Done'),issue(2,'OPEN','Ready')]);
 let p=exec();assert.equal(p.status,0,p.stderr);assert.equal(JSON.parse(p.stdout).passed,true);
 answer([issue(1,'CLOSED','In progress'),issue(2,'OPEN','Backlog')]);
 p=exec('--text');assert.equal(p.status,2,p.stderr);assert.match(p.stdout,/error 1件、warning 1件/);assert.match(p.stdout,/closedNotDone o\/r#1/);assert.match(p.stdout,/readyCandidate o\/r#2/);
 answer([issue(2,'OPEN','In progress')]);// reads the worktrees of the git repository made above: no branch 2-*
 p=exec();assert.equal(p.status,0,p.stderr);assert.deepEqual(kinds(JSON.parse(p.stdout).warnings),['inProgressWithoutTrace o/r#2']);
 fs.writeFileSync(path.join(root,'answer.json'),JSON.stringify({fail:true}));
 p=exec();assert.equal(p.status,2);assert.match(JSON.parse(p.stdout).unreadable,/HTTP 500/);
 assert.match(render(JSON.parse(p.stdout)),/読めない入力/);
 assert.equal(exec('--project','x').status,1);
});
