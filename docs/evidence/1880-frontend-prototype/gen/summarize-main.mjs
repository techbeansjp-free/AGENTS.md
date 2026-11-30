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
const noFix = args.includes('--no-fix');
const bi = args.indexOf('--blind');
const blind = bi >= 0 ? {key: path.resolve(args[bi + 1]), judgements: path.resolve(args[bi + 2])} : null;
const cfg = loadConfig(cfgFile);
const TOTAL = {form: 10, lp: 7, business: 10, dashboard: 11, dschange: 12};
// 機能の手順（keyboard・focusでないもの）。最低の基準の合格率から除き、別に記録する（MAIN_PLAN.md 6節）。
const FN = new Set(['headingStructure', 'pricingShown', 'listTable', 'editLinksNamed', 'emptyState', 'overviewValues', 'resetClears', 'deleteButtonsNamed', 'dangerDistinct', 'existingStylesUnchanged', 'fieldGapIncreased']);
const KF_TOTAL = {form: 10, lp: 5, business: 7, dashboard: 10, dschange: 7};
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
  // 道具の失敗で自動のやり直し（run-main.mjs、<id>.retry.json）があれば、それを使う。
  const m0 = readJson(path.join(measureRoot, `${id}.json`));
  const retry = readJson(path.join(measureRoot, `${id}.retry.json`));
  const toolFail = (x) => Boolean(x) && ((x.error && x.error !== 'build failed' && !(x.error === 'npm ci failed' && prep?.npmInstall) && !/^server not ready/.test(x.error)) || (!x.error && !x.measure));
  const m1 = toolFail(m0) && retry ? retry : m0;
  // 固定の後の測定の直し（README）で測り直した結果（<id>.fix.json）。--no-fixで直す前の結果だけで集計する。
  const fix = noFix ? null : readJson(path.join(measureRoot, `${id}.fix.json`));
  const m = fix ?? m1;
  const usedFix = Boolean(fix);
  const row = {id, case: s.case, condition: s.cond, rep: s.rep, generated: Boolean(meta)};
  if (meta) {
    const u = meta.usage ?? {};
    Object.assign(row, {costUsd: meta.costUsd, wallMs: meta.wallMs, numTurns: meta.numTurns, resultSubtype: meta.resultSubtype, abort: meta.abort, initModel: meta.initModel,
      inputTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null, cacheReadTokens: u.cache_read_input_tokens ?? null, cacheCreationTokens: u.cache_creation_input_tokens ?? null,
      toolCounts: meta.toolCounts, skillCalls: meta.skillCalls, initTools: meta.initTools, isolationSha256: meta.isolationSha256 ?? null, readsOutsideWork: meta.readsOutsideWork?.length ?? null, permissionDenials: meta.permissionDenials ?? null,
      // Bashはtoolに無い（--tools）。呼出しの試みの数（結果はすべて「tool無し」の誤り。README）。
      bashAttempts: meta.toolCounts?.Bash ?? 0, changedFiles: meta.changedFiles.filter((f) => !f.path.startsWith('.claude/')).length, streamSha256: meta.streamSha256});
  }
  if (prep) Object.assign(row, {addedDependencies: prep.addedDependencies, dependencyProblems: prep.dependencyProblems, modifiedCheckFiles: prep.modifiedCheckFiles, generatedChanged: prep.generatedChanged, configChanged: prep.configChanged});
  // 失敗の分類（MAIN_PLAN.md 5節）。生成物の失敗：buildの失敗、起動後に`/`が2xxを返さない、依存の指定がexactでない、足した依存の導入の失敗。
  // 道具の失敗（欠測）：それ以外の誤り（npm ci・網・container）と、buildが成功したのに測定の結果（measure）が無いもの。
  const genFaultOf = () => {
    if (prep && !prep.installAllowed) return 'dependency spec not exact: not installed';
    if (!m) return null;
    if (m.error === 'build failed') return 'build failed';
    if (/^server not ready/.test(m.error ?? '')) return 'server did not serve / after build';
    if (m.error === 'npm ci failed' && prep?.npmInstall) return 'npm install of added dependencies failed';
    return null;
  };
  const genFault = genFaultOf();
  row.failure = genFault ? {kind: 'generated', reason: genFault} : !m ? (meta ? {kind: 'tool', reason: 'not measured'} : {kind: 'missing', reason: 'not generated'}) : m.error ? {kind: 'tool', reason: m.error} : !m.measure ? {kind: 'tool', reason: 'measure result missing'} : null;
  row.measured = Boolean(meta) && (Boolean(genFault) || (Boolean(m) && !m.error && Boolean(m.measure)));
  row.keyboardTotal = TOTAL[s.case];
  row.buildOk = Boolean(m?.steps?.build && m.steps.build.code === 0 && !genFault);
  if (m) {
    const st = m.steps ?? {};
    const c = m.counts ?? {};
    const mm = m.measure ?? {};
    row.typecheckOk = st.typecheck ? st.typecheck.code === 0 : null;
    row.checkOk = st.check ? st.check.code === 0 : null;
    const num = (v) => (typeof v === 'number' ? v : null);
    // 読めない結果は欠測（null）。Cの生成物のdirectoryの変更（prepare-measureの記録）は値の直書きに数える。
    row.rawValues = s.cond === 'B' ? (num(c.stylelint) === null || num(c.tokens) === null ? null : c.stylelint + (c.tokensByCheck?.['6'] ?? 0) + (c.tokensByCheck?.['8'] ?? 0))
      : s.cond === 'C' ? (num(c.rawValues) === null ? null : c.rawValues + (prep?.generatedChanged?.length ?? 0)) : null;
    row.tokenViolations = s.cond === 'B' ? (num(c.tokens) === null ? null : (c.tokensByCheck?.['1'] ?? 0) + (c.tokensByCheck?.['5'] ?? 0) + (c.tokensByCheck?.['7'] ?? 0)) : null;
    row.counts = c;
    row.lockPackages = m.lockPackages ?? null; row.nodeModulesMB = m.nodeModulesKB ? r1(m.nodeModulesKB / 1024) : null;
    row.installMs = st.install?.ms ?? null; row.buildMs = st.build?.ms ?? null;
    if (row.buildOk && mm.keyboardPass) {
      const stepsOf = (mx) => {
        const kp = {...mx.keyboardPass};
        delete kp.passed; delete kp.total;
        if (s.case === 'dschange') {
          const base = seedBase[s.cond]; const now = mx.caseSteps?.styles;
          const keys = ['primary', 'secondary', 'quiet', 'header', 'cell'];
          kp.existingStylesUnchanged = Boolean(base && now) && ['light', 'dark'].every((t) => keys.every((k) => JSON.stringify(base[t]?.[k]) === JSON.stringify(now[t]?.[k])));
          kp.fieldGapIncreased = Boolean(base && now) && typeof now.light?.fieldGapPx === 'number' && now.light.fieldGapPx > base.light.fieldGapPx;
        }
        return kp;
      };
      let kp = stepsOf(mm);
      // 失敗した手順のあるrunは、測定をもう1回行う（run-main.mjs）。手順は2回のどちらかで合格なら合格とする（全条件で同じ）。
      const re = readJson(path.join(measureRoot, `${id}.re.json`));
      if (re?.measure?.keyboardPass && re.steps?.build?.code === 0) {
        const kp2 = stepsOf(re.measure);
        row.remeasured = {first: Object.entries(kp).filter(([, v]) => !v).map(([k]) => k), second: Object.entries(kp2).filter(([, v]) => !v).map(([k]) => k)};
        kp = Object.fromEntries(Object.keys(kp).map((k) => [k, Boolean(kp[k] || kp2[k])]));
      }
      if (s.case === 'dschange') {
        const base = seedBase[s.cond]; const now = mm.caseSteps?.styles; const keys = ['primary', 'secondary', 'quiet', 'header', 'cell'];
        row.changedStyles = base && now ? ['light', 'dark'].flatMap((t) => keys.filter((k) => JSON.stringify(base[t]?.[k]) !== JSON.stringify(now[t]?.[k])).map((k) => `${t}.${k}`)) : null;
        row.fieldGapPx = {seed: base?.light?.fieldGapPx ?? null, now: now?.light?.fieldGapPx ?? null};
      }
      row.steps = kp;
      row.stepsFailed = Object.entries(kp).filter(([, v]) => !v).map(([k]) => k);
      row.keyboardPassed = Object.values(kp).filter(Boolean).length;
      row.kfPassed = Object.entries(kp).filter(([k, v]) => v && !FN.has(k)).length;
      row.kfTotal = Object.keys(kp).filter((k) => !FN.has(k)).length;
      row.axeSeriousCritical = mm.axeSeriousCritical ?? null;
      // 場面ごとの重大・深刻の件数（場面の誤りはnull）。
      row.axeScenes = mm.axe ? Object.fromEntries(Object.entries(mm.axe).map(([k, v]) => [k, v.error ? null : (v.byImpact?.serious ?? 0) + (v.byImpact?.critical ?? 0)])) : null;
      row.axeByScene = mm.axe ? Object.fromEntries(Object.entries(mm.axe).map(([k, v]) => [k, v.error ? 'error' : (v.violations ?? []).map((x) => `${x.id}:${x.impact}:${x.nodes}`)])) : null;
      row.jsGzipKB = mm.bundle?.jsGzip ? r1(mm.bundle.jsGzip / 1024) : null; row.cssGzipKB = mm.bundle?.cssGzip ? r1(mm.bundle.cssGzip / 1024) : null;
      row.lcpMs = mm.performance?.lcpMs ?? null; row.cls = mm.performance?.cls ?? null;
      row.ssrTheme = mm.theme ? Boolean(mm.theme.light?.ssrDataTheme && mm.theme.dark?.ssrDataTheme && mm.theme.backgroundDiffers) : null;
      row.hydrationErrors = mm.theme ? (mm.theme.light?.hydrationErrors ?? 0) + (mm.theme.dark?.hydrationErrors ?? 0) : null;
      row.reducedMotionMaxMs = mm.reducedMotion?.reduce?.maxTransitionOrAnimationMs ?? null;
      row.overflowPx = mm.japanese ? Math.max(...Object.values(mm.japanese).map((j) => Math.max(j.horizontalOverflowPx ?? 0, j.horizontalOverflowAfterLongInputPx ?? 0))) : null;
    }
    const prepared = path.join(measureRoot, id);
    if (fs.existsSync(prepared)) {
      row.uiSource = uiLines(s.cond, prepared);
      if (s.case === 'dschange') row.diff = diffStat(s.cond, prepared, cfg.cases.dschange.overlay[s.cond]);
    }
  }
  if (row.measured && !row.buildOk) Object.assign(row, {keyboardPassed: 0, kfPassed: 0, kfTotal: KF_TOTAL[s.case]});
  if (usedFix) row.measuredWithFix = true;
  rows.push(row);
}

// 採否の規則（MAIN_PLAN.md 6節）。
const sets = {A: {cases: ['form', 'lp', 'business', 'dashboard'], reps: [1, 2, 3]}, C: {cases: ['form', 'lp', 'business', 'dashboard', 'dschange'], reps: [1, 2]}};
const pick = (cond, set) => rows.filter((r) => r.condition === cond && set.cases.includes(r.case) && set.reps.includes(r.rep));
let judgedPairs = null;
if (blind && fs.existsSync(blind.key) && fs.existsSync(blind.judgements)) {
  const key = readJson(blind.key); const j = readJson(blind.judgements);
  // 片方が欠測（道具の失敗・未生成）の組は数えない（画面のある側が選ばれやすいため）。
  const rowOf = (cs, cond, rep) => rows.find((r) => r.case === cs && r.condition === cond && r.rep === rep);
  judgedPairs = (j.pairs ?? []).map((p) => { const k = key.pairs.find((x) => x.id === p.id); const excluded = [k.left, k.right].some((c) => { const r = rowOf(k.case, c, k.rep); return !r || !r.generated || !r.measured; }); const chosen = excluded ? null : p.choice === 'left' ? k.left : p.choice === 'right' ? k.right : null; return {id: p.id, case: k.case, rep: k.rep, opponent: k.opponent, choice: p.choice ?? null, excluded, chosen}; });
}
const decision = {};
for (const opp of ['A', 'C']) {
  const set = sets[opp];
  const b = pick('B', set); const o = pick(opp, set);
  const isMissing = (r) => !r.generated || !r.measured;
  const missing = [...b, ...o].filter(isMissing).map((r) => r.id);
  // keyboard・focusの合格率（機能の手順FNを除く）。欠測のrunは、最良の場合（Bは全合格・相手は全不合格）と、確定した分だけの場合を分けて数える。
  const rate = (xs, fill) => { let p = 0; let t = 0; for (const r of xs) { const tot = r.kfTotal ?? KF_TOTAL[r.case]; t += tot; p += isMissing(r) ? (fill ? tot : 0) : (r.kfPassed ?? 0); } return {passed: p, total: t, rate: t ? p / t : null}; };
  const kb = rate(b, false); const ko = rate(o, false);
  const kbBest = rate(b, true); const koWorst = rate(o, false);
  // axe：同じ(case, 回)の対の両方でbuildが成功し、両方で誤りの無い場面だけを比べる。
  let axeB = 0; let axeO = 0; let pairsUsed = 0; let scenesUsed = 0; let scenesExcluded = 0; let pairsMissing = 0;
  for (const x of b) {
    const y = o.find((z) => z.case === x.case && z.rep === x.rep);
    if (!y) continue;
    if (isMissing(x) || isMissing(y)) { pairsMissing++; continue; }
    if (!x.buildOk || !y.buildOk || !x.axeScenes || !y.axeScenes) continue;
    pairsUsed++;
    for (const sc of new Set([...Object.keys(x.axeScenes), ...Object.keys(y.axeScenes)])) {
      if (typeof x.axeScenes[sc] === 'number' && typeof y.axeScenes[sc] === 'number') { axeB += x.axeScenes[sc]; axeO += y.axeScenes[sc]; scenesUsed++; } else scenesExcluded++;
    }
  }
  const minimum = {keyboardRateB: kb, keyboardRateOpp: ko, axePairs: pairsUsed, axeScenes: scenesUsed, axeScenesExcluded: scenesExcluded, axePairsMissing: pairsMissing, axeB, axeOpp: axeO,
    ok: kb.rate !== null && ko.rate !== null && kb.rate >= ko.rate && axeB <= axeO,
    // 欠測があっても、Bに最も有利に置いて不合格なら確定（EVAL_PLAN.md 6節の優先）。
    failConfirmed: (kbBest.rate !== null && koWorst.rate !== null && kbBest.rate < koWorst.rate) || (pairsMissing === 0 && axeB > axeO)};
  const fnOf = (xs) => ({passed: xs.reduce((a, r) => a + (r.keyboardPassed ?? 0) - (r.kfPassed ?? 0), 0), total: xs.reduce((a, r) => a + (r.keyboardTotal ?? 0) - (r.kfTotal ?? KF_TOTAL[r.case]), 0)});
  const fnRate = {B: fnOf(b), opp: fnOf(o)};
  const js = {B: median(b.filter((r) => r.buildOk).map((r) => r.jsGzipKB)), opp: median(o.filter((r) => r.buildOk).map((r) => r.jsGzipKB))};
  const cost = {B: median(b.map((r) => r.costUsd)), opp: median(o.map((r) => r.costUsd))};
  const wall = {B: median(b.map((r) => r.wallMs)), opp: median(o.map((r) => r.wallMs))};
  const c = {};
  if (judgedPairs) {
    const mine = judgedPairs.filter((p) => p.opponent === opp);
    const picked = mine.filter((p) => p.chosen);
    c.blind = {pairs: mine.length, picked: picked.length, B: picked.filter((p) => p.chosen === 'B').length, opp: picked.filter((p) => p.chosen === opp).length};
    // 1〜5組は「未判定」：数えずに除く（必要数は変えない）。0組は比較が無い。
    c.blind.result = picked.length === 0 ? 'no comparison' : picked.length < 6 ? 'excluded' : c.blind.B >= c.blind.opp;
  } else c.blind = {result: 'no comparison'};
  if (opp === 'C') {
    const db = b.filter((r) => r.case === 'dschange'); const dc = o.filter((r) => r.case === 'dschange');
    const sum = (xs, f) => xs.reduce((a, r) => (a === null || typeof f(r) !== 'number' ? null : a + f(r)), 0);
    // 値の直書きはseedからの増分（seedの件数はseedsの測定。B・Cとも0）。buildの失敗したrunも差と件数は数える。
    c.dschange = {linesB: sum(db, (r) => r.diff?.lines), linesC: sum(dc, (r) => r.diff?.lines), rawB: sum(db, (r) => r.rawValues), rawC: sum(dc, (r) => r.rawValues)};
    c.dschange.result = [c.dschange.linesB, c.dschange.linesC, c.dschange.rawB, c.dschange.rawC].some((x) => x === null) ? 'missing' : c.dschange.linesB <= c.dschange.linesC && c.dschange.rawB <= c.dschange.rawC;
  }
  c.firstLoadJs = {...js, result: js.B !== null && js.opp !== null ? js.B <= 1.2 * js.opp : 'missing'};
  c.costAndTime = {cost, wall, result: [cost.B, cost.opp, wall.B, wall.opp].some((x) => x === null) ? 'missing' : cost.B <= 1.5 * cost.opp && wall.B <= 1.5 * wall.opp};
  const items = Object.values(c).map((x) => x.result).filter((x) => x !== 'excluded');
  const trues = items.filter((x) => x === true).length;
  const open = items.filter((x) => x === 'missing' || x === 'no comparison').length;
  const need = opp === 'A' ? 2 : 3;
  let verdict;
  if (minimum.failConfirmed) verdict = '不合格（最低の基準。確定）';
  else if (missing.length) verdict = '未判定（欠測）';
  else if (!minimum.ok) verdict = '不合格（最低の基準）';
  else if (minimum.axePairs === 0) verdict = '未判定（axeを比べる対が無い）';
  else if (trues >= need) verdict = '合格';
  else if (trues + open < need) verdict = '不合格（必要数に届かない）';
  else verdict = c.blind.result === 'no comparison' ? '未判定（ownerの比較が無い）' : '未判定（欠測）';
  decision[opp] = {set, missing, minimum, functionalStepsPassed: fnRate, criteria: c, need, trues, open, verdict};
}
const overall = Object.values(decision).some((d) => d.verdict.startsWith('不合格')) ? '不採用' : Object.values(decision).every((d) => d.verdict === '合格') ? '採用候補' : '未判定';
fs.mkdirSync(resultsDir, {recursive: true});
fs.writeFileSync(path.join(resultsDir, 'runs.json'), JSON.stringify({schema: 'asc-1880-main-runs/v1', functionalSteps: [...FN], rows}, null, 1) + '\n');
fs.writeFileSync(path.join(resultsDir, 'decision.json'), JSON.stringify({schema: 'asc-1880-main-decision/v1', overall, decision, judgedPairs}, null, 1) + '\n');
const cols = ['id', 'costUsd', 'wallMs', 'numTurns', 'outputTokens', 'buildOk', 'kf', 'all', 'axeSeriousCritical', 'jsGzipKB', 'rawValues', 'tokenViolations', 'diffLines', 'failure'];
console.log(`| ${cols.join(' | ')} |\n| ${cols.map(() => '---').join(' | ')} |`);
for (const r of rows) {
  const v = {...r, costUsd: r.costUsd?.toFixed(3), wallMs: r.wallMs ? Math.round(r.wallMs / 1000) + 's' : null, kf: r.kfTotal ? `${r.kfPassed}/${r.kfTotal}` : null, all: r.keyboardTotal ? `${r.keyboardPassed ?? 0}/${r.keyboardTotal}` : null,
    diffLines: r.diff ? `${r.diff.files}f ${r.diff.lines}` : null, failure: r.failure ? `${r.failure.kind}: ${r.failure.reason}` : null};
  console.log(`| ${cols.map((k) => (v[k] === null || v[k] === undefined ? '—' : String(v[k]))).join(' | ')} |`);
}
console.log(JSON.stringify({overall, A: decision.A.verdict, C: decision.C.verdict}));
