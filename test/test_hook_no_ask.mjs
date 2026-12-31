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
import {guided} from '../src/write-guidance.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const cli=path.join(root,'bin/asc-v05.mjs');

test('guided gives only a deny: ask and any other decision throw',()=>{
 for(const decision of ['ask','allow','defer','',undefined,null])assert.throws(()=>guided(decision,'merge.head','x'),/never ask/,String(decision));
 assert.equal(guided('deny','merge.head','x').decision,'deny');
});

function hook(t){
 const dir=tempDir('asc-hook-no-ask-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const home=path.join(dir,'home'),tmp=path.join(dir,'tmp'),cwd=path.join(dir,'work');
 for(const d of [home,tmp,cwd])fs.mkdirSync(d,{recursive:true});
 const env={...process.env,HOME:home,TMPDIR:tmp,TEMP:tmp,TMP:tmp,ASC_NOTIFY:'0'};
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
