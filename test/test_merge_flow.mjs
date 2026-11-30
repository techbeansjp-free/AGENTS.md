import {tempDir} from './helpers/temp-dir.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mergeReady,postMergePlan,defaultRunner,revocationLines,threadQuery,workflowEvents,dayBefore} from '../src/merge-flow.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));

// Fake gh on PATH: answers from a JSON state file and logs every argv. Written apart from the implementation.
const FAKE=`#!${process.execPath}
const fs=require('fs'),a=process.argv.slice(2),j=a.join(' ');
fs.appendFileSync(process.env.FAKE_GH_LOG,JSON.stringify(a)+'\\n');
const s=JSON.parse(fs.readFileSync(process.env.FAKE_GH_STATE,'utf8'));
const out=(x,code=0)=>{if(x!==undefined)process.stdout.write(typeof x==='string'?x:JSON.stringify(x));process.exit(code);};
const fail=(m,code=1)=>{process.stderr.write(m);process.exit(code);};
if(/^repo view/.test(j))out({nameWithOwner:'acme/app'});
if(/^pr view/.test(j))out(s.pr);
if(/^pr checks/.test(j)){const c=s.checks??{stderr:'no checks reported on the branch',exit:1};if(c.stderr)process.stderr.write(c.stderr);out(c.stdout,c.exit??0);}
if(/^api graphql/.test(j)){
 const q=a[a.indexOf('-f')+1];
 if(!/^query=\\{repository\\(owner:"acme",name:"app"\\)\\{pullRequest\\(number:21\\)\\{reviewThreads\\(first:100(,after:"[^"]+")?\\)\\{totalCount,pageInfo\\{hasNextPage,endCursor\\},nodes\\{id,isResolved\\}\\}\\}\\}\\}$/.test(q))fail('unexpected query '+q);
 if(s.threadsFail)fail('HTTP 502');
 const m=/after:"([^"]+)"/.exec(q),pages=s.threads??[{totalCount:0,pageInfo:{hasNextPage:false,endCursor:null},nodes:[]}];
 const page=m?pages[Number(m[1].slice(1))]:pages[0];
 out({data:{repository:s.prNull?{pullRequest:null}:{pullRequest:{reviewThreads:page}}}});
}
if(/^search issues/.test(j)){if(s.searchFail)fail('HTTP 422');out(s.search??[]);}
if(a[0]==='api'){const p=a.filter(x=>!x.startsWith('--'))[1];if(Object.hasOwn(s.api??{},p))out(s.api[p]);if(/deployments\\?sha=/.test(p))out(s.deployments??[]);if(/\\/status$/.test(p))out(s.status??{statuses:[]});if(/check-runs$/.test(p))out(s.checkRuns??{check_runs:[]});if(/environments$/.test(p))out(s.environments??{total_count:0,environments:[]});if(/\\/(comments|reviews)$/.test(p))out([[]]);fail('HTTP 404: Not Found');}
fail('unexpected gh '+j);
`;
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe'}).trim();
function fixture(t,{workflow=null}={}){
 const root=tempDir('asc-merge-flow-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const bare=path.join(root,'remote.git'),main=path.join(root,'main'),bin=path.join(root,'bin');fs.mkdirSync(bin);
 git(root,'init','-q','--bare','-b','main',bare);git(root,'clone','-q',bare,main);
 git(main,'config','user.name','Fixture');git(main,'config','user.email','fixture@example.invalid');
 fs.writeFileSync(path.join(main,'.gitignore'),'build/\n');fs.writeFileSync(path.join(main,'a.txt'),'a\n');
 if(workflow){fs.mkdirSync(path.join(main,'.github/workflows'),{recursive:true});fs.writeFileSync(path.join(main,'.github/workflows/w.yml'),workflow);}
 git(main,'add','.');git(main,'commit','-qm','base');git(main,'push','-q','origin','main');
 const wt=path.join(main,'.worktrees','x');git(main,'worktree','add','-qb','fix/21-x',wt,'main');
 fs.writeFileSync(path.join(wt,'a.txt'),'b\n');git(wt,'commit','-qam','change');git(wt,'push','-q','origin','fix/21-x');
 const head=git(wt,'rev-parse','HEAD');
 fs.writeFileSync(path.join(bin,'gh'),FAKE,{mode:0o755});
 const state=path.join(root,'state.json'),log=path.join(root,'gh.log');fs.writeFileSync(log,'');
 const pr={number:21,state:'OPEN',isDraft:false,headRefName:'fix/21-x',headRefOid:head,baseRefName:'main',mergeable:'MERGEABLE',mergeStateStatus:'CLEAN',autoMergeRequest:null,closingIssuesReferences:[{number:12}],url:'https://example.invalid/pull/21'};
 const set=(s)=>fs.writeFileSync(state,JSON.stringify({pr,...s}));set({});
 const env={...process.env,PATH:`${bin}${path.delimiter}${process.env.PATH}`,FAKE_GH_STATE:state,FAKE_GH_LOG:log};
 const run=(cmd,args,o={})=>{if(cmd==='lsof')return {status:0,stdout:'',stderr:'',error:null};const p=spawnSync(cmd,args,{cwd:o.cwd,env,encoding:'utf8'});return {status:p.status,stdout:p.stdout??'',stderr:p.stderr??'',error:p.error??null};};
 const calls=()=>fs.readFileSync(log,'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l));
 const readState=()=>JSON.parse(fs.readFileSync(state,'utf8'));
 return {root,bare,main,wt,head,pr,set,run,env,calls,readState};
}
const stopsOf=r=>r.notReady.join(' | ');
const ready=(f,o={})=>mergeReady({worktree:f.wt,pr:'21',...o},f.run);

test('the thread query is the #1947 one-line form', () => {
 assert.equal(threadQuery('o','r',5),'{repository(owner:"o",name:"r"){pullRequest(number:5){reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}');
 assert.match(threadQuery('o','r',5,'c1'),/reviewThreads\(first:100,after:"c1"\)/);
});

const commandsOf=r=>r.commands.join('\n');
const keptOf=r=>r.kept.map(k=>`${k.target} ${k.reason}`).join(' | ');

test('merge-ready reads everything in one call, never merges, and returns the merge command bound to the verified HEAD', (t) => {
 const f=fixture(t);
 const r=ready(f,{method:'merge'});
 assert.equal(r.ready,true,stopsOf(r));
 assert.equal(r.mergeCommand,`gh pr merge 21 --merge --match-head-commit ${f.head}`);
 assert.equal(r.release.status,'none');assert.equal(r.release.commitsRead,1);
 assert.deepEqual(r.closingIssues,[12]);assert.equal(r.revocation.requested,false);
 const gh=f.calls();
 assert.ok(!gh.some(c=>c[0]==='pr'&&['merge','ready','edit','comment'].includes(c[1])),'no write of the forge');
 assert.ok(!gh.some(c=>c[0]==='search'),'no revocation search without a recorded grant');
 assert.ok(gh.some(c=>c[0]==='api'&&c[1]==='graphql'),'threads are read');
 assert.equal(ready(f).mergeCommand,`gh pr merge 21 --<merge|squash|rebase> --match-head-commit ${f.head}`);
 assert.throws(()=>ready(f,{method:'admin'}),/--method/);
});

test('merge-ready is not ready when the worktree, the remote and the PR HEAD differ', (t) => {
 const f=fixture(t);
 fs.writeFileSync(path.join(f.wt,'a.txt'),'c\n');git(f.wt,'commit','-qam','local only');
 assert.match(stopsOf(ready(f)),/HEAD differs/);
 const g=fixture(t);git(g.wt,'push','-q','origin','HEAD:refs/heads/other');g.set({pr:{...g.pr,headRefName:'other',headRefOid:'a'.repeat(40)}});
 assert.match(stopsOf(ready(g)),/HEAD differs/);
});

test('merge-ready reports the reviewed head: the same, commits after it, or not an ancestor', (t) => {
 const f=fixture(t);
 assert.equal(ready(f,{reviewedHead:f.head}).reviewed,'the PR head');
 const base=git(f.wt,'rev-parse','HEAD~1');
 assert.deepEqual(ready(f,{reviewedHead:base}).reviewed.commitsAfterReview.length,1);
 const other=fixture(t);const foreign=git(other.main,'commit-tree','-m','x',git(other.main,'rev-parse','HEAD^{tree}'));
 assert.match(stopsOf(ready(other,{reviewedHead:foreign})),/not an ancestor/);
});

test('merge-ready is not ready on a draft, a closed PR, a conflict or BLOCKED; BEHIND is a note', (t) => {
 const f=fixture(t);
 f.set({pr:{...f.pr,isDraft:true}});assert.match(stopsOf(ready(f)),/draft/);
 f.set({pr:{...f.pr,state:'CLOSED'}});assert.match(stopsOf(ready(f)),/PR is CLOSED/);
 f.set({pr:{...f.pr,mergeable:'CONFLICTING'}});assert.match(stopsOf(ready(f)),/conflicts/);
 f.set({pr:{...f.pr,mergeStateStatus:'BLOCKED'}});assert.match(stopsOf(ready(f)),/BLOCKED/);
 f.set({pr:{...f.pr,mergeStateStatus:'BEHIND'}});const b=ready(f);assert.equal(b.ready,true);assert.match(b.notes.join(' '),/behind its base/);
});

test('merge-ready reads required checks: failing and pending are not ready, none reported is ready, unreadable is not', (t) => {
 const f=fixture(t);
 f.set({checks:{stdout:JSON.stringify([{name:'ci',state:'FAILURE',bucket:'fail'}]),exit:1}});assert.match(stopsOf(ready(f)),/required checks not all successful \(ci:fail\)/);
 f.set({checks:{stdout:JSON.stringify([{name:'ci',state:'PENDING',bucket:'pending'}]),exit:8}});assert.match(stopsOf(ready(f)),/ci:pending/);
 f.set({checks:{stdout:JSON.stringify([{name:'ci',state:'SUCCESS',bucket:'pass'},{name:'x',state:'SKIPPED',bucket:'skipping'}])}});assert.equal(ready(f).ready,true);
 f.set({checks:{stderr:'HTTP 502',exit:1}});assert.match(stopsOf(ready(f)),/required checks could not be read/);
});

test('merge-ready reads review threads in the #1947 form: unresolved, two pages, null, failure and a short count', (t) => {
 const f=fixture(t);
 const page=(nodes,total,next=null)=>({totalCount:total,pageInfo:{hasNextPage:next!==null,endCursor:next},nodes});
 f.set({threads:[page([{id:'1',isResolved:false}],1)]});assert.match(stopsOf(ready(f)),/1 unresolved review thread/);
 f.set({threads:[page([{id:'1',isResolved:true}],2,'p1'),page([{id:'2',isResolved:true}],2)]});const two=ready(f);assert.equal(two.ready,true,stopsOf(two));assert.equal(two.threads.total,2);
 f.set({threads:[page([{id:'1',isResolved:true}],2,'p1'),page([{id:'2',isResolved:false}],2)]});assert.match(stopsOf(ready(f)),/1 unresolved/);
 f.set({prNull:true});assert.match(stopsOf(ready(f)),/null/);
 f.set({threadsFail:true});assert.match(stopsOf(ready(f)),/could not be read/);
 f.set({threads:[page([{id:'1',isResolved:true}],3)]});assert.match(stopsOf(ready(f)),/read 1 of 3/);
});

test('workflow events: inline, list and block forms', () => {
 assert.deepEqual(workflowEvents('on: push\n'),['push']);
 assert.deepEqual(workflowEvents('on: [push, pull_request]\n'),['push','pull_request']);
 assert.deepEqual(workflowEvents('name: x\non:\n  push:\n    branches: [main]\n  workflow_dispatch:\njobs:\n  a: {}\n'),['push','workflow_dispatch']);
 assert.deepEqual(workflowEvents('"on":\n  - pull_request\n'),['pull_request']);
 assert.equal(workflowEvents('jobs: {}\n'),null);
});

test('merge-ready release/deploy (a)-(c): a trace, a workflow to read, nothing, and unread records', (t) => {
 const d=fixture(t,{workflow:'on:\n  push:\n    branches: [main]\njobs:\n  d:\n    steps:\n      - run: npm publish\n'});
 const rd=ready(d);assert.equal(rd.release.status,'triggers');assert.match(rd.release.evidence.join(' '),/w\.yml \(on push\)/);
 assert.equal(rd.ready,true,'release is reported for the Agent, the permission is its decision');
 const c=fixture(t,{workflow:'on: [push, pull_request]\njobs:\n  t:\n    steps:\n      - run: npm test\n'});
 const rc=ready(c);assert.equal(rc.release.status,'review');assert.deepEqual(rc.release.review,['.github/workflows/w.yml']);
 const p=fixture(t,{workflow:'on: pull_request\njobs:\n  t:\n    steps:\n      - run: npm run release-notes\n'});
 assert.equal(ready(p).release.status,'none','a workflow a person or a PR starts is no trace');
 const dep=fixture(t);dep.set({deployments:[{environment:'production'}]});assert.equal(ready(dep).release.status,'triggers');
 const st=fixture(t);st.set({status:{statuses:[{context:'vercel/deploy'}]}});assert.equal(ready(st).release.status,'triggers');
 const cr=fixture(t);cr.set({checkRuns:{check_runs:[{name:'Deploy to staging'}]}});assert.equal(ready(cr).release.status,'triggers');
 const env=fixture(t);env.set({environments:{total_count:1,environments:[{name:'production'}]}});assert.equal(ready(env).release.status,'review');
 const u=fixture(t);
 const unread=(cmd,args,o)=>(cmd==='gh'&&/check-runs$/.test(args.at(-1))?{status:1,stdout:'',stderr:'HTTP 404',error:null}:u.run(cmd,args,o));
 const ru=mergeReady({worktree:u.wt,pr:'21'},unread);assert.equal(ru.release.status,'unknown');assert.match(ru.release.unread.join(' '),/check runs/);
 const both=fixture(t,{workflow:'on: [push]\njobs:\n  t:\n    steps:\n      - run: npm test\n'});both.set({deployments:[{environment:'prod'}]});
 assert.equal(ready(both).release.status,'triggers','a trace wins over files to read');
});

test('revocation lines: line start outside code only, canonical or malformed', () => {
 assert.deepEqual(revocationLines('asc-merge-grant-revoked scope=acme/app at=2026-12-01T00:00:00Z'),[{line:'asc-merge-grant-revoked scope=acme/app at=2026-12-01T00:00:00Z',canonical:true}]);
 assert.deepEqual(revocationLines('see `asc-merge-grant-revoked` in the rule\n```\nasc-merge-grant-revoked scope=x at=y\n```\n~~~\nasc-merge-grant-revoked\n~~~'),[]);
 assert.deepEqual(revocationLines('asc-merge-grant-revoked please'),[{line:'asc-merge-grant-revoked please',canonical:false}]);
 assert.deepEqual(revocationLines('text asc-merge-grant-revoked scope=x at=y'),[]);
 assert.equal(dayBefore('2026-11-25T00:00:00+09:00'),'2026-11-23');assert.equal(dayBefore('2026-11-25T12:00:00Z'),'2026-11-24');
});

test('merge-ready revocation search: only with a recorded grant; after-grant lines, failures and the limit are not ready', (t) => {
 const f=fixture(t);
 const grant={grantRecordedAt:'2026-11-25T00:00:00+09:00',grantScope:'acme/app'};
 const issue=(body,created,updated=created)=>({body,created_at:created,updated_at:updated});
 const hit=[{number:7,repository:{nameWithOwner:'acme/app'},isPullRequest:false}];
 f.set({search:hit,api:{'repos/acme/app/issues/7':issue('discussion of `asc-merge-grant-revoked`','2026-11-26T00:00:00Z'),'repos/acme/app/issues/21':issue('pr body','2026-11-26T00:00:00Z')}});
 const fine=ready(f,grant);assert.equal(fine.ready,true,stopsOf(fine));assert.equal(fine.revocation.read,2);assert.match(fine.revocation.prText.join(' '),/pr body/);
 assert.deepEqual(f.calls().find(c=>c[0]==='search'),['search','issues','"asc-merge-grant-revoked"','--repo','acme/app','--include-prs','--updated','2026-11-23..*','--limit','1000','--json','number,repository,isPullRequest,url']);
 f.set({search:hit,api:{'repos/acme/app/issues/7':issue('asc-merge-grant-revoked scope=acme/app at=2026-11-30T00:00:00Z','2026-11-30T00:00:00Z'),'repos/acme/app/issues/21':issue('pr','2026-11-26T00:00:00Z')}});
 assert.match(stopsOf(ready(f,grant)),/revocation line\(s\) after the grant/);
 f.set({search:hit,api:{'repos/acme/app/issues/7':issue('asc-merge-grant-revoked scope=other/repo at=2026-11-30T00:00:00Z','2026-11-30T00:00:00Z'),'repos/acme/app/issues/21':issue('pr','2026-11-26T00:00:00Z')}});
 assert.equal(ready(f,grant).ready,false,'the scope overlap is not judged: every line-start revocation stops');
 f.set({search:hit,api:{'repos/acme/app/issues/7':issue('asc-merge-grant-revoked scope=acme/app at=2026-11-01T00:00:00Z','2026-11-01T00:00:00Z'),'repos/acme/app/issues/21':issue('pr','2026-11-26T00:00:00Z')}});
 assert.equal(ready(f,grant).ready,true,'a revocation before the grant is superseded');
 f.set({search:hit,api:{'repos/acme/app/issues/7':issue('asc-merge-grant-revoked scope=acme/app at=2026-11-01T00:00:00Z','2026-11-01T00:00:00Z','2026-11-30T00:00:00Z'),'repos/acme/app/issues/21':issue('pr','2026-11-26T00:00:00Z')}});
 assert.equal(ready(f,grant).ready,false,'the newer of creation and last edit counts');
 f.set({api:{'repos/acme/app/issues/21':issue('asc-merge-grant-revoked','2026-11-30T00:00:00Z')}});assert.match(stopsOf(ready(f,grant)),/malformed/);
 f.set({searchFail:true});assert.match(stopsOf(ready(f,grant)),/revocation search failed/);
 f.set({search:Array.from({length:1000},(_,i)=>({number:i+100,repository:{nameWithOwner:'acme/app'}}))});assert.match(stopsOf(ready(f,grant)),/limit of 1000/);
 f.set({search:[{number:8,repository:{nameWithOwner:'acme/app'}}]});assert.match(stopsOf(ready(f,grant)),/could not read/);
 f.set({search:[]});ready(f,{grantRecordedAt:'2026-11-25T00:00:00Z',grantScope:'owner:acme'});assert.deepEqual(f.calls().filter(c=>c[0]==='search').at(-1).slice(3,5),['--owner','acme']);
 assert.throws(()=>ready(f,{grantRecordedAt:'2026-11-25T00:00:00Z'}),/go together/);
 assert.match(stopsOf(ready(f,{grantRecordedAt:'yesterday',grantScope:'acme/app'})),/ISO 8601/);
});

function merged(f,{squash=false}={}){
 // The forge's merge on the remote's main and refs/pull/21/head.
 const tmp=path.join(f.root,'forge');git(f.root,'clone','-q',f.bare,tmp);git(tmp,'config','user.name','F');git(tmp,'config','user.email','f@example.invalid');
 if(squash){git(tmp,'merge','-q','--squash','origin/fix/21-x');git(tmp,'commit','-qm','Squash PR 21');}else git(tmp,'merge','-q','--no-ff','-m','Merge PR 21','origin/fix/21-x');
 git(tmp,'push','-q','origin','main');git(tmp,'push','-q','origin',`${f.head}:refs/pull/21/head`);
 f.set({pr:{...f.pr,state:'MERGED',mergeCommit:{oid:git(tmp,'rev-parse','HEAD')}}});
 return git(tmp,'rev-parse','HEAD');
}
const plan=(f,o={},run=f.run)=>postMergePlan({worktree:f.wt,pr:'21',...o},run);

test('post-merge-plan: an unmerged PR plans nothing', (t) => {
 const f=fixture(t);const r=plan(f);
 assert.equal(r.ok,false);assert.deepEqual(r.commands,[]);assert.ok(fs.existsSync(f.wt));
});

test('post-merge-plan is read only and plans the fast-forward, the plain removal and branch -d; running them gives the end state', (t) => {
 const f=fixture(t);const tip=merged(f);const before=git(f.main,'rev-parse','main');
 const r=plan(f);
 assert.equal(git(f.main,'rev-parse','main'),before,'the plan changes no branch');assert.ok(fs.existsSync(f.wt));
 assert.deepEqual(r.commands,[`git -C ${f.main} merge --ff-only origin/main`,`git -C ${f.main} worktree remove ${f.wt}`,`git -C ${f.main} branch -d fix/21-x`]);
 assert.match(r.notes.join(' '),/separate permission/);
 assert.ok(!r.commands.some(c=>/--force|reset|stash|rebase|push/.test(c)));
 for(const c of r.commands)execFileSync('sh',['-c',c],{stdio:'pipe'});
 assert.equal(git(f.main,'rev-parse','main'),tip);assert.ok(!fs.existsSync(f.wt));assert.equal(git(f.main,'branch','--list','fix/21-x'),'');
 assert.ok(git(f.bare,'branch','--list','fix/21-x'),'the remote branch stays');
});

test('post-merge-plan --delete-remote-branch adds only the PR branch delete; a merge target not checked out is fast-forwarded by fetch', (t) => {
 const f=fixture(t);merged(f);
 git(f.main,'checkout','-q','-b','side');
 const r=plan(f,{deleteRemoteBranch:true});
 assert.match(commandsOf(r),new RegExp(`git -C ${f.main} fetch \\. refs/remotes/origin/main:refs/heads/main`));
 assert.match(commandsOf(r),/push origin --delete fix\/21-x$/);
});

test('post-merge-plan keeps a worktree with untracked, ignored or extra commits, Docker Compose, unknown or busy processes', (t) => {
 const cases=[
  ['untracked',(f)=>fs.writeFileSync(path.join(f.wt,'new.txt'),'x'),/untracked or ignored/],
  ['ignored',(f)=>{fs.mkdirSync(path.join(f.wt,'build'));fs.writeFileSync(path.join(f.wt,'build/out'),'x');},/untracked or ignored/],
  ['extra commit',(f)=>{fs.writeFileSync(path.join(f.wt,'a.txt'),'z\n');git(f.wt,'commit','-qam','after');},/commits not in the merged PR head/],
 ];
 for(const [name,make,why] of cases){const f=fixture(t);merged(f);make(f);const r=plan(f);assert.match(keptOf(r),why,name);assert.ok(!/worktree remove/.test(commandsOf(r)),name);}
 const c=fixture(t);fs.writeFileSync(path.join(c.wt,'compose.yaml'),'services: {}\n');git(c.wt,'add','.');git(c.wt,'commit','-qm','compose');git(c.wt,'push','-q','origin','fix/21-x');
 c.head=git(c.wt,'rev-parse','HEAD');c.pr.headRefOid=c.head;c.set({});merged(c);
 assert.match(keptOf(plan(c)),/Docker Compose/);
 const l=fixture(t);merged(l);
 assert.match(keptOf(plan(l,{},(cmd,args,o)=>(cmd==='lsof'?{status:null,stdout:'',stderr:'',error:new Error('ENOENT')}:l.run(cmd,args,o)))),/could not be checked/);
 const p=fixture(t);merged(p);
 assert.match(keptOf(plan(p,{},(cmd,args,o)=>(cmd==='lsof'?{status:0,stdout:`p999999\nn${p.wt}\n`,stderr:'',error:null}:p.run(cmd,args,o)))),/processes work inside it/);
});

test('post-merge-plan: an untracked directory holding only worktrees does not block the fast-forward; anything else in it does', (t) => {
 const f=fixture(t);merged(f);
 assert.match(git(f.main,'status','--porcelain'),/\?\? \.worktrees\//);
 assert.match(commandsOf(plan(f)),/merge --ff-only origin\/main/);
 fs.writeFileSync(path.join(f.main,'.worktrees','notes.txt'),'mine');
 const r=plan(f);assert.ok(!/merge --ff-only/.test(commandsOf(r)));assert.match(keptOf(r),/uncommitted or untracked changes/);
});

test('post-merge-plan does not fast-forward a dirty or diverged merge target, and notes processes in it', (t) => {
 const f=fixture(t);merged(f);fs.writeFileSync(path.join(f.main,'a.txt'),'dirty\n');
 const r=plan(f);assert.ok(!/merge --ff-only/.test(commandsOf(r)));assert.match(keptOf(r),/uncommitted or untracked changes/);
 const d=fixture(t);merged(d);fs.writeFileSync(path.join(d.main,'own.txt'),'x');git(d.main,'add','.');git(d.main,'commit','-qm','local');
 const rd=plan(d);assert.ok(!/merge --ff-only/.test(commandsOf(rd)));assert.match(keptOf(rd),/diverged/);
 const b=fixture(t);merged(b);
 const rb=plan(b,{},(cmd,args,o)=>(cmd==='lsof'?{status:0,stdout:`p999998\nn${b.main}\np999997\nn${b.wt}\n`,stderr:'',error:null}:b.run(cmd,args,o)));
 assert.match(rb.notes.join(' '),/pid 999998\)/);assert.ok(!/999997/.test(rb.notes.join(' ')),'a process in a nested worktree is not counted for the main checkout');
});

test('post-merge-plan after a squash merge removes the worktree by the PR head (git branch -d may then refuse)', (t) => {
 const f=fixture(t);merged(f,{squash:true});
 const r=plan(f);assert.match(commandsOf(r),/worktree remove/);
});

test('post-merge-plan in the session working directory keeps the worktree as expected; a removed worktree is a note', (t) => {
 const f=fixture(t);merged(f);
 const pm=spawnSync(process.execPath,[cli,'post-merge-plan',f.wt,'--pr','21'],{cwd:f.wt,env:f.env,encoding:'utf8'});
 assert.equal(pm.status,0,pm.stderr);assert.match(pm.stdout,/kept \(expected\): .*session works inside it/);assert.match(pm.stdout,/run: git -C .* merge --ff-only origin\/main/);
 assert.ok(!/handle the kept targets/.test(pm.stdout),'an expected keep does not send the Agent to post-merge.md');
 fs.rmSync(f.wt,{recursive:true,force:true});assert.match(plan(f).notes.join(' '),/does not exist/);
});

test('the CLI: merge-ready prints the summary, exits 2 when not ready, and refuses repeated flags', (t) => {
 const f=fixture(t);
 const ok=spawnSync(process.execPath,[cli,'merge-ready',f.wt,'--pr','21','--method','merge'],{cwd:f.wt,env:f.env,encoding:'utf8'});
 assert.equal(ok.status,0,ok.stderr+ok.stdout);assert.match(ok.stdout,/merge-ready PR #21 \(acme\/app, remote origin\): ready/);assert.match(ok.stdout,/gh pr merge 21 --merge --match-head-commit [0-9a-f]{40}/);
 f.set({pr:{...f.pr,isDraft:true}});
 const stop=spawnSync(process.execPath,[cli,'merge-ready',f.wt,'--pr','21','--json'],{cwd:f.wt,env:f.env,encoding:'utf8'});
 assert.equal(stop.status,2);assert.equal(JSON.parse(stop.stdout).ready,false);
 const bad=spawnSync(process.execPath,[cli,'merge-ready',f.wt,'--pr','21','--pr','22'],{cwd:f.wt,env:f.env,encoding:'utf8'});assert.notEqual(bad.status,0);
 const help=spawnSync(process.execPath,[cli,'merge-ready','--help'],{encoding:'utf8'});assert.match(help.stdout,/mergeせず/);
});

test('the default runner returns the exit and output of a command', () => {
 const r=defaultRunner(process.execPath,['-e','process.stdout.write("x");process.exit(3)']);
 assert.equal(r.status,3);assert.equal(r.stdout,'x');
});
