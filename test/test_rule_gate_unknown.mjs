import test from 'node:test';
import assert from 'node:assert/strict';
import {ruleGate} from '../src/merge-guard.mjs';
import {ruleText} from '../src/rule-delivery.mjs';
const agent={session_id:'synthetic',tool_use_id:'call',cwd:'/synthetic',tool_name:'Agent',tool_input:{subagent_type:'general-purpose',model:'m',prompt:'synthetic review'}};
function competing(states){
 const reads=new Map();
 return Object.assign(()=>false,{given:()=>false,state:id=>{const n=reads.get(id)??0;reads.set(id,n+1);return n===0?'none':states[id]??'unknown';}});
}
test('losing a notice claim to unknown delivery requests Host confirmation with full rule',()=>{
 const outcome=ruleGate(agent,{once:competing({'model-selection':'unknown'}),env:{}});
 assert.equal(outcome.decision,'ask');
 assert.ok(outcome.reason.includes(ruleText('model-selection',{moment:'before operation'}).split('\n').slice(1).join('\n')));
 assert.match(outcome.reason,/規則の配達を確認できない/);
});
test('a competing pending or delivered claim retains the existing refusal',()=>{
 for(const state of ['pending','delivered']){
  const outcome=ruleGate(agent,{once:competing({'model-selection':state}),env:{}});
  assert.equal(outcome.decision,'deny',state);
  assert.match(outcome.reason,/同じ応答/);
 }
});
// #2716: the merge rule is no longer gated (merge-check gives it), so a launch and a merge in one command are gated for
// the model rule only, and the merge rule's state is not read.
test('a launch with a merge in one command is gated for the model rule only, with the full rule',()=>{
 const input={...agent,tool_name:'Bash',tool_input:{command:'node bin/asc-v05.mjs host-session codex /synthetic --model m --prompt-file request --output-dir result && gh pr merge 12 --merge --match-head-commit '+ 'a'.repeat(40)}};
 const outcome=ruleGate(input,{once:competing({'model-selection':'unknown','merge-grant':'unknown'}),env:{}});
 assert.equal(outcome.decision,'ask');
 assert.ok(outcome.reason.includes(ruleText('model-selection',{moment:'before operation'}).split('\n').slice(1).join('\n')));
 assert.ok(!outcome.reason.includes(ruleText('merge-grant',{moment:'before operation'}).split('\n').slice(1).join('\n')));
});

test('a delivered state without a bound source requires confirmation',()=>{
 const once=Object.assign(()=>false,{given:()=>true,state:()=>'delivered',source:()=>null});
 const outcome=ruleGate(agent,{once,env:{}});
 assert.equal(outcome.decision,'ask');
 assert.match(outcome.reason,/規則の配達を確認できない/);
});
