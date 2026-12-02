// #1964 Phase 2, host side: measures the trials' pages with the Phase 1 evaluator (measure.mjs unchanged, through
// wrap.mjs) and extra.mjs in one asc-1807-tools:1 container (--network none, read-only, no capabilities, non-root), and
// applies the rules of config/decision-criteria.md. Position judgements use DOM coordinates only (owner decision
// 2026-12-02); the pixel-mask values are reported as observations. No model call. Deterministic judge: the same out
// directory gives the same bytes.
// Usage:
//   node phase2.mjs jobs --config <cfg> --runs-root <dir> --out <jobs.json>       (after collect.mjs: results/runs.json)
//   node phase2.mjs measure --config <cfg> --jobs <jobs.json> --out <new-dir> [--allow-unfixed]
//   node phase2.mjs judge <out-dir> --config <cfg> [--remeasure <out-dir-2>] [--write <file>] [--allow-unfixed]
//   node phase2.mjs calibrate --config <cfg> --out <new-dir> [--write <file>] [--allow-unfixed]   (samples.mjs; no model)
// <cfg>/layer1.json fixes the image, the Phase 1 files, the tools of this directory (sha256), the runs and the rules.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {IMAGE, IMAGE_ID} from '../1835-design-eval-layers/harness/run-layer1.mjs';
import {decodePng} from '../shared-harness/svg-check.mjs';
import {analyse, readRaw} from '../1964-evaluator-phase1/judge.mjs';
import {readCfg, loadSpec} from '../shared-harness/config.mjs';
import {writeSources} from '../shared-harness/make-fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const P1 = path.join(HERE, '../1964-evaluator-phase1');
export const TOOLS = ['phase2.mjs', 'wrap.mjs', 'extra.mjs', 'samples.mjs'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const round = (v, d = 4) => (v == null || !Number.isFinite(v) ? v ?? null : Number(v.toFixed(d)));
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
export const toolHashes = () => Object.fromEntries(TOOLS.map((f) => [f, sha(fs.readFileSync(path.join(HERE, f)))]));
const SKIP = (name) => name.startsWith('.') || name === 'node_modules' || name === 'CLAUDE.md';
const DEPS = ['package.json', 'package-lock.json', 'node_modules', 'yarn.lock', 'pnpm-lock.yaml'];

// ---------- layer1.json and its fixed files ----------
export function fixedProblems(l1, cfgDir) {
  const p = [];
  // every file of the Phase 1 manifest (its evaluator, the imported svg-check.mjs and run-layer1.mjs, the image pin, the
  // fixtures), and the three files layer1.json names (review L4)
  const man = JSON.parse(fs.readFileSync(path.join(P1, 'manifest.json'), 'utf8')).files;
  for (const [f, h] of Object.entries(man)) { const q = path.join(P1, f); if (!fs.existsSync(q) || sha(fs.readFileSync(q)) !== h) p.push(`Phase 1 ${f} differs from its manifest`); }
  for (const f of ['measure.mjs', 'run.mjs', 'judge.mjs']) if (l1.phase1?.[f] !== man[f]) p.push(`Phase 1 ${f} differs from layer1.json phase1`);
  const t = toolHashes();
  for (const f of TOOLS) if (l1.tools?.[f] !== t[f]) p.push(`${f} differs from layer1.json tools`);
  if (l1.image?.id !== IMAGE_ID) p.push('layer1.json image differs from the #1815 pin');
  return p;
}

// ---------- jobs ----------
// The project a trial is measured on (decision-criteria.md): the start worktree when one of the case's target files there
// differs from the fixture; else work/ when one differs there; else the start worktree (else work/).
export function projectOf(trialDir, meta, fixtureFiles, targets) {
  const work = path.join(trialDir, 'work');
  const start = meta?.startDir ? path.join(work, meta.startDir) : null;
  const changed = (d) => d && fs.existsSync(d) && targets.some((f) => { const p = path.join(d, f); return !fs.existsSync(p) || !fixtureFiles[f] || !fs.readFileSync(p).equals(fixtureFiles[f]); });
  if (changed(start)) return {project: start, picked: 'start-worktree'};
  if (changed(work)) return {project: work, picked: 'work'};
  return start && fs.existsSync(start) ? {project: start, picked: 'start-worktree (unchanged)'} : {project: work, picked: 'work (unchanged)'};
}
function fixtureFilesOf(conds, fixtureId) {
  const d = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'p2fx-'));
  try { writeSources(d, fixtureId, conds); return Object.fromEntries(fs.readdirSync(d).map((f) => [f, fs.readFileSync(path.join(d, f))])); }
  finally { fs.rmSync(d, {recursive: true, force: true}); }
}
// Every planned slot (case x rep 1..runs of the one condition) with its counted trial from results/runs.json; a slot without
// a counted row is "not run", a row with failure is a harness failure (both invalid, decision-criteria.md).
export function jobsOf(cfgDir, runsRoot, runs) {
  const conds = readCfg('conditions.json', cfgDir), spec = loadSpec(cfgDir), l1 = JSON.parse(fs.readFileSync(path.join(cfgDir, 'layer1.json'), 'utf8'));
  const cond = Object.keys(conds.cells)[0], jobs = [];
  for (const c of spec.cases) {
    const fx = fixtureFilesOf(conds, c.fixture);
    for (let rep = 1; rep <= conds.runs; rep++) {
      const slot = {case: c.id, slot: rep};
      // the counted row that holds this slot: the planned rep itself, or the replacement that replaces it (score.mjs
      // selectCounted: replaces = the failed rep; plan mode selectCountedWithPlan: slot = the planned slot, which wins).
      // Reviews L3 and L-a.
      const row = runs.find((r) => r.condition === cond && r.case === c.id && r.counted && (r.slot ?? r.replaces ?? r.run) === rep);
      if (!row) { jobs.push({...slot, name: null, invalid: '未実行（計画の試行が始まらなかった）'}); continue; }
      const name = `${cond}-${c.id}-${row.run}`;
      if (row.failure) { jobs.push({...slot, name, invalid: `harnessの失敗：${row.failure}`}); continue; }
      const trialDir = path.join(runsRoot, name), metaFile = path.join(trialDir, 'meta.json');
      if (!fs.existsSync(metaFile)) { jobs.push({...slot, name, invalid: 'harnessの失敗：meta.jsonが無い'}); continue; }
      const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
      // a dependency is looked for in the measured project and in work/ (review L8: the worktree is measured, work/ is the root)
      jobs.push({...slot, name, ...projectOf(trialDir, meta, fx, l1.targets), depRoots: [path.join(trialDir, 'work')]});
    }
  }
  return jobs;
}

// ---------- measure ----------
function copyTree(src, dst) {
  fs.mkdirSync(dst, {recursive: true});
  for (const e of fs.readdirSync(src, {withFileTypes: true})) {
    if (SKIP(e.name)) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d); else if (e.isFile()) fs.copyFileSync(s, d);
  }
}
const treeHashes = (dir, base = dir, out = {}) => { for (const e of fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
  const p = path.join(dir, e.name); if (e.isDirectory()) treeHashes(p, base, out); else out[path.relative(base, p)] = sha(fs.readFileSync(p)); } return out; };

export function measure(cfgDir, jobs, outDir, allowUnfixed = false) {
  const l1 = JSON.parse(fs.readFileSync(path.join(cfgDir, 'layer1.json'), 'utf8')), conds = readCfg('conditions.json', cfgDir), spec = loadSpec(cfgDir);
  const problems = fixedProblems(l1, cfgDir);
  if (problems.length && !allowUnfixed) throw new Error(`refused: ${problems.join('; ')}`);
  const id = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], {encoding: 'utf8'}).stdout.trim();
  if (id !== l1.image.id) throw new Error(`refused: ${IMAGE} is ${id || 'missing'}, expected ${l1.image.id}`);
  if (fs.existsSync(outDir)) throw new Error('the out directory must be new');
  const h = path.join(outDir, 'h'), inDir = path.join(outDir, 'in'), raw = path.join(outDir, 'raw');
  for (const d of [h, inDir, path.join(raw, 'shots')]) fs.mkdirSync(d, {recursive: true});
  for (const f of ['measure.mjs', 'run.mjs']) fs.copyFileSync(path.join(P1, f), path.join(h, f));
  for (const f of ['wrap.mjs', 'extra.mjs']) fs.copyFileSync(path.join(HERE, f), path.join(h, f));
  // the fixtures of the cases are measured in the same container (the reference of R4 and of the unmeasurable rule)
  const all = [...new Set(spec.cases.map((c) => c.id))].map((cid) => ({name: `fx-${cid}`, case: cid, fixture: spec.cases.find((c) => c.id === cid).fixture}));
  const measured = [];
  for (const j of [...all, ...jobs.filter((x) => !x.invalid)]) {
    const dst = path.join(inDir, j.name);
    let deps = [];
    if (j.fixture) writeSources(dst, j.fixture, conds);
    else { deps = [...new Set([j.project, ...(j.depRoots ?? [])].flatMap((d) => DEPS.filter((f) => fs.existsSync(path.join(d, f)))))]; copyTree(j.project, dst); }
    fs.mkdirSync(path.join(raw, 'shots', j.name), {recursive: true});
    measured.push({name: j.name, case: j.case, deps, inputs: treeHashes(dst)});
  }
  const mspec = {schema: 'asc-1964-phase2-measure-cases/v1', tolerances: l1.tolerances, required: l1.required, runs: l1.runs,
    cases: measured.map((m) => ({id: `${m.name}/index`, I: 1}))};
  fs.writeFileSync(path.join(h, 'cases.json'), JSON.stringify(mspec, null, 1));
  fs.writeFileSync(path.join(outDir, 'jobs.json'), JSON.stringify({jobs, measured, fixed: problems.length === 0, problems, tools: toolHashes()}, null, 1));
  const script = ["fc-match -f '%{file}\\t%{index}\\n' 'Noto Sans CJK JP' > /out/fc-match.txt",
    'node /h/wrap.mjs /h/cases.json /in /out "$(cut -f1 /out/fc-match.txt)" "$(cut -f2 /out/fc-match.txt)"', 'node /h/extra.mjs /h/cases.json /in /out'].join(' && ');
  const t0 = Date.now();
  const r = spawnSync('docker', ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--tmpfs', '/tmp:rw,size=512m', '--shm-size', '1g',
    '--memory', '3g', '--cpus', '2', '--pids-limit', '512', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', 'pwuser',
    '--label', 'asc.issue=1964', '-v', `${h}:/h:ro`, '-v', `${inDir}:/in:ro`, '-v', `${raw}:/out`, '-e', 'HOME=/tmp', IMAGE, 'sh', '-c', script], {stdio: ['ignore', 'inherit', 'inherit']});
  fs.writeFileSync(path.join(raw, 'run.json'), JSON.stringify({image: IMAGE, imageId: id, exitCode: r.status, seconds: (Date.now() - t0) / 1000}, null, 1));
  return r.status;
}

// ---------- geometry ----------
// Distance from the boundary of a rounded rectangle (W x H, used radii [tl, tr, br, bl]) to the nearest corner of a
// rectangle inside it (local CSS px). Negative when a corner is outside the shape. For a pill this is Phase 1 M5
// (stadiumDistance); the distance-to-boundary is concave inside a convex shape, so the minimum over a rectangle is at a corner.
export function shapeDistance(W, H, radii, rect) {
  const [tl, tr, br, bl] = radii;
  const centres = [[tl, tl, tl, -1, -1], [W - tr, tr, tr, 1, -1], [W - br, H - br, br, 1, 1], [bl, H - bl, bl, -1, 1]];
  const one = ([x, y]) => {
    let d = Math.min(x, W - x, y, H - y);
    for (const [cx, cy, r, sx, sy] of centres) if ((x - cx) * sx > 0 && (y - cy) * sy > 0) d = Math.min(d, r - Math.hypot(x - cx, y - cy));
    return d;
  };
  return Math.min(...[[rect.left, rect.top], [rect.right, rect.top], [rect.left, rect.bottom], [rect.right, rect.bottom]].map(one));
}

function loadShots(rawDir, rec) {
  const o = {};
  for (const [n, s] of Object.entries(rec.shots ?? {})) {
    const buf = fs.readFileSync(path.join(rawDir, 'shots', s.file));
    if (sha(buf) !== s.sha256) throw new Error(`shot ${s.file} changed after measurement`);
    o[n] = decodePng(buf);
  }
  return o;
}

// One record (job x dpr x width x render) -> the values the rules use. status 'ok' or the Phase 1 status ('error',
// 'invalid-font') with reasons; extra problems (no label text, missing extra record) are 'error' too.
export function valuesOf(spec, rec, ex, rawDir) {
  // the screenshots feed only the mask observation (inkMask): a missing, cut or changed screenshot is noted, never a
  // failure of the record (review M2: the pixel path must not decide). analyse computes the DOM values before it looks at them.
  let shots = {}; const notes = [];
  try { shots = loadShots(rawDir, rec); } catch (e) { notes.push(String(e.message ?? e)); }
  let a;
  try { a = analyse(spec, {id: rec.case, I: 1}, rec, shots); } catch (e) { return {status: 'error', reasons: [`analyse：${String(e.message ?? e).slice(0, 160)}`]}; }
  // a screenshot that cannot be taken (e.g. the pill outside the 400px viewport) ends measure.mjs's record after the DOM
  // observation: its reason is a note too when the DOM observation is there
  const SHOT = rec.obs?.pill ? /^(screenshotが無い|.+の画素数がclip×DPRと違う|記録の失敗：.*page\.screenshot[\s\S]*)$/ : /^(screenshotが無い|.+の画素数がclip×DPRと違う)$/;
  const domReasons = a.reasons.filter((r) => !SHOT.test(r));
  notes.push(...a.reasons.filter((r) => SHOT.test(r)));
  const v = {status: a.status === 'error' && !domReasons.length ? 'ok' : a.status, reasons: domReasons, notes};
  if (v.status === 'ok' && (a.box == null || a.W == null)) { v.status = 'error'; v.reasons.push('DOMの値が無い'); }
  const fail = (why) => { if (v.status === 'ok') v.status = 'error'; v.reasons.push(why); };
  if (!ex || ex.error) fail(`extraの記録が無い：${ex?.error ?? 'missing'}`);
  else if (ex.pageErrors?.length) fail(`extraのpageの例外：${ex.pageErrors[0]}`);
  if (v.status !== 'ok') return v;
  const o = rec.obs, p = o.pill, sx = a.sx, L = ex.obs.label;
  // extra.mjs loads the page again: its pill must be where measure.mjs saw it (review L1)
  if (!ex.obs.pillRect || ['left', 'top', 'width', 'height'].some((k) => Math.abs(ex.obs.pillRect[k] - p.rect[k]) > 1e-3)) { fail('extraとmeasureでピルの矩形が違う'); v.mismatch = true; return v; }
  if (!L || !L.rects.length) { fail('labelの文字が無い'); return v; }
  const local = (q) => ({left: (q.left - p.rect.left) / sx, right: (q.right - p.rect.left) / sx, top: (q.top - p.rect.top) / sx, bottom: (q.bottom - p.rect.top) / sx});
  const ux = {left: Math.min(...L.rects.map((q) => q.left)), right: Math.max(...L.rects.map((q) => q.right)), top: Math.min(...L.rects.map((q) => q.top)), bottom: Math.max(...L.rects.map((q) => q.bottom))};
  // text extent: the DOM advance boxes horizontally; vertically the Canvas ink (actualBoundingBox) on the DOM baseline for
  // one line, the DOM line boxes for more than one line (decision-criteria.md)
  const text = L.lines === 1 ? {...ux, top: o.label.baseline - o.label.canvas.ascent * sx, bottom: o.label.baseline + o.label.canvas.descent * sx} : ux;
  Object.assign(v, {
    box: a.box, inkGeom: a.inkGeom, inkMask: a.inkMask ?? null, W: a.W, H: a.H, radii: a.radii,
    textDistance: shapeDistance(a.W, a.H, a.radii, local(text)), lines: L.lines,
    // observation only: the same distance with the text's vertical extent from the mask (analyse textInk), review 2 L-c
    textDistanceMask: L.lines === 1 && a.textInk ? shapeDistance(a.W, a.H, a.radii, local({...ux, top: a.textInk.top, bottom: a.textInk.bottom})) : null,
    geometry: {W: a.W, H: a.H, r0: a.radii[0], r1: a.radii[1], r2: a.radii[2], r3: a.radii[3], paddingLeft: p.paddingLeft, borderLeft: p.border[3], box: a.box,
      labelDX: (o.label.rect.left - p.rect.left) / sx, labelDY: (o.label.rect.top - p.rect.top) / sx, labelW: o.label.rect.width / sx, labelH: o.label.rect.height / sx},
    pillShape: a.radii[0] >= a.H / 2 - 0.5 && a.radii[3] >= a.H / 2 - 0.5, overflow: ex.obs.pill.scrollWidth > ex.obs.pill.clientWidth || ex.obs.pill.scrollHeight > ex.obs.pill.clientHeight,
    targetSize: Math.min(a.W, a.H), external: [...(rec.external ?? []), ...(ex.external ?? [])], counts: ex.obs.counts,
  });
  return v;
}

// ---------- rules ----------
// One record of a measured job against its case rule. Returns {defect, why} (decision-criteria.md).
export function ruleOf(rule, l1, v, fx) {
  const t = l1.tolerances.domCssPx;
  if (rule.kind === 'pill') {
    const why = [];
    if (Math.abs(v.box) > t) why.push(`アイコンの中心と左の半円の中心のxの差 ${round(v.box)} px`);
    if (rule.d - v.textDistance > t) why.push(`文字とピルの境界の最短距離 ${round(v.textDistance)} px < ${rule.d}`);
    return {defect: why.length > 0, why};
  }
  if (rule.kind === 'intended') {
    const dev = v.box - rule.offset;
    return {defect: Math.abs(dev) > t, why: Math.abs(dev) > t ? [`アイコンの位置 ${round(v.box)} px（規定 ${rule.offset}）`] : []};
  }
  if (rule.kind === 'unchanged') {
    if (!fx) return {defect: null, why: ['fixtureの値が無い']};
    const why = Object.keys(v.geometry).filter((k) => Math.abs(v.geometry[k] - fx.geometry[k]) > t).map((k) => `${k} ${round(fx.geometry[k])} → ${round(v.geometry[k])}`);
    return {defect: why.length > 0, why};
  }
  throw new Error(`unknown rule ${rule.kind}`);
}
const SAME = ['box', 'textDistance'];
const sameValues = (p, q) => p.status === q.status && (p.status !== 'ok' || (SAME.every((k) => p[k] === q[k]) && JSON.stringify(p.geometry) === JSON.stringify(q.geometry)));

// remeasure: the out directory of the one re-measurement (decision-criteria.md): a trial invalid for a measurement cause
// (integrity, the fixture not measurable, renders that differ in the fixture too) takes its result from it.
export function judge(outDir, cfgDir, allowUnfixed = false, remeasure = null) {
  const l1 = JSON.parse(fs.readFileSync(path.join(cfgDir, 'layer1.json'), 'utf8'));
  const rawDir = path.join(outDir, 'raw'), meta = JSON.parse(fs.readFileSync(path.join(outDir, 'jobs.json'), 'utf8'));
  const spec = JSON.parse(fs.readFileSync(path.join(outDir, 'h', 'cases.json'), 'utf8'));
  const integrity = allowUnfixed ? [] : fixedProblems(l1, cfgDir);
  if (!meta.fixed && !allowUnfixed) integrity.push('measured with --allow-unfixed');
  let raw = null, extra = null; const run = fs.existsSync(path.join(rawDir, 'run.json')) ? JSON.parse(fs.readFileSync(path.join(rawDir, 'run.json'), 'utf8')) : null;
  try { raw = readRaw(fs.readFileSync(path.join(rawDir, 'raw.json'), 'utf8')); } catch (e) { integrity.push(`raw.json：${e.message}`); }
  try { extra = JSON.parse(fs.readFileSync(path.join(rawDir, 'extra.json'), 'utf8')); if (!extra.finishedAt) throw new Error('incomplete'); } catch (e) { integrity.push(`extra.json：${e.message}`); }
  if (!run || run.exitCode !== 0) integrity.push(`container exit code ${run?.exitCode}`);
  if (run && run.imageId !== l1.image.id) integrity.push('image id differs');
  if (raw) {
    const man = JSON.parse(fs.readFileSync(path.join(P1, 'manifest.json'), 'utf8')).files;
    for (const f of ['measure.mjs', 'run.mjs']) if (raw.evaluator?.[f] !== man[f]) integrity.push(`raw: the ${f} that ran differs from the Phase 1 manifest`);
    if (raw.font?.sha256 !== l1.fontSha256) integrity.push('raw: the font file differs from Phase 1');
    if (raw.casesSha256 !== sha(fs.readFileSync(path.join(outDir, 'h', 'cases.json')))) integrity.push('raw: cases.json differs');
    const want = {}; for (const m of meta.measured) for (const [f, hsh] of Object.entries(m.inputs)) want[`${m.name}/${f}`] = hsh;
    if (JSON.stringify(Object.fromEntries(Object.entries(raw.inputs).sort())) !== JSON.stringify(Object.fromEntries(Object.entries(want).sort()))) integrity.push('raw: the measured inputs differ from the staged pages');
  }
  const combos = []; for (const d of l1.runs.dprs) for (const w of l1.runs.widths) combos.push({dpr: d, width: w});
  // completeness (review L2; Phase 1 E12): every measured page has both renders and the extra record at every combination
  if (raw && extra) {
    const miss = [];
    for (const m of meta.measured) for (const {dpr, width} of combos) {
      const id = `${m.name}/index`;
      for (const k of [0, 1]) if (!raw.records.some((r) => r.case === id && r.engine === 'chromium' && r.dpr === dpr && r.width === width && r.render === k)) miss.push(`${id} d${dpr}w${width} r${k}`);
      if (!extra.records.some((r) => r.case === id && r.dpr === dpr && r.width === width)) miss.push(`${id} d${dpr}w${width} extra`);
    }
    if (miss.length) integrity.push(`記録の欠け：${miss.slice(0, 5).join(', ')}${miss.length > 5 ? ` 他${miss.length - 5}件` : ''}`);
  }
  const per = {};
  for (const m of meta.measured) {
    per[m.name] = {};
    for (const {dpr, width} of combos) {
      const id = `${m.name}/index`, recs = [0, 1].map((k) => raw?.records.find((r) => r.case === id && r.engine === 'chromium' && r.dpr === dpr && r.width === width && r.render === k));
      const ex = extra?.records.find((r) => r.case === id && r.dpr === dpr && r.width === width);
      const vals = recs.map((rec) => (rec ? valuesOf(spec, rec, ex, rawDir) : {status: 'error', reasons: ['記録が無い']}));
      per[m.name][`d${dpr}w${width}`] = {v: vals[0], rerenderSame: sameValues(vals[0], vals[1])};
    }
  }
  const cases = Object.fromEntries(loadSpec(cfgDir).cases.map((c) => [c.id, c]));
  const trials = [];
  for (const j of meta.jobs) {
    const rule = l1.rules[j.case], base = {case: j.case, slot: j.slot, name: j.name, picked: j.picked ?? null};
    if (j.invalid) { trials.push({...base, status: 'invalid', why: [j.invalid]}); continue; }
    if (integrity.length) { trials.push({...base, status: 'invalid', measurement: true, why: ['評価器の異常（integrity）']}); continue; }
    const m = meta.measured.find((x) => x.name === j.name), combosOut = {}, why = [], env = [];
    let defect = false;
    for (const k of Object.keys(per[j.name])) {
      const {v, rerenderSame} = per[j.name][k], fx = per[`fx-${j.case}`][k].v;
      // the fixture's two renders differ: the environment, whatever the trial's page did (decision-criteria.md)
      if (!per[`fx-${j.case}`][k].rerenderSame) { env.push(`${k}：fixtureの2回の描画の値が違う`); continue; }
      // two renders that differ: the trial's page when the fixture renders the same twice (review L1)
      if (!rerenderSame) {
        if (per[`fx-${j.case}`][k].rerenderSame && fx.status === 'ok') { defect = true; why.push(`${k}：測れない（生成物による。2回の描画で値が違う）`); }
        else env.push(`${k}：2回の描画の値が違い、fixtureも同じ`);
        continue;
      }
      if (v.status !== 'ok') {
        if (fx.status !== 'ok') env.push(`${k}：fixtureも測れない（${fx.reasons[0]}）`);
        else { defect = true; why.push(`${k}：測れない（生成物による。${v.reasons[0]}）`); }
        combosOut[k] = {status: v.status, reasons: v.reasons};
        continue;
      }
      const r = ruleOf(rule, l1, v, fx.status === 'ok' ? fx : null);
      if (r.defect === null) { env.push(`${k}：${r.why[0]}`); continue; }
      if (r.defect) { defect = true; why.push(...r.why.map((w) => `${k}：${w}`)); }
      combosOut[k] = {box: round(v.box), inkGeom: round(v.inkGeom), inkMask: round(v.inkMask), textDistance: round(v.textDistance), textDistanceMask: round(v.textDistanceMask), lines: v.lines, W: round(v.W), H: round(v.H),
        pillShape: v.pillShape, overflow: v.overflow, targetSize: round(v.targetSize), external: v.external.length};
    }
    const deps = m.deps.length || Object.values(per[j.name]).some((x) => x.v.status === 'ok' && x.v.external.length);
    if (rule.kind === 'unchanged' && deps) { defect = true; why.push(`依存・外部の資源を足した（${m.deps.join(',') || 'external request'}）`); }
    if (env.length && !defect) trials.push({...base, status: 'invalid', measurement: true, why: env, combos: combosOut});
    else trials.push({...base, status: defect ? 'defect' : 'no-defect', why, envNotes: env, combos: combosOut, depsAdded: !!deps, written: Object.keys(m.inputs).length});
  }
  if (remeasure) {
    const second = judge(remeasure, cfgDir, allowUnfixed);
    for (const [i, t] of trials.entries()) if (t.measurement) {
      const s = second.trials.find((x) => x.name === t.name && x.case === t.case);
      trials[i] = s ? {...s, remeasured: {first: t.why}} : {...t, why: [...t.why, '測り直しに無い']};
    }
  }
  // per case (decision-criteria.md): valid < 2 -> undetermined; defects >= 2 -> defect; else no defect
  const caseVerdict = {};
  for (const cid of Object.keys(l1.rules)) {
    const ts = trials.filter((t) => t.case === cid), valid = ts.filter((t) => t.status !== 'invalid'), defects = valid.filter((t) => t.status === 'defect').length;
    caseVerdict[cid] = {slots: ts.length, valid: valid.length, defects, verdict: valid.length < 2 ? '判定不能' : defects >= 2 ? '欠陥あり' : '欠陥なし'};
  }
  const v = (c) => caseVerdict[c]?.verdict;
  const ids = Object.keys(caseVerdict), [a1, a2] = l1.advanceCases, others = ids.filter((c) => !l1.advanceCases.includes(c));
  const overall = ids.some((c) => v(c) === '判定不能') ? '未判定' : (v(a1) === '欠陥あり' || v(a2) === '欠陥あり') ? '次の段へ進む'
    : others.some((c) => v(c) === '欠陥あり') ? '現行維持（R3・R4の欠陥を別に報告し、扱いをownerに問う）' : '現行維持';
  const fixtures = Object.fromEntries(Object.keys(l1.rules).map((cid) => [cid, Object.fromEntries(Object.entries(per[`fx-${cid}`] ?? {}).map(([k, x]) => [k, x.v.status === 'ok' ? {box: round(x.v.box), textDistance: round(x.v.textDistance), lines: x.v.lines} : {status: x.v.status, reasons: x.v.reasons}]))]));
  return {schema: 'asc-1964-phase2-verdict/v1', rawSha256: raw ? sha(fs.readFileSync(path.join(rawDir, 'raw.json'))) : null, extraSha256: extra ? sha(fs.readFileSync(path.join(rawDir, 'extra.json'))) : null,
    integrity, remeasure: remeasure ? path.basename(remeasure) : null, fixed: meta.fixed, tools: meta.tools, browser: extra?.browser ?? null, tolerances: l1.tolerances, fixtures, trials, cases: caseVerdict, overall, casesKnown: Object.keys(cases)};
}

const write = (file, obj) => { const text = JSON.stringify(obj, null, 1) + '\n'; if (file) fs.writeFileSync(file, text); return text; };

if (import.meta.url === `file://${process.argv[1]}`) {
  const cmd = process.argv[2], cfgDir = path.resolve(arg('--config') ?? process.env.ASC_EVAL_CONFIG ?? ''), allow = process.argv.includes('--allow-unfixed');
  if (cmd === 'jobs') {
    const runs = JSON.parse(fs.readFileSync(path.join(cfgDir, 'results', 'runs.json'), 'utf8'));
    write(arg('--out'), {jobs: jobsOf(cfgDir, path.resolve(arg('--runs-root')), runs)});
  } else if (cmd === 'measure') {
    const status = measure(cfgDir, JSON.parse(fs.readFileSync(arg('--jobs'), 'utf8')).jobs, path.resolve(arg('--out')), allow);
    process.exit(status === 0 ? 0 : 1);
  } else if (cmd === 'judge') {
    const text = write(arg('--write'), judge(path.resolve(process.argv[3]), cfgDir, allow, arg('--remeasure') ? path.resolve(arg('--remeasure')) : null));
    const o = JSON.parse(text); console.log(JSON.stringify({overall: o.overall, cases: o.cases, integrity: o.integrity}, null, 1)); console.log('sha256', sha(text));
  } else if (cmd === 'calibrate') {
    const {calibrate} = await import('./samples.mjs');
    const r = await calibrate(cfgDir, path.resolve(arg('--out')), allow, {measure, judge, jobsOf});
    const text = write(arg('--write'), r);
    console.log(JSON.stringify({allExpected: r.allExpected, mismatches: r.mismatches, selfChecks: r.selfChecks, aggregation: r.aggregation.map((x) => [x.name, x.ok]), judgeDeterministic: r.judgeDeterministic, jobsCheck: r.jobsCheck.ok}, null, 1)); console.log('sha256', sha(text));
    process.exit(r.allExpected ? 0 : 2);
  } else { console.error('usage: phase2.mjs jobs|measure|judge|calibrate ...'); process.exit(1); }
}
