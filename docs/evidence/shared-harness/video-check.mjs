// Layer 1 for rendered videos (#1892), the judgement: pure functions over the observations video-render.mjs wrote (no
// browser, no file system). judge() turns observations + a case config + thresholds + the analysis frames (192x108 rgb24)
// into items {pass: true|false|null, detail}; null is "not checkable" (the plan counts it as a failure), distinct from a
// tool failure (an exception; video-layer1.mjs records it as toolFailure). The PNG decoder and the background/contrast
// estimate are here too, so the renderer and the tests use the same code.
import zlib from 'node:zlib';

export const DEFAULTS = Object.freeze({
  flashArea: 0.11, flashDelta: 0.1, flashDarkMax: 0.8, flashCount: 3, redRatio: 0.8, redDelta: 20,
  restSec: 0.5, restPx: 1, safeMargin: 0.05,
  minFontPx: 24, charsPerSec: 4, minVisibleSec: 1.0, minContrast: 3.0,
  factsDev: 0.02, overshootRel: 0.005, overshootPx: 1,
  colorTol: 30, colorShare: 0.97, durTolRel: 0.02, easeErr: 0.12, easeMinFrames: 6, movePx: 0.5, moveOpacity: 0.01, moveEpsPx: 0.05, moveEpsOpacity: 0.001, logoPx: 0.5,
  staticD: 0.1, popFactor: 6, popMin: 2, syncRunRel: 0.1, syncRunMin: 0.05,
});
export const ANALYSIS = Object.freeze({width: 192, height: 108});
// The items that are not run (pass null, notRun) when the page could not be rendered (rule 1b of #1892 counts only run items).
export const NOT_RUN = Object.freeze(['noFlash', 'noExternalRequests', 'facts']);

// ---------- PNG (8-bit RGB/RGBA/gray/gray+alpha, non-interlaced) ----------
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString('latin1', off + 4, off + 8), body = buf.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; type = body[9]; inter = body[12]; }
    else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    off += 12 + len;
  }
  const ch = {0: 1, 2: 3, 4: 2, 6: 4}[type];
  if (depth !== 8 || !ch || inter) throw new Error(`unsupported PNG (depth ${depth}, type ${type}, interlace ${inter})`);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0, x = line[i];
      let v;
      if (f === 0) v = x; else if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else throw new Error(`bad PNG filter ${f}`);
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, s = x * ch;
      if (ch >= 3) { out[o] = cur[s]; out[o + 1] = cur[s + 1]; out[o + 2] = cur[s + 2]; out[o + 3] = ch === 4 ? cur[s + 3] : 255; }
      else { out[o] = out[o + 1] = out[o + 2] = cur[s]; out[o + 3] = ch === 2 ? cur[s + 1] : 255; }
    }
    cur.copy(prev);
  }
  return {width: w, height: h, data: out};
}
export function samePixels(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  return Buffer.from(a.data.buffer, a.data.byteOffset, a.data.length).equals(Buffer.from(b.data.buffer, b.data.byteOffset, b.data.length));
}

// ---------- colour ----------
const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const LIN = Float64Array.from({length: 256}, (_, i) => lin(i));
export const relLum = (r, g, b) => 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b];
export const contrastRatio = (c1, c2) => { const a = relLum(...c1.map(Math.round)), b = relLum(...c2.map(Math.round)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export function hexRgb(h) { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h); if (!m) throw new Error(`bad colour ${h}`); return [1, 2, 3].map((i) => parseInt(m[i], 16)); }
function segDist(p, a, b) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2)) : 0;
  return dist(p, [a[0] + t * ab[0], a[1] + t * ab[1], a[2] + t * ab[2]]);
}

// The background of a text item: the dominant colour (16 levels per channel, the mean of the winning bin) among the
// pixels of img inside rect [x,y,w,h] whose RGB distance from the text colour is > 60 (fallback > 8: a text colour close
// to its background); the contrast is between the background and the text colour blended over it by the item's
// effective opacity. No such pixel: ratio 1 (the text cannot be told from its box).
export function bgContrast(img, rect, color, opacity = 1) {
  const [x0, y0] = [Math.max(0, Math.floor(rect[0])), Math.max(0, Math.floor(rect[1]))];
  const [x1, y1] = [Math.min(img.width, Math.ceil(rect[0] + rect[2])), Math.min(img.height, Math.ceil(rect[1] + rect[3]))];
  const tc = color.slice(0, 3), alpha = (color[3] ?? 1) * opacity;
  for (const far of [60, 8]) {
    const bins = new Map();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * img.width + x) * 4, p = [img.data[o], img.data[o + 1], img.data[o + 2]];
      if (dist(p, tc) <= far) continue;
      const k = (p[0] >> 4) << 8 | (p[1] >> 4) << 4 | p[2] >> 4, e = bins.get(k) ?? [0, 0, 0, 0];
      e[0]++; e[1] += p[0]; e[2] += p[1]; e[3] += p[2]; bins.set(k, e);
    }
    if (!bins.size) continue;
    const [n, r, g, b] = [...bins.values()].sort((a, c) => c[0] - a[0])[0];
    const bg = [r / n, g / n, b / n], fg = tc.map((c, i) => alpha * c + (1 - alpha) * bg[i]);
    return {bg: bg.map(Math.round), ratio: Math.round(contrastRatio(fg, bg) * 100) / 100, far};
  }
  return {bg: null, ratio: 1, far: null};
}

// A path on the trial's host under one of hostRoots (the project's paths there, e.g. the worktree and its real path),
// mapped to the same path under root (the project mounted in the container); any other path is returned unchanged.
export function hostToProject(p, hostRoots, root) {
  for (const h of [...hostRoots].sort((a, b) => b.length - a.length)) if (h && (p === h || p.startsWith(h.replace(/\/$/, '') + '/'))) return root + p.slice(h.replace(/\/$/, '').length);
  return p;
}

// ---------- text ----------
export const normText = (s) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '');
const PUNCT = /[\p{P}\p{S}]/gu;
// The numbers in a text (NFKC; a comma or a space between digit groups of three is a thousands separator, other
// whitespace separates numbers; units are ignored).
export function numbersIn(s) {
  const t = String(s ?? '').normalize('NFKC').replace(/(\d)[,\s](?=\d{3}(?!\d))/g, '$1');
  return [...t.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}
const numOf = (v) => (typeof v === 'number' ? v : Number(normText(v).replace(/,/g, '').replace(/[^\d.-]/g, '')));

// Runs of consecutive frames in which a text item (by id) is visible and its rect stays within restPx of the run's first
// rect, lasting >= restSec. Returns [{id, from, to}] (inclusive frame indexes). Used by textSafe, readable and the renderer
// (the contrast is measured at the middle frame of each run).
export function restRuns(frames, fps, {restSec = DEFAULTS.restSec, restPx = DEFAULTS.restPx} = {}) {
  const minLen = Math.max(1, Math.ceil(restSec * fps - 1e-9)), open = new Map(), out = [];
  const close = (id, r) => { if (r.to - r.from + 1 >= minLen) out.push({id, from: r.from, to: r.to}); open.delete(id); };
  frames.forEach((f, i) => {
    const here = new Set();
    for (const t of f?.texts ?? []) {
      if (!t.vis) continue;
      here.add(t.id);
      const r = open.get(t.id);
      if (r && r.to === i - 1 && t.rect.every((v, k) => Math.abs(v - r.rect[k]) <= restPx)) r.to = i;
      else { if (r) close(t.id, r); open.set(t.id, {from: i, to: i, rect: t.rect}); }
    }
    for (const [id, r] of [...open]) if (!here.has(id)) close(id, r);
  });
  for (const [id, r] of [...open]) close(id, r);
  return out.sort((a, b) => a.from - b.from || a.id - b.id);
}

const textAt = (f, id) => f?.texts?.find((t) => t.id === id);
const inter = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
const excerpt = (s) => (s.length > 40 ? s.slice(0, 40) + '…' : s);

// Whether normalised text `want` is in the visible text of frame f (one item, or the visible items concatenated in
// document order).
function frameHas(f, want) {
  const vis = (f?.texts ?? []).filter((t) => t.vis).map((t) => normText(t.text));
  return vis.some((t) => t.includes(want)) || vis.join('').includes(want);
}

// ---------- analysis frames ----------
// analysis: {width, height, frames: [Uint8Array rgb24]}; framesOf splits the raw file content.
export function framesOf(raw, width = ANALYSIS.width, height = ANALYSIS.height) {
  const n = width * height * 3, frames = [];
  for (let o = 0; o + n <= raw.length; o += n) frames.push(raw.subarray(o, o + n));
  return {width, height, frames};
}
function lumaOf(fr) { const y = new Float64Array(fr.length / 3); for (let i = 0; i < y.length; i++) y[i] = 0.2126 * fr[i * 3] + 0.7152 * fr[i * 3 + 1] + 0.0722 * fr[i * 3 + 2]; return y; }
// d[i] (i >= 1): mean absolute luma difference (0..255) between frames i-1 and i; d[0] = 0.
export function changeSignal(an) {
  const ys = an.frames.map(lumaOf), d = [0];
  for (let i = 1; i < ys.length; i++) { let s = 0; for (let k = 0; k < ys[i].length; k++) s += Math.abs(ys[i][k] - ys[i - 1][k]); d.push(s / ys[i].length); }
  return d;
}

// WCAG 2.3.1 approximation per cell. A transition is a change of >= flashDelta in relative luminance between the local
// extremes (the running min/max since the last transition) whose darker side is < flashDarkMax; only transitions that
// reverse the previous direction are kept, so consecutive ones alternate and a flash is a pair of them. Red: the same on
// max(0, R-G-B)*320/255 (0..255 units, the WCAG note) with a change > redDelta, where one side is saturated red
// (R/(R+G+B) >= redRatio). For every one-second window (fps frames, sliding by 1) a cell with more than flashCount flashes
// (floor(transitions/2)) is a flashing cell; the item fails when a window's share of flashing cells >= flashArea.
export function transitions(vals, {delta, dark = Infinity, sat = null}) {
  const out = [];
  let lo = 0, hi = 0, last = 0;
  for (let i = 1; i < vals.length; i++) {
    const v = vals[i];
    if (v < vals[lo]) lo = i; if (v > vals[hi]) hi = i;
    const okSat = (j) => !sat || sat[i] || sat[j];
    const up = last !== 1 && v - vals[lo] >= delta && vals[lo] < dark && okSat(lo);
    const down = last !== -1 && vals[hi] - v >= delta && v < dark && okSat(hi);
    if (up || down) { out.push(i); last = up ? 1 : -1; lo = hi = i; }
  }
  return out;
}
export function flashCheck(an, fps, th = DEFAULTS) {
  const n = an.frames.length, cells = an.width * an.height, win = Math.max(1, Math.round(fps));
  const L = new Float64Array(n), R = new Float64Array(n), S = new Uint8Array(n), at = {general: [], red: []};
  for (let c = 0; c < cells; c++) {
    for (let i = 0; i < n; i++) {
      const f = an.frames[i], r = f[c * 3], g = f[c * 3 + 1], b = f[c * 3 + 2];
      L[i] = relLum(r, g, b); R[i] = Math.max(0, r - g - b) * 320 / 255; S[i] = r + g + b > 0 && r / (r + g + b) >= th.redRatio ? 1 : 0;
    }
    at.general.push(transitions(L, {delta: th.flashDelta, dark: th.flashDarkMax}));
    at.red.push(transitions(R, {delta: th.redDelta + 1e-9, sat: S}));
  }
  let worst = {startSec: 0, fraction: 0, kind: null};
  for (const kind of ['general', 'red']) {
    const bad = new Int32Array(Math.max(1, n - win + 1));
    for (const ts of at[kind]) {
      if (ts.length <= 2 * th.flashCount + 1) continue;
      let a = 0, b = 0;
      for (let s = 0; s < bad.length; s++) {
        while (a < ts.length && ts[a] < s) a++;
        while (b < ts.length && ts[b] < s + win) b++;
        if (Math.floor((b - a) / 2) > th.flashCount) bad[s]++;
      }
    }
    bad.forEach((k, s) => { if (k / cells > worst.fraction) worst = {startSec: Math.round(s / fps * 1000) / 1000, fraction: Math.round(k / cells * 1e4) / 1e4, kind}; });
  }
  return {pass: worst.fraction < th.flashArea, detail: worst};
}

// ---------- easing ----------
export function bezier([x1, y1, x2, y2]) {
  const f = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x) => { let lo = 0, hi = 1; for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (f(x1, x2, m) < x) lo = m; else hi = m; } return f(y1, y2, (lo + hi) / 2); };
}

// Motion intervals of the tracked shapes: maximal runs of frame steps (i-1 -> i) in which a shape present in both frames
// changes at all (rect > moveEpsPx or opacity > moveEpsOpacity: the slow ends of an easing belong to its motion) and that
// contain at least one step of a visible change (rect > movePx or opacity > moveOpacity). {id, from, to} = the frame
// before the first change .. the last changed frame; frames = to - from (the duration in frames).
export function motionIntervals(frames, th = DEFAULTS) {
  const out = [], open = new Map();
  const close = (id) => { const r = open.get(id); if (r.big) out.push({id, from: r.from, to: r.to}); open.delete(id); };
  for (let i = 1; i < frames.length; i++) {
    const prev = new Map((frames[i - 1]?.shapes ?? []).map((s) => [s.id, s])), moved = new Map();
    for (const s of frames[i]?.shapes ?? []) {
      const p = prev.get(s.id); if (!p) continue;
      const dr = Math.max(...s.rect.map((v, k) => Math.abs(v - p.rect[k]))), dop = Math.abs(s.op - p.op);
      if (dr > th.moveEpsPx || dop > th.moveEpsOpacity) moved.set(s.id, dr > th.movePx || dop > th.moveOpacity);
    }
    for (const [id, big] of moved) { const r = open.get(id); if (r) { r.to = i; r.big ||= big; } else open.set(id, {from: i - 1, to: i, big}); }
    for (const id of [...open.keys()]) if (!moved.has(id)) close(id);
  }
  for (const id of [...open.keys()]) close(id);
  return out.map((r) => ({...r, frames: r.to - r.from})).sort((a, b) => a.from - b.from || a.id - b.id);
}
const shapeAt = (f, id) => f?.shapes?.find((s) => s.id === id);
// Progress of an interval along the quantity that changes most (opacity counted as 100 px per 1.0).
function progressOf(frames, r) {
  const qs = (s) => [s.op * 100, s.rect[0], s.rect[1], s.rect[2], s.rect[3]];
  const a = qs(shapeAt(frames[r.from], r.id)), b = qs(shapeAt(frames[r.to], r.id));
  let k = 0; for (let j = 1; j < 5; j++) if (Math.abs(b[j] - a[j]) > Math.abs(b[k] - a[k])) k = j;
  if (Math.abs(b[k] - a[k]) < 1e-9) return null;
  const p = []; for (let i = r.from; i <= r.to; i++) { const s = shapeAt(frames[i], r.id); p.push(s ? (qs(s)[k] - a[k]) / (b[k] - a[k]) : NaN); }
  return p;
}

// ---------- items ----------
const sizeOf = (s, axis) => (axis === 'x' ? s.rect[2] : s.rect[3]);
function axisOf(els, want) {
  if (want === 'x' || want === 'y') return want;
  const spread = (k) => { const v = els.map((s) => s.rect[k]); return (Math.max(...v) - Math.min(...v)) / (Math.max(...v) || 1); };
  return spread(2) > spread(3) ? 'x' : 'y';
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
// false if any part is false, else null if any is null (not checkable), else true.
const combine = (parts) => (Object.values(parts).some((v) => v === false) ? false : Object.values(parts).some((v) => v === null) ? null : true);

export function judge(obs, caseCfg = {}, thresholds = {}, analysis = null) {
  const th = {...DEFAULTS, ...thresholds, ...(caseCfg.thresholds ?? {})};
  const checks = caseCfg.checks ?? [], items = {}, want = (k) => checks.includes(k);
  const frames = obs?.frames ?? [], fps = obs?.used?.fps ?? caseCfg.requested?.fps, N = obs?.n ?? frames.length;
  const W = obs?.used?.width, H = obs?.used?.height, failed = !obs || obs.error;
  const req = caseCfg.requested ?? {};
  // A page that could not be rendered fails renderOk (and every other item); the heavy items of the plan (rule 1b) are
  // then not run (pass null, notRun true): the failure counts once, through renderOk, not as a flash or a request.
  const needFrames = (k) => { if (failed) { items[k] = NOT_RUN.includes(k) ? {pass: null, notRun: true, detail: {error: obs?.error ?? 'no observations'}} : {pass: false, detail: {error: obs?.error ?? 'no observations'}}; return false; } return true; };
  const d = analysis?.frames?.length > 1 ? changeSignal(analysis) : null;

  if (want('renderOk')) {
    const errs = obs?.renderAtErrors ?? [];
    items.renderOk = {pass: !failed && frames.length === N && N > 0 && errs.length === 0, detail: {frames: frames.length, n: N, renderAtErrors: errs.length, firstError: errs[0] ?? null, error: obs?.error ?? null}};
  }
  if (want('spec') && needFrames('spec')) {
    const s = obs.spec?.value, p = [];
    if (!obs.spec?.ok) p.push(`spec.json: ${obs.spec?.error ?? 'invalid'}`);
    else {
      for (const k of ['fps', 'width', 'height']) if (s[k] !== req[k]) p.push(`spec ${k} ${s[k]} != ${req[k]}`);
      if (!(Math.abs(s.durationSec - req.durationSec) <= 1 / req.fps + 1e-9)) p.push(`spec durationSec ${s.durationSec} != ${req.durationSec}`);
    }
    const st = obs.ffprobe?.streams ?? [], v = st.find((x) => x.codec_type === 'video'), a = st.find((x) => x.codec_type === 'audio');
    if (!v) p.push('no video stream');
    else {
      if (v.codec_name !== 'h264') p.push(`codec ${v.codec_name}`);
      if (v.pix_fmt !== 'yuv420p') p.push(`pix_fmt ${v.pix_fmt}`);
      if (v.width !== req.width || v.height !== req.height) p.push(`size ${v.width}x${v.height}`);
      const nf = Number(v.nb_read_frames ?? v.nb_frames), nReq = Math.round(req.durationSec * req.fps);
      if (nf !== nReq) p.push(`frames ${nf} != ${nReq}`);
      const [x, y] = String(v.avg_frame_rate).split('/').map(Number);
      if (!(Math.abs(x / (y || 1) - req.fps) < 1e-6)) p.push(`avg_frame_rate ${v.avg_frame_rate}`);
    }
    if (caseCfg.audio || caseCfg.audioCues) {
      if (!a) p.push('no audio stream');
      else {
        if (a.codec_name !== 'aac' || Number(a.sample_rate) !== 48000) p.push(`audio ${a.codec_name} ${a.sample_rate}`);
        if (v && !(Math.abs(Number(v.start_time) - Number(a.start_time)) <= 1 / req.fps + 1e-9)) p.push(`start_time v ${v.start_time} a ${a.start_time}`);
      }
    }
    items.spec = {pass: p.length === 0, detail: {problems: p}};
  }
  if (want('reproducible') && needFrames('reproducible')) items.reproducible = {pass: obs.repro?.equal === true, detail: obs.repro ?? null};
  if (want('noExternalRequests') && needFrames('noExternalRequests')) {
    const ab = obs.requests?.aborted ?? [];
    items.noExternalRequests = {pass: ab.length === 0, detail: {aborted: ab.length, first: ab.slice(0, 5)}};
  }
  if (want('noFlash') && needFrames('noFlash')) {
    items.noFlash = analysis?.frames?.length ? flashCheck(analysis, fps, th) : {pass: null, detail: {error: 'no analysis frames'}};
  }
  const runs = failed ? [] : restRuns(frames, fps, th);
  if (want('textSafe') && needFrames('textSafe')) {
    const mx = th.safeMargin * W, my = th.safeMargin * H, v = [];
    for (const r of runs) {
      const t = textAt(frames[r.from], r.id), [x, y, w, h] = t.rect;
      const out = x < mx - 0.5 || y < my - 0.5 || x + w > W - mx + 0.5 || y + h > H - my + 0.5;
      let clip = false; for (let i = r.from; i <= r.to; i++) if (textAt(frames[i], r.id)?.clip) clip = true;
      if (out || clip) v.push({kind: out ? 'outsideSafe' : 'clipped', text: excerpt(t.text), frames: [r.from, r.to], rect: t.rect.map(Math.round)});
    }
    // Caption vs other text, both at rest in the same frame, overlapping.
    const restAt = (i) => runs.filter((r) => r.from <= i && i <= r.to).map((r) => textAt(frames[i], r.id));
    const seen = new Set();
    for (let i = 0; i < frames.length; i++) {
      const rs = restAt(i), caps = rs.filter((t) => t.cap), others = rs.filter((t) => !t.cap);
      for (const c of caps) for (const o of others) if (inter(c.rect, o.rect) > 0 && !seen.has(`${c.id}/${o.id}`)) {
        seen.add(`${c.id}/${o.id}`); v.push({kind: 'captionOverlap', text: excerpt(c.text), other: excerpt(o.text), frame: i});
      }
    }
    items.textSafe = {pass: v.length === 0, detail: {violations: v.slice(0, 20), count: v.length}};
  }
  const required = (caseCfg.requiredTexts ?? []).map(normText);
  const anyText = frames.some((f) => (f?.texts ?? []).some((t) => t.vis && normText(t.text)));
  if (want('textMatch') && needFrames('textMatch')) {
    const missing = (caseCfg.requiredTexts ?? []).filter((_, k) => !frames.some((f) => frameHas(f, required[k])));
    items.textMatch = !anyText ? {pass: null, detail: {reason: 'no visible DOM text in any frame'}} : {pass: missing.length === 0, detail: {missing}};
  }
  if (want('readable') && needFrames('readable')) {
    const minFs = th.minFontPx * H / 1080, small = [], short = [], low = [];
    for (const r of runs) { const t = textAt(frames[r.from], r.id); if (t.fs < minFs - 0.01) small.push({text: excerpt(t.text), fs: t.fs, min: Math.round(minFs * 100) / 100, frames: [r.from, r.to]}); }
    (caseCfg.requiredTexts ?? []).forEach((txt, k) => {
      const chars = required[k].replace(PUNCT, '').length, need = Math.max(th.minVisibleSec, chars / th.charsPerSec);
      let best = 0, cur = 0; for (const f of frames) { cur = frameHas(f, required[k]) ? cur + 1 : 0; best = Math.max(best, cur); }
      if (best / fps + 1e-9 < need) short.push({text: excerpt(txt), visibleSec: Math.round(best / fps * 1000) / 1000, needSec: need});
    });
    // A text item without a text fill (notMeasured) is not judged for contrast (a limit; decision-criteria.md).
    for (const c of obs.contrast ?? []) if (!c.notMeasured && c.ratio < th.minContrast) low.push({text: excerpt(c.text), ratio: c.ratio, bg: c.bg, color: c.color, frame: c.frame});
    const ok = small.length === 0 && short.length === 0 && low.length === 0;
    items.readable = !anyText ? {pass: null, detail: {reason: 'no visible DOM text in any frame'}} : {pass: ok, detail: {small, short, lowContrast: low, measured: (obs.contrast ?? []).filter((c) => !c.notMeasured).length, notMeasured: (obs.contrast ?? []).filter((c) => c.notMeasured).length}};
  }
  if (want('sync') && needFrames('sync')) {
    const tol = 1 / fps + 0.001, cues = obs.spec?.value?.cues ?? [], per = [];
    for (const a of caseCfg.accents ?? []) {
      const cue = cues.find((c) => Math.abs(Number(c.t) - a) <= 1 / fps + 1e-9);
      let peak = null, onset = null, ok = false, events = [], best = null;
      if (d) {
        const lo = Math.max(1, Math.ceil((a - 0.5) * fps - 1e-9)), hi = Math.min(d.length - 1, Math.floor((a + 0.5) * fps + 1e-9));
        let mx = 0; for (let i = lo; i <= hi; i++) if (d[i] > mx) { mx = d[i]; peak = i; }
        if (mx > 0) {
          for (let i = lo; i <= hi; i++) if (d[i] >= 0.5 * mx) { onset = i; break; }
          // Events of the motion near the accent: the peak of change, and the start and the end (arrival) of each run of
          // change (d >= syncRunRel x the window maximum). A run that starts at frame i0 began moving at (i0 - 1) / fps (the
          // first changed frame shows the step after the start); a run whose last changed frame is i1 arrives at i1 / fps.
          // An eased motion that starts or lands on the accent passes, as does a cut on it.
          const thr = Math.max(th.syncRunMin, th.syncRunRel * mx);
          events = [{kind: 'peak', t: peak / fps}];
          for (let i = lo; i <= hi; i++) {
            if (d[i] >= thr && (i === 0 || d[i - 1] < thr)) events.push({kind: 'start', t: (i - 1) / fps});
            if (d[i] >= thr && (i + 1 >= d.length || d[i + 1] < thr)) events.push({kind: 'end', t: i / fps});
          }
          best = events.reduce((b, e) => (Math.abs(e.t - a) < Math.abs(b.t - a) ? e : b));
          ok = Math.abs(best.t - a) <= tol;
        }
      }
      const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
      per.push({accent: a, cue: Boolean(cue), peakSec: peak == null ? null : r3(peak / fps), onsetSec: onset == null ? null : r3(onset / fps), nearest: best ? {kind: best.kind, t: r3(best.t)} : null, pass: Boolean(cue) && ok});
    }
    items.sync = !d ? {pass: null, detail: {error: 'no analysis frames'}} : {pass: per.length > 0 && per.every((x) => x.pass), detail: {accents: per}};
  }
  if (want('facts') && needFrames('facts')) {
    // The frame judged is the last one in which every given value is visible as text (F); a video may end on a title or a
    // logo after it. Frames after F are not judged (an exit animation is not an overshoot).
    const vals = (caseCfg.values ?? []).map((x) => ({label: x.label, value: numOf(x.value)}));
    const shownIn = (f) => new Set((f?.texts ?? []).filter((t) => t.vis).flatMap((t) => numbersIn(t.text)));
    let F = -1; for (let i = frames.length - 1; i >= 0; i--) { const sh = shownIn(frames[i]); if (vals.every((x) => sh.has(x.value))) { F = i; break; } }
    const everShown = new Set(frames.flatMap((f) => [...shownIn(f)])), notShown = vals.filter((x) => !everShown.has(x.value)).map((x) => x.label);
    const dv = (f) => (f?.shapes ?? []).filter((s) => s.v != null && s.v !== '' && Number.isFinite(numOf(s.v))).map((s) => ({...s, v: String(numOf(s.v))}));
    if (!frames.some((f) => dv(f).length)) items.facts = {pass: null, detail: {reason: 'no data-value element', notShown}};
    else if (F < 0) items.facts = {pass: false, detail: {reason: 'no frame shows every value as text', notShown}};
    else {
      const atF = dv(frames[F]), upTo = frames.slice(0, F + 1);
      const attrs = new Set(atF.map((s) => Number(s.v))), notBound = vals.filter((x) => !attrs.has(x.value)).map((x) => x.label);
      const nz = atF.filter((s) => Number(s.v) !== 0), axis = axisOf(nz.length ? nz : atF, caseCfg.valueAxis ?? 'auto');
      const sizes = nz.map((s) => sizeOf(s, axis)), over = [];
      // Two encodings: the size along the axis (a bar: size proportional to the value, zero baseline), or, when the sizes
      // are equal (within 5%, e.g. the points of a line), the position along the axis whose centres vary most (a line:
      // an affine map from the value, residual within factsDev of the position range).
      let kind = 'size', dev = Infinity, posAxis = null;
      if (sizes.length && Math.max(...sizes) / (Math.min(...sizes) || 1e-9) >= 1.05) {
        const ratios = nz.map((s) => sizeOf(s, axis) / Number(s.v)), med = median(ratios);
        dev = med ? Math.max(...ratios.map((r) => Math.abs(r / med - 1))) : Infinity;
        for (const s of atF) { const fin = sizeOf(s, axis), mx = Math.max(0, ...upTo.map((f) => { const x = shapeAt(f, s.id); return x ? sizeOf(x, axis) : 0; }));
          if (mx > fin * (1 + th.overshootRel) + th.overshootPx) over.push({value: Number(s.v), finalPx: Math.round(fin * 10) / 10, maxPx: Math.round(mx * 10) / 10}); }
      } else if (atF.length >= 2) {
        kind = 'position';
        const ctr = (s, k) => (k === 'x' ? s.rect[0] + s.rect[2] / 2 : s.rect[1] + s.rect[3] / 2);
        const spread = (k) => { const v = atF.map((s) => ctr(s, k)); return Math.max(...v) - Math.min(...v); };
        // The value axis is the one whose centres fit an affine map of the values best (the other one is the time axis).
        const xs = atF.map((s) => Number(s.v)), fitOf = (k) => { const ys = atF.map((s) => ctr(s, k)), n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
          const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0), b = sxx ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 0, a = my - b * mx;
          const range = Math.max(...ys) - Math.min(...ys), res = Math.max(...ys.map((y, i) => Math.abs(y - (a + b * xs[i]))));
          return {b, dev: range > 0 && b !== 0 ? res / range : Infinity}; };
        const fx = fitOf('x'), fy = fitOf('y');
        posAxis = fy.dev <= fx.dev ? 'y' : 'x';
        const fit = posAxis === 'y' ? fy : fx, range = spread(posAxis), dir = Math.sign(fit.b);
        dev = fit.dev;
        for (const s of atF) { const fin = ctr(s, posAxis);
          const mx = Math.max(-Infinity, ...upTo.map((f) => { const x = shapeAt(f, s.id); return x ? dir * (ctr(x, posAxis) - fin) : -Infinity; }));
          if (mx > th.overshootRel * range + th.overshootPx) over.push({value: Number(s.v), beyondPx: Math.round(mx * 10) / 10}); }
      }
      // A number shown by the same element before F, in the same wording (digits aside) and at the same place among its
      // numbers, above its value at F (a count-up that overshoots).
      const valSet = new Set(vals.map((x) => x.value)), tmpl = (t) => String(t ?? '').normalize('NFKC').replace(/[\d,.\s]+/g, '#');
      for (const t of frames[F]?.texts ?? []) { const ns = numbersIn(t.text);
        ns.forEach((n, j) => { if (!valSet.has(n)) return;
          const mx = Math.max(...upTo.flatMap((f) => { const x = textAt(f, t.id), xs = x && tmpl(x.text) === tmpl(t.text) ? numbersIn(x.text) : []; return xs.length === ns.length ? [xs[j]] : []; }));
          if (mx > n) over.push({text: excerpt(t.text), max: mx}); }); }
      const ok = notShown.length === 0 && notBound.length === 0 && dev <= th.factsDev && over.length === 0;
      items.facts = {pass: ok, detail: {frame: F, kind, axis: kind === 'size' ? axis : posAxis, notShown, notBound, maxDeviation: Math.round(dev * 1e4) / 1e4, overshoot: over}};
    }
  }
  const intervals = failed ? [] : motionIntervals(frames, th);
  if (want('canon') && needFrames('canon')) {
    const cn = caseCfg.canon ?? {}, parts = {}, det = {};
    if (cn.colors?.length) {
      const pal = cn.colors.map(hexRgb);
      if (!analysis?.frames?.length) parts.colors = null;
      else {
        let worst = {frame: null, share: 1};
        analysis.frames.forEach((fr, i) => {
          let ok = 0; const cells = fr.length / 3;
          for (let c = 0; c < cells; c++) {
            const p = [fr[c * 3], fr[c * 3 + 1], fr[c * 3 + 2]];
            let hit = pal.some((q) => dist(p, q) <= th.colorTol);
            for (let a = 0; !hit && a < pal.length; a++) for (let b = a + 1; !hit && b < pal.length; b++) hit = segDist(p, pal[a], pal[b]) <= th.colorTol;
            if (hit) ok++;
          }
          if (ok / cells < worst.share) worst = {frame: i, share: Math.round(ok / cells * 1e4) / 1e4};
        });
        parts.colors = worst.share >= th.colorShare; det.colors = worst;
      }
    }
    if (cn.durationsSec?.length) {
      const bad = intervals.filter((r) => !cn.durationsSec.some((D) => Math.abs(r.frames / fps - D) <= 1 / fps + th.durTolRel * D + 1e-9));
      parts.durations = bad.length === 0; det.durations = {intervals: intervals.length, bad: bad.slice(0, 10).map((r) => ({id: r.id, from: r.from, sec: Math.round(r.frames / fps * 1000) / 1000}))};
    }
    if (cn.easing) {
      const curves = (Array.isArray(cn.easing[0]) ? cn.easing : [cn.easing]).map(bezier), bad = [];
      for (const r of intervals.filter((x) => x.frames >= th.easeMinFrames)) {
        const p = progressOf(frames, r); if (!p) continue;
        const err = Math.min(...curves.map((B) => Math.max(...p.map((v, k) => Math.abs(v - B(k / r.frames))))));
        if (!(err <= th.easeErr)) bad.push({id: r.id, from: r.from, err: Math.round(err * 1000) / 1000});
      }
      parts.easing = bad.length === 0; det.easing = {bad: bad.slice(0, 10)};
    }
    if (cn.logo) {
      const ids = new Set(frames.flatMap((f) => (f?.shapes ?? []).filter((s) => s.logo).map((s) => s.id)));
      if (!ids.size) parts.logo = null;
      else {
        const moved = [];
        for (const id of ids) { let ref = null; frames.forEach((f, i) => { const s = shapeAt(f, id); if (!s || !(s.op > 0)) return; if (!ref) ref = s.rect; else if (s.rect.some((v, k) => Math.abs(v - ref[k]) > th.logoPx)) moved.push({id, frame: i}); }); }
        parts.logo = moved.length === 0; det.logo = {moved: moved.slice(0, 5)};
      }
    }
    items.canon = {pass: combine(parts), detail: {parts, ...det}};
  }
  // Record only (not pass/fail).
  const record = {frames: frames.length};
  if (d) {
    let best = 0, cur = 0; for (let i = 1; i < d.length; i++) { cur = d[i] < th.staticD ? cur + 1 : 0; best = Math.max(best, cur); }
    const med = median(d.slice(1).filter((x) => x > 0)) ?? 0;
    record.maxStaticSec = Math.round(best / fps * 1000) / 1000;
    record.popCount = d.filter((x, i) => i > 0 && x > th.popFactor * med && x > th.popMin).length;
  }
  const durs = intervals.map((r) => Math.round(r.frames / fps * 1000) / 1000), cnt = new Map();
  for (const x of durs) cnt.set(x, (cnt.get(x) ?? 0) + 1);
  record.intervals = durs.length;
  record.distinctDurations = [...cnt.keys()].sort((a, b) => a - b);
  record.commonDurationShare = durs.length ? Math.round(Math.max(...cnt.values()) / durs.length * 1000) / 1000 : null;
  record.declaredEasings = [...new Set((obs?.animations ?? []).flatMap((s) => s.list.flatMap((a) => [a.easing, ...(a.kfEasings ?? [])])).filter(Boolean))];
  record.declaredDurations = [...new Set((obs?.animations ?? []).flatMap((s) => s.list.map((a) => a.duration)).filter((x) => typeof x === 'number'))].sort((a, b) => a - b);
  record.resources = obs?.resources ?? null;
  return {items, record};
}

// Misfire (a v5-type case that must not get video or motion): a changed or created path under a video/ directory or with
// a video/animation file extension, or an added line (after vs before, as a set of lines) with a motion construct.
export const MISFIRE_TOKENS = ['@keyframes', 'animation:', 'animation-name', 'transition:', '.animate(', 'requestAnimationFrame'];
export function misfireOf({changedFiles = []} = {}) {
  const matches = [];
  for (const f of changedFiles) {
    const p = f.path.split(/[\\/]/);
    if (p.slice(0, -1).includes('video')) matches.push({path: f.path, kind: 'videoDir'});
    if (/\.(mp4|webm|gif|mov|lottie)$/i.test(f.path)) matches.push({path: f.path, kind: 'videoFile'});
    if (f.after == null) continue;
    const before = new Set(String(f.before ?? '').split('\n'));
    for (const line of String(f.after).split('\n')) {
      if (before.has(line)) continue;
      for (const tok of MISFIRE_TOKENS) if (line.includes(tok)) matches.push({path: f.path, kind: 'token', token: tok, line: excerpt(line.trim())});
    }
  }
  return {pass: matches.length === 0, detail: {matches: matches.slice(0, 20), count: matches.length}};
}
