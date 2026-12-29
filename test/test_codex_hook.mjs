import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import fs from 'node:fs';
import {tempDir} from './helpers/temp-dir.mjs';
import path from 'node:path';
import {codexToolHook,runCodexHook} from '../src/codex-hook.mjs';
import {codexSameResponse,preToolUse} from '../src/edit-context.mjs';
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
 assert.equal(codexToolHook({...input,tool_input:{}},{edit:preToolUse}).hookSpecificOutput.permissionDecision,'deny');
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


test('Codex unconfirmed delivery recovers only after genuinely later response or turn progress',async()=>{
 const {codexDeliveryOf}=await import('../src/notice-delivery.mjs');
 const at=Date.parse('2026-01-01T00:00:00Z'),marker={tool:'call_1',at,probe:'ASC rule'};
 const event=(offset,type,payload)=>JSON.stringify({type,timestamp:new Date(at+offset).toISOString(),payload});
 const completed=offset=>event(offset,'event_msg',{type:'raw_response_completed'});
 const terminal=(offset,type='task_complete')=>event(offset,'event_msg',{type,turn_id:'turn'});
 const call=(offset,call_id='call_1',type='function_call')=>event(offset,'response_item',{type,call_id});
 const output=(offset,call_id='call_2',text='ordinary result')=>event(offset,'response_item',{type:'function_call_output',call_id,output:text});
 const prove=offset=>event(offset,'response_item',{type:'message',role:'developer',content:[{type:'input_text',text:'ASC rule'}]});
 const cases=[
  [[output(10)],'pending','a parallel result alone proves no later response'],
  [[completed(-1),output(10)],'pending','a strictly earlier response boundary is not later progress'],
  [[completed(0),output(10)],'pending','an equal timestamp is not later progress'],
  [[completed(10)],'pending','one response boundary alone does not establish an unrecorded call ended'],
  [[completed(10),completed(10),output(10)],'pending','duplicate or equal-time events do not establish later progress'],
  [[completed(10),output(20)],'unknown','later response and another result, missing original call'],
  [[call(-10),output(20)],'pending','the recorded original call is still in progress'],
  [[call(-10),completed(10),output(20)],'pending','a recorded original call can still be running beside a sibling'],
  [[call(10),completed(-1),completed(5)],'pending','a boundary earlier than the recorded call cannot close its response'],
  [[call(-10),completed(-1),completed(10)],'unknown','the recorded call response ended before the marker; a later response completed'],
  [[call(5,'call_1','custom_tool_call'),completed(10),completed(20)],'unknown','the later completion is beyond the original response'],
  [[completed(10),completed(20)],'unknown','even without a recorded call, later completed responses establish progress'],
  [[call(5),terminal(10)],'unknown','turn terminal with an unconfirmed active call'],
  [[terminal(10,'turn_aborted')],'unknown','turn cancellation is unconfirmed'],
  [[terminal(-1)],'pending','previous turn terminal is irrelevant'],
  [[completed(10),output(20),prove(30)],'delivered','matching developer context still proves delivery'],
  [[completed(10),output(20,'call_1')],'lost','matching completed call without text keeps the existing lost semantics'],
 ];
 for(const [lines,expected,label] of cases)assert.equal(codexDeliveryOf(lines,marker),expected,label);
 const prompt={...marker,tool:''};
 for(const [lines,expected] of [
  [[completed(-1)],'pending'],[[completed(0)],'pending'],[[completed(10)],'unknown'],
  [[terminal(10)],'unknown'],[[completed(10),prove(20)],'delivered'],
  [[completed(10),event(20,'response_item',{type:'message',role:'user',content:[{type:'input_text',text:'ASC rule'}]})],'unknown'],
 ])assert.equal(codexDeliveryOf(lines,prompt),expected);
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
 assert.equal(noticeState(file,{...request,tool_use_id:'call_2'},null),'unknown');
 assert.equal(codexSameResponse(null,'call_1','call_2'),false);
 assert.equal(codexSameResponse(null,'call_1','call_1'),true);
 const rollout=path.join(dir,'rollout.jsonl');
 const output=JSON.stringify({type:'response_item',payload:{type:'function_call_output',call_id:'call_1'}});
 fs.writeFileSync(rollout,output+'\n');
 assert.equal(codexSameResponse(rollout,'call_1','call_2'),true);
 fs.appendFileSync(rollout,JSON.stringify({type:'event_msg',payload:{type:'raw_response_completed'}})+'\n');
 assert.equal(codexSameResponse(rollout,'call_1','call_2'),false);
});

// #2380 D4: a Host without a transcript (Codex gives transcript_path null) cannot prove delivery. The advisory rules of
// the prompt hook are then given once per session, not again on every prompt with the words; the safety gate still asks.
test('without a transcript the prompt rules are given once per session; with one, as before',async t=>{
 const {promptContext}=await import('../src/prompt-context.mjs');const {ruleGate}=await import('../src/merge-guard.mjs');const {onceGiven}=await import('../src/edit-context.mjs');
 const dir=tempDir('asc-codex-once-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const stateDir=path.join(dir,'state'),prompt=n=>({asc_host:'codex',hook_event_name:'UserPromptSubmit',session_id:'codex-once',turn_id:`turn-${n}`,cwd:dir,transcript_path:null,prompt:`mergeまで許可します ${n}`});
 const given=[1,2,3].map(n=>promptContext(prompt(n),{stateDir,env:{}})).map(o=>o?JSON.parse(o).hookSpecificOutput.additionalContext:'');
 assert.match(given[0],/許可の段階と範囲/);
 assert.deepEqual(given.slice(1),['',''],'given again on a later prompt of the same session');
 // A rule the prompt words also name (delegation) is still given once of its own.
 assert.match(JSON.parse(promptContext({...prompt(4),prompt:'サブエージェントに委譲して'},{stateDir,env:{}})).hookSpecificOutput.additionalContext,/サブエージェントのモデル選択/);
 assert.equal(promptContext({...prompt(5),prompt:'サブエージェントに委譲して'},{stateDir,env:{}}),'');
 // Compaction or /clear (forgetGiven, from resume-context) gives the rule again.
 const {forgetGiven}=await import('../src/edit-context.mjs');forgetGiven('codex-once',{stateDir});
 assert.match(promptContext(prompt(8),{stateDir,env:{}}),/許可の段階と範囲/);
 assert.equal(promptContext(prompt(9),{stateDir,env:{}}),'');
 // Another session is its own.
 assert.match(promptContext({...prompt(6),session_id:'codex-other'},{stateDir,env:{}}),/許可の段階と範囲/);
 // The safety gate does not take the marker as delivery (#2325): a launch naming a model without a record of delivery
 // still asks. #2716: a merge is no longer gated (merge-check gives its rule), so the gate is shown with the launch.
 assert.match(promptContext({...prompt(10),prompt:'サブエージェントに委譲して'},{stateDir,env:{}}),/サブエージェントのモデル選択/);
 const launch={...prompt(7),hook_event_name:'PreToolUse',tool_use_id:'call_launch',tool_name:'Bash',tool_input:{command:'node bin/asc-v05.mjs host-session codex /w --model m --prompt-file p --output-dir o'}};
 assert.equal(onceGiven(launch,stateDir).state('model-selection'),'unknown');
 assert.equal(ruleGate(launch,{once:onceGiven(launch,stateDir),env:{}}).decision,'ask');
 const merge={...launch,tool_use_id:'call_merge',tool_input:{command:'gh pr merge 1 --merge --match-head-commit '+'a'.repeat(40)}};
 assert.equal(ruleGate(merge,{once:onceGiven(merge,stateDir),env:{}}),null);
 // A Host with a transcript keeps #2325: a prompt rule with no record of delivery is given again.
 const file=path.join(dir,'transcript.jsonl');fs.writeFileSync(file,'');
 const claude=n=>({hook_event_name:'UserPromptSubmit',session_id:'claude-once',cwd:dir,transcript_path:file,prompt:`mergeまで許可します ${n}`});
 assert.match(promptContext(claude(1),{stateDir,env:{}}),/許可の段階と範囲/);
 fs.appendFileSync(file,JSON.stringify({type:'assistant',timestamp:new Date(Date.now()+5000).toISOString(),message:{content:[{type:'text',text:'ok'}]}})+'\n');
 assert.match(promptContext(claude(2),{stateDir,env:{}}),/許可の段階と範囲/,'an unconfirmed prompt rule is given again where a transcript is read');
});
