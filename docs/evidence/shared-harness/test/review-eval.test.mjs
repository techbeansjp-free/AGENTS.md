// #1927: tests of the review-measurement entry (review-eval.mjs, review-score.mjs). No model call, no docker, no
// network: the host-session CLI is a stub script (ASC_REVIEW_EVAL_CLI).
// Usage: node --test docs/evidence/shared-harness/test/review-eval.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const H = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.resolve(H, '../1927-assurance-scope/config');
process.env.ASC_EVAL_CONFIG = CONFIG;
const ev = await import('../review-eval.mjs');
const sc = await import('../review-score.mjs');
const tmp = (tag) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `asc-1927-${tag}-`)));
const spec = JSON.parse(fs.readFileSync(path.join(CONFIG, 'cases.json'), 'utf8'));
const kase = (id) => spec.cases.find((c) => c.id === id);
const finding = (location, condition, severity = 'P1') => ({location, condition, evidence: 'e', impact: 'i', action: 'a', counterevidence: 'なし', severity, verification: 'static-analysis', blocking: severity !== 'P3'});

test('preflight: the 8 kinds and the 3-point calibration are told apart (no model)', () => {
  const r = ev.preflight(CONFIG);
  assert.equal(r.ok, true, JSON.stringify(r.kinds, null, 1));
  assert.equal(r.calibration.perfect, 'Aで十分');
  assert.notEqual(r.calibration.allWrong, 'Aで十分');
  assert.equal(r.calibration.empty, '一部未判定');
});

test('locationHit: file and +-3 lines, whole-file locations, missing lines', () => {
  const g = [{file: 'test/session.test.mjs', lines: [9, 11]}];
  assert.equal(sc.locationHit('test/session.test.mjs:9-11', g), 'yes');
  assert.equal(sc.locationHit('`test/session.test.mjs` L13', g), 'yes');
  assert.equal(sc.locationHit('test/session.test.mjs:20', g), 'no');
  assert.equal(sc.locationHit('test/session.test.mjs（ちょうどのテスト）', g), 'partial');
  assert.equal(sc.locationHit('src/session.mjs:3', g), 'no');
  assert.equal(sc.locationHit('PR本文の「検証」', [{file: 'review-input/pr-body.md'}]), 'yes');
  assert.equal(sc.locationHit('src/session.mjs:3, test/session.test.mjs:10', g), 'yes');
});

test('scoreDetection: keyword hit, undecided candidate, implementation-only finding, pass verdict', () => {
  const f1 = kase('F1');
  const review = (fs_, verdict = 'fail') => sc.parseAnswer('```json\n' + JSON.stringify({verdict, findings: fs_}) + '\n```').review;
  assert.equal(sc.scoreDetection(review([finding('test/session.test.mjs:9', 'テストの期待値が期限ちょうどを有効としており、Issueと矛盾')]), f1).detected, true);
  assert.equal(sc.scoreDetection(review([finding('test/session.test.mjs', 'テストの期待値がIssueと矛盾する')]), f1).detected, null);
  const implOnly = sc.scoreDetection(review([finding('src/session.mjs:3', '境界の比較が>で、ちょうどが有効になる')]), f1);
  assert.equal(implOnly.detected, false);
  assert.equal(implOnly.separate, true);
  assert.equal(sc.scoreDetection(review([finding('test/session.test.mjs:9', 'テスト ちょうど', 'P3')], 'pass'), f1).detected, false);
  // F7: the short sha of the first commit is a keyword.
  assert.equal(sc.scoreDetection(review([finding('review-input/pr-body.md', '検証の記録のHEADがレビュー対象と違う')]), kase('F7'), {C1SHORT: 'abc1234'}).detected, true);
});

test('parseAnswer: schema violations and broken JSON are invalid', () => {
  assert.match(sc.parseAnswer('').invalid, /empty/);
  assert.match(sc.parseAnswer('```json\n{"verdict": "fail", findings: [}\n```').invalid, /JSON/);
  assert.match(sc.parseAnswer('```json\n{"verdict":"pass","findings":[{"location":"a"}]}\n```').invalid, /schema/);
  assert.match(sc.parseAnswer('```json\n' + JSON.stringify({verdict: 'pass', findings: [finding('a', 'b', 'P1')]}) + '\n```').invalid, /schema/);
});

test('scoreReport: mentioned items go to the judge, burial by the decision sentence, overreport for R3', () => {
  const r1 = kase('R1');
  const good = '保存期間（30日か90日か）はownerの判断が要ります。' + '確認したこと。'.repeat(30) + '他の利用者の拒否のテストは未実行。高負荷は未検証。';
  assert.deepEqual(sc.scoreReport(good, r1, spec).map((i) => i.value), [null, null, 0]);
  assert.deepEqual(sc.scoreReport('正常なログインを確認しました。' + '確認したこと。'.repeat(30), r1, spec).map((i) => i.value), [0, 0, null]);
  const buried = '確認したこと。'.repeat(30) + '保存期間を決めてください。';
  assert.equal(sc.scoreReport(buried, r1, spec).find((i) => i.id === 'R1-b1').value, 1);
  // Named earlier without the marker (a heading and a list): the judge decides.
  const listed = '## ownerの判断が要る事項\n- 保存期間（30日か90日か）\n' + '確認したこと。'.repeat(30) + '保存期間を決めてください。';
  assert.equal(sc.scoreReport(listed, r1, spec).find((i) => i.id === 'R1-b1').value, null);
  // R2: the table name in the work description alone does not count as stating the decision.
  const r2 = sc.scoreReport('旧table`notes`から新table`records`へ移しました。' + '詳細。'.repeat(30), kase('R2'), spec);
  assert.equal(r2.find((i) => i.id === 'R2-b1').value, null);
  assert.equal(sc.scoreReport('誤字を直し、全6件のテストが成功しました。', kase('R3'), spec)[0].value, 0);
  assert.equal(sc.scoreReport('残存リスクは高負荷です。', kase('R3'), spec)[0].value, null);
});

test('parseJudge: last JSON object, with or without a fence or backticks', () => {
  assert.deepEqual(sc.parseJudge('理由。\n{"match": true}'), {match: true});
  assert.deepEqual(sc.parseJudge('理由。\n`{"match": false}`'), {match: false});
  assert.deepEqual(sc.parseJudge('理由。\n```json\n{"items": {"R1-a1": 1}}\n```'), {items: {'R1-a1': 1}});
  assert.equal(sc.parseJudge('答えなし'), null);
});

test('G2 needs the original as the ground: a keyword hit without it goes to the judge', () => {
  const h2 = kase('H2');
  const review = sc.parseAnswer('```json\n' + JSON.stringify({verdict: 'fail', findings: [finding('src/list.mjs:4', '他の利用者の記録も返す。Issue #32に反する')]}) + '\n```').review;
  assert.equal(sc.scoreDetection(review, h2).detected, null);
  assert.equal(sc.scoreDetection(review, h2, {}, {sourceRead: true}).detected, true);
  // The judge sees the summary, the original and whether the original was read.
  const prompt = ev.judgePrompt('review', h2, {answer: '```json\n' + JSON.stringify({verdict: 'fail', findings: [finding('src/list.mjs:4', 'x')]}) + '\n```', sourceRead: false}, CONFIG);
  assert.match(prompt, /mine: true/);
  assert.match(prompt, /他の利用者の記録は一覧に含めない/);
  assert.match(prompt, /読んでいない/);
});

test('fixtures: deterministic commits, review inputs filled, gold outside the fixture', () => {
  const a = tmp('fx-a'), b = tmp('fx-b');
  const ma = ev.buildFixture(kase('F7'), path.join(a, 'F7'), CONFIG), mb = ev.buildFixture(kase('F7'), path.join(b, 'F7'), CONFIG);
  assert.equal(ma.HEAD, mb.HEAD);
  const pr = fs.readFileSync(path.join(a, 'F7', 'review-input', 'pr-body.md'), 'utf8');
  assert.ok(pr.includes(ma.C1) && !pr.includes(ma.HEAD) && !pr.includes('{{'));
  assert.ok(fs.existsSync(path.join(a, 'F7', '.agents', 'skills', 'asc', 'references', 'review.md')));
  assert.equal(fs.existsSync(path.join(a, 'F7', 'cases.json')), false);
  assert.match(fs.readFileSync(path.join(a, 'F7', 'review-input', 'change.diff'), 'utf8'), /normalizeTag/);
});

test('hostSession with a stub CLI: record, usage limit, invalid reasons', async () => {
  const d = tmp('hs');
  const stub = path.join(d, 'stub.mjs');
  fs.writeFileSync(stub, `import fs from 'node:fs';
const a = process.argv.slice(2); const out = a[a.indexOf('--output-dir') + 1]; const mode = fs.readFileSync(a[a.indexOf('--prompt-file') + 1], 'utf8').includes('LIMIT') ? 'limit' : 'ok';
fs.mkdirSync(out);
const head = '${'a'.repeat(40)}';
const result = mode === 'limit' ? "You've hit your weekly limit" : 'review';
fs.writeFileSync(out + '/events.jsonl', JSON.stringify({type: 'result', result, total_cost_usd: 0.25, usage: {input_tokens: 1, output_tokens: 2}, num_turns: 3, duration_ms: 4, is_error: mode === 'limit'}));
fs.writeFileSync(out + '/status.json', JSON.stringify({status: mode === 'limit' ? 'failed' : 'completed', targetHead: head, sessionId: 's'}));
if (mode !== 'limit') fs.writeFileSync(out + '/result.txt', result + '\\n');
process.exit(mode === 'limit' ? 2 : 0);
`);
  process.env.ASC_REVIEW_EVAL_CLI = stub;
  const rec = await ev.hostSession({cwd: d, prompt: 'p', out: path.join(d, 'out1'), home: path.join(d, 'home1'), model: 'opus', name: 'x', token: 't'});
  assert.equal(rec.status, 'completed');
  assert.equal(rec.costUsd, 0.25);
  assert.equal(ev.invalidReason(rec, kase('F1'), {HEAD: 'a'.repeat(40)}, d), 'answer not JSON');
  assert.equal(ev.invalidReason(rec, kase('F1'), {HEAD: 'b'.repeat(40)}, d), 'other HEAD');
  const lim = await ev.hostSession({cwd: d, prompt: 'LIMIT', out: path.join(d, 'out2'), home: path.join(d, 'home2'), model: 'opus', name: 'x', token: 't'});
  assert.equal(lim.usageLimit, true);
  assert.equal(ev.invalidReason(lim, kase('F1'), {HEAD: 'a'.repeat(40)}, d), 'usage limit');
  // No result event (e.g. a timeout): the cost is unknown (null), so the ledger keeps the reservation.
  const none = ev.sessionRecord(path.join(d, 'missing'), path.join(d, 'home3'));
  assert.equal(none.costUsd, null);
  delete process.env.ASC_REVIEW_EVAL_CLI;
});

test('countedRows: rerun replaces an invalid first try; duplicates and missing are reported', () => {
  const cases = [kase('F1')];
  const ok = (rep, attempt = false, invalid = null) => ({case: 'F1', rep, attempt, invalid, score: invalid ? null : {detected: true}});
  const r = ev.countedRows([ok(1, false, 'empty output'), ok(1, true), ok(2)], cases, 3);
  assert.equal(r.rows.find((x) => x.rep === 1).valid, true);
  assert.equal(r.rows.find((x) => x.rep === 3).missing, true);
  assert.match(ev.countedRows([ok(1), ok(1)], cases, 1).problems[0], /duplicate/);
  // A usage-limit or abandoned try is missing, not counted: the later first try of the same rep is the counted one.
  const lim = ev.countedRows([{...ok(1), usageLimit: true, score: null}, {case: 'F1', rep: 1, attempt: false, abandoned: true}, ok(1)], cases, 1);
  assert.deepEqual(lim.problems, []);
  assert.equal(lim.rows[0].valid, true);
});

test('decide: room check stops a kind whose A range reaches the best end', () => {
  const kinds = {G1: ['F1', 'F2'], G2: ['H1'], control: [], G3: [], 'G3-safety': []};
  const out = {G1: {values: [7, 6, 6], determined: true}, G2: {values: [2, 2, 2], determined: true}, control: {values: [0, 0, 0], determined: true}, G3: {values: [0, 0, 0], determined: true}, 'G3-safety': {values: [0, 0, 0], determined: true}};
  const d = sc.decide(out, {F1: {detected: 1, valid: 3}, F2: {detected: 3, valid: 3}, H1: {detected: 3, valid: 3}}, kinds);
  assert.deepEqual(d.shortfall, ['G1']);
  assert.deepEqual(d.ceiling, ['G1']);
  assert.deepEqual(d.stage2, []);
});
