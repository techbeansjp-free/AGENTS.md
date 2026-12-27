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
 assert.match(commitRecordDecision(call(commitOf(f.repo),f.root))?.reason??'',/合格した後に、作業treeの内容が変わった/);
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
