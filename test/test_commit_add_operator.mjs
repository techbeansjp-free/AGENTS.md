/**
 * A `git add -A` is read as staged for the commit after it only when `&&` joins them: joined by `;`, `||`, `&`, a
 * newline or a pipe, the commit runs whether or not the stage succeeded (a left index.lock makes it fail), so it may
 * record the index staged before as well as the `git add -A` tree. A separate Bash judges such a commit on both trees; a
 * chain after `review-run … --pre-commit` is refused with the chain to write. `&&` passes as before.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tempDir} from './helpers/temp-dir.mjs';
import {git,setup} from './helpers/review-run-fixtures.mjs';
import {commitChainDecision,commitRecordDecision,toolDecision} from '../src/edit-context.mjs';
import {recordOrigin} from '../src/review-run.mjs';

process.env.CLAUDE_CONFIG_DIR??=tempDir('asc-commit-add-operator-config-');
const cli=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','bin','asc-v05.mjs');
const RULES={env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR},platform:'linux',managed:path.join(process.env.CLAUDE_CONFIG_DIR,'no-managed.json')};
const call=(command,cwd)=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
const decide=(c,cwd)=>toolDecision(call(c,cwd),{commitRules:RULES});
// Refused because the commit may record a tree other than the passed one (not for another reason such as a changed tree).
const refusedOnTree=(c,cwd)=>{const d=decide(c,cwd);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/記録する内容が違う/,c);};
// The joins that do not wait for the stage to succeed.
const LOOSE=['; ',' || ',' & ','\n',' | '];
const LAUNCHERS=['','mise exec -- ','setsid '];
// An ASC worktree where B is staged, the tree is then changed to A, and A passes the check: the index is not the passed tree.
async function stagedBeforePass(t){
 const f=setup(t,{testCommand:true});
 recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>a+b+0;\n');git(f.repo,'add','-A');
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 return f;
}

test('a separate Bash: git add -A joined to the commit by anything but && is judged as the commit alone, behind a launcher too',async t=>{
 const f=await stagedBeforePass(t),add=`git -C ${f.repo} add -A`;
 for(const l of LAUNCHERS){
  const commit=`${l}git -C ${f.repo} commit -m x`,alone=commitRecordDecision(call(commit,f.root),{commitRules:RULES});
  assert.equal(alone?.decision,'deny',commit);assert.match(alone.reason,/記録する内容が違う/);
  assert.equal(decide(`${add} && ${commit}`,f.root)?.decision==='deny',false,`${l}&&: the passed tree`);
  for(const op of LOOSE){
   const d=commitRecordDecision(call(`${add}${op}${commit}`,f.root),{commitRules:RULES});
   assert.equal(d?.decision,'deny',JSON.stringify(op)+l);assert.match(d.reason,/記録する内容が違う/,JSON.stringify(op)+l);
   assert.equal(decide(`${add}${op}${commit}`,f.root)?.decision,'deny',JSON.stringify(op)+l);
  }
 }
 // && through a cd, and a newline that continues the && (`&&⏎git …`), still wait for the stage
 assert.equal(decide(`${add} && cd ${f.repo} && git commit -m x`,f.root)?.decision==='deny',false);
 assert.equal(decide(`${add} &&\ngit -C ${f.repo} commit -m x`,f.root)?.decision==='deny',false);
 // a stage that the commit waits for, then a join that does not (a cd keeps the tree as read): not covered by the stage
 assert.equal(commitRecordDecision(call(`${add} && cd ${f.repo}; git -C ${f.repo} commit -m x`,f.root),{commitRules:RULES})?.reason?.match(/記録する内容が違う/)?.[0],'記録する内容が違う');
 // a `!` inverts the stage's status: the commit after its && runs when the stage failed
 for(const l of LAUNCHERS)for(const c of [`! ${add} && ${l}git -C ${f.repo} commit -m x`,`if ! ${add}; then ${l}git -C ${f.repo} commit -m x; fi`])refusedOnTree(c,f.root);
 // a `!` before a group (`! ( git add -A )`) inverts the group's status too. Every top-level `!` before the commit
 // leaves the stage unknown, and the index is judged as well
 for(const c of [`! ( ${add} ) && git -C ${f.repo} commit -m x`,`( ! ${add} ) && git -C ${f.repo} commit -m x`,`${add} && ! ( cd ${f.repo} ) && git -C ${f.repo} commit -m x`])refusedOnTree(c,f.root);
 // a `||` before the stage may skip it: the commit after it records the index staged before
 const other=path.join(f.root,'other');
 for(const c of [`cd /tmp || ${add} && git -C ${f.repo} commit -m x`,`set -o pipefail || ${add} && git -C ${f.repo} commit -m x`,`git -C ${other} add -A || ${add} && git -C ${f.repo} commit -m x`,`cd /tmp || ( cd /tmp && ${add} ) && git -C ${f.repo} commit -m x`,`cd /tmp || ( ${add} ) && git -C ${f.repo} commit -m x`])refusedOnTree(c,f.root);
 assert.equal(decide(`cd ${f.repo}; ${add} && git -C ${f.repo} commit -m x`,f.root)?.decision==='deny',false,'a ; before the stage: it runs');
 // grouping keeps the wait: ( git add -A ) && git commit
 assert.equal(decide(`( ${add} ) && git -C ${f.repo} commit -m x`,f.root)?.decision==='deny',false);
});

test('a separate Bash: when the stage may or may not run first, both trees must be the passed one',async t=>{
 const f=setup(t,{testCommand:true});
 recordOrigin(f.repo,{base:'main',issue:7,sessionId:null});
 fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a;\n');
 assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 // the passed tree is staged, then the tree is changed: the index is the passed tree, the git add -A tree is not
 git(f.repo,'add','-A');fs.writeFileSync(path.join(f.repo,'lib/calc.mjs'),'export const add=(a,b)=>b+a+0;\n');
 const add=`git -C ${f.repo} add -A`,commit=`git -C ${f.repo} commit -m x`;
 assert.equal(decide(commit,f.root),null,'the index alone: the passed tree');
 assert.equal(decide(`${add} && ${commit}`,f.root)?.decision,'deny','&&: the git add -A tree');
 for(const op of LOOSE)assert.equal(decide(`${add}${op}${commit}`,f.root)?.decision,'deny',JSON.stringify(op));
 assert.equal(decide(`! ( ${add} ) && ${commit}`,f.root)?.decision,'deny','a `!` before the commit: the git add -A tree too');
 // both trees passed: the loose join passes too
 git(f.repo,'add','-A');assert.equal((await f.run(['--pre-commit'])).exitCode,0);
 for(const op of ['; ',' || ','\n'])assert.equal(decide(`${add}${op}${commit}`,f.root),null,JSON.stringify(op));
 assert.equal(decide(`! ( ${add} ) && ${commit}`,f.root),null,'a `!` before the commit: both trees passed');
});

test('the chain: git add -A and git commit joined by anything but && are refused with the chain to write; && passes',()=>{
 const WT='/r/repo/.worktrees/20261229_000000-1-x',rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`,add=`git -C ${WT} add -A`,commit=`git -C ${WT} commit -F /tmp/m`;
 const chain=c=>commitChainDecision(call(c,'/r/repo'),{commitRules:RULES});
 assert.equal(chain(`${rr} --pre-commit && ${add} && ${commit} && ${rr}`),null);
 assert.equal(chain(`${rr} --pre-commit && ${add} && cat /tmp/m | ${commit.replace('/tmp/m','-')} && ${rr}`),null,'a message fed by a pipe');
 // in the chain setsid is read with -w only (it waits for the commit: test_commit_launcher_guard.mjs)
 for(const l of LAUNCHERS.map(x=>x==='setsid '?'setsid -w ':x)){
  assert.equal(chain(`${rr} --pre-commit && ${add} && ${l}${commit} && ${rr}`),null,l);
  for(const op of LOOSE){
   const d=chain(`${rr} --pre-commit && ${add}${op}${l}${commit} && ${rr}`);
   assert.equal(d?.decision,'deny',JSON.stringify(op)+l);
   assert.match(d.reason,/stage/,JSON.stringify(op)+l);
   assert(d.reason.includes(`review-run ${WT} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
  }
 }
 // inside a compound opened after the check, a ; between the stage and the commit does not wait for the stage either
 assert.equal(chain(`${rr} --pre-commit && { ${add}; ${commit}; } && ${rr}`)?.decision,'deny');
 // a pipe from the stage into the commit
 assert.equal(chain(`${rr} --pre-commit && ${add} | ${commit} && ${rr}`)?.decision,'deny');
 // a `!` that inverts the stage's or the check's status
 for(const c of [`${rr} --pre-commit && ! ${add} && ${commit} && ${rr}`,`! ${rr} --pre-commit && ${add} && ${commit} && ${rr}`,`${rr} --pre-commit && if ! ${add}; then ${commit}; fi`,`! ( ${rr} --pre-commit ) && ${add} && ${commit} && ${rr}`,`${rr} --pre-commit && ! ( ${add} ) && ${commit} && ${rr}`,`${rr} --pre-commit && ${add} && ! ${commit} && ${rr}`]){
  const d=chain(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/`!`/,c);
  assert(d.reason.includes(`review-run ${WT} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
 }
 // a `||` before the check may skip it while the commit runs
 for(const c of [`true || ${rr} --pre-commit && ${add} && ${commit} && ${rr}`,`cd /tmp || ( ${rr} --pre-commit ) && ${add} && ${commit} && ${rr}`]){
  const d=chain(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/`\|\|`/,c);
  assert(d.reason.includes(`review-run ${WT} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
 }
 assert.equal(chain(`cd /tmp; ${rr} --pre-commit && ${add} && ${commit} && ${rr}`),null,'a ; before the check: the check runs');
 assert.equal(chain(`${rr} --pre-commit && ( ${add} ) && ${commit} && ${rr}`),null,'grouping keeps the wait');
});

test('the chain through the hook in a real worktree: the loose join is refused, && passes',async t=>{
 const f=await stagedBeforePass(t),rr=`node ${cli} review-run ${f.repo}`;
 const tail=op=>`${rr} --pre-commit && git -C ${f.repo} add -A${op}git -C ${f.repo} commit -F /tmp/2698-m && ${rr}`;
 assert.equal(decide(tail(' && '),f.root)?.decision==='deny',false);
 for(const op of LOOSE)assert.equal(decide(tail(op),f.root)?.decision,'deny',JSON.stringify(op));
});

test('本番の変更・取り消せない削除の確認が残る: a production change still asks and an irreversible delete is still refused after the commit',async t=>{
 const f=await stagedBeforePass(t),inside=path.join(f.repo,'lib');
 const commit=`git -C ${f.repo} add -A && git -C ${f.repo} commit -m x`;
 assert.equal(decide(commit,inside),null,'the commit alone passes');
 for(const c of ['terraform apply','kubectl apply -f prod.yaml','npm publish','gh release create v1']){
  for(const command of [c,`${commit} && ${c}`,`${commit}; ${c}`])assert.equal(decide(command,inside)?.decision,'ask',command);
 }
 for(const c of ['rm -rf "$DIR"','rm -rf ~','rm -rf /']){
  for(const command of [c,`${commit} && ${c}`,`${commit}; ${c}`,`git -C ${f.repo} add -A; git -C ${f.repo} commit -m x; ${c}`])assert.equal(decide(command,inside)?.decision,'deny',command);
 }
});
