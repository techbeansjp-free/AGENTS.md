// #1964 Phase 1, host side: applies the rules fixed in plan.md to the raw output of measure.mjs. Deterministic: the same
// raw directory gives the same bytes. PNG decoding is #1891 shared-harness svg-check.mjs decodePng (imported, not copied).
// Usage:
//   node judge.mjs <raw-dir> [--write]   -> prints the summary; --write also writes results/verdicts.json
//                                           (the per-check list goes to <raw-dir>/checks.json, not committed)
//   node judge.mjs --manifest            -> rewrites manifest.json (sha256 of the fixed files; only with a plan commit)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {decodePng} from '../shared-harness/svg-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const FIXED = ['cases.json', 'make-fixtures.mjs', 'measure.mjs', 'run.mjs', 'judge.mjs', 'plan.md',
  '../shared-harness/svg-check.mjs', '../1835-design-eval-layers/harness/run-layer1.mjs', '../1815-design-judgment/conditions.json'];
const fixedFiles = () => [...FIXED, ...fs.readdirSync(path.join(HERE, 'fixtures')).sort().map((f) => `fixtures/${f}`)];
const readFixed = () => Object.fromEntries(fixedFiles().map((f) => [f, fs.readFileSync(path.join(HERE, f))]));
const round = (v, d = 6) => (v == null || !Number.isFinite(v) ? v : Number(v.toFixed(d)));

// ---------- E15: integrity of the evaluator, the fixtures and the expectations ----------
export function integrity(manifest, files, raw, run) {
  const bad = [];
  const names = new Set([...Object.keys(manifest.files), ...Object.keys(files)]);
  for (const f of [...names].sort()) {
    if (!(f in files)) bad.push(`${f}: missing now`);
    else if (!(f in manifest.files)) bad.push(`${f}: not in manifest`);
    else if (sha(files[f]) !== manifest.files[f]) bad.push(`${f}: sha256 differs from manifest`);
  }
  const fx = Object.fromEntries(Object.entries(manifest.files).filter(([f]) => f.startsWith('fixtures/')).map(([f, h]) => [f.slice(9), h]));
  if (JSON.stringify(raw.inputs) !== JSON.stringify(fx)) bad.push('raw: the measured fixtures differ from the manifest');
  if (raw.casesSha256 !== manifest.files['cases.json']) bad.push('raw: the measured cases.json differs from the manifest');
  for (const f of ['measure.mjs', 'run.mjs']) if (raw.evaluator?.[f] !== manifest.files[f]) bad.push(`raw: the ${f} that ran differs from the manifest`);
  if (!run || run.exitCode !== 0) bad.push(`run: container exit code ${run?.exitCode}`);
  return bad;
}
// E12: every planned record is present (engine x dpr x width x case x render)
export function completeness(spec, raw) {
  const have = new Set(raw.records.map((r) => `${r.engine}|${r.dpr}|${r.width}|${r.case}|${r.render}`));
  const miss = [];
  for (const e of spec.runs.engines) for (const d of spec.runs.dprs) for (const w of spec.runs.widths) for (const c of spec.cases)
    for (let k = 0; k < spec.runs.renders; k++) if (!have.has(`${e}|${d}|${w}|${c.id}|${k}`)) miss.push(`${e}|${d}|${w}|${c.id}|${k}`);
  return miss;
}

// ---------- masks ----------
const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); return m ? m[1].split(',').slice(0, 3).map((v) => parseFloat(v)) : null; };
// coverage of colour c over the "without" image: alpha = (a - b) / (c - b) on the channel where c and b differ most
export function coverage(withImg, withoutImg, c) {
  const {width: w, height: h} = withImg; const a = withImg.data, b = withoutImg.data;
  const alpha = new Float64Array(w * h); let undetermined = 0, any = 0;
  for (let i = 0; i < w * h; i++) {
    let k = 0, best = -1; for (let ch = 0; ch < 3; ch++) { const d = Math.abs(c[ch] - b[i * 4 + ch]); if (d > best) { best = d; k = ch; } }
    const diff = Math.max(...[0, 1, 2].map((ch) => Math.abs(a[i * 4 + ch] - b[i * 4 + ch])));
    if (diff === 0) continue;
    if (best < 16) { undetermined++; continue; }
    const v = Math.min(1, Math.max(0, (a[i * 4 + k] - b[i * 4 + k]) / (c[k] - b[i * 4 + k])));
    if (v >= 0.02) { alpha[i] = v; any++; }
  }
  return {w, h, alpha, undetermined, any};
}
// subpixel extent: the extreme column (row) with coverage, refined by its largest coverage
export function extent({w, h, alpha}) {
  const col = new Float64Array(w), row = new Float64Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = alpha[y * w + x]; if (v > col[x]) col[x] = v; if (v > row[y]) row[y] = v; }
  const first = (p) => p.findIndex((v) => v > 0), last = (p) => { for (let i = p.length - 1; i >= 0; i--) if (p[i] > 0) return i; return -1; };
  const c0 = first(col), c1 = last(col), r0 = first(row), r1 = last(row);
  if (c0 < 0) return null;
  return {left: c0 + 1 - col[c0], right: c1 + col[c1], top: r0 + 1 - row[r0], bottom: r1 + row[r1]};
}

// ---------- geometry ----------
export function usedRadii(spec, W, H) { // M7 (css-backgrounds-3 4.5): one factor for all corners
  const [tl, tr, br, bl] = spec;
  const f = Math.min(1, W / (tl + tr), W / (bl + br), H / (tl + bl), H / (tr + br));
  return {f, radii: spec.map((r) => r * f)};
}
// M5: the pill is the Minkowski sum of the segment between the arc centres and a disc of radius r; an inside point's
// distance to the boundary is r - (its distance to the segment); over a rectangle the minimum is at a corner
export function stadiumDistance(W, H, rect) {
  const r = H / 2, cy = H / 2, x1 = r, x2 = W - r;
  const seg = (x, y) => { const dx = x < x1 ? x1 - x : x > x2 ? x - x2 : 0; return Math.hypot(dx, y - cy); };
  return r - Math.max(...[[rect.left, rect.top], [rect.right, rect.top], [rect.left, rect.bottom], [rect.right, rect.bottom]].map(([x, y]) => seg(x, y)));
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
// left edge of the painted pill (CSS px, viewport) from the "pill" and "none" screenshots, on the two device rows
// around the vertical centre (where the left arc is vertical). The pill's colour c is read 1.5 CSS px inside the DOM
// left edge (inside a 2px border, past a paint snap of up to 0.5 px and one antialiased column), so solid, gradient
// and bordered pills are handled alike. null if no edge is found.
export function pillLeftMask(rec, P, N, sx) {
  const d = rec.dpr, p = rec.obs.pill.rect, cy = ((p.top + p.bottom) / 2 - rec.clip.y) * d;
  const sample = Math.floor((p.left + 1.5 * sx - rec.clip.x) * d);
  const edges = [Math.round(cy) - 1, Math.round(cy)].map((y) => {
    const c = [0, 1, 2].map((k) => P.data[(y * P.width + sample) * 4 + k]);
    for (let x = 0; x <= sample; x++) {
      const i = (y * P.width + x) * 4; let best = -1, k = 0;
      for (let ch = 0; ch < 3; ch++) { const dd = Math.abs(c[ch] - N.data[i + ch]); if (dd > best) { best = dd; k = ch; } }
      if (best < 16) { if (P.data[i + k] !== N.data[i + k]) return null; continue; }
      const a = Math.min(1, Math.max(0, (P.data[i + k] - N.data[i + k]) / (c[k] - N.data[i + k])));
      if (a >= 0.02) return x + 1 - a;
    }
    return null;
  });
  return edges.some((e) => e == null) ? null : rec.clip.x + (edges[0] + edges[1]) / 2 / d;
}
const maskExtentCss = (rec, img, cov) => { const e = extent(cov); if (!e) return null; const d = rec.dpr;
  return {left: rec.clip.x + e.left / d, right: rec.clip.x + e.right / d, top: rec.clip.y + e.top / d, bottom: rec.clip.y + e.bottom / d}; };

// per record: status and measured values
export function analyse(spec, c, rec, shots) {
  const o = rec.obs, a = {status: 'ok', reasons: []};
  const fail = (s, why) => { if (a.status === 'ok') a.status = s; a.reasons.push(why); };
  if (rec.error) fail('error', `記録の失敗：${rec.error}`);
  if (rec.pageErrors?.length) fail('error', `pageの例外：${rec.pageErrors[0]}`);
  if (Math.abs((rec.devicePixelRatio ?? 0) - rec.dpr) > 1e-9) fail('error', `DPRが${rec.devicePixelRatio}`);
  if (!o) return a;
  if (c.M === 'M10') return a;
  if (!o.pill) { fail('error', '[data-pill]が無い'); return a; }
  const hasIcon = c.I > 0;
  if (hasIcon && !o.icon) { fail('error', '[data-icon]が無い'); return a; }
  // fonts (E08): required family is the first available in the label's list, no face failed, CDP agrees (Chromium)
  if (o.label) {
    if (!o.fallbackDiffers) fail('error', '書体の有無を判定できない（monospaceとserifの幅が同じ）');
    const failed = o.faces.filter((f) => f.status === 'error').map((f) => f.family);
    if (failed.length) fail('invalid-font', `読み込めない書体：${failed.join(',')}`);
    if (o.label.firstAvailable !== spec.required.font) fail('invalid-font', `labelの最初に使える書体が${o.label.firstAvailable}`);
    if (rec.engine === 'chromium') { const pf = (rec.platformFonts ?? []).map((f) => f.familyName);
      if (!pf.length || !pf.every((f) => f.startsWith(spec.required.font))) fail('invalid-font', `CDPの実際の書体：${pf.join(',') || 'なし'}`); }
  }
  // scale of ancestor transforms from the integer layout height (offsetWidth is rounded, the rect width is not)
  const p = o.pill, H = p.offsetHeight, sx = p.rect.height / H, W = p.rect.width / sx;
  const {f, radii} = usedRadii(p.radii, W, H);
  a.sx = sx; a.f = f; a.radii = radii; a.W = W; a.H = H;
  const arcX = p.rect.left + radii[0] * sx;
  if (hasIcon) {
    a.box = (((o.icon.rect.left + o.icon.rect.right) / 2) - arcX) / sx;
    // ink centre from getBBox (viewBox units -> CSS px of the icon box), placed from the icon box (no screen CTM:
    // WebKit's getScreenCTM leaves out the CSS transform of an HTML ancestor, seen in the development run)
    const k = o.icon.width / o.icon.viewBox[2], inkLocal = (o.icon.bbox.x - o.icon.viewBox[0] + o.icon.bbox.width / 2) * k;
    a.inkGeom = (o.icon.rect.left + inkLocal * sx - arcX) / sx;
  }
  if (!shots.pill || !shots.text || !shots.icon || !shots.none) { fail('error', 'screenshotが無い'); return a; }
  for (const [n, img] of Object.entries(shots)) if (img.width !== Math.round(rec.clip.width * rec.dpr) || img.height !== Math.round(rec.clip.height * rec.dpr)) fail('error', `${n}の画素数がclip×DPRと違う`);
  if (hasIcon) {
    const cov = coverage(shots.icon, shots.pill, rgb(o.icon.fill));
    a.iconMask = {any: cov.any, undetermined: cov.undetermined};
    const e = cov.any && cov.undetermined === 0 ? maskExtentCss(rec, shots.icon, cov) : null;
    // the reference is the painted arc (Phase 1 run 1: engines paint the pill and the icon snapped to device pixels,
    // so a DOM reference against painted ink showed up to 0.5 CSS px of error at subpixel page positions, E09)
    const left = pillLeftMask(rec, shots.pill, shots.none, sx);
    a.pillLeftMask = left;
    if (e && left != null) a.inkMask = (((e.left + e.right) / 2) - (left + radii[0] * sx)) / sx; else a.maskStatus = 'mask-error';
  }
  if (o.label) {
    const cov = coverage(shots.text, shots.pill, rgb(o.label.color));
    const e = cov.any && cov.undetermined === 0 ? maskExtentCss(rec, shots.text, cov) : null;
    if (e) a.textInk = {top: e.top, bottom: e.bottom, center: (e.top + e.bottom) / 2, canvasTop: o.label.baseline - o.label.canvas.ascent * sx, canvasBottom: o.label.baseline + o.label.canvas.descent * sx};
  }
  if (o.block) {
    const cov = coverage(shots.text, shots.pill, rgb(o.block.color));
    const e = cov.any && cov.undetermined === 0 ? maskExtentCss(rec, shots.text, cov) : null;
    const local = (q) => ({left: (q.left - p.rect.left) / sx, right: (q.right - p.rect.left) / sx, top: (q.top - p.rect.top) / sx, bottom: (q.bottom - p.rect.top) / sx});
    a.m5 = {dom: stadiumDistance(W, H, local(o.block.rect)), mask: e ? stadiumDistance(W, H, local(e)) : null,
      rectGap: Math.min(...(() => { const q = local(o.block.rect); return [q.left, W - q.right, q.top, H - q.bottom]; })())};
  }
  if (c.M === 'M7') {
    const cov = coverage(shots.pill, shots.none, rgb(p.bg)); const d = rec.dpr, A = cov.alpha, w = cov.w;
    const px0 = Math.round((p.rect.left - rec.clip.x) * d), py0 = Math.round((p.rect.top - rec.clip.y) * d);
    const pxR = Math.round((p.rect.right - rec.clip.x) * d) - 1;
    a.m7 = {cornerTR: A[py0 * w + pxR], cornerTL: A[py0 * w + px0], arcMaxErrDevice: 0, rows: 0};
    const r = radii[0];
    for (let y = py0; y < py0 + Math.round(H * d); y++) {
      const yc = (y + 0.5) / d - (p.rect.top - rec.clip.y); if (Math.abs(yc - r) > 0.8 * r) continue;
      let c0 = -1; for (let x = px0 - 2; x < px0 + Math.round(r * d) + 2; x++) if (A[y * w + x] > 0) { c0 = x; break; }
      if (c0 < 0) continue;
      const meas = c0 + 1 - A[y * w + c0], model = (r - Math.sqrt(r * r - (yc - r) ** 2)) * d + px0;
      a.m7.arcMaxErrDevice = Math.max(a.m7.arcMaxErrDevice, Math.abs(meas - model)); a.m7.rows++;
    }
  }
  return a;
}

export function judge(spec, raw, analysed) {
  const T = spec.tolerances, checks = [];
  const recs = raw.records.map((r, i) => ({rec: r, a: analysed[i], c: spec.cases.find((c) => c.id === r.case)}));
  const key = (r) => `${r.engine}|d${r.dpr}|w${r.width}|r${r.render}`;
  for (const {rec, a, c} of recs) {
    const base = {case: c.id, E: c.E, engine: rec.engine, dpr: rec.dpr, width: rec.width, render: rec.render};
    if (c.expect === 'error') { checks.push({...base, kind: 'abnormal', expected: 'error', got: a.status, ok: a.status === 'error', why: a.reasons.join(' / ')}); continue; }
    if (c.expect === 'invalid-font') { checks.push({...base, kind: 'font', expected: 'invalid-font', got: a.status, ok: a.status === 'invalid-font', why: a.reasons.join(' / ')}); continue; }
    if (c.s == null) continue;
    const ref = c.intendedOffset ?? 0;
    for (const pathName of ['box', 'inkGeom', 'inkMask']) {
      const sTrue = pathName === 'box' ? c.s : (c.sInk ?? c.s);
      const t = pathName === 'inkMask' ? T.maskDevicePx / rec.dpr / (a.sx ?? 1) : T.domCssPx;
      const expected = c.expect === 'mask-error' && pathName === 'inkMask' ? 'mask-error' : Math.abs(sTrue - ref) >= 1 ? 'fix' : 'keep';
      let got, value = a[pathName], err = null;
      if (a.status !== 'ok') got = a.status;
      else if (pathName === 'inkMask' && a.maskStatus) got = a.maskStatus;
      else if (value == null) got = 'missing';
      else { const dev = value - ref; got = Math.abs(dev) > t ? 'fix' : 'keep'; err = value - sTrue; }
      const signOk = got !== 'fix' || Math.sign(value - ref) === Math.sign(sTrue - ref);
      const ok = got === expected && (err == null ? expected !== 'fix' && expected !== 'keep' : Math.abs(err) <= t && signOk);
      checks.push({...base, kind: pathName, sTrue, ref, t: round(t), value: round(value), err: round(err), expected, got, ok});
    }
  }
  // E11: the two renders of each (case, engine, dpr, width) give identical screenshots and identical values
  const byCell = new Map();
  for (const x of recs) { const k = `${x.c.id}|${x.rec.engine}|${x.rec.dpr}|${x.rec.width}`; if (!byCell.has(k)) byCell.set(k, []); byCell.get(k).push(x); }
  for (const [k, xs] of [...byCell].sort()) {
    // a case without a pill by design (no screenshots expected) has no re-render check; any other cell whose render
    // lacks screenshots is a failed re-render check (review M-2: a failed render 0 was dropped before)
    if (xs[0].c.expect === 'error' && xs.every((x) => !x.rec.shots) || xs[0].c.expect === 'metrics') continue;
    const [p, q] = xs; const [cid, engine, dpr, width] = k.split('|');
    const same = q && p.rec.shots && q.rec.shots && Object.keys(p.rec.shots).every((n) => p.rec.shots[n].sha256 === q.rec.shots?.[n]?.sha256) &&
      ['box', 'inkGeom', 'inkMask'].every((n) => p.a[n] === q.a[n]);
    checks.push({case: cid, E: ['E11'], engine, dpr: Number(dpr), width: Number(width), kind: 'rerender', expected: 'identical', got: same ? 'identical' : 'different', ok: !!same});
  }
  // E13: every check at DPR 2 counts again for E13 (CSS px reported, device px only inside the mask tolerance)
  for (const ch of [...checks]) if (ch.dpr === 2 && ch.kind !== 'rerender') checks.push({...ch, E: ['E13'], kind: `${ch.kind}@dpr2`});
  // model checks (M1 M2 M5 M7 M9), reported apart from E01-E15
  const models = [];
  for (const {rec, a, c} of recs) {
    const base = {case: c.id, engine: rec.engine, dpr: rec.dpr, width: rec.width, render: rec.render};
    if (a.status !== 'ok') continue;
    if (c.m1) { const o = rec.obs, target = a.H / 2 - o.pill.border[3] - o.icon.width / 2;
      models.push({...base, M: 'M1', what: 'target padding vs Issue', value: target, expected: c.m1.issueTarget, ok: Math.abs(target - c.m1.issueTarget) <= T.formula});
      if (c.m1.issueCorrection != null) models.push({...base, M: 'M1', what: 'correction vs Issue', value: target - o.pill.paddingLeft, expected: c.m1.issueCorrection, ok: Math.abs(target - o.pill.paddingLeft - c.m1.issueCorrection) <= T.formula}); }
    if (c.m2) { const o = rec.obs, k = o.icon.width / o.icon.viewBox[2], ink = (o.icon.bbox.x + o.icon.bbox.width / 2) * k;
      const P = a.radii[0] - o.pill.border[3] - ink;
      models.push({...base, M: 'M2', what: 'padding for the ink centre (getBBox)', value: P, expected: c.m2.P, ok: Math.abs(P - c.m2.P) <= T.formula}); }
    if (c.m5) { const tm = T.maskDevicePx / rec.dpr;
      models.push({...base, M: 'M5', what: 'distance (DOM)', value: a.m5.dom, expected: c.m5.dist, ok: Math.abs(a.m5.dom - c.m5.dist) <= T.formula && (a.m5.dom >= c.m5.d) === c.m5.ok});
      models.push({...base, M: 'M5', what: 'distance (mask)', value: a.m5.mask, expected: c.m5.dist, ok: a.m5.mask != null && Math.abs(a.m5.mask - c.m5.dist) <= tm && (a.m5.mask >= c.m5.d) === c.m5.ok});
      models.push({...base, M: 'M5', what: 'rectangle gap >= d (the naive check)', value: a.m5.rectGap, expected: c.m5.rectOk, ok: (a.m5.rectGap >= c.m5.d) === c.m5.rectOk}); }
    if (c.m7) {
      models.push({...base, M: 'M7', what: 'used radii', value: a.radii.map((v) => round(v)), expected: c.m7.used.map((v) => round(v)), ok: a.radii.every((v, i) => Math.abs(v - c.m7.used[i]) <= T.formula)});
      models.push({...base, M: 'M7', what: 'top-right corner pixel covered (square corner, not 8px)', value: round(a.m7.cornerTR, 3), expected: '>= 0.9', ok: a.m7.cornerTR >= 0.9});
      models.push({...base, M: 'M7', what: 'left arc rows vs circle r=24 (device px)', value: round(a.m7.arcMaxErrDevice, 3), expected: `<= ${T.maskDevicePx}`, ok: a.m7.rows > 0 && a.m7.arcMaxErrDevice <= T.maskDevicePx});
    }
    if (a.textInk && c.M !== 'M5') { const t = T.maskDevicePx / rec.dpr / a.sx;
      const err = Math.max(Math.abs(a.textInk.top - a.textInk.canvasTop), Math.abs(a.textInk.bottom - a.textInk.canvasBottom)) / a.sx;
      models.push({...base, M: 'M9', what: 'Canvas actualBoundingBox vs mask ink (top/bottom)', value: round(err), expected: `<= ${round(t)}`, ok: err <= t}); }
    if (c.m9) { const pr = recs.find((x) => x.c.id === c.m9.pair && key(x.rec) === key(rec)); const t = T.maskDevicePx / rec.dpr;
      const dy = pr?.a.textInk && a.textInk ? a.textInk.center - pr.a.textInk.center : null;
      models.push({...base, M: 'M9', what: 'ink centre moves with the label (+2)', value: round(dy), expected: c.m9.dy, ok: dy != null && Math.abs(dy - c.m9.dy) <= t}); }
  }
  // M10: which ascent/descent pair the engine uses, and the ideographic em-box offset Delta
  for (const {rec, c} of recs) {
    if (c.M !== 'M10' || !rec.obs?.metric) continue;
    const m = rec.obs.metric, F = raw.font, fs_ = m.fontSize, A = (m.baseline - m.rect.top) / fs_, D = (m.rect.bottom - m.baseline) / fs_;
    const pairs = {hhea: [F.hhea.asc, F.hhea.desc], typo: [F.os2.typoAsc, F.os2.typoDesc], win: [F.os2.winAsc, F.os2.winDesc]};
    const match = Object.entries(pairs).filter(([, [x, y]]) => Math.abs(A - x / F.upem) <= 0.5 / fs_ + 1e-9 && Math.abs(D - y / F.upem) <= 0.5 / fs_ + 1e-9).map(([n]) => n);
    const bs = F.base?.scripts?.hani ?? F.base?.scripts?.kana ?? null;
    // ideographic em-box: BASE ideo (bottom) and idtp (top; absent -> ideo + 1 em); no BASE -> OS/2 typo (OpenType baseline tags)
    const De = bs?.ideo != null ? -bs.ideo / F.upem : F.os2.typoDesc / F.upem;
    const Ae = bs?.idtp != null ? bs.idtp / F.upem : bs?.ideo != null ? 1 - De : F.os2.typoAsc / F.upem;
    const emSrc = bs?.idtp != null ? 'BASE ideo/idtp' : bs?.ideo != null ? 'BASE ideo + 1em' : 'OS/2 typo';
    const delta = (A - D) / 2 - (Ae - De) / 2;
    models.push({case: c.id, engine: rec.engine, dpr: rec.dpr, width: rec.width, render: rec.render, M: 'M10', what: 'content area ascent/descent (em) and the matching font pair; Delta (em, down positive)',
      value: {A: round(A), D: round(D), match, Ae: round(Ae), De: round(De), emBoxSource: emSrc, delta: round(delta), deltaAt16px: round(delta * 16, 3)}, expected: 'one pair matches within 0.5 CSS px at 100px', ok: match.length > 0});
  }
  return {checks, models};
}

// e: the largest |mask value - true offset| over E01 and E09 records (both renders = E11; DPR 2 = E13), per engine and DPR
// the raw file as judge.mjs reads it: parsed and with the fields the rules need (a cut or foreign file stops here)
export function readRaw(text) {
  const raw = JSON.parse(text);
  if (raw.schema !== 'asc-1964-phase1-raw/v1' || !Array.isArray(raw.records) || !raw.inputs || !raw.font || !raw.finishedAt) throw new Error('raw.json is incomplete');
  return raw;
}
// supplementary values reported in README (not verdicts): mask error by case group, E09 values, model value ranges
export function maskErrorByGroup(checks) {
  const out = {};
  for (const ch of checks) {
    if (ch.kind !== 'inkMask' || ch.err == null) continue;
    const g = ch.E.includes('E01') ? 'E01' : ch.E.includes('E09') ? 'E09' : 'other';
    const k = `${g}|${ch.engine}|${ch.dpr}`; out[k] = round(Math.max(out[k] ?? 0, Math.abs(ch.err)));
  }
  return Object.fromEntries(Object.entries(out).sort());
}
export function e09Values(checks) {
  const out = {};
  for (const ch of checks) if (ch.E.includes('E09') && !ch.kind.includes('@')) {
    const k = `${ch.case}|${ch.engine}|${ch.dpr}|${ch.kind}`; (out[k] ??= new Set()).add(ch.value);
  }
  return Object.fromEntries(Object.entries(out).sort().map(([k, v]) => [k, [...v].sort()]));
}
export function modelStats(models) {
  const out = {};
  for (const m of models) {
    if (typeof m.value !== 'number') continue;
    const k = `${m.M}|${m.what}|${m.engine}|${m.dpr}`; const s = (out[k] ??= {min: m.value, max: m.value, n: 0, ok: 0});
    s.min = Math.min(s.min, m.value); s.max = Math.max(s.max, m.value); s.n++; if (m.ok) s.ok++;
  }
  return Object.fromEntries(Object.entries(out).sort());
}
export function maskError(checks) {
  const out = {};
  for (const ch of checks) {
    if (ch.kind !== 'inkMask' || ch.err == null || !(ch.E.includes('E01') || ch.E.includes('E09'))) continue;
    const k = `${ch.engine}|${ch.dpr}`; out[k] = Math.max(out[k] ?? 0, Math.abs(ch.err));
  }
  return Object.fromEntries(Object.entries(out).sort().map(([k, e]) => [k, {e: round(e), dpr1CandidateT: k.endsWith('|1') ? [round(0.25 + e), round(1 - e)] : null}]));
}

function summarise(spec, checks, models, extra) {
  const E = {};
  for (let i = 1; i <= 15; i++) { const id = `E${String(i).padStart(2, '0')}`; E[id] = {}; }
  for (const ch of checks) for (const id of ch.E) { const s = (E[id][ch.engine] ??= {n: 0, ok: 0, failures: []}); s.n++; if (ch.ok) s.ok++; else s.failures.push(ch); }
  for (const [id, x] of Object.entries(extra)) for (const engine of spec.runs.engines) { const s = (E[id][engine] ??= {n: 0, ok: 0, failures: []}); for (const c of x) { s.n++; if (c.ok) s.ok++; else s.failures.push(c); } }
  const M = {};
  for (const m of models) { const s = (M[`${m.M}|${m.engine}`] ??= {n: 0, ok: 0, failures: [], sample: null}); s.n++; if (m.ok) s.ok++; else if (s.failures.length < 12) s.failures.push(m); if (!s.sample) s.sample = m; }
  return {E, M};
}

function selfChecks(spec, manifest, files, raw, run) {
  const flip = (buf) => { const b = Buffer.from(buf); b[b.length - 2] ^= 1; return b; };
  const t = (name, cond) => ({kind: 'self-check', name, ok: !!cond});
  const fx = Object.keys(files).find((f) => f.startsWith('fixtures/e01'));
  const tampered = (f) => integrity(manifest, {...files, [f]: flip(files[f])}, raw, run).length > 0;
  return {
    E15: [t(`fixtureの改変（${fx}）を無効にする`, tampered(fx)), t('期待値（cases.json）の改変を無効にする', tampered('cases.json')),
      t('評価器（measure.mjs）の改変を無効にする', tampered('measure.mjs')), t('判定（judge.mjs）の改変を無効にする', tampered('judge.mjs')),
      t('測ったfixtureがmanifestと違うと無効にする', integrity(manifest, files, {...raw, inputs: {...raw.inputs, [fx.slice(9)]: '0'.repeat(64)}}, run).length > 0)],
    E12: [t('記録が1件欠けると不完全にする', completeness(spec, {...raw, records: raw.records.slice(1)}).length === 1),
      t('containerの異常終了を無効にする', integrity(manifest, files, raw, {...run, exitCode: 1}).length > 0),
      t('途中で切れたraw.jsonを読めずに止まる', (() => { try { readRaw(JSON.stringify(raw).slice(0, 1000)); return false; } catch { return true; } })())],
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args[0] === '--manifest') {
    const files = readFixed();
    fs.writeFileSync(path.join(HERE, 'manifest.json'), JSON.stringify({schema: 'asc-1964-phase1-manifest/v1', files: Object.fromEntries(Object.entries(files).map(([f, b]) => [f, sha(b)]))}, null, 1) + '\n');
    process.exit(0);
  }
  const rawDir = path.resolve(args[0]);
  const spec = JSON.parse(fs.readFileSync(path.join(HERE, 'cases.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(HERE, 'manifest.json'), 'utf8'));
  const raw = readRaw(fs.readFileSync(path.join(rawDir, 'raw.json'), 'utf8'));
  const run = JSON.parse(fs.readFileSync(path.join(rawDir, 'run.json'), 'utf8'));
  const files = readFixed();
  const bad = integrity(manifest, files, raw, run), missing = completeness(spec, raw);
  const analysed = raw.records.map((rec) => { let shots = {}; try { shots = loadShots(rawDir, rec); } catch (e) { return {status: 'error', reasons: [String(e)]}; }
    return analyse(spec, spec.cases.find((c) => c.id === rec.case), rec, shots); });
  const {checks, models} = judge(spec, raw, analysed);
  const extra = selfChecks(spec, manifest, files, raw, run);
  const {E, M} = summarise(spec, checks, models, extra);
  const eAll = Object.fromEntries(Object.entries(E).map(([id, per]) => [id, Object.fromEntries(Object.entries(per).map(([en, s]) => [en, `${s.ok}/${s.n}`]))]));
  const verdict = {
    schema: 'asc-1964-phase1-verdicts/v1',
    rawSha256: sha(fs.readFileSync(path.join(rawDir, 'raw.json'))), checksSha256: null,
    integrity: bad, missing, browsers: raw.browsers, node: raw.node, image: run.imageId, font: {file: raw.font.file, index: raw.font.index, sha256: raw.font.sha256, upem: raw.font.upem, hhea: raw.font.hhea, os2: raw.font.os2, baseHani: raw.font.base?.scripts?.hani ?? null},
    tolerances: spec.tolerances,
    phase1: bad.length || missing.length ? 'invalid' : Object.values(E).every((per) => Object.values(per).length && Object.values(per).every((s) => s.ok === s.n)) ? 'all-expected' : 'not-all-expected',
    E: eAll, maskError: maskError(checks), maskErrorByGroup: maskErrorByGroup(checks), e09Values: e09Values(checks), modelStats: modelStats(models),
    failures: Object.fromEntries(Object.entries(E).map(([id, per]) => [id, Object.fromEntries(Object.entries(per).filter(([, s]) => s.failures.length).map(([en, s]) => [en, s.failures.slice(0, 40)]))])),
    models: M,
  };
  const checksJson = JSON.stringify({checks, models}, null, 0);
  verdict.checksSha256 = sha(checksJson);
  fs.writeFileSync(path.join(rawDir, 'checks.json'), checksJson);
  const text = JSON.stringify(verdict, null, 1) + '\n';
  if (args.includes('--write')) { fs.mkdirSync(path.join(HERE, 'results'), {recursive: true}); fs.writeFileSync(path.join(HERE, 'results', 'verdicts.json'), text); }
  console.log(JSON.stringify({phase1: verdict.phase1, integrity: bad, missing: missing.length, E: eAll, maskError: verdict.maskError}, null, 1));
  console.log('sha256', sha(text));
}
