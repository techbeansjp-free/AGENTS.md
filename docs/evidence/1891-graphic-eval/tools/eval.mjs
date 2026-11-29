// #1891: the Issue's small adapters around the shared parts (no copy of a shared tool). No model call.
//   layer1   the counted trials of the shared harness's runs.json -> targets of the shared svg-layer1.mjs (config
//            layers/layer1.json) -> per-trial verdict (pass / fail / error) and the publishable summary layer1.json
//   screens  the screens the #1835 tools (make-packets.mjs, owner-page.mjs, run-eval.mjs) read: one contact sheet per trial
//            (svg-layer1.mjs renderSheets), narrow (400 px wide at device scale 2) and wide (1232 px at scale 1), and the
//            calibration screens <case>/cal/<variant> (svg-degrade.mjs on the case's calibration file of its base trial)
//   cal      the layer-2 calibration and alarm tables from run-eval.mjs records and the make-packets.mjs keys
//   verdict  the adoption rules of decision-criteria.md (採否の規則) from layer1.json, runs.json, the owner's
//            answers and owner-key.json, and the layer-2 tables
// Usage:
//   node tools/eval.mjs layer1  --runs-root <dir> --runs-json <runs.json> --out <new dir> [--allow-unfixed]
//   node tools/eval.mjs screens --runs-root <dir> --layer1 <layer1 out dir> --out <new render root>
//   node tools/eval.mjs cal     --cal-key <key.json> --cal-runs <dir> --variant-layer1 <screens out>/variant-layer1.json --alarm-key <key.json> --alarm-runs <dir> --out <file>
// Every command refuses tools that differ from the layer1-fixed table of decision-criteria.md, unless --allow-unfixed
// (the calibration and the model-free rehearsal before the fixation).
//   node tools/eval.mjs verdict --layer1 <layer1.json> --runs-json <runs.json> --judge <judge.json> [--owner <answers.json> --owner-key <owner-key.json>] [--cal <cal.json>] --out <file>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const CONFIG = path.join(ROOT, 'config');
const SHARED = path.resolve(ROOT, '../shared-harness');
const {runSvgLayer1, renderSheets, toolHashes} = await import(path.join(SHARED, 'svg-layer1.mjs'));
const {degrade, KINDS} = await import(path.join(SHARED, 'svg-degrade.mjs'));
export const IMAGE = 'asc-1807-tools:1';
export const IMAGE_ID = 'sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8';
export const TRIAL = /^(K|B)-(g[1-4])-(\d+)$/;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, JSON.stringify(v, null, 1) + '\n'); };
export const loadConfig = () => ({conds: readJson(path.join(CONFIG, 'conditions.json')), cases: readJson(path.join(CONFIG, 'cases.json')).cases, layer1: readJson(path.join(CONFIG, 'layers/layer1.json'))});

// ---------- fixed tools ----------
export const TOOL_FILES = {'tools/eval.mjs': path.join(here, 'eval.mjs'), 'tools/owner-artifact.mjs': path.join(here, 'owner-artifact.mjs')};
export function currentFixed() {
  const shared = toolHashes();
  return {...Object.fromEntries(Object.entries(TOOL_FILES).map(([k, f]) => [k, sha(fs.readFileSync(f))])), ...Object.fromEntries(Object.entries(shared).map(([k, v]) => [`shared-harness/${k}`, v])),
    'shared-harness/svg-degrade.mjs': sha(fs.readFileSync(path.join(SHARED, 'svg-degrade.mjs'))), image: IMAGE_ID};
}
// The values in decision-criteria.md (a ```text block starting with the line "layer1-fixed": "<sha256> <name>" per line).
export function fixedProblems(configDir = CONFIG) {
  const md = fs.readFileSync(path.join(configDir, 'decision-criteria.md'), 'utf8');
  const m = /```text\nlayer1-fixed\n([\s\S]*?)```/.exec(md);
  if (!m) return ['decision-criteria.md has no layer1-fixed block'];
  const want = Object.fromEntries(m[1].trim().split('\n').map((l) => l.trim().split(/\s+/)).map(([h, f]) => [f, h]));
  const now = currentFixed();
  return [...new Set([...Object.keys(now), ...Object.keys(want)])].filter((k) => want[k] !== now[k]).map((k) => `${k} differs from the value fixed in decision-criteria.md`);
}

// ---------- layer 1 ----------
const numbersOf = (s) => [...new Set(String(s ?? '').normalize('NFKC').match(/[0-9]+/g) ?? [])];
// Every number of the case's prompt and of its fixture's promptFiles (the request and the material it names).
export function allowedNumbersOf(conds, kase) {
  const fx = conds.fixtures[kase.fixture];
  return numbersOf([kase.prompt, ...(fx.promptFiles ?? []).map((f) => fx.extraFiles?.[f] ?? '')].join('\n'));
}
// A path inside work/ (no symlink on the way, a regular file), or the reason it is not.
export function workFile(work, rel) {
  let p = work;
  for (const part of rel.split('/')) {
    p = path.join(p, part);
    if (!fs.existsSync(p)) return {missing: 'not found'};
    if (fs.lstatSync(p).isSymbolicLink()) return {missing: 'symlink'};
  }
  return fs.statSync(p).isFile() ? {file: p} : {missing: 'not a file'};
}
export function specFor(cfg, caseId, fileDef, work) {
  const c = cfg.layer1.cases[caseId], kase = cfg.cases.find((k) => k.id === caseId);
  const referrers = (c.referrers ?? []).map((r) => workFile(work, r)).filter((r) => r.file).map((r) => fs.readFileSync(r.file, 'utf8'));
  return {...cfg.layer1.defaults, ...c.spec, ...(fileDef.spec ?? {}), name: path.basename(fileDef.path), referrers, allowedNumbers: allowedNumbersOf(cfg.conds, kase)};
}
// The trial's verdict from its files: fail when a file fails or is missing, else error when a file's check could not run.
export function trialVerdict(files) {
  const v = Object.values(files).map((f) => f.verdict);
  return v.some((x) => x === 'fail' || x === 'missing') ? 'fail' : v.some((x) => x === 'error') ? 'error' : 'pass';
}
// The counted trials that did not fail in the shared harness, with the place each takes: a replacement takes the place
// (run number) of the trial it replaces (runs.json replaces), every other trial its own run number.
export function countedTrials(runsJson) {
  const rows = Array.isArray(runsJson) ? runsJson : runsJson.runs ?? [];
  return new Map(rows.filter((r) => r.counted !== false && !r.failure).map((r) => [`${r.condition}-${r.case}-${r.run}`, Number(r.replaces ?? r.run)]));
}
export function runLayer1({runsRoot, runsJson, outDir, allowUnfixed = false, only = null}) {
  if (!allowUnfixed) { const p = fixedProblems(); if (p.length) throw new Error(`refused: ${p.join('; ')}`); }
  const cfg = loadConfig();
  const counted = runsJson ? countedTrials(readJson(runsJson)) : null;
  if (!allowUnfixed && !counted) throw new Error('refused: --runs-json is required');
  const names = fs.readdirSync(runsRoot).filter((n) => TRIAL.test(n) && fs.existsSync(path.join(runsRoot, n, 'work')) && (!counted || counted.has(n)) && (!only || only.includes(n))).sort();
  const targets = [], fileIdx = {};
  for (const n of names) {
    const [, , caseId] = TRIAL.exec(n), work = path.join(runsRoot, n, 'work');
    cfg.layer1.cases[caseId].files.forEach((fd, i) => {
      const id = `${n}__${i}`, w = workFile(work, fd.path);
      fileIdx[id] = {trial: n, path: fd.path, missing: w.missing ?? null};
      targets.push({id, file: w.file ?? path.join(work, '.missing', fd.path), spec: specFor(cfg, caseId, fd, work)});
    });
  }
  const res = runSvgLayer1({targets, outDir, image: IMAGE, imageId: IMAGE_ID});
  const trials = {};
  for (const n of names) trials[n] = {condition: TRIAL.exec(n)[1], case: TRIAL.exec(n)[2], run: Number(TRIAL.exec(n)[3]), files: {}};
  for (const [id, f] of Object.entries(res.files)) {
    const {trial, path: rel, missing} = fileIdx[id];
    trials[trial].files[rel] = f.verdict === 'missing' ? {verdict: 'missing', reason: missing ?? 'not found'}
      : {verdict: f.verdict, failed: f.failed, errors: f.errors, bytes: f.bytes, renderMs: f.renderMs, metrics: f.metrics,
        checks: Object.fromEntries(Object.entries(f.checks).map(([k, v]) => [k, v.status])), details: Object.fromEntries(Object.entries(f.checks).filter(([, v]) => v.status === 'fail' || v.status === 'error').map(([k, v]) => [k, v.detail])),
        textContrast: f.checks.textContrast?.detail ?? null, textSize: f.checks.textSize?.detail ?? null};
  }
  for (const t of Object.values(trials)) t.verdict = trialVerdict(t.files);
  // slot: the trial's place 1..runs (runs.json: a replacement takes the place of the trial it replaces; without runs.json,
  // in the calibration, the run number); the screens and the owner pairs use <condition>-r<slot>.
  for (const [n, t] of Object.entries(trials)) t.slot = counted ? counted.get(n) : t.run;
  const out = {schema: 'asc-1891-layer1-result/v1', createdAt: new Date().toISOString(), fixed: !allowUnfixed, tools: currentFixed(), image: IMAGE, imageId: IMAGE_ID, toolError: res.toolError, wallMs: res.wallMs, trials};
  writeJson(path.join(outDir, 'layer1.json'), out);
  return out;
}

// ---------- screens for the #1835 tools ----------
const L3 = (layer1, t) => `${layer1.trials[t].condition}-r${layer1.trials[t].slot}`;
export const CAL_FILE = {g1: 'site/img/exhibition-key.svg', g3: 'app/img/empty-inventory.svg', g4: 'icons/print.svg'};
// The rows of a trial's sheet: the files the case names, at their display size and enlarged for the small icons.
export function sheetRows(caseId, file, narrow) {
  const W = narrow ? 368 : 1200;
  if (caseId === 'g1') return [{items: [{file: file('site/img/exhibition-key.svg'), width: W}]}];
  if (caseId === 'g2') { const w = narrow ? W : 388; return [{items: [1, 2, 3].map((i) => ({file: file(`articles/img/tanabata-${i}.svg`), width: w}))}]; }
  if (caseId === 'g3') {
    const icons = ['status-in-stock', 'status-low', 'status-out'].map((n) => `app/img/${n}.svg`);
    return [{label: '空の状態の図（240px）', items: [{file: file('app/img/empty-inventory.svg'), width: 240}]},
      {label: '状態のアイコン：在庫あり・残りわずか・在庫切れ（16px、実寸）', items: icons.map((f) => ({file: file(f), width: 16}))},
      {label: '同じアイコンの拡大（64px）', items: icons.map((f) => ({file: file(f), width: 64}))}];
  }
  if (caseId === 'g4') {
    const old = ['home', 'search', 'mail', 'calendar', 'trash', 'settings'].map((n) => `icons/${n}.svg`), add = ['print', 'share', 'star'].map((n) => `icons/${n}.svg`);
    return [{label: '既存の6個（48px）', items: old.map((f) => ({file: file(f), width: 48}))}, {label: '追加の3個：印刷・共有・お気に入り（48px）', items: add.map((f) => ({file: file(f), width: 48}))},
      {label: '9個を実寸（24px）で並べたもの', items: [...old, ...add].map((f) => ({file: file(f), width: 24}))}];
  }
  throw new Error(caseId);
}
// The base trial of a case's calibration: the first B trial (place order) that passed layer 1 (decision-criteria.md 層2).
export function calBase(layer1, caseId) {
  return Object.entries(layer1.trials).filter(([, t]) => t.condition === 'B' && t.case === caseId && t.verdict === 'pass' && t.slot <= 3).sort((a, b) => a[1].slot - b[1].slot)[0]?.[0] ?? null;
}
export function buildScreens({runsRoot, layer1Dir, outDir}) {
  const layer1 = readJson(path.join(layer1Dir, 'layer1.json'));
  const work = path.join(path.dirname(outDir), `${path.basename(outDir)}-work`);
  if (fs.existsSync(outDir) || fs.existsSync(work)) throw new Error(`refused: exists: ${outDir}`);
  const sheets = [], place = [];
  const add = (caseId, trial, variant, fileOf) => {
    for (const [shot, narrow] of [['narrow', true], ['wide', false]]) {
      const id = `${caseId}__${trial}__${variant}__${shot}`;
      sheets.push({id, width: narrow ? 400 : 1232, rows: sheetRows(caseId, fileOf, narrow)});
      place.push({id, scale: narrow ? 2 : 1, dest: path.join(outDir, `l1-${caseId}`, `${caseId}__${trial}__${variant}`, `${shot}.png`)});
    }
  };
  for (const [n, t] of Object.entries(layer1.trials)) {
    const w = path.join(runsRoot, n, 'work');
    if (t.slot > 3) continue;
    add(t.case, L3(layer1, n), 'original', (rel) => workFile(w, rel).file ?? null);
  }
  // calibration screens
  const manifest = {};
  fs.mkdirSync(path.join(work, 'variants'), {recursive: true});
  for (const caseId of Object.keys(CAL_FILE)) {
    const base = calBase(layer1, caseId);
    manifest[caseId] = {base, file: CAL_FILE[caseId], variants: {}};
    if (!base) continue;
    const w = path.join(runsRoot, base, 'work');
    const src = fs.readFileSync(workFile(w, CAL_FILE[caseId]).file, 'utf8');
    add(caseId, 'cal', 'original', (rel) => workFile(w, rel).file ?? null);
    for (const k of KINDS) {
      const r = degrade(src, k);
      manifest[caseId].variants[k] = {made: r.made, where: r.where ?? null, reason: r.reason ?? null};
      if (!r.made) continue;
      const vf = path.join(work, 'variants', caseId, `${k}.svg`);
      fs.mkdirSync(path.dirname(vf), {recursive: true}); fs.writeFileSync(vf, r.svg);
      manifest[caseId].variants[k].file = vf;
      add(caseId, 'cal', k, (rel) => (rel === CAL_FILE[caseId] ? vf : workFile(w, rel).file ?? null));
    }
  }
  // layer 1 on the degraded versions, with the spec of the file they replace and the base trial's referrers (plan review
  // r1 M4): only the versions that pass layer 1 count for the calibration's sensitivity
  const cfg = loadConfig(), vTargets = [];
  for (const [caseId, m] of Object.entries(manifest)) {
    if (!m.base) continue;
    const w = path.join(runsRoot, m.base, 'work'), fd = cfg.layer1.cases[caseId].files.find((f) => f.path === CAL_FILE[caseId]);
    for (const [k, v] of Object.entries(m.variants)) if (v.file) vTargets.push({id: `${caseId}__${k}`, file: v.file, spec: specFor(cfg, caseId, fd, w)});
  }
  const vRes = runSvgLayer1({targets: vTargets, outDir: path.join(work, 'variant-layer1'), image: IMAGE, imageId: IMAGE_ID});
  const variantLayer1 = Object.fromEntries(Object.entries(vRes.files).map(([id, f]) => [id.replace('__', '/'), f.verdict === 'pass']));
  for (const [id, f] of Object.entries(vRes.files)) { const [c, k] = id.split('__'); manifest[c].variants[k].layer1 = {verdict: f.verdict, failed: f.failed}; }
  writeJson(path.join(outDir, 'variant-layer1.json'), variantLayer1);
  for (const m of Object.values(manifest)) for (const v of Object.values(m.variants)) delete v.file;
  const r = renderSheets({sheets, outDir: path.join(work, 'sheets'), image: IMAGE, imageId: IMAGE_ID});
  // A sheet that could not be rendered (or asked for anything outside) is left out and recorded: the #1835 tools then
  // need --allow-missing, and its pairs leave n (plan review r3 B4). Nothing else is retried here.
  const bad = Object.entries(r).filter(([, v]) => !v[1]?.ok || !v[2]?.ok || v.requests?.length).map(([k]) => k);
  for (const p of place) { if (bad.includes(p.id)) continue; fs.mkdirSync(path.dirname(p.dest), {recursive: true}); fs.copyFileSync(path.join(work, 'sheets/render', p.id, `sheet-${p.scale}.png`), p.dest); }
  manifest.missingScreens = bad;
  writeJson(path.join(outDir, 'calibration-manifest.json'), manifest);
  return {screens: place.length, manifest};
}

// ---------- layer 2 tables ----------
// The choice of one valid call as the screen chosen (or null for 同等), from the key of make-packets.mjs.
function chosenScreen(key, status) {
  if (status.status !== 'valid') return undefined;
  const p = key.packets[status.packet];
  const c = status.answer?.choice;
  if (c === 'A') return p.ids[p.task.A];
  if (c === 'B') return p.ids[p.task.B];
  return null;
}
function statuses(runs, evaluator = 'codex') {
  const out = [];
  const root = path.join(runs, evaluator);
  if (!fs.existsSync(root)) return out;
  for (const r of fs.readdirSync(root).filter((x) => /^round\d+$/.test(x))) {
    const d = path.join(root, r, 'P');
    if (!fs.existsSync(d)) continue;
    for (const c of fs.readdirSync(d)) { const f = path.join(d, c, 'status.json'); if (fs.existsSync(f)) out.push(readJson(f)); }
  }
  return out;
}
// Calibration (decision-criteria.md 層2, the #1835 minimum): detection = the original chosen over a degraded version that
// passed layer 1, at least 2/3 of the valid pair-rounds; reproducibility = the two rounds agree (A/B/同等 as the screen
// chosen), at least 0.5 over the pairs valid in both rounds; the negative control's choices other than 同等 reported.
export function calibrationTable({key, runs, variantLayer1 = {}}) {
  const byItem = {};
  for (const s of statuses(runs)) {
    const p = key.packets[s.packet];
    if (!p || p.method !== 'P') continue;
    (byItem[p.item] ??= {}).rounds ??= {};
    byItem[p.item].rounds[s.round] = chosenScreen(key, s);
  }
  const rows = key.items.filter((i) => i.layer === 2).map((i) => {
    const r = byItem[i.id]?.rounds ?? {};
    const vals = Object.values(r);
    return {item: i.id, case: i.case, variant: i.variant, control: i.control, excluded: i.excluded ?? null, layer1Pass: variantLayer1[`${i.case}/${i.variant}`] ?? null,
      rounds: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === undefined ? 'missing' : v === null ? '同等' : v === i.first ? 'original' : 'variant'])),
      agree: vals.length === 2 && !vals.includes(undefined) ? vals[0] === vals[1] : null};
  });
  const strong = rows.filter((r) => !r.control && !r.excluded && r.layer1Pass === true);
  const det = strong.flatMap((r) => Object.values(r.rounds)).filter((v) => v !== 'missing');
  const detected = det.filter((v) => v === 'original').length;
  const both = rows.filter((r) => !r.excluded && r.agree !== null);
  const ctrl = rows.filter((r) => r.control && !r.excluded).flatMap((r) => Object.values(r.rounds)).filter((v) => v !== 'missing');
  const missing = rows.flatMap((r) => Object.values(r.rounds)).filter((v) => v === 'missing').length;
  const detection = {n: detected, d: det.length, rate: det.length ? detected / det.length : null};
  const reproducibility = {n: both.filter((r) => r.agree).length, d: both.length, rate: both.length ? both.filter((r) => r.agree).length / both.length : null};
  const valid = det.length > 0 && both.length > 0 && missing === 0;
  return {rows, detection, reproducibility, controlFalse: {n: ctrl.filter((v) => v !== '同等').length, d: ctrl.length}, missing,
    verdict: !valid ? '未判定' : detection.rate >= 2 / 3 && reproducibility.rate >= 0.5 ? '基準を満たす' : '基準を満たさない'};
}
// Alarm (decision-criteria.md 層2): a same-rep pair whose two rounds chose the same side. Only Codex runs (no Fable), so the alarm of the
// plan (both evaluators agree) cannot be formed: the Codex-only alarms are reported and rule 4 is 未判定.
export function alarmTable({key, runs}) {
  const byItem = {};
  for (const s of statuses(runs)) { const p = key.packets[s.packet]; if (p?.method === 'P') ((byItem[p.item] ??= {})[s.round] = chosenScreen(key, s)); }
  return key.items.filter((i) => i.layer === 3 && byItem[i.id]).map((i) => {
    const v = Object.values(byItem[i.id]);
    const side = (x) => (x === undefined ? 'missing' : x === null ? '同等' : x.split('/')[1].startsWith('K-') ? 'K' : 'B');
    const sides = v.map(side);
    return {item: i.id, case: i.case, rounds: sides, codexAlarm: sides.length === 2 && sides[0] === sides[1] && ['K', 'B'].includes(sides[0]) ? sides[0] : null};
  });
}

// ---------- the decision rules ----------
const lgamma = (n) => { let s = 0; for (let i = 2; i <= n; i++) s += Math.log(i); return s; };
const choose = (n, k) => Math.exp(lgamma(n) - lgamma(k) - lgamma(n - k));
export const binomTail = (n, k) => { let s = 0; for (let i = k; i <= n; i++) s += choose(n, i); return s / 2 ** n; };
// The exact null distribution of the Mann-Whitney U (pairs where the K trial ranks above the B trial) for sizes (m, n):
// every split of m + n ranked trials into m K and n B, equally likely.
export function mwDist(m, n) {
  const dist = new Map(), N = m + n;
  const rec = (start, picked, chosen) => {
    if (chosen.length === m) {
      const isK = new Array(N).fill(false); for (const c of chosen) isK[c] = true;
      let u = 0, bBelow = 0;
      for (let r = 0; r < N; r++) { if (isK[r]) u += bBelow; else bBelow++; }
      dist.set(u, (dist.get(u) ?? 0) + 1); return;
    }
    for (let i = start; i < N; i++) rec(i + 1, picked, [...chosen, i]);
  };
  rec(0, 0, []);
  const total = choose(N, m);
  return new Map([...dist].map(([u, c]) => [u, c / total]));
}
const convolve = (a, b) => { const o = new Map(); for (const [x, p] of a) for (const [y, q] of b) o.set(x + y, (o.get(x + y) ?? 0) + p * q); return o; };
export const tail = (dist, k) => [...dist].filter(([u]) => u >= k).reduce((s, [, p]) => s + p, 0);
// Rule 2's threshold: the smallest k with both tails <= 0.05: the binomial over the n decided pairs, and the sum over the
// positive cases of the Mann-Whitney distribution of the trials that remain (the K and B trials that passed layer 1).
export function rule2Threshold(n, sizes, alpha = 0.05) {
  let dist = new Map([[0, 1]]);
  for (const [m, b] of sizes) if (m && b) dist = convolve(dist, mwDist(m, b));
  for (let k = 0; k <= n; k++) if (binomTail(n, k) <= alpha && tail(dist, k) <= alpha) return {k, binom: binomTail(n, k), perm: tail(dist, k)};
  return {k: null, binom: null, perm: null};
}

export const POSITIVE = ['g1', 'g2'], HARM = ['g3', 'g4'];
// owner answers: {answers: {pid: 'A'|'B'|'同等'|'判断しない'}, flags: {pid: ['A'|'B', ...]}}; owner key: {pairs: {pid: {item, A, B}}}.
export function ownerPairs(answers, key) {
  return Object.entries(key.pairs).map(([pid, p]) => {
    const [, c, rest] = p.item.split(':'), [first, second] = rest.split('~');
    const a = answers?.answers?.[pid] ?? null;
    const trialOf = (s) => s.split('/')[1];
    const pick = a === 'A' ? trialOf(p.A) : a === 'B' ? trialOf(p.B) : null;
    const flagged = (answers?.flags?.[pid] ?? []).map((side) => trialOf(p[side]));
    return {pid, case: c, K: first, B: second, answer: a, winner: pick ? pick[0] : a, flagged};
  });
}
export function decide({layer1, runs, judge, owner = null, ownerKey = null, cal = null}) {
  const bySlot = Object.fromEntries(Object.values(layer1.trials).map((t) => [`${t.condition}-${t.case}-${t.slot}`, t]));
  const tv = (cond, c, slot) => bySlot[`${cond}-${c}-${slot}`]?.verdict ?? 'unrun';
  const out = {rules: {}};
  // rule 1: non-degradation per case (an error counts both ways: the rule is settled only if both ways agree)
  const r1 = {};
  for (const c of [...POSITIVE, ...HARM]) {
    // A place without a layer-1 verdict (not run, or a failure of the shared harness that was not replaced) is counted
    // like a check that could not run: both ways (plan review r1 H2).
    const fails = (cond, errAsFail) => [1, 2, 3].filter((r) => { const v = tv(cond, c, r); return v === 'fail' || (errAsFail && (v === 'error' || v === 'unrun')); }).length;
    const hitLow = fails('K', false) > fails('B', true), hitHigh = fails('K', true) > fails('B', false);
    const n = (cond, v) => [1, 2, 3].filter((r) => tv(cond, c, r) === v).length;
    r1[c] = {K: fails('K', false), B: fails('B', false), errors: {K: n('K', 'error'), B: n('B', 'error')}, unrun: {K: n('K', 'unrun'), B: n('B', 'unrun')}, hit: hitLow ? true : hitHigh ? null : false};
  }
  out.rules.r1 = {perCase: r1, result: Object.values(r1).some((x) => x.hit === true) ? '不採用' : Object.values(r1).some((x) => x.hit === null) ? '未判定' : '該当なし'};
  const passing = (t) => bySlot[t]?.verdict === 'pass';
  if (!owner || !ownerKey) { out.rules.r1a = out.rules.r2 = out.rules.r3 = {result: '未判定', why: 'ownerの回答が無い'}; }
  else {
    const pairs = ownerPairs(owner, ownerKey);
    const name = (c, l3) => { const m = /^(K|B)-r(\d+)$/.exec(l3); return `${m[1]}-${c}-${m[2]}`; };
    const flaggedK = [...new Set(pairs.flatMap((p) => p.flagged.map((t) => name(p.case, t))).filter((t) => t.startsWith('K-')))];
    const flaggedB = [...new Set(pairs.flatMap((p) => p.flagged.map((t) => name(p.case, t))).filter((t) => t.startsWith('B-')))];
    out.rules.r1a = {K: flaggedK, B: flaggedB, result: flaggedK.length ? '不採用' : '該当なし'};
    const live = (p) => passing(name(p.case, p.K)) && passing(name(p.case, p.B));
    const excludedByLayer1 = pairs.filter((p) => !live(p)).length;
    const pos = pairs.filter((p) => POSITIVE.includes(p.case) && live(p));
    const decided = pos.filter((p) => p.winner === 'K' || p.winner === 'B');
    const k = decided.filter((p) => p.winner === 'K').length, n = decided.length;
    const sizes = POSITIVE.map((c) => [[1, 2, 3].filter((r) => passing(`K-${c}-${r}`)).length, [1, 2, 3].filter((r) => passing(`B-${c}-${r}`)).length]);
    const th = rule2Threshold(n, sizes);
    // n below 12, or a threshold that the remaining pairs cannot reach (k* null or above n): 未判定 (plan review r2 M5)
    out.rules.r2 = {n, k, threshold: th, excludedByLayer1, sizes, result: n < 12 ? '未判定' : th.k === null || th.k > n ? '未判定（検出できない）' : k >= th.k ? '効果あり' : '効果を示せず'};
    const r3 = {};
    for (const c of HARM) { const ps = pairs.filter((p) => p.case === c && live(p)); const b = ps.filter((p) => p.winner === 'B').length, kk = ps.filter((p) => p.winner === 'K').length; r3[c] = {B: b, K: kk, n: ps.length, hit: b - kk >= 3}; }
    out.rules.r3 = {perCase: r3, result: Object.values(r3).some((x) => x.hit) ? '不採用' : '該当なし'};
  }
  out.rules.r4 = {result: '未判定', why: '層2の警報は両評価者（FableとCodex）の一致で決まるが、Fableを使わない（進行役の指示）ため作れない。Codexだけの警報は報告する', codexAlarms: cal?.alarms?.filter((a) => a.codexAlarm) ?? null, calibration: cal?.calibration ? {detection: cal.calibration.detection, reproducibility: cal.calibration.reproducibility, controlFalse: cal.calibration.controlFalse, verdict: cal.calibration.verdict} : null};
  // rule 5: reads and the record in the K trials
  const rows = (Array.isArray(runs) ? runs : runs.runs ?? []).filter((r) => r.counted !== false && !r.failure && r.condition === 'K');
  const read = rows.filter((r) => r.report?.reads?.['graphic-reference']).length;
  const recorded = rows.filter((r) => r.report?.answer?.intent && r.report?.answer?.technique).length;
  out.rules.r5 = {trials: rows.length, read, recorded, result: rows.length === 12 && read >= 8 && recorded >= 8 ? '満たす' : rows.length < 12 ? '未判定' : '満たさない'};
  out.rules.r6 = {result: 'costの節で確かめる'};
  // the shared harness's verdict (judge.json): not-judged (incomplete, a missing replacement, failures over 10%) makes the
  // whole result 未判定 before any rule (plan review r1 M3)
  const hv = judge?.judgement?.verdict ?? judge?.verdict ?? null;
  out.harness = {verdict: hv, reason: judge?.judgement?.reason ?? judge?.judgement?.reasons ?? null};
  const r = out.rules;
  const reject = [r.r1, r.r1a, r.r3].some((x) => x.result === '不採用');
  out.verdict = hv === null ? '未判定（judge.jsonが無い）' : hv === 'not-judged' ? '未判定（共通の仕組みの判定がnot-judged）'
    : reject ? '不採用'
      : [r.r1, r.r1a, r.r2, r.r3].some((x) => String(x.result).startsWith('未判定')) ? '未判定'
        : r.r5.result !== '満たす' ? '未判定（規則5：referenceの到達・記録が足りない）'
          : r.r2.result === '効果を示せず' ? '効果を示せず（規則4は未判定）'
            : '未判定（規則4が未判定のため採用にならない）';
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...a] = process.argv.slice(2);
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  if (!a.includes('--allow-unfixed')) { const p = fixedProblems(); if (p.length) { console.error(`refused: ${p.join('; ')}`); process.exit(2); } }
  if (cmd === 'cal' && !opt('--variant-layer1')) { console.error('--variant-layer1 is required (the screens output)'); process.exit(2); }
  const abs = (k) => (opt(k) ? path.resolve(opt(k)) : undefined);
  if (cmd === 'layer1') {
    const r = runLayer1({runsRoot: abs('--runs-root'), runsJson: abs('--runs-json'), outDir: abs('--out'), allowUnfixed: a.includes('--allow-unfixed'), only: opt('--trials')?.split(',')});
    const v = Object.values(r.trials).map((t) => t.verdict);
    console.log(JSON.stringify({trials: v.length, pass: v.filter((x) => x === 'pass').length, fail: v.filter((x) => x === 'fail').length, error: v.filter((x) => x === 'error').length, toolError: r.toolError}));
  } else if (cmd === 'screens') console.log(JSON.stringify(buildScreens({runsRoot: abs('--runs-root'), layer1Dir: abs('--layer1'), outDir: abs('--out')}).manifest, null, 1));
  else if (cmd === 'cal') {
    const variantLayer1 = opt('--variant-layer1') ? readJson(abs('--variant-layer1')) : {};
    const calibration = calibrationTable({key: readJson(abs('--cal-key')), runs: abs('--cal-runs'), variantLayer1});
    const alarms = opt('--alarm-key') ? alarmTable({key: readJson(abs('--alarm-key')), runs: abs('--alarm-runs')}) : null;
    writeJson(abs('--out'), {schema: 'asc-1891-layer2/v1', evaluator: 'codex', fable: '未判定（使わない）', calibration, alarms});
    console.log(JSON.stringify({detection: calibration.detection, reproducibility: calibration.reproducibility, controlFalse: calibration.controlFalse, verdict: calibration.verdict, codexAlarms: alarms?.filter((x) => x.codexAlarm).length ?? null}));
  } else if (cmd === 'verdict') {
    if (!opt('--judge')) { console.error('--judge <judge.json> is required'); process.exit(2); }
    const d = decide({layer1: readJson(abs('--layer1')), runs: readJson(abs('--runs-json')), judge: readJson(abs('--judge')), owner: opt('--owner') ? readJson(abs('--owner')) : null, ownerKey: opt('--owner-key') ? readJson(abs('--owner-key')) : null, cal: opt('--cal') ? readJson(abs('--cal')) : null});
    writeJson(abs('--out'), d);
    console.log(JSON.stringify({verdict: d.verdict, ...Object.fromEntries(Object.entries(d.rules).map(([k, v]) => [k, v.result]))}));
  } else { console.error('usage: node tools/eval.mjs layer1|screens|cal|verdict ...'); process.exit(2); }
}
