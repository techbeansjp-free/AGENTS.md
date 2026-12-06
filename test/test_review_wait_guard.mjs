/** #2116: the independent-review subagent (Agent/Task, asc-independent-reviewer) is refused unless it runs in the foreground
 * on a request prepared by `host-session claude-subagent` (an absolute request.md whose sibling status.json says prepared). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {reviewWaitDecision,toolDecision,preToolUse,DECISIONS} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

function prepared(t,status={status:'prepared',request:'self'},write=true,sub=''){
 const dir=path.join(tempDir('asc-review-wait-'),sub);fs.mkdirSync(dir,{recursive:true});t.after(()=>fs.rmSync(sub?path.dirname(dir):dir,{recursive:true,force:true}));
 const request=path.join(dir,'request.md');
 fs.writeFileSync(request,'x');
 if(write)fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify({...status,...(status.request==='self'?{request}:{})}));
 return request;
}
const agent=(prompt,extra={},tool='Agent',type='asc-independent-reviewer')=>({session_id:'s',cwd:'/r',tool_name:tool,tool_input:{subagent_type:type,prompt,...extra}});
const decide=(input,env={})=>reviewWaitDecision(input,{env});

test('a reviewer not run in the foreground is refused, Agent and Task alike, with the same prompt kept',t=>{
 const req=prepared(t);
 for(const tool of ['Agent','Task']){
  for(const extra of [{},{run_in_background:true},{run_in_background:'false'}]){
   const d=decide(agent(`Read ${req}`,extra,tool));
   assert.equal(d?.decision,'deny',JSON.stringify(extra));assert(d.reason.includes('run_in_background: false'));
  }
 }
});

test('a reviewer without a prepared request.md is refused; one with it passes',t=>{
 const req=prepared(t),fg={run_in_background:false};
 assert.equal(decide(agent(`Read ${req} first`,fg)),null);
 assert.equal(decide(agent(`Read ${req} first`,fg,'Task')),null);
 const none=decide(agent('Review the diff of this branch.',fg));
 assert.equal(none.decision,'deny');assert(none.reason.includes('host-session claude-subagent')&&none.reason.includes('host-session-details.md#claude-codeのサブエージェントで行う'));
 assert.equal(decide(agent('Read relative/request.md',fg)).decision,'deny');
 assert.equal(decide(agent(`Read ${req}.bak`,fg)).decision,'deny');
 assert.equal(decide(agent(`Read ${prepared(t,{status:'completed',request:'self'})}`,fg)).decision,'deny','not prepared');
 assert.equal(decide(agent(`Read ${prepared(t,{status:'prepared'})}`,fg)).decision,'deny','no recorded request');
 assert.equal(decide(agent(`Read ${prepared(t,{status:'prepared'},false)}`,fg)).decision,'deny','no status.json');
 assert.equal(decide(agent(`Read ${prepared(t,{status:'prepared',request:'/elsewhere/request.md'})}`,fg)).decision,'deny','recorded request differs');
 assert.equal(decide(agent(`Read ${prepared(t,{status:'prepared',request:'self'})}`,fg)),null,'recorded request matches');
 assert.equal(decide(agent(undefined,fg)).decision,'deny');
});

test('a prepared request.md passes in the forms a parent writes it (review M1: sentence end, markdown, spaces, quotes, several paths)',t=>{
 const req=prepared(t),fg={run_in_background:false},spaced=prepared(t,undefined,true,'Jane Doe/out');
 for(const prompt of [`Read and follow ${req}.`,`**${req}**`,`Read ${req}, then report.`,`"${req}"`,`(${req})`,`Read ${spaced}.`,`Read '${spaced}'`,`Earlier /x/request.md failed; now read ${req}`,`${req}`,`Read:\n${spaced}\nthen report`]){
  assert.equal(decide(agent(prompt,fg)),null,prompt);
 }
 assert.equal(decide(agent(`Read ${req}x`,fg)).decision,'deny');
 assert.equal(decide(agent(`Read ${req}/more`,fg)).decision,'deny');
});

test('bounded work on a large or adversarial prompt (review L2): no decision past the limits, and fast',t=>{
 const req=prepared(t),fg={run_in_background:false};
 const started=Date.now();
 assert.equal(decide(agent('(/'.repeat(500000)+'/request.md',fg)).decision,'deny');
 assert.equal(decide(agent(' /a/request.md'.repeat(50000),fg)).decision,'deny');
 assert(Date.now()-started<2000,`took ${Date.now()-started} ms`);
 assert.equal(decide(agent('x'.repeat(70000)+req,fg)).decision,'deny','past the first 64 KiB');
 const fifoDir=path.dirname(prepared(t,undefined,false));
 fs.mkdirSync(path.join(fifoDir,'status.json'));
 assert.equal(decide(agent(`Read ${path.join(fifoDir,'request.md')}`,fg)).decision,'deny','status.json not a regular file');
});

test('other subagent types, other tools, the switch and broken input give no decision',t=>{
 assert.equal(decide(agent('x',{},'Agent','Explore')),null);
 assert.equal(decide(agent('x',{},'Bash')),null);
 assert.equal(decide({tool_name:'Agent'}),null);assert.equal(decide(null),null);
 for(const v of ['0','off','false','no'])assert.equal(decide(agent('x'),{ASC_REVIEW_WAIT:v}),null,v);
 assert.equal(decide(agent('x'),{ASC_REVIEW_WAIT:'1'}).decision,'deny');
});

test('hook: the decision reaches the output through toolDecision and preToolUse',()=>{
 assert(DECISIONS.includes(reviewWaitDecision));
 const input=agent('x');
 assert.equal(toolDecision(input,{env:{}}).decision,'deny');
 const out=JSON.parse(preToolUse(input));
 assert.equal(out.hookSpecificOutput.permissionDecision,'deny');assert(out.hookSpecificOutput.permissionDecisionReason.includes('run_in_background: false'));
 assert.equal(preToolUse(agent('x',{},'Agent','Explore')),'');
});
