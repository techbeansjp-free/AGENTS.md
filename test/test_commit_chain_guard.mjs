/**
 * #2326: the chain's commit is the Host's own Bash (`git -C <wt> add -A && git -C <wt> commit -F <file>`), so it holds
 * from any shell directory (a Claude Code subagent's shell returns to its start directory at every call). What
 * review-run --pre-commit's check of the shell's directory prevented (a `git add -A && git commit` after it that stages
 * and commits another checkout) is refused by the hook from the command's text instead.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tempDir} from './helpers/temp-dir.mjs';
import path from 'node:path';
import {delegatedCommitDecision,commitChainDecision,commitRuleDecision,bashRuleMatches,DECISIONS,toolDecision} from '../src/edit-context.mjs';
import {commitChain} from '../src/guidance-section.mjs';

// The user's own settings are not read by these tests (#2326 re-check: the hook reads the Host's settings files).
process.env.CLAUDE_CONFIG_DIR=tempDir('asc-2326-config-');
const WT='/r/repo/.worktrees/20261216_000000-1-x';
const call=(command,cwd='/r/repo')=>({session_id:'s',cwd,tool_name:'Bash',tool_input:{command}});
// Review L2: the settings the hook reads are fixed here (no CLAUDE_PROJECT_DIR, no managed file of the machine).
const RULES={env:{CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR},platform:'linux',managed:path.join(process.env.CLAUDE_CONFIG_DIR,'no-managed.json')};
const decide=(command,cwd)=>commitChainDecision(call(command,cwd),{commitRules:RULES});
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
  // review M1: a git behind a wrapper, an assignment or a keyword, or written as a path or a variable
  `${rr} --pre-commit && env git add -A && env git commit -m x`,
  `${rr} --pre-commit && env git -C ${WT} add -A`,
  `${rr} --pre-commit && command git commit -m x`,
  `${rr} --pre-commit && /usr/bin/git commit -m x`,
  `${rr} --pre-commit && GIT_DIR=/r/repo/.git git -C ${WT} add -A`,
  `${rr} --pre-commit && git -c core.worktree=/r/repo -C ${WT} add -A`,
  `${rr} --pre-commit && if true; then git add -A; git commit -m x; fi`,
  `${rr} --pre-commit && { git add -A; }`,
  `${rr} --pre-commit && $G -C ${WT} add -A`,
  // review M1 re-check: a wrapper with values or one not listed, a keyword with options, an exported Git variable, code
  `${rr} --pre-commit && nice -n 5 git add -A && nice -n 5 git commit -m x`,
  `${rr} --pre-commit && sudo -u x git commit -m x`,
  `${rr} --pre-commit && xargs git add`,
  `${rr} --pre-commit && noglob git commit -m x`,
  `${rr} --pre-commit && time -p git commit -m x`,
  `${rr} --pre-commit && export GIT_DIR=/r/repo/.git && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m`,
  `${rr} --pre-commit && declare -x GIT_INDEX_FILE=/tmp/i && git -C ${WT} add -A`,
  `${rr} --pre-commit && sh -c 'git add -A && git commit -m x'`,
 ];
 for(const c of deny){
  const d=decide(c);assert.equal(d?.decision,'deny',c);
  assert.match(d.reason,/^ASCの鎖：.*git -C/,c);
  assert(d.reason.includes(`git -C ${WT} add -A && git -C ${WT} commit -F`),d.reason);
 }
 // review M1 (initial 4): a Git variable exported before the chain is inherited by the chain's git.
 for(const c of [`export GIT_DIR=/r/repo/.git; ${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr}`,`export GIT_INDEX_FILE=/tmp/i && ${rr} --pre-commit && git -C ${WT} add -A`]){
  const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/GIT_DIR等/);
 }
 // review N1: GIT_DIR in git's own arguments (a message, a message file) is not a Git variable.
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -m 'fix: GIT_DIRを拒否' && ${rr}`),null);
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/GIT_msg && ${rr}`),null);
 // A keyword before a bound git is read as written.
 assert.equal(decide(`${rr} --pre-commit && if true; then git -C ${WT} add -A; git -C ${WT} commit -F /tmp/m; fi`),null);
 // A relative worktree and a relative -C name the same directory when written the same.
 assert.equal(decide("node /pkg/bin/asc-v05.mjs review-run .worktrees/x --pre-commit && git -C .worktrees/x add -A && git -C .worktrees/x commit -F /tmp/m.txt"),null);
});

test('#2326: the decision is one of the hook\'s, and a deny there refuses the call',()=>{
 assert(DECISIONS.includes(commitChainDecision));
 assert.equal(toolDecision(call(`${rr} --pre-commit && git add -A && git commit -m x && ${rr}`),{env:{}})?.decision,'deny');
 assert.equal(commitChainDecision({tool_name:'Read',tool_input:{file_path:'/x'}}),null);
});

test('#2326 (review M1, re-check): a deny or ask rule for a bare git commit in any settings the Host reads applies to the chain',()=>{
 const root=tempDir('asc-2326-rules-'),start=path.join(root,'start'),wt=path.join(root,'repo','.worktrees','w');
 fs.mkdirSync(path.join(start,'.claude'),{recursive:true});fs.mkdirSync(wt,{recursive:true});
 const chain=commitChain('/pkg/bin/asc-v05.mjs',wt).replace("'<commit messageのfile（worktreeの外）>'",path.join(root,'msg.txt'));
 const put=(dir,json)=>fs.writeFileSync(path.join(dir,'.claude','settings.json'),JSON.stringify(json));
 // No rule: the hook leaves it to the Host.
 assert.equal(decide(chain,start),null);
 // M1's counterexample: a deny written as Bash(git commit:*) in the session's start directory stops the git -C commit.
 put(start,{permissions:{deny:['Bash(git commit:*)']}});
 const d=decide(chain,start);assert.equal(d?.decision,'deny',JSON.stringify(d));assert.match(d.reason,/git commit:\*/);
 // In the worktree's own settings too, and as an ask.
 put(start,{});fs.mkdirSync(path.join(wt,'.claude'),{recursive:true});put(wt,{permissions:{ask:['Bash(git add *)']}});
 assert.equal(decide(chain,start)?.decision,'ask');
 // An unreadable settings file asks; the whole hook combines it with the others.
 fs.writeFileSync(path.join(wt,'.claude','settings.json'),'{not json');
 assert.equal(decide(chain,start)?.decision,'ask');
 assert.equal(toolDecision(call(chain,start),{commitRules:RULES})?.decision,'ask');
 // Rules that do not name git add or commit are not applied.
 put(wt,{permissions:{deny:['Bash(git push * main*)','Read(./secrets/**)']}});
 assert.equal(decide(chain,start),null);
 // CodeRabbit on #2335: a rule with the chain's own arguments is matched, and the managed-settings.d/ drop-ins are read.
 const msg=/-F (\S+)/.exec(chain)?.[1];
 put(wt,{permissions:{deny:[`Bash(git commit -F ${msg})`]}});
 assert.equal(decide(chain,start)?.decision,'deny');
 put(wt,{});
 const managedDir=tempDir('asc-2326-managed-');fs.mkdirSync(path.join(managedDir,'managed-settings.d'));
 fs.writeFileSync(path.join(managedDir,'managed-settings.d','10-git.json'),JSON.stringify({permissions:{deny:['Bash(git commit:*)']}}));
 assert.equal(commitChainDecision(call(chain,start),{commitRules:{...RULES,managed:path.join(managedDir,'managed-settings.json')}})?.decision,'deny');
});

test('#2326 (owner decision on #2335): where the message comes from is not judged; a cd with relative paths is refused',()=>{
 // The message source is the Host's matter (a file left in the worktree shows in the reviewed diff).
 for(const c of [`git -C ${WT} commit -F ${WT}/msg.txt`,`git -C ${WT} commit -F - < ${WT}/m`,`cat ${WT}/m | git -C ${WT} commit -F -`,`git -C ${WT} commit -F - <<'EOF'\nmsg\nEOF`,`git -C ${WT} commit -am '-Fix typo'`,`git -C ${WT} commit -F msg.txt`])
  assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && ${c}`),null,c);
 // review L1 (initial 5 and re-check): after a cd (also behind builtin), a relative worktree or -C is refused.
 for(const c of ["node /pkg/bin/asc-v05.mjs review-run .worktrees/x --pre-commit && cd sub && git -C .worktrees/x add -A && git -C .worktrees/x commit -F /tmp/m","node /pkg/bin/asc-v05.mjs review-run .worktrees/x --pre-commit && builtin cd sub && git -C .worktrees/x add -A"]){
  const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/cd/);
 }
 assert.equal(decide(`${rr} --pre-commit && cd /tmp && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m`),null,'absolute paths hold after a cd');
 // review M1 (initial 6): the ASC CLI's own arguments naming git or GIT_DIR are not a git run.
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr} --uncertain 'M1: 成立しない。根拠: git -C で書いた GIT_DIR'`),null);
 assert.equal(decide(`${rr} --test-command 'git diff --check && npm test' --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m && ${rr} --test-command 'git diff --check && npm test'`),null);
});

test('#2326: bashRuleMatches reads Bash rules with * and the legacy :* prefix',()=>{
 assert.equal(bashRuleMatches('Bash',['git commit']),true);
 assert.equal(bashRuleMatches('Bash(git commit:*)',['git commit -F x']),true);
 assert.equal(bashRuleMatches('Bash(git commit *)',['git commit']),true);
 assert.equal(bashRuleMatches('Bash(git *)',['git add -A']),true);
 assert.equal(bashRuleMatches('Bash(git push:*)',['git commit']),false);
 assert.equal(bashRuleMatches('Edit(*)',['git commit']),false);
 assert.equal(commitRuleDecision('/nowhere','/nowhere/w',{files:[]}),null);
});

test('#2326 (review M2): an empty worktree or -C is refused',()=>{
 // M2: '' and '' both resolve to the shell's directory; refused, not matched.
 assert.equal(decide("node /pkg/bin/asc-v05.mjs review-run '' --pre-commit; git -C '' add -A; git -C '' commit -m x",'/r/repo')?.decision,'deny');
 assert.equal(decide(`${rr} --pre-commit && git -C '' add -A && git -C '' commit -m x`,'/r/repo')?.decision,'deny');
});

test('#2326 (review L1): the settings rules are applied only to a chain that stages or commits',()=>{
 const root=tempDir('asc-2326-l1-'),start=path.join(root,'start');
 fs.mkdirSync(path.join(start,'.claude'),{recursive:true});
 fs.writeFileSync(path.join(start,'.claude','settings.json'),JSON.stringify({permissions:{ask:['Bash(git commit:*)']}}));
 assert.equal(decide(`node /pkg/bin/asc-v05.mjs review-run ${WT} --pre-commit`,start),null);
 assert.equal(decide(`${rr} --pre-commit && git -C ${WT} add -A && git -C ${WT} commit -F /tmp/m.txt && ${rr}`,start)?.decision,'ask');
});

test('#2326: delegated direct commits on default branches stop, a dedicated worktree and parent calls pass',()=>{
 const repo=tempDir('asc-2326-branch-');
 const git=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r;};
 git('init','-b','main');
 git('-c','user.name=Test','-c','user.email=test@example.com','commit','--allow-empty','-m','init');
 const wt=path.join(repo,'task');
 git('worktree','add','-b','fix/task',wt);
 const delegated=(command,cwd=repo)=>delegatedCommitDecision({...call(command,cwd),agent_id:'worker'});
 assert.equal(delegated('git commit -am x')?.decision,'deny');
 assert.equal(delegated(`git -C ${repo} commit -am x`,wt)?.decision,'deny');
 assert.equal(delegated(`git -C ${wt} commit -am x`),null);
 assert.equal(delegated('git commit -am x',wt),null);
 assert.equal(delegatedCommitDecision(call('git commit -am x',repo)),null,'parent retains Host policy');
 assert.equal(delegated('git status'),null);
 assert.equal(delegated('git -C $WORKTREE commit -am x')?.decision,'ask');
 assert.equal(delegated('git --work-tree=/tmp commit -am x')?.decision,'ask');
 assert(DECISIONS.includes(delegatedCommitDecision));
});


test('#2326 review partitions: uncertain delegated state asks; empty -C and exact edit-chain retain semantics',()=>{
 const repo=tempDir('asc-2326-partitions-');
 const git=(...args)=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
 git('init','-b','main');
 git('-c','user.name=Test','-c','user.email=test@example.com','commit','--allow-empty','-m','init');
 const wt=path.join(repo,'task');git('worktree','add','-b','fix/task',wt);
 const event=(command,cwd=repo)=>({...call(command,cwd),agent_id:'worker'});
 const options={env:{},commitRules:RULES};
 const decision=(command,cwd=repo)=>toolDecision(event(command,cwd),options)?.decision??null;
 for(const suffix of ['', '; cd .'])assert.equal(decision(`git commit -am x${suffix}`),'deny');
 for(const prefix of ['cd .','git switch main','git checkout main','node task.mjs']){
  for(const cwd of [repo,wt])assert.equal(decision(`${prefix} && git commit -am x`,cwd),'ask',prefix);
 }
 for(const cwd of [repo,wt]){
  const expected=cwd===repo?'deny':null;
  assert.equal(decision("git -C '' commit -am x",cwd),expected);
  assert.equal(decision(`git -C ${cwd} -C '' commit -am x`),expected);
  assert.equal(decision(`git -C ${cwd} commit -am x`),expected);
 }
 for(const cwd of [undefined,'','relative',12])assert.equal(toolDecision({...event('git commit -am x'),cwd},options)?.decision,'ask');
 for(const agent_id of [12,null,''])assert.equal(toolDecision({...event('git commit -am x'),agent_id},options)?.decision,'ask');
 assert.equal(toolDecision(call('git commit -am x',repo),options),null);
 const chain=`node /pkg/bin/asc-v05.mjs review-run ${wt} --pre-commit && git -C ${wt} add -A && git -C ${wt} commit -m x`;
 for(const prefix of ['',`printf 'x' > ${wt}/a.mjs && `])assert.equal(decision(prefix+chain),null,'valid explicit chain');
 assert.equal(decision(`node /pkg/bin/asc-v05.mjs review-run ${wt} --pre-commit && git switch main && git -C ${wt} commit -am x`),'ask');
 assert.equal(decision('git commit -am x',wt),null);
});
