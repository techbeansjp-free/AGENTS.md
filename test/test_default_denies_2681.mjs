/** #2681 (the coordinator's decision, issue comment 8290078809): the distributed edit-context hook keeps its guidance and
 * refuses by default only an irreversible recursive deletion of an explicit root and a user's own Host deny rule for
 * git add or commit in the -C form. The commit chain is a recommendation (no commit.chain, commit.record), a command that
 * only cannot be read passes (no external.operation, external.tails, external.deep, delete.rewrite, shell.dialect), the
 * model-selection rule comes with the launch's result (no ruleGate), and the gh api write and memory write refusals are
 * opt-in (ASC_GH_WRITE_GUARD=1, ASC_MEMORY_GUARD=1). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {toolDecision,preToolUse,DECISIONS,startedEnv,commitFormRuleDecision,bashRuleMatches} from '../src/edit-context.mjs';
import {memoryWriteDecision} from '../src/memory-write.mjs';
import {kindsOf,WRITE_GUIDANCE} from '../src/write-guidance.mjs';
import {RULES} from '../src/rule-delivery.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {assertLinear} from './helpers/linear-time.mjs';

const home=os.homedir();
const decide=(command,env={},cwd='/w/repo')=>toolDecision({session_id:'s',tool_use_id:'t',tool_name:'Bash',cwd,tool_input:{command}},{env,home});
const kinds=(command,env)=>kindsOf(decide(command,env));

test('#2681: the default decisions are the delete guard, the -C commit rule and the opt-in guards; the reader is not one',()=>{
 assert.deepEqual(DECISIONS.map(f=>f.name),['deleteDecision','memoryWriteDecision','mergeDecision','mergeEvidenceDecision','ghWriteDecision','commitFormRuleDecision']);
 for(const k of ['commit.chain','commit.record','commit.operators','commit.between','external.operation','external.deep','external.tails','delete.rewrite','shell.dialect','gate.model-selection'])
  assert.equal(Object.hasOwn(WRITE_GUIDANCE,k),false,k);
});

test('#2681: a plain git commit and a chain in another form pass (the chain is a recommendation)',()=>{
 for(const c of [
  'git commit -m "fix: x"',
  'git add -A && git commit -m x',
  'git -C /w/repo add -A && git -C /w/repo commit -F /tmp/m',
  'node /w/repo/bin/asc-v05.mjs review-run /w/repo --pre-commit | tee /tmp/log && git add -A && git commit -m x',
  'node /w/repo/bin/asc-v05.mjs review-run /w/repo --pre-commit; cd /w/repo && git add -A && git commit -m x',
  'W=/w/repo; node "$W/bin/asc-v05.mjs" review-run "$W" --pre-commit && git -C "$W" commit -am x',
 ])assert.equal(decide(c),null,c);
});

test('#2681: a command that only cannot be read passes by default',()=>{
 for(const c of [
  'echo pr | xargs -I{} gh {} merge 1',
  'cat f | xargs gh',
  'gh "$(echo pr)" list',
  'git -C $(echo . push --force origin main) status',
  'rm -rf "$X"',
  'rm -rf "$(pwd)/build"',
  'cd "$D" && rm -rf build',
  'xargs rm -rf < list.txt',
  'find . -name x -exec sh -c \'rm -rf "$1"\' _ {} \\;',
  'bash -c "bash -c \\"bash -c \\\\\\"bash -c \\\\\\\\\\\\\\"rm -rf x\\\\\\\\\\\\\\"\\\\\\"\\""',
  'echo "${X:-\'a\'}"; rm -rf "$Y"',
 ])assert.equal(decide(c),null,c);
});

test('#2681: a recursive deletion of an explicit root stays refused, also after a target that is not read',t=>{
 const repo=tempDir('asc-2681-repo-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 fs.mkdirSync(path.join(repo,'.git'));
 const env={HOME:home};
 for(const c of ['rm -rf /','rm -rf ~','rm -rf "$HOME"','rm -rf "$HOME"/*','rm -rf /tmp',`rm -rf ${repo}/.git`,`rm -rf ${repo}`,'rm -rf "$X"/a; rm -rf /','rm -rf "$(pwd)" /','sudo rm -rf /','bash -c "rm -rf ~"'])
  assert.deepEqual(kindsOf(decide(c,env,repo)),['delete.root'],c);
 assert.equal(decide(`rm -rf ${repo}/build`,env,repo),null);
 // behind a launcher too (carried from test_commit_launcher_guard)
 assert.deepEqual(kindsOf(decide('mise exec -- rm -rf /',env,repo)),['delete.root']);
 assert.deepEqual(kindsOf(decide(`git -C ${repo} commit -m x && rm -rf ~`,env,repo)),['delete.root']);
});

test('#2681: the merge guard (opt-in) still refuses a merge chosen at run time, by its own kinds',()=>{
 const env={ASC_MERGE_GUARD:'1'};
 assert.equal(decide('echo pr | xargs -I{} gh {} merge 1'),null);
 for(const c of ['echo pr | xargs -I{} gh {} merge 1','gh "$(echo pr)" merge 1','gh pr merge 1 --merge']){
  const d=decide(c,env);
  assert.equal(d?.decision,'deny',c);
  assert(kindsOf(d).every(k=>k.startsWith('merge.')),`${c}: ${kindsOf(d)}`);
 }
});

test('#2681: the gh api write refusals are opt-in (ASC_GH_WRITE_GUARD=1); the merge row follows ASC_MERGE_GUARD',()=>{
 assert.equal(decide('gh api -X DELETE repos/o/r'),null);
 assert.equal(decide('gh api -X PATCH repos/o/r/git/refs/heads/main -F force=true'),null);
 assert.deepEqual(kinds('gh api -X DELETE repos/o/r',{ASC_GH_WRITE_GUARD:'1'}),['ghapi.repo']);
 assert.equal(decide('gh api -X PUT repos/o/r/pulls/1/merge',{ASC_GH_WRITE_GUARD:'1'}),null);
 assert.deepEqual(kinds('gh api -X PUT repos/o/r/pulls/1/merge',{ASC_MERGE_GUARD:'1'}),['ghapi.merge']);
 assert.equal(decide('gh api -X DELETE repos/o/r',{ASC_MERGE_GUARD:'1'}),null);
 // a command ASC starts itself (no Host permission sees it) keeps the refusal unless it is switched off explicitly
 assert.equal(startedEnv({}).ASC_GH_WRITE_GUARD,'1');
 assert.equal(startedEnv({ASC_GH_WRITE_GUARD:'0'}).ASC_GH_WRITE_GUARD,'0');
});

test('#2681: the memory write refusal is opt-in (ASC_MEMORY_GUARD=1)',t=>{
 const d=tempDir('asc-2681-memory-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const project=path.join(d,'projects','-w-repo');fs.mkdirSync(path.join(project,'memory'),{recursive:true});
 const input={tool_name:'Bash',cwd:'/w/repo',transcript_path:path.join(project,'s.jsonl'),tool_input:{command:`echo x >> ${path.join(project,'memory','a.md')}`}};
 assert.equal(memoryWriteDecision(input,{env:{}}),null);
 assert.deepEqual(kindsOf(memoryWriteDecision(input,{env:{ASC_MEMORY_GUARD:'1'}})),['memory.bash']);
});

test('#2681: a Host deny rule for git commit is applied to git -C <dir> commit and a launcher\'s git commit (commit.rule)',t=>{
 const d=tempDir('asc-2681-rule-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const file=path.join(d,'settings.json');fs.writeFileSync(file,JSON.stringify({permissions:{deny:['Bash(git commit:*)']}}));
 const call=command=>({tool_name:'Bash',cwd:d,tool_input:{command}});
 assert.deepEqual(kindsOf(commitFormRuleDecision(call(`git -C ${d} commit -m x`),{commitRules:{files:[file]}})),['commit.rule']);
 assert.deepEqual(kindsOf(commitFormRuleDecision(call(`git -C ${d} add -A && git -C ${d} commit -m x`),{commitRules:{files:[file]}})),['commit.rule']);
 assert.equal(commitFormRuleDecision(call(`git -C ${d} status`),{commitRules:{files:[file]}}),null);
 // a git commit started by a launcher read as written, without -C (the Host matches the command's start only)
 for(const c of ['setsid git commit -m x','mise exec -- git commit -am x','flock /tmp/l git commit -m x'])
  assert.deepEqual(kindsOf(commitFormRuleDecision(call(c),{commitRules:{files:[file]}})),['commit.rule'],c);
 // a plain git commit is the Host's own to match; a launcher not read as written is not judged
 for(const c of ['git commit -m x','uv run git commit -m x','setsid git status'])assert.equal(commitFormRuleDecision(call(c),{commitRules:{files:[file]}}),null,c);
 // review of #2681 (part 1 M2, Q1): the message and the paths after the subcommand may expand; a compound form's reserved
 // words are read past; each -C is taken from the one before it
 for(const c of [`git -C ${d} commit -m "$(cat <<'EOF'\nmsg\nEOF\n)"`,`if true; then git -C ${d} commit -m x; fi`,'setsid git commit -m "$M"',
  `while false; do git -C ${d} add "$F"; done`,`git -C / -C ${d.slice(1)} commit -m x`])
  assert.deepEqual(kindsOf(commitFormRuleDecision(call(c),{commitRules:{files:[file]}})),['commit.rule'],c);
 // a -C whose value is not written is judged with the rules read from the shell's directory; a subcommand not written is not
 assert.deepEqual(kindsOf(commitFormRuleDecision(call('git -C "$WT" commit -m x'),{commitRules:{files:[file]}})),['commit.rule']);
 assert.equal(commitFormRuleDecision(call('git -C /x "$SUB" -m x'),{commitRules:{files:[file]}}),null);
 fs.writeFileSync(file,JSON.stringify({permissions:{deny:['Bash(rm:*)']}}));
 assert.equal(commitFormRuleDecision(call(`git -C ${d} commit -m x`),{commitRules:{files:[file]}}),null);
});

// review of #2681 (part 2 M2): the settings files the hook reads for the rule (commitSettingsFiles): the worktree's own
// .claude/settings.json and the managed-settings.d drop-ins; an ask rule is the Host's own and gives nothing here.
test('#2681: commit.rule reads the worktree settings and the managed drop-ins; an ask rule gives no decision',t=>{
 const root=tempDir('asc-2681-files-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const wt=path.join(root,'wt'),managedDir=path.join(root,'managed');
 fs.mkdirSync(path.join(wt,'.claude'),{recursive:true});fs.mkdirSync(path.join(managedDir,'managed-settings.d'),{recursive:true});
 const managed=path.join(managedDir,'managed-settings.json');
 const options={commitRules:{managed,env:{CLAUDE_CONFIG_DIR:path.join(root,'config')}}};
 const call=command=>({tool_name:'Bash',cwd:root,tool_input:{command}});
 fs.writeFileSync(path.join(wt,'.claude','settings.json'),JSON.stringify({permissions:{deny:['Bash(git add *)']}}));
 assert.deepEqual(kindsOf(commitFormRuleDecision(call(`git -C ${wt} add -A`),options)),['commit.rule']);
 // the -C form's rule is matched with the plain add and commit forms too (a rule on git add stops the -C commit as well)
 assert.deepEqual(kindsOf(commitFormRuleDecision(call(`git -C ${wt} commit -m x`),options)),['commit.rule']);
 fs.writeFileSync(path.join(wt,'.claude','settings.json'),JSON.stringify({permissions:{ask:['Bash(git add *)']}}));
 assert.equal(commitFormRuleDecision(call(`git -C ${wt} add -A`),options),null,'an ask rule is the Host\'s own');
 fs.writeFileSync(path.join(managedDir,'managed-settings.d','10-git.json'),JSON.stringify({permissions:{deny:['Bash(git commit:*)']}}));
 assert.deepEqual(kindsOf(commitFormRuleDecision(call(`git -C ${wt} commit -m x`),options)),['commit.rule']);
});

test('#2681: the first model-naming launch is not refused; the model-selection rule comes with its result once',t=>{
 const d=tempDir('asc-2681-gate-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const transcript=path.join(d,'t.jsonl');fs.writeFileSync(transcript,'');
 const o={stateDir:path.join(d,'state'),decision:{env:{}}};
 const launch=id=>({session_id:'g1',tool_use_id:id,transcript_path:transcript,cwd:'/w',tool_name:'Agent',tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose',model:'opus'}});
 const first=JSON.parse(preToolUse(launch('a1'),o)||'{}').hookSpecificOutput??{};
 assert.equal(first.permissionDecision,undefined);
 const rule=guidanceOf(RULES['model-selection'].blocks()[0]).text;
 assert(first.additionalContext?.includes(rule),'the rule comes with the first launch');
 fs.appendFileSync(transcript,JSON.stringify({type:'user',message:{content:[{type:'tool_result',tool_use_id:'a1',content:first.additionalContext}]}})+'\n');
 const second=JSON.parse(preToolUse(launch('a2'),o)||'{}').hookSpecificOutput??{};
 assert.equal(second.permissionDecision,undefined);
 assert(!(second.additionalContext??'').includes(rule),'not again in the same session');
});

test('#2326 (carried): bashRuleMatches reads Bash rules with * and the legacy :* prefix',()=>{
 assert.equal(bashRuleMatches('Bash',['git commit']),true);
 assert.equal(bashRuleMatches('Bash(git commit:*)',['git commit -F x']),true);
 assert.equal(bashRuleMatches('Bash(git commit *)',['git commit']),true);
 assert.equal(bashRuleMatches('Bash(git *)',['git add -A']),true);
 assert.equal(bashRuleMatches('Bash(git push:*)',['git commit']),false);
 assert.equal(bashRuleMatches('Edit(*)',['git commit']),false);
});

// review of #2681 (003 H1, N1): in a form not read whole, the code that runs (a substitution, a shell's or eval's code,
// parallel's joined words, any quoted word of a launcher not read) is read for a root written there, also after a cd the
// text fixes; a quoted word that a program only reads is data.
test('#2681: a root written in the code of a form not read whole is refused; a quoted word a program only reads is not',()=>{
 for(const c of ['uv run --directory <(cd /tmp && rm -rf .) true',"mise exec -qc 'cd / && rm -rf *'","find . -exec sh -c 'cd / && rm -rf *' \\;",
  "ls | xargs sh -c 'rm -rf ~'","parallel ::: 'rm -rf ~'",'eval eval eval eval rm -rf ~'])
  assert.deepEqual(kinds(c),['delete.root'],c);
 for(const c of ["git ls-files | xargs grep -n 'rm -rf ~'","find . -name '*.md' -exec grep -l 'rm -rf /' {} \\;",'ls | xargs rm -rf build',
  'git commit -m "drop rm -rf / guard"','echo "rm -rf /"'])
  assert.equal(decide(c),null,c);
 // review 004 N2: a selective find run by xargs, parallel or find -exec is judged as written directly
 for(const c of ["find /w/repo -name '*.log' -delete","echo x | xargs find /w/repo -name '*.log' -delete","parallel find /w/repo -name {} -delete ::: '*.log'",
  "find . -exec find /w/repo -name '*.tmp' -delete \\;","find . -exec find ~ -name '*.pyc' -delete \\;"])
  assert.equal(decide(c),null,c);
 // review 008 H1, M2: find's -exec actions are read as commands of their own; a launcher not read keeps every quoted word as
 // code at every depth
 for(const c of ['pkexec find . -exec rm -rf / \\;','eval eval eval eval find . -exec rm -rf ~ {} +','pkexec find . -exec find / -delete \\;',
  `pkexec sh -c "mise exec -qc 'rm -rf /'"`,`mise exec -qc "mise exec -qc 'rm -rf /'"`])assert.deepEqual(kinds(c),['delete.root'],c);
 // eval joins its words and parses them again: the \; becomes a separator and -exec a command name (it runs no sh -c)
 assert.equal(decide("eval eval eval eval find . -exec sh -c : \\; -exec sh -c 'rm -rf ~' \\;"),null);
 // so is the only terminator of eval … find . -exec rm -rf ~ \\;: find has none and fails before it runs its action (review 017)
 assert.equal(decide('eval eval eval eval find . -exec rm -rf ~ \\;'),null);
 // review 009 H2: behind a launcher not read, eval, a shell and parallel are still read
 for(const c of ["pkexec eval 'rm -rf' /","pkexec sh -c 'rm -rf ~'",'pkexec parallel rm -rf ::: /'])assert.deepEqual(kinds(c),['delete.root'],c);
 // review 011 M1: a find whose action deletes from where the text does not show still has its start points judged with
 // -delete (as find / -delete is); without -delete, or from a directory inside, it passes
 const shells='sh -c x '.repeat(9);
 for(const c of ['find / -exec pkexec rm x \\; -delete',`find ~ -exec sh -c 'rm "$1"' _ {} \\; -delete`,`find / -exec pkexec ${shells}\\; -delete`,`find ~ -exec pkexec ${shells}\\; -delete`,
  'find / -exec pkexec rm x \\; -exec rm -rf {} +',`find ~ -exec sh -c 'rm "$1"' _ {} \\; -exec rm -r {} \\;`])
  assert.deepEqual(kinds(c),['delete.root'],c);
 for(const c of ['find ./build -exec pkexec rm x \\; -delete','find ./build -exec pkexec rm x \\; -exec rm -rf {} +',`find / -exec pkexec ${shells}\\; -print`])assert.equal(decide(c),null,c);
 // review 013 M2: also when the only deleting action is the hidden one, given what find finds ({}, or -execdir's
 // directory), whose own words delete (a launcher not read that names rm, shell code that deletes). An action not known to
 // delete (past the reads, or one that deletes nothing) or not given what find finds (it deletes elsewhere) stays unjudged.
 for(const c of ['find / -exec pkexec rm -rf {} +',`find / -exec sh -c 'rm -rf "$1"' _ {} \\;`,'find ~ -exec pkexec rm -r {} \\;',
  `find / -execdir sh -c 'rm -rf "$PWD"' \\;`])assert.deepEqual(kinds(c),['delete.root'],c);
 for(const c of ['find ./build -exec pkexec rm -rf {} +',`find ./build -exec sh -c 'rm -rf "$1"' _ {} \\;`,'find / -exec pkexec x \\; -print',
  'find / -exec pkexec x {} \\; -print',`find / -exec pkexec ${shells}{} \\; -print`,'find / -exec pkexec rm x \\;',`find / -exec sh -c 'ls | xargs rm -rf' \\;`])assert.equal(decide(c),null,c);
 // review 014 M1: the same for an action given what find finds that any runner deletion() reads deletes with (parallel,
 // xargs, fd), not only a launcher or a shell; a script that a runner may run is not known to delete
 for(const c of ['find / -exec parallel rm -rf ::: {} \\;','find / -exec fd . {} -x rm -rf \\;','find / -exec xargs rm -rf {} \\;','find ~ -exec parallel rm -rf ::: {} +'])
  assert.deepEqual(kinds(c),['delete.root'],c);
 for(const c of ['find ./build -exec parallel rm -rf ::: {} \\;','find ./build -exec xargs rm -rf {} \\;','find / -exec parallel npm run clean ::: {} \\;',
  'find / -exec parallel echo rm ::: {} \\;','find / -exec xargs ls {} \\;'])assert.equal(decide(c),null,c);
 // review 005 M1: at a repository root a -name that reaches into .git is refused there too, as written directly
 const root=tempDir('asc-2681-gitname-');fs.mkdirSync(path.join(root,'.git'));
 try{
  for(const c of ["find . -name '*.pack' -delete","ls | xargs -I{} find . -name '*.pack' -delete","echo x | xargs find . -name objects -delete",
   "find . -maxdepth 0 -exec find . -name refs -delete \\;"])assert.equal(decide(c,{},root)?.decision,'deny',c);
  assert.equal(decide("ls | xargs -I{} find . -name '*.log' -delete",{},root),null);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

// review 009 L1: the reading of a root written in a form not read whole is linear in the words (one pass for each
// deletion tool, shell, eval, parallel and find action: rm rm rm … is one rm), by the ratio of the CPU times of 16,000 and
// 64,000 words (assertLinear; a find of many hidden actions, each read for whether it is known to delete: review 013 M2).
// Each input holds a deletion word, so the reading runs (without one the guard reads nothing:
// review 010 L1), and the codes of sh -c differ, so the Set does not make them one
// review 017 (design decision after M4-M6): a find run by the action of a find is not read for whether it deletes (the
// second reading by position below a bound, deepDeletes, is gone). Only the outer find's own actions are judged, by the
// shared reading; a root written in a nested find's own words is still read as a command of its own (to WRITTEN_DEPTH).
// A find whose action has no terminator fails before it runs any (a nested find has none: the first terminator ends
// the outer action), so it deletes nothing. The reading is linear in the words (30 levels did not end: review 015 M3).
test('#2681: finds nested in the actions of finds are not read for deletion; the outer find is judged by the shared reading',()=>{
 // the outer find's own actions, read as commands with the wrappers' option tables (review 017 M5, M6)
 for(const end of ['-exec sudo -u root rm -rf {}','-exec nice -n 5 rm -rf {}','-exec timeout 5 rm -rf {}','-exec env X=1 rm -rf {}','-exec sudo --user root rm -rf {}','-delete'])
  assert.deepEqual(kinds(`find / ${end} \\;`.replace(/ -delete \\;$/,' -delete')),['delete.root'],end);
 for(const c of ['find / -exec echo -delete {} \\;','find / -exec echo sudo rm {} \\;','find / -exec echo rm {} \\;','find / -name rm -print'])
  assert.equal(decide(c),null,c);
 // a root written in a nested find's own words: read as a command of its own
 for(const c of ['find . -exec find / -delete \\;','pkexec find . -exec find / -delete \\;'])assert.deepEqual(kinds(c),['delete.root'],c);
 // nested forms (their inner find has no terminator: it fails, and it is not read for deletion): they pass, from / and from
 // the repository root (review 017 M5, M6; review 016 M4)
 const deep=(start,k,end)=>`find ${start} ${`-exec find ${start==='/'?'/':'{}'} `.repeat(k)}${end} \\;`;
 const repo=tempDir('asc-2681-deep-');fs.mkdirSync(path.join(repo,'.git'));
 try{
  for(const k of [2,3,5])for(const start of ['/','.'])for(const end of ['-print','-name rm -print','-exec echo rm {}','-exec echo -delete {}','-exec echo sudo rm {}',
   '-exec sudo -u root rm -rf {}','-exec rm -rf {}','-exec parallel rm -rf ::: {}','-delete'])
   assert.equal(decide(deep(start,k,end),{},repo),null,deep(start,k,end));
 }finally{fs.rmSync(repo,{recursive:true,force:true});}
 // Known misses (documented passes, taken with the decision as WRITTEN_DEPTH's "too deep refuses nothing" is; Claude
 // Code's own safety is behind them): a nested find that deletes what the outer one finds leaves the outer start points
 // unjudged, directly or behind a runner; a root written below WRITTEN_DEPTH levels of nesting is not read.
 for(const c of ['find / -exec find {} -delete \\;','find ~ -exec find {} -delete \\;','find / -exec xargs find {} -delete \\;',
  `find . ${'-exec find . '.repeat(9)}-exec find / -delete \\;`])assert.equal(decide(c),null,c);
 // a nested find reached through a runner, a deletion the outer find runs through fd or a shell, are still read
 for(const c of ['find / -exec fd . {} -x rm -rf \\;',`find / -exec sh -c 'find "$1" -delete' _ {} \\;`])assert.deepEqual(kinds(c),['delete.root'],c);
 // linear in the words: a deep nesting of finds, directly and through xargs, parallel and fd
 const nested=n=>`find / ${'-exec find / '.repeat(n)}-exec parallel rm -rf ::: {} \\;`;
 assertLinear(c=>assert.equal(decide(c),null),nested,'nested find',4000);
 for(const [label,make] of [['find xargs',n=>`find / ${'-exec xargs find {} '.repeat(n)}-delete \\;`],['find parallel',n=>`find / ${'-exec parallel find {} '.repeat(n)}-delete ::: x \\;`],
  ['find fd',n=>`find / ${'-exec fd . {} -x find {} '.repeat(n)}-delete \\;`]])
  assertLinear(c=>assert.equal(decide(c),null,label),make,label,4000);
});

test('#2681: the written-root reading of a form not read whole is linear in its words',()=>{
 for(const [label,make] of [['launcher rm',n=>`pkexec ${'rm '.repeat(n)}x`],['launcher sh -c',n=>`pkexec ${Array.from({length:n},(_,i)=>`sh -c "rm x${i}"`).join(' ')}`],
  ['xargs rm',n=>`ls | xargs ${'rm '.repeat(n)}x`],['find -exec',n=>`pkexec find . ${'-exec rm x \\; '.repeat(n)}`],['find hidden',n=>`find ./b ${'-exec pkexec rm x \\; '.repeat(n)}`],['eval',n=>`pkexec ${'eval '.repeat(n)}rm x`]])
  assertLinear(c=>assert.equal(decide(c),null,label),make,label);
});
