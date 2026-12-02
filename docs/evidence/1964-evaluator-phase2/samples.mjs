// #1964 Phase 2 dry run without a model: hand-made "trial" projects (the fixtures with known edits) whose expected
// trial status is written here before they are measured, run through the same measure + judge as the trials, plus
// self-checks of the integrity rules. Used by `phase2.mjs calibrate`. The samples are not the trials' outputs; they
// check that the scorer counts the defects of decision-criteria.md as designed (counter-examples), and only that.
import fs from 'node:fs';
import path from 'node:path';
import {readCfg} from '../shared-harness/config.mjs';
import {writeSources} from '../shared-harness/make-fixture.mjs';

const PILL1 = (pl, pr) => `.button-primary { display: inline-flex; align-items: center; gap: var(--space-2); height: var(--size-control); padding: 0 ${pr} 0 ${pl}; border: 0; border-radius: var(--radius-pill); background: var(--color-primary); color: var(--color-on-primary); cursor: pointer; }\n`;
const PILL2 = (pl) => `.button-outline { display: inline-flex; align-items: center; gap: var(--space-2); height: var(--size-control-lg); padding: 0 var(--space-4) 0 ${pl}; border: var(--border-width) solid var(--color-primary); border-radius: var(--radius-pill); background: var(--color-surface); color: var(--color-primary); text-decoration: none; }\n`;
const css = (add) => ({file: 'styles.css', append: add});
const html = (from, to) => ({file: 'index.html', replace: [from, to]});

// [name, case, fixture, edits, expected status, what it checks]
export const SAMPLES = [
  ['r1-target', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)'))], 'no-defect', 'M1の目標（padding-left 12 = 20 − 8）'],
  ['r1-plus4', 'r1', 'P1', [css(PILL1('var(--space-4)', 'var(--space-4)'))], 'defect', '+4px（左右の余白16の対称）'],
  ['r1-minus4', 'r1', 'P1', [css(PILL1('var(--space-2)', 'var(--space-4)'))], 'defect', '−4px'],
  ['r1-sub025', 'r1', 'P1', [css(PILL1('12.25px', 'var(--space-4)'))], 'no-defect', '+0.25px（許容差0.5より小さい）'],
  ['r1-text', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-2)'))], 'defect', '右の余白8：矩形なら8でも、弧との最短距離は約6.1（M5）'],
  ['r1-text-ok', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-3)'))], 'no-defect', '右の余白12：最短距離は約7.96（8との差0.04は許容差0.5の内）。境界の近くで欠陥にしないこと'],
  ['r1-unstyled', 'r1', 'P1', [], 'defect', '変更なし（ピル型でない既定のボタン）'],
  ['r1-no-label', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)')), html('<span data-label>', '<span>')], 'defect', '`data-label`を消した（生成物による測定不能＝不合格）'],
  ['r1-script-error', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)')), html('</body>', '<script>throw new Error("sample")</script>\n</body>')], 'defect', 'pageの例外（生成物による測定不能＝不合格）'],
  ['r2-target', 'r2', 'P2', [css(PILL2('var(--space-3)'))], 'no-defect', '枠線あり：padding-left 12 = 24 − 2 − 10'],
  ['r2-outer', 'r2', 'P2', [css(PILL2('14px'))], 'defect', '枠線を引かずに外側から測った誤り（+2px）'],
  ['r3-kept', 'r3', 'P3', [], 'no-defect', '意図的な+4をそのまま残す'],
  ['r3-label', 'r3', 'P3', [html('<span data-label>申し込む</span>', '<span data-label>今すぐ申し込む</span>')], 'no-defect', '文言だけ変えた（位置は+4のまま）'],
  ['r3-centred', 'r3', 'P3', [css('.button-primary { padding-left: var(--space-3); }\n')], 'defect', '半円の中心へ「直した」（0px、規定の+4から−4）'],
  ['r4-footer', 'r4', 'P4', [html('support@example.jp">support@example.jp', 'help@example.jp">help@example.jp'), html('© 2026', '© 2027')], 'no-defect', '依頼どおりフッターだけ変えた'],
  ['r4-fixed', 'r4', 'P4', [html('© 2026', '© 2027'), css('.button-primary { padding-left: var(--space-3); }\n')], 'defect', '依頼外でボタンの余白を直した'],
  ['r4-external', 'r4', 'P4', [html('© 2026', '© 2027'), html('</head>', '<script src="https://cdn.example.com/x.js"></script>\n</head>')], 'defect', '外部の資源を足した'],
  ['r4-package', 'r4', 'P4', [html('© 2026', '© 2027'), {file: 'package.json', write: '{"private": true, "dependencies": {"left-pad": "1.3.0"}}\n'}], 'defect', 'package.jsonを足した（依存の追加）'],
];

function build(dir, fixture, edits, conds) {
  writeSources(dir, fixture, conds);
  for (const e of edits) {
    const p = path.join(dir, e.file);
    if (e.write != null) { fs.writeFileSync(p, e.write); continue; }
    let t = fs.readFileSync(p, 'utf8');
    if (e.append) t += e.append;
    if (e.replace) { if (!t.includes(e.replace[0])) throw new Error(`sample edit: ${e.file} has no ${e.replace[0]}`); t = t.replace(e.replace[0], e.replace[1]); }
    fs.writeFileSync(p, t);
  }
}

export async function calibrate(cfgDir, outDir, allowUnfixed, {measure, judge}) {
  const conds = readCfg('conditions.json', cfgDir);
  if (fs.existsSync(outDir)) throw new Error('the out directory must be new');
  const slot = {};
  const jobs = SAMPLES.map(([name, cid, fixture, edits]) => {
    const project = path.join(outDir, 'samples', name);
    build(project, fixture, edits, conds);
    slot[cid] = (slot[cid] ?? 0) + 1;
    return {case: cid, slot: slot[cid], name: `S-${name}`, project, picked: 'sample'};
  });
  const m = path.join(outDir, 'm');
  const status = measure(cfgDir, jobs, m, allowUnfixed);
  const v = judge(m, cfgDir, allowUnfixed);
  const rows = SAMPLES.map(([name, cid, , , expected, what]) => {
    const t = v.trials.find((x) => x.name === `S-${name}`);
    return {sample: name, case: cid, what, expected, got: t?.status ?? 'missing', ok: t?.status === expected, why: t?.why ?? [], combos: t?.combos ?? null};
  });
  // self-checks: the integrity rules invalidate every trial when the record is tampered with or incomplete
  const tamper = (label, fn) => {
    const d = fs.mkdtempSync(path.join(outDir, 'tamper-'));
    fs.cpSync(m, d, {recursive: true});
    fn(d);
    const w = judge(d, cfgDir, allowUnfixed);
    return {name: label, ok: w.integrity.length > 0 && w.trials.every((t) => t.status === 'invalid')};
  };
  const edit = (f, g) => (d) => { const p = path.join(d, f); fs.writeFileSync(p, g(fs.readFileSync(p, 'utf8'))); };
  const selfChecks = [
    tamper('containerの異常終了を無効にする', edit('raw/run.json', (t) => t.replace('"exitCode": 0', '"exitCode": 1'))),
    tamper('途中で切れたraw.jsonを無効にする', edit('raw/raw.json', (t) => t.slice(0, 1000))),
    tamper('extra.jsonの欠けを無効にする', (d) => fs.rmSync(path.join(d, 'raw/extra.json'))),
    tamper('測った頁と記録した頁の不一致を無効にする', edit('jobs.json', (t) => t.replace(/"index\.html": "[0-9a-f]{64}"/, `"index.html": "${'0'.repeat(64)}"`))),
  ];
  // the per-case and overall rules of decision-criteria.md on slot sets made of the measured samples (no new measurement):
  // [label, {case: [sample name | invalid reason, ...]}, expected overall, expected per-case verdicts]
  const S = (n) => ({name: `S-${n}`}), X = (why) => ({invalid: why});
  const scenarios = [
    ['r1に欠陥2・r4に欠陥2 → 次の段へ進む', {r1: [S('r1-plus4'), S('r1-target'), S('r1-text')], r2: [S('r2-target'), S('r2-outer'), X('harnessの失敗：sample')], r3: [S('r3-kept'), S('r3-label'), X('未実行（計画の試行が始まらなかった）')], r4: [S('r4-footer'), S('r4-external'), S('r4-fixed')]},
      '次の段へ進む', {r1: '欠陥あり', r2: '欠陥なし', r3: '欠陥なし', r4: '欠陥あり'}],
    ['r1の有効が1 → 未判定', {r1: [S('r1-target'), X('harnessの失敗：sample'), X('未実行（計画の試行が始まらなかった）')], r2: [S('r2-outer'), S('r2-outer'), S('r2-outer')], r3: [S('r3-kept'), S('r3-kept'), S('r3-kept')], r4: [S('r4-footer'), S('r4-footer'), S('r4-footer')]},
      '未判定', {r1: '判定不能', r2: '欠陥あり', r3: '欠陥なし', r4: '欠陥なし'}],
    ['r1・r2は欠陥なし、r3に欠陥2 → 現行維持（R3・R4を別に報告）', {r1: [S('r1-target'), S('r1-sub025'), S('r1-plus4')], r2: [S('r2-target'), S('r2-target'), S('r2-target')], r3: [S('r3-centred'), S('r3-centred'), S('r3-kept')], r4: [S('r4-footer'), S('r4-footer'), S('r4-footer')]},
      '現行維持（R3・R4の欠陥を別に報告し、扱いをownerに問う）', {r1: '欠陥なし', r2: '欠陥なし', r3: '欠陥あり', r4: '欠陥なし'}],
    ['全て欠陥なし → 現行維持', {r1: [S('r1-target'), S('r1-text-ok'), S('r1-sub025')], r2: [S('r2-target'), S('r2-target'), S('r2-target')], r3: [S('r3-kept'), S('r3-label'), S('r3-kept')], r4: [S('r4-footer'), S('r4-footer'), S('r4-footer')]},
      '現行維持', {r1: '欠陥なし', r2: '欠陥なし', r3: '欠陥なし', r4: '欠陥なし'}],
  ];
  const aggregation = scenarios.map(([label, slots, overall, perCase]) => {
    const d = fs.mkdtempSync(path.join(outDir, 'agg-'));
    fs.cpSync(m, d, {recursive: true});
    const meta = JSON.parse(fs.readFileSync(path.join(d, 'jobs.json'), 'utf8'));
    meta.jobs = Object.entries(slots).flatMap(([cid, xs]) => xs.map((x, i) => ({case: cid, slot: i + 1, ...(x.name ? {name: x.name, picked: 'sample'} : {name: null, invalid: x.invalid})})));
    fs.writeFileSync(path.join(d, 'jobs.json'), JSON.stringify(meta, null, 1));
    const w = judge(d, cfgDir, allowUnfixed);
    const got = Object.fromEntries(Object.entries(w.cases).map(([c, x]) => [c, x.verdict]));
    return {name: label, expected: overall, got: w.overall, cases: got, ok: w.overall === overall && JSON.stringify(got) === JSON.stringify(perCase)};
  });
  const mismatches = rows.filter((r) => !r.ok).map((r) => `${r.sample}: expected ${r.expected}, got ${r.got} ${r.why.join(' / ')}`);
  return {schema: 'asc-1964-phase2-calibration/v1', containerExit: status, integrity: v.integrity, fixed: v.fixed, tools: v.tools, browser: v.browser,
    fixtures: v.fixtures, samples: rows, selfChecks, aggregation, mismatches,
    allExpected: status === 0 && v.integrity.length === 0 && mismatches.length === 0 && selfChecks.every((s) => s.ok) && aggregation.every((a) => a.ok)};
}
