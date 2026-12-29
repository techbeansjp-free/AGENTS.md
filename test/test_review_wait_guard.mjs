import {deliveredNotice} from './helpers/delivered-notice.mjs';
/** #2116: the independent-review subagent (Agent/Task, asc-independent-reviewer) is recognised by a request prepared by
 * `host-session claude-subagent` (an absolute request.md whose sibling status.json says prepared). #2716: the refusal of
 * a background or unprepared launch is gone (it was off by default); the recognition stays: an unprepared launch gets a
 * note, and the model-selection gate does not stop the model host-session chose for a prepared one. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {preparedRequest,requestCandidates,preToolUse as rawPreToolUse} from '../src/edit-context.mjs';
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
// Whether the prompt names a prepared request (recognised: null; not recognised: {decision:'deny'}, the old refusal's
// shape kept so the cases read as before #2716). Nothing is refused now: this only checks the recognition.
const decide=input=>preparedRequest(input?.tool_input?.prompt)?null:{decision:'deny'};



test('a request.md that is not prepared is not recognised; a prepared one is',t=>{
 const req=prepared(t),fg={run_in_background:false};
 assert.equal(decide(agent(`Read ${req} first`,fg)),null);
 assert.equal(decide(agent(`Read ${req} first`,fg,'Task')),null);
 const none=decide(agent('Review the diff of this branch.',fg));
 assert.equal(none.decision,'deny');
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




// #2179: the first launch of a session also carries the model-selection rule (src/merge-guard.mjs modelGuidance); this
// test is about the reviewer note alone, so that rule is cut off.
const MODEL_RULE=/\n*ASCの規則（skills\/asc\/references\/coordination\.md#サブエージェントのモデル選択[\s\S]*$/;
const noteOnly=s=>{if(!s)return '';const o=JSON.parse(s).hookSpecificOutput;const c=(o.additionalContext??'').replace(MODEL_RULE,'');return c||o.permissionDecision?JSON.stringify({hookSpecificOutput:{...o,additionalContext:c||undefined}}):'';};
test('an unprepared reviewer launch gets a short note once (no decision); a prepared one gets none',t=>{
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
 // ASC_REVIEW_WAIT=1 no longer refuses: the note comes as without it.
 const on=JSON.parse(noteOnly(preToolUse(agent('x'),{stateDir:path.join(dir,'state4'),decision:{env:{ASC_REVIEW_WAIT:'1'}}}))).hookSpecificOutput;
 assert.equal(on.permissionDecision,undefined);assert.match(on.additionalContext,/証拠にしない/);
});
