// Synthetic tests of screen-pair-judge.mjs (#1874; named pair-judge.mjs when it was used). No model call (run is used without --run, results are written by the test).
// Usage: node --test docs/evidence/shared-harness/test/screen-pair-judge.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {readPng, writePng, tiles, assignRounds, fableProblems, parseVerdict, prepare, run, combine, readResult, spentUsd, deliberationPrompts, LABELS, SAME} from '../screen-pair-judge.mjs';

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-pair-judge-')); t.after(() => fs.rmSync(d, {recursive: true, force: true})); return d; };

// An RGB PNG whose rows use filters 0..4 in turn (as a browser screenshot may), with a tEXt chunk.
function png(width, height) {
  const bpp = 3, stride = width * bpp, raw = Buffer.alloc(stride * height);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 37 + (i >> 5)) & 0xff;
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const ft = y % 5, row = raw.subarray(y * stride, (y + 1) * stride), up = y ? raw.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride), f = Buffer.alloc(stride + 1);
    f[0] = ft;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? row[x - bpp] : 0, b = up[x], c = x >= bpp ? up[x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c), pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      f[x + 1] = (row[x] - [0, a, b, (a + b) >> 1, pr][ft]) & 0xff;
    }
    rows.push(f);
  }
  // the IHDR of an encoded image, then a text chunk (dropped by tiles), the filtered rows and IEND (CRCs are not checked)
  const ihdr = writePng({width, color: 2, bpp, raw, keep: []}, 0, height).subarray(0, 8 + 25);
  const ch = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]); };
  return {raw, buf: Buffer.concat([ihdr, ch('tEXt', Buffer.from('Comment\0secret')), ch('IDAT', zlib.deflateSync(Buffer.concat(rows))), ch('IEND', Buffer.alloc(0))])};
}

test('tiles: rows of every filter are decoded; tiles cover the screen top to bottom; ancillary chunks are dropped', () => {
  const {raw, buf} = png(8, 23);
  assert.ok(readPng(buf).raw.equals(raw));
  const t = tiles(buf, 10);
  assert.equal(t.tiles.length, 3);
  assert.deepEqual(t.tiles.map((b) => readPng(b).height), [10, 10, 3]);
  assert.ok(Buffer.concat(t.tiles.map((b) => readPng(b).raw)).equals(raw));
  for (const b of t.tiles) assert.ok(!b.includes(Buffer.from('tEXt')) && !b.includes(Buffer.from('secret')));
  assert.equal(tiles(png(40, 60).buf, 10).tiles.length, 2, 'a tile is at least 1.25 x width high');
});

const items = (n) => Array.from({length: n}, (_, i) => ({id: `I${i}`, case: i % 2 ? 'c1' : 'c2'}));

test('assignRounds: rep2 shows every pair the other way round; ids and order differ by round; the seed fixes it', () => {
  const r = assignRounds(items(24), 's');
  const by = (k) => Object.fromEntries(Object.values(k).map((x) => [x.item, x.sides]));
  const a = by(r.rep1), b = by(r.rep2);
  for (const id of Object.keys(a)) { assert.equal(b[id].P, a[id].B); assert.equal(b[id].Q, a[id].A); assert.notEqual(a[id].A, a[id].B); }
  const firsts = Object.values(a).filter((s) => s.A === 'first').length;
  assert.ok(firsts > 4 && firsts < 20, 'rep1 sides are random');
  assert.equal(Object.keys(r.rep1).filter((p) => p in r.rep2).length, 0);
  assert.deepEqual(assignRounds(items(24), 's'), r);
  assert.notDeepEqual(assignRounds(items(24), 't'), r);
});

test('fable: refused without --allow-fable and an owner designation; other models need neither', () => {
  assert.equal(fableProblems({model: 'claude-fable-5-2'}).length, 2);
  assert.equal(fableProblems({model: 'claude-fable-5-2', allowFable: true}).length, 1);
  assert.equal(fableProblems({model: 'fable', ownerDesignation: 'x'}).length, 1);
  assert.deepEqual(fableProblems({model: 'claude-fable-5-2', allowFable: true, ownerDesignation: 'issue comment'}), []);
  assert.deepEqual(fableProblems({model: 'gpt-5.6-sol'}), []);
});

test('parseVerdict: the last JSON line with a known choice; other labels and malformed lines are not a verdict', () => {
  assert.deepEqual(parseVerdict('見た。\n{"choice":"A","reasons":"r"}', ['A', 'B']), {choice: 'A', reasons: 'r'});
  assert.deepEqual(parseVerdict(`{"choice":"${SAME}","reasons":"x"}\n`, ['P', 'Q']), {choice: SAME, reasons: 'x'});
  assert.equal(parseVerdict('{"choice":"A","reasons":"r"}', ['P', 'Q']), null);
  assert.equal(parseVerdict('{"choice":"A"}', ['A', 'B']), null);
  assert.equal(parseVerdict('nothing', ['A', 'B']), null);
});

function fixture(t) {
  const d = tmp(t), img = png(6, 9).buf;
  for (const f of ['d1n', 'd1w', 'a1n', 'a1w', 'd2n', 'd2w', 'a2n', 'a2w']) fs.writeFileSync(path.join(d, `${f}.png`), img);
  fs.writeFileSync(path.join(d, 'brief.md'), '# brief\n');
  const side = (p) => [{label: '狭幅', png: `${p}n.png`}, {label: '広幅', png: `${p}w.png`}];
  const manifest = {schema: 'asc-pair-judge-manifest/v1', question: 'Q?', briefs: {c: 'brief.md'},
    items: [{id: 'X1', case: 'c', first: side('d1'), second: side('a1')}, {id: 'X2', case: 'c', first: side('d2'), second: null}]};
  const out = path.join(d, 'pj');
  prepare({manifest, out, seed: 'seed', tileHeight: 5, base: d});
  return {d, out, manifest};
}

// A recorded launch as ASC host-session writes it.
function record(dir, round, judge, pid, choice, {cost = 0.1, host = 'claude', status = 'completed', text} = {}) {
  const o = path.join(dir, 'runs', round, judge, pid, 'a1', 'hs'); fs.mkdirSync(o, {recursive: true});
  fs.writeFileSync(path.join(o, 'status.json'), JSON.stringify({host, model: 'm', status}));
  fs.writeFileSync(path.join(o, 'result.txt'), text ?? `ok\n{"choice":"${choice}","reasons":"${judge} ${round}"}\n`);
  fs.writeFileSync(path.join(o, 'events.jsonl'), host === 'claude' ? JSON.stringify({type: 'result', total_cost_usd: cost, modelUsage: {'m-1': {}}}) : '');
}

test('prepare: per round a work directory with the brief and the tiles only; keys and prompts outside; a missing side is 画面なし', (t) => {
  const {out} = fixture(t);
  for (const round of ['rep1', 'rep2']) {
    const key = JSON.parse(fs.readFileSync(path.join(out, 'keys', `${round}.json`), 'utf8')).pairs;
    assert.equal(Object.keys(key).length, 2);
    for (const [pid, k] of Object.entries(key)) {
      const files = fs.readdirSync(path.join(out, 'work', round, pid)).sort();
      assert.ok(files.includes('brief.md'));
      assert.ok(files.every((f) => f === 'brief.md' || new RegExp(`^[${LABELS[round].join('')}]-w[12]-t\\d+\\.png$`).test(f)), files.join());
      const prompt = fs.readFileSync(path.join(out, 'prompts', round, `${pid}.txt`), 'utf8');
      assert.match(prompt, /Q\?/);
      assert.doesNotMatch(prompt, /X1|X2|d1|a1|first|second/);
      if (k.item === 'X2') assert.match(prompt, /画面なし/);
    }
  }
  assert.equal(fs.readdirSync(path.join(out, 'work')).sort().join(), 'rep1,rep2');
});

test('run: a Fable model is refused without the designation; without --run only the plan; the deliberation needs both judges', async (t) => {
  const {out} = fixture(t);
  await assert.rejects(run({dir: out, round: 'rep1', judge: 'f', host: 'claude', model: 'claude-fable-5-2', capUsd: 1, asc: 'x'}), /allow-fable/);
  const p = await run({dir: out, round: 'rep1', judge: 'f', host: 'claude', model: 'claude-fable-5-2', allowFable: true, ownerDesignation: 'ref', capUsd: 1, asc: 'x'});
  assert.equal(p.plan.length, 2); assert.equal(p.done, undefined);
  assert.ok(p.plan.every((x) => x.target.includes(path.join('work', 'rep1'))));
  assert.deepEqual(deliberationPrompts(out, 'f', 'c'), {prompts: {}, excluded: ['X1', 'X2']});
  for (const bad of [{capUsd: Number('x')}, {capUsd: 1, reserveUsd: -1}, {capUsd: 1, concurrency: 0}, {capUsd: 1, maxAttempts: 1.5}, {capUsd: 1, limit: 0}]) {
    await assert.rejects(run({dir: out, round: 'rep1', judge: 'c', host: 'codex', model: 'm', asc: 'x', ...bad}), /must be a positive/);
  }
});

test('combine: rep verdicts mapped through the keys; deliberation answers; same, split; usage limit and cost read from the records', (t) => {
  const {out} = fixture(t);
  const k1 = JSON.parse(fs.readFileSync(path.join(out, 'keys', 'rep1.json'), 'utf8')).pairs, k2 = JSON.parse(fs.readFileSync(path.join(out, 'keys', 'rep2.json'), 'utf8')).pairs;
  const pid = (k, item) => Object.keys(k).find((p) => k[p].item === item);
  const label = (k, p, which) => Object.keys(k[p].sides).find((l) => k[p].sides[l] === which);
  const X1 = [pid(k1, 'X1'), pid(k2, 'X1')], X2 = [pid(k1, 'X2'), pid(k2, 'X2')];
  // X1: f picks first twice, c picks second then same; after deliberation both pick first.
  record(out, 'rep1', 'f', X1[0], label(k1, X1[0], 'first')); record(out, 'rep2', 'f', X1[1], label(k2, X1[1], 'first'));
  record(out, 'rep1', 'c', X1[0], label(k1, X1[0], 'second'), {host: 'codex'}); record(out, 'rep2', 'c', X1[1], SAME, {host: 'codex'});
  // X2: both same twice; after deliberation f same, c second -> split.
  for (const j of ['f', 'c']) { record(out, 'rep1', j, X2[0], SAME, {host: j === 'c' ? 'codex' : 'claude'}); record(out, 'rep2', j, X2[1], SAME, {host: j === 'c' ? 'codex' : 'claude'}); }
  const dp = deliberationPrompts(out, 'c', 'f').prompts;
  assert.match(dp[X1[0]], /もう1人の評価者の第1回/);
  assert.match(dp[X1[0]], new RegExp(`P＝今回の[AB]`));
  record(out, 'deliberation', 'f', X1[0], label(k1, X1[0], 'first')); record(out, 'deliberation', 'c', X1[0], label(k1, X1[0], 'first'), {host: 'codex'});
  record(out, 'deliberation', 'f', X2[0], SAME); record(out, 'deliberation', 'c', X2[0], label(k1, X2[0], 'second'), {host: 'codex'});
  const c = combine(out, ['f', 'c']);
  assert.deepEqual(c.items.X1.judges.f, {rep1: 'first', rep2: 'first', initial: 'first', final: 'first', revised: false});
  assert.deepEqual(c.items.X1.judges.c, {rep1: 'second', rep2: 'same', initial: 'inconsistent', final: 'first', revised: false});
  assert.equal(c.items.X1.answer, 'first');
  assert.equal(c.items.X2.answer, 'split');
  assert.deepEqual(c.stats.answers, {first: 1, second: 0, same: 0, split: 1, missing: 0});
  assert.equal(c.stats.initialAgreement, 1, 'X2 (both same); X1 is first vs inconsistent'); assert.equal(c.stats.finalAgreement, 1);
  assert.deepEqual(c.stats.perJudge.c, {repConsistent: 1, inconsistent: 1, fromInconsistent: 1, revised: 1}, 'X1 decided from a swing; X2: same -> second is a revision');
  assert.ok(Math.abs(spentUsd(out) - 0.6) < 1e-9, 'only Claude records carry a cost');
  record(out, 'rep1', 'z', X2[0], null, {status: 'failed', cost: null, text: "You've hit your weekly limit · resets Dec 2"});
  assert.equal(readResult(path.join(out, 'runs', 'rep1', 'z', X2[0], 'a1', 'hs'), LABELS.rep1).usageLimit, true);
  record(out, 'rep1', 'q', X2[0], SAME, {text: '画面の「quota exceeded」の表示が分かりやすい\n{"choice":"同等","reasons":"rate limit exceeded の表示"}'});
  assert.equal(readResult(path.join(out, 'runs', 'rep1', 'q', X2[0], 'a1', 'hs'), LABELS.rep1).usageLimit, false, 'a completed reply quoting screen text');
  assert.ok(Math.abs(spentUsd(out, 0.25) - 0.95) < 1e-9, 'a Claude launch without a cost counts as the reserve');
  fs.rmSync(path.join(out, 'runs', 'deliberation', 'c', X1[0]), {recursive: true});
  const m = combine(out, ['f', 'c']).items.X1;
  assert.equal(m.answer, 'missing'); assert.equal(m.missingCause, 'not-run', 'no attempt: the round stopped, not a failed pair');
  record(out, 'deliberation', 'c', X1[0], null, {host: 'codex', status: 'failed', text: ''});
  fs.renameSync(path.join(out, 'runs', 'deliberation', 'c', X1[0], 'a1'), path.join(out, 'runs', 'deliberation', 'c', X1[0], 'a2'));
  record(out, 'deliberation', 'c', X1[0], null, {host: 'codex', status: 'failed', text: ''});
  assert.equal(combine(out, ['f', 'c']).items.X1.missingCause, 'exhausted');
  // a launch recorded (launch.json) without a host-session status counts as the reserve
  fs.mkdirSync(path.join(out, 'runs', 'rep2', 'y', 'p0', 'a1'), {recursive: true});
  fs.writeFileSync(path.join(out, 'runs', 'rep2', 'y', 'p0', 'a1', 'launch.json'), JSON.stringify({host: 'claude'}));
  assert.ok(Math.abs(spentUsd(out, 0.25) - 1.2) < 1e-9);
});

// A stand-in for ASC host-session that writes what the mode says (no model call).
function fakeAsc(d) {
  const f = path.join(d, 'fake-asc.mjs');
  fs.writeFileSync(f, `import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2), out = a[a.indexOf('--output-dir') + 1], mode = process.env.FAKE_MODE;
fs.mkdirSync(out); fs.appendFileSync(path.join(path.dirname(${JSON.stringify(f)}), 'launches.txt'), a[2] + String.fromCharCode(10));
const w = (n, x) => fs.writeFileSync(path.join(out, n), x);
if (mode === 'limit') { w('status.json', JSON.stringify({host: 'claude', status: 'failed', error: 'Claude did not return a successful session result'})); w('events.jsonl', JSON.stringify({type: 'result', is_error: true, result: "You've hit your weekly limit · resets Dec 2 at 10am"})); }
else if (mode === 'killed') { w('status.json', JSON.stringify({host: 'claude', status: 'failed', error: 'Host command timeout'})); w('events.jsonl', ''); }
else if (mode === 'codex') { w('status.json', JSON.stringify({host: 'codex', status: 'completed'})); w('events.jsonl', ''); w('result.txt', '{"choice":"同等","reasons":"x"}'); }
else if (mode === 'fable') { w('status.json', JSON.stringify({host: 'claude', status: 'completed'})); w('events.jsonl', JSON.stringify({type: 'result', total_cost_usd: 0.01, modelUsage: {'claude-fable-5-2': {}}})); w('result.txt', '{"choice":"同等","reasons":"x"}'); }
else { w('status.json', JSON.stringify({host: 'claude', status: 'completed'})); w('events.jsonl', JSON.stringify({type: 'result', total_cost_usd: 0.3, modelUsage: {m: {}}})); w('result.txt', '{"choice":"A","reasons":"x"}'); }
`);
  return f;
}
const launches = (d) => (fs.existsSync(path.join(d, 'launches.txt')) ? fs.readFileSync(path.join(d, 'launches.txt'), 'utf8').trim().split('\n').filter(Boolean).length : 0);

test('run --run: the cap stops before a launch that could pass it; a usage-limit reply stops the round; a killed launch costs the reserve; at most two attempts; an undesignated Fable result stops', async (t) => {
  const go = (out, d, mode, extra = {}) => run({dir: out, round: 'rep1', judge: 'j', host: 'claude', model: 'm', asc: fakeAsc(d), run: true, env: {...process.env, FAKE_MODE: mode}, ...extra});
  {
    const {d, out} = fixture(t);
    const r = await go(out, d, 'ok', {capUsd: 0.5, reserveUsd: 0.3});
    assert.equal(r.stop, 'cap'); assert.equal(launches(d), 1, fs.readFileSync(path.join(out, "runs/rep1/j", r.done[0].pid, "a1/launch.json"), "utf8")); assert.ok(Math.abs(r.spentUsd - 0.3) < 1e-9);
  }
  {
    const {d, out} = fixture(t);
    const r = await go(out, d, 'limit', {capUsd: 5, concurrency: 1});
    assert.equal(r.stop, 'usage-limit'); assert.equal(launches(d), 1, 'no launch after the usage-limit reply');
    await go(out, d, 'limit', {capUsd: 5, concurrency: 1});
    const again = await go(out, d, 'ok', {capUsd: 5, concurrency: 1});
    assert.equal(again.plan.length, 2, 'usage-limit replies do not use up the attempts');
    assert.equal(again.stop, null); assert.equal(launches(d), 4);
  }
  {
    const {d, out} = fixture(t);
    assert.equal((await go(out, d, 'ok', {capUsd: 5, reserveUsd: 0.2})).stop, 'reserve-exceeded');
    assert.equal(launches(d), 1);
  }
  {
    const {d, out} = fixture(t);
    const r = await go(out, d, 'ok', {capUsd: 5, model: 'claude-fable-5-2', allowFable: true, ownerDesignation: 'ref'});
    assert.equal(r.stop, 'model-mismatch'); assert.deepEqual(r.done[0].resolvedModels, ['m']);
    const again = await go(out, d, 'fable', {capUsd: 5, model: 'claude-fable-5-2', allowFable: true, ownerDesignation: 'ref'});
    assert.equal(again.plan.length, 2, 'a verdict of another model is not kept'); assert.equal(again.stop, null);
  }
  {
    const {d, out} = fixture(t);
    const r = await go(out, d, 'codex', {capUsd: 0.01, host: 'codex'});
    assert.equal(r.stop, null); assert.equal(launches(d), 2, 'Codex is not held by the USD cap');
  }
  {
    const {d, out} = fixture(t);
    const k1 = JSON.parse(fs.readFileSync(path.join(out, 'keys', 'rep1.json'), 'utf8')).pairs, k2 = JSON.parse(fs.readFileSync(path.join(out, 'keys', 'rep2.json'), 'utf8')).pairs;
    for (const j of ['f', 'c']) { for (const p of Object.keys(k1)) record(out, 'rep1', j, p, SAME); for (const p of Object.keys(k2)) record(out, 'rep2', j, p, SAME); }
    const r = await go(out, d, 'ok', {capUsd: 5, round: 'deliberation', judge: 'f', other: 'c'});
    assert.equal(r.stop, null); assert.equal(launches(d), 2);
    for (const p of Object.keys(k1)) assert.match(fs.readFileSync(path.join(out, 'prompts', 'deliberation', 'f', `${p}.txt`), 'utf8'), /もう1人の評価者の第2回/);
    assert.ok(fs.readFileSync(path.join(d, 'launches.txt'), 'utf8').includes(path.join('work', 'rep1')), 'the deliberation shows the rep1 screens');
  }
  {
    const {d, out} = fixture(t);
    const r = await go(out, d, 'killed', {capUsd: 5, reserveUsd: 0.4});
    assert.equal(r.stop, null); assert.equal(launches(d), 2); assert.ok(Math.abs(r.spentUsd - 0.8) < 1e-9, 'each killed launch counts as the reserve');
    await go(out, d, 'killed', {capUsd: 5, reserveUsd: 0.4});
    assert.equal(launches(d), 4);
    const third = await go(out, d, 'killed', {capUsd: 5, reserveUsd: 0.4});
    assert.equal(third.plan.length, 0, 'two attempts per pair'); assert.equal(launches(d), 4);
  }
  {
    const {d, out} = fixture(t);
    const r = await go(out, d, 'fable', {capUsd: 5});
    assert.equal(r.stop, 'fable-not-designated'); assert.equal(launches(d), 1);
  }
});
