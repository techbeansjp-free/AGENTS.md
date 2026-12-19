import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import fs from 'node:fs';
import {tempDir} from './helpers/temp-dir.mjs';
import path from 'node:path';
import {codexToolHook,runCodexHook} from '../src/codex-hook.mjs';
import {codexSameResponse} from '../src/edit-context.mjs';
import {noticeState,pendingContent} from '../src/notice-delivery.mjs';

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
 assert.equal(codexToolHook({...input,tool_input:{}}).hookSpecificOutput.permissionDecision,'deny');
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
 const developer=item({type:'message',role:'developer',content:[{type:'input_text',text:'ASC rule'}]});
 const normal=item({type:'function_call_output',call_id:'call_1',output:'ok'});
 assert.equal(codexDeliveryOf([developer,normal],marker),'delivered');
 assert.equal(codexDeliveryOf([normal,developer],marker),'delivered');
 assert.equal(codexDeliveryOf([],marker,{cut:true}),'unknown');
 const prompt={...marker,tool:''};
 assert.equal(codexDeliveryOf([item({type:'message',role:'user',content:[{type:'input_text',text:'ASC rule'}]})],prompt),'pending');
 assert.equal(codexDeliveryOf([item({type:'message',role:'developer',content:[{type:'input_text',text:'ASC rule'}]})],prompt),'delivered');
});


test('Codex tool requests are read completely and invalid requests stop safely',async()=>{
 const benign={...input,tool_input:{command:'git status --short'}};
 const read=async text=>{
  const bytes=Buffer.from(text),chunks=[bytes.subarray(0,100),bytes.subarray(100)];
  let response='';
  await runCodexHook('edit-context',Readable.from(chunks),part=>response+=part);
  return response?JSON.parse(response):null;
 };
 const json=JSON.stringify({...benign,metadata:' '.repeat(80*1024)});
 const result=await read(json);
 assert.notEqual(result?.hookSpecificOutput?.permissionDecision,'deny');
 assert.equal((await read(JSON.stringify({...benign,tool_input:{},metadata:' '.repeat(80*1024)}))).hookSpecificOutput.permissionDecision,'deny');
 assert.equal((await read('{')).hookSpecificOutput.permissionDecision,'deny');
 const interrupted=new Readable({read(){this.destroy(new Error('fixture read failure'));}});
 let response='';
 await runCodexHook('edit-context',interrupted,part=>response+=part);
 assert.equal(JSON.parse(response).hookSpecificOutput.permissionDecision,'deny');

});

test('notice recovery remains available when the host has no readable transcript',t=>{
 const dir=tempDir('asc-codex-notice-');
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'notice');
 const request={asc_host:'codex',hook_event_name:'PreToolUse',tool_use_id:'call_1'};
 fs.writeFileSync(file,pendingContent(request,'ASC rule'));
 assert.equal(noticeState(file,request,null),'pending');
 assert.equal(noticeState(file,{...request,tool_use_id:'call_2'},null),'delivered');
 assert.equal(codexSameResponse(null,'call_1','call_2'),false);
 assert.equal(codexSameResponse(null,'call_1','call_1'),true);
 const rollout=path.join(dir,'rollout.jsonl');
 const output=JSON.stringify({type:'response_item',payload:{type:'function_call_output',call_id:'call_1'}});
 fs.writeFileSync(rollout,output+'\n');
 assert.equal(codexSameResponse(rollout,'call_1','call_2'),true);
 fs.appendFileSync(rollout,JSON.stringify({type:'event_msg',payload:{type:'raw_response_completed'}})+'\n');
 assert.equal(codexSameResponse(rollout,'call_1','call_2'),false);
});
