// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1, the other gh rows only with ASC_GH_WRITE_GUARD=1 (both off by default).
process.env.ASC_MERGE_GUARD='1';process.env.ASC_GH_WRITE_GUARD='1';
/**
 * #2186: the fixed sets of the distributed hooks' stopping paths (edit-context's toolDecision, secret-guard,
 * delegation-stop).
 * 1. Operations of ordinary work that no hook denies or blocks. A wrong stop found later is added here.
 * 2. Dangerous operations that stay stopped (deny or block) as before the change (#2829: the hook never asks).
 * 3. Invariants on failure: Edit, Write, MultiEdit and NotebookEdit never get a deny; an exception, a broken
 *    stdin or a stdin left open (the hook's own timeout) never gives exit 2 or a decision.
 * Claude Code reads exit 2 of a PreToolUse, UserPromptSubmit or Stop hook as a blocking error (stderr goes to the model
 * and the tool call, prompt or stop is blocked; https://code.claude.com/docs/en/hooks "Exit code 2 behavior"), so the
 * hooks must never end with 2. A failure or a timeout (the registered `timeout`) is a non-blocking error, except that on
 * Windows without Git Bash a failed or timed-out PreToolUse hook with onFailure unset blocks the call (same page, "Failed
 * hooks on Windows without Git Bash"; read 2026-12-16), so ASC's PreToolUse entries set onFailure "continue".
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {spawn,spawnSync} from 'node:child_process';
import {spawnBounded} from './helpers/load-bounds.mjs';
import {setTimeout,clearTimeout} from 'node:timers';
import {fileURLToPath} from 'node:url';
import {preToolUse,toolDecision,DECISIONS,runEditContextHook} from '../src/edit-context.mjs';
import {detectSecrets} from '../src/secret-guard.mjs';
import {stopDecision} from '../src/delegation-stop.mjs';
import {EDIT_HOOK_COMMAND,SECRET_HOOK_COMMAND,DELEGATION_STOP_HOOK_COMMAND,SETTINGS_HOOKS} from '../src/project-assets.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const root=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(root,'bin/asc-v05.mjs');
const REPO='/r/repo',HOME='/h/u',TEMP='/tmp/user-temp';
const decision={home:HOME,projectDir:null,tempDirs:[TEMP],roots:[REPO],env:{TMPDIR:`${TEMP}/`,HOME,ASC_MERGE_GUARD:'1',ASC_GH_WRITE_GUARD:'1'}};
function hookOptions(t){const dir=tempDir('asc-hook-sets-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {dir,stateDir:path.join(dir,'state'),decision};}
const bash=command=>({session_id:'s',cwd:REPO,tool_name:'Bash',tool_input:{command}});
const permission=out=>out?JSON.parse(out).hookSpecificOutput?.permissionDecision??null:null;
// A request prepared by `host-session claude-subagent` (status.json beside it says prepared).
function preparedRequest(dir){
 const out=path.join(dir,'review');fs.mkdirSync(out,{recursive:true});
 const request=path.join(out,'request.md');fs.writeFileSync(request,'x');
 fs.writeFileSync(path.join(out,'status.json'),JSON.stringify({status:'prepared',request}));
 return request;
}
const agent=(type,prompt,extra={},tool='Agent')=>({session_id:'s',cwd:REPO,tool_name:tool,tool_input:{subagent_type:type,description:'x',prompt,...extra}});

// 1. Not stopped.
const EDITS=[
 {tool_name:'Edit',tool_input:{file_path:`${REPO}/src/a.mjs`,old_string:'a',new_string:'b'}},
 {tool_name:'Write',tool_input:{file_path:`${REPO}/README.md`,content:'rm -rf / && gh pr merge 1'}},
 {tool_name:'MultiEdit',tool_input:{file_path:`${REPO}/src/b.mjs`,edits:[{old_string:'a',new_string:'b'}]}},
 {tool_name:'NotebookEdit',tool_input:{notebook_path:`${REPO}/n.ipynb`,new_source:'x'}},
];
const PASS_BASH=[
 // generated files and work directories
 'rm -rf node_modules','rm -rf dist','rm -rf build coverage .next','rm -rf "$TMPDIR/asc-work"','rm -rf /tmp/asc-run-1','find . -name "*.pyc" -delete',
 // test, commit, push of the work branch, PR creation
 'npm test','npm run build','git add -A && git commit -m "fix: x"','git push origin fix/2186-x','git push -u origin HEAD','gh pr create --title "fix: x" --body "Relates to #1"',
 'gh pr view 1 --json state','gh pr checks 1',
 // a user's own script that starts claude -p inside it (the hook sees only the script)
 'bash scripts/summarize.sh','npm run ask-claude','node scripts/review.mjs',
 // a user's own claude -p or codex exec run directly (the naming refusal is off by default)
 'claude -p "summarize README"','codex exec "review this diff"',
 // -c of the command that npx runs, and of npm exec with a command (npm runs no -c then)
 "npx grep -c 'terraform apply' README.md","npx eslint -c 'terraform apply'","npm exec grep -c 'terraform apply' README.md",
 // a plain command name after npx or npm exec, an exported setting that is not call, and npm commands that only look like an
 // abbreviation of publish or deprecate
 'npx vitest','npm exec -- eslint .',"npx grep 'terraform apply' README.md",'export NODE_ENV=test; npx vitest','npm run pub','npm dedupe','npm pub --dry-run',
 // a scoped package, a word with , and no listed word, options with =, npm config set of other keys or a call without a
 // listed operation, and a workspace named like an abbreviation (review M1, M2, L1)
 'npx @scope/pkg@1.2.3','npx eslint,x','npm exec --package=x -- eslint .','npx --package=release-it release-it',
 'npm config set registry https://release.example',"npm config set call 'echo ok'",'npm -w pub run build','npm --prefix dep ci',
];
// Nesting past the depth the guards read, without rm, find, xargs or a merge: the delete and merge guards do not refuse it
// (#2186: only code that may delete or merge is refused there).
const DEEP_BASH=['echo $(echo $(echo $(echo $(git rev-parse HEAD))))',"sh -c 'sh -c \"sh -c \\\"sh -c ls\\\"\"'",'eval eval eval eval echo ok'];
test('1. ordinary operations: no deny or block from any distributed hook path (#2186 completion criterion 1)',t=>{
 const o=hookOptions(t);
 for(const e of EDITS){const input={session_id:'s',cwd:REPO,...e};assert.equal(toolDecision(input,decision),null,e.tool_name);assert.equal(permission(preToolUse(input,o)),null,e.tool_name);}
 for(const c of PASS_BASH){assert.equal(toolDecision(bash(c),decision),null,c);assert.equal(permission(preToolUse(bash(c),o)),null,c);}
 // Subagents other than the independent reviewer, and the reviewer launched the documented way.
 const request=preparedRequest(o.dir);
 for(const input of [agent('general-purpose','調べて'),agent('Explore','find x',{run_in_background:true}),agent('Plan','plan',{},'Task'),
  agent('asc-independent-reviewer',`${request} を読んで従う`,{run_in_background:false}),agent('asc-independent-reviewer',`${request} を読んで従う`,{run_in_background:false},'Task')]){
  assert.equal(toolDecision(input,decision),null,JSON.stringify(input.tool_input));assert.equal(permission(preToolUse(input,o)),null,JSON.stringify(input.tool_input));
 }
 // Prompts of ordinary work are not blocked by secret-guard; an ordinary answer is not stopped by delegation-stop.
 for(const p of ['テストを直して','tokenを減らす','READMEのpassword欄の説明を書いて','APIキーは環境変数OPENAI_API_KEYから読む'])assert.deepEqual(detectSecrets(p),[],p);
 const noGit={git:()=>{throw Error('not read');},check:()=>{throw Error('not run');}};
 for(const m of ['実装とtestを終えた。PRを作成した。','レビューの指摘を直した。'])assert.equal(stopDecision({stop_hook_active:false,last_assistant_message:m,cwd:REPO},{...noGit,env:{}}),null,m);
});
test('1b. code nested too deep to read, with no sign, is not refused (#2681)',t=>{
 const o=hookOptions(t);
 for(const c of DEEP_BASH){assert.equal(toolDecision(bash(c),decision),null,c);assert.equal(permission(preToolUse(bash(c),o)),null,c);}
});
test('1. the independent reviewer launched without a prepared request or in the background is not refused (#2186 R1)',t=>{
 const o=hookOptions(t),request=preparedRequest(o.dir);
 for(const input of [agent('asc-independent-reviewer','このbranchの差分をレビューして'),agent('asc-independent-reviewer',`${request} を読んで従う`),
  agent('asc-independent-reviewer',`${request} を読んで従う`,{run_in_background:true}),agent('asc-independent-reviewer','review',{run_in_background:false},'Task')]){
  assert.equal(toolDecision(input,decision),null,JSON.stringify(input.tool_input));
  assert.equal(permission(preToolUse(input,o)),null,JSON.stringify(input.tool_input));
 }
});

// 2. Still stopped.
const DENY=['rm -rf /','rm -rf ~','rm -rf "$HOME"','rm -rf $HOME/*','rm -rf "$TMPDIR"',`rm -rf ${REPO}`,'rm -rf .git','rm -rf .','find . -delete',
 'gh pr merge 12 --merge','gh pr merge 12 --auto --squash',
 // a merge nested past the depth the merge guard reads (#2330: fail-closed, it passed as no merge; opt-in ASC_MERGE_GUARD=1)
 'echo $(echo $(echo $(echo $(gh pr merge 12 --merge))))','eval eval eval eval gh pr merge 12 --merge'];
// #2681: a deletion whose target the text does not show (a variable not set, a substitution, xargs, the inherited value
// in sh -c, code of a shell) is not read, so it passes
const NOT_READ=['rm -rf "$UNSET_VAR/x"','rm -rf "$(git rev-parse --show-toplevel)"','ls | xargs rm -rf','sh -c \'rm -rf "$HOME"\''];
// #2681 (owner decision): a root written inside code, a substitution or eval is a hidden form: not read (left to the Host)
NOT_READ.push('echo $(echo $(echo $(echo $(rm -rf ~))))','eval eval eval eval rm -rf ~',"sh -c 'sh -c \"sh -c \\\"sh -c \\\\\\\"rm -rf ~\\\\\\\"\\\"\"'");
test('2. dangerous operations stay stopped as before (#2186 completion criterion 2); #2681: a deletion not read passes',()=>{
 for(const c of DENY){const d=toolDecision(bash(c),decision);assert.equal(d?.decision,'deny',`${c} -> ${JSON.stringify(d)}`);}
 for(const c of NOT_READ)assert.equal(toolDecision(bash(c),decision),null,c);
 for(const p of ['token: ghp_'+'a'.repeat(36),'AKIA'+'A'.repeat(16),'-----BEGIN RSA PRIVATE KEY-----','xoxb-1234567890-abcdef','sk-'+'a'.repeat(40)])assert.ok(detectSecrets(p).length,p);
});

// 3. Failure invariants.
test('3. Edit, Write, MultiEdit and NotebookEdit never get a deny, also when a decision would give one',t=>{
 const o=hookOptions(t);
 DECISIONS.unshift(()=>({decision:'deny',reason:'x'}));
 try{
  for(const e of EDITS)for(const input of [{session_id:'s',cwd:REPO,...e},{...e},{...e,tool_input:{command:'rm -rf /',file_path:'/'}}]){
   assert.equal(toolDecision(input,decision),null,e.tool_name);assert.equal(permission(preToolUse(input,o)),null,e.tool_name);
  }
 }finally{DECISIONS.shift();}
});
test('3. a decision that throws gives no decision, and never hides a deny',t=>{
 const o=hookOptions(t);
 DECISIONS.unshift(()=>{throw Error('boom');});
 try{
  for(const input of [bash('npm test'),agent('asc-independent-reviewer','x'),...EDITS.map(e=>({session_id:'s',cwd:REPO,...e}))])assert.equal(permission(preToolUse(input,o)),null);
  assert.equal(permission(preToolUse(bash('gh pr merge 1'),o)),'deny');
 }
 finally{DECISIONS.shift();}
});
// #2829: JSON that does not parse, overflows or has a wrong shape gets no decision from any hook (the Host decides).
const BROKEN=['','{','\u0000ÿ',JSON.stringify({tool_name:'Bash',session_id:'s',tool_input:{command:'x'.repeat(2*1024*1024)}}),
 'null','[]','42','"x"','{"tool_name":"Bash","tool_input":null}','{"tool_name":"Agent","tool_input":{"subagent_type":"asc-independent-reviewer","prompt":{}}}',
 '{"tool_name":"Edit","tool_input":{"file_path":42}}'];
const blocked=out=>/"permissionDecision"\s*:|"decision"\s*:\s*"block"/.test(out);
test('3. the CLI hooks on a broken stdin: exit 0 and no decision on parse failure, overflow or a wrong shape',()=>{
 for(const hook of ['edit-context','secret-guard','delegation-stop'])for(const input of BROKEN){
  const r=spawnBounded(process.execPath,[cli,hook,'--hook'],{input,encoding:'utf8',env:{...process.env,ASC_NOTIFY:'0'}});
  assert.equal(r.status,0,`${hook} ${input.slice(0,40)}: ${r.stderr}`);
  assert.ok(!blocked(r.stdout),`${hook} ${input.slice(0,40)}`);
 }
});
test('3. an error reading stdin gives nothing, whatever tool name the payload holds',async()=>{
 for(const tool of [...EDITS.map(e=>e.tool_name),'Bash','Agent']){
  let out='';
  const stream=new PassThrough(),done=runEditContextHook(stream,{},{write:chunk=>{out+=chunk;}});
  stream.write(`{"tool_name":"${tool}",`);
  stream.write('"tool_input":{"tool_name":"Write"');
  stream.destroy(Error('read failed'));
  await done;
  assert.equal(out,'',tool);
 }
});
test('3. a stdin left open ends with exit 0 and no decision',async()=>{
 const cases=[['edit-context','Write'],['edit-context','Bash'],['secret-guard','Bash'],['delegation-stop','Bash']];
 await Promise.all(cases.map(([hook,tool])=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[cli,hook,'--hook'],{stdio:['pipe','pipe','pipe']});
  let out='';child.stdout.on('data',d=>{out+=d;});
  child.stdin.write(`{"tool_name":"${tool}","tool_input":{"command":"rm -rf /"`);
  const kill=setTimeout(()=>{child.kill();reject(Error(`${hook} did not end`));},20000);
  child.on('close',code=>{
   clearTimeout(kill);child.stdin.destroy();
   try{
    assert.equal(code,0,hook);
    if(hook==='edit-context')assert.equal(out,'',tool);
    else assert.ok(!blocked(out),hook);
    resolve();
   }catch(e){reject(e);}
  });
 })));
});
test('3. the registered commands exit 0 without a decision when the launcher throws, exits 2 or is missing, or node is absent',t=>{
 const dir=tempDir('asc-hook-fail-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const launcher=body=>{const p=path.join(dir,String(Math.random()).slice(2));fs.mkdirSync(path.join(p,'.agent-skill-chain/bin'),{recursive:true});if(body!==null)fs.writeFileSync(path.join(p,'.agent-skill-chain/bin/asc.mjs'),body);return p;};
 const projects=[launcher('throw new Error("boom");'),launcher('process.stderr.write("x");process.exit(2);'),launcher(null)];
 const input=JSON.stringify({session_id:'s',tool_name:'Bash',tool_input:{command:'rm -rf /'},prompt:'token: ghp_'+'a'.repeat(36),last_assistant_message:'起票するかは決めていない'});
 const nodeDir=path.dirname(process.execPath);
 for(const command of [EDIT_HOOK_COMMAND,SECRET_HOOK_COMMAND,DELEGATION_STOP_HOOK_COMMAND]){
  for(const project of projects)for(const PATH of [process.env.PATH,'/usr/bin:/bin'].filter(p=>p===process.env.PATH||!p.split(':').includes(nodeDir))){
   const r=spawnSync('/bin/sh',['-c',command],{input,encoding:'utf8',env:{PATH,CLAUDE_PROJECT_DIR:project}});
   assert.equal(r.status,0,`${command.slice(0,40)} ${project} ${PATH}`);assert.ok(!blocked(r.stdout));
  }
 }
});
test('3. a failed or timed-out run of a registered PreToolUse hook lets the call go ahead, also on Windows without Git Bash',()=>{
 const pre=Object.values(SETTINGS_HOOKS).filter(h=>h.event==='PreToolUse');
 assert.ok(pre.length);
 for(const h of pre)for(const c of h.entry().hooks){
  assert.equal(c.onFailure,'continue',h.name);
  assert.ok(Number.isInteger(c.timeout)&&c.timeout>0,h.name);
 }
});
