/** #2179 (owner decision 2026-12-15): the merge paragraph and the model-selection paragraph left the entry (skills/asc/SKILL.md
 * and the rules worktree-create prints). A PreToolUse hook's additionalContext reaches the model with the call's result,
 * after the call, so the rules reach the model before the call another way: the first `gh pr merge` and the first subagent
 * launch (Agent, Task, a `host-session` that names a model) of a session that has not been shown the rule are refused once,
 * and the reason holds the whole rule. The same call again runs. merge-check prints the merge rule on every Host (its
 * stderr), and the Skill keeps a pointer to each reference for a Host without hooks.
 * The safety of a merge is not weakened: the expected HEAD binding and the --admin ask stay as they were. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {preToolUse} from '../src/edit-context.mjs';
import {RULES} from '../src/rule-delivery.mjs';
import {guidanceOf} from '../src/guidance-section.mjs';
import {entryRules,hooksRegistered} from '../src/action-rules.mjs';
import {editHookEntry,legacyEditHookEntry,promptHookEntry,readTriggerText} from '../src/project-assets.mjs';
import {tempDir} from './helpers/temp-dir.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const H='0123456789abcdef0123456789abcdef01234567';
const CLI=JSON.stringify(path.resolve(root,'bin/asc-v05.mjs'));
const blocks=id=>RULES[id].blocks().map(b=>guidanceOf(b).text);
const out=(input,o)=>{const s=preToolUse(input,o);return s?JSON.parse(s).hookSpecificOutput:{};};
const bash=(command,sid)=>({session_id:sid,cwd:'/w',tool_name:'Bash',tool_input:{command}});
const agent=sid=>({session_id:sid,cwd:'/w',tool_name:'Agent',tool_input:{description:'x',prompt:'y',subagent_type:'general-purpose',model:'opus'}});
const state=t=>{const d=tempDir('asc-rule-gate-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return {stateDir:path.join(d,'state'),decision:{env:{}}};};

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
 out(bash(`node ${CLI} merge-check o/r 12 --head ${H} --base main --light`,'g2'),o);
 assert.equal(out(bash(merge,'g2'),o).permissionDecision,undefined);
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

test('the gate never refuses for ever: without a session id or a marker it falls back to the guidance with the result',t=>{
 const o=state(t),merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.equal(out({...bash(merge,'x'),session_id:undefined},o).permissionDecision,undefined);
 // A state directory that cannot be made (a file in its place): the marker is lost, so nothing is refused.
 const file=path.join(path.dirname(o.stateDir),'blocked');fs.writeFileSync(file,'');
 const lost={...o,stateDir:path.join(file,'state')};
 for(let i=0;i<2;i++)assert.equal(out(agent('m9'),lost).permissionDecision,undefined);
 // ASC_MERGE_GUARD=0 turns the merge gate off with the guard.
 assert.equal(out(bash(merge,'g9'),{...o,decision:{env:{ASC_MERGE_GUARD:'0'}}}).permissionDecision,undefined);
});

test('the printed entry rules no longer hold the merge and model-selection paragraphs',()=>{
 const text=entryRules(root);
 assert(!text.includes('## 許可されたmerge')&&!text.includes('## サブエージェントのモデル選択'));
 assert(!text.includes('ユーザーがそのサブエージェント利用を明示指定した場合だけ選択する'));
 // The links of the printed principles name the references, not the sections that are no longer printed.
 assert(!text.includes('](#許可されたmerge)')&&!text.includes('](#サブエージェントのモデル選択)'));
});

test('the Skill keeps a short pointer to each reference for a Host without hooks',()=>{
 const skill=fs.readFileSync(path.join(root,'skills/asc/SKILL.md'),'utf8');
 const section=h=>{const at=skill.indexOf(`\n## ${h}\n`);assert(at>=0,h);const rest=skill.slice(at+h.length+5);const end=rest.search(/\n## /);return (end<0?rest:rest.slice(0,end)).trim();};
 const merge=section('許可されたmerge'),model=section('サブエージェントのモデル選択');
 assert(Buffer.byteLength(merge)<=400,`${Buffer.byteLength(merge)} B`);assert(Buffer.byteLength(model)<=400,`${Buffer.byteLength(model)} B`);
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
 const result=id=>JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content:'x'}]}});
 const write=lines=>fs.writeFileSync(file,lines.join('\n')+'\n');
 const launch=(sid,id)=>({...agent(sid),tool_use_id:id,transcript_path:file});
 write([use('M1','t1')]);
 assert.equal(out(launch('p1','t1'),o).permissionDecision,'deny');
 // The second call of the same response: its own record not written yet, then written.
 write([use('M1','t1'),result('t1')]);
 const sibling=out(launch('p1','t2'),o);
 assert.equal(sibling.permissionDecision,'deny');assert.match(sibling.permissionDecisionReason,/同じ応答/);
 write([use('M1','t1'),result('t1'),use('M1','t2')]);
 assert.equal(out(launch('p1','t2'),o).permissionDecision,'deny');
 // The next response (the model read the results): it runs.
 write([use('M1','t1'),result('t1'),use('M1','t2'),result('t2'),use('M2','t3')]);
 assert.equal(out(launch('p1','t3'),o).permissionDecision,undefined);
 // A gh pr view and a gh pr merge in one response: the view gives the rule with its result, the merge is refused.
 const g=(id,command)=>({...bash(command,'p2'),tool_use_id:id,transcript_path:file});
 write([use('N1','v1','Bash')]);
 assert.equal(out(g('v1','gh pr view 12'),o).permissionDecision,undefined);
 write([use('N1','v1','Bash'),result('v1'),use('N1','v2','Bash')]);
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
 const o=state(t),file=path.join(path.dirname(o.stateDir),'transcript.jsonl');
 const use=(msg,id)=>JSON.stringify({type:'assistant',message:{id:msg,role:'assistant',content:[{type:'tool_use',id,name:'Agent',input:{}}]}});
 const result=id=>JSON.stringify({type:'user',message:{role:'user',content:[{type:'tool_result',tool_use_id:id,content:'x'}]}});
 const request=JSON.stringify({type:'api-request',id:'r'});
 const write=lines=>fs.writeFileSync(file,lines.join('\n')+'\n');
 const launch=id=>({...agent('q1'),tool_use_id:id,transcript_path:file});
 write([request,use('M1','t1')]);
 assert.equal(out(launch('t1'),o).permissionDecision,'deny');
 // Same response: the earlier call's result is in, no request since, and this call's record not written.
 write([request,use('M1','t1'),result('t1')]);
 assert.equal(out(launch('t2'),o).permissionDecision,'deny');
 // Next response: the request that carried the results was sent; the response's own records are not written yet.
 write([request,use('M1','t1'),result('t1'),use('M1','t2'),result('t2'),request]);
 assert.equal(out(launch('t3'),o).permissionDecision,undefined);
});
