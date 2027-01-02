/** #2681 (the coordinator's decision, issue comment 8290078809; PR #2869 comment 8298161721): the distributed edit-context
 * hook keeps its guidance and refuses by default only an irreversible recursive deletion of a root written in the command
 * itself (not one in a hidden form) and a user's own Host deny rule for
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
 for(const c of ['rm -rf /','rm -rf ~','rm -rf "$HOME"','rm -rf "$HOME"/*','rm -rf /tmp',`rm -rf ${repo}/.git`,`rm -rf ${repo}`,'rm -rf "$X"/a; rm -rf /','rm -rf "$(pwd)" /','sudo rm -rf /'])
  assert.deepEqual(kindsOf(decide(c,env,repo)),['delete.root'],c);
 assert.equal(decide(`rm -rf ${repo}/build`,env,repo),null);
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
 const home=fs.realpathSync(d),project=path.join(home,'.claude','projects','-w-repo');fs.mkdirSync(path.join(project,'memory'),{recursive:true});
 const input={tool_name:'Bash',cwd:'/w/repo',transcript_path:path.join(project,'s.jsonl'),tool_input:{command:`echo x | tee -a ${path.join(project,'memory','a.md')}`}};
 assert.equal(memoryWriteDecision(input,{home,env:{}}),null);
 assert.deepEqual(kindsOf(memoryWriteDecision(input,{home,env:{ASC_MEMORY_GUARD:'1'}})),['memory.bash']);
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
  `while false; do git -C ${d} commit -m "$F"; done`,`git -C / -C ${d.slice(1)} commit -m x`])
  assert.deepEqual(kindsOf(commitFormRuleDecision(call(c),{commitRules:{files:[file]}})),['commit.rule'],c);
 // a -C whose value is not written is judged with the rules read from the shell's directory; a subcommand not written is not
 assert.deepEqual(kindsOf(commitFormRuleDecision(call('git -C "$WT" commit -m x'),{commitRules:{files:[file]}})),['commit.rule']);
 assert.equal(commitFormRuleDecision(call('git -C /x "$SUB" -m x'),{commitRules:{files:[file]}}),null);
 // CodeRabbit: a redirection inside the command, launchers in a row, and the -C form behind a launcher
 for(const c of [`git -C ${d} 2>/dev/null commit -m x`,'setsid flock /tmp/l git commit -m x',`mise exec -- git -C ${d} commit -m x`])
  assert.deepEqual(kindsOf(commitFormRuleDecision(call(c),{commitRules:{files:[file]}})),['commit.rule'],c);
 // CodeRabbit: only the command itself is matched (a rule on git add -A stops neither another add nor a commit)
 fs.writeFileSync(file,JSON.stringify({permissions:{deny:['Bash(git add -A)']}}));
 for(const c of [`git -C ${d} add src/a.js`,`git -C ${d} commit -F /tmp/m`])assert.equal(commitFormRuleDecision(call(c),{commitRules:{files:[file]}}),null,c);
 assert.deepEqual(kindsOf(commitFormRuleDecision(call(`git -C ${d} add -A`),{commitRules:{files:[file]}})),['commit.rule']);
 fs.writeFileSync(file,JSON.stringify({permissions:{deny:['Bash(git commit:*)']}}));
 assert.equal(commitFormRuleDecision(call(`git -C ${d} add src/a.js`),{commitRules:{files:[file]}}),null);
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
 // the -C form is matched as the Host matches its plain form (CodeRabbit): a rule on git add does not stop the -C commit
 assert.equal(commitFormRuleDecision(call(`git -C ${wt} commit -m x`),options),null);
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

// #2681 (the owner's decision, PR #2869 comment 8298161721): delete.root refuses a root only where it is written as the
// target of a deletion that this shell runs as its own command: rm -r, find … -delete (find's own -delete, its start
// points), rimraf, del, del-cli and shx rm, after the wrappers (sudo, env, nice, timeout, time, exec, command, nohup, doas,
// busybox, toybox, chronic, gtimeout), a static cd and variables the command assigns. Every hidden form passes, left to
// the Host's own checks (its permissions, auto mode, the sandbox): the verdict table below is the boundary.
const WRITTEN_ROOT=[
 'rm -rf /','rm -rf ~','sudo rm -rf /','sudo -u root rm -rf ~','env -C / rm -rf etc','nice -n 5 rm -rf /','timeout 5 rm -rf ~','time rm -rf /',
 'busybox rm -rf ~','gtimeout 5 rm -rf /','cd / && rm -rf *','X=/; rm -rf $X','(rm -rf /)','if true; then rm -rf ~; fi','rm -rf /tmp{,}',
 'find / -delete','find ~ -name x -o -delete','find / -exec echo {} \\; -delete','find / -name -delete -delete','rimraf ~','del /',
 'shx rm -rf /','rm -rf "$X"/a; rm -rf /','sh -c "echo x"; rm -rf ~','ls | xargs echo; rm -rf ~','r$"m" -rf ~',
];
const HIDDEN=[
 // the command that find's actions run, and a find run by another find
 'find / -exec rm -rf {} +','find ~ -exec rm -rf {} +','find / -exec sudo rm -rf {} \\;','find . -exec rm -rf / \\;','find . -exec find / -delete \\;',
 'find / -exec find {} -delete \\;','find ~ -exec find {} -delete \\;','find / -execdir find . -delete \\;','find / -exec xargs find {} -delete \\;',
 `find / -exec sh -c 'rm -rf "$1"' _ {} \\;`,'find / -exec pkexec rm -rf {} +',
 // the command that xargs, parallel and fd run
 'ls | xargs rm -rf /','echo / | xargs find -delete','parallel rm -rf ::: ~','fd . / -x rm -rf','fd . ~ -X rm -rf',
 // shell code: sh -c, eval, substitutions, here-documents and here-strings into a shell, trap, env -S
 'bash -c "rm -rf ~"','sh -c "rm -rf /"','eval rm -rf ~','echo $(rm -rf /)','echo `rm -rf ~`','diff <(rm -rf ~) x','bash <<EOF\nrm -rf ~\nEOF',
 "bash <<<'rm -rf ~'",'trap "rm -rf ~" EXIT','env -S "rm -rf ~"',
 // the command that a launcher starts, the scripts of package.json, a wrapper script's "$@"
 'mise exec -- rm -rf /','uv run rm -rf ~','setsid rm -rf /','pkexec rm -rf /','ssh host rm -rf /','flock /tmp/l rm -rf ~','npx rimraf /','pnpm exec rm -rf ~',
 'runuser -u root rm -rf /','su -c "rm -rf /"',
];
test('#2681: delete.root refuses a root written as the target of a deletion this shell runs; every hidden form passes',t=>{
 const repo=tempDir('asc-2681-table-');t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 fs.mkdirSync(path.join(repo,'.git'));
 fs.writeFileSync(path.join(repo,'package.json'),JSON.stringify({scripts:{clean:'rm -rf /',build:'rm -rf ~'}}));
 fs.writeFileSync(path.join(repo,'w.sh'),'"$@"\n');fs.writeFileSync(path.join(repo,'r.sh'),'rm -rf /\n');
 for(const c of WRITTEN_ROOT)assert.deepEqual(kinds(c),['delete.root'],c);
 for(const c of [...HIDDEN,'npm run clean','pnpm build','npm install','bash r.sh','bash w.sh rm -rf /','./r.sh'])assert.equal(decide(c,{},repo),null,c);
 // not a root, not recursive, or only data: passes as before
 for(const c of ['rm -rf ./build','find ./build -delete','find / -name rm -print','find / -exec echo -delete {} \\;','find / -name -delete -print','rm -f /x',
  'echo "rm -rf /"','git commit -m "rm -rf /"',"git ls-files | xargs grep -n 'rm -rf ~'",'find / -exec echo -delete'])assert.equal(decide(c),null,c);
 // at a repository root a -name that reaches into .git is refused, as written directly; through a runner it is hidden
 for(const c of ["find . -name '*.pack' -delete",'find . -name objects -delete'])assert.equal(decide(c,{},repo)?.decision,'deny',c);
 for(const c of ["ls | xargs -I{} find . -name '*.pack' -delete","find . -maxdepth 0 -exec find . -name refs -delete \\;"])assert.equal(decide(c,{},repo),null,c);
});

// the reading is linear in the words: many deletion words, many wrappers, a find with many actions, nested finds
test('#2681: the reading of a deletion is linear in its words',()=>{
 for(const [label,make,expect] of [['rm words',n=>`rm -rf ${'x '.repeat(n)}/`,'deny'],['wrappers',n=>`${'nice '.repeat(n)}rm -rf ./b`,null],
  ['find actions',n=>`find ./b ${'-exec rm x \\; '.repeat(n)}-delete`,null],['nested finds',n=>`find / ${'-exec find / '.repeat(n)}-exec rm -rf {} \\;`,null],
  ['commands',n=>Array.from({length:n},(_,i)=>`rm -rf ./b${i}`).join('; '),null]])
  assertLinear(c=>assert.equal(decide(c)?.decision??null,expect,label),make,label,4000);
});
