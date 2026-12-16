/**
 * #2326: the chain's commit is the Host's own Bash (`git -C <wt> add -A && git -C <wt> commit -F <file>`), so it holds
 * from any shell directory (a Claude Code subagent's shell returns to its start directory at every call). What
 * review-run --pre-commit's check of the shell's directory prevented (a `git add -A && git commit` after it that stages
 * and commits another checkout) is refused by the hook from the command's text instead.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {commitChainDecision,DECISIONS,toolDecision} from '../src/edit-context.mjs';
import {commitChain} from '../src/guidance-section.mjs';

const WT='/r/repo/.worktrees/20261216_000000-1-x';
const call=(command,cwd='/r/repo')=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
const decide=(command,cwd)=>commitChainDecision(call(command,cwd));
const rr=`node /pkg/bin/asc-v05.mjs review-run ${WT}`;

test('#2326: the printed chain passes from any shell directory, with or without other arguments',()=>{
 for(const platform of ['linux','darwin']){
  const chain=commitChain('/pkg/bin/asc-v05.mjs',WT,{platform}).replace("'<commit messageのfile（worktreeの外）>'",'/tmp/2326-msg.txt');
  for(const cwd of ['/r/repo',WT,'/elsewhere'])assert.equal(decide(chain,cwd),null,`${chain} @ ${cwd}`);
 }
 assert.equal(decide(`cat > ${WT}/a.mjs <<'E'\nx\nE\n${rr} --base main --pre-commit && git -C ${WT} add -A && git -C ${WT}/ commit -F /tmp/m.txt && ${rr} --base main`),null,'an edit before it; a trailing slash');
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -m 'fix: x' && ${rr}`),null,'-m is the Host\'s too');
 // Without --pre-commit the hook does not read git add or commit (an ordinary commit is the Host's own matter).
 for(const c of ['git add -A && git commit -m x',`${rr} && git add -A`,`git add -A && ${rr} --pre-commit`])assert.equal(decide(c),null,c);
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} status && git log -1`),null,'other git commands');
});

test('#2326 (the accident the cwd check prevented): after --pre-commit, a git add or commit not bound to the same worktree is refused',()=>{
 const deny=[
  // the old chain: stages and commits the shell's checkout (a subagent: its start directory, often the main checkout)
  `${rr} --pre-commit && git add -A && git commit -m x && ${rr}`,
  `${rr} --pre-commit && git -C ${WT} add -A && git commit -F /tmp/m.txt && ${rr}`,
  `${rr} --pre-commit && git add -A && git -C ${WT} commit -F /tmp/m.txt`,
  // another checkout, a variable, a second -C, a relative -C, a redirected Git directory
  `${rr} --pre-commit && git -C /r/repo add -A && git -C /r/repo commit -F /tmp/m.txt`,
  `${rr} --pre-commit && git -C $W add -A && git -C $W commit -F /tmp/m.txt`,
  `${rr} --pre-commit && git -C ${WT} -C sub add -A && git -C ${WT} commit -F /tmp/m.txt`,
  `${rr} --pre-commit && git --git-dir=/r/repo/.git -C ${WT} add -A`,
  `${rr} --pre-commit && git -C ${WT} --work-tree /r/repo add -A`,
  `${rr} --pre-commit; git commit -am x`,
  `${rr} --pre-commit || git commit -am x`,
  // the message file inside the worktree: `git add -A` commits it
  `${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F ${WT}/msg.txt && ${rr}`,
 ];
 for(const c of deny){
  const d=decide(c);assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/^ASCの鎖：.*git -C/,c);
  assert(d.reason.includes(`git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
 }
 // A relative worktree and a relative -C name the same directory when written the same.
 assert.equal(decide("node /pkg/bin/asc-v05.mjs review-run .worktrees/x --pre-commit && git -C .worktrees/x add -A && git -C .worktrees/x commit -F /tmp/m.txt"),null);
});

test('#2326: the decision is one of the hook\'s, and a deny there refuses the call',()=>{
 assert(DECISIONS.includes(commitChainDecision));
 assert.equal(toolDecision(call(`${rr} --pre-commit && git add -A && git commit -m x && ${rr}`),{env:{}})?.decision,'deny');
 assert.equal(commitChainDecision({tool_name:'Read',tool_input:{file_path:'/x'}}),null);
});
