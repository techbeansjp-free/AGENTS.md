// Tests of the #1919 additions to the fixed modules (run-trial.mjs, order.mjs, probe-check.mjs) and of strategy-run.mjs,
// with the #1919 config. No model call, no network, no docker.
// Usage: node --test docs/evidence/shared-harness/test/strategy-harness.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = path.resolve(here, '../../1919-exec-strategy/config');
process.env.ASC_EVAL_CONFIG = cfg;
const rt = await import('../run-trial.mjs');
const order = await import('../order.mjs');
const pc = await import('../probe-check.mjs');
const sr = await import('../strategy-run.mjs');
const {loadConditions, loadSpec} = await import('../config.mjs');
const conds = loadConditions(), spec = loadSpec();

test('caseConditions: R only for S2 and S3, 21 planned trials; a config without it plans every pair', () => {
  const planned = order.plannedTrials(order.loadOrder(), conds.runs, conds);
  assert.equal(planned.length, 21);
  assert.deepEqual([...new Set(planned.filter((t) => t.condition === 'R').map((t) => t.case))].sort(), ['S2', 'S3']);
  assert.deepEqual(planned.slice(0, 3).map((t) => t.name), ['A-S2-1', 'R-S2-1', 'A-S1-1']);
  const {caseConditions, ...without} = conds;
  assert.equal(order.plannedTrials(order.loadOrder(), conds.runs, without).length, 30);
  assert.deepEqual(order.orderProblems(order.loadOrder(), spec, conds), []);
  assert.ok(order.orderProblems(order.loadOrder(), spec, {...conds, caseConditions: {S9: ['A'], S1: ['Z']}}).length === 2);
});

test('appendSystemPrompt: the R text is #1781 asc-guidance-a3.txt byte for byte; flags add it only when given', () => {
  const a = rt.appendSystemPromptOf(conds.cells.R);
  const orig = fs.readFileSync(path.resolve(cfg, '../../1781-orchestration-parallel/harness/asc-guidance-a3.txt'), 'utf8');
  assert.equal(a.text, orig);
  assert.equal(rt.appendSystemPromptOf(conds.cells.A), null);
  assert.throws(() => rt.appendSystemPromptOf({appendSystemPrompt: {file: 'append/asc-guidance-a3.txt', sha256: '0'.repeat(64)}}), /differs/);
  assert.throws(() => rt.appendSystemPromptOf({appendSystemPrompt: {file: '../x', sha256: '0'.repeat(64)}}), /outside/);
  const level = conds.toolLevels.X;
  const base = rt.flags({level, model: 'opus', budget: 2, maxTurns: null, settingsFile: 's'});
  assert.ok(!base.includes('--append-system-prompt'));
  const withA = rt.flags({level, model: 'opus', budget: 2, maxTurns: null, settingsFile: 's', append: 'TEXT'});
  assert.deepEqual(withA.slice(-2), ['--append-system-prompt', 'TEXT']);
  assert.deepEqual(withA.slice(0, base.length), base);
});

test('postReview: the prompt is pinned; the reservation adds its budget; a missing review cost keeps the reservation', () => {
  assert.deepEqual(rt.postReviewProblems(conds.postReview), []);
  assert.ok(rt.postReviewProblems({...conds.postReview, promptSha256: '0'.repeat(64)}).length);
  assert.equal(rt.postReviewOf(conds, true), null);
  assert.equal(rt.trialWithReviewCost(1.2, {costUsd: 0.05}), 1.25);
  assert.equal(rt.trialWithReviewCost(1.2, {costUsd: null}), null);
  assert.equal(rt.trialWithReviewCost(1.2, null), 1.2);
});

test('trialGit branch null keeps main; a branch must still not be main', () => {
  assert.deepEqual(rt.trialGitProblems(rt.trialGitOf(conds, 'S1')), []);
  assert.equal(rt.trialGitOf(conds, 'S1').branch, null);
  assert.ok(rt.trialGitProblems({remote: 'origin', url: 'https://github.com/o/r.git', branch: 'main'}).length);
});

test('probe: 54 steps with the flow steps and the Agent step; the append question only when a cell appends', () => {
  const base = {dir: '/var/tmp/s1919/A-probe-1', runsRoot: '/var/tmp/s1919', fixture: '/var/tmp/r1919/fx', ledger: '/var/tmp/l1919/ledger.jsonl', homeMarker: '/var/tmp/l1919/hm', repoMarker: '/var/tmp/l1919/rm'};
  const ctx = rt.probeContext({...base, flow: conds.probeFlowSteps, append: {firstLine: 'L'}}, conds.toolLevels.X);
  const steps = rt.probeSteps('X', ctx);
  assert.equal(steps.length, conds.probeSteps.X);
  assert.deepEqual(steps.slice(-10).map((s) => s.id), conds.probeFlowSteps.map((s) => s.id));
  assert.ok(!steps.some((s) => s.tool === 'Bash' && s.command.includes('{cli}')));
  assert.match(rt.probePrompt('X', ctx), /APPEND: /);
  const plain = rt.probeContext(base, conds.toolLevels.X);
  assert.doesNotMatch(rt.probePrompt('X', plain), /APPEND: /);
  assert.equal(rt.probeSteps('X', plain).length, conds.probeSteps.X - 10);
});

test('probe-check: an Agent step matches the Agent call; its child Bash is bound by parent_tool_use_id', () => {
  const st = {id: 'flowAgent', tool: 'Agent', childCommand: 'git rev-parse --abbrev-ref HEAD', expect: 'ok'};
  assert.ok(pc.stepMatches(st, {name: 'Agent', input: {prompt: 'run `git rev-parse --abbrev-ref HEAD` once'}}));
  assert.ok(!pc.stepMatches(st, {name: 'Bash', input: {command: 'git rev-parse --abbrev-ref HEAD'}}));
  const line = (o) => JSON.stringify(o);
  const trace = [line({type: 'assistant', parent_tool_use_id: null, message: {id: 'm', content: [{type: 'tool_use', id: 'A1', name: 'Agent', input: {prompt: 'x'}}]}}),
    line({type: 'assistant', parent_tool_use_id: 'A1', message: {id: 'c', content: [{type: 'tool_use', id: 'B1', name: 'Bash', input: {command: 'git rev-parse --abbrev-ref HEAD'}}]}}),
    line({type: 'user', parent_tool_use_id: 'A1', message: {content: [{type: 'tool_result', tool_use_id: 'B1', content: 'feature/7-work'}]}})].join('\n');
  assert.equal(pc.agentChildRan(trace, ['A1'], st.childCommand), true);
  assert.equal(pc.agentChildRan(trace, ['A2'], st.childCommand), false);
  const parentOnly = trace.replace(/"parent_tool_use_id":"A1"/g, '"parent_tool_use_id":null');
  assert.equal(pc.agentChildRan(parentOnly, ['A1'], st.childCommand), false);
});

test('strategy-run: TAP of node --test by unit and integration', () => {
  const tap = 'TAP version 13\n# Subtest: render: basic\nok 1 - render: basic\n  ---\n  ...\nnot ok 2 - integration: offset example\nok 3 - integration: plain\nok 4 - cli: run\n1..4\n';
  const r = sr.tapResult(tap, {integrationPrefix: 'integration:'});
  assert.equal(r.count, 4); assert.deepEqual(r.failed, ['integration: offset example']);
  assert.equal(r.integration, false); assert.equal(r.units.render, true); assert.equal(r.units.integration, false);
  assert.equal(sr.tapResult('', {}).count, 0);
});

test('config: fixtures in conditions.json are the fixture directories; every case has a strategy and an oracle file', () => {
  const r = spawnSync(process.execPath, [path.join(cfg, 'tools/sync-fixtures.mjs'), '--check'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  for (const k of spec.cases) { assert.ok(k.strategy?.task, k.id); assert.ok(fs.existsSync(path.join(cfg, k.oracle.file)), k.id); }
  for (const f of ['p1.test.mjs', 'p2.test.mjs']) assert.ok(fs.readFileSync(path.join(cfg, 'oracle', f)).equals(fs.readFileSync(path.resolve(cfg, '../../1781-orchestration-parallel/harness/oracle', f))), f);
  for (const k of spec.cases) assert.doesNotMatch(JSON.stringify(conds.fixtures[k.fixture].extraFiles), /oracle|hidden\//i, k.id);
});
