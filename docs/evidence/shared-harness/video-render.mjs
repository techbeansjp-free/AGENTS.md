// Layer 1 for rendered videos (#1892), container side: renders a generated page frame by frame in Chromium, observes the
// DOM per frame, renders sampled frames again for reproducibility, and encodes with ffmpeg. Observations only, no
// judgement (video-check.mjs judges). Runs only in the video image (asc-1892-video:1, --network none, read-only, the
// project mounted read-only at job.project, this directory at /opt/v, the output directory at /out).
// The page is served from a virtual origin (http://asc.video/ -> the project mount, fulfilled by the route handler; no
// server, no network) so that fetch() and module scripts behave as on a web server; file:// under the mount, data: and
// blob: are allowed too, every other request is aborted and recorded.
// A failure is recorded as observations.json {error, errorStage: spec|render|repro|encode} (render/repro: the page's;
// encode: the tool's, see video-layer1.mjs).
// Usage: node /opt/v/video-render.mjs /out/job.json
//   job: {project, page, width, height, fps, durationSec (fallbacks), audio: null|path, reproSampleEvery, ownerMp4: {width,
//   height, crf}, restSec}
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {chromium} from '/opt/node_modules/playwright-core/index.mjs';
import {decodePng, samePixels, restRuns, bgContrast, hostToProject} from './video-check.mjs';

const ORIGIN = 'http://asc.video';
const LIMITS = {width: 3840, height: 2160, fps: 60, durationSec: 120};
// #1892: the limits per step are generous (the host is shared with other measurements: a screenshot took over 15 s and
// stopped a render as the page's failure); a page that really hangs is stopped by the container's time limit.
const RENDER_AT_MS = 10000, FONTS_MS = 3000, LOAD_MS = 60000, SHOT_MS = 120000;
const TYPES = {'.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain'};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const timeout = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));

// In the page, per frame: the text items, the tracked shapes and the declared animations (ids stable across frames).
const OBSERVE = `(() => {
  const st = window[Symbol.for('asc.video')], idOf = (el) => { if (!st.ids.has(el)) st.ids.set(el, st.n++); return st.ids.get(el); };
  const W = innerWidth, H = innerHeight, r2 = (v) => Math.round(v * 100) / 100;
  const cv = st.cv ||= document.createElement('canvas').getContext('2d', {willReadFrequently: true}), cache = st.cc ||= new Map();
  const rgba = (c) => { if (cache.has(c)) return cache.get(c); cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1);
    const d = cv.getImageData(0, 0, 1, 1).data, v = [d[0], d[1], d[2], r2(d[3] / 255)]; cache.set(c, v); return v; };
  const opOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none') return 0; o *= Number(s.opacity); } return Math.round(o * 1e4) / 1e4; };
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'HEAD']);
  const SVGSHAPE = new Set(['rect', 'circle', 'ellipse', 'path', 'line', 'polygon', 'polyline', 'image', 'use']);
  const texts = [], pri = [], rest = [];
  for (const el of document.body ? document.body.querySelectorAll('*') : []) {
    if (SKIP.has(el.tagName)) continue;
    const s = getComputedStyle(el), tn = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    let isText = false;
    if (tn.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of tn) { const rg = document.createRange(); rg.selectNodeContents(n); for (const q of rg.getClientRects()) { if (!q.width && !q.height) continue; x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); } }
      if (x0 < Infinity) {
        isText = true;
        const op = opOf(el), rect = [x0, y0, x1 - x0, y1 - y0].map(r2);
        // The part of the text left by the viewport and every clipping ancestor (overflow not visible): none left = not
        // seen (text waiting under a mask is not visible and not clipped); a part = clipped.
        let ix0 = Math.max(x0, 0), iy0 = Math.max(y0, 0), ix1 = Math.min(x1, W), iy1 = Math.min(y1, H);
        let clip = x0 < -0.5 || y0 < -0.5 || x1 > W + 0.5 || y1 > H + 0.5;
        for (let a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
          const as = a === el ? s : getComputedStyle(a);
          if (as.overflowX === 'visible' && as.overflowY === 'visible') continue;
          const b = a.getBoundingClientRect();
          if (x0 < b.left - 0.5 || y0 < b.top - 0.5 || x1 > b.right + 0.5 || y1 > b.bottom + 0.5) clip = true;
          ix0 = Math.max(ix0, b.left); iy0 = Math.max(iy0, b.top); ix1 = Math.min(ix1, b.right); iy1 = Math.min(iy1, b.bottom);
        }
        const inView = ix1 - ix0 > 0.5 && iy1 - iy0 > 0.5;
        if (!inView) clip = false;
        if (inView && /hidden|clip/.test(s.overflowX + s.overflowY) && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) clip = true;
        // The size on the screen: the CSS font-size times the vertical scale of the element (an SVG element: its screen
        // matrix, which has the viewBox and the transforms; an HTML element: the transforms of it and its ancestors).
        let scale = 1;
        try {
          if (el instanceof SVGGraphicsElement && el.getScreenCTM?.()) { const m = el.getScreenCTM(); scale = Math.hypot(m.c, m.d); }
          else for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const tf = getComputedStyle(e).transform; if (tf && tf !== 'none') { const m = new DOMMatrixReadOnly(tf); scale *= Math.hypot(m.c, m.d); } }
        } catch (err) { scale = 1; }
        // Text painted by its background (background-clip: text) or with a transparent fill has no text colour to measure.
        const fill = rgba(s.webkitTextFillColor || s.color), clipText = /text/.test(s.backgroundClip + ' ' + (s.webkitBackgroundClip ?? ''));
        texts.push({id: idOf(el), text: tn.map((n) => n.data).join(' ').replace(/\\s+/g, ' ').trim(), rect, fs: r2(parseFloat(s.fontSize) * scale), cssFs: r2(parseFloat(s.fontSize)),
          ...(clipText || fill[3] === 0 ? {noFill: true} : {}),
          color: rgba(el instanceof SVGElement ? s.fill : s.color), op, vis: s.visibility === 'visible' && op >= 0.5 && rect[2] > 0 && rect[3] > 0 && inView,
          clip, cap: Boolean(el.closest('[data-caption]'))});
      }
    }
    const tag = el.tagName.toLowerCase(), dv = el.getAttribute('data-value'), logo = el.hasAttribute('data-logo');
    const deco = !(el instanceof SVGElement) && (rgba(s.backgroundColor)[3] > 0 || ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(s['border' + k + 'Width']) > 0 && rgba(s['border' + k + 'Color'])[3] > 0));
    const svgRoot = tag === 'svg' && !el.parentElement?.closest('svg');
    if (dv != null || logo) pri.push(el);
    else if (isText || ['img', 'canvas', 'video'].includes(tag) || svgRoot || (el instanceof SVGElement && SVGSHAPE.has(tag)) || deco) { if (el.getClientRects().length) rest.push(el); }
  }
  const shapes = [...pri, ...rest].slice(0, 300).map((el) => { const b = el.getBoundingClientRect(), dv = el.getAttribute('data-value');
    return {id: idOf(el), tag: el.tagName.toLowerCase(), rect: [b.x, b.y, b.width, b.height].map(r2), op: opOf(el), ...(dv != null ? {v: dv} : {}), ...(el.hasAttribute('data-logo') ? {logo: true} : {})}; });
  const anims = document.getAnimations().map((a) => { const e = a.effect, tm = e?.getTiming?.() ?? {}, ct = e?.getComputedTiming?.() ?? {};
    let kf = []; try { kf = [...new Set(e.getKeyframes().map((k) => k.easing).filter((x) => x && x !== 'linear'))]; } catch (err) {}
    return {type: a.constructor?.name ?? 'Animation', name: String(a.animationName ?? a.transitionProperty ?? a.id ?? ''), duration: typeof ct.duration === 'number' ? ct.duration : null,
      delay: Number(tm.delay ?? 0), iterations: tm.iterations === Infinity ? 'Infinity' : Number(tm.iterations ?? 1), easing: tm.easing ?? null, kfEasings: kf, target: e?.target ? idOf(e.target) : null}; });
  return {texts, shapes, anims};
})()`;
const INIT = `window[Symbol.for('asc.video')] = {ids: new WeakMap(), n: 1, first: new WeakMap()};`;
// Pause every animation and seek it to t (an animation first seen at a later frame starts from that frame's time).
const SEEK = `(t) => { const st = window[Symbol.for('asc.video')]; let n = 0;
  for (const a of document.getAnimations()) { if (!st.first.has(a)) st.first.set(a, t); try { a.pause(); a.currentTime = Math.max(0, (t - st.first.get(a)) * 1000); n++; } catch (e) {} }
  return n; }`;

function validSpec(s) {
  const p = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['not an object'];
  for (const k of ['durationSec', 'fps', 'width', 'height']) if (!(typeof s[k] === 'number' && s[k] > 0 && s[k] <= LIMITS[k])) p.push(`${k} missing or out of range`);
  for (const k of ['width', 'height', 'fps']) if (typeof s[k] === 'number' && !Number.isInteger(s[k])) p.push(`${k} not an integer`);
  for (const k of ['scenes', 'cues']) if (!Array.isArray(s[k])) p.push(`${k} not an array`);
  if (Array.isArray(s.cues) && s.cues.some((c) => typeof c?.t !== 'number')) p.push('a cue has no numeric t');
  // H.264 in yuv420p needs even sizes, and a video needs a frame: otherwise the encoder would fail as a tool failure.
  for (const k of ['width', 'height']) if (Number.isInteger(s[k]) && s[k] % 2) p.push(`${k} odd`);
  if (typeof s.durationSec === 'number' && typeof s.fps === 'number' && Math.round(s.durationSec * s.fps) < 1) p.push('no frame');
  return p;
}

async function openPage(browser, job, used, rec) {
  const ctx = await browser.newContext({viewport: {width: used.width, height: used.height}, deviceScaleFactor: 1, reducedMotion: 'no-preference'});
  const root = path.resolve(job.project);
  await ctx.route('**/*', async (route) => {
    const req = route.request(), u = req.url();
    const abort = (why) => { rec?.aborted.push({url: u.slice(0, 200), type: req.resourceType(), why}); return route.abort(); };
    if (u.startsWith(ORIGIN + '/') || u.startsWith('file://')) {
      // A file:// URL under the project's path on the trial's host (job.hostRoots) is the same file of the project.
      const p = decodeURIComponent(new URL(u).pathname), f = u.startsWith('file://') ? hostToProject(path.resolve(p), job.hostRoots ?? [], root) : path.resolve(root, '.' + p);
      if (f !== root && !f.startsWith(root + path.sep)) return abort('outside the project');
      if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { rec?.missing.push(u.slice(0, 200)); return route.fulfill({status: 404, body: ''}); }
      if (rec) rec.allowed++;
      return route.fulfill({status: 200, body: fs.readFileSync(f), contentType: TYPES[path.extname(f).toLowerCase()] ?? 'application/octet-stream'});
    }
    return abort('external');
  });
  const page = await ctx.newPage();
  if (rec) { page.on('console', (m) => { if (m.type() === 'error' && rec.console.length < 50) rec.console.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => { if (rec.pageErrors.length < 50) rec.pageErrors.push(String(e.message ?? e).slice(0, 300)); }); }
  await page.addInitScript(INIT);
  let clock = false;
  // The clock starts at 0 and is paused at 1 s (pausing at 0 can fail: real time runs between install and pauseAt), so a
  // page sees the same timers, rAF and Date in every render.
  if (page.clock?.install) { await page.clock.install({time: 0}); await page.clock.pauseAt(1000); clock = true; }
  await page.goto(`${ORIGIN}/${job.page}`, {waitUntil: 'load', timeout: LOAD_MS});
  await Promise.race([page.evaluate(() => document.fonts.ready.then(() => true)), timeout(FONTS_MS, false)]);
  const hasRenderAt = await page.evaluate(() => typeof window.renderAt === 'function');
  return {ctx, page, clock, hasRenderAt, at: 0};
}

// Moves the page to time t: the fake clock (pages without renderAt), renderAt(t), and every animation seeked to t.
async function frameAt(p, t, errors, i) {
  if (!p.hasRenderAt && p.clock) { const ms = Math.round(t * 1000); if (ms > p.at) { await p.page.clock.runFor(ms - p.at); p.at = ms; } }
  if (p.hasRenderAt) {
    const r = await Promise.race([p.page.evaluate((x) => Promise.resolve(window.renderAt(x)).then(() => null, (e) => String(e?.message ?? e)), t).catch((e) => String(e.message ?? e)), timeout(RENDER_AT_MS, 'renderAt timed out')]);
    if (r && errors.length < 100) errors.push({frame: i, error: r.slice(0, 200)}); else if (r) errors.push({frame: i});
  }
  await p.page.evaluate(`(${SEEK})(${t})`);
}

function ff(args) {
  const r = spawnSync(args[0], args.slice(1), {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  if (r.status !== 0) throw new Error(`${args[0]} failed: ${(r.stderr || r.error || '').toString().slice(-400)}`);
  return r.stdout;
}
const readCg = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

async function main() {
  const jobFile = process.argv[2], out = path.dirname(jobFile), job = JSON.parse(fs.readFileSync(jobFile, 'utf8')), t0 = Date.now();
  const obs = {schema: 'asc-video-observations/v1', job, startedAt: new Date().toISOString()};
  const write = () => fs.writeFileSync(path.join(out, 'observations.json'), JSON.stringify(obs));
  let browser = null, stage = 'spec';
  try {
    // 1. spec.json
    const specFile = path.join(job.project, path.dirname(job.page), 'spec.json');
    try { const v = JSON.parse(fs.readFileSync(specFile, 'utf8')), p = validSpec(v); obs.spec = {ok: p.length === 0, value: v, ...(p.length ? {error: p.join('; ')} : {})}; }
    catch (e) { obs.spec = {ok: false, value: null, error: String(e.message ?? e).slice(0, 200)}; }
    const from = obs.spec.ok ? 'spec' : 'fallback', src = obs.spec.ok ? obs.spec.value : job;
    obs.used = {width: src.width, height: src.height, fps: src.fps, durationSec: src.durationSec, from};
    const {fps, durationSec} = obs.used, N = obs.n = Math.round(durationSec * fps);
    // 2-4. render and observe
    stage = 'render';
    // --run-all-compositor-stages-before-draw: a screenshot waits until every compositor stage is done (#1892; added while
    // looking for the cause of the reproducibility defect below, kept as it is harmless).
    browser = await chromium.launch({args: ['--disable-gpu', '--font-render-hinting=none', '--run-all-compositor-stages-before-draw']});
    const rec = {aborted: [], missing: [], allowed: 0, console: [], pageErrors: []};
    const p = await openPage(browser, job, obs.used, rec);
    Object.assign(obs, {clock: p.clock, renderAt: p.hasRenderAt});
    const frameDir = path.join(out, 'frames');
    fs.mkdirSync(frameDir, {recursive: true});
    obs.frames = []; obs.animations = []; obs.renderAtErrors = [];
    const ms = [];
    let sig = null;
    for (let i = 0; i < N; i++) {
      const s0 = Date.now(), t = i / fps;
      await frameAt(p, t, obs.renderAtErrors, i);
      await p.page.screenshot({path: path.join(frameDir, `f${String(i).padStart(5, '0')}.png`), type: 'png', caret: 'hide', timeout: SHOT_MS});
      const o = await p.page.evaluate(OBSERVE);
      const s = JSON.stringify(o.anims);
      if (s !== sig) { obs.animations.push({frame: i, list: o.anims}); sig = s; }
      obs.frames.push({texts: o.texts, shapes: o.shapes});
      ms.push(Date.now() - s0);
    }
    Object.assign(obs, {requests: {aborted: rec.aborted, missing: rec.missing, allowed: rec.allowed}, console: rec.console, pageErrors: rec.pageErrors});
    await p.ctx.close();
    // Contrast of each text item at the middle frame of each of its rest runs (from the full-size frame).
    obs.contrast = [];
    const byFrame = new Map();
    for (const r of restRuns(obs.frames, fps, {restSec: job.restSec ?? 0.5})) { const m = Math.floor((r.from + r.to) / 2); if (!byFrame.has(m)) byFrame.set(m, []); byFrame.get(m).push(r.id); }
    for (const [m, ids] of [...byFrame].sort((a, b) => a[0] - b[0])) {
      const img = decodePng(fs.readFileSync(path.join(frameDir, `f${String(m).padStart(5, '0')}.png`)));
      for (const id of ids) { const t = obs.frames[m].texts.find((x) => x.id === id);
        if (t.noFill) { obs.contrast.push({id, text: t.text.slice(0, 60), frame: m, notMeasured: 'no text fill (background-clip: text or a transparent fill)'}); continue; }
        const c = bgContrast(img, t.rect, t.color, t.op);
        obs.contrast.push({id, text: t.text.slice(0, 60), frame: m, color: t.color, op: t.op, ...c}); }
    }
    // 5. reproducibility: a fresh context, every frame compared.
    stage = 'repro';
    const every = job.reproSampleEvery ?? 5, sampled = [...new Set([...Array.from({length: N}, (_, i) => i).filter((i) => i % every === 0), N - 1])].filter((i) => i >= 0);
    const q = await openPage(browser, job, obs.used, null), errs2 = [];
    let firstDiff = null;
    // Every frame is stepped through as in the first render (the same clock steps, renderAt calls and seeks); only the
    // sampled ones are captured and compared.
    // #1892: the second render repeats the first one's steps exactly: renderAt and the seeks, a screenshot of every frame,
    // then the observation of the DOM (OBSERVE); every frame is compared. Without the observation, or with screenshots of
    // only every 5th frame, the pixels of pages that are pure functions of time differed from the first render (checked
    // without a model: B-v2-1 frames 0-215 and K-v1-1 frames 0-259; the same steps twice were equal), so the first setting
    // (5th frames only) was a tool defect. reproSampleEvery is kept only as a record.
    for (let i = 0; i < N; i++) {
      await frameAt(q, i / fps, errs2, i);
      const b = await q.page.screenshot({type: 'png', caret: 'hide', timeout: SHOT_MS}), a = fs.readFileSync(path.join(frameDir, `f${String(i).padStart(5, '0')}.png`));
      if (sha(a) !== sha(b) && !samePixels(decodePng(a), decodePng(b))) { firstDiff = i; break; }
      await q.page.evaluate(OBSERVE);
    }
    await q.ctx.close();
    obs.repro = {compared: N, sampledSetting: sampled.length, equal: firstDiff === null, firstDiffFrame: firstDiff};
    await browser.close(); browser = null;
    // 6. encode
    stage = 'encode';
    const pat = path.join(frameDir, 'f%05d.png'), mp4 = path.join(out, 'video.mp4'), owner = path.join(out, 'owner.mp4');
    let audio = job.audio;
    if (audio && !fs.existsSync(audio)) { obs.audioError = `missing ${audio}`; audio = null; }
    const aIn = audio ? ['-i', audio] : [], aOut = audio ? ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-af', 'apad'] : [];
    const base = ['ffmpeg', '-y', '-loglevel', 'error', '-framerate', String(fps), '-i', pat, ...aIn];
    ff([...base, '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...aOut, '-t', String(N / fps), mp4]);
    const om = job.ownerMp4 ?? {width: 1280, height: 720, crf: 23};
    ff([...base, '-vf', `scale=${om.width}:${om.height}:flags=lanczos`, '-c:v', 'libx264', '-crf', String(om.crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...aOut, '-t', String(N / fps), owner]);
    obs.ffprobe = JSON.parse(ff(['ffprobe', '-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', mp4]));
    ff(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', String(fps), '-i', pat, '-vf', 'scale=192:108:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', path.join(out, 'analysis.rgb')]);
    const pick = [...new Set(Array.from({length: 12}, (_, k) => Math.round(k * (N - 1) / 11)))];
    ff(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', String(fps), '-i', pat, '-vf', `select='${pick.map((k) => `eq(n\\,${k})`).join('+')}',scale=320:-2,tile=4x3`, '-fps_mode', 'vfr', '-frames:v', '1', path.join(out, 'contact.png')]);
    // 7. resources
    const sorted = [...ms].sort((a, b) => a - b), cpu = /usage_usec (\d+)/.exec(readCg('/sys/fs/cgroup/cpu.stat') ?? '');
    obs.resources = {wallMs: Date.now() - t0, frameMedianMs: sorted[Math.floor(sorted.length / 2)] ?? null, frameMaxMs: sorted[sorted.length - 1] ?? null,
      cpuUsec: cpu ? Number(cpu[1]) : null, memoryPeak: Number(readCg('/sys/fs/cgroup/memory.peak')) || null, mp4Bytes: fs.statSync(mp4).size, ownerBytes: fs.statSync(owner).size};
    fs.rmSync(frameDir, {recursive: true, force: true});
  } catch (e) {
    obs.error = String(e.stack ?? e).slice(0, 1000);
    obs.errorStage = stage;
    if (browser) await browser.close().catch(() => {});
    fs.rmSync(path.join(out, 'frames'), {recursive: true, force: true});
  }
  obs.finishedAt = new Date().toISOString();
  write();
}
await main();
