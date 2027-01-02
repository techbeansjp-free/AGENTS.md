/**
 * A word that bash ends elsewhere than zsh, dash and POSIX-mode bash (a ' or $' in a ${…} in double-quoted text) hides
 * the commands after it. #2681: a command the hook cannot read is not refused for that alone (the shell.dialect and
 * delete.rewrite refusals are removed); a deletion hidden so is not read either, so it passes. Only the opt-in merge
 * guard (ASC_MERGE_GUARD=1) still refuses such a command when it may hold gh, with the merge way (merge.dialect).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision,preToolUse} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {kindsOf,howOf} from '../src/write-guidance.mjs';

const decide=(command,env={})=>toolDecision({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}},{env});

const MERGE={ASC_MERGE_GUARD:'1'};

test('#2681: a command without gh in this form passes, with and without the merge guard',()=>{
 for(const c of [`echo "\${X:-'}"; ls; echo "'}"`,`echo "\${X:-'}"`,`echo "\${X:-$'}"; git status; echo "'}"`,`echo "\${X:-'}"; git push origin x; echo "'}"`,
  // nested code (a command substitution) in the same form
  `Y=$(echo "\${X:-'}"; ls; echo "'}")`,
  // a deletion hidden so is not read, so it passes too
  `echo "\${X:-$'}"; r$'m' -rf ~; echo "'}"`,`echo "\${X:-'}"; rm -rf ~; echo "'}"`,`echo "\${X:-$'}"; rm -rf /tmp; echo "'}"`,`echo "\${X:-'}"; find . -delete; echo "'}"`]){
  for(const env of [{},{ASC_MERGE_GUARD:'0'},MERGE])assert.equal(decide(c,env),null,`${c} ${JSON.stringify(env)}`);
 }
});

test('a command that may hold gh in this form gets the merge way when the merge guard is on, and passes when it is off',()=>{
 for(const c of [`echo "\${X:-'}"; gh pr merge 12; echo "'}"`,`echo "\${X:-'}"; gh $S 1; echo "'}"`,`echo "\${X:-'}"; g\\h pr merge 1; echo "'}"`,
  // review M1: the form's own $' paired by one reading with the next ' (g$'h' is gh in the other reading)
  `echo "\${X:-$'}"; g$'h' pr merge 1; echo "'}"`,`echo "\${X:-$'}"; g$'\\x68' pr merge 1; echo "'}"`,`echo "\${X:-$'}"; $'\\147\\150' pr merge 1; echo "'}"`,
  `echo "\${X:-'}"; rm -rf /tmp/x; gh pr merge 12; echo "'}"`]){
  const d=decide(c,MERGE);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual(kindsOf(d),['merge.dialect'],c);
  assert.doesNotMatch(d.reason,/削除|rm -rf/,c);
  assert(d.reason.includes(howOf('merge.dialect')),c);
  for(const env of [{},{ASC_MERGE_GUARD:'0'}])assert.equal(decide(c,env),null,`${c} ${JSON.stringify(env)}`);
 }
});

test('written as the guidance says, the command passes',()=>{
 for(const c of [`D="'"; echo "\${X:-$D}"; ls`,`D="'"; echo "\${X:-$D}"; git status`])for(const env of [{},MERGE])assert.equal(decide(c,env),null,c);
});

test('the whole hook output for a command without gh in this form is not a refusal and gives no merge rule or merge guidance',t=>{
 const state=tempDir('asc-dialect-state-');t.after(()=>fs.rmSync(state,{recursive:true,force:true}));
 const transcript=path.join(state,'t.jsonl');fs.writeFileSync(transcript,'');
 for(const [i,c] of [`echo "\${X:-'}"; ls; echo "'}"`,`echo "\${X:-'}"; git status; echo "'}"`].entries()){
  const raw=preToolUse({session_id:'d',cwd:state,tool_name:'Bash',tool_input:{command:c},transcript_path:transcript,tool_use_id:`u${i}`},{stateDir:path.join(state,'s'),decision:{env:{}}});
  const out=raw?JSON.parse(raw).hookSpecificOutput:{};
  assert.equal(out.permissionDecision,undefined,c);
  assert.doesNotMatch(`${out.permissionDecisionReason??''}\n${out.additionalContext??''}`,/merge|削除|rm -rf/,c);
 }
});

test('more ANSI-C strings than are read: the merge guard gives the merge way (the words are not known); off, it passes',()=>{
 const c=`echo "\${X:-$'}"; ${Array.from({length:17},()=>"echo $'a'").join('; ')}; echo "'}"`;
 const d=decide(c,MERGE);
 assert.equal(d?.decision,'deny');assert.deepEqual(kindsOf(d),['merge.dialect']);
 assert.equal(decide(c),null);
});
