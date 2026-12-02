/**
 * #2028 C5: prompt-context --hook returns a fact-phrased note for a UserPromptSubmit hook (Claude Code and Codex read
 * hookSpecificOutput.additionalContext). It reads no input, is the same for every prompt and stays small. #2028 C7:
 * subagent-context --hook is the same kind of note for the Claude Code SubagentStart hook, naming the start --path entry.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PROMPT_CONTEXT,promptHookOutput,SUBAGENT_CONTEXT,subagentHookOutput} from '../src/prompt-context.mjs';
const cli=fileURLToPath(new URL('../bin/asc-v05.mjs',import.meta.url));

test('the note is facts (no imperative to the model), names the body path and the Skill, and is small',()=>{
 assert(PROMPT_CONTEXT.includes('.agent-skill-chain/skills/asc/SKILL.md'));assert(PROMPT_CONTEXT.includes('Skill名：asc'));
 assert(PROMPT_CONTEXT.includes('質問・説明・翻訳・調査だけの依頼はASCの対象ではない'));
 assert(!/(?:読む|読め|せよ|すること|しなさい|必ず|must|always|never)/i.test(PROMPT_CONTEXT));
 assert(Buffer.byteLength(PROMPT_CONTEXT)<=600);
 assert.deepEqual(JSON.parse(promptHookOutput()),{hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext:PROMPT_CONTEXT}});
});

test('CLI: the same JSON with or without hook input, exit 0; other arguments are refused',()=>{
 for(const input of ['','{"prompt":"x","hook_event_name":"UserPromptSubmit"}','not json']){
  const r=spawnSync(process.execPath,[cli,'prompt-context','--hook'],{encoding:'utf8',input});
  assert.equal(r.status,0);assert.equal(r.stdout.trim(),promptHookOutput());
 }
 assert.notEqual(spawnSync(process.execPath,[cli,'prompt-context'],{encoding:'utf8'}).status,0);
 assert.notEqual(spawnSync(process.execPath,[cli,'prompt-context','--hooks'],{encoding:'utf8'}).status,0);
});

test('C7: the SubagentStart note is a fact-phrased pointer to the start --path entry, no rule body, at most 300 bytes',()=>{
 assert(SUBAGENT_CONTEXT.includes('.agent-skill-chain/skills/asc/SKILL.md'));assert(SUBAGENT_CONTEXT.includes('start <worktree> --path <path>'));
 assert(!/(?:読む|読め|せよ|すること|しなさい|必ず|must|always|never)/i.test(SUBAGENT_CONTEXT));
 assert(Buffer.byteLength(SUBAGENT_CONTEXT)<=300);
 assert.deepEqual(JSON.parse(subagentHookOutput()),{hookSpecificOutput:{hookEventName:'SubagentStart',additionalContext:SUBAGENT_CONTEXT}});
 const r=spawnSync(process.execPath,[cli,'subagent-context','--hook'],{encoding:'utf8',input:'{"agent_type":"general-purpose"}'});
 assert.equal(r.status,0);assert.equal(r.stdout.trim(),subagentHookOutput());
 assert.notEqual(spawnSync(process.execPath,[cli,'subagent-context'],{encoding:'utf8'}).status,0);
});
