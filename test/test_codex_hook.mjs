import test from 'node:test';
import assert from 'node:assert/strict';
import {codexToolHook} from '../src/codex-hook.mjs';

const input={hook_event_name:'PreToolUse',tool_name:'Bash',cwd:'/project',tool_input:{command:'terraform apply'}};
const output=value=>JSON.stringify({hookSpecificOutput:value});

test('native Codex decision mapping keeps denial, transforms ask, and permits a confirmed ordinary call',()=>{
 const deny=codexToolHook(input,{edit:()=>output({permissionDecision:'deny',permissionDecisionReason:'guard blocked'})});
 assert.equal(deny.hookSpecificOutput.permissionDecision,'deny');
 assert.equal(deny.hookSpecificOutput.permissionDecisionReason,'guard blocked');
 const ask=codexToolHook(input,{edit:()=>output({permissionDecision:'ask',permissionDecisionReason:'confirmation required'})});
 assert.equal(ask.hookSpecificOutput.permissionDecision,'deny');
 assert.match(ask.hookSpecificOutput.permissionDecisionReason,/own terminal/);
 assert.equal(codexToolHook(input,{edit:()=>''}),null);
 assert.equal(codexToolHook({...input,tool_input:{}},{edit:()=>{throw Error('must not call malformed input');}}),null);
});

test('Codex apply_patch exposes every edited path to guidance and post-edit checks',()=>{
 const patch='*** Begin Patch\n*** Update File: a.md\n*** Move to: b.md\n*** Add File: c.mjs\n+line\n*** End Patch\n';
 const request={...input,tool_name:'apply_patch',tool_input:{command:patch}};
 for(const event of ['PreToolUse','PostToolUse']){
  const paths=[],hook=item=>{paths.push(item.tool_input.file_path);return output({additionalContext:item.tool_input.file_path});};
  const result=codexToolHook({...request,hook_event_name:event},{edit:hook,spec:hook});
  assert.deepEqual(paths,['a.md','c.mjs','b.md']);
  assert.equal(result.hookSpecificOutput.additionalContext,'a.md\n\nc.mjs\n\nb.md');
 }
});

test('Codex notices need their actual model-visible output and response boundary',async()=>{
 const {codexDeliveryOf}=await import('../src/notice-delivery.mjs');
 const marker={tool:'call_1',at:Date.parse('2026-01-01T00:00:00Z'),probe:'ASC rule'};
 const item=payload=>JSON.stringify({type:'response_item',timestamp:'2026-01-01T00:00:01Z',payload});
 assert.equal(codexDeliveryOf([item({type:'function_call_output',call_id:'call_2',output:'ASC rule'})],marker),'pending');
 assert.equal(codexDeliveryOf([item({type:'function_call_output',call_id:'call_1',output:'no rule'})],marker),'lost');
 assert.equal(codexDeliveryOf([item({type:'custom_tool_call_output',call_id:'call_1',output:[{type:'text',text:'ASC rule'}]})],marker),'delivered');
 const prompt={...marker,tool:''};
 assert.equal(codexDeliveryOf([item({type:'message',role:'user',content:[{type:'input_text',text:'ASC rule'}]})],prompt),'pending');
 assert.equal(codexDeliveryOf([item({type:'message',role:'developer',content:[{type:'input_text',text:'ASC rule'}]})],prompt),'delivered');
});
