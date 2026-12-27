/**
 * #2603: a `git commit` after a failed `review-run --pre-commit` is refused by the hook, never asked: in the same call
 * (the check piped into tee, or joined by `;`), and in a later call (the record of the check: failed, passed on another
 * tree, missing). A commit after a pass, a message-only amend, and a commit outside a worktree made by worktree-create
 * are not judged.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,setup} from './helpers/review-run-fixtures.mjs';
import {commitChainDecision,commitRecordDecision,toolDecision,DECISIONS} from '../src/edit-context.mjs';
import {recordOrigin,reviewStateDir,PRE_COMMIT_FILE,preCommitTested} from '../src/review-run.mjs';
import {preCommitState} from '../src/review-record.mjs';

process.env.CLAUDE_CONFIG_DIR=tempDir('asc-2603-config-');
const cli=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','bin','asc-v05.mjs');
const RULES={env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR},platform:'linux',managed:path.join(process.env.CLAUDE_CONFIG_DIR,'no-managed.json')};
const call=(command,cwd,extra={})=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command},...extra});
const commitOf=repo=>`git -C ${repo} add -A && git -C ${repo} commit -m 'fix: x'`;
// An ASC worktree: the origin record worktree-create writes, and a change to commit.
function ascRepo(t,options={testCommand:true}){
 const f=setup(t,options);
 recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
 assert.ok(fs.existsSync(path.join(reviewStateDir(f.repo),'origin.json')));
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 return f;
}
const record=f=>JSON.parse(fs.readFileSync(path.join(reviewStateDir(f.repo),PRE_COMMIT_FILE),'utf8'));

test('#2603: after a failed --pre-commit the commit of a later call is refused with the chain; after a pass it is not',async t=>{
 const f=ascRepo(t);
 f.failTests(true);
 const failed=await f.run(['--pre-commit']);
 assert.equal(failed.exitCode,2,failed.stdout);assert.equal(record(f).status,'failed');
 for(const command of [commitOf(f.repo),`git -C ${f.repo} commit -am x`,`cd ${f.repo} && git commit -am x`]){
  const d=commitRecordDecision(call(command,f.root));
  assert.equal(d?.decision,'deny',command);
  assert.match(d.reason,/直前のcommit前の確認（review-run --pre-commit）が失敗した/);
  assert(d.reason.includes(`review-run ${f.repo} --issue 7 --pre-commit && git -C ${f.repo} add -A && git -C ${f.repo} commit -F`),d.reason);
  // Through the hook's decisions: a deny, not an ask.
  assert.equal(toolDecision(call(command,f.root))?.decision,'deny');
 }
 // From the worktree itself (cwd), without -C.
 assert.equal(commitRecordDecision(call('git commit -am x',path.join(f.repo,'lib')))?.decision,'deny');
 f.failTests(false);
 const passed=await f.run(['--pre-commit']);
 assert.equal(passed.exitCode,0,passed.stdout);assert.equal(record(f).status,'passed');
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root)),null);
 // The review after the commit still takes the test --pre-commit ran (the record keeps its fields).
 git(f.repo,'add','-A');git(f.repo,'commit','-m','fix: x');
 assert.ok(preCommitTested({stateDir:reviewStateDir(f.repo),worktree:f.repo,base:'main',o:{},recheck:false,bound:null,last:null}));
});

test('#2603: a change after the pass, or no check at all, is refused; HEAD\'s tree (a message-only amend) is not',async t=>{
 const f=ascRepo(t);
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');
 assert.match(commitRecordDecision(call(commitOf(f.repo),f.root))?.reason??'',/合格した内容と、このcommitが記録する内容が違う/);
 fs.rmSync(path.join(reviewStateDir(f.repo),PRE_COMMIT_FILE));
 assert.match(commitRecordDecision(call(commitOf(f.repo),f.root))?.reason??'',/今の作業treeに対して、commit前の確認（review-run --pre-commit）が走っていない/);
 git(f.repo,'checkout','--','lib/calc.mjs');
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} commit --amend -m 'fix: y'`,f.root)),null,'the tree is HEAD\'s');
});

test('#2603: the pass without a test (a light docs-only change or --no-test) is recorded and lets the commit through',async t=>{
 const f=ascRepo(t,{});
 const r=await f.run(['--pre-commit','--no-test','文書だけ']);
 assert.equal(r.exitCode,0,r.stdout);
 assert.equal(record(f).status,'passed');assert.equal(record(f).plan,null);
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root)),null);
 // The review after the commit takes no test from it.
 git(f.repo,'add','-A');git(f.repo,'commit','-m','docs: x');
 assert.equal(preCommitTested({stateDir:reviewStateDir(f.repo),worktree:f.repo,base:'main',o:{noTest:'文書だけ'},recheck:false,bound:null,last:null}),null);
});

test('#2603: outside a worktree made by worktree-create, under Codex, or with the chain in the call, nothing is judged',async t=>{
 const f=ascRepo(t);
 f.failTests(true);assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root,{asc_host:'codex'})),null,'Codex does not use the chain');
 // The chain itself is read by commitChainDecision (the record of the call before it is not this call's).
 const chain=`node ${cli} review-run ${f.repo} --pre-commit && git -C ${f.repo} add -A && git -C ${f.repo} commit -F /tmp/2603-m && node ${cli} review-run ${f.repo}`;
 assert.equal(commitRecordDecision(call(chain,f.root)),null);
 assert.equal(toolDecision(call(chain,f.root),{env:{}}),null);
 // Not a commit: other git commands and the word in an argument.
 for(const c of [`git -C ${f.repo} log --grep commit`,`echo 'git commit' > /dev/null`,`gh pr create --body 'git commit'`])assert.equal(commitRecordDecision(call(c,f.root)),null,c);
 // A repository without the origin record (not made by worktree-create).
 fs.rmSync(path.join(reviewStateDir(f.repo),'origin.json'));
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root)),null);
 const plain=tempDir('asc-2603-plain-');t.after(()=>fs.rmSync(plain,{recursive:true,force:true}));
 spawnSync('git',['init','-q',plain]);fs.writeFileSync(path.join(plain,'a'),'a');
 let spawned=0;
 assert.equal(commitRecordDecision(call('git add -A && git commit -m x',plain),{preCommitState:()=>{spawned++;return 'missing';}}),null);
 assert.equal(spawned,0,'no git is run outside an ASC worktree');
 assert(DECISIONS.includes(commitRecordDecision));
});

test('#2603: in one call, the check piped into tee or joined by ; or || is refused; && and set -o pipefail are not',()=>{
 const WT='/r/repo/.worktrees/20261227_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,tail=`git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`;
 const decide=command=>commitChainDecision(call(command,'/r/repo'),{commitRules:RULES});
 for(const c of [`${rr} --pre-commit 2>&1 | tee /tmp/2603.log && ${tail}`,`${rr} --pre-commit | tail -5 && ${tail}`,`${rr} --pre-commit; ${tail}`,`${rr} --pre-commit || ${tail}`,`${rr} --pre-commit\n${tail}`,`set -o pipefail; set +o pipefail; ${rr} --pre-commit | tee f && ${tail}`,`${rr} --pre-commit && if true; then :; fi; ${tail}`]){
  const d=decide(c);assert.equal(d?.decision,'deny',c);
  assert(d.reason.includes(`review-run ${WT} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
 }
 assert.match(decide(`${rr} --pre-commit 2>&1 | tee /tmp/2603.log && ${tail}`).reason,/pipeの終了値は最後の命令（teeなど）の値なので、確認が失敗してもcommitが進む.*set -o pipefail/);
 for(const c of [`${rr} --pre-commit && ${tail}`,`set -o pipefail; ${rr} --pre-commit 2>&1 | tee /tmp/2603.log && ${tail}`,`set -euo pipefail\n${rr} --pre-commit | tee f && ${tail}`,`${rr} --pre-commit > /tmp/2603.log 2>&1 && ${tail}`])assert.equal(decide(c),null,c);
});

test('#2603: the hook process refuses the commit after a failed check (deny, not ask)',async t=>{
 const f=ascRepo(t);
 f.failTests(true);assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 const run=command=>spawnSync(process.execPath,[cli,'edit-context','--hook'],{encoding:'utf8',input:JSON.stringify(call(command,f.root)),env:{...process.env,TMPDIR:f.root}});
 const r=run(commitOf(f.repo));
 assert.equal(r.status,0,r.stderr);
 const out=JSON.parse(r.stdout).hookSpecificOutput;
 assert.equal(out.permissionDecision,'deny');assert.match(out.permissionDecisionReason,/直前のcommit前の確認/);
});

test('#2603 (fail-closed): a record without the fields of a pass, of another schema or not JSON is no pass',async t=>{
 const f=ascRepo(t);
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const file=path.join(reviewStateDir(f.repo),PRE_COMMIT_FILE),{tree}=record(f);
 for(const bad of ['{}','null','[]','not json',JSON.stringify({schema:'asc-review-pre-commit/v1',status:'passed'}),JSON.stringify({schema:'asc-review-pre-commit/v1',status:'passed',tree:null}),JSON.stringify({schema:'asc-review-pre-commit/v1',status:'weird',tree}),JSON.stringify({schema:'other/v1',status:'passed',tree}),JSON.stringify({schema:'asc-review-pre-commit/v1',tree})]){
  fs.writeFileSync(file,bad);
  assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root))?.decision,'deny',bad);
 }
 // An origin record of another schema is not a worktree made by worktree-create (not judged), and an input without a
 // command or cwd judges nothing.
 fs.writeFileSync(file,'{}');
 assert.equal(commitRecordDecision({tool_name:'Bash',tool_input:{}}),null);
 assert.equal(commitRecordDecision({tool_name:'Bash',tool_input:{command:'git commit -m x'}}),null,'no cwd: the place cannot be read');
});

test('#2603 (review M1): the tree compared is the one the commit records: the index, -a, or git add -A in the call',async t=>{
 const f=ascRepo(t);
 // A failing change staged first, then a passing one in the worktree: a plain commit records the staged one.
 f.failTests(true);git(f.repo,'add','-A');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');f.failTests(false);
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 assert.match(commitRecordDecision(call(`git -C ${f.repo} commit -m x`,f.root))?.reason??'',/記録する内容が違う/);
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root)),null,'git add -A before it: the passed tree');
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} commit -am x`,f.root)),null,'-a: the tracked changes, the passed tree');
 // A pass on a tree with a new file: -a leaves it out, a pathspec cannot be told.
 fs.writeFileSync(path.join(f.repo,'lib/new.mjs'),'export const n=1;\n');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const c of [`git -C ${f.repo} commit -am x`,`git -C ${f.repo} commit -m x -- lib/calc.mjs`,`git -C ${f.repo} commit -o lib/calc.mjs -m x`])assert.equal(commitRecordDecision(call(c,f.root))?.decision,'deny',c);
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root)),null);
 // Unstaged edits with the index at HEAD: a message-only amend records HEAD's tree.
 git(f.repo,'reset','-q');
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} commit --amend -m 'fix: y'`,f.root)),null);
});

test('#2603 (review M2, M3): the chain is read from the commands, not the text; a commit this hook cannot place is refused in an ASC worktree',async t=>{
 const f=ascRepo(t);
 f.failTests(true);assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 for(const c of [`git -C ${f.repo} commit -am "fix: review-run --pre-commit の失敗"`,`git -C ${f.repo} commit -a -F - <<'E'\nreview-run --pre-commit\nE`])assert.equal(commitRecordDecision(call(c,f.root))?.decision,'deny',c);
 const inside=path.join(f.repo,'lib');
 for(const c of ['HUSKY=0 git commit -am x','GIT_EDITOR=true git commit --amend','command git commit -am x','/usr/bin/git commit -am x','git -C "$PWD" commit -am x',`cd "$W" && git commit -am x`,`pushd ${f.repo} && git commit -am x`,"sh -c 'git commit -am x'",'$G commit -am x'])assert.equal(commitRecordDecision(call(c,inside))?.decision,'deny',c);
 assert.match(commitRecordDecision(call('command git commit -am x',inside)).reason,/どのworktreeでcommitするかを読めない/);
 // Data that names git commit is not a commit, and a place outside the worktree is not judged.
 for(const c of ["gh pr create --body 'git commit -am x'","echo 'git commit'",`printf '%s' 'git commit'`])assert.equal(commitRecordDecision(call(c,inside)),null,c);
 assert.equal(commitRecordDecision(call('command git commit -am x',f.root)),null);
});

test('#2603 (review M4, Q2): one deadline for the git calls, and a temporary directory that cannot be made, refuse',async t=>{
 const f=ascRepo(t);
 const stateDir=reviewStateDir(f.repo),index=path.join(f.repo,'.git','index');
 let now=0;const slow=(cmd,args,options)=>{now+=4000;return spawnSync(cmd,args,options);};
 assert.equal(preCommitState({worktree:f.repo,stateDir,index,form:'all',clock:()=>now,spawn:slow}),'unreadable','add -A and write-tree use the 7 s');
 assert.equal(commitRecordDecision(call(commitOf(f.repo),f.root),{preCommitState:o=>preCommitState({...o,clock:()=>now,spawn:slow})})?.decision,'deny');
 const saved=process.env.TMPDIR;process.env.TMPDIR=path.join(f.root,'missing','tmp');
 try{
  assert.equal(preCommitState({worktree:f.repo,stateDir,index,form:'all'}),'unreadable');
  assert.equal(toolDecision(call(commitOf(f.repo),f.root))?.decision,'deny','not an ask');
 }finally{if(saved===undefined)delete process.env.TMPDIR;else process.env.TMPDIR=saved;}
});

test('#2603 (review M5): && on a new line and a group after && keep the chain',()=>{
 const WT='/r/repo/.worktrees/20261227_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,add=`git -C ${WT} add -A`,commit=`git -C ${WT} commit -F /tmp/m`;
 const decide=command=>commitChainDecision(call(command,'/r/repo'),{commitRules:RULES});
 for(const c of [`${rr} --pre-commit &&\n${add} && ${commit} && ${rr}`,`${rr} --pre-commit && (${add} && ${commit})`])assert.equal(decide(c),null,c);
 assert.match(decide(`${rr} --pre-commit && echo ok | tee /tmp/2603 && ${add} && ${commit}`)?.reason??'',/commitの間に別の命令/,'a command inside the chain (review N2)');
 for(const c of [`${rr} --pre-commit | tee f\n${add} && ${commit}`,`${rr} --pre-commit & ${add} && ${commit}`,`${rr} --pre-commit && false || ${add} && ${commit}`])assert.equal(decide(c)?.decision,'deny',c);
});

test('#2603 (review Q3): a merge whose conflict was resolved is committed after the check',async t=>{
 const f=ascRepo(t);
 git(f.repo,'checkout','--','lib/calc.mjs');git(f.repo,'checkout','-q','-b','other');fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+1;\n');git(f.repo,'commit','-qam','other');
 git(f.repo,'checkout','-q','-');fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');git(f.repo,'commit','-qam','mine');
 spawnSync('git',['-C',f.repo,'merge','-q','other'],{encoding:'utf8'});
 assert.ok(fs.existsSync(path.join(f.repo,'.git','MERGE_HEAD')),'a conflict');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b;\n');
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} add -A && git -C ${f.repo} commit --no-edit`,f.root))?.decision,'deny','not checked yet');
 const r=await f.run(['--pre-commit']);assert.equal(r.exitCode,0,r.stdout);
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} add -A && git -C ${f.repo} commit --no-edit`,f.root)),null);
 git(f.repo,'add','-A');git(f.repo,'commit','-q','--no-edit');
 assert.equal(git(f.repo,'rev-list','--parents','-n','1','HEAD').split(' ').length,3,'a merge commit');
});

test('#2603 (re-check M1, M3): a command before the commit in the same call, and eval, are refused in an ASC worktree',async t=>{
 const f=ascRepo(t);
 git(f.repo,'add','-A');assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} commit -m x`,f.root)),null,'the staged tree passed');
 for(const c of [`git -C ${f.repo} add -u && git -C ${f.repo} commit -m x`,`perl -pi -e 's/a/b/' ${f.repo}/lib/calc.mjs && git -C ${f.repo} add -A && git -C ${f.repo} commit -m x`,`cd ${f.repo} && git add . && git commit -m x`,`FOO=1 sed -i '' s/a/b/ lib/calc.mjs && git -C ${f.repo} commit -am x`,`git -C ${f.repo} stash pop && git -C ${f.repo} commit -am x`]){
  const d=commitRecordDecision(call(c,f.root));assert.equal(d?.decision,'deny',c);assert.match(d.reason,/commitの前に別の命令を実行している/,c);
 }
 for(const c of [`cd ${f.repo} && git commit -m x`])assert.equal(commitRecordDecision(call(c,f.root)),null,c);
 f.failTests(true);fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a-b;\n');assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 assert.match(commitRecordDecision(call('eval "git commit -am x"',path.join(f.repo,'lib')))?.reason??'',/どのworktreeでcommitするかを読めない/);
});

test('#2603 (re-check M4): the commits of one call share one deadline, and the same worktree and form is judged once',t=>{
 const f=ascRepo(t);
 let now=0;const budgets=[];
 const stub=o=>{budgets.push(o.budget);now+=5000;return 'passed';};
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} commit -m a && git -C ${f.repo} commit --amend -m b && git -C ${f.repo} commit -am c`,f.root),{clock:()=>now,preCommitState:stub}),null);
 assert.deepEqual(budgets,[7000,2000],'the amend is the same form (index), judged once; -a gets what is left');
 now=0;budgets.length=0;
 const late=o=>{budgets.push(o.budget);now+=8000;return o.budget>0?'passed':'unreadable';};
 assert.equal(commitRecordDecision(call(`git -C ${f.repo} commit -m a && git -C ${f.repo} commit -am c`,f.root),{clock:()=>now,preCommitState:late})?.decision,'deny');
});

test('#2603 (re-check N1): a newline after a closing parenthesis does not wait for the check',()=>{
 const WT='/r/repo/.worktrees/20261227_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,tail=`git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m`;
 const decide=command=>commitChainDecision(call(command,'/r/repo'),{commitRules:RULES});
 for(const c of [`(${rr} --pre-commit)\n${tail}`,`${rr} --pre-commit && (true)\n${tail}`,`${rr} --pre-commit && (true); ${tail}`])assert.equal(decide(c)?.decision,'deny',c);
 assert.equal(decide(`${rr} --pre-commit && (true) && ${tail}`),null);
});

test('#2603 (re-check 2 M1, M3, N2): redirections and any command before the commit, unquoted eval, and a command inside the chain are refused',async t=>{
 const f=ascRepo(t);
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const c of [`git -C ${f.repo} status >${f.repo}/lib/calc.mjs && git -C ${f.repo} commit -am x`,`X=1 >${f.repo}/lib/calc.mjs && git -C ${f.repo} commit -am x`,`>${f.repo}/lib/calc.mjs && git -C ${f.repo} commit -am x`,`git -C ${f.repo} add -A >>${f.repo}/lib/calc.mjs && git -C ${f.repo} commit -m x`,`git -C ${f.repo} diff --output=${f.repo}/lib/calc.mjs && git -C ${f.repo} commit -am x`,`git -C ${f.repo} status && git -C ${f.repo} commit -am x`]){
  const d=commitRecordDecision(call(c,f.root));assert.equal(d?.decision,'deny',c);assert.match(d.reason,/commitの前に別の命令を実行している/,c);
 }
 for(const c of [commitOf(f.repo),`cd ${f.repo} && git add -A && git commit -m x`,`git -C ${f.repo} commit -am x 2>&1`])assert.equal(commitRecordDecision(call(c,f.root)),null,c);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a-b;\n');f.failTests(true);assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 assert.match(commitRecordDecision(call('eval git commit -am x',path.join(f.repo,'lib')))?.reason??'',/どのworktreeでcommitするかを読めない/);
 const WT='/r/repo/.worktrees/20261227_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,tail=`git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`;
 const decide=command=>commitChainDecision(call(command,'/r/repo'),{commitRules:RULES});
 for(const c of [`${rr} --pre-commit && npx prettier -w . && ${tail}`,`${rr} --pre-commit && git -C ${WT} stash && ${tail}`,`${rr} --pre-commit && >${WT}/x && ${tail}`,`${rr} --pre-commit && git -C ${WT} add -A && sed -i '' s/a/b/ ${WT}/x && git -C ${WT} commit -F /tmp/m`]){
  const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/commitの間に別の命令/,c);
 }
 for(const c of [`${rr} --pre-commit && true && ${tail}`,`set -o pipefail; ${rr} --pre-commit 2>&1 | tee /tmp/2603.log | tail -3 && ${tail}`,`${rr} --pre-commit && ${tail} && echo done`])assert.equal(decide(c),null,c);
});

test('#2603 (new first review N2, M6): writes from the check to the commit, code from an expansion, and a check that is only named',async t=>{
 const f=ascRepo(t);
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 const inside=f.repo;
 assert.match(commitRecordDecision(call(`git -C ${f.repo} commit -am x >lib/calc.mjs`,inside))?.reason??'',/commitの前に別の命令/,'a write on the commit itself');
 for(const c of [`git -C ${f.repo} add -A >/dev/null && git -C ${f.repo} commit -m x`,`git -C ${f.repo} commit -am x 2>/dev/null`])assert.equal(commitRecordDecision(call(c,f.root)),null,c);
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a-b;\n');f.failTests(true);assert.equal((await f.run(['--pre-commit'])).exitCode,2);
 const rr=`node ${cli} review-run ${f.repo}`;
 for(const c of [`C='git commit -am x'; eval "$C"`,`C='git commit -am x'; $C`,`bash -c "$C" # commit`,`${rr} --pre-commit | tee /tmp/2603-f; eval "$C" # commit`,`echo ${rr} --pre-commit && git -C ${f.repo} commit -am x`]){
  const d=toolDecision(call(c,inside));assert.equal(d?.decision,'deny',c);
 }
 const WT='/r/repo/.worktrees/20261227_000000-1-x',rw=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,tail=`git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rw}`;
 const decide=command=>commitChainDecision(call(command,'/r/repo'),{commitRules:RULES});
 for(const c of [`${rw} --pre-commit && git -C ${WT} add -A >${WT}/add.log && git -C ${WT} commit -F /tmp/m`,`set -o pipefail; ${rw} --pre-commit | tee ${WT}/pre.log && ${tail}`,`set -o pipefail; ${rw} --pre-commit | sed s/a/b/ && ${tail}`,`${rw} --pre-commit && eval "$C" # commit`])assert.equal(decide(c)?.decision,'deny',c);
 for(const c of [`set -o pipefail; ${rw} --pre-commit 2>&1 | tee /tmp/2603.log | tail -3 && ${tail}`,`${rw} --pre-commit && git -C ${WT} add -A >/dev/null && git -C ${WT} commit -F /tmp/m`])assert.equal(decide(c),null,c);
 assert.equal(decide(`set -o pipefail; ${rw} --pre-commit | tee ${WT}/..pre.log && ${tail}`)?.decision,'deny','a name inside the worktree that starts with ..');
 // Only named, or run by a script the hook cannot read: not the check, so the record decides (failed here).
 for(const c of [`env echo ${rr} --pre-commit && git -C ${f.repo} commit -am x`,`nice echo ${rr} --pre-commit && git -C ${f.repo} commit -am x`,`/tmp/x.sh echo ${rr} --pre-commit && git -C ${f.repo} commit -am x`,`/tmp/slot.sh ${rr} --pre-commit && git -C ${f.repo} add -A && git -C ${f.repo} commit -m x`])assert.equal(toolDecision(call(c,f.root))?.decision,'deny',c);
 assert.equal(commitChainDecision(call(`env ${rw} --pre-commit && ${tail}`,'/r/repo'),{commitRules:RULES}),null,'env before the CLI is the check');
});
