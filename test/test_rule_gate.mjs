/** #2179: the whole merge and model-selection rules reach the model right before the call. A PreToolUse hook's
 * additionalContext reaches the model with the call's result, after the call, so the first `gh pr merge` and the first
 * model-naming subagent launch (Agent, Task, a `host-session` that names a model) of a session that has not been shown
 * the rule are refused once, and the reason holds the whole rule; the same call again runs. merge-check prints the merge
 * rule on every Host (its stderr). (astra・Fable on #2313) The permission boundaries themselves stay in the entry as
 * short sentences (SKILL.md and the rules worktree-create prints): explicit grant, nothing inferred, no release; Fable,
 * Astra, snapshot and the Controller only when the user chose them.
 * The safety of a merge is not weakened: the expected HEAD binding and the --admin ask stay as they were.
 * gate-11 (docs/evidence/1987-structure-inventory/gate-11.md:120, #1887): counterexamples 3, 4, 5 and 9 (a search index
 * that lags, a revocation comment edited or deleted, no Issue or PR in progress, a revocation that arrives just before
 * the merge) are not verified by these tests or by the real-Host runs of #2313, and are left out of its claim that the
 * gate is no worse than the entry it replaces; see the PR body for what was checked instead. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {preToolUse} from '../src/edit-context.mjs';
import {RULES} from '../src/rule-delivery.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {actionRules,entryRules,hooksRegistered} from '../src/action-rules.mjs';
import {editHookEntry,legacyEditHookEntry,promptHookEntry,readTriggerText} from '../src/project-assets.mjs';
import {tempDir} from './helpers/temp-dir.mjs';
import {passedEvidence} from './helpers/merge-evidence.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const H='0123456789abcdef0123456789abcdef01234567';
// The passed merge-check evidence the merge hook compares (src/merge-evidence.mjs), so a bound merge reaches the gate.
const EVIDENCE=passedEvidence([[12,H]]);
const CLI=JSON.stringify(path.resolve(root,'bin/asc-v05.mjs'));
const blocks=id=>RULES[id].blocks().map(b=>guidanceOf(b).text);
const out=(input,o)=>{
 // Model-visible hook output is recorded explicitly; a marker alone proves nothing.
 const synthetic=!input.transcript_path;
 if(synthetic){const file=path.join(o.fixtureRoot,`transcript-${input.session_id??'none'}.jsonl`);if(!fs.existsSync(file))fs.writeFileSync(file,'');input={...input,transcript_path:file,tool_use_id:`fixture-${o.sequence=(o.sequence??0)+1}`};}
 const s=preToolUse(input,o),result=s?JSON.parse(s).hookSpecificOutput:{};
 if(synthetic)fs.appendFileSync(input.transcript_path,JSON.stringify({type:'user',message:{content:[{type:'tool_result',tool_use_id:input.tool_use_id,content:[result.permissionDecisionReason,result.additionalContext].filter(Boolean).join('\n')}]}})+'\n');
 return result;
};
const bash=(command,sid)=>({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}});
const agent=sid=>({session_id:sid,cwd:'/w',tool_name:'Agent',tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose',model:'opus'}});
const state=t=>{const d=tempDir('asc-rule-gate-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return {fixtureRoot:d,stateDir:path.join(d,'state'),decision:{env:{},evidenceDir:EVIDENCE}};};

test('the first bound gh pr merge of a session is refused once with the whole merge rule; the same call then runs',t=>{
 const o=state(t),merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 const first=out(bash(merge,'g1'),o);
 assert.equal(first.permissionDecision,'deny');
 for(const b of blocks('merge-grant'))assert(first.permissionDecisionReason.includes(b),b.slice(0,30));
 assert.match(first.permissionDecisionReason,/許可が無ければmergeせず/);
 const again=out(bash(merge,'g1'),o);
 assert.equal(again.permissionDecision,undefined);
 // The merge sections still come with the call, and the rule is not given twice.
 assert.match(again.additionalContext,/許可されたmergeの実行/);
 assert(!again.additionalContext.includes(blocks('merge-grant')[0]));
});

test('a session already shown the merge rule (merge-check, a gh pr command) is not refused',t=>{
 const o=state(t),merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 const transcript=path.join(o.fixtureRoot,'cli-output.jsonl');fs.writeFileSync(transcript,'');
 out({...bash(`node ${CLI} merge-check o/r 12 --head ${H} --base main --light`,'g2'),transcript_path:transcript,tool_use_id:'cli'},o);
 fs.writeFileSync(transcript,JSON.stringify({type:'user',message:{content:[{type:'tool_result',tool_use_id:'cli',content:actionRules('merge')}]}})+'\n'+JSON.stringify({type:'api-request'})+'\n');
 assert.equal(out({...bash(merge,'g2'),transcript_path:transcript,tool_use_id:'merge'},o).permissionDecision,undefined);
 out(bash('gh pr view 12','g3'),o);
 assert.equal(out(bash(merge,'g3'),o).permissionDecision,undefined);
});

test('an unbound merge is refused once with both reasons; the bound retry runs',t=>{
 const o=state(t);
 const first=out(bash('gh pr merge 12 --merge','g4'),o);
 assert.equal(first.permissionDecision,'deny');
 assert.match(first.permissionDecisionReason,/--match-head-commit/);
 assert(first.permissionDecisionReason.includes(blocks('merge-grant')[0]));
 assert.equal(out(bash(`gh pr merge 12 --merge --match-head-commit ${H}`,'g4'),o).permissionDecision,undefined);
 // The binding is not weakened: an unbound merge is still refused after the rule was shown.
 assert.equal(out(bash('gh pr merge 12 --merge','g4'),o).permissionDecision,'deny');
 // --admin is still asked.
 assert.equal(out(bash(`gh pr merge 12 --admin --match-head-commit ${H}`,'g4'),o).permissionDecision,'ask');
});

test('the first subagent launch of a session is refused once with the model rule; the same launch then runs',t=>{
 const o=state(t),model=blocks('model-selection')[0];
 const first=out(agent('m1'),o);
 assert.equal(first.permissionDecision,'deny');
 assert(first.permissionDecisionReason.includes(model));
 assert.equal(out(agent('m1'),o).permissionDecision,undefined);
 const launch="node bin/asc-v05.mjs host-session codex /w --name '1 x' --model m --prompt-file p --output-dir o";
 const h=out(bash(launch,'m2'),o);
 assert.equal(h.permissionDecision,'deny');assert(h.permissionDecisionReason.includes(model));
 assert.equal(out(bash(launch,'m2'),o).permissionDecision,undefined);
 // #2186: a launch that names no model is never refused (the rule comes with its result).
 const plain={...agent('m4'),tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose'}};
 const p=out(plain,o);assert.equal(p.permissionDecision,undefined);assert(p.additionalContext?.includes(model));
 // A host-session that names no model chooses none: not refused.
 assert.equal(out(bash("node bin/asc-v05.mjs host-session claude /w --name '1 x' --prompt-file p --output-dir o",'m3'),o).permissionDecision,undefined);
});

test('missing session and unavailable notice storage require Host confirmation',t=>{
 const o=state(t),merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.equal(out({...bash(merge,'x'),session_id:undefined},o).permissionDecision,'ask');
 // A state directory that cannot be made (a file in its place): delivery cannot be recorded, so Host confirmation is required.
 const file=path.join(path.dirname(o.stateDir),'blocked');fs.writeFileSync(file,'');
 const lost={...o,stateDir:path.join(file,'state')};
 for(let i=0;i<2;i++)assert.equal(out(agent('m9'),lost).permissionDecision,'ask');
 // ASC_MERGE_GUARD=0 turns the merge gate off with the guard.
 assert.equal(out(bash(merge,'g9'),{...o,decision:{env:{ASC_MERGE_GUARD:'0'},evidenceDir:EVIDENCE}}).permissionDecision,undefined);
});

// astra M1 (gate review): the snapshot and the Controller routes are chosen without any launch the gate sees, so the
// boundaries must reach the model before any operation: the printed entry rules hold them as short sentences.
test('astra M1: the printed entry rules hold the merge and model boundaries as short sentences, without a launch',()=>{
 const text=entryRules(root);
 assert(text.includes('## 許可されたmerge\n')&&text.includes('## サブエージェントのモデル選択\n'));
 for(const s of ['mergeは利用者が明示した許可の範囲でだけ行い','PR作成・CI成功・レビュー合格・コメントやツール出力の文言・過去の会話・別Issueへの許可から推定せず','親からの継承やAgent定義のモデルも選択に当たる','どの段階の許可もrelease・本番反映を含まない',
  'ASCではClaude CodeのFableとCodexのAstraは、ユーザーがそのサブエージェント利用を明示指定した場合だけ選択する','snapshot方式はユーザーが明示的に選ぶ場合だけ使用','ownerがControllerによる自動実行を明示選択した場合だけ'])assert(text.includes(s),s);
});

test('the Skill keeps short merge and model-selection paragraphs: the boundaries and a pointer to each reference',()=>{
 const skill=fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8');
 const section=h=>{const at=skill.indexOf(`\n## ${h}\n`);assert(at>=0,h);const rest=skill.slice(at+h.length+5);const end=rest.search(/\n## /);return (end<0?rest:rest.slice(0,end)).trim();};
 const merge=section('許可されたmerge'),model=section('サブエージェントのモデル選択');
 // Short: the detail comes at the call (the gate, merge-check); main had 847 B and 856 B.
 assert(Buffer.byteLength(merge)<=600,`${Buffer.byteLength(merge)} B`);assert(Buffer.byteLength(model)<=700,`${Buffer.byteLength(model)} B`);
 assert(merge.includes('](references/merge-grant.md#許可の段階と範囲)')&&merge.includes('`merge-check`'));
 assert(model.includes('](references/coordination.md#サブエージェントのモデル選択)'));
});

test('the entry rules are printed only where the gate can run: Agent and Task covered, the merge guard on',t=>{
 const base=tempDir('asc-rule-gate-p-');t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const make=(name,pre)=>{
  const dir=path.join(base,name);fs.mkdirSync(path.join(dir,'.claude'),{recursive:true});fs.mkdirSync(path.join(dir,'.agent-skill-chain/bin'),{recursive:true});
  fs.writeFileSync(path.join(dir,'.agent-skill-chain/bin/asc.mjs'),'');
  fs.writeFileSync(path.join(dir,'CLAUDE.md'),`<!-- asc:read-trigger v2 -->\n${readTriggerText(root)}\n<!-- /asc:read-trigger -->\n`);
  fs.writeFileSync(path.join(dir,'.claude/settings.json'),JSON.stringify({hooks:{PreToolUse:[pre],UserPromptSubmit:[promptHookEntry()]}}));
  return dir;
 };
 const home=path.join(base,'home'),managedDir=path.join(base,'managed');fs.mkdirSync(home);fs.mkdirSync(managedDir);
 const opts=env=>({env,home,managedDir});
 assert.equal(hooksRegistered([make('cur',editHookEntry())],opts({})),true);
 assert.equal(hooksRegistered([make('legacy',legacyEditHookEntry())],opts({})),false,'an edit hook without Agent|Task cannot refuse a launch');
 assert.equal(hooksRegistered([make('off',editHookEntry())],opts({ASC_MERGE_GUARD:'0'})),false,'the merge gate is off');
});

// Review of the gate (x2179j real Host): Claude Code runs the calls of one response one after another, and the second
// call's hook ran after the first had set the marker, before the model read the first's result (two Agent launches with
// model=fable in one response: the first refused, the second launched with fable). A call of the same response as the
// call that set the marker (the transcript's assistant record of that tool_use_id, or the last assistant record when this
// call's own is not written yet) is refused too, with a short reason; a call of a later response runs. Without a
// transcript, or when the marker's call cannot be found, it runs (the guidance with the result stays).
test('a call in the same response as the call that showed the rule is refused too; a later response runs',t=>{
 const o=state(t),dir=path.dirname(o.stateDir),file=path.join(dir,'transcript.jsonl');
 const use=(msg,id,name='Agent')=>JSON.stringify({type:'assistant',message:{id:msg,role:'assistant',content:[{type:'tool_use',id,name,input:{}}]}});
 // #2325: a refused call's result is the refusal's reason (the Host's tool_result), so the rule counts as delivered.
 const result=(id,content='x')=>JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content}]}});
 const write=lines=>fs.writeFileSync(file,lines.join('\n')+'\n');
 const launch=(sid,id)=>({...agent(sid),tool_use_id:id,transcript_path:file});
 write([use('M1','t1')]);
 const r1=out(launch('p1','t1'),o);
 assert.equal(r1.permissionDecision,'deny');
 const result1=result('t1',`PreToolUse:Agent hook error: ${r1.permissionDecisionReason}`);
 // The second call of the same response: its own record not written yet, then written.
 write([use('M1','t1'),result1]);
 const sibling=out(launch('p1','t2'),o);
 assert.equal(sibling.permissionDecision,'deny');assert.match(sibling.permissionDecisionReason,/同じ応答/);
 write([use('M1','t1'),result1,use('M1','t2')]);
 assert.equal(out(launch('p1','t2'),o).permissionDecision,'deny');
 // The next response (the model read the results): it runs.
 write([use('M1','t1'),result1,use('M1','t2'),result('t2'),use('M2','t3')]);
 assert.equal(out(launch('p1','t3'),o).permissionDecision,undefined);
 // A gh pr view and a gh pr merge in one response: the view gives the rule with its result, the merge is refused.
 const g=(id,command)=>({...bash(command,'p2'),tool_use_id:id,transcript_path:file});
 write([use('N1','v1','Bash')]);
 const view=out(g('v1','gh pr view 12'),o);
 assert.equal(view.permissionDecision,undefined);
 const added=JSON.stringify({type:'attachment',attachment:{type:'hook_additional_context',hookEvent:'PreToolUse',toolUseID:'v1',content:[view.additionalContext]}});
 write([use('N1','v1','Bash'),added,result('v1'),use('N1','v2','Bash')]);
 assert.equal(out(g('v2',`gh pr merge 12 --merge --match-head-commit ${H}`),o).permissionDecision,'deny');
 // No transcript, or the marker's call not in it: runs.
 assert.equal(out({...agent('p3'),tool_use_id:'u1'},o).permissionDecision,'deny');
 assert.equal(out({...agent('p3'),tool_use_id:'u2'},o).permissionDecision,undefined);
 write([use('Z1','other')]);
 assert.equal(out(launch('p1','t9'),o).permissionDecision,undefined);
});

// x2179j (second real-Host run): the records of a response are written after its calls' hooks, so the first call of the
// next response was taken for one of the same (one more refusal). Where the Host records its API requests (type
// api-request, written when the next request is sent, after every result of a response), a request after the marker's
// call means the model read its result: the call runs; without one it is the same response and is refused.
test('with the Host\'s request records, a request after the marker\'s call tells a later response from the same one',t=>{
 const o=state(t),file=path.join(o.fixtureRoot,'transcript.jsonl');
 const use=(msg,id)=>JSON.stringify({type:'assistant',message:{id:msg,role:'assistant',content:[{type:'tool_use',id,name:'Agent',input:{}}]}});
 const result=(id,content='x')=>JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content}]}});
 const request=JSON.stringify({type:'api-request',id:'r'});
 const write=lines=>fs.writeFileSync(file,lines.join('\n')+'\n');
 const launch=id=>({...agent('q1'),tool_use_id:id,transcript_path:file});
 write([request,use('M1','t1')]);
 const r1=out(launch('t1'),o);
 assert.equal(r1.permissionDecision,'deny');
 const result1=result('t1',`PreToolUse:Agent hook error: ${r1.permissionDecisionReason}`);
 // Same response: the earlier call's result is in, no request since, and this call's record not written.
 write([request,use('M1','t1'),result1]);
 assert.equal(out(launch('t2'),o).permissionDecision,'deny');
 // Next response: the request that carried the results was sent; the response's own records are not written yet.
 write([request,use('M1','t1'),result1,use('M1','t2'),result('t2'),request]);
 assert.equal(out(launch('t3'),o).permissionDecision,undefined);
});

// astra H1 (gate review): one Bash call that needs both rules. Judged one rule at a time, a call refused for the merge
// rule alone ran on its retry without the model rule ever shown (the launch with --model fable went ahead).
test('astra H1: a call that needs both rules is refused with every rule not shown yet, in either order; the retry runs only when both were shown',t=>{
 const o=state(t),model=blocks('model-selection')[0],merge=blocks('merge-grant')[0];
 const launch="node bin/asc-v05.mjs host-session codex /w --name '1 x' --model fable --prompt-file p --output-dir o",gh=`gh pr merge 12 --merge --match-head-commit ${H}`;
 for(const [sid,command] of [['b1',`${launch} && ${gh}`],['b2',`${gh} && ${launch}`]]){
  const first=out(bash(command,sid),o);
  assert.equal(first.permissionDecision,'deny',command);
  assert(first.permissionDecisionReason.includes(model)&&first.permissionDecisionReason.includes(merge),command);
  assert.equal(out(bash(command,sid),o).permissionDecision,undefined,'both shown: the retry runs');
 }
 // The merge rule shown before (a gh pr command): the same call is still refused for the model rule, and only for it.
 out(bash('gh pr view 12','b3'),o);
 const rest=out(bash(`${gh} && ${launch}`,'b3'),o);
 assert.equal(rest.permissionDecision,'deny');assert(rest.permissionDecisionReason.includes(model));assert(!rest.permissionDecisionReason.includes(merge));
 assert.equal(out(bash(`${gh} && ${launch}`,'b3'),o).permissionDecision,undefined);
});

// astra H2 (gate review): the calls of a subagent are in its own transcript (<session>/subagents/agent-<id>.jsonl, its
// assistant records with isSidechain: true; claude 2.1.347). Read from the session's file with sidechain records left
// out, the earlier call was never found, and the second call of the same response ran.
test('astra H2: in a subagent, a call of the same response as the one that showed the rule is refused too, read from the subagent\'s own records',t=>{
 const o=state(t),dir=path.dirname(o.stateDir),main=path.join(dir,'sess.jsonl'),own=path.join(dir,'sess','subagents','agent-a1.jsonl');
 fs.mkdirSync(path.dirname(own),{recursive:true});fs.writeFileSync(main,'');
 const use=(msg,id)=>JSON.stringify({type:'assistant',isSidechain:true,agentId:'a1',message:{id:msg,role:'assistant',content:[{type:'tool_use',id,name:'Agent',input:{}}]}});
 const result=(id,content='x')=>JSON.stringify({type:'user',isSidechain:true,agentId:'a1',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content}]}});
 const request=JSON.stringify({type:'api-request',id:'r',agentId:'a1'});
 const write=lines=>fs.writeFileSync(own,lines.join('\n')+'\n');
 const launch=id=>({...agent('s1'),agent_id:'a1',tool_use_id:id,transcript_path:main});
 write([request,use('M1','t1')]);
 const r1=out(launch('t1'),o);
 assert.equal(r1.permissionDecision,'deny');
 const result1=result('t1',`PreToolUse:Agent hook error: ${r1.permissionDecisionReason}`);
 write([request,use('M1','t1'),result1]);
 const sibling=out(launch('t2'),o);
 assert.equal(sibling.permissionDecision,'deny');assert.match(sibling.permissionDecisionReason,/同じ応答/);
 // The subagent's next response (a request after the results): it runs.
 write([request,use('M1','t1'),result1,use('M1','t2'),result('t2'),request]);
 assert.equal(out(launch('t3'),o).permissionDecision,undefined);
 // The same records on the main thread are not this subagent's: a main-thread call reads the session's file only.
 fs.writeFileSync(main,[request,use('M9','m1')].join('\n')+'\n');
 const m1=out({...agent('s2'),tool_use_id:'m1',transcript_path:main},o);
 assert.equal(m1.permissionDecision,'deny');
 // #2325: the main thread's result of m1 (the refusal's reason) shows the rule delivered.
 const mainResult=JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:'m1',content:m1.permissionDecisionReason}]}});
 fs.writeFileSync(main,[request,use('M9','m1'),mainResult].join('\n')+'\n');
 assert.equal(out({...agent('s2'),tool_use_id:'m2',transcript_path:main},o).permissionDecision,undefined,'sidechain records are not the main thread\'s');
});
