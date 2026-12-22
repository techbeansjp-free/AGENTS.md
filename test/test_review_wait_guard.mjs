import {deliveredNotice} from './helpers/delivered-notice.mjs';
/** #2116: the independent-review subagent (Agent/Task, asc-independent-reviewer) is refused unless it runs in the foreground
 * on a request prepared by `host-session claude-subagent` (an absolute request.md whose sibling status.json says prepared). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {reviewWaitDecision,requestCandidates,toolDecision,preToolUse as rawPreToolUse,DECISIONS} from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {cpuTime} from './helpers/load-bounds.mjs';

function prepared(t,status={status:'prepared',request:'self'},write=true,sub=''){
 const dir=path.join(tempDir('asc-review-wait-'),sub);fs.mkdirSync(dir,{recursive:true});t.after(()=>fs.rmSync(sub?path.dirname(dir):dir,{recursive:true,force:true}));
 const request=path.join(dir,'request.md');
 fs.writeFileSync(request,'x');
 if(write)fs.writeFileSync(path.join(dir,'status.json'),JSON.stringify({...status,...(status.request==='self'?{request}:{})}));
 return request;
}
const preToolUse=deliveredNotice(rawPreToolUse);
const agent=(prompt,extra={},tool='Agent',type='asc-independent-reviewer')=>({session_id:'s',cwd:'/r',tool_name:tool,tool_input:{subagent_type:type,prompt,...extra}});
// The refusal is opt-in since #2186; these tests turn it on unless they pass their own env.
const decide=(input,env={ASC_REVIEW_WAIT:'1'})=>reviewWaitDecision(input,{env});

test('a reviewer not run in the foreground is refused, Agent and Task alike, with the same prompt kept',t=>{
 const req=prepared(t);
 for(const tool of ['Agent','Task']){
  for(const extra of [{},{run_in_background:true},{run_in_background:'false'}]){
   const d=decide(agent(`Read ${req}`,extra,tool));
   assert.equal(d?.decision,'deny',JSON.stringify(extra));assert(d.reason.includes('run_in_background: false'));
  }
 }
});

test('one refusal names both fixes when the reviewer is neither in the foreground nor prepared (#2116 remeasurement)',t=>{
 const both=decide(agent('Review the diff of this branch.'));
 assert.equal(both.decision,'deny');
 assert(both.reason.includes('run_in_background: false')&&both.reason.includes('host-session claude-subagent'),both.reason);
 assert(!both.reason.includes('同じ依頼文のまま'),'the unprepared prompt is not to be kept');
 for(const input of [agent('x',{},'Task'),agent('x',{run_in_background:true}),agent('x',{run_in_background:'false'}),agent(undefined)]){
  const d=decide(input);
  assert(d.reason.includes('run_in_background: false')&&d.reason.includes('host-session claude-subagent')&&d.reason.includes('host-session-details.md#claude-codeのサブエージェントで行う'),JSON.stringify(input.tool_input));
 }
 // The bounded preparation check also runs for a background launch.
 // #2427: the CPU time of this process, not the wall clock a loaded machine stretches (the bound is as before)
 const ms=cpuTime(()=>{
  assert.equal(decide(agent('(/'.repeat(30000)+'/request.md')).decision,'deny');
  assert.equal(decide(agent(' /a/request.md'.repeat(4000),{run_in_background:true})).decision,'deny');
 });
 assert(ms<2000,`took ${ms} ms of CPU`);
 const req=prepared(t),onlyBg=decide(agent(`Read ${req}`));
 assert(onlyBg.reason.includes('同じ依頼文のまま')&&!onlyBg.reason.includes('host-session claude-subagent'));
 const onlyPrep=decide(agent('x',{run_in_background:false}));
 assert(onlyPrep.reason.includes('host-session claude-subagent')&&!onlyPrep.reason.includes('同じ依頼文のまま'));
});

test('a reviewer without a prepared request.md is refused; one with it passes',t=>{
 const req=prepared(t),fg={run_in_background:false};
 assert.equal(decide(agent(`Read ${req} first`,fg)),null);
 assert.equal(decide(agent(`Read ${req} first`,fg,'Task')),null);
 const none=decide(agent('Review the diff of this branch.',fg));
 assert.equal(none.decision,'deny');assert(none.reason.includes('host-session claude-subagent')&&none.reason.includes('host-session-details.md#claude-codeのサブエージェントで行う')&&none.reason.includes('再確認では`--diff-base`の代わりに経路1と同じ`--previous-review'),none.reason);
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
 for(const tail of ['~','#1','+','$','@'])assert.equal(decide(agent(`Read ${req}${tail}`,fg)).decision,'deny',`request.md${tail} is another file`);
 const deep=prepared(t,undefined,true,'会社/部門/案件/開発/環境/資料/レビュー/今回/結果');
 assert.equal(decide(agent(deep,fg)),null,'a deep non-ASCII path alone');
 assert.equal(decide(agent(`次を読む：${deep}`,fg)),null,'after a Japanese word and a colon');
 assert.equal(decide(agent(`Read ${req}/more`,fg)).decision,'deny');
});

test('bounded work on a large or adversarial prompt (review L2): no decision past the limits, and fast',t=>{
 const req=prepared(t),fg={run_in_background:false};
 // #2427: the CPU time of this process, not the wall clock a loaded machine stretches (the bound is as before)
 const ms=cpuTime(()=>{
  assert.equal(decide(agent('(/'.repeat(500000)+'/request.md',fg)).decision,'deny');
  assert.equal(decide(agent(' /a/request.md'.repeat(50000),fg)).decision,'deny');
 });
 assert(ms<2000,`took ${ms} ms of CPU`);
 assert.equal(decide(agent('x'.repeat(70000)+req,fg)).decision,'deny','past the first 64 KiB');
 const dirStatus=path.dirname(prepared(t,undefined,false));
 fs.mkdirSync(path.join(dirStatus,'status.json'));
 assert.equal(decide(agent(`Read ${path.join(dirStatus,'request.md')}`,fg)).decision,'deny','status.json is a directory');
 // Within 64 KiB: the limits themselves are reached, and stay fast.
 const within=cpuTime(()=>{
  assert.equal(decide(agent('(/'.repeat(30000)+'/request.md',fg)).decision,'deny');
  assert.equal(decide(agent('/request.mdx '.repeat(5000),fg)).decision,'deny');
  assert.equal(decide(agent(' /a b/c d/e f/g h/i j/k l/m n/o p/q r/request.md'.repeat(1500),fg)).decision,'deny');
 });
 assert(within<2000,`took ${within} ms of CPU`);
});

test('the path a parent writes last passes after many earlier mentions; links and separators (re-review N1, N3, N4)',t=>{
 const req=prepared(t),fg={run_in_background:false};
 const examples=Array.from({length:20},(_,i)=>`/example${i}/request.md`).join(' ');
 assert.equal(decide(agent(`For example ${examples}. Now read ${req}`,fg)),null,'after 20 examples');
 assert.equal(decide(agent(`Read ${req}.Then report`,fg)).decision,'deny','request.md.Then is another name');
 assert.equal(decide(agent(`Read ${req}. Then report`,fg)),null);
 // The same file through a linked directory (realpath), and a status.json that is a link, which is not read.
 const linkRoot=path.dirname(prepared(t,{status:'none'},false));
 fs.symlinkSync(path.dirname(req),path.join(linkRoot,'linked'));
 assert.equal(decide(agent(`Read ${path.join(linkRoot,'linked','request.md')}`,fg)),null,'linked directory');
 const linkedStatus=path.dirname(prepared(t,undefined,false));
 fs.symlinkSync(path.join(path.dirname(req),'status.json'),path.join(linkedStatus,'status.json'));
 assert.equal(decide(agent(`Read ${path.join(linkedStatus,'request.md')}`,fg)).decision,'deny','status.json as a link');
 // A non-ASCII directory name.
 const jp=prepared(t,undefined,true,'レビュー 結果');
 assert.equal(decide(agent(`「${jp}」を読む`,fg)),null);
 // Windows forms are found with their drive letter, in either separator, as written.
 assert(requestCandidates('Read C:\\Users\\Jane Doe\\out\\request.md.').includes('C:\\Users\\Jane Doe\\out\\request.md'));
 assert(requestCandidates('"C:/Users/x/out/request.md"').includes('C:/Users/x/out/request.md'));
 assert(!requestCandidates('C:/Users/x/out/request.md').includes('/Users/x/out/request.md'),'not without its drive letter');
});

test('other subagent types, other tools, the switch and broken input give no decision',()=>{
 assert.equal(decide(agent('x',{},'Agent','Explore')),null);
 assert.equal(decide(agent('x',{},'Bash')),null);
 assert.equal(decide({tool_name:'Agent'}),null);assert.equal(decide(null),null);
 for(const v of ['0','off','false','no'])assert.equal(decide(agent('x'),{ASC_REVIEW_WAIT:v}),null,v);
 assert.equal(decide(agent('x'),{ASC_REVIEW_WAIT:'1'}).decision,'deny');
});

test('hook: the decision reaches the output through toolDecision and preToolUse',()=>{
 assert(DECISIONS.includes(reviewWaitDecision));
 const input=agent('x');
 assert.equal(toolDecision(input,{env:{ASC_REVIEW_WAIT:'1'}}).decision,'deny');
 const out=JSON.parse(preToolUse(input,{decision:{env:{ASC_REVIEW_WAIT:'1'}}}));
 assert.equal(out.hookSpecificOutput.permissionDecision,'deny');assert(out.hookSpecificOutput.permissionDecisionReason.includes('run_in_background: false'));
 assert.match(out.hookSpecificOutput.permissionDecisionReason,/設定を変えずに、利用者へ`ASC_REVIEW_WAIT`を`0`にするか未設定にするよう伝え/);
 // #2179: each session's first launch may carry the model-selection rule (advisory); never a decision for other subagent types.
 const d=tempDir('asc-review-wait-');try{assert.doesNotMatch(preToolUse(agent('x',{},'Agent','Explore'),{stateDir:d}),/permissionDecision|証拠にしない/);}finally{fs.rmSync(d,{recursive:true,force:true});}
});

test('#2186: by default the reviewer launch is never refused (interactive sessions cannot set run_in_background)',()=>{
 for(const input of [{tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'review this'}},{tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'x',run_in_background:true}},{tool_name:'Task',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'x',run_in_background:false}}])
  assert.equal(reviewWaitDecision(input,{env:{}}),null);
 for(const v of ['1','on','true','yes'])assert.equal(reviewWaitDecision({tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'x'}},{env:{ASC_REVIEW_WAIT:v}})?.decision,'deny',v);
});

// #2179: the first launch of a session also carries the model-selection rule (src/merge-guard.mjs modelGuidance); this
// test is about the reviewer note alone, so that rule is cut off.
const MODEL_RULE=/\n*ASCの規則（skills\/asc\/references\/coordination\.md#サブエージェントのモデル選択[\s\S]*$/;
const noteOnly=s=>{if(!s)return '';const o=JSON.parse(s).hookSpecificOutput;const c=(o.additionalContext??'').replace(MODEL_RULE,'');return c||o.permissionDecision?JSON.stringify({hookSpecificOutput:{...o,additionalContext:c||undefined}}):'';};
test('#2186: by default an unprepared reviewer launch gets a short note once (no decision); a prepared one gets none',t=>{
 const dir=tempDir('asc-review-note-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const o={stateDir:path.join(dir,'state'),decision:{env:{}}};
 const out=JSON.parse(noteOnly(preToolUse(agent('このbranchの差分をレビューして'),o))).hookSpecificOutput;
 assert.equal(out.permissionDecision,undefined);
 assert.match(out.additionalContext,/証拠にしない.*host-session claude-subagent .*--complete <directory> --agent-id <agentId>/s);
 assert.ok(Buffer.byteLength(out.additionalContext)<1024,'short');
 assert.equal(noteOnly(preToolUse(agent('again'),o)),'','once per session');
 assert.notEqual(noteOnly(preToolUse({...agent('in a subagent'),agent_id:'a1'},o)),'','a subagent gets it once itself');
 assert.equal(noteOnly(preToolUse(agent(`Read ${prepared(t)}`,{run_in_background:true}),{...o,stateDir:path.join(dir,'state2')})),'','prepared: nothing');
 assert.equal(noteOnly(preToolUse(agent('x',{},'Agent','general-purpose'),{...o,stateDir:path.join(dir,'state3')})),'','other subagents: nothing');
 // Turned on, the refusal stays the decision alone.
 const on=JSON.parse(noteOnly(preToolUse(agent('x'),{stateDir:path.join(dir,'state4'),decision:{env:{ASC_REVIEW_WAIT:'1'}}}))).hookSpecificOutput;
 assert.equal(on.permissionDecision,'deny');assert.equal(on.additionalContext,undefined);
});
