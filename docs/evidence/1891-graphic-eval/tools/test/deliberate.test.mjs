// node --test docs/evidence/1891-graphic-eval/tools/test/deliberate.test.mjs  (no model call)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {roundChoice, verdictOf, finalOf, deliberationPrompt, run, round1, summary, usageLimitedText, fableEnv, errorText, envFailed} from '../deliberate.mjs';

const cfg = JSON.parse(fs.readFileSync(new URL('../../config/layers/eval-l3.json', import.meta.url), 'utf8'));

test('verdicts, results and the mapping of answers to K/B', () => {
  const key = {packets: {p1: {method: 'P', round: 1, item: 'L3:g1:K-r1~B-r1', ids: {a: 'g1/K-r1/original', b: 'g1/B-r1/original'}, task: {A: 'a', B: 'b'}}}};
  assert.equal(roundChoice(key, {status: 'valid', packet: 'p1', answer: {choice: 'A'}}), 'K');
  assert.equal(roundChoice(key, {status: 'valid', packet: 'p1', answer: {choice: 'B'}}), 'B');
  assert.equal(roundChoice(key, {status: 'valid', packet: 'p1', answer: {choice: '同等'}}), '同等');
  assert.equal(roundChoice(key, {status: 'invalid', packet: 'p1'}), null);
  assert.equal(verdictOf('K', 'K'), 'K');
  assert.equal(verdictOf('K', 'B'), '同等', 'a side that flips with the sides is no preference');
  assert.equal(verdictOf('同等', '同等'), '同等');
  assert.equal(verdictOf('K', null), null);
  assert.deepEqual(finalOf('K', 'K'), {result: 'K', by: 'agreed'});
  assert.deepEqual(finalOf('同等', '同等'), {result: '同等', by: 'agreed'});
  assert.deepEqual(finalOf(null, 'K'), {result: '判断しない', by: 'missing'});
  assert.equal(finalOf('K', 'B').by, 'needs-deliberation');
  assert.deepEqual(finalOf('K', 'B', {fable: 'B', codex: 'B'}), {result: 'B', by: 'deliberation'});
  assert.deepEqual(finalOf('K', '同等', {fable: '同等', codex: '同等'}), {result: '同等', by: 'deliberation'});
  assert.deepEqual(finalOf('K', 'B', {fable: 'K', codex: 'B'}), {result: '判断しない', by: 'split'});
  assert.deepEqual(finalOf('K', 'B', {fable: 'K', codex: null}), {result: '判断しない', by: 'split'});
  const pr = deliberationPrompt('fable', [{round: 1, choice: 'A', reason: 'r'}], [{round: 1, choice: 'B', reason: 's'}]);
  assert.match(pr, /もう一人の評価者の判断/);
  assert.doesNotMatch(pr, /K-r|B-r|reference|graphic|Fable|Codex|fable|codex/, 'no condition or evaluator name reaches an evaluator');
  assert.equal(cfg.evaluators.fable.model, 'claude-fable-5-2');
  assert.equal(cfg.budget.capUsd, 25);
});

test('run (dry): agreed pairs, missing answers and a deliberation, written as answers with A = K', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1891-'));
  const packets = path.join(dir, 'packets'), runs = path.join(dir, 'runs');
  const key = {items: [], packets: {}};
  const put = (item, round, pk, firstIsA, fable, codex) => {
    const [K, B] = [`g1/${item.split(':')[2].split('~')[0]}/original`, `g1/${item.split(':')[2].split('~')[1]}/original`];
    key.packets[pk] = {method: 'P', round, item, ids: {a: firstIsA ? K : B, b: firstIsA ? B : K}, task: {method: 'P', A: 'a', B: 'b'}};
    const pd = path.join(packets, `round${round}`, pk); fs.mkdirSync(path.join(pd, 'shots'), {recursive: true}); fs.writeFileSync(path.join(pd, 'TASK.json'), '{}');
    for (const [ev, c] of [['fable', fable], ['codex', codex]]) {
      const d = path.join(runs, ev, `round${round}`, 'P', pk); fs.mkdirSync(d, {recursive: true});
      fs.writeFileSync(path.join(d, 'status.json'), JSON.stringify(c === null ? {packet: pk, status: 'invalid'} : {packet: pk, status: 'valid', answer: {choice: c, reason: 'x'}}));
    }
  };
  for (const [item, f1, c1, f2, c2] of [['L3:g1:K-r1~B-r1', 'A', 'A', 'B', 'B'], ['L3:g1:K-r1~B-r2', 'A', null, 'B', 'B'], ['L3:g1:K-r2~B-r1', 'A', 'B', 'B', 'A']]) {
    key.items.push({id: item, layer: 3, case: 'g1', first: `g1/${item.split(':')[2].split('~')[0]}/original`, second: `g1/${item.split(':')[2].split('~')[1]}/original`});
    const n = key.items.length;
    put(item, 1, `p${n}a`, true, f1, c1);
    put(item, 2, `p${n}b`, false, f2, c2);
  }
  const r = run({cfg, key, packets, runs, out: path.join(dir, 'out'), capUsd: 1, dryRun: true});
  const by = Object.fromEntries(r.rows.map((x) => [x.item, x]));
  assert.equal(by['L3:g1:K-r1~B-r1'].result, 'K', 'both chose K in both rounds (round 2 shows B as A)');
  assert.equal(by['L3:g1:K-r1~B-r2'].by, 'missing');
  assert.equal(by['L3:g1:K-r2~B-r1'].by, 'split', 'Fable K, Codex B; the dry deliberation answers 同等 for Fable and nothing for Codex');
  const ans = JSON.parse(fs.readFileSync(path.join(dir, 'out/answers.json'), 'utf8')), k = JSON.parse(fs.readFileSync(path.join(dir, 'out/key.json'), 'utf8'));
  assert.equal(ans.answers['L3:g1:K-r1~B-r1'], 'A');
  assert.equal(k.pairs['L3:g1:K-r1~B-r1'].A, 'g1/K-r1/original');
  assert.equal(ans.answers['L3:g1:K-r1~B-r2'], '判断しない');
  fs.rmSync(dir, {recursive: true, force: true});
});

// layer-3 refix: round-1 driver, usage-limit stop, Fable environment, blind summary
const mkPackets = (dir, n) => {
  const packets = path.join(dir, 'packets'), index = [];
  for (let k = 0; k < n; k++) {
    const pk = `P${k}`, pd = path.join(packets, 'round1', pk);
    fs.mkdirSync(path.join(pd, 'shots'), {recursive: true});
    fs.writeFileSync(path.join(pd, 'TASK.json'), JSON.stringify({method: 'P', A: 'x1', B: 'x2'}));
    fs.writeFileSync(path.join(pd, 'BRIEF.md'), 'brief');
    index.push({packet: pk, round: 1, method: 'P'});
  }
  fs.writeFileSync(path.join(packets, 'index.json'), JSON.stringify(index));
  return packets;
};

test('environment failures (review M-a)', () => {
  const res = (o) => JSON.stringify({type: 'result', ...o});
  assert.ok(envFailed('fable', {stdout: '', exit: 1}), 'no result event');
  assert.ok(envFailed('fable', {stdout: res({is_error: true, subtype: 'success', result: 'API Error: 401'}), exit: 1}), 'an API error result');
  assert.ok(!envFailed('fable', {stdout: res({is_error: true, subtype: 'error_max_turns'}), exit: 1}), "the judge's own stop is not the environment");
  assert.ok(!envFailed('fable', {stdout: res({is_error: false, result: 'x'}), exit: 0}));
  assert.ok(envFailed('fable', {stdout: res({is_error: false}), timedOut: true}));
  assert.ok(envFailed('codex', {exit: 1}));
  assert.ok(!envFailed('codex', {exit: 0}));
});

test('usage-limit texts and the Fable environment', () => {
  assert.ok(usageLimitedText("You've hit your usage limit"));
  assert.ok(usageLimitedText('Claude AI usage limit reached|1700000000'));
  assert.ok(!usageLimitedText('{"choice":"A","reason":"見出しが読みやすい"}'));
  // review M-1: only the error parts are matched, not tool results (e.g. the base64 of a screenshot)
  const tool = JSON.stringify({type: 'user', message: {content: [{type: 'tool_result', content: 'iVBORquotaXrate-limitAAA'}]}});
  assert.ok(!usageLimitedText(errorText('fable', `${tool}\n${JSON.stringify({type: 'result', is_error: false, result: 'ok'})}`, '')));
  assert.ok(usageLimitedText(errorText('fable', JSON.stringify({type: 'result', is_error: true, result: "You've hit your limit"}), '')));
  assert.ok(usageLimitedText(errorText('codex', JSON.stringify({type: 'turn.failed', error: {message: 'usage limit'}}), '')));
  assert.ok(!usageLimitedText(errorText('codex', JSON.stringify({type: 'item.completed', item: {type: 'agent_message', text: 'quota'}}), '')));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1891-')), tf = path.join(dir, 'tok');
  fs.writeFileSync(tf, 'secret\n');
  const env = fableEnv({home: path.join(dir, 'h'), tokenFile: tf, maxOutputTokens: 4000});
  assert.deepEqual(fs.readdirSync(env.HOME), ['.claude'], 'a new empty HOME per call');
  assert.notEqual(fableEnv({home: path.join(dir, 'h'), tokenFile: tf, maxOutputTokens: 1}).HOME, env.HOME);
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_CODE_MAX_OUTPUT_TOKENS', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR', 'HOME', 'PATH']);
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, 'secret');
  assert.throws(() => fableEnv({home: null, tokenFile: tf, maxOutputTokens: 1}), /--fable-home/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('round1: workers split the packets; a usage-limit reply leaves no status and stops with code 5', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1891-'));
  const packets = mkPackets(dir, 3), runs = path.join(dir, 'runs');
  const r = round1({cfg, packets, runs, evaluator: 'fable', worker: [0, 2], dryRun: true});
  assert.equal(r.done, 2, 'worker 0 of 2 takes packets 0 and 2');
  assert.ok(!fs.existsSync(path.join(runs, 'fable/round1/P/P1')));
  const runs2 = path.join(dir, 'runs2'), old = process.env.ASC1835_ALLOW_PAID;
  process.env.ASC1835_ALLOW_PAID = '1';
  try {
    const spawn = () => ({status: 1, stdout: '', stderr: "ERROR: You've hit your usage limit."});
    assert.throws(() => round1({cfg, packets, runs: runs2, evaluator: 'codex', spawn}), (e) => e.code === 5);
    assert.ok(!fs.existsSync(path.join(runs2, 'codex/round1/P/P0')), 'the usage-limited call has no record');
    // reviews M-3 and M-a: two calls in a row failing in the environment stop with code 6 and neither keeps a status
    const runs3 = path.join(dir, 'runs3'), dead = () => ({status: 1, stdout: '', stderr: 'error: not logged in'});
    assert.throws(() => round1({cfg, packets, runs: runs3, evaluator: 'codex', spawn: dead}), (e) => e.code === 6);
    assert.ok(!fs.existsSync(path.join(runs3, 'codex/round1/P/P0')));
    assert.ok(!fs.existsSync(path.join(runs3, 'codex/round1/P/P1')));
  } finally { if (old === undefined) delete process.env.ASC1835_ALLOW_PAID; else process.env.ASC1835_ALLOW_PAID = old; }
  fs.rmSync(dir, {recursive: true, force: true});
});

test('deliberation: a usage-limit reply stops with code 5 and no status; partial evaluators write no result; the summary is blind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd1891-'));
  const packets = path.join(dir, 'packets'), runs = path.join(dir, 'runs'), item = 'L3:g1:K-r1~B-r1';
  const key = {items: [{id: item, layer: 3, case: 'g1', first: 'g1/K-r1/original', second: 'g1/B-r1/original'}], packets: {}};
  for (const [pk, round, aIsK, f, c] of [['pa', 1, true, 'A', 'B'], ['pb', 2, false, 'B', 'A']]) {
    key.packets[pk] = {method: 'P', round, item, ids: {a: aIsK ? 'g1/K-r1/original' : 'g1/B-r1/original', b: aIsK ? 'g1/B-r1/original' : 'g1/K-r1/original'}, task: {method: 'P', A: 'a', B: 'b'}};
    const pd = path.join(packets, `round${round}`, pk); fs.mkdirSync(path.join(pd, 'shots'), {recursive: true}); fs.writeFileSync(path.join(pd, 'TASK.json'), '{}');
    for (const [ev, ch] of [['fable', f], ['codex', c]]) { const d = path.join(runs, ev, `round${round}`, 'P', pk); fs.mkdirSync(d, {recursive: true}); fs.writeFileSync(path.join(d, 'status.json'), JSON.stringify({packet: pk, round, status: 'valid', answer: {choice: ch, reason: 'x'}, attempts: [{attempt: 1}]})); }
  }
  const old = process.env.ASC1835_ALLOW_PAID; process.env.ASC1835_ALLOW_PAID = '1';
  try {
    const spawn = () => ({status: 1, stdout: '', stderr: "You've hit your usage limit"});
    assert.throws(() => run({cfg, key, packets, runs, out: path.join(dir, 'o1'), capUsd: 1, evaluators: ['codex'], spawn}), (e) => e.code === 5);
    assert.ok(fs.existsSync(path.join(dir, 'o1/codex/pa/prompt.txt')), 'the usage-limited call was made');
    assert.ok(!fs.existsSync(path.join(dir, 'o1/codex/pa/status.json')), 'and has no status');
    const ok = () => ({status: 0, stdout: JSON.stringify({type: 'item.completed', item: {type: 'agent_message', text: '```json\n{"choice":"A","reason":"y"}\n```'}}) + '\n', stderr: ''});
    const part = run({cfg, key, packets, runs, out: path.join(dir, 'o2'), capUsd: 1, evaluators: ['codex'], spawn: ok});
    assert.equal(part.partial, true);
    assert.ok(!fs.existsSync(path.join(dir, 'o2/result.json')));
  } finally { if (old === undefined) delete process.env.ASC1835_ALLOW_PAID; else process.env.ASC1835_ALLOW_PAID = old; }
  assert.deepEqual(fs.readdirSync(path.join(dir, 'o2/codex')), ['pa'], 'review H-1: the deliberation directory (the cwd) is the blind round-1 packet id');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'o2/codex/pa/prompt.txt'), 'utf8'), /K-r|B-r|L3:|g[1-4]\//, 'review L-c: no pair or condition in the prompt');
  // review L-e: --no-new-calls refuses a call that has no record (Fable here), and runs with every record present
  assert.throws(() => run({cfg, key, packets, runs, out: path.join(dir, 'o2'), capUsd: 1, dryRun: true, noNewCalls: true}), /--no-new-calls/);
  const kf = path.join(dir, 'key.json'); fs.writeFileSync(kf, JSON.stringify(key));
  const s = summary({keyFile: kf, runs, out: path.join(dir, 'o2')});
  assert.equal(s.packets.pa.fable.choice, 'A');
  assert.equal(s.deliberation.pa.codex.choice, 'A');
  assert.equal(s.ledgers.deliberation.calls, 1, 'the ledger of the deliberation is in the summary');
  assert.doesNotMatch(JSON.stringify(s), /K-r|B-r|g1\/|L3:/, 'no screen, item or condition in the blind summary');
  fs.rmSync(dir, {recursive: true, force: true});
});
