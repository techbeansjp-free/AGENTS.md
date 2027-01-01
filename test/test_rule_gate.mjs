// The merge refusals these tests hold are on only with ASC_MERGE_GUARD=1 (off by default).
process.env.ASC_MERGE_GUARD='1';
/** #2716: the first `gh pr merge` is no longer refused for the merge rule (merge-check, needed before every merge, prints
 * it; the first `gh pr` command gets it with its result); what follows about the merge gate is history.
 * #2179: the whole merge and model-selection rules reach the model right before the call. A PreToolUse hook's
 * additionalContext reaches the model with the call's result, after the call, so the first `gh pr merge` and the first
 * model-naming subagent launch (Agent, Task, a `host-session` that names a model) of a session that has not been shown
 * the rule are refused once, and the reason holds the whole rule; the same call again runs. merge-check prints the merge
 * rule on every Host (its stderr). (astra・Fable on #2313) The permission boundaries themselves stay in the entry as
 * short sentences (SKILL.md and the rules worktree-create prints): explicit grant, nothing inferred, no release; Fable,
 * Astra, snapshot and the Controller only when the user chose them.
 * The safety of a merge is not weakened: the expected HEAD binding stays as it was (#2829: --admin is left to the Host).
 * A rule whose delivery cannot be confirmed (no session, no notice storage) does not stop the call: the Host decides it.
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
const state=t=>{const d=tempDir('asc-rule-gate-');t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return {fixtureRoot:d,stateDir:path.join(d,'state'),decision:{env:{ASC_MERGE_GUARD:'1'},evidenceDir:EVIDENCE}};};

test('#2716: the first bound gh pr merge of a session runs; the merge rule comes with merge-check and the first gh pr command',t=>{
 const o=state(t),merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 const first=out(bash(merge,'g1'),o);
 assert.equal(first.permissionDecision,undefined);
 // The merge sections still come with the call, and the rule (not shown yet in this session) comes with its result.
 assert.match(first.additionalContext,/許可されたmergeの実行/);
 assert(first.additionalContext.includes(blocks('merge-grant')[0]));
 // merge-check, which every merge needs before it, prints the whole rule.
 for(const b of blocks('merge-grant'))assert(actionRules('merge').includes(b),b.slice(0,30));
});


test('an unbound merge is refused for its binding only; the bound merge runs, --admin too',t=>{
 const o=state(t);
 const first=out(bash('gh pr merge 12 --merge','g4'),o);
 assert.equal(first.permissionDecision,'deny');
 assert.match(first.permissionDecisionReason,/--match-head-commit/);
 assert(!first.permissionDecisionReason.includes(blocks('merge-grant')[0]));
 assert.equal(out(bash(`gh pr merge 12 --merge --match-head-commit ${H}`,'g4'),o).permissionDecision,undefined);
 assert.equal(out(bash('gh pr merge 12 --merge','g4'),o).permissionDecision,'deny');
 assert.equal(out(bash(`gh pr merge 12 --admin --match-head-commit ${H}`,'g4'),o).permissionDecision,undefined);
});

test('#2681: the first subagent launch of a session is not refused; the model rule comes with its result once',t=>{
 const o=state(t),model=blocks('model-selection')[0];
 const first=out(agent('m1'),o);
 assert.equal(first.permissionDecision,undefined);
 assert(first.additionalContext?.includes(model));
 const again=out(agent('m1'),o);
 assert.equal(again.permissionDecision,undefined);
 assert(!(again.additionalContext??'').includes(model));
 const launch="node bin/asc-v05.mjs host-session codex /w --name '1 x' --model m --prompt-file p --output-dir o";
 const h=out(bash(launch,'m2'),o);
 assert.equal(h.permissionDecision,undefined);assert(h.additionalContext?.includes(model));
 // A host-session that names no model chooses none: not refused, no rule.
 assert.equal(out(bash("node bin/asc-v05.mjs host-session claude /w --name '1 x' --prompt-file p --output-dir o",'m3'),o).permissionDecision,undefined);
});

test('missing session and unavailable notice storage give no refusal (the Host decides)',t=>{
 const o=state(t),merge=`gh pr merge 12 --merge --match-head-commit ${H}`;
 assert.equal(out({...agent('x'),session_id:undefined},o).permissionDecision,undefined);
 // #2716: a merge is not gated, so missing identifiers do not stop it.
 assert.equal(out({...bash(merge,'x'),session_id:undefined},o).permissionDecision,undefined);
 // A state directory that cannot be made (a file in its place): delivery cannot be recorded, so the gate does not refuse.
 const file=path.join(path.dirname(o.stateDir),'blocked');fs.writeFileSync(file,'');
 const lost={...o,stateDir:path.join(file,'state')};
 assert.equal(out(agent('m9'),lost).permissionDecision,undefined);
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
// x2179j (second real-Host run): the records of a response are written after its calls' hooks, so the first call of the
// next response was taken for one of the same (one more refusal). Where the Host records its API requests (type
// api-request, written when the next request is sent, after every result of a response), a request after the marker's
// call means the model read its result: the call runs; without one it is the same response and is refused.
// astra H1 (gate review): one Bash call that needs both rules. Judged one rule at a time, a call refused for the merge
// rule alone ran on its retry without the model rule ever shown (the launch with --model fable went ahead).
// astra H2 (gate review): the calls of a subagent are in its own transcript (<session>/subagents/agent-<id>.jsonl, its
// assistant records with isSidechain: true; claude 2.1.347). Read from the session's file with sidechain records left
// out, the earlier call was never found, and the second call of the same response ran.
