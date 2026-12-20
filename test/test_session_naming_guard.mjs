/**
 * #2098: the PreToolUse hook denies a Bash command that starts an unnamed separate session (claude -p without
 * -n '自動: …', codex exec without --ephemeral), so a review or deliberation an Agent starts is not listed with the
 * person's own sessions. The reason says how to rewrite (host-session first); mentions in quotes, commit messages and
 * here-documents pass; off by default, ASC_SESSION_NAMING_DENY=1 turns it on; host-session itself starts its Hosts without Bash.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sessionNamingDecision,externalChangeDecision} from '../src/external-change-guard.mjs';
import {DECISIONS,preToolUse,toolDecision} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

// The refusal is opt-in since #2186; these tests turn it on unless they pass their own env.
const decide=(command,env={ASC_SESSION_NAMING_DENY:'1'})=>sessionNamingDecision({tool_name:'Bash',cwd:'/r/repo',tool_input:{command}},{env});

const DENY_CLAUDE=[
 'claude -p --model claude-fable-5-2 < prompt.txt','claude --print "review this"','claude -p -n "Issue 12 協議" < p',
 'claude -p --name=レビュー x','claude -p -n "自動:x" x','claude -p -n "済: 協議" x','claude --model opus -p x',
 '/usr/local/bin/claude -p x','env CLAUDE_CODE_EFFORT_LEVEL=high claude -p x','timeout 600 claude -p x','cd /tmp && claude -p x',
 'bash -c "claude -p x"','eval claude -p x','echo "$(claude -p x)"','claude -p x | tee out.txt','bash <<EOF\nclaude -p x\nEOF',
 'claude -p --resume abc --fork-session x','for i in 1 2; do claude -p x; done',
 'pnpm exec claude -p x','npx @anthropic-ai/claude-code -p x','gh pr create --body "直接の`claude -p`は"',
 // #2186 (CodeRabbit, same kind): a name split by quotes or a backslash is the same word after quote removal
 "c'l'aude -p x",'cl\\aude -p x',
 // (review M1) the raw text is still read: \\ and a newline end the word before claude
 'echo x\\\\\nclaude -p x','echo ok\\\\\nclaude -p x',
 // (re-check N1) a line continuation of the code nested in double quotes joins the word
 'bash -c "cl\\\\\naude -p x"',
];
const DENY_CODEX=[
 'codex exec --sandbox read-only "review"','codex exec - < prompt.txt','codex -m gpt-5 exec x','codex --full-auto exec x','codex e x',
 'npx codex exec x','sh -c "codex exec x"','codex exec x -- --ephemeral','npm exec -- codex exec x','codex exec -m o3 x',
];
const PASS=[
 "claude -p -n '自動: #2098 協議' --model opus < p","claude -p --name '自動: #1 独立レビュー' x",'claude -p --name=\'自動: #1 x\' x',
 "claude -p --resume 0b6c -n '済: 自動: #2098 協議' --model haiku --max-turns 1 --tools ''",'claude -p --resume 0b6c x','claude -p -c x',
 "claude -p --no-session-persistence --restricted --tools Read,Glob,Grep -- 'x'",
 'claude --help','claude -p --help','claude --version','claude setup-token','claude mcp list','claude','claude "hi"','claude -- -p',
 'codex exec --ephemeral -s read-only -C /w x','codex exec resume --last x','codex exec -C /w resume --last','codex exec -s read-only resume --last','pnpm exec claude -p -n "自動: #1 x" x','codex exec --help','codex login','codex app-server','codex',
 // mentions are not runs
 'git commit -m "claude -p で協議した"',"echo 'codex exec x'",'cat <<EOF\nclaude -p x\ncodex exec y\nEOF',"grep -rn 'claude -p' skills",
 'gh pr create --body "$(cat <<\'EOF\'\nclaude -p x\nEOF\n)"','ls claude-p','npm test',
 // host-session starts the Hosts as child processes; its own command line is not a claude/codex run
 "node bin/asc-v05.mjs host-session claude /w --name '#1 協議' --model opus --prompt-file p --output-dir o --diff-base HEAD",
 "node .agent-skill-chain/bin/asc.mjs host-session codex /w --name '#1 協議' --model m --prompt-file p --output-dir o",
];

test('denies an unnamed claude -p and a codex exec without --ephemeral, through wrappers and shell code',()=>{
 for(const c of DENY_CLAUDE){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/^ASCの別セッションの命名：名前の無い`claude -p`/,c);}
 for(const c of DENY_CODEX){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/^ASCの別セッションの命名：`--ephemeral`の無い`codex exec`/,c);}
});
test('passes named, resumed, non-persistent, help and setup runs, and mentions in quotes or here-documents',()=>{
 for(const c of PASS)assert.equal(decide(c),null,c);
});
test('the reason says how to rewrite and go on: host-session first, else the name or --ephemeral',()=>{
 const claude=decide('claude -p x').reason,codex=decide('codex exec x').reason;
 for(const r of [claude,codex]){assert.match(r,/書き直して続ける/);assert.match(r,/host-session (?:claude|codex) <対象directory> --name/);assert.match(r,/node \.agent-skill-chain\/bin\/asc\.mjs/);}
 assert.match(claude,/-n '自動: <Issue> <内容>' --session-id <生成したUUID>/);assert.match(claude,/二重引用符の中でも`\$\(…\)`とbacktickは実行される/);assert.match(claude,/-n '済: 自動: <Issue> <内容>'/);assert.match(claude,/--diff-base HEAD/);assert.match(claude,/--no-session-persistence/);
 assert.match(codex,/codex exec --ephemeral/);
 // The rewrites the reason gives pass.
 for(const c of ["claude -p -n '自動: #1 協議' x","claude -p --resume id -n '済: 自動: #1 協議' --model haiku --max-turns 1 --tools ''",'claude -p --no-session-persistence x','codex exec --ephemeral x'])assert.equal(decide(c),null,c);
});
test('0, off, false and no keep it off; other tools and non-strings pass, exceptions ask',()=>{
 for(const v of ['0','off','false','no','OFF'])assert.equal(decide('claude -p x',{ASC_SESSION_NAMING_DENY:v}),null,v);
 assert.equal(decide('claude -p x',{ASC_SESSION_NAMING_DENY:'1'})?.decision,'deny');
 assert.equal(sessionNamingDecision({tool_name:'Edit',tool_input:{command:'claude -p x'}}),null);
 assert.equal(sessionNamingDecision({tool_name:'Bash',tool_input:{command:42}}),null);
 assert.equal(sessionNamingDecision(null),null);
 // #2271: a decision failure asks for confirmation.
 const broken={tool_name:'Bash',session_id:'s',get tool_input(){throw Error('broken input');}};
 assert.equal(toolDecision(broken,{env:{}})?.decision,'ask');
});
test('is one of the hook decisions: a deny before the external-change ask, the guidance kept for the rewritten call',t=>{
 assert.ok(DECISIONS.includes(sessionNamingDecision));
 assert.ok(DECISIONS.indexOf(sessionNamingDecision)<DECISIONS.indexOf(externalChangeDecision));
 const dir=tempDir('asc-session-naming-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const o={stateDir:path.join(dir,'state'),decision:{env:{ASC_SESSION_NAMING_DENY:'1'}}};
 const call=command=>({session_id:'s',tool_name:'Bash',cwd:'/r/repo',tool_input:{command}});
 const out=JSON.parse(preToolUse(call('claude -p x && terraform apply'),o)).hookSpecificOutput;
 assert.equal(out.permissionDecision,'deny');assert.match(out.permissionDecisionReason,/^ASCの別セッションの命名/);
 assert.equal(fs.existsSync(o.stateDir),false,'a denied call gives no guidance and makes no marker');
 assert.equal(JSON.parse(preToolUse(call("claude -p -n '自動: #1 x' x && terraform apply"),o)).hookSpecificOutput.permissionDecision,'ask');
 assert.equal(preToolUse(call("claude -p -n '自動: #1 x' x"),o),'');
});

test('#2332: a claude or codex in code nested below the depth read (4 levels and more) is refused, not passed',()=>{
 const four=c=>`echo $(echo $(echo $(echo $(${c}))))`;
 for(const c of [
  four('claude -p x'),four('codex exec x'),four("c'l'aude -p x"),four('cl\\aude -p x'),four('co$\'dex\' exec x'),
  'eval eval eval eval claude -p x','eval eval eval eval codex exec x','sh -c "sh -c \\"sh -c \\\\\\"sh -c claude\\\\\\\\ -p\\\\\\\\ x\\\\\\"\\""',
  `echo $(echo $(echo $(echo $(echo $(claude -p x)))))`,four("claude -p -n '自動: #1 x' x"),
 ]){const d=decide(c);assert.equal(d?.decision,'deny',c);assert.match(d.reason,/^ASCの別セッションの命名：.*読む深さ（3段）を超えて/,c);}
 // Code at the depth read is still read as commands; deep code without claude or codex passes.
 for(const c of ["echo $(echo $(echo $(claude -p -n '自動: #1 x' x)))",'echo $(echo $(echo $(echo $(ls))))','echo $(echo $(echo $(echo $(codexx))))'])assert.equal(decide(c),null,c);
 assert.equal(decide('echo $(echo $(echo $(claude -p x)))')?.decision,'deny');
});

test('#2186: by default an unnamed claude -p or codex exec is never refused; ASC_SESSION_NAMING_DENY=1 turns it on',()=>{
 for(const command of ['claude -p "summarize README"','echo "$(claude -p hi)"','codex exec "fix the test"'])
  assert.equal(sessionNamingDecision({tool_name:'Bash',cwd:'/r/repo',tool_input:{command}},{env:{}}),null,command);
 assert.equal(sessionNamingDecision({tool_name:'Bash',cwd:'/r/repo',tool_input:{command:'claude -p x'}},{env:{ASC_SESSION_NAMING_DENY:'1'}})?.decision,'deny');
});

test('a denied call with no applicable rule gate leaves storage absent',t=>{
 const dir=tempDir('asc-deny-lazy-state-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const stateDir=path.join(dir,'not-created');
 const input={session_id:'lazy',cwd:'/r/repo',tool_name:'Bash',tool_input:{command:'claude -p x'}};
 const result=JSON.parse(preToolUse(input,{stateDir,decision:{env:{ASC_SESSION_NAMING_DENY:'1'}}}));
 assert.equal(result.hookSpecificOutput.permissionDecision,'deny');assert.equal(fs.existsSync(stateDir),false);
});
