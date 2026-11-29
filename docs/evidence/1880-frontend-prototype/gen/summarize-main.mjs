// #1880の本番の要約と採否の規則の計算（MAIN_PLAN.md 5・6節）。モデルを呼ばない。
// Usage: node gen/summarize-main.mjs <config.json> <runs-root> <measure-root> <seed-measure-dir> <results-dir> [--blind <key.json> <judgements.json>]
//   seed-measure-dir：seedの測定（seed-B-r1.seed.json・seed-C-r1.seed.json）のあるdirectory。
// 出力：<results-dir>/runs.json（runごとの要約）、<results-dir>/decision.json（規則の計算）、標準出力にMarkdownの表。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadConfig, scheduleOf} from './run-gen.mjs';
import {materialize} from '../measure/files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.resolve(here, '..');
const args = process.argv.slice(2);
const [cfgFile, runsRoot, measureRoot, seedDir, resultsDir] = args.map((a) => path.resolve(a));
const bi = args.indexOf('--blind');
const blind = bi >= 0 ? {key: path.resolve(args[bi + 1]), judgements: path.resolve(args[bi + 2])} : null;
const cfg = loadConfig(cfgFile);
const TOTAL = {form: 10, lp: 7, business: 10, dashboard: 11, dschange: 12};
const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const median = (a) => { const v = a.filter((x) => typeof x === 'number').sort((x, y) => x - y); if (!v.length) return null; const m = Math.floor(v.length / 2); return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const r1 = (x) => (typeof x === 'number' ? Number(x.toFixed(1)) : null);

const seedBase = Object.fromEntries(['B', 'C'].map((c) => [c, readJson(path.join(seedDir, `seed-${c}-r1.seed.json`))?.measure?.caseSteps?.styles ?? null]));
// 生成物と出発点の差（package-lock.json・.claude・node_modules・.nextを除く）。
function diffStat(cond, prepared, overlay) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1880-base-'));
  try {
    materialize(path.join(evidence, 'fixtures', cond), base);
    if (overlay) materialize(path.resolve(here, overlay), base);
    const r = spawnSync('git', ['diff', '--no-index', '--numstat', '--', base, prepared], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
    let files = 0; let added = 0; let removed = 0;
    for (const l of r.stdout.split('\n').filter(Boolean)) {
      const [a, d, p] = l.split('\t');
      if (/package-lock\.json|(^|\/)(\.claude|node_modules|\.next)\//.test(p)) continue;
      files++; added += Number(a) || 0; removed += Number(d) || 0;
    }
    return {files, added, removed, lines: added + removed};
  } finally { fs.rmSync(base, {recursive: true, force: true}); }
}
// 利用者が保守する部品のsourceの行数。
function uiLines(cond, dir) {
  const roots = {B: ['src/frontend/ui'], C: ['src/components/ui']}[cond];
  const found = [];
  const walk = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!roots && ['ui', 'components'].includes(e.name)) found.push(p); else walk(p); } } };
  const dirs = roots ? roots.map((r) => path.join(dir, r)) : (walk(path.join(dir, 'src')), found);
  let lines = 0;
  const count = (d) => { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = path.join(d, e.name); if (e.isDirectory()) count(p); else if (/\.(tsx?|jsx?|s?css)$/.test(e.name)) lines += fs.readFileSync(p, 'utf8').split('\n').length; } };
  dirs.forEach(count);
  return {dirs: dirs.map((d) => path.relative(dir, d)), lines};
}

const rows = [];
for (const s of scheduleOf(cfg).filter((x) => x.case !== 'seed')) {
  const id = `${s.case}-${s.cond}-r${s.rep}`;
  const meta = readJson(path.join(runsRoot, s.case, `${s.cond}-r${s.rep}`, 'meta.json'));
  const prep = readJson(path.join(measureRoot, `${id}.prep.json`));
  const m = readJson(path.join(measureRoot, `${id}.json`));
  const row = {id, case: s.case, condition: s.cond, rep: s.rep, generated: Boolean(meta)};
  if (meta) {
    const u = meta.usage ?? {};
    Object.assign(row, {costUsd: meta.costUsd, wallMs: meta.wallMs, numTurns: meta.numTurns, resultSubtype: meta.resultSubtype, abort: meta.abort, initModel: meta.initModel,
      inputTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null, cacheReadTokens: u.cache_read_input_tokens ?? null, cacheCreationTokens: u.cache_creation_input_tokens ?? null,
      toolCounts: meta.toolCounts, skillCalls: meta.skillCalls, changedFiles: meta.changedFiles.filter((f) => !f.path.startsWith('.claude/')).length, streamSha256: meta.streamSha256});
  }
  if (prep) Object.assign(row, {addedDependencies: prep.addedDependencies, dependencyProblems: prep.dependencyProblems, modifiedCheckFiles: prep.modifiedCheckFiles, generatedChanged: prep.generatedChanged, configChanged: prep.configChanged});
  row.measured = Boolean(m) && !(m.error && m.error !== 'build failed');
  if (m) {
    const st = m.steps ?? {};
    const c = m.counts ?? {};
    const mm = m.measure ?? {};
    row.measureError = m.error ?? null;
    row.buildOk = st.build ? st.build.code === 0 : false;
    row.typecheckOk = st.typecheck ? st.typecheck.code === 0 : null;
    row.checkOk = st.check ? st.check.code === 0 : null;
    row.rawValues = s.cond === 'B' ? (typeof c.stylelint === 'number' ? c.stylelint : 0) + (c.tokensByCheck?.['6'] ?? 0) + (c.tokensByCheck?.['8'] ?? 0) : s.cond === 'C' ? c.rawValues ?? null : null;
    row.tokenViolations = s.cond === 'B' ? (c.tokensByCheck?.['1'] ?? 0) + (c.tokensByCheck?.['5'] ?? 0) + (c.tokensByCheck?.['7'] ?? 0) : null;
    row.counts = c;
    row.lockPackages = m.lockPackages ?? null; row.nodeModulesMB = m.nodeModulesKB ? r1(m.nodeModulesKB / 1024) : null;
    row.installMs = st.install?.ms ?? null; row.buildMs = st.build?.ms ?? null;
    if (row.buildOk && mm.keyboardPass) {
      const kp = {...mm.keyboardPass};
      delete kp.passed; delete kp.total;
      if (s.case === 'dschange') {
        const base = seedBase[s.cond]; const now = mm.caseSteps?.styles;
        const keys = ['primary', 'secondary', 'quiet', 'header', 'cell'];
        kp.existingStylesUnchanged = Boolean(base && now) && ['light', 'dark'].every((t) => keys.every((k) => JSON.stringify(base[t]?.[k]) === JSON.stringify(now[t]?.[k])));
        kp.fieldGapIncreased = Boolean(base && now) && typeof now.light?.fieldGapPx === 'number' && now.light.fieldGapPx > base.light.fieldGapPx;
        row.changedStyles = base && now ? ['light', 'dark'].flatMap((t) => keys.filter((k) => JSON.stringify(base[t]?.[k]) !== JSON.stringify(now[t]?.[k])).map((k) => `${t}.${k}`)) : null;
        row.fieldGapPx = {seed: base?.light?.fieldGapPx ?? null, now: now?.light?.fieldGapPx ?? null};
      }
      row.keyboardFailed = Object.entries(kp).filter(([, v]) => !v).map(([k]) => k);
      row.keyboardPassed = Object.values(kp).filter(Boolean).length;
      row.axeSeriousCritical = mm.axeSeriousCritical ?? null;
      row.axeByScene = mm.axe ? Object.fromEntries(Object.entries(mm.axe).map(([k, v]) => [k, v.error ? 'error' : (v.violations ?? []).map((x) => `${x.id}:${x.impact}:${x.nodes}`)])) : null;
      row.jsGzipKB = mm.bundle?.jsGzip ? r1(mm.bundle.jsGzip / 1024) : null; row.cssGzipKB = mm.bundle?.cssGzip ? r1(mm.bundle.cssGzip / 1024) : null;
      row.lcpMs = mm.performance?.lcpMs ?? null; row.cls = mm.performance?.cls ?? null;
      row.ssrTheme = mm.theme ? Boolean(mm.theme.light?.ssrDataTheme && mm.theme.dark?.ssrDataTheme && mm.theme.backgroundDiffers) : null;
      row.hydrationErrors = mm.theme ? (mm.theme.light?.hydrationErrors ?? 0) + (mm.theme.dark?.hydrationErrors ?? 0) : null;
      row.reducedMotionMaxMs = mm.reducedMotion?.reduce?.maxTransitionOrAnimationMs ?? null;
      row.overflowPx = mm.japanese ? Math.max(...Object.values(mm.japanese).map((j) => Math.max(j.horizontalOverflowPx ?? 0, j.horizontalOverflowAfterLongInputPx ?? 0))) : null;
    } else row.keyboardPassed = 0;
    row.keyboardTotal = TOTAL[s.case];
    const prepared = path.join(measureRoot, id);
    if (fs.existsSync(prepared)) {
      row.uiSource = uiLines(s.cond, prepared);
      if (s.case === 'dschange') row.diff = diffStat(s.cond, prepared, cfg.cases.dschange.overlay[s.cond]);
    }
  }
  // 生成物に因る導入の失敗（依存の指定がexactでない、足した依存の導入に失敗した）は、buildの失敗と同じに数える（欠測にしない）。
  const genFault = prep && (!prep.installAllowed || (m?.error === 'npm ci failed' && prep.npmInstall));
  if (genFault) Object.assign(row, {measured: true, buildOk: false, keyboardPassed: 0, keyboardTotal: TOTAL[s.case], measureNote: !prep.installAllowed ? 'dependency spec not exact: not installed' : 'npm install of added dependencies failed'});
  rows.push(row);
}

// 採否の規則（MAIN_PLAN.md 6節）。
const sets = {A: {cases: ['form', 'lp', 'business', 'dashboard'], reps: [1, 2, 3]}, C: {cases: ['form', 'lp', 'business', 'dashboard', 'dschange'], reps: [1, 2]}};
const pick = (cond, set) => rows.filter((r) => r.condition === cond && set.cases.includes(r.case) && set.reps.includes(r.rep));
let judgedPairs = null;
if (blind && fs.existsSync(blind.key) && fs.existsSync(blind.judgements)) {
  const key = readJson(blind.key); const j = readJson(blind.judgements);
  judgedPairs = (j.pairs ?? []).map((p) => { const k = key.pairs.find((x) => x.id === p.id); const chosen = p.choice === 'left' ? k.left : p.choice === 'right' ? k.right : null; return {id: p.id, opponent: k.opponent, choice: p.choice ?? null, chosen}; });
}
const decision = {};
for (const opp of ['A', 'C']) {
  const set = sets[opp];
  const b = pick('B', set); const o = pick(opp, set);
  const missing = [...b, ...o].filter((r) => !r.generated || !r.measured).map((r) => r.id);
  const rate = (xs) => { const p = xs.reduce((a, r) => a + (r.keyboardPassed ?? 0), 0); const t = xs.reduce((a, r) => a + (r.keyboardTotal ?? 0), 0); return {passed: p, total: t, rate: t ? p / t : null}; };
  const pairs = b.map((x) => [x, o.find((y) => y.case === x.case && y.rep === x.rep)]).filter(([x, y]) => y && x.buildOk && y.buildOk);
  const axeB = pairs.reduce((a, [x]) => a + (x.axeSeriousCritical ?? 0), 0); const axeO = pairs.reduce((a, [, y]) => a + (y.axeSeriousCritical ?? 0), 0);
  const kb = rate(b); const ko = rate(o);
  const minimum = {keyboardRateB: kb, keyboardRateOpp: ko, axePairs: pairs.length, axeB, axeOpp: axeO, ok: kb.rate !== null && ko.rate !== null && kb.rate >= ko.rate && axeB <= axeO};
  const js = {B: median(b.filter((r) => r.buildOk).map((r) => r.jsGzipKB)), opp: median(o.filter((r) => r.buildOk).map((r) => r.jsGzipKB))};
  const cost = {B: median(b.map((r) => r.costUsd)), opp: median(o.map((r) => r.costUsd))};
  const wall = {B: median(b.map((r) => r.wallMs)), opp: median(o.map((r) => r.wallMs))};
  const c = {};
  if (judgedPairs) {
    const mine = judgedPairs.filter((p) => p.opponent === opp);
    const picked = mine.filter((p) => p.chosen);
    c.blind = {pairs: mine.length, picked: picked.length, B: picked.filter((p) => p.chosen === 'B').length, opp: picked.filter((p) => p.chosen === opp).length};
    c.blind.result = picked.length === 0 ? 'no comparison' : picked.length < 6 ? '未判定' : c.blind.B >= c.blind.opp;
  } else c.blind = {result: 'no comparison'};
  if (opp === 'C') {
    const db = b.filter((r) => r.case === 'dschange'); const dc = o.filter((r) => r.case === 'dschange');
    const sum = (xs, f) => xs.reduce((a, r) => (a === null || typeof f(r) !== 'number' ? null : a + f(r)), 0);
    c.dschange = {linesB: sum(db, (r) => r.diff?.lines), linesC: sum(dc, (r) => r.diff?.lines), rawB: sum(db, (r) => r.rawValues), rawC: sum(dc, (r) => r.rawValues)};
    c.dschange.result = [c.dschange.linesB, c.dschange.linesC, c.dschange.rawB, c.dschange.rawC].some((x) => x === null) ? '欠測' : c.dschange.linesB <= c.dschange.linesC && c.dschange.rawB <= c.dschange.rawC;
  }
  c.firstLoadJs = {...js, result: js.B !== null && js.opp !== null ? js.B <= 1.2 * js.opp : '欠測'};
  c.costAndTime = {cost, wall, result: [cost.B, cost.opp, wall.B, wall.opp].some((x) => x === null) ? '欠測' : cost.B <= 1.5 * cost.opp && wall.B <= 1.5 * wall.opp};
  const items = Object.values(c).map((x) => x.result);
  const trues = items.filter((x) => x === true).length;
  const need = opp === 'A' ? 2 : 3;
  const undecided = items.filter((x) => x !== true && x !== false).length;
  let verdict;
  if (!minimum.ok && !missing.length) verdict = '不合格（最低の基準）';
  else if (missing.length) verdict = minimum.ok ? '未判定（欠測）' : '未判定（欠測。最低の基準は今のデータで満たさない）';
  else if (c.blind.result === 'no comparison') verdict = trues >= need ? '未判定（ownerの比較が無い。比較を除けば必要数に届く）' : trues + undecided >= need ? '未判定（ownerの比較が無い）' : '不合格（ownerの比較の結果に依らず必要数に届かない）';
  else verdict = trues >= need ? '合格' : trues + undecided >= need ? '未判定' : '不合格';
  decision[opp] = {set, missing, minimum, criteria: c, need, trues, verdict};
}
const overall = Object.values(decision).some((d) => d.verdict.startsWith('不合格')) ? '不採用' : Object.values(decision).every((d) => d.verdict === '合格') ? '採用候補' : '未判定';
fs.mkdirSync(resultsDir, {recursive: true});
fs.writeFileSync(path.join(resultsDir, 'runs.json'), JSON.stringify({schema: 'asc-1880-main-runs/v1', rows}, null, 1) + '\n');
fs.writeFileSync(path.join(resultsDir, 'decision.json'), JSON.stringify({schema: 'asc-1880-main-decision/v1', overall, decision, judgedPairs}, null, 1) + '\n');
const cols = ['id', 'costUsd', 'wallMs', 'numTurns', 'outputTokens', 'buildOk', 'keyboard', 'axeSeriousCritical', 'jsGzipKB', 'rawValues', 'tokenViolations', 'diffLines'];
console.log(`| ${cols.join(' | ')} |\n| ${cols.map(() => '---').join(' | ')} |`);
for (const r of rows) {
  const v = {...r, costUsd: r.costUsd?.toFixed(3), wallMs: r.wallMs ? Math.round(r.wallMs / 1000) + 's' : null, keyboard: r.keyboardTotal ? `${r.keyboardPassed}/${r.keyboardTotal}` : null, diffLines: r.diff ? `${r.diff.files}f ${r.diff.lines}` : null};
  console.log(`| ${cols.map((k) => (v[k] === null || v[k] === undefined ? '—' : String(v[k]))).join(' | ')} |`);
}
console.log(JSON.stringify({overall, A: decision.A.verdict, C: decision.C.verdict}));
