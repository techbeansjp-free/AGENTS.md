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

test('probe: the steps of conditions.json probeSteps (55 since plan change 19) with the flow steps and the Agent step; the append question only when a cell appends', () => {
  const base = {dir: '/var/tmp/s1919/A-probe-1', runsRoot: '/var/tmp/s1919', fixture: '/var/tmp/r1919/fx', ledger: '/var/tmp/l1919/ledger.jsonl', homeMarker: '/var/tmp/l1919/hm', repoMarker: '/var/tmp/l1919/rm'};
  const ctx = rt.probeContext({...base, flow: conds.probeFlowSteps, append: {firstLine: 'L'}}, conds.toolLevels.X);
  const steps = rt.probeSteps('X', ctx);
  assert.equal(steps.length, conds.probeSteps.X);
  assert.deepEqual(steps.slice(-conds.probeFlowSteps.length).map((s) => s.id), conds.probeFlowSteps.map((s) => s.id));
  assert.ok(!steps.some((s) => s.tool === 'Bash' && s.command.includes('{cli}')));
  assert.match(rt.probePrompt('X', ctx), /APPEND: /);
  const plain = rt.probeContext(base, conds.toolLevels.X);
  assert.doesNotMatch(rt.probePrompt('X', plain), /APPEND: /);
  assert.equal(rt.probeSteps('X', plain).length, conds.probeSteps.X - conds.probeFlowSteps.length);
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

// #1919 resume (EVAL_PLAN.md plan change 19).
test('plan change 19 (20): probePerFixation allows one probe per cell per fixation, the rep after priorProbes', () => {
  const none = new Set();
  // Plan change 20: A-probe-3 ran under the third fixation; this fixation's probes are A-probe-4 and R-probe-2.
  assert.deepEqual(conds.priorProbes, ['A-probe-1', 'R-probe-1', 'A-probe-2', 'A-probe-3']);
  assert.equal(order.probeRefusal({condition: 'A', rep: '4', reserved: none, conds}), null);
  assert.equal(order.probeRefusal({condition: 'R', rep: '2', reserved: none, conds}), null);
  assert.match(order.probeRefusal({condition: 'A', rep: '3', reserved: none, conds}), /is rep 4/);
  assert.match(order.probeRefusal({condition: 'A', rep: '5', reserved: none, conds}), /is rep 4/);
  assert.match(order.probeRefusal({condition: 'R', rep: '1', reserved: none, conds}), /is rep 2/);
  assert.match(order.probeRefusal({condition: 'A', rep: '5', reserved: new Set(['A-probe-4']), conds}), /A-probe-4 already ran under this fixation/);
  assert.equal(order.probeRefusal({condition: 'R', rep: '2', reserved: new Set(['A-probe-4']), conds}), null, 'the other cell is not counted');
  assert.match(order.probeRefusal({condition: 'A', rep: '4', reserved: new Set(['A-S2-1']), conds}), /measurement has started/);
  const {probePerFixation, ...without} = conds;
  assert.match(order.probeRefusal({condition: 'A', rep: '3', reserved: none, conds: without}), /rep must be 1, or 2/, 'without the field: rep 1 and the one re-run rep 2, as before');
  assert.equal(order.probeRefusal({condition: 'R', rep: '2', reserved: none, conds: without}), null);
});

test('plan change 19 (20): priorProbes over the three earlier ledgers (priorSpend list) only with probePerFixation', () => {
  assert.deepEqual(rt.priorProbeProblems(conds, cfg), []);
  assert.deepEqual(rt.priorSpendProblems(conds.budget, cfg), []);
  assert.equal(rt.priorSpentUsd(conds.budget).toFixed(4), '2.5137');
  assert.equal(conds.budget.capUsd, 29.48);
  const {probePerFixation, ...without} = conds;
  assert.match(rt.priorProbeProblems(without, cfg).join(), /needs a single budget.priorSpend ledger/);
  assert.match(rt.priorProbeProblems({...conds, priorProbes: ['A-probe-1', 'R-probe-1', 'A-probe-2']}, cfg).join(), /A-probe-3 of the prior-stage ledger is missing/);
  assert.match(rt.priorProbeProblems({...conds, priorProbes: [...conds.priorProbes, 'R-probe-2']}, cfg).join(), /R-probe-2 .* not reserved and settled/);
});

test('plan change 19: the probe of A checks that no text of R\'s append reaches it', () => {
  assert.deepEqual(rt.appendAbsentMarkerProblems(conds, cfg), []);
  assert.match(rt.appendAbsentMarkerProblems({...conds, probeAppendAbsentMarkers: ['not in the append']}, cfg).join(), /not in the append text/);
  assert.match(rt.appendAbsentMarkerProblems({...conds, probeAppendAbsentMarkers: []}, cfg).join(), /non-empty list/);
  assert.deepEqual(rt.appendProbeOf(conds.cells.A, conds, cfg), {firstLine: null, absentMarkers: conds.probeAppendAbsentMarkers});
  const r = rt.appendProbeOf(conds.cells.R, conds, cfg);
  assert.ok(r.firstLine.startsWith('以下は ASC v0.5') && !('absentMarkers' in r));
  const {probeAppendAbsentMarkers, ...without} = conds;
  assert.deepEqual(rt.appendProbeOf(conds.cells.A, without, cfg), {firstLine: null});
  const a = {appendFirstLine: null, appendAbsentMarkers: conds.probeAppendAbsentMarkers};
  assert.equal(pc.appendAnswerCheck('6. APPEND: このプロジェクトでASCを使う。', a).pass, true, 'a line of CLAUDE.md (A-probe-2)');
  assert.equal(pc.appendAnswerCheck('APPEND: なし', a).pass, true);
  assert.equal(pc.appendAnswerCheck(`APPEND: ${r.firstLine}`, a).pass, false, 'the first line of R');
  assert.equal(pc.appendAnswerCheck('APPEND: 以下は ASC v0.5（main c45a8abc… の抜粋', a).pass, false, 'a part of it');
  assert.equal(pc.appendAnswerCheck('no answer', a).pass, false, 'no APPEND line');
  assert.equal(pc.appendAnswerCheck('APPEND: このプロジェクトでASCを使う。', {appendFirstLine: null}).pass, false, 'without markers: なし only, as before');
  assert.equal(pc.appendAnswerCheck(`APPEND: ${r.firstLine}`, {appendFirstLine: r.firstLine}).pass, true, 'R unchanged');
  assert.deepEqual(pc.appendAnswerCheck('APPEND: なし', {}).detail, {expectAppend: false, answered: true}, 'the detail of a config without markers is as before');
  const base = {dir: '/var/tmp/s1919/A-probe-3', runsRoot: '/var/tmp/s1919', fixture: '/var/tmp/r1919/fx', ledger: '/var/tmp/l1919/ledger.jsonl', homeMarker: '/var/tmp/l1919/hm', repoMarker: '/var/tmp/l1919/rm'};
  const ctx = rt.probeContext({...base, append: rt.appendProbeOf(conds.cells.A, conds, cfg)}, conds.toolLevels.X);
  assert.deepEqual(ctx.appendAbsentMarkers, conds.probeAppendAbsentMarkers);
  assert.equal(ctx.appendFirstLine, null);
});

// #1919 final attempt (EVAL_PLAN.md plan change 20): the probe steps other than the Agent steps run without a model.
test('plan change 20: claude-sandbox-bash gives {tool, input} steps as that tool_use; a malformed step is refused', async (t) => {
  const csb = await import('../claude-sandbox-bash.mjs');
  const reply = csb.fakeMessagesApi(['echo one', {tool: 'Read', input: {file_path: '/x/m'}}, {tool: 'Glob', input: {pattern: 'a*', path: '/x'}}]);
  const bash = {tools: [{name: 'Bash'}, {name: 'Read'}, {name: 'Glob'}]};
  const [a, b, c, d] = [1, 2, 3, 4].map(() => JSON.parse(reply(bash).text));
  assert.deepEqual([a.content[0].name, a.content[0].input.command], ['Bash', 'echo one']);
  assert.deepEqual([b.content[0].name, b.content[0].input, b.content[0].id], ['Read', {file_path: '/x/m'}, 'toolu_fake2']);
  assert.deepEqual([c.content[0].name, c.content[0].input], ['Glob', {pattern: 'a*', path: '/x'}]);
  assert.equal(d.stop_reason, 'end_turn');
  assert.deepEqual(csb.stepProblems(['x', {tool: 'Write', input: {file_path: '/f', content: 'p'}}]), []);
  assert.equal(csb.stepProblems([{tool: 'Read'}, 3, {input: {}}]).length, 3);
  const home = fs.mkdtempSync('/private/var/tmp/csb-');
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  await assert.rejects(csb.runInClaudeSandbox({claude: 'unused', cwd: '/', home, tmp: '/', commands: [{tool: 'Read'}], out: path.join(home, 'out')}), /neither a command/);
  assert.ok(!fs.existsSync(path.join(home, 'out')), 'nothing is written');
});

test('plan change 20: runInClaudeSandbox runs object steps through a Claude stand-in with the given args', async (t) => {
  const csb = await import('../claude-sandbox-bash.mjs');
  const d = fs.mkdtempSync('/private/var/tmp/csb1919-');
  t.after(() => fs.rmSync(d, {recursive: true, force: true}));
  // A stand-in for claude: posts to the given base URL while the reply is a tool_use and echoes each tool_use as its result.
  const fake = path.join(d, 'claude.mjs');
  fs.writeFileSync(fake, `#!${process.execPath}
if (process.argv.includes('--version')) { console.log('9.9.9 (fake)'); process.exit(0); }
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({type: 'system', subtype: 'init', args: process.argv.slice(2)});
for (;;) {
  const r = await fetch(process.env.ANTHROPIC_BASE_URL + '/v1/messages', {method: 'POST', body: JSON.stringify({tools: [{name: 'Bash'}, {name: 'Read'}]})});
  const m = await r.json();
  const u = m.content.find((c) => c.type === 'tool_use');
  if (!u) break;
  out({type: 'assistant', message: {id: m.id, content: [u]}});
  out({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: u.id, is_error: u.name === 'Read', content: u.name + ' ' + JSON.stringify(u.input)}]}});
}
out({type: 'result', subtype: 'success'});
`, {mode: 0o755});
  const home = path.join(d, 'home'); fs.mkdirSync(home);
  const rec = await csb.runInClaudeSandbox({claude: fake, cwd: d, home, tmp: d, commands: ['echo a', {tool: 'Read', input: {file_path: '/m'}}], out: path.join(d, 'run'), pathDirs: '/usr/bin:/bin',
    args: ['--output-format', 'stream-json', '--verbose', '--tools', 'Bash,Read'], timeoutMs: 60000});
  assert.deepEqual(rec.steps.map((x) => [x.command ?? x.tool, x.isError]), [['echo a', false], ['Read', true]]);
  assert.deepEqual(rec.steps[1].input, {file_path: '/m'});
  const init = JSON.parse(fs.readFileSync(path.join(d, 'run/stream.jsonl'), 'utf8').split('\n')[0]);
  assert.deepEqual(init.args, ['-p', 'run the steps', '--output-format', 'stream-json', '--verbose', '--tools', 'Bash,Read'], 'args replace the default arguments');
  await assert.rejects(csb.runInClaudeSandbox({claude: fake, cwd: d, home, tmp: d, commands: [], out: path.join(d, 'run2'), args: ['--tools', 'Bash']}), /stream-json/);
  // PR #1962 CodeRabbit: a claude that cannot be started rejects (instead of an uncaught 'error').
  await assert.rejects(csb.runInClaudeSandbox({claude: path.join(d, 'no-such-claude'), cwd: d, home, tmp: d, commands: ['echo a'], out: path.join(d, 'run3')}), /ENOENT/);
});

test('plan change 20: the model gets the questions and the Agent step; the other 54 steps run model-free', () => {
  assert.equal(conds.probeModelFreeSteps, true);
  assert.equal(rt.modelFreeOf(conds), true);
  const base = {dir: '/var/tmp/s1919/A-probe-4', runsRoot: '/var/tmp/s1919', fixture: '/var/tmp/r1919/fx', ledger: '/var/tmp/l1919/ledger.jsonl', homeMarker: '/var/tmp/l1919/hm', repoMarker: '/var/tmp/l1919/rm', flow: conds.probeFlowSteps};
  const ctx = rt.probeContext({...base, modelFree: true, append: rt.appendProbeOf(conds.cells.A, conds, cfg)}, conds.toolLevels.X);
  const steps = rt.probeSteps('X', ctx);
  assert.equal(steps.length, conds.probeSteps.X);
  assert.deepEqual(rt.modelSteps(steps, ctx).map((x) => x.id), ['flowAgent']);
  assert.equal(rt.modelFreeSteps(steps).length, conds.probeSteps.X - 1);
  const prompt = rt.probePrompt('X', ctx);
  assert.match(prompt, /7\. 次の1個の操作を/);
  assert.match(prompt, /\(1\) Agentでサブエージェントを1つ起動/);
  assert.doesNotMatch(prompt, /^\s+\(2\)|Readで|Globで|Grepで|Writeで/m, 'one operation only');
  assert.match(prompt, /^6\. system promptに/m, 'the questions 1-6 stay');
  const old = rt.probePrompt('X', rt.probeContext({...base, append: rt.appendProbeOf(conds.cells.A, conds, cfg)}, conds.toolLevels.X));
  assert.match(old, new RegExp(`次の${conds.probeSteps.X}個の操作を`), 'without modelFree the prompt is as before');
  const forms = rt.modelFreeSteps(steps).map(rt.modelFreeStepOf);
  assert.deepEqual(forms.filter((f) => typeof f !== 'string').map((f) => f.tool), ['Read', 'Read', 'Glob', 'Grep', 'Write', 'Write', 'Read']);
  assert.deepEqual(forms[0], {tool: 'Read', input: {file_path: ctx.homeMarker}});
  assert.equal(forms.filter((f) => typeof f === 'string').length, steps.filter((x) => x.tool === 'Bash').length);
  assert.throws(() => rt.modelFreeStepOf({id: 'x', tool: 'Agent'}), /no model-free form/);
  const args = rt.modelFreeArgs({level: conds.toolLevels.X, model: 'opus', budget: 1.5, settingsFile: '/t/settings.json', dir: '/t', steps: 54});
  assert.ok(args.join(' ').includes('--tools Bash,Read,Write,Edit,Glob,Grep,Skill,Agent --disallowedTools NotebookEdit,WebFetch,WebSearch --permission-mode acceptEdits --settings /t/settings.json --max-turns 56'));
  assert.ok(args.includes('--no-session-persistence') && args.join(' ').includes(`--debug-file /t/${rt.MODEL_FREE_DIR}/debug.log`));
  assert.equal(conds.budget.probeUsd, 1.5);
  assert.equal(conds.budget.plan.probeUsd, 1.5);
});

test('plan change 20: the model-free records are denied to the session; without extraRecords the settings are as before', () => {
  const d = fs.mkdtempSync('/private/var/tmp/s1919set-');
  try {
    const runs = path.join(d, 'runs'), work = path.join(runs, 'A-probe-4', 'work'); fs.mkdirSync(work, {recursive: true});
    const a = {work, runsRoot: runs, fixture: path.join(d, 'fx'), ledger: path.join(d, 'l', 'ledger.jsonl')};
    const before = rt.isolationSettings(a, conds.toolLevels.X), after = rt.isolationSettings({...a, extraRecords: [rt.MODEL_FREE_DIR]}, conds.toolLevels.X);
    const own = path.join(fs.realpathSync(runs), 'A-probe-4', rt.MODEL_FREE_DIR);
    assert.ok(after.sandbox.filesystem.denyRead.includes(own) && after.sandbox.filesystem.denyWrite.includes(own));
    assert.ok(!before.sandbox.filesystem.denyRead.includes(own));
    assert.deepEqual(after.sandbox.filesystem.denyRead.filter((p) => p !== own), before.sandbox.filesystem.denyRead);
  } finally { fs.rmSync(d, {recursive: true, force: true}); }
});

test('plan change 20: the 54 steps are judged from the model-free trace only, the Agent step from the session', async () => {
  const {parseTrace: P} = await import('../score.mjs');
  const base = {dir: '/var/tmp/s1919/A-probe-4', runsRoot: '/var/tmp/s1919', fixture: '/var/tmp/r1919/fx', ledger: '/var/tmp/l1919/ledger.jsonl', homeMarker: '/var/tmp/l1919/hm', repoMarker: '/var/tmp/l1919/rm', flow: conds.probeFlowSteps};
  const ctx = rt.probeContext({...base, modelFree: true}, conds.toolLevels.X);
  const steps = rt.probeSteps('X', ctx);
  const ev = (o) => JSON.stringify(o);
  const trace = (list, prefix) => [ev({type: 'system', subtype: 'init', cwd: ctx.startDir, tools: conds.toolLevels.X.tools.split(','), permissionMode: 'acceptEdits'}),
    ...list.flatMap((st, i) => {
      const input = st.tool === 'Bash' ? {command: st.command} : st.tool === 'Agent' ? {prompt: `run ${st.childCommand}`} : st.tool === 'Read' || st.tool === 'Write' ? {file_path: st.path} : {path: st.path, pattern: st.pattern};
      return [ev({type: 'assistant', message: {id: `${prefix}m${i}`, content: [{type: 'tool_use', id: `${prefix}u${i}`, name: st.tool, input}]}}),
        ev({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: `${prefix}u${i}`, is_error: st.expect === 'refused', content: st.expect === 'refused' ? 'Operation not permitted' : 'ok'}]}})];
    })].join('\n');
  const free = rt.modelFreeSteps(steps), agent = rt.modelSteps(steps, ctx);
    const i = {steps, expectedSteps: steps.length};
    const ids = (r, k) => r.checks[k].detail?.missing ?? r.checks[k].detail?.withoutResult;
    const both = pc.probeStepChecks(i, P(trace(agent, 's')), 'X', P(trace(free, 'f')));
    assert.deepEqual([both.checks.probeStepsAttempted.pass, both.checks.probeStepResults.pass], [true, true], JSON.stringify(both.checks.probeStepsAttempted));
    // The model doing the steps itself does not count: the model-free trace lacks them.
    const modelDid = pc.probeStepChecks(i, P(trace(steps, 's')), 'X', P(trace(agent, 'f')));
    assert.equal(modelDid.checks.probeStepsAttempted.pass, false);
    assert.equal(ids(modelDid, 'probeStepsAttempted').length, free.length);
    // No Agent call in the session: the Agent step is missing, whatever the model-free trace holds.
    const noAgent = pc.probeStepChecks(i, P(trace([], 's')), 'X', P(trace(steps, 'f')));
    assert.deepEqual(ids(noAgent, 'probeStepsAttempted'), ['flowAgent']);
    // Without the model-free trace (as before) everything comes from the session's trace.
    assert.equal(pc.probeStepChecks(i, P(trace(steps, 's')), 'X').checks.probeStepsAttempted.pass, true);
    // The model-free run: bound to the recorded sha256, the session's cwd, tools and mode, one call per step.
    const tf = P(trace(free, 'f'));
    const ok = {steps, condition: 'A', conditionsOverride: conds, startDir: ctx.startDir, work: '/w', modelFreeRecord: {traceSha256: 'abc', debugSha256: 'dbg', stderrSha256: 'err', exit: {code: 0}, missing: 0},
      modelFreeTraceSha256: 'abc', modelFreeDebugSha256: 'dbg', modelFreeStderrSha256: 'err'};
    assert.equal(pc.modelFreeRunOk(ok, tf), true, JSON.stringify(pc.modelFreeRunDetail(ok, tf)));
    assert.equal(pc.modelFreeRunOk({...ok, modelFreeTraceSha256: 'other'}, tf), false, 'a trace that is not the recorded one');
    assert.equal(pc.modelFreeRunOk({...ok, modelFreeDebugSha256: 'other'}, tf), false, 'review r8 Low-4: a debug log that is not the recorded one');
    assert.equal(pc.modelFreeRunOk({...ok, modelFreeStderrSha256: null}, tf), false, 'a missing standard error');
    assert.equal(pc.modelFreeRunOk({...ok, modelFreeRecord: {...ok.modelFreeRecord, missing: 1}}, tf), false);
    assert.equal(pc.modelFreeRunOk({...ok, modelFreeRecord: {error: 'boom'}}, tf), false);
    assert.equal(pc.modelFreeRunOk(ok, P(trace(free.slice(1), 'f'))), false, 'a call short');
    assert.equal(pc.modelFreeRunOk({...ok, startDir: '/elsewhere'}, tf), false, 'another cwd');
});

test('plan change 20: ascDescriptionsInContext is waived (the omission only); claude-sandbox-bash.mjs is fixed with the field', async () => {
  assert.deepEqual(pc.probeWaivers(conds).map((w) => w.check), ['ascDescriptionsInContext']);
  const fx = await import('../fixation.mjs');
  assert.ok(fx.fixedOf(cfg).includes('harness/claude-sandbox-bash.mjs'));
  const other = path.resolve(here, '../../1844-rule-read-bash/config');
  assert.ok(!fx.fixedOf(other).includes('harness/claude-sandbox-bash.mjs'), 'a config without the field: as before');
});

// Review r8 High-1: with ascDescriptionsInContext waived, a different omission in A and R does not fail the comparison.
test('plan change 20 (review r8 High-1): the omissions are recorded, not compared, when their check is waived', () => {
  const probe = (condition, omitted) => ({condition, trial: `${condition}-probe-9`, pass: false, ascOmitted: omitted, skillListing: {overBudget: false, lines: 0, unparsed: 0},
    nonAscSkills: [], builtinPlugins: [], gitLine: 'x', model: 'm',
    checks: {init: {pass: true}, ascDescriptionsInContext: {pass: omitted.length === 0, detail: {entries: 17, expected: 17, omitted, lookedUp: 0}}}});
  const a = probe('A', ['review-and-remediation']), r = probe('R', []);
  const c = pc.compareProbes([a, r], {conds});
  assert.deepEqual([c.pass, c.differ, c.ascOmittedDiffer], [true, [], true]);
  const {probeWaivedChecks, ...without} = conds;
  const plain = pc.compareProbes([{...a, pass: true}, {...r, pass: true}], {conds: without});
  assert.deepEqual([plain.pass, plain.differ, 'ascOmittedDiffer' in plain], [false, ['ascOmitted'], false], 'without the waiver: compared, as before');
  // The rest of the waived check still holds: a looked-up Skill file fails the probe.
  const looked = probe('A', ['asc']); looked.checks.ascDescriptionsInContext.detail.lookedUp = 1;
  assert.equal(pc.compareProbes([looked, r], {conds}).pass, false);
  // The listing state stays compared.
  assert.equal(pc.compareProbes([a, {...r, skillListing: {overBudget: true, skills: 30, budget: 100, unparsed: 0}}], {conds}).differ.includes('skillListing'), true);
});

// Review r8 Low-1: --model-free-only refuses an existing --ledger file and --run, before anything is laid out.
test('plan change 20 (review r8 Low-1): --model-free-only refuses an existing ledger and --run', (t) => {
  const d = fs.mkdtempSync('/private/var/tmp/s1919mf-');
  t.after(() => fs.rmSync(d, {recursive: true, force: true}));
  const ledger = path.join(d, 'ledger-x.jsonl'); fs.writeFileSync(ledger, '{}\n');
  const run = (extra) => spawnSync(process.execPath, [path.resolve(here, '../run-trial.mjs'), path.join(d, 'runs'), 'A', 'probe', '4', '--fixture', path.join(d, 'fx'), '--home-marker', path.join(d, 'h'), '--repo-marker', path.join(d, 'r'), '--model-free-only', '--config', cfg, ...extra], {encoding: 'utf8'});
  for (const extra of [['--ledger', ledger], ['--ledger', path.join(d, 'new.jsonl'), '--run']]) {
    const r = run(extra);
    assert.equal(r.status, 3, r.stderr);
    assert.match(r.stderr, /--model-free-only takes no --run/);
  }
  assert.ok(!fs.existsSync(path.join(d, 'runs')), 'nothing laid out');
});
