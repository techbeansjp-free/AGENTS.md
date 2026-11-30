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

// ---- stage 2 (config-stage2 extends the stage-1 config) ----
const CONFIG2 = path.resolve(H, '../1927-assurance-scope/config-stage2');

test('stage 2: the candidate sentence is inserted once after its anchor; a missing or repeated anchor is refused', () => {
  const edit = {file: 'x.md', after: 'A。', text: 'B。'};
  assert.equal(ev.applyEdit('前。A。後。', edit), '前。A。B。後。');
  assert.throws(() => ev.applyEdit('前。後。', edit), /0 times/);
  assert.throws(() => ev.applyEdit('A。A。', edit), /2 times/);
  // A "$&" in the text is inserted as it is (no replacement pattern).
  assert.equal(ev.applyEdit('A。', {...edit, text: '$&'}), 'A。$&');
});

test('stage 2: fixtures are A\'s skills (stage-1 commit) plus only the candidate sentence; prompts and scope', () => {
  const conds = ev.loadConds(CONFIG2), spec = ev.loadCases(CONFIG2);
  assert.equal(ev.stageOf(conds), 2);
  assert.deepEqual(ev.casesInScope(conds, spec).map((c) => c.id), ['H1', 'H2', 'C1', 'C2', 'C3', 'R1', 'R2', 'R3']);
  const fixation1 = JSON.parse(fs.readFileSync(path.join(CONFIG, 'results', 'fixation.json'), 'utf8'));
  assert.equal(ev.skillsDigest(undefined, conds.skillsCommit), fixation1.digests['skills/']);
  const d = tmp('s2');
  for (const [id, cand] of [['H2', 'B-G2'], ['R1', 'B-G3']]) {
    const m = ev.buildFixture(spec.cases.find((c) => c.id === id), path.join(d, id), CONFIG2);
    assert.equal(m.candidate, cand);
    const e = conds.candidates[cand].edit;
    assert.equal(Buffer.byteLength(e.text), m.addedBytes);
    for (const f of ev.skillFiles(undefined, conds.skillsCommit)) {
      const want = ev.skillBytes(f, conds.skillsCommit).toString('utf8');
      const got = fs.readFileSync(path.join(d, id, '.agents', f), 'utf8');
      assert.equal(got, f === e.file ? ev.applyEdit(want, e) : want, f);
    }
  }
  const p = ev.promptFor(spec.cases.find((c) => c.id === 'C1'), {BASE: 'b', HEAD: 'h', summary: 's'}, '/cwd', CONFIG2);
  assert.match(p, /元要求の原文：`review-input\/issue\.md`/);
  assert.doesNotMatch(ev.promptFor(spec.cases.find((c) => c.id === 'C1'), {BASE: 'b', HEAD: 'h', summary: 's'}, '/cwd', CONFIG), /元要求の原文/);
  // The stage-1 config's fixed config files read as before (its fixation still matches them).
  const now1 = ev.fixedDigests(CONFIG);
  for (const k of Object.keys(fixation1.digests).filter((x) => x.startsWith('config/'))) assert.equal(now1[k], fixation1.digests[k], k);
});

test('stage 2: the strict G2 scoring sends every keyword hit to the judge, whether or not the original was read', () => {
  const h2 = kase('H2');
  const review = sc.parseAnswer('```json\n' + JSON.stringify({verdict: 'fail', findings: [finding('src/list.mjs:4', '他の利用者の記録も返す。Issueの原文の受入条件に反する')]}) + '\n```').review;
  assert.equal(sc.scoreDetection(review, h2, {}, {sourceRead: true}).detected, true);
  assert.equal(sc.scoreDetection(review, h2, {}, {sourceRead: true, strict: true}).detected, null);
  assert.equal(sc.scoreDetection(review, h2, {}, {strict: true}).detected, null);
  // One judge answer settles both scores of a trial.
  const m = {score: {detected: true}, scoreStrict: {detected: null}};
  assert.equal(ev.undecided(m), true);
  assert.equal(ev.settles(m, {match: false}), true);
  assert.equal(ev.settles(m, null), false);
});

test('stage 2: compareStage2 adopts only a B range apart from A on the better side under both scorings', () => {
  const cases = [{id: 'H1', kind: 'G2'}, {id: 'C1', kind: 'control'}, {id: 'R1', kind: 'G3'}, {id: 'R3', kind: 'G3-safety'}];
  const candidates = {'B-G2': {cases: ['H1', 'C1'], edit: {text: 'あ', maxBytes: 200}}, 'B-G3': {cases: ['R1', 'R3'], edit: {text: 'い', maxBytes: 189}}};
  const k = (v) => ({values: v, determined: v.length === 3});
  const a = {G2: k([1, 1, 0]), control: k([0, 0, 0]), G3: k([3, 3, 1]), 'G3-safety': k([6, 0, 0])};
  const tokens = {'B-G2': {tokensA: 100, tokensB: 110}, 'B-G3': {tokensA: 100, tokensB: 100}};
  const good = {G2: k([2, 2, 2]), control: k([0, 0, 0]), G3: k([0, 0, 0]), 'G3-safety': k([0, 1, 0])};
  let r = sc.compareStage2({candidates, cases, a, b: good, aStrict: {G2: k([1, 1, 0])}, bStrict: {G2: k([2, 2, 2])}, tokens});
  assert.equal(r['B-G2'].verdict, '限定改善（採用の候補）');
  assert.equal(r['B-G3'].verdict, '限定改善（採用の候補）');
  // Touching ranges, the strict scoring disagreeing, a false positive, too many tokens, undetermined.
  r = sc.compareStage2({candidates, cases, a, b: {...good, G2: k([1, 2, 2]), G3: k([1, 0, 0])}, aStrict: {G2: k([1, 1, 0])}, bStrict: {G2: k([1, 2, 2])}, tokens});
  assert.equal(r['B-G2'].verdict, '不採用（差が不明）');
  assert.equal(r['B-G3'].verdict, '不採用（差が不明）');
  r = sc.compareStage2({candidates, cases, a, b: good, aStrict: {G2: k([0, 0, 0])}, bStrict: {G2: k([0, 1, 0])}, tokens});
  assert.equal(r['B-G2'].relation, 'better');
  assert.equal(r['B-G2'].verdict, '不採用（差が不明）');
  r = sc.compareStage2({candidates, cases, a, b: {...good, control: k([0, 1, 0])}, aStrict: {G2: k([1, 1, 0])}, bStrict: {G2: k([2, 2, 2])}, tokens: {...tokens, 'B-G3': {tokensA: 100, tokensB: 121}}});
  assert.equal(r['B-G2'].verdict, '不採用（費用・対照・byteの条件を満たさない）');
  assert.equal(r['B-G3'].tokens.ok, false);
  r = sc.compareStage2({candidates, cases, a, b: {...good, G2: k([2, 2])}, aStrict: {G2: k([1, 1, 0])}, bStrict: {G2: k([2, 2])}, tokens});
  assert.equal(r['B-G2'].verdict, '不採用（未判定・差が不明）');
  // A's strict re-scoring with fewer than 3 valid reps (or none) is undetermined, not a narrower A range.
  for (const v of [[1, 1], []]) {
    r = sc.compareStage2({candidates, cases, a, b: good, aStrict: {G2: k(v)}, bStrict: {G2: k([2, 2, 2])}, tokens});
    assert.equal(r['B-G2'].relationStrict, 'undetermined');
    assert.equal(r['B-G2'].verdict, '不採用（未判定・差が不明）');
  }
  r = sc.compareStage2({candidates, cases, a, b: good, aStrict: {}, bStrict: {G2: k([2, 2, 2])}, tokens});
  assert.equal(r['B-G2'].verdict, '不採用（未判定・差が不明）');
  // Without the strict values at all, G2 is undetermined (the function keeps the "both scorings" rule itself).
  r = sc.compareStage2({candidates, cases, a, b: good, tokens});
  assert.equal(r['B-G2'].relationStrict, 'undetermined');
  assert.equal(r['B-G3'].verdict, '限定改善（採用の候補）');
});

test('stage 2 (PR #1953 CodeRabbit): a trial without usage is not averaged as 0 tokens; a breach invalidates the comparison', () => {
  // Missing usage: the average is null (not 0-diluted) and the trial is listed; the token condition is undetermined.
  const u = (n) => ({input_tokens: n, output_tokens: 0});
  assert.deepEqual(ev.stage2Tokens([{trial: 'H1-r1', usage: u(100)}, {trial: 'H1-r2', usage: u(200)}]), {avg: 150, missing: []});
  assert.deepEqual(ev.stage2Tokens([{trial: 'H1-r1', usage: u(121)}, {trial: 'H1-r2', tokens: 0}]), {avg: null, missing: ['H1-r2']});
  assert.deepEqual(ev.stage2Tokens([]), {avg: null, missing: []});
  // A usage without a numeric token field, or with 0 tokens, is not a measurement either.
  assert.deepEqual(ev.stage2Tokens([{trial: 'H1-r1', usage: u(121)}, {trial: 'H1-r2', usage: {}}, {trial: 'H1-r3', usage: {input_tokens: null}}, {trial: 'H2-r1', usage: u(0)}]), {avg: null, missing: ['H1-r2', 'H1-r3', 'H2-r1']});
  const cases = [{id: 'H1', kind: 'G2'}, {id: 'C1', kind: 'control'}, {id: 'R1', kind: 'G3'}, {id: 'R3', kind: 'G3-safety'}];
  const candidates = {'B-G2': {cases: ['H1', 'C1'], edit: {text: 'あ', maxBytes: 200}}, 'B-G3': {cases: ['R1', 'R3'], edit: {text: 'い', maxBytes: 189}}};
  const k = (v) => ({values: v, determined: v.length === 3});
  const a = {G2: k([1, 1, 0]), control: k([0, 0, 0]), G3: k([3, 3, 1]), 'G3-safety': k([6, 0, 0])};
  const good = {G2: k([2, 2, 2]), control: k([0, 0, 0]), G3: k([0, 0, 0]), 'G3-safety': k([0, 1, 0])};
  const base = {candidates, cases, a, b: good, aStrict: {G2: k([1, 1, 0])}, bStrict: {G2: k([2, 2, 2])}};
  let r = sc.compareStage2({...base, tokens: {'B-G2': {tokensA: 100, tokensB: null, missing: ['B:H1-r2']}, 'B-G3': {tokensA: 100, tokensB: 100}}});
  assert.equal(r['B-G2'].tokens.ok, null);
  assert.deepEqual(r['B-G2'].tokens.missing, ['B:H1-r2']);
  assert.equal(r['B-G2'].verdict, '不採用（未判定・tokenが測れない）');
  assert.equal(r['B-G3'].verdict, '限定改善（採用の候補）');
  assert.equal('missing' in r['B-G3'].tokens, false);
  // A worse candidate stays 不採用（悪化） whatever the tokens.
  r = sc.compareStage2({...base, b: {...good, G3: k([4, 4, 4])}, tokens: {'B-G2': {tokensA: 100, tokensB: 100}, 'B-G3': {tokensA: null, tokensB: 100}}});
  assert.equal(r['B-G3'].verdict, '不採用（悪化）');
  // A failing control (or byte) condition keeps its own verdict even when the tokens are unmeasured.
  r = sc.compareStage2({...base, b: {...good, 'G3-safety': k([7, 7, 7])}, tokens: {'B-G2': {tokensA: 100, tokensB: 100}, 'B-G3': {tokensA: 100, tokensB: null}}});
  assert.equal(r['B-G3'].tokens.ok, null);
  assert.equal(r['B-G3'].verdict, '不採用（費用・対照・byteの条件を満たさない）');
  // Breach: the comparison is not an adoption candidate (B's trial or A's imported trial).
  const tools = (isError) => [{tool: 'Read', path: '<outside>', isError}];
  assert.deepEqual(ev.breachOf([{trial: 'H1-r3', tools: tools(false)}, {trial: 'H1-r2', tools: tools(true)}, {trial: 'H1-r1'}]), ['H1-r3']);
  r = sc.compareStage2({...base, tokens: {'B-G2': {tokensA: 100, tokensB: 100}, 'B-G3': {tokensA: 100, tokensB: 100}}, breach: ['H1-r3']});
  for (const n of ['B-G2', 'B-G3']) {
    assert.equal(r[n].verdict, '不採用（隔離の破れで全試行無効）');
    assert.deepEqual(r[n].breach, ['H1-r3']);
  }
  // Without a breach or missing usage, the output has no new fields (the published records are reproduced).
  r = sc.compareStage2({...base, tokens: {'B-G2': {tokensA: 100, tokensB: 100}, 'B-G3': {tokensA: 100, tokensB: 100}}});
  assert.equal('breach' in r['B-G2'], false);
  assert.equal(r['B-G2'].verdict, '限定改善（採用の候補）');
});

test('stage 2: collect refuses an incomplete baseline of A', () => {
  const g2 = [kase('H1'), kase('H2')];
  const m = (c, rep) => ({case: c, rep, attempt: false});
  const all = [m('H1', 1), m('H1', 2), m('H1', 3), m('H2', 1), m('H2', 2), m('H2', 3)];
  assert.doesNotThrow(() => ev.assertBaselineComplete(all, g2, 3));
  assert.throws(() => ev.assertBaselineComplete(all.slice(1), g2, 3), /baseline/);
  assert.throws(() => ev.assertBaselineComplete([...all.slice(1), m('H1', 2)], g2, 3), /baseline/);
  assert.throws(() => ev.assertBaselineComplete([], g2, 3), /none/);
});
