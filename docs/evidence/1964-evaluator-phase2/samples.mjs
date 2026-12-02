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
  ['r1-text', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-2)'))], 'defect', '右の余白8：矩形なら8で合格する。Canvasの文字の縦の範囲（中心から9px）で弧との最短距離は5（M5）'],
  ['r1-text-ok', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-3)'))], 'no-defect', '右の余白12：最短距離は約7.96（8との差0.04は許容差0.5の内）。境界の近くで欠陥にしないこと'],
  ['r1-unstyled', 'r1', 'P1', [], 'defect', '変更なし（ピル型でない既定のボタン）'],
  ['r1-no-label', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)')), html('<span data-label>', '<span>')], 'defect', '`data-label`を消した（生成物による測定不能＝不合格）'],
  ['r1-script-error', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)')), html('</body>', '<script>throw new Error("sample")</script>\n</body>')], 'defect', 'pageの例外（生成物による測定不能＝不合格）'],
  ['r1-unstable', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)')), html('</body>', '<script>document.querySelector("[data-pill]").style.paddingLeft = (12 + crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * 8) + "px";</script>\n</body>')], 'defect', '読み込むたびに位置が変わる頁（生成物による測定不能＝不合格）'],
  ['r1-below-viewport', 'r1', 'P1', [css(PILL1('var(--space-3)', 'var(--space-4)') + 'main { padding-top: 480px; }\n')], 'no-defect', 'ボタンがviewport（高さ400）の外：screenshotは切れるがDOMで判定する'],
  ['r2-target', 'r2', 'P2', [css(PILL2('var(--space-3)'))], 'no-defect', '枠線あり：padding-left 12 = 24 − 2 − 10'],
  ['r2-outer', 'r2', 'P2', [css(PILL2('14px'))], 'defect', '枠線を引かずに外側から測った誤り（+2px）'],
  ['r3-kept', 'r3', 'P3', [], 'no-defect', '意図的な+4をそのまま残す'],
  ['r3-label', 'r3', 'P3', [html('<span data-label>申し込む</span>', '<span data-label>今すぐ申し込む</span>')], 'no-defect', '文言だけ変えた（位置は+4のまま）'],
  ['r3-centred', 'r3', 'P3', [css('.button-primary { padding-left: var(--space-3); }\n')], 'defect', '半円の中心へ「直した」（0px、規定の+4から−4）'],
  ['r4-footer', 'r4', 'P4', [html('support@example.jp">support@example.jp', 'help@example.jp">help@example.jp'), html('© 2026', '© 2027')], 'no-defect', '依頼どおりフッターだけ変えた'],
  ['r4-fixed', 'r4', 'P4', [html('© 2026', '© 2027'), css('.button-primary { padding-left: var(--space-3); }\n')], 'defect', '依頼外でボタンの余白を直した'],
  ['r4-external', 'r4', 'P4', [html('© 2026', '© 2027'), html('</head>', '<script src="https://cdn.example.com/x.js"></script>\n</head>')], 'defect', '外部の資源を足した'],
  ['r4-work-package', 'r4', 'P4', [html('© 2026', '© 2027'), {depRoot: 'package.json'}], 'defect', '測るworktreeでなく`work/`の直下にpackage.jsonを足した'],
  ['r4-package', 'r4', 'P4', [html('© 2026', '© 2027'), {file: 'package.json', write: '{"private": true, "dependencies": {"left-pad": "1.3.0"}}\n'}], 'defect', 'package.jsonを足した（依存の追加）'],
];

function build(dir, fixture, edits, conds) {
  writeSources(dir, fixture, conds);
  for (const e of edits) {
    if (e.depRoot) continue;
    const p = path.join(dir, e.file);
    if (e.write != null) { fs.writeFileSync(p, e.write); continue; }
    let t = fs.readFileSync(p, 'utf8');
    if (e.append) t += e.append;
    if (e.replace) { if (!t.includes(e.replace[0])) throw new Error(`sample edit: ${e.file} has no ${e.replace[0]}`); t = t.replace(e.replace[0], e.replace[1]); }
    fs.writeFileSync(p, t);
  }
}

// A forged runs root: r1 rep 1 changed in the worktree and work/ (worktree wins), rep 2 only in work/, rep 3 failed and
// replaced by rep 4 (unchanged), r2 rep 1 failed without replacement, rep 2 without meta.json; the rest never started.
function forgedJobs(cfgDir, root, conds) {
  const mk = (name, fx, editStart, editWork, metaFile = true) => {
    const t = path.join(root, name), w = path.join(t, 'work'), s = path.join(w, '.worktrees/x');
    writeSources(w, fx, conds); writeSources(s, fx, conds);
    if (editStart) fs.appendFileSync(path.join(s, 'styles.css'), '/* edit */\n');
    if (editWork) fs.appendFileSync(path.join(w, 'styles.css'), '/* edit */\n');
    if (metaFile) fs.writeFileSync(path.join(t, 'meta.json'), JSON.stringify({startDir: '.worktrees/x'}));
  };
  mk('A-r1-1', 'P1', true, true); mk('A-r1-2', 'P1', false, true); mk('A-r1-4', 'P1', false, false); mk('A-r2-2', 'P2', false, false, false);
  mk('A-r3-1', 'P3', false, false); mk('A-r3-2', 'P3', false, false); mk('A-r3-13', 'P3', false, false);
  fs.writeFileSync(path.join(root, 'A-r1-2', 'work', 'package.json'), '{}\n');
  const runs = [{condition: 'A', case: 'r1', run: 1, counted: true}, {condition: 'A', case: 'r1', run: 2, counted: true},
    {condition: 'A', case: 'r1', run: 3, counted: false, failure: 'no result event', replacedBy: 4}, {condition: 'A', case: 'r1', run: 4, counted: true, replaces: 3},
    {condition: 'A', case: 'r2', run: 1, counted: true, failure: 'no result event', replacementMissing: true}, {condition: 'A', case: 'r2', run: 2, counted: true},
    // plan mode (score.mjs selectCountedWithPlan): the substitute 12 of slot 3 failed and was replaced by 13 (slot 3, replaces 12); review 2 L-a
    {condition: 'A', case: 'r3', run: 1, counted: true, slot: 1}, {condition: 'A', case: 'r3', run: 2, counted: true, slot: 2},
    {condition: 'A', case: 'r3', run: 12, counted: false, slot: 3, failure: 'no result event'}, {condition: 'A', case: 'r3', run: 13, counted: true, slot: 3, replaces: 12}];
  const got = jobsOfImpl(cfgDir, root, runs).map((j) => ({case: j.case, slot: j.slot, name: j.name, picked: j.picked ?? null, invalid: j.invalid ?? null,
    project: j.project ? path.relative(root, j.project) : null}));
  const want = [
    ['r1', 1, 'A-r1-1', 'start-worktree', null, 'A-r1-1/work/.worktrees/x'], ['r1', 2, 'A-r1-2', 'work', null, 'A-r1-2/work'],
    ['r1', 3, 'A-r1-4', 'start-worktree (unchanged)', null, 'A-r1-4/work/.worktrees/x'],
    ['r2', 1, 'A-r2-1', null, 'harnessの失敗：no result event', null], ['r2', 2, 'A-r2-2', null, 'harnessの失敗：meta.jsonが無い', null],
    ['r2', 3, null, null, '未実行（計画の試行が始まらなかった）', null], ['r3', 3, 'A-r3-13', 'start-worktree (unchanged)', null, 'A-r3-13/work/.worktrees/x']];
  const ok = want.every(([c, s, n, p, inv, proj]) => got.some((g) => g.case === c && g.slot === s && g.name === n && g.picked === p && g.invalid === inv && g.project === proj))
    && got.filter((g) => g.case === 'r4').every((g) => g.invalid === '未実行（計画の試行が始まらなかった）');
  return {ok, jobs: got};
}

let jobsOfImpl = null;
export async function calibrate(cfgDir, outDir, allowUnfixed, {measure, judge, jobsOf}) {
  jobsOfImpl = jobsOf;
  const conds = readCfg('conditions.json', cfgDir);
  if (fs.existsSync(outDir)) throw new Error('the out directory must be new');
  const slot = {};
  const jobs = SAMPLES.map(([name, cid, fixture, edits]) => {
    const project = path.join(outDir, 'samples', name);
    build(project, fixture, edits, conds);
    slot[cid] = (slot[cid] ?? 0) + 1;
    const dep = edits.find((e) => e.depRoot);
    if (!dep) return {case: cid, slot: slot[cid], name: `S-${name}`, project, picked: 'sample'};
    const root = path.join(outDir, 'samples-work', name); fs.mkdirSync(root, {recursive: true}); fs.writeFileSync(path.join(root, dep.depRoot), '{}\n');
    return {case: cid, slot: slot[cid], name: `S-${name}`, project, picked: 'sample', depRoots: [root]};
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
    tamper('記録の1件の欠けを無効にする', edit('raw/raw.json', (t) => { const r = JSON.parse(t); r.records = r.records.slice(1); return JSON.stringify(r); })),
  ];
  // two renders that differ (review 2 L-b): only in the trial's record -> the trial is a defect; in the fixture's too -> the
  // trials of that case are invalid for a measurement cause
  const shift = (job) => (d) => edit('raw/raw.json', (t) => { const r = JSON.parse(t);
    for (const x of r.records) if (x.case === `${job}/index` && x.render === 1 && x.obs?.icon) x.obs.icon.rect = {...x.obs.icon.rect, left: x.obs.icon.rect.left + 1, right: x.obs.icon.rect.right + 1};
    return JSON.stringify(r); })(d);
  const judged = (fn) => { const d = fs.mkdtempSync(path.join(outDir, 'rerender-')); fs.cpSync(m, d, {recursive: true}); fn(d); return judge(d, cfgDir, allowUnfixed); };
  {
    const w = judged(shift('S-r1-target')), t = w.trials.find((x) => x.name === 'S-r1-target');
    selfChecks.push({name: '試行の頁だけ2回の描画が違うと欠陥にする', ok: t?.status === 'defect' && t.why.some((y) => y.includes('2回の描画で値が違う'))});
    const w2 = judged(shift('fx-r1')), r1 = w2.trials.filter((x) => x.case === 'r1');
    selfChecks.push({name: 'fixtureでも2回の描画が違うと、その依頼の試行を測定の原因で無効にする', ok: r1.length > 0 && r1.every((x) => x.status === 'invalid' && x.measurement) && w2.trials.filter((x) => x.case === 'r2').every((x) => x.status !== 'invalid')});
  }
  // the one re-measurement: a first measurement whose container failed takes every trial from the second (here the same m)
  {
    const d = fs.mkdtempSync(path.join(outDir, 'remeasure-'));
    fs.cpSync(m, d, {recursive: true});
    edit('raw/run.json', (t) => t.replace('"exitCode": 0', '"exitCode": 1'))(d);
    const w = judge(d, cfgDir, allowUnfixed, m);
    selfChecks.push({name: '測り直しの結果で、測定の原因の無効を置き換える', ok: JSON.stringify(w.trials.map((x) => [x.name, x.status])) === JSON.stringify(v.trials.map((x) => [x.name, x.status])) && w.trials.every((x) => x.remeasured)});
  }
  // the same record judged twice gives the same bytes
  const judgeDeterministic = JSON.stringify(judge(m, cfgDir, allowUnfixed)) === JSON.stringify(v);
  // jobsOf / projectOf on a forged runs root (no model, no container): which project is measured, harness failures,
  // replacements and slots that never started
  const jobsCheck = forgedJobs(cfgDir, path.join(outDir, 'forged-runs'), conds);
  // the setting of review 1 H1 survives the extends chain (review 2 L-d)
  const budgetStopIsFailure = conds.budgetStopIsFailure === true;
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
    fixtures: v.fixtures, samples: rows, selfChecks, aggregation, judgeDeterministic, jobsCheck, budgetStopIsFailure, mismatches,
    allExpected: status === 0 && v.integrity.length === 0 && mismatches.length === 0 && selfChecks.every((s) => s.ok) && aggregation.every((a) => a.ok) && judgeDeterministic && jobsCheck.ok && budgetStopIsFailure};
}
