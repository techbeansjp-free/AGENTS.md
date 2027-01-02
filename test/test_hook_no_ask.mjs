// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/**
 * #2829: the distributed PreToolUse hook never asks. A guided decision is a deny or it throws (src/write-guidance.mjs
 * guided), and the real hook (`edit-context --hook`) gives no `ask` for input it cannot read (invalid JSON, over 1 MiB,
 * a wrong shape, no session id) nor for operations it asked about before (left to the Host's permissions); a deny it
 * keeps still denies through the same process.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {guided,kindsOf} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {directGit} from './helpers/direct-git.mjs';
// #2901: git without the macOS xcrun shim (direct-git.mjs, #2421), before the tests start any git.
directGit();

const root=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(root,'bin/asc-v05.mjs');

test('guided gives only a deny: ask and any other decision throw',()=>{
 for(const decision of ['ask','allow','defer','',undefined,null])assert.throws(()=>guided(decision,'merge.head','x'),/never ask/,String(decision));
 assert.equal(guided('deny','merge.head','x').decision,'deny');
});

function hook(t,extraEnv={}){
 const dir=tempDir('asc-hook-no-ask-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const home=path.join(dir,'home'),tmp=path.join(dir,'tmp'),cwd=path.join(dir,'work');
 for(const d of [home,tmp,cwd])fs.mkdirSync(d,{recursive:true});
 const env={...process.env,HOME:home,TMPDIR:tmp,TEMP:tmp,TMP:tmp,ASC_NOTIFY:'0',...extraEnv};
 const run=input=>{
  const r=spawnSync(process.execPath,[cli,'edit-context','--hook'],{input,encoding:'utf8',env,cwd});
  assert.equal(r.status,0,r.stderr);
  // every line the hook prints is a JSON hook output; none of them asks
  const decisions=r.stdout.split('\n').filter(Boolean).map(line=>JSON.parse(line).hookSpecificOutput?.permissionDecision??null);
  return decisions;
 };
 const bash=(command,extra={})=>JSON.stringify({session_id:'no-ask',tool_use_id:'t',cwd,hook_event_name:'PreToolUse',tool_name:'Bash',tool_input:{command},...extra});
 return {run,bash,cwd};
}

test('the real hook gives no ask for input it cannot read nor for operations it asked about before',t=>{
 const {run,bash}=hook(t);
 const inputs=['not json','{',JSON.stringify({session_id:'s',tool_name:'Bash',tool_input:{command:'ls '+'x'.repeat(1100*1024)}}),
  JSON.stringify({session_id:'s',tool_name:'Bash',tool_input:{command:7}}),JSON.stringify({tool_name:'Bash',tool_input:{command:'terraform apply'}}),
  bash('terraform apply'),bash('git push origin HEAD:main'),bash('rm -rf /tmp/does-not-exist-x'),
  bash(`gh pr merge 1 --admin --match-head-commit ${'a'.repeat(40)}`)];
 for(const input of inputs){
  const decisions=run(input);
  assert(!decisions.includes('ask'),`${input.slice(0,60)}: ${decisions}`);
 }
});

test('a kept deny still denies through the real hook',t=>{
 const {run,bash}=hook(t);
 for(const command of ['rm -rf ~','rm -rf /'])assert.deepEqual(run(bash(command)),['deny'],command);
});

// #2829 D1 (the coordinator's decision (a)): a Bash call the hook cannot read whole (over 1 MiB, cut off, a shape it
// cannot read) or whose judgement throws is refused only when its readable text holds a merge's words (merge.unread);
// anything else gets no decision. Only the words are looked for (nothing is lexed).
test('D1: an unreadable or unjudged Bash call is refused only when its text holds a merge\'s words',async t=>{
 const {run,bash}=hook(t);
 const pad=': '+"'"+'x'.repeat(1100*1024)+"'";
 const merges=['gh pr merge 12 --merge',`gh -R o/r pr merge 12 --merge`,'gh api -X PUT repos/o/r/pulls/12/merge',`gh api graphql -f query='mutation{enqueuePullRequest(input:{pullRequestId:"x"}){clientMutationId}}'`];
 // over the judged limit (1 MiB; read up to 8 MiB for the words): the merge's words before or after the padding, also
 // after a new line, a tab or a line continuation
 for(const m of merges){
  assert.deepEqual(run(bash(`${m}; ${pad}`)),['deny'],`${m} before`);
  assert.deepEqual(run(bash(`cat <<'EOF' >/dev/null\n${'y'.repeat(1100*1024)}\nEOF\n${m}`)),['deny'],`${m} after`);
 }
 for(const c of ['echo a\ngh pr merge 12 --merge','echo a\tgh\tpr\tmerge 12','gh pr \\\n merge 12'])assert.deepEqual(run(bash(`${c}; ${pad}`)),['deny'],JSON.stringify(c));
 // past the read bound (8 MiB) the text is cut: the words before the cut are read (the JSON escapes as spaces), the
 // ones after it are not (a stated limit)
 const far='z'.repeat(9*1024*1024);
 for(const c of ['echo a\ngh pr merge 12 --merge; : '+far,'gh api -X PUT repos/o/r/pulls/12/merge; : '+far])assert.deepEqual(run(bash(c)),['deny'],c.slice(0,40));
 assert.deepEqual(run(bash(': '+far+'; gh pr merge 12 --merge')),[],'after the 8 MiB cut');
 // a shape the hook cannot read (an invalid agent_id) and invalid JSON holding a Bash merge
 assert.deepEqual(run(bash('gh pr merge 1 --merge',{agent_id:'bad id!'})),['deny']);
 assert.deepEqual(run(bash('gh pr merge 1 --merge').slice(0,-2)),['deny']);
 // no merge's words: nothing (the Host decides), also for git merge, gh pr view and other tools
 for(const c of ['ls '+'x'.repeat(1100*1024),'git merge main; '+pad,'gh pr view 1; '+pad])assert.deepEqual(run(bash(c)),[],c.slice(0,30));
 assert.deepEqual(run(JSON.stringify({session_id:'s',tool_name:'Write',tool_input:{file_path:'/tmp/x',content:'gh pr merge 1 '+'x'.repeat(1100*1024)}})),[]);
 assert.deepEqual(run(bash('ls',{agent_id:'bad id!'})),[]);
 const {unreadMergeDecision,mergeWordsIn}=await import('../src/edit-context.mjs');
 assert.deepEqual(kindsOf(unreadMergeDecision('gh pr merge 1')),['merge.unread']);
 for(const s of ['gh pr view 1 && git log','gh api repos/o/r/pulls','gh api repos/o/r/pulls/1 --jq .mergeable','echo merge'])assert.equal(mergeWordsIn(s),false,s);
 for(const s of ['gh api repos/o/r/merges -f base=main','gh api graphql -f query="mutation{mergePullRequest(input:{})}"'])assert.equal(mergeWordsIn(s),true,s);
});

test('D1: a judgement that throws refuses a Bash merge in the hook, and nothing else',async()=>{
 const {toolDecision,DECISIONS}=await import('../src/edit-context.mjs');
 // every guard throws (the list is put back after)
 const kept=DECISIONS.splice(0,DECISIONS.length,()=>{throw Error('boom');});
 try{
  const d=toolDecision({session_id:'s',tool_name:'Bash',cwd:'/tmp',tool_input:{command:'gh pr merge 1 --merge'}});
  assert.equal(d?.decision,'deny');assert.match(d.reason,/読み切れなかった/);
  assert.equal(toolDecision({session_id:'s',tool_name:'Bash',cwd:'/tmp',tool_input:{command:'ls'}}),null);
  // with no Host behind (failClosed) it is check.failed, as before
  assert.match(toolDecision({session_id:'s',tool_name:'Bash',cwd:'/tmp',tool_input:{command:'ls'}},{failClosed:true})?.reason??'',/判定に失敗/);
 }finally{DECISIONS.splice(0,DECISIONS.length,...kept);}
});

test('D1: the Codex hook refuses an over-limit or unreadable Bash merge, and nothing else',async()=>{
 const {runCodexHook}=await import('../src/codex-hook.mjs');
 const {PassThrough}=await import('node:stream');
 const read=async text=>{
  let out='';const s=new PassThrough();const done=runCodexHook('edit-context',s,c=>{out+=c;},{spawn:()=>({status:0,stdout:''}),env:{ASC_MERGE_GUARD:'1'}});
  s.end(text);await done;return out?JSON.parse(out).hookSpecificOutput.permissionDecision:null;
 };
 const input=command=>JSON.stringify({hook_event_name:'PreToolUse',session_id:'c',turn_id:'t',cwd:'/tmp',tool_name:'Bash',tool_input:{command}});
 assert.equal(await read(input('gh pr merge 1 --merge; : '+'x'.repeat(1100*1024))),'deny','over 1 MiB');
 assert.equal(await read(input('ls '+'x'.repeat(1100*1024))),null);
 assert.equal(await read(input('gh pr merge 1 --merge; : '+'x'.repeat(9*1024*1024))),'deny','over the 8 MiB read bound');
 assert.equal(await read(input('ls '+'x'.repeat(9*1024*1024))),null);
 assert.equal(await read(input('echo a\ngh pr merge 1 --merge; : '+'x'.repeat(9*1024*1024))),'deny','after a new line, over the read bound');
 assert.equal(await read(input('echo a\ngh pr merge 1 --merge; : '+'x'.repeat(1100*1024))),'deny','after a new line, over 1 MiB');
 assert.equal(await read(input('gh pr merge 1 --merge').slice(0,-2)),'deny','cut off');
});

// #2829 re-check N1: merge.unread is one of the merge refusals, on only with ASC_MERGE_GUARD=1 (v05/USAGE.md): unset or
// off, an over-limit, unreadable or unjudged Bash merge gets no decision, through the Claude Code hook and the Codex hook;
// on, it denies.
test('re-check N1: merge.unread follows ASC_MERGE_GUARD in the Claude Code hook and the Codex hook',async t=>{
 const long='gh pr merge 12 --merge; : '+"'"+'x'.repeat(1100*1024)+"'";
 for(const [value,want] of [['1',['deny']],['on',['deny']],[undefined,[]],['0',[]],['off',[]],['false',[]]]){
  // unset: an empty value (one the test process may carry is replaced)
  const {run,bash}=hook(t,{ASC_MERGE_GUARD:value??''});
  assert.deepEqual(run(bash(long)),want,`over 1 MiB, ${value}`);
  if(value==='0'||value===undefined){
   assert.deepEqual(run(bash('gh pr merge 1 --merge',{agent_id:'bad id!'})),[],'a shape not read, off');
   assert.deepEqual(run(bash('gh pr merge 1 --merge').slice(0,-2)),[],'invalid JSON, off');
  }
 }
 const {runCodexHook}=await import('../src/codex-hook.mjs');
 const {PassThrough}=await import('node:stream');
 const read=async(text,env)=>{
  let out='';const s=new PassThrough();const done=runCodexHook('edit-context',s,c=>{out+=c;},{spawn:()=>({status:0,stdout:''}),env});
  s.end(text);await done;return out?JSON.parse(out).hookSpecificOutput.permissionDecision:null;
 };
 const input=command=>JSON.stringify({hook_event_name:'PreToolUse',session_id:'c',turn_id:'t',cwd:'/tmp',tool_name:'Bash',tool_input:{command}});
 for(const [env,want] of [[{},null],[{ASC_MERGE_GUARD:'1'},'deny'],[{ASC_MERGE_GUARD:'yes'},'deny'],[{ASC_MERGE_GUARD:'0'},null],[{ASC_MERGE_GUARD:'no'},null]]){
  assert.equal(await read(input(long),env),want,`codex over 1 MiB ${JSON.stringify(env)}`);
  assert.equal(await read(input('gh pr merge 1 --merge; : '+'x'.repeat(9*1024*1024)),env),want,`codex over the read bound ${JSON.stringify(env)}`);
  assert.equal(await read(input('gh pr merge 1 --merge').slice(0,-2),env),want,`codex cut off ${JSON.stringify(env)}`);
 }
 // a judgement that throws: the env given to the decision (options.env)
 const {toolDecision,DECISIONS,unreadMergeDecision}=await import('../src/edit-context.mjs');
 const kept=DECISIONS.splice(0,DECISIONS.length,()=>{throw Error('boom');});
 try{
  const merge={session_id:'s',tool_name:'Bash',cwd:'/tmp',tool_input:{command:'gh pr merge 1 --merge'}};
  assert.equal(toolDecision(merge,{env:{ASC_MERGE_GUARD:'0'}}),null);
  assert.equal(toolDecision(merge,{env:{}}),null);
  assert.equal(toolDecision(merge,{env:{ASC_MERGE_GUARD:'1'}})?.decision,'deny');
 }finally{DECISIONS.splice(0,DECISIONS.length,...kept);}
 assert.equal(unreadMergeDecision('gh pr merge 1',{ASC_MERGE_GUARD:'0'}),null);
 assert.equal(unreadMergeDecision('gh pr merge 1',{}),null);
 assert.deepEqual(kindsOf(unreadMergeDecision('gh pr merge 1',{ASC_MERGE_GUARD:'1'})),['merge.unread']);
});
