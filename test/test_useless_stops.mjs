/** #2716: the stops that guard nothing are gone; the stops that guard a merge, an irreversible delete or a production change
 * stay. Removed: the refusal of the first `gh pr merge` that only gave the merge rule (merge-check gives it, and a merge
 * cannot run without a passed merge-check), the off-by-default refusals of an unnamed separate session and of a reviewer
 * subagent (ASC_SESSION_NAMING_DENY, ASC_REVIEW_WAIT), the ask for a tool no decision reads when its identifiers or its
 * shape are broken, and the block of a Stop (a message instead; ASC_STOP_BLOCK=1 brings the block back). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {preToolUse,toolDecision,runEditContextHook,DECISIONS} from '../src/edit-context.mjs';
import {ruleGate,gatedRules} from '../src/merge-guard.mjs';
import {actionRules} from '../src/action-rules.mjs';
import {RULES} from '../src/rule-delivery.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {runDelegationStopHook} from '../src/delegation-stop.mjs';
import * as external from '../src/external-change-guard.mjs';
import * as edit from '../src/edit-context.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {passedEvidence} from './helpers/merge-evidence.mjs';
import {mergeEvidenceDecision,EVIDENCE_TTL_MS} from '../src/merge-evidence.mjs';
import {spawnSync} from 'node:child_process';

const root=fileURLToPath(new URL('..',import.meta.url));
const H='0123456789abcdef0123456789abcdef01234567';
const EVIDENCE=passedEvidence([[12,H]]);
const blocks=id=>RULES[id].blocks().map(b=>guidanceOf(b).text);
const bash=(command,sid='s1',extra={})=>({session_id:sid,tool_use_id:`t-${sid}`,cwd:'/w',tool_name:'Bash',tool_input:{command},...extra});
const state=t=>{const d=tempDir('asc-useless-stops-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return {stateDir:path.join(d,'state'),decision:{env:{},evidenceDir:EVIDENCE}};};
const hook=s=>s?JSON.parse(s).hookSpecificOutput:{};

test('a first bound gh pr merge with a passed merge-check runs: no refusal only to give the merge rule',t=>{
 const merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.deepEqual(gatedRules(bash(merge)),[]);
 assert.equal(ruleGate(bash(merge),{once:Object.assign(()=>true,{given:()=>false}),env:{}}),null);
 const first=hook(preToolUse(bash(merge,'m1'),state(t)));
 assert.equal(first.permissionDecision,undefined,first.permissionDecisionReason);
 // the merge sections still come with the call
 assert.match(first.additionalContext,/許可されたmergeの実行/);
});

test('the merge rule still arrives before a merge: merge-check prints it, and the first gh pr command gets it',t=>{
 const printed=actionRules('merge',root);
 for(const b of blocks('merge-grant'))assert(printed.includes(b),b.slice(0,30));
 const view=hook(preToolUse(bash('gh pr view 12','v1'),state(t)));
 assert.equal(view.permissionDecision,undefined);
 assert(view.additionalContext.includes(blocks('merge-grant')[0]));
});

// 本番の変更・取り消せない削除の確認が残ることの試験
test('the merge HEAD binding, the merge-check evidence, the --admin ask, delete refusals and production asks remain',t=>{
 const o=state(t);
 assert.equal(hook(preToolUse(bash('gh pr merge 12 --merge','b1'),o)).permissionDecision,'deny','merge.head');
 assert.equal(hook(preToolUse(bash(`gh pr merge 13 --merge --match-head-commit ${H}`,'b2'),o)).permissionDecision,'deny','merge.evidence: no passed merge-check for this PR');
 assert.equal(hook(preToolUse(bash(`gh pr merge 12 --merge --admin --match-head-commit ${H}`,'b3'),o)).permissionDecision,'ask','--admin');
 assert.equal(toolDecision(bash('rm -rf /'))?.decision,'deny','root delete');
 assert.equal(toolDecision(bash('rm -rf ~'))?.decision,'deny','home delete');
 for(const c of ['terraform apply','kubectl apply -f k8s/','gh release create v1'])assert.equal(toolDecision(bash(c))?.decision,'ask',c);
});

test('the model-selection gate stays: a first model-naming launch is refused once',t=>{
 const agent={session_id:'a1',tool_use_id:'ta1',cwd:'/w',tool_name:'Agent',tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose',model:'opus'}};
 assert.deepEqual(gatedRules(agent),['model-selection']);
 assert.equal(hook(preToolUse(agent,state(t))).permissionDecision,'deny');
});

test('ASC_SESSION_NAMING_DENY and ASC_REVIEW_WAIT no longer stop anything; the decisions are gone',()=>{
 assert.equal(external.sessionNamingDecision,undefined);
 assert.equal(edit.reviewWaitDecision,undefined);
 assert.equal(DECISIONS.length,8);
 const env={ASC_SESSION_NAMING_DENY:'1',ASC_REVIEW_WAIT:'1'};
 assert.equal(toolDecision(bash('claude -p "review this"'),{env}),null);
 assert.equal(toolDecision(bash('codex exec "review this"'),{env}),null);
 for(const run_in_background of [true,false,undefined])
  assert.equal(toolDecision({session_id:'s',tool_name:'Agent',tool_input:{subagent_type:'asc-independent-reviewer',prompt:'review',run_in_background}},{env}),null);
});

test('a tool no decision reads passes with broken identifiers or shape; Bash, Monitor, Agent and Task still ask, and so does an unreadable tool name',()=>{
 for(const tool of ['Read','Grep','mcp__x__y','WebFetch','TodoWrite']){
  assert.equal(toolDecision({session_id:'s',agent_id:'bad id!',tool_name:tool,tool_input:{}}),null,`${tool} agent_id`);
  assert.equal(toolDecision({session_id:'s',tool_name:tool,cwd:42,tool_input:{prompt:{}}}),null,`${tool} shape`);
 }
 for(const input of [{session_id:'s',agent_id:'bad id!',tool_name:'Bash',tool_input:{command:'ls'}},{session_id:'s',tool_name:'Bash',tool_input:null},{session_id:'s',agent_id:'bad id!',tool_name:'Monitor',tool_input:{command:'tail -f x'}},{session_id:'s',agent_id:'bad id!',tool_name:'Agent',tool_input:{prompt:'x'}},{session_id:'s',tool_name:'Task',tool_input:{prompt:{}}},{session_id:'s',tool_input:{}},{session_id:'s',tool_name:42},null])
  assert.equal(toolDecision(input)?.decision,'ask',JSON.stringify(input));
});

test('an input over the limit passes for a tool nothing judges (from its top-level header); Bash, Monitor, Agent and Task still ask',async()=>{
 const run=async tool=>{
  let out='';const stream=new PassThrough(),done=runEditContextHook(stream,{},{write:c=>{out+=c;}});
  stream.end(`{"session_id":"s","tool_name":"${tool}","tool_input":{"x":"${'a'.repeat(1.5*1024*1024)}"}}`);
  await done;return out;
 };
 for(const tool of ['Read','mcp__x__y','Write'])assert.equal(await run(tool),'',tool);
 for(const tool of ['Bash','Monitor','Agent','Task'])assert.match(await run(tool),/"permissionDecision":"ask"/,tool);
});

test('a Stop with a reason ends with a message for the person, not a block; ASC_STOP_BLOCK=1 brings the block back',async t=>{
 const d=tempDir('asc-stop-message-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const run=async(env,sid,extra={})=>{
  let out='';const stream=new PassThrough();
  const done=runDelegationStopHook(stream,{write:s=>{out+=s;},env,stateDir:d,reviewStop:()=>({reason:'ASC: 未レビューのcommitがある',marks:[`review-${Buffer.from(sid).toString('hex').padEnd(16,'0')}`]}),filingStop:()=>null});
  stream.end(JSON.stringify({session_id:sid,cwd:d,stop_hook_active:false,last_assistant_message:'done',...extra}));
  await done;return out?JSON.parse(out):null;
 };
 const message=await run({},'stop1');
 assert.equal(message.decision,undefined);assert.equal(message.reason,undefined);
 assert.match(message.systemMessage,/未レビューのcommit/);
 assert.equal(await run({},'stop1'),null,'once per session and condition');
 const blocked=await run({ASC_STOP_BLOCK:'1'},'stop2');
 assert.equal(blocked.decision,'block');assert.match(blocked.reason,/未レビューのcommit/);
 // Codex shows no Stop systemMessage in codex exec (docs/evidence/2716-useless-stops): there the default is the block,
 // and ASC_STOP_BLOCK=0 chooses the message
 const codex=await run({},'stop3',{asc_host:'codex'});
 assert.equal(codex.decision,'block');assert.match(codex.reason,/未レビューのcommit/);
 const codexMessage=await run({ASC_STOP_BLOCK:'0'},'stop4',{asc_host:'codex'});
 assert.equal(codexMessage.decision,undefined);assert.match(codexMessage.systemMessage,/未レビューのcommit/);
});

test('the Codex wrapper gives delegation-stop the input with asc_host, so the Codex default applies',async()=>{
 const {runCodexHook}=await import('../src/codex-hook.mjs');
 let given=null;
 const spawn=(args,o)=>{given=JSON.parse(o.input);return {status:0,stdout:''};};
 const stream=new PassThrough();
 const done=runCodexHook('delegation-stop',stream,()=>{},{spawn,env:{}});
 stream.end(JSON.stringify({hook_event_name:'Stop',session_id:'s',turn_id:'t',cwd:'/w',stop_hook_active:false,last_assistant_message:'起票するかどうかは決めていない'}));
 await done;
 assert.equal(given?.asc_host,'codex');
});

test('a Codex Stop input at the wrapper limit still reaches delegation-stop with asc_host added (CodeRabbit on src/codex-hook.mjs)',async t=>{
 const {runCodexHook}=await import('../src/codex-hook.mjs');
 const d=tempDir('asc-stop-limit-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
 const base={hook_event_name:'Stop',session_id:'big',turn_id:'t',cwd:d,stop_hook_active:false,last_assistant_message:''};
 base.last_assistant_message=' 起票するかどうかは決めていない';
 base.last_assistant_message='x'.repeat(1024*1024-Buffer.byteLength(JSON.stringify(base)))+base.last_assistant_message;
 const text=JSON.stringify(base);assert.equal(Buffer.byteLength(text),1024*1024,'exactly the wrapper limit');
 let forwarded=null;
 const done=runCodexHook('delegation-stop',(()=>{const s=new PassThrough();s.end(text);return s;})(),()=>{},{spawn:(args,o)=>{forwarded=o.input;return {status:0,stdout:''};},env:{}});
 await done;
 assert.ok(forwarded&&Buffer.byteLength(forwarded)>1024*1024,'the wrapper adds asc_host past 1 MiB');
 let out='';const stream=new PassThrough();
 const read=runDelegationStopHook(stream,{write:s=>{out+=s;},env:{},stateDir:d,reviewStop:()=>({reason:'ASC: 未レビューのcommitがある',marks:['review-6269670000000000']}),filingStop:()=>null});
 stream.end(forwarded);await read;
 assert.equal(JSON.parse(out).decision,'block','the Codex default reaches the forwarded input');
});

// #2716 (CodeRabbit on src/merge-guard.mjs, accepted as a limit by the coordinator after Fable and astra): a merge-check
// pass is bound to the repository, PR and HEAD, not to a session. Another session's pass is used as it is; what still
// holds is the HEAD, the expiry and the grant and revocation that merge-check itself checks.
test('another session reuses a merge-check pass: the first merge of session B runs (a stated limit), with the rule as context',t=>{
 const merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 const o=state(t);
 // session A ran merge-check (the pass in EVIDENCE); session B has been shown no rule at all
 for(const sid of ['session-a','session-b']){
  const out=hook(preToolUse(bash(merge,sid),o));
  assert.equal(out.permissionDecision,undefined,`${sid}: ${out.permissionDecisionReason}`);
  assert.match(out.additionalContext??'',/許可されたmergeの実行/,sid);
 }
 assert.equal(mergeEvidenceDecision(bash(merge,'session-b'),{env:{},evidenceDir:EVIDENCE}),null);
});

test('an expired pass, or a pass of another HEAD, is still refused for every session',()=>{
 const other='f'.repeat(40);
 const late=mergeEvidenceDecision(bash(`gh pr merge 12 --merge --match-head-commit ${H}`,'session-b'),{env:{},evidenceDir:EVIDENCE,now:Date.now()+EVIDENCE_TTL_MS+60000});
 assert.equal(late?.decision,'deny');assert.match(late.reason,/期限/);
 const moved=mergeEvidenceDecision(bash(`gh pr merge 12 --merge --match-head-commit ${other}`,'session-b'),{env:{},evidenceDir:EVIDENCE});
 assert.equal(moved?.decision,'deny');
 assert.equal(toolDecision(bash(`gh pr merge 12 --merge --match-head-commit ${other}`,'session-b'),{env:{},evidenceDir:EVIDENCE})?.decision,'deny');
});

test('the grant and revocation requirements are unchanged: merge-check reads them, and its rule says each session checks its own grant',()=>{
 const help=spawnSync(process.execPath,[path.join(root,'bin/asc-v05.mjs'),'merge-check','--help'],{encoding:'utf8'});
 assert.equal(help.status,0);
 assert.match(help.stdout,/--grant-at/);assert.match(help.stdout,/--revocation-repo/);assert.match(help.stdout,/asc-merge-grant-revoked/);
 const rule=actionRules('merge');
 assert.match(rule,/許可の段階と範囲/);assert.match(rule,/取消し/);assert.match(rule,/推定せず|推定しない/);
 const usage=fs.readFileSync(path.join(root,'v05/USAGE.md'),'utf8');
 assert.match(usage,/mergeするsessionは、それぞれ自分で許可/);
});
