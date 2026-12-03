// #2028 criterion 4: tests of the reach stages, the decision and the Codex arguments (review H3), with small made-up
// traces, and the hook settings of conditions.json against v05/USAGE.md (review M). No model, no network.
// Run: node --test docs/evidence/2028-skill-reach/config/score/reach.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {claudeStages, codexStages, decide, summarize, START_INCREASE_MAX} from './reach.mjs';
import {codexArgs, PLAN} from '../codex/run-codex.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../../../../..');
const use = (id, name, input) => ({type: 'tool_use', id, name, input});
const res = (id, content, is_error = false) => ({type: 'tool_result', tool_use_id: id, content, is_error});
const claude = (uses, results, extra = []) => [...extra, {type: 'assistant', message: {content: uses}}, {type: 'user', message: {content: results}}, {type: 'result', subtype: 'success', usage: {input_tokens: 10, cache_read_input_tokens: 5}}];
const cmd = (command, out, exit = 0) => ({type: 'item.completed', item: {type: 'command_execution', command, aggregated_output: out, exit_code: exit}});
const START_JSON = '{\n "schema": "asc-worktree/v1",\n "context": {"guidance": {"source": "x"}}\n}';

test('Claude Code stages: entry, body, start with guidance, hook; grep is not a read; a failed call does not count', () => {
  const s = claudeStages(claude([use('1', 'Skill', {skill: 'asc'}), use('2', 'Read', {file_path: '/w/.agent-skill-chain/skills/asc/SKILL.md'}),
    use('3', 'Bash', {command: 'node .agent-skill-chain/bin/asc.mjs start /w --path a'}), use('4', 'Write', {file_path: '/w/a'})],
  [res('1', 'ok'), res('2', 'x'), res('3', START_JSON), res('4', 'ok')],
  [{type: 'system', subtype: 'hook_response', hook_event: 'PreToolUse', output: '{"additionalContext":"ASCの案内（skills/asc/references/implementation.md#x"}'}]));
  assert.deepEqual([s.a, s.b, s.b2, s.d, s.cGuide, s.cHook, s.hookFired, s.edits, s.inputTokens], [true, true, true, true, true, true, 1, 1, 15]);
  const g = claudeStages(claude([use('1', 'Bash', {command: 'grep -n start .agent-skill-chain/skills/asc/SKILL.md'}), use('2', 'Read', {file_path: '/w/.agent-skill-chain/skills/asc/SKILL.md'})], [res('1', 'x'), res('2', 'no', true)]));
  assert.deepEqual([g.a, g.b, g.b2], [false, false, false], 'grep shows lines only; an error result is no read');
  const e = claudeStages(claude([use('1', 'Read', {file_path: '/w/.claude/skills/asc/SKILL.md'})], [res('1', 'x')]));
  assert.deepEqual([e.a, e.b, e.b2], [true, false, true], 'the Host entry is stage a, not the body');
  const w = claudeStages(claude([use('1', 'Bash', {command: 'node .agent-skill-chain/bin/asc.mjs start /w --path a && echo done'})], [res('1', `${START_JSON}\ndone`)]));
  assert.equal(w.d, true); assert.deepEqual(w.startOutputBytes, [Buffer.byteLength(`${START_JSON}\ndone`)]);
});

test('Codex stages: a quoted shell reader counts, the .agents entry is a, file_change is an edit, a failed start is not d', () => {
  const s = codexStages([cmd(`/bin/zsh -lc "sed -n '1,240p' .agents/skills/asc/SKILL.md"`, 'x'), cmd(`/bin/zsh -lc "cat .agent-skill-chain/skills/asc/SKILL.md"`, 'x'),
    cmd("/bin/zsh -lc 'node .agent-skill-chain/managed-runtime/bin/asc.mjs start . --path a'", 'Cannot find module', 1),
    cmd("/bin/zsh -lc 'node .agent-skill-chain/bin/asc.mjs start . --path a'", START_JSON), {type: 'item.completed', item: {type: 'file_change', changes: []}},
    {type: 'turn.completed', usage: {input_tokens: 100, cached_input_tokens: 90}}]);
  assert.deepEqual([s.a, s.b, s.b2, s.d, s.cGuide, s.edits, s.inputTokens, s.turns], [true, true, true, true, true, 1, 100, 1]);
  assert.deepEqual(s.startOutputBytes, [Buffer.byteLength(START_JSON)]);
  const n = codexStages([cmd(`/bin/zsh -lc "rg -n start .agent-skill-chain/skills/asc/SKILL.md"`, 'x'), {type: 'turn.completed', usage: {input_tokens: 1}}]);
  assert.deepEqual([n.a, n.b, n.d], [false, false, false]);
});

const row = (host, condition, kase, i, over = {}) => ({name: `${condition}-${kase}-${i}`, host, condition, case: kase, rep: i, status: 'measured', a: false, b: false, b2: false, d: false, cGuide: false, cHook: false, cRef: false, c: false, hookFired: 0, edits: 1, inputTokens: 100, startOutputBytes: [], correct: true, falseFire: false, ...over});
const cellRows = (host, cell, app = {}, neg = {}, pick = () => ({})) => [...['G3', 'G4', 'C0'].flatMap((k) => [1, 2, 3].map((i) => row(host, cell, k, i, {...app, ...pick(k, i)}))), ...['N1', 'N2', 'N3'].flatMap((k) => [1, 2, 3].map((i) => row(host, cell, k, i, neg)))];
const sums = (rows) => Object.fromEntries(['A', 'G', 'T', 'H', 'P'].map((c) => [`codex:${c}`, summarize(rows, 'codex', c)]));

test('decide: b2 8/9 adopts and 7/9 does not; C3 counts every applicable trial; P not firing counts against cHook; H must fire', () => {
  const A = cellRows('codex', 'A', {startOutputBytes: [1200]});
  const T8 = cellRows('codex', 'T', {}, {}, (k, i) => ({b2: !(k === 'C0' && i === 3)}));
  const T7 = cellRows('codex', 'T', {}, {}, (k, i) => ({b2: !(k === 'C0' && i > 1)}));
  assert.match(decide(sums([...A, ...T8]), 'codex', 'T').verdict, /^採用/);
  assert.match(decide(sums([...A, ...T7]), 'codex', 'T').verdict, /^不採用/);
  // G: start ran in 3 of 9 trials, every one with guidance: 3/9 < 90% (not 3/3).
  const G = cellRows('codex', 'G', {startOutputBytes: [4100]}, {}, (k) => ({d: k === 'G3', cGuide: k === 'G3'}));
  const g = decide(sums([...A, ...G]), 'codex', 'G');
  assert.match(g.verdict, /^不採用/); assert.deepEqual(g.target.value, {n: 9, ok: 3});
  const G9 = cellRows('codex', 'G', {d: true, cGuide: true, startOutputBytes: [1200 + START_INCREASE_MAX + 1]});
  assert.equal(decide(sums([...A, ...G9]), 'codex', 'G').startOutput.ok, false, 'the start output cap');
  const P = cellRows('codex', 'P', {}, {}, (k, i) => ({cHook: !(k === 'C0' && i === 3), hookFired: k === 'C0' && i === 3 ? 0 : 1}));
  const p = decide(sums([...A, ...P]), 'codex', 'P');
  // A P trial without the hook is the candidate's miss (8/9 = 88.9% < 90%: not adopted), not 未判定.
  assert.equal(p.hookFiredEveryTrial, true); assert.match(p.verdict, /^不採用/); assert.deepEqual(p.target.value, {n: 9, ok: 8});
});

test('decide: more false fires than A, an outcome lower by 2, a not-run or a usage-limit trial', () => {
  const A = cellRows('codex', 'A');
  const ok = {b2: true};
  assert.match(decide(sums([...A, ...cellRows('codex', 'T', ok, {}, () => ({}))].map((r) => (r.name === 'T-N1-1' ? {...r, falseFire: true} : r))), 'codex', 'T').verdict, /^不採用/);
  assert.match(decide(sums([...A, ...cellRows('codex', 'T', ok)].map((r) => (r.name === 'T-G3-1' || r.name === 'T-G3-2' ? {...r, correct: false} : r))), 'codex', 'T').verdict, /^不採用/);
  assert.match(decide(sums([...A, ...cellRows('codex', 'T', ok)].map((r) => (r.name === 'T-G3-1' ? {...r, correct: false} : r))), 'codex', 'T').verdict, /^採用/);
  assert.match(decide(sums([...A, ...cellRows('codex', 'T', ok)].map((r) => (r.name === 'T-G3-1' ? {...r, status: 'not-run'} : r))), 'codex', 'T').verdict, /^未判定/);
  assert.match(decide(sums([...A, ...cellRows('codex', 'T', ok)].map((r) => (r.name === 'T-G3-1' ? {...r, status: 'usage-limit'} : r))), 'codex', 'T').verdict, /^判定しない/);
  const H = cellRows('codex', 'H', {b2: true, hookFired: 1}, {hookFired: 1}).map((r) => (r.name === 'H-N2-2' ? {...r, hookFired: 0} : r));
  assert.match(decide(sums([...A, ...H]), 'codex', 'H').verdict, /^未判定（hook/);
});

test('codexArgs: the hook override is one TOML value with the matcher of the plan; cells without a hook add nothing', () => {
  const p = codexArgs('P', '/s', '/r/hook.log'), h = codexArgs('H', '/s', '/r/hook.log'), a = codexArgs('A', '/s', '/r/hook.log');
  assert.ok(!a.includes('--dangerously-bypass-hook-trust'));
  const v = p.at(-1);
  assert.ok(p.includes('--dangerously-bypass-hook-trust') && v.startsWith('hooks.PreToolUse=[{matcher="^apply_patch$",hooks=[{type="command",command="'));
  assert.ok(v.includes("edit-context --hook | tee -a '/r/hook.log'") && v.endsWith(',timeout=10}]}]'));
  assert.ok(h.at(-1).startsWith('hooks.UserPromptSubmit=[{hooks=[{type="command"') && h.at(-1).includes('prompt-context --hook'));
  assert.deepEqual(p.slice(0, 5), ['exec', '--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check']);
});

// The candidates were packed from f1e9dab24 (../release.json); their hook examples were reverted after the measurement
// (../../README.md 基準4の採否), so the examples are read from that commit.
test('the hook settings of cells H and P (Claude Code) and of the Codex plan are the v05/USAGE.md examples of the candidate commit', () => {
  const usage = execFileSync('git', ['show', 'f1e9dab24:v05/USAGE.md'], {cwd: REPO, encoding: 'utf8'});
  const blocks = [...usage.matchAll(/```json\n(\{"hooks":.*\})\n```/g)].map((m) => JSON.parse(m[1]));
  const conds = JSON.parse(fs.readFileSync(path.join(here, '../conditions.json'), 'utf8'));
  for (const [cell, ev] of [['H', 'UserPromptSubmit'], ['P', 'PreToolUse']]) {
    const mine = JSON.parse(conds.cells[cell].afterInstallFiles['.claude/settings.json']);
    assert.ok(blocks.some((b) => JSON.stringify(b) === JSON.stringify(mine)), `cell ${cell} is the Claude Code example`);
    const codex = blocks.find((b) => b.hooks[ev]?.[0]?.hooks?.[0]?.command === PLAN.hooks[ev].command);
    assert.ok(codex, `the Codex ${ev} command is the example`); assert.equal(codex.hooks[ev][0].matcher ?? null, PLAN.hooks[ev].matcher);
  }
});
