// #1870 構造判定器の決定論的な単体テスト。モデル呼出し・外部通信なし。
// 使い方: node --test docs/evidence/1870-ad-matrix-judge/judge.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge, compare, validate, gitResolver, MAX_SIZE, MAX_ALTERNATIVES, MODEL_SCHEMA, SCOPE_NOTE } from './judge.mjs';
import { fromCases } from './from-cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(fs.readFileSync(path.join(here, '../1869-ad-contract/cases.json'), 'utf8'));
const { entries, comparisons, notApplicable } = fromCases(cases);
const SHA = cases.base;

// 小さな妥当モデル。matrixは行=FR、列=DP。対はi番目どうし。
function model(matrix, extra = {}) {
  const n = matrix.length;
  const k = [...matrix[0]].length;
  const m = {
    schema: MODEL_SCHEMA,
    id: 'T',
    kind: 'design-matrix',
    targetSha: SHA,
    level: 'L0',
    frs: Array.from({ length: n }, (_, i) => ({ id: `FR${i + 1}`, text: `機能${i + 1}`, source: 'approved' })),
    dps: Array.from({ length: k }, (_, j) => ({ id: `DP${j + 1}`, text: `設計${j + 1}` })),
    matrix,
    evidence: [{ id: 'E1', kind: 'test', path: 'test/x.test.mjs', sha: SHA, name: 't' }],
    matrixEvidence: ['E1'],
    cells: {},
    pairing: { pairs: Array.from({ length: Math.min(n, k) }, (_, i) => [`FR${i + 1}`, `DP${i + 1}`]), basis: '合成' },
  };
  matrix.forEach((row, i) => [...row].forEach((ch, j) => ch === '?' && (m.cells[`FR${i + 1}/DP${j + 1}`] = { reason: '未読' })));
  return { ...m, ...extra };
}
const clone = (v) => structuredClone(v);
const eff = (ch) => ch === 'X';

// 結果の三角形が「対を保った同時の並べ替え」で、上三角にXがないこと。
function assertTriangular(m, r) {
  const t = r.triangular;
  const pairOf = new Map(m.pairing.pairs);
  assert.deepEqual(t.dps, t.frs.map((f) => pairOf.get(f)), '対を保つ');
  assert.deepEqual([...t.frs].sort(), m.frs.map((f) => f.id).sort(), 'FRの置換');
  const fi = new Map(m.frs.map((f, i) => [f.id, i]));
  const di = new Map(m.dps.map((d, j) => [d.id, j]));
  t.rows.forEach((row, a) =>
    [...row].forEach((ch, b) => {
      assert.equal(ch, [...m.matrix[fi.get(t.frs[a])]][di.get(t.dps[b])], 'セルを変えない');
      if (b > a) assert.ok(!eff(ch) && ch !== '?', `上三角に影響: ${t.frs[a]}/${t.dps[b]}`);
    }),
  );
}

test('#1869 cases.jsonの行列52件すべてが構造の期待値と一致する', () => {
  assert.equal(entries.length, 52);
  for (const e of entries) {
    const r = judge(e.model);
    assert.equal(r.valid, true, `${e.label}: ${r.errors}`);
    assert.equal(r.structure, e.expected.structure, e.label);
    assert.equal(r.note, SCOPE_NOTE);
    assert.equal(r.syntheticEvidence, true, `${e.label}: 合成の根拠であることを出す`);
    for (const key of ['design', 'pass', 'passed', 'ok']) assert.equal(r[key], undefined, `${e.label}: 設計判断・合格を出さない`);
    if (r.triangular) assertTriangular(e.model, r);
    if (e.expected.cycles) assert.deepEqual(r.cycles.map((c) => c.dps), e.expected.cycles, e.label);
    if (e.expected.bounds) assert.deepEqual(r.bounds, e.expected.bounds, e.label);
    if (e.expected.partial !== undefined) assert.equal(r.partial, e.expected.partial, e.label);
    if (e.expected.order) {
      // cases.jsonの順序も有効な順序であること（完全一致は求めない）
      const pos = new Map(e.expected.order.map((dp, i) => [dp, i]));
      e.model.matrix.forEach((row, i) => [...row].forEach((ch, j) => i !== j && ch === 'X' && assert.ok(pos.get(`DP${j + 1}`) < pos.get(`DP${i + 1}`), e.label)));
    }
  }
});

test('AD-C：正当な結合を0化せず、未説明のXを候補として出す（構造の出力だけ）', () => {
  const get = (label) => judge(entries.find((e) => e.label === label).model);
  const keys = (list) => list.map((o) => `${o.fr}/${o.dp}`);
  assert.deepEqual(keys(get('AD-C02 main').offDiagonal), ['FR1/DP2', 'FR2/DP1'], '要求由来の結合を残す');
  assert.deepEqual(keys(get('AD-C15 main').unexplainedX), ['FR1/DP2'], '根拠区分が未宣言のXを候補にする');
  assert.ok(keys(get('AD-C04 flip').unexplainedX).includes('FR2/DP3'));
  assert.deepEqual(get('AD-C08 main').offDiagonal, [], '対角でも合格と出さない（設計判断の欄がない）');
  assert.equal(get('AD-S09').offDiagonal, null, '対が未確定なら非対角を出さない');
  assert.equal(get('AD-S09').unexplainedX, null);
});

test('AD-S13は粒度が変わったので比較不能、AD-S14は設計行列ではない', () => {
  for (const c of comparisons) {
    const r = compare(c.before, c.after);
    assert.equal(r.structure, c.expected.structure);
    assert.equal(r.comparable, false);
    assert.equal(r.after.structure, 'uncoupled', 'afterはuncoupledでも改善と比較しない');
  }
  for (const c of notApplicable) assert.equal(judge(c.model).structure, c.expected.structure);
});

test('?を0へ変換しない（AD-S15）：?を0にした行列とは別の結果になる', () => {
  const unknown = judge(model(['X?', '?X']));
  const zero = judge(model(['X0', '0X']));
  assert.equal(unknown.structure, 'undetermined');
  assert.deepEqual(unknown.bounds, ['uncoupled', 'coupled']);
  assert.equal(unknown.unknowns.length, 2);
  assert.equal(unknown.unknowns[0].reason, '未読');
  assert.equal(zero.structure, 'uncoupled');
  // 循環が既知のXで確定する部分確定と、?で全体未判定の区別
  const partial = judge(model(['XX?', 'XX0', '00X']));
  assert.equal(partial.structure, 'coupled');
  assert.equal(partial.partial, true);
  assert.equal(partial.unknownCount, 1);
});

test('対を保った同時の並べ替えで三角化し、対を組み替えた並べ替えはしない', () => {
  // 列の順を入れ替えても、対を宣言すれば同じ構造と順序になる
  const base = model(['X0X', 'XX0', '00X']);
  const shuffled = clone(base);
  shuffled.dps = [base.dps[2], base.dps[0], base.dps[1]];
  shuffled.matrix = base.matrix.map((r) => r[2] + r[0] + r[1]);
  const a = judge(base);
  const b = judge(shuffled);
  assert.equal(a.structure, 'decoupled');
  assert.deepEqual(b.order, a.order);
  assert.deepEqual(b.triangular, a.triangular);
  assertTriangular(shuffled, b);
  // 行の順を入れ替えても同じ
  const rows = clone(base);
  rows.frs = [base.frs[1], base.frs[2], base.frs[0]];
  rows.matrix = [base.matrix[1], base.matrix[2], base.matrix[0]];
  assert.deepEqual(judge(rows).order, a.order);
  // 順序が一意でない行列でも、行の並べ方によらずFRのIDの順で決まる
  const tie = model(['X00', 'XX0', '00X']);
  const tieRows = clone(tie);
  tieRows.frs = [tie.frs[2], tie.frs[0], tie.frs[1]];
  tieRows.matrix = [tie.matrix[2], tie.matrix[0], tie.matrix[1]];
  assert.deepEqual(judge(tieRows).order, judge(tie).order);
  assert.deepEqual(judge(tieRows).triangular, judge(tie).triangular);
  // 対角欠落（AD-S08）は、対を組み替えれば三角になる行列でもinvalid-pairingのまま
  const s08 = judge(model(['XX', 'X0']));
  assert.equal(s08.structure, 'invalid-pairing');
  const swapped = judge(model(['XX', 'X0'], { pairing: { pairs: [['FR1', 'DP2'], ['FR2', 'DP1']], basis: '別モデル' } }));
  assert.equal(swapped.structure, 'decoupled', '組み替えた対は別のモデルとして宣言したときだけ');
});

test('複数の対の候補：分類が同じなら仮定として出し、違えば分類を保留する', () => {
  const same = judge(model(['XX', 'XX'], { pairing: { pairs: [['FR1', 'DP1'], ['FR2', 'DP2']], basis: 'a', alternatives: [{ pairs: [['FR1', 'DP2'], ['FR2', 'DP1']], basis: 'b' }] } }));
  assert.equal(same.structure, 'coupled');
  assert.equal(same.assumptions.length, 1);
  const differ = judge(model(['XX', 'X0'], { pairing: { pairs: [['FR1', 'DP2'], ['FR2', 'DP1']], basis: 'a', alternatives: [{ pairs: [['FR1', 'DP1'], ['FR2', 'DP2']], basis: 'b' }] } }));
  assert.equal(differ.structure, 'ambiguous-pairing');
  assert.deepEqual(differ.byPairing.map((p) => p.structure), ['decoupled', 'invalid-pairing']);
  assert.equal(differ.order, undefined, '保留したら順序を出さない');
  assert.equal(differ.offDiagonal, null);
  // 分類が同じでも非対角の集合が対に依存するなら、非対角を確定として出さない
  assert.equal(same.offDiagonal, null);
  assert.equal(same.unexplainedX, null);
  // 前提1を満たさなくても、候補の側の前提2の問題（対角欠落）を隠さない
  const masked = model(['XX', 'X0'], { pairing: { pairs: [['FR1', 'DP2'], ['FR2', 'DP1']], basis: 'a', alternatives: [{ pairs: [['FR1', 'DP1'], ['FR2', 'DP2']], basis: 'b' }] } });
  masked.frs.forEach((f) => delete f.source);
  const mr = judge(masked);
  assert.equal(mr.structure, 'ambiguous-pairing');
  assert.equal(mr.offDiagonal, null);
  assert.deepEqual(mr.byPairing[1].reasons.map((x) => x.label), ['undetermined', 'invalid-pairing']);
  const maskedAfter = clone(masked);
  maskedAfter.matrix = ['XX', '00'];
  assert.equal(compare(masked, maskedAfter).structure, 'incomparable');
});

test('前提を満たさない入力の分類と、理由の順序（1→2→3→5→4）', () => {
  const noSource = model(['X0', '0X']);
  delete noSource.frs[0].source;
  assert.equal(judge(noSource).structure, 'undetermined');
  assert.equal(judge(noSource).reasons[0].reason, 'fr-source');
  const inferred = model(['X0', '0X']);
  inferred.frs[1].source = 'inferred';
  assert.equal(judge(inferred).provisional, true);
  const symbolic = model(['X0', '0X']);
  symbolic.frs[0].source = 'symbol';
  assert.equal(judge(symbolic).symbolicFrs, true, '記号のFRを使ったことを出す');
  assert.equal(judge(model(['X0', '0X'])).symbolicFrs, false);
  const noBasis = model(['X0', '0X'], { pairing: { pairs: [['FR1', 'DP1'], ['FR2', 'DP2']] } });
  assert.equal(judge(noBasis).structure, 'ambiguous-pairing');
  const noPair = model(['X0', '0X']);
  delete noPair.pairing;
  const both = judge({ ...noPair, matrix: ['X0', '00'] });
  assert.equal(both.structure, 'ambiguous-pairing');
  assert.equal(judge(model(['X0', '0X', 'XX'])).structure, 'insufficient-dp');
  assert.equal(judge(model(['X0X', '0XX'])).structure, 'redundant');
  const cond = model(['XC', 'XX']);
  cond.cells['FR1/DP2'] = { condition: 'bulk_mode' };
  assert.equal(judge(cond).structure, 'undetermined');
  assert.equal(judge(cond).reasons[0].reason, 'scope');
  assert.equal(judge({ ...cond, scope: { conditions: { bulk_mode: 'include' } } }).structure, 'coupled');
  assert.equal(judge({ ...cond, scope: { conditions: { bulk_mode: 'exclude' } } }).structure, 'decoupled');
  // 継承したpropertyの名前でも範囲を宣言したとは扱わない
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const proto = model(['XC', 'XX']);
    proto.cells['FR1/DP2'] = { condition: name };
    assert.equal(judge(proto).structure, 'undetermined', name);
    assert.equal(judge({ ...proto, scope: { conditions: {} } }).structure, 'undetermined', name);
  }
  const diagUnknown = model(['?0', '0X']);
  assert.equal(judge(diagUnknown).structure, 'undetermined');
  assert.equal(judge(diagUnknown).reasons[0].reason, 'diagonal-unknown');
  const diagC = model(['C0', '0X']);
  diagC.cells['FR1/DP1'] = { condition: 'f' };
  assert.equal(judge({ ...diagC, scope: { conditions: { f: 'exclude' } } }).structure, 'invalid-pairing');
});

test('不正入力は判定を出さず拒否する', () => {
  const ok = model(['X0', '0X']);
  const bad = [
    ['object以外', null],
    ['schema', { ...ok, schema: 'x' }],
    ['kindなし', { ...ok, kind: undefined }],
    ['空のFR', { ...ok, frs: [], matrix: [] }],
    ['空の行列', { ...ok, matrix: [] }],
    ['行数', { ...ok, matrix: ['X0'] }],
    ['矩形でない行', { ...ok, matrix: ['X0', '0'] }],
    ['不正セル', { ...ok, matrix: ['X1', '0X'] }],
    ['FR重複', { ...ok, frs: [ok.frs[0], ok.frs[0]] }],
    ['DP重複', { ...ok, dps: [ok.dps[0], ok.dps[0]] }],
    ['根拠の重複', { ...ok, evidence: [ok.evidence[0], ok.evidence[0]] }],
    ['根拠なしのX', { ...ok, matrixEvidence: undefined }],
    ['存在しない根拠', { ...ok, matrixEvidence: ['E9'] }],
    ['理由なしの?', { ...ok, matrix: ['X?', '0X'] }],
    ['条件なしのC', { ...ok, matrix: ['XC', '0X'] }],
    ['古いSHA', { ...ok, evidence: [{ ...ok.evidence[0], sha: 'a'.repeat(40) }] }],
    ['SHA形式', { ...ok, targetSha: 'main' }],
    ['shaなしのcode', { ...ok, evidence: [{ id: 'E1', kind: 'code', path: 'src/a.ts' }] }],
    ['節なしのspec', { ...ok, evidence: [{ id: 'E1', kind: 'spec' }] }],
    ['根拠の種類', { ...ok, evidence: [{ id: 'E1', kind: 'llm', text: 'x' }] }],
    ['levelなし', { ...ok, level: '' }],
    ['存在しないFRの対', { ...ok, pairing: { pairs: [['FR9', 'DP1'], ['FR2', 'DP2']], basis: 'x' } }],
    ['重複した対', { ...ok, pairing: { pairs: [['FR1', 'DP1'], ['FR1', 'DP2']], basis: 'x' } }],
    ['対の欠落', { ...ok, pairing: { pairs: [['FR1', 'DP1']], basis: 'x' } }],
    ['cellsのkey', { ...ok, cells: { 'FR9/DP1': { reason: 'x' } } }],
    ['basis', { ...ok, cells: { 'FR1/DP1': { basis: 'ok' } } }],
    ['存在しない制約', { ...ok, cells: { 'FR1/DP1': { constraint: 'K9' } } }],
    ['scopeの値', { ...ok, scope: { conditions: { f: true } } }],
    ['FRの出典の値', { ...ok, frs: [{ ...ok.frs[0], source: 'guess' }, ok.frs[1]] }],
    ['kindの打ち間違い', { ...ok, kind: 'design-matrix ' }],
    ['?以外のreason', { ...ok, cells: { 'FR1/DP2': { reason: 'x' } } }],
    ['C以外のcondition', { ...ok, cells: { 'FR1/DP2': { condition: 'f' } } }],
    ['0のbasis', { ...ok, cells: { 'FR1/DP2': { basis: 'requirement' } } }],
    ['候補の上限超過', { ...ok, pairing: { ...ok.pairing, alternatives: Array.from({ length: MAX_ALTERNATIVES + 1 }, () => ({ pairs: ok.pairing.pairs, basis: 'x' })) } }],
    ['根拠の上限超過', { ...ok, evidence: Array.from({ length: 5001 }, (_, i) => ({ id: `E${i + 1}`, kind: 'synthetic', text: 'x' })) }],
    ['cellsがnull', { ...ok, cells: null }],
    ['上限超過', model(Array.from({ length: MAX_SIZE + 1 }, (_, i) => '0'.repeat(i) + 'X' + '0'.repeat(MAX_SIZE - i)))],
  ];
  for (const [label, m] of bad) {
    const r = judge(m);
    assert.equal(r.valid, false, label);
    assert.equal(r.structure, null, label);
    assert.ok(r.errors.length > 0, label);
  }
  assert.deepEqual(validate(ok), []);
});

test('実体の照合：存在しない参照・行・symbol・対象SHAを拒否する（resolver）', () => {
  const files = { 'src/a.ts': 'export function total() {}\n' };
  const resolver = { commitExists: (sha) => sha === SHA, readFile: (sha, p) => (sha === SHA && p in files ? files[p] : null) };
  const withEv = (e) => model(['X0', '0X'], { evidence: [{ id: 'E1', kind: 'code', sha: SHA, ...e }] });
  assert.equal(judge(withEv({ path: 'src/a.ts', line: 1, symbol: 'total' }), { resolver }).referencesResolved, true);
  assert.equal(judge(withEv({ path: 'src/none.ts' })).referencesResolved, false, 'resolverなしでは実体を照合していないと出す');
  assert.equal(judge(withEv({ path: 'src/a.ts', line: 2 }), { resolver }).valid, false, '末尾の改行の後に行はない');
  assert.equal(judge(withEv({ path: 'src/none.ts' }), { resolver }).valid, false);
  assert.equal(judge(withEv({ path: 'src/a.ts', line: 99 }), { resolver }).valid, false);
  assert.equal(judge(withEv({ path: 'src/a.ts', symbol: 'missing' }), { resolver }).valid, false);
  assert.equal(judge({ schema: MODEL_SCHEMA, id: 'g', kind: 'import-graph' }, { resolver }).referencesResolved, false, '非適用では照合しない');
  const broken = { ...resolver, readFile: () => { throw new Error('ENOBUFS'); } };
  assert.throws(() => judge(withEv({ path: 'src/a.ts' }), { resolver: broken }), /ENOBUFS/, 'Gitの誤りを存在しない参照として扱わない');
  assert.equal(judge({ ...withEv({ path: 'src/a.ts' }), targetSha: 'b'.repeat(40), evidence: [{ id: 'E1', kind: 'code', sha: 'b'.repeat(40), path: 'src/a.ts' }] }, { resolver }).valid, false);
});

test('gitResolverは対象SHAの実体を読む（一時repository）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1870-'));
  try {
    const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
    git('init', '-q');
    fs.writeFileSync(path.join(dir, 'a.mjs'), 'export const total = 1;\n');
    git('add', 'a.mjs');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'init');
    const sha = git('rev-parse', 'HEAD').trim();
    const m = model(['X0', '0X'], { targetSha: sha, evidence: [{ id: 'E1', kind: 'code', sha, path: 'a.mjs', line: 1, symbol: 'total' }] });
    const resolver = gitResolver(dir);
    assert.equal(judge(m, { resolver }).valid, true);
    assert.equal(judge({ ...m, evidence: [{ ...m.evidence[0], path: 'b.mjs' }] }, { resolver }).valid, false);
    fs.mkdirSync(path.join(dir, 'sub'));
    fs.writeFileSync(path.join(dir, 'sub', 'c.mjs'), '1\n');
    git('add', 'sub');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'sub');
    const sha2 = git('rev-parse', 'HEAD').trim();
    const dirRef = { ...m, targetSha: sha2, evidence: [{ id: 'E1', kind: 'code', sha: sha2, path: 'sub' }] };
    assert.equal(judge(dirRef, { resolver }).valid, false, 'directoryは根拠のfileではない');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('非対角の根拠区分：未説明・未宣言のXを指摘候補として出し、制約は判定済みと扱わない', () => {
  const m = model(['XX0', '0X0', 'X0X'], {
    constraints: [{ id: 'K1', text: '原子性', frs: ['FR1', 'FR2'] }, { id: 'K2', text: '補償', outOfScope: { reason: '範囲外', source: '要求' } }],
  });
  m.cells['FR1/DP2'] = { basis: 'requirement', constraint: 'K1' };
  const r = judge(m);
  assert.equal(r.structure, 'decoupled');
  assert.deepEqual(r.offDiagonal.map((o) => `${o.fr}/${o.dp}:${o.basis}`), ['FR1/DP2:requirement', 'FR3/DP1:null']);
  assert.deepEqual(r.unexplainedX, [{ fr: 'FR3', dp: 'DP1', basisDeclared: false }]);
  assert.ok(r.constraints.every((k) => k.judged === false));
  assert.equal(r.constraints[1].outOfScope.reason, '範囲外');
  assert.equal(r.syntheticEvidence, false);
});

test('決定論：同じ入力に同じ出力、入力objectを変更しない', () => {
  for (const e of entries) {
    const before = JSON.stringify(e.model);
    const a = JSON.stringify(judge(e.model));
    assert.equal(JSON.stringify(judge(clone(e.model))), a, e.label);
    assert.equal(JSON.stringify(e.model), before, e.label);
  }
});

test('前後比較：意味・粒度・範囲がそろうときだけ比べ、見かけの改善を比較不能にする', () => {
  const before = model(['XX0', 'XX0', '00X']);
  const fixed = model(['X00', 'XX0', '00X']);
  const r = compare(before, fixed);
  assert.equal(r.comparable, true);
  assert.deepEqual(r.structure, { before: 'coupled', after: 'decoupled' });
  assert.deepEqual(r.removedOffDiagonal, ['FR1/DP2']);
  assert.deepEqual(r.delta, { offDiagonalX: -1, cycleGroups: -1, unknowns: 0, unexplainedX: -1 });
  assert.deepEqual(r.impactChanges, [{ dp: 'DP2', before: ['FR1'], after: [], resolvedFromUnknown: [] }]);
  assert.deepEqual(r.resolvedUnknownToX, []);
  assert.deepEqual(r.cycles.cyclesDetermined, { before: true, after: true });
  // Xを?にして循環を消す
  const hidden = model(['X?0', 'XX0', '00X']);
  assert.equal(compare(before, hidden).structure, 'incomparable');
  // FRを統合して対角に見せる（粒度変更）
  const merged = model(['X0', '0X']);
  merged.frs = [{ id: 'FR12', text: '機能1と2', source: 'approved' }, { id: 'FR3', text: '機能3', source: 'approved' }];
  merged.dps = [{ id: 'DP12', text: '設計1と2' }, { id: 'DP3', text: '設計3' }];
  merged.pairing = { pairs: [['FR12', 'DP12'], ['FR3', 'DP3']], basis: '合成' };
  assert.equal(compare(before, merged).structure, 'incomparable');
  // FRの意味を書き換える
  const renamed = clone(fixed);
  renamed.frs[0].text = '別の機能';
  assert.equal(compare(before, renamed).structure, 'incomparable');
  // 新しい契約を宣言してXを消す（変更範囲が変わった）
  assert.equal(compare(before, { ...fixed, constraints: [{ id: 'K1', text: '新しいport契約' }] }).structure, 'incomparable');
  const scoped = clone(fixed);
  scoped.dps[1].changeScope = '入出力は固定';
  assert.equal(compare(before, scoped).structure, 'incomparable');
  assert.equal(compare(before, { ...fixed, level: 'L1' }).structure, 'incomparable');
  // Xを範囲外の条件付き（C）に言い換える、Cの条件を差し替える、根拠区分を貼り替える
  const scopeF = { conditions: { f: 'exclude', g: 'exclude' } };
  const xBefore = model(['XX', 'XX'], { scope: scopeF });
  const xAfter = model(['XC', 'XX'], { scope: scopeF });
  xAfter.cells['FR1/DP2'] = { condition: 'f' };
  assert.equal(compare(xBefore, xAfter).structure, 'incomparable');
  const cAfter = clone(xAfter);
  cAfter.cells['FR1/DP2'] = { condition: 'g' };
  assert.equal(compare(xAfter, cAfter).structure, 'incomparable');
  const labelled = clone(before);
  labelled.cells['FR1/DP2'] = { basis: 'requirement' };
  assert.equal(compare(before, labelled).structure, 'incomparable');
  // 対が未確定のモデルは比較しない
  const unpaired = clone(before);
  delete unpaired.pairing;
  assert.equal(compare(unpaired, unpaired).structure, 'incomparable');
  assert.equal(r.referencesResolved, false);
  assert.equal(r.before.syntheticEvidence, false);
  const synth = clone(fixed);
  synth.evidence = [{ id: 'E1', kind: 'synthetic', text: '合成' }];
  assert.equal(compare(before, synth).after.syntheticEvidence, true, '根拠の質の差を要約に出す');
  // 循環を確定していない側（?で分かれる、対角欠落）と比べて循環が減ったと出さない
  assert.equal(compare(model(['XX?', 'XX0', '0XX']), model(['X0?', 'XX0', '0XX'])).structure, 'incomparable');
  assert.equal(compare(model(['XX', 'XX']), model(['0X', 'XX'])).structure, 'incomparable');
  assert.equal(compare(model(['XX', 'XX']), model(['0X', 'XX'])).after.cycleGroups, null);
  // 不正入力は比較しない
  assert.equal(compare(before, { ...fixed, matrix: [] }).valid, false);
});

test('前後比較：?で変わりうる数（循環・非対角のX・未説明のX）を確定した差として出さない', () => {
  // レビューの反例：?をXとすると変更後も循環は2つのまま
  const pb = model(['XX000', 'XX000', '00XX?', '00XX0', '000XX']);
  const pa = model(['XX000', 'XX000', '00X0?', '00XX0', '000XX']);
  // 変更前も?をXとすると{3,4}が{3,4,5}へ合流する（数は2のままでも分割が変わるので確定としない）
  assert.equal(judge(pb).cyclesDetermined, false);
  assert.equal(judge(pa).cyclesDetermined, false, '?をXとすると{3,4,5}ができる');
  for (const [x, y] of [[pb, pa], [pa, pb]]) {
    const r = compare(x, y);
    assert.equal(r.comparable, true);
    assert.equal(r.delta.cycleGroups, null, '循環が減った・増えたと出さない');
    assert.equal(r.deltaBounds.cycleGroups, null);
    assert.ok(r.undeterminedDelta.includes('cycleGroups'));
    assert.equal(r.delta.offDiagonalX, null, '非対角の?があれば非対角のXの差も確定しない');
    assert.equal(r.delta.unexplainedX, null);
    assert.equal(r.delta.unknowns, 0, '?の数は確定している');
  }
  const r = compare(pb, pa);
  assert.equal(r.before.cycleGroups, null);
  assert.equal(r.after.cycleGroups, null);
  assert.deepEqual(r.before.bounds.offDiagonalX, [5, 6]);
  assert.deepEqual(r.after.bounds.offDiagonalX, [4, 5]);
  assert.deepEqual(r.deltaBounds.offDiagonalX, [-2, 0]);
  assert.deepEqual(r.deltaBounds.unexplainedX, [-2, 0]);
  // ?が残っても分割が確定していれば循環の差は出す（非対角の数は範囲だけ）
  const qb = model(['XX0?', 'XX00', '00X0', '000X']);
  const qa = model(['X00?', 'XX00', '00X0', '000X']);
  assert.equal(judge(qb).structure, 'coupled');
  assert.equal(judge(qb).cyclesDetermined, true);
  const q = compare(qb, qa);
  assert.equal(q.after.structure, 'decoupled');
  assert.equal(q.delta.cycleGroups, -1);
  assert.equal(q.delta.offDiagonalX, null);
  assert.deepEqual(q.deltaBounds.offDiagonalX, [-2, 0], '前後の?を独立に扱い、範囲だけ出す');
  assert.deepEqual(q.deltaBounds.cycleGroups, [-1, -1]);
  assert.deepEqual(r.cycles.cyclesDetermined, { before: false, after: false }, 'cyclesにも確定かどうかを添える');
  assert.deepEqual(q.cycles.cyclesDetermined, { before: true, after: true });
  // レビュー5回目の反例：?→Xを確定した「増えた非対角」「影響先の変化」として出さない
  const ub = model(['X00', 'XX0', '?0X']);
  const ua = model(['X00', 'XX0', 'X0X']);
  const u = compare(ub, ua);
  assert.equal(u.comparable, true);
  assert.deepEqual(u.deltaBounds.offDiagonalX, [0, 1]);
  assert.deepEqual(u.addedOffDiagonal, [], '変更前の値が分からないセルを増えたと出さない');
  assert.deepEqual(u.resolvedUnknownToX, ['FR3/DP1']);
  assert.deepEqual(u.impactChanges, [{ dp: 'DP1', before: ['FR2'], after: ['FR2'], resolvedFromUnknown: ['FR3'] }]);
  // 確定したXの増加は従来どおりaddedOffDiagonalに出す
  const g = compare(model(['X00', 'XX0', '00X']), model(['X00', 'XX0', 'X0X']));
  assert.deepEqual(g.addedOffDiagonal, ['FR3/DP1']);
  assert.deepEqual(g.resolvedUnknownToX, []);
  assert.deepEqual(g.impactChanges, [{ dp: 'DP1', before: ['FR2'], after: ['FR2', 'FR3'], resolvedFromUnknown: [] }]);
  // ?がなければ従来どおりすべて確定
  const full = compare(model(['XX0', 'XX0', '00X']), model(['X00', 'XX0', '00X']));
  assert.deepEqual(full.undeterminedDelta, []);
  assert.deepEqual(full.deltaBounds, { offDiagonalX: [-1, -1], cycleGroups: [-1, -1], unexplainedX: [-1, -1] });
});

test('規模の上限：500×500の行列を2秒未満で判定する', () => {
  const n = MAX_SIZE;
  let seed = 1870;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const rows = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 'X' : j < i && rnd() < 0.3 ? 'X' : j < i && rnd() < 0.01 ? '?' : '0')).join(''));
  const m = model(rows);
  const t0 = process.hrtime.bigint();
  const r = judge(m);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.equal(r.structure, 'decoupled');
  assert.equal(r.partial, true);
  assert.ok(ms < 2000, `${ms}ms`);
  const cyclic = clone(m);
  cyclic.matrix[0] = 'X'.repeat(n);
  const c = judge(cyclic);
  assert.equal(c.structure, 'coupled');
});

test('CLI：判定は終了コード0、不正入力は2、比較を出力する', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-1870-cli-'));
  try {
    const cli = path.join(here, 'judge.mjs');
    const write = (name, v) => {
      const f = path.join(dir, name);
      fs.writeFileSync(f, JSON.stringify(v));
      return f;
    };
    const good = write('good.json', model(['XX', '0X']));
    const bad = write('bad.json', { ...model(['XX', '0X']), matrix: ['XX'] });
    const ok = spawnSync(process.execPath, [cli, good], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).structure, 'decoupled');
    const ng = spawnSync(process.execPath, [cli, bad], { encoding: 'utf8' });
    assert.equal(ng.status, 2);
    assert.equal(JSON.parse(ng.stdout).valid, false);
    const cmp = spawnSync(process.execPath, [cli, '--compare', good, good], { encoding: 'utf8' });
    assert.equal(cmp.status, 0, cmp.stderr);
    assert.equal(JSON.parse(cmp.stdout).comparable, true);
    assert.equal(spawnSync(process.execPath, [cli, '--compare', good, bad], { encoding: 'utf8' }).status, 2);
    assert.equal(spawnSync(process.execPath, [cli], { encoding: 'utf8' }).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, good, '--repo', path.join(dir, 'none')], { encoding: 'utf8' }).status, 1, 'Gitを読めないのは読込みの誤り');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
