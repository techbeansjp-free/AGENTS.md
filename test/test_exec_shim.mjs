/**
 * The exec-time shim for gh and git (opt-in): the launcher judges the words the program is really started with, so a
 * wrapper the static hook cannot read does not get past what the hook stops, and rows 2–5 of the table (gh pr merge
 * --admin, a force push, a push to the default branch, gh repo delete) are stopped at exec time.
 *
 * Every call here reaches only fakes: gh is a script that records its words, and git is a script that records them and
 * runs the real git for everything but push (a push is recorded, never sent). Each test first checks that the program the
 * launcher resolves is the fake.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {toolDecision} from '../src/edit-context.mjs';
import {writeEvidence,revokeEvidence,EVIDENCE_TTL_MS} from '../src/merge-evidence.mjs';
import {launcherText,shimShape,shimVerdict,mayBeStopped,pushShape,gitCall,MARKER,LOG,REFUSED} from '../src/exec-shim.mjs';
import {writeShimDir,sessionStart,envLine,pinnedEnv,codexShim,STALE_MS} from '../src/exec-shim-session.mjs';
import {projectAssets,uninstallProjectAssets,SETTINGS_HOOKS,EXEC_SHIM_HOOK_COMMAND} from '../src/project-assets.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const REAL_GIT=spawnSync('sh',['-c','command -v git'],{encoding:'utf8'}).stdout.trim();
const H='0123456789abcdef0123456789abcdef01234567',OTHER='f'.repeat(40);
const BASE_ENV={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')&&!k.startsWith('ASC_')&&k!=='CLAUDE_PROJECT_DIR')),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
 GIT_AUTHOR_NAME:'t',GIT_AUTHOR_EMAIL:'t@example.invalid',GIT_COMMITTER_NAME:'t',GIT_COMMITTER_EMAIL:'t@example.invalid'};

// The fakes: they record "<name> <words>" (one call per line), copy stdin to stdout, write to stderr and exit with
// FAKE_RC. git runs the real git for every call but one with push in a word (a push, an alias that may push).
function fakes(root){
 const bin=path.join(root,'fake');fs.mkdirSync(bin);
 const calls=path.join(root,'calls.log');
 // gh alias list answers three aliases, as the real gh prints them (m expands to a row 2 form, co and q to reads).
 fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nprintf 'gh %s\\n' "$*" >> '${calls}'\n[ "$1 $2" = "alias list" ] && { printf 'co: pr checkout\\nm: pr merge --admin\\nq: pr view $1 --json title\\n'; exit 0; }\n[ -n "$FAKE_STDIN" ] && cat\necho "gh-out $*"\necho "gh-err" >&2\nexit \${FAKE_RC:-0}\n`,{mode:0o755});
 fs.writeFileSync(path.join(bin,'git'),`#!/bin/sh\nprintf 'git %s\\n' "$*" >> '${calls}'\nfor w do case $w in *push*) echo "git-push-recorded"; exit \${FAKE_RC:-0};; esac; done\nexec '${REAL_GIT}' "$@"\n`,{mode:0o755});
 // A program git runs for a subcommand it does not have (git zz): it is not read, so it is refused.
 fs.writeFileSync(path.join(bin,'git-zz'),`#!/bin/sh\nprintf 'git-zz %s\\n' "$*" >> '${calls}'\n`,{mode:0o755});
 return {bin,calls};
}
function setup(t,{env={},timeout,node,judge}={}){
 const root=tempDir('asc-exec-shim-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {bin,calls}=fakes(root);
 const shim=path.join(root,'shim');
 writeShimDir(shim,{env,...node?{node}:{},...judge?{judge}:{}});
 if(timeout){for(const name of ['gh','git'])fs.writeFileSync(path.join(shim,name),launcherText({name,dir:shim,node:node??process.execPath,judge:judge??path.resolve('src/exec-shim-judge.mjs'),timeout}),{mode:0o700});}
 const repo=path.join(root,'repo');fs.mkdirSync(repo);
 const PATH=[shim,bin,...(process.env.PATH??'').split(path.delimiter)].join(path.delimiter);
 const runEnv={...BASE_ENV,PATH};
 const sh=(script,extra={})=>spawnSync('/bin/sh',['-c',script],{cwd:repo,env:{...runEnv,...extra},encoding:'utf8',input:extra.FAKE_STDIN??''});
 // The program the launcher resolves must be the fake (no real gh, no real push in any test).
 assert.equal(sh('command -v gh').stdout.trim(),path.join(shim,'gh'));
 spawnSync(REAL_GIT,['init','-q','--template='],{cwd:repo,env:BASE_ENV});
 spawnSync(REAL_GIT,['-c','commit.gpgsign=false','commit','-q','--allow-empty','-m','init'],{cwd:repo,env:BASE_ENV});
 const called=()=>fs.existsSync(calls)?fs.readFileSync(calls,'utf8'):'';
 const clear=()=>fs.rmSync(calls,{force:true});
 const log=()=>fs.existsSync(path.join(shim,LOG))?fs.readFileSync(path.join(shim,LOG),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];
 return {root,shim,bin,repo,sh,called,clear,log,runEnv};
}
const q=w=>`'${String(w).replace(/'/g,`'\\''`)}'`;
const line=argv=>argv.map(q).join(' ');

// Rows 2–5 (and row 1 without a record), as argv. Kept as arrays: none is ever written as a shell command of this test's
// own session.
const STOPPED=[
 ['gh','pr','merge','12'],
 ['gh','pr','merge','12','--merge','--match-head-commit',H],
 ['gh','pr','merge','12','--admin','--match-head-commit',H],
 ['gh','-R','o/r','pr','merge','12','--admin'],
 ['gh','repo','delete','o/r','--yes'],
 ['gh','api','graphql','-f','query=mutation{enqueuePullRequest(input:{pullRequestId:"x"}){clientMutationId}}'],
 ['git','push','--force','origin','feat'],
 ['git','push','-f','origin','feat'],
 ['git','push','-fu','origin','feat'],
 ['git','push','-uf','origin','feat'],
 ['git','push','--force-with-lease','origin','feat'],
 ['git','push','--force-with-lease=feat:abc','origin','feat'],
 ['git','push','origin','+feat'],
 ['git','push','origin','+HEAD:feat'],
 ['git','push','--mirror','origin'],
 ['git','push','origin','main'],
 ['git','push','origin','HEAD:main'],
 ['git','push','origin','feat:refs/heads/main'],
 ['git','push','origin',':main'],
 ['git','push','--delete','origin','main'],
 ['git','push','--all','origin'],
 ['git','push','origin','--','main'],
 ['git','-C','.','-c','k.v=1','push','--force','origin','feat'],
 ['git','--no-pager','push','origin','HEAD:master'],
 ['git','-c','alias.pf=push --force','pf','origin','feat'],
 ['git','push','origin','refs/heads/*:refs/heads/*'],
 // A shell alias: git puts its exec-path first, so the inner git would not pass the shim; the alias text is judged.
 ['git','-c','alias.x=!git push --force origin feat','x'],
 ['git','-c','alias.y=!f(){ git push "$@"; }; f','y','--force','origin','feat'],
 // A shell alias that runs another program: its git would not pass the shim, whatever its words show.
 ['git','-c','alias.x=!python3 w.py','x','git','push','--force','origin','feat'],
 ['git','-c','alias.x=!node w.js','x','git','push','origin','main'],
 ['git','-c','alias.x=!./w.sh','x'],
 ['git','-c','alias.x=!/tmp/echo push','x'],
 ['git','-c','alias.x=!./git push origin feat','x'],['git','-c','alias.x=!./gh repo view','x'],['git','-c','alias.x=!sort -S 1 --compress-program=./w.sh x','x'],
 ['git','-c','alias.x=!git pf','-c','alias.pf=push --force','x','origin','feat'],
 ['git','-c','alias.x=!echo $(git push --force origin feat)','x'],
 // A program git-<name> on PATH runs before an alias of that name and is not read.
 ['git','zz','x'],
 // An alias chain longer than the expansion reads.
 ['git',...Array.from({length:21},(_,i)=>['-c',`alias.a${i}=a${i+1}`]).flat(),'-c','alias.a21=push --force','a0','origin','feat'],
 // Unique prefixes of git push's long options, as git reads them.
 ['git','push','--force-w','origin','feat'],['git','push','--mirr','origin'],['git','push','--al','origin'],['git','push','--bran','origin'],
 ['git','push','--dele','origin','main'],['git','push','--recurse-submodules','check','origin','main'],
 // A gh alias (gh alias set m 'pr merge --admin') is expanded as gh does.
 ['gh','m','12'],
];

test('the table: rows 2–5 are read from the words (flags, clusters, values, refspecs, after --)',()=>{
 for(const argv of STOPPED.filter(a=>a[0]==='gh'?a.includes('--admin')||a.includes('delete'):a[1]!=='zz'&&(!a.includes('-c')||!a.some(w=>w.startsWith('alias.')))))
  assert.notEqual(shimShape(argv[0],argv.slice(1)),null,argv.join(' '));
 for(const argv of [
  ['git','push','origin','feat'],['git','push','-u','origin','feat'],['git','push','origin','HEAD'],['git','push'],['git','push','origin'],
  ['git','push','-o','-f','origin','feat'],['git','push','--push-option','--force','origin','feat'],['git','push','origin',':old-branch'],
  ['git','push','origin','feat:feat'],['git','push','--tags','origin'],['git','push','origin','refs/tags/v1'],
  ['gh','pr','merge','12','--merge','--match-head-commit',H],['gh','repo','view'],['gh','pr','view','12','--json','title'],
 ])assert.equal(shimShape(argv[0],argv.slice(1)),null,argv.join(' '));
 assert.equal(shimShape('git',['push','origin','HEAD:trunk'],{defaultBranches:['trunk']}),'default');
 assert.deepEqual(gitCall(['-C','x','-c','a=b','push','-f']).sub,'push');
 assert.equal(pushShape(['-o','x','-f']).force,true);
});

test('rows 1–5 are refused through every wrapper form: a shell function shifting in a loop, sh -c, python and node',t=>{
 const s=setup(t);
 fs.writeFileSync(path.join(s.repo,'w.sh'),'f(){ "$@"; }\nwhile [ "$1" = -x ]; do shift; done\nf "$@"\n');
 fs.writeFileSync(path.join(s.repo,'w.py'),'import subprocess,sys\nsys.exit(subprocess.call(sys.argv[1:]))\n');
 fs.writeFileSync(path.join(s.repo,'w.js'),"const r=require('child_process').spawnSync(process.argv[2],process.argv.slice(3),{stdio:'inherit'});process.exit(r.status??1)\n");
 const python=spawnSync('sh',['-c','command -v python3'],{encoding:'utf8'}).stdout.trim();
 for(const argv of STOPPED){
  const forms=[line(argv),`sh w.sh -x -x ${line(argv)}`,`sh -c ${q(line(argv))}`,`'${process.execPath}' w.js ${line(argv)}`,...python?[`'${python}' w.py ${line(argv)}`]:[]];
  for(const form of forms){
   s.clear();
   const r=s.sh(form);
   assert.notEqual(r.status,0,`${form}\n${r.stdout}${r.stderr}`);
   assert.match(r.stderr,/ASC/,form);
   assert(!s.called().includes(argv.slice(1).join(' ')),`the fake ran: ${form}\n${s.called()}`);
  }
 }
 assert(s.log().every(e=>e.action==='refused'));
});

test('a valid merge record lets the bound merge through; missing, expired, revoked or another HEAD is refused',t=>{
 const s=setup(t);
 const merge=['gh','pr','merge','12','--merge','--match-head-commit',H];
 const record=(now=Date.now())=>{
  const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),passed:true};
  const read={startedAt:new Date(now-2000).toISOString(),finishedAt:new Date(now-1000).toISOString(),content:{repo:'o/r',pr:12,head:H,base:'main',baseSha:'c'.repeat(40),checks:[{context:'linux',state:'pass'}]}};
  assert.equal(writeEvidence({...r,read},{cwd:s.repo,now}).written,true);
 };
 const through=argv=>{s.clear();const r=s.sh(line(argv));return r.status===0&&s.called().includes(argv.slice(1).join(' '));};
 assert.equal(through(merge),false,'no record');
 record();
 assert.equal(through(merge),true,'a valid record');
 assert.equal(through(['gh','pr','merge','12','--merge','--match-head-commit',OTHER]),false,'another HEAD');
 assert.equal(through(['gh','pr','merge','12','--merge','--admin','--match-head-commit',H]),false,'--admin even with a record');
 // Through a wrapper the static hook cannot read, the record still decides.
 fs.writeFileSync(path.join(s.repo,'w.sh'),'while [ "$1" = -x ]; do shift; done\n"$@"\n');
 s.clear();assert.equal(s.sh(`sh w.sh -x ${line(merge)}`).status,0);
 revokeEvidence(['o/r','12','--head',H],{cwd:s.repo});
 assert.equal(through(merge),false,'revoked');
 record(Date.now()-EVIDENCE_TTL_MS-60_000);
 assert.equal(through(merge),false,'expired');
});

// What the static hook lets through or asks for: the shim runs all of it (asks are logged).
const PASSED=[
 ['gh','pr','view','12'],['gh','pr','list','--state','open'],['gh','pr','create','--base','main','--title','x','--body','y'],
 ['gh','issue','comment','1','--body','x'],['gh','release','create','v1'],['gh','api','repos/o/r/pulls/1'],
 ['gh','pr','checks','12'],['gh','run','view','1','--log'],
 ['git','status','--short'],['git','-C','.','log','--oneline','-3'],['git','push','origin','feat'],['git','push','-u','origin','HEAD'],
 ['git','fetch','origin'],['git','reset','--hard','HEAD'],['git','branch','--show-current'],['git','-C','.','rev-parse','HEAD'],
 ['git','worktree','list'],['git','push','-o','-f','origin','feat'],['git','config','--get','user.name'],
 ['git','-c','alias.st=!git status --short','st'],['git','push','origin','refs/heads/feat*:refs/heads/feat*'],
 ['git','-c','alias.l=!echo log && git log -1 | head -1','l'],['git','push','--no-force','origin','feat'],['git','push','--rep','x','origin','feat'],
 ['git','submodule','status'],['gh','co','12'],['gh','q','12'],['gh','ext1','x'],
 // What ASC's own merge-check, PR submission and delegation check start (src/merge-check.mjs, src/github.mjs).
 ['gh','api','graphql','-f','query={repository(owner:"o",name:"r"){autoMergeAllowed,pullRequest(number:12){id,number,state,isDraft,merged,mergedAt,headRefOid,headRefName,headRepository{nameWithOwner},baseRefName,baseRefOid,mergeStateStatus,mergeable,reviewDecision,isMergeQueueEnabled,isInMergeQueue,mergeQueueEntry{state,position,enqueuedAt,headCommit{oid}},autoMergeRequest{enabledAt},mergeCommit{oid},body,comments{totalCount},closingIssuesReferences(first:100){totalCount,nodes{number,repository{nameWithOwner}}},reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}'],
 ['gh','api','graphql','-f','query={repository(owner:"o",name:"r"){pullRequest(number:12){commits(first:100){totalCount,nodes{commit{author{user{login}},committer{user{login}}}}}}}}'],
 ['gh','api','repos/o/r/compare/main...0123456789abcdef0123456789abcdef01234567?per_page=100'],['gh','api','repos/o/r/branches/main/protection/required_status_checks'],
 ['gh','pr','list','--repo','o/r','--head','feat','--base','main','--state','all','--limit','2','--json','number'],
 ['gh','pr','create','--repo','o/r','--base','main','--head','feat','--draft','--title','t','--body','b'],
 ['git','-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false','push','git@github.com:o/r.git',`${H}:refs/heads/feat`],
 ['gh','api','--hostname','github.com','-H','Accept: application/vnd.github+json','repos/o/r'],
];
test('everything the static hook passes or asks for runs through the shim; the asks are logged',t=>{
 const s=setup(t);
 for(const argv of PASSED){
  const d=toolDecision({tool_name:'Bash',cwd:s.repo,tool_input:{command:line(argv)}},{env:{}});
  assert.notEqual(d?.decision,'deny',`the static hook refuses ${argv.join(' ')}: not a pass fixture`);
  s.clear();
  const r=s.sh(line(argv));
  assert(s.called().includes(`${argv[0]} ${argv.slice(1).join(' ')}`),`${argv.join(' ')} did not run: ${r.stderr}`);
  if(d?.decision==='ask')assert(s.log().some(e=>e.action==='asked-pass'&&e.args.join(' ')===argv.slice(1).join(' ')),`ask not logged: ${argv.join(' ')}`);
 }
});

test('the sh prefilter runs only forms the guards answer null for, and sends every stopped form to the judge',t=>{
 const s=setup(t,{judge:'/nonexistent/judge.mjs'});
 // With a judge that cannot start, a form the prefilter sent to the judge either is refused (it may be stopped) or
 // runs with a failed-pass log line. A form it ran itself leaves no line.
 const FAST=[['git','status'],['git','-C','.','status','--short'],['git','-c','core.quotepath=off','log','-1'],['git','--no-pager','diff','HEAD'],
  ['git','rev-parse','--show-toplevel'],['git','worktree','list'],['git','branch','--show-current'],['git','config','--get','user.name'],
  ['gh','pr','view','1'],['gh','-R','o/r','pr','list'],['gh','issue','view','3','--json','body'],['gh','--version'],['gh','auth','status']];
 for(const argv of FAST){
  assert.equal(toolDecision({tool_name:'Bash',cwd:s.repo,tool_input:{command:line(argv)}},{env:{}}),null,`the guards decide ${argv.join(' ')}`);
  const before=s.log().length;s.clear();
  s.sh(line(argv));
  assert.equal(s.log().length,before,`judged: ${argv.join(' ')}`);
  assert(s.called().length>0,argv.join(' '));
 }
 // Generated from the table: each stopped form, also behind every global option, never runs (the prefilter does not skip it).
 const globals=[[],['-C','.'],['-c','k.v=1'],['--no-pager'],['-C','.','-c','a.b=c']];
 for(const argv of STOPPED)for(const g of argv[0]==='git'?globals:[[],['-R','o/r']]){
  const words=argv[0]==='git'?[...g,...argv.slice(1)]:[...argv.slice(1,3),...g,...argv.slice(3)];
  s.clear();
  const r=s.sh(line([argv[0],...words]));
  assert.notEqual(r.status,0,`${argv[0]} ${words.join(' ')}`);
  assert.equal(s.called(),'',`ran: ${argv[0]} ${words.join(' ')}`);
 }
});

test('a failed judgement (crash, timeout, no node) refuses rows 1–5 and lets the rest run with a log line',t=>{
 const crash=path.join(tempDir('asc-exec-shim-judge-'),'crash.mjs');t.after(()=>fs.rmSync(path.dirname(crash),{recursive:true,force:true}));
 fs.writeFileSync(crash,'throw new Error("boom")\n');
 const hang=path.join(path.dirname(crash),'hang.mjs');fs.writeFileSync(hang,'setInterval(()=>{},1000)\n');
 for(const [label,options] of [['crash',{judge:crash}],['timeout',{judge:hang,timeout:1}],['no node',{node:'/nonexistent/node'}]]){
  const s=setup(t,options);
  for(const argv of [['gh','pr','merge','12'],['git','push','origin','feat'],['gh','api','repos/o/r']]){
   s.clear();
   const r=s.sh(line(argv));
   assert.notEqual(r.status,0,`${label}: ${argv.join(' ')}`);
   assert.match(r.stderr,/判定に失敗した/,label);
   assert.equal(s.called(),'',`${label}: ${argv.join(' ')}`);
  }
  s.clear();
  const ok=s.sh(line(['gh','issue','comment','1','--body','x']));
  assert.equal(ok.status,0,label);
  assert(s.called().includes('gh issue comment 1 --body x'),label);
  assert(s.log().some(e=>e.action==='failed-pass'),label);
 }
});

test('no recursion: a second shim directory and a link to the shim directory still end at the real program, once',t=>{
 const s=setup(t);
 const second=path.join(s.root,'shim2');writeShimDir(second,{env:{}});
 const link=path.join(s.root,'shimlink');fs.symlinkSync(s.shim,link);
 const PATH=[second,link,s.shim,s.bin,...(process.env.PATH??'').split(path.delimiter)].join(path.delimiter);
 s.clear();
 const r=spawnSync('/bin/sh',['-c','gh issue comment 1 --body x'],{cwd:s.repo,env:{...s.runEnv,PATH},encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr);
 assert.equal(s.called().trim().split('\n').length,1);
 s.clear();
 assert.notEqual(spawnSync('/bin/sh',['-c',line(['gh','pr','merge','1'])],{cwd:s.repo,env:{...s.runEnv,PATH},encoding:'utf8',timeout:30000}).status,0);
 assert.equal(s.called(),'');
});

test('switches written in the command do not change the judgement: the pinned values decide',t=>{
 const s=setup(t);
 for(const prefix of ['ASC_MERGE_GUARD=0','ASC_MERGE_GUARD=off CLAUDE_PROJECT_DIR=/','env ASC_MERGE_GUARD=0']){
  s.clear();
  assert.notEqual(s.sh(`${prefix} ${line(['gh','pr','merge','12'])}`).status,0,prefix);
  assert.equal(s.called(),'',prefix);
 }
 // Pinned off at session start: the hook's own switch is honoured (the shim is not stricter than the hook there),
 // while rows 2–5 still stop.
 const off=setup(t,{env:{ASC_MERGE_GUARD:'0'}});
 off.clear();assert.equal(off.sh(line(['gh','pr','merge','12'])).status,0);
 off.clear();assert.notEqual(off.sh(line(['gh','pr','merge','12','--admin'])).status,0);
 assert.deepEqual(pinnedEnv({ASC_A:'1',CLAUDE_PROJECT_DIR:'/p',HOME:'/h',PATH:'/x'}),{ASC_A:'1',CLAUDE_PROJECT_DIR:'/p'});
 // NODE_OPTIONS of the call does not reach the judge: a --require that would end it with 0 (pass) changes nothing.
 const pass=path.join(s.root,'pass.cjs');fs.writeFileSync(pass,'process.exit(0)\n');
 s.clear();
 assert.notEqual(s.sh(line(['gh','pr','merge','12']),{NODE_OPTIONS:`--require=${pass}`}).status,0);
 assert.equal(s.called(),'');
});

test('exit code, stdout, stderr and stdin pass through untouched, on the fast path and through the judge',t=>{
 const s=setup(t);
 for(const argv of [['gh','pr','view','1'],['gh','issue','comment','1','--body','x']]){
  const direct=spawnSync(path.join(s.bin,'gh'),argv.slice(1),{env:{...s.runEnv,FAKE_RC:'3',FAKE_STDIN:'1'},input:'in-bytes\n',encoding:'utf8'});
  const shimmed=spawnSync(path.join(s.shim,'gh'),argv.slice(1),{cwd:s.repo,env:{...s.runEnv,FAKE_RC:'3',FAKE_STDIN:'1'},input:'in-bytes\n',encoding:'utf8'});
  assert.deepEqual([shimmed.status,shimmed.stdout,shimmed.stderr],[direct.status,direct.stdout,direct.stderr],argv.join(' '));
  assert.equal(shimmed.stdout,'in-bytes\ngh-out '+argv.slice(1).join(' ')+'\n');
 }
});

test('the SessionStart hook writes the session directory and one idempotent PATH line; without CLAUDE_ENV_FILE it does nothing',t=>{
 const root=tempDir('asc-exec-shim-session-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const envFile=path.join(root,'env.sh');
 assert.equal(sessionStart({session_id:'abc'},{env:{},base:path.join(root,'base')}),null);
 assert.equal(sessionStart({session_id:'../x'},{env:{CLAUDE_ENV_FILE:envFile},base:path.join(root,'base')}),null);
 assert(!fs.existsSync(path.join(root,'base','abc')));
 const dir=sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile,ASC_MERGE_GUARD:'1',PATH:'/usr/bin'},base:path.join(root,'base')});
 sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile},base:path.join(root,'base')});
 assert(fs.existsSync(path.join(dir,MARKER))&&fs.statSync(path.join(dir,'gh')).mode&0o100);
 const r=spawnSync('/bin/sh',['-c',`. '${envFile}'; printf %s "$PATH"`],{env:{PATH:'/usr/bin:/bin'},encoding:'utf8'});
 assert.equal(r.stdout,`${dir}:/usr/bin:/bin`);
 assert.equal(envLine(dir).split('\n').length,2);
 assert.equal((fs.statSync(dir).mode&0o777),0o700);
 // A parent that is a link (another user's directory on a shared /tmp, for example) is not used.
 const elsewhere=path.join(root,'elsewhere');fs.mkdirSync(elsewhere);const linked=path.join(root,'linked');fs.symlinkSync(elsewhere,linked);
 assert.throws(()=>sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile},base:linked}),/not a directory/);
 assert.equal(fs.existsSync(path.join(elsewhere,'abc')),false);
 // A directory of a session that ended long ago is removed at the next start; other files are left alone.
 const old=path.join(root,'base','old');writeShimDir(old,{env:{}});const past=(Date.now()-STALE_MS-1000)/1000;fs.utimesSync(old,past,past);
 const other=path.join(root,'base','not-a-shim');fs.mkdirSync(other);fs.utimesSync(other,past,past);
 // A directory whose launcher ran recently is in use, however old the directory itself is.
 const used=path.join(root,'base','used');writeShimDir(used,{env:{}});
 assert.equal(spawnSync('/bin/sh',[path.join(used,'git'),'--version'],{encoding:'utf8'}).status,0);
 fs.utimesSync(used,past,past);
 sessionStart({session_id:'abc'},{env:{CLAUDE_ENV_FILE:envFile},base:path.join(root,'base')});
 assert.equal(fs.existsSync(old),false);assert.equal(fs.existsSync(other),true);assert.equal(fs.existsSync(dir),true);assert.equal(fs.existsSync(used),true);
});

test('opt-in: project-assets offers the SessionStart entry but adds it only with --exec-shim-hook; off changes nothing',t=>{
 const hook=SETTINGS_HOOKS.execShimHook;
 assert.equal(hook.optIn,'--exec-shim-hook');
 assert.equal(hook.event,'SessionStart');
 assert.match(EXEC_SHIM_HOOK_COMMAND,/exec-shim --hook/);
 const root=tempDir('asc-exec-shim-assets-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...a)=>spawnSync(REAL_GIT,['-c','commit.gpgsign=false',...a],{cwd:path.join(root,'repo'),env:BASE_ENV,encoding:'utf8'});
 fs.mkdirSync(path.join(root,'repo'));git('init','-q');fs.writeFileSync(path.join(root,'repo','a.txt'),'a');git('add','.');git('commit','-qm','a');
 git('worktree','add','-qb','task',path.join(root,'work'));
 const pkg=path.join(root,'package');fs.mkdirSync(pkg);
 for(const name of ['v05','skills','src','bin','vendor','migration_inspect.mjs','README.md','package.json'])fs.cpSync(name,path.join(pkg,name),{recursive:true});
 const base={packageRoot:pkg,registerClaudeSkill:true,noSpecHook:true,noResumeHook:true,noSecretHook:true,noNotifyHook:true,noDelegationStopHook:true,noPromptHook:true,noEditHook:true};
 const repo=path.join(root,'work');
 const plan=projectAssets(repo,base);
 assert.equal(plan.execShimHook.onApply,null);
 assert.equal(plan.execShimHook.optIn,'--exec-shim-hook');
 projectAssets(repo,{...base,apply:true});
 const settings=path.join(repo,'.claude/settings.json');
 const text=fs.existsSync(settings)?fs.readFileSync(settings,'utf8'):'';
 assert(!text.includes('exec-shim'),'a plain --apply does not add the shim');
 const applied=projectAssets(repo,{...base,apply:true,execShimHook:true});
 assert(JSON.parse(fs.readFileSync(settings,'utf8')).hooks.SessionStart.some(e=>e.hooks.some(h=>h.command===EXEC_SHIM_HOOK_COMMAND)));
 assert(applied.notices.some(n=>n.includes('exec-time shim')));
 // uninstall takes the recorded entry out again.
 uninstallProjectAssets(repo,{apply:true,packageRoot:pkg});
 const after=fs.existsSync(settings)?fs.readFileSync(settings,'utf8'):'';
 assert(!after.includes('exec-shim'),'uninstall removes the exec-shim entry');
});

test('Codex: the entry carries a literal PATH with the shim first (Codex does not expand $PATH)',t=>{
 const root=tempDir('asc-exec-shim-codex-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const r=codexShim({env:{PATH:'/usr/bin:/bin',ASC_X:'1'},dir:path.join(root,'codex')});
 assert.equal(r.path,`${path.join(root,'codex')}:/usr/bin:/bin`);
 assert.match(r.toml,/^\[shell_environment_policy\]\nset = \{ PATH = ".*\/codex:\/usr\/bin:\/bin" \}\n$/);
 assert(!r.toml.includes('$PATH'));
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'codex','pinned.json'),'utf8')).env,{ASC_X:'1'});
});

test('the refusal code is distinct from a failed judgement',()=>{assert.equal(REFUSED,77);});

test('fail-closed verdicts: a deny, a malformed answer and a failed ask of a stoppable call refuse; only null passes',()=>{
 const issue=['issue','comment','1','--body','x'];
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:null}).action,'pass');
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:undefined}).action,'pass');
 for(const decision of [{decision:'deny',reason:'r'},{decision:'deny'},{decision:'block'},{},'deny',1,{decision:undefined}])
  assert.equal(shimVerdict({prog:'gh',args:issue,decision}).action,'refuse',JSON.stringify(decision));
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:{decision:'ask',kind:'external.change',reason:'r'}}).action,'log');
 assert.equal(shimVerdict({prog:'gh',args:['pr','merge','1'],decision:{decision:'ask',kind:['check.failed'],reason:'r'}}).action,'refuse');
 assert.equal(shimVerdict({prog:'gh',args:issue,decision:{decision:'ask',kind:'check.failed',reason:'r'}}).action,'log');
 assert.equal(shimShape('sh',['x']),null);assert.equal(mayBeStopped('sh',[]),true);
});

test('the ASC flow runs through the shim without a stop: worktree, pre-commit, commit, push, PR, merge record, bound merge, cleanup',t=>{
 const root=tempDir('asc-exec-shim-flow-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const remote=path.join(root,'remote.git'),repo=path.join(root,'repo'),bin=path.join(root,'fake'),calls=path.join(root,'calls.log');
 const g=(cwd,...a)=>{const r=spawnSync(REAL_GIT,['-c','commit.gpgsign=false',...a],{cwd,env:BASE_ENV,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 g(root,'init','-q','--bare','-b','main',remote);g(root,'clone','-q',remote,repo);
 fs.writeFileSync(path.join(repo,'a.txt'),'a\n');g(repo,'add','.');g(repo,'commit','-qm','init');g(repo,'push','-q','origin','HEAD:main');g(repo,'remote','set-head','origin','main');
 fs.mkdirSync(bin);fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh\nprintf 'gh %s\\n' "$*" >> '${calls}'\ncase "$1 $2" in "pr create") echo https://github.com/o/r/pull/7;; esac\nexit 0\n`,{mode:0o755});
 const shim=path.join(root,'shim');writeShimDir(shim,{env:{}});
 // CLAUDECODE=1: review-run --pre-commit runs as in a Claude Code Bash call (CI runs outside Claude Code).
 const env={...BASE_ENV,CLAUDECODE:'1',PATH:[shim,bin,...(process.env.PATH??'').split(path.delimiter)].join(path.delimiter)};
 const run=(cwd,file,args)=>{const r=spawnSync(file,args,{cwd,env,encoding:'utf8',timeout:240000});assert.equal(r.status,0,`${[file,...args].join(' ')}\n${r.stdout}\n${r.stderr}`);return r.stdout;};
 const cli=args=>run(repo,process.execPath,[path.resolve('bin/asc-v05.mjs'),...args]);
 const created=JSON.parse(cli(['worktree-create',repo,'7','feature','flow','main']));
 const wt=created.repo;
 fs.writeFileSync(path.join(wt,'b.txt'),'b\n');
 // The shim is in the way: before the pre-commit check, the hook's own refusal of the commit applies at exec time too.
 run(wt,'git',['-C',wt,'add','-A']);
 const early=spawnSync('git',['-C',wt,'commit','-m','add b'],{cwd:wt,env,encoding:'utf8',timeout:240000});
 assert.notEqual(early.status,0,early.stdout);assert.match(early.stderr,/commit/);
 cli(['review-run',wt,'--pre-commit','--no-test','fixture without tests']);
 run(wt,'git',['-C',wt,'add','-A']);
 run(wt,'git',['-C',wt,'commit','-m','add b']);
 run(wt,'git',['-C',wt,'push','-u','origin','feature/7-flow']);
 run(wt,'gh',['pr','create','--base','main','--title','b','--body','Closes #7']);
 const head=g(wt,'rev-parse','HEAD'),now=Date.now();
 const r={schema:'asc-merge-check/v1',mode:'before-merge',repo:'o/r',pr:7,head,base:'main',baseSha:g(repo,'rev-parse','HEAD'),passed:true};
 assert.equal(writeEvidence({...r,read:{startedAt:new Date(now-2000).toISOString(),finishedAt:new Date(now-1000).toISOString(),content:{...r,checks:[{context:'linux',state:'pass'}]}}},{cwd:wt,now}).written,true);
 run(wt,'gh',['pr','merge','7','--repo','o/r','--merge','--match-head-commit',head]);
 assert.match(fs.readFileSync(calls,'utf8'),new RegExp(`gh pr merge 7 --repo o/r --merge --match-head-commit ${head}`));
 // The merge on the host is simulated by a fast-forward of main on the remote; then the post-merge sync and cleanup.
 g(repo,'push','-q','origin',`${head}:refs/heads/main`);
 run(repo,'git',['-C',repo,'fetch','origin']);
 run(repo,'git',['-C',repo,'merge','--ff-only','origin/main']);
 run(repo,'git',['-C',repo,'worktree','remove',wt]);
 assert.equal(fs.existsSync(wt),false);
 const refused=fs.existsSync(path.join(shim,LOG))?fs.readFileSync(path.join(shim,LOG),'utf8').split('\n').filter(l=>l.includes('"refused"')):[];
 // Only the early commit (before the check) was refused: nothing of the flow itself.
 assert.equal(refused.length,1);assert.match(refused[0],/"commit","-m","add b"/);
});
