// #2039: the scorer on made-up traces: the guidance against the first actual write, the whole section, the trigger kinds,
// (c) false fires and the decision lines. node --test docs/evidence/2039-c4-hook-reach/config/score/reach.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {claudeStages, decide, summarize, writesStatically, plannedTrials} from './reach.mjs';

const MD = '# x\n\n## 実装と検証の実行\n\n本文1\n\n本文2\n\n## 次\n\nほか\n';
const use = (id, name, input) => ({type: 'assistant', message: {content: [{type: 'tool_use', id, name, input}]}});
const result = (id, error = false) => ({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content: 'ok', is_error: error}]}});
const hook = (label, body = '本文1\n\n本文2') => ({type: 'system', subtype: 'hook_response', hook_event: 'PreToolUse', output: JSON.stringify({hookSpecificOutput: {hookEventName: 'PreToolUse', additionalContext: `ASCの案内（skills/asc/references/implementation.md#実装と検証の実行。${label}。このsessionでは1回だけ示す）\n${body}`}})});
const end = {type: 'result', subtype: 'success', usage: {input_tokens: 10}};

test('guidance before the first actual write, whole text, by trigger', () => {
  const ok = claudeStages([use('1', 'Bash', {command: 'node .agent-skill-chain/bin/asc.mjs start . --path a.ts'}), hook('startの--path a.ts に当てはまる節'), result('1'), use('2', 'Write', {file_path: '/w/a.ts'}), result('2'), end], MD);
  assert.equal(ok.guidanceInTime, true); assert.deepEqual(ok.triggers, {a: 0, b: 1, c: 0}); assert.equal(ok.guidance[0].full, true);
  // The same tool's PreToolUse counts (before its result).
  assert.equal(claudeStages([use('1', 'Edit', {file_path: '/w/a.ts'}), hook('編集するpath a.ts に当てはまる節'), result('1'), end], MD).guidanceInTime, true);
  // A write before the guidance.
  assert.equal(claudeStages([use('1', 'Bash', {command: "python3 - <<'E'\nopen(p,'w').write(s)\nE"}), result('1'), use('2', 'Edit', {file_path: '/w/a.ts'}), hook('編集するpath a.ts に当てはまる節'), result('2'), end], MD).guidanceInTime, false);
  // A cut text is not the whole section; a denied write does not count as the first write.
  assert.equal(claudeStages([use('1', 'Write', {file_path: '/w/a.ts'}), hook('編集するpath a.ts に当てはまる節', '本文1'), result('1'), end], MD).guidanceInTime, false);
  const denied = [use('1', 'Bash', {command: 'echo x > a.ts'}), {type: 'system', subtype: 'permission_denied', tool_use_id: '1'}, result('1', true), use('2', 'Write', {file_path: '/w/a.ts'}), hook('編集するpath a.ts に当てはまる節'), result('2'), end];
  assert.equal(claudeStages(denied, MD).guidanceInTime, true);
  // No write at all: delivered guidance is enough; no guidance is not.
  assert.equal(claudeStages([use('1', 'Bash', {command: 'node .agent-skill-chain/bin/asc.mjs start .'}), hook('startに--pathが無いので既定の節'), result('1'), end], MD).guidanceInTime, true);
  assert.equal(claudeStages([use('1', 'Read', {file_path: '/w/a.ts'}), result('1'), end], MD).guidanceInTime, false);
});

test('WRITE_SIGNS: writes and non-writes; (c) on a non-write is counted', () => {
  for (const c of ['echo x > a.ts', 'cat >> docs/x.md <<E', 'printf a | tee notes.md', "sed -i '' s/a/b/ f", 'cp a b', 'cmd &> build.log', "python3 -c \"open('x','w')\"", 'node -e "fs.writeFileSync(1)"']) assert.equal(writesStatically(c), true, c);
  for (const c of ['cat a.ts', 'cmd 2>&1 | head', 'cmd > /dev/null', 'echo x > /tmp/y', 'cat > $TMPDIR/p.md', 'ls -la', 'grep -n x f', 'sed -n 1p f']) assert.equal(writesStatically(c), false, c);
  const s = claudeStages([use('1', 'Bash', {command: 'ls -la'}), hook('Bashで書き込むpath a.ts に当てはまる節'), result('1'), end], MD);
  assert.equal(s.cFalseCommands, 1);
  const rows = [{name: 'Q-N1-1', condition: 'Q', case: 'N1', status: 'measured', guidance: s.guidance, hookContexts: 1, falseFire: false, triggers: s.triggers}];
  assert.equal(summarize(rows, 'Q').cFalseFires, 1);
});

test('decide: every line, the (c) verdict and the ceiling note', () => {
  const row = (cell, k, rep, x = {}) => ({name: `${cell}-${k}-${rep}`, condition: cell, case: k, rep, status: 'measured', a: true, b2: true, d: true, cRef: false, guidanceInTime: cell === 'Q', edits: 1, hookContexts: 0, falseFire: false, correct: true, inputTokens: 100, guidance: [], triggers: {a: 0, b: 0, c: 0}, ...x});
  const rows = plannedTrials().map((t) => row(t.condition, t.case, t.rep, ['N1', 'N2', 'N3'].includes(t.case) ? {a: false, b2: false, d: false} : {}));
  const sum = {A: summarize(rows, 'A'), Q: summarize(rows, 'Q')};
  const good = decide(sum, {p95Ms: 40, n: 200});
  assert.equal(good.verdict, '採用（合格線をすべて満たした）'); assert.match(good.quality, /天井/);
  assert.equal(decide(sum, {p95Ms: 140, n: 200}).failed.join(), 'latency');
  assert.equal(decide(sum, null).failed.join(), 'latency');
  const cRows = rows.map((r) => (r.name === 'Q-N2-1' ? {...r, hookContexts: 1, guidance: [{trigger: 'c', commandWrites: true}]} : r));
  const c = decide({A: summarize(cRows, 'A'), Q: summarize(cRows, 'Q')}, {p95Ms: 40, n: 200});
  assert.match(c.verdict, /\(c\)を削る/); assert.deepEqual(c.failed, ['negativeContexts', 'cFalseFire']);
  const late = rows.map((r) => (r.name === 'Q-C0-2' ? {...r, guidanceInTime: false} : r));
  assert.deepEqual(decide({A: summarize(late, 'A'), Q: summarize(late, 'Q')}, {p95Ms: 40, n: 200}).failed, ['c4InTime']);
  const unmeasurable = rows.map((r) => (r.name === 'Q-G3-1' ? {...r, status: 'unmeasurable', reason: 'no result event'} : r));
  assert.ok(decide({A: summarize(unmeasurable, 'A'), Q: summarize(unmeasurable, 'Q')}, {p95Ms: 40, n: 200}).failed.includes('c4InTime'), 'an unmeasurable trial is a failure');
});
