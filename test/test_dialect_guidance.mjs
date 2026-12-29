/**
 * A word that bash ends elsewhere than zsh, dash and POSIX-mode bash (a ' or $' in a ${…} in double-quoted text) hides
 * the commands after it, so the hook refuses the Bash command whatever it holds. The refusal names what the text may
 * hold, not the first guard in DECISIONS: a command without a deletion is not refused as a deletion (no 「削除の拒否」,
 * no rm -rf example); one that holds gh gets the merge way; one that holds a deletion stays a deletion's refusal, with
 * the merge way too when gh is there. The refusal itself does not move (no ask, no pass), also with the merge guard off.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {toolDecision,preToolUse} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {kindsOf,howOf} from '../src/write-guidance.mjs';

const decide=(command,env={})=>toolDecision({session_id:'s',cwd:'/r/repo',tool_name:'Bash',tool_input:{command}},{env});

test('a command without a deletion or gh in this form is refused without the deletion guidance',()=>{
 for(const c of [`echo "\${X:-'}"; ls; echo "'}"`,`echo "\${X:-'}"`,`echo "\${X:-$'}"; git status; echo "'}"`,`echo "\${X:-'}"; git push origin x; echo "'}"`,
  // nested code (a command substitution) in the same form
  `Y=$(echo "\${X:-'}"; ls; echo "'}")`]){
  for(const env of [{},{ASC_MERGE_GUARD:'0'}]){
   const d=decide(c,env);
   assert.equal(d?.decision,'deny',c);
   assert.deepEqual(kindsOf(d),['shell.dialect'],c);
   assert.doesNotMatch(d.reason,/削除|rm -rf|merge/,c);
   assert(d.reason.includes(howOf('shell.dialect')),c);
  }
 }
});

test('a command that may hold gh in this form gets the merge way, not the deletion guidance',()=>{
 for(const c of [`echo "\${X:-'}"; gh pr merge 12; echo "'}"`,`echo "\${X:-'}"; gh $S 1; echo "'}"`,`echo "\${X:-'}"; g\\h pr merge 1; echo "'}"`,
  // review M1: the form's own $' paired by one reading with the next ' (g$'h' is gh in the other reading)
  `echo "\${X:-$'}"; g$'h' pr merge 1; echo "'}"`,`echo "\${X:-$'}"; g$'\\x68' pr merge 1; echo "'}"`,`echo "\${X:-$'}"; $'\\147\\150' pr merge 1; echo "'}"`]){
  const d=decide(c);
  assert.equal(d?.decision,'deny',c);
  assert.deepEqual(kindsOf(d),['merge.dialect'],c);
  assert.doesNotMatch(d.reason,/削除|rm -rf/,c);
  assert(d.reason.includes(howOf('merge.dialect')),c);
  assert.equal(decide(c,{ASC_MERGE_GUARD:'0'})?.decision,'deny',c);
 }
});

test('a deletion in this form stays a deletion refusal, with the merge way when gh is there too',()=>{
 for(const c of [`echo "\${X:-$'}"; r$'m' -rf ~; echo "'}"`,`echo "\${X:-'}"; rm -rf ~; echo "'}"`,`echo "\${X:-$'}"; rm -rf /tmp; echo "'}"`,`echo "\${X:-'}"; find . -delete; echo "'}"`]){
  const d=decide(c);
  assert.equal(d?.decision,'deny',c);assert.deepEqual(kindsOf(d),['delete.rewrite'],c);assert.match(d.reason,/ASCの削除の拒否/,c);
 }
 const both=decide(`echo "\${X:-'}"; rm -rf /tmp/x; gh pr merge 12; echo "'}"`);
 assert.equal(both?.decision,'deny');
 assert.deepEqual(kindsOf(both),['delete.rewrite','merge.dialect']);
 assert.match(both.reason,/ASCの削除の拒否/);
 assert(both.reason.includes(howOf('merge.dialect')),both.reason);
});

test('written as the guidance says, the command passes',()=>{
 for(const c of [`D="'"; echo "\${X:-$D}"; ls`,`D="'"; echo "\${X:-$D}"; git status`])assert.equal(decide(c),null,c);
});

test('the whole hook output for a command without gh in this form gives no merge rule or merge guidance',t=>{
 const state=tempDir('asc-dialect-state-');t.after(()=>fs.rmSync(state,{recursive:true,force:true}));
 const transcript=path.join(state,'t.jsonl');fs.writeFileSync(transcript,'');
 for(const [i,c] of [`echo "\${X:-'}"; ls; echo "'}"`,`echo "\${X:-'}"; git status; echo "'}"`].entries()){
  const out=JSON.parse(preToolUse({session_id:'d',cwd:state,tool_name:'Bash',tool_input:{command:c},transcript_path:transcript,tool_use_id:`u${i}`},{stateDir:path.join(state,'s'),decision:{env:{}}})).hookSpecificOutput;
  assert.equal(out.permissionDecision,'deny',c);
  assert.doesNotMatch(`${out.permissionDecisionReason}\n${out.additionalContext??''}`,/merge|削除|rm -rf/,c);
 }
});

test('more ANSI-C strings than are read: every guidance is given (the words are not known)',()=>{
 const c=`echo "\${X:-$'}"; ${Array.from({length:17},()=>"echo $'a'").join('; ')}; echo "'}"`;
 const d=decide(c);
 assert.equal(d?.decision,'deny');assert.deepEqual(kindsOf(d),['delete.rewrite','merge.dialect']);
});
